// tests/login-inscription-v5.test.js
//
// Lot inscription-v5 (20 décembre 2026) : la page de connexion passe en V5 et,
// après une inscription qui attend la validation de l'adresse, elle le DIT.
// Spec : docs/specs/spec-inscription-v5.md ; review intégrale au §7.
//
// ⚠ CE TEST EXÉCUTE LE MODULE ENTIER DE LA PAGE, sur son vrai HTML, comme
// tests/login-mode-signup.test.js : seuls les imports (`supabase`,
// `getSession`) sont remplacés par des doubles. Il mesure donc l'ordre RÉEL
// des écouteurs, pas une relecture de quelques lignes.
//
// Le moteur de traduction est doublé par un `t` qui rend la clé et ses
// variables : on lit QUELLE clé la page affiche, et avec quelle adresse.
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { JSDOM, VirtualConsole } = require('jsdom')

const racine = path.join(__dirname, '..')
const page = fs.readFileSync(path.join(racine, 'pages', 'login.html'), 'utf8')
const IMPORT = "import { supabase, getSession } from '/shared/supabase.js'"

function moduleDeLaPage () {
  const m = page.match(/<script type="module">([\s\S]*?)<\/script>/)
  assert.ok(m, 'pages/login.html n a plus de script module')
  assert.ok(m[1].includes(IMPORT), 'les imports de pages/login.html ont changé : relire ce test')
  return m[1].replace(IMPORT, '')
}

const attendre = () => new Promise(r => setTimeout(r, 0))
async function laisserFiler () { for (let i = 0; i < 5; i++) await attendre() }

// Ouvre la page et lance son module SANS l'attendre : il se termine par
// `await getSession()`, qu'un test peut laisser pendant pour toujours.
function ouvrir ({ recherche = '', getSession = async () => null, auth = {}, i18n = true } = {}) {
  const navigations = []
  const appels = { signUp: [], signIn: [], resend: [] }
  const vc = new VirtualConsole()
  vc.on('jsdomError', e => { if (/navigation/i.test(String(e && e.message))) navigations.push(e.message) })
  const dom = new JSDOM(page.replace(/<script[\s\S]*?<\/script>/g, ''), {
    url: 'https://hotesmart.test/pages/login.html' + recherche,
    runScripts: 'outside-only',
    virtualConsole: vc
  })
  const w = dom.window
  if (i18n) {
    // `init` et `apply` : la version d'avant la review les appelait depuis le
    // module ; sans eux, la contre-épreuve rougissait pour une autre raison.
    w.I18n = { t: (cle, vars) => vars ? `${cle}|${JSON.stringify(vars)}` : cle, init: async () => 'fr', apply () {} }
    w.hsI18nPret = Promise.resolve()
  }
  const supabase = { auth: {
    signInWithPassword: async (a) => { appels.signIn.push(a); return auth.signIn ? auth.signIn(a) : { error: null } },
    signUp: async (a) => { appels.signUp.push(a); return auth.signUp ? auth.signUp(a) : { data: { user: {}, session: null }, error: null } },
    resend: async (a) => { appels.resend.push(a); return auth.resend ? auth.resend(a) : { data: {}, error: null } }
  } }
  const executer = w.eval(`(async (supabase, getSession) => {\n${moduleDeLaPage()}\n})`)
  const fini = executer(supabase, getSession).catch(e => e)
  const d = w.document
  return { w, d, navigations, appels, fini }
}

function envoyer (r, id) {
  const ev = new r.w.Event('submit', { bubbles: true, cancelable: true })
  r.d.getElementById(id).dispatchEvent(ev)
  return ev
}

function remplirInscription (d, champs = {}) {
  const v = Object.assign({
    'reg-first-name': 'Camille', 'reg-last-name': 'Martin', 'reg-email': 'camille@exemple.fr',
    'reg-password': 'secret123', 'reg-company': '', 'reg-property-count': '2'
  }, champs)
  for (const [id, val] of Object.entries(v)) d.getElementById(id).value = val
}

const jamais = () => new Promise(() => {})

test('LE TEST QUI COMPTE : session en attente, un envoi ne recharge pas la page (constat 1)', async () => {
  // `getSession` ne répond jamais : c'est le réseau faible du constat. Les
  // deux formulaires doivent déjà intercepter leur envoi.
  const r = ouvrir({ getSession: jamais })
  assert.equal(envoyer(r, 'form-login').defaultPrevented, true, 'la connexion part par le navigateur')
  assert.equal(envoyer(r, 'form-register').defaultPrevented, true, 'l inscription part par le navigateur')
})

test('session illisible (lève) : un envoi ne recharge pas la page non plus', async () => {
  const r = ouvrir({ getSession: async () => { throw new Error('réseau coupé') } })
  await laisserFiler()
  assert.ok(await r.fini instanceof Error, 'le double doit avoir levé : sinon on ne mesure rien')
  assert.equal(envoyer(r, 'form-login').defaultPrevented, true)
})

test('LE TEST QUI COMPTE : inscription sans session → le message avec l adresse, aucune navigation', async () => {
  const r = ouvrir()
  await laisserFiler()
  remplirInscription(r.d)
  envoyer(r, 'form-register')
  await laisserFiler()
  const bloc = r.d.getElementById('inscription-envoyee')
  assert.equal(bloc.hidden, false, 'le message de confirmation doit être visible')
  assert.equal(r.d.getElementById('onglets').hidden, true, 'les onglets laissent la place au message')
  assert.equal(r.d.getElementById('form-register').style.display, 'none')
  assert.equal(r.d.getElementById('envoye-texte').textContent,
    'connexion.envoye_texte|{"email":"camille@exemple.fr"}')
  assert.equal(r.navigations.length, 0, 'sans session, on reste sur la page')
  assert.equal(r.d.getElementById('btn-register').disabled, false)
})

test('inscription avec session (validation désactivée) → la destination, bouton resté figé', async () => {
  const r = ouvrir({ auth: { signUp: async () => ({ data: { user: {}, session: { access_token: 'x' } }, error: null }) } })
  await laisserFiler()
  remplirInscription(r.d)
  envoyer(r, 'form-register')
  await laisserFiler()
  assert.equal(r.navigations.length, 1, 'une navigation, vers la destination')
  assert.equal(r.d.getElementById('inscription-envoyee').hidden, true)
  assert.equal(r.d.getElementById('btn-register').disabled, true, 'réactivé, un second clic relancerait signUp')
})

test('les métadonnées envoyées à signUp sont celles d avant le lot', async () => {
  const r = ouvrir()
  await laisserFiler()
  remplirInscription(r.d, { 'reg-company': ' Ma conciergerie ' })
  r.d.querySelector('#reg-expectations input[value="menages"]').checked = true
  r.d.querySelector('#reg-expectations input[value="autre"]').checked = true
  r.d.getElementById('reg-expectations-other').value = ' piscine '
  envoyer(r, 'form-register')
  await laisserFiler()
  assert.equal(r.appels.signUp.length, 1)
  assert.deepEqual(JSON.parse(JSON.stringify(r.appels.signUp[0])), {
    email: 'camille@exemple.fr',
    password: 'secret123',
    options: { data: {
      first_name: 'Camille',
      last_name: 'Martin',
      full_name: 'Camille Martin',
      company: 'Ma conciergerie',
      property_count: 2,
      expectations: ['menages', 'autre'],
      expectations_other: 'piscine'
    } }
  })
})

test('les huit valeurs de cases sont inchangées', () => {
  const r = ouvrir({ getSession: jamais })
  const valeurs = [...r.d.querySelectorAll('#reg-expectations input[type=checkbox]')].map(c => c.value)
  assert.deepEqual(valeurs, ['revenus', 'ia_voyageurs', 'menages', 'arrivees', 'calendriers', 'gain_temps', 'multi_biens', 'autre'])
})

test('l adresse saisie n est jamais interprétée comme du HTML', async () => {
  const r = ouvrir()
  await laisserFiler()
  remplirInscription(r.d, { 'reg-email': '<img src=x onerror=alert(1)>@x.fr' })
  envoyer(r, 'form-register')
  await laisserFiler()
  assert.equal(r.d.querySelector('#envoye-texte img'), null)
  assert.match(r.d.getElementById('envoye-texte').textContent, /<img src=x/)
})

test('champs vides : message dédié, aucun appel à Supabase (constat 3)', async () => {
  const r = ouvrir()
  await laisserFiler()
  remplirInscription(r.d, { 'reg-password': '' })
  envoyer(r, 'form-register')
  await laisserFiler()
  assert.equal(r.appels.signUp.length, 0)
  assert.equal(r.d.getElementById('reg-error').textContent, 'connexion.err_champs')
  assert.equal(r.d.getElementById('reg-error').hidden, false)

  envoyer(r, 'form-login')
  await laisserFiler()
  assert.equal(r.appels.signIn.length, 0)
  assert.equal(r.d.getElementById('login-error').textContent, 'connexion.err_champs')
})

test('les refus de Supabase à l inscription : la bonne clé pour chaque code', async () => {
  const cas = [
    [{ code: 'weak_password', status: 422 }, 'connexion.err_mdp_faible'],
    [{ code: 'email_address_invalid', status: 400 }, 'connexion.err_email_invalide'],
    // ⚠ PAS « adresse invalide » : Supabase le rend pour un mot de passe vide.
    [{ code: 'validation_failed', status: 400 }, 'connexion.err_inscription'],
    [{ code: 'user_already_exists', status: 422 }, 'connexion.err_compte_existe'],
    [{ code: 'over_email_send_rate_limit', status: 429 }, 'connexion.err_trop_tentatives'],
    [{ code: 'signup_disabled', status: 422 }, 'connexion.err_inscription']
  ]
  for (const [error, cle] of cas) {
    const r = ouvrir({ auth: { signUp: async () => ({ data: { user: null, session: null }, error }) } })
    await laisserFiler()
    remplirInscription(r.d)
    envoyer(r, 'form-register')
    await laisserFiler()
    assert.equal(r.d.getElementById('reg-error').textContent, cle, error.code)
    assert.equal(r.d.getElementById('inscription-envoyee').hidden, true, error.code)
    assert.equal(r.d.getElementById('btn-register').disabled, false, error.code)
  }
})

test('un appel qui lève : message générique et bouton rétabli (constat 6)', async () => {
  const r = ouvrir({ auth: {
    signUp: async () => { throw new Error('stockage') },
    signIn: async () => { throw new Error('verrou') }
  } })
  await laisserFiler()
  remplirInscription(r.d)
  envoyer(r, 'form-register')
  await laisserFiler()
  assert.equal(r.d.getElementById('reg-error').textContent, 'connexion.err_inscription')
  assert.equal(r.d.getElementById('btn-register').disabled, false)

  r.d.getElementById('login-email').value = 'camille@exemple.fr'
  r.d.getElementById('login-password').value = 'secret123'
  envoyer(r, 'form-login')
  await laisserFiler()
  assert.equal(r.d.getElementById('login-error').textContent, 'connexion.err_connexion')
  assert.equal(r.d.getElementById('btn-login').disabled, false)
})

test('le bouton est figé pendant l envoi', async () => {
  let repondre
  const r = ouvrir({ auth: { signUp: () => new Promise(res => { repondre = res }) } })
  await laisserFiler()
  remplirInscription(r.d)
  envoyer(r, 'form-register')
  await laisserFiler()
  assert.equal(r.d.getElementById('btn-register').disabled, true)
  repondre({ data: { user: {}, session: null }, error: null })
  await laisserFiler()
  assert.equal(r.d.getElementById('btn-register').disabled, false)
})

test('connexion : adresse non validée, identifiants faux, succès', async () => {
  const cas = [
    [{ code: 'email_not_confirmed', status: 400 }, 'connexion.err_non_valide'],
    [{ code: 'invalid_credentials', status: 400 }, 'connexion.err_identifiants']
  ]
  for (const [error, cle] of cas) {
    const r = ouvrir({ auth: { signIn: async () => ({ error }) } })
    await laisserFiler()
    r.d.getElementById('login-email').value = 'camille@exemple.fr'
    r.d.getElementById('login-password').value = 'secret123'
    envoyer(r, 'form-login')
    await laisserFiler()
    assert.equal(r.d.getElementById('login-error').textContent, cle, error.code)
    assert.equal(r.navigations.length, 0, error.code)
  }
  const r = ouvrir()
  await laisserFiler()
  r.d.getElementById('login-email').value = 'camille@exemple.fr'
  r.d.getElementById('login-password').value = 'secret123'
  envoyer(r, 'form-login')
  await laisserFiler()
  assert.equal(r.navigations.length, 1, 'une navigation, vers la destination')
  assert.equal(r.d.getElementById('btn-login').disabled, true, 'réactivé, un second clic relancerait signIn')
})

test('« Retour à la connexion » rouvre la connexion, l adresse déjà saisie', async () => {
  const r = ouvrir()
  await laisserFiler()
  remplirInscription(r.d)
  envoyer(r, 'form-register')
  await laisserFiler()
  r.d.getElementById('btn-retour-connexion').click()
  assert.equal(r.d.getElementById('inscription-envoyee').hidden, true)
  assert.equal(r.d.getElementById('onglets').hidden, false)
  assert.equal(r.d.getElementById('form-login').style.display, 'block')
  assert.equal(r.d.getElementById('login-email').value, 'camille@exemple.fr')
})

test('sans moteur de traduction, les gestes marchent encore (clés affichées)', async () => {
  const r = ouvrir({ i18n: false })
  await laisserFiler()
  remplirInscription(r.d)
  envoyer(r, 'form-register')
  await laisserFiler()
  assert.equal(r.d.getElementById('inscription-envoyee').hidden, false)
})

async function jusquaLaConfirmation (options) {
  const r = ouvrir(options)
  await laisserFiler()
  remplirInscription(r.d)
  envoyer(r, 'form-register')
  await laisserFiler()
  assert.equal(r.d.getElementById('inscription-envoyee').hidden, false, 'pas d écran de confirmation : on ne mesure rien')
  return r
}

test('l écran de confirmation porte la phrase pour un compte déjà existant (constat 4)', async () => {
  const r = await jusquaLaConfirmation()
  const p = r.d.querySelector('#inscription-envoyee [data-i18n="connexion.envoye_compte_existant"]')
  assert.ok(p, 'la phrase du compte existant manque')
  assert.equal(p.closest('[hidden]'), null, 'la phrase est masquée alors que l écran est affiché')
})

test('LE TEST QUI COMPTE : « Renvoyer l e-mail » renvoie à l adresse inscrite, puis se fige', async () => {
  const r = await jusquaLaConfirmation()
  r.d.getElementById('btn-renvoyer').click()
  await laisserFiler()
  assert.deepEqual(JSON.parse(JSON.stringify(r.appels.resend)), [{ type: 'signup', email: 'camille@exemple.fr' }])
  const etat = r.d.getElementById('renvoi-etat')
  assert.equal(etat.hidden, false)
  assert.equal(etat.className, 'cnx-info')
  assert.equal(etat.textContent, 'connexion.renvoye|{"email":"camille@exemple.fr"}')
  assert.equal(r.d.getElementById('btn-renvoyer').disabled, true, 'une minute entre deux renvois')
  r.w.close()
})

test('renvoi refusé ou en échec : message, bouton rétabli', async () => {
  const cas = [
    [async () => ({ data: {}, error: { code: 'over_email_send_rate_limit', status: 429 } }), 'connexion.err_trop_tentatives'],
    [async () => ({ data: {}, error: { code: 'unexpected_failure', status: 500 } }), 'connexion.err_renvoi'],
    [async () => { throw new Error('réseau') }, 'connexion.err_renvoi']
  ]
  for (const [resend, cle] of cas) {
    const r = await jusquaLaConfirmation({ auth: { resend } })
    r.d.getElementById('btn-renvoyer').click()
    await laisserFiler()
    const etat = r.d.getElementById('renvoi-etat')
    assert.equal(etat.textContent, cle)
    assert.equal(etat.className, 'cnx-msg')
    assert.equal(r.d.getElementById('btn-renvoyer').disabled, false, cle)
    r.w.close()
  }
})
