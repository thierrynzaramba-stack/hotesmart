# Reviews du lot « annuler et rembourser » — trace

- **Arbre** : `/home/claude/hotesmart-annulation`
- **Branche** : `annuler-rembourser`, partie de `main` à `cd6fed719b79bbb8d8034491a386d9089017e9a3`
- **Trois reviews**, comme le permet l'exception « envoi au voyageur » (CLAUDE.md,
  « une review par commit », décision de Thierry du 27 octobre 2026) : le lot
  envoie au voyageur l'e-mail d'annulation. La review 1 a trouvé un constat de
  sécurité, la review 2 (correctifs seuls) un autre ; la review 3 (correctifs
  seuls) est la dernière, et ce qu'elle trouve se corrige sans nouvelle review.

## Review 1 — le lot entier

- **Plage** : `cd6fed719b79bbb8d8034491a386d9089017e9a3..d493e8744fc05da408b76edd1c5131e0a5aa19de`
  (23 fichiers). Le rapport nomme cet arbre et ce `HEAD`, rien modifié ; deux
  scripts de reproduction dans `/tmp/revue-annul/`, hors dépôt.
- **Fichiers cités** : `lib/moteur-annulation.js`, `api/reservation-directe.js`,
  `pages/calendrier.html`, `shared/calendrier-resa.js`, `lib/email-voyageur.js`,
  `docs/kb/dettes-v1.md` — tous dans la plage. Déclarés **hors plage, pour
  contexte** : `lib/stripe-hote.js`, `lib/channels/channex.js`,
  `api/book-webhook.js`, `lib/booking-changes-dispatch.js`.
- **Constats de sécurité : 1.**

| # | constat | gravité | suite |
|---|---|---|---|
| 1 | un rejeu pouvait rendre l'argent deux fois (remboursement fait à la main après l'alarme, ou rejeu après 24 h : la clé d'idempotence seule ne voit ni l'un ni l'autre) | **sécurité** | **corrigé** : Stripe relu avant chaque essai, seul le reste depuis le geste part (`refund_base_cents`). Tests « rendu à la main », « rendu en partie », « base du geste » |
| 2 | `cleDeLHote` levait hors du `try` après le canal : « rien n'a été annulé » affiché alors que le canal avait annulé | argent | **corrigé** : tout dans le `try`, et `conclureSansLever` après le canal. Test |
| 3 | rejeux concurrents : deux appels Stripe, fausse alarme, `echec` sur `fait` | état | **corrigé** : transitions conditionnelles (état + `refund_updated_at`), rejeu qui se réserve, délai compté depuis le dernier état. Tests |
| 4 | « Réessayer » inatteignable une fiche fermée ; le second e-mail ne part que par ce rejeu | argent | **noté** : l'alarme demande le remboursement à la main ; un rejeu tardif ne rend jamais deux fois. Dette 173 élargie (relance automatique par le cron, lot dédié) |
| 5 | une issue incertaine du canal traitée comme un refus certain : réservation annulée sans remboursement ni alarme | argent | **corrigé** : seul un 4xx (hors 408, 425, 429) rend le geste ; sinon il reste, alarme, rejeu qui relit la réservation ; au rejeu, jamais « certain ». Tests |
| 6 | un remboursement partiel déjà fait dans Stripe ignoré | correction | **corrigé** : il réduit le maximum (aperçu et serveur). Tests |
| 7 | la fiche ignorait l'état d'un geste commencé | écran | **corrigé** : « Réessayer » ou « Reprendre l'annulation » au montant enregistré. Tests sur le banc |
| 8 | carte annoncée à tort à 23:58 le dernier jour (délai jugé au geste ici, à la synchro chez le consommateur 5) | mineur | **noté** en KB (écart connu) ; le consommateur appartient au lot B1 |
| 9 | l'alerte de repli parlait de « confirmation » | texte | **corrigé** : elle nomme l'e-mail ; la confirmation garde ses mots. Test |

Contre-épreuve sur `d493e874` : 14 rouges dans `tests/moteur-annulation.test.js`,
4 dans `tests/annulation-moteur-fiche.test.js`, 1 dans le test SQL, 1 dans
`tests/email-annulation.test.js`.

## Review 2 — les correctifs de la review 1

- **Plage** : `d493e8744fc05da408b76edd1c5131e0a5aa19de..8684607750c38ba178c8c602cbcb76c95deb0397`
  (16 fichiers). Le rapport nomme cet arbre et ce `HEAD` ; scripts dans
  `/tmp/revue2/`, hors dépôt.
- **Fichiers cités** : `lib/moteur-annulation.js`, `lib/email-voyageur.js`,
  `pages/calendrier.html`, les deux migrations, `docs/kb/dettes-v1.md` — dans la
  plage. Hors plage, pour contexte : `api/reservation-directe.js`, `vercel.json`,
  `lib/moteur-creation.js`, le SDK Stripe.
- Constats 1, 2, 3, 5, 6, 7 et 9 de la review 1 : **fermés**. Format des
  horodatages vérifié (`URLSearchParams` encode « + », Postgres compare des
  valeurs). Migration cohérente.
- **Constats de sécurité : 1.**

| # | constat | gravité | suite |
|---|---|---|---|
| A | un essai « mort » dont l'appel Stripe vivait encore (80 s × 3 du SDK, fonction sans `maxDuration`) pouvait rendre de nouveau ce qu'un rejeu rendait sous une autre clé | **sécurité** | **corrigé** : clé dérivée de l'état relu `bkan_<id>_<rendu vu>` (deux essais du même état fusionnent chez Stripe), appel borné (20 s, un rejeu), `maxDuration: 60` pour `api/reservation-directe.js`. Test |
| B | une erreur d'écriture d'état après le canal lue comme « un autre essai a la main » : 409, ni remboursement ni alarme | argent | **corrigé** : `passer` distingue l'erreur ; après le canal, alarme « à rembourser à la main » et réponse « annulée, remboursement en échec ». Tests |
| C | annulation incertaine dont le rejeu reçoit un refus net : cul-de-sac | mineur | **noté** : dette 173 (c) |
| D | second e-mail « remboursé » sur un rejeu qui n'a rien rendu | mineur | **corrigé** : l'e-mail ne part que si l'essai a rendu de l'argent (ou au premier passage). Test |
| E | l'alarme affirmait « le voyageur a été prévenu » | mineur | **corrigé** : l'e-mail part d'abord, l'alarme dit s'il est parti. Test |

Contre-épreuve sur `86846077` : les 5 tests ajoutés rougissent.

## Review 3 — les correctifs de la review 2 (dernière)

- **Plage** : `8684607750c38ba178c8c602cbcb76c95deb0397..123281638c777dcd2d015a738d54b3ab5077176d`
  (5 fichiers). Le rapport nomme cet arbre et ce `HEAD` ; reproductions dans
  `/tmp`, supprimées ; rien modifié.
- **Fichiers cités** : `lib/moteur-annulation.js`, `tests/moteur-annulation.test.js`,
  `docs/kb/dettes-v1.md`, `vercel.json` — dans la plage. Hors plage, pour
  contexte : `api/reservation-directe.js`, `lib/email-voyageur.js`,
  `lib/channels/channex.js`.
- A, B, D (dans son cas), E : **fermés**. Clé dérivée de l'état : deux essais ne
  peuvent pas rendre deux fois ; blocage de 24 h sur le même état, assumé.
  `vercel.json` valide, sans effet sur les autres fonctions. Les six appels de
  `passer` traitent `{ erreur }` là où ils lisent le résultat.
- **Constats de sécurité : 0.** Dernière review : corrigés sans nouvelle review.

| # | constat | gravité | suite |
|---|---|---|---|
| 1 | le correctif D pouvait laisser le voyageur SANS e-mail d'annulation (essai mort après le remboursement et avant l'e-mail, rejeu qui trouve l'argent rendu) ; le test figeait ce comportement | important (envoi au voyageur) | **corrigé** : l'e-mail « remboursé » part toujours quand l'argent est rendu (un double vaut mieux qu'un silence) ; un « en cours » figé est un premier passage pour l'e-mail. Test inversé, test ajouté |
| 2 | issue incertaine de l'e-mail annoncée « pas parti » | mineur | **corrigé** : « PEUT-ÊTRE parti ». Test |
| 3 | une création Stripe sans réponse annoncée « REFUSÉE », avec « à rembourser à la main » | mineur | **corrigé** : « refusé ou sans réponse : vérifier chez Stripe, puis rembourser à la main ce qui manque ». Test |

Contre-épreuve sur `12328163` : les 3 tests touchés rougissent.
