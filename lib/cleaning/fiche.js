// lib/cleaning/fiche.js — LA FICHE MÉNAGE D'UN LOGEMENT (lot 1 du chantier
// fiches ménage, 22 décembre 2026 ; spec docs/specs/spec-fiches-menage.md §3).
//
// SEUL WRITER de `menage_fiches`, de `menage_fiche_photos` et du bucket privé
// `menage-fiches`. Deux lecteurs, chacun derrière SES gardes :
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
const TEXTE_MAX = 2000
const LEGENDE_MAX = 120
const PHOTOS_MAX = 8
const TAILLE_MAX = 2 * 1024 * 1024
// Une heure : le temps de lire la fiche. L'app de la prestataire garde ensuite
// les photos elle-même pour le hors-ligne (spec §3.3), sans réutiliser l'URL.
const DUREE_URL_S = 3600

// ⚠ UNE CHAÎNE, et rien d'autre (constat 8 de la review finale) : `String(['acces'])`
// vaut 'acces', donc un tableau passait le contrôle et échouait en base — une
// panne 503 là où la réponse juste est un refus 400.
const estRubrique = r => typeof r === 'string' && RUBRIQUES.includes(r)

// Retours à la ligne unifiés, espaces de fin retirés. La LONGUEUR se juge
// APRÈS normalisation : c'est ce qui sera écrit, et ce que la base bornera.
// ⚠ `trimEnd()`, PAS `replace(/\s+$/, '')` (constat 2 de la review finale) :
// l'expression régulière est QUADRATIQUE sur une longue suite de blancs suivie
// d'un caractère — 5,8 s de calcul pour 120 000 espaces, avant même le refus de
// longueur. `trimEnd` retire les mêmes blancs, en temps linéaire.
function normaliserTexte (t) {
  return String(t == null ? '' : t).replace(/\r\n?/g, '\n').trimEnd()
}

function normaliserLegende (t) {
  return String(t == null ? '' : t).replace(/\s+/g, ' ').trim()
}

function ficheVide () {
  const r = {}
  for (const k of RUBRIQUES) r[k] = { texte: '', maj_le: null, photos: [] }
  return r
}

// ─── Lecture ────────────────────────────────────────────────────────────────
/**
 * La fiche d'un logement, ses quatre rubriques TOUJOURS présentes (vides si
 * rien n'est écrit), et pour chaque photo une URL signée d'une heure.
 * `{ ok: true, rubriques }` ou `{ panne: true }`.
 */
async function lireFiche (db, { userId, propertyId }) {
  const bien = String(propertyId)
  const [rT, rP] = await Promise.all([
    db.from('menage_fiches').select('rubrique, texte, maj_le')
      .eq('user_id', userId).eq('property_id', bien),
    db.from('menage_fiche_photos').select('id, rubrique, chemin, legende, ordre, cree_le')
      .eq('user_id', userId).eq('property_id', bien)
      .order('ordre', { ascending: true }).order('cree_le', { ascending: true })
  ])
  if (rT.error || rP.error) return { panne: true }

  const rubriques = ficheVide()
  for (const l of rT.data || []) {
    if (!estRubrique(l.rubrique)) continue
    rubriques[l.rubrique].texte = l.texte || ''
    rubriques[l.rubrique].maj_le = l.maj_le || null
  }
  const photos = (rP.data || []).filter(p => estRubrique(p.rubrique))
  if (photos.length) {
    const { data: signees, error } = await db.storage.from(BUCKET)
      .createSignedUrls(photos.map(p => p.chemin), DUREE_URL_S)
    if (error || !Array.isArray(signees)) return { panne: true }
    const urlDe = new Map()
    for (const s of signees) if (s && s.path && s.signedUrl && !s.error) urlDe.set(s.path, s.signedUrl)
    for (const p of photos) {
      // ⚠ UNE PHOTO SANS URL N'EST PAS MONTRÉE, elle n'est pas inventée : le
      // fichier a pu disparaître du bucket. Elle reste en base, l'hôte peut la
      // retirer ; la prestataire ne voit pas une image cassée.
      const url = urlDe.get(p.chemin)
      if (!url) continue
      rubriques[p.rubrique].photos.push({ id: p.id, legende: p.legende || '', url })
    }
  }
  return { ok: true, rubriques }
}

// ─── Écriture du texte ──────────────────────────────────────────────────────
async function ecrireTexte (db, { userId, propertyId, rubrique, texte, par }) {
  if (!estRubrique(rubrique)) return { refus: 'rubrique' }
  const t = normaliserTexte(texte)
  if (t.length > TEXTE_MAX) return { refus: 'texte_trop_long' }
  const maj_le = new Date().toISOString()
  const { error } = await db.from('menage_fiches').upsert({
    user_id: userId, property_id: String(propertyId), rubrique,
    texte: t, maj_le, maj_par: par || null
  }, { onConflict: 'user_id,property_id,rubrique' })
  if (error) return { panne: true }
  return { ok: true, texte: t, maj_le }
}

// ─── Ajout d'une photo ──────────────────────────────────────────────────────
/**
 * ⚠ LE FICHIER D'ABORD, LA LIGNE ENSUITE, et si la ligne échoue le fichier
 * est retiré : une ligne sans fichier serait une photo cassée chez la
 * prestataire, un fichier sans ligne un orphelin invisible dans un bucket
 * privé. Le second est le moindre mal, et il est journalisé.
 */
async function ajouterPhoto (db, { userId, propertyId, rubrique, octets, legende }) {
  if (!estRubrique(rubrique)) return { refus: 'rubrique' }
  if (!Buffer.isBuffer(octets) || !estJpeg(octets)) return { refus: 'type' }
  if (octets.length > TAILLE_MAX) return { refus: 'taille' }
  const leg = normaliserLegende(legende)
  if (leg.length > LEGENDE_MAX) return { refus: 'legende_trop_longue' }
  const bien = String(propertyId)

  // Un refus PROPRE avant d'écrire quoi que ce soit. La base tient aussi la
  // borne (trigger `menage_fiche_photos_max`) pour deux ajouts simultanés.
  const { data: deja, error: eCompte } = await db.from('menage_fiche_photos')
    .select('ordre').eq('user_id', userId).eq('property_id', bien).eq('rubrique', rubrique)
  if (eCompte) return { panne: true }
  if ((deja || []).length >= PHOTOS_MAX) return { refus: 'trop_de_photos' }
  const ordre = (deja || []).reduce((m, l) => Math.max(m, Number(l.ordre) || 0), 0) + 1

  // ⚠ UN NOM ALÉATOIRE, ET RIEN D'AUTRE : ni le bien, ni le COMPTE. L'adresse
  // signée remise à la prestataire contient le chemin ; un préfixe de compte
  // lui aurait livré l'identifiant du compte de l'hôte (trouvé par
  // tests/fiches-menage.test.js). La ligne en base dit à qui est le fichier.
  const id = crypto.randomUUID()
  const chemin = `${id}.jpg`
  const { error: eUp } = await db.storage.from(BUCKET)
    .upload(chemin, octets, { contentType: 'image/jpeg', upsert: false })
  if (eUp) return { panne: true }

  const { error: eIns } = await db.from('menage_fiche_photos').insert({
    id, user_id: userId, property_id: bien, rubrique, chemin, legende: leg, ordre
  })
  if (eIns) {
    try {
      const { error: eRm } = await db.storage.from(BUCKET).remove([chemin])
      if (eRm) console.error('[fiche] photo orpheline', chemin, eRm.message)
    } catch (e) {
      console.error('[fiche] photo orpheline', chemin)
    }
    if (/menage_fiche_photos_max/.test(String(eIns.message || ''))) return { refus: 'trop_de_photos' }
    return { panne: true }
  }
  const { data: s } = await db.storage.from(BUCKET).createSignedUrl(chemin, DUREE_URL_S)
  return { ok: true, photo: { id, legende: leg, url: (s && s.signedUrl) || null } }
}

// ─── Retrait d'une photo ────────────────────────────────────────────────────
/**
 * La LIGNE d'abord : sans elle, la photo n'est plus montrée à personne. Le
 * fichier ensuite ; s'il résiste, c'est un orphelin privé, journalisé.
 * L'ordre inverse laisserait une photo cassée chez la prestataire.
 */
async function retirerPhoto (db, { userId, propertyId, photoId }) {
  if (!photoId || !/^[0-9a-f-]{36}$/i.test(String(photoId))) return { refus: 'photo' }
  const { data: lignes, error } = await db.from('menage_fiche_photos')
    .delete().eq('id', String(photoId)).eq('user_id', userId)
    .eq('property_id', String(propertyId)).select('chemin')
  if (error) return { panne: true }
  if (!lignes || !lignes.length) return { refus: 'introuvable' }
  try {
    const { error: eDel } = await db.storage.from(BUCKET).remove(lignes.map(l => l.chemin))
    if (eDel) console.error('[fiche] fichier non efface', eDel.message)
  } catch (e) { console.error('[fiche] fichier non efface', e && e.message) }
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
  BUCKET, RUBRIQUES, TEXTE_MAX, LEGENDE_MAX, PHOTOS_MAX, TAILLE_MAX, DUREE_URL_S,
  estRubrique, normaliserTexte, normaliserLegende, ficheVide,
  lireFiche, ecrireTexte, ajouterPhoto, retirerPhoto, bienDuCompte, biensConfies
}
