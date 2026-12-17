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
  SANS_BIEN:      'sans_bien',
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
 * @param {*}           propertyId `bookings_snapshot.property_id`, quand l'appelant l'a
 */
function motifSansFilVide (snap, aujourdHui, propertyId) {
  if (!snap || typeof snap !== 'object') return MOTIF_FIL.INTROUVABLE
  // ⚠ L'ORDRE DES MOTIFS EST CELUI QUE L'HÔTE DOIT LIRE (review 1, constat 10) :
  // d'abord la nature du fil (OTA, sans canal), puis le séjour (annulé,
  // terminé), et l'adresse en DERNIER. Une vente annulée sans adresse ne doit
  // pas dire « pas d'adresse e-mail » : ce n'est pas ce qui l'empêche.
  const d = canalPour(snap)
  if (d.motif === MOTIF.MESSAGERIE_OTA) return MOTIF_FIL.MESSAGERIE_OTA
  if (d.canal !== CANAL.EMAIL && d.motif !== MOTIF.PAS_D_EMAIL) return MOTIF_FIL.SANS_CANAL
  const statut = String(readStatus(snap) || '').toLowerCase()
  if (STATUTS_SANS_ARRIVEE.has(statut)) return MOTIF_FIL.ANNULEE
  // À venir ou en cours : le départ n'est pas passé. Un départ illisible ne
  // prouve rien : on n'ouvre pas.
  const depart = jour(snap.departure)
  if (!/^\d{4}-\d{2}-\d{2}$/.test(depart) || depart < aujourdHui) return MOTIF_FIL.TERMINEE
  if (d.motif === MOTIF.PAS_D_EMAIL) return MOTIF_FIL.PAS_D_EMAIL
  // ⚠ SANS BIEN, L'ENVOI EST REFUSÉ (review 1, constat 5) : `requirePermission`
  // refuse un envoi sans `property_id`, et la page choisirait même le mauvais
  // endpoint. Ce qu'on ouvre, c'est ce qu'on peut envoyer.
  if (propertyId !== undefined && (propertyId == null || String(propertyId).trim() === '')) return MOTIF_FIL.SANS_BIEN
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
      .not('property_id', 'is', null)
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
// fenêtre de six mois de la liste. Par paquets de 100 identifiants (une URL
// trop longue casserait la lecture, review 1 constat 9) ; un paquet qui
// atteint sa borne, ou qui échoue, laisse ses réservations INCERTAINES, et on
// ÉCHOUE FERMÉ pour elles seules : pas de fil vide (montrer « aucun message »
// sur un fil qui en a serait faux). Les autres paquets restent servis.
const BORNE_MESSAGES = 1000
const PAQUET = 100

async function avecMessages (supabase, { userId, filtreOr, ids }) {
  const vus = new Set(), incertains = new Set()
  for (let i = 0; i < ids.length; i += PAQUET) {
    const paquet = ids.slice(i, i + PAQUET)
    let q = supabase
      .from('messages')
      .select('booking_id')
      .eq('user_id', userId)
      .in('booking_id', paquet)
    if (filtreOr) q = q.or(filtreOr)
    const { data, error } = await q.limit(BORNE_MESSAGES)
    if (error || (data || []).length >= BORNE_MESSAGES) { for (const id of paquet) incertains.add(id); continue }
    for (const r of data || []) vus.add(String(r.booking_id))
  }
  return { ids: vus, incertains }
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
async function filsVides (supabase, { userId, filtreOr, aujourdHui, dejaDansLaListe, fabriquer, candidats: dejaLus = null }) {
  // `candidats` : la lecture déjà lancée par l'appelant, EN PARALLÈLE de ses
  // propres lectures (review 1, constat 8 — case performance §7.1).
  const { lignes, erreur } = dejaLus || await lireCandidats(supabase, { userId, filtreOr, aujourdHui })
  if (erreur) console.error('[messages] fils vides : lecture des réservations directes', erreur)
  const candidats = []
  const vus = new Set()
  for (const l of lignes) {
    const id = String(l.booking_id)
    if (vus.has(id) || dejaDansLaListe.has(id)) continue
    vus.add(id)
    if (motifSansFilVide(l.snapshot, aujourdHui, l.property_id) === null) candidats.push(l)
  }
  if (!candidats.length) return []
  const m = await avecMessages(supabase, { userId, filtreOr, ids: candidats.map(l => String(l.booking_id)) })
  if (m.incertains.size) {
    console.error(`[messages] fils vides : existence des messages incertaine pour ${m.incertains.size} reservation(s), non montrees`)
  }
  return candidats
    .filter(l => !m.ids.has(String(l.booking_id)) && !m.incertains.has(String(l.booking_id)))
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
  PAQUET,
  BORNE_MESSAGES
}
