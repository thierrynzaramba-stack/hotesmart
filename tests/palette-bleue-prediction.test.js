// tests/palette-bleue-prediction.test.js — LA PREDICTION DE PRIX A COTE DES NIVEAUX BLEUS
// (docs/specs/spec-palette-niveaux-bleue.md §1 et §4).
//
// Decision de Thierry du 30 novembre 2026, sur une proposition dessinee : les
// niveaux passent en bleu acier, donc ce qui etait DEJA bleu sur la Prediction
// de prix se confondrait avec eux — la barre de sejour (#4A7FA8, entre les
// niveaux 3 et 4), la ligne « pas encore ouverte » (#B5C9DA, a cote du niveau 2),
// la legende « a vendre » (qui empruntait --niveau-2). Reponse : « ok » a
// sejour a l'encre, « pas encore ouverte » en gris pointille, « a vendre » en
// gris neutre.
//
// ⚠ ON TESTE LA REGLE, PAS SEULEMENT LES VALEURS : aucun sejour, aucun etat de
// nuit, aucune entree de legende ne prend une couleur dans la bande des
// niveaux (teinte 190-230°, saturation > 8 %). Une valeur neuve, bleutee, qui
// arriverait demain rougit ici sans que personne ait pense a l'ecrire.

const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

const PRIX = fs.readFileSync(path.join(__dirname, '..', 'apps/yield/prix.html'), 'utf8')
const sansCommentaires = PRIX.replace(/\/\*[\s\S]*?\*\//g, '').replace(/<!--[\s\S]*?-->/g, '')

const tsl = (h) => {
  const [r, g, b] = [1, 3, 5].map(i => parseInt(h.substr(i, 2), 16) / 255)
  const mx = Math.max(r, g, b); const mn = Math.min(r, g, b); const d = mx - mn
  const l = (mx + mn) / 2
  const s = d ? d / (1 - Math.abs(2 * l - 1)) : 0
  let t = 0
  if (d) {
    t = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4
    t *= 60; if (t < 0) t += 360
  }
  return { t, s }
}
const bleute = (h) => { const { t, s } = tsl(h); return s > 0.08 && t >= 190 && t <= 230 }

test('LE TEST QUI COMPTE : aucun séjour, aucun état de nuit, aucune entrée de légende dans la bande bleue des niveaux', () => {
  const regles = [
    ...(sansCommentaires.match(/\.yp-seg[^{]*\{[^}]*\}/g) || []),
    ...(sansCommentaires.match(/\.yp-table tr\.e-[a-z]+[^{]*\{[^}]*\}/g) || []),
    ...(sansCommentaires.match(/\.qpb-bande--auto\s*\{[^}]*\}/g) || [])
  ]
  assert.ok(regles.length >= 8, `${regles.length} règles de séjour et d'état trouvées`)
  const legende = sansCommentaires.match(/\$\{(?:a \? |p \? )?[bc]\('[^']*', '[^']*'/g) || []
  assert.ok(legende.length >= 8, `${legende.length} entrées de légende trouvées`)
  const fautifs = []
  for (const bloc of [...regles, ...legende]) {
    for (const h of bloc.match(/#[0-9A-Fa-f]{6}\b/g) || []) {
      if (bleute(h)) fautifs.push(`${h} dans « ${bloc.replace(/\s+/g, ' ').slice(0, 60)} »`)
    }
    if (/var\(--niveau-[1-5]\)/.test(bloc)) fautifs.push(`un jeton de niveau dans « ${bloc.replace(/\s+/g, ' ').slice(0, 60)} »`)
  }
  assert.deepEqual(fautifs, [],
    'ces séjours ou états se liraient comme un niveau bleu :\n' + fautifs.join('\n')
    + '\nDécision de Thierry du 30 novembre 2026 : séjour à l’encre, états en neutres.')
})

test('le séjour de cette année est à l’encre, et la légende porte les couleurs du tableau', () => {
  assert.match(sansCommentaires, /\.yp-seg \{[^}]*background: var\(--text\)/)
  assert.match(sansCommentaires, /\$\{b\('var\(--text\)', 'séjour'/)
  // La légende n'est une légende que si elle porte les couleurs du tableau.
  const PAIRES = [
    [/\.yp-seg\.grise \{ background: (#[0-9A-F]{6}); \}/i, 'non confirmé'],
    [/\.yp-seg\.n1 \{ background: (#[0-9A-F]{6}); \}/i, 'séjour N-1 vendu à ce délai'],
    [/\.yp-seg\.n1\.grise \{ background: (#[0-9A-F]{6}); \}/i, 'N-1 vendu plus tard']
  ]
  for (const [re, libelle] of PAIRES) {
    const css = (re.exec(sansCommentaires) || [])[1]
    assert.ok(css, `règle introuvable pour « ${libelle} »`)
    assert.ok(sansCommentaires.includes(`\${b('${css}', '${libelle}'`), `la légende « ${libelle} » ne porte pas ${css}`)
  }
})

test('« pas encore ouverte » : gris pointillé, distinct de « non renseignée » ; « à vendre » en neutre', () => {
  const attente = (sansCommentaires.match(/\.yp-table tr\.e-attente td:first-child \{[^}]*\}/) || [])[0]
  assert.match(attente, /dotted var\(--text3\)/)
  const inconnue = (sansCommentaires.match(/\.yp-table tr\.e-inconnue td:first-child \{[^}]*\}/) || [])[0]
  assert.match(inconnue, /dashed/, '« non renseignée » garde ses tirets : les deux états restent distincts')
  assert.match(sansCommentaires, /\$\{a \? b\('var\(--text3\)', 'pas encore ouverte'/)
  assert.match(sansCommentaires, /\$\{c\('var\(--bg2\)', 'à vendre'/)
  assert.match(sansCommentaires, /\.qpb-bande--auto \{[^}]*dashed var\(--text2\)/)
})
