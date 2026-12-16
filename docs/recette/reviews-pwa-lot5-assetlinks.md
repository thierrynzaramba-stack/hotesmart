# Reviews du lot « /.well-known/assetlinks.json » (PWA lot 5)

Motif du lot : relier l'application Android du Play Store (`com.hotesmart.app`)
au site, pour qu'elle s'ouvre en plein écran (Digital Asset Links).
KB : `docs/kb/pwa.md` §14.

## Review 1 — 16 décembre 2026

- Arbre : `/home/claude/hs-assetlinks` ; branche `pwa-lot-5-assetlinks` ;
  plage : `d2deb7049aec36c4bb9aca47941616876d67968d..397182c1fe05b82e06f17cfb6a76732c816c08ae`
  (5 fichiers).
- Contrôle de l'arbre : la review dit avoir lu cet arbre et ce SHA ; chaque
  fichier cité comme lieu d'un constat est dans la plage (`docs/kb/pwa.md`,
  `lib/pwa.js`, `api/pwa.js`, `tests/pwa-assetlinks.test.js`). La spec du
  lot 5 et la dette 197 sont citées « hors du diff ».
- **Un constat de sécurité (constat 1)**, dans une procédure écrite de la KB,
  pas dans le code : il se corrige, puis les correctifs passent UNE review de
  plus (règle « une review par commit »).

Copiée telle quelle :

> Arbre lu : `/home/claude/hs-assetlinks`, branche `pwa-lot-5-assetlinks`, tête `397182c1fe05b82e06f17cfb6a76732c816c08ae`. J'ai relu la plage `d2deb7049aec36c4bb9aca47941616876d67968d..397182c1fe05b82e06f17cfb6a76732c816c08ae`, un seul commit, sur les cinq fichiers annoncés. Je n'ai rien modifié, rien commité, rien poussé.
>
> **Verdict : aucun défaut bloquant.** Un seul constat touche à la sécurité, et c'est une phrase de la KB, pas le code (constat 1).
>
> ## Ce que j'ai mesuré
>
> - **Les trois fichiers de test** : 26 verts, 0 rouge.
> - **Contre-épreuve** : la base `d2deb704` extraite par `git archive` hors de l'arbre, avec le test neuf. Les 4 tests rougissent.
> - **Mutations** :
>   - retirer le `.slice()` : le test 3 rougit ;
>   - passer le `Content-Type` en `text/plain` : le test 1 rougit.
> - **Routage**, compilé avec `@vercel/routing-utils` 6, installé dans `/tmp` hors du dépôt :
>   - la règle de `vercel.json` devient `^/\.well-known/assetlinks\.json$`, placée après l'étape « filesystem ». Le point du début est bien traité comme un caractère ordinaire ;
>   - sur `www`, seule la réécriture vers `/api/pwa?f=assetlinks` correspond ;
>   - la redirection 308 placée avant ne vaut que pour l'hôte `hotesmart.vercel.app` ;
>   - `cleanUrls` ne touche que `.html`, la règle du slash final ne touche que les chemins qui finissent par `/`, et aucune règle `headers` ne vise ce chemin.
> - **Format Digital Asset Links** : conforme (relation `handle_all_urls`, cible `android_app`, empreintes en majuscules séparées par `:`, réponse 200).
>   - Je n'ai trouvé aucune raison de refus liée au `; charset=utf-8`, mais je ne l'ai pas vérifié en réel.
>   - L'empreinte post-quantique en plus est sans danger : Chrome cherche une empreinte qui correspond, une empreinte de trop n'empêche rien.
> - **Cache** : pas de constat. Le navigateur revalide toujours (`max-age=0`), et le cache Vercel est vidé à chaque déploiement. Or changer une clé oblige à modifier le code, donc à redéployer. Seule réserve : un retour en arrière vers un ancien déploiement servirait les anciennes empreintes.
> - **Production** : impossible à interroger, le proxy de cette session refuse `www.hotesmart.com`.
>
> ## Constats
>
> **1. `docs/kb/pwa.md:3541-3544` — sécurité (procédure écrite, aucun code en cause).**
> - La KB dit d'AJOUTER les nouvelles empreintes « si la clé d'importation est réinitialisée », parce qu'« une application déjà installée peut encore porter l'ancienne ».
> - C'est juste pour un changement de la clé de signature Google. C'est faux pour la clé d'importation : seuls les APK de test installés à la main la portent, et on la réinitialise d'habitude parce qu'elle est perdue ou volée.
> - Scénario : la clé fuit, Thierry la fait réinitialiser et suit la KB. L'ancienne empreinte reste dans le fichier. Un APK `com.hotesmart.app` signé par le voleur et installé à la main reste alors reconnu pour `www.hotesmart.com`. Il peut s'afficher en plein écran et capter les liens `www` reçus par e-mail ou SMS (invitations, réinitialisation de mot de passe), puisque l'application générée par Bubblewrap déclare des liens vérifiés (`autoVerify`).
> - Correction : séparer les deux cas. Clé de signature changée : ajouter la nouvelle empreinte. Clé d'importation réinitialisée : remplacer l'ancienne empreinte, donc la RETIRER.
>
> **2. `lib/pwa.js:140-142` — optionnel, à faire trancher par Thierry.**
> - L'empreinte de la clé d'importation fait reconnaître toute application signée par cette clé, alors qu'elle est gardée sur Google Drive plutôt que chez Google.
> - Elle ne sert qu'à l'APK de test installé à la main. Les installations depuis le test interne ou fermé du Play Store sont signées par Google.
> - Correction : retirer cette empreinte quand les tests passeront par le Play Store, et l'écrire dans la KB.
>
> **3. `docs/kb/pwa.md:3514` — mineur.**
> - « (… PWABuilder, Q11) » renvoie à une question introuvable ici. Dans `pwa.md`, Q11 désigne une autre décision (« La notification remplace le SMS », lot 2).
> - La Q11 du lot 5 vit dans `docs/specs/spec-pwa-lot5-play-store.md`, absente de cet arbre (branche `pwa-lot-5-play-store-spec`). Elle y est encore une question ouverte, pas une décision.
> - Correction : citer la spec et sa section, ou retirer la référence.
>
> **4. `api/pwa.js:12-19` — mineur.**
> - L'en-tête n'a pas suivi le lot. Il dit que la fonction ne sert que « le nom de l'application, ses couleurs et ses icônes », et justifie le choix d'une fonction par theme.css, ce qui ne vaut pas pour `assetlinks`.
> - Correction : ajouter le paquet et les empreintes à la liste de ce qui est public, et dire pourquoi `assetlinks` passe par la fonction : le paquet a une seule source dans `lib/`, comparée par le test, et aucun fichier statique n'est à tenir à jour.
>
> **5. `tests/pwa-assetlinks.test.js:89-92` — optionnel.**
> - La vérification des redirections ne repère qu'une seule forme d'attrape-tout, `/:nom(`. J'ai ajouté une redirection sans condition d'hôte avec la source `/:chemin*`, puis avec `/(.*)` : le test reste vert les deux fois, alors que la redirection masquerait le fichier.
> - Il ignore aussi une condition d'hôte écrite en expression régulière qui couvrirait `www`, et une réécriture attrape-tout placée avant celle-ci.
> - Aucun de ces cas n'existe aujourd'hui.
> - Correction : refuser aussi les sources commençant par `/(` ou `/:nom*` / `/:nom+`, ou vérifier que la règle d'`assetlinks` est la seule réécriture dont la source commence par `/.`.
>
> **6. Les empreintes elles-mêmes — limite à connaître, pas un défaut.**
> - Le test 3 garde un second exemplaire de l'empreinte de l'extrait Play Console. Les trois autres n'existent qu'à un seul endroit : une faute de frappe y passerait les tests.
> - Recoupements possibles sans ouvrir de secret :
>   - `apksigner verify --print-certs` sur l'APK de test donne l'empreinte de la clé d'importation ;
>   - après la mise en production, l'outil de la KB, et sur le téléphone `adb shell pm get-app-links com.hotesmart.app`.
> - Optionnel : ajouter ces deux commandes au §14.
>
> ## Hors du diff, à vérifier en recette
>
> - Le `host` de l'APK construit par PWABuilder doit être exactement `www.hotesmart.com`. Si c'est `hotesmart.com` sans www, la vérification échoue : cette adresse renvoie en 308 vers www (réglage Vercel, spec domaines D0 bis).
> - Une fois les liens vérifiés, les liens `https://www.hotesmart.com/...` d'un e-mail ou d'un SMS s'ouvriront dans l'application. Cela rejoint la dette 197 (la page Abonnement peut alors montrer les offres et le paiement dans l'application). À tester sur le téléphone en même temps que le retour du paiement Stripe.

## Suite donnée (commit des correctifs)

- **Constat 1 (sécurité)** : la procédure du §14 sépare les deux cas — clé
  de signature Google changée : AJOUTER ; clé d'importation réinitialisée :
  RETIRER l'ancienne empreinte.
- **Constat 2** : l'empreinte de la clé d'importation est retirée dès
  maintenant. Les testeurs installent depuis le Play Store, signé par Google ;
  un APK installé à la main s'ouvrira seulement avec une barre d'adresse.
  Signalé à Thierry.
- **Constat 3** : référence remplacée par la spec et sa section.
- **Constat 4** : en-tête d'`api/pwa.js` complété.
- **Constat 5** : le test refuse aussi les attrape-tout `/(…)`, `/:nom*`,
  `/:nom+`, et une réécriture attrape-tout placée avant celle d'assetlinks.
- **Constat 6** : les commandes de recoupement sont ajoutées au §14.
- **Hors du diff** : l'hôte saisi dans PWABuilder était `www.hotesmart.com`
  (vérifié dans le formulaire le 16 décembre) ; l'ouverture des liens dans
  l'application est notée au §14, avec renvoi à la dette 197.
- Correctifs relus par la review 2 (la dernière), ci-dessous.
