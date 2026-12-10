// shared/app-android.js — reconnaître l'application Android d'HôteSmart
// (PWA lot 5, « consultation seule » : docs/specs/spec-pwa-lot5-play-store.md
// §2 Q3 et §4 point 2).
//
// L'application du Play Store ouvre le site dans Chrome (Trusted Web Activity).
// Chrome donne alors au PREMIER document chargé le référent
// `android-app://com.hotesmart.app/`. Les documents suivants ont pour référent
// la page d'avant, donc le fait se MÉMORISE pour la session de l'application
// (`sessionStorage` : il disparaît quand on ferme l'application, et un onglet
// du navigateur n'en hérite jamais).
//
// ⚠ LE PREMIER DOCUMENT EST SOUVENT QUITTÉ AVANT QU'UN MODULE N'AIT TOURNÉ :
// sans session, l'accueil renvoie vers la connexion, et le référent de la page
// de connexion est l'accueil. La mémorisation au démarrage est donc faite AUSSI
// par `shared/nav.js`, script classique exécuté avant les modules de la page —
// avec la même règle que `vientDeLApplication`, et `tests/app-android.test.js`
// vérifie que les deux disent la même chose.
//
// Ce masquage répond à une règle du Play Store (une application qui ne vend
// rien n'affiche ni offre ni paiement), pas à un droit : il n'appelle pas de
// garde serveur, et le site continue de vendre normalement.

export const PAQUET = 'com.hotesmart.app'
export const CLE = 'hs_app_android'
const REFERENT = 'android-app://' + PAQUET

// ⚠ L'ÉGALITÉ EXACTE, PUIS LE « / » : un simple `startsWith(REFERENT)`
// reconnaîtrait aussi `com.hotesmart.apple`, le paquet d'un autre.
export function vientDeLApplication (referent) {
  const r = String(referent || '')
  return r === REFERENT || r.startsWith(REFERENT + '/')
}

function stockageDeLaPage () {
  try { return globalThis.sessionStorage || null } catch { return null }
}

export function estAppAndroid ({ referent, stockage } = {}) {
  const r = referent !== undefined ? referent : (globalThis.document ? globalThis.document.referrer : '')
  const s = stockage !== undefined ? stockage : stockageDeLaPage()
  try { if (s && s.getItem(CLE) === '1') return true } catch { /* stockage refusé */ }
  if (!vientDeLApplication(r)) return false
  try { if (s) s.setItem(CLE, '1') } catch { /* stockage refusé : vrai pour ce document seulement */ }
  return true
}

// ⚠ VIDER LA SESSION SANS OUBLIER L'APPLICATION (constat 1 de la review 1).
// Une déconnexion qui fait `sessionStorage.clear()` effaçait aussi la note : à
// la reconnexion, l'accueil a pour référent la page de connexion, et
// l'application était traitée comme le navigateur jusqu'à sa fermeture —
// offres, prix et paiement compris.
export function viderLaSession ({ referent, stockage } = {}) {
  const s = stockage !== undefined ? stockage : stockageDeLaPage()
  const app = estAppAndroid({ referent, stockage: s })
  try { if (s) s.clear() } catch { /* stockage refusé : rien à vider */ }
  if (app) try { if (s) s.setItem(CLE, '1') } catch { /* idem */ }
}
