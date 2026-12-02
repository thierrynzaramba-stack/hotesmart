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
    // Lignes ET carres de legende, passe compris (review du 2 decembre 2026 :
    // `.yp-table tr.passe.e-vide` et `.yp-lg i.e-vide` echappaient au balayage).
    ...(sansCommentaires.match(/\.yp-(?:table tr|lg i)(?:\.[a-z-]+)*\.e-[a-z-]+[^{]*\{[^}]*\}/g) || []),
    ...(sansCommentaires.match(/\.qpb-bande--auto\s*\{[^}]*\}/g) || [])
  ]
  assert.ok(regles.length >= 8, `${regles.length} règles de séjour et d'état trouvées`)
  // (`e('<etat>', …)` depuis la dette 159 : l'etat prend la regle de sa ligne,
  // balayee ci-dessus par `regles` avec les carres de la legende.)
  const legende = sansCommentaires.match(/\$\{(?:a \? |p \? )?[bce]\('[^']*', '[^']*'/g) || []
  assert.ok(legende.length >= 8, `${legende.length} entrées de légende trouvées`)
  const fautifs = []
  for (const bloc of [...regles, ...legende]) {
    for (const h of bloc.match(/#[0-9A-Fa-f]{6}\b/g) || []) {
      if (bleute(h)) fautifs.push(`${h} dans « ${bloc.replace(/\s+/g, ' ').slice(0, 60)} »`)
    }
    if (/var\(--niveau-[1-5]\)/.test(bloc)) fautifs.push(`un jeton de niveau dans « ${bloc.replace(/\s+/g, ' ').slice(0, 60)} »`)
    // Ni le bleu des actions, ni une couleur ecrite autrement qu'en hexa :
    // review du 30 novembre 2026, un var(--blue) ou un rgb() passait.
    if (/var\(--(?:blue|info)\b/.test(bloc)) fautifs.push(`le bleu des actions dans « ${bloc.replace(/\s+/g, ' ').slice(0, 60)} »`)
    if (/\b(?:rgb|hsl)a?\(/.test(bloc)) fautifs.push(`une couleur hors hexa dans « ${bloc.replace(/\s+/g, ' ').slice(0, 60)} »`)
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
  const attente = (sansCommentaires.match(/\.yp-table tr\.e-attente td:first-child(?:, \.yp-lg i\.e-attente)? \{[^}]*\}/) || [])[0]
  assert.match(attente, /dotted var\(--text3\)/)
  const inconnue = (sansCommentaires.match(/\.yp-table tr\.e-inconnue td:first-child(?:, \.yp-lg i\.e-inconnue)? \{[^}]*\}/) || [])[0]
  assert.match(inconnue, /dashed/, '« non renseignée » garde ses tirets : les deux états restent distincts')
  // Et par la COULEUR aussi (review du 30 novembre 2026 : seuls les tirets
  // etaient verifies). --text3 = #9b9b9b contre le gris de « non renseignée ».
  const lum = (h) => {
    const c = [1, 3, 5].map(i => parseInt(h.substr(i, 2), 16) / 255).map(v => (v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4)))
    return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]
  }
  const rapport = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05) }
  const text3 = (/--text3:\s*(#[0-9A-Fa-f]{6})/.exec(fs.readFileSync(path.join(__dirname, '..', 'public/style.css'), 'utf8')) || [])[1]
  for (const h of inconnue.match(/#[0-9A-Fa-f]{6}/g) || []) {
    assert.ok(rapport(text3, h) >= 1.3, `« pas encore ouverte » (${text3}) et « non renseignée » (${h}) se confondent`)
  }
  // ⚠ LA LEGENDE DESSINE L'ETAT COMME SA LIGNE — carre blanc a bord gauche
  // pointille —, PAS UNE BARRE (review du 30 novembre 2026) : en barre
  // --text3 elle etait a 1,21:1 de la barre « sejour N-1 », meme forme.
  // Depuis la dette 159 (2 decembre 2026), le carre porte la CLASSE de la ligne
  // et la meme regle qu'elle : tests/dettes-159-160.test.js.
  assert.match(sansCommentaires, /\$\{a \? e\('e-attente', 'pas encore ouverte'/)
  assert.doesNotMatch(sansCommentaires, /b\([^)]*'pas encore ouverte'/, '« pas encore ouverte » ne doit pas être une barre de légende')
  assert.match(sansCommentaires, /\.yp-table tr\.e-attente td:first-child, \.yp-lg i\.e-attente \{[^}]*border-left: 2px dotted var\(--text3\)/)
  assert.match(sansCommentaires, /\$\{e\('e-vide', 'à vendre'/)
  assert.match(sansCommentaires, /\.yp-lg i\.e-vide \{ background: var\(--bg\); \}/)
  assert.match(sansCommentaires, /\.qpb-bande--auto \{[^}]*dashed var\(--text2\)/)
})

test('LE TEST QUI COMPTE : « Le marché global » — les trois années ne prennent pas la couleur d’un niveau', () => {
  // Decision de Thierry du 30 novembre 2026, sur un constat de review : la page
  // montre des niveaux (bleu acier) ET les courbes et barres de trois annees,
  // qui etaient des bleus de la meme famille (la courbe N a 1,12:1 du niveau 5).
  // Les annees passent a l'encre et ses densites, comme les sejours.
  const page = fs.readFileSync(path.join(__dirname, '..', 'apps/yield/marche-global.html'), 'utf8')
    .replace(/\/\*[\s\S]*?\*\//g, '').replace(/<!--[\s\S]*?-->/g, '')
  const decl = page.match(/--mg-[a-z0-9-]+:\s*[^;]+;/g) || []
  assert.ok(decl.length >= 5, `${decl.length} couleurs d'années déclarées`)
  const fautives = decl.filter(d => (d.match(/#[0-9A-Fa-f]{6}\b/g) || []).some(bleute) || /var\(--(?:niveau-[1-5]|blue|info)\b/.test(d))
  assert.deepEqual(fautives, [], 'une année se lirait comme un niveau :\n' + fautives.join('\n'))
  assert.match(page, /--mg-n:\s*var\(--text\)/, 'l’année N est à l’encre')
})
