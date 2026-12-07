// lib/adresse-publique.js — L'ADRESSE PUBLIQUE D'HÔTESMART, en un seul endroit.
//
// Spec : docs/specs/spec-domaines-hotesmart-com.md (décisions D0 à D3 de
// Thierry, 7 décembre 2026). Tout lien fabriqué par le serveur — retour de
// paiement, lien d'e-mail ou de SMS, lien de prestataire, invitation, retour de
// la connexion Airbnb — part de cette adresse.
//
// Ordre de lecture, inchangé par rapport aux vingt copies qu'il remplace :
//   1. `APP_URL` — staging y porte la sienne (docs/STAGING.md) ;
//   2. `PUBLIC_BASE_URL` — ancien nom, lu seul par certains fichiers jusqu'ici ;
//   3. le domaine de production, `https://www.hotesmart.com`.
// Une valeur qui n'est pas une adresse http(s) est ignorée : une faute de
// frappe dans une variable ne doit pas fabriquer des liens cassés (le http
// reste accepté pour un banc local).
//
// ⚠ POURQUOI UNE SEULE ADRESSE. Une session (Supabase), un cache d'écran, un
// service worker et un abonnement aux notifications sont liés à l'ORIGINE. Un
// lien qui ramène l'hôte sur une autre adresse que celle où il est connecté le
// déconnecte (retour de paiement), ou perd le message de la fenêtre de
// connexion Airbnb (postMessage limité à sa propre origine). Les pages de
// `hotesmart.vercel.app` renvoient vers cette adresse (vercel.json) ; ses
// `/api` restent servies, pour les webhooks déjà enregistrés chez Stripe,
// Channex et Brevo — et les nouveaux webhooks des hôtes y vont aussi
// (`adresseDesWebhooks`, plus bas).

const ADRESSE_PUBLIQUE_PAR_DEFAUT = 'https://www.hotesmart.com'

// ⚠ TOUTE LA FAMILLE hotesmart.com / hotesmart.fr EST RAMENÉE À L'ADRESSE
// CANONIQUE, et https est forcé hors du banc local. Vercel renvoie en 308 —
// `/api` compris — l'adresse nue vers www (D0 bis), le .fr vers le .com (D2) et
// http vers https ; et un webhook ne suit pas une redirection. Une variable
// posée sous une de ces formes ferait donc enregistrer chez Stripe des webhooks
// d'hôte qui n'aboutissent jamais : aucune confirmation de paiement, des
// tentatives `pending` (review 1 constat 2, review 2 constat 3).
const FAMILLE_HOTESMART = /^(www\.)?hotesmart\.(com|fr)$/
const HOTE_LOCAL = /^(localhost|127\.0\.0\.1|\[::1\])$/

function adressePublique (env = process.env) {
  for (const nom of ['APP_URL', 'PUBLIC_BASE_URL']) {
    const brut = String(env[nom] || '').trim()
    if (!/^https?:\/\/[^\s/]+/.test(brut)) continue
    let u
    try { u = new URL(brut) } catch { continue }
    const hote = u.hostname.toLowerCase().replace(/\.$/, '')
    if (FAMILLE_HOTESMART.test(hote)) return ADRESSE_PUBLIQUE_PAR_DEFAUT
    const adresse = brut.replace(/\/+$/, '')
    if (u.protocol === 'http:' && !HOTE_LOCAL.test(hote)) return adresse.replace(/^http:/i, 'https:')
    return adresse
  }
  return ADRESSE_PUBLIQUE_PAR_DEFAUT
}

// ⚠ L'ADRESSE DES WEBHOOKS N'EST PAS L'ADRESSE PUBLIQUE (D1, et le constat 2
// de la review 1, relancé par le chef de file avant la prod). Les pages vivent
// sur www.hotesmart.com ; les webhooks — ceux que Stripe enregistre pour chaque
// hôte (lib/stripe-hote.js) — restent sur l'adresse du déploiement de
// production, qui ne dépend d'aucun DNS extérieur (IONOS) et sur laquelle tous
// les webhooks déjà enregistrés pointent. Même déploiement, mêmes fonctions.
// Ailleurs (staging, banc local avec son APP_URL), l'adresse publique sert
// aussi aux webhooks, comme avant.
const ADRESSE_WEBHOOKS_PRODUCTION = 'https://hotesmart.vercel.app'

function adresseDesWebhooks (env = process.env) {
  const publique = adressePublique(env)
  return publique === ADRESSE_PUBLIQUE_PAR_DEFAUT ? ADRESSE_WEBHOOKS_PRODUCTION : publique
}

module.exports = { adressePublique, adresseDesWebhooks, ADRESSE_PUBLIQUE_PAR_DEFAUT, ADRESSE_WEBHOOKS_PRODUCTION }
