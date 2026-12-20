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

- `data-aide="<ecran>.<element>"` sur **54 repères** de cinq écrans (sept
  pages : l'écran « Le marché » en a trois), écrit en toutes lettres, jamais
  calculé.
- `data-aide-cle` sur les éléments répétés, **juste après** leur `data-aide`,
  et seulement ces expressions : `${n.date}` (une nuit), `${ech(m.periode)}`
  (un mois), `${i + 1}` (le rang d'un niveau de la grille, 1 à 5 — jamais le
  nom du niveau, qui est un texte), `${p.id}` (l'identifiant d'un logement,
  ou celui du lien d'un prestataire — la ligne de `public_tokens`, jamais son
  jeton). Ni nom, ni montant, ni adresse de page, ni code.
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

### 3.3 Le marché — trois pages (1 repère)

`marche.choix-logement`, sur le choix du logement des **trois** pages que
`lib/aide/ecrans.js` rattache à l'écran `marche` : `apps/yield/marche.html`
(`#mc-bien`), `apps/yield/marche-global.html` (`#mg-bien`) et
`apps/yield/marche-temperature.html` (`#mt-bien`). Les écrans sont en lecture
seule : choisir le logement est leur seule action. ⚠ C'est « Le marché
global » que le menu YieldFlow ouvre, pas `marche.html` (revue, constat 6) ;
le lien de l'écran dans `lib/aide/ecrans.js` (`/apps/yield/marche`) est au lot
aide.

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

`prestataires.bouton-nouveau`, `.prenom`, `.nom`, `.bouton-creer` (« Créer
et générer le lien », « Sauvegarder les modifications » en modification),
`.poser-conge` ; par logement du formulaire (clé : bien) `.logement-confie`,
`.mode-logement`, `.rang-logement`, `.jours-confies` ; sur la fiche d'un
prestataire (clé : **lien**) `.fiche-modifier`, `.fiche-copier-lien`.
⚠ La fiche est une ligne de `public_tokens` : sa clé est l'`id` de cette ligne,
nommée `lien` et non `prestataire`, parce que sur Ménages la clé `prestataire`
porte l'identifiant du PROFIL (revue, constat 5) — un profil qui n'est pas
toujours rattaché au lien. Le bouton « Copier » porte aussi `data-url` (le lien,
existant) : la clé du repère n'est jamais l'URL ni le jeton.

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
- `tests/aide-reperes-fil-logements.test.js` : 4/4. Il garde **plus** que le
  test du lot aide (revue, constat 7) : l'écran de pose, une clé seulement sur
  un repère répété, et une liste fermée d'expressions de clé. Il reste donc
  quand le lot aide arrive.
  - contre `main` `7dc9e4fb` (catalogues seuls copiés, pages d'avant) : 2 rouges
    sur 4 — aucun repère posé, guide sans renvoi ; les deux autres (clé
    technique, libellés) sont de la non-régression ;
  - mutations : `data-aide-cle="${p.label}"` sur la fiche d'un prestataire →
    rouge ; un repère retiré d'une nuit → rouge ; le repère du marché
    seulement dans un commentaire HTML, sur ses trois pages → rouge.
- Les tests de source de `prix.html` qui lisent des balises au caractère près
  (`tests/prix-hote.test.js`, `tests/yf-evenements-lien.test.js`) : le repère
  du lien « Quand vos prix bougent » est posé APRÈS `href`, et l'attendu du
  bouton d'état porte son repère (revue, constat 1).

### 6.1 Fusion d'essai avec le lot aide

`support-aide-lot1` (`5a732a9d`) fusionné avec ce lot (`8a23261a`), dans un
worktree jetable : **aucun conflit** ; `tests/aide-reperes.test.js` (le
contrôle officiel, avec ses `data-ecrans` posés) et le test de ce lot :
**14/14**. Mesuré aussi par la revue : `tests/aide*.test.js` à 94/94 sur
l'arbre fusionné. À refaire sur la tête du lot au moment de la remise.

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
   152 599 → 153 160 (+561), `marche-global.html` et
   `marche-temperature.html` +34 chacune. À remesurer à la recette.

## 8. Mobile

Les cinq écrans sont les mêmes pages au téléphone : les repères y sont, rien à
reporter.

## 9. Recette

Recette du **20 décembre 2026**, avec Thierry, dans son Chrome, sur staging
(`5de4880d`, branche à `41849e28`), **en lecture seule** : aucun geste
d'écriture, aucune confirmation ouverte. Repères relevés dans le document
rendu (`document.querySelectorAll('[data-aide]')`).

| page | s'ouvre | repères rendus | appels `/api` | octets de la page (main → staging) |
|---|---|---|---|---|
| Prédiction de prix (Loft Pilotable, désactivé) | oui, 0 erreur | 8 sortes, 53 éléments : tuiles 12 (clés `2026-12`…), lignes de nuit 31 (clés `2026-12-01`…), ✎ de la grille 5 (clés 1 à 5) | `yield-pilote`, `marche-comparables`, `yield-evenements`, `yield-prix` (comme avant) | 140 086 → 140 854 |
| Prédiction de prix (Studio Centre, activé) | oui | + `prix.fenetre-duree`, `prix.fenetre-modifier` | idem | |
| Tarification dynamique | oui | les 10 | `yield` | 64 200 → 64 549 |
| Le marché global | oui | `marche.choix-logement` | `marche-global`, `marche-temperature` | 39 975 → 40 009 |
| La température du marché | oui | `marche.choix-logement` | `marche-temperature` | 15 373 → 15 407 |
| Le marché | oui | `marche.choix-logement` | `yield-marche` | 22 445 → 22 479 |
| Choisir vos comparables | oui | les 15 (dont 7 dans les étapes pas encore ouvertes) | `marche-comparables` | 66 867 → 67 418 |
| Prestataires | oui | 11 sortes, 47 éléments : fiches 5 (clé = identifiant du lien), logements du formulaire 8 (clé = valeur de la case, la référence du logement) | (lecture Supabase, comme avant) | 152 599 → 153 160 |

Les repères qui n'apparaissent qu'avec un geste (confirmations, saisie de la
grille, ✎ et × d'une nuit ouverte ou fixée) ne sont pas ouverts en lecture
seule : sur staging, aucune nuit n'est ouverte (pas de cron). Ils sont rendus
dans les tests (scénarios de `tests/outils/prix-scenarios.js`, relevé de la
revue : 54 repères rendus).

Thierry : **conforme**.

## 10. Revue (20 décembre 2026)

Un agent distinct, sur `/home/claude/hotesmart-reperes`, branche
`reperes-aide-ecrans-fil-logements`, plage
`7dc9e4fb50de82195ad36ea2a07e9c69a0cca4d1..8a23261ad1e391dc1d4607bdc24a3fd4f3927152`.
Les constats sont tous ancrés sur des fichiers du diff (les deux tests rouges
du constat 1 sont cités comme conséquence). **Aucun constat de sécurité** :
correctifs sans nouvelle revue.

| constat | correctif |
|---|---|
| 1 — trois tests de source rouges | repère du lien posé après `href` ; attendu du bouton d'état mis à jour (`tests/prix-hote.test.js`) ; suite complète relancée (§6) |
| 2 — « Créer et générer le lien » faux en modification | libellé : « … (« Sauvegarder les modifications » quand vous modifiez un prestataire) » |
| 3 — « Du » / « Au » ambigus | « en haut de l'onglet « Exploration », à côté du logement » |
| 4 — « Appliquer » trop étroit | « … (ou le rend au calcul, après la croix ×) » |
| 5 — clé `prestataire` de sens différent selon l'écran | renommée `lien` (§3.5) |
| 6 — le marché : la page repérée n'est ouverte par aucun menu | repère posé aussi sur « Le marché global » et « La température du marché » (§3.3) |
| 7 — le test « ne garde rien de plus » : faux | en-tête réécrit, le test reste ; commentaires HTML ignorés ; à signaler au fil aide : `label` manque à la liste d'interdits de `lib/aide/reperes.js` |
| 8 — §6.1 vide | rempli (§6.1) |

Rapport archivé tel quel : `/home/claude/revues/revue-reperes-aide-fil-logements-8a23261a.md`.

### 10.1 Le rapport, tel quel

**Revue du lot « repères d'aide », fil logements : le lot n'est pas mergeable en l'état. Trois tests existants sont rouges à cause de deux attributs mal placés dans `apps/yield/prix.html`.** Sinon, le comportement des pages ne change pas, il n'y a aucune fuite de données et aucun problème de sécurité.

**Ce que j'ai lu**
- Arbre : `/home/claude/hotesmart-reperes`, branche `reperes-aide-ecrans-fil-logements`.
- Plage : `7dc9e4fb50de82195ad36ea2a07e9c69a0cca4d1..8a23261ad1e391dc1d4607bdc24a3fd4f3927152` (un seul commit, 8a23261a).
- J'ai tout lu au SHA (`git archive` / `git show`), jamais dans la copie de travail.
- Pendant la revue, des modifications non commitées sont apparues dans l'arbre, sur `apps/yield/prix.html` et `tests/prix-hote.test.js`. Elles ne viennent pas de moi, je ne les ai pas relues.
- Seule écriture de ma part dans le dépôt : `git fetch origin support-aide-lot1` a mis à jour `FETCH_HEAD` dans le `.git` partagé.
- Lot aide lu au SHA `5a732a9d` (origin/support-aide-lot1).

**Fichiers du diff :** apps/menages/prestataires.html, apps/yield/comparables.html, apps/yield/index.html, apps/yield/marche.html, apps/yield/prix.html, docs/specs/spec-reperes-aide-fil-logements.md, pages/guide.html, shared/aide/reperes/{comparables,marche,prestataires,prix,yieldflow}.json, tests/aide-reperes-fil-logements.test.js.

## Constats

1. **DÉFAUT — `apps/yield/prix.html:542` et `:552` : trois tests existants rougissent.**
   - Ces tests lisent le source de la page au caractère près. Le lot a inséré `data-aide` au milieu de balises qu'ils attendent telles quelles.
   - Tests rouges :
     - `tests/prix-hote.test.js:127` : le lien « Quand vos prix bougent » n'est plus reconnu, parce que `data-aide` est passé entre `id` et `href`.
     - `tests/prix-hote.test.js:228` : le bouton d'état `#yp-etat` n'est plus reconnu.
     - `tests/yf-evenements-lien.test.js:99` : même cause que le premier.
   - Mesure : ces fichiers sont verts sur main 7dc9e4fb (36/36) et ont 3 rouges sur 8a23261a, mesuré dans un clone git.
   - La spec annonce « 4/4 », mais elle ne compte que le test neuf, pas la suite.
   - Le travail non commité apparu dans l'arbre semble viser exactement ces trois rouges. Il faudra un nouveau SHA, à relire.

2. **DÉFAUT — `shared/aide/reperes/prestataires.json:38` (repère posé en `prestataires.html:508`) : libellé faux en modification.**
   - Le libellé dit « le bouton « Créer et générer le lien » ».
   - Quand on modifie une prestataire, ce même bouton affiche « Sauvegarder les modifications » (`prestataires.html:1448`). Mesuré dans le DOM monté après `editPrestataire('t1')`.
   - Conséquence : l'aide donnerait une fausse étape dans le parcours même où servent les repères par logement (rang, mode, jours).
   - Pour comparaison, `prix.fenetre-modifier` prévoit bien ses deux textes (« Modifier » / « Régler »).

3. **MINEUR — `shared/aide/reperes/yieldflow.json:22` et `:26` (posés en `index.html:143` et `:147`) : libellés ambigus.**
   - Ils disent « le champ « Du » / « Au » de l'onglet « Exploration » ».
   - Or dans cet onglet, il y a deux champs « Du » visibles : celui du haut et celui du formulaire « Périodes hors référence » (`index.html:1046` et `:1050`). Mesuré : 2 libellés « Du » visibles.
   - Il faudrait préciser « en haut, à côté du logement ».

4. **MINEUR — `shared/aide/reperes/prix.json:61` (posé en `prix.html:1632`) : libellé trop étroit.**
   - Il dit « Appliquer, qui enregistre le prix du niveau ».
   - Après un clic sur ×, ce même bouton répond à « Remettre Haut au calcul ? » : il n'enregistre pas un prix, il le retire. Mesuré dans le DOM.

5. **MINEUR — `shared/aide/reperes/prestataires.json:43` et `:48` (posés en `prestataires.html:742` et `:754`) : la clé `prestataire` ne désigne pas la même chose selon l'écran.**
   - Sur cet écran, sa valeur est l'identifiant du lien de la prestataire (`public_tokens.id`).
   - Dans `menages.json`, la même clé `prestataire` porte l'identifiant de son profil (vérifié dans `api/garde.js:391`).
   - Le futur moteur de surlignage ne pourra donc pas utiliser une même valeur sur les deux écrans.

6. **MINEUR — `shared/aide/reperes/marche.json:5` (posé en `marche.html:104`) : le repère est sur une page qu'aucun menu n'ouvre.**
   - Aucune navigation ne mène à `apps/yield/marche.html` : le menu YieldFlow et la barre latérale ouvrent `/apps/yield/marche-global`.
   - `lib/aide/ecrans.js` rattache pourtant marche-global et marche-temperature à l'écran `marche`. Ces deux pages ont leur choix de logement (`#mg-bien`, `#mt-bien`), sans repère.
   - La spec §3.3 l'assume. Une partie de la cause est côté lot aide (le lien de l'écran pointe vers `/apps/yield/marche`).

7. **MINEUR — `tests/aide-reperes-fil-logements.test.js:10-11` et `:35` : l'affirmation « il ne garde rien que celui-là ne garde » est fausse, mesurée.**
   - Ce que le test du lot attrape et que le contrôle officiel laisse passer :
     - mutation `data-aide-cle="${p.label}"` (le nom de la prestataire) : rouge ici, mais acceptée par `verifier()`, dont la liste d'interdits ne contient pas `label` ;
     - le contrôle officiel ne vérifie pas non plus l'écran de pose, ni une clé posée sur un repère non répété.
   - À l'inverse, ce que le test du lot laisse passer : un repère présent seulement dans un commentaire HTML passe (ligne 35, le motif lit les commentaires) ; le contrôle officiel le refuse.
   - Ce qu'aucun des deux n'attrape :
     - retirer un des deux ✎ de nuit (`prix.nuit-fixer`) ;
     - mettre une clé de la mauvaise sorte (`${n.date}` sur une tuile de mois).
   - Il ne faut donc pas retirer ce test à l'arrivée du lot aide. Et `label` devrait entrer dans la liste d'interdits du lot aide.

8. **MINEUR — `docs/specs/spec-reperes-aide-fil-logements.md:139`, `:150`, `:157-159` : mesures annoncées mais absentes.**
   - La spec renvoie au §6 pour l'affirmation « Les deux passent dans n'importe quel ordre », mais le §6.1 contient seulement « (Rempli avant la remise.) ».
   - Je l'ai mesuré : fusion de 5a732a9d et 8a23261a sans conflit, et `tests/aide*.test.js` à 94/94 sur l'arbre fusionné (dont `aide-reperes.test.js` vert).

## Points sans constat

- **Aucun changement de comportement.**
  - Les 6 fichiers HTML, une fois les attributs ajoutés retirés, sont identiques au source de main. Le texte du guide est inchangé.
  - Le DOM rendu (scripts et repères retirés) est identique à main : `prix.html` dans 4 états (piloté, geste de grille vérifié, désactivation, activation) et `prestataires.html` (liste et formulaire).
  - Aucun script ni aucune feuille de ces pages ne lit `data-aide`. Le seul lecteur est `pages/settings.html`, hors lot.
  - Les sélecteurs `[data-bien]`, `[data-id]`, `[data-url]` et `.rang-select` comptent le même nombre d'éléments. `i18n-check` passe.
- **Repères dans le DOM final :** les 54 repères sont rendus.
  - Les clés valent exactement data-mois (15 tuiles), data-jour (18 lignes), data-editer (7 ✎) et data-retirer (2 ×) ; elles sont égales à ces attributs existants (mesuré).
  - Grille : clés 1 à 5, cohérentes avec la numérotation de l'écran, car le moteur rend toujours 5 niveaux dans l'ordre.
  - Les fiches et les logements du formulaire sont rendus avec leur clé.
- **Données personnelles :** aucune clé ne porte de nom, montant, URL ou jeton.
  - Côté formulaire, `p` est un logement : la clé est sa référence chez le canal (côté fiche, voir constat 5).
  - Côté fiche, `p` est la ligne du lien (`public_tokens`) : la clé est son `id`, distinct de `token`. Sur le bouton « Copier », la clé ne contient jamais le jeton ; l'URL reste dans `data-url`, qui existait déjà.
- **Contrôle officiel :** `verifier()` sur l'arbre ne signale aucun problème propre aux cinq écrans. Les seuls problèmes sont ceux qui existent déjà sur main (settings.html ×2, logement-fiche.js, `data-ecrans` des sections du guide). Lancé catalogue par catalogue contre la page désignée par `lib/aide/ecrans.js` : 0 problème.
- **Libellés :** tous les autres correspondent aux textes affichés (`shared/i18n/fr.json`).
- **Guide :** les 5 renvois `data-repere` désignent le bon élément. « Réglages du pilote » mène bien à `/apps/yield/prix`, et `prix.fenetre-duree` tombe juste.
- **Test neuf, contre-épreuve sur main :**
  - test seul : 4 rouges sur 4 ;
  - avec les catalogues copiés : 2 rouges (repères non posés, guide), 2 verts (non-régression) ;
  - mutations rouges : `${p.label}`, `${n.prix_hote}`, repère posé sur le mauvais écran ;
  - mutations vertes : voir constat 7.
- **Sécurité :** le lot ne touche ni `api/` ni `lib/`. `${n.date}` et `${p.id}` ne sont pas échappés, mais exactement comme les attributs voisins qui existaient déjà (`data-editer`, `data-jour`, `data-id`) : aucune surface nouvelle.
- **Suite complète** (copie `git archive` de 8a23261a) : **11 690 tests, 11 683 verts, 7 rouges.**
  - 3 rouges viennent du lot (constat 1).
  - 3 viennent de l'absence de `.git` dans la copie (`reponse-partenaire-execution` ×2, `v2-marche-aucune-ecriture-calendrier`) : verts dans un clone git.
  - 1 rouge apparaît seulement dans la suite complète (`facture-voyageur-fiche.test.js:79`), sur un fichier que le lot ne touche pas : il passe 3 fois sur 3 lancé seul. Cause probable : « 422 » qui tombe dans les millisecondes d'un horodatage.

Constats de sécurité : 0
