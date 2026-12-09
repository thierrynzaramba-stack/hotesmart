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
// Chemins en `/` sur toutes les machines (le PC de Thierry est sous Windows).
function fichiers (dossier) {
  const res = []
  for (const e of fs.readdirSync(path.join(RACINE, dossier), { withFileTypes: true })) {
    const rel = `${dossier}/${e.name}`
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

test('l’adresse sans www est ramenée à www : Vercel la renvoie en 308, /api compris (review 1, constat 2)', () => {
  // Un webhook (Stripe des hôtes, lib/stripe-hote.js) ne suit pas une
  // redirection : enregistré sur hotesmart.com, il n'aboutirait jamais.
  for (const v of ['https://hotesmart.com', 'https://hotesmart.com/', 'https://HoteSmart.com', 'http://hotesmart.com',
    'http://www.hotesmart.com', 'https://hotesmart.com.', 'https://www.hotesmart.com./',
    'https://hotesmart.fr', 'https://www.hotesmart.fr', 'http://WWW.HOTESMART.FR/']) {
    assert.equal(adressePublique({ APP_URL: v }), 'https://www.hotesmart.com', v)
  }
  // http est forcé en https hors du banc local (review 2, constat 3) ; le banc
  // local garde son http ; une autre adresse (staging) est rendue telle quelle.
  assert.equal(adressePublique({ APP_URL: 'http://hotesmart-staging.vercel.app/' }), 'https://hotesmart-staging.vercel.app')
  assert.equal(adressePublique({ APP_URL: 'https://hotesmart-staging.vercel.app' }), 'https://hotesmart-staging.vercel.app')
  assert.equal(adressePublique({ APP_URL: 'http://127.0.0.1:3000' }), 'http://127.0.0.1:3000')
  // Un domaine qui CONTIENT le nom n'est pas de la famille.
  assert.equal(adressePublique({ APP_URL: 'https://hotesmart.com.example' }), 'https://hotesmart.com.example')
  assert.equal(adressePublique({ APP_URL: 'https://faux-hotesmart.com' }), 'https://faux-hotesmart.com')
})

test('les webhooks Stripe des hôtes restent sur hotesmart.vercel.app en production (D1, review 1 constat 2)', () => {
  // Les PAGES vont sur www ; les WEBHOOKS restent sur l'adresse du déploiement
  // de production, qui ne dépend d'aucun DNS extérieur, et un webhook ne suit
  // pas une redirection. Demandé par écrit par le chef de file avant la prod.
  const { adresseDesWebhooks } = require('../lib/adresse-publique')
  for (const env of [{}, { APP_URL: 'https://www.hotesmart.com' }, { APP_URL: 'https://hotesmart.com' },
    { APP_URL: 'http://www.hotesmart.com/' }, { PUBLIC_BASE_URL: 'https://www.hotesmart.fr' }]) {
    assert.equal(adresseDesWebhooks(env), 'https://hotesmart.vercel.app', JSON.stringify(env))
  }
  // Ailleurs, l'adresse publique sert aussi aux webhooks, comme avant : staging
  // enregistre les siens chez lui, le banc local aussi.
  assert.equal(adresseDesWebhooks({ APP_URL: 'https://hotesmart-staging.vercel.app' }), 'https://hotesmart-staging.vercel.app')
  assert.equal(adresseDesWebhooks({ APP_URL: 'http://localhost:3000' }), 'http://localhost:3000')
  assert.equal(adresseDesWebhooks({ APP_URL: 'https://hotesmart.vercel.app' }), 'https://hotesmart.vercel.app')

  // Et c'est bien l'adresse que lib/stripe-hote.js enregistre chez Stripe, et
  // affiche à l'hôte dans le repli manuel — pendant que les liens de retour du
  // paiement, eux, vont sur www.
  const S = require('../lib/stripe-hote')
  const avant = process.env.APP_URL
  try {
    for (const v of ['https://www.hotesmart.com', 'https://hotesmart.com']) {
      process.env.APP_URL = v
      assert.equal(S.urlWebhook('j'), 'https://hotesmart.vercel.app/api/book-webhook/j', v)
      assert.equal(S.base(), 'https://www.hotesmart.com', v)
    }
    delete process.env.APP_URL
    assert.equal(S.urlWebhook('j'), 'https://hotesmart.vercel.app/api/book-webhook/j')
    process.env.APP_URL = 'https://hotesmart-staging.vercel.app'
    assert.equal(S.urlWebhook('j'), 'https://hotesmart-staging.vercel.app/api/book-webhook/j')
  } finally {
    if (avant === undefined) delete process.env.APP_URL; else process.env.APP_URL = avant
  }
})

test('LE TEST QUI COMPTE : plus aucune adresse du site recopiée dans le code serveur', () => {
  // Les vingt replis sur hotesmart.vercel.app sont remplacés par
  // lib/adresse-publique.js. Restent, À RAISON, les gardes des webhooks
  // Channex : le webhook est enregistré sur cette adresse (ses /api restent
  // servies), et ajouter un domaine à cette liste est une décision de sécurité
  // (le corps du webhook porte le secret partagé).
  // Et l'adresse des webhooks de production, dans la source unique (D1).
  const permis = new Set([
    "api/channel-events.js:const DOMAINES_APP = ['hotesmart.vercel.app']",
    "api/channel-webhook.js:const DOMAINES_APP = ['hotesmart.vercel.app']",
    "lib/adresse-publique.js:const ADRESSE_WEBHOOKS_PRODUCTION = 'https://hotesmart.vercel.app'"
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
  // VAPID, qui exige une adresse https et a sa propre règle). Formes
  // attrapées : `env.APP_URL`, `env?.APP_URL`, `env['APP_URL']`,
  // `const { APP_URL } = process.env` sur une ligne. ⚠ Échappent encore une
  // déstructuration sur plusieurs lignes et un alias (`const e = process.env;
  // e.APP_URL`) : la review les relit (review 2, constat 5). Le nom `APP_URL` reste permis comme simple constante locale
  // remplie par adressePublique() (api/stripe.js, api/channel-airbnb-connect.js).
  const lectures = []
  for (const f of [...fichiers('api'), ...fichiers('lib')]) {
    if (f === 'lib/adresse-publique.js') continue
    lire(f).split('\n').forEach(l => {
      if (/^\s*\/\//.test(l)) return
      const lit = /env\s*(\??\.\s*|(\?\.)?\[\s*['"`])(APP_URL|PUBLIC_BASE_URL)\b/.test(l) ||
        (/\{[^}]*\b(APP_URL|PUBLIC_BASE_URL)\b[^}]*\}\s*=\s*(process\.)?env\b/.test(l))
      if (lit) lectures.push(`${f}:${l.trim()}`)
    })
  }
  assert.deepEqual(lectures, ["lib/push/cles.js:const site = String(env.APP_URL || '').trim()"])
  // Et le NOUVEAU domaine n'est pas recopié non plus : une seule source.
  const copies = []
  for (const f of [...fichiers('api'), ...fichiers('lib')]) {
    if (f === 'lib/adresse-publique.js') continue
    lire(f).split('\n').forEach(l => {
      if (!/^\s*\/\//.test(l) && /hotesmart\.com/i.test(l)) copies.push(`${f}:${l.trim()}`)
    })
  }
  assert.deepEqual(copies, [], 'le domaine se lit dans lib/adresse-publique.js')
})

test('les pages de hotesmart.vercel.app renvoient vers www.hotesmart.com en 308, jamais /api (D1)', () => {
  const v = JSON.parse(lire('vercel.json'))
  const regle = (v.redirects || [])[0]
  // En TÊTE : une règle plus haut capterait l'ancienne adresse avant elle.
  assert.deepEqual(regle, {
    source: '/:chemin((?!/*[aA][pP][iI](?:/|$)).*)',
    has: [{ type: 'host', value: 'hotesmart.vercel.app' }],
    destination: 'https://www.hotesmart.com/:chemin',
    // DÉFINITIF (308), décision de Thierry du 9 décembre 2026, après la
    // recette en production. ⚠ Les moteurs de recherche le retiennent : le
    // défaire ne se voit chez eux qu'à leur prochain passage (spec §6 quater).
    permanent: true
  })
  // Le motif, tel que Vercel le compile (@vercel/routing-utils 6.6 :
  // `/:chemin(X)` devient `^(?:/(X))$`), reconstruit depuis la règle elle-même
  // et non recopié. AUCUNE forme de /api n'est renvoyée — ni /api seul, ni en
  // majuscules (la règle de Vercel est sensible à la casse), ni derrière des
  // slashs doublés : Stripe, Channex, Brevo et le cron appellent
  // hotesmart.vercel.app/api, et un webhook ne suit pas une redirection
  // (review 1, constat 3, relancé par le chef de file avant la prod).
  const interieur = regle.source.match(/^\/:chemin\((.*)\)$/)[1]
  const motif = new RegExp(`^(?:/(${interieur}))$`)
  for (const p of ['/', '/login', '/apicole', '/Apicole', '/pages/abonnement.html', '/pages/diagnostic', '/apps/menages/public', '/.well-known/assetlinks.json']) {
    assert.ok(motif.test(p), `${p} doit être renvoyé`)
  }
  for (const p of ['/api', '/api/', '/api/cron', '/api/book-webhook/x', '/api/channel-events', '/api/inbound-email',
    '/API', '/API/cron', '/Api/book-webhook/x', '//api/cron', '///API/']) {
    assert.ok(!motif.test(p), `${p} ne doit pas être renvoyé`)
  }
  // Seule l'ancienne adresse est visée : ni staging, ni les previews.
  const visees = (v.redirects || []).flatMap(r => (r.has || []).filter(h => h.type === 'host').map(h => h.value))
  assert.deepEqual(visees, ['hotesmart.vercel.app'])
})
