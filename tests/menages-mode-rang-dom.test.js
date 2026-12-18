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

function monter ({ liaisons, equipe = [REGINA_R1], droits = 'write', equipeServeur = null } = {}) {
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
    if (String(url).startsWith('/api/menages?equipe=1')) {
      return { ok: true, status: 200, json: async () => ({ prestataires: equipeServeur || [], avec_avis: false }) }
    }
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
    globalThis.__c = { ouvrirConfig, brancherConfig, cfg, renderConfig, etat, htmlGestesAssignation,
                    marquerEquipeChargee: () => { equipeChargee = true } }
  `
  w.eval(`(async () => {${src}})()`)
  return { w, appels, fiche, equipe, __c: () => w.__c }
}

async function ouvrir (ctx, { equipeDejaLa = true } = {}) {
  await souffler(5)
  const c = ctx.__c()
  assert.ok(c, 'le script de la page s\'est exécuté')
  if (equipeDejaLa) { c.etat.equipe = ctx.equipe; c.marquerEquipeChargee() }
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
})

test('un bien D\'OFFICE n\'a pas d\'avertissement de renfort, même classé après une autre d\'office', async () => {
  // Lola est d'office en rang 1 sur Cœur de vie 23, Ana d'office en rang 2 :
  // l'avertissement de Q1 ne porte que sur le mode « avec validation ».
  const ctx = monter({
    liaisons: [{ property_id: CDV23, rang: 2, requires_ack: false, weekdays: null, active: true }],
    equipe: [{ id: 'p-lola', prenom: 'Lola', actif: true, confies: [{ bien: CDV23, office: true, rang: 1 }] }]
  })
  const w = ctx.w
  await ouvrir(ctx)
  assert.doesNotMatch(texteBien(w, CDV23), /av_renfort/)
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

test('une personne d\'office d\'un AUTRE bien, ou la prestataire elle-même, ne compte pas', async () => {
  const ctx = monter({
    liaisons: [{ property_id: LA_BULLE, rang: 2, requires_ack: true, weekdays: [0, 6], active: true }],
    equipe: [{ id: 'p-lola', prenom: 'Lola', actif: true, confies: [{ bien: CDV23, office: true, rang: 1 }] },
             // Un volet Équipe en retard d'un geste : elle-même, encore d'office ici.
             { id: PROFIL, prenom: 'Ana', actif: true, confies: [{ bien: LA_BULLE, office: true, rang: 1 }] }]
  })
  const w = ctx.w
  await ouvrir(ctx)
  assert.doesNotMatch(texteBien(w, LA_BULLE), /av_renfort/)
})

test('une personne d\'office DÉSACTIVÉE compte encore : le moteur la fait toujours porter', async () => {
  // Revue du lot : `chargerLiaisons` ne lit pas `profiles.active`, et désactiver
  // une personne ne coupe pas ses liaisons. Se taire ici ferait attendre à
  // l'hôte des propositions qui ne partiront pas.
  const ctx = monter({
    liaisons: [{ property_id: LA_BULLE, rang: 2, requires_ack: true, weekdays: [0, 6], active: true }],
    equipe: [{ ...REGINA_R1, actif: false }]
  })
  const w = ctx.w
  await ouvrir(ctx)
  assert.match(texteBien(w, LA_BULLE), /av_renfort_1/)
})

test('la personne d\'office doit couvrir TOUS ses jours : Régina en semaine ne tait pas Ana le week-end', async () => {
  const semaine = { ...REGINA_R1, confies: [{ bien: LA_BULLE, office: true, rang: 1, jours: [1, 2, 3, 4, 5] }] }
  const ctx = monter({
    liaisons: [{ property_id: LA_BULLE, rang: 2, requires_ack: true, weekdays: [0, 6], active: true }],
    equipe: [semaine]
  })
  await ouvrir(ctx)
  assert.doesNotMatch(texteBien(ctx.w, LA_BULLE), /av_renfort/)
  const tous = monter({
    liaisons: [{ property_id: LA_BULLE, rang: 2, requires_ack: true, weekdays: [1, 3], active: true }],
    equipe: [semaine]
  })
  await ouvrir(tous)
  assert.match(texteBien(tous.w, LA_BULLE), /av_renfort_1/, 'ses jours sont couverts : l\'avertissement reste')
})

test('« jours non réglés » passe avant : jamais deux avertissements contraires', async () => {
  // Configuration réelle de Lola sur La bulle : avec validation, aucun jour.
  const ctx = monter({
    liaisons: [{ property_id: LA_BULLE, rang: 2, requires_ack: true, weekdays: null, active: true }]
  })
  await ouvrir(ctx)
  const bloc = mode(ctx.w, LA_BULLE).closest('.men-cfg__bien')
  assert.ok(bloc.querySelector('[data-i18n="menages.equipe.config.av_a_regler"]'), 'l\'avertissement des jours est là')
  assert.equal(bloc.querySelector('[data-i18n^="menages.equipe.config.av_renfort"]'), null)
})

test('fiche ouverte AVANT le volet Équipe (lien direct) : l\'équipe est chargée, puis l\'avertissement paraît', async () => {
  const ctx = monter({
    liaisons: [{ property_id: LA_BULLE, rang: 2, requires_ack: true, weekdays: [0, 6], active: true }],
    equipeServeur: [REGINA_R1]
  })
  await ouvrir(ctx, { equipeDejaLa: false })
  await souffler()
  assert.ok(ctx.appels.some(a => a.url.startsWith('/api/menages?equipe=1')), 'l\'équipe est demandée')
  assert.match(texteBien(ctx.w, LA_BULLE), /av_renfort_1/)
})

test('en LECTURE seule, les deux menus sont désactivés et rien ne part', async () => {
  const ctx = monter({ droits: 'read', liaisons: [
    { property_id: CDV23, rang: 1, requires_ack: false, weekdays: null, active: true }
  ] })
  const w = ctx.w
  await ouvrir(ctx)
  assert.equal(mode(w, CDV23).disabled, true)
  assert.equal(rang(w, CDV23).disabled, true)
  assert.equal(mode(w, LA_BULLE).disabled, true)
  await choisir(rang(w, CDV23), 2)
  await choisir(mode(w, LA_BULLE), 'valid')
  assert.equal(dernierEnvoi(ctx), undefined)
})

test('retirer le DERNIER bien est refusé : rien ne part, le menu revient', async () => {
  // Un périmètre vide ne retire pas l'accès, il l'OUVRE à tous les biens.
  const ctx = monter()
  const w = ctx.w
  await ouvrir(ctx)
  await choisir(mode(w, CDV23), 'non')
  assert.equal(dernierEnvoi(ctx), undefined)
  assert.equal(mode(w, CDV23).value, 'office')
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

// ─── UN MÉNAGE PASSÉ NE SE PROPOSE PLUS (décision de Thierry, 30 novembre 2026) ──
// docs/specs/spec-menages-passes-et-annules.md §3.6 et §7. La fabrique des gestes
// sert la bulle ET la fiche : une seule vérification couvre les deux surfaces.
// Le serveur refuse aussi (tests/menages-reassignation.test.js) : ceci n'est que
// le confort de ne pas offrir un bouton qui échouerait.

function gestes (ctx, date) {
  const c = ctx.__c()
  c.etat.prestataires = [{ id: 'p-lola', prenom: 'Lola' }, { id: 'p-ana', prenom: 'Ana' }]
  const div = ctx.w.document.createElement('div')
  div.innerHTML = c.htmlGestesAssignation({ bienId: LA_BULLE, bookingId: 'b1', date,
                                            qui: { id: 'p-regina', prenom: 'Régina' } })
  return div
}
const decale = n => iso(new Date(Date.now() + n * 86400000))

test('PASSÉ : la fiche n’offre plus « Proposer » sur un ménage passé — « Assigner » reste, avec l’aide qui le dit', async () => {
  const ctx = monter()
  await souffler(5)
  const div = gestes(ctx, decale(-3))
  assert.equal(div.querySelectorAll('[data-mode="proposer"]').length, 0)
  assert.equal(div.querySelectorAll('[data-mode="assigner"]').length, 2, 'une par prestataire')
  assert.match(div.textContent, /menages\.passe_assigner/)
  assert.ok(div.querySelector('[data-personne]'), '« Personne » reste possible')
})

test('PASSÉ : un ménage À VENIR garde ses deux gestes', async () => {
  const ctx = monter()
  await souffler(5)
  const div = gestes(ctx, decale(3))
  assert.equal(div.querySelectorAll('[data-mode="proposer"]').length, 2)
  assert.equal(div.querySelectorAll('[data-mode="assigner"]').length, 2)
  assert.doesNotMatch(div.textContent, /passe_assigner/)
})

test('PASSÉ : « Retirer la proposition » reste offert sur un ménage passé qui en porte une (inventaire §7)', async () => {
  // Une proposition posée avant ce lot peut encore courir sur un ménage d'hier :
  // l'hôte doit pouvoir la retirer.
  const ctx = monter()
  await souffler(5)
  const c = ctx.__c()
  c.etat.prestataires = [{ id: 'p-lola', prenom: 'Lola' }]
  const div = ctx.w.document.createElement('div')
  div.innerHTML = c.htmlGestesAssignation({ bienId: LA_BULLE, bookingId: 'b1', date: decale(-1),
                                            qui: { id: 'p-regina', prenom: 'Régina' }, proposeesA: ['p-lola'] })
  assert.ok(div.querySelector('[data-retirer-offre]'))
  assert.equal(div.querySelectorAll('[data-mode="proposer"]').length, 0)
})

// ─── Dette 207 : le titre des mois du calendrier de la fenêtre ───────────────
// Le CSS `text-transform: capitalize` mettait une majuscule à CHAQUE mot :
// l'espagnol écrit « diciembre de 2026 », et l'écran affichait « Diciembre De
// 2026 ». jsdom n'applique pas le CSS : on lit le texte que la page écrit, et
// tests/titres-de-mois.test.js refuse la règle dans les feuilles.
test('DETTE 207 : le titre d un mois prend une seule majuscule, en tête — « Diciembre de 2026 », jamais « Diciembre De 2026 »', async () => {
  const joursDe = (m, nb) => Array.from({ length: nb }, (_, i) =>
    ({ date: `${m}-${String(i + 1).padStart(2, '0')}`, dispo: i % 2 === 0, conge: null, exception: false }))
  for (const [langue, attendus] of [['fr', ['Décembre 2026', 'Janvier 2027']], ['en', ['December 2026', 'January 2027']],
    ['es', ['Diciembre de 2026', 'Enero de 2027']]]) {
    const ctx = monter()
    const fetchPage = ctx.w.fetch
    ctx.w.fetch = async (url, opts) => String(url).startsWith('/api/disponibilites?')
      ? { ok: true, status: 200, json: async () => ({ regles: [], exceptions: [], conges: [], visibilite: null,
          jours: [...joursDe('2026-12', 31), ...joursDe('2027-01', 31)] }) }
      : fetchPage(url, opts)
    ctx.w.I18n.lang = langue
    await ouvrir(ctx)
    const titres = [...ctx.w.document.querySelectorAll('.men-cfg__moisNom')].map(e => e.textContent)
    assert.deepEqual(titres, attendus, langue)
  }
})
