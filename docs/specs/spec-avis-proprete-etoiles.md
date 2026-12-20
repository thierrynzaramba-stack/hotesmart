# Spec — la propreté d'un avis Airbnb se lit aussi par ses étoiles

Branche `avis-proprete-etoiles`, partie de `main` (`73e823bd`). Décisions de
Thierry du 20 décembre 2026, dans le fil ménages.

## 1. Le constat

La note de propreté qu'Airbnb transmet par Channex (catégorie `clean`, stockée
dans `ota_reviews.score_clean`, sur 10 : une étoile vaut 2) ne servait qu'à un
seuil bas : 3 étoiles ou moins → « remarque ». Un avis à 5 étoiles en propreté
sans un mot sur le ménage était classé « rien signalé » : il ne comptait pas
pour la prestataire. Question de Thierry : « sans texte, si la personne met
5 étoiles ? ».

Mesure en production du 20 décembre 2026 (lecture seule, avis Airbnb via
Channex, tous comptes) :

| étoiles propreté | positif | remarque | rien signalé |
|---|---|---|---|
| 1 (2/10) | 0 | 2 | 0 |
| 2 (4/10) | 0 | 3 | 0 |
| 3 (6/10) | 0 | 11 | 1 |
| 4 (8/10) | 38 | 5 | 26 |
| 5 (10/10) | 341 | 3 | 197 |
| sans note, visible | 0 | 1 | 0 |
| masqués (sans note, sans texte) | 0 | 0 | 61 |

Aucun verdict Airbnb n'est corrigé à la main aujourd'hui (`verdict_source`
vaut `auto` partout). Les 61 avis masqués n'ont pas de note : Airbnb la cache
avec le texte, et ils sont déjà hors de tout compte.

## 2. Les règles (décisions de Thierry)

- **R1 — 5 étoiles = positif**, même sans texte, et même avec un texte qui ne
  parle pas de propreté.
- **R2 — 4 étoiles = neutre** (« rien signalé ») : « cela signifie qu'il y a un
  défaut relevé ». Neutre même avec un compliment de propreté dans le texte ou
  une mention positive cochée.
- **R3 — 3 étoiles ou moins = remarque** (inchangé pour 1 à 3 étoiles sans
  mention ; nouveau quand une mention de propreté sans polarité envoyait le
  texte à l'IA).
- **R4 — le reproche l'emporte** : une mention négative cochée, ou un reproche
  de propreté dans le texte, donne une remarque quelles que soient les étoiles.
- **R5 — les étoiles s'affichent dans tous les cas** : sur la carte de l'avis
  (page Avis), sur la fiche du ménage (page Ménages) et dans l'app de la
  prestataire.
- **R6 — tout l'historique est reclassé**, sauf les classements corrigés à la
  main par l'hôte (`verdict_source = 'humain'`, jamais touchés).

**Portée : Airbnb seulement.** Booking n'a pas d'étoiles : via Beds24 le seuil
« note de propreté ≤ 6/10 → remarque » reste tel quel ; via Channex la note
reste ignorée (échelles incohérentes, KB avis-voyageurs §3). Un avis Airbnb
sans note exploitable (masqué, note absente ou nulle) suit l'ancienne règle.

## 3. Comment c'est fait

**Un seul module : `lib/avis/etoiles-proprete.js`.**
- `etoilesProprete(avis)` : le nombre d'étoiles (1 à 5) d'un avis Airbnb à note
  de propreté strictement positive, sinon `null`. `Math.round(score / 2)`,
  borné à 1..5 (Airbnb ne rend que des notes paires ; l'arrondi ne sert qu'à
  ne jamais afficher « 3,5 étoiles »).
- `verdictDesEtoiles(n)` : 5 → `positif`, 4 → `rien_signale`, ≤ 3 → `remarque`.
- `combinerAvecEtoiles(resultat, etoiles)` : la règle R1-R4 appliquée à ce que
  le reste de la classification a conclu. Une remarque reste une remarque (R4).
  Sinon, ce sont les étoiles qui décident. L'extrait ne survit que si le
  verdict final est positif ET que le texte saluait la propreté — un « rien
  signalé » n'a jamais d'extrait (même règle que `lireReponse`).

**La classification (`lib/cron-reviews-classify.js`) ne change pas d'ordre** :
mention négative → remarque ; mention positive → positif ; 3 étoiles ou moins →
remarque ; sinon le texte, lu par l'IA ; sans texte → rien signalé. **Puis**,
une ligne de plus dans `classerUnAvis` : `combinerAvecEtoiles`.

⚠ **Une mention positive ne dispense plus de lire le texte** quand l'avis a
4 ou 5 étoiles et un texte (revue du lot, constat 1) : R4 dit « le voyageur
écrit un reproche → remarque », sans exception, et c'est le cas exact de la
seule remarque des 70 premiers avis — un retour privé sur un avis élogieux noté
10/10. L'IA lit ; un reproche donne une remarque, sinon la mention tient
(avec sa citation si le texte saluait aussi la propreté), puis les étoiles
finissent (4 → neutre). À 3 étoiles ou moins, rien à lire : la remarque est
acquise. Coût : un appel IA de plus par avis Airbnb à mention positive et
texte.

⚠ **Une note nulle n'est pas une note basse** : la règle `note_basse` exige
désormais `score_clean > 0` (l'objet révélé vide arrive à 0).

**L'historique (R6) se reclasse en deux temps**, par
`migrations/2026-12-20-avis-proprete-etoiles.sql` :

1. **Le verdict, sans IA.** Hors les avis à mention positive, le verdict stocké
   est exactement ce que la classification conclut AVANT `combinerAvecEtoiles`,
   donc le nouveau se DÉRIVE du verdict stocké et des étoiles, par la même
   table que le module.
2. **La remise en file de ce que l'IA doit lire** (`ai_analyzed_at = null`) :
   les avis à 4 ou 5 étoiles dont une mention positive tranchait sans lire le
   texte (330 en production le 20 décembre 2026), et les remarques sans extrait
   ni mention négative, d'origine invisible (2). Le cron les relit avec la règle
   neuve, 20 par heure — **environ 17 heures**. D'ici là, leur verdict du 1.
   reste COMPTÉ (ratios, compteurs, retour sur la fiche du ménage), mais la
   carte de la page Avis dit « Analyse en cours » (elle lit `ai_analyzed_at`) :
   constaté en recette staging, à dire à Thierry avant la mise en production.
   Mêmes motifs de mention que le module, comparés par un test.

Les deux n'écrivent que des avis Airbnb, classés, visibles, à note positive,
jamais un verdict humain. Le contrôle (`2026-12-20-controle-avis-proprete-
etoiles.sql`, lecture seule) donne l'aperçu avant (`a_changer`), le zéro après,
la file qui se vide (`en_file`), et les lignes que la recette rejoue dans le
module (parité ligne à ligne, §7).

**Ordre de mise en production** : le code d'abord, la migration ensuite (un
avis classé entre les deux par l'ancien cron garderait l'ancienne règle, et
l'ancien code ne relirait pas la file). Les trois chiffres de la page Avis
(`resume_bien_avis`) suivent au calcul suivant du cron, à 6 h ou 18 h.

Effet attendu sur la production d'après la mesure du §1, avant la relecture :
positif 379 → 538, remarque 25 → 26, rien signalé (visibles) 224 → 64. Soit
197 avis à 5 étoiles qui deviennent positifs, 38 avis à 4 étoiles qui
redeviennent neutres, et un avis à 3 étoiles qui devient une remarque. La
relecture des 332 peut ensuite transformer quelques positifs en remarques : ce
sont les reproches écrits que la mention cachait.

## 4. L'affichage des étoiles (R5) — inventaire

| où | aujourd'hui | après |
|---|---|---|
| Carte de l'avis, « Son avis » (`core/avis/cartes.js`, via `lib/avis/cartes.js`) | note globale /5, pastille propreté | + « Propreté 4/5 » avec l'étoile, à côté de la pastille ; un neutre noté se dit « Neutre » au lieu de « Propreté non évoquée » (choix de Thierry, review 1). Rien pour un avis masqué. |
| Fiche du ménage (`pages/menages.html`, via `api/garde.js` `retour`) | pouce + phrase, seulement si positif ou remarque | + « Propreté notée 4/5 par le voyageur ». Un ménage dont l'avis est neutre mais noté affiche désormais cette ligne seule, sans pouce. |
| Case du planning (`.men-mk__retour`) | pouce sur positif / remarque | inchangé : jamais de pouce pour un neutre. La ligne du survol suit. |
| App de la prestataire, onglet Avis (`apps/menages/public.html`, via `api/menages-public.js?action=avis`) | seuls les avis positifs et les remarques sont listés | + les étoiles sur chaque carte ; un avis neutre **noté** est listé aussi, sans pouce, avec « Propreté notée 4/5, sans commentaire sur le ménage ». Les compteurs ne changent pas de forme. |

⚠ **Lecture de R5 à confirmer en recette** : « dans tous les cas » est lu comme
« y compris les avis neutres », d'où leur apparition dans la liste de la
prestataire et sur la fiche du ménage. Si Thierry voulait les étoiles seulement
sur les avis déjà affichés, c'est un filtre à remettre, rien d'autre.

Ce qui ne sort jamais, inchangé : le nom du voyageur, la note globale et le
texte complet côté prestataire, le texte privé côté planning. Les étoiles ne
sont pas une donnée identifiante.

⚠ **R5 amende `spec-prestataires-menage.md` §6**, qui ne montrait à la
prestataire que l'extrait de propreté (« l'extrait SEUL ») et que le guide
résumait par « jamais la note ». Elle voit désormais aussi les étoiles de
propreté d'un avis Airbnb ; le guide (section 11) est mis à jour.

## 5. Case « Performance »

1. Un écran = un endpoint : **sans objet**, aucun appel ajouté ; les trois
   endpoints existants lisent une colonne de plus (`score_clean`, et `ota` là où
   elle manquait) dans la lecture qu'ils font déjà.
2. Donnée non urgente : **sans objet**. Les étoiles sont un fait de l'avis,
   stocké par la sync ; le verdict est posé par le cron de classification. Aucun
   calcul à la lecture au-delà de `score / 2`.
3. Cache navigateur : **inchangé**.
4. `private, no-store` : **inchangé**, posé par les trois endpoints.
5. Fichiers statiques versionnés : **inchangé** (aucun fichier statique neuf).
6. Lecture tronquée à 1000 lignes : **sans objet** pour les écrans (lectures
   inchangées) ; le SQL d'historique est un UPDATE ensembliste, sans pagination.
7. Budget par écran : **inchangé** (aucun appel, aucune requête de plus).
8. Mesure avant / après : appels et requêtes identiques par construction ; les
   octets croissent d'un entier par avis servi.

## 6. Mobile

Les trois écrans sont uniques pour l'ordinateur et le téléphone (pages V5
responsives, app prestataire mobile). Rien à reporter.

## 7. Tests et preuves

- `tests/avis-proprete-etoiles.test.js` : le module (étoiles, bornes, Booking,
  masqué, note nulle), la classification de bout en bout (R1-R4, chaque cas de
  la mesure du §1), et la table de l'historique.
- Affichage : carte d'avis, retour de la fiche ménage (neutre noté servi, sans
  pouce), liste de la prestataire (neutre noté listé), colonnes lues.
- Contre-épreuve : les tests neufs rougissent contre `main`, sauf les gardes
  négatives (masqué, hors Airbnb, étoiles hors bornes), vraies avant comme après.

## 8. Limite connue

Le trigger de réanalyse (`ota_reviews_touch`) ne remet un avis en file que si
son TEXTE change. Une note de propreté ou des mentions qui changeraient seules
ne reclassent pas l'avis. Cas non observé : Airbnb révèle la note avec le texte
(l'avis masqué n'a ni l'un ni l'autre). À reprendre si une mesure le montre.

## 9. Review 1 (sur `45d0aa36`) — aucun constat de sécurité

Ce que la review a réellement lu (elle l'a déclaré en tête de son rapport) :
- arbre : `/home/claude/hotesmart-proprete` (worktree de la branche, aucun
  autre arbre ouvert) ;
- branche : `avis-proprete-etoiles` ;
- plage : `73e823bdca533ea6ed44a0fc469ebff42d1ff9a0..45d0aa36019797652d91e5994def498066c323ec`
  (`git rev-parse HEAD` de l'arbre au moment de la lecture :
  `45d0aa36019797652d91e5994def498066c323ec`), un commit, 23 fichiers — chacun
  des fichiers cités figure dans `git diff --name-only` de cette plage, sauf
  deux citations hors lot qu'elle a nommées comme telles
  (`migrations/2026-09-03-ota-reviews-requalification.sql`,
  `docs/specs/spec-prestataires-menage.md`) ;
- tests lancés par elle : les 4 fichiers du lot (268/268), les 102 fichiers qui
  touchent un fichier du lot (4199/4199), `scripts/i18n-check.js`, et une
  contre-épreuve sur un `git archive` de la base.

Les correctifs sont le commit `541b54cc14de9186e444ab3472eebfc51752f3ea`,
sans nouvelle review (aucun constat de sécurité).

Corrigés sans nouvelle review (règle « une review par commit ») :
1. mention positive à 4-5 étoiles : le texte est lu (R4), et l'historique remis
   en file ;
2. un avis noté non encore classé n'est plus affiché neutre (prestataire,
   fiche) ; phrase « Note de propreté seule. » ;
3. note nulle ≠ note basse ;
4. ordre de mise en production et calcul des trois chiffres écrits ci-dessus ;
5. les 2 remarques sans extrait ni mention négative sont remises en file ;
6. libellé « Propreté non évoquée » à côté des étoiles : Thierry a choisi
   « Neutre » quand l'avis a des étoiles (pastille et menu de correction) ;
7. trigger : limite notée (§8) ;
8. phrase de contre-épreuve corrigée ;
9. renvoi ajouté dans `spec-prestataires-menage.md` §6.
- Recette sur staging : aperçu SQL rejoué par le module (parité ligne à ligne),
  puis UPDATE, puis les trois écrans.

## 10. Guide et repères de l'aide HôteSmart (sixième élément de la remise)

Règle de Thierry du 20 décembre 2026 (CLAUDE.md, « AIDE HÔTESMART ») ; et sa
consigne pour ce lot : **le fil ménages tient compte de TOUT l'écran Ménages**,
pas seulement de la partie avis.

- **`shared/aide/reperes/menages.json`** : 34 repères, les actions principales
  de la page Ménages — en-tête (Équipe ménage, Ajouter un ménage), navigation
  (flèches, Aujourd'hui, durée), case du planning, liste « À traiter »
  (Appeler, Valider, Changer, Modifier ce ménage), fiche du ménage (retour de
  propreté, Proposer, Assigner, Retirer la proposition, Personne, note), ménage
  sans réservation (Ajouter, Enregistrer, Supprimer), fenêtre Équipe (ligne
  d'une prestataire, Ajouter), fiche d'une prestataire (onglets, mode, rang,
  jours confiés, Poser un congé, Corriger pour elle, Elle déclare ses absences,
  champs, période du ratio, Envoyer le lien, Ouvrir sa page, Nouveau lien).
  Clés techniques seulement : `bien|date`, identifiant de prestataire, `bien`,
  `bien|jour`, nom d'onglet, de champ ou de période.
- **`shared/aide/reperes/avis.json`** : 1 repère, la pastille propreté de la
  page Avis (`avis.classement-proprete`, clé = identifiant de l'avis), seule
  action de cet écran que le lot touche. Il est posé dans `core/avis/cartes.js`,
  le module qui rend la page.
- **`pages/guide.html`** : la partie Ménages réécrite là où elle décrivait les
  anciens écrans (« Ménages → Planning », « Ménages → Prestataires », « Cet
  écran ne se règle pas ») ; nouvelles sous-sections « Changer qui fait un
  ménage », « La liste À traiter », « Ajouter une prestataire, et lui donner sa
  page » ; chaque étape qui désigne un élément porte son `data-repere`. Les 34
  repères Ménages sont tous cités, et rien n'est cité hors catalogue.
- **App de la prestataire (`apps/menages/public.html`) : sans objet** — l'aide
  HôteSmart sert l'hôte ; la prestataire n'y a pas accès et l'aide ne la guide
  pas.
- `tests/aide-reperes-menages.test.js` tient la cohérence d'ici l'arrivée du
  test du lot aide (repère du catalogue ⇔ `data-aide` du source, `data-repere`
  du guide ⊂ catalogue, clés techniques).

## 11. Recette staging du 20 décembre 2026 (staging `2eb6d22f`)

Décor : 13 avis `RECETTE-ETOILES-E1…E13` sur « Recette — Studio Centre »
(étoiles 1 à 5, mentions positive et sans polarité, reproche écrit, verdict
humain, masqué, non classé, Booking), deux rattachés à des ménages faits de
Carla (`RECETTE-ETOILES-M1` le 15 déc., `M2` le 12 déc.).

- **Migration** : contrôle avant `a_changer` 5, `en_file` 1 ; aperçu rejoué
  dans `lib/avis/etoiles-proprete.js` : **parité 14/14** ; migration passée ;
  contrôle après `a_changer` **0**, `en_file` 4 (E4, E5, E8 remis en file, E11
  jamais classé). Chaque avis du décor dans l'état attendu, verdict humain,
  masqué et Booking intacts.
- **Page Avis** : « Propreté n/5 » sur chaque avis Airbnb noté, pastille
  « Neutre » sur les neutres notés, rien sur Booking ; repère
  `avis.classement-proprete` posé. Les avis remis en file disent « Analyse en
  cours » jusqu'à leur relecture (staging n'a pas de cron) — §3.
- **Fiche ménage** : 12 déc. pouce + « Propreté notée 5/5 » ; 15 déc. (neutre
  4 étoiles) sans pouce, « Propreté notée 4/5 » seule ; infobulles idem ;
  repère `menages.case-menage` avec sa clé `bien|date`.
- **App de Carla** (`/api/menages-public?action=avis`, en aperçu) : ses deux
  avis, `etoiles` 5 (positif) et 4 (neutre), mêmes clés qu'avant plus
  `etoiles`, rien d'autre.
