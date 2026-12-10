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
