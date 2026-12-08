// ═══════════════════════════════════════════════════════════════════════════
// /api/ecran/connexions — L'ÉCRAN « RÉGLAGES › CONNEXIONS » (Réglages V5, 2a)
// Spec : docs/specs/spec-reglages-v5.md §11.
//
// ⚠ UN ÉCRAN = UN ENDPOINT (règle de performance de CLAUDE.md). Les pages
// remplacées coûtaient 14 appels (`/connexions`) et 12 (`/apps/reservation-
// directe/paiements`), en série. Ici, quatre lectures EN PARALLÈLE :
//   · la ligne `api_keys` du compte — UNE lecture porte Beds24, Brevo et Seam ;
//   · `stripe_accounts` — le compte Stripe des réservations directes ;
//   · les 50 derniers `sms_logs` — « Derniers SMS envoyés » (Q2 bis) ;
//   · les logements du compte — pour NOMMER le logement d'un SMS (l'ancienne
//     page codait deux noms en dur) et proposer le filtre.
// Deux appels restent hors de cet écran, et c'est voulu (spec §11.2) : la
// liste des expéditeurs Brevo (un appel à Brevo lui-même, lent — elle arrive
// après le premier affichage) et `/api/channel-property` (seulement quand
// l'adresse porte `?bien=`).
//
// ⚠ RÉSERVÉ AU TITULAIRE DU COMPTE : les cinq pages d'origine étaient non
// délégables (tests/pages-non-delegables.test.js), et `facturation` (Stripe)
// ne se délègue jamais.
//
// ⚠ AUCUNE VALEUR SECRÈTE N'EN SORT : les états passent par
// lib/connexions/etat.js, qui ne rend que des booléens, l'adresse de
// l'expéditeur et le rendu public de Stripe. Les écritures restent sur leurs
// endpoints, avec leurs gardes.
//
// ⚠ UNE LECTURE EN PANNE SE DIT, ELLE NE DEVIENT PAS « NON CONFIGURÉ » : un
// hôte à qui l'on annonce « Non connecté » pendant une panne recolle sa clé.
// Chaque bloc porte `null` quand sa lecture a échoué, et l'écran l'affiche
// « indisponible ».
// ═══════════════════════════════════════════════════════════════════════════

const { createClient } = require('@supabase/supabase-js')
const { contexteDEcran, posterEnTetesPrives } = require('../../lib/require-permission')
const { estTitulaireDuCompte } = require('../../lib/permissions')
const { compterRequetes, requetesJusquIci } = require('../../lib/compte-requetes')
const etat = require('../../lib/connexions/etat')

let client = null
const db = () => client || (client = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_KEY))

// Le même plafond que l'ancien historique (`api/sms.js`, `limit = 50`).
const SMS_MAX = 50
const COLONNES_SMS = 'id, to_number, message, status, context, property_id, error, created_at'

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

  const [cles, stripe, sms, biens] = await Promise.all([
    etat.lireCles(base, compte),
    base.from('stripe_accounts').select(etat.COLONNES_STRIPE).eq('user_id', compte).maybeSingle(),
    base.from('sms_logs').select(COLONNES_SMS).eq('user_id', compte)
      .order('created_at', { ascending: false }).limit(SMS_MAX),
    base.from('properties').select('id, name, provider_property_id').eq('user_id', compte)
  ])

  const ligne = cles.ok ? cles.ligne : null
  res.setHeader('Server-Timing', `total;dur=${Date.now() - t0};desc="${requetesJusquIci()} requêtes"`)
  return res.status(200).json({
    beds24: cles.ok ? etat.etatBeds24(ligne) : null,
    brevo: cles.ok ? etat.etatBrevo(ligne) : null,
    seam: cles.ok ? etat.etatSeam(ligne) : null,
    stripe: stripe.error ? null : etat.etatStripe(stripe.data || null),
    sms: sms.error ? null : (sms.data || []),
    // Les logements : un nom pour chaque référence du fournisseur (c'est elle
    // que porte `sms_logs.property_id`), et rien d'autre.
    logements: biens.error ? null : (biens.data || []).map(b => ({
      ref: b.provider_property_id == null ? null : String(b.provider_property_id),
      nom: b.name || null
    })).filter(b => b.ref)
  })
}

async function handler (req, res, deps = {}) {
  const t0 = Date.now()
  try {
    await compterRequetes(() => traiter(req, res, t0, deps))
  } catch (e) {
    console.error('[ecran/connexions] lecture echec:', e && e.message)
    if (!res.headersSent) return res.status(500).json({ error: 'Lecture impossible' })
  }
}

module.exports = (req, res) => handler(req, res)
module.exports.handler = handler
