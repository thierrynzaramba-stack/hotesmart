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
// ⚠ LA BETA SE LIT COMME AVANT, ET L'ÉCART EST VOULU. L'ancienne page et
// `/api/stripe` traitent une lecture de `accounts` en échec comme « pas en
// beta » (la table a longtemps pu manquer) : la même règle ici, pour que
// l'écran ne dise pas autre chose que le serveur qui encaisse. Un compte en beta
// qui verrait quand même les offres serait refusé par `/api/stripe` au clic.
//
// ⚠ UNE LECTURE DES ABONNEMENTS EN PANNE SE DIT : `abonnements: null`, et
// l'écran affiche « Erreur de chargement ». Jamais une liste vide, qui ferait
// proposer « Démarrer mon essai » à un hôte déjà abonné.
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
    beta: !compteLu.error && !!compteLu.data && compteLu.data.is_beta === true,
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
