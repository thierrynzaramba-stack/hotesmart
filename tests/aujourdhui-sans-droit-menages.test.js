// Accueil (pages/aujourdhui.html) : un membre SANS le droit Ménages ne lit plus
// « Lecture impossible, rechargez la page » dans le bloc des arrivées et départs
// du jour, mais un message d'accès (décision de Thierry, 17 décembre 2026).
// Une vraie panne, elle, garde « Lecture impossible ».
//
// On exécute la VRAIE chaîne de la page — `appel` (et `refermerLaSession`),
// `chargerReservations`, `renderEvenements` —, avec un faux `fetch` qui rend un
// statut HTTP : c'est `appel` qui fabrique l'erreur et son statut, pas le test
// (règle 22 de REVIEW.md). Une copie des fonctions resterait verte le jour où
// la page perdrait la règle.
'use strict'
const test = require('node:test')
const assert = require('node:assert')
const fs = require('fs')
const path = require('path')
const vm = require('vm')
const { JSDOM } = require('jsdom')

const RACINE = path.join(__dirname, '..')
const PAGE = fs.readFileSync(path.join(RACINE, 'pages/aujourdhui.html'), 'utf8')
const dico = l => JSON.parse(fs.readFileSync(path.join(RACINE, `shared/i18n/${l}.json`), 'utf8'))

function fonction (motif, nom) {
  const m = PAGE.match(motif)
  assert.ok(m, `${nom} introuvable dans pages/aujourdhui.html : la fonction a changé de forme`)
  return m[0]
}
const APPEL = fonction(/async function appel \(chemin\) \{[\s\S]*?\n\}/, 'appel')
const REFERMER = fonction(/function refermerLaSession \(\) \{[\s\S]*?\n\}/, 'refermerLaSession')
const CHARGER = fonction(/async function chargerReservations \(\) \{[\s\S]*?\n\}/, 'chargerReservations')
const RENDRE = fonction(/function renderEvenements \(\) \{[\s\S]*?\n\}/, 'renderEvenements')

// Rejoue la page.
//   droit   : ce que répond `peutLire('menages')` dans le navigateur ;
//   statut  : le statut HTTP de `/api/menages` (ou `fetchLeve` : panne réseau) ;
//   ecran   : la réponse de l'appel d'écran (`undefined` = il a échoué).
// Le texte rendu passe par le VRAI dictionnaire français.
async function rejouer ({ droit = true, statut = 200, fetchLeve = false, ecran = { refuses: [] } }) {
  const fr = dico('fr')
  const dom = new JSDOM('<div data-list="events"></div>')
  const appels = []
  const sorties = []
  const ctx = {
    document: dom.window.document,
    $: s => dom.window.document.querySelector(s),
    esc: s => String(s == null ? '' : s),
    t: k => { assert.ok(fr[k], `clé absente du dictionnaire : ${k}`); return fr[k] },
    icone: () => '', aPlat: () => {}, evenements: () => [],
    logger: { error: () => {} }, console: { error: () => {} },
    R: { ajouterJours: j => j },
    peutLire: d => d === 'menages' ? droit : true,
    supabase: { auth: { getSession: async () => ({ data: { session: { access_token: 'jeton' } }, error: null }) } },
    estPanneReseau: () => false,
    enteteCompte: () => ({}),
    signOut: () => { sorties.push('signOut') },
    fetch: async (chemin) => {
      appels.push(chemin)
      if (fetchLeve) throw new TypeError('Failed to fetch')
      return { ok: statut >= 200 && statut < 300, status: statut, json: async () => ({ error: 'x', bookings: [], menages: [], prestataires: [] }) }
    },
    etat: { aujourdHui: '2026-12-17', menagesOk: null, menagesSansDroit: false, ecran }
  }
  vm.createContext(ctx)
  vm.runInContext(`let sessionPerdue = false\n${APPEL}\n${REFERMER}\n${CHARGER}\n${RENDRE}\n`
    + 'this.charger = chargerReservations; this.rendre = renderEvenements', ctx)
  await ctx.charger()
  ctx.rendre()
  return { texte: dom.window.document.querySelector('[data-list="events"]').textContent.trim(), appels, sorties }
}

const ACCES = 'Vous n’avez pas accès aux arrivées et départs de ce compte'
const PANNE = 'Lecture impossible, rechargez la page'

test('sans le droit Ménages, refus dit par le serveur : message d’accès, et aucun appel', async () => {
  const r = await rejouer({ droit: false, ecran: { refuses: ['menages'] } })
  assert.equal(r.texte, ACCES)
  assert.deepEqual(r.appels, [], 'la page ne doit pas appeler /api/menages sans le droit')
})

test('un 403 de /api/menages est un refus d’accès, sans fermer la session', async () => {
  const r = await rejouer({ statut: 403 })
  assert.equal(r.texte, ACCES)
  assert.deepEqual(r.sorties, [], 'un refus de droit ne doit pas déconnecter')
})

test('une vraie panne garde « Lecture impossible » (404, 500, 503, réseau)', async () => {
  for (const statut of [404, 500, 503]) {
    assert.equal((await rejouer({ statut })).texte, PANNE, `statut ${statut}`)
  }
  assert.equal((await rejouer({ fetchLeve: true })).texte, PANNE, 'fetch qui lève')
})

test('une session perdue (401) n’est pas un refus de droit : la session se referme', async () => {
  const r = await rejouer({ statut: 401 })
  assert.equal(r.texte, PANNE)
  assert.deepEqual(r.sorties, ['signOut'])
})

test('des droits ILLISIBLES ne se disent pas « pas d’accès » : le serveur n’a rien refusé', async () => {
  // `chargerPermissions` retombe sur « aucun droit » quand il ne peut pas lire :
  // `peutLire` répond faux, mais l'appel d'écran ne refuse pas `menages`.
  const r = await rejouer({ droit: false, ecran: { refuses: [] } })
  assert.equal(r.texte, PANNE)
})

test('sans droit lu dans le navigateur et sans appel d’écran, on ne conclut pas au refus', async () => {
  const r = await rejouer({ droit: false, ecran: undefined })
  assert.equal(r.texte, PANNE)
})

test('avec le droit et une lecture réussie, ni refus ni panne', async () => {
  const r = await rejouer({ statut: 200 })
  assert.equal(r.texte, dico('fr')['today.empty'])
})

test('le texte existe dans les trois langues, au mot près', () => {
  const attendu = {
    fr: ACCES,
    en: 'You don’t have access to this account’s arrivals and departures',
    es: 'No tiene acceso a las llegadas y salidas de esta cuenta'
  }
  for (const [l, texte] of Object.entries(attendu)) assert.equal(dico(l)['today.no_access'], texte, l)
})

// ─── « A valider » : une liste INCOMPLETE ne dit pas « Rien a valider » ──────
//
// Pour un membre sans `menages`, l'endpoint d'ecran complete le depart des
// taches depuis le coeur. S'il n'a pas pu tout lire, il le nomme
// (`taches_sejours` dans `indisponibles` ou `tronquees`) : le compte se dit
// alors « N+ », et la liste vide devient une lecture impossible — jamais le
// fait « Rien a valider ».
const PLAFONNEES = fonction(/function tachesPlafonnees \(\) \{[\s\S]*?\n\}/, 'tachesPlafonnees')
const INCOMPLETS = fonction(/function sejoursDesTachesIncomplets \(\) \{[\s\S]*?\n\}/, 'sejoursDesTachesIncomplets')
const RENDRE_TACHES = fonction(/function renderTaches \(\) \{[\s\S]*?\n\}/, 'renderTaches')

function rendreTaches ({ ecran, visibles }) {
  const fr = dico('fr')
  const dom = new JSDOM('<section data-bind="validate-section"></section><a data-bind="validate-mobile"></a>'
    + '<span data-bind="validate-count"></span><div data-list="pending"></div>')
  const ctx = {
    $: s => dom.window.document.querySelector(s),
    esc: s => String(s == null ? '' : s),
    t: (k, v = {}) => { assert.ok(fr[k], `clé absente du dictionnaire : ${k}`); return fr[k].replace(/\{(\w+)\}/g, (_, x) => v[x]) },
    I18n: { num: n => String(n) },
    tachesVisibles: () => visibles,
    carteTache: x => ({ titre: x.id, texte: '', href: '#' }),
    etat: { tachesOk: true, ecran }
  }
  vm.createContext(ctx)
  vm.runInContext(`${PLAFONNEES}\n${INCOMPLETS}\n${RENDRE_TACHES}\nthis.rendre = renderTaches`, ctx)
  ctx.rendre()
  const d = dom.window.document
  return { compte: d.querySelector('[data-bind="validate-count"]').textContent, liste: d.querySelector('[data-list="pending"]').textContent.trim() }
}

test('« A valider » vide mais INCOMPLET : lecture impossible, pas « Rien à valider »', () => {
  for (const ecran of [{ indisponibles: ['taches_sejours'], tronquees: [] }, { indisponibles: [], tronquees: ['taches_sejours'] }]) {
    const r = rendreTaches({ ecran, visibles: [] })
    assert.equal(r.liste, 'Lecture impossible, rechargez la page', JSON.stringify(ecran))
  }
})

test('« A valider » non vide mais INCOMPLET : le compte se dit « N+ »', () => {
  const r = rendreTaches({ ecran: { indisponibles: ['taches_sejours'], tronquees: [] }, visibles: [{ id: 'A' }, { id: 'B' }] })
  assert.equal(r.compte, '2+')
})

test('non-regression : une liste COMPLETE garde « Rien à valider » et son compte exact', () => {
  assert.equal(rendreTaches({ ecran: { indisponibles: [], tronquees: [] }, visibles: [] }).liste, dico('fr')['validate.empty'])
  assert.equal(rendreTaches({ ecran: { indisponibles: [], tronquees: [] }, visibles: [{ id: 'A' }, { id: 'B' }] }).compte, '2')
  // Le plafond de 200 taches garde son « + », sans devenir une lecture impossible.
  const plafond = rendreTaches({ ecran: { indisponibles: [], tronquees: ['taches'] }, visibles: [] })
  assert.equal(plafond.liste, dico('fr')['validate.empty'])
})

test('le texte de la liste incomplète existe dans les trois langues', () => {
  for (const l of ['fr', 'en', 'es']) assert.equal(dico(l)['validate.unavailable'], dico(l)['today.unavailable'], l)
})
