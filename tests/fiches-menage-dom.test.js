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
// Décision D13 : chaque bloc = une introduction, puis des ÉTAPES (texte,
// photo facultative).
const EA = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
const EB = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'
const E_NEUVE = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee'
const P_NEUF = 'ffffffff-ffff-4fff-8fff-ffffffffffff'
const BLOC_NEUF = 'bloc-dddddddd-dddd-4ddd-8ddd-dddddddddddd'
const BLOC_VITRES = 'bloc-b1b1b1b1-b1b1-4b1b-8b1b-b1b1b1b1b1b1'
const BLOC_FOUR = 'bloc-b2b2b2b2-b2b2-4b2b-8b2b-b2b2b2b2b2b2'
const FICHE = { ok: true, bien: LA_BULLE, rubriques: {
  acces: { texte: 'Porte vitrée à droite', maj_le: '2026-12-20T10:00:00Z', etapes: [
    { id: EA, texte: 'La boîte à clés est à gauche', photo: { id: 'f1', url: 'https://s/1' } },
    { id: EB, texte: 'Allumer le chauffe-eau', photo: null }] },
  deroule: { texte: '', maj_le: null, etapes: [] },
  equipements: { texte: '', maj_le: null, etapes: [] },
  mise_en_place: { texte: 'Le lit fait', maj_le: null, etapes: [] } } }

function chargerShared (w, fichier, noms) {
  const src = fs.readFileSync(path.join(__dirname, '..', 'shared', fichier), 'utf8')
    .replace(/^export /gm, '')
  w.eval(`(() => {${src}\n${noms.map(n => `globalThis.${n} = ${n}`).join(';')}})()`)
}

// L'équipe telle que `/api/menages?equipe=1` la rend (`confies`, ajouté par ce lot).
const REGINA_R1 = { id: 'p-regina', prenom: 'Régina', actif: true,
                    confies: [{ bien: LA_BULLE, office: true, rang: 1 }] }

function monter ({ liaisons, equipe = [REGINA_R1], droits = 'write', equipeServeur = null, ficheServeur = FICHE, lecturesEnPanne = false, lectureRefusee = false, ecrituresEnPanne = false, ecritureRetenue = null, refusEcriture = null, ecrire = true, confier = true } = {}) {
  const dom = new JSDOM(HTML, { runScripts: 'outside-only',
                                url: 'https://hotesmart.vercel.app/menages' })
  const w = dom.window
  const appels = []
  // Ce que rend /api/menages pour chaque geste de la fiche (lib/cleaning/fiche.js).
  const PHOTO_NEUVE = { id: 'f9', url: 'https://s/9' }
  const repondreFiche = (c) => {
    if (c.action === 'fiche_texte') return { ok: true, texte: c.texte, maj_le: '2026-12-22T22:00:00Z' }
    if (c.action === 'fiche_etape_ajouter') return { ok: true, etape: { id: E_NEUVE, texte: String(c.texte).trim(), photo: c.data ? PHOTO_NEUVE : null } }
    if (c.action === 'fiche_etape_texte') return { ok: true, etape: { id: c.etape_id, texte: c.texte } }
    if (c.action === 'fiche_etape_photo') return { ok: true, photo: PHOTO_NEUVE }
    if (c.action === 'fiche_etape_deplacer') {
      const ids = ficheServeur.rubriques.acces.etapes.map(e => e.id)
      const i = ids.indexOf(c.etape_id); const j = c.sens === 'haut' ? i - 1 : i + 1
      if (i >= 0 && j >= 0 && j < ids.length) [ids[i], ids[j]] = [ids[j], ids[i]]
      return { ok: true, ordre: ids }
    }
    // Lot 3a : les gestes sur un bloc AJOUTÉ (lib/cleaning/fiche.js).
    if (c.action === 'fiche_bloc_ajouter') return { ok: true, bloc: { id: BLOC_NEUF, titre: String(c.titre).trim() } }
    if (c.action === 'fiche_bloc_renommer') return { ok: true, titre: String(c.titre).trim() }
    if (c.action === 'fiche_bloc_deplacer') {
      const ids = (ficheServeur.blocs || []).map(b => b.id)
      const i = ids.indexOf(c.rubrique); const j = c.sens === 'haut' ? i - 1 : i + 1
      if (i >= 0 && j >= 0 && j < ids.length) [ids[i], ids[j]] = [ids[j], ids[i]]
      return { ok: true, ordre: ids }
    }
    // Lot 2 : les gestes du volet « Contrôle » (lib/cleaning/controle.js).
    if (c.action === 'controle_frequence') return { ok: true, frequence: c.frequence }
    if (c.action === 'controle_etape') return { ok: true, forme: c.forme }
    if (c.action === 'controle_point_ajouter') return { ok: true, point: { id: P_NEUF, libelle: String(c.libelle).trim(), forme: c.forme, modele: c.data ? PHOTO_NEUVE : null } }
    // Lot 3b : la périodicité d'un bloc (lib/cleaning/periodiques.js).
    if (c.action === 'fiche_periodique') {
      return { ok: true, placement: 'fait', annules: c.actif ? 0 : 1, periodiques: [{ rubrique: c.rubrique, actif: !!c.actif,
        intervalle_n: c.intervalle_n, intervalle_unite: c.intervalle_unite, mode: c.mode, pendant_sejour: !!c.pendant_sejour,
        provider_id: c.provider_id || null, derniere_fois: null, echeance: '2027-01-28', prevu_le: c.actif ? '2027-01-30' : null, blocage: null }] }
    }
    return { ok: true }
  }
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
    if (String(url) === '/api/menages' && corps && /^(fiche|controle)_/.test(String(corps.action || ''))) {
      // Une réponse RETENUE : le test décide quand elle arrive (et si elle échoue).
      if (ecritureRetenue) await ecritureRetenue.promesse
      if (ecrituresEnPanne) return { ok: false, status: 503, json: async () => ({ error: 'x' }) }
      if (refusEcriture) return { ok: false, status: refusEcriture.status, json: async () => ({ error: 'refus', code: refusEcriture.code }) }
      const r = repondreFiche(corps)
      return { ok: true, status: 200, json: async () => r }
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
  w.peutEcrire = (d) => d === 'menages' ? ecrire : (d === 'prestataires' ? confier : true)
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
    globalThis.__c = { etat, fiches, ouvrirFiches, fermerFiches, brancherFiches, renderFiches,
                       coucheControle, etatControle, htmlControleMenage, cleControle, htmlPeriodiquesMenage }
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
  assert.deepEqual([...ctx.d.querySelectorAll('[data-fb-etape]')].map(e => e.dataset.fbEtape), [EA, EB], 'les étapes du bloc, dans l’ordre')
  assert.ok(ctx.d.querySelector(`[data-fb-etape="${EA}"] img[src="https://s/1"]`), 'l’étape avec sa photo')
  assert.equal(ctx.d.querySelector(`[data-fb-etape="${EB}"] img`), null, 'une étape sans photo n’en montre pas')
  assert.equal(ctx.d.querySelector(`[data-fb-etape-texte="${EA}"]`).value, 'La boîte à clés est à gauche')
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

test('RETIRER LA PHOTO D’UNE ÉTAPE, SUPPRIMER UNE ÉTAPE : deux touchers, jamais un seul ; toucher ailleurs désarme', async () => {
  const ctx = await page()
  await cliquer(ctx.d.querySelector('[data-bind="ouvrir-fiches"]'))
  const sansPhoto = () => ctx.d.querySelector(`[data-fb-etape-sans-photo="${EA}"]`)
  await cliquer(sansPhoto())
  assert.equal(posts(ctx).length, 0, 'le premier toucher arme seulement')
  assert.match(sansPhoto().textContent, /retirer_confirmer/)
  await cliquer(ctx.d.querySelector('[data-bind="fiches-corps"]'))
  assert.doesNotMatch(sansPhoto().textContent, /retirer_confirmer/, 'toucher ailleurs désarme')
  await cliquer(sansPhoto()); await cliquer(sansPhoto())
  assert.deepEqual(posts(ctx).map(p => p.corps), [{ action: 'fiche_etape_photo_retirer', etape_id: EA, property_id: LA_BULLE }])
  assert.equal(ctx.c.fiches.rubriques.acces.etapes[0].photo, null, 'la photo est retirée de l’écran')
  assert.equal(ctx.d.querySelector(`[data-fb-etape="${EA}"] img`), null)
  const suppr = () => ctx.d.querySelector(`[data-fb-etape-suppr="${EB}"]`)
  await cliquer(suppr())
  assert.equal(posts(ctx).length, 1)
  await cliquer(suppr())
  assert.deepEqual(posts(ctx)[1].corps, { action: 'fiche_etape_retirer', etape_id: EB, property_id: LA_BULLE })
  assert.deepEqual([...ctx.d.querySelectorAll('[data-fb-etape]')].map(e => e.dataset.fbEtape), [EA])
})

test('AJOUTER UNE ÉTAPE SANS PHOTO : « Ajouter l’étape » éteint tant que le texte est vide ; l’étape s’ajoute à la fin', async () => {
  const ctx = await page()
  await cliquer(ctx.d.querySelector('[data-bind="ouvrir-fiches"]'))
  await cliquer(ctx.d.querySelector('[data-fb-nouvelle-ouvrir="acces"]'))
  const valider = () => ctx.d.querySelector('[data-fb-nouvelle-valider="acces"]')
  assert.equal(valider().disabled, true)
  await taper(ctx.d.querySelector('[data-fb-nouvelle="acces"]'), '   ')
  assert.equal(valider().disabled, true, 'des blancs ne font pas une consigne')
  await taper(ctx.d.querySelector('[data-fb-nouvelle="acces"]'), 'Fermer les volets')
  assert.equal(valider().disabled, false)
  await cliquer(valider())
  assert.deepEqual(posts(ctx).map(p => p.corps), [{ action: 'fiche_etape_ajouter', rubrique: 'acces', texte: 'Fermer les volets', property_id: LA_BULLE }])
  assert.deepEqual([...ctx.d.querySelectorAll('[data-fb-etape]')].map(e => e.dataset.fbEtape), [EA, EB, E_NEUVE])
  assert.equal(ctx.d.querySelector('[data-fb-nouvelle="acces"]'), null, 'la saisie est refermée')
  assert.ok(ctx.d.querySelector('[data-fb-nouvelle-ouvrir="acces"]'), 'on peut en ajouter une autre')
  assert.equal(Object.keys(ctx.c.fiches.brouillons).length, 0)
})

test('MODIFIER UNE ÉTAPE : « Enregistrer » s’allume au premier changement, SANS repeindre le champ (M3) ; le texte part pour CETTE étape', async () => {
  const ctx = await page()
  await cliquer(ctx.d.querySelector('[data-bind="ouvrir-fiches"]'))
  assert.equal(ctx.d.querySelector(`[data-fb-etape-enregistrer="${EB}"]`).disabled, true, 'éteint tant que rien n’a changé')
  const champ = ctx.d.querySelector(`[data-fb-etape-texte="${EB}"]`)
  await taper(champ, 'Allumer le chauffe-eau (interrupteur rouge)')
  assert.equal(ctx.d.querySelector(`[data-fb-etape-texte="${EB}"]`), champ, 'le champ en cours de saisie n’est pas remplacé')
  const bouton = ctx.d.querySelector(`[data-fb-etape-enregistrer="${EB}"]`)
  assert.equal(bouton.disabled, false)
  await taper(champ, 'Allumer le chauffe-eau')
  assert.equal(bouton.disabled, true, 'revenu au texte enregistré : éteint')
  await taper(champ, 'Allumer le chauffe-eau (interrupteur rouge)')
  await cliquer(bouton)
  assert.deepEqual(posts(ctx).map(p => p.corps), [{ action: 'fiche_etape_texte', etape_id: EB, texte: 'Allumer le chauffe-eau (interrupteur rouge)', property_id: LA_BULLE }])
  assert.equal(ctx.c.fiches.rubriques.acces.etapes[1].texte, 'Allumer le chauffe-eau (interrupteur rouge)')
  assert.equal(ctx.d.querySelector(`[data-fb-etape-enregistrer="${EB}"]`).disabled, true, 'enregistré : le bouton s’éteint')
})

test('DÉPLACER UNE ÉTAPE : la première ne monte pas, la dernière ne descend pas ; l’ordre du serveur fait foi', async () => {
  const ctx = await page()
  await cliquer(ctx.d.querySelector('[data-bind="ouvrir-fiches"]'))
  assert.equal(ctx.d.querySelector(`[data-fb-etape-haut="${EA}"]`).disabled, true)
  assert.equal(ctx.d.querySelector(`[data-fb-etape-bas="${EB}"]`).disabled, true)
  await cliquer(ctx.d.querySelector(`[data-fb-etape-bas="${EA}"]`))
  assert.deepEqual(posts(ctx).map(p => p.corps), [{ action: 'fiche_etape_deplacer', etape_id: EA, sens: 'bas', property_id: LA_BULLE }])
  assert.deepEqual([...ctx.d.querySelectorAll('[data-fb-etape]')].map(e => e.dataset.fbEtape), [EB, EA])
  assert.deepEqual([...ctx.d.querySelectorAll('[data-fb-etape] .men-fb__num')].map(n => n.textContent), ['1', '2'])
})

test('UNE NOUVELLE ÉTAPE EN COURS DE SAISIE compte comme un changement : fermer le volet le demande', async () => {
  const ctx = await page()
  await cliquer(ctx.d.querySelector('[data-bind="ouvrir-fiches"]'))
  await cliquer(ctx.d.querySelector('[data-fb-nouvelle-ouvrir="acces"]'))
  await taper(ctx.d.querySelector('[data-fb-nouvelle="acces"]'), 'Vider la poubelle')
  await cliquer(ctx.d.querySelector('[data-bind="fermer-fiches"]'))
  assert.equal(ctx.d.querySelector('[data-bind="fiches"]').hidden, false)
  assert.ok(ctx.d.querySelector('[data-fb-quitter]'))
})

test('SANS LE DROIT D’ÉCRIRE : la fiche se lit, étapes comprises, sans aucun geste d’écriture', async () => {
  const ctx = await page({ ecrire: false })
  await cliquer(ctx.d.querySelector('[data-bind="ouvrir-fiches"]'))
  assert.equal(ctx.d.querySelector('[data-fb-texte="acces"]').readOnly, true)
  assert.equal(ctx.d.querySelector(`[data-fb-etape-texte="${EA}"]`).readOnly, true)
  assert.ok(ctx.d.querySelector(`[data-fb-etape="${EA}"] img`), 'la photo se voit')
  for (const sel of ['[data-fb-enregistrer]', '[data-fb-nouvelle-ouvrir]', '[data-fb-etape-photo]', '[data-fb-etape-sans-photo]',
                     '[data-fb-etape-suppr]', '[data-fb-etape-haut]', '[data-fb-etape-bas]']) {
    assert.equal(ctx.d.querySelector(sel), null, sel)
  }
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
  ficheServeur.rubriques.acces.etapes[0].texte = '"><img src=y onerror="globalThis.__pwn=2"></textarea><b>gras</b>'
  ficheServeur.rubriques.acces.etapes[0].photo.url = 'https://s/1" onerror="globalThis.__pwn=3'
  const ctx = await page({ ficheServeur })
  await cliquer(ctx.d.querySelector('[data-bind="ouvrir-fiches"]'))
  assert.equal(ctx.d.querySelector('[data-fb-texte="acces"]').value, piege)
  assert.equal(ctx.d.querySelector(`[data-fb-etape-texte="${EA}"]`).value, ficheServeur.rubriques.acces.etapes[0].texte)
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

const choisirFichier = async (ctx) => {
  const entree = ctx.d.querySelector('[data-bind="fiches-fichier"]')
  Object.defineProperty(entree, 'files', { configurable: true, value: [new ctx.w.File(['x'], 'cle.jpg', { type: 'image/jpeg' })] })
  entree.dispatchEvent(new ctx.w.Event('change', { bubbles: true }))
  await souffler(60)
}

test('UNE ÉTAPE AVEC SA PHOTO, DE BOUT EN BOUT (constat 3 de la review finale) : la photo jointe se voit avant l’envoi, part en adresse `data:image/jpeg` avec le texte', async () => {
  const ctx = await page()
  await cliquer(ctx.d.querySelector('[data-bind="ouvrir-fiches"]'))
  await cliquer(ctx.d.querySelector('[data-fb-nouvelle-ouvrir="acces"]'))
  await taper(ctx.d.querySelector('[data-fb-nouvelle="acces"]'), 'La boîte aux lettres')
  await cliquer(ctx.d.querySelector('[data-fb-nouvelle-photo="acces"]'))
  await choisirFichier(ctx)
  assert.equal(posts(ctx).length, 0, 'joindre une photo n’envoie rien encore')
  const apercu = ctx.d.querySelector('.men-fb__etape.is-nouvelle img')
  assert.ok(apercu && /^data:image\/jpeg;base64,/.test(apercu.getAttribute('src')), 'la photo jointe est montrée')
  assert.equal(ctx.d.querySelector('[data-fb-nouvelle="acces"]').value, 'La boîte aux lettres', 'le texte tapé n’est pas perdu')
  await cliquer(ctx.d.querySelector('[data-fb-nouvelle-valider="acces"]'))
  const envoi = posts(ctx).find(p => p.corps.action === 'fiche_etape_ajouter')
  assert.ok(envoi, 'un envoi')
  assert.deepEqual({ bien: envoi.corps.property_id, rub: envoi.corps.rubrique, texte: envoi.corps.texte },
                   { bien: LA_BULLE, rub: 'acces', texte: 'La boîte aux lettres' })
  assert.match(envoi.corps.data, /^data:image\/jpeg;base64,/, 'la forme que l’endpoint décode')
  assert.equal(JSON.stringify(ctx.c.fiches.rubriques.acces.etapes.map(e => e.id)), JSON.stringify([EA, EB, E_NEUVE]))
  assert.equal(JSON.stringify(ctx.c.fiches.nouvelles), '{}', 'la carte et sa photo jointe sont refermées')
  assert.ok(ctx.d.querySelector(`[data-fb-etape="${E_NEUVE}"] img[src="https://s/9"]`), 'la photo est affichée')
})

test('AJOUTER OU CHANGER LA PHOTO D’UNE ÉTAPE DÉJÀ LÀ : envoyée aussitôt, pour CETTE étape', async () => {
  const ctx = await page()
  await cliquer(ctx.d.querySelector('[data-bind="ouvrir-fiches"]'))
  await cliquer(ctx.d.querySelector(`[data-fb-etape-photo="${EB}"]`))
  await choisirFichier(ctx)
  const envoi = posts(ctx).find(p => p.corps.action === 'fiche_etape_photo')
  assert.deepEqual({ e: envoi.corps.etape_id, b: envoi.corps.property_id }, { e: EB, b: LA_BULLE })
  assert.match(envoi.corps.data, /^data:image\/jpeg;base64,/)
  assert.ok(ctx.d.querySelector(`[data-fb-etape="${EB}"] img[src="https://s/9"]`))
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

test('UNE NOUVELLE ÉTAPE AVEC PHOTO, ET L’HÔTE TAPE PENDANT L’ENVOI (constats C2 et T3) : UNE seule étape créée ; ce qui est tapé devient le brouillon de CETTE étape, jamais une seconde', async () => {
  const r = retenue()
  const ctx = await page({ ecritureRetenue: r })
  await cliquer(ctx.d.querySelector('[data-bind="ouvrir-fiches"]'))
  await cliquer(ctx.d.querySelector('[data-fb-nouvelle-ouvrir="acces"]'))
  await taper(ctx.d.querySelector('[data-fb-nouvelle="acces"]'), 'Faire le lit')
  await cliquer(ctx.d.querySelector('[data-fb-nouvelle-photo="acces"]'))
  await choisirFichier(ctx)
  await cliquer(ctx.d.querySelector('[data-fb-nouvelle-valider="acces"]'))
  await taper(ctx.d.querySelector('[data-fb-nouvelle="acces"]'), 'Faire le lit avec les draps blancs')
  r.lacher(); await souffler(20)
  assert.equal(ctx.d.querySelector('[data-fb-nouvelle="acces"]'), null, 'la carte est fermée')
  assert.equal(ctx.d.querySelector('[data-fb-nouvelle-valider="acces"]'), null, 'plus rien à revalider')
  assert.equal(JSON.stringify(ctx.c.fiches.nouvelles), '{}', 'la photo jointe est partie avec l’étape')
  assert.equal(ctx.d.querySelector(`[data-fb-etape-texte="${E_NEUVE}"]`).value, 'Faire le lit avec les draps blancs', 'ce qui a été tapé n’est pas perdu')
  const enregistrer = ctx.d.querySelector(`[data-fb-etape-enregistrer="${E_NEUVE}"]`)
  assert.equal(enregistrer.disabled, false, 'à enregistrer sur l’étape créée')
  await cliquer(enregistrer)
  assert.deepEqual(posts(ctx).map(p => p.corps.action), ['fiche_etape_ajouter', 'fiche_etape_texte'], 'une seule étape créée')
  assert.equal(posts(ctx)[1].corps.etape_id, E_NEUVE)
})

test('LE TEXTE D’UNE ÉTAPE TAPÉ PENDANT SON ENREGISTREMENT RESTE (constat T3)', async () => {
  const r = retenue()
  const ctx = await page({ ecritureRetenue: r })
  await cliquer(ctx.d.querySelector('[data-bind="ouvrir-fiches"]'))
  await taper(ctx.d.querySelector(`[data-fb-etape-texte="${EB}"]`), 'Version 1')
  await cliquer(ctx.d.querySelector(`[data-fb-etape-enregistrer="${EB}"]`))
  await taper(ctx.d.querySelector(`[data-fb-etape-texte="${EB}"]`), 'Version 2, tapée pendant l’envoi')
  r.lacher(); await souffler()
  assert.equal(ctx.c.fiches.rubriques.acces.etapes[1].texte, 'Version 1', 'le serveur a reçu la version 1')
  assert.equal(ctx.c.fiches.brouillons['e:' + EB], 'Version 2, tapée pendant l’envoi')
  assert.equal(ctx.d.querySelector(`[data-fb-etape-texte="${EB}"]`).value, 'Version 2, tapée pendant l’envoi')
  assert.equal(ctx.d.querySelector(`[data-fb-etape-enregistrer="${EB}"]`).disabled, false)
})

test('UNE PHOTO JOINTE DANS UN BLOC SURVIT À L’OUVERTURE D’UNE CARTE DANS UN AUTRE (constat M1)', async () => {
  const ctx = await page()
  await cliquer(ctx.d.querySelector('[data-bind="ouvrir-fiches"]'))
  await cliquer(ctx.d.querySelector('[data-fb-nouvelle-ouvrir="acces"]'))
  await cliquer(ctx.d.querySelector('[data-fb-nouvelle-photo="acces"]'))
  await choisirFichier(ctx)
  await cliquer(ctx.d.querySelector('[data-fb-ouvrir="deroule"]'))
  await cliquer(ctx.d.querySelector('[data-fb-nouvelle-ouvrir="deroule"]'))
  assert.ok(ctx.c.fiches.nouvelles.acces && ctx.c.fiches.nouvelles.acces.photo, 'la photo jointe à Accès est gardée')
  await cliquer(ctx.d.querySelector('[data-fb-ouvrir="acces"]'))
  assert.ok(ctx.d.querySelector('.men-fb__etape.is-nouvelle img'), 'et toujours montrée dans sa carte')
  await cliquer(ctx.d.querySelector('[data-bind="fermer-fiches"]'))
  assert.equal(ctx.d.querySelector('[data-bind="fiches"]').hidden, false, 'fermer le volet le demande d’abord')
  assert.ok(ctx.d.querySelector('[data-fb-quitter]'))
})

test('UNE ÉTAPE SUPPRIMÉE AILLEURS (404 « introuvable ») : le message dit de rouvrir la fiche, pas de réessayer (constat M6)', async () => {
  const ctx = await page({ refusEcriture: { status: 404, code: 'introuvable' } })
  await cliquer(ctx.d.querySelector('[data-bind="ouvrir-fiches"]'))
  await taper(ctx.d.querySelector(`[data-fb-etape-texte="${EB}"]`), 'Autre chose')
  await cliquer(ctx.d.querySelector(`[data-fb-etape-enregistrer="${EB}"]`))
  const err = ctx.d.querySelector('.men-fb__err')
  assert.ok(err)
  assert.match(err.textContent, /menages\.fiches\.refus\.conflit/)
  assert.doesNotMatch(err.textContent, /menages\.fiches\.erreur\b/)
})

test('LE REPÈRE « photo » DÉSIGNE UN SEUL ÉLÉMENT PAR BLOC : la carte de nouvelle étape (constat M4)', async () => {
  const ctx = await page()
  await cliquer(ctx.d.querySelector('[data-bind="ouvrir-fiches"]'))
  assert.equal(ctx.d.querySelectorAll('[data-aide="menages.fiche-ajouter-photo"]').length, 0, 'pas sur les étapes déjà là')
  await cliquer(ctx.d.querySelector('[data-fb-nouvelle-ouvrir="acces"]'))
  const r = [...ctx.d.querySelectorAll('[data-aide="menages.fiche-ajouter-photo"]')]
  assert.deepEqual(r.map(e => [e.dataset.fbNouvellePhoto, e.dataset.aideCle]), [['acces', 'acces']])
})

// ─── Lot 2 : le volet « Contrôle » de chaque bloc (spec fiches ménage §4.1) ──
const P1 = '12121212-1212-4121-8121-121212121212'
const avecControle = (controle) => ({ ...JSON.parse(JSON.stringify(FICHE)), controle })
const CONTROLE = {
  acces: { frequence: 'semaine', etapes: { [EA]: 'photo' }, points: [{ id: P1, libelle: 'Boîte à clés refermée', forme: 'case', modele: null }] },
  deroule: { frequence: 'jamais', etapes: {}, points: [] },
  equipements: { frequence: 'jamais', etapes: {}, points: [] },
  mise_en_place: { frequence: 'jamais', etapes: {}, points: [] }
}
const sel = (ctx, s) => ctx.d.querySelector(s)
const choisir = async (el, v) => { el.value = v; el.dispatchEvent(new el.ownerDocument.defaultView.Event('change', { bubbles: true })); await souffler() }

test('CONTRÔLE · le volet de chaque bloc : la fréquence EN TOUTES LETTRES (sept choix, D16), la forme de chaque étape (D15), les points ajoutés — tels que le serveur les rend', async () => {
  const ctx = await page({ ficheServeur: avecControle(CONTROLE) })
  await cliquer(sel(ctx, '[data-bind="ouvrir-fiches"]'))
  const f = sel(ctx, '[data-fb-ctl-frequence="acces"]')
  assert.deepEqual([...f.options].map(o => o.value), ['jamais', 'chaque', 'un_sur_2', 'un_sur_3', 'jour', 'deux_jours', 'semaine'])
  assert.equal(f.value, 'semaine')
  assert.equal(f.getAttribute('data-aide'), 'menages.fiche-controle-frequence')
  assert.equal(sel(ctx, `[data-fb-ctl-etape="${EA}"]`).value, 'photo')
  assert.equal(sel(ctx, `[data-fb-ctl-etape="${EB}"]`).value, 'aucune', 'une étape sans ligne est « Pas contrôlée »')
  assert.deepEqual([...sel(ctx, `[data-fb-ctl-etape="${EB}"]`).options].map(o => o.value), ['aucune', 'case', 'photo'])
  assert.equal(sel(ctx, `[data-fb-point-texte="${P1}"]`).value, 'Boîte à clés refermée')
  assert.ok(sel(ctx, '[data-fb-nouveau-point-ouvrir="acces"]'), 'on peut ajouter un point')
})

test('CONTRÔLE · la LIGNE d’un point ajouté n’est pas le point « modifié » : la classe men-fb__point (8 px, shared/ui.css) ne sert qu’à la marque vide du titre', async () => {
  const ctx = await page({ ficheServeur: avecControle(CONTROLE) })
  await cliquer(sel(ctx, '[data-bind="ouvrir-fiches"]'))
  const ligne = sel(ctx, `[data-fb-point="${P1}"]`)
  assert.ok(ligne, 'le point ajouté est rendu')
  assert.ok(!ligne.classList.contains('men-fb__point'), 'la ligne ne porte pas la classe du point de 8 px : elle s’y réduisait, et ses boutons débordaient')
  for (const e of ctx.d.querySelectorAll('.men-fb__point')) assert.equal(e.children.length + e.textContent.trim().length, 0, 'men-fb__point reste une marque vide')
  const css = fs.readFileSync(path.join(__dirname, '..', 'shared', 'ui.css'), 'utf8')
  assert.match(css, /\.men-fb__point\s*\{[^}]*width:\s*8px/, 'la règle de 8 px est toujours là : c’est elle qui rétrécissait la ligne')
})

test('CONTRÔLE · choisir une fréquence l’ENREGISTRE AU GESTE (pas de bouton) ; un échec remet l’ancienne valeur et le dit dans le bloc', async () => {
  let ctx = await page({ ficheServeur: avecControle(CONTROLE) })
  await cliquer(sel(ctx, '[data-bind="ouvrir-fiches"]'))
  await choisir(sel(ctx, '[data-fb-ctl-frequence="acces"]'), 'un_sur_2')
  assert.deepEqual(posts(ctx).map(x => x.corps), [{ action: 'controle_frequence', rubrique: 'acces', frequence: 'un_sur_2', property_id: LA_BULLE }])
  assert.equal(sel(ctx, '[data-fb-ctl-frequence="acces"]').value, 'un_sur_2')
  assert.match(sel(ctx, '[data-bind="fiches-corps"]').textContent, /menages\.fiches\.ctl\.f_aide_hasard/, 'le hasard est dit en mots')
  ctx = await page({ ficheServeur: avecControle(CONTROLE), ecrituresEnPanne: true })
  await cliquer(sel(ctx, '[data-bind="ouvrir-fiches"]'))
  await choisir(sel(ctx, '[data-fb-ctl-frequence="acces"]'), 'chaque')
  assert.equal(sel(ctx, '[data-fb-ctl-frequence="acces"]').value, 'semaine', 'rien n’a changé au serveur : l’écran non plus')
  assert.ok(sel(ctx, '.men-fb__err'))
})

test('CONTRÔLE · la forme d’une ÉTAPE part pour CETTE étape ; « Pas contrôlée » la retire du contrôle', async () => {
  const ctx = await page({ ficheServeur: avecControle(CONTROLE) })
  await cliquer(sel(ctx, '[data-bind="ouvrir-fiches"]'))
  await choisir(sel(ctx, `[data-fb-ctl-etape="${EB}"]`), 'case')
  await choisir(sel(ctx, `[data-fb-ctl-etape="${EA}"]`), 'aucune')
  assert.deepEqual(posts(ctx).map(x => x.corps), [
    { action: 'controle_etape', etape_id: EB, forme: 'case', property_id: LA_BULLE },
    { action: 'controle_etape', etape_id: EA, forme: 'aucune', property_id: LA_BULLE }])
  assert.deepEqual(JSON.parse(JSON.stringify(ctx.c.fiches.controle.acces.etapes)), { [EB]: 'case' })
})

test('CONTRÔLE · AJOUTER UN POINT : « Ajouter le point » éteint tant que le texte est vide ; le point part avec sa forme, et s’ajoute à la fin', async () => {
  const ctx = await page({ ficheServeur: avecControle(CONTROLE) })
  await cliquer(sel(ctx, '[data-bind="ouvrir-fiches"]'))
  await cliquer(sel(ctx, '[data-fb-nouveau-point-ouvrir="acces"]'))
  const valider = () => sel(ctx, '[data-fb-nouveau-point-valider="acces"]')
  assert.equal(valider().disabled, true)
  await taper(sel(ctx, '[data-fb-nouveau-point="acces"]'), 'Chauffage sur 17 °C')
  assert.equal(valider().disabled, false)
  await cliquer(valider())
  assert.deepEqual(posts(ctx).map(x => x.corps), [{ action: 'controle_point_ajouter', rubrique: 'acces', libelle: 'Chauffage sur 17 °C', forme: 'case', property_id: LA_BULLE }])
  assert.deepEqual(JSON.parse(JSON.stringify(ctx.c.fiches.controle.acces.points.map(p => p.id))), [P1, P_NEUF])
  assert.equal(sel(ctx, '[data-fb-nouveau-point="acces"]'), null, 'la carte se ferme : un second toucher ne recrée pas le point')
})

test('CONTRÔLE · SANS LE DROIT D’ÉCRIRE : tout se lit, rien ne se règle — listes éteintes, aucun ajout, aucun geste parti', async () => {
  const ctx = await page({ ficheServeur: avecControle(CONTROLE), ecrire: false })
  await cliquer(sel(ctx, '[data-bind="ouvrir-fiches"]'))
  assert.equal(sel(ctx, '[data-fb-ctl-frequence="acces"]').disabled, true)
  assert.equal(sel(ctx, `[data-fb-ctl-etape="${EA}"]`).disabled, true)
  assert.equal(sel(ctx, '[data-fb-nouveau-point-ouvrir="acces"]'), null)
  assert.equal(sel(ctx, `[data-fb-point-suppr="${P1}"]`), null)
  assert.equal(posts(ctx).length, 0)
})

test('CONTRÔLE · UNE PANNE N’EST PAS « JAMAIS » : un serveur qui ne sait pas lire les réglages fait dire « indisponible », sans aucune liste à régler', async () => {
  for (const controle of [null, undefined]) {
    const ctx = await page({ ficheServeur: avecControle(controle) })
    await cliquer(sel(ctx, '[data-bind="ouvrir-fiches"]'))
    assert.equal(sel(ctx, '[data-fb-ctl-frequence="acces"]'), null)
    assert.match(sel(ctx, '.men-fb__ctl-indispo').textContent, /menages\.fiches\.ctl\.indisponible/)
    assert.equal(sel(ctx, '[data-fb-texte="acces"]').value, 'Porte vitrée à droite', 'la fiche, elle, reste lisible')
  }
})

test('CONTRÔLE · une fréquence réglée SANS AUCUNE LIGNE contrôlée est signalée : rien ne serait demandé à la prestataire', async () => {
  const ctx = await page({ ficheServeur: avecControle({ ...CONTROLE, deroule: { frequence: 'chaque', etapes: {}, points: [] } }) })
  await cliquer(sel(ctx, '[data-bind="ouvrir-fiches"]'))
  const acces = sel(ctx, '[data-fb-ctl-frequence="acces"]').closest('.men-fb__ctl')
  assert.doesNotMatch(acces.textContent, /menages\.fiches\.ctl\.aucune_ligne/)
  // Un bloc ouvert à la fois : ouvrir le Déroulé replie Accès.
  await cliquer(sel(ctx, '[data-fb-ouvrir="deroule"]'))
  const deroule = sel(ctx, '[data-fb-ctl-frequence="deroule"]').closest('.men-fb__ctl')
  assert.match(deroule.textContent, /menages\.fiches\.ctl\.aucune_ligne/)
})

// ─── Lot 2 : ce que l'hôte voit d'un contrôle rendu (spec §4.4) ─────────────
test('CONTRÔLE · LA MARQUE DU PLANNING : attendu, fait, ou « Pas fait » en couleur d’alerte — et toujours dit en mots au survol (jamais la couleur seule)', async () => {
  const { c, w } = await page()
  const el = (m) => { const d = w.document.createElement('div'); d.innerHTML = c.coucheControle(m); return d.firstElementChild }
  assert.equal(c.coucheControle({}), '', 'pas de contrôle demandé : pas de marque')
  const a = el({ controle: { etat: 'attendu', pasFait: 0 } })
  assert.ok(a.classList.contains('men-mk__ctl--attendu'))
  assert.equal(a.getAttribute('title'), 'menages.controle.tt_attendu')
  const f = el({ controle: { etat: 'fait', pasFait: 0 } })
  assert.deepEqual([...f.classList], ['men-mk__ctl'])
  assert.equal(f.getAttribute('title'), 'menages.controle.tt_fait')
  const p = el({ controle: { etat: 'fait', pasFait: 2 } })
  assert.ok(p.classList.contains('men-mk__ctl--alerte'))
  assert.equal(p.getAttribute('title'), 'menages.controle.tt_pas_fait {"n":2}')
})

test('CONTRÔLE · LA FICHE DU MÉNAGE : chaque ligne avec sa réponse, un « Pas fait » mis en évidence avec son pourquoi, une photo effacée DITE — le texte de la prestataire reste du texte', async () => {
  const { c, w } = await page()
  const m = { bienId: LA_BULLE, bookingId: 'b1', date: '2026-12-26', controle: { etat: 'fait', pasFait: 1 } }
  assert.equal(c.htmlControleMenage({ ...m, controle: null }), '', 'sans contrôle demandé, aucune section')
  c.etat.ficheControle = { cle: c.cleControle(m), etat: 'chargement' }
  assert.match(c.htmlControleMenage(m), /menages\.controle\.chargement/)
  c.etat.ficheControle = { cle: c.cleControle(m), etat: 'panne' }
  assert.match(c.htmlControleMenage(m), /menages\.controle\.erreur/)
  c.etat.ficheControle = { cle: c.cleControle(m), etat: 'ok', blocs: [{ rubrique: 'deroule', rendu: true, rendu_le: '2026-12-26T11:00:00Z', lignes: [
    { libelle: 'Vider les poubelles', forme: 'case', reponse: 'pas_fait', pourquoi: '<img src=x onerror=alert(1)>Plus de sacs', photo: null, efface: false, le: '2026-12-26T10:59:00Z' },
    { libelle: 'Chauffage', forme: 'case', reponse: 'fait', pourquoi: null, photo: null, efface: false, le: null },
    { libelle: 'Le lit', forme: 'photo', reponse: null, pourquoi: null, photo: null, efface: true, le: '2026-06-01T10:00:00Z' },
    { libelle: 'La terrasse', forme: 'photo', reponse: null, pourquoi: null, photo: { id: 'x', url: 'https://s/ctl.jpg' }, efface: false, le: '2026-12-26T10:58:00Z' }] }] }
  const d = w.document.createElement('div')
  d.innerHTML = c.htmlControleMenage(m)
  assert.equal(d.firstElementChild.getAttribute('data-aide'), 'menages.controle-menage')
  const lignes = [...d.querySelectorAll('.men-ctl__ligne')]
  assert.equal(lignes.length, 4)
  assert.ok(lignes[0].classList.contains('is-pas-fait'))
  assert.ok(!lignes[1].classList.contains('is-pas-fait'))
  assert.match(lignes[0].textContent, /Plus de sacs/)
  assert.equal(d.querySelector('img[src="x"]'), null, 'ni balise ni script venus du « Pourquoi »')
  assert.match(lignes[2].textContent, /menages\.controle\.photo_effacee/)
  assert.ok(lignes[3].querySelector('img[src="https://s/ctl.jpg"]'))
  // Une réponse d'un AUTRE ménage (clé différente) ne s'affiche pas dans celui-ci.
  c.etat.ficheControle = { cle: 'autre|clé|2026-12-01', etat: 'ok', blocs: c.etat.ficheControle.blocs }
  assert.match(c.htmlControleMenage(m), /menages\.controle\.chargement/)
})

// ─── Lot 3a : les blocs AJOUTÉS par l'hôte (spec §5.5) ──────────────────────
const FICHE_BLOCS = () => {
  const f = JSON.parse(JSON.stringify(FICHE))
  f.blocs = [{ id: BLOC_VITRES, titre: 'Vitres' }, { id: BLOC_FOUR, titre: 'Four' }]
  f.rubriques[BLOC_VITRES] = { texte: 'Les vitres du séjour', maj_le: null, etapes: [], titre: 'Vitres' }
  f.rubriques[BLOC_FOUR] = { texte: '', maj_le: null, etapes: [], titre: 'Four' }
  f.controle = { acces: { frequence: 'jamais', etapes: {}, points: [] }, deroule: { frequence: 'jamais', etapes: {}, points: [] },
    equipements: { frequence: 'jamais', etapes: {}, points: [] }, mise_en_place: { frequence: 'jamais', etapes: {}, points: [] },
    [BLOC_VITRES]: { frequence: 'chaque', etapes: {}, points: [] }, [BLOC_FOUR]: { frequence: 'jamais', etapes: {}, points: [] } }
  return f
}
const ouvrirBloc = async (ctx, rub) => cliquer(ctx.d.querySelector(`[data-fb-ouvrir="${rub}"]`))

test('BLOCS AJOUTÉS · servis APRÈS les quatre blocs fixes, sous LEUR titre, avec leur volet Contrôle ; puis « Ajouter un bloc »', async () => {
  const ctx = await page({ ficheServeur: FICHE_BLOCS() })
  await cliquer(ctx.d.querySelector('[data-bind="ouvrir-fiches"]'))
  const blocs = [...ctx.d.querySelectorAll('[data-fb-ouvrir]')].map(b => b.dataset.fbOuvrir)
  assert.deepEqual(blocs, ['acces', 'deroule', 'equipements', 'mise_en_place', BLOC_VITRES, BLOC_FOUR])
  assert.match(ctx.d.querySelector(`[data-fb-ouvrir="${BLOC_VITRES}"]`).textContent, /Vitres/)
  await ouvrirBloc(ctx, BLOC_VITRES)
  assert.equal(ctx.d.querySelector(`[data-fb-texte="${BLOC_VITRES}"]`).value, 'Les vitres du séjour')
  assert.equal(ctx.d.querySelector(`[data-fb-bloc-titre="${BLOC_VITRES}"]`).value, 'Vitres')
  assert.equal(ctx.d.querySelector(`[data-fb-ctl-frequence="${BLOC_VITRES}"]`).value, 'chaque', 'son contrôle')
  assert.equal(ctx.d.querySelector('[data-fb-bloc-titre="acces"]'), null, 'un bloc fixe ne se renomme pas')
  const ajout = ctx.d.querySelector('[data-fb-bloc-ouvrir]')
  assert.ok(ajout)
  assert.equal(ajout.getAttribute('data-aide'), 'menages.fiche-ajouter-bloc')
})

test('BLOCS AJOUTÉS · AJOUTER : éteint sans titre ; le titre part sur le bon logement ; le bloc neuf s’ouvre, son brouillon soldé', async () => {
  const ctx = await page({ ficheServeur: FICHE_BLOCS() })
  await cliquer(ctx.d.querySelector('[data-bind="ouvrir-fiches"]'))
  await cliquer(ctx.d.querySelector('[data-fb-bloc-ouvrir]'))
  const valider = () => ctx.d.querySelector('[data-fb-bloc-valider]')
  assert.equal(valider().disabled, true)
  await taper(ctx.d.querySelector('[data-fb-nouveau-bloc]'), 'Terrasse')
  assert.equal(valider().disabled, false)
  await cliquer(valider())
  assert.deepEqual(posts(ctx).map(x => x.corps), [{ action: 'fiche_bloc_ajouter', titre: 'Terrasse', property_id: LA_BULLE }])
  assert.deepEqual(ctx.c.fiches.blocs.map(b => b.titre), ['Vitres', 'Four', 'Terrasse'])
  assert.equal(ctx.c.fiches.ouvert, BLOC_NEUF)
  assert.ok(ctx.d.querySelector(`[data-fb-texte="${BLOC_NEUF}"]`), 'le bloc neuf est ouvert, prêt à remplir')
  assert.equal(ctx.d.querySelector('[data-fb-nouveau-bloc]'), null, 'la carte est refermée')
  assert.equal(Object.keys(ctx.c.fiches.brouillons).length, 0)
})

test('BLOCS AJOUTÉS · à huit, plus de bouton : l’écran dit la borne ; le serveur reste juge (409 dit en clair)', async () => {
  const f = FICHE_BLOCS()
  f.blocs = Array.from({ length: 8 }, (_, k) => ({ id: `bloc-0000000${k}-0000-4000-8000-000000000000`, titre: 'Bloc ' + k }))
  let ctx = await page({ ficheServeur: f })
  await cliquer(ctx.d.querySelector('[data-bind="ouvrir-fiches"]'))
  assert.equal(ctx.d.querySelector('[data-fb-bloc-ouvrir]'), null)
  assert.match(ctx.d.querySelector('[data-bind="fiches-corps"]').textContent, /menages\.fiches\.bloc\.max_atteint/)
  ctx = await page({ ficheServeur: FICHE_BLOCS(), refusEcriture: { status: 409, code: 'trop_de_blocs' } })
  await cliquer(ctx.d.querySelector('[data-bind="ouvrir-fiches"]'))
  await cliquer(ctx.d.querySelector('[data-fb-bloc-ouvrir]'))
  await taper(ctx.d.querySelector('[data-fb-nouveau-bloc]'), 'Neuvième')
  await cliquer(ctx.d.querySelector('[data-fb-bloc-valider]'))
  assert.match(ctx.d.querySelector('[data-bind="fiches-corps"]').textContent, /menages\.fiches\.bloc\.refus\.trop_de_blocs/)
  assert.equal(ctx.d.querySelector('[data-fb-nouveau-bloc]').value, 'Neuvième', 'le titre tapé n’est pas perdu')
})

test('BLOCS AJOUTÉS · RENOMMER et DÉPLACER : le titre part et s’affiche ; l’ordre du SERVEUR fait foi', async () => {
  const ctx = await page({ ficheServeur: FICHE_BLOCS() })
  await cliquer(ctx.d.querySelector('[data-bind="ouvrir-fiches"]'))
  await ouvrirBloc(ctx, BLOC_VITRES)
  const renommer = () => ctx.d.querySelector(`[data-fb-bloc-renommer="${BLOC_VITRES}"]`)
  assert.equal(renommer().disabled, true)
  await taper(ctx.d.querySelector(`[data-fb-bloc-titre="${BLOC_VITRES}"]`), 'Vitres et miroirs')
  assert.equal(renommer().disabled, false)
  await cliquer(renommer())
  assert.deepEqual(posts(ctx).at(-1).corps, { action: 'fiche_bloc_renommer', rubrique: BLOC_VITRES, titre: 'Vitres et miroirs', property_id: LA_BULLE })
  assert.match(ctx.d.querySelector(`[data-fb-ouvrir="${BLOC_VITRES}"]`).textContent, /Vitres et miroirs/)
  assert.equal(ctx.d.querySelector(`[data-fb-bloc-haut="${BLOC_VITRES}"]`).disabled, true, 'le premier bloc ajouté ne monte pas')
  await cliquer(ctx.d.querySelector(`[data-fb-bloc-bas="${BLOC_VITRES}"]`))
  assert.deepEqual(posts(ctx).at(-1).corps, { action: 'fiche_bloc_deplacer', rubrique: BLOC_VITRES, sens: 'bas', property_id: LA_BULLE })
  const blocs = [...ctx.d.querySelectorAll('[data-fb-ouvrir]')].map(b => b.dataset.fbOuvrir)
  assert.deepEqual(blocs.slice(4), [BLOC_FOUR, BLOC_VITRES])
})

test('BLOCS AJOUTÉS · SUPPRIMER en DEUX TOUCHERS : le premier arme sans rien envoyer ; le second supprime, et ce qui était tapé DANS le bloc part avec lui', async () => {
  const ctx = await page({ ficheServeur: FICHE_BLOCS() })
  await cliquer(ctx.d.querySelector('[data-bind="ouvrir-fiches"]'))
  await ouvrirBloc(ctx, BLOC_VITRES)
  await taper(ctx.d.querySelector(`[data-fb-texte="${BLOC_VITRES}"]`), 'Un texte jamais enregistré')
  const suppr = () => ctx.d.querySelector(`[data-fb-bloc-suppr="${BLOC_VITRES}"]`)
  assert.equal(suppr().getAttribute('data-aide'), 'menages.fiche-supprimer-bloc')
  await cliquer(suppr())
  assert.equal(posts(ctx).length, 0)
  assert.match(suppr().textContent, /menages\.fiches\.bloc\.supprimer_confirmer/)
  await cliquer(suppr())
  assert.deepEqual(posts(ctx).map(x => x.corps), [{ action: 'fiche_bloc_supprimer', rubrique: BLOC_VITRES, property_id: LA_BULLE }])
  assert.deepEqual(ctx.c.fiches.blocs.map(b => b.id), [BLOC_FOUR])
  assert.equal(ctx.d.querySelector(`[data-fb-ouvrir="${BLOC_VITRES}"]`), null)
  assert.equal(Object.keys(ctx.c.fiches.brouillons).length, 0, 'aucun brouillon orphelin : fermer le volet ne demandera rien')
  assert.equal(ctx.c.fermerFiches(), true)
})

test('BLOCS AJOUTÉS · un membre en LECTURE voit les blocs ajoutés, mais ni titre modifiable, ni flèches, ni suppression, ni « Ajouter un bloc »', async () => {
  const ctx = await page({ ficheServeur: FICHE_BLOCS(), ecrire: false })
  await cliquer(ctx.d.querySelector('[data-bind="ouvrir-fiches"]'))
  await ouvrirBloc(ctx, BLOC_VITRES)
  assert.match(ctx.d.querySelector(`[data-fb-ouvrir="${BLOC_VITRES}"]`).textContent, /Vitres/)
  for (const sel of ['[data-fb-bloc-titre]', '[data-fb-bloc-suppr]', '[data-fb-bloc-bas]', '[data-fb-bloc-ouvrir]']) {
    assert.equal(ctx.d.querySelector(sel), null, sel)
  }
})

test('BLOCS AJOUTÉS · LA FICHE DU MÉNAGE titre le contrôle rendu d’un bloc ajouté par le titre SERVI — volet Fiches fermé, bloc supprimé depuis compris — et en texte', async () => {
  const { c, w } = await page()
  const m = { bienId: LA_BULLE, bookingId: 'b1', date: '2026-12-26', controle: { etat: 'fait', pasFait: 0 } }
  c.etat.ficheControle = { cle: c.cleControle(m), etat: 'ok', blocs: [
    { rubrique: 'deroule', titre: null, rendu: true, rendu_le: '2026-12-26T11:00:00Z', lignes: [] },
    { rubrique: 'bloc-b5b5b5b5-b5b5-4b5b-8b5b-b5b5b5b5b5b5', titre: 'Balcon <i>sud</i>', rendu: true, rendu_le: '2026-12-26T11:00:00Z', lignes: [] }] }
  const div = w.document.createElement('div')
  div.innerHTML = c.htmlControleMenage(m)
  const titres = [...div.querySelectorAll('.men-ctl__titre b')]
  assert.deepEqual(titres.map(b => b.textContent), ['menages.fiches.r.deroule', 'Balcon <i>sud</i>'])
  assert.equal(titres[1].querySelector('i'), null)
})

test('BLOCS AJOUTÉS · REVIEW 1 · C5 · un bloc supprimé dans un autre onglet : l’écran dit « supprimé, rouvrez la fiche », pas « réessayez » ni « l’étape a changé »', async () => {
  const ctx = await page({ ficheServeur: FICHE_BLOCS(), refusEcriture: { status: 404, code: 'bloc_introuvable' } })
  await cliquer(ctx.d.querySelector('[data-bind="ouvrir-fiches"]'))
  await ouvrirBloc(ctx, BLOC_VITRES)
  await taper(ctx.d.querySelector(`[data-fb-texte="${BLOC_VITRES}"]`), 'Texte')
  await cliquer(ctx.d.querySelector(`[data-fb-enregistrer="${BLOC_VITRES}"]`))
  const texte = ctx.d.querySelector('[data-bind="fiches-corps"]').textContent
  assert.match(texte, /menages\.fiches\.bloc\.refus\.supprime/)
  assert.doesNotMatch(texte, /menages\.fiches\.refus\.conflit|menages\.fiches\.erreur/)
})

// ─── Lot 3b : la PÉRIODICITÉ d'un bloc (spec §5.1, §5.3 et §5.7) ────────────
const changer = async (el, v) => {
  if (el.type === 'checkbox' || el.type === 'radio') el.checked = v !== false
  else el.value = v
  el.dispatchEvent(new el.ownerDocument.defaultView.Event('change', { bubbles: true }))
  await souffler()
}
const FICHE_PERIO = (periodiques = []) => ({ ...FICHE_BLOCS(), periodiques })
async function voletPerio (o = {}, periodiques = []) {
  const ctx = await page({ ficheServeur: FICHE_PERIO(periodiques), ...o })
  ctx.c.etat.prestataires = [{ id: PROFIL, prenom: 'Ana' }, { id: 'p-lena', prenom: 'Léna' }]
  await cliquer(ctx.d.querySelector('[data-bind="ouvrir-fiches"]'))
  await ouvrirBloc(ctx, BLOC_VITRES)
  return ctx
}

test('PÉRIODICITÉ · décochée par défaut, sans champ ; cochée : fréquence, mode, et « Enregistrer » envoie le réglage du BON bloc et du BON logement', async () => {
  const ctx = await voletPerio()
  const caseP = sel(ctx, `[data-fb-perio-actif="${BLOC_VITRES}"]`)
  assert.ok(caseP)
  assert.equal(caseP.getAttribute('data-aide'), 'menages.fiche-periodicite')
  assert.equal(caseP.checked, false)
  assert.equal(sel(ctx, `[data-fb-perio-n="${BLOC_VITRES}"]`), null)
  assert.equal(sel(ctx, `[data-fb-perio-enregistrer="${BLOC_VITRES}"]`).disabled, true)
  await changer(caseP, true)
  await taper(sel(ctx, `[data-fb-perio-n="${BLOC_VITRES}"]`), '2')
  await changer(sel(ctx, `[data-fb-perio-unite="${BLOC_VITRES}"]`), 'semaine')
  assert.equal(Number(ctx.c.fiches.perio[BLOC_VITRES].n), 2, 'le nombre tapé survit au choix de l’unité')
  const bouton = sel(ctx, `[data-fb-perio-enregistrer="${BLOC_VITRES}"]`)
  assert.equal(bouton.disabled, false)
  await cliquer(bouton)
  const envoi = ctx.appels.find(a => a.corps && a.corps.action === 'fiche_periodique')
  assert.deepEqual(envoi.corps, { action: 'fiche_periodique', property_id: LA_BULLE, rubrique: BLOC_VITRES, actif: true,
    intervalle_n: 2, intervalle_unite: 'semaine', mode: 'inclus', provider_id: null, pendant_sejour: false })
  assert.equal(Object.keys(ctx.c.fiches.perio).length, 0, 'le brouillon est soldé')
  assert.match(sel(ctx, '[data-bind="fiches-corps"]').textContent, /menages\.fiches\.perio\.enregistre/)
})

test('PÉRIODICITÉ · « À part » GRISÉ sans le droit de confier (et le serveur refuse, 403 au test des endpoints) ; avec : la personne est requise, « pendant un séjour » part', async () => {
  let ctx = await voletPerio({ confier: false })
  await changer(sel(ctx, `[data-fb-perio-actif="${BLOC_VITRES}"]`), true)
  const aPart = sel(ctx, `[data-fb-perio-mode="${BLOC_VITRES}"][value="a_part"]`)
  assert.equal(aPart.disabled, true)
  assert.match(sel(ctx, '[data-bind="fiches-corps"]').textContent, /menages\.fiches\.perio\.a_part_sans_droit/)
  ctx = await voletPerio()
  await changer(sel(ctx, `[data-fb-perio-actif="${BLOC_VITRES}"]`), true)
  await changer(sel(ctx, `[data-fb-perio-mode="${BLOC_VITRES}"][value="a_part"]`), true)
  assert.equal(sel(ctx, `[data-fb-perio-enregistrer="${BLOC_VITRES}"]`).disabled, true, 'sans personne, pas d’envoi')
  await changer(sel(ctx, `[data-fb-perio-qui="${BLOC_VITRES}"]`), 'p-lena')
  await changer(sel(ctx, `[data-fb-perio-sejour="${BLOC_VITRES}"]`), true)
  await cliquer(sel(ctx, `[data-fb-perio-enregistrer="${BLOC_VITRES}"]`))
  const envoi = ctx.appels.find(a => a.corps && a.corps.action === 'fiche_periodique')
  assert.deepEqual([envoi.corps.mode, envoi.corps.provider_id, envoi.corps.pendant_sejour], ['a_part', 'p-lena', true])
})

test('PÉRIODICITÉ · un réglage ENREGISTRÉ se relit : la liste en tête dit fréquence, mode, échéance, ménage prévu et blocage ; le lien ouvre le bloc', async () => {
  const ctx = await voletPerio({}, [
    { rubrique: BLOC_VITRES, actif: true, intervalle_n: 2, intervalle_unite: 'semaine', mode: 'a_part', pendant_sejour: false,
      provider_id: PROFIL, derniere_fois: '2026-12-20', echeance: '2027-01-03', prevu_le: null, blocage: 'personne' },
    { rubrique: 'deroule', actif: false, intervalle_n: 1, intervalle_unite: 'mois', mode: 'inclus', pendant_sejour: false,
      provider_id: null, derniere_fois: null, echeance: null, prevu_le: null, blocage: null }])
  const liste = sel(ctx, '[data-aide="menages.fiche-periodiques-liste"]')
  assert.ok(liste)
  const lignes = [...liste.querySelectorAll('li')]
  assert.equal(lignes.length, 1, 'un réglage décoché n’est pas listé')
  const txt = lignes[0].textContent
  for (const k of ['Vitres', 'menages.fiches.perio.frequence.semaine_n {"n":2}', 'menages.fiches.perio.mode.a_part',
    'menages.fiches.perio.echeance', 'menages.fiches.perio.attente_a_part', 'menages.fiches.perio.blocage.personne']) {
    assert.ok(txt.includes(k), k)
  }
  // Le volet du bloc relit le réglage enregistré.
  assert.equal(sel(ctx, `[data-fb-perio-actif="${BLOC_VITRES}"]`).checked, true)
  assert.equal(sel(ctx, `[data-fb-perio-n="${BLOC_VITRES}"]`).value, '2')
  assert.equal(sel(ctx, `[data-fb-perio-qui="${BLOC_VITRES}"]`).value, PROFIL)
  assert.equal(Object.keys(ctx.c.fiches.perio).length, 0, 'relire n’est pas modifier')
  ctx.c.fiches.ouvert = null; ctx.c.renderFiches()
  await cliquer(sel(ctx, `[data-fb-perio-ouvrir="${BLOC_VITRES}"]`))
  assert.equal(ctx.c.fiches.ouvert, BLOC_VITRES)
})

test('PÉRIODICITÉ · un réglage TAPÉ et pas enregistré retient la fermeture du volet ; une lecture ratée dit « indisponible », sans case à cocher', async () => {
  let ctx = await voletPerio()
  await changer(sel(ctx, `[data-fb-perio-actif="${BLOC_VITRES}"]`), true)
  assert.equal(ctx.c.fermerFiches(), false)
  assert.equal(ctx.c.fiches.quitter, true)
  ctx = await page({ ficheServeur: { ...FICHE_BLOCS(), periodiques: null } })
  await cliquer(ctx.d.querySelector('[data-bind="ouvrir-fiches"]'))
  await ouvrirBloc(ctx, BLOC_VITRES)
  assert.equal(sel(ctx, `[data-fb-perio-actif="${BLOC_VITRES}"]`), null)
  assert.match(sel(ctx, '[data-bind="fiches-corps"]').textContent, /menages\.fiches\.perio\.indisponible/)
})

test('PÉRIODICITÉ · un refus du serveur se DIT dans le bloc (le texte de l’hôte reste) ; un membre en lecture ne voit pas de bouton', async () => {
  let ctx = await voletPerio({ refusEcriture: { status: 403, code: 'droit' } })
  await changer(sel(ctx, `[data-fb-perio-actif="${BLOC_VITRES}"]`), true)
  await cliquer(sel(ctx, `[data-fb-perio-enregistrer="${BLOC_VITRES}"]`))
  assert.match(sel(ctx, '[data-bind="fiches-corps"]').textContent, /menages\.fiches\.perio\.refus\.droit/)
  assert.ok(ctx.c.fiches.perio[BLOC_VITRES], 'le réglage tapé reste')
  ctx = await voletPerio({ ecrire: false })
  assert.equal(sel(ctx, `[data-fb-perio-enregistrer="${BLOC_VITRES}"]`), null)
  assert.equal(sel(ctx, `[data-fb-perio-actif="${BLOC_VITRES}"]`).disabled, true)
})

test('PÉRIODICITÉ · LA FICHE DU MÉNAGE : prévu, fait, pas fait — et « non coché » sur un ménage fait sans réponse ; les titres restent du texte', async () => {
  const { c, w } = await page()
  const m = { bienId: LA_BULLE, bookingId: 'b1', date: '2026-12-26', fait: true, periodiques: { prevus: 1, faits: 1, pasFaits: 1 } }
  c.etat.ficheControle = { cle: c.cleControle(m), etat: 'ok', blocs: [], periodiques: [
    { rubrique: 'deroule', titre: 'Déroulé du ménage', statut: 'fait', le: '2026-12-26T11:00:00Z' },
    { rubrique: BLOC_VITRES, titre: 'Vitres <b>sud</b>', statut: 'pas_fait', le: '2026-12-26T11:00:00Z' },
    { rubrique: BLOC_FOUR, titre: 'Four', statut: 'prevu', le: null }] }
  const div = w.document.createElement('div')
  div.innerHTML = c.htmlPeriodiquesMenage(m)
  const lignes = [...div.querySelectorAll('li')].map(l => l.textContent.replace(/\s+/g, ' ').trim())
  assert.match(lignes[0], /Déroulé du ménage · menages\.periodiques\.statut\.fait/)
  assert.match(lignes[1], /Vitres <b>sud<\/b> · menages\.periodiques\.statut\.pas_fait/)
  assert.match(lignes[2], /Four · menages\.periodiques\.statut\.non_coche/)
  assert.equal(div.querySelector('li b b'), null)
  assert.equal(c.htmlPeriodiquesMenage({ ...m, periodiques: undefined }), '', 'un ménage sans bloc périodique n’a pas la section')
  c.etat.ficheControle = { cle: c.cleControle(m), etat: 'ok', blocs: [], periodiques: null }
  div.innerHTML = c.htmlPeriodiquesMenage(m)
  assert.match(div.textContent, /menages\.periodiques\.erreur/)
})
