# Reviews du lot « accueil nouvel hôte » — trace

- **Arbre** : `/home/claude/hotesmart-accueil`
- **Branche** : `accueil-nouvel-hote`, partie de `main` à `1eab6ca38f3d0ac1435995a88063a661f6e7501e`

⚠ **LA RELECTURE SUR `cc68c589` EST NON TRACÉE, NON COMPTÉE** (décision du chef
de file du 28 décembre 2026, même règle que pour `menages-fiches` et
`provenance-ventes`) : son rapport a été perdu à une reprise de session, donc
aucun en-tête mot pour mot. Ce qui en avait été relevé est gardé plus bas, pour
mémoire seulement. **La review comptée est la review 2 ci-dessous : c'est la
première.**

## Review 2 — le lot entier (1re review comptée)

- **Plage** : `1eab6ca38f3d0ac1435995a88063a661f6e7501e..245e48204c07750ae29c42f7bd871c70b8a20c0b`.
- **Rapport recopié MOT POUR MOT** ci-dessous (seuls les niveaux de titres sont
  décalés d'un cran pour s'insérer dans cette trace).

---

### Relecture du lot « accueil nouvel hôte »

### 1. En-tête (établi par commandes)

- **Arbre lu** : `/home/claude/hotesmart-accueil` (`git rev-parse --show-toplevel`)
- **Branche lue** : `accueil-nouvel-hote`
- **HEAD lu** : `245e48204c07750ae29c42f7bd871c70b8a20c0b`. C'est bien le SHA attendu.
- **Plage relue** : `1eab6ca38f3d0ac1435995a88063a661f6e7501e..245e48204c07750ae29c42f7bd871c70b8a20c0b`, soit 4 commits et **29 fichiers**.
- **Arbre non modifié** : `git status --short` ne montre que `?? node_modules`, déjà présent avant la relecture.

### 2. Verdict

**0 constat de sécurité, 0 défaut, 6 mineurs (dont 1 préexistant) et 1 remarque de détail.**

### Ce que chaque profil atteint (vérifié dans le code)

**1. Compte neuf.** Il valide son e-mail et arrive sur `/pages/aujourdhui`.
- La garde voit qu'aucune ligne `onboarding_state` n'existe, l'insère (étape 0), pose la marque locale `hs_ob_forced_<id>`, puis l'envoie sur `/logements/nouveau?bienvenue=1`.
- Sur cette page, la garde ne repart pas. Le test d'exécution `accueil-rapide` le couvre, sous les deux chemins.
- La page affiche le mot de bienvenue. En arrière-plan, elle passe sa propre ligne de l'étape 0 à 1 (`user.id` vient de `supabase.auth.getUser()`) et lit ses propres logements (aucun).
- Après la création, il va sur `/logements/<uuid encodé>?relier=1`, où l'invitation à relier s'affiche.
- Pas de boucle possible : la marque locale est posée avant la redirection, l'étape passe à 1, et si le stockage local est bloqué, la garde ne redirige pas du tout.

**2. Membre délégué.**
- **Redirection** : la garde ne l'envoie pas sur l'accueil (`membreAilleurs`).
- **Accès à la page** : `exigerCompteProprePage` remplace toute la page avant tout rendu, dès que le compte choisi n'est pas le sien. Il en va de même en lecture admin.
- **Mot de bienvenue** : il exige `estTitulaire()`.
- **Écritures** : la page n'écrit que sur la ligne de la personne connectée (filtre `user_id = user.id`, que la RLS `can_write` autorise sur sa propre ligne).
- **Garde serveur de la création**, inchangée et vérifiée (`api/channel-property.js:1408-1417`) : `requirePermission({ compteDelegue: true })`, puis `estTitulaireDuCompte`, qui rend 403 si le compte visé n'est pas le sien. Sans en-tête X-Compte, la création se fait sur son propre compte uniquement.
- **`?relier=1`** : n'affiche rien sans `reglages:write` (exécuté sur un banc).

**3. Compte d'avant le lot.**
- Parcours terminé : aucune redirection, le bandeau d'abonnement reste.
- Étape 0 avec des logements, sur un appareil neuf : bref passage sur l'accueil, l'étape est notée à 1, puis retour sur `/pages/aujourdhui`. Cela n'arrive qu'une fois, sur tous les appareils.
- Étape 0 sans logement : il est traité comme un nouvel hôte.
- Étape 1 à 9, non terminé : plus de bandeau « Finalisez la configuration ». C'est conforme à la décision du product owner.

**Paramètres d'URL.** `bienvenue` et `relier` ne sont lus que comme des booléens, et rien n'en est réaffiché dans la page. L'identifiant dans le chemin est encodé (`suiteApresCreation`). Je n'ai trouvé ni redirection ouverte ni injection.

### 3. Constats

**1. Mineur (document) : l'inventaire §4 indique un emplacement faux pour le téléphone.**
- **Où** : `docs/specs/spec-accueil-nouvel-hote.md:80` indique « Contact (téléphone) → Réglages › Compte ».
- **Constat** : la rubrique Compte (`pages/settings.html:327` et suivantes) ne porte qu'e-mail, date de création, mot de passe, changement d'e-mail, déconnexion et suppression. Il n'y a aucun champ téléphone.
  - Le téléphone n'existe que comme contact d'alerte dans Réglages › Notifications (`pages/settings.html:1490`).
  - L'ancien assistant écrivait le téléphone dans `integration_requests`, qui servait au fondateur de fiche de suivi de l'hôte.
- **Conséquence** : depuis ce lot, aucun écran ne recueille plus le téléphone d'un nouvel hôte. C'est voulu (décision 1 : l'étape téléphone est écartée), mais la ligne d'inventaire affirme une reprise qui n'existe pas.
- **Correction** : écrire « écarté (décision 1) ; un numéro d'alerte se saisit dans Réglages › Notifications ».

**2. Mineur : sur `/logements/nouveau` sans `?bienvenue=1`, la garde ne redirige pas et la page ne note rien.**
- **Où** : `components/auth-guard.js:317-318` et `vercel.json:301-305`.
- **Scénario** : un hôte jamais commencé, sans marque locale, ouvre une ancienne adresse `/pages/onboarding(.html)`, redirigée vers `/logements/nouveau` sans le paramètre.
  - Il n'a ni bienvenue ni note, et crée son logement.
  - La page l'envoie sur `/logements`. Là, la garde le renvoie sur l'accueil, car l'étape est toujours à 0.
  - L'accueil voit un logement et le renvoie sur `/pages/aujourdhui`.
- **Résultat** : deux rebonds, et il ne voit jamais la fiche ouverte sur « Relier ». Probabilité faible.
- **Correction** : faire pointer la redirection vers `/logements/nouveau?bienvenue=1` (sans risque pour un membre : le mot de bienvenue exige d'être titulaire). Autre option : ne faire jouer l'exception de la garde que si le paramètre `bienvenue=1` est présent.

**3. Mineur (robustesse et tests) : le défilement vers « Relier » est dans le même `try` que le rendu de la fiche.**
- **Où** : `pages/logement.html:1194-1203`.
- **Constat** : si `scrollIntoView` ou `focus` lève une exception, le `catch` remplace toute la fiche par l'état d'erreur.
  - Mesuré sur un banc hors arbre : sous jsdom, où `scrollIntoView` n'existe pas, la fiche avec `?relier=1` tombe en erreur.
  - Dans un vrai navigateur, rien ne lève aujourd'hui.
  - Le seul test de ce chemin (`tests/accueil-nouvel-hote.test.js:214-221`) ne lit que le source par expressions régulières. Il passerait même si le sélecteur `[data-bind="connecter"]` était renommé.
- **Ce qui marche** : avec `scrollIntoView` simulé, le comportement est juste. L'écran défile une seule fois sur deux chargements, le focus va sur le bouton, et rien ne s'affiche pour un membre sans droit.
- **Correction** : entourer le défilement et le focus d'un `try` à part. Monter la fiche avec `?relier=1` dans `logement-page-dom.test.js`, avec `scrollIntoView` simulé.

**4. Mineur (robustesse) : `accueillir()` lit `enVol`, déclaré par `let` plus bas.**
- **Où** : appel ligne 380 et lecture ligne 394 de `pages/logement-nouveau.html` ; déclaration `let enVol = false` ligne 448.
- **Constat** : c'est juste aujourd'hui uniquement parce qu'aucun `await` ne sépare ces lignes. Dès que le module s'interrompt avant (par exemple `HSNav` absent, ligne 418) ou qu'on ajoute un `await` entre les deux :
  - la lecture tombe sur une variable pas encore initialisée (ReferenceError) ;
  - l'erreur est rattrapée et journalisée sous un libellé trompeur, « accueil non noté » ;
  - l'hôte qui a déjà un logement n'est plus renvoyé.
- **Correction** : déclarer `let enVol = false` avant l'appel à `accueillir()`.

**5. Mineur (tests) : deux redirections sont comptées, sans vérifier leur destination.**
- **Où** : `tests/accueil-nouvel-hote.test.js:104` et `:144` vérifient seulement `navigations.length === 1`. Le banc n'enregistre pas l'URL (`tests/outils/banc-page.js:113`).
- **Constat** :
  - Un renvoi vers une autre page que `/pages/aujourdhui` passerait le test « déjà un logement ».
  - Pour la création, seul le texte du message prouve qu'on part vers la fiche.
- **Correction** : faire enregistrer l'URL par le banc (doubler `location.replace` et `location.href`), et vérifier `/pages/aujourdhui` et `/logements/b-1?relier=1`.

**6. Mineur, préexistant, non aggravé : un membre peut être envoyé sur l'accueil quand la liste de ses comptes ne répond pas.**
- **Où** : `components/auth-guard.js:270` et `shared/compte-courant.js:242`.
- **Constat** : en cas de panne de `mesComptes()`, `chargerContexte` retombe silencieusement sur `[{ user_id: moi }]`, sans aucun indicateur de panne. Pour un membre à l'étape 0, sur un appareil sans compte mémorisé, la garde calcule alors `membreAilleurs = false` et le redirige. Cela contredit « jamais dans le doute » de la spec §3.
- **Pourquoi ce n'est pas de la sécurité** : la logique est identique avant le lot. Il n'écrit que sa propre ligne et ne peut créer que sur son propre compte (garde serveur).
- **Correction** : exposer dans le contexte un indicateur qui dit si la liste est fiable, et ne rien forcer quand elle ne l'est pas.

**Remarque de détail.** `pages/biens.html:206-208` : l'état vide de l'ancienne page propose deux liens vers la même destination (« Connecter mon logement » et « ou ajouter un logement manuellement » via `/biens/nouveau`), sous un texte « Une fois votre PMS connecté ». La page n'est plus liée nulle part ; impact quasi nul.

**Non vérifié.** Un invité qui crée son compte depuis un lien d'invitation, puis valide son e-mail, arrive peut-être sur l'accueil du site avant d'avoir accepté l'invitation. La garde l'enverrait alors sur l'accueil d'un nouvel hôte, comme elle l'envoyait avant dans l'ancien assistant. Cela dépend de la configuration Supabase (Site URL et modèle d'e-mail), hors dépôt.

**Points vérifiés sans constat.**
- Le blob `agent-config` n'a plus d'appelant dans `pages/` ni `apps/` (dette 220 exacte).
- L'ancien `seedAlertConfig` ne manque pas : un mode absent vaut déjà `'test'` (`lib/cron-shared.js:134`, `lib/guestflow/brouillons-dus.js:442`).
- Rien ne lit `integration_requests` ni `pending_integration` côté code.
- Beds24 se relie toujours dans Réglages › Connexions (`shared/reglages-connexions.js`).
- La redirection `/pages/onboarding` fonctionne aussi pour `.html` : `cleanUrls` renvoie d'abord en 308 vers l'adresse sans extension.

### 4. Fichiers cités

**Dans la plage**
- `components/auth-guard.js`
- `components/onboarding-banner.js`
- `pages/logement-nouveau.html`
- `pages/logement.html`
- `shared/logement-fiche.js`
- `shared/logement-nouveau.js`
- `pages/biens.html`
- `vercel.json`
- `docs/specs/spec-accueil-nouvel-hote.md`
- `tests/accueil-nouvel-hote.test.js`
- `tests/accueil-rapide.test.js`
- `tests/logement-page-dom.test.js`
- `api/agent-config.js`
- `pages/onboarding.html` (supprimé ; lu à `1eab6ca3`)

**Lus hors plage, pour contexte**
- `shared/compte-courant.js`
- `shared/supabase.js`
- `shared/api-client.js`
- `api/channel-property.js`
- `lib/permissions.js`
- `lib/require-permission.js`
- `migrations/0000-schema-initial.sql`
- `migrations/2026-09-02-droits-lot1.sql`
- `pages/settings.html`
- `pages/invitation.html`
- `pages/login.html`
- `pages/messages.html`
- `shared/nav.js`
- `shared/reglages-connexions.js`
- `lib/cron-shared.js`
- `lib/guestflow/brouillons-dus.js`
- `tests/outils/banc-page.js`

### 5. Ce que j'ai exécuté

**Tests, depuis l'arbre**
- `accueil-nouvel-hote`, `accueil-rapide`, `app-android`, `pages-non-delegables`, `logement-page-dom`, `aide-reperes`, `notifications-reprise-listes`, `logement-nouveau-dom`, `app-android-renvois` : **377 verts, 0 rouge**.
- `creation-bien-titulaire` et `logement-nouveau-dom` : **38 verts, 0 rouge**.
- `masquage-hidden` et `i18n-*` : **45 verts, 0 rouge**.
- `aide-*`, `guide*`, `logements-page-dom`, `reglages-connexions` : **169 verts, 0 rouge**.
- `node scripts/i18n-check.js` : fr, en et es ont chacun 4032 clés, sans écart.

**Bancs hors arbre** (`/tmp/revue-accueil/`, liens symboliques vers l'arbre, banc copié de `logement-page-dom`)
- Fiche avec `?relier=1` :
  - sans `scrollIntoView`, elle passe en état d'erreur (constat 3) ;
  - avec `scrollIntoView` simulé, l'écran défile une fois sur deux chargements, le bouton est principal et reçoit le focus ;
  - pour un membre sans `reglages:write`, aucune invitation et aucun lien.
- jsdom : `scrollIntoView` n'existe pas ; `focus` sur un lien fonctionne.

**Comparaison** : l'ancien `pages/onboarding.html`, extrait à `1eab6ca3`, a été comparé à l'inventaire §4.

Aucune modification, aucun commit, aucun changement de branche dans l'arbre.

**À retenir pour la mémoire** : rien de nouveau sur Thierry ni sur ses préférences.

---

### Suites données

0 constat de sécurité : les constats se corrigent sans nouvelle review.

| # | constat | suite |
|---|---|---|
| 1 | inventaire §4 : téléphone | **corrigé** : la ligne dit « écarté (décision 1) ; un numéro d'alerte se saisit dans Réglages › Notifications » |
| 2 | `/pages/onboarding` redirigé sans `?bienvenue=1` | **corrigé** : `vercel.json` → `/logements/nouveau?bienvenue=1`. Test `app-android` |
| 3 | défilement et focus dans le `try` du rendu | **corrigé** : chacun dans son `try`. Fiche montée avec `?relier=1` dans `tests/logement-page-dom.test.js` (défilement unique, focus, défilement qui lève, sans paramètre, déjà relié, sans droit) |
| 4 | `enVol` lu avant sa déclaration | **corrigé** : déclaré avant `accueillir()`. Test d'ordre |
| 5 | redirections comptées sans destination | **corrigé** : option `suivreNavigations` du banc (`tests/outils/banc-page.js`), destinations vérifiées |
| 6 | préexistant : membre envoyé sur l'accueil sur panne de la liste des comptes | **non corrigé dans ce lot** (module partagé hors plage) : dette, numéro demandé au chef de file |
| — | remarque : `pages/biens.html`, état vide | sans suite (page plus liée) |
| — | non vérifié : invité qui valide son e-mail avant d'accepter l'invitation | comportement inchangé par le lot (l'ancien assistant le recevait de même) ; à essayer en recette si possible |

**Contre-épreuve** (`git archive bd369f1f`, tests et banc nouveaux copiés) :
rouges contre le code d'avant les correctifs — ordre de `enVol`, redirection de
l'ancienne adresse, fiche qui ne tombe plus en panne. Les tests de destination
et du défilement unique restent verts contre lui (comportement déjà juste ;
renforcement de la couverture).

## Relecture sur `cc68c589` — non tracée, non comptée

⚠ **CE N'EST PAS LE TEXTE DU RAPPORT.** Le rapport rendu par l'agent n'a pas
été conservé : il a été perdu à une reprise de la session du fil logements,
avant d'avoir été archivé. Cette trace reprend ce qui en a été relevé à sa
lecture — arbre, plage, verdict, mesures, constats — sans pouvoir le citer mot
pour mot. Archive du fil : `/home/claude/revues/revue-accueil-nouvel-hote-cc68c589.md`
(même contenu).

### Contenu relevé de la relecture sur `cc68c589`

- **Plage** : `1eab6ca38f3d0ac1435995a88063a661f6e7501e..cc68c589f0a71d3c21c49b2df19093be43afca83`
  (27 fichiers), `HEAD` lu : `cc68c589f0a71d3c21c49b2df19093be43afca83`. Le brief
  donnait un SHA complet de base erroné ; l'agent a résolu lui-même le vrai SHA
  de `1eab6ca3`, et c'est celui-ci qu'il a relu.
- **Fichiers nommés par les constats** : `components/onboarding-banner.js`,
  `pages/logement-nouveau.html`, `shared/logement-fiche.js`,
  `components/auth-guard.js`, `tests/accueil-rapide.test.js` — **tous dans la
  plage** (mesuré le 28 décembre 2026 contre `git diff --name-only` de la
  plage). Fichiers déclarés hors plage pour contexte : non conservés avec le
  rapport.
- **Constats de sécurité : 0.** Tests ciblés : 387 verts. Suite complète sur
  `cc68c589` : 11 850 / 11 850.

| # | constat | gravité | suite |
|---|---|---|---|
| 1 | plus aucun nouvel hôte n'atteint `onboarding_state.completed` : le bandeau d'abonnement des anciennes pages ne s'affiche plus pour eux | défaut | **décision de Thierry du 28 décembre 2026 : « ne plus le montrer »** ; code inchangé ; **dette 219** |
| 2 | la note d'accueil est attendue avant le premier affichage | mineur | **corrigé** : arrière-plan. Test « la page n'attend pas la note » |
| 3 | la note s'écrit quel que soit l'état du parcours | mineur | **corrigé** : `.eq('current_step', 0)`. Test |
| 4 | un hôte d'avant le lot, à l'étape 0 avec des logements, peut voir l'accueil une fois | mineur, préexistant | **corrigé** : accueil noté, retour à l'accueil du site, sauf création lancée. Tests (avec logement, lecture en échec) |
| 5 | l'invitation à relier s'affiche sur des canaux non lus | mineur | **corrigé** : `Array.isArray(fiche.canaux)`. Test |
| 6 | la garde sur la page d'accueil n'est tenue que par un test de source | mineur (tests) | **corrigé** : test d'exécution, sous les deux chemins |
| 7 | commentaires périmés et colonne `data` lue pour rien dans le bandeau | mineur | **corrigé** |

- **Correctifs** : `fe45fc633aa9eb2f551b63ab35dd41e08f2a474f`, sans nouvelle
  review (aucun constat de sécurité ; CLAUDE.md, « une review par commit »).
- **Contre-épreuve** (`git archive cc68c589`, nouveaux tests copiés) : rouges
  contre le commit relu — la note filtrée, l'hôte qui a déjà un logement, la
  page utilisable pendant la note, l'invitation sur canaux non lus. Le test de
  la garde (constat 6) reste vert contre `cc68c589`, le comportement y étant
  déjà juste : il rougit si l'exception de la garde est retirée (mesuré).
- **Suite après correctifs** : 11 854 / 11 854 à l'heure réelle ; 11 853 /
  11 854 à J+60, seul rouge §22.11 (dette 124).
