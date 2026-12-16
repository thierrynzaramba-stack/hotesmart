// tests/page-outil.test.js — le socle commun des PAGES OUTILS (shared/page-outil.js)
// et son bloc de styles dans shared/ui.css.
//
// ⚠ REPRIS DE tests/integration-v5-lot-1.test.js À LA REPRISE DU 15 DÉCEMBRE
// 2026 (docs/specs/spec-integration-v5-lot-2.md, « Reprise »). Les quatre pages
// du lot 1 (serrures, SMS, connexions, abonnement) sont devenues des
// redirections dans main (Réglages V5, étapes 2 et 3) : leurs tests sont partis
// avec elles. Restent ceux qui portent sur ce que les écrans YieldFlow
// emploient encore — le module, sa section de styles, et l'échappement du
// texte riche —, au mot près, sauf la borne de la section (voir `blocOutils`).

const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('fs')
const path = require('path')
const { evaluerModule } = require('./outils/banc-page')

const RACINE = path.join(__dirname, '..')
const lire = (p) => fs.readFileSync(path.join(RACINE, p), 'utf8')
const sansCommentaires = (src) => src
  .replace(/<!--[\s\S]*?-->/g, '')
  .replace(/\/\*[\s\S]*?\*\//g, '')
  .replace(/^\s*\/\/.*$/gm, '')
  .replace(/\s\/\/ .*$/gm, '')

test('LE TEST QUI COMPTE : aucun hexa, aucun emoji dans shared/page-outil.js', () => {
  const src = lire('shared/page-outil.js')
  assert.ok(!/#[0-9A-Fa-f]{6}\b|#[0-9A-Fa-f]{3}\b(?![\w-])/.test(src.replace(/&#\d+;/g, '')), 'couleur en dur')
  assert.ok(!/\p{Extended_Pictographic}/u.test(sansCommentaires(src)), 'emoji')
})

// ⚠ LA SECTION S'ARRÊTE AU PROCHAIN EN-TÊTE DE SECTION, QUEL QU'EN SOIT LE
// TRAIT. L'original ne reconnaissait que « /* ===== » ; à la reprise, la
// section est placée AVANT la page Charges, dont l'en-tête est « /* ═══ » —
// tests/charges-page.test.js lit le DERNIER bloc téléphone de la feuille et
// doit y trouver le sien. Sans cette borne, la section avalait la page
// Charges, et le test rougissait sur des sélecteurs `chg-`.
const UI = lire('shared/ui.css')
const DEBUT_BLOC = UI.indexOf('PAGES OUTILS (intégration V5)')
function blocOutils () {
  assert.ok(DEBUT_BLOC > 0, 'le bloc PAGES OUTILS est absent de shared/ui.css')
  const debut = UI.lastIndexOf('/*', DEBUT_BLOC)
  const finEnTete = UI.indexOf('*/', DEBUT_BLOC) + 2
  const prochain = UI.slice(finEnTete).search(/\/\* (?:=+\s*\n|═{3})/)
  return UI.slice(debut, prochain >= 0 ? finEnTete + prochain : UI.length)
}

test('LE TEST QUI COMPTE : le bloc PAGES OUTILS n habille que des classes `out-`', () => {
  const css = blocOutils().replace(/\/\*[\s\S]*?\*\//g, '')
  const selecteurs = []
  for (const m of css.matchAll(/([^{}@]+)\{[^{}]*\}/g)) {
    for (const s of m[1].split(',')) { const x = s.trim(); if (x && !/^(from|to|\d+%)$/.test(x)) selecteurs.push(x) }
  }
  // Le seuil prouve seulement que la lecture a marché : 28 sélecteurs depuis
  // le second tri (relecture 2, constat 7 ; 35 après le premier, plus de 60
  // avant).
  assert.ok(selecteurs.length >= 24, `trop peu de sélecteurs lus : ${selecteurs.length}`)
  const etrangers = selecteurs.filter(s => !/\.out(-[\w-]+)?\b/.test(s))
  assert.deepEqual(etrangers, [], 'sélecteurs hors `out-` dans le bloc')
  assert.ok(!/#[0-9A-Fa-f]{3,6}\b/.test(css), 'couleur en dur dans le bloc')
})

test('le bloc PAGES OUTILS est placé avant la page Charges (son bloc téléphone reste le dernier de la feuille)', () => {
  assert.ok(DEBUT_BLOC > 0 && DEBUT_BLOC < UI.indexOf('═══ PAGE CHARGES'))
})

test('le pont `.out-pont` ne pose que des ALIAS : aucune couleur inventée', () => {
  const pont = (blocOutils().match(/\.out-pont\s*\{([^}]*)\}/) || [])[1]
  assert.ok(pont, 'le pont .out-pont est absent')
  for (const m of pont.matchAll(/--[\w-]+\s*:\s*([^;]+);/g)) assert.match(m[1].trim(), /^var\(--[\w-]+\)$/, `alias attendu : ${m[0]}`)
})

// ─── Le texte riche : seule protection d'une donnée serveur ────────────────
// `rendreRiche` échappe AVANT de poser ses trois marques (gras, code, liens
// fournis par la page). `monterCoquille` l'applique à toute la page par
// `appliquerRiches` : une marque d'une traduction ne peut pas injecter de
// balise.
test('LE TEST QUI COMPTE (SÉCURITÉ) : rendreRiche échappe tout, et ne pose que gras, code et liens FOURNIS', () => {
  const { JSDOM } = require('jsdom')
  const w = new JSDOM('<!doctype html><body></body>', { runScripts: 'outside-only' }).window
  const { rendreRiche } = evaluerModule(w, 'shared/page-outil.js', {})
  const pieges = [
    '<img src=x onerror=alert(1)>',
    '"><script>alert(1)</script>',
    "**<b onmouseover='x'>gras</b>**",
    '[clic](inconnu) et [clic](js)',
    '`<svg onload=alert(1)>`',
    '[a](lien)" onclick="x'
  ]
  for (const p of pieges) {
    const div = w.document.createElement('div')
    div.innerHTML = rendreRiche(p, { js: 'javascript:alert(1)'.replace('javascript:', '/x?'), lien: 'https://exemple.test/a"b' })
    const balises = [...div.querySelectorAll('*')].map(e => e.tagName.toLowerCase())
    assert.ok(balises.every(b => ['b', 'code', 'a'].includes(b)), `balise inattendue pour ${p} : ${balises.join(',')}`)
    for (const e of div.querySelectorAll('*')) {
      for (const a of e.attributes) assert.ok(['class', 'href', 'target', 'rel'].includes(a.name), `attribut injecté ${a.name} pour ${p}`)
    }
    assert.ok(!div.querySelector('img, script, svg'))
  }
  const ok = w.document.createElement('div')
  ok.innerHTML = rendreRiche('Allez dans **API Keys**, clé `seam_`, voir [la console](seam) ou [rien](absent).', { seam: 'https://console.seam.co' })
  assert.equal(ok.querySelector('b').textContent, 'API Keys')
  assert.equal(ok.querySelector('code').textContent, 'seam_')
  const liens = [...ok.querySelectorAll('a')]
  assert.equal(liens.length, 1, 'un nom de lien inconnu reste du texte')
  assert.equal(liens[0].getAttribute('href'), 'https://console.seam.co')
  assert.equal(liens[0].getAttribute('rel'), 'noopener')
  assert.match(ok.textContent, /ou rien\.$/)
  const interne = w.document.createElement('div')
  interne.innerHTML = rendreRiche('[Marché](m)', { m: '/apps/yield/marche' })
  assert.equal(interne.querySelector('a').getAttribute('target'), null, 'un lien interne reste dans l onglet')
})

// La coquille ne passe plus de section « Outils » au menu ≡ : il l'a perdue
// (Réglages V5, étape 3), et tests/nav-i18n-cles.test.js refuse qu'une page la
// lui rende.
test('LE TEST QUI COMPTE : monterCoquille ne passe aucune section Outils au menu ≡', () => {
  const src = sansCommentaires(lire('shared/page-outil.js'))
  assert.doesNotMatch(src, /\boutils\s*:/)
  assert.doesNotMatch(src, /HSNav\.outils/)
})

// ⚠ LE BANDEAU D'INCITATION NE PARAÎT SUR AUCUN ÉCRAN V5 YIELDFLOW (décision
// de Thierry du 15 décembre 2026, relecture 1 de la reprise, constat 4). Il
// était gardé parce que l'ancienne barre latérale le posait ; aucun autre écran
// V5 ne l'affiche, il n'est pas traduit, et il coûtait trois lectures par
// chargement. Avec lui part la règle qui ouvrait le menu ≡ sous sa hauteur
// (`--bandeau-h`) : sans bandeau, le menu s'ouvre à la place du socle.
const ECRANS_YIELDFLOW = ['apps/yield/marche.html', 'apps/yield/marche-global.html', 'apps/yield/marche-temperature.html', 'apps/yield/comparables.html', 'apps/yield/index.html']
test('LE TEST QUI COMPTE : aucun écran V5 YieldFlow ne charge le bandeau d incitation', () => {
  for (const f of ECRANS_YIELDFLOW) {
    const src = sansCommentaires(lire(f))
    assert.match(src, /\bout-page\b/, `${f} n est plus une page outil`)
    assert.doesNotMatch(src, /onboarding-banner|renderOnboardingBanner/, `${f} charge encore le bandeau`)
  }
  assert.doesNotMatch(blocOutils().replace(/\/\*[\s\S]*?\*\//g, ''), /--bandeau-h/, 'le bloc des pages outils décale encore le menu sous un bandeau absent')
})

// ⚠ AUCUNE CLASSE SANS EMPLOI (tri du 15 décembre 2026, relecture 1 de la
// reprise, constat 5). shared/ui.css est chargée par TOUS les écrans V5 : une
// règle qu'aucun écran n'emploie est payée partout. Chaque classe `out-`
// déclarée dans le bloc doit être EMPLOYÉE par un fichier du front.
// ⚠ EMPLOYÉE, PAS CITÉE (relecture 2, constat 6). La première version
// cherchait le mot n'importe où : une classe citée dans un commentaire
// passait, `.out` ne pouvait jamais manquer (le mot « out » suffisait), et
// un nom construit (`'out-ton--' + type`) rougissait à tort. Désormais :
// commentaires ôtés ; un nom composé (`out-x`) est employé s'il paraît comme
// MOT dans le code, ou si un mot du code finit par `-` et en est le préfixe
// (nom construit, par concaténation ou dans un gabarit) ; un nom simple
// (`out`) seulement s'il paraît DANS un attribut de classe ou un `classList`.
// On ne découpe pas les chaînes une à une : une expression régulière qui
// contient un accent grave (`/`([^`]+)`/`) désaligne tout lecteur de chaînes
// fait main, et le fait en silence.
function emploisDeClasses () {
  const mots = new Set()
  const deClasse = new Set()
  const parcourir = (rel) => {
    for (const e of fs.readdirSync(path.join(RACINE, rel), { withFileTypes: true })) {
      const r = `${rel}/${e.name}`
      if (e.isDirectory()) { parcourir(r); continue }
      if (!/\.(html|js)$/.test(e.name)) continue
      const src = lire(r)
        .replace(/<!--[\s\S]*?-->/g, '')
        .replace(/\/\*[\s\S]*?\*\//g, '')
        .replace(/(^|[^:'"`\\])\/\/[^\n]*/g, '$1')
      for (const m of src.split(/[^\w-]+/)) if (m) mots.add(m)
      for (const m of src.matchAll(/\bclass(?:Name)?\s*[=:]\s*(["'`])([^"'`]*)\1|classList\.\w+\(([^)]*)\)/g)) {
        for (const c of (m[2] ?? m[3]).split(/[^\w-]+/)) if (c) deClasse.add(c)
      }
    }
  }
  for (const d of ['apps', 'pages', 'shared', 'components']) parcourir(d)
  const prefixes = [...mots].filter(m => /^out-[\w-]*-$/.test(m))
  return { mots, deClasse, prefixes }
}

test('LE TEST QUI COMPTE : chaque classe du bloc PAGES OUTILS est employée par un écran', () => {
  const css = blocOutils().replace(/\/\*[\s\S]*?\*\//g, '')
  const classes = [...new Set([...css.matchAll(/\.(out(?:-[\w-]+)?)(?![\w-])/g)].map(m => m[1]))]
  assert.ok(classes.length >= 10, `classes lues : ${classes.join(', ')}`)
  const { mots, deClasse, prefixes } = emploisDeClasses()
  assert.ok(mots.size > 1000, `trop peu de mots lus dans le front : ${mots.size}`)
  const employee = (c) => c.includes('-')
    ? mots.has(c) || prefixes.some(p => c.startsWith(p))
    : deClasse.has(c)
  const orphelines = classes.filter(c => !employee(c))
  assert.deepEqual(orphelines, [], 'classes du bloc qu aucun écran n emploie')
})
