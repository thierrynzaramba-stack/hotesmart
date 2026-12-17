// lib/messages/pieces.js
// Les photos des messages (spec docs/specs/spec-messages-photos.md §3 et §4).
// WRITER UNIQUE de `messages_pieces` et de l'espace prive `messages-photos`.
//
// Trois moments, trois fonctions :
//   1. `piecesANoter` + `noterPieces` — a l'entree d'un message dans le coeur
//      (`recordMessage`), on NOTE les adresses Channex de ses pieces, en
//      `a_copier`. Aucun telechargement ici : le webhook et l'import doivent
//      rester rapides.
//   2. `copierPieces` — le cron messages telecharge chaque piece, la controle,
//      la depose dans l'espace prive, et passe la ligne en `copiee`.
//   3. `pieceAffichee` / `signerPieces` — /api/messages rend, pour chaque
//      piece, une adresse signee d'une heure, ou son etat.
//
// ⚠ AUCUNE APP NE LIT LE PROVIDER (regle du coeur de donnees) : la page ne
// recoit JAMAIS l'adresse Channex. Elle recoit une adresse signee de NOTRE
// espace, ou rien.
//
// CommonJS. Ne leve jamais : chaque fonction rend son resultat ou son motif.

const { randomUUID } = require('node:crypto')

const BUCKET = 'messages-photos'
const TABLE = 'messages_pieces'

// ⚠ « LES PHOTOS DEJA ECHANGEES NE SONT PAS RECUPEREES » (decision de Thierry
// du 14 decembre 2026). La synchronisation relit regulierement de vieux fils :
// sans cette borne, elle rapatrierait peu a peu les anciennes photos (138
// messages sans texte mesures en production ce jour-la). Une piece n'est notee
// que si SON MESSAGE date d'apres cette borne.
const MISE_EN_SERVICE = '2026-12-15T00:00:00Z'

// ⚠ SEULES LES ADRESSES DES PIECES CHANNEX SONT TELECHARGEES. Une adresse
// arbitraire ferait de notre serveur un client HTTP pilotable de l'exterieur
// (falsification de requetes cote serveur). L'hote ET le chemin sont exiges :
// c'est la forme mesuree le 14 decembre 2026
// (`https://app.channex.io/api/v1/attachments/<fil>/<…>/<…>.jpeg`).
const HOTE_SOURCE = 'app.channex.io'
const CHEMIN_SOURCE = '/api/v1/attachments/'
const LONGUEUR_MAX_URL = 2048
// ⚠ LE STOCKAGE DE CHANNEX, seule cible de redirection suivie (mesure du
// 15 decembre 2026 : 302 vers
// `https://production-log-storage.fra1.digitaloceanspaces.com/channex-channel-attachments/…`,
// adresse presignee). L'HOTE EXACT (espace `production-log-storage`, region
// `fra1`) et le DOSSIER des pieces sont exiges : un espace du meme nom dans
// une autre region peut appartenir a un tiers (review de ce correctif,
// constat 3). Un changement chez Channex fait echouer la copie VISIBLEMENT
// (`redirection_refusee_<code>`), jamais en silence.
const STOCKAGE_SOURCE = /^production-log-storage\.fra1\.digitaloceanspaces\.com$/
const CHEMIN_STOCKAGE = '/channex-channel-attachments/'
// Au-dela, on n'en note pas plus : un message de partenaire n'en porte que
// quelques-unes, et la borne protege la table d'une charge aberrante.
const MAX_PIECES_PAR_MESSAGE = 10

const MAX_OCTETS = 10 * 1024 * 1024
const MAX_ECHECS = 5
const LIMITE_PAR_PASSAGE = 20
const DELAI_PIECE_MS = 8000
// Une piece ne se commence pas avec moins que ca devant elle.
const RELIQUAT_PIECE_MS = 2500
const DUREE_SIGNATURE_S = 3600
// Une lecture de la page ne signe pas plus que ca en un appel.
const MAX_SIGNATURES = 300

let absenceDite = false
function direAbsence (contexte, error) {
  if (absenceDite) return
  absenceDite = true
  console.warn(`[pieces] ${contexte} : table ou espace absent (migration 2026-12-15-messages-pieces a appliquer) —`,
    error && (error.code || error.message))
}

// Meme regle que `migrationAbsente` des traductions : le CODE fait foi, et le
// nom du lot est exige (42P01 vaut pour n'importe quelle table).
const CODES_ABSENTE = new Set(['PGRST200', 'PGRST205', '42P01'])
function migrationAbsente (error) {
  if (!error) return false
  const texte = `${error.message || ''} ${error.details || ''} ${error.hint || ''}`
  if (!/messages_pieces/.test(texte)) return false
  if (error.code) return CODES_ABSENTE.has(String(error.code))
  return /does not exist|could not find/i.test(texte)
}

// ─── 1. Noter les pieces d'un message ────────────────────────────────────────

/** L'adresse, si c'est celle d'une piece Channex ; sinon `null`. */
function adresseAcceptee (brute) {
  const s = typeof brute === 'string' ? brute
    : (brute && typeof brute === 'object' && typeof brute.url === 'string' ? brute.url : null)
  if (!s || s.length > LONGUEUR_MAX_URL) return null
  let u
  try { u = new URL(s) } catch { return null }
  if (u.protocol !== 'https:') return null
  if (u.hostname !== HOTE_SOURCE || u.port !== '') return null
  if (u.username || u.password) return null
  if (!u.pathname.startsWith(CHEMIN_SOURCE)) return null
  // ⚠ L'ADRESSE GARDEE EST CELLE QUE LE PARTENAIRE A DONNEE, TELLE QUELLE :
  // c'est la cle d'unicite (message, adresse), et l'import comme le webhook
  // doivent la reconnaitre a l'identique.
  return s
}

/**
 * La cible d'une redirection de Channex, si c'est son stockage ; sinon `null`.
 * ⚠ L'ADRESSE RENDUE EST PRESIGNEE : elle porte une signature dans sa requete,
 * elle ne va jamais dans un journal ni en base.
 */
function redirectionAcceptee (location, base) {
  if (typeof location !== 'string' || !location || location.length > 4096) return null
  let u
  try { u = new URL(location, base) } catch { return null }
  if (u.protocol !== 'https:' || u.port !== '' || u.username || u.password) return null
  if (!STOCKAGE_SOURCE.test(u.hostname) || !u.pathname.startsWith(CHEMIN_STOCKAGE)) return null
  u.hash = ''
  return u.href
}

// L'adresse telle que `fetch` la demandera, et la rendra dans `res.url` :
// normalisee, sans fragment (review du correctif de redirection, constat 1).
function formeDemandee (url) {
  try { const u = new URL(url); u.hash = ''; return u.href } catch { return url }
}

const instantMs = (v) => {
  if (v == null) return NaN
  const s = String(v)
  return new Date(/(Z|[+-]\d{2}(:?\d{2})?)$/.test(s) || /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : s + 'Z').getTime()
}

/**
 * Les pieces a noter pour un message : `[{ source_url, ordre }]`.
 * Vide quand le message date d'avant la mise en service, quand rien n'est une
 * piece Channex, ou quand l'entree n'est pas une liste.
 * `sentAt` : l'instant du message chez le partenaire ; a defaut, maintenant
 * (un message qui arrive SANS instant arrive maintenant).
 */
function piecesANoter (brutes, { sentAt = null, maintenant = Date.now() } = {}) {
  if (!Array.isArray(brutes) || !brutes.length) return []
  const quand = sentAt != null && Number.isFinite(instantMs(sentAt)) ? instantMs(sentAt) : maintenant
  if (quand < instantMs(MISE_EN_SERVICE)) return []
  const vues = new Set()
  const sortie = []
  for (const b of brutes) {
    const url = adresseAcceptee(b)
    if (!url || vues.has(url)) continue
    vues.add(url)
    sortie.push({ source_url: url, ordre: sortie.length })
    if (sortie.length >= MAX_PIECES_PAR_MESSAGE) break
  }
  return sortie
}

/**
 * Note les pieces d'UN message du coeur, en `a_copier`. Idempotent : une
 * piece deja notee (meme message, meme adresse) n'est ni reecrite ni
 * dupliquee — une relecture d'import ne remet pas une piece copiee a copier.
 * ⚠ `userId` DOIT ETRE LE COMPTE DU MESSAGE : c'est l'appelant
 * (`recordMessage`) qui le garantit, en ne passant que l'identifiant d'une
 * ligne qu'il a lue ou ecrite DANS ce compte.
 * @returns {Promise<{ ok: boolean, notees: number, motif?: string }>}
 */
async function noterPieces (db, { userId, messageId, pieces }) {
  if (!db || !userId || !messageId || !Array.isArray(pieces) || !pieces.length) {
    return { ok: true, notees: 0 }
  }
  const lignes = pieces.map(p => ({
    message_id: String(messageId), user_id: String(userId),
    source_url: p.source_url, ordre: p.ordre
  }))
  try {
    const { error } = await db.from(TABLE)
      .upsert(lignes, { onConflict: 'message_id,source_url', ignoreDuplicates: true })
    if (error) {
      if (migrationAbsente(error)) { direAbsence('noter', error); return { ok: false, notees: 0, motif: 'migration_absente' } }
      console.error('[pieces] pieces non notees', error.message)
      return { ok: false, notees: 0, motif: 'ecriture' }
    }
    return { ok: true, notees: lignes.length }
  } catch (e) {
    console.error('[pieces] pieces non notees', e && e.message)
    return { ok: false, notees: 0, motif: 'exception' }
  }
}

// ─── 1 bis. La photo ENVOYEE par l'hote (spec-messages-photos.md §5) ─────────
// Elle entre dans le coeur DEJA COPIEE : les octets envoyes au voyageur sont
// ceux que l'on garde. Aucune adresse chez le partenaire n'est connue au moment
// de l'envoi (la reponse Channex rend `attachments` vide, doc Channex) : la
// source de la piece est une MARQUE, `envoi:<identifiant du depot>`, que
// `adresseAcceptee` refuse — rien ne sera jamais telecharge depuis elle.
// ⚠ C'EST AUSSI CE QUI EMPECHE LA PHOTO D'APPARAITRE DEUX FOIS : l'import
// relira ce message avec l'adresse Channex de la meme photo ; `recordMessage`
// ne note rien sur une ligne qui porte deja une piece envoyee.
const MARQUE_ENVOI = 'envoi:'
const sourceEnvoi = (attachmentId) => MARQUE_ENVOI + String(attachmentId)
const estPieceEnvoyee = (source) => typeof source === 'string' && source.startsWith(MARQUE_ENVOI)
// Un identifiant de depot raisonnable : celui de Channex est un UUID, la marque
// entre dans `source_url` (2048 au plus) et dans un chemin de journal.
const DEPOT_RE = /^[A-Za-z0-9-]{1,100}$/

/**
 * Depose les octets d'une photo envoyee dans l'espace prive, puis note la
 * piece `copiee` sur son message.
 * ⚠ `userId` ET `messageId` : ceux d'une ligne que l'appelant (`recordMessage`)
 * vient d'ecrire DANS CE COMPTE — meme contrat que `noterPieces`.
 * ⚠ RIEN A MOITIE : un depot refuse n'ecrit pas de ligne ; une ligne refusee
 * retire le fichier depose. Sans piece, l'import apportera la photo depuis
 * Channex et la copie du cron la gardera — le chemin de l'etape 1.
 * @returns {Promise<{ ok: boolean, chemin?: string, motif?: string }>}
 */
async function noterPieceEnvoyee (db, { userId, messageId, attachmentId, octets }) {
  if (!db || !userId || !messageId || !Buffer.isBuffer(octets) || !DEPOT_RE.test(String(attachmentId || ''))) {
    return { ok: false, motif: 'parametres' }
  }
  if (!UUID_RE.test(String(userId)) || !UUID_RE.test(String(messageId))) return { ok: false, motif: 'parametres' }
  const type = typeDeLImage(octets)
  if (!type) return { ok: false, motif: 'pas_une_image' }
  if (octets.length > MAX_OCTETS) return { ok: false, motif: 'trop_lourde' }
  const p = { id: randomUUID(), user_id: String(userId), message_id: String(messageId) }
  const chemin = cheminDe(p, type.ext)
  try {
    // `upsert: false` : un chemin neuf (identifiant de piece tire ici) ; un
    // fichier deja la serait une collision, jamais une copie a ecraser.
    const depot = await db.storage.from(BUCKET).upload(chemin, octets, { contentType: type.mime, upsert: false })
    if (depot && depot.error) {
      console.error('[pieces] photo envoyee non deposee', messageId, depot.error.message)
      return { ok: false, motif: 'depot' }
    }
    const { error } = await db.from(TABLE).insert({
      id: p.id, message_id: p.message_id, user_id: p.user_id, ordre: 0,
      source_url: sourceEnvoi(attachmentId), statut: 'copiee', chemin,
      type_mime: type.mime, octets: octets.length, copiee_le: new Date().toISOString()
    })
    if (error) {
      if (migrationAbsente(error)) direAbsence('noter la photo envoyee', error)
      else console.error('[pieces] photo envoyee non notee', messageId, error.message)
      const { error: retrait } = await db.storage.from(BUCKET).remove([chemin])
      if (retrait) console.error('[pieces] fichier orphelin', chemin, retrait.message)
      return { ok: false, motif: migrationAbsente(error) ? 'migration_absente' : 'ecriture' }
    }
    return { ok: true, chemin }
  } catch (e) {
    console.error('[pieces] photo envoyee non notee', messageId, e && e.message)
    return { ok: false, motif: 'exception' }
  }
}

// ─── 2. La copie ─────────────────────────────────────────────────────────────

/**
 * Le type d'une image, LU DANS SES OCTETS — jamais dans l'en-tete du
 * partenaire seul : c'est ce type qui part dans l'espace et dans la page.
 * @returns {{ mime: string, ext: string } | null}
 */
function typeDeLImage (o) {
  if (!o || o.length < 12) return null
  if (o[0] === 0xff && o[1] === 0xd8 && o[2] === 0xff) return { mime: 'image/jpeg', ext: 'jpg' }
  if (o[0] === 0x89 && o[1] === 0x50 && o[2] === 0x4e && o[3] === 0x47 &&
      o[4] === 0x0d && o[5] === 0x0a && o[6] === 0x1a && o[7] === 0x0a) return { mime: 'image/png', ext: 'png' }
  const ascii = (a, b) => Buffer.from(o.subarray(a, b)).toString('latin1')
  if (ascii(0, 4) === 'RIFF' && ascii(8, 12) === 'WEBP') return { mime: 'image/webp', ext: 'webp' }
  if (ascii(4, 8) === 'ftyp') {
    const marque = ascii(8, 12)
    if (['heic', 'heix', 'heim', 'heis', 'hevc', 'hevx'].includes(marque)) return { mime: 'image/heic', ext: 'heic' }
    if (['mif1', 'msf1'].includes(marque)) return { mime: 'image/heif', ext: 'heif' }
  }
  return null
}

function avecDelai (promesse, ms) {
  let minuteur
  const delai = new Promise(resolve => { minuteur = setTimeout(() => resolve({ delai: true }), ms) })
  return Promise.race([promesse, delai]).finally(() => clearTimeout(minuteur))
}

/**
 * Telecharge une piece. Rend `{ ok, octets }` ou `{ ok: false, motif,
 * definitif }` — `definitif` : reessayer ne changera rien (trop lourde, pas
 * une image).
 */
async function telecharger (url, { fetchImpl, delaiMs }) {
  // ⚠ UN MINUTEUR A NOUS, PAS `AbortSignal.timeout` : le sien ne retient pas
  // le processus, et il couvre aussi la LECTURE du corps — une reponse qui
  // s'arrete au milieu est coupee comme une reponse qui ne vient pas.
  const ctrl = new AbortController()
  const minuteur = setTimeout(() => ctrl.abort(Object.assign(new Error('delai'), { name: 'TimeoutError' })), Math.max(500, delaiMs))
  try {
    return await lireLaPiece(url, { fetchImpl, signal: ctrl.signal })
  } finally {
    clearTimeout(minuteur)
  }
}

// Une reponse refusee libere sa connexion : son corps n'est pas lu.
function liberer (res) {
  try { if (res && res.body && res.body.cancel) res.body.cancel().catch(() => {}) } catch {}
}

async function lireLaPiece (url, { fetchImpl, signal }) {
  let res
  let cible = formeDemandee(url)
  // ⚠ UNE SEULE REDIRECTION, ET SEULEMENT VERS LE STOCKAGE DE CHANNEX
  // (recette staging du 15 decembre 2026). Channex ne sert pas ses pieces : il
  // rend 302 vers son espace de stockage, ou la photo est en 200. La mesure
  // du 14 decembre (« 200 sans detour ») suivait la redirection sans le dire.
  // La redirection n'est JAMAIS suivie par `fetch` (la requete partirait vers
  // sa cible avant tout controle, review 1 constat 3) : on lit `location`, on
  // la controle (`redirectionAcceptee`), puis seulement on la demande — et une
  // seconde redirection est refusee.
  for (let saut = 0; ; saut++) {
    try {
      // ⚠ `Accept: */*`, JAMAIS `image/*` (recette staging du 15 decembre
      // 2026) : Channex rend 406 a `image/*`. Le type de la piece se lit de
      // toute facon dans ses OCTETS, plus bas.
      res = await fetchImpl(cible, { signal, redirect: 'manual', headers: { accept: '*/*' } })
    } catch (e) {
      return { ok: false, motif: signal.aborted ? 'delai' : 'reseau' }
    }
    if (!res || res.status < 300 || res.status >= 400) break
    const suite = saut === 0 ? redirectionAcceptee(res.headers && res.headers.get ? res.headers.get('location') : null, cible) : null
    liberer(res)
    // Le code dans le motif : le jour ou Channex change de comportement, le
    // bilan dit lequel (constat 5). Jamais l'adresse.
    if (!suite) return { ok: false, motif: `redirection_refusee_${res.status}` }
    cible = suite
  }
  const abandonner = (sortie) => { liberer(res); return sortie }
  if (!res || !res.ok) return abandonner({ ok: false, motif: `http_${res ? res.status : '?'}` })
  // Second filet : une reponse qui ne viendrait pas de l'adresse demandee.
  if (res.url && res.url !== cible) return abandonner({ ok: false, motif: 'redirection' })
  const annonce = Number(res.headers && res.headers.get ? res.headers.get('content-length') : NaN)
  if (Number.isFinite(annonce) && annonce > MAX_OCTETS) return abandonner({ ok: false, motif: 'trop_lourde', definitif: true })
  // ⚠ LA TAILLE SE COMPTE A LA LECTURE : un `content-length` absent ou faux ne
  // fait pas lire 100 Mo en memoire.
  const morceaux = []
  let total = 0
  try {
    if (res.body && typeof res.body.getReader === 'function') {
      const lecteur = res.body.getReader()
      for (;;) {
        const { done, value } = await lecteur.read()
        if (done) break
        total += value.length
        if (total > MAX_OCTETS) {
          try { await lecteur.cancel() } catch {}
          return { ok: false, motif: 'trop_lourde', definitif: true }
        }
        morceaux.push(Buffer.from(value))
      }
    } else {
      const b = Buffer.from(await res.arrayBuffer())
      if (b.length > MAX_OCTETS) return { ok: false, motif: 'trop_lourde', definitif: true }
      morceaux.push(b)
      total = b.length
    }
  } catch (e) {
    return { ok: false, motif: signal.aborted ? 'delai' : 'lecture' }
  }
  if (!total) return { ok: false, motif: 'vide' }
  return { ok: true, octets: Buffer.concat(morceaux, total) }
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** Le chemin d'une piece dans l'espace prive : `<compte>/<message>/<piece>.<ext>`. */
function cheminDe (p, ext) {
  return `${p.user_id}/${p.message_id}/${p.id}.${ext}`
}

async function noterEchec (db, p, motif, definitif) {
  const echecs = (Number(p.echecs) || 0) + 1
  const statut = definitif || echecs >= MAX_ECHECS ? 'echec' : 'a_copier'
  const { error } = await db.from(TABLE)
    .update({ echecs, motif: String(motif).slice(0, 60), statut })
    .eq('id', p.id).eq('statut', 'a_copier')
  if (error) console.error('[pieces] echec non note', p.id, error.message)
  return statut
}

/**
 * La tache du cron messages : copie au plus `limite` pieces `a_copier`, les
 * plus recentes d'abord, sans depasser `echeance`.
 * ⚠ BORNEE DEUX FOIS : par le nombre, et par le temps — une piece ne se
 * commence pas a moins de `RELIQUAT_PIECE_MS` de l'echeance, et chacune a son
 * propre delai.
 * @returns {Promise<{ lues: number, copiees: number, echecs: number, abandonnees: number, motif?: string }>}
 */
async function copierPieces (db, {
  echeance = Date.now() + 20000, limite = LIMITE_PAR_PASSAGE,
  fetchImpl = globalThis.fetch, maintenant = () => Date.now(),
  // Le delai plein d'une piece (injectable pour les tests).
  delaiPieceMs = DELAI_PIECE_MS
} = {}) {
  const bilan = { lues: 0, copiees: 0, echecs: 0, abandonnees: 0 }
  if (echeance - maintenant() < RELIQUAT_PIECE_MS) return { ...bilan, motif: 'sans_temps' }
  let file
  try {
    const r = await db.from(TABLE)
      .select('id, user_id, message_id, source_url, echecs')
      .eq('statut', 'a_copier')
      .order('cree_le', { ascending: false })
      .limit(limite)
    if (r.error) {
      if (migrationAbsente(r.error)) { direAbsence('copier', r.error); return { ...bilan, motif: 'migration_absente' } }
      console.error('[pieces] file illisible', r.error.message)
      return { ...bilan, motif: 'lecture' }
    }
    file = r.data || []
  } catch (e) {
    console.error('[pieces] file illisible', e && e.message)
    return { ...bilan, motif: 'lecture' }
  }
  bilan.lues = file.length
  for (const p of file) {
    const reste = echeance - maintenant()
    if (reste < RELIQUAT_PIECE_MS) break
    try {
      // ⚠ LA LIGNE EST RECONTROLEE AVANT TOUT TELECHARGEMENT : le writer est le
      // seul a ecrire cette table, mais un controle de plus ne coute rien, et
      // le chemin du fichier se construit avec ces valeurs.
      if (!adresseAcceptee(p.source_url) || !UUID_RE.test(String(p.id)) ||
          !UUID_RE.test(String(p.user_id)) || !UUID_RE.test(String(p.message_id))) {
        await noterEchec(db, p, 'adresse_refusee', true)
        bilan.abandonnees++
        continue
      }
      const delai = Math.min(delaiPieceMs, reste - 500)
      const t = await telecharger(p.source_url, { fetchImpl, delaiMs: delai })
      // ⚠ UNE COUPURE PAR NOTRE PROPRE BUDGET N'EST PAS LA FAUTE DE LA SOURCE
      // (review 1, constat 4) : une piece commencee en fin de passage, avec
      // moins que son delai plein, n'use pas un de ses cinq essais.
      if (!t.ok && t.motif === 'delai' && delai < delaiPieceMs) { bilan.echecs++; continue }
      if (!t.ok) {
        const statut = await noterEchec(db, p, t.motif, t.definitif)
        if (statut === 'echec') bilan.abandonnees++
        else bilan.echecs++
        continue
      }
      const type = typeDeLImage(t.octets)
      if (!type) {
        await noterEchec(db, p, 'pas_une_image', true)
        bilan.abandonnees++
        continue
      }
      const chemin = cheminDe(p, type.ext)
      const delaiDepot = Math.max(500, Math.min(delaiPieceMs, echeance - maintenant() - 300))
      const depot = await avecDelai(db.storage.from(BUCKET)
        .upload(chemin, t.octets, { contentType: type.mime, upsert: true }), delaiDepot)
      if (depot && depot.delai && delaiDepot < delaiPieceMs) { bilan.echecs++; continue }
      if (!depot || depot.delai || depot.error) {
        // L'espace pas encore cree (migration en attente) : dit une fois.
        if (depot && depot.error && /bucket not found/i.test(depot.error.message || '')) direAbsence('deposer', depot.error)
        const statut = await noterEchec(db, p, depot && depot.delai ? 'depot_delai' : 'depot', false)
        if (statut === 'echec') bilan.abandonnees++
        else bilan.echecs++
        continue
      }
      const { error } = await db.from(TABLE)
        .update({ statut: 'copiee', chemin, type_mime: type.mime, octets: t.octets.length,
          copiee_le: new Date(maintenant()).toISOString(), motif: null })
        .eq('id', p.id).eq('statut', 'a_copier')
      if (error) {
        console.error('[pieces] copie non notee', p.id, error.message)
        bilan.echecs++
        continue
      }
      bilan.copiees++
    } catch (e) {
      console.error('[pieces] copie en echec', p && p.id, e && e.message)
      bilan.echecs++
    }
  }
  return bilan
}

// ─── 3. La lecture par l'ecran ───────────────────────────────────────────────

// Les colonnes embarquees dans la lecture des messages (/api/messages), par la
// cle etrangere : aucune requete de plus pour savoir si un message a une photo.
const COLONNES_PIECES = ', pieces:messages_pieces(ordre, statut, chemin)'

/**
 * Signe, EN UN APPEL, les fichiers copies des pieces donnees.
 * @returns {Promise<Map<string, string>>} chemin -> adresse signee
 */
async function signerPieces (db, pieces) {
  const chemins = [...new Set((pieces || [])
    .filter(p => p && p.statut === 'copiee' && p.chemin)
    .map(p => String(p.chemin)))]
  const urls = new Map()
  if (!chemins.length) return urls
  if (chemins.length > MAX_SIGNATURES) {
    console.warn(`[pieces] ${chemins.length} photos a signer, ${MAX_SIGNATURES} signees`)
  }
  try {
    const { data, error } = await db.storage.from(BUCKET)
      .createSignedUrls(chemins.slice(0, MAX_SIGNATURES), DUREE_SIGNATURE_S)
    if (error || !Array.isArray(data)) {
      console.error('[pieces] signature impossible', error && error.message)
      return urls
    }
    // Rapprochees par le CHEMIN, jamais par la position (meme regle que les
    // justificatifs du compte de charges).
    for (const x of data) if (x && !x.error && x.signedUrl && x.path) urls.set(String(x.path), x.signedUrl)
  } catch (e) {
    console.error('[pieces] signature impossible', e && e.message)
  }
  return urls
}

/**
 * Ce que la page recoit d'une piece : `{ etat: 'prete', url }` (plus
 * `format: 'heic'` pour une photo que la plupart des navigateurs n'affichent
 * pas), `{ etat: 'en_cours' }` ou `{ etat: 'indisponible' }`. Jamais
 * l'adresse du partenaire ; le chemin n'apparait que DANS l'adresse signee,
 * qui ne vaut qu'une heure et que pour lui.
 */
function pieceAffichee (p, urls) {
  if (!p) return null
  if (p.statut === 'copiee') {
    const url = p.chemin && urls && urls.get(String(p.chemin))
    // ⚠ COPIEE MAIS NON SIGNEE (signature ratee, ou au-dela du plafond) :
    // « en cours », pas « indisponible » (review 1, constat 5). La page relit
    // une piece en cours ; une piece indisponible, plus jamais.
    if (!url) return { etat: 'en_cours' }
    // ⚠ LE HEIC N'EST PAS UNE IMAGE POUR CHROME NI FIREFOX (review 1, constat
    // 2) : affiche en <img>, il echouait, et chaque echec faisait relire et
    // re-signer le fil. La page en fait un lien a ouvrir.
    return /\.(heic|heif)$/i.test(String(p.chemin)) ? { etat: 'prete', url, format: 'heic' } : { etat: 'prete', url }
  }
  if (p.statut === 'echec') return { etat: 'indisponible' }
  return { etat: 'en_cours' }
}

/** Les pieces d'un message, dans leur ordre, telles que la page les recoit. */
function piecesAffichees (brutes, urls) {
  if (!Array.isArray(brutes) || !brutes.length) return []
  return [...brutes]
    .sort((a, b) => (Number(a && a.ordre) || 0) - (Number(b && b.ordre) || 0))
    .map(p => pieceAffichee(p, urls))
    .filter(Boolean)
}

module.exports = {
  BUCKET, TABLE, MISE_EN_SERVICE, MAX_OCTETS, MAX_ECHECS, LIMITE_PAR_PASSAGE,
  DUREE_SIGNATURE_S, COLONNES_PIECES,
  adresseAcceptee, redirectionAcceptee, piecesANoter, noterPieces,
  MARQUE_ENVOI, sourceEnvoi, estPieceEnvoyee, noterPieceEnvoyee,
  typeDeLImage, copierPieces, cheminDe,
  signerPieces, pieceAffichee, piecesAffichees,
  migrationAbsente, nouvelIdentifiant: randomUUID
}
