import { supabase, lireSession, purgerCachesLocaux } from '/shared/supabase.js'
import { chargerContexte, reinitialiser } from '/shared/compte-courant.js'

const CACHE_KEY = 'hs_onboarding_completed'
const GF_CACHE_KEY = 'hs_guestflow_active'
const SESSION_USER_KEY = 'hs_auth_user_id'
// ⚠ L'ACCUEIL D'UN NOUVEL HÔTE (décisions de Thierry du 21 décembre 2026, spec
// `docs/specs/spec-accueil-nouvel-hote.md`) : la création de son premier
// logement, avec une ligne de bienvenue. Il remplace l'ancien assistant
// `pages/onboarding.html`, supprimé (huit étapes d'avant la V5, dont plusieurs
// vides). La page note elle-même que l'accueil a été montré.
export const ACCUEIL_NOUVEL_HOTE = '/logements/nouveau?bienvenue=1'

/**
 * BETA : verifie uniquement l'AUTHENTIFICATION. Ni l'onboarding ni l'abonnement ne
 * bloquent l'acces a l'app. Retourne la session, ou redirige vers login si absente.
 */
// LA PAGE DE CONNEXION, AVEC L'ÉCRAN À RETROUVER (PWA lot 2c-1, spec §9.7).
// Une notification touchée avec une session expirée ouvre son écran
// (`/messages?…`) : après la connexion, on y revient au lieu de l'accueil.
// pages/login.html FILTRE `next` (chemin du même site seulement) : ce n'est pas
// ici que se tient la garde contre la redirection ouverte, c'est là-bas.
// ⚠ JAMAIS EN BOUCLE : la page de connexion elle-même n'est pas un « next ».
function adresseDeConnexion () {
  const LOGIN = '/pages/login.html'
  try {
    const chemin = window.location && window.location.pathname
    if (typeof chemin !== 'string' || !chemin.startsWith('/') || chemin.startsWith('/pages/login')) return LOGIN
    return LOGIN + '?next=' + encodeURIComponent(chemin + (window.location.search || ''))
  } catch { return LOGIN }
}

// ⚠ HORS CONNEXION N'EST PAS DÉCONNECTÉ (spec-session-iphone.md, défaut 1).
// Après une pause de plus d'une heure, la session doit renouveler son jeton.
// Si le réseau manque, le client garde la session sur le disque — elle est
// toujours bonne — mais rend `null`. Cette garde envoyait alors l'hôte au
// formulaire de connexion, et sur iPhone, où l'appli gelée en arrière-plan se
// réveille avant son réseau, c'était le symptôme vu par Thierry : « après une
// pause, le compte se déconnecte ».
// On reste donc sur la page, sous un écran « Vous êtes hors connexion » (les
// clés de la page hors-ligne du service worker), et on relit la session au
// retour du réseau, au retour de l'appli, ou sur « Réessayer ». Relue : la page
// repart. Absente pour de bon : la connexion, comme avant.
// ⚠ Les textes de repli sont ceux de shared/i18n/fr.json, au caractère
// (un test les compare) : ils ne servent que si le moteur i18n est absent.
const HORS_CONNEXION_REPLI = { titre: 'Vous êtes hors connexion', bouton: 'Réessayer' }
let attenteDuReseau = false

function afficherHorsConnexion () {
  const existant = document.querySelector('[data-hors-connexion]')
  if (existant) return existant
  const boite = document.createElement('div')
  boite.setAttribute('data-hors-connexion', '')
  boite.setAttribute('role', 'alert')
  // Plein écran, sans feuille : la garde sert aussi des pages qui ne chargent
  // pas la charte. Les jetons de la charte quand elle est là, sinon les
  // couleurs système (`Canvas`, `CanvasText`) — aucun hexa.
  boite.style.cssText = 'position:fixed;inset:0;z-index:2147483000;display:flex;flex-direction:column;' +
    'align-items:center;justify-content:center;gap:24px;padding:24px;text-align:center;' +
    'background:var(--surface,Canvas);color:var(--ink,CanvasText)'
  const titre = document.createElement('h1')
  titre.setAttribute('data-i18n', 'offline.title')
  titre.textContent = HORS_CONNEXION_REPLI.titre
  const bouton = document.createElement('button')
  bouton.type = 'button'
  bouton.className = 'btn btn--primary btn--lg'
  bouton.setAttribute('data-reessayer', '')
  bouton.setAttribute('data-i18n', 'offline.retry')
  bouton.textContent = HORS_CONNEXION_REPLI.bouton
  boite.append(titre, bouton)
  ;(document.body || document.documentElement).append(boite)
  // La langue de l'hôte si la page charge le moteur (ses dictionnaires sont
  // dans la liste du service worker, donc lisibles hors ligne).
  try {
    const I18n = window.I18n
    if (I18n && typeof I18n.init === 'function') {
      Promise.resolve(I18n.init()).then(() => { if (typeof I18n.apply === 'function') I18n.apply(boite) }).catch(() => {})
    }
  } catch { /* le repli français reste affiché */ }
  return boite
}

function attendreLeReseau () {
  if (attenteDuReseau) return
  attenteDuReseau = true
  const boite = afficherHorsConnexion()
  const bouton = boite.querySelector('[data-reessayer]')
  // Une seule navigation, quel que soit le signal qui l'emporte.
  let parti = false
  const partir = (geste) => { if (!parti) { parti = true; geste() } }
  let enCours = null
  const relire = () => {
    if (enCours) return enCours
    if (bouton) { bouton.disabled = true; bouton.setAttribute('aria-busy', 'true') }
    enCours = (async () => {
      let lu = null
      try { lu = await lireSession() } catch (e) { console.error('[auth-guard] lecture de session impossible:', e) }
      // Toujours pas de réseau : on attend le prochain signal, sans boucle.
      if (lu && lu.panneReseau) return
      if (lu && lu.session) partir(() => window.location.reload())
      else partir(() => window.location.replace(adresseDeConnexion()))
    })().finally(() => {
      enCours = null
      if (bouton) { bouton.disabled = false; bouton.removeAttribute('aria-busy') }
    })
    return enCours
  }
  if (bouton) bouton.addEventListener('click', () => { relire() })
  window.addEventListener('online', () => { relire() })
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') relire()
  })
  // ⚠ ET LE CLIENT A SA PROPRE MÉMOIRE (review 1, constat 1). supabase-js
  // 2.118 — celui du CDN — garde un renouvellement échoué 60 s par jeton
  // (`REFRESH_FAILURE_COOLDOWN_MS`) : pendant ce délai, toute relecture rend la
  // même panne SANS requête. Le retour du réseau, que `online` ne signale
  // qu'une fois, serait donc consommé pour rien, et l'hôte resterait « hors
  // connexion » en ligne. Son minuteur de renouvellement, lui, réessaie seul
  // après le délai tant que l'appli est visible : on écoute son résultat.
  // `INITIAL_SESSION`, émis à l'abonnement, ne dit rien de neuf : ignoré.
  try {
    if (supabase && supabase.auth && typeof supabase.auth.onAuthStateChange === 'function') {
      supabase.auth.onAuthStateChange((evenement) => {
        if (evenement === 'TOKEN_REFRESHED' || evenement === 'SIGNED_IN') partir(() => window.location.reload())
        else if (evenement === 'SIGNED_OUT') partir(() => window.location.replace(adresseDeConnexion()))
      })
    }
  } catch (e) {
    console.error('[auth-guard] écoute de la session impossible:', e)
  }
}

export async function requireAuth() {
  // ⚠ REQUIREAUTH NE REJETTE JAMAIS. Les appelants font tous
  // `const session = await requireAuth()` sans `catch` : un rejet les laisse
  // sur leur ecran de chargement, sans message et sans renvoi vers /login.
  // Chaque chose qui peut lever est donc gardee, ici comme plus bas.
  let lu = null
  try {
    lu = await lireSession()
  } catch (e) {
    // Pas de session PROUVABLE : on traite comme une absence. /login affiche
    // son formulaire sans dependre du stockage, donc sans boucler.
    console.error('[auth-guard] lecture de session impossible:', e)
  }
  // ⚠ Le réseau manque, la session n'est pas perdue : on ne quitte pas la page.
  // `null`, comme pour une redirection — les appelants s'arrêtent déjà dessus.
  if (lu && lu.panneReseau) {
    attendreLeReseau()
    return null
  }
  const session = lu && lu.session
  if (!session) {
    window.location.replace(adresseDeConnexion())
    return null
  }

  const userId = session.user.id

  // NOTIFICATIONS DE CET APPAREIL (PWA lot 2a, shared/push-appareil.js) : un
  // appareil abonné pour une AUTRE personne est désabonné, et un abonnement
  // renouvelé par le navigateur est renvoyé au serveur. Sans attente ni appel
  // réseau dans le cas courant ; jamais bloquant, jamais une raison d'échouer.
  // ⚠ SEULEMENT SI LA PERMISSION EST ACCORDEE : sans elle, aucun appareil ne
  // peut etre abonne, et charger le module coûterait une requete par page pour
  // rien (constat de review).
  if (typeof navigator !== 'undefined' && navigator.serviceWorker &&
      typeof Notification !== 'undefined' && Notification.permission === 'granted') {
    import('/shared/push-appareil.js')
      .then(m => m.verifierAppareil(userId, session.access_token || null))
      .catch(() => {})
  }

  // ⚠ LE STOCKAGE DE SESSION PEUT LEVER, ET C'EST ICI QU'ON ARRIVE QUAND IL
  // LEVE. `sessionStorage` est inaccessible dans exactement les memes
  // configurations que `localStorage` — donnees de site bloquees, iframe sans
  // allow-same-origin, certaines webviews — c'est-a-dire la liste que cite la
  // sonde de index.html pour sortir le retour d'authentification de son `try`.
  // Depuis le lot du 20 octobre 2026, un hote dans cette configuration qui
  // confirme son inscription est AIGUILLE SUR CETTE PAGE. Hors garde, ces
  // quatre acces faisaient rejeter `requireAuth`. Le cache memorise est un
  // confort : s'en passer coute une revalidation, pas l'acces a l'app.
  try {
    // Invalider le cache si user a change (logout/login autre compte)
    const cachedUserId = sessionStorage.getItem(SESSION_USER_KEY)
    if (cachedUserId && cachedUserId !== userId) {
      sessionStorage.removeItem(CACHE_KEY)
      sessionStorage.removeItem(GF_CACHE_KEY)
      // Autre utilisateur sur ce navigateur : son compte memorise n'a rien a faire
      // ici. `chargerContexte` le revaliderait de toute facon, mais le nettoyer
      // tout de suite evite une bascule visible sur un compte etranger.
      // (`purgerCachesLocaux` appelle `reinitialiser()` : un seul geste.)
      // ⚠ ET LE CACHE D'ECRAN, QUI VIT EN `localStorage` — DONC HORS DE PORTEE
      // DE `reinitialiser()`, qui ne touche que la memoire et le
      // `sessionStorage`.
      //
      // ⚠ ET ON L'ATTEND. Ma premiere version laissait la promesse tomber :
      // `requireAuth` continue, pose la cle de session, et peut REDIRIGER
      // (`window.location.replace` vers l'onboarding) — une navigation annule
      // un `import()` dynamique en vol. Sur un poste au cache froid, la purge
      // ne tournait donc jamais ; et au chargement suivant
      // `cachedUserId === userId`, donc cette branche n'est plus prise : les
      // cles `hs.ecran.*` de A restaient indefiniment sur la machine (une cle
      // perimee est refusee a la LECTURE, elle n'est pas effacee).
      //
      // ⚠ ET LA JUSTIFICATION QUE J'AVAIS ECRITE ETAIT FAUSSE : la cle porte
      // `moi()`, donc B ne peut PAS lire l'entree de A. Le risque reel n'est
      // pas l'affichage croise, c'est la DONNEE AU REPOS sur un poste partage —
      // et c'etait justement la moitie mal corrigee.
      // Import STATIQUE, en tete de ce fichier : rien a charger au moment du
      // geste, donc rien qu'une navigation puisse annuler.
      // ⚠ SANS L'APPAREIL (PWA lot 2a, constat de review) : ici l'utilisateur
      // CHANGE, il ne se deconnecte pas. Desabonner sans condition supprimerait
      // aussi l'abonnement du NOUVEL utilisateur (plusieurs onglets), et
      // retarderait la page de 3 s. `verifierAppareil`, plus haut, fait le bon
      // controle : il compare au titulaire enregistre sur l'appareil.
      await purgerCachesLocaux({ appareil: false })
    }
    sessionStorage.setItem(SESSION_USER_KEY, userId)
  } catch (e) {
    console.error('[auth-guard] stockage de session indisponible:', e)
  }

  // ⚠ LES DEUX LECTURES PARTENT ENSEMBLE, LA DECISION ATTEND LES DEUX.
  // Le contexte de compte et l'etat d'onboarding ne dependent pas l'un de
  // l'autre : les enchainer coutait un aller-retour pour rien. Ce qui doit
  // rester ordonne, c'est la DECISION de redirection ci-dessous — elle ne se
  // prend qu'une fois les deux resultats connus. La regle qui suit est donc
  // intacte.
  //
  // ⚠ LE CONTEXTE DE COMPTE SE CHARGE AVANT LA REDIRECTION D'ONBOARDING.
  // Un invite qui n'a jamais eu de compte a lui est exactement dans l'etat que
  // le forcage vise (`!completed && current_step === 0`) : il partait donc dans
  // l'assistant « connectez votre logement » sur son propre compte vide, sans
  // jamais atteindre le selecteur qui lui donne acces au compte ou il est invite.
  //
  // Tolerant a la panne : sur echec, `chargerContexte` retombe sur le compte
  // propre — un incident ne doit pas empecher un hote seul d'utiliser son app.
  // Chacune porte son propre echec : un rejet ne doit pas emporter l'autre
  // lecture, et surtout pas laisser une promesse non traitee derriere lui.
  //
  // ⚠ LA CONSTRUCTION EST DANS L'ENVELOPPE, PAS SEULEMENT L'ATTENTE. Fabriquer
  // la requete peut LEVER de facon synchrone (client en mauvais etat, URL ou
  // schema mal configures). Hors enveloppe, ce throw sortait de `requireAuth`
  // lui-meme : aucun des appelants ne l'attrape, la page restait sur son ecran
  // de chargement, et personne n'etait renvoye vers /login.
  //
  // ⚠ ET L'ECHEC SE LIT PAR LA PRESENCE DE LA CLE, PAS PAR SA VERACITE. Une
  // raison de rejet peut etre falsy (`Promise.reject()`, `throw undefined`) :
  // `if (r.e)` prenait alors le chemin du succes avec des donnees `undefined`,
  // ce que le try/catch qu'on remplace ne pouvait pas faire.
  const capturer = (fabrique) => {
    try { return Promise.resolve(fabrique()).then(v => ({ v }), e => ({ e })) }
    catch (e) { return Promise.resolve({ e }) }
  }
  const pContexte = capturer(() => chargerContexte(userId))
  const pOnboarding = capturer(() => supabase
    .from('onboarding_state')
    .select('current_step, completed')
    .eq('user_id', userId)
    .maybeSingle())

  const [rContexte, rOnboarding] = await Promise.all([pContexte, pOnboarding])

  let membreAilleurs = false
  if ('e' in rContexte) {
    console.error('[auth-guard] contexte de compte indisponible:', rContexte.e)
  } else {
    const ctx = rContexte.v
    membreAilleurs = (ctx?.comptes || []).some(c => String(c.user_id) !== String(userId))
  }

  // BETA : l'onboarding ET l'abonnement ne BLOQUENT PLUS l'acces a l'app.
  // requireAuth ne fait qu'authentifier. L'incitation a finaliser l'onboarding passe par
  // le bandeau persistant (renderOnboardingBanner) ; l'acces aux features payantes par le
  // parcours Stripe reel (coupon beta). On garantit seulement l'existence de la ligne
  // onboarding_state au 1er login, pour le suivi d'avancement et le bandeau.
  //
  // ⚠ ET UN ETAT INCONNU NE VAUT PAS « JAMAIS COMMENCE ». Le forcage plus bas
  // se declenche sur `!completed && current_step === 0` : si la lecture ECHOUE,
  // ces deux valeurs restent a leur defaut et un hote qui a fini son onboarding
  // il y a des mois — sur un appareil neuf, donc sans la garde localStorage —
  // etait jete dans l'assistant par une panne passagere. `etatConnu` dit si on
  // SAIT ; dans le doute, on ne force rien.
  let step = 0
  let completed = false
  let etatConnu = false
  try {
    if ('e' in rOnboarding) throw rOnboarding.e
    // ⚠ L'ERREUR D'UNE LECTURE POSTGREST N'EST PAS UN REJET. Sans
    // `.throwOnError()`, le builder RESOUT toujours : un 503, un refus RLS ou
    // un navigateur hors ligne rendent `{ data: null, error, status: 0 }`. Lire
    // `data` seul rendait la panne indistinguable de « pas de ligne », donc un
    // INSERT aveugle puis `step = 0` — et un hote qui a fini son onboarding il y
    // a des mois, sur un appareil neuf, renvoye dans l'assistant.
    if (rOnboarding.v && rOnboarding.v.error) throw rOnboarding.v.error
    const onboarding = rOnboarding.v && rOnboarding.v.data
    if (!onboarding) {
      // La lecture a REUSSI et dit qu'il n'y a pas de ligne : l'etat est connu.
      etatConnu = true
      await supabase.from('onboarding_state').insert({ user_id: userId, current_step: 0, completed: false })
    } else {
      step = onboarding.current_step
      completed = onboarding.completed === true
      etatConnu = true
    }
  } catch (e) {
    console.error('[auth-guard] ensure onboarding_state failed:', e)
  }

  // 1er login : envoyer vers l'accueil d'un nouvel hote, UNE fois par navigateur. Un hote
  // qui a deja avance (current_step > 0) ou termine n'y est jamais renvoye : la page
  // d'accueil passe `current_step` a 1 au CHOIX de l'hote (« Plus tard » ou la creation
  // d'un logement ; decision de Thierry du 29 decembre 2026), pas a l'affichage. Tant
  // qu'il n'a pas choisi, c'est la marque localStorage (par utilisateur) qui evite de le
  // renvoyer a chaque page de ce navigateur.
  try {
    const chemin = window.location.pathname
    const onOnboarding = chemin.indexOf('onboarding') !== -1
      || chemin.indexOf('logement-nouveau') !== -1 || chemin.indexOf('/logements/nouveau') !== -1
    const neverStarted = (step == null || step === 0)
    const forcedKey = 'hs_ob_forced_' + userId
    // Membre d'un autre compte : l'onboarding « connectez votre logement » n'a
    // aucun sens pour lui, il vient travailler sur le compte de quelqu'un.
    if (etatConnu && !completed && neverStarted && !onOnboarding && !membreAilleurs
        && !localStorage.getItem(forcedKey)) {
      localStorage.setItem(forcedKey, '1')
      window.location.replace(ACCUEIL_NOUVEL_HOTE)
      return null
    }
  } catch (e) {
    // localStorage indisponible : on n'empeche pas l'acces (redirection best-effort).
    console.error('[auth-guard] onboarding redirect skipped:', e)
  }

  return session
}

/**
 * Note pour la session que l'onboarding est termine. Son seul appelant etait
 * l'ancien assistant `pages/onboarding.html`, supprime le 21 decembre 2026 ;
 * gardee exportee pour ne rien casser chez un appelant oublie.
 */
export function markOnboardingCompleted() {
  sessionStorage.setItem(CACHE_KEY, 'true')
}

export function markGuestflowActive() {
  sessionStorage.setItem(GF_CACHE_KEY, 'true')
}

export function invalidateGuestflowCache() {
  sessionStorage.removeItem(GF_CACHE_KEY)
}
