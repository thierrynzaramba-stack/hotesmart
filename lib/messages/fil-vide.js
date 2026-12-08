// ─── Le fil vide d'une réservation directe ───────────────────────────────────
// Spec : docs/specs/spec-messages-reservation-directe.md §3.
//
// Une réservation directe (vente du moteur, `ota_name: "Offline"`) qui a un
// e-mail peut recevoir un message par e-mail — `api/channel-message.js` le fait
// déjà, et le premier envoi crée le fil. Ce qui manquait, c'est de pouvoir
// OUVRIR ce fil avant qu'il existe : la fiche du calendrier gardait son bouton
// éteint, et Messages ne connaissait que les fils bâtis depuis `messages`.
// Vécu le 7 décembre 2026 : une vente du moteur sur Ofuro Futari, impossible à
// contacter depuis HôteSmart.
//
// ⚠ UNE SEULE RÈGLE, LUE PAR LES DEUX ENDPOINTS (la fiche et la liste). La
// condition « peut recevoir un message » est celle de l'envoi, `canalPour` :
// ce qu'on peut ouvrir, c'est exactement ce qu'on peut envoyer. Une seconde
// copie de la règle finirait par allumer un bouton qui mène à un refus.

const { canalPour, CANAL, MOTIF } = require('../canal-voyageur')
const { readStatus } = require('../bookings-snapshot-status')
const { STATUTS_SANS_ARRIVEE } = require('../ecran/etat-du-code')

// Les motifs rendus quand on ne peut PAS écrire : la fiche dit pourquoi.
const MOTIF_FIL = {
  PAS_D_EMAIL:    'pas_d_email',
  SANS_CANAL:     'sans_canal',
  MESSAGERIE_OTA: 'messagerie_ota',
  ANNULEE:        'annulee',
  TERMINEE:       'terminee',
  INTROUVABLE:    'introuvable'
}

const jour = v => String(v == null ? '' : v).slice(0, 10)

/**
 * Pourquoi cette réservation ne peut PAS avoir de fil vide — ou `null` si elle
 * le peut. Ne regarde pas l'existence de messages : c'est à l'appelant, qui
 * seul sait les lire dans le bon périmètre.
 *
 * @param {object|null} snap       l'instantané du cœur (`bookings_snapshot.snapshot`)
 * @param {string}      aujourdHui le jour de Paris, AAAA-MM-JJ
 */
function motifSansFilVide (snap, aujourdHui) {
  if (!snap || typeof snap !== 'object') return MOTIF_FIL.INTROUVABLE
  const d = canalPour(snap)
  if (d.canal !== CANAL.EMAIL) {
    if (d.motif === MOTIF.PAS_D_EMAIL) return MOTIF_FIL.PAS_D_EMAIL
    if (d.motif === MOTIF.MESSAGERIE_OTA) return MOTIF_FIL.MESSAGERIE_OTA
    return MOTIF_FIL.SANS_CANAL
  }
  const statut = String(readStatus(snap) || '').toLowerCase()
  if (STATUTS_SANS_ARRIVEE.has(statut)) return MOTIF_FIL.ANNULEE
  // À venir ou en cours : le départ n'est pas passé. Un départ illisible ne
  // prouve rien : on n'ouvre pas.
  const depart = jour(snap.departure)
  if (!/^\d{4}-\d{2}-\d{2}$/.test(depart) || depart < aujourdHui) return MOTIF_FIL.TERMINEE
  return null
}

// ─── Lecture des candidats de la liste ───────────────────────────────────────
// ⚠ LECTURE DÉDIÉE ET BORNÉE. La lecture générale des instantanés de la liste
// n'a ni borne ni pagination : au-delà de 1000 lignes, PostgREST la tronque
// sans erreur (constat §11 de la spec). Celle-ci filtre en SQL (compte, source
// directe, départ à venir) et se pagine par curseur sur `id`.
const PAGE = 500
const PAGES_MAX = 20

async function lireCandidats (supabase, { userId, filtreOr, aujourdHui }) {
  const lignes = []
  let apres = null
  for (let n = 0; n < PAGES_MAX; n++) {
    let q = supabase
      .from('bookings_snapshot')
      .select('id, booking_id, property_id, created_at, snapshot')
      .eq('user_id', userId)
      .ilike('snapshot->>source', 'offline')
      .gte('snapshot->>departure', aujourdHui)
    if (filtreOr) q = q.or(filtreOr)
    if (apres) q = q.gt('id', apres)
    const { data, error } = await q.order('id', { ascending: true }).limit(PAGE)
    if (error) return { lignes: [], erreur: error.message }
    const page = data || []
    lignes.push(...page)
    if (page.length < PAGE) return { lignes, erreur: null }
    apres = page[page.length - 1].id
  }
  // Au-delà de PAGES_MAX pages, on n'invente pas la suite : on le dit.
  return { lignes, erreur: 'pages_max' }
}

// Parmi des réservations, lesquelles ont DÉJÀ un message — même hors de la
// fenêtre de six mois de la liste. Une seule requête ; si elle atteint sa
// borne, on ne sait pas pour les autres et on ÉCHOUE FERMÉ : pas de fil vide
// pour elles (montrer « aucun message » sur un fil qui en a serait faux).
const BORNE_MESSAGES = 1000

async function avecMessages (supabase, { userId, filtreOr, ids }) {
  if (!ids.length) return { ids: new Set(), sur: true }
  let q = supabase
    .from('messages')
    .select('booking_id')
    .eq('user_id', userId)
    .in('booking_id', ids)
  if (filtreOr) q = q.or(filtreOr)
  const { data, error } = await q.limit(BORNE_MESSAGES)
  if (error) return { ids: new Set(), sur: false }
  const vus = new Set((data || []).map(r => String(r.booking_id)))
  return { ids: vus, sur: (data || []).length < BORNE_MESSAGES }
}

/**
 * Les fils vides de la liste de Messages : une conversation sans message pour
 * chaque réservation directe qui en a le droit (§3), et qui n'est pas déjà
 * dans la liste.
 *
 * @param {object} p.dejaDansLaListe  Set des bookId que la liste porte déjà
 * @param {function} p.fabriquer      (ligne, snap) => conversation, fournie par
 *                                    l'endpoint pour garder UNE forme de conversation
 */
async function filsVides (supabase, { userId, filtreOr, aujourdHui, dejaDansLaListe, fabriquer }) {
  const { lignes, erreur } = await lireCandidats(supabase, { userId, filtreOr, aujourdHui })
  if (erreur) console.error('[messages] fils vides : lecture des réservations directes', erreur)
  const candidats = []
  const vus = new Set()
  for (const l of lignes) {
    const id = String(l.booking_id)
    if (vus.has(id) || dejaDansLaListe.has(id)) continue
    vus.add(id)
    if (motifSansFilVide(l.snapshot, aujourdHui) === null) candidats.push(l)
  }
  if (!candidats.length) return []
  const m = await avecMessages(supabase, { userId, filtreOr, ids: candidats.map(l => String(l.booking_id)) })
  if (!m.sur) {
    console.error('[messages] fils vides : existence des messages incertaine, aucun fil vide montré')
    return []
  }
  return candidats
    .filter(l => !m.ids.has(String(l.booking_id)))
    .map(l => ({ ...fabriquer(l, l.snapshot || {}), filVide: true }))
}

module.exports = {
  MOTIF_FIL,
  motifSansFilVide,
  filsVides,
  // pour les tests
  lireCandidats,
  avecMessages,
  PAGE,
  BORNE_MESSAGES
}
