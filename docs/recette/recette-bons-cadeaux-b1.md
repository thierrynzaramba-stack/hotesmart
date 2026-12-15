# Recette — cartes cadeaux, lot B1

Spec : `docs/specs/spec-bons-cadeaux.md` §16.7. KB : `docs/kb/bons-cadeaux.md`
§3.12 à §3.15. Traces des reviews : `docs/recette/reviews-bons-cadeaux-b1.md`.

**Décision de Thierry (2 décembre 2026)** : recette **partielle sur staging,
puis complète en production**. Staging n'a aucun logement relié à Channex :
une réservation payée par carte y est refusée par le canal, ce qui éprouve le
chemin « la carte est rendue », pas celui de la réservation créée. La
réservation réelle payée par carte, puis annulée dans le délai (D25), se joue
en production, Thierry présent.

## 0. Préparation de staging (2 décembre 2026, 23 h 10 – 23 h 35)

1. Migration `2026-12-02-bons-cadeaux-b1.sql` appliquée, contrôle 7/7
   (relayé au chef de file, qui a mergé dans `staging` à `aada5b61`).
2. « Recette — Studio Centre » (`1ea931bb-f7c3-43ab-a537-07b4186af374`) rendu
   payable par le moteur : `base_price = 80`, `provider_room_type_id =
   'STG-ROOM-1'`, `provider_rate_plan_id = 'STG-RATE-1'` — des identifiants
   **fictifs**, que Channex refuse (422). Avant : les trois à `NULL`.
3. Un lien de réservation « Recette cartes cadeaux B1 » sur ce bien, rattaché
   à l'offre « Rien que nous deux » de staging.
4. `BOOKING_ENGINE_PAYMENT=true` sur le projet Vercel `hotesmart-staging`
   (il était à `false` ; spec §12, point 8), puis « Create Deployment » de la
   tête de `staging` (`de164acd`, qui contient `aada5b61`).

**Retour arrière fait le 3 décembre 2026, recette finie** : lien détaché de
l'offre et désactivé, les trois colonnes du bien remises à `NULL` (contrôlé en
base), `BOOKING_ENGINE_PAYMENT=false` sur `hotesmart-staging`, puis « Create
Deployment » de la tête de `staging` (`ce6c5caf`).

## 1. Résultats — staging, 2 décembre 2026 (Thierry présent)

Carte de test : 200 €, fin `…PMZK`, mode test, valable au 30 novembre 2027.

| # | pièce | attendu | constaté |
|---|---|---|---|
| 1 | La carte paie TOUT (2 nuits, 160 €) | « Carte cadeau − 160 € · À payer 0 € », bouton « Réserver », aucune Session Stripe ; refus du canal → carte rendue | conforme. Aucune Session, aucun PaymentIntent ; `utilisation −16000 → solde 4000`, Channex 422, `recredit 16000 → solde 20000` (`echec_crs`), tenue `levee`, tentative `refunded`, page « votre carte cadeau a été recréditée » |
| 2 | Carte PARTIELLE (4 nuits, 320 €) | « Carte cadeau − 200 € · À payer 120 € », Stripe demande 120 € ; refus du canal → carte rendue, 120 € remboursés | conforme. Session et PaymentIntent présents ; tenue `convertie 20000` avant le canal, `utilisation −20000 → solde 0`, Channex 422, `recredit 20000 → solde 20000`, carte `active`, tentative `refunded` |
| 3 | Code faux six fois | cinq refus « pas valable pour ce logement », le sixième « Trop de codes incorrects. Réessayez dans 15 minutes. » | conforme. 5 essais comptés (`scope = moteur`), une seule adresse, hachée |
| 4 | Paiement abandonné (3 nuits, 240 €) | Stripe demande 40 € ; Session fermée sans payer ; la carte reste tenue, puis la tenue est levée à l'expiration de la Session | conforme. Page : code lu dans le fragment puis retiré de l'adresse, « Carte cadeau − 200 € · À payer 40 € » ; Stripe : 40,00 €, « carte cadeau −200.00 EUR » ; tentative créée à 11:10:42 UTC (3 décembre), tenue `active 20000` ; à 11:45:43 UTC, `checkout.session.expired` : tentative `expired`, tenue `levee`, carte à 200 € `active` |
| 4 bis | La même carte, pendant la tenue, sur d'autres dates | refus « utilisée par un autre paiement en cours » (review 1, constat 5), pas « entièrement utilisée » | conforme : « Cette carte cadeau est utilisée par un autre paiement en cours. S'il a été abandonné, elle sera de nouveau disponible d'ici une heure. » |

Les pièces 1 et 2 ont été jouées par Thierry ; les pièces 3, 4 et 4 bis par la
session, dans le navigateur de Thierry, sur sa demande (le code de la carte de
test donné par lui).

⚠ La pièce 4 bis laisse une tentative `pending` sans Session (8 au 10 mars
2027) : sur staging, sans cron, elle n'expire pas d'elle-même. Elle ne tient
plus rien (ni nuits passé son échéance, ni carte).

## 2. Production (après le go de Thierry, lui présent)

1. Migration et contrôle (7 lignes `true`) **avant** le merge dans `main`.
2. Une réservation directe sur La bulle payée par une carte cadeau réelle :
   réservation créée chez Channex, carte débitée, e-mail au voyageur avec les
   deux parts.
3. L'annuler dans le délai de la politique : la carte est recréditée seule
   (consommateur 5, D25), une fois.

### 2 bis. Résultats — production (Thierry présent)

| # | pièce | constaté |
|---|---|---|
| 1 | Migration, 3 décembre 2026 | contrôle avant : 7 × `false` ; migration collée à l'empreinte (SHA-256 `3c5fae94…f77f`, 18 525 octets) ; contrôle après : 7 × `true`. Puis merge dans `main` par le chef de file (`cd6fed71`, déployé à 22:52:39Z) |
| 2 | Vente réelle, 4 décembre 2026, 12:31 UTC | La bulle, 19 → 20 janvier 2027, 120 € ; la carte réelle de Thierry (fin `ERBT`, 50 €) ; page : « Carte cadeau −50,00 € · À payer 70,00 € », 70 € payés par Stripe en mode réel. Tentative `7dbbac18` `booked`, part carte 5000 ; tenue `convertie` 5000 ; un seul mouvement `utilisation −5000 → solde 0`, carte `spent` ; réservation Channex `f4fa5413-cb63-4088-902e-82a16d240895` (Offline) arrivée au cœur ; e-mail au voyageur avec les deux parts, conforme |
| 3 | Annulation dans le délai, 6 décembre 2026, 22:09:47 UTC | geste « Annuler la réservation et rembourser 70,00 € » du lot annuler-rembourser (fil Calendrier), cliqué par Thierry. Relu par cette session en base (lecture seule) : tentative `refunded`, 7000 remboursés par Stripe ; cœur `cancelled` ; **un seul** `recredit +5000 → solde 5000`, motif `annulation_politique`, acteur `dispatcher` (consommateur 5) à 22:10:34 UTC ; carte `active`, fin de validité inchangée (1er décembre 2027, déjà au-delà d'aujourd'hui + 3 mois) |

Cron (`cron_stats`, lecture seule) : 857 passages de `cron` depuis le déploiement
de B1 (3 décembre, 22:52:39Z) ; dernier relevé à 22:15:24Z le 6 décembre
(8,7 s, 136 requêtes, 5 appels externes). Le fil Calendrier a relevé sur la carte
20 le passage de 22:10:24Z, celui qui a porté le recrédit (`dispatch_changements` :
3 événements, 1 changement).

Observation, hors B1 : `bookings_snapshot.date_annulation` est vide pour cette
annulation Offline. Le recrédit n'en dépend pas (il a eu lieu) ; à regarder par
le fil du cœur.

**Lot B1 clos le 6 décembre 2026.**
