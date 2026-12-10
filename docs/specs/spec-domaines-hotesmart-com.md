# Spec — HôteSmart servi sur www.hotesmart.com

Chantier porté par le fil PWA (décision de Thierry du 7 décembre 2026).
Prérequis du lot 5 PWA (application Android) : l'application ouvre le domaine
définitif, inscrit en dur dans l'application (spec `spec-pwa-lot5-play-store.md`,
Q2 et Q2 bis, branche `pwa-lot-5-play-store-spec`).

**Rien de ce document n'est codé.** Il est soumis à Thierry avant la première
ligne. Les questions se posent une par une (§5).

## 1. Décisions déjà prises

| # | Décision | Date |
|---|---|---|
| D0 | **Domaine principal : `hotesmart.com`.** | 7 déc. 2026 |
| D0 bis | **Adresse canonique : `www.hotesmart.com`** ; `hotesmart.com` y renvoie (308, réglage Vercel, recommandation de Vercel suivie, comme `www.hotesmart.fr` déjà branché). | 7 déc. 2026 |
| D0 ter | Le chantier est porté par le fil PWA. | 7 déc. 2026 |
| D1 | **`hotesmart.vercel.app` : ses pages renvoient vers `www.hotesmart.com`, `/api` reste servi** pour les webhooks (Stripe, Channex, Brevo). Chaque hôte se reconnecte une fois. Choix de Thierry : « le plus propre » (option 1 de la question, celle recommandée). | 7 déc. 2026 |
| D2 | **`hotesmart.fr` et `www.hotesmart.fr` renvoient vers `www.hotesmart.com`.** Les e-mails ne bougent pas (`contact@hotesmart.fr`, `reply.hotesmart.fr`). **`www.hotesmart.fr` : appliquée le 9 décembre 2026 ; `hotesmart.fr` sans www : appliquée le 10 décembre 2026** (§6 quinquies). | 7 déc. 2026 |
| D3 | **Une seule adresse partout, prestataires compris** : `/apps/menages` suit la redirection ; les prestataires qui ont installé l'app ménage sont prévenus de la réinstaller depuis le nouveau lien et de réactiver leurs notifications. | 7 déc. 2026 |
| — | Adresse par langue (`fr.hotesmart.com`) écartée pour l'application : chaque sous-domaine serait une session à part ; la langue se règle dans l'application. Pour un futur site public multilingue, des dossiers (`www.hotesmart.com/en/`) suffiront. | 7 déc. 2026 |

## 2. État mesuré (7 décembre 2026, 22 h)

**Fait ce soir, sur « fais-le » puis « oui » de Thierry, dans son Chrome :**

- Vercel, projet `hotesmart` : `www.hotesmart.com` ajouté en Production,
  `hotesmart.com` en redirection 308 vers lui. Statut : *Valid Configuration*,
  certificats émis.
- IONOS, zone `hotesmart.com` : `A @` passé de `217.160.0.163` (parking IONOS)
  à `216.150.1.1` ; supprimés `AAAA @`, `A www`, `AAAA www` (parking, anciennes
  valeurs `217.160.0.163` et `2001:8d8:100f:f000::200`) ; ajouté `CNAME www →
  d152dedee283ecd0.vercel-dns-017.com.` IONOS a désactivé de lui-même le TXT
  `_dep_ws_mutex` (marqueur de son hébergement). **Enregistrements e-mail (MX,
  SPF, DKIM, DMARC, autodiscover) intacts.**
- Vérifié : `https://hotesmart.com/login` aboutit sur
  `https://www.hotesmart.com/login`, écran de connexion d'HôteSmart.

**Déjà en place avant ce soir :** `www.hotesmart.fr` en Production sur le
projet (*Valid Configuration*). `reply.hotesmart.fr` (MX Brevo, réponses des
voyageurs) et `contact@hotesmart.fr` (renvoi IONOS) ne sont pas touchés.

**Ce qui n'est pas fait : HôteSmart ne connaît pas encore ce domaine.** Il
sert les pages, mais tout ce que le serveur fabrique pointe encore vers
`hotesmart.vercel.app`.

## 3. Inventaire : ce qui écrit l'adresse du site

### 3.1 Dans le code (`git grep hotesmart.vercel.app`, `origin/main` `fd22b55`)

Toutes ces lignes suivent la même forme : variable d'environnement
(`APP_URL`, `PUBLIC_BASE_URL`), sinon repli en dur sur `hotesmart.vercel.app`.

| fichier | ce qui est construit |
|---|---|
| `api/stripe.js` | retours de paiement de l'abonnement, portail client |
| `api/book-pay.js`, `lib/stripe-hote.js` | retours de paiement de la réservation directe |
| `lib/bons-cadeaux/regles.js` | liens du bon cadeau, retours de paiement |
| `lib/factures-voyageur.js` | lien de la demande de facture |
| `api/booking-links.js` | liens de réservation directe |
| `lib/notifications/textes.js` | liens des e-mails et SMS de notification |
| `api/menages.js` (3), `api/menages-public.js`, `lib/cleaning/sync-menages-entite.js` (3), `lib/cleaning/relance-validation.js` | liens des prestataires (SMS, e-mails) |
| `api/membres.js` | lien d'invitation d'un membre (repli sur l'en-tête `host`) |
| `api/channel-airbnb-connect.js` | **page de retour de la connexion Airbnb** (voir §4.2) |
| `lib/push/cles.js` | sujet VAPID (repli seulement : l'e-mail fondateur passe avant) |
| `api/channel-events.js`, `api/channel-webhook.js` | `DOMAINES_APP` : hôtes autorisés pour l'adresse de webhook (garde de sécurité) |
| `lib/ia/openrouter.js` | en-tête `HTTP-Referer` (sans effet fonctionnel) |
| `pages/diagnostic.html` | adresse d'enregistrement du webhook Channex |
| `scripts/*.js` (4) | outils locaux |

### 3.2 Côté navigateur

Le front construit ses liens avec `location.origin` (mot de passe oublié,
lien prestataire, notifications) : il suit le domaine où il est ouvert.
`shared/config.js` cible la base de production pour tout domaine hors
staging : rien à changer.

### 3.3 Hors du dépôt

- **Supabase Auth** : *Site URL* et *Redirect URLs*. Le lien « mot de passe
  oublié » demande `location.origin + /pages/reset-password.html` : refusé si
  `www.hotesmart.com` n'est pas dans la liste, et Supabase renvoie alors vers
  la *Site URL*.
- **Variables Vercel** `APP_URL` et `PUBLIC_BASE_URL` (production) : leur
  présence et leur valeur sont à lire **par leur nom seulement** dans le
  tableau de bord (règle des secrets : on ne fait pas `vercel env pull`).
- **Webhooks entrants** (Stripe, Channex, Brevo inbound) : configurés sur
  `hotesmart.vercel.app/api/...`. **Ils restent là** : ce domaine reste valide
  et n'est jamais redirigé pour `/api` (§4.1). Les webhooks Stripe que le code
  enregistre pour chaque hôte y restent aussi (§6 ter).

## 4. Ce qui casse si on bascule à moitié

### 4.1 Une seule origine pour l'utilisateur

La session (Supabase), le cache d'écran, le service worker et les abonnements
aux notifications sont **liés à l'origine**. Un hôte connecté sur
`hotesmart.vercel.app` n'est pas connecté sur `www.hotesmart.com`.

Conséquence : changer `APP_URL` seul enverrait l'hôte, après un paiement, sur
une origine où il n'est pas connecté. Le basculement doit donc faire les deux
en même temps :
1. le serveur fabrique ses liens en `www.hotesmart.com` ;
2. les **pages** de `hotesmart.vercel.app` renvoient vers `www.hotesmart.com`
   (redirection par hôte dans `vercel.json`, `has: host`), **jamais `/api`** :
   un webhook ne suit pas une redirection, et Stripe, Channex et Brevo
   continuent d'appeler `hotesmart.vercel.app/api`.

### 4.2 La connexion Airbnb

La page de retour est construite sur `APP_URL`, et elle passe la main à la
fenêtre qui l'a ouverte par `postMessage` limité à **sa propre origine**. Si
l'hôte a ouvert l'assistant sur une autre origine que `APP_URL`, le message
est perdu et la connexion Airbnb semble ne jamais aboutir. Le §4.1 ferme ce
cas (une seule origine) ; le code peut aussi construire l'adresse de retour
depuis l'origine de la page appelante, validée contre la liste des domaines
de l'application.

### 4.3 La garde des webhooks Channex

`DOMAINES_APP` refuse d'enregistrer un webhook vers un hôte inconnu : c'est
une garde de sécurité (le corps du webhook porte le secret partagé). Elle
**reste** sur `hotesmart.vercel.app` : on n'y ajoute un domaine que si un
webhook doit y être enregistré, et ce n'est pas le cas.

⚠ **Mais l'APPELANT change, et la review 1 l'a trouvé (constat 1, bloquant).**
Après le renvoi des pages, `pages/diagnostic.html` — et avec elle la rotation
du secret (`docs/specs/rotation-deroule.md`, étapes 4 et 5) — tourne sur
`www.hotesmart.com`, et ses appels relatifs arrivent avec cet hôte. La garde
les refusait en 409. Correctif : deux listes distinctes dans
`api/channel-webhook.js` et `api/channel-events.js`.
- `DOMAINES_APP` **inchangée** : c'est la CIBLE du webhook.
- `HOTES_APPELANTS` = `DOMAINES_APP` + l'hôte de
  `ADRESSE_PUBLIQUE_PAR_DEFAUT` (`www.hotesmart.com`, sans recopie) : d'où
  l'action peut être lancée. C'est le même déploiement de production, avec les
  mêmes secrets. `hotesmart.com` sans www, staging et les previews restent
  refusés.
Tests : depuis www, l'action passe, rien ne vise www et le jeton de bypass ne
part pas ; depuis `hotesmart.com` et staging, 409 et aucun appel — y compris
quand `APP_URL` vaut l'adresse de staging (la liste des appelants part de la
constante, jamais de `APP_URL`). Les tests depuis www rougissent contre le code
d'avant le correctif ; les tests de refus, eux, passent contre lui, et c'est
normal : ils empêchent d'ÉLARGIR la liste (la review 2 l'a prouvé sur des
versions faussées du code).

### 4.4 Les prestataires

Leurs liens partent par SMS et e-mail. Ceux déjà envoyés pointent vers
`hotesmart.vercel.app/apps/menages/public?token=…` ; avec le §4.1, ils
redirigent et continuent de marcher. Une prestataire qui a installé l'app
ménage sur `hotesmart.vercel.app` devra la réinstaller depuis le nouveau
domaine, et réactiver ses notifications : **à décider** (§5, Q-D3).

### 4.5 Les anciens service workers sont figés (review 1, constat 4)

`/sw.js`, `/manifest.webmanifest` et `/apps/menages/sw.js` de l'ancienne
adresse sont renvoyés, et un navigateur refuse un script de service worker
redirigé. Ceux déjà installés sur `hotesmart.vercel.app` ne seront donc **plus
jamais mis à jour**, et aucun déploiement ne pourra plus les désactiver. Ce
qui reste juste : la navigation (le service worker rend la redirection telle
quelle au navigateur, qui la suit), et les notifications déjà abonnées
s'affichent ; au toucher, la page s'ouvre sur www, hors connexion. C'est
cohérent avec D3 (on réinstalle depuis le nouveau domaine) ; il faut le savoir.

### 4.6 Un onglet ouvert au moment du déploiement (review 1, constat 7)

Un onglet resté ouvert sur l'ancienne origine ne peut plus charger
`/shared/i18n/<langue>.json` : la requête est renvoyée vers www, sans
autorisation CORS. Passager : un rechargement règle tout. Noté, pas corrigé.

## 5. Questions pour Thierry (une par une)

- **Q-D1** : tranchée (D1).
- **Q-D2** : tranchée (D2).
- **Q-D3** : tranchée (D3).
- **Q-D4 — Quand basculer.** Le basculement touche la connexion et le
  paiement : Thierry présent pour la recette juste après (règle 5 de la file).

## 6. Ordre des gestes (après les réponses)

1. Branche `domaines-hotesmart-com` partie de `main` : une constante unique
   pour l'adresse publique (au lieu de 20 replis recopiés), la redirection par
   hôte dans `vercel.json` (pages seulement), l'adresse de retour Airbnb, les
   tests. Review, puis recette sur staging.
2. Supabase Auth (prod) : *Site URL* `https://www.hotesmart.com`, *Redirect
   URLs* : ajouter `https://www.hotesmart.com/**` (garder l'ancien domaine
   pendant la transition).
3. Vercel (prod) : `APP_URL` et `PUBLIC_BASE_URL` = `https://www.hotesmart.com`.
4. Merge en production par le chef de file, sur le go de Thierry.
5. Recette avec Thierry : connexion, mot de passe oublié, invitation d'un
   membre, paiement de test de l'abonnement (Stripe TEST), connexion Airbnb,
   lien prestataire, notification.
6. Le domaine se communique (site public, e-mails, Play Store).

## 6 bis. Ce qui est codé (étape 1, branche `domaines-hotesmart-com`)

- **`lib/adresse-publique.js`** : `adressePublique()` lit `APP_URL`, puis
  `PUBLIC_BASE_URL` (adresse http(s) seulement, normalisée sans slash final),
  sinon `https://www.hotesmart.com`. ⚠ **Toute la famille** `hotesmart.com` /
  `hotesmart.fr`, avec ou sans www, avec ou sans point final, est ramenée à
  `https://www.hotesmart.com`, et http est forcé en https hors du banc local
  (reviews 1 et 2) : Vercel renvoie ces formes en 308, `/api` compris, et
  Stripe ne suit pas une redirection — une variable posée ainsi ferait
  enregistrer des webhooks d'hôte qui n'aboutissent jamais. Les quinze fichiers serveur du §3.1 la
  consomment ; `lib/push/cles.js` garde sa règle (sujet VAPID en https) avec
  ce domaine comme repli.
- Effet de bord voulu : les fichiers qui ne lisaient que `PUBLIC_BASE_URL`
  (liens des prestataires, invitation d'un membre) lisent maintenant `APP_URL`
  d'abord — staging, qui ne porte que `APP_URL`, cesse de fabriquer des liens
  vers la production (même défaut que B5 de la facture voyageur).
  L'invitation ne retombe plus sur l'en-tête `host` de la requête.
- **`vercel.json`**, en tête des `redirects` : pages de
  `hotesmart.vercel.app` → `https://www.hotesmart.com/:chemin`, **sauf toute
  forme de `/api`** (motif `/:chemin((?!/*[aA][pP][iI](?:/|$)).*)`), en
  temporaire (`permanent: false`, 307) jusqu'à la recette ; passage en
  définitif (308) décidé le 9 décembre 2026 (§6 quater). La chaîne de requête
  suit. Compilé par `@vercel/routing-utils` 6 :
  `^(?:/((?!/*[aA][pP][iI](?:/|$)).*))$`. Renvoyés : `/`, `/login`,
  `/apicole`, `/pages/diagnostic`, `/apps/menages/public`, `/.well-known/…`.
  Servis : `/api`, `/api/cron`, `/api/book-webhook/…`, `/API/cron`, `/Api/…`,
  `//api/cron`. `/api/` (et `/api/cron/`) : renvoyé en 308 vers `/api` sur le
  MÊME hôte par la règle de slash final (`trailingSlash: false`), jamais vers
  www (review 3, constat 3).
- Restent volontairement sur l'ancienne adresse : `DOMAINES_APP` (CIBLE des
  webhooks Channex, §4.3), et les scripts locaux de `scripts/`.
  `pages/diagnostic.html`, elle, est renvoyée vers www comme les autres pages :
  c'est pourquoi la garde accepte www comme APPELANT (§4.3).
- `tests/adresse-publique.test.js` : ordre de lecture ; aucune lecture des
  variables d'adresse hors du module (`env.X`, `env['X']`, déstructuration) ;
  aucune copie de l'ancienne NI de la nouvelle adresse dans `api/` et `lib/`
  hors des deux gardes ; l'adresse nue ramenée à www, jusqu'à l'URL du webhook
  Stripe ; la règle de renvoi en tête et le motif compilé. Chemins en `/` (le
  PC est sous Windows). Contre-épreuves : contre `main`, les tests de garde
  rougissent ; contre l'état d'avant les correctifs de la review 1 (`3d01917`),
  quatre des tests neufs ou modifiés rougissent (adresse nue, motif `/api`,
  appelant www ×2) — les tests de refus passent contre lui, ils gardent la
  liste de s'élargir ; une copie plantée de l'adresse ou une lecture
  `env['APP_URL']` / `{ APP_URL } = process.env` fait rougir le test.
- Reviews : `docs/recette/reviews-domaines.md`.

### 6 ter. Constats 2 et 3 de la review 1 : traitement écrit avant la prod

Demandé par le chef de file le 7 décembre 2026, après le merge dans
`staging` (`6b3dc22c`). Corrigés tous les deux, sur le go de Thierry du même
soir : aucun n'est laissé à une acceptation.

**Constat 2 (argent) — les webhooks Stripe des hôtes.** `lib/stripe-hote.js`
fabriquait l'URL du webhook de chaque hôte sur l'adresse publique : dès
l'étape 3 du §6 (`APP_URL` = www), les nouveaux webhooks se seraient
enregistrés sur `www.hotesmart.com`, contre D1 et §3.3, et sur
`hotesmart.com` sans www Stripe n'aurait pas suivi le 308.
- `lib/adresse-publique.js` porte maintenant **deux** adresses :
  `adressePublique()` pour les pages et les liens, `adresseDesWebhooks()` pour
  les webhooks. En production (adresse publique = `www.hotesmart.com`, quelle
  que soit la forme posée dans la variable), `adresseDesWebhooks()` rend
  `https://hotesmart.vercel.app` : le même déploiement, sans DNS extérieur, là
  où pointent déjà tous les webhooks enregistrés. Ailleurs (staging, banc
  local), elle rend l'adresse publique, comme avant le lot.
- `urlWebhook` (enregistrement chez Stripe ET repli manuel affiché à l'hôte)
  la consomme. Les liens de retour du paiement restent sur www (§4.1).
- C'est le **seul** webhook que le code fabrique depuis l'adresse publique
  (mesuré : `git grep` sur `api/` et `lib/`) ; ceux de Channex ont leur cible
  fixe (`DOMAINES_APP`), ceux de Stripe plateforme et Brevo se règlent hors du
  dépôt (§3.3).
- La famille `hotesmart.com` / `hotesmart.fr` est en plus ramenée à www, et
  http forcé en https (reviews 1 et 2) : aucune forme posée dans une variable
  ne fait plus viser une adresse renvoyée.

**Constat 3 — les formes de `/api` renvoyées.** Le motif exclut maintenant
`/api` seul, toute casse (`/API`, `/Api`) et les slashs doublés (`//api`). Le
test reconstruit le motif depuis la règle de `vercel.json` (plus de copie à la
main) et éprouve ces formes.

Contre-épreuve : contre la tête d'avant (`b3104a7e`), les deux tests modifiés
rougissent (webhooks en production, formes de `/api`).

### 6 quater. Le renvoi passe en définitif (308)

**Décision de Thierry du 9 décembre 2026**, après la recette en production du
8 décembre (connexion, lien d'e-mail, liens, webhook Stripe de l'hôte, cron,
retour de paiement : tout conforme). Dans `vercel.json`, la règle de renvoi
des pages de `hotesmart.vercel.app` passe de `permanent: false` (307) à
`permanent: true` (308). Rien d'autre ne change : même motif, même hôte, même
destination ; `/api` n'est toujours jamais renvoyé.

Ce que le 308 change, et pourquoi on l'a gardé en 307 jusque-là :
- les **moteurs de recherche** retiennent un 308 : leur index passe à www, et
  un retour en arrière ne se voit chez eux qu'à leur prochain passage. C'est
  ce qui le rend difficile à défaire ;
- les **navigateurs**, eux, ne le gardent pas : Vercel sert ce renvoi avec
  `cache-control: public, max-age=0, must-revalidate` (mesuré en review 3 sur
  le 307 actuel et sur les 308 que Vercel produit déjà sur cet hôte), donc ils
  redemandent au serveur avant de le réutiliser, et aucun ne réécrit les
  signets. Si Vercel servait un jour ce 308 sans cet en-tête, les navigateurs
  le garderaient aussi ;
- les webhooks n'y sont pour rien : la règle ne couvre aucune forme de `/api`.

Vérification après le merge : `curl -sI https://hotesmart.vercel.app/pages/login`
rend `308`, `location: https://www.hotesmart.com/pages/login` et
`cache-control: public, max-age=0, must-revalidate` ; `/api/cron` rend
toujours 401, sans renvoi. Reviews : `docs/recette/reviews-domaines.md`
(review 3).

### 6 quinquies. D2 appliquée pour `www.hotesmart.fr` (9 décembre 2026)

Accord de Thierry du 9 décembre (« 1 ok »). Dans Vercel, projet `hotesmart`,
réglage du domaine : `www.hotesmart.fr` passe de « Production » à
« Redirect to Another Domain », **308**, vers `www.hotesmart.com`. Aucun code
ne change.

**Avant le réglage, vérifié qu'aucun webhook ne vise `www.hotesmart.fr`.** Un
renvoi posé sur un DOMAINE, dans Vercel, renvoie tout, `/api` compris — à la
différence de la règle de `vercel.json` sur l'ancienne adresse (§6 bis), qui
exclut `/api` — et un webhook ne suit pas un renvoi. Vérifié dans les
tableaux de bord, en lecture seule :
- Brevo (réponses des voyageurs) : `hotesmart.vercel.app/api/inbound-email`
  (`scripts/inbound-webhook-brevo.js`) ;
- Channex : `DOMAINES_APP` (`hotesmart.vercel.app`) ;
- Stripe des logements (compte Coeurdevie65) : en réel sur
  `hotesmart.vercel.app`, en test sur staging ;
- Stripe des abonnements HôteSmart (compte « hotesmart.vercel.app ») : aucune
  destination de webhook, ni en test ni en réel — c'est la **dette 193**.

**Mesuré après le réglage** : `https://www.hotesmart.fr/book/verif-chemin?x=1`
aboutit sur `https://www.hotesmart.com/book/verif-chemin?x=1` — chemin et
requête gardés.

**Fin de D2 : `hotesmart.fr` sans www, appliquée le 10 décembre 2026.**
Accord de Thierry (« go pour le 1 », puis « oui » pour la ligne DNS). Aucun
code ne change.

- **Vercel, projet `hotesmart`** : `hotesmart.fr` ajouté en « Redirect to
  Another Domain », **308**, vers `www.hotesmart.com` (case « Include apex
  and www variants » décochée : `www.hotesmart.fr` était déjà réglé). Même
  contrôle des webhooks qu'au-dessus : aucune des destinations relevées le
  9 décembre ne vise `hotesmart.fr`.
- **IONOS, zone `hotesmart.fr`** : l'enregistrement `A @` pointait déjà vers
  `76.76.21.21`, l'ancienne adresse de Vercel, encore valide — la
  redirection marchait dès l'ajout du domaine. Vercel recommandait sa
  nouvelle adresse : `A @` passé de `76.76.21.21` à `216.150.1.1` (la valeur
  de `hotesmart.com`, §2). **Les 17 autres lignes de la zone sont intactes**,
  dont MX et SPF IONOS (`contact@hotesmart.fr`), DKIM et DMARC, les MX Brevo
  de `reply.hotesmart.fr` et le `CNAME www`. Le domaine `hotesmart.fr` est
  dans un autre compte client IONOS que celui ouvert en premier : chercher
  le bon compte avant de conclure qu'il manque.
- **Mesuré après** : le DNS public (`dns.google`) rend `A = 216.150.1.1`, MX
  IONOS et MX Brevo de `reply` inchangés ; Vercel affiche *Valid
  Configuration* sans recommandation ; `https://hotesmart.fr/x?y=2` aboutit
  sur `https://www.hotesmart.com/x?y=2` — chemin et requête gardés.

**D2 est entièrement appliquée.** Les quatre adresses `hotesmart.com`,
`hotesmart.fr`, `www.hotesmart.fr` et `hotesmart.vercel.app` (pages hors
`/api`, §6 bis) renvoient en 308 vers `www.hotesmart.com`.

## 7. Case performance

Sans objet pour les huit points : aucune requête ni aucun fichier en plus. La
redirection par hôte coûte un aller-retour une seule fois par ancien lien.
Mesure avant/après : sans objet (aucun écran ne change).
