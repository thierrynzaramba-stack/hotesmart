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

## Review 2 — 16 décembre 2026 (la dernière : correctifs seulement)

- Arbre : `/home/claude/hs-assetlinks` ; branche `pwa-lot-5-assetlinks` ;
  plage : `397182c1fe05b82e06f17cfb6a76732c816c08ae..b97fd0774e2386592f06bcd130e8c60f34d80e29`
  (5 fichiers).
- Contrôle de l'arbre : la review dit avoir lu cet arbre et ce SHA ; chaque
  fichier cité est dans la plage.
- **Aucun constat de sécurité, aucun bloquant** : ses six constats mineurs se
  corrigent sans nouvelle review.

Copiée telle quelle :

> **Review 2 (la dernière) du lot `pwa-lot-5-assetlinks` : aucun problème de sécurité, rien de bloquant. Les six correctifs font ce que la « Suite donnée » annonce. Les nouvelles formulations laissent six défauts mineurs (deux dans le test, quatre phrases inexactes dans la KB et les commentaires).**
>
> - Arbre lu : `/home/claude/hs-assetlinks`
> - Branche : `pwa-lot-5-assetlinks`
> - SHA de tête constaté : `b97fd0774e2386592f06bcd130e8c60f34d80e29`
> - Plage relue : `397182c1fe05b82e06f17cfb6a76732c816c08ae..b97fd0774e2386592f06bcd130e8c60f34d80e29`, un seul commit, les cinq fichiers annoncés.
>
> Je n'ai rien modifié, rien commité, rien poussé. Les mutations ont été faites dans une copie extraite par `git archive` dans `/tmp`, effacée ensuite.
>
> ## Ce que j'ai mesuré
>
> - **Les trois fichiers de test** : 27 verts, 0 rouge.
> - **La clé d'importation n'a jamais été servie.** La branche n'existe pas sur le distant, et `397182c` n'est dans aucune autre branche. Il n'y a donc rien à révoquer.
> - **Mutations de `vercel.json`** (dans la copie) :
>
> | ajout | résultat | attendu |
> |---|---|---|
> | redirection `/:chemin*`, sans hôte | rouge | oui |
> | redirection `/(.*)`, sans hôte | rouge | oui |
> | redirection `/:chemin*`, hôte écrit en expression régulière `(?<h>.*)` | rouge | oui |
> | réécriture `/:chemin*` placée avant | rouge | oui |
> | réécriture `/:chemin*` placée après | vert | oui |
> | redirection `/:a/:b`, ou `/:a/(.*)` | **vert** | non (constat 1) |
> | réécriture `/:a/:b` placée avant | **vert** | non (constat 1) |
> | redirection `/:chemin*` avec hôte `www.hotesmart.co.` | **vert** | non (constat 1) |
>
> - **Une vérification a été bloquée.** Je voulais vérifier avec l'outil de routage de Vercel (`@vercel/routing-utils`, installé dans `/tmp`) que `/:a/:b` attrape vraiment `/.well-known/assetlinks.json`. Un contrôle de sécurité automatique a refusé cette commande, et je n'ai pas cherché à la faire autrement. Le constat 1 sur ce point est donc **déduit, pas mesuré**. Si Thierry la veut, il peut la redemander en nommant la commande et ce qu'elle vérifie.
>
> ## Les correctifs, un par un
>
> 1. **Constat 1 (sécurité)** : conforme. `docs/kb/pwa.md:3551-3560` sépare bien les deux cas : on AJOUTE quand la clé de signature change, on RETIRE quand la clé d'importation est réinitialisée.
> 2. **Constat 2** : conforme. `lib/pwa.js:139-148` ne garde que trois empreintes. Mais aucun test ne garde ce retrait (constat 6).
> 3. **Constat 3** : conforme (`docs/kb/pwa.md:3514-3515`).
> 4. **Constat 4** : conforme, avec une formulation inexacte (constat 5).
> 5. **Constat 5** : conforme pour les formes citées, mais il reste des trous (constat 1).
> 6. **Constat 6** : les commandes sont ajoutées, mais la KB leur prête plus qu'elles ne prouvent (constat 2).
>
> ## Constats
>
> **1. `tests/pwa-assetlinks.test.js:108-111` (et `:90-91`) — mineur, le test reste aveugle sur certains cas.**
> - **Scénario.** `peutAttraper` ne regarde que le début de la source. Une source sur deux segments, comme `/:a/:b`, `/:a/(.*)` ou `/:a/:b*`, n'est pas repérée, alors qu'un paramètre accepte `.well-known` comme segment. Ce dernier point est déduit, pas mesuré.
> - **Deuxième trou.** `pourUnAutreHote` traite comme « hôte en clair » toute valeur faite de lettres, chiffres, points et tirets. Or le point est un joker dans une valeur `has` : `www.hotesmart.co.` passe pour un autre hôte, alors qu'il désigne aussi `www.hotesmart.com`. C'est mesuré : le test reste vert.
> - Aucune de ces formes n'existe aujourd'hui dans `vercel.json`.
> - **Correction.**
>   - Comparer la source segment par segment à `['.well-known', 'assetlinks.json']` : un segment littéral doit être identique, un `:nom` nu accepte n'importe quel segment, et toute autre forme (`*`, `+`, `?`, groupe) compte comme « peut attraper ».
>   - Pour l'hôte : `!new RegExp('^(?:' + h.value + ')$', 'i').test('www.hotesmart.com')`. Ce test remplace à la fois le filtre de caractères et le `!==`.
>
> **2. `docs/kb/pwa.md:3568-3578` — mineur, phrase fausse créée par le correctif 6.**
> - La KB dit qu'une faute de frappe sur les deux autres empreintes « passerait les tests, d'où les recoupements ci-dessous ». Ces recoupements ne la verraient pas :
>   - l'outil `statements:list` de Google rend les empreintes telles qu'elles sont servies, faute comprise ;
>   - `verified` prouve seulement qu'**au moins une** empreinte de la liste est juste, celle du certificat qui a signé l'installation de CE téléphone.
> - **Scénario.** Une faute sur `46:49…` (la clé en cours). Le téléphone de recette reçoit une installation signée par la clé précédente (`B0:D2…`) et répond `verified`. Les téléphones qui reçoivent la clé en cours ouvrent l'application avec une barre d'adresse.
> - La partie post-quantique n'est probablement vérifiée par aucun téléphone.
> - `pm get-app-links` n'existe qu'à partir d'Android 12.
> - **Correction.**
>   - Écrire ce que chaque vérification prouve.
>   - Ajouter le seul vrai recoupement : copier chaque empreinte avec le bouton de copie de la Play Console et la comparer par script à `lib/pwa.js`. Ce sont des valeurs publiques.
>
> **3. `docs/kb/pwa.md:3533-3534` et `:3549`, `lib/pwa.js:137-139` — mineur, à connaître.**
> - « Toute installation venue du Play Store » et « les testeurs installent depuis le Play Store » sont faux pour le **partage interne d'applications** : Google re-signe ces installations avec une clé à part. Source : [aide Play Console, partage interne](https://support.google.com/googleplay/android-developer/answer/9303479?authuser=8).
> - **Scénario.** Thierry partage un build par lien interne. Le testeur voit une barre d'adresse et croit que `assetlinks` est cassé.
> - **Correction.** Préciser « piste de test interne ou fermée », et écrire que le partage interne s'ouvre aussi avec une barre d'adresse (ou faire trancher par Thierry l'ajout de cette clé-là).
>
> **4. `docs/kb/pwa.md:3544` et `lib/pwa.js:134` — mineur, formulation créée par le correctif.**
> - « Elle ne signe que l'APK de test installé à la main » est faux : la clé d'importation signe aussi chaque envoi à la Play Console, c'est son rôle (Google vérifie puis re-signe).
> - **Risque.** Sous-estimer la clé, alors que la perdre bloque les mises à jour jusqu'à sa réinitialisation.
> - **Correction.** « Parmi les applications installées, seul l'APK de test la porte ; elle signe aussi chaque envoi à la Play Console. »
>
> **5. `api/pwa.js:22-24` — mineur, contradiction avec la KB.**
> - Le commentaire dit que « le paquet et les empreintes ont UNE source, lib/pwa.js, que le test compare à shared/app-android.js ».
> - Or `docs/kb/pwa.md:3565` dit que le paquet existe en deux copies. Et le test ne compare que le paquet : les empreintes ne sont comparées à rien.
> - **Correction.** « Le paquet vit en deux copies (`lib/pwa.js`, `shared/app-android.js`) que le test compare ; les empreintes n'existent que dans `lib/pwa.js`. »
>
> **6. `tests/pwa-assetlinks.test.js:68-76` — optionnel.**
> - Le retrait de la clé d'importation, qui répond au constat de sécurité, ne vit que dans des commentaires. Rien n'empêche une session de la remettre pour faire s'ouvrir l'APK de test en plein écran.
> - **Correction.** Vérifier que `29:5A:03:9D:…:1C:20` est absente, avec un message qui renvoie au §14 de la KB. C'est une empreinte publique, déjà dans l'historique.
>
> Selon la règle « une review par commit », ces six constats se corrigent sans nouvelle review, ou se notent comme dette.

### Suite donnée (sans nouvelle review)

- **Constat 1** : `peutAttraper` compare la source segment par segment ;
  l'hôte est testé comme une expression régulière contre `www.hotesmart.com`.
- **Constat 2** : le §14 dit ce que prouve chaque vérification, et consigne
  le vrai recoupement : les trois empreintes ont été relevées par le bouton de
  copie de la Play Console le 16 décembre (aucune saisie à la main).
- **Constat 3** : « piste de test interne ou fermée » ; le partage interne
  d'applications s'ouvre avec une barre d'adresse, et c'est écrit.
- **Constat 4** : la clé d'importation signe aussi chaque envoi à la Play
  Console — formulation corrigée.
- **Constat 5** : commentaire d'`api/pwa.js` corrigé.
- **Constat 6** : le test refuse le retour de l'empreinte de la clé
  d'importation.
