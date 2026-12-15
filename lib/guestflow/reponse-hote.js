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

// ⚠ LE FIL SANS RÉSERVATION N'EST PAS UN FIL (dette 176). Le cron range sous
// une même clé, 'unknown', TOUS les messages sans réservation d'un bien : les
// demandes avant réservation de voyageurs DIFFÉRENTS. Vécu le 6 décembre 2026,
// au premier passage de la dette 166 en production : l'hôte répond à UNE
// demande (19:44Z), et le cron ferme ou retire 9 tâches de ce bien, venues
// d'au moins trois conversations. Aucune des règles de ce module (A1, A2, A4)
// ne s'applique donc à ce pseudo-fil : il garde le comportement d'avant la
// dette 166. Le séparer par fil (`provider_thread_id`, dette 129) est la suite,
// au registre.
const FIL_SANS_RESERVATION = 'unknown'
function filSansReservation (bookingId) {
  return bookingId == null || String(bookingId) === '' || String(bookingId) === FIL_SANS_RESERVATION
}
// Le résumé posé sur une proposition retirée. L'hôte la retrouve dans
// l'historique des tâches : elle n'est pas supprimée, elle ne part plus.
const RESUME_RETIREE = 'Retirée : vous avez répondu au voyageur.'
// Le résumé d'un brouillon différé DÉSARMÉ quand on ne peut pas savoir si le
// message côté hôte est le sien ou un des nôtres (Beds24, index illisible).
const RESUME_DESARME = 'Envoi différé suspendu : une réponse a peut-être déjà été donnée au voyageur. Vérifiez puis envoyez si besoin.'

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
 * A1 : une tâche `info_unknown` est close si l'hôte a répondu APRÈS sa création
 * (spec §2 A1) OU après le dernier message du voyageur qu'elle porte.
 * ⚠ LES DEUX CONDITIONS, ET CHACUNE FERME UN CAS RÉEL (review 1, constat 1).
 * Toutes deux viennent du même retard : la réponse tapée dans l'appli n'entre
 * dans le cœur qu'à l'import (toutes les 10 minutes), donc le cron peut créer ou
 * compléter une tâche sans la voir.
 *   - Le §0 (La bulle, 23 novembre) : tâche créée à 16:50, réponse à 16:57, puis
 *     « d'accord, nous attendons » à 16:57:34 plié DANS la tâche à 17:00. Le
 *     dernier message du voyageur est postérieur à la réponse : seule la
 *     création la ferme.
 *   - La review : réponse à 16:49, tâche créée à 16:50 sur une question de
 *     16:47. La création est postérieure à la réponse : seul le dernier message
 *     du voyageur la ferme.
 * `dernierMessageVoyageur` lit `source_thread`, que la complétion d'une tâche
 * met à jour (lib/cron-classify.js) ; sans fil lisible, il rend `created_at`.
 */
function questionRepondue (tache, derniereHote) {
  const rep = moment(derniereHote)
  if (rep == null) return false
  const creee = moment(tache && tache.created_at)
  const voyageur = dernierMessageVoyageur(tache)
  return (creee != null && creee < rep) || (voyageur != null && voyageur < rep)
}

module.exports = {
  SENDER_HOTE, MOTIF_HOTE_A_REPONDU, RESUME_RETIREE, RESUME_DESARME, FIL_SANS_RESERVATION,
  derniereReponseHote, dernierMessageVoyageur, propositionDepassee, questionRepondue, filSansReservation
}
