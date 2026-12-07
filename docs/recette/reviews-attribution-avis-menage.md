# Reviews — attribution-avis-menage (chaque avis va à la personne du ménage qui a préparé le séjour)

Lot SANS envoi au voyageur : une review par commit, et deux reviews sans constat de
sécurité suffisent pour pousser (CLAUDE.md, « UNE REVIEW PAR COMMIT »). Les deux reviews
ont été faites par un sous-agent distinct, en lecture seule, avec un brief qui nommait
l'arbre, la branche et la plage en SHA complets, et qui interdisait de sortir de l'arbre.

Spec : `docs/specs/spec-attribution-avis-menage.md`.

| | review 1 | review 2 |
|---|---|---|
| date | 6 décembre 2026 | 6 décembre 2026 |
| arbre | `/home/claude/hotesmart-attribution` | `/home/claude/hotesmart-attribution` |
| branche | `attribution-avis-menage` | `attribution-avis-menage` |
| plage | `6cc713aa05114879437140e218116f17eac2df7c..2090d5be32d6e636a268a883350617c445dd08a0` | `2090d5be32d6e636a268a883350617c445dd08a0..19e30e7871329dc3148f6575ce5ef953fa318f7f` |
| SHA lu, déclaré par la review | `2090d5be32d6e636a268a883350617c445dd08a0` | `19e30e7871329dc3148f6575ce5ef953fa318f7f` |
| tests lancés par la review | 6 fichiers du lot, 253/253 | 7 fichiers du diff, 233/233 |
| constat SÉCURITÉ | aucun | aucun |
| correctifs | `19e30e7871329dc3148f6575ce5ef953fa318f7f` | `82beae7722c9bf231b8d44f45dfe966c4ad978d2` |

---

## Review 1 — plage `6cc713aa..2090d5be` (un commit)

### Fichiers de la plage (`git diff --name-only`, déclarés par la review)

```
api/garde.js
docs/kb/menage.md
docs/specs/spec-attribution-avis-menage.md
docs/specs/spec-prestataires-menage.md
lib/attribution-prestataire.js
lib/cron-rattacher-menages.js
migrations/2026-12-06-avis-menage-prepare.sql
migrations/2026-12-06-controle-avis-menage-prepare.sql
tests/attribution-prestataire.test.js
tests/avis-menage-prepare-sql.test.js
tests/faux-postgrest.js
tests/garde-endpoint.test.js
tests/menages-public-avis.test.js
tests/rattacher-menages.test.js
tests/stats-avis.test.js
```

### Fichiers cités, contrôlés contre cette liste

- **Dans la plage :** `migrations/2026-12-06-avis-menage-prepare.sql`,
  `migrations/2026-12-06-controle-avis-menage-prepare.sql`, `lib/attribution-prestataire.js`,
  `lib/cron-rattacher-menages.js`, `docs/specs/spec-attribution-avis-menage.md`,
  `tests/faux-postgrest.js`, `tests/attribution-prestataire.test.js`, `api/garde.js`.
- **Hors plage, déclarés « lus pour le contexte » par la review** (aucun constat n'est fondé sur
  eux seuls) : `api/avis.js`, `lib/avis/cartes.js`, `core/avis/cartes.js` (constat 2, qui répond
  au point 6 du brief : « un consommateur oublié ») ; `lib/cleaning/sync-menages-entite.js`
  (constat 1 : la sync annule, elle ne supprime pas) ; `lib/cleaning/menage-hote.js` (constat 9) ;
  vérifiés sans constat : `api/menages.js`, `api/menages-public.js`, `shared/menages-a-traiter.js`,
  `pages/menages.html`, `lib/notifications/evenements-avis.js`.

### Constats, et leur traitement

**Aucun constat SÉCURITÉ.** Cloisonnement vérifié : fonction SQL (même compte et même bien),
voie 0 (`ota_reviews.user_id`, `menages.user_id`, `menages.provider_id`, profil du compte en
amont), `api/garde.js` (identifiants des ménages du compte, avis relus avec `user_id`), droits
de la fonction (`service_role` seul), embed sans ambiguïté.

1. **DÉFAUT — un lien vers un ménage ANNULÉ après coup n'était jamais repris**, et la voie 0 le
   comptait. Un ménage n'est jamais supprimé (la sync l'annule), donc le `on delete set null` ne
   jouait pas. Reproduit par la review sur PGlite (contrôle 6 à `false`).
   → **Corrigé (19e30e78)** : la règle est écrite une fois (`menage_prepare`) et le writer remet
   CHAQUE lien d'accord avec elle à chaque passage ; la voie 0 écarte `status = cancelled` ;
   tests PGlite (annulé, plus proche, concurrent le même jour, lien posé à la main) ; spec §7.
2. **DÉFAUT — la carte de la page `/avis` nommait le ménage du DÉPART** (« ménage : X »), donc
   une autre personne que le compteur.
   → **Décision de Thierry (6 décembre 2026, ~21:58)** : « l'avis propreté compte pour la
   personne qui a fait le ménage avant l'arrivée du locataire, point. » **Corrigé (19e30e78)** :
   `api/avis.js` lit `preparateurs_des_sejours`, qui passe par `menage_prepare`.
3. **MINEUR — aucun repli si la migration manque.** → Repli ajouté en 19e30e78, **inerte dans
   les compteurs** (constat 1 de la review 2), **remplacé en 82beae77** par une sonde en GET.
   Migration appliquée sur staging et en production avant tout merge.
4. **MINEUR (intégrité) — `menage_id` modifiable par un PATCH d'un membre `avis: write`.**
   → **Traité (19e30e78)** sans trigger : le writer reprend chaque jour tout lien qui ne tient pas
   la règle, y compris vers un autre compte ou un autre ménage ; aucune lecture ne suit un lien
   d'un autre compte (filtre `menages.user_id`). Testé sur PGlite.
5. **MINEUR (tests) — les doubles ignoraient le `select`, `!inner` n'était affirmé nulle part.**
   → **Corrigé (19e30e78)** : `passeEmbedMenage` lève sur un filtre `menages.*` sans
   `menages!inner(` ; une seule chaîne `EMBED_PREPARE` pour le comptage et la liste.
6. **MINEUR — `order(received_at desc)` met les NULL en tête.** → **Corrigé (19e30e78)** :
   `nullsFirst: false` sur les trois voies ; le double honore l'ordre des NULL.
7. **MINEUR — les ères ignoraient `stay_end`.** → **Corrigé (19e30e78)** : trois branches
   (`stay_start`, puis `stay_end`, puis `received_at`), complémentaires.
8. **MINEUR (coût) — l'ancienne boucle du cron relisait des avis d'après la bascule.**
   → **Corrigé (19e30e78)** : lecture bornée à `ERE_AVANT`.
9. **MINEUR — commentaire du contrôle faux, contrôle 6 incomplet, préfixe `hote-%` recopié.**
   → **Corrigé (19e30e78)** : commentaire exact, contrôle 6 complet (plus proche, concurrent) et
   ligne 7 (« chaque lien est à jour ») ; le préfixe renvoie à `lib/cleaning/menage-hote.js` et à
   la contrainte `menages_type_hote` (option `m.type is null` non retenue).

---

## Review 2 — plage `2090d5be..19e30e78` (les correctifs, un commit)

### Fichiers de la plage (`git diff --name-only`, déclarés par la review)

```
api/avis.js
docs/kb/menage.md
docs/specs/spec-attribution-avis-menage.md
lib/attribution-prestataire.js
lib/cron-rattacher-menages.js
lib/stats-avis.js
migrations/2026-12-06-avis-menage-prepare.sql
migrations/2026-12-06-controle-avis-menage-prepare.sql
tests/attribution-prestataire.test.js
tests/avis-cartes-endpoint.test.js
tests/avis-endpoint-grille.test.js
tests/avis-menage-prepare-sql.test.js
tests/faux-postgrest.js
tests/menages-public-avis.test.js
tests/rattacher-menages.test.js
tests/stats-avis.test.js
```

### Fichiers cités, contrôlés contre cette liste

- **Dans la plage :** `lib/stats-avis.js`, `lib/attribution-prestataire.js`,
  `lib/cron-rattacher-menages.js`, `api/avis.js`, `migrations/2026-12-06-avis-menage-prepare.sql`,
  `tests/stats-avis.test.js`, `tests/faux-postgrest.js`, `docs/specs/spec-attribution-avis-menage.md`.
- **Hors plage, déclarés comme sources de mesure ou de contexte :**
  `node_modules/@supabase/postgrest-js/dist/index.cjs` (dépendance : comportement d'un HEAD en
  erreur, constat 1) ; `migrations/2026-09-03-menages-entite.sql` (reprise historique des ménages,
  constat 4a) ; `lib/avis/cartes.js` (masquage `montreSejour`, inchangé).

### Constats, et leur traitement

**Aucun constat SÉCURITÉ.** `p_user` vient toujours de `garde.accountUserId` ; les trois
fonctions sont retirées à `public`, `anon`, `authenticated` ; `menage_prepare` filtre le compte
dans ses deux parties ; le nom reste masqué par `montreSejour`.

1. **DÉFAUT — le repli « migration absente » ne jouait jamais dans les compteurs** : un HEAD en
   erreur arrive sans corps, donc sans code (`{ message: '' }`), et le test passait grâce au
   double. → **Corrigé (82beae77)** : sonde en GET (`select('id, menages!inner(id)').limit(0)`),
   une fois par client, re-sondée toutes les 5 minutes si absente ; `lib/stats-avis.js` revient à
   son état de 2090d5be ; le double rend `{ message: '' }` sur un HEAD.
2. **DÉFAUT — codes de repli trop larges** (`42703`, `42P01`, `PGRST204` cachaient une vraie
   panne). → **Corrigé (82beae77)** : `PGRST200` nommant `menages`, et rien d'autre ; une colonne
   manquante dans l'embed est une panne (test). Le drapeau « incomplet » à l'écran n'est pas
   retenu : la fenêtre n'existe qu'entre un déploiement et le collage de la migration, déjà faite
   sur staging et en production.
3. **MINEUR — curseur de l'ancienne boucle bloqué sur une file fermée.** → **Corrigé
   (82beae77)** : une page vide au-delà du début remet le curseur à zéro (tests).
4. **MINEUR — la carte et le compteur peuvent nommer deux personnes** : (a) avant la bascule, la
   carte nomme la personne de la reprise historique ; (b) la carte calcule en direct, le compteur
   lit le lien du jour. → **Assumé, inscrit dans la spec §7 (82beae77)** : écart d'au plus un jour
   ; avant la bascule, même comportement que l'ancienne carte.
5. **MINEUR — une date d'arrivée invalide effaçait tous les noms de la page.** → **Corrigé
   (82beae77)** : jours filtrés par aller-retour avant l'envoi ; un lot en panne n'efface plus les
   autres (tests).
6. **MINEUR — défense en profondeur et aller-retour de plus.** → **Corrigé (82beae77)** :
   `m.user_id = p_user` et jointure sur le profil du compte dans `preparateurs_des_sejours`, qui
   rend le nom (plus de lecture de `profiles` dans `api/avis.js`).
7. **MINEUR (coût) — le writer recalcule tous les avis datés chaque jour.** → **Inscrit dans la
   spec §6 (82beae77)** : négligeable aujourd'hui (~800 avis) ; à l'échelle visée, borner le
   recalcul aux séjours récents.

---

## Après les deux reviews

Les correctifs de la review 2 (`19e30e78..82beae77`) n'ont pas eu de troisième review : deux
reviews sans constat de sécurité, la règle dit « on pousse ».

**Contre-épreuve des tests neufs**, trois fois, par `git archive` hors de l'arbre, tests de la
tête posés sur le code d'avant :

| tests de | contre le code de | résultat |
|---|---|---|
| `2090d5be` | `6cc713aa` | chaque test neuf rougit (trois l'ont été après renforcement : « sans date », « autre compte », « réassigné », qui passaient d'abord pour une mauvaise raison) |
| `19e30e78` | `2090d5be` | chaque test neuf rougit, sauf deux gardes négatives : « une AUTRE panne de la voie 0 reste une panne » (liste et compteur), qui protègent le repli contre un élargissement |
| `82beae77` | `19e30e78` | 9 rouges : chaque test neuf rougit, sauf deux : « une date d'arrivée invalide fait lever la lecture entière » (mesure du comportement SQL, vraie aussi avant) et « une page vide AU DÉBUT ne réécrit rien de plus » (garde négative) |
