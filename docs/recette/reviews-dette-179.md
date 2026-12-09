# Review — dette 179 : la fiche de réservation dit la carte cadeau et son recrédit

Décision de Thierry du 9 décembre 2026. Registre : `docs/kb/dettes-v1.md`, ligne 179.
KB : `docs/kb/bons-cadeaux.md` §3.17. Spec : `docs/specs/spec-bons-cadeaux.md` §17.6.
Feu vert du chef de file sur les fichiers le même jour (branche partie de `main`
`d98125fe8da4d80645f124fed4908126211ca8d9`).

## Review 1 (9 décembre 2026) — aucun constat de sécurité, aucun bloquant

- **Arbre lu** : `/home/claude/hotesmart-fiche-carte`, branche `dette-179-fiche-carte-cadeau`.
- **Plage** : `d98125fe8da4d80645f124fed4908126211ca8d9..3141f86a1c2455ad7156f1d77b3bfba8690f3c3d`
  (un commit, onze fichiers : `api/calendar.js`, `lib/bons-cadeaux/fiche.js`,
  `shared/calendrier-resa.js`, `pages/calendrier.html`, `shared/i18n/{fr,en,es}.json`,
  `tests/fiche-carte-cadeau.test.js`, `docs/kb/bons-cadeaux.md`, `docs/kb/dettes-v1.md`,
  `docs/specs/spec-bons-cadeaux.md`).
- **Contrôle d'arbre** : la review a confirmé `HEAD` = `3141f86a…` et `git status` vide.
  Tous les fichiers cités sont dans la plage. Lus en contexte seulement, déclarés tels :
  `api/calendar.js` (`gardeSurBiens`), `lib/booking-changes-dispatch.js`,
  `lib/bons-cadeaux/regles.js`, `lib/bookings-snapshot-status.js`, `lib/booking-changes.js`,
  `lib/moteur-creation.js`, `lib/moteur-annulation.js` et les migrations du schéma.
- **Vérifié sans défaut** : cloisonnement (quatre lectures bornées au compte, tentative
  bornée aux biens de la garde puis au bien de la réservation, `property_id` uuid contre
  référence texte respectés) ; fin du code jamais lue pour un membre ; même règle que le
  dispatcher (`readStatus`, politique figée, jour Paris) ; aucune panne ne fait tomber la
  fiche ; toutes les valeurs échappées au rendu ; montants au centime ; i18n complète.

| # | constat | gravité | suite donnée |
|---|---|---|---|
| 1 | le test « en parallèle » passait contre un `await` de trop (mesuré par mutation) | mineur, test | les deux lectures retardées ; chacune doit commencer avant la fin de l'autre. Mutant `await` tué |
| 2 | une panne de la tentative disait « détail indisponible » sur les réservations directes saisies à la main | mineur | règle de la vente du moteur (`estVenteMoteur(raw)`, lib/moteur-annulation.js), « directe » seulement si `raw` manque ; chargement paresseux protégé. Test : Airbnb et saisie à la main → rien ; directe sans `raw` → indisponible |
| 3 | une fin de code illisible disparaissait sans le dire (`code_fin` est `NOT NULL`) | mineur | `code_indisponible` au titulaire, affiché « (code indisponible) » ; rien au membre |
| 4 | plusieurs annulations : « à vérifier » si une seule tombe dans le délai, alors que le dispatcher ignore une annulation rétablie avant son passage ; `limit(20)` du plus récent écartait les plus anciennes | mineur | écart prudent gardé et écrit (fichier, KB §3.17) : il ne dit jamais « hors délai » à tort ; borne portée à 100 lignes |
| 5 | mesure APRÈS du point 8 de la case performance non faite à la remise | mineur, process | elle se fait sur staging à la recette (spec §17.6) ; au chef de file de dire si cela suffit |
| 6 | commentaire de `api/calendar.js` : « Airbnb ou Booking n'en paie aucune requête de plus » | mineur | corrigé : toute fiche paie la lecture de la tentative (+1) |
| 7 | « Paid by card » ambigu ; un recrédit sans instant lisible finissait sur « le » | mineur | « Paid by bank card » ; clé `cal.gc_recreditee_sans_date` (fr, en, es) |
| 8 | tests manquants : fin de code piégée, membre limité à un bien, parité dispatcher / fiche | mineur, test | ajoutés : rendu en texte sans balise (ordinateur et téléphone) ; membre de La bulle seule → carte sans code, membre d'un autre bien → 403 avant toute lecture ; parité dans `tests/dispatch-carte-cadeau.test.js` (cinq politiques, été et hiver, heures de bascule). Mutant « jour UTC » tué |

Correctifs sans nouvelle review (règle « une review par commit » : aucun constat de
sécurité). Mutants tués après correctifs, sur une copie hors de l'arbre : jour UTC au
lieu de Paris, `await` de la tentative, règle « directe » seule sur panne, fin de code
manquante tue.
