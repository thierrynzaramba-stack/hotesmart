// lib/cleaning/periodiques.js — LES BLOCS PÉRIODIQUES de la fiche ménage
// (lot 3b ; spec docs/specs/spec-fiches-menage.md §5.1 à §5.4 et §5.7 ;
// décisions D6, D7, D11, D18, D19 de Thierry).
//
// Tout bloc de la fiche — un des quatre fixes, ou un bloc ajouté — peut sortir
// du ménage classique et revenir tous les X jours, semaines ou mois :
//   - INCLUS : il s'ajoute au premier ménage de DÉPART à l'échéance ou après ;
//   - À PART : un ménage sans réservation, type « Périodique », est créé pour
//     la personne fixée dans le réglage, sept jours avant son jour.
//
// ⚠ UN SEUL WRITER. Ce module est le seul à écrire `blocs_periodiques`,
// `blocs_periodiques_suivi` et les ménages « Périodique ». Deux portes y
// mènent : le cron quotidien (`planifierSiDu`) et l'enregistrement d'un
// réglage par l'hôte (`ecrireReglage` puis `planifier` pour son logement). Le
// placement est une RÉCONCILIATION : il regarde ce qui est prévu, ce qui
// devrait l'être, et corrige l'écart — le rejouer ne change rien.
//
// ⚠ AU PLUS UN MÉNAGE PRÉVU PAR BLOC, et c'est la BASE qui le tient (index
// unique partiel `blocs_periodiques_suivi_un_prevu`) : le cron et un
// enregistrement simultanés ne placent pas deux fois. Un ménage « À part »
// créé pour rien (l'autre a gagné) est annulé AVANT toute notification.
//
// ⚠ LES DATES SONT DES JOURS « YYYY-MM-DD » DE PARIS, passés par l'appelant
// (`aujourdhui`) : le module ne lit jamais l'horloge — règle du dépôt, un test
// qui injecte le temps prend des dates figées.

const fiche = require('./fiche')
const menageHote = require('./menage-hote')
const { prestataireDuBien } = require('./prestataire-du-bien')
const { isActiveStatus } = require('../bookings-snapshot-status')

const UNITES = ['jour', 'semaine', 'mois']
const MODES = ['inclus', 'a_part']
const MAX = Object.freeze({ jour: 365, semaine: 52, mois: 24 })
const AVANCE_A_PART = 7        // jours : un ménage « À part » naît une semaine avant
const HORIZON_LIBRE = 60       // jours : où l'on cherche un jour sans séjour en cours
const HEURE_DU_PLACEMENT = 8   // heure de Paris : jamais de notification la nuit…
const HEURE_FIN_DU_PLACEMENT = 21 // … ni en fin de soirée (review 1, C8)
const MARQUEUR = 'blocs-periodiques'
const REPONSES_MAX = 20
const BLOCAGES = ['personne', 'aucun_jour']
const COLONNES = 'id, user_id, property_id, rubrique, actif, intervalle_n, intervalle_unite, mode, ' +
  'pendant_sejour, provider_id, depuis, derniere_fois, dernier_passage, blocage, maj_le'
const COLONNES_MENAGE = 'id, booking_id, departure_date, status, type, provider_id, created_at'
// Un ménage « Périodique » vide n'est annulé par le balayage qu'après ce délai :
// jamais pendant qu'une autre passe le crée (review 2, R1).
const AGE_MIN_VIDE_MS = 5 * 60 * 1000

// Les titres des quatre blocs fixes, tels que la prestataire les lit (sa page
// n'existe qu'en français) : la consigne d'un ménage « Périodique » les cite.
const TITRES_FIXES = Object.freeze({
  acces: 'Accès', deroule: 'Déroulé du ménage', equipements: 'Équipements', mise_en_place: 'Mise en place'
})

const estJour = v => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) &&
  new Date(`${v}T00:00:00Z`).toISOString().slice(0, 10) === v
const jourDe = v => String(v || '').slice(0, 10)
const plusTard = (...js) => js.filter(Boolean).sort().pop() || null
const mort = m => !m || m.status === 'cancelled' || m.status === 'orphaned'
// Deux heures de réglage égales (review 2, R2) ; deux absences le sont aussi.
const memeHeure = (a, b) => (a == null && b == null) || (a != null && b != null && Date.parse(a) === Date.parse(b))

// ⚠ UNE TABLE ABSENTE N'EST PAS UNE PANNE ICI, et c'est vrai par construction :
// sans la table, aucun réglage périodique ne peut exister. Les lectures qui
// servent d'autres écrans (tirage du contrôle, plannings) rendent alors
// « rien de périodique » au lieu de faire tomber le contrôle de tout le monde
// entre le push et le collage de la migration.
const TABLE_ABSENTE_RE = /PGRST205|42P01|schema cache|does not exist/i
function tableAbsente (error) {
  return !!error && (error.code === 'PGRST205' || error.code === '42P01' ||
    (TABLE_ABSENTE_RE.test(String(error.message || '')) && /blocs_periodiques/.test(String(error.message || ''))))
}

function plusJours (iso, n) {
  const d = new Date(`${iso}T12:00:00Z`)
  d.setUTCDate(d.getUTCDate() + n)
  return d.toISOString().slice(0, 10)
}
// Un mois de plus le 31 janvier tombe le DERNIER jour de février, pas le 3 mars.
function plusMois (iso, n) {
  const [a, m, j] = iso.split('-').map(Number)
  const total = (a * 12 + (m - 1)) + n
  const annee = Math.floor(total / 12)
  const mois = total % 12
  const dernier = new Date(Date.UTC(annee, mois + 1, 0)).getUTCDate()
  return `${annee}-${String(mois + 1).padStart(2, '0')}-${String(Math.min(j, dernier)).padStart(2, '0')}`
}
function ajouterIntervalle (iso, n, unite) {
  if (unite === 'mois') return plusMois(iso, n)
  return plusJours(iso, unite === 'semaine' ? 7 * n : n)
}

// L'échéance part du plus récent de deux jours : la dernière fois où le bloc a
// été FAIT, et le jour où la périodicité a été cochée (spec §5.7).
function echeanceDe (r) {
  const base = plusTard(jourDe(r.depuis), r.derniere_fois ? jourDe(r.derniere_fois) : null)
  return base ? ajouterIntervalle(base, Number(r.intervalle_n), r.intervalle_unite) : null
}
// Le plus tôt où le bloc peut passer, aujourd'hui compris : l'échéance, et
// jamais le jour même d'un passage déjà fait ou « pas fait » (D11 : il revient
// au ménage SUIVANT).
function plancherDe (r) {
  const apres = r.dernier_passage ? plusJours(jourDe(r.dernier_passage), 1) : null
  return plusTard(echeanceDe(r), apres)
}

// ─── Lectures ───────────────────────────────────────────────────────────────
const PAGE = 1000
const PAGES_MAX = 10
async function lirePages (fabrique) {
  const tout = []
  for (let p = 0; p < PAGES_MAX; p++) {
    const { data, error } = await fabrique().range(p * PAGE, p * PAGE + PAGE - 1)
    if (error) return { error }
    tout.push(...(data || []))
    if ((data || []).length < PAGE) return { data: tout }
  }
  return { error: { message: 'lecture trop longue' } }
}
function paquets (liste, n = 150) {
  const r = []
  for (let i = 0; i < liste.length; i += n) r.push(liste.slice(i, i + n))
  return r
}

function sansIdentifiants (r, prevu) {
  return {
    rubrique: r.rubrique, actif: !!r.actif, intervalle_n: Number(r.intervalle_n),
    intervalle_unite: r.intervalle_unite, mode: r.mode, pendant_sejour: !!r.pendant_sejour,
    provider_id: r.provider_id || null,
    derniere_fois: r.derniere_fois ? jourDe(r.derniere_fois) : null,
    echeance: r.actif ? echeanceDe(r) : null,
    prevu_le: r.actif && prevu ? jourDe(prevu.jour) : null,
    blocage: r.actif && BLOCAGES.includes(r.blocage) ? r.blocage : null
  }
}

/**
 * Les réglages périodiques d'un logement, pour l'hôte : chacun avec sa
 * prochaine échéance (une addition sur la ligne) et le jour du ménage où il
 * est prévu. `{ ok, reglages }` ou `{ panne }`.
 */
async function lireReglages (db, { userId, propertyId }) {
  const bien = String(propertyId)
  const [rR, rP] = await Promise.all([
    db.from('blocs_periodiques').select(COLONNES).eq('user_id', userId).eq('property_id', bien)
      .order('rubrique', { ascending: true }).limit(100),
    db.from('blocs_periodiques_suivi').select('bloc_periodique_id, jour')
      .eq('user_id', userId).eq('property_id', bien).eq('statut', 'prevu')
      .order('jour', { ascending: true }).limit(100)
  ])
  if (tableAbsente(rR.error) || tableAbsente(rP.error)) return { ok: true, reglages: [], absente: true }
  if (rR.error || rP.error) return { panne: true }
  const prevuDe = new Map()
  for (const p of rP.data || []) if (!prevuDe.has(p.bloc_periodique_id)) prevuDe.set(p.bloc_periodique_id, p)
  return { ok: true, reglages: (rR.data || []).map(r => sansIdentifiants(r, prevuDe.get(r.id))) }
}

/**
 * Les réglages ACTIFS d'un logement, pour la fiche de la prestataire :
 * `{ rubrique: { intervalle_n, intervalle_unite, mode } }`. `{ ok, periodiques }`.
 */
async function etiquettesDuBien (db, { userId, propertyId }) {
  const { data, error } = await db.from('blocs_periodiques')
    .select('rubrique, intervalle_n, intervalle_unite, mode')
    .eq('user_id', userId).eq('property_id', String(propertyId)).eq('actif', true).limit(100)
  if (tableAbsente(error)) return { ok: true, periodiques: {} }
  if (error) return { panne: true }
  const o = {}
  for (const r of data || []) o[r.rubrique] = { intervalle_n: Number(r.intervalle_n), intervalle_unite: r.intervalle_unite, mode: r.mode }
  return { ok: true, periodiques: o }
}

// Les titres des blocs ajoutés NOMMÉS, tous logements du compte confondus (un
// identifiant de bloc est un UUID : il n'appartient qu'à un logement).
async function titresDesBlocs (db, { userId, rubriques }) {
  const ids = [...new Set((rubriques || []).filter(fiche.estBlocAjoute).map(r => r.slice(fiche.PREFIXE_BLOC.length)))]
  const titre = new Map()
  if (!ids.length) return { ok: true, titre }
  for (const lot of paquets(ids)) {
    const { data, error } = await db.from('menage_fiche_blocs').select('id, titre')
      .eq('user_id', userId).in('id', lot)
    if (error) return { panne: true }
    for (const b of data || []) titre.set(fiche.PREFIXE_BLOC + b.id, b.titre || '')
  }
  return { ok: true, titre }
}
const titreDe = (rub, titres) => TITRES_FIXES[rub] || (titres && titres.get(rub)) || ''

/**
 * Le suivi des ménages NOMMÉS : `Map(menageId → [{ rubrique, mode, statut,
 * titre, le }])`. `statuts` borne ce qu'on lit (la prestataire ne lit que les
 * blocs PRÉVUS). Le titre d'un bloc rendu est celui COPIÉ au rendu (C9) ; un
 * bloc pas encore rendu suit le titre courant. `{ ok, suivi }` ou `{ panne }`.
 */
async function suiviDesMenages (db, { userId, menageIds, statuts = ['prevu', 'fait', 'pas_fait'], avecTitres = true }) {
  const ids = [...new Set((menageIds || []).map(String).filter(Boolean))]
  const suivi = new Map()
  if (!ids.length) return { ok: true, suivi }
  const lignes = []
  for (const lot of paquets(ids)) {
    const r = await lirePages(() => db.from('blocs_periodiques_suivi')
      .select('menage_id, rubrique, mode, statut, titre, le')
      .eq('user_id', userId).in('menage_id', lot).in('statut', statuts)
      .order('menage_id', { ascending: true }).order('rubrique', { ascending: true }))
    if (tableAbsente(r.error)) return { ok: true, suivi }
    if (r.error) return { panne: true }
    lignes.push(...r.data)
  }
  // Le planning de l'hôte ne compte que des marques : pas de titres à lire.
  const t = avecTitres ? await titresDesBlocs(db, { userId, rubriques: lignes.filter(l => !l.titre).map(l => l.rubrique) })
    : { ok: true, titre: new Map() }
  if (!t.ok) return { panne: true }
  for (const l of lignes) {
    const k = String(l.menage_id)
    if (!suivi.has(k)) suivi.set(k, [])
    suivi.get(k).push({ rubrique: l.rubrique, mode: l.mode, statut: l.statut,
      titre: l.titre || titreDe(l.rubrique, t.titre), le: l.le || null })
  }
  // Les blocs fixes d'abord, dans l'ordre de la fiche, puis les blocs ajoutés.
  const rang = r => { const i = fiche.RUBRIQUES.indexOf(r); return i >= 0 ? i : fiche.RUBRIQUES.length }
  for (const liste of suivi.values()) liste.sort((a, b) => rang(a.rubrique) - rang(b.rubrique))
  return { ok: true, suivi }
}

/**
 * Pour le TIRAGE du contrôle (lot 2, spec §5.2) : les blocs périodiques ACTIFS
 * de chaque logement, et les blocs rattachés à chaque ménage.
 * `{ ok, periodiquesDe: Map(bien → Set), rattaches: Map(menageId → { rubriques: Set, aPart }) }`.
 */
async function pourLeTirage (db, { userId, biens, menageIds }) {
  const vide = { ok: true, periodiquesDe: new Map(), rattaches: new Map() }
  if (!(biens || []).length) return vide
  const [rR, rS] = await Promise.all([
    lirePages(() => db.from('blocs_periodiques').select('id, property_id, rubrique')
      .eq('user_id', userId).in('property_id', biens.map(String)).eq('actif', true)
      .order('id', { ascending: true })),
    (async () => {
      const tout = []
      for (const lot of paquets([...new Set((menageIds || []).map(String))])) {
        const r = await lirePages(() => db.from('blocs_periodiques_suivi').select('id, menage_id, rubrique, mode')
          .eq('user_id', userId).in('menage_id', lot).neq('statut', 'annule')
          .order('id', { ascending: true }))
        if (r.error) return r
        tout.push(...r.data)
      }
      return { data: tout }
    })()
  ])
  if (tableAbsente(rR.error) || tableAbsente(rS.error)) return vide
  if (rR.error || rS.error) return { panne: true }
  const periodiquesDe = new Map()
  for (const r of rR.data) {
    const k = String(r.property_id)
    if (!periodiquesDe.has(k)) periodiquesDe.set(k, new Set())
    periodiquesDe.get(k).add(r.rubrique)
  }
  const rattaches = new Map()
  for (const s of rS.data) {
    const k = String(s.menage_id)
    if (!rattaches.has(k)) rattaches.set(k, { rubriques: new Set(), aPart: false })
    const e = rattaches.get(k)
    e.rubriques.add(s.rubrique)
    if (s.mode === 'a_part') e.aPart = true
  }
  return { ok: true, periodiquesDe, rattaches }
}

/**
 * Le PLANNING DE LA PRESTATAIRE (spec §5.2) : chaque réservation servie reçoit
 * les blocs prévus sur son ménage (`periodiques: [{ rubrique, titre }]`), et un
 * ménage « Périodique » pendant un séjour en cours reçoit `voyageurs_presents`.
 * `menages` : les lignes `menages` servies ; `bookings` : la liste du planning
 * (modifiée en place) ; `sejours` : les séjours des biens du lien — lus pour
 * le drapeau, jamais servis. Une panne ne pose rien : `{ panne }`.
 */
async function enrichirPlanning (db, { userId, menages, bookings, sejours }) {
  const jour = v => String(v || '').slice(0, 10)
  for (const b of bookings || []) {
    if (!b || b.origine !== 'hote' || b.type !== menageHote.TYPE_PERIODIQUE) continue
    const j = jour(b.departure)
    if ((sejours || []).some(x => x && x.origine !== 'hote' && String(x.propId) === String(b.propId) &&
      jour(x.arrival) < j && j < jour(x.departure))) b.voyageurs_presents = true
  }
  const s = await suiviDesMenages(db, { userId, menageIds: (menages || []).map(m => m.id), statuts: ['prevu'] })
  if (!s.ok) return s
  const parCle = new Map()
  for (const m of menages || []) {
    const l = s.suivi.get(String(m.id))
    if (l && l.length) parCle.set(`${String(m.property_id)}|${String(m.booking_id)}|${jour(m.departure_date)}`,
      l.map(x => ({ rubrique: x.rubrique, titre: x.titre })))
  }
  for (const b of bookings || []) {
    const l = b && parCle.get(`${String(b.propId)}|${String(b.id)}|${jour(b.departure)}`)
    if (l) b.periodiques = l
  }
  return { ok: true }
}

// ─── Le réglage ─────────────────────────────────────────────────────────────
function normaliserReglage (corps) {
  const actif = corps.actif === true
  if (!actif) return { actif: false }
  const n = Number(corps.intervalle_n)
  const unite = String(corps.intervalle_unite || '')
  if (!UNITES.includes(unite)) return { refus: 'unite' }
  if (!Number.isInteger(n) || n < 1 || n > MAX[unite]) return { refus: 'intervalle' }
  const mode = String(corps.mode || '')
  if (!MODES.includes(mode)) return { refus: 'mode' }
  const providerId = mode === 'a_part' ? String(corps.provider_id || '').trim() : ''
  if (mode === 'a_part' && !/^[0-9a-f-]{36}$/i.test(providerId)) return { refus: 'personne' }
  return { actif: true, intervalle_n: n, intervalle_unite: unite, mode,
    pendant_sejour: mode === 'a_part' && corps.pendant_sejour === true,
    provider_id: mode === 'a_part' ? providerId : null }
}
const memeReglage = (a, b) => !!a && !!b && !!a.actif === !!b.actif && (!a.actif || (
  Number(a.intervalle_n) === Number(b.intervalle_n) && a.intervalle_unite === b.intervalle_unite &&
  a.mode === b.mode && !!a.pendant_sejour === !!b.pendant_sejour &&
  String(a.provider_id || '') === String(b.provider_id || '')))

/**
 * Le réglage d'un bloc, écrit par l'hôte. La garde (droits, périmètre,
 * logement du compte) est chez l'appelant ; ici : le bloc existe, les valeurs
 * sont dans leurs bornes, la personne a accès au logement (mode « À part »).
 * Un réglage CHANGÉ libère d'abord ce qui était prévu (`liberer`) ; l'appelant
 * replace ensuite (`planifier`). `{ ok, reglage, change, annules }`,
 * `{ refus }` ou `{ panne }`.
 */
async function ecrireReglage (db, { userId, propertyId, rubrique, corps, par, aujourdhui, peutConfier = false, notifier }) {
  const bien = String(propertyId)
  if (!estJour(aujourdhui)) return { refus: 'jour' }
  const v = normaliserReglage(corps || {})
  if (v.refus) return v
  // ⚠ DÉCOCHER RESTE POSSIBLE SUR UN BLOC SUPPRIMÉ (review 1, C2) : sinon un
  // réglage resté actif après une panne de `oublierBloc` ne s'arrêterait plus.
  // Cocher, lui, exige un bloc qui existe.
  if (v.actif) {
    const b = await fiche.blocActif(db, { userId, propertyId: bien, rubrique })
    if (!b.ok) return b
  } else if (!fiche.estRubrique(rubrique)) return { refus: 'rubrique' }
  const { data: avant, error: eAvant } = await db.from('blocs_periodiques')
    .select('id, user_id, property_id, rubrique, actif, intervalle_n, intervalle_unite, mode, pendant_sejour, provider_id, depuis, derniere_fois, dernier_passage, blocage, maj_le')
    .eq('user_id', userId).eq('property_id', bien).eq('rubrique', rubrique).maybeSingle()
  if (eAvant) return { panne: true }
  // ⚠ « À PART » = CONFIER DES MÉNAGES À QUELQU'UN : le poser, le changer ou
  // le retirer demande le droit de l'appelant (`peutConfier`, tranché par
  // l'endpoint). Avant ou après, dès qu'un des deux réglages est « À part ».
  const aPart = (x) => !!x && !!x.actif && x.mode === 'a_part'
  if ((aPart(v) || aPart(avant)) && !peutConfier && !(avant && memeReglage(avant, v))) return { refus: 'droit' }
  if (aPart(v)) {
    const qui = await prestataireDuBien(db, userId, v.provider_id, bien)
    if (qui.erreur) return { panne: true }
    if (qui.refus) return { refus: 'personne_sans_acces', message: qui.refus }
  }
  if (!avant && !v.actif) return { ok: true, reglage: null, change: false, annules: [] }
  // Inchangé : rien à écrire. L'appelant replace quand même (`planifier`), ce
  // qui rattrape une libération qu'une panne aurait laissée à moitié (C3).
  if (avant && memeReglage(avant, v)) return { ok: true, reglage: sansIdentifiants(avant, null), change: false, annules: [] }

  const maintenant = new Date().toISOString()
  let ligne
  if (!avant) {
    const { data, error } = await db.from('blocs_periodiques').insert({
      user_id: userId, property_id: bien, rubrique, actif: true,
      intervalle_n: v.intervalle_n, intervalle_unite: v.intervalle_unite, mode: v.mode,
      pendant_sejour: v.pendant_sejour, provider_id: v.provider_id,
      depuis: aujourdhui, maj_le: maintenant, maj_par: par || null
    }).select('id, user_id, property_id, rubrique, actif, intervalle_n, intervalle_unite, mode, pendant_sejour, provider_id, depuis, derniere_fois, dernier_passage, blocage, maj_le').single()
    if (error) return { panne: true }
    ligne = data
  } else {
    const maj = v.actif
      ? { actif: true, intervalle_n: v.intervalle_n, intervalle_unite: v.intervalle_unite, mode: v.mode,
          pendant_sejour: v.pendant_sejour, provider_id: v.provider_id, blocage: null }
      : { actif: false, blocage: null }
    // ⚠ RECOCHER REPART D'AUJOURD'HUI (spec §5.7) : une vieille « dernière
    // fois » ne rend pas le bloc dû le jour même où on le recoche.
    if (v.actif && !avant.actif) maj.depuis = aujourdhui
    // ⚠ ÉCRIRE D'ABORD, LIBÉRER ENSUITE (review 2, R2). Le réglage change
    // d'heure (`maj_le`) : toute ligne « prévu » posée sous l'ancien porte
    // l'ancienne heure, et le placement la libère. Une panne de la libération
    // ci-dessous est donc rattrapée par la passe suivante — et une passe qui
    // se glisserait pendant la libération placerait sous la NOUVELLE heure.
    // (Dans l'ordre inverse, une passe glissée là recréait le ménage de
    // l'ancienne personne, que plus rien ne retirait.)
    const { data, error } = await db.from('blocs_periodiques').update({ ...maj, maj_le: maintenant, maj_par: par || null })
      .eq('id', avant.id).eq('user_id', userId).select('id, user_id, property_id, rubrique, actif, intervalle_n, intervalle_unite, mode, pendant_sejour, provider_id, depuis, derniere_fois, dernier_passage, blocage, maj_le').single()
    if (error) return { panne: true }
    ligne = data
    const l = await liberer(db, { userId, propertyId: bien, reglageId: avant.id, aujourdhui, notifier })
    if (!l.ok) return l
    return { ok: true, reglage: sansIdentifiants(ligne, null), change: true, annules: l.annules }
  }
  return { ok: true, reglage: sansIdentifiants(ligne, null), change: true, annules: [] }
}

// Le réglage d'UN bloc, pour une garde (C1 : supprimer un bloc « À part »
// demande le droit de confier). `{ ok, reglage }` (null sans réglage) ou `{ panne }`.
async function reglageDuBloc (db, { userId, propertyId, rubrique }) {
  const { data, error } = await db.from('blocs_periodiques').select('id, actif, mode')
    .eq('user_id', userId).eq('property_id', String(propertyId)).eq('rubrique', rubrique).maybeSingle()
  if (tableAbsente(error)) return { ok: true, reglage: null }
  if (error) return { panne: true }
  return { ok: true, reglage: data || null }
}

/**
 * Le bloc ajouté SUPPRIMÉ (lot 3a) : sa périodicité s'éteint avec lui, et ce
 * qui était prévu est retiré. Rien à faire pour un bloc jamais périodique.
 */
async function oublierBloc (db, { userId, propertyId, rubrique, aujourdhui, notifier }) {
  const { data, error } = await db.from('blocs_periodiques').select('id, actif')
    .eq('user_id', userId).eq('property_id', String(propertyId)).eq('rubrique', rubrique).maybeSingle()
  if (tableAbsente(error)) return { ok: true, annules: [] }
  if (error) return { panne: true }
  if (!data) return { ok: true, annules: [] }
  if (data.actif) {
    const { error: e } = await db.from('blocs_periodiques').update({ actif: false, blocage: null, maj_le: new Date().toISOString() })
      .eq('id', data.id).eq('user_id', userId)
    if (e) return { panne: true }
  }
  return await liberer(db, { userId, propertyId, reglageId: data.id, aujourdhui, notifier })
}

// Ce qui était PRÉVU pour un réglage, et pas encore fait, est retiré ; un
// ménage « Périodique » qui ne porte plus rien est annulé, et sa personne
// prévenue (s'il est à venir). Sur un ménage déjà FAIT sans réponse, la ligne
// passe « pas fait » (D11 : non coché), sans auteur — et ne reste pas
// « prévue » à jamais sur un réglage décoché que plus rien ne relit (C3).
async function liberer (db, { userId, propertyId, reglageId, aujourdhui, notifier }) {
  const bien = String(propertyId)
  const { data: rows, error } = await db.from('blocs_periodiques_suivi').select('id, menage_id')
    .eq('user_id', userId).eq('bloc_periodique_id', reglageId).eq('statut', 'prevu')
  if (error) return { panne: true }
  if (!(rows || []).length) return { ok: true, annules: [] }
  const { data: menages, error: eM } = await db.from('menages').select(COLONNES_MENAGE)
    .eq('user_id', userId).eq('property_id', bien).in('id', rows.map(r => r.menage_id))
  if (eM) return { panne: true }
  const parId = new Map((menages || []).map(m => [String(m.id), m]))
  const faits = await faitsDuBien(db, { userId, propertyId: bien, menages: menages || [] })
  if (!faits.ok) return faits
  const annules = []
  for (const row of rows) {
    const m = parId.get(String(row.menage_id))
    if (m && !mort(m) && faits.estFait(m)) {
      const { error: eF } = await db.from('blocs_periodiques_suivi').update({ statut: 'pas_fait', le: new Date().toISOString() })
        .eq('id', row.id).eq('user_id', userId).eq('statut', 'prevu')
      if (eF) return { panne: true }
      const a = await avancer(db, { userId, reglageId, jour: jourDe(m.departure_date), fait: false })
      if (!a.ok) return a
      continue
    }
    const r = await retirerLigne(db, { userId, propertyId: bien, ligne: row, menage: m, aujourdhui, notifier,
      raison: 'Tâche périodique retirée par l\'hôte.' })
    if (!r.ok) return r
    if (r.annule) annules.push(r.annule)
  }
  return { ok: true, annules }
}

// Retirer UNE ligne « prévu ». ⚠ POUR UN MÉNAGE « PÉRIODIQUE », L'ANNULATION
// PASSE AVANT LA SUPPRESSION de sa dernière ligne (review 2, R1) : dans
// l'autre ordre, une panne entre les deux laissait un ménage confié, vide, que
// plus rien ne relisait. Ici, une panne laisse la ligne sur un ménage annulé,
// que la passe suivante retire sans rien annoncer. Et le SMS de retrait ne
// part qu'une fois : l'annulation se compte (C5).
async function retirerLigne (db, { userId, propertyId, ligne, menage, aujourdhui, notifier, raison, nomBien }) {
  let annule = null
  if (menage && !mort(menage) && menage.type === menageHote.TYPE_PERIODIQUE) {
    const a = await annulerSiVide(db, { userId, propertyId, menage, aujourdhui, notifier, raison, nomBien, sauf: ligne.id })
    if (!a.ok) return a
    annule = a.annule
  }
  const { data: retire, error } = await db.from('blocs_periodiques_suivi').delete()
    .eq('id', ligne.id).eq('user_id', userId).eq('statut', 'prevu').select('id')
  if (error) return { panne: true }
  return { ok: true, retire: (retire || []).length > 0, annule }
}

// Un ménage « Périodique » sans plus aucun bloc prévu n'a plus d'objet.
// `sauf` : la ligne qu'on s'apprête à retirer — elle ne compte pas.
async function annulerSiVide (db, { userId, propertyId, menage, aujourdhui, notifier, raison, nomBien, sauf = null, prevenir = true }) {
  let q = db.from('blocs_periodiques_suivi').select('id')
    .eq('user_id', userId).eq('menage_id', menage.id).eq('statut', 'prevu')
  if (sauf) q = q.neq('id', sauf)
  const { data: reste, error } = await q.limit(1)
  if (error) return { panne: true }
  if ((reste || []).length) return { ok: true, annule: null }
  // ⚠ L'ANNULATION SE COMPTE (C5) : si une autre passe l'a déjà faite, on ne
  // journalise ni ne prévient une seconde fois.
  const { data: annule, error: eU } = await db.from('menages').update({ status: 'cancelled', updated_at: new Date().toISOString(),
    assignment_reason: raison }).eq('user_id', userId).eq('id', menage.id).neq('status', 'cancelled').select('id')
  if (eU) return { panne: true }
  if (!(annule || []).length) return { ok: true, annule: null }
  await db.from('menage_assignment_log').insert({
    user_id: userId, menage_id: menage.id, event: 'cancelled',
    from_provider_id: menage.provider_id || null, to_provider_id: null, actor: 'system', reason: raison
  })
  const jour = jourDe(menage.departure_date)
  if (prevenir && menage.provider_id && jour >= aujourdhui && notifier) {
    try {
      // Le nom du logement (C6) : une prestataire en a souvent plusieurs.
      const propertyName = nomBien !== undefined ? nomBien : await nomDuBien(db, userId, propertyId)
      await notifier.retrait({ userId, providerId: menage.provider_id, propertyName, propertyId: String(propertyId), departureDate: jour })
    } catch (e) { console.error('[periodiques] notification de retrait echec', e && e.message) }
  }
  return { ok: true, annule: { id: menage.id, booking_id: menage.booking_id, departure_date: jour } }
}

// Best-effort : sans lui, le message part sans nom de logement, il ne part pas moins.
async function nomDuBien (db, userId, propertyId) {
  const { data, error } = await db.from('properties').select('name')
    .eq('user_id', userId).eq('provider_property_id', String(propertyId)).maybeSingle()
  if (error) console.error('[periodiques] nom du bien illisible', error.message)
  return (data && data.name) || null
}

async function faitsDuBien (db, { userId, propertyId, menages }) {
  const jours = (menages || []).map(m => jourDe(m.departure_date)).filter(Boolean).sort()
  const cles = new Set()
  if (jours.length) {
    const r = await lirePages(() => db.from('menage_done').select('booking_id, departure_date')
      .eq('user_id', userId).eq('property_id', String(propertyId)).gte('departure_date', jours[0])
      .order('departure_date', { ascending: true }).order('booking_id', { ascending: true }))
    if (r.error) return { panne: true }
    for (const d of r.data) cles.add(`${d.booking_id}|${jourDe(d.departure_date)}`)
  }
  return { ok: true, estFait: m => cles.has(`${m.booking_id}|${jourDe(m.departure_date)}`) }
}

// ─── Au « Fait » (D11) ──────────────────────────────────────────────────────
function normaliserReponses (reponses) {
  if (!Array.isArray(reponses)) return null
  const m = new Map()
  for (const r of reponses.slice(0, REPONSES_MAX)) {
    if (!r || typeof r !== 'object' || !fiche.estRubrique(r.rubrique)) continue
    m.set(r.rubrique, r.fait === true)
  }
  return m
}

/**
 * Les réponses de la prestataire à l'étape « Blocs périodiques ». Seuls les
 * blocs RÉPONDUS s'écrivent (cochés = fait, décochés = pas fait) ; un bloc
 * absent de la liste reste prévu, et le placement le passera « pas fait ». Une
 * réponse remplace un « pas fait » posé SANS réponse (`par` vide) — la file
 * hors ligne arrive parfois après l'écran de l'hôte —, jamais une réponse.
 * Idempotent : la file rejoue. `{ ok, faits, pasFaits }` ou `{ panne }`.
 */
async function rendreAuFait (db, { userId, menage, reponses, providerId, maintenant = new Date().toISOString() }) {
  const voulues = normaliserReponses(reponses)
  if (!voulues || !voulues.size || !menage || !menage.id) return { ok: true, faits: 0, pasFaits: 0 }
  const { data: rows, error } = await db.from('blocs_periodiques_suivi')
    .select('id, bloc_periodique_id, rubrique, statut, par')
    .eq('user_id', userId).eq('menage_id', menage.id)
  if (tableAbsente(error)) return { ok: true, faits: 0, pasFaits: 0 }
  if (error) return { panne: true }
  const aEcrire = (rows || []).filter(r => voulues.has(r.rubrique) &&
    (r.statut === 'prevu' || (r.statut === 'pas_fait' && !r.par)))
  if (!aEcrire.length) return { ok: true, faits: 0, pasFaits: 0 }
  const t = await titresDesBlocs(db, { userId, rubriques: aEcrire.map(r => r.rubrique) })
  if (!t.ok) return t
  const jour = jourDe(menage.departure_date)
  let faits = 0, pasFaits = 0
  for (const r of aEcrire) {
    const fait = voulues.get(r.rubrique)
    let q = db.from('blocs_periodiques_suivi').update({
      statut: fait ? 'fait' : 'pas_fait', par: providerId || null, le: maintenant,
      titre: fiche.estBlocAjoute(r.rubrique) ? (t.titre.get(r.rubrique) || null) : null
    }).eq('id', r.id).eq('user_id', userId).eq('statut', r.statut)
    if (r.statut === 'pas_fait') q = q.is('par', null)
    const { error: eU } = await q
    if (eU) return { panne: true }
    const a = await avancer(db, { userId, reglageId: r.bloc_periodique_id, jour, fait })
    if (!a.ok) return a
    if (fait) faits++; else pasFaits++
  }
  return { ok: true, faits, pasFaits }
}

// « Le plus récent l'emporte », écrit en deux mises à jour conditionnelles :
// rejouée ou croisée avec une autre, aucune ne recule la date.
async function avancer (db, { userId, reglageId, jour, fait }) {
  for (const col of fait ? ['dernier_passage', 'derniere_fois'] : ['dernier_passage']) {
    const [a, b] = await Promise.all([
      db.from('blocs_periodiques').update({ [col]: jour }).eq('id', reglageId).eq('user_id', userId).is(col, null),
      db.from('blocs_periodiques').update({ [col]: jour }).eq('id', reglageId).eq('user_id', userId).lt(col, jour)
    ])
    if (a.error || b.error) return { panne: true }
  }
  return { ok: true }
}

// Un ménage « Périodique » déplacé par l'hôte : son suivi suit le jour.
async function suivreLeJour (db, { userId, menageId, jour }) {
  const { error } = await db.from('blocs_periodiques_suivi').update({ jour })
    .eq('user_id', userId).eq('menage_id', menageId)
  if (error && !tableAbsente(error)) return { panne: true }
  return { ok: true }
}

// ─── Le placement ───────────────────────────────────────────────────────────
// Un jour est LIBRE quand aucun séjour n'y est EN COURS : un jour d'arrivée et
// un jour de départ comptent comme libres (le logement l'est le matin).
function premierJourLibre (debut, sejours, horizon = HORIZON_LIBRE) {
  for (let k = 0; k <= horizon; k++) {
    const d = plusJours(debut, k)
    if (!sejours.some(s => s.arrival < d && d < s.departure)) return d
  }
  return null
}

function notificateurParDefaut () {
  // ⚠ CHARGÉ À LA DEMANDE : le module d'envoi ouvre un client et charge l'envoi
  // de SMS ; le placement d'un logement sans ménage « À part » n'en a pas besoin.
  const n = require('./notifier-prestataire')
  const { adressePublique } = require('../adresse-publique')
  const lien = `${adressePublique()}/apps/menages/public`
  return {
    assignation: (o) => n.notifierAssignation({ ...o, lien }),
    retrait: (o) => n.notifierRetrait({ ...o, lien })
  }
}

/**
 * LE PLACEMENT d'un logement (ou de tous, sans `propertyId`) : pour chaque
 * bloc périodique actif, ce qui est prévu est confronté à ce qui devrait
 * l'être, et l'écart est corrigé. Voir spec §5.7.
 * `{ ok, bilan }` ou `{ panne }` (une panne sur un logement n'arrête pas les
 * autres : elle se compte dans `bilan.pannes`).
 */
async function planifier (db, { userId = null, propertyId = null, aujourdhui, notifier = null, seulement = null, maintenant = Date.now() } = {}) {
  if (!estJour(aujourdhui)) return { panne: true }
  // `seulement` : les logements (« compte|logement ») à rejouer, et eux seuls
  // (le cron ne refait que ceux d'une passe en panne — review 1, C8).
  const garde = Array.isArray(seulement) ? new Set(seulement.map(String)) : null
  // ⚠ LES LIGNES « PRÉVU » D'UN RÉGLAGE DÉCOCHÉ SE LIBÈRENT AUSSI (review 1,
  // C3) : une libération ratée, ou un placement qui a lu le réglage juste
  // avant qu'il soit décoché, laisserait sinon une marque « prévu » — et un
  // ménage « Périodique » — que plus rien ne relit.
  // ⚠ ELLES SE LISENT AVANT LES RÉGLAGES (review 2, R3) : une ligne posée
  // entre les deux lectures par un réglage tout juste coché aurait été prise
  // pour une orpheline, et son ménage annulé. Une ligne déjà là dont le
  // réglage n'est pas actif à la lecture suivante l'est vraiment.
  // Une requête NEUVE par page : un constructeur de requête se modifie en place.
  const rP = await lirePages(() => {
    let q = db.from('blocs_periodiques_suivi').select('id, user_id, property_id, bloc_periodique_id').eq('statut', 'prevu')
    if (userId) q = q.eq('user_id', userId)
    if (propertyId) q = q.eq('property_id', String(propertyId))
    return q.order('id', { ascending: true })
  })
  const r = await lirePages(() => {
    let q = db.from('blocs_periodiques').select(COLONNES).eq('actif', true)
    if (userId) q = q.eq('user_id', userId)
    if (propertyId) q = q.eq('property_id', String(propertyId))
    return q.order('id', { ascending: true })
  })
  if (tableAbsente(r.error) || tableAbsente(rP.error)) return { ok: true, bilan: { biens: 0, places: 0, crees: 0, retires: 0, pasFaits: 0, annules: 0, pannes: 0, enPanne: [] } }
  if (r.error || rP.error) return { panne: true }
  const actifs = new Set(r.data.map(g => g.id))
  const orphelins = new Map()
  for (const p of rP.data) {
    if (actifs.has(p.bloc_periodique_id)) continue
    orphelins.set(p.bloc_periodique_id, { userId: p.user_id, propertyId: String(p.property_id) })
  }
  const parBien = new Map()
  for (const g of r.data) {
    const k = `${g.user_id}|${g.property_id}`
    if (garde && !garde.has(k)) continue
    if (!parBien.has(k)) parBien.set(k, [])
    parBien.get(k).push(g)
  }
  const bilan = { biens: parBien.size, places: 0, crees: 0, retires: 0, pasFaits: 0, annules: 0, pannes: 0, enPanne: [] }
  const enPanne = new Set()
  const notif = () => notifier || notificateurParDefaut()
  for (const [reglageId, o] of orphelins) {
    const k = `${o.userId}|${o.propertyId}`
    if (garde && !garde.has(k)) continue
    try {
      // Relu juste avant : recoché entre-temps, il n'est plus orphelin (R3).
      const { data: etat, error: eE } = await db.from('blocs_periodiques').select('actif')
        .eq('id', reglageId).eq('user_id', o.userId).maybeSingle()
      if (eE) { enPanne.add(k); continue }
      if (etat && etat.actif) continue
      const l = await liberer(db, { userId: o.userId, propertyId: o.propertyId, reglageId, aujourdhui, notifier: notif() })
      if (!l.ok) { enPanne.add(k); continue }
      bilan.annules += l.annules.length
    } catch (e) {
      console.error('[periodiques] liberation d un reglage decoche :', e && e.message)
      enPanne.add(k)
    }
  }
  for (const [k, regs] of parBien) {
    try {
      const b = await planifierBien(db, { userId: regs[0].user_id, propertyId: String(regs[0].property_id), regs, aujourdhui,
        notifier: notif(), maintenant })
      if (!b.ok) { enPanne.add(k); continue }
      for (const c of ['places', 'crees', 'retires', 'pasFaits', 'annules']) bilan[c] += b[c]
    } catch (e) {
      console.error('[periodiques] placement d un logement :', e && e.message)
      enPanne.add(k)
    }
  }
  bilan.enPanne = [...enPanne]
  bilan.pannes = enPanne.size
  return { ok: true, bilan }
}

async function planifierBien (db, { userId, propertyId, regs, aujourdhui, notifier, maintenant = Date.now() }) {
  const bien = String(propertyId)
  const out = { ok: true, places: 0, crees: 0, retires: 0, pasFaits: 0, annules: 0 }
  const ids = regs.map(g => g.id)
  const [rBien, rPrevus, rFuturs] = await Promise.all([
    db.from('properties').select('name, archive_le').eq('user_id', userId).eq('provider_property_id', bien).maybeSingle(),
    db.from('blocs_periodiques_suivi').select('id, bloc_periodique_id, menage_id, rubrique, mode, jour, reglage_le')
      .eq('user_id', userId).eq('property_id', bien).eq('statut', 'prevu').in('bloc_periodique_id', ids),
    // Les ménages à venir, dans l'ordre : la lecture n'a besoin que des
    // premiers (le plus proche gagne), donc une borne ne trompe pas.
    db.from('menages').select(COLONNES_MENAGE).eq('user_id', userId).eq('property_id', bien)
      .gte('departure_date', aujourdhui).order('departure_date', { ascending: true }).limit(500)
  ])
  if (rBien.error || rPrevus.error || rFuturs.error) return { panne: true }
  const prevus = rPrevus.data || []
  const futurs = (rFuturs.data || []).filter(m => !mort(m))
  const connus = new Map(futurs.map(m => [String(m.id), m]))
  const manquants = [...new Set(prevus.map(p => String(p.menage_id)))].filter(id => !connus.has(id))
  if (manquants.length) {
    const { data, error } = await db.from('menages').select(COLONNES_MENAGE)
      .eq('user_id', userId).in('id', manquants)
    if (error) return { panne: true }
    for (const m of data || []) connus.set(String(m.id), m)
  }
  const faits = await faitsDuBien(db, { userId, propertyId: bien, menages: [...connus.values()] })
  if (!faits.ok) return faits
  const archive = !!(rBien.data && rBien.data.archive_le)
  const nomBien = (rBien.data && rBien.data.name) || null
  // ⚠ UN BLOC AJOUTÉ SUPPRIMÉ N'EST PLUS PÉRIODIQUE (review 1, C2) : si
  // `oublierBloc` a échoué à la suppression, son réglage resterait actif sur
  // un bloc invisible — des ménages et des SMS sans fin. On l'éteint ici.
  let ajoutesActifs = null
  if (regs.some(g => fiche.estBlocAjoute(g.rubrique))) {
    const lb = await fiche.lireBlocs(db, { userId, propertyId: bien })
    if (!lb.ok) return { panne: true }
    ajoutesActifs = new Set(lb.blocs.map(x => x.id))
  }

  // Les séjours, pour les blocs « À part » qui attendent un logement libre.
  let sejours = null
  const lireSejours = async () => {
    if (sejours) return sejours
    const fin = plusJours(aujourdhui, AVANCE_A_PART + HORIZON_LIBRE + 1)
    const lus = await lirePages(() => db.from('bookings_snapshot').select('booking_id, snapshot')
      .eq('user_id', userId).eq('property_id', bien)
      .gte('snapshot->>departure', aujourdhui).lte('snapshot->>arrival', fin)
      .order('booking_id', { ascending: true }))
    if (lus.error) throw new Error('sejours illisibles : ' + lus.error.message)
    sejours = lus.data.filter(l => l.snapshot && isActiveStatus(l.snapshot))
      .map(l => ({ arrival: jourDe(l.snapshot.arrival), departure: jourDe(l.snapshot.departure) }))
      .filter(s => estJour(s.arrival) && estJour(s.departure))
    return sejours
  }
  let titres = null
  const titresDuBien = async () => {
    if (titres) return titres
    const t = await titresDesBlocs(db, { userId, rubriques: regs.map(g => g.rubrique) })
    if (!t.ok) throw new Error('titres illisibles')
    titres = t.titre
    return titres
  }
  const futursDisponibles = () => futurs.filter(m => !mort(m) && !faits.estFait(m))

  for (const g of regs) {
    if (ajoutesActifs && fiche.estBlocAjoute(g.rubrique) && !ajoutesActifs.has(g.rubrique)) {
      const { error } = await db.from('blocs_periodiques').update({ actif: false, blocage: null, maj_le: new Date().toISOString() })
        .eq('id', g.id).eq('user_id', userId)
      if (error) return { panne: true }
      const l = await liberer(db, { userId, propertyId: bien, reglageId: g.id, aujourdhui, notifier })
      if (!l.ok) return l
      out.annules += l.annules.length
      continue
    }
    const lignes = prevus.filter(p => p.bloc_periodique_id === g.id)
    let tenant = null
    // 1. Ce qui ne tient plus : ménage annulé, ou fait sans réponse.
    for (const p of lignes) {
      const m = connus.get(String(p.menage_id))
      if (mort(m)) {
        // « À part » supprimé par l'hôte : la tâche est REPORTÉE (spec §5.7),
        // le passage compte pour que le suivant vienne après ce jour. Mais un
        // ménage annulé PAR NOUS (réglage changé depuis, ou libération restée
        // à mi-chemin — review 2, R1 et R2) n'est pas un report : la ligne part.
        if (p.mode === 'a_part' && memeHeure(p.reglage_le, g.maj_le)) {
          const { error } = await db.from('blocs_periodiques_suivi').update({ statut: 'annule', le: new Date().toISOString() })
            .eq('id', p.id).eq('user_id', userId).eq('statut', 'prevu')
          if (error) return { panne: true }
          const a = await avancer(db, { userId, reglageId: g.id, jour: jourDe(p.jour), fait: false })
          if (!a.ok) return a
          g.dernier_passage = plusTard(g.dernier_passage ? jourDe(g.dernier_passage) : null, jourDe(p.jour))
        } else {
          const { error } = await db.from('blocs_periodiques_suivi').delete()
            .eq('id', p.id).eq('user_id', userId).eq('statut', 'prevu')
          if (error) return { panne: true }
        }
        out.retires++
        continue
      }
      if (faits.estFait(m)) {
        // D11 : non coché = pas fait. `par` vide : une réponse arrivée ensuite
        // (file hors ligne) l'emportera.
        const { error } = await db.from('blocs_periodiques_suivi').update({ statut: 'pas_fait', le: new Date().toISOString() })
          .eq('id', p.id).eq('user_id', userId).eq('statut', 'prevu')
        if (error) return { panne: true }
        const jour = jourDe(m.departure_date)
        const a = await avancer(db, { userId, reglageId: g.id, jour, fait: false })
        if (!a.ok) return a
        g.dernier_passage = plusTard(g.dernier_passage ? jourDe(g.dernier_passage) : null, jour)
        out.pasFaits++
        continue
      }
      tenant = { p, m }
    }

    const plancher = plancherDe(g)
    const debut = plusTard(plancher, aujourdhui)

    // 2. Ce qui tient encore se garde, ou se libère.
    if (tenant) {
      const j = jourDe(tenant.m.departure_date)
      let garder
      // ⚠ UNE LIGNE POSÉE SOUS UN RÉGLAGE ANTÉRIEUR SE LIBÈRE (review 2, R2) :
      // personne, mode ou fréquence ont changé depuis. Un ménage que l'hôte a
      // déplacé, lui, garde l'heure de son réglage (C4).
      if (!memeHeure(tenant.p.reglage_le, g.maj_le)) garder = false
      else if (tenant.p.mode !== g.mode) garder = false
      else if (g.mode === 'inclus') {
        const premier = futursDisponibles().find(m => !menageHote.estMenageDeLHote(m) && jourDe(m.departure_date) >= debut)
        garder = !menageHote.estMenageDeLHote(tenant.m) && j >= plancher &&
          (j <= aujourdhui || !premier || j <= jourDe(premier.departure_date))
      } else {
        // ⚠ UN MÉNAGE « PÉRIODIQUE » CRÉÉ RESTE OÙ IL EST, quel que soit son
        // jour (spec §5.7 ; review 1, C4) : l'hôte a pu l'avancer ou le
        // retarder, et le défaire coûtait un retrait et une assignation à la
        // prestataire. Changer le réglage le libère (`ecrireReglage`).
        garder = true
      }
      if (garder) { await poserBlocage(db, userId, g, null); continue }
      const rl = await retirerLigne(db, { userId, propertyId: bien, ligne: tenant.p, menage: tenant.m, aujourdhui, notifier,
        raison: 'Tâche périodique replacée.', nomBien })
      if (!rl.ok) return rl
      if (rl.retire) out.retires++
      if (rl.annule) { out.annules++; tenant.m.status = 'cancelled' }
    }

    // 3. Placer.
    if (g.mode === 'inclus') {
      const premier = futursDisponibles().find(m => !menageHote.estMenageDeLHote(m) && jourDe(m.departure_date) >= debut)
      if (premier) {
        const ins = await poserPrevu(db, { userId, propertyId: bien, g, menage: premier })
        if (!ins.ok) return ins
        if (ins.pose) out.places++
      }
      await poserBlocage(db, userId, g, null)
      continue
    }

    if (archive) { await poserBlocage(db, userId, g, null); continue }
    const jour = g.pendant_sejour ? debut : premierJourLibre(debut, await lireSejours())
    if (!jour) { await poserBlocage(db, userId, g, 'aucun_jour'); continue }
    if (jour > plusJours(aujourdhui, AVANCE_A_PART)) { await poserBlocage(db, userId, g, null); continue }
    if (!g.provider_id) { await poserBlocage(db, userId, g, 'personne'); continue }
    const qui = await prestataireDuBien(db, userId, g.provider_id, bien)
    if (qui.erreur) return { panne: true }
    if (qui.refus) { await poserBlocage(db, userId, g, 'personne'); continue }

    // Deux blocs « À part » le même jour pour la même personne partagent un
    // ménage.
    const partage = futursDisponibles().find(m => m.type === menageHote.TYPE_PERIODIQUE &&
      jourDe(m.departure_date) === jour && String(m.provider_id || '') === String(g.provider_id))
    if (partage) {
      const ins = await poserPrevu(db, { userId, propertyId: bien, g, menage: partage })
      if (!ins.ok) return ins
      if (ins.pose) out.places++
      await poserBlocage(db, userId, g, null)
      continue
    }
    const c = await creerMenagePeriodique(db, { userId, propertyId: bien, g, jour, prof: qui.prof, nomBien,
      titre: titreDe(g.rubrique, await titresDuBien()), aujourdhui, notifier })
    if (!c.ok) return c
    if (c.menage) { futurs.push(c.menage); connus.set(String(c.menage.id), c.menage); out.crees++; out.places++ }
    await poserBlocage(db, userId, g, null)
  }

  // 4. ⚠ UN MÉNAGE « PÉRIODIQUE » À VENIR RESTÉ SANS AUCUNE LIGNE « PRÉVU »
  // N'A PLUS D'OBJET (review 2, R1) : une libération interrompue, deux
  // réglages libérés en même temps sur un ménage partagé, un réglage effacé.
  // Il est annulé et sa personne prévenue — seulement s'il a plus de 5 minutes,
  // pour ne jamais croiser une passe qui est en train de le créer.
  const candidats = futursDisponibles().filter(m => m.type === menageHote.TYPE_PERIODIQUE &&
    m.created_at && maintenant - Date.parse(m.created_at) > AGE_MIN_VIDE_MS)
  if (candidats.length) {
    const { data: lignes, error } = await db.from('blocs_periodiques_suivi').select('menage_id')
      .eq('user_id', userId).eq('property_id', bien).eq('statut', 'prevu').in('menage_id', candidats.map(m => m.id))
    if (error) return { panne: true }
    const portes = new Set((lignes || []).map(l => String(l.menage_id)))
    for (const m of candidats) {
      if (portes.has(String(m.id))) continue
      const a = await annulerSiVide(db, { userId, propertyId: bien, menage: m, aujourdhui, notifier,
        raison: 'Ménage périodique sans tâche.', nomBien })
      if (!a.ok) return a
      if (a.annule) { out.annules++; m.status = 'cancelled' }
    }
  }
  return out
}

async function poserBlocage (db, userId, g, blocage) {
  if ((g.blocage || null) === blocage) return
  const { error } = await db.from('blocs_periodiques').update({ blocage }).eq('id', g.id).eq('user_id', userId)
  if (error) console.error('[periodiques] blocage non ecrit :', error.message)
  else g.blocage = blocage
}

// Une ligne « prévu ». `pose: false` : un autre placement a gagné (l'index
// unique partiel), rien à faire.
async function poserPrevu (db, { userId, propertyId, g, menage }) {
  const { error } = await db.from('blocs_periodiques_suivi').insert({
    user_id: userId, property_id: String(propertyId), bloc_periodique_id: g.id, menage_id: menage.id,
    rubrique: g.rubrique, mode: g.mode, jour: jourDe(menage.departure_date), statut: 'prevu',
    reglage_le: g.maj_le || null
  })
  if (error && String(error.code) === '23505') return { ok: true, pose: false }
  if (error) return { panne: true }
  return { ok: true, pose: true }
}

// Le ménage « À part » : un ménage de l'hôte (`hote-…`), type « Périodique »,
// confié à la personne du réglage. ⚠ LA LIGNE « PRÉVU » D'ABORD, LA
// NOTIFICATION ENSUITE : si un placement simultané a gagné, notre ménage est
// annulé en silence — personne n'a été prévenu d'un ménage qui n'existe pas.
async function creerMenagePeriodique (db, { userId, propertyId, g, jour, prof, nomBien, titre, aujourdhui, notifier }) {
  const libelle = menageHote.libelleDuType(menageHote.TYPE_PERIODIQUE)
  const bookingId = menageHote.nouvelIdentifiant()
  const maintenant = new Date().toISOString()
  const raison = `Tâche périodique (${titre || 'bloc de la fiche'}), confiée à ${prof.first_name || 'la prestataire'}.`
  const { data: cree, error } = await db.from('menages').insert({
    user_id: userId, property_id: String(propertyId), booking_id: bookingId, departure_date: jour,
    provider_id: prof.id, status: 'accepted', assigned_by: 'manual', accepted_at: maintenant,
    type: menageHote.TYPE_PERIODIQUE, assignment_reason: raison
  }).select('id, booking_id, departure_date, status, type, provider_id, created_at').single()
  if (error) return { panne: true }
  const ins = await poserPrevu(db, { userId, propertyId, g, menage: cree })
  if (!ins.ok || !ins.pose) {
    await db.from('menages').update({ status: 'cancelled', updated_at: new Date().toISOString(),
      assignment_reason: 'Doublon d\'un placement simultané.' }).eq('user_id', userId).eq('id', cree.id)
    return ins.ok ? { ok: true, menage: null } : ins
  }
  // La consigne : LA NOTE DU MÉNAGE (même table que « Ajouter un ménage »).
  // Un échec ne défait rien : l'app montre de toute façon « À faire aussi ».
  const consigne = `Tâche périodique : ${titre || 'voir la fiche du logement'}. Les étapes sont dans la fiche du logement.`
  const { error: eNote } = await db.from('menage_comments').upsert({
    user_id: userId, booking_id: bookingId, departure_date: jour, property_id: String(propertyId),
    comment: consigne, updated_at: maintenant
  }, { onConflict: 'user_id,booking_id,departure_date' })
  if (eNote) console.error('[periodiques] consigne non ecrite :', eNote.message)
  await db.from('menage_assignment_log').insert({
    user_id: userId, menage_id: cree.id, event: 'manual_assign',
    from_provider_id: null, to_provider_id: prof.id, actor: 'system',
    reason: `Menage periodique cree (${titre || 'bloc'}), vers ${prof.first_name || 'la prestataire'}.`
  })
  if (notifier && jour >= aujourdhui) {
    try {
      await notifier.assignation({ userId, providerId: prof.id, propertyName: nomBien, propertyId: String(propertyId),
        departureDate: jour, nature: libelle })
    } catch (e) { console.error('[periodiques] notification echec', e && e.message) }
  }
  return { ok: true, menage: cree }
}

// ─── Le passage quotidien du cron ───────────────────────────────────────────
const jourParis = (d) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Paris' }).format(d)
const heureParis = (d) => Number(new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Europe/Paris', hour: '2-digit', hour12: false }).format(d))

/**
 * Une fois par jour de Paris, entre 8 h et 21 h : jamais de notification la
 * nuit (review 1, C8). Le marqueur `cron_logs` est posé APRÈS le travail, avec
 * les logements restés en panne (`errors`) : les passages suivants du jour ne
 * rejouent QUE ceux-là, au lieu de refaire tous les comptes toutes les 5
 * minutes. Une panne générale (lecture des réglages) ne pose rien : le passage
 * suivant refait tout.
 */
async function planifierSiDu (db, { maintenant = new Date(), notifier = null } = {}) {
  const h = heureParis(maintenant)
  if (h < HEURE_DU_PLACEMENT || h >= HEURE_FIN_DU_PLACEMENT) return { ok: true, saute: 'heure' }
  const aujourdhui = jourParis(maintenant)
  const { data, error } = await db.from('cron_logs').select('last_run, errors').eq('id', MARQUEUR).maybeSingle()
  if (error) return { panne: true }
  const dejaAujourdhui = !!(data && data.last_run && jourParis(new Date(data.last_run)) === aujourdhui)
  const reste = dejaAujourdhui && Array.isArray(data.errors) ? data.errors.filter(x => typeof x === 'string') : []
  if (dejaAujourdhui && !reste.length) return { ok: true, saute: 'fait' }
  const r = await planifier(db, { aujourdhui, notifier, seulement: dejaAujourdhui ? reste : null })
  if (!r.ok) return r
  const { error: eM } = await db.from('cron_logs').upsert({
    id: MARQUEUR, last_run: maintenant.toISOString(), total_messages: 0, total_replies: 0, errors: r.bilan.enPanne
  }, { onConflict: 'id' })
  if (eM) console.error('[periodiques] marqueur non ecrit :', eM.message)
  return r.bilan.enPanne.length ? { ...r, reste: true } : r
}

module.exports = {
  UNITES, MODES, MAX, AVANCE_A_PART, HORIZON_LIBRE, HEURE_DU_PLACEMENT, MARQUEUR, TITRES_FIXES,
  ajouterIntervalle, echeanceDe, plancherDe, premierJourLibre, normaliserReglage, tableAbsente,
  lireReglages, etiquettesDuBien, suiviDesMenages, pourLeTirage, titresDesBlocs, enrichirPlanning,
  ecrireReglage, reglageDuBloc, oublierBloc, liberer, rendreAuFait, suivreLeJour, planifier, planifierSiDu
}
