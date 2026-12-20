// tests/pages-v5-prix.test.js — PAGES V5, LOT 3a : « Prédiction de prix »
// passe au socle V5 (docs/specs/spec-pages-v5-prix.md).
//
// Ce que le lot change : la COQUILLE (feuilles du socle, barre du haut, menu ≡,
// barre du bas, rangée d'onglets YieldFlow) et les COULEURS (jetons de la
// charte). Ce qu'il ne change pas : les lectures, les écritures, les textes de
// la page (lot 3b). Les tests le prouvent sur la page MONTÉE (banc
// tests/outils/banc-page.js : vrais moteur i18n, vrai nav.js, vrais modules
// partagés), et sur la feuille de la page.

const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { monterPage, evaluerModule, modulesDuMoteur } = require('./outils/banc-page.js')

const RACINE = path.join(__dirname, '..')
const lire = (p) => fs.readFileSync(path.join(RACINE, p), 'utf8')
const PAGE = 'apps/yield/prix.html'
const SRC = lire(PAGE)
const sansCommentaires = (src) => src
  .replace(/<!--[\s\S]*?-->/g, '')
  .replace(/\/\*[\s\S]*?\*\//g, '')
  .replace(/^\s*\/\/.*$/gm, '')
  .replace(/\s\/\/ .*$/gm, '')
const STYLE = (SRC.match(/<style>([\s\S]*?)<\/style>/) || [])[1] || ''

const SESSION = { access_token: 'jeton-session', user: { id: 'u-moi', email: 'thierry@exemple.test', user_metadata: {} } }
const BIENS = { data: [{ id: 'B1', name: 'La bulle' }, { id: 'B2', name: 'Cœur de vie 23' }], error: null }
const DICO = (l) => JSON.parse(lire(`shared/i18n/${l}.json`))

function injecteur ({ compte = null, journalCalendrier = [], calendrier = null, panneI18n = false } = {}) {
  return (w, journal, supabase) => {
    journal.coquille = []
    // Dictionnaires injoignables : la panne d'un fichier statique.
    if (panneI18n) {
      const f = w.fetch
      w.fetch = async (u, o) => String(u).includes('/shared/i18n/') ? Promise.reject(new TypeError('Failed to fetch')) : f(u, o)
    }
    const mod = (rel) => { const m = evaluerModule(w, rel, {}); delete m.default; return m }
    return {
      ...mod('shared/page-outil.js'),
      ...mod('shared/yieldflow-onglets.js'),
      ...mod('shared/biens-vivants.js'),
      ...modulesDuMoteur(w),
      ...mod('shared/prix-depart-jours.js'),
      supabase,
      requireAuth: async () => { journal.auth.push('requireAuth'); return SESSION },
      compteCourant: () => compte,
      enteteCompte: () => (compte ? { 'X-Compte': compte } : {}),
      peutLire: () => true,
      estTitulaire: () => true,
      comptes: () => [],
      basculerVers: () => {},
      signOut: async () => {},
      initErrorHandler: () => {},
      apiClient: { calendar: calendrier || {
        save: async (...a) => { journalCalendrier.push(['save', ...a]) },
        retirerPrixHote: async (...a) => { journalCalendrier.push(['retirer', ...a]) }
      } },
      // L'ancienne barre latérale : si la page l'appelait encore, on le saurait.
      renderSidebar: async (actif) => { journal.coquille.push(`barre:${actif}`) }
    }
  }
}

// Les réponses minimales d'un logement au calendrier : le pilote, un mois sans
// nuit, pas encore de grille, et un prix de départ non calculable. Elles
// traversent tout le rendu (radar, tendance, grille, tableau, pied, marché).
const API = (u) => {
  if (u.startsWith('/api/yield-pilote')) return { body: { pilote: 'calendrier', peut_basculer: true, prix_hote: { nuits: 0 } } }
  if (u.startsWith('/api/yield-prix')) return { body: { nuits: [], grille: { base: null }, pied: {}, radar: [] } }
  if (u.startsWith('/api/marche-comparables')) return { body: { prix_depart: null } }
  if (u.startsWith('/api/yield-evenements')) return { body: { calendrier: [] } }
  return { status: 404, body: {} }
}
// Un logement PILOTÉ par YieldFlow : fenêtre de 120 jours, et une nuit à venir
// dont l'hôte a fixé le prix (✎ et × sur sa ligne).
const MOIS = new Date().toISOString().slice(0, 7)
const NUIT_HOTE = { date: `${MOIS}-28`, prix_hote: 130, prix_actuel: 130, suggestion: 120, niveau: 'Moyen', etiquette: 'Moyen', ouverte: true, delai_jours: 5, non_calculable: [] }
const apiPilotee = ({ postEnAttente = false } = {}) => (u, e) => {
  if (u.startsWith('/api/yield-pilote') && e.methode === 'POST') return postEnAttente ? new Promise(() => {}) : { body: {} }
  if (u.startsWith('/api/yield-pilote') && u.includes('fenetre_type')) return { body: { retrait: { nuits: 0 } } }
  if (u.startsWith('/api/yield-pilote')) return { body: { pilote: 'yieldflow', peut_basculer: true, prix_hote: { nuits: 1 }, fenetre: { type: 'jours', valeur: 120 }, ouverture: null } }
  if (u.startsWith('/api/yield-prix')) return { body: { nuits: [NUIT_HOTE], grille: { base: null }, pied: {}, radar: [], bien: { pilote: 'yieldflow' } } }
  return API(u)
}
const enAttente = () => new Promise(() => {})
const QUESTION = DICO('fr')['yp.langue_perte']
const changerLangue = (p) => p.d.dispatchEvent(new p.w.CustomEvent('i18n:changed'))

const monter = (o = {}) => monterPage(PAGE, {
  session: SESSION, tables: { properties: BIENS }, injecter: injecteur(o), api: API, ...o
})

// ─── 1. La coquille ──────────────────────────────────────────────────────────

test('LE TEST QUI COMPTE : la page charge le socle V5, plus l ancien', () => {
  for (const f of ['/shared/theme.css', '/shared/ui.css']) assert.match(SRC, new RegExp(`<link rel="stylesheet" href="${f}">`), f)
  assert.match(SRC, /<script src="\/shared\/i18n\/i18n\.js"><\/script>/)
  assert.match(SRC, /<script src="\/shared\/nav\.js"><\/script>/)
  // Les commentaires racontent encore l'histoire de l'ancienne feuille ; le
  // code, lui, ne la charge plus.
  assert.doesNotMatch(sansCommentaires(SRC), /public\/style\.css/, 'l ancienne feuille')
  assert.doesNotMatch(sansCommentaires(SRC), /renderSidebar|components\/sidebar\.js|class="sidebar"|class="layout"/, 'l ancienne barre latérale')
  assert.match(SRC, /<body class="out-page out-pont">/, 'la classe de page outil et le pont des anciennes variables')
  assert.match(SRC, /<header class="topbar">/)
  assert.match(SRC, /<nav class="bottombar"/)
})

test('LE TEST QUI COMPTE : montée, la page a sa barre du haut, son menu ≡, et la rangée YieldFlow avec cet écran courant', async () => {
  const p = await monter()
  assert.deepEqual(p.journal.erreurs, [], p.journal.erreurs.join('\n'))
  assert.deepEqual(p.journal.coquille, [], 'la barre latérale n est plus appelée')
  assert.ok(p.$$('.topbar__nav a').length >= 4, 'les onglets V5')
  const menu = p.$('[data-menu]')
  assert.ok(menu && menu.querySelector('a[href="/guide"]'), 'le menu ≡ est monté')
  assert.deepEqual(p.$$('[data-yf-onglets] a').map(a => a.getAttribute('href')),
    ['/apps/yield', '/apps/yield/prix', '/apps/yield/evenements', '/apps/yield/marche-global', '/apps/yield/comparables'])
  assert.deepEqual(p.$$('[data-yf-onglets] [aria-current="page"]').map(a => a.getAttribute('href')), ['/apps/yield/prix'])
  assert.equal(p.d.title, 'HôteSmart — Prédiction de prix')
  assert.equal(p.texte('h1'), 'Prédiction de prix')
  p.fermer()
})

test('LE TEST QUI COMPTE : le fond ne bouge pas — mêmes lectures au chargement, même état du pilote, même rendu du mois', async () => {
  const p = await monter()
  assert.deepEqual(p.journal.erreurs, [], p.journal.erreurs.join('\n'))
  // La liste des logements : une lecture, vivants seulement (biens-vivants).
  const lectures = p.journal.supabase.filter(r => r.table === 'properties')
  assert.equal(lectures.length, 1)
  // Les lectures /api du chargement, pour le premier logement.
  const api = p.journal.fetch.filter(f => f.url.startsWith('/api/')).map(f => `${f.methode} ${f.url.split('?')[0]}`).sort()
  assert.deepEqual(api, ['GET /api/marche-comparables', 'GET /api/yield-evenements', 'GET /api/yield-pilote', 'GET /api/yield-prix'])
  assert.ok(p.appels('/api/yield-prix')[0].url.includes('property_id=B1'))
  // Le bouton d'état dit l'état lu, et le mois est peint.
  assert.equal(p.texte('#yp-etat'), 'désactivé')
  assert.equal(p.$('#yp-etat').getAttribute('aria-pressed'), 'false')
  assert.ok(p.$('#yp-contenu .yp-table'), 'le tableau du mois')
  assert.match(p.texte('#yp-contenu .yp-grille'), /Pas encore de grille/)
  // Rien n'est écrit au chargement.
  assert.deepEqual(p.journal.fetch.filter(f => f.methode !== 'GET').map(f => f.url), [])
  p.fermer()
})

test('sur un compte délégué, chaque appel porte le compte (rien de la coquille ne l a perdu)', async () => {
  const p = await monter({ compte: 'C2' })
  const api = p.journal.fetch.filter(f => f.url.startsWith('/api/'))
  assert.ok(api.length >= 4)
  for (const f of api) assert.equal(f.entetes['X-Compte'], 'C2', f.url)
  p.fermer()
})

test('en anglais, la coquille ET la page parlent anglais (lot 3b)', async () => {
  const p = await monter({ langue: 'en' })
  assert.deepEqual(p.journal.erreurs, [], p.journal.erreurs.join('\n'))
  const en = DICO('en')
  assert.equal(p.d.title, `HôteSmart — ${en['yfnav.prediction']}`)
  assert.equal(p.$('[data-yf-onglets] [aria-current="page"]').textContent.trim(), en['yfnav.prediction'])
  assert.equal(p.texte('h1'), en['yfnav.prediction'])
  assert.equal(p.texte('#yp-ouvrir-ev'), en['yp.ev_lien'])
  assert.equal(p.texte('#yp-etat'), en['yp.etat_off'])
  p.fermer()
})

// ─── La garde de langue (review du lot 3a, constats 1, 2 et 9) ──────────────
// Changer de langue RECHARGE la page. Elle écrit des prix : une saisie ouverte
// ou un enregistrement parti ne s'effacent pas sans question. Et rien d'ouvert
// ne pose de question — un faux positif permanent apprendrait à cliquer « OK ».

test('changer de langue recharge, mais demande avant d effacer une confirmation ouverte', async () => {
  const p = await monter({ confirmer: false })
  // Sans rien en cours : pas de question.
  changerLangue(p)
  assert.deepEqual(p.journal.confirmations, [])
  // Une confirmation de bascule ouverte sous le bouton : la question est posée.
  await p.cliquer(p.$('#yp-etat'))
  assert.equal(p.$('#yp-confirm').hidden, false, 'la confirmation d activation est ouverte')
  changerLangue(p)
  assert.deepEqual(p.journal.confirmations, [QUESTION])
  p.fermer()
})

test('LE TEST QUI COMPTE : logement piloté, rien d ouvert — aucune question ; la fenêtre modifiée mais pas enregistrée — la question', async () => {
  const p = await monter({ api: apiPilotee(), confirmer: false })
  assert.deepEqual(p.journal.erreurs, [], p.journal.erreurs.join('\n'))
  const valeur = p.$('#yp-fen-valeur'), type = p.$('#yp-fen-type')
  assert.ok(valeur && type, 'la fenêtre d ouverture est rendue')
  assert.equal(p.$$('[data-editer]').length, 1, 'la nuit de l hôte porte son ✎')
  changerLangue(p)
  assert.deepEqual(p.journal.confirmations, [], 'rien d ouvert : pas de question')
  // La durée tapée, pas encore enregistrée.
  await p.changer(valeur, '45')
  changerLangue(p)
  assert.deepEqual(p.journal.confirmations, [QUESTION], 'la durée modifiée')
  // Revenue à sa valeur : plus rien à perdre.
  await p.changer(valeur, '120')
  changerLangue(p)
  assert.equal(p.journal.confirmations.length, 1, 'revenue à la valeur rendue')
  // L'unité changée seule.
  await p.changer(type, 'mois')
  changerLangue(p)
  assert.equal(p.journal.confirmations.length, 2, 'l unité modifiée')
  p.fermer()
})

test('LE TEST QUI COMPTE : un ✎ d une nuit ouvert, puis son enregistrement parti — la question, les deux fois', async () => {
  const appels = []
  const p = await monter({ api: apiPilotee(), confirmer: false,
    calendrier: { save: (...a) => { appels.push(a); return enAttente() }, retirerPrixHote: enAttente } })
  await p.cliquer(p.$('[data-editer]'))
  const saisie = p.$('.yp-saisie')
  assert.ok(saisie, 'le ✎ ouvre la saisie')
  changerLangue(p)
  assert.equal(p.journal.confirmations.length, 1, 'la saisie ouverte')
  // OK : la saisie disparaît, l'enregistrement court.
  saisie.value = '140'
  await p.cliquer(p.$('[data-valider]'))
  assert.equal(appels.length, 1, 'l écriture est partie')
  assert.equal(p.$('.yp-saisie'), null, 'plus de champ : seule l écriture en vol reste')
  changerLangue(p)
  assert.equal(p.journal.confirmations.length, 2, 'l enregistrement en vol')
  p.fermer()
})

test('LE TEST QUI COMPTE : le retrait du prix de l hôte, parti — la question', async () => {
  const p = await monter({ api: apiPilotee(), calendrier: { save: enAttente, retirerPrixHote: enAttente } })
  // La confirmation du retrait reçoit oui ; la question de langue, non.
  const reponses = [true, false]
  p.w.confirm = (texte) => { p.journal.confirmations.push(texte); return reponses.shift() }
  await p.cliquer(p.$('[data-retirer]'))
  assert.match(p.journal.confirmations[0], /^Retirer votre prix du /)
  changerLangue(p)
  assert.deepEqual(p.journal.confirmations.slice(1), [QUESTION])
  p.fermer()
})

test('LE TEST QUI COMPTE : la fenêtre ramenée à sa valeur pendant que son enregistrement court — la question reste', async () => {
  const p = await monter({ api: apiPilotee({ postEnAttente: true }), confirmer: false })
  await p.changer(p.$('#yp-fen-valeur'), '60')
  await p.cliquer(p.$('#yp-fen-enregistrer'))
  assert.equal(p.journal.fetch.filter(f => f.methode === 'POST' && f.url === '/api/yield-pilote').length, 1, 'le POST est parti')
  assert.equal(p.texte('#yp-fen-etat'), 'Enregistrement…')
  // Les champs ne disent plus rien : seul le compteur d'écritures parle.
  p.$('#yp-fen-valeur').value = p.$('#yp-fen-valeur').defaultValue
  changerLangue(p)
  assert.deepEqual(p.journal.confirmations, [QUESTION])
  p.fermer()
})

// Les trois tests ci-dessus prennent trois des cinq écritures sur le fait ; la
// règle vaut pour les cinq (bascule du pilote, fenêtre, grille, ✎, retrait du
// ✎) : une écriture ajoutée sans le compteur rougit ici.
test('LE TEST QUI COMPTE : chaque écriture de l écran passe par le compteur des écritures en vol', () => {
  const module = sansCommentaires((SRC.match(/<script type="module">([\s\S]*?)<\/script>/) || [])[1] || '')
  const posts = [...module.matchAll(/(enVol\()?fetch\('\/api\/[\w-]+', \{\s*method: 'POST'/g)]
  const calendrier = [...module.matchAll(/(enVol\()?apiClient\.calendar\.\w+\(/g)]
  assert.equal(posts.length, 3, 'pilote (×2) et grille')
  assert.equal(calendrier.length, 2, '✎ et retrait')
  for (const m of [...posts, ...calendrier]) assert.equal(m[1], 'enVol(', m[0])
})

test('une écriture terminée ne laisse pas de question derrière elle', async () => {
  const p = await monter({ api: apiPilotee(), confirmer: false })
  await p.cliquer(p.$('[data-editer]'))
  p.$('.yp-saisie').value = '140'
  await p.cliquer(p.$('[data-valider]'))
  changerLangue(p)
  assert.deepEqual(p.journal.confirmations, [], 'le compteur est revenu à zéro')
  p.fermer()
})

test('LE TEST QUI COMPTE : dictionnaires injoignables — l écran lit et affiche quand même ses prix', async () => {
  const p = await monter({ panneI18n: true })
  assert.deepEqual(p.journal.auth, ['requireAuth'], 'la session est lue')
  assert.ok(p.appels('/api/yield-prix').length >= 1, 'le mois est lu')
  assert.ok(p.$('#yp-contenu .yp-table'), 'le tableau du mois est peint')
  // La seule erreur est celle que la page journalise.
  assert.ok(p.journal.erreurs.length >= 1 && p.journal.erreurs.every(e => /\[yield-prix\] i18n/.test(e)), p.journal.erreurs.join('\n'))
  p.fermer()
})

// ─── 2. La forme : la charte, et elle seule ──────────────────────────────────

test('LE TEST QUI COMPTE : aucun hexa dans la page', () => {
  const page = sansCommentaires(SRC)
  assert.doesNotMatch(page, /#[0-9a-fA-F]{3,8}\b(?![\w-])/, 'un hexa dans la page')
  assert.doesNotMatch(sansCommentaires(STYLE), /\b(?:rgb|hsl)a?\(/, 'une couleur écrite hors charte')
})

// ⚠ LE DÉFAUT QUE CE LOT POUVAIT CRÉER EN SILENCE : public/style.css n'est
// plus chargée, donc toute variable qu'elle seule définissait (--text3,
// --bg2, --radius…) tomberait sur sa valeur initiale — couleur ou rayon
// absents, sans erreur. Chaque variable lue par la page doit être définie par
// la charte, par le pont `.out-pont`, ou par les classes de niveau qui la
// posent.
test('LE TEST QUI COMPTE : chaque variable lue par la page est définie par le socle V5', () => {
  const socle = ['shared/theme.css', 'shared/ui.css'].map(lire).join('\n').replace(/\/\*[\s\S]*?\*\//g, '')
  const lues = new Set([...sansCommentaires(STYLE).matchAll(/var\((--[\w-]+)/g)].map(m => m[1]))
  assert.ok(lues.size >= 20, `${lues.size} variables lues`)
  const orphelines = [...lues].filter(n => !new RegExp(`(?:^|[\\s;{])${n}\\s*:`).test(socle))
  assert.deepEqual(orphelines, [], 'variables sans définition dans le socle V5 : ' + orphelines.join(', '))
  // Et le pont fournit bien les anciens noms que la page garde.
  for (const n of ['--bg', '--text', '--text2', '--border2']) assert.match(socle, new RegExp(`\\.out-pont \\{[^}]*${n}:`), n)
})

test('les marques propres à cet écran gardent leur couleur d avant, en jetons', () => {
  const theme = lire('shared/theme.css')
  assert.match(theme, /--yp-hote: #5A3E8A;/, 'le prix posé par l hôte')
  assert.match(theme, /--yp-prime: #3A4A8A;/, 'la prime prouvée par N-1')
  assert.match(theme, /--yp-pont-fond: #F3E8D0;/, 'le fond de la marque « pont »')
  assert.match(theme, /--yp-pont-encre: #7A5B1E;/, 'l encre de la marque « pont »')
  assert.match(STYLE, /\.yp-table tr\.prix-hote td:first-child \{ box-shadow: inset 3px 0 0 var\(--yp-hote\); \}/)
  assert.match(STYLE, /\.yp-plus \{ color: var\(--yp-prime\);/)
})

// ⚠ « FERMÉE À LA VENTE » EST UN ÉTAT : il prend la famille d'état --warn,
// pas l'accent --amber, que la charte réserve à « un seul moment par écran :
// ce qu'HôteSmart a fait ou attend » (review du lot 3a, constat 4).
test('LE TEST QUI COMPTE : l état « fermée » et son point d alerte ne prennent pas l accent ambre', () => {
  const regles = sansCommentaires(STYLE).split('}').filter(r => /\.yp-al\.ambre|e-fermee?\b/.test(r))
  assert.ok(regles.length >= 4, `${regles.length} règles`)
  for (const r of regles) {
    assert.doesNotMatch(r, /var\(--amber\)/, r.trim())
    assert.match(r, /var\(--warn(?:-soft)?\)/, r.trim())
  }
})

// La marque « pont » ne se confond plus avec la mise en garde « grille
// mince » (constat 6).
test('la marque « pont » et l avertissement « grille mince » ne portent pas les mêmes couleurs', () => {
  const regle = (sel) => (sansCommentaires(STYLE).match(new RegExp(`\\${sel} \\{([^}]*)\\}`)) || [])[1] || ''
  const pont = regle('.yp-pont'), indic = regle('.yp-indic')
  assert.match(pont, /background: var\(--yp-pont-fond\); color: var\(--yp-pont-encre\);/)
  assert.match(indic, /color: var\(--warn\); background: var\(--amber-soft\);/)
})

// La séparation des deux moitiés du tableau (demande de Thierry) lisait
// `--border2`, que le pont pose égal à `--border` : le trait fort et le
// trait ordinaire devenaient de la même couleur (constat 5).
test('la séparation des deux moitiés reste plus forte que le bord ordinaire', () => {
  const page = sansCommentaires(STYLE)
  assert.doesNotMatch(page, /var\(--border2\)/)
  assert.equal((page.match(/var\(--yp-separateur\)/g) || []).length, 4)
  assert.match(lire('shared/theme.css'), /--yp-separateur: color-mix\(in srgb, var\(--ink\) 20%, transparent\);/)
})

// L'ancienne feuille remettait à zéro marges et retraits (`* { margin: 0;
// padding: 0 }`) ; le socle ne le fait que pour h1-h3 et p (constat 8).
test('le contenu de l écran garde la remise à zéro de l ancienne feuille, sans spécificité', () => {
  assert.match(lire('shared/ui.css'), /h1, h2, h3, p \{ margin: 0; \}/, 'ce que le socle remet déjà à zéro')
  assert.match(STYLE, /:where\(\.yp-barre, #yp-confirm, #yp-contenu, #yp-pilote\),\n\s*:where\(\.yp-barre, #yp-confirm, #yp-contenu, #yp-pilote\) :where\(\*\) \{ margin: 0; padding: 0; \}/)
  for (const id of ['yp-confirm', 'yp-contenu', 'yp-pilote']) assert.match(SRC, new RegExp(`id="${id}"`), id)
})
