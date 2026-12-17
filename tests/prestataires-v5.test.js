// tests/prestataires-v5.test.js
// Spec : docs/specs/spec-pages-v5-prestataires.md (lot 2a, habillage V5)
//
// CE QUE CES TESTS DEFENDENT : la page Prestataires est passée en V5 SANS que
// sa logique bouge. Le socle V5 est là, l'ancien n'y est plus, aucune couleur
// n'est codée en dur, et chaque variable de l'ancien vocabulaire que la page
// emploie encore est TRADUITE en jeton V5 — une variable oubliée ne fait pas
// d'erreur, elle rend simplement une couleur vide.

const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

const racine = path.join(__dirname, '..')
const PAGE = fs.readFileSync(path.join(racine, 'apps/menages/prestataires.html'), 'utf8')
const THEME = fs.readFileSync(path.join(racine, 'shared/theme.css'), 'utf8')
const UI = fs.readFileSync(path.join(racine, 'shared/ui.css'), 'utf8')

// La page sans ses commentaires (HTML, CSS et JS) : c'est ce qui s'affiche ou
// s'exécute. Les commentaires d'historique ont le droit de citer l'ancien.
const SANS_COMMENTAIRES = PAGE
  .replace(/<!--[\s\S]*?-->/g, '')
  .replace(/\/\*[\s\S]*?\*\//g, '')
  .replace(/(^|[^:'"`])\/\/[^\n]*/g, '$1')

test('le socle V5 est charge, l ancien ne l est plus', () => {
  assert.match(PAGE, /href="\/shared\/theme\.css"/)
  assert.match(PAGE, /href="\/shared\/ui\.css"/)
  assert.match(PAGE, /<script src="\/shared\/i18n\/i18n\.js"><\/script>/)
  assert.match(PAGE, /<script src="\/shared\/nav\.js"><\/script>/)
  assert.match(PAGE, /<header class="topbar">/)
  assert.match(PAGE, /<nav class="bottombar"/)
  assert.match(PAGE, /HSNav\.renderMenu\(\{/)
  assert.match(PAGE, /HSNav\.render\(\{ peutLire \}\)/)
  assert.ok(!/\/public\/style\.css/.test(PAGE), 'la page charge encore l ancienne feuille')
  assert.ok(!/renderSidebar|components\/sidebar/.test(SANS_COMMENTAIRES), 'la page appelle encore l ancien menu latéral')
  assert.ok(!/class="(layout|sidebar)"/.test(PAGE), 'le squelette de l ancien menu est encore là')
})

test('le menu V5 se pose DANS init(), jamais au niveau du module', () => {
  // ⚠ Les tests DOM de cette page évaluent le module SANS appeler `init()` :
  // un `I18n.init()` au niveau du module y lèverait (I18n n'existe pas dans
  // jsdom), et masquerait tous les autres garde-fous de la page.
  const init = SANS_COMMENTAIRES.match(/async function init\(\) \{([\s\S]*?)\n {2}\}/)
  assert.ok(init, 'init() est introuvable')
  for (const appel of ['await I18n.init()', 'HSNav.renderMenu(', 'HSNav.render(', 'I18n.apply(document)']) {
    assert.ok(init[1].includes(appel), `${appel} n est plus dans init()`)
  }
  const module = SANS_COMMENTAIRES.slice(SANS_COMMENTAIRES.indexOf('<script type="module">'))
  const horsInit = module.replace(/async function init\(\) \{[\s\S]*?\n {2}\}/, '')
  assert.ok(!/I18n\.init\(|HSNav\./.test(horsInit), 'un appel du socle V5 est sorti de init()')
})

// ⚠ RÈGLE 19 : CE TEST ET LE DERNIER SONT VERTS CONTRE L'ANCIENNE PAGE
// (mesuré sur `74f266c8`). Ce sont des gardes de NON-RÉGRESSION : l'habillage
// ne doit rien retirer de ce que la page faisait déjà.
test('la page reste non delegable, et sa garde passe avant la session', () => {
  const garde = SANS_COMMENTAIRES.indexOf('await exigerCompteProprePage(')
  assert.ok(garde > 0)
  assert.ok(garde < SANS_COMMENTAIRES.indexOf('requireAuth()'), 'la garde passe après la session')
})

test('le retour vers Menages existe, sans texte neuf', () => {
  assert.match(PAGE, /<a class="prs-retour" href="\/menages">[\s\S]*?data-i18n="nav\.cleaning"/)
})

test('AUCUN HEXA dans ce qui s affiche ou s execute', () => {
  const hexas = SANS_COMMENTAIRES.replace(/href="[^"]*"/g, '').match(/#[0-9a-f]{6}\b|#[0-9a-f]{3}\b/gi) || []
  assert.deepEqual(hexas, [], `couleurs codées en dur : ${hexas.join(', ')}`)
})

test('AUCUN PICTOGRAMME dans ce qui s affiche', () => {
  // `Emoji_Presentation` et le sélecteur de variante U+FE0F : un pictogramme
  // affiché en couleur. Les signes texte ✓ ✕ ✎ ⚠, déjà employés par les pages
  // V5, restent permis.
  const pictos = SANS_COMMENTAIRES.match(/\p{Emoji_Presentation}|️/gu) || []
  assert.deepEqual(pictos, [], `pictogrammes affichés : ${pictos.join(' ')}`)
  // ⚠ DEPUIS LE LOT 2B, LES TEXTES VIVENT DANS LES DICTIONNAIRES : la règle les
  // suit là, dans les trois langues.
  for (const langue of ['fr', 'en', 'es']) {
    const dico = JSON.parse(fs.readFileSync(path.join(racine, `shared/i18n/${langue}.json`), 'utf8'))
    const textes = Object.entries(dico).filter(([k]) => k.startsWith('prs.')).map(([, v]) => v).join('\n')
    const enDico = textes.match(/\p{Emoji_Presentation}|️/gu) || []
    assert.deepEqual(enDico, [], `${langue} : pictogrammes dans les textes prs.* : ${enDico.join(' ')}`)
  }
  // L'ancien bouton « 📋 » n'avait que son survol pour dire ce qu'il faisait :
  // il porte un mot, « Copier » en français.
  assert.match(PAGE, /class="btn-copy"[^>]*>\$\{echapper\(t\('prs\.copier'\)\)\}<\/button>/)
  const FR = JSON.parse(fs.readFileSync(path.join(racine, 'shared/i18n/fr.json'), 'utf8'))
  assert.equal(FR['prs.copier'], 'Copier')
})

test('CHAQUE VARIABLE EMPLOYEE EXISTE : jeton V5 ou traduite par la page', () => {
  const v5 = new Set([...(THEME + UI).matchAll(/(--[\w-]+)\s*:/g)].map(m => m[1]))
  const shim = PAGE.match(/\.prs, \.copy-toast \{([\s\S]*?)\}/)
  assert.ok(shim, 'la correspondance des anciennes variables a disparu')
  const traduites = new Set([...shim[1].matchAll(/(--[\w-]+)\s*:/g)].map(m => m[1]))
  // Chaque traduction pointe vers un jeton V5 qui existe.
  for (const m of shim[1].matchAll(/(--[\w-]+)\s*:\s*var\((--[\w-]+)\)/g)) {
    assert.ok(v5.has(m[2]), `${m[1]} est traduite vers ${m[2]}, qui n existe pas en V5`)
  }
  const employees = new Set([...SANS_COMMENTAIRES.matchAll(/var\((--[\w-]+)/g)].map(m => m[1]))
  const orphelines = [...employees].filter(x => !v5.has(x) && !traduites.has(x))
  assert.deepEqual(orphelines, [], `variables sans valeur : ${orphelines.join(', ')}`)
})

test('les classes empruntees a l ancienne feuille ont un style, SANS gagner en force', () => {
  for (const sel of [':where(.prs) .btn ', ':where(.prs) .btn-primary', ':where(.prs) .section-title', ':where(.prs) .form-input', ':where(.prs) .btn-danger']) {
    assert.ok(PAGE.includes(sel), `${sel.trim()} n a plus de style`)
  }
  // ⚠ Relecture 1, constat 1 : écrite `.prs .form-input` (deux classes), la
  // règle écrasait la largeur de `.visibility-select`, `.rang-select` et
  // `.rang-num` (une classe), qui gagnaient jusque-là par l'ordre.
  const style = PAGE.slice(PAGE.indexOf('<style>'), PAGE.indexOf('</style>')).replace(/\/\*[\s\S]*?\*\//g, '')
  assert.ok(!/(^|[\s,}])\.prs \.(btn|btn-primary|btn-danger|section-title|form-input)\b/.test(style),
    'une classe reprise de l ancienne feuille est écrite `.prs .x`, plus forte que les règles de la page')
  // Et les trois règles de largeur viennent APRÈS la règle reprise : c'est
  // l'ordre qui les fait gagner, à force égale.
  const iForm = style.indexOf(':where(.prs) .form-input')
  for (const cl of ['.visibility-select', '.rang-select', '.rang-num']) {
    assert.ok(style.indexOf(cl + ' {') > iForm, `${cl} est déclarée avant la règle reprise : elle perdrait`)
  }
})

// ⚠ RETOURNÉ AU LOT 2B (dette 202, spec §9) : la page parlait français en dur
// et gardait `<html lang="fr">` sans recharger ; elle parle maintenant la langue
// de l'hôte, et recharge au changement de langue comme toutes les pages V5.
// Ce qui ne change pas : les traductions ne bloquent jamais le chargement.
test('le menu V5 et les traductions ne bloquent jamais le chargement ; la page suit la langue de l hote', () => {
  const init = SANS_COMMENTAIRES.match(/async function init\(\) \{([\s\S]*?)\n {2}\}/)[1]
  const iTry = init.indexOf('try {'); const iI18n = init.indexOf('await I18n.init()'); const iCatch = init.indexOf('} catch')
  const iCharge = init.indexOf('await loadProperties()')
  assert.ok(iTry >= 0 && iTry < iI18n && iI18n < iCatch && iCatch < iCharge,
    'I18n.init() n est plus dans un try placé avant le chargement des données')
  assert.match(init, /addEventListener\('i18n:changed', \(\) => location\.reload\(\)\)/)
  assert.ok(!/documentElement\.lang = 'fr'/.test(SANS_COMMENTAIRES), 'la page force encore le français sur <html>')
  assert.match(init, /\[data-bind="initials"\]/)
})

test('les ouvertures directes depuis /menages sont intactes', () => {
  assert.match(SANS_COMMENTAIRES, /url\.get\('presta'\)/)
  assert.match(SANS_COMMENTAIRES, /url\.get\('nouveau'\) === '1'/)
})
