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
| 6 | préexistant : membre envoyé sur l'accueil sur panne de la liste des comptes | **non corrigé dans ce lot** (module partagé hors plage) : **dette 221** |
| — | remarque : `pages/biens.html`, état vide | sans suite (page plus liée) |
| — | non vérifié : invité qui valide son e-mail avant d'accepter l'invitation | comportement inchangé par le lot (l'ancien assistant le recevait de même) ; à essayer en recette si possible |

**Contre-épreuve** (`git archive bd369f1f`, tests et banc nouveaux copiés) :
rouges contre le code d'avant les correctifs — ordre de `enVol`, redirection de
l'ancienne adresse, fiche qui ne tombe plus en panne. Les tests de destination
et du défilement unique restent verts contre lui (comportement déjà juste ;
renforcement de la couverture).

## Review 3 — correctif de recette (2e review comptée, la dernière)

- **Plage** : `fb7631c240dcbf81a9b2709bcdccf3fb3fc02f7f..e4db2e132e3cea775e3697ece35ef25c936440fe`
  (le correctif né de la recette du 29 décembre 2026 : l'accueil noté au choix
  de l'hôte).
- **Rapport recopié MOT POUR MOT** ci-dessous (seuls les niveaux de titres sont
  décalés d'un cran).

---

**Relecture du correctif « accueil noté au choix de l'hôte » (e4db2e13)**

### 1. En-tête (établi par commandes)
- Arbre lu : `/home/claude/hotesmart-accueil` (`git rev-parse --show-toplevel`)
- Branche lue : `accueil-nouvel-hote`
- HEAD lu : `e4db2e132e3cea775e3697ece35ef25c936440fe`. C'est le SHA attendu.
- Plage relue : `fb7631c240dcbf81a9b2709bcdccf3fb3fc02f7f..e4db2e132e3cea775e3697ece35ef25c936440fe`. Un commit, 3 fichiers : `docs/specs/spec-accueil-nouvel-hote.md`, `pages/logement-nouveau.html`, `tests/accueil-nouvel-hote.test.js`.
- L'arbre est intact après la relecture : `git status --short` ne montre que `?? node_modules`, déjà là avant.

### 2. Verdict
**0 constat de sécurité, 1 défaut (un test), 5 mineurs.**

Le code fait ce qu'il annonce. Aucun chemin ne bloque l'hôte : la note ne peut pas échouer en exception (erreurs attrapées à l'intérieur), et elle est bornée à 1,5 s (`Promise.race`). Aucune boucle sur un même navigateur : la marque `hs_ob_forced_<id>` est posée par la garde avant le renvoi, et la déconnexion ne l'efface pas. `purgerCachesLocaux` n'efface que `hs.ecran.*`, le compte courant et l'abonnement aux notifications.

### 3. Constats

**1. DÉFAUT (test) — le premier affichage n'est plus protégé contre l'attente de la lecture des logements (constat 2 de la review du lot)**
- **Où :** `tests/accueil-nouvel-hote.test.js:142-147`, et la suppression de l'ancien test « la page n attend pas la note pour être utilisable ».
- **Pourquoi :** l'ancien test tenait cette garantie parce que la note et la lecture de `properties` partaient ensemble (`Promise.all`). Désormais, la note n'est plus sur le chemin de l'affichage. L'assertion « la page est utilisable » avec `noteEnSuspens` passe donc quoi qu'il arrive.
- **Mesure, sur le code d'après :** j'ai fait masquer « Chargement… » seulement après la lecture des logements (dans `accueillir`, avec `if (!BIENVENUE)` sur la ligne 424). Résultat : **15/15 verts**.
- **Même mutation sur le code et les tests d'avant :** **1 rouge**, l'ancien test 7.
- **Scénario :** un futur `await accueillir()` ou un déplacement du masquage ferait attendre l'hôte, sur réseau lent, la réponse de `properties`. Aucun test ne le verrait.
  - Un `await accueillir()` littéral n'est attrapé que par hasard : le test 9 cherche la chaîne `\n  accueillir()`.
- **Correction :** ajouter une option `biensEnSuspens` (`properties: () => new Promise(() => {})`) et un test qui vérifie trois choses pendant que la lecture pend : `chargement` est masqué, le formulaire est visible, et « Plus tard » part vers `/pages/aujourdhui`.

**2. MINEUR (tests) — trois assertions ne mesurent pas ce qu'elles annoncent**
- **(a) Le départ n'attend pas forcément la réponse de la note.** C'est pourtant la raison d'être du `await` : une navigation immédiate peut couper l'UPDATE en vol.
  - Mutation « Plus tard sans `await` » : 15/15 verts.
  - Mutation « création sans `await noter` » : 15/15 verts.
  - Le test 4a vérifie la destination à 1 800 ms, jamais son absence avant.
  - Correction : une note qui répond en 300 ms ; aucune destination à 100 ms, une destination après. Avec `noteEnSuspens` : rien à 1 000 ms, départ à 1 800 ms.
- **(b) « sans `?bienvenue=1` … ni note » (ligne 121)** ne vérifie l'absence de note qu'avant la création. Mutation « toute création note » : 15/15 verts. Il faut répéter l'assertion après `remplirEtCreer`.
- **(c) « rien n est écrit pour lui » pour un membre (ligne 159)** est devenu creux : l'affichage ne note plus rien pour personne. La protection réelle reste l'assertion `bienvenue.hidden`.

**3. MINEUR — clic du milieu ou « ouvrir dans un nouvel onglet » : la note n'est pas tentée ; Ctrl/Cmd+clic est détourné**
- **Où :** `pages/logement-nouveau.html:398-402`.
- **Clic du milieu :** il déclenche `auxclick`, pas `click`. Même chose pour le menu contextuel et l'appui long au téléphone. Le nouvel onglet ouvre `/pages/aujourdhui` sans note.
- **Conséquence bornée :** l'onglet d'origine reste sur l'accueil, et l'accueil revient une fois sur chaque autre navigateur. Si l'hôte est arrivé par l'ancienne adresse `/pages/onboarding` (pas de marque locale), le nouvel onglet est renvoyé une fois sur l'accueil.
- **Ctrl/Cmd/Maj+clic :** `preventDefault` annule l'ouverture dans un nouvel onglet et navigue dans l'onglet courant.
- **Correction :** si `e.button !== 0 || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey`, appeler `noterAccueil()` sans `preventDefault` ni navigation (la page reste ouverte, la requête aboutit). Ajouter un écouteur `auxclick` (`button === 1`) qui appelle `noterAccueil()`.

**4. MINEUR (existait déjà, non aggravé) — « Plus tard » pendant une création n'est pas ignoré**
- **Où :** `pages/logement-nouveau.html:398-402`.
- **Scénario :** l'hôte clique « Créer ». Pendant l'appel au serveur, ou pendant les 1,2 s de confirmation, il touche « Plus tard ». La note répond vite et la page part vers `/pages/aujourdhui`. Le logement est créé, mais l'hôte ne voit jamais sa fiche ouverte sur « Relier ».
- Avant le correctif, le lien partait aussi tout de suite.
- **Correction :** `e.preventDefault(); if (enVol) return` en tête du gestionnaire. La création note et navigue elle-même, et un échec remet `enVol` à `false`.

**5. MINEUR — une création faite hors `?bienvenue=1` ne note pas**
- **Où :** `pages/logement-nouveau.html:493`.
- **Scénario :** l'hôte quitte l'accueil par « Retour » ou « Annuler » vers `/logements`. Il clique « Ajouter » sur la liste vide (`/logements/nouveau`, sans paramètre) et crée son logement : rien n'est noté. Sur le navigateur suivant, l'accueil s'affiche le temps de la lecture, puis de la note (jusqu'à 1,5 s, désormais l'une après l'autre), puis l'hôte est renvoyé.
- La phrase de la spec « tant que l'hôte n'a ni appuyé sur « Plus tard » ni créé de logement » n'est donc vraie qu'au prix de ce passage éclair.
- **Correction :** noter à toute création par le titulaire. Le filtre `current_step = 0` rend la note sans risque et sans effet si elle est répétée. Il faudrait alors adapter le test 2.

**6. MINEUR (exactitude de la spec et des commentaires)**
- **Spec ligne 26, décision 6 :** elle dit « une fois sur chaque appareil », mais le §3 (l. 51) et le code disent « une fois par navigateur ». La vérité est par navigateur : une fenêtre privée, la PWA iOS et l'appli Android comptent chacune à part. En navigation privée, l'accueil revient à chaque nouvelle session tant que l'hôte n'a pas choisi.
  - Quitter par « Retour », « Annuler », le logo ou la barre de navigation ne compte pas comme un choix. À dire à Thierry.
- **Spec lignes 70-71 (hors diff, déjà présent avant) :** « Son adresse redirige vers `/logements/nouveau` ». Or `vercel.json:302-303` redirige vers `/logements/nouveau?bienvenue=1`. De plus, cette entrée ne pose pas la marque locale : par ce chemin, l'accueil peut s'afficher deux fois sur le même navigateur.
- **Spec lignes 116-119, budget :** la branche « déjà un logement » écrit à l'affichage, pas au choix de l'hôte. Et la lecture se refait aussi à chaque rechargement ou retour arrière.
- **`components/auth-guard.js:311-314` (hors plage) :** le commentaire dit encore « la page d'accueil passe `current_step` a 1 des qu'elle s'affiche ». C'est devenu faux : c'est maintenant la marque locale qui empêche le renvoi tant que l'hôte n'a pas choisi.
- **Deux autres commentaires périmés :**
  - `pages/logement-nouveau.html:147-150` : « y envoie, UNE fois ».
  - `tests/accueil-nouvel-hote.test.js:11-12` : « la note « accueil montré » ».

**Vérifié sans constat :**
- **Écritures :** elles ne visent que la ligne de la personne connectée (`.eq('user_id', user.id).eq('current_step', 0)`, avec `user` issu de `getUser()`). La page est réservée au compte propre (`exigerCompteProprePage`). La politique RLS est `can_write(user_id,'reglages')`. La lecture de `properties` est filtrée sur `user.id`.
- **Membre délégué :** inchangé (`BIENVENUE` exige `estTitulaire()`, et la garde exclut `membreAilleurs`).
- **Compte d'avant le lot avec un logement :** inchangé (noté puis renvoyé).
- **Compte d'avant le lot à l'étape 0 sans logement :** il voit maintenant l'accueil une fois par navigateur jusqu'à son choix. C'est la conséquence directe de la décision 6, pas un écart du code.
- **Double clic :** deux UPDATE, le second sans effet, et la même destination.
- **Octets annoncés :** 26 706 octets, 9 553 en gzip, conformes.

### 4. Fichiers cités
- **Dans la plage :** `pages/logement-nouveau.html`, `tests/accueil-nouvel-hote.test.js`, `docs/specs/spec-accueil-nouvel-hote.md`.
- **Lus hors plage, pour contexte :** `components/auth-guard.js`, `tests/outils/banc-page.js`, `shared/supabase.js`, `shared/cache-ecran.js`, `shared/compte-courant.js`, `vercel.json`, `migrations/2026-09-02-droits-lot1.sql`, `pages/guide.html`.

### 5. Ce que j'ai exécuté
- `node --test tests/accueil-nouvel-hote.test.js` dans l'arbre : **15/15**. À horloge décalée J+60 : **15/15**.
- Les 11 fichiers de tests voisins (`accueil-rapide`, `aide-regles`, `aide-reperes`, `app-android`, `bascule-logements-v5`, `logement-nouveau-dom`, `logement-page-dom`, `logements-liste-dom`, `notifications-reprise-listes`, `pages-non-delegables`, `masquage-hidden`) : **445/445**.
- **Contre-épreuves**, sur des copies `git archive` dans `/tmp/revue-accueil-3/`, jamais dans l'arbre :

| copie | ce qui change | résultat |
|---|---|---|
| avant | page d'avant, tests d'après | 5 rouges (1, 3, 4, 6, 9), chacun pour la bonne raison ; le 9 parce que `DELAI_NOTE` est absent |
| mut1 | `await accueillir()` | 1 rouge, seulement le test textuel 9 |
| mut2 | la création ne note plus | 1 rouge (test 1) |
| mut3 | « déjà un logement » ne note plus | 1 rouge (test 7) |
| mut4 | « Plus tard » part sans attendre la note | 0 rouge |
| mut5 | la création part sans attendre la note | 0 rouge |
| mut6 | « Chargement… » attend la lecture des logements | 0 rouge |
| mut6-avant | même mutation, code et tests d'avant | 1 rouge (l'ancien test 7) |
| mut7 | toute création note | 0 rouge |

- **Non vérifié en vrai navigateur :** le comportement du clic du milieu (`auxclick`) et la coupure d'un fetch en vol au départ de la page. Je les tiens du comportement connu des navigateurs, sans mesure ici.

---

### Suites données

0 constat de sécurité : corrigés sans nouvelle review (et c'était la dernière
review comptée du lot).

| # | constat | suite |
|---|---|---|
| 1 | le premier affichage n'est plus protégé contre l'attente de la lecture des logements | **corrigé (test)** : option `biensEnSuspens`, test « le premier affichage n'attend pas la lecture des logements » (chargement masqué, formulaire visible, « Plus tard » part) |
| 2a | le départ n'attend pas forcément la note | **corrigé (tests)** : note qui répond en 300 ms (rien à 100 ms, départ après) ; note sans réponse (rien à 1 s, départ à 1,8 s ; création : rien à 1,3 s, départ après) |
| 2b | « sans `?bienvenue=1` … ni note » ne vérifiait qu'avant la création | **corrigé** avec le constat 5 : le test vérifie la note après la création |
| 2c | « rien n'est écrit pour lui » (membre) devenu creux | **corrigé (test)** : les vraies protections assertées (refus affiché, formulaire masqué, aucune lecture) |
| 3 | clic modifié détourné, clic du milieu sans note | **corrigé** : clic modifié → note, ouverture non détournée ; `auxclick` (bouton du milieu) → note. Test |
| 4 | « Plus tard » pendant une création | **corrigé** : ignoré pendant une création. Test |
| 5 | création hors `?bienvenue=1` sans note | **corrigé** : toute création par le titulaire note (sans effet hors étape 0). Test |
| 6 | spec et commentaires | **corrigé** : « une fois par navigateur » (décision 6, §3), redirection `?bienvenue=1` et marque locale, budget, commentaire de la garde, de la page et du test |

**Contre-épreuve** (`git archive e4db2e13`, tests nouveaux copiés) : rouges —
constats 3, 4, 5. **Mutations** sur une copie de la tête : « Plus tard » sans
attendre la note → 2 rouges ; création sans attendre la note → 1 rouge ;
« Chargement… » après la lecture des logements → 1 rouge.

**À dire à Thierry** (constat 6) : quitter l'accueil par « Retour »,
« Annuler », le logo ou la barre de navigation n'est pas un choix — l'accueil
reviendra une fois sur le navigateur suivant.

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
