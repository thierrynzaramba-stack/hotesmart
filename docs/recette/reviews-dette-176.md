# Reviews — dette 176 (le pseudo-fil sans réservation n'est pas un fil)

Correctif de la dette 166, trouvé à sa vérification en production le
6 décembre 2026. Portée décidée par Thierry : aucune clôture A1/A2 ni règle A4
sur le pseudo-fil `'unknown'`, comportement d'avant la 166, rien d'autre.
Lot qui touche l'envoi au voyageur.

## Review 1 — 7 décembre 2026

Arbre `/home/claude/hotesmart-d176`, branche `fix-dette-176-unknown`, plage
`fd22b5537678cfd4ded91c0605c7092b4bc52dc7..1181876d9967b3fb7fdf71d4743087497a82b3ad`
(8 fichiers, tous dans le diff ; tête constatée par le relecteur, qui a lu en
plus, pour contexte, `lib/channels/channex.js`, `lib/record-message.js`,
`api/channel-message.js` et `lib/canal-voyageur.js`). Suite complète
10352 / 10352. Contre-épreuve du relecteur contre `67cfdf4b` (les trois
fichiers `lib` vérifiés au blob) : les 5 rouges annoncés.

**Verdict : aucun constat de sécurité, aucun bloquant. Aucun chemin n'applique
encore A1, A2 ou A4 au pseudo-fil ; aucun fil avec réservation ne perd la règle
(valeurs sondées, mutation `return true` rougie) ; un « merci » sur le
pseudo-fil ne peut partir dans aucun mode (pas d'instantané : `sans_canal` en
immédiat, `reservation_introuvable` à l'échéance). Quatre mineurs.**

| # | Gravité | Où | Constat | Suite donnée |
|---|---|---|---|---|
| A | MINEUR (tests) | `tests/guestflow-brouillons-dus.test.js` | Le test A2 à l'échéance rougit contre la 166 sur une scène impossible en production : le banc invente un instantané pour `'unknown'`, et une réponse de l'hôte à une demande est stockée avec `booking_id` NUL, que la lecture `.in('booking_id', ['unknown'])` ne trouve jamais. La garde de l'échéance est donc défensive ; le test vérifiait seulement « pas `expired` » et laissait partir le brouillon. | Corrigé : scène sans instantané, 0 envoi et motif `reservation_introuvable` exigés ; le test dit que la garde est défensive. |
| B | MINEUR (tests) | `tests/guestflow-boucle.test.js` | « Quelle que soit sa forme » ne prouvait que `'unknown'` : pour `null`, `''`, `undefined`, la tâche restait rangée sous `'unknown'` et la requête ne pouvait pas la trouver. | Corrigé : la tâche est rangée sous la même clé que celle passée (`String(id)`). |
| C | MINEUR (doc) | `docs/kb/dettes-v1.md` ligne 176, `docs/kb/guestflow.md` | « 9 tâches » et « 8 closes à tort » sans explication ; « ni expiration A2 à l'échéance » se lit comme une part de l'incident. | Corrigé : 9 touchées dont 1 à raison (fil `16ca3d28`) ; garde défensive écrite comme telle. |
| D | MINEUR (doc) | `docs/kb/dettes-v1.md` lignes 166 et 129 | La 166 n'écrit pas l'exception ; la suite ajoutée à la 129 se lit comme si le regroupement par fil était en production (seules les données le sont) ; deux renvois de lignes de `cron-classify.js` périmés (374 et 420, devenus 406 et 452). | Corrigé. |

Hors portée, noté par le relecteur, et antérieur à la 166 : le même mélange
existe sur le pseudo-fil dans `fermerTachesPause`, dans la garde « dernier
message de l'hôte » et dans l'écartement des propositions périmées. Cela
relève de la suite rattachée à la dette 129.

**Correctifs de la review 1.** Aucune nouvelle review : aucun constat de
sécurité (règle « une review par commit »).
