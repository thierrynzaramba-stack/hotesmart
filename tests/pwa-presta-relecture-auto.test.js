// tests/pwa-presta-relecture-auto.test.js — L'APP DES PRESTATAIRES SE RELIT TOUTE SEULE.
//
// Décision de Thierry du 9 décembre 2026 (spec : docs/specs/spec-menages-relecture-auto.md) :
// les ménages et ses jours se relisent au retour dans l'app et toutes les
// 5 minutes tant qu'elle est ouverte ; si la relecture échoue, un bandeau dit
// « Pas à jour · dernière mise à jour à HH:MM », et l'écran garde ce qu'il a.
//
// Le banc monte la VRAIE page (son module, tel quel, dans jsdom), capture la
// minuterie au lieu de l'armer, et pilote la visibilité, le réseau et les
// réponses du serveur.

const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')
const { JSDOM } = require('jsdom')

const FICHIER = path.join(__dirname, '..', 'apps', 'menages', 'public.html')
const HTML = fs.readFileSync(FICHIER, 'utf8')

const LECTURE = '/api/menages-public?token=jeton-test'
const JOURS = '/api/menages-public?action=disponibilites&token=jeton-test'

async function monter ({ apercu = false, premiere = 'ok', reluLe = null } = {}) {
  const m = /<script type="module">([\s\S]*?)<\/script>/.exec(HTML)
  assert.ok(m, 'le script de la page est introuvable')
  let src = m[1].replace(/^\s*import .*$/gm, '').replace(/^\s*initErrorHandler\(\)\s*$/gm, '')
  // Le module des notifications ne sert pas ici : on le dit indisponible.
  src = src.replace("import('/shared/push-prestataire.js')", 'Promise.reject(new Error("hors banc"))')
  const BOOT = 'chargerDisponibilites().catch('
  assert.equal(src.split(BOOT).length - 1, 1, 'le chargement du calendrier au démarrage est introuvable')
  src = src.replace(BOOT, 'globalThis.__pret = chargerDisponibilites().catch(')
  src += `
    globalThis.__r = {
      actifs: () => JSON.stringify([...activeProps].sort()),
      decocher: id => activeProps.delete(id),
      vieillir: () => { derniereTentative -= ${61 * 1000} },
      enVol: () => relectureEnVol
    }
  `

  const url = 'https://hotesmart.test/apps/menages/public.html?token=jeton-test' + (apercu ? '&apercu=1' : '')
  const dom = new JSDOM(HTML, { url, runScripts: 'outside-only' })
  const w = dom.window
  w.alert = () => {}
  w.matchMedia = q => ({ matches: false, media: q, addEventListener () {}, removeEventListener () {}, addListener () {}, removeListener () {} })
  if (reluLe) w.localStorage.setItem('menages-relu-le-v1', String(reluLe))

  // La minuterie est CAPTURÉE, pas armée : le banc la déclenche à la main.
  const minuteries = []
  w.setInterval = (fn, ms) => { minuteries.push({ fn, ms }); return minuteries.length }

  let enLigne = true
  Object.defineProperty(w.navigator, 'onLine', { get: () => enLigne, configurable: true })
  let vue = 'visible'
  Object.defineProperty(w.document, 'visibilityState', { get: () => vue, configurable: true })

  // Réponses du serveur, modifiables entre deux lectures.
  const serveur = {
    mode: premiere,         // 'ok' | 'panne' (503) | 'refus' (403) | 'reseau' (fetch lève)
    label: 'Berthe',
    biens: [{ propId: 'p1', propName: 'La bulle' }, { propId: 'p2', propName: 'Cœur de vie 23' }]
  }
  const appels = []
  w.fetch = async (u) => {
    const s = String(u)
    appels.push(s)
    if (serveur.mode === 'reseau') throw new TypeError('Failed to fetch')
    if (serveur.mode === 'panne' || serveur.mode === 'refus') {
      return { ok: false, status: serveur.mode === 'refus' ? 403 : 503, json: async () => ({ error: 'non' }) }
    }
    if (/action=disponibilites/.test(s)) {
      return { ok: true, status: 200, json: async () => ({ autorise: true, modifiable: true, regles: [], exceptions: [], conges: [] }) }
    }
    const bookings = serveur.biens.map((b, i) => ({ ...b, bookId: 'b' + i, arrival: '2030-01-01', departure: '2030-01-03', guestName: 'X' }))
    return { ok: true, status: 200, json: async () => ({ label: serveur.label, bookings, visibility_days: 30, events: [], comments: [], menages: [], done: [], a_prendre: [] }) }
  }

  vm.runInContext(src, dom.getInternalVMContext())
  for (let i = 0; i < 20000 && !w.__pret; i++) await new Promise(r => setImmediate(r))
  if (w.__pret) await w.__pret
  await laisser()

  const $ = id => w.document.getElementById(id)
  const bandeau = () => ($('sync-banner').style.display === 'none' ? null : $('sync-banner').textContent)
  const tic = async () => { for (const t of minuteries) t.fn(); await laisser() }
  const revenir = async () => {
    vue = 'hidden'; w.document.dispatchEvent(new w.Event('visibilitychange')); await laisser()
    vue = 'visible'; w.document.dispatchEvent(new w.Event('visibilitychange')); await laisser()
  }
  return {
    w, $, appels, serveur, minuteries, bandeau, tic, revenir, r: w.__r,
    cacher: () => { vue = 'hidden' },
    montrer: () => { vue = 'visible' },
    horsLigne: () => { enLigne = false },
    enLigne: async () => { enLigne = true; w.dispatchEvent(new w.Event('online')); await laisser() },
    lectures: () => appels.filter(u => u === LECTURE || u === JOURS)
  }
}

async function laisser () { for (let i = 0; i < 60; i++) await new Promise(r => setImmediate(r)) }

const heure = ms => { const d = new Date(ms); return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}` }

test('LE TEST QUI COMPTE : toutes les 5 minutes, les ménages ET ses jours se relisent, et l’écran suit', async () => {
  const p = await monter()
  assert.equal(p.minuteries.length, 1, 'une seule minuterie')
  assert.equal(p.minuteries[0].ms, 5 * 60 * 1000, 'toutes les 5 minutes')
  assert.equal(p.$('presta-label').textContent, 'Berthe')

  p.appels.length = 0
  p.serveur.label = 'Berthe (relue)'
  await p.tic()
  assert.deepEqual(p.lectures(), [LECTURE, JOURS], 'ses ménages, puis ses jours')
  assert.equal(p.$('presta-label').textContent, 'Berthe (relue)', 'l’écran montre la relecture')
  assert.equal(p.bandeau(), null, 'pas de bandeau quand tout va bien')
})

test('au retour dans l’app : relecture, mais pas deux fois dans la même minute', async () => {
  const p = await monter()
  p.r.vieillir()
  p.appels.length = 0
  await p.revenir()
  assert.deepEqual(p.lectures(), [LECTURE, JOURS], 'le retour relit')

  p.appels.length = 0
  await p.revenir()
  assert.deepEqual(p.lectures(), [], 'un second retour dans la minute ne relit pas')

  p.r.vieillir()
  await p.revenir()
  assert.deepEqual(p.lectures(), [LECTURE, JOURS], 'une minute plus tard, il relit')
})

test('app cachée : la minuterie ne relit rien', async () => {
  const p = await monter()
  p.appels.length = 0
  p.cacher()
  await p.tic()
  assert.deepEqual(p.appels, [], 'cachée : rien')
  // Et la même minuterie, l'app de nouveau visible, relit : c'est bien la
  // visibilité qui l'a retenue, pas une minuterie absente.
  p.montrer()
  await p.tic()
  assert.deepEqual(p.lectures(), [LECTURE, JOURS])
})

test('LE TEST QUI COMPTE : relecture ratée → l’écran garde ce qu’il a, et le bandeau dit l’heure de la dernière réussite', async () => {
  const p = await monter()
  const reluLe = Number(p.w.localStorage.getItem('menages-relu-le-v1'))
  assert.ok(reluLe > 0, 'la lecture réussie du démarrage est notée sur le téléphone')

  for (const mode of ['panne', 'reseau']) {
    p.serveur.mode = mode
    p.serveur.label = 'NE DOIT PAS APPARAÎTRE'
    await p.tic()
    assert.equal(p.$('presta-label').textContent, 'Berthe', `${mode} : l’écran n’est pas vidé ni remplacé`)
    assert.equal(p.bandeau(), `Pas à jour · dernière mise à jour à ${heure(reluLe)}`, mode)
  }

  // La relecture suivante réussit : le bandeau s'en va.
  p.serveur.mode = 'ok'
  p.serveur.label = 'Berthe'
  await p.tic()
  assert.equal(p.bandeau(), null)
})

test('hors ligne : aucune requête, le bandeau « hors ligne » parle ; au retour du réseau, relecture', async () => {
  const p = await monter()
  p.appels.length = 0
  p.horsLigne()
  await p.tic()
  assert.deepEqual(p.appels, [], 'pas de requête sans réseau')
  assert.match(p.bandeau(), /Hors ligne/, 'le message hors ligne passe avant « Pas à jour »')

  await p.enLigne()
  assert.deepEqual(p.lectures(), [LECTURE, JOURS], 'le retour du réseau relit')
  assert.equal(p.bandeau(), null)
})

test('pas pendant un geste : feuille ouverte → rien ; refermée → la relecture suivante passe', async () => {
  const p = await monter()
  p.appels.length = 0
  p.$('modal').style.display = 'flex'
  await p.tic()
  p.r.vieillir()
  await p.revenir()
  assert.deepEqual(p.appels, [], 'rien sous ses doigts')

  p.$('modal').style.display = 'none'
  await p.tic()
  assert.deepEqual(p.lectures(), [LECTURE, JOURS])
})

test('le filtre de biens survit : un bien décoché le reste, un bien NOUVEAU arrive coché', async () => {
  const p = await monter()
  assert.deepEqual(JSON.parse(p.r.actifs()), ['p1', 'p2'])
  p.r.decocher('p2')
  p.serveur.biens.push({ propId: 'p3', propName: 'Ofuro Futari' })
  await p.tic()
  assert.deepEqual(JSON.parse(p.r.actifs()), ['p1', 'p3'])
})

test('lien refusé au démarrage, ou aperçu de l’hôte : aucune minuterie armée', async () => {
  const refuse = await monter({ premiere: 'refus' })
  assert.equal(refuse.minuteries.length, 0, 'un lien refusé ne se relit pas en boucle')
  assert.match(refuse.w.document.querySelector('.content').textContent, /Token invalide/, 'l’écran le dit')
  // Et le démarrage s'arrête proprement : sans l'arrêt, il repeignait des
  // éléments disparus et levait (TypeError), ce qui fait échouer ce test.

  const apercu = await monter({ apercu: true })
  assert.equal(apercu.minuteries.length, 0, 'aperçu : rien')
})

test('démarrage sans réseau : la relecture est armée, et le bandeau donne l’heure gardée sur le téléphone', async () => {
  const hier = Date.now() - 20 * 3600 * 1000
  const p = await monter({ premiere: 'reseau', reluLe: hier })
  assert.equal(p.minuteries.length, 1, 'un démarrage sans réseau arme la relecture')
  assert.equal(p.bandeau(), `Pas à jour · dernière mise à jour à ${heure(hier)}`)

  // Le réseau revient : la relecture repart d'elle-même, le bandeau s'en va.
  p.serveur.mode = 'ok'
  await p.tic()
  assert.equal(p.bandeau(), null)
  assert.equal(p.$('presta-label').textContent, 'Berthe')
})
