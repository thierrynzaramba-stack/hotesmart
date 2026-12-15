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
  global.fetch = async (url, opts = {}) => {
    appels.push(String(url))
    const rep = repondre(String(url), appels.length, opts)
    if (rep && typeof rep.then === 'function') return rep
    const { status = 200, json, headers = {} } = rep
    return { ok: status >= 200 && status < 300, status, headers: { get: (k) => headers[String(k).toLowerCase()] ?? null }, text: async () => JSON.stringify(json) }
  }
  return Promise.resolve(fn(appels)).finally(() => { global.fetch = avant })
}
// Un partenaire qui ne répond jamais : seule l'échéance (le signal) l'arrête.
// Le minuteur d'`AbortSignal.timeout` ne retient pas la boucle d'événements ;
// en production, la socket ouverte la retient : le double tient donc la sienne,
// plafonnée à 3 s (un test qui échoue ne pend pas).
const pendu = (opts) => new Promise((_, rej) => {
  const socket = setTimeout(() => rej(new Error('jamais coupe')), 3000)
  if (!opts.signal) return
  opts.signal.addEventListener('abort', () => { clearTimeout(socket); rej(opts.signal.reason) })
})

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
    const r = await ch.relireFil(CTX, { filId: 'F1', bookingId: 'B1', ota: 'BookingCom', depuis: '2026-11-23T15:45:33Z' })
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
    assert.equal(hote.ota, 'booking', 'le canal de l appelant, normalise comme l import (review 1, constat 8)')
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

test('LE TEST QUI COMPTE (review 1, constat 1) : un 429 avec Retry-After est un echec IMMEDIAT — un seul appel, aucune attente', async () => {
  const ch = channexFrais()
  await avecFetch(() => ({ status: 429, headers: { 'retry-after': '30' }, json: { errors: { code: 'http_too_many_requests' } } }), async (appels) => {
    const t0 = Date.now()
    const r = await ch.relireFil(CTX, { filId: 'F1', bookingId: 'B1', echeance: Date.now() + 5000 })
    assert.ok(Date.now() - t0 < 1000, 'aucune attente de Retry-After')
    assert.equal(appels.length, 1, 'aucun rejeu')
    assert.equal(r.ok, false)
    assert.equal(r.complet, false)
    assert.equal(r.erreur, 'http_too_many_requests')
    assert.equal(r.status, 429)
  })
})

test('relireFil (review 1, constat 1) : un 503 non plus n est pas rejoue', async () => {
  const ch = channexFrais()
  await avecFetch(() => ({ status: 503, json: { errors: { code: 'service_unavailable' } } }), async (appels) => {
    const t0 = Date.now()
    const r = await ch.relireFil(CTX, { filId: 'F1', bookingId: 'B1', echeance: Date.now() + 5000 })
    assert.ok(Date.now() - t0 < 1000)
    assert.equal(appels.length, 1)
    assert.equal(r.ok, false)
  })
})

test('LE TEST QUI COMPTE (review 1, constat 1) : un partenaire qui ne repond pas est coupe a l echeance', async () => {
  const ch = channexFrais()
  await avecFetch((url, n, opts) => pendu(opts), async (appels) => {
    const t0 = Date.now()
    const r = await ch.relireFil(CTX, { filId: 'F1', bookingId: 'B1', echeance: Date.now() + 150 })
    const duree = Date.now() - t0
    assert.ok(duree < 1500, 'coupe a l echeance, pas apres : ' + duree + ' ms')
    assert.equal(appels.length, 1)
    assert.equal(r.ok, false)
    assert.equal(r.erreur, 'timeout')
  })
})

test('LE TEST QUI COMPTE (review 1, constat 3) : une ecriture REFUSEE au cœur n est pas une relecture — `ok: false`, `ecriture_coeur`', async () => {
  const ch = channexFrais()
  reponseEcriture = (o) => (o.sender === 'host' ? { ok: false, reason: 'insert_failed' } : { ok: true })
  await avecFetch(url => /page\]=1&/.test(url)
    ? { json: { data: [msg('m1', 'guest', '2026-11-23T16:00:00'), msg('m2', 'property', '2026-11-23T16:05:00')] } }
    : { json: { data: [] } }, async () => {
    const r = await ch.relireFil(CTX, { filId: 'F1', bookingId: 'B1' })
    assert.equal(r.ok, false)
    assert.equal(r.complet, false)
    assert.equal(r.erreur, 'ecriture_coeur')
  })
})

test('relireFil : un message deja au cœur (ignore par le writer) ne fait pas echouer la relecture', async () => {
  const ch = channexFrais()
  reponseEcriture = () => ({ ok: true, skipped: true, reason: 'duplicate' })
  await avecFetch(url => /page\]=1&/.test(url)
    ? { json: { data: [msg('m1', 'guest', '2026-11-23T16:00:00')] } }
    : { json: { data: [] } }, async () => {
    const r = await ch.relireFil(CTX, { filId: 'F1', bookingId: 'B1' })
    assert.deepEqual(r, { ok: true, complet: true, lus: 1, ecrits: 0 })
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

test('getPropertyMessages (review 1, constat 7) : rend le fil de chaque message, et se limite a UNE reservation quand on la demande', async () => {
  const filtres = []
  const lignes = [
    { booking_id: 'B1', direction: 'inbound', sender: 'guest', body: 'q', sent_at: '2026-11-23T15:00:00Z', provider_thread_id: 'F1' },
    { booking_id: 'B1', direction: 'outbound', sender: 'host', body: 'r', sent_at: '2026-11-23T15:05:00Z', provider_thread_id: null }
  ]
  const sb = require.resolve('@supabase/supabase-js')
  const avant = require.cache[sb]
  require.cache[sb] = { id: sb, filename: sb, loaded: true, exports: { createClient: () => ({
    from (table) {
      const q = { select (c) { filtres.push(['select', table, c]); return q },
        eq (c, v) { filtres.push(['eq', c, v]); return q }, gte (c, v) { filtres.push(['gte', c]); return q },
        order () { return q }, limit () { return q },
        then (res) { return res({ data: lignes, error: null }) } }
      return q
    }
  }) } }
  try {
    const ch = channexFrais()
    const r = await ch.getPropertyMessages({ userId: 'u1', providerPropertyId: 'P1', bookingId: 'B1' })
    assert.ok(filtres.some(f => f[0] === 'select' && /provider_thread_id/.test(f[2])))
    assert.ok(filtres.some(f => f[0] === 'eq' && f[1] === 'user_id' && f[2] === 'u1'), 'cloisonne par compte')
    assert.ok(filtres.some(f => f[0] === 'eq' && f[1] === 'property_id' && f[2] === 'P1'))
    assert.ok(filtres.some(f => f[0] === 'eq' && f[1] === 'booking_id' && f[2] === 'B1'), 'une seule reservation')
    assert.deepEqual(r.map(m => m.threadId).sort(), [null, 'F1'].sort())
    filtres.length = 0
    await ch.getPropertyMessages({ userId: 'u1', providerPropertyId: 'P1' })
    assert.ok(!filtres.some(f => f[0] === 'eq' && f[1] === 'booking_id'), 'sans reservation demandee, tout le bien')
  } finally {
    if (avant) require.cache[sb] = avant; else delete require.cache[sb]
    delete require.cache[require.resolve('../lib/channels/channex')]
  }
})

test('channelCall (dette 169, review 2, constat 4) : `delaiMaxMs` seul suffit a couper les rejeux — l appel entier tient dans le temps donne', async () => {
  const ch = channexFrais()
  await avecFetch(() => ({ status: 429, headers: { 'retry-after': '30' }, json: { errors: { code: 'http_too_many_requests' } } }), async (appels) => {
    const t0 = Date.now()
    const r = await ch.channelCall('GET', '/message_threads/F1/messages', undefined, 0, { delaiMaxMs: 5000 })
    assert.ok(Date.now() - t0 < 1000)
    assert.equal(appels.length, 1)
    assert.equal(r.ok, false)
  })
})

test('channelCall : SANS options, le comportement d avant — un 429 est rejoue', async () => {
  process.env.CHANNEL_BACKOFF_MS = '0'
  const ch = channexFrais()
  try {
    await avecFetch((url, n) => n === 1
      ? { status: 429, json: { errors: { code: 'http_too_many_requests' } } }
      : { json: { data: [] } }, async (appels) => {
      const r = await ch.channelCall('GET', '/message_threads/F1/messages')
      assert.equal(appels.length, 2, 'rejoue une fois, puis reussit')
      assert.equal(r.ok, true)
    })
  } finally { delete process.env.CHANNEL_BACKOFF_MS }
})
