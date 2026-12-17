// tests/messages-langue-voyageur-arrivee.test.js — le message d'arrivee AVEC
// CODE dans la langue du voyageur (chantier traduction, etape 2, spec §5.1).
//
// On traverse le VRAI `processArrivalCodes`, avec des doubles pour tout ce qui
// sortirait du processus (meme harnais que tests/arrival-code-manquant-alerte) :
// la base et l'IA (`cron-shared`), la serrure, l'envoi, le journal du cœur, les
// alertes. La langue vient du payload brut de `bookings_snapshot`, comme en
// production.
process.env.SUPABASE_URL = process.env.SUPABASE_URL || 'http://localhost:54321'
process.env.SUPABASE_SERVICE_KEY = process.env.SUPABASE_SERVICE_KEY || 'test-key'
process.env.SUPABASE_ANON_KEY = process.env.SUPABASE_ANON_KEY || 'test-key'

const test = require('node:test')
const assert = require('node:assert')
const path = require('node:path')
const Module = require('node:module')

const VRAI_ENVOI_OTA = require('../lib/envoi-ota')

const MODELE = {
  id: 'tmpl-1', lock_id: 'lock-1', event_type: 'menage_done', active: true,
  earliest_send_time: '00:00',
  template_text: 'Bonjour {prenom}, votre code est {code_acces}. Arrivée dès 16h.'
}
const FR = 'Bonjour Ana, votre code est 123456. Arrivée dès 16h.'

function doubler (relatif, exports) {
  const abs = require.resolve(path.join(__dirname, '..', relatif))
  const m = new Module(abs)
  m.exports = exports
  m.loaded = true
  require.cache[abs] = m
}

function charger ({ mode = 'auto', raw = null, ia = null, modele = MODELE, connaissance = [] } = {}) {
  const vus = { envois: [], taches: [], ia: [], lectures: [] }
  const table = (nom) => {
    const q = {
      select (c) { if (nom === 'bookings_snapshot') vus.lectures.push(c); return q },
      eq () { return q }, neq () { return q }, in () { return q },
      is () { return q }, not () { return q }, lte () { return q }, gte () { return q },
      order () { return q }, range () { return q },
      update () { return q },
      insert (row) { if (nom === 'agent_tasks') vus.taches.push(row); return Promise.resolve({ data: null, error: null }) },
      upsert () { return Promise.resolve({ data: null, error: null }) },
      single: async () => ({ data: nom === 'locks' ? { seam_device_id: 'dev-1' } : null }),
      maybeSingle: async () => ({ data: null, error: null }),
      limit () {
        if (nom === 'access_codes') {
          return Promise.resolve({ data: [{ id: 'ac-1', seam_code_id: 'seam-1', code: '123456', status: 'active', created_at: '2026-01-01T00:00:00Z' }] })
        }
        if (nom === 'bookings_snapshot') return Promise.resolve({ data: raw ? [{ raw }] : [], error: null })
        return Promise.resolve({ data: [], error: null })
      },
      then (res, rej) {
        const data = nom === 'message_templates' ? [modele] : nom === 'knowledge' ? connaissance : []
        return Promise.resolve({ data, error: null }).then(res, rej)
      }
    }
    return q
  }
  doubler('lib/cron-shared.js', {
    supabase: { from: table },
    anthropic: { messages: { create: async (args) => {
      vus.ia.push(args)
      if (ia instanceof Error) throw ia
      return ia
    } } },
    getPropertyMode: async () => mode,
    lireReglagesDuBien: async () => ({ mode, delais: null }),
    isAutomationPaused: async () => false
  })
  doubler('lib/providers/seam.js', { getSeamKey: async () => null, generateCode: async () => { throw new Error('aucune creation') } })
  doubler('lib/cron-messages.js', {
    sendGuestMessage: async (cle, bien, booking, message) => { vus.envois.push(message); return { ok: true } },
    noterEnvoi: async () => {}
  })
  doubler('lib/record-message.js', { recordMessage: async () => ({ ok: true }) })
  doubler('lib/founder-notify.js', { reportIncident: async () => ({ recorded: true }) })
  doubler('lib/alert-notify.js', { alertMissingAccessCode: async () => {} })
  doubler('lib/envoi-ota.js', { ...VRAI_ENVOI_OTA, reessaierApresLimite: async () => ({ reessayer: false, refus: null, motif: 'compte_illisible' }) })
  delete require.cache[require.resolve('../lib/cles-migrees')]
  delete require.cache[require.resolve('../lib/messages/langue-voyageur')]
  delete require.cache[require.resolve('../lib/cron-arrival-code')]
  return { mod: require('../lib/cron-arrival-code'), vus }
}

const jour = (d) => new Date(Date.now() + d * 86400000).toLocaleDateString('fr-CA', { timeZone: 'Europe/Paris' })
const arrivante = () => ({ id: 'ARRIVANTE', arrival: jour(0), departure: jour(2), status: 'confirmed', provider: 'channex', firstName: 'Ana', lastName: 'Lopez' })
const BIEN = { id: '0db6b39b', name: 'La bulle', provider: 'channex', address: '4 rue du bourg vieux', zip_code: '65200', city: 'Bagnères-de-Bigorre' }
const ES = { attributes: { customer: { language: 'es' } } }
const rep = (text, stop = 'end_turn') => ({ content: [{ type: 'text', text }], stop_reason: stop })

test('jeu d essai : sans langue connue, le message d avant part, et sans aucun appel a l IA', async () => {
  const { mod, vus } = charger({ ia: rep('jamais') })
  await mod.processArrivalCodes('u1', null, BIEN, [arrivante()], {})
  assert.deepStrictEqual(vus.envois, [FR])
  assert.strictEqual(vus.ia.length, 0)
  assert.deepStrictEqual(vus.lectures.filter(c => c === 'raw'), ['raw'], 'la langue se lit sur le brut, une fois')
})

test('LE TEST QUI COMPTE : une voyageuse espagnole recoit son code EN ESPAGNOL, le code intact', async () => {
  const { mod, vus } = charger({ raw: ES, ia: rep('Hola Ana, su código es 123456. Llegada desde las 16h.') })
  await mod.processArrivalCodes('u1', null, BIEN, [arrivante()], {})
  assert.deepStrictEqual(vus.envois, ['Hola Ana, su código es 123456. Llegada desde las 16h.'])
  assert.strictEqual(vus.ia.length, 1, 'un appel de traduction, un seul')
  assert.match(vus.ia[0].messages[0].content, /espagnol \(code es\)/)
})

test('LE TEST QUI COMPTE : un code altere, une reponse coupee ou une IA en panne — le code part EN FRANCAIS, jamais bloque', async () => {
  for (const ia of [
    rep('Hola Ana, su código es 123465. Llegada desde las 16h.'),
    rep('Hola Ana, su código es 123456. Llegada desde las 16h.', 'max_tokens'),
    Object.assign(new Error('400 Your credit balance is too low'), { status: 400 })
  ]) {
    const { mod, vus } = charger({ raw: ES, ia })
    await mod.processArrivalCodes('u1', null, BIEN, [arrivante()], {})
    assert.deepStrictEqual(vus.envois, [FR], String(ia.message || ia.stop_reason || ia.content[0].text))
  }
})

test('une traduction qui reintroduit une balise {…} renvoie au francais', async () => {
  const { mod, vus } = charger({ raw: ES, ia: rep('Hola {prenom}, su código es 123456. Llegada desde las 16h.') })
  await mod.processArrivalCodes('u1', null, BIEN, [arrivante()], {})
  assert.deepStrictEqual(vus.envois, [FR])
})

test('une voyageuse francaise : rien ne change, aucun appel', async () => {
  const { mod, vus } = charger({ raw: { attributes: { customer: { language: 'fr' } } }, ia: rep('jamais') })
  await mod.processArrivalCodes('u1', null, BIEN, [arrivante()], {})
  assert.deepStrictEqual(vus.envois, [FR])
  assert.strictEqual(vus.ia.length, 0)
})

test('mode Test : la proposition est dans la langue du voyageur (decision de Thierry du 14 decembre 2026)', async () => {
  const { mod, vus } = charger({ mode: 'test', raw: ES, ia: rep('Hola Ana, su código es 123456. Llegada desde las 16h.') })
  await mod.processArrivalCodes('u1', null, BIEN, [arrivante()], {})
  assert.strictEqual(vus.envois.length, 0, 'en mode Test, rien ne part tout seul')
  assert.strictEqual(vus.taches.length, 1)
  assert.strictEqual(vus.taches[0].suggested_reply, 'Hola Ana, su código es 123456. Llegada desde las 16h.')
})

// ─── Review 1 : les valeurs qui partent mot pour mot, et le cout ───────────

const AVEC_WIFI = { ...MODELE, template_text: 'Bonjour {prenom}, code {code_acces}, wifi {wifi_nom} / {wifi_mdp}.' }
const WIFI = [{ key: 'wifi_nom', value: 'Box-23' }, { key: 'wifi_mdp', value: 'soleil-couchant65' }]
const FR_WIFI = 'Bonjour Ana, code 123456, wifi Box-23 / soleil-couchant65.'

test('LE TEST QUI COMPTE (review 1, constat 2) : un mot de passe wifi traduit ne part pas — le FRANCAIS part', async () => {
  const { mod, vus } = charger({ raw: ES, modele: AVEC_WIFI, connaissance: WIFI,
    ia: rep('Hola Ana, código 123456, wifi Box-23 / sol-poniente65.') })
  await mod.processArrivalCodes('u1', null, BIEN, [arrivante()], {})
  assert.deepStrictEqual(vus.envois, [FR_WIFI])
  assert.match(vus.ia[0].messages[0].content, /« 123456 »/)
  assert.match(vus.ia[0].messages[0].content, /« soleil-couchant65 »/)
})

test('le wifi intact : la traduction part', async () => {
  const { mod, vus } = charger({ raw: ES, modele: AVEC_WIFI, connaissance: WIFI,
    ia: rep('Hola Ana, código 123456, wifi Box-23 / soleil-couchant65.') })
  await mod.processArrivalCodes('u1', null, BIEN, [arrivante()], {})
  assert.deepStrictEqual(vus.envois, ['Hola Ana, código 123456, wifi Box-23 / soleil-couchant65.'])
})

test('un second code ajoute par la traduction (« 123456 o 654321 ») : le FRANCAIS part', async () => {
  const { mod, vus } = charger({ raw: ES, ia: rep('Hola Ana, su código es 123456 o 654321. Llegada desde las 16h.') })
  await mod.processArrivalCodes('u1', null, BIEN, [arrivante()], {})
  assert.deepStrictEqual(vus.envois, [FR])
})

test('un message francais qui porte deja une balise inconnue part sans traduction payee (review 1, constat 7)', async () => {
  const { mod, vus } = charger({ raw: ES, modele: { ...MODELE, template_text: 'Bonjour {prenom}, code {code_acces}. {parking}' }, ia: rep('jamais') })
  await mod.processArrivalCodes('u1', null, BIEN, [arrivante()], {})
  assert.strictEqual(vus.ia.length, 0)
  assert.deepStrictEqual(vus.envois, ['Bonjour Ana, code 123456. {parking}'])
})
