// shared/aide/fenetre.js — LA FENÊTRE D'AIDE HÔTESMART (lot 1).
// Spec : docs/specs/spec-aide-hotesmart.md §4. Endpoint : /api/aide.
//
// ⚠ CHARGÉE AU CLIC SUR « AIDE », jamais au chargement d'une page
// (shared/nav.js, case « Performance » de la spec) : un écran où l'hôte
// n'ouvre pas l'aide ne paie rien. Seule exception : l'aide était ouverte (ou
// en guidage) sur la page d'avant — elle se rouvre sur la nouvelle.
//
// ⚠ AUCUN CONTENU DANS LE NAVIGATEUR : le stockage de session ne garde que
// l'identifiant de la conversation et l'état de la fenêtre (ouverte, fermée,
// guidage et son étape). Les messages se relisent au serveur à chaque page —
// au lot 2, une conversation portera des données lues avec l'accord de l'hôte.
//
// ⚠ AUCUN TEXTE EN DUR : tout passe par les clés `aide.*` de shared/i18n.

// ⚠ `api.aide`, et pas `apiCall` : shared/api-client.js n'exporte que `api`.
// L'import d'un nom absent fait échouer le module entier au chargement — la
// fenêtre ne s'ouvrait pas du tout (recette du 20 décembre 2026, staging), et
// tests/aide-imports.test.js vérifie désormais chaque import de l'aide.
import { api } from '/shared/api-client.js'
import { logger } from '/shared/logger.js'

const CLE = 'hs.aide'
const REFUS_GERES = [400, 403, 404, 429, 502, 503]

const t = (k, v) => (window.I18n ? window.I18n.t(k, v) : k)
const esc = (v) => String(v == null ? '' : v).replace(/[&<>"']/g, c =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]))
const icone = (id) => `<svg class="icon" aria-hidden="true"><use href="/shared/icons.svg#${id}"/></svg>`

// ─── État de la fenêtre (sans contenu) ──────────────────────────────────────
export function lireEtat () {
  try {
    const e = JSON.parse(sessionStorage.getItem(CLE) || 'null')
    return e && typeof e === 'object' ? e : {}
  } catch { return {} }
}
function ecrireEtat (maj) {
  const e = { ...lireEtat(), ...maj }
  try { sessionStorage.setItem(CLE, JSON.stringify(e)) } catch { /* stockage refusé : la fenêtre ne survivra pas au changement de page */ }
  return e
}

const appareil = () => (window.matchMedia && window.matchMedia('(max-width: 720px)').matches ? 'telephone' : 'ordinateur')
const langue = () => (window.I18n && window.I18n.lang) || 'fr'
const nomEcran = (id) => (id ? t(`aide.ecran.${id}`) : t('aide.ecran.inconnu'))

// Les erreurs que la page a rencontrées (shared/logger.js), pour le ticket :
// jamais celles de l'aide elle-même, et jamais leurs données.
function erreursDeLaPage () {
  const logs = (logger.getLogs && logger.getLogs()) || []
  return logs.filter(l => l.level === 'ERROR' && !String((l.data && l.data.endpoint) || '').startsWith('aide'))
    .slice(-10).map(l => ({
      source: l.source, message: l.message,
      endpoint: l.data && l.data.endpoint, status: l.data && l.data.status
    }))
}

// ─── Données ────────────────────────────────────────────────────────────────
const donnees = { ecran: null, conversation: null, messages: [], ticket: null }
let enCours = false
let modeFondateur = false
let proposerTransmission = false
// La réponse notée « Non » : selon qu'elle a elle-même transmis la demande ou
// non, la fenêtre ne propose rien, ou propose d'y ajouter la question.
let messageNote = null
let alerte = null // { cle, action? }

async function relire () {
  const e = lireEtat()
  const params = new URLSearchParams({ chemin: location.pathname })
  if (e.conversation) params.set('conversation', e.conversation)
  // Une conversation neuve demandée par l'hôte : le serveur ne reprend pas
  // celle qu'il a quittée, mais rend celle que sa première question a créée,
  // même refusée (review 2).
  else if (typeof e.nouvelle === 'string') params.set('apres', e.nouvelle)
  try {
    const r = await api.aide.lire(params, { refusGeres: REFUS_GERES })
    donnees.ecran = r.ecran_courant || null
    donnees.conversation = r.conversation ? r.conversation.id : null
    donnees.messages = Array.isArray(r.messages) ? r.messages : []
    donnees.ticket = r.ticket || null
    ecrireEtat({ conversation: donnees.conversation })
    alerte = null
  } catch (err) {
    alerte = { cle: cleErreur(err) }
  }
}

// ─── Feuille de style, une fois ─────────────────────────────────────────────
let feuille = null
function chargerFeuille () {
  if (feuille) return feuille
  feuille = new Promise(resolve => {
    const l = document.createElement('link')
    l.rel = 'stylesheet'
    l.href = '/shared/aide/fenetre.css'
    l.onload = resolve
    l.onerror = resolve
    document.head.appendChild(l)
  })
  return feuille
}

// ─── Le panneau ─────────────────────────────────────────────────────────────
let panneau = null
let barre = null
let ecouteLangue = false

function construirePanneau () {
  if (panneau) return panneau
  panneau = document.createElement('aside')
  panneau.className = 'aide'
  panneau.setAttribute('role', 'dialog')
  panneau.setAttribute('aria-modal', 'false')
  panneau.setAttribute('aria-labelledby', 'aide-titre')
  panneau.innerHTML = `
    <header class="aide__tete">
      <div class="aide__titres">
        <strong id="aide-titre" data-i18n="aide.titre"></strong>
        <span class="caption muted" data-bind="aide-ecran"></span>
      </div>
      <button type="button" class="aide__btn-icone" data-aid-nouvelle data-i18n-attr="aria-label:aide.nouvelle;title:aide.nouvelle">${icone('i-plus')}</button>
      <button type="button" class="aide__btn-icone" data-aid-fermer data-i18n-attr="aria-label:aide.fermer;title:aide.fermer">${icone('i-close')}</button>
    </header>
    <div class="aide__fil" data-bind="aide-fil" aria-live="polite"></div>
    <p class="aide__alerte" data-bind="aide-alerte" role="status" hidden></p>
    <form class="aide__saisie" data-bind="aide-form">
      <label class="caption" data-bind="aide-label" hidden></label>
      <textarea rows="2" maxlength="2000" data-bind="aide-texte"></textarea>
      <div class="aide__saisie-actions">
        <button type="button" class="btn btn--secondary" data-aid-annuler hidden><span data-i18n="aide.annuler"></span></button>
        <button type="submit" class="btn btn--primary" data-bind="aide-envoyer">${icone('i-send')}<span data-i18n="aide.envoyer"></span></button>
      </div>
    </form>
    <footer class="aide__pied">
      <span class="caption muted" data-i18n="aide.pied"></span>
      <button type="button" class="aide__lien-btn" data-aid-fondateur><span data-i18n="aide.ecrire_fondateur"></span></button>
    </footer>`
  document.body.appendChild(panneau)
  window.I18n && window.I18n.apply(panneau)

  panneau.querySelector('[data-aid-fermer]').addEventListener('click', fermer)
  panneau.querySelector('[data-aid-nouvelle]').addEventListener('click', nouvelleConversation)
  panneau.querySelector('[data-aid-fondateur]').addEventListener('click', () => basculerFondateur(true))
  panneau.querySelector('[data-aid-annuler]').addEventListener('click', () => basculerFondateur(false))
  panneau.querySelector('[data-bind="aide-form"]').addEventListener('submit', (e) => { e.preventDefault(); envoyer() })
  panneau.querySelector('[data-bind="aide-texte"]').addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); envoyer() }
  })
  panneau.addEventListener('keydown', (e) => { if (e.key === 'Escape') fermer() })
  panneau.querySelector('[data-bind="aide-fil"]').addEventListener('click', clicDansLeFil)
  if (!ecouteLangue) {
    // Une seule fois par page : le panneau se reconstruit, l'écoute ne se
    // cumule pas.
    ecouteLangue = true
    document.addEventListener('i18n:changed', () => { if (panneau) { window.I18n.apply(panneau); peindre() } })
  }
  return panneau
}

const $ = (nom) => panneau && panneau.querySelector(`[data-bind="${nom}"]`)

function libelleType (type) {
  return t(`aide.type_${['depannage', 'evolution', 'question'].includes(type) ? type : 'question'}`)
}

function htmlMessage (m, dernierIA) {
  if (m.role === 'hote') return `<div class="aide__msg aide__msg--hote">${esc(m.texte)}</div>`
  if (m.role === 'fondateur') {
    return `<div class="aide__msg aide__msg--fondateur"><span class="caption" data-i18n="aide.reponse_fondateur"></span><div>${esc(m.texte)}</div></div>`
  }
  const etapes = Array.isArray(m.etapes) ? m.etapes : []
  const liste = etapes.length
    ? `<ol class="aide__etapes">${etapes.map(e => `<li><span>${esc(e.texte)}</span>${e.lien && e.ecran !== donnees.ecran
      ? ` <a class="aide__lien" href="${esc(e.lien)}">${esc(t('aide.ouvrir_ecran', { ecran: nomEcran(e.ecran) }))}</a>` : ''}</li>`).join('')}</ol>`
    : ''
  const guider = etapes.length && m.id
    ? `<button type="button" class="btn btn--secondary aide__guider" data-aid-guider="${esc(m.id)}"><span data-i18n="aide.me_guider"></span></button>` : ''
  let avis = ''
  if (m.id && m === dernierIA) {
    avis = m.utile === null || m.utile === undefined
      ? `<div class="aide__avis"><span class="caption" data-i18n="aide.aide_utile"></span>
          <button type="button" class="aide__puce" data-aid-avis="oui" data-message="${esc(m.id)}"><span data-i18n="aide.oui"></span></button>
          <button type="button" class="aide__puce" data-aid-avis="non" data-message="${esc(m.id)}"><span data-i18n="aide.non"></span></button></div>`
      : `<p class="caption muted" data-i18n="aide.merci"></p>`
  }
  // Une réponse faite d'étapes seules arrive sans texte : la liste suffit.
  return `<div class="aide__msg aide__msg--ia">${m.texte ? `<div>${esc(m.texte)}</div>` : ''}${liste}${guider}${avis}</div>`
}

function htmlTicket (tk) {
  if (!tk) return ''
  const etat = tk.etat === 'repondu' ? 'aide.ticket_repondu' : tk.etat === 'regle' ? 'aide.ticket_regle' : 'aide.ticket_prevenu'
  return `<div class="aide__ticket">
    <strong>${esc(t('aide.ticket_transmis', { libelle: tk.libelle || '' }))}</strong>
    <span class="caption">${esc(libelleType(tk.type))}${tk.urgence === 'urgente' ? ` · ${esc(t('aide.urgent'))}` : ''}</span>
    <span class="caption muted" data-i18n="${etat}"></span>
  </div>`
}

function peindre () {
  if (!panneau) return
  $('aide-ecran').textContent = t('aide.vous_etes_sur', { ecran: nomEcran(donnees.ecran) })
  const ia = donnees.messages.filter(m => m.role === 'ia')
  const dernierIA = ia[ia.length - 1] || null
  const fil = donnees.messages.length
    ? donnees.messages.map(m => htmlMessage(m, dernierIA)).join('')
    : `<p class="aide__accueil" data-i18n="aide.accueil"></p>`
  const attente = enCours ? `<p class="aide__attente caption muted" data-i18n="aide.en_cours"></p>` : ''
  // ⚠ « TRANSMETTRE » SEULEMENT QUAND RIEN N'ATTEND LE FONDATEUR (recette du
  // 20 décembre 2026 : le bouton s'affichait au-dessus de la carte
  // « Transmis »). Quand une demande attend déjà (« à traiter ») :
  //  - la réponse notée l'a ouverte elle-même : rien à proposer ;
  //  - c'est une autre réponse : « Ajouter à ma demande » (choix de Thierry,
  //    20 décembre 2026) — la demande en attente est complétée.
  // Une demande « répondu » se retransmet : elle repasse « à traiter ».
  const dejaEnAttente = donnees.ticket && donnees.ticket.etat === 'a_traiter'
  const note = donnees.messages.find(m => m.id && m.id === messageNote)
  const cle = !proposerTransmission || modeFondateur ? null
    : !dejaEnAttente ? ['aide.proposer_transmettre', 'aide.transmettre']
      : note && note.a_transmis ? null : ['aide.proposer_ajouter', 'aide.ajouter_demande']
  const proposition = cle
    ? `<div class="aide__msg aide__msg--ia"><div data-i18n="${cle[0]}"></div>
        <button type="button" class="btn btn--secondary" data-aid-transmettre><span data-i18n="${cle[1]}"></span></button></div>` : ''
  $('aide-fil').innerHTML = fil + attente + proposition + htmlTicket(donnees.ticket)
  window.I18n && window.I18n.apply($('aide-fil'))
  const al = $('aide-alerte')
  al.hidden = !alerte
  al.textContent = alerte ? t(alerte.cle) : ''
  $('aide-label').hidden = !modeFondateur
  $('aide-label').textContent = modeFondateur ? t('aide.message_fondateur') : ''
  const zone = $('aide-texte')
  zone.placeholder = t(modeFondateur ? 'aide.placeholder_fondateur' : 'aide.placeholder')
  zone.disabled = enCours
  $('aide-envoyer').disabled = enCours
  $('aide-envoyer').querySelector('span').textContent = t(modeFondateur ? 'aide.transmettre' : 'aide.envoyer')
  panneau.querySelector('[data-aid-annuler]').hidden = !modeFondateur
  const f = $('aide-fil')
  f.scrollTop = f.scrollHeight
}

// ─── Gestes ─────────────────────────────────────────────────────────────────

function basculerFondateur (oui) {
  modeFondateur = !!oui
  proposerTransmission = false
  peindre()
  $('aide-texte').focus()
}

async function envoyer () {
  if (enCours) return
  const zone = $('aide-texte')
  const texte = zone.value.trim()
  if (modeFondateur) return transmettre(texte)
  if (!texte) { alerte = { cle: 'aide.err_texte' }; return peindre() }
  enCours = true
  alerte = null
  proposerTransmission = false
  donnees.messages.push({ id: null, role: 'hote', texte })
  zone.value = ''
  peindre()
  try {
    const r = await api.aide.envoyer({
      action: 'demander', conversation: donnees.conversation, texte,
      chemin: location.pathname, appareil: appareil(), langue: langue()
    }, { refusGeres: REFUS_GERES })
    donnees.conversation = r.conversation
    ecrireEtat({ conversation: r.conversation, nouvelle: false })
    donnees.messages.push(r.message)
    if (r.ticket) donnees.ticket = r.ticket
    // L'IA a voulu transmettre, mais le compte a trop de demandes en attente.
    if (r.ticket_refuse === 'trop_de_demandes') alerte = { cle: 'aide.err_trop_demandes' }
  } catch (err) {
    alerte = { cle: cleErreur(err) }
    // La question est gardée au serveur : on relit pour avoir son identifiant
    // et celui de la conversation, sans perdre ce qui s'affichait.
    // Après « Nouvelle conversation », la relecture rend la conversation que
    // cette question a créée au serveur — et rien si elle n'a rien créé
    // (paramètre `apres`, review 1 D4 puis review 2).
    const cle = alerte.cle
    await relire()
    alerte = { cle }
  } finally {
    enCours = false
    peindre()
  }
}

function cleErreur (err) {
  const code = err && err.code
  if (code === 'plafond_jour') return 'aide.err_plafond_jour'
  if (code === 'plafond_mois') return 'aide.err_plafond_mois'
  if (code === 'conversation_pleine') return 'aide.err_pleine'
  if (code === 'ia_indisponible') return 'aide.err_ia'
  if (code === 'texte_trop_long') return 'aide.err_trop_long'
  if (code === 'texte_requis') return 'aide.err_texte'
  if (code === 'trop_de_demandes') return 'aide.err_trop_demandes'
  // Deux 403 différents : la lecture admin du fondateur (« Lecture seule »), et
  // un accès retiré au compte. Ils ne se disent pas de la même façon.
  if (err && err.status === 403) return code === 'Lecture seule' ? 'aide.err_lecture_admin' : 'aide.err_droits'
  return 'aide.err_reseau'
}

async function transmettre (texte) {
  if (enCours) return
  enCours = true
  alerte = null
  peindre()
  try {
    const r = await api.aide.envoyer({
      action: 'transmettre', conversation: donnees.conversation, texte: texte || null,
      chemin: location.pathname, appareil: appareil(), langue: langue(), erreurs: erreursDeLaPage()
    }, { refusGeres: REFUS_GERES })
    donnees.conversation = r.conversation
    ecrireEtat({ conversation: r.conversation, nouvelle: false })
    if (texte) donnees.messages.push({ id: null, role: 'hote', texte })
    donnees.ticket = r.ticket
    $('aide-texte').value = ''
    modeFondateur = false
    proposerTransmission = false
  } catch (err) {
    alerte = { cle: cleErreur(err) }
  } finally {
    enCours = false
    peindre()
  }
}

async function noterAvis (message, utile) {
  const m = donnees.messages.find(x => x.id === message)
  if (m) m.utile = utile
  proposerTransmission = !utile
  messageNote = message
  peindre()
  try {
    await api.aide.envoyer({ action: 'avis', conversation: donnees.conversation, message, utile }, { refusGeres: REFUS_GERES })
  } catch { /* l'avis est un confort : son échec ne gêne pas l'hôte */ }
}

function clicDansLeFil (e) {
  const a = e.target.closest('[data-aid-avis]')
  if (a) return noterAvis(a.dataset.message, a.dataset.aidAvis === 'oui')
  if (e.target.closest('[data-aid-transmettre]')) return transmettre(null)
  const g = e.target.closest('[data-aid-guider]')
  if (g) return commencerGuidage(g.dataset.aidGuider)
}

async function nouvelleConversation () {
  const quittee = donnees.conversation
  donnees.conversation = null
  donnees.messages = []
  donnees.ticket = null
  modeFondateur = false
  proposerTransmission = false
  alerte = null
  // `nouvelle` porte l'identifiant de la conversation QUITTÉE : la reprise de
  // la dernière conversation (7 jours) ne doit pas la ramener.
  ecrireEtat({ conversation: null, nouvelle: quittee || null })
  peindre()
  $('aide-texte').focus()
}

// ─── Guidage pas à pas ──────────────────────────────────────────────────────

function etapesDu (message) {
  const m = donnees.messages.find(x => x.id === message)
  return m && Array.isArray(m.etapes) ? m.etapes : []
}

function commencerGuidage (message) {
  if (!etapesDu(message).length) return
  ecrireEtat({ mode: 'guidage', guidage: { message, index: 0 } })
  retirerPanneau()
  afficherGuidage()
}

function afficherGuidage () {
  const e = lireEtat()
  const g = e.guidage || {}
  const etapes = etapesDu(g.message)
  const i = Number.isInteger(g.index) ? g.index : 0
  if (!etapes.length || i < 0 || i >= etapes.length) { ecrireEtat({ mode: 'ouverte', guidage: null }); return ouvrir() }
  const etape = etapes[i]
  if (!barre) {
    barre = document.createElement('div')
    barre.className = 'aide-barre'
    barre.setAttribute('role', 'status')
    document.body.appendChild(barre)
    barre.addEventListener('click', (ev) => {
      if (ev.target.closest('[data-aid-suivante]')) return etapeSuivante()
      if (ev.target.closest('[data-aid-rouvrir]')) { ecrireEtat({ mode: 'ouverte', guidage: null }); retirerBarre(); return ouvrir() }
    })
  }
  const derniere = i === etapes.length - 1
  const aller = etape.lien && etape.ecran !== donnees.ecran
    ? `<a class="aide-barre__aller" href="${esc(etape.lien)}">${esc(t('aide.ouvrir_ecran', { ecran: nomEcran(etape.ecran) }))}</a>` : ''
  barre.innerHTML = `
    <div class="aide-barre__texte">
      <span class="caption">${esc(t('aide.etape', { n: i + 1, total: etapes.length }))}</span>
      <span>${esc(etape.texte)}</span>
      ${aller}
    </div>
    <div class="aide-barre__actions">
      <button type="button" class="btn btn--primary" data-aid-suivante><span>${esc(t(derniere ? 'aide.terminer' : 'aide.suivante'))}</span></button>
      <button type="button" class="btn btn--secondary" data-aid-rouvrir><span>${esc(t('aide.ouvrir_aide'))}</span></button>
    </div>`
}

function etapeSuivante () {
  const e = lireEtat()
  const g = e.guidage || {}
  const etapes = etapesDu(g.message)
  const i = (Number.isInteger(g.index) ? g.index : 0) + 1
  if (i >= etapes.length) {
    ecrireEtat({ mode: 'fermee', guidage: null })
    return retirerBarre()
  }
  ecrireEtat({ guidage: { message: g.message, index: i } })
  afficherGuidage()
}

function retirerBarre () { if (barre) { barre.remove(); barre = null } }
function retirerPanneau () { if (panneau) { panneau.remove(); panneau = null } }

// ─── Ouverture et fermeture ─────────────────────────────────────────────────

export async function ouvrir () {
  retirerBarre()
  ecrireEtat({ mode: 'ouverte', guidage: null })
  await chargerFeuille()
  construirePanneau()
  peindre()
  await relire()
  peindre()
  const zone = $('aide-texte')
  if (zone) zone.focus()
}

export function fermer () {
  ecrireEtat({ mode: 'fermee', guidage: null })
  retirerPanneau()
  retirerBarre()
  const b = document.querySelector('[data-aid-ouvrir]')
  if (b) b.focus()
}

/** Au chargement d'une page : l'aide reprend là où l'hôte l'a laissée. */
export async function reprendre () {
  const e = lireEtat()
  if (e.mode === 'ouverte') return ouvrir()
  if (e.mode === 'guidage') {
    await chargerFeuille()
    await relire()
    return afficherGuidage()
  }
}

export const _interne = { donnees, cleErreur, htmlMessage, erreursDeLaPage }
