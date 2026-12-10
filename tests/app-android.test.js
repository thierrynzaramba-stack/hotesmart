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
const { JSDOM, VirtualConsole } = require('jsdom')

const RACINE = path.join(__dirname, '..')
const lire = (f) => fs.readFileSync(path.join(RACINE, f), 'utf8')

const REFERENT_APP = 'android-app://com.hotesmart.app/'
const chargerModule = () => import('data:text/javascript,' + encodeURIComponent(lire('shared/app-android.js')))

function stockage () {
  const m = new Map()
  return {
    getItem: (k) => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => { m.set(k, String(v)) },
    clear: () => { m.clear() },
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

test('vider la session garde la note de l\'application, et seulement elle (review 1, constat 1)', async () => {
  const { viderLaSession, CLE } = await chargerModule()
  const s = stockage()
  s.setItem(CLE, '1'); s.setItem('hs_autre', 'x')
  viderLaSession({ referent: '', stockage: s })
  assert.equal(s.getItem('hs_autre'), null, 'le reste est vidé')
  assert.equal(s.getItem(CLE), '1', 'la note survit')
  const n = stockage()
  n.setItem('hs_autre', 'x')
  viderLaSession({ referent: 'https://www.hotesmart.com/x', stockage: n })
  assert.equal(n.m.size, 0, 'dans le navigateur, tout est vidé')
  const refuse = { getItem () { throw new Error('r') }, setItem () { throw new Error('r') }, clear () { throw new Error('r') } }
  assert.doesNotThrow(() => viderLaSession({ referent: REFERENT_APP, stockage: refuse }))
})

// ── shared/nav.js : la note au démarrage ────────────────────────────────────

function fenetre ({ referent = '', url = 'https://www.hotesmart.test/pages/aujourdhui', corps = '' } = {}) {
  // Les navigations (redirection vers la connexion) ne sont pas implémentées
  // par jsdom : on les tait, elles ne sont pas l'objet du banc.
  const virtualConsole = new VirtualConsole()
  const options = { url, runScripts: 'outside-only', pretendToBeVisual: true, virtualConsole }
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

async function ouvrirAbonnement ({ referent = '', note = false, subs = [], url = 'https://www.hotesmart.test/pages/abonnement.html', utilisateur = { id: 'u1' } } = {}) {
  const html = lire('pages/abonnement.html')
  const { estAppAndroid, viderLaSession } = await chargerModule()
  const corps = html.match(/<body>([\s\S]*?)<script type="module">/)[1]
  const w = fenetre({ referent, url, corps })
  if (note) w.sessionStorage.setItem('hs_app_android', '1')
  const journal = { tables: [], fetch: [] }
  w.fetch = async (url) => { journal.fetch.push(String(url)); return { ok: false, json: async () => ({}) } }
  w.__pont = {
    exigerCompteProprePage: async () => true,
    supabase: supabaseFactice(journal, { subs }),
    getUser: async () => utilisateur,
    signOut: async () => { journal.deconnecte = true },
    markOnboardingCompleted: async () => {},
    estAppAndroid: () => estAppAndroid({ referent: w.document.referrer, stockage: w.sessionStorage }),
    viderLaSession: () => viderLaSession({ referent: w.document.referrer, stockage: w.sessionStorage })
  }
  const source = scriptDeModule(html)
    .replace(/^\s*import \{ exigerCompteProprePage \} from '\/shared\/compte-courant\.js'\s*$/m, 'const { exigerCompteProprePage } = window.__pont')
    .replace(/^import \{ supabase, getUser, signOut \} from '\/shared\/supabase\.js';$/m, 'const { supabase, getUser, signOut } = window.__pont;')
    .replace(/^import \{ markOnboardingCompleted \} from '\/components\/auth-guard\.js';$/m, 'const { markOnboardingCompleted } = window.__pont;')
    .replace(/^import \{ estAppAndroid, viderLaSession \} from '\/shared\/app-android\.js';$/m, 'const { estAppAndroid, viderLaSession } = window.__pont;')
  assert.doesNotMatch(source, /^\s*import /m, 'tous les imports de la page sont remplacés')
  // Les imports d'un module sont remontés en tête : le banc les pose en tête aussi.
  const tete = 'const { exigerCompteProprePage, supabase, getUser, signOut, markOnboardingCompleted, estAppAndroid, viderLaSession } = window.__pont;\n'
  const corpsModule = source.replace(/^\s*const \{[^}]+\} = window\.__pont;?\s*$/gm, '')
  let erreur = null
  try { await w.eval(`(async () => {\n${tete}${corpsModule}\n})()`) } catch (e) { erreur = e }
  return { w, d: w.document, journal, erreur }
}

const attendre = () => new Promise(r => setTimeout(r, 0))

async function toutCliquer (d) {
  for (const b of d.querySelectorAll('button')) { b.click(); await attendre() }
  await attendre(); await attendre()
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
  await toutCliquer(d)
  assert.deepEqual(journal.fetch, [], 'aucun appel Stripe, même en touchant chaque bouton de la page')
})

test('dans l\'application, le sous-titre promotionnel n\'est jamais visible, même avant le module (review 1, constat 2)', () => {
  const html = lire('pages/abonnement.html')
  const d = new JSDOM(html.replace(/<script[\s\S]*?<\/script>/g, '')).window.document
  assert.equal(d.querySelector('.ab-subtitle').hidden, true, 'masqué dans le HTML, révélé par le module dans le navigateur')
})

test('/abonnement, premier document de l\'application, note le fait même si la session a expiré (review 1, constat 3)', async () => {
  const { w, erreur } = await ouvrirAbonnement({ referent: REFERENT_APP, utilisateur: null })
  assert.ok(erreur, 'la page renvoie vers la connexion')
  assert.equal(w.sessionStorage.getItem('hs_app_android'), '1', 'noté avant le renvoi')
})

test('dans l\'application, un retour de Stripe n\'invite pas à payer (review 1, constat 4)', async () => {
  for (const q of ['canceled=true', 'success=true&module=guestflow']) {
    const { d } = await ouvrirAbonnement({ referent: REFERENT_APP, url: 'https://www.hotesmart.test/pages/abonnement.html?' + q })
    assert.equal(d.getElementById('banners').textContent.trim(), '', q)
    assert.match(d.getElementById('content').textContent, /se gère sur le site/)
  }
})

test('se déconnecter dans l\'application garde la note pour la reconnexion (review 1, constat 1)', async () => {
  const { w, d, journal } = await ouvrirAbonnement({ referent: REFERENT_APP })
  w.sessionStorage.setItem('hs_autre', 'x')
  d.getElementById('logout-link').click()
  await attendre(); await attendre()
  assert.equal(journal.deconnecte, true)
  assert.equal(w.sessionStorage.getItem('hs_autre'), null, 'le reste de la session est vidé, comme avant')
  assert.equal(w.sessionStorage.getItem('hs_app_android'), '1', 'la note survit')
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
  // Le banc des clics distingue : dans le navigateur, l'essai part vers Stripe.
  d.querySelector('[data-action="start"]').click()
  d.getElementById('qty-confirm').click()
  await attendre(); await attendre(); await attendre()
  assert.ok(journal.fetch.some(u => u.includes('create_checkout')), 'le paiement part dans le navigateur')
})

test('contre-épreuve : un abonné dans le navigateur garde « Gérer le paiement »', async () => {
  const { d } = await ouvrirAbonnement({ subs: SUB_ACTIF })
  assert.ok(d.querySelector('[data-action="portal"]'), 'le portail Stripe reste sur le site')
})

// ── Le bandeau d'incitation ─────────────────────────────────────────────────

async function rendreBandeau ({ referent = '', onboardingFini = true, ferme = false, rendre = false } = {}) {
  const { estAppAndroid } = await chargerModule()
  const w = fenetre({ referent, url: 'https://www.hotesmart.test/pages/settings' })
  if (ferme) w.sessionStorage.setItem('hs_ob_banner_dismissed', '1')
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
  return rendre ? w : w.document.getElementById('hs-ob-banner')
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

test('une page à barre latérale ouverte en premier dans l\'application note le fait, même sans bandeau (review 1, constat 5)', async () => {
  for (const cas of [{ ferme: true }, { onboardingFini: false }]) {
    const w = await rendreBandeau({ referent: REFERENT_APP, rendre: true, ...cas })
    assert.equal(w.sessionStorage.getItem('hs_app_android'), '1', JSON.stringify(cas))
  }
})

// ── /onboarding (décision de Thierry du 10 décembre 2026) ───────────────────

const ONBOARDING = () => lire('pages/onboarding.html')

function extraireDe (page, debut) {
  const i = page.indexOf(debut)
  assert.ok(i !== -1, `introuvable : ${debut}`)
  let profondeur = 0
  for (let j = page.indexOf('{', i); j < page.length; j++) {
    if (page[j] === '{') profondeur++
    else if (page[j] === '}' && --profondeur === 0) return page.slice(i, j + 1)
  }
  throw new Error('accolade non refermée')
}

function etapes (enApplication) {
  const page = ONBOARDING()
  const w = fenetre({ url: 'https://www.hotesmart.test/pages/onboarding.html', corps: '<div id="c"></div>' })
  w.__pont = { enApplication }
  w.eval(`window.__etapes = (function () {
    const enApplication = window.__pont.enApplication
    const getPath = () => [5, 6, 7], getNextStep = () => 6, goToStep = () => {}, finishOnboarding = () => {}
    let currentStep = 5
    ${extraireDe(page, 'function renderStep5Placeholder(c)')}
    ${extraireDe(page, 'function renderStep7Placeholder(c)')}
    return { renderStep5Placeholder, renderStep7Placeholder }
  })()`)
  const c = w.document.getElementById('c')
  w.__etapes.renderStep5Placeholder(c)
  const sms = c.textContent
  w.__etapes.renderStep7Placeholder(c)
  return { sms, fin: c.textContent, bouton: c.querySelector('#btn-finish').textContent }
}

test('dans l\'application, l\'onboarding ne parle ni d\'offre, ni d\'abonnement payant, ni d\'essai à activer', () => {
  const app = etapes(true)
  assert.doesNotMatch(app.sms, /offres|Pro et Premium|abonnement payant|souscri/i)
  assert.match(app.sms, /alertes urgentes sont disponibles dans la messagerie/)
  assert.doesNotMatch(app.fin, /essai|GuestFlow AI/i)
  assert.match(app.fin, /Votre configuration est terminée\./)
  assert.equal(app.bouton, 'Terminer →')
})

test('contre-épreuve : dans le navigateur, l\'onboarding garde ses phrases', () => {
  const site = etapes(false)
  assert.match(site.sms, /Les SMS sont inclus dans les offres Pro et Premium\./)
  assert.match(site.sms, /après avoir souscrit à un abonnement payant/)
  assert.match(site.fin, /activez votre essai gratuit GuestFlow AI/)
  assert.equal(site.bouton, 'Activer mon essai →')
})

test('/onboarding note l\'application avant son premier await', () => {
  const page = ONBOARDING()
  const note = page.indexOf('const enApplication = estAppAndroid()')
  const premierAwait = page.indexOf('await ', page.indexOf('<script type="module">'))
  assert.ok(note !== -1 && note < premierAwait, 'la note précède le premier await du module')
})

test('se déconnecter de /onboarding dans l\'application garde la note (constat 1, hors du diff)', async () => {
  const { viderLaSession } = await chargerModule()
  const page = ONBOARDING()
  const w = fenetre({ referent: REFERENT_APP, url: 'https://www.hotesmart.test/pages/onboarding.html', corps: '<a id="logout-link" href="#"></a>' })
  w.sessionStorage.setItem('hs_app_android', '1')
  w.sessionStorage.setItem('hs_autre', 'x')
  const journal = {}
  w.__pont = {
    viderLaSession: () => viderLaSession({ referent: w.document.referrer, stockage: w.sessionStorage }),
    signOut: async () => { journal.deconnecte = true }
  }
  const debut = "document.getElementById('logout-link').onclick = async function (e)"
  w.eval(`(function () { const { viderLaSession, signOut } = window.__pont; ${extraireDe(page, debut)} })()`)
  w.document.getElementById('logout-link').click()
  await new Promise(r => setTimeout(r, 0))
  assert.equal(journal.deconnecte, true)
  assert.equal(w.sessionStorage.getItem('hs_autre'), null)
  assert.equal(w.sessionStorage.getItem('hs_app_android'), '1')
})
