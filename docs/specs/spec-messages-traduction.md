# Messages — traduire dans la langue de chacun

**Statut : SPEC VALIDÉE PAR THIERRY le 10 décembre 2026 à 15:42 (« go »),
plafonds de coût du §4.2 compris.** Décisions du même jour (14:00 à 14:58).
Branche `messages-traduction`, partie de `main` à
`4645049fe024a53f46a13c6046a7567747841812`. Les fichiers partagés (§10) ne se
touchent qu'après l'accord du chef de file.

## 1. Pourquoi

Le cas réel du 9 décembre 2026 : Cœur de vie 23, séjour Booking du 2 au
6 janvier, voyageuse hispanophone.
- Le message programmé de confirmation est **parti en français** (22:10).
- Le message de la voyageuse, en espagnol, **s'affiche sans traduction** (22:48).
- Thierry a dû traduire lui-même pour répondre en espagnol (22:56, envoyé à la
  main, sans l'IA).

Thierry : « sur cette conversation la traduction n'a pas fonctionné », puis
« tout écrit dans la langue choisie sur HôteSmart ».

Aujourd'hui, HôteSmart ne traduit **ni** les messages programmés, ni les
messages affichés. Seules les réponses de l'IA sont écrites dans la langue du
voyageur (`lib/cron-classify.js`).

## 2. Décisions de Thierry

- **Les deux** : (A) les messages programmés partent dans la langue du voyageur ;
  (B) dans Messages, chaque message est lisible dans la langue d'affichage
  d'HôteSmart de l'hôte.
- **Q1 — langue d'envoi** : **la langue du voyageur, quelle qu'elle soit**
  (allemand, italien… aussi). Langue inconnue : le message part en français,
  comme aujourd'hui.
- **Q2 — affichage** : **la traduction, avec « Voir l'original »**, comme les
  avis. Un clic montre l'original, un second revient à la traduction.
- **Q3 — délai** : la traduction d'un message peut apparaître **jusqu'à
  5 minutes** après lui. Elle est calculée par le passage automatique, jamais à
  l'ouverture de l'écran.
- **Q4 — existants** : les messages des **séjours en cours et à venir** sont
  traduits une fois, à la mise en production. Les séjours passés restent tels
  quels.
- **« La langue choisie sur HôteSmart »** : c'est la langue d'affichage de la
  personne qui lit (français, anglais ou espagnol). Même règle que les avis : un
  message a jusqu'à trois versions, et chacun lit la sienne.

## 3. Mesures (production, compte de Thierry, 10 décembre 2026)

- **La langue du voyageur est connue** sur la réservation (payload brut :
  `customer.language`, ou `lang` pour Beds24). Arrivées depuis le 1er septembre
  2026 :

  | langue | réservations |
  |---|---|
  | français | 238 |
  | espagnol | 15 |
  | anglais | 15 |
  | allemand | 1 |
  | roumain | 1 |
  | inconnue | 1 |

- **Volume des messages** : 929 en 30 jours (31 par jour), dont 353 reçus. Ils
  font 264 caractères en moyenne et se répartissent sur 112 conversations.
- **Reprise (Q4)** : 70 séjours en cours ou à venir, 69 conversations,
  254 messages, 72 000 caractères.

## 4. Étape 1 — lire chaque message dans sa langue (B)

Elle passe **avant** l'étape 2. Sans elle, l'hôte verrait partir dans son fil
un message en espagnol qu'il ne peut pas relire.

### 4.1 Le cœur : une table, un writer unique

La table `messages_traductions` compte une ligne par message :
- clé `message_id`, clé étrangère vers `messages.id`, avec suppression en
  cascade ;
- `user_id` ;
- `empreinte` : le md5 du `body` traduit ;
- `textes` en jsonb : `{ source, fr?, en?, es? }`, sans la langue source
  elle-même ;
- `traduit_le` ;
- `echec_le`, `echec_empreinte`, `echecs`.

RLS activée **sans aucune politique**, et tous les droits retirés à `anon` et
`authenticated` : le navigateur ne lit jamais la table. Seul `/api/messages`
la lit, avec la clé de service, à travers la lecture des messages, donc avec le
périmètre du compte et du membre délégué. L'écriture se fait par le cron
seulement. Le **writer unique** est `lib/messages/traduction.js`, calqué sur
`lib/avis/traduction.js`. Il reprend :
- la validation stricte de la réponse, sinon rien n'est écrit ;
- l'empreinte, pour qu'une traduction périmée ne soit jamais servie ;
- cinq échecs sur le même texte, et le message sort de la file (un échec
  repasse après une heure).

**Une garde de plus que les avis, parce qu'un message porte des chiffres qui
comptent** (code, heure, téléphone, adresse) : chaque suite de chiffres, chaque
adresse e-mail et chaque lien du texte source doit se retrouver **à
l'identique** dans chaque traduction. Sinon cette traduction est refusée
(motif `chiffres_alteres`) et le message garde son original. La comparaison se
fait en extrayant liens, adresses et chiffres **des deux côtés**, à l'égalité
exacte, et non par « contient » : `https://bit.ly/abcd` ne vaut pas
`https://bit.ly/abc` (review 1, constat 3). Les liens et les adresses doivent
être **les mêmes, ni plus ni moins** : une traduction qui en ajoute est
refusée. Les chiffres de la source doivent tous s'y retrouver, mais un chiffre
de plus est admis (« dos adultos » → « 2 adults »). La ponctuation collée (point,
guillemets, points de suspension) ne compte pas. Limite connue : l'ordre des
chiffres n'est pas vérifié.

**Rien à traduire** est une réussite vide, écrite avec son empreinte : un
message vide, de moins de trois caractères, ou fait d'émojis seulement.

### 4.2 La file et le passage automatique

- La tâche `traduction_messages` du cron vide la file SQL
  `messages_a_traduire`. Cette file contient les messages **créés depuis moins
  de 48 h** qui n'ont pas de traduction à jour.
- **Un appel par conversation** : tous les messages en attente d'un fil, jusqu'à
  10 messages ou 2 000 caractères, pour que l'appel tienne dans ses 20 s de
  cron. Un message seul plus long fait un appel à lui, et au-delà de 3 000
  caractères il garde son original. Les messages sans réservation n'entrent pas
  dans la file. Le modèle détecte la langue de **chaque**
  message, puis le traduit en fr, en et es, sauf dans sa propre langue.
- **Coût (validé par Thierry le 10 décembre 2026)** : 10 appels au plus par passage et 200 par
  jour pour toute la plateforme, avec zéro appel quand la file est vide. Au
  volume mesuré (31 messages par jour), on reste à environ 30 appels par jour,
  pour un coût estimé autour de 2 € par mois. Au plafond, la tâche s'arrête
  jusqu'au lendemain sans alerte : une traduction qui attend n'est pas une
  panne.
- **Les messages des voyageurs d'abord** (décision de Thierry du 11 décembre
  2026, migration `2026-12-12-messages-a-traduire-voyageurs`). La file rend
  d'abord les messages **entrants**, puis les autres, les plus récents en tête
  dans chaque groupe. Une direction absente ou inconnue passe avec les
  messages de l'hôte. Pourquoi : en production, la tâche fait **un appel par
  passage au plus**, car un appel dure 7 à 9 s et la garde exige 45 s de cycle
  devant soi. Une file triée par date seule traduisait d'abord les messages
  sortants de l'hôte, déjà dans sa langue (les 5 premiers traduits étaient
  tous en français), avant les messages étrangers plus anciens.
  **L'ordre tient jusqu'au lot qui part** : un fil est découpé dans l'ordre de
  la conversation, mais ses lots sont rangés selon le message le mieux placé
  dans la file. Le premier lot envoyé contient donc le message du voyageur, et
  non les plus anciens messages de l'hôte (review, constat 1).
- Le temps de chaque passage est borné comme pour les avis : la durée d'un
  appel est limitée, sans relance, et la tâche passe **après** les envois du
  cycle. Le bilan complet du passage remonte dans les résultats du cron
  (`traductionMessages`). Il distingue « file vide », « plafond du jour » et
  « pas assez de temps dans le cycle », qui donnent tous zéro traduction.
  **À mesurer à la recette** : à quelle seconde le cycle atteint la tâche
  (`cron_stats`), et la durée réelle d'un appel (`ia_appels.duree_ms`).

### 4.3 Ce que l'écran reçoit

- `/api/messages` sert la traduction **dans la même lecture** que les messages,
  par la clé étrangère. Aucun appel de plus, que ce soit à l'ouverture ou à la
  relecture en direct.
- **La page envoie sa langue d'affichage** (`langue=fr|en|es`), et le serveur ne
  renvoie que la version de cette langue. Il ne la renvoie que si elle est à
  jour (empreinte), et seulement si le message n'est pas déjà dans cette langue.
  Les versions qu'on ne lira pas ne passent donc pas sur le réseau.
- Si la table n'existe pas encore (migration en attente), la page est servie
  sans traduction, comme pour les avis. L'absence est retenue dix minutes :
  pendant ce temps, aucune lecture ne la redemande.
- **Une traduction qui arrive après son message.** Le cron la pose jusqu'à
  5 minutes plus tard, et la relecture en direct ne rend que les messages
  neufs. Tant que le fil ouvert a un message de moins de 15 minutes dont la
  traduction n'est pas **réglée**, la page demande les traductions récentes
  (`traductions=1`), **au plus une fois par minute**. Le serveur fait alors une
  lecture de plus, bornée à 20 messages de ce fil sur 15 minutes et filtrée
  comme les autres (compte, périmètre du membre, biens archivés). Il rend pour
  chaque message sa traduction, ou `reglee: true` quand elle est à jour sans
  rien à montrer : un message en français lu en français, ou « rien à
  traduire ». La page cesse alors de le demander (review 1, constat 1).

### 4.4 Le fil

- Un message traduit s'affiche **traduit**, avec la mention « Traduit
  (espagnol) · Voir l'original ». Un clic montre l'original, un second revient à
  la traduction. Les mêmes clés de langue que les avis servent à nommer la
  langue.
- Cela vaut pour les messages reçus **et** envoyés : réponse de l'IA en
  espagnol, message programmé traduit à l'étape 2.
- Un message pas encore traduit s'affiche dans sa langue, sans mention.
- Une traduction qui arrive ne fait **ni pastille « Nouveau message » ni
  saut** : la position de lecture est gardée. Si l'hôte tient le fil en main
  (focus, menu ⋯ ouvert, bandeau d'échéance), elle attend qu'il l'ait lâché,
  selon la même règle que le fil en direct (review 1, constat 2).
- Un « Voir l'original » ouvert le reste après un repeint du fil (review 1,
  constat 9).
- **Téléphone** : c'est la même page et le même rendu, donc le même affichage
  (règle « le mobile suit l'ordinateur »).

### 4.5 La reprise (Q4)

**Pas de script : c'est le cron qui fait la reprise.** Sa file
(`messages_a_traduire`) a deux portes : les messages de moins de 48 h, et ceux
des séjours en cours et à venir (départ aujourd'hui ou plus tard). Dès la mise
en production, le passage automatique traduit donc aussi l'existant, **sous les
mêmes plafonds**, en commençant par les messages des voyageurs, puis les plus
récents (voir §4.2). Il y a
environ 70 conversations à reprendre. **Mesuré en production le 11 décembre
2026** : un appel par passage au plus, et seulement sur environ deux passages
sur trois (190 sur 287 en 24 h). La reprise prend donc plusieurs heures, et
coûte environ 70 appels, une seule fois. C'est le même résultat que le script prévu au départ,
sans clé de production à manier et sans geste à déclencher.

Un message en échec repasse après une heure, et sort de la file après cinq
échecs sur le même texte.

## 5. Étape 2 — les messages programmés dans la langue du voyageur (A)

C'est un **envoi au voyageur** : le lot a droit à trois reviews au plus, et
Thierry doit être présent juste après le merge (règles 1 et 5 de la
coordination).

- **La langue** est lue sur la réservation, dans le payload brut :
  `customer.language`, puis `customer.locale`, puis `lang` (Beds24). On garde le
  code de deux lettres. Si elle est **inconnue ou française**, rien ne change.
- **Les messages programmés** (`generateAutoMessage`, `lib/cron-messages.js`)
  passent déjà par Haiku pour être « légèrement améliorés ». Le même appel les
  écrit désormais **dans la langue du voyageur** : **aucun appel de plus**.
- **Le message d'arrivée avec code** (`lib/cron-arrival-code.js`) n'appelle pas
  l'IA aujourd'hui. Il gagne un appel de traduction, environ un par arrivée.
- **Les gardes existantes restent** : une variable `{…}` réintroduite, ou le
  marqueur du code effacé, renvoient au texte substitué. **Une garde de plus**,
  la même qu'au §4.1 : chaque chiffre, adresse e-mail et lien du texte français
  doit se retrouver à l'identique dans la traduction. Sinon c'est le
  **texte français** qui part, et c'est écrit dans le journal du cron (console
  seulement : voir §5.1).
- **Si l'IA est indisponible** (crédit épuisé, panne) **ou lente** (au-delà de
  8 secondes, sans relance), le message part en français, comme aujourd'hui.
  Le message n'est jamais bloqué pour une traduction.
- Pas de changement pour les réponses de l'IA et ses propositions (déjà dans la
  langue du voyageur), ni pour le message de la facture (déjà dans la langue du
  voyageur depuis sa spec).

### 5.1 Précisions du 14 décembre 2026 (lecture du code, décision de Thierry)

- **Mode Test** (décision de Thierry, 14 décembre 2026) : la proposition est
  écrite **dans la langue du voyageur**. L'hôte valide le texte qui partira,
  comme pour les réponses proposées par l'IA.
- **Où se lit la langue.** Le cron lit le `snapshot` des réservations Channex,
  et les réservations Beds24 en direct. La langue est dans le payload brut
  (`bookings_snapshot.raw`). Elle n'est donc lue **que pour un message sur le
  point d'être préparé**, après les gardes qui peuvent le refuser : une lecture
  d'une ligne, jamais pour toute la fenêtre de réservations à chaque passage, ni
  pour un message bloqué faute d'information. Une réservation Beds24 vue en
  direct porte déjà `lang`, qui sert d'abord.
- **Le code de langue** : deux lettres, quelle que soit la langue (Q1). Une
  langue illisible, absente ou française ne change rien. La règle n'est pas
  celle de la facture, qui se replie sur l'anglais hors fr/en/es : ici, c'est
  le français.
- **Les trois chemins d'envoi** : les messages programmés par date
  (`checkAndSendTemplate`), ceux sur événement, dont la confirmation de
  réservation (`triggerTemplates`), et le message d'arrivée avec code
  (`sendArrivalMessage`, `lib/cron-arrival-code.js`).
- **La garde** (`sortieValable`, `lib/messages/langue-voyageur.js`), plus
  stricte que celle de l'étape 1 (review 1, constat 2) :
  - mêmes liens, mêmes adresses e-mail et **mêmes nombres, ni plus ni moins** :
    « su código es 123456 o 654321 » est refusé ;
  - chaque **valeur posée par la substitution** et qui doit partir mot pour mot
    se retrouve à l'identique : le code d'accès, le nom et le mot de passe du
    wifi, l'adresse, le téléphone, le nom du logement, et le **prénom du
    voyageur** (`fixes`, `lib/balises.js`). Elles sont aussi nommées dans la
    consigne. Le prénom est entré à la recette du 14 décembre 2026 :
    « Maria » ressortait « María » de la traduction espagnole ;
  - une réponse vide, ou coupée par la limite de jetons, est refusée.
  Elle s'applique aussi au message français « légèrement amélioré », qui n'était
  protégé par rien jusqu'ici. En cas d'écart, c'est le texte substitué (français,
  vérifié) qui part. Prix assumé : une amélioration légitime (« 16:00 » écrit
  « 16h ») est refusée aussi, et le message part non amélioré.
  Le nom du logement et l'adresse se comparent sans tenir compte de la
  typographie (apostrophe courbe, espace insécable, tiret long). Un mot de passe,
  un code ou un téléphone se comparent au caractère près (review 2, constat 2).
- **Limites assumées de la garde** (review 2) :
  - une valeur tapée en clair dans le modèle, et non posée par une balise
    (« Wifi : soleil-couchant65 »), n'est protégée que par ses chiffres. Les
    balises restent la façon sûre de l'écrire ;
  - une date traduite en japonais ou en chinois ajoute un nombre (le mois) et
    renvoie le message au français. Aucun voyageur de ces langues dans les
    mesures du §3 ; un test fige la limite.
- **Une limite de durée** : chaque appel s'arrête à 8 secondes, **sans relance**,
  et c'est un choix (review 2, constat 3). Une IA lente ne mange plus le cycle
  du cron : le message d'arrivée passe en dernier pour chaque bien. Au-delà,
  ou sur une surcharge passagère, le message part en français, même la
  confirmation de réservation, qui n'a pas de seconde chance. Il part toujours.
- **Le message d'arrivée avec code** : un appel de traduction, seulement pour
  un voyageur dont la langue n'est pas le français, et jamais pour un message
  qui porte déjà une balise inconnue (il part en français, dette 137). Le code
  et les autres valeurs fixes doivent ressortir à l'identique. Sinon, ou si l'IA
  est en panne ou lente, le message part en français.
- **Les refus de la garde ne sont écrits que dans la console** du cron : on ne
  peut pas les compter une fois les journaux Vercel expirés (review 1,
  constat 6). Leur taux se mesure à la recette ; un compteur durable est une
  dette.
- **Ce que voit l'hôte** : le message part dans la langue du voyageur, et il
  est enregistré tel quel dans le fil. L'étape 1 le traduit ensuite dans la
  langue de lecture de l'hôte, avec « Voir l'original ».

## 6. Hors lot (signalé, à décider plus tard)

- **Les propositions de l'IA**, écrites dans la langue du voyageur : faut-il les
  traduire pour l'hôte avant qu'il clique « Envoyer » ? Ce n'est pas demandé, et
  c'est utile.
- **Écrire en français et envoyer traduit** : la réponse tapée à la main par
  l'hôte part telle qu'il l'écrit. Ce n'est pas demandé.
- **Les propositions du mode Test**, désormais dans la langue du voyageur
  (étape 2), ne sont pas traduites pour l'hôte : elles vivent dans
  `agent_tasks`, hors de la file de l'étape 1.
- **Ce qui reste en français autour d'un message traduit** (review 1,
  constat 8) : le **sujet de l'e-mail** d'une réservation directe
  (`lib/email-guestflow.js`, « Votre code d'accès — … »), et la signature
  « propulsé par GuestFlow » du plan gratuit Beds24. À décider par Thierry.

## 7. Inventaire (« la forme ne supprime jamais le fond »)

Rien n'est retiré ni déplacé. L'original reste toujours accessible, à un clic.

## 8. Case « performance » (huit points)

1. **Un écran, un endpoint** : aucun appel ajouté. La traduction arrive dans la
   lecture existante de `/api/messages`, liste et relecture en direct.
2. **Donnée non urgente** : la traduction est calculée par le cron (writer
   unique), jamais à la lecture. L'heure de calcul n'a pas de sens pour un
   texte : la mention « Traduit (…) » dit ce que c'est.
3. **Cache** : aucun cache nouveau.
4. **`private, no-store`** : déjà posé par `/api/messages`, sans changement.
5. **Statiques** : sans objet.
6. **1 000 lignes** : la file est bornée (100 messages par passage, plafond SQL
   à 1 000), et rien d'autre ne lit en masse.
7. **Budget** : aucune requête de plus à l'ouverture, grâce à la jointure par
   clé étrangère. En direct, une lecture de plus seulement pendant les
   15 minutes qui suivent un message encore sans traduction réglée, et au plus
   une fois par minute (§4.3).
   Les octets n'augmentent que des traductions dans la langue de lecture.
8. **Mesure avant / après** : appels, requêtes et octets de l'ouverture de
   Messages, sur le compte de Thierry.
   - **Avant** (production, 10 décembre 2026 à 16:05) : **3 appels**
     (`/api/messages?limit=50`, `/api/property-automation`, `/api/agent-config`),
     **28 062 octets** transférés, dont **26 691** pour `/api/messages`.
     `/api/messages` ne pose pas de `Server-Timing` sur la lecture de la liste,
     donc le nombre de requêtes se mesure dans le test du lot.
   - **Après** : mesuré à la recette, avec le même déroulé.

## 9. Tests attendus

- La validation de la réponse : JSON cassé, identifiant inventé ou manquant,
  langue inventée, traduction vide, trop longue, ou chiffres altérés. Dans tous
  ces cas, rien n'est écrit.
- Une empreinte périmée n'est pas servie, et le message repasse dans la file.
- `/api/messages` ne renvoie que la langue demandée, et rien pour un message
  déjà dans cette langue. Le repli fonctionne sans la table.
- Le fil affiche la traduction, et la bascule « Voir l'original » aller-retour.
- Les plafonds : 10 par passage, 200 par jour, zéro appel si la file est vide.
- Étape 2 : la langue est lue sur le payload brut, et une langue fr ou inconnue
  ne change rien. Un chiffre altéré renvoie le message en français. L'IA en
  panne renvoie le message en français. Le code d'arrivée est toujours
  identique.
- Chaque test neuf est rouge contre `main` (contre-épreuve par `git archive`),
  avec un balayage à J+60 et J+200.

## 10. Fichiers (à confirmer avec le chef de file)

- **Nouveaux** :
  - `migrations/2026-12-10-messages-traductions.sql` (table, RLS, file SQL)
  - `scripts/verifier-migration-messages-traductions.js`
  - `lib/messages/traduction.js`
  - `lib/cron-traduction-messages.js`
  - les tests
- **Partagés** :
  - `api/cron.js` (une tâche ajoutée, fichier régénéré en entier)
  - `api/messages.js`
  - `pages/messages.html`
  - `shared/i18n/{fr,en,es}.json`
  - étape 2 seulement : `lib/cron-messages.js` et `lib/cron-arrival-code.js`

## 11. Mise en production

- La migration est appliquée sur staging, puis sur la prod, et prouvée par
  `scripts/verifier-migration-messages-traductions.js`. Le script est en
  lecture seule et peut donc tourner aussi sur la prod. Il vérifie que la table
  et la file existent, que l'empreinte SQL est identique à celle du JS, et que
  le visiteur comme la session connectée sont refusés.
- La recette de l'étape 1 se fait sur staging, avec une conversation de test en
  espagnol.
- La reprise part d'elle-même au premier passage du cron après la mise en
  production (§4.5). Je surveille le bilan des premiers passages.
- L'étape 2 part en production avec Thierry présent, puis il surveille le
  premier message programmé envoyé à un voyageur étranger.
- **Avant le merge de l'étape 2, une mesure en lecture** (review 1, constat 5) :
  la valeur de `lang` sur les réservations Beds24. Si Beds24 la remplit par
  défaut (`en` pour une plateforme, par exemple), des voyageurs français
  recevraient une traduction. Requête : répartition de `raw->>'lang'` et de
  `raw->>'country'` sur les réservations Beds24 de `bookings_snapshot`.
- **Et une seconde** (review 2, constat 4) : la durée des appels
  `message_auto` en production (`ia_appels.duree_ms`, médiane et 95e
  centile). Si elle approche 8 secondes, la limite renverrait trop de messages
  au français.

### 11.1 Les deux mesures, faites le 14 décembre 2026 (production, lues par Thierry)

- **La langue des réservations Beds24** (`raw->>'lang'`, toutes dates) :

  | langue | réservations |
  |---|---|
  | fr | 1 062 |
  | en | 174 |
  | (vide) | 121 |
  | es | 53 |
  | it | 4 |
  | de, ru | 2 chacune |
  | ko, nl, pl, uk | 1 chacune |

  Beds24 n'inscrit donc pas une langue par défaut à tout le monde.

  **Le piège trouvé, sans effet aujourd'hui.** 112 réservations **directes**
  sont marquées « en », presque toutes sans pays : ce sont des saisies à la main,
  que Beds24 marque en anglais par défaut. Seules 2 ont une adresse e-mail. Une
  réservation directe ne reçoit ses messages que par e-mail : sans adresse, rien
  ne part. La plus récente arrive le 16 août 2026, avant le passage des biens de
  Thierry sur Channex.

  **À surveiller** : un hôte Beds24 qui saisirait des réservations directes
  AVEC l'adresse du voyageur verrait ses voyageurs français recevoir leurs
  messages en anglais. Les réservations « en » des plateformes (Airbnb 49,
  Booking 13) sont, elles, celles de vrais voyageurs.

- **La durée des appels `message_auto`** (30 jours, 183 appels, amélioration
  en français) : **médiane 1,8 s, 95e centile 4,4 s, maximum 10,1 s**. Une
  traduction écrit un peu plus ; la limite de 8 s ne renverra au français
  qu'un appel exceptionnel.

## 12. Reviews

Étape 1 : une review, puis une seconde et dernière, limitée aux correctifs
(deux au plus pour un lot sans envoi au voyageur). Les deux sont faites, et
tous leurs constats sont corrigés. Trace :
`docs/recette/reviews-messages-traduction.md`.
