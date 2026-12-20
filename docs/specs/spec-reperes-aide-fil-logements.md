# Repères d'aide des écrans du fil logements

Lot lancé le 20 décembre 2026, juste après la mise en production du lot 3b de
« Prédiction de prix » (`main` `311c933b`). Branche
`reperes-aide-ecrans-fil-logements`, partie de `main`
`7dc9e4fb`. Règle : CLAUDE.md, section « AIDE HÔTESMART » (décision de
Thierry du 20 décembre 2026) ; convention : `docs/specs/spec-aide-hotesmart.md`
§10 (branche `support-aide-lot1`).

## 1. Les décisions de Thierry (20 décembre 2026)

| question | réponse |
|---|---|
| Les repères du lot 3b | **Sans objet pour le 3b**, lot dédié juste après (celui-ci) |
| Quels écrans | **Les cinq écrans du fil, en un seul lot** : Prédiction de prix, Tarification dynamique, Le marché, Comparables, Prestataires. « Ce qui fait bouger vos prix » (Événements) appartient au fil YieldFlow : pas touché |
| La liste des repères (§3) | **Validée telle quelle** (« Oui, vas-y ») |
| Le guide | **Renvois ajoutés, texte inchangé.** La section 31 n'est pas fausse : elle décrit le volet YieldFlow du **Calendrier** (« Activer le pilote automatique », « Réglages du pilote » existent bien, `cal.yf_activate`, `cal.yf_settings`). Je l'avais d'abord crue en retard sur l'écran « Prédiction de prix » ; corrigé auprès de Thierry avant de coder |

## 2. Ce qui change

- `data-aide="<ecran>.<element>"` sur **54 éléments** de cinq pages, écrit en
  toutes lettres, jamais calculé.
- `data-aide-cle` sur les éléments répétés, **juste après** leur `data-aide`,
  et seulement ces expressions : `${n.date}` (une nuit), `${ech(m.periode)}`
  (un mois), `${i + 1}` (le rang d'un niveau de la grille, 1 à 5 — jamais le
  nom du niveau, qui est un texte), `${p.id}` (l'identifiant d'un logement ou
  d'un prestataire). Ni nom, ni montant, ni lien, ni code.
- Cinq catalogues : `shared/aide/reperes/{prix,yieldflow,marche,comparables,prestataires}.json`.
  Les identifiants d'écran sont ceux de `lib/aide/ecrans.js` (lot aide).
- Le guide, `pages/guide.html` : `data-repere` sur cinq passages, **aucun mot
  changé** (§4).
- `tests/aide-reperes-fil-logements.test.js` (nouveau, 4 tests) : la garde de
  ces cinq écrans d'ici l'arrivée de `tests/aide-reperes.test.js` (§6).
- Aucun comportement ne change : un attribut `data-aide` n'est lu par aucun
  script ni aucune feuille de ces pages.

## 3. Inventaire des repères

Le libellé est ce que l'aide dira à l'hôte (« touchez … »). Clé : ce qui
distingue un élément répété.

### 3.1 Prédiction de prix — `apps/yield/prix.html` (17)

| repère | élément | clé |
|---|---|---|
| `prix.choix-logement` | `#yp-bien` | |
| `prix.bouton-etat` | `#yp-etat` (« activé / désactivé ») | |
| `prix.mois-precedent` | `#yp-prec` | |
| `prix.mois-suivant` | `#yp-suiv` | |
| `prix.lien-evenements` | `#yp-ouvrir-ev` | |
| `prix.tuile-mois` | une tuile de la bande des 12 mois | mois |
| `prix.fenetre-duree` | le champ « ouvrir … à l'avance » (`champsFenetre` : même champ au réglage de la fenêtre et à l'activation) | |
| `prix.fenetre-modifier` | `#yp-fen-enregistrer` | |
| `prix.activer-confirmer` | `#yp-act-valider` | |
| `prix.desactiver-confirmer` | `#yp-des-valider` | |
| `prix.grille-fixer` | le ✎ d'un niveau (`.yp-niv-edit`) | niveau |
| `prix.grille-revenir-calcul` | la × d'un niveau fixé (`.yp-niv-x`) | niveau |
| `prix.grille-verifier` | `#yp-geste-verifier` | |
| `prix.grille-appliquer` | `#yp-geste-appliquer` | |
| `prix.ligne-nuit` | la ligne d'une nuit (`tr.cliquable`) | date |
| `prix.nuit-fixer` | le ✎ d'une nuit (deux gabarits : nuit à votre prix, nuit ouverte sous pilote) | date |
| `prix.nuit-retirer` | la × d'une nuit à votre prix | date |

### 3.2 Tarification dynamique — `apps/yield/index.html` (10)

`yieldflow.onglet-pilotage`, `.onglet-bilan`, `.onglet-exploration` (les trois
onglets), `.choix-logement` (`#yf-bien`), `.date-debut` et `.date-fin`
(Exploration), `.detail` (`#yf-granularite`), `.annee` (Bilan),
`.bouton-afficher` (`#yf-charger`), `.periode-declarer` (`#yf-exc-ajouter`,
« Déclarer » des « Périodes hors référence »).

### 3.3 Le marché — `apps/yield/marche.html` (1)

`marche.choix-logement` (`#mc-bien`). L'écran est en lecture seule : choisir
le logement est sa seule action. Les pages « Le marché global » et « La
température du marché » sont rattachées au même écran par `lib/aide/ecrans.js`
(chemins), mais l'écran ne lit que `apps/yield/marche.html` : elles ne portent
pas de repère.

### 3.4 Comparables — `apps/yield/comparables.html` (15)

`comparables.choix-logement`, `.bouton-modifier`, `.adresse`, `.voyageurs`,
`.chambres`, `.pieces`, `.salles-de-bain`, `.equipements` (le groupe),
`.valider-description`, `.carte` (`#cp-map`), `.fiche` (`#cp-fiche`),
`.valider-comparables`, `.strategie` (le groupe des trois), `.sejour-minimum`,
`.enregistrer-strategie`.

⚠ **Les quatre boutons de jugement d'un comparable** (« Le mien est en
dessous », « Équivalent », « Le mien est supérieur », « Pas comparable ») sont
fabriqués par `document.createElement` : le contrôle du lot aide ne lit que des
balises écrites (« le catalogue se vérifie au texte »). Ils sont donc désignés
par leur conteneur, `comparables.fiche` (« où vous dites s'il ressemble au
vôtre »). Les repérer un par un demanderait de les réécrire en gabarit : hors
du lot.

### 3.5 Prestataires — `apps/menages/prestataires.html` (11)

`prestataires.bouton-nouveau`, `.prenom`, `.nom`, `.bouton-creer`,
`.poser-conge` ; par logement du formulaire (clé : bien) `.logement-confie`,
`.mode-logement`, `.rang-logement`, `.jours-confies` ; sur la fiche d'un
prestataire (clé : prestataire) `.fiche-modifier`, `.fiche-copier-lien`.
⚠ Le bouton « Copier » porte aussi `data-url` (le lien de la prestataire,
existant) : la clé du repère est l'identifiant du prestataire, jamais l'URL.

### 3.6 Ce qui n'est pas repéré, et pourquoi

- **Les onglets YieldFlow** (`[data-yf-onglets]`) : rendus par
  `shared/yieldflow-onglets.js` sur cinq écrans ; passer d'un écran à l'autre
  est le travail du lien de l'aide (`lien` de `lib/aide/ecrans.js`), pas d'un
  surlignage.
- **Le volet YieldFlow du Calendrier** : écran du fil Calendrier.
- **Les « Annuler »** des confirmations : l'aide ne guide pas vers un renoncement.

## 4. Le guide

`data-repere` ajouté, sans changer un mot :

| section | passage | repère |
|---|---|---|
| 31 | « Vos prix à la main sont respectés » (fixés depuis la Prédiction des prix) | `prix.nuit-fixer` |
| 31 | « La fenêtre de vente (Réglages du pilote) » — le lien du calendrier mène à `/apps/yield/prix` | `prix.fenetre-duree` |
| 31 | « La grille de prix » | `prix.grille-fixer` |
| 31 | « Quand vos prix bougent » | `prix.lien-evenements` |
| 32 | « Vous les choisissez … désignez sur la carte au moins trois biens » | `comparables.carte` |

Les étapes du tutoriel de la section 31 désignent des éléments du **Calendrier**
(volet YieldFlow) : leurs repères appartiennent au fil Calendrier. Aucune
section ne décrit l'écran Prestataires (la configuration d'une prestataire passe
par Ménages → Équipe ménage, repères `menages.*`) : rien à renvoyer.

`data-ecrans` sur les sections : posé par le lot aide (`support-aide-lot1`)
sur toutes les sections ; pas ici, pour ne pas écrire deux fois les mêmes
lignes.

## 5. Dépendance : le lot aide

`support-aide-lot1` n'est pas sur `main`. Il touche aussi `pages/guide.html`
(les lignes `<section …>`, la table des matières, une section 37). Ce lot touche
d'autres lignes de ce fichier. Les deux passent dans n'importe quel ordre :
mesuré au §6.

## 6. Preuves

- **Le contrôle du lot aide**, `lib/aide/reperes.js` de `support-aide-lot1`
  (`5a732a9d`), lancé sur l'arbre de ce lot : **aucun problème sur les cinq
  écrans** ; les seuls problèmes sont ceux que le lot aide corrige lui-même
  (`data-ecrans` absent de toutes les sections, `data-aide` de
  `pages/settings.html` et de `shared/logement-fiche.js`).
- **Fusion d'essai** avec `support-aide-lot1` : voir §6.1.
- `tests/aide-reperes-fil-logements.test.js` : 4/4.
  - contre `main` `7dc9e4fb` (catalogues seuls copiés, pages d'avant) : 2 rouges
    sur 4 — aucun repère posé, guide sans renvoi ; les deux autres (clé
    technique, libellés) sont de la non-régression ;
  - mutations : `data-aide-cle="${p.label}"` sur la fiche d'un prestataire →
    rouge ; un repère retiré d'une nuit → rouge.

### 6.1 Fusion d'essai avec le lot aide

(Rempli avant la remise.)

## 7. Performance (case obligatoire)

1. Un écran = un endpoint : **sans objet**, aucun appel ajouté ni retiré.
2. Donnée non urgente : **sans objet**, aucune donnée affichée en plus.
3. Cache navigateur : **sans objet**.
4. `private, no-store` : **sans objet**, aucun fichier `api/`.
5. Fichiers statiques : **sans objet**, aucun fichier servi ajouté ; les
   catalogues ne sont lus par aucune page (le moteur de l'aide les lira).
6. Lecture tronquée : **sans objet**.
7. Budget : inchangé.
8. Mesure AVANT / APRÈS : appels et requêtes **identiques** (aucun script
   touché) ; octets des pages : `prix.html` 140 086 → 140 854 (+768),
   `index.html` 64 200 → 64 549 (+349), `marche.html` 22 445 → 22 479 (+34),
   `comparables.html` 66 867 → 67 418 (+551), `prestataires.html`
   152 599 → 153 160 (+561). À remesurer à la recette.

## 8. Mobile

Les cinq écrans sont les mêmes pages au téléphone : les repères y sont, rien à
reporter.

## 9. Recette

Sur staging, en lecture : chaque écran s'ouvre, rien n'a bougé à l'œil, et la
console du navigateur liste les repères posés
(`document.querySelectorAll('[data-aide]')`). Aucun geste d'écriture.
