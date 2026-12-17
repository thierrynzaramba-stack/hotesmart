# Spec — Messages : voir et envoyer des photos

**Statut : VALIDÉE par Thierry le 14 décembre 2026 (« go »). Étape 1 codée.** Fil messagerie, 14 décembre 2026.
Branche `messages-photos`, partie de `main` `a94f7ba5`.

## 1. Origine et décisions de Thierry

- **10 décembre 2026** : « gérer les photos dans Messages », c'est-à-dire **les
  voir et en envoyer**, après l'étape 1 de la traduction.
- **14 décembre 2026** :
  - jusqu'à **5 photos** par envoi ;
  - **les photos déjà échangées ne sont PAS récupérées** : seules les photos
    arrivées ou parties après la mise en service ;
  - les photos sont gardées **aussi longtemps que les messages**.

## 2. Ce qui a été mesuré (14 décembre 2026, production)

- **Seul Airbnb porte des photos.** Messages sans texte, toutes dates :
  - Airbnb : **120 envoyés par l'hôte**, le dernier le 14 décembre, et **18
    reçus de voyageurs**, le dernier le 11 décembre ;
  - Booking.com, Beds24, réservations directes : **zéro**.
- **La forme Channex** (lecture d'un fil réel par l'API) : chaque message porte
  `attachments`, une liste d'**adresses absolues** de fichiers, par exemple
  `https://app.channex.io/api/v1/attachments/<fil>/<…>/<…>.jpeg`. Les deux
  messages lus portaient une image JPEG chacun, et un texte vide. Les champs
  `pending_attachments` et `reactions` existent aussi.
- **Ces adresses s'ouvrent SANS la clé Channex** : 200, `image/jpeg`,
  157 050 octets, avec ou sans clé. Elles sont donc publiques, protégées
  seulement par leur longueur.
- **Envoyer** (documentation Channex) : on dépose le fichier
  (`POST /attachments`, en base64, avec `file_name` et `file_type`), puis on
  l'envoie à la réservation (`POST /bookings/:id/messages` avec
  `{ message: { attachment_id } }`). **Un texte présent dans le même envoi fait
  ignorer la pièce jointe** : texte et photo partent en deux messages.
- **Aujourd'hui HôteSmart jette ces adresses** : `versLeCoeur`
  (`lib/channels/channex.js`) et le webhook (`api/channel-webhook.js`) ne
  gardent que le texte. Une photo arrive comme un message vide.

## 3. Le principe : la photo est copiée dans le cœur

Règle du dépôt : **toute donnée venue d'un provider entre d'abord dans le cœur
de données**, et aucune app ne lit le provider directement. Afficher l'adresse
Channex dans la page ferait lire le provider par le navigateur, et la photo
dépendrait de la durée de vie de ce lien. Donc :

- **Une table du cœur, `messages_pieces`** : une ligne par pièce jointe —
  `message_id` (le message du cœur, suppression en cascade), `user_id`,
  `source_url` (l'adresse Channex), `chemin` (dans le stockage), `type_mime`,
  `octets`, `statut` (`a_copier`, `copiee`, `echec`), `echecs`, `cree_le`,
  `copiee_le`. Unicité sur `(message_id, source_url)`. RLS active, **fermée au
  navigateur** (`revoke` anon et authenticated), comme `messages_traductions` :
  seule l'API la lit, avec la clé de service.
- **Un espace de stockage privé, `messages-photos`** : aucune règle d'accès,
  seule la clé de service y écrit et y lit. Images JPEG, PNG, WEBP, HEIC et
  HEIF, 10 Mo au plus. Chemin : `<user_id>/<message_id>/<piece_id>.<ext>`
  (l'identifiant de la pièce plutôt qu'un rang : unique sans calcul).
- **Un seul writer : `lib/messages/pieces.js`.**

## 4. Recevoir et afficher (étape 1)

### 4.1 L'entrée dans le cœur

- **`recordMessage` reçoit les adresses** (`pieces`) depuis les deux chemins
  d'entrée : l'import et la synchronisation (`versLeCoeur`), et le webhook
  `message`. Il note chaque adresse en `a_copier`, de façon idempotente.
- **« Pas les anciennes » (décision du 14 décembre)** : une pièce n'est notée
  que si le message date d'**après la mise en service** (une date fixée dans
  `lib/messages/pieces.js`). La synchronisation relit régulièrement de vieux
  fils : sans cette borne, elle rapatrierait peu à peu les 138 anciennes photos.
- **Un message déjà dans le cœur** (arrivé par le webhook sans ses pièces, puis
  relu par la synchronisation) reçoit ses pièces à la relecture : la
  déduplication ne doit pas les perdre.
- **Seules les adresses `https://app.channex.io/`** sont acceptées : pas de
  téléchargement d'une adresse arbitraire (protection contre la falsification
  de requêtes côté serveur).

### 4.2 La copie

- **Une tâche du cron messages** (`/api/cron-messages`, toutes les 10 minutes)
  copie les pièces `a_copier` : téléchargement de l'adresse Channex, contrôle
  du type (une image) et de la taille (10 Mo au plus), dépôt dans l'espace
  privé, ligne passée en `copiee`.
- **Bornée** : au plus 20 pièces par passage, une limite de durée par fichier,
  et la tâche s'arrête quand le passage manque de temps.
- **Un échec se réessaie** au passage suivant ; après 5 échecs, la pièce reste en
  `echec`, et la page le dit.

### 4.3 L'affichage

- **`/api/messages` rend, pour chaque message, ses pièces** : pour une pièce
  copiée, une **adresse signée de courte durée** (1 heure) vers l'espace privé ;
  sinon son état. Les pièces sont **embarquées dans la lecture des messages**
  (clé étrangère, aucune requête de plus), et signées **en un seul appel par
  réponse**, pour les seules conversations de la page.
- **La copie arrive après le message, et l'adresse expire** : la relecture en
  direct du fil ouvert demande `pieces=1` tant qu'une photo est « en cours », ou
  quand ses adresses ont plus de 45 minutes, au plus une fois par minute. Une
  image qui ne se charge plus (adresse expirée) déclenche la même demande.
- **Dans le fil**, la photo s'affiche en vignette dans la bulle, et s'ouvre en
  grand au clic. Un message sans texte n'affiche que sa photo.
- **États lisibles** : « Photo en cours de récupération » (au plus 10 minutes),
  et « Photo indisponible » après 5 échecs.
- **La traduction n'est pas concernée** : un message sans texte n'a rien à
  traduire, c'est déjà le cas.

## 5. Envoyer (étape 2)

- **Un bouton « Photo »** près de la zone de saisie : choix de 1 à 5 images
  (JPEG, PNG, WEBP, HEIC, sur ordinateur comme sur téléphone).
- **Réduites sur l'appareil avant l'envoi** : 1 600 pixels au plus sur le grand
  côté, en JPEG. Un envoi reste ainsi sous la limite de taille d'une requête
  Vercel (4,5 Mo), et le voyageur ne reçoit pas une photo de 8 Mo.
- **Une requête par photo, l'une après l'autre**. Chacune :
  1. passe la même garde que l'envoi d'un texte (droit « messages » en
     écriture, compte délégué compris) ;
  2. est déposée chez Channex, puis envoyée à la réservation ;
  3. entre dans le cœur comme message sortant, avec sa pièce **déjà copiée**
     (les octets envoyés sont ceux que l'on garde) ;
  4. apparaît dans le fil.
- **Texte et photos ensemble** : le texte part d'abord, comme aujourd'hui, puis
  les photos, chacune dans son message (contrainte Channex).
- **Un échec** : la photo reste dans la page avec « Non envoyée · Réessayer »,
  comme un texte. Rien n'est perdu.
- **Seulement pour une réservation Channex avec messagerie** (Airbnb,
  Booking.com, Expedia). Ailleurs, le bouton n'apparaît pas, et le serveur
  refuse aussi (règle « un masquage ne suffit jamais »).
- **C'est un envoi au voyageur** : trois reviews au plus, et Thierry présent
  après le merge (règles 1 et 5).

## 6. Hors lot

- **Les photos déjà échangées** (décision du 14 décembre).
- **Beds24 et les réservations directes** (e-mail) : aucune photo mesurée, et
  pas le même chemin d'envoi.
- **L'IA ne voit pas les photos** : un voyageur qui n'envoie qu'une photo
  reste, pour GuestFlow, un message vide. C'est déjà le cas aujourd'hui.
- **Les réactions** (`reactions`) et les pièces qui ne sont pas des images.
- **Les messages programmés avec photo.**

## 7. Sécurité

- **Espace de stockage privé**, adresses signées d'une heure, rendues seulement
  à qui peut lire le fil (mêmes gardes que les messages).
- **Table fermée au navigateur.**
- **Téléchargement limité à `app.channex.io`**, avec contrôle du type et de la
  taille.
- **L'envoi passe par les gardes de l'envoi d'un texte.** Le type et la taille
  sont contrôlés aussi par le serveur, pas seulement par la page.

## 8. Performance (case obligatoire)

1. **Endpoint d'écran** : sans objet. La page Messages garde ses lectures ; les
   pièces voyagent dans la réponse de `/api/messages`, sans appel de plus.
2. **Donnée non urgente** : sans objet. Une photo est du temps réel.
3. **Cache navigateur** : les adresses signées ne sont pas mises en cache au-delà
   de leur heure de validité.
4. **`private, no-store`** : inchangé sur `/api/messages`.
5. **Fichiers statiques** : les images ne sont pas des fichiers statiques du
   site. Elles se chargent en différé (`loading="lazy"`), en vignette.
6. **Lecture tronquée à 1 000 lignes** : les pièces sont **embarquées** dans la
   lecture des messages (clé étrangère) : elles suivent sa borne, sans lecture
   à part. La lecture `pieces=1` d'un fil est bornée à 100 messages.
7. **Budget** : aucune requête de plus pour la liste (l'embarqué), un appel de
   signature groupé par réponse quand il y a des photos, et une lecture de plus
   en direct, seulement sur demande (`pieces=1`, au plus une par minute).
   Aucune image ne bloque le premier affichage.
8. **Mesure avant / après** : à l'ouverture de Messages (appels, octets), et sur
   un fil avec photo. Elle sera faite à la recette.

## 9. Étapes, tests et recette

- **Étape 1 — recevoir et afficher.** Migration (table et espace), writer,
  `recordMessage` et ses deux entrées, tâche de copie, lecture dans
  `/api/messages`, affichage dans la page.
  - **Recette sur staging** : un message de test portant une adresse
    `app.channex.io` réelle (une photo envoyée par Thierry), copie par la tâche
    lancée depuis son PC, affichage dans sa page.
  - **En production** : la prochaine photo réelle.
- **Étape 2 — envoyer.**
  - **Recette en production, Thierry présent** : une photo envoyée sur une
    réservation de test, ou à un voyageur prévenu.
- **Tests** (dont les chemins réels, pas seulement des doubles) :
  - la borne de mise en service ;
  - la déduplication qui garde les pièces ;
  - le refus d'une adresse hors `app.channex.io` ;
  - la copie bornée et ses échecs ;
  - les adresses signées par fil ;
  - les gardes de l'envoi, la réduction côté page, le refus hors Channex.

## 10. Étape 1 : ce qui a été codé (14 décembre 2026)

- **Migration** `migrations/2026-12-15-messages-pieces.sql` (table, index de
  la file, RLS sans policy, espace privé). Preuve sur la base :
  `scripts/verifier-migration-messages-pieces.js` (table, jointure, espace
  privé, limite, types, refus 42501 au navigateur).
- **Writer** `lib/messages/pieces.js` :
  - **mise en service** fixée au `2026-12-15T00:00:00Z` (`MISE_EN_SERVICE`),
    comparée à l'instant du message chez Channex ;
  - **adresses acceptées** : `https://app.channex.io/api/v1/attachments/…`
    seulement (ni autre hôte, ni port, ni identifiants) ; au plus 10 par
    message ;
  - **noter est idempotent** (`on conflict do nothing`) : une relecture ne
    remet jamais une pièce copiée « à copier » ;
  - **la copie** lit le type **dans les octets** (JPEG, PNG, WEBP, HEIC), pas
    dans l'en-tête du partenaire ; compte la taille **à la lecture** ; suit
    **une seule redirection, et seulement vers le stockage de Channex**
    (hôte exact `production-log-storage.fra1.digitaloceanspaces.com`, dossier
    `/channex-channel-attachments/`, mesuré à la recette du 15 décembre :
    Channex rend 302 vers une adresse présignée), contrôlée **avant** d'être
    demandée ; demande avec `Accept: */*` (Channex rend 406 à `image/*`). Ce
    qui n'est pas
    une image, ou pèse plus de 10 Mo, est abandonné aussitôt ; le reste se
    réessaie, cinq fois — une coupure par le budget du passage n'use pas un
    essai.
  - **le HEIC** est copié tel quel, et rendu à la page comme un **lien à
    ouvrir** : Chrome et Firefox ne l'affichent pas. Aucune photo HEIC mesurée
    chez Channex (les adresses lues finissent en `.jpeg`) ; la convertir
    (`lib/charges/heic.js`) se fera si le cas se présente.
- **`recordMessage`** note les pièces sur la ligne que désigne chaque issue :
  insertion (identifiant posé avant l'INSERT), ligne déjà là, écho réconcilié,
  course 23505 (ligne relue dans le compte). **Jamais** sur la ligne d'un autre
  compte, **jamais** sur un doublon logique (cas 2) : deux photos sans texte du
  même voyageur, à quelques minutes, s'y confondent — l'import apporte la
  seconde avec son propre identifiant.
- **Entrées** : `versLeCoeur` (import et relecture d'un fil) passe
  `attachments` ; le webhook `message` passe `payload.attachments` (champ de la
  documentation Channex, forme non encore mesurée sur un envoi réel) et
  journalise le nombre et l'hôte, **jamais l'adresse**.
- **Copie** dans `/api/cron-messages`, après l'import, jusqu'à 50 s du début
  du passage. **Staging n'a pas de cron** : `scripts/copier-photos.js` (à
  blanc, puis `--go`) ; il refuse la production.
- **Page** : `shared/messages-pieces.js` (rendu, relecture, pose) et
  `pages/messages.html` (vignette, calque plein écran, `pieces=1`). Une seule
  page pour l'ordinateur et le téléphone : le mobile suit.

### 10.1 Limites connues, à regarder à la recette

- **Webhook et import doivent rendre la même adresse** pour la même photo.
  Sinon la même photo apparaît deux fois dans la bulle. Le journal du webhook
  dira l'hôte des pièces au premier envoi réel.
- **Copie webhook et copie import à des instants différents** : le doublon de
  message déjà connu (dette 129) existe aussi pour une photo — deux bulles,
  chacune avec sa photo, au lieu de deux bulles vides aujourd'hui.
- **Un message supprimé laisse son fichier** dans l'espace (la ligne de
  pièce part en cascade, le fichier non). Aucun message n'est supprimé
  aujourd'hui (« gardées aussi longtemps que les messages ») : dette 204.
- **Étape 2 (envoi)** : la déduplication logique des sortants (même texte,
  même réservation, dix minutes) confondrait deux photos sans texte envoyées
  coup sur coup. L'envoi devra passer l'identifiant du message rendu par
  Channex, ou une autre clé.

## 11. Étape 2 : ce qui a été codé (17 décembre 2026)

Branche `messages-photos-envoi`, partie de `main` (`d40974f7`, qui contient
l'étape 1). **Aucune migration** : la table et l'espace de l'étape 1 suffisent.

- **Page** (`pages/messages.html`, règles dans `shared/messages-photos-envoi.js`) :
  - bouton « Photo » dans la saisie, visible seulement pour une réservation
    Airbnb, Booking.com ou Expedia d'un logement Channex, et pour qui peut
    écrire ;
  - 1 à 5 photos choisies, réduites sur l'appareil à 1 600 px en JPEG
    (qualité 0,85, moins si la photo dépasse 900 Ko ; orientation du
    téléphone gardée), montrées en vignettes
    au-dessus de la saisie, retirables ;
  - **rien ne part au choix** : « Envoyer » fait partir le texte d'abord, puis
    chaque photo dans sa requête, l'une après l'autre ;
  - les vignettes appartiennent à **leur fil** : changer de voyageur ne les
    emporte pas, et elles attendent au retour ;
  - un échec laisse la photo dans le fil avec « Non envoyée · Réessayer », qui
    renvoie la même photo ; si le texte du même envoi échoue, les photos ne
    partent pas avant lui (elles attendent, « Non envoyée ») ;
  - une photo **peut-être partie** (coupure après l'envoi, fonction coupée,
    réponse perdue) le dit : « Peut-être envoyée : vérifiez dans la
    conversation avant de réessayer » ;
  - une photo partie reste visible aussitôt (bulle locale), jusqu'à sa ligne
    du cœur ;
  - une photo illisible (HEIC dans Chrome) est écartée, et la page le dit.
- **Serveur** (`api/channel-message.js`, même endpoint et même garde que le
  texte) :
  - une requête porte un texte **ou** une photo, jamais les deux ;
  - la photo est contrôlée par ses octets (JPEG, en-tête et fin ; 3 Mo au
    plus, 1 Mo pour Booking.com, qui refuse au-delà) ;
  - les deux appels à Channex tiennent dans un budget de 13 s (dépôt 6 s,
    envoi 7 s), sous la durée de la fonction ; un délai dépassé à l'envoi est
    incertain ;
  - refus 422 hors Airbnb/Booking.com/Expedia, hors logement Channex, ou quand
    le logement désigné n'est pas celui de la réservation ;
  - envoi chez Channex en deux appels (`lib/channels/channex.js`, `sendPhoto`) :
    dépôt (`POST /attachments`), puis envoi (`{ message: { attachment_id } }`,
    sans texte à côté) ;
  - un échec au dépôt est sûr (rien n'est parti) ; une coupure à l'envoi est
    dite **incertaine** (la photo a pu partir). Aucun des deux n'est rejoué.
- **Cœur** (`lib/record-message.js`, `lib/messages/pieces.js`,
  `noterPieceEnvoyee`) :
  - le message s'écrit avec **l'identifiant que Channex lui donne** : l'import
    le reconnaît, et deux photos sans texte ne se confondent plus (§10.1) ;
  - sans cet identifiant, rien n'est écrit, et l'import apportera la photo ;
  - la photo entre **déjà copiée** (les octets envoyés), avec pour source une
    marque `envoi:<dépôt>`, jamais téléchargeable ;
  - une ligne qui porte sa photo envoyée ne reçoit pas celle de l'import (pas
    de double image) ;
  - une photo envoyée n'est jamais rapprochée d'une vieille ligne sans texte ;
  - un dépôt refusé n'écrit pas de ligne, une ligne refusée retire son fichier.

### 11.1 Limites connues, à regarder à la recette

- **La forme de la réponse Channex à l'envoi n'est pas mesurée.** La doc
  annonce `data.id` (le message), son fil et son instant, et une liste de
  pièces vide. Si l'identifiant manquait, la photo partirait quand même, et
  l'import l'apporterait au passage suivant (journal :
  « photo envoyée sans identifiant de message »).
- **« Réessayer » après une coupure à l'envoi** peut envoyer la photo deux
  fois. La page le dit (« Peut-être envoyée »), sans l'empêcher.
- **Taille d'une photo chez Booking.com** : leur API limite une pièce à 1 Mo.
  Une photo réduite à 1 600 px en JPEG 0,85 pèse en général 300 à 700 Ko ;
  au-delà de 900 Ko, la page redescend la qualité (0,7, 0,55, puis 0,4), et
  le serveur refuse au-delà de 1 Mo pour Booking.com. Le poids réel est à
  regarder à la recette. Une photo refusée pour son poids le dit
  (« trop lourde pour ce canal »).
- **Repli sans ligne** (Channex sans identifiant, ou écriture échouée) : la
  bulle locale d'une photo peut être prise pour celle d'une autre photo sans
  texte envoyée dans les 5 minutes, et disparaître jusqu'au passage de
  l'import. Cas rare, sans perte : la photo est partie, l'import l'apporte.
- **Course 23505 et pièces** : la relecture de la ligne gagnante voit ses
  pièces, mais une pièce en cours d'écriture (quelques centaines de
  millisecondes) peut échapper : deux images dans la même bulle. Il faut une
  course entre l'envoi et l'import sur le même message, dans cette fenêtre.
