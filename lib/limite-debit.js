// lib/limite-debit.js
// LE REFUS « TROP DE REQUETES » D'UN PARTENAIRE, RECONNU SANS RIEN LIRE.
//
// Pur, sans base ni reseau : il est charge par des modules (le chemin des
// reponses differees de l'IA) qui ne doivent pas ouvrir un client Supabase pour
// etre lus. Le compteur et la decision de rejouer vivent dans lib/envoi-ota.js
// (`reessaierApresLimite`), qui re-exporte ces deux fonctions.
//
// Decision de Thierry du 1er decembre 2026 : un 429 se rejoue au passage
// suivant. Motif et mesure : lib/envoi-ota.js.

// Un 429 est un refus CERTAIN et PASSAGER : le partenaire a repondu, il n'a pas
// pris le message. Une issue incertaine ou permanente n'en est jamais un, quel
// que soit le statut qu'elle porte : le message a peut-etre ete recu, ou rien
// n'y changera.
function estLimiteDeDebit (sendRes) {
  if (!sendRes || sendRes.ok === true) return false
  if (sendRes.incertain === true || sendRes.permanent === true) return false
  return Number(sendRes.status) === 429
    || String(sendRes.error || sendRes.reason || '') === 'http_too_many_requests'
}

// La raison consignee, avec ce que le partenaire a demande d'attendre quand il
// l'a dit (`Retry-After`, en secondes). C'est la mesure qui manquait pour
// trouver la cause des 429 de novembre 2026.
function raisonLimite (sendRes) {
  const st = Number(sendRes && sendRes.status)
  const base = `http_too_many_requests${Number.isFinite(st) && st ? ` (HTTP ${st})` : ''}`
  const ra = sendRes && sendRes.retryAfter
  return ra != null && ra !== '' ? `${base}, Retry-After ${ra} s` : base
}

// Apres un refus « trop de requetes », le prochain essai : un passage de cron
// (5 minutes). C'est la decision de Thierry, mot pour mot : « renvoyer 5 min
// plus tard ».
const REPRISE_LIMITE_MS = 5 * 60 * 1000

module.exports = { estLimiteDeDebit, raisonLimite, REPRISE_LIMITE_MS }
