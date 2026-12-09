// lib/bons-cadeaux/fiche.js
// DOC : docs/kb/bons-cadeaux.md §3.17 (modif = MEME COMMIT)
// Spec : docs/specs/spec-bons-cadeaux.md §7 (B2), §17.6 — dette 179
//
// LA CARTE CADEAU SUR LA FICHE DE RESERVATION (`GET /api/calendar?booking=`).
// Une vente du moteur payee en partie (ou en tout) par carte cadeau dit sur sa
// fiche : la part carte, la part carte bancaire, la fin du code (titulaire
// seul), et — si elle a ete annulee — ce qu'est devenue la carte.
//
// ⚠ LECTURE SEULE, ET AUCUNE REGLE RECOPIEE. Le recredit a UN ecrivain, le
// consommateur 5 du dispatcher (`consommateurCarteCadeau`,
// lib/booking-changes-dispatch.js) ; la fiche relit ce qu'il a fait et, quand
// il n'a rien fait, rejoue SA decision avec SA regle (`annulationDansLeDelai`
// sur la politique FIGEE de la tentative, au jour ou le coeur a appris
// l'annulation, a Paris). Si l'une change, l'autre suit.
//
// ⚠ UNE PANNE N'EST JAMAIS UNE ABSENCE. Une lecture echouee rend
// « indisponible », jamais « pas de carte » ni « non recreditee » : la fiche
// tient, et elle ne dit rien de faux.

const R = require('./regles')

// La tentative : seulement si elle porte une carte. Le filtre `> 0` tombe sur
// l'index partiel `booking_attempts_carte_resa_idx` (lot B2).
const COLONNES_TENTATIVE = 'id, property_id, arrival, amount_cents, gift_card_id, gift_card_cents, currency, cancellation_policy'

// Lue EN PARALLELE de la reservation : son resultat n'est examine qu'une fois
// le bien de la reservation connu. Ne leve jamais.
async function lireTentativeCarte (db, { compte, bookingId, biens }) {
  try {
    const { data, error } = await db.from('booking_attempts')
      .select(COLONNES_TENTATIVE)
      .eq('user_id', compte)
      .eq('provider_booking_id', String(bookingId))
      .gt('gift_card_cents', 0)
      .in('property_id', biens)
      .limit(2)
    if (error) return { ok: false, raison: error.message }
    return { ok: true, lignes: data || [] }
  } catch (e) {
    return { ok: false, raison: e.message }
  }
}

// ─── L'etat de la carte apres annulation : la regle PURE ─────────────────────
// `recredit`    : le mouvement `recredit` de la tentative, ou null
// `evenements`  : les evenements `cancelled` de la reservation, ou null si
//                 leur lecture a echoue
// Rend null (rien a dire), ou { etat, ... } :
//   recreditee  la carte a ete rendue — DIT MEME SI la reservation a ete
//               retablie depuis : l'argent est revenu sur la carte
//   en_cours    le coeur a appris l'annulation, le dispatcher ne l'a pas encore
//               traitee (5 minutes au plus en regime normal)
//   hors_delai  traitee, et hors du delai de la politique : la carte reste
//               debitee (D6), le geste reste a l'hote
//   a_verifier  dans le delai et traitee sans recredit (echec, carte annulee
//               entre-temps : le fondateur a ete sonne), ou aucune trace de
//               l'annulation dans le journal du coeur
//   indisponible une lecture a echoue
// ⚠ PLUSIEURS ANNULATIONS (annulee, retablie, annulee) : une seule DANS le
// delai suffit a dire « a verifier ». C'est l'ecart PRUDENT, et il est voulu
// (review de la dette 179, constat 4) : le dispatcher lit le snapshot COURANT
// au moment ou il traite l'evenement, donc une annulation retablie avant son
// passage est ignoree — la fiche ne peut pas le savoir. Dans le doute, elle dit
// « a verifier » (l'hote regarde) plutot que « hors delai » (l'hote laisse
// tomber une carte qui aurait du etre rendue).
function etatDuRecredit ({ tentative, recredit, evenements, annulee }) {
  if (recredit) {
    return { etat: 'recreditee', montant_cents: Math.abs(Number(recredit.amount_cents) || 0), le: recredit.created_at || null }
  }
  if (!annulee) return null
  if (!Array.isArray(evenements)) return { etat: 'indisponible' }
  const annulations = evenements.filter(e => e && e.type === 'cancelled')
  if (!annulations.length) return { etat: 'a_verifier' }
  if (annulations.some(e => !e.processed_at)) return { etat: 'en_cours' }
  const dansLeDelai = annulations.some(e => R.annulationDansLeDelai(
    tentative.cancellation_policy, tentative.arrival,
    R.aujourdhuiParis(new Date(e.created_at || Date.now()))))
  return { etat: dansLeDelai ? 'a_verifier' : 'hors_delai' }
}

// ─── Ce que la fiche recoit ──────────────────────────────────────────────────
// `lue`       : le resultat de `lireTentativeCarte`
// `bienId`    : l'UUID du bien de la reservation lue (la tentative doit en etre)
// `annulee`   : le statut de la reservation, lu par la fiche
// `titulaire` : seul le titulaire recoit la fin du code (comme l'e-mail du
//               voyageur) ; un membre lit les montants et l'etat
// Rend { carteCadeau, requetes } : `carteCadeau` = null (pas une vente payee
// par carte), { indisponible: true }, ou le detail.
// Une reservation qui PEUT avoir ete payee par carte : une vente du moteur
// (`raw.meta.source`, regle de lib/moteur-annulation.js) ; sans `raw`, toute
// reservation directe (`Offline`, regle de lib/notif-hote-resa.js). Sert
// seulement a dire « indisponible » sur une panne : une fiche Airbnb, Booking,
// ou une saisie a la main ne laisse pas entendre qu'une carte existe peut-etre
// (review de la dette 179, constat 2). Chargements paresseux, sur ce chemin
// seulement ; un chargement rate retombe sur la regle « directe ».
function peutVenirDuMoteur (snapshot, raw) {
  if (raw && typeof raw === 'object') {
    try { return require('../moteur-annulation').estVenteMoteur(raw) } catch (e) {
      console.error('[bons-cadeaux/fiche] regle vente du moteur', e.message)
    }
  }
  return require('../notif-hote-resa').estDirecte(snapshot)
}

async function carteDeLaFiche (db, { compte, bookingId, bienId, propertyRef, annulee, titulaire, lue, snapshot, raw }) {
  if (!lue || !lue.ok) {
    console.error('[bons-cadeaux/fiche] lecture tentative', lue && lue.raison)
    let possible = true
    try { possible = peutVenirDuMoteur(snapshot, raw) } catch (e) { console.error('[bons-cadeaux/fiche] regle directe', e.message) }
    return { carteCadeau: possible ? { indisponible: true } : null, requetes: 0 }
  }
  const lignes = (lue.lignes || []).filter(l => String(l.property_id) === String(bienId))
  if (!lignes.length) return { carteCadeau: null, requetes: 0 }
  if (lignes.length > 1) {
    // Une reservation = une creation par le moteur. Deux tentatives sur la
    // meme reference : on ne choisit pas laquelle afficher.
    console.error('[bons-cadeaux/fiche] plusieurs tentatives pour', bookingId)
    return { carteCadeau: { indisponible: true }, requetes: 0 }
  }
  const t = lignes[0]
  const total = Number(t.amount_cents) || 0
  const carte = Math.min(total, Math.max(0, Number(t.gift_card_cents) || 0))

  let requetes = 1
  const recreditLu = db.from('gift_card_movements')
    .select('amount_cents, created_at')
    .eq('user_id', compte)
    .eq('booking_attempt_id', t.id)
    .eq('kind', 'recredit')
    .limit(1)
    .then(r => r, e => ({ data: null, error: e }))
  let codeLu = Promise.resolve(null)
  if (titulaire) {
    requetes++
    codeLu = db.from('gift_cards')
      .select('code_fin')
      .eq('user_id', compte)
      .eq('id', t.gift_card_id)
      .maybeSingle()
      .then(r => r, e => ({ data: null, error: e }))
  }
  let evenementsLus = Promise.resolve(null)
  if (annulee) {
    requetes++
    evenementsLus = db.from('booking_change_events')
      .select('type, created_at, processed_at')
      .eq('user_id', compte)
      .eq('booking_id', String(bookingId))
      .eq('property_id', String(propertyRef))
      .eq('type', 'cancelled')
      .order('created_at', { ascending: false })
      // Une reservation, et ses annulations : quelques lignes. La borne
      // n'existe que pour qu'aucune lecture ne soit illimitee.
      .limit(100)
      .then(r => r, e => ({ data: null, error: e }))
  }
  const [rRecredit, rCode, rEvenements] = await Promise.all([recreditLu, codeLu, evenementsLus])

  let recredit
  if (rRecredit.error) {
    console.error('[bons-cadeaux/fiche] lecture recredit', rRecredit.error.message)
    recredit = { etat: 'indisponible' }
  } else {
    let evenements = null
    if (rEvenements && rEvenements.error) console.error('[bons-cadeaux/fiche] lecture annulations', rEvenements.error.message)
    else if (rEvenements) evenements = rEvenements.data || []
    recredit = etatDuRecredit({ tentative: t, recredit: (rRecredit.data || [])[0] || null, evenements, annulee })
  }
  if (rCode && rCode.error) console.error('[bons-cadeaux/fiche] lecture code', rCode.error.message)
  const codeFin = rCode && !rCode.error && rCode.data && rCode.data.code_fin ? String(rCode.data.code_fin) : null

  const carteCadeau = {
    carte_cents: carte,
    banque_cents: total - carte,
    devise: t.currency || 'EUR',
    recredit
  }
  // `code_fin` est NOT NULL en base : son absence au titulaire est une panne,
  // et elle se DIT (review de la dette 179, constat 3).
  if (titulaire) {
    if (codeFin) carteCadeau.code_fin = codeFin
    else carteCadeau.code_indisponible = true
  }
  return { carteCadeau, requetes }
}

module.exports = { COLONNES_TENTATIVE, lireTentativeCarte, etatDuRecredit, carteDeLaFiche }
