#!/usr/bin/env node
// tests/outils/mesurer-pages-outils.js
// LA MESURE AVANT / APRÈS DES PAGES OUTILS (intégration V5) — case 8 de la
// règle de performance (CLAUDE.md) : appels, requêtes, octets, MESURÉS.
//
//   node tests/outils/mesurer-pages-outils.js apps/serrures/index.html …
//
// Ce que la mesure EXÉCUTE, sur un compte de démonstration fixe (titulaire,
// Brevo et Seam configurés, deux logements chez le gestionnaire de canaux,
// onboarding terminé, hors bêta, essai GuestFlow en cours) :
//  - la page elle-même, au banc (tests/outils/banc-page.js) ;
//  - la VRAIE barre latérale de l'ancien socle (components/sidebar.js) et son
//    VRAI bandeau d'incitation (components/onboarding-banner.js), exécutés au
//    banc avec leurs lectures — une mesure AVANT qui les omettrait mesurerait
//    une page qui n'a jamais existé ;
//  - le VRAI `requireAuth` (components/auth-guard.js) ; le contexte de compte
//    est compté UN appel `/api/membres` au premier chargement (cache froid,
//    shared/compte-courant.js le garde ensuite 3 minutes).
// Ce qu'elle NE mesure PAS, et le dit : le nombre de requêtes Supabase faites
// CÔTÉ SERVEUR par chaque `/api/…`. Le lot ne touche aucun fichier api/ : ce
// nombre est le même avant et après, par construction.
// Les octets : ceux du dépôt que le navigateur télécharge (banc-page.js,
// `octetsStatiques`), plus les dictionnaires que le moteur i18n a demandés.

const path = require('path')
const { monterPage, evaluerModule, octetsStatiques, RACINE } = require('./banc-page')

const SESSION = { access_token: 'jeton-session', user: { id: 'u-moi', email: 'thierry@exemple.test', user_metadata: {} } }

const API = (u, e) => {
  const q = u.split('?')[1] || ''
  if (u.startsWith('/api/serrures')) {
    if (/action=config/.test(q)) return { body: { configured: true, enabled: true } }
    if (/action=locks/.test(q)) return { body: { locks: [] } }
    return { body: { success: true } }
  }
  if (u.startsWith('/api/sms')) {
    if (/action=config/.test(q)) return { body: { configured: true, enabled: true, senderEmail: 'contact@exemple.test' } }
    if (/action=senders/.test(q)) return { body: { configured: true, senders: [{ email: 'contact@exemple.test', name: 'Thierry' }] } }
    if (/action=logs/.test(q)) return { body: { logs: [] } }
    return { body: { success: true } }
  }
  if (u.startsWith('/api/beds24-setup')) return { body: { connected: false } }
  if (u.startsWith('/api/channel-property')) {
    return { body: { properties: [
      { id: 'b1', name: 'La bulle', provider: 'channex', city: 'Bagnères-de-Bigorre', capacity: 2 },
      { id: 'b2', name: 'Cœur de vie 23', provider: 'channex', city: 'Bagnères-de-Bigorre', capacity: 4 }
    ] } }
  }
  if (u.startsWith('/api/stripe')) return { body: { url: 'https://stripe.test/x' } }
  // YieldFlow (lot 2) : des réponses MINIMALES et vraies dans leur forme — la
  // mesure compte les appels au chargement, pas le rendu d'une étude complète.
  if (u.startsWith('/api/yield-marche')) return { body: { etat: 'marche_inconnu', motif: 'aucun marché relié' } }
  if (u.startsWith('/api/marche-temperature')) return { body: { etat: 'marche_inconnu', motif: 'aucun marché relié' } }
  if (u.startsWith('/api/marche-global')) return { body: { etat: 'marche_inconnu', motif: 'aucun marché relié' } }
  if (u.startsWith('/api/marche-comparables')) return { body: { etat: 'marche_inconnu', motif: 'aucun marché relié' } }
  if (u.startsWith('/api/yield-exceptions')) return { body: { exceptions: [] } }
  if (u.startsWith('/api/yield-pilote')) return { body: { actif: false } }
  if (u.startsWith('/api/yield-grille')) return { body: { grille: [] } }
  if (u.startsWith('/api/yield-evenements')) return { body: { evenements: [] } }
  if (u.startsWith('/api/yield-prix')) return { body: { jours: [] } }
  // L'écran de synthèse : une seule lecture au chargement ; un refus garde le
  // compte d'appels exact sans fabriquer une synthèse complète.
  if (u.startsWith('/api/yield?')) return { status: 503, body: { error: 'mesure' } }
  if (u.startsWith('/api/yield')) return { body: {} }
  return null
}

const TABLES = {
  api_keys: { data: { api_key: null, seam_api_key: 'x', seam_enabled: true, brevo_api_key: 'k', brevo_enabled: true }, error: null },
  properties: { data: [{ id: 'b1', name: 'La bulle' }, { id: 'b2', name: 'Cœur de vie 23' }], error: null },
  onboarding_state: { data: { current_step: 7, completed: true, data: {} }, error: null },
  accounts: { data: { is_beta: false }, error: null },
  subscriptions: (req) => req.filtres.some(f => f[1] === 'module')
    ? { data: { status: 'trialing' }, error: null }
    : { data: [{ module: 'guestflow', status: 'trialing', trial_ends_at: '2026-11-30T00:00:00Z', current_period_end: null, cancel_at_period_end: false, quantity: 2 }], error: null }
}

// ⚠ UNE MESURE INCOMPLÈTE EST REFUSÉE, ELLE NE SE REND PAS (relecture 1 de
// la reprise du 15 décembre 2026, constat 3 ; REVIEW.md règle 16). Les modules
// de main avaient gagné des imports (`lireSession`, `estAppAndroid`) que l'outil
// ne fournissait pas : `requireAuth` levait, le bandeau levait en silence sous
// le `.catch` de la page, et l'outil affichait « 0 appel /api » — un chiffre
// faux, avec l'aplomb d'un vrai. Chaque module évalué ici est donc confronté à
// ses propres `import` : un nom non fourni arrête la mesure, et le dit.
// Toutes les formes d'import (relecture 2, constat 3) : par défaut, espace de
// noms (`* as NS`), accolades, leurs combinaisons, indentées ou non, avec des
// commentaires entre les accolades.
function importsDe (rel) {
  const src = require('fs').readFileSync(require('path').join(RACINE, rel), 'utf8')
  const noms = []
  for (const m of src.matchAll(/^[ \t]*import\s+([^'";]*?)\s+from\s+['"][^'"]+['"]/gm)) {
    const clause = m[1].replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '')
    const accolades = /\{([^}]*)\}/.exec(clause)
    for (const x of (accolades ? accolades[1] : '').split(',')) { const n = x.trim().split(/\s+as\s+/).pop(); if (n) noms.push(n) }
    const reste = clause.replace(/\{[^}]*\}/, '')
    const ns = /\*\s+as\s+([\w$]+)/.exec(reste)
    if (ns) noms.push(ns[1])
    const defaut = /^\s*([\w$]+)/.exec(reste)
    if (defaut) noms.push(defaut[1])
  }
  return noms
}
function evaluerExige (w, rel, deps) {
  const manquants = importsDe(rel).filter(n => !(n in deps))
  if (manquants.length) throw new Error(`mesure refusée : ${rel} importe ${manquants.join(', ')}, que l'outil ne fournit pas`)
  return evaluerModule(w, rel, deps)
}

function injecter (w, journal, supabase) {
  // La charte, comme la page la charge par son <link> (que jsdom ne suit pas) :
  // « Choisir vos comparables » lit ses couleurs de carte dans les jetons et
  // refuse de peindre si l'un manque (relecture 2, constat 2 ; même geste que
  // le banc de tests/integration-v5-lot-2.test.js).
  const charte = w.document.createElement('style')
  charte.textContent = require('fs').readFileSync(require('path').join(RACINE, 'shared/theme.css'), 'utf8')
  w.document.head.append(charte)
  const contexte = { charge: false }
  const chargerContexte = async () => {
    if (contexte.charge) return { comptes: [] }
    contexte.charge = true
    journal.fetch.push({ url: '/api/membres?action=mes-comptes', methode: 'GET', note: 'contexte de compte (cache froid)' })
    return { comptes: [] }
  }
  const cc = {
    compteCourant: () => 'u-moi', moi: () => 'u-moi', peutLire: () => true, peutEcrire: () => true,
    estTitulaire: () => true, comptes: () => [], doitAfficherSelecteur: () => false,
    basculerVers: async () => {}, enteteCompte: () => ({}),
    exigerCompteProprePage: async () => { await chargerContexte(); return true }
  }
  const getUser = async () => (await supabase.auth.getUser()).data.user
  const getSession = async () => (await supabase.auth.getSession()).data.session
  const signOut = async () => { journal.auth.push('signOut') }
  // `lireSession` rend la session AVEC sa raison (shared/supabase.js).
  const lireSession = async () => ({ session: await getSession(), panneReseau: false })
  const { requireAuth, markOnboardingCompleted } = evaluerExige(w, 'components/auth-guard.js', {
    supabase, getSession, lireSession, purgerCachesLocaux: async () => {}, chargerContexte, reinitialiser: () => {}
  })
  const { estAppAndroid } = evaluerExige(w, 'shared/app-android.js', {})
  const { renderOnboardingBanner } = evaluerExige(w, 'components/onboarding-banner.js', { supabase, getUser, estAppAndroid })
  const { sansArchives } = evaluerExige(w, 'shared/biens-vivants.js', {})
  const CONFIG = evaluerExige(w, 'shared/config.js', {}).default
  const pageOutil = evaluerExige(w, 'shared/page-outil.js', {})
  // Les modules YieldFlow (lot 2), sans import : exécutés tels quels.
  const yieldFlow = {}
  for (const m of ['shared/temperature-calendrier.js', 'shared/yield-motifs.js', 'shared/prix-depart-jours.js',
    'shared/yield-libelles-feries.js', 'shared/yield-niveau-periode.js', 'shared/yieldflow-onglets.js']) {
    const fichier = require('path').join(RACINE, m)
    if (require('fs').existsSync(fichier)) Object.assign(yieldFlow, evaluerExige(w, m, {}))
  }
  // Les noms du moteur (lot 3c) importent la table des fériés et `cleCourte` :
  // leurs dépendances, passées à la main.
  if (require('fs').existsSync(require('path').join(RACINE, 'shared/yield-noms-moteur.js'))) {
    const { titreFerie, titrePont, titreWeekEnd, cleCourte } = yieldFlow
    Object.assign(yieldFlow, { nomDuMoteur: evaluerExige(w, 'shared/yield-noms-moteur.js', { titreFerie, titrePont, titreWeekEnd, cleCourte }).nomDuMoteur })
  }
  delete yieldFlow.default
  const { renderSidebar } = evaluerExige(w, 'components/sidebar.js', {
    getUser, signOut, supabase, CONFIG, sansArchives, renderOnboardingBanner, ...cc
  })
  return {
    ...yieldFlow, ...cc, ...pageOutil, requireAuth, markOnboardingCompleted, renderSidebar, renderOnboardingBanner, sansArchives,
    apiClient: { calendar: { save: async () => ({}), retirerPrixHote: async () => ({}) } },
    supabase, getUser, getSession, signOut,
    initErrorHandler: () => {}, logger: { info () {}, warn () {}, error () {} },
    escapeHtml: (v) => String(v == null ? '' : v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])),
    openConnexions: () => { journal.assistant = (journal.assistant || 0) + 1 },
    bootstrapAirbnbReturn: () => {}
  }
}

async function mesurer (rel) {
  const banc = await monterPage(rel, { api: API, tables: TABLES, session: SESSION, injecter })
  const j = banc.journal
  const statique = octetsStatiques(rel)
  const dicos = j.fetch.filter(f => f.url.startsWith('/shared/i18n/'))
  const octetsDicos = dicos.reduce((s, f) => s + (f.octets || 0), 0)
  const api = j.fetch.filter(f => f.url.startsWith('/api/'))
  const res = {
    page: rel,
    appels_api: api.map(f => `${f.methode} ${f.url}${f.corps && f.corps.action ? ' (' + f.corps.action + ')' : ''}`),
    lectures_supabase_navigateur: j.supabase.map(r => `${r.mode} ${r.table}`),
    identite_reseau: j.auth.slice(),
    dictionnaires: dicos.map(f => f.url.split('?')[0]),
    octets_depot: statique.brut,
    octets_depot_gzip: statique.gzip,
    octets_dictionnaires: octetsDicos,
    fichiers: statique.detail.length,
    externes: statique.externes,
    erreurs: j.erreurs
  }
  res.total_appels_reseau = api.length + j.supabase.length + j.auth.length + dicos.length
  banc.fermer()
  return res
}

async function main () {
  // Une page qui lève dans un écouteur ne doit pas arrêter la mesure : l'erreur
  // est rapportée avec la page.
  const rejets = []
  process.on('unhandledRejection', e => rejets.push(String(e && (e.stack || e))))
  const pages = process.argv.slice(2)
  if (!pages.length) { console.error('usage : node tests/outils/mesurer-pages-outils.js <page.html> …'); process.exit(2) }
  const sortie = []
  for (const p of pages) { const r = await mesurer(p); r.erreurs.push(...rejets.splice(0)); sortie.push(r) }
  // Une page qui a levé n'a pas été mesurée : on n'en rend AUCUN chiffre.
  const fautives = sortie.filter(r => r.erreurs.length)
  if (fautives.length) {
    for (const r of fautives) console.error(`MESURE REFUSÉE — ${r.page} : ${r.erreurs.join(' || ')}`)
    process.exitCode = 1
    return
  }
  if (process.env.JSON) { console.log(JSON.stringify(sortie, null, 2)); return }
  for (const r of sortie) {
    console.log(`\n## ${r.page}`)
    console.log(`appels /api : ${r.appels_api.length}  ->  ${r.appels_api.join(' | ') || '—'}`)
    console.log(`lectures Supabase depuis le navigateur : ${r.lectures_supabase_navigateur.length}  ->  ${r.lectures_supabase_navigateur.join(' | ') || '—'}`)
    console.log(`identité (aller-retour) : ${r.identite_reseau.length}  ->  ${r.identite_reseau.join(' | ') || '—'}`)
    console.log(`dictionnaires : ${r.dictionnaires.length}  ->  ${r.dictionnaires.join(' | ') || '—'}`)
    console.log(`TOTAL requêtes réseau vers nos services au chargement : ${r.total_appels_reseau}`)
    console.log(`octets du dépôt : ${r.octets_depot} (gzip ${r.octets_depot_gzip}) en ${r.fichiers} fichiers + dictionnaires ${r.octets_dictionnaires}`)
    console.log(`externes (non comptés) : ${r.externes.join(' | ') || '—'}`)
    if (r.erreurs.length) console.log(`ERREURS AU BANC : ${r.erreurs.join(' || ')}`)
  }
}

if (require.main === module) main().catch(e => { console.error(e); process.exit(1) })
module.exports = { mesurer, API, TABLES, injecter, SESSION }
void path
