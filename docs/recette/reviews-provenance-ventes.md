# Reviews du lot « provenance des ventes directes » — trace

- **Arbre** : `/home/claude/hs-prov` (worktree)
- **Branche** : `provenance-ventes`, partie de `main` à `33d6878eb82b6bbf46711e6596ba34c434f939c4`
- **Une review**, sans constat de sécurité ni bloquant : les mineurs sont corrigés
  sans nouvelle review (CLAUDE.md, « une review par commit »).

## Review 1 — le lot entier — NON TRACÉE, NON COMPTÉE

Rapport brut perdu (session résumée, rien sur disque) : son en-tête ne peut pas
être recopié. Marquée non comptée par le chef de file le 28 décembre 2026
(précédent menages-fiches). Ses constats corrigés restent dans l'arbre.

- **Plage** : `33d6878eb82b6bbf46711e6596ba34c434f939c4..38ddd338ef24370b9a6f4c068d6b39d9e7a0d3c0`
  (32 fichiers). Le rapport nomme cet arbre, cette branche et ce `HEAD`, rien modifié.
- **Fichiers cités** : `migrations/2026-12-27-provenance-ventes.sql`,
  `lib/provenance.js`, `pages/offrir.html`, `lib/bons-cadeaux/webhook.js`,
  `api/calendar.js`, `lib/notif-hote-resa.js`, `api/booking-links.js`,
  `pages/calendrier.html`, `lib/bons-cadeaux/contenu.js`, `api/book-pay.js`,
  `api/bon-public.js` — tous dans la plage. Cité hors plage, pour contexte :
  `lib/moteur-annulation.js` (cycle de statuts).
- **Constats de sécurité : 0. Bloquants : 0.**

| # | constat | gravité | suite |
|---|---|---|---|
| 1 | le bilan comptait une vente annulée (`status` reste `booked`, `cancelled_at` rempli) | mineur | **corrigé** : `and a.cancelled_at is null` (fonction et index partiel) ; test |
| 2 | l'index (user_id, created_at) ne servait pas : filtre sur le jour de Paris seul | mineur | **corrigé** : bornes brutes sur `created_at` (±1 jour) avant le jour de Paris exact |
| 3 | une carte d'avant le lot dont `source` sort de la liste blanche retombe sur « Direct / inconnu » | mineur | **noté** au KB (voulu) |
| 4 | `provenanceDeLaVente()` appelée deux fois sur /offrir | mineur | **corrigé** : lue une fois |

## Correctif né de la suite complète

`tests/fiche-carte-cadeau.test.js` comptait UNE lecture de `booking_attempts`
sur la fiche ; la provenance en ajoute une, EN PARALLÈLE (déclarée en case
performance, point 1). Le test compte désormais la lecture carte (filtre
`gift_card_cents > 0`, inchangé) et vérifie la lecture de provenance : une seule,
colonne `provenance` seule, bornée au compte, à la réservation et aux biens.

## Tests

Suite complète : **11879 tests, 0 rouge**.

## Correctif hors review — libellés de la convention UTM (28 décembre 2026)

Demande marketing, accord de Thierry : `lib/provenance.js` (`canal`, `libelle`)
suit la convention des campagnes (Meta Ads, E-mail, QR code (logement), valeur
inconnue telle quelle, campagne seulement pour une pub). Affichage seul, aucune
garde ni écriture touchée : mineur, sans nouvelle review. Test réécrit.

## Review 2 — LA PREMIÈRE COMPTÉE (28 décembre 2026)

En-tête du rapport, recopié mot pour mot :

```
ARBRE LU : /home/claude/hs-prov
BRANCHE : provenance-ventes
HEAD : c4e3cd3b1cc18addeba3b91e5bd4889e3fd65005
PLAGE : 33d6878eb82b6bbf46711e6596ba34c434f939c4..c4e3cd3b1cc18addeba3b91e5bd4889e3fd65005
FICHIERS DE LA PLAGE : 34
```

Fichiers cités : lib/provenance.js, migrations/2026-12-27-provenance-ventes.sql —
dans la plage.

| # | constat | gravité | suite |
|---|---|---|---|
| 1 | `utm_*` admet `:` `/` `+` espace : une valeur forgée par le visiteur s'affiche à l'hôte du compte | mineur | noté : pas de fuite entre comptes, le lien d'une carte ne porte aucune clé utm |
| 2 | facebook/instagram + medium payant → « Meta Ads » | mineur | gardé : une pub Meta, quelle que soit la source déclarée |
| 3 | `g.status <> 'cancelled'` écarte un status NULL | mineur | noté (sans effet si la colonne est remplie) |

**Constats de sécurité : 0. Bloquants : 0.** Pas de nouvelle review.

## Migration appliquée sur staging (28 décembre 2026)

Appliquée sur hotesmart-staging (ortyofzzdsthlhqmzsnq), à la demande de Thierry. Suite complète sur c4e3cd3b : 11880 tests, 11880 verts, 0 rouge.
Premier essai REFUSÉ par Postgres (`aggregate functions are not allowed in
GROUP BY`, `group by … 9` = le `sum`) : corrigé en `10` (c4e3cd3b), test
ajouté, contre-épreuve rouge contre `9`. Second essai : Success. Contrôle :
5 lignes, 5 `ok = true`.
