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
// Channex et Brevo.

const ADRESSE_PUBLIQUE_PAR_DEFAUT = 'https://www.hotesmart.com'

// ⚠ `hotesmart.com` SANS www EST RAMENÉ À www. Vercel renvoie l'adresse nue
// vers www en 308, y compris pour /api (réglage du domaine, D0 bis) — et un
// webhook ne suit pas une redirection. Une variable posée sans www ferait donc
// enregistrer chez Stripe des webhooks qui n'aboutissent jamais (review 1,
// constat 2) : aucune confirmation de paiement, des tentatives `pending`.
const HOTES_RAMENES_A_WWW = new Set(['hotesmart.com'])

function adressePublique (env = process.env) {
  for (const nom of ['APP_URL', 'PUBLIC_BASE_URL']) {
    const brut = String(env[nom] || '').trim()
    if (!/^https?:\/\/[^\s/]+/.test(brut)) continue
    const adresse = brut.replace(/\/+$/, '')
    try {
      const u = new URL(adresse)
      if (HOTES_RAMENES_A_WWW.has(u.hostname.toLowerCase())) return ADRESSE_PUBLIQUE_PAR_DEFAUT
    } catch { continue }
    return adresse
  }
  return ADRESSE_PUBLIQUE_PAR_DEFAUT
}

module.exports = { adressePublique, ADRESSE_PUBLIQUE_PAR_DEFAUT }
