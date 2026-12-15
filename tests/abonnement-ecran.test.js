// tests/abonnement-ecran.test.js — `/api/ecran/abonnement`
// (Réglages V5, étape 2b ; spec docs/specs/spec-reglages-v5.md §13).
//
// ⚠ CET ENDPOINT LIT, AVEC LA CLÉ DE SERVICE, L'ÉTAT DE PAIEMENT D'UN COMPTE.
// Ce fichier tient : un membre délégué est refusé AVANT toute lecture
// (`facturation` ne se délègue jamais), tout est borné par le compte, aucun
// identifiant Stripe ne sort, et une lecture en panne ne devient pas « aucun
// abonnement » — ce qui ferait proposer un essai à un hôte déjà abonné.
process.env.SUPABASE_URL = process.env.SUPABASE_URL || 'http://localhost:54321'
process.env.SUPABASE_SERVICE_KEY = process.env.SUPABASE_SERVICE_KEY || 'test-key'

const test = require('node:test')
const assert = require('node:assert/strict')

const TITULAIRE = '11111111-1111-4111-8111-111111111111'
const MEMBRE = '22222222-2222-4222-8222-222222222222'

// Des lignes comme la base les porte, avec ce qui ne doit PAS sortir.
const LIGNES = [
  { module: 'guestflow', status: 'trialing', trial_ends_at: '2026-12-20T00:00:00Z', current_period_end: null, cancel_at_period_end: false, quantity: 3, stripe_subscription_id: 'sub_SECRET', stripe_customer_id: 'cus_SECRET' }
]

function fabriquerClient (repondre) {
  const requetes = []
  const client = {
    from (table) {
      const r = { table, colonnes: null, filtres: [], unique: false }
      const fin = () => {
        requetes.push(r)
        const rep = repondre(r) || { data: [], error: null }
        if (r.unique) {
          const d = Array.isArray(rep.data) ? (rep.data[0] || null) : rep.data
          return Promise.resolve({ data: rep.error ? null : d, error: rep.error || null })
        }
        // Une base réelle ne rend que les colonnes demandées.
        const cols = (r.colonnes || '').split(',').map(c => c.trim())
        const data = Array.isArray(rep.data) ? rep.data.map(l => Object.fromEntries(cols.filter(c => c in l).map(c => [c, l[c]]))) : rep.data
        return Promise.resolve({ data: rep.error ? null : data, error: rep.error || null })
      }
      const q = {
        select (c) { r.colonnes = c; return q },
        eq (c, v) { r.filtres.push(['eq', c, v]); return q },
        maybeSingle () { r.unique = true; return fin() },
        then (ok, ko) { return fin().then(ok, ko) }
      }
      return q
    }
  }
  return { client, requetes }
}

function base ({ beta = false, panne = {}, lignes = LIGNES, compteAbsent = false } = {}) {
  return (r) => {
    if (panne[r.table]) return { data: null, error: { message: 'panne' } }
    if (r.table === 'accounts') return { data: compteAbsent ? null : { is_beta: beta }, error: null }
    if (r.table === 'subscriptions') return { data: lignes, error: null }
    return { data: [], error: null }
  }
}

async function appeler ({ methode = 'GET', titulaire = true, repondre } = {}) {
  const { client, requetes } = fabriquerClient(repondre || base())
  const absGarde = require.resolve('../lib/require-permission')
  require('../lib/require-permission')
  const vraieGarde = require.cache[absGarde].exports
  require.cache[absGarde].exports = Object.assign({}, vraieGarde, {
    posterEnTetesPrives: (rs) => rs.setHeader('Cache-Control', 'private, no-store'),
    contexteDEcran: async (rq, rs) => {
      rs.setHeader('Cache-Control', 'private, no-store')
      const userId = titulaire ? TITULAIRE : MEMBRE
      return { ok: true, userId, accountUserId: TITULAIRE, contexte: { userId, accountUserId: TITULAIRE } }
    }
  })
  const absEndpoint = require.resolve('../api/ecran/abonnement')
  delete require.cache[absEndpoint]
  const endpoint = require(absEndpoint)
  const rep = { statut: null, charge: null, entetes: {} }
  const res = {
    headersSent: false,
    setHeader (k, v) { rep.entetes[k] = v },
    status (s) { rep.statut = s; return res },
    json (c) { rep.charge = c; return res }
  }
  try {
    await endpoint.handler({ method: methode, query: {} }, res, { db: client })
  } finally {
    require.cache[absGarde].exports = vraieGarde
    delete require.cache[absEndpoint]
  }
  return { ...rep, requetes }
}

test('LE TEST QUI COMPTE : un membre délégué est refusé en 403 AVANT toute lecture (`facturation` ne se délègue jamais)', async () => {
  const r = await appeler({ titulaire: false })
  assert.equal(r.statut, 403)
  assert.equal(r.requetes.length, 0)
  assert.equal(r.entetes['Cache-Control'], 'private, no-store')
})

test('l\'en-tête privé précède le refus de méthode (dette 90), sans aucune lecture', async () => {
  const r = await appeler({ methode: 'POST' })
  assert.equal(r.statut, 405)
  assert.equal(r.entetes['Cache-Control'], 'private, no-store')
  assert.equal(r.entetes.Allow, 'GET')
  assert.equal(r.requetes.length, 0)
})

test('LE TEST QUI COMPTE : deux lectures bornées par le compte, et AUCUN identifiant Stripe ne sort', async () => {
  const r = await appeler()
  assert.equal(r.statut, 200)
  assert.deepEqual(r.requetes.map(q => q.table).sort(), ['accounts', 'subscriptions'])
  for (const q of r.requetes) assert.deepEqual(q.filtres, [['eq', 'user_id', TITULAIRE]], q.table)
  const abo = r.requetes.find(q => q.table === 'subscriptions')
  assert.equal(abo.colonnes, 'module, status, trial_ends_at, current_period_end, cancel_at_period_end, quantity')
  assert.ok(!JSON.stringify(r.charge).includes('SECRET'))
  assert.deepEqual(r.charge, { beta: false, abonnements: [{ module: 'guestflow', status: 'trialing', trial_ends_at: '2026-12-20T00:00:00Z', current_period_end: null, cancel_at_period_end: false, quantity: 3 }] })
  assert.match(r.entetes['Server-Timing'], /^total;dur=\d+;desc="\d+ requêtes"$/)
})

test('la beta se lit comme `/api/stripe` : seul `is_beta === true` la donne ; un compte sans ligne n\'est pas en beta ; une lecture en PANNE rend `null` (relecture 1, constat 2)', async () => {
  assert.equal((await appeler({ repondre: base({ beta: true }) })).charge.beta, true)
  assert.equal((await appeler({ repondre: base({ beta: false }) })).charge.beta, false)
  assert.equal((await appeler({ repondre: base({ compteAbsent: true }) })).charge.beta, false)
  // Une valeur qui n'est pas le booléen `true` ne donne pas la beta, comme dans
  // `/api/stripe` (`acct?.is_beta === true`) : sinon l'écran cacherait les
  // offres à un compte que le serveur facturerait.
  for (const v of ['true', 1, 'oui']) {
    assert.equal((await appeler({ repondre: base({ beta: v }) })).charge.beta, false, JSON.stringify(v))
  }
  const panne = await appeler({ repondre: base({ beta: true, panne: { accounts: true } }) })
  assert.equal(panne.statut, 200)
  assert.equal(panne.charge.beta, null, 'une panne n\'est pas « pas en beta » : l\'écran ne proposera pas d\'essai')
})

test('LE TEST QUI COMPTE : une lecture des abonnements en panne rend `null`, jamais une liste vide', async () => {
  const r = await appeler({ repondre: base({ panne: { subscriptions: true } }) })
  assert.equal(r.statut, 200)
  assert.equal(r.charge.abonnements, null)
  const vide = await appeler({ repondre: base({ lignes: [] }) })
  assert.deepEqual(vide.charge.abonnements, [])
})

test('une exception rend 500 « Lecture impossible », sans détail', async () => {
  const r = await appeler({ repondre: () => { throw new Error('connexion perdue') } })
  assert.equal(r.statut, 500)
  assert.deepEqual(r.charge, { error: 'Lecture impossible' })
})
