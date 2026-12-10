// tests/app-android.test.js
//
// PWA lot 5, « consultation seule » (docs/specs/spec-pwa-lot5-play-store.md
// §2 Q3, §4 point 2) : dans l'application Android, ni offre ni paiement.
//
// Ce que ce fichier tient, en EXÉCUTANT le code :
//   - la règle de reconnaissance (`shared/app-android.js`) : le référent exact
//     `android-app://com.hotesmart.app`, jamais un paquet voisin ;
//   - le fait est mémorisé pour la session, et un stockage refusé ne casse rien ;
//   - shared/nav.js, script classique qui note le fait AVANT les modules, dit
//     la même chose que la règle — référent par référent ;
//   - /abonnement dans l'application : la phrase, rien d'autre — aucune offre,
//     aucun prix, aucun bouton, aucune lecture d'abonnement, aucun appel Stripe ;
//     et dans le navigateur, la page d'avant (contre-épreuve du banc) ;
//   - le bandeau d'incitation à l'abonnement disparaît dans l'application, et
//     le bandeau d'onboarding y reste.

const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { JSDOM } = require('jsdom')

const RACINE = path.join(__dirname, '..')
const lire = (f) => fs.readFileSync(path.join(RACINE, f), 'utf8')

const REFERENT_APP = 'android-app://com.hotesmart.app/'
const chargerModule = () => import('data:text/javascript,' + encodeURIComponent(lire('shared/app-android.js')))

function stockage () {
  const m = new Map()
  return {
    getItem: (k) => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => { m.set(k, String(v)) },
    m
  }
}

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

test('la règle reconnaît le paquet exact, jamais un voisin', async () => {
  const { vientDeLApplication, PAQUET, CLE } = await chargerModule()
  assert.equal(PAQUET, 'com.hotesmart.app')
  assert.equal(CLE, 'hs_app_android')
  for (const [ref, attendu] of REFERENTS) assert.equal(vientDeLApplication(ref), attendu, ref || '(vide)')
  assert.equal(vientDeLApplication(undefined), false)
  assert.equal(vientDeLApplication(null), false)
})

test('le fait se mémorise pour la session, et seulement depuis l\'application', async () => {
  const { estAppAndroid, CLE } = await chargerModule()
  const s = stockage()
  assert.equal(estAppAndroid({ referent: 'https://www.hotesmart.com/x', stockage: s }), false)
  assert.equal(s.m.has(CLE), false, 'un référent du site ne note rien')
  assert.equal(estAppAndroid({ referent: REFERENT_APP, stockage: s }), true)
  assert.equal(s.getItem(CLE), '1')
  // La page suivante a pour référent la page d'avant : la mémoire suffit.
  assert.equal(estAppAndroid({ referent: 'https://www.hotesmart.com/pages/aujourdhui', stockage: s }), true)
  // Un autre onglet (autre stockage) n'en hérite pas.
  assert.equal(estAppAndroid({ referent: 'https://www.hotesmart.com/pages/aujourdhui', stockage: stockage() }), false)
})

test('un stockage refusé ne casse rien : le référent du document décide', async () => {
  const { estAppAndroid } = await chargerModule()
  const refuse = { getItem () { throw new Error('refusé') }, setItem () { throw new Error('refusé') } }
  assert.equal(estAppAndroid({ referent: REFERENT_APP, stockage: refuse }), true)
  assert.equal(estAppAndroid({ referent: '', stockage: refuse }), false)
  assert.equal(estAppAndroid({ referent: REFERENT_APP, stockage: null }), true)
})

test('sans argument, la règle lit le document et le stockage de la page', async () => {
  const { estAppAndroid, CLE } = await chargerModule()
  const s = stockage()
  const avant = { document: globalThis.document, sessionStorage: globalThis.sessionStorage }
  try {
    globalThis.document = { referrer: REFERENT_APP }
    globalThis.sessionStorage = s
    assert.equal(estAppAndroid(), true)
    assert.equal(s.getItem(CLE), '1')
    globalThis.document = { referrer: '' }
    globalThis.sessionStorage = stockage()
    assert.equal(estAppAndroid(), false)
  } finally {
    if (avant.document === undefined) delete globalThis.document; else globalThis.document = avant.document
    if (avant.sessionStorage === undefined) delete globalThis.sessionStorage; else globalThis.sessionStorage = avant.sessionStorage
  }
})

// ── shared/nav.js : la note au démarrage ────────────────────────────────────

function fenetre ({ referent = '', url = 'https://www.hotesmart.test/pages/aujourdhui', corps = '' } = {}) {
  const options = { url, runScripts: 'outside-only', pretendToBeVisual: true }
  if (referent) options.referrer = referent
  return new JSDOM(`<!doctype html><html><head></head><body>${corps}</body></html>`, options).window
}

test('LE TEST QUI COMPTE : nav.js note le fait exactement quand la règle le reconnaît', async () => {
  const { vientDeLApplication, estAppAndroid, CLE } = await chargerModule()
  const NAV = lire('shared/nav.js')
  for (const [ref, attendu] of REFERENTS) {
    if (ref && !/^[a-z-]+:\/\//.test(ref)) continue
    const w = fenetre({ referent: ref })
    assert.equal(w.document.referrer, ref, 'le banc pose le référent tel quel')
    w.eval(NAV)
    const note = w.sessionStorage.getItem(CLE) === '1'
    assert.equal(note, vientDeLApplication(w.document.referrer), `nav.js et la règle d'accord pour ${ref || '(vide)'}`)
    assert.equal(note, attendu, ref || '(vide)')
    // La page de connexion qui suit (référent = l'accueil) lit la note.
    assert.equal(estAppAndroid({ referent: 'https://www.hotesmart.test/pages/aujourdhui', stockage: w.sessionStorage }), attendu)
  }
})

test('nav.js ne lève pas quand le stockage est refusé', () => {
  const w = fenetre({ referent: REFERENT_APP })
  Object.defineProperty(w, 'sessionStorage', { get () { throw new Error('refusé') } })
  assert.doesNotThrow(() => w.eval(lire('shared/nav.js')))
})

// ── /abonnement ─────────────────────────────────────────────────────────────

function scriptDeModule (html) {
  const m = html.match(/<script type="module">([\s\S]*?)<\/script>/)
  assert.ok(m, 'le module de la page')
  return m[1]
}

function supabaseFactice (journal, { subs = [], beta = false } = {}) {
  return {
    auth: { getSession: async () => ({ data: { session: { access_token: 'jeton-de-test', user: { id: 'u1' } } } }) },
    from (table) {
      journal.tables.push(table)
      const requete = {
        select () { return requete },
        eq () { return requete },
        maybeSingle: async () => ({ data: table === 'accounts' ? { is_beta: beta } : null, error: null }),
        then (ok, ko) {
          return Promise.resolve({ data: table === 'subscriptions' ? subs : [], error: null }).then(ok, ko)
        }
      }
      return requete
    }
  }
}

async function ouvrirAbonnement ({ referent = '', note = false, subs = [] } = {}) {
  const html = lire('pages/abonnement.html')
  const { estAppAndroid } = await chargerModule()
  const corps = html.match(/<body>([\s\S]*?)<script type="module">/)[1]
  const w = fenetre({ referent, url: 'https://www.hotesmart.test/pages/abonnement.html', corps })
  if (note) w.sessionStorage.setItem('hs_app_android', '1')
  const journal = { tables: [], fetch: [] }
  w.fetch = async (url) => { journal.fetch.push(String(url)); return { ok: false, json: async () => ({}) } }
  w.__pont = {
    exigerCompteProprePage: async () => true,
    supabase: supabaseFactice(journal, { subs }),
    getUser: async () => ({ id: 'u1' }),
    signOut: async () => {},
    markOnboardingCompleted: async () => {},
    estAppAndroid: () => estAppAndroid({ referent: w.document.referrer, stockage: w.sessionStorage })
  }
  const source = scriptDeModule(html)
    .replace(/^\s*import \{ exigerCompteProprePage \} from '\/shared\/compte-courant\.js'\s*$/m, 'const { exigerCompteProprePage } = window.__pont')
    .replace(/^import \{ supabase, getUser, signOut \} from '\/shared\/supabase\.js';$/m, 'const { supabase, getUser, signOut } = window.__pont;')
    .replace(/^import \{ markOnboardingCompleted \} from '\/components\/auth-guard\.js';$/m, 'const { markOnboardingCompleted } = window.__pont;')
    .replace(/^import \{ estAppAndroid \} from '\/shared\/app-android\.js';$/m, 'const { estAppAndroid } = window.__pont;')
  assert.doesNotMatch(source, /^\s*import /m, 'tous les imports de la page sont remplacés')
  await w.eval(`(async () => {\n${source}\n})()`)
  return { w, d: w.document, journal }
}

const SUB_ACTIF = [{ module: 'guestflow', status: 'active', current_period_end: '2027-01-10T00:00:00Z', cancel_at_period_end: false, quantity: 2 }]

test('LE TEST QUI COMPTE : /abonnement dans l\'application dit la phrase, et rien d\'autre', async () => {
  const { d, journal } = await ouvrirAbonnement({ referent: REFERENT_APP, subs: SUB_ACTIF })
  const contenu = d.getElementById('content')
  assert.match(contenu.textContent, /Votre abonnement se gère sur le site HôteSmart, depuis un navigateur\./)
  assert.equal(contenu.querySelectorAll('a, button').length, 0, 'aucun lien, aucun bouton')
  assert.doesNotMatch(contenu.textContent, /€|essai|Démarrer|Gérer le paiement|Annuler/i, 'aucune offre, aucun prix')
  assert.equal(d.querySelector('.ab-subtitle').hidden, true, 'le sous-titre promotionnel est masqué')
  assert.deepEqual(journal.tables, [], 'aucune lecture d\'abonnement ni de compte')
  assert.deepEqual(journal.fetch, [], 'aucun appel Stripe')
})

test('la note de la session suffit : /abonnement ouverte depuis une autre page de l\'application', async () => {
  const { d, journal } = await ouvrirAbonnement({ referent: 'https://www.hotesmart.test/pages/settings', note: true, subs: SUB_ACTIF })
  assert.match(d.getElementById('content').textContent, /se gère sur le site HôteSmart/)
  assert.equal(d.querySelectorAll('[data-action]').length, 0)
  assert.deepEqual(journal.tables, [])
})

test('contre-épreuve : dans le navigateur, /abonnement montre les offres comme avant', async () => {
  const { d, journal } = await ouvrirAbonnement({ referent: 'https://www.hotesmart.test/pages/settings' })
  assert.equal(d.querySelectorAll('.ab-card').length, 4, 'les quatre modules')
  assert.ok(d.querySelectorAll('[data-action="start"]').length >= 1, 'le bouton d\'essai')
  assert.doesNotMatch(d.getElementById('content').textContent, /se gère sur le site/)
  assert.equal(d.querySelector('.ab-subtitle').hidden, false)
  assert.ok(journal.tables.includes('subscriptions'))
})

test('contre-épreuve : un abonné dans le navigateur garde « Gérer le paiement »', async () => {
  const { d } = await ouvrirAbonnement({ subs: SUB_ACTIF })
  assert.ok(d.querySelector('[data-action="portal"]'), 'le portail Stripe reste sur le site')
})

// ── Le bandeau d'incitation ─────────────────────────────────────────────────

async function rendreBandeau ({ referent = '', onboardingFini = true } = {}) {
  const { estAppAndroid } = await chargerModule()
  const w = fenetre({ referent, url: 'https://www.hotesmart.test/pages/settings' })
  const journal = { tables: [], fetch: [] }
  const base = supabaseFactice(journal)
  w.__pont = {
    supabase: {
      from (table) {
        if (table !== 'onboarding_state') return base.from(table)
        journal.tables.push(table)
        return { select () { return this }, eq () { return this }, maybeSingle: async () => ({ data: { completed: onboardingFini, data: {} }, error: null }) }
      }
    },
    getUser: async () => ({ id: 'u1' }),
    estAppAndroid: () => estAppAndroid({ referent: w.document.referrer, stockage: w.sessionStorage }),
    compteCourant: { estTitulaire: () => true }
  }
  const source = lire('components/onboarding-banner.js')
    .replace(/^import \{ supabase, getUser \} from '\/shared\/supabase\.js'$/m, 'const { supabase, getUser } = window.__pont')
    .replace(/^import \{ estAppAndroid \} from '\/shared\/app-android\.js'$/m, 'const { estAppAndroid } = window.__pont')
    .replace("await import('/shared/compte-courant.js')", 'window.__pont.compteCourant')
    .replace(/^export async function/m, 'async function')
  assert.doesNotMatch(source, /^\s*import /m, 'tous les imports du bandeau sont remplacés')
  assert.doesNotMatch(source, /import\('/, 'l\'import dynamique est remplacé')
  await w.eval(`(async () => {\n${source}\nreturn renderOnboardingBanner()\n})()`)
  return w.document.getElementById('hs-ob-banner')
}

test('dans l\'application, aucun bandeau « Voir les offres »', async () => {
  assert.equal(await rendreBandeau({ referent: REFERENT_APP }), null)
})

test('contre-épreuve : dans le navigateur, le bandeau d\'abonnement reste', async () => {
  const bandeau = await rendreBandeau()
  assert.ok(bandeau, 'le bandeau est posé')
  assert.match(bandeau.textContent, /Voir les offres/)
})

test('dans l\'application, le bandeau d\'onboarding reste', async () => {
  const bandeau = await rendreBandeau({ referent: REFERENT_APP, onboardingFini: false })
  assert.ok(bandeau)
  assert.match(bandeau.textContent, /Finalisez la configuration/)
  assert.doesNotMatch(bandeau.textContent, /offres/)
})
