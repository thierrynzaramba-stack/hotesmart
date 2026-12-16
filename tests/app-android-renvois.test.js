// tests/app-android-renvois.test.js
//
// Dette 197 (docs/kb/dettes-v1.md) : une page qui n'est qu'un RENVOI en
// JavaScript, sans shared/nav.js, doit noter l'application Android AVANT de
// renvoyer. Ouverte en premier dans l'application (lien d'un e-mail, d'un SMS),
// elle est le seul document dont le référent dit `android-app://…` ; après le
// renvoi, la page suivante ne le voit plus — et la rubrique Abonnement
// montrerait offres et paiement, ce que le Play Store refuse.
//
// Ce que ce fichier tient :
//   - les pages de renvoi sont TROUVÉES, pas listées : toute page HTML du site
//     dont le corps est vide, qui renvoie par `location.replace(` et qui ne
//     charge pas nav.js. Une page de renvoi ajoutée demain est donc couverte ;
//   - chacune note le fait exactement quand la règle de shared/app-android.js
//     le reconnaît, en EXÉCUTANT ses scripts, référent par référent ;
//   - la note est placée avant tout renvoi, script ou balise meta ;
//   - un stockage refusé ne casse pas le renvoi ;
//   - le texte de la note est le même partout (hors /abonnement, qui porte la
//     sienne dans son propre script, tenue par tests/app-android.test.js).

const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { JSDOM, VirtualConsole } = require('jsdom')

const RACINE = path.join(__dirname, '..')
const lire = (f) => fs.readFileSync(path.join(RACINE, f), 'utf8')
const chargerModule = () => import('data:text/javascript,' + encodeURIComponent(lire('shared/app-android.js')))

const NOTE = "<script>(function () { try { var r = String(document.referrer || ''), a = 'android-app://com.hotesmart.app'; if (r === a || r.indexOf(a + '/') === 0) sessionStorage.setItem('hs_app_android', '1') } catch (e) {} })()</script>"

const REFERENTS = [
  'android-app://com.hotesmart.app',
  'android-app://com.hotesmart.app/',
  'android-app://com.hotesmart.app/chemin',
  'android-app://com.hotesmart.apple/',
  'android-app://com.autre.app/',
  'https://www.hotesmart.com/pages/aujourdhui',
  ''
]

const EXCLUS = new Set(['node_modules', 'docs', 'tests', 'migrations', 'scripts', 'supabase'])
function pagesHtml (dossier = RACINE, acc = []) {
  for (const e of fs.readdirSync(dossier, { withFileTypes: true })) {
    if (e.name.startsWith('.') || EXCLUS.has(e.name)) continue
    const p = path.join(dossier, e.name)
    if (e.isDirectory()) pagesHtml(p, acc)
    else if (e.name.endsWith('.html')) acc.push(path.relative(RACINE, p).split(path.sep).join('/'))
  }
  return acc
}

const scriptsEnLigne = (html) => [...html.matchAll(/<script(\s[^>]*)?>([\s\S]*?)<\/script>/g)]
  .filter(m => !/\bsrc\s*=/.test(m[1] || '')).map(m => m[2])

function estUnRenvoi (html) {
  const corps = html.match(/<body[^>]*>([\s\S]*?)<\/body>/)
  const vide = corps && corps[1].replace(/<!--[\s\S]*?-->/g, '').trim() === ''
  // nav.js CHARGÉ, pas seulement nommé dans un commentaire.
  const chargeNav = /<script[^>]*\bsrc\s*=\s*["'][^"']*nav\.js/.test(html)
  return vide && !chargeNav && scriptsEnLigne(html).some(s => s.includes('location.replace('))
}

const RENVOIS = pagesHtml().filter(f => estUnRenvoi(lire(f))).sort()

function executer (page, { referent = '', stockageRefuse = false } = {}) {
  const options = {
    url: 'https://www.hotesmart.test/' + page.replace(/\.html$/, ''),
    runScripts: 'outside-only',
    virtualConsole: new VirtualConsole() // jsdom ne navigue pas : on tait ses plaintes
  }
  if (referent) options.referrer = referent
  const w = new JSDOM('<!doctype html><html><head></head><body></body></html>', options).window
  if (stockageRefuse) Object.defineProperty(w, 'sessionStorage', { get () { throw new Error('refusé') } })
  for (const s of scriptsEnLigne(lire(page))) w.eval(s)
  return w
}

test('les pages de renvoi sont trouvées, dont les quinze de la dette 197 et /abonnement', () => {
  const attendues = [
    'pages/abonnement.html', 'pages/connexions.html', 'pages/compte.html', 'pages/index.html',
    'pages/biens-calendrier.html', 'pages/calendrier-mobile.html',
    'apps/agent-ai/analyze.html', 'apps/agent-ai/config.html', 'apps/agent-ai/knowledge.html',
    'apps/agent-ai/messagerie.html', 'apps/agent-ai/messages.html',
    'apps/menages/index.html', 'apps/menages/garde.html',
    'apps/reservation-directe/paiements.html', 'apps/serrures/index.html', 'apps/sms/index.html'
  ]
  for (const f of attendues) assert.ok(RENVOIS.includes(f), 'page de renvoi non trouvée : ' + f)
  // Une page d'écran (nav.js, corps plein) n'est pas un renvoi.
  assert.ok(!RENVOIS.includes('pages/aujourdhui.html'))
  assert.ok(!RENVOIS.includes('pages/onboarding.html'))
})

test('LE TEST QUI COMPTE : chaque page de renvoi note l\'application exactement quand la règle la reconnaît', async () => {
  const { vientDeLApplication, CLE } = await chargerModule()
  for (const page of RENVOIS) {
    for (const ref of REFERENTS) {
      const w = executer(page, { referent: ref })
      const note = w.sessionStorage.getItem(CLE) === '1'
      assert.equal(note, vientDeLApplication(w.document.referrer), `${page} et la règle d'accord pour ${ref || '(vide)'}`)
    }
  }
})

test('la note est placée avant tout renvoi, script ou balise meta', () => {
  for (const page of RENVOIS) {
    const html = lire(page).replace(/<noscript>[\s\S]*?<\/noscript>/g, '')
    const note = html.indexOf("sessionStorage.setItem('hs_app_android'")
    assert.ok(note > 0, page + ' : pas de note')
    const renvoi = html.indexOf('location.replace(')
    assert.ok(note < renvoi, page + ' : la note vient après location.replace')
    const meta = html.search(/http-equiv=["']refresh/i)
    if (meta !== -1) assert.ok(note < meta, page + ' : la note vient après la balise meta de renvoi')
  }
})

test('un stockage refusé ne casse pas le renvoi', () => {
  for (const page of RENVOIS) {
    assert.doesNotThrow(() => executer(page, { referent: 'android-app://com.hotesmart.app/', stockageRefuse: true }), page)
  }
})

test('le texte de la note est le même dans chaque page de renvoi (hors /abonnement)', () => {
  for (const page of RENVOIS) {
    if (page === 'pages/abonnement.html') continue
    const html = lire(page)
    assert.equal(html.split(NOTE).length - 1, 1, page + ' : la note doit apparaître une fois, à l\'identique')
  }
})
