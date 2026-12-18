// api/grok.js — wrapper Claude Haiku (nom legacy, NE PAS RENOMMER : CLAUDE.md).
//
// ⚠ CET ENDPOINT N'AVAIT AUCUNE AUTHENTIFICATION. N'importe qui sur Internet
// pouvait poster ici et consommer la cle Claude de la plateforme : relais IA
// gratuit et illimite, facture au compte HoteSmart. Meme famille que le `to`
// libre d'alert-test — ce n'est pas une fuite entre comptes, c'est l'usage de la
// cle plateforme par un tiers.
// Les quatre appelants (onboarding, messages, analyze, messagerie) envoyaient
// deja le jeton de session : la garde ne casse aucun parcours.

const { verifierSession, compteDemande } = require('../lib/require-permission')
const { avecContexteIA } = require('../lib/ia/journal')
const { MODELE, maxTokens, effortBas, texteDe } = require('../lib/ia/modele')

// ⚠ LE CLIENT PARTAGE (spec-journal-ia, 9 octobre 2026) : chaque appel ecrit sa
// ligne dans `ia_appels`, et une panne de FACTURATION y est signalee
// (signalerSiPanneFacturation, dans l'enveloppe de lib/cron-shared.js).
// Paresseux : cron-shared ouvre un client Supabase a son chargement.
const client = () => require('../lib/cron-shared').anthropic

// Bornes de taille : sans elles, un appelant authentifie peut faire couter autant
// qu'il veut par requete.
//
// ⚠ Calibrees sur le PLUS GROS appelant legitime, pas sur une valeur ronde :
// apps/agent-ai/analyze.html inline jusqu'a 50 conversations (message voyageur +
// reponse) dans son systemPrompt. Une borne trop basse aurait fait echouer la
// page en 400 opaque chez les hotes les plus actifs — precisement ceux a qui
// l'analyse sert.
const MAX_MESSAGES = 40
const MAX_CARACTERES = 200000

module.exports = async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Méthode non autorisée' })
  }

  const appelant = await verifierSession(req, res)
  if (!appelant) return

  try {
    const { messages, systemPrompt } = req.body || {}

    if (!Array.isArray(messages) || !messages.length) {
      return res.status(400).json({ error: 'messages requis' })
    }
    if (messages.length > MAX_MESSAGES) {
      return res.status(400).json({ error: 'Conversation trop longue' })
    }
    const taille = JSON.stringify(messages).length + String(systemPrompt || '').length
    if (taille > MAX_CARACTERES) {
      return res.status(400).json({ error: 'Requête trop longue' })
    }

    // Le journal range l'appel sous le COMPTE (comme partout ailleurs), pas sous
    // l'identite d'un membre delegue (revue de 3a9c75d). X-Compte revalide par
    // compteDemande ; refus ou panne : l'identite — c'est une attribution, elle
    // n'ouvre aucun acces.
    const cible = await compteDemande(req, appelant)
    const compte = cible && cible.compte ? cible.compte : appelant
    // Le modele d'HoteSmart (lib/ia/modele.js) : il raisonne avant de repondre,
    // donc le texte se lit par TYPE de bloc et le plafond garde la marge du
    // raisonnement. Effort bas : un assistant de saisie, pas une analyse.
    const response = await avecContexteIA({ fonction: 'assistant', userId: compte }, () => client().messages.create({
      model: MODELE,
      max_tokens: maxTokens(MODELE, 1024),
      ...effortBas(MODELE),
      system: systemPrompt,
      messages: messages
    }))

    return res.json({
      reply: texteDe(response)
    })

  } catch (err) {
    // Une panne de FACTURATION est deja signalee par l'enveloppe du client
    // partage (signalerSiPanneFacturation) : la signaler ici la doublerait.
    console.error('[Claude]', err)
    return res.status(500).json({ error: 'Erreur Claude API' })
  }
}