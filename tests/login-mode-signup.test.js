// tests/login-mode-signup.test.js
//
// Dette 175 (6 décembre 2026) : « Créer un compte » de pages/invitation.html
// mène à /pages/login.html?mode=signup, qui doit ouvrir l'onglet Inscription.
// Depuis le 19 octobre (6754f48e), le bloc `mode=signup` appelait
// `onglet.click()` AVANT que les écouteurs des onglets soient posés : le clic
// ne faisait rien, et l'invité tombait sur la Connexion.
//
// ⚠ CE TEST EXÉCUTE LES DEUX BLOCS DANS L'ORDRE OÙ ILS SONT ÉCRITS DANS LA
// PAGE, sur le vrai HTML de la page. C'est l'ordre qui portait le défaut : un
// test qui les rangerait lui-même dans le bon ordre passerait contre le code
// d'avant, pour une raison qui ne serait pas la sienne.
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { JSDOM } = require('jsdom')

const racine = path.join(__dirname, '..')
const page = fs.readFileSync(path.join(racine, 'pages', 'login.html'), 'utf8')
const invitation = fs.readFileSync(path.join(racine, 'pages', 'invitation.html'), 'utf8')

const DEBUT_ECOUTEURS = "document.querySelectorAll('.tab').forEach(tab => {"
const DEBUT_SIGNUP = "if (new URLSearchParams(location.search).get('mode') === 'signup') {"

// Une instruction entière à partir de son début : on suit les ( [ { jusqu'à la
// fin de la ligne où tout est refermé.
function instruction (debut) {
  const i = page.indexOf(debut)
  assert.ok(i !== -1, `introuvable dans pages/login.html : ${debut}`)
  assert.equal(page.indexOf(debut, i + 1), -1, `écrit deux fois dans pages/login.html : ${debut}`)
  let profondeur = 0
  let ouvert = false
  for (let j = i; j < page.length; j++) {
    const c = page[j]
    if ('([{'.includes(c)) { profondeur++; ouvert = true } else if (')]}'.includes(c)) profondeur--
    if (c === '\n' && ouvert && profondeur === 0) return { position: i, code: page.slice(i, j) }
  }
  throw new Error('instruction non refermée : ' + debut)
}

// Le corps de la page (sans ses scripts), les deux blocs dans l'ordre du fichier.
function ouvrir (recherche) {
  const dom = new JSDOM(page.replace(/<script[\s\S]*?<\/script>/g, ''), {
    url: 'https://hotesmart.test/pages/login.html' + recherche,
    runScripts: 'outside-only'
  })
  const blocs = [instruction(DEBUT_ECOUTEURS), instruction(DEBUT_SIGNUP)]
    .sort((a, b) => a.position - b.position)
  for (const b of blocs) dom.window.eval(b.code)
  const d = dom.window.document
  return {
    d,
    actif: d.querySelector('.tab.active') && d.querySelector('.tab.active').dataset.tab,
    connexion: d.getElementById('form-login').style.display,
    inscription: d.getElementById('form-register').style.display
  }
}

test('LE TEST QUI COMPTE : ?mode=signup ouvre l onglet Inscription et son formulaire', () => {
  const r = ouvrir('?next=%2Fpages%2Finvitation%3Ft%3Dabc&mode=signup')
  assert.equal(r.actif, 'signup', 'l onglet Inscription doit être actif')
  assert.equal(r.inscription, 'block', 'le formulaire d inscription doit être visible')
  assert.equal(r.connexion, 'none', 'le formulaire de connexion doit être masqué')
})

test('sans mode, la page s ouvre sur la Connexion, comme avant', () => {
  const r = ouvrir('?next=%2Fpages%2Finvitation%3Ft%3Dabc')
  assert.equal(r.actif, 'login')
  assert.notEqual(r.inscription, 'block')
})

test('les onglets restent cliquables dans les deux sens après l ouverture en Inscription', () => {
  const r = ouvrir('?mode=signup')
  r.d.querySelector('.tab[data-tab="login"]').click()
  assert.equal(r.d.querySelector('.tab.active').dataset.tab, 'login')
  assert.equal(r.d.getElementById('form-login').style.display, 'block')
  r.d.querySelector('.tab[data-tab="signup"]').click()
  assert.equal(r.d.querySelector('.tab.active').dataset.tab, 'signup')
  assert.equal(r.d.getElementById('form-register').style.display, 'block')
})

test('le bouton « Créer un compte » de l invitation mène bien à ce mode', () => {
  // Le maillon d'en face : si l'invitation cessait d'envoyer `mode=signup`,
  // la page de connexion n'aurait plus rien à ouvrir.
  assert.match(invitation, /\$\('b-signup'\)\.onclick = \(\) => \{ location\.href = '\/pages\/login\.html' \+ retour \+ '&mode=signup' \}/)
})
