// tests/messages-photos-envoi-coeur.test.js — la photo ENVOYEE par l'hote entre
// dans le coeur deja copiee (spec docs/specs/spec-messages-photos.md §5).
//
// ⚠ CE QUE CES TESTS GARDENT, PAR ORDRE DE COUT D'UNE ERREUR :
//  1. LA PHOTO N'APPARAIT PAS DEUX FOIS : l'import relit le message avec
//     l'adresse Channex de la meme photo ; il n'ajoute rien a une ligne qui
//     porte deja sa photo envoyee.
//  2. LA PHOTO N'EST JAMAIS POSEE SUR UN AUTRE MESSAGE : pas d'echo reconcilie
//     avec une vieille ligne sans texte, pas de piece sur la ligne d'un autre
//     passage.
//  3. RIEN A MOITIE : un depot refuse n'ecrit pas de ligne, une ligne refusee
//     retire son fichier.
// Le faux client APPLIQUE ses filtres et porte un faux espace de stockage.

process.env.TZ = 'Europe/Paris'
process.env.SUPABASE_URL = process.env.SUPABASE_URL || 'http://localhost:54321'
process.env.SUPABASE_SERVICE_KEY = process.env.SUPABASE_SERVICE_KEY || 'test-key'

const test = require('node:test')
const assert = require('node:assert/strict')
const cheminNotif = require.resolve('../lib/notifications/evenements-messages')
require.cache[cheminNotif] = { id: cheminNotif, filename: cheminNotif, loaded: true,
  exports: { notifierMessageVoyageur: async () => ({ ok: true }) } }
const { recordMessage } = require('../lib/record-message')
const P = require('../lib/messages/pieces')

const USER = '85e3a0ef-75bd-4c11-a3b7-e2811067dc36'
const MSG = '0b6f4c1e-8a2d-4f7e-9c3b-1d2e3f4a5b6c'
const RESA = 'resa-1'
const DEPOT = '3f1c2b4a-5d6e-4f70-8a9b-0c1d2e3f4a5b'
const URL_CHANNEX = 'https://app.channex.io/api/v1/attachments/fil/a/1.jpeg'
// Un vrai debut de JPEG : `typeDeLImage` lit les octets.
const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(60, 7)])
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(60, 1)])

function faux (lignes, { insertErreur = null, depotErreur = null, insertPieceErreur = null } = {}) {
  const journal = { inserts: [], upserts: [], updates: [], depots: [], retraits: [] }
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
      journal.inserts.push({ table: etat.table, row })
      const err = etat.table === 'messages_pieces' ? insertPieceErreur : insertErreur
      if (err) return Promise.resolve({ error: err })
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
  const storage = {
    from: (bucket) => ({
      upload: async (chemin, octets, opts) => {
        journal.depots.push({ bucket, chemin, taille: octets.length, opts })
        return depotErreur ? { error: depotErreur } : { data: { path: chemin }, error: null }
      },
      remove: async (chemins) => { journal.retraits.push({ bucket, chemins }); return { error: null } }
    })
  }
  return { from: (t) => req({ table: t, filtres: [], nulls: [] }), storage, journal }
}

const piecesInserees = (sb) => sb.journal.inserts.filter(i => i.table === 'messages_pieces').map(i => i.row)
const messagesInseres = (sb) => sb.journal.inserts.filter(i => i.table === 'messages').map(i => i.row)
const envoi = (over = {}) => ({
  userId: USER, provider: 'channex', propertyId: 'bien-1', bookingId: RESA,
  direction: 'outbound', sender: 'host', body: '', providerMsgId: 'msg-envoye',
  threadId: 'fil-1', sentAt: '2026-12-17T10:00:00.000Z', kind: 'message', origine: 'hote',
  pieceEnvoyee: { attachmentId: DEPOT, octets: JPEG }, ...over
})
const ligne = (over = {}) => ({
  _table: 'messages', id: 'ancienne', user_id: USER, booking_id: RESA, provider: 'channex',
  direction: 'outbound', sender: 'host', body: '', sent_at: '2026-12-17T10:00:00.000Z', provider_msg_id: null, ...over
})

// ─── noterPieceEnvoyee ────────────────────────────────────────────────────

test('LE TEST QUI COMPTE : la photo envoyee est deposee PUIS notee copiee, sur son message, avec sa marque', async () => {
  const sb = faux([])
  const r = await P.noterPieceEnvoyee(sb, { userId: USER, messageId: MSG, attachmentId: DEPOT, octets: JPEG })
  assert.equal(r.ok, true)
  assert.equal(sb.journal.depots.length, 1)
  const d = sb.journal.depots[0]
  assert.equal(d.bucket, 'messages-photos')
  assert.match(d.chemin, new RegExp(`^${USER}/${MSG}/[0-9a-f-]{36}\\.jpg$`))
  assert.equal(d.opts.contentType, 'image/jpeg')
  assert.equal(d.opts.upsert, false, 'un chemin neuf, jamais une ecriture par-dessus')
  const [ins] = piecesInserees(sb)
  assert.equal(ins.statut, 'copiee')
  assert.equal(ins.chemin, d.chemin)
  assert.equal(ins.message_id, MSG)
  assert.equal(ins.user_id, USER)
  assert.equal(ins.source_url, 'envoi:' + DEPOT)
  assert.equal(ins.octets, JPEG.length)
  assert.equal(ins.type_mime, 'image/jpeg')
  assert.ok(ins.copiee_le)
  // Le chemin du fichier porte l'identifiant de la ligne de piece.
  assert.ok(d.chemin.endsWith('/' + ins.id + '.jpg'))
})

test('la marque d\'envoi n\'est JAMAIS une adresse telechargeable', () => {
  assert.equal(P.adresseAcceptee(P.sourceEnvoi(DEPOT)), null)
  assert.equal(P.estPieceEnvoyee(P.sourceEnvoi(DEPOT)), true)
  assert.equal(P.estPieceEnvoyee(URL_CHANNEX), false)
  assert.equal(P.estPieceEnvoyee(null), false)
})

test('RIEN A MOITIE : un depot refuse n\'ecrit aucune ligne', async () => {
  const sb = faux([], { depotErreur: { message: 'quota' } })
  const r = await P.noterPieceEnvoyee(sb, { userId: USER, messageId: MSG, attachmentId: DEPOT, octets: JPEG })
  assert.deepEqual(r, { ok: false, motif: 'depot' })
  assert.equal(piecesInserees(sb).length, 0)
})

test('RIEN A MOITIE : une ligne refusee retire le fichier depose', async () => {
  const sb = faux([], { insertPieceErreur: { message: 'contrainte', code: '23514' } })
  const r = await P.noterPieceEnvoyee(sb, { userId: USER, messageId: MSG, attachmentId: DEPOT, octets: JPEG })
  assert.equal(r.ok, false)
  assert.equal(sb.journal.retraits.length, 1)
  assert.deepEqual(sb.journal.retraits[0].chemins, [sb.journal.depots[0].chemin])
})

test('rien n\'est depose sans image, ni avec des parametres douteux', async () => {
  const cas = [
    [{ octets: Buffer.from('pas une image du tout, vraiment pas') }, 'pas_une_image'],
    [{ attachmentId: '../../etc' }, 'parametres'],
    [{ attachmentId: '' }, 'parametres'],
    [{ messageId: 'pas-un-uuid' }, 'parametres'],
    [{ userId: null }, 'parametres'],
    [{ octets: 'chaine' }, 'parametres']
  ]
  for (const [over, motif] of cas) {
    const sb = faux([])
    const r = await P.noterPieceEnvoyee(sb, { userId: USER, messageId: MSG, attachmentId: DEPOT, octets: JPEG, ...over })
    assert.equal(r.motif, motif, JSON.stringify(Object.keys(over)))
    assert.equal(sb.journal.depots.length, 0)
  }
  // Un PNG est une image : il garde son type (la page envoie du JPEG, mais la
  // piece dit ce que sont les octets).
  const sb = faux([])
  await P.noterPieceEnvoyee(sb, { userId: USER, messageId: MSG, attachmentId: DEPOT, octets: PNG })
  assert.match(sb.journal.depots[0].chemin, /\.png$/)
})

// ─── recordMessage ────────────────────────────────────────────────────────

test('LE TEST QUI COMPTE : l\'envoi d\'une photo ecrit le message ET sa photo copiee, sur la meme ligne', async () => {
  const sb = faux([])
  const r = await recordMessage({ supabase: sb, ...envoi() })
  assert.equal(r.ok, true)
  assert.equal(r.skipped, false)
  assert.equal(r.piece, 'copiee')
  const [m] = messagesInseres(sb)
  assert.equal(m.provider_msg_id, 'msg-envoye')
  assert.equal(m.direction, 'outbound')
  assert.equal(m.body, '')
  assert.equal(m.provider_thread_id, 'fil-1')
  const [pc] = piecesInserees(sb)
  assert.equal(pc.message_id, m.id)
  assert.equal(pc.statut, 'copiee')
  assert.equal(sb.journal.upserts.length, 0, 'aucune piece « a copier »')
})

test('LE TEST QUI COMPTE : sans identifiant du message chez Channex, RIEN n\'est ecrit — deux photos sans texte se confondraient', async () => {
  const sb = faux([])
  const r = await recordMessage({ supabase: sb, ...envoi({ providerMsgId: null }) })
  assert.deepEqual(r, { ok: false, error: 'piece_sans_identifiant' })
  assert.equal(sb.journal.inserts.length, 0)
  assert.equal(sb.journal.depots.length, 0)
})

test('LE TEST QUI COMPTE : l\'import qui relit le message n\'ajoute PAS la photo une seconde fois', async () => {
  // La ligne ecrite a l'envoi, avec sa photo envoyee ; l'import la relit avec
  // l'adresse Channex de la meme photo.
  const sb = faux([ligne({ id: 'envoyee', provider_msg_id: 'msg-envoye', pieces: [{ source_url: 'envoi:' + DEPOT }] })])
  const r = await recordMessage({ supabase: sb, userId: USER, provider: 'channex', propertyId: 'bien-1',
    bookingId: RESA, direction: 'outbound', sender: 'host', body: '', providerMsgId: 'msg-envoye',
    sentAt: '2026-12-17T10:00:00.000Z', pieces: [URL_CHANNEX] })
  assert.equal(r.reason, 'duplicate_inbound')
  assert.equal(sb.journal.upserts.length, 0, 'la photo de l\'import n\'est pas notee')
  assert.equal(sb.journal.inserts.length, 0)
})

test('une photo envoyee ne se pose pas sur une ligne qui a deja sa photo (l\'import est passe entre l\'envoi et l\'ecriture)', async () => {
  const sb = faux([ligne({ id: 'par-import', provider_msg_id: 'msg-envoye', pieces: [{ source_url: URL_CHANNEX }] })])
  const r = await recordMessage({ supabase: sb, ...envoi() })
  assert.equal(r.reason, 'duplicate_inbound')
  assert.equal(r.piece, undefined)
  assert.equal(sb.journal.depots.length, 0)
  assert.equal(piecesInserees(sb).length, 0)
})

test('la ligne deja la SANS photo (import sans piece) recoit la photo envoyee', async () => {
  const sb = faux([ligne({ id: MSG, provider_msg_id: 'msg-envoye', pieces: [] })])
  const r = await recordMessage({ supabase: sb, ...envoi() })
  assert.equal(r.piece, 'copiee')
  assert.equal(piecesInserees(sb)[0].message_id, MSG)
})

test('LE TEST QUI COMPTE : une photo qu\'on vient d\'envoyer n\'est l\'echo de rien — une vieille ligne sans texte du meme fil n\'est pas touchee', async () => {
  const sb = faux([ligne({ id: 'vieille-sans-texte' })])
  const r = await recordMessage({ supabase: sb, ...envoi() })
  assert.equal(r.skipped, false)
  assert.equal(sb.journal.updates.length, 0, 'aucune reconciliation')
  const [m] = messagesInseres(sb)
  assert.equal(piecesInserees(sb)[0].message_id, m.id)
  assert.notEqual(m.id, 'vieille-sans-texte')
})

test('la ligne d\'un AUTRE compte ne recoit jamais la photo', async () => {
  const sb = faux([ligne({ id: 'autre', user_id: '11111111-2222-3333-4444-555555555555', provider_msg_id: 'msg-envoye', pieces: [] })])
  const r = await recordMessage({ supabase: sb, ...envoi() })
  assert.equal(r.reason, 'duplicate_inbound')
  assert.equal(sb.journal.depots.length, 0)
})

// La course (23505) : la ligne existe au moment de l'INSERT, pas au moment de
// la recherche. Le faux la fait apparaitre a l'insertion.
function course (gagnante) {
  const lignes = []
  const sb = faux(lignes, { insertErreur: { code: '23505', message: 'unique' } })
  const de = sb.from
  sb.from = (t) => {
    const q = de(t)
    if (t === 'messages') {
      const ins = q.insert
      q.insert = (row) => { lignes.push({ _table: 'messages', ...gagnante }); return ins(row) }
    }
    return q
  }
  return sb
}

test('LE TEST QUI COMPTE : course perdue par l\'ENVOI contre un import qui a lu la photo : pas de seconde photo', async () => {
  const sb = course(ligne({ id: MSG, provider_msg_id: 'msg-envoye', pieces: [{ source_url: URL_CHANNEX }] }))
  const r = await recordMessage({ supabase: sb, ...envoi() })
  assert.equal(r.reason, 'race_23505')
  assert.equal(sb.journal.depots.length, 0)
  assert.equal(piecesInserees(sb).length, 0)
})

test('LE TEST QUI COMPTE : course perdue par l\'ENVOI contre un import qui a lu le message SANS photo : la photo envoyee s\'y pose (review 1, D1)', async () => {
  const sb = course(ligne({ id: MSG, provider_msg_id: 'msg-envoye', pieces: [] }))
  const r = await recordMessage({ supabase: sb, ...envoi() })
  assert.equal(r.reason, 'race_23505')
  assert.equal(r.piece, 'copiee')
  assert.equal(piecesInserees(sb)[0].message_id, MSG)
})

test('LE TEST QUI COMPTE : course perdue par l\'IMPORT contre la ligne de l\'envoi : l\'adresse Channex n\'y est pas ajoutee (review 1, D1)', async () => {
  const sb = course(ligne({ id: MSG, provider_msg_id: 'msg-envoye', pieces: [{ source_url: 'envoi:' + DEPOT }] }))
  const r = await recordMessage({ supabase: sb, userId: USER, provider: 'channex', propertyId: 'bien-1',
    bookingId: RESA, direction: 'outbound', sender: 'host', body: '', providerMsgId: 'msg-envoye',
    sentAt: '2026-12-17T10:00:00.000Z', pieces: [URL_CHANNEX] })
  assert.equal(r.reason, 'race_23505')
  assert.equal(sb.journal.upserts.length, 0)
})

test('course perdue, ligne gagnante d\'un AUTRE compte : introuvable dans ce compte, rien n\'est pose', async () => {
  const sb = course(ligne({ id: MSG, user_id: '11111111-2222-3333-4444-555555555555', provider_msg_id: 'msg-envoye', pieces: [] }))
  const r = await recordMessage({ supabase: sb, ...envoi() })
  assert.equal(r.reason, 'race_23505')
  assert.equal(sb.journal.depots.length, 0)
})

test('une piece de photo refusee ne fait pas echouer l\'ecriture du message (le message est parti)', async () => {
  const sb = faux([], { depotErreur: { message: 'panne' } })
  const r = await recordMessage({ supabase: sb, ...envoi() })
  assert.equal(r.ok, true)
  assert.equal(r.piece, 'depot')
  assert.equal(messagesInseres(sb).length, 1)
})
