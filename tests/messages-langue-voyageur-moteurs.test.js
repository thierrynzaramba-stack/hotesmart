// tests/messages-langue-voyageur-moteurs.test.js — les DEUX moteurs de messages
// programmes, traverses pour de vrai, avec une voyageuse hispanophone
// (chantier traduction, etape 2 ; review 1, constat 4). Les regex sur le
// source ne suffisaient pas : un import retire leverait une ReferenceError hors
// de tout `try`, et l'arret du bloc du bien sauterait aussi les codes d'acces.
//
// Le cas reel du 9 decembre 2026 est une CONFIRMATION de reservation, donc
// `triggerTemplates` ; les messages par date passent par `checkAndSendTemplate`.
// Doubles : la base et l'IA (`cron-shared`), le partenaire de messagerie
// (`channels/channex`), la porte et le verrou d'envoi (`envoi-ota`), le journal
// du cœur, les alertes. La langue vient du payload brut, comme en production.
process.env.SUPABASE_URL = process.env.SUPABASE_URL || 'http://localhost:54321'
process.env.SUPABASE_SERVICE_KEY = process.env.SUPABASE_SERVICE_KEY || 'test-key'
process.env.SUPABASE_ANON_KEY = process.env.SUPABASE_ANON_KEY || 'test-key'
process.env.CLAUDE_API_KEY = process.env.CLAUDE_API_KEY || 'cle-test'

const test = require('node:test')
const assert = require('node:assert')
const path = require('node:path')
const Module = require('node:module')

const VRAI_ENVOI_OTA = require('../lib/envoi-ota')

function doubler (relatif, exports) {
  const abs = require.resolve(path.join(__dirname, '..', relatif))
  const m = new Module(abs)
  m.exports = exports
  m.loaded = true
  require.cache[abs] = m
}

const ES = { attributes: { customer: { language: 'es' } } }
const rep = (text, stop = 'end_turn') => ({ content: [{ type: 'text', text }], stop_reason: stop })

function charger ({ mode = 'test', raw = ES, ia = null, modeles = [] } = {}) {
  const vus = { taches: [], envois: [], ia: [], lectures: 0, journaux: [] }
  const table = (nom) => {
    const q = {
      select (c) { if (nom === 'bookings_snapshot' && c === 'raw') vus.lectures++; return q },
      eq () { return q }, neq () { return q }, in () { return q }, is () { return q },
      not () { return q }, lte () { return q }, gte () { return q }, order () { return q },
      update () { return q }, delete () { return q },
      insert (row) {
        if (nom === 'agent_tasks') vus.taches.push(row)
        if (nom === 'message_sent_log') vus.journaux.push(row)
        return Promise.resolve({ data: null, error: null })
      },
      upsert () { return Promise.resolve({ data: null, error: null }) },
      maybeSingle: async () => ({ data: null, error: null }),
      single: async () => ({ data: null, error: null }),
      limit () {
        if (nom === 'bookings_snapshot') return Promise.resolve({ data: raw ? [{ raw }] : [], error: null })
        return Promise.resolve({ data: [], error: null })
      },
      then (res, rej) {
        const data = nom === 'message_templates' ? modeles : []
        return Promise.resolve({ data, error: null }).then(res, rej)
      }
    }
    return q
  }
  doubler('lib/cron-shared.js', {
    supabase: { from: table, rpc: async () => ({ data: null, error: null }) },
    anthropic: { messages: { create: async (args) => {
      vus.ia.push(args)
      if (ia instanceof Error) throw ia
      return ia
    } } },
    getPropertyMode: async () => mode,
    lireReglagesDuBien: async () => ({ mode, delais: null }),
    isAutomationPaused: async () => false,
    formatDate: d => String(d || '')
  })
  doubler('lib/channels/channex.js', { sendMessage: async (_c, { bookingId, message }) => { vus.envois.push({ bookingId, message }); return { success: true, status: 200 } } })
  doubler('lib/envoi-ota.js', {
    ...VRAI_ENVOI_OTA,
    porteOta: async () => ({ ok: true }),
    tenirEnvoi: async () => ({ ok: true, key: 'k', token: 't' }),
    relacherEnvoi: async () => {}
  })
  doubler('lib/record-message.js', { recordMessage: async () => ({ ok: true }) })
  doubler('lib/founder-notify.js', { reportIncident: async () => ({ recorded: true }) })
  delete require.cache[require.resolve('../lib/messages/langue-voyageur')]
  delete require.cache[require.resolve('../lib/cron-messages')]
  return { mod: require('../lib/cron-messages'), vus }
}

const jour = (d) => new Date(Date.now() + d * 86400000).toISOString().slice(0, 10)
const BIEN = { id: '169567', name: 'Cœur de vie 23', provider: 'channex' }
const resa = () => ({ id: 'B-ES', arrival: jour(0), departure: jour(4), status: 'confirmed', provider: 'channex',
  source: 'BookingCom', firstName: 'Maria', lastName: 'B' })
const CONFIRMATION = { id: 'tpl-conf', event_type: 'booking_confirmed', active: true,
  template_text: 'Bonjour {prenom}, merci pour votre réservation à {logement}. Arrivée dès 16:00.' }
const ES_TEXTE = 'Hola Maria, gracias por su reserva en Cœur de vie 23. Llegada desde las 16:00.'

test('LE TEST QUI COMPTE : la confirmation de reservation (triggerTemplates, mode Auto) part EN ESPAGNOL au partenaire', async () => {
  const { mod, vus } = charger({ mode: 'auto', ia: rep(ES_TEXTE), modeles: [CONFIRMATION] })
  const results = { totalAutoMessages: 0, errors: [] }
  await mod.triggerTemplates('u1', null, BIEN, resa(), 'booking_confirmed', results)
  assert.deepStrictEqual(vus.envois, [{ bookingId: 'B-ES', message: ES_TEXTE }], JSON.stringify(results.errors))
  assert.match(vus.ia[0].messages[0].content, /écris-le en espagnol \(code es\)/)
  // Le nom du logement est une valeur fixe : nommee dans la consigne.
  assert.match(vus.ia[0].messages[0].content, /« Cœur de vie 23 »/)
  assert.strictEqual(vus.lectures, 1)
})

test('triggerTemplates : un nom de logement traduit renvoie au FRANCAIS (valeur fixe, review 1 constat 2)', async () => {
  const { mod, vus } = charger({ mode: 'auto', ia: rep('Hola Maria, gracias por su reserva en Corazón de vida 23. Llegada desde las 16:00.'), modeles: [CONFIRMATION] })
  await mod.triggerTemplates('u1', null, BIEN, resa(), 'booking_confirmed', { totalAutoMessages: 0, errors: [] })
  assert.deepStrictEqual(vus.envois.map(e => e.message), ['Bonjour Maria, merci pour votre réservation à Cœur de vie 23. Arrivée dès 16:00.'])
})

test('triggerTemplates : plusieurs modeles sur le meme evenement — la langue n\'est lue qu\'UNE fois', async () => {
  const second = { ...CONFIRMATION, id: 'tpl-conf-2' }
  const { mod, vus } = charger({ mode: 'test', ia: rep(ES_TEXTE), modeles: [CONFIRMATION, second] })
  await mod.triggerTemplates('u1', null, BIEN, resa(), 'booking_confirmed', { totalAutoMessages: 0, errors: [] })
  assert.strictEqual(vus.taches.length, 2)
  assert.strictEqual(vus.lectures, 1)
})

test('LE TEST QUI COMPTE : un message par date (checkAndSendTemplate), mode Test — la proposition est EN ESPAGNOL', async () => {
  const modele = { id: 'tpl-arr', event_type: 'arrival', reference: 'arrival', offset_days: 0, send_time: '00:00', active: true,
    template_text: 'Bonjour {prenom}, bienvenue à {logement} ! Arrivée dès 16:00.' }
  const traduit = '¡Hola Maria, bienvenida a Cœur de vie 23! Llegada desde las 16:00.'
  const { mod, vus } = charger({ mode: 'test', ia: rep(traduit) })
  await mod.checkAndSendTemplate('u1', null, BIEN, resa(), modele, { totalAutoMessages: 0, errors: [] })
  assert.strictEqual(vus.taches.length, 1)
  assert.strictEqual(vus.taches[0].suggested_reply, traduit)
  assert.strictEqual(vus.envois.length, 0, 'en mode Test rien ne part seul')
})

test('checkAndSendTemplate : un message BLOQUE faute d\'information ne lit pas la langue (review 1, constat 7)', async () => {
  const modele = { id: 'tpl-tel', event_type: 'arrival', reference: 'arrival', offset_days: 0, send_time: '00:00', active: true,
    template_text: 'Bonjour {prenom}, appelez-moi au {telephone_hote}.' }
  const { mod, vus } = charger({ mode: 'test', ia: rep('jamais') })
  await mod.checkAndSendTemplate('u1', null, BIEN, resa(), modele, { totalAutoMessages: 0, errors: [] })
  assert.strictEqual(vus.taches.length, 0)
  assert.strictEqual(vus.lectures, 0, 'pas de lecture de la langue pour un message qui ne sera pas prepare')
  assert.strictEqual(vus.ia.length, 0)
})

test('une voyageuse sans langue lisible : le message d\'avant, en francais', async () => {
  const { mod, vus } = charger({ mode: 'auto', raw: null, ia: rep('Bonjour Maria, merci pour votre réservation à Cœur de vie 23. Arrivée dès 16:00.'), modeles: [CONFIRMATION] })
  await mod.triggerTemplates('u1', null, BIEN, resa(), 'booking_confirmed', { totalAutoMessages: 0, errors: [] })
  assert.deepStrictEqual(vus.envois.map(e => e.message), ['Bonjour Maria, merci pour votre réservation à Cœur de vie 23. Arrivée dès 16:00.'])
  assert.ok(!/écris-le en/.test(vus.ia[0].messages[0].content))
})

test('l\'appel a l\'IA porte une limite de duree et aucune relance (review 1, constat 3)', async () => {
  let options = null
  const { mod } = charger({ mode: 'test', modeles: [CONFIRMATION] })
  require('../lib/cron-shared').anthropic.messages.create = async (args, opts) => { options = opts; return rep(ES_TEXTE) }
  await mod.triggerTemplates('u1', null, BIEN, resa(), 'booking_confirmed', { totalAutoMessages: 0, errors: [] })
  assert.deepStrictEqual(options, { timeout: 8000, maxRetries: 0 })
})
