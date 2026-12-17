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
//     sans corps ou à corps vide, qui ne charge pas /shared/nav.js et qui
//     renvoie — `location.replace(`, `location.assign(`, `location.href =`,
//     `location =`, ou une balise meta refresh hors <noscript> (review 1,
//     constat 1). Une page de renvoi ajoutée demain est donc couverte ;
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

// Les mêmes cas que tests/app-android.test.js, AVEC la valeur attendue : un
// banc qui viderait les référents non-http rendrait sinon « faux = faux »
// partout, et le test resterait vert sans rien prouver (review 1, constat 2).
const REFERENTS = [
  ['android-app://com.hotesmart.app', true],
  ['android-app://com.hotesmart.app/', true],
  ['android-app://com.hotesmart.app/chemin', true],
  ['android-app://com.hotesmart.apple/', false],
  ['android-app://com.hotesmart.ap/', false],
  ['android-app://com.autre.app/', false],
  ['https://www.hotesmart.com/pages/aujourdhui', false],
  ['https://com.hotesmart.app/', false],
  ['', false]
]

// Les façons de renvoyer en JavaScript.
const RENVOI_JS = /location\.(replace|assign)\(|location\.href\s*=[^=]|(^|[^.\w])location\s*=[^=]/
const sansNoscript = (html) => html.replace(/<noscript>[\s\S]*?<\/noscript>/g, '')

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
  const vide = !corps || corps[1].replace(/<!--[\s\S]*?-->/g, '').trim() === ''
  // /shared/nav.js CHARGÉ, pas seulement nommé dans un commentaire, ni un
  // autre fichier dont le nom finirait par nav.js.
  const chargeNav = /<script[^>]*\bsrc\s*=\s*["'][^"']*\/shared\/nav\.js/.test(html)
  const renvoie = scriptsEnLigne(html).some(s => RENVOI_JS.test(s)) ||
    /http-equiv\s*=\s*["']refresh/i.test(sansNoscript(html))
  return vide && !chargeNav && renvoie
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
    for (const [ref, attendu] of REFERENTS) {
      const w = executer(page, { referent: ref })
      assert.equal(w.document.referrer, ref, 'le banc pose le référent tel quel')
      const note = w.sessionStorage.getItem(CLE) === '1'
      assert.equal(note, vientDeLApplication(ref), `${page} et la règle d'accord pour ${ref || '(vide)'}`)
      assert.equal(note, attendu, `${page} : ${ref || '(vide)'}`)
    }
  }
})

test('la note est placée avant tout renvoi, script ou balise meta', () => {
  for (const page of RENVOIS) {
    const html = sansNoscript(lire(page))
    const note = html.indexOf("sessionStorage.setItem('hs_app_android'")
    assert.ok(note > 0, page + ' : pas de note')
    const renvoi = html.search(RENVOI_JS)
    if (renvoi !== -1) assert.ok(note < renvoi, page + ' : la note vient après le renvoi en JavaScript')
    const meta = html.search(/http-equiv=["']refresh/i)
    if (meta !== -1) assert.ok(note < meta, page + ' : la note vient après la balise meta de renvoi')
  }
})

test('un stockage refusé ne fait pas lever la note (le script de renvoi qui suit s\'exécute donc)', () => {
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

test('la page d\'accueil publique (index.html) note l\'application avant son renvoi vers l\'accueil connecté', async () => {
  // Hors des pages de renvoi (son corps est la page commerciale), mais elle
  // renvoie un visiteur connecté — et c'est elle que vise le lien de
  // confirmation d'un changement d'e-mail (review 1, hors du diff).
  const { CLE } = await chargerModule()
  const html = lire('index.html')
  const sonde = scriptsEnLigne(html)[0]
  assert.ok(sonde.indexOf("sessionStorage.setItem('hs_app_android'") < sonde.indexOf('location.replace('), 'la note avant le renvoi')
  for (const [ref, attendu] of REFERENTS) {
    const options = { url: 'https://www.hotesmart.test/', runScripts: 'outside-only', virtualConsole: new VirtualConsole() }
    if (ref) options.referrer = ref
    const w = new JSDOM('<!doctype html><html><head></head><body></body></html>', options).window
    w.localStorage.setItem('sb-test-auth-token', '{}')
    w.eval(sonde)
    assert.equal(w.sessionStorage.getItem(CLE) === '1', attendu, ref || '(vide)')
  }
})
