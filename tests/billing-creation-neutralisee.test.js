// tests/billing-creation-neutralisee.test.js
//
// Lot « neutraliser le prix par logement » (decision de Thierry du 27 decembre
// 2026, spec : docs/specs/spec-neutraliser-prix-par-logement.md).
//
// `lib/billing.js` n'OUVRE plus aucun abonnement Stripe : ni client, ni
// abonnement, ni essai, ni meme une lecture de prix. Il continue d'ALIGNER un
// abonnement deja ouvert (quantite, arret en fin de periode) — sinon un bien
// archive resterait facture.
//
// ⚠ LE COMPTE QUI COMPTE EST CELUI SANS LIGNE `accounts`. C'est l'etat de tout
// compte qui s'inscrit (`handle_new_user` n'en cree pas) : il n'est pas en
// beta, donc l'ancienne garde ne le protegeait pas.
//
// Le harnais est celui de tests/billing-sans-archives.test.js, recopie : son
// double de Supabase FILTRE vraiment, et son double de Stripe enregistre TOUT
// appel, lectures de prix comprises.

process.env.SUPABASE_URL = process.env.SUPABASE_URL || 'http://localhost:54321'
process.env.SUPABASE_SERVICE_KEY = process.env.SUPABASE_SERVICE_KEY || 'test-key'
process.env.STRIPE_SECRET_KEY = process.env.STRIPE_SECRET_KEY || 'sk_test_pour_les_tests'

const test = require('node:test')
const assert = require('node:assert/strict')
const path = require('node:path')
const Module = require('node:module')

const COMPTE = 'compte-1'
const AUTRE = 'compte-2'
const ARCHIVE_LE = '2026-11-03T10:00:00Z'

function stub (abs, exports) {
  const m = new Module(abs); m.exports = exports; m.loaded = true
  require.cache[abs] = m
}

function client (tables) {
  const ecritures = []
  return {
    ecritures,
    from (table) {
      const filtres = []
      let maj = null
      const lignes = () => (tables[table] || []).filter(r => filtres.every(f => f(r)))
      const chain = {
        select () { return chain },
        update (v) { maj = v; return chain },
        eq (c, v) { filtres.push(r => r[c] === v); return chain },
        not (c, op, v) {
          if (op !== 'is') throw new Error('double : seul .not(…, "is", …) est simule')
          filtres.push(r => (r[c] ?? null) !== v); return chain
        },
        is (c, v) { filtres.push(r => (r[c] ?? null) === v); return chain },
        async maybeSingle () { return { data: lignes()[0] || null, error: null } },
        then (ok, ko) {
          if (maj) { ecritures.push({ table, maj, lignes: lignes().length }); return Promise.resolve({ error: null }).then(ok, ko) }
          return Promise.resolve({ count: lignes().length, error: null }).then(ok, ko)
        }
      }
      return chain
    }
  }
}

function charger ({ properties, accounts = [], quantiteActuelle = 0, abonnement = {} }) {
  const sb = client({ properties, accounts })
  const stripeAppels = []
  class StripeDouble {
    constructor () {
      // ⚠ TOUT APPEL STRIPE QUI ECRIT OU QUI COUTE EST ENREGISTRE (constat 6 de la
      // revue de 9fc95ec9) : un double qui n'enregistrait que `update` laissait
      // croire qu'une liste vide prouvait « aucune creation ».
      this.prices = { list: async () => { stripeAppels.push({ appel: 'prices.list' }); return { data: [{ id: 'price_1' }] } } }
      this.customers = { create: async () => { stripeAppels.push({ appel: 'customers.create' }); return { id: 'cus_neuf' } } }
      this.subscriptions = {
        retrieve: async id => ({ id, status: 'active', cancel_at_period_end: false, ...abonnement,
                                 items: { data: [{ id: 'si_1', quantity: quantiteActuelle }] } }),
        create: async () => { stripeAppels.push({ appel: 'subscriptions.create' }); return { id: 'sub_neuf', status: 'trialing' } },
        update: async (id, params) => { stripeAppels.push({ id, params }); return { id } }
      }
    }
  }
  const lib = path.join(__dirname, '..', 'lib')
  stub(require.resolve(path.join(lib, 'cron-shared')), { supabase: sb })
  stub(require.resolve('stripe', { paths: [lib] }), StripeDouble)
  delete require.cache[require.resolve(path.join(lib, 'billing'))]
  return { billing: require(path.join(lib, 'billing')), sb, stripeAppels }
}

const ACTIF = '2026-12-01T00:00:00Z'
const UN_BIEN = [{ id: 'a', user_id: COMPTE, active_at: ACTIF, archive_le: null }]

test('LE TEST QUI COMPTE : un compte SANS ligne accounts (tout nouvel inscrit) ne recoit aucun abonnement', async () => {
  const { billing, sb, stripeAppels } = charger({ properties: UN_BIEN, accounts: [] })
  const r = await billing.syncAccountBilling(COMPTE)
  assert.deepEqual(r, { qty: 1, skipped: 'creation_neutralisee' })
  assert.deepEqual(stripeAppels, [], 'aucun appel Stripe : ni prix, ni client, ni abonnement')
  assert.deepEqual(sb.ecritures, [], 'rien n est ecrit dans accounts')
})

test('LE TEST QUI COMPTE : un compte hors beta sans abonnement n en recoit pas non plus, quel que soit le nombre de biens', async () => {
  const { billing, sb, stripeAppels } = charger({
    properties: [...UN_BIEN,
      { id: 'b', user_id: COMPTE, active_at: ACTIF, archive_le: null },
      { id: 'c', user_id: COMPTE, active_at: ACTIF, archive_le: null }],
    accounts: [{ user_id: COMPTE, is_beta: false, stripe_customer_id: 'cus_1', stripe_subscription_id: null }]
  })
  const r = await billing.syncAccountBilling(COMPTE, 'hote@example.com')
  assert.deepEqual(r, { qty: 3, skipped: 'creation_neutralisee' })
  assert.deepEqual(stripeAppels, [])
  assert.deepEqual(sb.ecritures, [])
})

test('`creer: true` explicite ne rouvre pas la creation', async () => {
  const { billing, stripeAppels } = charger({ properties: UN_BIEN, accounts: [] })
  const r = await billing.syncAccountBilling(COMPTE, null, { creer: true })
  assert.equal(r.skipped, 'creation_neutralisee')
  assert.deepEqual(stripeAppels, [])
})

test('`creer: false` (l archivage) garde son propre motif', async () => {
  const { billing, stripeAppels } = charger({ properties: UN_BIEN, accounts: [] })
  const r = await billing.syncAccountBilling(COMPTE, null, { creer: false })
  assert.deepEqual(r, { qty: 1, skipped: 'sans_abonnement' })
  assert.deepEqual(stripeAppels, [])
})

test('un compte en beta reste ignore, comme avant', async () => {
  const { billing, stripeAppels } = charger({
    properties: UN_BIEN, accounts: [{ user_id: COMPTE, is_beta: true }]
  })
  assert.deepEqual(await billing.syncAccountBilling(COMPTE), { skipped: 'beta' })
  assert.deepEqual(stripeAppels, [])
})

test('LE TEST QUI COMPTE : un abonnement DEJA ouvert continue d etre aligne (un bien archive n est plus facture)', async () => {
  const { billing, stripeAppels } = charger({
    properties: UN_BIEN,
    accounts: [{ user_id: COMPTE, is_beta: false, stripe_customer_id: 'cus_1', stripe_subscription_id: 'sub_1' }],
    quantiteActuelle: 2
  })
  const r = await billing.syncAccountBilling(COMPTE)
  assert.equal(r.updated, true)
  assert.equal(r.direction, 'down')
  const maj = stripeAppels.filter(a => a.id === 'sub_1')
  assert.equal(maj.length, 1)
  assert.deepEqual(maj[0].params.items, [{ id: 'si_1', quantity: 1 }])
  assert.equal(maj[0].params.proration_behavior, 'none')
  assert.ok(!stripeAppels.some(a => a.appel === 'subscriptions.create' || a.appel === 'customers.create'))
})

test('un abonnement deja ouvert dont le dernier bien part s arrete toujours en fin de periode', async () => {
  const { billing, stripeAppels } = charger({
    properties: [{ id: 'a', user_id: COMPTE, active_at: ACTIF, archive_le: ARCHIVE_LE }],
    accounts: [{ user_id: COMPTE, is_beta: false, stripe_customer_id: 'cus_1', stripe_subscription_id: 'sub_1' }],
    quantiteActuelle: 1
  })
  assert.deepEqual(await billing.syncAccountBilling(COMPTE), { qty: 0 })
  assert.deepEqual(stripeAppels, [{ id: 'sub_1', params: { cancel_at_period_end: true } }])
})
