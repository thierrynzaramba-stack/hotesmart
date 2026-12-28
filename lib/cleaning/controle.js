// lib/cleaning/controle.js — LE CONTRÔLE DE FIN DE MÉNAGE (lot 2 du chantier
// fiches ménage, 27 décembre 2026 ; spec docs/specs/spec-fiches-menage.md §4,
// décisions D14 à D17 de Thierry).
//
// SEUL WRITER de `controle_reglages` (la fréquence d'un bloc), de
// `controle_lignes` (ce qui est contrôlé : des étapes du bloc et des points
// ajoutés), de `controle_tirages` (le tirage, une fois par ménage et par bloc),
// de `controle_reponses` (les cases et les photos rendues au « Fait ») et du
// bucket privé `menage-controles`. Deux portes, chacune derrière SES gardes :
//   - l'hôte, par /api/menages (session + `menages`, compte délégué accepté) :
//     il règle, et il lit ce qui a été rendu ;
//   - la prestataire, par /api/menages-public (lien + profil actif + ménage à
//     elle) : elle rend le contrôle, au « Fait ».
// Ce module ne garde rien : il suppose le compte, le bien et le ménage déjà
// autorisés, et il cloisonne chaque requête par `user_id` ET `property_id`
// (REVIEW.md règle 1 — la clé service contourne la RLS, ce filtre est la seule
// défense).
//
// ⚠ TROIS ISSUES, JAMAIS DEUX, comme la fiche : `{ ok }`, `{ refus: <code> }`
// (4xx) et `{ panne: true }` (503). Une panne lue comme « aucun contrôle »
// laisserait valider un ménage que l'hôte voulait contrôler.

const crypto = require('crypto')
const { estJpeg } = require('../photo-bien')
const fiche = require('./fiche')
// Chargé à la demande : `periodiques` charge l'envoi des notifications par
// défaut, et le contrôle n'en a besoin que pour LIRE.
const periodiques = () => require('./periodiques')

const BUCKET = 'menage-controles'
const RUBRIQUES = fiche.RUBRIQUES
// D16 : la fréquence en toutes lettres, dans l'ordre de l'écran.
const FREQUENCES = ['jamais', 'chaque', 'un_sur_2', 'un_sur_3', 'jour', 'deux_jours', 'semaine']
const CHANCE = { un_sur_2: 1 / 2, un_sur_3: 1 / 3 }
const JOURS = { jour: 1, deux_jours: 2, semaine: 7 }
const FORMES = ['case', 'photo']
const FORMES_ETAPE = ['aucune', 'case', 'photo']
const REPONSES = ['fait', 'pas_fait']
const POINTS_MAX = 12          // par bloc ; la base tient la même borne (trigger)
const LIBELLE_MAX = 200
const POURQUOI_MAX = 200
const TAILLE_MAX = 2 * 1024 * 1024
const DUREE_URL_S = 3600
// D8 : six mois, puis la photo est effacée (la réponse reste).
const CONSERVATION_JOURS = 183
const SENS = ['haut', 'bas']
const estUuid = v => typeof v === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v)
const estRubrique = fiche.estRubrique
const estJour = v => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v)
const jourDe = v => String(v || '').slice(0, 10)
// L'écart en JOURS entre deux dates (heure de Paris déjà résolue par
// l'appelant : ce sont des dates de ménage, pas des instants).
const ecartJours = (a, b) => Math.round((Date.parse(`${jourDe(a)}T12:00:00Z`) - Date.parse(`${jourDe(b)}T12:00:00Z`)) / 86400000)
const idPhoto = chemin => String(chemin).replace(/\.jpg$/, '')

function normaliserLibelle (t) {
  return fiche.normaliserEtape(t)
}
function refusLibelle (t) {
  if (!t) return 'libelle_vide'
  if (t.length > LIBELLE_MAX) return 'libelle_trop_long'
  return null
}
function refusPhoto (octets) {
  if (!Buffer.isBuffer(octets) || !estJpeg(octets)) return 'type'
  if (octets.length > TAILLE_MAX) return 'taille'
  return null
}

// ─── Fichiers et adresses ───────────────────────────────────────────────────
// ⚠ UN NOM ALÉATOIRE, ET RIEN D'AUTRE (même règle que la fiche) : ni le compte,
// ni le bien, ni le ménage. L'adresse signée remise à la prestataire contient
// le chemin.
async function deposer (db, octets) {
  const chemin = `${crypto.randomUUID()}.jpg`
  const { error } = await db.storage.from(BUCKET)
    .upload(chemin, octets, { contentType: 'image/jpeg', upsert: false })
  if (error) return null
  return chemin
}
async function retirerFichiers (db, chemins) {
  const liste = (chemins || []).filter(Boolean)
  if (!liste.length) return
  try {
    const { error } = await db.storage.from(BUCKET).remove(liste)
    if (error) console.error('[controle] fichiers non effaces', liste.length, error.message)
  } catch (e) { console.error('[controle] fichiers non effaces', liste.length, e && e.message) }
}
async function signer (db, bucket, chemins) {
  const liste = [...new Set((chemins || []).filter(Boolean))]
  if (!liste.length) return new Map()
  const { data, error } = await db.storage.from(bucket).createSignedUrls(liste, DUREE_URL_S)
  if (error || !Array.isArray(data)) return null
  const urlDe = new Map()
  for (const x of data) if (x && x.path && x.signedUrl && !x.error) urlDe.set(x.path, x.signedUrl)
  return urlDe
}
// ⚠ UNE PHOTO SANS ADRESSE N'EST PAS INVENTÉE : le fichier a pu disparaître.
const photoDe = (chemin, urlDe) => (chemin && urlDe && urlDe.get(chemin)) ? { id: idPhoto(chemin), url: urlDe.get(chemin) } : null

// ⚠ PAGINÉE (CLAUDE.md, chargement rapide point 6) : PostgREST rend 1000 lignes
// SANS ERREUR. Au-delà du plafond, ou sur une erreur : `null`, donc une panne.
const PAGE = 1000
const PAGES_MAX = 10
async function lirePages (fabrique) {
  const tout = []
  for (let page = 0; page < PAGES_MAX; page++) {
    const { data, error } = await fabrique().range(page * PAGE, page * PAGE + PAGE - 1)
    if (error) return null
    const lot = data || []
    tout.push(...lot)
    if (lot.length < PAGE) return tout
  }
  return null
}
// Une liste d'identifiants découpée : une URL PostgREST trop longue est refusée.
function paquets (liste, n = 150) {
  const out = []
  for (let i = 0; i < liste.length; i += n) out.push(liste.slice(i, i + n))
  return out
}

// ─── Lecture des réglages (l'hôte) ──────────────────────────────────────────
// `blocsAjoutes` : les identifiants des blocs ajoutés ACTIFS du logement
// (lot 3a), à la suite des quatre blocs fixes.
function controleVide (blocsAjoutes = []) {
  const r = {}
  for (const k of [...RUBRIQUES, ...blocsAjoutes]) r[k] = { frequence: 'jamais', etapes: {}, points: [] }
  return r
}
/**
 * Les réglages de contrôle d'un logement, ses quatre blocs fixes TOUJOURS
 * présents, puis ses blocs ajoutés actifs : la fréquence, la forme de chaque
 * étape contrôlée (`etapes[etape_id]`), et les points ajoutés dans l'ordre
 * (photo modèle signée ou rien). ⚠ Ce qui reste d'un bloc SUPPRIMÉ n'est pas
 * servi : il n'a pas de case dans `blocs`.
 */
async function lireControle (db, { userId, propertyId }) {
  const bien = String(propertyId)
  const [rR, rL, rB] = await Promise.all([
    db.from('controle_reglages').select('rubrique, frequence')
      .eq('user_id', userId).eq('property_id', bien),
    db.from('controle_lignes').select('id, rubrique, source, etape_id, libelle, modele_chemin, forme, ordre')
      .eq('user_id', userId).eq('property_id', bien)
      .order('ordre', { ascending: true }).order('cree_le', { ascending: true }),
    fiche.lireBlocs(db, { userId, propertyId: bien })
  ])
  if (rR.error || rL.error || !rB.ok) return { panne: true }
  const blocs = controleVide(rB.blocs.map(b => b.id))
  for (const l of rR.data || []) {
    if (blocs[l.rubrique] && FREQUENCES.includes(l.frequence)) blocs[l.rubrique].frequence = l.frequence
  }
  const lignes = (rL.data || []).filter(l => blocs[l.rubrique])
  const urlDe = await signer(db, BUCKET, lignes.filter(l => l.source === 'point').map(l => l.modele_chemin))
  if (!urlDe) return { panne: true }
  for (const l of lignes) {
    if (l.source === 'etape' && l.etape_id) blocs[l.rubrique].etapes[l.etape_id] = l.forme
    else if (l.source === 'point') {
      blocs[l.rubrique].points.push({ id: l.id, libelle: l.libelle || '', forme: l.forme, modele: photoDe(l.modele_chemin, urlDe) })
    }
  }
  return { ok: true, blocs }
}

// ─── La fréquence d'un bloc (D16) ───────────────────────────────────────────
async function ecrireFrequence (db, { userId, propertyId, rubrique, frequence, par }) {
  if (!estRubrique(rubrique)) return { refus: 'rubrique' }
  if (typeof frequence !== 'string' || !FREQUENCES.includes(frequence)) return { refus: 'frequence' }
  const a = await fiche.blocActif(db, { userId, propertyId, rubrique })
  if (!a.ok) return a
  const { error } = await db.from('controle_reglages').upsert({
    user_id: userId, property_id: String(propertyId), rubrique, frequence,
    maj_le: new Date().toISOString(), maj_par: par || null
  }, { onConflict: 'user_id,property_id,rubrique' })
  if (error) return { panne: true }
  return { ok: true, frequence }
}

// ─── La forme d'une ÉTAPE (D15 : ligne par ligne) ───────────────────────────
/**
 * « Pas contrôlée » retire la ligne ; « À cocher » ou « Photo » la pose. ⚠ La
 * rubrique de la ligne est celle de l'ÉTAPE, relue en base — jamais celle du
 * corps de la requête : une étape du Déroulé ne se contrôle pas dans Accès.
 */
async function formeEtape (db, { userId, propertyId, etapeId, forme, par }) {
  if (!estUuid(etapeId)) return { refus: 'etape' }
  if (typeof forme !== 'string' || !FORMES_ETAPE.includes(forme)) return { refus: 'forme' }
  const bien = String(propertyId)
  const { data: e, error } = await db.from('menage_fiche_etapes').select('id, rubrique')
    .eq('id', etapeId).eq('user_id', userId).eq('property_id', bien).maybeSingle()
  if (error) return { panne: true }
  if (!e || !estRubrique(e.rubrique)) return { refus: 'introuvable' }
  // Une étape restée d'un bloc SUPPRIMÉ (son effacement a échoué) ne reçoit
  // plus de contrôle : elle n'est plus servie, une ligne n'y serait jamais lue.
  const a = await fiche.blocActif(db, { userId, propertyId: bien, rubrique: e.rubrique })
  if (a.panne) return a
  if (!a.ok) return { refus: 'introuvable' }
  if (forme === 'aucune') {
    const { error: eDel } = await db.from('controle_lignes').delete()
      .eq('etape_id', etapeId).eq('user_id', userId).eq('property_id', bien)
    if (eDel) return { panne: true }
    return { ok: true, forme }
  }
  const { error: eUp } = await db.from('controle_lignes').upsert({
    user_id: userId, property_id: bien, rubrique: e.rubrique, source: 'etape', etape_id: etapeId,
    forme, maj_le: new Date().toISOString(), maj_par: par || null
  }, { onConflict: 'etape_id' })
  if (eUp) return { panne: true }
  return { ok: true, forme }
}

// ─── Les POINTS ajoutés par l'hôte ──────────────────────────────────────────
async function lirePoint (db, { userId, propertyId, pointId }) {
  if (!estUuid(pointId)) return { refus: 'point' }
  const { data, error } = await db.from('controle_lignes').select('id, rubrique, forme, modele_chemin, ordre')
    .eq('id', pointId).eq('user_id', userId).eq('property_id', String(propertyId))
    .eq('source', 'point').maybeSingle()
  if (error) return { panne: true }
  if (!data) return { refus: 'introuvable' }
  // Un point resté d'un bloc SUPPRIMÉ ne se modifie plus (review 1, constat 2).
  // `supprimerPoint` ne passe pas par ici : il nettoie.
  const a = await fiche.blocActif(db, { userId, propertyId, rubrique: data.rubrique })
  if (a.panne) return a
  if (!a.ok) return { refus: 'introuvable' }
  return { ok: true, point: data }
}
async function adresseModele (db, chemin) {
  if (!chemin) return null
  const { data } = await db.storage.from(BUCKET).createSignedUrl(chemin, DUREE_URL_S)
  return data && data.signedUrl ? { id: idPhoto(chemin), url: data.signedUrl } : null
}

/**
 * ⚠ LE FICHIER D'ABORD, LA LIGNE ENSUITE, et si la ligne échoue le fichier est
 * retiré (même ordre que la fiche). Une photo modèle n'a de sens que pour un
 * point en « Photo » : un modèle sur une case est refusé.
 */
async function ajouterPoint (db, { userId, propertyId, rubrique, libelle, forme, octets, par }) {
  if (!estRubrique(rubrique)) return { refus: 'rubrique' }
  const t = normaliserLibelle(libelle)
  const rl = refusLibelle(t)
  if (rl) return { refus: rl }
  if (typeof forme !== 'string' || !FORMES.includes(forme)) return { refus: 'forme' }
  const avecModele = octets != null
  if (avecModele && forme !== 'photo') return { refus: 'modele' }
  const a = await fiche.blocActif(db, { userId, propertyId, rubrique })
  if (!a.ok) return a
  if (avecModele) { const rp = refusPhoto(octets); if (rp) return { refus: rp } }
  const bien = String(propertyId)
  const { data: deja, error: eCompte } = await db.from('controle_lignes').select('ordre')
    .eq('user_id', userId).eq('property_id', bien).eq('rubrique', rubrique).eq('source', 'point')
  if (eCompte) return { panne: true }
  if ((deja || []).length >= POINTS_MAX) return { refus: 'trop_de_points' }
  const ordre = (deja || []).reduce((m, l) => Math.max(m, Number(l.ordre) || 0), 0) + 1
  let chemin = null
  if (avecModele) {
    chemin = await deposer(db, octets)
    if (!chemin) return { panne: true }
  }
  const id = crypto.randomUUID()
  const { error: eIns } = await db.from('controle_lignes').insert({
    id, user_id: userId, property_id: bien, rubrique, source: 'point', libelle: t, forme,
    modele_chemin: chemin, ordre, maj_le: new Date().toISOString(), maj_par: par || null
  })
  if (eIns) {
    await retirerFichiers(db, [chemin])
    if (/controle_points_max/.test(String(eIns.message || ''))) return { refus: 'trop_de_points' }
    return { panne: true }
  }
  return { ok: true, point: { id, libelle: t, forme, modele: await adresseModele(db, chemin) } }
}

/**
 * Le libellé et la forme d'un point. ⚠ Passer en « À cocher » retire la photo
 * modèle : la LIGNE d'abord (sans chemin, le modèle n'est plus montré), le
 * fichier ensuite.
 */
async function modifierPoint (db, { userId, propertyId, pointId, libelle, forme, par }) {
  const l = await lirePoint(db, { userId, propertyId, pointId })
  if (!l.ok) return l
  const t = normaliserLibelle(libelle)
  const rl = refusLibelle(t)
  if (rl) return { refus: rl }
  if (typeof forme !== 'string' || !FORMES.includes(forme)) return { refus: 'forme' }
  const ancien = l.point.modele_chemin || null
  const sansModele = forme !== 'photo' && ancien
  const maj = { libelle: t, forme, maj_le: new Date().toISOString(), maj_par: par || null }
  if (sansModele) maj.modele_chemin = null
  const { data, error } = await db.from('controle_lignes').update(maj)
    .eq('id', pointId).eq('user_id', userId).eq('property_id', String(propertyId))
    .eq('source', 'point').select('id')
  if (error) return { panne: true }
  if (!data || !data.length) return { refus: 'introuvable' }
  if (sansModele) await retirerFichiers(db, [ancien])
  return { ok: true, point: { id: pointId, libelle: t, forme } }
}

async function photoPoint (db, { userId, propertyId, pointId, octets, par }) {
  const rp = refusPhoto(octets)
  if (rp) return { refus: rp }
  const l = await lirePoint(db, { userId, propertyId, pointId })
  if (!l.ok) return l
  if (l.point.forme !== 'photo') return { refus: 'modele' }
  const ancien = l.point.modele_chemin || null
  const chemin = await deposer(db, octets)
  if (!chemin) return { panne: true }
  let q = db.from('controle_lignes')
    .update({ modele_chemin: chemin, maj_le: new Date().toISOString(), maj_par: par || null })
    .eq('id', pointId).eq('user_id', userId).eq('property_id', String(propertyId)).eq('source', 'point')
  q = ancien ? q.eq('modele_chemin', ancien) : q.is('modele_chemin', null)
  const { data, error } = await q.select('id')
  if (error || !data || !data.length) {
    await retirerFichiers(db, [chemin])
    return error ? { panne: true } : { refus: 'conflit' }
  }
  await retirerFichiers(db, [ancien])
  return { ok: true, modele: await adresseModele(db, chemin) }
}

async function retirerPhotoPoint (db, { userId, propertyId, pointId, par }) {
  const l = await lirePoint(db, { userId, propertyId, pointId })
  if (!l.ok) return l
  const ancien = l.point.modele_chemin
  if (!ancien) return { ok: true }
  const { data, error } = await db.from('controle_lignes')
    .update({ modele_chemin: null, maj_le: new Date().toISOString(), maj_par: par || null })
    .eq('id', pointId).eq('user_id', userId).eq('property_id', String(propertyId))
    .eq('source', 'point').eq('modele_chemin', ancien).select('id')
  if (error) return { panne: true }
  if (!data || !data.length) return { refus: 'conflit' }
  await retirerFichiers(db, [ancien])
  return { ok: true }
}

async function supprimerPoint (db, { userId, propertyId, pointId }) {
  if (!estUuid(pointId)) return { refus: 'point' }
  const { data, error } = await db.from('controle_lignes').delete()
    .eq('id', pointId).eq('user_id', userId).eq('property_id', String(propertyId))
    .eq('source', 'point').select('modele_chemin')
  if (error) return { panne: true }
  if (!data || !data.length) return { refus: 'introuvable' }
  await retirerFichiers(db, data.map(x => x.modele_chemin))
  return { ok: true }
}

// Le bloc est RENUMÉROTÉ (1, 2, 3…), comme les étapes de la fiche ; seuls les
// points dont le numéro change sont réécrits.
async function deplacerPoint (db, { userId, propertyId, pointId, sens }) {
  if (!SENS.includes(sens)) return { refus: 'sens' }
  const l = await lirePoint(db, { userId, propertyId, pointId })
  if (!l.ok) return l
  const bien = String(propertyId)
  const { data, error } = await db.from('controle_lignes').select('id, ordre')
    .eq('user_id', userId).eq('property_id', bien).eq('rubrique', l.point.rubrique).eq('source', 'point')
    .order('ordre', { ascending: true }).order('cree_le', { ascending: true })
  if (error) return { panne: true }
  const liste = (data || []).slice()
  const i = liste.findIndex(p => p.id === pointId)
  if (i < 0) return { refus: 'introuvable' }
  const j = sens === 'haut' ? i - 1 : i + 1
  if (j >= 0 && j < liste.length) [liste[i], liste[j]] = [liste[j], liste[i]]
  for (let k = 0; k < liste.length; k++) {
    if (Number(liste[k].ordre) === k + 1) continue
    const { error: e } = await db.from('controle_lignes').update({ ordre: k + 1 })
      .eq('id', liste[k].id).eq('user_id', userId).eq('property_id', bien).eq('source', 'point')
    if (e) return { panne: true }
  }
  return { ok: true, ordre: liste.map(p => p.id) }
}

// ─── Le TIRAGE (§4.2) ───────────────────────────────────────────────────────
/**
 * Pour chaque ménage (même compte) : le tirage enregistré, ou un tirage fait
 * maintenant, UNE fois, POUR LES QUATRE BLOCS D'UN COUP — y compris quand il
 * dit « non » (sinon « 1 sur 2 » se retirerait à chaque lecture jusqu'à tomber
 * sur oui). Un bloc « Jamais », ou sans ligne contrôlée, s'enregistre « non »
 * avec la fréquence du moment.
 *
 * ⚠ UN MÉNAGE DÉJÀ TIRÉ NE SE RETIRE PLUS, MÊME POUR UN SEUL BLOC (review 1,
 * constat C3). Tirer bloc par bloc laissait un bloc « Jamais » sans ligne : si
 * l'hôte le réglait dans la journée, le passage suivant le tirait sur un
 * ménage déjà fait — « Contrôle attendu » à jamais sur le planning, et une
 * validation qui effaçait les photos du bloc rendu le matin (C2).
 *
 * ⚠ JAMAIS AVANT LE JOUR DU MÉNAGE : un ménage dont la date dépasse
 * `aujourdhui` n'est pas tiré (la prestataire le verrait d'avance).
 * ⚠ LA BASE TRANCHE UNE COURSE : insertion `ignoreDuplicates` puis RELECTURE —
 * deux lectures simultanées ne rendent jamais deux tirages différents.
 *
 * Rend `{ ok, tirages: Map(menageId → { rubrique: { demande, valide_le } }) }`.
 */
async function tirerControles (db, { userId, menages, aujourdhui, aleatoire = Math.random }) {
  const liste = (menages || []).filter(m => m && estUuid(String(m.id)) && estJour(jourDe(m.departure_date)) &&
    (!aujourdhui || jourDe(m.departure_date) <= aujourdhui))
  const tirages = new Map()
  if (!liste.length) return { ok: true, tirages }
  const ids = liste.map(m => String(m.id))
  const biens = [...new Set(liste.map(m => String(m.property_id)))]
  try {
    // ⚠ EN PAGES (review 1, constat 4) : un ménage porte jusqu'à 12 tirages
    // depuis les blocs ajoutés — 150 ménages en font 1800, et PostgREST en
    // rend 1000 sans erreur.
    const lireTirages = async () => {
      const tout = []
      for (const lot of paquets(ids)) {
        const lus = await lirePages(() => db.from('controle_tirages').select('menage_id, rubrique, demande, valide_le')
          .eq('user_id', userId).in('menage_id', lot)
          .order('menage_id', { ascending: true }).order('rubrique', { ascending: true }))
        if (!lus) return null
        tout.push(...lus)
      }
      return tout
    }
    const [existants, reglages, lignes, ajoutes, perio] = await Promise.all([
      lireTirages(),
      lirePages(() => db.from('controle_reglages').select('property_id, rubrique, frequence')
        .eq('user_id', userId).in('property_id', biens).neq('frequence', 'jamais')
        .order('property_id', { ascending: true }).order('rubrique', { ascending: true })),
      lirePages(() => db.from('controle_lignes').select('property_id, rubrique')
        .eq('user_id', userId).in('property_id', biens)
        .order('id', { ascending: true })),
      // Les blocs ajoutés ACTIFS des logements (lot 3a) : un bloc supprimé
      // n'est plus tiré, même si son réglage a survécu.
      lirePages(() => db.from('menage_fiche_blocs').select('id, property_id')
        .eq('user_id', userId).in('property_id', biens).is('supprime_le', null)
        .order('id', { ascending: true })),
      // Les blocs PÉRIODIQUES (lot 3b, spec §5.2) : un bloc périodique ne se
      // tire que sur les ménages où il est prévu, et un ménage « À part » ne
      // tire QUE ses blocs périodiques.
      periodiques().pourLeTirage(db, { userId, biens, menageIds: ids })
    ])
    if (!existants || !reglages || !lignes || !ajoutes || !perio.ok) return { panne: true }
    const aTirer = (bien, id) => {
      const per = perio.periodiquesDe.get(bien) || new Set()
      const att = perio.rattaches.get(id) || { rubriques: new Set(), aPart: false }
      return [...RUBRIQUES, ...(ajoutesDe.get(bien) || [])]
        .filter(r => att.rubriques.has(r) || (!att.aPart && !per.has(r)))
    }
    const ajoutesDe = new Map()
    for (const b of ajoutes) {
      const k = String(b.property_id)
      if (!ajoutesDe.has(k)) ajoutesDe.set(k, [])
      ajoutesDe.get(k).push(fiche.PREFIXE_BLOC + b.id)
    }
    for (const t of existants) {
      if (!tirages.has(t.menage_id)) tirages.set(t.menage_id, {})
      tirages.get(t.menage_id)[t.rubrique] = { demande: !!t.demande, valide_le: t.valide_le || null }
    }
    const frequenceDe = new Map(reglages.filter(r => FREQUENCES.includes(r.frequence))
      .map(r => [`${r.property_id}|${r.rubrique}`, r.frequence]))
    const avecLignes = new Set(lignes.map(l => `${l.property_id}|${l.rubrique}`))
    // Le dernier contrôle RENDU d'un bloc, avant ou le jour de ce ménage, lu
    // une fois par (bien, bloc, jour).
    const dernierDe = new Map()
    async function dernierControle (bien, rub, jour) {
      const cle = `${bien}|${rub}|${jour}`
      if (dernierDe.has(cle)) return dernierDe.get(cle)
      const { data, error } = await db.from('controle_tirages').select('jour')
        .eq('user_id', userId).eq('property_id', bien).eq('rubrique', rub)
        .not('valide_le', 'is', null).lte('jour', jour)
        .order('jour', { ascending: false }).limit(1).maybeSingle()
      if (error) throw new Error(error.message)
      const v = data ? jourDe(data.jour) : null
      dernierDe.set(cle, v)
      return v
    }
    const nouveaux = []
    for (const m of liste) {
      const id = String(m.id)
      const bien = String(m.property_id)
      const jour = jourDe(m.departure_date)
      if (tirages.has(id)) continue
      // ⚠ UNE FOIS PAR MÉNAGE (C3) : un bloc ajouté APRÈS le tirage d'un
      // ménage n'est pas tiré pour lui — il le sera au ménage suivant.
      // Les blocs d'un ménage se tirent EN PARALLÈLE (review 1, constat 8) :
      // jusqu'à 12 blocs, dont chaque fréquence en jours lit un dernier
      // contrôle. Le hasard, lui, est consulté dans l'ordre des blocs (la
      // partie synchrone de chaque tirage), donc reproductible.
      const lignesDuMenage = await Promise.all(aTirer(bien, id).map(async (rub) => {
        const frequence = frequenceDe.get(`${bien}|${rub}`) || 'jamais'
        let demande
        if (frequence === 'jamais' || !avecLignes.has(`${bien}|${rub}`)) demande = false
        else if (frequence === 'chaque') demande = true
        else if (CHANCE[frequence]) demande = aleatoire() < CHANCE[frequence]
        else {
          const dernier = await dernierControle(bien, rub, jour)
          demande = !dernier || ecartJours(jour, dernier) >= JOURS[frequence]
        }
        return { menage_id: id, rubrique: rub, user_id: userId, property_id: bien, jour, demande, frequence }
      }))
      nouveaux.push(...lignesDuMenage)
    }
    if (nouveaux.length) {
      const { error } = await db.from('controle_tirages')
        .upsert(nouveaux, { onConflict: 'menage_id,rubrique', ignoreDuplicates: true })
      if (error) return { panne: true }
      // La relecture fait foi : un tirage concurrent a pu gagner.
      const relus = await lireTirages()
      if (!relus) return { panne: true }
      tirages.clear()
      for (const t of relus) {
        if (!tirages.has(t.menage_id)) tirages.set(t.menage_id, {})
        tirages.get(t.menage_id)[t.rubrique] = { demande: !!t.demande, valide_le: t.valide_le || null }
      }
    }
    return { ok: true, tirages }
  } catch (e) {
    console.error('[controle] tirage :', e && e.message)
    return { panne: true }
  }
}

// Les blocs DEMANDÉS et pas encore rendus d'un ménage, d'après ses tirages :
// les blocs fixes dans leur ordre, puis les blocs ajoutés (l'ordre de l'hôte
// est rétabli par `lignesDuControle`, qui lit les blocs).
function blocsEnAttente (t) {
  if (!t) return []
  const enAttente = r => t[r] && t[r].demande && !t[r].valide_le
  return [...RUBRIQUES.filter(enAttente),
    ...Object.keys(t).filter(r => fiche.estBlocAjoute(r) && enAttente(r)).sort()]
}
// Le titre, le rang d'affichage et l'état (actif ou supprimé) des blocs
// ajoutés en jeu : `fiche.infosDesBlocs`, une requête bornée par leurs
// identifiants, rien quand aucun bloc ajouté n'est en jeu. Un bloc SUPPRIMÉ
// garde son nom dans l'historique d'un ménage.
const infosDesBlocs = fiche.infosDesBlocs
// Les blocs fixes d'abord, dans leur ordre ; puis les blocs ajoutés dans
// l'ordre de l'hôte ; un bloc inconnu en dernier.
function rangDuBloc (rub, rang) {
  const i = RUBRIQUES.indexOf(rub)
  if (i >= 0) return i
  return RUBRIQUES.length + (rang.has(rub) ? rang.get(rub) : 100000)
}

// ─── Les lignes d'un contrôle demandé (ce que la prestataire voit) ──────────
/**
 * Pour les blocs demandés : les lignes dans l'ordre (étapes du bloc, dans
 * l'ordre de la fiche, puis points ajoutés), chacune avec son libellé, sa
 * forme et son MODÈLE (la photo de l'étape, ou celle du point). `deja` : une
 * photo déjà envoyée pour ce ménage (elle se reprend jusqu'à la validation).
 */
async function lignesDuControle (db, { userId, propertyId, menageId, rubriques }) {
  const bien = String(propertyId)
  const demandes = (rubriques || []).filter(estRubrique)
  if (!demandes.length) return { ok: true, blocs: [] }
  const tb = await infosDesBlocs(db, { userId, propertyId: bien, rubriques: demandes })
  if (!tb.ok) return { panne: true }
  // ⚠ UN BLOC SUPPRIMÉ N'EST PLUS SERVI (review 1, constat 1), même si des
  // lignes lui ont survécu : la prestataire n'a pas à rendre ce que l'hôte a
  // retiré. Son tirage en attente tombe dans les `vides` de l'appelant, qui le
  // valide vide.
  const rubs = demandes.filter(r => fiche.estActif(r, tb))
    .sort((a, b) => rangDuBloc(a, tb.rang) - rangDuBloc(b, tb.rang))
  if (!rubs.length) return { ok: true, blocs: [] }
  const [rL, rE, rR] = await Promise.all([
    db.from('controle_lignes').select('id, rubrique, source, etape_id, libelle, modele_chemin, forme, ordre')
      .eq('user_id', userId).eq('property_id', bien).in('rubrique', rubs)
      .order('ordre', { ascending: true }).order('cree_le', { ascending: true }),
    db.from('menage_fiche_etapes').select('id, rubrique, texte, chemin, ordre')
      .eq('user_id', userId).eq('property_id', bien).in('rubrique', rubs)
      .order('ordre', { ascending: true }).order('cree_le', { ascending: true }),
    menageId
      ? db.from('controle_reponses').select('ligne_id, chemin').eq('user_id', userId).eq('menage_id', String(menageId))
      : Promise.resolve({ data: [], error: null })
  ])
  if (rL.error || rE.error || rR.error) return { panne: true }
  const etapeDe = new Map((rE.data || []).map(e => [e.id, e]))
  const rangEtape = new Map((rE.data || []).map((e, k) => [e.id, k]))
  const dejaDe = new Map((rR.data || []).filter(x => x.ligne_id && x.chemin).map(x => [x.ligne_id, x.chemin]))
  const lignes = (rL.data || []).filter(l => estRubrique(l.rubrique) &&
    (l.source === 'point' || (l.etape_id && etapeDe.has(l.etape_id))))
  const [urlFiche, urlCtl] = await Promise.all([
    signer(db, fiche.BUCKET, lignes.filter(l => l.source === 'etape').map(l => etapeDe.get(l.etape_id).chemin)),
    signer(db, BUCKET, [...lignes.filter(l => l.source === 'point').map(l => l.modele_chemin), ...dejaDe.values()])
  ])
  if (!urlFiche || !urlCtl) return { panne: true }
  const blocs = rubs.map(rub => {
    const etapes = lignes.filter(l => l.rubrique === rub && l.source === 'etape')
      .sort((a, b) => rangEtape.get(a.etape_id) - rangEtape.get(b.etape_id))
    const points = lignes.filter(l => l.rubrique === rub && l.source === 'point')
    return {
      rubrique: rub,
      titre: fiche.estBlocAjoute(rub) ? (tb.titre.get(rub) || '') : null,
      lignes: [...etapes, ...points].map(l => {
        const e = l.source === 'etape' ? etapeDe.get(l.etape_id) : null
        return {
          id: l.id,
          source: l.source,
          libelle: e ? (e.texte || '') : (l.libelle || ''),
          forme: l.forme,
          modele: e ? photoDe(e.chemin, urlFiche) : photoDe(l.modele_chemin, urlCtl),
          deja: l.forme === 'photo' ? photoDe(dejaDe.get(l.id), urlCtl) : null
        }
      })
    }
  }).filter(b => b.lignes.length)
  return { ok: true, blocs }
}

/**
 * Le contrôle qu'un ménage attend, tirage compris (fait ici s'il manque) :
 * `{ ok, attente: [rubriques], blocs, vides: [rubriques] }` — `blocs` vide
 * quand rien n'est demandé, ou que tout est déjà rendu.
 *
 * ⚠ `vides` : un bloc DEMANDÉ dont l'hôte a retiré toutes les lignes depuis le
 * tirage. Il n'y a rien à y rendre ; l'appelant le valide vide
 * (`validerControle` sans réponse), sinon la prestataire serait arrêtée sur
 * une étape sans ligne et l'hôte lirait « attendu » sur un ménage fait.
 */
async function controleDuMenage (db, { userId, menage, aujourdhui, aleatoire }) {
  const t = await tirerControles(db, { userId, menages: [menage], aujourdhui, aleatoire })
  if (!t.ok) return t
  const attente = blocsEnAttente(t.tirages.get(String(menage.id)))
  if (!attente.length) return { ok: true, attente, blocs: [], vides: [] }
  const l = await lignesDuControle(db, { userId, propertyId: menage.property_id, menageId: menage.id, rubriques: attente })
  if (!l.ok) return l
  const vides = attente.filter(r => !l.blocs.some(b => b.rubrique === r))
  return { ok: true, attente, blocs: l.blocs, vides }
}

// ─── Une PHOTO de contrôle (la prestataire, avant la validation) ────────────
/**
 * La photo d'une ligne « Photo » d'un bloc DEMANDÉ et pas encore rendu. Elle
 * se reprend tant que le ménage n'est pas validé : le NOUVEAU fichier d'abord,
 * la ligne ensuite, l'ancien fichier enfin. Le libellé est COPIÉ (l'hôte peut
 * réécrire l'étape demain, l'historique ne bouge pas).
 */
async function photoReponse (db, { userId, menage, ligneId, octets, providerId }) {
  if (!estUuid(ligneId)) return { refus: 'ligne' }
  const rp = refusPhoto(octets)
  if (rp) return { refus: rp }
  const bien = String(menage.property_id)
  const { data: l, error } = await db.from('controle_lignes').select('id, rubrique, source, etape_id, libelle, forme')
    .eq('id', ligneId).eq('user_id', userId).eq('property_id', bien).maybeSingle()
  if (error) return { panne: true }
  if (!l) return { refus: 'introuvable' }
  if (l.forme !== 'photo') return { refus: 'forme' }
  const { data: t, error: eT } = await db.from('controle_tirages').select('demande, valide_le')
    .eq('menage_id', String(menage.id)).eq('rubrique', l.rubrique).eq('user_id', userId).maybeSingle()
  if (eT) return { panne: true }
  if (!t || !t.demande) return { refus: 'non_demande' }
  if (t.valide_le) return { refus: 'deja_valide' }
  // Une ligne restée d'un bloc SUPPRIMÉ n'est plus demandée (review 1, constat 1).
  const a = await fiche.blocActif(db, { userId, propertyId: bien, rubrique: l.rubrique })
  if (a.panne) return a
  if (!a.ok) return { refus: 'non_demande' }
  let libelle = l.libelle || ''
  if (l.source === 'etape') {
    const { data: e, error: eE } = await db.from('menage_fiche_etapes').select('texte')
      .eq('id', l.etape_id).eq('user_id', userId).eq('property_id', bien).maybeSingle()
    if (eE) return { panne: true }
    if (!e) return { refus: 'introuvable' }
    libelle = e.texte || ''
  }
  const { data: avant, error: eA } = await db.from('controle_reponses').select('id, chemin')
    .eq('menage_id', String(menage.id)).eq('ligne_id', ligneId).eq('user_id', userId).maybeSingle()
  if (eA) return { panne: true }
  const chemin = await deposer(db, octets)
  if (!chemin) return { panne: true }
  const { error: eUp } = await db.from('controle_reponses').upsert({
    menage_id: String(menage.id), user_id: userId, property_id: bien, rubrique: l.rubrique,
    ligne_id: ligneId, libelle: libelle.slice(0, 500) || '—', forme: 'photo', reponse: null, pourquoi: null,
    chemin, photo_efface_le: null, repondu_le: new Date().toISOString(), provider_id: providerId || null
  }, { onConflict: 'menage_id,ligne_id' })
  if (eUp) { await retirerFichiers(db, [chemin]); return { panne: true } }
  if (avant && avant.chemin && avant.chemin !== chemin) await retirerFichiers(db, [avant.chemin])
  const urlDe = await signer(db, BUCKET, [chemin])
  return { ok: true, photo: photoDe(chemin, urlDe || new Map()) || { id: idPhoto(chemin), url: null } }
}

// ─── Rendre le contrôle (au « Fait ») ───────────────────────────────────────
/**
 * Valide le contrôle d'un ménage : chaque ligne « À cocher » des blocs
 * demandés a une réponse (`fait` / `pas_fait`, D17 — « Pas fait » n'empêche
 * pas de valider), chaque ligne « Photo » a sa photo (D4). Sinon un refus qui
 * NOMME ce qui manque. ⚠ IDEMPOTENT : la file hors ligne rejoue ; un contrôle
 * déjà rendu répond `deja`, sans rien réécrire.
 *
 * Les lignes jugées sont celles d'AUJOURD'HUI, relues en base : une ligne
 * supprimée par l'hôte entre-temps ne bloque pas, une ligne ajoutée est
 * demandée. Les photos orphelines (ligne supprimée) partent.
 */
async function validerControle (db, { userId, menage, reponses, providerId }) {
  const id = String(menage.id)
  const bien = String(menage.property_id)
  const { data: ts, error } = await db.from('controle_tirages').select('rubrique, demande, valide_le')
    .eq('menage_id', id).eq('user_id', userId)
  if (error) return { panne: true }
  const demandes = (ts || []).filter(t => t.demande && estRubrique(t.rubrique))
  if (!demandes.length) return { ok: true, rien: true, pasFait: 0 }
  const attente = demandes.filter(t => !t.valide_le).map(t => t.rubrique)
  if (!attente.length) return { ok: true, deja: true, pasFait: 0 }
  // ⚠ LES LIGNES JUGÉES SONT CELLES DES BLOCS ENCORE ACTIFS (review 1,
  // constat 1) : un bloc supprimé depuis le tirage n'exige rien, et sa
  // validation se pose avec celle des autres (sinon l'hôte lirait « attendu »
  // à jamais). Ses photos orphelines partent comme les autres.
  const ib = await infosDesBlocs(db, { userId, propertyId: bien, rubriques: attente })
  if (!ib.ok) return { panne: true }
  const jugees = attente.filter(r => fiche.estActif(r, ib))

  const [rL, rE, rR] = await Promise.all([
    jugees.length
      ? db.from('controle_lignes').select('id, rubrique, source, etape_id, libelle, forme')
        .eq('user_id', userId).eq('property_id', bien).in('rubrique', jugees)
      : Promise.resolve({ data: [], error: null }),
    jugees.length
      ? db.from('menage_fiche_etapes').select('id, texte')
        .eq('user_id', userId).eq('property_id', bien).in('rubrique', jugees)
      : Promise.resolve({ data: [], error: null }),
    db.from('controle_reponses').select('id, rubrique, ligne_id, chemin, reponse')
      .eq('user_id', userId).eq('menage_id', id)
  ])
  if (rL.error || rE.error || rR.error) return { panne: true }
  const texteEtape = new Map((rE.data || []).map(e => [e.id, e.texte || '']))
  const lignes = (rL.data || []).filter(l => l.source === 'point' || texteEtape.has(l.etape_id))
  const existantes = rR.data || []
  const photoDeLigne = new Map(existantes.filter(x => x.ligne_id && x.chemin).map(x => [x.ligne_id, x.chemin]))
  const donnees = new Map()
  for (const r of Array.isArray(reponses) ? reponses : []) {
    if (r && typeof r.ligne_id === 'string') donnees.set(r.ligne_id, r)
  }
  const manquantes = []
  const photosManquantes = []
  const aEcrire = []
  for (const l of lignes) {
    const libelle = (l.source === 'etape' ? texteEtape.get(l.etape_id) : l.libelle) || '—'
    if (l.forme === 'photo') {
      if (!photoDeLigne.has(l.id)) photosManquantes.push(l.id)
      continue
    }
    const r = donnees.get(l.id)
    if (!r || !REPONSES.includes(r.reponse)) { manquantes.push(l.id); continue }
    const pq = r.reponse === 'pas_fait' ? normaliserLibelle(r.pourquoi).slice(0, POURQUOI_MAX) : ''
    aEcrire.push({
      menage_id: id, user_id: userId, property_id: bien, rubrique: l.rubrique, ligne_id: l.id,
      libelle: libelle.slice(0, 500), forme: 'case', reponse: r.reponse, pourquoi: pq || null,
      chemin: null, repondu_le: new Date().toISOString(), provider_id: providerId || null
    })
  }
  if (manquantes.length || photosManquantes.length) {
    return { refus: photosManquantes.length ? 'photo_manquante' : 'reponses_incompletes', manquantes, photosManquantes }
  }
  if (aEcrire.length) {
    const { error: eUp } = await db.from('controle_reponses').upsert(aEcrire, { onConflict: 'menage_id,ligne_id' })
    if (eUp) return { panne: true }
  }
  // Les photos dont la ligne n'existe plus (supprimée par l'hôte) : ni montrées,
  // ni gardées. ⚠ SEULEMENT DANS LES BLOCS QU'ON VALIDE ICI (review 1, constat
  // C2) : une photo n'a jamais de `reponse`, et `actives` ne connaît que les
  // lignes des blocs en attente — sans cette borne, valider un second bloc
  // effaçait les photos d'un bloc déjà rendu.
  const actives = new Set(lignes.map(l => l.id))
  const orphelines = existantes.filter(x => !x.reponse && attente.includes(x.rubrique) &&
    (!x.ligne_id || !actives.has(x.ligne_id)))
  if (orphelines.length) {
    const { error: eDel } = await db.from('controle_reponses').delete()
      .eq('user_id', userId).eq('menage_id', id).in('id', orphelines.map(x => x.id))
    if (!eDel) await retirerFichiers(db, orphelines.map(x => x.chemin))
  }
  // ⚠ LA MISE À JOUR DIT CE QU'ELLE A CHANGÉ (review 1, constat C4) : deux
  // validations simultanées passent toutes deux les vérifications, une seule
  // pose `valide_le`. L'autre répond « déjà rendu » — et l'hôte n'est prévenu
  // qu'une fois.
  const { data: valides, error: eV } = await db.from('controle_tirages').update({ valide_le: new Date().toISOString() })
    .eq('menage_id', id).eq('user_id', userId).in('rubrique', attente).is('valide_le', null)
    .select('rubrique')
  if (eV) return { panne: true }
  if (!valides || !valides.length) return { ok: true, deja: true, pasFait: 0 }
  // Le TITRE d'un bloc ajouté est COPIÉ au rendu, comme le libellé des lignes
  // (décision de Thierry du 28 décembre 2026, review 1 C9) : renommer le bloc
  // ensuite ne réétiquette pas l'historique. Un échec ici ne défait pas un
  // contrôle rendu : l'historique retombera sur le titre courant.
  const aTitrer = valides.map(x => x.rubrique).filter(r => fiche.estBlocAjoute(r) && ib.titre.get(r))
  const titres = await Promise.all(aTitrer.map(r => db.from('controle_tirages').update({ titre: ib.titre.get(r) })
    .eq('menage_id', id).eq('user_id', userId).eq('rubrique', r)))
  for (const [k, t] of titres.entries()) if (t.error) console.error('[controle] titre non copié', aTitrer[k], t.error.message)
  return { ok: true, pasFait: aEcrire.filter(x => x.reponse === 'pas_fait').length, rubriques: valides.map(x => x.rubrique) }
}

// ─── Ce que voit l'hôte ─────────────────────────────────────────────────────
/**
 * L'état du contrôle de chaque ménage, pour la marque du planning : seulement
 * les ménages où un contrôle a été DEMANDÉ. `attendu` (pas encore rendu),
 * `fait`, et le nombre de « Pas fait ».
 */
async function etatsControles (db, { userId, menageIds }) {
  const ids = [...new Set((menageIds || []).map(String).filter(estUuid))]
  const etats = new Map()
  if (!ids.length) return { ok: true, etats }
  try {
    for (const lot of paquets(ids)) {
      // Les « Pas fait » se COMPTENT en pages (review 1 du lot 2, M11) : 150
      // ménages × 12 blocs × 24 lignes dépassent de loin les 1000 lignes que
      // PostgREST rend sans erreur. Les TIRAGES aussi, depuis les blocs
      // ajoutés (review 1 du lot 3a, constat 4) : jusqu'à 12 par ménage, soit
      // 1800 pour un paquet de 150.
      const [tirs, pasFaits] = await Promise.all([
        lirePages(() => db.from('controle_tirages').select('menage_id, demande, valide_le')
          .eq('user_id', userId).in('menage_id', lot).eq('demande', true)
          .order('menage_id', { ascending: true }).order('rubrique', { ascending: true })),
        lirePages(() => db.from('controle_reponses').select('menage_id')
          .eq('user_id', userId).in('menage_id', lot).eq('reponse', 'pas_fait')
          .order('id', { ascending: true }))
      ])
      if (!tirs || !pasFaits) return { panne: true }
      for (const t of tirs) {
        const e = etats.get(t.menage_id) || { attendu: false, pasFait: 0 }
        if (!t.valide_le) e.attendu = true
        etats.set(t.menage_id, e)
      }
      for (const r of pasFaits) {
        const e = etats.get(r.menage_id)
        if (e) e.pasFait++
      }
    }
    for (const [k, e] of etats) etats.set(k, { etat: e.attendu ? 'attendu' : 'fait', pasFait: e.pasFait })
    return { ok: true, etats }
  } catch (e) {
    console.error('[controle] etats :', e && e.message)
    return { panne: true }
  }
}

/**
 * Le contrôle rendu d'UN ménage, bloc par bloc : chaque ligne avec sa réponse
 * (le libellé COPIÉ au moment du contrôle), sa photo signée ou « effacée après
 * 6 mois », et le modèle actuel s'il existe encore.
 */
async function lireReponses (db, { userId, menageId }) {
  if (!estUuid(String(menageId))) return { refus: 'menage' }
  const id = String(menageId)
  const [rT, rR] = await Promise.all([
    db.from('controle_tirages').select('rubrique, demande, valide_le, frequence, property_id, titre')
      .eq('user_id', userId).eq('menage_id', id),
    db.from('controle_reponses').select('ligne_id, rubrique, libelle, forme, reponse, pourquoi, chemin, photo_efface_le, repondu_le')
      .eq('user_id', userId).eq('menage_id', id)
  ])
  if (rT.error || rR.error) return { panne: true }
  const demandes = (rT.data || []).filter(t => t.demande && estRubrique(t.rubrique))
  if (!demandes.length) return { ok: true, blocs: [] }
  const reponses = rR.data || []
  const [urlDe, tb] = await Promise.all([
    signer(db, BUCKET, reponses.map(r => r.chemin)),
    infosDesBlocs(db, { userId, propertyId: String(demandes[0].property_id), rubriques: demandes.map(t => t.rubrique) })
  ])
  if (!urlDe || !tb.ok) return { panne: true }
  const blocs = demandes.sort((a, b) => rangDuBloc(a.rubrique, tb.rang) - rangDuBloc(b.rubrique, tb.rang)).map(t => ({
    rubrique: t.rubrique,
    // Le titre COPIÉ au rendu d'abord (C9) ; le titre courant pour un contrôle
    // pas encore rendu, ou rendu avant la copie.
    titre: fiche.estBlocAjoute(t.rubrique) ? (t.titre || tb.titre.get(t.rubrique) || '') : null,
    rendu: !!t.valide_le,
    rendu_le: t.valide_le || null,
    lignes: reponses.filter(r => r.rubrique === t.rubrique && (t.valide_le ? (r.forme === 'photo' || r.reponse) : false))
      .map(r => ({
        libelle: r.libelle,
        forme: r.forme,
        reponse: r.reponse || null,
        pourquoi: r.pourquoi || null,
        photo: r.forme === 'photo' ? photoDe(r.chemin, urlDe) : null,
        efface: !!r.photo_efface_le,
        le: r.repondu_le || null
      }))
  }))
  return { ok: true, blocs }
}

// ─── Un bloc ajouté supprimé (lot 3a) ───────────────────────────────────────
/**
 * Le réglage et les lignes de contrôle d'un bloc ajouté que l'hôte supprime,
 * avec les photos modèles de ses points. Appelé APRÈS `fiche.supprimerBloc`
 * (le bloc est déjà marqué : plus rien n'en est servi ni tiré). Les tirages et
 * les réponses déjà rendues RESTENT — c'est l'historique ; une réponse perd son
 * lien à la ligne (`on delete set null`) mais garde son libellé copié.
 */
async function oublierBloc (db, { userId, propertyId, rubrique }) {
  if (!fiche.estBlocAjoute(rubrique)) return { refus: 'rubrique' }
  const bien = String(propertyId)
  const [rR, rL] = await Promise.all([
    db.from('controle_reglages').delete()
      .eq('user_id', userId).eq('property_id', bien).eq('rubrique', rubrique),
    db.from('controle_lignes').delete()
      .eq('user_id', userId).eq('property_id', bien).eq('rubrique', rubrique)
      .select('modele_chemin')
  ])
  if (rR.error || rL.error) return { panne: true }
  await retirerFichiers(db, (rL.data || []).map(l => l.modele_chemin).filter(Boolean))
  return { ok: true }
}

// ─── Conservation : 6 mois (D8) ─────────────────────────────────────────────
/**
 * Efface les photos de contrôle de plus de six mois : le FICHIER d'abord, puis
 * la ligne marquée effacée (la réponse reste, pour que l'hôte lise « photo
 * effacée après 6 mois » plutôt que rien). Borné à `max` photos par passage.
 * ⚠ Un fichier qui résiste garde sa ligne intacte : il sera repris demain.
 */
const PURGE_MAX = 500
async function purgerPhotos (db, { maintenant = Date.now(), max = PURGE_MAX } = {}) {
  const limite = new Date(maintenant - CONSERVATION_JOURS * 86400000).toISOString()
  const { data, error } = await db.from('controle_reponses').select('id, chemin')
    .not('chemin', 'is', null).lt('repondu_le', limite)
    .order('repondu_le', { ascending: true }).limit(max)
  if (error) return { panne: true }
  const lignes = data || []
  if (!lignes.length) return { ok: true, effacees: 0 }
  const { error: eF } = await db.storage.from(BUCKET).remove(lignes.map(l => l.chemin))
  if (eF) return { panne: true }
  const { error: eU } = await db.from('controle_reponses')
    .update({ chemin: null, photo_efface_le: new Date(maintenant).toISOString() })
    .in('id', lignes.map(l => l.id))
  if (eU) return { panne: true }
  return { ok: true, effacees: lignes.length }
}

// ⚠ CADENCE QUOTIDIENNE par marqueur `cron_logs`, comme la purge des
// tentatives de réservation : le cycle tourne toutes les 5 minutes, la purge
// une fois par jour. Le marqueur est posé APRÈS le travail : une purge ratée
// repart au passage suivant.
const MARQUEUR = 'purge-controles'
async function purgerPhotosSiDue (db, { maintenant = Date.now() } = {}) {
  const { data } = await db.from('cron_logs').select('last_run').eq('id', MARQUEUR).maybeSingle()
  if (data && data.last_run && maintenant - new Date(data.last_run).getTime() < 24 * 60 * 60 * 1000) {
    return { ok: true, saute: true, effacees: 0 }
  }
  const r = await purgerPhotos(db, { maintenant })
  if (!r.ok) return r
  // ⚠ UN LOT PLEIN NE POSE PAS LE MARQUEUR (review 1, M5) : il reste des
  // photos à effacer, le passage suivant du cron (5 minutes) reprend. Sinon un
  // retard de plus de 500 photos ne se rattrapait jamais.
  if (r.effacees >= PURGE_MAX) return { ...r, reste: true }
  // Colonnes complètes, comme tous les marqueurs du dépôt (cron-purge-tentatives) :
  // elles couvrent un éventuel NOT NULL.
  const { error } = await db.from('cron_logs').upsert({
    id: MARQUEUR, last_run: new Date(maintenant).toISOString(),
    total_messages: 0, total_replies: 0, errors: []
  }, { onConflict: 'id' })
  if (error) console.error('[controle] marqueur de purge non ecrit :', error.message)
  return r
}

module.exports = {
  BUCKET, FREQUENCES, FORMES, FORMES_ETAPE, POINTS_MAX, LIBELLE_MAX, POURQUOI_MAX, CONSERVATION_JOURS,
  DUREE_URL_S, controleVide, ecartJours, blocsEnAttente,
  lireControle, ecrireFrequence, formeEtape,
  ajouterPoint, modifierPoint, photoPoint, retirerPhotoPoint, supprimerPoint, deplacerPoint,
  tirerControles, lignesDuControle, controleDuMenage, photoReponse, validerControle,
  etatsControles, lireReponses, purgerPhotos, purgerPhotosSiDue, oublierBloc
}
