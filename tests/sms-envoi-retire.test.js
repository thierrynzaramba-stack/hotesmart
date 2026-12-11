// tests/sms-envoi-retire.test.js — l'envoi de SMS à la main est RETIRÉ
// (Réglages V5, étape 3 ; décision Q2 de Thierry, 8 décembre 2026 ;
// spec-reglages-v5.md §15.3).
//
// Ce qui ferme : la porte HTTP d'envoi d'`/api/sms` (POST sans action, ou
// `action: 'send'`), dont le seul écran, `apps/sms/index.html`, est devenu un
// renvoi. Ce qui reste : `sendSms`, exportée, qui porte tous les SMS
// automatiques (alertes, ménages, notifications).

const test = require('node:test')
const assert = require('node:assert/strict')
const Module = require('node:module')
const fs = require('node:fs')
const path = require('node:path')

process.env.SUPABASE_URL = process.env.SUPABASE_URL || 'http://localhost'
process.env.SUPABASE_SERVICE_KEY = process.env.SUPABASE_SERVICE_KEY || 'test'

const etat = { lectures: [], ecritures: [], session: 'hote-A' }
const origine = Module._load
Module._load = function (d, ...reste) {
  if (d === '@supabase/supabase-js') return {
    createClient: () => ({
      auth: { getUser: async () => ({ data: { user: { id: 'hote-A' } } }) },
      from (table) {
        etat.lectures.push(table)
        const b = {
          select: () => b, eq: () => b, order: () => b, limit: () => b,
          maybeSingle: async () => ({ data: { brevo_api_key: 'cle', brevo_enabled: true }, error: null }),
          single: async () => ({ data: { brevo_api_key: 'cle', brevo_enabled: true }, error: null }),
          insert: async (row) => { etat.ecritures.push([table, row]); return { error: null } },
          upsert: async (row) => { etat.ecritures.push([table, row]); return { error: null } },
          update: () => ({ eq: async () => ({ error: null }) })
        }
        return b
      }
    })
  }
  if (d === '../lib/require-permission') return {
    posterEnTetesPrives: () => {},
    verifierSession: async (req, res) => {
      if (!etat.session) { res.status(401).json({ error: 'Non autorisé' }); return null }
      return etat.session
    }
  }
  return origine.apply(this, [d, ...reste])
}

const appelsBrevo = []
const fetchOrigine = global.fetch
global.fetch = async (url, opts) => { appelsBrevo.push(String(url)); return { ok: true, status: 201, json: async () => ({ messageId: 'x' }) } }

const handler = require('../api/sms.js')
test.after(() => { Module._load = origine; global.fetch = fetchOrigine })

function reponse () {
  const r = { code: null, corps: null }
  r.status = c => { r.code = c; return r }
  r.json = o => { r.corps = o; return r }
  r.setHeader = () => {}
  r.end = () => r
  return r
}

test('LE TEST QUI COMPTE : POST /api/sms { to, message } n\'envoie plus rien — 400, aucun appel à Brevo, aucune trace', async () => {
  for (const corps of [
    { to: '+33612345678', message: 'Bonjour', property_id: '209413' },
    { action: 'send', to: '+33612345678', message: 'Bonjour' }
  ]) {
    appelsBrevo.length = 0
    etat.ecritures.length = 0
    const res = reponse()
    await handler({ method: 'POST', headers: { authorization: 'Bearer jeton' }, body: corps, query: {} }, res)
    assert.equal(res.code, 400)
    assert.deepEqual(res.corps, { error: 'Action non reconnue' })
    assert.deepEqual(appelsBrevo, [], 'Brevo n\'est pas appelé')
    assert.deepEqual(etat.ecritures, [], 'rien n\'est écrit dans sms_logs')
  }
})

test('sans session : 401 par la garde partagée, avant toute lecture', async () => {
  etat.session = null
  etat.lectures.length = 0
  try {
    for (const req of [
      { method: 'GET', headers: {}, query: { action: 'config' } },
      { method: 'GET', headers: {}, query: { action: 'logs' } },
      { method: 'POST', headers: {}, body: { action: 'saveConfig', apiKey: 'x' }, query: {} }
    ]) {
      const res = reponse()
      await handler(req, res)
      assert.equal(res.code, 401)
    }
    assert.deepEqual(etat.lectures, [], 'aucune table lue sans session')
  } finally { etat.session = 'hote-A' }
})

test('la configuration Brevo reste joignable : POST toggleConfig répond toujours', async () => {
  const res = reponse()
  await handler({ method: 'POST', headers: { authorization: 'Bearer jeton' }, body: { action: 'toggleConfig', enabled: true }, query: {} }, res)
  assert.equal(res.code, 200)
})

test('`sendSms` reste exportée pour les SMS automatiques', () => {
  assert.equal(typeof handler.sendSms, 'function')
  // Ses appelants serveur l'importent toujours.
  for (const f of ['lib/alert-notify.js', 'lib/cleaning/notifier-prestataire.js', 'lib/notifications/envoi.js']) {
    assert.match(fs.readFileSync(path.join(__dirname, '..', f), 'utf8'), /api\/sms/, f)
  }
})

test('`/apps/sms` n\'est plus qu\'un renvoi vers la carte Brevo de Réglages › Connexions', () => {
  const html = fs.readFileSync(path.join(__dirname, '..', 'apps', 'sms', 'index.html'), 'utf8')
  assert.match(html, /location\.replace\('\/settings\?onglet=connexions#brevo'\)/)
  assert.match(html, /<meta http-equiv="refresh" content="0; url=\/settings\?onglet=connexions#brevo">/)
  // Plus aucun geste : ni module, ni appel, ni formulaire d'envoi.
  const code = html.replace(/<!--[\s\S]*?-->/g, '')
  assert.ok(!/\bimport\b|fetch\(|\/api\/sms|sendSms|<textarea|<form/.test(code))
})
