// tests/outils/banc-reglages.js
// LE BANC DE LA PAGE RÉGLAGES (refonte V5, étape 1) : il exécute le VRAI module
// de `pages/settings.html` dans un vrai DOM (jsdom), avec le VRAI module de
// traduction (`shared/i18n/i18n.modele.js`) et les VRAIS dictionnaires, et
// enregistre ce qui part au réseau.
//
// ⚠ MÊME MÉTHODE QUE tests/outils/banc-charges.js : on n'en recopie rien. Le
// corps du module est pris tel quel ; seuls ses `import` statiques sont
// retirés, et leurs symboles injectés.
//
// ⚠ LE MODULE DE TRADUCTION EST LE VRAI, ET C'EST VOULU. Un `t()` minimal
// rendrait la clé à la place d'un pluriel ICU (« {n, plural, …} ») et
// laisserait passer un texte qui, à l'écran, n'existe pas.

const fs = require('fs')
const path = require('path')
const { JSDOM } = require('jsdom')

const RACINE = path.join(__dirname, '..', '..')
const lire = (...p) => fs.readFileSync(path.join(RACINE, ...p), 'utf8')

const MOI = '11111111-1111-4111-8111-111111111111'

// Un double du module de notifications (`shared/push-appareil.js`) : chaque
// appel RÉSEAU est noté dans `journal.push`, les lectures locales non.
function pushParDefaut (journal, etat) {
  return {
    pris: () => true,
    iphoneHorsAppli: () => false,
    plateforme: () => 'android',
    bloquee: () => false,
    async etatServeur (j) { journal.push.push(['etatServeur', j]); return JSON.parse(JSON.stringify(etat)) },
    async abonnementActuel () { return null },
    async empreinte () { return null },
    async abonner () { journal.push.push(['abonner']); return { ok: false, motif: 'refusee' } },
    async essai (j) { journal.push.push(['essai', j]); return { ok: true, envoyes: 1 } },
    async retirer (j, id) { journal.push.push(['retirer', id]); return { ok: true } },
    async oublierAppareil (j) { journal.push.push(['oublierAppareil', j]) },
    async enregistrerReglages (j, corps) { journal.push.push(['enregistrerReglages', corps]); return { ok: true, evenements: corps.evenements, plages: corps.plages } },
    async contact (j, corps) { journal.push.push(['contact', corps]); return { ok: true } }
  }
}

/**
 * @param o.url        adresse de la page (`/settings`, `/settings?onglet=…`)
 * @param o.hote       nom d'hôte (`hotesmart.vercel.app` par défaut)
 * @param o.etroit     vrai : un téléphone (`max-width: 899px`)
 * @param o.langue     langue de l'écran (`fr` par défaut)
 * @param o.P          méthodes du module de notifications qui remplacent le double
 * @param o.etatPush   état servi par `P.etatServeur` (s'il n'est pas remplacé)
 * @param o.membres    méthodes de `api.membres` qui remplacent le double
 * @param o.confirmer  réponse de `confirm` (fonction du texte ; vrai par défaut)
 * @param o.Notification  l'objet `Notification` du navigateur
 * @param o.supabase   méthodes de `supabase.auth` qui remplacent le double
 * @param o.utilisateur  l'utilisateur que rend `getUser` (celui de la session par défaut)
 * @param o.fetch(url, opts) → { status, corps } pour un `fetch` direct de la page
 * @param o.garde      remplace la garde de compte propre (peut ne jamais rendre
 *                     la main : le banc n'attend alors pas la fin d'`init`)
 * @param o.i18nEnPanne vrai : les dictionnaires ne se chargent pas
 * @param o.sansI18n   vrai : le script des traductions n'est pas chargé du tout
 * @param o.sansSession vrai : `requireAuth` ne trouve pas de session
 * @param o.assistant  le double de l'assistant de connexion des plateformes
 *                     ({ openConnexions, bootstrapAirbnbReturn }) ; noté dans
 *                     `journal.assistant`
 * @param o.referent   référent du document (`android-app://com.hotesmart.app/` :
 *                     la page s'ouvre dans l'application Android, PWA lot 5)
 * @param o.applicationNotee vrai : la session de l'onglet a déjà noté
 *                     l'application (`sessionStorage`), le référent étant une
 *                     autre page du site
 * @param o.minuteurs  vrai : garder le vrai `setTimeout` (faux par défaut, pour
 *                     que le message « ok » de quatre secondes ne retienne pas
 *                     le processus)
 */
async function monter (o = {}) {
  const html = lire('pages/settings.html')
  const corps = html.slice(html.indexOf('<body>') + 6, html.indexOf('<script src="/shared/i18n/i18n.js">'))
  const hote = o.hote || 'hotesmart.vercel.app'
  const options = { url: `https://${hote}${o.url || '/settings'}`, runScripts: 'outside-only', pretendToBeVisual: true }
  if (o.referent) options.referrer = o.referent
  const dom = new JSDOM(`<!doctype html><html><body>${corps}</body></html>`, options)
  const w = dom.window
  if (o.applicationNotee) w.sessionStorage.setItem('hs_app_android', '1')
  const journal = { fetch: [], membres: [], push: [], auth: [], lectures: [], confirmations: [], menus: [], gardes: 0, titresGarde: [], purges: 0, sorties: 0, assistant: [], defilements: [], navigations: [] }
  // Chaque retour en haut de page (`window.scrollTo`, que jsdom n'a pas).
  journal.hauts = []
  // Les deux, dans l'ORDRE où la page les fait : 'haut', puis l'id de la carte
  // (relecture des correctifs de recette, T1).
  journal.ordreDefilements = []

  // Le réseau : les dictionnaires depuis le disque, le reste par `o.fetch`.
  w.fetch = async (url, opts = {}) => {
    const u = String(url)
    if (u.startsWith('/shared/i18n/')) {
      if (o.i18nEnPanne) return { ok: false, status: 503, json: async () => ({}) }
      const fichier = u.slice('/shared/i18n/'.length).split('?')[0]
      return { ok: true, status: 200, json: async () => JSON.parse(lire('shared/i18n', fichier)) }
    }
    const entree = { url: u, methode: opts.method || 'GET', corps: typeof opts.body === 'string' ? JSON.parse(opts.body) : null, entetes: opts.headers || {} }
    journal.fetch.push(entree)
    const r = o.fetch ? await o.fetch(u, opts) : { status: 404, corps: { error: 'inconnu' } }
    return { ok: r.status >= 200 && r.status < 300, status: r.status, json: async () => r.corps }
  }
  try { w.localStorage.setItem('hs.lang', o.langue || 'fr') } catch { /* rien */ }
  if (!o.sansI18n) w.eval(lire('shared/i18n/i18n.modele.js'))

  // jsdom ne sait pas défiler : on note seulement QUI on fait défiler.
  w.Element.prototype.scrollIntoView = function () { journal.defilements.push(this.id); journal.ordreDefilements.push(this.id) }
  w.confirm = (texte) => { journal.confirmations.push(texte); return o.confirmer ? o.confirmer(texte) : true }
  w.scrollTo = (x, y) => { journal.hauts.push([x, y]); journal.ordreDefilements.push('haut') }
  // Un écran étroit qu'on peut ÉLARGIR (`banc.elargir()`) : une tablette qu'on
  // tourne. La liste des écouteurs est celle que la page pose.
  const ecouteurs = []
  const ecran = { etroit: !!o.etroit }
  if (o.etroit) {
    w.matchMedia = (q) => ({
      get matches () { return /max-width:\s*899px/.test(q) && ecran.etroit },
      media: q,
      addEventListener (type, fn) { if (type === 'change') ecouteurs.push(fn) }
    })
  }
  if (!o.minuteurs) w.setTimeout = () => 0
  w.Notification = o.Notification || { permission: 'default' }
  w.HSNav = {
    renderMenu (opts) { journal.menus.push(opts) },
    render () {},
    renderLangSelector () {}
  }
  Object.defineProperty(w.navigator, 'clipboard', { configurable: true, value: { writeText: async () => {} } })

  const etatPush = o.etatPush || { ok: true, pret: true, appareils: [] }
  const P = { ...pushParDefaut(journal, etatPush), ...(o.P || {}) }
  const session = {
    access_token: 'jeton-a',
    user: { id: MOI, email: 'thierry@exemple.test', created_at: '2026-04-15T10:00:00Z' }
  }
  const auth = {
    async getSession () { return { data: { session } } },
    async signInWithPassword (x) { journal.auth.push(['signInWithPassword', x]); return { error: null } },
    async updateUser (x) { journal.auth.push(['updateUser', x]); return { error: null } },
    async signOut () { journal.auth.push(['signOut']) },
    ...(o.supabase || {})
  }
  const membres = {
    async list () { journal.membres.push(['list']); return { profils: [], biens: [] } },
    async lien (id) { journal.membres.push(['lien', id]); return { lien: 'https://lien.test/' + id } },
    async creer (p) { journal.membres.push(['creer', p]); return { profil: { id: 'nouveau' }, lien: 'https://lien.test/nouveau' } },
    async modifier (p) { journal.membres.push(['modifier', p]); return {} },
    async desactiver (id) { journal.membres.push(['desactiver', id]); return {} },
    async reactiver (id) { journal.membres.push(['reactiver', id]); return {} },
    async regenerer (id) { journal.membres.push(['regenerer', id]); return { lien: 'https://lien.test/r' } },
    ...(o.membres || {})
  }

  Object.assign(w, {
    requireAuth: async () => (o.sansSession ? null : session),
    signOut: async () => { journal.sorties++ },
    supabase: { auth },
    // L'utilisateur relu au serveur à l'ouverture de « Mon compte ».
    getUser: async () => { journal.lectures.push('getUser'); return o.utilisateur || session.user },
    purgerCachesLocaux: async () => { journal.purges++ },
    ENV: { supabaseUrl: 'https://sb.test' },
    api: { membres },
    compteCourant: () => MOI,
    peutLire: () => true,
    estTitulaire: () => true,
    comptes: () => [],
    basculerVers: () => {},
    exigerCompteProprePage: async (opts) => { journal.gardes++; journal.titresGarde.push(opts && opts.nomPage); return o.garde ? o.garde(opts) : true },
    P
  })

  // ⚠ LE MODULE DE LA RUBRIQUE CONNEXIONS EST LE VRAI (shared/reglages-connexions.js) :
  // il n'importe rien, on retire seulement ses `export` pour l'exécuter ici.
  w.eval(lire('shared/reglages-connexions.js').replace(/^export (const|function|async function) /gm, '$1 '))
  // ⚠ LE MODULE DE LA RUBRIQUE ABONNEMENT EST LE VRAI AUSSI
  // (shared/reglages-abonnement.js) ; seule sa navigation vers Stripe est
  // remplacée, pour être NOTÉE au lieu d'être subie.
  w.eval(lire('shared/reglages-abonnement.js').replace(/^export (const|function|async function) /gm, '$1 '))
  // La VRAIE règle de l'application Android, sans ses `export`, et sans rien
  // poser d'autre dans la portée de la page.
  w.estAppAndroid = w.eval(`(function () {\n${lire('shared/app-android.js').replace(/^export /gm, '')}\nreturn estAppAndroid\n})()`)
  w.allerVers = (url) => { journal.navigations.push(url) }
  // L'assistant de connexion des plateformes, chargé à la demande en vrai
  // (shared/reglages-assistant.js) : ici, un double qui note ce qu'on lui fait.
  w.chargerAssistant = async () => {
    journal.assistant.push(['charger'])
    const a = o.assistant || {}
    return {
      openConnexions: (p, bouton) => { journal.assistant.push(['openConnexions', p && p.id]); if (a.openConnexions) a.openConnexions(p, bouton) },
      bootstrapAirbnbReturn: () => { journal.assistant.push(['bootstrapAirbnbReturn']); if (a.bootstrapAirbnbReturn) a.bootstrapAirbnbReturn() }
    }
  }

  const module = html.match(/<script type="module">([\s\S]*?)<\/script>/)[1]
  const code = module
    .replace(/^import [^\n]*from [^\n]*$/gm, '')
    .replace(/^init\(\)\.catch\(/m, 'window.__amorce = init().catch(')
  w.eval(code)
  if (!o.garde) await w.__amorce
  const attendre = async () => { for (let i = 0; i < 30; i++) await new Promise(r => setImmediate(r)) }
  await attendre()

  return {
    dom, w, d: w.document, journal, P,
    $: (id) => w.document.getElementById(id),
    q: (s) => w.document.querySelector(s),
    qq: (s) => [...w.document.querySelectorAll(s)],
    attendre,
    elargir: async () => { ecran.etroit = false; for (const fn of ecouteurs) fn(); await attendre() },
    cliquer: async (el) => { el.dispatchEvent(new w.MouseEvent('click', { bubbles: true, cancelable: true })); await attendre() },
    // Les appels réseau MÉTIER de la page : ni les dictionnaires, ni la session.
    appelsMetier: () => [
      ...journal.lectures.map(l => 'auth.' + l),
      ...journal.membres.map(m => 'membres.' + m[0]),
      ...journal.push.map(p => 'push.' + p[0]),
      ...journal.fetch.map(f => 'fetch ' + f.url)
    ],
    fermer: () => w.close()
  }
}

module.exports = { monter, MOI }
