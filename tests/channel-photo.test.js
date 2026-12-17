// tests/channel-photo.test.js — l'envoi d'une photo au voyageur, cote serveur
// (spec docs/specs/spec-messages-photos.md §5).
//
// ⚠ CE QUE CES TESTS GARDENT, PAR ORDRE DE COUT D'UNE ERREUR :
//  1. RIEN NE PART SANS LA GARDE de l'envoi d'un texte, et rien ne part hors
//     d'une reservation Airbnb, Booking.com ou Expedia d'un logement Channex
//     (le serveur refuse ce que la page masque).
//  2. LA PHOTO PART SANS TEXTE A COTE : Channex ignore la piece d'un message
//     qui porte un texte.
//  3. UN ECHEC DIT S'IL EST SUR : une coupure au depot n'a rien envoye ; une
//     coupure a l'envoi a PEUT-ETRE livre la photo.
//  4. CE QUI EST ECRIT : la photo envoyee, avec l'identifiant du message chez
//     Channex — sans lui, rien n'est ecrit.

process.env.SUPABASE_URL = process.env.SUPABASE_URL || 'http://localhost'
process.env.SUPABASE_SERVICE_KEY = process.env.SUPABASE_SERVICE_KEY || 'test'
process.env.CHANNEL_BASE_URL = 'https://partenaire.exemple/api/v1'
process.env.CHANNEL_API_KEY = 'cle-de-test'
process.env.CHANNEL_BACKOFF_MS = '1'

const test = require('node:test')
const assert = require('node:assert/strict')
const Module = require('node:module')

const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(200, 9), Buffer.from([0xff, 0xd9])])
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(200, 1)])
const B64 = JPEG.toString('base64')

// ─── 1. sendPhoto, au niveau HTTP ──────────────────────────────────────────

const channex = require('../lib/channels/channex')
const fetchOrigine = global.fetch

function reponse (statut, corps) {
  const texte = corps == null ? '' : JSON.stringify(corps)
  return { ok: statut >= 200 && statut < 300, status: statut, headers: { get: () => null }, text: async () => texte }
}
function partenaire (scenario) {
  const appels = []
  global.fetch = async (url, opts) => {
    const corps = opts && opts.body ? JSON.parse(opts.body) : null
    appels.push({ url: String(url), methode: opts.method, corps, cle: opts.headers['user-api-key'] })
    return scenario(String(url), corps, appels.length)
  }
  return appels
}
test.after(() => { global.fetch = fetchOrigine })

const DEPOT_OK = { data: { id: 'att-1', type: 'attachment' } }
const MESSAGE_OK = {
  data: { type: 'message', id: 'msg-1',
    attributes: { message: null, sender: 'property', attachments: [], inserted_at: '2026-12-17T10:00:00.123' },
    relationships: { message_thread: { data: { id: 'fil-1', type: 'message_thread' } } } }
}

test('LE TEST QUI COMPTE : depot puis envoi, et l\'envoi ne porte QUE la piece (aucun texte a cote)', async () => {
  const appels = partenaire((url) => url.endsWith('/attachments') ? reponse(200, DEPOT_OK) : reponse(200, MESSAGE_OK))
  const r = await channex.sendPhoto({}, { bookingId: 'resa-1', photoBase64: B64 })
  assert.equal(appels.length, 2)
  assert.equal(appels[0].url, 'https://partenaire.exemple/api/v1/attachments')
  assert.equal(appels[0].methode, 'POST')
  assert.deepEqual(appels[0].corps, { attachment: { file: B64, file_name: 'photo.jpg', file_type: 'image/jpeg' } })
  assert.equal(appels[1].url, 'https://partenaire.exemple/api/v1/bookings/resa-1/messages')
  assert.deepEqual(appels[1].corps, { message: { attachment_id: 'att-1' } }, 'pas de champ `message` : Channex ignorerait la photo')
  assert.equal(r.success, true)
  assert.equal(r.messageId, 'msg-1')
  assert.equal(r.threadId, 'fil-1')
  assert.equal(r.attachmentId, 'att-1')
  assert.equal(r.sentAt, '2026-12-17T10:00:00.123Z', 'instant rendu en UTC, comme l\'import')
})

test('un depot refuse n\'envoie RIEN, et l\'echec est sur (jamais incertain)', async () => {
  const appels = partenaire(() => reponse(422, { errors: { code: 'validation_error' } }))
  const r = await channex.sendPhoto({}, { bookingId: 'resa-1', photoBase64: B64 })
  assert.equal(appels.length, 1)
  assert.equal(r.success, false)
  assert.equal(r.etape, 'depot')
  assert.equal(r.incertain, false)
})

test('un depot coupe (reseau) n\'est ni rejoue ni incertain : rien n\'est encore un message', async () => {
  const appels = partenaire(() => { const e = new Error('reset'); e.code = 'ECONNRESET'; throw e })
  const r = await channex.sendPhoto({}, { bookingId: 'resa-1', photoBase64: B64 })
  assert.equal(appels.length, 1, 'POST jamais rejoue')
  assert.equal(r.etape, 'depot')
  assert.equal(r.incertain, false)
})

test('LE TEST QUI COMPTE : une coupure a l\'ENVOI est incertaine (la photo a pu partir), et n\'est pas rejouee', async () => {
  const appels = partenaire((url) => {
    if (url.endsWith('/attachments')) return reponse(200, DEPOT_OK)
    const e = new Error('reset'); e.code = 'ECONNRESET'; throw e
  })
  const r = await channex.sendPhoto({}, { bookingId: 'resa-1', photoBase64: B64 })
  assert.equal(appels.length, 2)
  assert.equal(r.success, false)
  assert.equal(r.etape, 'envoi')
  assert.equal(r.incertain, true)
})

test('un refus en corps (200 + errors) a l\'envoi n\'est pas un succes', async () => {
  partenaire((url) => url.endsWith('/attachments') ? reponse(200, DEPOT_OK) : reponse(200, { errors: { code: 'not_supported' } }))
  const r = await channex.sendPhoto({}, { bookingId: 'resa-1', photoBase64: B64 })
  assert.equal(r.success, false)
  assert.equal(r.etape, 'envoi')
  assert.equal(r.incertain, false)
})

test('les deux appels sont BORNES dans le temps, et un delai depasse a l\'envoi est incertain (review 1, M1)', async () => {
  const signaux = []
  partenaire((url, corps) => {
    if (url.endsWith('/attachments')) return reponse(200, DEPOT_OK)
    const e = new Error('delai'); e.name = 'TimeoutError'; throw e
  })
  const f = global.fetch
  global.fetch = async (url, opts) => { signaux.push(!!(opts && opts.signal)); return f(url, opts) }
  const r = await channex.sendPhoto({}, { bookingId: 'resa-1', photoBase64: B64 })
  assert.deepEqual(signaux, [true, true], 'chaque appel porte un delai')
  assert.equal(r.etape, 'envoi')
  assert.equal(r.incertain, true)
})

test('un depot sans identifiant n\'envoie rien', async () => {
  const appels = partenaire(() => reponse(200, { data: { type: 'attachment' } }))
  const r = await channex.sendPhoto({}, { bookingId: 'resa-1', photoBase64: B64 })
  assert.equal(appels.length, 1)
  assert.equal(r.etape, 'depot')
})

test('envoi reussi sans identifiant de message : succes, messageId null (l\'appelant n\'ecrira rien)', async () => {
  partenaire((url) => url.endsWith('/attachments') ? reponse(200, DEPOT_OK) : reponse(200, { data: { type: 'message', attributes: {} } }))
  const r = await channex.sendPhoto({}, { bookingId: 'resa-1', photoBase64: B64 })
  assert.equal(r.success, true)
  assert.equal(r.messageId, null)
  assert.equal(r.threadId, null)
  assert.equal(r.sentAt, null)
})

// ─── 2. L'endpoint, branche photo ──────────────────────────────────────────

const journal = { gardes: [], photos: [], textes: [], ecrits: [] }
let garde = null
let issueEnvoi = null
let issueEcriture = null
const origineLoad = Module._load
Module._load = function (d, parent, ...reste) {
  const depuisEndpoint = parent && /api[\\/]channel-message\.js$/.test(parent.filename || '')
  if (depuisEndpoint && d === '../lib/require-permission') return {
    requirePermission: async (req, res, opts) => {
      journal.gardes.push(opts)
      if (!garde.ok) { res.status(garde.statut || 403).json({ error: 'refus' }); return { ok: false } }
      return garde
    }
  }
  if (depuisEndpoint && d === '../lib/channels') return {
    getProvider: () => ({
      sendPhoto: async (ctx, o) => { journal.photos.push(o); return issueEnvoi },
      sendMessage: async (ctx, o) => { journal.textes.push(o); return { success: true, status: 200 } }
    })
  }
  if (depuisEndpoint && d === '../lib/record-message') return {
    recordMessage: async (o) => { journal.ecrits.push(o); return issueEcriture }
  }
  return origineLoad.apply(this, [d, parent, ...reste])
}
const handler = require('../api/channel-message')
test.after(() => { Module._load = origineLoad })

const BIEN = { id: 'b0a1c2d3-0000-4000-8000-000000000001', provider: 'channex', provider_property_id: 'prop-chx-1',
  migration_target_property_id: null, name: 'La bulle' }
const RESA = { user_id: 'compte-1', booking_id: 'resa-1', property_id: 'prop-chx-1',
  snapshot: { source: 'Airbnb', guestEmail: 'voyageur@exemple.test' } }
const gardeOk = (over = {}) => ({ ok: true, userId: 'compte-1', accountUserId: 'compte-1', bien: BIEN, booking: RESA, ...over })

function remise () {
  journal.gardes = []; journal.photos = []; journal.textes = []; journal.ecrits = []
  garde = gardeOk()
  issueEnvoi = { success: true, status: 200, attachmentId: 'att-1', messageId: 'msg-1', threadId: 'fil-1', sentAt: '2026-12-17T10:00:00.000Z' }
  issueEcriture = { ok: true, skipped: false, piece: 'copiee' }
}
async function poster (body) {
  const res = { statut: null, corps: null }
  res.status = (s) => { res.statut = s; return res }
  res.json = (c) => { res.corps = c; return res }
  res.setHeader = () => {}
  await handler({ method: 'POST', body, headers: {} }, res)
  return res
}
const corpsPhoto = (over = {}) => ({ bookingId: 'resa-1', propertyId: BIEN.id, photo: B64, ...over })

test('LE TEST QUI COMPTE : la photo passe la MEME garde que le texte, puis part, puis s\'ecrit avec sa photo', async () => {
  remise()
  const res = await poster(corpsPhoto())
  assert.equal(res.statut, 200)
  assert.equal(res.corps.success, true)
  assert.equal(res.corps.piece, 'copiee')
  assert.deepEqual(journal.gardes[0], { domaine: 'messages', niveau: 'write', booking: 'resa-1', bookingRequis: true, bien: BIEN.id })
  assert.equal(journal.photos.length, 1)
  assert.equal(journal.photos[0].bookingId, 'resa-1')
  assert.equal(journal.photos[0].photoBase64, B64)
  assert.equal(journal.textes.length, 0)
  const e = journal.ecrits[0]
  assert.equal(e.userId, 'compte-1', 'le compte proprietaire, pas l\'appelant')
  assert.equal(e.propertyId, 'prop-chx-1', 'la reference de la RESERVATION')
  assert.equal(e.direction, 'outbound')
  assert.equal(e.sender, 'host')
  assert.equal(e.body, '')
  assert.equal(e.providerMsgId, 'msg-1')
  assert.equal(e.threadId, 'fil-1')
  assert.equal(e.origine, 'hote')
  assert.equal(e.pieceEnvoyee.attachmentId, 'att-1')
  assert.ok(Buffer.isBuffer(e.pieceEnvoyee.octets) && e.pieceEnvoyee.octets.equals(JPEG), 'les octets envoyes sont ceux que l\'on garde')
})

test('LE TEST QUI COMPTE : la garde refuse, RIEN ne part', async () => {
  remise()
  garde = { ok: false, statut: 403 }
  const res = await poster(corpsPhoto())
  assert.equal(res.statut, 403)
  assert.equal(journal.photos.length, 0)
  assert.equal(journal.ecrits.length, 0)
})

test('LE TEST QUI COMPTE : le serveur refuse ce que la page masque — hors Airbnb/Booking/Expedia d\'un logement Channex, 422 et rien ne part', async () => {
  const cas = [
    ['reservation directe (Offline)', gardeOk({ booking: { ...RESA, snapshot: { source: 'Offline', guestEmail: 'v@exemple.test' } } })],
    ['source inconnue', gardeOk({ booking: { ...RESA, snapshot: { source: 'direct' } } })],
    ['Vrbo', gardeOk({ booking: { ...RESA, snapshot: { source: 'Vrbo' } } })],
    ['logement Beds24', gardeOk({ bien: { ...BIEN, provider: 'beds24' } })],
    ['sans bien designe', gardeOk({ bien: null })],
    ['un autre logement que celui de la reservation', gardeOk({ bien: { ...BIEN, provider_property_id: 'autre-prop' } })]
  ]
  for (const [nom, g] of cas) {
    remise()
    garde = g
    const res = await poster(corpsPhoto())
    assert.equal(res.statut, 422, nom)
    assert.equal(res.corps.motif, 'photo_indisponible', nom)
    assert.equal(journal.photos.length, 0, nom)
  }
  // Booking.com et Expedia passent ; un bien migre passe par sa reference cible.
  for (const source of ['BookingCom', 'Expedia']) {
    remise()
    garde = gardeOk({ booking: { ...RESA, snapshot: { source } } })
    assert.equal((await poster(corpsPhoto())).statut, 200, source)
  }
  remise()
  garde = gardeOk({ bien: { ...BIEN, provider_property_id: 'ancienne', migration_target_property_id: 'prop-chx-1' } })
  assert.equal((await poster(corpsPhoto())).statut, 200, 'bien migre')
})

test('une photo et un texte dans la meme requete : refuse avant la garde, rien ne part', async () => {
  remise()
  const res = await poster(corpsPhoto({ message: 'Bonjour' }))
  assert.equal(res.statut, 400)
  assert.equal(journal.gardes.length, 0)
  assert.equal(journal.photos.length, 0)
  assert.equal(journal.textes.length, 0)
})

test('le type est lu dans les OCTETS : un PNG, un texte deguise ou un base64 invalide sont refuses, rien ne part', async () => {
  const cas = [
    [PNG.toString('base64'), 415],
    [Buffer.from('<html>bonjour</html> pas une image').toString('base64'), 415],
    ['pas du base64 !', 400],
    ['', 400],
    [12345, 400]
  ]
  for (const [photo, statut] of cas) {
    remise()
    const res = await poster(corpsPhoto({ photo }))
    assert.equal(res.statut, statut, String(photo).slice(0, 20))
    assert.equal(journal.photos.length, 0)
  }
  // L'en-tete d'un JPEG ne suffit pas : sans sa fin (FF D9), ce n'est pas une photo (review 1, M4).
  remise()
  const tete = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.from('<script>alert(1)</script> et la suite')])
  assert.equal((await poster(corpsPhoto({ photo: tete.toString('base64') }))).statut, 415)
  assert.equal(journal.photos.length, 0)
})

test('Booking.com : au-dela de 1 Mo, refus clair au lieu d\'une perte chez eux ; Airbnb accepte jusqu\'a 3 Mo', async () => {
  const lourde = Buffer.concat([JPEG.subarray(0, 4), Buffer.alloc(1024 * 1024 + 10), Buffer.from([0xff, 0xd9])]).toString('base64')
  remise()
  garde = gardeOk({ booking: { ...RESA, snapshot: { source: 'BookingCom' } } })
  const res = await poster(corpsPhoto({ photo: lourde }))
  assert.equal(res.statut, 413)
  assert.equal(journal.photos.length, 0)
  remise()
  assert.equal((await poster(corpsPhoto({ photo: lourde }))).statut, 200, 'Airbnb')
})

test('une photo trop lourde est refusee (avant ou apres decodage), rien ne part', async () => {
  remise()
  const trop = Buffer.concat([JPEG.subarray(0, 4), Buffer.alloc(3 * 1024 * 1024), Buffer.from([0xff, 0xd9])]).toString('base64')
  const res = await poster(corpsPhoto({ photo: trop }))
  assert.ok([400, 413].includes(res.statut))
  assert.equal(journal.photos.length, 0)
  // Juste sous la limite : elle part.
  remise()
  const juste = Buffer.concat([JPEG.subarray(0, 4), Buffer.alloc(3 * 1024 * 1024 - 9), Buffer.from([0xff, 0xd9])]).toString('base64')
  assert.equal((await poster(corpsPhoto({ photo: juste }))).statut, 200)
})

test('un echec chez Channex : 502, dit l\'etape et l\'incertitude, et rien n\'est ecrit', async () => {
  remise()
  issueEnvoi = { success: false, etape: 'envoi', status: 0, incertain: true }
  const res = await poster(corpsPhoto())
  assert.equal(res.statut, 502)
  assert.equal(res.corps.etape, 'envoi')
  assert.equal(res.corps.incertain, true)
  assert.equal(journal.ecrits.length, 0)
})

test('partie sans identifiant de message : succes pour l\'hote, rien n\'est ecrit (l\'import l\'apportera)', async () => {
  remise()
  issueEnvoi = { ...issueEnvoi, messageId: null }
  const res = await poster(corpsPhoto())
  assert.equal(res.statut, 200)
  assert.equal(res.corps.enregistree, false)
  assert.equal(journal.ecrits.length, 0)
})

test('l\'origine vient de la liste fermee de la page : `ia_auto` n\'est jamais pose par une photo', async () => {
  remise()
  await poster(corpsPhoto({ origine: 'ia_auto' }))
  assert.equal(journal.ecrits[0].origine, 'hote')
})

test('le texte seul passe toujours par son chemin, inchange', async () => {
  remise()
  const res = await poster({ bookingId: 'resa-1', propertyId: BIEN.id, message: 'Bonjour' })
  assert.equal(res.statut, 200)
  assert.equal(journal.textes.length, 1)
  assert.equal(journal.photos.length, 0)
  remise()
  assert.equal((await poster({ bookingId: 'resa-1', propertyId: BIEN.id })).statut, 400, 'ni texte ni photo')
})
