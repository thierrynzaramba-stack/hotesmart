# Spec — Écrire au voyageur d'une réservation directe qui n'a pas encore de fil

Lot du fil messagerie. Branche `messages-resa-directe`, partie de `main`
`a4a8b15d`. Statut : **spec à valider par Thierry avant la première ligne de
code.**

## 0. Déclencheur et décisions de Thierry

- **7 décembre 2026.** Une vente du moteur sur Ofuro Futari (séjour du
  18 décembre, payée en ligne, e-mail du voyageur connu) : dans la fiche du
  calendrier, « Ouvrir la conversation » est éteint, avec la note « Aucun
  message : cette réservation directe n'a pas de fil voyageur. » L'hôte ne
  peut pas écrire à son voyageur depuis HôteSmart. Thierry ouvre le lot.
- **8 décembre 2026.** Thierry choisit les deux entrées : **la fiche du
  calendrier ET la liste de Messages.**

## 1. Constat, mesuré

- **L'envoi sait déjà faire.** `POST /api/channel-message` décide le canal par
  `canalPour` (`lib/canal-voyageur.js`) : une réservation de source `Offline`
  (toutes les ventes du moteur, `ota_name: "Offline"`) avec un e-mail part
  **par e-mail**, sans exiger de fil existant. `recordMessage` écrit alors le
  message sortant avec son `booking_id` : **le fil existe dès le premier
  envoi.** Les réponses du voyageur reviennent par l'adresse de réponse
  HôteSmart (`api/inbound-email.js`) dans ce même fil.
- **Ce qui bloque, c'est seulement l'ouverture d'un fil vide.**
  - La fiche (`pages/calendrier.html`) allume le bouton si
    `GET /api/messages?booking_id=` rend `has_conversation: true` — c'est-à-dire
    s'il existe au moins une ligne `messages`.
  - Messages (`pages/messages.html`) ne connaît que les conversations bâties
    depuis `messages` ; `?conv=` n'ouvre que ce qui est déjà dans la liste.

## 2. Ce qui change, ce qui ne change pas

**Change :**
1. La fiche du calendrier allume « Ouvrir la conversation » pour une
   réservation directe qui peut recevoir un e-mail, même sans message.
2. La liste de Messages montre ces réservations comme des fils vides, et on
   peut y écrire le premier message.

**Ne change pas :**
- L'envoi (`api/channel-message.js`), son routage, sa garde, son journal.
- Les fils OTA (Airbnb, Booking…) : ils ont leur messagerie de canal, rien de
  neuf pour eux.
- GuestFlow : quand le voyageur répond par e-mail, son message entre dans le
  fil et suit le chemin d'aujourd'hui (une réservation directe sans fil
  Channex est classée tout de suite, dette 169).

## 3. La règle : quelle réservation a un fil vide (UN seul endroit)

Une réservation a un **fil vide** quand TOUT est vrai :

1. `canalPour(snapshot).canal === 'email'` — source `Offline` **et** une
   adresse non vide (`canalPour` ne vérifie pas le format, l'envoi non plus).
   C'est la règle de l'envoi, réutilisée telle quelle : ce qu'on peut ouvrir,
   c'est exactement ce qu'on peut envoyer.
2. Statut non annulé (les statuts sans arrivée de la liste,
   `STATUTS_SANS_ARRIVEE`).
3. Séjour **à venir ou en cours** : départ ≥ aujourd'hui (jour de Paris).
4. **Aucune** ligne `messages` pour ce `booking_id`.
5. Un bien rattaché (`property_id` non nul : sans lui, l'envoi est refusé),
   non archivé, et dans le périmètre de l'appelant (même filtre de délégation
   que la liste). ⚠ La fiche ne relit pas l'archivage : le calendrier ne montre
   pas les biens archivés (décision du 6 novembre 2026), sa fiche ne s'ouvre
   donc pas sur l'un d'eux. Écart assumé.

**Ordre des motifs** (review 1, constat 10) : la nature du fil (OTA, sans
canal), puis le séjour (annulé, terminé), puis l'adresse, puis le bien. Une
vente annulée sans adresse dit « annulée », pas « pas d'adresse ».

Le prédicat vit dans un module serveur unique (`lib/messages/fil-vide.js`),
lu par les deux endpoints ci-dessous. Une réservation sans e-mail n'a pas de
fil vide : rien ne pourrait partir.

**Catégorie de la donnée : TEMPS RÉEL** (messages, réservations). Aucun
résumé.

## 4. Serveur

### 4.1 `GET /api/messages?booking_id=` (la fiche)

Ajoute deux champs à la réponse, sans retirer `has_conversation` :
- `peut_ecrire` : `true` si la conversation existe, ou si la réservation a un
  fil vide (§3) ;
- `motif` quand `peut_ecrire` est faux : `messagerie_ota`, `sans_canal`,
  `annulee`, `terminee`, `pas_d_email`, `sans_bien`, `introuvable` — pour que
  la note de la fiche dise POURQUOI. Une réservation hors du périmètre d'un
  membre rend `introuvable`, comme une réservation qui n'existe pas : il
  n'apprend rien d'un bien qui n'est pas le sien.

Une lecture de plus, bornée à UNE ligne (`bookings_snapshot` de ce
`booking_id`), seulement quand `has_conversation` est faux.

### 4.2 `GET /api/messages?limit=` (la liste)

Ajoute les fils vides aux conversations, **avant** le tri et l'archivage :

```
{ bookId, propertyId, provider: 'channex', ota, platform, displayLabel,
  guestName, firstNight, lastNight, status, guestPhone,
  lastTime: <bookings_snapshot.created_at>, messages: [], filVide: true }
```

- **Lecture dédiée et bornée**, pas la lecture actuelle des snapshots : celle-ci
  n'a ni borne ni pagination et se tronque à 1000 lignes (constat §11). La
  requête neuve filtre par compte, par source `Offline` et par départ ≥
  aujourd'hui, et se pagine **par curseur** (règle 6 du chargement rapide)
  même si le volume attendu est de quelques lignes.
- `lastTime` = l'entrée de la réservation dans le cœur
  (`bookings_snapshot.created_at`) : un fil vide se range à la date de sa
  vente, comme un message reçu ce jour-là, puis descend naturellement.
- **Toujours en première page**, comme les arrivées du jour et du lendemain :
  sans ça, un lien `?conv=` depuis la fiche n'ouvrirait rien quand la vente est
  ancienne. Les pages suivantes ne les redonnent pas, et le curseur (`has_more`,
  `next_before`) se calcule **sans eux** : sinon la page 1 annonce une suite
  qui revient vide (review 1, constat 2).
- **Lue en parallèle** des deux lectures de la liste (case §7.1), et
  l'existence des messages se lit par paquets de 100 identifiants ; un paquet
  en panne ou à sa borne retire SES réservations seulement (échec fermé).
- **Le téléphone du voyageur n'est rendu qu'au titulaire** sur un fil vide :
  les coordonnées restent au titulaire, comme dans la fiche du calendrier
  (review 1, constat 3). Les fils qui ont des messages le rendent aux membres
  depuis avant ce lot : constat §11.
- La pastille d'une vente directe dit « Direct » : `otaKey` traduit
  « Offline », le mot du partenaire de canal, qui ne sort pas à l'écran (marque
  blanche ; vaut pour tous les fils Offline, review 1 constat 4).
- `filVide: true` ne compte **ni** dans « non lus », **ni** dans « à valider »,
  **ni** dans « à traiter » : il n'y a rien à lire.

### 4.3 L'envoi

Inchangé. Le premier `POST /api/channel-message` part par e-mail et crée le
fil. La page recharge alors la conversation par le chemin habituel.

## 5. Écran

### 5.1 Fiche du calendrier (ordinateur ET téléphone, même code)

- Bouton allumé si `peut_ecrire`. Il mène à `/messages?conv=<booking_id>`
  comme aujourd'hui.
- Note, seulement quand il n'y a pas encore de message :
  - fil vide → « Pas encore de message : le premier partira par e-mail. »
  - `pas_d_email` → « Pas d'adresse e-mail : aucun message ne peut partir. »
  - autres motifs → la note actuelle (`cal.no_thread` /
    `cal.no_thread_direct`).

### 5.2 Liste de Messages

- Le fil vide s'affiche comme les autres (photo du bien, nom, dates, logo
  « Direct »), avec la mention « Aucun message — écrire au voyageur » à la place
  du dernier message.
- Il n'allume aucun compteur (§4.2).

### 5.3 Fil vide ouvert

- En-tête habituel.
- Zone des messages vide, avec une ligne : « Votre message partira par
  e-mail au voyageur. Ses réponses arriveront ici. » — **sans l'adresse** :
  les coordonnées restent au titulaire (règle de la fiche). Cette ligne, et
  la note de la fiche, ne s'affichent qu'à qui peut écrire : un membre en
  lecture n'a pas de saisie (review 1, constat 6).
- Zone de saisie habituelle. Après l'envoi, le fil devient un fil normal.
- Pas de « Proposer une réponse » (IA) sur un fil vide : il n'y a aucun
  message du voyageur auquel répondre.

### 5.4 Mobile

Messages et le calendrier sont des pages V5 uniques (ordinateur et
téléphone) : le report est automatique, et la recette le vérifie au
téléphone.

## 6. Inventaire (règle « la forme ne supprime jamais le fond »)

| Élément existant | Sort |
|---|---|
| Bouton « Ouvrir la conversation » de la fiche | conservé ; allumé dans un cas de plus |
| Note `cal.no_thread_direct` | conservée pour les cas sans e-mail / annulés / terminés ; remplacée par la note du fil vide quand on peut écrire |
| Liste, filtres, compteurs de Messages | conservés ; le fil vide n'en allume aucun |
| Ouverture `?conv=` | conservée ; elle trouve aussi un fil vide |
| Envoi manuel, « Réessayer » | conservés, inchangés |

Rien n'est retiré.

## 7. Performance (case obligatoire)

1. **Un écran = un endpoint** : aucun appel de plus. La fiche garde son unique
   `GET ?booking_id=`, la liste son `GET ?limit=`.
2. **Donnée non urgente** : sans objet (temps réel).
3. **Cache navigateur** : sans objet ; rien de neuf n'est mis en cache.
4. **`private, no-store`** : l'endpoint le pose déjà ; inchangé.
5. **Statiques versionnés** : les deux pages touchées gardent leur empreinte
   `?v=`.
6. **1000 lignes** : la lecture neuve est bornée et paginée par curseur. La
   lecture existante, non bornée, est un constat hors lot (§11).
7. **Budget** : aucun appel HTTP de plus. Côté requêtes, la liste en fait
   **une** de plus (les réservations directes à venir, une page de 500 — plus
   seulement au-delà), et **une** encore seulement s'il reste des candidats
   (l'existence de leurs messages, bornée à 1000 lignes, échec fermé au-delà).
   La fiche en fait **une** de plus, et seulement sans conversation : le test
   du lot vérifie qu'une conversation existante n'en coûte aucune.
8. **Mesure avant / après**, production, compte de Thierry, 8 décembre 2026 :
   - avant — Messages : 4 appels ; `GET /api/messages?limit=50` : 23 270
     octets, 2,2 s. Fiche : 1 appel `GET /api/messages?booking_id=`.
   - après — à mesurer en recette sur staging puis en production, mêmes
     trois nombres.

## 8. Tests (chacun rougit contre `main`)

- `fil-vide` : les cinq conditions du §3, une par une, l'adresse vide, et
  l'ordre des motifs.
- La fiche : `peut_ecrire` et `motif` pour chaque cas ; aucune lecture de plus
  quand la conversation existe.
- La liste : le fil vide apparaît en première page, à sa date, n'allume aucun
  compteur ; il disparaît dès qu'un message existe ; il respecte la
  délégation et l'archivage ; la lecture neuve est paginée (double qui rend
  1000 lignes puis la suite).
- L'écran : bouton et note de la fiche ; ouverture `?conv=` d'un fil vide ;
  pas de « Proposer une réponse » ; l'envoi part par le chemin existant.

## 9. Recette (staging, Thierry présent, puis la prod)

1. Une réservation directe de recette, à venir, avec e-mail : la fiche allume
   le bouton, avec la note du fil vide.
2. La liste de Messages la montre, sans compteur allumé.
3. Ouvrir, écrire, envoyer : l'e-mail arrive à l'adresse de recette ; le fil
   devient normal.
4. Répondre à l'e-mail : la réponse revient dans le fil.
5. Une réservation directe sans e-mail : bouton éteint, note « Pas d'adresse
   e-mail ».
6. Au téléphone : les pièces 1 à 3.

## 10. Envoi au voyageur

Le lot ouvre un chemin d'envoi à un voyageur : **jusqu'à trois reviews**
(exception du 27 octobre 2026), et **Thierry présent juste après le merge
prod**.

## 11. Constat hors lot

`GET /api/messages?limit=` lit `bookings_snapshot` sans borne ni pagination :
au-delà de 1000 lignes (le compte de Thierry en a 1436 depuis le backfill),
la lecture est tronquée sans erreur. Effet probable : des noms qui retombent
sur « Voyageur » et des statuts manquants dans la liste. À inscrire au
registre : **dette 190**. Le lot ne s'appuie pas dessus.

Deux autres constats de la review 1, d'avant le lot, ni corrigés ni
aggravés par lui :
- `guestPhone` est rendu aux membres délégués pour les fils qui ont des
  messages (le lot ne le fait pas pour les fils vides) : **dette 191**.
- `recordMessage` (lib/record-message.js) ne lève jamais : si l'écriture du
  message échoue après un e-mail parti, `api/channel-message.js` répond succès,
  et au rechargement le fil redevient « vide » — l'hôte pourrait écrire un
  second « premier message ». Correctif possible hors lot : `recordMessage`
  rend `{ ok }`, et l'envoi répond `journalise: false` pour que la page le dise :
  **dette 192**.
