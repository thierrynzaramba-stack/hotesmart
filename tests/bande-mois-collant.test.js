// tests/bande-mois-collant.test.js
// LE NOM DU MOIS RESTE À L'ÉCRAN QUAND ON FAIT DÉFILER LES JOURS
// (demande de Thierry, 22 décembre 2026, page Ménages au téléphone).
//
// Avant : la bande des dates (shared/bande-jours.js, partagée par le
// Calendrier et la page Ménages) n'écrivait le mois qu'au-dessus du PREMIER
// jour, dans une cellule de 46 px. Dès qu'on faisait défiler vers la droite,
// il sortait de l'écran — on ne savait plus dans quel mois on était.
//
// Après : une cellule PAR MOIS, étalée sur ses jours (`grid-column: span N`),
// et le nom dans `.cal-bande__mois-nom`, collant au bord de départ. Le collant
// ne peut pas sortir de sa cellule : c'est ce qui fait que le mois suivant le
// pousse, et c'est pourquoi la cellule doit couvrir le mois entier.
//
// ⚠ Ce que ces tests ne voient pas : la mise en page réelle. jsdom ne calcule
// aucune position. Le comportement a été MESURÉ dans un Chrome sans tête, aux
// deux largeurs et sur les deux écrans (spec du lot, §3) ; ici on tient les
// trois conditions qui le rendent possible — le découpage par mois, la règle
// collante, et l'absence d'un `overflow` qui lui volerait son conteneur.

const test = require('node:test')
const assert = require('node:assert')
const fs = require('fs')
const path = require('path')
const { pathToFileURL } = require('url')
const { JSDOM } = require('jsdom')

const RACINE = path.join(__dirname, '..')
const lire = (...p) => fs.readFileSync(path.join(RACINE, ...p), 'utf8')
const sansCommentairesCss = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '')
const sansCommentairesJs = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').split('\n').filter(l => !/^\s*\/\//.test(l)).join('\n')

const charger = () => import(pathToFileURL(path.join(RACINE, 'shared', 'bande-jours.js')).href)

// Les jours sont PASSÉS à la fonction, qui ne lit aucune horloge : des dates
// figées sont donc la bonne forme ici (règle du dépôt).
function fenetre (debut, n) {
  const jours = []
  const base = new Date(debut + 'T12:00:00Z')
  for (let i = 0; i < n; i++) {
    const d = new Date(base); d.setUTCDate(d.getUTCDate() + i)
    jours.push(d.toISOString().slice(0, 10))
  }
  return jours
}

async function rendre (debut, n) {
  const { bandeJoursHtml } = await charger()
  const jours = fenetre(debut, n)
  const r = bandeJoursHtml({ jours, langue: 'fr', aujourdhui: debut, esc: s => String(s) })
  const doc = new JSDOM(`<div id="m">${r.mois}</div><div id="j">${r.jours}</div>`).window.document
  const cellules = [...doc.querySelectorAll('#m > .cal-bande__mois')]
  return {
    jours,
    cellules,
    span: c => Number((/grid-column:\s*span\s+(\d+)/.exec(c.getAttribute('style') || '') || [])[1]),
    nbJours: doc.querySelectorAll('#j > .cal-bande__jour').length,
    enfantsMois: doc.querySelector('#m').children.length
  }
}

test('UNE CELLULE PAR MOIS, étalée sur exactement ses jours — et les colonnes restent alignées', async () => {
  // 22 déc. 2026 + 91 jours : 10 jours de décembre, janvier, février, 22 de mars.
  const r = await rendre('2026-12-22', 91)
  assert.strictEqual(r.nbJours, 91, 'la ligne des jours garde une cellule par jour')
  assert.strictEqual(r.enfantsMois, 4, 'quatre mois dans la fenêtre : quatre cellules, pas 91')
  assert.deepStrictEqual(r.cellules.map(r.span), [10, 31, 28, 22])
  assert.strictEqual(r.cellules.map(r.span).reduce((a, b) => a + b, 0), r.jours.length,
    'la somme des étalements vaut le nombre de jours : sinon la ligne des mois glisse par rapport aux dates')
})

test('CHAQUE MOIS PORTE SON NOM dans l\'élément collant, y compris le mois entamé du début', async () => {
  const r = await rendre('2026-12-22', 91)
  const noms = r.cellules.map(c => {
    const n = c.querySelectorAll('.cal-bande__mois-nom')
    assert.strictEqual(n.length, 1, 'un seul nom par mois')
    return n[0].textContent.toLowerCase()
  })
  assert.ok(noms[0].includes('décembre') && noms[0].includes('2026'), `premier mois nommé : ${noms[0]}`)
  assert.ok(noms[1].includes('janvier') && noms[1].includes('2027'), `janvier 2027 : ${noms[1]}`)
  assert.ok(noms[3].includes('mars'), `le dernier mois, même partiel, est nommé : ${noms[3]}`)
  for (const c of r.cellules) {
    assert.ok(c.classList.contains('cal-bande__mois--debut'), 'chaque cellule ouvre un mois (liseré de début)')
  }
})

test('UN MOIS D\'UN SEUL JOUR en bout de fenêtre a sa cellule (span 1), et une fenêtre d\'un mois en a une', async () => {
  const fin = await rendre('2026-11-02', 30) // 2 → 30 novembre, puis le 1er décembre
  assert.deepStrictEqual(fin.cellules.map(fin.span), [29, 1])
  const seul = await rendre('2027-02-01', 28)
  assert.deepStrictEqual(seul.cellules.map(seul.span), [28])
})

test('LE NOM DU MOIS EST COLLANT au bord de départ, juste après l\'angle (--cal-col)', () => {
  const css = sansCommentairesCss(lire('shared', 'ui.css'))
  const m = /\.cal-bande__mois-nom\s*\{([^}]*)\}/.exec(css)
  assert.ok(m, 'la règle .cal-bande__mois-nom existe')
  assert.match(m[1], /position:\s*sticky/, 'collant')
  assert.match(m[1], /inset-inline-start:\s*(calc\()?var\(--cal-col/,
    'calé sur la largeur de l\'angle : à l\'ordinateur il ne passe pas dessous, au téléphone (--cal-col: 0) il colle au bord')
})

test('AUCUN overflow ne vole son conteneur au collant entre le nom et le porteur qui défile', () => {
  // Un overflow autre que visible sur un ancêtre en ferait le conteneur de
  // référence du collant : le nom ne bougerait plus, sans aucune erreur.
  // (Garde négative : elle passe aussi contre le code d'avant.)
  const css = sansCommentairesCss(lire('shared', 'ui.css'))
  const cibles = ['.cal-bande', '.cal-bande__corps', '.cal-bande__l', '.cal-bande__mois', '.cal-bande__mois-nom', '.cal-bande__mois--debut']
  const regles = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)]
  for (const [, selecteurs, corps] of regles) {
    for (const sel of selecteurs.split(',').map(s => s.trim())) {
      const dernier = sel.split(/\s+/).pop()
      if (!cibles.includes(dernier)) continue
      assert.ok(!/overflow(-x|-y|-inline|-block)?\s*:\s*(hidden|auto|scroll|clip)/.test(corps),
        `« ${sel} » pose un overflow qui casserait le nom collant`)
    }
  }
})

test('PAGE MÉNAGES : la bande défile avec le planning (scrollLeft), condition du collant', () => {
  // L'en-tête vit hors du défilement vertical ; il est un conteneur
  // `overflow: hidden` qu'on fait défiler par scrollLeft. Le collant suit ce
  // défilement-là. Une synchronisation par `transform` le laisserait figé.
  const page = sansCommentairesJs(lire('pages', 'menages.html'))
  assert.match(page, /teteEl\.scrollLeft\s*=\s*scrollEl\.scrollLeft/)
  assert.ok(!/teteEl\.style\.transform/.test(page), 'pas de synchronisation par transform')
})
