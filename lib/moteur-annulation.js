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
// dela, une fonction est morte en route : le rejeu reprend ce qui manque.
const EN_COURS_TTL_MS = 3 * 60 * 1000
const COLONNES = 'id, user_id, property_id, status, arrival, departure, guests, amount_cents, '
  + 'gift_card_id, gift_card_cents, currency, cancellation_policy, payment_intent_id, '
  + 'provider_booking_id, guest_first_name, guest_email, lang, paid_at, '
  + 'cancelled_at, cancelled_by, refund_cents, refund_status, refund_error'

function estVenteMoteur (raw) {
  return String((raw && raw.meta && raw.meta.source) || '') === SOURCE_MOTEUR
}

// ─── Les bornes du remboursement (spec §4) ───────────────────────────────────
// La part bancaire seule ; la politique est un MINIMUM (decision de Thierry du
// 4 decembre 2026) ; hors delai, minimum 0. Une tentative deja `refunded` (un
// remboursement integral fait chez Stripe a la main) n'a plus rien a rendre.
// Annulable jusqu'au LENDEMAIN de l'arrivee (« je peux annuler les
// reservations passees J+1 » : le voyageur qui ne s'est pas presente).
function bornes (t, aujourdhui) {
  const total = Number(t && t.amount_cents) || 0
  const carte = Math.min(total, Math.max(0, Number(t && t.gift_card_cents) || 0))
  const payeBanque = total - carte
  const dejaRembourse = t && t.status === 'refunded'
  const banque = dejaRembourse ? 0 : payeBanque
  const politique = (t && t.cancellation_policy) || 'non_remboursable'
  const dansDelai = R.annulationDansLeDelai(politique, t && t.arrival, aujourdhui)
  const annulable = R.dateValide(t && t.arrival) && aujourdhui <= R.ajouterJours(t.arrival, 1)
  return {
    total, carte, payeBanque, banque, dejaRembourse, politique, dansDelai,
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

// ⚠ CLE `bkan_<tentative>`, DISTINCTE de `bkrf_` (remboursement d'un echec de
// creation, lib/moteur-creation.js). Meme cle + autre montant = Stripe refuse :
// un second montant ne peut pas partir, meme par deux clics ou deux rejeux.
async function rembourserParDefaut (supabase, t, montantCents) {
  if (!t.payment_intent_id) return { ok: false, raison: 'sans_payment_intent' }
  const k = await cleDeLHote(supabase, t.user_id)
  if (!k.ok) return { ok: false, raison: k.raison }
  try {
    const stripe = new Stripe(k.cle, { apiVersion: API_VERSION })
    await stripe.refunds.create(
      { payment_intent: t.payment_intent_id, amount: montantCents, reason: 'requested_by_customer',
        metadata: { source: 'hotesmart-annulation', tentative: String(t.id) } },
      { idempotencyKey: `bkan_${t.id}` }
    )
    return { ok: true }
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
  // une annulation faite sans le remboursement decide est de l'argent du à un
  // voyageur. `alerter` se tairait sur le second cas du meme bien dans l'heure.
  return require('./moteur-creation').alerterReveil(t, bien, cause)
}

function avecDefauts (deps = {}) {
  return {
    annulerCRS: deps.annulerCRS || annulerCRSParDefaut,
    rembourser: deps.rembourser || rembourserParDefaut,
    prevenir: deps.prevenir || prevenirParDefaut,
    alerter: deps.alerter || alerterParDefaut,
    maintenant: deps.maintenant || (() => new Date())
  }
}

const euros = (cents, devise) => `${(Number(cents) / 100).toFixed(2)} ${devise || 'EUR'}`

// ─── L'apercu : ce que la fiche montre avant le geste ────────────────────────
async function apercu (supabase, { compte, bookingId }, deps = {}) {
  const d = avecDefauts(deps)
  const t = await lireTentative(supabase, compte, bookingId)
  if (!t) return { ok: false, status: 404, code: 'vente_introuvable', error: 'Vente du moteur introuvable.' }
  const b = bornes(t, R.aujourdhuiParis(d.maintenant()))
  return {
    ok: true,
    politique: b.politique, dans_delai: b.dansDelai, annulable: b.annulable,
    total_cents: b.total, carte_cents: b.carte, banque_cents: b.payeBanque,
    deja_rembourse: b.dejaRembourse,
    minimum_cents: b.minimum, maximum_cents: b.maximum,
    carte_remonte: b.carteRemonte, devise: b.devise,
    etat: t.refund_status || null,
    rembourse_cents: t.refund_cents ?? null
  }
}

async function ecrire (supabase, id, champs) {
  const { error } = await supabase.from('booking_attempts').update(champs).eq('id', id)
  if (error) console.error('[moteur-annulation] ecriture tentative', id, error.message)
  return !error
}

// ─── Le remboursement et la fin du geste ─────────────────────────────────────
// `premierPassage` : l'e-mail d'annulation part une fois ; un rejeu ne previent
// le voyageur que si l'argent part enfin.
async function rembourserEtConclure (supabase, t, bien, d, premierPassage) {
  const montant = Number(t.refund_cents) || 0
  const devise = t.currency || 'EUR'
  // Le delai se juge au JOUR DU GESTE, comme le consommateur 5 le juge au jour
  // ou Channex renvoie l'annulation : un rejeu trois jours plus tard ne doit pas
  // faire dire a l'e-mail autre chose que ce que la carte a reellement fait.
  const b = bornes(t, R.aujourdhuiParis(t.cancelled_at ? new Date(t.cancelled_at) : d.maintenant()))
  const prevenir = async (rembourse) => {
    try {
      await d.prevenir(supabase, t, bien, {
        annulation: {
          rembourse: rembourse > 0 ? euros(rembourse, devise) : null,
          carte_remonte: b.carteRemonte,
          deja_rembourse: b.dejaRembourse,
          remboursement_en_attente: rembourse === null
        }
      })
    } catch (e) { console.error('[moteur-annulation] e-mail voyageur', t.id, e.message) }
  }

  if (montant <= 0) {
    await ecrire(supabase, t.id, { refund_status: 'aucun', refund_error: null })
    if (premierPassage) await prevenir(0)
    return { ok: true, annulee: true, remboursement: 'aucun', montant_cents: 0, devise }
  }

  await ecrire(supabase, t.id, { refund_status: 'remboursement_en_cours' })
  const r = await d.rembourser(supabase, t, montant)
  if (r && r.ok) {
    await ecrire(supabase, t.id, { refund_status: 'fait', refund_error: null })
    await prevenir(montant)
    return { ok: true, annulee: true, remboursement: 'fait', montant_cents: montant, devise }
  }

  const raison = (r && r.raison) || 'inconnue'
  await ecrire(supabase, t.id, { refund_status: 'echec', refund_error: String(raison).slice(0, 300) })
  try {
    await d.alerter(t, bien, `Reservation ANNULEE depuis le calendrier, mais le remboursement de ${euros(montant, devise)} `
      + `a ete REFUSE (${raison}). A rejouer depuis la fiche, ou a rembourser a la main chez Stripe.`)
  } catch (e) { console.error('[moteur-annulation] alarme', t.id, e.message) }
  if (premierPassage) await prevenir(null)
  return {
    ok: true, annulee: true, remboursement: 'echec', montant_cents: montant, devise,
    error: `Réservation annulée. Le remboursement de ${euros(montant, devise).replace('.', ',')} n'a pas pu partir.`
  }
}

// ─── Annuler et rembourser ───────────────────────────────────────────────────
// Rend { ok, status?, code?, error?, ...etat }. Ne leve que sur une lecture en
// panne : l'appelant rend 500.
async function annuler (supabase, { compte, identite, bien, snapshot, raw, bookingId, montantCents }, deps = {}) {
  const d = avecDefauts(deps)
  const t = await lireTentative(supabase, compte, bookingId)
  if (!t) {
    return { ok: false, status: 409, code: 'vente_introuvable',
      error: 'La vente de cette réservation est introuvable : rien n\'a été annulé ni remboursé.' }
  }

  // ─── Rejeu d'un geste deja commence ────────────────────────────────────────
  if (t.cancelled_at) {
    const age = d.maintenant().getTime() - new Date(t.cancelled_at).getTime()
    const fige = !(age < EN_COURS_TTL_MS)
    const st = t.refund_status
    if (st === 'fait' || st === 'aucun') {
      return { ok: false, status: 409, code: 'deja_annulee', error: 'Cette réservation est déjà annulée.',
        remboursement: st, montant_cents: Number(t.refund_cents) || 0, devise: t.currency || 'EUR' }
    }
    if ((st === 'annulation_en_cours' || st === 'remboursement_en_cours') && !fige) {
      return { ok: false, status: 409, code: 'en_cours', error: 'L\'annulation est en cours : patientez un instant.' }
    }
    // Une annulation morte avant la reponse du canal : on la refait si la
    // reservation est encore active (annuler deux fois ne coute rien ; ne pas
    // annuler du tout, si).
    if (st === 'annulation_en_cours' && snapshot && isActiveStatus(snapshot, 'channex')) {
      const envoi = await envoyerAnnulation(d, bien, snapshot, raw, bookingId)
      if (!envoi.ok) return envoi
    }
    // ⚠ LE MONTANT EST CELUI DU GESTE, PAS CELUI DE LA PAGE : rejouer ne decide
    // rien de nouveau.
    return rembourserEtConclure(supabase, t, bien, d, st === 'annulation_en_cours')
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
  const b = bornes(t, R.aujourdhuiParis(d.maintenant()))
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
    .update({ cancelled_at: geste, cancelled_by: identite || null,
      refund_cents: montant, refund_status: 'annulation_en_cours', refund_error: null })
    .eq('id', t.id).is('cancelled_at', null)
    .select('id')
  if (eP) throw new Error(`reservation du geste : ${eP.message}`)
  if (!pris || !pris.length) {
    return { ok: false, status: 409, code: 'en_cours', error: 'Une autre annulation de cette réservation est déjà en cours.' }
  }

  const envoi = await envoyerAnnulation(d, bien, snapshot, raw, bookingId)
  if (!envoi.ok) {
    // Rien n'est parti : le geste est RENDU, l'hote peut recommencer (et
    // choisir un autre montant). Garde sur le statut : on ne defait pas un
    // geste qu'un rejeu aurait fait avancer entre-temps.
    const { error: eR } = await supabase.from('booking_attempts')
      .update({ cancelled_at: null, cancelled_by: null, refund_cents: null, refund_status: null, refund_error: null })
      .eq('id', t.id).eq('refund_status', 'annulation_en_cours')
    if (eR) console.error('[moteur-annulation] geste non rendu', t.id, eR.message)
    return envoi
  }

  return rembourserEtConclure(supabase, { ...t, cancelled_at: geste, refund_cents: montant }, bien, d, true)
}

async function envoyerAnnulation (d, bien, snapshot, raw, bookingId) {
  let envoi
  try {
    envoi = await d.annulerCRS(bien, bookingId, payloadAnnulation(bien, snapshot, bookingId, raw))
  } catch (e) {
    console.error('[moteur-annulation] annulation exception', e.message)
    envoi = { ok: false }
  }
  if (envoi && envoi.ok) return { ok: true }
  console.error('[moteur-annulation] annulation refusee', envoi && envoi.status)
  return { ok: false, status: 502, code: 'echec_crs',
    error: 'L\'annulation n\'a pas pu être transmise. Rien n\'a été remboursé.' }
}

module.exports = {
  SOURCE_MOTEUR, EN_COURS_TTL_MS, estVenteMoteur, bornes, payloadAnnulation,
  lireTentative, apercu, annuler
}
