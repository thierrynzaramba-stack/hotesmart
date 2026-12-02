// lib/guestflow/reponse-hote.js — « la réponse de l'hôte ferme tout » (dette 166).
// Spec : docs/specs/spec-info-manquante-reponse-hote.md §2 A.
//
// Module PUR : aucune lecture, aucune écriture. Il dit QUAND une tâche de
// l'agent est dépassée par une réponse de l'hôte. Les deux appelants —
// `lib/cron-classify.js` (fermeture à chaque passage, A1 et A2) et
// `lib/guestflow/brouillons-dus.js` (contrôle relu à l'échéance, A2) — font
// leurs lectures et leurs écritures eux-mêmes, et décident avec ces règles-ci.
//
// ⚠ VAUT RÉPONSE : un message SORTANT dont l'auteur est l'HÔTE (`host`), quel
// que soit son chemin (HôteSmart, appli Airbnb, Booking). NE VALENT PAS
// réponse : une réponse de l'IA (`ai`) ni un modèle (`auto`). Un « 👍 » de
// l'agent ne répond pas à une question (décision de Thierry du 23 novembre 2026).
// C'est plus étroit que `REPONSES_HOTE` de cron-classify (`host` ET `ai`), qui
// dit autre chose : qu'un message n'attend plus de réponse de l'AGENT.

const SENDER_HOTE = 'host'
const MOTIF_HOTE_A_REPONDU = 'hote_a_repondu'
// Le résumé posé sur une proposition retirée. L'hôte la retrouve dans
// l'historique des tâches : elle n'est pas supprimée, elle ne part plus.
const RESUME_RETIREE = 'Retirée : vous avez répondu au voyageur.'

const moment = (x) => {
  if (x == null || x === '') return null
  const t = typeof x === 'number' ? x : Date.parse(x)
  return Number.isFinite(t) ? t : null
}

/**
 * L'instant de la DERNIÈRE réponse de l'hôte dans un fil, ou `null`.
 * Accepte les deux formes du dépôt : le fil du cron (`{ source, time }`) et
 * les lignes de `messages` (`{ sender, direction, sent_at }`).
 */
function derniereReponseHote (fil) {
  let max = null
  for (const m of Array.isArray(fil) ? fil : []) {
    if (!m) continue
    const estHote = m.source !== undefined
      ? m.source === SENDER_HOTE
      : (m.sender === SENDER_HOTE && m.direction === 'outbound')
    if (!estHote) continue
    const t = moment(m.time !== undefined ? m.time : m.sent_at)
    if (t != null && (max == null || t > max)) max = t
  }
  return max
}

/**
 * L'instant du dernier message du VOYAGEUR auquel une tâche répond : le plus
 * récent message `guest` de son `source_thread` (le fil tel qu'il était quand
 * la tâche a été posée). Sans fil lisible, l'instant de création de la tâche —
 * jamais `null` quand la tâche a une date, pour que la règle puisse trancher.
 */
function dernierMessageVoyageur (tache) {
  let max = null
  const fil = tache && Array.isArray(tache.source_thread) ? tache.source_thread : []
  for (const m of fil) {
    if (!m || m.source !== 'guest') continue
    const t = moment(m.time)
    if (t != null && (max == null || t > max)) max = t
  }
  return max != null ? max : moment(tache && tache.created_at)
}

/**
 * A2 : une réponse de l'IA en attente est dépassée si l'hôte a répondu APRÈS le
 * dernier message du voyageur auquel elle répond. Une réponse de l'hôte à une
 * question PLUS ANCIENNE ne la retire pas : le voyageur a écrit depuis.
 */
function propositionDepassee (tache, derniereHote) {
  const rep = moment(derniereHote)
  const voyageur = dernierMessageVoyageur(tache)
  return rep != null && voyageur != null && rep > voyageur
}

/**
 * A1 : une tâche `info_unknown` est close si elle a été créée AVANT la dernière
 * réponse de l'hôte (spec §2 A1 : la règle compare à `created_at`).
 */
function questionRepondue (tache, derniereHote) {
  const rep = moment(derniereHote)
  const creee = moment(tache && tache.created_at)
  return rep != null && creee != null && creee < rep
}

module.exports = {
  SENDER_HOTE, MOTIF_HOTE_A_REPONDU, RESUME_RETIREE,
  derniereReponseHote, dernierMessageVoyageur, propositionDepassee, questionRepondue
}
