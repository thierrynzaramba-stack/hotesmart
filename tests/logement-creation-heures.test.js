// tests/logement-creation-heures.test.js
//
// Étape 2 des heures du logement (docs/specs/spec-heures-logement.md §8) : les
// deux heures sont EXIGÉES à la création d'un logement, et le refus tombe
// AVANT tout appel au partenaire — un refus ne provisionne rien chez lui.
//
// ⚠ CES TESTS APPELLENT LE VRAI HANDLER. Lire le texte de l'endpoint ne prouve
// pas l'ordre des gestes : seul un appel réel dit si une propriété a été créée
// chez le partenaire avant le 400.
process.env.SUPABASE_URL = process.env.SUPABASE_URL || 'http://localhost:54321'
process.env.SUPABASE_SERVICE_KEY = process.env.SUPABASE_SERVICE_KEY || 'cle-de-test'
process.env.CHANNEL_BASE_URL = process.env.CHANNEL_BASE_URL || 'http://localhost:1/api/v1'
process.env.CHANNEL_API_KEY = process.env.CHANNEL_API_KEY || 'cle-de-test'

const test = require('node:test')
const assert = require('node:assert/strict')
const Module = require('node:module')
const path = require('node:path')

const TITULAIRE = '11111111-1111-1111-1111-111111111111'
const AUTRE_COMPTE = '22222222-2222-2222-2222-222222222222'

const etat = { compte: TITULAIRE }
const trace = { partenaire: [], inserts: [] }

const fabriqueBase = () => ({
  auth: { getUser: async () => ({ data: { user: { id: TITULAIRE } }, error: null }) },
  from (table) {
    let charge = null
    const api = {
      insert (ligne) { charge = ligne; return api },
      select () { return api },
      eq () { return api },
      single: async () => {
        if (table === 'properties' && charge) {
          trace.inserts.push(charge)
          return { data: { id: '33333333-3333-3333-3333-333333333333', ...charge }, error: null }
        }
        throw new Error(`lecture non apprise au double : ${table}`)
      }
    }
    return api
  }
})

const CHEMIN_PERM = path.join(__dirname, '..', 'lib', 'require-permission.js')
const vraiPermission = require(CHEMIN_PERM)

const origine = Module._load
Module._load = function (demande) {
  if (demande === '@supabase/supabase-js') return { createClient: () => fabriqueBase() }
  if (demande === '../lib/require-permission' || demande === './require-permission') {
    return {
      ...vraiPermission,
      // La garde de DROIT passe ; le compte visé, lui, varie : c'est ce qui
      // distingue un titulaire d'un membre délégué.
      requirePermission: async () => ({ ok: true, userId: TITULAIRE, accountUserId: etat.compte })
    }
  }
  // Les dérivés par canal sont éprouvés ailleurs (rate-plans-derives) : ici on
  // mesure ce qui part dans l'INSERT.
  if (demande === '../lib/rate-plans-derives') return { poserDerivesParDefaut: async () => ({ ok: true }) }
  return origine.apply(this, arguments)
}

global.fetch = async (url, opts) => {
  const methode = (opts && opts.method) || 'GET'
  trace.partenaire.push(`${methode} ${new URL(String(url)).pathname}`)
  const corps = JSON.stringify({ data: { id: 'ID-' + trace.partenaire.length } })
  return { ok: true, status: 201, text: async () => corps, json: async () => JSON.parse(corps) }
}

const handler = require('../api/channel-property.js')

function reponse () {
  const r = { statut: null, corps: null, entetes: {} }
  r.status = (s) => { r.statut = s; return r }
  r.json = (c) => { r.corps = c; return r }
  r.setHeader = (k, v) => { r.entetes[k] = v }
  r.end = () => r
  return r
}

async function creer (corps) {
  trace.partenaire.length = 0
  trace.inserts.length = 0
  const res = reponse()
  await handler({ method: 'POST', headers: { authorization: 'Bearer jeton' }, query: {}, body: corps }, res)
  return res
}

const base = { name: 'Studio Centre', capacity: 2, base_price: 80, currency: 'EUR', country: 'FR',
  checkin_time: '16:00', checkout_time: '11:00' }

test('LE TEST QUI COMPTE : sans heure d arrivée, 400 et AUCUN appel au partenaire', async () => {
  etat.compte = TITULAIRE
  for (const absente of [undefined, null, '', '   ']) {
    const corps = { ...base, checkin_time: absente }
    const r = await creer(corps)
    assert.equal(r.statut, 400, `checkin_time=${JSON.stringify(absente)}`)
    assert.equal(r.corps.code, 'heure_obligatoire')
    assert.equal(r.corps.champ, 'checkin_time')
    assert.deepEqual(trace.partenaire, [], 'rien ne doit être provisionné chez le partenaire')
    assert.deepEqual(trace.inserts, [])
  }
})

test('sans heure de départ, même refus, nommant le bon champ', async () => {
  etat.compte = TITULAIRE
  const r = await creer({ ...base, checkout_time: undefined })
  assert.equal(r.statut, 400)
  assert.equal(r.corps.code, 'heure_obligatoire')
  assert.equal(r.corps.champ, 'checkout_time')
  assert.deepEqual(trace.partenaire, [])
})

test('LE TEST QUI COMPTE : une heure illisible est refusée, avant le partenaire', async () => {
  etat.compte = TITULAIRE
  for (const illisible of ['24:00', '16:60', 'midi', '1600', '9']) {
    const r = await creer({ ...base, checkout_time: illisible })
    assert.equal(r.statut, 400, `checkout_time=${illisible}`)
    assert.equal(r.corps.code, 'heure_illisible', `checkout_time=${illisible}`)
    assert.deepEqual(trace.partenaire, [])
  }
})

test('LE TEST QUI COMPTE : les heures partent dans l INSERT, mises en forme par le module de l étape 1', async () => {
  etat.compte = TITULAIRE
  const r = await creer({ ...base, checkin_time: '16h', checkout_time: '10:30:00' })
  assert.equal(r.statut, 201, JSON.stringify(r.corps))
  assert.equal(trace.inserts.length, 1)
  assert.equal(trace.inserts[0].checkin_time, '16:00')
  assert.equal(trace.inserts[0].checkout_time, '10:30')
  assert.ok(trace.partenaire.includes('POST /api/v1/properties'), 'le parcours normal provisionne bien')
})

test('une saisie de l écran (« HH:MM ») passe telle quelle', async () => {
  etat.compte = TITULAIRE
  const r = await creer(base)
  assert.equal(r.statut, 201)
  assert.equal(trace.inserts[0].checkin_time, '16:00')
  assert.equal(trace.inserts[0].checkout_time, '11:00')
})

test('un membre non titulaire reste refusé en 403, AVANT la question des heures', async () => {
  etat.compte = AUTRE_COMPTE
  const r = await creer({ ...base, checkin_time: undefined })
  assert.equal(r.statut, 403, 'le refus de droit passe avant la validation')
  assert.deepEqual(trace.partenaire, [])
  etat.compte = TITULAIRE
})

test('les autres refus de saisie gardent leur rang : un nom manquant parle avant les heures', async () => {
  etat.compte = TITULAIRE
  const r = await creer({ ...base, name: '', checkin_time: undefined })
  assert.equal(r.statut, 400)
  assert.match(r.corps.error, /Nom requis/)
})
