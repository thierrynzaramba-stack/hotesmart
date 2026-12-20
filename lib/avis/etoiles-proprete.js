// lib/avis/etoiles-proprete.js
// La propreté d'un avis Airbnb se lit aussi par ses ÉTOILES (décisions de
// Thierry du 20 décembre 2026, docs/specs/spec-avis-proprete-etoiles.md) :
//   5 étoiles  -> positif, même sans texte ;
//   4 étoiles  -> neutre (« rien signalé ») : il y a un défaut relevé ;
//   3 ou moins -> remarque ;
//   un reproche (mention négative ou texte) l'emporte toujours.
//
// ⚠ UN SEUL ENDROIT POUR CETTE RÈGLE. La classification des avis entrants
// (lib/cron-reviews-classify.js) l'applique par `combinerAvecEtoiles`, et le
// reclassement de l'historique (migrations/2026-12-20-avis-proprete-etoiles.sql)
// en reproduit la table — la parité se prouve sur les vraies lignes en recette.
//
// ⚠ AIRBNB SEULEMENT. Booking n'a pas d'étoiles : via Beds24 son seuil reste
// celui de `classerParRegle`, via Channex sa note est ignorée (échelles
// incohérentes, KB avis-voyageurs §3).
//
// ⚠ UNE NOTE NULLE N'EST PAS UNE ÉTOILE. Airbnb livre l'avis masqué sans note
// (mesure du 20 décembre 2026 : 61 masqués, tous sans `score_clean`) ; un objet
// révélé vide arrive à 0. Lire 0 comme « 0 étoile » en ferait une remarque
// adressée à la prestataire pour un avis que personne n'a écrit.

// Airbnb livre la catégorie sur 10 : une étoile vaut 2 (KB avis-voyageurs,
// « Ce que la mesure dit des échelles »).
const POINTS_PAR_ETOILE = 2

// Le nombre d'étoiles de propreté (1 à 5), ou `null` quand l'avis n'en porte
// pas d'exploitable.
function etoilesProprete (avis) {
  if (!avis || avis.ota !== 'airbnb') return null
  if (avis.is_hidden === true) return null
  const s = avis.score_clean
  if (s === null || s === undefined || s === '') return null
  const n = Number(s)
  if (!Number.isFinite(n) || n <= 0) return null
  // Airbnb ne rend que des notes paires ; l'arrondi ne sert qu'à ne jamais
  // afficher une demi-étoile si une note impaire arrivait un jour.
  return Math.min(5, Math.max(1, Math.round(n / POINTS_PAR_ETOILE)))
}

function verdictDesEtoiles (etoiles) {
  if (etoiles >= 5) return 'positif'
  if (etoiles === 4) return 'rien_signale'
  return 'remarque'
}

// Applique la règle des étoiles à ce que la classification a conclu SANS elle
// (`{ verdict, extrait, ... }`). Rend le résultat tel quel quand l'avis n'a pas
// d'étoiles.
//
// ⚠ L'EXTRAIT NE SURVIT QUE SUR UN POSITIF QUI SALUAIT DÉJÀ LA PROPRETÉ, ou sur
// une remarque. Un « rien signalé » n'a jamais d'extrait (même règle que
// `lireReponse`) ; et un positif né des seules étoiles n'a rien à citer.
function combinerAvecEtoiles (resultat, etoiles) {
  if (!resultat || etoiles === null || etoiles === undefined) return resultat
  if (resultat.verdict === 'remarque') return resultat
  const verdict = verdictDesEtoiles(etoiles)
  if (verdict === resultat.verdict) return resultat
  return { ...resultat, verdict, extrait: null, par_etoiles: true }
}

module.exports = { etoilesProprete, verdictDesEtoiles, combinerAvecEtoiles, POINTS_PAR_ETOILE }
