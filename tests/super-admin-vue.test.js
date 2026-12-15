// tests/super-admin-vue.test.js — le rendu de la liste des comptes du super
// admin (shared/admin-comptes-vue.js), lot 2 « téléphone ».
// Spec : docs/specs/spec-super-admin.md §8.
//
// ⚠ CE QUE CES TESTS GARDENT :
//  1. la CARTE (téléphone) porte les mêmes informations que la LIGNE
//     (ordinateur), avec les mêmes règles : « — » pour une lecture en échec,
//     « Jamais » pour un fait, « indisponible » pour un CA illisible — jamais 0 ;
//  2. rien de ce qui vient d'un hôte n'entre en HTML (rendu dans un vrai DOM) ;
//  3. la page choisit le rendu par la largeur, et ne cite pas son adresse dans
//     le module servi.
//
// Le module est exécuté dans un `vm`, ses `export` retirés — le VRAI code.

const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')
const { JSDOM } = require('jsdom')

const racine = path.join(__dirname, '..')
const SOURCE = fs.readFileSync(path.join(racine, 'shared/admin-comptes-vue.js'), 'utf8')
const PAGE = fs.readFileSync(path.join(racine, 'pages/admin-rur5dlryc0.html'), 'utf8')

function charger () {
  const sandbox = { Date, Number, String, Intl, console }
  const corps = SOURCE.replace(/^export (async function|function|const|let)/gm, '$1')
  vm.createContext(sandbox)
  new vm.Script(`${corps}\n;globalThis.__v = { ligneTableau, carte, piedTableau, resumeCartes, totaux }`).runInContext(sandbox)
  return sandbox.__v
}

const COMPTE = {
  id: '76dd9e9e-ec14-429f-a806-0deacb5f01e4',
  email: 'a@exemple.test', fondateur: 'Jean Exemple', contact: '0611111111',
  cree_le: '2026-11-03T10:00:00Z', derniere_connexion: '2026-12-12T08:00:00Z', connexion_connue: true,
  biens: 2, biens_archives: 1, canaux: ['airbnb', 'booking'], ca_cents: 645000, ca_partiel: true
}

// Le texte visible d'un fragment, dans un vrai DOM.
function texte (html, conteneur = 'div') {
  const dom = new JSDOM(`<!doctype html><table><tbody id="t"></tbody></table><div id="d"></div>`)
  const cible = dom.window.document.getElementById(conteneur === 'tr' ? 't' : 'd')
  cible.innerHTML = html
  return { el: cible, txt: cible.textContent.replace(/\s+/g, ' ').trim(), doc: dom.window.document }
}

test('la carte porte les MÊMES informations que la ligne du tableau', () => {
  const v = charger()
  const ligne = texte(v.ligneTableau(COMPTE), 'tr').txt
  const carte = texte(v.carte(COMPTE, 2026)).txt
  for (const attendu of ['a@exemple.test', 'Jean Exemple', '0611111111', '+ 1 archivé', 'Airbnb', 'Booking', '76dd…01e4', '*']) {
    assert.ok(ligne.includes(attendu), `ligne : ${attendu}`)
    assert.ok(carte.includes(attendu), `carte : ${attendu}`)
  }
  // Les formats viennent de la même fonction : même date, même montant.
  for (const motif of [/3 nov\. 2026/, /12 déc\. 2026/, /6\s?450\s?€/]) {
    assert.match(ligne, motif)
    assert.match(carte, motif)
  }
  assert.match(carte, /CA 2026/)
})

test('la carte : un bouton « Voir le compte » qui porte l’identifiant ENTIER, et le téléphone cliquable', () => {
  const v = charger()
  const { el } = texte(v.carte(COMPTE, 2026))
  const b = el.querySelector('button[data-voir]')
  assert.equal(b.getAttribute('data-voir'), COMPTE.id)
  assert.match(b.textContent, /Voir le compte/)
  assert.equal(el.querySelector('a[href^="tel:"]').getAttribute('href'), 'tel:0611111111')
})

test('null n’est jamais 0 : CA illisible, connexion inconnue, canaux illisibles', () => {
  const v = charger()
  const c = { ...COMPTE, ca_cents: null, ca_partiel: false, connexion_connue: false, derniere_connexion: null, canaux: null }
  for (const html of [v.carte(c, 2026), v.ligneTableau(c)]) {
    const t = texte(html, html.startsWith('<tr') ? 'tr' : 'div').txt
    assert.match(t, /indisponible/)
    assert.doesNotMatch(t, /\b0 €/, 'un CA illisible ne se lit pas zéro')
    assert.doesNotMatch(t, /Jamais/, 'une connexion inconnue ne se lit pas « jamais »')
    assert.doesNotMatch(t, /Aucun/, 'des canaux illisibles ne se lisent pas « aucun »')
  }
  // Le FAIT, dans les DEUX vues (constat 2 de la review).
  const fait = { ...COMPTE, derniere_connexion: null, canaux: [] }
  for (const [html, cont] of [[v.carte(fait, 2026), 'div'], [v.ligneTableau(fait), 'tr']]) {
    const t = texte(html, cont).txt
    assert.match(t, /Jamais/)
    assert.match(t, /Aucun/)
  }
  // Une date illisible donne « — », jamais une case vide (constat 3).
  for (const [html, cont] of [[v.carte({ ...COMPTE, cree_le: 'pas-une-date', derniere_connexion: 'pas-une-date' }, 2026), 'div'],
    [v.ligneTableau({ ...COMPTE, cree_le: 'pas-une-date', derniere_connexion: 'pas-une-date' }), 'tr']]) {
    const { el } = texte(html, cont)
    const cases = cont === 'tr' ? [...el.querySelectorAll('td')].slice(3, 5) : [...el.querySelectorAll('dd')].slice(2, 4)
    for (const c of cases) assert.equal(c.textContent.trim(), '—')
  }
})

test('les totaux : un CA illisible donne « au moins », jamais une somme présentée comme complète', () => {
  const v = charger()
  const r = v.resumeCartes([COMPTE, { ...COMPTE, ca_cents: null, biens: 3 }])
  assert.match(r, /^2 comptes · 5 biens · CA au moins 6\s?450\s?€$/)
  const pied = texte(v.piedTableau([COMPTE]), 'tr').txt
  assert.match(pied, /1 compte/)
  assert.doesNotMatch(pied, /au moins/)
})

test('rien de ce qui vient d’un hôte n’entre en HTML (carte et ligne, dans un vrai DOM)', () => {
  const v = charger()
  const piege = '<img src=x onerror=alert(1)>'
  const c = {
    ...COMPTE, id: '"><img src=x>', email: piege, fondateur: piege, contact: '"><b>x</b>',
    canaux: [piege]
  }
  for (const [html, cont] of [[v.carte(c, '<b>2026</b>'), 'div'], [v.ligneTableau(c), 'tr']]) {
    const { el, txt } = texte(html, cont)
    assert.equal(el.querySelectorAll('img').length, 0, 'aucune image injectée')
    assert.equal(el.querySelectorAll('b').length, 0, 'aucune balise injectée')
    assert.ok(txt.includes('<img src=x onerror=alert(1)>'), 'le texte est affiché tel quel')
    assert.equal(el.querySelector('button[data-voir]').getAttribute('data-voir'), c.id)
  }
})

test('la page : les deux rendus, le tableau masqué sous 1 200 px au profit des cartes', () => {
  assert.match(PAGE, /import \{[^}]*ligneTableau[^}]*carte[^}]*\} from '\/shared\/admin-comptes-vue\.js'/)
  const media = PAGE.match(/@media \(max-width: 1199px\) \{([\s\S]*?)\n  \}/)
  assert.ok(media, 'une règle pour le téléphone')
  assert.match(media[1], /\.adm-table-wrap \{ display: none; \}/)
  assert.match(media[1], /\.adm-cartes \{ display: flex; \}/)
  assert.match(PAGE, /\.adm-cartes \{ display: none;/, 'sur ordinateur, les cartes ne se voient pas')
  // Un seul écouteur pour « Voir », sur le conteneur des DEUX rendus.
  assert.match(PAGE, /\$\('vue'\)\.addEventListener\('click'/)
  // Plus de rendu recopié dans la page.
  assert.doesNotMatch(PAGE, /function ligne \(/)
  assert.doesNotMatch(PAGE, /const echapper =/)
})

test('la page, dans un vrai DOM : les DEUX rendus sont dans le conteneur que « Voir » écoute et que le chargement révèle', () => {
  // Constat 1 de la review : les expressions régulières ne voyaient pas des
  // cartes sorties du conteneur `vue` (« Voir » muet, cartes jamais révélées).
  const dom = new JSDOM(PAGE)
  const d = dom.window.document
  const vue = d.querySelector('[data-bind="vue"]')
  assert.ok(vue && vue.hasAttribute('hidden'), 'le conteneur commence masqué')
  for (const b of ['lignes', 'pied', 'cartes', 'resume']) {
    assert.ok(vue.contains(d.querySelector(`[data-bind="${b}"]`)), `${b} est dans le conteneur`)
  }
  // Le script peint les deux rendus et révèle le conteneur.
  const script = [...d.querySelectorAll('script[type="module"]')].map(s => s.textContent).join('\n')
  for (const motif of [/\$\('lignes'\)\.innerHTML = /, /\$\('cartes'\)\.innerHTML = /, /\$\('resume'\)\.innerHTML = /, /\$\('vue'\)\.hidden = false/]) {
    assert.match(script, motif)
  }
})

test('D3 : le module servi ne cite pas l’adresse de la page admin', () => {
  assert.doesNotMatch(SOURCE, /rur5dlryc0/)
})
