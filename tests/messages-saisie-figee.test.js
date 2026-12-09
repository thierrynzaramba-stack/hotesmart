// tests/messages-saisie-figee.test.js
//
// Demande de Thierry du 9 décembre 2026 : sur ordinateur, la zone de saisie de
// Messages était « tout en bas de page » — un long fil allongeait toute la page
// (mesuré en production : 3 634 px pour un écran de 730). Elle doit rester en
// bas de l'ÉCRAN. Spec : docs/specs/spec-messages-saisie-figee.md.
//
// Ce test tient les pièces qui, ENSEMBLE, figent la saisie : la page en colonne
// de la hauteur de l'écran sur ordinateur, la grille qui prend ce qui reste
// sous la barre du haut (JAMAIS une constante : la barre passe sur deux ou
// trois lignes), les deux colonnes qui défilent chacune chez elle, et
// l'ouverture d'un fil qui descend au dernier message APRÈS avoir montré la
// saisie.
//
// Les règles se lisent par DÉCLARATION (propriété → valeur), pas au texte :
// une écriture équivalente (espaces, `0px`, `width >= 900px`) reste verte.

const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

const lire = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8')
const CSS = lire('shared/ui.css').replace(/\/\*[\s\S]*?\*\//g, '')
const HTML = lire('pages/messages.html')

// Les blocs `@media (...) { ... }` de premier niveau, avec leur condition.
function blocsMedia (css) {
  const blocs = []
  const re = /@media\s*([^{]+)\{/g
  let m
  while ((m = re.exec(css))) {
    let prof = 1, i = re.lastIndex
    while (i < css.length && prof > 0) { if (css[i] === '{') prof++; else if (css[i] === '}') prof--; i++ }
    blocs.push({ condition: m[1].trim(), corps: css.slice(re.lastIndex, i - 1), debut: m.index, fin: i })
    re.lastIndex = i
  }
  return blocs
}
const MEDIA = blocsMedia(CSS)
const ordinateur = MEDIA.filter(b => /min-width:\s*900px|width\s*>=\s*900px/.test(b.condition)).map(b => b.corps).join('\n')
const telephone = MEDIA.filter(b => /max-width:\s*899px|width\s*<\s*900px/.test(b.condition)).map(b => b.corps).join('\n')
let horsMedia = CSS
for (const b of [...MEDIA].reverse()) horsMedia = horsMedia.slice(0, b.debut) + horsMedia.slice(b.fin)

// Toutes les déclarations des règles dont le sélecteur est EXACTEMENT `sel`.
function declarations (corps, sel) {
  const out = {}
  const re = /([^{}]+)\{([^{}]*)\}/g
  let m
  while ((m = re.exec(corps))) {
    const sels = m[1].split(',').map(s => s.trim().replace(/\s+/g, ' '))
    if (!sels.includes(sel)) continue
    for (const d of m[2].split(';')) {
      const i = d.indexOf(':')
      if (i < 0) continue
      const prop = d.slice(0, i).trim().toLowerCase()
      const val = d.slice(i + 1).trim().replace(/\s+/g, ' ')
      ;(out[prop] = out[prop] || []).push(val)
    }
  }
  return out
}

test('LE TEST QUI COMPTE : sur ordinateur, la page Messages est une colonne de la hauteur de l\'écran', () => {
  assert.match(HTML, /<body[^>]*\bclass="[^"]*\bpage-messages\b/, 'le body de la page doit porter la classe page-messages')
  const body = declarations(ordinateur, 'body.page-messages')
  assert.deepEqual(body.display, ['flex'])
  assert.deepEqual(body['flex-direction'], ['column'])
  assert.ok((body.height || []).some(v => /^100d?vh$/.test(v)), 'la page doit faire la hauteur de l\'écran')
})

test('la grille prend CE QUI RESTE sous la barre du haut — jamais une hauteur constante', () => {
  const g = declarations(ordinateur, '.msg-layout')
  assert.ok((g.flex || []).some(v => /^1( |$)/.test(v)), 'la grille doit s\'étirer dans la colonne')
  assert.ok((g['min-height'] || []).some(v => /^0(px)?$/.test(v)), 'sans min-height: 0, la grille grandit avec le fil')
  assert.ok((g['grid-template-rows'] || []).some(v => /^minmax\(0(px)?, ?1fr\)$/.test(v)), 'sans rangée bornée, le fil allonge la grille')
  // Constat 1 de la review : la barre du haut fait 81, 141 ou 191 px selon la
  // largeur et la langue — une soustraction fixe met la saisie sous l'écran.
  for (const v of [...(g.height || []), ...(g['max-height'] || [])]) {
    assert.ok(!/calc\(\s*100d?vh\s*-/.test(v), `hauteur constante interdite : ${v}`)
  }
})

test('les deux colonnes défilent chacune chez elle', () => {
  assert.ok((declarations(CSS, '.msg-fil__deroule')['overflow-y'] || []).includes('auto'))
  assert.ok((declarations(CSS, '.msg-deroule')['overflow-y'] || []).includes('auto'))
})

test('le téléphone n\'est pas touché : aucune hauteur imposée hors de l\'ordinateur, fil plein écran', () => {
  // Hors de toute media query, la règle vaut AUSSI pour le téléphone.
  assert.equal(declarations(horsMedia, '.msg-layout').height, undefined, 'une hauteur hors media query atteindrait le téléphone')
  assert.deepEqual(declarations(horsMedia, 'body.page-messages'), {}, 'la colonne de la page ne vaut que pour l\'ordinateur')
  assert.equal(declarations(telephone, '.msg-layout').height, undefined)
  const fil = declarations(telephone, 'body[data-fil] .msg-fil')
  assert.deepEqual(fil.position, ['fixed'])
  assert.deepEqual(fil.inset, ['0'])
})

test('l\'ouverture d\'un fil descend au dernier message APRÈS avoir montré la saisie', () => {
  const debut = HTML.indexOf('function renderFil ()')
  assert.ok(debut > 0)
  const suite = HTML.slice(debut + 1).search(/\n(async )?function /)
  const corps = HTML.slice(debut, debut + 1 + suite)
  const descente = 'deroule.scrollTop = deroule.scrollHeight'
  const n = corps.split(descente).length - 1
  assert.equal(n, 1, `renderFil doit descendre UNE fois (trouvé ${n})`)
  const ici = corps.indexOf(descente)
  // Constat 2 de la review : descendre avant que la saisie et l'état de l'IA
  // ne s'affichent laissait le dernier message coupé d'environ 70 px.
  assert.ok(ici > corps.indexOf('saisie.hidden ='), 'la descente doit suivre l\'affichage de la saisie')
  assert.ok(ici > corps.lastIndexOf('peindreSaisieIA()'), 'la descente doit suivre l\'état de l\'IA')
})
