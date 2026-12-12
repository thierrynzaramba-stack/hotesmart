# Spec — « Sur iPhone, le compte se déconnecte après une pause »

Branche `fix-session-iphone`, partie de `main` (`44d6a75`). Écrit AVANT le code.
Domaine **authentification** : règle 5 — le test réel se fait avec Thierry,
juste après le merge.

## 1. Le symptôme (Thierry, 12 décembre 2026)

Sur iPhone, en revenant dans HôteSmart après l'avoir laissé un moment, on se
retrouve devant le formulaire de connexion. « Depuis toujours ».

## 2. Ce que le code fait aujourd'hui, mesuré à la lecture

⚠ **La version qui fait foi est supabase-js 2.118.0**, celle que
`shared/supabase.js` charge depuis le CDN, et non la 2.102.1 de
`node_modules`. La première version de cette section décrivait la 2.102.1 ; la
review 1 a mesuré les écarts (constats 1 et 2, §10), corrigés ici.

Le jeton d'accès Supabase dure une heure. Après une pause plus longue, la
première lecture de session (`supabase.auth.getSession()`) doit le renouveler
avec le jeton de rafraîchissement :
- **Les réessais.** Le client réessaie de lui-même (attente 200, 400, 800 ms…).
  Il lance un nouvel essai tant que celui-ci peut partir avant 30 s. Huit essais
  et environ 25 s quand `fetch` échoue tout de suite ; plus longtemps si le
  réseau fait attendre, car une requête n'a pas de délai maximal.
- **Après le dernier échec réseau**, le client rend
  `{ session: null, error: AuthRetryableFetchError }` et **garde** la session
  sur le disque : elle est toujours bonne.
- **La mémoire de l'échec : 60 s.** Pendant 60 s
  (`REFRESH_FAILURE_COOLDOWN_MS`), le client mémorise cet échec pour ce jeton :
  toute relecture rend la même panne, sans aucune requête. Son minuteur de
  renouvellement réessaie seul après ce délai, tant que l'appli est visible.
- **Ce qui compte comme panne.** La classe « réessayable » couvre aussi les
  réponses 500, 501, 502 à 504 et 520 à 530 du serveur d'authentification. Une
  panne de Supabase s'affiche donc « hors connexion », même appareil en ligne.
- **Jeton encore valide.** Dans ses 90 dernières secondes, un échec rend la
  session stockée, avec `error: null`.
- **Refus définitif.** La session n'est effacée que si le jeton d'accès a
  réellement expiré.
- **Verrou.** Le client tourne sans verrou entre onglets par défaut.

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
  - Il réessaie seul quand le réseau revient (`online`), quand l'appli
    redevient visible, ou sur « Réessayer ».
  - **Il écoute aussi le minuteur de supabase-js** (`onAuthStateChange`).
    Pendant les 60 s de mémoire de l'échec (§2), une relecture rend encore la
    panne : c'est le renouvellement fait par le minuteur, après ce délai, qui
    relance la page (`TOKEN_REFRESHED` ou `SIGNED_IN` → rechargement).
    `SIGNED_OUT` mène à la connexion. Une seule navigation, quel que soit le
    signal qui l'emporte.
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
- Garde, après la review 1 :
  - pendant la mémoire de l'échec, le renouvellement du minuteur
    (`TOKEN_REFRESHED`) recharge la page, une seule fois ;
  - `SIGNED_OUT` renvoie à la connexion ;
  - une appli qui passe en arrière-plan ne relit rien ;
  - une relecture qui lève renvoie à la connexion.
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
  déconnexion, mais pas d'écran non plus. « Réessayer » relit la session et
  recharge la page dès qu'elle revient.
- **« Réessayer » peut rester sans effet jusqu'à une minute**, pendant la
  mémoire de l'échec de supabase-js (§2). Pendant ce délai, la page repart
  seule, sur le renouvellement fait par le minuteur du client.
- **Une panne du serveur d'authentification**, appareil en ligne, s'affiche
  aussi « Vous êtes hors connexion » (§2). Le texte n'est pas exact dans ce
  cas, mais la session est gardée, ce qui est le bon geste.

## 10. Review 1 — rapport tel quel

Brief : arbre `/home/claude/hs-session-revue` (worktree détaché), branche
`fix-session-iphone`, plage
`44d6a75ae0c05050188bc79e0ca25341f1d44ab7..d25bcb5a79bc9bc62ba8aa642b352a5a5ff3c6eb`.
**Trace vérifiée avant lecture des constats** : worktree à
`d25bcb5a79bc9bc62ba8aa642b352a5a5ff3c6eb`, sans modification (hors le lien
`node_modules`) ; les neuf fichiers listés sont ceux de mon
`git diff --name-only` ; chaque lieu de constat est dans cette liste, et les
fichiers hors liste sont déclarés comme contexte.

> ## Trace
>
> - Arbre : `/home/claude/hs-session-revue` (détaché), branche `fix-session-iphone`
> - `git rev-parse HEAD` → `d25bcb5a79bc9bc62ba8aa642b352a5a5ff3c6eb` (conforme)
> - `git status --short` → `?? node_modules` (le lien voulu), et rien d'autre, avant comme après la review
> - `git diff --name-only 44d6a75ae0c05050188bc79e0ca25341f1d44ab7..d25bcb5a79bc9bc62ba8aa642b352a5a5ff3c6eb` :
>   `components/auth-guard.js`, `docs/specs/spec-session-iphone.md`, `pages/aujourdhui.html`, `shared/supabase.js`, `tests/accueil-rapide.test.js`, `tests/aujourdhui.test.js`, `tests/outils/session-reseau.js`, `tests/push-appareil.test.js`, `tests/session-iphone.test.js` (1 commit, `git diff --check` propre)
> - Fichiers lus seulement pour le contexte (hors liste, jamais lieu d'un constat) : `pages/login.html`, `shared/pwa/service-worker.js`, `shared/i18n/i18n.modele.js`, `shared/compte-courant.js`, `components/sidebar.js`, les 24 pages qui appellent `requireAuth`, auth-js 2.102.1 local, et **auth-js 2.118.0 tiré du registre npm** (jsdelivr est refusé par le proxy).
>
> **Contrôles faits**
> - **Tests lancés** : `session-iphone` 8/8, `push-appareil` 11/11, `accueil-rapide` 148/148, `aujourdhui` 41/41. En voisins : `cache-ecran`, `contexte-compte-cache`, `login-mode-signup`, `prestataires-formulaire-dom`, `masquage-hidden`, `imports-modules`, `js-navigateur-parse`, `pwa-service-worker`, tous verts. `scripts/i18n-check.js` : 2425 clés dans les trois langues.
> - **Contre-épreuve sur `main`** (copie `git archive` dans /tmp, avec seulement le `shared/supabase.js` de la branche) : les tests 2, 3, 4, 5 et 7 rougissent comme attendu. Les tests 1, 6 et 8 sont des tests de règle ou de parité.
> - **20 mutations** (copie `git archive` dans /tmp, supprimée ensuite) :
>   - 16 sont tuées.
>   - M3 (`lireSession` sans `!session`) et M19 sont équivalentes au comportement réel.
>   - M8 et M12 survivent (constat 3).
>
> **Sécurité (point 1) : aucun constat**
> - `__loadSession` (2.102.1 comme 2.118.0) rend `{ session: null, error: null }` quand le stockage est vide. Une forme invalide est effacée, avec la même réponse. `AuthRetryableFetchError` avec `session: null` ne sort que dans un cas : une session présente sur le disque, expirée (marge de 90 s), dont le renouvellement échoue en « réessayable ». Le chemin « panne » est donc inatteignable sans session sur le disque.
> - `estPanneReseau` ne compare que `name === 'AuthRetryableFetchError'`. Un refus définitif (400 jeton révoqué ou déjà utilisé, `AuthRefreshDiscardedError`, `AuthSessionMissingError`) n'est pas une panne. En 2.118.0, la classe « réessayable » couvre aussi les réponses HTTP 500, 501, 502-504, 520-530, et un 2xx illisible. Aucune n'est un refus de GoTrue.
> - **Derrière l'écran « hors connexion »** :
>   - L'accueil ne peint son cache (`CacheEcran.lire`, `aujourdhui.html:3428`) qu'après un `requireAuth` qui a rendu une session. C'est le seul lecteur de ce cache dans le dépôt.
>   - Les pages qui ne testent pas `null` (`logements.html:317`, `logement.html:1190`) cassent sur `getUser()` → `user.id`, sans rien afficher. En 2.118.0, `_getUser` n'efface pas la session sur une erreur réessayable.
> - **Sur l'accueil déjà ouvert** : une panne laisse à l'écran les données déjà lues avec un jeton valide, et le cache n'est pas réécrit (`ecranFrais` reste faux). C'est le comportement existant d'un simple échec réseau, sans exposition nouvelle.
> - Une session réellement révoquée finit à la connexion dès que le réseau revient (400 → effacement → chemin d'avant).
>
> **Diagnostic de la spec (point 2)**
> - Juste pour le scénario visé (pause de plus d'une heure) : 8 essais, environ 25 s quand `fetch` échoue tout de suite (mesuré sur 2.118.0), session gardée sur le disque, effacement sur refus définitif quand le jeton est réellement expiré.
> - Le client réel n'a pas « la même logique » que 2.102.1 (constats 1 et 2).
>
> **Boucles (point 3)**
> - Aucune boucle : un seul `reload()` par signal, `online` et `visibilitychange` ne se déclenchent qu'aux transitions.
> - Écouteurs non empilés (`attenteDuReseau`), relectures dédoublonnées (`enCours`).
> - Hors ligne, `reload()` et `replace()` reçoivent la page hors-ligne du service worker, qui ne touche ni à Supabase ni aux POST.
> - `next` est intact, et le chemin « panne » ne passe plus par `/login`.
>
> **Parité (point 4)**
> - Le reste de `requireAuth` est inchangé : lecture qui lève → `/login?next`, absence → `/login?next`, appareil, purge au changement d'utilisateur, onboarding. Les bancs d'avant sont verts sans aucune assertion retirée.
> - La regex de `tests/aujourdhui.test.js` est adaptée sans être affaiblie (M16 la fait rougir).
> - `appel()` : absence → sortie, 401 → sortie, sortie unique `sessionPerdue`, tous inchangés.
>
> **Règles (point 6)**
> - Aucun hexa : jetons de la charte, repli sur `Canvas` / `CanvasText`.
> - Le repli français est identique à `fr.json` au caractère, et un test le compare. Les clés existent en fr, en et es.
> - Écran plein (`inset:0`), lisible à 390 px.
> - Acceptable : le français s'affiche un instant avant `I18n.init()`, et la garde relance `I18n.init()` sur l'accueil, qui l'a déjà en vol (deux lectures de plus, seulement en panne).
>
> ## Constats
>
> **1. AUTRE (fonctionnel, au cœur du correctif) — la relecture automatique est inerte pendant 60 s dans le client réellement chargé**
> - **Où** : `components/auth-guard.js:83-103` (`relire` et les trois écouteurs) ; le test `tests/session-iphone.test.js:112-135` repose sur un double de `lireSession` qui ne reproduit pas cette mémoire.
> - **Défaut** : supabase-js 2.118.0 (celui du CDN) garde en mémoire un renouvellement échoué pendant 60 s par jeton de rafraîchissement (`REFRESH_FAILURE_COOLDOWN_MS = 2 × 30 s`, `_callRefreshToken` → `lastRefreshFailure`), échecs réessayables compris.
>   - Pendant cette fenêtre, chaque `getSession()` rend l'`AuthRetryableFetchError` mémorisée, sans aucune requête.
>   - `relire()` voit donc `panneReseau` et retourne attendre.
>   - `online` ne se déclenche qu'une fois : le signal est consommé pour rien.
>   - Avec 2.102.1, que la spec et le brief prennent pour référence, cette mémoire n'existe pas : le défaut est invisible.
> - **Scénario mesuré** (vrai client 2.118.0 sous Node, horloge simulée, session expirée, `fetch` qui lève) :
>   1. 1ère lecture → `null` avec `AuthRetryableFetchError`, 8 essais, 25 s, session gardée sur le disque.
>   2. Réseau rétabli, relecture immédiate (le cas d'`online`) → toujours `null` et réessayable, 0 requête.
>   3. À +59 s → idem, 0 requête.
>   4. À +61 s → session rendue, 1 requête.
>   - Même mesure sur 2.102.1 : la relecture immédiate réussit.
> - **Conséquence sur iPhone** : le Wi-Fi revient quelques secondes après l'écran, et l'hôte reste sur « Vous êtes hors connexion » alors qu'il est en ligne.
>   - « Réessayer » ne fait rien pendant jusqu'à 60 s (le bouton se désactive un instant, sans retour visible). La spec §9 (« Réessayer recharge la page ») est donc fausse dans cette fenêtre.
>   - Le minuteur de renouvellement de supabase-js rafraîchit la session en arrière-plan après ce délai, mais l'écran ne l'entend pas.
>   - Même impasse quand le serveur d'authentification répond en 5xx : l'appareil est en ligne, `online` ne viendra jamais.
> - **Correction proposée** :
>   - Dans `attendreLeReseau`, s'abonner à `supabase.auth.onAuthStateChange` : `TOKEN_REFRESHED` ou `SIGNED_IN` → `reload()`, `SIGNED_OUT` → `replace(adresseDeConnexion())`. Le minuteur de supabase-js (onglet visible) réessaie seul après le délai, donc aucun minuteur à nous.
>   - À défaut : une seule relecture différée de la fin du délai après un signal resté en panne (un `setTimeout` unique d'environ 61 s, pas une boucle).
>   - Ajouter un test dont le double reproduit la mémoire de 60 s, et corriger la spec §4 et §9.
>
> **2. AUTRE (spec) — le diagnostic décrit auth-js 2.102.1, pas le 2.118.0 chargé depuis le CDN**
> - **Où** : `docs/specs/spec-session-iphone.md` §2 (l. 14-20) et §4 (l. 75-77).
> - **Défaut** : écarts mesurés entre 2.118.0 et 2.102.1, que la spec ne dit pas :
>   - (a) la mémoire d'échec de 60 s (constat 1) ;
>   - (b) le client est sans verrou par défaut ;
>   - (c) la classe « réessayable » couvre aussi les réponses 500, 501 et 520-530 : l'écran dira « hors connexion » sur une panne du serveur d'authentification, appareil en ligne ;
>   - (d) quand le jeton d'accès est encore dans ses 90 dernières secondes, un échec rend la session stockée avec `error: null` (préservation « proactive »), et un refus définitif ne l'efface que si le jeton d'accès est réellement expiré.
>   - Précision mineure : « une trentaine de secondes » borne le départ d'un nouvel essai, pas la durée totale. Sans délai maximal par requête, un réseau qui pend peut dépasser 30 s.
> - **Scénario** : la décision « réessayer sur `online` » a été prise d'après 2.102.1. Le code qui tourne chez Thierry se comporte autrement.
> - **Correction proposée** : réécrire §2 d'après 2.118.0, en citant ces points, et indiquer dans la spec et dans les tests quelle version fait foi.
>
> **3. AUTRE (tests, mineur) — deux chemins neufs ne sont tenus par aucun test**
> - **Où** : `tests/session-iphone.test.js` (garde exécutée) ; code concerné `components/auth-guard.js:88` et `:101-103`.
> - **Défaut** : deux mutations survivent à la suite.
>   - M8 : retirer la condition `visibilityState === 'visible'` ne fait rougir aucun test.
>   - M12 : `relire()` qui ne renvoie pas à `/login` quand la lecture lève ne fait rougir aucun test, alors que la spec §4 en fait un chemin d'avant.
> - **Scénario** : une régression sur l'un de ces deux chemins passerait au vert.
> - **Correction proposée** : deux assertions.
>   - Un `visibilitychange` avec l'état `hidden` → aucune relecture.
>   - `lectures: [panne, 'leve']` puis `online` → `redirections` égal à `['/pages/login.html?next=%2Fpages%2Faujourdhui']`.
>
> Constats de sécurité : 0

## 11. Correctifs de la review 1 — sans nouvelle review

**Zéro constat de sécurité : les trois se corrigent sans seconde review.**

| constat | correctif | test |
|---|---|---|
| 1 | Dans `attendreLeReseau`, la garde écoute `supabase.auth.onAuthStateChange` : `TOKEN_REFRESHED` ou `SIGNED_IN` → rechargement, `SIGNED_OUT` → connexion, `INITIAL_SESSION` ignoré. Une seule navigation (`partir`), quel que soit le signal. Aucun minuteur à nous : c'est celui de supabase-js qui réessaie après sa mémoire de 60 s. §4 et §9 corrigés. | double qui reproduit la mémoire : `online` reste sans effet, `TOKEN_REFRESHED` recharge une fois, `SIGNED_OUT` mène à la connexion |
| 2 | §2 réécrit d'après supabase-js 2.118.0, version qui fait foi : réessais, mémoire de 60 s, réponses 5xx, préservation à moins de 90 s, effacement seulement si le jeton a expiré, client sans verrou | — |
| 3 | deux assertions | appli en arrière-plan → aucune relecture ; relecture qui lève → connexion |

**Contre-épreuve** : arbre de `d25bcb5a` extrait par `git archive`, nouveau
fichier de tests copié dedans. Le test du constat 1 **rougit**. Celui du
constat 3 y **passe**, comme voulu : il couvre deux chemins déjà justes. Les
deux mutations qui survivaient le font maintenant rougir :
- M8 : retirer la condition `visibilityState === 'visible'` ;
- M12 : ne plus renvoyer à la connexion quand la relecture lève.
