# Review du lot « dette 197 : les pages de renvoi notent l'application Android »

Registre : `docs/kb/dettes-v1.md`, ligne 197.

## Review 1 — 17 décembre 2026

- Arbre : `/home/claude/hs-d197` ; branche `pwa-dette-197-renvois` ;
  plage : `d40974f7922cb0119a29bbdba82df3d2c3dfb13f..47ef1ed26b718dd93537c8427fa401b34ab10cf7`
  (18 fichiers).
- Contrôle de l'arbre : la review dit avoir lu cet arbre et ce SHA ; chaque
  fichier cité comme lieu d'un constat est dans la plage
  (`tests/app-android-renvois.test.js`, `docs/kb/dettes-v1.md`). `index.html`,
  `apps/yield/prix.html` et `pages/biens-detail.html` sont cités « hors du
  diff ».
- **Aucun constat de sécurité ni bloquant** : ses constats se corrigent sans
  nouvelle review.

Copiée telle quelle :

> Arbre lu : `/home/claude/hs-d197`. Branche : `pwa-dette-197-renvois`. SHA de tête constaté : `47ef1ed26b718dd93537c8427fa401b34ab10cf7`. Plage relue : `d40974f7922cb0119a29bbdba82df3d2c3dfb13f..47ef1ed26b718dd93537c8427fa401b34ab10cf7` (un commit, 18 fichiers). Je n'ai modifié aucun fichier de l'arbre (`git status` : seul `node_modules` non suivi). Les contre-épreuves ont tourné dans des copies `git archive` sous `/tmp`, supprimées depuis.
>
> **Verdict : aucun défaut de sécurité ni bloquant dans le diff.** Quatre constats mineurs, deux durcissements optionnels, et un trou hors du diff à remonter.
>
> ## Constats
>
> **1. Mineur — `tests/app-android-renvois.test.js:57-63`, la découverte ne voit pas toutes les pages de renvoi.**
> - Le critère exige un corps vide **et** un `location.replace(` dans un script en ligne.
> - J'ai ajouté cinq pages de renvoi fictives sans la note : renvoi par `<meta refresh>` seul, par `location.href =`, par `window.location =`, page avec un texte « Redirection… » dans le corps, page sans balise `<body>`. Le fichier reste à 5/5 vert dans les cinq cas. Une page témoin avec `location.replace(` et un corps vide fait bien rougir les tests 2, 3 et 5.
> - Scénario : une page de renvoi ajoutée demain en HTML pur (meta seule) ou en `location.href` perd la note, et rien ne rougit. La ligne 197 du registre promet pourtant le contraire.
> - Correction : élargir le critère. Une page sans corps ou à corps vide, sans `nav.js`, et qui renvoie par `location.replace(`, `location.assign(`, `location.href =`, `location =`, ou par une `meta refresh` hors `<noscript>`. Sinon, réduire la promesse du registre.
>
> **2. Mineur — lignes 33-41 et 95-104, le test 2 ne compare que la page à la règle.**
> - Il vérifie que la page et `vientDeLApplication` sont d'accord sur `w.document.referrer`, sans valeur attendue et sans vérifier que jsdom a bien transmis le référent.
> - Aujourd'hui, le cas positif est bien atteint. J'ai vérifié que jsdom rend le référent `android-app://…` tel quel, et qu'une note qui accepte `com.hotesmart.apple` fait rougir le test 2.
> - Mais si une mise à jour de jsdom vidait les référents non-http, tous les cas deviendraient « faux = faux » et le test resterait vert sans rien prouver. `tests/app-android.test.js:131-136` se protège de ce cas, ce nouveau test non.
> - Correction : passer `REFERENTS` en paires `[ref, attendu]`, reprendre la liste de `app-android.test.js` (qui a en plus `com.hotesmart.ap/` et `https://com.hotesmart.app/`), et vérifier `w.document.referrer === ref` ainsi que `note === attendu`.
>
> **3. Mineur — `docs/kb/dettes-v1.md:206`, la ligne 197 du registre est inexacte sur quatre points.**
> - a) « avec le même texte que la règle de `shared/app-android.js` » est faux. Le texte n'est identique qu'entre les 15 pages. Avec `app-android.js`, c'est la même **règle**, vérifiée par exécution.
> - b) « une page de renvoi ajoutée demain est couverte » ne vaut que pour une page à `location.replace(` et corps vide (voir constat 1).
> - c) La liste « Hors de cette dette » oublie la page d'accueil publique `index.html` (fichier hors du diff, voir plus bas).
> - d) La question restée ouverte, « l'ouverture à froid par une notification (`clients.openWindow`) donne-t-elle le référent ? », est encore dans la 3e colonne d'une ligne désormais marquée SOLDÉE, donc elle risque d'être oubliée. Il faut écrire qu'elle reste ouverte, ou que le chef de file lui donne un numéro.
>
> **4. Mineur — lignes 118-122, le test 4 ne mesure pas ce que dit son titre.**
> - Il s'appelle « ne casse pas le renvoi », mais il vérifie seulement que la note ne lève pas d'erreur. La propriété est la bonne : j'ai retiré le `try` d'une page et le test 4 rougit. Le renvoi lui-même n'est pas observé.
> - *Optionnel* : écouter l'événement `jsdomError` « Not implemented: navigation » du `VirtualConsole` pour constater que le renvoi a bien été tenté.
>
> **5. Optionnel — ligne 61.** Le motif `[^"']*nav\.js` reconnaît aussi `sidenav.js` ou tout fichier dont le nom finit par `nav.js`, ce qui sortirait la page de la découverte. Ancrer sur `/shared/nav\.js`.
>
> ## Hors du diff, à remonter (même famille que la dette 197)
>
> - **`index.html` à la racine (la page d'accueil publique).** Ligne 76, elle fait un renvoi en JavaScript (`location.replace('/pages/aujourdhui'…)`) quand une session existe ou qu'un `#access_token` est présent. Elle ne charge pas `nav.js` et ne pose pas la note. Son propre commentaire (lignes 27-33) dit que les liens de confirmation d'inscription et de changement d'e-mail arrivent sur elle, faute de `redirectTo`.
> - Scénario : l'hôte, dans l'application, change son e-mail et touche le lien de confirmation. L'application s'ouvre sur `/`, la page renvoie vers l'accueil, la note est perdue. Ensuite, ≡ → Abonnement montre les offres et Stripe. Sans session, cette page montre aussi elle-même une section Tarifs.
> - C'est l'échéance que la dette s'était fixée : avant l'envoi de l'application à Google.
> - Exposition faible : `apps/yield/prix.html:662` fait un renvoi conditionnel (`?evenements=1`), sans `nav.js` ni note. `pages/biens-detail.html` n'est jamais servie, puisque `/biens/:id` est redirigée par `vercel.json`.
>
> ## Vérifié sans constat
>
> - **Ordre dans un vrai navigateur.** La note est un script classique dans `<head>`, avant le script de renvoi : elle s'exécute en premier. Une `meta refresh` à 0 seconde ne part qu'une fois la page entièrement chargée (norme HTML ; Chromium attend la fin du `load`). Elle ne peut donc pas passer avant les scripts, quelle que soit sa place : « meta compris » est une précaution, pas une nécessité. Sous `<noscript>`, aucune note n'est possible, ce qui n'est pas un cas d'application Android. `meta charset` reste en tête de page.
> - **Équivalence avec `shared/app-android.js`.** Égalité exacte, ou préfixe suivi de `/` : `com.hotesmart.apple` est refusé, un référent vide aussi. Un stockage refusé est rattrapé, la lecture de `sessionStorage` étant dans le `try`. `indexOf(...) === 0` équivaut à `startsWith`.
> - **Effets de bord.** La note est une fonction auto-exécutée, sans variable globale. Aucune politique de sécurité du contenu (CSP) sur le site : `vercel.json` n'en pose pas, seule `api/alertes-desinscription.js` en pose une sur sa propre réponse. Aucune requête ajoutée, pages toujours autonomes.
> - **Forme du diff.** 15 insertions identiques de 7 lignes, au même endroit, et rien d'autre de touché dans ces pages. Le compte « douze + trois = quinze » du registre est juste.
> - **`tests/reglages-connexions.test.js:452-455`.** Le changement est correct et nécessaire : sans lui, le premier script serait la note, la fonction ne trouverait pas `document`, aucun renvoi ne serait relevé, et le test rougirait. Il passe aussi sur le code d'avant. Ses seuls appelants sont `connexions` et `paiements`.
> - **Contre-épreuves sur copie hors de l'arbre.**
>
>   | Ce que j'ai fait | Tests rouges |
>   |---|---|
>   | Nouveau test lancé contre `d40974f` | 2, 3, 5 |
>   | Note retirée d'une page | 2, 3, 5 |
>   | Note qui accepte `com.hotesmart.apple` | 2, 5 |
>   | Note placée après le renvoi | 3 |
>   | `try` retiré de la note | 4, 5 |
>
> - **Tests lancés sur la tête de branche.** Les 4 fichiers demandés : 88/88. Les 19 autres fichiers de tests qui lisent ces 15 pages : 556/556 ; aucun ne prend le premier `<script>` de ces pages. **La suite complète n'a pas été mesurée** : coupée par mon délai à 580 s.

## Suite donnée (sans nouvelle review)

- **Constat 1** : la découverte reconnaît aussi `location.assign(`,
  `location.href =`, `location =` et la meta refresh hors `<noscript>`, et
  une page sans `<body>`. Elle trouve les mêmes seize pages aujourd'hui.
- **Constat 2** : `REFERENTS` en paires `[ref, attendu]`, liste de
  `app-android.test.js` ; le référent transmis par jsdom est vérifié.
- **Constat 3** : ligne 197 réécrite (texte identique entre les pages, même
  règle que `app-android.js` ; promesse ramenée à ce que le test couvre ;
  `index.html` ; deux points restés ouverts, remis au chef de file).
- **Constat 4** : le titre du test dit ce qu'il mesure.
- **Constat 5** : ancré sur `/shared/nav.js`.
- **Hors du diff, `index.html`** : la sonde de la page d'accueil note
  l'application en tête, avant tout renvoi ; un test l'exécute référent par
  référent. `apps/yield/prix.html` et les pages d'entrée à contenu restent
  hors de ce lot, inscrits au registre comme points ouverts.
