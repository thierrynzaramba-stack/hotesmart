// tests/lecture-admin-front.test.js — la lecture admin côté navigateur
// (shared/compte-courant.js). Spec : docs/specs/spec-super-admin.md §3.
//
// Le serveur est la garde (tests/lecture-admin.test.js). Ici, ce qui se voit :
// le compte demandé, des droits en LECTURE (aucun bouton d'écriture), le
// bandeau, et une sortie qui ne laisse rien derrière.
//
// Même chargement que tests/contexte-compte-cache.test.js : la source
// exécutée dans un `vm`, ses `import` retirés — le VRAI code, pas une copie.

const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')
const { JSDOM } = require('jsdom')

const racine = path.join(__dirname, '..')
const SOURCE = fs.readFileSync(path.join(racine, 'shared/compte-courant.js'), 'utf8')

const MOI = '85e3a0ef-75bd-4c11-a3b7-e2811067dc36'
const HOTE = '76dd9e9e-ec14-429f-a806-0deacb5f01e4'

function harnais () {
  const dom = new JSDOM('<!doctype html><html><body><main>page</main></body></html>')
  const magasin = new Map()
  const stockage = {
    getItem: (k) => (magasin.has(k) ? magasin.get(k) : null),
    setItem: (k, v) => { magasin.set(k, String(v)) },
    removeItem: (k) => { magasin.delete(k) }
  }
  const lectures = { profiles: 0 }
  const navigation = { href: null, recharge: 0 }
  const sandbox = {
    sessionStorage: stockage,
    localStorage: stockage,
    document: dom.window.document,
    window: { location: {
      reload: () => { navigation.recharge++ },
      set href (v) { navigation.href = v },
      get href () { return navigation.href }
    } },
    JSON, console, Date,
    alert: () => {},
    api: { membres: { mesComptes: async () => ({ comptes: [{ user_id: MOI, nom: 'Moi', titulaire: true }] }) } },
    logger: { info () {}, error () {}, warn () {} },
    supabase: { from: () => { lectures.profiles++; return { select: () => ({ eq: () => ({ eq: () => ({ maybeSingle: async () => ({ data: null }) }) }) }) } } },
    IMPORT: async () => ({})
  }
  const corps = SOURCE
    .replace(/^import[\s\S]*?from\s+'[^']*'\s*$/gm, '')
    .replace(/^export (async function|function|const|let)/gm, '$1')
    .replace(/\bimport\(/g, 'IMPORT(')
  const script = `${corps}\n;globalThis.__mod = { chargerContexte, reinitialiser, basculerVers, compteCourant, moi, estTitulaire, peutLire, peutEcrire, biensAutorises, enteteCompte, entrerLectureAdmin, quitterLectureAdmin, lectureAdmin }`
  vm.createContext(sandbox)
  new vm.Script(script).runInContext(sandbox)
  return { mod: sandbox.__mod, magasin, document: dom.window.document, navigation, lectures }
}

test('lecture admin : le compte courant devient celui de l’hôte, en LECTURE seule', async () => {
  const h = harnais()
  assert.equal(h.mod.entrerLectureAdmin({ moi: MOI, compte: HOTE.toUpperCase(), nom: 'Jean Exemple', email: 'a@exemple.test', retour: '/pages/admin-x' }), true)
  await h.mod.chargerContexte(MOI)
  assert.equal(h.mod.compteCourant(), HOTE)
  assert.equal(h.mod.moi(), MOI)
  assert.equal(h.mod.estTitulaire(), false)
  for (const d of ['reservations', 'messages', 'menages', 'avis', 'reglages', 'prestataires']) {
    assert.equal(h.mod.peutLire(d), true, `${d} se lit`)
    assert.equal(h.mod.peutEcrire(d), false, `${d} ne s'écrit pas`)
  }
  assert.equal(h.mod.biensAutorises(), null, 'tous les biens du compte')
  assert.equal(h.mod.enteteCompte()['X-Compte'], HOTE, 'les requêtes DEMANDENT ce compte')
  assert.deepEqual({ ...h.mod.lectureAdmin() }, { nom: 'Jean Exemple', email: 'a@exemple.test' })
  assert.equal(h.lectures.profiles, 0, 'aucune lecture de profil : le serveur décide')
})

test('lecture admin : le bandeau est posé en tête, sans HTML injecté', async () => {
  const h = harnais()
  h.mod.entrerLectureAdmin({ moi: MOI, compte: HOTE, nom: '<img src=x onerror=alert(1)>', email: 'a@exemple.test', retour: '/pages/admin-x' })
  await h.mod.chargerContexte(MOI)
  const b = h.document.querySelector('[data-lecture-admin]')
  assert.ok(b, 'bandeau présent')
  assert.equal(h.document.body.firstElementChild, b, 'en tête de page')
  assert.match(b.textContent, /Lecture seule/)
  assert.match(b.textContent, /a@exemple\.test/)
  assert.equal(h.document.querySelector('img'), null, 'le nom est du TEXTE, jamais du HTML')
  // Un second chargement n'en pose pas un deuxième.
  h.mod.reinitialiser()
  h.mod.entrerLectureAdmin({ moi: MOI, compte: HOTE, nom: 'X', retour: '/pages/admin-x' })
  await h.mod.chargerContexte(MOI)
  assert.equal(h.document.querySelectorAll('[data-lecture-admin]').length, 1)
})

test('lecture admin : « Quitter » efface l’entrée et ramène à la page qui l’a posée', async () => {
  const h = harnais()
  h.mod.entrerLectureAdmin({ moi: MOI, compte: HOTE, nom: 'X', retour: '/pages/admin-x' })
  await h.mod.chargerContexte(MOI)
  h.document.querySelector('[data-lecture-admin] button').click()
  assert.equal(h.navigation.href, '/pages/admin-x')
  assert.equal(h.magasin.has('hs.lecture_admin'), false)
})

test('lecture admin : une adresse de retour hors de /pages/ est ignorée (retour à l’accueil)', async () => {
  const h = harnais()
  h.mod.entrerLectureAdmin({ moi: MOI, compte: HOTE, nom: 'X', retour: 'https://ailleurs.test/' })
  await h.mod.chargerContexte(MOI)
  h.document.querySelector('[data-lecture-admin] button').click()
  assert.equal(h.navigation.href, '/')
})

test('lecture admin : une entrée posée pour quelqu’un d’autre ne s’applique pas', async () => {
  const h = harnais()
  h.mod.entrerLectureAdmin({ moi: '18920ead-f936-4e26-b62e-9a5f52b5e657', compte: HOTE, nom: 'X' })
  await h.mod.chargerContexte(MOI)
  assert.equal(h.mod.compteCourant(), MOI)
  assert.equal(h.mod.estTitulaire(), true)
  assert.equal(h.document.querySelector('[data-lecture-admin]'), null)
})

test('lecture admin : un compte mal formé est refusé à l’entrée', () => {
  const h = harnais()
  assert.equal(h.mod.entrerLectureAdmin({ moi: MOI, compte: 'pas-un-uuid' }), false)
  assert.equal(h.magasin.has('hs.lecture_admin'), false)
})

test('lecture admin : la déconnexion et une bascule explicite la terminent', async () => {
  const h = harnais()
  h.mod.entrerLectureAdmin({ moi: MOI, compte: HOTE, nom: 'X' })
  await h.mod.chargerContexte(MOI)
  h.mod.reinitialiser()
  assert.equal(h.magasin.has('hs.lecture_admin'), false, 'déconnexion')

  h.mod.entrerLectureAdmin({ moi: MOI, compte: HOTE, nom: 'X' })
  h.mod.reinitialiser()
  h.mod.entrerLectureAdmin({ moi: MOI, compte: HOTE, nom: 'X' })
  await h.mod.chargerContexte(MOI)
  await h.mod.basculerVers(MOI)
  assert.equal(h.magasin.has('hs.lecture_admin'), false, 'bascule vers son propre compte')
})

test('D3 : le fichier servi à tous les hôtes ne cite pas l’adresse de la page admin', () => {
  assert.ok(!/rur5dlryc0/.test(SOURCE))
  for (const f of ['shared/nav.js', 'shared/api-client.js', 'pages/aujourdhui.html', 'vercel.json']) {
    assert.ok(!/rur5dlryc0/.test(fs.readFileSync(path.join(racine, f), 'utf8')), `${f} ne la cite pas`)
  }
})

test('la page admin : noindex, garde-fou de compte propre, lecture admin terminée avant lui', () => {
  const html = fs.readFileSync(path.join(racine, 'pages/admin-rur5dlryc0.html'), 'utf8')
  assert.match(html, /<meta name="robots" content="noindex, nofollow">/)
  const iQuitter = html.indexOf('quitterLectureAdmin()')
  const iGarde = html.search(/await\s+exigerCompteProprePage\s*\(/)
  assert.ok(iQuitter > 0 && iGarde > iQuitter, 'la lecture admin se termine AVANT le garde-fou')
})
