// tests/record-message-pieces.test.js — les photos d'un message entrent dans
// le coeur avec lui (spec docs/specs/spec-messages-photos.md §4.1).
//
// `recordMessage` note les pieces sur la ligne que CHAQUE issue designe :
// l'insertion, la ligne deja la (dedup par identifiant), l'echo reconcilie.
// Et sur aucune ligne d'un autre compte, ni sur un doublon logique.
// Le faux client APPLIQUE ses filtres (lecon de record-message-echo.test.js :
// un faux client qui rend toujours la meme chose fait passer une requete qui
// oublie `user_id`).

process.env.TZ = 'Europe/Paris'
process.env.SUPABASE_URL = process.env.SUPABASE_URL || 'http://localhost:54321'
process.env.SUPABASE_SERVICE_KEY = process.env.SUPABASE_SERVICE_KEY || 'test-key'

const test = require('node:test')
const assert = require('node:assert/strict')
const cheminNotif = require.resolve('../lib/notifications/evenements-messages')
require.cache[cheminNotif] = { id: cheminNotif, filename: cheminNotif, loaded: true,
  exports: { notifierMessageVoyageur: async () => ({ ok: true }) } }
const { recordMessage } = require('../lib/record-message')

const USER = '85e3a0ef-75bd-4c11-a3b7-e2811067dc36'
const AUTRE = '11111111-2222-3333-4444-555555555555'
const RESA = 'resa-1'
const INSTANT = '2026-12-20T16:57:56.000Z'
const URL1 = 'https://app.channex.io/api/v1/attachments/fil/a/1.jpeg'
const URL2 = 'https://app.channex.io/api/v1/attachments/fil/a/2.jpeg'

function faux (lignes, { insertErreur = null } = {}) {
  const journal = { inserts: [], upserts: [], updates: [] }
  const req = (etat) => {
    const appliquer = () => {
      let l = lignes.filter(x => x._table === etat.table)
      for (const [c, v] of etat.filtres) l = l.filter(x => String(x[c]) === String(v))
      for (const c of etat.nulls) l = l.filter(x => x[c] == null)
      return { data: l, error: null }
    }
    const p = Promise.resolve().then(appliquer)
    p.select = () => req(etat)
    p.eq = (c, v) => req({ ...etat, filtres: [...etat.filtres, [c, v]] })
    p.is = (c) => req({ ...etat, nulls: [...etat.nulls, c] })
    p.gte = () => req(etat)
    p.order = () => req(etat)
    p.limit = () => req(etat)
    p.maybeSingle = () => Promise.resolve().then(() => ({ data: appliquer().data[0] || null, error: null }))
    p.insert = (row) => {
      journal.inserts.push(row)
      if (insertErreur) return Promise.resolve({ error: insertErreur })
      lignes.push({ _table: etat.table, ...row })
      return Promise.resolve({ error: null })
    }
    p.upsert = (rows, opts) => { journal.upserts.push({ table: etat.table, rows, opts }); return Promise.resolve({ error: null }) }
    p.update = (patch) => {
      const e = { ...etat, filtres: [...etat.filtres], nulls: [...etat.nulls] }
      const q = Promise.resolve().then(() => {
        let l = lignes.filter(x => x._table === e.table)
        for (const [c, v] of e.filtres) l = l.filter(x => String(x[c]) === String(v))
        for (const c of e.nulls) l = l.filter(x => x[c] == null)
        journal.updates.push({ patch, touche: l.map(x => x.id) })
        for (const x of l) Object.assign(x, patch)
        return { error: null }
      })
      q.eq = (c, v) => { e.filtres.push([c, v]); return q }
      q.is = (c) => { e.nulls.push(c); return q }
      return q
    }
    return p
  }
  return { from: (t) => req({ table: t, filtres: [], nulls: [] }), journal }
}

const ligne = (over = {}) => ({
  _table: 'messages', id: 'ancienne', user_id: USER, booking_id: RESA, provider: 'channex',
  direction: 'inbound', sender: 'guest', body: '', sent_at: INSTANT, provider_msg_id: null, ...over
})
const entrant = (over = {}) => ({
  userId: USER, provider: 'channex', propertyId: 'bien-1', bookingId: RESA,
  direction: 'inbound', sender: 'guest', body: '', providerMsgId: 'msg-1',
  sentAt: INSTANT, kind: 'message', pieces: [URL1, URL2], ...over
})
const notees = (sb) => sb.journal.upserts.filter(u => u.table === 'messages_pieces')

test('LE TEST QUI COMPTE : un message neuf avec photos — les pieces pointent SA ligne, a copier', async () => {
  const sb = faux([])
  const r = await recordMessage({ supabase: sb, ...entrant() })
  assert.equal(r.skipped, false)
  const ins = sb.journal.inserts[0]
  assert.match(String(ins.id), /^[0-9a-f-]{36}$/, 'l\'identifiant de la ligne est pose avant l\'INSERT')
  const u = notees(sb)
  assert.equal(u.length, 1)
  assert.deepEqual(u[0].rows, [
    { message_id: ins.id, user_id: USER, source_url: URL1, ordre: 0 },
    { message_id: ins.id, user_id: USER, source_url: URL2, ordre: 1 }
  ])
})

test('LE TEST QUI COMPTE : la deduplication ne perd pas les photos — le message deja la (webhook) les recoit a la relecture', async () => {
  // Arrive par le webhook SANS ses pieces, puis relu par l'import.
  const sb = faux([ligne({ id: 'du-webhook', provider_msg_id: 'msg-1' })])
  const r = await recordMessage({ supabase: sb, ...entrant() })
  assert.equal(r.reason, 'duplicate_inbound')
  assert.equal(sb.journal.inserts.length, 0, 'aucun doublon')
  assert.deepEqual(notees(sb)[0].rows.map(x => x.message_id), ['du-webhook', 'du-webhook'])
})

test('relu une seconde fois, un message dont les photos sont deja notees n\'ecrit RIEN (review 1, constat 6)', async () => {
  const sb = faux([ligne({ id: 'deja', provider_msg_id: 'msg-1', pieces: [{ source_url: URL1 }, { source_url: URL2 }] })])
  const r = await recordMessage({ supabase: sb, ...entrant() })
  assert.equal(r.reason, 'duplicate_inbound')
  assert.equal(notees(sb).length, 0, 'aucune ecriture')
  // Une piece de plus chez le partenaire : seule elle est notee.
  const URL3 = 'https://app.channex.io/api/v1/attachments/fil/a/3.jpeg'
  const sb2 = faux([ligne({ id: 'deja', provider_msg_id: 'msg-1', pieces: [{ source_url: URL1 }] })])
  await recordMessage({ supabase: sb2, ...entrant({ pieces: [URL1, URL3] }) })
  assert.deepEqual(notees(sb2)[0].rows.map(x => x.source_url), [URL3])
})

test('LE TEST QUI COMPTE : l\'echo reconcilie (copie webhook sans identifiant, meme instant) recoit les photos', async () => {
  const sb = faux([ligne({ id: 'copie-webhook' })])
  const r = await recordMessage({ supabase: sb, ...entrant() })
  assert.equal(r.reason, 'echo_entrant_reconcilie')
  assert.deepEqual(notees(sb)[0].rows.map(x => x.message_id), ['copie-webhook', 'copie-webhook'])
})

test('LE TEST QUI COMPTE : la ligne d\'un AUTRE compte (meme identifiant provider) ne recoit JAMAIS de photo', async () => {
  const sb = faux([ligne({ id: 'chez-autre', user_id: AUTRE, provider_msg_id: 'msg-1' })])
  const r = await recordMessage({ supabase: sb, ...entrant() })
  assert.equal(r.reason, 'duplicate_inbound')
  assert.equal(notees(sb).length, 0)
})

test('les photos d\'avant la mise en service ne sont pas notees, et la ligne s\'ecrit comme avant (sans identifiant pose)', async () => {
  const sb = faux([])
  await recordMessage({ supabase: sb, ...entrant({ sentAt: '2026-12-10T10:00:00Z' }) })
  assert.equal(notees(sb).length, 0)
  assert.equal('id' in sb.journal.inserts[0], false)
})

test('une adresse hors Channex n\'est pas notee ; un message sans piece s\'ecrit exactement comme avant', async () => {
  let sb = faux([])
  await recordMessage({ supabase: sb, ...entrant({ pieces: ['https://evil.com/a.jpeg'] }) })
  assert.equal(notees(sb).length, 0)
  assert.equal('id' in sb.journal.inserts[0], false)
  sb = faux([])
  await recordMessage({ supabase: sb, ...entrant({ pieces: undefined, body: 'Bonjour' }) })
  assert.equal(notees(sb).length, 0)
  assert.equal('id' in sb.journal.inserts[0], false)
})

test('webhook SANS identifiant (cas 2) : la ligne inseree recoit ses photos ; un doublon logique n\'en recoit pas', async () => {
  const sb = faux([])
  const r = await recordMessage({ supabase: sb, ...entrant({ providerMsgId: null }) })
  assert.equal(r.skipped, false)
  const id = sb.journal.inserts[0].id
  assert.deepEqual(notees(sb)[0].rows.map(x => x.message_id), [id, id])
  // Une SECONDE photo sans texte, du meme voyageur, dans les dix minutes : le
  // doublon logique la confond avec la premiere. Ses pieces ne vont PAS sur la
  // ligne de la premiere — l'import l'apportera avec son identifiant.
  const URL3 = 'https://app.channex.io/api/v1/attachments/fil/a/3.jpeg'
  const r2 = await recordMessage({ supabase: sb, ...entrant({ providerMsgId: null, pieces: [URL3] }) })
  assert.equal(r2.reason, 'duplicate_outbound')
  assert.equal(notees(sb).length, 1, 'aucune piece de plus')
})

test('course (23505) : la ligne gagnante est relue DANS CE COMPTE pour y poser les photos', async () => {
  // ⚠ LA LIGNE DE L'AUTRE COMPTE D'ABORD (review 1, constat 9) : sans le
  // filtre de compte, c'est elle que la relecture rendrait en premier.
  const lignes = [ligne({ id: 'autre-compte', user_id: AUTRE, provider_msg_id: 'msg-9', body: 'x', sent_at: '2026-12-20T18:00:00Z' }),
    ligne({ id: 'gagnante', provider_msg_id: 'msg-9', body: 'x', sent_at: '2026-12-20T18:00:00Z' })]
  // Le SELECT de deduplication ne la voit pas (elle arrive pendant), l'INSERT bute sur l'index.
  const sb = faux(lignes, { insertErreur: { code: '23505', message: 'duplicate key' } })
  const vraiFrom = sb.from
  let premiereLecture = true
  sb.from = (t) => {
    const r = vraiFrom(t)
    if (t === 'messages' && premiereLecture) {
      premiereLecture = false
      const vide = Promise.resolve({ data: [], error: null })
      vide.eq = () => vide; vide.limit = () => vide; vide.select = () => vide
      return { select: () => vide }
    }
    return r
  }
  const r = await recordMessage({ supabase: sb, ...entrant({ providerMsgId: 'msg-9', body: 'x', sentAt: '2026-12-20T19:00:00Z', bookingId: null }) })
  assert.equal(r.reason, 'race_23505')
  assert.deepEqual(notees(sb)[0].rows.map(x => x.message_id), ['gagnante', 'gagnante'])
})

test('versLeCoeur : les pieces Channex suivent le message ; sans piece, la traduction est inchangee', () => {
  const { versLeCoeur } = require('../lib/channels/channex')
  const m = (attachments) => ({ id: 'm1', attributes: { sender: 'guest', message: '', inserted_at: '2026-12-20T10:00:00', attachments } })
  const ctx = { userId: USER, propId: 'p', bookingId: 'b', filId: 'f', ota: 'airbnb' }
  assert.deepEqual(versLeCoeur(m([URL1]), ctx).pieces, [URL1])
  assert.equal('pieces' in versLeCoeur(m([]), ctx), false)
  assert.equal('pieces' in versLeCoeur(m(undefined), ctx), false)
})

test('le webhook passe les pieces de l\'evenement `message` au writer, et ne journalise jamais leur adresse', () => {
  const src = require('node:fs').readFileSync(require.resolve('../api/channel-webhook.js'), 'utf8')
  const corps = src.slice(src.indexOf('async function handleMessage'), src.indexOf('module.exports'))
  assert.match(corps, /pieces:\s+Array\.isArray\(payload\.attachments\) \? payload\.attachments : null/)
  const journaux = corps.match(/console\.(log|warn|error)\([^\n]*\n?/g) || []
  for (const j of journaux) assert.doesNotMatch(j, /payload\.attachments\)|attachments\.join|\bURL1\b/, j)
})
