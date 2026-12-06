// shared/info-manquante.js — la carte « Information manquante » de Messages.
// Spec : docs/specs/spec-info-manquante-choix.md (étape 1 : A et B).
//
// Ce module ne touche ni au réseau ni au DOM : il décide QUELLE carte montrer,
// QUAND « Rédiger la réponse » devient possible, et CE QUI part au serveur.
// La page (pages/messages.html) fait l'appel et le rendu. Séparés pour que les
// règles qui comptent — une carte périmée, une précision oubliée, des choix
// pris sur d'anciennes questions — se testent sans navigateur.
//
// ⚠ LES QUESTIONS VIENNENT DU SERVEUR, DÉJÀ TRIÉES : `GET /api/messages?direct=1`
// rend `infos: [{ id, book_id, property_id, created_at, maj, questions }]`,
// sans la note interne (`suggested_reply`) et sans les tâches système (pause,
// arrêt de l'agent). Ce module ne refait pas ce tri : il n'en a pas les moyens.

// Copies tenues par un test contre lib/guestflow/rediger.js : le serveur
// refuse ce que le client laisserait passer, mais un écart se voit en rouge.
export const REPONSES = Object.freeze(['oui', 'non', 'autre'])
export const MAX_PRECISION = 300
export const MAX_BROUILLON = 4000
// Une rédaction ne tient pas la page plus longtemps : au-delà, elle est
// abandonnée côté écran et l'hôte peut écrire (review 1, constat 2).
export const DELAI_REDACTION_MS = 30000

const momentInfo = (x) => { const t = new Date(x).getTime(); return Number.isFinite(t) ? t : null }

/**
 * Vaut réponse de l'hôte (dette 166, spec info-manquante-reponse-hote §2 A) :
 * un message SORTANT de l'HÔTE (`sender: 'host'`), quel que soit son chemin. Ni
 * une réponse de l'IA (`ai`) ni un modèle (`auto`) : un « 👍 » de l'agent ne
 * répond pas à une question — c'est lui qui cachait la carte le 23 novembre.
 * Un message affiché localement après un envoi depuis la page (`_local`) est
 * un message de l'hôte : c'est lui qui l'a écrit, et le serveur l'écrira
 * `host` (`api/channel-message.js`).
 */
export function estReponseHote (m) {
  return !!m && m.direction === 'outbound' && (m.sender === 'host' || m._local === true)
}

/**
 * La carte à montrer sous le fil, ou `null`.
 * La plus RÉCENTE des tâches servies, et seulement si l'hôte n'a pas répondu
 * depuis que la QUESTION est apparue (`created_at`).
 * ⚠ `created_at`, PLUS `maj` (dette 166, A3). Vécu le 23 novembre 2026 sur La
 * bulle : l'hôte répond à 16:57 depuis l'appli Airbnb, le cron complète la
 * tâche à 17:00 (`maj`), et la carte se remontre — sa réponse était « avant »
 * la tâche. Le cron ferme désormais la tâche quand l'hôte répond
 * (`fermerApresReponseHote`, lib/cron-classify.js) ; cette règle est le filet
 * de la fenêtre qui précède son passage.
 * L'ordre entre les tâches suit toujours `maj` : la plus récemment mise à jour
 * est celle que l'hôte doit voir.
 */
export function infoAAfficher (infos, messages) {
  const liste = (Array.isArray(infos) ? infos : [])
    .filter(x => x && x.id != null && Array.isArray(x.questions) && x.questions.length && momentInfo(x.maj || x.created_at) != null)
  if (!liste.length) return null
  const plusRecente = liste.reduce((a, b) => momentInfo(b.maj || b.created_at) > momentInfo(a.maj || a.created_at) ? b : a)
  const depuis = momentInfo(plusRecente.created_at || plusRecente.maj)
  const liste2 = Array.isArray(messages) ? messages : []
  const reponses = liste2.filter(m => estReponseHote(m) && momentInfo(m.sent_at) != null).map(m => momentInfo(m.sent_at))
  if (!reponses.length) return plusRecente
  const derniereReponse = Math.max(...reponses)
  // ⚠ DEUX CONDITIONS, COMME LE CRON (review 1, constat 1 ;
  // `questionRepondue`, lib/guestflow/reponse-hote.js) : l'hôte a répondu après
  // la question, OU il a le dernier mot sur le voyageur. La seconde couvre la
  // réponse tapée dans l'appli AVANT que le cron crée la tâche (16:49 contre
  // 16:50), entrée dans le cœur seulement à l'import.
  const entrants = liste2.filter(m => m && m.direction === 'inbound' && momentInfo(m.sent_at) != null).map(m => momentInfo(m.sent_at))
  const dernierVoyageur = entrants.length ? Math.max(...entrants) : null
  const repondu = derniereReponse > depuis || (dernierVoyageur != null && derniereReponse > dernierVoyageur)
  return repondu ? null : plusRecente
}

/** L'état de la carte à son ouverture : aucune réponse choisie. */
export function etatInitial (info) {
  return {
    tacheId: info ? String(info.id) : null,
    questions: info ? info.questions.slice() : [],
    choix: (info ? info.questions : []).map(() => ({ reponse: null, precision: '' }))
  }
}

/**
 * La même carte, toujours ? Une tâche COMPLÉTÉE par le cron garde son `id`
 * mais change de questions : l'état de l'hôte ne vaut plus, il repart à zéro.
 */
export function memeCarte (etat, info) {
  if (!etat || !info || String(etat.tacheId) !== String(info.id)) return false
  return etat.questions.length === info.questions.length && etat.questions.every((q, i) => q === info.questions[i])
}

/** Choisir Oui / Non / Autre pour la question `i`. Rend un NOUVEL état. */
export function choisir (etat, i, reponse) {
  if (!REPONSES.includes(reponse) || !etat.choix[i]) return etat
  const choix = etat.choix.map((c, j) => j === i ? { ...c, reponse } : c)
  return { ...etat, choix }
}

/** La précision d'un « Autre », bornée comme au serveur. */
export function preciser (etat, i, texte) {
  if (!etat.choix[i]) return etat
  const precision = String(texte == null ? '' : texte).slice(0, MAX_PRECISION)
  const choix = etat.choix.map((c, j) => j === i ? { ...c, precision } : c)
  return { ...etat, choix }
}

/** « Rédiger la réponse » : chaque question a un choix, et chaque « Autre » sa précision. */
export function pretARediger (etat) {
  return !!(etat && etat.choix.length && etat.choix.every(c =>
    REPONSES.includes(c.reponse) && (c.reponse !== 'autre' || c.precision.trim())))
}

/** Le corps de `POST /api/guestflow-rediger`, action `choix`. */
export function corpsChoix (etat, bookingId) {
  return {
    action: 'choix',
    bookingId: String(bookingId),
    tacheId: etat.tacheId,
    choix: etat.choix.map((c, i) => c.reponse === 'autre'
      ? { question: etat.questions[i], reponse: c.reponse, precision: c.precision.trim() }
      : { question: etat.questions[i], reponse: c.reponse })
  }
}

/** Le bouton « IA » n'apparaît que si du texte est tapé. */
export function iaPossible (brouillon) {
  const b = String(brouillon == null ? '' : brouillon).trim()
  return b.length > 0 && b.length <= MAX_BROUILLON
}

/** Le corps de `POST /api/guestflow-rediger`, action `texte`. */
export function corpsTexte (bookingId, brouillon) {
  return { action: 'texte', bookingId: String(bookingId), brouillon: String(brouillon || '').trim() }
}

// Chaque refus du serveur a sa phrase (clés i18n `messages.info.erreur.*`).
// Une erreur inconnue retombe sur « réessayez » : jamais un écran muet.
const CLES_ERREUR = {
  en_pause: 'en_pause',
  garde_ia: 'garde_ia',
  ia_indisponible: 'ia_indisponible',
  deja_traitee: 'deja_traitee',
  sans_question: 'deja_traitee',
  questions_changees: 'questions_changees',
  deja_close: 'deja_traitee'
}
export function cleErreur (code) {
  return 'messages.info.erreur.' + (CLES_ERREUR[code] || 'autre')
}

/**
 * Après un refus, faut-il RELIRE la carte ? Oui quand la tâche a bougé
 * ailleurs (traitée, complétée) : la garder à l'écran inviterait à répondre
 * à une question qui n'est plus celle-là.
 */
export function relireApres (code) {
  return code === 'deja_traitee' || code === 'sans_question' || code === 'questions_changees' || code === 'deja_close'
}

// ─── Étape 2 (spec §2 C) : retenir la réponse dans la base ──────────────────
// Après l'envoi d'une réponse rédigée par l'IA (A ou B) sur une question
// ouverte, l'IA propose d'enregistrer une réponse prête, ou d'en mettre une à
// jour. ⚠ RIEN N'EST ÉCRIT SANS LE GESTE DE L'HÔTE : « Enregistrer » passe par
// le writer UNIQUE de la base (`POST /api/ecran/connaissance`), avec ses gardes.
// « Modifier » se fait dans la carte (décision de Thierry du 18 novembre 2026).

// Copies des bornes du writer de la base, tenues par un test.
export const MAX_SUJET_BASE = 200
export const MAX_TEXTE_BASE = 4000

/** Le corps de `POST /api/guestflow-rediger`, action `base`. */
export function corpsBase (bookingId, tacheId, envoye) {
  return { action: 'base', bookingId: String(bookingId), tacheId: String(tacheId), envoye: String(envoye || '').trim() }
}

/**
 * Les propositions reçues, prêtes à afficher. Seules celles qui ont la forme
 * attendue passent : une modification sans identifiant ne saurait pas QUELLE
 * réponse elle remplace.
 * Statuts : 'proposee' → 'edition' (« Modifier ») → 'enregistrement' →
 * 'enregistree' ; ou 'ecartee' (« Non merci »).
 */
export function propositionsInitiales (liste) {
  return (Array.isArray(liste) ? liste : [])
    .filter(p => p && (p.action === 'creer' || (p.action === 'modifier' && p.id != null && p.id !== '')) &&
      typeof p.sujet === 'string' && p.sujet.trim() && typeof p.texte === 'string' && p.texte.trim())
    .map(p => ({
      action: p.action, id: p.action === 'modifier' ? p.id : null, sujet: p.sujet, texte: p.texte,
      avant: p.action === 'modifier' ? String(p.avant || '') : null, statut: 'proposee', erreur: null
    }))
}

/** Les propositions encore à l'écran (« Non merci » les retire). */
export function propositionsVisibles (liste) {
  return (Array.isArray(liste) ? liste : []).filter(p => p && p.statut !== 'ecartee')
}

/**
 * Le corps du writer de la base pour « Enregistrer » : `{ ok, corps }`, ou
 * `{ ok: false, erreur }` (clé `messages.info.base.erreur.*`) sans appel.
 * Une CRÉATION est lisible par l'IA (spec : c'est tout son objet) ; une
 * MODIFICATION ne touche pas au cadenas que l'hôte a peut-être posé.
 */
export function corpsEnregistrer (p, refBien) {
  const sujet = String((p && p.sujet) || '').trim()
  const texte = String((p && p.texte) || '').trim()
  if (!p || !refBien) return { ok: false, erreur: 'messages.info.base.erreur.echec' }
  if (!sujet || !texte) return { ok: false, erreur: 'messages.info.base.erreur.vide' }
  if (sujet.length > MAX_SUJET_BASE || texte.length > MAX_TEXTE_BASE) return { ok: false, erreur: 'messages.info.base.erreur.trop_long' }
  const corps = { action: 'enregistrer', bien: String(refBien), key: sujet, value: texte }
  if (p.action === 'modifier') corps.id = p.id
  else corps.lisible_par_ia = true
  return { ok: true, corps }
}

/** La phrase d'un refus du writer de la base ; jamais un écran muet. */
export function cleErreurBase (err) {
  const code = err && err.code, statut = err && err.status
  if (statut === 409 && code === 'sujet_existe') return 'messages.info.base.erreur.sujet_existe'
  if (statut === 404) return 'messages.info.base.erreur.introuvable'
  // Un refus définitif (logement archivé, compte du sélecteur) : pas « réessayez ».
  if (statut === 403) return 'messages.info.base.erreur.refuse'
  if (statut === 400 && code === 'trop_long') return 'messages.info.base.erreur.trop_long'
  return 'messages.info.base.erreur.echec'
}
