# Spec — Neutraliser le prix par logement (27 décembre 2026)

Fil « abonnements ». Branche `neutraliser-prix-par-logement`, partie de `main`
`33d6878eb82b6bbf46711e6596ba34c434f939c4`. Domaine **ARGENT** : Thierry présent
juste après le merge.

Exception à la consigne « aucune ligne de code avant le go sur la spec des
offres » : go de Thierry du 27 décembre 2026, pour ce seul lot.

## 1. Décision de Thierry (27 décembre 2026)

Question t de `docs/specs/spec-offres-grilles.md` (branche
`offres-grilles-spec`) : « le neutraliser tout de suite, sans attendre la
grille ? » — **« oui on enlève »**.

## 2. Le constat

- `lib/billing.js` ouvrait un abonnement Stripe par compte (19 € les deux premiers logements, 15 € du 3e au 9e, 10 € dès le 10e, essai de 15 jours sans carte) dès qu'un premier logement devenait actif, pour tout compte **hors bêta**.
- Un compte qui s'inscrit n'a aucune ligne `accounts`, donc n'est pas en bêta.
- Ce prix n'est plus le prix décidé : la grille Gratuit / Starter / Pro le remplace, et elle n'est pas codée.

## 3. Mesure en production (27 décembre 2026, 00 h 50, lecture seule, éditeur SQL)

| Mesure | Valeur |
|---|---|
| Utilisateurs | 9 |
| Lignes `accounts` | 1, en bêta |
| Abonnements du modèle par logement (`accounts.stripe_subscription_id`) | **0** |
| Clients Stripe dans `accounts` | 0 |
| Comptes hors bêta ayant au moins un logement actif | **1** |
| Lignes `subscriptions` (ancien modèle par module) | 2, toutes deux `canceled`, de mai 2026, sur un compte hors bêta |

Lecture : aucun abonnement par logement n'a jamais été ouvert en production,
donc **il n'y a rien à défaire**. Un compte hors bêta a pourtant un logement
actif sans abonnement : pourquoi la création ne s'est pas faite pour lui
(prix Stripe absent, activation antérieure au code, échec) n'est **pas
mesuré** — le tableau de bord Stripe n'a pas été lu.

## 4. Ce que le lot fait

`lib/billing.js`, `syncAccountBilling` : **plus aucune création**.

- Un compte sans abonnement rend `{ qty, skipped: 'creation_neutralisee' }`, **avant** toute lecture de prix : aucun appel Stripe, aucune écriture dans `accounts`.
- Vrai quel que soit l'appelant (`api/channel-events.js`, `lib/cron-beds24-props.js`) et même si `creer: true` est passé.
- `creer: false` (l'archivage) garde son motif `sans_abonnement`.
- Un compte en bêta reste ignoré comme avant.

Ce que le lot **ne change pas** :

- Un abonnement **déjà ouvert** continue d'être aligné : quantité à la baisse sans remboursement, arrêt en fin de période au dernier logement archivé, levée d'un arrêt programmé. Règle du 7 novembre 2026 (« archiver arrête la facturation tout de suite ») conservée. Aucun n'existe aujourd'hui en production (§3).
- Le code de création reste dans le fichier, inatteignable (`CREATION_OUVERTE = false`). Le lot Stripe de la grille le **remplace** ; il ne rouvre pas le drapeau.
- `api/stripe.js` (paiement par module, depuis Réglages › Abonnement) n'est **pas** touché : un hôte peut toujours y démarrer un essai de module à la main. Hors de la question t ; à traiter avec la grille (spec des offres, lot 4), ou plus tôt si Thierry le demande.
- Le site public annonce toujours « 19 € par bien, essai gratuit 15 jours » (`index.html`) : hors de ce lot.

## 4 bis. Limites connues, préexistantes, non corrigées par ce lot

Relevées par la review ; sans effet tant qu'aucun abonnement de ce modèle
n'existe en production (§3). À reprendre au lot Stripe de la grille, qui
réécrit ce fichier.

- `syncAccountBilling` ne lit pas l'erreur de la lecture de `accounts`. Si elle échoue sur un compte qui **a** un abonnement, l'alignement est sauté sans que rien le dise (le retour dit `creation_neutralisee`, ou `sans_abonnement` à l'archivage). Une lecture en échec ne peut en revanche plus mener à une création, ce que l'ancien code permettait.
- Pour un abonnement existant, le prix est encore lu chez Stripe (`prices.list`) à chaque alignement alors qu'il ne sert plus : « aucune lecture de prix » n'est vrai que pour un compte sans abonnement. Aucun test ne l'affirme.
- Le cas « lecture de `accounts` en échec » n'est prouvé par aucun test, seulement par lecture du code.
- Dans `lib/billing.js`, l'ancien bloc de commentaire « STATUT : creation + increment implementes » n'est pas mis à jour, et le commentaire de la garde cite `docs/specs/spec-offres-grilles.md` sans dire qu'il vit sur la branche `offres-grilles-spec` tant qu'elle n'est pas mergée.

## 5. Tests

`tests/billing-creation-neutralisee.test.js`, 7 tests, harnais de
`tests/billing-sans-archives.test.js` (double de Stripe qui enregistre tout
appel, lectures de prix comprises).

Contre-épreuve contre `main` `33d6878e` (`git archive` dans `/tmp`, test
copié) : **3 rouges sur 7**, exactement les trois tests de la fermeture ; les
quatre autres (bêta, archivage, alignement, arrêt) sont verts des deux côtés,
c'est leur rôle : ils tiennent ce qui ne doit pas changer.

## 6. Case performance

Sans objet : aucun écran, aucun endpoint d'écran, aucune donnée affichée. Le
seul effet mesurable est en moins, à la première activation d'un logement :
trois appels Stripe (`prices.list`, `customers.create`, `subscriptions.create`)
et jusqu'à deux écritures dans `accounts`.

## 7. Guide et repères

**Sans objet** : aucun écran ne change, et l'hôte ne voit ni ne fait rien de
différent. La section 36 du guide ne décrit pas l'abonnement par logement.

## 8. Recette après le merge (Thierry présent)

Rien n'est visible à l'écran. La vérification se fait en base, en lecture :
après le prochain logement activé sur un compte hors bêta,
`accounts.stripe_subscription_id` reste vide pour ce compte, et aucun client
ni abonnement n'apparaît dans Stripe (mode test).
