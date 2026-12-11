// tests/nav-menu-dom.test.js — le menu ≡ RENDU, entrée par entrée.
//
// Réglages V5, étape 3 (spec-reglages-v5.md §15.1) : la section « Outils »
// provisoire est retirée, et « Réservation directe » devient une entrée du
// menu, titulaire seul (Q4). Ce fichier exécute le vrai `shared/nav.js` dans un
// vrai DOM : `tests/nav-i18n-cles.test.js` lit la source, ici on regarde ce
// que la personne voit.

const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { JSDOM } = require('jsdom')

const NAV = fs.readFileSync(path.join(__dirname, '..', 'shared', 'nav.js'), 'utf8')

function menu (options) {
  const dom = new JSDOM('<!doctype html><html><body><button data-menu-toggle></button><div data-menu hidden></div></body></html>',
    { url: 'https://hotesmart.vercel.app/aujourdhui', runScripts: 'outside-only' })
  const w = dom.window
  w.I18n = { apply () {}, lang: 'fr', langues: [{ code: 'fr', nom: 'Français' }], t: (k) => k, set () {} }
  // Le bas de nav.js (PWA) enregistre un service worker : un double inerte.
  Object.defineProperty(w.navigator, 'serviceWorker', { configurable: true, value: { register: async () => ({}) } })
  w.eval(NAV)
  w.HSNav.renderMenu(options)
  const panneau = w.document.querySelector('[data-menu]')
  return {
    liens: [...panneau.querySelectorAll('a.menu__item')].map(a => a.getAttribute('href')),
    libelles: [...panneau.querySelectorAll('.menu__label')].map(e => e.getAttribute('data-i18n')),
    cles: [...panneau.querySelectorAll('[data-i18n]')].map(e => e.getAttribute('data-i18n'))
  }
}

test('titulaire : Réglages, Avis, Charges, Réservation directe, Aide — et plus aucune section « Outils »', () => {
  const m = menu({ reglages: true, avis: true })
  assert.deepEqual(m.liens, ['/settings', '/avis', '/charges', '/apps/reservation-directe', '/guide'])
  assert.deepEqual(m.libelles, [], 'ni « Outils » ni « Général »')
  assert.ok(m.cles.includes('nav.direct'))
})

test('membre délégué : pas de Réservation directe (titulaire seul, comme l\'app)', () => {
  const m = menu({ reglages: false, avis: true })
  assert.deepEqual(m.liens, ['/avis', '/guide'])
})

test('une liste `outils` passée par une page oubliée n\'est plus rendue', () => {
  const m = menu({ reglages: true, outils: [{ href: '/apps/sms', key: 'nav.tool_sms', icon: 'i-send' }] })
  assert.ok(!m.liens.includes('/apps/sms'))
  assert.ok(!m.cles.includes('nav.tool_sms'))
})

test('le drapeau `directe` l\'emporte sur celui des Réglages, dans les deux sens', () => {
  assert.ok(!menu({ reglages: true, directe: false }).liens.includes('/apps/reservation-directe'))
  assert.ok(menu({ reglages: false, directe: true }).liens.includes('/apps/reservation-directe'))
})

// ─── L'ancien menu latéral (components/sidebar.js) ─────────────────────────
// Décision Q10 de Thierry (9 décembre 2026) : ses entrées mènent à leur
// rubrique de Réglages, et « Booking & Airbnb » est retirée (Q5).
test('ancien menu : chaque entrée de configuration et de compte mène à sa rubrique, plus aucune vers une page-renvoi', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'components', 'sidebar.js'), 'utf8')
    .replace(/<!--[\s\S]*?-->/g, '').replace(/^\s*\/\/.*$/gm, '')
  for (const ancienne of ["'/connexions'", 'href="/connexions"', "'/apps/serrures'", "'/apps/sms'", 'href="/pages/compte.html"', 'href="/abonnement"', 'href="/apps/reservation-directe/paiements"']) {
    assert.ok(!src.includes(ancienne), `l'ancien menu mène encore à ${ancienne}`)
  }
  assert.ok(!src.includes('Booking & Airbnb'))
  for (const rubrique of ['href="/settings?onglet=connexions"', 'href="/settings?onglet=compte"', 'href="/settings?onglet=abonnement"',
    "'/settings?onglet=connexions#brevo'", 'href="/settings?onglet=connexions#stripe"']) {
    assert.ok(src.includes(rubrique), `rubrique absente : ${rubrique}`)
  }
})
