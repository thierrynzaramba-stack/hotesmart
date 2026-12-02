// tests/relecture-fil.test.js — dette 169 : relire UN fil chez le partenaire
// avant de classer (spec docs/specs/spec-info-manquante-reponse-hote.md §2 B).
// Le connecteur seul : la pagination, la borne `depuis`, la traduction vers le
// cœur, et ce qui rend le fil « incomplet ». Le branchement dans le cron est
// éprouvé dans tests/guestflow-boucle.test.js.

process.env.SUPABASE_URL = process.env.SUPABASE_URL || 'http://localhost:54321'
process.env.SUPABASE_SERVICE_KEY = process.env.SUPABASE_SERVICE_KEY || 'test-key'
process.env.CHANNEL_BASE_URL = process.env.CHANNEL_BASE_URL || 'https://api.exemple'
process.env.CHANNEL_API_KEY = process.env.CHANNEL_API_KEY || 'cle-test'

const test = require('node:test')
const assert = require('node:assert/strict')

let ecrits = []
let reponseEcriture = () => ({ ok: true })
function channexFrais () {
  const rm = require.resolve('../lib/record-message')
  require.cache[rm] = { id: rm, filename: rm, loaded: true,
    exports: { recordMessage: async (o) => { ecrits.push(o); return reponseEcriture(o) } } }
  delete require.cache[require.resolve('../lib/channels/channex')]
  return require('../lib/channels/channex')
}

function avecFetch (repondre, fn) {
  const avant = global.fetch
  const appels = []
  global.fetch = async (url) => {
    appels.push(String(url))
    const { status = 200, json } = repondre(String(url), appels.length)
    return { ok: status >= 200 && status < 300, status, headers: { get: () => null }, text: async () => JSON.stringify(json) }
  }
  return Promise.resolve(fn(appels)).finally(() => { global.fetch = avant })
}

const msg = (id, sender, inserted_at, message = 'texte ' + id) => ({ id, attributes: { sender, message, inserted_at } })
const CTX = { userId: 'u1', propertyId: 'P1' }

test.beforeEach(() => { ecrits = []; reponseEcriture = () => ({ ok: true }) })

test('LE TEST QUI COMPTE : la reponse de l hote, absente du cœur, est ECRITE par le meme writer que l import — avec son fil', async () => {
  const ch = channexFrais()
  await avecFetch(url => {
    const page = Number(/pagination\[page\]=(\d+)/.exec(url)[1])
    if (page === 1) {
      return { json: { data: [
        msg('m1', 'guest', '2026-11-23T15:47:33.000000'),
        msg('m2', 'property', '2026-11-23T15:57:03.000000', 'Le ménage est en cours'),
        msg('m3', 'guest', '2026-11-23T15:57:34.000000')
      ] } }
    }
    return { json: { data: [] } }
  }, async (appels) => {
    const r = await ch.relireFil(CTX, { filId: 'F1', bookingId: 'B1', ota: 'airbnb', depuis: '2026-11-23T15:45:33Z' })
    assert.deepEqual(r, { ok: true, complet: true, lus: 3, ecrits: 3 })
    assert.ok(appels[0].includes('/message_threads/F1/messages?'))
    const hote = ecrits.find(e => e.providerMsgId === 'm2')
    assert.equal(hote.direction, 'outbound')
    assert.equal(hote.sender, 'host')
    assert.equal(hote.threadId, 'F1', 'le fil, cle de la reconciliation')
    assert.equal(hote.bookingId, 'B1')
    assert.equal(hote.propertyId, 'P1')
    assert.equal(hote.userId, 'u1')
    assert.equal(hote.sentAt, '2026-11-23T15:57:03.000000Z', 'l instant rendu en UTC, comme l import')
    assert.equal(hote.provider, 'channex')
    assert.equal(hote.kind, 'message')
    assert.equal(hote.ota, 'airbnb', 'le canal transmis par l appelant')
  })
})

test('relireFil : seuls les messages a partir de `depuis` sont ecrits (le reste est deja au cœur)', async () => {
  const ch = channexFrais()
  await avecFetch(url => /page\]=1&/.test(url)
    ? { json: { data: [msg('vieux', 'guest', '2026-11-20T10:00:00'), msg('neuf', 'property', '2026-11-23T16:00:00')] } }
    : { json: { data: [] } }, async () => {
    const r = await ch.relireFil(CTX, { filId: 'F1', bookingId: 'B1', depuis: '2026-11-23T15:00:00Z' })
    assert.equal(r.lus, 2)
    assert.deepEqual(ecrits.map(e => e.providerMsgId), ['neuf'])
  })
})

test('relireFil : une page COURTE n est pas une fin — on lit jusqu a la page vide (review 1 de la dette 129, T1)', async () => {
  const ch = channexFrais()
  await avecFetch(url => {
    const page = Number(/pagination\[page\]=(\d+)/.exec(url)[1])
    if (page === 1) return { json: { data: [msg('m1', 'guest', '2026-11-23T16:00:00')], meta: { limit: 100 } } }
    if (page === 2) return { json: { data: [msg('m2', 'property', '2026-11-23T16:05:00')] } }
    return { json: { data: [] } }
  }, async (appels) => {
    const r = await ch.relireFil(CTX, { filId: 'F1', bookingId: 'B1' })
    assert.equal(r.complet, true)
    assert.deepEqual(ecrits.map(e => e.providerMsgId), ['m1', 'm2'])
    assert.equal(appels.length, 3)
  })
})

test('relireFil : un refus du partenaire (429) rend `ok: false` — rien n est declare relu', async () => {
  const ch = channexFrais()
  await avecFetch(() => ({ status: 429, json: { errors: { code: 'http_too_many_requests' } } }), async () => {
    const r = await ch.relireFil(CTX, { filId: 'F1', bookingId: 'B1' })
    assert.equal(r.ok, false)
    assert.equal(r.complet, false)
    assert.equal(r.erreur, 'http_too_many_requests')
  })
})

test('relireFil : pagination ignoree (meme page rendue) = fil INCOMPLET', async () => {
  const ch = channexFrais()
  await avecFetch(() => ({ json: { data: [msg('m1', 'guest', '2026-11-23T16:00:00')] } }), async (appels) => {
    const r = await ch.relireFil(CTX, { filId: 'F1', bookingId: 'B1' })
    assert.equal(r.ok, true)
    assert.equal(r.complet, false)
    assert.equal(appels.length, 2)
    assert.deepEqual(ecrits.map(e => e.providerMsgId), ['m1'], 'un message vu deux fois n est ecrit qu une fois')
  })
})

test('relireFil : echeance depassee = fil INCOMPLET, aucun appel', async () => {
  const ch = channexFrais()
  await avecFetch(() => ({ json: { data: [] } }), async (appels) => {
    const r = await ch.relireFil(CTX, { filId: 'F1', bookingId: 'B1', echeance: Date.now() - 1 })
    assert.equal(r.complet, false)
    assert.equal(appels.length, 0)
  })
})

test('relireFil : sans compte, sans bien ou sans fil — refus, aucun appel (cloisonnement par compte)', async () => {
  const ch = channexFrais()
  await avecFetch(() => ({ json: { data: [] } }), async (appels) => {
    assert.equal((await ch.relireFil({ propertyId: 'P1' }, { filId: 'F1' })).ok, false)
    assert.equal((await ch.relireFil({ userId: 'u1' }, { filId: 'F1' })).ok, false)
    assert.equal((await ch.relireFil(CTX, {})).ok, false)
    assert.equal(appels.length, 0)
  })
})

test('versLeCoeur : UNE traduction pour l import et la relecture — l import l appelle (pas de seconde copie)', () => {
  const fs = require('node:fs')
  const src = fs.readFileSync(require.resolve('../lib/channels/channex.js'), 'utf8')
  const corpsImport = src.slice(src.indexOf('async function importMessages'), src.indexOf('async function relireFil'))
  assert.match(corpsImport, /recordMessage\(versLeCoeur\(m, \{/)
  assert.doesNotMatch(corpsImport, /sender:\s+isGuest/, 'aucune traduction recopiee dans l import')
  const ch = channexFrais()
  const a = ch.versLeCoeur(msg('x', 'guest', '2026-11-23T16:00:00'), { userId: 'u', propId: 'p', bookingId: 'b', filId: 'f', ota: 'airbnb' })
  assert.deepEqual(a, { userId: 'u', provider: 'channex', propertyId: 'p', bookingId: 'b', direction: 'inbound', sender: 'guest',
    body: 'texte x', providerMsgId: 'x', threadId: 'f', ota: 'airbnb', sentAt: '2026-11-23T16:00:00Z', kind: 'message' })
})
