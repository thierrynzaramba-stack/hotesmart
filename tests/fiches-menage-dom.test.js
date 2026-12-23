// tests/fiches-menage-dom.test.js
// Le volet « Fiche ménage » de la page Ménages (spec fiches-menage §3.2),
// monté dans jsdom avec le VRAI script de la page — même banc que
// tests/menages-sans-reservation-dom.test.js.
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
const FICHE = { ok: true, bien: LA_BULLE, rubriques: {
  acces: { texte: 'Porte vitrée à droite', maj_le: '2026-12-20T10:00:00Z', photos: [{ id: 'ph1', legende: 'Porte', url: 'https://s/1' }] },
  deroule: { texte: '', maj_le: null, photos: [] },
  equipements: { texte: '', maj_le: null, photos: [] },
  mise_en_place: { texte: 'Le lit fait', maj_le: null, photos: [] } } }

function chargerShared (w, fichier, noms) {
  const src = fs.readFileSync(path.join(__dirname, '..', 'shared', fichier), 'utf8')
    .replace(/^export /gm, '')
  w.eval(`(() => {${src}\n${noms.map(n => `globalThis.${n} = ${n}`).join(';')}})()`)
}

// L'équipe telle que `/api/menages?equipe=1` la rend (`confies`, ajouté par ce lot).
const REGINA_R1 = { id: 'p-regina', prenom: 'Régina', actif: true,
                    confies: [{ bien: LA_BULLE, office: true, rang: 1 }] }

function monter ({ liaisons, equipe = [REGINA_R1], droits = 'write', equipeServeur = null, ficheServeur = FICHE, lecturesEnPanne = false, lectureRefusee = false, ecrituresEnPanne = false, ecritureRetenue = null, ecrire = true } = {}) {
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
    if (String(url).startsWith('/api/menages?action=fiche')) {
      if (lecturesEnPanne) return { ok: false, status: 503, json: async () => ({ error: 'Service temporairement indisponible' }) }
      if (lectureRefusee) return { ok: false, status: 403, json: async () => ({ error: 'Logement hors de votre périmètre' }) }
      return { ok: true, status: 200, json: async () => JSON.parse(JSON.stringify(ficheServeur)) }
    }
    if (String(url) === '/api/menages' && corps && corps.action === 'fiche_photo') {
      return { ok: true, status: 200, json: async () => ({ ok: true, photo: { id: 'ph9', legende: corps.legende || '', url: 'https://s/9' } }) }
    }
    if (String(url) === '/api/menages' && corps && corps.action === 'fiche_texte') {
      // Une réponse RETENUE : le test décide quand elle arrive (et si elle échoue).
      if (ecritureRetenue) await ecritureRetenue.promesse
      if (ecrituresEnPanne) return { ok: false, status: 503, json: async () => ({ error: 'x' }) }
      return { ok: true, status: 200, json: async () => ({ ok: true, texte: corps.texte, maj_le: '2026-12-22T22:00:00Z' }) }
    }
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
  w.peutEcrire = (d) => d === 'menages' ? ecrire : true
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
  w.PhotoRefusee = class PhotoRefusee extends Error { constructor (c) { super(c); this.code = c } }
  w.preparerJpeg = async () => new w.Blob(['x'], { type: 'image/jpeg' })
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
    globalThis.__c = { etat, fiches, ouvrirFiches, fermerFiches, brancherFiches, renderFiches }
  `
  w.eval(`(async () => {${src}})()`)
  return { w, appels, fiche, equipe, __c: () => w.__c }
}



async function page (o = {}) {
  const ctx = monter(o)
  ctx.w.HSNav = { render () {}, renderMenu () {} }
  await souffler(5)
  const c = ctx.__c()
  assert.ok(c, 'le script de la page s\'est exécuté')
  c.etat.biens = [{ id: LA_BULLE, name: 'La bulle' }, { id: CDV23, name: 'Cœur de vie 23' }]
  c.brancherFiches()
  return { ...ctx, c, d: ctx.w.document }
}
const cliquer = async (el) => { el.dispatchEvent(new el.ownerDocument.defaultView.Event('click', { bubbles: true })); await souffler() }
const taper = async (el, v) => { el.value = v; el.dispatchEvent(new el.ownerDocument.defaultView.Event('input', { bubbles: true })); await souffler() }
const posts = (ctx) => ctx.appels.filter(a => a.methode === 'POST')

function retenue () { let lacher; const promesse = new Promise(r => { lacher = r }); return { promesse, lacher } }

// ⚠ « RIEN AU CHARGEMENT » N'EST PAS PROUVÉ ICI (constat T2 de la review) :
// le banc retire `init()`, donc le chargement de la page n'y tourne pas. La
// garantie vient de la lecture : `chargerFiche` n'a que des appelants de geste
// (ouverture du volet, changement de logement, « Réessayer », « Quitter »).
test('LA FICHE N’EST LUE QUE SUR UN GESTE : aucun appel de `chargerFiche` hors du volet', () => {
  const appelants = [...HTML.matchAll(/chargerFiche\(/g)].map(m => {
    const avant = HTML.slice(0, m.index)
    const f = [...avant.matchAll(/\n(?:async )?function (\w+)|\n  (vol|sel|document)\.addEventListener/g)].pop()
    return f ? (f[1] || f[2]) : '?'
  })
  for (const a of appelants) assert.ok(['chargerFiche', 'ouvrirFiches', 'brancherFiches', 'vol', 'sel'].includes(a), 'appelant inattendu : ' + a)
})

test('OUVRIR : le volet lit la fiche du PREMIER logement, À L’OUVERTURE seulement', async () => {
  const ctx = await page()
  await cliquer(ctx.d.querySelector('[data-bind="ouvrir-fiches"]'))
  assert.equal(ctx.d.querySelector('[data-bind="fiches"]').hidden, false)
  const lus = ctx.appels.filter(a => a.url.includes('action=fiche'))
  assert.deepEqual(lus.map(a => a.url), ['/api/menages?action=fiche&bien=' + LA_BULLE])
  const blocs = [...ctx.d.querySelectorAll('[data-fb-ouvrir]')].map(b => b.dataset.fbOuvrir)
  assert.deepEqual(blocs, ['acces', 'deroule', 'equipements', 'mise_en_place'])
  assert.equal(ctx.d.querySelector('[data-fb-texte="acces"]').value, 'Porte vitrée à droite')
  assert.ok(ctx.d.querySelector('[data-fb-retirer="ph1"]'), 'la photo et son retrait')
  assert.match(ctx.d.querySelector('[data-bind="fiches-corps"]').textContent, /menages\.fiches\.pas_de_code/)
  assert.match(ctx.d.querySelector('[data-fb-ouvrir="equipements"]').textContent, /menages\.fiches\.a_remplir/, 'un bloc vide dit « À remplir »')
})

test('ENREGISTRER : éteint tant que rien n’a changé ; le texte tapé part, sur le bon logement et le bon bloc', async () => {
  const ctx = await page()
  await cliquer(ctx.d.querySelector('[data-bind="ouvrir-fiches"]'))
  const bouton = () => ctx.d.querySelector('[data-fb-enregistrer="acces"]')
  assert.equal(bouton().disabled, true)
  await taper(ctx.d.querySelector('[data-fb-texte="acces"]'), 'Clés dans la boîte grise')
  assert.equal(bouton().disabled, false)
  await cliquer(bouton())
  const p = posts(ctx)
  assert.deepEqual(p.map(x => x.corps), [{ action: 'fiche_texte', property_id: LA_BULLE, rubrique: 'acces', texte: 'Clés dans la boîte grise' }])
  assert.equal(ctx.c.fiches.rubriques.acces.texte, 'Clés dans la boîte grise')
  assert.equal(Object.keys(ctx.c.fiches.brouillons).length, 0)
})

test('UN ÉCHEC NE PERD RIEN : le texte tapé reste, et l’écran le dit', async () => {
  const ctx = await page({ ecrituresEnPanne: true })
  await cliquer(ctx.d.querySelector('[data-bind="ouvrir-fiches"]'))
  await taper(ctx.d.querySelector('[data-fb-texte="acces"]'), 'Nouveau texte')
  await cliquer(ctx.d.querySelector('[data-fb-enregistrer="acces"]'))
  assert.equal(ctx.d.querySelector('[data-fb-texte="acces"]').value, 'Nouveau texte')
  assert.match(ctx.d.querySelector('.men-fb__err').textContent, /menages\.fiches\.erreur/)
})

test('FERMER OU CHANGER DE LOGEMENT avec un texte non enregistré : on demande d’abord, rien n’est relu', async () => {
  const ctx = await page()
  await cliquer(ctx.d.querySelector('[data-bind="ouvrir-fiches"]'))
  await taper(ctx.d.querySelector('[data-fb-texte="acces"]'), 'Pas encore enregistré')
  const sel = ctx.d.querySelector('[data-fb-bien]')
  sel.value = CDV23
  sel.dispatchEvent(new ctx.w.Event('change', { bubbles: true })); await souffler()
  assert.equal(ctx.appels.filter(a => a.url.includes('action=fiche')).length, 1, 'aucune lecture du second logement')
  assert.ok(ctx.d.querySelector('[data-fb-quitter]'), 'la barre « quitter sans enregistrer »')
  await cliquer(ctx.d.querySelector('[data-bind="fermer-fiches"]'))
  assert.equal(ctx.d.querySelector('[data-bind="fiches"]').hidden, false, 'le volet reste ouvert')
  await cliquer(ctx.d.querySelector('[data-fb-quitter]'))
  assert.equal(ctx.d.querySelector('[data-bind="fiches"]').hidden, true)
})

test('UNE PANNE N’EST PAS UNE FICHE VIDE : message et « Réessayer », aucun bloc à remplir', async () => {
  const ctx = await page({ lecturesEnPanne: true })
  await cliquer(ctx.d.querySelector('[data-bind="ouvrir-fiches"]'))
  assert.equal(ctx.d.querySelectorAll('[data-fb-ouvrir]').length, 0)
  assert.ok(ctx.d.querySelector('[data-fb-relire]'))
  assert.match(ctx.d.querySelector('[data-bind="fiches-corps"]').textContent, /menages\.fiches\.erreur_lecture/)
})

test('RETIRER UNE PHOTO : deux touchers, jamais un seul', async () => {
  const ctx = await page()
  await cliquer(ctx.d.querySelector('[data-bind="ouvrir-fiches"]'))
  await cliquer(ctx.d.querySelector('[data-fb-retirer="ph1"]'))
  assert.equal(posts(ctx).length, 0, 'le premier toucher arme seulement')
  assert.match(ctx.d.querySelector('[data-fb-retirer="ph1"]').textContent, /retirer_confirmer/)
  await cliquer(ctx.d.querySelector('[data-fb-retirer="ph1"]'))
  assert.deepEqual(posts(ctx).map(p => p.corps), [{ action: 'fiche_photo_retirer', property_id: LA_BULLE, photo_id: 'ph1' }])
})

test('SANS LE DROIT D’ÉCRIRE : la fiche se lit, sans « Enregistrer », sans ajout ni retrait de photo', async () => {
  const ctx = await page({ ecrire: false })
  await cliquer(ctx.d.querySelector('[data-bind="ouvrir-fiches"]'))
  assert.equal(ctx.d.querySelector('[data-fb-texte="acces"]').readOnly, true)
  assert.equal(ctx.d.querySelector('[data-fb-enregistrer]'), null)
  assert.equal(ctx.d.querySelector('[data-fb-ajouter]'), null)
  assert.equal(ctx.d.querySelector('[data-fb-retirer]'), null)
})

test('CE QUI EST TAPÉ PENDANT L’ENVOI RESTE (constat C3) : le brouillon plus récent n’est pas effacé', async () => {
  const r = retenue()
  const ctx = await page({ ecritureRetenue: r })
  await cliquer(ctx.d.querySelector('[data-bind="ouvrir-fiches"]'))
  await taper(ctx.d.querySelector('[data-fb-texte="acces"]'), 'Version 1')
  await cliquer(ctx.d.querySelector('[data-fb-enregistrer="acces"]'))
  await taper(ctx.d.querySelector('[data-fb-texte="acces"]'), 'Version 2, tapée pendant l’envoi')
  r.lacher(); await souffler()
  assert.equal(ctx.c.fiches.rubriques.acces.texte, 'Version 1', 'le serveur a reçu la version 1')
  assert.equal(ctx.c.fiches.brouillons.acces, 'Version 2, tapée pendant l’envoi')
  assert.equal(ctx.d.querySelector('[data-fb-texte="acces"]').value, 'Version 2, tapée pendant l’envoi')
  assert.equal(ctx.d.querySelector('[data-fb-enregistrer="acces"]').disabled, false, 'la version 2 reste à enregistrer')
})

test('PENDANT UN ENVOI, ON NE CHANGE PAS DE LOGEMENT (constat C4) : le sélecteur est éteint', async () => {
  const r = retenue()
  const ctx = await page({ ecritureRetenue: r })
  await cliquer(ctx.d.querySelector('[data-bind="ouvrir-fiches"]'))
  await taper(ctx.d.querySelector('[data-fb-texte="acces"]'), 'x')
  await cliquer(ctx.d.querySelector('[data-fb-enregistrer="acces"]'))
  assert.equal(ctx.d.querySelector('[data-fb-bien]').disabled, true)
  r.lacher(); await souffler()
  assert.equal(ctx.d.querySelector('[data-fb-bien]').disabled, false)
})

test('UN REFUS N’EST PAS UNE PANNE : le message le dit, sans « Réessayer »', async () => {
  const ctx = await page({ lectureRefusee: true })
  await cliquer(ctx.d.querySelector('[data-bind="ouvrir-fiches"]'))
  assert.match(ctx.d.querySelector('[data-bind="fiches-corps"]').textContent, /menages\.fiches\.refus_lecture/)
  assert.equal(ctx.d.querySelector('[data-fb-relire]'), null)
  assert.equal(ctx.d.querySelectorAll('[data-fb-ouvrir]').length, 0)
})

test('« QUITTER SANS ENREGISTRER » APRÈS UN CHANGEMENT DE LOGEMENT mène au logement demandé, volet ouvert', async () => {
  const ctx = await page()
  await cliquer(ctx.d.querySelector('[data-bind="ouvrir-fiches"]'))
  await taper(ctx.d.querySelector('[data-fb-texte="acces"]'), 'Abandonné')
  const sel = ctx.d.querySelector('[data-fb-bien]')
  sel.value = CDV23
  sel.dispatchEvent(new ctx.w.Event('change', { bubbles: true })); await souffler()
  await cliquer(ctx.d.querySelector('[data-fb-quitter]'))
  assert.equal(ctx.d.querySelector('[data-bind="fiches"]').hidden, false)
  const lus = ctx.appels.filter(a => a.url.includes('action=fiche')).map(a => a.url)
  assert.deepEqual(lus, ['/api/menages?action=fiche&bien=' + LA_BULLE, '/api/menages?action=fiche&bien=' + CDV23])
  assert.equal(ctx.d.querySelector('[data-fb-bien]').value, CDV23)
  assert.equal(Object.keys(ctx.c.fiches.brouillons).length, 0, 'le brouillon abandonné ne suit pas')
})

test('UN TEXTE PIÉGÉ RESTE DU TEXTE (constat T5) : ni balise ni script dans le volet de l’hôte', async () => {
  const piege = '</textarea><img src=x onerror="globalThis.__pwn=1"><b>gras</b>'
  const ficheServeur = JSON.parse(JSON.stringify(FICHE))
  ficheServeur.rubriques.acces.texte = piege
  ficheServeur.rubriques.acces.photos[0].legende = '"><img src=y onerror="globalThis.__pwn=2">'
  const ctx = await page({ ficheServeur })
  await cliquer(ctx.d.querySelector('[data-bind="ouvrir-fiches"]'))
  assert.equal(ctx.d.querySelector('[data-fb-texte="acces"]').value, piege)
  assert.equal(ctx.d.querySelector('[data-bind="fiches-corps"] img[src="x"]'), null)
  assert.equal(ctx.d.querySelector('[data-bind="fiches-corps"] img[src="y"]'), null)
  const corps = ctx.d.querySelector('[data-bind="fiches-corps"]')
  assert.equal([...corps.querySelectorAll('b')].filter(b => b.textContent === 'gras').length, 0, 'aucune balise venue du texte')
  assert.equal(corps.querySelectorAll('img').length, 1, 'la seule image est la photo')
  assert.equal(ctx.w.__pwn, undefined)
})

test('UN ÉCHEC SUR UN LOGEMENT ne s’affiche pas dans la fiche d’un AUTRE (M5 de la re-review)', async () => {
  // Le chemin réel : texte tapé sur La bulle, l'hôte choisit Cœur de vie 23
  // (la barre « quitter » s'ouvre), enregistre quand même La bulle, puis
  // touche « Quitter sans enregistrer » pendant l'envoi.
  const r = retenue()
  const ctx = await page({ ecritureRetenue: r, ecrituresEnPanne: true })
  await cliquer(ctx.d.querySelector('[data-bind="ouvrir-fiches"]'))
  await taper(ctx.d.querySelector('[data-fb-texte="acces"]'), 'Envoi qui échouera')
  const sel = ctx.d.querySelector('[data-fb-bien]')
  sel.value = CDV23
  sel.dispatchEvent(new ctx.w.Event('change', { bubbles: true })); await souffler()
  await cliquer(ctx.d.querySelector('[data-fb-enregistrer="acces"]'))
  await cliquer(ctx.d.querySelector('[data-fb-quitter]'))
  assert.equal(ctx.c.fiches.bien, CDV23)
  r.lacher(); await souffler()
  assert.equal(ctx.d.querySelector('.men-fb__err'), null, 'aucun message d’échec dans la fiche de Cœur de vie 23')
  assert.equal(ctx.c.fiches.messages.acces || null, null)
})

test('AJOUTER UNE PHOTO, DE BOUT EN BOUT (constat 3 de la review finale) : le fichier part en adresse `data:image/jpeg`, la photo s’affiche', async () => {
  const ctx = await page()
  await cliquer(ctx.d.querySelector('[data-bind="ouvrir-fiches"]'))
  if (!ctx.d.querySelector('[data-fb-ajouter="acces"]')) await cliquer(ctx.d.querySelector('[data-fb-ouvrir="acces"]'))
  await taper(ctx.d.querySelector('[data-fb-legende="acces"]'), 'Boîte à clés')
  await cliquer(ctx.d.querySelector('[data-fb-ajouter="acces"]'))
  const entree = ctx.d.querySelector('[data-bind="fiches-fichier"]')
  Object.defineProperty(entree, 'files', { configurable: true, value: [new ctx.w.File(['x'], 'cle.jpg', { type: 'image/jpeg' })] })
  entree.dispatchEvent(new ctx.w.Event('change', { bubbles: true }))
  await souffler(60)
  const envoi = posts(ctx).find(p => p.corps.action === 'fiche_photo')
  assert.ok(envoi, 'un envoi de photo')
  assert.deepEqual({ bien: envoi.corps.property_id, rub: envoi.corps.rubrique, leg: envoi.corps.legende },
                   { bien: LA_BULLE, rub: 'acces', leg: 'Boîte à clés' })
  assert.match(envoi.corps.data, /^data:image\/jpeg;base64,/, 'la forme que l’endpoint décode')
  assert.equal(JSON.stringify(ctx.c.fiches.rubriques.acces.photos.map(p => p.id)), '["ph1","ph9"]')
  assert.equal(ctx.c.fiches.legendes.acces, '', 'la légende est remise à zéro')
  assert.ok(ctx.d.querySelector('[data-bind="fiches-corps"] img[src="https://s/9"]'), 'la photo est affichée')
})

test('ROUVRIR LE VOLET RELIT LA FICHE, même logement (constat 4 : des adresses signées pour une heure)', async () => {
  const ctx = await page()
  await cliquer(ctx.d.querySelector('[data-bind="ouvrir-fiches"]'))
  await cliquer(ctx.d.querySelector('[data-bind="fermer-fiches"]'))
  await cliquer(ctx.d.querySelector('[data-bind="ouvrir-fiches"]'))
  const lus = ctx.appels.filter(a => a.url.includes('action=fiche')).map(a => a.url)
  assert.deepEqual(lus, ['/api/menages?action=fiche&bien=' + LA_BULLE, '/api/menages?action=fiche&bien=' + LA_BULLE])
})

test('LE FOCUS SURVIT À LA FIN D’UN ENVOI (constat 5) : l’hôte qui tape pendant l’enregistrement garde son champ et son curseur', async () => {
  const r = retenue()
  const ctx = await page({ ecritureRetenue: r })
  await cliquer(ctx.d.querySelector('[data-bind="ouvrir-fiches"]'))
  await taper(ctx.d.querySelector('[data-fb-texte="acces"]'), 'Version 1')
  await cliquer(ctx.d.querySelector('[data-fb-enregistrer="acces"]'))
  const ta = ctx.d.querySelector('[data-fb-texte="acces"]')
  ta.focus()
  await taper(ta, 'Version 1 et la suite')
  ta.setSelectionRange(10, 12)
  r.lacher(); await souffler()
  const actif = ctx.d.activeElement
  assert.equal(actif && actif.getAttribute('data-fb-texte'), 'acces', 'le focus est sur le même champ')
  assert.notEqual(actif, ta, 'c’est bien un champ REPEINT')
  assert.deepEqual([actif.selectionStart, actif.selectionEnd], [10, 12], 'avec le même curseur')
  assert.equal(actif.value, 'Version 1 et la suite')
})
