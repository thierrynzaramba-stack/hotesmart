const test = require('node:test')
const assert = require('node:assert')
const fs = require('fs')
const path = require('path')

const RACINE = path.join(__dirname, '..')
const lire = (p) => fs.readFileSync(path.join(RACINE, p), 'utf8')
const NAV = lire('shared/nav.js')
const LANGUES = ['fr', 'en', 'es']
const TRADS = Object.fromEntries(LANGUES.map(c => [c, JSON.parse(lire(`shared/i18n/${c}.json`))]))

// ⚠ LA LISTE EST DERIVEE DE `shared/nav.js`, PAS RECOPIEE. Une liste recopiee
// ne dit rien d'une cle ajoutee demain : elle se contente de garder celles
// qu'on avait en tete le jour ou on l'a ecrite.
const toutes = (re, s = NAV) => [...s.matchAll(re)].map(m => m[1])

const STATIQUES = [
  ...toutes(/data-i18n="([^"$]+)"/g),                            // le texte d'un element
  ...toutes(/data-i18n-attr['"]?\s*[=,]\s*['"]([^'"]+)['"]/g)    // « attribut:cle »
    .map(v => v.split(':').pop()),
  ...toutes(/\bkey:\s*'([^']+)'/g)                               // le tableau des entrees
]
const DYNAMIQUES = toutes(/data-i18n="(\$\{[^}]*\})"/g)
const CLES = [...new Set(STATIQUES)].sort()

// ⚠ LE COMPTE EST L'ASSERTION. Sans lui, un motif d'extraction casse par une
// reecriture de nav.js rendrait une liste VIDE, et un test vert sur rien.
// 15 depuis le 9 decembre 2026 (Reglages V5, etape 3) : la section « Outils »
// part avec ses deux libelles (`nav.tools`, `nav.account_menu`), et
// « Reservation directe » entre avec `nav.direct`. 16 depuis le 20 decembre
// 2026 : le bouton « Aide » de l'en-tete (aide HoteSmart, lot 1), `aide.bouton`.
test('LE TEST QUI COMPTE : shared/nav.js porte 16 cles, et les voici', () => {
  assert.equal(CLES.length, 16, `cles lues : ${CLES.join(', ')}`)
  assert.deepEqual(CLES, [
    'aide.bouton', 'nav.account', 'nav.account_mine', 'nav.account_shared',
    'nav.calendar', 'nav.charges', 'nav.cleaning', 'nav.direct', 'nav.help', 'nav.language', 'nav.logout',
    'nav.messages', 'nav.properties', 'nav.reviews', 'nav.settings', 'nav.today'
  ])
})

test('LE TEST QUI COMPTE : les 16 cles existent dans les TROIS langues', () => {
  for (const code of LANGUES) {
    const manquantes = CLES.filter(k => !(k in TRADS[code]))
    assert.deepEqual(manquantes, [], `${code}.json`)
  }
})

test('aucune des 16 n est traduite par une chaine vide', () => {
  for (const code of LANGUES) {
    for (const k of CLES) {
      assert.ok(String(TRADS[code][k]).trim().length > 0, `${code}.json : ${k} est vide`)
    }
  }
})

// ⚠ UNE EXEMPTION SE COMPTE, ELLE NE SE DECRIT PAS. Une seule expression est
// interpolee dans un `data-i18n` depuis le 9 decembre 2026 : celle du tableau
// des entrees. `${esc(o.key)}`, celle de la section « Outils », est partie avec
// elle.
test('LE TEST QUI COMPTE : exactement une cle interpolee, et c est celle-la', () => {
  assert.deepEqual([...new Set(DYNAMIQUES)].sort(), ['${n.key}'])
  assert.equal(DYNAMIQUES.length, 2)   // `${n.key}` sort deux fois : ordinateur et telephone
})

// ⚠ CONSTAT DE LA REVUE, ET IL ETAIT JUSTE. Mes deux filets laissaient passer
// la forme MIXTE — `data-i18n="nav.help_${variante}"` : le filet statique
// refuse tout ce qui porte un `$`, le filet dynamique exige que la valeur soit
// ENTIEREMENT une interpolation. Une telle cle n'entrait dans aucun compte, et
// les deux assertions ci-dessus ne bougeaient pas. Mesure : la cle
// `nav.inexistante_${suffixe}` inseree dans nav.js laissait ce fichier A 6/6,
// et tests/aujourdhui.test.js a 28/28. Ce n'est pas une forme theorique :
// pages/menages.html en livre deja cinq.
//
// La somme est le filet qui ne peut pas avoir de trou : tout `data-i18n="` du
// fichier doit tomber dans l'un des deux comptes, et rien d'autre.
test('LE TEST QUI COMPTE : tout `data-i18n` tombe dans un des deux comptes', () => {
  const poses = (NAV.match(/data-i18n="/g) || []).length
  const statiques = toutes(/data-i18n="([^"$]+)"/g).length
  assert.equal(poses, statiques + DYNAMIQUES.length,
    `${poses} data-i18n poses, ${statiques} statiques + ${DYNAMIQUES.length} interpoles comptes : une forme MIXTE echappe aux deux`)
  // 13 depuis le 10 novembre 2026 : l'entree « Charges » du menu (compte de
  // charges, lot 3). 11 depuis le 9 decembre 2026 : la section « Outils » part
  // avec ses trois `data-i18n`, « Reservation directe » en apporte un. 12 depuis
  // le 20 decembre 2026 : le libelle du bouton « Aide », et son aria-label.
  assert.equal(poses, 12)
  assert.equal((NAV.match(/data-i18n-attr/g) || []).length, 3)
})

// et aucune des 16 ne doit porter la trace d'une interpolation
test('les 16 cles ont la forme d une cle, pas d un gabarit', () => {
  for (const k of CLES) assert.match(k, /^[\w.]+$/, `cle suspecte : ${k}`)
})

// ⚠ LA SECTION « OUTILS » EST RETIREE (Reglages V5, etape 3 ; spec §15.1), et
// sa disparition se tient sur les DEUX bouts : `nav.js` ne sait plus la rendre,
// et aucune page ne la lui passe. La decouverte des pages reste celle d'avant
// (pages/ et apps/ parcourues, rien de recopie) : une page qui la
// reintroduirait rougit ici.
const PAGES_OUTILS = (function () {
  const trouves = []
  const parcourir = (rel) => {
    for (const e of fs.readdirSync(path.join(RACINE, rel), { withFileTypes: true })) {
      const sous = `${rel}/${e.name}`
      if (e.isDirectory()) { parcourir(sous); continue }
      if (!/\.html$/.test(e.name)) continue
      if (/\boutils:\s*\[/.test(lire(sous))) trouves.push(sous)
    }
  }
  parcourir('pages'); parcourir('apps')
  return trouves.sort()
})()

test('LE TEST QUI COMPTE : plus aucune section « Outils », ni dans nav.js ni chez un appelant', () => {
  assert.deepEqual(PAGES_OUTILS, [])
  assert.ok(!/options\.outils/.test(NAV), 'nav.js lit encore options.outils')
  for (const code of LANGUES) {
    const restes = Object.keys(TRADS[code]).filter(k => /^nav\.(tools?|tool_|account_menu)/.test(k))
    assert.deepEqual(restes, [], `${code}.json garde des cles de la section Outils`)
  }
})

// « Reservation directe » : titulaire seul, comme l'app (Q4). Le drapeau vaut
// par defaut celui des Reglages, sur le modele des Charges : les douze appels
// de `renderMenu` passent `reglages: estTitulaire()`.
test('Reservation directe : une entree a elle, sous le drapeau du titulaire', () => {
  assert.match(NAV, /if \(options\.directe \?\? options\.reglages\) parts\.push\(`<a class="menu__item" href="\/apps\/reservation-directe">/)
})

// `nav.account` est passee de DEUX facons : en texte et en aria-label. Si la
// seconde disparaissait, le selecteur de compte perdrait son nom accessible
// sans que la premiere s'en apercoive.
test('le selecteur de compte garde son aria-label', () => {
  assert.match(NAV, /data-i18n-attr="aria-label:nav\.account"/)
  assert.match(NAV, /data-i18n-attr['"]?\s*[=,]\s*'aria-label:nav\.language'/)
})
