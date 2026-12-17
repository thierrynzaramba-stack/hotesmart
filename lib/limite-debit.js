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
//
// ⚠ LE STATUT 429 EST EXIGE, LE CODE TEXTE NE SUFFIT PAS (review 1 du correctif,
// constat 2). Un `200` portant `errors.code: http_too_many_requests` a peut-etre
// ete traite (`sendMessage` le dit lui-meme d'un 2xx avec `errors`) : le rejouer
// pourrait envoyer deux fois. Channex et Beds24 transmettent toujours le statut.
// Les codes exclus sont ceux d'un appel dont aucun statut n'a ete LU, ou qui
// n'est jamais parti — faute de programmation (`call_error`), parametre manquant
// (`missing_params`), panne reseau (`network_error`) : `classerEnvoiOta` les
// classe permanents ou incertains, et la regle ne doit pas dire autre chose.
// ⚠ ET PAS `reponse_non_json` (review 2, constat 3) : c'est AUSSI un code pose
// par nous, mais sur un statut LU. Un 429 dont le corps est une page HTML de
// passerelle — le cas le plus banal d'une limite de debit — est un refus
// certain, et il doit etre rejoue. Un test le tient de bout en bout.
const CODES_JAMAIS_LIMITE = new Set(['call_error', 'missing_params', 'network_error'])

function estLimiteDeDebit (sendRes) {
  if (!sendRes || sendRes.ok === true) return false
  if (sendRes.incertain === true || sendRes.permanent === true) return false
  if (CODES_JAMAIS_LIMITE.has(String(sendRes.error || sendRes.reason || ''))) return false
  return Number(sendRes.status) === 429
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

// ⚠ L'ECHEANCE POSEE EST UN PEU MOINS DE 5 MINUTES (review 1, constat 4). Le
// passage suivant demarre ~5 minutes plus tard, mais une seconde d'avance
// suffisait a laisser le brouillon « pas encore du », et l'essai tombait au
// passage d'apres, a 10 minutes. Une minute de marge garantit le passage suivant.
const MARGE_PASSAGE_MS = 60 * 1000
const echeanceApresLimite = (maintenant) =>
  new Date(new Date(maintenant).getTime() + REPRISE_LIMITE_MS - MARGE_PASSAGE_MS).toISOString()

module.exports = { estLimiteDeDebit, raisonLimite, REPRISE_LIMITE_MS, MARGE_PASSAGE_MS, echeanceApresLimite }
