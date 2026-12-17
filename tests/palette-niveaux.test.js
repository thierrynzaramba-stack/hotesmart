// tests/palette-niveaux.test.js
// L'ECHELLE DES CINQ NIVEAUX EST UN ELEMENT DE STRUCTURE.
//
// ⚠⚠ DEPUIS LE 30 NOVEMBRE 2026, ELLE EST EN BLEU ACIER — decision de Thierry
// a la recette de la frise : « la couleur des niveaux de prix ne va pas
// finalement, l'affichage est terne ». Trois palettes montrees cote a cote, il
// choisit les bleus seuls ; puis, sur une proposition dessinee (la barre de
// sejour a l'encre, « pas encore ouverte » en gris pointille, la legende « a
// vendre » en gris) : « ok ». Il leve lui-meme le « choix definitif » du
// 3 novembre ci-dessous, garde dans ce fichier comme historique.
// Decision et mesures : docs/specs/spec-palette-niveaux-bleue.md.
//
// HISTORIQUE (ce qui suit decrit l'echelle d'encre, 3 au 30 novembre 2026) :
//
// ⚠⚠ CHOIX DEFINITIF DE THIERRY, 3 NOVEMBRE 2026, mot pour mot : « Echelle
// d'encre : choix definitif, de ma main. Elle remplace le prune ET l'orange ;
// aucune autre palette ne doit etre appliquee. »
//
// ⚠ TROIS PALETTES EN QUATRE JOURS, ET C'EST CE FICHIER QUI A TENU LE FIL.
// Cinq teintes differentes (octobre) → prune (2 novembre) → echelle d'encre
// (3 novembre). A chaque fois, ce test a rougi AVANT que la valeur ne change
// en silence, et la question est remontee a Thierry. C'est sa seule fonction :
// il n'empeche pas la palette de changer, il empeche qu'elle change sans lui.
// Un echec ici n'est pas « corrige le test » — c'est « demande-lui ».
//
// ⚠ ET IL NE TIENT PLUS DES VALEURS, IL TIENT CINQ REGLES. C'est le
// changement du 3 novembre : Thierry a pose l'echelle AVEC ses regles, et
// chacune a son test —
//   1. le niveau colore la PASTILLE ou la CASE, jamais la ligne ni la page ;
//   2. le CHIFFRE est toujours ecrit ;
//   3. ambre = fermee / fait pour vous, vert = hausse, rouge = baisse, et
//      rien d'autre n'a de teinte — donc l'echelle n'en a aucune ;
//   4. pas de degrade ni de brillance ;
//   5. contraste texte/fond >= 4,5:1 sur les cinq.
//
// Charte, mesures et historique des quatre rampes comparees :
// docs/kb/charte-ui.md §3.

const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

const racine = path.join(__dirname, '..')
const lire = (f) => fs.readFileSync(path.join(racine, f), 'utf8')

const SOURCE = 'public/style.css'
// ⚠ LA COPIE V5, DECISION DE THIERRY DU 9 NOVEMBRE 2026 (option A) : la page
// « Ce qui fait bouger vos prix » (apps/yield/evenements.html) est la premiere
// page V5 qui montre des niveaux, et le socle V5 ne charge pas
// public/style.css. Les cinq valeurs y sont donc RECOPIEES — et ce fichier
// exige que les DEUX copies restent egales a la table ci-dessous : une copie
// qui diverge rougit, comme une source amputee.
const COPIE_V5 = 'shared/theme.css'
const SOURCES = [SOURCE, COPIE_V5]

// ⚠ CINQ VALEURS, PAS DIX. Les palettes d'avant avaient un fond ET un accent
// par niveau. Ici, une valeur par niveau : l'encre du texte est --text ou
// --bg, le lisere une autre valeur de la MEME echelle. Aucun hexa neuf
// n'entre nulle part, et c'est verifiable — voir le test des valeurs.
// ⚠ LE 30 NOVEMBRE 2026 : bleu acier, et le niveau 4 passe a l'encre CLAIRE
// (le noir sur #335E85 tomberait a 2,55:1). Les niveaux 3 et 4 de l'apercu
// montre a Thierry (#6F9FC6, #3F6F99) ont ete retouches pour que le chiffre
// tienne 4,5:1 avec l'encre de l'echelle en V5 — dit avant de coder.
const ECHELLE = [
  { niveau: 'Base', jeton: 'niveau-1', valeur: '#DCE5EE', texte: 'var(--text)' },
  { niveau: 'Moyen', jeton: 'niveau-2', valeur: '#AFC9DF', texte: 'var(--text)' },
  { niveau: 'Haut', jeton: 'niveau-3', valeur: '#7DA9CE', texte: 'var(--text)' },
  { niveau: 'Tres haut', jeton: 'niveau-4', valeur: '#335E85', texte: 'var(--bg)' },
  { niveau: 'Exceptionnel', jeton: 'niveau-5', valeur: '#1C3A5A', texte: 'var(--bg)' }
]
const TEXTE = { 'var(--text)': '#1a1a1a', 'var(--bg)': '#ffffff' }
const CLASSES = ['n-base', 'n-moyen', 'n-haut', 'n-tres-haut', 'n-exceptionnel']

const REGLE = 'Cette echelle est un ELEMENT DE STRUCTURE (bleu acier, decision de '
  + 'Thierry du 30 novembre 2026, apres l echelle d encre du 3 novembre) : elle '
  + 'ne se modifie et ne se substitue '
  + 'qu avec sa validation. Si ce test rouge, la reponse n est pas de le '
  + 'changer — c est de lui demander. docs/kb/charte-ui.md §3.'

// Outils de mesure. Le contraste est celui de WCAG 2.x ; la saturation se lit
// en HSL, qui suffit ici parce qu'on ne cherche qu'a prouver qu'elle vaut ZERO.
const canal = (h, i) => parseInt(h.slice(1).length === 3
  ? h[1 + i].repeat(2) : h.substr(1 + 2 * i, 2), 16) / 255
const lin = (v) => (v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4))
const luminance = (h) => {
  const c = [0, 1, 2].map(i => lin(canal(h, i)))
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]
}
const contraste = (a, b) => {
  const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p)
  return (x + 0.05) / (y + 0.05)
}
const saturation = (h) => {
  const [r, g, b] = [0, 1, 2].map(i => canal(h, i))
  const mx = Math.max(r, g, b); const mn = Math.min(r, g, b); const d = mx - mn
  const L = (mx + mn) / 2
  return d ? d / (1 - Math.abs(2 * L - 1)) : 0
}
// CIELAB (D65), pour mesurer un ECART de couleur et une chroma, pas seulement
// une saturation TSL : review du 30 novembre 2026 — #4470C4 (219°, 52 %)
// passait la regle par la saturation, a 1,07:1 du bleu des actions.
const lab = (h) => {
  const c = [0, 1, 2].map(i => lin(canal(h, i)))
  const X = (0.4124 * c[0] + 0.3576 * c[1] + 0.1805 * c[2]) / 0.95047
  const Y = 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]
  const Z = (0.0193 * c[0] + 0.1192 * c[1] + 0.9505 * c[2]) / 1.08883
  const f = (t) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116)
  return [116 * f(Y) - 16, 500 * (f(X) - f(Y)), 200 * (f(Y) - f(Z))]
}
const ecartLab = (a, b) => Math.hypot(...lab(a).map((v, i) => v - lab(b)[i]))
const chroma = (h) => Math.hypot(lab(h)[1], lab(h)[2])
// La teinte en degres (TSL), pour la regle 3 du 30 novembre 2026.
const teinte = (h) => {
  const [r, g, b] = [0, 1, 2].map(i => canal(h, i))
  const mx = Math.max(r, g, b); const mn = Math.min(r, g, b); const d = mx - mn
  if (!d) return null
  let t = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4
  t *= 60
  return t < 0 ? t + 360 : t
}

test('LE TEST QUI COMPTE : les cinq valeurs sont dans la source et dans sa copie V5, a l identique', () => {
  for (const f of SOURCES) {
    const css = lire(f)
    for (const n of ECHELLE) {
      assert.match(css, new RegExp(`--${n.jeton}:\\s*${n.valeur};`),
        `${f} doit declarer --${n.jeton}: ${n.valeur} (niveau ${n.niveau}).\n${REGLE}`)
    }
  }
})

test('LE TEST QUI COMPTE (regle 3) : une seule teinte, bleu acier, jamais le bleu vif des actions', () => {
  // ⚠ LA REGLE 3 DU 30 NOVEMBRE 2026. Ambre = fermee / fait pour vous, vert =
  // hausse, rouge = baisse : inchanges. Les niveaux prennent UNE teinte, bleu
  // acier — et la reserve du 28 octobre (« le bleu est reserve a ce qui est
  // cliquable ») se PRECISE au lieu de tomber : le bleu VIF des actions reste
  // aux actions. Ce qui les separe se mesure, c'est la SATURATION : 35-53 %
  // pour les niveaux, 83 % pour --blue.
  const hors = []
  for (const n of ECHELLE) {
    const t = teinte(n.valeur); const sat = saturation(n.valeur)
    if (t === null || t < 200 || t > 220) hors.push(`--${n.jeton} = ${n.valeur} : teinte ${t === null ? 'aucune' : t.toFixed(0) + '°'}, hors de 200-220°`)
    if (sat > 0.6) hors.push(`--${n.jeton} = ${n.valeur} : saturation ${(sat * 100).toFixed(0)} %, au-dela de 60 %`)
  }
  // Le bleu des actions — --blue (YieldFlow) et --info (V5) —, lu dans les
  // feuilles et non recopie ici. ⚠ ON MESURE UN ECART, PAS DEUX SEUILS
  // SEPARES (review du 30 novembre 2026) : chroma CIELAB des niveaux <= 35
  // (26 au plus aujourd'hui, 80 pour le bleu des actions), et au moins 40
  // d'ecart CIELAB entre chaque niveau et chacun des deux bleus (58,6 au plus
  // proche aujourd'hui).
  const bleus = [
    ['--blue', (/--blue:\s*(#[0-9A-Fa-f]{6})/.exec(lire(SOURCE)) || [])[1]],
    ['--info', (/--info:\s*(#[0-9A-Fa-f]{6})/.exec(lire(COPIE_V5)) || [])[1]]
  ]
  for (const [nom, v] of bleus) {
    assert.ok(v, `${nom} doit etre declare (bleu des actions et des liens)`)
    if (saturation(v) < 0.75) hors.push(`${nom} = ${v} : saturation ${(saturation(v) * 100).toFixed(0)} %, il ne se distingue plus des niveaux`)
    for (const n of ECHELLE) {
      const e = ecartLab(n.valeur, v)
      if (e < 40) hors.push(`--${n.jeton} = ${n.valeur} a ${e.toFixed(1)} d ecart de ${nom} (${v}) : moins de 40`)
    }
  }
  for (const n of ECHELLE) {
    if (chroma(n.valeur) > 35) hors.push(`--${n.jeton} = ${n.valeur} : chroma ${chroma(n.valeur).toFixed(1)}, au-dela de 35`)
  }
  assert.deepEqual(hors, [],
    'l echelle des niveaux sort de sa teinte, ou se confond avec le bleu des actions :\n'
    + hors.join('\n')
    + '\n\nRegle 3 (30 novembre 2026) : une teinte, bleu acier (200-220°,'
    + ' saturation <= 60 %) ; le bleu vif reste aux actions (>= 75 %).'
    + `\n${REGLE}`)
})

test('LE TEST QUI COMPTE (regle 5) : contraste texte/fond >= 4,5:1 sur les cinq', () => {
  // ⚠ CE TEST A DEJA MORDU AVANT D'EXISTER. Le brief du 3 novembre donnait
  // « texte blanc » sur le niveau 4 (#8C8C8C) : mesure, 3,36:1 — sous le seuil
  // que la regle 5 pose elle-meme. En noir, 5,18:1. Thierry a valide le noir.
  const sous = []
  for (const n of ECHELLE) {
    const t = TEXTE[n.texte]
    const c = contraste(t, n.valeur)
    if (c < 4.5) sous.push(`--${n.jeton} (${n.valeur}) avec ${n.texte} = ${t} : ${c.toFixed(2)}:1`)
  }
  assert.deepEqual(sous, [],
    'ces niveaux ne tiennent pas le seuil de 4,5:1 que la regle 5 exige :\n'
    + sous.join('\n') + `\n${REGLE}`)

  // Et la feuille doit REELLEMENT poser ces encres, sinon la mesure ci-dessus
  // ne parle que d'une intention.
  // ⚠ LES CINQ CLASSES SONT DANS LA SOURCE, pas dans la page : elles sont du
  // socle depuis le 3 novembre 2026, parce que DEUX ecrans les emploient.
  const prix = lire(SOURCE)
  const manquants = ECHELLE.filter((n, i) => {
    const regle = (prix.match(new RegExp('\\.' + CLASSES[i] + '\\s*\\{[^}]*\\}')) || [])[0]
    return !regle || !regle.includes(`--niv-encre: ${n.texte}`)
      || !regle.includes(`--niveau-fond: var(--${n.jeton})`)
  }).map((n) => `${CLASSES[ECHELLE.indexOf(n)]} : fond --${n.jeton} et encre ${n.texte} attendus`)
  assert.deepEqual(manquants, [],
    'apps/yield/prix.html ne pose pas l encre mesuree :\n' + manquants.join('\n'))

  // ⚠ CHAQUE LISERE A AU MOINS 3:1 DE SON PROPRE FOND, et ce n'est plus
  // acquis : en bleu, le --niveau-5 sur le --niveau-4 tombe a 1,71:1. Le 4
  // prend donc le lisere CLAIR (30 novembre 2026).
  const valeurDe = Object.fromEntries(ECHELLE.map(n => [n.jeton, n.valeur]))
  const faibles = ECHELLE.map((n, i) => {
    const regle = (prix.match(new RegExp('\\.' + CLASSES[i] + '\\s*\\{[^}]*\\}')) || [])[0] || ''
    const m = /--niveau-lisere:\s*var\(--(niveau-[1-5])\)/.exec(regle)
    if (!m) return `${CLASSES[i]} : lisere absent`
    const c = contraste(valeurDe[m[1]], n.valeur)
    return c < 3 ? `${CLASSES[i]} : lisere --${m[1]} a ${c.toFixed(2)}:1 de son fond --${n.jeton}` : null
  }).filter(Boolean)
  assert.deepEqual(faibles, [], 'un lisere ne se detache pas de son fond :\n' + faibles.join('\n'))

  // ⚠ ET LA PASTILLE SE VOIT SUR LES VRAIS FONDS DE LIGNE — c'est le role ecrit
  // du lisere (review du 30 novembre 2026 : on ne le mesurait que contre son
  // propre fond). Le meilleur des deux, fond ou lisere, tient 3:1 contre la
  // ligne ordinaire, la nuit passee, le week-end et la ligne de periode.
  const FONDS = ['#FFFFFF', '#FAFAFA', '#F5F5F3', '#EFEFED']
  const invisibles = []
  ECHELLE.forEach((n, i) => {
    const regle = (prix.match(new RegExp('\\.' + CLASSES[i] + '\\s*\\{[^}]*\\}')) || [])[0] || ''
    const m = /--niveau-lisere:\s*var\(--(niveau-[1-5])\)/.exec(regle)
    for (const f of FONDS) {
      const mieux = Math.max(contraste(n.valeur, f), m ? contraste(valeurDe[m[1]], f) : 0)
      if (mieux < 3) invisibles.push(`${CLASSES[i]} sur ${f} : ${mieux.toFixed(2)}:1`)
    }
  })
  assert.deepEqual(invisibles, [], 'une pastille ne se detache pas du fond de sa ligne :\n' + invisibles.join('\n'))

  // ⚠ ET L'ENCRE DE LA COPIE V5 TIENT AUSSI LE SEUIL. En V5, l'encre du
  // chiffre se prend DANS l'echelle (jamais --ink, qui s'inverse) : le 4 bleu
  // portait le --niveau-5 a 1,71:1 avant ce lot. Mesure sur la feuille meme.
  const v5 = lire('shared/yield-evenements.css')
  const sousV5 = ECHELLE.map((n, i) => {
    const r = (v5.match(new RegExp(`\\.yfe-niv--${i + 1}\\s*\\{[^}]*\\}`)) || [])[0] || ''
    const fond = /background:\s*var\(--(niveau-[1-5])\)/.exec(r)
    const encre = /(?:^|[\s;{])color:\s*var\(--(niveau-[1-5])\)/.exec(r)
    if (!fond || !encre) return `.yfe-niv--${i + 1} : fond ou encre hors de l echelle`
    const c = contraste(valeurDe[encre[1]], valeurDe[fond[1]])
    return c < 4.5 ? `.yfe-niv--${i + 1} : --${encre[1]} sur --${fond[1]} = ${c.toFixed(2)}:1` : null
  }).filter(Boolean)
  assert.deepEqual(sousV5, [], 'la copie V5 ne tient pas 4,5:1 :\n' + sousV5.join('\n'))

  // ⚠⚠ LE FOND PASSE PAR UNE PROPRIETE PERSONNALISEE, ET CE TEST GARDE LA
  // RAISON. Mesure du 3 novembre 2026 dans un vrai navigateur : avec
  // `background: var(--niveau-N)` sur les classes .n-* et
  // `background: var(--bg)` sur .yp-niv, les CINQ cartes de la grille
  // rendaient BLANC — meme specificite (0,1,0), et .yp-niv est declare plus
  // bas, donc il gagnait. Le niveau 5 affichait du blanc sur blanc.
  //
  // ⚠ ET AUCUN DES HUIT AUTRES TESTS NE L'A VU, alors qu'ils lisaient tous la
  // bonne regle : ils verifiaient ce qui est ECRIT, pas ce qui est PEINT. Un
  // defaut d'ordre de cascade ne se lit pas dans une regle prise seule.
  assert.match(lire('apps/yield/prix.html'), /\.yp-niv \{ background: var\(--niveau-fond, var\(--bg\)\)/,
    '.yp-niv doit prendre son fond dans --niveau-fond : sinon sa propre'
    + ' declaration, posee plus bas a specificite egale, repeint les cinq'
    + ' cartes en blanc.')
})

test('LE TEST QUI COMPTE (regle 1) : le niveau ne colore jamais la ligne ni la page', () => {
  // ⚠ C'EST CETTE REGLE QUI REND LE BAS DE L ECHELLE ACCEPTABLE. --niveau-1
  // est a ΔE 1,0 du fond « nuit passee » et --niveau-2 a ΔE 1,7 du fond des
  // lignes de periode : si un niveau peignait une LIGNE, cette ligne serait
  // indistinguable d'un etat qui dit « il n y a rien ici ».
  //
  // ⚠ ET LA PREMIERE VERSION DE CE TEST A LAISSE PASSER LE CAS REEL, releve
  // en review le 3 novembre 2026. Elle ne cherchait qu'une classe `.n-*`
  // derriere un nom d'element dans un SELECTEUR — or sur marche-global.html le
  // niveau arrivait par une PROPRIETE PERSONNALISEE en style en ligne
  // (`style="--niv-fond:var(--niveau-5)"`) sur une ligne pleine largeur. La
  // derniere ligne de « Les niveaux du marche » etait une bande #222222 au
  // milieu d'un ecran clair, et le test etait vert.
  //
  // Trois chemins sont donc verifies, pas un :
  //   a. une classe de niveau dans un SELECTEUR d'element de ligne ou de page
  //      (insensible a la casse : `TR.n-base` passait) ;
  //   b. une classe de niveau posee par le BALISAGE sur un <tr> ou un <tbody> ;
  //   c. un jeton --niveau-* passe en STYLE EN LIGNE a un element qui n'est ni
  //      une pastille ni une case — le chemin qui avait echappe.
  const fautifs = []
  const LIGNES = 'tr|tbody|thead|table|body|html'
  for (const f of fichiersCouleur()) {
    if (!/\.(css|html)$/.test(f)) continue
    const code = lire(f)
    for (const c of CLASSES) {
      // a — le selecteur
      const sel = code.match(new RegExp(`(^|[^-\\w])(${LIGNES})[^{,]*\\.${c}\\b[^{]*\\{`, 'mi'))
      if (sel) fautifs.push(`${f} : « ${sel[0].trim()} » applique un niveau a une ligne ou a la page`)
      // b — le balisage
      const bal = code.match(new RegExp(`<\\s*(${LIGNES})\\b[^>]*class="[^"]*\\b${c}\\b`, 'i'))
      if (bal) fautifs.push(`${f} : ${bal[0].slice(0, 70)}… pose un niveau sur une ligne`)
    }
    // c — le jeton en style en ligne, sur autre chose qu'une pastille ou une case
    for (const m of code.matchAll(/<\s*([a-z]+)\b[^>]*\bstyle="[^"]*--niv[a-z-]*\s*:\s*var\(--niveau-[1-5]\)/gi)) {
      fautifs.push(`${f} : ${m[0].slice(0, 80)}… passe un niveau en style en ligne`)
    }
    // et la meme chose dans un gabarit JS, ou l'element se lit avant le style
    for (const m of code.matchAll(/class="(mg-niv-l|yp-table|yp-ligne)[^"]*"[^>]*style="[^"]*--niveau-/g)) {
      fautifs.push(`${f} : ${m[0].slice(0, 80)}… colore une ligne par jeton`)
    }
  }
  assert.deepEqual(fautifs, [],
    'un niveau colore une ligne ou la page :\n' + fautifs.join('\n')
    + '\n\nRegle 1 de Thierry : le niveau colore la PASTILLE ou la CASE de'
    + ' grille, jamais la ligne ni la page.'
    + `\n${REGLE}`)
})

test('LE TEST QUI COMPTE (regle 4) : pas de degrade ni de brillance', () => {
  // ⚠ LE BRIEF ECARTE DU 3 NOVEMBRE en demandait : « degrade et brillance
  // fixe ». Thierry a tranche contre. Un fond de niveau est PLAT.
  const prix = lire(SOURCE)
  const fautifs = []
  for (const c of CLASSES) {
    const regle = (prix.match(new RegExp('\\.' + c + '\\s*\\{[^}]*\\}')) || [])[0]
    if (!regle) { fautifs.push(`${c} : regle introuvable`); continue }
    if (/gradient|filter:|backdrop-filter/.test(regle)) fautifs.push(`${c} : ${regle.trim()}`)
    // une ombre PORTEE (sans inset) est de la brillance ; le lisere, lui, est
    // une bordure, et il est voulu.
    const ombre = /box-shadow:\s*([^;}]+)/.exec(regle)
    if (ombre && !/inset/.test(ombre[1])) fautifs.push(`${c} : ombre portee « ${ombre[1].trim()} »`)
  }
  assert.deepEqual(fautifs, [],
    'un niveau porte un degrade ou une brillance :\n' + fautifs.join('\n') + `\n${REGLE}`)
})

test('LE TEST QUI COMPTE (regle 2) : le chiffre est toujours ecrit', () => {
  // ⚠ SANS LE CHIFFRE, L ECHELLE NE DIT PLUS RIEN AU BAS. C'est la
  // contrepartie assumee d'une echelle sans teinte : le fond des niveaux 1 a 3
  // est a 1,02-1,45:1 des fonds de ligne, donc ce qui porte l information,
  // c'est « 1 · Base », pas la couleur.
  const prix = lire('apps/yield/prix.html')
  assert.match(prix, /const NUMERO = \{[^}]*Base: 1[^}]*Exceptionnel: 5[^}]*\}/,
    'apps/yield/prix.html doit porter la table NUMERO des cinq niveaux')
  assert.match(prix, /const avecChiffre = /,
    'apps/yield/prix.html doit porter le composeur avecChiffre')

  // ⚠ ET IL DOIT ETRE APPELE PARTOUT OU UNE PASTILLE EST RENDUE, DANS TOUT LE
  // DEPOT. La premiere version de ce test ne lisait que apps/yield/prix.html,
  // et sa phrase « aucun rendu de pastille n'affiche un nom nu » etait FAUSSE :
  // shared/prix-depart-jours.js rendait une QUATRIEME pastille, sur la MEME
  // ligne que les autres, avec le nom nu — « 3 · Haut » pour la suggestion et
  // « Haut » pour le prix de depart. Releve en review le 3 novembre 2026.
  // ⚠ ON LIT UNE FENETRE, PAS UNE INTERPOLATION EQUILIBREE. Une regexp qui
  // tente d'apparier les accolades d'un `${…}` imbrique coupe au premier `}`
  // et rend « n ? \`${n » — du code JUSTE declare fautif. La fenetre de
  // 140 caracteres apres la balise contient ce qu'on cherche sans avoir a
  // comprendre la syntaxe.
  const sites = []
  for (const f of fichiersCouleur()) {
    // ⚠ LES TESTS SONT HORS DU BALAYAGE : ils CITENT la pastille dans leurs
    // assertions, ils ne la rendent pas. Sans cette ligne, le test se
    // declarait fautif a travers ses propres voisins.
    if (!/\.(html|js)$/.test(f) || f.startsWith('tests/')) continue
    const code = lire(f)
    for (const m of code.matchAll(/class="(?:[^"]*\s)?yp-niv-badge[^"]*"[^>]*>/g)) {
      sites.push({ f, expr: code.slice(m.index + m[0].length, m.index + m[0].length + 140) })
    }
  }
  assert.ok(sites.length >= 4, `au moins 4 rendus de pastille attendus dans le depot, ${sites.length} trouves`)
  const nus = sites
    // ⚠ LE MARQUEUR EST LE NOM, pas la forme rendue : une pastille qui ecrit
    // « · » sans passer par une table de chiffres serait un libelle bricole.
    .filter(s => !/avecChiffre|chiffre|CHIFFRE_/i.test(s.expr))
    .map(s => `${s.f} : ${s.expr.slice(0, 70)}`)
  assert.deepEqual(nus, [],
    'ces pastilles affichent un niveau SANS son chiffre :\n' + nus.join('\n')
    + '\n\nRegle 2 de Thierry : le chiffre est toujours ecrit ; la couleur n est'
    + ` qu un repere.\n${REGLE}`)
})

test('LE TEST QUI COMPTE : toute declaration --niveau-* porte une valeur NOMMEE', () => {
  // ⚠ ON NE SAUTE AUCUN FICHIER. On releve CHAQUE declaration (jeton, valeur)
  // et on exige qu'elle figure dans une table nommee. La lecon vient de la
  // palette d'octobre : elle etait recopiee QUATRE fois, les copies
  // CONCORDAIENT, rien ne rougissait, et la cinquieme aurait diverge.
  const attendues = new Map()
  for (const f of SOURCES) attendues.set(f, ECHELLE.map(n => `--${n.jeton}:${n.valeur.toLowerCase()}`))
  const faits = []
  for (const f of fichiersCouleur()) {
    if (!/\.(css|html)$/.test(f)) continue
    for (const d of lire(f).match(/--niveau-[1-5]\s*:\s*[^;}]+/g) || []) {
      const [jeton, valeur] = d.split(':')
      faits.push({ f, cle: `${jeton.trim()}:${valeur.trim().toLowerCase()}` })
    }
  }
  const parFichier = new Map()
  for (const d of faits) {
    if (!parFichier.has(d.f)) parFichier.set(d.f, [])
    parFichier.get(d.f).push(d.cle)
  }
  const ecarts = []
  for (const [f, cles] of parFichier) {
    const reste = (attendues.get(f) || []).slice()
    for (const c of cles) {
      const i = reste.indexOf(c)
      if (i === -1) ecarts.push(`${f} : declaration NON ATTENDUE  ${c}`)
      else reste.splice(i, 1)
    }
    for (const r of reste) ecarts.push(`${f} : declaration ATTENDUE et ABSENTE  ${r}`)
  }
  for (const [f, att] of attendues) {
    if (!parFichier.has(f)) ecarts.push(`${f} : aucune declaration, ${att.length} attendue(s)`)
  }
  assert.deepEqual(ecarts, [],
    'les declarations de l echelle ne correspondent plus a ce qui est nomme :\n'
    + ecarts.join('\n')
    + '\n\nUne declaration NON ATTENDUE est une copie, ou une valeur changee.'
    + `\nUne declaration ABSENTE est une source amputee.\n${REGLE}`)
})

// ⚠⚠ LE TEST « CES HEXAS N'APPARAISSENT QUE DANS LES FICHIERS NOMMES » REVIENT
// LE 30 NOVEMBRE 2026, ET SON ABSENCE D'AVANT ETAIT UN RESULTAT.
//
// L'echelle d'encre n'en avait pas : trois de ses cinq gris ETAIENT les neutres
// du socle V5 (--ink, --line, --surface-2), donc les chercher ailleurs rougissait
// sur dix occurrences legitimes (mesure du 3 novembre). Un gris n'est pas
// distinctif. Le bleu acier, lui, l'est : retrouver #335E85 hors des fichiers
// nommes veut dire qu'une copie s'est installee, ou qu'un etat emprunte la
// couleur d'un niveau — exactement ce que ce lot retire de la Prediction de
// prix. Les COMMENTAIRES sont permis : on y explique les valeurs.

test('LE TEST QUI COMPTE : les cinq bleus ne vivent que dans la source, sa copie V5 et les replis du calendrier', () => {
  const PERMIS = new Set([SOURCE, COPIE_V5, 'shared/temperature-calendrier.js'])
  const sansCommentaires = (code) => code
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/(^|[^:'"\\])\/\/.*$/gm, '$1')
  const motif = new RegExp(ECHELLE.map(n => n.valeur.slice(1)).join('|'), 'i')
  const ailleurs = []
  for (const f of fichiersCouleur()) {
    if (f.startsWith('tests/') || PERMIS.has(f)) continue
    const m = motif.exec(sansCommentaires(lire(f)))
    if (m) ailleurs.push(`${f} : #${m[0]}`)
  }
  assert.deepEqual(ailleurs, [],
    'une valeur de l echelle apparait hors des fichiers nommes :\n' + ailleurs.join('\n')
    + '\nUne copie diverge un jour ; un etat qui emprunte la couleur d un niveau'
    + ' se lit comme ce niveau. Passer par var(--niveau-N), ou prendre un neutre.'
    + `\n${REGLE}`)
})

test('LE TEST QUI COMPTE : les trois retouches de la recette du 3 novembre 2026', () => {
  const prix = lire('apps/yield/prix.html')

  // ── 1. la case Base se detache du fond blanc ────────────────────────
  // « Case Base de "Votre grille" : meme contour que les pastilles, pour
  // qu'elle se detache du fond blanc. » Mesure : #F7F7F7 contre le blanc du
  // bloc, 1,07:1. Avec le contour : 3,36:1.
  //
  // ⚠ UN box-shadow INSET, PAS UNE BORDURE, et le test l'exige nommement.
  // Avec `border`, la case Base mesurait 112,8 px contre 110,8 pour ses
  // soeurs, son libelle tombait 1 px plus bas, et sa bordure droite doublait
  // le `gap: 1px` du conteneur. Un inset occupe zero place. Releve en review.
  const base = (prix.match(/\.yp-niv\.n-base\s*\{[^}]*\}/) || [])[0]
  assert.ok(base, 'la case Base doit avoir sa regle de contour')
  assert.match(base, /box-shadow:\s*inset 0 0 0 1px var\(--niveau-lisere\)/,
    'le contour de la case Base doit etre un inset : une bordure elargit la case')
  assert.doesNotMatch(base, /(^|[^-])border\s*:/,
    'pas de `border` sur la case Base — elle prendrait de la place dans la grille')

  // ── 2. plus de majuscules forcees sur un libelle de niveau ──────────
  // « Libelle partout en "1 · Base", sans majuscules forcees (grille et
  // pastille de ligne comprises). »
  //
  // ⚠ TOUTES LES REGLES, PAS LA PREMIERE — constat de review, prouve par
  // mutation : `match()` sans /g ne lisait que la premiere declaration, donc
  // la copie du @media (max-width: 640px) n'etait jamais inspectee. Un
  // `text-transform: uppercase` ajoute a la regle MOBILE laissait la suite
  // verte pendant que le telephone reaffichait « 1 · BASE ». C'est la regle
  // « LE MOBILE SUIT L'ORDINATEUR » qui se defaisait en silence.
  const forcees = []
  for (const sel of ['\\.yp-niv \\.n', '\\.yp-niveau']) {
    const regles = prix.match(new RegExp(sel + '(?![-\\w])[^{]*\\{[^}]*\\}', 'g')) || []
    if (!regles.length) { forcees.push(`${sel} : aucune regle trouvee`); continue }
    for (const r of regles) {
      if (/text-transform:\s*uppercase/.test(r)) forcees.push(`${sel} : ${r.trim().slice(0, 70)}`)
    }
  }
  assert.deepEqual(forcees, [],
    'un libelle de niveau est force en majuscules :\n' + forcees.join('\n')
    + '\nRecette du 3 novembre 2026 : « sans majuscules forcees », mobile compris.')

  // ── 3. le calendrier AirROI a quitte le bleu ────────────────────────
  // « Quitte le bleu (reserve au cliquable) et passe sur l'echelle d'encre,
  // Creux = niveau 1 … Pic = niveau 5, avec la meme legende. »
  //
  // ⚠ LE SAUT EST SUR LE 2, PAS SUR LE 4, et ce test l'epingle NIVEAU PAR
  // NIVEAU. Thierry a pose les deux bornes et laisse le milieu ; la mesure a
  // tranche : avec 1-2-3-5 les trois paliers bas sont a 1,11:1 et 1,22:1 l'un
  // de l'autre — une carte de chaleur a quatre paliers qui n'en restitue que
  // deux. Avec 1-3-4-5 : 1,36 / 2,31 / 4,73:1.
  const tc = lire('shared/temperature-calendrier.js')
  const ATTENDU = { creux: 1, modere: 3, favorable: 4, pic: 5 }
  const ecarts = []
  for (const [palier, n] of Object.entries(ATTENDU)) {
    if (!new RegExp(`--tc-${palier}:\\s*var\\(--niveau-${n}[,)]`).test(tc)) {
      ecarts.push(`--tc-${palier} doit renvoyer a --niveau-${n}`)
    }
  }
  assert.deepEqual(ecarts, [],
    'l echelle AirROI ne suit pas la correspondance mesuree :\n' + ecarts.join('\n'))

  // ⚠ PLUS AUCUNE COULEUR EN DUR SUR LES PALIERS — c'est ce qui garantit que
  // le calendrier porte la couleur DES NIVEAUX, et aucune autre. Le 3 novembre
  // ses quatre valeurs propres (216-217°, le bleu des actions) sont parties ;
  // le 30 novembre, les niveaux passent en bleu ACIER et le calendrier les
  // suit par ses renvois — a regarder en recette (spec-palette-niveaux-bleue §4).
  // ⚠ Les REPLIS sont permis et meme exiges (voir plus bas) : on refuse une
  // couleur en PREMIERE position, pas en repli.
  const enDur = []
  for (const m of tc.matchAll(/--tc-[a-z]+(?:-txt|-bord)?:\s*([^;\n]+)/g)) {
    if (!/^var\(/.test(m[1].trim())) enDur.push(m[0].trim())
  }
  assert.deepEqual(enDur, [],
    'ces paliers portent une couleur en dur au lieu d un renvoi :\n' + enDur.join('\n')
    + '\nUn palier porte la couleur de son NIVEAU, par renvoi : une couleur propre'
    + ' le detacherait de l echelle (et le bleu vif est reserve aux actions).')

  // ⚠ LE LISERE DOIT CONTRASTER AVEC SON PROPRE FOND — pas seulement exister.
  // Constat de review, prouve par mutation : l'assertion d'avant acceptait
  // `--tc-creux-bord: var(--niveau-1)`, c'est-a-dire un lisere de la couleur
  // du fond, donc pas de lisere du tout.
  const ECHELLE_V = Object.fromEntries(ECHELLE.map((n, i) => [i + 1, n.valeur]))
  const faibles = []
  for (const [palier, n] of Object.entries(ATTENDU)) {
    const m = new RegExp(`--tc-${palier}-bord:\\s*var\\(--niveau-([1-5])`).exec(tc)
    if (!m) { faibles.push(`--tc-${palier}-bord absent`); continue }
    const c = contraste(ECHELLE_V[m[1]], ECHELLE_V[n])
    if (c < 3) faibles.push(`--tc-${palier}-bord (--niveau-${m[1]}) est a ${c.toFixed(2)}:1 de son fond`)
  }
  assert.deepEqual(faibles, [],
    'un lisere ne se detache pas de son propre fond :\n' + faibles.join('\n'))

  // ⚠ ET LES QUATRE CONSOMMATEURS DOIVENT LE CONSOMMER. Constat de review,
  // prouve par mutation : remplacer les deux `border: 1px solid var(--tc-bord…)`
  // par `border: 0` laissait la suite VERTE pendant que toutes les cases
  // perdaient leur contour. C'est l'etat dans lequel .tc-badge se trouvait
  // DEJA — le seul des quatre a avoir ete oublie, et le plus repete.
  const sansBord = ['.tc-jour', '.tc-case', '.tc-badge', '.tc-pastille'].filter(sel => {
    const r = (tc.match(new RegExp('\\' + sel + '\\s*\\{[^}]*\\}')) || [])[0]
    return !r || !/border:\s*1px solid var\(--tc-bord/.test(r)
  })
  assert.deepEqual(sansBord, [],
    'ces elements posent un palier sans consommer son lisere :\n' + sansBord.join('\n')
    + '\nSans lisere, un palier pale est a 1,07:1 du fond blanc : la forme disparait.')

  // ⚠ ET LE MODULE RESTE AUTONOME. Constat de review : un renvoi sans repli
  // rend le jeton invalide si public/style.css n'est pas charge — et alors
  // `background: var(--tc-creux)` tombe a `transparent` ET `border` ne prend
  // pas son propre repli, parce que --tc-bord EST declare, il vaut l invalide.
  // Un calendrier entierement incolore et sans bords, sans une erreur.
  const sansRepli = []
  for (const m of tc.matchAll(/(--tc-[a-z-]+):\s*var\((--[a-z0-9-]+)\)/g)) sansRepli.push(`${m[1]} renvoie a ${m[2]} sans repli`)
  assert.deepEqual(sansRepli, [],
    'ces renvois n ont pas de repli :\n' + sansRepli.join('\n')
    + '\nCe module vit dans shared/ : il doit rendre quelque chose meme si la'
    + ' feuille qui porte l echelle n est pas chargee.')

  // ⚠ ET CHAQUE REPLI EST LA VALEUR DE LA SOURCE (30 novembre 2026). Un repli
  // reste a l'ancienne palette peint du gris la ou la page attend du bleu —
  // en silence, et seulement le jour ou la feuille manque.
  const replisFaux = []
  for (const m of tc.matchAll(/var\(--niveau-([1-5]),\s*(#[0-9A-Fa-f]{6})\)/g)) {
    if (m[2].toUpperCase() !== ECHELLE_V[m[1]].toUpperCase()) replisFaux.push(`var(--niveau-${m[1]}, ${m[2]}) : la source dit ${ECHELLE_V[m[1]]}`)
  }
  assert.deepEqual(replisFaux, [], 'ces replis ne suivent pas la source :\n' + replisFaux.join('\n'))
})

test('LE TEST QUI COMPTE : les six ecrans YieldFlow chargent la police V5', () => {
  // ⚠ DEUX MOITIES, ET UNE SEULE NE SUFFIT PAS. Le `<link>` telecharge la
  // fonte ; la classe `police-v5` l applique. Sans le lien, la classe rend un
  // repli systeme ; sans la classe, la fonte est telechargee pour rien — une
  // requete reseau payee sans effet, ce que personne ne verrait.
  //
  // ⚠ apps/yield/evenements.html est EXCLU et c est voulu : depuis le lot 4
  // (4a, 9 novembre 2026) c est une page du socle V5 (shared/theme.css), dont
  // la police vient du socle lui-meme — pas de la classe `police-v5` du socle
  // legacy, que ce test garde sur les six autres ecrans.
  const ECRANS = ['comparables', 'index', 'marche-global', 'marche-temperature', 'marche', 'prix']
  const sansLien = []
  const sansClasse = []
  // ⚠ UN ECRAN INTEGRE AU SOCLE V5 (lot 2 de l'integration, 15 novembre 2026)
  // tient sa police du socle, comme evenements.html : il charge
  // shared/theme.css (qui porte --font) et shared/ui.css (qui l'applique au
  // body). Pour lui, la « classe » qui applique la fonte, c'est ce socle — et
  // on l'exige au caractere, plus bas. Les autres gardent `police-v5`.
  const V5 = nom => /<link rel="stylesheet" href="\/shared\/theme\.css">/.test(lire(`apps/yield/${nom}.html`))
  for (const nom of ECRANS) {
    const src = lire(`apps/yield/${nom}.html`)
    if (!src.includes('fonts.googleapis.com/css2?family=Plus+Jakarta+Sans')) sansLien.push(nom)
    if (V5(nom)) {
      if (!/<link rel="stylesheet" href="\/shared\/ui\.css">/.test(src)) sansClasse.push(`${nom} (socle V5 sans ui.css)`)
    } else if (!/<body class="[^"]*police-v5/.test(src)) sansClasse.push(nom)
  }
  if (ECRANS.some(V5)) {
    assert.match(lire('shared/theme.css'), /--font: 'Plus Jakarta Sans'/, 'le socle V5 doit porter la fonte')
    assert.match(lire('shared/ui.css'), /^body \{[^}]*font-family: var\(--font\);/m, 'et ui.css doit l appliquer au body')
  }
  assert.deepEqual(sansLien, [], 'ces ecrans ne chargent pas la fonte :\n' + sansLien.join('\n'))
  assert.deepEqual(sansClasse, [], 'ces ecrans ne l appliquent pas :\n' + sansClasse.join('\n'))

  // Et la regle qui lie les deux doit exister dans la feuille.
  assert.match(lire(SOURCE), /body\.police-v5\s*\{\s*font-family:\s*var\(--font-v5\)/,
    'public/style.css doit porter `body.police-v5 { font-family: var(--font-v5) }`')
  assert.match(lire(SOURCE), /--font-v5:\s*'Plus Jakarta Sans'/,
    'le stack de police est ecrit UNE fois, dans public/style.css')

  // ⚠ LES CONTROLES N'HERITENT PAS `font-family` — releve en review. Sans
  // cette regle, le selecteur de logement en tete de chacun des six ecrans
  // reste en police du navigateur, a cote d'un libelle en Plus Jakarta Sans.
  // `comparables.html` ne portait AUCUN `font-family` : tout son formulaire.
  assert.match(lire(SOURCE),
    /body\.police-v5 :where\(input, select, button, textarea, optgroup\) \{ font-family: inherit; \}/,
    'public/style.css doit faire heriter la police aux controles de formulaire :'
    + ' sinon la police V5 s arrete au bord de chaque champ')

  // ⚠ LE PRECONNECT, parce qu'une feuille tierce BLOQUANTE sur six ecrans
  // coute un DNS et un TLS devant le premier affichage. Les pages V5 de
  // reference le portent ; ces ecrans ne l'avaient pas, et la version
  // precedente de ce test epinglait l'URL sans le voir.
  const sansPreconnect = ECRANS.filter(nom =>
    !/<link rel="preconnect" href="https:\/\/fonts\.googleapis\.com">/.test(lire(`apps/yield/${nom}.html`)))
  assert.deepEqual(sansPreconnect, [],
    'ces ecrans chargent la fonte sans preconnect :\n' + sansPreconnect.join('\n')
    + '\nUne feuille tierce bloquante sans preconnect paie un DNS + TLS avant'
    + ' le premier affichage (budget < 1 s de CLAUDE.md).')

  // ⚠ L URL DOIT ETRE CELLE DES PAGES V5, AU CARACTERE : meme fichier, donc
  // meme entree de cache. Une URL qui differe d un poids demanderait un second
  // telechargement pour la meme fonte.
  const urlV5 = (lire('pages/aujourdhui.html').match(/https:\/\/fonts\.googleapis\.com\/css2\?family=Plus\+Jakarta\+Sans[^"]*/) || [])[0]
  assert.ok(urlV5, 'pages/aujourdhui.html doit porter l URL de reference')
  for (const nom of ECRANS) {
    assert.ok(lire(`apps/yield/${nom}.html`).includes(urlV5),
      `apps/yield/${nom}.html doit charger EXACTEMENT l URL des pages V5 (${urlV5})`)
  }
})

// ⚠ LE PARCOURS DES COULEURS EST PLUS LARGE QUE CELUI DES JETONS : il prend
// aussi les .svg (shared/icons.svg peut peindre), et il ecarte TOUT chemin de
// maquette, pas seulement docs/maquettes — docs/specs/lot-menages-v5/maquette/
// existe, et une maquette n'est pas du code produit (constat de review du
// 2 novembre 2026).
function fichiersCouleur () {
  const out = []
  const marche = (rel) => {
    for (const e of fs.readdirSync(path.join(racine, rel || '.'), { withFileTypes: true })) {
      const r = rel ? `${rel}/${e.name}` : e.name
      if (e.name === 'node_modules' || e.name === '.git' || /maquette/i.test(r)) continue
      if (e.isDirectory()) { marche(r); continue }
      if (/\.(css|html|js|svg)$/.test(e.name)) out.push(r)
    }
  }
  marche('')
  return out
}

// ⚠ IL N'Y A QU'UN SEUL PARCOURS, fichiersCouleur(), depuis le 3 novembre
// 2026. Un second — fichiers() — a survecu quelques heures au retrait du test
// des hexas qui l'employait : plus appele nulle part, mais toujours la, avec
// sa propre liste d'exclusions. Un lecteur y aurait cru a deux parcours aux
// regles differentes. Releve en review.
