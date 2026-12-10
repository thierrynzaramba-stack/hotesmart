// lib/connexions/etat.js — L'ÉTAT DES CONNEXIONS D'UN HÔTE, écrit une fois.
// Spec : docs/specs/spec-reglages-v5.md §11 (Réglages V5, étape 2a).
//
// Quatre endpoints rendaient chacun l'état d'un service, chacun avec sa copie
// de la règle : Beds24 (`api/beds24-setup.js`, action `status`), Brevo
// (`api/sms.js`, action `config`), Seam (`api/serrures.js`, action `config`) et
// Stripe des réservations directes (`api/stripe-hote.js`, GET). L'écran
// Réglages › Connexions les montre ensemble par UN endpoint
// (`api/ecran/connexions.js`). ⚠ POUR QU'ILS NE DIVERGENT JAMAIS, les cinq
// passent par les fonctions de ce fichier (CLAUDE.md : « deux copies
// divergent »).
//
// ⚠ AUCUNE VALEUR SECRÈTE N'EN SORT. Les lignes lues portent des clés en clair
// (`api_keys`) ou chiffrées (`stripe_accounts`) ; ces fonctions n'en rendent que
// des booléens, l'adresse de l'expéditeur, et pour Stripe le rendu public
// existant (`etatPublic` : mode, 4 derniers caractères, état du webhook).
// tests/connexions-ecran.test.js passe chaque fonction au crible d'une ligne
// dont toutes les valeurs secrètes sont marquées.
//
// ⚠ LA BIBLIOTHÈQUE STRIPE N'EST CHARGÉE QU'À LA DEMANDE (relecture 1 de
// l'étape 2a, constat 6) : `lib/stripe-hote.js` la charge (19 Mo, ~50 ms à
// froid), et `api/sms.js`, `api/serrures.js`, `api/beds24-setup.js` n'ont
// besoin ici que de trois booléens. Seul `etatStripe` la tire.

// La ligne `api_keys` du compte porte les trois services. Les colonnes de
// l'expéditeur Brevo viennent de la migration du 17 septembre 2026 : sans
// elles, le SELECT entier échoue — d'où la liste de repli.
const COLONNES_CLES = 'api_key, refresh_token, brevo_api_key, brevo_enabled, brevo_sender_email, brevo_sender_name, seam_api_key, seam_enabled'
const COLONNES_CLES_REPLI = 'api_key, refresh_token, brevo_api_key, brevo_enabled, seam_api_key, seam_enabled'

const COLONNES_STRIPE = 'mode, key_last4, key_restricted, webhook_endpoint_id, webhook_secret_cipher, webhook_url_token, verified_at, last_error'

// Beds24 : un jeton, et de quoi le renouveler.
function etatBeds24 (ligne) {
  return {
    connected: !!(ligne && ligne.api_key),
    hasRefresh: !!(ligne && ligne.refresh_token)
  }
}

// Brevo : la clé, la bascule des SMS, et l'expéditeur des e-mails voyageur.
// ⚠ `enabled` n'est vrai QUE si la colonne vaut `true` (un `null` n'active
// rien). Expéditeur vide = premier expéditeur actif du compte Brevo.
function etatBrevo (ligne) {
  return {
    configured: !!(ligne && ligne.brevo_api_key),
    enabled: !!ligne && ligne.brevo_enabled === true,
    senderEmail: (ligne && ligne.brevo_sender_email) || null,
    senderName: (ligne && ligne.brevo_sender_name) || null
  }
}

// Seam : la clé, et la bascule des serrures. ⚠ `enabled` est vrai SAUF si la
// colonne vaut `false` (une ligne sans réglage est active) — l'inverse de
// Brevo, et c'est la règle d'origine d'`api/serrures.js`.
function etatSeam (ligne) {
  return {
    configured: !!(ligne && ligne.seam_api_key),
    enabled: !(ligne && ligne.seam_enabled === false)
  }
}

// Stripe des réservations directes : le rendu public, plus l'adresse du
// webhook à recopier — SEULEMENT s'il n'existe aucun moyen de recevoir les
// événements (ni endpoint automatique, ni secret collé à la main). L'adresse
// n'est pas un secret : son jeton ne sert qu'à router.
function etatStripe (ligne) {
  const { etatPublic, urlWebhook, EVENEMENTS } = require('../stripe-hote')
  const etat = etatPublic(ligne)
  if (ligne && !ligne.webhook_endpoint_id && !ligne.webhook_secret_cipher && ligne.webhook_url_token) {
    etat.webhook_manuel = { url: urlWebhook(ligne.webhook_url_token), evenements: EVENEMENTS }
  }
  return etat
}

// La ligne `api_keys` d'un compte, avec le repli d'avant la migration de
// l'expéditeur. Rend `{ ok, ligne }` ; `ok: false` = lecture impossible (et
// jamais « non configuré », qui serait un fait faux).
async function lireCles (db, userId) {
  let { data, error } = await db.from('api_keys').select(COLONNES_CLES).eq('user_id', userId).maybeSingle()
  if (error) {
    ({ data, error } = await db.from('api_keys').select(COLONNES_CLES_REPLI).eq('user_id', userId).maybeSingle())
  }
  if (error) return { ok: false }
  return { ok: true, ligne: data || null }
}

// La ligne `stripe_accounts` d'un compte, telle que la rend Supabase
// (`{ data, error }`). ⚠ LA LECTURE VIT ICI, À CÔTÉ DE SA LISTE DE COLONNES :
// la garde des colonnes sélectionnées (tests/garde-colonne-selectionnee.test.js)
// ne résout une liste que dans le fichier qui la déclare — passée par `require`,
// la lecture sortirait de son balayage.
function lireStripe (db, userId) {
  return db.from('stripe_accounts').select(COLONNES_STRIPE).eq('user_id', userId).maybeSingle()
}

module.exports = {
  etatBeds24, etatBrevo, etatSeam, etatStripe, lireCles, lireStripe
}
