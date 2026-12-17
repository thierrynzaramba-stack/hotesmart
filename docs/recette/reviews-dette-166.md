# Reviews — dette 166 (lot A : la réponse de l'hôte ferme tout)

Spec : `docs/specs/spec-info-manquante-reponse-hote.md` §2 A. Lot qui touche
l'**envoi au voyageur** : trois reviews au plus, la dernière limitée au diff des
correctifs.

## Review 1 — 2 décembre 2026

Arbre `/home/claude/hotesmart-d166`, branche `dette-166-reponse-hote`, plage
`eeba5d1512752e68bab48bc0deef00bb2ef3d8fa..1fc5ffa1ee7a572bf4a674ce60280042a514cb68`
(13 fichiers, tous dans le diff ; tête constatée par le relecteur). Suites du lot
vertes, J+30 et J+200 sans rouge, contre-épreuve à 11 rouges, mutations faites sur
une copie jetable.

**Verdict : rien de bloquant, aucun constat de sécurité. Aucun envoi au voyageur
n'est ajouté par le lot : tous les chemins neufs retirent un envoi ou refusent sur
une lecture en panne.** Un constat IMPORTANT, sept MINEURS.

| # | Gravité | Où | Constat | Suite donnée |
|---|---|---|---|---|
| 1 | IMPORTANT | `lib/cron-classify.js` (A1), `shared/info-manquante.js` (A3) | A1 et A3 comparent la réponse de l'hôte au `created_at` de la tâche. Réponse tapée dans l'appli AVANT le passage du cron qui crée la tâche, importée ensuite : la question reste ouverte et la carte s'affiche, alors que A2 retire la proposition du même fil. | Corrigé : une question est close si l'hôte a répondu après sa création **ou** après le dernier message du voyageur qu'elle porte (`source_thread`, mis à jour à chaque complétion). Les deux conditions sont nécessaires : la première ferme le cas du §0 (un « d'accord » du voyageur plié dans la tâche après la réponse de l'hôte), la seconde le cas de la review. L'écran fait de même : la carte se cache si l'hôte a répondu après la question, ou s'il a le dernier mot sur le voyageur. Écart à la spec noté dans sa section « réalisation ». |
| 2 | MINEUR | `lib/cron-classify.js` (A4) | `remerciementApresHote` regardait le dernier message côté hôte en sautant les modèles : un « merci » à un modèle restait sans réponse dès que l'hôte avait écrit un jour. Contraire à l'Inventaire de la spec. | Corrigé : le message qui précède IMMÉDIATEMENT le lot doit être `host`. |
| 3 | MINEUR | `lib/cron-classify.js` (chemin Beds24) | Si l'index de nos envois Beds24 tombe, tout redevient `host` : A1/A2/A4 fermeraient sur un message de l'IA ou d'un modèle. | Corrigé : index en panne, ni fermeture ni A4 sur ce bien pour ce passage. |
| 4 | MINEUR | `pages/messages.html` | Une proposition retirée (`expired`) pendant que la page est ouverte : « Envoyer » rend 409 et la page dit « Cette réponse vient de partir ». | Corrigé : un 409 dont le statut est `expired` dit « Retirée : vous avez déjà répondu au voyageur ». |
| 5 | MINEUR (tests) | `tests/guestflow-boucle.test.js` | Aucun test ne fige les filtres compte/bien de la lecture, ni les conditions de statut des deux écritures (course avec le claim). | Corrigé : tâche d'un autre compte et d'un autre bien sur la même réservation, intacte ; tâche passée à `sending` entre la lecture et l'écriture, non réécrite. |
| 6 | MINEUR | `shared/info-manquante.js` | `estReponseHote` réécrit la règle « `host` seul » sans test de parité avec `lib/guestflow/reponse-hote.js`. | Corrigé : test de parité sur un jeu de messages commun. |
| 7 | MINEUR (doc) | KB, spec du 10 novembre | La règle inverse (« un message d'attente ne clôt jamais la question », review 3 constat 2 du lot Messages) reste écrite dans `docs/kb/messages-v5.md` et deux commentaires d'`api/messages.js` ; la note ajoutée à la spec du 10 novembre dit que Oui / Non « deviennent » deux réponses (dette 167, pas faite). | Corrigé : la KB et les commentaires disent la règle du 23 novembre — le message de l'hôte du §0 était lui-même un message d'attente, et Thierry a demandé que la carte parte. « deviendront (dette 167) ». |
| 8 | MINEUR | `lib/guestflow/brouillons-dus.js`, test A2 | `reponsesHote` absent faisait sauter le contrôle en silence ; la tâche « neuve » du test A2 portait un message absent du fil donné au cron. | Corrigé : paramètre absent = refus (`reponses_hote_illisibles`) ; le fil du test porte le message, et l'anti-rejeu le reconnaît. |

Hors tableau, noté : une expiration A2 est silencieuse, donc toute ligne `host`
qui n'est pas une vraie réponse (écho importé avant notre trace, dette 163 ; lien
de facture de `api/factures-voyageur.js`) retire une réponse de l'IA sans
prévenir.

**Correctifs de la review 1 (2 décembre 2026).** Suite complète : 9729 / 9729.
Fichiers du lot à J+60 : 0 rouge ; à J+200 : 1 rouge, préexistant et hors du lot
(`tests/guestflow-messages-en-attente.test.js`, « modèle signé GuestFlow », dès
J+150 — dette 124 ; même rouge mesuré sur `eeba5d15`, sans le lot). Contre-épreuve
contre `1fc5ffa1` : 6 rouges (constats 1 ×2, 2, 3, 4, 8). Les tests du constat 5
gardent un comportement déjà juste ; ils sont prouvés par mutation : filtre de
compte retiré, condition `pending` retirée, condition `pending_validation` retirée,
garde de l'index Beds24 retirée — un rouge chacune.

## Review 2 — 2 décembre 2026 (la dernière : diff des correctifs seulement)

Plage `1fc5ffa1ee7a572bf4a674ce60280042a514cb68..c00985d2a0314384b43c821f56acac751fbde09a`
(21 fichiers, tous dans le diff ; tête constatée). Correctifs 1, 4, 5 et 6 de la
review 1 jugés justes ; 303/303, J+60 sans rouge, J+200 le seul rouge préexistant
(dette 124). **Aucun constat de sécurité. Dernière review : tout se corrige sans
nouvelle relecture.**

| # | Gravité | Où | Constat | Suite donnée |
|---|---|---|---|---|
| 1 | IMPORTANT | `lib/cron-classify.js` (A4) | Régression créée par le correctif du constat 2 : un message `system` Beds24 entre la réponse de l'hôte et le « merci » faisait rater A4, et l'émoji repartait sous l'hôte. | Corrigé : on remonte depuis le lot en sautant ce qui n'est ni `host`, ni `ai`, ni `auto` ; A4 si le premier trouvé est `host`. Test `system` ajouté. |
| 2 | MINEUR | `lib/cron-classify.js` (Beds24) | Index de nos envois non fiable : `hoteFiable` coupait aussi les barrières contre l'envoi (A2 du cron, A4) — donc une panne AUTORISAIT l'envoi, contraire à la règle du lot. Plafond durable et muet. | Corrigé : index non fiable → pas de fermeture, mais les brouillons différés dépassés par ce `host` incertain sont DÉSARMÉS (rendus à l'hôte, échéance vidée, motif dit), et un remerciement qui le suit devient une proposition à valider, jamais un envoi. Lecture de l'index bornée aux réservations du fil ; panne et plafond tracés dans le rapport du cycle. Limite des messages automatiques natifs de Beds24 notée dans la KB. |
| 3 | MINEUR (tests) | tests | Trois gardes sans test : plafond de l'index, `hoteFiable` sur A4, 409 `expired` sur « Modifier puis Envoyer ». | Corrigé : trois tests. |
| 4 | MINEUR | `pages/messages.html` | « Modifier puis Envoyer » sur une proposition retirée : la note dit « Retirée », mais le texte tapé par l'hôte est perdu. | Corrigé : sur un 409 `expired`, le texte revient dans la saisie, rien ne part. |

**Correctifs de la review 2 (2 décembre 2026).** Suite complète : 9735 / 9735.
Fichiers du lot à J+60 : 0 rouge ; à J+200 : le seul rouge préexistant (dette 124).
Contre-épreuve contre `c00985d2` : 6 rouges, un par test neuf.
