# Recette — calendrier à deux mois de la page de réservation

Spec : `docs/specs/spec-moteur-reservation.md` §9. KB : `docs/kb/moteur-reservation.md` §16.
Branche `book-calendrier-deux-mois`, recettée dans `staging` à
`e517fb003e5960ab6761f22c2b7badfa7d947015` (la branche y était à `6bde2b7f` ; le
commit suivant, `82bec4d9`, ne change que la documentation et un commentaire de test).

## Préparation (staging, 6 décembre 2026, go de Thierry)

« Recette — Studio Centre » (`1ea931bb-f7c3-43ab-a537-07b4186af374`) :
`base_price = 80`, `provider_room_type_id = 'STG-ROOM-1'`,
`provider_rate_plan_id = 'STG-RATE-1'` (identifiants fictifs ; avant : les trois à
`NULL`), et son lien de réservation `7ac13ff1-023d-4c78-91d5-c537348e8269` réactivé.
Paiement laissé coupé (`BOOKING_ENGINE_PAYMENT=false`) : page de démonstration.

## Résultats — staging, 6 décembre 2026 (Thierry présent)

| pièce | geste | attendu | résultat |
|---|---|---|---|
| 1 | ouvrir la page | décembre 2026 et janvier 2027 seuls ; « ‹ » inactif, « › » actif | conforme (capture faite à la demande de Thierry) |
| 2 | « › » puis « ‹ » | janvier–février, puis retour décembre–janvier | conforme |
| 3 | arrivée 28 janvier, « › », départ en février | séjour à cheval conservé, calendrier resté sur février–mars | conforme (départ choisi le 4 février : 7 nuits, 560 €) |
| 4 | « › » jusqu'au bout | novembre–décembre 2027, « › » inactif | conforme |
| 5 | langue ES puis FR | mêmes mois, traduits ; libellés des flèches traduits | conforme (vérifié par lecture de la page : « noviembre 2027 / diciembre 2027 », « Mes anterior / Mes siguiente ») |

Non joué en recette : l'affichage sur téléphone (même page, même code ; la seule
nouveauté visuelle est la barre « ‹ › »).

## Retour arrière (fait le 6 décembre 2026, contrôlé en base)

Lien `7ac13ff1…` désactivé ; les trois colonnes du bien remises à `NULL`.
