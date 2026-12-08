// tests/connexions-ecran.test.js — `/api/ecran/connexions` et lib/connexions/etat.js
// (Réglages V5, étape 2a ; spec docs/specs/spec-reglages-v5.md §11).
//
// ⚠ CET ENDPOINT LIT AVEC LA CLÉ DE SERVICE des lignes qui portent des clés en
// clair (`api_keys`) ou chiffrées (`stripe_accounts`). Ce fichier tient trois
// choses : rien de secret ne sort, tout est borné par le compte, et un membre
// délégué est refusé AVANT toute lecture.
process.env.SUPABASE_URL = process.env.SUPABASE_URL || 'http://localhost:54321'
process.env.SUPABASE_SERVICE_KEY = process.env.SUPABASE_SERVICE_KEY || 'test-key'

const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

const etat = require('../lib/connexions/etat')

const TITULAIRE = '11111111-1111-4111-8111-111111111111'
const MEMBRE = '22222222-2222-4222-8222-222222222222'

// Une ligne dont CHAQUE valeur secrète est marquée : si l'une d'elles sort,
// la réponse entière la contient, et le test la trouve.
const SECRET = 'SECRET-NE-DOIT-PAS-SORTIR'
const CLES = {
  api_key: SECRET + '-beds24', refresh_token: SECRET + '-refresh',
  brevo_api_key: SECRET + '-brevo', brevo_enabled: true,
  brevo_sender_email: 'hote@exemple.test', brevo_sender_name: 'Thierry',
  seam_api_key: SECRET + '-seam', seam_enabled: null
}
const STRIPE = {
  mode: 'test', key_last4: 'AB12', key_restricted: true,
  webhook_endpoint_id: null, webhook_secret_cipher: null, webhook_url_token: 'jeton-de-routage',
  verified_at: '2026-12-01T10:00:00Z', last_error: null
}

function fabriquerClient (repondre) {
  const requetes = []
  const client = {
    from (table) {
      const r = { table, colonnes: null, filtres: [], ordre: [], limite: null, unique: false }
      const fin = () => {
        requetes.push(r)
        const rep = repondre(r) || { data: [], error: null }
        if (r.unique) {
          const d = Array.isArray(rep.data) ? (rep.data[0] || null) : rep.data
          return Promise.resolve({ data: rep.error ? null : d, error: rep.error || null })
        }
        return Promise.resolve(rep)
      }
      const q = {
        select (c) { r.colonnes = c; return q },
        eq (c, v) { r.filtres.push(['eq', c, v]); return q },
        order (c, o) { r.ordre.push([c, (o || {}).ascending]); return q },
        limit (n) { r.limite = n; return q },
        maybeSingle () { r.unique = true; return fin() },
        then (ok, ko) { return fin().then(ok, ko) }
      }
      return q
    }
  }
  return { client, requetes }
}

function base ({ cles = CLES, stripe = STRIPE, panne = {} } = {}) {
  return (r) => {
    if (panne[r.table]) return { data: null, error: { message: 'panne' } }
    if (r.table === 'api_keys') return { data: cles, error: null }
    if (r.table === 'stripe_accounts') return { data: stripe, error: null }
    if (r.table === 'sms_logs') return { data: [{ id: 1, to_number: '+33600000000', message: 'Alerte', status: 'sent', context: 'alerte', property_id: '169567', error: null, created_at: '2026-12-07T10:00:00Z' }], error: null }
    if (r.table === 'properties') return { data: [{ id: 'u1', name: 'Cœur de vie 23', provider_property_id: 169567 }, { id: 'u2', name: 'Sans réf', provider_property_id: null }], error: null }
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
  const absEndpoint = require.resolve('../api/ecran/connexions')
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

const filtre = (r, colonne) => (r.filtres.find(f => f[1] === colonne) || [])[2]

test('LE TEST QUI COMPTE : rien de secret ne sort — ni clé Beds24, Brevo, Seam, ni jeton de renouvellement', async () => {
  const r = await appeler()
  assert.equal(r.statut, 200)
  const brut = JSON.stringify(r.charge)
  assert.ok(!brut.includes(SECRET), 'une valeur secrète est sortie : ' + brut)
  assert.deepEqual(r.charge.beds24, { connected: true, hasRefresh: true })
  assert.deepEqual(r.charge.brevo, { configured: true, enabled: true, senderEmail: 'hote@exemple.test', senderName: 'Thierry' })
  assert.deepEqual(r.charge.seam, { configured: true, enabled: true })
  // Stripe : le rendu public, et l'adresse du webhook à recopier.
  assert.equal(r.charge.stripe.connecte, true)
  assert.equal(r.charge.stripe.last4, 'AB12')
  assert.equal(r.charge.stripe.webhook, 'manquant')
  assert.match(r.charge.stripe.webhook_manuel.url, /\/api\/book-webhook\/jeton-de-routage$/)
  assert.ok(!('webhook_secret_cipher' in r.charge.stripe))
})

test('LE TEST QUI COMPTE : un membre délégué est refusé en 403 AVANT toute lecture', async () => {
  const r = await appeler({ titulaire: false })
  assert.equal(r.statut, 403)
  assert.equal(r.requetes.length, 0, 'aucune lecture avant le refus')
  assert.equal(r.entetes['Cache-Control'], 'private, no-store')
})

test('l\'en-tête privé précède le refus de méthode (dette 90), sans aucune lecture', async () => {
  const r = await appeler({ methode: 'POST' })
  assert.equal(r.statut, 405)
  assert.equal(r.entetes['Cache-Control'], 'private, no-store')
  assert.equal(r.entetes.Allow, 'GET')
  assert.equal(r.requetes.length, 0)
})

test('chaque lecture est bornée par le compte, et l\'historique à 50 du plus récent au plus ancien', async () => {
  const r = await appeler()
  const tables = r.requetes.map(q => q.table).sort()
  assert.deepEqual(tables, ['api_keys', 'properties', 'sms_logs', 'stripe_accounts'], 'quatre lectures, pas une de plus')
  for (const q of r.requetes) assert.equal(filtre(q, 'user_id'), TITULAIRE, `${q.table} n'est pas bornée par le compte`)
  const sms = r.requetes.find(q => q.table === 'sms_logs')
  assert.equal(sms.limite, 50)
  assert.deepEqual(sms.ordre, [['created_at', false]])
  assert.ok(!/\*/.test(sms.colonnes), 'des colonnes nommées, pas `*`')
})

test('les logements nomment le SMS par la référence du fournisseur (texte), et ceux sans référence sont écartés', async () => {
  const r = await appeler()
  assert.deepEqual(r.charge.logements, [{ ref: '169567', nom: 'Cœur de vie 23' }])
  assert.equal(r.charge.sms[0].property_id, '169567')
})

test('UNE LECTURE EN PANNE SE DIT : `null`, jamais « non configuré »', async () => {
  const r = await appeler({ repondre: base({ panne: { api_keys: true, stripe_accounts: true, sms_logs: true, properties: true } }) })
  assert.equal(r.statut, 200)
  assert.equal(r.charge.beds24, null)
  assert.equal(r.charge.brevo, null)
  assert.equal(r.charge.seam, null)
  assert.equal(r.charge.stripe, null)
  assert.equal(r.charge.sms, null)
  assert.equal(r.charge.logements, null)
})

test('avant la migration de l\'expéditeur, la ligne se relit sans ses colonnes (repli)', async () => {
  const vues = []
  const r = await appeler({
    repondre: (q) => {
      if (q.table === 'api_keys') {
        vues.push(q.colonnes)
        if (/brevo_sender_email/.test(q.colonnes)) return { data: null, error: { message: 'column does not exist' } }
        return { data: { brevo_api_key: 'x', brevo_enabled: false }, error: null }
      }
      return base()(q)
    }
  })
  assert.equal(vues.length, 2)
  assert.deepEqual(r.charge.brevo, { configured: true, enabled: false, senderEmail: null, senderName: null })
})

test('Server-Timing porte le nombre de requêtes', async () => {
  const r = await appeler()
  assert.match(r.entetes['Server-Timing'], /^total;dur=\d+;desc="\d+ requêtes"$/)
})

// ─── Les règles d'état, une fois (lib/connexions/etat.js) ───────────────────

test('les règles d\'état gardent leurs sens d\'origine : Brevo actif seulement si `true`, Seam actif sauf si `false`', () => {
  assert.deepEqual(etat.etatBrevo(null), { configured: false, enabled: false, senderEmail: null, senderName: null })
  assert.equal(etat.etatBrevo({ brevo_api_key: 'x', brevo_enabled: null }).enabled, false)
  assert.deepEqual(etat.etatSeam(null), { configured: false, enabled: true })
  assert.equal(etat.etatSeam({ seam_api_key: 'x', seam_enabled: false }).enabled, false)
  assert.deepEqual(etat.etatBeds24(null), { connected: false, hasRefresh: false })
  assert.deepEqual(etat.etatStripe(null), { connecte: false })
  // Le repli manuel n'est proposé que s'il n'existe AUCUN moyen de recevoir.
  assert.equal(etat.etatStripe({ ...STRIPE, webhook_endpoint_id: 'we_1' }).webhook_manuel, undefined)
  assert.equal(etat.etatStripe({ ...STRIPE, webhook_secret_cipher: 'c' }).webhook_manuel, undefined)
})

test('LE TEST QUI COMPTE : les quatre endpoints d\'origine rendent leur état PAR ces fonctions (une seule règle)', () => {
  const lire = (p) => fs.readFileSync(path.join(__dirname, '..', p), 'utf8')
  const attendu = {
    'api/beds24-setup.js': 'etatBeds24(',
    'api/sms.js': 'etatBrevo(',
    'api/serrures.js': 'etatSeam(',
    'api/stripe-hote.js': 'etatStripe('
  }
  for (const [f, appel] of Object.entries(attendu)) {
    const src = lire(f)
    assert.ok(src.includes("require('../lib/connexions/etat')"), `${f} ne lit pas lib/connexions/etat.js`)
    assert.ok(src.includes(appel), `${f} n'appelle pas ${appel}`)
  }
  // Et plus aucune copie de la règle à la main.
  assert.ok(!/connected:\s*!!data\?\.api_key/.test(lire('api/beds24-setup.js')))
  assert.ok(!/enabled:\s*data\?\.brevo_enabled === true/.test(lire('api/sms.js')))
  assert.ok(!/enabled:\s*data\?\.seam_enabled !== false/.test(lire('api/serrures.js')))
  assert.ok(!/etat\.webhook_manuel =/.test(lire('api/stripe-hote.js')))
})

test('relecture 1, constat 6 : la règle d\'état ne charge PAS la bibliothèque Stripe pour Beds24, Brevo ou Seam', () => {
  // Un processus neuf : dans celui des tests, Stripe est peut-être déjà chargé.
  const { execFileSync } = require('node:child_process')
  const sortie = execFileSync(process.execPath, ['-e', `
    const etat = require(${JSON.stringify(path.join(__dirname, '..', 'lib', 'connexions', 'etat.js'))})
    const stripe = () => Object.keys(require.cache).some(k => /node_modules[\\\\/]stripe[\\\\/]/.test(k))
    const avant = stripe()
    etat.etatBrevo({ brevo_api_key: 'x' }); etat.etatSeam(null); etat.etatBeds24(null)
    const apres = stripe()
    etat.etatStripe(null)
    console.log(JSON.stringify([avant, apres, stripe()]))
  `], { encoding: 'utf8' })
  assert.deepStrictEqual(JSON.parse(sortie.trim()), [false, false, true])
})
