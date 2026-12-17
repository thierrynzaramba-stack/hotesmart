// tests/outils/prestataires-scenarios.js — la page Prestataires montée en
// entier dans jsdom, et rendue dans une suite de scénarios qui la font parler
// partout : liste variée, création et ses refus, fiches et jours de travail
// (simples, alternés, illisibles), congés, visibilité, évaluation, échecs de
// chaque geste, délai de retrait.
//
// ⚠ POURQUOI UN OUTIL. Le lot 2b (dette 202) a sorti ~190 textes de la page
// vers les dictionnaires. Deux preuves en dépendent, et elles doivent voir la
// page dans les MÊMES états :
//   - la parité du français, au caractère, entre la page d'avant et celle
//     d'après (faite une fois au lot 2b, spec §9.4) ;
//   - tests/prestataires-i18n.test.js : aucun texte en dur, et l'anglais ou
//     l'espagnol sans phrase française.
// Chaque scénario rend une « photo » : le texte visible (hors script et
// style, blancs réduits), les attributs lus par l'hôte (`title`,
// `placeholder`, `aria-label`), et le journal des `alert`, `confirm` et
// textes passagers (bandeau, « Enregistrement… »).
//
// Les données sont en ASCII et ne sont des mots d'aucune langue d'écran
// (« Qerr1 », « Zorglub »…) — sauf les prénoms et les biens —, pour que la
// recherche d'un texte en dur ne puisse pas se cacher derrière une donnée.
const fs = require('fs')
const path = require('path')
const vm = require('vm')
const { JSDOM } = require('jsdom')
const { installerI18n, installerI18nCrochets } = require('./i18n-banc')

const RACINE = path.join(__dirname, '..', '..')
const PAGE = path.join(RACINE, 'apps/menages/prestataires.html')

const EXPOSE = ['renderPrestataires', 'renderPropCheckboxes', 'editPrestataire', 'createPrestataire',
  'saveEdit', 'deletePrestataire', 'resetForm', 'loadProperties', 'loadPrestataires',
  'chargerReglageRetrait', 'enregistrerReglageRetrait', 'peindreAvertCanaux', 'majEtatDesRangs',
  'enregistrerRecurrence', 'basculerAlternance', 'inverserAncrage', 'basculerPlage', 'poserConge',
  'retirerConge', 'reglerVisibilite', 'chargerReglagesAvis', 'ecrireReglageAvis', 'showToast',
  'coordonneesSaisissables', 'peindreMois', 'peindreDispo']

async function monter (fichier = PAGE, langue = 'fr') {
  const html = fs.readFileSync(fichier, 'utf8')
  const m = /<script type="module">([\s\S]*?)<\/script>/.exec(html)
  let src = m[1]
    .replace(/^\s*import .*$/gm, '')
    .replace(/^\s*await exigerCompteProprePage\(.*$/gm, '')
    .replace(/^\s*initErrorHandler\(\)\s*$/gm, '')
    .replace(/^\s*init\(\)\s*$/gm, '')
  src += `
    globalThis.__p = { ${EXPOSE.join(', ')},
      poser (o) {
        if ('properties' in o) properties = o.properties
        if ('liaisons' in o) liaisons = o.liaisons
        if ('prestataires' in o) prestataires = o.prestataires
        if ('profils' in o) prestatairesProfils = o.profils
        if ('rapprochementSur' in o) rapprochementSur = o.rapprochementSur
        currentSession = { access_token: 'jwt', user: { id: 'compte-1', email: 'hote@exemple.fr' } }
      },
      dispo () { return dispo },
      reglerMois (n) { dispo.mois = n }
    }`
  const dom = new JSDOM(html, { url: 'https://hotesmart.vercel.app/apps/menages/prestataires', runScripts: 'outside-only' })
  const w = dom.window
  const journal = []
  w.alert = (x) => journal.push('ALERT ' + x)
  w.confirm = (x) => { journal.push('CONFIRM ' + x); return true }
  w.setTimeout = (f) => 0
  const conf = { api: {}, supa: {}, bus: null }
  w.__conf = conf
  w.fetch = async (url, opts) => {
    const corps = JSON.parse((opts && opts.body) || 'null')
    const cle = String(url).split('?')[0] + (corps && corps.action ? '#' + corps.action : '') + '#' + ((opts && opts.method) || 'GET')
    const rep = conf.api[cle] || conf.api[String(url).split('?')[0]] || { ok: true, status: 200, body: { ok: true } }
    if (rep.jeter) throw new Error('reseau')
    return { ok: rep.ok !== false, status: rep.status || (rep.ok === false ? 500 : 200), json: async () => rep.body }
  }
  w.supabase = {
    from (table) {
      const q = { table, op: 'select' }
      const fin = () => {
        const k = table + '#' + q.op
        return Promise.resolve(conf.supa[k] || { data: q.op === 'select' ? [] : null, error: null })
      }
      const chain = {
        select () { return chain }, update () { q.op = 'update'; return chain }, delete () { q.op = 'delete'; return chain },
        upsert () { q.op = 'upsert'; return fin() },
        order () { return fin() }, maybeSingle () { return fin() },
        eq () { return Object.assign(fin(), chain) }
      }
      return chain
    }
  }
  w.hsBus = { demander: async () => conf.bus || { ok: false } }
  if (langue === 'crochets') installerI18nCrochets(w)
  else if (langue) installerI18n(w, langue)
  if (w.I18n) w.I18n.apply(w.document)
  // Les textes passagers (bandeau, « Enregistrement… ») : chacun est noté au
  // moment où il s'écrit, même s'il est remplacé juste après.
  const obs = new w.MutationObserver(recs => { for (const r of recs) for (const n of r.addedNodes) journal.push('PASSAGE ' + r.target.id + ' ' + n.textContent) })
  for (const id of ['copy-toast', 'retrait-etat']) obs.observe(w.document.getElementById(id), { childList: true })
  vm.runInContext(src, dom.getInternalVMContext())
  return { w, p: w.__p, journal, conf }
}

const attendre = () => new Promise(r => setImmediate(r))
async function reposer () { for (let i = 0; i < 6; i++) await attendre() }

// ⚠ LES NŒUDS DE TEXTE SONT SÉPARÉS PAR UNE ESPACE (relecture 1 du lot 2b,
// constat 2) : `textContent` collait les cases voisines — « MTWTFSS » pour la
// ligne des jours —, et l'exemption qu'il fallait alors laisser aux lettres
// collées laissait passer un « SMS » en dur. Chaque lettre est maintenant un
// mot à elle seule. Les blancs sont réduits ensuite : deux pages qui disent la
// même chose avec un découpage différent ont la même photo.
// ⚠ ET UN ÉLÉMENT INJECTÉ SE COMPTE (constat 4) : une donnée piégée qui devient
// du HTML laisse un `[data-pwn]` dans le document.
function photo (w, journal) {
  const corps = w.document.body.cloneNode(true)
  corps.querySelectorAll('script, style').forEach(e => e.remove())
  const attrs = []
  corps.querySelectorAll('*').forEach(e => {
    for (const a of ['title', 'placeholder', 'aria-label']) if (e.hasAttribute(a)) attrs.push(`@${a}=${e.getAttribute(a)}`)
  })
  const morceaux = []
  const parcours = w.document.createTreeWalker(corps, w.NodeFilter.SHOW_TEXT)
  for (let n = parcours.nextNode(); n; n = parcours.nextNode()) morceaux.push(n.data)
  const texte = morceaux.join(' ').replace(/\s+/g, ' ').trim()
  const injectes = w.document.querySelectorAll('[data-pwn]').length
  const j = journal.splice(0).join('\n')
  return texte + '\n' + attrs.join('\n') + '\n' + j + (injectes ? `\nINJECTION ${injectes}` : '')
}

const lundi = (decal) => { const d = new Date(); const u = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), 12)); u.setUTCDate(u.getUTCDate() - ((u.getUTCDay() + 6) % 7) + 7 * decal); return u.toISOString().slice(0, 10) }
const dans = (n) => { const d = new Date(); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10) }

// ⚠ LES DONNÉES PASSENT PAR `D`, et `D` peut les PIÉGER (relecture 1 du lot 2b,
// constat 4) : chaque nom, libellé, motif, auteur et message du serveur porte
// alors du HTML, du gras `**` et une variable `{n}`. Aucun ne doit devenir un
// élément du document — la photo compte les `[data-pwn]`.
const PIEGE = (x) => `${x}<img src=x data-pwn="1" onerror="window.__pwn=1">**g**{n}`
// Piégées, les données portent aussi un congé dont les dates NE SONT PAS des
// dates : `dateLisible` les rend alors telles quelles, et elles traversent le
// gras de `riche()` — le seul chemin par lequel une donnée y arrive.
function donnees (D, piege = false) {
  const BIENS = [{ id: '101', uuid: 'u-101', name: D('Studio') }, { id: '102', uuid: 'u-102', name: D('Chalet') }, { id: '103', uuid: 'u-103', name: D('Loft') }]
  const PROFILS = [
  { id: 'p1', prenom: D('Regina'), nom: D('Martin'), actif: true, public_token_id: 't1', telephone: '0600000001', email: null, notif_sms: true, notif_email: true, permissions: { self_availability: 'write' } },
  { id: 'p2', prenom: D('Ana Lopez'), nom: null, actif: true, public_token_id: 't2', telephone: null, email: 'ana@x.fr', notif_sms: false, notif_email: true, permissions: null },
  { id: 'p3', prenom: D('Lola'), nom: null, actif: false, public_token_id: 't3', telephone: null, email: null, permissions: { self_availability: 'none' } },
  { id: 'p4', prenom: D('Regina'), nom: D('Bernard'), actif: true, public_token_id: 't5', telephone: null, email: null, permissions: { self_availability: 'write' } }
]
  const TOKENS = [
  { id: 't1', token: 'aaa', label: D('Regina Martin'), visibility_days: 14, ratio_periode: '30j', property_ids: ['101', '102'] },
  { id: 't2', token: 'bbb', label: D('Ana Lopez'), visibility_days: 60, ratio_periode: 'bizarre', property_ids: [] },
  { id: 't3', token: 'ccc', label: D('Lola'), ratio_periode: '6mois', property_ids: ['103'] },
  { id: 't4', token: 'ddd', label: D('Zorglub Quux'), ratio_periode: 'toujours', property_ids: ['101'] },
  { id: 't6', token: 'fff', label: '', ratio_periode: '30j', property_ids: ['999'] },
  { id: 't5', token: 'eee', label: D('Regina Bernard'), visibility_days: 7, ratio_periode: '15j', property_ids: ['101', '102', '103'] }
]
  const LIAISONS = [
  { provider_id: 'p1', property_id: '101', requires_ack: false, rang: 1, weekdays: [1, 2, 3] },
  { provider_id: 'p1', property_id: '102', requires_ack: true, rang: 2, weekdays: null },
  { provider_id: 'p4', property_id: '101', requires_ack: false, rang: 1, weekdays: [] },
  { provider_id: 'p4', property_id: '102', requires_ack: false, rang: 3, weekdays: [6, 0] },
  { provider_id: 'p4', property_id: '103', requires_ack: true, rang: 1, weekdays: [5] },
  { provider_id: 'p2', property_id: '103', requires_ack: true, rang: 2, weekdays: [1] }
]

  const DISPOS = {
  vide: { regles: [], exceptions: [], conges: [], visibilite: { par_bien: false, profils_vus: [], regle_le: null } },
  hebdo: { regles: [{ id: 'r1', jours: [1, 3, 5], cadence: 1, ancre: lundi(0), active: true }], exceptions: [{ id: 'e1', date: dans(3), available: false }],
    conges: [{ id: 'c1', debut: dans(10), fin: dans(14), motif: D('Ski'), source: 'prestataire' }, { id: 'c2', debut: dans(30), fin: dans(31), motif: '', source: 'hote' }]
      .concat(piege ? [{ id: 'c3', debut: D('jour'), fin: D('jour'), motif: '', source: 'hote' }] : []),
    visibilite: { par_bien: true, profils_vus: ['p4', 'p3'], regle_le: '2026-11-20T10:00:00Z', regle_par: D('Thierry') } },
  alterne: { regles: [{ id: 'r2', jours: [1, 2], cadence: 2, ancre: lundi(0), active: true, source: 'prestataire', created_at: '2026-12-01T00:30:00Z' },
    { id: 'r3', jours: [4], cadence: 2, ancre: lundi(1), active: true }], exceptions: [], conges: [],
    visibilite: { par_bien: false, profils_vus: ['p3'], regle_le: '2026-10-02T08:00:00Z' } },
  alterneVideB: { regles: [{ id: 'r2', jours: [1, 2], cadence: 2, ancre: lundi(0), active: true }], exceptions: [], conges: [], visibilite: null },
  opaque: { regles: [{ id: 'r4', jours: null, cadence: 1, ancre: lundi(0), active: true }], exceptions: [], conges: [], visibilite: { par_bien: false, profils_vus: [], regle_le: null } },
  opaqueEtHebdo: { regles: [{ id: 'r4', jours: null, active: true }, { id: 'r5', jours: [2], cadence: 1, ancre: lundi(0), active: true }], exceptions: [], conges: [], visibilite: null }
}
  return { BIENS, PROFILS, TOKENS, LIAISONS, DISPOS }
}
const { BIENS, PROFILS, TOKENS } = donnees(x => x)

async function scenarios (fichier = PAGE, langue = 'fr', { piege = false } = {}) {
  const D = piege ? PIEGE : (x) => x
  const { BIENS, PROFILS, TOKENS, LIAISONS, DISPOS } = donnees(D, piege)
  const sorties = []
  const prendre = (nom, b) => sorties.push(`=== ${nom}\n` + photo(b.w, b.journal))
  const neuf = async (o = {}) => {
    const b = await monter(fichier, langue)
    b.p.poser({ properties: BIENS, liaisons: LIAISONS, prestataires: TOKENS, profils: PROFILS, rapprochementSur: true, ...o })
    // Les relectures (`rechargerTout`) retrouvent le même compte.
    b.conf.api['/api/menages#GET'] = { ok: true, body: { properties: o.properties || BIENS, liaisons: LIAISONS, prestataires: o.profils || PROFILS } }
    b.conf.supa['public_tokens#select'] = { data: o.prestataires || TOKENS, error: null }
    return b
  }
  // 1. La liste, variée ; puis vide.
  { const b = await neuf(); b.p.renderPrestataires(); b.p.renderPropCheckboxes(); prendre('liste', b) }
  { const b = await neuf({ prestataires: [] }); b.p.renderPrestataires(); prendre('liste vide', b) }
  { const b = await neuf({ properties: [] }); b.p.renderPropCheckboxes(); prendre('aucun bien', b) }
  { const b = await neuf({ liaisons: [] }); b.p.renderPropCheckboxes(); b.p.majEtatDesRangs(); prendre('aucune personne d office nulle part', b) }
  { const b = await neuf({ profils: [PROFILS[0]] }); b.p.renderPropCheckboxes()
    b.conf.api['/api/disponibilites#GET'] = { ok: true, body: DISPOS.vide }; b.conf.bus = { ok: true, data: null }
    b.p.editPrestataire('t1'); await reposer(); prendre('seule prestataire, réglages d évaluation illisibles', b) }
  // 2. Les erreurs de chargement.
  for (const [nom, rep] of [['réseau', { jeter: true }], ['401', { ok: false, status: 401 }], ['500', { ok: false, status: 500 }]]) {
    const b = await neuf(); b.conf.api['/api/menages#GET'] = rep; await b.p.loadProperties(); prendre('chargement ' + nom, b)
  }
  { const b = await neuf(); b.conf.supa['public_tokens#select'] = { data: null, error: { message: D('Qerr0') } }; await b.p.loadPrestataires(); prendre('liste en erreur', b) }
  // 3. Le formulaire de création, et ses refus.
  { const b = await neuf(); b.p.renderPropCheckboxes(); b.w.document.getElementById('btn-show-form').click?.(); b.p.resetForm(); prendre('formulaire vierge', b)
    const d = b.w.document
    d.getElementById('presta-phone').value = '0612'; d.getElementById('presta-phone').dispatchEvent(new b.w.Event('input'))
    prendre('création, numéro saisi', b)
    d.getElementById('presta-notif-email').checked = true; d.getElementById('presta-notif-email').dispatchEvent(new b.w.Event('change'))
    prendre('création, e-mail coché sans adresse', b)
    d.getElementById('presta-phone').value = ''; d.getElementById('presta-phone').dispatchEvent(new b.w.Event('input'))
    d.getElementById('presta-notif-sms').checked = true; d.getElementById('presta-notif-sms').dispatchEvent(new b.w.Event('change'))
    prendre('création, deux canaux sans coordonnée', b)
    d.getElementById('presta-notif-sms').checked = false; d.getElementById('presta-notif-sms').dispatchEvent(new b.w.Event('change'))
    d.getElementById('presta-notif-email').checked = false; d.getElementById('presta-notif-email').dispatchEvent(new b.w.Event('change'))
    prendre('création, aucun canal', b)
    await b.p.createPrestataire(); prendre('refus prénom', b)
    d.getElementById('presta-prenom').value = D('Marie'); await b.p.createPrestataire(); prendre('refus nom', b)
    d.getElementById('presta-nom').value = D('Dupont'); d.getElementById('presta-prenom').value = D('Marie') + ' ' + D('Dupont'); await b.p.createPrestataire(); prendre('refus nom en double', b)
    d.getElementById('presta-prenom').value = D('Marie')
    for (const p of BIENS) d.getElementById('prop-' + p.id).checked = false
    b.p.majEtatDesRangs(); await b.p.createPrestataire(); prendre('refus aucun bien', b)
    d.getElementById('prop-101').checked = true
    d.querySelectorAll('.jour-101').forEach(c => { c.checked = false })
    d.getElementById('ack-101').value = '0'; b.p.majEtatDesRangs(); prendre('aucun jour, d office', b)
    d.getElementById('ack-101').value = '1'; b.p.majEtatDesRangs(); prendre('aucun jour, confirme', b)
    d.getElementById('prop-102').checked = true; d.getElementById('prop-103').checked = true; b.p.majEtatDesRangs(); prendre('plus personne d office, plusieurs', b)
    // Création : les échecs, puis la réussite.
    b.conf.api['/api/membres#create#POST'] = { ok: false, status: 400, body: { error: D('Qerr1') } }
    await b.p.createPrestataire(); prendre('création refusée', b)
    b.conf.api['/api/membres#create#POST'] = { ok: true, body: { profil: {} } }
    await b.p.createPrestataire(); prendre('création incomplète', b)
    b.conf.api['/api/membres#create#POST'] = { ok: true, body: { profil: { id: 'p9' }, lien: null } }
    b.conf.api['/api/menages#liaisons#POST'] = { ok: false, status: 500, body: { error: D('Qerr2') } }
    await b.p.createPrestataire(); prendre('création sans lien, liaisons en échec', b)
  }
  { const b = await neuf(); b.p.renderPropCheckboxes(); const d = b.w.document
    d.getElementById('presta-prenom').value = D('Marie'); d.getElementById('presta-nom').value = D('Dupont')
    b.conf.api['/api/membres#create#POST'] = { ok: true, body: { profil: { id: 'p9' }, lien: 'https://x/apps/menages/public?token=zzz' } }
    b.conf.api['/api/menages#liaisons#POST'] = { ok: true, body: { ok: true, sans_referent: ['102', '103'] } }
    b.conf.supa['public_tokens#update'] = { data: null, error: { message: D('Qerr10') } }
    await b.p.createPrestataire(); prendre('création, réglages non enregistrés', b)
    b.conf.supa['public_tokens#update'] = { data: null, error: null }
    d.getElementById('presta-prenom').value = D('Marie'); d.getElementById('presta-nom').value = D('Dupont')
    b.conf.api['/api/menages#liaisons#POST'] = { ok: true, body: { ok: true, sans_referent: [] } }
    await b.p.createPrestataire(); prendre('création réussie', b)
    b.conf.api['/api/membres#create#POST'] = { jeter: true }
    d.getElementById('presta-prenom').value = D('Marie'); d.getElementById('presta-nom').value = D('Dupont')
    await b.p.createPrestataire(); prendre('création, réseau', b)
  }
  { const b = await neuf({ properties: [] }); const d = b.w.document
    d.getElementById('presta-prenom').value = D('Marie'); d.getElementById('presta-nom').value = D('Dupont')
    await b.p.createPrestataire(); prendre('refus biens non chargés', b) }
  { const b = await neuf({ properties: [{ id: '101', name: 'Studio' }] }); b.p.renderPropCheckboxes(); const d = b.w.document
    d.getElementById('presta-prenom').value = D('Marie'); d.getElementById('presta-nom').value = D('Dupont')
    await b.p.createPrestataire(); prendre('refus bien inconnu', b) }
  // 4. Les fiches, chacune avec ses jours de travail.
  const fiches = [['t1', 'hebdo'], ['t2', 'vide'], ['t3', 'alterne'], ['t4', 'vide'], ['t5', 'opaque'], ['t5', 'alterneVideB'], ['t1', 'opaqueEtHebdo']]
  for (const [tok, dispoNom] of fiches) {
    const b = await neuf(); b.p.renderPropCheckboxes()
    b.conf.api['/api/disponibilites#GET'] = { ok: true, body: DISPOS[dispoNom] }
    b.conf.bus = tok === 't1' ? { ok: true, data: { eval_scope: 'selon_grille', eval_power: 'valider' } }
      : tok === 't3' ? { ok: true, data: { ok: false, erreur: D('Qerr3') } }
        : tok === 't2' ? { ok: true, data: { eval_scope: 'aucun', eval_power: 'soumettre' } } : { ok: false }
    b.p.editPrestataire(tok); await reposer(); prendre(`fiche ${tok} ${dispoNom}`, b)
    if (b.p.dispo()) { b.p.reglerMois(1); b.p.peindreMois(); prendre(`fiche ${tok} ${dispoNom}, mois suivant`, b) }
  }
  { const b = await neuf({ rapprochementSur: false, profils: [] }); b.p.renderPropCheckboxes(); b.p.editPrestataire('t1'); await reposer(); prendre('fiche sans rapprochement', b)
    await b.p.deletePrestataire('t1'); prendre('suppression sans rapprochement', b) }
  { const b = await neuf(); b.p.renderPropCheckboxes(); b.conf.api['/api/disponibilites#GET'] = { ok: false, status: 503, body: null }
    b.p.editPrestataire('t1'); await reposer(); prendre('jours illisibles', b) }
  // 5. Les gestes des jours de travail, en échec puis réussis.
  { const b = await neuf(); b.p.renderPropCheckboxes(); b.conf.api['/api/disponibilites#GET'] = { ok: true, body: DISPOS.alterne }
    b.p.editPrestataire('t3'); await reposer()
    b.conf.api['/api/disponibilites#retirerRegle#POST'] = { ok: false, status: 500, body: null }
    await b.p.enregistrerRecurrence(); prendre('récurrence, retrait en échec', b)
    await b.p.basculerAlternance(false); prendre('bascule, retrait en échec', b)
    await b.p.inverserAncrage(); prendre('inversion, retrait en échec', b)
    b.conf.api['/api/disponibilites#retirerRegle#POST'] = { ok: true, body: { ok: true } }
    b.conf.api['/api/disponibilites#poserRegle#POST'] = { ok: false, status: 400, body: { error: D('Qerr4') } }
    await b.p.enregistrerRecurrence(); prendre('récurrence, pose en échec', b)
    await b.p.basculerAlternance(true); prendre('bascule, pose en échec', b)
    await b.p.inverserAncrage(); prendre('inversion, pose en échec', b)
    b.conf.api['/api/disponibilites#poserRegle#POST'] = { ok: true, body: { ok: true } }
    await b.p.basculerAlternance(true); prendre('bascule vers alterné', b)
    await b.p.basculerAlternance(false); prendre('bascule vers simple', b)
    b.conf.api['/api/disponibilites#poserException#POST'] = { ok: false, status: 503, body: { error: D('Qerr5') } }
    await b.p.basculerPlage(dans(2), dans(4)); prendre('plage en échec', b)
    await b.p.poserConge(); prendre('congé sans dates', b)
    b.w.document.getElementById('conge-du').value = dans(5); b.w.document.getElementById('conge-au').value = dans(6)
    b.conf.api['/api/disponibilites#poserConge#POST'] = { ok: false, status: 400, body: null }
    await b.p.poserConge(); prendre('congé en échec', b)
    b.conf.api['/api/disponibilites#poserConge#POST'] = { ok: true, body: { ok: true } }
    await b.p.poserConge(); prendre('congé posé', b)
    b.conf.api['/api/disponibilites#retirerConge#POST'] = { ok: false, status: 400, body: null }
    await b.p.retirerConge('c1'); prendre('congé non retiré', b)
    b.conf.api['/api/disponibilites#reglerVisibilite#POST'] = { ok: false, status: 400, body: null }
    await b.p.reglerVisibilite(); prendre('visibilité en échec', b)
    b.conf.api['/api/disponibilites#reglerVisibilite#POST'] = { ok: true, body: { visibilite: { par_bien: true, profils_vus: [], regle_le: '2026-12-01T10:00:00Z' } } }
    await b.p.reglerVisibilite(); prendre('visibilité réglée', b)
  }
  // 6. L'évaluation : écriture refusée, puis réussie.
  { const b = await neuf(); b.p.renderPropCheckboxes(); b.conf.bus = { ok: true, data: { eval_scope: 'selon_grille', eval_power: 'soumettre' } }
    b.p.editPrestataire('t1'); await reposer()
    b.conf.bus = { ok: true, data: { ok: false } }; await b.p.ecrireReglageAvis('eval_power', 'valider'); prendre('évaluation refusée sans motif', b)
    b.conf.bus = { ok: true, data: { eval_scope: 'aucun', eval_power: 'soumettre' } }; await b.p.ecrireReglageAvis('eval_scope', 'aucun'); prendre('évaluation enregistrée', b) }
  // 7. La modification et la suppression.
  { const b = await neuf(); b.p.renderPropCheckboxes(); b.p.editPrestataire('t1'); await reposer()
    b.conf.api['/api/membres#update#POST'] = { ok: false, status: 400, body: { error: D('Qerr6') } }
    await b.p.saveEdit('t1'); prendre('modification refusée', b)
    b.conf.api['/api/membres#update#POST'] = { ok: true, body: { ok: true } }
    b.conf.supa['public_tokens#update'] = { data: null, error: { message: D('Qerr10') } }
    await b.p.saveEdit('t1'); prendre('modification incomplète', b)
    b.p.editPrestataire('t4'); await reposer(); await b.p.saveEdit('t4'); prendre('modification sans profil, en échec', b)
    b.conf.supa['public_tokens#update'] = { data: null, error: null }
    b.p.editPrestataire('t4'); await reposer(); await b.p.saveEdit('t4'); prendre('modification sans profil', b)
    b.p.editPrestataire('t1'); await reposer(); await b.p.saveEdit('t1'); prendre('modification réussie', b)
    b.conf.api['/api/membres#deactivate#POST'] = { ok: false, status: 403, body: { error: D('Qerr7') } }
    await b.p.deletePrestataire('t1'); prendre('retrait refusé', b)
    b.conf.api['/api/membres#deactivate#POST'] = { ok: true, body: { ok: true } }
    b.conf.api['/api/menages#liaisons#POST'] = { ok: false, status: 500, body: null }
    await b.p.deletePrestataire('t1'); prendre('retrait, biens non libérés', b)
    b.conf.supa['public_tokens#delete'] = { data: null, error: { message: D('Qerr8') } }
    await b.p.deletePrestataire('t4'); prendre('suppression d un lien en échec', b) }
  // 8. Le délai de retrait.
  for (const [nom, rep] of [['erreur', { data: null, error: { message: D('Qerr0') } }], ['aucune ligne', { data: null, error: null }], ['36 h', { data: { retrait_delai_heures: 36 }, error: null }], ['0 h', { data: { retrait_delai_heures: 0 }, error: null }]]) {
    const b = await neuf(); b.conf.supa['menage_reglages#select'] = rep; await b.p.chargerReglageRetrait(); prendre('retrait ' + nom, b)
  }
  { const b = await neuf(); await b.p.chargerReglageRetrait(); const champ = b.w.document.getElementById('retrait-delai')
    champ.value = '0'; await b.p.enregistrerReglageRetrait(); prendre('retrait enregistré 0', b)
    champ.value = '48'; await b.p.enregistrerReglageRetrait(); prendre('retrait enregistré 48', b)
    b.conf.supa['menage_reglages#upsert'] = { error: { message: D('Qerr9') } }; champ.value = '12'; await b.p.enregistrerReglageRetrait(); prendre('retrait refusé', b)
    b.p.showToast(); prendre('bandeau par défaut', b) }
  return sorties
}

module.exports = { PAGE, monter, scenarios, photo, donnees, BIENS, PROFILS, TOKENS }
