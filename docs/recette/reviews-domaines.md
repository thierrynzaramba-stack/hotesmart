# Reviews du lot « domaines » (www.hotesmart.com)

Spec : `docs/specs/spec-domaines-hotesmart-com.md`.

## Review 1 — 7 décembre 2026

- Arbre : `/home/claude/hs-dom` ; branche `domaines-hotesmart-com` ; plage :
  diff non commité sur `4277706a09f6bb64238a43f4ef069eb7500b26b5`.
- Fichiers de la plage : `api/book-pay.js`, `api/booking-links.js`,
  `api/channel-airbnb-connect.js`, `api/membres.js`, `api/menages-public.js`,
  `api/menages.js`, `api/stripe.js`, `docs/specs/spec-domaines-hotesmart-com.md`,
  `lib/bons-cadeaux/regles.js`, `lib/cleaning/relance-validation.js`,
  `lib/cleaning/sync-menages-entite.js`, `lib/factures-voyageur.js`,
  `lib/ia/openrouter.js`, `lib/notifications/textes.js`, `lib/push/cles.js`,
  `lib/stripe-hote.js`, `tests/push-socle.test.js`, `vercel.json`,
  `lib/adresse-publique.js`, `tests/adresse-publique.test.js`.
- Contrôle de l'arbre : chaque fichier cité comme lieu d'un défaut est dans la
  plage ; `api/channel-webhook.js`, `api/channel-events.js`,
  `docs/specs/rotation-deroule.md` et `shared/i18n/i18n.modele.js` sont cités
  comme preuves, hors plage.

Copiée telle quelle :

> **1. Bloquant (décision de Thierry) : la rotation du secret de webhook n'a plus de chemin par le navigateur.** Fichiers : `vercel.json:236-241` et la spec ligne 175.
> - La règle renvoie `/pages/diagnostic` vers `www.hotesmart.com`.
> - Sur www, les étapes 4 et 8 de cette page appellent `/api/channel-webhook` et `/api/channel-events` en adresse relative, donc avec l'hôte `www.hotesmart.com`.
> - Le serveur refuse alors en 409, parce que `www.hotesmart.com` n'est pas dans `DOMAINES_APP` (`api/channel-webhook.js:444-455`, `api/channel-events.js:365-376`).
> - Or `docs/specs/rotation-deroule.md`, étapes 4 et 5, exige de faire ce geste « depuis un domaine de production ».
> - La spec affirme que « l'enregistrement du webhook dans `pages/diagnostic.html` » reste sur l'ancienne adresse : c'est faux après le renvoi.
> - Le refus est sûr (rien ne s'ouvre), mais une procédure de sécurité perd son chemin.
> - Exclure la seule page ne suffit pas : sa connexion Supabase vit sur l'origine, et `/login` est renvoyé lui aussi.
> - Deux voies possibles : accepter `www.hotesmart.com` comme hôte **appelant** tout en gardant la **cible** sur `DOMAINES_APP[0]`, ou décrire un appel direct à `hotesmart.vercel.app/api`. Toucher à `DOMAINES_APP` est une décision de sécurité.
>
> **2. Mineur (argent, à trancher) : les nouveaux webhooks Stripe des hôtes iront sur www.** Fichier : `lib/stripe-hote.js:44-48` (`urlWebhook`).
> - Une fois `APP_URL` réglé sur www (étape 3 de la spec), chaque connexion ou reconnexion d'un compte Stripe enregistre son webhook sur `https://www.hotesmart.com/api/book-webhook/<jeton>`. L'URL du repli manuel suit aussi.
> - Ça fonctionne aujourd'hui : www sert `/api`, et la règle ne vise que l'ancien hôte.
> - Mais : c'est contraire à D1 et §3.3 (« les webhooks restent sur hotesmart.vercel.app »), donc on aura un état mélangé ; le chemin de l'argent dépend désormais du DNS IONOS ; si `APP_URL` valait un jour `https://hotesmart.com` (sans www), Vercel renverrait en 308 vers www, y compris pour `/api`. Stripe ne suit pas les redirections : aucune confirmation de paiement n'arriverait, et les tentatives resteraient `pending`. Rien ne protège contre ce cas.
> - Suggestion : une base dédiée aux URL de webhook, ou un refus de l'adresse sans www.
>
> **3. Mineur : quelques formes de `/api` sont quand même renvoyées.** Fichier : `vercel.json:237`.
> - J'ai compilé la règle avec `@vercel/routing-utils` 6.6.1 : `^(?:/((?!api/).*))$`.
> - Renvoyés en 307 : `/api` sans slash, `/API/cron` (la doc Vercel dit que `source` est sensible à la casse), `//api/cron`.
> - Aucun webhook n'utilise ces formes, donc sans effet aujourd'hui. Mais « jamais /api » (spec et commentaire du test) en dit trop. `(?!api(?:/|$))` fermerait le cas de `/api` seul.
>
> **4. Mineur (à savoir) : les anciens service workers seront figés pour toujours.** Fichier : `vercel.json`.
> - `/sw.js`, `/manifest.webmanifest` et `/apps/menages/sw.js` sont renvoyés. Un navigateur refuse un script de service worker redirigé : ceux déjà installés sur `hotesmart.vercel.app` ne seront plus jamais mis à jour, et on ne pourra plus les désactiver par un déploiement.
> - La navigation reste juste : `naviguer()` rend la redirection telle quelle au navigateur, qui la suit.
> - Les abonnements push de l'ancienne origine continuent d'afficher. Au toucher, la page s'ouvre sur www, hors connexion. C'est cohérent avec D3 ; il faut seulement le savoir.
>
> **5. Mineur : commentaire périmé dans les invitations.** Fichier : `api/membres.js:810-813`.
> - Le commentaire dit encore qu'on se rabat sur l'en-tête `host`, ce qui n'est plus le cas.
> - Staging : rien ne change, `APP_URL` donne la même adresse qu'avant.
> - En local sans variables : le lien d'invitation pointe maintenant vers la production.
> - Ne plus prendre l'en-tête `host` du client est un gain de sécurité.
>
> **6. Mineur : le test peut passer à tort.** Fichier : `tests/adresse-publique.test.js`.
> - Ligne 62 : la recherche exige `env.` sur la même ligne. `process.env['APP_URL']` ou `const { APP_URL } = process.env` lui échappent.
> - Seule l'**ancienne** adresse est traquée : une copie de `'https://www.hotesmart.com'` ajoutée dans `api/` ou `lib/` passerait.
> - Le motif rejoué (l. 84-91) est une copie à la main de l'expression, pas la règle compilée, et `/api` seul n'est pas dans la liste. Le `deepEqual` sur la règle compense.
> - `path.join` fait des antislashs sous Windows : sur le PC, le test serait rouge à tort (un faux rouge, pas un faux vert).
> - Contre-épreuve faite (tête + nouveau module + test, dans `/tmp`) : les tests 3 et 4 rougissent, 1 et 2 passent. Ce que dit la spec est confirmé.
>
> **7. Mineur, passager :** un onglet déjà ouvert sur l'ancienne origine au moment du déploiement ne pourra plus charger `/shared/i18n/<langue>.json` (`shared/i18n/i18n.modele.js:50`, `:116`). La requête part vers www sans autorisation CORS. Un rechargement règle tout.
>
> **Hors diff :** la spec (§6, étape 1) prévoyait « l'adresse de retour Airbnb » ; elle n'est pas dans le diff, ce qui reste cohérent avec le §4.2. À la recette, vérifier que Channex accepte un `redirect_uri` en www.
>
> **Sécurité.** Aucun constat bloquant de sécurité. Pas de secret exposé, pas de fuite entre comptes, pas de garde contournée, et `DOMAINES_APP` est intact. Le constat 1 refuse au lieu d'ouvrir, mais il bloque la rotation du secret.
>
> **Vérifié et juste.** Les 15 fichiers serveur se comportent comme avant, sauf le repli final et l'ordre `APP_URL` puis `PUBLIC_BASE_URL`, voulus par la spec ; les constantes lues au chargement (`api/stripe.js`, `api/channel-airbnb-connect.js`) l'étaient déjà ; le nouveau module ne dépend de rien : pas de cycle, chaque `require` est placé avant son usage ; le slash final est retiré partout (gain pour `api/stripe.js` et la connexion Airbnb). La règle de renvoi, compilée par `@vercel/routing-utils`, passe après les 308 de `cleanUrls` et `trailingSlash` (même hôte) et avant les autres renvois ; `/api/cron` et `/api/book-webhook/x` sont servis sans renvoi ; la chaîne de requête suit ; le `#` de `/facture#jeton` est gardé par le navigateur ; la condition sur l'hôte est ancrée : staging, previews et crons ne sont pas touchés. Aucune autre construction d'URL absolue dans `api/` ou `lib/`, hors `DOMAINES_APP`. Tests : les 5 fichiers demandés 151/151 ; les 73 fichiers qui chargent les modules modifiés 1994/1994 ; la suite complète 10348/10348.

## Review 2 (re-review des correctifs, unique : la garde des webhooks a changé) — 7 décembre 2026

- Arbre : `/home/claude/hs-dom` ; branche `domaines-hotesmart-com` ; plage :
  `3d01917bd66f3256aebfa66db98f45a9f2636568..e21cc430363c3ac7e61aeff07cc3b747693c8c17`
  (10 fichiers).
- Contrôle de l'arbre : chaque fichier cité comme lieu d'un défaut est dans la
  plage.
- **Aucun constat de sécurité** : ses constats se corrigent sans nouvelle
  review (règle « une review par commit »).

Copiée telle quelle :

> 1. **Mineur (test manquant) : aucun test ne vérifie que le jeton de bypass reste absent quand l'appel vient de www.**
>    - Fichiers : `tests/channel-webhook-register.test.js:213` et `tests/channel-events-avis.test.js:643`.
>    - Le code est juste : `request_params` est calculé sur la cible (`parametresDeRequete(callbackUrl)`).
>    - Mais j'ai faussé le code pour qu'il calcule ce paramètre sur l'hôte appelant, dans les deux fichiers. Avec ce code faux, les 87 tests restent verts. Les tests depuis www ne vérifient pas le paramètre du bypass, et le test du bypass n'appelle que depuis `hotesmart.vercel.app`.
>    - Correction : dans les deux tests depuis www, poser `VERCEL_BYPASS_TOKEN` et vérifier `assert.deepStrictEqual(<corps>.webhook.request_params, {})`.
>
> 2. **Mineur (test manquant) : rien ne garantit que la liste des appelants ignore `APP_URL`.**
>    - Fichiers : les mêmes tests de refus, `tests/channel-webhook-register.test.js:228` et `tests/channel-events-avis.test.js:661`.
>    - `HOTES_APPELANTS` part de la constante `ADRESSE_PUBLIQUE_PAR_DEFAUT`, et c'est juste.
>    - J'ai remplacé la constante par `adressePublique()`, qui lit `APP_URL` : 0 rouge.
>    - Avec ce changement, staging, dont `APP_URL` vaut sa propre adresse, deviendrait appelant accepté. On retrouverait le défaut que la garde a fermé : webhook de prod portant le secret de staging.
>    - Correction : un test qui pose `APP_URL` sur l'adresse de staging avant un `require` neuf, et attend toujours 409 depuis staging.
>
> 3. **Mineur : `lib/adresse-publique.js:32,41` ne corrige que `hotesmart.com`.**
>    - `http://www.hotesmart.com` est rendu tel quel. Or Vercel renvoie http vers https en 308, `/api` compris : c'est le même défaut que le constat 2 de la review 1.
>    - `https://hotesmart.com.` (point final) passe aussi tel quel.
>    - `hotesmart.fr` et `www.hotesmart.fr` passent aussi ; ils seront renvoyés vers www dès que la décision D2 sera appliquée.
>    - Rien ne casse sur staging : son adresse est rendue telle quelle.
>    - Une adresse invalide passe désormais à la variable suivante ou à l'adresse par défaut. C'est acceptable.
>    - Correction : forcer https pour tout hôte non local, et ramener à www toute la famille `hotesmart.com` et `hotesmart.fr`, avec ou sans www, avec ou sans point final.
>
> 4. **Mineur, sans effet : message incohérent dans `api/channel-webhook.js:152-154`.**
>    - La condition teste maintenant `HOTES_APPELANTS`, mais le message dit encore « hors de DOMAINES_APP ».
>    - Cette branche n'est plus atteignable : la garde de la ligne 457 refuse avant.
>    - Le choix de la cible (ligne 156) utilise toujours `DOMAINES_APP`, ce qui est juste.
>    - Correction : aligner le texte du message.
>
> 5. **Mineur (documents) : quelques phrases en disent plus que la mesure.**
>    - `docs/specs/spec-domaines-hotesmart-com.md:138` dit « Les deux rougissent contre le code d'avant ». En réalité, seuls les tests depuis www rougissent. Les tests de refus (`hotesmart.com`, staging) passent contre l'ancien code, ce qui est normal : ils empêchent d'élargir la liste. Mes versions faussées du code (point 6) prouvent qu'ils mordent.
>    - Ligne 224 : « les quatre tests neufs ». Il y a 6 tests neufs et 1 modifié ; 4 rougissent.
>    - `tests/adresse-publique.test.js:72` dit « Toute forme de lecture compte ». Échappent pourtant `process.env?.APP_URL`, une déstructuration écrite sur plusieurs lignes, et `const e = process.env; e.APP_URL`.
>
> **Sécurité : aucun constat de sécurité.** La cible du webhook ne peut devenir ni www ni un hôte fourni par le client. Aucun hôte non voulu n'est accepté comme appelant. Le bypass ne peut pas partir vers la cible. Les constats 1 et 2 sont des tests manquants, pas des défauts du code.
>
> **Vérifié et juste.** Cible du webhook : dans les deux fichiers, `callback_url` envoyée au gestionnaire = `urlWebhookDeCeFichier`, qui ne rend que `DOMAINES_APP[0]` pour www ; l'URL du client est comparée à cette cible serveur et refusée en 400 si elle diffère. Bypass : `request_params` vaut `{}`, puisque la cible est dans `DOMAINES_APP` ; `DOMAINES_APP` n'est élargi nulle part ; `HOTES_APPELANTS` ne sert qu'à la garde 409, au champ `attendu` et au message d'avertissement. Hôte appelant : mis en minuscules, port retiré ; restent refusés `hotesmart.com`, staging, les previews, l'hôte vide et un hôte avec point final ; `www.hotesmart.com` est bien sur le projet de production (spec §2). Page de diagnostic : l'étape 4 n'envoie plus de `callback_url`, l'étape 8 envoie `https://hotesmart.vercel.app/api/channel-events`, égale à la cible ; la rotation repasse donc depuis www. Chargement du module : `lib/adresse-publique.js` ne charge aucun autre module, donc pas de cycle ni d'effet au chargement ; `new URL(ADRESSE_PUBLIQUE_PAR_DEFAUT).hostname` vaut `www.hotesmart.com` ; `stripe-hote.urlWebhook` lit l'adresse au moment de l'appel. Règle `vercel.json` : compilée par `@vercel/routing-utils` 6.6.1, `^(?:/((?!api(?:/|$)).*))$`, en 307 ; `/api`, `/api/`, `/api/cron` et `/api/book-webhook/x` servis ; `/`, `/login`, `/apicole` et `/pages/diagnostic` renvoyés ; la règle passe après les seules règles de `cleanUrls` et `trailingSlash`. Commentaire de `api/membres.js` : juste. Tests lancés : les 3 fichiers de tests de la plage 87/87 ; contre-épreuve (code d'avant `3d01917…` dans `/tmp`, tests d'après) : 4 rouges, exactement les 4 attendus ; 12 versions volontairement faussées du code : celles qui font viser www, accepter `hotesmart.com` ou staging, ou envoyer toujours le bypass sont toutes attrapées, survivent les quatre des constats 1 et 2 ; les 45 fichiers de tests qui chargent les modules touchés 1333/1333 ; suite complète 10354/10354.

## Review 3 (passage du renvoi en 308) — 9 décembre 2026

- Arbre : `/home/claude/hs-308` ; branche `domaines-308` ; plage :
  `795db43db61f501fb2f0df3144ad4eefbac8a67e..9dc7c5c4168a9b57189f0382b8c556919f40e19c`
  (3 fichiers : `vercel.json`, `tests/adresse-publique.test.js`,
  `docs/specs/spec-domaines-hotesmart-com.md`).
- Contrôle de l'arbre : chaque fichier cité comme lieu d'un défaut est dans la
  plage. **Aucun constat de sécurité** : les trois constats, tous de
  documentation, se corrigent sans nouvelle review.

Copiée telle quelle :

> **1. Mineur (doc et commentaire de test) — `docs/specs/spec-domaines-hotesmart-com.md:285-289` et `tests/adresse-publique.test.js:150-151`.**
> - **Ce que dit le texte :** un navigateur « retient » le 308, l'ancienne adresse est remplacée « dans leurs signets, leur cache », et « ça ne se rattrape pas » chez le visiteur.
> - **Ce que j'ai mesuré en production :** le 307 actuel (`hotesmart.vercel.app/pages/login`) est servi avec `cache-control: public, max-age=0, must-revalidate` ; le 308 que Vercel produit déjà sur le même hôte pour les adresses en `.html` (`/pages/login.html`) porte le même en-tête.
> - **Conséquence :** avec cet en-tête, le navigateur doit redemander au serveur avant de réutiliser le 308. Un retour en arrière serait donc vu par les navigateurs. Et aucun navigateur ne réécrit les signets sur un 301 ou un 308.
> - **Ce qui garde vraiment le 308 :** les moteurs de recherche (l'index passe à www, on ne revient en arrière que s'ils repassent sur la page) et les clients qui mémorisent un renvoi définitif sans lire les en-têtes.
> - L'erreur va dans le sens prudent, donc rien ne casse. Mais la phrase se lit comme une mesure, et elle est fausse.
> - **Correction :** réécrire les deux puces et le commentaire du test dans ce sens. Ajouter à la vérification d'après merge que la réponse 308 porte bien `cache-control: public, max-age=0, must-revalidate`. Si Vercel servait un jour un 308 sans cet en-tête, le texte actuel redeviendrait vrai.
>
> **2. Mineur (formulation) — `docs/specs/spec-domaines-hotesmart-com.md:215-216`.** Le texte dit « en définitif (308) depuis le 9 décembre 2026 ». Le 308 ne sera effectif qu'au merge dans `main` et au déploiement ; le 9 décembre est la date de la décision. **Correction :** écrire « décidé le 9 décembre 2026 (§6 quater) ».
>
> **3. Mineur, déjà présent avant ce diff (même fichier, lignes 220-221).** Le texte classe `/api/` parmi les adresses « servies ». En réalité, la règle de suppression du slash final de `vercel.json` (`trailingSlash: false`) passe avant la règle d'hôte. Elle répond `308 Location: /api`, sur le même hôte. C'est vrai aussi pour `/api/cron/`. Rien ne part vers www, donc la décision D1 tient. Le webhook Stripe de l'hôte est construit sans slash final (`lib/stripe-hote.js:50`). **Correction :** écrire « `/api/` : renvoyé en 308 vers `/api` sur le même hôte (`trailingSlash`), jamais vers www ».
>
> **Sécurité.** Aucun constat. Le diff ne change que `permanent: false` → `true` sur `redirects[0]` (comparaison JSON complète : même motif, même condition d'hôte, même destination ; les six autres règles et toutes les autres clés identiques). Aucune forme de `/api` ne passe par la règle de renvoi vers www.
>
> **Vérifié et juste.** Compilation (`@vercel/routing-utils` 6.6.1) : `^(?:/((?!/*[aA][pP][iI](?:/|$)).*))$`, `status: 308` (307 avant le diff) ; dans la configuration complète, 4e position, derrière les 3 renvois automatiques de Vercel. Renvoyés vers www en 308 : `/`, `/login`, `/pages/login`, `/sw.js`, `/.well-known/assetlinks.json`, `/apicole`, `/api.json`. Non renvoyés : `/api`, `/api/`, `/api/cron`, `/API/cron`, `//api/cron`, `/api/book-webhook/x`, `/Api`, `/aPi/cron`. Ce que le 308 ajoute par rapport au 307 : aucun cas trouvé où il casse quelque chose que le 307 ne cassait pas (méthode et corps conservés sur POST ; service workers : un script renvoyé est refusé dans les deux cas, et `shared/nav.js:223` déclare `updateViaCache: 'none'` ; `/.well-known/…` : aucun fichier de ce dossier dans le dépôt, déjà 404 ; liens déjà envoyés : navigations GET suivies de la même façon ; clients trop anciens : le site sert déjà des 308 ailleurs). Tests : `tests/adresse-publique.test.js` 6/6 ; contre-épreuve sur `795db43d` avec le seul nouveau test : 1 rouge, le test 6, pour la bonne raison ; suite complète 10529/10529. Production (`curl -sI`, 9 décembre) : `/pages/login` → 307 vers `https://www.hotesmart.com/pages/login` ; `/api/cron` → 401, sans renvoi.
