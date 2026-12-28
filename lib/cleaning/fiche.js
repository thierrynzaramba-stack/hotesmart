// lib/cleaning/fiche.js — LA FICHE MÉNAGE D'UN LOGEMENT (lot 1 du chantier
// fiches ménage, 22 décembre 2026 ; spec docs/specs/spec-fiches-menage.md §3).
//
// SEUL WRITER de `menage_fiches` (le texte d'introduction de chaque bloc), de
// `menage_fiche_etapes` (les étapes : texte + photo facultative, décision D13
// de Thierry du 23 décembre 2026) et du bucket privé `menage-fiches`. Deux lecteurs, chacun derrière SES gardes :
//   - l'hôte, par /api/menages (session + `menages`, compte délégué accepté) ;
//   - la prestataire, par /api/menages-public (lien + profil actif + périmètre).
// Ce module ne garde rien : il suppose le compte et le bien déjà autorisés, et
// il cloisonne chaque requête par `user_id` ET `property_id` (REVIEW.md
// règle 1 — la clé service contourne la RLS, ce filtre est la seule défense).
//
// ⚠ AUCUN CODE D'ACCÈS (décision D2 de Thierry) : aucune colonne n'en porte un.
//
// ⚠ TROIS ISSUES, JAMAIS DEUX : `{ ok }`, `{ refus: <code> }` (la demande est
// fautive : 4xx) et `{ panne: true }` (la base ou le stockage n'a pas répondu :
// 503). Une panne lue comme « fiche vide » ferait croire à la prestataire que
// l'hôte n'a rien écrit.

const crypto = require('crypto')
const { estJpeg } = require('../photo-bien')

const BUCKET = 'menage-fiches'
const RUBRIQUES = ['acces', 'deroule', 'equipements', 'mise_en_place']
const TEXTE_MAX = 2000        // le texte d'introduction d'un bloc
const ETAPE_TEXTE_MAX = 500   // le texte d'une étape
const ETAPES_MAX = 12         // par bloc ; la base tient la même borne (trigger)
const TAILLE_MAX = 2 * 1024 * 1024
const SENS = ['haut', 'bas']
const estUuid = v => typeof v === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v)
// Une heure : le temps de lire la fiche. L'app de la prestataire garde ensuite
// les photos elle-même pour le hors-ligne (spec §3.3), sans réutiliser l'URL.
const DUREE_URL_S = 3600

// ─── Les blocs AJOUTÉS (lot 3a, décision D18 ; spec §5.5) ────────────────────
// En plus des quatre blocs fixes, l'hôte ajoute les siens (« Vitres »,
// « Four »). L'identifiant d'un bloc ajouté est `bloc-<uuid>`, rangé dans la
// même colonne `rubrique` que les blocs fixes : texte, étapes, photos et
// contrôle passent par les writers existants, sans seconde forme.
// ⚠ LE MOTIF NE SUFFIT PAS : un bloc ajouté n'existe que s'il est dans
// `menage_fiche_blocs`, pour ce compte et ce logement, et pas supprimé. Tout
// writer qui reçoit un `bloc-…` le relit (`blocActif`) avant d'écrire.
const PREFIXE_BLOC = 'bloc-'
const BLOCS_MAX = 8            // la base tient la même borne (trigger)
const TITRE_BLOC_MAX = 60
const RE_BLOC = /^bloc-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/
const estBlocAjoute = r => typeof r === 'string' && RE_BLOC.test(r)
const uuidDuBloc = r => r.slice(PREFIXE_BLOC.length)

// ⚠ UNE CHAÎNE, et rien d'autre (constat 8 de la review finale) : `String(['acces'])`
// vaut 'acces', donc un tableau passait le contrôle et échouait en base — une
// panne 503 là où la réponse juste est un refus 400.
// Un bloc fixe, ou un identifiant de bloc ajouté BIEN FORMÉ — l'existence se
// relit à part (`blocActif`).
const estRubrique = r => typeof r === 'string' && (RUBRIQUES.includes(r) || RE_BLOC.test(r))

// Retours à la ligne unifiés, espaces de fin retirés. La LONGUEUR se juge
// APRÈS normalisation : c'est ce qui sera écrit, et ce que la base bornera.
// ⚠ `trimEnd()`, PAS `replace(/\s+$/, '')` (constat 2 de la review finale) :
// l'expression régulière est QUADRATIQUE sur une longue suite de blancs suivie
// d'un caractère — 5,8 s de calcul pour 120 000 espaces, avant même le refus de
// longueur. `trimEnd` retire les mêmes blancs, en temps linéaire.
function normaliserTexte (t) {
  return String(t == null ? '' : t).replace(/\r\n?/g, '\n').trimEnd()
}

// Le texte d'une étape : comme l'introduction, et sans blancs en tête. VIDE
// = refus : une étape est d'abord une consigne (la photo est facultative).
function normaliserEtape (t) {
  return normaliserTexte(t).trimStart()
}
function refusTexteEtape (t) {
  if (!t) return 'texte_vide'
  if (t.length > ETAPE_TEXTE_MAX) return 'texte_trop_long'
  return null
}
function refusPhoto (octets) {
  if (!Buffer.isBuffer(octets) || !estJpeg(octets)) return 'type'
  if (octets.length > TAILLE_MAX) return 'taille'
  return null
}
// L'identifiant de la PHOTO est le nom de son fichier, sans extension : il
// change quand la photo change, ce qui permet à l'app de la prestataire de ne
// jamais resservir une ancienne image gardée hors ligne sous une étape. Il
// n'apprend rien : le même nom voyage déjà dans l'adresse signée.
const idPhoto = chemin => String(chemin).replace(/\.jpg$/, '')

function ficheVide () {
  const r = {}
  for (const k of RUBRIQUES) r[k] = { texte: '', maj_le: null, etapes: [] }
  return r
}

// ─── Lecture des blocs ajoutés ──────────────────────────────────────────────
// Les blocs ajoutés d'un logement, dans l'ordre de l'hôte. `avecSupprimes` :
// pour l'historique (le titre d'un bloc supprimé reste lisible dans la fiche
// d'un ménage passé). Huit actifs au plus ; les supprimés s'accumulent — borne
// haute large, la lecture ne peut pas être tronquée en silence.
const BLOCS_LUS_MAX = 500
async function lireBlocs (db, { userId, propertyId, avecSupprimes = false }) {
  let q = db.from('menage_fiche_blocs').select('id, titre, ordre, cree_le, supprime_le')
    .eq('user_id', userId).eq('property_id', String(propertyId))
  if (!avecSupprimes) q = q.is('supprime_le', null)
  const { data, error } = await q.order('ordre', { ascending: true }).order('cree_le', { ascending: true })
    .limit(BLOCS_LUS_MAX + 1)
  if (error) return { panne: true }
  if ((data || []).length > BLOCS_LUS_MAX) return { panne: true }
  return { ok: true, blocs: (data || []).map(b => ({ id: PREFIXE_BLOC + b.id, titre: b.titre || '', supprime: !!b.supprime_le })) }
}
// Un bloc où l'on peut ÉCRIRE : un bloc fixe, ou un bloc ajouté de CE logement
// de CE compte, pas supprimé. `{ ok }`, `{ refus: 'rubrique' }` (identifiant
// mal formé), `{ refus: 'bloc_introuvable' }` (bien formé, mais pas — ou plus —
// à ce logement : supprimé dans un autre onglet, par exemple) ou `{ panne }`.
async function blocActif (db, { userId, propertyId, rubrique }) {
  if (RUBRIQUES.includes(rubrique)) return { ok: true }
  if (!estBlocAjoute(rubrique)) return { refus: 'rubrique' }
  const { data, error } = await db.from('menage_fiche_blocs').select('id')
    .eq('id', uuidDuBloc(rubrique)).eq('user_id', userId).eq('property_id', String(propertyId))
    .is('supprime_le', null).maybeSingle()
  if (error) return { panne: true }
  if (!data) return { refus: 'bloc_introuvable' }
  return { ok: true }
}
// Les blocs ajoutés NOMMÉS par `rubriques`, lus d'une requête bornée par leurs
// identifiants (huit actifs, plus des supprimés en nombre quelconque : la
// lecture n'est jamais celle de tout l'historique — review 1, M6).
// `{ ok, titre: Map, rang: Map, actifs: Set }` ; rien n'est lu sans bloc ajouté.
async function infosDesBlocs (db, { userId, propertyId, rubriques }) {
  const ids = [...new Set((rubriques || []).filter(estBlocAjoute).map(uuidDuBloc))]
  const vide = { ok: true, titre: new Map(), rang: new Map(), actifs: new Set() }
  if (!ids.length) return vide
  const { data, error } = await db.from('menage_fiche_blocs').select('id, titre, ordre, cree_le, supprime_le')
    .eq('user_id', userId).eq('property_id', String(propertyId)).in('id', ids)
    .order('ordre', { ascending: true }).order('cree_le', { ascending: true })
  if (error) return { panne: true }
  const lus = data || []
  return {
    ok: true,
    titre: new Map(lus.map(b => [PREFIXE_BLOC + b.id, b.titre || ''])),
    rang: new Map(lus.map((b, k) => [PREFIXE_BLOC + b.id, k])),
    actifs: new Set(lus.filter(b => !b.supprime_le).map(b => PREFIXE_BLOC + b.id))
  }
}
// Un bloc fixe est toujours actif ; un bloc ajouté, s'il est dans `actifs`.
const estActif = (rub, infos) => RUBRIQUES.includes(rub) || infos.actifs.has(rub)

async function signer (db, chemins) {
  if (!chemins.length) return new Map()
  const { data, error } = await db.storage.from(BUCKET).createSignedUrls(chemins, DUREE_URL_S)
  if (error || !Array.isArray(data)) return null
  const urlDe = new Map()
  for (const x of data) if (x && x.path && x.signedUrl && !x.error) urlDe.set(x.path, x.signedUrl)
  return urlDe
}
// ⚠ UNE PHOTO SANS ADRESSE N'EST PAS INVENTÉE : le fichier a pu disparaître du
// bucket. L'étape reste montrée (sa consigne compte), sans photo.
const photoDe = (chemin, urlDe) => (chemin && urlDe.get(chemin)) ? { id: idPhoto(chemin), url: urlDe.get(chemin) } : null

// ─── Lecture ────────────────────────────────────────────────────────────────
/**
 * La fiche d'un logement, ses quatre blocs fixes TOUJOURS présents (vides si
 * rien n'est écrit), puis ses blocs ajoutés dans l'ordre de l'hôte (lot 3a) :
 * le texte d'introduction, puis les étapes dans l'ordre, chaque photo avec une
 * URL signée d'une heure. `{ ok: true, rubriques, blocs }` — `blocs` : les
 * blocs ajoutés actifs (`{ id, titre }`) — ou `{ panne: true }`.
 * ⚠ Ce qui appartient à un bloc SUPPRIMÉ n'est jamais servi.
 */
async function lireFiche (db, { userId, propertyId }) {
  const bien = String(propertyId)
  const [rT, rE, rB] = await Promise.all([
    db.from('menage_fiches').select('rubrique, texte, maj_le')
      .eq('user_id', userId).eq('property_id', bien),
    db.from('menage_fiche_etapes').select('id, rubrique, texte, chemin, ordre, cree_le, maj_le')
      .eq('user_id', userId).eq('property_id', bien)
      .order('ordre', { ascending: true }).order('cree_le', { ascending: true }),
    lireBlocs(db, { userId, propertyId: bien })
  ])
  if (rT.error || rE.error || !rB.ok) return { panne: true }

  const rubriques = ficheVide()
  for (const b of rB.blocs) rubriques[b.id] = { texte: '', maj_le: null, etapes: [], titre: b.titre }
  for (const l of rT.data || []) {
    if (!rubriques[l.rubrique]) continue
    rubriques[l.rubrique].texte = l.texte || ''
    rubriques[l.rubrique].maj_le = l.maj_le || null
  }
  const etapes = (rE.data || []).filter(e => rubriques[e.rubrique])
  const urlDe = await signer(db, etapes.filter(e => e.chemin).map(e => e.chemin))
  if (!urlDe) return { panne: true }
  for (const e of etapes) {
    const r = rubriques[e.rubrique]
    r.etapes.push({ id: e.id, texte: e.texte || '', photo: photoDe(e.chemin, urlDe) })
    // `maj_le` d'un bloc = sa DERNIÈRE modification, introduction ou étape
    // (constat M2 de la review des étapes) : la prestataire lit « mise à jour
    // le… », et une étape changée aujourd'hui doit le dire.
    if (e.maj_le && (!r.maj_le || Date.parse(e.maj_le) > Date.parse(r.maj_le))) r.maj_le = e.maj_le
  }
  return { ok: true, rubriques, blocs: rB.blocs.map(b => ({ id: b.id, titre: b.titre })) }
}

// ─── Le texte d'introduction d'un bloc ──────────────────────────────────────
async function ecrireTexte (db, { userId, propertyId, rubrique, texte, par }) {
  if (!estRubrique(rubrique)) return { refus: 'rubrique' }
  const t = normaliserTexte(texte)
  if (t.length > TEXTE_MAX) return { refus: 'texte_trop_long' }
  const a = await blocActif(db, { userId, propertyId, rubrique })
  if (!a.ok) return a
  const maj_le = new Date().toISOString()
  const { error } = await db.from('menage_fiches').upsert({
    user_id: userId, property_id: String(propertyId), rubrique,
    texte: t, maj_le, maj_par: par || null
  }, { onConflict: 'user_id,property_id,rubrique' })
  if (error) return { panne: true }
  return { ok: true, texte: t, maj_le }
}

// ─── Fichiers ───────────────────────────────────────────────────────────────
// ⚠ UN NOM ALÉATOIRE, ET RIEN D'AUTRE : ni le bien, ni le COMPTE. L'adresse
// signée remise à la prestataire contient le chemin ; un préfixe de compte lui
// aurait livré l'identifiant du compte de l'hôte (trouvé par
// tests/fiches-menage.test.js). La ligne en base dit à qui est le fichier.
async function deposer (db, octets) {
  const chemin = `${crypto.randomUUID()}.jpg`
  const { error } = await db.storage.from(BUCKET)
    .upload(chemin, octets, { contentType: 'image/jpeg', upsert: false })
  if (error) return null
  return chemin
}
// Un fichier qui résiste est un orphelin PRIVÉ : journalisé, jamais une panne
// rendue à l'hôte pour un geste déjà fait en base.
async function retirerFichier (db, chemin) {
  if (!chemin) return
  try {
    const { error } = await db.storage.from(BUCKET).remove([chemin])
    if (error) console.error('[fiche] fichier non efface', chemin, error.message)
  } catch (e) { console.error('[fiche] fichier non efface', chemin, e && e.message) }
}
async function adresse (db, chemin) {
  if (!chemin) return null
  const { data } = await db.storage.from(BUCKET).createSignedUrl(chemin, DUREE_URL_S)
  return data && data.signedUrl ? { id: idPhoto(chemin), url: data.signedUrl } : null
}

// Une étape de CE logement de CE compte, ou rien. ⚠ Chaque geste sur une étape
// la relit par `id` ET `user_id` ET `property_id` : un identifiant d'un autre
// compte, ou d'un autre logement, est introuvable.
async function lireEtape (db, { userId, propertyId, etapeId }) {
  if (!estUuid(etapeId)) return { refus: 'etape' }
  const { data, error } = await db.from('menage_fiche_etapes').select('id, rubrique, chemin, ordre')
    .eq('id', etapeId).eq('user_id', userId).eq('property_id', String(propertyId)).maybeSingle()
  if (error) return { panne: true }
  if (!data) return { refus: 'introuvable' }
  // Une étape restée d'un bloc SUPPRIMÉ (son effacement a échoué, ou une
  // course avec la suppression) ne se modifie plus : elle n'est servie à
  // personne, et un fichier déposé pour elle ne serait jamais effacé
  // (review 1, constat 2). Un bloc fixe ne relit rien.
  const a = await blocActif(db, { userId, propertyId, rubrique: data.rubrique })
  if (a.panne) return a
  if (!a.ok) return { refus: 'introuvable' }
  return { ok: true, etape: data }
}

// ─── Ajouter une étape ──────────────────────────────────────────────────────
/**
 * ⚠ LE FICHIER D'ABORD, LA LIGNE ENSUITE, et si la ligne échoue le fichier
 * est retiré : une ligne qui désigne un fichier absent serait une photo
 * cassée chez la prestataire, un fichier sans ligne un orphelin invisible
 * dans un bucket privé. Le second est le moindre mal, et il est journalisé.
 */
async function ajouterEtape (db, { userId, propertyId, rubrique, texte, octets, par }) {
  if (!estRubrique(rubrique)) return { refus: 'rubrique' }
  const t = normaliserEtape(texte)
  const rt = refusTexteEtape(t)
  if (rt) return { refus: rt }
  const avecPhoto = octets != null
  if (avecPhoto) { const rp = refusPhoto(octets); if (rp) return { refus: rp } }
  const bien = String(propertyId)
  const a = await blocActif(db, { userId, propertyId: bien, rubrique })
  if (!a.ok) return a

  // Un refus PROPRE avant d'écrire quoi que ce soit. La base tient aussi la
  // borne (trigger `menage_fiche_etapes_max`) pour deux ajouts simultanés.
  const { data: deja, error: eCompte } = await db.from('menage_fiche_etapes')
    .select('ordre').eq('user_id', userId).eq('property_id', bien).eq('rubrique', rubrique)
  if (eCompte) return { panne: true }
  if ((deja || []).length >= ETAPES_MAX) return { refus: 'trop_d_etapes' }
  const ordre = (deja || []).reduce((m, l) => Math.max(m, Number(l.ordre) || 0), 0) + 1

  let chemin = null
  if (avecPhoto) {
    chemin = await deposer(db, octets)
    if (!chemin) return { panne: true }
  }
  const id = crypto.randomUUID()
  const { error: eIns } = await db.from('menage_fiche_etapes').insert({
    id, user_id: userId, property_id: bien, rubrique, texte: t, chemin, ordre,
    maj_le: new Date().toISOString(), maj_par: par || null
  })
  if (eIns) {
    await retirerFichier(db, chemin)
    if (/menage_fiche_etapes_max/.test(String(eIns.message || ''))) return { refus: 'trop_d_etapes' }
    return { panne: true }
  }
  return { ok: true, etape: { id, texte: t, photo: await adresse(db, chemin) } }
}

// ─── Modifier le texte d'une étape ──────────────────────────────────────────
async function modifierEtape (db, { userId, propertyId, etapeId, texte, par }) {
  if (!estUuid(etapeId)) return { refus: 'etape' }
  const t = normaliserEtape(texte)
  const rt = refusTexteEtape(t)
  if (rt) return { refus: rt }
  const l = await lireEtape(db, { userId, propertyId, etapeId })
  if (!l.ok) return l
  const { data, error } = await db.from('menage_fiche_etapes')
    .update({ texte: t, maj_le: new Date().toISOString(), maj_par: par || null })
    .eq('id', etapeId).eq('user_id', userId).eq('property_id', String(propertyId)).select('id')
  if (error) return { panne: true }
  if (!data || !data.length) return { refus: 'introuvable' }
  return { ok: true, etape: { id: etapeId, texte: t } }
}

// ─── Poser ou changer la photo d'une étape ──────────────────────────────────
/**
 * Le NOUVEAU fichier d'abord, puis la ligne — à condition qu'elle désigne
 * encore l'ancien (un second geste simultané ne s'écrase pas en silence) —,
 * puis l'ancien fichier retiré. Si la ligne refuse, c'est le nouveau fichier
 * qui part : l'étape garde sa photo d'avant, intacte.
 */
async function photoEtape (db, { userId, propertyId, etapeId, octets, par }) {
  if (!estUuid(etapeId)) return { refus: 'etape' }
  const rp = refusPhoto(octets)
  if (rp) return { refus: rp }
  const l = await lireEtape(db, { userId, propertyId, etapeId })
  if (!l.ok) return l
  const ancien = l.etape.chemin || null
  const chemin = await deposer(db, octets)
  if (!chemin) return { panne: true }
  let q = db.from('menage_fiche_etapes')
    .update({ chemin, maj_le: new Date().toISOString(), maj_par: par || null })
    .eq('id', etapeId).eq('user_id', userId).eq('property_id', String(propertyId))
  q = ancien ? q.eq('chemin', ancien) : q.is('chemin', null)
  const { data, error } = await q.select('id')
  if (error || !data || !data.length) {
    await retirerFichier(db, chemin)
    return error ? { panne: true } : { refus: 'conflit' }
  }
  await retirerFichier(db, ancien)
  return { ok: true, photo: await adresse(db, chemin) }
}

// ─── Retirer la photo d'une étape (l'étape reste) ───────────────────────────
// La LIGNE d'abord : sans chemin, la photo n'est plus montrée à personne. Le
// fichier ensuite. L'ordre inverse laisserait une photo cassée.
async function retirerPhotoEtape (db, { userId, propertyId, etapeId, par }) {
  const l = await lireEtape(db, { userId, propertyId, etapeId })
  if (!l.ok) return l
  const ancien = l.etape.chemin
  if (!ancien) return { ok: true }
  const { data, error } = await db.from('menage_fiche_etapes')
    .update({ chemin: null, maj_le: new Date().toISOString(), maj_par: par || null })
    .eq('id', etapeId).eq('user_id', userId).eq('property_id', String(propertyId))
    .eq('chemin', ancien).select('id')
  if (error) return { panne: true }
  if (!data || !data.length) return { refus: 'conflit' }
  await retirerFichier(db, ancien)
  return { ok: true }
}

// ─── Supprimer une étape ────────────────────────────────────────────────────
async function supprimerEtape (db, { userId, propertyId, etapeId }) {
  if (!estUuid(etapeId)) return { refus: 'etape' }
  const { data, error } = await db.from('menage_fiche_etapes')
    .delete().eq('id', etapeId).eq('user_id', userId)
    .eq('property_id', String(propertyId)).select('chemin')
  if (error) return { panne: true }
  if (!data || !data.length) return { refus: 'introuvable' }
  for (const x of data) await retirerFichier(db, x.chemin)
  return { ok: true }
}

// ─── Déplacer une étape d'un cran ───────────────────────────────────────────
/**
 * Le bloc est RENUMÉROTÉ (1, 2, 3…) dans le nouvel ordre : seules les étapes
 * dont le numéro change sont réécrites. Un bloc aux numéros abîmés (deux
 * ajouts simultanés ont pu prendre le même) se répare au premier déplacement.
 * Rend l'ordre obtenu, que l'écran applique tel quel.
 */
async function deplacerEtape (db, { userId, propertyId, etapeId, sens }) {
  if (!SENS.includes(sens)) return { refus: 'sens' }
  const l = await lireEtape(db, { userId, propertyId, etapeId })
  if (!l.ok) return l
  const bien = String(propertyId)
  const { data, error } = await db.from('menage_fiche_etapes').select('id, ordre')
    .eq('user_id', userId).eq('property_id', bien).eq('rubrique', l.etape.rubrique)
    .order('ordre', { ascending: true }).order('cree_le', { ascending: true })
  if (error) return { panne: true }
  const liste = (data || []).slice()
  const i = liste.findIndex(e => e.id === etapeId)
  if (i < 0) return { refus: 'introuvable' }
  const j = sens === 'haut' ? i - 1 : i + 1
  if (j >= 0 && j < liste.length) [liste[i], liste[j]] = [liste[j], liste[i]]
  for (let k = 0; k < liste.length; k++) {
    if (Number(liste[k].ordre) === k + 1) continue
    const { error: e } = await db.from('menage_fiche_etapes').update({ ordre: k + 1 })
      .eq('id', liste[k].id).eq('user_id', userId).eq('property_id', bien)
    if (e) return { panne: true }
  }
  return { ok: true, ordre: liste.map(e => e.id) }
}

// ─── Les blocs ajoutés : ajouter, renommer, déplacer, supprimer (lot 3a) ────
// Un titre tient sur une ligne : blancs et retours à la ligne ramenés à une
// espace. La longueur se juge après, comme pour les textes.
function normaliserTitre (t) {
  return String(t == null ? '' : t).replace(/\s+/g, ' ').trim()
}
function refusTitre (t) {
  if (!t) return 'titre_vide'
  if (t.length > TITRE_BLOC_MAX) return 'titre_trop_long'
  return null
}

async function ajouterBloc (db, { userId, propertyId, titre, par }) {
  const t = normaliserTitre(titre)
  const rt = refusTitre(t)
  if (rt) return { refus: rt }
  const bien = String(propertyId)
  // Un refus PROPRE avant d'écrire ; la base tient aussi la borne (trigger
  // `menage_fiche_blocs_max`) pour deux ajouts simultanés.
  const { data: deja, error: eCompte } = await db.from('menage_fiche_blocs').select('ordre')
    .eq('user_id', userId).eq('property_id', bien).is('supprime_le', null)
  if (eCompte) return { panne: true }
  if ((deja || []).length >= BLOCS_MAX) return { refus: 'trop_de_blocs' }
  const ordre = (deja || []).reduce((m, l) => Math.max(m, Number(l.ordre) || 0), 0) + 1
  const id = crypto.randomUUID()
  const { error } = await db.from('menage_fiche_blocs').insert({
    id, user_id: userId, property_id: bien, titre: t, ordre,
    maj_le: new Date().toISOString(), maj_par: par || null
  })
  if (error) {
    if (/menage_fiche_blocs_max/.test(String(error.message || ''))) return { refus: 'trop_de_blocs' }
    return { panne: true }
  }
  return { ok: true, bloc: { id: PREFIXE_BLOC + id, titre: t } }
}

async function renommerBloc (db, { userId, propertyId, rubrique, titre, par }) {
  if (!estBlocAjoute(rubrique)) return { refus: 'rubrique' }
  const t = normaliserTitre(titre)
  const rt = refusTitre(t)
  if (rt) return { refus: rt }
  const { data, error } = await db.from('menage_fiche_blocs')
    .update({ titre: t, maj_le: new Date().toISOString(), maj_par: par || null })
    .eq('id', uuidDuBloc(rubrique)).eq('user_id', userId).eq('property_id', String(propertyId))
    .is('supprime_le', null).select('id')
  if (error) return { panne: true }
  if (!data || !data.length) return { refus: 'bloc_introuvable' }
  return { ok: true, titre: t }
}

// Même règle que les étapes : les blocs ajoutés RENUMÉROTÉS dans le nouvel
// ordre, seuls ceux dont le numéro change réécrits ; l'ordre obtenu est rendu.
async function deplacerBloc (db, { userId, propertyId, rubrique, sens }) {
  if (!estBlocAjoute(rubrique)) return { refus: 'rubrique' }
  if (!SENS.includes(sens)) return { refus: 'sens' }
  const bien = String(propertyId)
  const { data, error } = await db.from('menage_fiche_blocs').select('id, ordre')
    .eq('user_id', userId).eq('property_id', bien).is('supprime_le', null)
    .order('ordre', { ascending: true }).order('cree_le', { ascending: true })
  if (error) return { panne: true }
  const liste = (data || []).slice()
  const i = liste.findIndex(b => b.id === uuidDuBloc(rubrique))
  if (i < 0) return { refus: 'bloc_introuvable' }
  const j = sens === 'haut' ? i - 1 : i + 1
  if (j >= 0 && j < liste.length) [liste[i], liste[j]] = [liste[j], liste[i]]
  for (let k = 0; k < liste.length; k++) {
    if (Number(liste[k].ordre) === k + 1) continue
    const { error: e } = await db.from('menage_fiche_blocs').update({ ordre: k + 1 })
      .eq('id', liste[k].id).eq('user_id', userId).eq('property_id', bien)
    if (e) return { panne: true }
  }
  return { ok: true, ordre: liste.map(b => PREFIXE_BLOC + b.id) }
}

/**
 * Supprimer un bloc ajouté (spec §5.5). ⚠ LE BLOC EST MARQUÉ D'ABORD : c'est
 * le geste que l'hôte voit, et à partir de là plus rien du bloc n'est servi
 * (`lireFiche` ne sert que les blocs actifs). Viennent ensuite son introduction
 * et ses étapes, puis leurs fichiers ; une étape supprimée emporte ses lignes
 * de contrôle (clé étrangère). Le réglage et les points de contrôle du bloc
 * sont l'affaire de `controle.oublierBloc` (son seul writer), appelé par
 * l'endpoint. Un échec APRÈS le marquage laisse des lignes que personne ne
 * lit : il est journalisé, pas rendu en panne pour un geste déjà fait.
 * Les tirages et les réponses déjà rendues restent : c'est l'historique.
 */
async function supprimerBloc (db, { userId, propertyId, rubrique }) {
  if (!estBlocAjoute(rubrique)) return { refus: 'rubrique' }
  const bien = String(propertyId)
  const { data, error } = await db.from('menage_fiche_blocs')
    .update({ supprime_le: new Date().toISOString() })
    .eq('id', uuidDuBloc(rubrique)).eq('user_id', userId).eq('property_id', bien)
    .is('supprime_le', null).select('id')
  if (error) return { panne: true }
  if (!data || !data.length) return { refus: 'bloc_introuvable' }
  const [rT, rE] = await Promise.all([
    db.from('menage_fiches').delete().eq('user_id', userId).eq('property_id', bien).eq('rubrique', rubrique),
    db.from('menage_fiche_etapes').delete().eq('user_id', userId).eq('property_id', bien)
      .eq('rubrique', rubrique).select('chemin')
  ])
  if (rT.error) console.error('[fiche] bloc supprimé : introduction restée', rubrique, rT.error.message)
  if (rE.error) console.error('[fiche] bloc supprimé : étapes restées', rubrique, rE.error.message)
  for (const x of (rE.data || [])) await retirerFichier(db, x.chemin)
  return { ok: true }
}

// ─── Les logements CONFIÉS à une prestataire (constat S1 de la review) ──────
// ⚠ PAS LE PÉRIMÈTRE DU LIEN À LUI SEUL. `public_tokens.property_ids` vide veut
// dire « tous les biens du compte » (un lien créé en portée « all »), et il
// n'est jamais vidé quand l'hôte retire le dernier logement d'une personne :
// le planning s'en accommode (il filtre par personne), la fiche non — son bloc
// Accès dit où sont les clés. Un logement lui est confié s'il porte une
// LIAISON ACTIVE à son nom, ou un ménage qu'elle porte (non annulé, depuis
// `depuis`) — un ménage sans réservation peut lui être confié hors liaison.
// Le périmètre du lien, quand il est posé, reste une borne en plus.
//
// ⚠ PAGINÉE, ET ELLE NE LÈVE JAMAIS (re-review du 23 décembre 2026, M4) : une
// ligne par ménage, sans borne haute — PostgREST tronquerait à 1000 en
// silence. Au-delà du plafond, ou sur toute erreur, c'est une PANNE : on ne
// décide pas sur un sous-ensemble, et le planning qui la lit en parallèle ne
// casse pas pour autant.
const PAGE_CONFIES = 1000
const PAGES_MAX_CONFIES = 10
async function lirePagesConfies (fabrique) {
  const tout = []
  for (let page = 0; page < PAGES_MAX_CONFIES; page++) {
    const { data, error } = await fabrique().range(page * PAGE_CONFIES, page * PAGE_CONFIES + PAGE_CONFIES - 1)
    if (error) return null
    const lot = data || []
    tout.push(...lot)
    if (lot.length < PAGE_CONFIES) return tout
  }
  return null
}
async function biensConfies (db, { userId, profilId, perimetre, depuis }) {
  if (!profilId) return { ok: true, refs: [] }
  try {
    const [l, m] = await Promise.all([
      // Une liaison par logement et par personne : `property_id` ordonne sans ex aequo.
      lirePagesConfies(() => db.from('property_cleaning_providers').select('property_id')
        .eq('user_id', userId).eq('provider_id', profilId).eq('active', true)
        .order('property_id', { ascending: true })),
      lirePagesConfies(() => db.from('menages').select('property_id')
        .eq('user_id', userId).eq('provider_id', profilId).neq('status', 'cancelled')
        .gte('departure_date', depuis)
        .order('id', { ascending: true }))
    ])
    if (!l || !m) return { panne: true }
    const borne = (perimetre || []).map(String)
    const refs = [...new Set([...l, ...m].map(x => String(x.property_id)))]
      .filter(r => !borne.length || borne.includes(r))
    return { ok: true, refs }
  } catch (e) {
    console.error('[fiche] biensConfies :', e && e.message)
    return { panne: true }
  }
}

// ─── Le bien existe-t-il dans ce compte ? ──────────────────────────────────
// Une référence passée dans le corps ne suffit pas : sans cette lecture, une
// fiche pourrait naître pour un bien inventé (ou celui d'un autre compte,
// dont la référence provider n'a aucune unicité globale).
async function bienDuCompte (db, { userId, propertyId }) {
  const { data, error } = await db.from('properties').select('provider_property_id, name')
    .eq('user_id', userId).eq('provider_property_id', String(propertyId)).maybeSingle()
  if (error) return { panne: true }
  if (!data) return { refus: 'bien' }
  return { ok: true, nom: data.name || '' }
}

module.exports = {
  BUCKET, RUBRIQUES, TEXTE_MAX, ETAPE_TEXTE_MAX, ETAPES_MAX, TAILLE_MAX, DUREE_URL_S,
  PREFIXE_BLOC, BLOCS_MAX, TITRE_BLOC_MAX,
  estRubrique, estBlocAjoute, normaliserTexte, normaliserEtape, normaliserTitre, ficheVide, idPhoto,
  lireFiche, ecrireTexte, ajouterEtape, modifierEtape, photoEtape, retirerPhotoEtape,
  supprimerEtape, deplacerEtape, bienDuCompte, biensConfies,
  lireBlocs, blocActif, infosDesBlocs, estActif, ajouterBloc, renommerBloc, deplacerBloc, supprimerBloc
}
