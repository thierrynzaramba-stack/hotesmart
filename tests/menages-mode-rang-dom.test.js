// tests/menages-mode-rang-dom.test.js
// LE MODE ET LE RANG, DEUX MENUS PAR BIEN, DANS UN VRAI DOM
// (docs/specs/spec-menages-mode-et-rang.md, décisions de Thierry du 29 novembre 2026).
//
// ⚠ ON EXÉCUTE LE VRAI SCRIPT DE LA PAGE, comme tests/menages-fiche-regles-dom :
// ce qui compte est ce que le geste ENVOIE, et ce que la fiche dit ensuite.
// ⚠ Le double du serveur APPLIQUE les liaisons reçues : un double qui répondrait
// « ok » sans rien changer ne verrait pas qu'un second geste écrase le premier.

const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { JSDOM } = require('jsdom')

const HTML = fs.readFileSync(path.join(__dirname, '..', 'pages', 'menages.html'), 'utf8')
const PROFIL = 'p-ana'
const LA_BULLE = '209413'
const CDV23 = '169567'
const iso = d => d.toISOString().slice(0, 10)
const souffler = async (n = 30) => { for (let i = 0; i < n; i++) await new Promise(r => setImmediate(r)) }

function chargerShared (w, fichier, noms) {
  const src = fs.readFileSync(path.join(__dirname, '..', 'shared', fichier), 'utf8')
    .replace(/^export /gm, '')
  w.eval(`(() => {${src}\n${noms.map(n => `globalThis.${n} = ${n}`).join(';')}})()`)
}

// L'équipe telle que `/api/menages?equipe=1` la rend (`confies`, ajouté par ce lot).
const REGINA_R1 = { id: 'p-regina', prenom: 'Régina', actif: true,
                    confies: [{ bien: LA_BULLE, office: true, rang: 1 }] }

function monter ({ liaisons, equipe = [REGINA_R1], droits = 'write' } = {}) {
  const dom = new JSDOM(HTML, { runScripts: 'outside-only',
                                url: 'https://hotesmart.vercel.app/menages' })
  const w = dom.window
  const appels = []
  const fiche = {
    personne: { id: PROFIL, prenom: 'Ana', nom: 'M.', tel: null, email: null,
                self_availability: true, vue_le: null },
    biens: [{ id: LA_BULLE, nom: 'La bulle' }, { id: CDV23, nom: 'Cœur de vie 23' }],
    liaisons: (liaisons || [{ property_id: CDV23, rang: 1, requires_ack: false, weekdays: null, active: true }])
      .map(l => ({ ...l })),
    droits: { prestataires: droits, equipe: droits, avis: 'none', perimetre_complet: true }
  }

  w.fetch = async (url, opts = {}) => {
    const corps = opts.body ? JSON.parse(opts.body) : null
    appels.push({ url: String(url), methode: opts.method || 'GET', corps })
    if (String(url).startsWith('/api/menages?presta=')) {
      return { ok: true, status: 200, json: async () => JSON.parse(JSON.stringify(fiche)) }
    }
    if (String(url) === '/api/menages' && corps && corps.action === 'liaisons') {
      // Ce que fait `ecrireLiaisons` : la liste reçue REMPLACE les actives.
      const recues = new Map(corps.liaisons.map(l => [String(l.property_id), l]))
      for (const l of fiche.liaisons) if (!recues.has(String(l.property_id))) l.active = false
      for (const [ref, l] of recues) {
        const avant = fiche.liaisons.find(x => String(x.property_id) === ref)
        const jours = l.weekdays === undefined || l.weekdays === null ? (avant ? avant.weekdays : null) : l.weekdays
        const ligne = { property_id: ref, rang: l.rang, requires_ack: l.requires_ack !== false,
                        weekdays: jours, active: true }
        if (avant) Object.assign(avant, ligne); else fiche.liaisons.push(ligne)
      }
      return { ok: true, status: 200, json: async () => ({ success: true }) }
    }
    if (String(url).startsWith('/api/disponibilites?')) {
      return { ok: true, status: 200, json: async () => ({
        regles: [], exceptions: [], conges: [], jours: [], visibilite: null }) }
    }
    return { ok: true, status: 200, json: async () => ({ success: true }) }
  }

  // ─── Les imports de la page, remplacés par des doubles ────────────────────
  w.requireAuth = async () => ({ access_token: 'jwt' })
  w.getUser = async () => ({ id: 'compte-1', email: 'h@ex.fr' })
  w.signOut = async () => {}
  w.initErrorHandler = () => {}
  w.logger = { error () {}, warn () {}, info () {}, debug () {} }
  w.escapeHtml = s => String(s === null || s === undefined ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;')
  // ⚠ LES ALIAS COMPTENT : la page importe `escapeHtml as esc` et
  // `classesWE as classesWEDuJour`. C'est le nom LOCAL que le script utilise.
  w.esc = w.escapeHtml
  w.classesWEDuJour = () => ''
  w.compteCourant = () => null
  w.peutLire = () => true
  w.peutEcrire = () => true
  w.estTitulaire = () => true
  w.comptes = () => []
  w.basculerVers = async () => {}
  w.enteteCompte = () => ({})
  w.toISO = d => iso(new Date(d))
  w.couleurDe = () => '#888'
  w.bandeJoursHtml = () => ''
  w.classesWE = () => ''
  w.lignesATraiter = () => []
  w.nonVuPar = () => null
  w.limiteDeLImminence = (d) => iso(new Date(Date.parse(d + 'T12:00:00Z') + 30 * 86400000))
  // ⚠ CE MODULE-LÀ EST LE VRAI, pas un double. Il décide de l'état affiché en
  // haut de la fiche ; un stub le rendrait toujours « ok » et masquerait une
  // exception au premier rendu — c'est-à-dire exactement ce que ces tests
  // doivent pouvoir voir.
  chargerShared(w, 'presta-etat.js',
    ['etatDeLaPrestataire', 'defautDeLaLiaison', 'joursAffiches', 'joursApresClic', 'gesteDuJour'])
  w.hsBus = { demander: async () => null, publier () {}, ecouter () {} }
  w.brancherReordonnancement = () => {}
  w.renderSidebar = async () => {}
  w.supabase = {
    auth: { getSession: async () => ({ data: { session: { access_token: 'jwt' } } }) },
    from () { const q = { select: () => q, eq: () => q, order: () => q, limit: () => q,
                          maybeSingle: async () => ({ data: null, error: null }),
                          then: ok => ok({ data: [], error: null }) }; return q }
  }
  // ⚠ L'i18n REND SA CLÉ, et c'est voulu : ces tests jugent des GESTES, pas des
  // phrases. Les phrases sont tenues par `tests/i18n-*` et par i18n-check.
  w.I18n = { lang: 'fr', apply () {}, t: (k, v) => k + (v ? ' ' + JSON.stringify(v) : '') }

  let src = /<script type="module">([\s\S]*?)<\/script>/.exec(HTML)[1]
    .replace(/^\s*import\s+[\s\S]*?from\s*'[^']*'\s*$/gm, '')
    .replace(/^\s*init\(\)[\s\S]*?$/gm, '')
  src += `
    globalThis.__c = { ouvrirConfig, brancherConfig, cfg, renderConfig, etat }
  `
  w.eval(`(async () => {${src}})()`)
  return { w, appels, fiche, equipe, __c: () => w.__c }
}

async function ouvrir (ctx) {
  await souffler(5)
  const c = ctx.__c()
  assert.ok(c, 'le script de la page s\'est exécuté')
  c.etat.equipe = ctx.equipe
  c.brancherConfig()
  await c.ouvrirConfig(PROFIL)
  await souffler()
  return c
}

const mode = (w, bien) => w.document.querySelector(`[data-cfg-mode="${bien}"]`)
const rang = (w, bien) => w.document.querySelector(`[data-cfg-rang="${bien}"]`)
const choisir = async (el, v) => {
  el.value = String(v)
  el.dispatchEvent(new el.ownerDocument.defaultView.Event('change', { bubbles: true }))
  await souffler()
}
const dernierEnvoi = (ctx) => ctx.appels.filter(a => a.corps && a.corps.action === 'liaisons').pop()
const ligneDe = (env, bien) => env.corps.liaisons.find(l => String(l.property_id) === bien)
const texteBien = (w, bien) => mode(w, bien).closest('.men-cfg__bien').textContent

// ─── Deux menus, toutes les combinaisons ────────────────────────────────────

test('chaque bien a son MODE, et son RANG quand il est confié — plus d\'option « Tel quel »', async () => {
  const ctx = monter()
  const w = ctx.w
  await ouvrir(ctx)
  assert.equal(mode(w, CDV23).value, 'office')
  assert.equal(rang(w, CDV23).value, '1')
  assert.equal(mode(w, LA_BULLE).value, 'non')
  assert.equal(rang(w, LA_BULLE), null, 'pas de rang pour un bien non confié')
  assert.deepEqual([...mode(w, LA_BULLE).options].map(o => o.value), ['non', 'office', 'valid'])
  assert.deepEqual([...rang(w, CDV23).options].map(o => o.value), ['1', '2', '3'])
  assert.equal(w.document.querySelector('option[value="autre"]'), null)
})

test('« d\'office, rang 2 » — le réglage d\'Ana, impossible avant ce lot — se fait en deux gestes', async () => {
  const ctx = monter()
  const w = ctx.w
  await ouvrir(ctx)
  await choisir(mode(w, LA_BULLE), 'office')
  let env = dernierEnvoi(ctx)
  assert.deepEqual(ligneDe(env, LA_BULLE), { property_id: LA_BULLE, rang: 1, requires_ack: false, weekdays: null },
    'un bien confié à l\'instant part en rang 1')
  assert.deepEqual(ligneDe(env, CDV23), { property_id: CDV23, rang: 1, requires_ack: false, weekdays: null },
    'l\'autre bien part tel qu\'il est')
  assert.ok(rang(w, LA_BULLE), 'le rang apparaît une fois le bien confié')
  await choisir(rang(w, LA_BULLE), 2)
  env = dernierEnvoi(ctx)
  assert.deepEqual(ligneDe(env, LA_BULLE), { property_id: LA_BULLE, rang: 2, requires_ack: false, weekdays: null })
  assert.equal(mode(w, LA_BULLE).value, 'office')
  assert.equal(rang(w, LA_BULLE).value, '2')
})

test('changer de MODE garde le RANG, et changer de RANG garde le MODE', async () => {
  const ctx = monter({ liaisons: [
    { property_id: CDV23, rang: 1, requires_ack: false, weekdays: null, active: true },
    { property_id: LA_BULLE, rang: 3, requires_ack: true, weekdays: [0, 6], active: true }
  ] })
  const w = ctx.w
  await ouvrir(ctx)
  await choisir(mode(w, LA_BULLE), 'office')
  assert.deepEqual(ligneDe(dernierEnvoi(ctx), LA_BULLE),
    { property_id: LA_BULLE, rang: 3, requires_ack: false, weekdays: [0, 6] })
  await choisir(mode(w, LA_BULLE), 'valid')
  assert.deepEqual(ligneDe(dernierEnvoi(ctx), LA_BULLE),
    { property_id: LA_BULLE, rang: 3, requires_ack: true, weekdays: [0, 6] })
  await choisir(rang(w, LA_BULLE), 1)
  assert.deepEqual(ligneDe(dernierEnvoi(ctx), LA_BULLE),
    { property_id: LA_BULLE, rang: 1, requires_ack: true, weekdays: [0, 6] })
})

test('« Ne pas lui confier » retire le bien de l\'envoi', async () => {
  const ctx = monter({ liaisons: [
    { property_id: CDV23, rang: 1, requires_ack: false, weekdays: null, active: true },
    { property_id: LA_BULLE, rang: 2, requires_ack: true, weekdays: [1], active: true }
  ] })
  const w = ctx.w
  await ouvrir(ctx)
  await choisir(mode(w, LA_BULLE), 'non')
  const env = dernierEnvoi(ctx)
  assert.equal(ligneDe(env, LA_BULLE), undefined)
  assert.ok(ligneDe(env, CDV23))
})

test('un rang hors de 1-3, posé ailleurs, s\'affiche TEL QUEL et n\'est pas réécrit', async () => {
  const ctx = monter({ liaisons: [
    { property_id: CDV23, rang: 5, requires_ack: false, weekdays: null, active: true }
  ] })
  const w = ctx.w
  await ouvrir(ctx)
  assert.equal(rang(w, CDV23).value, '5')
  await choisir(mode(w, LA_BULLE), 'valid')
  assert.equal(ligneDe(dernierEnvoi(ctx), CDV23).rang, 5, 'le geste sur un autre bien ne l\'efface pas')
})

// ─── Q1 : l'avertissement du renfort ────────────────────────────────────────

test('avec validation, classée APRÈS une personne d\'office : « sollicitée que les jours où Régina est absente »', async () => {
  const ctx = monter({ liaisons: [
    { property_id: CDV23, rang: 1, requires_ack: false, weekdays: null, active: true },
    { property_id: LA_BULLE, rang: 2, requires_ack: true, weekdays: [0, 1, 2, 3, 4, 5, 6], active: true }
  ] })
  const w = ctx.w
  await ouvrir(ctx)
  const txt = texteBien(w, LA_BULLE)
  assert.match(txt, /av_renfort_1/)
  assert.match(txt, /Régina/)
  assert.doesNotMatch(texteBien(w, CDV23), /av_renfort/, 'un bien d\'office n\'a pas d\'avertissement de renfort')
})

test('à RANG ÉGAL, d\'office gagne : l\'avertissement le dit aussi', async () => {
  const ctx = monter({ liaisons: [
    { property_id: LA_BULLE, rang: 1, requires_ack: true, weekdays: [0, 6], active: true }
  ] })
  const w = ctx.w
  await ouvrir(ctx)
  assert.match(texteBien(w, LA_BULLE), /av_renfort_1/)
})

test('classée AVANT la personne d\'office : pas d\'avertissement, elle est sollicitée à côté', async () => {
  const ctx = monter({
    liaisons: [{ property_id: LA_BULLE, rang: 1, requires_ack: true, weekdays: [0, 6], active: true }],
    equipe: [{ ...REGINA_R1, confies: [{ bien: LA_BULLE, office: true, rang: 2 }] }]
  })
  const w = ctx.w
  await ouvrir(ctx)
  assert.doesNotMatch(texteBien(w, LA_BULLE), /av_renfort/)
})

test('plusieurs personnes d\'office avant elle : leurs noms, au pluriel', async () => {
  const ctx = monter({
    liaisons: [{ property_id: LA_BULLE, rang: 3, requires_ack: true, weekdays: [0, 6], active: true }],
    equipe: [REGINA_R1, { id: 'p-lola', prenom: 'Lola', actif: true,
                          confies: [{ bien: LA_BULLE, office: true, rang: 2 }] }]
  })
  const w = ctx.w
  await ouvrir(ctx)
  const txt = texteBien(w, LA_BULLE)
  assert.match(txt, /av_renfort_n/)
  assert.match(txt, /Régina/)
  assert.match(txt, /Lola/)
})

test('une personne d\'office DÉSACTIVÉE, ou d\'un autre bien, ne compte pas', async () => {
  const ctx = monter({
    liaisons: [{ property_id: LA_BULLE, rang: 2, requires_ack: true, weekdays: [0, 6], active: true }],
    equipe: [{ ...REGINA_R1, actif: false },
             { id: 'p-lola', prenom: 'Lola', actif: true, confies: [{ bien: CDV23, office: true, rang: 1 }] }]
  })
  const w = ctx.w
  await ouvrir(ctx)
  assert.doesNotMatch(texteBien(w, LA_BULLE), /av_renfort/)
})

test('volet Équipe illisible (panne) : on ne dit RIEN plutôt que d\'inventer', async () => {
  const ctx = monter({
    liaisons: [{ property_id: LA_BULLE, rang: 2, requires_ack: true, weekdays: [0, 6], active: true }],
    equipe: null
  })
  const w = ctx.w
  await ouvrir(ctx)
  assert.doesNotMatch(texteBien(w, LA_BULLE), /av_renfort/)
})
