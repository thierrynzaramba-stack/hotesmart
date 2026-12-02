# Spec — Heures d'arrivée et de départ : obligatoires, une seule source, la fiche

**Statut : validée par Thierry (22 novembre 2026).** Fil logements. Branche `logement-heures`,
partie de main `7a558b4b`. Demande d'origine : fil PWA (lot 4, alerte « ménage
pas fait 30 min avant l'arrivée », réglée sur `properties.checkin_time`).

Lot qui touche l'**envoi au voyageur** (les heures remplacent `{checkin}` et
`{checkout}` dans les messages, l'IA les lit) **et la fenêtre de validité du
code d'accès** : jusqu'à trois reviews, et Thierry présent pour tester juste
après le merge.

**Ordre** (chef de file, 22 novembre 2026) : le merge attend la clôture du lot 1
de la dette 129 — `lib/cron-beds24-props.js` est un writer de la couche sync,
et la place « cœur et sync » est tenue.

## 0. Les décisions de Thierry (22 novembre 2026)

1. **L'heure d'arrivée et l'heure de départ d'un logement sont OBLIGATOIRES.**
2. **Une seule source : la fiche du logement** (`properties.checkin_time`,
   `properties.checkout_time`), comme l'adresse le 8 novembre (option A). Le
   bloc « Accueil du voyageur » écrit là. Les heures déjà saisies dans ce bloc —
   rangées jusqu'ici dans la base de connaissance (`knowledge`, lignes `fixed`
   `checkin` / `checkout`) — y sont reprises. Messages, IA, aperçu, code
   d'accès et alerte du fil PWA lisent la même valeur.
3. **Logement Beds24 : l'heure saisie dans HôteSmart l'emporte** (option A). La
   synchronisation Beds24 ne remplit l'heure que si elle est vide ; elle
   n'écrase jamais une heure saisie.
4. **Logement existant sans heure : « À compléter »** en rouge dans la fiche,
   et d'ici là le voyageur reçoit l'heure par défaut, comme aujourd'hui :
   18:00 à l'arrivée, 10:00 au départ (option A).
5. **Airbnb : l'arrivée est désormais au plus tard à 16:00.** Un logement ouvert
   sur Airbnb dont l'heure d'arrivée est après 16:00 affiche un avertissement
   dans la fiche. L'enregistrement reste possible (lecture de la demande de
   Thierry, qu'il n'a pas corrigée). Je n'ai pas trouvé cette limite dans la
   politique publique d'Airbnb du 20 novembre 2026 : la règle vient de ce que
   Thierry a vu dans son compte.
6. **Découpage** (23:03) : étape 1 sans `api/channel-property.js` ni
   `lib/logement/lecture.js` ; **étape 2**, après la sortie de
   `fix-garde-suppression-bien` : le refus de créer un logement sans ses heures.

## 1. Mesure du 22 novembre 2026 (prod, lecture seule, compte de Thierry)

| logement | état | heures tapées dans le bloc (base) | canal Airbnb |
|---|---|---|---|
| Cœur de vie 23 | en service | arrivée 18:00, départ 12:00 | actif, mappé |
| La bulle | en service | arrivée 18:00, départ 12:00 | actif, mappé |
| Ofuro Futari | en service | aucune (le voyageur reçoit 18:00 / 10:00 par défaut) | actif, mappé |
| Colomiers | archivé | aucune | aucun |

Conséquences, à savoir avant la recette :
- après la reprise, **Cœur de vie 23 et La bulle afficheront l'avertissement
  Airbnb** (18:00 est après 16:00) ;
- **Ofuro Futari sera « À compléter »** ;
- `properties.checkin_time` n'a pas pu être lu par la fiche (elle ne le publie
  pas) : le script de reprise, à blanc, dira ce qu'il contient pour chaque
  logement avant toute écriture.

## 2. Ce que l'hôte voit

### 2.1 La fiche du logement, bloc « Accueil du voyageur »

| ligne | valeur montrée |
|---|---|
| Heure d'arrivée | l'heure de la fiche ; sinon **« À compléter »** en rouge, suivi de « le voyageur reçoit 18:00 par défaut » |
| Heure de départ | idem, défaut 10:00 |

- Le crayon ouvre un champ **heure** (`input type="time"`, pas de 5 minutes
  imposé), au format HH:MM, avec l'aide « L'heure est obligatoire. ».
- **Vider une heure est refusé** : le bouton « Enregistrer » est inactif sur un
  champ vide (il suit le champ ; Entrée aussi), et le serveur refuse en 400
  (`heure_obligatoire`). Chaque refus dit sa cause : heure obligatoire, heure
  attendue au format HH:MM, logement qui n'est plus en service.
- **Avertissement Airbnb** (décision 5), sous la ligne « Heure d'arrivée » :
  « Airbnb demande une arrivée au plus tard à 16:00. » quand le logement a un
  canal Airbnb **actif et mappé** (`canaux_du_bien`, déjà dans la fiche) et une
  heure d'arrivée après 16:00. Rien ne change dans l'enregistrement.
- La mention « synchronisée » disparaît : il n'y a plus qu'une heure, celle de
  la fiche (Beds24 la remplit si elle est vide, décision 3).
- Le reste du bloc (téléphone, wifi, autres infos pour l'IA) ne change pas, et
  le bloc reste **réservé au titulaire** (garde serveur existante, 403).
- Un logement **archivé** montre ses heures sans crayon, comme aujourd'hui, et
  n'est pas « À compléter ».
- Le reste de la fiche (nom, photo…) reste modifiable même si les heures
  manquent : une heure manquante ne bloque rien d'autre.

### 2.2 La base de connaissance

Les lignes « Heure d'arrivée » et « Heure de départ » de la base montrent la
même valeur que la fiche. Une heure enregistrée depuis la base s'écrit **dans
la fiche** (même writer, mêmes refus : `heure_obligatoire`,
`heure_illisible`) : plus aucune ligne `checkin` / `checkout` n'entre dans la
base, et celle qui y restait pour cette heure est retirée **avant** l'écriture
(constat 1 de la relecture 2 : sinon la reprise la remettrait en fiche).

## 3. Les règles de sûreté

- **S1. Une seule source.** Personne ne lit plus une heure dans `knowledge`.
  Les balises `{checkin}` / `{checkout}` deviennent des balises **de la fiche**
  (`fiche: true`, comme `adresse`), avec leur défaut (18:00 / 10:00).
- **S2. Le voyageur reçoit ce que l'hôte voit.** Messages programmés, messages
  au changement de réservation (`lib/booking-changes-dispatch.js`), IA, aperçu
  de la base et message du code d'accès (`lib/message-builder.js`) lisent la
  même valeur, dans le même ordre : l'heure de la fiche, puis le défaut.
- **S3. Le code d'accès ne finit jamais avant le départ annoncé.** La fenêtre
  du code (`lib/cron-arrival-code.js`, `lib/cron-access.js`) lit l'heure de
  départ **de la fiche**, comme le message qui porte le code. Aujourd'hui elle
  la lit dans la base : sans ce changement, une heure de départ saisie dans la
  fiche serait annoncée au voyageur sans que le code la suive. L'heure lue est
  toujours mise au format « HH:MM » (`heureDeLaFiche` → `normaliserHeure`) : la
  fenêtre découpe sur « : », et une fiche à « 11h » aurait fait mourir le code
  à 01:00 ; une heure illisible devient le défaut, des deux côtés. L'alerte
  « PIN toujours absent » règle son délai sur l'arrivée de la fiche (repli :
  la réservation, puis 15:00) ; le code, lui, s'ouvre à l'instant de sa
  création.
  **Cas étroit, assumé** : sur un logement Beds24 dont la fiche est encore
  vide (première synchro pas encore passée, ou matérialisation sautée), le
  message d'arrivée et son code lisent l'heure Beds24, le rafraîchissement
  du code et le message au changement de réservation lisent la fiche, donc le
  défaut. Une seule synchro réussie remplit la fiche vide et referme l'écart.
  **Une fiche illisible (« 4pm ») n'est pas une fiche vide** (constat 3 de la
  relecture 2) : elle ne retombe pas sur l'heure Beds24, elle donne le défaut
  partout, comme l'écran le dit — et la synchro ne la remplira jamais. La
  reprise la liste à blanc (`fiche_illisible`) : elle se corrige à la main,
  dans le bloc, avant le `--go`.
- **S4. Beds24 ne remplit que le vide.** `syncPropertyHours` n'écrit plus une
  heure déjà présente. Sur le chemin Beds24 de l'envoi, l'objet du partenaire
  porte l'heure de la fiche (comme `adresseFiche`), jamais `checkInStart` en
  premier.
- **S5. Format.** Le serveur n'accepte que HH:MM (00:00 à 23:59) et enregistre
  « HH:MM ». Les heures déjà en base sous une autre forme lisible (« 16h »,
  « 16h30 », « 16:00:00 ») sont normalisées par la reprise ; une forme illisible
  est montrée à Thierry, jamais devinée.
- **S6. Rien n'est effacé en silence.** La reprise écrit à blanc d'abord, montre
  chaque écart (une heure Beds24 en fiche différente de l'heure tapée dans la
  base), et n'écrit que sur le go de Thierry.

## 4. Ce qui change, fichier par fichier (étape 1)

- `lib/balises.js` : `checkin` / `checkout` en `fiche: true` (défaut gardé) ;
  `replisDuBien` ne prend que l'heure de la fiche (`checkinFiche` posé sur
  l'objet Beds24, sinon `checkin_time`).
- `lib/connaissance.js` : `faits` montre l'heure de la fiche, « À compléter »
  quand elle manque (`aCompleter`), le défaut en mention ; les lignes de la base
  sont ignorées pour ces deux clés.
- `api/ecran/connaissance.js` : `enregistrer` avec la clé `checkin` /
  `checkout` écrit `properties.checkin_time` / `checkout_time` du bien désigné
  (titulaire, biens du compte), valide HH:MM, refuse le vide ; n'écrit plus
  de ligne de base pour ces clés, et retire celle qui restait, avant d'écrire
  la fiche (constat 1 de la relecture 2).
- `shared/accueil-voyageur.js` : champ heure, « À compléter », avertissement
  Airbnb, enregistrement inactif sur un champ vide.
- `shared/logement-fiche.js` : passe au bloc l'information « Airbnb actif »
  (déjà dans `fiche.canaux`, aucune lecture en plus).
- `lib/booking-changes-dispatch.js`, `lib/message-builder.js`,
  `lib/cron-arrival-code.js`, `lib/cron-access.js` : lisent l'heure de la fiche.
- `lib/cron-beds24-props.js` : ne remplit que le vide ; pose l'heure de la
  fiche sur l'objet du partenaire.
- `shared/i18n` fr/en/es : ajouts de clés.
- `lib/heures-logement.js` (nouveau) : la forme « HH:MM » (`normaliserHeure`),
  le plan de la reprise (`planDeReprise`) et son exécution
  (`executerReprise`), partagés par le writer, la synchro Beds24 et le script.
- `shared/ui.css` : une règle (`.kb-avertissement`, couleur d'avertissement).
- `docs/kb/codes-acces.md` : la fenêtre du code lit l'heure de la fiche.
- `scripts/reprendre-heures-fiche.js` (nouveau) : la reprise base → fiche, à
  blanc par défaut, `--copier` (copie seule, avant le merge), `--go` (copie et
  retrait des lignes `checkin` / `checkout` de la base, après le déploiement).
  Sortie : 0, 1 sur un échec, 2 sur un geste sauté. Lancé hors du merge, sur le
  go de Thierry (§4 bis).

Aucune migration : les deux colonnes existent (`text`). Pas de contrainte en
base dans cette étape (la validation est au writer, unique).

## 4 bis. L'ordre des gestes de la reprise (constat 1 de la relecture 1)

Le nouveau code ne lit plus la base : entre le déploiement et la reprise, un
logement dont l'heure n'est que dans la base perdrait son heure (Cœur de vie 23
dirait « départ 10:00 » au lieu de 12:00, et son code finirait à 11:00 au lieu
de 13:00). Dans l'autre ordre, un logement Beds24 perdrait son heure pour de
bon (l'ancienne synchro réécrit la fiche, la ligne de base serait partie). D'où
une reprise en deux temps, toujours sur le go de Thierry :

1. **Avant le merge** : `scripts/reprendre-heures-fiche.js` à blanc, puis
   `--copier`. La fiche reçoit les heures de la base ; **aucune ligne n'est
   retirée**. Les messages, l'IA et le code lisent encore la base en premier.
   Deux anciens lecteurs de la fiche montrent en revanche l'heure copiée dès
   ce geste (constat 9 de la relecture 2) : l'e-mail de confirmation d'une
   réservation directe et la page publique de réservation — dans le bon sens,
   c'est l'heure que l'hôte a tapée.
2. **Merge et déploiement**, vérifié au SHA complet.
3. **Dans le quart d'heure** : à blanc, puis `--go`. Le script recopie ce qui a
   bougé entre-temps (un logement Beds24 réaligné par l'ancienne synchro, une
   heure saisie dans l'ancien bloc) et retire les lignes de base. Chaque
   « fiche illisible » listée à blanc est corrigée à la main avant (S3).

**Une heure tapée dans le NOUVEAU bloc après le déploiement n'est jamais remise
à l'heure de la base** (constat 1 de la relecture 2) : le writer de l'heure
retire la ligne de base de cette heure avant d'écrire la fiche, donc `--go` n'a
plus rien à recopier. Un écart qui reste au `--go` est un écart d'avant le lot,
ou une heure Beds24 que l'ancienne synchro a réécrite : dans les deux cas
l'heure tapée par l'hôte, celle de la base, l'emporte (décisions 2 et 3).
Seule fenêtre restante : les quelques secondes du `--go` lui-même — personne ne
saisit d'heure pendant qu'il tourne.

Chaque écriture exige que la fiche vaille encore **exactement** ce que le plan
a lu (`null` ou la valeur brute, espaces compris) : une heure écrite entre la
lecture et l'écriture n'est jamais écrasée, le geste est « sauté », dit, et le
script sort en code 2 — on relance à blanc et on montre l'écart avant de
relancer. Une ligne de base cachée à l'IA (« Hors IA ») est montrée avec son
action avant d'écrire : la retirer rend l'heure à l'IA. Les lignes de base
sans logement sont comptées.

## 5. Inventaire

| fonction / information | sort |
|---|---|
| Heure d'arrivée / de départ dans le bloc « Accueil du voyageur » | **conservée**, désormais écrite dans la fiche |
| Mention « synchronisée » (heure Beds24) | **retirée** : une seule heure, celle de la fiche |
| Mention « par défaut » | **déplacée** dans « À compléter — le voyageur reçoit 18:00 par défaut » |
| Lignes `checkin` / `checkout` de la base de connaissance | **déplacées** dans la fiche par la reprise, puis supprimées |
| Écriture Beds24 des heures à chaque synchro | **restreinte** au vide (décision 3) |
| Défaut 18:00 / 10:00 dans les messages | **conservé** (décision 4) |
| Repli 15:00 de l'arrivée supposée par l'alerte « PIN toujours absent » | **conservé**, après l'heure de la fiche et celle de la réservation (le code, lui, s'ouvre à sa création) |
| Avertissement Airbnb après 16:00 | **nouveau** |
| Refus de créer un logement sans heures | **étape 2** |
| Cadenas « Hors IA » sur une ligne d'heure | **retiré de l'écran** : l'heure est une donnée de la fiche, que l'IA lit comme l'adresse. Tant que la ligne existe en base, l'IA ne lit pas l'heure ; la reprise montre ces lignes avant de les retirer |
| Heure « par défaut » d'un logement archivé | **conservée**, sans « À compléter » (il ne loue plus) |

## 6. Case performance

1. Un écran = un endpoint : **sans objet**, aucun appel ajouté — la fiche et la
   base gardent leur endpoint.
2. Donnée non urgente : **sans objet**, l'heure est une donnée de la fiche, lue
   avec elle.
3. Cache navigateur : **sans objet**, rien de mis en cache.
4. `private, no-store` : inchangé sur les deux endpoints.
5. Fichiers statiques versionnés : les modules modifiés gardent leur
   versionnage actuel.
6. Lecture tronquée : **sans objet**, lectures par bien.
7. Budget : la fiche ne fait **aucune requête de plus** (l'information Airbnb
   est déjà dans `fiche.canaux`) ; l'écriture d'une heure fait **deux requêtes
   au lieu d'une** (le retrait de l'ancienne ligne de base, puis un `update` de
   `properties`, au lieu d'un `upsert` de `knowledge` — constat 1 de la
   relecture 2 ; geste rare, à la main). Le rafraîchissement du code (`cron-access`) fait une lecture
   de `properties` au lieu d'une lecture de `knowledge` : **une pour une**.
8. Mesure AVANT / APRÈS (banc des tests de l'endpoint et de la fiche) :
   - fiche du logement : **1 appel**, requêtes inchangées, octets : quatre
     clés i18n et un booléen d'écran en plus, rien en réponse serveur ;
   - écrire une heure : **2 requêtes avant** (lecture des biens + `upsert` de
     `knowledge`), **3 après** (lecture des biens + retrait de la ligne de base
     + `update` de `properties`) ;
   - code d'accès (rafraîchissement) : **1 lecture avant** (`knowledge`),
     **1 après** (`properties`).

## 7. Tests attendus

- Fiche seule source : une ligne `checkin` restée dans la base n'est lue ni par
  l'envoi, ni par l'IA, ni par l'écran (contre-épreuve : rouge contre main).
- Beds24 : une heure de fiche n'est jamais écrasée ; une fiche vide est remplie.
- Code d'accès : la fenêtre finit à l'heure de départ de la fiche, la même que
  celle du message qui porte le code — au générateur (`processArrivalCodes`)
  comme au rafraîchissement (`cron-access`) ; une fiche à « 11h » donne 11:00
  aux deux ; l'alerte PIN lit l'arrivée de la fiche.
- Écriture : HH:MM accepté, « 25:00 », « 16h », vide refusés ; membre délégué
  refusé en 403 ; bien d'un autre compte refusé.
- Écran : « À compléter » + défaut ; avertissement Airbnb seulement avec un
  canal Airbnb actif et mappé et une arrivée après 16:00 ; archivé sans crayon.
- Reprise : à blanc n'écrit rien (le script, avec un double) ; écart montré
  avec son action ; forme illisible signalée ; `--go` copie puis supprime la
  ligne de base ; un geste sauté sort en code 2 ; une fiche faite d'espaces se
  copie.
- Writer : écrire une heure retire la ligne de base de cette heure, avant
  l'écriture ; un échec du retrait rend 500 sans écrire la fiche.
- Suite complète à zéro rouge, et contre-épreuve à horloge décalée.

Fichiers ajoutés par les correctifs de la relecture 1, hors de la liste
accordée et déclarés au chef de file : `pages/logement.html` (bouton inactif,
message par refus), `scripts/rejouer-message-offline.js` (heures de la fiche),
`tests/logement-page-dom.test.js`.

## 7 bis. Restes datés, hors des fichiers du lot (non touchés)

- `lib/cron-messages.js` (~ligne 1144) : un commentaire dit encore « la chaîne
  `checkInStart` → `checkin_time` y est gardée » ; elle ne l'est plus
  (`replisDuBien`, fiche seule). Commentaire seulement.
- `lib/cron-classify.js` (~ligne 1637) : le chemin « sans le bien » (appelant
  ancien, sans replis) donne encore à l'IA les lignes de base sauf `adresse` —
  donc une ligne `checkin` restée dans la base, jusqu'à la reprise. Après le
  `--go` de la reprise, il n'en reste aucune et le writer n'en crée plus.

## 8. Étape 2 — les heures exigées à la création

Branche `logement-heures-creation`, partie de `logement-heures` (62a5e8af) puis
fusionnée avec `main` 57c96d62 sans code (consigne du chef de file du
2 décembre 2026). Elle se merge APRÈS `logement-heures`, jamais avant ni seule.

### 8.1 Décisions de Thierry (2 décembre 2026)

7. **Les deux champs s'ouvrent VIDES, à choisir** : impossible d'enregistrer
   un logement sans ses deux heures. Pas de valeur proposée — une heure
   pré-remplie partirait chez le voyageur sans avoir été choisie.
8. **L'ancienne page de création (`pages/biens-nouveau.html`) est redirigée**
   vers `/logements/nouveau`, comme `/biens/nouveau` l'est déjà : une seule
   page de création.
9. **L'inscription demande aussi les deux heures** (question posée pendant le
   codage, tranchée le 2 décembre 2026). L'étape « Vos biens » de
   `pages/onboarding.html` crée de vrais logements par le même `POST` : sans
   ses heures, toute inscription d'un hôte sans Beds24 aurait été refusée en
   400. Mêmes règles : champs vides, obligatoires.

### 8.2 Ce qui change

- **S7 — le serveur exige les heures.** `POST /api/channel-property`
  (création) lit `checkin_time` et `checkout_time`, les passe par
  `normaliserHeure` (le module de l'étape 1, aucune copie) et refuse en 400 :
  `heure_obligatoire` si l'une manque ou est vide, `heure_illisible` si elle
  n'a pas la forme d'une heure. Ce contrôle a lieu **avec les autres
  validations, AVANT tout appel au partenaire** : un refus ne provisionne
  rien chez lui. Les deux heures, normalisées (« 16h » → « 16:00 »), sont
  écrites dans l'`INSERT` de `properties`.
- **S8 — l'écran les demande.** `pages/logement-nouveau.html` et
  `shared/logement-nouveau.js` : deux champs `type="time"`, `required`, vides
  (décision 7), en paire après le supplément par voyageur ; le refus de saisie de
  l'écran dit « L'heure est obligatoire. » ou « Heure attendue au format
  HH:MM. » (clés `acc.hour_required` et `acc.hour_invalid`, déjà traduites) ;
  libellés et aide en clés neuves `nouveau.checkin`, `nouveau.checkout`,
  `nouveau.heures_aide` (fr, en, es).
- **S9 — une seule page de création.** Redirection déclarative
  `/pages/biens-nouveau` → `/logements/nouveau` dans `vercel.json`
  (décision 8). Les tests qui tenaient l'ancienne page vivante
  (`tests/bascule-logements-v5.test.js`, `tests/pages-non-delegables.test.js`,
  `tests/logements-liste-dom.test.js`) suivent, chacun disant pourquoi.
- **S10 — l'inscription aussi** (décision 9). Chaque logement saisi à
  l'étape « Vos biens » porte deux champs `type="time"`, `required`, vides ;
  le bouton « Créer mes biens » reste désactivé tant qu'ils ne sont pas
  remplis (même forme `HH:MM` que l'écran de création), et le `POST` envoie
  `checkin_time` et `checkout_time`. La page reste en français, comme le reste
  de l'inscription.
- **Hors de ce lot, et pourquoi** : un logement Beds24 n'est pas créé ici —
  il naît de la synchronisation, qui remplit ses heures vides (S3) ; un
  logement existant sans heures reste « À compléter » (décision 4).

### 8.3 Inventaire de l'écran de création

Tous les champs existants sont conservés à l'identique ; deux champs sont
ajoutés (heures), sur l'écran de création et à l'étape « Vos biens » de
l'inscription. L'ancienne page de création est **retirée par redirection**
(décision 8) : elle ne portait aucune fonction que la nouvelle n'a pas.

### 8.4 Case performance

1. Un écran = un endpoint : sans objet, la création reste UN `POST`.
2. Donnée non urgente : sans objet.
3. Cache : sans objet (formulaire de saisie).
4. `private, no-store` : inchangé, l'endpoint le pose déjà.
5. Fichiers statiques versionnés : sans objet. Aucun fichier touché n'est
   en cache longue durée : `vercel.json` ne la donne qu'aux polices et aux
   dictionnaires i18n, et ces derniers sont lus avec `?v=<empreinte>` de tous
   les `.json` déployés — les trois clés neuves arrivent donc sans vieux
   dictionnaire servi.
6. Lecture tronquée : sans objet, aucune lecture ajoutée.
7. Budget : inchangé — aucun appel ni aucune requête en plus (validation en
   mémoire, deux colonnes de plus dans le même `INSERT`).
8. Mesure avant / après : 1 appel, mêmes requêtes Supabase et mêmes appels
   partenaire, des deux côtés ; seul le refus `heure_*` en a **moins** (zéro
   appel au partenaire, au lieu des six au moins d'une création —
   `properties`, `room_types`, `rate_plans`, `availability`, deux fois
   `applications/install` —, plus les tarifs dérivés).

### 8.5 Tests

- Serveur : sans heure, heure vide, heure illisible → 400 avec le bon code,
  **et aucun appel au partenaire** ; « 16h » et « 16:00:00 » écrits « 16:00 »
  dans l'`INSERT` ; un membre non titulaire reste refusé en 403 avant.
- Écran : deux champs `time` requis et vides ; refus de saisie sans heure ;
  le `POST` porte `checkin_time` et `checkout_time`.
- Redirection de l'ancienne page.
- Inscription : un bien neuf s'ouvre sans heure et ne peut pas partir ainsi ;
  heures exigées à la forme `HH:MM`, jamais plus permissive que le serveur ;
  le `POST` les envoie (`tests/onboarding-heures.test.js`, qui exécute la
  règle de validation de la page).
- Chaque test neuf qui porte la règle rougit contre `f8d5d2af` (contre-épreuve
  hors de l'arbre). Deux tests du banc serveur restent verts contre lui, et
  c'est leur rôle : ils gardent ce qui ne doit PAS changer (le 403 du membre
  passe avant les heures ; un nom manquant parle avant elles).

## 9. Relecture 1 (23 novembre 2026) — rapport recopié tel quel

Agent distinct, lecture seule. Arbre `/home/claude/hotesmart-heures`, branche
`logement-heures`, plage
`7a558b4b8eab2dbf746e77b6b74c024df77e4d1e..1d5fe10cd27931ba0caf66390a20ee5d003800df`.
Trace sur disque : `/home/claude/revues/heures-logement-relecture-1.md`.

# Relecture 1 — lot « heures du logement » (étape 1)

- **Arbre lu** : `/home/claude/hotesmart-heures` (rien lu dans `/home/claude/hotesmart` ni dans un autre worktree)
- **Branche** : `logement-heures`
- **SHA de tête lu** (`git rev-parse HEAD`) : `1d5fe10cd27931ba0caf66390a20ee5d003800df`
- **Plage** : `7a558b4b8eab2dbf746e77b6b74c024df77e4d1e..1d5fe10cd27931ba0caf66390a20ee5d003800df` (2 commits, 25 fichiers)
- Tests, mutations et contre-épreuves faits sur des copies `git archive` dans `/tmp/revue-heures`, plus un clone temporaire pour les 2 fichiers de test qui appellent `git`. `git status --short` est vide à la fin.

**Aucun constat de sécurité.** Vérifié : la garde « titulaire » passe avant toute lecture. Le bien est résolu dans les biens du compte, archivés exclus. L'`update` est filtré par `id` + `user_id` + `archive_le is null`. La bascule `bienId` ne va que vers le compte de l'appelant. Tout ce qui est rendu passe par `esc` (aucun XSS). Les références texte et les UUID ne sont jamais comparés entre eux : `provider_property_id` est lu en texte dans `cron-access`, `String(ref)` sert pour `knowledge` dans le script, l'UUID sert pour `properties` dans l'endpoint.

Mesures : suite complète sur la tête, **9247 tests, 9244 verts**. Les 3 rouges viennent de l'archive sans `.git` (`reponse-partenaire-execution` ×2, `v2-marche-aucune-ecriture-calendrier` ×1, qui appellent `git show` / `git diff`) ; ils sont **16/16 verts** dans un clone du même SHA. À horloge décalée (J+0, 5, 15, 40, 60, 200, 400), les 7 fichiers de test touchés rendent 146/146 à chaque palier. Contre-épreuve : les tests du lot, lancés contre le code de base, rougissent. Seuls `lib/heures-logement.js` neuf et `tests/heures-logement.test.js` sont ajoutés à la copie. On obtient 10 rouges sur 13 dans `heures-logement.test.js` (les 3 verts : `normaliserHeure`, `planDeReprise`, et « archivé », ce dernier rougit sous mutation), 4 dans `connaissance-ecran`, 4 dans `beds24-props-adresse-fiche`, 2 dans `booking-changes-dispatch`, 1 dans `balises`, 1 dans `connaissance`, 1 dans `cron-messages-placeholders`.

## Constats

1. **Défaut — envoi au voyageur, ordre déploiement / reprise non écrit.** Fichiers : `lib/balises.js:80-83` (`fiche: true`), `scripts/reprendre-heures-fiche.js`, `docs/specs/spec-heures-logement.md` §4.
   **Après le déploiement et avant le `--go`**, les biens dont l'heure n'est que dans la base perdent cette heure. Mesuré sur un bien comme Cœur de vie 23 (base 18:00 / 12:00, fiche vide). Messages programmés : « départ 10:00 » au lieu de 12:00. Message du code : « départ 10:00 ». Fenêtre du code : fin à 12:00 au lieu de 13:00. L'IA dit aussi 10:00. Établi par un script qui compare `remplacerBalises` et `buildMessageDetaille` sur la base et sur la tête.
   **Dans l'ordre inverse (reprise avant le déploiement), une heure est perdue pour de bon** sur un bien Beds24. L'ancien `syncPropertyHours` réaligne la fiche sur Beds24 à chaque cycle. Le script, lui, a déjà supprimé la ligne de base.
   La spec dit seulement « lancé hors du merge, sur le go de Thierry ».
   **Correction** : écrire l'ordre dans la spec : déploiement vérifié au SHA, puis reprise à blanc, puis `--go` dans le même quart d'heure, avant le prochain envoi programmé. Une autre option : une reprise en deux temps, avec un mode copie seule (aucune suppression) avant le merge et la suppression après.

2. **Défaut — S3 cassable par une heure de fiche hors « HH:MM ».** Fichier : `lib/balises.js:407-413`.
   `heureDeLaFiche` rend la valeur brute (trim seulement), alors que la fenêtre (`combineDateAndTime`) découpe sur « : ». Exemple mesuré : une fiche à « 11h » donne un message « Depart 11h » et une fin de code à `2026-12-03T00:00:00Z`. Le code meurt donc à 01:00 le jour du départ, dix heures avant le départ annoncé.
   Ce cas est atteignable de deux façons. Par les valeurs héritées jusqu'au `--go` (action `normaliser`). Et pour toujours par les `fiche_illisible`, que la reprise laisse en place.
   Les chemins ne sont pas non plus homogènes. Le chemin Beds24 normalise (`cron-beds24-props.js:54-55`). Channex, le dispatcher et `cron-access` envoient la valeur brute (« 16:00:00 » part telle quelle). L'avertissement Airbnb se tait sur « 18:00:00 ».
   **Correction** : `heureDeLaFiche` rend `normaliserHeure(v)`. Une valeur illisible devient `null`, donc le défaut, des deux côtés. Ajouter un test : une fiche à « 11h » donne un message et une fenêtre cohérents.

3. **Défaut — test : la fenêtre du code du générateur n'est couverte par aucun test.** Fichiers : `lib/cron-arrival-code.js:348`, `tests/heures-logement.test.js`.
   Mutation : `fenetreDuCode(todayArrival.departure, knowledge.checkout)` (retour à la base). Résultat : **548/548 verts** sur `heures-logement` et sur les 15 fichiers qui chargent `cron-arrival-code`, `cron-channel-props` ou `cron-access`. Seul le rafraîchissement (`cron-access`) est testé. Or §7 demande « la fenêtre finit à l'heure de départ de la fiche, la même que celle du message qui porte le code ».
   Même trou pour `pinAlertDue` (`:72`) : la mutation reste verte.
   **Correction** : un test qui traverse `processArrivalCodes`, avec les doubles de `tests/arrival-code-adresse-fiche.test.js`. Il pose une fiche à 12:00 et une base à 09:00, puis vérifie que `ends_at` du claim vaut départ + 13:00 Paris et que le texte dit 12:00.

4. **Défaut — envoi au voyageur, un appelant de `replisDuBien` laissé à l'ancien contrat.** Fichier : `lib/balises.js:397-398`. Appelant lu hors du diff : `scripts/rejouer-message-offline.js:207-213`.
   Le script de rejeu construit `property` avec `checkInStart: k.checkin || bien.checkin_time` et sans `checkin_time` / `checkout_time`. Il le passe ensuite à `generateAutoMessage`, puis à `replisDuBien`. Mesuré : `replisDuBien({ checkInStart: '15:00', checkOutEnd: '12:00' })` rend `checkin: null, checkout: null`. Le brouillon rejoué dit donc 18:00 / 10:00, quelle que soit la fiche, puis part tel quel avec `--execute`.
   **Correction** : poser `checkin_time: bien.checkin_time, checkout_time: bien.checkout_time` dans ce script, ou le citer en §7 bis.

5. **Défaut (écart à la spec, écran) — « Enregistrer inactif sur un champ vide » n'est pas codé.** Fichier : `shared/accueil-voyageur.js:88-95`. Appelant lu : `pages/logement.html` `enregistrerAccueil`.
   Le bouton est `type="button"` hors de tout formulaire, donc `required` ne bloque rien. Un champ vide part au serveur, qui répond 400 `heure_obligatoire`. La page affiche alors `fiche.accueil_echec`, « L'info n'a pas été enregistrée. Réessayez. ». C'est aussi le message affiché pour `heure_illisible` et pour le 409 `bien_indisponible`. L'hôte réessaie sans savoir pourquoi.
   **Correction** : désactiver le bouton tant que le champ heure est vide (écouteur `input`), et donner un message propre à chacun des trois codes.

6. **Mineur — Beds24 : le générateur et le rafraîchissement peuvent diverger quand la fiche est vide.** Fichiers : `lib/cron-access.js:112-119`, `lib/booking-changes-dispatch.js:128-131`, `lib/cron-beds24-props.js:54-66`.
   L'envoi Beds24 lit « fiche, sinon heure Beds24 ». Le rafraîchissement du code et le dispatcher lisent la fiche seule. Si la matérialisation est sautée (archives ou clés migrées illisibles : `materializeBeds24Properties` sort avant `syncPropertyHours`), la fiche reste vide. Le code d'arrivée finit alors à H Beds24 + 1 h, le code rafraîchi à 12:00. Avec une heure Beds24 de 12:30, le code rafraîchi finit **avant** le départ annoncé. De même, `booking_confirmed` dit 18:00 quand le message d'arrivée dit l'heure Beds24.
   Le cas est étroit : une seule synchro réussie remplit la fiche.
   **Correction** : l'écrire dans la spec (S3, S4), ou faire lire au rafraîchissement le même repli que la décoration.

7. **Mineur — « Hors IA » : l'écran et l'IA divergent, et la reprise efface sans montrer.** Fichiers : `lib/connaissance.js:194`, `scripts/reprendre-heures-fiche.js:61`.
   Tant qu'une ligne `checkin` avec `lisible_par_ia=false` reste en base, `buildKnowledgeText` (`lib/cron-classify.js:1618`, lu hors du diff) retire l'heure de la fiche à l'IA. Le test `tests/connaissance-page.test.js:121`, non modifié, l'exige. Pendant ce temps, l'écran montre l'heure sans cadenas (`horsIa: false`).
   La reprise supprime ces lignes sans lire `lisible_par_ia`. L'IA se met donc à annoncer une heure que l'hôte lui avait cachée, sans que personne ne le voie (S6).
   **Correction** : sélectionner `lisible_par_ia` dans le script et ajouter ces lignes à « À montrer à Thierry ».

8. **Mineur — reprise : écriture sans condition, et `--go` non testé.** Fichier : `scripts/reprendre-heures-fiche.js:90-104`.
   L'`update` ne vérifie pas que la fiche vaut encore ce que le plan a lu. Si l'hôte saisit son heure dans la nouvelle fiche entre la lecture et l'écriture, l'heure de la base l'écrase (actions `copier` et `ecart`).
   Les lignes de base sans logement correspondant ne sont ni comptées ni montrées.
   L'ordre des gestes est juste à la lecture (la fiche d'abord, la suppression seulement si `data` est revenu). Mais seul le plan pur est testé : « à blanc n'écrit rien » et « `--go` copie puis supprime » (§7) ne le sont pas.
   **Correction** : conditionner l'`update` par `.is(col, null)` pour `copier` ou par `.eq(col, ficheBrute)` sinon (même geste que la synchro Beds24), compter les lignes orphelines, et ajouter un test du script avec un double Supabase.

9. **Mineur — restes dans le diff.**
   - `lib/cron-arrival-code.js:347` : `const knowledge = …` n'est plus lu dans `ensureCodeCreated`. C'est une variable morte, et une lecture de `knowledge` pour rien si `connaissance` manque.
   - `lib/message-builder.js:32-36` : le commentaire dit encore « ici l'horaire de repli vient de la RÉSERVATION … là-bas du BIEN ». C'est faux depuis le lot.

10. **Mineur — exactitude de la spec.** Fichier : `docs/specs/spec-heures-logement.md`.
    - §2.2 annonce un refus `heure_dans_la_fiche`. Le code écrit dans la fiche (§4) et ce code d'erreur n'existe nulle part.
    - §2.1 et §4 : « Enregistrer inactif » n'est pas codé (constat 5).
    - §3 S3 : « l'heure d'ouverture du code garde son repli 15:00 » est inexact. Le code s'ouvre à l'instant (`startsAt = maintenant`) ; 15:00 est l'arrivée supposée par `pinAlertDue` pour régler le délai d'alerte.
    - §6.7 : « dans la ligne du bien déjà lue … une requête de moins par code » est faux. `cron-access` fait sa propre lecture (`:113-117`) après celle du kill-switch, et §6.8 dit d'ailleurs 1 → 1.
    - §5 : « Cadenas Hors IA retiré » est vrai pour l'écran, pas pour l'IA tant que la ligne existe (constat 7).
    - §7 : le test du code d'accès ne couvre que le rafraîchissement (constat 3).
    - L'ordre déploiement / reprise manque (constat 1).

Vu sans constat :
- `.or('col.is.null,col.eq.')` : la grammaire de PostgREST accepte une valeur vide. Ce n'est pas éprouvé contre une vraie base.
- La règle « en vente » (`pastillesDesCanaux`, état `vente`) est bien importée.
- Les trois fichiers i18n ont 1643 clés (`scripts/i18n-check.js` vert).
- `--warn` existe dans `theme.css`.
- Les tests retournés gardent une intention juste. Aucun test n'a été supprimé : les 3 `test(` retirés sont renommés et inversés.

Rapport écrit dans `/home/claude/revues/heures-logement-relecture-1.md`.

### Ce qui en est fait

Aucun constat de sécurité. Lot « envoi au voyageur » : une relecture de plus,
limitée au diff de ces correctifs, et c'est la dernière.

1. Reprise en deux temps : `--copier` avant le merge, `--go` dans le quart
   d'heure après le déploiement (§4 bis, en-tête du script).
2. `heureDeLaFiche` rend `normaliserHeure(v)` ; test « fiche à 11h » : message
   et fenêtre à 11:00.
3. Tests du générateur (`processArrivalCodes` : fin du code = départ de la
   fiche + 1 h, base ignorée) et de l'alerte PIN (`pinAlertDue`, exportée pour
   lui).
4. `scripts/rejouer-message-offline.js` pose `checkin_time` / `checkout_time`
   de la fiche.
5. Bouton inactif sur un champ heure vide (`etatBoutonHeure`, branché sur
   `change` — la page interdit `input` —, à l'ouverture, après un refus ; Entrée
   suit le bouton) ; un message par refus (`cleRefusInfo` : obligatoire,
   illisible, logement plus en service). Deux clés i18n.
6. Écrit en S3 comme cas étroit assumé.
7. La reprise lit `lisible_par_ia` et montre ces lignes avant d'écrire.
8. Écriture conditionnelle (vide pour une copie, la valeur lue sinon), geste
   « sauté » dit, lignes orphelines comptées ; `executerReprise` sorti dans
   `lib/heures-logement.js` et testé (`--go`, `--copier`, fiche changée).
9. Variable morte retirée ; commentaire de `message-builder` corrigé.
10. Spec corrigée (§2.1, §2.2, S3, §5, §6.7, §7, §4 bis).

## 10. Relecture 2, la dernière (23 novembre 2026) — rapport recopié tel quel

Agent distinct, lecture seule. Lot « envoi au voyageur » : relecture limitée au
diff des correctifs de la relecture 1. Arbre `/home/claude/hotesmart-heures`,
branche `logement-heures`, plage
`1d5fe10cd27931ba0caf66390a20ee5d003800df..05dc8d547a5ea6c697d8fe093ad4cf6c10b48705`.
Trace sur disque : `/home/claude/revues/heures-logement-relecture-2.md`. Ce
qu'elle trouve se corrige sans nouvelle relecture.

# Relecture 2 (dernière) — lot « heures du logement », diff des correctifs

- **Arbre lu** : `/home/claude/hotesmart-heures`. Rien n'a été lu dans `/home/claude/hotesmart` ni dans un autre worktree.
- **Branche** : `logement-heures`
- **SHA de tête lu** (`git rev-parse HEAD`) : `05dc8d547a5ea6c697d8fe093ad4cf6c10b48705`
- **Plage** : `1d5fe10cd27931ba0caf66390a20ee5d003800df..05dc8d547a5ea6c697d8fe093ad4cf6c10b48705` (1 commit, 14 fichiers).
- **Copies de travail** : tests, mutations et contre-épreuves sont faits sur des copies `git archive` dans `/tmp/revue2`. Les 2 fichiers de test qui appellent `git` ont tourné dans un clone temporaire du même SHA. Une sonde Chrome a tourné dans `/tmp/revue2/chrome`. `git status --short` du worktree est vide à la fin.
- **Appelants lus hors de la plage** (lecture seule, jamais cités comme fichiers fautifs) : `lib/cron-beds24-props.js`, `lib/cron-access.js`, `lib/connaissance.js`, `lib/logement/lecture.js`, `api/ecran/connaissance.js`, `shared/api-client.js`, `shared/connaissance-vue.js`, `lib/moteur-creation.js`, `api/book-public.js`.

**Aucun constat de sécurité.** Les gardes ne bougent pas. L'`update` de la reprise reste filtré par `id` + `user_id` + `archive_le is null`. Le `delete` est filtré par `id` + `user_id` + référence texte. Le refus est affiché par `textContent`, donc pas de XSS.

## Mesures

- **Suite complète sur la tête** : 9256 tests, 9253 verts. Les 3 rouges sont ceux qui appellent `git` (`reponse-partenaire-execution` ×2, `v2-marche-aucune-ecriture-calendrier` ×1). Dans un clone du SHA, ils font 16/16.
- **Horloge décalée** : les 2 fichiers de test touchés font 89/89 à HEURES = 0, 3, 6, 9, 12, 14, 15, 18, 20, 22, 23 et à JOURS = 5, 15, 40, 60, 200, 400. `heures-logement` fait 20/20 aux deux changements d'heure (JOURS = 124 à 126 et 341 à 342, croisés avec HEURES = 0, 2, 10, 20).
- **Contre-épreuve** (tests de la tête lancés contre le code de `1d5fe10c`) : 9 rouges, les n° 9, 15 à 20, 88 et 89.
  - Le test 14 (fenêtre du générateur) est vert contre `1d5fe10c`, ce qui est normal : ce code lisait déjà la fiche. Sous mutation (retour à `connaissance.checkout`), il rougit. Le constat 3 est fermé pour la fenêtre.
  - Le test 16 (`pinAlertDue`) rougit contre `1d5fe10c` seulement parce que la fonction n'y est pas exportée (voir constat 2).
- **Chrome 153 headless**, frappes réelles envoyées par CDP sur un `input type="time"` :
  - taper « 1600 » émet `input` puis `change` avec la valeur « 16:00 » ;
  - un Backspace émet `input` puis `change` avec la valeur « » (vide).

  La page a donc raison de se brancher sur `change`. Firefox et Safari n'ont pas été éprouvés.
- **i18n** : `scripts/i18n-check.js` donne 1645 clés dans les 3 langues.
- **Cycle de `require`** : aucun. `lib/heures-logement.js` ne requiert rien.
- **Appelants de `heureDeLaFiche`** : `cron-arrival-code` (lignes 72 et 347), `cron-access` (ligne 119), `message-builder`, et `replisDuBien`. Par `replisDuBien` passent ensuite `labo-ia`, `simulate`, `guestflow-proposer`, `ecran/connaissance`, `cron-classify`, `cron-messages`, `logement/lecture` et le script de rejeu. Aucun ne comptait sur la valeur brute. La normalisation corrige même deux effets de bord :
  - le `value` d'un `input type=time` était vidé sur « 16h » ;
  - l'avertissement Airbnb se taisait sur « 18:00:00 ».

## Constats

1. **Défaut — envoi au voyageur : `--go` ramène l'heure de la base par-dessus une heure tapée dans la NOUVELLE fiche après le déploiement.** Fichiers : `lib/heures-logement.js:107` (`ecart` → `ecrire = base`) et `:149`, `scripts/reprendre-heures-fiche.js:98`, `docs/specs/spec-heures-logement.md:183-185` (§4 bis).
   - **Le scénario.** On lance `--copier`, puis le merge. Pendant la recette, Thierry tape 16:00 dans le nouveau bloc, par exemple pour voir l'avertissement Airbnb disparaître sur Cœur de vie 23. La ligne de base reste à 18:00 : le nouveau writer ne la retire pas.
   - **Ce que fait `--go` dans le quart d'heure.** Il relit, classe la ligne en `ecart`, puis écrit 18:00 sous la condition `.eq(col, '16:00')`. Cette condition est vraie, puisque c'est la valeur qu'il vient de lire. Il retire ensuite la ligne de base.
   - **Mesure** (double qui applique les filtres, `/tmp/revue2/demo/ecart.js`) : le plan donne `ecart → 18:00` ; le bilan donne 1 écrite, 2 supprimées, 0 sautée ; la fiche vaut 18:00 après le `--go`. Le message et la fenêtre du code suivent 18:00.
   - **Ce que la condition protège, et ce qu'elle ne protège pas.** Elle ne couvre que les millisecondes entre la lecture et l'écriture. Après le déploiement, un `ecart` est ambigu : la fiche peut être plus récente que la base. La spec promet pourtant « une heure saisie entre-temps n'est jamais écrasée ».
   - **Le piège du « SAUTÉ ».** Après un geste sauté, relancer `--go` (le geste naturel) produit le même écrasement.
   - **Ce que voit Thierry.** L'écart s'affiche à blanc, mais l'outil n'offre aucun moyen de garder la fiche.
   - **Correction** : après le déploiement, ne pas écrire les `ecart`. Options :
     - `executerReprise(…, { ecarts: false })` pour `--go`, qui liste les écarts, et un drapeau explicite pour les appliquer un par un ;
     - ou faire retirer la ligne de base de la clé par le writer de l'heure, qui est hors plage. Cela fermerait aussi l'écart « Hors IA » ;
     - au minimum, écrire en §4 bis « aucune heure modifiée dans le nouveau bloc avant le `--go` » et corriger la phrase.

2. **Défaut (test) — le test de `pinAlertDue` ne garde son intention que de 23 h à 14 h, heure de Paris.** Fichiers : `tests/heures-logement.test.js:378`, `lib/cron-arrival-code.js:70`.
   - **La mutation.** On fait ignorer la fiche : `todayArrival.checkInStart || '15:00'`.
   - **Le résultat.** Elle est rouge à HEURES = 0, 4, 8, 9, 12, 13 et 23. Elle est **verte** à HEURES = 14, 15, 18 et 21 (horloge décalée, lancée à 00:33 Paris).
   - **La cause.** « loin » vaut maintenant + 10 h. Dès 14 h, ce moment passe au lendemain. La date de « loin » combinée à l'heure de « proche » donne alors une arrivée dans environ 25 h : le seuil est le même (30 min) et l'assertion ne distingue plus rien. Le second cas n'attrape la mutation qu'avant 9 h (15:00 doit être à plus de 6 h).
   - **Correction** : rendre l'horloge injectable (`pinAlertDue(code, sejour, bien, maintenant = new Date())`, comme `fenetreDuCode`) et figer les dates du test, selon la règle du dépôt.

3. **Mineur — Beds24 avec une fiche illisible : le « cas étroit » de S3 est permanent, et l'écran dit faux.** Fichiers : `lib/balises.js:413-419`, `docs/specs/spec-heures-logement.md:114-118`. Appelant lu : `lib/cron-beds24-props.js:54-55, 257-259`.
   - **Le cas.** Une fiche « 4pm » rend `null` par `heureDeLaFiche`. Mais l'objet Beds24 porte `checkoutFiche = normaliserHeure('4pm') || heure Beds24`.
   - **Ce que reçoit le voyageur.** Le message d'arrivée et son code disent l'heure Beds24. Le code rafraîchi (`cron-access`) finit à 12:00, soit le défaut 11:00 + 1 h : il finit avant le départ annoncé dès que l'heure Beds24 dépasse 12:00. Le message au changement de réservation dit 10:00.
   - **Ce que dit l'écran.** « À compléter — le voyageur reçoit 10:00 par défaut », ce qui est faux sur ce chemin. Pour un logement Channex, en revanche, l'écran dit vrai.
   - **Pourquoi c'est permanent.** `syncPropertyHours` ne remplit que le vide, et « 4pm » n'est pas vide. Et la reprise laisse `fiche_illisible` en place. Or S3 dit « une seule synchro réussie […] referme l'écart » : c'est faux dans ce cas.
   - **Ce qui va mieux.** Avant le correctif, ce code mourait à 01:00. C'est donc un mieux, mais pas une fermeture.
   - **Correction** : dans S3, nommer ce cas et exiger que chaque `fiche_illisible` listée à blanc soit corrigée à la main avant le `--go`. Ou bien, dans le fichier hors plage, ne pas retomber sur Beds24 quand la fiche est non vide.

4. **Mineur — reprise : une fiche faite d'espaces n'est jamais copiée, et le motif affiché est faux.** Fichier : `lib/heures-logement.js:95` contre `:149` et `:152`.
   - **Le décalage.** `ficheVide` repose sur un `trim`, donc « » donne `copier`. Mais la condition `or(col.is.null,col.eq.)` ne retient pas « ».
   - **La conséquence.** Le geste est « SAUTÉ — la fiche a changé depuis la lecture » à chaque passage, la ligne de base reste, et le code de sortie vaut 0.
   - **Correction** : pour une copie, conditionner sur la valeur lue elle-même (`.is(col, null)` si elle est `null`, sinon `.eq(col, ficheBrute)`). Envisager aussi un code de sortie non nul quand `--go` saute un geste.

5. **Mineur — l'affichage « À montrer à Thierry » masque l'action.** Fichier : `scripts/reprendre-heures-fiche.js:91-93`.
   - Une ligne à la fois `ecart` (ou `illisible`) et cachée à l'IA s'affiche seulement « cachée à l'IA, la retirer la lui rend ». L'écart disparaît du résumé ; il reste dans la ligne détaillée.
   - Pour une ligne `illisible`, la phrase est fausse : elle n'est jamais retirée.
   - **Correction** : afficher l'action **et** la mention.

6. **Mineur (test) — « le bouton suit le champ après un refus » n'est pas asserté.** Fichiers : `pages/logement.html:629-634`, `tests/logement-page-dom.test.js:1345`.
   - **La mutation.** Dans le `finally`, on place `etatBoutonHeure` avant la boucle qui réactive les boutons. Résultat : 69/69 verts, alors qu'en vrai le bouton est réactivé sur un champ vide après un refus.
   - Le test porte ce comportement dans son titre mais n'assert jamais `disabled`. Le câblage `change` / Entrée n'est tenu que par des expressions régulières sur le source.
   - **Correction** : asserter `bouton.disabled === true` après un refus `heure_obligatoire` sur un champ vide.

7. **Mineur (test) — dans le test « 11h », la moitié « fenêtre » est vide de sens.** Fichier : `tests/heures-logement.test.js:363`.
   - `fenetreDuCode(depart, '11:00')` donne la même fenêtre que le défaut (`null` → 11:00). Une mutation qui ferait ignorer la fiche par la fenêtre resterait verte ici ; seul le test 14 l'attrape.
   - **Correction** : prendre « 12h30 ».

8. **Mineur — restes.**
   - `lib/cron-arrival-code.js:316` : le paramètre `connaissance` de `ensureCodeCreated` est désormais mort, et le commentaire de l'appelant (`:997-998`, « le repasser évite un rechargement ») est périmé.
   - `lib/balises.js:35-37` : le `require` est inséré entre le commentaire « Sentinelle posée quand le code… » et `UNRESOLVED_CODE`, qu'il décrit.

9. **Mineur — exactitude de la spec.** Fichier : `docs/specs/spec-heures-logement.md`.
   - §5 ligne 199 : « Repli 15:00 d'ouverture du code d'accès » contredit S3 corrigé. Le code s'ouvre à sa création ; 15:00 est l'arrivée supposée par l'alerte.
   - §7 ligne 242 : « à blanc n'écrit rien » n'est couvert par aucun test (seul `executerReprise` l'est).
   - §4 bis ligne 176 : « rien ne change pour le voyageur » est inexact. D'anciens lecteurs de la fiche montrent l'heure copiée dès `--copier` : l'e-mail de confirmation de réservation directe (`lib/moteur-creation.js:412-413`) et la page publique (`api/book-public.js:56-57`). Le changement va dans le bon sens, mais l'affirmation est fausse.
   - §4 lignes 152-160 : ne citent ni `executerReprise` ni `--copier`.

10. **Mineur, pré-existant (hors correctifs, mais dans le même bloc modifié).** Fichier : `scripts/rejouer-message-offline.js:213`.
    - `address: k.adresse || bien.address` : la base passe en premier, et l'adresse est sans code postal ni ville. Le cron, lui, envoie l'adresse de la fiche seule, assemblée.
    - Le brouillon rejoué peut donc différer de ce que le cron enverrait, et partir tel quel avec `--execute`.
    - **Correction** : `address: bien.address`, et ajouter `zip_code` et `city` au `select` et à l'objet.

## Correctifs vérifiés sans constat

- **Constat 2** : `heureDeLaFiche` rend `normaliserHeure(v)`. Le message et la fenêtre suivent la même valeur.
- **Constat 3** : le test 14 rougit sous la mutation de la fenêtre. Pour `pinAlertDue`, voir le constat 2 ci-dessus.
- **Constat 4** : le rejeu porte `checkin_time` / `checkout_time`. `bien` les sélectionne bien.
- **Constat 5** : `cleRefusInfo` lit `erreur.message`. `shared/api-client.js:62` y met bien `data.error`, c'est-à-dire le code du serveur (`heure_obligatoire`, `heure_illisible`, `bien_indisponible`). `erreur.code` porte la même chose et serait le champ prévu « pour décider » (nit). Le 403 passe avant. Le 409 a son message. Les erreurs réseau et le HTML gardent le message générique.
- **Constat 7** : `lisible_par_ia` est lu et montré.
- **Constat 8** : l'ordre est fiche, puis ligne de base, puis suppression seulement si la fiche est écrite. `--copier` ne supprime rien. `--go` et `--copier` ensemble sont refusés. Les lignes orphelines sont comptées ; une ligne de logement archivé n'est pas comptée orpheline. `identique` sans écriture supprime la ligne sans `update`. `identique` et `normaliser` avec écriture conditionnent sur la valeur brute exacte : pour une valeur avec espaces, postgrest-js encode et PostgREST décode sans `trim`, ce qui n'est pas éprouvé contre une vraie base. L'unicité `(user_id, property_id, type, key)` exclut les doublons de lignes.
- **Constat 9** : aucune référence à `knowledge` ne reste dans le corps de `ensureCodeCreated`, donc pas de `ReferenceError`. Le commentaire de `message-builder` est juste.
- **« Le remplir »** (`shared/connaissance-vue.js`) n'a ni `etatBoutonHeure` ni `cleRefusInfo`. Un éditeur d'heure ne peut pas s'y ouvrir : les heures ont un défaut, donc ne sont jamais « manquantes ».

Rapport écrit dans `/home/claude/revues/heures-logement-relecture-2.md`.

### Ce qui en est fait

Aucun constat de sécurité. Tout est corrigé, sans nouvelle relecture.

1. Le writer de l'heure (`api/ecran/connaissance.js`) retire la ligne de base
   de cette heure **avant** d'écrire la fiche ; un échec du retrait rend 500
   sans écrire. Une heure tapée dans le nouveau bloc ne laisse donc rien que
   `--go` puisse remettre. §2.2, §4, §4 bis, §6.7-8, en-tête du script.
2. `pinAlertDue(…, now = new Date())` ; test en dates figées (10 décembre 2026,
   9 h à Paris), code réclamé il y a 10 min : la fiche à 19:00 contre la
   réservation à 10:00, la fiche à 10:00 contre le repli 15:00, et une fiche
   illisible.
3. `lib/cron-beds24-props.js` : une fiche non vide mais illisible donne `null`
   (le défaut partout), jamais l'heure Beds24 ; test. S3 nomme le cas et §4 bis
   exige de corriger chaque `fiche_illisible` avant le `--go`.
4. L'écriture de la reprise exige la valeur lue elle-même (`is null` ou
   `eq` brute) pour toutes les actions ; test « fiche faite d'espaces ». Le
   script sort en code 2 sur un geste sauté.
5. « À montrer à Thierry » affiche l'action **et** la mention ; « la retirer
   la lui rend » seulement quand la ligne sera retirée.
6. Test de la page : bouton inactif après un refus `heure_obligatoire` sur un
   champ vide.
7. Test « 12h30 » au lieu de « 11h », et la fenêtre comparée au défaut.
8. Paramètre `connaissance` de `ensureCodeCreated` et commentaire de
   l'appelant retirés ; `require` remonté au-dessus du commentaire
   « Sentinelle ».
9. Spec : §5 (repli 15:00 de l'alerte), §7 (à blanc testé : le script exporte
   `lancer`, éprouvé avec un double), §4 bis (les deux anciens lecteurs de la
   fiche), §4 (`executerReprise`, `--copier`, codes de sortie). Statut passé à
   « validée ».
10. `scripts/rejouer-message-offline.js` : l'adresse de la fiche seule, avec
    code postal et ville, comme le cron.

## 11. Relecture 1 de l'étape 2 (2 décembre 2026) — rapport recopié tel quel

Agent distinct, arbre `/home/claude/hotesmart-heures-creation`, branche
`logement-heures-creation`, plage
`f8d5d2af81cf769e722a4693085825e9aae797a9..e08c1a2ab4621eb854caaabcc110d1a29423b352`.
Les quinze fichiers qu'elle cite sont ceux de `git diff --name-only` de la
plage. Aucun constat de sécurité : les quatre mineurs sont corrigés **sans
nouvelle relecture** (règle « une review par commit » ; le lot ne touche pas
l'envoi au voyageur). Trace sur disque :
`/home/claude/revues/heures-creation-relecture-1.md`.

Revue de la plage `f8d5d2af..e08c1a2a` : **aucun constat de sécurité ni de défaut fonctionnel**. J'ai relevé 4 constats mineurs, dont un trou de test mesuré : si on inverse l'arrivée et le départ, aucun test ne rougit. Je n'ai rien modifié ni commité.

# Relecture — étape 2 des heures du logement (création)

- **Arbre** : `/home/claude/hotesmart-heures-creation`
- **Branche** : `logement-heures-creation`
- **HEAD lu** : `e08c1a2ab4621eb854caaabcc110d1a29423b352`
- **Plage** : `f8d5d2af81cf769e722a4693085825e9aae797a9..e08c1a2ab4621eb854caaabcc110d1a29423b352` (un seul commit)
- **Fichiers de la plage** : `api/channel-property.js`, `docs/specs/spec-heures-logement.md`, `pages/logement-nouveau.html`, `pages/onboarding.html`, `shared/i18n/en.json`, `shared/i18n/es.json`, `shared/i18n/fr.json`, `shared/logement-nouveau.js`, `tests/bascule-logements-v5.test.js`, `tests/logement-creation-heures.test.js`, `tests/logement-nouveau-dom.test.js`, `tests/logements-liste-dom.test.js`, `tests/onboarding-heures.test.js`, `tests/pages-non-delegables.test.js`, `vercel.json`

## Mesures

- **Fichiers de test touchés** : 140 tests, 140 verts.
- **Suite complète sur HEAD** : 9754 tests, 9754 verts, 0 rouge.
- **`node scripts/i18n-check.js`** : 1794 clés en fr, en et es. Les clés `acc.hour_required` et `acc.hour_invalid` existent déjà dans les trois langues.
- **Contre-épreuve** (`git archive f8d5d2af` dans `/tmp`, nouveaux tests copiés dedans) :
  - `logement-creation-heures` : 5 rouges sur 7.
  - `onboarding-heures` : le fichier échoue au chargement.
  - `logement-nouveau-dom` : 5 rouges.
  - `logements-liste-dom` : 1 rouge.

## Vérifié sans constat

- **`api/channel-property.js`, création (l. 1408-1487)** : l'ordre est le bon.
  1. Garde de droit, puis refus 403 au membre non titulaire.
  2. Validations existantes.
  3. Les deux heures : 400 `heure_obligatoire` ou `heure_illisible`, avec le champ nommé.
  4. Seulement ensuite, le premier `channelCall` (l. 1495).
  - L'INSERT écrit bien les valeurs normalisées : `heures.checkin_time` et `heures.checkout_time` (l. 1640-1641).
  - Le banc appelle le **vrai handler**, et l'appel au partenaire passe par le `fetch` global doublé : le constat « aucun appel au partenaire » est donc réel.
- **Autres chemins de création** :
  - `POST /api/channel-property` n'a que trois appelants : `pages/logement-nouveau.html`, `pages/onboarding.html` et `pages/biens-nouveau.html`, qui est désormais redirigée.
  - Le seul autre INSERT dans `properties` est `lib/cron-beds24-props.js` (logements Beds24). La spec le déclare hors du lot (§8.2).
  - Aucun script ni `lib/migration-provisionner.js` ne passe par ce POST.
- **`vercel.json`** :
  - La redirection `/pages/biens-nouveau` vers `/logements/nouveau` ne se heurte à aucune réécriture.
  - Avec `cleanUrls`, l'adresse `.html` est d'abord redirigée vers l'adresse sans `.html`, puis vers `/logements/nouveau`.
  - Il ne reste aucune route qui sert l'ancien fichier.
- **Écran V5** :
  - Les deux champs `time` sont `required`, sans valeur et au pas de 60.
  - `data-erreur`, `aria-describedby`, `aria-invalid` et le focus sont reliés.
  - L'écran est plus strict que le serveur : il n'accepte que « HH:MM », le serveur accepte aussi « 16h ».
- **Inscription** :
  - Les heures sont vides à l'ouverture, exigées par `validBien`, et envoyées dans le POST.
  - La reprise (biens déjà créés, rapprochement nom + capacité + ville, `created`) est intacte.

## Constats

**1. MINEUR (trou de test, mesuré) — si l'on inverse arrivée et départ, aucun test ne rougit.**
- **Où** : `shared/logement-nouveau.js:31-32` et `pages/onboarding.html:1591-1592`. Tests concernés : `tests/logement-nouveau-dom.test.js:76` et `tests/onboarding-heures.test.js:76-90`.
- **Problème** : le code est juste aujourd'hui. Mais aucun test ne vérifie que la saisie « arrivée » part dans `checkin_time` et la saisie « départ » dans `checkout_time`.
  - Écran V5 : le test vérifie seulement `api`, `requis` et `type` de chaque entrée de `CHAMPS`.
  - Inscription : le test vérifie seulement que `.b-in` et `.b-out` sont lus, pas vers quel champ.
- **Scénario** : on inverse les deux associations dans les deux écrans.
  - Mesure : 46 tests, 46 verts.
  - L'hôte saisit arrivée 16:00 et départ 11:00 ; la base enregistre arrivée 11:00 et départ 16:00, et c'est ce qui part chez le voyageur.
- **Correctif** :
  - Écran V5 : remplir `#checkin` = 16:00 et `#checkout` = 11:00 avec `formulaireRempli`, puis exiger que `valeursDuFormulaire` rende `checkin_time: '16:00'` et `checkout_time: '11:00'`.
  - Inscription : extraire et exécuter les deux gestionnaires `.b-in` et `.b-out` (ou rendre l'étape avec jsdom), puis exiger `checkin_time` pour `.b-in`.

**2. MINEUR (test tautologique) — « l'écran n'est jamais plus permissif que le serveur », côté inscription, ne peut pas échouer.**
- **Où** : `tests/onboarding-heures.test.js:63-73`.
- **Problème** : le test ne génère que des « HH:MM » valides (heure de 0 à 23, minutes 0, 15 ou 59). Pour ces valeurs, `normaliserHeure(v) === v` est toujours vrai. L'assertion est donc vraie par construction.
- **Scénario** : on élargit `HEURE_RE` (par exemple `/.*/`). Ce test reste vert ; seul le test précédent, avec sa liste fixe, rattrape l'erreur.
- **Correctif** : tirer les valeurs testées d'un jeu qui contient des formes refusées ou réécrites par le serveur (`'24:00'`, `'16:60'`, `'9:00'`, `'16:00:00'`, `' 16:00'`, `'16h'`, `''`). Puis exiger : accepté par `validBien` implique que `normaliserHeure(v) === v`.

**3. MINEUR — la forme d'une heure est recopiée au lieu d'être partagée.**
- **Où** : `pages/onboarding.html:1469` (copie locale) et `shared/logement-nouveau.js:139`.
- **Problème** : `HEURE_RE` est exportée par `shared/logement-nouveau.js` mais personne ne l'importe, et l'inscription en garde sa propre copie. La règle du dépôt dit qu'une règle partagée vit dans un module commun.
- **Scénario** : on élargit la forme dans `shared/` (par exemple pour accepter « 16h »). L'inscription garde l'ancienne forme sans que rien ne le signale, car aucun test ne compare les deux copies.
- **Correctif** : `import { HEURE_RE } from '/shared/logement-nouveau.js'` dans le script de `onboarding.html`, qui est déjà `type="module"`. Adapter ensuite l'extraction de `tests/onboarding-heures.test.js`, ou exiger l'import et l'absence de copie locale.

**4. MINEUR — commentaires et spec périmés ou inexacts.**
- `pages/logement-nouveau.html:17-23` : l'en-tête « INVENTAIRE » dit encore « Les DIX champs… Rien n'est retiré, rien n'est ajouté ». Même chose l. 386 (« lequel des dix champs »).
- `tests/logement-nouveau-dom.test.js:59` : le titre dit « les DIX champs » alors que le test exige 12.
- `shared/logement-nouveau.js:64-84` : le bloc `HEURE_RE` a été inséré entre le commentaire de `refusDeSaisie` et la fonction. Le commentaire « Le premier refus seulement… prix de base sous 1 » décrit maintenant la regex.
- `docs/specs/spec-heures-logement.md` :
  - **l. 322** : « dans la même carte que la capacité ». Les heures sont en réalité dans leur propre paire de champs, après le supplément.
  - **l. 360-362** : « zéro appel partenaire au lieu de trois ». Une création fait au moins six appels au partenaire (`properties`, `room_types`, `rate_plans`, `availability`, deux fois `applications/install`), plus les tarifs dérivés.
  - **§8.5** : « Chaque test neuf rougit contre f8d5d2af ». Mesuré : 2 tests sur 7 de `logement-creation-heures` restent verts contre `f8d5d2af` (ordre du 403, rang du refus de nom). C'est normal pour des tests de non-régression, mais la phrase est fausse telle qu'écrite.
- **Correctif** : mettre ces textes à jour.

Constats de sécurité : 0

### 11.1 Correctifs

1. **Arrivée / départ inversables sans rouge.** Deux tests neufs exécutent la
   saisie avec deux heures DIFFÉRENTES (16:00 / 11:00) : sur l'écran de
   création, `valeursDuFormulaire` ; à l'inscription, les deux gestionnaires
   `.b-in` / `.b-out` de la page, exécutés sur un double, plus le libellé et
   la valeur rendus par chaque champ. Mutations : l'inversion rougit des deux
   côtés.
2. **Balayage tautologique de l'inscription.** Le jeu porte maintenant seize
   formes, dont celles que le serveur refuse ou réécrit (`24:00`, `16:60`,
   `9:00`, `16:00:00`, ` 16:00`, `16h`, vide…), et exige au moins une
   acceptation ET au moins un refus. Mutation `HEURE_RE = /.*/` : 3 rouges.
3. **Forme recopiée.** `pages/onboarding.html` importe `HEURE_RE` de
   `shared/logement-nouveau.js` (module sans effet de bord) ; la copie locale
   est retirée, et un test exige l'import et l'absence de copie. Mutation
   « copie locale revenue » : rouge.
4. **Textes périmés.** En-tête d'inventaire et compteurs de
   `pages/logement-nouveau.html` (douze champs, deux ajoutés), titre du test,
   bloc `HEURE_RE` remis AVANT le commentaire de `refusDeSaisie` ; spec :
   emplacement des champs (S8), nombre d'appels au partenaire (case
   performance 8), phrase de contre-épreuve (§8.5). Corrigé aussi, hors
   constats : la case performance 5, qui annonçait une empreinte `?v=` que les
   fichiers touchés ne portent pas.

