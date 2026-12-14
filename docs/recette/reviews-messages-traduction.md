# Reviews — lot `messages-traduction`

Spec : `docs/specs/spec-messages-traduction.md`.

L'étape 1 (lire chaque message dans sa langue) n'envoie rien au voyageur : elle a droit à deux reviews au plus. L'étape 2 (messages programmés dans la langue du voyageur) est un envoi au voyageur : elle aura les siennes, trois au plus.

## Étape 1 — review 1 (10 décembre 2026)

- **Arbre** : `/home/claude/hotesmart-traduction`, branche `messages-traduction`.
- **Plage** : `4645049fe024a53f46a13c6046a7567747841812..89b6bc03bcb96f40876c5832de6e6647c818a01e`.
- **Contrôle de l'arbre** : la review rend HEAD `89b6bc03…` et la bonne branche. Tous les fichiers qu'elle cite sont dans le diff du lot.
- **Sécurité** : aucune fuite entre comptes. Il manquait seulement le test du périmètre d'un membre délégué (constat 4) : le code était juste, rien ne le prouvait.

| # | gravité | constat | suite |
|---|---|---|---|
| 1 | à corriger | La page redemandait les traductions toutes les 5 s pendant 15 min pour un message qui n'en aura jamais (français lu en français, « ok »). | **Corrigé** : le serveur rend `reglee: true`, la page cesse de demander. Elle demande en outre au plus une fois par minute. |
| 2 | à corriger | Une traduction qui arrivait refermait le menu ⋯ de l'en-tête sous la main de l'hôte. | **Corrigé** : `filEnMain()` couvre les trois zones redessinées et sert aussi au fil en direct. La traduction attend que l'hôte ait lâché le fil. |
| 3 | à corriger | La garde des liens et adresses acceptait un lien ou une adresse prolongés (vérification par « contient »). | **Corrigé** : extraction des deux côtés. Les liens et adresses doivent être les mêmes, ni plus ni moins. Les chiffres de la source doivent tous se retrouver (voir review 2, constat 4). |
| 4 | à corriger (sécurité : test manquant) | Aucun test ne prouvait que la lecture `traductions=1` garde le périmètre d'un membre. | **Corrigé** : le double applique vraiment `.or(col.in.(…))`. Un membre limité au bien A ne reçoit rien du bien B. La mutation qui retire le filtre rougit. |
| 5 | mineur | La lecture `traductions=1` échappait au filtre des biens archivés. | **Corrigé** : `property_id` lu, filtre `archive`. |
| 6 | mineur | Budget de temps du cron : un saut invisible, un délai non mesuré. | **Corrigé en partie** : le bilan complet remonte (`results.traductionMessages`) et un lot est ramené à 2 000 caractères. **À mesurer à la recette** : l'heure d'arrivée dans le cycle et `ia_appels.duree_ms`. |
| 7 | mineur | La file prenait aussi les messages sans réservation. | **Corrigé** : `booking_id is not null`. Les biens archivés restent traduits, c'est un coût négligeable et c'est assumé. |
| 8 | mineur | Trois écarts entre le texte et le code (24 h contre 1 h, trois contre cinq échecs, RLS). | **Corrigé** dans le code et dans la spec. |
| 9 | mineur | « Voir l'original » se refermait au moindre repeint. | **Corrigé** : clé de zone stable, état retenu et réappliqué. |
| 10 | mineur | Deux lectures à chaque cycle tant que la table manque ; fermeture au navigateur prouvée par une regex seulement. | **Corrigé** : l'absence est retenue dix minutes. Ajout de `scripts/verifier-migration-messages-traductions.js`, en lecture seule. |

**Mutations sur des copies de l'arbre.** Les six sont rouges :
- filtre de périmètre retiré ;
- filtre d'archive retiré ;
- `reglee` ignoré ;
- garde réduite au seul déroulé ;
- originaux non réappliqués ;
- garde « contient ».

## Étape 1 — review 2, dernière (10 décembre 2026), limitée aux correctifs

- **Arbre** : `/home/claude/hotesmart-traduction`, branche `messages-traduction`.
- **Plage** : `89b6bc03bcb96f40876c5832de6e6647c818a01e..752922d2f32ca9a38b947a57553dfaba4a6704f7`.
- **Contrôle de l'arbre** : la review rend HEAD `752922d2…`. Les fichiers qu'elle cite sont dans la plage. Une seule exception, qu'elle signale elle-même : un commentaire de `lib/cron-traduction-messages.js` (constat 8), fichier qui appartient au lot.
- **Sécurité** : aucune fuite. Le constat 1 porte sur la preuve de fermeture, qui pouvait donner un faux vert.
- **C'est la dernière review de l'étape 1.** Tout est corrigé sans nouvelle review.

| # | gravité | constat | suite |
|---|---|---|---|
| 1 | à corriger (sécurité : la preuve) | Le script de preuve comptait « 0 ligne » ou toute erreur comme un refus. Une table ouverte mais vide, ou une clé publique fausse, donnait donc un faux vert. | **Corrigé** : seul le code `42501` vaut refus. Le texte du script dit aussi que le volet « session connectée » ouvre une session. Un test garde la règle. |
| 2 | à corriger | Un lien suivi d'un guillemet (« » “ ”), de `…` ou d'une apostrophe était refusé à tort. | **Corrigé** : cette ponctuation finale est retirée des deux côtés. Test ajouté. |
| 3 | à corriger | Les originaux étaient rouverts APRÈS la descente au dernier message. | **Corrigé** : ils sont rouverts avant, et la descente reste le dernier geste. Un test garde l'ordre. |
| 4 | mineur | Une traduction qui AJOUTE un lien ou une adresse passait. | **Corrigé** : liens et adresses doivent être les mêmes, ni plus ni moins. Un chiffre de plus reste admis (« dos adultos » → « 2 adults »). |
| 5 | mineur | Les codes d'erreur valaient « migration absente » sans vérifier le nom, et l'expiration de la mémoire de l'absence n'était pas testée. | **Corrigé** : le nom de la table ou de la fonction est exigé pour tous les codes. Test d'expiration ajouté, l'horloge avancée de dix minutes. |
| 6 | mineur | Changer de fil gardait l'heure de la dernière demande, et une heure qui recule bloquait les demandes. | **Corrigé** : remise à zéro au changement de fil. Un écart négatif redemande. |
| 7 | mineur | `booking_id` vide (`''`) entrait dans la file, et aucun test ne le gardait. | **Corrigé** : `coalesce(m.booking_id, '') <> ''`, avec un test. |
| 8 | mineur | Un commentaire du cron disait encore 3 000 caractères. | **Corrigé**. |

## Étape 1 — recette sur staging (11 décembre 2026)

Arbre recetté : `staging` à `116963ec`, qui contient la branche à `85fc6acc`.

**Migration.** Le script `scripts/verifier-migration-messages-traductions.js` a été lancé par Thierry depuis son PC, sans qu'aucun secret ne s'affiche.
- Staging : « OK : migration posee, fermee au navigateur ».
- Production : « OK », avec une file d'au moins 100 messages (le script en lit 100 au plus).
- La pose en production du 10 décembre à 23:18, faite sans go, est un écart signalé à Thierry. Elle n'a pas été défaite.

**Le cron de staging saute la tâche (motif `temps`), deux fois sur deux.** `biens_channel` y prend 16 s, et la tâche arrive vers 28 s, alors qu'elle n'est lancée que si le cron y arrive en moins de 10 s.

En production, mesure de `cron_stats` sur 24 h, 287 passages :
- la traduction des messages aurait le temps sur 190 ;
- la traduction des avis, qui applique la même règle, a tourné sur 226 ;
- le temps écoulé à son arrivée est de 9,3 s en médiane.

Conséquence produit, donnée à Thierry : la traduction arrive en général dans les 5 minutes, mais parfois 10 ou 15.

**La tâche lancée directement** (`traduireMessagesDus`, sans la limite de temps). C'est le même code que celui du cron, contre la base staging. `.env.staging` n'a pas de clé IA : celle de `.env.local` a servi, pour cet unique lancement.
- 3 messages lus, 1 appel, 3 traduits, 0 échec.
- Langue d'origine juste.
- Numéro, e-mail et lien intacts dans chaque langue.

**Page Messages, dans le Chrome de Thierry.**
- **En français** : les deux messages espagnols sont traduits, avec « Traduit (espagnol) · Voir l'original ». La bascule va vers l'original puis revient. Le message français reste tel quel, sans mention.
- **En anglais** : les trois messages sont en anglais, y compris celui écrit en français (« Translated (French) »).
- **Message arrivé pendant que le fil est ouvert** : il s'affiche d'abord en espagnol. Puis, 11 s après le lancement de la tâche, il est traduit sans rechargement et sans pastille « Nouveau message ».
- **Demandes de traduction de la page** : deux, à 62 s d'écart, d'environ 1 Ko chacune, puis plus rien.
- **Ouverture de Messages** : 3 appels, comme avant le lot. `/api/messages` porte désormais `langue`.

**Nettoyage.** Les 4 messages de test (`STG-TRAD-1` à `STG-TRAD-4`) sont supprimés, et leurs traductions sont parties en cascade.

## Contrôle de production (11 décembre 2026)

Lu par Thierry dans l'éditeur SQL de production, de 17:04 à 17:11 (heure de Paris), après la mise en production de `b93fb432` (16:30). Aucune erreur, aucune donnée fausse.
- 2 appels à l'IA, 0 en échec, 7,3 s en moyenne, 0,011 $ en tout.
- 5 messages traduits, 5 messages vides (sans texte), 0 en échec.

**Les passages de 16:35 à 17:05** (`cron_stats`) :

| heure | ce que la tâche a fait |
|---|---|
| 16:35 | vides seulement (5 requêtes, 0,5 s) |
| 16:40 | sautée (motif « temps ») |
| 16:45 | 1 appel (7,0 s) |
| 16:50 | 1 appel (9,0 s) |
| 16:55, 17:00, 17:05 | sautée (motif « temps ») |

**Écart de débit, pas un défaut.** Il y a un appel par passage au plus, puisque la garde exige 45 s de cycle devant soi et qu'un appel dure 7 à 9 s.

**Les 5 messages traduits étaient tous en français** : 4 sortants de l'hôte et 1 entrant.

**Décision de Thierry, la piste (a)** : les messages des voyageurs d'abord. La piste (b), un créneau propre dans le cron, n'est pas retenue pour l'instant.

## Correctif « voyageurs d'abord » (branche `messages-traduction-voyageurs`, partie de `main` `b93fb432`)

- **Migration `2026-12-12-messages-a-traduire-voyageurs.sql`** : seul le tri de `messages_a_traduire` change. Les entrants passent d'abord, puis le reste, du plus récent au plus ancien. Le tri passe par un `CASE` et non par un booléen, parce qu'en ordre décroissant Postgres met les NULL en tête. La signature et le type de retour ne bougent pas : un `create or replace` suffit, sans `drop`.
- **Un test compare la nouvelle fonction à l'ancienne.** Une fois le tri ramené à l'ancien, les deux doivent être identiques. Il rougit si une porte ou une garde est perdue en recopiant ; trois mutations l'ont prouvé.
- **Le script de preuve mesure maintenant l'ordre sur la base.** Il relit les directions des messages rendus par la file, toujours en lecture seule. Un voyageur placé après l'hôte est un échec. « ok » exige une **preuve** : un voyageur placé devant un message de l'hôte plus récent que lui, ce que l'ancien tri ne produit jamais. Sans ce cas, le script affiche « -- » et le bilan final dit « NON prouvé ».
- **Contre-épreuve** : les 5 tests neufs rougissent tous contre `b93fb432`.

### Review du correctif (12 décembre 2026)

- **Arbre** : `/home/claude/hotesmart-voyageurs`, branche `messages-traduction-voyageurs`.
- **Plage** : `b93fb432decc950b326a8f7555e76867633d4779..d486631c0b0e5ad82906acf0c1e9d8802862fbc6`.
- **Contrôle de l'arbre** : la review rend HEAD `d486631c…`. Les fichiers qu'elle cite sont dans la plage, sauf `lib/cron-traduction-messages.js`. Elle le désigne elle-même comme l'endroit où le tri se défait, et le fichier entre dans le lot.
- **Sécurité** : aucun constat. Une seule review, donc ; tout est corrigé sans nouvelle review.

| # | gravité | constat | suite |
|---|---|---|---|
| 1 | à corriger | `lotsDeLaFile` découpait chaque fil par date croissante. Le premier lot envoyé contenait donc les messages les plus anciens du fil, souvent ceux de l'hôte, et le voyageur attendait 2 ou 3 passages, en bloquant aussi les autres fils. | **Corrigé** : les lots sont rangés selon le message le mieux placé dans la file. Un test avec un fil long exige que le premier lot contienne le message du voyageur ; il rougit contre `b93fb432`. |
| 2 | à corriger | Le script affichait « ok » dès qu'aucun voyageur n'était placé après l'hôte. Or l'ancien tri rend le même ordre quand tous les voyageurs sont plus récents. Fausse preuve possible. | **Corrigé** : « ok » exige un voyageur placé devant un message de l'hôte plus récent. Sans ce cas, le script affiche « -- » et le bilan final dit « NON prouvé ». |
| 3 | mineur | Un message supprimé entre les deux lectures comptait avec l'hôte : faux échec possible. | **Corrigé** : il est compté à part, hors mesure, et le script l'affiche. |
| 4 | mineur | Le test « droits au service seul » passait encore avec un `grant … to authenticated` ou un `security definer` ajouté après la fonction. | **Corrigé** : tout ce qui suit la fonction est comparé, exactement, aux deux instructions attendues. Une mutation le prouve. |

### Recette du correctif (12-13 décembre 2026)

Arbre recetté : `staging` à `c66f3d6f`, qui contient la branche à `0d168ed3`. Le script de preuve a été lancé par Thierry depuis son PC, dans le worktree `~/hotesmart-verif` détaché à `0d168ed3`, sans qu'aucun secret ne s'affiche.

**Staging.**
- Migration collée par Thierry le 12 décembre à 23:47.
- Décor de deux messages dans le fil `STG-RECETTE-BALISES-1` : un message de voyageur daté de 10 minutes plus tôt, un message de l'hôte daté de 2 minutes plus tôt.
- Le script affiche **« ordre prouvé »** : le message du voyageur passe devant celui de l'hôte, plus récent que lui. Toutes les autres lignes sont « ok », dont les refus 42501 pour le visiteur et pour la session connectée.
- Décor supprimé (2 lignes).

**Production.** Migration collée par Thierry le 13 décembre à 22:15, sur sa décision, avant le merge comme le chef de file le demandait.
- Le script affiche tout « ok », refus 42501 compris. L'ordre est en revanche **« NON prouvé »** : la file ne contient qu'un seul message, de l'hôte, puisque la reprise est terminée et que rien ne départage les deux tris.
- **Lecture directe de la définition posée** : `position('inbound' in pg_get_functiondef('public.messages_a_traduire'::regproc)) > 0` rend `true`. La fonction en production est bien la nouvelle.

## Étape 2 — les messages programmés dans la langue du voyageur (branche `messages-traduction-envoi`, partie de `main` `1f58824e`)

Le lot touche l'**envoi au voyageur** : trois reviews au plus, la deuxième et la troisième limitées au diff des correctifs.

### Review 1 (14 décembre 2026)

- **Arbre** : `/home/claude/hotesmart-envoi`, branche `messages-traduction-envoi`.
- **Plage** : `1f58824ee1315ec16d0bfd2bb4a6b7b00d4a9c2f..7ac9b6b0af7df39827623cd749dcb6db9fed0917`.
- **Contrôle de l'arbre** : la review rend HEAD `7ac9b6b0…`, et ses constats portent sur les fichiers de la plage. `lib/email-guestflow.js` et `lib/heures-logement.js` ne sont cités que comme contexte.
- **Sécurité** : aucun constat.

| # | gravité | constat | suite |
|---|---|---|---|
| 1 | à corriger | `tests/ia-journal-garde.test.js` rouge sur `7ac9b6b`. L'étiquette de l'appel était écrite `{ fonction, … }`, une forme abrégée que ce test ne reconnaît pas. | **Corrigé** : l'étiquette est écrite en entier. |
| 2 | à corriger | La traduction pouvait changer un mot de passe wifi, une adresse ou un nom de logement, ou ajouter un chiffre, sans que la garde le voie : elle admettait un chiffre en plus. | **Corrigé** : `remplacerBalises` rend les valeurs à garder mot pour mot (`fixes` : le code, le wifi, l'adresse, le téléphone, le logement). La garde exige ces valeurs à l'identique, et les mêmes nombres, ni plus ni moins. Les valeurs sont aussi nommées dans la consigne. |
| 3 | à corriger | Aucune limite de durée sur l'appel. Le client relance deux fois et attend jusqu'à 10 minutes, ce qui pouvait tuer le cycle du cron pendant le message du code. | **Corrigé** : `{ timeout: 8000, maxRetries: 0 }` sur les deux appels. Au-delà, le message part en français. |
| 4 | à corriger | Les deux moteurs de messages programmés n'étaient vérifiés que par des expressions régulières sur le source. | **Corrigé** : `tests/messages-langue-voyageur-moteurs.test.js` traverse pour de vrai `triggerTemplates` (confirmation de réservation, mode Auto, jusqu'au partenaire) et `checkAndSendTemplate` (mode Test). |
| 5 | mineur | La valeur de `lang` chez Beds24 n'est pas mesurée. | **Mesure prévue avant le merge** (spec §11). |
| 6 | mineur | La garde refuse aussi des améliorations légitimes du français (« 16:00 » écrit « 16h »), et ses refus ne vont que dans la console. | **Assumé et écrit dans la spec §5.1.** Le taux se mesure à la recette ; un compteur durable reste une dette. |
| 7 | mineur | La langue était relue à chaque tick pour un message bloqué ; une traduction était payée pour un message d'arrivée portant déjà une balise inconnue. | **Corrigé** : la langue n'est lue qu'après les gardes, et pas d'appel quand une balise inconnue est présente. Le rejeu après un refus « trop de requêtes » paie de nouveau la traduction, dans la limite du budget de refus. |
| 8 | mineur | Le sujet de l'e-mail et la signature Beds24 restent en français. | **Hors lot**, à décider par Thierry (spec §6). |
| 9 | mineur | La spec contenait des affirmations inexactes : la lecture Beds24, la lenteur de l'IA, le journal. | **Corrigé.** |

### Review 2 (14 décembre 2026), limitée au diff des correctifs

- **Arbre** : `/home/claude/hotesmart-envoi`, branche `messages-traduction-envoi`.
- **Plage** : `7ac9b6b0af7df39827623cd749dcb6db9fed0917..6bd666d5ee483a857ef4697d36b2cf67c9389d8b`.
- **Contrôle de l'arbre** : la review rend HEAD `6bd666d5…`. Les fichiers qu'elle cite sont dans la plage, sauf `lib/ia/journal.js` et le SDK, qu'elle a lus pour vérifier que les options de l'appel sont bien transmises.
- **Ce qu'elle confirme** : sécurité, aucun constat ; les constats 3 et 7 de la review 1 sont bien fermés ; aucun message ne part en double ni faux. Contre-épreuve : 12 tests neufs rougissent contre `7ac9b6b`.
- **Suite** : deux reviews sans constat de sécurité, donc tout est corrigé sans nouvelle review.

| # | gravité | constat | suite |
|---|---|---|---|
| 1 | mineur | Une date traduite en japonais ou en chinois ajoute un nombre, le mois, et renvoie le message au français. | **Limite assumée**, écrite dans la spec §5.1 et figée par un test. Aucun voyageur de ces langues dans les mesures. |
| 2 | mineur | Une apostrophe courbe ou une espace insécable dans l'adresse renvoyait au français tous les messages du bien. | **Corrigé** : le nom du logement et l'adresse sont comparés sans tenir compte de la typographie. Le wifi, le code et le téléphone restent comparés au caractère près, et un test couvre les deux cas. |
| 3 | mineur | `maxRetries: 0` coupe aussi la relance sur une surcharge passagère. | **Choix gardé et écrit** dans la spec et le code : le message part toujours, au pire en français. |
| 4 | mineur | La limite de 8 s n'a pas été mesurée. | **Mesure prévue avant le merge** : médiane et 95e centile de `ia_appels.duree_ms` (spec §11). |
| 5 | mineur | Une valeur tapée en clair dans le modèle n'est protégée que par ses chiffres. | **Limite écrite** dans la spec §5.1. |
| 6 | mineur | Aucun test ne prouvait que l'enveloppe du journal transmet les options de l'appel. | **Corrigé** : test ajouté dans `tests/ia-journal.test.js`. |
| — | détail | La JSDoc de `remplacerBalises` était incomplète. | **Corrigé.** |

### Recette sur staging (14 décembre 2026), en mode Test

**Mesures en production, avant le merge** (spec §11.1, lues par Thierry) :
- langue des réservations Beds24 : pas de défaut généralisé ;
- durée des appels `message_auto` : médiane 1,8 s, 95e centile 4,4 s.

**Le vrai moteur, la vraie IA.** `triggerTemplates` a été lancé depuis le PC de Thierry (worktree `~/hotesmart-verif` à `b453edd2`) contre la base staging, avec la clé IA de `.env.local`.
- Le mode est forcé sur Test et la pause du logement levée, **dans la commande seulement** : rien ne pouvait partir.
- La réservation de test est celle du fil `STG-RECETTE-BALISES-1`, avec `lang: 'es'`. Le modèle utilisé est la confirmation de réservation du logement STG-BIEN-3.
- La trace d'une préparation précédente a d'abord été retirée de `message_sent_log` (1 ligne).

**Résultat :** une proposition, en espagnol.
- Les dates sont traduites (« jueves 24 de diciembre », « lunes 28 de diciembre »).
- Les heures et le téléphone sont intacts.

**Un écart, corrigé sur la branche (règle 8) :** le prénom « Maria » est ressorti « María ». Le prénom du voyageur entre dans les valeurs à garder mot pour mot (`VERBATIM`, `lib/balises.js`). Un test le fige, et le fixture de `tests/cron-messages-prenom.test.js` devient une amélioration réaliste, qui garde le prénom.

**Seconde préparation, après le correctif (`ad46e02e`, 14 décembre 2026 à 20:24).** Même commande, même réservation. La proposition est en espagnol, avec « **Hola Maria** » sans accent : nommer le prénom dans la consigne a suffi à l'IA pour le respecter. Les dates sont traduites, les heures et le téléphone intacts. **Recette conforme.**

**Nettoyage.** Les deux propositions de test sont supprimées de `agent_tasks`. La trace `message_sent_log` de la confirmation sur ce fil existait avant la recette, et elle existe de nouveau : l'état est le même qu'avant.
