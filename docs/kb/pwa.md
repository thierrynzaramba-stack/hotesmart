# KB — HôteSmart installable sur téléphone (PWA hôte, lot 1)

Lot du 4 novembre 2026, branche `pwa-lot-1`. Objectif : l'hôte installe
HôteSmart sur son téléphone (icône, ouverture plein écran), **sans toucher à
aucune page** — la refonte UI V5 est en cours sur les écrans. Notifications
push : lot 2, plus tard. L'appli **prestataire** (`apps/menages/`, son propre
manifeste `api/manifest.js` et son propre service worker `apps/menages/sw.js`)
n'est pas concernée et n'a pas été touchée.

## 1. Les pièces

| Pièce | Fichier | Adresse servie |
|---|---|---|
| Manifeste | `lib/pwa.js` → `api/pwa.js?f=manifest` | `/manifest.webmanifest` (réécriture) |
| Service worker | modèle `shared/pwa/service-worker.js`, version injectée par `lib/pwa.js` → `api/pwa.js?f=sw` | `/sw.js` (réécriture) |
| Page hors-ligne | `shared/pwa/hors-ligne.html` | `/shared/pwa/hors-ligne` |
| Icônes | `shared/pwa/icone-{192,512}.png`, `icone-maskable-{192,512}.png`, `/apple-touch-icon.png` | statiques |
| Balises + enregistrement | `shared/nav.js` (bloc « installable », en fin de fichier) | — |
| Générateur d'icônes | `scripts/pwa-icones.js` (rsvg-convert) | non déployé |

**Remplace l'ancien PWA « HoteSmart Tarifs »** (`manifest.webmanifest`,
`sw.js` et `icon-{192,512}.png` à la racine, commit a2be237e) : son
`start_url` `/m/calendrier` redirige vers `/calendrier` depuis le 13 octobre
2026, et son `sw.js` mettait les pages HTML en cache. Le nouveau service
worker vit à la **même adresse** `/sw.js` : un téléphone qui avait l'ancien
reçoit le nouveau à sa prochaine visite, et l'activation purge l'ancien cache
(`hotesmart-shell-v1`).

## 2. Le service worker — les règles, et pourquoi

1. **Pages HTML (navigations) : réseau uniquement.** Jamais lues ni écrites
   dans le cache. La recette voit toujours la production réelle, et une page
   déployée s'affiche dès le premier chargement — même avant que le téléphone
   ait pris le nouveau service worker. Préchargement de navigation activé : la
   requête part pendant le réveil du service worker, qui ne coûte donc pas son
   temps de démarrage. Si le réseau échoue : la page hors-ligne.
2. **`/api/`, Supabase, et tout le reste : pas de `respondWith`.** Le
   navigateur fait exactement comme sans service worker.
3. **Liste POSITIVE** (`STATIQUES` + la police) : `theme.css`, `ui.css`,
   `icons.svg`, `logo.svg`, `i18n/i18n.js`, `langues.json`, `fr/en/es.json`,
   la feuille Google Fonts et ses fichiers de police. Stratégie **réseau
   d'abord**, copie pour le hors-ligne seulement, rangée sous son ADRESSE
   seule. Jamais en cache : une réponse HTML (sauf la page hors-ligne
   elle-même), opaque, `no-store`, `private` (sauf chez Google Fonts, dont la
   feuille de police est `private` parce qu'elle varie selon le navigateur —
   constat de review), ni une adresse portant un paramètre autre que `v`.
   `i18n.js` est dans la liste parce que la page hors-ligne en a besoin pour
   se traduire ; c'est un fichier du dépôt, identique pour tous.
4. **Clé de cache = `hotesmart-pwa-<SHA du déploiement>`.** Un navigateur ne
   réinstalle un service worker que si ses OCTETS changent : `api/pwa.js`
   injecte `VERCEL_GIT_COMMIT_SHA` (repli `VERCEL_DEPLOYMENT_ID`, puis
   `local`) dans le modèle, donc chaque déploiement en produit un nouveau, qui
   précharge le hors-ligne du nouveau déploiement et purge l'ancien.
   Vérification en une commande : `curl -s <site>/sw.js | head -1` affiche le
   SHA du déploiement servi.
5. **Purge à l'activation** : `hotesmart-pwa-*` autres que le courant, et
   `hotesmart-shell-v1`. **Jamais `hotesmart-clean-*`** (appli prestataire) :
   le Cache Storage est partagé par toute l'origine.
6. **Le cache se reconstitue** après chaque navigation réussie s'il a disparu —
   l'activation de `apps/menages/sw.js` efface tous les caches qui ne sont pas
   le sien (dette 130).
7. **Notifications push (lot 2a, §8).** Les écouteurs permis sont `install`,
   `activate`, `fetch`, `push`, `notificationclick` et
   `pushsubscriptionchange`, et eux seuls (testé). Chaque push **affiche**
   une notification, même illisible ; le toucher n'ouvre jamais hors du site.
   Jusqu'au lot 1, la règle était « aucune notification push » : elle a
   changé exprès.

### Pourquoi une fonction, et pas des fichiers statiques

`vercel.json` n'a pas d'étape de build (`buildCommand` vide) : aucun fichier
statique ne peut connaître le SHA du déploiement, et un manifeste statique
serait une COPIE des couleurs de `theme.css`. `api/pwa.js` lit les deux au
runtime (`includeFiles` dans `vercel.json`). ⚠ Vercel sert le **système de
fichiers avant les réécritures** : un `sw.js` ou un `manifest.webmanifest`
statique à la racine masquerait la fonction — les tests refusent leur retour.

Cache : `public, max-age=0, must-revalidate, s-maxage=3600`. Le navigateur
revalide toujours (et les mises à jour de service worker contournent de toute
façon son cache HTTP : `updateViaCache: 'none'`). Le CDN garde une heure, et sa
clé de cache inclut l'URL unique du déploiement (doc Vercel, « Cache keys ») :
un nouveau déploiement ne sert jamais la réponse de l'ancien. Endpoint public
par nature, **déclaré** dans `tests/cache-prive-endpoints.test.js`
(`PUBLIC_ATTENDU`, plafond des endpoints sans garde levé à 10 en le nommant).

## 3. Le manifeste

Nom et nom court « HôteSmart », `id` et `start_url` `/dashboard` (réécrit vers
`pages/aujourdhui`), `scope` `/`, `display: standalone`. `theme_color` et
`background_color` = le jeton **`--surface`** du bloc `:root` clair de
`shared/theme.css` (le blanc des écrans V5 — même décision que l'appli
prestataire, commit 04a733c4). Changer de jeton : `JETONS` dans `lib/pwa.js`,
une ligne. Une couleur non résolue (`var(--…)`, `rgba()`) est refusée : le
navigateur l'ignorerait en silence.

**Icônes.** Générées depuis `shared/logo.svg` par `node scripts/pwa-icones.js`
(paquet `librsvg2-bin`). « any » = le logo arrondi ; « maskable » et iPhone =
le même logo, fond porté aux bords (Android découpe sa forme, iOS remplit de
noir le transparent). Le symbole tient dans le cercle de sécurité (40 %),
mesuré pixel par pixel. **Changer le logo sans relancer le script fait rougir
`tests/pwa-icones.test.js`** (empreinte dans `shared/pwa/icones-source.json`).

## 4. Les balises (nav.js)

Il n'existe pas d'en-tête HTML commun et `pages/` ne bouge pas pendant la
refonte : `nav.js`, chargé par les sept écrans V5, est l'en-tête commun de
fait. Il pose une fois dans `<head>` : `link rel=manifest`
(`crossorigin=use-credentials`), `apple-touch-icon`, `mobile-web-app-capable`,
`apple-mobile-web-app-capable` / `-status-bar-style` (`default`) / `-title`,
et `theme-color` lu dans la charte au chargement. Une balise déjà présente
n'est pas doublée. Le service worker s'enregistre **après** `load`, portée `/`,
`updateViaCache: 'none'` ; jamais depuis une page (testé).
`/apple-touch-icon.png` à la racine sert aussi de repli iOS sur les pages qui
ne chargent pas `nav.js`.

## 5. Case PERFORMANCE (CLAUDE.md, huit points)

1. Endpoint d'écran : sans objet (aucune donnée d'écran).
2. Donnée non urgente : sans objet (aucune donnée affichée).
3. Cache navigateur à clé compte : sans objet — **le service worker ne met
   aucune donnée de compte en cache**, ni code d'accès, ni paiement ; testé
   par inventaire complet du cache avec canaris.
4. `private, no-store` : sans objet (aucune donnée de compte servie) ; le
   service worker refuse de copier toute réponse `private` / `no-store`.
5. Statiques : les PNG ne se chargent qu'à l'installation ; manifeste et
   service worker revalidés à chaque fois, servis par le CDN.
6. Lecture tronquée : sans objet.
7. Budget : **zéro requête bloquante ajoutée**. Les balises sont posées sans
   requête ; le navigateur lit le manifeste (572 octets) quand il évalue
   l'installation ; `/sw.js` (≈ 7,8 Ko) est vérifié après le chargement, à
   chaque navigation, depuis le CDN. Navigations : préchargement activé.
8. Mesure (fichiers du dépôt, non compressés) : `nav.js` 9 563 → 12 727
   octets (+3 164). Préchargement du hors-ligne : **11 requêtes, ≈ 330 Ko non
   compressés, une fois par déploiement et par téléphone installé**, après le
   chargement de la page (dont les trois dictionnaires, ≈ 125 Ko : la page
   hors-ligne doit parler la langue de l'hôte, que le service worker ne
   connaît pas). Non mesuré en production à la date du lot : à relever en
   recette (onglet Réseau).

## 6. Recette (Thierry, sur staging)

Sur l'adresse staging (`hotesmart-staging…`), connecté avec le compte test.

1. **Android, Chrome** : ouvrir l'accueil → menu ⋮ → « Ajouter à l'écran
   d'accueil » (ou « Installer l'application »). L'icône posée est le logo
   HôteSmart (fond bleu nuit, toit ambre, ô blanc), nom « HôteSmart ».
2. **iPhone, Safari** : ouvrir l'accueil → Partager → « Sur l'écran
   d'accueil ». Même icône, même nom.
3. Ouvrir depuis l'icône : **plein écran**, sans barre d'adresse, sur
   l'accueil « Aujourd'hui ». Barre système blanche.
4. **Mode avion**, puis changer d'écran : page « Vous êtes hors connexion »
   avec le logo et « Réessayer ». Tester une fois en anglais ou en espagnol
   (langue changée dans le menu ≡).
5. **Réseau rétabli**, « Réessayer » : la vraie page revient.
6. **Après un déploiement sur staging** (le chef de file en fera un) : rouvrir
   l'appli installée → la page affichée est la nouvelle, sans rien vider.
   Contrôle technique pour le chef de file : `curl -s <staging>/sw.js | head -1`
   porte le SHA du nouveau déploiement.
7. À la fin : supprimer l'icône staging du téléphone (elle s'appelle elle
   aussi « HôteSmart »).

⚠ **iPhone : la première ouverture depuis l'icône peut demander de se
reconnecter.** Une appli posée sur l'écran d'accueil d'iOS a son propre
stockage, séparé de Safari : la session ouverte dans Safari ne la suit pas.
Ce n'est pas une panne — se connecter une fois dans l'appli suffit.

⚠ **Android : un téléphone qui a l'ancienne appli « HoteSmart Tarifs » (icône
« Tarifs ») propose « Ouvrir » au lieu d'« Installer ».** Constaté par Thierry
en recette de production du lot 1. Cause probable, non prouvée : l'ancien
manifeste (§1) couvrait tout le site (`scope` `/`) sous un autre identifiant
(implicite, `/m/calendrier`, contre `id` `/dashboard`). Le remède, dans
Chrome : Paramètres → Paramètres des sites → Données stockées →
`hotesmart.vercel.app` → « Effacer et réinitialiser ». Puis rouvrir
l'accueil : Chrome propose « Installer ». Ce geste efface toutes les données
du site sur ce téléphone : la session (il faut se reconnecter), le compte
choisi, et aussi celles de l'appli prestataire, qui vit sur le même site — son
lien d'accès et sa file d'actions hors ligne pas encore envoyées. **Ne pas le
faire sur un téléphone où l'appli prestataire a des actions en attente.**

Contrôle technique (chef de file) : `curl -sI '<feuille Google Fonts>' | grep -i
cache-control` doit rendre `private, …` — c'est l'hypothèse de l'exception
ci-dessus (§2.3), mesurée par la review via la documentation, non par requête
(le proxy de la session l'interdisait).

## 7. Limites connues

- Le garde-fou de CLAUDE.md « PWA hôte = V2 (après 10+ clients payants) » est
  **levé** par décision de Thierry du 4 novembre 2026, et réécrit dans le même
  lot (section « GARDE-FOUS PRODUIT »).

- Les balises ne sont posées que par les écrans qui chargent `nav.js` (les
  sept écrans V5) : on installe depuis l'accueil. Dette 131.
- `theme-color` est lu au chargement ; aucun écran hôte ne change de thème en
  cours de page aujourd'hui.
- Le service worker contrôle aussi les pages non V5 de l'hôte (portée `/`) :
  réseau seul, page hors-ligne en cas d'échec — aucun autre effet.

## 8. Lot 2a — les notifications push : le socle (7 novembre 2026)

Spec : `docs/specs/spec-pwa-lot2-notifications.md` (décisions de Thierry du
7 novembre, §13). Le lot 2a pose le socle : **on s'abonne et on reçoit une
notification d'essai**. Le tableau des événements, le mode « urgence
seulement » et les contacts libres sont au lot 2b ; les quatorze événements au
lot 2c.

| Pièce | Fichier |
|---|---|
| Table des appareils abonnés | `migrations/2026-11-07-push-abonnements.sql` (`push_abonnements`, adresse d'envoi UNIQUE et normalisée, RLS sans politique : le navigateur n'y lit ni n'écrit rien) |
| Writer unique | `lib/push/abonnements.js` (validation de l'adresse, plafond de 10, reprise d'un appareil par le dernier abonné) |
| Envoi | `lib/push/envoyer.js` (`web-push` 3.6.7, CommonJS, `generateRequestDetails()` + `fetch`, délai 5 s, `redirect: 'error'`, corps annulé, 404/410 = abonnement supprimé) |
| Endpoint | `api/push.js` (GET état, POST `abonner` / `essai`, DELETE) |
| Service worker | `shared/pwa/service-worker.js` (`push`, `notificationclick`, `pushsubscriptionchange`) |
| Navigateur | `shared/push-appareil.js` (abonner, oublier, vérifier l'appareil à chaque page) |
| Écran | `/settings`, onglet « Notifications » |
| Clés | `scripts/pwa-cles-push.js`, lancé par Thierry sur son PC |

**Les règles, et pourquoi :**
1. **L'adresse d'envoi n'est acceptée que chez les services connus**, en
   `https` : Google `fcm.googleapis.com`, Apple `*.push.apple.com`, Mozilla
   `updates.push.services.mozilla.com`, Microsoft `*.notify.windows.com`. Le
   serveur appelle cette adresse : sans liste, n'importe quel utilisateur
   connecté lui ferait appeler n'importe quoi.
2. **Un appareil n'est jamais abonné pour deux personnes.** L'adresse est
   unique en base, et la ligne passe au dernier abonné.
3. **La déconnexion oublie l'appareil** (`purgerCachesLocaux`, donc les
   chemins qui ferment une session) : le serveur s'il répond en 3 s, puis le
   navigateur **toujours**. Exception : le changement d'utilisateur de
   `requireAuth` appelle la purge **sans** l'appareil, parce que c'est
   `verifierAppareil` qui y décide. **À chaque page protégée** (`requireAuth`,
   seulement si la permission est accordée), un appareil abonné pour une autre
   personne est désabonné, sans appel réseau.
4. **Chaque push affiche une notification**, même illisible (sinon Safari
   retire l'abonnement). Le message est au format déclaratif
   (`web_push: 8030`), jamais `mutable` : l'adresse ouverte au toucher est
   construite par le serveur, en chemin du site, **résolu** sur une origine
   témoin (« /\t/evil.example » se résolvait ailleurs).
5. **La demande de permission est la première attente du clic** : sur
   iPhone, une demande qui ne suit pas le geste est ignorée.
6. **`pushsubscriptionchange` n'écrit rien au serveur** (pas de session dans
   le service worker). La page suivante voit que l'empreinte de l'abonnement a
   changé et le renvoie par le POST, avec les mêmes contrôles.
7. **La clé privée ne s'affiche jamais.** Le script ne dit que le nom de
   chaque variable et sa longueur, et refuse d'écraser des clés déjà posées
   sans `--remplacer` (changer de clé désabonne tout le monde). Il exige
   `--scope` (l'équipe Vercel) et un `npm install` fait sur le PC, et il
   supprime son dossier temporaire sur tous les chemins, refus compris.

**Variables Vercel** (production de chaque projet) : `PUSH_VAPID_PUBLIC`,
`PUSH_VAPID_PRIVATE`. Le contact exigé par Apple est `FOUNDER_EMAIL`, et à
défaut l'adresse du site (`APP_URL`) : staging n'a pas `FOUNDER_EMAIL`. Sans
les deux clés, `/settings` dit « pas encore activées » et rien ne part.

**Ce qui n'est pas dans le 2a, et c'est voulu :**
- le retour au bon écran après une reconnexion (`next` dans
  `components/auth-guard.js`) : au lot 2c, avec les notifications qui ouvrent
  un écran précis. L'essai ouvre `/settings` ;
- après un changement de clé, le réabonnement se fait en touchant
  « Recevoir les notifications » dans `/settings` (l'abonnement fait avec
  l'ancienne clé y est défait), pas encore tout seul à l'ouverture ;
- l'e-mail quand le dernier appareil disparaît : au lot 2c, avec le
  remplacement du SMS ;
- l'explication « installer et s'abonner sur iPhone » dans `pages/guide.html`
  (spec §6) : elle touche `pages/`, hors de l'accord du 7 novembre (qui vise
  `/settings` et le tiroir de Messages) — à demander ;
- la mesure avant/après de la case performance (spec §10.8) : sur staging,
  après le déploiement du lot.

**Recette (Thierry, sur staging, après la migration et les clés)** :
1. Android, Chrome, appli installée : `/settings` → Notifications →
   « Recevoir les notifications sur cet appareil » → accepter.
2. « M'envoyer un essai » : la notification arrive, téléphone verrouillé
   compris ; la toucher ouvre l'onglet Notifications.
3. Se déconnecter, se reconnecter : l'appareil n'est plus abonné.
4. iPhone : avec le point 2 reporté de la recette du lot 1 (§6), en une fois
   (décision du 7 novembre).

## 9. Lot 2b — les réglages de la personne (8 novembre 2026)

Spec : `docs/specs/spec-pwa-lot2-notifications.md` §15 (décisions du 7 novembre
au soir, §13 : Q21 à Q24). Le 2b pose **ce que chaque personne règle** ; rien
n'envoie encore selon ces réglages, c'est le 2c qui branche les événements.
**Recetté sur staging seul** ; la production reçoit 2b et 2c ensemble (Q24).

| Pièce | Fichier |
|---|---|
| Table des réglages | `migrations/2026-11-08-notifications-reglages.sql` (`notifications_reglages`, une ligne par PERSONNE, RLS sans politique) |
| Catalogue des quatorze événements | `lib/notifications/catalogue.js` (seule liste ; l'écran la reçoit du serveur) |
| Writer unique | `lib/notifications/reglages.js` (défauts, validation, tableau et langue écrits sans s'écraser) |
| Heures calmes | `lib/notifications/plages.js` (réutilise `plageDeNuit` de `lib/guestflow/sourdine.js`, sans le modifier) |
| Décision | `lib/notifications/decision.js` (maintenant ou fin de plage, pour une personne et un événement) |
| Endpoint | `api/push.js` (GET rend aussi le tableau, les plages, la langue ; POST `reglages`, `langue`) |
| Navigateur | `shared/push-appareil.js` (`plateforme`, `bloquee`, `enregistrerReglages`, `enregistrerLangue`), `shared/langue-personne.js` |
| Écran | `/settings`, onglet « Notifications » : « Quand vous prévenir », « Heures calmes » |
| Langue | `shared/nav.js`, le sélecteur du menu ≡ |
| Guide | `pages/guide.html` §14 (`#appli`) |

**Les règles, et pourquoi :**
1. **Une personne sans ligne a les défauts** (Q23) : notification et e-mail,
   pas de SMS, urgent a, b, h, j, aucune plage, français. La ligne ne range
   que les événements enregistrés : un événement ajouté au catalogue prend ses
   défauts chez tout le monde, sans migration.
2. **La langue vit dans la ligne de la personne, pas sur `profiles`** :
   `profiles` porte une ligne par couple (compte, membre).
3. **Le jour d'une plage est celui où elle commence** : « 22:00 → 07:00, le
   vendredi » couvre la nuit du vendredi au samedi. L'écran et le guide le
   disent.
4. **Des plages qui se suivent font une seule attente**, jusqu'au premier
   instant libre. **Une semaine sans un moment libre est refusée**
   (`aucun_moment_libre`) : ce qui n'est pas urgent n'arriverait jamais.
5. **Le séjour en cours compte le jour du départ** : le matin du départ, le
   voyageur est là. Les jours (arrivée aujourd'hui, demain) sont ceux de Paris.
6. **Chacun ne lit et n'écrit que SES réglages** : l'endpoint prend la
   personne dans la session, jamais dans le corps.
7. **Retirer la surréservation des urgences, ou tous ses canaux, se
   confirme** : c'est la seule alerte qui ne se rattrape pas.
8. **Un brouillon modifié n'est jamais écrasé** quand l'onglet relit le
   serveur après un geste sur les appareils.
9. **Bloquées (Q21)** : dès l'ouverture, le chemin exact de l'appareil
   (Android avec Chrome : Chrome → ⋮ → Paramètres → Paramètres des sites →
   Notifications ; un autre navigateur Android : ses autorisations des sites ;
   iPhone et iPad : Réglages → Notifications → HôteSmart ; ordinateur : l'icône
   à gauche de l'adresse), l'adresse du site ouvert (jamais en dur), et le lien
   vers le guide. Au retour sur l'onglet, l'état se relit si la permission a
   changé (comparaison locale, sans réseau sinon).
10. **La langue s'enregistre sur le geste du menu ≡ seulement** : aucun appel
    ajouté au chargement d'une page. ⚠ **Et AVANT le changement de langue de
    la page** (recette du 7 novembre) : plusieurs écrans se rechargent sur
    `i18n:changed`, et le rechargement coupait l'enregistrement (appareil
    repassé en français, serveur resté en anglais). `shared/nav.js` attend
    l'enregistrement, au plus 1,5 s, et l'envoi part en `keepalive`.
11. **Une fin de plage dans le trou du passage à l'heure d'été finit au saut**
    (constat de review) : la nuit où l'horloge saute de 2 h à 3 h, une fin à
    2 h 30 n'existe pas, et `plageDeNuit` rend un instant d'AVANT (1 h 30,
    parfois déjà passé). `lib/notifications/plages.js` corrige au saut (3 h)
    sans toucher `sourdine.js`. ⚠ `lib/guestflow/sourdine.js` a le même défaut
    pour la décision 7 (mesuré : à 1 h 45 avec une fin à 2 h 30, l'échéance
    rendue est 1 h 30) — signalé au fil messagerie, qui tient ce fichier.
12. **Une case cochée pendant un enregistrement n'est pas effacée** : la
    réponse ne remplace le brouillon que s'il n'a pas bougé depuis le clic.
13. **Des réglages illisibles ne font pas tomber les appareils** : le GET sert
    les appareils et dit `reglages_indisponibles`.

**Ce qui est au 2c, et pourquoi** : les contacts libres, la reprise des listes
d'`agent_alert_config`, le déménagement du bloc « Alertes » de Messages, la
file d'attente et sa passe de cron, les quatorze événements branchés, le
remplacement du SMS, l'e-mail du dernier appareil, `next` dans
`components/auth-guard.js`. Sans la bascule d'envoi, ces réglages ne feraient
rien.

**Recette (Thierry, sur staging, après la migration)** :
1. `/settings` → Notifications : le tableau des quatorze événements, la
   notification et l'e-mail cochés, le SMS décoché, « Urgent » sur la
   surréservation, l'urgence de l'assistant, le ménage sans personne et le
   code d'accès non résolu.
2. Cocher un SMS, ajouter une plage (22:00 → 07:00, du lundi au vendredi),
   « Enregistrer », recharger : tout est resté.
3. Décocher « Urgent » sur la surréservation : la question s'affiche ;
   « Annuler » remet la case.
4. Changer la langue au menu ≡ d'une page V5 : rien ne change à l'écran de
   `/settings` (la langue sert aux notifications du 2c), mais la valeur est
   enregistrée — vérifiée par moi en base.
5. Android : bloquer les notifications du site dans Chrome, rouvrir l'onglet :
   le chemin exact s'affiche, avec le lien vers le guide.

## 10. Lot 2c-1 — le point d'envoi unique (8 novembre 2026)

Spec : `docs/specs/spec-pwa-lot2-notifications.md` §16 (décisions Q25 à Q28).
Branche `pwa-lot-2c1-envoi`, partie de `pwa-lot-2b-reglages`. La production
reçoit 2b et tout le 2c ensemble (Q24).

| Pièce | Fichier |
|---|---|
| Point d'envoi | `lib/notifications/notifier.js` (destinataires → réglages → décision → envoi ou file) |
| Destinataires | `lib/notifications/destinataires.js` (titulaire par `is_owner`, membres par `niveauEffectif` et `dansPerimetre`, jamais un accès par lien) |
| Envoi immédiat | `lib/notifications/envoi.js` (notification, e-mail plateforme, SMS clé du compte seulement sans appareil, dernier appareil) |
| File d'attente | `migrations/2026-11-08-notifications-file.sql`, writer unique `lib/notifications/file.js`, passe `notifications_file` du cron |
| Textes | `lib/notifications/textes.js` (fr, en, es ; le 2c-1 rédige la surréservation) |
| Premier émetteur | `lib/cron-overbooking.js` (la surréservation) |
| Retour au bon écran | `components/auth-guard.js` (`next` vers la page de connexion) |
| Essai sur soi | `POST /api/push` `essai_evenement`, `vider_ma_file` |

**Les règles, et pourquoi :**
1. **Seize événements** (Q27 : « Évaluation du voyageur à faire », trouvée à
   l'inventaire ; et depuis le 8 décembre 2026, **p** « Dates d'un événement à
   préciser », groupe « Prix », domaine `reglages` en écriture — le rappel des
   événements à date variable, `docs/kb/evenements-yield.md` §10), et deux
   exceptions aux défauts : le SMS de la surréservation coché (Q26), l'e-mail
   du message d'un voyageur décoché (Q28).
2. **Les droits se relisent à chaque envoi.** La surréservation va à qui peut
   l'acquitter (`reservations` en écriture) ; un événement sans domaine (k) au
   titulaire seul.
3. **La notification remplace le SMS** (Q11) : jamais de SMS à qui a un
   appareil abonné, même si la notification est décochée pour l'événement.
   **Mais une notification qui n'a atteint AUCUN appareil ne remplace rien**
   (5xx, délai, 403 après un changement de clé) : le SMS part (constat de
   review). **Ne pas savoir vaut « sans appareil »** (lecture en panne, clés
   absentes) : un SMS de trop plutôt qu'une surréservation manquée. Ce que le
   titulaire a coupé sur le profil d'une personne (`notify_sms`,
   `notify_email`) ne part pas : le SMS est payé par SA clé.
4. **Le dernier appareil** (Q13) : quand tous les appareils d'une personne
   répondent 404 ou 410, elle reçoit un e-mail, et le SMS coché part dès cet
   envoi.
5. **La file est rédigée dans la langue de la personne** au moment où
   l'événement arrive, **sans ses coordonnées**. **Un sujet = une ligne** : la
   relance d'une surréservation remplace sa ligne ; ce qui part MAINTENANT
   retire la ligne du même sujet qui attendait ; une alarme éteinte ou
   acquittée retire la sienne chez tout le compte.
6. **À la sortie de la file** (constats de SÉCURITÉ de review) : **regroupé
   par personne ET par compte** — jamais le bien d'un compte par les
   coordonnées ou la clé SMS d'un autre ; **les droits et les coordonnées se
   relisent** — une personne désactivée, ou qui a perdu le domaine ou le bien,
   ne reçoit rien ; **chaque canal ne porte que ses lignes**.
7. **Une ligne ne part qu'une fois** : la passe relit les droits, PUIS la
   SUPPRIME en la prenant, groupe par groupe, au moment d'envoyer. Une relecture
   des droits en panne laisse le groupe en base. Budget : 30 envois par passe,
   pas de nouveau groupe sous 20 s de reste ; ce qui n'a pas commencé RESTE en
   base. Ce que la marge ne garantit pas : un groupe commencé peut durer plus
   qu'elle (5 s par appareil muet) — si le cycle est tué pendant lui, lui seul
   est perdu. **La file en panne ne rend personne muet** : l'alerte part tout de
   suite. **Ce qui vient de partir** (et seulement s'il est parti) retire la
   ligne du même sujet qui attendait. **Ce qui sort des heures calmes sonne
   toujours** (`rappel`, recette du 8 novembre) : sans cela, il remplaçait en
   silence une notification du même sujet encore affichée — envoyé, accepté,
   jamais vu.
8. **Un essai se dit essai** (« Essai — », « Test — », « Prueba — »), sur un
   logement fictif, ne va qu'à l'appelant (`seulement`), et **en notification
   seule — e-mail « dernier appareil » compris** : l'e-mail du profil se réécrit
   librement (policy `profiles_write`), un essai qui écrit serait un relais vers
   n'importe quelle adresse (deux constats de SÉCURITÉ, les deux reviews).
   La ligne en file range l'identifiant ET la référence du bien : le périmètre se
   relit sur le bien à la sortie.
9. **Après une reconnexion, on revient à l'écran demandé** : `requireAuth`
   passe la page en `next` ; `pages/login.html` la filtre (chemin du site
   seulement) ; la page de connexion n'est jamais un `next`.

**Limites connues** (review du 8 novembre) :
- **Une adhésion se forge par la policy `profiles_write`** : un titulaire peut
  écrire une ligne « membre accepté » au nom d'un tiers dont il connaît
  l'identifiant, et ses notifications partiraient sur les appareils de ce
  tiers. La cause est antérieure au lot (la même ligne ouvre déjà le compte au
  tiers) : **dette 135** du registre (docs/kb/dettes-v1.md), corrigée dans un
  lot à part après le 2c, sur go de Thierry (décision B du 8 novembre).
- Une personne qui a décoché la notification d'un événement et coché le SMS,
  avec un appareil abonné mort, ne reçoit pas le SMS de cet événement : ses
  appareils sont comptés, pas sondés. Le premier événement envoyé en
  notification nettoie l'appareil mort (et la prévient, Q13).
- L'écran ouvert par la notification de surréservation (`/pages/aujourdhui`)
  ne choisit pas le compte : un membre de plusieurs comptes y arrive sur son
  compte courant.

**Recette sur staging (pas de cron)** : l'essai et « vider ma file » se
lancent depuis l'onglet Notifications ouvert (console du navigateur, avec la
session), ou par moi dans le navigateur de Thierry.

## 11. Lot 2c-2 — les autres événements (8 novembre 2026)

Branche `pwa-lot-2c2-evenements`, partie de `pwa-lot-2c1-envoi`. Un commit par
domaine, chacun avec sa review. Les listes d'`agent_alert_config` restent
servies jusqu'au lot 2c-3, qui les reprend en contacts : la production reçoit
2b et tout le 2c ensemble (Q24), elle ne voit jamais l'état intermédiaire.

### 11.1 Réservations (f, g, j)

| Événement | Émetteur | Sujet, écran |
|---|---|---|
| f Nouvelle réservation | `lib/booking-changes-dispatch.js`, consommateur « 3 ter » | `resa:<id>`, `/calendrier` |
| g Annulation ou modification | idem | `resa:<id>` (remplace la vente, sonne), `/calendrier` |
| j Code d'accès non résolu | `lib/alert-notify.js` `alertMissingAccessCode` | `code:<id>`, `/pages/messages` |

**Les règles, et pourquoi :**
1. **Une réservation ancienne n'est pas une nouvelle réservation.** Un bien
   qu'on connecte, une migration, un `demapped` font arriver des `new` pour des
   séjours vendus depuis longtemps. f ne part que pour une vente **récente** :
   date de vente **fiable** (une importée porte la date de migration), de trois
   jours au plus (`dateDeVente`, lib/yield/eclatement.js). Une date inconnue ne
   prévient pas : la plateforme a déjà prévenu l'hôte.
2. **« Annulée » veut dire annulée.** `cancelled` couvre aussi une réservation
   passée en blocage ou revenue en demande : le ménage doit le savoir, l'hôte ne
   reçoit pas « réservation annulée » pour son propre blocage.
3. **Une modification dit ce qui a changé** — les quatre champs du cœur
   (arrivée, départ, adultes, enfants), jamais un montant.
4. **Dix annulations ou modifications au plus par compte et par cycle.** Le
   reliquat ne part pas, et il est **tracé comme un échec** (`processing_errors`,
   incident fondateur) : une rafale est une anomalie. Le plafond borne un cycle,
   pas une journée. Les ventes n'y entrent pas : leur garde est la date de vente.
5. **Une réservation directe** : le titulaire reçoit le relevé détaillé
   (`lib/notif-hote-resa.js`, coordonnées du voyageur, prix, conditions) ; l'e-mail
   court du point d'envoi lui est retiré (`exclusions` du notifier) **quand ce
   relevé est parti ou attend dans la file**, et seulement alors. La notification
   reste. **Le relevé suit les réglages du titulaire pour l'événement f
   (Nouvelle réservation)** (décision de Thierry du 8 novembre,
   `lib/notifications/releve.js`) : e-mail décoché → pas de relevé ; heures
   calmes → la file (`releve:<id>`), d'où il part **seul**, au titulaire seul,
   jamais fondu dans le message regroupé ; la ligne ne porte que les références,
   la réservation et le bien se **relisent** sur le compte de la ligne à la
   sortie (défaite pendant la nuit → rien), et les réglages aussi (e-mail
   décoché pendant la nuit → rien). La file en panne ne rend pas muet : il part
   tout de suite. **Un relevé différé ne se perd jamais en silence** : une
   lecture ratée le remet dans la file ; un envoi raté lève l'incident
   `notif_hote_non_envoyee`, comme le chemin immédiat ; chaque relevé passe le
   budget de la passe, et ce qui n'a pas le temps de partir revient dans la
   file. Ce que la marge ne garantit pas : un relevé commencé, si le cycle est
   tué pendant lui, a posé sa sentinelle et ne repartira pas.
6. **Le code non résolu relit son bien** : les appelants passent la référence
   provider, et un membre peut avoir son périmètre en UUID. **Une référence
   Channex a la forme d'un UUID** : on cherche d'abord par la référence, puis par
   l'identifiant. L'ancien « e-mail de repli au titulaire » est remplacé.
7. **Les textes ne laissent jamais de trou** : une annulation Channex arrive
   parfois sans dates ni voyageur (« Un voyageur : réservation annulée. ») ; le
   prénom, tapé par un visiteur pour une réservation directe, est borné à
   40 caractères ; le canal se dit par `canalNormalise` (« Booking.com »,
   « Airbnb », « Direct »), jamais par l'orthographe du partenaire.
8. **Chaque événement rédigé a son essai** (`essai_evenement`, logement fictif).

**Limites connues :**
- **Jusqu'au 2c-3, double e-mail possible pour j** : si l'adresse du titulaire
  figure aussi dans les listes de la configuration d'alertes, il reçoit les
  deux, et celui de la configuration ne suit pas ses réglages.
- **Une annulation Channex sans dates** part sans séjour : la décision « fin de
  plage » ne sait pas que l'arrivée est proche. La cause est en amont (le
  snapshot fusionné perd les dates), hors du lot.
- **L'e-mail du titulaire vient de son profil** (`is_owner`), plus de
  l'adresse de connexion : un profil sans e-mail ne reçoit pas d'e-mail.
- **Le relevé va au titulaire seul**, jamais aux membres qui ont le domaine
  `reservations` : il porte les coordonnées du voyageur. Les membres reçoivent la
  notification et l'e-mail courts.
- **Le notifier tourne dans la boucle du dispatcher** : un appareil muet coûte
  jusqu'à 5 s, et le budget du dispatcher se vérifie entre deux événements.

### 11.2 Messages (b, c, d, e, k)

Un module, `lib/notifications/evenements-messages.js`, appelé par **son**
émetteur pour chaque événement ; aucun ne lève (un émetteur de messagerie ne
s'arrête jamais pour une notification).

| Événement | Émetteur | Sujet, écran |
|---|---|---|
| b Urgence de l'IA | `lib/cron-classify.js`, escalade `intervention` (si elle s'est écrite) | `conv:<id>`, `/pages/messages?conv=<id>` |
| c Information manquante | idem, escalade `info_unknown` ; et l'arrêt de l'agent au plafond d'appels | `conv:<id>`, idem |
| d Réponse à valider | idem, proposition posée en validation ; réponse automatique non délivrée ; et `lib/guestflow/brouillons-dus.js` quand une réponse différée est rendue à l'hôte (non délivrée, annulée par une garde, vide) | `conv:<id>`, idem |
| e Nouveau message | `lib/record-message.js`, le writer unique de `messages` | `conv:<id>`, idem |
| k Pause automatique | `lib/cron-alerting.js`, coupe-circuit | `pause:<ref>`, `/pages/messages?conv=<id>&volet=ia` |

**Les règles, et pourquoi :**
1. **UNE notification par conversation** (décision de Thierry du 9 novembre
   2026) : b, c, d et e portent le **même sujet**, `conv:<réservation>`. La plus
   récente remplace l'autre — « Nouveau message de Marie », puis « Réponse à
   valider » à sa place — et **sonne** : chacune dit quelque chose de neuf
   (l'anti-rejeu de l'agent garantit qu'un appel = un contenu neuf). Dans la
   file (heures calmes), la plus récente remplace aussi la ligne qui attendait.
2. **Le bien et le prénom, jamais le texte** (spec §7, Q6) — ni le message du
   voyageur, ni le résumé de l'IA : le module ne les reçoit même pas. « Voyageur »
   (le repli de la messagerie sans nom) n'est pas un prénom : la phrase dit
   « un voyageur » dans la langue de la personne.
3. **e part du writer unique**, après une **insertion réelle** d'un message de
   voyageur : jamais un doublon, jamais un écho réconcilié, jamais un sortant.
   Webhook, import récurrent et e-mail entrant passent tous par là (« le cœur
   d'abord »). **Un message de plus de six heures ne prévient pas** : un import
   de rattrapage écrit des messages anciens.
4. **Ce qui prévient existe** : b, c et d ne partent que si leur tâche s'est
   écrite (une insertion refusée est rejouée au cycle suivant et prévenait à
   chaque fois).
5. **Une réponse différée annoncée « elle partira seule » est suivie** : partie,
   l'annonce qui attend en file est **retirée** (seulement elle : un nouveau
   message arrivé depuis reste) ; rendue à l'hôte, « Réponse à valider » la
   remplace.
6. **k au titulaire seul** (domaine `null`), **à la bascule seulement**, sur le
   volet des réglages de l'IA **du bien en pause** (le fil qui l'a déclenchée).
   L'« e-mail explicatif » que `docs/kb/alertes.md` §3 annonçait n'existait pas
   dans le code : ligne corrigée.
7. **Le bien se relit** (`lib/notifications/bien.js`, partagé avec j) : ses deux
   identifiants et son nom, sur le compte ; un bien archivé puis recréé sous la
   même référence cède la place au bien actif.
8. **Un émetteur léger reste léger** : le client de l'appelant descend jusqu'à
   la lecture des appareils. Sans cela, le webhook chargeait le SDK de l'IA pour
   une notification.

**Limites connues :**
- **Le délai d'alerte « information manquante » de GuestFlow** (`delais.alerte_info`,
  « si l'hôte agit, pas d'alerte ») est enregistré mais **n'est lu par aucun
  code** — c'est le lot 3 du chantier délai, au fil messagerie. c part donc tout
  de suite, comme les listes aujourd'hui ; c'est l'endroit où ce lot branchera
  son délai.
- **La file ne se purge pas quand l'hôte agit** depuis l'écran : une ligne b, c, d
  ou e peut arriver périmée en fin de plage (l'hôte a déjà répondu).
- **Les fils sans réservation d'un même bien partagent leur notification**
  (`conv:bien:<ref>`) : rare.
- **e ajoute le point d'envoi au chemin du webhook** : quelques lectures et un
  envoi par appareil, attendus avant de répondre au partenaire.
- **Jusqu'au 2c-3, les listes d'`agent_alert_config` reçoivent aussi b et c.**

### 11.3 Ménages (h, i, l, m)

Un module, `lib/notifications/evenements-menages.js`, appelé par **son**
émetteur ; aucun ne lève.

| Événement | Émetteur | Sujet, écran |
|---|---|---|
| h Ménage sans personne | `lib/cleaning/sync-menages-entite.js` (trou de garde ou sans jours réglés, **dans la fenêtre de proposition** ; proposition expirée que plus personne ne porte) | `menage:<bien>:<jour>`, `/menages` |
| i Ménage pas vu | `lib/cleaning/relance-validation.js`, à la relance de la veille | idem |
| l Ménage refusé | `lib/alert-notify.js` `alertMenageRefuse` ; et le **retrait** d'un ménage déjà accepté (`api/menages-public.js`) | idem |
| m Disponibilités modifiées | `lib/alert-notify.js`, jours habituels et exceptions (chaque changement envoyé ; un résumé pour un glisser) | `dispos:<prestataire>`, `/menages?presta=<id>` |

**Les règles, et pourquoi :**
1. **Une notification par ménage** : h, i et l portent le même sujet ; la plus
   récente remplace l'autre et sonne (même règle que la conversation, §11.2).
   Le sujet et la clé tiennent à la référence que l'émetteur passe, jamais à la
   relecture du bien (une lecture ratée faisait un second h).
2. **h une fois par (compte, bien, jour), pas à chaque cycle.** Le writer
   réévalue les ménages non assignés toutes les cinq minutes : sans mémoire, h —
   urgent par défaut, donc qui passe la nuit — sonnerait toutes les cinq
   minutes, le bruit qui avait fait couper son SMS le 17 septembre. La mémoire
   est l'index unique de `message_sent_log` (même geste que le relevé de
   réservation) : posée **avant** l'envoi ; **retirée si rien n'est parti ni
   n'attend** (ni notification, ni e-mail, ni SMS, ni file) — le cycle suivant
   réessaie ; gardée si une partie est partie (sinon la personne déjà prévenue
   l'est toutes les cinq minutes) ou si personne n'a de canal pour h (rien à
   réessayer) ; mémoire illisible = **pas** de notification (l'incident
   fondateur part toujours).
3. **h seulement dans la fenêtre de proposition**, et seulement pour un ménage
   qui **existe** : la boucle de création alerte de J-30 à J+180 ; prévenir six
   mois à l'avance usait la mémoire avant le moment où l'hôte peut agir, et une
   réimportation aurait fait pleuvoir des h. La boucle des ménages en base
   reprend le ménage quand il entre dans la fenêtre.
4. **Un cycle lit les mémoires en une requête**, puis n'envoie que les nouveaux,
   **vingt au plus** ; le reste part au cycle suivant.
5. **L'expiration d'une proposition est un nouvel épisode** : son h part sans la
   mémoire (elle n'arrive qu'une fois, `proposee_a` est vidé), pour qu'un h d'un
   épisode précédent (« sans jours réglés », depuis réglés) ne la fasse pas taire.
6. **h par ménage, pas par bien** : deux départs sans personne sont deux
   logements à confier (l'incident fondateur, lui, reste un par bien). « Sans
   jours réglés » se dit comme un réglage à faire.
7. **i à la relance de la veille**, une fois (le marqueur de relance est posé
   avant) ; **le jour même seulement si la veille n'a pas eu lieu** ; envoyé
   **avant** la relance de la prestataire (une exception de celle-ci ne l'emporte
   pas). Un ménage validé par sa porteuse ne prévient pas.
8. **l une fois par refus**, et **le retrait d'un ménage accepté vaut un refus**
   (décision de Thierry du 9 novembre 2026 : le logement n'a plus personne ; le
   retrait n'arrive qu'une fois).
9. **m : la première du jour sonne, les suivantes remplacent sans sonner**
   (décision de Thierry du 9 novembre 2026) — par prestataire, jour de Paris,
   mémoire dans `message_sent_log` ; mémoire illisible = elle sonne. Rien pour un
   jour de glisser : le résumé de la plage viendra.
10. **La date du ménage sert de séjour à la décision** : un ménage d'aujourd'hui
    ou de demain passe les heures calmes.

**Limites connues :**
- **m** est routé sur **un** bien de la prestataire (celui que l'émetteur
  choisit pour les listes) : un membre limité à un AUTRE de ses biens ne
  l'apprend pas.
- **Les mémoires vivent dans `message_sent_log`** (clés `notif:menage:…` et
  `notif:dispos:…`, gabarits sentinelles `…00a1`, `…00a2`) : aucun lecteur ne
  les confond avec un envoi au voyageur (tous filtrent par réservation ou par
  gabarit), mais elles comptent dans la sonde de croissance de cette table, et
  la règle de lecture de cette table les montre à un membre qui a le droit
  `messages` (même compte, aucun écran ne les affiche).
- **Une réservation annulée puis reprise le même jour** sur le même bien ne
  rejoue pas h (même clé).
- **Mise en production** : le premier cycle enverra h d'un coup pour les ménages
  sans personne de la fenêtre (vingt au plus par cycle).
- **Jusqu'au 2c-3, double e-mail possible pour l et m** (les listes plus le
  point d'envoi), comme pour j.

### 11.4 Avis (n, o)

Un module, `lib/notifications/evenements-avis.js`, appelé par **son** émetteur ;
aucun ne lève.

| Événement | Émetteur | Sujet, écran |
|---|---|---|
| n Nouvel avis, ou avis révélé | `lib/cron-channel-reviews.js` `upsertAvis`, le writer unique d'`ota_reviews` (poll Channex, webhook, import Beds24) | `avis:<provider>:<id>`, `/avis` |
| o Évaluation du voyageur | `lib/avis/notifications.js` `noterEtEnvoyer` : la prestataire a rempli sa part, les relances J-5 et J-1, et la publication automatique (`lib/avis/auto-validation.js` : rappel, échec) | `eval:<séjour>`, `/avis?evaluer=<séjour>` |

**Les règles, et pourquoi :**
1. **⚠ NI LE NOM DU VOYAGEUR, NI LE TEXTE DE L'AVIS (constat S1 de la review,
   sécurité).** Le domaine `avis` se délègue sans `reservations` : un membre
   qui ne voit que les avis ne voit pas qui a séjourné, et la notification n'en
   dit pas plus que l'écran. Un avis se dit par son bien, sa note et son canal
   — « Nouvel avis — La bulle : 4,7/5 · Airbnb. » La spec (Q6) annonçait le
   prénom : le fond l'emporte, signalé à Thierry.
2. **La note est celle de l'écran** : `noteSur5Des` de `lib/avis/echelle.js`
   (échelle par canal, un seul arrondi au dixième, demi vers le haut). Une note
   à 0, d'un canal hors table ou d'un avis masqué ne se dit pas : jamais une
   note devinée.
3. **Un avis masqué ne prévient pas ; sa révélation, si** (décisions de Thierry
   du 9 novembre 2026). L'objet Channex d'Airbnb naît au DÉPART, masqué
   (`is_hidden`, note à 0) et vide, que le voyageur écrive ou non : l'annoncer
   « déposé » aurait été faux après chaque séjour Airbnb sans avis (constat 1
   de la re-review), et l'évaluation à faire est déjà annoncée par o. **Sa
   révélation** (masqué en base, visible dans l'écriture) prévient une fois,
   avec la vraie note — « Avis révélé — La bulle : 4,7/5 · Airbnb. »
   ⚠ **Un avis visible mais VIDE n'est pas un avis** : l'objet Channex naît au
   départ, caché et vide. S'il arrive révélé et vide (la mesure du 18 novembre
   2026 dit plutôt qu'il RESTE masqué quand le voyageur n'a rien écrit — spec
   avis-v5 `spec-refonte-ui-v5-lot-avis.md` §11), sans note ni texte
   (`voyageurAEcrit`, la règle de l'écran), il ne prévient ni comme nouveau, ni
   comme révélé.
4. **n ne prévient que d'un avis que l'écriture AJOUTE ou DÉMASQUE** : le writer
   lit, avant d'écrire, l'état des avis déjà en base (par compte et par
   provider, avec `is_hidden`), et ne prévient que de ceux qu'il a effectivement
   écrits (un groupe refusé ne s'annonce pas). **Une lecture ratée ne prévient
   personne** : sans savoir ce qui est nouveau, le premier poll d'un compte
   annoncerait tout son historique. La lecture ne porte que sur les avis reçus
   depuis moins de trente jours, par paquets de cent.
5. **Un avis ancien n'est pas un nouvel avis** : reçu depuis plus de trois jours
   (premier poll, import Beds24, bien qu'on connecte) — pas de notification. Une
   révélation vaut jusqu'à trente jours après la réception. La réception de
   Channex arrive sans fuseau : elle se lit en UTC (`instantUTC`).
6. **Une mémoire par avis et par événement**, posée AVANT l'envoi :
   `message_sent_log`, sentinelles `…00a3` (`notif:avis:<provider>:<id>`) et
   `…00a4` (`notif:avis-revele:…`). Le webhook et le poll écrivent le même avis
   à quelques secondes d'écart : lire « absent » des deux côtés ne suffit pas,
   l'insertion tranche. Une mémoire illisible ne prévient pas.
   ⚠ **Un envoi dont rien n'est parti est une notification PERDUE**, et elle se
   dit au journal (`notification perdue`). La mémoire est retirée, mais le
   writer ne repasse pas : au poll suivant, l'avis est en base (ou n'est plus
   masqué), il n'est plus « nouveau ». Une vraie reprise jugerait « nouveau »
   sur l'absence de la mémoire plutôt que sur l'absence en base : c'est un autre
   comportement, donc un autre lot (constat 2 de la re-review).
7. **Dix au plus par compte et par écriture**, les plus récents d'abord : un
   compte bavard ne fait pas taire les autres.
8. **o une fois par palier**, comme la tâche (son marqueur) : « la prestataire a
   rempli », la relance J-5, la J-1 (« dernier jour »), puis le rappel de la
   publication automatique (jour et heure de Paris) et son échec. Un sujet par
   séjour : chaque message remplace le précédent, et sonne. L'échéance se dit
   en jour de Paris, et seulement si elle est à venir. **Formulation neutre** :
   un membre en lecture seule la reçoit aussi et ne peut pas publier — le texte
   dit l'état, pas un ordre. La raison d'un échec (parfois un message d'erreur
   interne) reste dans la tâche. Sans échéance à venir (délai passé, plateforme
   qui n'a pas ouvert d'avis), l'échec dit seulement « La publication
   automatique n'a pas abouti. » : il ne promet pas une publication devenue
   impossible.

**Limites connues :**
- **o** reste aussi envoyé aux listes d'`agent_alert_config` jusqu'au 2c-3
  (double e-mail possible, comme pour j, l et m).
- **Une saisie manuelle d'avis** (l'hôte lui-même) ne passe pas par le writer :
  elle ne prévient pas, et c'est voulu.
- **Le coût s'ajoute à l'écriture des avis** : une lecture par paquet de cent
  avis récents, puis, par avis annoncé, une insertion de mémoire, la
  résolution du bien et l'envoi — au plus dix par compte et par écriture. Le
  reliquat d'un plafond ne part jamais (sa mémoire n'est pas posée, mais l'avis
  est alors en base : il n'est plus nouveau). Le webhook attend ces envois avant
  de répondre.


### 11.5 Trace des reviews du lot 2c-2 (demandée par le chef de file, 9 novembre 2026)

Arbre de toutes les reviews : `/home/claude/hotesmart`, branche
`pwa-lot-2c2-evenements`. Une review par domaine, chacune sur des commits
distincts ; celle d'Avis a eu une re-review (constat de sécurité), la dernière.

⚠ **CE QUI EST MESURÉ ET CE QUI NE L'EST PLUS.** Les rapports des cinq
premières reviews n'existaient que dans la conversation du fil. Elle a été
compactée, et aucun rapport n'avait été écrit sur disque. La première ligne de
chaque rapport (« Arbre lu — SHA ») et la liste exacte des fichiers cités dans
ses constats ne sont donc **plus vérifiables**. Ce qui suit les remplace par ce
que l'historique git mesure : la plage (parent → commit du domaine) et les
fichiers que ses correctifs ont touchés, confrontés au diff de la plage. Ce
n'est **pas** la liste des fichiers cités. Seule la re-review d'Avis a sa trace
complète, relevée sur son rapport.

| Review | Plage relue (SHA complets) | Correctifs | Fichiers corrigés HORS de la plage |
|---|---|---|---|
| Réservations | `176eaa5bc60b62c4396de99563437d31eed061bd..af97441e0ba2c9296af895b2d27754ab6bf5e333` | `d69b4c8491950e7072cedfd3d13d143ad66d51a3` | `docs/kb/pwa.md` (documentation seulement) |
| Relevé (réservation directe) | `d69b4c8491950e7072cedfd3d13d143ad66d51a3..5634e89ba9e1fbf67a9d6d5efa2ccb9fca94495b` | `a48d710affc10ad2db4e803e1ff90260901d876b` | aucun |
| Messages | `a48d710affc10ad2db4e803e1ff90260901d876b..f28d2c66965680a61b2439433fdbeed64438b319` | `85b458af23b1c49e7c9bc2d106cd601fead73082` | `lib/guestflow/brouillons-dus.js`, `lib/notifications/envoi.js`, `lib/notifications/file.js`, `lib/notifications/notifier.js`, et trois tests (`guestflow-brouillons-dus`, `notifications-envoi`, `record-message-echo`) |
| Ménages | `85b458af23b1c49e7c9bc2d106cd601fead73082..2e9267b93bab1959988a8ee65459422c60959dd3` | `868cd04bc0043508da8fd79b88fcd41937a1a8c4` | `api/menages-public.js`, `tests/pwa-prendre-menage.test.js` |
| Avis | `868cd04bc0043508da8fd79b88fcd41937a1a8c4..1a533dd4e7ac91c7d586b24d9b84d5935d245bf6` | `ad408e7202717a4a116856505b6ae5d639ceebe4` | `lib/avis/auto-validation.js`, `tests/avis-auto-validation.test.js` |
| Re-review Avis (la dernière) | `1a533dd4e7ac91c7d586b24d9b84d5935d245bf6..ad408e7202717a4a116856505b6ae5d639ceebe4` | `c4a480c30430325fb7770b447c9bb3b217fb9461` | aucun |

**Ce qui est passé hors plage, et pourquoi :**
- **Messages (`85b458af`)** : la décision de Thierry « une notification par
  conversation » et les correctifs de la review ont atteint le cœur d'envoi du
  2c-1 (`envoi.js`, `file.js`, `notifier.js`) et l'émetteur des brouillons
  différés (`brouillons-dus.js`). Ce code a été corrigé **sans review**, comme
  la règle le permet hors sécurité. Il n'a été relu par personne.
- **Ménages (`868cd04b`)** : `api/menages-public.js` porte la décision de
  Thierry « le retrait d'un ménage accepté prévient comme un ménage refusé ».
  C'est un ajout décidé après la review, **sans review**.
- **Avis (`ad408e72`)** : `lib/avis/auto-validation.js` porte le constat D4
  (« le rappel et l'échec de la publication automatique ne notifient pas »),
  branché sur décision de Thierry. Ce fichier est **dans la plage de la
  re-review**, qui l'a relu.

**Re-review Avis, trace complète** (rapport du sous-agent) :
- Première ligne : « Arbre lu : /home/claude/hotesmart — SHA :
  ad408e7202717a4a116856505b6ae5d639ceebe4 ». C'est la tête de la plage.
- Fichiers cités, confrontés au diff de la plage :

| Fichier cité | Dans la plage | Rôle |
|---|---|---|
| `lib/notifications/evenements-avis.js` (l. 120-124, 140-143) | oui | constats 1 et 2 |
| `lib/notifications/textes.js` (l. 101, 105-115, 125) | oui | constats 1 et 3 |
| `docs/kb/pwa.md` (l. 704, 724) | oui | constat 2 |
| `tests/notifications-avis.test.js` (l. 41, 239) | oui | constats 1 et 2 |
| `lib/avis/auto-validation.js` (l. 169) | oui | constat 3 |
| `docs/kb/avis-voyageurs.md` | oui | preuve seulement (citation du comportement Airbnb) |
| `lib/avis/naissance.js` (`voyageurAEcrit`) | **non** | preuve seulement (la règle de l'écran, proposée pour le correctif) |

**Pour la suite**, si le chef de file l'accepte : le rapport d'une review
s'écrit sur disque, mot pour mot, dès réception et avant tout correctif. Sans
cela, un compactage efface la seule preuve de l'arbre qu'elle a lu.

#### Review de rattrapage du lot 2c-2 (la dernière) — rapport mot pour mot

Décision du chef de file du 9 novembre 2026 : la trace ci-dessus ne suffit pas,
une review non tracée ne compte pas. Une review de rattrapage, unique, sur tout
le lot. Brief : arbre `/home/claude/hotesmart`, branche `pwa-lot-2c2-evenements`,
plage `176eaa5bc60b62c4396de99563437d31eed061bd..68a2056a4f729377344922c3639152444ad1e701`,
priorités (a) correctifs non relus, (b) fichiers partagés, (c) ce que voit un
membre selon ses droits. Rapport reçu le 9 novembre 2026, recopié avant tout
correctif :

> Arbre lu : /home/claude/hotesmart — branche : pwa-lot-2c2-evenements — SHA : 68a2056a4f729377344922c3639152444ad1e701 — plage : 176eaa5bc60b62c4396de99563437d31eed061bd..68a2056a4f729377344922c3639152444ad1e701
>
> **Constats**
>
> 1. **SÉCURITÉ (hors plage, préexistant)** — api/avis.js:496-498. La liste des évaluations envoie le prénom et le nom du voyageur, ses dates et le nom de la prestataire (`voyageur`, `arrivee`/`depart`, `menage_par`) à tout membre qui a `avis: read`. Le contrôle du droit `reservations` n'y est pas appliqué, alors que la liste des avis le fait (`voitSejours`, ligne 628).
>    - Scénario : un membre qui a `avis` sans `reservations` ouvre /avis, puis la liste des évaluations. Il voit le nom complet de chaque voyageur. C'est exactement la donnée que le correctif S1 a retirée des notifications, au motif qu'une notification ne doit pas en dire plus que l'écran. Or l'écran la montre.
>    - Pourquoi je cite un fichier hors plage : même classe de défaut que S1, et la justification de S1 repose sur cet écran.
>    - Correctif : dans `evaluationsLister`, calculer `voitSejours` comme à la ligne 628, et renvoyer `voyageur`, `arrivee` et `depart` à `null` sans ce droit. Vérifier aussi `action=evaluation`.
>
> 2. **DÉFAUT** — lib/notifications/releve.js:69-71 et 111-119. La lecture du bien d'un relevé différé utilise `maybeSingle` sur `provider_property_id`. Elle échoue (PGRST116) dès que le compte a deux lignes pour la même référence, c'est-à-dire un bien archivé puis recréé — un cas déjà reconnu dans lib/notifications/bien.js:25-28.
>    - Scénario : une réservation directe arrive pendant les heures calmes sur un tel bien. Le relevé est remis dans la file avec `a: maintenant` à chaque cycle, sans fin. Il ne part jamais et aucun incident n'est levé.
>    - Conséquence : le titulaire n'a aucun e-mail pour cette réservation, puisque le point d'envoi lui a retiré l'e-mail court (lib/booking-changes-dispatch.js:199).
>    - Toute autre erreur de lecture permanente produit la même boucle.
>    - Ce n'est pas couvert par les tests : le simulateur de tests/notifications-envoi.test.js:837 n'échoue jamais sur plusieurs lignes.
>    - Correctif : `.limit(5)` en gardant le bien actif (même règle que `bienDuCompte`), et un compteur de remises dans `contenu` qui lève l'incident au-delà de N essais.
>
> 3. **DÉFAUT** — lib/notifications/evenements-menages.js:111-117 et 146-152 (« Ménage sans personne »). Quand l'envoi se passe normalement mais que personne n'est joignable (titulaire sans appareil et sans e-mail, ou e-mail décoché), deux choses se combinent :
>    - `rienNestParti` retire la mémoire « déjà prévenu », donc le même ménage est retenté à chaque cycle ;
>    - ce résultat est compté comme envoyé (`r.ok` → `envoyes++`), donc ces ménages occupent les places du plafond de 20 à chaque cycle.
>    - Scénario : dès qu'il y a 20 ménages dans ce cas, ce sont toujours les mêmes qui passent en premier ; ceux des autres comptes restent reportés indéfiniment.
>    - Reproduit avec 25 ménages injoignables : 3 cycles donnent chacun 20 « envoyés » et 5 reportés, 60 insertions et 60 suppressions de mémoire, 0 mémoire conservée.
>    - Correctif : garder la mémoire quand `r.ok` et qu'il n'y a aucune erreur (personne n'est joignable, réessayer n'y changera rien). Ne compter dans le plafond que ce qui est réellement parti.
>
> 4. **DÉFAUT** — lib/alert-notify.js:196-215 (nouvel appel au point d'envoi), qui s'appuie sur le dédoublonnage des lignes 149-156 et 164. L'erreur de lecture de `maybeSingle` est ignorée et le résultat de l'insertion de la tâche n'est pas vérifié.
>    - Scénario : deux tâches portent le même marqueur, par exemple après deux passes concurrentes (cron-access.js:177 et cron-arrival-code.js:542/562 appellent cette fonction). À partir de là, la lecture échoue, `existing` vaut null, et chaque cycle de 5 minutes crée une nouvelle tâche et renvoie la notification.
>    - Le code non résolu est urgent par défaut (il passe les heures calmes) et l'e-mail est coché par défaut : e-mail toutes les 5 minutes au titulaire et à chaque membre `reservations`.
>    - Une insertion refusée produit le même rejeu. C'est le défaut corrigé dans cron-classify (`escaladeEcrite`).
>    - Même schéma dans `alertMenageRefuse` (242-248, puis 273), avec un risque plus faible car l'appel se fait une fois par refus.
>    - Correctif : `.limit(1)` au lieu de `maybeSingle`, abstention si la lecture échoue, notification seulement si l'insertion a réussi.
>
> 5. **MINEUR** — lib/notifications/evenements-menages.js:137-139. La lecture des mémoires utilise un `.in('booking_id', …)` non découpé.
>    - Scénario : au-delà d'environ 130 clés, l'URL dépasse 8 000 caractères et la lecture échoue. Le repli tente alors une insertion (refusée en 23505) pour chaque ménage déjà prévenu, à chaque cycle, sans que ces tentatives comptent dans le plafond.
>    - Correctif : lire par paquets de 100, comme `avisExistants`.
>
> 6. **MINEUR** — lib/booking-changes-dispatch.js:340. Un bien sans nom s'affiche avec sa référence provider (« Nouvelle réservation — 6f1c… »), contrairement à `textes.rediger`, qui affiche « votre logement ».
>    - Correctif : `p.name || null`.
>
> 7. **MINEUR** — lib/alert-notify.js:209. Le code non résolu relève du domaine `reservations` mais ouvre `/pages/messages?conv=…`.
>    - Scénario : un membre qui a `reservations` sans `messages` reçoit un lien vers un écran qui lui est refusé. Pas de fuite, l'écran est gardé.
>    - Correctif : ouvrir `/calendrier`.
>
> 8. **MINEUR** — lib/guestflow/brouillons-dus.js:611. Un brouillon abandonné pour réservation annulée (`reservation_annulee`) ou séjour terminé (`sejour_termine`) déclenche quand même « Réponse à valider », sur une réservation annulée ou terminée.
>    - Correctif : ne pas notifier pour ces deux motifs.
>
> Mesures :
> - Les 14 fichiers de tests du lot passent : 427/427, à l'heure réelle et avec l'horloge décalée à J+30, J+60 et J+200.
> - Contre-épreuve hors de l'arbre : les deux tests nouveaux sur `exclusions` et sur `retirerSujet` avec `code` échouent contre file.js et notifier.js d'avant le lot, donc ils testent bien les correctifs.
>
> Constats de sécurité : n° 1 (hors plage, préexistant). Aucun constat de sécurité sur les lignes de la plage : dans chaque domaine, le prénom du voyageur, le nom de la prestataire et les liens ne vont qu'à des membres qui voient déjà ces données à l'écran ; le relevé et la pause restent au titulaire seul ; les lectures sont filtrées par compte.
>
> **Fichiers cités**
>
> | Fichier | Dans la plage | Rôle |
> |---|---|---|
> | api/avis.js | non | constat n° 1 |
> | lib/notifications/releve.js | oui | constat n° 2 |
> | lib/notifications/bien.js | oui | preuve seulement |
> | tests/notifications-envoi.test.js | oui | preuve seulement |
> | lib/notifications/evenements-menages.js | oui | constats n° 3, 5 |
> | lib/alert-notify.js | oui | constats n° 4, 7 |
> | lib/cron-access.js | non | preuve seulement |
> | lib/cron-arrival-code.js | non | preuve seulement |
> | lib/cron-classify.js | oui | preuve seulement |
> | lib/cron-channel-reviews.js | oui | preuve seulement |
> | lib/booking-changes-dispatch.js | oui | constats n° 2 (preuve), 6 |
> | lib/notifications/textes.js | oui | preuve seulement |
> | lib/notifications/notifier.js | oui | preuve seulement (contre-épreuve) |
> | lib/notifications/file.js | oui | preuve seulement (contre-épreuve) |
> | lib/guestflow/brouillons-dus.js | oui | constat n° 8 |

**Suite donnée** (correctifs sans nouvelle review — aucun constat de sécurité
dans la plage) :
- **1 (sécurité, hors plage, préexistant)** — NON corrigé dans ce lot :
  `api/avis.js` n'est pas un fichier du lot, et le corriger ici mettrait deux
  fils sur le même fichier. Signalé au chef de file et à Thierry pour le fil
  qui tient les avis.
- **2** — le relevé différé lit le bien en liste et garde le bien ACTIF (la
  règle de `bien.js`) ; une lecture ratée est remise au plus `REMISES_MAX`
  (12, une heure de cron) fois, puis l'incident `notif_hote_non_envoyee`.
- **3** — un envoi sans erreur qui n'a joint personne garde sa mémoire
  (`rienNestParti`, qui vaut aussi pour les avis) ; le lot « sans personne »
  ne compte dans son plafond que ce qui est parti (`injoignables` à part).
- **4** — `alert-notify.js` : le marqueur se lit en liste (`limit(1)`), une
  lecture ratée s'abstient, et la notification ne part que si la tâche — la
  mémoire — est écrite. Code non résolu et ménage refusé.
- **5** — les mémoires du lot « sans personne » se lisent par paquets de cent.
- **6** — un bien sans nom s'annonce « votre logement », plus par sa référence.
- **7** — tranché par Thierry le 9 novembre 2026 : le « code non résolu »
  ouvre la CONVERSATION, comme aujourd'hui — le titulaire y envoie le code. Un
  membre qui a `reservations` sans `messages` tombe sur un écran refusé ; c'est
  accepté (pas de fuite, l'écran est gardé).
- **8** — un brouillon abandonné pour réservation annulée ou séjour terminé
  est rendu à l'hôte sans « Réponse à valider ».

### 11.6 Recette du lot 2c-2 (Thierry, staging `f7b99a89`, 9 novembre 2026)

Les quatorze événements du lot, par l'essai de chacun (`essai_evenement`,
logement fictif), lancé depuis le Chrome de Thierry : **les quatorze
conformes**, texte et arrivée, sur l'ordinateur et sur Android.
- L'urgence semblait manquer sur Android : elle était arrivée, rangée par
  Android dans le paquet des notifications HôteSmart, et le renvoi (même
  sujet, sans `rappel`) l'avait remplacée sans sonner. Volet vidé, elle arrive
  et sonne. Ce n'est pas un défaut : c'est ce que fait un sujet.
- Les heures calmes ont joué pendant la recette (plage 22:00 → 07:00) :
  « Ménage sans personne », urgent, est passé ; les trois autres ont attendu,
  puis sont partis en UN message regroupé (« vider ma file »). Plage coupée
  le temps de voir leurs textes, puis remise et relue en base.
- L'essai ouvre toujours l'onglet Notifications : les liens propres à chaque
  événement sont gardés par les tests, pas par cette recette.

**Défaut trouvé, hors du lot (lot 2b)** : dans les heures calmes, cliquer un
jour le coche bien, mais la page saute de plusieurs centaines de pixels. La
case invisible (`.jours input`, `position: absolute`) est placée par rapport à
un ancêtre lointain, et le focus fait défiler jusqu'à elle
(`pages/settings.html`, `.jours label` sans `position: relative`). Correctif
proposé à Thierry.

**Correctif du défaut (branche `pwa-lot-2b-reglages`, commit
`f66420bcdfb1338eacde3293ad5903d592c0815b`)** : `position: relative` sur
`.jours label` (`pages/settings.html`), et un test qui garde la règle.
Éprouvé dans Chrome sur staging (règle injectée) : plus de saut, le jour se
coche. Review, rapport recopié mot pour mot dès réception :

> Arbre lu : /home/claude/hs-2b — branche : pwa-lot-2b-reglages — SHA : f66420bcdfb1338eacde3293ad5903d592c0815b — plage : e39652759228bc1bbbcc08ef2827d4b39a52e041..f66420bcdfb1338eacde3293ad5903d592c0815b
>
> **Constats**
>
> Aucun constat.
>
> Ce qui a été vérifié :
> - **Le correctif ferme le défaut.** Je l'ai vérifié dans Chrome headless, sur une copie réduite de la mise en page placée dans /tmp (hors de l'arbre, supprimée ensuite).
>   - Avant : la case est à y=1649 alors que son label est à y=234. Le focus fait défiler le document de 937 px.
>   - Après : la case est à y=249, au centre de son label, et aucun défilement n'a lieu.
>   - La cause est confirmée : `.content` est la zone qui défile (`overflow-y: auto`, public/style.css:59-63). Aucun ancêtre de la case n'était positionné (`.layout`, `.main`, `.card`). La case se plaçait donc par rapport à la fenêtre, en dehors de la zone qui défile.
> - **Rien n'annule la règle.** La seule autre règle sur un label de la page est `label.f` (pages/settings.html:49), et elle ne vise pas ces labels. public/style.css n'a aucune règle `label` ou `input` qui joue ici. `.jours label:has(input:checked)` ne touche pas à `position`.
> - **Aucun effet visuel sur la puce.**
>   - Le label n'a pas de `z-index`, donc pas de nouveau contexte d'empilement.
>   - Le label n'a pas d'`overflow`, donc l'`outline` de `:focus-visible` (sur le span, décalé de 2 px) n'est pas rogné.
>   - La bordure, le fond (`:has`) et le gras du jour coché sont inchangés.
>   - La case de 1 px reste dans le label, donc la zone de clic ne change pas.
>   - Le rendu des plages n'est pas refait quand on coche un jour (gestionnaire lignes 884-894), donc le focus n'est pas perdu.
> - **Contre-épreuve (`git archive` de e396527 dans /tmp, avec le nouveau test) :** 16 verts, 1 rouge, et c'est le nouveau test qui rougit, sur le message attendu « son label doit la contenir ».
> - **Suite du fichier :** `node --test tests/notifications-ecran.test.js` lancé depuis /home/claude/hs-2b donne 17 tests, 17 verts, `fail 0`.
>
> **Hors plage, pour information (non mesuré dans les vraies pages) :** quatre autres composants ont la même construction, une case invisible en `position: absolute` dans un conteneur non positionné. Ils pourraient avoir le même saut de page :
> - `.dispo-j` (apps/menages/prestataires.html:62-66)
> - `.dispo-pastille` (apps/menages/public.html:697-703)
> - `.cal-chip` (shared/ui.css:746-748)
> - `.men-cfg__pastille` (shared/ui.css:1214-1227)
>
> **Constat de sécurité : aucun**
>
> **Fichiers cités**
>
> | Fichier | Dans la plage | Rôle |
> |---|---|---|
> | pages/settings.html | oui | preuve seulement |
> | tests/notifications-ecran.test.js | oui | preuve seulement |
> | public/style.css | non | preuve seulement (zone qui défile, aucun ancêtre positionné) |
> | apps/menages/prestataires.html | non | information hors plage |
> | apps/menages/public.html | non | information hors plage |
> | shared/ui.css | non | information hors plage |

Les quatre composants signalés hors plage ne sont pas des fichiers de ce fil
(`apps/`, `shared/ui.css`) : transmis à Thierry et au chef de file, non
corrigés ici.

**Dette 140** (réservée par le chef de file le 9 novembre 2026 : les quatre
composants signalés ci-dessus) : inscrite au registre sur la branche de
documentation `dette-140-saut-de-page`, partie de `main` `9385a9e1`. Review,
rapport recopié mot pour mot dès réception :

> Arbre lu : /home/claude/hs-dette-140 — branche : dette-140-saut-de-page — SHA : c02c8ed6d7142844ba1ef9a59dc5b4889bf2c012 — plage : 9385a9e1ddfe3d957ffc9e79985b16122ef14bd1..c02c8ed6d7142844ba1ef9a59dc5b4889bf2c012
>
> **Ce qui a été vérifié et qui est juste :**
> - **Numéros de ligne** : les quatre plages sont exactes au caractère (`prestataires.html:62-66`, `public.html:697-703`, `ui.css:831-833`, `ui.css:1299-1312`).
> - **La case est bien dans un `label`** pour les quatre :
>   - `prestataires.html:2070` ;
>   - `public.html:3726` ;
>   - `pages/calendrier.html:1582` ;
>   - `pages/menages.html:1835` (le cas « figé » rend un `span`, sans case).
> - **Les quatre cases sont bien en `position: absolute`.**
> - **Aucun conteneur n'est positionné ailleurs.** J'ai cherché dans les feuilles chargées (`public/style.css`, `shared/theme.css`, `shared/ui.css`) et dans les blocs `<style>` des quatre pages : aucune règle ne positionne ces conteneurs, ni de règle `label { position }`, ni de `style` en ligne dans les gabarits.
> - **« Trois des quatre posent `pointer-events: none` »** : exact. `.cal-chip input` est la seule sans.
> - **Format** : 4 colonnes comme l'en-tête (`# | Dette | Coût si oubliée | Échéance`), même nombre de champs que les lignes voisines. La ligne est placée après la 137, avant « ## Règle du registre », dans l'ordre croissant.
> - **Mesures** : les 1 636 px correspondent au message de `f66420bc`. Les 937 px sont attribués à la review et ne sont pas vérifiables ici. « RIEN N'A ÉTÉ MESURÉ DANS CES QUATRE PAGES » est honnête : aucune affirmation n'est présentée à tort comme mesurée.
>
> **Constats**
>
> 1. **MINEUR — `docs/kb/dettes-v1.md:152`** — Le « modèle » cité n'est pas dans cet arbre (`main`).
>    - `f66420bc` n'est pas un ancêtre de HEAD (`merge-base --is-ancestor` négatif) : il est seulement sur `pwa-lot-2b-reglages`.
>    - `tests/notifications-ecran.test.js` est absent de l'arbre.
>    - Le `pages/settings.html` de `main` ne porte pas encore les règles `.jours`.
>    - Correctif : ajouter « (branche `pwa-lot-2b-reglages`, pas encore dans `main`) ».
>
> 2. **MINEUR — même ligne, colonne Échéance (protocole de mesure)** — C'est une inférence de lecture, **non mesurée**.
>    - Une case en `absolute` sans `top`/`left` se place à l'endroit qu'elle occuperait sans `absolute`, c'est-à-dire dans son label.
>    - Elle ne s'en écarte que si une zone défilante non positionnée sépare le label de l'ancêtre qui la positionne : la case ne suit pas ce défilement. Les 1 636 px « plus bas » mesurés sur `/settings` vont dans ce sens.
>    - Exemple dans cet arbre : `.men-cfg__corps { overflow-y: auto; }` à `shared/ui.css:1211`, non positionné.
>    - Conséquence : une mesure faite sans avoir d'abord fait défiler cette zone peut conclure à tort « pas de saut ». C'est ce qui ferait appliquer à tort « le noter ici et ne rien changer ».
>    - Correctif : écrire dans l'échéance « mesurer après avoir fait défiler la zone qui contient la case ».
>
> 3. **MINEUR — même ligne, fin de la colonne Échéance** — « ⚠ `apps/` et `shared/ui.css` ne se modifient pas sans l'accord de Thierry » est présenté comme une règle, mais aucune règle de ce type n'existe dans `CLAUDE.md`, `REVIEW.md` ni `docs/`. Correctif : donner sa source et sa date (« consigne de Thierry du … »), ou retirer la phrase.
>
> **Constat de sécurité : aucun**
>
> | Fichier | Dans la plage | Rôle |
> |---|---|---|
> | `docs/kb/dettes-v1.md` | oui | ligne 140 relue |
> | `apps/menages/prestataires.html` | non | `.dispo-j` :62-66, gabarit :2070 |
> | `apps/menages/public.html` | non | `.dispo-pastille` :697-703 (règles suivantes :719-722 sans `position`), gabarit :3726 |
> | `shared/ui.css` | non | `.cal-chip` :831-833, `.men-cfg__pastille` :1299-1312, `.men-cfg__corps` :1211 (constat 2) |
> | `pages/calendrier.html` | non | gabarit `.cal-chip` :1582 |
> | `pages/menages.html` | non | gabarit `.men-cfg__pastille` :1835 |
> | `public/style.css`, `shared/theme.css` | non | feuilles chargées, aucune règle de position sur les conteneurs |
> | `pages/settings.html` | non | cité par la dette ; sans `.jours` dans `main` |
> | `tests/notifications-ecran.test.js` | non | cité ; absent de cet arbre (constat 1) |

Les trois constats, mineurs, sont corrigés sans nouvelle review.

**Re-test de Thierry sur staging `1c3f4b3d`, 9 novembre 2026 à 23:25** : cocher
un jour des heures calmes ne fait plus sauter la page. Conforme.

## 12. Lot 2c-3 — les contacts libres (10 novembre 2026)

Branche `pwa-lot-2c3-contacts`, partie de `pwa-lot-2c2-evenements`
(`a3ecc243`). Spec : §16.3, Q25 et Q29 à Q32 (décisions du 9 novembre). Quatre
étapes, chacune avec sa review tracée.

### 12.1 Étape 1 — la table des contacts libres et leur envoi

Migration `migrations/2026-11-10-notifications-contacts.sql` (éprouvée sur un
Postgres 16 jetable : appliquée deux fois, contraintes et cascade vérifiées) :
- **`notifications_contacts`** : le compte, un nom, un e-mail et/ou un numéro
  (l'un des deux exigé en base), les **biens** (des `properties.id` : la
  référence provider change avec le provider, l'id du bien non), les
  **alertes** (`urgences` et/ou `info_manquante`, rien d'autre en base), un
  **jeton** de désinscription (deux UUID v4, sans extension), `desinscrit_le`
  et `dernier_essai_le`. RLS activée, aucune policy.
- **`notifications_file`** accueille les contacts : une ligne est pour une
  personne (`user_id`) **ou** pour un contact (`contact_id`), jamais les deux
  (contrainte), avec son index unique `(contact_id, sujet)` ; supprimer un
  contact supprime ses lignes en attente.

Module `lib/notifications/contacts.js` ; branché dans le point d'envoi
(`notifier.js`, étape 4 de chaque envoi), l'envoi (`envoi.js`) et la file
(`file.js`).

**Les règles, et pourquoi :**
1. **Chacun garde ce que sa liste recevait** (Q25) : `urgences` = b, j, l, m,
   o (l'ancienne liste « intervention ») ; `info_manquante` = c. Aucun autre
   événement ne lit même les contacts.
2. **Pour SES biens, sur SON compte, jamais désinscrit** : chaque lecture
   filtre `compte_id`. Sans identifiant de bien, la référence provider le
   retrouve sur le compte (le bien actif, comme `bien.js`) ; sans bien du
   tout, aucun contact.
3. **Les HEURES et la LANGUE du titulaire** (§4, Q31), **pas ses canaux** : un
   titulaire qui a tout décoché pour lui-même ne fait pas taire son gardien.
   Seuls « urgent » et les plages du titulaire décident du moment ; la nuit,
   la ligne du contact attend en file la fin de la plage du titulaire.
4. **E-mail et SMS, jamais de notification** : un contact n'a pas d'appareil,
   donc aucune lecture d'appareils, et son SMS part (clé Brevo du compte, comme
   ses listes). Son e-mail n'a **pas de lien vers l'application** (il n'a pas
   de compte), mais un lien « Ne plus recevoir ces alertes » (Q30).
5. **⚠ Le lien de désinscription ouvre une page qui demande de confirmer**
   (`/api/alertes-desinscription`, étape 3) : les messageries d'entreprise
   ouvrent les liens d'un e-mail pour les analyser, et un lien qui agirait au
   premier chargement désinscrirait le contact sans qu'il l'ait voulu. C'est
   un clic de plus que la décision Q30 ; signalé à Thierry.
6. **L'essai sur soi n'atteint jamais un contact** : il deviendrait un relais
   vers une adresse saisie.
7. **Relu à la sortie de la file** : désinscrit, plus réglé pour ce bien ou
   cette alerte, ou d'un autre compte — la ligne est écartée ; une relecture
   en panne la laisse en file. Un contact n'est jamais regroupé avec une
   personne, et « vider ma file » ne prend jamais sa ligne.
8. **Une panne de lecture des contacts se dit** (`contacts_illisibles` dans
   le bilan) et ne prive pas les personnes du compte.
9. **Une adresse du compte n'est pas un contact pour l'événement qu'elle reçoit
   déjà** (Q29) : si l'e-mail ou le numéro d'un contact est celui d'un
   DESTINATAIRE de cet événement (le titulaire, ou un membre dont les droits
   couvrent le domaine et le bien), ce canal du contact se tait — la personne
   le reçoit par ses réglages, une fois. Sur un événement ou un bien que ses
   droits ne couvrent pas, elle n'est pas destinataire, et son adresse de
   contact la prévient : rien n'est perdu. Les adresses se comparent sans casse
   pour l'e-mail, et au format international pour le numéro.

**Review de l'étape 1** (rapport recopié mot pour mot dès réception, avant
tout correctif) :

> Arbre lu : /home/claude/hs-2c3 — branche : pwa-lot-2c3-contacts — SHA : 586935e2ab3c6e282604067209fc49267cd0c674 — plage : a3ecc24389886928b782ed3d85ac724d8894864a..586935e2ab3c6e282604067209fc49267cd0c674
>
> **Constats**
>
> 1. **DÉFAUT (ordre de déploiement)** — `lib/notifications/file.js:111`
>    - **Défaut :** `viderFile` demande maintenant la colonne `contact_id`. Si le code arrive en base avant la migration, PostgREST refuse la lecture, et la passe s'arrête en `lecture_impossible` pour **toutes** les lignes, y compris celles des personnes du compte.
>    - **Scénario :** le merge part avant la migration. Plus aucune alerte des heures calmes ne sort, pour aucun hôte, jusqu'à ce que la migration soit appliquée. Les lignes restent en base : rien n'est perdu, tout est retardé. `contactsPour` rendrait aussi `contacts_illisibles` à chaque événement b, c, j, l, m, o.
>    - **Correctif :** écrire dans les dépendances de la remise « migration appliquée sur staging et sur la prod AVANT le merge correspondant », avec sa vérification.
>
> 2. **MINEUR** — `lib/notifications/contacts.js:66`
>    - **Défaut :** `idDuBien` prend `bien.id` sans le vérifier. Or, quand la lecture du bien est en panne, `bienDuCompte` (`lib/notifications/bien.js:45`) renvoie pour un bien Channex `id = ref`, c'est-à-dire l'identifiant Channex et non `properties.id`.
>    - **Scénario :** la lecture de `properties` est en panne pendant une urgence (b). Les personnes sont prévenues, puisque leur périmètre se compare aux deux identifiants. Le gardien, lui, n'est pas prévenu : `contains('biens', [refChannex])` ne trouve rien, et le bilan rend `ok: true, contacts: []` sans le dire.
>    - **Correctif :** quand `bien.id === bien.ref`, retrouver le bien par sa référence, comme si `id` était absent. Une panne doit alors rendre `ok: false`.
>
> 3. **MINEUR** — `lib/notifications/notifier.js:135-142`
>    - **Défaut :** le dédoublonnage Q29 compare chaque contact aux personnes du compte, mais pas aux autres contacts.
>    - **Scénario :** deux lignes de contact portent la même adresse, le même bien et la même alerte (saisie en double à l'étape 3, ou import de lignes libres à l'étape 2). Le gardien reçoit deux e-mails et deux SMS, ou deux lignes dans la file qui partent en deux messages. La migration n'empêche pas ce doublon.
>    - **Correctif :** dans la boucle, ajouter les clés `e:`/`t:` de chaque contact traité à `adresses`.
>
> 4. **MINEUR (à tenir à l'étape 2)** — preuve : `lib/alert-notify.js:518-522` et `:206`
>    - **Défaut :** les anciennes listes `agent_alert_config` envoient toujours (`sendAlertNotifications`, liste « intervention », y compris pour m).
>    - **Scénario :** dès que le script de l'étape 2 remplit `notifications_contacts`, chaque adresse reprise reçoit tout en double : une fois par l'ancienne liste, une fois par le contact.
>    - **Correctif :** le remplissage de la table et l'arrêt des anciens envois partent dans le même déploiement. Un test doit le garantir.
>
> 5. **MINEUR** — `lib/notifications/contacts.js:93`
>    - **Défaut :** `.limit(50)` sans `order` coupe la liste en silence.
>    - **Scénario :** au-delà de 50 contacts sur un même bien et une même alerte, une partie des contacts, choisie au hasard, n'est pas prévenue, sans aucune trace.
>    - **Correctif :** si `data.length === 50`, ajouter une erreur `contacts_tronques` au bilan, ou paginer.
>
> 6. **MINEUR (texte)** — `lib/notifications/textes.js:409`, via `file.js:215`
>    - **Défaut :** quand plusieurs lignes d'un contact partent ensemble, le titre dit « N alerte(s) pendant **vos** heures calmes ». Ce sont les heures du titulaire, pas celles du gardien.
>    - **Correctif :** un titre propre aux contacts, par exemple « N alertes de la nuit ».
>
> 7. **MINEUR (recette)** — preuve : `api/push.js:153`
>    - **Défaut :** « vider ma file » (`seulement`) ne prend jamais une ligne de contact, et c'est voulu. Mais staging n'a pas de cron.
>    - **Scénario :** sur staging, le parcours « la nuit, le gardien attend la fin de la plage » ne peut pas être recetté de bout en bout.
>    - **Correctif :** passer par un script de recette, sur le modèle de `scripts/piloter-yieldflow.js`, qui appelle `viderFile` sans `seulement`, en lecture seule à blanc puis avec `--go`.
>
> 8. **MINEUR (tests)** — `tests/notifications-contacts.test.js:312-321`
>    - **Défaut :** le test « jamais regroupés » ne prouve pas ce qu'il annonce. Après le premier passage, il ne reste qu'une seule ligne en file, donc `groupes === 1` tiendrait même si la clé de regroupement ignorait `contact_id`.
>    - **Manques :** aucun test ne met deux contacts d'un même compte en file pour vérifier que chacun ne reçoit que sa propre ligne. La branche « relevé » écarté pour un contact (`file.js:189`) n'est couverte par aucun test.
>    - **Correctif :** ajouter ces deux cas.
>
> **Ce qui a été mesuré et ne pose pas de problème**
> - **Tests :** 20/20 verts à l'heure réelle, et aussi à J+30 et J+200 avec `horloge-decalee.js`. Tous les instants sont injectés.
> - **Non-régression :** 226/226 verts sur les fichiers `notifications-*`, `notif-hote-resa`, `avis-notifications` et `cleaning-notifier`.
> - **Mutations faites à la main :** retirer le filtre `compte_id`, le filtre `desinscrit_le`, la garde `!seulement`, la comparaison Q29, ou le filtre de compte dans `relireContact` fait chacun rougir au moins un test.
> - **Double de base :** il n'est pas plus permissif que la vraie base sur les points qui comptent (NULL distincts dans l'upsert, filtres appliqués). Il ne vérifie pas le format UUID ; c'est sans effet ici.
> - **Migration :** elle peut être rejouée sans dégât. La contrainte XOR est vraie pour les lignes existantes. Les deux index uniques ne se gênent pas, puisque les NULL y sont distincts. L'upsert `onConflict: 'contact_id,sujet'` correspond exactement à l'index `(contact_id, sujet)`. La suppression d'un contact supprime ses lignes en file, et celle du compte supprime ses contacts. RLS activée, sans policy. Toutes les lignes font moins de 60 caractères.
> - **Pas d'injection dans l'e-mail :** titre, corps, texte et lien sont tous échappés. Le jeton est encodé. Le sujet est débarrassé des retours à la ligne.
> - **Rien ne lève :** `contactsPour` et `relireContact` sont sous `try`, et une panne de lecture laisse la ligne en file.
>
> **Constat de sécurité : aucun.**
> - Chaque lecture filtre `compte_id`, au départ comme à la sortie de la file.
> - Dans la file, un contact est regroupé par `contact_id` **et** par compte. Son SMS part avec la clé du compte de la ligne, et la relecture a vérifié que le contact appartient à ce compte.
> - L'essai sur soi n'atteint jamais un contact, et deux barrières le garantissent : `!seulement`, et l'absence de bien dans l'essai.
> - Le jeton n'est jamais rangé dans la file : il est relu au moment de l'envoi.
>
> **Fichiers cités**
>
> | Fichier | Dans la plage | Rôle |
> |---|---|---|
> | lib/notifications/file.js | oui | constats 1, 6, 8 |
> | lib/notifications/contacts.js | oui | constats 2, 5 |
> | lib/notifications/notifier.js | oui | constat 3 |
> | lib/notifications/textes.js | oui | constat 6 |
> | tests/notifications-contacts.test.js | oui | constat 8 |
> | migrations/2026-11-10-notifications-contacts.sql | oui | vérifiée, sans constat |
> | lib/notifications/envoi.js | oui | vérifié, sans constat |
> | lib/notifications/bien.js | non | preuve seulement (constat 2) |
> | lib/alert-notify.js | non | preuve seulement (constat 4) |
> | api/push.js | non | preuve seulement (constat 7) |
> | tests/outils/horloge-decalee.js | non | preuve seulement (contre-épreuve calendaire) |

**Suite donnée** (aucun constat de sécurité : correctifs sans nouvelle review) :
- **1** — dépendance de la remise : la migration
  `2026-11-10-notifications-contacts` est appliquée sur staging, puis sur la
  production, **avant** le merge correspondant, et vérifiée (la colonne
  `contact_id` lue par `viderFile`).
- **2** — un `id` égal à la référence se relit par la référence ; une panne
  se dit (`contacts_illisibles`).
- **3** — deux contacts à la même adresse n'envoient qu'une fois.
- **4** — tenu aux étapes 2 et 4 : le script de reprise refuse d'écrire tant
  que les anciennes listes envoient encore, et un test lie les deux.
- **5** — au plus `PLAFOND_CONTACTS` (100) contacts par bien et par alerte, les
  premiers créés d'abord ; au-delà, `contacts_tronques` dans le bilan.
- **6** — le message regroupé d'un contact dit « N alerte(s) reçue(s) pendant
  les heures calmes de l'hôte ».
- **7** — `scripts/vider-file-notifications.js` : à blanc, il compte ce qui
  attend (personnes et contacts, sans aucune adresse) ; `--go` fait la passe,
  `--tout` n'attend pas la fin des plages ; refusé sur la production.
- **8** — deux contacts et le titulaire en file : chacun reçoit sa ligne ; le
  relevé rangé pour un contact n'est jamais envoyé (la garde explicite double
  celle qui réserve le relevé au titulaire : sa mutation seule ne rougit pas,
  et c'est attendu).

### 12.2 Étape 2 — la reprise des listes d'alertes

Module `lib/notifications/reprise-listes.js` (pur : il ne lit ni n'écrit),
script `scripts/reprendre-listes-alertes.js` (à blanc par défaut, `--go`,
`--compte=<uuid>`, `--ignorer-bien=<ref>`), et l'écriture validée des contacts
dans `lib/notifications/contacts.js` (`validerContact`, `creerContacts`), seul
rédacteur de la table. *Règles telles que corrigées après la review ci-dessous.*

**Les règles, et pourquoi :**
1. **Ce que les listes n'envoyaient pas ne se reprend pas** : un canal décoché
   (`sms_enabled` / `email_enabled` faux) ne devient rien ; une ligne se lit
   comme à l'envoi (`parseLines`, lib/alert-notify.js) — un test compare les
   deux lectures ligne pour ligne.
2. **Une adresse que porte une PERSONNE du compte qui REÇOIT l'événement**
   (titulaire ou membre, par l'e-mail ou le numéro de son profil, droits jugés
   bien par bien avec l'id ET la référence du bien, comme les émetteurs les
   passent) **passe par ses réglages** : le point d'envoi ferait taire un
   contact à cette adresse. On ne coche que ce qui ne part pas déjà, chez une
   personne qui reçoit l'événement, et chez celle à qui le canal coché
   partirait vraiment — jamais chez une personne qui reçoit aussi un AUTRE
   compte (membre ailleurs que sur ce compte et que sur son propre profil de
   titulaire, ou compte à elle qui produit des événements : des biens en table
   ou une clé Beds24) : ses réglages valent pour tous ses comptes, et la liste
   d'un compte ne décide pas pour un autre (perte `personne_sur_plusieurs_comptes`).
   Une clé de liste est une référence provider, ou l'id du bien quand il n'en
   avait pas.
3. **Le reste : un contact par adresse ET par ensemble d'alertes**, avec
   l'union des biens où cet ensemble se répète. Une adresse en « urgences » sur
   un bien et en « urgences + info » sur l'autre fait deux contacts — sinon le
   premier bien recevrait une alerte que sa liste n'envoyait pas.
4. **Une adresse désinscrite (Q30) ne revient par aucun contact**, même pour
   un autre bien : « Ne plus recevoir ces alertes » vaut pour l'adresse. Ce
   qu'elle ne recevra plus est compté à part, ce n'est pas une perte.
5. **LA VÉRIFICATION, AVEC LES RÈGLES DU POINT D'ENVOI** : chaque (canal,
   adresse, bien, événement) que délivrait une liste est recompté après la
   reprise. Si une personne destinataire porte l'adresse, le contact se tait
   (notifier.js), donc seul ce qui part à ces personnes compte, avec les règles
   d'`envoi.js` : le canal coché ; ce que le titulaire a laissé ouvert sur le
   profil (`notify_email`, `notify_sms`) ; le SMS d'une personne seulement sans
   appareil abonné (Q11), une notification cochée le remplaçant. **Une perte
   bloque le compte** (sortie 1) avec son motif : `canal_non_coche`,
   `personne_sur_plusieurs_comptes`, `email_coupe_sur_le_profil`,
   `sms_coupe_sur_le_profil`, `appareil_sans_notification`, `aucun_contact`,
   `bien_introuvable` (l'ancienne liste n'avait pas besoin d'une ligne dans
   `properties`, un contact si ; seul un humain peut dire qu'une clé est
   abandonnée : `--ignorer-bien=`).
6. **Ce qui change de forme se dit** : un SMS de liste vers une personne
   équipée devient sa notification (Q11) ; un canal coché pour la liste d'un
   bien part aussi pour les autres biens du compte (« envois EN PLUS »).
7. **LA COUPURE SE FAIT COMPTE PAR COMPTE, PAR LA REPRISE** : contacts (une
   seule écriture), réglages (le writer unique, l'état d'après du plan tel
   quel, plages et langue intactes), puis les listes mises de côté
   (`listes_reprises`, une pile gardée pour un retour arrière, la plus récente
   d'abord) — seulement si la config, relue juste avant, n'a changé ni de
   contenu ni d'`updated_at` depuis la lecture faite au début du compte. Une
   fois coupé, tout émetteur, quelle que soit sa version, ne trouve plus de
   liste. **Jamais de trou** : un compte bloqué ou arrêté en route garde ses
   listes, et elles envoient — au pire **en double** de ses contacts déjà
   créés, jusqu'à la relance, et le message le dit.
8. **Tout se valide à blanc** : réglages réécrivables, contacts valides —
   un `--go` qui échouerait au milieu se voit avant.
9. **`--go` est fermé tant que `REPRISE_OUVERTE` est faux**
   (lib/notifications/reprise-listes.js), ouvert à l'étape 4 quand plus rien
   ne peut réécrire une liste (le tiroir Alertes de Messages, le
   préremplissage de l'onboarding) ; **et il se lance après le déploiement du
   lot sur la base visée**, SHA vérifié.
10. **Aucune adresse en clair** : la première lettre d'un e-mail (si sa partie
   locale en a au moins trois) et son domaine, les deux derniers chiffres d'un
   numéro ; une base non reconnue est refusée ; une lecture en panne arrête le
   compte sans rien écrire ; les contacts existants se lisent par curseur.

**Rapport de la review de l'étape 2, reçu le 10 novembre 2026 à 01:12, recopié
mot pour mot avant tout correctif** (sous-agent ; arbre `/home/claude/hs-2c3`,
branche `pwa-lot-2c3-contacts`, plage
`175074d30fff630013611d0e315abca7476bc926..adcf3519abe694288c1d39850c2e507e908d9e06` ;
chaque fichier cité est dans le diff, les autres sont lus comme preuve) :

> J'ai lu l'arbre `/home/claude/hs-2c3`, branche `pwa-lot-2c3-contacts`, tête `adcf3519abe694288c1d39850c2e507e908d9e06`, plage `175074d30fff630013611d0e315abca7476bc926..adcf3519abe694288c1d39850c2e507e908d9e06`. Tous les constats portent sur les quatre fichiers du diff. `node --test tests/notifications-reprise-listes.test.js` donne 21 verts sur 21.
>
> **Le principal :** un e-mail peut se perdre au `--go` alors que la vérification annonce « 0 perte » (constat 1, reproduit). Il y a un second écart prouvé (constat 4) et un troisième vraisemblable (constat 3). Aucune fuite de données entre comptes, aucune écriture en à blanc.
>
> ## 1. Sécurité
>
> Ce qui est sain :
> - Toutes les lectures sont bornées au compte : `user_id`, `account_user_id`, `compte_id`.
> - En à blanc, rien n'est écrit : le `return` est avant toute écriture, ligne 125.
> - `--go` est bien refusé quand `LISTES_COUPEES` est absent. Il n'existe pas encore dans `lib/alert-notify.js`, donc refus aujourd'hui.
>
> **S1. Sécurité, effet inter-comptes, exploitation faible.** `scripts/reprendre-listes-alertes.js:130-140`, `lib/notifications/reprise-listes.js:107-108`.
> - **Ce qui se passe :** les réglages de notification sont rangés par personne, et valent pour tous ses comptes et tous ses biens (en-tête de `reglages.js`). La liste du compte X coche donc un canal chez une personne, pour tous ses comptes. La vérification ne regarde que les pertes, jamais les ajouts. La règle 2 du KB (« ses réglages ne changent que pour ce qui lui part », `docs/kb/pwa.md:1211`) est fausse.
> - **Scénario :** le membre M est dans `sms_lines` du bien A du compte X, et membre aussi du compte Y, sans appareil abonné. Après le `--go`, M reçoit par SMS les urgences de tous les biens de X, et aussi celles de Y. Ces SMS de Y partent sur la clé Brevo de Y (`envoi.js:138`), alors que rien dans Y n'a changé. Même chose pour un titulaire qui serait membre d'un autre compte.
>
> **S2. Mineur, confidentialité.** `lib/notifications/reprise-listes.js:222` et `:224`.
> - **Ce qui se passe :** `masquer` cache seulement ce qui reste entre les 4 premiers et les 4 derniers caractères. Or les numéros de liste sont rangés au format local.
> - **Mesuré :**
>   - `06 12 34 56 78` s'affiche `0612****5678` : 8 chiffres sur 10 visibles.
>   - `612345678` s'affiche `6123****5678` : un seul chiffre caché.
>   - `j@exemple.fr` s'affiche `j***@exemple.fr` : l'adresse est entière.
> - La règle 9 du KB (« aucune adresse en clair ») n'est donc pas tenue.
>
> ## 2. Justesse de la vérification « avant = après »
>
> **1. Défaut, confirmé par exécution.** `scripts/reprendre-listes-alertes.js:137`.
> - **Ce qui se passe :** `evenements[code] = { ...effectif.evenements[code], [canal]: true }` repart à chaque tour de l'état d'avant, pas de ce qui vient d'être coché. Quand une personne a deux canaux pour le même événement, le second écrase le premier. Les clés triées passent `email` avant `sms`, donc c'est l'e-mail qui revient à sa valeur d'avant.
> - **Pourquoi ce n'est pas vu :** le plan (`reglagesApres`, qui cumule correctement) ne dit aucune perte.
> - **Scénario, reproduit :** l'adresse et le numéro du titulaire sont dans les deux listes « intervention ». Pendant le lot 2c-2, il a décoché l'e-mail de ces événements pour ne pas tout recevoir en double. Au `--go` : sortie 0, aucune perte annoncée. Ligne écrite : `{"push":true,"email":false,"sms":true,"urgent":true}`. L'e-mail que délivrait sa liste ne part plus, et rejouer ne corrige rien.
>
> **2. Défaut de méthode.** `lib/notifications/reprise-listes.js:166-191`.
> - La vérification réutilise les fonctions du planificateur (`personneDe`, `destinataire`, `cocher`). Le motif `canal_non_coche` ne peut donc pas sortir : elle vérifie le plan contre lui-même.
> - Seules les règles d'`envoi.js` sur le profil et les appareils (permis e-mail et SMS du profil, SMS seulement sans appareil) sont réellement contrôlées.
> - Les constats 3 et 4 sont exactement dans cet angle mort.
>
> **3. Défaut, vraisemblable.** `scripts/reprendre-listes-alertes.js:91`.
> - **Ce qui se passe :** le script juge les droits avec `bien: { id }` seul. Les émetteurs passent `{ id, ref }` (`bien.js`, `evenements-*.js`).
> - **Mesuré :** pour un membre dont le périmètre porte l'ancien UUID d'un bien archivé puis recréé, `property_refs` reste égal à la référence, par le trigger. `dansPerimetre` rend alors `false` avec `{ id: nouveau }` et `true` avec `{ id: nouveau, ref }`.
> - **Scénario :** le script juge que ce membre ne reçoit pas l'événement et crée un contact SMS à son numéro. À l'envoi réel, il le reçoit bien, donc ce contact se tait (`notifier.js:145-146`). Son SMS n'est pas coché, puisque le SMS est décoché par défaut. Rien ne part, et la vérification dit « 0 perte ».
>
> **4. Mineur, confirmé par simulation.** `lib/notifications/reprise-listes.js:92` et `:181-182`.
> - **Ce qui se passe :** `personneDe` prend la première personne qui porte l'adresse. `notifier.js:136-146`, lui, fait taire le contact si n'importe quel destinataire de l'événement porte cette adresse.
> - **Scénario :** deux membres partagent un numéro. M1, sans droits, est listé avant M2, qui en a. Le plan donne 1 contact, rien de coché, 0 perte. À l'envoi, le contact se tait à cause de M2, dont le SMS n'est pas coché : rien ne part.
>
> **5. Défaut, ou mineur.** `lib/notifications/reprise-listes.js:97`.
> - **Ce qui se passe :** une référence de bien introuvable sort du compte « avant ». Le script finit en sortie 0 avec une simple mention.
> - **Pourquoi c'est une perte :** l'ancienne liste n'avait pas besoin d'une ligne dans `properties`. Les biens Beds24 viennent de `fetchProperties(beds24Key)` (`api/cron.js:885-889`), et leur matérialisation est « non bloquante ». Le nouvel envoi, lui, n'atteint aucun contact sans ligne dans `properties` (`contacts.js`, `idDuBien`).
> - C'est une perte, non bloquante, contraire à l'exigence. La phrase « aucun événement ne peut plus y naître » est affirmée, pas mesurée.
>
> ## 3. Le script
>
> **6. Défaut de conception : écritures partielles, et blocage pendant la coupure.** `scripts/reprendre-listes-alertes.js:120-146` et `:153`.
> - **Écritures partielles :** les réglages s'écrivent personne par personne, puis vient l'insertion des contacts. Un refus d'`enregistrer` sur la deuxième personne arrête tout. La première est déjà écrite, et aucun contact n'est créé.
> - **Pendant la coupure :** `--go` n'est permis qu'avec les listes coupées. Un blocage pour perte, ou un arrêt en cours de route, laisse donc les destinataires de ce compte sans rien, jusqu'à correction.
> - **L'à blanc ne prévient pas :** il ne valide pas ce qui sera écrit (`validerEvenements`, `validerPlages`). Il dit « OK » là où le `--go` échouera.
> - **Fenêtre :** l'état peut changer entre l'à blanc lancé avant la coupure et le `--go` (un appareil abonné avec la notification décochée, par exemple). Le compte se bloque alors entièrement, et tous ses contacts sont perdus, pas seulement la ligne fautive.
>
> **7. Mineur.** `scripts/reprendre-listes-alertes.js:153` et `:181`.
> - **Ce qui se passe :** la garde lit `LISTES_COUPEES` dans le code de l'arbre local, pas dans la production.
> - **Scénario :** un `--go` lancé depuis la branche de l'étape 4 avant son déploiement. La production envoie encore par les listes, donc tout est reçu en double.
>
> **8. Mineur, règle 6 du dépôt.** `scripts/reprendre-listes-alertes.js:103-104`.
> - **Ce qui se passe :** `notifications_contacts` est lue sans pagination ni plafond.
> - **Scénario :** au-delà de 1000 lignes, la lecture est tronquée en silence. Les adresses désinscrites ne sont plus toutes vues, donc une adresse désinscrite peut être recréée, contre Q30. Le volume est irréaliste aujourd'hui.
>
> **9. Mineur.** `scripts/reprendre-listes-alertes.js:143-144`.
> - **Second rédacteur :** l'insertion directe court-circuite le module déclaré seul rédacteur de la table dans la migration (`lib/notifications/contacts.js`).
> - **Format des numéros :** les numéros sont rangés au format local (`0611111111`). L'envoi reste correct, parce que `normalizePhone` les remet au format international.
> - **Rejouer peut défaire une correction :** les contacts déjà en base sont comparés exactement (`memeContact`). Un contact que le titulaire a corrigé dans l'interface entre deux passages (alerte retirée, bien ajouté) est donc recréé, ce qui réactive l'alerte qu'il avait retirée.
>
> Le reste est sain :
> - La pagination par clé de `lireConfigs` est correcte.
> - Les pannes de lecture arrêtent bien le compte avant toute écriture.
> - Une configuration illisible est traitée comme vide, exactement comme le faisait l'ancien envoi : aucune perte.
>
> ## 4. Les tests
>
> **10. Défaut.** `tests/notifications-reprise-listes.test.js:269`.
> - `assert.equal(r.evenements.urgence_ia.email, true)` passerait contre un script qui ne coche rien : la valeur effective par défaut de l'e-mail est déjà `true`, et le spread la recopie.
> - Aucun test ne met une personne dans les deux listes, avec un canal décoché au départ. C'est exactement le constat 1.
>
> **11. Mineur.** `tests/notifications-reprise-listes.test.js:81`.
> - Le test de l'adresse du titulaire vérifie `reglagesApres`, le plan, pas la ligne réellement écrite. Or c'est entre le plan et l'écriture que le constat 1 se produit.
>
> **12. Mineur.** `tests/notifications-reprise-listes.test.js:256` et `:317`.
> - Les assertions « pas en clair » ne vérifient que le numéro complet.
> - Ligne 317 : `0600****0001` passe, avec 8 chiffres sur 10 visibles.
>
> **13. Mineur.** `tests/notifications-reprise-listes.test.js:126` et `:54`.
> - Ligne 126 : le test fige comme correcte l'affirmation du constat 5 sur les biens introuvables.
> - Ligne 54 : `effectifs = new Map()` donne au planificateur des réglages non effectifs. `push` y vaut `undefined`, ce qui n'est pas ce que fournit le script. Les tests de l'appareil compensent en passant leurs propres réglages.

**Suite donnée** (constat S1 de sécurité : correctifs, puis UNE re-review des
seuls correctifs) :
- **S1** — une personne qui reçoit aussi un autre compte (membre ailleurs, ou
  titulaire de biens à elle) n'est jamais cochée par la liste de celui-ci :
  perte `personne_sur_plusieurs_comptes`, le compte ne s'écrit pas. Et ce qui
  part EN PLUS dans le compte se compte et se dit (règle 6).
- **S2** — `masquer` ne montre plus que l'initiale d'un e-mail (partie locale
  d'au moins trois caractères) et les deux derniers chiffres d'un numéro ; le
  test vérifie qu'aucun morceau du numéro n'apparaît.
- **1** — la ligne écrite est l'état d'après du plan, tel quel ; un test lit la
  ligne ÉCRITE d'un titulaire présent dans les deux listes, e-mail décoché au
  départ.
- **2 et 4** — la vérification suit le point d'envoi : le contact se tait dès
  qu'UNE personne destinataire porte l'adresse, et c'est cette personne qui se
  coche.
- **3** — les droits se demandent avec `{ id, ref }`.
- **5** — un bien introuvable est une perte ; `--ignorer-bien=` sur décision.
- **6 et 7** — la coupure se fait compte par compte par la reprise elle-même
  (règle 7) : plus d'interrupteur global, plus de trou ni de double envoi selon
  l'ordre des déploiements ; validation complète à blanc ; coupure refusée si
  la config a changé. `LISTES_COUPEES` disparaît au profit de
  `REPRISE_OUVERTE` (règle 9). La suite donnée 4 de l'étape 1 est tenue ainsi.
- **8** — contacts existants lus par curseur.
- **9** — l'écriture passe par `creerContacts` (biens relus sur le compte, tout
  ou rien) ; le numéro se range tel que saisi, espaces retirés (ce que la
  liste envoyait). Le cas « contact corrigé entre deux passages puis recréé »
  ne se produit plus : un compte repris n'a plus de liste.
- **10 à 13** — tests réécrits sur des réglages effectifs ; la ligne écrite,
  le bien introuvable et le masquage sont vérifiés.
- **À tenir à l'étape 4** : le préremplissage des listes par
  `pages/onboarding.html` (`seedAlertConfig`) recrée une liste « e-mail du
  compte » pour tout nouveau compte, et le tiroir Alertes de Messages en
  réécrit — les deux doivent cesser avant d'ouvrir `REPRISE_OUVERTE` (accord de
  Thierry requis pour `pages/onboarding.html`).


**Rapport de la re-review des correctifs de l'étape 2, reçu le 10 novembre 2026,
recopié mot pour mot avant tout correctif** (sous-agent ; arbre
`/home/claude/hs-2c3`, branche `pwa-lot-2c3-contacts`, plage
`adcf3519abe694288c1d39850c2e507e908d9e06..9bdeb3f0cb5a7dc9107ab032a77985645fe98099` ;
chaque fichier cité est dans le diff, les autres sont lus comme preuve) :

> **Ce que j'ai lu :** arbre `/home/claude/hs-2c3`, branche `pwa-lot-2c3-contacts`, tête `9bdeb3f0cb5a7dc9107ab032a77985645fe98099`. Plage relue : `adcf3519abe694288c1d39850c2e507e908d9e06..9bdeb3f0cb5a7dc9107ab032a77985645fe98099`. Tous les constats portent sur les cinq fichiers du diff. Les autres fichiers n'ont servi que de preuve.
>
> Tests : `tests/notifications-reprise-listes.test.js` passe 32 sur 32, et `tests/notifications-*.test.js` 206 sur 206. Je n'ai rien écrit dans l'arbre : les simulations ont tourné dans `/tmp`, que j'ai supprimé ensuite.
>
> **Le verdict :** aucun nouveau constat de sécurité. S1 est fermé, mais trop largement : le correctif bloque tout membre, y compris ceux qui ne reçoivent aucun autre compte (R1). C'est un défaut à corriger sans nouvelle review. Les constats 1, 3, 4, 8, 9 et S2 sont réellement fermés.
>
> ## Les constats
>
> **R1. Défaut, régression créée par le correctif S1. Reproduit.**
> - **Où :** `scripts/reprendre-listes-alertes.js:86-89` (`autresComptesDe`).
> - **Ce qui se passe :** le code cherche les profils `member_user_id = userId, access_mode = 'compte'` dont `account_user_id` diffère du compte repris. Or chaque utilisateur, membre compris, a son propre profil de titulaire : `account_user_id = member_user_id = lui-même`. Ce profil est créé par `handle_new_user` (`migrations/0001-triggers-auth-users.sql:47-51`) et a été rattrapé pour les anciens comptes (`2026-09-01-profils-et-droits-structures.sql:315`).
> - **Conséquence :** tout membre est jugé « sur plusieurs comptes ». La vérification par les biens (lignes 90-93) n'est jamais atteinte pour un membre, et aucun membre n'est jamais coché.
> - **Scénario, simulé avec le vrai script et un faux client de base :** le numéro d'un membre destinataire est dans `sms_lines`. Le SMS est décoché par défaut. Résultat : 5 pertes `personne_sur_plusieurs_comptes`, sortie 1, compte bloqué.
> - **Impact :** rien n'est perdu, puisque les listes continuent d'envoyer. Mais la reprise ne peut aboutir pour aucun compte de ce type. La règle 2 du KB (`docs/kb/pwa.md:1213-1215`) dit l'inverse.
> - **Pourquoi les tests ne le voient pas :** la table `profiles` du faux client (`tests/...:303`, `:433`) ne contient pas ce profil propre.
> - **À prévoir en corrigeant :** si on exclut `account_user_id === userId`, le critère « a des biens en table » laisse passer un titulaire Beds24 dont les biens ne sont pas encore enregistrés dans `properties`. Le cron traite ces comptes à partir de `fetchProperties` (`api/cron.js:885-889`), et l'enregistrement des biens y est non bloquant. C'est le seul trou S1 restant, et il est rare.
>
> **R2. Défaut mineur. Reproduit.**
> - **Où :** `scripts/reprendre-listes-alertes.js:105-110`, avec `reprise-listes.js:124-130`.
> - **Ce qui se passe :** une clé de liste n'est cherchée que dans `provider_property_id`. Or `seedAlertConfig` range certaines clés sous `p.provider_property_id || p.id`, et `bien.js` cherche ensuite par `id`.
> - **Scénario :** une liste rangée sous l'UUID d'un bien existant, sans référence provider, sort `bien_introuvable`. Le compte est bloqué. La seule issue proposée, `--ignorer-bien=`, supprimerait une liste qui fonctionne.
>
> **R3. Défaut mineur : un double envoi reste possible. Reproduit.**
> - **Où :** `scripts/reprendre-listes-alertes.js:204-219`, et `:42-56` puis `:239-241`.
> - **Ce qui se passe :** les contacts et les réglages sont écrits avant la coupure. Si la coupure est refusée (`config_modifiee_entre_temps`) ou si un réglage échoue, les contacts restent créés et les listes restent actives. Chaque adresse reçoit alors tout en double jusqu'à la relance. Simulé : 1 contact créé, liste toujours présente, sortie 1.
> - **Pourquoi la fenêtre est large :** toutes les configs sont lues au départ, puis traitées compte par compte. Un hôte qui touche à son mode ou à ses délais pendant que les comptes précédents sont traités déclenche ce cas.
> - **Ce qui est faux dans le KB :** « ni double envoi » (`pwa.md:1244-1245`) et la suite donnée 9 (`:1382-1383`).
> - **Suggestion :** relire la ligne de config au début de `repriseDuCompte`, et dire dans le message que les contacts sont déjà créés.
>
> **R4. Mineur.**
> - **Où :** `scripts/reprendre-listes-alertes.js:215-216`.
> - **Ce qui se passe :** la coupure conditionnelle ne repose que sur `updated_at`, et aucun trigger ne met cette colonne à jour (`0000-schema-initial.sql:1154-1159`). `scripts/rekeyer-json-config.js:70-71` écrit la config sans la changer.
> - **Scénario :** un transfert de bien en même temps que la reprise passe la condition. La coupure réécrit alors la config lue avant le transfert, et l'ancienne clé revient. Le cas `updated_at` nul, lui, est correct (`.is(null)`).
>
> **R5. Mineur. Reproduit.**
> - **Où :** `lib/notifications/reprise-listes.js:291`.
> - **Ce qui se passe :** une seconde coupure écrase le `listes_reprises` déjà en place.
> - **Scénario :** le préremplissage de l'onboarding ou le tiroir réécrit une liste, puis la reprise repasse. La liste d'origine, par exemple le SMS du gardien, disparaît de la copie gardée pour un retour arrière.
>
> **R6. Mineur, commentaire contradictoire.**
> - **Où :** `reprise-listes.js:277-279`.
> - **Ce qui se passe :** le commentaire dit « ni double envoi, ni trou, quel que soit l'ordre des déploiements ». L'en-tête du script (`:26-28`) dit l'inverse, et c'est lui qui a raison : couper avant que l'envoi aux contacts soit déployé sur la base laisse les gardiens sans rien.
> - **La garde reste une consigne, pas un contrôle :** `REPRISE_OUVERTE` est lu dans l'arbre local, pas en production.
>
> **R7. Mineur : les lecteurs de `agent_alert_config` après `mettreDeCote`.**
> - **Aucune casse :** `getPropertyMode`, `brouillons-dus` et `agent-config` pour le mode et les délais gardent `mode` et `delais`. `fusionnerBlobLegacy` accepte `listes_reprises` quand le blob est renvoyé. Un émetteur de n'importe quelle version ne trouve plus de liste.
> - **Déjà connus :** le tiroir Alertes (POST `alertes_ref`) et `seedAlertConfig` recréent des listes. C'est déjà noté pour l'étape 4.
> - **Changements non notés :**
>   - `api/simulate.js:159` n'envoie plus aucune alerte une fois les listes coupées, et n'appelle pas le point d'envoi unique.
>   - `api/alert-test.js:44-64` parcourt toute la config et accepte encore les adresses rangées sous `listes_reprises`.
>
> **R8. Mineur.**
> - **Où :** `lib/notifications/contacts.js:156`.
> - **Ce qui se passe :** `!ALERTES[a]` remonte la chaîne des prototypes, donc `validerContact` accepte `alertes: ['constructor']` (vérifié).
> - **Impact :** la contrainte de la base refuse ensuite l'écriture, donc pas de dégât. Mais le refus arrive comme `ecriture_impossible`, pas comme `alertes_illisibles`. Utiliser `Object.hasOwn`. Les biens ne sont pas validés comme UUID non plus, sans conséquence aujourd'hui.
>
> **R9. Mineur.**
> - **Où :** `reprise-listes.js:142`.
> - **Ce qui se passe :** dès qu'une personne destinataire a le canal coché, on ne coche personne d'autre. C'est vrai même si cette personne ne peut pas recevoir : canal coupé sur son profil, ou appareil abonné sans notification.
> - **Conséquence :** blocage évitable, sans danger.
>
> ## Ce qui est sain
>
> - **1 :** la ligne écrite est exactement l'état d'après du plan, qui cumule les canaux. Le test lit bien la ligne écrite.
> - **2 et 4 :** la règle « le contact se tait dès qu'un destinataire porte l'adresse » est celle de `notifier.js:136-150`. Les règles d'appareil et de profil sont celles d'`envoi.js`.
> - **3 :** les droits sont demandés avec `{ id, ref }` ; `dansPerimetre` traite `null` et `undefined` de la même façon.
> - **8 :** les contacts existants sont lus par curseur.
> - **9, `creerContacts` :** les biens sont relus sur le compte, et chaque valeur demandée doit correspondre exactement à un id rendu. La façon dont `.in()` met les valeurs entre guillemets ne compte donc pas. L'insertion est atomique.
> - **S2 :** vérifié, plus aucun morceau de numéro visible.
> - **En à blanc :** aucune écriture (`pourEnvoi` ne fait que lire), et aucune adresse en clair dans les sorties.
>
> Rien de neuf à mémoriser ; je n'ai rien tiré de la mémoire.

**Suite donnée à la re-review** (aucun constat de sécurité : correctifs sans
nouvelle review, la limite est atteinte) :
- **R1** — son propre profil de titulaire ne fait plus d'un membre un membre
  de deux comptes ; et le compte à lui produit des événements s'il a des biens
  en table **ou une clé Beds24** (présence lue, jamais la clé) — le trou S1
  restant que la re-review signalait est fermé.
- **R2** — une clé de liste se cherche par référence provider, puis par id.
- **R3** — la config se relit au début de chaque compte ; un arrêt après la
  création des contacts le dit (« doubles envois jusqu'à la relance ») ; la
  règle 7 dit « jamais de trou », plus « ni double envoi ».
- **R4** — avant la coupure, la config se relit et se compare au contenu, pas
  seulement à `updated_at` ; un transfert de bien simultané n'est plus défait.
- **R5** — `listes_reprises` est une pile : une seconde coupure garde la
  première copie.
- **R6** — le commentaire de `mettreDeCote` dit que la coupure suit le
  déploiement. `REPRISE_OUVERTE` reste une consigne lue dans l'arbre local :
  le `--go` se lance de l'arbre déployé, SHA vérifié par `gh api`.
- **R7** — noté pour l'étape 4 : `api/simulate.js` n'envoie plus d'alerte de
  liste une fois un compte coupé (il n'appelle pas le point d'envoi unique) ;
  `api/alert-test.js` accepte encore comme destinataire d'essai une adresse
  rangée sous `listes_reprises` (les mêmes adresses qu'avant la coupure : pas
  d'élargissement, mais à retirer avec le tiroir).
- **R8** — `validerContact` refuse une alerte qui n'est pas une clé propre de
  `ALERTES` (`Object.hasOwn`).
- **R9** — le plan et la vérification lisent une seule règle « ce qui part à
  une personne » ; la personne cochée est celle à qui le canal partirait.


### 12.3 Étape 3 — le bloc « Contacts prévenus » et la page de désinscription

Spec §16.8 (décisions Q33 et Q34 du 10 novembre 2026). Fichiers :
`lib/notifications/contacts.js` (seul rédacteur de la table : lister, ajouter,
modifier, retirer, réinscrire, réserver et rendre l'essai, jeton),
`api/push.js` (l'endpoint de l'onglet), `api/alertes-desinscription.js` (la
page publique), `lib/notifications/textes.js` (l'essai, la page, en trois
langues), `pages/settings.html` (le bloc), `shared/push-appareil.js`
(`contact`), `pages/guide.html`.

**Les règles, et pourquoi :**
1. **Le compte est la session, toujours.** Aucun identifiant de compte n'est lu
   dans la requête ; chaque lecture et chaque écriture filtre sur le compte ; un
   contact d'un autre compte rend « introuvable » (404), jamais « interdit » ;
   chaque bien est relu sur le compte. Un membre sans logement à lui ne voit
   pas le bloc (`contacts: null`), et le serveur refuserait ses biens.
2. **Le jeton de désinscription ne sort jamais vers l'écran**, ni la clé Brevo
   (seule sa présence est lue, comme `api/sms.js` la juge : une clé, et le SMS
   pas désactivé).
3. **L'essai (Q32, Q37)** : un par ADRESSE et par jour de Paris, dix par
   compte et par jour. La trace vit hors de la ligne du contact, dans
   `notifications_contacts_essais` (clé primaire compte, adresse, jour) :
   retirer puis recréer un contact ne rend pas d'essai, et la clé primaire EST
   la réservation (deux clics, une ligne). Réservé AVANT l'envoi ; seules les
   adresses réservées partent ; jamais vers un désinscrit ; e-mail avec son
   lien de désinscription, SMS par la clé Brevo du compte, langue du
   titulaire. **Ce qui n'est pas parti est rendu, canal par canal** (et tout,
   sur exception). **Le plafond du compte est tenu par la BASE** : chaque
   adresse réservée prend un rang de 1 à 10, unique par compte et par jour ;
   la remise efface clé par clé, en égalité exacte. Dix ADRESSES par jour : un
   contact avec un e-mail et un numéro en compte deux, et le message le dit.
   Les jours passés du compte partent à la réservation suivante. Un numéro se
   normalise comme l'envoi le corrige (« 612345678 » = « 0612345678 »).
4. **La page publique** : un GET ne change jamais rien (les messageries
   d'entreprise ouvrent les liens) ; elle montre l'adresse masquée, les
   logements de TOUTES les lignes que le bouton fera taire, et un bouton ; le
   POST fait le geste. `no-store`,
   `noindex`, une CSP `default-src 'none'`, aucun script, dans la langue du
   titulaire.
5. **Se désinscrire vaut pour l'ADRESSE dans ce compte** : tous les contacts
   du compte qui portent l'une des adresses du lien se taisent, et reviennent
   ensemble ; le même e-mail chez un autre hôte continue. Deux lignes d'une
   même personne sans adresse commune (un e-mail seul, un numéro seul) restent
   distinctes : la page parle de l'adresse. Le contact revient par le même
   lien, le titulaire par « Réinscrire » (Q33).
5 bis. **Quand l'adresse change** — l'e-mail ou le numéro, l'un suffit (Q35,
   Q38) : la ligne repart inscrite et son jeton change (l'ancien lien ne fait
   plus rien) ; l'écriture est conditionnée aux adresses lues (deux onglets ne
   laissent pas un ancien e-mail avec le nouveau jeton). **L'adresse de
   quelqu'un qui s'est désinscrit** (une autre ligne du compte), quand elle est
   AJOUTÉE, ne s'enregistre qu'après confirmation (Q36) : 409
   `adresse_desinscrite` avec sa date, puis `confirme: true`. Retirer une ligne
   désinscrite, ou changer son adresse, efface cette trace : l'écran le dit
   avant. La page publique dit l'état de l'adresse : une ligne encore active,
   et le bouton propose d'arrêter.
6. **Le budget** : le GET de l'onglet lit six tables, une fois chacune, en
   parallèle (appareils, réglages, logements, contacts, porte Brevo, essais du
   jour) — zéro appel ajouté côté navigateur ; un test les compte. Chaque lecture
   du bloc tombe seule. Chaque geste fait un appel et rend la liste à jour,
   refus compris ; une liste illisible fait relire l'onglet.
   **Mesure avant/après (case 8)** : appels du navigateur 1 → 1 ; requêtes
   Supabase du GET 2 → 6 (comptées par le test) ; les octets se mesurent à la
   recette sur staging, sur un compte réel, et s'inscrivent ici.
7. **Défense en profondeur assumée** : la désinscription filtre les lignes à
   mettre à jour par le compte du jeton ET par leurs ids tirés de ce compte ;
   les noms de logements de la page, par le compte ET par les biens du contact.
   Une contre-épreuve qui retire l'un des deux filtres reste verte : c'est
   l'autre qui tient.

**Rapport de la review de l'étape 3, reçu le 10 novembre 2026, recopié mot pour
mot avant tout correctif** (sous-agent ; arbre `/home/claude/hs-2c3`, branche
`pwa-lot-2c3-contacts`, plage
`56429490f108a57cb485a9a3fa056649765c634f..6f7d939f676ff02a26d331de8c22c305214fbf97` ;
chaque fichier cité est dans le diff, les autres sont lus comme preuve) :

> **Revue du commit `pwa-lot-2c3-contacts` (étape 3, contacts prévenus)**
>
> - **Arbre lu :** `/home/claude/hs-2c3`. Je n'ai rien ouvert hors de cet arbre ; la spec a été lue par `git show eab33920…`.
> - **Branche :** `pwa-lot-2c3-contacts`.
> - **SHA de tête :** `6f7d939f676ff02a26d331de8c22c305214fbf97`.
> - **Plage relue :** `56429490f108a57cb485a9a3fa056649765c634f..6f7d939f676ff02a26d331de8c22c305214fbf97`, soit les 11 fichiers annoncés. Chaque constat ci-dessous porte sur l'un d'eux.
> - **Tests :** les 3 fichiers touchés passent (72 sur 72), la suite complète aussi (7557 sur 7557, 0 rouge). `scripts/i18n-check.js` et `tests/masquage-hidden.test.js` passent.
>
> L'arbre est inchangé après tout ça (`git status` : seul `node_modules`, non suivi, déjà là avant). Pour vérifier deux constats, j'ai écrit deux scripts dans `/tmp/revue-2c3/`, hors de l'arbre.
>
> ## 1. Sécurité
>
> **S1 — Le plafond « un essai par jour » (Q32) se contourne : n'importe quel compte peut faire envoyer autant d'e-mails qu'il veut à une adresse de son choix. Gravité : sécurité.**
> - **Où :** `api/push.js:264-282`, `lib/notifications/contacts.js:218-223` et `259-275`.
> - **Ce qui se passe :** le plafond est porté par `dernier_essai_le`, une colonne de la ligne du contact. Un contact neuf a cette colonne vide. Il suffit donc de répéter « créer, essayer, retirer » : chaque nouvelle ligne a droit à son essai. Changer l'adresse d'un contact existant ne relance pas l'essai, ça c'est bien tenu.
> - **Mesuré** (`/tmp/revue-2c3/relais.js`, avec le vrai `api/push.js` et une fausse base) : cinq boucles, cinq réponses 200, cinq e-mails vers `victime@exemple.fr` le même jour.
> - **Sans même retirer :** 100 contacts sur la même adresse donnent 100 essais par jour.
> - **Pourquoi c'est de la sécurité :** l'e-mail part par la clé plateforme (`envoi.js:52`). Le dépôt a déjà classé ce cas en sécurité (`api/push.js:251-254`, `envoi.js:68-70`), et Q32 dit en toutes lettres « pas de relais vers une adresse saisie ».
> - **Ce qui limite les dégâts :** le texte est fixe (`textes.js:513`), sans aucun texte saisi par l'hôte. Le hameçonnage est donc limité. Restent l'inondation d'une boîte et la réputation de l'expéditeur de la plateforme.
> - **Piste :** un plafond qui survit à la suppression, par exemple N essais par compte et par jour, ou une trace par adresse normalisée dans le compte.
>
> **S2 — Après un changement d'adresse, l'ancien destinataire garde la main sur l'abonnement du nouveau. Gravité : sécurité de faible portée (une ancienne clé garde son pouvoir).**
> - **Où :** `lib/notifications/contacts.js:225-236` (`modifierContact`).
> - **Ce qui se passe :** la modification n'écrit que nom, e-mail, numéro, alertes et logements. Le jeton de désinscription ne change pas.
> - **Scénario :** le gardien est remplacé, et l'hôte remplace son e-mail par celui du nouveau gardien. Le lien de l'ancien gardien, présent dans ses anciens e-mails, continue de marcher :
>   - en GET, il affiche l'adresse masquée du nouveau gardien et les noms des logements ;
>   - en POST « arreter », il fait taire le nouveau gardien, et toutes les lignes du compte à sa nouvelle adresse (`contacts.js:303-309`).
> - **Conséquence :** les urgences (code d'accès non résolu, ménage refusé) n'arrivent plus. L'hôte ne le voit qu'en ouvrant Réglages, et l'ancien gardien peut recommencer à chaque fois.
> - **Mesuré** (`/tmp/revue-2c3/jeton.js`) : le jeton est identique après la modification, et l'ancien lien renvoie bien `nouveau@exemple.fr`.
> - **Piste :** changer le jeton dès que la clé de l'e-mail ou du numéro change.
>
> ## 2. Justesse
>
> **D1 — Changer l'adresse d'un contact désinscrit le laisse désinscrit. Gravité : défaut.**
> - **Où :** `contacts.js:232`.
> - **Ce qui se passe :** `desinscrit_le` est conservé. L'écran affiche « S'est désinscrit le 09/11 » pour une adresse qui ne s'est jamais désinscrite, et cette adresse ne reçoit rien tant que l'hôte n'a pas cliqué « Réinscrire ».
> - **Cas typique :** l'hôte corrige une adresse fautive qu'un inconnu avait désinscrite.
> - **Côté tests :** `tests/notifications-contacts-ecran.test.js:294-310` passe exactement par ce cas (C1 désinscrit, adresse changée en `g2@`) sans rien vérifier sur l'état d'inscription.
> - **À trancher par Thierry**, avec S2. Proposition : si l'adresse change, effacer la désinscription et changer le jeton ; sinon tout garder.
>
> **D2 — Une personne désinscrite peut être réajoutée sans que l'écran le signale. Gravité : défaut, à trancher.**
> - **Où :** `contacts.js:218-236`.
> - **Ce qui se passe :**
>   - « Ajouter un contact », ou « Modifier » vers l'adresse d'une personne désinscrite du compte, crée une ligne active (avec un nouveau jeton) sans aucun avertissement.
>   - « Retirer » supprime la ligne pour de bon, donc efface aussi la trace de la désinscription.
> - **L'incohérence :** la reprise, elle, pose la règle « une adresse désinscrite ne revient par aucun contact » (`reprise-listes.js:15`). Q33 donne bien à l'hôte « Réinscrire », mais comme un geste visible ; ici la réinscription est silencieuse.
>
> **D3 — La page publique sous-estime ce que fait le bouton. Gravité : mineur.**
> - **Où :** `api/alertes-desinscription.js:51-57` et `79`.
> - **Ce qui se passe :** la page n'affiche que les logements de la ligne du lien, alors que le POST fait taire toutes les lignes à la même adresse.
> - **Côté tests :** le test `:358` grave ce comportement (« seulement les logements de CE contact » : pas « Cœur de vie 23 »), alors que le test `:368-372` prouve que C2, qui porte « Cœur de vie 23 », est bien coupé.
> - **Piste :** afficher l'union des logements des lignes concernées.
>
> **D4 — « La personne » est mal délimitée, dans les deux sens. Gravité : mineur.**
> - **Où :** `contacts.js:303-305`.
> - **Trop large :** deux personnes qui partagent un numéro, par exemple (A, P) et (B, P). La désinscription de A coupe aussi l'e-mail de B, et le « Recevoir à nouveau » de B réinscrit A contre son gré.
> - **Trop étroite :** la reprise crée une ligne e-mail seule et une ligne SMS seule pour une même personne nommée (`reprise-listes.js:108-109`). Les deux ne sont pas reliées : après « C'est fait », les SMS continuent. Le texte de la page parle de l'adresse, donc c'est défendable, mais la KB §12.3 règle 5 promet « la personne ».
>
> **D5 — L'écran peut rester sur une liste périmée. Gravité : mineur.**
> - **Où :** `api/push.js:137-138`, `pages/settings.html:903-909` et `948-954`.
> - **Relecture en échec :** si la relecture de la liste échoue après un geste réussi, la réponse n'a pas de `contacts`. L'écran dit « Contact ajouté. », referme le formulaire, mais le contact n'apparaît pas, d'où un risque de doublon.
> - **Refus sans liste :** les réponses 409 et 404 ne portent pas la liste non plus. Après « Un essai est déjà parti », le bouton « Envoyer un essai » reste actif.
>
> **D6 — L'essai peut être consommé sans être parti. Gravité : mineur.**
> - **Où :** `api/push.js:159-162`, `contacts.js:277-279`.
> - **Erreur ignorée :** `rendreEssai` ne lit pas son erreur. Si cette écriture échoue, l'hôte lit « L'essai n'est pas parti », puis au clic suivant un 409 « déjà parti aujourd'hui » qui est faux.
> - **Remise sans condition :** autour de minuit, elle peut effacer la réservation d'un autre clic, et donc offrir un essai de plus.
> - **Exception après réservation :** si `reglages.lire` lève une exception après la réservation, la réponse est un 500 et l'essai est consommé.
>
> **D7 — Le GET de l'onglet quand une lecture échoue. Gravité : mineur.**
> - **Où :** `api/push.js:108-116`.
> - **Membre sans logement :** `b.error || !l.ok` est testé avant « aucun logement ». Un membre sans logement dont la lecture des contacts tombe reçoit « Vos contacts prévenus n'ont pas pu être lus », pour un bloc qu'il ne voit jamais.
> - **Troncature silencieuse :** `PLAFOND_BIENS = 1000` coupe sans le dire (règle 6 de la case performance). C'est pratiquement inatteignable.
> - **Ce qui est correct :** une panne des logements ou des contacts donne `contacts_indisponibles`, sans faire tomber les appareils ni les réglages. Une panne de la porte Brevo donne `brevo: null`, donc aucune phrase affichée, ce qui est voulu.
>
> **D8 — Dépassement du plafond de 100. Gravité : mineur.**
> - **Où :** `contacts.js:218-223` et `300-301`.
> - **Ce qui se passe :** le contrôle du plafond n'est pas atomique (deux créations simultanées à 99 donnent 101). La reprise (`creerContacts`) n'a pas de plafond. Et la désinscription lit 101 lignes sans ordre : au-delà, des lignes à la même adresse peuvent rester actives.
>
> **Documentation — Mesure avant/après absente. Gravité : mineur.**
> - **Où :** `docs/kb/pwa.md` §12.3.
> - **Ce qui manque :** la case performance 8 (trois nombres mesurés : appels, requêtes, octets), alors que la spec §16.8 renvoie à ce paragraphe pour la trouver.
>
> ## 3. Les tests
>
> **Les deux tests existants modifiés : changements légitimes.**
> - `cache-prive-endpoints` : j'ai recompté, il y a exactement 12 endpoints sans garde, et `api/alertes-desinscription.js` est nommé. Le plafond reste serré.
> - `channel-webhook-register` : `send` est nécessaire. Sans lui, la nouvelle page lève une exception jusque dans son `catch`, et le balayage la déclare « inexaminable ». L'ajout n'affaiblit aucune assertion, et la page est réellement examinée (404 pour les deux valeurs).
>
> **Les tests nouveaux qui prouvent bien leur titre.**
> - Le test du jour de Paris (`:143-161`) échouerait contre un jour UTC ou une fenêtre glissante de 24 h.
> - Le test des deux clics (`:163-170`) échouerait sans l'écriture conditionnelle.
> - Les tests « autre compte » échoueraient si le filtre sur le compte disparaissait, puisque la fausse base compte les lignes écrites.
> - Le corps envoyé par l'écran est comparé en entier.
>
> **Les trous.**
> - Aucun test ne couvre S1, S2, D1 ni D2.
> - Le test `:358` fige D3 au lieu de le détecter.
>
> ## Vérifié, sans constat
>
> - **Compte :** le compte est toujours la session. Un `compte` placé dans le corps de la requête est ignoré (testé).
> - **Filtrage :** chaque écriture filtre sur `compte_id`, chaque logement est relu sur le compte, et un id qui n'est pas un UUID ne va pas en base.
> - **Jeton et clé Brevo :** le jeton n'est jamais renvoyé à l'écran (les colonnes lues l'excluent, et `contactEcran` ne garde qu'une liste fermée de champs). La clé Brevo n'est pas lue, seule `brevo_enabled` l'est.
> - **Page publique :**
>   - `private, no-store`, `noindex` et la CSP sont posés avant le premier refus, 405 compris ;
>   - un GET n'écrit rien ;
>   - le jeton est validé par `^[0-9a-f]{64}$` avant toute requête, ce qui correspond au format de la migration ;
>   - toutes les valeurs insérées sont échappées, guillemets compris, et il n'y a aucun script.
>   - La CSP n'a pas de `base-uri` : simple durcissement optionnel, puisqu'il n'y a aucun point d'injection.
> - **Écran :** tout ce qui vient du serveur passe par `esc`, `message()` écrit en `textContent`, et aucune classe CSS ni aucun identifiant n'entre en collision avec le reste de la page.
>
> Rien de nouveau à proposer pour la mémoire.

**Suite donnée** (deux constats de sécurité, S1 et S2 : correctifs, puis UNE
re-review des seuls correctifs ; décisions de Thierry Q35 à Q37 du 10 novembre
2026, spec `pwa-lot-2-spec` `61e0cd4f`) :
- **S1** — l'essai vit dans `notifications_contacts_essais` (ajoutée à la
  migration du lot, pas encore appliquée nulle part) : une fois par adresse et
  par jour, dix par compte (Q37) ; la colonne `dernier_essai_le` disparaît.
- **S2** — le jeton change dès que l'e-mail change.
- **D1** — la ligne repart inscrite quand aucune ancienne adresse ne reste (Q35).
- **D2** — confirmation pour l'adresse d'un désinscrit (Q36) ; retirer une
  ligne désinscrite le dit avant.
- **D3** — la page montre les logements de toutes les lignes concernées.
- **D4** — c'est l'adresse qui se désinscrit, et la règle 5 le dit.
- **D5** — la liste revient avec chaque réponse, refus compris ; une liste
  illisible fait relire l'onglet.
- **D6** — la remise retire ses propres lignes de réservation, lit son erreur,
  et se fait aussi sur exception.
- **D7** — chaque lecture du bloc tombe seule ; sans logement, pas de bloc ; un
  nombre de logements au-delà du plafond rend « indisponible », jamais une
  liste coupée.
- **D8** — accepté : le plafond de 100 contacts n'est pas atomique (deux
  créations simultanées à 99 donnent 101), et la reprise n'en a pas ; la
  désinscription lit les lignes du compte triées, jusqu'à 1000.
- **Documentation** — la mesure avant/après est à la règle 6.

**Rapport de la re-review des correctifs de l'étape 3, reçu le 10 novembre 2026,
recopié mot pour mot avant tout correctif** (sous-agent ; arbre
`/home/claude/hs-2c3`, branche `pwa-lot-2c3-contacts`, plage
`6f7d939f676ff02a26d331de8c22c305214fbf97..e319249238df75196c0113b93531af9a17b376fa` ;
chaque fichier cité est dans le diff, les autres sont lus comme preuve) :

> **Re-review des correctifs, étape 3 du lot 2c-3 (contacts prévenus)**
>
> - **Arbre lu :** `/home/claude/hs-2c3`. Je n'ai rien ouvert en dehors. La spec a été lue par `git show 61e0cd4f…`.
> - **Branche :** `pwa-lot-2c3-contacts`.
> - **SHA de tête :** `e319249238df75196c0113b93531af9a17b376fa`.
> - **Plage relue :** `6f7d939f…..e3192492…`, soit les 7 fichiers annoncés. Chaque constat porte sur l'un d'eux.
> - **Tests :** le fichier de l'étape passe à 31 sur 31. Les 20 fichiers de tests qui touchent ces modules passent à 426 sur 426, et la suite complète à 7566 sur 7566.
> - **Arbre inchangé :** `git status` ne montre que `node_modules`, non suivi, déjà là avant. Mes scripts de vérification sont dans `/tmp/rr2c3/`, hors de l'arbre.
>
> **Verdict.** S2 est fermé pour le cas rapporté. S1 n'est fermé que si les essais arrivent un par un : deux constats de sécurité restent, R1 et R2.
>
> ## 1. S1 et S2
>
> **R1 — Le plafond de dix essais par compte ne tient pas quand les clics arrivent en même temps. Gravité : sécurité, de portée bornée.**
> - **Où :** `lib/notifications/contacts.js:332-340` et `migrations/2026-11-10-notifications-contacts.sql:108-117`.
> - **Ce qui se passe :** le serveur lit le nombre d'essais du jour, puis insère. La clé primaire ne protège qu'une adresse à une date ; rien ne protège le total du compte.
> - **Mesuré** (`/tmp/rr2c3/course.js`, avec le vrai module et une fausse base) : 30 clics simultanés sur 30 adresses différentes donnent 30 réservations ; 100 clics en donnent 100. Le plafond attendu est 10.
> - **Scénario :** 100 contacts `victime+1@gmail.com` à `victime+100@gmail.com` (le plafond par adresse ne connaît pas les alias), puis 100 POST en parallèle. Résultat : environ 100 e-mails partent par la clé de la plateforme vers la même boîte.
> - **Limite :** une seule rafale par jour et par compte, puisque le compte dépasse ensuite 10. C'est bien mieux qu'avant (illimité), mais Q37 n'est pas tenu.
> - **Test manquant :** le test « deux clics » ne porte que sur une même adresse.
> - **Piste :** une borne posée en base, par exemple un rang de 1 à 10 unique par compte et par jour, ou une fonction SQL avec un verrou.
>
> **R2 — Une adresse piégée efface la réservation d'une autre adresse. Gravité : sécurité de faible portée (injection de filtre).**
> - **Où :** `lib/notifications/contacts.js:350-351` (`rendreEssai`, filtre `.in('cle', …)`), et `RE_EMAIL` à la ligne 140, qui accepte `"`, `,`, `(` et `)`.
> - **Ce qui se passe :** le client Supabase (postgrest-js 2.102.1) met entre guillemets une valeur qui contient une virgule, sans échapper les guillemets qu'elle contient déjà.
>   - L'e-mail `a",e:victime@gmail.com,"b.c` est accepté par la validation.
>   - La remise envoie alors le filtre `cle=in.("e:a",e:victime@gmail.com,"b.c")`. J'ai vérifié cette URL avec le vrai client.
>   - Selon la grammaire des listes de PostgREST, ce filtre contient trois valeurs. Je ne l'ai pas éprouvé sur un vrai serveur.
> - **Scénario :**
>   1. Un essai part vers la victime.
>   2. Un essai part vers le contact piégé ; Brevo refuse l'adresse, rien ne part, la réservation est rendue.
>   3. Cette remise efface la réservation de `victime@gmail.com`, et pas la sienne.
>   4. L'attaquant recommence au premier point.
> - **Limite :** l'effacement reste dans le compte et le jour de l'attaquant. La ligne piégée reste comptée (+1 par tour), donc le plafond du compte borne l'attaque : environ 10 envois par jour à la même adresse au lieu d'un.
> - **Piste :** effacer par clé exacte (`.eq('cle', k)`, deux clés au plus) et resserrer `RE_EMAIL`.
>
> **R3 — Deux formes d'un même numéro donnent deux adresses différentes. Gravité : mineur.**
> - **Où :** `contacts.js:198-200` (`clesAdresse`, qui utilise `cleTelephone`).
> - **Ce qui se passe :** « 612345678 » donne la clé `t:+612345678`, alors que l'envoi (`api/sms.js:138`) le corrige en `+33612345678`, le même numéro que « 0612345678 ». Ce numéro reçoit donc deux essais par jour, et la règle Q36 comme la désinscription ne relient pas ces deux formes.
> - **Côté e-mail :** les alias (`+`, points de Gmail, `googlemail.com`) sont inhérents. C'est le plafond du compte qui borne, d'où l'importance de R1.
>
> **S2 : fermé pour le cas rapporté.** Un changement d'e-mail donne un nouveau jeton (32 octets aléatoires, au bon format), et l'ancien lien rend « lien plus valable ». La file des heures calmes relit l'e-mail et le jeton sur la même ligne (`file.js:148-150`), donc aucun ancien e-mail ne part avec un nouveau jeton. Restent trois points.
>
> **R4 — Le changement partiel d'adresse est plus étroit que Q35. Gravité : à faire trancher par Thierry.**
> - **Où :** `contacts.js:287-295`.
> - **Ce qui se passe :** le jeton ne change que si l'e-mail change, et la ligne ne repart inscrite que si aucune ancienne adresse ne reste. Q35 dit : « l'adresse change → il repart inscrit, l'ancien lien cesse de marcher ».
>   - Si seul l'e-mail change (le numéro est gardé), la nouvelle adresse ne reçoit rien alors qu'elle ne s'est jamais désinscrite.
>   - Si seul le numéro change, le jeton reste le même.
> - **Pas une faille :** le lien vit dans les e-mails, et le détenteur d'un e-mail inchangé reste destinataire de la ligne. Mais c'est plus étroit que la décision.
>
> **R5 — Le lien d'une autre ligne agit sur les lignes ajoutées plus tard. Gravité : mineur.**
> - **Où :** `contacts.js:375-376`.
> - **Ce qui se passe :** le lien de toute ligne encore en place fait taire toutes les lignes du compte qui partagent une adresse avec elle, y compris une ligne ajoutée plus tard pour quelqu'un d'autre.
> - **Scénario :** L1 (e-mail de l'ancien gardien, téléphone d'astreinte) reste en place pour un autre logement. L'hôte ajoute L2 (e-mail du nouveau gardien, même téléphone d'astreinte). Le lien de L1 fait taire L2, e-mail du nouveau gardien compris.
> - **C'est D4 « trop large », déjà accepté.** Je le signale parce que la question était posée.
>
> **R6 — La modification ne vérifie pas l'e-mail lu. Gravité : mineur, théorique.**
> - **Où :** `contacts.js:278-297`.
> - **Ce qui se passe :** deux onglets lisent le contact avec l'ancien e-mail. Le premier enregistre le nouvel e-mail avec un nouveau jeton. Le second, avec son formulaire périmé, réécrit l'ancien e-mail sans changer le jeton. La ligne garde donc l'ancien e-mail avec le jeton créé pour le nouveau.
> - **Exploitable** seulement si un e-mail est parti vers la nouvelle adresse entre les deux écritures.
> - **Piste :** conditionner l'écriture à l'e-mail lu.
>
> ## 2. Q35, Q36 et D1 à D7
>
> **État de chaque constat :**
> - **D1 (Q35) :** fermé quand toutes les adresses changent ; le changement partiel est R4.
> - **D2 (Q36) :** fermé pour l'ajout, et pour la modification vers l'adresse d'une autre ligne. Voir R7 et R8.
> - **D3 :** fermé, avec un test.
> - **D4 :** la règle est documentée.
> - **D5 :** fermé : la liste revient avec chaque réponse, refus compris.
> - **D6 :** fermé : le jour est gardé dans la réservation, la remise ne retire que ses propres lignes, son erreur est lue, et l'exception est couverte.
> - **D7 :** fermé.
> - **Reprise des listes :** aucune régression. `creerContacts`, `cleEmail` et `cleTelephone` sont inchangés, aucune référence à `dernier_essai_le` ne reste (fichiers js, html et sql), et les tests de la reprise passent.
>
> **R7 — Fausse alerte « adresse désinscrite ». Gravité : défaut mineur.**
> - **Où :** `contacts.js:289-290`.
> - **Ce qui se passe :** le contrôle porte sur toutes les adresses de la nouvelle version, pas seulement sur celles qu'on ajoute.
> - **Mesuré** (`/tmp/rr2c3/q36.js`, cas 1) : L1 (E, P) est active et L2 (E) est désinscrite. Changer seulement le numéro de L1 rend 409 « Cette adresse s'est désinscrite », alors que E n'est pas ajoutée.
> - **Piste :** ne contrôler que les adresses absentes de l'ancienne version.
>
> **R8 — Q36 se contourne en deux modifications, sans avertissement. Gravité : mineur.**
> - **Où :** `contacts.js:288-295`.
> - **Mesuré** (cas 2) : L1 désinscrite par V. « Modifier » vers une autre adresse la fait repartir inscrite (Q35) ; « Modifier » de nouveau vers V la laisse active sur V, sans aucune confirmation.
> - **Ce qui manque :** la trace s'efface à la première modification, et l'écran ne le dit pas, contrairement à « Retirer » (`pages/settings.html:956`). Ce n'est pas de la sécurité, mais D2 se rouvre par ce chemin.
>
> **R9 — La page publique montre l'état d'une seule ligne. Gravité : mineur.**
> - **Où :** `api/alertes-desinscription.js:84`.
> - **Ce qui se passe :** la page montre l'état de la ligne du lien, alors que le bouton agit sur toutes les lignes de l'adresse.
> - **Q36 crée exactement ce cas :** L1 désinscrite, puis L2 ajoutée à la même adresse avec confirmation. L'ancien lien de L1 affiche « Recevoir à nouveau » alors que la personne reçoit déjà par L2.
>
> **R10 — Un échec partiel consomme l'adresse du canal qui a échoué. Gravité : mineur, pas une régression.**
> - **Où :** `api/push.js:188-193`.
> - **Ce qui se passe :** la réservation n'est rendue que si rien n'est parti.
> - **Scénario :** l'e-mail part, mais le SMS échoue parce que Brevo n'est pas connecté, précisément le cas que l'essai sert à révéler. L'adresse SMS reste prise et compte dans les dix. L'hôte connecte Brevo, réessaie, et lit « déjà parti vers cette adresse ».
>
> **R11 — « 10 essais » compte des adresses, pas des clics. Gravité : à faire trancher.**
> - **Où :** `contacts.js:336` et `api/push.js:79`.
> - **Ce qui se passe :** un contact qui a un e-mail et un numéro consomme deux essais. Cinq clics peuvent donc afficher « Vous avez déjà envoyé 10 essais aujourd'hui ».
>
> **R12 — La table des essais n'est jamais purgée. Gravité : mineur.**
> - **Où :** `migrations/2026-11-10-notifications-contacts.sql:108-117`.
> - **Ce qui se passe :** seul le jour courant est lu, mais les lignes des jours passés restent. Le volume est faible.
>
> ## 3. Sécurité générale du diff
>
> - **Compte :** le compte est toujours celui de la session. Chaque nouvelle lecture ou écriture filtre sur le compte : essais du jour, recherche des désinscrits, remise de l'essai, lignes du lien. La réponse « adresse désinscrite » ne parle que d'une ligne du compte.
> - **Jeton :** il ne sort jamais vers l'écran. La réponse ne porte que le motif, la date de désinscription, le bilan et la liste. `COLONNES_ECRAN` ne contient pas le jeton.
> - **Confirmation (Q36) :** `confirme` n'est pris que s'il vaut exactement `true`.
> - **Migration :** la nouvelle table a RLS activée, aucune policy, et une clé étrangère en cascade.
> - **Injection :** R2 est la seule trouvée.
>
> Rien de nouveau à proposer pour la mémoire.

**Suite donnée à la re-review** — deux constats de sécurité de plus (R1, R2) :
Thierry a décidé le 10 novembre 2026 une troisième review, limitée à leur seul
diff (`98ff0746`), et c'est la dernière. Les autres constats sont corrigés sans
review, dans le commit suivant :
- **R1** — le rang de 1 à 10, unique par compte et par jour, en base.
- **R2** — remise par clé exacte ; e-mail sans guillemet, virgule,
  parenthèse, chevron, point-virgule ni barre oblique inverse ; un bien est un
  identifiant.
- **R3** — un mobile sans 0 ni indicatif se normalise comme à l'envoi.
- **R4** — tranché par Thierry (Q38) : une adresse qui change suffit, la ligne
  repart inscrite et son jeton change.
- **R5** — accepté (c'est D4) : le lien d'une ligne fait taire toutes les
  lignes qui partagent une de ses adresses.
- **R6** — l'écriture d'une modification est conditionnée aux adresses lues.
- **R7** — Q36 ne regarde que les adresses ajoutées.
- **R8** — changer l'adresse d'un désinscrit se confirme à l'écran.
- **R9** — la page dit l'état de l'adresse, pas de la seule ligne.
- **R10** — ce qui n'est pas parti est rendu, canal par canal.
- **R11** — dix adresses par jour, et le message le dit.
- **R12** — les jours passés du compte partent à la réservation suivante.

**Rapport de la troisième review (R1 et R2 seuls), reçu le 10 novembre 2026,
recopié mot pour mot avant tout correctif** (sous-agent ; arbre
`/home/claude/hs-2c3`, branche `pwa-lot-2c3-contacts`, plage
`e319249238df75196c0113b93531af9a17b376fa..98ff0746f19f5a426f6e22d3ac2ae274d28c3f4d`) :

> **Revue n° 3 (dernière) — correctifs R1 et R2**
>
> - Arbre lu : `/home/claude/hs-2c3`, en chemins absolus. J'y suis resté même quand le répertoire de la session est passé à `hs-2c3b`, puis à `hs-spec`.
> - Branche : `pwa-lot-2c3-contacts`.
> - SHA de tête : `98ff0746f19f5a426f6e22d3ac2ae274d28c3f4d`.
> - Plage : `e319249238df75196c0113b93531af9a17b376fa..98ff0746f19f5a426f6e22d3ac2ae274d28c3f4d`.
> - À savoir : `/home/claude/hs-2c3/node_modules` est un lien vers `/home/claude/hotesmart/node_modules`. J'y ai lu postgrest-js par le chemin de l'arbre, comme le brief l'autorise.
> - Tests : `node --test tests/notifications-contacts-ecran.test.js tests/notifications-reprise-listes.test.js` donne **69/69 verts**.
>
> **Verdict : R1 fermé, R2 fermé. Les deux correctifs n'ouvrent aucun constat de sécurité.**
>
> **R1 — le plafond tient-il ? Oui.**
> - **Une réservation par adresse et par jour** : c'est la clé primaire (compte, adresse, jour).
> - **Dix par compte et par jour** : c'est l'unicité (compte, jour, rang) avec un rang de 1 à 10, posée en base. Postgres la fait respecter même sous des clics simultanés.
> - **Tout ou rien** : l'insertion de plusieurs lignes est une seule requête. Un conflit annule tout, et on relit.
> - **Reprises épuisées** : on refuse sans rien écrire.
> - **Jour de Paris** : il est calculé une seule fois, avant la boucle (`contacts.js:347`).
> - **La remise** efface seulement la ligne de la réservation elle-même, et seulement si rien n'est parti (`api/push.js:189-191`). L'envoi traite chaque canal à part : si un canal est parti, la réservation reste.
> - **Retirer puis recréer un contact** ne libère rien : la trace des essais n'est pas liée à la ligne du contact.
> - **Le navigateur ne peut pas écrire** dans la table : la sécurité par ligne (RLS) est activée, sans aucune règle d'accès.
>
> **R2 — une saisie peut-elle encore entrer dans un filtre ? Non.**
> - **`.eq`** (postgrest-js 2.102.1, `dist/index.cjs:1299-1300`) ajoute la valeur au paramètre d'URL, qui l'encode. Mesuré : `,` `(` `)` `"` `&amp;` `=` `#` `+` deviennent tous des `%XX`. Côté serveur, PostgREST lit tout ce qui suit `eq.` comme une seule valeur ; ce point vient de sa grammaire, je n'ai pas pu le mesurer dans l'arbre. Une valeur ne peut donc pas ajouter un second filtre.
> - **`.in`** (`dist/index.cjs:1836-1841`) met entre guillemets une valeur qui contient `,()`, mais n'échappe pas un `"` à l'intérieur. C'était la faille d'origine. Les `.in` qui restent dans le module ne prennent plus de saisie :
>   - lignes 181 et 238 : les biens, contrôlés comme UUID à la ligne 165 (les deux appelants passent par `validerContact`) ;
>   - ligne 421 : des identifiants relus en base.
> - **Les e-mails** n'entrent plus dans aucun filtre : `desinscriptionDe` et `lignesDuLien` trient en JavaScript.
> - **La remise** n'utilise que des valeurs produites par `reserverEssai`, jamais par le client.
> - **`contains('biens', …)`** (ligne 98) : la valeur vient des émetteurs ou de la base, pas d'une saisie.
>
> **Constats (aucun de sécurité)**
>
> 1. **Régression faible, sur la reprise des listes** — `lib/notifications/contacts.js:144`.
>    - Le nouveau contrôle d'e-mail est plus strict que celui qui lit les listes (`lib/notifications/reprise-listes.js:55`, ancienne règle, hors du diff).
>    - Scénario mesuré : une liste qui contient `Jean&lt;jean@exemple.fr&gt;`, `jean@exemple.fr;` ou `jean@exemple.fr,` est lue comme une adresse, prévue comme contact, puis refusée par `validerContact`.
>    - Effet (`scripts/reprendre-listes-alertes.js:225-226`) : la reprise de **tout le compte** s'arrête avec « contact_invalide ». Le message ne dit pas quelle adresse bloque.
>    - Rien n'est perdu : les listes restent en service, et cela se voit dès l'essai à blanc. Avant R2, les deux règles étaient identiques.
>
> 2. **Faible, déjà présent avant ces correctifs** — `lib/notifications/contacts.js:51-57` comparé à `api/sms.js:138`.
>    - Le numéro `611111111` (accepté par la validation) donne la clé `t:+611111111`, mais l'envoi l'adresse à `+33611111111`.
>    - Scénario : deux contacts, `0611111111` et `611111111`, reçoivent chacun un essai le même jour, sur le même téléphone.
>    - Le plafond de dix par compte tient toujours, et le SMS part sur la clé Brevo du compte lui-même.
>
> 3. **Faible, point à mettre dans la remise** — `migrations/2026-11-10-notifications-contacts.sql:115-128`.
>    - Avec `create table if not exists`, une table déjà créée dans la version précédente (sans rang) n'est pas modifiée.
>    - Le code échoue alors en refusant : la lecture de `cle, rang` est en erreur, donc chaque essai rend « lecture_impossible ». Aucun contournement possible.
>    - La KB indique que la table n'est encore appliquée nulle part, et aucun script ne vérifie cette migration. Il faut appliquer la version `98ff074` et vérifier que la contrainte `notifications_contacts_essais_rang` existe en base.
>
> 4. **Très faible, fonctionnel** — `lib/notifications/contacts.js:355-370`.
>    - Les clics simultanés visent tous le plus petit rang libre. Au-delà de 5 clics vraiment simultanés sur des contacts différents, les derniers reçoivent « plafond_essais » alors qu'il reste des rangs.
>    - Le refus est sûr, seul le motif est faux. Le test R1 accepte d'ailleurs ce cas (`ok &gt;= 1`).
>
> Rien de nouveau à proposer pour la mémoire.

**Suite donnée à la troisième review** (aucun constat de sécurité ; R1 et R2
fermés ; pas de quatrième review — décision de Thierry : c'était la dernière) :
- **1** — la reprise NOMME l'adresse de liste que le contact refuse (masquée,
  avec son motif) : à corriger dans la liste avant le `--go`, le compte garde
  ses listes en attendant.
- **2** — déjà corrigé (R3 de la re-review) : `612345678` = `0612345678`.
- **3** — **À LA REMISE ET À L'APPLICATION DE LA MIGRATION** : la table
  `notifications_contacts_essais` doit porter la colonne `rang` et la
  contrainte `notifications_contacts_essais_rang` ; la migration n'est encore
  appliquée nulle part, et `create table if not exists` ne corrigerait pas une
  table créée par une version antérieure. Vérification après application :
  `select conname from pg_constraint where conrelid =
  'public.notifications_contacts_essais'::regclass` doit rendre la clé
  primaire, la contrainte de rang et son contrôle de borne.
- **4** — autant de reprises que de rangs : trente clics simultanés en font
  passer exactement dix, et un test le dit.

### 12.4 Étape 4 — l'ancien chemin des listes est coupé (10 novembre 2026)

Go de Thierry du 10 novembre 2026 à 19 h 35 (`pages/messages.html` et
`pages/onboarding.html` compris). Fichiers : `api/agent-config.js`,
`api/alert-test.js`, `pages/messages.html`, `pages/onboarding.html`,
`shared/i18n/{fr,en,es}.json`, `pages/guide.html`,
`lib/notifications/reprise-listes.js` (`REPRISE_OUVERTE = true`).

**Les règles, et pourquoi :**
1. **Plus rien n'écrit une liste d'alertes.** Une reprise qui met les listes de
   côté pendant qu'un écran les réécrit les ferait renaître au premier
   enregistrement — et le titulaire croirait gérer ses contacts dans Réglages
   alors que l'ancien envoi repartirait en parallèle. **La table ne s'écrit plus
   que par le serveur** : la politique RLS d'écriture est retirée (la lecture
   reste au domaine `reglages`, la RLS reste active), et **la base refuse de
   défaire une reprise** — toute écriture qui GARDE un logement repris (qui
   porte `listes_reprises`) doit garder sa pile, ou l'allonger, et ne lui
   ajouter ni modifier aucune liste
   (`migrations/2026-11-10-agent-alert-config-serveur-seul.sql`, code
   `HS409`, rendu en **409** par l'endpoint). Ce verrou ferme la course
   lecture → coupure → écriture : le blob relu avant la coupure porte encore
   les listes et pas la pile. **Ce qu'il ne couvre pas, et c'est voulu** : le
   retrait d'un logement de la config (les scripts de re-clé le font), donc
   aussi une config remise à `null` ou `{}`, ou un logement retiré puis remis
   — aucun écran ni endpoint ne le fait. Et pour un `--go` lancé AVANT le
   déploiement, il ne protège que les logements déjà repris : sur un logement
   qui n'avait pas de liste à la reprise, l'ancien Messages pourrait en créer
   une, invisible une fois ce code déployé — d'où l'ordre de mise en service
   ci-dessous (déployer, PUIS `--go`). D'où aussi, côté serveur :
   `api/agent-config.js` refuse la cible `alertes` en **410**
   (`alertes_dans_reglages`, rien n'est écrit), et une écriture legacy qui
   APPORTE `intervention`, `info_unknown` ou `listes_reprises` est refusée
   comme `delais` l'était déjà (« réservé à sa cible ») ; la recopie de la
   valeur en base, elle, passe — un vieux client qui renvoie ce qu'il a lu ne
   casse pas.
2. **L'essai des listes est retiré** : `api/alert-test.js` garde sa garde
   (405, 401, droit) puis rend **410** (`essai_dans_reglages`) et renvoie vers
   « Envoyer un essai » des contacts prévenus. La garde passe AVANT le 410 :
   l'endpoint ne dit rien à qui n'a pas de session.
3. **Messages ne montre plus de listes** : le bloc « Alertes » du panneau
   « Réponses de l'IA » devient une phrase et un lien « Qui est prévenu →
   Réglages » (`/settings?onglet=notifications`). Le panneau enregistre
   toujours les délais (avec l'aperçu et la propagation) et les consignes,
   plus rien d'autre ; la garde « modifications non enregistrées » compare les
   délais puis les consignes.
4. **L'onboarding ne préremplit plus de liste** : il pose `mode: 'test'`,
   rien d'autre. Un compte neuf naît sans liste, donc sans rien à reprendre.
5. **L'ouverture de la reprise est LIÉE à la fermeture des rédacteurs** :
   `tests/notifications-reprise-listes.test.js` (« LE TEST QUI COMPTE ») échoue
   si `REPRISE_OUVERTE` est vrai et que Messages, l'onboarding, la liste des
   clés réservées ou le 410 de l'essai laissent encore passer une liste.
   Contre-épreuves : retirer `intervention` des clés réservées rend 2 rouges ;
   remettre une liste dans l'onboarding en rend 1.

**Inventaire (CLAUDE.md, « la forme ne supprime jamais le fond ») :**
- les listes e-mail et SMS par type → **déplacées** : contacts prévenus et
  réglages de la personne (Réglages → Notifications), par la reprise ;
- « Tester » par canal → **déplacé** : « Envoyer un essai » d'un contact ;
- la porte Brevo (indication « clé SMS absente ») → **déplacée** : le bloc des
  contacts dit lui-même si le SMS d'un contact peut partir ;
- le texte d'aide des alertes → **retiré** avec le bloc, remplacé par la
  phrase du lien.

**Ce qui reste, et c'est assumé :**
- `lib/alert-notify.js` (`sendAlertNotifications`) reste en service : il ne lit
  plus rien pour un compte repris (ses listes sont de côté, dans
  `listes_reprises`), et il sert encore les comptes que la reprise a BLOQUÉS
  (adresse refusée, autre compte, bien introuvable) jusqu'à ce que leur cas
  soit réglé. Il disparaîtra avec le dernier compte bloqué.
- **`api/simulate.js` n'envoie plus d'alerte pour un compte repris** : il
  appelle l'ancien expéditeur, qui ne trouve plus de liste. Le simulateur ne
  passe pas par le point d'envoi unique ; à reprendre si Thierry veut que la
  simulation prévienne.
- les clés i18n de l'ancien bloc (`messages.alerts_*` hors `alerts_moved*`)
  ne sont plus lues ; elles partiront avec le ménage des traductions.

**Ordre de mise en service (à la remise ; Q39, décision de Thierry du
10 novembre 2026 : la procédure, pas d'écran de plus) :**
1. appliquer `migrations/2026-11-10-notifications-contacts.sql` et
   `migrations/2026-11-10-agent-alert-config-serveur-seul.sql` (staging, puis
   prod) ; vérifier les contraintes de `notifications_contacts_essais` (§12.3,
   suite donnée à la troisième review, point 3), et pour la seconde : une
   seule politique sur `agent_alert_config` (`agent_alert_config_select`) et
   le déclencheur `agent_alert_config_listes_reprises` (requêtes en tête du
   fichier) ;
2. **AVANT de déployer**, `node scripts/reprendre-listes-alertes.js` **à
   blanc** sur la base visée : lire le plan, les pertes et les comptes
   bloqués, et **régler chaque compte bloqué avec Thierry** (adresse à
   corriger, bien introuvable à confirmer par `--ignorer-bien`, autre compte).
   Un compte bloqué garde ses listes et leur envoi, mais plus aucun écran ne
   les montre une fois ce code déployé : c'est pourquoi on règle AVANT ;
3. déployer, vérifier le SHA complet ;
4. `--go` aussitôt, sur le go de Thierry. Entre le déploiement et le `--go`,
   les listes vivent sans écran ; après, seules celles d'un compte que le
   `--go` bloque encore (un état changé depuis la passe à blanc) — à régler
   avec Thierry dans la foulée, le compte rendu du script les nomme.


**Review de l'étape 4** (sous-agent, arbre `/home/claude/hs-2c3`, branche
`pwa-lot-2c3-contacts`, plage
`a8f2ac7b3b66524623168c46c4edb8a42cbce785..0d762ec8f6b1f4fb55cc5f2b93114726004fa2de`)
— rapport mot pour mot, consigné à réception, avant tout correctif :

> **Arbre lu :** `/home/claude/hs-2c3`, branche `pwa-lot-2c3-contacts`, HEAD `0d762ec8f6b1f4fb55cc5f2b93114726004fa2de`. Plage relue : `a8f2ac7b3b66524623168c46c4edb8a42cbce785..0d762ec8f6b1f4fb55cc5f2b93114726004fa2de`. Je n'ai rien modifié dans l'arbre. Les essais de mutation ont été faits dans une copie à part (`git archive` vers `/tmp`), supprimée ensuite.
>
> **Ce que j'ai mesuré**
> - Suite complète sur l'arbre réel : 7577 tests, 7577 verts, 0 rouge. `scripts/i18n-check.js` passe (925 clés dans les trois langues).
> - Les deux contre-épreuves du KB sont vraies. Retirer `intervention` des clés réservées donne 2 rouges. Remettre une liste dans l'onboarding en donne 1.
> - Retirer le 410 de la cible `alertes` donne 1 rouge. Même sans ce 410, rien n'est écrit : la requête tombe sur un 400.
> - Remettre l'ancienne garde (`[data-alerte]`) sur « non enregistré » donne 1 rouge (« une consigne non enregistree ne disparait pas en silence »).
>
> **Réponses directes**
> - **`api/alert-test.js`** : la garde passe avant le 410. L'ordre est 405, puis 401, puis `requirePermission`, puis 410.
> - **`api/agent-config.js`** : je n'ai trouvé aucun chemin par l'API pour écrire une liste.
>   - Une liste glissée ailleurs ne sert à rien : clé imbriquée, casse différente ou `__proto__`, l'émetteur ne la lit pas. Il ne lit que `config[ref][type]`, et le type ne peut être que `intervention` ou `info_unknown` (contrôle en `lib/cron-classify.js:1020`).
>   - Aucune écriture par l'API n'efface `listes_reprises`, sauf dans la course du constat 3.
>   - Aucune fuite entre comptes.
> - **Autres rédacteurs** : aucun dans `pages/`, `apps/`, `api/` ou `lib/`. Dans `scripts/`, trois scripts réécrivent la config (rekeyer, transfert, migration des modes), mais ils déplacent des entrées sans jamais créer de liste.
> - **Panneau de Messages** : les consignes s'enregistrent bien, et la garde « non enregistré » est juste.
> - **Ancien client** : les pages se chargent par le réseau d'abord, donc seul un onglet resté ouvert peut renvoyer l'ancien corps.
>   - Ancien Messages : les alertes reçoivent un 410, l'écran affiche « partie alertes non enregistrée », les délais et les consignes passent. Aucune perte.
>   - Ancien onboarding : sa requête est refusée en 400, donc le mode n'est pas posé. Le mode retombe alors sur `test` par défaut. Aucune perte.
>
> **Sécurité : le diff n'introduit aucun constat de sécurité.** Le constat 1 est un chemin plus ancien que ce lot, signalé à la frontière.
>
> ---
>
> 1. **Fonctionnel (préexistant, avec un volet sécurité faible).** Un rédacteur de listes subsiste, et le test de liaison ne peut pas le voir. Lignes en cause : `api/agent-config.js:117`, `docs/kb/pwa.md:1945`, `tests/notifications-reprise-listes.test.js:531`.
>    - La politique RLS `agent_alert_config_write FOR ALL TO authenticated USING can_write(user_id,'reglages')` (`migrations/2026-09-02-droits-lot6.sql:111`) est toujours en place.
>    - Scénario : un titulaire, ou un membre qui a `reglages:write`, envoie un `PATCH /rest/v1/agent_alert_config` avec la clé publique et son propre jeton. Il peut recréer `intervention.email_lines` après la coupure, ce qui fait envoyer en double à côté des contacts. Il peut aussi écraser `listes_reprises` ou supprimer la ligne. Les clés réservées et le 410 sont contournés.
>    - La règle 1 du §12.4 (« Plus rien n'écrit une liste ») est donc fausse.
>    - Ce n'est pas une fuite entre comptes : la personne a déjà le droit d'écriture sur ce compte. Mais le relais d'e-mails par la clé plateforme, qu'alert-test fermait, reste atteignable par ce chemin.
>    - Piste : ne laisser que la lecture en RLS (le serveur devient le seul rédacteur), ou ajouter un trigger qui refuse les clés réservées.
>
> 2. **Fonctionnel.** Les listes encore en service sont désormais invisibles et impossibles à modifier. Lignes en cause : `pages/messages.html:2115-2118`, `pages/guide.html:486`, `shared/i18n/fr.json:606`, `docs/kb/pwa.md:1985`.
>    - Comptes touchés : tous les comptes entre le déploiement et le `--go`, puis indéfiniment ceux que la reprise bloque.
>    - Scénario : l'ancienne prestataire est toujours dans `intervention.sms_lines`, et le compte est bloqué pour `bien_introuvable`.
>      - Messages dit « se règle maintenant dans Réglages », mais Réglages ne montre pas ce numéro.
>      - La cible `alertes` répond 410, et le POST legacy refuse la modification (clé réservée).
>      - Ce numéro continue donc de recevoir le téléphone des voyageurs et leurs dates de séjour, et l'hôte n'a aucun moyen de l'arrêter.
>    - Le guide affirme « ont été reprises ici », ce qui est faux pour ces comptes.
>    - Pistes :
>      - lancer la passe à blanc AVANT le déploiement et régler les comptes bloqués, puis enchaîner déploiement et `--go` ;
>      - ou afficher en lecture seule les listes non reprises, avec une action pour les couper.
>
> 3. **Mineur.** Une course entre un enregistrement et la coupure peut faire renaître les listes. Lignes en cause : `api/agent-config.js:301→422` et `512→520`.
>    - Les écritures `mode`, `delais` et legacy lisent la config puis la réécrivent sans vérifier qu'elle n'a pas changé (pas de comparaison sur `updated_at`). Le script, lui, vérifie avant de couper.
>    - Scénario : agent-config lit la config, le script coupe, puis agent-config enregistre ce qu'il avait lu. Les listes reviennent, `listes_reprises` disparaît, et les contacts existent déjà : envoi en double jusqu'à une relance.
>    - Le script ne relit pas la config après sa coupure. La fenêtre ne dure qu'un aller-retour avec la base, mais elle est réelle maintenant que `REPRISE_OUVERTE` vaut `true`.
>    - Piste : faire échouer l'écriture si `updated_at` a changé depuis la lecture, et rendre 409.
>
> 4. **Tests.** Aucun test ne vérifie que les écritures conservent `listes_reprises`. Ligne en cause : `tests/delai-reponse-ia-lot1.test.js:321`.
>    - Mutation mesurée : faire effacer `listes_reprises` par les cibles `mode` et `delais` et par la fusion legacy (`listes_reprises: undefined` sur les cibles, `delete` dans la fusion) ne fait rougir aucun test.
>    - Résultat dans la copie : 3 rouges, les mêmes que sur la copie non modifiée (ils viennent de l'absence de dépôt git, pas de la mutation).
>    - La copie de retour arrière peut donc être détruite par l'API sans qu'aucun test ne le signale.
>
> 5. **Tests mineurs** : plusieurs noms promettent plus que le test ne vérifie.
>    - `tests/endpoints-reglages-2.test.js:112`, « la garde reste devant » : le test envoie une requête sans en-tête, donc c'est le refus du jeton absent (`api/alert-test.js:24`) qui répond, pas `requirePermission` (l.25). Supprimer `requirePermission` laisse le test vert. Il faudrait un jeton présent mais refusé par la garde.
>    - `tests/endpoints-reglages-2.test.js:102`, « aucun envoi » : aucune assertion sur les envois.
>    - `tests/messages-pause-levee-dom.test.js:618`, « un delai tape reste vu » : ce point n'est pas exercé dans ce test (il l'est à la l.216).
>    - Test de liaison : `/status\(410\)/` passerait même si un envoi était réintroduit avant le `return`.
>
> 6. **Mineur (KB, guide, commentaire).**
>    - `docs/kb/pwa.md:1961` dit « Le panneau n'enregistre plus que les consignes ; la garde … ne compare plus qu'elles ». C'est faux : le panneau enregistre toujours les délais (avec l'aperçu et la propagation), et la garde compare d'abord les délais.
>    - `pages/guide.html:486` dit « les autres sont devenues des contacts prévenus ». Or l'adresse d'un membre de l'équipe passe dans SES réglages, et une adresse désinscrite ne devient rien.
>    - `api/agent-config.js:255` : le commentaire « Les alertes du bien : les DEUX types… » est resté au-dessus de la validation des délais.
>
> 7. **Mineur (observation).** `REPRISE_OUVERTE` est une constante du code du script. Elle ne dit rien de ce qui tourne sur la base visée (`lib/notifications/reprise-listes.js:40`).
>    - Scénario : un `--go` lancé avec l'environnement de production avant le déploiement de ce code couperait les listes pendant que l'ancien Messages accepte encore `alertes_ref`. Les listes seraient réécrites, d'où des doubles envois.
>    - Seule la procédure du KB l'empêche. Le script pourrait le vérifier lui-même, par exemple en refusant le `--go` tant que le déploiement visé ne répond pas 410 sur `alertes_ref`.
>
> Rien de nouveau à proposer pour la mémoire.

**Suite donnée à la review de l'étape 4** (Q39 tranchée par Thierry : la
procédure ; go des correctifs le 10 novembre 2026) :
- **1** — corrigé : `migrations/2026-11-10-agent-alert-config-serveur-seul.sql`
  retire la politique d'écriture ; la RLS reste active et la lecture
  inchangée. Aucune page n'écrivait la table en direct (mesuré : tout passe
  par `/api/agent-config`), et `scripts/test-droits.js` attend déjà un refus
  d'écriture sur le compte cible. Le test de liaison exige que la DERNIÈRE
  migration qui nomme la politique la retire.
- **2** — Q39 : **la procédure** (ordre de mise en service ci-dessus) — passe à
  blanc avant le déploiement, comptes bloqués réglés avec Thierry, puis
  déploiement et `--go` enchaînés. Pas d'écran de plus.
- **3 et 7** — corrigés en base, pour toute écriture qui garde le logement
  (limites : règle 1 ci-dessus) : le déclencheur
  `agent_alert_config_listes_reprises` refuse toute écriture qui ferait
  perdre la pile d'un logement repris ou lui ajouterait ou modifierait une
  liste (code `HS409`), et l'endpoint le rend en 409 « rechargez et
  recommencez ».
  Éprouvé sur le banc Postgres 16 local, migration appliquée deux fois : un
  changement de mode qui garde la pile passe ; réécrire le logement sans pile,
  y remettre une liste, raccourcir la pile ou la remplacer par une chaîne
  sont refusés en `HS409` ; un upsert `on conflict` qui ressuscite les listes
  aussi ; une seconde reprise (pile allongée), un logement non repris, le
  retrait d'un logement (re-clé), `updated_at` seul et la suppression de la
  ligne passent.
- **4** — corrigé : un test exige que les trois chemins d'écriture gardent la
  pile telle quelle et ne rendent aucune liste ; un autre, que le code `HS409`
  devienne 409 et qu'une autre panne reste un 500. Contre-épreuves : effacer
  la pile dans la cible `mode`, la cible `delais` ou la fusion legacy, ou
  retirer l'une ou l'autre traduction du 409, rend un rouge chacune.
- **5** — corrigé : « sans session » ne prétend plus garder `requirePermission`,
  et un test neuf envoie un jeton PRÉSENT que la garde refuse (401) — sans
  compte désigné, la garde d'alert-test se ramène à une session valide, donc
  pas de 403 possible ; retirer `requirePermission` le rougit. « Aucun envoi »
  vérifie maintenant zéro appel réseau et zéro écriture. Le test des
  consignes illisibles ne promet plus le délai tapé (gardé par « et il le DIT
  quand une saisie non enregistree est abandonnee »). Le test de liaison
  refuse un module d'envoi ou un `fetch` dans alert-test.
- **6** — corrigé : règle 3 du §12.4 (le panneau enregistre aussi les
  délais), phrase du guide (l'adresse d'un membre passe dans SES réglages ;
  une adresse désinscrite ne devient rien), commentaire d'agent-config.


**Re-review des correctifs de l'étape 4 — la seule** (sous-agent, arbre
`/home/claude/hs-2c3`, branche `pwa-lot-2c3-contacts`, plage
`0d762ec8f6b1f4fb55cc5f2b93114726004fa2de..33a01643e66a721765b6598a5e6b5cc23dc2612f`)
— rapport mot pour mot, consigné à réception, avant tout correctif :

> Je n'ai trouvé **aucun problème de sécurité** dans les correctifs. Il reste un défaut fonctionnel peu probable dans la migration, deux tests qui ne rougissent pas contre le défaut qu'ils nomment, et des phrases de la KB à préciser.
>
> **Arbre lu :** `/home/claude/hs-2c3`, branche `pwa-lot-2c3-contacts`, HEAD `33a01643e66a721765b6598a5e6b5cc23dc2612f`, plage `0d762ec8f6b1f4fb55cc5f2b93114726004fa2de..33a01643e66a721765b6598a5e6b5cc23dc2612f`. Je n'ai rien modifié dans l'arbre (`git status` : seul `node_modules`, non suivi, déjà présent). Les essais de mutation ont tourné dans une copie `git archive` sous `/tmp`, et la migration sur une base Postgres 16 jetable. Les deux sont supprimées.
>
> **Ce que j'ai mesuré et qui tient**
> - **Les quatre fichiers de tests touchés :** 166 tests, 166 verts.
> - **La migration est rejouable :** appliquée deux fois sans erreur. Il reste ensuite une seule politique, `agent_alert_config_select`, plus le déclencheur.
> - **Le déclencheur refuse en `HS409` :**
>   - retirer la pile ;
>   - remettre une liste dans un logement repris ;
>   - amputer un élément de la pile ;
>   - remplacer le logement par une chaîne ;
>   - un upsert `on conflict` qui ressuscite les listes.
> - **Il laisse passer :**
>   - un changement de mode qui garde la pile ;
>   - la reprise, et une seconde reprise ;
>   - un logement non repris ;
>   - le retrait d'un logement (re-clé) ;
>   - un changement de `user_id` ;
>   - un `delete`.
> - **Casse et doublons sans danger :** une clé `Intervention` ou une clé de bien en double sont sans effet, car l'émetteur lit `config[ref][type]` à la clé exacte (`lib/alert-notify.js:41`).
> - **Aucun écrivain réel n'est cassé par le retrait de la politique.** Aucune écriture directe dans `pages/`, `apps/`, `shared/`, `api/`, `lib/` ni `supabase/functions/`, ni ici ni sur `origin/main`. La suppression de compte passe par la cascade (un DELETE, que le déclencheur ne vise pas). La re-clé, le transfert et `migrer-modes-vers-delais` gardent la pile ou retirent la clé, donc ils passent.
> - **`api/agent-config.js` :** le 409 sort avant la propagation aux brouillons et avant le 200 du chemin legacy. L'aperçu n'écrit rien, donc il ne peut pas tomber sur `HS409`. Le message est juste dans le cas de la course.
>
> **Sécurité : aucun constat.**
>
> ---
>
> 1. **Fonctionnel, peu probable : un logement qui a à la fois sa pile et une liste bloque toutes les écritures du compte, avec un 409 sans issue.** `migrations/2026-11-10-agent-alert-config-serveur-seul.sql:63`
>    - La condition `apres ?| array['intervention','info_unknown']` refuse une liste même si elle était déjà là et n'a pas bougé. Or agent-config réécrit toujours le blob entier.
>    - **Mesuré au banc :** dans cet état, changer le mode du logement B seul est refusé en `HS409`, et `updated_at` seul aussi.
>    - **Conséquence :** le mode et les délais de tous les logements du compte sont refusés en 409 « rechargez la page et recommencez », et recharger ne règle rien.
>    - **Comment on arrive dans cet état :** un `--go` lancé sur une base avant cette migration (staging ?), ou un retrait puis ré-ajout du logement, ou un DELETE puis INSERT.
>    - **La KB est fausse dans ce cas :** `docs/kb/pwa.md:2120` dit « `updated_at` seul … passe ».
>    - **Correctif éprouvé au banc :** ne refuser qu'une liste ajoutée ou modifiée, `exists (select 1 from unnest(array['intervention','info_unknown']) k where apres ? k and (apres -&gt; k) is distinct from (avant -&gt; k))`.
>      - Il refuse toujours : le blob périmé, une liste remise sur un logement repris, une liste modifiée.
>      - Il laisse passer : le mode de B dans l'état mixte, une seconde reprise.
>    - **À ajouter à la vérification d'application :** une requête comptant les logements qui portent à la fois `listes_reprises` et une liste. Le résultat attendu est 0.
>    - **Détail :** `mettreDeCote` accepte une pile sous forme d'objet (`[avant]`), mais le déclencheur refuse cette transformation (mesuré). Ce cas n'arrive pas aujourd'hui, car aucun écrivain ne produit une telle pile.
>
> 2. **Tests, mineur : « -&gt; 409, rien de plus » ne vérifie pas le « rien de plus ».** `tests/delai-reponse-ia-lot1.test.js:360`
>    - **Mutation :** renvoyer le 409 seulement après la propagation aux brouillons. Résultat : 123 tests, 123 verts (ce fichier et `guestflow-appliquer-delai`).
>    - C'est pourtant l'ordre qui compte : il évite de réarmer, vers le voyageur, des brouillons selon un réglage refusé.
>    - **Correctif :** donner au test un brouillon en attente (`taches`) et exiger `majTaches` et `lecturesTaches` vides.
>
> 3. **Tests, mineur : le correctif du constat 5 ne rougit pas contre le relais d'e-mail qu'il vise.** `tests/endpoints-reglages-2.test.js:114`, `tests/notifications-reprise-listes.test.js:545`
>    - **Mutation :** remettre `sendPlatformEmail` (de `../lib/platform-notify`) dans alert-test avant le 410. Résultat : 51 tests, 51 verts.
>    - **Cause 1 :** `ALERT_BREVO_API_KEY` n'existe pas dans les tests, donc l'envoi s'arrête avant tout `fetch`.
>    - **Cause 2 :** l'expression du test de liaison ignore `platform-notify`, qui est le module qu'utilisait l'ancien endpoint.
>    - Avec `ALERT_BREVO_API_KEY=x`, la même mutation donne 2 rouges.
>    - **La KB est fausse :** `docs/kb/pwa.md:2134` dit « refuse un module d'envoi ».
>    - **Correctif :** poser la clé dans le test (et vider `../lib/platform-notify` du cache), puis ajouter `platform-notify|sendPlatformEmail|sendSms` à l'expression.
>
> 4. **Tests, mineur : le test de liaison ne lit que du texte.** `tests/notifications-reprise-listes.test.js:549-557`
>    - Neutraliser le corps du déclencheur (un `return new;` en tête) laisse 37 tests sur 37 verts. Le seul verrou des constats 3 et 7 n'a donc aucune garde automatique (la KB le dit honnêtement : banc manuel).
>    - Le test passe aussi à tort si une écriture est rouverte par une politique d'un autre nom.
>    - Même chose pour une migration du même jour dont le nom se trie avant `agent-alert-…`.
>    - **Correctif :** au minimum, exiger dans le corps de la fonction les trois conditions (`? 'listes_reprises'`, `@&gt;`, la garde des listes). Et refuser toute politique `for all|insert|update|delete` sur cette table dans les migrations postérieures.
>
> 5. **Mineur, KB et guide : des phrases promettent plus que le code.**
>    - **« quel que soit l'écrivain »** (`docs/kb/pwa.md:1952`, `:2111`) : le verrou ne vaut que pour une écriture qui garde le logement sous forme d'objet.
>      - Mettre `config` à `null`, `[]` ou `{}` passe et efface toutes les piles du compte d'un coup (mesuré).
>      - Retirer le logement puis le remettre avec une liste passe aussi, de même qu'un DELETE puis INSERT.
>      - Ce n'est pas atteignable par un utilisateur aujourd'hui, mais la phrase est fausse.
>    - **« l'ancien Messages se ferait refuser »** (`:1956`) : c'est vrai seulement pour un logement déjà repris. Sur un logement du même compte qui n'avait pas de liste au moment de la reprise, l'ancien Messages peut en créer une (mesuré : passe). Après le déploiement, cette liste devient invisible (le scénario du constat 2).
>    - **« la seule fenêtre où une liste vit sans écran »** (`:2022`) : c'est faux dès qu'un compte reste bloqué, ou se bloque au `--go` parce que son état a changé depuis la passe à blanc. Ses listes vivent alors sans écran jusqu'à ce qu'on règle son cas.
>    - **Guide** (`pages/guide.html:486`) : pour les événements que ses droits ne couvrent pas, l'adresse d'un membre devient un contact (Q29), pas seulement « ses propres réglages ».
>
> Rien de nouveau à proposer pour la mémoire.

**Suite donnée à la re-review** (aucun constat de sécurité : corrigé sans
nouvelle review, comme la règle le veut) :
- **1** — corrigé : le verrou ne refuse plus qu'une liste AJOUTÉE ou MODIFIÉE ;
  une liste déjà là à côté de la pile, laissée telle quelle, passe — un
  logement dans cet état mixte ne bloque plus le compte. Une pile ancienne en
  objet seul se compare comme une pile d'un élément, et peut rester telle
  quelle ou passer en tableau. La vérification d'application compte les
  logements à la fois repris et porteurs d'une liste (attendu : 0). Rejoué au
  banc Postgres 16, migration appliquée deux fois : passent le mode d'un
  logement repris, une seconde reprise, le mode d'un autre logement et
  `updated_at` seul en état mixte, la reprise de la liste mixte, une pile
  objet inchangée ou passée en tableau, un logement non repris, le retrait
  d'un logement, la suppression de la ligne ; sont refusés en `HS409` le blob
  périmé, une liste remise, une liste mixte modifiée, une pile amputée, vidée
  de sa liste, en chaîne, une pile objet perdue, et l'upsert qui ressuscite.
- **2** — corrigé : le test du 409 porte un brouillon en attente et exige
  qu'il ne soit ni relu ni réarmé. Contre-épreuve : rendre le 409 APRÈS la
  propagation rend un rouge.
- **3** — corrigé : le test de l'essai retiré pose `ALERT_BREVO_API_KEY` et
  recharge `lib/platform-notify` ; le test de liaison refuse aussi
  `platform-notify`, `sendPlatformEmail`, `sendPlatformSms` et `sendSms`.
  Contre-épreuve : remettre `sendPlatformEmail` avant le 410 rend 4 rouges
  dans l'un, 1 dans l'autre.
- **4** — corrigé : le test de liaison exige les trois conditions dans le
  corps de la fonction et exactement deux `return new;` ; et il refuse, dans
  toute migration autre que les deux d'origine, une politique sur
  `agent_alert_config` qui ne soit pas `for select`. Contre-épreuves : un
  `return new;` en tête, la garde des listes neutralisée, ou une migration
  `2026-11-10-aaa-…` qui rouvre l'écriture rendent un rouge chacun. Le
  comportement du déclencheur, lui, reste éprouvé au banc (pas de base dans
  la suite).
- **5** — corrigé : règle 1 du §12.4 (ce que le verrou couvre et ne couvre
  pas, et pourquoi déployer AVANT le `--go`), point 4 de l'ordre de mise en
  service, phrase du guide (Q29 : l'adresse d'un membre devient un contact
  pour ce que ses droits ne couvrent pas).


### 12.5 Recette sur staging (11 novembre 2026)

Staging à `4325b99187588b05a2128072669eeb8d2b82bf2f` (le lot 2 complet,
`afa97018` fusionné par le chef de file), déploiement vérifié. Avec Thierry.

**Les migrations**, collées dans l'éditeur SQL de staging
(`ortyofzzdsthlhqmzsnq`) dans une version SANS commentaires et en lignes
courtes (règle du collage manuel, CLAUDE.md) — même SQL que les fichiers :
- `2026-11-10-notifications-contacts` : succès ; les contraintes attendues
  sont là, dont `notifications_contacts_essais_rang`,
  `notifications_contacts_coord` et `notifications_file_un_destinataire` ;
- `2026-11-10-agent-alert-config-serveur-seul` : la version courte a d'abord
  été rejouée au banc Postgres contre le fichier, sur les 18 cas du §12.4 :
  résultats identiques. Puis succès ; une seule politique
  (`agent_alert_config_select SELECT`), le déclencheur, et **0** logement mixte.
  ⚠ La requête « logements mixtes » de l'en-tête du fichier appelle
  `jsonb_each(c.config)` sans garde : une config qui ne serait pas un objet la
  ferait échouer. Celle de la recette (et de la prod) passe par
  `jsonb_each(case when jsonb_typeof(c.config) = 'object' then c.config else '{}'::jsonb end)`.

**La reprise** (`scripts/reprendre-listes-alertes.js`, lancé par Thierry dans
une copie de travail détachée sur `origin/staging`, `~/hotesmart-recette-pwa`,
avec `--env-file` vers `.env.staging`) :
- à blanc : 1 compte avec des listes (`6c413095…`) — 4 lignes de liste, une
  seule adresse, donc 1 contact à créer (`r***@hotesmart.test`, info manquante
  + urgences, 2 logements), 0 perte, 0 compte bloqué ;
- `--go` : le contact est créé, les listes coupées et gardées dans
  `listes_reprises` ;
- à blanc de nouveau : **0 compte** avec des listes actives — rejouable.

**À l'écran et au serveur** (Chrome de Thierry, compte de recette) :
- Réglages → Contacts prévenus montre le contact repris, ses deux alertes et
  ses deux logements ;
- Messages → Réponses de l'IA : aucun champ de liste (`[data-alerte]`,
  `[data-tester]` : 0), le lien « Qui est prévenu → Réglages » ;
- `POST /api/agent-config` cible alertes → **410** `alertes_dans_reglages` ;
  liste apportée en legacy → **400** « réservé à sa cible » ;
  `POST /api/alert-test` → **410** `essai_dans_reglages` ;
- écriture directe par PostgREST avec la session de l'hôte (`PATCH` de la
  config entière) → **0 ligne**, la config relue intacte (3 logements, 3 piles,
  `updated_at` de la reprise) ;
- un contact ajouté (l'adresse de Thierry), puis « Envoyer un essai » :
  « L'essai n'est pas parti » — **attendu** : staging n'a pas
  `ALERT_BREVO_API_KEY` (docs/STAGING.md, la protection), et l'essai non parti
  est rendu au quota du jour ;
- la page publique, par le lien du contact : adresse masquée, logements,
  « Ne plus recevoir ces alertes » → « C'est fait » ; rouverte, elle le dit et
  propose « Recevoir à nouveau » ; un `fetch` depuis la page est bloqué
  (CSP `default-src 'none'`) ; côté hôte, « S'est désinscrit le 11/11/2026 :
  ne reçoit plus rien » et « Réinscrire » → « Contact réinscrit » ; « Retirer »
  → « Contact retiré », et le lien répond « Ce lien n'est plus valable ».
  (Le lien était passé par la conversation : le contact de test est retiré,
  son jeton est mort.)

**Mesure (case 8)** : le GET de l'onglet Notifications (`/api/push`), compte
de recette avec un contact : **1 761 octets transférés** (4 130 décodés),
216 ms. Appels du navigateur : 1.

**Reste à voir en production** : l'arrivée réelle de l'e-mail d'un contact et
son lien — au premier essai, avec Thierry.

## 13. Lot 3 — les notifications de la prestataire de ménage (17 novembre 2026)

Spec : `docs/specs/spec-pwa-lot3-prestataires.md` (décisions Q40 à Q45 de
Thierry). Le lot 2 notifie les personnes qui ont un **compte** ; une
prestataire n'en a pas — son lien est sa seule identité. Le lot 3 lui donne
ses propres appareils abonnés, sur le **profil**.

### 13.1 Étape 1 — côté serveur : la table, le module, les deux gestes, l'état

**La table** `push_abonnements_prestataires`
(`migrations/2026-11-17-push-abonnements-prestataires.sql`) : une ligne = un
appareil, pour un profil (`profil_id → profiles(id)`, cascade) et son compte
(`compte_id`). RLS active, **aucune politique** : le serveur seul lit et
écrit.

- ⚠ **L'unicité porte sur (profil, adresse), pas sur l'adresse seule.** Sur
  Android, les applis installées d'une même prestataire chez deux hôtes
  partagent la portée `/apps/menages/`, donc le même abonnement : il sert aux
  deux profils. Se désabonner chez l'un ne touche pas l'autre.

**La purge est EN BASE, pas dans les chemins d'écriture.** Un déclencheur
`security definer` sur `profiles` supprime les appareils de la personne quand
son **jeton change** (nouveau lien), quand elle est **désactivée**, ou quand
son **mode d'accès change**. L'ancien téléphone — peut-être perdu — ne reçoit
plus rien. C'est la donnée qui porte la règle (même leçon que
`menages.vu_par`) : deux écrivains de ces colonnes existent dans
`api/membres.js` (régénérer le lien, activer/désactiver) ; le mode d'accès ne
se change pas aujourd'hui (refusé en 400), et sa condition est une défense pour
le jour où il se changera. Aucun test n'attrape l'écrivain qui n'existe pas
encore. `security definer`, parce qu'un `delete` sans politique, exécuté par
un rôle soumis à la RLS, ne supprimerait rien — en silence.

Éprouvé sur un Postgres 16 local, migration appliquée deux fois (idempotente) :
prénom changé → 2 appareils gardés ; même jeton réécrit → 2 gardés ; nouveau
lien → 0 ; désactivée → 0 ; réactivée → rien de rendu ; mode « compte » → 0 ;
nouveau lien écrit par un rôle **sous RLS** → 0 ; doublon (profil, adresse) →
refusé ; profil supprimé → 0.

⚠ **Un cas limite, assumé, sur DEUX chemins.** « Régénérer le lien » écrit
`profiles.pwa_token` **avant** `public_tokens.token`, et revient en arrière si
la seconde écriture échoue ; « Désactiver » écrit `active = false` **avant** de
supprimer la ligne `public_tokens`, et remet `active = true` si la suppression
échoue. Dans les deux cas la purge a déjà eu lieu : le lien d'avant fonctionne
toujours, mais ses appareils sont désabonnés. Sa page le verra (son appareil
n'est plus dans la liste) et elle pourra se réabonner. Rendre la purge
différée pour ces seuls chemins d'échec coûterait plus que le geste qu'ils
demandent.

**Le module** `lib/push/abonnements-prestataires.js` — le seul qui écrit dans
la table : `enregistrer`, `retirer`, `lister`, `pourEnvoi`, `apresEnvoi`. La
validation de l'abonnement est **celle du lot 2, importée** (`validerAbonnement`,
liste des services d'envoi, anti-SSRF) ; le libellé de l'appareil et
l'empreinte aussi. Plafond de 10 appareils **par profil**, compté hors de
l'appareil qu'on réabonne. `lister` ne rend ni adresse ni clé : l'empreinte
(16 hexa) et le libellé.

**Les deux gestes**, dans `api/menages-public.js` (l'API de sa page) :
`POST action=push_abonner` (`abonnement`, `appareil`) et
`POST action=push_retirer` (`endpoint`). Derrière la garde existante :
`public_tokens` (le compte) puis `profilActifDuJeton` (la personne). Le profil
et le compte viennent **du lien**, jamais du corps. Refus :

| cas | statut | motif |
|---|---|---|
| aperçu de l'hôte (`apercu=1`, en requête ou en corps) | 403 | `apercu` — rien n'est lu |
| clés de notification absentes (s'abonner seulement) | 503 | `non_configure` |
| lien inconnu, profil désactivé, pas un accès par lien | 401 | (garde) |
| adresse hors des services d'envoi, clés invalides | 400 | motif du module |
| plafond atteint | 409 | `plafond_atteint` |
| base en panne | 503 | `lecture_impossible` / `ecriture_impossible` |

Se désabonner marche **même sans clés** : on doit toujours pouvoir se retirer.

**L'état dans la réponse de sa page** : le GET du planning porte
`push: { pret, cle_publique, appareils: [empreintes] }`. La page se reconnaît
en comparant l'empreinte de son propre abonnement. Lecture en panne →
`appareils: null` et `erreur: 'lecture_impossible'` : la page dira « on ne sait
pas », pas « pas abonnée », et le planning se sert quand même.

**L'en-tête `Cache-Control: private, no-store`** est posé **en tête** du
handler, avant le premier refus (le 401 du jeton manquant, l'OPTIONS). Il
manquait à cet endpoint avant le lot — Vercel posait son défaut
`public, max-age=0, must-revalidate`.

**Mesure (case 8, requêtes Supabase du planning)** — banc à requêtes comptées,
un bien, un séjour, un ménage, contre `main` `082d376e` puis contre la
branche :

| | requêtes | dont écritures | appels du navigateur |
|---|---|---|---|
| avant | 12 | 1 (horodatage de sa visite) | 1 |
| après | 13 | 1 | 1 |

La lecture des abonnements part juste après la garde du profil, **avant** la
lecture des biens, et n'est attendue qu'au moment de répondre : elle ne
rallonge pas le chemin. `tests/menages-public-push.test.js` tient le compte,
l'ordre de départ, et le parallélisme (la lecture des abonnements laissée
pendante, le planning doit lire la suite sans l'attendre) — ce dernier depuis
la review (§13.2, constat 2) : l'ordre des appels seul ne distinguait pas
« en parallèle » de « en série ».

**Tests** : `tests/menages-public-push.test.js` (30 au commit relu, 39 après
les suites de la review, §13.3). Contre-épreuve contre l'API d'avant (module
et migration recopiés, seule l'API diffère) : les 17 tests de l'API et de la
page rougissent ; deux d'entre eux passaient d'abord pour une mauvaise raison
(un `>= 400` que l'action inconnue d'avant satisfaisait déjà) et exigent
désormais le **401 de la garde**. Quatorze mutations des gardes (aperçu,
en-tête, lecture déplacée en fin de chemin, profil pris du corps, garde
retirée, clés, `appareils: null`, filtre par profil au retrait, clé d'unicité,
plafond, lecture non filtrée, empreinte qui laisserait sortir l'adresse,
personne absente) : toutes attrapées.

### 13.2 Trace de la review de l'étape 1 (17 novembre 2026)

Sous-agent, arbre `/home/claude/hs-l3`, branche `pwa-lot-3-prestataires`, plage
`082d376e85c644687efb57d13101a13e311ebb67..afecf67136dd6a244699f712608a78dc9a2a2776`.
Chaque fichier cité est dans le diff de l'étape. Rapport consigné tel quel à
réception, avant correction :

> **Aucun constat de sécurité sérieux.**
> - **Profil et compte :** ils viennent du lien (`public_tokens` puis `profilActifDuJeton`, qui exige `access_mode='lien'`), jamais du corps de la requête.
> - **Retrait :** `retirer` ne touche que les lignes du profil.
> - **Réponses :** elles ne rendent que des empreintes, la clé publique VAPID et le libellé. Aucune adresse d'envoi, aucune clé.
> - **SSRF :** la validation anti-SSRF est importée du lot 2, pas recopiée.
> - **Déclencheur SQL :** `security definer`, `search_path` fixé, noms qualifiés. Une fonction de déclencheur ne peut pas être appelée directement.
> - **Tests :** le fichier neuf passe à 30/30, et les fichiers liés (`menages-public*`, `push*`, `pwa*`) à 330/330.
>
> 1. **test** — `tests/menages-public-push.test.js:69`. Le double de Supabase est trop complaisant sur `profiles` : il ignore les filtres `pwa_token` et `account_user_id`, et rend le profil quel que soit le jeton. Mesuré : j'ai remplacé dans `porteurDuJeton` l'appel par `profilActifDuJeton(pt.user_id, 'n-importe-quel-jeton')`, et les 30 tests restent verts. Conséquence : ce fichier ne peut pas détecter que la nouvelle garde trouve le **mauvais** profil du compte. Le test « le profil vient du LIEN » prouve seulement qu'il ne vient pas du corps.
> 2. **test** — `tests/menages-public-push.test.js:446` et `:400`. Le test « en parallèle, pas à la fin » ne compare que l'ordre des appels `from()`. Mesuré : avec `const pushLu = await abosPresta.lister(...)`, donc une lecture en série avant les biens, les 30 tests passent. Mesuré aussi : en retirant le `.catch(...)` de `api/menages-public.js:659`, les 30 tests passent. Aucun test ne fait **rejeter** `lister`, le double ne rend que `{ error }`. Ce `.catch` compte pourtant : sans lui, un rejet ferait tomber le GET en 500. Et si le rejet arrive après un des `return 503` du chemin, il devient un rejet non traité, qui peut arrêter le processus. La KB (`docs/kb/pwa.md:2414` et `:2421`) affirme que « le compte et l'ordre » sont tenus et que la mutation « parallélisme » est attrapée : c'est vrai pour « à la fin », faux pour « en série ».
> 3. **test** — `tests/menages-public-push.test.js:490`. La logique du déclencheur n'est vérifiée que par des regex, fragment par fragment. Exemple : un `or` changé en `and` dans la condition de purge, ou une condition déplacée, garderait ce test vert. La seule épreuve réelle est la passe manuelle sur Postgres 16 décrite dans la KB. À savoir, sans forcément corriger dans cette étape.
> 4. **mineur (garde déclarative)** — `api/menages-public.js:280`. Le refus en aperçu ne vaut que pour une requête qui se **déclare** `apercu=1`. Dans `public.html`, l'enveloppe de `fetch` en aperçu rejette tout POST *avant* d'ajouter `apercu=1`. Aucun chemin réel n'atteint donc ce refus. Si l'enveloppe est contournée (régression de l'étape 2), le POST part sans `apercu=1` et le serveur abonne le navigateur de l'hôte. C'est conforme à la spec §3.6 (« requête marquée »), et ce n'est pas une fuite entre comptes : l'hôte voit ses propres données. Signal serveur possible : l'en-tête `Referer`. `public.html` n'a pas de politique de référent, donc un fetch de même origine envoie l'URL complète du cadre, `apercu=1` compris.
> 5. **mineur (purge manquée, fenêtre de quelques ms)** — `migrations/2026-11-17-push-abonnements-prestataires.sql:62` et `lib/push/abonnements-prestataires.js:61`. Concurrence entre un abonnement et un changement de lien. Scénario : un `push_abonner` de l'ancien téléphone passe la garde. L'hôte clique alors « Régénérer » : la mise à jour de `pwa_token` déclenche le `delete`. Puis l'`upsert` de l'ancien téléphone arrive, et sa ligne survit à la purge. Correctif possible : relire la garde après l'`upsert` et supprimer la ligne si le jeton ne vaut plus, ou poser l'insertion sous condition de l'état du profil.
> 6. **mineur (KB et commentaire inexacts)** — `migrations/2026-11-17-push-abonnements-prestataires.sql:21-22` et `docs/kb/pwa.md:2349` annoncent trois écrivains, dont « changer de mode ». Or `api/membres.js` refuse le changement de mode (400, « Le mode d'accès ne se change pas »). La condition `access_mode` du déclencheur reste une bonne défense, mais l'écrivain n'existe pas. Le « cas limite assumé » (`docs/kb/pwa.md:2360`) ne cite que « Régénérer ». La désactivation a le même retour arrière : `active=false` purge, puis l'échec du `delete` de `public_tokens` remet `active=true`. Le lien marche encore et les appareils sont désabonnés.
> 7. **mineur (performance)** — `api/menages-public.js:19`. `require('../lib/push/envoyer')` charge `web-push` au démarrage à froid de l'endpoint de la prestataire, seulement pour lire deux variables d'environnement. Mesuré : `web-push` n'était pas chargé sur la base `082d376e`, il l'est sur la branche. Son chargement coûte environ 30 ms en local.
> 8. **mineur** — `migrations/2026-11-17-push-abonnements-prestataires.sql:50`. L'index `push_abonnements_prestataires_profil_idx` est redondant : la contrainte `unique (profil_id, endpoint)` crée déjà un index qui commence par `profil_id`.
> 9. **mineur (dépendance à déclarer)** — la spec citée par le code, la migration et la KB (`docs/specs/spec-pwa-lot3-prestataires.md`) n'est pas dans cette branche. Elle vit sur `pwa-lot-3-spec` (`878f3b1a`). Il faut le dire au chef de file, dans les dépendances de la remise.

### 13.3 Suites données à la review (17 novembre 2026)

Aucun constat de sécurité : correction sans nouvelle review (CLAUDE.md, « une
review par commit »).

1. **Double trop complaisant** — le double de `profiles` honore désormais
   `account_user_id` et `pwa_token` (et peut changer de réponse d'une lecture à
   l'autre). Deux tests neufs : un profil du compte au jeton différent, un
   profil d'un autre compte — 401 tous les deux. La mutation de la review
   (`profilActifDuJeton(pt.user_id, 'n-importe-quel-jeton')`) rougit 7 tests.
2. **Parallélisme et rejet** — un test laisse la lecture des abonnements
   pendante et exige que le planning lise biens et ménages sans l'attendre ;
   un autre la fait **rejeter** (panne réseau) et exige une page servie avec
   `appareils: null`. Les deux mutations de la review (`await` immédiat,
   `.catch` retiré) rougissent.
3. **Déclencheur** — le corps de la fonction est comparé **en entier** (espaces
   normalisés) : un `or` devenu `and` rougit, sur l'une ou l'autre des deux
   conditions. L'épreuve sur un vrai Postgres reste la passe du §13.1, rejouée
   après correction (deux passes, purge au nouveau lien, deux index seulement).
4. **Aperçu** — reconnu aussi par l'en-tête `Referer` (`apercu=1` dans
   l'adresse de la page appelante), qui ne dépend pas de l'enveloppe de
   `fetch` de la page. Test : refus 403 sans aucune lecture pour les deux
   gestes, et la page de la prestataire elle-même (même adresse, sans
   `apercu`) acceptée.
5. **Concurrence avec un changement de lien** — après l'écriture, le lien est
   **relu** ; s'il ne vaut plus (régénéré, désactivée), la ligne écrite est
   retirée et la réponse est le 401 de la garde. Si le changement vient après
   la relecture, la purge passe après la ligne et l'emporte. Coût : deux
   lectures de plus, sur l'abonnement seulement (geste rare), pas sur le
   planning. Deux tests (lien régénéré, personne désactivée pendant le geste).
6. **Commentaire et KB** — deux écrivains, pas trois ; le cas limite vaut aussi
   pour la désactivation (§13.1 corrigé).
7. **`web-push` au démarrage à froid** — les clés vivent dans
   `lib/push/cles.js`, sans dépendance ; `lib/push/envoyer.js` les réexporte,
   ses appelants du lot 2 ne changent pas. Test : un sous-processus qui charge
   l'API de la prestataire ne charge pas `web-push`.
8. **Index redondant** — retiré : l'index de la contrainte d'unicité
   (profil_id, endpoint) le couvre.
9. **Dépendance** — la spec vit sur `pwa-lot-3-spec` (PR #26) : déclarée dans
   la remise au chef de file.

### 13.4 Étape 2 — le service worker et la page de la prestataire (18 novembre 2026)

**Le code commun des deux service workers** : `shared/pwa/push-sw.js`. La
lecture du message, la règle « afficher toujours », la règle du chemin et le
réabonnement vivaient dans le service worker de l'hôte (lot 2a) ; la
prestataire en a besoin à l'identique, et deux copies divergent. Chaque
service worker le charge par `importScripts`, puis appelle
`installerNotifications({ accueil, portee, icone })` :

| | hôte (`shared/pwa/service-worker.js`) | prestataire (`apps/menages/sw.js`) |
|---|---|---|
| portée | `/` | `/apps/menages/` |
| accueil (chemin refusé) | `/dashboard` | `/apps/menages/public.html` |
| icône | `/shared/pwa/icone-192.png` | `/apps/menages/icons/icon-192.png` |

- ⚠ **La portée est une règle de plus que le lot 2** : un toucher n'ouvre jamais
  une page hors de la portée de l'appli qui affiche, et n'essaie jamais de
  reprendre une fenêtre hors de sa portée. (Le navigateur refuse déjà
  `navigate()` sur une fenêtre qu'un service worker ne contrôle pas — la review
  l'a relevé, §13.5 constat 4 : le « détournement » que le banc montre est ce
  que le code tenterait, pas ce que la plateforme laisserait faire.) Pour
  l'hôte, portée `/` : rien ne change.
- ⚠ **Jamais un cadre** (§13.6) : seule une fenêtre de premier niveau est
  reprise. L'aperçu de la prestataire, ouvert par l'hôte, est un cadre de même
  origine.
- ⚠ **L'accueil de la prestataire est sa page SANS jeton** : l'appli installée
  a le sien, rangé à sa première ouverture. Et le service worker retire
  `token` et `apercu` de toute adresse ouverte. Mais ce n'est qu'une défense de
  plus : **sur iPhone 18.4+, le système ouvre le message déclaratif sans passer
  par le service worker** — la garantie est l'EXPÉDITEUR (étape 3, §13.6).
- ⚠ **Le compromis de l'accueil sans jeton** (spec §12) : sur Android, une
  prestataire qui a deux liens (deux hôtes) partage la même portée ; le toucher
  ouvre sa page avec le jeton du DERNIER lien ouvert sur ce téléphone, et une
  fenêtre `?token=A` déjà ouverte est ramenée à la page sans jeton, donc au
  dernier lien.
- ⚠ **Versionné par son empreinte** : chaque service worker charge
  `/shared/pwa/push-sw.js?v=<12 hexa du sha256 du fichier>`. Modifier le
  fichier sans reporter l'empreinte dans les deux service workers est un rouge
  (`tests/pwa-presta-sw.test.js`) — et c'est ce report qui change leurs
  octets, donc qui les fait se réinstaller.
- `CACHE_VERSION` de la prestataire bumpée : `hotesmart-clean-v7-notifications`.
- Le banc des service workers (`tests/outils/sw-banc.js`) sait exécuter
  `importScripts` (le vrai fichier, ou un corps muté pour une contre-épreuve).
  Les contre-épreuves push du lot 2 (`tests/pwa-service-worker.test.js`) mutent
  désormais `push-sw.js`.

**Le module de la page** : `shared/push-prestataire.js`, jumeau de
`shared/push-appareil.js` (l'hôte), dont il importe les primitives (support,
iPhone, plateforme, empreinte, clé — `enOctets` et `memeCle` y sont exportées
pour lui, sans autre changement). Trois écarts, qui tiennent à la personne :

- pas de session : le lien est son identité, l'API est celle de sa page
  (`push_abonner`, `push_retirer`, étape 1) ;
- l'état connu du serveur arrive avec le GET de sa page : **lire l'état ne
  touche jamais le réseau** ;
- ⚠ **l'enregistrement est celui de SON appli** (portée `/apps/menages/`).
  `getRegistration` et `ready` rendent la portée la plus proche : sur un
  navigateur qui porte aussi l'appli de l'hôte, ce serait la sienne. On filtre
  sur la portée exacte, et l'on attend au plus 10 s que son service worker soit
  actif (première ouverture).

États rendus par `etatNotifications(push)` : `indisponible` (pas de clés, ou
navigateur incapable — pas de carte), `iphone_hors_appli`, `bloquee`,
`inconnu` (le serveur n'a pas pu lire ses appareils), `abonne` (CET appareil
est dans la liste du serveur pour ce lien), `a_activer`. ⚠ « Abonnée » est ce
que le **serveur** sait : après un nouveau lien, le navigateur garde son
abonnement, mais la liste est vide — elle lit « à activer ».

- **S'abonner** : contrôles sans attente, puis **la permission en première
  attente** (iPhone), puis son service worker, puis l'abonnement, puis le
  serveur.
- **Se désabonner** retire CE lien au serveur et **laisse l'abonnement du
  navigateur** : sur Android, il peut servir l'appli d'un autre hôte de la même
  prestataire (même portée, spec §12).
- **Renouvellement** (`pushsubscriptionchange`) : à l'ouverture de sa page, si
  une adresse **déjà envoyée depuis cet appareil** (les cinq dernières, en
  stockage local) est encore connue du serveur et que l'adresse actuelle ne
  l'est pas, l'actuelle est renvoyée. Une **purge** (nouveau lien, personne
  désactivée) vide la liste : on ne réabonne jamais derrière l'hôte.

**La page** (`apps/menages/public.html`) : une carte « Notifications » **en bas
de sa page**, après la liste des trente jours, **hors** de `#dispo-contenu`
(elle ne dépend pas de la sonde des disponibilités). Cachée tant que l'état
n'est pas connu. Le module se charge **à la demande** (import dynamique), et
seulement si le site a ses clés : hors ligne, son absence cache la carte et ne
casse rien d'autre. Un bouton par état : « Recevoir les notifications sur ce
téléphone » (`a_activer`), « Ne plus recevoir sur ce téléphone » (`abonne`).
Bloquée : le chemin exact de l'appareil pour les rouvrir (même règle que l'hôte,
lot 2 Q21). iPhone dans Safari : l'installer d'abord (spec §3.2).

- ⚠ **Le clic appelle l'abonnement sans aucune attente avant** : la carte n'est
  visible qu'une fois le module chargé, et le geste part directement du clic.
- ⚠ **En aperçu de l'hôte** : ni module, ni carte, ni geste. Trois gardes
  indépendantes : le script ne peint pas (`APERCU`), la feuille la cache
  (`.apercu #carte-notifications`), et le serveur refuse (403, étape 1). Le
  contrôle `APERCU` du branchement des boutons est un double : sans module
  chargé, un clic ne fait déjà rien (sa mutation reste verte, c'est attendu).

**Mesure (case 8)** : aucun appel d'API ajouté (l'état vient du GET de la
page). Deux fichiers statiques de plus, chargés **après** l'affichage et
seulement si le site a ses clés : `shared/push-prestataire.js` (9 128 octets,
3 629 gzip) et `shared/push-appareil.js` (11 235, 4 429 gzip), revalidés comme
les autres modules partagés (non versionnés). Le document `public.html` passe
de 326 847 à 334 659 octets décodés. Le service worker charge en plus
`shared/pwa/push-sw.js` (5 924 octets, 2 482 gzip) à son installation ; ensuite,
le navigateur le revalide à chaque vérification de mise à jour (requête
conditionnelle, 304 le plus souvent). À remesurer sur staging à la recette.

**Tests** : `tests/push-prestataire.test.js` (13, le module avec les vraies
primitives de l'hôte et un navigateur factice), `tests/pwa-presta-sw.test.js`
(9, les deux service workers exécutés avec leur import),
`tests/pwa-presta-notifications-dom.test.js` (6, la vraie page dans jsdom,
seul le module remplacé par un double). Treize mutations des gardes, toutes
attrapées sauf le double `APERCU` décrit plus haut.

### 13.5 Trace de la review de l'étape 2 (18 novembre 2026)

Sous-agent, arbre `/home/claude/hs-l3`, branche `pwa-lot-3-prestataires`, plage
`9e86cc93ceab1464259d462faafb2a2ca952a76b..7fce8e6e0bfe323d124f7aae6958ff48e5a0b973`.
Chaque fichier cité comme lieu d'un constat est dans le diff de l'étape. Rapport
consigné tel quel à réception, avant correction :

> Je ne trouve rien de grave. Un défaut réel (constat 1), un test qui passe pour une mauvaise raison (constat 2), puis du mineur.
>
> **Ce qui tient, vérifié :**
> - **Aperçu** : trois gardes. Le module n'est jamais chargé, la carte n'est pas peinte, les boutons ne sont pas branchés, et la feuille de style cache la carte.
> - **Abonnement** : il ne se fait que sur l'enregistrement de portée exacte `/apps/menages/`. Le cas « seul l'enregistrement de l'hôte existe » est testé et refusé. Le stockage du navigateur ne garde que des empreintes, jamais le jeton.
> - **Service worker de l'hôte, aucune régression trouvée** : le code déplacé est identique au caractère près, aux renommages près. Avec la portée `/`, `cheminSur` et `ouvrir` se comportent comme avant. L'`importScripts` est appelé au premier passage du script, donc il est permis. L'adresse porte l'empreinte du fichier : modifier `push-sw.js` change les octets des deux service workers, qui se réinstallent. Si l'import échoue, l'installation échoue et l'ancien service worker reste en place. Il n'y a pas d'état à moitié installé. Aucune règle de sécurité du contenu (CSP) ne s'applique à `/sw.js` ni à `/shared/*`, et `push-sw.js` n'est pas exclu du déploiement. La substitution de version de `lib/pwa.js` n'est pas touchée : le jeton de version n'apparaît toujours qu'une fois, et le test qui compile le `/sw.js` servi passe.
> - **Suite** : les 4 fichiers du lot : 54 sur 54. Suite complète : 8725 sur 8725. Trois tests ont besoin de l'historique git : ils ont échoué dans ma copie sans `.git`, puis passé (16 sur 16) dans un clone qui a l'historique.
>
> **1. Défaut (consentement) — `shared/push-prestataire.js:151-158` et `:168-181`.** « Ne plus recevoir » est annulé tout seul à l'ouverture suivante de la page. Condition : le serveur garde une ancienne adresse déjà envoyée depuis ce téléphone. C'est fréquent, car une ligne morte ne part qu'au premier envoi qui reçoit 404 ou 410. À ce SHA, rien n'envoie aux prestataires, donc rien ne la retire. Comment cette ancienne adresse apparaît : un `pushsubscriptionchange` ; une autorisation réinitialisée puis réactivée (nouvelle adresse) ; un changement de clé (branche `memeCle`). Ce qui se passe : `desactiverNotifications` retire l'adresse actuelle mais laisse la liste `hotesmart-clean-push-envoyes` intacte. À l'ouverture suivante, `verifierRenouvellement` voit une ancienne adresse encore connue du serveur, conclut à un renouvellement et réabonne. Mesuré avec le vrai module dans le navigateur factice des tests (copie hors de l'arbre). Serveur `[E0]`, navigateur `E1`, liste locale `[E0]` : ouverture : état `abonne`, 2 lignes ; « Ne plus recevoir » : état `a_activer`, 1 ligne ; réouverture : état `abonne`, 2 lignes. Requêtes envoyées : `push_abonner | push_retirer | push_abonner`. Conséquence : elle reçoit les notifications qu'elle a refusées. La phrase de la KB « on ne réabonne jamais » est vraie après une purge, pas après son propre refus. Correctif proposé : vider la liste locale (idéalement rangée par lien) après une désactivation réussie, et ajouter ce test.
>
> **2. Test — `tests/push-prestataire.test.js:123-134`.** Le test « la permission est la PREMIÈRE attente » passe pour une mauvaise raison. Le journal ne note que certains appels. Mutation : ajouter `await empreinte('https://fcm.googleapis.com/x')` juste avant `Notification.requestPermission()` donne **13 sur 13 au vert**. Sur iPhone, la permission ne serait alors plus demandée dans le geste. Le test de la page (jsdom) ne couvre pas ce cas : il remplace le module par un double. Assertion à ajouter, vérifiée verte sur le code et rouge sur la mutation : appeler `P.activerNotifications(...)` sans `await`, puis lire le journal dans la foulée. Il doit valoir exactement `['permission']`.
>
> **3. Mineur (piège pour l'étape 3, KB inexacte) — `shared/pwa/push-sw.js:50-56`, `apps/menages/sw.js:115-128`, `docs/kb/pwa.md:2517-2524`.** Sur iPhone 18.4 et plus, un message au format déclaratif est affiché et ouvert par le système **sans passer par le service worker** (`lib/push/envoyer.js` le dit). Là-bas, la règle de portée et la page d'accueil de la prestataire ne s'appliquent donc pas. Le repli du serveur (`cheminDuSite`) est `/dashboard`, c'est-à-dire l'accueil de l'hôte. De plus, `cheminSur` garde la partie après le `?` telle quelle : un `?token=` serait conservé. « Jamais hors de la portée » et « le jeton n'entre jamais dans une adresse ouverte au toucher » doivent donc être garantis par **l'expéditeur de l'étape 3** : portée `/apps/menages/`, repli `/apps/menages/public.html`, ni `token` ni `apercu`, avec un test. La KB doit le dire. Aucun impact aujourd'hui, puisque rien n'envoie.
>
> **4. Mineur — `shared/pwa/push-sw.js:90-101`, plus le double des tests (`tests/outils/sw-banc.js:146`, `tests/pwa-presta-sw.test.js:120-142`).** Dans un vrai navigateur, `WindowClient.navigate()` refuse une fenêtre que le service worker appelant ne contrôle pas. Le détournement d'une fenêtre de l'hôte décrit par la KB (`pwa.md:2519-2521`) était donc déjà impossible. Le banc l'accepte parce que ses fenêtres factices acceptent n'importe quel `navigate`. La contre-épreuve montre donc un risque que la plateforme bloque déjà. Le cas réel restant : un cadre contrôlé par le *même* service worker. Chez l'hôte, le cadre d'aperçu `/apps/menages/public.html?apercu=1&token=…` est contrôlé par le service worker de l'hôte, car celui de la prestataire n'y est jamais enregistré. La portée `/` le couvre. Si l'hôte a cliqué dans ce cadre en dernier, toucher une de ses notifications peut ouvrir `/messages?…` *dans le cadre d'aperçu*. C'est ma lecture de l'ordre de `matchAll` (le plus récemment focalisé d'abord), pas une mesure dans un vrai navigateur. Pas de fuite (même personne). Le défaut existe depuis le lot 2, mais la nouvelle règle de portée ne le ferme pas. Le symétrique : sur un navigateur qui porte les deux applis, le service worker de la prestataire peut sortir un cadre d'aperçu du mode aperçu. La page s'ouvre alors sans `apercu=1` et lit le jeton du téléphone. Correctif proposé : `if (f.frameType && f.frameType !== 'top-level') continue`.
>
> **5. Mineur (ordre de mise en production) — `apps/menages/public.html:1499`.** À ce SHA, aucun code n'envoie aux prestataires : `pourEnvoi` de `lib/push/abonnements-prestataires.js` n'est appelé nulle part. La production a déjà ses clés d'envoi (lot 2), donc la carte s'afficherait dès cette étape. Elle promet « dès qu'un ménage vous est confié, proposé ou annulé », et rien n'arriverait. À déclarer comme dépendance dans la remise au chef de file : l'étape 2 n'entre pas dans `main` sans l'étape 3.
>
> **6. Mineur — accueil sans jeton, `apps/menages/sw.js:124-128`.** Sur Android, une prestataire qui a deux liens (deux hôtes) partage la même portée. Toucher une notification ouvre `public.html` avec le jeton du **dernier** lien ouvert sur ce téléphone. Si une fenêtre `?token=A` est déjà ouverte, elle est redirigée vers la page sans jeton, donc vers B. C'est un compromis à écrire en §13.4, qui présente l'accueil sans jeton comme sans conséquence.
>
> **7. Mineur — `apps/menages/public.html:1553`.** Le refus `plafond_atteint` (409) affiche le message du serveur « retirez-en un d'abord ». Sa page n'a aucune liste d'appareils : c'est une impasse. Il faut une entrée dans `MOTIFS_NOTIF`.
>
> **8. Mineur (KB, commentaires).** `docs/kb/pwa.md:2594-2595` dit « à son installation, et plus ensuite ». En fait, le script importé est revalidé à chaque vérification de mise à jour (requête conditionnelle, réponse 304). C'est négligeable mais inexact. `tests/outils/sw-banc.js:102` : le commentaire parle de `portee`, mais le paramètre s'appelle `adresse`. `shared/pwa/push-sw.js:39` : si la portée passée est invalide, elle retombe sur `/`, la plus large. Mieux vaudrait lever une erreur. Aucun impact avec les valeurs actuelles, qui sont des constantes.

### 13.6 Suites données à la review de l'étape 2 (18 novembre 2026)

Aucun constat de sécurité : correction sans nouvelle review.

1. **« Ne plus recevoir » réannulé à l'ouverture suivante** — la mémoire des
   adresses envoyées d'ici est désormais **rangée par lien** (clé = empreinte
   du jeton, jamais le jeton) et **oubliée quand elle se désabonne**. Le
   scénario de la review est rejoué tel quel en test (serveur `[E0]`,
   navigateur `E1`, mémoire `[E0]` : renouvelée à l'ouverture, désabonnée, puis
   rien ne repart à la réouverture), plus un test « la mémoire d'un lien ne
   réabonne pas un autre lien ».
2. **La permission « en premier »** — le test appelle maintenant l'abonnement
   sans attendre et lit le journal dans la foulée : il doit valoir exactement
   `['permission']`. La mutation de la review (`await empreinte(…)` avant la
   permission) rougit.
3. **Le message déclaratif sur iPhone 18.4+** — le service worker retire
   `token` et `apercu` de l'adresse ouverte (défense, test et contre-épreuve).
   ⚠ **POUR L'ÉTAPE 3, À TENIR PAR L'EXPÉDITEUR** : le `navigate` d'une
   notification de prestataire est construit sous `/apps/menages/`, avec pour
   repli `/apps/menages/public.html` (jamais `/dashboard`, le repli de
   `cheminDuSite`), sans `token` ni `apercu` — et un test le prouve.
4. **Les cadres** — `ouvrir` ne reprend qu'une fenêtre de premier niveau
   (`frameType`), pour les deux applis : l'aperçu de l'hôte est un cadre de même
   origine. Test et contre-épreuve. Le banc dit désormais que ses fenêtres
   factices acceptent tout `navigate()`, contrairement à un vrai navigateur ; la
   KB §13.4 est corrigée sur ce point.
5. **Ordre de mise en production** — l'étape 2 n'entre pas dans `main` sans
   l'étape 3 (sinon la carte promet des notifications que rien n'envoie). Déclaré
   dans la remise au chef de file.
6. **Le compromis de l'accueil sans jeton** pour deux liens sur un même
   téléphone Android — écrit au §13.4.
7. **Plafond atteint** — la page dit le seul geste possible : « Demandez un
   nouveau lien à votre hôte : il remet tout à zéro. » Test.
8. **Commentaires et KB** — revalidation du script importé (§13.4) ; le
   commentaire du banc (`adresse`) ; une portée invalide, ou un accueil hors de
   la portée, **arrête l'installation** au lieu de retomber sur `/` (test).

L'empreinte de `shared/pwa/push-sw.js` change avec ces correctifs : elle est
reportée dans les deux service workers (`?v=4b018acc0857`).

### 13.7 Étape 3 — l'envoi (18 novembre 2026)

`lib/push/envoyer.js` gagne `envoyerAPrestataire({ profilId, message })`, jumeau
d'`envoyerAPersonne` : les deux passent par le même chemin
(`envoyerAuxAbonnements` : lire les abonnements, envoyer, retirer les morts,
dater les succès), sur l'une ou l'autre table. ⚠ **Sans clés, aucune lecture** :
il rend `cles_absentes` tout de suite.

`lib/cleaning/notifier-prestataire.js` applique la règle d'envoi (spec §6) aux
trois envois — attribué, à confirmer, « Vu » attendu :

1. la notification, à tous ses appareils abonnés, à toute heure (Q42) ;
2. le SMS **seulement si aucun appareil ne l'a reçue** (Q41), sous ses deux
   conditions d'avant (numéro, `notify_sms`) ;
3. l'e-mail inchangé.

Le bilan dit `push: n`. Détail, textes et pièges : `docs/kb/menage.md`, « La
notification d'abord, le SMS en secours ».

- ⚠ **Ce que l'étape 2 avait laissé à l'expéditeur (§13.6, point 3) est tenu
  ICI** : le `navigate` est la constante `/apps/menages/public.html` — sous la
  portée de son appli, jamais le repli `/dashboard`, ni `token` ni `apercu` — et
  un test le vérifie sur les quatre messages (attribué, à confirmer, « Vu » la
  veille et le jour même), ainsi que l'absence du jeton et de tout lien.
- **Textes** (spec §5) : « Nouveau ménage : {jour} - {bien}. » ; « Ménage à
  confirmer : {jour} - {bien}. Répondez avant le {échéance}. » ; « Ménage du
  {jour} à {bien} : ouvrez votre page et touchez Vu. » (+ « C’est aujourd’hui. »
  le jour même). Les SMS gardent leurs textes, au mot près.
- **Un ménage = une notification à l'écran** (`tag`), et la remplaçante **sonne**
  (`renotify`) : chacune demande quelque chose à la personne.
- **Coût** : par envoi, une lecture des abonnements (aucune sans clés), un appel
  au service de push par appareil (5 s au plus chacun, compté par le compteur
  du cron), une écriture par appareil. Le SMS évité, lui, ne coûte plus rien à
  l'hôte.

**Tests** : `tests/cleaning-notifier.test.js` (+10, le vrai chemin d'envoi ;
seul le service de push est simulé), `tests/menages-valider.test.js` (+1 : une
relance reçue par notification n'est pas « muette »). Neuf mutations, toutes
attrapées : le SMS envoyé malgré la notification, le repli `/dashboard`, la
remplaçante muette, les échecs comptés comme reçus, la lecture sans clés, la
règle « prévenue » qui oublie `push`, `web-push` chargé en tête, le `tag`
retiré, les appareils lus sur le compte au lieu du profil.

### 13.8 Trace de la review de l'étape 3 (18 novembre 2026)

Sous-agent, arbre `/home/claude/hs-l3`, branche `pwa-lot-3-prestataires`, plage
`9044d10f9d075eacaf99f1757a22abf1d3a8cb52..d18335dec373835ee695ed8ef95dae1d8f8d304d`.
Chaque fichier cité comme lieu d'un constat est dans le diff de l'étape. Rapport
consigné tel quel à réception, avant correction :

> Je ne trouve aucun constat de sécurité. Deux points demandent une décision ou un correctif (1 et 2), un test laisse passer une mutation (3), et le reste est mineur.
>
> **1. Défaut de règle, à faire trancher par Thierry : « reçue » veut dire « acceptée par le service de push », pas « affichée ».** Fichier `lib/cleaning/notifier-prestataire.js`, lignes 137 et 148. Ce qui se passe : `push` compte les réponses 2xx d'Apple ou de Google. Un seul 2xx suffit à supprimer le SMS. La KB écrit pourtant « le nombre d'appareils qui l'ont reçue ». Scénario A, téléphone sans données : données mobiles coupées hors Wi-Fi, ou téléphone éteint : le service répond 201 et garde le message jusqu'à 24 h (`TTL_S`). Le SMS, lui, serait arrivé par le réseau téléphonique. C'est précisément le geste d'urgence pour lequel ce module existe : une attribution deux heures avant le départ. Scénario B, un téléphone qui n'est pas le sien : son lien est son identité. Toute personne qui a ce lien et l'ouvre hors aperçu peut toucher « Recevoir » : Thierry qui teste le lien de Régina sur son propre téléphone, ou une aide à qui elle l'a transmis. Dès lors, `push` vaut au moins 1 à chaque envoi : Régina ne reçoit plus aucun SMS, et le bilan dit « prévenue ». Pourquoi c'est plus risqué qu'au lot 2 : le lot 2 (Q11) a la même règle, mais un abonnement y est lié à une session connectée. Ce qui manque : ni la KB ni les « Limites connues » de la spec (§12) n'en parlent. Le code applique la règle telle qu'elle est écrite : c'est le sens de « reçue » que Thierry doit confirmer. Par exemple, garder le SMS pour une attribution proche du départ. Au minimum, écrire la limite et désabonner les téléphones de test après la recette.
>
> **2. Défaut de coût et de délai : les appareils sont appelés l'un après l'autre, 5 s au plus chacun, avant le SMS.** Fichiers `lib/push/envoyer.js` lignes 130-131, appelé depuis `lib/cleaning/notifier-prestataire.js` lignes 146-148. Mesure : avec un service de push qui ne répond pas, `notifierAssignation` prend 5 022 ms pour un appareil et 10 035 ms pour deux. Le SMS ne part qu'ensuite. Dans le cron : ni `poserPropositionsDues` ni `relancerValidations` n'a de limite de temps propre, contrairement aux brouillons dus (`resteMs`) et à la file des notifications en attente. Le cron dispose de 60 s (`maxDuration: 60`). Douze envois vers un appareil muet suffisent, par exemple pendant une panne d'Apple à 9 h. Les étapes suivantes du cycle ne passent plus : brouillons dus, distribution, signal de vie. Ce qui existait déjà : la relance portait déjà ce risque pour les téléphones de l'hôte (`notifierMenagePasVu`, lot 2c-2). Ce lot le double. Côté hôte : son clic d'attribution attend 5 s par appareil muet avant de répondre. Le geste qui pose jusqu'à 10 propositions (`MAX_NOTIFS`) peut attendre 10 × appareils × 5 s. Gravité : pas bloquant avec quatre logements. Pistes : une limite de temps dans les deux boucles, ou des envois en parallèle sur le seul chemin prestataire, pour ne pas toucher au lot 2.
>
> **3. Test qui laisse passer une mutation.** Fichier `tests/cleaning-notifier.test.js`, lignes 489-493. Ce qui se passe : pour `sync-menages-entite.js`, le contrôle n'est qu'une recherche de texte dans la source. Contre-épreuve : j'ai remplacé les deux `aEtePrevenue(notif)` par `notif && (notif.email || notif.sms)`. Résultat : 233 sur 233 au vert, sur `cleaning-notifier` et les six fichiers qui chargent ce module. Effet de la mutation : `notifiees` serait sous-compté : journal faux, et plafond `MAX_NOTIFS_PAR_CYCLE` moins efficace. Ce qui manque : aucun test de comportement de `poserNouveauxTours` ni de `elargirToursEnCours` avec un bilan `{ push: 1, sms: false, email: false }`. La relance, elle, en a un dans `menages-valider`.
>
> **4. Mineur.** Fichier `tests/cleaning-notifier.test.js`, ligne 437. Le titre annonce « désactivé ou hors du compte », mais seul `active: false` est exercé. Le filtre de compte reste couvert par le test plus ancien sur les filtres, qui passe par la même branche.
>
> **5. Mineur : commentaires périmés.** `lib/cleaning/notifier-prestataire.js`, ligne 85 : « Rend `{ sms, email }` ». `lib/cleaning/relance-validation.js`, lignes 291-294 : « les deux canaux décochés, rien ne partira jamais… « Aucun canal actif » ». C'est faux désormais : la notification part même quand l'hôte a décoché SMS et e-mail. C'est conforme aux §4 et §9 de la spec, mais l'avertissement de la fiche le contredit ; à reprendre à l'étape 5.
>
> **6. Mineur.** Le code et la KB citent `docs/specs/spec-pwa-lot3-prestataires.md`, qui n'existe pas dans cette branche. La spec vit sur `pwa-lot-3-spec`, dont le commit `878f3b1a` n'est pas un ancêtre de cette branche. C'était déjà le cas aux étapes 1 et 2 : c'est l'ordre des merges qui règle la question.
>
> **Vérifié, sans constat :** destinataires (`profilNotifiable`, lecture par `profil_id` seul, purge en base) ; contenu (jour, logement, échéance ; `tag` `menage-<bien>-<date>` ; adresse constante `/apps/menages/public.html` ; ni jeton, ni lien, ni voyageur) ; échecs (clés absentes, lecture en panne, 404/410, 5xx, délai, exception : `push` à 0 et le SMS part) ; `web-push` non chargé au démarrage de `api/menages-public.js` (mesuré) ; `envoyerAPersonne` inchangé ; compteurs de la relance justes ; suite complète 8743, 0 rouge (trois tests ont besoin du dépôt git), les deux fichiers du lot à 63 sur 63 à l'heure réelle et à J+4, J+60, J+200.

### 13.9 Suites données à la review de l'étape 3 (18 novembre 2026)

Aucun constat de sécurité : correction sans nouvelle review.

1. **« Reçue » n'est pas « vue »** — question posée à Thierry (**Q46**), tranchée
   le 18 novembre : **un ménage d'aujourd'hui ou de demain garde son SMS**,
   notification reçue ou non ; plus tard, la notification remplace le SMS.
   Conséquence dite à Thierry : les rappels « Vu » (veille, jour même) gardent
   toujours leur SMS. `estUrgent` lit le jour à Paris ; une date illisible est
   urgente ; un SMS décoché ne part pas, même urgent. Tests : J−1 à J+10, les
   trois envois, le passage de minuit à Paris, les dates illisibles. ⚠ **Le
   bilan et la KB disent désormais « accepté par le service », pas « reçu ».**
   ⚠ **Après la recette, désabonner les téléphones de test** : un téléphone
   abonné avec le lien d'une prestataire supprime ses SMS non urgents.
2. **Délai d'un service muet** — envoi **en parallèle** et **disjoncteur** par
   service (cinq minutes de pause après un délai dépassé ou une erreur réseau),
   sur le seul chemin prestataire : une notification coûte au plus un délai,
   puis plus rien pendant la pause. Le lot 2 est inchangé (test). Mesuré dans le
   test : deux appareils sur un service muet, un seul délai ; la notification
   suivante ne l'appelle plus.
3. **Le compteur du moteur** — test de comportement de la pose et de
   l'élargissement d'un tour avec un bilan `{ push: 1, sms: false }` ; la
   mutation de la review rougit, sur chacune des deux occurrences.
4. **Titre de test** corrigé (seul le profil désactivé y est exercé).
5. **Commentaires périmés** corrigés (`notifier-prestataire.js`,
   `relance-validation.js`). ⚠ **Pour l'étape 5** : l'avertissement « Aucun
   canal actif » de la fiche ne dit plus vrai pour une personne qui a abonné son
   téléphone.
6. **La spec sur sa branche** — connu : la spec passe avec le lot (dépendance
   déclarée au chef de file).

### 13.10 Étape 4 — annulé, déplacé, retiré (19 novembre 2026)

Deux avis de plus, mêmes canaux et même règle que les trois premiers (Q44 ;
Q46 compris) : **annulé ou déplacé** (Q40), **retiré par l'hôte** (Q45).
Détail : `docs/kb/menage.md`, « La notification d'abord, le SMS en secours ».

- **Annulation** — `synchroniserMenages` prévient, après l'annulation réussie et
  le journal, la porteuse et chaque sollicitée (`proposee_a`, `offered_to`),
  pour un ménage à venir seulement, sous le plafond par cycle (les plus proches
  d'abord ; le surplus est compté, pas réessayé). Le nom du bien vient de la
  lecture des biens déjà faite par le moteur (`name` ajouté au `select`) :
  aucune requête de plus.
- **Retrait** — `reassigner` (`api/menages.js`) prévient celles qui perdent le
  ménage, calculé par `perdants(avant, après)` sur l'état écrit ; jamais celle
  qui le reçoit ou le garde ; ménage à venir seulement. La réponse porte
  `retraits: { a_prevenir, prevenues }`. Le nom du bien n'est lu qu'une fois,
  et seulement si quelqu'un est à prévenir.
- `lib/cleaning/menage-perdants.js` : `participants`, `perdants`, `aVenir`,
  `jourDeParis` — sans dépendance, pour que les doubles de
  `notifier-prestataire` dans les tests n'emportent pas ces règles.

**Tests** : `tests/cleaning-notifier.test.js` (+4 : textes, SMS GSM-7, même
règle, règles de perte), `tests/cleaning-sync-menages-entite.test.js` (+5 :
porteuse et sollicitées après l'écriture, départ déplacé, passé, sans personne
ou annulation refusée, masse sous plafond), `tests/menages-reassignation.test.js`
(+6 : « Personne », retirer la proposition, assigner ailleurs, nouvelle
proposition, passé ou sans personne, échec d'envoi). Dix mutations, toutes
attrapées.

### 13.11 Trace de la review de l'étape 4 (19 novembre 2026)

Sous-agent, arbre `/home/claude/hs-l3`, branche `pwa-lot-3-prestataires`, plage
`65aee3a5946c729f8fb6d4e28a3f91d3c862c09a..79a61300706f8cfb000a1ac8332b084d1fd144e6`.
Chaque fichier cité comme lieu d'un constat est dans le diff de l'étape. Rapport
consigné tel quel à réception, avant correction :

> **Ce que j'ai mesuré** — les trois fichiers de tests du lot : 180 sur 180 au vert, à l'heure réelle et avec l'horloge décalée de 4, 30, 60 et 200 jours. La suite complète : 8 762 verts et 3 rouges, qui viennent de ma copie sans `.git` (`tests/reponse-partenaire-execution.test.js`, `tests/v2-marche-aucune-ecriture-calendrier.test.js`), identiques sur la copie de la base `65aee3a`. Six mutations de ma part (garde « à venir » retirée côté moteur et côté `reassigner`, état d'après pris tel quel, prévenir la porteuse seule, plafond retiré, avis envoyé même si l'annulation a échoué) : chacune fait rougir au moins un test neuf.
>
> **Sécurité et vie privée : aucun constat.** Les deux nouveaux avis passent par `profilNotifiable` (`account_user_id = userId`, `access_mode = 'lien'`, `active`). Côté moteur, `userId` est le `m.user_id` du ménage ; côté `reassigner`, `garde.accountUserId`, et `avant` est lu avec `.eq('user_id', userId)` : un identifiant d'un autre compte dans `proposee_a`, `offered_to` ou `provider_id` ne reçoit rien. Ni jeton ni voyageur dans la notification. Le contrôle de périmètre de `reassigner` passe avant toute écriture et tout envoi.
>
> **1. Défaut — un ménage annulé puis ressuscité garde son « Vu » : la prestataire a reçu « annulé », plus rien ne la relance, et l'hôte voit « Vu ».** `lib/cleaning/sync-menages-entite.js:662-697` (nouvel avis) et `:557` (résurrection). L'avis d'annulation est explicite. Si la réservation revient, la résurrection réécrit l'assignation mais ne touche ni `vu_le` ni `vu_par`. Si la même porteuse est reprise par la garde, `vu_par = provider_id` reste vrai. Les relances « Vu » ne visent que les ménages non validés, donc rien ne part. Mesuré avec le double du test, sur deux cycles. Cycle 1 : `annules=1`, avis à `p-regina`. Cycle 2 : `ressuscites=1`, la mise à jour ne contient ni `vu_le` ni `vu_par`, aucun avis d'aucune sorte. Scénario réaliste : un voyageur demande une prolongation (départ samedi → dimanche), puis l'annule. Régina reçoit « Ménage du samedi annulé », puis « Ménage du dimanche annulé » pour un ménage dont on ne lui avait jamais parlé. Le samedi revient chez elle, l'écran de l'hôte affiche « Vu », et aucun message ne lui dit que le ménage existe à nouveau. Avant ce lot, le ménage disparaissait puis réapparaissait seulement dans sa page. Désormais un message affirme qu'il est annulé. La KB (`docs/kb/menage.md:1226`) cite bien la « limite connue », mais pas le « Vu » conservé ni le silence des relances. À trancher par Thierry : remettre `vu_le`/`vu_par` à zéro à la résurrection, ou envoyer un avis « il revient ».
>
> **2. Défaut — le surplus au-delà du plafond est perdu sans que rien ne le signale.** `lib/cleaning/sync-menages-entite.js:681-697`. Mesuré : 35 ménages annulés donnent `annulations_non_prevenues=5` et `results.errors=[]`. Au cycle suivant, ces ménages sont `cancelled`, donc exclus : 0 avis. Elles ne sont jamais prévenues. La seule trace est une ligne `console.error`. Le compte n'est ni dans la ligne de bilan finale du moteur ni dans `results`. Le même fichier écrit pourtant : « le diagnostic d'un cron se lit par `results.errors` … Un champ de bilan ne remonte nulle part ». La KB dit « compté et journalisé ». Or le journal `menage_assignment_log` ne dit rien des avis non envoyés. Correctif minimal : pousser une entrée dans `results.errors` quand le compte est supérieur à zéro.
>
> **3. Défaut (léger) — la boucle d'envoi n'a pas de limite de durée et a son propre plafond.** `lib/cleaning/sync-menages-entite.js:682`. Jusqu'à 30 avis envoyés l'un après l'autre. Chacun fait environ 5 à 7 allers-retours : profil, abonnements, push (jusqu'à 5 s de délai), clé SMS, Brevo, journal SMS, e-mail. C'est une estimation, pas une mesure : de l'ordre de 15 à 30 s. Ce temps est pris dans `sync_menages`, avant `propositions_dues` (qui a son propre plafond de 30) et avant le dispatch, dans un cycle limité à 60 s qui « dépasse régulièrement » cette limite. Ce plafond n'est pas partagé avec celui des propositions : un cycle peut maintenant envoyer 60 avis au lieu de 30. Les autres tâches qui envoient ont une limite de durée (15 à 20 s). Ce n'est atteignable qu'en cas d'annulation en masse, ce qui est rare.
>
> **4. Mineur — deux affirmations du diff sont inexactes.** `lib/cleaning/notifier-prestataire.js:320` et `api/menages.js:1271-1272` disent que celle qui reçoit le ménage « a déjà son « à confirmer » ». C'est faux pour le geste « Proposer » de l'hôte : `reassigner` n'appelle pas `notifierProposition`. Le cron ne la notifie pas non plus : `poserNouveauxTours` exige `proposee_a` nul, et `elargirToursEnCours` ne prévient que les ajoutées. Le défaut existait avant ce lot, mais le diff s'appuie dessus. Dans le cas « une nouvelle proposition remplace l'ancienne », l'ancienne reçoit « ne vous est plus confié » et la nouvelle ne reçoit rien. `lib/cleaning/notifier-prestataire.js:297-298` et `docs/kb/menage.md:1212` disent qu'un départ déplacé fait naître un ménage « qui a son propre avis ». Pour une porteuse attribuée d'office, le moteur n'envoie jamais d'avis « attribué ». Son seul signal pour la nouvelle date est la relance « Vu » de la veille à 9 h.
>
> **5. Mineur — l'exemple du plafond dans le commentaire est faux.** `lib/cleaning/sync-menages-entite.js:669` parle d'« un compte provider qui se vide ». Ce cas n'annule rien : un compte sans aucune réservation dans la fenêtre n'est pas dans `userIds`, donc ses ménages ne sont pas lus. L'exemple trompe sur ce que le plafond protège réellement : la perte partielle des réservations d'un bien.
>
> **Points vérifiés sans constat** — tous les chemins de `reassigner` (« Personne », « Retirer la proposition », attribution, nouvelle proposition, re-proposer à la même) ; l'ordre « écriture, puis avis » (aucun avis si l'annulation est refusée, ni si la mise à jour de `reassigner` échoue) ; la date « à venir » à Paris (limite de 23 h 30 UTC testée) ; aucun double avis entre annulation et retrait (un ménage annulé renvoie 409, et `cancelled` n'est plus repris) ; pas de régression (`pages/menages.html` ne lit que `retiree`, `assignee` et `prenom` ; `name` ajouté sans requête de plus ; `jourDeParis` n'était pas exporté avant).

### 13.12 Suites données à la review de l'étape 4 (19 novembre 2026)

Aucun constat de sécurité : correction sans nouvelle review.

1. **Un ménage annulé qui revient** — question posée à Thierry (**Q47**),
   tranchée : à la résurrection, le « Vu » est **effacé**, et la porteuse est
   prévenue (« est de nouveau prévu », ou « Nouveau ménage » si la garde le donne
   à une autre), ménage à venir seulement. Tests : retour chez elle, chez une
   autre, passé, verrouillé.
2. **Le surplus perdu sans signal** — le compte remonte dans `results.errors`
   (contexte `sync_menages_entite_avis`). Test et contre-épreuve.
3. **Pas de limite de durée** — les avis du moteur (annulé, revenu) partent
   ensemble, sous le plafond de nombre ET une limite de 15 s ; le surplus est
   compté et signalé comme au point 2. Le plafond reste distinct de celui des
   propositions (le partager demanderait de toucher à `api/cron.js`) : au pire
   30 + 30 avis par cycle, écrit en KB.
4. **Deux affirmations inexactes** — (a) « celle qui reçoit a son « à
   confirmer » » était faux pour le geste « Proposer » de l'hôte : question posée
   à Thierry (**Q48**), tranchée : **la proposition de l'hôte est annoncée**
   (« Ménage à confirmer », échéance écrite, ménage à venir). L'ancien test « une
   proposition ne notifie pas » est remplacé par celui de Q48. (b) « un départ
   déplacé a son propre avis » : faux pour une porteuse d'office — commentaire et
   KB corrigés (elle le voit dans sa page ; la relance « Vu » de la veille le
   rappelle).
5. **L'exemple du plafond** — corrigé : ce qui déclenche des avis en nombre est
   la perte partielle des réservations d'un bien, pas un compte qui se vide.

### 13.13 Étape 5 — ce que voit l'hôte (19 novembre 2026)

Go de Thierry le 19 novembre 2026 à 15:49.

- **Serveur.** `fichePrestataire` (`api/menages.js`, `GET /api/menages?presta=`)
  rend `personne.appareils` (appareils qui reçoivent) et
  `personne.appareils_en_echec` (dernier envoi refusé sans être mort), comptés
  par `compter` de `lib/push/abonnements-prestataires.js`, et rien d'autre de
  ses abonnements — ni adresse, ni clé, ni libellé d'appareil, ni motif.
  - Lue **après** la preuve que le profil est sur le compte de l'appelant (un
    profil d'un autre compte reste un 404, ses abonnements ne sont pas lus),
    **lancée avant** les autres lectures et attendue à la fin : une requête
    de plus, pas un aller-retour de plus (spec §8.7).
  - `null` = **non lu**, jamais 0 : une panne ne doit pas faire lire « n'a
    pas activé les notifications ». La panne n'emporte pas la fiche.
- **Écran.** Fenêtre de configuration, onglet des réglages, section
  « Notifications », sous les bascules SMS et e-mail : « Reçoit les
  notifications sur N téléphone(s) » avec l'aide « Quand elle les reçoit, le
  SMS ne part que pour un ménage du jour ou du lendemain » (seulement si le SMS
  est coché avec un numéro) ; ou « Notifications activées, mais le dernier
  envoi vers son téléphone n'est pas passé » (que des appareils en échec) ; ou
  « N'a pas activé les notifications sur son téléphone » ; ou, non lu, « état
  illisible pour le moment ». Lecture seule : s'abonner est son geste, sur son
  appareil.
  - ⚠ **L'aide n'est pas celle de la spec §4** (« le SMS ne part pas ») : depuis
    **Q46**, le SMS repart aussi pour un ménage du jour ou du lendemain. Le
    texte dit la règle telle qu'elle est.
  - **« Aucun canal actif »** ne s'affiche plus quand un téléphone reçoit les
    notifications. Non lu, il reste affiché, comme avant ce lot : mieux vaut
    une alerte de trop qu'une prestataire muette qu'on croit prévenue.
- **Tests.** `tests/menages-fiche-presta.test.js` (+5 : le nombre et rien
  d'autre, lecture réellement parallèle, appareil en échec, 0 contre `null`,
  404 sans lecture), `tests/menages-fiche-regles-dom.test.js` (+6, dans un
  vrai DOM) et `tests/i18n-parametres.test.js` (+1 : le pluriel rendu par le
  vrai traducteur, trois langues). Contre-épreuves après les suites de la
  review (§13.15) : 7 mutations, toutes attrapées — dont la lecture rendue
  séquentielle, que la première version laissait passer.
- **Mesure APRÈS** (spec §8) : à la recette, sur staging.

### 13.14 Trace de la review de l'étape 5 (19 novembre 2026)

Review par un sous-agent, en lecture seule, sur le diff non commité de
`/home/claude/hs-l3` (branche `pwa-lot-3-prestataires`, HEAD
`5d6de7178ce5e7cc3cc878a8fba0d49aabe64707`). Arbre et SHA confirmés par la
review ; chaque fichier cité en constat est dans le diff. Rapport recopié tel
quel :

> **SÉCURITÉ — aucun constat.** Pas de fuite entre comptes : la lecture des
> abonnements part après la requête du profil, filtrée sur `account_user_id`,
> `id` et `access_mode='lien'` (404 sinon), et `lister` filtre sur `p.id`, relu
> en base. Un appareil partagé par deux hôtes compte une seule ligne par profil.
> Seul `r.appareils.length` sort ; le test vérifie l'absence de l'adresse, des
> clés et du libellé. Le délégué passe par `peutLire(prestataires)` et voit déjà
> téléphone et e-mail : le nombre n'ajoute rien de sensible. Pas d'injection :
> `n` est vérifié par `Number.isInteger` avant `esc(JSON.stringify(...))`, et le
> texte est posé par `textContent`. La promesse lancée tôt ne peut pas être
> rejetée (`try/catch` rend un nombre ou `null`) ; si un 503 part avant, elle se
> termine dans le vide, sans conséquence.
>
> **MAJEUR — aucun constat.**
>
> **1. MINEUR — `tests/menages-fiche-presta.test.js:442` : le test « donc en
> parallèle » passe aussi contre du code séquentiel.** Le double enregistre
> chaque lecture au moment de `from()`, donc il mesure l'ordre de lancement, pas
> le parallélisme. Vérifié sur une copie : `const appareilsP = await (async ()
> => {` laisse les 4 tests « étape 5 » verts. Renommer le test, ou mesurer
> vraiment le parallélisme (faire attendre la réponse des abonnements jusqu'à ce
> que `properties` ait été demandé). La phrase « 8 mutations, toutes
> attrapées » ne couvre pas cette mutation-là.
>
> **2. MINEUR — `pages/menages.html:2194` (texte `shared/i18n/fr.json:775`, et
> en/es) : l'aide sur le SMS s'affiche même quand le SMS est coupé.** La règle
> réelle (`lib/cleaning/notifier-prestataire.js:171`) est `(bilan.push === 0 ||
> estUrgent(...)) && canalOuvert(prof, 'sms')`. SMS décoché (ou pas de numéro)
> et deux téléphones : l'écran laisse croire à un filet SMS pour l'urgent, alors
> qu'aucun SMS ne part. N'afficher l'aide que si `p.notify_sms && p.tel`.
>
> **3. MINEUR — `api/menages.js:723`, `pages/menages.html:2188` / `2200` :
> « Reçoit » compte des abonnements dont tous les envois échouent, et retire
> « Aucun canal actif » sur cette base.** Seuls 404/410 suppriment une ligne ;
> un 403 ou 400 (`refus_service`, par exemple après un changement des clés
> VAPID) la laisse, avec `dernier_echec`. SMS et e-mail coupés et un abonnement
> dans cet état : « Reçoit les notifications sur 1 téléphone », sans
> avertissement, alors que rien ne part — contraire au principe du commentaire.
> La donnée existe (`dernier_echec`, `dernier_envoi_le`) mais `lister` ne la rend
> pas. Rare ; à corriger ou à noter comme dette.
>
> **4. MINEUR — `shared/i18n/fr.json:774` (et en/es) : « téléphone » n'est pas
> toujours exact** : un ordinateur abonné compte comme « téléphone ».
>
> **5. MINEUR — `tests/menages-fiche-regles-dom.test.js` : le rendu du pluriel
> n'est pas testé** (seuls `data-i18n` et `data-i18n-vars` sont vérifiés).
>
> **Hors du diff :** l'écart de l'aide avec la spec §4 (Q46) est à corriger sur
> `pwa-lot-3-spec`.

### 13.15 Suites données à la review de l'étape 5 (19 novembre 2026)

Aucun constat de sécurité : correction sans nouvelle review.

1. **Le test « en parallèle » mesurait l'ordre, pas le parallélisme** — le
   double ne répond plus aux abonnements qu'une fois les biens demandés ; lue
   seule, la lecture reçoit une panne au bout de 200 ms. La mutation de la
   review (`await (async () => {`) est désormais attrapée.
2. **L'aide « le SMS ne part que pour un ménage du jour ou du lendemain »
   s'affichait SMS coupé** — elle ne s'affiche plus que si le SMS est coché ET
   qu'un numéro existe (`canalOuvert`). Deux tests.
3. **« Reçoit » comptait les appareils en échec** — nouvelle lecture `compter`
   (deux nombres : `recoivent`, `en_echec`, depuis `dernier_echec`) ; un
   appareil dont le dernier envoi n'est pas passé ne compte plus, et s'il n'y a
   que ceux-là la fiche dit « Notifications activées, mais le dernier envoi
   vers son téléphone n'est pas passé » — et garde « Aucun canal actif ». Un
   échec passager (délai, réseau) compte jusqu'au prochain succès : c'est le
   côté prudent. `lister`, que lit la page de la prestataire, ne change pas.
4. **« téléphone » pour un ordinateur abonné** — gardé : c'est le mot de la
   spec §4, et le cas réel est le téléphone. Noté, sans correction.
5. **Le pluriel n'était pas rendu** — test ajouté dans
   `tests/i18n-parametres.test.js`, par le vrai traducteur, en fr, en et es.

Hors du diff : l'aide s'écarte de la spec §4 (Q46) ; la correction de la spec
se fait sur `pwa-lot-3-spec` (PR #26), signalée au chef de file à la remise.


### 13.16 Recette sur staging (24-25 novembre 2026, en cours)

Staging à `851dc2822ce01fc9acb98886b642978d755fb636` (le lot 3 fusionné par le
chef de file ; arbre testé `05bf50db` + le fichier de contrôle, 9594/9594).

**La migration et son contrôle** (Thierry, éditeur SQL de staging, version en
lignes courtes, même SQL que les fichiers) : « Success. No rows returned »,
puis le contrôle `2026-11-17-controle-push-abonnements-prestataires` à **13
lignes sur 13 `true`**. Ligne 11 : l'ACL de `purger_push_prestataire` garde
EXECUTE pour `anon` et `authenticated` (droits par défaut de Supabase) — sans
portée, la fonction rend un trigger (ligne 12).

**Pièces jouées** (Samsung de Thierry, Chrome, lien de « Berthe Recette ») :
1. Le bloc Notifications disait « bloquées » à l'ouverture. Le site était
   pourtant autorisé dans Chrome : c'est **Android** qui interdisait les
   notifications à Chrome (Paramètres → Applications → Chrome →
   Notifications). Rouvertes, le bouton est apparu ; abonnement fait.
   ⚠ **Constat de recette** : le texte « bloquées » (`texteNotifBloquees`,
   `apps/menages/public.html`) ne cite que le réglage du SITE dans Chrome. Il
   doit citer aussi le réglage du TÉLÉPHONE pour Chrome — à proposer à
   Thierry (fichier sous `apps/`, son accord requis).
2. Fiche de l'hôte : « Reçoit les notifications sur 1 téléphone » ; pas
   d'aide sur le SMS (SMS de Berthe coupé) — conforme §4.

**Le script de recette** `scripts/recette-pwa-lot3.js` (go de Thierry du
25 novembre) : séjour de test sur le bien de Berthe, annulation, rétablissement,
nettoyage, et un passage du cron de STAGING par HTTP — les clés de
notification n'existent que dans Vercel, donc seul le serveur peut envoyer.

### 13.17 Trace de la review du script de recette (25 novembre 2026)

Sous-agent, arbre `/home/claude/hs-l3`, branche `pwa-lot-3-prestataires`,
HEAD `8000e3ab75da707bf42c37c77ecf7f9c57d51744`, fichier non suivi
`scripts/recette-pwa-lot3.js`. Rapport tel quel :

> Arbre lu : `/home/claude/hs-l3`, branche `pwa-lot-3-prestataires`, HEAD `8000e3ab75da707bf42c37c77ecf7f9c57d51744`. Fichier relu : `scripts/recette-pwa-lot3.js` (non suivi, 179 lignes). J'ai vérifié la syntaxe avec `node -c` sans lancer le script. J'ai lu `lib/empreinte-base.js`, `lib/bookings-snapshot-status.js`, `lib/cleaning/sync-menages-entite.js`, `lib/cleaning/assign.js`, `lib/cleaning/relance-validation.js`, `lib/cron-overbooking.js`, `api/cron.js`, `docs/STAGING.md` et les migrations des tables utilisées pour vérifier les contrats.
>
> **Réponses courtes**
> 1. **Staging et secrets.** Le script ne peut pas écrire ailleurs que sur staging : `nomDeLaBase(URL)` refuse toute autre base avant de créer le client. L'adresse du cron est écrite en dur (`hotesmart-staging.vercel.app`). Aucun secret ne s'affiche : `CRON_SECRET` n'apparaît que par sa longueur, la clé de service n'est jamais imprimée, et ni `pwa_token` ni `public_tokens` ne sont lus. Seul un durcissement mineur reste à faire (constat 7).
> 2. **Forme du séjour.** Elle convient à `synchroniserMenages` : dates `YYYY-MM-DD` dans la fenêtre J-30 à J+180, statut canonique, `property_id` texte égal à `provider_property_id`, `user_id` égal au compte. L'annulation et le rétablissement sont bien vus : un séjour `cancelled` sort des réservations vivantes et son ménage est annulé ; un séjour revenu à `confirmed` ressuscite le ménage, efface le « Vu » et envoie l'avis `retour`. Une condition n'est pas vérifiée par le script : que le bien existe et ne soit pas archivé (constat 1).
> 3. **`--nettoyer`.** Il reste dans son périmètre (compte de Berthe, préfixe `RECETTE-PWA3-`), mais il est fragile et laisse des restes (constat 5).
> 4. **Colonnes.** Toutes les colonnes utilisées existent. Les défauts de logique sont listés ci-dessous.
>
> **Constats**
>
> 1. **MAJEUR — `scripts/recette-pwa-lot3.js:74-77`, puis 140 et 145** — la lecture du bien ne vérifie ni l'erreur, ni l'absence de résultat, ni l'archivage (`archive_le`). Si `bien` est vide, le séjour est créé quand même avec `provider: 'channex'`. Or `synchroniserMenages` ignore tout séjour dont le bien n'est pas dans `properties` (avec `provider_property_id` non nul), ou dont le bien est archivé. Scénario : la liaison de Berthe pointe vers un identifiant sans bien, ou vers un bien archivé. Le script affiche « Le ménage naîtra au prochain --cron », chaque `--cron` rend « ménages créés : 0 », et la recette conclut à tort que le serveur est en panne. De même, `liaison.user_id` n'est ni lu ni comparé au compte : s'ils diffèrent, le ménage naît sans prestataire. Correctif : dans `berthe()`, lire aussi `user_id` de la liaison, ainsi que `provider_property_id` et `archive_le` du bien. Arrêter avec un `echec(...)` si l'erreur est posée, si le bien est absent, s'il est archivé, ou si `liaison.user_id !== p.account_user_id`.
> 2. **MAJEUR — `scripts/recette-pwa-lot3.js:99` et `:113`** — l'état ne lit que `offered_to`. Or le serveur n'écrit plus jamais cette colonne (`colonnesAssignation` la met à `null`) : la proposition vit dans `proposee_a`. Scénario : `requires_ack` vaut `true` par défaut, donc c'est le cas le plus probable. Le ménage s'affiche « ménage offered · porté par — · pas vu », sans « proposé à Berthe » ni échéance. La recette ne peut pas confirmer la proposition qu'elle teste. Correctif : remplacer `m.offered_to` par la liste `proposee_a` (ou `offered_to` en repli, comme `proposeesDe`), et l'ajouter à `ids` pour retrouver les prénoms. Afficher `offer_expires_at` dès que cette liste n'est pas vide.
> 3. **MINEUR — `scripts/recette-pwa-lot3.js:134`** — `Number(null)` vaut 0. Si la valeur manque, le séjour part aujourd'hui sans aucun message (mesuré : `--sejour` seul donne `0 true`). Scénario : `--sejour 3`, avec un espace, ou `--sejour=` vide, crée un départ aujourd'hui au lieu de J+3, et déclenche la relance du jour même. Correctif : exiger une valeur explicite : `const brut = val('sejour'); if (brut == null || !/^\d+$/.test(brut)) echec(...)`.
> 4. **MINEUR — `scripts/recette-pwa-lot3.js:138-143`** — rien ne vérifie le chevauchement avec un séjour confirmé du même bien. Scénario : lancer `--sejour=3` deux fois (à des minutes différentes), ou tomber sur une réservation existante du bien. La sonde de surréservation du cron lève alors une alarme qui relance le fondateur à chaque passage, jusqu'à un nouveau `--cron` après nettoyage. Deux ménages naissent aussi le même jour. Correctif : avant l'insertion, lire les séjours `confirmed` du bien dont l'arrivée est avant le départ et le départ après l'arrivée. S'il y en a un, arrêter, ou proposer `--annuler` d'abord.
> 5. **MINEUR — `scripts/recette-pwa-lot3.js:130` et `:155-160`** — `--nettoyer` passe d'abord par `berthe()`, qui exige exactement un bien actif confié à Berthe. Scénario : si la recette lui retire son bien ou lui en confie un second, le nettoyage refuse de tourner et les séjours et ménages de recette restent en base. Aucun décompte des lignes supprimées ni restantes : le script annonce « retirés » même si rien n'a été supprimé — le constat déjà corrigé dans `recette-avis-staging.js`. Restes possibles après nettoyage : `menage_done` si « Ménage fait » a été cliqué ; le marqueur hôte `menage_sans_personne` dans `message_sent_log` (une fois par bien et par jour) : un deuxième passage le même jour sur le même bien ne préviendra plus l'hôte ; l'alarme de surréservation, qui ne se ferme qu'au cron suivant. Correctif : pour `--nettoyer`, ne demander que le profil (son `account_user_id`), pas la liaison ; supprimer avec `.select('id')` et afficher les nombres ; ajouter `menage_done` au nettoyage ; recompter ce qui reste ; dire qu'il faut lancer un `--cron` après le nettoyage.
> 6. **MINEUR — `scripts/recette-pwa-lot3.js:112`** — le script affiche « vu le … » dès que `vu_le` est posé, sans vérifier `vu_par === provider_id`. La règle gravée dit qu'une validation ne vaut que pour la personne qui l'a posée. Scénario : le ménage change de mains. L'état affiche « vu » alors que la nouvelle porteuse n'a rien lu. Correctif : `const vu = m.vu_le && String(m.vu_par) === String(m.provider_id)`.
> 7. **MINEUR — `scripts/recette-pwa-lot3.js:167` et `:171`** — `fetch` suit les redirections par défaut, avec l'en-tête `Authorization`. Les versions récentes de Node le retirent quand la redirection change de domaine, mais ce n'est pas garanti partout. Par ailleurs, un 401 peut venir d'une protection du déploiement Vercel (page HTML) et non du cron, et le message dit alors à tort « CRON_SECRET refusé ». Correctif : ajouter `redirect: 'error'`. N'attribuer le 401 au secret que si le corps JSON vaut `{ error: 'Non autorisé' }`.
> 8. **MINEUR — `scripts/recette-pwa-lot3.js:173-175`** — certaines erreurs du cron n'ont pas de `context` (surréservation : `etape` ; `{ user_id, error }` ; `{ property_id, error }`). Elles s'impriment « undefined ». Et `relancesValidation` n'est pas posé avant 9 h à Paris (retour anticipé), donc « relances « Vu » : 0 » ne distingue pas « reportée » de « aucune ». Correctif : utiliser `e.context || e.etape || 'sans contexte'`, et afficher « non lancée (avant 9 h) » quand le champ est absent.
> 9. **MINEUR — `scripts/recette-pwa-lot3.js:85-98`** — les lectures de `etat()` ignorent leur `error`. Scénario : si la migration `2026-11-17-push-abonnements-prestataires` n'est pas appliquée sur staging, le script affiche « Téléphones abonnés : 0 » au lieu de signaler la table absente. Une erreur sur `bookings_snapshot` devient « Aucun séjour de recette. » Correctif : déstructurer `error` et appeler `echec(...)` sur chacune de ces lectures.
> 10. **MINEUR — `scripts/recette-pwa-lot3.js:133-176`** — les actions sont exclusives (enchaînement de `else if`), sans le dire. Avec `--sejour=3 --cron`, le cron est ignoré en silence. De plus : deux `--sejour` dans la même minute entrent en conflit sur l'unicité `(user_id, booking_id)` (l'échec est clair) ; avec `requires_ack`, un départ au-delà de J+7 ne reçoit sa proposition qu'à l'approche du départ (`JOURS_PROPOSITION = 7`), donc aucune notification n'arrive pendant la recette. Correctif : refuser plus d'une action à la fois ; ajouter les secondes au suffixe ; prévenir quand `n > 7` et que la liaison est « à confirmer ».
> 11. **MINEUR — `scripts/recette-pwa-lot3.js:5`** — l'en-tête cite `docs/specs/spec-pwa-lot3-prestataires.md §11`. Ce fichier n'existe pas dans cet arbre (`git ls-files` ne le connaît pas), alors que `docs/kb/pwa.md §13` le cite aussi. Correctif : pousser la spec sur la branche, ou corriger la référence.
>
> Note hors constat : `--cron` lance un passage COMPLET du cron de staging, pour tous les comptes, comme le prescrit `docs/STAGING.md §7`. Les alarmes au fondateur et les notifications des autres comptes de staging partent aussi.

### 13.18 Suites données à la review du script de recette (25 novembre 2026)

Aucun constat de sécurité : correction sans nouvelle review.

1. **Bien non vérifié** — `berthe()` lit le bien par compte ET clé, refuse
   s'il n'y en a pas exactement un, s'il est archivé (`archive_le`), ou si la
   liaison appartient à un autre compte.
2. **La proposition lue dans `offered_to`** — l'état lit `proposee_a` (repli
   `offered_to`, même règle que `proposeesDe`) et affiche les prénoms et
   l'échéance.
3. **`--sejour` sans valeur partait aujourd'hui** — la valeur est exigée
   (`--sejour=N`, 0 à 60), vérifiée avant toute lecture.
4. **Chevauchement** — refusé s'il existe un séjour confirmé du bien sur ces
   dates.
5. **Nettoyage** — ne demande que le profil, retire aussi `menage_done`,
   compte ce qu'il retire, recompte ce qui reste, et rappelle le `--cron` qui
   referme une alarme de surréservation. Le marqueur hôte `menage_sans_personne`
   n'est pas retiré : il ne joue que sur la notification de l'HÔTE, hors
   périmètre de cette recette.
6. **« vu »** — seulement si `vu_par` est la porteuse.
7. **Redirection et 401** — `redirect: 'error'` ; un 401 n'est attribué au
   secret que si le corps est celui du cron.
8. **Bilan du cron** — contexte de repli (`etape`, sinon « sans contexte ») ;
   relances « non lancées (avant 9 h à Paris) » quand le champ manque.
9. **Lectures muettes** — chaque lecture de l'état arrête sur son erreur.
10. **Actions** — une seule à la fois ; suffixe à la seconde ; avertissement
    au-delà de 7 jours quand le bien est « à confirmer ».
11. **Référence de la spec** — l'en-tête dit qu'elle vit sur `pwa-lot-3-spec`.

### 13.19 Recette du 29 novembre 2026 (staging, Samsung de Thierry, Berthe Recette)

Gestes de l'hôte joués par Claude dans le Chrome de Thierry (sa demande),
script `--annuler` / `--retablir` / `--cron` par Thierry :

| pièce | résultat |
|---|---|
| « Proposer » de l'hôte → « Ménage à confirmer » | **reçu** |
| « Retirer la proposition » → « ne vous est plus confié » | **reçu** (un premier essai, 22 h 27, envoyé et accepté par le service — `dernier_envoi_le` posé — n'a rien montré : le téléphone était en « Ne pas déranger ») |
| « Assigner » → « Nouveau ménage » | **reçu** |
| réservation annulée + cron → « annulé » | **reçu** |
| réservation rétablie + cron → « de nouveau prévu » (Q47) | ❌ **rien** : le ménage est revenu `orphaned`, sans porteuse |
| proposition du moteur à la création (départ dans 3 jours) | ❌ **rien** : voir plus bas |

**Défaut du retour (corrigé sur la branche, go de Thierry du 29 novembre).**
« Assigner » pose `assigned_by = 'manual'`, et la résurrection d'un ménage
verrouillé vidait `provider_id` : un ménage confié à la main revenait sans
personne, et sa porteuse — prévenue de l'annulation — n'apprenait jamais son
retour. Un test du lot 3 FIGEAIT ce comportement (« verrouillé : revient sans
personne ») : REVIEW.md règle 17. Correctif : le verrou garde sa porteuse.

**Silence à la création (question Q52 posée à Thierry, en attente).** Un
ménage créé à moins de 7 jours du départ naît DÉJÀ proposé (ou attribué) par
`colonnesAssignation`, et aucun avis ne part à la création — ni SMS avant le
lot 3, ni notification depuis. `poserPropositionsDues` ne le reprend pas : il
est déjà proposé. Seuls les départs à plus de 7 jours sont annoncés, à leur
entrée dans la fenêtre. Le cas silencieux est donc la réservation de dernière
minute, celle où l'avis compte le plus.

**Hors lot, à router (moteur des prestataires).** Le ménage de test du
28 novembre, passé, a été re-proposé à « Carla » le 29 au soir, avec une
échéance après son départ : l'escalade d'une proposition expirée ne vérifie
pas que le ménage est encore à venir.

**Staging.** Le premier passage complet du cron a dépassé sa minute (504) ;
les suivants : 35 s, puis 6 s. `CRON_SECRET` de staging était illisible
(variable « sensible ») et absente du `.env.staging` de Thierry : une valeur
NEUVE a été posée pour staging seul (écrite dans le fichier et dans Vercel
sans affichage, staging redéployé).

### 13.20 Trace de la review du correctif du retour (29 novembre 2026)

Sous-agent, arbre `/home/claude/hs-l3`, branche `pwa-lot-3-prestataires`,
HEAD `ea64d34e11171eb4f0becd234c63177aff261600`, diff non commité
(`lib/cleaning/sync-menages-entite.js`, `tests/cleaning-sync-menages-entite.test.js`).
Rapport tel quel :

> **Arbre lu :** `/home/claude/hs-l3`, branche `pwa-lot-3-prestataires`, HEAD `ea64d34e11171eb4f0becd234c63177aff261600`. Je n'ai relu que le diff non commité, soit `lib/cleaning/sync-menages-entite.js` et `tests/cleaning-sync-menages-entite.test.js`. Pour la contre-épreuve, j'ai copié l'arbre hors du worktree, dans `/tmp`, puis supprimé la copie. Le worktree n'a pas bougé.
>
> **Mesures :** fichier de test sur l'arbre corrigé : 105 verts, 0 rouge ; même résultat avec l'horloge décalée à J+4, J+30, J+60 et J+200 ; code de HEAD avec les nouveaux tests : 1 rouge, le nouveau test, et lui seul — il rougit donc bien contre le code d'avant ; suites voisines (prise, offre, réassignation, notifications, archivage) : 196 verts, 0 rouge.
>
> **1. MINEUR — `lib/cleaning/sync-menages-entite.js:582-586` : une porteuse désactivée pendant l'annulation récupère le ménage sans le savoir, et l'hôte n'est pas alerté.** La branche reprend `m.provider_id` sans vérifier que la personne est encore active. Or la désactivation (`api/membres.js:509-518`, `basculerActivite`) passe `profiles.active` à false et supprime son lien, mais ne touche aucune ligne `menages`. Scénario : l'hôte confie à la main le ménage à Berthe ; le voyageur décale son départ, le ménage est annulé, Berthe reçoit « annulé » ; l'hôte désactive Berthe ; le voyageur revient sur sa date : le ménage est ressuscité avec `provider_id = Berthe`, statut `accepted` ; l'avis « de nouveau prévu » ne part pas (`profilNotifiable` rend `null` quand `active === false`, `lib/cleaning/notifier-prestataire.js:89`) ; côté hôte, aucune alerte (pas de « non assigné » puisque quelqu'un porte le ménage, `shared/menages-a-traiter.js:234` ; pas de « pas vu », sans lien il n'y a pas d'alerte, `:204-211`). Effet : le logement n'est couvert par personne, sans aucun signal. Avant le correctif, ce même cas revenait `orphaned`, donc « non assigné » chez l'hôte : c'est une régression, étroite mais réelle. Correctif proposé : avant la boucle, une seule lecture groupée de `profiles` (id, active) filtrée par `.in('id', porteuses)`, `account_user_id` et `access_mode = 'lien'` ; porteuse absente ou inactive → branche sans porteuse (`provider_id` null, `orphaned`, `accepted_at` null, motif « porteuse désactivée depuis l'annulation ») ; panne de cette lecture → on ne ressuscite pas ces lignes à ce cycle, elles restent `cancelled`, le compte va dans `results.errors` ; côté tests, une option `profils` au double, le nouveau test déclarant NOUVELLE active.
>
> **2. MINEUR — `lib/cleaning/sync-menages-entite.js:2` (« DOC : docs/kb/menage.md (modif = MEME COMMIT) ») et `:579-587` : la base de connaissance n'est pas mise à jour dans le même commit.** `docs/kb/menage.md:1229-1231` dit encore « Un ménage verrouillé revient sans personne : rien à prévenir » — maintenant faux. Les tableaux en `:2146` et `:2315` disent « résurrection → `orphaned` » : écrire « `accepted` chez sa porteuse s'il y en a une, `orphaned` sinon ». Le commentaire de `api/menages-public.js:936-937` est périmé de la même façon. Correctif : mettre ces trois endroits à jour dans le commit du correctif.
>
> **3. MINEUR — `tests/cleaning-sync-menages-entite.test.js:581-594` : le `accepted_at: null` de la branche sans porteuse (`sync:586`) n'est vérifié par aucun test.** Mesure : clé supprimée dans une copie, le fichier reste à 105 verts. Quand ça compte : une ligne annulée dont la porteuse a été supprimée — la clé étrangère est en `ON DELETE SET NULL` (`migrations/0000-schema-initial.sql:4149`), `provider_id` passe à null mais `accepted_at` garde l'ancienne date ; sans la clé, la ligne reviendrait `orphaned` avec une date de prise, et la fiche afficherait « pris le … » (`api/garde.js:541`). Correctif : dans ce test, donner à `ANNULE_VU` un `accepted_at` et vérifier `majVerrou.accepted_at === null`.
>
> **Réponses aux questions.** (1) Tous les chemins qui écrivent `assigned_by = 'manual'` avec une porteuse — « Assigner » ou d'office posée à la main (`api/menages.js:1242`), « Prendre » depuis l'appli prestataire (`api/menages-public.js:1988-2001`), acceptation d'une proposition sur une ligne déjà `manual` (`:1349`), refus avec relève par la porteuse d'office (`:1477-1479`), « Retirer la proposition » — : « revenir à elle » est juste partout, sauf pour une porteuse désactivée (constat 1). Refus sans relève, retrait par l'appli prestataire, « Personne » : `provider_id` null, branche sans porteuse, juste. Porteuse avec une proposition en cours vers B : la proposition tombe (`SANS_OFFRE`), acceptable. Porteuse supprimée : clé étrangère `SET NULL`, donc `orphaned`, juste. Porteuse déliée du bien entre-temps : même état qu'une ligne vivante, pas un défaut du diff (« Assigner » vise légitimement une personne sans liaison, `api/menages.js:1217-1222`). (2) Aucune contrainte de la table ne refuse la ligne écrite (`menages_accepted_a_un_porteur`, `menages_proposee_pas_a_soi`, `menages_offre_datee`, `menages_offre_pas_a_soi`, `menages_proposee_non_vide` satisfaites ; déclencheur `menages_offered_to_vers_liste` cohérent ; aucune contrainte sur `accepted_at`) ; `accepted` est le bon statut. (3) Omettre `accepted_at` est correct : l'annulation n'écrit que `status` et `updated_at` (`sync:670-671`), la ligne garde l'instant réel de la prise ; le compteur « acceptés depuis 7 jours » de l'accueil (`api/ecran/aujourdhui.js:988`) ne recompte pas le ménage. (4) Le nouveau test prouve le comportement (porteuse ≠ personne de garde, verrou et motif conservés, `accepted_at` non réécrit, « Vu » effacé, « de nouveau prévu » et pas « Nouveau ménage ») ; le test modifié change d'objet comme voulu et garde l'essentiel ; il manque la vérification de `accepted_at` (constat 3).
>
> **Hors du diff, à signaler à la session concernée.** Dans `api/menages-public.js`, la branche finale du refus (`:1467-1494`) n'a pas de `.neq('status', 'cancelled')`, contrairement à l'acceptation (`:1373`) et au reste du tour (`:1444`). Une appli restée ouverte peut donc refuser sur un ménage annulé et repasser la ligne en `accepted` avec la porteuse d'office, ou en `orphaned` avec le verrou. Le cycle suivant la ré-annule, et la nouvelle porteuse reçoit un « annulé » pour un ménage qu'on ne lui avait pas annoncé.

### 13.21 Suites données à la review du correctif du retour (29 novembre 2026)

Aucun constat de sécurité : correction sans nouvelle review.

1. **Porteuse désactivée** — une lecture groupée de `profiles` (id, compte,
   `active`, `access_mode = 'lien'`) avant la boucle ; une porteuse inactive
   ou absente fait revenir le ménage `orphaned`, verrou gardé, motif « Porteuse
   desactivee depuis l'annulation. » ; une panne de cette lecture laisse ces
   lignes annulées (reprises au cycle suivant) et s'inscrit dans
   `results.errors` (`sync_menages_entite_porteuses`). Deux tests.
2. **Documentation** — `docs/kb/menage.md` (Q47 et les deux tableaux des
   écrivains du verrou) et le commentaire de `api/menages-public.js` disent la
   règle nouvelle.
3. **`accepted_at` sans porteuse** — vérifié à `null` dans le test du
   verrouillé sans porteuse.

Contre-épreuve : les trois tests neufs rougissent contre `ea64d34e`.
Le constat « hors diff » (refus sur un ménage annulé, `api/menages-public.js`)
est routé avec ceux du moteur, §13.19.

### 13.22 Q52 : un ménage qui naît près du départ prévient (29 novembre 2026)

Décision de Thierry (« oui », puis go) sur le constat du §13.19. Dans
`synchroniserMenages`, après l'insertion réussie, chaque ménage CRÉÉ dans la
fenêtre de proposition (`dansLaFenetreDeProposition`, J-1 à J+7) ET à venir
(`aVenir`) pousse dans la file des avis du cycle : `nouveau` à sa porteuse
d'office, `proposition` (avec `expireLe` = `offer_expires_at`) à chaque
sollicitée. (Version de la review : voir §13.24 — trois chemins, pas de
« Nouveau ménage » à côté d'un tour ni quand la relance « Vu » du passage s'en
charge, et une proposition non annoncée est retirée plutôt que perdue.) La
relecture des lignes créées porte désormais `offer_expires_at`.
Spec : Q47 bis et Q52 ajoutées à la table des décisions (`pwa-lot-3-spec`,
`a2c416f3`). Guide : la section 11 annonçait déjà « attribué » et « proposé ».
Tests : deux tests qui comptent (rouges contre `530ffd89`) et une garde des
cas muets (départ lointain, passé, création refusée).

### 13.23 Trace de la review de Q52 (29 novembre 2026)

Sous-agent, arbre `/home/claude/hs-l3`, branche `pwa-lot-3-prestataires`,
HEAD `530ffd89b930117670e8aee12ea7dd20861bd0ae`, diff non commité
(`lib/cleaning/sync-menages-entite.js`, `tests/cleaning-sync-menages-entite.test.js`,
`docs/kb/menage.md`, `docs/kb/pwa.md`). Rapport tel quel :

> Arbre lu : `/home/claude/hs-l3`, branche `pwa-lot-3-prestataires`, HEAD `530ffd89b930117670e8aee12ea7dd20861bd0ae`. J'ai relu le diff non commité : `lib/cleaning/sync-menages-entite.js`, `tests/cleaning-sync-menages-entite.test.js`, `docs/kb/menage.md` et `docs/kb/pwa.md`. Pour vérifier les contrats, j'ai lu sans sortir de cet arbre `api/cron.js`, `api/menages-public.js`, `lib/cleaning/{assign,notifier-prestataire,relance-validation,menage-perdants}.js` et la version 2.102.1 de postgrest-js dans `node_modules`. Tests lancés : le fichier du lot passe à 110/110. Les six fichiers voisins (`cleaning-notifier`, `notifications-menages`, `pwa-prendre-menage`, `logement-archive`, `migration-purge-futur`, `pas-de-jetables`) passent à 148/148. `git status` est identique avant et après.
>
> **1. MAJEUR — Deux SMS dans le même cycle avec `relancerValidations`, pour un ménage d'aujourd'hui ou de demain** — `lib/cleaning/sync-menages-entite.js:564`. Dans le même appel du cron, `sync_menages` (`api/cron.js:511`) tourne avant `relance_validation` (`api/cron.js:568`). À partir de 9 h de Paris, la relance prend tout ménage `accepted`, avec une porteuse, dont le départ est aujourd'hui ou demain et dont le marqueur du jour est vide (`relance-validation.js:80`, `106-111`). Un ménage qui naît d'office ce jour-là remplit toutes ces conditions. Q52 envoie `notifierAssignation`, puis la relance envoie `notifierValidationAttendue` quelques secondes plus tard. Pour J0 et J+1, `estUrgent` force le SMS même si la notification est arrivée (`notifier-prestataire.js:158-171`). Scénario : une réservation tombe à 15 h pour un départ demain, Régina porte d'office ; elle reçoit « Nouveau menage vous est attribue : … », puis « Un menage vous a ete attribue le … Ouvrez votre page et touchez Vu. » — 2 SMS sur la clé Brevo de l'hôte, 2 e-mails, et une notification qui sonne deux fois (même `tag`) ; c'est justement le cas de dernière minute que Q52 vise ; avant 9 h, les deux SMS arrivent à environ deux heures d'écart. Correctif : ne pas pousser `nouveau` quand la relance de ce cycle s'en charge : départ ≤ demain (jour de Paris) et heure de Paris ≥ `HEURE_DE_RELANCE`, exporté par `relance-validation.js` ; calculer le jour avec `jourDeParis` (`menage-perdants.js`), pas `estUrgent` (les tests remplacent `notifier-prestataire` par un double qui ne l'exporte pas). Que faire avant 9 h est un choix produit pour Thierry. Ajouter un test.
>
> **2. MAJEUR — Un avis « proposition » non envoyé n'est jamais rattrapé, et la proposition expire comme si la personne n'avait pas répondu** — `lib/cleaning/sync-menages-entite.js:563-565` et `762-781`. La proposition est écrite à l'upsert (l.538), avant qu'on sache si l'avis passera sous le plafond. Ce qui empêche l'envoi : le plafond de 30, les 15 s, ou une fonction tuée entre l'upsert et la boucle (60 s, et le dispatch passe après). Rien ne rattrape ensuite : `poserNouveauxTours` saute le ménage (`.is('proposee_a', null)`, l.1062) ; `elargirToursEnCours` ne prévient que les `nouvelles` (l.1335) ; le ménage n'est jamais recréé. À l'échéance, une ligne `expired` est écrite par personne (l.904) ; `chargerRefus` la compte comme un refus (`assign.js:219-221`) ; la personne est exclue de ce ménage ; sans porteuse, le ménage passe `orphaned` et l'hôte reçoit l'alerte « proposition expirée ». `elargirToursEnCours` applique la règle inverse, exprès (l.1305-1308 : « LE PLAFOND AVANT D'ECRIRE »). Le commentaire des l.749-750 (« au cycle suivant, le ménage est déjà annulé ou revenu ») ne vaut pas pour un ménage qui vient de naître. Scénario : activation d'une conciergerie de 8 biens, environ 3 départs par bien entre J0 et J+7, une porteuse et un tour d'une personne : environ 48 avis ; 30 partent, 18 sont coupés — les plus lointains (J+5 à J+7), donc des propositions à 48 h ; 48 h plus tard, elles expirent, les personnes sollicitées sont exclues, et l'hôte reçoit une vague d'alertes « sans personne » ; `results.errors` dit seulement « 18 avis (ne, annule ou revenu) non envoyes ». Correctif, option a : pour chaque avis `proposition` non tenté, retirer la proposition sous condition (`SANS_OFFRE`, plus `status: 'unassigned'` s'il n'y a pas de porteuse, `.contains/.containedBy('proposee_a', tour)`) ; `poserPropositionsDues` la reposera alors et préviendra au cycle suivant, avec une échéance neuve. Option b : un marqueur persistant « avis de naissance dû » (migration), qui seul couvre aussi le cas de la fonction tuée. Dans les deux cas, détailler par type les avis coupés dans le message d'erreur.
>
> **3. MAJEUR — Le même trou reste ouvert sur les deux autres chemins qui posent une proposition dans la fenêtre** — `lib/cleaning/sync-menages-entite.js:641-647` (résurrection) et `664-683` (rattrapage). `colonnesAssignation` (l.149-150 : « pour les trois chemins ») pose `proposee_a` dans la fenêtre à la création, à la résurrection et au rattrapage ; Q52 ne couvre que la création. Au rattrapage : aucun avis ; à la résurrection : un avis à `colonnes.provider_id` seulement ; dans les deux cas, `poserNouveauxTours` saute ensuite le ménage. Scénario A : l'hôte branche son PMS, puis lie Lena (à confirmer, tous les jours) ; les ménages créés avant la liaison ont `assigned_by: null` (`AUCUNE_CANDIDATE`), donc `poserNouveauxTours` (`.eq('assigned_by', 'auto')`) ne les verra jamais ; le seul chemin est le rattrapage, qui propose à Lena le ménage de J+3 sans rien lui dire ; la proposition expire, Lena est exclue, l'hôte est alerté. Scénario B : un ménage est proposé à Lena, la réservation disparaît (Lena reçoit « annulé »), puis revient ; le ménage est ressuscité et reproposé à Lena sans aucun avis : elle le croit annulé. Correctif : pousser `proposition` sur ces deux chemins, et `nouveau` pour une porteuse d'office au rattrapage, sous la règle du constat 1 ; porter l'échéance dans l'entrée de file (`{ type, m, qui, expireLe: colonnes.offer_expires_at }`) — la l.771 lit `m.offer_expires_at`, qui sur ces chemins est la ligne `existant` d'avant l'écriture : échéance périmée ou nulle. Si le périmètre de Q52 est volontairement limité à la naissance, le dire dans la KB et le faire trancher par Thierry.
>
> **4. MINEUR — Deux écarts avec la pose différée** — `lib/cleaning/sync-menages-entite.js:563-565`. (a) Ménage né porté d'office ET proposé : la porteuse reçoit « Nouveau menage vous est attribue » alors qu'une autre personne est sollicitée ; si celle-ci accepte, `api/menages-public.js:1355` transfère le ménage sans aucun avis à l'ancienne porteuse ; le même ménage, quand il entre dans la fenêtre par la pose différée, ne prévient que la sollicitée (l.1183-1196). Correctif : pas de `nouveau` quand `proposeesDe(m).length` est non vide, sinon faire trancher par Thierry (`pwa.md:3163` présente le double avis comme acquis). (b) Ménage de la veille (J-1) : la fenêtre de proposition inclut J-1, et le moteur y pose une proposition à une heure d'échéance ; Q52 la tait (`aVenir`), alors que `poserNouveauxTours` notifie à J-1 (l.1053). À aligner ou à documenter.
>
> **5. MINEUR — Ordre de la file et message d'erreur** — `lib/cleaning/sync-menages-entite.js:753`, `779`. Le tri se fait par date seule et il est stable ; à date égale, les avis de naissance (poussés en premier, l.563) passent devant les annulations (l.739) ; comme Q52 se limite à J0..J+7, c'est acceptable, mais à date égale une annulation mérite de passer d'abord — départage proposé : annulation, puis proposition, puis retour, puis nouveau. Le message : le compte est juste, mais il affiche toujours `BUDGET_AVIS_MS / 1000` même quand `opts.budgetAvisMs` le remplace (défaut antérieur au diff), et il ne détaille pas les avis coupés par type.
>
> **6. MINEUR — Les tests ne gardent pas la colonne ajoutée et ne modélisent pas le conflit** — `tests/cleaning-sync-menages-entite.test.js:91`, `128-137`, `554-596`. `select: () => …` ignore la liste des colonnes : si on retire `offer_expires_at` du select de la l.538, le test de la l.566 reste vert, alors qu'en production « Répondez avant » disparaîtrait ; correctif : `select: (cols) => repUpsert(rows, cols)` avec une projection. Le double rend toutes les lignes passées et ne modélise jamais `DO NOTHING` : ajouter un test où `repUpsert` ne rend qu'une partie des lignes. Cas manquants : ménage porté d'office ET proposé ; avis de naissance mêlés à des annulations sous le plafond (ordre et message) ; doublon avec la relance (constat 1) ; `proposition` à J-1 (4b). Prouvé : `nouveau`, `proposition` avec son échéance, et le silence pour un départ lointain, un départ passé et une création refusée.
>
> **7. MINEUR — Documentation contradictoire** — `docs/kb/menage.md:1217-1219`, `1242`, `1253-1258` ; `docs/kb/pwa.md:3156-3170`. `menage.md:1217-1219` dit encore « sans avis quand il est créé d'office : le moteur ne prévient pas des ménages qu'il crée » — faux désormais dans la fenêtre ; même chose dans le commentaire de `notifier-prestataire.js:297-302` (hors diff, à corriger dans le même commit). `menage.md:1242` : « un départ lointain reste annoncé à son entrée dans la fenêtre » — vrai pour une proposition, faux pour une porteuse d'office (elle n'a que la relance de la veille). `menage.md:1253-1258` dit encore « (annulé, revenu) » et « perdu (au cycle suivant…) ». `pwa.md` §13.22 : « ce qui dépasse est compté dans `results.errors` » — exact, mais incomplet (constat 2).
>
> **Vérifié et sans défaut.** L'upsert : postgrest-js 2.102.1 envoie `Prefer: resolution=ignore-duplicates` (`node_modules/@supabase/postgrest-js/dist/index.cjs:4206`) ; la requête devient `INSERT … ON CONFLICT (user_id, property_id, booking_id, departure_date) DO NOTHING RETURNING` : seules les lignes réellement insérées reviennent — aucun second avis pour deux cycles concurrents, un archivage en parallèle (`lib/logement/archive.js:142`), une lecture des ménages existants tronquée à 2000 ; si une autre contrainte est violée, tout le lot échoue et aucun avis ne part. Les autres chemins : `poserNouveauxTours` ne reprend pas un ménage né proposé ; `elargirToursEnCours` peut élargir un tour né proposé sans reprévenir la première sollicitée ; un départ déplacé donne « annulé » sur l'ancienne date et « Nouveau ménage » sur la nouvelle. Le plafond : la file reste à 30 tentatives par cycle pour toute la plateforme, partagées avec « annulé » et « revenu » ; à l'activation, le nombre d'avis est, pour chaque départ entre J0 et J+7, la porteuse s'il y en a une plus le nombre de personnes du tour.

### 13.24 Suites données à la review de Q52 (29 novembre 2026)

Aucun constat de sécurité : correction sans nouvelle review (règle « une
review par commit »). Une fonction `annoncer(m, colonnes)` sert les TROIS
chemins qui posent une assignation dans la fenêtre.

1. **Double SMS avec la relance** — pas de « Nouveau ménage » quand la relance
   « Vu » du même passage s'en charge (départ aujourd'hui ou demain, heure de
   Paris ≥ `HEURE_DE_RELANCE`). Avant 9 h, l'avis part, comme pour un
   « Assigner » de l'hôte : même comportement qu'aujourd'hui, pas une décision
   nouvelle. Trouvé par son test : l'heure lue par `format` en `fr-FR` valait
   « 10 h », donc `NaN` — lue par `formatToParts`.
2. **Proposition non annoncée** — option a : retirée sous condition du tour
   exact (`contains` + `containedBy`, `neq cancelled`), statut `accepted` ou
   `unassigned`, seulement si aucune personne du tour n'a été tentée ; la pose
   différée la repose avec son avis. `bilan.propositions_retirees`. La
   fonction tuée entre l'écriture et l'envoi reste non couverte (option b,
   marqueur persistant : non retenue, elle demande une migration).
3. **Résurrection et rattrapage** — annoncés ; l'échéance est celle de la
   ligne ÉCRITE, portée par l'entrée de file (`expireLe`).
4. **(a)** pas de « Nouveau ménage » à côté d'un tour ; **(b)** une
   proposition à J-1 s'annonce (fenêtre seule), une attribution exige un
   ménage à venir.
5. **Ordre** — à date égale : annulation, proposition, retour, attribution ;
   le message dit la durée APPLIQUÉE et détaille les coupes par type.
6. **Tests** — le double projette sur les colonnes du `select`, ne rend que
   les lignes insérées (`conflits`), et trace l'ordre des avis ; neuf tests
   neufs, dix rouges contre `530ffd89`.
7. **Documentation** — `docs/kb/menage.md` (annulé, né ou repris, plafond) et
   le commentaire de `notifierAnnulation`.

### 13.25 Recette close (30 novembre - 1er décembre 2026, staging `644e7ba2`)

Après le merge des correctifs (`710f2b31` dans staging à
`644e7ba27e3da8986db2abe7993db0573cd11d31`), rejoué avec Thierry :

| pièce | résultat |
|---|---|
| « Assigner » (hôte) → « Nouveau ménage » | reçu |
| réservation annulée + cron → « annulé » | envoyé (13 h 39) |
| réservation rétablie + cron → ménage **revenu chez Berthe** (`accepted`) + « de nouveau prévu » | **reçu — correctif du retour validé** |
| séjour à J+3 + cron → ménage **né proposé** à Berthe et Anna + « Ménage à confirmer » à la création (Q52) | **envoyé à la création** (14 h 09, `dernier_envoi_le`) |
| cron après 9 h, ménage du lendemain porté et pas vu → relance « Vu » | **reçue**, ménage marqué « relancé (veille) » |
| « Nouveau lien » de Berthe → abonnement purgé par le déclencheur | fiche : « N'a pas activé les notifications sur son téléphone. », script : 0 téléphone |
| nettoyage (`--nettoyer` + `--cron`) | 3 ménages et 3 séjours retirés, 0 restant |

Avec le §13.19 : abonnement, fiche de l'hôte, « Proposer », « Retirer la
proposition », annulation — **toutes les pièces de la spec §11 jouées sur
Android**. Non joué : l'iPhone installé (pas d'iPhone à la recette).

**Reste ouvert, à trancher par Thierry** : le texte « bloquées » de la page
prestataire (`texteNotifBloquees`, `apps/menages/public.html`) ne cite que le
réglage du SITE dans Chrome ; le jour de la recette, c'était le réglage du
TÉLÉPHONE pour Chrome (Paramètres → Applications → Chrome → Notifications).
Fichier sous `apps/` : son accord requis.

### 13.26 Texte « bloquées » de la page prestataire (1er décembre 2026)

**Décision de Thierry (1er décembre 2026)** : corriger AVANT la mise en
production. Le texte des Android (`android`, `android-autre`) cite désormais,
après le réglage du site dans le navigateur, le réglage du TÉLÉPHONE pour le
navigateur (Paramètres → Applications → Chrome → Notifications). iPhone et
ordinateur inchangés. Test : `tests/pwa-presta-notifications-dom.test.js`
(« bloquées sur Android : le chemin du navigateur PUIS celui du téléphone »),
rouge contre le code d'avant (contre-épreuve `git archive`, 1 rouge).

**Trace de la review (sous-agent, arbre `/home/claude/hs-l3`, branche
`pwa-lot-3-prestataires`, diff non commité sur
`1ee8cfc22865e7b05aa263946a31793c612ead7f`), copiée telle quelle :**

> Arbre lu : /home/claude/hs-l3 ; HEAD : 1ee8cfc22865e7b05aa263946a31793c612ead7f ; fichiers du diff : apps/menages/public.html, tests/pwa-presta-notifications-dom.test.js
>
> Bilan : aucun constat de sécurité, rien de bloquant. Le diff règle bien le cas de la recette (Chrome ouvert dans un onglet). Deux points de texte sont à trancher avant de commiter (1 et 2).
>
> **1. Mineur, probable mais non vérifié sur un téléphone : le chemin est faux si l'appli est installée** — `apps/menages/public.html:1528` et `:1531`
> - La page de la prestataire peut s'installer sur l'écran d'accueil. Le manifeste est injecté vers `:1628`, et `api/manifest.js` nomme l'appli « Clean — <libellé> », ou « Clean ».
> - Pour une appli installée sous Android 13 ou plus récent, la doc Chromium indique que Chrome demande la permission de notifier à l'appli installée elle-même. Le réglage qui compte est alors celui de cette appli dans Android ([Chromium, Android Web App Architectures](https://chromium.googlesource.com/chromium/src/+/main/components/webapps/docs/android_architecture.md)).
> - Le texte enverrait donc la prestataire sur « Applications → Chrome », qui ne débloque rien dans ce cas.
> - La recette (KB `pwa.md` §13.16) a été faite dans Chrome, pas dans l'appli installée. Ce cas reste à jouer.
> - Correctif possible : `shared/push-appareil.js:37-38` sait déjà détecter l'appli installée (`display-mode: standalone`). On peut nommer l'appli dans ce cas. Sinon, une formule simple : « → Applications → Chrome (ou l'appli « Clean » si vous l'avez installée) → Notifications ».
>
> **2. Mineur, défaut qui existait avant le diff mais qu'il rend plus fréquent : « Revenez ensuite ici. » ne suffit pas** — `:1528`, `:1531`
> - La carte n'est repeinte qu'au démarrage (`:1651`) et après un clic (`:1590`, `:1606`). Les deux écouteurs `visibilitychange` (`:1712`, `:5530`) ne la repeignent pas.
> - Conséquence : la prestataire corrige le réglage, revient, et lit toujours « bloquées », sans bouton, jusqu'à ce qu'elle recharge la page.
> - La nouvelle consigne la fait sortir du navigateur vers les Paramètres du téléphone, donc ce retour sera plus courant.
> - Le texte « ordinateur » (`:1536`) dit déjà « rechargez la page ». Il faut soit l'ajouter ici, soit repeindre la carte au retour sur la page. Le test (`/Revenez ensuite ici\.$/`) sera à ajuster.
>
> **3. Sans suite : le texte est juste et l'ordre est le bon**
> - L'ordre est logique : le réglage du site d'abord (cas courant), le réglage du téléphone en repli.
> - Le chemin est exact sur Samsung. Sur Pixel, l'écran s'appelle « Applis », avec « Afficher toutes les applis » en plus. Sur Xiaomi, c'est « Gérer les applications ». C'est assez proche pour qu'elle s'y retrouve.
> - Suggestion facultative : écrire « Si l'adresse y est déjà autorisée, ou n'y figure pas », pour couvrir le cas où le site n'est pas dans la liste.
> - « ce navigateur » reste vague, mais c'est le même niveau de précision que la première consigne de `android-autre`.
>
> **4. Mineur : la date semble fausse** — commentaire `:1523` et test `:116` (« 29 novembre 2026 »)
> - La KB range ce constat Samsung au §13.16, la recette du 24-25 novembre (`pwa.md:2987`, lignes 3000-3006). Le §13.19 (29 novembre) n'en parle pas.
> - À vérifier avant de commiter : une date dans ce dépôt se lit comme une mesure.
>
> **5. Sans suite : le diff ne casse rien**
> - Le template literal ne contient ni backtick ni nouveau `${`. L'apostrophe typographique ’ est la même que dans les textes voisins.
> - `texteNotifBloquees` n'a qu'un seul appel (`:1554`).
> - Le seul autre test qui lit ce texte (`tests/pwa-presta-notifications-dom.test.js:102`) passe toujours : le début de la phrase n'a pas changé.
> - `tests/notifications-ecran.test.js` vise `pages/settings.html`, que le diff ne touche pas.
> - Les deux fichiers de test donnent 25 tests, 25 verts. `scripts/i18n-check.js` est vert (il ne couvre pas cette page).
>
> **6. Sans suite : le test prouve bien ce qu'il annonce**
> - 'iphone' et 'ordinateur' sont bien des valeurs que rend `plateforme()` (`shared/push-appareil.js:53-63`). 'ordinateur' passe bien par le texte par défaut.
> - L'ordre des deux consignes est vérifié par le `.*` de l'expression.
> - J'ai refait la contre-épreuve (HEAD extrait par `git archive` dans /tmp, avec le test neuf) : 1 rouge, « bloquées sur Android : le chemin du navigateur PUIS celui du téléphone », et 7 verts. Ta mesure est confirmée.
> - Seule la vérification des deux chemins fait rougir le test. Les vérifications de la fin de phrase et de iphone/ordinateur étaient déjà vertes avant : elles gardent contre une régression, c'est leur rôle.
>
> **7. Hors du diff, à signaler à Thierry**
> - La page hôte (`pages/settings.html:760`, `:763`) et `pages/guide.html:483` ne citent que le réglage du site.
> - Or la page prestataire suit « la même règle que l'hôte » (lot 2 Q21). Les deux textes ne disent donc plus la même chose.
>
> L'arbre n'a pas été modifié : `git status` montre les deux mêmes fichiers.

Contrôle de l'arbre : les deux fichiers cités sont exactement ceux de
`git diff --name-only`.

### 13.27 Suites données à la review du texte « bloquées » (1er décembre 2026)

Aucun constat de sécurité : pas de nouvelle review (règle « une review par
commit »).

| constat | suite |
|---|---|
| 1. page installée : son propre réglage Android | **corrigé** : les deux textes Android ajoutent « si vous avez installé cette page sur l'écran d'accueil, faites-le aussi pour son application ». Non éprouvé sur téléphone : à jouer à la recette prod si une prestataire a installé la page. |
| 2. « Revenez ensuite ici » : la carte restait « bloquées » au retour | **corrigé sur décision de Thierry** : au retour sur la page (`visibilitychange` → `visible`), une carte dont le dernier état peint est « bloquée » se relit (`etatNotifications`, sans appel réseau). Les autres états ne se repeignent pas, pour garder leur message. Rien pendant un geste en cours. Test « au retour sur la page, une carte « bloquées » se relit », rouge contre le code d'avant. |
| 3. « ou n'y figure pas » (facultatif) | **non repris** : une adresse absente de la liste peut venir du réglage général de Chrome, pas du téléphone. Le texte enverrait alors au mauvais endroit. |
| 4. date du constat | **corrigé** : 24-25 novembre 2026 (§13.16), dans le commentaire et le test. |
| 5, 6 | sans suite. |
| 7. page hôte (`pages/settings.html`) et guide (`pages/guide.html`) : même manque | **non touché** (fichiers sous `pages/`, hors du lot). Question posée à Thierry. |

**Tests** : `tests/pwa-presta-notifications-dom.test.js` 9/9 ; les deux tests
neufs rougissent contre `1ee8cfc2` (contre-épreuve `git archive`, 2 rouges).
Suite complète : **8798 tests, 0 rouge** (1 ignoré, d'avant le lot). À J+60 :
1 rouge, `tests/marche-comparables-api.test.js` §22.11, **présent à l'identique
sur `1ee8cfc2`** sans ce diff : c'est la dette 124 (calendrier), pas ce lot.

### 13.28 Recette du texte « bloquées » (1er décembre 2026, staging `7e356e06`)

`ab9fdb5f` mergé dans staging à `7e356e0681415621809e7f46232ea9dd440fec36`
par le chef de file. Joué par Thierry sur son Samsung, Chrome, nouveau lien de
« Berthe Recette » :

| geste | résultat |
|---|---|
| page ouverte | carte « à activer » |
| notifications de Chrome coupées dans le TÉLÉPHONE (appui long sur l'icône Chrome → ⓘ → Notifications), page rechargée | carte « bloquées » avec le chemin du téléphone |
| notifications réactivées, retour sur la page **sans recharger** | la carte a quitté « bloquées » toute seule : « Ce téléphone reçoit les notifications. » + « Ne plus recevoir sur ce téléphone » — **conforme** |

L'état final est « abonné » et non « à activer » : le téléphone était abonné,
et l'abonnement du navigateur survit à la coupure par le téléphone.

**Constat de lecture (Thierry)** : « Si elles y sont déjà autorisées, c'est le
téléphone qui bloque » a été compris comme « elles sont autorisées, il reçoit
quand même ». La formulation est à reprendre : question posée à Thierry.

**Chemin plus simple sur Samsung** : Thierry n'a pas trouvé Paramètres →
Applications → Chrome ; l'appui long sur l'icône Chrome → ⓘ → Notifications,
oui. À prendre en compte dans la reformulation.

### 13.29 Texte « bloquées » général (2 décembre 2026)

**Décision de Thierry (2 décembre 2026)**, avant la prod : un texte général
pour Android (Chrome et autres navigateurs), sans condition ni chemin de menus :
« Les notifications sont bloquées. Autorisez-les pour votre navigateur dans les
réglages du téléphone, et pour cette page dans les réglages du navigateur, puis
revenez ici. » iPhone et ordinateur inchangés. La relecture de la carte au
retour sur la page (§13.27) reste.

**Trace de la review (sous-agent, arbre `/home/claude/hs-l3`, branche
`pwa-lot-3-prestataires`, diff non commité sur
`720d90e69014d410bb096b4a48f5e7a7d2e15a1d`), copiée telle quelle :**

> Arbre lu : /home/claude/hs-l3 ; HEAD : 720d90e69014d410bb096b4a48f5e7a7d2e15a1d ; fichiers du diff : apps/menages/public.html, tests/pwa-presta-notifications-dom.test.js
>
> Je n'ai trouvé aucun défaut bloquant ni de sécurité. Le fichier de test passe : 9 tests sur 9, 0 rouge. `git diff --check` ne signale rien.
>
> **1. Sans suite : le diff ne casse rien.**
> - `site` sert toujours, dans la branche ordinateur (`apps/menages/public.html:1538`). La déclaration reste donc utile.
> - `texteNotifBloquees` n'est appelée qu'à un seul endroit (`:1557`), et cet appel n'a pas changé.
> - Seul `tests/notifications-ecran.test.js` lit encore les anciens chemins (« Paramètres des sites », « autorisations des sites »). Mais il teste `pages/settings.html`, la page de l'hôte, que ce diff ne modifie pas. Il n'est pas concerné.
> - i18n : `scripts/i18n-check.js` ne contrôle que les fichiers `shared/i18n/*.json`. Les textes de `public.html` sont écrits en dur en français, comme avant.
>
> **2. Sans suite : le test prouve bien ce qu'il annonce.**
> - `assert.equal(t, ATTENDU)` est vérifié sur `android` et sur `android-autre`. Il échouerait contre le code d'avant, dont le texte disait « bloquées pour cette page dans Chrome ». La regex de la ligne 102 échouerait aussi.
> - La vérification inverse sur iPhone et ordinateur (`/réglages du téléphone/`, sans `i`) est juste : le texte iPhone écrit « Réglages » avec une majuscule, sans « du téléphone ».
> - Le test « au retour sur la page » (`:146`) ne dépend pas du texte Android.
>
> **3. Mineur : deux vérifications sont redondantes, et l'une est imparfaite** (`tests/pwa-presta-notifications-dom.test.js:129-130`).
> - Elles ne disent rien de plus que l'égalité stricte de la ligne 128. Une fois `assert.equal` passé, `assert.match` et `assert.doesNotMatch` ne peuvent plus échouer.
> - `/\bsi\b/i` ne repère pas « s’il » (forme élidée de « si »).
> - En JavaScript, `\b` ne reconnaît pas les lettres accentuées comme des lettres. « si » placé entre deux lettres accentuées serait donc détecté à tort.
> - C'est sans conséquence aujourd'hui, puisque l'égalité verrouille le texte. Ces deux lignes servent seulement de documentation.
>
> **4. Mineur : l'adresse du site n'est plus vérifiée par aucun test** (`tests/pwa-presta-notifications-dom.test.js:102`).
> - Avant le diff, `hotesmart\.test` était vérifié sur Android, aux lignes 102 et 130 de HEAD. C'est ce qui prouvait que l'adresse venait de `location.host` et n'était pas écrite en dur.
> - Aujourd'hui, seul le texte ordinateur affiche l'adresse (`public.html:1538`), et aucun test ne la vérifie : la vérification inverse ne cherche que `/bloquées/`.
> - Si `${site}` disparaissait ou devenait une adresse écrite en dur, aucun test ne rougirait.
> - Correctif proposé : ajouter `assert.match(t, /hotesmart\.test/)` dans la boucle de la ligne 134, pour `ordinateur` seulement.
>
> **5. Sans suite : le français est correct.**
> - La phrase est correcte, et l'ordre téléphone puis navigateur correspond à la regex `:130` et au nom du test.
> - Il n'y a pas de contradiction factuelle : le texte cite les deux réglages que la recette du 24-25 novembre a mis en cause.
> - Le cas de la page installée sur l'écran d'accueil (constat 1 du 1er décembre, jamais essayé sur un téléphone) n'est plus cité, ni dans le texte ni dans le commentaire. C'est la conséquence du texte général choisi par Thierry, pas un défaut.
> - La KB `docs/kb/pwa.md` §13.28 dit encore « question posée à Thierry ». La décision du 2 décembre n'y est pas encore notée, mais ce fichier ne fait pas partie du diff.

Contrôle de l'arbre : les deux fichiers cités sont exactement ceux de
`git diff --name-only`.

### 13.30 Suites données à la review du texte général (2 décembre 2026)

Aucun constat de sécurité : pas de nouvelle review.

| constat | suite |
|---|---|
| 1, 2, 5 | sans suite. La page installée n'est plus citée : conséquence du texte général choisi par Thierry. |
| 3. vérifications redondantes après l'égalité stricte | **corrigé** : retirées ; l'égalité verrouille les deux réglages, l'ordre et l'absence de condition. |
| 4. l'adresse du site n'était plus vérifiée | **corrigé** : le texte ordinateur doit citer `hotesmart.test` (l'adresse du site ouvert). |
| §13.28 « question posée à Thierry » | tranchée : §13.29. |

**Tests** : `tests/pwa-presta-notifications-dom.test.js` 9/9 ; contre
`720d90e6`, 2 rouges (le texte Android a changé). Suite complète : **8798
tests, 0 rouge**. À J+60 : 1 rouge, `tests/marche-comparables-api.test.js`
§22.11, la dette 124 déjà mesurée sur `1ee8cfc2` (§13.27).

### 13.31 Recette du texte général (2 décembre 2026, staging `bb8d0f44`)

`57f8ed5d` mergé dans staging à `bb8d0f4477bda2589f9c349f52dacbf5c1b3e8bb`.
Joué par Thierry sur son Samsung, Chrome, page de « Berthe Recette » abonnée.

**Constat, et il contredit la veille** : notifications de Chrome coupées dans
le TÉLÉPHONE (appui long sur l'icône → ⓘ → Notifications, interrupteur
éteint, vérifié par Thierry), page rechargée par ⋮ → Actualiser : la carte
disait **« Ce téléphone reçoit les notifications. »**. Même résultat après
avoir coupé les notifications du SITE (icône à gauche de l'adresse) et
rechargé. Le 1er décembre au soir, le même geste sur le téléphone avait donné
« bloquées » (§13.28). Le code ne laisse qu'une lecture : `bloquee()` rend
`Notification.permission === 'denied'`, donc Chrome rapportait encore
« autorisé » à la page. Cause non établie (réglage effectivement changé,
délai de prise en compte par Chrome, ou comportement de Chrome) : on ne voit
pas le téléphone.

**Ce que ça veut dire pour le produit** : la page ne sait que ce que le
navigateur lui dit. Quand Chrome ne rapporte pas la coupure du téléphone, la
carte peut dire « reçoit » alors que rien n'arrive — limite du navigateur, pas
du code. Le seul témoin fiable reste la réception réelle (le journal d'envoi
côté serveur dit qu'on a envoyé, pas que le téléphone a affiché).

**Décision de Thierry (2 décembre 2026)** : arrêter la recette téléphone ici.
Le texte est garanti par le test d'égalité stricte
(`tests/pwa-presta-notifications-dom.test.js`) et par le contrôle du chef de
file (staging sert `apps/menages/public` identique à l'arbre) ; la relecture
de la carte au retour sur la page a été validée le 1er décembre (§13.28).
Notifications de Chrome et du site à réactiver sur le Samsung.

### 13.32 Mise en production (2 décembre 2026)

Go prod ouvert par Thierry au chef de file (2 décembre, 13:52).

1. **Migration d'abord** : `migrations/2026-11-17-push-abonnements-prestataires.sql`
   appliquée par Thierry dans l'éditeur SQL de PRODUCTION (`cjmrizpdyhrcurmgyrhs`)
   vers 14:35 (Paris), en lignes courtes — même SQL que le fichier,
   comparaison automatique hors commentaires : identique. « Success. No rows
   returned ». Contrôle `2026-11-17-controle-push-abonnements-prestataires` :
   **13 lignes sur 13 `true`**, détail identique à staging (ligne 8 : anon et
   authenticated gardent SELECT sur le papier, fermés par la RLS sans
   politique ; ligne 11 : EXECUTE par défaut pour anon/authenticated, sans
   portée sur une fonction qui rend un trigger).
2. **Puis le code** : `main` à `c36d2c3da83a76b1ef8470291df4026714f01f41`
   (spec `a2c416f3` mergée en `d2ce2805`, puis la branche à `251c6cee`).
   Déploiement Production – hotesmart à 14:12:06Z ; `apps/menages/public` et
   `pages/menages` servis identiques à l'arbre (chef de file).
3. **Vérification en prod (Thierry)** : ménage du 6 décembre assigné à Lola,
   abonnée → notification reçue ; réattribué à une autre personne → le ménage
   a quitté Lola. « Proposer » non joué en prod (Thierry a choisi de ne pas
   faire de test dédié).
4. **Cron après le déploiement** (carte 20, fenêtre 24 h, lue le 2 décembre
   vers 15:10Z) : `DERNIER PASSAGE cron — 2026-12-02T15:05:24.31+00:00 —
   10.6 s, 143 requête(s), 5 appel(s) externe(s)` ; `propositions_dues`
   15 req / 0.9 s, `sync_menages` 8 req / 0.5 s. Sur 24 h :
   `propositions_dues` 287 passages, 2817 requêtes (9.8 par passage).

**Lot 3 clos.** Restent ouverts : la page hôte (`pages/settings.html`) et le
guide (`pages/guide.html`) ne citent pas le réglage du téléphone (§13.26,
constat 7 — question à Thierry) ; la recette iPhone (lots 1 à 3, pas d'iPhone).

### 13.33 Dette : le texte « bloquées » de l'HÔTE (2 décembre 2026)

**Décision de Thierry (2 décembre 2026) : dette, pour un prochain lot.**
`pages/settings.html` (`texteNotifBloquees` de l'hôte, branches `android` et
`android-autre`) et `pages/guide.html` (« Les notifications sont bloquées »)
ne citent que le réglage du SITE dans le navigateur. Ils ne parlent pas du
réglage du TÉLÉPHONE pour le navigateur, cause vécue en recette (§13.16) —
relevé par la review du 1er décembre, constat 7 (§13.26).

**Le geste attendu** : reprendre pour l'hôte le texte général choisi pour la
prestataire (§13.29) — « Les notifications sont bloquées. Autorisez-les pour
votre navigateur dans les réglages du téléphone, et pour cette page dans les
réglages du navigateur, puis revenez ici. » — et la relecture de la carte au
retour sur la page (§13.27). Mettre la règle dans un module partagé plutôt que
de la recopier (la page prestataire et /settings portent aujourd'hui chacune
leur `texteNotifBloquees`). `tests/notifications-ecran.test.js` fige
aujourd'hui « Paramètres des sites » côté hôte : il changera avec le lot.

**Inscrite au registre : dette 165** (`docs/kb/dettes-v1.md`, numéro donné
par le chef de file le 2 décembre 2026).

## 14. Lot 5 — le lien entre l'application Android et le site (16 décembre 2026)

**Ce que c'est.** L'application du Play Store (`com.hotesmart.app`, paquet
fabriqué par PWABuilder — `docs/specs/spec-pwa-lot5-play-store.md`, question
Q11, branche `pwa-lot-5-play-store-spec`) ouvre le site dans Chrome en
Trusted Web Activity, sur l'hôte `www.hotesmart.com` (saisi tel quel dans
PWABuilder). Au lancement, Chrome lit
`https://www.hotesmart.com/.well-known/assetlinks.json` (Digital Asset Links) :
s'il y trouve le paquet ET l'empreinte du certificat qui a signé
l'application installée, l'application s'ouvre en plein écran ; sinon, avec
une barre d'adresse, comme un simple onglet.

**Où ça vit.**
- Contenu : `lib/pwa.js`, `assetLinks()`, `PAQUET_ANDROID`, `EMPREINTES_ANDROID`.
- Service : `api/pwa.js?f=assetlinks`, en `application/json`, cache public
  (même règle que le manifeste). Pas de nouvelle fonction Vercel.
- Route : rewrite `/.well-known/assetlinks.json` dans `vercel.json`.
- Garde-fous : `tests/pwa-assetlinks.test.js`.
- Reviews : `docs/recette/reviews-pwa-lot5-assetlinks.md`.

**Les trois empreintes** sont celles des clés de SIGNATURE D'APPLICATION que
la Play Console affiche (page « Signature d'application », relevées le
16 décembre 2026) — les clés de Google, qui signent les installations venues
du Play Store, pistes de test interne et fermée comprises :
1. la clé d'origine (« précédente », 15 décembre 2026) — c'est celle de
   l'extrait JSON que la Play Console propose elle-même ;
2. la clé en cours, partie classique ;
3. la clé en cours, partie post-quantique (bêta Google).

Ce sont des empreintes de certificats PUBLICS : elles sont faites pour être
publiées.

**La clé d'importation n'y est PAS, et c'est voulu** (review 1, constat 2).
Créée par PWABuilder, elle signe chaque envoi à la Play Console (Google
vérifie puis re-signe) — la perdre bloque les mises à jour jusqu'à sa
réinitialisation. Mais parmi les applications INSTALLÉES, seul l'APK de test
installé à la main la porte, et elle est gardée hors de chez Google (Google
Drive de Thierry ; ses mots de passe dans son gestionnaire, jamais ouverts
par une session). La déclarer ferait reconnaître comme HôteSmart toute
application signée par elle le jour où elle fuirait. `tests/pwa-assetlinks.test.js`
refuse son retour.

Conséquences assumées : un APK installé à la main s'ouvre avec une barre
d'adresse, et **le « partage interne d'applications » de la Play Console
aussi** (Google le signe avec une clé à part). Les testeurs passent par la
piste de test interne ou fermée.

**Quand ce fichier doit changer — deux cas opposés** (review 1, constat 1,
sécurité) :
- **Google change la clé de signature d'application** : relever la nouvelle
  empreinte sur la même page de la Play Console et l'AJOUTER, sans retirer
  l'ancienne — une application déjà installée peut encore porter l'ancienne.
- **La clé d'importation est réinitialisée** (perdue ou volée) : rien à
  ajouter ici, puisqu'elle n'y figure pas. Et si un jour elle y a été
  ajoutée, l'ancienne empreinte se RETIRE : la garder laisserait un APK signé
  par le voleur se faire reconnaître pour `www.hotesmart.com`, et capter les
  liens reçus par e-mail ou SMS.

Un retour en arrière vers un ancien déploiement sert les empreintes de ce
déploiement-là : après un changement de clé, ne pas revenir avant lui.

**Le paquet existe en deux copies** — `shared/app-android.js` (module ES,
reconnaissance de l'application dans les pages) et `lib/pwa.js` (CommonJS) —
parce qu'un module CommonJS ne peut pas importer un module ES. Le test les
compare. Les empreintes, elles, n'ont qu'un exemplaire de contrôle (celle de
l'extrait Play Console, dans le test) : une faute de frappe sur les deux
autres passerait les tests.

**Le seul vrai recoupement des empreintes** est la Play Console elle-même :
le 16 décembre 2026, les trois valeurs ont été relevées par le BOUTON DE
COPIE de la page « Signature d'application » (aucune saisie à la main), et
celle de l'extrait JSON proposé par la page est identique à la première. À
refaire de la même façon à chaque changement de clé.

**Vérification après mise en production — ce que chaque contrôle prouve.**
- L'outil de Google
  `https://digitalassetlinks.googleapis.com/v1/statements:list?source.web.site=https://www.hotesmart.com&relation=delegate_permission/common.handle_all_urls`
  prouve que le fichier est servi et lisible par Google. Il rend les
  empreintes telles qu'elles sont servies : il ne voit pas une faute de
  frappe.
- Sur un téléphone où l'application vient de la piste de test (Android 12 et
  plus) : `adb shell pm get-app-links com.hotesmart.app` doit dire `verified`
  pour `www.hotesmart.com`, et l'application doit s'ouvrir sans barre
  d'adresse. Cela prouve qu'AU MOINS une empreinte est juste — celle du
  certificat qui a signé l'installation de CE téléphone — pas les autres.

**Conséquence à connaître.** Une fois les liens vérifiés, un lien
`https://www.hotesmart.com/...` reçu par e-mail ou SMS s'ouvre dans
l'application. Les pages de redirection sans `nav.js` y perdent la mémoire de
l'application : c'est la dette 197, à solder avant l'envoi à Google, et à
recetter sur le téléphone avec le retour du paiement Stripe.
