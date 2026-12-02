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

⚠ Ces quatre réglages restent en place jusqu'à la fin de la recette. Pour
revenir à l'état d'avant : les trois colonnes à `NULL`, le lien désactivé,
`BOOKING_ENGINE_PAYMENT=false` et un nouveau déploiement — ou rejouer
`scripts/seed-staging.sql`.

## 1. Résultats — staging, 2 décembre 2026 (Thierry présent)

Carte de test : 200 €, fin `…PMZK`, mode test, valable au 30 novembre 2027.

| # | pièce | attendu | constaté |
|---|---|---|---|
| 1 | La carte paie TOUT (2 nuits, 160 €) | « Carte cadeau − 160 € · À payer 0 € », bouton « Réserver », aucune Session Stripe ; refus du canal → carte rendue | conforme. Aucune Session, aucun PaymentIntent ; `utilisation −16000 → solde 4000`, Channex 422, `recredit 16000 → solde 20000` (`echec_crs`), tenue `levee`, tentative `refunded`, page « votre carte cadeau a été recréditée » |
| 2 | Carte PARTIELLE (4 nuits, 320 €) | « Carte cadeau − 200 € · À payer 120 € », Stripe demande 120 € ; refus du canal → carte rendue, 120 € remboursés | conforme. Session et PaymentIntent présents ; tenue `convertie 20000` avant le canal, `utilisation −20000 → solde 0`, Channex 422, `recredit 20000 → solde 20000`, carte `active`, tentative `refunded` |
| 3 | Code faux six fois | cinq refus « pas valable pour ce logement », le sixième « Trop de codes incorrects. Réessayez dans 15 minutes. » | conforme. 5 essais comptés (`scope = moteur`), une seule adresse, hachée |
| 4 | Paiement abandonné | la tenue de la carte est levée à l'expiration de la Session | **à jouer** |

La pièce 3 a été jouée par la session dans le navigateur de Thierry, sur sa
demande ; les pièces 1 et 2 par Thierry.

## 2. Production (après le go de Thierry, lui présent)

1. Migration et contrôle (7 lignes `true`) **avant** le merge dans `main`.
2. Une réservation directe sur La bulle payée par une carte cadeau réelle :
   réservation créée chez Channex, carte débitée, e-mail au voyageur avec les
   deux parts.
3. L'annuler dans le délai de la politique : la carte est recréditée seule
   (consommateur 5, D25), une fois.
