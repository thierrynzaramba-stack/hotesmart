// tests/envoi-trop-de-requetes.test.js
// LE REFUS « TROP DE REQUETES » : RECONNU, COMPTE, ET MESURE.
//
// Vecu le 1er decembre 2026, La bulle, 15:00 : Channex rend 429 sur l'envoi du
// code d'acces, et le chemin le traitait comme definitif. Decision de Thierry :
// renvoyer 5 minutes plus tard. Les chemins (code, reponse differee, reponse
// immediate) sont testes avec leurs bancs ; ici, les trois briques communes :
//   · `estLimiteDeDebit` / `raisonLimite` (lib/limite-debit.js), purs ;
//   · `reessaierApresLimite` (lib/envoi-ota.js), EXECUTE avec un faux Supabase ;
//   · le `Retry-After` du partenaire, qui remonte de `channelCall` jusqu'au
//     resultat de `sendGuestMessage` — la mesure qui manquait.
process.env.SUPABASE_URL = process.env.SUPABASE_URL || 'http://localhost:54321'
process.env.SUPABASE_SERVICE_KEY = process.env.SUPABASE_SERVICE_KEY || 'test-key'
process.env.CHANNEL_BASE_URL = 'https://partenaire.test/api/v1'
process.env.CHANNEL_API_KEY = 'cle-de-test'
process.env.CHANNEL_BACKOFF_MS = '0'

const test = require('node:test')
const assert = require('node:assert')
const path = require('node:path')

const racine = path.join(__dirname, '..')

// ─── Le double de Supabase : `lireLignes` enchaine select/eq/ilike/gte/order/limit
let LIGNES = {}
let PANNE = null
let LIMITE_DEMANDEE = null
function requete () {
  const o = {
    _type: null,
    select () { return o },
    eq (col, val) { if (col === 'type') o._type = val; return o },
    ilike () { return o },
    gte () { return o },
    order () { return o },
    limit (n) {
      LIMITE_DEMANDEE = n
      if (PANNE) return Promise.resolve({ data: null, error: { message: PANNE } })
      return Promise.resolve({ data: LIGNES[o._type] || [], error: null })
    },
    // Les autres modules charges ici (record-message, fils) n'ecrivent pas dans
    // ces tests ; une ecriture inattendue repondrait sans erreur.
    insert () { return Promise.resolve({ data: null, error: null }) },
    then (res, rej) { return Promise.resolve({ data: [], error: null }).then(res, rej) }
  }
  return o
}
require.cache[require.resolve('@supabase/supabase-js')] = {
  id: 'faux-supabase', filename: 'faux-supabase', loaded: true,
  exports: { createClient: () => ({ from: () => requete() }) }
}

const INCIDENTS = []
require.cache[require.resolve(path.join(racine, 'lib/founder-notify.js'))] = {
  id: 'faux-notify', filename: 'faux-notify', loaded: true,
  exports: { reportIncident: async (type, opts) => { INCIDENTS.push({ type, ...opts }) } }
}

const { estLimiteDeDebit, raisonLimite, REPRISE_LIMITE_MS, MARGE_PASSAGE_MS, echeanceApresLimite } =
  require(path.join(racine, 'lib/limite-debit.js'))
const ota = require(path.join(racine, 'lib/envoi-ota.js'))
const { reessaierApresLimite, MAX_REFUS_LIMITE, DUREE_MAX_LIMITE_MS, ECART_EPISODE_MS, TYPE_ECHEC_OTA, cleEchec } = ota

test.beforeEach(() => { LIGNES = {}; PANNE = null; INCIDENTS.length = 0 })

const REFUS_429 = { ok: false, canal: 'ota', status: 429, error: 'http_too_many_requests', retryAfter: '30' }
const CTX = { userId: 'u1', propertyId: '0db6b39b', propertyName: 'La bulle',
  bookingId: 'BK1', templateId: 'code:tmpl-1', sendRes: REFUS_429 }
const ligne = (min) => ({ id: `l${min}`, created_at: new Date(Date.now() - min * 60000).toISOString() })

// ─── Reconnaitre ────────────────────────────────────────────────────────────

test('un 429 est une limite de debit', () => {
  assert.equal(estLimiteDeDebit(REFUS_429), true)
  assert.equal(estLimiteDeDebit({ ok: false, status: 429 }), true)
})

test('review 1, constat 2 : le code texte SANS statut 429 n est pas une limite — un 2xx a peut-etre ete traite', () => {
  assert.equal(estLimiteDeDebit({ ok: false, error: 'http_too_many_requests' }), false)
  assert.equal(estLimiteDeDebit({ ok: false, status: 200, error: 'http_too_many_requests' }), false,
    'un 200 portant le code a peut-etre ete pris : le rejouer pourrait doubler')
  assert.equal(estLimiteDeDebit({ ok: false, status: 503, error: 'http_too_many_requests' }), false)
})

test('review 1, constat 2 : nos propres codes d echec ne sont jamais une limite, meme avec un 429', () => {
  for (const error of ['call_error', 'missing_params', 'network_error']) {
    assert.equal(estLimiteDeDebit({ ok: false, status: 429, error }), false, error)
    assert.equal(estLimiteDeDebit({ ok: false, status: 429, reason: error }), false, `reason ${error}`)
  }
})

test('ne sont PAS des limites de debit : un succes, un incertain, un permanent, un autre refus, rien', () => {
  assert.equal(estLimiteDeDebit({ ok: true, status: 429 }), false)
  assert.equal(estLimiteDeDebit({ ...REFUS_429, incertain: true }), false,
    'incertain : le message a peut-etre ete recu, on ne rejoue jamais')
  assert.equal(estLimiteDeDebit({ ...REFUS_429, permanent: true }), false)
  assert.equal(estLimiteDeDebit({ ok: false, status: 422, error: 'not_supported' }), false)
  assert.equal(estLimiteDeDebit({ ok: false, status: 503 }), false)
  assert.equal(estLimiteDeDebit(null), false)
  assert.equal(estLimiteDeDebit(undefined), false)
})

test('la raison porte le statut, et le Retry-After quand le partenaire l a donne', () => {
  assert.equal(raisonLimite(REFUS_429), 'http_too_many_requests (HTTP 429), Retry-After 30 s')
  assert.equal(raisonLimite({ ok: false, status: 429 }), 'http_too_many_requests (HTTP 429)')
  assert.equal(raisonLimite({ ok: false, error: 'http_too_many_requests' }), 'http_too_many_requests')
})

test('le prochain essai est a 5 minutes : un passage de cron', () => {
  assert.equal(REPRISE_LIMITE_MS, 5 * 60 * 1000)
})

test('review 1, constat 4 : l echeance tombe UNE MINUTE avant les 5 minutes, pour etre due au passage suivant', () => {
  assert.equal(MARGE_PASSAGE_MS, 60 * 1000)
  const t0 = Date.parse('2026-12-01T14:00:29Z')
  assert.equal(echeanceApresLimite(t0), '2026-12-01T14:04:29.000Z')
  // Le passage suivant, une seconde d avance comprise, la trouve due.
  assert.ok(Date.parse(echeanceApresLimite(t0)) <= t0 + REPRISE_LIMITE_MS - 1000)
})

test('envoi-ota re-exporte les memes fonctions, pas des copies', () => {
  assert.strictEqual(ota.estLimiteDeDebit, estLimiteDeDebit)
  assert.strictEqual(ota.raisonLimite, raisonLimite)
})

// ─── Compter ────────────────────────────────────────────────────────────────

test('LE TEST QUI COMPTE : premier refus — il est consigne SOUS SA CLE, avec sa raison, et on rejoue', async () => {
  LIGNES[TYPE_ECHEC_OTA] = [ligne(0)] // la ligne qu'on vient de poser
  const r = await reessaierApresLimite(CTX)
  assert.deepEqual(r, { reessayer: true, refus: 1 })
  assert.equal(INCIDENTS.length, 1)
  const i = INCIDENTS[0]
  assert.equal(i.type, TYPE_ECHEC_OTA)
  assert.ok(i.detail.startsWith(cleEchec('BK1', 'code:tmpl-1')), i.detail)
  assert.match(i.detail, /Retry-After 30 s/, 'la mesure entre dans l incident')
  assert.ok(i.threshold > 1000, 'une ligne qui compte, pas une alerte')
  assert.equal(i.propertyId, '0db6b39b')
})

test('LE TEST QUI COMPTE : au budget, on ne rejoue plus — l appelant retombe sur la tache a l hote', async () => {
  LIGNES[TYPE_ECHEC_OTA] = Array.from({ length: MAX_REFUS_LIMITE }, (_, k) => ligne(k * 5))
  const r = await reessaierApresLimite(CTX)
  assert.equal(r.reessayer, false)
  assert.equal(r.motif, 'plafond')
  assert.equal(r.refus, MAX_REFUS_LIMITE)
})

test('juste sous le budget, on rejoue encore', async () => {
  LIGNES[TYPE_ECHEC_OTA] = Array.from({ length: MAX_REFUS_LIMITE - 1 }, (_, k) => ligne(k * 5))
  const r = await reessaierApresLimite(CTX)
  assert.equal(r.reessayer, true)
})

test('LE TEST QUI COMPTE (review 1, constat 1) : le budget est aussi une DUREE — un episode de plus d une heure s arrete, quel que soit le compte', async () => {
  // Cinq refus a 15 minutes d intervalle (passages sautes, ecritures perdues) :
  // le compte reste sous le budget, mais l episode dure une heure.
  const maintenant = Date.now()
  LIGNES[TYPE_ECHEC_OTA] = [0, 15, 30, 45, 60].map(m => ({ id: `l${m}`, created_at: new Date(maintenant - m * 60000).toISOString() }))
  const r = await reessaierApresLimite({ ...CTX, maintenant })
  assert.equal(r.reessayer, false)
  assert.equal(r.motif, 'duree', 'review 2, constat 6 : un motif qui dit la duree, pas le plafond')
  assert.equal(r.refus, 5)
})

test('compte bloque (ecriture perdue) : la ligne la plus recente n est pas la notre — on ne rejoue pas', async () => {
  // Le premier refus est en base, celui de ce passage ne l est pas : la plus
  // recente date de 20 minutes. Avant, le rejeu continuait jusqu a 24 h.
  const maintenant = Date.now()
  LIGNES[TYPE_ECHEC_OTA] = [{ id: 'l1', created_at: new Date(maintenant - 20 * 60000).toISOString() }]
  const r = await reessaierApresLimite({ ...CTX, maintenant })
  assert.equal(r.reessayer, false)
  assert.equal(r.motif, 'refus_non_consigne')
})

test('sous la duree, le compte seul decide (episode de 45 minutes, 4 refus : on rejoue)', async () => {
  const maintenant = Date.now()
  LIGNES[TYPE_ECHEC_OTA] = [0, 15, 30, 45].map(m => ({ id: `l${m}`, created_at: new Date(maintenant - m * 60000).toISOString() }))
  const r = await reessaierApresLimite({ ...CTX, maintenant })
  assert.equal(r.reessayer, true)
  assert.equal(r.refus, 4)
})

test('LE TEST QUI COMPTE (review 2, constat 4) : un episode ANTERIEUR de la meme reponse ne compte pas — ni dans la duree, ni dans le compte', async () => {
  // Refusee la veille au soir (3 fois), reportee par les heures calmes, refusee
  // de nouveau ce matin : on est au premier refus du second episode.
  const maintenant = Date.now()
  LIGNES[TYPE_ECHEC_OTA] = [0, 600, 605, 610].map(m => ({ id: `l${m}`, created_at: new Date(maintenant - m * 60000).toISOString() }))
  const r = await reessaierApresLimite({ ...CTX, maintenant })
  assert.equal(r.reessayer, true)
  assert.equal(r.refus, 1)
})

test('review 2, constat 5 : l ordre rendu par la lecture est indifferent (le code trie lui-meme)', async () => {
  const maintenant = Date.now()
  const lignes = [0, 15, 30, 45, 60].map(m => ({ id: `l${m}`, created_at: new Date(maintenant - m * 60000).toISOString() }))
  LIGNES[TYPE_ECHEC_OTA] = lignes.slice().reverse() // croissant
  const r = await reessaierApresLimite({ ...CTX, maintenant })
  assert.equal(r.motif, 'duree')
  assert.equal(ECART_EPISODE_MS, 15 * 60 * 1000)
})

test('review 1, constat 6 : la lecture du compteur peut atteindre le budget du rejeu', async () => {
  LIGNES[TYPE_ECHEC_OTA] = [ligne(0)]
  await reessaierApresLimite(CTX)
  assert.ok(LIMITE_DEMANDEE > MAX_REFUS_LIMITE, `limite de lecture ${LIMITE_DEMANDEE} pour un budget de ${MAX_REFUS_LIMITE}`)
})

test('le budget tient environ une demi-heure de passages (decision : « 30 minutes »)', () => {
  // Six refus a 5 minutes d'intervalle : le dernier tombe 25 minutes apres le
  // premier, puis la tache part a l'hote.
  assert.equal(MAX_REFUS_LIMITE, 6)
})

test('LE TEST QUI COMPTE : compteur illisible — dans le doute, on ne rejoue PAS', async () => {
  PANNE = 'canceling statement due to statement timeout'
  const r = await reessaierApresLimite(CTX)
  assert.equal(r.reessayer, false, 'un compteur muet rejouerait toute la journee sans prevenir personne')
  assert.equal(r.motif, 'compte_illisible')
})

test('refus non consigne (zero ligne apres l ecriture) : on ne rejoue pas non plus', async () => {
  LIGNES[TYPE_ECHEC_OTA] = []
  const r = await reessaierApresLimite(CTX)
  assert.equal(r.reessayer, false)
  assert.equal(r.motif, 'refus_non_consigne')
})

// ─── Mesurer : le Retry-After remonte du partenaire ─────────────────────────

test('LE TEST QUI COMPTE : un 429 sur l envoi d un message rend le Retry-After du partenaire', async () => {
  const appels = []
  const fetchAvant = global.fetch
  global.fetch = async (url, init) => {
    appels.push({ url, method: init && init.method })
    return {
      ok: false, status: 429,
      headers: { get: (h) => (String(h).toLowerCase() === 'retry-after' ? '42' : null) },
      text: async () => JSON.stringify({ errors: { code: 'http_too_many_requests', title: 'Too Many Requests' } })
    }
  }
  try {
    delete require.cache[require.resolve(path.join(racine, 'lib/channels/channex.js'))]
    const channex = require(path.join(racine, 'lib/channels/channex.js'))
    const r = await channex.sendMessage({}, { bookingId: 'BK1', message: 'Bonjour' })
    assert.equal(appels.length, 1, 'un POST n est jamais rejoue sur place')
    assert.equal(r.success, false)
    assert.equal(r.status, 429)
    assert.equal(r.retryAfter, '42')
    assert.equal(r.incertain, false)
    assert.equal(r.permanent, false)
  } finally { global.fetch = fetchAvant }
})

test('sans 429, aucun champ retryAfter n apparait', async () => {
  const fetchAvant = global.fetch
  global.fetch = async () => ({
    ok: true, status: 200,
    headers: { get: () => '99' },
    text: async () => JSON.stringify({ data: { id: 'm1' } })
  })
  try {
    delete require.cache[require.resolve(path.join(racine, 'lib/channels/channex.js'))]
    const channex = require(path.join(racine, 'lib/channels/channex.js'))
    const r = await channex.sendMessage({}, { bookingId: 'BK1', message: 'Bonjour' })
    assert.equal(r.success, true)
    assert.ok(!('retryAfter' in r))
  } finally { global.fetch = fetchAvant }
})

test('LE TEST QUI COMPTE (review 2, constat 3) : un 429 dont le corps est une page HTML reste une limite, rejouee, avec son Retry-After', async () => {
  const fetchAvant = global.fetch
  global.fetch = async () => ({
    ok: false, status: 429,
    headers: { get: (h) => (String(h).toLowerCase() === 'retry-after' ? '13' : null) },
    text: async () => '<html><body>Too Many Requests</body></html>'
  })
  try {
    for (const m of ['lib/channels/channex.js', 'lib/cron-messages.js']) delete require.cache[require.resolve(path.join(racine, m))]
    const { sendGuestMessage } = require(path.join(racine, 'lib/cron-messages.js'))
    const r = await sendGuestMessage(null, { id: 'p1', provider: 'channex' },
      { id: 'BK1', provider: 'channex', source: 'Airbnb' }, 'Bonjour', { userId: 'u1', eventType: 'test' })
    assert.equal(r.ok, false)
    assert.equal(r.status, 429)
    assert.equal(r.error, 'reponse_non_json', 'le code pose par nous sur un statut LU')
    assert.equal(r.retryAfter, '13')
    assert.equal(estLimiteDeDebit(r), true, 'un refus certain : il doit etre rejoue')
    assert.equal(ota.classerEnvoiOta(r), ota.ISSUE.REFUS, 'et le classement des messages programmes dit pareil')
    assert.equal(raisonLimite(r), 'http_too_many_requests (HTTP 429), Retry-After 13 s')
  } finally { global.fetch = fetchAvant }
})

test('sendGuestMessage transmet le Retry-After au chemin d envoi (OTA Channex)', async () => {
  const fetchAvant = global.fetch
  global.fetch = async () => ({
    ok: false, status: 429,
    headers: { get: (h) => (String(h).toLowerCase() === 'retry-after' ? '7' : null) },
    text: async () => JSON.stringify({ errors: { code: 'http_too_many_requests' } })
  })
  try {
    for (const m of ['lib/channels/channex.js', 'lib/cron-messages.js']) delete require.cache[require.resolve(path.join(racine, m))]
    const { sendGuestMessage } = require(path.join(racine, 'lib/cron-messages.js'))
    const r = await sendGuestMessage(null, { id: 'p1', provider: 'channex' },
      { id: 'BK1', provider: 'channex', source: 'Airbnb' }, 'Bonjour', { userId: 'u1', eventType: 'test' })
    assert.equal(r.ok, false)
    assert.equal(r.status, 429)
    assert.equal(r.retryAfter, '7')
    assert.equal(r.error, 'http_too_many_requests')
    assert.equal(estLimiteDeDebit(r), true, 'le resultat reel est reconnu comme une limite')
  } finally { global.fetch = fetchAvant }
})
