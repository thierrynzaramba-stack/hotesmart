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

test('LE TEST QUI COMPTE : le renvoi /abonnement note le fait exactement quand la règle le reconnaît (review 2, constat 1)', async () => {
  const { vientDeLApplication, CLE } = await chargerModule()
  const page = lire('pages/abonnement.html')
  const script = page.match(/<script>([\s\S]*?)<\/script>/)
  assert.ok(script, 'le script du renvoi')
  for (const [ref, attendu] of REFERENTS) {
    const w = fenetre({ referent: ref, url: 'https://www.hotesmart.test/pages/abonnement?canceled=true' })
    w.eval(script[1])
    const note = w.sessionStorage.getItem(CLE) === '1'
    assert.equal(note, vientDeLApplication(w.document.referrer), `le renvoi et la règle d'accord pour ${ref || '(vide)'}`)
    assert.equal(note, attendu, ref || '(vide)')
  }
})

test('nav.js ne lève pas quand le stockage est refusé', () => {
  const w = fenetre({ referent: REFERENT_APP })
  Object.defineProperty(w, 'sessionStorage', { get () { throw new Error('refusé') } })
  assert.doesNotThrow(() => w.eval(lire('shared/nav.js')))
})

// ── La rubrique Abonnement des Réglages ─────────────────────────────────────
//
// Depuis l'étape 2b des Réglages V5, /abonnement n'est plus qu'un renvoi vers
// /settings?onglet=abonnement : la règle vit dans la rubrique
// (shared/reglages-abonnement.js, option `consultationSeule`), et le banc des
// Réglages exécute la VRAIE page.

const { monter } = require('./outils/banc-reglages')

const ECRAN_ABO = { status: 200, corps: { beta: false, abonnements: [{ module: 'guestflow', status: 'active', current_period_end: '2027-01-10T00:00:00Z', cancel_at_period_end: false, quantity: 2 }] } }
const reseauAbo = async (u) => (u === '/api/ecran/abonnement' ? ECRAN_ABO : { status: 404, corps: {} })
const ouvrirRubrique = (o = {}) => monter({ url: '/settings?onglet=abonnement', fetch: reseauAbo, ...o })
const appels = (b) => b.journal.fetch.map(f => f.url)
const texteDe = (el) => (el ? el.textContent.replace(/\s+/g, ' ').trim() : '')

test('LE TEST QUI COMPTE : dans l\'application, la rubrique Abonnement dit la phrase, et rien d\'autre', async () => {
  const b = await ouvrirRubrique({ referent: REFERENT_APP })
  assert.equal(b.$('zone-abonnement').hidden, false)
  assert.equal(b.$('abo-application').hidden, false)
  assert.equal(texteDe(b.$('abo-application')), 'Votre abonnement se gère sur le site HôteSmart, depuis un navigateur.')
  assert.equal(b.$('abo-application').querySelectorAll('a, button').length, 0, 'sans lien')
  assert.equal(b.$('abo-cartes').innerHTML, '', 'aucune carte, aucun prix')
  assert.equal(b.$('abo-sous-titre').hidden, true, 'pas de sous-titre promotionnel')
  assert.deepEqual(appels(b), [], 'aucune lecture des offres, aucun appel Stripe')
  assert.equal(b.w.sessionStorage.getItem('hs_app_android'), '1')
})

test('dans l\'application, un geste de carte reste inerte, même s\'il existait (review 2, constat 2)', async () => {
  const b = await ouvrirRubrique({ referent: REFERENT_APP })
  // La rubrique ne dessine aucune carte dans l'application : on pose à la main
  // les boutons qu'elle dessinerait, pour éprouver la garde des gestes.
  b.$('abo-cartes').innerHTML = ['demarrer', 'portail', 'annuler']
    .map(g => `<button type="button" data-geste="${g}" data-module="guestflow">${g}</button>`).join('')
  for (const bouton of b.qq('#abo-cartes [data-geste]')) await b.cliquer(bouton)
  assert.equal(b.$('abo-fenetre').classList.contains('open'), false, 'la fenêtre « Combien de… » ne s\'ouvre pas')
  assert.deepEqual(appels(b), [], 'ni essai, ni annulation, ni portail')
  assert.deepEqual(b.journal.navigations, [])
  assert.deepEqual(b.journal.confirmations, [])
})

test('contre-épreuve : dans le navigateur, les mêmes gestes partent', async () => {
  const b = await ouvrirRubrique()
  await b.cliquer(b.q('[data-geste="demarrer"]'))
  assert.equal(b.$('abo-fenetre').classList.contains('open'), true)
})

test('le sous-titre promotionnel est masqué dans le HTML des Réglages, révélé par le navigateur seulement (review 2, constat 3)', async () => {
  const html = lire('pages/settings.html')
  const d = new JSDOM(html.replace(/<script[\s\S]*?<\/script>/g, '')).window.document
  assert.equal(d.getElementById('abo-sous-titre').hidden, true)
})

test('la note de la session suffit : la rubrique ouverte depuis une autre page de l\'application', async () => {
  const b = await ouvrirRubrique({ referent: 'https://hotesmart.vercel.app/pages/aujourdhui', applicationNotee: true })
  assert.equal(b.$('abo-application').hidden, false)
  assert.equal(b.$('abo-cartes').innerHTML, '')
  assert.deepEqual(appels(b), [])
})

test('dans l\'application, un retour de Stripe n\'invite pas à payer, et l\'adresse est nettoyée', async () => {
  for (const q of ['canceled=true', 'success=true&module=guestflow']) {
    const b = await ouvrirRubrique({ referent: REFERENT_APP, url: '/settings?onglet=abonnement&' + q })
    assert.equal(b.$('msg-abonnement').hidden, true, q)
    assert.equal(texteDe(b.$('msg-abonnement')), '', q)
    assert.equal(b.w.location.search, '?onglet=abonnement', q)
  }
})

test('les Réglages notent l\'application avant le premier await, même si la garde ne rend jamais la main', async () => {
  const b = await monter({ url: '/settings', referent: REFERENT_APP, fetch: reseauAbo, garde: () => new Promise(() => {}) })
  await b.attendre()
  assert.equal(b.w.sessionStorage.getItem('hs_app_android'), '1')
})

test('contre-épreuve : dans le navigateur, la rubrique montre les offres et les gestes Stripe comme avant', async () => {
  const b = await ouvrirRubrique({ referent: 'https://hotesmart.vercel.app/pages/aujourdhui' })
  assert.deepEqual(appels(b), ['/api/ecran/abonnement'])
  assert.equal(b.$('abo-application').hidden, true)
  assert.equal(b.$('abo-sous-titre').hidden, false)
  assert.equal(b.qq('.abo-carte').length, 4)
  assert.ok(b.q('[data-geste="portail"]'), 'le portail pour le module actif')
  assert.ok(b.q('[data-geste="demarrer"]'), 'l\'essai pour les autres')
  assert.equal(b.w.sessionStorage.getItem('hs_app_android'), null)
})

test('contre-épreuve : dans le navigateur, le retour de Stripe se dit', async () => {
  const b = await ouvrirRubrique({ url: '/settings?onglet=abonnement&canceled=true' })
  assert.equal(b.$('msg-abonnement').hidden, false)
  assert.notEqual(texteDe(b.$('msg-abonnement')), '')
})

test('le renvoi /abonnement reste celui de l\'étape 2b : il ne vend rien lui-même', () => {
  const page = lire('pages/abonnement.html')
  assert.match(page, /location\.replace\('\/settings\?' \+ p\.toString\(\)\)/)
  assert.doesNotMatch(page, /create_checkout|action=portal|€/)
})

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
