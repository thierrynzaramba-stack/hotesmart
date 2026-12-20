// tests/aide-fenetre-dom.test.js — le bouton « Aide » (shared/nav.js) et la
// fenêtre d'aide (shared/aide/fenetre.js), exécutés dans un vrai DOM.
// Spec : docs/specs/spec-aide-hotesmart.md §4 et §8 (case « Performance »).
//
// ⚠ CE QUE CES TESTS GARDENT :
//  1. LA FENÊTRE NE SE CHARGE QU'AU CLIC — sauf si l'aide était ouverte (ou en
//     guidage) sur la page d'avant : un écran où l'hôte n'ouvre pas l'aide ne
//     paie rien ;
//  2. AUCUN CONTENU DANS LE NAVIGATEUR : le stockage de session ne garde que
//     l'identifiant de la conversation et l'état de la fenêtre ;
//  3. rien de ce que l'hôte ou l'IA a écrit n'entre en HTML, et un lien
//     d'étape ne vient que du serveur ;
//  4. aucun texte en dur : tout passe par `aide.*` ;
//  5. le guidage pas à pas avance, se termine, et se rouvre en fenêtre.

const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { JSDOM } = require('jsdom')

const NAV = fs.readFileSync(path.join(__dirname, '..', 'shared', 'nav.js'), 'utf8')
const FENETRE = fs.readFileSync(path.join(__dirname, '..', 'shared', 'aide', 'fenetre.js'), 'utf8')
const FR = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'shared', 'i18n', 'fr.json'), 'utf8'))
const CONV = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'

const PAGE = `<!doctype html><html><head></head><body>
  <header class="topbar"><div class="topbar__actions"><button data-menu-toggle>≡</button><div data-menu hidden></div></div></header>
</body></html>`

function fenetre ({ chemin = '/calendrier', reponses = {}, etat = null, logs = [] } = {}) {
  const dom = new JSDOM(PAGE, { url: `https://hotesmart.vercel.app${chemin}`, runScripts: 'outside-only', pretendToBeVisual: true })
  const w = dom.window
  // `t` rend la clé et ses variables : un texte qui n'en vient pas se voit.
  w.I18n = { lang: 'fr', t: (k, v) => `⟨${k}${v ? ' ' + JSON.stringify(v) : ''}⟩`, apply (root) { root.querySelectorAll('[data-i18n]').forEach(e => { e.textContent = w.I18n.t(e.dataset.i18n) }) } }
  if (etat) w.sessionStorage.setItem('hs.aide', JSON.stringify(etat))
  const appels = []
  w.__apiCall = async (endpoint, methode, corps) => {
    appels.push({ endpoint, methode, corps: corps == null ? corps : JSON.parse(JSON.stringify(corps)) })
    const cle = methode === 'GET' ? 'GET' : corps.action
    const r = typeof reponses[cle] === 'function' ? reponses[cle](corps) : reponses[cle]
    if (r && r.erreur) { const e = new Error(r.erreur); e.status = r.status; e.code = r.erreur; throw e }
    // Une réponse réseau est toujours un objet NEUF : les fixtures partagées ne
    // doivent pas être modifiées par la fenêtre d'un test à l'autre.
    return JSON.parse(JSON.stringify(r || {}))
  }
  // Le module reçoit `api` comme shared/api-client.js le lui donne : `api.aide`
  // (tests/aide-imports.test.js vérifie que l'import et ces deux méthodes
  // existent vraiment — c'est ce que ce banc, qui retire les `import`, ne
  // pouvait pas voir : recette du 20 décembre 2026).
  w.__api = { aide: {
    lire: (params, options) => w.__apiCall(`aide?${params}`, 'GET', null, options),
    envoyer: (corps, options) => w.__apiCall('aide', 'POST', corps, options)
  } }
  w.__logger = { getLogs: () => logs }
  // La feuille ne se charge pas dans jsdom : on la dit chargée.
  const corps = FENETRE
    .replace(/^import .*$/gm, '')
    .replace(/^export (async function|function|const)/gm, '$1')
    .replace("l.onload = resolve", "l.onload = resolve; setTimeout(resolve, 0)")
  const api = w.eval(`(function (api, logger) { ${corps}\n; return { ouvrir, fermer, reprendre, lireEtat, _interne } })(window.__api, window.__logger)`)
  const $ = (s) => w.document.querySelector(s)
  const visibles = (racine) => [...racine.querySelectorAll('*')].filter(e => !e.children.length && e.textContent.trim()).map(e => e.textContent.trim())
  return { w, api, appels, $, visibles }
}

const GET_VIDE = { ecran_courant: 'calendrier', conversation: null, messages: [], ticket: null }
const REPONSE = {
  ok: true, conversation: CONV, ticket: null,
  message: { id: 'ia1', role: 'ia', texte: 'Voici <b>comment</b>', utile: null, etapes: [
    { texte: 'Sélectionnez des nuits', ecran: 'calendrier', lien: '/calendrier' },
    { texte: 'Ouvrez <i>Messages</i>', ecran: 'messages', lien: '/messages' }
  ] }
}

// ─── Le bouton ──────────────────────────────────────────────────────────────

function nav ({ etat = null } = {}) {
  const dom = new JSDOM(PAGE, { url: 'https://hotesmart.vercel.app/calendrier', runScripts: 'outside-only' })
  const w = dom.window
  w.I18n = { apply () {}, t: (k) => k }
  Object.defineProperty(w.navigator, 'serviceWorker', { configurable: true, value: { register: async () => ({}) } })
  if (etat) w.sessionStorage.setItem('hs.aide', JSON.stringify(etat))
  const gestes = []
  w.__chargerAide = () => { gestes.push('charge'); return Promise.resolve({ ouvrir: () => gestes.push('ouvrir'), reprendre: () => gestes.push('reprendre') }) }
  const src = NAV.replace("import('/shared/aide/fenetre.js')", 'window.__chargerAide()')
  assert.notEqual(src, NAV, 'nav.js charge la fenêtre par import dynamique')
  w.eval(src)
  return { w, gestes }
}
const attendre = () => new Promise(r => setTimeout(r, 0))

test('LE TEST QUI COMPTE : le bouton est posé à gauche du menu, et RIEN ne se charge sans clic', async () => {
  const { w, gestes } = nav()
  await attendre()
  const actions = w.document.querySelector('.topbar__actions')
  const b = actions.firstElementChild
  assert.ok(b.matches('button[data-aid-ouvrir].topbar__aide'))
  assert.equal(b.getAttribute('data-i18n-attr'), 'aria-label:aide.bouton')
  assert.equal(b.querySelector('[data-i18n]').getAttribute('data-i18n'), 'aide.bouton')
  assert.deepEqual(gestes, [], 'aucun module chargé au chargement de la page')
  b.click()
  await attendre()
  assert.deepEqual(gestes, ['charge', 'ouvrir'])
  b.click()
  await attendre()
  assert.deepEqual(gestes, ['charge', 'ouvrir', 'ouvrir'], 'le module n’est chargé qu’une fois')
})

test('le bouton n’affiche jamais la clé brute : avant les dictionnaires, il attend l’init ; après, il se traduit', async () => {
  // Recette du 20 décembre 2026 : « aide.bouton » s'affichait au chargement,
  // le bouton étant traduit avant I18n.init().
  for (const [langues, attendu] of [[[], 0], [undefined, 0], [[{ code: 'fr' }], 1]]) {
    const dom = new JSDOM(PAGE, { url: 'https://hotesmart.vercel.app/calendrier', runScripts: 'outside-only' })
    const w = dom.window
    const traduits = []
    w.I18n = { langues, t: (k) => k, apply (racine) { traduits.push(racine); racine.querySelectorAll('[data-i18n]').forEach(e => { e.textContent = 'Aide' }) } }
    w.__chargerAide = () => Promise.resolve({ ouvrir () {}, reprendre () {} })
    w.eval(NAV.replace("import('/shared/aide/fenetre.js')", 'window.__chargerAide()'))
    await attendre()
    const b = w.document.querySelector('[data-aid-ouvrir]')
    assert.equal(traduits.length, attendu, JSON.stringify(langues))
    assert.ok(!/aide\.bouton/.test(b.textContent), 'jamais la clé brute à l’écran')
    if (attendu) assert.equal(traduits[0], b, 'seul le bouton est traduit')
  }
})

test('l’aide ouverte sur la page d’avant se rouvre ; fermée, elle ne charge rien', async () => {
  for (const [etat, attendu] of [[{ mode: 'ouverte' }, ['charge', 'reprendre']], [{ mode: 'guidage' }, ['charge', 'reprendre']], [{ mode: 'fermee' }, []], [null, []]]) {
    const { gestes } = nav({ etat })
    await attendre()
    assert.deepEqual(gestes, attendu, JSON.stringify(etat))
  }
})

// ─── La fenêtre ─────────────────────────────────────────────────────────────

test('ouvrir : l’écran vient du serveur, le fil est échappé, aucun texte en dur', async () => {
  const f = fenetre({
    reponses: { GET: { ...GET_VIDE, conversation: { id: CONV }, messages: [{ id: 'h', role: 'hote', texte: '<img src=x onerror="window.__x=1">' }, REPONSE.message, { id: 'f', role: 'fondateur', texte: 'Corrigé <script>' }] } }
  })
  await f.api.ouvrir()
  const get = f.appels[0]
  assert.equal(get.methode, 'GET')
  assert.equal(get.endpoint, 'aide?chemin=%2Fcalendrier')
  const p = f.$('aside.aide')
  assert.ok(p && p.getAttribute('role') === 'dialog')
  assert.match(f.$('[data-bind="aide-ecran"]').textContent, /aide\.vous_etes_sur.*aide\.ecran\.calendrier/)
  assert.equal(p.querySelectorAll('img, script, b, i').length, 0, 'rien n’entre en HTML')
  assert.equal(f.w.__x, undefined)
  // Le lien vers l'écran courant n'est pas proposé ; vers Messages, si.
  assert.deepEqual([...p.querySelectorAll('.aide__lien')].map(a => a.getAttribute('href')), ['/messages'])
  assert.ok(p.querySelector('[data-aid-guider="ia1"]'))
  assert.ok(p.querySelector('[data-aid-avis="oui"]') && p.querySelector('[data-aid-avis="non"]'), '« Ça vous a aidé ? » sur la dernière réponse')
  // Aucun texte en dur : hors contenu de la conversation, tout vient de `aide.*`.
  const contenu = new Set(['<img src=x onerror="window.__x=1">', 'Voici <b>comment</b>', 'Sélectionnez des nuits', 'Ouvrez <i>Messages</i>', 'Corrigé <script>'])
  const durs = f.visibles(p).filter(t => !contenu.has(t) && !/^⟨aide\./.test(t))
  assert.deepEqual(durs, [])
  for (const k of ['aide.titre', 'aide.pied', 'aide.ecrire_fondateur', 'aide.reponse_fondateur', 'aide.me_guider', 'aide.aide_utile']) assert.ok(k in FR, k)
})

test('envoyer : la question part avec l’écran, l’appareil et la langue ; le stockage ne garde AUCUN contenu', async () => {
  const f = fenetre({ reponses: { GET: GET_VIDE, demander: REPONSE } })
  await f.api.ouvrir()
  f.$('[data-bind="aide-texte"]').value = 'Comment bloquer des dates ?'
  f.$('[data-bind="aide-form"]').dispatchEvent(new f.w.Event('submit', { cancelable: true }))
  await attendre(); await attendre()
  const post = f.appels.find(a => a.methode === 'POST')
  assert.deepEqual(post.corps, { action: 'demander', conversation: null, texte: 'Comment bloquer des dates ?', chemin: '/calendrier', appareil: 'ordinateur', langue: 'fr' })
  assert.equal(f.$('aside.aide').querySelectorAll('.aide__msg--hote').length, 1)
  assert.equal(f.$('aside.aide').querySelectorAll('.aide__msg--ia').length, 1)
  const stocke = f.w.sessionStorage.getItem('hs.aide')
  assert.deepEqual(JSON.parse(stocke), { mode: 'ouverte', guidage: null, conversation: CONV, nouvelle: false })
  assert.ok(!/bloquer|Voici/.test(stocke), 'ni la question ni la réponse dans le navigateur')
})

test('plafond atteint : l’alerte le dit, la conversation est relue', async () => {
  // À la relecture, le serveur rend la question qu'il a gardée : elle reste à l'écran.
  let gets = 0
  const f = fenetre({ reponses: { GET: () => (++gets === 1 ? GET_VIDE : { ...GET_VIDE, conversation: { id: CONV }, messages: [{ id: 'q', role: 'hote', texte: 'Question' }] }), demander: { erreur: 'plafond_jour', status: 429 } } })
  await f.api.ouvrir()
  f.$('[data-bind="aide-texte"]').value = 'Question'
  f.$('[data-bind="aide-form"]').dispatchEvent(new f.w.Event('submit', { cancelable: true }))
  await attendre(); await attendre(); await attendre()
  const al = f.$('[data-bind="aide-alerte"]')
  assert.equal(al.hidden, false)
  assert.equal(al.textContent, '⟨aide.err_plafond_jour⟩')
  assert.equal(f.appels.filter(a => a.methode === 'GET').length, 2, 'relue pour retrouver la question gardée au serveur')
  assert.deepEqual([...f.$('aside.aide').querySelectorAll('.aide__msg--hote')].map(e => e.textContent), ['Question'])
  for (const [code, cle] of [['plafond_mois', 'aide.err_plafond_mois'], ['conversation_pleine', 'aide.err_pleine'], ['ia_indisponible', 'aide.err_ia'], ['inconnu', 'aide.err_reseau']]) {
    assert.equal(f.api._interne.cleErreur({ code }), cle)
    assert.ok(cle in FR)
  }
  assert.equal(f.api._interne.cleErreur({ status: 403, code: 'Lecture seule' }), 'aide.err_lecture_admin')
})

test('« Non » : l’avis part, la transmission est proposée, et le ticket arrive avec les erreurs de la page (pas celles de l’aide)', async () => {
  const logs = [
    { level: 'ERROR', source: 'API', message: 'Erreur serveur', data: { endpoint: 'calendar', status: 500, secret: 'x' } },
    { level: 'ERROR', source: 'API', message: 'plafond', data: { endpoint: 'aide', status: 429 } },
    { level: 'INFO', source: 'API', message: 'ok', data: {} }
  ]
  const f = fenetre({
    logs,
    reponses: {
      GET: { ...GET_VIDE, conversation: { id: CONV }, messages: [{ id: 'h', role: 'hote', texte: 'Q' }, REPONSE.message] },
      avis: { ok: true },
      transmettre: { ok: true, conversation: CONV, ticket: { numero: 142, libelle: 'D-0142', type: 'depannage', urgence: 'urgente', etat: 'a_traiter' } }
    }
  })
  await f.api.ouvrir()
  f.$('[data-aid-avis="non"]').click()
  await attendre()
  assert.deepEqual(f.appels.find(a => a.corps && a.corps.action === 'avis').corps, { action: 'avis', conversation: CONV, message: 'ia1', utile: false })
  const bouton = f.$('[data-aid-transmettre]')
  assert.ok(bouton, 'la transmission est proposée')
  bouton.click()
  await attendre(); await attendre()
  const t = f.appels.find(a => a.corps && a.corps.action === 'transmettre').corps
  assert.equal(t.texte, null)
  assert.deepEqual(t.erreurs, [{ source: 'API', message: 'Erreur serveur', endpoint: 'calendar', status: 500 }])
  const carte = f.$('.aide__ticket')
  assert.match(carte.textContent, /aide\.ticket_transmis \{"libelle":"D-0142"\}/)
  assert.match(carte.textContent, /aide\.type_depannage/)
  assert.match(carte.textContent, /aide\.urgent/)
  assert.match(carte.textContent, /aide\.ticket_prevenu/)
})

test('« Non » : rien quand la réponse a elle-même transmis ; « Ajouter à ma demande » sur une autre réponse ; « Transmettre » sinon', async () => {
  // Recette du 20 décembre 2026 (« Transmettre » au-dessus de la carte
  // « Transmis »), puis choix de Thierry du même jour pour une AUTRE question
  // posée pendant qu'une demande attend : « Ajouter à ma demande ».
  const cas = [
    ['a_traiter', true, null],
    ['a_traiter', false, 'aide.ajouter_demande'],
    ['repondu', false, 'aide.transmettre'],
    [null, false, 'aide.transmettre']
  ]
  for (const [etat, aTransmis, bouton] of cas) {
    const f = fenetre({
      reponses: {
        GET: { ...GET_VIDE, conversation: { id: CONV }, messages: [{ id: 'h', role: 'hote', texte: 'Q' }, { ...REPONSE.message, a_transmis: aTransmis }],
          ticket: etat ? { numero: 1, libelle: 'E-0001', type: 'evolution', urgence: 'normale', etat } : null },
        avis: { ok: true },
        transmettre: { ok: true, conversation: CONV, ticket: { numero: 1, libelle: 'E-0001', type: 'evolution', urgence: 'normale', etat: 'a_traiter' } }
      }
    })
    await f.api.ouvrir()
    f.$('[data-aid-avis="non"]').click()
    await attendre()
    const b = f.$('[data-aid-transmettre]')
    const vu = `${etat} ${aTransmis}`
    assert.ok(f.appels.some(a => a.corps && a.corps.action === 'avis'), 'l’avis part dans tous les cas : ' + vu)
    if (!bouton) { assert.equal(b, null, vu); continue }
    assert.match(b.textContent, new RegExp(bouton.replace('.', '\\.')), vu)
    b.click()
    await attendre(); await attendre()
    assert.ok(f.appels.some(a => a.corps && a.corps.action === 'transmettre'), 'le bouton transmet : ' + vu)
    assert.equal(f.$('[data-aid-transmettre]'), null, 'et ne se propose plus ensuite : ' + vu)
  }
})

test('« Écrire au fondateur » : le texte part en transmission, pas au modèle', async () => {
  const f = fenetre({ reponses: { GET: GET_VIDE, transmettre: { ok: true, conversation: CONV, ticket: { numero: 3, libelle: 'Q-0003', type: 'question', urgence: 'normale', etat: 'a_traiter' } } } })
  await f.api.ouvrir()
  f.$('[data-aid-fondateur]').click()
  assert.equal(f.$('[data-bind="aide-label"]').hidden, false)
  f.$('[data-bind="aide-texte"]').value = 'Mon prix ne part pas'
  f.$('[data-bind="aide-form"]').dispatchEvent(new f.w.Event('submit', { cancelable: true }))
  await attendre(); await attendre()
  const posts = f.appels.filter(a => a.methode === 'POST')
  assert.deepEqual(posts.map(a => a.corps.action), ['transmettre'])
  assert.equal(posts[0].corps.texte, 'Mon prix ne part pas')
  assert.equal(f.$('[data-bind="aide-label"]').hidden, true, 'retour au mode question après l’envoi')
})

test('guidage : une étape à la fois, puis « Terminé » ferme ; « Ouvrir l’aide » rouvre la fenêtre', async () => {
  const f = fenetre({ reponses: { GET: { ...GET_VIDE, conversation: { id: CONV }, messages: [REPONSE.message] } } })
  await f.api.ouvrir()
  f.$('[data-aid-guider="ia1"]').click()
  assert.equal(f.$('aside.aide'), null, 'la fenêtre se réduit en barre')
  let barre = f.$('.aide-barre')
  assert.match(barre.textContent, /aide\.etape \{"n":1,"total":2\}/)
  assert.match(barre.textContent, /Sélectionnez des nuits/)
  assert.equal(barre.querySelector('.aide-barre__aller'), null, 'déjà sur le calendrier : pas de lien')
  assert.deepEqual(JSON.parse(f.w.sessionStorage.getItem('hs.aide')).guidage, { message: 'ia1', index: 0 })
  barre.querySelector('[data-aid-suivante]').click()
  barre = f.$('.aide-barre')
  assert.match(barre.textContent, /aide\.etape \{"n":2,"total":2\}/)
  assert.equal(barre.querySelector('.aide-barre__aller').getAttribute('href'), '/messages')
  assert.match(barre.textContent, /aide\.terminer/)
  barre.querySelector('[data-aid-suivante]').click()
  assert.equal(f.$('.aide-barre'), null)
  assert.equal(JSON.parse(f.w.sessionStorage.getItem('hs.aide')).mode, 'fermee')
  // Rouvrir depuis la barre.
  f.$('[data-bind]') // rien
  await f.api.ouvrir()
  f.$('[data-aid-guider="ia1"]').click()
  f.$('[data-aid-rouvrir]').click()
  await attendre(); await attendre()
  assert.ok(f.$('aside.aide'))
  assert.equal(f.$('.aide-barre'), null)
})

test('le guidage survit au changement de page : la barre se reprend sur la page suivante', async () => {
  const f = fenetre({ chemin: '/messages', etat: { mode: 'guidage', conversation: CONV, guidage: { message: 'ia1', index: 1 } }, reponses: { GET: { ...GET_VIDE, ecran_courant: 'messages', conversation: { id: CONV }, messages: [REPONSE.message] } } })
  await f.api.reprendre()
  const barre = f.$('.aide-barre')
  assert.match(barre.textContent, /aide\.etape \{"n":2,"total":2\}/)
  assert.equal(barre.querySelector('.aide-barre__aller'), null, 'on est déjà sur Messages')
  assert.equal(f.appels[0].endpoint, `aide?chemin=%2Fmessages&conversation=${CONV}`)
})

test('fermer, puis « Nouvelle conversation » ne reprend pas l’ancienne', async () => {
  const f = fenetre({ reponses: { GET: { ...GET_VIDE, conversation: { id: CONV }, messages: [REPONSE.message] } } })
  await f.api.ouvrir()
  f.$('[data-aid-nouvelle]').click()
  assert.equal(f.$('aside.aide').querySelectorAll('.aide__msg').length, 0)
  f.$('[data-aid-fermer]').click()
  assert.equal(f.$('aside.aide'), null)
  assert.equal(JSON.parse(f.w.sessionStorage.getItem('hs.aide')).mode, 'fermee')
  await f.api.ouvrir()
  // La conversation QUITTÉE est nommée : le serveur ne la reprend pas.
  assert.equal(f.appels[f.appels.length - 1].endpoint, `aide?chemin=%2Fcalendrier&apres=${CONV}`)
  assert.ok(!/Voici|Sélectionnez/.test(f.w.sessionStorage.getItem('hs.aide')), 'aucun contenu stocké')
})

test('chaque clé `aide.*` employée existe dans les trois langues', () => {
  const sources = NAV + FENETRE
  const cles = new Set([...sources.matchAll(/['"`](aide\.[a-z_]+)['"`]/g)].map(m => m[1]))
  for (const c of ['aide.ecran.calendrier', 'aide.ecran.inconnu', 'aide.type_question', 'aide.type_evolution']) cles.add(c)
  for (const l of ['fr', 'en', 'es']) {
    const d = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'shared', 'i18n', `${l}.json`), 'utf8'))
    assert.deepEqual([...cles].filter(k => !(k in d)), [], l)
  }
  // Un nom d'écran pour chaque écran que le serveur peut rendre.
  const { ECRANS } = require('../lib/aide/ecrans')
  for (const e of ECRANS) assert.ok(`aide.ecran.${e.id}` in FR, e.id)
})

// ─── Review 1 ───────────────────────────────────────────────────────────────

test('LE TEST QUI COMPTE (reviews 1 et 2, D4) : après « Nouvelle conversation », une question refusée reste à l’écran, et l’ancienne ne revient pas', async () => {
  const ANCIENNE = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc'
  for (const [cas, serveurACree] of [['le serveur a créé la conversation', true], ['le serveur n’a rien créé', false]]) {
    const f = fenetre({
      etat: { mode: 'ouverte', conversation: null, nouvelle: ANCIENNE },
      reponses: {
        // Le serveur, avec `apres`, ne rend QUE ce qui a été créé depuis.
        GET: () => {
          const dernier = f.appels.filter(a => a.methode === 'GET').pop().endpoint
          assert.ok(dernier.includes(`apres=${ANCIENNE}`), `${cas} : la conversation quittée est nommée à chaque relecture`)
          return serveurACree && f.appels.some(a => a.methode === 'POST')
            ? { ...GET_VIDE, conversation: { id: CONV }, messages: [{ id: 'q1', role: 'hote', texte: 'Ma question' }] }
            : GET_VIDE
        },
        demander: { erreur: serveurACree ? 'ia_indisponible' : 'Erreur serveur', status: serveurACree ? 502 : 503 }
      }
    })
    await f.api.ouvrir()
    f.$('[data-bind="aide-texte"]').value = 'Ma question'
    f.$('[data-bind="aide-form"]').dispatchEvent(new f.w.Event('submit', { cancelable: true }))
    for (let i = 0; i < 5; i++) await attendre()
    const etat = JSON.parse(f.w.sessionStorage.getItem('hs.aide'))
    if (serveurACree) {
      assert.equal(f.$('aside.aide').querySelectorAll('.aide__msg--hote').length, 1, `${cas} : la question est là`)
      assert.equal(etat.conversation, CONV)
    } else {
      assert.equal(etat.conversation, null, `${cas} : on ne retombe pas sur l’ancienne conversation`)
      assert.equal(etat.nouvelle, ANCIENNE)
    }
  }
})

test('un ticket refusé (trop de demandes) se dit, même quand l’IA a répondu', async () => {
  const f = fenetre({ reponses: { GET: GET_VIDE, demander: { ...REPONSE, ticket_refuse: 'trop_de_demandes' } } })
  await f.api.ouvrir()
  f.$('[data-bind="aide-texte"]').value = 'Je voudrais un export'
  f.$('[data-bind="aide-form"]').dispatchEvent(new f.w.Event('submit', { cancelable: true }))
  await attendre(); await attendre()
  assert.equal(f.$('[data-bind="aide-alerte"]').textContent, '⟨aide.err_trop_demandes⟩')
  assert.equal(f.$('aside.aide').querySelectorAll('.aide__msg--ia').length, 1, 'la réponse reste affichée')
})

test('deux 403 qui ne se disent pas pareil ; trop de demandes ; une réponse sans texte montre ses étapes une fois', async () => {
  const f = fenetre({ reponses: { GET: { ...GET_VIDE, conversation: { id: CONV }, messages: [{ ...REPONSE.message, texte: '' }] } } })
  assert.equal(f.api._interne.cleErreur({ status: 403, code: 'Lecture seule' }), 'aide.err_lecture_admin')
  assert.equal(f.api._interne.cleErreur({ status: 403, code: 'Droits insuffisants sur ce compte' }), 'aide.err_droits')
  assert.equal(f.api._interne.cleErreur({ status: 429, code: 'trop_de_demandes' }), 'aide.err_trop_demandes')
  for (const k of ['aide.err_droits', 'aide.err_trop_demandes']) assert.ok(k in FR, k)
  await f.api.ouvrir()
  const ia = f.$('.aide__msg--ia')
  assert.equal(ia.querySelectorAll(':scope > div:not(.aide__avis)').length, 0, 'pas de bloc de texte vide')
  assert.equal(ia.querySelectorAll('.aide__etapes li').length, 2)
})

test('l’écoute du changement de langue ne se cumule pas quand le panneau se reconstruit', async () => {
  const f = fenetre({ reponses: { GET: GET_VIDE } })
  let ecoutes = 0
  const origine = f.w.document.addEventListener.bind(f.w.document)
  f.w.document.addEventListener = (type, ...r) => { if (type === 'i18n:changed') ecoutes++; return origine(type, ...r) }
  await f.api.ouvrir()
  f.api.fermer()
  await f.api.ouvrir()
  f.api.fermer()
  await f.api.ouvrir()
  assert.equal(ecoutes, 1)
})
