# Reviews — dette 169 (lot B : relire le fil chez Channex avant de classer)

Spec : `docs/specs/spec-info-manquante-reponse-hote.md` §2 B. Lot qui touche
l'**envoi au voyageur** (il décide si l'IA répond) : trois reviews au plus, la
dernière limitée au diff des correctifs.

## Review 1 — 3 décembre 2026

Arbre `/home/claude/hotesmart-d169`, branche `dette-169-relecture-fil`, plage
`5aa616c23fae5748a67499d9423d47d69e2b19a3..1bd75c428e1428b6c1ca50c550d55164e0dfcdb2`
(9 fichiers, tous dans le diff ; tête constatée par le relecteur, qui a lu en
plus, pour contexte, `lib/cron-channel-props.js`, `api/inbound-email.js` et
`api/messages.js`). Suite complète 9753 / 9753 ; à J+60 et J+200, seuls les
rouges de la dette 124, identiques sur la base.

**Verdict : trois constats bloquants. Aucune fuite entre comptes ; récursion
sans boucle ; doublons avec l'import et le webhook tenus par l'index unique.**

| # | Gravité | Où | Constat | Suite donnée |
|---|---|---|---|---|
| 1 | BLOQUANT | `lib/channels/channex.js` (`relireFil`, `channelCall`), `lib/cron-classify.js` | Le plafond de 5 s n'est vérifié qu'entre deux pages, alors que `channelCall` rejoue chaque GET 4 fois : sur un 429, il dort `Retry-After` sans limite ; sur un 5xx, 15 s. Mesuré : 429 avec `Retry-After: 3` → 5 appels, 12 s. Un 429 long tue le cycle au mur de 60 s, avant les codes d'accès (`processArrivalCodes` passe après la classification) — et chaque cycle recommence, la règle des 10 minutes ne s'évaluant qu'au retour. | Corrigé : `channelCall` prend `sansRejeu` et `delaiMaxMs` (par défaut, rien ne change) ; la relecture appelle sans rejeu, bornée au temps restant (une échéance dépassée rend `timeout`). Un **disjoncteur par cycle** : le premier refus du partenaire (429, 5xx, réseau, échéance) coupe les relectures suivantes du cycle, qui suivent la règle des 10 minutes — un cycle ne paie qu'une attente, au plus 5 s. |
| 2 | BLOQUANT | `lib/cron-classify.js` (`relecteurDuFil`) | Un fil de résa directe (e-mail, `api/inbound-email.js`) n'a jamais de `provider_thread_id` : relecture `fil_inconnu`, donc aucun classement avant 10 minutes et une erreur à chaque passage. Ce n'est pas un fil Channex, la spec ne le vise pas. Le double du banc ajoutait un fil à chaque message, d'où le silence des tests. | Corrigé : un fil dont aucun message ne porte d'identifiant n'est pas relu (`relecteurPour`), il se classe comme avant ; compteur `relecturesSansFil`, aucune erreur par passage. |
| 3 | BLOQUANT | `lib/channels/channex.js` (`relireFil`) | `recordMessage` ne lève jamais : un insert refusé rend `{ ok: false }`, ignoré, et la relecture se déclare complète. La réponse de l'hôte manque au fil relu, le lot est jugé inchangé et l'IA répond sous l'hôte, sans trace. | Corrigé : une écriture rendue `ok: false` arrête la relecture, `ecriture_coeur`. Elle ne déclenche pas le disjoncteur : ce n'est pas le partenaire. |
| 4 | MINEUR | `lib/channels/channex.js` (`getPropertyMessages`) | `provider_thread_id` sélectionné sans repli : colonne absente → lecture vide → classification Channex muette. | Vérifié : la colonne existe en production — la requête de preuve de la dette 129, collée en production le 2 décembre, la lit (« fil présent, fil au cœur ») ; staging a reçu le lot 1 avant la prod. Pas de repli ajouté. |
| 5 | MINEUR (doc) | spec, réalisation | Coût réel : deux appels par lot (la page, puis la page vide), pas un. | Corrigé : la section « réalisation » de la spec déclare les deux appels, et les autres écarts. |
| 6 | MINEUR (tests) | `tests/relecture-fil.test.js` | Le test du 429 dure 15 s (vraies attentes) et ne compte ni les appels ni la durée : il valide le constat 1. | Corrigé : 429 avec `Retry-After: 30` → un appel, moins d'une seconde ; 503 → un appel ; partenaire pendu → coupé à l'échéance. |
| 7 | MINEUR (tests) | `tests/guestflow-boucle.test.js` | Non couverts : le vrai `getPropertyMessages` avec `bookingId` et fil ; un reclassement en mode Auto (un seul envoi) ; un reclassement dont le nouveau lot est déjà traité (0 appel). | Corrigé : la vraie lecture du cœur (filtres compte, bien, réservation ; fil rendu) ; reclassement en Auto → un appel, un envoi ; lot relu déjà traité → aucun appel. |
| 8 | MINEUR | `lib/channels/channex.js` | `ota` : la relecture passe `snap.source` brut, l'import `normOta`. La traduction « unique » ne l'est pas pour ce champ. Sans effet trouvé. | Corrigé : `normOta` appliqué au canal de l'appelant. |

**Correctifs de la review 1 (3 décembre 2026).** Contre-épreuve contre
`1bd75c42` : 7 rouges (constats 1 ×4, 2, 3, et le canal normalisé). Les tests qui
gardent un comportement déjà juste sont prouvés par mutation sur une copie :
écriture refusée qui couperait le disjoncteur, seconde relecture au second tour,
anti-rejeu retiré du second tour, message déjà au cœur traité en échec, lecture
du cœur sans filtre de réservation — chacune rougit son test.

## Review 2 — 3 décembre 2026 (diff des correctifs seul)

Arbre `/home/claude/hotesmart-d169`, branche `dette-169-relecture-fil`, plage
`1bd75c428e1428b6c1ca50c550d55164e0dfcdb2..d3b78dcf9abde76fcf83514c7617b1fb1e570744`
(8 fichiers, tous dans le diff ; tête constatée par le relecteur). Suite
complète 9763 / 9763. Le relecteur a mesuré `AbortSignal.timeout` avec le vrai
`fetch` de Node 22 : en-têtes jamais envoyés et corps bloqué, tous deux coupés
à l'échéance ; un 429 en HTML rendu en 6 ms, statut 429, disjoncteur armé.

**Verdict : aucun constat de sécurité, aucun constat bloquant. Six mineurs,
corrigés sans nouvelle review (deux reviews sans constat de sécurité : on
pousse).**

| # | Gravité | Où | Constat | Suite donnée |
|---|---|---|---|---|
| 1 | MINEUR | `lib/cron-classify.js` | Le disjoncteur ne coupe qu'après un échec : un partenaire lent qui répond fait payer près de 5 s à chaque lot — mesuré, quatre relectures, 18,4 s. | Corrigé : budget de 8 s de relectures par cycle (`BUDGET_CYCLE_RELECTURES_MS`), l'échéance d'un lot ne le dépasse jamais ; épuisé, motif `budget_relecture_epuise`. |
| 2 | MINEUR (tests) | `tests/guestflow-boucle.test.js` | Le disjoncteur n'était testé que sur le 429 : le réduire au 429, ou ne plus l'armer sur une exception, laissait tout vert. | Corrigé : un test par motif (échéance, 5xx, fil interrompu, exception), un appel pour deux lots. Les deux mutations rougissent. |
| 3 | MINEUR | `lib/channels/channex.js` | `sansRejeu` supprime aussi le rejeu réseau : un ECONNRESET isolé reporte le cycle. | Assumé et écrit (commentaire et KB) : un retard de 5 minutes, jamais un envoi à tort. |
| 4 | MINEUR | `lib/channels/channex.js` | `delaiMaxMs` sans `sansRejeu` ne bornait pas l'appel entier (chaque rejeu recréait un délai). | Corrigé : `delaiMaxMs` coupe aussi les rejeux. Test : `delaiMaxMs` seul → un appel ; sans options → le 429 est rejoué comme avant. |
| 5 | MINEUR | `lib/cron-classify.js` (`relecteurPour`) | Le critère était l'absence de fil, pas la nature de la réservation : une résa OTA dont le webhook n'aurait pas posé le fil se classait sans relecture. | Corrigé : seule une résa directe (`estDirecte`, `lib/notif-hote-resa.js`) sans fil saute la relecture ; une OTA sans fil attend (`fil_inconnu`). |
| 6 | MINEUR | `lib/cron-classify.js` | `relecturesSansFil` comptait des passages, y compris un fil retenu par le garde-fou. | Corrigé : compté au moment où la relecture aurait lieu. |

**Correctifs de la review 2.** Contre-épreuve contre `d3b78dcf` : 5 rouges
(constats 1 ×2, 4, 5, 6). Mutations sur une copie : disjoncteur réduit au 429
→ 3 rouges ; disjoncteur non armé sur exception → 1 rouge.

