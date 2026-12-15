'use strict'
// « Sur iPhone, le compte se déconnecte après une pause » (Thierry, 12 décembre
// 2026). Spec : docs/specs/spec-session-iphone.md.
//
// Après une heure, le jeton d'accès doit être renouvelé. Si le réseau manque,
// supabase-js rend `{ session: null, error: AuthRetryableFetchError }` et GARDE
// la session sur le disque. Deux défauts la traitaient comme une absence :
//   1. `requireAuth` renvoyait au formulaire de connexion ;
//   2. l'accueil (`appel()` de pages/aujourdhui.html) l'EFFAÇAIT (`signOut`).
// Ces tests EXÉCUTENT la garde et `appel()`, avec les vraies règles de
// shared/supabase.js (tests/outils/session-reseau.js).

const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('fs')
const path = require('path')
const { JSDOM } = require('jsdom')
const { reglesDeSession, estPanneReseau } = require('./outils/session-reseau')

const RACINE = path.join(__dirname, '..')
const lire = (rel) => fs.readFileSync(path.join(RACINE, rel), 'utf8')
const DICOS = Object.fromEntries(['fr', 'en', 'es'].map(l => [l, JSON.parse(lire(`shared/i18n/${l}.json`))]))
const PANNE = { name: 'AuthRetryableFetchError', message: 'Load failed', status: 0 }
const SESSION = { user: { id: 'u1' }, access_token: 'jeton' }
const tours = async (n = 30) => { for (let i = 0; i < n; i++) await Promise.resolve() }

// ─── 1. La règle partagée : lireSession / estPanneReseau ─────────────────────

test('lireSession dit POURQUOI la session manque : panne de réseau, ou absence', async () => {
  const avec = (reponse) => reglesDeSession({ auth: { getSession: async () => reponse } }).lireSession()
  assert.deepEqual(await avec({ data: { session: SESSION }, error: null }), { session: SESSION, panneReseau: false })
  assert.deepEqual(await avec({ data: { session: null }, error: PANNE }), { session: null, panneReseau: true })
  // Un refus définitif du serveur (jeton révoqué, déjà utilisé) n'est PAS une
  // panne : le client a déjà effacé la session, la connexion est la bonne issue.
  assert.deepEqual(await avec({ data: { session: null }, error: { name: 'AuthApiError', status: 400 } }), { session: null, panneReseau: false })
  assert.deepEqual(await avec({ data: { session: null }, error: null }), { session: null, panneReseau: false })
  // Elle lève comme le client lève : la garde garde son chemin « illisible ».
  const leve = reglesDeSession({ auth: { getSession: async () => { throw new Error('verrou') } } })
  await assert.rejects(leve.lireSession(), /verrou/)
  assert.equal(estPanneReseau(PANNE), true)
  assert.equal(estPanneReseau(new TypeError('Load failed')), false, 'seule l erreur que supabase-js a déjà réessayée compte')
  assert.equal(estPanneReseau(undefined), false)
})

// ─── 2. requireAuth (components/auth-guard.js), EXÉCUTÉ ──────────────────────

function batirRequireAuth () {
  return lire('components/auth-guard.js')
    .replace(/^import[\s\S]*?from\s+'[^']*'\s*$/gm, '')
    .replace(/^export\s+/gm, '') + '\n;return { requireAuth }'
}

function stockage () {
  const m = new Map()
  return { getItem: k => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: k => m.delete(k) }
}

// `lectures` : la suite des réponses de `lireSession`, une par appel (la
// dernière se répète). Une entrée `'leve'` fait lever, une promesse est rendue
// telle quelle (pour tenir une relecture en vol).
function monterGarde ({ lectures, I18n } = {}) {
  const dom = new JSDOM('<!doctype html><html><body><main>page</main></body></html>', { pretendToBeVisual: true, url: 'https://www.hotesmart.com/pages/aujourdhui' })
  const document = dom.window.document
  const journal = { redirections: [], rechargements: 0, lectures: 0 }
  const ecouteurs = {}
  const window = {
    location: {
      pathname: '/pages/aujourdhui',
      search: '',
      replace: u => journal.redirections.push(u),
      reload: () => { journal.rechargements++ }
    },
    addEventListener: (type, fn) => { (ecouteurs[type] = ecouteurs[type] || []).push(fn) },
    I18n
  }
  const file = [...lectures]
  const lireSession = async () => {
    journal.lectures++
    const r = file.length > 1 ? file.shift() : file[0]
    if (r === 'leve') throw new Error('lecture de session impossible')
    return r
  }
  // L'ancienne API, pour que la contre-épreuve exécute le code d'avant dans
  // les mêmes conditions : ce que `getSession()` rendait sur cette lecture.
  const getSession = async () => { const r = await lireSession(); return r.session }
  const chaine = { select: () => chaine, eq: () => chaine, maybeSingle: async () => ({ data: { current_step: 3, completed: true }, error: null }), insert: async () => ({ error: null }) }
  // Les abonnés à l'état de session : la garde écoute le minuteur de
  // renouvellement de supabase-js (review 1, constat 1).
  const abonnes = []
  const auth = { onAuthStateChange: (fn) => { abonnes.push(fn); return { data: { subscription: { unsubscribe () {} } } } } }
  // eslint-disable-next-line no-new-func
  const sorti = new Function('supabase', 'lireSession', 'getSession', 'purgerCachesLocaux', 'chargerContexte', 'reinitialiser',
    'window', 'document', 'sessionStorage', 'localStorage', 'console', 'navigator', 'Notification', batirRequireAuth())(
    { from: () => chaine, auth }, lireSession, getSession, async () => {}, async () => ({ comptes: [{ user_id: 'u1' }] }), () => {},
    window, document, stockage(), stockage(), { error: () => {}, warn: () => {}, log: () => {} }, {}, undefined)
  const signal = async (type) => { for (const fn of ecouteurs[type] || []) fn(); await tours() }
  const emettre = async (evenement) => { for (const fn of abonnes) fn(evenement, null); await tours() }
  return { requireAuth: sorti.requireAuth, document, journal, signal, ecouteurs, emettre, abonnes }
}

test('LE TEST QUI COMPTE (défaut 1) : une session nulle PAR PANNE DE RÉSEAU ne renvoie pas au formulaire — l hôte reste, sous « Vous êtes hors connexion »', async () => {
  const g = monterGarde({ lectures: [{ session: null, panneReseau: true }] })
  assert.equal(await g.requireAuth(), null, 'les appelants s arrêtent sur null, comme pour une redirection')
  assert.deepEqual(g.journal.redirections, [], 'la panne de réseau a envoyé au formulaire de connexion')
  const boite = g.document.querySelector('[data-hors-connexion]')
  assert.ok(boite, 'aucun écran ne dit pourquoi la page ne se charge pas')
  // Les textes de la page hors-ligne du service worker, au caractère du
  // dictionnaire français (repli quand le moteur i18n est absent).
  assert.equal(boite.querySelector('h1').textContent, DICOS.fr['offline.title'])
  assert.equal(boite.querySelector('h1').getAttribute('data-i18n'), 'offline.title')
  assert.equal(boite.querySelector('[data-reessayer]').textContent, DICOS.fr['offline.retry'])
  assert.equal(boite.querySelector('[data-reessayer]').getAttribute('data-i18n'), 'offline.retry')
  assert.equal(boite.getAttribute('role'), 'alert')
  assert.doesNotMatch(boite.getAttribute('style'), /#[0-9a-f]{3,8}\b/i, 'aucun hexa hors de la charte')
})

test('LE TEST QUI COMPTE (défaut 1) : le retour du réseau relit la session et RECHARGE la page ; une vraie absence, alors seulement, mène à la connexion', async () => {
  const revient = monterGarde({ lectures: [{ session: null, panneReseau: true }, { session: SESSION, panneReseau: false }] })
  await revient.requireAuth()
  await revient.signal('online')
  assert.equal(revient.journal.rechargements, 1, 'le réseau est revenu, la page ne repart pas')
  assert.deepEqual(revient.journal.redirections, [])

  // Au retour de l'appli (iPhone qui se réveille) : la session a disparu pour
  // de bon → la connexion, avec l'écran à retrouver.
  const absente = monterGarde({ lectures: [{ session: null, panneReseau: true }, { session: null, panneReseau: false }] })
  await absente.requireAuth()
  absente.document.dispatchEvent(new absente.document.defaultView.Event('visibilitychange'))
  await tours()
  assert.deepEqual(absente.journal.redirections, ['/pages/login.html?next=%2Fpages%2Faujourdhui'])
  assert.equal(absente.journal.rechargements, 0)

  // Toujours en panne : rien ne bouge, on attend le signal suivant.
  const toujours = monterGarde({ lectures: [{ session: null, panneReseau: true }] })
  await toujours.requireAuth()
  await toujours.signal('online')
  assert.equal(toujours.journal.lectures, 2)
  assert.deepEqual(toujours.journal.redirections, [])
  assert.equal(toujours.journal.rechargements, 0)
})

test('« Réessayer » relit une fois à la fois : bouton occupé pendant la relecture (supabase-js réessaie déjà ~30 s), libéré après', async () => {
  let liberer
  const enVol = new Promise(resolve => { liberer = resolve })
  const g = monterGarde({ lectures: [{ session: null, panneReseau: true }, enVol, { session: null, panneReseau: true }] })
  await g.requireAuth()
  const bouton = g.document.querySelector('[data-reessayer]')
  bouton.click()
  await tours()
  assert.equal(bouton.disabled, true)
  assert.equal(bouton.getAttribute('aria-busy'), 'true')
  bouton.click(); await g.signal('online')
  assert.equal(g.journal.lectures, 2, 'des signaux pendant la relecture en relancent une autre')
  liberer({ session: null, panneReseau: true })
  await tours()
  assert.equal(bouton.disabled, false)
  assert.equal(bouton.hasAttribute('aria-busy'), false)
  assert.deepEqual(g.journal.redirections, [])
  // Un second appel de requireAuth sur la page ne double ni l'écran ni les écouteurs.
  await g.requireAuth()
  assert.equal(g.document.querySelectorAll('[data-hors-connexion]').length, 1)
  assert.equal((g.ecouteurs.online || []).length, 1)
})

test('l écran « hors connexion » parle la langue de l hôte quand la page charge le moteur i18n', async () => {
  for (const langue of ['en', 'es']) {
    const I18n = {
      init: async () => langue,
      apply: (racine) => { for (const el of racine.querySelectorAll('[data-i18n]')) el.textContent = DICOS[langue][el.getAttribute('data-i18n')] }
    }
    const g = monterGarde({ lectures: [{ session: null, panneReseau: true }], I18n })
    await g.requireAuth()
    await tours()
    const boite = g.document.querySelector('[data-hors-connexion]')
    assert.equal(boite.querySelector('h1').textContent, DICOS[langue]['offline.title'])
    assert.equal(boite.querySelector('[data-reessayer]').textContent, DICOS[langue]['offline.retry'])
  }
  // Un moteur qui échoue (dictionnaire injoignable) laisse le repli français.
  const g = monterGarde({ lectures: [{ session: null, panneReseau: true }], I18n: { init: async () => { throw new Error('hors ligne') }, apply: () => {} } })
  await g.requireAuth()
  await tours()
  assert.equal(g.document.querySelector('[data-hors-connexion] h1').textContent, DICOS.fr['offline.title'])
})

test('les chemins d avant ne changent pas : session absente ou illisible → la connexion, avec l écran à retrouver', async () => {
  const absente = monterGarde({ lectures: [{ session: null, panneReseau: false }] })
  assert.equal(await absente.requireAuth(), null)
  assert.deepEqual(absente.journal.redirections, ['/pages/login.html?next=%2Fpages%2Faujourdhui'])
  assert.equal(absente.document.querySelector('[data-hors-connexion]'), null)
  const illisible = monterGarde({ lectures: ['leve'] })
  assert.equal(await illisible.requireAuth(), null)
  assert.deepEqual(illisible.journal.redirections, ['/pages/login.html?next=%2Fpages%2Faujourdhui'])
  const presente = monterGarde({ lectures: [{ session: SESSION, panneReseau: false }] })
  assert.equal((await presente.requireAuth()).user.id, 'u1')
  assert.deepEqual(presente.journal.redirections, [])
})

test('LE TEST QUI COMPTE (review 1, constat 1) : pendant les 60 s où supabase-js 2.118 mémorise l échec, la relecture rend la même panne — c est le renouvellement de son minuteur qui fait repartir la page', async () => {
  // Le double reproduit la mémoire : toutes les relectures rendent la panne,
  // sans requête, comme le vrai client pendant `REFRESH_FAILURE_COOLDOWN_MS`.
  const g = monterGarde({ lectures: [{ session: null, panneReseau: true }] })
  await g.requireAuth()
  await g.signal('online')
  assert.equal(g.journal.rechargements, 0, 'le signal du réseau est consommé pendant la mémoire')
  assert.equal(g.abonnes.length, 1, 'la garde n écoute pas le minuteur de renouvellement')
  await g.emettre('INITIAL_SESSION')
  assert.equal(g.journal.rechargements, 0, 'l événement émis à l abonnement ne dit rien de neuf')
  await g.emettre('TOKEN_REFRESHED')
  assert.equal(g.journal.rechargements, 1, 'la session est renouvelée, la page reste « hors connexion »')
  // Une seule navigation, même si un autre signal arrive ensuite.
  await g.emettre('SIGNED_IN'); await g.signal('online')
  assert.equal(g.journal.rechargements, 1)
  assert.deepEqual(g.journal.redirections, [])
  // Un refus définitif pendant l'attente : la connexion.
  const refus = monterGarde({ lectures: [{ session: null, panneReseau: true }] })
  await refus.requireAuth()
  await refus.emettre('SIGNED_OUT')
  assert.deepEqual(refus.journal.redirections, ['/pages/login.html?next=%2Fpages%2Faujourdhui'])
  assert.equal(refus.journal.rechargements, 0)
})

test('review 1, constat 3 : une appli qui passe en ARRIÈRE-PLAN ne relit rien ; une relecture qui LÈVE mène à la connexion, comme au chargement', async () => {
  const cachee = monterGarde({ lectures: [{ session: null, panneReseau: true }, { session: SESSION, panneReseau: false }] })
  await cachee.requireAuth()
  Object.defineProperty(cachee.document, 'visibilityState', { value: 'hidden', configurable: true })
  cachee.document.dispatchEvent(new cachee.document.defaultView.Event('visibilitychange'))
  await tours()
  assert.equal(cachee.journal.lectures, 1, 'une relecture part quand l appli se cache')
  assert.equal(cachee.journal.rechargements, 0)
  const leve = monterGarde({ lectures: [{ session: null, panneReseau: true }, 'leve'] })
  await leve.requireAuth()
  await leve.signal('online')
  assert.deepEqual(leve.journal.redirections, ['/pages/login.html?next=%2Fpages%2Faujourdhui'])
})

// ─── 3. appel() de l'accueil (pages/aujourdhui.html), EXÉCUTÉ ────────────────

// `appel` et sa sortie, LUS DANS LA PAGE : de `let sessionPerdue` à la fin de
// `refermerLaSession`.
function batirAppel () {
  const src = lire('pages/aujourdhui.html')
  const debut = src.indexOf('let sessionPerdue = false')
  const finSortie = src.indexOf('\n}\n', src.indexOf('function refermerLaSession ()'))
  assert.ok(debut > 0 && finSortie > debut, 'appel / refermerLaSession introuvables dans la page')
  return src.slice(debut, finSortie + 2) + '\n;return { appel }'
}

function monterAppel ({ reponseSession, statut = 200 }) {
  const journal = { sorties: 0, fetch: 0 }
  const supabase = { auth: { getSession: async () => reponseSession } }
  const fetch = async () => { journal.fetch++; return { status: statut, ok: statut < 400, json: async () => ({ ok: true }) } }
  // eslint-disable-next-line no-new-func
  const { appel } = new Function('supabase', 'signOut', 'estPanneReseau', 'enteteCompte', 'fetch', 'console', batirAppel())(
    supabase, async () => { journal.sorties++ }, estPanneReseau, () => ({}), fetch, { error: () => {} })
  return { appel, journal }
}

test('LE TEST QUI COMPTE (défaut 2) : sur l accueil, une panne de réseau au renouvellement N EFFACE PAS la session — c est une lecture qui échoue', async () => {
  const p = monterAppel({ reponseSession: { data: { session: null }, error: PANNE } })
  await assert.rejects(p.appel('/api/ecran/aujourdhui'), (e) => e.reseau === true && e.status === 0)
  await tours()
  assert.equal(p.journal.sorties, 0, 'signOut appelé : la session valide de l hôte est effacée')
  assert.equal(p.journal.fetch, 0)
})

test('sur l accueil, une session réellement absente ou un 401 du serveur referment la session, comme avant', async () => {
  const absente = monterAppel({ reponseSession: { data: { session: null }, error: null } })
  await assert.rejects(absente.appel('/api/ecran/aujourdhui'), (e) => e.status === 401)
  await tours()
  assert.equal(absente.journal.sorties, 1)
  const refusee = monterAppel({ reponseSession: { data: { session: null }, error: { name: 'AuthApiError', status: 400 } } })
  await assert.rejects(refusee.appel('/api/ecran/aujourdhui'), (e) => e.status === 401)
  await tours()
  assert.equal(refusee.journal.sorties, 1, 'un refus définitif du serveur n est pas une panne de réseau')
  const quatreCentUn = monterAppel({ reponseSession: { data: { session: SESSION }, error: null }, statut: 401 })
  await assert.rejects(quatreCentUn.appel('/api/ecran/aujourdhui'), (e) => e.status === 401)
  await tours()
  assert.equal(quatreCentUn.journal.sorties, 1)
  const ok = monterAppel({ reponseSession: { data: { session: SESSION }, error: null } })
  assert.deepEqual(await ok.appel('/api/ecran/aujourdhui'), { ok: true })
  assert.equal(ok.journal.sorties, 0)
})
