// lib/moteur-annulation.js
// DOC : docs/kb/moteur-reservation.md §15 (modif = MEME COMMIT)
// Spec : docs/specs/spec-annuler-rembourser.md
//
// ANNULER ET REMBOURSER UNE VENTE DU MOTEUR, depuis la fiche du calendrier.
// WRITER UNIQUE des colonnes d'annulation de `booking_attempts` (cancelled_at,
// cancelled_by, refund_cents, refund_status, refund_error).
//
// ⚠ L'ORDRE QUI PROTEGE L'ARGENT : LE CANAL D'ABORD, STRIPE ENSUITE.
// Rembourser puis rater l'annulation laisse un voyageur rembourse ET une
// reservation vivante — nuits bloquees, argent perdu, rien ne le rattrape.
// Annuler puis rater le remboursement laisse une dette envers le voyageur :
// visible, alarmee, et rejouable avec la meme cle d'idempotence. Le second etat
// se repare, pas le premier.
//
// ⚠ AUCUN SECOND ECRIVAIN DE LA CARTE CADEAU. Le recredit existe deja : le
// consommateur 5 (`consommateurCarteCadeau`, lib/booking-changes-dispatch.js)
// recredite la carte quand Channex renvoie la reservation `cancelled`, dans le
// delai de la politique figee sur la tentative. Ce module annule par le CRS ;
// la carte remonte d'elle-meme. Stripe ne rembourse que la PART BANCAIRE.
//
// ⚠ UNE SEULE REGLE DE DELAI : `annulationDansLeDelai` des cartes cadeaux. Si
// la banque en suivait une autre, carte et banque pourraient diverger sur la
// meme annulation.

const Stripe = require('stripe')
const { getProvider } = require('./channels')
const { nuits } = require('./reservation-directe')
const { cleDeLHote, API_VERSION } = require('./stripe-hote')
const { sansSecrets } = require('./chiffrement')
const { isActiveStatus } = require('./bookings-snapshot-status')
const R = require('./bons-cadeaux/regles')

const SOURCE_MOTEUR = 'hotesmart-engine'
// Un geste reste « en cours » le temps d'un appel canal + Stripe, pas plus. Au
// dela, une fonction est morte en route : le rejeu reprend ce qui manque. Le
// delai court depuis le DERNIER changement d'etat (`refund_updated_at`), pas
// depuis le geste.
const EN_COURS_TTL_MS = 3 * 60 * 1000
// Un refus du canal est CERTAIN s'il vient du canal lui-meme (4xx), hors
// « reessayez » (408, 425, 429). Une coupure, un 5xx apres les rejeux de la
// couche canal : l'annulation a PEUT-ETRE ete appliquee.
const refusCertain = (status) => Number.isInteger(status) && status >= 400 && status < 500 && ![408, 425, 429].includes(status)
const COLONNES = 'id, user_id, property_id, status, arrival, departure, guests, amount_cents, '
  + 'gift_card_id, gift_card_cents, currency, cancellation_policy, payment_intent_id, '
  + 'provider_booking_id, guest_first_name, guest_email, lang, paid_at, '
  + 'cancelled_at, cancelled_by, refund_cents, refund_base_cents, refund_status, refund_error, refund_updated_at'

function estVenteMoteur (raw) {
  return String((raw && raw.meta && raw.meta.source) || '') === SOURCE_MOTEUR
}

// ─── Les bornes du remboursement (spec §4) ───────────────────────────────────
// La part bancaire seule ; la politique est un MINIMUM (decision de Thierry du
// 4 decembre 2026) ; hors delai, minimum 0. Une tentative deja `refunded` (un
// remboursement integral fait chez Stripe a la main) n'a plus rien a rendre.
// Annulable jusqu'au LENDEMAIN de l'arrivee (« je peux annuler les
// reservations passees J+1 » : le voyageur qui ne s'est pas presente).
// `dejaRenduCents` : ce que Stripe a DEJA rendu sur ce paiement (geste
// commercial fait a la main, par exemple). Le webhook ignore les
// remboursements partiels : seul Stripe le sait, et il se relit au geste.
function bornes (t, aujourdhui, dejaRenduCents = 0) {
  const total = Number(t && t.amount_cents) || 0
  const carte = Math.min(total, Math.max(0, Number(t && t.gift_card_cents) || 0))
  const payeBanque = total - carte
  const dejaRendu = Math.max(0, Number(dejaRenduCents) || 0)
  const dejaRembourse = (t && t.status === 'refunded') || (payeBanque > 0 && dejaRendu >= payeBanque)
  const banque = dejaRembourse ? 0 : Math.max(0, payeBanque - dejaRendu)
  const politique = (t && t.cancellation_policy) || 'non_remboursable'
  const dansDelai = R.annulationDansLeDelai(politique, t && t.arrival, aujourdhui)
  const annulable = R.dateValide(t && t.arrival) && aujourdhui <= R.ajouterJours(t.arrival, 1)
  return {
    total, carte, payeBanque, dejaRendu, banque, dejaRembourse, politique, dansDelai,
    minimum: dansDelai ? banque : 0,
    maximum: banque,
    carteRemonte: carte > 0 && dansDelai,
    devise: (t && t.currency) || 'EUR',
    annulable
  }
}

async function lireTentative (supabase, compte, bookingId) {
  const { data, error } = await supabase.from('booking_attempts')
    .select(COLONNES)
    .eq('user_id', compte)
    .eq('provider_booking_id', String(bookingId))
    .maybeSingle()
  if (error) throw new Error(`lecture tentative : ${error.message}`)
  return data || null
}

// ─── Le payload d'annulation CRS ─────────────────────────────────────────────
// ⚠ LA SOMME DES `days` DOIT VALOIR EXACTEMENT `amount` (Channex rejette
// l'ecart en 422) : reliquat sur la derniere nuit.
// ⚠ Avec `raw` (vente du moteur), le CLIENT COMPLET et `meta` sont repris :
// `payloadCRS` reecrit `customer` en entier et omet `meta` s'il manque — sans
// eux, l'annulation effacait chez Channex le mail du voyageur et la marque
// `hotesmart-engine` de la reservation. Sans `raw`, le payload d'avant, a
// l'identique (saisie manuelle).
function payloadAnnulation (bien, s, bookingId, raw) {
  const listeNuits = nuits(s.arrival, s.departure)
  const total = Math.round(Number(s.amount || 0) * 100)
  const base = Math.floor(total / listeNuits.length)
  const days = {}
  listeNuits.forEach((n, i) => {
    const cents = i === listeNuits.length - 1 ? total - base * (listeNuits.length - 1) : base
    days[n] = (cents / 100).toFixed(2)
  })
  const c = (raw && raw.customer) || null
  const resa = {
    roomTypeId: bien.provider_room_type_id,
    ratePlanId: bien.provider_rate_plan_id,
    arrival: s.arrival, departure: s.departure, days,
    amount: s.amount || 0, currency: s.currency || bien.currency || 'EUR',
    customer: c
      ? { name: c.name || s.firstName || '', surname: c.surname || s.lastName || '',
          mail: c.mail || null, phone: c.phone || null, country: c.country || null, language: c.language || 'fr' }
      : { name: s.firstName || '', surname: s.lastName || '' },
    occupancy: { adults: s.numAdult ?? 1, children: s.numChild ?? 0 },
    otaReservationCode: s.otaReservationCode || String(bookingId)
  }
  if (raw && raw.meta && Object.keys(raw.meta).length) resa.meta = raw.meta
  return resa
}

// ─── Dependances par defaut (remplacees dans les tests) ─────────────────────
async function annulerCRSParDefaut (bien, bookingId, resa) {
  return getProvider('channex').cancelBooking(bookingId, bien.provider_property_id, resa)
}

// Ce que Stripe a deja rendu sur un paiement : la somme des remboursements qui
// ne sont ni refuses ni annules (un `pending` compte : l'argent est parti).
async function totalRendu (stripe, paymentIntent) {
  const liste = await stripe.refunds.list({ payment_intent: paymentIntent, limit: 100 })
  if (liste.has_more) throw new Error('plus de 100 remboursements sur ce paiement')
  return (liste.data || [])
    .filter(r => r.status !== 'failed' && r.status !== 'canceled')
    .reduce((s, r) => s + (Number(r.amount) || 0), 0)
}

// ⚠ UN ESSAI DOIT MOURIR AVANT QU'UN AUTRE NE PUISSE COMMENCER (review 2,
// constat A) : le SDK attend 80 s par appel et rejoue deux fois — un essai
// « mort » pour nous pouvait encore rendre de l'argent apres le delai de
// 3 min, pendant qu'un rejeu rendait le meme montant. Appel borne (20 s, un
// seul rejeu) ET fonction bornee a 60 s (`vercel.json`), sous les 3 min.
const STRIPE_OPTIONS = { timeout: 20000, maxNetworkRetries: 1 }
async function stripeDeLHote (supabase, t) {
  const k = await cleDeLHote(supabase, t.user_id)
  if (!k.ok) return { ok: false, raison: k.raison }
  return { ok: true, stripe: new Stripe(k.cle, { apiVersion: API_VERSION, ...STRIPE_OPTIONS }) }
}

// Lu au geste (apercu et premier passage). Sans paiement bancaire : 0.
// ⚠ TOUT dans le `try` : `cleDeLHote` LEVE sur une lecture Supabase en panne.
async function lireStripeParDefaut (supabase, t) {
  if (!t.payment_intent_id) return { ok: true, rendu: 0 }
  try {
    const s = await stripeDeLHote(supabase, t)
    if (!s.ok) return s
    return { ok: true, rendu: await totalRendu(s.stripe, t.payment_intent_id) }
  } catch (e) {
    console.error('[moteur-annulation] lecture Stripe', t.id, sansSecrets(e.message))
    return { ok: false, raison: sansSecrets(e.message).slice(0, 300) }
  }
}

// ⚠ ON NE REND JAMAIS DEUX FOIS : avant chaque appel, Stripe est RELU. Ce qui
// a ete rendu depuis le geste — par nous, ou a la main chez Stripe apres une
// alarme — est deduit, et seul le RESTE part. Une cle d'idempotence seule n'y
// suffisait pas (review 1, constat 1) : elle ne vit que 24 h chez Stripe, et
// ne voit pas un remboursement fait a la main.
// Cle `bkan_<tentative>_<rendu vu>` : distincte de `bkrf_` (echec de
// creation), et DERIVEE DE L'ETAT RELU (review 2, constat A). Deux essais qui
// ont vu le meme etat envoient la meme cle pour le meme reste : Stripe les
// fusionne, meme si le premier vit encore. Contrepartie assumee : Stripe garde
// 24 h le refus d'une cle — un « Reessayer » sur le meme etat rejoue le meme
// refus, et l'alarme demande deja de rembourser a la main.
async function rembourserParDefaut (supabase, t, montantCents, { base = 0 } = {}) {
  if (!t.payment_intent_id) return { ok: false, raison: 'sans_payment_intent' }
  try {
    const s = await stripeDeLHote(supabase, t)
    if (!s.ok) return s
    const vu = await totalRendu(s.stripe, t.payment_intent_id)
    const depuisLeGeste = Math.max(0, vu - (Number(base) || 0))
    const reste = montantCents - depuisLeGeste
    if (reste <= 0) return { ok: true, rendu: 0, deja: depuisLeGeste }
    await s.stripe.refunds.create(
      { payment_intent: t.payment_intent_id, amount: reste, reason: 'requested_by_customer',
        metadata: { source: 'hotesmart-annulation', tentative: String(t.id) } },
      { idempotencyKey: `bkan_${t.id}_${vu}` }
    )
    return { ok: true, rendu: reste, deja: depuisLeGeste }
  } catch (e) {
    console.error('[moteur-annulation] remboursement echec', t.id, sansSecrets(e.message))
    return { ok: false, raison: sansSecrets(e.message).slice(0, 300) }
  }
}

// Charges paresseusement : `moteur-creation` tire Stripe, Brevo et le canal ;
// un test du calcul des bornes n'en a pas besoin.
async function prevenirParDefaut (supabase, t, bien, options) {
  return require('./moteur-creation').prevenirVoyageur(supabase, t, bien, 'annulation', t.provider_booking_id, options)
}
async function alerterParDefaut (t, bien, cause) {
  // ⚠ L'ALARME QUI REVEILLE, et sa justification (exigee par moteur-creation) :
  // une annulation faite sans le remboursement decide est de l'argent du a un
  // voyageur. `alerter` se tairait sur le second cas du meme bien dans l'heure.
  return require('./moteur-creation').alerterReveil(t, bien, cause)
}

function avecDefauts (deps = {}) {
  return {
    annulerCRS: deps.annulerCRS || annulerCRSParDefaut,
    lireStripe: deps.lireStripe || lireStripeParDefaut,
    rembourser: deps.rembourser || rembourserParDefaut,
    prevenir: deps.prevenir || prevenirParDefaut,
    alerter: deps.alerter || alerterParDefaut,
    maintenant: deps.maintenant || (() => new Date())
  }
}

const euros = (cents, devise) => `${(Number(cents) / 100).toFixed(2)} ${devise || 'EUR'}`
const STRIPE_ILLISIBLE = { ok: false, status: 502, code: 'stripe_illisible',
  error: 'Le paiement n\'a pas pu être relu chez Stripe : rien n\'a été annulé ni remboursé. Réessayez dans un instant.' }

// ─── L'apercu : ce que la fiche montre avant le geste ────────────────────────
// Un geste deja commence rend son ETAT et son MONTANT : la fiche le reprend,
// elle ne propose pas un second montant (review 1, constat 7).
async function apercu (supabase, { compte, bookingId }, deps = {}) {
  const d = avecDefauts(deps)
  const t = await lireTentative(supabase, compte, bookingId)
  if (!t) return { ok: false, status: 404, code: 'vente_introuvable', error: 'Vente du moteur introuvable.' }
  let rendu = 0
  if (!t.cancelled_at && t.status === 'booked') {
    const l = await d.lireStripe(supabase, t)
    if (!l.ok) return STRIPE_ILLISIBLE
    rendu = l.rendu
  }
  const b = bornes(t, R.aujourdhuiParis(d.maintenant()), rendu)
  return {
    ok: true,
    politique: b.politique, dans_delai: b.dansDelai, annulable: b.annulable,
    total_cents: b.total, carte_cents: b.carte, banque_cents: b.payeBanque, deja_rendu_cents: b.dejaRendu,
    deja_rembourse: b.dejaRembourse,
    minimum_cents: b.minimum, maximum_cents: b.maximum,
    carte_remonte: b.carteRemonte, devise: b.devise,
    etat: t.refund_status || null,
    rembourse_cents: t.refund_cents ?? null
  }
}

// ─── Les etats du geste ──────────────────────────────────────────────────────
// ⚠ CHAQUE TRANSITION EST CONDITIONNELLE : elle part d'un etat ET d'un
// horodatage lus. Deux onglets qui rejouent ensemble ne peuvent pas tous deux
// passer — l'un gagne, l'autre lit « en cours » (review 1, constat 3) — et un
// « echec » ne recouvre jamais un « fait ».
async function passer (supabase, t, vers, d, extra = {}) {
  const ts = d.maintenant().toISOString()
  let q = supabase.from('booking_attempts')
    .update({ refund_status: vers, refund_updated_at: ts, ...extra })
    .eq('id', t.id).eq('refund_status', t.refund_status)
  if (t.refund_updated_at) q = q.eq('refund_updated_at', t.refund_updated_at)
  const { data, error } = await q.select('id')
  // ⚠ UNE ERREUR N'EST PAS « UN AUTRE ESSAI A PRIS LA MAIN » (review 2,
  // constat B) : les confondre faisait repondre « patientez » apres une
  // annulation reussie, sans remboursement ni alarme. L'appelant les distingue.
  if (error) { console.error('[moteur-annulation] transition', t.id, vers, error.message); return { erreur: error.message } }
  if (!data || !data.length) return null
  return { ...t, ...extra, refund_status: vers, refund_updated_at: ts }
}

const EN_COURS = { ok: false, status: 409, code: 'en_cours', error: 'L\'annulation est en cours : patientez un instant.' }

// Le canal a annule, et l'etat ne s'ecrit pas : on ne rembourse PAS a
// l'aveugle (rien ne tracerait l'essai), on alarme et on le dit. Un rejeu
// ulterieur relit Stripe : il ne rendra pas deux fois.
async function annuleeSansSuite (t, bien, d, cause) {
  const montant = Number(t.refund_cents) || 0
  try {
    await d.alerter(t, bien, `Reservation ANNULEE depuis le calendrier ; l'etat n'a pas pu s'ecrire (${cause}). `
      + `${euros(montant, t.currency)} A REMBOURSER A LA MAIN chez Stripe ; le voyageur n'a pas ete prevenu.`)
  } catch (e) { console.error('[moteur-annulation] alarme', t.id, e.message) }
  return { ok: true, annulee: true, remboursement: 'echec', montant_cents: montant, devise: t.currency || 'EUR',
    error: `Réservation annulée. Le remboursement de ${euros(montant, t.currency).replace('.', ',')} n'a pas pu partir.` }
}

// ─── Le remboursement et la fin du geste ─────────────────────────────────────
// `t` est en `remboursement_en_cours`, reserve par l'appelant.
// `premierPassage` : l'e-mail d'annulation part une fois ; un rejeu ne previent
// le voyageur que si l'argent part enfin.
async function rembourserEtConclure (supabase, t, bien, d, premierPassage) {
  const montant = Number(t.refund_cents) || 0
  const devise = t.currency || 'EUR'
  // Le delai se juge au JOUR DU GESTE, comme le consommateur 5 le juge au jour
  // ou Channex renvoie l'annulation : un rejeu trois jours plus tard ne doit pas
  // faire dire a l'e-mail autre chose que ce que la carte a reellement fait.
  const b = bornes(t, R.aujourdhuiParis(t.cancelled_at ? new Date(t.cancelled_at) : d.maintenant()), t.refund_base_cents)
  const prevenir = async (rembourse) => {
    try {
      return await d.prevenir(supabase, t, bien, {
        annulation: {
          rembourse: rembourse > 0 ? euros(rembourse, devise) : null,
          carte_remonte: b.carteRemonte,
          deja_rembourse: b.dejaRembourse,
          remboursement_en_attente: rembourse === null
        }
      })
    } catch (e) { console.error('[moteur-annulation] e-mail voyageur', t.id, e.message); return { ok: false } }
  }

  if (montant <= 0) {
    await passer(supabase, t, 'aucun', d, { refund_error: null })
    if (premierPassage) await prevenir(0)
    return { ok: true, annulee: true, remboursement: 'aucun', montant_cents: 0, devise }
  }

  let r
  try {
    r = await d.rembourser(supabase, t, montant, { base: Number(t.refund_base_cents) || 0 })
  } catch (e) { r = { ok: false, raison: sansSecrets(e.message) } }
  if (r && r.ok) {
    await passer(supabase, t, 'fait', d, { refund_error: null })
    // ⚠ L'E-MAIL « REMBOURSE » PART TOUJOURS quand l'argent est rendu, meme si
    // cet essai n'a rien rendu lui-meme. On ne sait pas si un essai precedent a
    // ecrit au voyageur (il a pu mourir avant), et un e-mail en double vaut
    // mieux qu'un voyageur jamais prevenu de l'annulation (review 3, constat 1,
    // qui a fait retirer le correctif D de la review 2).
    await prevenir(montant)
    return { ok: true, annulee: true, remboursement: 'fait', montant_cents: montant, devise }
  }

  const raison = (r && r.raison) || 'inconnue'
  await passer(supabase, t, 'echec', d, { refund_error: String(raison).slice(0, 300) })
  // L'e-mail d'abord : l'alarme dit ce qui s'est REELLEMENT passe pour le
  // voyageur (review 2, constat E).
  const mail = premierPassage ? await prevenir(null) : null
  const voyageur = mail && mail.ok
    ? 'Le voyageur a ete prevenu que le remboursement est en cours.'
    : mail && mail.incertain
      ? 'L\'e-mail au voyageur est PEUT-ETRE parti (connexion coupee pendant l\'envoi).'
      : premierPassage ? 'L\'e-mail au voyageur N\'EST PAS parti.' : 'Aucun e-mail au voyageur pour ce rejeu.'
  try {
    // ⚠ « A LA MAIN » EST LE REMEDE : une reservation annulee quitte le
    // calendrier, donc « Reessayer » ne vit que dans la fiche restee ouverte.
    // Un rejeu ulterieur deduit ce qui a ete rendu a la main : jamais deux fois.
    // « REFUSE OU SANS REPONSE » : une creation peut aboutir chez Stripe sans
    // que sa reponse revienne (review 3, constat 3). On fait VERIFIER avant de
    // rembourser a la main — sinon le fondateur rendrait une seconde fois.
    await d.alerter(t, bien, `Reservation ANNULEE depuis le calendrier, mais le remboursement de ${euros(montant, devise)} `
      + `a ete REFUSE ou est SANS REPONSE (${raison}). VERIFIER chez Stripe, puis rembourser a la main ce qui manque. ${voyageur}`)
  } catch (e) { console.error('[moteur-annulation] alarme', t.id, e.message) }
  return {
    ok: true, annulee: true, remboursement: 'echec', montant_cents: montant, devise,
    error: `Réservation annulée. Le remboursement de ${euros(montant, devise).replace('.', ',')} n'a pas pu partir.`
  }
}

// Apres le canal, plus RIEN ne doit lever : une exception ici ferait dire a
// l'hote « rien n'a ete annule » alors que le canal a annule (review 1,
// constat 2). Elle devient un echec du remboursement, alarme comprise.
async function conclureSansLever (supabase, t, bien, d, premierPassage) {
  try {
    return await rembourserEtConclure(supabase, t, bien, d, premierPassage)
  } catch (e) {
    console.error('[moteur-annulation] apres le canal', t.id, e.message)
    const montant = Number(t.refund_cents) || 0
    try { await d.alerter(t, bien, `Reservation ANNULEE depuis le calendrier ; la suite a leve (${sansSecrets(e.message)}). Remboursement de ${euros(montant, t.currency)} A VERIFIER chez Stripe.`) } catch (e2) {}
    return { ok: true, annulee: true, remboursement: 'echec', montant_cents: montant, devise: t.currency || 'EUR',
      error: `Réservation annulée. Le remboursement de ${euros(montant, t.currency).replace('.', ',')} n'a pas pu partir.` }
  }
}

// ─── Annuler et rembourser ───────────────────────────────────────────────────
// Rend { ok, status?, code?, error?, ...etat }. Ne leve qu'AVANT le canal (une
// lecture ou la reservation du geste en panne) : l'appelant rend 500, et rien
// n'est alors parti.
async function annuler (supabase, { compte, identite, bien, snapshot, raw, bookingId, montantCents }, deps = {}) {
  const d = avecDefauts(deps)
  const t = await lireTentative(supabase, compte, bookingId)
  if (!t) {
    return { ok: false, status: 409, code: 'vente_introuvable',
      error: 'La vente de cette réservation est introuvable : rien n\'a été annulé ni remboursé.' }
  }

  // ─── Rejeu d'un geste deja commence ────────────────────────────────────────
  if (t.cancelled_at) {
    const st = t.refund_status
    if (st === 'fait' || st === 'aucun') {
      return { ok: false, status: 409, code: 'deja_annulee', error: 'Cette réservation est déjà annulée.',
        remboursement: st, montant_cents: Number(t.refund_cents) || 0, devise: t.currency || 'EUR' }
    }
    const depuis = Date.parse(t.refund_updated_at || t.cancelled_at)
    const fige = !(d.maintenant().getTime() - depuis < EN_COURS_TTL_MS)
    if (st !== 'echec' && !fige) {
      return { ok: false, status: 409, code: 'en_cours', error: 'L\'annulation est en cours : patientez un instant.' }
    }
    // ⚠ LE REJEU SE RESERVE, comme le premier geste : un seul essai a la fois.
    let u = await passer(supabase, t, st === 'annulation_en_cours' ? 'annulation_en_cours' : 'remboursement_en_cours', d,
      { refund_error: null })
    // Rien n'est parti PAR CET ESSAI : une erreur se dit, sans pretendre que
    // rien n'a ete annule (un essai precedent a peut-etre annule).
    if (u && u.erreur) {
      return { ok: false, status: 500, code: 'etat_illisible',
        error: 'L\'état de l\'annulation n\'a pas pu être enregistré : réessayez dans un instant.' }
    }
    if (!u) return EN_COURS
    if (st === 'annulation_en_cours') {
      // Une annulation morte ou incertaine : on la refait si la reservation est
      // encore active (annuler deux fois ne coute rien ; ne pas annuler, si).
      if (snapshot && isActiveStatus(snapshot, 'channex')) {
        const envoi = await envoyerAnnulation(d, bien, snapshot, raw, bookingId)
        // ⚠ AU REJEU, JAMAIS « CERTAIN » : le premier essai a peut-etre annule,
        // et le canal peut refuser d'annuler une reservation deja annulee.
        // Rendre le geste ici perdrait le remboursement decide.
        if (!envoi.ok) return issueDuCanal(supabase, u, bien, d, { ...envoi, certain: false })
      }
      const v = await passer(supabase, u, 'remboursement_en_cours', d)
      if (v && v.erreur) return annuleeSansSuite(u, bien, d, v.erreur)
      if (!v) return EN_COURS
      u = v
    }
    // ⚠ LE MONTANT EST CELUI DU GESTE, PAS CELUI DE LA PAGE : rejouer ne decide
    // rien de nouveau.
    // Le premier e-mail d'annulation n'est SUR d'avoir ete tente qu'apres un
    // `echec` ; un « en cours » fige a pu mourir avant lui.
    return conclureSansLever(supabase, u, bien, d, st !== 'echec')
  }

  // ─── Premier geste ─────────────────────────────────────────────────────────
  if (t.status !== 'booked' && t.status !== 'refunded') {
    return { ok: false, status: 409, code: 'vente_non_annulable',
      error: `Cette vente n'est pas confirmée (${t.status}) : elle ne s'annule pas d'ici.` }
  }
  if (!snapshot || !isActiveStatus(snapshot, 'channex')) {
    return { ok: false, status: 409, code: 'reservation_non_modifiable',
      error: 'Cette réservation n\'est plus active : elle ne peut plus être annulée.' }
  }
  // Ce que Stripe a DEJA rendu : il reduit le maximum, et il devient la BASE
  // a partir de laquelle un rejeu compte ce qu'il a lui-meme rendu.
  let rendu = 0
  if (t.status === 'booked') {
    const l = await d.lireStripe(supabase, t)
    if (!l.ok) return STRIPE_ILLISIBLE
    rendu = l.rendu
  }
  const b = bornes(t, R.aujourdhuiParis(d.maintenant()), rendu)
  if (!b.annulable) {
    return { ok: false, status: 409, code: 'trop_tard',
      error: 'Une réservation s\'annule au plus tard le lendemain de l\'arrivée.' }
  }
  // Un ENTIER de centimes, et rien d'autre : ni chaine, ni `null` (qui vaudrait
  // 0 par conversion, donc « rien rembourse » sans que personne l'ait dit).
  const montant = montantCents
  if (typeof montant !== 'number' || !Number.isInteger(montant) || montant < b.minimum || montant > b.maximum) {
    return { ok: false, status: 400, code: 'montant_hors_bornes',
      error: `Le remboursement doit être compris entre ${euros(b.minimum, b.devise)} et ${euros(b.maximum, b.devise)}.`,
      minimum_cents: b.minimum, maximum_cents: b.maximum }
  }

  // ⚠ LE GESTE SE RESERVE AVANT LE CANAL : deux clics, deux onglets ou deux
  // membres ne peuvent pas lancer deux annulations, ni surtout deux montants.
  const geste = d.maintenant().toISOString()
  const { data: pris, error: eP } = await supabase.from('booking_attempts')
    .update({ cancelled_at: geste, cancelled_by: identite || null, refund_cents: montant,
      refund_base_cents: rendu, refund_status: 'annulation_en_cours', refund_error: null, refund_updated_at: geste })
    .eq('id', t.id).is('cancelled_at', null)
    .select('id')
  if (eP) throw new Error(`reservation du geste : ${eP.message}`)
  if (!pris || !pris.length) {
    return { ok: false, status: 409, code: 'en_cours', error: 'Une autre annulation de cette réservation est déjà en cours.' }
  }
  const tu = { ...t, cancelled_at: geste, cancelled_by: identite || null, refund_cents: montant, refund_base_cents: rendu,
    refund_status: 'annulation_en_cours', refund_error: null, refund_updated_at: geste }

  const envoi = await envoyerAnnulation(d, bien, snapshot, raw, bookingId)
  if (!envoi.ok) return issueDuCanal(supabase, tu, bien, d, envoi)

  const u = await passer(supabase, tu, 'remboursement_en_cours', d)
  if (u && u.erreur) return annuleeSansSuite(tu, bien, d, u.erreur)
  // Une ligne non prise : un rejeu concurrent a pris la main, il conclura.
  if (!u) return EN_COURS
  return conclureSansLever(supabase, u, bien, d, true)
}

// ─── Le canal n'a pas dit oui ────────────────────────────────────────────────
// CERTAIN (4xx du canal) : rien n'est parti, le geste est RENDU — l'hote peut
// recommencer, et choisir un autre montant.
// INCERTAIN (coupure, 5xx) : l'annulation a PEUT-ETRE ete appliquee. Rendre le
// geste laisserait une reservation annulee SANS remboursement et sans alarme
// (review 1, constat 5). Le geste reste « en cours », l'alarme sonne, et le
// rejeu (apres 3 min) relit la reservation : active, il la re-annule ; annulee,
// il rembourse.
async function issueDuCanal (supabase, t, bien, d, envoi) {
  if (envoi.certain) {
    const { error: eR } = await supabase.from('booking_attempts')
      .update({ cancelled_at: null, cancelled_by: null, refund_cents: null, refund_base_cents: null,
        refund_status: null, refund_error: null, refund_updated_at: null })
      .eq('id', t.id).eq('refund_status', 'annulation_en_cours').eq('refund_updated_at', t.refund_updated_at)
    if (eR) console.error('[moteur-annulation] geste non rendu', t.id, eR.message)
    return { ok: false, status: 502, code: 'echec_crs',
      error: 'L\'annulation a été refusée par le canal. Rien n\'a été annulé ni remboursé.' }
  }
  try {
    await d.alerter(t, bien, `Annulation depuis le calendrier SANS REPONSE CLAIRE du canal (${envoi.detail || 'coupure'}). `
      + `A VERIFIER chez le canal : si la reservation est annulee, ${euros(Number(t.refund_cents) || 0, t.currency)} restent a rembourser.`)
  } catch (e) { console.error('[moteur-annulation] alarme', t.id, e.message) }
  return { ok: false, status: 502, code: 'annulation_incertaine',
    error: 'Le canal n\'a pas confirmé l\'annulation. Rien n\'a été remboursé : vérification en cours, réessayez dans quelques minutes.' }
}

async function envoyerAnnulation (d, bien, snapshot, raw, bookingId) {
  let envoi
  try {
    envoi = await d.annulerCRS(bien, bookingId, payloadAnnulation(bien, snapshot, bookingId, raw))
  } catch (e) {
    console.error('[moteur-annulation] annulation exception', e.message)
    return { ok: false, certain: false, detail: 'exception' }
  }
  if (envoi && envoi.ok) return { ok: true }
  const status = envoi && envoi.status
  console.error('[moteur-annulation] annulation refusee', status)
  return { ok: false, certain: refusCertain(status), detail: `HTTP ${status ?? '?'}` }
}

module.exports = {
  SOURCE_MOTEUR, EN_COURS_TTL_MS, estVenteMoteur, bornes, payloadAnnulation,
  lireTentative, apercu, annuler, refusCertain
}
