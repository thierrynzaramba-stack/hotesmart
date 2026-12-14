// tests/messages-pieces-api.test.js — ce que `/api/messages` sert des photos
// d'un message (spec docs/specs/spec-messages-photos.md §4.3).
//
// ⚠ ON VERIFIE CE QUI SORT : une adresse SIGNEE de notre espace, ou un etat ;
// jamais l'adresse Channex ni le chemin ; UNE signature par reponse, pour les
// seuls messages rendus ; rien sans la table ; et les memes barrieres que les
// messages (perimetre, bien archive).
// Le double rend la ligne embarquee comme PostgREST (`pieces`), et ne la rend
// que si la lecture la demande.

process.env.SUPABASE_URL = process.env.SUPABASE_URL || 'http://localhost:54321'
process.env.SUPABASE_SERVICE_KEY = process.env.SUPABASE_SERVICE_KEY || 'test-key'

const test = require('node:test')
const assert = require('node:assert/strict')
const path = require('node:path')
const Module = require('node:module')

const PROD = '85e3a0ef-75bd-4c11-a3b7-e2811067dc36'
const MEMBRE = '18920ead-1111-2222-3333-444444444444'
const MODULES = ['../lib/require-permission', '../lib/permissions', '../lib/biens-vivants', '../lib/messages/traduction', '../lib/messages/pieces', '../api/messages']
const MIN = 60000
const il = (ms) => new Date(Date.now() - ms).toISOString()
const SOURCE = 'https://app.channex.io/api/v1/attachments/fil/x/1.jpeg'

const copiee = (n) => ({ ordre: n, statut: 'copiee', chemin: `${PROD}/m/${n}.jpg`, source_url: SOURCE })
const ligne = (id, body, ilYa, pieces, over = {}) => ({
  id, user_id: PROD, booking_id: 'B1', property_id: '209413',
  sender: 'guest', direction: 'inbound', body, sent_at: il(ilYa), created_at: il(ilYa),
  kind: 'message', origine: null, pieces, ...over
})

function preparer ({ lignes, sansTable = false, membre = false, perimetre = ['209413'], archives = [] } = {}) {
  const etat = { lectures: [], signatures: [] }
  const client = {
    auth: { getUser: async () => ({ data: { user: { id: membre ? MEMBRE : PROD } }, error: null }) },
    storage: {
      from: (bucket) => ({
        createSignedUrls: async (chemins, duree) => {
          etat.signatures.push({ bucket, chemins: [...chemins], duree })
          return { data: chemins.map(p => ({ path: p, signedUrl: `https://projet.supabase.co/storage/v1/object/sign/${bucket}/${p}?token=T` })), error: null }
        }
      })
    },
    from (nom) {
      const q = { colonnes: '', eq: {}, neq: {}, gte: {}, gt: {}, or: null, ordre: null, limite: null }
      const passeOr = (r) => {
        if (!q.or) return true
        const m = q.or.match(/(\w+)\.in\.\(([^)]*)\)/)
        if (!m) throw new Error('double : filtre .or inattendu — ' + q.or)
        return m[2].split(',').includes(String(r[m[1]]))
      }
      const executer = () => {
        etat.lectures.push({ table: nom, ...q })
        if (nom === 'profiles') {
          return { data: [{ id: 'p1', account_user_id: PROD, member_user_id: MEMBRE, is_owner: false, active: true, accepted_at: '2026-09-01' }], error: null }
        }
        if (nom === 'profile_permissions') {
          return { data: { profile_id: 'p1', property_scope: 'selected', property_ids: [], property_refs: perimetre, messages: 'read', reservations: 'read' }, error: null }
        }
        if (nom === 'properties') {
          return { data: archives.map(ref => ({ user_id: PROD, provider_property_id: ref, archive_le: '2026-11-01T00:00:00Z' })), error: null }
        }
        if (nom !== 'messages') return { data: [], error: null }
        const veutPieces = /messages_pieces/.test(q.colonnes)
        if (veutPieces && sansTable) {
          return { data: null, error: { code: 'PGRST200', message: "Could not find a relationship between 'messages' and 'messages_pieces' in the schema cache" } }
        }
        let rows = lignes
          .filter(r => Object.entries(q.eq).every(([k, v]) => String(r[k]) === String(v)))
          .filter(r => Object.entries(q.neq).every(([k, v]) => String(r[k]) !== String(v)))
          .filter(r => Object.entries(q.gte).every(([k, v]) => new Date(r[k]) >= new Date(v)))
          .filter(r => Object.entries(q.gt).every(([k, v]) => new Date(r[k]) > new Date(v)))
          .filter(passeOr)
        if (/messages_pieces!inner/.test(q.colonnes)) rows = rows.filter(r => Array.isArray(r.pieces) && r.pieces.length)
        if (q.ordre) {
          const [col, asc] = q.ordre
          rows = [...rows].sort((a, b) => (new Date(a[col]) - new Date(b[col])) * (asc ? 1 : -1))
        }
        if (q.limite != null) rows = rows.slice(0, q.limite)
        // L'embarque, tel que PostgREST le rend : les colonnes demandees seulement.
        rows = rows.map(r => {
          const o = { ...r }
          delete o.pieces
          if (veutPieces) o.pieces = (r.pieces || []).map(p => ({ ordre: p.ordre, statut: p.statut, chemin: p.chemin }))
          return o
        })
        return { data: rows, error: null }
      }
      const un = (r) => ({ data: Array.isArray(r.data) ? (r.data[0] || null) : r.data, error: r.error })
      const c = {
        select (col) { q.colonnes = String(col || ''); return c },
        eq (k, v) { q.eq[k] = v; return c },
        gte (k, v) { q.gte[k] = v; return c },
        gt (k, v) { q.gt[k] = v; return c },
        or (e) { q.or = e; return c },
        in () { return c }, not () { return c }, is () { return c },
        lte () { return c }, lt () { return c }, ilike () { return c }, like () { return c },
        range () { return c }, filter () { return c }, contains () { return c },
        neq (k, v) { q.neq[k] = v; return c },
        order (col, o) { if (!q.ordre) q.ordre = [col, !o || o.ascending !== false]; return c },
        limit (n) { q.limite = n; return c },
        single: async () => un(executer()),
        maybeSingle: async () => un(executer()),
        then (ok, ko) { return Promise.resolve(executer()).then(ok, ko) }
      }
      return c
    }
  }
  const abs = require.resolve(path.join(__dirname, '..', 'node_modules/@supabase/supabase-js'))
  const m = new Module(abs); m.exports = { createClient: () => client }; m.loaded = true
  require.cache[abs] = m
  for (const mod of MODULES) { try { delete require.cache[require.resolve(mod)] } catch {} }
  return etat
}

function reponse () {
  const r = { code: null, body: null, entetes: {} }
  r.status = c => { r.code = c; return r }
  r.json = b => { r.body = b; return r }
  r.setHeader = (k, v) => { r.entetes[k.toLowerCase()] = v }
  return r
}
async function appeler (query) {
  const res = reponse()
  await require('../api/messages')({ method: 'GET', query, body: null, headers: { authorization: 'Bearer j', 'x-compte': PROD } }, res)
  return res
}

const LIGNES = [
  ligne('m1', 'Bonjour', 10 * MIN, []),
  ligne('m2', '', 8 * MIN, [copiee(1), copiee(0)]),
  ligne('m3', '', 6 * MIN, [{ ordre: 0, statut: 'a_copier', chemin: null, source_url: SOURCE }]),
  ligne('m4', 'Voici la fuite', 4 * MIN, [{ ordre: 0, statut: 'echec', chemin: null, source_url: SOURCE }])
]

test('LE TEST QUI COMPTE : la liste porte les photos — adresse signee ou etat, jamais l\'adresse Channex ni le chemin', async () => {
  const etat = preparer({ lignes: LIGNES })
  const res = await appeler({ limit: '50', langue: 'fr' })
  assert.equal(res.code, 200, JSON.stringify(res.body))
  const conv = res.body.conversations.find(c => c.bookId === 'B1')
  const [sans, photos, enCours, perdue] = conv.messages
  assert.equal('pieces' in sans, false, 'un message sans photo garde sa forme')
  assert.equal('_pieces' in sans, false)
  assert.deepEqual(photos.pieces.map(p => p.etat), ['prete', 'prete'])
  assert.match(photos.pieces[0].url, new RegExp(`/messages-photos/${PROD}/m/0\\.jpg\\?token=T$`), 'dans leur ordre')
  assert.deepEqual(enCours.pieces, [{ etat: 'en_cours' }])
  assert.deepEqual(perdue.pieces, [{ etat: 'indisponible' }])
  const brut = JSON.stringify(res.body)
  assert.doesNotMatch(brut, /app\.channex\.io/)
  assert.doesNotMatch(brut, /"chemin"|"source_url"|"_pieces"|"statut"/)
  assert.equal(etat.signatures.length, 1, 'UNE signature pour toute la reponse')
  assert.equal(etat.signatures[0].bucket, 'messages-photos')
  assert.equal(etat.signatures[0].duree, 3600)
  assert.equal(etat.signatures[0].chemins.length, 2)
})

test('LE TEST QUI COMPTE : seules les conversations de la PAGE sont signees', async () => {
  const lignes = [
    ligne('a', '', 2 * MIN, [copiee(0)], { booking_id: 'RECENT', created_at: il(2 * MIN) }),
    ligne('b', '', 30 * MIN, [{ ...copiee(0), chemin: `${PROD}/ancien/0.jpg` }], { booking_id: 'ANCIEN' })
  ]
  const etat = preparer({ lignes })
  const res = await appeler({ limit: '1', langue: 'fr' })
  assert.equal(res.code, 200)
  assert.deepEqual(res.body.conversations.map(c => c.bookId), ['RECENT'])
  assert.deepEqual(etat.signatures.map(s => s.chemins), [[`${PROD}/m/0.jpg`]], 'la conversation hors page n\'est pas signee')
  assert.doesNotMatch(JSON.stringify(res.body), /_pieces/)
})

test('aucune photo : aucun appel de signature', async () => {
  const etat = preparer({ lignes: [ligne('m1', 'Bonjour', 10 * MIN, [])] })
  const res = await appeler({ limit: '50', langue: 'fr' })
  assert.equal(res.code, 200)
  assert.equal(etat.signatures.length, 0)
})

test('sans la table (migration en attente) : la page est servie, sans photo, et l\'absence est retenue', async () => {
  const etat = preparer({ lignes: LIGNES, sansTable: true })
  const res = await appeler({ limit: '50', langue: 'fr' })
  assert.equal(res.code, 200)
  const conv = res.body.conversations.find(c => c.bookId === 'B1')
  assert.equal(conv.messages.length, 4)
  assert.ok(conv.messages.every(m => !('pieces' in m)))
  const avant = etat.lectures.length
  await appeler({ direct: '1', fil: 'B1', depuis: il(60 * MIN), langue: 'fr' })
  assert.ok(etat.lectures.slice(avant).every(l => !/messages_pieces/.test(l.colonnes)), 'la table absente a ete redemandee')
})

test('LE TEST QUI COMPTE : en direct, un message neuf arrive avec sa photo', async () => {
  const etat = preparer({ lignes: LIGNES })
  const res = await appeler({ direct: '1', fil: 'B1', depuis: il(7 * MIN), langue: 'fr' })
  assert.equal(res.code, 200)
  assert.deepEqual(res.body.messages.map(m => m.pieces), [[{ etat: 'en_cours' }], [{ etat: 'indisponible' }]])
  assert.equal('pieces' in res.body, false, 'les photos du fil ne sont lues QUE sur demande')
  assert.equal(etat.signatures.length, 0, 'rien de pret : rien a signer')
})

test('LE TEST QUI COMPTE : `pieces=1` rend les photos du fil (copie arrivee apres, adresses renouvelees), en UNE lecture de plus', async () => {
  const etat = preparer({ lignes: LIGNES })
  await appeler({ direct: '1', fil: 'B1', depuis: il(1 * MIN), langue: 'fr' })
  const sans = etat.lectures.filter(l => l.table === 'messages').length
  const etat2 = preparer({ lignes: LIGNES })
  const res = await appeler({ direct: '1', fil: 'B1', depuis: il(1 * MIN), langue: 'fr', pieces: '1' })
  assert.equal(res.code, 200)
  assert.equal(etat2.lectures.filter(l => l.table === 'messages').length, sans + 1, 'une lecture de plus, une seule')
  const lecture = etat2.lectures.find(l => /messages_pieces!inner/.test(l.colonnes))
  assert.equal(lecture.eq.user_id, PROD)
  assert.equal(lecture.eq.booking_id, 'B1')
  assert.equal(lecture.limite, 100)
  assert.deepEqual(res.body.pieces.map(p => p.body), ['Voici la fuite', '', ''])
  const parEtat = res.body.pieces.map(p => p.pieces.map(x => x.etat).join(','))
  assert.deepEqual(parEtat, ['indisponible', 'en_cours', 'prete,prete'])
  for (const p of res.body.pieces) assert.deepEqual(Object.keys(p).sort(), ['body', 'direction', 'pieces', 'sent_at'])
  assert.equal(etat2.signatures.length, 1)
  assert.doesNotMatch(JSON.stringify(res.body), /app\.channex\.io|"chemin"|_pieces/)
})

test('⚠ SECURITE : un membre limite au bien A ne recoit AUCUNE photo du bien B, meme en demandant son fil', async () => {
  const lignes = [...LIGNES, ligne('b1', '', 2 * MIN, [{ ...copiee(0), chemin: `${PROD}/bienB/0.jpg` }], { booking_id: 'B2', property_id: '169567' })]
  const etat = preparer({ lignes, membre: true, perimetre: ['209413'] })
  const res = await appeler({ direct: '1', fil: 'B2', depuis: il(60 * MIN), langue: 'fr', pieces: '1' })
  assert.doesNotMatch(JSON.stringify(res.body), /bienB/)
  assert.deepEqual(res.body.pieces || [], [])
  assert.ok(etat.signatures.every(s => !s.chemins.some(c => /bienB/.test(c))), 'le fichier du bien B n\'a meme pas ete signe')
})

test('un bien archive ne rend pas ses photos — avec ou sans message neuf dans la relecture', async () => {
  // ⚠ LES DEUX CAS, ET LE SECOND EST LE VRAI GARDE-FOU. Avec des messages
  // neufs, la relecture d'un fil archive s'arrete avant tout (barriere
  // generale). SANS message neuf (curseur recent), seule la barriere propre
  // aux photos les retient : la retirer laissait le premier cas vert.
  for (const depuis of [il(60 * MIN), il(1 * MIN)]) {
    const etat = preparer({ lignes: LIGNES, archives: ['209413'] })
    const res = await appeler({ direct: '1', fil: 'B1', depuis, langue: 'fr', pieces: '1' })
    assert.doesNotMatch(JSON.stringify(res.body), /token=T|en_cours|indisponible/, depuis)
    assert.equal(etat.signatures.length, 0)
  }
})
