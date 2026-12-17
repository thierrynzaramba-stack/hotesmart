// tests/menages-sans-reservation-dom.test.js
// LE MÉNAGE SANS RÉSERVATION SUR LA PAGE MÉNAGES, DANS UN VRAI DOM
// (docs/specs/spec-menage-sans-reservation.md ; décisions de Thierry des
// 30 novembre et 1er décembre 2026).
//
// ⚠ ON EXÉCUTE LE VRAI SCRIPT DE LA PAGE (même harnais que
// tests/menages-mode-rang-dom) : ce qui compte est ce que le geste ENVOIE.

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
    globalThis.__c = { etat, ouvrirFiche, ouvrirCreation, boutonsLigne, renderFiche }
  `
  w.eval(`(async () => {${src}})()`)
  return { w, appels, fiche, equipe, __c: () => w.__c }
}


const HOTE_ID = 'hote-5d0b9c1e-0000-4000-8000-000000000042'
const ANNA = { id: 'p-anna', prenom: 'Anna' }
const REGINA = { id: 'p-regina', prenom: 'Régina' }

async function page () {
  const ctx = monter()
  // Après un geste réussi, la page relit et remet le badge de navigation à jour.
  ctx.w.HSNav = { render () {}, renderMenu () {} }
  await souffler(5)
  const c = ctx.__c()
  assert.ok(c, 'le script de la page s\'est exécuté')
  c.etat.biens = [{ id: LA_BULLE, name: 'La bulle' }, { id: CDV23, name: 'Cœur de vie 23' }]
  c.etat.prestataires = [REGINA, ANNA]
  c.etat.typesHote = ['controle', 'supplementaire', 'controle_qualite']
  return { ...ctx, c }
}
const posts = (ctx) => ctx.appels.filter(a => a.methode === 'POST')
const cliquer = async (el) => { el.dispatchEvent(new el.ownerDocument.defaultView.Event('click', { bubbles: true })); await souffler() }

const MENAGE_HOTE = (o = {}) => ({ propertyId: LA_BULLE, bookingId: HOTE_ID, date: iso(new Date(Date.now() + 3 * 86400000)),
  status: 'accepted', fait: false, porteur: { id: REGINA.id, prenom: 'Régina' }, proposeesA: [],
  hote: true, type: 'controle_qualite', note: 'Vérifier le jacuzzi', etapes: {}, ...o })

test('AJOUTER : le formulaire propose les logements, les personnes et les TYPES DU SERVEUR, dans son ordre', async () => {
  const { w, c } = await page()
  c.ouvrirCreation()
  const d = w.document
  assert.equal(d.querySelector('[data-bind="fiche"]').hidden, false, 'le volet s\'ouvre')
  assert.deepEqual([...d.querySelectorAll('[data-hote="bien"] option')].map(o => o.value), [LA_BULLE, CDV23])
  assert.deepEqual([...d.querySelectorAll('[data-hote="qui"] option')].map(o => o.value), ['', REGINA.id, ANNA.id],
    'aucune personne choisie d\'office : elle est obligatoire et se choisit')
  assert.deepEqual([...d.querySelectorAll('input[name="hote-type"]')].map(i => i.value),
    ['controle', 'supplementaire', 'controle_qualite'])
  const jour = d.querySelector('[data-hote="jour"]')
  assert.ok(jour.min, 'pas de jour passé')
})

test('AJOUTER : sans personne, rien ne part — et l\'écran le dit', async () => {
  const ctx = await page()
  ctx.c.ouvrirCreation()
  await cliquer(ctx.w.document.querySelector('[data-hote-creer]'))
  assert.equal(posts(ctx).length, 0)
  assert.match(ctx.w.document.querySelector('[data-hote-etat]').textContent, /hote_qui_obligatoire/)
})

test('AJOUTER : le geste envoie le bien, le jour, la personne, le type et la consigne', async () => {
  const ctx = await page()
  const d = ctx.w.document
  ctx.c.ouvrirCreation()
  d.querySelector('[data-hote="bien"]').value = CDV23
  d.querySelector('[data-hote="qui"]').value = ANNA.id
  d.querySelector('input[name="hote-type"][value="controle_qualite"]').checked = true
  d.querySelector('[data-hote="consigne"]').value = 'Vérifier le jacuzzi'
  await cliquer(d.querySelector('[data-hote-creer]'))
  const p = posts(ctx)
  assert.equal(p.length, 1)
  assert.equal(p[0].url, '/api/menages')
  const { departure_date: jour, cle, ...reste } = p[0].corps
  assert.deepEqual(reste, { action: 'creer_hote', property_id: CDV23,
    provider_id: ANNA.id, type: 'controle_qualite', consigne: 'Vérifier le jacuzzi' })
  assert.match(jour, /^\d{4}-\d{2}-\d{2}$/)
})

test('AJOUTER : sans personne dans l\'équipe, pas de formulaire qui ne peut qu\'échouer', async () => {
  const { w, c } = await page()
  c.etat.prestataires = []
  c.ouvrirCreation()
  assert.equal(w.document.querySelector('[data-hote-creer]'), null)
  assert.ok(w.document.querySelector('[data-bind="fiche-corps"] [data-i18n="menages.hote_personne_vide"]'))
})

test('FICHE d\'un ménage de l\'hôte : ni Proposer, ni Assigner, ni Personne — Modifier et Supprimer', async () => {
  const { w, c } = await page()
  c.ouvrirFiche(MENAGE_HOTE(), c.etat.biens[0])
  const d = w.document
  assert.equal(d.querySelector('[data-fiche-presta]'), null, 'les gestes d\'assignation ne sont pas rendus')
  assert.equal(d.querySelector('[data-mode="proposer"]'), null)
  assert.ok(d.querySelector('[data-hote-enregistrer]'))
  assert.ok(d.querySelector('[data-hote-supprimer]'))
  assert.ok(d.querySelector('[data-i18n="menages.hote_fiche"]'), 'la fiche dit d\'où il vient')
  assert.equal(d.querySelector('[data-hote="qui"]').value, REGINA.id, 'la porteuse est présélectionnée')
  assert.ok(d.querySelector('input[name="hote-type"][value="controle_qualite"]').checked)
  assert.ok(d.querySelector('#f-note'), 'la consigne reste la note de la fiche')
})

test('TÉMOIN : la fiche d\'un ménage de réservation garde ses gestes d\'assignation', async () => {
  const { w, c } = await page()
  c.ouvrirFiche(MENAGE_HOTE({ bookingId: 'b1', hote: false, type: null }), c.etat.biens[0])
  assert.ok(w.document.querySelector('[data-fiche-presta]'))
  assert.equal(w.document.querySelector('[data-fiche-hote]'), null)
})

test('MODIFIER : changer la personne et le jour envoie modifier_hote, avec l\'identité d\'avant', async () => {
  const ctx = await page()
  const d = ctx.w.document
  const m = MENAGE_HOTE()
  ctx.c.ouvrirFiche(m, ctx.c.etat.biens[0])
  d.querySelector('[data-hote="qui"]').value = ANNA.id
  const nouveau = iso(new Date(Date.now() + 6 * 86400000))
  d.querySelector('[data-hote="jour"]').value = nouveau
  await cliquer(d.querySelector('[data-hote-enregistrer]'))
  const p = posts(ctx).filter(x => x.corps.action === 'modifier_hote')
  assert.equal(p.length, 1)
  assert.equal(p[0].corps.booking_id, HOTE_ID)
  assert.equal(p[0].corps.departure_date, m.date, 'l\'identité d\'AVANT')
  assert.equal(p[0].corps.nouveau_jour, nouveau)
  assert.equal(p[0].corps.provider_id, ANNA.id)
})

test('MODIFIER : un ménage déjà fait ne propose pas de changer de jour', async () => {
  const { w, c } = await page()
  c.ouvrirFiche(MENAGE_HOTE({ fait: true }), c.etat.biens[0])
  assert.equal(w.document.querySelector('[data-hote="jour"]').disabled, true)
})

test('SUPPRIMER : en deux temps — le premier clic demande, le second supprime', async () => {
  const ctx = await page()
  ctx.c.ouvrirFiche(MENAGE_HOTE(), ctx.c.etat.biens[0])
  const sup = ctx.w.document.querySelector('[data-hote-supprimer]')
  await cliquer(sup)
  assert.equal(posts(ctx).length, 0, 'un clic égaré ne retire rien')
  assert.match(sup.textContent, /hote_supprimer_confirmer/)
  await cliquer(sup)
  const p = posts(ctx)
  assert.equal(p.length, 1)
  assert.deepEqual(p[0].corps, { action: 'supprimer_hote', property_id: LA_BULLE, booking_id: HOTE_ID,
    departure_date: MENAGE_HOTE().date })
})

test('LA BULLE : une ligne de ménage de l\'hôte n\'offre pas « Changer », elle ouvre sa fiche', async () => {
  const { c } = await page()
  const l = { type: 'non_termine', bienId: LA_BULLE, date: '2026-12-05', bookingId: HOTE_ID,
              qui: { id: REGINA.id, prenom: 'Régina' }, hote: true }
  const html = c.boutonsLigne(l)
  assert.ok(!html.includes('data-changer'))
  assert.ok(html.includes('data-modifier-hote'))
  const temoin = c.boutonsLigne({ ...l, bookingId: 'b1', hote: false })
  assert.ok(temoin.includes('data-changer'), 'le témoin garde « Changer »')
})

test('LE BOUTON « Ajouter un ménage » suit le droit `prestataires: write` (et le serveur le garde)', () => {
  assert.match(HTML, /ajouter\.hidden = !peutEcrire\('prestataires'\)/)
  assert.match(HTML, /data-bind="ajouter-menage" hidden/, 'masqué tant que le droit n\'est pas lu')
})

test('MODIFIER un ménage sans porteuse : aucune personne présélectionnée — « Enregistrer » ne le réattribue pas', async () => {
  // Review 1, constat 6 : le navigateur présélectionnait la PREMIÈRE personne.
  const ctx = await page()
  const d = ctx.w.document
  ctx.c.ouvrirFiche(MENAGE_HOTE({ porteur: null, status: 'orphaned' }), ctx.c.etat.biens[0])
  const qui = d.querySelector('[data-hote="qui"]')
  assert.equal(qui.value, '', 'rien de choisi à sa place')
  d.querySelector('input[name="hote-type"][value="controle"]').checked = true
  await cliquer(d.querySelector('[data-hote-enregistrer]'))
  const p = posts(ctx).filter(x => x.corps.action === 'modifier_hote')
  assert.equal(p.length, 1)
  assert.equal(p[0].corps.provider_id, undefined, 'l\'étiquette seule ne réattribue personne')
  assert.equal(p[0].corps.type, 'controle')
})

test('AJOUTER : la consigne n\'est proposée qu\'avec `menages: write` (le serveur refuse sans)', async () => {
  const ctx = await page()
  ctx.w.peutEcrire = (dom) => dom !== 'menages'
  ctx.c.ouvrirCreation()
  assert.equal(ctx.w.document.querySelector('[data-hote="consigne"]'), null)
  const d = ctx.w.document
  d.querySelector('[data-hote="qui"]').value = ANNA.id
  await cliquer(d.querySelector('[data-hote-creer]'))
  assert.equal(posts(ctx)[0].corps.consigne, '')
})

test('AJOUTER : la CLÉ tirée à l\'ouverture repart identique sur un second essai', async () => {
  // Review 1, constat 10 : un second clic après une réponse perdue ne doit pas
  // créer un second ménage — le serveur reconnaît la clé.
  const ctx = await page()
  let n = 0
  Object.defineProperty(ctx.w, 'crypto', { value: { randomUUID: () => `0f8e3a9c-1b2d-4c5e-8f70-00000000000${++n}` }, configurable: true })
  const d = ctx.w.document
  const fetchVrai = ctx.w.fetch
  let echoue = true
  ctx.w.fetch = async (url, opts) => {
    if (echoue && opts && opts.method === 'POST') { echoue = false; await fetchVrai(url, opts); return { ok: false, status: 504, json: async () => ({ error: 'Délai dépassé' }) } }
    return fetchVrai(url, opts)
  }
  ctx.c.ouvrirCreation()
  d.querySelector('[data-hote="qui"]').value = ANNA.id
  await cliquer(d.querySelector('[data-hote-creer]'))
  await cliquer(d.querySelector('[data-hote-creer]'))
  const cles = posts(ctx).filter(x => x.corps.action === 'creer_hote').map(x => x.corps.cle)
  assert.equal(cles.length, 2)
  assert.ok(cles[0], 'une clé part')
  assert.equal(cles[0], cles[1], 'la même clé, d\'un essai à l\'autre')
})
