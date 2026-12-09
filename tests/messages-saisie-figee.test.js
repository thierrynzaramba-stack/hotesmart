// tests/messages-saisie-figee.test.js
//
// Demande de Thierry du 9 décembre 2026 : sur ordinateur, la zone de saisie de
// Messages était « tout en bas de page » — un long fil allongeait toute la page
// (mesuré en production : 3 634 px pour un écran de 730). Elle doit rester en
// bas de l'ÉCRAN. Spec : docs/specs/spec-messages-saisie-figee.md.
//
// Ce test tient les trois pièces qui, ENSEMBLE, figent la saisie : la page
// bornée à la hauteur de l'écran sur ordinateur, les deux colonnes qui défilent
// chacune chez elle, et l'ouverture d'un fil qui descend au dernier message.

const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

const lire = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8')
const sansCommentaires = s => s.replace(/\/\*[\s\S]*?\*\//g, '')

// Les blocs `@media (...) { ... }` de premier niveau, avec leur condition.
function blocsMedia (css) {
  const blocs = []
  const re = /@media\s*([^{]+)\{/g
  let m
  while ((m = re.exec(css))) {
    let prof = 1, i = re.lastIndex
    while (i < css.length && prof > 0) { if (css[i] === '{') prof++; else if (css[i] === '}') prof--; i++ }
    blocs.push({ condition: m[1].trim(), corps: css.slice(re.lastIndex, i - 1) })
    re.lastIndex = i
  }
  return blocs
}
const regle = (corps, selecteur) => {
  const m = corps.match(new RegExp(selecteur.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\s*\\{([^}]*)\\}'))
  return m ? m[1] : null
}

test('LE TEST QUI COMPTE : sur ordinateur, la page Messages tient dans l\'écran (la saisie reste en bas)', () => {
  const css = sansCommentaires(lire('shared/ui.css'))
  const ordinateur = blocsMedia(css).filter(b => /min-width:\s*900px/.test(b.condition))
  const r = ordinateur.map(b => regle(b.corps, '.msg-layout')).find(Boolean)
  assert.ok(r, 'aucune règle .msg-layout pour l\'ordinateur : un long fil allonge toute la page')
  assert.match(r, /(^|;)\s*height:\s*calc\(100vh - 81px\)/, 'une hauteur MINIMALE laisse la page grandir')
  assert.match(r, /grid-template-rows:\s*minmax\(0,\s*1fr\)/, 'sans rangée bornée, la grille grandit avec le fil')
})

test('les deux colonnes défilent chacune chez elle, et le téléphone n\'est pas touché', () => {
  const css = sansCommentaires(lire('shared/ui.css'))
  assert.match(css, /\.msg-fil__deroule\s*\{[^}]*overflow-y:\s*auto/)
  assert.match(css, /\.msg-deroule\s*\{[^}]*overflow-y:\s*auto/)
  // Le téléphone garde son fil plein écran, saisie en bas (inchangé).
  const tel = blocsMedia(css).filter(b => /max-width:\s*899px/.test(b.condition)).map(b => b.corps).join('\n')
  assert.match(tel, /body\[data-fil\] \.msg-fil\s*\{[^}]*position:\s*fixed;\s*inset:\s*0/)
  assert.ok(!/\.msg-layout\s*\{[^}]*height:\s*calc/.test(tel), 'la hauteur fixée ne vaut que pour l\'ordinateur')
})

test('l\'ouverture d\'un fil descend au dernier message, dans sa colonne', () => {
  const html = lire('pages/messages.html')
  assert.ok(html.includes('deroule.scrollTop = deroule.scrollHeight'))
})
