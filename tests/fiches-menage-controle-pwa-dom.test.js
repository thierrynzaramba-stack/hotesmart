// tests/fiches-menage-controle-pwa-dom.test.js
// L'étape « Contrôle de fin de ménage » dans l'app de la prestataire (spec
// fiches-menage §4.3, décisions D4 et D14 à D17), EXÉCUTÉE.
//
// Le bloc « LE CONTRÔLE DE FIN DE MÉNAGE » de apps/menages/public.html est
// extrait tel quel et monté dans jsdom, avec ses voisins réduits au strict
// nécessaire (`fetch`, `navigator.onLine`, `caches`, la file hors ligne, le
// miroir des ménages faits). Chaque test dit ce que la prestataire voit, ce qui
// part au serveur, et ce qui reste sur son téléphone.

const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { JSDOM } = require('jsdom')

const SRC = fs.readFileSync(path.join(__dirname, '..', 'apps', 'menages', 'public.html'), 'utf8')
const debut = SRC.indexOf('  // ─── LE CONTRÔLE DE FIN DE MÉNAGE (spec docs/specs/spec-fiches-menage.md §4.3)')
const fin = SRC.indexOf('  // ─── markUndone : tente serveur, sinon enqueue')
assert.ok(debut > 0 && fin > debut, 'le bloc du contrôle est introuvable')
const BLOC = SRC.slice(debut, fin)

const souffler = async (n = 30) => { for (let i = 0; i < n; i++) await new Promise(r => setImmediate(r)) }
const JETON = 'jeton-de-regina-0123456789ab'
const MENAGE = { bookId: 'b1', propId: 'B1', dateStr: '2026-12-26' }
const CLE = 'B1|b1|2026-12-26'
const L_PHOTO = '11111111-1111-4111-8111-111111111111'
const L_CASE1 = '22222222-2222-4222-8222-222222222222'
const L_CASE2 = '33333333-3333-4333-8333-333333333333'
const CTL = { attente: ['deroule'], blocs: [{ rubrique: 'deroule', lignes: [
  { id: L_PHOTO, source: 'etape', libelle: 'Faire le lit', forme: 'photo', modele: { id: 'm', url: 'https://s/modele.jpg' }, deja: null },
  { id: L_CASE1, source: 'etape', libelle: 'Vider les poubelles <img src=x onerror=alert(1)>', forme: 'case', modele: null, deja: null },
  { id: L_CASE2, source: 'point', libelle: 'Chauffage sur 17 °C', forme: 'case', modele: null, deja: null }] }] }
const CACHE = 'menages-controles-photos-v1'

function fauxCaches () {
  const magasins = new Map()
  return {
    async open (nom) {
      if (!magasins.has(nom)) magasins.set(nom, new Map())
      const m = magasins.get(nom)
      const ch = (c) => typeof c === 'string' ? c : new URL(c.url).pathname
      return {
        match: async (c) => m.get(ch(c)),
        put: async (c, rep) => { m.set(ch(c), rep) },
        keys: async () => [...m.keys()].map(c => ({ url: 'https://hotesmart.vercel.app' + c })),
        delete: async (c) => m.delete(ch(c))
      }
    },
    async delete (nom) { return magasins.delete(nom) },
    cles: (nom) => [...((magasins.get(nom) || new Map()).keys())]
  }
}

// `repondre(corps)` rend { status, json } ; `'reseau'` lève comme une coupure.
function monter ({ enLigne = true, apercu = false, repondre = () => ({ status: 200, json: { success: true } }), planning = null, garde = null, jeton = JETON } = {}) {
  const dom = new JSDOM(`<!doctype html><body>
    <section id="dispo-vue"></section><section id="avis-vue"></section><section id="fiche-vue"></section>
    <section id="calendrier"></section>
    <section id="controle-vue" style="display:none"><button id="ctl-retour"></button><p id="ctl-sous"></p>
      <div id="ctl-contenu"></div><input type="file" id="ctl-fichier" hidden></section></body>`,
  { runScripts: 'outside-only', url: 'https://hotesmart.vercel.app/apps/menages/public.html' })
  const w = dom.window
  const posts = []
  const caches = fauxCaches()
  let ligne = enLigne
  Object.defineProperty(w.navigator, 'onLine', { configurable: true, get: () => ligne })
  w.caches = caches
  // Ce qu'une ouverture précédente a laissé sur le téléphone.
  if (garde) w.localStorage.setItem('menages-controles-v1', JSON.stringify(garde))
  // jsdom n'a pas de `Response` : le cache n'en lit que le corps.
  w.Response = class { constructor (corps) { this.corps = corps } async blob () { return this.corps } }
  w.CSS = { escape: (s) => String(s) }
  w.scrollTo = () => {}
  let n = 0
  w.URL.createObjectURL = () => `blob:photo-${++n}`
  w.URL.revokeObjectURL = () => {}
  // Le téléphone réduit la photo par un canevas : jsdom n'en a pas, on le simule.
  w.Image = class { set src (v) { this.naturalWidth = 4000; this.naturalHeight = 3000; setImmediate(() => this.onload && this.onload()) } }
  w.HTMLCanvasElement.prototype.getContext = () => ({ drawImage () {} })
  w.HTMLCanvasElement.prototype.toBlob = function (cb) { cb(new w.Blob(['jpeg-reduit'], { type: 'image/jpeg' })) }
  const repondreA = async (url, opts) => {
    const corps = opts && opts.body ? JSON.parse(opts.body) : null
    posts.push({ url: String(url), corps })
    const r = repondre(corps)
    if (r === 'reseau') throw new TypeError('Failed to fetch')
    return { ok: r.status >= 200 && r.status < 300, status: r.status, json: async () => JSON.parse(JSON.stringify(r.json)) }
  }
  w.fetch = repondreA
  w.__monde = { file: [], faits: new Set(), fermetures: 0, avis: [], bandeau: 0 }
  w.eval(`(() => {
    const APERCU = ${apercu}
    let currentToken = ${JSON.stringify(jeton)}
    let properties = [{ id: 'B1', name: 'La bulle' }]
    const porteurFiches = () => String(currentToken || '').slice(-12)
    const TITRES_FICHE = { acces: 'Accès', deroule: 'Déroulé du ménage', equipements: 'Équipements', mise_en_place: 'Mise en place' }
    let pendingQueue = __monde.file
    const serverDoneSet = __monde.faits
    function echapper (t) { return String(t == null ? '' : t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;') }
    function fetchWithRetry (url, opts) { return fetch(url, opts) }
    function closeModal () {}
    // La fiche du logement en fenêtre (lot 3c) : l'étape du contrôle la ferme.
    let vueFiche = false
    function fermerFiche () { document.getElementById('fiche-vue').style.display = 'none' }
    function montrerCalendrier () { __monde.fermetures++; document.getElementById('controle-vue').style.display = 'none' }
    function enqueuePending (a) { pendingQueue.push(a) }
    function savePendingQueue () {}
    function saveServerDoneSet () {}
    function rebuildDoneSet () {}
    function renderSyncBanner () { __monde.bandeau++ }
    function proposerQuestionsAvis (a) { __monde.avis.push(a) }
    ${BLOC}
    // ⚠ L'ORDRE DU DÉMARRAGE DE LA PAGE (review 2, M13) : \`loadLocalState\`
    // relit ce qui est gardé, PUIS \`loadData\` applique le planning du serveur
    // (option \`planning\`, plus bas), puis l'écran se branche.
    relireControlesGardes()
    brancherControle()
    globalThis.__c = { appliquerControlesDuServeur, controleAttendu, ouvrirEtapeControle, envoyerPhotosEnFile,
      oublierPhotosControle, oublierControles, estRefusDeControle, noterControleARefaire, controlesARefaire: () => controlesARefaire,
      session: () => ctlSession }
  })()`)
  if (planning) w.__c.appliquerControlesDuServeur(planning)
  return { w, d: w.document, posts, caches, c: w.__c, monde: w.__monde, couper: () => { ligne = false }, retablir: () => { ligne = true },
           garde: () => JSON.parse(w.localStorage.getItem('menages-controles-v1') || 'null') }
}
const cliquer = async (el) => { el.dispatchEvent(new el.ownerDocument.defaultView.Event('click', { bubbles: true })); await souffler() }
async function photographier (ctx, ligneId) {
  await cliquer(ctx.d.querySelector(`[data-ctl-photo="${ligneId}"]`))
  const champ = ctx.d.getElementById('ctl-fichier')
  Object.defineProperty(champ, 'files', { configurable: true, value: [new ctx.w.File(['brut'], 'IMG.jpg', { type: 'image/jpeg' })] })
  champ.dispatchEvent(new ctx.w.Event('change'))
  await souffler(60)
}
const valider = (ctx) => ctx.d.getElementById('ctl-valider')
const actions = (ctx) => ctx.posts.map(p => p.corps && p.corps.action)

test('L’ÉTAPE S’OUVRE À LA PLACE DU PLANNING : les lignes dans l’ordre, le modèle de la photo, « Valider » éteint tant qu’il manque une ligne — et le texte de l’hôte reste du texte', async () => {
  const ctx = monter()
  ctx.c.ouvrirEtapeControle(MENAGE, CTL)
  await souffler()
  assert.equal(ctx.d.getElementById('controle-vue').style.display, '')
  assert.equal(ctx.d.getElementById('dispo-vue').style.display, 'none')
  assert.match(ctx.d.getElementById('ctl-sous').textContent, /La bulle/)
  const lignes = [...ctx.d.querySelectorAll('.ctl-ligne')]
  assert.equal(lignes.length, 3)
  assert.ok(lignes[0].querySelector('img[src="https://s/modele.jpg"]'), 'le modèle montre le cadrage attendu')
  assert.equal(ctx.d.querySelector('img[src="x"]'), null, 'ni balise ni script venus de l’étape')
  assert.match(lignes[1].textContent, /<img src=x/)
  assert.equal(valider(ctx).disabled, true)
  assert.match(ctx.d.getElementById('ctl-contenu').textContent, /Encore 3 lignes à remplir/)
})

test('FAIT / PAS FAIT : « Pas fait » est permis (D17) et ouvre un « Pourquoi ? » facultatif ; la PHOTO est obligatoire (D4) : envoyée aussitôt prise, en JPEG réduit', async () => {
  const ctx = monter()
  ctx.c.ouvrirEtapeControle(MENAGE, CTL)
  await cliquer(ctx.d.querySelector(`[data-ctl-rep="fait"][data-ctl-id="${L_CASE1}"]`))
  await cliquer(ctx.d.querySelector(`[data-ctl-rep="pas_fait"][data-ctl-id="${L_CASE2}"]`))
  assert.equal(ctx.d.querySelector(`[data-ctl-rep="fait"][data-ctl-id="${L_CASE1}"]`).getAttribute('aria-pressed'), 'true')
  const pq = ctx.d.querySelector(`[data-ctl-pourquoi="${L_CASE2}"]`)
  assert.ok(pq, 'le « Pourquoi ? » d’un « Pas fait »')
  pq.value = 'Radiateur bloqué'
  pq.dispatchEvent(new ctx.w.Event('input', { bubbles: true }))
  assert.equal(valider(ctx).disabled, true, 'la photo manque encore')
  await photographier(ctx, L_PHOTO)
  const envoi = ctx.posts.find(p => p.corps.action === 'controlePhoto')
  assert.deepEqual({ ...envoi.corps, data: envoi.corps.data.slice(0, 23) }, { action: 'controlePhoto', booking_id: 'b1', property_id: 'B1', departure_date: '2026-12-26', ligne_id: L_PHOTO, data: 'data:image/jpeg;base64,' })
  assert.ok(envoi.url.includes(`token=${JETON}`))
  assert.equal(valider(ctx).disabled, false)
  assert.equal(ctx.d.querySelector(`[data-ctl-pourquoi="${L_CASE2}"]`).value, 'Radiateur bloqué', 'repeindre ne perd pas ce qui est tapé')
})

test('VALIDER : les cases partent avec leur réponse, le ménage est fait dans le miroir, les photos quittent le téléphone, et le « Pas fait » est annoncé', async () => {
  const ctx = monter({ repondre: (c) => c.action === 'controleValider' ? { status: 200, json: { success: true, pas_fait: 1 } } : { status: 200, json: { success: true } } })
  ctx.c.ouvrirEtapeControle(MENAGE, CTL)
  await cliquer(ctx.d.querySelector(`[data-ctl-rep="fait"][data-ctl-id="${L_CASE1}"]`))
  await cliquer(ctx.d.querySelector(`[data-ctl-rep="pas_fait"][data-ctl-id="${L_CASE2}"]`))
  await photographier(ctx, L_PHOTO)
  assert.deepEqual(ctx.caches.cles(CACHE).length, 1, 'gardée sur le téléphone jusqu’à la validation')
  await cliquer(valider(ctx))
  await souffler(60)
  const v = ctx.posts.find(p => p.corps.action === 'controleValider').corps
  assert.deepEqual(v, { action: 'controleValider', booking_id: 'b1', property_id: 'B1', departure_date: '2026-12-26', cle: CLE, photos: [],
    reponses: [{ ligne_id: L_CASE1, reponse: 'fait', pourquoi: '' }, { ligne_id: L_CASE2, reponse: 'pas_fait', pourquoi: '' }] })
  assert.ok(ctx.monde.faits.has('b1|2026-12-26'))
  assert.match(ctx.d.getElementById('ctl-contenu').textContent, /1 ligne « Pas fait » est signalée à votre hôte/)
  assert.deepEqual(ctx.caches.cles(CACHE), [])
  await new Promise(r => setTimeout(r, 1100)); await souffler()
  assert.equal(ctx.monde.fermetures, 1, 'l’étape se ferme, le planning revient')
  assert.equal(ctx.monde.avis.length, 1, 'les questions sur le voyageur suivent, comme après « Marquer fait »')
})

test('SANS RÉSEAU : la photo attend dans SON cache, la validation dans la file avec ses photos à envoyer — rien n’est perdu, et l’écran le dit', async () => {
  const ctx = monter({ enLigne: false })
  ctx.c.ouvrirEtapeControle(MENAGE, CTL)
  await cliquer(ctx.d.querySelector(`[data-ctl-rep="fait"][data-ctl-id="${L_CASE1}"]`))
  await cliquer(ctx.d.querySelector(`[data-ctl-rep="fait"][data-ctl-id="${L_CASE2}"]`))
  await photographier(ctx, L_PHOTO)
  assert.equal(ctx.posts.length, 0)
  assert.deepEqual(ctx.caches.cles(CACHE), [`/__controle-photo/${encodeURIComponent(CLE)}/${L_PHOTO}`])
  assert.match(ctx.d.getElementById('ctl-contenu').textContent, /pas encore envoyée/)
  await cliquer(valider(ctx))
  assert.equal(ctx.posts.length, 0)
  assert.deepEqual(JSON.parse(JSON.stringify(ctx.monde.file)), [{ action: 'controleValider', booking_id: 'b1', property_id: 'B1', departure_date: '2026-12-26', cle: CLE, photos: [L_PHOTO],
    reponses: [{ ligne_id: L_CASE1, reponse: 'fait', pourquoi: '' }, { ligne_id: L_CASE2, reponse: 'fait', pourquoi: '' }] }])
  assert.match(ctx.d.getElementById('ctl-contenu').textContent, /Hors ligne : contrôle enregistré/)
})

test('LA FILE ENVOIE LES PHOTOS D’ABORD : envoyée = retirée de l’action ; un serveur en panne = « panne », la photo reste à envoyer ET sur le téléphone', async () => {
  let enPanne = true
  const ctx = monter({ repondre: () => enPanne ? { status: 503, json: {} } : { status: 200, json: { success: true } } })
  const cache = await ctx.caches.open(CACHE)
  await cache.put(`/__controle-photo/${encodeURIComponent(CLE)}/${L_PHOTO}`, new ctx.w.Response(new ctx.w.Blob(['jpeg'])))
  const action = { action: 'controleValider', booking_id: 'b1', property_id: 'B1', departure_date: '2026-12-26', cle: CLE, photos: [L_PHOTO], reponses: [] }
  ctx.monde.file.push(action)
  assert.equal(await ctx.c.envoyerPhotosEnFile(action), 'panne')
  assert.deepEqual(JSON.parse(JSON.stringify(action.photos)), [L_PHOTO])
  assert.equal(ctx.caches.cles(CACHE).length, 1)
  enPanne = false
  assert.equal(await ctx.c.envoyerPhotosEnFile(action), 'ok')
  assert.deepEqual(JSON.parse(JSON.stringify(action.photos)), [])
  assert.equal(ctx.posts.filter(p => p.corps.action === 'controlePhoto' && p.corps.ligne_id === L_PHOTO).length, 2)
})

test('UNE LIGNE AJOUTÉE PAR L’HÔTE PENDANT LE MÉNAGE (409) : le contrôle est RELU, les réponses déjà données restent, et l’étape ne se ferme pas', async () => {
  const relu = JSON.parse(JSON.stringify(CTL))
  const L_NEUVE = '44444444-4444-4444-8444-444444444444'
  relu.blocs[0].lignes.push({ id: L_NEUVE, source: 'point', libelle: 'Nouvelle ligne', forme: 'case', modele: null, deja: null })
  relu.blocs[0].lignes[0].deja = { id: 'p', url: 'https://s/deja.jpg' }
  const ctx = monter({ repondre: (c) => c.action === 'controleValider'
    ? { status: 409, json: { error: 'Contrôle incomplet', code: 'reponses_incompletes', manquantes: [L_NEUVE] } }
    : c.action === 'controleOuvrir' ? { status: 200, json: { success: true, controle: relu } } : { status: 200, json: { success: true } } })
  ctx.c.ouvrirEtapeControle(MENAGE, CTL)
  await cliquer(ctx.d.querySelector(`[data-ctl-rep="fait"][data-ctl-id="${L_CASE1}"]`))
  await cliquer(ctx.d.querySelector(`[data-ctl-rep="fait"][data-ctl-id="${L_CASE2}"]`))
  await photographier(ctx, L_PHOTO)
  await cliquer(valider(ctx))
  await souffler(60)
  assert.ok(ctx.d.querySelector(`[data-ctl-rep="fait"][data-ctl-id="${L_NEUVE}"]`), 'la nouvelle ligne est demandée')
  assert.equal(ctx.d.querySelector(`[data-ctl-rep="fait"][data-ctl-id="${L_CASE1}"]`).getAttribute('aria-pressed'), 'true', 'la réponse donnée reste')
  assert.match(ctx.d.getElementById('ctl-contenu').textContent, /Contrôle incomplet/)
  assert.equal(ctx.monde.fermetures, 0)
  assert.ok(!ctx.monde.faits.has('b1|2026-12-26'))
})

test('QUEL CONTRÔLE ATTEND CE MÉNAGE : en ligne, le serveur ; hors ligne ou en panne, ce que le planning a servi ; un refus du serveur (lien, ménage pas à elle) remonte', async () => {
  const planning = { [CLE]: CTL }
  let ctx = monter({ repondre: () => ({ status: 200, json: { success: true, controle: { attente: [], blocs: [] } } }), planning })
  assert.equal(await ctx.c.controleAttendu(MENAGE), null, 'le serveur fait foi : rien de demandé')
  ctx = monter({ enLigne: false, planning })
  assert.equal((await ctx.c.controleAttendu(MENAGE)).blocs.length, 1)
  assert.equal(ctx.posts.length, 0)
  ctx = monter({ repondre: () => ({ status: 503, json: {} }), planning })
  assert.equal((await ctx.c.controleAttendu(MENAGE)).blocs.length, 1)
  ctx = monter({ repondre: () => 'reseau', planning })
  assert.equal((await ctx.c.controleAttendu(MENAGE)).blocs.length, 1)
  ctx = monter({ repondre: () => ({ status: 403, json: { error: 'Ce ménage ne vous est pas attribué' } }), planning })
  await assert.rejects(ctx.c.controleAttendu(MENAGE), /pas attribué/)
  ctx = monter({ enLigne: false })
  assert.equal(await ctx.c.controleAttendu(MENAGE), null, 'hors ligne et rien de connu : le « Fait » part, le serveur tranchera')
})

test('L’APERÇU DE L’HÔTE N’OUVRE ET N’ÉCRIT RIEN : ouvrir le contrôle fait le tirage, une écriture', async () => {
  const ctx = monter({ apercu: true, planning: { [CLE]: CTL } })
  assert.equal(await ctx.c.controleAttendu(MENAGE), null)
  ctx.c.ouvrirEtapeControle(MENAGE, CTL)
  await cliquer(ctx.d.querySelector(`[data-ctl-rep="fait"][data-ctl-id="${L_CASE1}"]`))
  await cliquer(ctx.d.querySelector(`[data-ctl-rep="fait"][data-ctl-id="${L_CASE2}"]`))
  await photographier(ctx, L_PHOTO)
  assert.equal(ctx.posts.length, 0)
  assert.deepEqual(ctx.caches.cles(CACHE), [])
})

test('UN « FAIT » HORS LIGNE REFUSÉ POUR UN CONTRÔLE est reconnu (et seulement lui) : le bandeau dira quoi faire au lieu de laisser le ménage redevenir « à faire » en silence', async () => {
  const ctx = monter()
  const md = { action: 'markDone', booking_id: 'b1', departure_date: '2026-12-26' }
  assert.equal(ctx.c.estRefusDeControle(md, { controle: true, code: 'controle' }), true)
  assert.equal(ctx.c.estRefusDeControle(md, { error: 'Ce ménage ne vous est pas attribué' }), false)
  const cv = { action: 'controleValider', booking_id: 'b1', departure_date: '2026-12-26' }
  assert.equal(ctx.c.estRefusDeControle(cv, { code: 'reponses_incompletes' }), true)
  assert.equal(ctx.c.estRefusDeControle(cv, { code: 'photo_manquante' }), true)
  assert.equal(ctx.c.estRefusDeControle(cv, { code: 'deja_valide' }), false)
  ctx.c.noterControleARefaire(md)
  ctx.c.noterControleARefaire(cv)
  assert.equal(ctx.c.controlesARefaire().length, 1, 'un ménage noté une fois')
  // Le câblage, lu dans la page entière : la file note le refus, le bandeau le dit.
  const flush = SRC.slice(SRC.indexOf('async function flushPendingQueue'), SRC.indexOf('function removeFromPending'))
  assert.match(flush, /if \(estRefusDeControle\(action, payload\)\) noterControleARefaire\(action\)/)
  const bandeau = SRC.slice(SRC.indexOf('function renderSyncBanner'), SRC.indexOf('function quandCourt'))
  assert.match(bandeau, /controlesARefaire = controlesARefaire\.filter\(c => !serverDoneSet\.has/)
  assert.ok(bandeau.indexOf('controlesARefaire.length') < bandeau.indexOf('relectureEchouee'), 'il passe avant « Pas à jour »')
})

test('LE « FAIT » DE LA PAGE PASSE PAR LE CONTRÔLE : demandé → l’étape s’ouvre ; un 409 « contrôle » du serveur l’ouvre aussi, au lieu d’une erreur', () => {
  const faire = SRC.slice(SRC.indexOf('async function doMarkDone'), SRC.indexOf('// ─── Après « Ménage fait »'))
  assert.ok(faire.indexOf('controleAttendu(menage)') < faire.indexOf("action: 'markDone'"), 'le contrôle avant le « Fait »')
  assert.match(faire, /if \(ctl\) \{ btn\.disabled = false; ouvrirEtapeControle\(menage, ctl\); return \}/)
  assert.match(faire, /res\.status === 409 && corpsErr && corpsErr\.controle/)
})

// ─── Correctifs de la review 1 (docs/recette/reviews-menages-fiches-lot2.md) ──
const PORTEUR = JETON.slice(-12)

test('C1 · LE CONTRÔLE ANNONCÉ PAR LE PLANNING RESTE SUR LE TÉLÉPHONE : l’app rouverte SANS RÉSEAU dans le logement l’ouvre encore au « Fait »', async () => {
  const avant = monter({ planning: { [CLE]: CTL } })
  const garde = avant.garde()
  assert.equal(garde.porteur, PORTEUR)
  assert.deepEqual(Object.keys(garde.controles), [CLE])
  // Le téléphone a fermé l'app ; elle la rouvre dans le logement, sans réseau.
  const apres = monter({ enLigne: false, garde })
  const c = await apres.c.controleAttendu(MENAGE)
  assert.equal(c.blocs[0].lignes.length, 3)
  assert.equal(apres.posts.length, 0)
})

test('C1 · CE QU’UN AUTRE LIEN A LAISSÉ SUR CE TÉLÉPHONE est ignoré ; un planning en panne (`null`) n’efface pas ce qui est gardé', async () => {
  const autre = monter({ enLigne: false, garde: { porteur: 'autre-porteur', controles: { [CLE]: CTL }, aRefaire: [{ booking_id: 'b1', departure_date: '2026-12-26' }] } })
  assert.equal(await autre.c.controleAttendu(MENAGE), null)
  assert.deepEqual(JSON.parse(JSON.stringify(autre.c.controlesARefaire())), [])
  assert.equal(autre.garde(), null, 'effacé, pas seulement ignoré (review 2, M12)')
  const meme = monter({ planning: { [CLE]: CTL } })
  meme.c.appliquerControlesDuServeur(null)
  assert.deepEqual(Object.keys(meme.garde().controles), [CLE])
})

test('C1 et C5 · UN « FAIT » REFUSÉ POUR UN CONTRÔLE RESTE NOTÉ SUR LE TÉLÉPHONE : le bandeau survit à une réouverture AVEC RÉSEAU, qui réécrit le planning', async () => {
  const avant = monter()
  avant.c.noterControleARefaire({ action: 'markDone', booking_id: 'b1', departure_date: '2026-12-26' })
  // Réouverture avec réseau : le planning frais est appliqué APRÈS la relecture.
  const apres = monter({ garde: avant.garde(), planning: {} })
  const attendu = [{ booking_id: 'b1', departure_date: '2026-12-26' }]
  assert.deepEqual(JSON.parse(JSON.stringify(apres.c.controlesARefaire())), attendu)
  assert.deepEqual(apres.garde().aRefaire, attendu, 'et toujours sur le téléphone')
})

test('C5 · DANS LA PAGE, la relecture de ce qui est gardé précède la lecture du serveur', () => {
  const init = SRC.slice(SRC.indexOf('async function init()'), SRC.indexOf('brancherControle()'))
  assert.ok(init.indexOf('loadLocalState()') > 0 && init.indexOf('loadLocalState()') < init.indexOf('await loadData('))
  const local = SRC.slice(SRC.indexOf('function loadLocalState()'), SRC.indexOf('function saveServerDoneSet()'))
  assert.match(local, /relireControlesGardes\(\)/)
  const brancher = SRC.slice(SRC.indexOf('function brancherControle ()'), SRC.indexOf('function brancherControle ()') + 400)
  assert.doesNotMatch(brancher, /lireControlesGardes/, 'plus de relecture après la lecture du serveur')
})

test('M3 · LE PLANNING N’ANNONCE AUCUN CONTRÔLE : le « Fait » part sans appel de plus (s’il s’est trompé, le serveur répond 409 et l’étape s’ouvre)', async () => {
  const ctx = monter({ planning: {} })
  assert.equal(await ctx.c.controleAttendu(MENAGE), null)
  assert.equal(ctx.posts.length, 0)
  // Planning inconnu (jamais lu) : on demande au serveur.
  const inconnu = monter({ repondre: () => ({ status: 200, json: { success: true, controle: CTL } }) })
  assert.equal((await inconnu.c.controleAttendu(MENAGE)).blocs.length, 1)
  assert.deepEqual(actions(inconnu), ['controleOuvrir'])
})

test('M10 · L’APERÇU NE GARDE RIEN ; un lien invalide efface les contrôles gardés ET les photos en attente', async () => {
  const ap = monter({ apercu: true, planning: { [CLE]: CTL } })
  assert.equal(ap.garde(), null)
  const ctx = monter({ planning: { [CLE]: CTL } })
  ctx.c.noterControleARefaire({ action: 'markDone', booking_id: 'b1', departure_date: '2026-12-26' })
  const cache = await ctx.caches.open(CACHE)
  await cache.put('/__controle-photo/x/y', new ctx.w.Response(new ctx.w.Blob(['jpeg'])))
  await ctx.c.oublierControles()
  assert.equal(ctx.garde(), null)
  assert.deepEqual(ctx.caches.cles(CACHE), [])
  ctx.couper()
  assert.equal(await ctx.c.controleAttendu(MENAGE), null, 'plus rien d’annoncé')
  assert.deepEqual(JSON.parse(JSON.stringify(ctx.c.controlesARefaire())), [])
})

// ─── Lot 3a : un bloc AJOUTÉ par l'hôte porte son titre jusqu'à l'étape ─────
test('BLOC AJOUTÉ : l’étape du contrôle l’affiche sous SON titre (servi par le serveur), en texte ; un bloc fixe garde le sien', async () => {
  const ctx = monter()
  const BV = 'bloc-b1b1b1b1-b1b1-4b1b-8b1b-b1b1b1b1b1b1'
  ctx.c.ouvrirEtapeControle(MENAGE, { attente: ['deroule', BV], blocs: [
    { rubrique: 'deroule', titre: null, lignes: [{ id: L_CASE1, source: 'etape', libelle: 'Lit', forme: 'case', modele: null, deja: null }] },
    { rubrique: BV, titre: 'Vitres <i>salon</i>', lignes: [{ id: L_CASE2, source: 'point', libelle: 'Pas de traces', forme: 'case', modele: null, deja: null }] }] })
  await souffler()
  const titres = [...ctx.d.querySelectorAll('.ctl-bloc h3')]
  assert.deepEqual(titres.map(h => h.textContent), ['Déroulé du ménage', 'Vitres <i>salon</i>'])
  assert.equal(titres[1].querySelector('i'), null, 'le titre de l’hôte est du TEXTE')
})


// ─── Lot 3b : l'étape « Blocs périodiques » (spec §5.2, D11) ─────────────────
const PERIO = [{ rubrique: 'bloc-b1b1b1b1-b1b1-4b1b-8b1b-b1b1b1b1b1b1', titre: 'Vitres <b>sud</b>' }, { rubrique: 'deroule', titre: 'Déroulé du ménage' }]
const cocher = async (el) => { el.checked = !el.checked; await cliquer(el) }

test('BLOCS PÉRIODIQUES SEULS : l’étape s’ouvre sans contrôle, une case par bloc (décochée), « Valider » ALLUMÉ — non coché ne bloque pas (D11)', async () => {
  const ctx = monter({ repondre: () => ({ status: 200, json: { success: true } }) })
  ctx.c.ouvrirEtapeControle({ ...MENAGE, periodiques: PERIO }, { attente: [], blocs: [] })
  const cases = [...ctx.d.querySelectorAll('[data-ctl-perio]')]
  assert.deepEqual(cases.map(c => [c.dataset.ctlPerio, c.checked]), [[PERIO[0].rubrique, false], ['deroule', false]])
  assert.match(ctx.d.getElementById('ctl-contenu').textContent, /Vitres <b>sud<\/b>/, 'le titre reste du texte')
  assert.equal(ctx.d.querySelector('#ctl-contenu .ctl-perio b'), null)
  assert.equal(valider(ctx).disabled, false)
  await cocher(cases[0])
  await cliquer(valider(ctx))
  await souffler(60)
  const envoi = ctx.posts.find(p => p.corps && p.corps.action === 'markDone')
  assert.deepEqual(envoi.corps.periodiques, [{ rubrique: PERIO[0].rubrique, fait: true }, { rubrique: 'deroule', fait: false }])
  assert.ok(!actions(ctx).includes('controleValider'))
  assert.ok(ctx.monde.faits.has('b1|2026-12-26'))
})

test('AVEC UN CONTRÔLE : les blocs périodiques viennent APRÈS lui, et partent avec SA validation', async () => {
  const ctx = monter({ repondre: (c) => c && c.action === 'controlePhoto' ? { status: 200, json: { success: true, photo: { id: 'p', url: 'https://s/p.jpg' } } } : { status: 200, json: { success: true } } })
  ctx.c.ouvrirEtapeControle({ ...MENAGE, periodiques: PERIO }, CTL)
  const sections = [...ctx.d.querySelectorAll('#ctl-contenu .ctl-bloc')]
  assert.ok(sections[sections.length - 1].classList.contains('ctl-perio'), 'le dernier bloc de l’étape')
  await photographier(ctx, L_PHOTO)
  for (const id of [L_CASE1, L_CASE2]) await cliquer(ctx.d.querySelector(`[data-ctl-rep="fait"][data-ctl-id="${id}"]`))
  await cocher(ctx.d.querySelector('[data-ctl-perio="deroule"]'))
  await cliquer(valider(ctx))
  await souffler(60)
  const envoi = ctx.posts.find(p => p.corps && p.corps.action === 'controleValider')
  assert.deepEqual(envoi.corps.periodiques, [{ rubrique: PERIO[0].rubrique, fait: false }, { rubrique: 'deroule', fait: true }])
  assert.ok(!actions(ctx).includes('markDone'))
})

test('SANS RÉSEAU : le « Fait » et ses blocs attendent dans la file, ENSEMBLE', async () => {
  const ctx = monter({ enLigne: false })
  ctx.c.ouvrirEtapeControle({ ...MENAGE, periodiques: PERIO }, { attente: [], blocs: [] })
  await cocher(ctx.d.querySelector('[data-ctl-perio="deroule"]'))
  await cliquer(valider(ctx))
  assert.equal(ctx.posts.length, 0)
  assert.equal(ctx.monde.file.length, 1)
  assert.deepEqual(JSON.parse(JSON.stringify([ctx.monde.file[0].action, ctx.monde.file[0].periodiques])),
    ['markDone', [{ rubrique: PERIO[0].rubrique, fait: false }, { rubrique: 'deroule', fait: true }]])
})

test('UN CONTRÔLE QUE L’APP NE CONNAISSAIT PAS (409 au « Fait ») : il est relu et s’ajoute AVANT les blocs, rien n’est perdu', async () => {
  let n = 0
  const ctx = monter({ repondre: (c) => {
    if (c && c.action === 'markDone') return { status: 409, json: { error: 'Contrôle de fin de ménage à faire', controle: true, code: 'controle' } }
    if (c && c.action === 'controleOuvrir') { n++; return { status: 200, json: { success: true, controle: CTL } } }
    return { status: 200, json: { success: true } }
  } })
  ctx.c.ouvrirEtapeControle({ ...MENAGE, periodiques: PERIO }, { attente: [], blocs: [] })
  await cocher(ctx.d.querySelector('[data-ctl-perio="deroule"]'))
  await cliquer(valider(ctx))
  await souffler(60)
  assert.equal(n, 1)
  assert.equal(ctx.c.session().blocs.length, 1, 'le contrôle est dans l’étape')
  assert.equal(ctx.d.querySelector('[data-ctl-perio="deroule"]').checked, true, 'la case cochée l’est restée')
  assert.ok(!ctx.monde.faits.has('b1|2026-12-26'))
})

test('LE « Fait » DU PLANNING ouvre l’étape pour des blocs périodiques SEULS — jamais en aperçu', () => {
  const corps = SRC.slice(SRC.indexOf('async function doMarkDone()'), SRC.indexOf('// ─── Après « Ménage fait »'))
  assert.match(corps, /if \(!APERCU && \(menage\.periodiques \|\| \[\]\)\.length\) \{[\s\S]*?ouvrirEtapeControle\(menage, \{ attente: \[\], blocs: \[\] \}\)/)
})
