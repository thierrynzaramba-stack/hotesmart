// Accueil (pages/aujourdhui.html) : un membre SANS le droit Ménages ne lit plus
// « Lecture impossible, rechargez la page » dans le bloc des arrivées et départs
// du jour, mais un message d'accès (décision de Thierry, 17 décembre 2026).
// Une vraie panne, elle, garde « Lecture impossible ».
//
// On exécute les DEUX fonctions telles qu'elles sont écrites dans la page — la
// lecture (`chargerReservations`) et le rendu (`renderEvenements`) —, pas une
// copie : une copie resterait verte le jour où la page perdrait la règle.
'use strict'
const test = require('node:test')
const assert = require('node:assert')
const fs = require('fs')
const path = require('path')
const vm = require('vm')
const { JSDOM } = require('jsdom')

const RACINE = path.join(__dirname, '..')
const PAGE = fs.readFileSync(path.join(RACINE, 'pages/aujourdhui.html'), 'utf8')

function fonction (motif, nom) {
  const m = PAGE.match(motif)
  assert.ok(m, `${nom} introuvable dans pages/aujourdhui.html : la fonction a changé de forme`)
  return m[0]
}
const CHARGER = fonction(/async function chargerReservations \(\) \{[\s\S]*?\n\}/, 'chargerReservations')
const RENDRE = fonction(/function renderEvenements \(\) \{[\s\S]*?\n\}/, 'renderEvenements')

// Rejoue la page : `droits` = ce que lit `peutLire`, `reponse` = ce que fait
// `/api/menages` (un objet, ou une erreur portant son statut).
async function rejouer ({ droits, reponse }) {
  const dom = new JSDOM('<div data-bind="today-duo"></div><div data-list="events"></div>')
  const appels = []
  const ctx = {
    document: dom.window.document,
    $: s => dom.window.document.querySelector(s),
    esc: s => String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])),
    t: k => `[${k}]`,
    icone: () => '',
    aPlat: () => {},
    evenements: () => [],
    logger: { error: () => {} },
    R: { ajouterJours: (j) => j },
    peutLire: dom => !!droits[dom],
    appel: async (chemin) => {
      appels.push(chemin)
      if (reponse instanceof Error) throw reponse
      return reponse
    },
    // L'état initial de la page, lu dans la page elle-même plus bas.
    etat: { aujourdHui: '2026-12-17', menagesOk: null, menagesSansDroit: false }
  }
  vm.createContext(ctx)
  vm.runInContext(`${CHARGER}\n${RENDRE}\nthis.chargerReservations = chargerReservations\nthis.renderEvenements = renderEvenements`, ctx)
  await ctx.chargerReservations()
  ctx.renderEvenements()
  return { texte: dom.window.document.querySelector('[data-list="events"]').textContent.trim(), appels, etat: ctx.etat }
}

function erreur (status) { const e = new Error(`HTTP ${status}`); e.status = status; return e }

test('un membre sans le droit Ménages lit un message d’accès, pas « Lecture impossible »', async () => {
  const r = await rejouer({ droits: { menages: false }, reponse: { bookings: [] } })
  assert.equal(r.texte, '[today.no_access]')
  assert.deepEqual(r.appels, [], 'la page ne doit pas appeler /api/menages sans le droit')
})

test('un refus du serveur (403) est un refus d’accès, pas une panne', async () => {
  const r = await rejouer({ droits: { menages: true }, reponse: erreur(403) })
  assert.equal(r.texte, '[today.no_access]')
})

test('une vraie panne garde « Lecture impossible »', async () => {
  for (const statut of [500, 503, 0]) {
    const r = await rejouer({ droits: { menages: true }, reponse: erreur(statut) })
    assert.equal(r.texte, '[today.unavailable]', `statut ${statut}`)
  }
})

test('avec le droit et une lecture réussie, ni refus ni panne', async () => {
  const r = await rejouer({ droits: { menages: true }, reponse: { bookings: [], menages: [], prestataires: [] } })
  assert.equal(r.texte, '[today.empty]')
  assert.equal(r.etat.menagesSansDroit, false)
})

test('un rechargement après un refus repart de zéro (le refus ne colle pas)', async () => {
  // Même contexte, deux lectures : refus puis droit rendu, la seconde ne doit
  // pas afficher le refus de la première.
  const dom = new JSDOM('<div data-list="events"></div>')
  let droit = false
  const ctx = {
    document: dom.window.document, $: s => dom.window.document.querySelector(s),
    esc: s => String(s), t: k => `[${k}]`, icone: () => '', aPlat: () => {}, evenements: () => [],
    logger: { error: () => {} }, R: { ajouterJours: j => j },
    peutLire: () => droit,
    appel: async () => { throw erreur(500) },
    etat: { aujourdHui: '2026-12-17', menagesOk: null, menagesSansDroit: false }
  }
  vm.createContext(ctx)
  vm.runInContext(`${CHARGER}\n${RENDRE}\nthis.c = chargerReservations\nthis.r = renderEvenements`, ctx)
  await ctx.c(); ctx.r()
  assert.equal(dom.window.document.querySelector('[data-list="events"]').textContent, '[today.no_access]')
  droit = true
  await ctx.c(); ctx.r()
  assert.equal(dom.window.document.querySelector('[data-list="events"]').textContent, '[today.unavailable]')
})

test('l’état initial de la page déclare menagesSansDroit à false', () => {
  assert.match(PAGE, /menagesOk: null, menagesSansDroit: false,/)
})

test('le texte existe dans les trois langues, et il ne parle pas de panne', () => {
  for (const l of ['fr', 'en', 'es']) {
    const dico = JSON.parse(fs.readFileSync(path.join(RACINE, `shared/i18n/${l}.json`), 'utf8'))
    assert.ok(dico['today.no_access'], `today.no_access absent en ${l}`)
    assert.notEqual(dico['today.no_access'], dico['today.unavailable'], l)
  }
  const fr = JSON.parse(fs.readFileSync(path.join(RACINE, 'shared/i18n/fr.json'), 'utf8'))
  assert.equal(fr['today.no_access'], 'Vous n’avez pas accès aux arrivées et départs de ce compte')
})
