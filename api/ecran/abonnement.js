// ═══════════════════════════════════════════════════════════════════════════
// /api/ecran/abonnement — L'ÉCRAN « RÉGLAGES › ABONNEMENT » (Réglages V5, 2b)
// Spec : docs/specs/spec-reglages-v5.md §13.
//
// ⚠ UN ÉCRAN = UN ENDPOINT (règle de performance de CLAUDE.md). L'ancienne page
// `/abonnement` lisait elle-même, depuis le navigateur, `accounts` puis
// `subscriptions`. Ici, les deux lectures partent EN PARALLÈLE :
//   · `accounts.is_beta` — un compte en beta ne voit aucune offre ;
//   · les lignes `subscriptions` du compte — une par module au plus.
//
// ⚠ RÉSERVÉ AU TITULAIRE DU COMPTE : `facturation` ne se délègue jamais, et
// l'ancienne page était non délégable (tests/pages-non-delegables.test.js).
//
// ⚠ LES GESTES NE PASSENT PAS ICI : démarrer un essai, annuler, ouvrir le
// portail restent sur `/api/stripe`, avec sa garde `facturation: write` et son
// refus des comptes en beta. Cet écran ne fait que LIRE.
//
// ⚠ LA BETA : SEUL `is_beta === true` LA DONNE, comme dans l'ancienne page et
// dans `/api/stripe`. Un compte SANS ligne `accounts` n'est pas en beta.
// ⚠ MAIS UNE LECTURE EN PANNE N'EST PAS « PAS EN BETA » (relecture 1 de
// l'étape 2b, constat 2) : `beta: null`, et l'écran dit « Erreur de
// chargement » au lieu de proposer un essai. L'ancienne page faisait
// l'inverse, au motif que la table pouvait manquer ; elle est dans le schéma
// versionné depuis (`migrations/0000-schema-initial.sql`), donc une erreur
// est une vraie panne.
//
// ⚠ UNE LECTURE DES ABONNEMENTS EN PANNE SE DIT AUSSI : `abonnements: null`.
// Jamais une liste vide, qui ferait proposer « Démarrer mon essai » à un hôte
// déjà abonné.
// ═══════════════════════════════════════════════════════════════════════════

const { createClient } = require('@supabase/supabase-js')
const { contexteDEcran, posterEnTetesPrives } = require('../../lib/require-permission')
const { estTitulaireDuCompte } = require('../../lib/permissions')
const { compterRequetes, requetesJusquIci } = require('../../lib/compte-requetes')

let client = null
const db = () => client || (client = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_KEY))

// Les colonnes que l'ancienne page lisait, ni plus ni moins : ni identifiant
// Stripe, ni client Stripe ne sortent vers le navigateur.
const COLONNES_ABONNEMENTS = 'module, status, trial_ends_at, current_period_end, cancel_at_period_end, quantity'

async function traiter (req, res, t0, deps) {
  // ⚠ L'EN-TÊTE PRIVÉ AVANT LE PREMIER REFUS, le 405 compris (dette 90).
  posterEnTetesPrives(res)
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET')
    return res.status(405).json({ error: 'Méthode non autorisée' })
  }
  const garde = await contexteDEcran(req, res)
  if (!garde.ok) return
  if (!estTitulaireDuCompte(garde.contexte)) {
    return res.status(403).json({ error: 'Réservé au titulaire du compte' })
  }
  const compte = garde.accountUserId
  const base = deps.db || db()

  const [compteLu, abonnements] = await Promise.all([
    base.from('accounts').select('is_beta').eq('user_id', compte).maybeSingle(),
    base.from('subscriptions').select(COLONNES_ABONNEMENTS).eq('user_id', compte)
  ])

  res.setHeader('Server-Timing', `total;dur=${Date.now() - t0};desc="${requetesJusquIci()} requêtes"`)
  return res.status(200).json({
    beta: compteLu.error ? null : !!compteLu.data && compteLu.data.is_beta === true,
    abonnements: abonnements.error ? null : (abonnements.data || [])
  })
}

async function handler (req, res, deps = {}) {
  const t0 = Date.now()
  try {
    await compterRequetes(() => traiter(req, res, t0, deps))
  } catch (e) {
    console.error('[ecran/abonnement] lecture echec:', e && e.message)
    if (!res.headersSent) return res.status(500).json({ error: 'Lecture impossible' })
  }
}

module.exports = (req, res) => handler(req, res)
module.exports.handler = handler
