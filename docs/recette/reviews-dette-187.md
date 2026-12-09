# Review — dette 187 : la Session du moteur ne propose que la carte

Décision de Thierry du 8 décembre 2026 (option 1). Registre : `docs/kb/dettes-v1.md`,
ligne 187. KB : `docs/kb/moteur-reservation.md` §11 et §14. Spec :
`docs/specs/spec-bons-cadeaux.md` §3.9, `docs/specs/spec-moteur-reservation.md`.

## Review 1 (8 décembre 2026) — aucun constat de sécurité

- **Arbre lu** : `/home/claude/hotesmart-carte-seule`, branche `fix-dette-187-carte-seule`.
- **Plage** : `2b5eb49aa0d9492983b37c96906966ac18a8330e..0cc6be7b338d56adcab8720b16dfcb744ae2270e`
  (un commit, cinq fichiers : `api/book-pay.js`, `tests/book-pay-carte.test.js`,
  `docs/kb/dettes-v1.md`, `docs/kb/moteur-reservation.md`, `docs/specs/spec-bons-cadeaux.md`).
- **Contrôle d'arbre** : la review a confirmé `HEAD` = `0cc6be7b…` et `git status` vide.
  Tous les fichiers cités sont dans la plage, sauf deux, que la review a déclarés
  « hors plage » elle-même : `docs/specs/spec-moteur-reservation.md` (même phrase que le
  constat 3) et, pour le contexte, `api/bon-public.js`, `api/stripe.js`,
  `lib/moteur-paiement.js`, `lib/moteur-creation.js`, `lib/moteur-annulation.js`, lus
  sans constat.
- **Verdict** : rien de bloquant ; aucune fuite entre comptes, aucune garde contournée.
  Les constats 1 et 2 touchent l'argent, avec un effet borné dans le temps au déploiement.
- **Réponses aux questions posées** :
  - `api/book-pay.js` est le seul `checkout.sessions.create` du moteur ;
    `api/bon-public.js` est déjà en carte seule, `api/stripe.js` est l'abonnement
    HôteSmart.
  - Aucun paramètre en conflit : pas de `payment_method_configuration`, pas de capture
    manuelle. Le paramètre est dans les types du SDK (API `2025-07-30.basil`).
  - Le test « dette 187 » rougit contre `2b5eb49a` (28/29) et passe à J+30, J+200 et
    J+400.

| # | constat | gravité | suite donnée |
|---|---|---|---|
| 1 | une Session créée par le code d'avant, encore ouverte au déploiement, reste payable par ses moyens d'origine (rendue par le bloc « Session déjà créée » de `api/book-pay.js`, ou onglet resté ouvert) — au plus ~35 min, et seulement si l'hôte a un moyen différé actif | mineur, argent | **vérification au go prod** au lieu de code : aucune tentative `pending` avec une `checkout_session_id` et une tenue vivante (lecture seule) avant le merge, sinon attendre son expiration. Une garde dans le code n'aurait pas couvert l'onglet resté ouvert. Écrit dans `api/book-pay.js` (commentaire), KB moteur §14 et registre 187 |
| 2 | le commentaire, le KB §14 et le message du test disaient « au pire un 400, la tentative suivante passe » et justifiaient la clé inchangée par « une clé neuve créerait une seconde Session payable » : les deux sont inexacts | mineur, argent (texte seul) | corrigé : le texte dit le vrai effet — un 400 de Stripe pendant au plus ~5 min, jusqu'au renouvellement de la tenue qui change la clé ; la justification inexacte est retirée. Aucune ligne de code changée |
| 3 | le KB §11 (et la spec moteur, hors plage) disaient encore « les moyens de paiement locaux restent chez Stripe » ; la carte seule retire aussi iDEAL, Bancontact, PayPal, Link, Klarna | mineur, doc | corrigé dans le KB §11, la spec moteur, le KB §14 et le registre 187. Signalé à Thierry (s'il veut garder PayPal, à dire avant la prod) |
| 4 | le test vérifie deux fois la même clé, et son message reprend la justification inexacte du constat 2 | style | message corrigé ; l'assertion est gardée (elle fige la décision « clé inchangée ») |
| 5 | le registre dit « soldée » avant le merge, et sa dernière colonne disait encore « à trancher par Thierry » | style | dernière colonne mise à jour : « tranché le 8 décembre, option 1 … soldée au merge en production » |

Correctifs sans nouvelle review (règle « une review par commit » : aucun constat de
sécurité), dans `df073f90d93bb8ca972a8c37a32bbf7bd3342533`. Fichiers de ce commit :
`api/book-pay.js` (commentaire seul), `tests/book-pay-carte.test.js` (message
d'assertion seul), `docs/kb/dettes-v1.md`, `docs/kb/moteur-reservation.md`,
`docs/specs/spec-moteur-reservation.md`.

Tests : suite complète 10491/10491 sur `0cc6be7b`. Après les correctifs, les fichiers
concernés : 294/294 (`tests/book-pay-carte.test.js`, `tests/registre-numeros.test.js`,
et les dix fichiers qui lisent les docs du moteur).
