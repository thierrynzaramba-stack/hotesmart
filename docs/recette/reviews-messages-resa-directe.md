# Reviews — lot « écrire au voyageur d'une réservation directe »

Branche `messages-resa-directe`, worktree `/home/claude/hotesmart-direct`,
partie de `main` `a4a8b15df70bd8325af9ea449ff9a9f68ae3ea1e`. Spec :
`docs/specs/spec-messages-reservation-directe.md`. Lot qui touche l'ENVOI AU
VOYAGEUR : jusqu'à trois reviews (exception du 27 octobre 2026).

## Review 1 — plage `a4a8b15d..28b594cc` (le lot entier)

Arbre et SHA vérifiés par la review elle-même ; tous les fichiers cités sont
dans le diff (lectures de contexte déclarées). **0 constat de sécurité,
1 bloquant, 9 mineurs.**

| # | Gravité | Constat | Suite |
|---|---|---|---|
| 1 | BLOQUANT | Aucun test ne prouvait le périmètre : le double enregistrait `.or()` sans l'appliquer, et un test attendait une réservation HORS périmètre ; « pas doublé » portait sur un fil Airbnb ; tests de la spec §8 absents | Le double applique `property_id.in.(…)` et `.not(…is null)` ; test du filtre corrigé (et cas du titulaire sans périmètre) ; test API d'un membre limité au bien A face à une vente du bien B (fiche `introuvable`, liste sans le fil) ; « pas doublé » sur une vente Offline qui a un message ; archivage, compteurs, chemin d'envoi ajoutés. Mutations : fiche sans périmètre, candidats sans périmètre → rouges |
| 2 | mineur | `has_more`/`next_before` comptaient les fils vides que la page 2 exclut : « Afficher plus » pouvait rendre une page vide | Curseur calculé sur les conversations ordinaires ; test 4 fils + 3 vides, page de 5 → `has_more: false` |
| 3 | mineur | Le téléphone du voyageur partait aux membres délégués sur les fils vides | `guestPhone: null` pour un membre sur un fil vide ; test. L'existant (fils avec messages) noté en constat §11 |
| 4 | mineur | La pastille d'une vente directe disait « Offline » (mot du partenaire) | `otaKey('offline') = 'direct'`, pour tous les fils Offline ; test |
| 5 | mineur | La fiche autorisait un bien nul (envoi refusé ensuite) ; l'archivage n'y est pas relu | Motif `sans_bien` (et filtre SQL `property_id` non nul) ; archivage : écart assumé, écrit en spec §3 |
| 6 | mineur | Promesse d'envoi montrée à un membre en lecture | Note de la fiche et aide du fil seulement si l'on peut écrire Messages |
| 7 | mineur | `recordMessage` silencieux : après un e-mail parti, le fil peut redevenir « vide » | D'avant le lot ; écrit en constat §11 de la spec, hors lot |
| 8 | mineur | Lectures enchaînées après le `Promise.all` | La lecture des candidats part en parallèle des deux lectures de la liste |
| 9 | mineur | `.in()` non découpé ; un paquet à la borne retirait tous les fils vides | Paquets de 100 ; un paquet en panne ne retire que les siens ; test 150 candidats |
| 10 | mineur | Ordre des motifs (« pas d'adresse » avant « annulée ») ; écarts de la spec | Ordre : nature du fil, séjour, adresse, bien ; spec mise d'accord (§3, §4.1, §8) |

## Review 2 — plage `28b594cc..d607b4f8` (le diff des correctifs seul)

Dernière review autorisée (exception « envoi au voyageur »). Arbre et SHA
vérifiés par la review ; fichiers cités tous dans le diff. **0 constat de
sécurité, 0 bloquant, 4 mineurs**, corrigés sans nouvelle review. Elle
confirme : pagination sans perte ni doublon de fil ordinaire, garde
titulaire identique à `requirePermission` et à `api/calendar.js`, `otaKey`
sans effet hors de la pastille, double qui applique vraiment le périmètre.

| # | Gravité | Constat | Suite |
|---|---|---|---|
| 1 | mineur | Le correctif 6 faisait dire « pas de fil » à un membre en lecture, sous un bouton allumé qui en ouvre un | Note neutre `cal.no_thread` pour un membre en lecture ; test |
| 2 | mineur | La mention de la liste invitait à écrire un membre sans saisie | Clé neutre `messages.thread_empty_read` (« Aucun message », fr/en/es) ; test |
| 3 | mineur | Les pages suivantes relisaient les candidats pour les jeter | Lecture des candidats seulement hors page suivante (même condition que la pagination) ; test |
| 4 | mineur | Deux preuves manquaient : lecture parallèle unique, union des pages | Tests : une seule lecture des candidats, avant l'existence des messages, aucune en page suivante ; les 7 fils ordinaires des pages 1 et 2, chacun une fois. Mutations rougies |
