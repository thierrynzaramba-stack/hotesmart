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

const souffler = async (n = 20) => { for (let i = 0; i < n; i++) await new Promise(r => setImmediate(r)) }
const JETON = 'jeton-de-regina-0123456789ab'
const FICHE = { ok: true, bien: 'B1', nom: 'La bulle', rubriques: {
  acces: { texte: 'Porte vitrée à droite <b>gras</b>', maj_le: '2026-12-20T10:00:00Z', photos: [{ id: 'ph1', legende: 'Porte "vitrée"', url: 'https://s/ph1' }] },
  deroule: { texte: '', maj_le: null, photos: [] },
  equipements: { texte: '', maj_le: null, photos: [] },
  mise_en_place: { texte: '', maj_le: null, photos: [] } } }

function fauxCaches () {
  const magasins = new Map()
  const api = {
    supprimes: [],
    async open (nom) {
      if (!magasins.has(nom)) magasins.set(nom, new Map())
      const m = magasins.get(nom)
      return {
        match: async (cle) => m.get(cle) || undefined,
        put: async (cle, rep) => { m.set(cle, rep) },
        delete: async (cle) => { api.supprimes.push(cle); return m.delete(cle) }
      }
    },
    async delete (nom) { api.supprimes.push('*' + nom); return magasins.delete(nom) },
    cles: (nom) => [...((magasins.get(nom) || new Map()).keys())]
  }
  return api
}

function monter ({ enLigne = true, apercu = false, reponse = { ok: true, status: 200, json: FICHE }, token = JETON, garde = null } = {}) {
  const dom = new JSDOM(`<!doctype html><body>
    <section id="dispo-vue"></section><section id="avis-vue"></section>
    <section id="fiche-vue" style="display:none"><button id="fiche-retour"></button>
      <h2 id="fiche-titre"></h2><p id="fiche-sous"></p><div id="fiche-contenu"></div></section>
    <div id="fiche-zoom" style="display:none"><img id="fiche-zoom-img"><p id="fiche-zoom-legende"></p><button id="fiche-zoom-fermer"></button></div>
    <div id="carte-fiches" style="display:none"><div id="fiches-liste"></div></div>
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
  w.fetch = async (url) => {
    appels.push(String(url))
    if (String(url).startsWith('https://s/')) return { ok: true, blob: async () => new w.Blob(['x']) }
    if (reponse === 'reseau') throw new TypeError('Failed to fetch')
    return { ok: reponse.ok, status: reponse.status, json: async () => JSON.parse(JSON.stringify(reponse.json)) }
  }
  w.eval(`(() => {
    const APERCU = ${apercu}
    let currentToken = ${JSON.stringify(token)}
    let vueAvis = false
    let properties = [{ id: 'B1', name: 'La bulle' }]
    function echapper (t) { return String(t == null ? '' : t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;') }
    function montrerCalendrier () { document.getElementById('fiche-vue').style.display = 'none' }
    function closeModal () {}
    ${BLOC}
    brancherFiche()
    globalThis.__f = { montrerFiche, appliquerFichesDuServeur, lireGarde, peindreCarteFiches }
  })()`)
  return { w, d: w.document, appels, caches, f: w.__f, lu: () => JSON.parse(w.localStorage.getItem('menages-fiches-v1') || 'null') }
}

const GARDE = (porteur = JETON.slice(-12)) => ({ porteur, liste: [{ id: 'B1', nom: 'La bulle' }],
  fiches: { B1: { nom: 'La bulle', lu_le: '2026-12-21T08:00:00Z', rubriques: { acces: { texte: 'Copie gardée', photos: [{ id: 'ph1', legende: '' }] } } } } })

test('EN LIGNE : la fiche s’affiche (texte échappé, bloc vide absent) et reste sur le téléphone, sans adresse signée', async () => {
  const ctx = monter()
  await ctx.f.montrerFiche('B1'); await souffler()
  assert.equal(ctx.d.getElementById('fiche-vue').style.display, '')
  const contenu = ctx.d.getElementById('fiche-contenu')
  assert.match(contenu.textContent, /Porte vitrée à droite <b>gras<\/b>/, 'le texte de l’hôte est du TEXTE')
  const texte = contenu.querySelector('.fiche-texte')
  assert.equal(texte.textContent, 'Porte vitrée à droite <b>gras</b>')
  assert.equal(texte.querySelector('b'), null, 'aucune balise injectée par le texte de l’hôte')
  assert.match(contenu.querySelector('figcaption').textContent, /Porte "vitrée"/)
  assert.deepEqual([...contenu.querySelectorAll('[data-fiche-bloc]')].map(b => b.dataset.ficheBloc), ['acces'], 'un bloc vide n’est pas montré')
  const g = ctx.lu()
  assert.equal(g.porteur, JETON.slice(-12))
  assert.equal(g.fiches.B1.rubriques.acces.texte, 'Porte vitrée à droite <b>gras</b>')
  assert.ok(!JSON.stringify(g).includes('https://s/'), 'aucune adresse signée gardée')
  assert.deepEqual(ctx.caches.cles('menages-fiches-photos-v1'), ['/__fiche-photo/ph1'])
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
  assert.match(ctx.d.getElementById('fiche-contenu').textContent, /Copie gardée/)
  assert.match(ctx.d.getElementById('fiche-sous').textContent, /hors ligne/)
  assert.equal(ctx.appels.filter(u => u.includes('action=fiche')).length, 0)
})

test('UN RÉSEAU EN ÉCHEC (en ligne annoncé) : la copie gardée, pas un message de panne', async () => {
  const ctx = monter({ reponse: 'reseau', garde: GARDE() })
  await ctx.f.montrerFiche('B1'); await souffler()
  assert.match(ctx.d.getElementById('fiche-contenu').textContent, /Copie gardée/)
})

test('LE TEST QUI COMPTE (constat S2) : un logement qui ne lui est plus confié (403) est EFFACÉ du téléphone, texte et photos', async () => {
  const ctx = monter({ reponse: { ok: false, status: 403, json: {} }, garde: GARDE() })
  const c = await ctx.caches.open('menages-fiches-photos-v1'); await c.put('/__fiche-photo/ph1', {})
  await ctx.f.montrerFiche('B1'); await souffler()
  assert.match(ctx.d.getElementById('fiche-contenu').textContent, /pas disponible/)
  assert.equal(ctx.lu().fiches.B1, undefined)
  assert.ok(ctx.caches.supprimes.includes('/__fiche-photo/ph1'))
})

test('UN LIEN INVALIDE (401) EFFACE TOUT ce qui est gardé', async () => {
  const ctx = monter({ reponse: { ok: false, status: 401, json: {} }, garde: GARDE() })
  await ctx.f.montrerFiche('B1'); await souffler()
  assert.equal(ctx.lu(), null)
  assert.ok(ctx.caches.supprimes.includes('*menages-fiches-photos-v1'))
})

test('LA LISTE DU SERVEUR FAIT FOI : un logement qui n’y est plus est oublié ; une panne (null) ne retire rien', async () => {
  const ctx = monter({ garde: GARDE() })
  ctx.f.appliquerFichesDuServeur(null); await souffler()
  assert.ok(ctx.lu().fiches.B1, 'une panne n’efface pas')
  assert.equal(ctx.d.getElementById('carte-fiches').style.display, '', 'la carte reste avec la liste gardée')
  ctx.f.appliquerFichesDuServeur([{ id: 'B2', nom: 'Cœur de vie 23' }]); await souffler()
  assert.equal(ctx.lu().fiches.B1, undefined)
  assert.equal(JSON.stringify(ctx.lu().liste), JSON.stringify([{ id: 'B2', nom: 'Cœur de vie 23' }]))
  assert.deepEqual([...ctx.d.querySelectorAll('#fiches-liste [data-fiche-bien]')].map(b => b.dataset.ficheBien), ['B2'])
})

test('UN AUTRE LIEN SUR LE MÊME TÉLÉPHONE n’hérite de rien : tout ce qui était gardé est effacé', async () => {
  const ctx = monter({ garde: GARDE('autre-porteur') })
  const g = ctx.f.lireGarde(); await souffler()
  assert.equal(JSON.stringify(g.fiches), '{}')
  assert.equal(ctx.lu(), null)
  assert.ok(ctx.caches.supprimes.includes('*menages-fiches-photos-v1'))
})

test('EN APERÇU (le cadre de l’hôte), rien n’est gardé ni effacé sur sa machine', async () => {
  const ctx = monter({ apercu: true })
  await ctx.f.montrerFiche('B1'); await souffler()
  assert.match(ctx.d.getElementById('fiche-contenu').textContent, /Porte vitrée/)
  assert.equal(ctx.lu(), null)
  assert.deepEqual(ctx.caches.cles('menages-fiches-photos-v1'), [])
})

test('LA PORTE : un bouton de la carte ouvre la fiche, et les blocs se replient', async () => {
  const ctx = monter()
  ctx.f.peindreCarteFiches([{ id: 'B1', nom: 'La <bulle>' }])
  const bouton = ctx.d.querySelector('#fiches-liste [data-fiche-bien="B1"]')
  assert.equal(bouton.textContent, 'La <bulle>')
  bouton.dispatchEvent(new ctx.w.Event('click', { bubbles: true })); await souffler()
  assert.ok(ctx.appels.some(u => u.includes('action=fiche&bien=B1')))
  const tete = ctx.d.querySelector('[data-fiche-bloc="acces"]')
  assert.equal(tete.getAttribute('aria-expanded'), 'true')
  tete.dispatchEvent(new ctx.w.Event('click', { bubbles: true })); await souffler()
  assert.equal(ctx.d.querySelector('[data-fiche-bloc="acces"]').getAttribute('aria-expanded'), 'false')
})
