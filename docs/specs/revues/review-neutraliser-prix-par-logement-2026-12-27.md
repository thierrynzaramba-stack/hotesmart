# Review — lot « neutraliser le prix par logement » (27 décembre 2026)

Fil « abonnements ». Review par un agent distinct, en lecture seule. Une seule
review : aucun constat de sécurité, donc pas de relecture.

## Ce que la review a déclaré avoir lu (première ligne de son rapport, mot pour mot)

> ARBRE lu : /home/claude/hs-neutre — BRANCHE : neutraliser-prix-par-logement — HEAD : 034b979a7538ac5f4bd07843d0a55dc72fef6010 — PLAGE : 33d6878eb82b6bbf46711e6596ba34c434f939c4..034b979a7538ac5f4bd07843d0a55dc72fef6010. `git diff --name-only` rend exactement les trois fichiers attendus ; arbre propre avant et après (lecture seule, rien modifié).

Rapport brut conservé dans la session du fil, non perdu.

## Fichiers cités

- **Dans le diff** : `lib/billing.js`, `tests/billing-creation-neutralisee.test.js`, `docs/specs/spec-neutraliser-prix-par-logement.md`. Tous ses constats portent sur des lignes de ces trois fichiers.
- **Hors du diff, déclarés par la review elle-même comme preuves** (mot pour mot) :

> FICHIERS CITÉS HORS DU DIFF (comme preuves, non relus en entier) : api/channel-events.js, lib/cron-beds24-props.js, lib/logement/archive.js, api/stripe.js, scripts/create-stripe-product.js, tests/billing-sans-archives.test.js, tests/logement-archive.test.js, tests/outils/horloge-decalee.js, pages/guide.html, index.html, migrations/0001-triggers-auth-users.sql, migrations/2026-09-01-profils-et-droits-structures.sql.

Aucun fichier hors de l'arbre.

## Verdict (mot pour mot)

> Verdict : le lot fait ce qu'il annonce. Aucun constat de sécurité, aucun défaut bloquant ; quatre mineurs.

## Constats — relevé du fil, pas mot pour mot

**Sécurité / argent : aucun.** Vérifié par la review : le seul `subscriptions.create` de l'arbre est inatteignable ; la garde précède tout appel Stripe pour une quantité nulle, un compte sans ligne `accounts` et une lecture de `accounts` en erreur ; trois appelants, aucun dans `scripts/` ; `api/stripe.js` ouvre toujours un paiement par module (déclaré hors lot par la spec, §4).

**Défaut : aucun.** Aucun appelant ne dépend de `created` ni du nouveau motif ; `creer: false`, la garde bêta et l'alignement sont inchangés. Contre-épreuve refaite par la review : 3 rouges sur 7 contre `33d6878e`. Horloge décalée à J+60 et J+400 : 7 sur 7.

| # | Mineur | Suite donnée |
|---|---|---|
| 1 | L'erreur de la lecture de `accounts` n'est pas lue (préexistant) : alignement sauté en silence pour un compte qui a un abonnement. | **Non corrigé**, inscrit en §4 bis de la spec. |
| 2 | `prices.list` reste appelé pour un abonnement existant alors que le prix ne sert plus. | **Non corrigé**, inscrit en §4 bis. |
| 3 | Aucun test du cas « lecture de `accounts` en échec » ; le test 6 n'affirme rien sur `prices.list`. | **Non corrigé**, inscrit en §4 bis. |
| 4 | Spec : « un appel Stripe de moins » (c'est trois) ; commentaires de `lib/billing.js` (bloc STATUT ancien, renvoi à une spec d'une autre branche). | Spec **corrigée** (§6). Commentaires du code **non touchés**, inscrits en §4 bis. |

Pourquoi le code n'est pas retouché après la review : la suite complète est
mesurée sur `034b979a`, et les mineurs 1 à 3 changeraient un comportement
d'argent sans review. Seuls des fichiers de `docs/` changent après ce SHA.

## Non vérifié par la review (dit par elle)

Les mesures de production de la spec §3 et l'état réel de Stripe ; que la base
de production n'ait pas un `handle_new_user` différent des migrations ; la
suite complète (elle n'a lancé que les trois fichiers de facturation : 46
verts sur 46).
