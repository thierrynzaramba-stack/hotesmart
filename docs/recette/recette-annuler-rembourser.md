# Recette du lot « annuler et rembourser » — staging

- **Date** : 6 décembre 2026, Thierry présent (argent et envoi au voyageur).
- **Arbre recetté** : `staging` à `e517fb003e5960ab6761f22c2b7badfa7d947015`, qui
  contient le merge du lot `43e7dc31f2a2f2b3419d9641ddc8d6266e3e3d71` (branche
  `annuler-rembourser` à `29b7a56fed589a5158a1da102b706cead681ccba`).
- **Migration** `2026-12-04-annulation-moteur` appliquée sur staging avant le
  merge, contrôle 3/3.
- **Stripe** : mode test, compte du compte de recette (`6c413095-…`), webhook
  branché. **Staging n'envoie aucun e-mail** (pas de clé Brevo) : l'e-mail au
  voyageur se recette en production.

## 0. Préparation de staging (et son retour arrière)

Staging garde le moteur fermé : `BOOKING_ENGINE_PAYMENT=false` (spec du moteur,
§15 point 8 ; même pratique que la recette des cartes cadeaux B1).

| réglage | avant | pendant la recette | après (rétabli) |
|---|---|---|---|
| politique de « Recette — Création V5 » (`b2b81646-…`) | `non_remboursable` | `flexible_j2` | `non_remboursable` |
| lien de réservation de ce bien | aucun | un lien actif (`OP6R8WNH…`) | révoqué (`lien_inconnu`) |
| `BOOKING_ENGINE_PAYMENT` (hotesmart-staging, Production) | `false` | `true` | `false` |
| déploiement de staging | `e517fb00` | Create Deployment de `e517fb00` | Create Deployment de `e517fb00`, Ready, Production |

Vente de test, payée par Thierry (carte de test 4242) : tentative
`a18bed6e-431c-40f4-9eb8-298ab2fdda5f`, réservation Channex staging
`8976c132-6cf7-427f-801d-50fb51aeb358`, 21 → 22 décembre 2026, 80,00 €, tout par
carte bancaire, politique `flexible_j2`, `booked`.

## 1. Résultats — état en base relu en lecture seule

| # | pièce | attendu | constaté |
|---|---|---|---|
| 1 | La fiche de la vente | « Annuler et rembourser », pas l'annulation sans remboursement ; aucun appel de plus à l'ouverture ; aperçu au clic | conforme. Ouverture : `GET /api/calendar`, `GET /api/messages`, rien d'autre ; au clic, un seul `GET /api/reservation-directe`. Panneau : « Annulation gratuite jusqu'à 2 jours avant l'arrivée — dans le délai », « Payé : 80,00 € », « de 80,00 € à 80,00 € », champ à 80,00 et focus dessus, bouton « Annuler la réservation et rembourser 80,00 € » |
| 2 | Montant hors bornes, dans la page | refusé, rien ne part | conforme. 50 et 90 : `aria-invalid`, « Saisissez un montant entre 80,00 € et 80,00 €. », aucun `DELETE` |
| 3 | Gardes du serveur (requêtes faites à la main, go de Thierry) | sans montant : 409 `reservation_moteur` ; 5000 : 400 `montant_hors_bornes` ; rien ne bouge | conforme. 409 `reservation_moteur` et 400 `montant_hors_bornes` (bornes 8000/8000), `private, no-store` sur les deux ; en base : `booked`, `cancelled_at` null, `refund_status` null. (Un premier essai avec un identifiant de bien erroné a rendu 404, sans effet.) |
| 4 | Le geste (clic de Thierry) | annulée chez Channex, 80 € remboursés, état tracé | conforme. Fiche refermée ; en base : `status = refunded` (le webhook Stripe `charge.refunded` a fait la transition : la part bancaire est rendue en entier), `cancelled_at = 2026-12-06 21:20:08.665+00`, `cancelled_by` = l'identité de Thierry, `refund_cents = 8000`, `refund_base_cents = 0`, `refund_status = fait`, `refund_error` null, `refund_updated_at = 21:20:10.353+00`. La barre a quitté le calendrier (Channex staging a renvoyé l'annulation), et la nuit du 21 décembre est de nouveau disponible à 80 € sur la page publique |
| 5 | E-mail d'annulation au voyageur | reçu, montant juste | **non recettable sur staging** (aucun envoi d'e-mail) : en production |

## 2. Production (au go de Thierry, lui présent)

1. Migration `2026-12-04-annulation-moteur` en production, contrôle relayé
   (3 lignes `true`), **avant** le merge dans `main`.
2. Après le merge : la vente réelle préparée par le fil bons cadeaux, **La bulle,
   19 → 20 janvier 2027** (Channex `f4fa5413-cb63-4088-902e-82a16d240895`,
   50 € par carte cadeau, 70 € par Stripe). Attendu : 70 € remboursés et rien de
   plus, la carte cadeau remontée seule à 50 € au passage suivant du cron, et
   l'e-mail « annulée » reçu avec ses montants.
