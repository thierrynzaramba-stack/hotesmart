// api/serrures.js — Module Seam centralisé HôteSmart
// Actions : config, saveConfig, toggleConfig (la clé Seam du compte, Réglages ›
// Connexions) ; logement, genererCode, supprimerCode (les codes d'accès d'UN
// logement, depuis sa fiche — Réglages V5, étape 3, spec-reglages-v5.md §15).

const { createClient } = require('@supabase/supabase-js')
const { requirePermission, verifierSession } = require('../lib/require-permission')
const { refsDuPerimetre } = require('../lib/permissions')
const { etatSeam } = require('../lib/connexions/etat')
const { getSeamKey } = require('../lib/providers/seam')
const { compterRequetes, requetesJusquIci } = require('../lib/compte-requetes')
const codesDuLogement = require('../lib/serrures/du-logement')

const supabase = createClient(
  process.env.SUPABASE_URL,
  process.env.SUPABASE_SERVICE_KEY
)

// ⚠ PLUS D'ACTION À `device_id` LIBRE (Réglages V5, étape 3). `locks`,
// `codes`, `generateCode` et `deleteCode` prenaient un identifiant d'appareil
// Seam venu du client, borné par la seule clé : un membre limité à un logement
// atteignait toutes les serrures du compte. Leur seul écran, `/apps/serrures`,
// est devenu un renvoi vers `/logements` ; les codes se gèrent sur la fiche du
// logement, par logement et par serrure du cœur (lib/serrures/du-logement.js).

// getSeamKey vit dans lib/providers/seam.js — il y en avait DEUX copies, avec le
// meme repli sur la cle plateforme (voir le commentaire la-bas). Une seule
// definition, sinon le correctif n'aurait ferme que la moitie du chemin.

// ─── Handler Vercel ───────────────────────────────────────────────────────────
// ⚠ LA REQUÊTE ENTIÈRE EST COMPTÉE ET CHRONOMÉTRÉE (constat 6 de la relecture 1
// de l'étape 3) : session, garde, clé Seam et lecture. Un `Server-Timing` qui
// ne compterait que la lecture annoncerait 2 requêtes là où il y en a 6.
module.exports = async (req, res) => {
  const t0 = Date.now()
  await compterRequetes(() => gerer(req, res, t0))
}

async function gerer (req, res, t0) {
  // Endpoint appele uniquement par les pages HoteSmart : pas de raison d'ouvrir
  // l'origine a tout le web.
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS')
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization')
  if (req.method === 'OPTIONS') return res.status(200).end()

  // ── Droits ──
  //   config / saveConfig / toggleConfig -> `reglages`, sans bien : la clé du
  //     compte de l'appelant (Réglages › Connexions, titulaire seul).
  //   logement / genererCode / supprimerCode -> `reservations` EN ÉCRITURE, sur
  //     le LOGEMENT désigné (décision de Thierry, 9 décembre 2026 : « un membre
  //     qui peut modifier les réservations de ce logement peut aussi voir et
  //     générer ses codes »). La lecture aussi exige l'écriture : un code
  //     ouvre la porte, le voir c'est pouvoir s'en servir.
  //
  // ⚠ LE COMPTE CIBLE EST CELUI DU LOGEMENT (la garde le résout), donc la clé
  // Seam est celle du titulaire — c'est la délégation voulue. Un membre sans
  // droit sur CE logement est refusé avant toute lecture.
  const actionDemandee = (req.method === 'GET' ? req.query?.action : (req.body || {}).action) || ''
  const DOMAINE_PAR_ACTION = {
    config: ['reglages', 'read'],
    saveConfig: ['reglages', 'write'], toggleConfig: ['reglages', 'write'],
    logement: ['reservations', 'write'],
    genererCode: ['reservations', 'write'], supprimerCode: ['reservations', 'write']
  }
  const DU_LOGEMENT = new Set(['logement', 'genererCode', 'supprimerCode'])

  const appelant = await verifierSession(req, res)
  if (!appelant) return

  const regle = Object.prototype.hasOwnProperty.call(DOMAINE_PAR_ACTION, actionDemandee)
    ? DOMAINE_PAR_ACTION[actionDemandee] : null
  if (!regle) return res.status(400).json({ error: 'Action non reconnue' })

  const duLogement = DU_LOGEMENT.has(actionDemandee)
  const bienDemande = duLogement ? ((req.method === 'GET' ? req.query?.bien : (req.body || {}).bien) || '') : null
  if (duLogement && !bienDemande) return res.status(400).json({ error: 'bien requis' })

  const garde = await requirePermission(req, res, duLogement
    ? { domaine: regle[0], niveau: regle[1], userId: appelant, bien: String(bienDemande), bienRequis: true }
    : { domaine: regle[0], niveau: regle[1], userId: appelant })
  if (!garde.ok) return
  const user = { id: garde.accountUserId }

  try {
    // Le périmètre du membre (Q12) : `null` pour le titulaire et un membre
    // « tous les logements ».
    if (duLogement) return await traiterLeLogement(req, res, user, garde.bien, actionDemandee, t0, refsDuPerimetre(garde.contexte))
    return await traiter(req, res, user)
  } catch (e) {
    console.error('[serrures]', e.message)
    return res.status(500).json({ error: 'Erreur serveur' })
  }
}

// Les codes d'accès d'UN logement (fiche du logement). Chaque appel relit Seam :
// rien n'est mis en cache (la garde a posé `private, no-store`).
async function traiterLeLogement (req, res, user, bien, action, t0, perimetre) {
  // La méthode AVANT la clé (constat 7) : un appel à contre-sens ne coûte
  // aucune lecture, et rend 405 même sur un compte sans clé.
  const methode = action === 'logement' ? 'GET' : 'POST'
  if (req.method !== methode) return res.status(405).json({ error: 'Méthode non autorisée' })

  const apiKey = await getSeamKey(user.id)
  if (!apiKey) return res.status(400).json({ error: 'Clé Seam non configurée' })

  if (action === 'logement') {
    const resultat = await codesDuLogement.lireLeLogement({ sb: supabase, compte: user.id, bien, apiKey, perimetre })
    res.setHeader('Server-Timing',
      `total;dur=${Date.now() - t0};desc="${requetesJusquIci()} requêtes, ${resultat.appelsSeam} appels Seam"`)
    return res.status(200).json({ serrures: resultat.serrures })
  }

  const corps = req.body || {}

  if (action === 'genererCode') {
    const r = await codesDuLogement.genererCode({
      sb: supabase, compte: user.id, bien, apiKey, perimetre,
      serrure: corps.serrure, voyageur: corps.voyageur, debut: corps.debut, fin: corps.fin
    })
    if (r.refus) return res.status(r.refus).json({ error: r.error })
    return res.status(200).json({ success: true, code: r.code })
  }

  // supprimerCode
  const r = await codesDuLogement.supprimerCode({
    sb: supabase, compte: user.id, bien, apiKey, perimetre, serrure: corps.serrure, code: corps.code
  })
  if (r.refus) return res.status(r.refus).json({ error: r.error })
  return res.status(200).json({ success: true })
}

// Corps du handler, isole pour que getSeamKey (qui leve desormais sur panne de
// lecture) ne remonte pas en 500 brut de la plateforme.
async function traiter (req, res, user) {

  // ── GET ────────────────────────────────────────────────────────────────────
  if (req.method === 'GET') {
    const { action } = req.query

    // GET config
    if (action === 'config') {
      const { data } = await supabase
        .from('api_keys')
        .select('seam_api_key, seam_enabled')
        .eq('user_id', user.id)
        .maybeSingle()
      // Règle de l'état : lib/connexions/etat.js (lue aussi par Réglages ›
      // Connexions).
      return res.status(200).json(etatSeam(data))
    }

    return res.status(400).json({ error: 'Action non reconnue' })
  }

  // ── POST ───────────────────────────────────────────────────────────────────
  if (req.method === 'POST') {
    const body = req.body || {}
    const { action } = body

    // Sauvegarder clé API
    if (action === 'saveConfig') {
      const { apiKey } = body
      if (!apiKey) return res.status(400).json({ error: 'Clé API requise' })

      // ⚠ UPSERT, pas UPDATE. La ligne api_keys n'est creee que par beds24-setup
      // et par sms : un hote Channex qui n'a jamais configure le SMS n'en a pas,
      // et un `update` n'y touchait rien — sans erreur, donc « enregistre » alors
      // que rien n'etait stocke, puis « cle non configuree » a chaque action.
      // La serrure ne depend d'aucun PMS : rien ne justifie d'exiger l'un pour
      // l'autre.
      const { error } = await supabase.from('api_keys')
        .upsert({ user_id: user.id, seam_api_key: apiKey, seam_enabled: true }, { onConflict: 'user_id' })

      if (error) { console.error('[serrures] saveConfig', error.message); return res.status(500).json({ error: 'Enregistrement echoue' }) }
      return res.status(200).json({ success: true })
    }

    // Activer / désactiver
    if (action === 'toggleConfig') {
      const { enabled } = body
      if (typeof enabled !== 'boolean') return res.status(400).json({ error: 'enabled (boolean) requis' })
      const { data, error } = await supabase.from('api_keys')
        .update({ seam_enabled: enabled })
        .eq('user_id', user.id)
        .select('user_id')
      if (error) { console.error('[serrures] toggleConfig', error.message); return res.status(500).json({ error: 'Mise a jour echouee' }) }
      // Rien a basculer = aucune cle enregistree. Le front doit le voir : il
      // affichait « Serrures activees » sans regarder la reponse.
      if (!data || !data.length) return res.status(409).json({ error: 'Aucune clé Seam enregistrée : enregistrez-la d\'abord.' })
      return res.status(200).json({ success: true })
    }

    return res.status(400).json({ error: 'Action non reconnue' })
  }

  return res.status(405).json({ error: 'Méthode non autorisée' })
}

module.exports.getSeamKey = getSeamKey
