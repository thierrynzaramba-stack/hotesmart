# Reviews — Photos des messages (spec `docs/specs/spec-messages-photos.md`)

## Étape 1 — review 1 (14-15 décembre 2026)

**Arbre lu** : `/home/claude/hotesmart-photos`, branche `messages-photos`.
**Plage** : `cb2c7038413f727a8187ea305b4f1b0aef91ba7e..867d025230395fcb724675449cfc415190b2dd53`
(un commit, 23 fichiers). Tous les fichiers cités par la review sont dans
`git diff --name-only` de la plage.

**Sécurité : aucun constat.** Vérifié par la review : aucune pièce sur la ligne
d'un autre compte, périmètre du membre délégué tenu (lecture `pieces=1`
comprise), bien archivé filtré, `_pieces` jamais servi, aucune adresse Channex
dans un journal, bulle échappée, migration fermée, liste blanche sur le chemin
normalisé.

Une seule review suffit donc (règle « une review par commit ») : les constats
ci-dessous sont corrigés sans nouvelle review.

| # | Gravité | Constat | Suite donnée |
|---|---|---|---|
| 1 | défaut | Une photo posée APRÈS sur un message déjà affiché (webhook sans pièces, puis import) n'apparaît jamais sans F5 | Corrigé : un message sans texte et sans photo de moins de 30 min fait demander `pieces=1` (`shared/messages-pieces.js`) ; test DOM |
| 2 | défaut | Le HEIC ne s'affiche pas dans Chrome, et l'erreur d'image relançait lecture + signature + repeint chaque minute | Corrigé : HEIC rendu en lien à ouvrir (`format: 'heic'`) ; l'erreur d'image ne relance que si les adresses ont plus de 5 min ; tests |
| 3 | mineur (sécurité) | Redirection suivie avant contrôle de l'hôte | Corrigé : `redirect: 'manual'` (un 3xx est un échec `http_3xx`) ; second filet sur `res.url` ; test |
| 4 | mineur | Une coupure par notre budget comptait comme un essai | Corrigé : n'use pas d'essai si le délai accordé est inférieur au délai plein (téléchargement et dépôt) ; délai injectable ; tests |
| 5 | mineur | Copiée mais non signée → « indisponible » définitif sur la page | Corrigé : rendue « en cours », donc relue ; test |
| 6 | mineur (coût) | Une écriture par message à photo à chaque relecture de fil | Corrigé : les pièces déjà notées s'embarquent dans la recherche du doublon ; seules les manquantes s'écrivent ; test |
| 7 | mineur (coût) | La relecture de la liste re-signe les photos des conversations connues | **Gardé, motivé** : remplacer les adresses des messages affichés ferait retélécharger chaque image (une adresse neuve est une autre ressource). La signature sert aux conversations neuves. Commentaire dans `relireListe` |
| 8 | mineur | L'attente d'une minute n'était pas remise à zéro au changement de fil | Corrigé dans `changerDeFilDirect` ; test |
| 9 | mineur (test) | Le test de la course 23505 ne gardait pas le cloisonnement | Corrigé : la ligne de l'autre compte en premier |
| 10 | mineur | `scripts/copier-photos.js` comptait sur une lecture bornée à 1000 | Corrigé : un compte par statut (`head`) |
| 11 | mineur | Le fichier reste dans l'espace si le message est supprimé | Dette 204 (numéro donné par le chef de file le 15 décembre) |
| 12 | mineur (preuve) | Le vérificateur ne prouvait pas que l'espace est fermé au visiteur | Corrigé : liste du service contre liste de la clé publique (« non prouvé » si l'espace est vide) |
| 13 | mineur | « Jamais le chemin » inexact (il est dans l'adresse signée) ; spec §8 | Commentaires et spec alignés |

**Note de recette** (review) : la borne `MISE_EN_SERVICE` est le
15 décembre 2026 à 00:00Z. La photo de recette doit être envoyée après
01:00 (heure de Paris) le 15 décembre.

### Contre-épreuve (avant review, refaite après correctifs)

- Chaque composant remis à `main` (`a94f7ba5`) fait rougir ses tests :
  `lib/record-message.js` (5), `api/messages.js` (4), `api/cron-messages.js`
  (3), `lib/channels/channex.js` (1), `api/channel-webhook.js` (1).
- Chaque garde retirée par mutation fait rougir le sien : périmètre et
  archivage de `pieces=1`, pièce d'un autre compte, doublon logique, borne de
  mise en service, liste blanche, type lu dans les octets, `ignoreDuplicates`,
  et dans la page : rendu, demande `pieces=1`, pose, fil tenu en main, erreur
  d'image.

## Étape 1 — recette sur staging (15 décembre 2026)

Arbre recetté : `staging` à `18b47b4c`, qui contient la branche à `7d81b6fa`.

- **Migration** collée par Thierry à 21:00 ; contrôle en lecture seule dans
  l'éditeur SQL (le script de preuve n'a pas pu tourner : pas de
  `.env.staging` sur le Mac) : 10 valeurs conformes.
- **Décor** (22:42, dans l'éditeur SQL de staging) : un message de l'hôte sans
  texte dans le fil `STG-RECETTE-BALISES-1`, avec une pièce dont l'adresse est
  une vraie photo Channex, envoyée par Thierry depuis l'application le jour
  même. Rien n'est parti vers un voyageur.
- **La page** l'affiche aussitôt : « Photo en cours de récupération ». La
  jointure `messages → messages_pieces` fonctionne sur staging.
- **Première copie** (`scripts/copier-photos.js --go` depuis le Mac de
  Thierry) : **échec `http_406`**. Le code envoyait `Accept: image/*`, que
  Channex refuse ; la mesure du 14 décembre (200) avait été faite avec
  `Accept: */*`. **Corrigé sur la branche** (règle 8) : `Accept: */*`, et le
  test du chemin réel l'exige (il rougit contre `image/*`). Correctif sans
  nouvelle review : une ligne, aucun enjeu de sécurité.
- **Deuxième copie** (code à `81768800`) : **échec `http_302`**. Mesuré
  depuis le Mac de Thierry, sans afficher d'adresse : Channex rend **302**
  vers `https://production-log-storage.fra1.digitaloceanspaces.com/channex-channel-attachments/…`
  (adresse présignée), où la photo est servie en **200 `image/jpeg`**. La
  mesure du 14 décembre (« 200 sans détour ») suivait la redirection sans le
  dire : elle était fausse, et la correction de la review 1 (constat 3,
  « aucune redirection ») a bloqué le chemin réel.
  **Corrigé sur la branche** : une seule redirection est suivie, et seulement
  vers l'espace `production-log-storage` de Channex, dossier
  `/channex-channel-attachments/`, en https sans port ni identifiants. La cible
  est contrôlée **avant** d'être demandée (`redirect: 'manual'`) ; toute autre
  redirection, ou une seconde, rend `redirection_refusee_<code>` sans
  requête. Le correctif touche la garde contre les requêtes détournées :
  review limitée à son diff.

### Review du correctif de redirection (15 décembre 2026)

**Arbre lu** : `/home/claude/hotesmart-photos`, branche `messages-photos`,
plage `8176880061b4d20a5345f61917e05885a30a520d..e99e19dd3c05e2f5a39c8341d47e964459d28ade`
(4 fichiers, tous dans le diff). **Sécurité : aucun constat bloquant** —
adresses piégées essayées une à une (encodages, `@`, antislash, point final,
`..`, ports, relatif) : refusées ou ramenées sur le vrai hôte ; l'adresse
présignée ne sort pas de la fonction ; un seul délai couvre les deux requêtes.

⚠ **Correction de cette trace (17 décembre 2026, remarque du chef de file).**
La plage `A..B` exclut `A` : celle ci-dessus n'a donc **pas** relu `81768800`
(l'en-tête `Accept: */*` de la copie). Ce commit est en production sans review ;
le chef de file l'a accepté en l'état (une ligne, mesurée à la recette). La
plage qui couvrait les deux commits partait du parent :
`7d81b6fab76ef485e6028f61d14a5099b7933d56..e99e19dd3c05e2f5a39c8341d47e964459d28ade`.
Désormais, une plage de review part du **parent** du premier commit relu.

| # | Gravité | Constat | Suite donnée |
|---|---|---|---|
| 1 | défaut | Le second filet comparait l'adresse brute à `res.url`, que `fetch` normalise (espace, fragment) : faux refus | Corrigé : l'adresse est normalisée avant d'être demandée, fragment retiré ; test |
| 2 | mineur (garde) | Trois gardes retirables sans rouge (`^` de l'hôte, identifiants, 4096) ; « 5 sur 5 » exagéré | Corrigé : 5 cas ajoutés ; chaque garde retirée fait rougir un test (mutation, 6 sur 6) |
| 3 | mineur | Région non fixée : un espace homonyme ailleurs peut appartenir à un tiers | Corrigé : hôte exact `production-log-storage.fra1.digitaloceanspaces.com` |
| 4 | mineur (test) | « Le même délai » n'était pas vérifié | Corrigé : le même signal est exigé sur les deux requêtes |
| 5 | mineur | Le code 3xx disparaissait du motif | Corrigé : `redirection_refusee_<code>` ; test en 307 |

### Fin de la recette staging (16 décembre 2026, 00:06)

- **Troisième copie** (code à `1ce62a8b`, depuis le Mac de Thierry) :
  `{"lues":1,"copiees":1,"echecs":0,"abandonnees":0}`, puis la pièce est
  `copiee`.
- **Page Messages de staging, dans le Chrome de Thierry** : la bulle montre
  la photo (servie par l'espace `messages-photos`, adresse signée, 200
  `image/jpeg`, 168 408 octets, 1200 × 837). Un clic l'ouvre en grand, Échap
  la ferme. Une image portrait très haute tient dans l'écran (essai avec une
  image de 1000 × 4000).
- Le lot n'ajoute aucun appel à l'ouverture de Messages ; la photo se charge
  en différé.

## Étape 2 — envoyer des photos

### Review 1 (17 décembre 2026)

**Arbre lu** : `/home/claude/hotesmart-photos-envoi`, branche
`messages-photos-envoi`, plage
`d40974f7922cb0119a29bbdba82df3d2c3dfb13f..efbe064920a55dfb19819ba23d8abc7bdae76f68`
(16 fichiers, tous dans le diff). **Sécurité : 0 constat.**

| # | gravité | constat | suite |
|---|---|---|---|
| D1 | défaut | Course 23505 : l'import perdant ajoutait l'adresse Channex à la ligne de l'envoi (deux images) ; l'envoi perdant ne posait pas sa photo sur une ligne d'import encore sans pièce | Corrigé : la ligne gagnante se relit avec ses pièces, même règle que le doublon ; 4 tests |
| D2 | défaut | Test à délai fixe (60 ms), rouge 2 fois sur 10 | Corrigé : attente d'une condition ; 5 passes vertes |
| D3 | défaut | Texte en échec, photos parties quand même (photo sans légende, puis légende après) | Corrigé : les photos attendent, « Non envoyée » ; test |
| M1 | mineur | `incertain` ignoré par la page ; aucun délai sur les appels Channex | Corrigé : « Peut-être envoyée » (incertain, 504, réponse perdue) ; 20 s par appel, délai dépassé = incertain ; tests |
| M2 | mineur | Photo partie : plus rien dans le fil jusqu'à la relecture | Corrigé : bulle locale avec l'aperçu ; test |
| M3 | mineur | Le test de course passait pour une autre raison | Corrigé avec D1 : le faux fait naître la ligne à l'insertion |
| M4 | mineur | Seul l'en-tête JPEG contrôlé ; 1 Mo de Booking.com non tenu | Corrigé : fin `FF D9` exigée ; 413 au-delà de 1 Mo pour Booking.com ; palier 0,4 ; tests |

Contre-épreuve : chaque correctif rougit quand on le retire (9 mutations,
9 rouges). Les tests neufs rougissent contre `d40974f7` (41 sur 45 ; les
4 autres sont des gardes de non-régression : « rien n'est déposé »).

### Review 2 (17 décembre 2026, diff des correctifs)

**Arbre lu** : `/home/claude/hotesmart-photos-envoi`, plage
`efbe064920a55dfb19819ba23d8abc7bdae76f68..f8e82eff1e6ae0f9f072df58b6fd50b678058763`
(14 fichiers, tous dans le diff). **Sécurité : 0 constat.** Deux reviews sans
constat de sécurité : la branche se pousse ; les mineurs se corrigent sans
nouvelle review.

| # | constat | suite |
|---|---|---|
| 1 | Bulle locale d'une photo prise pour celle d'une autre photo sans texte (repli sans ligne) | Noté en limite (spec §11.1) : rare, sans perte |
| 2 | Course 23505 : pièce en cours d'écriture invisible à la relecture | Noté en limite (spec §11.1) |
| 3 | 20 s par appel, au-delà de la durée de la fonction : borne inopérante | Corrigé : un budget de 13 s (6 + 7) |
| 4 | 413 Booking.com affiché « Non envoyée », réessayer sans fin | Corrigé : « trop lourde pour ce canal » ; test |
| 5 | Hors réseau, « Peut-être envoyée » à tort | Corrigé : `navigator.onLine === false` = rien n'est parti ; test |

Contre-épreuve des deux correctifs de page : chacun rougit quand on le retire.

### Recette sur staging (17 décembre 2026, Thierry sur son téléphone)

Arbre recetté : `staging` à `ea3afd393514b20e9965c8d88078ec2055575d58`, qui
contient la branche à `448ac167`. La staging parle à `staging.channex.io`,
sans canal Airbnb ni Booking : **l'interface seule** s'y recette ; la vraie
photo se recette en production, juste après le merge, Thierry présent.

- **Décor** (14:10, éditeur SQL de staging) : une réservation Airbnb de test
  `STG-RECETTE-PHOTO-1` sur « Recette — Studio Centre » (arrivée J+3) et un
  message du voyageur. Rien n'est parti vers personne.

| # | pièce | attendu | constaté |
|---|---|---|---|
| 1 | Bouton photo dans le fil | visible pour une réservation Airbnb d'un logement relié | conforme |
| 2 | Choix de 2 photos dans la galerie | 2 vignettes au-dessus de la saisie, rien ne part | conforme |
| 3 | « Envoyer » sans texte | les 2 photos dans le fil, chacune « Non envoyée · Réessayer » (pas de vrai canal derrière) | conforme |

- **Décor retiré** (14:16) : réservation, message et état du fil supprimés,
  chacun compté à 1. Le premier collage de nettoyage n'avait rien supprimé
  (contrôle à 1) ; refait en commandes uniques qui disent ce qu'elles retirent.
