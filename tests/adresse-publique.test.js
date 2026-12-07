// tests/adresse-publique.test.js — l'adresse publique d'HôteSmart, en un seul
// endroit, et le renvoi des pages de l'ancienne adresse.
// Spec : docs/specs/spec-domaines-hotesmart-com.md (D0 à D3).

const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('fs')
const path = require('path')
const { adressePublique, ADRESSE_PUBLIQUE_PAR_DEFAUT } = require('../lib/adresse-publique')

const RACINE = path.join(__dirname, '..')
const lire = f => fs.readFileSync(path.join(RACINE, f), 'utf8')
function fichiers (dossier) {
  const res = []
  for (const e of fs.readdirSync(path.join(RACINE, dossier), { withFileTypes: true })) {
    const rel = path.join(dossier, e.name)
    if (e.isDirectory()) res.push(...fichiers(rel)); else if (e.name.endsWith('.js')) res.push(rel)
  }
  return res
}

test('le domaine de production est www.hotesmart.com (D0, D0 bis)', () => {
  assert.equal(ADRESSE_PUBLIQUE_PAR_DEFAUT, 'https://www.hotesmart.com')
  assert.equal(adressePublique({}), 'https://www.hotesmart.com')
})

test('APP_URL d’abord, puis PUBLIC_BASE_URL, normalisées ; une valeur malformée est ignorée', () => {
  assert.equal(adressePublique({ APP_URL: 'https://hotesmart-staging.vercel.app/' }), 'https://hotesmart-staging.vercel.app')
  assert.equal(adressePublique({ APP_URL: ' https://a.example// ', PUBLIC_BASE_URL: 'https://b.example' }), 'https://a.example')
  assert.equal(adressePublique({ PUBLIC_BASE_URL: 'https://b.example/' }), 'https://b.example')
  // Une faute de frappe ne fabrique pas des liens cassés : on passe à la suivante.
  assert.equal(adressePublique({ APP_URL: 'hotesmart.com', PUBLIC_BASE_URL: 'https://b.example' }), 'https://b.example')
  assert.equal(adressePublique({ APP_URL: '', PUBLIC_BASE_URL: 'ftp://x' }), 'https://www.hotesmart.com')
  // Le banc local garde son http.
  assert.equal(adressePublique({ APP_URL: 'http://localhost:3000' }), 'http://localhost:3000')
})

test('LE TEST QUI COMPTE : plus aucune adresse du site recopiée dans le code serveur', () => {
  // Les vingt replis sur hotesmart.vercel.app sont remplacés par
  // lib/adresse-publique.js. Restent, À RAISON, les gardes des webhooks
  // Channex : le webhook est enregistré sur cette adresse (ses /api restent
  // servies), et ajouter un domaine à cette liste est une décision de sécurité
  // (le corps du webhook porte le secret partagé).
  const permis = new Set([
    "api/channel-events.js:const DOMAINES_APP = ['hotesmart.vercel.app']",
    "api/channel-webhook.js:const DOMAINES_APP = ['hotesmart.vercel.app']"
  ])
  const trouves = []
  for (const f of [...fichiers('api'), ...fichiers('lib')]) {
    lire(f).split('\n').forEach(l => {
      if (l.includes('hotesmart.vercel.app') && !/^\s*\/\//.test(l)) trouves.push(`${f}:${l.trim()}`)
    })
  }
  assert.deepEqual(trouves.filter(t => !permis.has(t)), [],
    'adresse du site recopiée : passer par lib/adresse-publique.js')
  // Et les variables d'adresse ne se lisent qu'à un endroit (plus le sujet
  // VAPID, qui exige une adresse https et a sa propre règle).
  const lectures = []
  for (const f of [...fichiers('api'), ...fichiers('lib')]) {
    if (f === path.join('lib', 'adresse-publique.js')) continue
    lire(f).split('\n').forEach(l => {
      if (/\b(APP_URL|PUBLIC_BASE_URL)\b/.test(l) && /env\./.test(l) && !/^\s*\/\//.test(l)) lectures.push(`${f}:${l.trim()}`)
    })
  }
  assert.deepEqual(lectures, ["lib/push/cles.js:const site = String(env.APP_URL || '').trim()"])
})

test('les pages de hotesmart.vercel.app renvoient vers www.hotesmart.com, jamais /api (D1)', () => {
  const v = JSON.parse(lire('vercel.json'))
  const regle = (v.redirects || [])[0]
  // En TÊTE : une règle plus haut capterait l'ancienne adresse avant elle.
  assert.deepEqual(regle, {
    source: '/:chemin((?!api/).*)',
    has: [{ type: 'host', value: 'hotesmart.vercel.app' }],
    destination: 'https://www.hotesmart.com/:chemin',
    // Temporaire tant que la recette n'est pas faite : un 308 se garde en
    // cache chez le visiteur et ne se rattrape pas.
    permanent: false
  })
  // Le motif, rejoué : /api et ses sous-chemins ne sont JAMAIS renvoyés —
  // Stripe, Channex, Brevo et le cron appellent hotesmart.vercel.app/api, et un
  // webhook ne suit pas une redirection.
  const motif = /^\/((?!api\/).*)$/
  for (const p of ['/', '/login', '/pages/abonnement.html', '/apps/menages/public', '/.well-known/assetlinks.json']) {
    assert.ok(motif.test(p), `${p} doit être renvoyé`)
  }
  for (const p of ['/api/cron', '/api/book-webhook/x', '/api/channel-events', '/api/inbound-email']) {
    assert.ok(!motif.test(p), `${p} ne doit pas être renvoyé`)
  }
  // Seule l'ancienne adresse est visée : ni staging, ni les previews.
  const visees = (v.redirects || []).flatMap(r => (r.has || []).filter(h => h.type === 'host').map(h => h.value))
  assert.deepEqual(visees, ['hotesmart.vercel.app'])
})
