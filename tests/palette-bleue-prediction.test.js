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

// ⚠ LA VALEUR SE LIT AU BOUT DES ALIAS. Depuis le lot 3a des pages V5
// (19 décembre 2026), la Prédiction de prix ne porte plus d'hexa : ses
// couleurs sont des `var(--…)` vers la charte (shared/theme.css) ou le pont
// `.out-pont` (shared/ui.css). Ne lire que les hexas écrits dans la page
// rendrait les tests de teinte vides ; on remonte chaque alias jusqu'à sa
// valeur, comme pour « Le marché global » plus bas.
const SOURCES_JETONS = ['shared/theme.css', 'shared/ui.css', 'public/style.css']
  .map(f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8').replace(/\/\*[\s\S]*?\*\//g, ''))
const definitionJeton = (nom) => {
  for (const src of SOURCES_JETONS) {
    const m = new RegExp(`(?:^|[\\s;{])${nom}\\s*:\\s*([^;]+);`).exec(src)
    if (m) return m[1].trim()
  }
  return null
}
const resoudreJetons = (valeur, vus = new Set()) => {
  const hexas = valeur.match(/#[0-9A-Fa-f]{6}\b/g) || []
  const noms = [...valeur.matchAll(/var\((--[\w-]+)/g)].map(m => m[1])
  for (const n of [...noms]) {
    if (vus.has(n)) continue
    vus.add(n)
    const def = definitionJeton(n)
    if (def) { const r = resoudreJetons(def, vus); hexas.push(...r.hexas); noms.push(...r.noms) }
  }
  return { hexas, noms }
}

test('LE TEST QUI COMPTE : aucun séjour, aucun état de nuit dans la bande bleue des niveaux', () => {
  const regles = [
    ...(sansCommentaires.match(/\.yp-seg[^{]*\{[^}]*\}/g) || []),
    // Toutes les lignes d'etat, passe compris (review du 2 decembre 2026 :
    // `.yp-table tr.passe.e-vide` echappait au balayage).
    ...(sansCommentaires.match(/\.yp-table tr(?:\.[a-z-]+)*\.e-[a-z-]+[^{]*\{[^}]*\}/g) || []),
    ...(sansCommentaires.match(/\.qpb-bande--auto\s*\{[^}]*\}/g) || [])
  ]
  assert.ok(regles.length >= 8, `${regles.length} règles de séjour et d'état trouvées`)
  // (Plus de legende depuis le 2 decembre 2026 — decision de Thierry,
  // docs/specs/spec-dettes-159-160.md §8 : seules les regles de la page restent.)
  const fautifs = []
  for (const bloc of regles) {
    const { hexas, noms } = resoudreJetons(bloc)
    for (const h of hexas) {
      if (bleute(h)) fautifs.push(`${h} dans « ${bloc.replace(/\s+/g, ' ').slice(0, 60)} »`)
    }
    const inconnus = noms.filter(n => definitionJeton(n) === null && !/^--(?:niveau-fond|niv-encre|niveau-lisere)$/.test(n))
    if (inconnus.length) fautifs.push(`un jeton sans définition (${inconnus.join(', ')}) dans « ${bloc.replace(/\s+/g, ' ').slice(0, 60)} »`)
    if (noms.some(n => /^--niveau-[1-5]$/.test(n))) fautifs.push(`un jeton de niveau dans « ${bloc.replace(/\s+/g, ' ').slice(0, 60)} »`)
    // Ni le bleu des actions, ni une couleur ecrite autrement qu'en hexa :
    // review du 30 novembre 2026, un var(--blue) ou un rgb() passait.
    if (noms.some(n => /^--(?:blue|info)$/.test(n))) fautifs.push(`le bleu des actions dans « ${bloc.replace(/\s+/g, ' ').slice(0, 60)} »`)
    if (/\b(?:rgb|hsl)a?\(/.test(bloc)) fautifs.push(`une couleur hors hexa dans « ${bloc.replace(/\s+/g, ' ').slice(0, 60)} »`)
  }
  assert.deepEqual(fautifs, [],
    'ces séjours ou états se liraient comme un niveau bleu :\n' + fautifs.join('\n')
    + '\nDécision de Thierry du 30 novembre 2026 : séjour à l’encre, états en neutres.')
})

test('le séjour de cette année est à l’encre, et les séjours non confirmés et N-1 ont chacun leur règle', () => {
  assert.match(sansCommentaires, /\.yp-seg \{[^}]*background: var\(--text\)/)
  // (La legende qui les reprenait a ete supprimee le 2 decembre 2026.)
  // Depuis le lot 3a : un jeton de la charte, résolu jusqu'à un gris neutre.
  const couleurs = []
  for (const re of [/\.yp-seg\.grise \{ background: ([^;]+); \}/, /\.yp-seg\.n1 \{ background: ([^;]+); \}/, /\.yp-seg\.n1\.grise \{ background: ([^;]+); \}/]) {
    const m = re.exec(sansCommentaires)
    assert.ok(m, `règle introuvable : ${re}`)
    const { hexas } = resoudreJetons(m[1])
    assert.equal(hexas.length, 1, `${m[1]} se résout en un seul hexa`)
    assert.ok(tsl(hexas[0]).s < 0.08, `${m[1]} (${hexas[0]}) n'est pas un gris neutre`)
    couleurs.push(hexas[0].toUpperCase())
  }
  assert.equal(new Set(couleurs).size, 3, 'les trois séjours restent distincts : ' + couleurs.join(', '))
})

test('« pas encore ouverte » : gris pointillé, distinct de « non renseignée »', () => {
  const attente = (sansCommentaires.match(/\.yp-table tr\.e-attente td:first-child \{[^}]*\}/) || [])[0]
  // --text3 (#9b9b9b) est devenu --muted-2 (#9B9B9B) au lot 3a des pages V5.
  assert.match(attente, /dotted var\(--muted-2\)/)
  const inconnue = (sansCommentaires.match(/\.yp-table tr\.e-inconnue td:first-child \{[^}]*\}/) || [])[0]
  assert.match(inconnue, /dashed/, '« non renseignée » garde ses tirets : les deux états restent distincts')
  // Et par la COULEUR aussi (review du 30 novembre 2026 : seuls les tirets
  // etaient verifies). --text3 = #9b9b9b contre le gris de « non renseignée ».
  const lum = (h) => {
    const c = [1, 3, 5].map(i => parseInt(h.substr(i, 2), 16) / 255).map(v => (v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4)))
    return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]
  }
  const rapport = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05) }
  const text3 = resoudreJetons('var(--muted-2)').hexas[0]
  const couleursInconnue = resoudreJetons(inconnue).hexas
  assert.ok(text3 && couleursInconnue.length, 'les deux gris se résolvent')
  for (const h of couleursInconnue) {
    assert.ok(rapport(text3, h) >= 1.3, `« pas encore ouverte » (${text3}) et « non renseignée » (${h}) se confondent`)
  }
  // (La bande « automatique » de la pop-up « Quand vos prix bougent » vivait
  // ici ; la pop-up est retirée le 9 décembre 2026, sous-lot 4d étape 4.)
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
  // ⚠ LA VALEUR SE LIT AU BOUT DES ALIAS (pages V5 YieldFlow, reprise du
  // 15 décembre 2026 ; relecture 1, constat 1). La page passée au socle V5 ne
  // porte plus d'hexa : ses couleurs sont des `var(--…)` vers la charte
  // (shared/theme.css) ou vers le pont `.out-pont` (shared/ui.css). Ne lire
  // que les hexas ÉCRITS dans la page rendait cette moitié du test vide : un
  // jeton remis en bleu passait. On remonte donc chaque alias jusqu'à sa
  // valeur, à travers la charte, le pont et l'ancien socle.
  const sources = ['shared/theme.css', 'shared/ui.css', 'public/style.css']
    .map(f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8').replace(/\/\*[\s\S]*?\*\//g, ''))
  const definition = (nom) => {
    for (const src of sources) {
      const m = new RegExp(`(?:^|[\\s;{])${nom}\\s*:\\s*([^;]+);`).exec(src)
      if (m) return m[1].trim()
    }
    return null
  }
  const resoudre = (valeur, vus = new Set()) => {
    const hexas = valeur.match(/#[0-9A-Fa-f]{6}\b/g) || []
    const noms = [...valeur.matchAll(/var\((--[\w-]+)/g)].map(m => m[1])
    for (const n of noms) {
      if (vus.has(n)) continue
      vus.add(n)
      const def = definition(n)
      if (def) { const r = resoudre(def, vus); hexas.push(...r.hexas); noms.push(...r.noms) }
    }
    return { hexas, noms }
  }
  // ⚠ ET UNE VALEUR QU'ON NE SAIT PAS JUGER EST FAUTIVE (relecture 2 de la
  // reprise, constat 5) : un hexa à 3, 4 ou 8 chiffres, un `rgb()`/`hsl()`,
  // ou un alias sans définition passaient le contrôle de teinte sans être lus.
  const illisible = (valeur) => /#(?:[0-9A-Fa-f]{3,4}|[0-9A-Fa-f]{8})\b|\b(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch|color)\(/.test(valeur)
  const fautives = decl.filter(d => {
    const valeur = d.replace(/^--mg-[a-z0-9-]+:\s*/, '')
    const { hexas, noms } = resoudre(valeur)
    const definitions = noms.map(definition)
    if (definitions.some(x => x === null)) return true
    if ([valeur, ...definitions].some(illisible)) return true
    return hexas.some(bleute) || noms.some(n => /^--(?:niveau-[1-5]|blue|info)$/.test(n))
  })
  assert.deepEqual(fautives, [], 'une année se lirait comme un niveau :\n' + fautives.join('\n'))
  assert.match(page, /--mg-n:\s*var\(--text\)/, 'l’année N est à l’encre')
})
