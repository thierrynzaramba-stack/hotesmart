# Review du lot « Accueil : membre sans droit Ménages » (branche `aujourdhui-sans-droit-menages`)

Lot qui ne touche ni l'envoi au voyageur ni le serveur : une review. Aucun
constat de sécurité : le défaut (dans le test) et les mineurs sont corrigés
sans nouvelle review (CLAUDE.md, « une review par commit »). Le rapport est
recopié ici mot pour mot.

## Review 1 — reçue le 17 décembre 2026

- Lancée sur : `/home/claude/hotesmart`, branche `aujourdhui-sans-droit-menages`,
  plage `e023db24a3fedc92b5b121bd7c49da2b9635a0bd..92fde4a0dcb849d2b05e654edb514c3b70bead44`.
- Contrôle d'arbre : arbre, branche, HEAD et plage déclarés = ceux du brief.
- Contrôle des fichiers cités : les six fichiers du diff ; les autres sont
  annoncés par la review comme lus hors du diff, sans constat sur eux.

### Rapport

#### Ce que j'ai relu
- Arbre : `/home/claude/hotesmart`, branche `aujourdhui-sans-droit-menages`, HEAD `92fde4a0dcb849d2b05e654edb514c3b70bead44`.
- Plage : `e023db24a3fedc92b5b121bd7c49da2b9635a0bd..92fde4a0…`, soit 1 commit et 6 fichiers : `docs/kb/aujourdhui.md`, `pages/aujourdhui.html`, `shared/i18n/{fr,en,es}.json`, `tests/aujourdhui-sans-droit-menages.test.js`.
- Lus hors du diff, pour vérification seulement : `shared/compte-courant.js`, `lib/require-permission.js`, `api/menages.js`, `api/ecran/aujourdhui.js`, `shared/aujourdhui.js`, `shared/cache-ecran.js`, `tests/accueil-rapide.test.js`, `tests/i18n-version.test.js`, `REVIEW.md`, `lib/cron-arrival-code.js`, `lib/alert-notify.js`, `lib/cron-classify.js`, `migrations/0000-schema-initial.sql`.
- L'arbre n'a pas bougé : `git status` vide avant et après. Les mutations ont été faites dans `/tmp`, hors de l'arbre.

**En bref :** aucun constat de sécurité, un défaut dans le test (le vrai `appel()` n'est jamais exécuté), et cinq mineurs.

#### Sécurité
Aucun constat.

#### Défaut

**D1 — Le test ne passe jamais par le vrai `appel()`, donc la moitié 403 du lot n'est pas gardée (règle 22)**
- `tests/aujourdhui-sans-droit-menages.test.js:44` remplace `appel` par un faux qui lève déjà une erreur avec `.status`. Le test affirme donc le contrat d'`appel()` au lieu de l'exécuter.
- Mutations faites sur `pages/aujourdhui.html`, les 7 tests restent verts :
  - **M4** : `appel()` ne pose plus `e.status` (ligne 795). En production, un 403 réaffiche « Lecture impossible ».
  - **M5** : `appel()` traite le 403 comme le 401 (ligne 794). En production, un membre sans droit Ménages est **déconnecté** (`signOut`).
- **Correctif proposé** : faire passer le test par la vraie chaîne `appel` → `chargerReservations` → `renderEvenements`, avec un faux `fetch` qui rend le statut. Deux façons :
  - extraire aussi `appel` et `refermerLaSession` de la page ;
  - ou ajouter `chargerReservations` à la liste rendue par le banc existant (`tests/accueil-rapide.test.js:652`) et utiliser son `options.statut = 403`.
- Contre-essai écrit et passé : `/tmp/revue-sdm-outils/appel-reel.test.js`, lancé avec `PAGE=<page> NODE_PATH=<dépôt>/node_modules node --test …`.
  - Sur la page du lot : 4/4 verts.
  - Contre M4, M5 et le code d'avant : il rougit.
  - Contre M6 : il rougit aussi.

#### Mineurs

**m1 — Des droits illisibles s'affichent désormais comme un refus**
- Ligne concernée : `pages/aujourdhui.html:1116`, qui s'appuie sur `shared/compte-courant.js:297-309` (hors diff).
- Si la lecture `profiles` ou `profile_permissions` échoue, Supabase rend une erreur sans lever d'exception. Le module retombe alors sur `AUCUN_DROIT`, donc `peutLire('menages')` répond faux.
- Scénario : un membre qui a le droit Ménages, pendant une panne passagère, lit « Vous n’avez pas accès… ». Avant le lot, il lisait « Lecture impossible, rechargez la page », ce qui était exact. Le chemin est rare, sans fuite, et cohérent avec le reste de la page, qui masque aussi ses blocs dans ce cas.
- **Correctif possible, sans appel ajouté** : au rendu, ne dire « pas d'accès » que si le serveur l'a dit, c'est-à-dire `etat.ecran.refuses.includes('menages')`. C'est la règle que la page applique déjà aux avis (commentaire de `chargerDerniersAvis`, l.1282). Sinon, garder `unavailable`. On peut aussi accepter le cas et l'écrire au KB.

**m2 — Le test 3 ne couvre ni le 401 ni le 404**
- La boucle de la ligne 73 ne teste que 500, 503 et 0.
- Mutation **M6** (« tout 4xx est un refus ») : reste verte.
- Correctif : ajouter 401 et 404 à la boucle. Le 401 n'a de sens qu'avec le vrai `appel()` (voir D1).

**m3 — Le test 6 vérifie une forme de code, pas un comportement**
- Ligne 108 : une expression régulière sur la déclaration de l'état initial.
- La valeur initiale n'a aucun effet : chaque chemin qui pose `menagesOk = false` pose aussi `menagesSansDroit`. La mutation **M7** (déclaration retirée) ne change aucun rendu et ne rougit que ce test.
- Correctif : le retirer.

**m4 — Le test 5 parle de « rechargement », mais ce chemin n'existe pas en production**
- Ligne 85. `chargerReservations` n'est appelée qu'une fois (l.3487), et un rechargement reconstruit le module.
- Le test garde utilement M1, M2 et M3, mais pour une éventuelle actualisation sur place. Seul le libellé est à corriger.

**m5 — Les textes anglais et espagnol ne sont vérifiés qu'en présence**
- Ligne 111 : le test vérifie qu'ils existent et diffèrent de `today.unavailable`, sans regarder leur contenu.
- Mutations restées vertes :
  - **M9** : texte anglais remplacé par la clé elle-même.
  - **M10** : texte espagnol remplacé par celui de `messages.no_access`.
- Les autres tests comparent `[clé]`, pas le texte rendu (deuxième moitié de la règle 22). Le risque reste faible : le texte français est vérifié au mot près, et la clé utilisée est vérifiée par les tests 1 et 2.

#### Hors périmètre (question 2, signalé seulement)

**H1 — « À valider » et le badge Messages peuvent sous-compter pour un membre `messages: read` / `menages: none`**
- Cause : la même lecture. Sans le droit Ménages, `etat.bookings` reste vide, donc `tachesOuvertes` (`shared/aujourdhui.js:140-143`) ne garde une tâche que par `t.departure`.
- Or plusieurs tâches sont insérées **sans** `departure` :
  - la tâche « Code d'accès généré… à transmettre manuellement » (`lib/cron-arrival-code.js:878`) ;
  - le code d'arrivée à valider (`:982`) ;
  - les alertes (`lib/alert-notify.js:170`, `:391`).
- Je ne vois pas de trigger qui remplirait cette colonne dans le schéma initial. Ces tâches disparaîtraient donc de l'accueil de ce membre, avec possiblement « Rien à valider » affiché.
- Je n'ai pas mesuré sur des données réelles. Ce défaut existait avant le lot et le lot n'y touche pas.

Rien d'autre : ni le titre, ni les compteurs, ni le cache ne dépendent de cette lecture (détail ci-dessous).

#### Vérifié sans constat

**Question 1 — correction**
- Les deux chemins qui mènent à `menagesOk = false` posent bien le drapeau : la ligne 1116 le met à vrai ; le `catch` des lignes 1129-1132 le recalcule à chaque erreur.
- Le chemin de succès ne remet pas le drapeau à faux, mais le rendu ne le lit pas quand `menagesOk` est vrai.
- Rien ne peut rester collé d'un chargement à l'autre :
  - l'état `etat` est neuf à chaque chargement, et la fonction n'est appelée qu'une fois ;
  - `basculerVers` recharge la page (`shared/compte-courant.js:431`) ;
  - l'entrée et la sortie de la lecture admin naviguent ;
  - `CacheEcran` ne porte ni ce drapeau ni le bloc ;
  - `renderEvenements` n'est pas appelé sur le chemin du cache (l.3452).
- Non testé : la page n'a aucun gestionnaire `pageshow`. Le cache de navigation arrière du navigateur pourrait restaurer une page ancienne, mais c'est commun à tous les blocs et antérieur au lot.
- Comportement d'`appel()`, mesuré par le contre-essai :

| Cas | Ce que `appel()` fait | Message affiché |
|---|---|---|
| 403 | lève une erreur avec `status = 403` | « Vous n’avez pas accès… », sans déconnexion |
| 401 | appelle `refermerLaSession`, qui déconnecte, puis lève un 401 | « Lecture impossible » le temps de la redirection |
| Session nulle et panne réseau | lève `status = 0`, la session est gardée | « Lecture impossible » |
| `fetch` qui lève | erreur sans statut | « Lecture impossible » |
| 404, 500, 503 | lève avec le statut | « Lecture impossible » |

- Sur `GET /api/menages`, un 403 ne vient que de `requirePermission` (`lib/require-permission.js:541-544`, `610-613`). Toutes ses variantes sont de vrais refus, y compris un compte révoqué.
- Lecture admin du fondateur : `peutLire` répond vrai, la page fait l'appel et le serveur accorde la lecture. Si l'e-mail fondateur ne correspond pas, le 403 donne le message d'accès, ce qui est exact ; un 503 donne « Lecture impossible ».

**Question 2 — autres affichages**
- Le titre ne dépend de rien.
- Le compteur Ménages de « Fait pour vous » vaut `null` sans le droit, et la tuile est masquée (`api/ecran/aujourdhui.js:970-971`).
- La clé `today.unavailable` n'est utilisée qu'à la ligne 1078.

**Question 3 — tests (règle 19)**
- Contre le code d'avant (`e023db24`), 5 tests sur 7 rougissent, pour la raison attendue : le texte rendu, pas un nom absent.
- Les tests 3 et 4 restent verts : ce sont des tests de non-régression. Le test 3 rougit contre M1 (« toute erreur est un refus »).
- Mutations détectées : M1 (tests 3 et 5), M2 (test 5), M3 (tests 1 et 5), M8 (tests 1, 2, 3 et 5), M11 (test 2).
- Mutations restées vertes : M4, M5, M6, M9, M10.

**Question 4 — i18n**
- `node scripts/i18n-check.js` : 3134 clés dans chacune des trois langues, aucune erreur.
- Les textes suivent la forme de `cal.no_access` : apostrophe typographique, « de ce compte », pas de point final, vouvoiement « tiene » en espagnol, comme `cal` et `messages`.
- Aucune version à monter : l'empreinte des dictionnaires est calculée au déploiement (`tests/i18n-version.test.js`).

**Question 5 — sécurité**
- Aucun fichier `api/` ou `lib/` dans le diff.
- Aucun appel ajouté : le test 1 vérifie qu'il n'y a aucun appel sans le droit.
- La nouvelle branche n'affiche aucune donnée.
- La garde serveur est inchangée (`api/menages.js:104-106`).

**Suites lancées dans l'arbre**
- Nouveau fichier : 7/7.
- `accueil-rapide`, `aujourdhui`, `aujourdhui-info-bulles`, `masquage-hidden` : 225/225.
- `i18n-*`, `nav-i18n-cles`, `cache-ecran`, `ecran-aujourdhui-isolation` : 104/104.

**KB** : la ligne ajoutée dans `docs/kb/aujourdhui.md` est exacte.

#### Fichiers
- Contre-essai réutilisable : `/tmp/revue-sdm-outils/appel-reel.test.js`
- Script des mutations : `/tmp/revue-sdm-outils/muter.js` (il attend les copies `/tmp/revue-sdm/apres`, que j'ai supprimées après usage).
- Rien de nouveau à mémoriser. Aucun fait de ce rapport ne vient de la mémoire.

### Suite donnée (sans nouvelle review)

- D1 : le test exécute maintenant la vraie chaîne `appel` → `refermerLaSession`
  → `chargerReservations` → `renderEvenements`, avec un faux `fetch` qui rend
  un statut. Mutants M4 (statut non posé) et M5 (403 traité comme 401) : rouges.
- m1 : corrigé dans la page, comme proposé — le refus se lit chez le serveur
  (403 de `/api/menages`, ou `menages` dans `refuses` de l'appel d'écran),
  jamais dans le seul `peutLire` du navigateur. Des droits illisibles donnent
  « Lecture impossible », testé ; KB mise à jour.
- m2 : 401 et 404 couverts (le 401 referme la session). Mutant M6 : rouge.
- m3 : test de forme retiré.
- m4 : sans objet après m1 (le test d'actualisation est remplacé par les cas
  « droits illisibles » et « appel d'écran absent »).
- m5 : textes en, es et fr vérifiés au mot près ; le rendu passe par le vrai
  dictionnaire français.
- H1 : hors périmètre, signalé à Thierry (défaut antérieur au lot, non mesuré).
