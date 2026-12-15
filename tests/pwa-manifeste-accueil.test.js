// tests/pwa-manifeste-accueil.test.js
//
// PWA lot 5 (application du Play Store) : la page d'accueil publique
// (`index.html`, servie en `/`) annonce le manifeste EN DUR, pour qu'un outil
// arrivé sans session — PWABuilder, qui fabrique l'application Android — le
// trouve. Ailleurs, c'est shared/nav.js qui le pose, sur les écrans connectés.
//
// Ce que ce fichier tient :
//   - une balise, une seule, dans le <head> de l'accueil ;
//   - les MÊMES valeurs que celles que nav.js pose (adresse et crossorigin),
//     lues en exécutant nav.js, pas recopiées ;
//   - l'adresse est bien celle que vercel.json sert depuis /api/pwa.

const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { JSDOM } = require('jsdom')

const RACINE = path.join(__dirname, '..')
const lire = (f) => fs.readFileSync(path.join(RACINE, f), 'utf8')

function accueil () {
  // Sans exécuter ses scripts : un visiteur sans session reste sur l'accueil.
  return new JSDOM(lire('index.html')).window.document
}

function poseeParNav () {
  const w = new JSDOM('<!doctype html><html><head></head><body></body></html>', {
    url: 'https://www.hotesmart.test/pages/aujourdhui', runScripts: 'outside-only', pretendToBeVisual: true
  }).window
  w.eval(lire('shared/nav.js'))
  return w.document.head.querySelector('link[rel="manifest"]')
}

test('LE TEST QUI COMPTE : l\'accueil public annonce le manifeste, une seule fois, dans le <head>', () => {
  const d = accueil()
  const liens = d.querySelectorAll('link[rel="manifest"]')
  assert.equal(liens.length, 1)
  assert.equal(liens[0].parentElement, d.head)
  assert.equal(liens[0].getAttribute('href'), '/manifest.webmanifest')
})

test('l\'accueil et nav.js annoncent le même manifeste, de la même façon', () => {
  const ici = accueil().querySelector('link[rel="manifest"]')
  const nav = poseeParNav()
  assert.ok(nav, 'nav.js pose bien un manifeste')
  assert.equal(ici.getAttribute('href'), nav.getAttribute('href'))
  assert.equal(ici.getAttribute('crossorigin'), nav.getAttribute('crossorigin'))
})

test('l\'adresse annoncée est celle que vercel.json sert depuis /api/pwa', () => {
  const vercel = JSON.parse(lire('vercel.json'))
  const regles = [...(vercel.rewrites || []), ...(vercel.redirects || [])]
  const regle = regles.find(r => r.source === '/manifest.webmanifest')
  assert.ok(regle, 'une règle sert /manifest.webmanifest')
  assert.match(regle.destination, /^\/api\/pwa\?f=manifest$/)
})
