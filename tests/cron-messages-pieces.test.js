// tests/cron-messages-pieces.test.js — la copie des photos dans le cron
// messages (spec docs/specs/spec-messages-photos.md §4.2).
//
// Elle passe APRES l'import (une photo que l'import vient de noter est copiee
// dans le meme passage), avec une echeance qui laisse sa place a la mesure du
// passage, et une panne de la copie ne casse rien de l'import.

process.env.SUPABASE_URL = process.env.SUPABASE_URL || 'http://localhost:54321'
process.env.SUPABASE_SERVICE_KEY = process.env.SUPABASE_SERVICE_KEY || 'test-key'
process.env.CRON_SECRET = 'secret-de-test'

const test = require('node:test')
const assert = require('node:assert/strict')
const path = require('node:path')
const Module = require('node:module')

function doubler (chemin, exports) {
  const abs = require.resolve(path.join(__dirname, '..', chemin))
  const m = new Module(abs); m.exports = exports; m.loaded = true
  require.cache[abs] = m
}

function preparer ({ copie }) {
  const journal = []
  const client = {
    from () {
      const chain = {
        select () { return chain }, eq () { return chain }, in () { return chain },
        not () { return chain }, is () { return chain }, limit () { return chain },
        insert () { return Promise.resolve({ error: null }) },
        upsert () { return Promise.resolve({ error: null }) },
        delete () { return chain }, lt () { return chain },
        then (ok, ko) { return Promise.resolve({ data: [{ id: 'u1', user_id: 'hote', provider_property_id: 'p1', name: 'La bulle' }], error: null }).then(ok, ko) }
      }
      return chain
    }
  }
  doubler('node_modules/@supabase/supabase-js', { createClient: () => client })
  const vrai = require('../lib/cron-channel-messages-sync')
  doubler('lib/cron-channel-messages-sync.js', {
    ...vrai,
    ordonnerPourImport: async (_s, props) => props,
    importerMessagesDuBien: async () => { journal.push('import') }
  })
  const vraiPieces = require('../lib/messages/pieces')
  doubler('lib/messages/pieces.js', { ...vraiPieces, copierPieces: async (db, opts) => { journal.push({ copie: opts }); return copie() } })
  try { delete require.cache[require.resolve('../api/cron-messages')] } catch {}
  return { journal, handler: require('../api/cron-messages') }
}
const reponse = () => { const r = { code: null, body: null }
  r.status = c => { r.code = c; return r }; r.json = b => { r.body = b; return r }; return r }
const req = () => ({ method: 'GET', headers: { authorization: 'Bearer secret-de-test' } })

test('LE TEST QUI COMPTE : la copie passe APRES l\'import, avec une echeance qui laisse sa place a la mesure', async () => {
  const { journal, handler } = preparer({ copie: () => ({ lues: 2, copiees: 2, echecs: 0, abandonnees: 0 }) })
  const t0 = Date.now()
  const res = reponse()
  await handler(req(), res)
  assert.equal(res.code, 200)
  assert.equal(journal[0], 'import')
  const copie = journal.find(x => x && x.copie)
  assert.ok(copie, 'la copie a tourne')
  assert.ok(journal.indexOf(copie) > journal.indexOf('import'), 'apres l\'import')
  const marge = copie.copie.echeance - t0
  assert.ok(marge > 40000 && marge <= 50500, `echeance a ${marge} ms du debut du passage`)
  assert.deepEqual(res.body.photos, { copiees: 2, a_reessayer: 0, abandonnees: 0 })
})

test('une panne de la copie ne casse rien : 200, et la panne est dans le corps', async () => {
  const { handler } = preparer({ copie: () => { throw new Error('stockage en panne') } })
  const res = reponse()
  await handler(req(), res)
  assert.equal(res.code, 200)
  assert.equal(res.body.photos, null)
  assert.ok(res.body.errors.some(e => e.tache === 'copie_pieces' && /stockage en panne/.test(e.error)))
})

test('le motif d\'une copie qui n\'a pas tourne est dans le bilan (migration absente)', async () => {
  const { handler } = preparer({ copie: () => ({ lues: 0, copiees: 0, echecs: 0, abandonnees: 0, motif: 'migration_absente' }) })
  const res = reponse()
  await handler(req(), res)
  assert.equal(res.body.photos.motif, 'migration_absente')
})
