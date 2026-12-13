import { createClient } from 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.118.0/+esm'
import { ENV } from '/shared/config.js'

export const supabase = createClient(ENV.supabaseUrl, ENV.supabaseKey)

export async function getSession() {
  const { data: { session } } = await supabase.auth.getSession()
  return session
}

// ⚠ UNE PANNE DE RÉSEAU N'EST PAS UNE SESSION ABSENTE (spec-session-iphone.md).
// Après une pause de plus d'une heure, le jeton d'accès a expiré : la lecture
// de session le renouvelle, en réessayant d'elle-même une trentaine de
// secondes. Si le réseau manque tout ce temps (téléphone qui se réveille,
// couverture faible), le client rend `{ session: null, error }` avec une
// `AuthRetryableFetchError`, ET GARDE LA SESSION SUR LE DISQUE : elle est
// toujours bonne. La traiter comme une absence envoyait l'hôte au formulaire
// de connexion, et l'accueil allait jusqu'à l'EFFACER (`signOut`).
// Seule cette erreur-là est une panne : un refus définitif du serveur (jeton
// de rafraîchissement révoqué ou déjà utilisé) n'en est pas une, et le client
// efface alors la session lui-même.
export function estPanneReseau(erreur) {
  return !!erreur && erreur.name === 'AuthRetryableFetchError'
}

// La lecture de session AVEC sa raison : `{ session, panneReseau }`. Elle lève
// comme `supabase.auth.getSession()` lève (stockage inaccessible, verrou) ;
// `getSession()`, plus haut, garde son contrat pour ses autres appelants.
export async function lireSession() {
  const { data, error } = await supabase.auth.getSession()
  const session = (data && data.session) || null
  return { session, panneReseau: !session && estPanneReseau(error) }
}

export async function getUser() {
  const { data: { user } } = await supabase.auth.getUser()
  return user
}

// TOUT CE QUI SURVIT A L'ONGLET, EFFACE EN UN SEUL GESTE.
//
// ⚠ UN GESTE PARTAGE, PARCE QUE LE RECOPIER A DEJA RATE. Deux caches vivent en
// `localStorage` — le compte choisi (`hs_compte_courant`) et l'affichage
// instantane des ecrans (`hs.ecran.*`) —, et il existe CINQ endroits qui
// ferment une session : cette fonction, le changement d'utilisateur de
// `components/auth-guard.js`, la suppression de compte de `pages/compte.html`,
// et les DEUX boutons de `pages/invitation.html` (« rejoindre » et « ce n'est
// pas moi »). La review a compte : le cache d'ecran n'etait efface que par
// cette fonction, `compte.html` n'effacait que la moitie ecran, et
// « ce n'est pas moi » n'effacait rien du tout. Chaque recopie oubliait une
// moitie differente.
//
// Pourquoi ca compte : la personne suivante sur ce poste atterrirait sur un
// compte qu'elle n'a pas choisi, et les chiffres de la precedente resteraient
// sur le disque — jusqu'a 12 h, ou indefiniment, puisqu'une cle perimee est
// refusee a la lecture mais n'est pas effacee. Le garde-fou de changement
// d'utilisateur est en `sessionStorage`, donc muet sur une session neuve.
export async function purgerCachesLocaux({ appareil = true } = {}) {
  try {
    const m = await import('/shared/compte-courant.js')
    m.reinitialiser()
  } catch { /* module indisponible : la revalidation au chargement rattrapera */ }
  try {
    const c = await import('/shared/cache-ecran.js')
    c.oublierTout()
  } catch { /* module indisponible : la péremption de 12 h rattrapera */ }
  // ⚠ ET LES NOTIFICATIONS DE CET APPAREIL (PWA lot 2a). Sans ce geste, un
  // téléphone prêté ou partagé continuerait de recevoir les notifications de
  // la personne d'avant. Le serveur d'abord si la session vit encore (3 s au
  // plus), puis le navigateur, TOUJOURS (shared/push-appareil.js).
  // `appareil: false` : le changement d'utilisateur de components/auth-guard.js,
  // où `verifierAppareil` décide à partir du titulaire enregistré.
  if (appareil) try {
    const p = await import('/shared/push-appareil.js')
    let jeton = null
    try { jeton = (await supabase.auth.getSession()).data.session?.access_token || null } catch { jeton = null }
    await p.oublierAppareil(jeton)
  } catch { /* module indisponible : `verifierAppareil` rattrapera à la connexion suivante */ }
}

export async function signOut() {
  await purgerCachesLocaux()
  await supabase.auth.signOut()
  window.location.href = '/pages/login.html'
}