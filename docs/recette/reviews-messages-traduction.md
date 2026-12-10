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
| 3 | à corriger | La garde des liens et adresses acceptait un lien ou une adresse prolongés (vérification par « contient »). | **Corrigé** : extraction des deux côtés, égalité exacte en multi-ensemble. |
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
