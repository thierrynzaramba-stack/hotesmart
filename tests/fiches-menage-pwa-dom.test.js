// tests/fiches-menage-pwa-dom.test.js
// La fiche du logement dans l'app de la prestataire (spec fiches-menage §3.3),
// EXÉCUTÉE — pas lue par expressions régulières (constat T3 de la review du
// lot 1 : c'est ce qui avait laissé passer S2 et C1).
//
// Le bloc « LA FICHE DU LOGEMENT » de apps/menages/public.html est extrait tel
// quel et monté dans jsdom avec ses voisins réduits au strict nécessaire :
// `fetch`, `navigator.onLine`, `caches`, `localStorage`, `currentToken`,
// `APERCU`. Chaque test dit ce que la prestataire voit ET ce qui reste sur son
// téléphone.

const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { JSDOM } = require('jsdom')

const SRC = fs.readFileSync(path.join(__dirname, '..', 'apps', 'menages', 'public.html'), 'utf8')
const debut = SRC.indexOf('  // ─── LA FICHE DU LOGEMENT (spec docs/specs/spec-fiches-menage.md §3.3)')
const fin = SRC.indexOf('  function etatAvis (titre, message) {')
assert.ok(debut > 0 && fin > debut, 'le bloc de la fiche est introuvable')
const BLOC = SRC.slice(debut, fin)
// La vignette (fabrique unique) et la carte « Mes logements » : extraites
// telles quelles aussi (lot 3c), pour monter le vrai rendu.
const dV = SRC.indexOf('  function vignetteBien (propId, nomSecours) {')
const fV = SRC.indexOf('  // ⚠ LA CARTE « MES LOGEMENTS » SE PEINT DANS LE BLOC DE LA FICHE')
const fF = SRC.indexOf('  // ⚠ UNE ANNONCE PERIME A 72 h (lot D).')
assert.ok(dV > 0 && fV > dV && fF > fV, 'la vignette ou le filtre sont introuvables')
const VIGNETTE = SRC.slice(dV, fV)
const FILTRE = SRC.slice(fV, fF)

const souffler = async (n = 20) => { for (let i = 0; i < n; i++) await new Promise(r => setImmediate(r)) }
const JETON = 'jeton-de-regina-0123456789ab'
const FICHE = { ok: true, bien: 'B1', nom: 'La bulle', rubriques: {
  // Décision D13 : une introduction, puis des étapes (texte, photo facultative).
  acces: { texte: 'Porte vitrée à droite <b>gras</b>', maj_le: '2026-12-20T10:00:00Z', etapes: [
    { id: 'e1', texte: 'La boîte "grise" <i>à gauche</i>', photo: { id: 'ph1', url: 'https://s/ph1' } },
    { id: 'e2', texte: 'Tirer la porte', photo: null }] },
  deroule: { texte: '', maj_le: null, etapes: [] },
  equipements: { texte: '', maj_le: null, etapes: [] },
  mise_en_place: { texte: '', maj_le: null, etapes: [] } } }

// Le cache rend des `Request` (url ABSOLUE) à `keys()`, et `delete` accepte
// l'une ou l'autre forme : c'est ce que fait le vrai.
const ORIGINE = 'https://hotesmart.vercel.app'
const chemin = (cle) => typeof cle === 'string' ? cle : new URL(cle.url).pathname
function fauxCaches () {
  const magasins = new Map()
  const api = {
    supprimes: [],
    async open (nom) {
      if (!magasins.has(nom)) magasins.set(nom, new Map())
      const m = magasins.get(nom)
      return {
        match: async (cle) => m.get(chemin(cle)) || undefined,
        put: async (cle, rep) => { m.set(chemin(cle), rep) },
        keys: async () => [...m.keys()].map(c => ({ url: ORIGINE + c })),
        delete: async (cle) => { api.supprimes.push(chemin(cle)); return m.delete(chemin(cle)) }
      }
    },
    async delete (nom) { api.supprimes.push('*' + nom); return magasins.delete(nom) },
    cles: (nom) => [...((magasins.get(nom) || new Map()).keys())]
  }
  return api
}

function retenue () { let lacher; const promesse = new Promise(r => { lacher = r }); return { promesse, lacher } }

function monter ({ enLigne = true, apercu = false, reponse = { ok: true, status: 200, json: FICHE }, token = JETON, garde = null,
                   ficheRetenue = null, photoRetenue = null, stockagePlein = false,
                   proprietes = [{ id: 'B1', name: 'La bulle' }], biens = {}, affiches = ['B1'], mesJoursActif = false } = {}) {
  // La page telle qu'elle est (lot 3c) : la fenêtre de la fiche, et la carte
  // « Mes logements » dans la vue du calendrier.
  const dom = new JSDOM(`<!doctype html><body>
    <section id="dispo-vue"><div class="dispo-carte" id="carte-biens"><div id="filter-list"></div></div>
      <button id="ouvreur">ouvreur</button></section><section id="avis-vue"></section>
    <div id="fiche-vue" style="display:none" role="dialog" aria-modal="true"><div class="fiche-boite"><div class="fiche-entete">
      <span id="fiche-vignette"></span><div><h2 id="fiche-titre"></h2><p id="fiche-sous"></p></div><button id="fiche-retour"></button></div>
      <div id="fiche-contenu"></div></div></div>
    <div id="fiche-zoom" style="display:none"><img id="fiche-zoom-img"><p id="fiche-zoom-legende"></p><button id="fiche-zoom-fermer"></button></div>
    <div id="modal" style="display:none"></div></body>`, { runScripts: 'outside-only', url: 'https://hotesmart.vercel.app/apps/menages/public.html' })
  const w = dom.window
  const appels = []
  const caches = fauxCaches()
  Object.defineProperty(w.navigator, 'onLine', { configurable: true, get: () => enLigne })
  w.caches = caches
  w.CSS = { escape: (s) => String(s) }
  w.scrollTo = () => {}
  w.URL.createObjectURL = () => 'blob:garde'
  if (garde) w.localStorage.setItem('menages-fiches-v1', JSON.stringify(garde))
  if (stockagePlein) {
    Object.defineProperty(w.Storage.prototype, 'setItem', { configurable: true,
      value () { throw new w.DOMException('plein', 'QuotaExceededError') } })
  }
  w.fetch = async (url) => {
    appels.push(String(url))
    if (String(url).startsWith('https://s/')) {
      if (photoRetenue) await photoRetenue.promesse
      return { ok: true, blob: async () => new w.Blob(['x']) }
    }
    if (ficheRetenue) await ficheRetenue.promesse
    if (reponse === 'reseau') throw new TypeError('Failed to fetch')
    return { ok: reponse.ok, status: reponse.status, json: async () => JSON.parse(JSON.stringify(reponse.json)) }
  }
  w.eval(`(() => {
    const APERCU = ${apercu}
    let currentToken = ${JSON.stringify(token)}
    let vueAvis = false
    let properties = ${JSON.stringify(proprietes)}
    const biensParId = ${JSON.stringify(biens)}
    const activeProps = new Set(${JSON.stringify(affiches)})
    const mesJours = ${mesJoursActif}
    let repeintsMesJours = 0
    function peindreMesJours () { repeintsMesJours++ }
    function echapper (t) { return String(t == null ? '' : t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;') }
    function montrerCalendrier () { document.getElementById('fiche-vue').style.display = 'none' }
    function closeModal () {}
    ${VIGNETTE}
    ${FILTRE}
    ${BLOC}
    brancherFiche()
    globalThis.__f = { montrerFiche, fermerFiche, appliquerFichesDuServeur, lireGarde, peindreCarteFiches, estConfie, oublierFiches,
                       renderFilters, activeProps, repeintsMesJours: () => repeintsMesJours }
  })()`)
  return { w, d: w.document, appels, caches, f: w.__f, lu: () => JSON.parse(w.localStorage.getItem('menages-fiches-v1') || 'null') }
}

// Déplie tous les blocs de la fiche ouverte (lot 3c : ils sont repliés à
// l'ouverture).
async function deplierTout (ctx) {
  for (const r of [...ctx.d.querySelectorAll('[data-fiche-bloc]')].map(b => b.dataset.ficheBloc)) {
    const tete = ctx.d.querySelector(`[data-fiche-bloc="${r}"]`)
    if (tete.getAttribute('aria-expanded') !== 'true') { tete.dispatchEvent(new ctx.w.Event('click', { bubbles: true })); await souffler() }
  }
}
const boutonsFiche = (ctx) => [...ctx.d.querySelectorAll('#filter-list [data-fiche-bien]')].map(b => b.dataset.ficheBien)

const GARDE = (porteur = JETON.slice(-12)) => ({ porteur, liste: [{ id: 'B1', nom: 'La bulle' }],
  fiches: { B1: { nom: 'La bulle', lu_le: '2026-12-21T08:00:00Z', rubriques: { acces: { texte: 'Copie gardée', etapes: [{ id: 'e1', texte: 'Étape gardée', photo: { id: 'ph1' } }] } } } } })

const LISTE = [{ id: 'B1', nom: 'La bulle' }]

test('EN LIGNE : la fiche s’affiche (texte échappé, bloc vide absent) et reste sur le téléphone, sans adresse signée', async () => {
  const ctx = monter()
  ctx.f.appliquerFichesDuServeur(LISTE)
  await ctx.f.montrerFiche('B1'); await souffler()
  assert.equal(ctx.d.getElementById('fiche-vue').style.display, '')
  await deplierTout(ctx)
  const contenu = ctx.d.getElementById('fiche-contenu')
  assert.match(contenu.textContent, /Porte vitrée à droite <b>gras<\/b>/, 'le texte de l’hôte est du TEXTE')
  const texte = contenu.querySelector('.fiche-texte')
  assert.equal(texte.textContent, 'Porte vitrée à droite <b>gras</b>')
  assert.equal(texte.querySelector('b'), null, 'aucune balise injectée par le texte de l’hôte')
  // Les étapes, numérotées, dans l'ordre ; la photo au-dessus de sa consigne.
  const etapes = [...contenu.querySelectorAll('.fiche-etape')]
  assert.deepEqual(etapes.map(e => e.querySelector('.fiche-num').textContent), ['1', '2'])
  assert.equal(etapes[0].querySelector('.fiche-etape-texte').textContent, 'La boîte "grise" <i>à gauche</i>')
  assert.equal(etapes[0].querySelector('i'), null, 'la consigne est du TEXTE')
  assert.equal(etapes[0].querySelector('img').getAttribute('src'), 'https://s/ph1')
  assert.equal(etapes[1].querySelector('img'), null, 'une étape sans photo n’en montre pas')
  assert.deepEqual([...contenu.querySelectorAll('[data-fiche-bloc]')].map(b => b.dataset.ficheBloc), ['acces'], 'un bloc vide n’est pas montré')
  const g = ctx.lu()
  assert.equal(g.porteur, JETON.slice(-12))
  assert.equal(g.fiches.B1.rubriques.acces.texte, 'Porte vitrée à droite <b>gras</b>')
  assert.equal(JSON.stringify(g.fiches.B1.rubriques.acces.etapes),
    JSON.stringify([{ id: 'e1', texte: 'La boîte "grise" <i>à gauche</i>', photo: { id: 'ph1' } }, { id: 'e2', texte: 'Tirer la porte', photo: null }]))
  assert.ok(!JSON.stringify(g).includes('https://s/'), 'aucune adresse signée gardée')
  assert.deepEqual(ctx.caches.cles('menages-fiches-photos-v1'), ['/__fiche-photo/ph1'])
})

test('SUR ORDINATEUR, LA PHOTO PASSE EN VIGNETTE À CÔTÉ DE SA CONSIGNE (recette du 26 décembre 2026) : seule une étape illustrée en porte la marque, et le téléphone ne change pas', async () => {
  const ctx = monter()
  ctx.f.appliquerFichesDuServeur(LISTE)
  await ctx.f.montrerFiche('B1'); await souffler()
  await deplierTout(ctx)
  const etapes = [...ctx.d.querySelectorAll('#fiche-contenu .fiche-etape')]
  assert.deepEqual(etapes.map(e => e.classList.contains('fiche-etape--photo')), [true, false],
    'une étape sans photo garde toute la largeur')
  // La règle elle-même : au-delà de 720 px, une colonne de lecture au centre
  // et la vignette à droite de la consigne.
  const m = SRC.match(/@media \(min-width: 720px\) \{([\s\S]*?)\n {4}\}/)
  assert.ok(m, 'la règle ordinateur de la fiche')
  assert.match(m[1], /\.fiche-fenetre \{ padding: 24px; \}/, 'lot 3c : une fenêtre au centre, plus une colonne de page')
  assert.match(m[1], /\.fiche-etape--photo \.fiche-etape-corps \{ display: grid; grid-template-columns: minmax\(0, 1fr\) 240px;/)
  assert.match(m[1], /\.fiche-etape--photo \.fiche-etape-corps button \{ grid-column: 2; grid-row: 1; \}/)
  // Hors de cette règle, le téléphone garde la photo pleine largeur, au-dessus
  // de la consigne.
  assert.match(SRC, /\n {4}\.fiche-etape-corps button \{ padding: 0;[^}]*aspect-ratio: 4 \/ 3; \}/)
})

test('EN LIGNE, LE SERVEUR D’ABORD (constat S2) : la copie gardée ne s’affiche pas avant la réponse', async () => {
  const ctx = monter({ garde: GARDE() })
  const p = ctx.f.montrerFiche('B1')
  assert.doesNotMatch(ctx.d.getElementById('fiche-contenu').textContent, /Copie gardée/)
  await p
})

test('SANS RÉSEAU : la copie gardée s’affiche, dite hors ligne, photos depuis le cache à part', async () => {
  const ctx = monter({ enLigne: false, garde: GARDE() })
  await ctx.f.montrerFiche('B1'); await souffler()
  await deplierTout(ctx)
  assert.match(ctx.d.getElementById('fiche-contenu').textContent, /Copie gardée/)
  assert.match(ctx.d.getElementById('fiche-sous').textContent, /hors ligne/)
  assert.equal(ctx.appels.filter(u => u.includes('action=fiche')).length, 0)
})

test('UN RÉSEAU EN ÉCHEC (en ligne annoncé) : la copie gardée, pas un message de panne', async () => {
  const ctx = monter({ reponse: 'reseau', garde: GARDE() })
  await ctx.f.montrerFiche('B1'); await souffler()
  await deplierTout(ctx)
  assert.match(ctx.d.getElementById('fiche-contenu').textContent, /Copie gardée/)
})

test('LE TEST QUI COMPTE (constat S2) : un logement qui ne lui est plus confié (403) est EFFACÉ du téléphone, texte et photos', async () => {
  const ctx = monter({ reponse: { ok: false, status: 403, json: {} }, garde: GARDE() })
  const c = await ctx.caches.open('menages-fiches-photos-v1'); await c.put('/__fiche-photo/ph1', {})
  await ctx.f.montrerFiche('B1'); await souffler()
  assert.match(ctx.d.getElementById('fiche-contenu').textContent, /pas disponible/)
  assert.equal(ctx.lu().fiches.B1, undefined)
  assert.equal(JSON.stringify(ctx.lu().liste), '[]', 'et il sort de la carte')
  assert.deepEqual(boutonsFiche(ctx), [], 'plus de bouton « Fiche » sur la carte')
  assert.deepEqual(ctx.caches.cles('menages-fiches-photos-v1'), [])
})

test('UN LIEN INVALIDE (401) EFFACE TOUT ce qui est gardé — et les boutons « Fiche » de la carte (review 1 du lot 3c, constat 12)', async () => {
  const ctx = monter({ reponse: { ok: false, status: 401, json: {} }, garde: GARDE() })
  ctx.f.peindreCarteFiches(LISTE)
  assert.deepEqual(boutonsFiche(ctx), ['B1'])
  await ctx.f.montrerFiche('B1'); await souffler()
  assert.deepEqual(boutonsFiche(ctx), [], 'plus de bouton qui redonnerait le refus')
  assert.equal(ctx.lu(), null)
  assert.ok(ctx.caches.supprimes.includes('*menages-fiches-photos-v1'))
})

test('LA LISTE DU SERVEUR FAIT FOI : un logement qui n’y est plus est oublié ; une panne (null) ne retire rien', async () => {
  const ctx = monter({ garde: GARDE() })
  ctx.f.appliquerFichesDuServeur(null); await souffler()
  assert.ok(ctx.lu().fiches.B1, 'une panne n’efface pas')
  assert.deepEqual(boutonsFiche(ctx), ['B1'], 'la carte garde le bouton de la liste gardée')
  ctx.f.appliquerFichesDuServeur([{ id: 'B2', nom: 'Cœur de vie 23' }]); await souffler()
  assert.equal(ctx.lu().fiches.B1, undefined)
  assert.equal(JSON.stringify(ctx.lu().liste), JSON.stringify([{ id: 'B2', nom: 'Cœur de vie 23' }]))
  assert.deepEqual(boutonsFiche(ctx), ['B2'])
})

test('UN AUTRE LIEN SUR LE MÊME TÉLÉPHONE n’hérite de rien : tout ce qui était gardé est effacé', async () => {
  const ctx = monter({ garde: GARDE('autre-porteur') })
  const g = ctx.f.lireGarde(); await souffler()
  assert.equal(JSON.stringify(g.fiches), '{}')
  assert.equal(ctx.lu(), null)
  assert.ok(ctx.caches.supprimes.includes('*menages-fiches-photos-v1'))
})

test('EN APERÇU (le cadre de l’hôte), rien n’est gardé ni effacé sur sa machine — mais la liste vaut, en mémoire', async () => {
  const ctx = monter({ apercu: true })
  ctx.f.appliquerFichesDuServeur(LISTE)
  assert.equal(ctx.f.estConfie('B1'), true, 'le bouton de la fiche d’un ménage s’affiche aussi en aperçu')
  await ctx.f.montrerFiche('B1'); await souffler()
  await deplierTout(ctx)
  assert.match(ctx.d.getElementById('fiche-contenu').textContent, /Porte vitrée/)
  assert.equal(ctx.lu(), null)
  assert.deepEqual(ctx.caches.cles('menages-fiches-photos-v1'), [])
})

test('LA PORTE : le bouton « Fiche » de la carte « Mes logements » ouvre la fiche, blocs REPLIÉS ; un titre se déplie et se replie', async () => {
  const ctx = monter({ proprietes: [] })
  ctx.f.peindreCarteFiches([{ id: 'B1', nom: 'La <bulle>' }])
  const bouton = ctx.d.querySelector('#filter-list [data-fiche-bien="B1"]')
  assert.equal(bouton.textContent, 'Fiche')
  assert.equal(bouton.getAttribute('aria-label'), 'Fiche du logement La <bulle>')
  assert.equal(ctx.d.querySelector('#filter-list .filter-label').textContent, 'La <bulle>', 'le nom est du TEXTE')
  bouton.dispatchEvent(new ctx.w.Event('click', { bubbles: true })); await souffler()
  assert.ok(ctx.appels.some(u => u.includes('action=fiche&bien=B1')))
  const tete = () => ctx.d.querySelector('[data-fiche-bloc="acces"]')
  assert.equal(tete().getAttribute('aria-expanded'), 'false', 'repliés à l’ouverture')
  assert.equal(ctx.d.querySelector('.fiche-bloc-corps'), null)
  tete().dispatchEvent(new ctx.w.Event('click', { bubbles: true })); await souffler()
  assert.equal(tete().getAttribute('aria-expanded'), 'true')
  tete().dispatchEvent(new ctx.w.Event('click', { bubbles: true })); await souffler()
  assert.equal(tete().getAttribute('aria-expanded'), 'false')
})

test('LA COURSE (constat C1 de la re-review) : un logement retiré PENDANT le téléchargement des photos n’en laisse aucune', async () => {
  const deux = JSON.parse(JSON.stringify(FICHE))
  deux.rubriques.acces.etapes[1].photo = { id: 'ph2', url: 'https://s/ph2' }
  const photo = retenue()
  const ctx = monter({ reponse: { ok: true, status: 200, json: deux }, photoRetenue: photo })
  ctx.f.appliquerFichesDuServeur(LISTE)
  await ctx.f.montrerFiche('B1'); await souffler()
  assert.ok(ctx.lu().fiches.B1, 'gardée pendant que les photos descendent')
  ctx.f.appliquerFichesDuServeur([]); await souffler()
  photo.lacher(); await souffler(60)
  assert.equal(ctx.lu().fiches.B1, undefined)
  assert.deepEqual(ctx.caches.cles('menages-fiches-photos-v1'), [], 'aucune photo remise après le retrait')
})

test('UNE RÉPONSE ARRIVÉE APRÈS LE RETRAIT ne remet pas la fiche sur le téléphone', async () => {
  const fiche = retenue()
  const ctx = monter({ ficheRetenue: fiche })
  ctx.f.appliquerFichesDuServeur(LISTE)
  const p = ctx.f.montrerFiche('B1'); await souffler()
  ctx.f.appliquerFichesDuServeur([]); await souffler()
  fiche.lacher(); await p; await souffler(40)
  assert.equal((ctx.lu() || { fiches: {} }).fiches.B1, undefined)
  assert.deepEqual(ctx.caches.cles('menages-fiches-photos-v1'), [])
})

test('LE BALAYAGE : une photo qu’aucune fiche gardée ne désigne sort du cache à la relecture du planning', async () => {
  const ctx = monter({ garde: GARDE() })
  const c = await ctx.caches.open('menages-fiches-photos-v1')
  await c.put('/__fiche-photo/ph1', {}); await c.put('/__fiche-photo/orpheline', {})
  ctx.f.appliquerFichesDuServeur(LISTE); await souffler()
  assert.deepEqual(ctx.caches.cles('menages-fiches-photos-v1'), ['/__fiche-photo/ph1'])
})

test('STOCKAGE PLEIN : la fiche n’a pas pu être gardée, donc aucune photo n’entre au cache', async () => {
  const ctx = monter({ stockagePlein: true })
  ctx.f.appliquerFichesDuServeur(LISTE)
  await ctx.f.montrerFiche('B1'); await souffler(40)
  await deplierTout(ctx)
  assert.match(ctx.d.getElementById('fiche-contenu').textContent, /Porte vitrée/, 'lisible en ligne quand même')
  assert.deepEqual(ctx.caches.cles('menages-fiches-photos-v1'), [])
})

test('« CONFIÉ » = LA LISTE DU SERVEUR : en mémoire d’abord, la liste gardée sinon (hors ligne), rien d’autre', async () => {
  const ctx = monter({ garde: GARDE() })
  assert.equal(ctx.f.estConfie('B1'), true, 'avant le planning : la liste gardée')
  assert.equal(ctx.f.estConfie('B9'), false)
  ctx.f.appliquerFichesDuServeur([{ id: 'B2', nom: 'Cœur de vie 23' }]); await souffler()
  assert.equal(ctx.f.estConfie('B1'), false)
  assert.equal(ctx.f.estConfie('B2'), true)
  ctx.f.appliquerFichesDuServeur(null)
  assert.equal(ctx.f.estConfie('B2'), true, 'une panne du planning ne retire rien')
})

test('UN NOUVEAU LIEN SUR UN TÉLÉPHONE QUI GARDAIT L’ANCIEN : le planning applique sa liste sans lever (constat 1 de la review finale)', async () => {
  const ctx = monter({ garde: GARDE('autre-porteur') })
  assert.doesNotThrow(() => ctx.f.appliquerFichesDuServeur(LISTE))
  await souffler()
  assert.deepEqual(boutonsFiche(ctx), ['B1'], 'le bouton « Fiche » est sur la carte')
  assert.equal(ctx.f.estConfie('B1'), true)
  assert.equal(JSON.stringify(ctx.lu().liste), JSON.stringify(LISTE))
  assert.equal(ctx.lu().porteur, JETON.slice(-12), 'la garde est celle du NOUVEAU lien')
  assert.equal(JSON.stringify(ctx.lu().fiches), '{}', 'rien de l’ancien lien')
})

test('DES ADRESSES PRÈS DE PÉRIMER : replier un bloc après 50 minutes RELIT la fiche, les AUTRES blocs ouverts restent ouverts, et rien ne clignote en « Chargement » (constat 4 de la review finale ; review 1 du lot 3c, constats 1 et 6)', async () => {
  const ctx = monter({ reponse: { ok: true, status: 200, json: FICHE_BLOCS() } })
  ctx.f.appliquerFichesDuServeur(LISTE)
  await ctx.f.montrerFiche('B1'); await souffler()
  const lectures = () => ctx.appels.filter(u => u.includes('action=fiche')).length
  const tete = (r) => ctx.d.querySelector(`[data-fiche-bloc="${r}"]`)
  tete('acces').dispatchEvent(new ctx.w.Event('click', { bubbles: true })); await souffler()
  tete(BF).dispatchEvent(new ctx.w.Event('click', { bubbles: true })); await souffler()
  assert.equal(lectures(), 1, 'avant 50 minutes : on repeint, sans relire')
  assert.deepEqual([tete('acces'), tete(BF)].map(t => t.getAttribute('aria-expanded')), ['true', 'true'])
  // La relecture est retenue : pendant qu'elle court, la fiche reste à l'écran.
  const lente = retenue()
  const servir = ctx.w.fetch
  ctx.w.fetch = async (url) => { if (String(url).includes('action=fiche')) await lente.promesse; return servir(url) }
  const vrai = ctx.w.Date.now
  ctx.w.Date.now = () => vrai() + 51 * 60 * 1000
  tete(BF).dispatchEvent(new ctx.w.Event('click', { bubbles: true })); await souffler()
  assert.doesNotMatch(ctx.d.getElementById('fiche-contenu').textContent, /Chargement/, 'pas de « Chargement » qui ramènerait en haut')
  assert.ok(tete('acces'), 'la fiche reste affichée pendant la relecture')
  lente.lacher(); await souffler(40)
  assert.equal(lectures(), 2, 'après 50 minutes : relue')
  assert.equal(tete(BF).getAttribute('aria-expanded'), 'false', 'le geste de la prestataire est appliqué')
  assert.equal(tete('acces').getAttribute('aria-expanded'), 'true', 'l’autre bloc ouvert le reste après la relecture')
  assert.equal(ctx.d.activeElement, tete(BF), 'la tête touchée reprend le focus après le dessin')
})

test('LA PHOTO D’UNE ÉTAPE CHANGE : l’ancienne image gardée sort du cache, la nouvelle y entre (identifiant = le fichier)', async () => {
  const ctx = monter({ garde: GARDE() })
  ctx.f.appliquerFichesDuServeur(LISTE)
  const c = await ctx.caches.open('menages-fiches-photos-v1'); await c.put('/__fiche-photo/ph1', {})
  const changee = JSON.parse(JSON.stringify(FICHE))
  changee.rubriques.acces.etapes[0].photo = { id: 'ph-neuve', url: 'https://s/ph-neuve' }
  // Le serveur rend désormais la fiche avec la NOUVELLE photo de l'étape e1.
  ctx.w.fetch = async (url) => {
    ctx.appels.push(String(url))
    if (String(url).startsWith('https://s/')) return { ok: true, blob: async () => new ctx.w.Blob(['x']) }
    return { ok: true, status: 200, json: async () => JSON.parse(JSON.stringify(changee)) }
  }
  await ctx.f.montrerFiche('B1'); await souffler(40)
  assert.deepEqual(ctx.caches.cles('menages-fiches-photos-v1'), ['/__fiche-photo/ph-neuve'])
})

test('AGRANDIR LA PHOTO D’UNE ÉTAPE : sa consigne est écrite dessous', async () => {
  const ctx = monter()
  ctx.f.appliquerFichesDuServeur(LISTE)
  await ctx.f.montrerFiche('B1'); await souffler()
  await deplierTout(ctx)
  ctx.d.querySelector('[data-fiche-photo="ph1"]').dispatchEvent(new ctx.w.Event('click', { bubbles: true }))
  assert.equal(ctx.d.getElementById('fiche-zoom').style.display, '')
  assert.equal(ctx.d.getElementById('fiche-zoom-legende').textContent, 'La boîte "grise" <i>à gauche</i>')
})

// ─── Lot 3a : les blocs AJOUTÉS par l'hôte (spec §5.5) ──────────────────────
const BV = 'bloc-b1b1b1b1-b1b1-4b1b-8b1b-b1b1b1b1b1b1'
const BF = 'bloc-b2b2b2b2-b2b2-4b2b-8b2b-b2b2b2b2b2b2'
const FICHE_BLOCS = () => {
  const f = JSON.parse(JSON.stringify(FICHE))
  // Le Four avant les Vitres : l'ordre est celui de l'hôte, pas l'alphabet.
  f.blocs = [{ id: BF, titre: 'Four <b>et hotte</b>' }, { id: BV, titre: 'Vitres' }]
  f.rubriques[BV] = { texte: '', maj_le: null, etapes: [{ id: 'e9', texte: 'Baie vitrée', photo: { id: 'ph9', url: 'https://s/ph9' } }], titre: 'Vitres' }
  f.rubriques[BF] = { texte: 'Grille et parois', maj_le: '2026-12-27T10:00:00Z', etapes: [], titre: 'Four' }
  return f
}

test('BLOCS AJOUTÉS : servis APRÈS les blocs fixes, dans l’ordre de l’hôte, sous LEUR titre (du texte, pas du HTML) ; un bloc ajouté vide n’est pas montré', async () => {
  const f = FICHE_BLOCS()
  f.blocs.push({ id: 'bloc-b3b3b3b3-b3b3-4b3b-8b3b-b3b3b3b3b3b3', titre: 'Vide' })
  f.rubriques['bloc-b3b3b3b3-b3b3-4b3b-8b3b-b3b3b3b3b3b3'] = { texte: '', maj_le: null, etapes: [] }
  const ctx = monter({ reponse: { ok: true, status: 200, json: f } })
  ctx.f.appliquerFichesDuServeur(LISTE)
  await ctx.f.montrerFiche('B1'); await souffler()
  const contenu = ctx.d.getElementById('fiche-contenu')
  assert.deepEqual([...contenu.querySelectorAll('[data-fiche-bloc]')].map(b => b.dataset.ficheBloc), ['acces', BF, BV])
  const tete = contenu.querySelector(`[data-fiche-bloc="${BF}"] b`)
  assert.equal(tete.textContent, 'Four <b>et hotte</b>')
  assert.equal(tete.querySelector('b'), null, 'le titre de l’hôte est du TEXTE')
  assert.match(ctx.d.getElementById('fiche-sous').textContent, /27 décembre/, 'la mise à jour d’un bloc ajouté compte')
})

test('BLOCS AJOUTÉS : gardés sur le téléphone avec leur titre et l’identifiant de leurs photos ; SANS RÉSEAU, ils se relisent', async () => {
  const ctx = monter({ reponse: { ok: true, status: 200, json: FICHE_BLOCS() } })
  ctx.f.appliquerFichesDuServeur(LISTE)
  await ctx.f.montrerFiche('B1'); await souffler()
  const g = ctx.lu()
  assert.deepEqual(g.fiches.B1.blocs, [{ id: BF, titre: 'Four <b>et hotte</b>' }, { id: BV, titre: 'Vitres' }])
  assert.equal(JSON.stringify(g.fiches.B1.rubriques[BV].etapes), JSON.stringify([{ id: 'e9', texte: 'Baie vitrée', photo: { id: 'ph9' } }]))
  assert.ok(ctx.caches.cles('menages-fiches-photos-v1').includes('/__fiche-photo/ph9'), 'la photo d’une étape d’un bloc ajouté est gardée')
  const hl = monter({ enLigne: false, garde: g })
  await hl.f.montrerFiche('B1'); await souffler()
  assert.deepEqual([...hl.d.querySelectorAll('[data-fiche-bloc]')].map(b => b.dataset.ficheBloc), ['acces', BF, BV])
  assert.match(hl.d.getElementById('fiche-contenu').textContent, /Vitres/)
})

test('BLOCS PÉRIODIQUES (lot 3b) : l’étiquette dit la fréquence sous le titre du bloc, et elle reste SANS RÉSEAU', async () => {
  const f = FICHE_BLOCS()
  f.periodiques = { [BV]: { intervalle_n: 2, intervalle_unite: 'semaine', mode: 'a_part' }, acces: { intervalle_n: 1, intervalle_unite: 'mois', mode: 'inclus' } }
  const ctx = monter({ reponse: { ok: true, status: 200, json: f } })
  ctx.f.appliquerFichesDuServeur(LISTE)
  await ctx.f.montrerFiche('B1'); await souffler()
  const contenu = ctx.d.getElementById('fiche-contenu')
  assert.equal(contenu.querySelector(`[data-fiche-bloc="${BV}"] .fiche-perio`).textContent, 'Périodique · Toutes les 2 semaines, à part')
  assert.equal(contenu.querySelector('[data-fiche-bloc="acces"] .fiche-perio').textContent, 'Périodique · Tous les mois')
  assert.equal(contenu.querySelector(`[data-fiche-bloc="${BF}"] .fiche-perio`), null)
  const hl = monter({ enLigne: false, garde: ctx.lu() })
  await hl.f.montrerFiche('B1'); await souffler()
  assert.equal(hl.d.querySelector(`[data-fiche-bloc="${BV}"] .fiche-perio`).textContent, 'Périodique · Toutes les 2 semaines, à part')
})

test('BLOCS PÉRIODIQUES (lot 3b) : « À faire aussi » sur le ménage — la liste, la fenêtre — et « Voyageurs présents » d’un ménage « Périodique », en texte', () => {
  const marques = SRC.slice(SRC.indexOf('function marquesDuMenage'), SRC.indexOf('// ─── PRENDRE UN MENAGE QUE PERSONNE NE PORTE'))
  assert.match(marques, /m\.periodiques \|\| \[\]\)\.length \? `<span class="jmarque jmarque-perio" title="À faire aussi">\+ \$\{echapper\(m\.periodiques\.map\(titrePeriodique\)\.join\(', '\)\)\}/)
  assert.match(marques, /m\.voyageursPresents \? '<span class="jmarque jmarque-perio">Voyageurs présents<\/span>'/)
  const modale = SRC.slice(SRC.indexOf('  function openModal(m) {'), SRC.indexOf('const noteEl = document.getElementById(\'modal-note\')'))
  assert.match(modale, /<span>À faire aussi<\/span><span>\$\{echapper\(m\.periodiques\.map\(titrePeriodique\)\.join\(', '\)\)\}<\/span>/)
  const enrichi = SRC.slice(SRC.indexOf('  function enrichirMenage (b) {'), SRC.indexOf('  function getMenages() {'))
  assert.match(enrichi, /periodiques: Array\.isArray\(b\.periodiques\) \? b\.periodiques\.filter\(x => x && x\.rubrique\) : \[\]/)
  assert.match(enrichi, /voyageursPresents: !!b\.voyageurs_presents/)
})

// ─── Lot 3c : la fiche en FENÊTRE, la carte « Mes logements » (spec §5 ter) ──
test('3c · UNE FENÊTRE, PAS UNE PAGE : le calendrier reste dessous ; « Fermer », Échap et le voile la ferment, un toucher dedans non ; le focus revient à ce qui l’a ouverte', async () => {
  const ctx = monter()
  ctx.f.appliquerFichesDuServeur(LISTE)
  const ouvreur = ctx.d.getElementById('ouvreur')
  ouvreur.focus()
  await ctx.f.montrerFiche('B1'); await souffler()
  const fenetre = ctx.d.getElementById('fiche-vue')
  assert.equal(fenetre.style.display, '')
  assert.equal(ctx.d.getElementById('dispo-vue').style.display, '', 'le calendrier n’est plus masqué')
  assert.match(SRC, /<div class="fiche-fenetre" id="fiche-vue" style="display:none" role="dialog" aria-modal="true" aria-labelledby="fiche-titre">/,
    'la PAGE porte le dialogue (pas le banc de test)')
  assert.equal(ctx.d.activeElement.id, 'fiche-retour', 'le focus va sur « Fermer »')
  ctx.d.getElementById('fiche-contenu').dispatchEvent(new ctx.w.Event('click', { bubbles: true }))
  assert.equal(fenetre.style.display, '', 'un toucher dans la fenêtre ne la ferme pas')
  ctx.d.getElementById('fiche-retour').dispatchEvent(new ctx.w.Event('click', { bubbles: true }))
  assert.equal(fenetre.style.display, 'none')
  assert.equal(ctx.d.activeElement.id, 'ouvreur', 'le focus revient à l’ouvreur')
  await ctx.f.montrerFiche('B1'); await souffler()
  ctx.d.dispatchEvent(new ctx.w.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
  assert.equal(fenetre.style.display, 'none', 'Échap ferme la fenêtre')
  await ctx.f.montrerFiche('B1'); await souffler()
  // Appui dans la fenêtre, relâché sur le voile (une sélection de texte) : rien.
  ctx.d.getElementById('fiche-contenu').dispatchEvent(new ctx.w.Event('pointerdown', { bubbles: true }))
  fenetre.dispatchEvent(new ctx.w.Event('click', { bubbles: true }))
  assert.equal(fenetre.style.display, '', 'une sélection qui finit sur le voile ne ferme pas')
  fenetre.dispatchEvent(new ctx.w.Event('pointerdown', { bubbles: true }))
  fenetre.dispatchEvent(new ctx.w.Event('click', { bubbles: true }))
  assert.equal(fenetre.style.display, 'none', 'appuyer et relâcher sur le voile la ferme')
})

test('3c · ÉCHAP FERME D’ABORD LA PHOTO AGRANDIE, puis la fenêtre ; une réponse arrivée après la fermeture ne rouvre rien', async () => {
  const ctx = monter()
  ctx.f.appliquerFichesDuServeur(LISTE)
  await ctx.f.montrerFiche('B1'); await souffler()
  await deplierTout(ctx)
  ctx.d.querySelector('[data-fiche-photo="ph1"]').dispatchEvent(new ctx.w.Event('click', { bubbles: true }))
  ctx.d.dispatchEvent(new ctx.w.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
  assert.equal(ctx.d.getElementById('fiche-zoom').style.display, 'none')
  assert.equal(ctx.d.getElementById('fiche-vue').style.display, '', 'la fiche reste ouverte')
  const lente = retenue()
  const l = monter({ ficheRetenue: lente })
  l.f.appliquerFichesDuServeur(LISTE)
  const p = l.f.montrerFiche('B1'); await souffler()
  l.f.fermerFiche()
  lente.lacher(); await p; await souffler()
  assert.equal(l.d.getElementById('fiche-vue').style.display, 'none')
  assert.equal(l.d.querySelector('[data-fiche-bloc]'), null, 'la réponse tardive n’a rien peint')
  assert.ok(l.lu().fiches.B1, 'mais la fiche est GARDÉE pour la lecture sans réseau (review 1, constat 3)')
  // Et un refus arrivé après la fermeture s'applique encore.
  const refus = retenue()
  const r = monter({ ficheRetenue: refus, reponse: { ok: false, status: 403, json: {} }, garde: GARDE() })
  r.f.appliquerFichesDuServeur(LISTE)
  const pr = r.f.montrerFiche('B1'); await souffler()
  r.f.fermerFiche()
  refus.lacher(); await pr; await souffler()
  assert.equal(r.lu().fiches.B1, undefined, 'le logement retiré s’efface même fenêtre fermée')
})

test('3c · AUCUN TEXTE SANS TITRE : un bloc déplié annonce « Introduction » puis « Étapes » ; un bloc sans introduction n’a que « Étapes », un bloc sans étape que « Introduction »', async () => {
  const ctx = monter({ reponse: { ok: true, status: 200, json: FICHE_BLOCS() } })
  ctx.f.appliquerFichesDuServeur(LISTE)
  await ctx.f.montrerFiche('B1'); await souffler()
  await deplierTout(ctx)
  const sousTitres = (r) => [...ctx.d.querySelector(`[data-fiche-bloc="${r}"]`).closest('.fiche-bloc').querySelectorAll('.fiche-sous-titre')].map(h => h.textContent)
  assert.deepEqual(sousTitres('acces'), ['Introduction', 'Étapes'])
  assert.deepEqual(sousTitres(BV), ['Étapes'])
  assert.deepEqual(sousTitres(BF), ['Introduction'])
  // Chaque texte et chaque liste d'étapes suit son sous-titre.
  for (const el of ctx.d.querySelectorAll('#fiche-contenu .fiche-texte, #fiche-contenu .fiche-etapes')) {
    assert.ok(el.previousElementSibling && el.previousElementSibling.classList.contains('fiche-sous-titre'), 'pas de texte sans titre')
  }
})

test('3c · LA VIGNETTE DU LOGEMENT : sa photo en tête de la fenêtre et sur sa ligne quand l’hôte l’a mise ; ses initiales sinon', async () => {
  const ctx = monter({ biens: { B1: { nom: 'La bulle', photo: 'https://p/b1.jpg' } } })
  ctx.f.appliquerFichesDuServeur(LISTE)
  await ctx.f.montrerFiche('B1'); await souffler()
  assert.equal(ctx.d.querySelector('#fiche-vignette img').getAttribute('src'), 'https://p/b1.jpg')
  assert.equal(ctx.d.querySelector('#fiche-vignette img').getAttribute('alt'), '', 'décorative : le nom est écrit à côté')
  assert.equal(ctx.d.querySelector('#filter-list .logement-ligne img').getAttribute('src'), 'https://p/b1.jpg')
  const sans = monter()
  sans.f.appliquerFichesDuServeur(LISTE)
  await sans.f.montrerFiche('B1'); await souffler()
  assert.equal(sans.d.querySelector('#fiche-vignette img'), null)
  assert.equal(sans.d.querySelector('#fiche-vignette .pwa-vignette__ini').textContent, 'LA')
})

test('3c · UNE SEULE CARTE « MES LOGEMENTS » : la case (et son état écrit), la vignette, le nom, et « Fiche » si elle lui est confiée ; un logement confié inconnu du planning a sa ligne sans case', async () => {
  const ctx = monter({ proprietes: [{ id: 'B1', name: 'La bulle' }, { id: 'B2', name: 'Studio' }], affiches: ['B1'] })
  ctx.f.renderFilters()
  ctx.f.peindreCarteFiches([{ id: 'B1', nom: 'La bulle' }, { id: 'B9', nom: 'Gîte' }])
  const lignes = [...ctx.d.querySelectorAll('#filter-list .logement-ligne')]
  assert.deepEqual(lignes.map(l => l.querySelector('.filter-label').textContent), ['La bulle', 'Studio', 'Gîte'])
  const caseDe = (l) => l.querySelector('input[type="checkbox"]')
  assert.deepEqual(lignes.map(l => caseDe(l) ? caseDe(l).checked : null), [true, false, null])
  assert.deepEqual(lignes.map(l => (l.querySelector('.logement-etat') || {}).textContent || null),
    ['Affiché sur le calendrier', 'Masqué du calendrier', null])
  assert.deepEqual(boutonsFiche(ctx), ['B1', 'B9'], '« Fiche » seulement pour les logements confiés')
  assert.equal(ctx.d.querySelector('#filter-list [data-fiche-bien="B1"]').closest('label'), null, 'le bouton est HORS de la case')
  assert.equal(lignes[0].querySelectorAll('.pwa-vignette').length, 1)
  // Décocher : l'affichage suit, l'état écrit aussi, et un repeint de la carte le garde.
  const c = ctx.d.getElementById('filter-B1')
  c.checked = false
  c.dispatchEvent(new ctx.w.Event('change', { bubbles: true }))
  assert.equal(ctx.f.activeProps.has('B1'), false)
  assert.equal(c.closest('.logement-ligne').querySelector('.logement-etat').textContent, 'Masqué du calendrier')
  ctx.f.peindreCarteFiches([{ id: 'B1', nom: 'La bulle' }])
  assert.equal(ctx.d.getElementById('filter-B1').checked, false)
  ctx.d.getElementById('filter-B1').checked = true
  ctx.d.getElementById('filter-B1').dispatchEvent(new ctx.w.Event('change', { bubbles: true }))
  assert.equal(ctx.f.activeProps.has('B1'), true, 'la case marche encore APRÈS un repeint (délégation)')
})

test('3c · LE FOCUS SE RABAT quand l’ouvreur a disparu : la carte repeinte pendant la lecture, ou la fiche d’un ménage refermée — le bouton « Fiche » du même logement le reprend (review 1, constat 2)', async () => {
  const ctx = monter()
  ctx.f.appliquerFichesDuServeur(LISTE)
  const bouton = ctx.d.querySelector('#filter-list [data-fiche-bien="B1"]')
  bouton.focus()
  bouton.dispatchEvent(new ctx.w.Event('click', { bubbles: true })); await souffler()
  ctx.f.appliquerFichesDuServeur(LISTE)   // la relecture du planning repeint la carte
  assert.equal(bouton.isConnected, false, 'l’ancien bouton n’existe plus')
  ctx.f.fermerFiche()
  assert.equal(ctx.d.activeElement, ctx.d.querySelector('#filter-list [data-fiche-bien="B1"]'), 'le NOUVEAU bouton du logement')
  // Porte « ménage » : l'ouvreur est dans une fenêtre déjà refermée.
  const modal = ctx.d.getElementById('modal')
  modal.innerHTML = '<button id="dans-le-menage">Fiche du logement</button>'
  modal.style.display = ''
  ctx.d.getElementById('dans-le-menage').focus()
  modal.style.display = 'none'
  await ctx.f.montrerFiche('B1'); await souffler()
  ctx.f.fermerFiche()
  assert.equal(ctx.d.activeElement, ctx.d.querySelector('#filter-list [data-fiche-bien="B1"]'))
})

test('3c · AU CLAVIER : Tab reste dans la fenêtre (et dans la photo agrandie), fermer la photo rend le focus à son bouton (review 1, constat 4)', async () => {
  const ctx = monter()
  ctx.f.appliquerFichesDuServeur(LISTE)
  ctx.d.getElementById('ouvreur').focus()
  await ctx.f.montrerFiche('B1'); await souffler()
  const tab = (shiftKey = false) => ctx.d.dispatchEvent(new ctx.w.KeyboardEvent('keydown', { key: 'Tab', shiftKey, bubbles: true, cancelable: true }))
  const derniere = ctx.d.querySelector('[data-fiche-bloc="acces"]')
  derniere.focus()
  tab()
  assert.equal(ctx.d.activeElement.id, 'fiche-retour', 'du dernier élément, Tab revient au premier')
  tab(true)
  assert.equal(ctx.d.activeElement, derniere, 'du premier, Maj+Tab va au dernier')
  ctx.d.getElementById('ouvreur').focus()
  tab()
  assert.equal(ctx.d.activeElement.id, 'fiche-retour', 'un focus resté dehors est ramené dans la fenêtre')
  // Déplier rend le focus à la tête touchée.
  derniere.dispatchEvent(new ctx.w.Event('click', { bubbles: true })); await souffler()
  assert.equal(ctx.d.activeElement, ctx.d.querySelector('[data-fiche-bloc="acces"]'))
  // La photo agrandie : Tab y reste, la fermer rend le focus au bouton de la photo.
  ctx.d.querySelector('[data-fiche-photo="ph1"]').dispatchEvent(new ctx.w.Event('click', { bubbles: true }))
  tab()
  assert.equal(ctx.d.activeElement.id, 'fiche-zoom-fermer')
  ctx.d.getElementById('fiche-zoom-fermer').dispatchEvent(new ctx.w.Event('click', { bubbles: true }))
  assert.equal(ctx.d.activeElement, ctx.d.querySelector('[data-fiche-photo="ph1"]'))
})

test('3c · UN SEUL ÉCOUTEUR sur la carte, même après plusieurs relectures : une case touchée repeint « Mes jours » UNE fois (review 1, constat 9)', async () => {
  const ctx = monter({ proprietes: [{ id: 'B1', name: 'La bulle' }], mesJoursActif: true })
  ctx.f.renderFilters(); ctx.f.renderFilters(); ctx.f.renderFilters()
  const c = ctx.d.getElementById('filter-B1')
  c.checked = false
  c.dispatchEvent(new ctx.w.Event('change', { bubbles: true }))
  assert.equal(ctx.f.repeintsMesJours(), 1)
})

test('3c · LES TITRES : la tête d’un bloc est un titre de niveau 3, « Introduction » et « Étapes » des sous-titres de niveau 4 (review 1, constat 11)', async () => {
  const ctx = monter()
  ctx.f.appliquerFichesDuServeur(LISTE)
  await ctx.f.montrerFiche('B1'); await souffler()
  await deplierTout(ctx)
  assert.equal(ctx.d.querySelector('[data-fiche-bloc="acces"]').parentElement.tagName, 'H3')
  assert.deepEqual([...ctx.d.querySelectorAll('.fiche-sous-titre')].map(h => h.tagName), ['H4', 'H4'])
})
