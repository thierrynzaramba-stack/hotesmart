// lib/ia/modele.js — LE modèle Claude d'HôteSmart, et ce qu'il change à l'appel.
//
// ⚠ DÉCISION DE THIERRY DU 21 NOVEMBRE 2026 : « on passe HôteSmart sur
// Haiku 5.5 directement depuis Claude ». Choisi au Labo IA sur ses vraies
// données : 98/99 sur 33 conversations, 6 annulations ou pannes signalées sur 6,
// 19 factures manuscrites lues justes sur 20 (docs/kb/modele-ia.md).
//
// Un seul endroit porte l'identifiant : changer de modèle ne doit plus demander
// de retrouver onze chaînes recopiées.
//
// ⚠ HAIKU 5.5 RAISONNE AVANT DE RÉPONDRE, ET ÇA CHANGE TROIS CHOSES À L'APPEL
// (guide de migration Anthropic, docs/kb/modele-ia.md) :
//   1. la réponse peut commencer par un ou plusieurs blocs `thinking` : le texte
//      se lit par TYPE de bloc (`texteDe`), jamais par position — `content[0]`
//      serait le raisonnement, vide, et chaque appel « échouerait » en silence ;
//   2. le raisonnement se compte dans `max_tokens` : un plafond réglé pour
//      Haiku 4.5 (200, 500, 900…) s'arrêterait après la réflexion, avant le
//      texte (`maxTokens` ajoute la marge) ;
//   3. l'effort se règle par `output_config.effort` : `low` là où Haiku 4.5
//      tournait sans réfléchir (traduire, reformuler, classer), et rien —
//      l'effort par défaut, celui qui a été mesuré au Labo — là où la qualité a
//      été éprouvée (réponses aux voyageurs, lecture des factures).

const MODELE = 'claude-haiku-5-5'

// Haiku 4.5 et les modèles plus anciens ne raisonnent pas ; tous les autres
// modèles Claude d'aujourd'hui peuvent placer un bloc `thinking` en tête.
const raisonne = (modele) => !/^claude-(haiku-4|3)/.test(String(modele || ''))

// La place laissée au raisonnement, en plus du texte attendu. La sortie se paie
// au RÉEL (0,50 $ le million de tokens sur Haiku 5.5) : le plafond ne coûte rien
// tant qu'il n'est pas atteint, il évite seulement une réponse coupée.
const MARGE_RAISONNEMENT = 3000

/** Le plafond `max_tokens` pour un texte attendu de `texte` tokens au plus. */
const maxTokens = (modele, texte) => (raisonne(modele) ? texte + MARGE_RAISONNEMENT : texte)

/**
 * Les paramètres d'un appel « simple » (traduire, reformuler, classer) : effort
 * bas sur un modèle qui raisonne, rien sur un modèle qui ne connaît pas le
 * paramètre (Haiku 4.5 le refuse en 400).
 */
const effortBas = (modele) => (raisonne(modele) ? { output_config: { effort: 'low' } } : {})

/** Le texte d'une réponse : les blocs `text`, dans l'ordre, et rien d'autre. */
function texteDe (reponse) {
  const blocs = reponse && Array.isArray(reponse.content) ? reponse.content : []
  return blocs.filter(b => b && b.type === 'text' && typeof b.text === 'string').map(b => b.text).join('')
}

module.exports = { MODELE, MARGE_RAISONNEMENT, raisonne, maxTokens, effortBas, texteDe }
