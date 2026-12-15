// tests/login-mode-signup.test.js
//
// Dette 175 (6 décembre 2026) : « Créer un compte » de pages/invitation.html
// mène à /pages/login.html?mode=signup, qui doit ouvrir l'onglet Inscription.
// Depuis la naissance de ce bloc (2 septembre 2026, 60de191e), il appelait
// `onglet.click()` AVANT que les écouteurs des onglets soient posés : le clic
// ne faisait rien, et l'invité tombait sur la Connexion.
//
// ⚠ CE TEST EXÉCUTE LE MODULE ENTIER DE LA PAGE, sur son vrai HTML, avec deux
// doubles à la place de ses imports (`supabase`, `getSession`). Une première
// version isolait deux instructions et les rejouait dans l'ordre du fichier :
// la relecture du 6 décembre a montré qu'elle restait verte si les écouteurs
// passaient dans une fonction appelée plus tard — le défaut revenait, le test
// ne le voyait pas. Exécuter le module, c'est mesurer l'ordre RÉEL.
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { JSDOM, VirtualConsole } = require('jsdom')

const racine = path.join(__dirname, '..')
const page = fs.readFileSync(path.join(racine, 'pages', 'login.html'), 'utf8')
const invitation = fs.readFileSync(path.join(racine, 'pages', 'invitation.html'), 'utf8')

const IMPORT = "import { supabase, getSession } from '/shared/supabase.js'"

function moduleDeLaPage () {
  const m = page.match(/<script type="module">([\s\S]*?)<\/script>/)
  assert.ok(m, 'pages/login.html n a plus de script module')
  assert.ok(m[1].includes(IMPORT), 'les imports de pages/login.html ont changé : relire ce test')
  assert.equal((m[1].match(/^\s*import /gm) || []).length, 1, 'un import de plus : le doubler ici')
  return m[1].replace(IMPORT, '')
}

// Ouvre la page et exécute son module. `getSession` est le double : il rend
// une session, `null`, ou lève.
async function ouvrir (recherche, getSession = async () => null) {
  const navigations = []
  const vc = new VirtualConsole()
  vc.on('jsdomError', e => { if (/navigation/i.test(String(e && e.message))) navigations.push(e.message) })
  const dom = new JSDOM(page.replace(/<script[\s\S]*?<\/script>/g, ''), {
    url: 'https://hotesmart.test/pages/login.html' + recherche,
    runScripts: 'outside-only',
    virtualConsole: vc
  })
  const supabase = { auth: { signInWithPassword: async () => ({}), signUp: async () => ({}) } }
  const executer = dom.window.eval(`(async (supabase, getSession) => {\n${moduleDeLaPage()}\n})`)
  let erreur = null
  try { await executer(supabase, getSession) } catch (e) { erreur = e }
  const d = dom.window.document
  return {
    d,
    erreur,
    navigations,
    actif: d.querySelector('.tab.active') && d.querySelector('.tab.active').dataset.tab,
    connexion: d.getElementById('form-login').style.display,
    inscription: d.getElementById('form-register').style.display
  }
}

test('LE TEST QUI COMPTE : ?mode=signup ouvre l onglet Inscription et son formulaire', async () => {
  const r = await ouvrir('?next=%2Fpages%2Finvitation%3Ft%3Dabc&mode=signup')
  assert.equal(r.erreur, null)
  assert.equal(r.actif, 'signup', 'l onglet Inscription doit être actif')
  assert.equal(r.inscription, 'block', 'le formulaire d inscription doit être visible')
  assert.equal(r.connexion, 'none', 'le formulaire de connexion doit être masqué')
})

test('sans mode, la page s ouvre sur la Connexion, comme avant', async () => {
  const r = await ouvrir('?next=%2Fpages%2Finvitation%3Ft%3Dabc')
  assert.equal(r.actif, 'login')
  assert.notEqual(r.inscription, 'block')
})

test('les onglets restent cliquables dans les deux sens après l ouverture en Inscription', async () => {
  const r = await ouvrir('?mode=signup')
  r.d.querySelector('.tab[data-tab="login"]').click()
  assert.equal(r.d.querySelector('.tab.active').dataset.tab, 'login')
  assert.equal(r.d.getElementById('form-login').style.display, 'block')
  r.d.querySelector('.tab[data-tab="signup"]').click()
  assert.equal(r.d.querySelector('.tab.active').dataset.tab, 'signup')
  assert.equal(r.d.getElementById('form-register').style.display, 'block')
})

test('LE TEST QUI COMPTE : si la session ne se lit pas, les onglets marchent quand même', async () => {
  // Constat 3 de la relecture : posés derrière `await getSession()`, les
  // onglets restaient inertes pour toujours si la lecture levait.
  const r = await ouvrir('?mode=signup', async () => { throw new Error('réseau coupé') })
  assert.ok(r.erreur, 'le double doit avoir levé : sinon on ne mesure rien')
  assert.equal(r.actif, 'signup', 'l Inscription s ouvre malgré l échec de la session')
  r.d.querySelector('.tab[data-tab="login"]').click()
  assert.equal(r.d.getElementById('form-login').style.display, 'block', 'et les onglets répondent')
})

test('une session déjà ouverte part vers la destination, comme avant', async () => {
  const r = await ouvrir('?next=%2Fpages%2Fmessages', async () => ({ user: { id: 'u' } }))
  assert.equal(r.erreur, null)
  assert.equal(r.navigations.length, 1, 'une navigation, vers la destination')
})

test('l onglet est reconnu par son identifiant, pas par son texte traduit', async () => {
  // Constat 4 : une traduction automatique changeait « Connexion ».
  const r = await ouvrir('?mode=signup')
  const login = r.d.querySelector('.tab[data-tab="login"]')
  login.textContent = 'Login'
  login.click()
  assert.equal(r.d.getElementById('form-login').style.display, 'block')
  assert.equal(r.d.getElementById('form-register').style.display, 'none')
})

test('le bouton « Créer un compte » de l invitation mène bien à ce mode', () => {
  // Le maillon d'en face. Seulement le sens du lien, pas sa mise en forme.
  const m = invitation.match(/\$\('b-signup'\)\.onclick\s*=\s*\(\)\s*=>\s*\{([^}]*)\}/)
  assert.ok(m, 'le bouton b-signup de l invitation est introuvable')
  assert.match(m[1], /\/pages\/login\.html/)
  assert.match(m[1], /mode=signup/)
})
