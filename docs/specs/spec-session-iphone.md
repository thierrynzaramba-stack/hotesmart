# Spec — « Sur iPhone, le compte se déconnecte après une pause »

Branche `fix-session-iphone`, partie de `main` (`44d6a75`). Écrit AVANT le code.
Domaine **authentification** : règle 5 — le test réel se fait avec Thierry,
juste après le merge.

## 1. Le symptôme (Thierry, 12 décembre 2026)

Sur iPhone, en revenant dans HôteSmart après l'avoir laissé un moment, on se
retrouve devant le formulaire de connexion. « Depuis toujours ».

## 2. Ce que le code fait aujourd'hui, mesuré à la lecture

Le jeton d'accès Supabase dure une heure. Après une pause plus longue, la
première lecture de session (`supabase.auth.getSession()`) doit le renouveler
avec le jeton de rafraîchissement. Le client réessaie déjà de lui-même pendant
une trentaine de secondes (`_refreshAccessToken`, attente 200, 400, 800 ms…).
Quand tous les essais échouent **faute de réseau**, le client rend
`{ session: null, error: AuthRetryableFetchError }`. Dans ce cas, il **garde**
la session sur le disque : elle est toujours bonne.

L'application, elle, traite ce `null` comme une absence de session. Deux
défauts :

1. **`components/auth-guard.js` (toutes les pages protégées)** : `requireAuth`
   lit la session, trouve `null` et renvoie vers `/pages/login.html`. La page de
   connexion relit la session ; si le réseau manque encore, elle affiche son
   formulaire. **La session n'est pas effacée, mais l'hôte se croit
   déconnecté.**
2. **`pages/aujourdhui.html` (l'accueil, et l'écran qu'ouvre l'appli
   installée)** : `appel()` relit la session avant chaque lecture d'écran.
   Devant `null`, il appelle `refermerLaSession()`, donc `signOut()` : caches
   purgés, **session Supabase effacée**, formulaire. **Un simple trou de réseau
   détruit une session valide.** C'est la vraie déconnexion.

L'iPhone y est plus exposé qu'Android : iOS gèle une appli en arrière-plan.
Son jeton expire donc pendant la pause, et le renouvellement tombe au réveil,
au moment où le réseau revient.

## 3. Une troisième cause possible, que le code ne peut pas fermer

Si iOS gèle l'appli **pendant** un renouvellement, le serveur a déjà remplacé
le jeton de rafraîchissement, mais l'appli n'a jamais reçu le nouveau. Au
retour, elle présente l'ancien. Supabase y voit une réutilisation : il refuse
(« Invalid Refresh Token: Already Used ») et révoque la session. C'est un
refus définitif, et le client efface lui-même la session.

Ce cas se voit dans les **journaux d'authentification de Supabase** : une
erreur de jeton déjà utilisé, à l'heure de la déconnexion. Les défauts 1 et 2
s'y voient autrement :
- défaut 1 : aucune requête n'arrive, faute de réseau ;
- défaut 2 : un appel à la déconnexion (`logout`) part juste après le retour.

Le corriger relève d'un réglage du projet Supabase : intervalle de
réutilisation du jeton, ou détection de réutilisation. C'est un choix de
sécurité, **à trancher par Thierry**, hors de ce lot.

## 4. Ce que le lot change

**Règle : un échec de réseau ne fait jamais sortir de la session.** Seul un
refus réel (pas de session sur le disque, refus définitif du serveur, 401 de
nos API) renvoie à la connexion.

- `shared/supabase.js` : deux fonctions partagées.
  - `estPanneReseau(erreur)` : vrai pour `AuthRetryableFetchError` et rien
    d'autre.
  - `lireSession()` : rend `{ session, panneReseau }`. Elle peut lever comme
    avant. `getSession()` ne change pas : ses autres appelants gardent leur
    contrat.
- `components/auth-guard.js` : quand la session est absente **parce que le
  réseau manque**, `requireAuth` ne redirige plus.
  - Il pose un écran « Vous êtes hors connexion » avec « Réessayer ». Ce sont
    les clés `offline.title` et `offline.retry` existantes, les mêmes que la
    page hors-ligne du service worker.
  - Il réessaie seul quand le réseau revient (`online`) ou quand l'appli
    redevient visible.
  - Dès que la session se relit, la page se recharge. Si le serveur dit
    vraiment « pas de session », c'est la connexion.
  - Il rend `null`, comme pour une redirection : les appelants s'arrêtent
    déjà sur `null`.
  - Les autres chemins ne changent pas : une lecture qui lève et une session
    absente mènent toujours à `/login`, avec `next`.
- `pages/aujourdhui.html` : `appel()` distingue la panne de réseau.
  - Si la session est nulle à cause du réseau, il lève une erreur de lecture
    ordinaire : le bloc affiche sa panne, et **rien n'est effacé**.
  - Une session réellement absente, ou un 401 du serveur, referment la session
    comme avant.

## 5. Inventaire (forme / fond)

| Fonction | Sort |
|---|---|
| Redirection vers `/login` sans session, avec `next` (PWA lot 2c-1) | conservée |
| Lecture qui lève → `/login` (stockage bloqué, webviews) | conservée |
| Purge des caches au changement d'utilisateur, vérification de l'appareil | conservées |
| Onboarding forcé une fois, membre d'un autre compte | conservé |
| Accueil : session absente ou 401 → `signOut()` complet, sans boucle | conservé |
| Accueil : session nulle **par panne de réseau** → `signOut()` | **retiré, avec raison** : il effaçait une session valide (§2, défaut 2) |
| Garde : session nulle **par panne de réseau** → `/login` | **remplacé** par l'écran « hors connexion » qui réessaie (§2, défaut 1) |

## 6. Performance (huit points)

1. Endpoint d'écran : sans objet, aucun écran n'est ajouté.
2. Donnée non urgente : sans objet.
3. Cache navigateur : sans objet. Aucun cache n'est ajouté ; la session reste
   celle de Supabase.
4. `private, no-store` : sans objet, aucun endpoint n'est touché.
5. Statiques versionnés : sans objet, aucun fichier statique neuf.
6. Lecture tronquée : sans objet.
7. Budget : inchangé dans le cas courant, sans aucun appel en plus. En panne,
   une relecture de session par retour du réseau ou de l'appli, sans boucle
   minutée.
8. Mesure avant/après : appels, requêtes et octets inchangés dans le cas
   courant.

## 7. Mobile

Le correctif vise le téléphone. L'écran « hors connexion » est plein écran,
lisible à 390 px, avec un seul bouton.

## 8. Tests

- `requireAuth` exécuté, avec une session nulle par panne de réseau :
  - aucune redirection ;
  - l'écran « hors connexion » est posé, avec les textes du dictionnaire ;
  - le retour du réseau relit la session et recharge la page ;
  - un « pas de session » franc, au retour, renvoie à `/login`.
- `requireAuth` : les comportements d'avant restent verts. Une lecture qui
  lève et une session absente mènent à `/login?next=…`.
- `appel()` de l'accueil exécuté :
  - panne de réseau → erreur de lecture, **aucun `signOut`** ;
  - session absente → `signOut` ;
  - 401 → `signOut`.
- Contre-épreuve : chaque test neuf rougit contre `main`.

## 9. Dans le doute, pour Thierry

- **La troisième cause (§3) n'est pas corrigée.** Si la déconnexion persiste
  après ce lot, ce sont les journaux d'authentification Supabase qui le diront,
  et le réglage du projet sera à trancher.
- **Une icône posée sur l'iPhone avant le 8 décembre** ouvre encore
  `hotesmart.vercel.app`, qui renvoie vers `www.hotesmart.com`, une autre
  adresse avec un autre stockage. La reposer depuis `www.hotesmart.com` est
  conseillé, indépendamment de ce lot.
- `pages/logements.html`, `pages/logement.html` et
  `pages/logement-nouveau.html` lisent `getUser()` sans garde. Hors réseau,
  elles restent bloquées sous l'écran « hors connexion » : pas de
  déconnexion, mais pas d'écran non plus. « Réessayer » recharge la page.
