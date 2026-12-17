// tests/titres-de-mois.test.js — DETTE 207 : un titre de mois prend UNE
// majuscule, en tête, posée par le script. Jamais par le CSS
// `text-transform: capitalize`, qui en met une à CHAQUE mot.
//
// Pourquoi : `Intl` écrit le mois dans la langue de l'hôte, et l'espagnol écrit
// « diciembre de 2026 ». Le CSS l'affichait « Diciembre De 2026 » (relevé à la
// recette du lot 2b des pages V5, 17 décembre 2026, sur Prestataires ; même
// défaut sur /calendrier, /menages et le calendrier du marché). Invisible en
// français et en anglais, et invisible de jsdom, qui n'applique pas le CSS :
// d'où deux preuves, le texte peint et l'inventaire des règles.
//
// Le titre de la fenêtre de configuration de /menages est éprouvé dans
// tests/menages-mode-rang-dom.test.js (son banc y vit) ; Prestataires dans
// tests/prestataires-i18n.test.js.

const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { JSDOM } = require('jsdom')
const B = require('./outils/banc-calendrier.js')

const RACINE = path.join(__dirname, '..')
const lire = f => fs.readFileSync(path.join(RACINE, f), 'utf8')

// ─── 1. L'inventaire : où `capitalize` vit encore, et pourquoi c'est sans danger
// ⚠ UNE EXEMPTION SE COMPTE ET SE PROUVE. Chaque fichier ci-dessous garde sa
// règle parce que le texte qu'elle touche n'est PAS écrit par `Intl` dans la
// langue de l'hôte — et le test vérifie cette raison dans le source : le jour
// où l'un d'eux passe à `Intl`, il rougit ici.
const EXEMPTES = {
  // Le moteur de réservation écrit le mois depuis SA table (`t.mois`), un mot.
  'pages/book.html': { regles: 1, raison: /titre\.textContent = t\.mois\[/ },
  // La page de la prestataire écrit ses dates en français fixe.
  'apps/menages/public.html': { regles: 3, raison: /const moisLisible = d => d\.toLocaleDateString\('fr-FR'/ },
  // La Prédiction de prix écrit le mois depuis sa table française.
  'apps/yield/prix.html': { regles: 1, raison: /const nomMois = c => `\$\{MOIS\[/ }
}

function fichiersDuSite () {
  const out = []
  const parcourir = dossier => {
    for (const e of fs.readdirSync(path.join(RACINE, dossier), { withFileTypes: true })) {
      const rel = path.posix.join(dossier, e.name)
      if (e.isDirectory()) { if (!['node_modules', 'tests', 'docs', '.git', '.vercel'].includes(e.name)) parcourir(rel) } else if (/\.(css|html|js)$/.test(e.name)) out.push(rel)
    }
  }
  // Tout ce que le site sert au navigateur : les dossiers de pages et de
  // modules (`core/` compris, importé par /avis et qui injecte ses styles), et
  // les pages à la racine (`index.html`). Relecture 1, constat 1.
  for (const d of ['shared', 'pages', 'apps', 'components', 'public', 'core']) if (fs.existsSync(path.join(RACINE, d))) parcourir(d)
  for (const f of fs.readdirSync(RACINE)) if (f.endsWith('.html')) out.push(f)
  return out
}
// Les commentaires parlent de la règle sans l'appliquer : on les retire. ⚠ Les
// commentaires HTML D'ABORD, puis un `/*` seulement en début de ligne ou après
// un blanc, `{`, `}` ou `;` : « i18n/*.json » dans un commentaire HTML, ou
// `accept="image/*"`, ouvraient sinon un « commentaire » qui avalait des
// milliers de lignes (relecture 1, constat 1).
const sansCommentaires = s => s.replace(/<!--[\s\S]*?-->/g, '')
  .replace(/(^|[\s{};])\/\*[\s\S]*?\*\//g, '$1').replace(/(^|\s)\/\/.*$/gm, '$1')
// La règle CSS, en toute casse, et sa forme JavaScript (constat 2).
const REGLE = /text-transform\s*:\s*capitalize|textTransform\s*[:=]\s*['"`]capitalize/gi
const compter = s => (sansCommentaires(s).match(REGLE) || []).length

test('LE TEST QUI COMPTE : aucune règle capitalize hors des trois exemptions prouvées', () => {
  const fichiers = fichiersDuSite()
  for (const f of ['shared/ui.css', 'shared/temperature-calendrier.js', 'index.html', 'core/avis/fenetre-evaluation.js']) assert.ok(fichiers.includes(f), `le parcours voit ${f}`)
  const trouves = Object.fromEntries(fichiers.map(f => [f, compter(lire(f))]).filter(([, n]) => n > 0))
  const attendus = Object.fromEntries(Object.entries(EXEMPTES).map(([f, e]) => [f, e.regles]))
  assert.deepEqual(trouves, attendus,
    'un capitalize de plus met une majuscule à chaque mot d un mois écrit par Intl (« Diciembre De 2026 »)')
  for (const [f, e] of Object.entries(EXEMPTES)) assert.match(lire(f), e.raison, `${f} : la raison de l exemption ne tient plus`)
})

// ─── 2. /calendrier : le titre du mois, au téléphone ─────────────────────────
const BIEN = {
  id: 'B1', name: 'Ofuro Futari', provider: 'channex', capacity: 2, currency: 'EUR',
  pilote_tarifaire: 'calendrier', provider_property_id: 'P1', base_price: null,
  included_guests: 2, extra_guest_fee: 0
}

test('/calendrier : « Diciembre de 2026 », « Décembre 2026 », « December 2026 »', () => {
  for (const [langue, attendu] of [['es', 'Diciembre de 2026'], ['fr', 'Décembre 2026'], ['en', 'December 2026']]) {
    const b = B.monter({ large: false })
    b.window.I18n.lang = langue
    B.peupler(b, { biens: [BIEN], jours: 3, mois: '2026-12' })
    const titre = b.doc.querySelector('.cal-mois__nav b')
    assert.ok(titre, 'le titre du mois est rendu')
    assert.equal(titre.textContent, attendu, langue)
  }
})

// ─── 3. Le calendrier du marché (module commun aux deux pages du marché) ─────
function monterTemperature (langue) {
  const dom = new JSDOM('<!doctype html><div id="a"></div><div id="b"></div>', { runScripts: 'outside-only' })
  dom.window.eval(lire('shared/temperature-calendrier.js').replace(/^export /gm, '')
    + '\nwindow.__tc = { monterCalendrierTemperature, monterAnneeTemperature, parlerLangue }')
  const tc = dom.window.__tc
  if (langue) tc.parlerLangue({ lang: langue, t: k => k, date: (d, o) => new Intl.DateTimeFormat(langue, o).format(d) })
  return { tc, doc: dom.window.document }
}
const joursDe = m => Array.from({ length: 31 }, (_, i) => ({ jour: `${m}-${String(i + 1).padStart(2, '0')}`, niveau: 'modere',
  week_end: false, evenement: null, sens: { saison: 'neutre', semaine: 'neutre', evenement: 'neutre', demande: 'neutre' } }))

test('calendrier du marché : une majuscule en tête, dans la navigation et dans la vue des douze mois', () => {
  for (const [langue, attendu] of [['es', 'Diciembre de 2026'], ['fr', 'Décembre 2026'], ['en', 'December 2026'], [null, 'Décembre 2026']]) {
    const { tc, doc } = monterTemperature(langue)
    tc.monterCalendrierTemperature(doc.getElementById('a'), joursDe('2026-12'))
    tc.monterAnneeTemperature(doc.getElementById('b'), joursDe('2026-12'), { premierMois: '2026-12', nbMois: 1 })
    assert.equal(doc.querySelector('#a .tc-nav h3').textContent, attendu, `${langue} : navigation`)
    assert.equal(doc.querySelector('#b .tc-mois h3').textContent, attendu, `${langue} : douze mois`)
  }
})
