// tests/dettes-159-160.test.js — LA LEGENDE ET LA PERIODE COUPEE DE LA PREDICTION DE PRIX
// (docs/kb/dettes-v1.md, dettes 159 et 160 ; docs/specs/spec-dettes-159-160.md).
//
// Dette 159 : trois carres de legende presque blancs (« a vendre » #F5F5F3,
// « non renseignee » #FFFFFF, « passee, restee vide » #FAFAFA), a 1,04-1,09:1
// les uns des autres. Decision de Thierry du 2 decembre 2026, sur une
// proposition dessinee : chaque etat se dessine COMME SA LIGNE — meme fond,
// meme trait gauche —, et c'est la FORME du bord gauche qui separe les neutres.
//
// Dette 160 : `.qpb-l.coupee { opacity: .55 }` palissait aussi la pastille du
// niveau (2,45:1 pour le niveau 3). La regle du depot : on attenue le fond et
// le bord, jamais l'encre.
//
// ⚠ ON TESTE LA REGLE SUR CE QUE LA LEGENDE DESSINE VRAIMENT. Le test lit les
// trois formes d'entree qu'a connues la page — `c(couleur)`, `pt()` et
// `e(classe)` — pour rougir contre le code d'avant POUR SA PROPRE RAISON (trois
// neutres de meme forme, indiscernables), et non parce qu'il ne trouve rien.

const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

const RACINE = path.join(__dirname, '..')
const sansCommentaires = (t) => t.replace(/\/\*[\s\S]*?\*\//g, '').replace(/<!--[\s\S]*?-->/g, '')
const PRIX = sansCommentaires(fs.readFileSync(path.join(RACINE, 'apps/yield/prix.html'), 'utf8'))
const STYLE = fs.readFileSync(path.join(RACINE, 'public/style.css'), 'utf8')

// Les jetons du theme, lus dans la feuille et non recopies.
const jeton = (nom) => {
  const m = new RegExp(`--${nom}:\\s*(#[0-9A-Fa-f]{6})`).exec(STYLE)
  assert.ok(m, `jeton --${nom} introuvable dans public/style.css`)
  return m[1].toUpperCase()
}
const resoudre = (v) => {
  if (!v) return null
  const t = v.trim()
  const m = /^var\(--([a-z0-9-]+)\)$/.exec(t)
  if (m) return jeton(m[1])
  if (/^#[0-9A-Fa-f]{6}$/.test(t)) return t.toUpperCase()
  if (/^#[0-9A-Fa-f]{3}$/.test(t)) return ('#' + [...t.slice(1)].map(c => c + c).join('')).toUpperCase()
  return null
}

const lum = (h) => {
  const c = [1, 3, 5].map(i => parseInt(h.substr(i, 2), 16) / 255)
    .map(v => (v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4)))
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]
}
const rapport = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05) }
// Neutre = CHROMA faible (ecart entre composantes), pas saturation TSL : pres
// du blanc, la saturation TSL s'envole — #F5F5F3, le gris chaud de --bg2,
// y vaut 0,09 et serait pris pour une couleur (son chroma : 2 ; le vert pale
// de « vendue », #E8F2EC : 10).
const chroma = (h) => {
  const c = [1, 3, 5].map(i => parseInt(h.substr(i, 2), 16))
  return Math.max(...c) - Math.min(...c)
}
const neutre = (h) => !h || chroma(h) <= 6

// Toutes les regles de la feuille de la page : [selecteurs], corps.
const REGLES = [...PRIX.matchAll(/([^{}]+)\{([^{}]*)\}/g)]
  .map(m => ({ selecteurs: m[1].split(',').map(s => s.trim().replace(/\s+/g, ' ')), corps: m[2] }))
const declarations = (selecteur) => REGLES.filter(r => r.selecteurs.includes(selecteur)).map(r => r.corps).join(';')

// Ce que dessine un carre : fond, trait gauche (box-shadow inset), style du bord gauche.
const dessin = (corps) => {
  const fond = resoudre((/background:\s*([^;]+)/.exec(corps) || [])[1])
  const barre = resoudre((/box-shadow:\s*inset 3px 0 0 ([^;]+)/.exec(corps) || [])[1])
  const bord = (/border-left:\s*\d+px (solid|dashed|dotted)/.exec(corps) || [])[1] || null
  return { fond, barre, bord }
}

// Les entrees « etat » de la legende (pas les barres de sejour).
function entreesDEtat () {
  const fn = (/function legende \(d\) \{([\s\S]*?)\n {2}\}/.exec(PRIX) || [])[1]
  assert.ok(fn, 'fonction legende introuvable dans apps/yield/prix.html')
  const out = []
  for (const m of fn.matchAll(/\$\{(?:[ap] \? )?(c|pt|e)\('([^']*)'(?:, '([^']*)')?/g)) {
    const [, forme, a1, a2] = m
    if (forme === 'c') out.push({ libelle: a2, fond: resoudre(a1), barre: null, bord: null })
    else if (forme === 'pt') out.push({ libelle: a1, ...dessin(declarations('.yp-lg.pointille i')), fond: jeton('bg') })
    else out.push({ libelle: a2, classe: a1, ...dessin(declarations(`.yp-lg i.${a1.trim().split(/\s+/).join('.')}`)) })
  }
  return out
}

test('LE TEST QUI COMPTE (dette 159) : deux états neutres de la légende ne se confondent jamais', () => {
  const etats = entreesDEtat()
  assert.ok(etats.length >= 6, `${etats.length} états dans la légende (attendu : vendue, à vendre, fermée, non renseignée, pas encore ouverte, passée)`)
  // Les etats colores (vendue, fermee) se separent par la TEINTE, que le
  // rapport de luminance ne mesure pas : la regle porte sur les neutres, la ou
  // la dette est nee.
  const neutres = etats.filter(e => e.fond && neutre(e.fond) && neutre(e.barre))
  const libelles = neutres.map(e => e.libelle)
  for (const attendu of ['à vendre', 'non renseignée', 'passée, restée vide']) {
    assert.ok(libelles.includes(attendu), `« ${attendu} » absent des états neutres : ${libelles.join(', ')}`)
  }
  const forme = (e) => `${e.barre ? 'trait' : 'sans trait'} · bord ${e.bord || 'plein'}`
  const confondus = []
  for (let i = 0; i < neutres.length; i++) {
    for (let j = i + 1; j < neutres.length; j++) {
      const [x, y] = [neutres[i], neutres[j]]
      const r = rapport(x.fond, y.fond)
      if (forme(x) === forme(y) && r < 1.5) {
        confondus.push(`« ${x.libelle} » et « ${y.libelle} » : même forme (${forme(x)}), fonds à ${r.toFixed(2)}:1`)
      }
      // ⚠ UN TRAIT NE SEPARE QUE S'IL SE VOIT (review du 2 decembre 2026). Si
      // deux etats ne different QUE par la presence d'un trait, ce trait doit
      // tenir au moins 1,2:1 contre son fond : c'est le trait pale de « passee,
      // restee vide » (#E4E4E4 sur #FAFAFA, 1,22:1), voulu par Thierry, et le
      // seul signe qui le separe de « a vendre ».
      if (forme(x) !== forme(y) && x.bord === y.bord && Boolean(x.barre) !== Boolean(y.barre) && r < 1.5) {
        const t = x.barre ? x : y
        const rt = rapport(t.barre, t.fond)
        if (rt < 1.2) confondus.push(`« ${x.libelle} » et « ${y.libelle} » : seul un trait les sépare, à ${rt.toFixed(2)}:1 de son fond — invisible`)
      }
    }
  }
  assert.deepEqual(confondus, [],
    'ces entrées de légende se confondent — elles doivent différer d’au moins 1,5:1 ou par la forme :\n' + confondus.join('\n'))
})

test('dette 159 : chaque carré d’état porte la règle de SA ligne, dans le même sélecteur', () => {
  const etats = entreesDEtat()
  const parClasse = etats.filter(e => e.classe)
  assert.equal(parClasse.length, etats.length, 'un état de nuit se dessine par sa classe de ligne, jamais par une couleur écrite dans la légende')
  for (const e of parClasse) {
    const classes = e.classe.trim().split(/\s+/).join('.')
    const carre = `.yp-lg i.${classes}`
    // « A vendre » n'a pas de style de ligne (sa marque est la pastille de
    // niveau) : son carre est blanc, et c'est voulu.
    if (e.classe === 'e-vide') {
      assert.match(declarations(carre), /background:\s*var\(--bg\)/, '« à vendre » : carré blanc')
      continue
    }
    const ligne = `.yp-table tr.${classes}`
    const partagees = REGLES.filter(r => r.selecteurs.includes(carre) && r.selecteurs.includes(ligne))
    assert.ok(partagees.length >= 1, `« ${e.libelle} » : ${carre} n'est déclaré avec ${ligne} dans aucune règle — la légende pourrait mentir sur le tableau`)
    // Et aucune regle ne donne au carre un fond ou un trait que la ligne n'a pas.
    for (const r of REGLES.filter(r => r.selecteurs.includes(carre))) {
      assert.ok(r.selecteurs.some(s => s.startsWith(ligne)), `« ${e.libelle} » : ${carre} a une règle à lui seul (« ${r.selecteurs.join(', ')} »)`)
    }
  }
})

test('dette 159 : aucune autre règle ne redessine un carré de la légende', () => {
  // ⚠ LE TEST NE MODELISE PAS LA CASCADE (review du 2 decembre 2026) : une
  // regle de meme specificite declaree plus bas — `.yp-legende .yp-lg i
  // { box-shadow: none }` — ou un selecteur voisin — `.yp-legende i.e-vendue` —
  // ferait mentir la legende sans que les deux tests du dessus le voient. On
  // refuse donc TOUTE regle qui pose fond, ombre ou bord sur un `i` de la
  // legende, hors des trois regles de base et des regles partagees avec une
  // ligne du tableau.
  const PERMIS = new Set(['.yp-lg i', '.yp-lg.barre i', '.yp-lg i.e-vide'])
  const fautives = []
  for (const r of REGLES) {
    if (!/\b(?:background|box-shadow|border)[a-z-]*\s*:/.test(r.corps)) continue
    const partagee = r.selecteurs.some(s => s.startsWith('.yp-table tr'))
    for (const sel of r.selecteurs) {
      if (!/\.yp-(?:legende|lg)\b.*(?:^|\s|>)i(?:[.:\[]|$)/.test(sel)) continue
      if (PERMIS.has(sel) || partagee) continue
      fautives.push(`${r.selecteurs.join(', ')} { ${r.corps.trim()} }`)
    }
  }
  assert.deepEqual(fautives, [], 'ces règles redessinent un carré de légende hors de la règle de sa ligne :\n' + fautives.join('\n'))
})

test('LE TEST QUI COMPTE (dette 160) : une période coupée atténue son fond et son bord, jamais l’encre', () => {
  const regles = REGLES.filter(r => r.selecteurs.some(s => /\.qpb-l\.coupee\b/.test(s)))
  assert.ok(regles.length >= 1, 'aucune règle pour une période coupée : elle ne se distinguerait plus')
  const fautives = regles.filter(r => /\b(?:opacity|filter)\s*:/.test(r.corps))
  assert.deepEqual(fautives.map(r => `${r.selecteurs.join(', ')} { ${r.corps.trim()} }`), [],
    'une opacité ou un filtre sur la période coupée pâlit aussi le chiffre de sa pastille')
  // La ligne reste distincte : par son fond ou son bord.
  const ligne = regles.filter(r => r.selecteurs.includes('.qpb-l.coupee')).map(r => r.corps).join(';')
  assert.match(ligne, /background:|border-style:/, 'la période coupée doit rester reconnaissable à son fond ou à son bord')
  // Aucune regle de periode coupee ne touche la pastille.
  assert.ok(!regles.some(r => r.selecteurs.some(s => /\.qpb-niveau|\.qpb-pt/.test(s))),
    'la pastille d’une période coupée garde les couleurs de son niveau')
  // Le texte d'une periode coupee reste lisible (4,5:1 sur le fond de la ligne).
  // ⚠ TOUTE COULEUR posee par une regle de periode coupee, pas la derniere
  // lue : sur la ligne, elle passe a tout texte qui n'a pas la sienne ; sur
  // le nom, elle est celle du nom. Et une couleur que le test ne sait pas lire
  // ROUGIT au lieu d'etre sautee (review du 2 decembre 2026 : `#ddd`, ou un
  // `color` pose sur la ligne elle-meme, passaient sans un mot).
  const fond = resoudre((/background:\s*([^;]+)/.exec(ligne) || [])[1]) || jeton('bg')
  const illisibles = []
  for (const r of regles) {
    for (const m of r.corps.matchAll(/(?:^|[;\s])color:\s*([^;]+)/g)) {
      const brute = m[1].trim()
      const encre = resoudre(brute)
      if (!encre) illisibles.push(`${r.selecteurs.join(', ')} : « ${brute} » — écrire un hexa ou un jeton du thème`)
      else if (rapport(encre, fond) < 4.5) illisibles.push(`${r.selecteurs.join(', ')} : ${brute} à ${rapport(encre, fond).toFixed(2)}:1 de son fond`)
    }
  }
  assert.deepEqual(illisibles, [], 'texte d’une période coupée sous 4,5:1, ou couleur que le test ne sait pas mesurer :\n' + illisibles.join('\n'))
})
