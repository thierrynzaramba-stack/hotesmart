# Spec — lot 4 du chantier « Ce qui fait bouger vos prix » : L'ÉCRAN

**Écrite le 8 novembre 2026, sans code** (décision de Thierry : « écris » — le
fil de code s'ouvrira quand une place se libère, deux fils codent déjà).
Branche `yf-ecran-evenements`, partie de `main`.
**Les six questions sont tranchées par Thierry le 9 novembre 2026** (§10). Le
code ne démarre pas avant que Thierry ouvre le fil de code.

**Ce qui fait foi :**
- **le DESSIN** : la maquette Événements, `docs/maquettes/evenements/maquette-evenements.html`
  (en production depuis le 8 novembre, jamais chargée par une page ; même
  fichier que l'artefact « YieldFlow — Événements », que Thierry a désigné le
  5 novembre comme la dernière version : « priorise ce modèle ») ;
- **les CALCULS** : le moteur (`lib/yield/suggestion.js`, `preparerContexte` /
  `prixDeLaNuit`) ;
- **les DÉCISIONS** : le registre du chantier,
  `docs/specs/spec-ce-qui-fait-bouger-vos-prix.md` (⚠ sur `staging`, branche
  `doc-chantier-prix-decisions`, pas encore dans `main`) ;
- **la MÉMOIRE des réglages** : le lot 2, `docs/specs/spec-yf-reglages-position.md`
  (en production depuis le 8 novembre).

⚠ **LA MAQUETTE STOCKE PAR DATE, LE PRODUIT STOCKE PAR POSITION** (registre §4,
décision 8). L'écran sélectionne des DATES ; ce qui s'écrit, ce sont des
POSITIONS (lot 2). La traduction se fait côté serveur, une seule fois (§4).

---

## 1. Ce que l'écran remplace, et ce qu'il garde

Il remplace la pop-up « Quand vos prix bougent » d'`apps/yield/prix.html`
(`?evenements=1`), en production depuis le 8 novembre dans sa version en
niveaux de grille. ⚠ **L'ancienne pop-up reste en service jusqu'à la fin du
lot 4** (4d), comme chaque lot de la refonte V5 : la redirection vient sur go
explicite de Thierry, une fois l'inventaire (§7) entièrement couvert.

**Où il vit — décidé (Q1, A, 9 novembre 2026)** : une **page entière**
`/apps/yield/evenements`. L'URL existe déjà (menu « Vos événements », règle de
`vercel.json`), elle redirige aujourd'hui vers la pop-up. La maquette est une
page (frise sur toute la largeur, événement ouvert sur un calendrier de
plusieurs semaines) : la tenir dans une pop-up la réduirait.

## 2. Le découpage — validé (Q5, 9 novembre 2026)

| sous-lot | contenu | dépend de |
|---|---|---|
| **4a** | La page : frise 12-13 mois (une barre par événement, couleur = niveau), liste par mois en trois familles, filtres. **Un événement s'ouvre** sur son calendrier (semaines lundi → dimanche, cadre plein = l'événement, pointillé = rayonnement, nuits hors zone atténuées) : **niveau + prix de chaque nuit**. **Sélection** (clic, « tout l'événement », « tout le rayonnement ») → éditeur **NIVEAU seul** (5 pastilles, « Remettre en automatique »), confirmation « N nuits vont changer de prix ». Largeur de la zone (+ / −). « chaque année ». Téléphone : même grille, 7 colonnes, défilement horizontal | lot 2 (en prod) |
| **4b** | Les **séjours** : cette année, N-1, N-2, N-3 en barres continues (prix par nuit, délai avant l'arrivée en bout de barre, canal au survol, « — » si invendue) ; **couches activables**, choix **enregistré sur le compte** | 4a |
| **4c** | Les **comparables** : ligne grise « médiane € · part déjà réservée », jamais une couleur de niveau ; « mensuel » écrit si la donnée est mensuelle (décision 7) | 4a |
| **4d** | Les gestes sur l'événement lui-même : **ajouter** (nom, dates, récurrence, « ressemble à »), **modifier les dates** (les miens), **ne plus en tenir compte / reprendre en compte**, **supprimer** (les miens). Puis la **redirection** de l'ancienne pop-up, sur go | 4a |

⚠ **LES RESTRICTIONS (arrivée, départ, nuits min / max) NE SONT PAS DANS CE
LOT.** Elles sont le lot 3 — chemin OTA, poussées à Airbnb et Booking
(registre §4). **Décidé (Q3, A, 9 novembre 2026)** : d'ici là, l'éditeur ne
les montre pas du tout, plutôt que des contrôles grisés qui promettent un geste
absent.

## 3. Les données de l'écran, et leur catégorie (règle « donnée non urgente »)

| donnée | source | catégorie | servie comment |
|---|---|---|---|
| événements, occurrences, zone, familles | calendrier du bien (`construireContexte`), événements déclarés, dates commerciales, vacances | stable dans la journée | lecture directe (déjà ce que fait `GET /api/yield-evenements`) |
| **niveau de chaque nuit** | moteur (`prixDeLaNuit`) | calculée (Q4, ci-dessous) | **calculé à l'ouverture**, mesuré ; résumé quotidien si la mesure dépasse le budget |
| prix de chaque nuit, cette année | prédiction (`suggestion`) et prix du calendrier | temps réel pour le prix posé au canal | lecture directe |
| réglages posés (positions, largeurs) | `yield_reglages_position`, `yield_segment_reglages` | temps réel (l'hôte vient de poser) | lecture directe |
| séjours de cette année | `bookings_snapshot` | **temps réel** (réservations) | lecture directe, paginée par curseur |
| séjours N-1, N-2, N-3 | `bookings_snapshot` | **non urgent** (le passé ne bouge plus) | résumé quotidien (4b), heure du calcul affichée |
| comparables | tables V2 marché | **non urgent** | déjà des résumés (V2) ; l'heure de leur capture est affichée (4c) |

**Le niveau de chaque nuit — décidé (Q4, A, 9 novembre 2026).** C'est une donnée calculée, qui ne
bouge que deux fois : la nuit (pression, délai, preuve N-1) et au geste de
l'hôte. Deux voies :
- **(a)** calcul à la lecture, comme Prédiction de prix aujourd'hui — simple,
  et l'écran suit le geste immédiatement ; coût mesuré à chaque ouverture ;
- **(b)** résumé quotidien par bien + recalcul du bien au geste — conforme à la
  règle, mais c'est la même décision qui attend déjà dans
  `docs/specs/spec-performance-pages.md` (« marqueur + cron, ou recalcul
  immédiat par le dispatcher »).
Décidé : **(a) pour 4a**, MESURÉ (§8, point 8). **Si l'ouverture dépasse 1 s**
(budget du premier affichage), on passe à (b) — et la décision du marqueur ou
du recalcul immédiat revient alors à Thierry.

## 4. Le geste : des dates sélectionnées aux positions écrites

L'écran sélectionne des nuits ; le serveur écrit des positions (lot 2,
`PUT /api/yield-evenements`, confirmation par le nombre). La traduction ne se
fait **qu'une fois, côté serveur** : la lecture rend, pour chaque nuit
affichée, **sa position** dans l'événement ouvert —

| la nuit est… | position rendue |
|---|---|
| la nuit d'une date fixe (férié, date commerciale) | `{ zone: 'evenement', nuit: 'date' }` |
| le samedi rattaché d'une date commerciale | `{ zone: 'evenement', nuit: 'samedi_rattache' }` |
| une nuit d'une période | `{ zone: 'evenement', rang, jour }` — « le 2e samedi » (`positionDansOccurrence`) |
| une nuit du rayonnement | `{ zone: 'avant' \| 'apres', rang, jour }` — « le vendredi du 1er week-end avant » (`positionRayonnement`) |

et le navigateur renvoie ces positions telles quelles. Aucune règle de position
n'est recopiée dans la page (règle « une règle partagée vit dans un module
commun » : ici, le module est `lib/yield/positions.js`, et c'est le serveur qui
l'applique).

**Les deux sélections larges :**
- **« tout le rayonnement »** → une ligne **par week-end de la zone affichée**
  (rang 1…k), jamais un joker : décision A du 7 novembre (la largeur ne change
  aucun prix, l'écrivain refuse un rang vide) ;
- **« tout l'événement » — décidé (Q2, B, 9 novembre 2026)** : **une ligne
  par nuit** de l'événement affiché (« le 1er vendredi », « le 1er samedi »…,
  ou `nuit: date` / `samedi_rattache` pour une date fixe), **jamais un joker**.
  Conséquences, à dire dans l'éditeur et à garder en tête au code :
  - l'an prochain, une nuit qui existe aussi (« le 2e samedi ») garde son
    niveau ;
  - une nuit **qui n'existait pas cette année** (l'événement a une nuit de
    plus) **reste en automatique** : aucune ligne ne la vise ;
  - une ligne dont la nuit n'existe plus (« le 3e lundi ») apparaît en
    `sans_nuit` (§5), avec son motif et le bouton pour la retirer ;
  - la confirmation compte les nuits comme pour toute sélection (simulation du
    lot 2) : une sélection large n'a pas de chemin à part.

**Le prix de la nuit réglée** : l'éditeur annonce, avant d'appliquer, le nombre
de nuits qui changent de prix (simulation du lot 2) ; sur un bien non piloté, il
ne parle pas d'envoi au canal (observation de la recette 2c : `envoi` ne
s'affiche que si `confirmation.pilote`).

## 5. Ce que dit chaque nuit

- **Pastille de niveau + prix en gros** ; ⚠ un niveau posé à la main se
  distingue d'un niveau calculé (il est **figé**, décision du 6 novembre :
  ni pression, ni délai, ni preuve N-1 ne le bougent) ;
- **« le calcul disait X »** au survol d'une nuit réglée — ⚠ en disant de quel
  X il s'agit : le niveau **de départ** (avant délai et pression), ou le niveau
  **final** que le journal garde (`recommandes`). Observation de la recette 2b :
  les deux ont été confondus une fois ; le lot 4 n'en affiche qu'un, nommé.
- **Hors de la zone affichée** : une nuit réglée au-delà de la largeur garde son
  niveau (décision A) — elle est **montrée**, marquée (`hors_zone_affichee`),
  jamais cachée : un prix réglé hors de la vue de l'hôte serait le défaut que la
  décision A interdit.
- **Lignes sans nuit** (`sans_nuit` du lot 2 : « le 3e lundi n'existe pas
  cette année ») : listées sous l'événement, avec leur motif et un bouton pour
  les retirer.

## 6. La liste et la frise

- **Titre d'une période** = son niveau, **réglages par nuit compris**.
  Observation de la recette 2b : l'ancien écran calculait le titre sans les
  nuits posées à la main, et affichait « Pas assez d'historique » sur une
  période dont une nuit était réglée.
- **Le 13e mois** (registre §5, exigence du lot 4) : une période se range sous
  son vrai mois ; la frise montre le 13e mois partiel plutôt que de le replier.
- **« chaque année »** sur toute période portant un réglage de l'hôte, jamais
  sur une période automatique (registre §5).
- **Trois familles** : officiels (vacances et fériés), dates commerciales, les
  miens.

## 7. INVENTAIRE — ce que porte l'ancienne pop-up, et ce qu'il devient

| fonction de l'ancienne pop-up | devient | sous-lot |
|---|---|---|
| frise 13 mois, couleur = niveau | **conservée**, redessinée selon la maquette | 4a |
| une ligne par période, niveau par jour de semaine (pastille + infobulle des 7 jours) | **conservée** dans la liste ; le détail passe dans le calendrier ouvert | 4a |
| mesure du moteur en crans (« +1 cran ») | **retirée de la liste** (l'écran ne parle plus en crans, il montre le niveau de chaque nuit) ; proposée en infobulle du titre — non posée séparément à Thierry, **à regarder à la recette de 4a** | 4a |
| ▲ / ▼ un cran sur la période (`yield_segment_reglages.crans`) | **retirés — décidé (Q6, A, 9 novembre 2026)** : remplacés par « tout l'événement » + un niveau (positions, lot 2). Les crans déjà posés restent appliqués par le moteur ; l'écran les **montre** (« réglage d'avant, sur toute la période ») avec « Remettre en automatique » pour les retirer. Aucun cran ne se pose plus depuis l'écran | 4a |
| « remettre en automatique » (vise `cle_reglage`) | **conservé**, pour les crans d'avant comme pour les nuits réglées | 4a |
| « chaque année » | **conservé** | 4a |
| lignes « Automatique » sans niveau de départ, sans flèches (décision du 8 novembre) | **sans objet** : plus de flèches ; ces nuits se règlent nuit par nuit | 4a |
| étiquette « tous les week-ends prolongés » | **conservée** dans l'esprit : un réglage qui vaut pour plusieurs périodes le dit | 4a |
| menu ⋯ « Ne plus en tenir compte / Reprendre en compte » | **conservé**, sur l'événement ouvert | 4d |
| menu ⋯ « Supprimer » (événements déclarés), avec confirmation | **conservé** | 4d |
| « + Ajouter une période » (nom, première / dernière nuit, récurrence, « ressemble à »), brouillon gardé après un refus | **conservé** (« Ajouter un événement ») | 4d |
| lecture seule pour un membre sans `reglages: write` (garde serveur) | **conservée** : gestes retirés, faits visibles, et le serveur refuse en 403 | 4a |
| `null` dit pourquoi (motifs traduits) | **conservé** | 4a |
| libellés des fériés par la table (`shared/yield-libelles-feries.js`) | **conservés** | 4a |

Rien n'est retiré sans une ligne de ce tableau. Le retrait des flèches est
décidé (Q6) ; la place de la mesure en crans se juge à la recette de 4a.

## 8. PERFORMANCE (case obligatoire)

1. **Un écran = un endpoint** : `GET /api/ecran/evenements?bien=…`, garde unique
   `contexteDEcran`, lectures en parallèle côté serveur (contexte du bien,
   réglages, positions, séjours, comparables). Les gestes passent par les
   endpoints d'écriture existants (`PUT` / `PATCH /api/yield-evenements`).
2. **Non urgent = résumé** : séjours N-1 à N-3 (4b) et comparables (4c).
   Le niveau de chaque nuit est **calculé à l'ouverture** (Q4) et mesuré ; il
   passe en résumé si l'ouverture dépasse 1 s. L'heure du calcul est affichée
   pour chaque résumé.
3. **Cache navigateur** à clé utilisateur + compte, vidé à la déconnexion, pour
   la liste et la frise ; **jamais** pour une nuit vendue (surréservation) ni
   pour le résultat d'un geste (relu au serveur).
4. **`private, no-store`** posé avant le premier refus, 405 compris.
5. **Fichiers statiques versionnés** (`?v=<empreinte>`), cache long `immutable`.
6. **Aucune lecture tronquée à 1000 lignes** : les séjours (`bookings_snapshot`,
   quatre années) se paginent par curseur.
7. **Budget** : premier affichage < 1 s, écran complet < 2 s ; un test compte
   les appels de l'écran (un seul au chargement, un par événement ouvert si
   l'ouverture est paresseuse) ; `Server-Timing` porte le nombre de requêtes.
8. **Mesure avant / après**, trois nombres (appels, requêtes, octets) :
   - **avant** : la pop-up actuelle (`GET /api/yield-evenements` + ce que charge
     Prédiction de prix pour l'ouvrir), mesurée sur La bulle et Cœur de vie 23
     au début de 4a ;
   - **après** : mesurée en fin de 4a, puis de 4b et 4c.

   **AVANT — mesuré en production le 9 novembre 2026** (navigateur de Thierry,
   page `/apps/yield/prix?evenements=1` rechargée, pop-up ouverte) :

   | bien | appels `/api` | appels Supabase directs | octets transférés (`/api`) | octets décodés (`/api`) | écran complet |
   |---|---|---|---|---|---|
   | La bulle | 5 | 10 | 30 088 | 204 808 | 2,5 s |
   | Cœur de vie 23 | 5 | 10 | 43 516 | 284 424 | 2,7 s |

   Les cinq appels : `yield-pilote`, `marche-comparables`, `yield-prix`, et
   **`yield-evenements` deux fois** (une pour la page, une pour la pop-up, avec
   la même réponse). Les octets des appels Supabase directs ne sont pas
   mesurables depuis la page (autre origine, sans `Timing-Allow-Origin`), et le
   **nombre de requêtes Supabase côté serveur** des anciens endpoints non plus :
   aucun ne porte `Server-Timing`. Le nouvel appel d'écran le porte.

## 9. Téléphone

Même grille que l'ordinateur, **7 colonnes de 150 px, défilement horizontal**,
pas de composant linéaire (registre §1). L'éditeur s'ouvre en bas d'écran.
Aperçu à valider **desktop ET mobile** sur staging à la fin de 4a (registre
§5).

## 10. Décisions de Thierry — 9 novembre 2026

| # | question | réponse |
|---|---|---|
| 1 | Où vit l'écran | **A** — page entière `/apps/yield/evenements` |
| 2 | « Tout l'événement » | **B** — une ligne de réglage **par nuit**, pas de joker ; une nuit nouvelle l'an prochain reste en automatique (§4) |
| 3 | Restrictions avant le lot 3 | **A** — absentes de l'éditeur |
| 4 | Niveau de chaque nuit | **A** — calculé à l'ouverture, mesuré ; résumé quotidien si > 1 s (§3) |
| 5 | Découpage 4a → 4d | **oui** (§2) |
| 6 | Les flèches ▲ / ▼ | **A** — plus de flèches ; les crans déjà posés sont montrés et retirables (§7) |

Reste ouvert, sans bloquer 4a : la place de la mesure en crans (infobulle du
titre, proposée) — à regarder à la recette de 4a.

## 11. Ce que ce lot ne fait pas

- les restrictions de séjour (lot 3) ;
- le rayonnement automatique (lot à part, registre ; la largeur y serait à
  trancher — elle ne borne aucun niveau posé, décision A) ;
- le mode sombre (décision 9) ;
- le changement de la règle des crans dans le moteur (écart des flèches de la
  recette du 8 novembre : fermé par construction, plus de crans posés).

## 12. Réalisé — 4a, étape 1 : l'appel d'écran (9 novembre 2026)

`GET /api/ecran/evenements?bien=<uuid>` (`api/ecran/evenements.js`), assemblée
dans `lib/yield/ecran-evenements.js`. Lecture seule ; les gestes restent sur
`PUT` / `PATCH /api/yield-evenements`. La page n'existe pas encore (étape 2).

**Ce qu'il rend** : la liste des logements (archivés exclus, périmètre du
membre jugé par `peutLire` sur chaque bien), le bien choisi (par défaut le
premier logement **raccordé** à un canal ; l'identifiant demandé se compare en
minuscules), `droits_ecriture` (`reglages` en écriture sur le bien), `calcule_a`
(l'heure du calcul), la fenêtre (aujourd'hui → un an, comme l'ancien GET), la
légende des cinq niveaux et leur prix, les événements, les nuits, les réglages
par position (lignes, `sans_nuit`, `hors_zone`), `rayonnement_max` et
`vacances_incertaines_apres`. Un calcul en panne, un bien non raccordé ou une
colonne absente rendent **200 avec la liste et un motif** (`indisponible`) :
l'hôte peut changer de logement.

**Choix de réalisation, à connaître pour l'étape 2 :**
- **Un événement est une OCCURRENCE du résolveur** du lot 2
  (`lib/yield/positions.js`), pas une période de segmentation comme l'ancien
  écran : les vacances de Noël gardent toutes leurs nuits, réveillon compris.
  C'est sur ces nuits que « le 2e samedi » se compte, et c'est la clé que les
  lignes portent. La nuit dit quel réglage la gouverne (`regle.cle`).
- **`positions`** de chaque événement : la position de chacune de ses nuits et
  de son rayonnement jusqu'à `rayonnement_max` week-ends de chaque côté, quelle
  que soit la zone affichée — et **`week_ends`** : chaque week-end du
  rayonnement comme unité (`{ zone, rang, nuits }`), pour « tout le
  rayonnement » = une ligne `{ zone, rang }` par week-end (§4), que l'écrivain
  accepte. Un test prouve, pour TOUS les événements de l'année, que chaque
  position passe la garde de l'écrivain (`validerPosition`) et, renvoyée
  telle quelle, règle cette nuit et aucune autre (et chaque week-end, ses
  nuits et elles seules).
- **Chaque nuit** porte un niveau et un prix, vendue ou fermée comprise
  (tarifée comme ouverte et libre, la projection de « Prédiction de prix ») ;
  son état réel voyage à côté (`vendue`, `ouverte` à trois états,
  `prix_calendrier`). Sur une nuit réglée, **`sans_reglage`** = la même nuit
  tarifée **sans aucun réglage de position** (comme le journal du lot 2) :
  niveau et prix (« le calcul disait »). ⚠ Le niveau rendu est le niveau
  **effectif** — celui que l'écran montre sur toute nuit non réglée ; le
  journal (`recommandes`) garde le niveau **choisi**. Les deux diffèrent sur
  une nuit que la preuve N-1 relève.
- **Une nuit à prix posé à la main (✎)** porte `prix_hote` (en euros) sur un
  bien piloté par YieldFlow : le moteur ne la touche jamais et la confirmation
  du `PUT` ne la compte pas. Lecture en panne : `prix_hote_illisibles: true`,
  l'écran reste.
- **Le nom est brut** (`nom` + `type`) : « — votre zone », « Pont de… » se
  composent dans la page par ses chaînes i18n.
- **`reglage_d_avant`** (Q6) : les crans posés par les anciennes flèches, lus
  par `reglagePour` — la règle du moteur, sur la nuit-type de l'occurrence —
  et `partage: true` quand la clé est large (« tous les week-ends
  prolongés », « tous les fériés »).
- **`largeur`** est rendue telle que posée (`null` = aucune). ⚠ Si la page doit
  afficher la largeur par défaut du résolveur (0), l'exporter de
  `lib/yield/positions.js` (`largeurDe`) plutôt que la recopier — fichier à
  annoncer au chef de file avant de l'ouvrir.
- Les dates commerciales **coupées** restent montrées (`actif: false`, une
  ligne par date, sans position) pour être reprises en 4d.

**Limite connue (constat 6 de la review du 9 novembre 2026)** : toute panne
dans `preparerContexte` (réservations de la grille, calendrier, lignes de
position) fait perdre les événements avec les nuits — l'écran rend
`indisponible: 'calcul_impossible'` et garde le sélecteur. L'ancien
`GET /api/yield-evenements` isolait la grille et les positions. **Dette 138**
au registre (`docs/kb/dettes-v1.md`, numéro réservé par le chef de file le
9 novembre 2026) : à solder au plus tard avant la redirection de 4d.

**Review du 9 novembre 2026** (`db8b7715e967b7f5de3da8e422c3df0950f62f64..e05b7844c549656084150087358914f3bc697d04`,
arbre `/home/claude/hotesmart`) : **aucun constat de sécurité**. Sept constats,
corrigés sans nouvelle review (règle « une review par commit ») : nuits ✎
signalées (1) ; `sans_reglage` sans aucun réglage, calculé sur un seul
contexte (2) ; crans d'avant par la règle du moteur (3) ; `week_ends` (4) ;
identifiant en minuscules et bien raccordé par défaut (5) ; tests étendus à
toute l'année et à la garde de l'écrivain, chargeur rétabli en `finally` (7).
Le constat 6 est la limite connue ci-dessus.
**Trace complétée le 10 novembre 2026 (demande du chef de file)** — branche
`yf-ecran-evenements`, commit relu `e05b7844`, correctifs `5a597b90`. Le
diff relu porte cinq fichiers : `api/ecran/evenements.js`,
`lib/yield/ecran-evenements.js`, `tests/ecran-evenements.test.js`,
`tests/ecrans-sans-biens-archives.test.js`, cette spec. Les sept constats
portent sur `lib/yield/ecran-evenements.js` (1, 2, 3, 4, 6),
`api/ecran/evenements.js` (5) et `tests/ecran-evenements.test.js` (7) : tous
dans le diff, et les correctifs n'ont touché que ces fichiers et cette spec.
⚠ **Le rapport d'origine n'est plus lisible** (le contexte de la session a été
compacté, aucun transcript sur disque) : cette correspondance est reconstruite
depuis les constats tels qu'ils sont écrits ci-dessus et depuis le diff des
correctifs, pas relue ligne à ligne dans le rapport.

**À mesurer sur staging avant la fin de 4a** : la durée et le nombre de
requêtes de l'appel (`Server-Timing`) sur La bulle et Cœur de vie 23 —
décision Q4 : au-delà d'1 s, le niveau des nuits passe en résumé quotidien.

## 13. Réalisé — 4a, étape 2 : la page en lecture seule (9 novembre 2026)

`apps/yield/evenements.html` (l'adresse `/apps/yield/evenements`, qui était
une redirection vers la pop-up), rendu par `shared/yield-evenements-rendu.js`
(fonctions pures), styles dans `shared/yield-evenements.css`, textes en
fr / en / es (`yfe.*`). Socle **V5** (`theme.css` + `ui.css`, sans les
modifier — `ui.css` est tenu par d'autres lots).

**Les cinq gris des niveaux — décision de Thierry du 9 novembre 2026 (A)** :
l'échelle d'encre n'existait que dans `public/style.css` (socle des écrans
YieldFlow), et un test interdisait de la recopier. Elle est **copiée à
l'identique** dans `shared/theme.css` ; `tests/palette-niveaux.test.js` exige
désormais les deux copies égales à sa table (`docs/kb/charte-ui.md` §3).

**Ce que la page montre** : en-tête (logement, fenêtre, heure du calcul),
légende des cinq niveaux et leur prix, alertes (calendrier scolaire, ✎
illisibles, motif d'indisponibilité), frise de treize mois (une barre par
événement pris en compte, au jour près, couleur = son niveau le plus haut),
filtres par famille, liste par mois. Un événement s'ouvre (clic sur sa carte
ou sur sa barre) sur son calendrier, **lundi → dimanche** : niveau et prix de
chaque nuit, cadre plein = l'événement, pointillé = son rayonnement dans la
zone posée, atténué = hors zone ; une nuit **réglée** par cet événement porte
un trait d'encre et « réglé », et son infobulle dit « sans votre réglage :
… » ; une nuit **vendue**, une nuit **✎** le disent. Les réglages sans nuit
sont listés sous l'événement avec leur motif. Les crans d'avant (Q6) sont
**montrés** (« Réglage d'avant… »), sans bouton : les gestes sont l'étape 3.

**Choix à connaître pour la recette :**
- **Pas d'ambre** pour « réglé par vous » (la maquette en mettait) : règle 3
  de Thierry, l'ambre dit « fermée » ou « fait pour vous ». Un trait d'encre.
- **Une barre par OCCURRENCE** (§12) : férié, pont et week-end prolongé d'un
  même jour férié sont trois barres, là où la maquette en dessinait une
  (« Armistice — week-end prolongé »). Sur une frise d'un an, une barre d'une
  nuit fait 1,2 % de la largeur : le nom n'y tient pas, il est dans
  l'infobulle. **À regarder en recette** : un regroupement d'affichage est
  possible, il ne change pas les positions.
- Sans largeur posée, aucun week-end de rayonnement n'est affiché — sauf une
  nuit réglée au-delà, toujours montrée (décision A du 7 novembre).
- **Cache du navigateur** (§8, point 3) : la frise et la liste se peignent
  tout de suite depuis le dernier écran **du même logement** ; l'état des
  nuits (vendue, ouverte, ✎, prix du calendrier) n'y est **jamais** gardé. Un
  refus du serveur (403, 404) efface ce que le cache avait peint ; une panne
  le garde et le dit.
- Fichiers statiques : comme les autres pages V5 (pas de `?v=`), point 5 de
  la case performance aligné sur le socle.
- **Téléphone** : la même grille, sept colonnes de 150 px qui défilent, une
  ligne « Semaine du … » au-dessus de chaque semaine ; la frise ne nomme qu'un
  mois sur deux.
- Le menu ne mène pas encore ici (la pop-up reste la porte jusqu'à 4d) : la
  page s'ouvre par son adresse.

**Review de l'étape 2, 9 novembre 2026** (`2eb8b2271c93cb52a7167b2e5dad8f4243418318..ed2523fe654280a9357f7eed4da154e40798e31e`,
arbre `/home/claude/hotesmart`, branche `yf-ecran-evenements`, 16 fichiers du
diff, chaque constat cité dans l'un d'eux) : **un constat de sécurité (faible)**
et dix-sept autres. Corrigés :
- **(sécurité)** une réponse qui ne se met pas en cache l'**efface** — un
  membre qui n'a plus aucun logement recevait 200 avec une liste vide, et
  l'écran du logement perdu se repeignait depuis le navigateur pendant 12 h ;
- une panne après un changement de logement ne laisse plus l'écran de
  l'ancien sous le nom du nouveau ; un `?bien=` qui n'est plus servi (404) est
  retiré de l'adresse et la page se relit sans ; un 403 dit le refus ; une
  réponse en retard est ignorée (A → B → C) ; sans logement dans l'adresse, la
  page demande celui du cache ;
- les **fériés** passent par la table de Thierry (`shared/yield-libelles-feries.js`,
  « 11 novembre », « Pont de l’Ascension ») — en français ; **en anglais et en
  espagnol, la forme reste à trancher** ;
- « un `null` dit pourquoi » : le motif de la légende et d'une nuit non
  calculable vient de la table du moteur (`shared/yield-motifs.js`, française :
  ailleurs, « non calculable » seul), un niveau posé qui ne s'applique pas le
  dit, plus aucun tiret pour un prix absent ;
- les réglages dont l'événement n'a pas lieu cette année sont **signalés**,
  hors des cartes (le serveur porte maintenant leur nom et leur type) ;
- la barre de la frise dit le chiffre de son niveau (nom accessible et
  infobulle) ; une nuit est un **bouton**, et la toucher montre son **détail en
  texte visible** sous le calendrier (« sans votre réglage », ✎, vendue,
  motif) — un `title` n'existe ni au toucher ni au clavier ; le focus survit au
  repeint ;
- l'heure du calcul porte sa date quand ce n'est pas aujourd'hui ; un écran du
  cache en panne dit que les nuits vendues et les ✎ n'y sont pas ;
- la frise nomme l'année (premier mois, janvier, dernier) ; les cases hors
  zone s'atténuent par le fond, jamais par l'encre (contraste) ;
- tests : la peinture depuis le cache est regardée AU MOMENT de l'appel ;
  aucun hexa ; chaque clé `yfe.*` en fr / en / es, familles comprises ;
  égalité des cinq niveaux avec le moteur.
La re-review, une seule (règle « une review par commit » : constat de
sécurité), porte sur le diff de ces correctifs.

**Re-review des correctifs, 9 novembre 2026** (`ed2523fe654280a9357f7eed4da154e40798e31e..bf0802ace83fbaa8be1f2d61364940096180f595`,
même arbre, même branche) : **le constat de sécurité d'origine est fermé.** Un
résiduel de la même famille (faible) et trois mineurs, corrigés sans nouvelle
review (la re-review est la seule permise) :
- **(sécurité, résiduel)** après un 404 sur `?bien=`, l'écran du logement
  refusé s'efface AVANT la relecture — si celle-ci échouait, il restait
  affiché comme « dernières données connues » ; et le message d'échec ne
  prétend plus que les nuits vendues manquent quand l'écran vient du serveur ;
- une ligne `rang_requis` reste sur la carte de son événement ;
- un réglage sans événement dont le nom n'est pas connu affiche sa clé rendue
  lisible, jamais la clé brute ;
- tests : la nuit réglée par un autre événement le nomme ; un nom saisi piégé
  (`<img …>`) ne devient jamais du HTML ; le pont absent est titré par la table.

## 14. Réalisé — 4a, étape 3 : les gestes (9 novembre 2026)

Pour qui a `reglages: write` (`droits_ecriture`), sur l'événement ouvert :

- **Choisir des nuits** : toucher une nuit qui a une position la choisit
  (le détail suit la dernière touchée) ; « Tout l'événement » ; « Tout le
  rayonnement » (les week-ends de la zone affichée). Une case sans position
  n'est pas un interrupteur.
- **L'éditeur**, collé en bas d'écran (au-dessus de la barre du téléphone) :
  « N nuits · du … au … », les **cinq pastilles** « 3 · Haut 140 € »,
  « Remettre en automatique », et la phrase de Q2 (« un réglage vaut chaque
  année, par position… »).
- **La confirmation** (§4) : `PUT … simuler` → « N nuits vont changer de prix,
  du … au … (de … à …). YieldFlow les enverra aux plateformes dans les
  5 minutes. » — sans un mot d'envoi sur un bien non piloté, sans promesse si
  l'ouverture est illisible — puis « Appliquer » renvoie ce nombre
  (`confirme`). S'il a changé : 409, la page redit le nouveau et redemande.
  Après l'enregistrement, l'écran se relit ; tant qu'il ne l'a pas fait,
  aucun autre geste ne part (`perime`).
- **La zone** « Avant / Après : N week-ends » − / + : `PATCH weekends_*`,
  sans confirmation (elle ne change aucun prix), bornée de 0 à 4.
- **Les crans d'avant** (Q6) : « Remettre en automatique » à côté, avec une
  confirmation dans la carte (« les nuits reprendront le niveau calculé » ;
  « commun à toutes les périodes de ce type » quand il l'est), `PATCH crans: null`.
- **Une ligne sans nuit** (§5) porte « Retirer », confirmé comme un geste.
- **« chaque année »** sur une période dont une nuit est tenue par un réglage
  de l'hôte, ou qui porte des crans d'avant.
- Sans droit, depuis le cache, pendant un changement de logement : aucun
  geste (le serveur refuse de toute façon en 403 — masquer n'est qu'un confort).

**Ce que le geste écrit** — la page ne calcule aucune position ni aucune
précision de ligne ; le serveur donne, pour chaque nuit, les lignes de
l'événement qui la couvrent (`positions[].lignes`), qui la reprendrait sans
elles (`relais`) et qui passe avant (`devant`), **par le résolveur** :
- un niveau → la position de chaque nuit (Q2, B) ; un week-end du rayonnement
  choisi en entier (ses **deux** nuits) → une ligne de week-end, et la ligne
  d'une de ses nuits se retire ; un week-end coupé s'écrit par sa nuit ;
- « Remettre en automatique » → la ligne de la position se retire (celle du
  week-end si ses deux nuits sont choisies) ; **une ligne plus large n'est
  jamais retirée** (« toutes les nuits », « tous les samedis », le week-end
  dont une nuit seulement est choisie : elle décide d'autres nuits, une autre
  occurrence ou une autre année) — la nuit est rendue au calcul par sa
  position (`calcul`) ; et si un autre événement la reprendrait (le réveillon
  retiré, Noël reprend le 24), même chose : **« automatique » veut dire « au
  calcul »**, pas « au réglage d'un autre événement ». C'est un choix de ma
  part, à confirmer en recette ;
- une nuit qu'un autre événement **tient et qui passe avant** (le 24 vu depuis
  Noël quand le réveillon est réglé) est **nommée** dans l'éditeur : rien de
  ce qu'on pose ici ne s'y applique, on la règle depuis cet événement.

**Limite connue, voulue** : une position vaut pour toutes les occurrences —
remettre en automatique « le 1er vendredi » du Salon de mars vaut aussi pour
le 1er vendredi du Salon d'octobre (Q2, B). Le jeudi d'octobre, position
absente en mars, n'est pas touché.

**Performance** : aucun appel au chargement en plus (`tests/budget-ecran.test.js` :
`/api/yield-evenements` pour les gestes seulement). Les annotations `relais` /
`devant` ne résolvent que ce qui est inconnu, occurrence par occurrence, sur
les seules dates et les seules lignes qui peuvent compter, sans la recherche
des lignes sans nuit (inutile ici). Mesuré sur le banc : 279 lignes de réglage
posées → 61 ms (394 ms avant), 542 lignes — toutes les positions de tous les
événements, cas extrême — → 112 ms (989 ms avant) ; un compte réel en a
aujourd'hui quelques-unes. Un test compare chaque nuit à `positionsDuContexte`
sans raccourci. **La mesure sur staging (Q4, seuil 1 s) reste à faire à la
fin de 4a.**

**Review de l'étape 3, 9 novembre 2026** (`a7aa5718f0511e838c705730b9129e407e3b36b1..ebd6e3e7cc296f2ae13ef9f20aac25b800fa45aa`,
arbre `/home/claude/hotesmart`, branche `yf-ecran-evenements`, chaque constat
cité dans un fichier du diff) : **un constat de sécurité** et six autres,
tous corrigés (`d3bf05be550b93a0525822a777a60d1158c1c53c`) :
- **(sécurité, entre logements d'un même compte)** pendant un changement de
  logement dont la réponse tardait, l'écran de l'ancien restait réglable : la
  simulation partait pour lui, et « Appliquer » restait offert sous le nom du
  nouveau. Désormais rien ne s'ouvre ni ne se règle pendant le changement, la
  réponse d'un autre logement oublie le geste, « Appliquer » vérifie le
  logement **avant** l'envoi, et le sélecteur garde le logement demandé ;
- « Remettre en automatique » entre deux événements, et les nuits tenues
  ailleurs (`relais`, `devant`) ;
- une ligne large n'est plus retirée (elle décidait d'autres nuits) ;
- le focus après chaque geste ; un retrait sans effet ne parle plus d'un
  « niveau choisi » ; un 401 dit « session expirée » ; « chaque année » suit
  les nuits réellement réglées ;
- tests : réponse de logement différée, deux événements sur une nuit, deux
  occurrences dans la fenêtre, invariant de couverture corrigé.
La re-review, une seule (constat de sécurité), porte sur le diff de ces
correctifs.

**Re-review des correctifs, 9 novembre 2026** (`ebd6e3e7cc296f2ae13ef9f20aac25b800fa45aa..d3bf05be550b93a0525822a777a60d1158c1c53c`,
même arbre, même branche) : **le constat de sécurité est fermé** (neuf
scénarios rejoués, réponse du nouveau logement différée : aucune écriture
ailleurs) ; `relais` / `devant` identiques au résolveur sans raccourci sur
55 020 positions (420 tirages) ; aucune nuit non choisie ne change au retrait.
**Aucun nouveau constat de sécurité.** Un partiel et quatre mineurs, corrigés
sans nouvelle review (la re-review est la seule permise) :
- le focus sur la section « sans événement » (« Annuler » revient à la ligne,
  « Appliquer » ne retombe plus sur la page) ;
- une nuit qu'un autre événement tient « au calcul » est déjà en automatique,
  et le message compte les nuits concernées (« 1 nuit choisie… les autres
  sont déjà en automatique ») ;
- pendant un changement de logement, l'écran de l'ancien ne se repeint plus
  (un filtre touché remettait ses trente cartes) — et la page ne se croit
  plus en changement quand le serveur répond « aucun logement » ;
- le coût des annotations (ci-dessus).

**Contre-épreuves (REVIEW.md, règle 19)** : contre le code d'avant
(`git archive a7aa5718`), le fichier de tests des gestes rend 19 rouges sur
20 ; le vingtième — sans droit, aucun geste — est un test de non-régression du
masquage, éprouvé par mutation. Trente-trois mutations du code de l'étape
(retrait d'une garde, d'une règle d'écriture, d'un raccourci de résolution),
toutes rouges.

## 15. Recette sur staging — 10 novembre 2026

Faite dans Chrome sur staging (`eb1956a0`), compte de recette, logement
« Recette — Loft Pilotable » (non piloté : rien n'est parti aux plateformes),
sur go de Thierry pour les gestes qui écrivent.

**Conforme** : la page, la frise (33 événements), la grille 90 → 140 € ; deux
nuits de Noël (21 et 22 décembre) choisies, « 4 · Très haut » → la
confirmation du bien non piloté, « Appliquer » → 125 € avec « sans votre
réglage : 3 · Haut, 115 € », les badges « réglé par vous » et « chaque
année », **aucune autre nuit changée** (comparaison des 28 cases avant /
après) ; « Remettre en automatique » → retour exact à l'état de départ ; la
zone + / − montre puis retire le week-end voisin, le focus passe au bouton
voisin quand celui touché se désactive à la borne.

**Un défaut, corrigé sur la branche du lot** : l'éditeur ne restait pas en
bas d'écran. Mesuré : niveaux à 760 px pour un écran de 674 px, après le
choix de deux nuits — il fallait défiler. Cause : un élément `sticky` ne monte
que dans son parent, et l'éditeur était enfermé dans `.yfe-gestes`, sous le
calendrier. Il est désormais enfant direct de `.yfe-ev__detail` ; un test garde
ce placement (jsdom ne mesure pas un `sticky`), éprouvé par mutation.

**Mesure Q4 (seuil 1 s)**, deux logements de recette, peu d'historique :
`GET /api/ecran/evenements` en **0,84 à 1,14 s** dans le navigateur, **0,75 à
0,96 s** côté serveur (`Server-Timing`), **14 requêtes**, 125 à 139 Ko
(6,8 Ko compressés). Un geste complet — simulation 1,9 s, écriture 1,7 s,
relecture 1,1 s — environ 4,5 s. **Décision de Thierry, 10 novembre 2026 :
le résumé quotidien pré-calculé (Q4) fait l'objet d'un lot à part** (dette 143) ; l'écran
garde le calcul à l'ouverture d'ici là. Sur un compte réel, avec un historique
de ventes, le calcul est probablement plus long : à mesurer en production.

## 16. Sous-lot 4b — les séjours (conception, 11 novembre 2026)

4a est en production depuis le 10 novembre 2026 (`main` `69d849bb`). Branche
`yf-ecran-sejours`, partie de `main` (`669d081f`), worktree
`/home/claude/hotesmart-sejours`.

### 16.1 Décisions de Thierry — 11 novembre 2026

| # | question | réponse |
|---|---|---|
| S1 | Quelle nuit de l'année passée mettre en face | **Calé sur l'événement** : l'occurrence de l'événement en N-k est mise en face de celle de cette année (Pâques sous Pâques, vacances sous vacances). Si l'événement n'existait pas cette année-là, recul de 52 semaines par année, et l'écran le dit |
| S2 | Le choix des couches (N-1, N-2, N-3, puis comparables en 4c) | **Chacun le sien** : gardé par personne ET par compte, sur tous ses appareils. Un membre qui éteint 2023 ne l'éteint pas pour le titulaire |
| S3 | Le calcul des séjours passés | **Sur les réservations déjà lues** par l'écran (aucune lecture de plus). Leur calcul de nuit entre dans le lot de la **dette 143**, qui supprime cette lecture |
| S4 | Une date fixe (réveillons, Noël, 14 juillet, Saint-Valentin…), décidée après la review de l'étape 1 | **Même date exacte** : le réveillon 2026 sous le réveillon 2025. Contrepartie acceptée : les week-ends autour de la date ne tombent plus sur les mêmes jours de semaine les années passées. Pâques, les vacances, les ponts et les événements de l'hôte restent calés à la semaine |

⚠ **S3 est une exception datée à la règle « non urgent = résumé ».** Elle tient
parce que l'écran lit déjà toutes les réservations du compte à chaque
ouverture (`preparerContexte` → `grilleDuBien` → `lireReservations`, paginé)
pour le niveau de chaque nuit (Q4, A). Le jour où le lot de la dette 143 fait
passer ce calcul la nuit, cette lecture disparaît, et les séjours passés
partent avec lui dans le résumé. **Ce lot n'ajoute donc aucune lecture de
`bookings_snapshot`** — un test le garde (§16.6).

### 16.2 Ce que montre chaque nuit (registre §1, décision 4 ; maquette)

Sous la pastille de niveau et le prix (4a), une **pile de lignes toujours dans
le même ordre et toujours présentes**, pour que les cases d'une semaine
s'alignent :

1. **cette année** : le séjour réservé, sinon « — » (« pas encore réservée ») ;
   une nuit prise sans séjour vendu (un blocage de l'hôte, que `vendue`
   compte) a une ligne **vide et muette** : la marque « vendue » l'a dit, la
   ligne ne la contredit pas. **Son année est celle de l'occurrence**
   (`evenements[].annee`, servie par le serveur), jamais l'année civile de la
   nuit : sous les vacances de Noël 2026, le 2 janvier 2027 dit « 2026 » ;
2. **N-1, N-2, N-3** : le séjour de cette nuit-là cette année-là, sinon « — »
   (« restée vide »), chaque ligne seulement si sa couche est allumée et si
   l'historique existe (aucun séjour sur les quatre ans = pas de ligne) ;
3. **comparables** : 4c (la place est réservée, rien n'est dessiné en 4b).

- **Barres continues** qui traversent les cases d'un même séjour, arrondies
  seulement à leurs vraies extrémités (un séjour qui déborde de la semaine se
  voit couper, pas finir — `lib/yield/sejours.js`, `debute_ici` / `finit_ici`).
- **Sur chaque nuit : le prix de la nuit** ; **en bout de barre : la pastille
  du délai** avant l'arrivée (« −42 j », « J0 » le jour même) ; **le canal au
  survol seulement** (« Direct » traduit, quelle que soit la source).
- **Étiquette d'année** (« 26 », « 25 »…) **sur le lundi seulement**.
- **Couleur** : jeton `--sejour` (alias de `--ink`) à **100 / 60 / 40 / 25 %**
  pour cette année, N-1, N-2, N-3, **texte blanc sur les deux premières**
  (décision 4 du registre). Jamais une couleur de niveau, jamais le
  `#3F6F99` de la maquette. ⚠ **Mélangé à `--surface`, pas à `transparent`**
  (review de l'étape 2) : opaque, la barre ne laisse pas voir le bord de la
  case et son contraste ne dépend pas du fond. La pile est **ancrée au bas de
  la case** : les barres s'alignent d'une case à l'autre, quel que soit ce qui
  est écrit au-dessus.
- **« Afficher dans chaque nuit »** : une pastille par année passée,
  « 2025 · 1 840 € · 12 nuits » — le CA et les nuits vendues **sur la zone
  affichée**, cette année-là, après alignement. Sous les pastilles : « Votre
  choix est gardé d'un événement à l'autre et d'une saison à l'autre. »

**Ce qu'est un séjour vendu** : une réservation au statut **confirmé**
(`STATUS.CONFIRMED`). Une annulation n'occupe rien ; un blocage (`BLOCKED`)
n'est pas une vente (dettes 63-64) ; une demande ou une option de cette année
n'a pas de prix acquis. Aucun des trois n'a de barre. Une nuit de cette année
déjà vendue reste signalée par `vendue` (4a), sans changement.

**Le prix d'une nuit** = `prix_par_nuit` d'`eclater` (prix payé par le
voyageur, réparti uniformément) — **le même chiffre que les barres de
Prédiction de prix**, pris à la même source (§16.4). Prix inconnu : la barre
existe, la nuit dit « prix inconnu » au survol, jamais 0 ; la pastille de
l'année compte ces nuits à part (`prix_inconnus`), jamais au CA.

**Une nuit passée de l'année N-k qui tombe après aujourd'hui** (fin du 13e
mois, reculée d'un an) **n'est pas encore jouée** : ni vendue, ni « restée
vide ». Elle ne compte pas au bilan, et la page ne l'écrit pas « — ».

**Le délai** = jours entre la **date de vente** et l'arrivée, en comparant des
JOURS, pas des instants (`docs/kb/prix-voyageur.md`). **Seulement si la date
de vente est fiable** (`date_vente_fiable`) ; sinon pas de pastille, et le
survol dit « délai inconnu » (dates de vente perdues à la migration).

### 16.3 L'alignement des années (S1, S4)

Pour un événement ouvert (occurrence de clé `K`) et une année `N-k`
(k = 1, 2, 3) — `alignerAnnee`, `lib/yield/sejours.js` :

1. on cherche l'occurrence de **la même clé** `K` l'année `N-k`, par le même
   résolveur que les réglages (`occurrences()` de `lib/yield/positions.js`),
   à **45 jours au plus** du même jour calendaire ; s'il y en a plusieurs, la
   plus proche ;
2. **une date fixe** (clé `ferie:` ou `commercial:`, désignée par SA nuit) :
   sa nuit `date` est mise en face de la nuit `date` de l'occurrence trouvée,
   **exactement** (S4) — le réveillon sous le réveillon, la Saint-Valentin
   sous la Saint-Valentin (jamais sous son samedi rattaché). Pour une date
   mobile (lundi de Pâques, Ascension), l'écart exact est déjà un multiple de
   7. `alignement: 'date'` ;
3. **tout le reste** (vacances, ponts, week-ends prolongés, événements de
   l'hôte) : **écart entre les premières nuits, arrondi à la semaine** — le
   jour de semaine tient. `alignement: 'evenement'` ;
4. **sans occurrence** cette année-là (événement de l'hôte créé depuis,
   vacances absentes de la source, date commerciale coupée) : **recul de
   52 semaines × k** (`DECALAGE_N1 × k`), `alignement: 'semaines'`, et
   l'écran le dit sur la pastille de l'année.

**L'année affichée** est celle de l'occurrence trouvée (en repli : l'année de
l'événement moins k), jamais celle d'une date reculée : autour du 1er janvier,
l'arrondi faisait sauter ou répéter une année (constat 3 de la review).

Toute la zone affichée (événement + rayonnement) recule du même décalage : une
seule barre continue par séjour, jamais un séjour découpé. ⚠ Conséquence de
S4 : autour d'une date fixe, les week-ends de la zone tombent les années
passées sur d'autres jours de semaine (au plus 3 jours d'écart).

**Coût** : les occurrences des trois années passées sont calculées **une
fois** pour tout l'écran (constat 4 : un appel au résolveur par événement et
par année coûtait 180 à 410 ms) ; un test prouve que les décalages sont les
mêmes qu'un calcul événement par événement.

**Ce que le calcul lit** : la matière du résolveur que l'écran lit déjà
(`ctx.materiauxPositions`), qui commence **aujourd'hui moins trois ans**. Elle
n'est **pas élargie** (ce serait changer les bornes du moteur). **Mesuré le
11 novembre 2026** (constat 5) : les occurrences de l'année dont l'année N-3
frôle cette borne sont l'Armistice, le réveillon de Noël, Noël et le week-end
prolongé de Noël — fériés et week-ends prolongés **calculés**, dates
commerciales **calculées depuis la borne** : aucun ne manque. Seules des
vacances ou un événement de l'hôte **entièrement antérieurs** à la borne
manqueraient ; leur occurrence de cette année serait alors déjà passée, donc
absente de l'écran. Si cela arrivait quand même, le repli est dit.

### 16.4 Où vit chaque règle

- **Le séjour vendu** : `sejoursVendus` (`lib/yield/sejours.js`), lu sur
  `eclater` — **la même source que les barres de Prédiction de prix**
  (`prix_par_nuit`, `date_vente`, `canal`). ⚠ **Corrigé à l'étape 1** : la
  conception prévoyait de déplacer l'assemblée de `api/yield-prix.js` ; c'était
  inutile, les deux écrans lisent déjà le même `eclater`. `api/yield-prix.js`
  **n'est pas touché**.
- **L'alignement** (§16.3) : `alignerAnnee`, fonction pure, même fichier.
- **Ce que l'écran reçoit** (`GET /api/ecran/evenements`) :
  - `sejours: { liste, premiere_nuit }` — **une seule liste**, en dates
    réelles : `{ debut, fin (dernière nuit), nuits, prix_nuit, canal, delai }`.
    Rendre les barres par événement répéterait les mêmes séjours une trentaine
    de fois ;
  - `evenements[].annee` — l'année de l'occurrence (nuit principale pour une
    date fixe, première nuit sinon : `anneeDeLOccurrence`, la même règle
    qu'`alignerAnnee`), écrite sur la ligne « cette année » ;
  - `evenements[].annees` — une entrée par année passée **présente** :
    `{ recul, annee, decalage, alignement, ca, nuits, prix_inconnus? }`. La page
    met en face de chaque nuit affichée la nuit `date − decalage` ; elle ne
    calcule ni prix, ni délai, ni décalage, ni CA ;
  - `couches: { eteintes, lisibles }`.
- **La zone affichée** sur laquelle le CA se compte (l'événement et les
  week-ends de sa largeur posée) : `nuitsDeLaZoneAffichee`, la même règle que
  `largeurAffichee` / `weekEndsAffiches` de la page — un test compare les deux
  sur tous les événements de l'année.

### 16.5 Le choix des couches (S2)

- **Table `preferences_ecran`** : `user_id`, `compte_id`, `ecran` (texte),
  `valeur` (jsonb), `mis_a_jour_le` ; clé `(user_id, compte_id, ecran)` ; **RLS
  active, aucune policy, `revoke all`** : tout passe par l'endpoint (clé de
  service), qui n'écrit que la ligne de l'appelant. Migration
  `2026-11-11-preferences-ecran`, appliquée staging puis prod sur go, prouvée
  par `scripts/verifier-migration-preferences-ecran.js`.
- **On stocke ce qui est ÉTEINT** (`{ "eteintes": ["n3"] }`), en clés
  **relatives** (`n1`, `n2`, `n3`, puis `comparables`) : une couche nouvelle
  (4c) est allumée par défaut, et le choix tient d'une saison à l'autre.
- **Lecture** : dans `GET /api/ecran/evenements`, en parallèle des autres
  lectures. **Écriture** : `PUT /api/ecran/evenements` `{ couches }` — **pas de
  nouvelle fonction Vercel**, et tout l'écran reste derrière un seul endpoint.
  Le PUT écrit **la ligne de l'appelant, jamais une autre** ; un membre en
  lecture seule peut l'écrire (c'est son affichage, pas un réglage du bien) ;
  `private, no-store` posé avant le premier refus, 405 compris.
- Une préférence illisible ou une table absente : **toutes les couches
  allumées**, et l'écran reste. Une écriture refusée : le choix vaut pour la
  session, et la page le dit.
- ⚠ **Un seul `PUT` en vol** (review de l'étape 2) : deux envois concurrents
  n'arrivent pas forcément dans l'ordre, et la base pouvait garder le plus
  ancien. Un clic pendant le vol ne part pas ; au retour, la page renvoie
  l'état **courant**, et seul le dernier envoi parle. Le cache garde ce que
  le serveur a **accepté** — jamais un échec, jamais la réponse d'une
  relecture lue avant l'enregistrement.

### 16.6 INVENTAIRE

| élément | devient |
|---|---|
| l'ancienne pop-up « Quand vos prix bougent » | **sans objet** : elle ne montrait aucun séjour |
| les barres « cette année » et « N-1 » de Prédiction de prix | **conservées, inchangées** — `api/yield-prix.js` n'est pas touché ; elles lisent le même `eclater`, et leur recul reste 52 semaines (S1 et S4 valent pour cet écran) |
| la mention « vendue » d'une nuit (4a) | **conservée** |
| libellé « YieldFlow les enverra » pour **une** nuit | **corrigé** (singulier), promis au chef de file le 10 novembre 2026 |

### 16.7 PERFORMANCE (case obligatoire)

1. **Un écran = un endpoint** : inchangé. Le PUT des couches est sur le même
   endpoint ; aucun appel ajouté au chargement.
2. **Non urgent** : séjours N-1 à N-3 calculés à la lecture **sur les
   réservations déjà lues** (S3, exception datée → dette 143). L'heure du
   calcul est celle que l'écran affiche déjà (`calcule_a`).
3. **Cache navigateur** : aucun ajouté, et le cache de la page (4a) **ne garde
   pas les séjours** : `pourLeCache` les retire (constat 1 de la review). Ce
   sont des réservations : **jamais** servies depuis un cache. Le bilan des
   années (`evenements[].annees`) y reste.
4. **`private, no-store`** avant le premier refus, sur GET comme sur PUT, 405
   compris.
5. **Statiques versionnés** : inchangé (`?v=<empreinte>`).
6. **Lectures tronquées** : `lireReservations` pagine déjà ; la préférence est
   une ligne.
7. **Budget** : le test qui compte les appels de la page reste à 1 au
   chargement. **Requêtes Supabase : +1 au plus** (la préférence), en
   parallèle ; `bookings_snapshot` n'est pas relu — un test le garde.
   `Server-Timing` porte le nombre.
8. **Mesure AVANT** (production, 10 novembre 2026, 4a, Cœur de vie l 23,
   La bulle, Ofuro Futari) : 1 appel au chargement, **15-16 requêtes**,
   **~120 Ko**, **1,2 à 2,6 s** dans le navigateur, **0,95 à 2,0 s** côté
   serveur. **APRÈS** : mesuré à la recette de 4b, mêmes trois logements ; les
   octets augmentent (les séjours de quatre années) et la mesure dira de
   combien.

### 16.8 Téléphone

Même pile, même ordre, dans les 7 colonnes de 150 px à défilement horizontal ;
l'étiquette d'année reste sur la colonne du lundi ; les pastilles de couches
passent à la ligne. Aperçu desktop ET mobile à la recette.

### 16.9 Étapes

1. **Serveur** : séjours vendus lus sur `eclater`, alignement (S1, S4), bilan
   par année dans l'appel d'écran, table et PUT des couches. Tests, dont :
   Pâques en face de Pâques, le réveillon sous le réveillon, repli à
   52 semaines dit, parité du prix d'une nuit avec Prédiction de prix, aucune
   relecture de `bookings_snapshot`, la ligne d'un autre utilisateur jamais
   touchée. Review. **Fait** (§16.10).
2. **Page** : la pile, les barres, les pastilles de couches, le libellé
   singulier ; téléphone. Review. ⚠ **À tenir, relevé par la review de
   l'étape 1** : la page n'écrit **pas** « — » sur une nuit dont la nuit
   passée est antérieure à `sejours.premiere_nuit` (le bien ne vendait pas
   encore) ni sur une nuit passée qui tombe à partir d'aujourd'hui (pas encore
   jouée) ; elle dit le repli `alignement: 'semaines'` sur la pastille.
3. **Recette sur staging** (desktop et mobile), puis mesure APRÈS.

### 16.10 Réalisé — étape 1, le serveur (11 novembre 2026)

Branche `yf-ecran-sejours`, worktree `/home/claude/hotesmart-sejours`. Commit
relu : `ad4a6576faab022c54edbb356e746a6efa2092c2` (plage
`3ffcfeb55d721f1b88360ac2ce2c873cea188d52..ad4a6576faab022c54edbb356e746a6efa2092c2`).
Rapport complet : `docs/specs/revues/review-yf-ecran-sejours-etape1-2026-11-11.md`.

**Review : aucun constat de sécurité** (le PUT n'écrit que la ligne de
l'appelant, refus avant toute écriture, en-tête privé avant le premier refus,
table fermée au navigateur). Neuf constats, corrigés sans nouvelle review
(règle « une review par commit ») :

| # | constat | correction |
|---|---|---|
| 1 | les séjours partaient dans le cache du navigateur de la page (`pourLeCache`) | `pourLeCache` les retire ; test |
| 2 | un événement commencé avant la borne de la liste perdait ses séjours et son CA | l'index du CA porte sur tous les séjours ; la liste est bornée par les événements montrés ; test (saison d'avril à octobre) |
| 3 | l'année de la pastille sautait ou se répétait autour du 1er janvier | l'année de l'occurrence trouvée ; test (réveillon, jour de l'an) |
| 4 | 114 appels au résolveur, 180 à 410 ms | occurrences passées calculées une fois ; test de parité |
| 5 | matière non élargie, non mesurée | mesuré et écrit au §16.3 |
| 6 | parité du prix avec Prédiction de prix non testée | test sur de vraies réservations passées par `eclater`, et la nuit disputée |
| 7 | le test de la zone ne gardait pas le CA | test : le week-end affiché compte, le même sans largeur non |
| 8 | spec contradictoire (§16.6, §16.9) | corrigée |
| 9 | le script de preuve lisait toute erreur comme un refus | seul `42501` prouve le cloisonnement |

Et une décision de produit portée à Thierry depuis la review : **S4** (§16.1).


### 16.11 Étape 2, la page (12 novembre 2026)

- **La pile** (`pileDeLaNuit`, `shared/yield-evenements-rendu.js`) : cette
  année, puis chaque année passée allumée ; états `vendue`, `vide` (« — »),
  `avant` (le bien ne vendait pas encore) et `a_venir` (pas encore jouée),
  ces deux derniers **sans « — »**. Sans `sejours.liste` (écran peint depuis
  le cache) : **pas de pile du tout**.
- **Les barres** : continues d'une case à l'autre (elles traversent l'espace
  entre deux cases, au-dessus du bord de la voisine, sous l'éditeur collé),
  arrondies à leurs vraies extrémités, **coupées au bord d'une semaine** ;
  prix sur chaque nuit, délai au bout, année sur le lundi. La pile est muette
  pour un lecteur d'écran : le nom de la case dit chaque ligne en mots, et le
  **détail de la nuit** aussi (le téléphone n'a pas de survol).
- **Les pastilles** (`rendreCouches`) : bilan de l'année, repli à 52 semaines
  dit, prix inconnus comptés à part. Un clic redessine tout de suite, puis
  `PUT /api/ecran/evenements` ; un échec le dit et la visite garde son choix,
  même après une relecture ; le cache garde le choix, jamais les séjours.
- **Libellé** : `yfe.effet_envoi` au singulier pour une nuit.
- ⚠ **À regarder à la recette** : le texte blanc sur la barre de l'an dernier
  (60 %) mesure **4,3:1** sur fond blanc, sous le 4,5:1 du texte courant. La
  décision 4 du registre fixe 60 % et le texte blanc ; si la recette le juge
  trop pâle, 65 % passe à 4,6:1.
- **Correctifs de la review (17 novembre 2026)**, rapport
  `docs/specs/revues/review-yf-ecran-sejours-etape2-2026-11-12.md`, aucun
  constat de sécurité : un seul `PUT` en vol (§16.5) ; pile ancrée au bas de
  la case et barres opaques (§16.2) ; année de l'occurrence servie
  (`evenements[].annee`) ; nuit bloquée sans « pas encore réservée » ;
  « illisible » effacé dès le clic ; « J0 » ; « Direct » traduit ; libellés
  en/fr ; pastilles à la hauteur `--control` ; l'échec s'annonce une fois,
  dans une région de la page hors de la liste ; un recul inconnu n'entre
  dans aucune classe ; une règle de mise en cache commune (`cachable`). Le
  test du décalage prend 357 et 365 jours, plus seulement des multiples de
  364. Chaque test neuf rougit contre le code d'avant ou contre la mutation
  de la garde qu'il tient (12 mutations, 12 rouges).
- **Recette sur staging, 18 novembre 2026** (fusion `66c2e4d4`, Chrome sur
  l'ordinateur de Thierry, logement « Recette — Loft Pilotable », deux ans
  d'historique) :
  - migration `2026-11-11-preferences-ecran` appliquée sur staging, prouvée
    par lecture du catalogue (5 colonnes, RLS, aucune policy, aucun droit
    pour `anon` ni `authenticated`, 3 contraintes) et par le comportement
    (clé anonyme et session connectée refusées en 42501 depuis le site) ;
    le script de vérification ne tourne pas dans l'espace de la session
    (pas de `.env.staging`) ;
  - conformes : la pile sous chaque nuit (26 / 25 / 24 le lundi, année de
    l'occurrence en janvier 2027) ; une seule position de pile par rangée,
    sur les quatre semaines de Noël ; phrases des nuits ; pastille éteinte
    enregistrée (PUT 200) et gardée après rechargement ; trois clics le
    même instant = deux PUT qui se suivent sans se chevaucher, et l'état
    final se retrouve sur un autre événement (Vacances d'hiver) ; « prix inconnu » d'une nuit sans prix ;
    téléphone (7 colonnes de 150 px qui défilent, pastilles à la ligne) ;
  - **constat 14 confirmé, corrigé** : sous Chrome, la barre de 2025
    rayait l'anneau de la nuit choisie des deux côtés. La case choisie ou
    focalisée monte à `z-index: 2` (au-dessus des barres, sous l'éditeur
    collé) ; vérifié à l'écran, et un test garde l'ordre des couches. Safari
    et Firefox ne sont pas éprouvés d'ici ;
  - **mesure APRÈS (staging)**, trois logements, page rechargée : 1 appel
    `/api` au chargement, **15 requêtes** côté serveur, **7 à 9 Ko
    transférés** (140 Ko décodés), **0,9 à 1,4 s** côté serveur, écran
    complet **1,2 à 2,1 s**. Staging n'a pas les logements de la mesure
    AVANT : la comparaison sur les mêmes trois logements se fait en
    production, après le merge.

## 17. La page reliée au site — 25 novembre 2026 (branche `lien-calendrier-evenements`)

**Constat de Thierry.** La page « Ce qui fait bouger vos prix » (4a et 4b en
production) n'était atteignable que par son adresse : « Quand vos prix
bougent » du menu YieldFlow du calendrier, et « Vos événements » du menu
YieldFlow (`components/sidebar.js`), ouvraient encore l'ancienne pop-up de la
Prédiction de prix.

**Décision de Thierry (25 novembre 2026) : relier maintenant**, sans attendre
4d.

- Le calendrier (`ENTREES_YF`, `pages/calendrier.html`) et le menu YieldFlow
  ouvrent `/apps/yield/evenements` ; le calendrier passe le logement
  (`?bien=`), comme ses autres entrées.
- **L'ancienne pop-up reste en service jusqu'à 4d**, parce qu'elle seule sait
  encore ajouter, supprimer et « ne plus tenir compte » d'un événement (§7) :
  - la page porte **« + Ajouter un événement »**, à la place de la maquette
    (à droite des filtres), qui ouvre la pop-up **sur le logement affiché**
    (`/apps/yield/prix?bien=…&evenements=1`) ; son infobulle dit qu'on y
    ajoute, supprime ou cesse de tenir compte d'un événement ;
  - le bouton est **masqué** à qui n'a pas `droits_ecriture`, sans écran
    calculé, pendant un changement de logement et après un refus du serveur ;
    le serveur de la pop-up refuse de toute façon (`/api/yield-evenements`,
    `requirePermission` « reglages: write » sur le logement) ;
  - **revenu par le bouton retour**, la page se relit si le navigateur l'a
    restaurée depuis son cache de pages (`pageshow`, `persisted`) : sinon
    l'événement ajouté dans la pop-up n'y serait pas, sans un mot ;
  - la Prédiction de prix garde son bouton « Quand vos prix bougent ».
- Au sous-lot 4d, le bouton ouvrira le geste d'ajout **dans la page**, et la
  pop-up redirigera vers elle (sur go de Thierry, §1).

**Case performance** : sans objet sur les huit points — aucun appel, aucune
donnée, aucun cache ajouté ; un lien et deux adresses changent.

**Preuves.** `tests/yf-evenements-lien.test.js` (6 tests) ; deux garde-fous
d'avant réécrits à la nouvelle adresse (`tests/yf-bouton-calendrier.test.js`,
`tests/prix-hote.test.js`), en gardant ce qu'ils protégeaient — la pop-up
reste atteignable. Contre-épreuve : les tests rougissent contre `main`
(`0428e0ad`) ; ceux qui y rougiraient faute de bouton sont prouvés par
mutation, chacune rougissant sur son assertion :

| mutation | rouge |
|---|---|
| droit d'écriture ignoré ; écran non calculé ignoré ; refus qui laisse le bouton | 3 |
| bouton sans le logement | 1 et 2 |
| bouton non masqué pendant un changement de logement | 2 |
| classe `btn-primary` (absente des feuilles V5) | 1 |
| la Prédiction de prix n'ouvre plus la fenêtre sur `?evenements=1` | 5 |
| pas de relecture au retour arrière | 6 |

**Review** : une, sans constat de sécurité ; cinq constats, tous corrigés
sans nouvelle review. Trace : docs/recette/reviews-lien-calendrier-evenements.md.

**Recette** (Thierry, sur staging puis en production) :
1. Calendrier, menu YieldFlow d'un logement, « Quand vos prix bougent » :
   la page « Ce qui fait bouger vos prix » s'ouvre, sur ce logement.
2. Sur la page, « + Ajouter un événement » à droite des filtres, avec l'allure
   d'un bouton : il ouvre la fenêtre des événements de la Prédiction de prix,
   sur le même logement.
3. Revenir par le bouton retour du navigateur : la page se recharge.

## 18. La frise lisible — 29 novembre 2026 (branche `yf-frise-lisible`)

**Constat, mesuré en production le 29 novembre 2026 (La bulle, frise de
1 066 px).** Trois défauts :
- **les noms sont coupés à une ou deux lettres** : 27 barres sur 34 font une
  nuit, soit 13 px (le minimum de 1,2 %) ; même deux semaines de vacances
  (47 px) n'écrivent que « Vacanc » ;
- **cinq couloirs empilés en mai** : le férié, son pont et son week-end
  prolongé sont trois barres (§13, « une barre par OCCURRENCE », signalé
  « à regarder en recette ») ;
- **« nov. 2026 » chevauche « déc. »** : le premier mois, partiel, fait un
  jour (2 px), et son nom s'écrit par-dessus celui du mois suivant.

**Décision de Thierry (29 novembre 2026) : « regrouper + pastilles ».**

### 18.1 Ce qui change

1. **Une barre par OCCASION de férié.** Le férié, son pont et son week-end
   prolongé (types `ferie`, `pont`, `week_end_prolonge`) qui portent le même
   férié — la clé après « : », `pont_` retiré — et se suivent à **au plus
   sept jours** font **une seule barre**, du premier au dernier jour.
   Tout le reste garde sa barre : vacances, dates commerciales, dates de
   l'hôte, et le « pont » du calendrier scolaire (`vacances_zone`), qui est un
   autre objet.
   - Couleur = **le niveau le plus haut** de l'occasion (la règle des barres
     d'avant, étendue au groupe).
   - Un clic ouvre **le férié** dans la liste (à défaut, le premier membre
     présent dans la fenêtre). La barre se dit **ouverte** (`aria-expanded`)
     quand le férié l'est ; quand un **autre** membre est ouvert depuis sa
     carte (le week-end), elle porte le même trait d'encre sans se dire
     ouverte — l'activer ouvre le férié, ce qu'elle annonce (review du
     29 novembre 2026). Le trait d'encre d'une barre ouverte ne s'affichait
     d'ailleurs jamais : la feuille visait `aria-pressed`.
   - **La liste ne change pas** : une carte par date (§12), donc le pont et le
     week-end s'ouvrent toujours depuis leur carte.
   - Infobulle et nom accessible : les noms des membres, puis le niveau
     (« 8 mai, Week-end du 8 mai · 5 · Exceptionnel »).
2. **Le nom s'il tient, sinon le chiffre du niveau.** La frise connaît sa
   largeur en pixels ; un nom qui ne tient pas dans sa barre n'est plus coupé :
   la barre garde sa longueur et porte **le chiffre de son niveau**. Une barre
   qui écrit son nom (« Noël ») ne montre pas son chiffre : il est dans
   l'infobulle et le nom accessible, comme avant ce lot (règle 2) — **à
   regarder en recette** : « Noël 3 » quand les deux tiennent est possible.
   Le nom écrit figure toujours dans le nom accessible (WCAG 2.5.3 : « Hiver —
   autre zone », même tiret que le nom complet). Une barre de quelques nuits devient une
   **pastille** de 16 px au moins (le minimum d'avant était 13 px) ; une
   pastille élargie ne déborde jamais du bord droit.
3. **Les vacances ont un nom court**, comme la maquette : « Noël », « Hiver »,
   « Printemps » (« Vacances de/d'/du » retiré du nom brut). Il ne s'écrit que
   s'il tient. Mesuré à 1 066 px : « Noël » et « Hiver » tiennent dans deux
   semaines, « Printemps » non → chiffre. Le nom complet reste dans
   l'infobulle et le nom accessible.
4. **Les couloirs se calculent en pixels** : une pastille occupe sa largeur
   dessinée plus 2 px, et c'est elle qui tient le couloir. Mesuré sur le banc
   (mêmes fériés que la production) : **trois couloirs dès 1 000 px**, mai
   compris. C'est décembre qui en demande le plus — vacances, deux
   réveillons, Noël et 1er janvier en quinze jours : à 20 px de pastille, il
   en fallait quatre à 1 066 px, d'où les 16 px.
5. **Le nom des mois** : un mois s'affiche de gauche à droite tant qu'il ne
   chevauche pas le précédent ; un mois **partiel** (premier ou dernier) ne
   s'affiche que si son nom tient dans sa propre largeur **et laisse la place
   au mois suivant** (review du 29 novembre 2026 : un premier mois de 21 à
   26 nuits faisait taire décembre, trois jours par mois). L'année s'écrit sur
   le premier mois affiché, sur le premier mois affiché de chaque année, et sur
   le 13e mois quand il est affiché (il porte le même nom que le premier). Cette
   règle remplace, au téléphone, le « un mois sur deux » de la feuille (§13) :
   la frise en affiche autant qu'il en tient.
6. **Toucher une pastille ouvre son événement**, et sa carte, qui porte le nom
   en clair, défile à l'écran (geste d'avant, §13). Au survol : l'infobulle.

### 18.2 Inventaire (règle « la forme ne supprime jamais le fond »)

| ce que porte la frise d'avant | devient |
|---|---|
| une barre par date prise en compte | **conservée**, sauf férié + pont + week-end prolongé, regroupés en une barre ; chaque date garde sa carte dans la liste |
| nom écrit dans la barre (coupé) | écrit **s'il tient**, sinon le chiffre du niveau ; le nom complet reste en infobulle et en nom accessible |
| couleur = niveau le plus haut | **conservée** (au groupe : le plus haut de ses membres) |
| chiffre du niveau dans le nom accessible | **conservé**, et désormais **écrit** dans la barre quand le nom n'y tient pas |
| clic → ouvre la carte, filtre remis à « Tous », défilement | **conservé** ; le groupe ouvre le férié |
| une date coupée (« ne plus en tenir compte ») n'a pas de barre | **conservé** |
| année sur le premier mois, janvier, le dernier | **conservé**, sur les mois **affichés** : le premier, le premier de chaque année, le 13e quand il est écrit (au téléphone, « oct. » peut finir la frise sans année) |
| téléphone : un mois sur deux | **remplacé** par la règle de place (18.1, point 5) |

Rien n'est retiré.

### 18.3 Le téléphone

Même module (`shared/yield-evenements-rendu.js`), même règle : à 320 px,
deux semaines de vacances portent leur chiffre, deux mois (l'été) écrivent
encore « Été », et les noms de mois s'espacent d'eux-mêmes
(« déc. 2026 · mars 2027 · juin · août · oct. »). Rien n'est recopié dans la
page. **Limite assumée**, mesurée sur le banc à 320 px : une pastille y couvre
18 jours, donc les dates proches s'empilent — **cinq couloirs en décembre,
quatre en mai**, deux ailleurs. Avant ce lot, la frise du téléphone écrivait
des noms coupés sur des barres de 4 px. **À regarder en recette** : une
pastille fait 16 × 18 px, sous la cible tactile de 24 px (WCAG 2.2, 2.5.8) ;
une zone de toucher élargie sans changer le dessin est possible si le doigt
la manque.

### 18.4 Case performance (règle des lots qui touchent le front)

1. Un écran = un endpoint : **inchangé** (`/api/ecran/evenements`).
2. Donnée non urgente pré-calculée : **sans objet**, aucune donnée nouvelle ;
   la frise range ce que l'appel rend déjà.
3. Cache navigateur : **inchangé** ; la frise se peint depuis le cache comme
   avant, sans état de nuit.
4. `private, no-store` : **inchangé** (vérifié en production le 29 novembre).
5. Fichiers statiques : **inchangé** dans leur mode de service (pages V5 sans
   `?v=`, §13). Leur poids change (compressé gzip -9, mesuré sur les
   fichiers) : `shared/yield-evenements-rendu.js` 18 979 → 21 862 octets,
   `shared/yield-evenements.css` 4 902 → 5 496, `apps/yield/evenements.html`
   13 125 → 14 390 — **+4,7 Ko** au premier chargement.
6. Lecture tronquée à 1000 lignes : **sans objet**, aucune lecture.
7. Budget : **aucun appel ajouté** ; la frise se repeint seule (pas la liste)
   quand **sa** largeur change (`ResizeObserver` sur la frise, à défaut
   `resize`), au plus une fois par 150 ms, et quand une police arrive
   (`loadingdone`). Chaque nom n'est mesuré qu'une fois (cache vidé à
   l'arrivée d'une police). Un test compte les appels de l'écran.
8. Mesure AVANT, production, 29 novembre 2026 21:53, La bulle : **1 appel
   d'écran** (plus `/api/membres`, commun), **17 requêtes** (`Server-Timing`),
   **15,2 Ko transférés** (203 Ko décodés). APRÈS : l'appel n'est pas
   touché (aucun changement serveur) — les trois nombres sont **à mesurer
   sur staging** à la recette, avec les fichiers statiques du point 5.

### 18.5 Recette (Thierry, sur staging puis en production)

1. Ordinateur : la frise n'a plus de nom coupé ; chaque barre porte un nom
   entier ou un chiffre de 1 à 5.
2. En mai : le 1er mai, l'Ascension et le 8 mai sont chacun **une** barre ;
   trois couloirs au plus.
3. Plus de « nov. 2026 » collé à « déc. ».
4. Cliquer la barre du 8 mai : la carte « 8 mai » s'ouvre ; le « Week-end du
   8 mai » reste dans la liste, et s'ouvre depuis sa carte.
5. Téléphone : même frise, noms des mois lisibles, pastilles touchables.

### 18.6 Preuves

`tests/yf-frise-lisible.test.js` (11 tests) ; trois garde-fous d'avant
réécrits à la règle de l'occasion, en gardant ce qu'ils protégeaient :
- le chiffre du niveau dans chaque barre (`tests/yf-ecran-evenements-page.test.js`,
  la classe `yfe-barre--chiffre` admise) ;
- chaque date prise en compte couverte par une barre, et une seule (au lieu
  de « une barre par date ») ;
- le réglage commun des week-ends prolongés, ouvert depuis la carte du
  week-end (`tests/yf-ecran-evenements-gestes.test.js`), puisqu'il n'a plus de
  barre à lui.

Contre-épreuve : les neuf premiers tests rougissent contre `main` (`eebf6e88`). Ceux
qui y rougiraient faute de fonction sont prouvés par mutation, chacune
rougissant sur son assertion :

| mutation | rouge |
|---|---|
| le nom s'écrit toujours, même s'il ne tient pas | 1, 8 |
| aucun regroupement | 2, 3, 4, 5, 9 |
| regroupement sans limite de jours (11 novembre 2026 et 2027 réunis) | 3 |
| la barre ouvre le premier membre au lieu du férié | 2 |
| couleur du premier membre au lieu du plus haut | 2 |
| minimum de 1,2 % au lieu de la pastille | 5 |
| pas de butée au bord droit | 5 |
| mois partiel traité comme un mois plein | 6 |
| année sur le premier mois seulement | 6 |
| la barre ne se dit ouverte que pour l'ancre | 4, 9 |
| un changement de largeur repeint toute la page | 8 |
| pas d'écoute du changement de largeur ; largeur non transmise | 8 |
| chiffre non centré | 7 |
| *après review :* mois partiel qui ne laisse pas la place au suivant | 6 |
| *après review :* `aria-expanded` pour tout membre ; pas de marque du membre ouvert | 4, 9 |
| *après review :* sonde non vidée ; focus non rendu après repeint | 8 |
| *après review :* mesure de la sonde non transmise au rendu | 8, 10 |
| *après review :* règle visant `aria-pressed` | 7 |
| *après review :* « Hiver, autre zone » (virgule) | 11 |

**Review** : une, sans constat de sécurité ; neuf constats, tous corrigés
sans nouvelle review (dont deux défauts : le mois partiel qui faisait taire
le suivant, `aria-expanded` sur un membre). Trace :
docs/recette/reviews-frise-lisible.md.

Suite complète : **9 529 / 9 529**. Horloge décalée (J+60, J+200) : 67/67 sur
les fichiers touchés.

---

## 19. Sous-lot 4d — gérer les événements dans la page (2 décembre 2026, branche `yf-evenements-gerer`)

Partie de `main` `dfa0a4cab5b1c8851cbc755eda2db023c1b2a8f6`. Domaine yield.

### 19.1 Décisions de Thierry — 2 décembre 2026

| # | question | réponse |
|---|---|---|
| 1 | Découpage | **quatre étapes**, chacune avec sa recette (§19.3) |
| 2 | « Supprimer » (absent de la maquette) | **gardé** : au pied de l'événement ouvert, sur les seuls événements déclarés par l'hôte, avec confirmation |
| 3 | La récurrence | **un interrupteur « Revient chaque année »** par événement de l'hôte, et deux sortes d'événements : **date fixe** (comme une date du calendrier) — tant qu'il est activé, l'événement **revient tout seul** l'année suivante, aux mêmes dates ; **date variable** (un festival) — voir 4 ; désactivé, l'événement ne vaut qu'une fois |
| 4 | Date variable | **anticiper le prix sur une large période, et programmer une date à laquelle on aura l'information pour ajuster le prix** (mot de Thierry). Mise en œuvre acceptée : l'occurrence de l'an prochain est saisie sur la **période probable**, son niveau se règle avec l'éditeur existant (« tout l'événement » + un niveau) ; elle porte une **date de rappel** ; ce jour-là, l'hôte resserre l'événement sur ses vraies dates avec « Modifier les dates » |
| 5 | Canal du rappel | **les trois** : notification téléphone (appli installée), alerte sur Aujourd'hui (jusqu'à ce que l'hôte ait agi), e-mail |
| 6 | « Tant qu'il n'a pas d'historique, se comporte comme » | **pas construit : mis en dette** — « on utilisera les données marché, plus comparables ». Un événement neuf part du choix de HôteSmart (`parent_segment` nul) ; la dette est au registre (§19.5) |

### 19.2 Ce que le serveur sait déjà, et ce qui manque

| geste | serveur | étape |
|---|---|---|
| ajouter (nom, dates, récurrence) | `POST /api/yield-evenements` — existe | 1 |
| ne plus appliquer / appliquer à nouveau une date commerciale | `PATCH` `{ segment, actif }` — existe | 1 |
| supprimer un événement déclaré | `DELETE ?id=` — existe | 1 |
| modifier les dates d'un événement déclaré | **n'existe pas** — un writer à écrire, l'identifiant et la clé de l'événement gardés (les réglages par position le suivent) | 2 |
| changer la récurrence d'un événement existant (l'interrupteur) | **n'existe pas** | 2 |
| retour automatique des dates fixes | **n'existe pas** — aujourd'hui une reconduction se CONFIRME (`reconductionsAProposer`) ; le cron créera l'occurrence de l'an prochain | 2 |
| période probable + date de rappel, et le rappel sur trois canaux | **n'existe pas** — une colonne de date sur l'événement, une tâche du cron | 3 |

⚠ **Les droits par origine ne changent pas** (`DROITS`, `lib/yield/calendrier-pilotage.js`) :
un événement **déclaré** se supprime (il ne se « coupe » pas) ; une **date
commerciale** se coupe et se reprend (elle ne se supprime pas) ; un événement
**officiel** (vacances, fériés) ne se coupe ni ne se supprime. La page ne
montre que les gestes permis. Le serveur, lui, refuse tout geste sans
`reglages: write` sur le logement (403) ; et depuis la review de l'étape 1, il
refuse aussi de couper (`actif`) autre chose qu'une date commerciale (400
`actif_reserve_aux_dates_commerciales`). Supprimer ne vise que la table des
événements déclarés, filtrée sur le logement : un officiel n'y est pas.

### 19.3 Les quatre étapes

1. **Ajouter, ne plus appliquer / appliquer à nouveau, supprimer**, dans la
   page, sur le serveur existant. « + Ajouter un événement » ouvre le panneau
   « Nouvel événement » de la maquette au lieu de l'ancienne fenêtre.
   L'interrupteur « Revient chaque année » et « date fixe / date variable »
   sont dans le formulaire (correspondance : désactivé → `ponctuelle` ; date
   fixe → `annuelle_fixe` ; date variable → `annuelle_ajustable`).
2. **Modifier les dates** et **l'interrupteur** sur un événement existant ;
   **retour automatique** des dates fixes par le cron.
3. **Les dates variables** : période probable, date de rappel, rappel sur les
   trois canaux.
4. **L'ancienne fenêtre redirige vers la page**, sur go de Thierry, une fois
   l'inventaire (§7 et §19.4) couvert ; la **dette 138** soldée avant.

### 19.4 Inventaire (complète le §7)

| fonction de l'ancienne fenêtre | devient | étape |
|---|---|---|
| « + Ajouter une période » : nom, première / dernière nuit | **conservé** : panneau « Nouvel événement », nom, du / au | 1 |
| « Revient-elle ? » (trois choix) | **conservé, reformulé** : « Revient chaque année » + « date fixe / date variable » | 1 |
| « Ressemble à » | **retiré, avec raison** : décision 6 de Thierry, dette au registre | 1 |
| brouillon gardé après un refus | **conservé** | 1 |
| menu ⋯ « Ne plus en tenir compte / Reprendre en compte » (dates commerciales) | **conservé** au pied de l'événement ouvert : « Ne pas appliquer à ce logement » / « Appliquer à ce logement » (mots de la maquette) | 1 |
| menu ⋯ « Supprimer », avec confirmation | **conservé** (décision 2) | 1 |
| **« Revient l'an prochain ? »** — les reconductions à confirmer, dates proposées (absent du §7, ajouté ici) | **remplacé** : date fixe → retour automatique (étape 2) ; date variable → période probable et rappel (étape 3). L'ancienne fenêtre les garde jusqu'à l'étape 4 | 2 et 3 |
| l'horizon du calendrier scolaire | **déjà dans la page** (4a, `vacances_incertaines_apres`) | — |

### 19.5 Dettes

- **Dette 170 — « se comporte comme » n'est pas proposé à l'ajout d'un
  événement** (décision 6). L'ancienne fenêtre le proposait (« Ressemble à »,
  cinq modèles du moteur) ; la page ne le propose pas. Quand l'ancienne
  fenêtre redirigera (étape 4), un hôte ne pourra plus le choisir : un
  événement sans historique partira du choix de HôteSmart. Thierry : les
  données du marché, plus comparables, prendront le relais.
- **Dette 138** (une panne de calcul fait perdre la liste) : à solder avant
  l'étape 4.
- **Dette 143** (niveaux calculés à l'ouverture, autour d'une seconde) :
  inchangée par 4d.

### 19.6 PERFORMANCE (case obligatoire) — étape 1

1. Un écran = un endpoint : **inchangé**, `GET /api/ecran/evenements` porte
   en plus les limites de saisie (constantes, aucune requête). Les gestes
   passent par l'endpoint d'écriture existant.
2. Non urgent = résumé : **sans objet**, aucune donnée nouvelle.
3. Cache navigateur : **inchangé** ; après un geste, l'écran est **relu au
   serveur**, jamais servi depuis le cache.
4. `private, no-store` : **inchangé** (`/api/yield-evenements` le pose déjà).
5. Fichiers statiques versionnés : **inchangé**.
6. Lecture tronquée : **sans objet**.
7. Budget : **un appel de plus par geste, aucun au chargement** ; le test qui
   compte les appels de l'écran reste à un.
8. Avant / après : **0 appel, 0 requête de plus au chargement** ; quelques
   centaines d'octets de constantes.

### 19.7 Téléphone

Le panneau « Nouvel événement » passe sur une colonne ; les gestes du pied de
l'événement ouvert restent atteignables au pouce (44 px).

### 19.8 Réalisé — étape 1 (2 décembre 2026)

**Ce qui change dans la page** (`apps/yield/evenements.html`, rendu dans
`shared/yield-evenements-rendu.js`) :
- « + Ajouter un événement » est un **bouton** de la page ; il ouvre le panneau
  « Nouvel événement » (nom, première et dernière nuit, « Revient chaque année »,
  et, s'il est coché, « Ses dates : les mêmes chaque année / elles changent
  chaque année »). Le bouton ne paraît que pour qui peut régler **maintenant**
  (`peutRegler` : droits du serveur, réponse fraîche, pas de changement de
  logement) — plus seulement `droits_ecriture` : un écran du cache ne l'a pas.
- L'ajout envoie `POST /api/yield-evenements` `{ bien, nom, debut, fin,
  recurrence }`, sans compte ni « ressemble à » ; le brouillon **survit à un
  refus** et se vide après un ajout réussi ou sur « Annuler » ; l'écran est
  **relu**, l'événement créé s'**ouvre** (ou l'annonce dit qu'il est hors des
  mois affichés). Un autre logement oublie le brouillon.
- Au pied de l'événement ouvert, selon son origine (`DROITS`) : une date
  commerciale → « Ne pas appliquer à ce logement » (confirmation, puis
  `PATCH { segment, actif: false }`) ou « Appliquer à ce logement » (sans
  confirmation) ; un événement déclaré → « Supprimer » (confirmation, puis
  `DELETE ?bien=…&id=…`, l'événement sort de la liste et l'annonce le dit) ; un
  officiel → rien.
- `GET /api/ecran/evenements` rend `limites` (`nom_max`, `duree_max_jours`),
  lues du writer.

**Ce que l'ancienne fenêtre garde jusqu'à l'étape 4** : tout, dont « Ressemble
à » et les reconductions ; la page n'y mène plus, la Prédiction de prix si.

**Performance** (§19.6) : au chargement, **0 appel et 0 requête de plus** —
`limites` sont deux constantes ; `tests/budget-ecran.test.js` reste vert.

**Preuves.**
- `tests/yf-evenements-gerer.test.js` (13 tests). Contre-épreuve sur `main`
  (`dfa0a4ca`, `git archive`) : **12 rouges**, chacun pour sa raison (pas de
  panneau, pas de pied, pas de limites, bouton visible sur l'écran du cache).
  Le 13e garde une absence (aucun geste sur un officiel, aucun pour un lecteur)
  et ne peut pas rougir contre `main` : il est prouvé par mutation.
- Mutations, chacune rouge : « couper » offert à tout événement ; pied sans
  droit d'écrire ; « supprimer » offert à tout événement ; interrupteur ignoré
  (toujours « une seule fois ») ; ordre des dates non contrôlé. Témoin vert.
- Gardes réécrits : `tests/yf-evenements-lien.test.js` (le bouton n'est plus
  un lien ; un changement de logement ferme le panneau et oublie le
  brouillon ; l'ancienne fenêtre reste atteignable par la Prédiction de prix
  seule) et `tests/prix-hote.test.js` ; le banc
  (`tests/outils/banc-evenements.js`) accepte une adresse d'écriture avec ses
  paramètres (le `DELETE`).
- Suite complète : **9 890 / 9 890**. Horloge décalée (J+60, J+200) : 32/32
  sur les fichiers touchés.

**Recette (Thierry, sur staging, ordinateur et téléphone)** :
1. « + Ajouter un événement » ouvre le panneau ; créer « Festival de test »,
   « Revient chaque année », « elles changent chaque année » : il apparaît dans
   la liste, ouvert, avec « est ajouté ».
2. Laisser le nom vide puis créer : le panneau le dit, rien n'est perdu.
3. Ouvrir la Saint-Valentin : « Ne pas appliquer à ce logement », confirmer ;
   puis « Appliquer à ce logement ».
4. Ouvrir « Festival de test » : « Supprimer », confirmer ; il sort de la liste.

**Review de l'étape 1** (`dfa0a4cab5b1c8851cbc755eda2db023c1b2a8f6..05e44360a5ec245505ae6b30d79e4cd22c775d20`,
arbre `/home/claude/hotesmart-4d`) : **aucun constat de sécurité** ; trois « à
corriger » et huit mineurs, tous corrigés sans nouvelle review — trace :
`docs/recette/reviews-yf-evenements-gerer.md`. Ce que les correctifs ajoutent :
- une date commerciale qui perd son samedi rattaché en étant coupée reste
  ouverte (retrouvée par sa clé), avec son message et le focus ;
- le brouillon s'oublie dès qu'un autre logement est choisi (et sur un 404) ;
- un geste qui revient pendant un changement de logement ne dit rien sur le
  nouveau (`memeLogement`) ; une relecture ratée après un ajout le dit ;
- « déjà supprimé » seulement sur `evenement_introuvable` ; une saisie qui en
  cache une autre du même nom, toute proche, dit ce qui reste ; un ajout sans
  réponse ou en doublon relit l'écran ;
- une seule confirmation à la fois (pied, niveau, crans d'avant) ; le focus
  suit le succès ou l'échec ; champ fautif en `aria-invalid`, confirmation
  reliée à son avertissement ; l'annonce n'est plus jamais `hidden` ;
- **serveur** : `PATCH` refuse `actif` hors des dates commerciales
  (`api/yield-evenements.js`, test dans `tests/yf-reglages-position.test.js`).

Tests : `tests/yf-evenements-gerer.test.js` passe à **21** ; contre-épreuve sur
`05e44360` : **8 rouges** sur les tests ajoutés ou changés, plus le test
serveur ; le test « l'ajout part sur le logement choisi » (protection reprise
de l'ancien test du lien) est prouvé par mutation. Suite complète :
**9 899 / 9 899** ; horloge décalée (J+60, J+200) : 90/90 sur les fichiers
touchés.

## 19.9 Étape 2 — modifier les dates, l'interrupteur, le retour automatique (7 décembre 2026, branche `yf-evenements-etape2`)

### 19.9.1 Décisions de Thierry — 7 décembre 2026

| # | question | réponse |
|---|---|---|
| 7 | Quand l'édition de l'an prochain d'un événement à date fixe apparaît-elle ? | **dès qu'elle entre dans les 12 prochains mois** — la fenêtre de la page et de la Prédiction de prix |
| 8 | L'hôte coupe « Revient chaque année » alors que l'édition suivante a déjà été créée toute seule | **elle est retirée**, et la confirmation le dit ; les éditions passées restent |
| 9 | L'hôte modifie les dates d'une édition alors que la suivante existe déjà | **la suivante suit** si elle a été créée toute seule (mêmes jours, l'année d'après) ; une édition saisie ou retouchée par l'hôte ne bouge pas |
| 10 | L'hôte supprime l'édition à venir d'un événement à date fixe (le cron la recréait le lendemain — constat 2 de la review) | **supprimer arrête le retour** : la série passe à « une seule fois », et l'avertissement le dit |

⚠ **Ce que la décision 3 du 2 décembre remplace.** Le writer portait depuis le
13 septembre 2026 l'arbitrage « aucune reconduction silencieuse » : une
reconduction se proposait, l'hôte la confirmait. Pour un événement **à date
fixe** avec « Revient chaque année », c'est désormais l'inverse : il revient
seul. Le reste ne change pas — un événement à date variable ne revient pas seul
(étape 3 : période probable et rappel), un événement « une seule fois » non plus.

### 19.9.2 Ce qui se construit

**Une colonne** — `yield_events.reconduit_auto boolean not null default false`
(migration `2026-12-07-yield-evenements-retour-auto`) : l'édition a été créée
par le retour automatique. Elle repasse à `false` dès que l'hôte touche ses
dates : c'est ce qui distingue, pour la décision 9, une édition qui suit d'une
édition que l'hôte a fixée lui-même.

**Le writer** (`lib/yield/evenements.js`, seul writer de `yield_events`) :
- `prochaineEditionFixe(serie, aujourdHui)` — **pur**. La dernière édition de la
  série décide : si elle n'est pas à date fixe, rien. Sinon, les mêmes jours
  l'année suivante (la durée se conserve, comme à la reconduction proposée),
  **en sautant les années révolues** — une édition dont la dernière nuit est
  passée n'a plus d'intérêt —, et seulement si elle commence **au plus tard le
  même jour un an plus tard** (décision 7 : douze mois de calendrier, la borne
  de la page — 365 jours laissaient dehors, en année bissextile, l'édition du
  jour anniversaire). Un 29 février se reporte à la prochaine année qui en a
  un, jamais au 1er mars.
- `faireRevenirLaSerie(...)` — crée cette édition (`reconduit_auto = true`,
  `reconduit_de` = la dernière), par `creerEvenement`, donc avec ses contrôles.
  Un doublon (deux passages concurrents) n'est pas une erreur : l'édition est là.
- `modifierDates({ id, debut, fin })` — les mêmes contrôles qu'à la création ;
  refus si les nouvelles dates **chevauchent une autre édition** du même
  événement ; l'identifiant et le nom restent, donc la clé de segment et les
  réglages par position suivent. L'édition modifiée devient « fixée par
  l'hôte » (`reconduit_auto = false`). **Décision 9** : sur un événement à date
  fixe, la **chaîne des éditions créées toutes seules qui suit** celle-ci
  reprend les nouveaux jours, au même écart d'années — **jusqu'à la première
  édition de l'hôte** (au-delà, une édition revenue seule descend de celle-là,
  pas de celle qu'on modifie), et **jamais une édition déjà commencée** (ses prix
  vivent déjà ; la chaîne s'arrête là). Celle qui n'a pas de date l'année visée
  (29 février) ne bouge pas. La réponse dit ce qui suit et ce qui ne suit pas.
- `changerRecurrence({ id, recurrence, confirme })` — l'interrupteur vaut pour
  **l'événement**, pas pour une édition : la récurrence est posée sur **toutes**
  ses éditions. **Décision 8** : en coupant (ou en passant à « date variable »,
  qui ne revient pas seule), les éditions **créées toutes seules et pas encore
  commencées** sont retirées, **celle qu'on règle comprise** — l'écran ne
  montrant que les 12 prochains mois, c'est en général depuis elle que l'hôte
  coupe ; une édition en cours ne l'est jamais. Ce retrait se **confirme** : sans `confirme.retirees`
  égal au nombre calculé au moment du clic, le serveur répond 409 avec la liste.
  En rallumant « date fixe », l'édition suivante est créée **tout de suite** si
  elle tombe dans les 12 mois, sans attendre le cron — **de même à la création**
  d'un événement à date fixe (`POST`, réponse `revenue`).
- `supprimerEvenement({ id, aujourdHui })` — **décision 10** : supprimer une
  édition **pas encore finie** d'un événement à date fixe passe d'abord toute la
  série à « une seule fois », puis supprime (dans cet ordre : un échec entre les
  deux ne laisse rien revenir). La réponse porte `retour_arrete`. Supprimer une
  édition finie — une correction de l'historique — ne touche pas au retour.

**L'endpoint** — `PATCH /api/yield-evenements` avec `id` : `{ id, debut, fin }`
ou `{ id, recurrence }`. `segment` et `id` ensemble sont refusés (400) : deux
ressources, une par geste. Mêmes gardes que les autres écritures
(`reglages: write` sur le logement, 403 sinon) ; le logement et le compte ne
viennent jamais du corps. Codes : `evenement_introuvable` (404),
`chevauche_une_autre_edition`, `evenement_en_double`, `periode_trop_longue`,
`periode invalide` (400), `a_confirmer` (409, avec `retirees`).

**Le cron** — tâche `retour_evenements`, **une fois par jour (heure de
Paris)**, avant le pilote YieldFlow pour que l'édition créée soit tarifée dans
le même passage. Une lecture de `yield_events` paginée par curseur (règle 6),
les biens archivés écartés, puis, pour chaque série due, **la série relue
juste avant d'écrire** (un geste de l'hôte entre la lecture et l'écriture ne
doit pas être défait) et `faireRevenirLaSerie`. Les séries d'avant ce lot sont
concernées aussi : c'est la décision 3.

**L'écran** — chaque événement déclaré porte en plus sa récurrence, sa marque
`reconduit_auto` et les dates de **sa** ligne (l'occurrence affichée peut en
fusionner deux, ou être coupée au bord de la fenêtre). Au pied de l'événement
ouvert : « Modifier les dates » (du / au, pré-remplis, Enregistrer / Annuler)
et l'interrupteur « Revient chaque année » avec « Ses dates : les mêmes chaque
année / elles changent chaque année ». **Allumer demande d'abord la sorte** :
rien ne part tant qu'elle n'est pas choisie (sinon « date fixe » d'office créait
une édition qu'il fallait ensuite retirer). Une édition créée toute seule le
dit (« revenu tout seul »). Après chaque geste, l'écran est **relu** — aussi
après une panne ou sans réponse, puisque l'écriture a pu avoir lieu ;
l'événement reste ouvert, ou l'annonce dit qu'il est sorti de la liste.

### 19.9.3 Inventaire (complète le §19.4)

| fonction | devient |
|---|---|
| reconduction **à date fixe** à confirmer (ancienne fenêtre) | **remplacée** : retour automatique ; l'ancienne fenêtre ne la propose plus, puisque l'édition existe déjà (elle garde le 29 février qu'elle ne sait pas proposer) |
| reconduction **à date variable** à confirmer (ancienne fenêtre) | **inchangée** jusqu'à l'étape 3 |
| corriger les dates d'un événement : supprimer puis recréer (seul moyen jusqu'ici) | **remplacé** : « Modifier les dates » — l'identifiant, le nom et les réglages restent |
| changer la récurrence d'un événement | **nouveau** (n'existait nulle part) |

### 19.9.4 PERFORMANCE (case obligatoire) — étape 2

1. Un écran = un endpoint : **inchangé**. `GET /api/ecran/evenements` porte
   quatre champs de plus par événement déclaré, lus dans la requête qu'il fait
   déjà ; les gestes passent par `PATCH /api/yield-evenements`.
2. Non urgent = résumé : **sans objet** — des réglages de l'hôte, lus tels quels.
3. Cache navigateur : **inchangé** ; aucun geste depuis un écran du cache, et
   l'écran est relu après chaque geste.
4. `private, no-store` : **inchangé**, posé avant le premier refus.
5. Fichiers statiques versionnés : **inchangé**.
6. Lecture tronquée : **le cron lit `yield_events` par curseur**, par pages de
   1000. Le writer lit les éditions d'UN logement (`toutesLesOccurrences`,
   lecture existante).
7. Budget : **aucun appel de plus au chargement** ; un appel par geste (deux
   quand une confirmation de retrait est demandée).
8. Avant / après : mesuré sur le banc de la page, consigné au §19.10.

### 19.9.5 Téléphone

Le formulaire des dates passe sur une colonne, comme le panneau « Nouvel
événement » ; l'interrupteur et ses deux choix gardent des cibles de 44 px.

### 19.9.6 Migration, à appliquer AVANT le merge

Staging puis production, par Thierry, avec son contrôle
(`2026-12-07-controle-yield-evenements-retour-auto.sql`). Sans la colonne, les
**lectures** se replient (le pilote YieldFlow et l'écran ne tombent pas) et le
disent une fois ; les **écritures** de l'étape 2 et la tâche du cron, elles,
échouent — la tâche s'arrête sur un seul message. ⚠ La ligne 2 du contrôle
(« aucune marquée ») n'est vraie qu'à l'application : dès le premier passage du
cron, des éditions sont marquées, et c'est normal.

## 19.10 Réalisé — étape 2 (7 décembre 2026)

**Mesure avant / après** (banc de la page, réponse fabriquée par la vraie
assemblée, deux événements déclarés) : **1 appel → 1 appel** au chargement,
**aucune requête de plus** (la lecture des événements déclarés prend une colonne
de plus), **112 966 → 113 158 octets** (+192, soit environ 96 par événement
déclaré). Un geste : un appel ; deux quand un retrait se confirme.

**Preuves.**
- `tests/yf-evenements-etape2.test.js` (**32 tests** au commit `e56d4334`) : le writer sur une base en
  mémoire qui applique ses filtres et l'index unique (bien, nom, début) ;
  l'endpoint de bout en bout sur cette base ; la tâche du cron, dont la lecture
  par curseur au-delà de 1000 lignes ; l'écran ; la page (banc jsdom) ; la
  migration sur un Postgres embarqué (rejouable, contrôle faux sans elle).
- Contre-épreuve sur `main` (`fd22b553`, `git archive`) : **27 rouges sur 32**.
  Les cinq verts gardent une absence ou un existant : la création de l'hôte
  n'envoie pas la colonne et la lecture se replie sans elle — **prouvés par
  mutation** (chacun rouge seul) ; le 403, l'absence de gestes sur une date
  commerciale, la migration.
- Écart trouvé par le test et corrigé avant le commit : l'horizon de 365 jours
  laissait dehors, en année bissextile, l'édition du jour anniversaire — il est
  devenu « le même jour un an plus tard ».
- `tests/cron-taches.test.js` : `retour_evenements` déclarée, juste avant
  `pilote_yieldflow`.
- Suite complète : **10 376 / 10 376**. Horloge décalée (J+60, J+200) : 99/99 sur
  les fichiers touchés.

**Review de l'étape 2** (`fd22b5537678cfd4ded91c0605c7092b4bc52dc7..e56d4334721cd43453341eafa68bb16d0c5d513c`,
arbre `/home/claude/hotesmart-4d2`) : **aucun constat de sécurité** ; cinq « à
corriger » et six mineurs, tous corrigés sans nouvelle review (règle « une
review par commit ») :
- décision 8 sans effet dans le cas courant (couper depuis l'édition revenue
  seule) → l'édition réglée compte ;
- le cron recréait une édition supprimée → **décision 10 de Thierry** ;
- une édition suivait par-dessus une édition de l'hôte, ou en cours → la chaîne ;
- la recette ne pouvait pas réussir (rien ne revenait à la création, et des
  dates hors des 12 mois) → retour immédiat au `POST`, recette réécrite ;
- un test à dates figées rougissait le 14 juillet 2027 → dates relatives ;
- mineurs : test du curseur qui passait pour une mauvaise raison, test de page
  sur un état que le serveur ne produit pas, concurrence cron / geste (série
  relue), écran non relu après une panne, allumage qui appliquait « date fixe »
  d'office, documentation.

Preuves des correctifs : `tests/yf-evenements-etape2.test.js` passe à **42** ;
contre-épreuve sur `e56d4334` (`git archive`) : **10 rouges**, un par correctif
de comportement. Le test du curseur, renforcé (une série tout entière en seconde
page doit revenir), est **prouvé par mutation** (lecture d'une seule page :
rouge) — la relecture de la série avant d'écrire masquait l'ancienne version.
Les deux tests qui gardent une absence (supprimer une édition finie ne touche
pas au retour ; la confirmation de retrait côté page) passent des deux côtés.
Suite complète : **10 386 / 10 386** ; horloge décalée : J+60 et J+200 109/109
sur les fichiers touchés, J+218 (le seuil relevé par la review) et J+400 42/42.

**Recette (Thierry, sur staging, ordinateur et téléphone)** — après la migration
sur staging. ⚠ L'édition suivante n'apparaît que si elle tombe dans les 12 mois :
les dates ci-dessous sont choisies pour cela.
1. Créer « Fête de test » du **1er au 3 décembre 2026**, « Revient chaque
   année », « les mêmes chaque année » : le message dit que l'édition du 1er au
   3 décembre **2027** est déjà créée ; elle est dans la liste, « revenu tout
   seul » (l'édition 2026, passée, n'est plus affichée).
2. Ouvrir l'édition 2027, « Modifier les dates » : 2 au 4 décembre 2027. Le
   badge « revenu tout seul » disparaît : elle est à vous.
3. Couper « Revient chaque année » sur une série recréée comme au point 1
   (« Fête de test 2 ») : la confirmation nomme l'édition 2027 qui sera
   retirée ; « Annuler » ne change rien ; « Confirmer » la retire, l'annonce le
   dit.
4. Rallumer : la sorte est demandée d'abord ; « les mêmes chaque année » →
   l'édition 2027 revient aussitôt.
5. « Supprimer » cette édition 2027 : l'avertissement dit qu'elle ne reviendra
   plus ; après confirmation, l'annonce le redit.
6. Staging n'a pas de cron : le retour quotidien s'éprouve en lançant la tâche
   à la main (je donne la commande), pas en attendant le lendemain.

## 19.11 Étape 3 — les dates variables : période probable et rappel (8 décembre 2026, branche `yf-evenements-etape3`)

### 19.11.1 Décisions de Thierry — 8 décembre 2026

| # | question | réponse |
|---|---|---|
| 11 | Comment se prépare l'édition de l'an prochain d'un événement à date variable qui revient chaque année ? | mot de Thierry : « **on va mettre le tarif haut sur plusieurs dates en attendant d'avoir la date précise et de descendre les prix** ». Lecture retenue et annoncée : l'édition revient **toute seule**, comme une date fixe, mais sur une **période probable** plus large ; toutes ses nuits sont des nuits de l'événement (le moteur les tarife comme telles) ; quand l'hôte connaît la vraie date, il **resserre** (« Modifier les dates ») et les nuits qui sortent redeviennent ordinaires |
| 12 | Période probable proposée | **sans réponse — hypothèse annoncée** : la place de l'édition précédente dans le mois (« le 2e samedi de juillet », règle de l'ancienne fenêtre, `memePositionAnneeSuivante`), **élargie de 7 jours avant et 7 jours après** ; si cette place n'existe pas l'année visée (un 5e samedi), les mêmes jours du calendrier |
| 13 | Date de rappel proposée | **sans réponse — hypothèse annoncée** : **3 mois avant le début** de la période probable, jamais dans le passé ; l'hôte la change |
| 14 | Ce qui éteint l'alerte d'Aujourd'hui | **sans réponse — hypothèse annoncée** : **modifier les dates**, ou **« Les dates sont les bonnes »** |

⚠ **Ce que la décision 11 change par rapport à l'étape 2.** Une date variable
« ne revenait pas seule » (décision 8 : passer à « date variable » retirait les
éditions créées seules). Elle revient seule désormais, sur une période
probable. Le retrait de la décision 8 suit donc la **sorte** : passer à « date
variable » retire les éditions créées seules **à dates exactes** et crée tout
de suite l'édition probable ; passer à « date fixe » retire les éditions
**probables** créées seules et crée tout de suite l'édition exacte ; couper
retire les deux. Et la **décision 10** (supprimer arrête le retour) vaut aussi
pour une date variable — sans elle, le cron recréerait le lendemain l'édition
probable que l'hôte vient de supprimer.

### 19.11.2 Ce qui se construit

**Trois colonnes** — migration `2026-12-08-yield-evenements-dates-probables` :
- `dates_probables boolean not null default false` — les dates sont une
  période probable, pas encore les vraies ;
- `rappel_le date` — le jour où l'hôte saura ; **obligatoire** quand
  `dates_probables` (contrainte `CHECK`, la règle vit aux deux endroits) ;
- `rappel_envoye_le timestamptz` — la notification et l'e-mail du rappel sont
  partis (une fois).
Plus un index partiel sur `(user_id, rappel_le) where dates_probables` : c'est
la lecture d'Aujourd'hui.

**Le writer** (`lib/yield/evenements.js`, seul writer de `yield_events`) :
- `periodeProbable(derniere, an)` — **pur**. Le centre : la place dans le mois
  de l'édition précédente, l'année `an` (repli : les mêmes jours) ; la durée se
  conserve ; **7 jours de chaque côté**, rabotés si l'ensemble dépassait la
  durée maximale d'un événement (200 jours).
- `rappelParDefaut(debut, aujourdHui)` — **pur** : 3 mois avant `debut` (même
  jour du mois, ramené au dernier jour d'un mois plus court), et au plus tôt
  aujourd'hui.
- `prochaineEditionVariable(serie, aujourdHui)` — **pur**, le pendant de
  `prochaineEditionFixe` : la dernière édition décide ; si elle n'est pas à
  date variable, rien ; **si elle est encore probable, rien** (on n'empile pas
  une probable sur une probable : la suivante se calcule depuis de vraies
  dates) ; sinon la période probable de l'année suivante, en sautant les
  années révolues, **dès que son début entre dans les 12 mois**.
- `faireRevenirLaSerie` — sert les deux sortes. L'édition probable naît
  `reconduit_auto`, `dates_probables`, avec le rappel par défaut.
- `creerEvenement` — accepte `datesProbables` et `rappel` (création par
  l'hôte, décision 4 : « saisie sur la période probable »), **seulement pour
  une date variable**. Le rappel est un jour valide, **pas après la fin** de la
  période ; **laissé vide, il vaut le rappel proposé** (décision 13), calculé
  par le serveur — la page ne recopie pas la règle.
- `modifierDates` — resserrer **éteint** l'état probable
  (`dates_probables = false`) : c'est le geste attendu.
- `confirmerDates({ id })` — « Les dates sont les bonnes » : éteint l'état
  probable ; l'édition devient celle de l'hôte (`reconduit_auto = false`,
  comme après « Modifier les dates »).
- `changerRappel({ id, rappel })` — sur une édition probable seulement ; pas
  dans le passé, pas après la fin ; **remet `rappel_envoye_le` à vide** : une
  nouvelle date est un nouveau rappel.
- `changerRecurrence` — retrait par sorte et création immédiate pour les deux
  sortes (§19.11.1) ; refus tant qu'une période probable non retirée n'est pas
  finie, si l'on quitte la date variable (§19.12.1, M2).
- `supprimerEvenement` — la décision 10 vaut pour les deux sortes.

**L'endpoint** — `PATCH /api/yield-evenements` avec `id` gagne deux gestes :
`{ id, dates_confirmees: true }` et `{ id, rappel }`, toujours un geste par
appel. `POST` accepte `dates_probables: true` et `rappel`. Codes :
`dates_probables_reservees_aux_dates_variables`, `rappel_invalide`,
`rappel_dans_le_passe`, `rappel_apres_la_fin`, `rappel_requis`,
`dates_deja_connues` (400) ; les autres inchangés.

**Le cron** — la tâche `retour_evenements` (une fois par jour de Paris, au
premier passage) fait revenir les **deux sortes** ; les **rappels du jour** ont
leur propre marqueur (`rappels_evenements`) et partent **à partir de 9 h**
(§19.12.1, B2) : éditions `dates_probables` dont `rappel_le` est arrivé, dont
la période **n'est pas finie** et dont le rappel n'est pas parti, biens
archivés écartés, lecture par curseur. Chaque rappel est
**réservé avant l'envoi** (`rappel_envoye_le` posé si et seulement s'il était
vide) — deux passages concurrents n'envoient pas deux fois ; un envoi
entièrement raté rend la réservation, et le lendemain réessaie.

**La notification** — un **seizième événement** au catalogue,
`dates_evenement` (« Dates d'un événement à préciser »), dans un nouveau groupe
**« Prix »** : domaine `reglages` **en écriture** (on ne prévient que ceux qui
peuvent resserrer), pas urgent, notification et e-mail cochés par défaut
(décision 5), SMS décoché. Il passe par `notifier` : heures calmes, file
d'attente, langue de la personne. Il ne va à **aucun contact libre** (hors des
deux listes reprises). Texte : le logement, le nom de l'événement et la période
probable ; le toucher ouvre la page des événements, l'édition ouverte.

**Aujourd'hui** — un bloc `dates_a_preciser` dans l'appel d'écran : les
éditions probables dont le rappel est arrivé, du périmètre de la personne, avec
`reglages` en lecture. Chacune s'affiche dans la zone des alertes : « Dates à
préciser · {logement} », la période probable, et **« Préciser les dates »** qui
ouvre la page des événements sur l'édition. Elle reste **jusqu'à ce que l'hôte
ait agi** (décision 5) — rien à acquitter : c'est l'état de l'événement qui
l'éteint. Le cache de l'écran ne la garde pas (comme les alarmes).

**La page des événements** :
- une édition probable porte le badge « dates probables » ;
- au pied : « Dates probables · rappel le {date} », **« Changer la date de
  rappel »**, **« Les dates sont les bonnes »**, et « Modifier les dates »
  (existant) ;
- le panneau « Nouvel événement », sur « elles changent chaque année » :
  **« Je ne connais pas encore les dates exactes »**, qui révèle « Me le
  rappeler le » (**laissé vide : trois mois avant le début**, le serveur le
  calcule ; le message de l'ajout dit la date retenue) ;
- l'adresse `?bien=…&evenement=…` ouvre l'édition visée (le lien de la
  notification et de l'alerte).

⚠ **Les niveaux posés nuit par nuit suivent la place dans la période.** « Tout
l'événement » pose une ligne par nuit (« le 1er vendredi », « le 2e samedi »…,
§4). Sur une période probable, ces places désignent les nuits **de la période**
— et après le resserrement, celles de l'événement resserré ; une place qui
n'existe plus apparaît en « sans nuit », avec son bouton pour la retirer (§5).
Sans réglage, toutes les nuits de la période sont des nuits de l'événement, au
niveau que le moteur lui donne : c'est le « tarif haut sur plusieurs dates »
de la décision 11.

### 19.11.3 Inventaire (complète le §19.4)

| fonction | devient |
|---|---|
| reconduction **à date variable** à confirmer (ancienne fenêtre, dates « même place dans le mois ») | **remplacée** : l'édition revient seule sur la période probable centrée sur cette même place ; l'ancienne fenêtre ne la propose plus, puisque l'édition existe (elle garde le cas qu'elle ne sait pas proposer, jusqu'à l'étape 4) |
| savoir quand préciser les dates d'un festival | **nouveau** : date de rappel, notification, e-mail, alerte sur Aujourd'hui |

### 19.11.4 PERFORMANCE (case obligatoire) — étape 3

1. Un écran = un endpoint : **inchangé** pour les deux écrans. La page des
   événements reçoit deux champs de plus par événement déclaré, dans la lecture
   qu'elle fait déjà ; Aujourd'hui **une lecture Supabase de plus, en
   parallèle** des autres (index partiel, plafond de 25 lignes annoncé s'il est
   atteint).
2. Non urgent = résumé : **sans objet** — un état de l'événement, lu tel quel.
3. Cache navigateur : `dates_a_preciser` **n'est pas écrit** dans le cache
   d'Aujourd'hui (une alerte éteinte ne doit pas réapparaître depuis le cache).
4. `private, no-store` : **inchangé**.
5. Fichiers statiques versionnés : **inchangé**.
6. Lecture tronquée : le cron lit `yield_events` **par curseur** (déjà le cas) ;
   les rappels du jour aussi.
7. Budget : **aucun appel HTTP de plus** au chargement d'aucun écran ; un appel
   par geste.
8. Avant / après : mesuré, consigné au §19.12.

### 19.11.5 Téléphone

Le pied d'une édition probable empile ses gestes sur une colonne (cibles de
44 px), comme celui de l'étape 2 ; l'alerte d'Aujourd'hui reprend la carte
des alarmes, déjà mise en page pour le téléphone.

### 19.11.6 Migration, à appliquer AVANT le merge

Staging puis production, par Thierry, avec son contrôle
(`2026-12-08-controle-yield-evenements-dates-probables.sql`). Sans les
colonnes, les **lectures** se replient, comme à l'étape 2 (le pilote et les
écrans ne tombent pas) ; les écritures de l'étape 3 et la partie « date
variable » de la tâche du cron échouent, et le disent.

## 19.12 Réalisé — étape 3 (8 décembre 2026)

**Ce qui est livré** : tout le §19.11.2. Fichiers : migration et contrôle
`2026-12-08-*`, `lib/yield/evenements.js` (période probable, rappel, retour des
deux sortes, `confirmerDates`, `changerRappel`, retrait par sorte, décision 10
étendue, repli de lecture à trois crans), `lib/yield/retour-evenements.js`
(retour des deux sortes, puis `envoyerLesRappels`), `api/yield-evenements.js`
(`POST` avec `dates_probables` / `rappel`, `PATCH` `{ id, dates_confirmees }` et
`{ id, rappel }`), `lib/notifications/catalogue.js` et `textes.js` (événement
**p**, groupe « Prix »), `lib/yield/ecran-evenements.js`,
`api/ecran/aujourdhui.js` (bloc `dates_a_preciser`), `shared/cache-ecran.js`,
`pages/aujourdhui.html`, `apps/yield/evenements.html`,
`shared/yield-evenements-rendu.js`, `shared/yield-evenements.css`, i18n fr/en/es.

**Deux tests de l'étape 2 changent, et c'est la décision 11** :
« passer à date variable retire » devient « changer de sorte retire l'édition
de l'AUTRE sorte, et crée la sienne tout de suite » ; « le cron fait revenir
les dates fixes » constate désormais que la date variable revient aussi, sur
une période probable.

**Mesure avant / après** (banc de `tests/ecran-aujourdhui-isolation.test.js`,
titulaire, `main` contre la branche) :

| écran | appels HTTP | requêtes Supabase | octets de la réponse |
|---|---|---|---|
| Aujourd'hui, rien à préciser | 1 → 1 | 16 → **17** | 1 079 → 1 101 |
| Aujourd'hui, une date à préciser | 1 → 1 | 16 → **18** (la lecture des biens vivants, seulement s'il y a une ligne) | 1 079 → 1 369 |
| Événements | 1 → 1 | inchangé (deux champs de plus dans la lecture existante) | + ~40 octets par événement déclaré |

**Preuves** — `tests/yf-evenements-etape3.test.js` (31 tests : règles pures,
writer sur base en mémoire, tâche du cron, endpoint, texte, écran, page,
carte d'Aujourd'hui) ; `tests/ecran-aujourdhui-isolation.test.js` (+2 tests,
`reglages` refusé n'interroge pas `yield_events`, colonne `uuid` déclarée au
banc). Suite complète **10 561 / 10 561** ; horloge décalée J+30, J+60, J+120,
J+200, J+400 : 223/223 sur les fichiers touchés. **Contre-épreuve** (`git
archive` de `main`, hors de l'arbre) : 30 des 31 tests neufs rougissent — le
31ᵉ (403 sans droit d'écrire) tient par la garde existante, ce qui est son
objet. **Mutations**, chacune rougit : la règle « jamais une probable sur une
probable », la réservation avant envoi, la remise à vide du rappel changé,
l'écart des biens archivés sur Aujourd'hui, l'extinction au resserrement, la
décision 10 étendue, la reddition sur échec, le cache, le droit `reglages`.

**Recette (Thierry, sur staging, ordinateur et téléphone)** — après la
migration sur staging. Staging n'a pas de cron : la notification et l'e-mail
s'éprouvent par l'essai de `/settings` (Notifications, ligne « Dates d'un
événement à préciser »), et le vrai rappel en production.
1. Événements de La bulle : « + Ajouter », « Festival test », du 3 au
   18 juillet 2027, « Revient chaque année », « Elles changent chaque année » :
   la case « Je ne connais pas encore les dates exactes » apparaît (elle
   n'apparaît pas pour « les mêmes chaque année »). La cocher, « Me le
   rappeler le » : **aujourd'hui**. Créer : le message dit « Ses dates sont
   une période probable : rappel le … ».
2. L'événement porte le badge « dates probables » ; ouvert, le pied dit
   « Dates probables … Rappel le … » avec « Les dates sont les bonnes » et
   « Changer la date de rappel ».
3. Aujourd'hui : la carte « Dates à préciser · La bulle », sans bouton
   « J'ai vu » ; « Préciser les dates » ouvre la page sur l'événement.
4. « Changer la date de rappel » : une date passée est refusée et reste dans le
   champ ; une date à venir est enregistrée — la carte quitte Aujourd'hui.
5. Remettre le rappel à aujourd'hui, puis « Modifier les dates » : 10 au
   11 juillet. Le message dit que l'alerte est éteinte ; Aujourd'hui ne montre
   plus la carte.
6. `/settings` → Notifications : la ligne « Dates d'un événement à préciser »
   (groupe « Prix ») ; son essai arrive en notification et en e-mail.
7. Téléphone : le pied et le formulaire du rappel passent sur une colonne,
   cibles de 44 px.

### 19.12.1 Review de l'étape 3 — corrigée (8 décembre 2026)

Review indépendante — arbre `/home/claude/hotesmart-4d3`, branche
`yf-evenements-etape3`, plage
`a4a8b15df70bd8325af9ea449ff9a9f68ae3ea1e..99301593aa02f0e521075497790cf0cd29ea5d26`
(28 fichiers) ; correctifs en `8c5432694b8e8127d1c38acddda740a37b9586c5`,
mergés dans `staging` en `f9e2be457b224af616d80ec4774f77e2471a48a7`.
**Aucun constat de sécurité**
(fuite, garde, destinataires vérifiés avec le vrai point d'envoi). Deux
bloquants et six mineurs, corrigés sans nouvelle review (règle « une review
par commit ») :

| # | constat | correctif |
|---|---|---|
| B1 | une période probable **jamais resserrée** gardait son alerte à vie, menait à une page vide, et **arrêtait la série pour toujours** | Aujourd'hui et les rappels bornés à `date_fin ≥ aujourd'hui` ; `prochaineEditionVariable` part de la **dernière édition aux vraies dates** — une probable finie ne bloque plus et ne sert jamais de source ; aucune période sur une édition existante |
| B2 | le rappel sonnait **vers minuit** (la tâche tourne au premier passage du jour, et personne n'a d'heures calmes par défaut) | les rappels ont **leur propre marqueur** (`rappels_evenements`) et attendent **9 h** (Paris), l'heure des relances ménage ; le retour reste au premier passage, avant le pilote |
| M1 | l'ancienne fenêtre proposait une reconduction calculée sur une période probable | `reconductionsAProposer` saute une série dont la dernière édition est probable |
| M2 | changer de sorte laissait une période probable devenir une date fixe | `prochaineEditionFixe` ne part jamais d'une probable ; l'interrupteur vers « fixe » ou « une seule fois » est **refusé** (`dates_probables_a_preciser`) tant qu'une période probable non retirée n'est pas finie — on la resserre ou la confirme d'abord |
| M3 | `ok: false` lu comme « rien n'est parti » ; reddition non vérifiée | « parti » = quelque chose est parti, en file, ou décoché par choix ; une reddition ratée se compte `perdus` et se dit |
| M4 | sans la migration, les dates **fixes** ne revenaient plus non plus | seules les séries variables attendent, dit une fois |
| M5 | l'alerte exigeait `reglages`, la page `reservations` | l'alerte exige les **deux** ; un membre en lecture lit « Voir l'événement » |
| M6 | période probable déjà passée : refus sur un champ laissé vide | refus `dates_probables_periode_passee`, sur les dates |

Tests ajoutés pour chacun (`tests/yf-evenements-etape3.test.js` §8, dont le
**vrai** `notifier` traversé : titulaire et membre `reglages: write` prévenus,
jamais le lecteur), fixture d'Aujourd'hui rendue **relative**. Contre-épreuve
sur `99301593` : les tests des constats rougissent ; T1 et T2, qui gardent un
comportement déjà juste, rougissent sous mutation (`propertyId: body.bien`,
événement **p** sans écriture). Recette inchangée, sauf : le rappel de
l'étape 1 de la recette arrive à 9 h en production, pas tout de suite.

## 19.13 Étape 4 — la liste survit au calcul, et l'ancienne fenêtre mène à la page (9 décembre 2026, branche `yf-evenements-etape4`)

Partie de `main` `747f7e3be0b097e07705ecce94ad122ef1a1c8ea` (l'étape 3 en
production). Dernière étape de 4d.

### 19.13.1 Ce qui est décidé

- **Dette 138, échéance écrite au registre** : « au plus tard avant la
  redirection de l'ancienne pop-up ». Elle est soldée dans le même lot que la
  redirection, et avant elle dans la branche.
- **La redirection** : décidée avec le découpage de 4d (§19, étape 4). Le
  bouton « Quand vos prix bougent » de la Prédiction de prix mène à la page ;
  une adresse gardée en favori (`/apps/yield/prix?evenements=1`) aussi. La mise
  en production attend le go de Thierry.
- **« Se comporte comme » disparaît avec la fenêtre** (décision 6, §19.1 ;
  dette 170) : l'ancienne fenêtre était le dernier endroit où l'hôte pouvait le
  choisir. Un événement déclaré garde son `parent_segment` s'il en a un ; un
  nouveau part du choix de HôteSmart.

### 19.13.2 Ce qui se construit

**Dette 138 — la liste ne dépend plus du calcul.**

- `lireLesEvenementsDuBien(supabase, bien, debut, fin)`
  (`lib/yield/contexte-du-bien.js`) : la lecture des vacances, des événements
  déclarés, des dates commerciales et des réglages, **sortie** de
  `preparerContexte`, qui l'appelle. Une seule lecture, un seul endroit : le
  moteur et l'écran dégradé lisent la même matière.
- `assemblerSansCalcul(supabase, bien, { aujourdHui })`
  (`lib/yield/ecran-evenements.js`) : **la même forme** que
  `assemblerEcranEvenements`, sans grille ni prix. Les événements, les réglages
  de l'hôte (des faits, pas des calculs), chaque nuit avec
  `non_calculable: ['calcul_impossible']`, et `calcul_indisponible`. Les années
  passées (4b) se taisent : elles lisent les réservations, que le calcul n'a pas
  pu lire.
- `GET /api/ecran/evenements` : si l'assemblée complète tombe, il rend la liste
  dégradée en **200, sans `calcule_a`** (rien n'a été calculé). Si la lecture
  des événements tombe aussi, il rend le motif seul, comme avant. Le message de
  la base ne sort jamais.
- La page : une alerte, « Les niveaux et les prix n'ont pas pu être calculés :
  vos événements s'affichent sans eux » (fr, en, es), la légende dit le motif
  par la table du moteur (`DRAPEAUX_ECRAN.calcul_impossible`), et **la réponse
  ne se met pas en cache** — elle efface le cache, pour que la visite suivante
  relise au lieu de repeindre la panne.

**La redirection, et le retrait de la fenêtre.**

- `apps/yield/prix.html` : le bouton devient un **lien**
  `/apps/yield/evenements`, qui suit le logement choisi (`?bien=` si c'est un
  identifiant, rien sinon) ; `?evenements=1` fait `location.replace` vers la
  page. La fenêtre est retirée : CSS, balisage, script, et les deux imports
  qu'elle seule utilisait (−777 lignes).
- `shared/yield-niveau-periode.js` est **retiré** : plus aucune page ne
  l'importait (la pastille et la borne des flèches de la fenêtre).
- `GET /api/yield-evenements` **reste** : la colonne « Prix de départ » de la
  Prédiction de prix lit son `calendrier`. Sa réponse garde des champs que seule
  la fenêtre lisait (`reconductions`, `parents`, `dates_commerciales`…) ;
  l'alléger est un geste à part, sans urgence (la réponse n'est lue qu'une
  fois par logement et gardée en mémoire).

### 19.13.3 Inventaire — clôture du §7 et du §19.4

Chaque fonction de l'ancienne fenêtre, et où elle vit désormais.

| fonction de l'ancienne fenêtre | devient |
|---|---|
| frise 13 mois, couleur = niveau | la frise de la page (4a) |
| une ligne par période, niveau par jour | la liste et le calendrier ouvert (4a) |
| ▲ / ▼ un cran | **retirés** (Q6) ; les crans d'avant montrés et retirables (4a) |
| « remettre en automatique » | conservé (4a) |
| « chaque année » | conservé (4a) |
| « ne plus en tenir compte / reprendre » | conservé (4d, étape 1) |
| « Supprimer » un événement déclaré | conservé (4d, étape 1) |
| « + Ajouter une période », brouillon gardé après un refus | « Ajouter un événement » (4d, étape 1) |
| récurrence (une fois / chaque année / date variable) | le panneau d'ajout (4d, étapes 1 à 3) |
| reconductions proposées | **sans objet** : l'édition revient d'elle-même (décision 11, étape 2) |
| « ressemble à » (`parent_segment`) | **retiré** avec la fenêtre (décision 6, dette 170) |
| lecture seule sans `reglages: write` | conservée, garde serveur en 403 (4a) |
| `null` dit pourquoi | conservé, par la table du moteur (4a) |
| libellés des fériés par la table | conservés (4a) |
| horizon du calendrier scolaire dit | conservé (`vacances_incertaines_apres`, 4a) |

### 19.13.4 Les garde-fous de la fenêtre — où ils sont passés

Vingt-sept tests de rendu de `tests/yf-ecran-periodes.test.js` sont partis
avec la fenêtre ; cinq tests serveur et moteur restent dans ce fichier. Les
deux tests de `tests/prix-hote.test.js` et celui de
`tests/yf-evenements-lien.test.js` qui gardaient « ce qui reste de la
pop-up » gardent maintenant **la porte** : le lien, le logement qu'il
emporte, la redirection, et l'absence de tout reste de la fenêtre. Les
assertions de la pop-up dans `tests/dettes-159-160.test.js` (période coupée)
et `tests/palette-bleue-prediction.test.js` (bande « automatique ») sont
retargetées ou retirées, chacune avec sa raison en commentaire.

| garde-fou retiré | tenu désormais par |
|---|---|
| douze mois, sans bornes, en un appel | page : « UN appel au chargement » |
| plus de navigation par mois ; `moisLong` | **sans objet** (pas de mois affiché seul) |
| treize mois quand la fenêtre en touche treize | rendu : `moisDeLaFenetre` |
| aucun mot du moteur ; les mots de remplacement | page : règle 2 (« 3 · Haut ») et motifs par la table |
| un seul code couleur, le niveau ; couleurs réservées | page : règle 1, et « aucun hexa » (règles V5) |
| dates en toutes lettres | rendu : `periodeLisible` |
| « chaque année », jamais sur une ligne automatique | gestes : « chaque année » |
| fériés par la table | page : « la table des fériés » |
| case d'un mois sans période | **sans objet** |
| week-end prolongé, nom réel, une fois | assemblée : « un NOM retrouvé à sa source » |
| droits lus du serveur ; lecture seule | gestes : « masquage + garde » ; gérer : « sans droit d'écriture » |
| « remettre en automatique » seulement si réglé | gestes : « rien à remettre en automatique = aucun appel » |
| flèches bornées, mesure au-delà de ±2, pas de flèches sur coupée ni sur « Automatique » | **sans objet** (Q6) |
| « remettre en automatique » vise la clé ; réglage partagé dit | gestes : crans d'avant (Q6) ; assemblée : crans partagés |
| formulaire derrière un bouton ; un refus ne perd rien | gérer : ajout, brouillon |
| aucune période perdue aux deux bouts | assemblée : **transposé**, avec et sans calcul |
| la mesure du moteur atteignable | assemblée : crans d'avant MONTRÉS |
| un `null` dit pourquoi | page : motifs par la table |
| le bouton parle du bon écran | prix-hote et lien : la porte |
| au-dessus du bouton ☰ | **sans objet** (page entière) |

### 19.13.5 PERFORMANCE (case obligatoire) — étape 4

1. Un écran = un endpoint : **inchangé**. La liste dégradée ne coûte rien
   quand le calcul marche ; quand il tombe, **une lecture de plus côté
   serveur** (la liste), jamais un appel de plus depuis le navigateur.
2. Non urgent = résumé : **sans objet** (aucun chiffre nouveau).
3. Cache navigateur : une réponse dégradée **n'est pas écrite**, et efface ce
   qui l'était.
4. `private, no-store` : **inchangé**, posé avant le premier refus.
5. Fichiers statiques versionnés : **inchangé**. Un module de moins
   (`shared/yield-niveau-periode.js`, 11 728 octets) et un import de moins
   (`shared/yield-libelles-feries.js`) chargés par la Prédiction de prix.
6. Lecture tronquée : **sans objet** (aucune lecture nouvelle ; la liste
   dégradée réutilise celle du moteur).
7. Budget : la Prédiction de prix ne fait plus le second
   `GET /api/yield-evenements` qu'ouvrait la fenêtre.
8. Avant / après, mesurés au fichier : `apps/yield/prix.html` passe de
   **188 029 à 135 475 octets** (59 029 → 42 055 compressés), et la page
   charge **deux modules de moins**. Appels réseau : la mesure du §8 (5 appels
   `/api` avec la fenêtre ouverte) se refait en recette sur staging, fenêtre
   remplacée par la page.

### 19.13.6 Review de l'étape 4 — corrigée (9 décembre 2026)

Review indépendante — arbre `/home/claude/hotesmart-4d4`, branche
`yf-evenements-etape4`, plage
`747f7e3be0b097e07705ecce94ad122ef1a1c8ea..8fd67135c2ecc4b4a1d379a53e367d97e62da7f6`
(22 fichiers). **Aucun constat de sécurité** : le repli n'arrive qu'après
toutes les gardes, ne lit que le bien validé, et ne sort aucun message de la
base. Corrigé sans nouvelle review, selon la règle.

| # | constat | correctif |
|---|---|---|
| 1 (bloquant) | sans calcul, la liste lisait depuis le 1er du mois : un événement **fini dans les cinq semaines d'avant** rayonne encore dans la fenêtre, et il manquait — ses nuits perdaient leur réglage, sa ligne se disait « ne s'applique nulle part » avec un bouton Retirer. Les doubles de test rendaient toute la fixture quelle que soit la plage, donc rien ne pouvait rougir | `bornesDuContexte` (`lib/yield/contexte-du-bien.js`) calcule les bornes **pour le moteur et pour l'écran sans calcul** : mêmes bornes par construction. Les doubles filtrent par chevauchement, comme la base ; un test pose une Foire finie le 20 octobre qui règle le 14-15 novembre, et compare avec le calcul — il rougit contre la plage d'avant |
| 2 | la légende disait « pas encore assez de nuits vendues » à côté de la panne, et le motif promettait un retour « au prochain chargement » | en panne, la légende se tait (l'alerte dit la panne) ; le motif d'une nuit est réécrit, sans promesse |
| 3 | sans calcul, l'horizon du calendrier scolaire n'était plus dit, alors que l'inventaire le disait conservé | `assemblerSansCalcul` lit la couverture comme l'assemblée complète, **isolée** : sans elle, seule l'alerte se perd |

### 19.13.7 Recette (10 décembre 2026)

**Le pilote à blanc sur staging, `main` contre la branche** (demandé par le chef
de file, `preparerContexte` étant touché). Lancé par Thierry depuis son
ordinateur, dans deux worktrees détachés, `--jour=2026-12-10`, sans `--go` :
`origin/main` `4645049fe024a53f46a13c6046a7567747841812` (aucun fichier du
moteur ni du script ne diffère de la base de la branche) contre
`origin/yf-evenements-etape4` `09a65975f5df1fc8f22b97ccca89196232f9a94c`.
Base `ortyofzzdsthlhqmzsnq` (staging). **Sorties identiques** : 13 lignes de
part et d'autre, même empreinte SHA-256 (`a60ace6c…`).

⚠ **Ce que ce vert prouve, et ce qu'il ne prouve pas.** Staging n'a qu'un bien
piloté (« Recette — Studio Centre », fenêtre de 120 jours), sans historique :
1 nuit ouverte, 0 calculable, grille non fiable, motif `segment_sous_le_seuil`.
Les deux codes s'accordent sur « je ne sais pas tarifer », pas sur un prix. La
parité qui MORD est celle de la veille (§19.13.6 et le message au chef de file
du 9 décembre) : `preparerContexte` des deux versions, base doublée qui
enregistre chaque requête, trois cas — **10 lectures identiques** (tables,
filtres, bornes) et **contexte identique à l'octet** (145 097 octets).

**Un défaut trouvé par le premier rappel réel (étape 3, en prod).** Le rappel
de « Test rappel » (La bulle) est marqué parti le 10 décembre à 9 h 00, et
l'hôte n'a reçu ni notification ni e-mail. La notification était partie vers le
**seul appareil abonné au compte, un iPhone qui n'est pas celui de l'hôte**
(une connexion partagée : un compte membre est la réponse, pas un correctif) ;
l'e-mail n'a pas été reçu (Gmail : aucun « Dates à préciser » hors spam, alors
que les autres alertes du jour sont arrivées). **La cause de l'e-mail n'est pas
connue**, et le système ne pouvait pas la dire : le code ne retenait les erreurs
d'un rappel parti **nulle part** (un `console.log` seul), et `results.errors`
n'aurait de toute façon pas survécu au passage suivant — il finit sur la ligne
`agent-ai` de `cron_logs`, réécrite toutes les 5 minutes.

**Correctif** (`lib/yield/retour-evenements.js`, commits `3ef8bc11` puis
correctifs de sa review) : **chaque rappel dû** se trace sur le marqueur
`rappels_evenements` (colonne `errors`, déjà utilisée ainsi par les marqueurs
d'ouverture et de grille) — une ligne `bilan`, puis une ligne par rappel avec
les comptes par canal et les codes d'erreur, jamais une adresse ni un texte. Le
compte par canal est ce qui parle : un e-mail accepté par Brevo, ou jamais tenté,
ne rend aucune erreur. Un rappel parti avec une erreur se compte `incomplets` ;
un passage qui tombe après avoir pris le jour écrit `echec` ; au-delà de 50
lignes, la coupe se compte. Vidé au passage du lendemain. Une écriture, les
jours où un rappel était dû. Ce qui est parti ne repart pas : sonner deux fois
serait pire. Le prochain rappel réel dira donc quel canal a manqué.

Review de `3ef8bc11` — arbre `/home/claude/hotesmart-4d4`, branche
`yf-evenements-etape4`, plage
`09a65975f5df1fc8f22b97ccca89196232f9a94c..3ef8bc116c4c3f523a7cf934bde2bf6ecf2f41db`.
**Aucun constat de sécurité** (la trace ne porte que des UUID, des comptes et des
codes fixes ; `cron_logs` n'est lisible que par le rôle de service). Corrigé
sans nouvelle review :

| # | constat | correctif |
|---|---|---|
| 1 (bloquant) | la trace ne couvrait que les erreurs : un e-mail accepté par Brevo ou jamais tenté — les causes les plus probables du 10 décembre — laissait « jour sans accroc » | chaque rappel dû se trace (`parti` compris), précédé de la ligne `bilan`, dès qu'un rappel était dû |
| 2 | le diagnostic écrit était faux : la trace n'avait pas « disparu à 9 h 05 », elle n'avait jamais existé | réécrit ici, dans la KB, le code et le test |
| 3 | un passage tombé après avoir pris le jour laissait un marqueur « propre » | `echec` écrit, puis l'erreur relancée |
| 4 | deux passages simultanés : la dernière écriture gagne | accepté et écrit (KB) — rare, sans double envoi |
| 5 | coupe à 50 lignes et `budget_atteint` muets | dans la ligne `bilan` (`tronque`, `budget_atteint`) |
| 6 | passages suivants du même jour, `perdu` et `echec` non testés | testés ; la contre-épreuve rougit contre `09a65975` et contre `3ef8bc11` |

**Ce que le journal de Brevo dit du 10 décembre** (lu le jour même) : les
autres alertes du matin y sont, envoyées et délivrées à l'adresse de l'hôte ;
**aucun « Dates à préciser » vers 9 h**. Or `cron_stats` compte, pour la tâche
`retour_evenements` du passage de 08:00:24Z, **un appel à Brevo et un à
`web.push.apple.com`**. Brevo a donc refusé l'e-mail, ou l'appel a échoué en
route ; le motif n'a été gardé nulle part (`lib/notifications/envoi.js` ne
retient que `email_echec`). Garder le motif de Brevo touche le point d'envoi de
toutes les alertes : **dette 196** (numéro donné par le chef de file), hors de
ce lot.

**Le texte du rappel dit l'année** (décision de Thierry, 10 décembre 2026),
dès que la période n'est pas dans l'année en cours : le rappel réel disait
« du 20/11 au 21/11 » pour novembre 2027. `periodeDatee`
(`lib/notifications/textes.js`), réservée à ce rappel ; le cron passe le jour
de Paris (`donnees.aujourdhui`), l'essai depuis les réglages aussi.

Review de `b0223c7d` (l'année du rappel) — arbre `/home/claude/hotesmart-4d4`,
branche `yf-evenements-etape4`, plage
`9ebfa82789794520f4229bdd9e34c8b1a4c1b81d..b0223c7d2e2ec21e092f1845bf9ab75fa49eb8db`
(5 fichiers). **Aucun constat de sécurité, aucun bloquant.** Mesures de la
review : 354 tests verts sur les fichiers qui chargent `textes` ou
`retour-evenements` ; horloge décalée à J+21, J+22 (passage du 31 décembre au
1er janvier), J+30, J+60, J+200, J+386, J+400 et J+750 sans rouge ;
contre-épreuve contre `9ebfa827` : 2 rouges, pour la bonne raison. Trois
mineurs, corrigés en `732f6f224c03be9c0662a7b158da5b7963afa5fc` sans nouvelle
review :

| # | constat | correctif |
|---|---|---|
| 1 | hors de l'année, une fin non ISO disparaissait (« le 20/11/2027 » pour une période) ; dans l'année, elle restait brute | `jourLong(fin)` dans les deux cas : une fin brute se dit brute, une fin absente rend « le … » |
| 2 | sans `aujourdhui`, l'année venait de l'horloge UTC (le 31 décembre à 23 h 30 UTC, Paris est déjà au 1er janvier) | repli en heure de Paris (`anneeDeParis`) ; aucun appelant de production ne passe par ce repli |
| 3 | non fixés par un test : l'essai porte `aujourdhui`, la fin absente hors année, le cas à cheval en anglais et en espagnol | testés, dont l'essai à 23 h 30 UTC le 31 décembre (`aujourdhui = 2027-01-01`) |

**Recette du bouton sur staging** (11 décembre 2026, 00 h 20, sur demande de
Thierry, staging à `afeca8cf1ad6228c4778142dec0fd700c9dd4947`, compte de
recette) :

1. Prédiction de prix, logement « Recette — Studio Centre » : le lien « Quand
   vos prix bougent » porte son identifiant ; un clic ouvre
   `/apps/yield/evenements?bien=…` sur ce logement (35 événements listés).
   Plus aucune fenêtre dans la page (`#yp-pop-ev` absent).
2. Changement de logement vers « Recette — Maison Jardin » : le lien suit ; un
   clic ouvre la page sur ce logement (33 événements).
3. L'ancienne adresse `/apps/yield/prix?evenements=1` mène à
   `/apps/yield/evenements`, sans le paramètre.

Conforme. Le cas « calcul en panne » ne se provoque pas à la main sans casser
le serveur : tenu par les tests (§19.13.6).

## 20. Sous-lot 4c — les comparables dans chaque nuit (conception, 14 décembre 2026, branche `yf-evenements-4c`)

Partie de `main` `74f266c85e7a5b542b2efe0d8bb90f9e216f4ca1`. Domaine yield.
Dernier sous-lot du lot 4 (§2) : la ligne « C » de la maquette, sous les
séjours de chaque nuit.

### 20.1 Décisions de Thierry — 14 décembre 2026

| # | question | réponse |
|---|---|---|
| C1 | Fraîcheur des calendriers des comparables | **Le relevé mensuel existant** (`comparables_releves`, cron, capture neuve à 28 jours) : **0 $ de plus**. La ligne dit la date de son relevé. Un relevé plus fréquent pourra venir plus tard (hebdomadaire chiffré à ~2,60 $ de plus par logement et par mois, au-delà du plafond de 2 $ du relevé). |
| C2 | Nom du second chiffre | **« % indisponibles »** : AirROI ne distingue pas une nuit vendue, une nuit fermée par l'hôte et une nuit bloquée par un séjour minimum (`docs/kb/pickup-yield.md`). |
| C3 | Verdict au survol | **Oui, comme la maquette** : « vous êtes moins cher / plus cher / dans le marché », écart de plus de 8 % avec la médiane. |
| C4 | Nuits que le relevé ne couvre pas | **« pas encore relevé »**, ligne vide et dite. Le relevé du mois suivant les couvre (le calendrier porte ~360 jours, la fenêtre de la page 12 mois et demi). |

⚠ **Deux corrections faites pendant la conception, et dites à Thierry avant
qu'il tranche.** (1) La première question annonçait un relevé « jusqu'à 90
jours » et un hebdomadaire à « ~6 $ pour 3 logements, dans le plafond » : le
relevé mensuel existe déjà (28 jours), un relevé de calendriers coûte ~0,80 $
par logement (8 comparables à 0,10 $), et l'hebdomadaire dépassait le plafond
du relevé (2 $ par logement et par mois, décision du 28 octobre). (2) La
recommandation « le chiffre du mois, écrit mensuel » pour les nuits non
couvertes n'avait **aucune source** : le relevé mensuel vient du même
calendrier, et s'arrête au même jour. Décision 7 du registre : « branchés sur
ce qui existe réellement ».

### 20.2 Ce qui existe, et ce qui manque

- **Les calendriers** : `GET /listings/live/calendar` d'AirROI, par annonce
  retenue (`comparables_retenus`), **~360 nuits** de `date`, `available`,
  `rate`, `min_nights`. Payés par le relevé mensuel (`releverSiDu`,
  `lib/marche/comparables-releves.js`, tâche cron `comparables_releves`), gardés
  bruts dans `airroi_cache` (texte, une ligne par annonce, écrasée à chaque
  capture).
- **Ce qui en est tiré aujourd'hui** : `comparables_releves`, **par mois** et
  par annonce (nuits indisponibles, prix affichés des nuits indisponibles). Rien
  par nuit.
- **Ce qui manque** : un **résumé par nuit et par logement** — la médiane des
  prix affichés, la fourchette, la part indisponible, le nombre de comparables
  mesurés, la date du relevé. Lire les calendriers bruts à l'ouverture de la
  page (8 × ~30 Ko de JSON, parsés à chaque visite) est exactement ce que la
  règle « donnée non urgente = résumé » interdit.

### 20.3 Le résumé : `comparables_nuits`

- **Table** `comparables_nuits` : `property_id` (uuid, référence `properties`),
  `nuit` (date), `releve_le` (date de la capture), `mediane_cents`,
  `min_cents`, `max_cents`, `comparables_mesures` (annonces qui portent cette
  nuit), `comparables_avec_prix`, `indisponibles`, `comparables_total`
  (calendriers du lot : « mes 8 comparables »), `motif` (texte, **avec le
  `null`, jamais à côté**), `created_at`. Clé `(property_id, nuit,
  releve_le)`. **RLS active, aucune policy, `revoke all`** : tout passe par
  l'endpoint, clé de service. Migration `2026-12-14-comparables-nuits`,
  staging puis prod, prouvée par script ; Thierry colle le SQL (lignes courtes).
- **Writer unique** `lib/marche/comparables-nuits.js`, fonctions **pures** pour
  le calcul (`resumerLesNuits({ calendriers })`), une fonction d'écriture
  (`ecrireLesNuits`). Appelé **par le relevé mensuel**, sur les calendriers
  qu'il vient de lire — **aucun appel AirROI de plus**. ⚠ **Un logement ne
  garde que son DERNIER relevé** (correction du 14 décembre, avant tout code :
  la version écrite d'abord disait « purgés à 90 jours », mais la page ne lit
  que le dernier, et garder les autres ne servait personne). Le writer
  **écrit d'abord, purge ensuite** les autres `releve_le` du logement : dans
  l'autre ordre, une écriture en échec laisserait le logement sans aucune
  ligne. Une purge en échec laisse deux relevés côte à côte et se dit ; le
  lecteur prend, nuit par nuit, le `releve_le` le plus récent.
  **`releve_le` = la capture la plus ANCIENNE du lot** : la page dit « relevé
  le … » sans rajeunir un lot fait de captures d'âges différents.
  **Isolé dans le relevé** : un échec du résumé se dit dans le journal du
  cron, il ne retient ni les relevés mensuels ni le marqueur.
  **Trois gardes, ajoutés après la review du 14 décembre** (mesures dans le
  commit) :
  - **un passage incomplet ne remplace pas un lot complet** : si un calendrier
    échoue pour une raison PASSAGÈRE (tout sauf un 404), le lot en place est
    gardé et le journal le dit — sinon 6 calendriers sur 8 en 503 écrivaient un
    lot sans aucune médiane, pour un mois. Un 404 (annonce retirée) ne bloque
    rien, sinon une annonce disparue figerait le logement pour toujours ;
  - **un lot plus récent en place n'est jamais remplacé** par un plus ancien ;
  - **le même lot** (même capture, même nombre de calendriers) **n'est pas
    réécrit** : le relevé peut repasser plusieurs fois sur un logement servi
    par le cache. `--forcer` (script) passe outre ce dernier seulement.
- **Le calcul d'une nuit** :
  - **mesurée** si au moins une annonce la porte ;
  - **médiane** des `rate` > 0 des annonces qui la portent, **disponibles ou
    non** (le prix affiché, pas le prix vendu) ; **moins de 3 prix : pas de
    médiane**, motif `moins_de_3_comparables` — le seuil de `prix-depart.js`
    (`HOTES_MIN_DATE`) ;
  - **indisponibles** = `available === false` (pas `!available` : un champ
    absent n'est pas une nuit indisponible, comme dans `lignesFutures`) ;
  - le passé de **chaque** calendrier (avant **sa** date de capture, jour de
    Paris) est écarté ;
  - une annonce qui répète un jour ne compte qu'une fois pour cette nuit.
- **Rattrapage** : `scripts/resumer-comparables-nuits.js`, à blanc puis
  `--go`, lit les calendriers **déjà en cache** (`airroi_cache`, aucun appel
  payé) pour remplir la table sans attendre le relevé suivant. Même clé que le
  client (`cleCanonique`, un test le garde) et la fraîcheur **du relevé**
  (`FRAICHEUR_RELEVE_JOURS`, 28 jours — pas les 90 du cache : une capture de
  deux mois ferait reculer « relevé le »). Lecture des retenus paginée par
  curseur. Un test le fait tourner pour de vrai, réseau et client AirROI
  fermés. Il
  tourne sur staging **et** sur la production, puisqu'il ne dépense rien ; une
  base non nommée est refusée.

### 20.4 Ce que montre chaque nuit (la ligne « C » du §16.2, point 3)

- **Dans la case** : « C » + « **128 € · 63 %** » — médiane, part
  indisponible. **Gris, jamais une couleur de niveau** (registre, maquette).
  Toujours à la même place dans la pile, sous les années passées.
- **Au survol** : « Mes 8 comparables · prix médian affiché 128 € (95–160 €) ·
  63 % indisponibles (réservées, fermées ou bloquées par un séjour minimum) ·
  vous êtes plus cher · relevé le 5 décembre ».
  - **Le verdict (C3)** compare le prix de la nuit affiché par la page à la
    médiane : moins de −8 % « moins cher », plus de +8 % « plus cher », sinon
    « dans le marché ». **Prix de la nuit inconnu : pas de verdict**, jamais
    deviné.
- **Médiane absente** (moins de 3 prix) : « 63 % » seul, et le survol dit
  pourquoi. **Nuit non couverte (C4)** : ligne vide, survol « pas encore relevé ».
- **La couche** : pastille « **Mes comparables (8) · relevé le 5 déc.** » à
  côté des années passées, clé `comparables` déjà prévue au 4b (`COUCHES`),
  **allumée par défaut**, gardée par personne.
- **Aucun comparable choisi** pour ce logement : pas de couche, et la légende
  mène à « Choisir vos comparables ».
- **Relevé de plus de 45 jours** (relevés refusés par le plafond) : une alerte
  dit sa date.

### 20.5 Le serveur

- `GET /api/ecran/evenements` lit `comparables_nuits` du bien, **dernier relevé
  seulement**, sur la fenêtre, **paginé par curseur** (règle 6, même si ~400
  lignes), en parallèle des autres lectures, et ajoute à chaque nuit
  `comparables: { mediane, min, max, mesures, avec_prix, indisponibles, motif }`
  ou `null`, plus `comparables_releve: { releve_le, comparables }` à la racine.
- Lecture **après** les gardes (bien validé, périmètre membre) ; même droit que
  les pages Marché : qui peut lire les réservations du bien.
- **La liste sans calcul (dette 138)** garde aussi les comparables : ce ne sont
  pas des chiffres du moteur.
- Table absente ou lecture en panne : la page reste, **sans la couche**, et le
  dit (motif d'écran).

**Ce qui est livré (étape 2, 16 décembre 2026)** — lecteur
`lireLesNuits` dans `lib/marche/comparables-nuits.js`, appelé par
`api/ecran/evenements.js` **avant** le calcul et attendu après (les deux se
recouvrent) :
- chaque nuit reçoit `comparables: { mediane, min, max, mesures, avec_prix,
  indisponibles, motif }` **en euros**, comme `nuits[].prix` — ou `null` si
  aucune ligne ne la couvre ;
- la racine reçoit `comparables_releve: { releve_le, comparables }` (le relevé
  le plus récent, `null` s'il n'y en a aucun) et `comparables_choisis` (le
  nombre de comparables actifs du logement). ⚠ **C'est ce second nombre qui
  sépare « pas encore relevé » (choisis > 0, relevé `null`) de « aucun
  comparable choisi » (0)** : sans lui, un logement comme `06d26200-…` le
  15 décembre aurait été envoyé vers « Choisir vos comparables » alors qu'il en
  a cinq ;
- lecture en panne : `comparables_indisponibles: 'lecture_impossible'`,
  `comparables_choisis` et `comparables_releve` à `null`, toutes les nuits à
  `null` — une panne ne se confond pas avec une absence, et aucun message de la
  base ne sort ;
- **le dernier relevé seulement** : si une purge a échoué et que deux relevés
  coexistent, les lignes de l'ancien sont écartées — sinon une nuit que seul
  l'ancien couvrait serait servie avec ses valeurs, sous la date et le nombre
  de comparables du nouveau (review, constat 5) ; curseur composite (nuit,
  relevé), tri sur les deux colonnes à chaque page ;
- **plus aucun comparable actif : aucun relevé servi** (`comparables_releve`
  `null`, nuits `null`) — un lot résumé sur des comparables retirés depuis ne
  décrit plus le marché de l'hôte, et le relevé mensuel ne le remplacera pas
  (constat 6). Des comparables **remplacés** (d'autres choisis) restent servis
  avec l'ancien lot jusqu'au relevé suivant : la date du relevé le dit ;
- un compte des comparables illisible est une **panne**, jamais 0 (constat 8) ;
- la liste sans calcul (dette 138) les porte aussi.

**Pour l'étape 3 (la page), deux règles de lecture de la réponse** (review,
constat 6) : (1) `comparables_choisis === 0` passe avant tout — « Choisir vos
comparables » ; (2) sur les réponses sans nuits (`bien_non_raccorde`,
`configuration_incomplete`, `calcul_impossible`) et dans une réponse plus
ancienne gardée en cache, les champs `comparables_*` sont **absents** : la page
les lit « pas d'information », jamais 0.

### 20.6 Inventaire

Rien n'est retiré : la ligne est **ajoutée** à la place réservée au 4b. La
colonne « Prix de départ » de la Prédiction de prix, la bande des comparables
de l'accueil et `comparables_releves` restent tels quels.

### 20.7 Téléphone

Même grille, 7 colonnes de 150 px : « 128 € · 63 % » tient sur une ligne ; le
survol devient l'appui long, comme pour les séjours (4b).

### 20.8 PERFORMANCE (case obligatoire)

1. **Un écran = un endpoint** : inchangé, aucun appel ajouté au chargement.
2. **Non urgent = résumé** : oui — `comparables_nuits`, écrit par le relevé
   (mensuel) ; **l'heure du calcul affichée** : « relevé le … ».
3. **Cache navigateur** : les comparables **peuvent** y être gardés (ni code,
   ni paiement, ni réservation de l'hôte).
4. **`private, no-store`** : inchangé, avant le premier refus.
5. **Statiques versionnés** : inchangé.
6. **Lecture tronquée** : la lecture est paginée par curseur.
7. **Budget** : **+2 requêtes** — une page de nuits et le compte des
   comparables choisis (la conception disait +1 : le compte est apparu au code,
   pour distinguer « pas encore relevé » de « aucun choisi »). Les deux partent
   en parallèle du calcul. `Server-Timing` les compte ; le test qui compte les
   appels de la page reste à 1.
8. **Mesure AVANT** (production, 14 décembre 2026, La bulle, `GET
   /api/ecran/evenements`) : **1 appel d'écran** (plus `/api/membres`,
   commun), **17 requêtes**, **204 515 octets** décodés (**15,4 Ko**
   transférés), **2,7 à 3,5 s**. **APRÈS** : mesuré à la recette, même
   logement. Attendu : **+2 requêtes**, et **~+39 Ko décodés** — mesuré par la
   review de l'étape 2 sur 366 nuits avec comparables : 38 796 octets
   (~106 octets par nuit), 6 954 si toutes les nuits sont `null`, soit ~+19 %
   sur les 204 Ko d'AVANT (la conception disait +1 requête et ~+16 Ko).
   ⚠ Le temps dépasse déjà le budget de 2 s : c'est la **dette 143** (niveau de
   chaque nuit calculé à l'ouverture), que ce lot n'aggrave pas d'une requête
   de plus en parallèle.

### 20.9 Étapes

1. **La table et le writer** : migration, `lib/marche/comparables-nuits.js`
   (calcul pur + écriture), appel depuis le relevé mensuel, script de
   rattrapage. Review, staging, migration prod sur go.
2. **Le serveur** : lecture dans l'écran, champ par nuit, liste sans calcul.
3. **La page** : ligne, survol, verdict, couche, légende, alerte, téléphone.
   Recette avec Thierry, mesure APRÈS.

### 20.10 Review de l'étape 1 (14 décembre 2026)

Review de `c3b5b998` (la table, le writer, le branchement, le rattrapage) —
arbre `/home/claude/hotesmart-4c`, branche `yf-evenements-4c`, plage
`7fdd8d4f38688f42494a4745f5dc4576244e2a2d..c3b5b9980279befbadc6c9a03f20441d0ccc814f`
(10 fichiers). **Aucun constat de sécurité.** Mesures de la review : la
migration jouée deux fois sur un Postgres 16 jetable (rejouable), 377 lignes
calculées sur 8 calendriers aux captures décalées insérées dans la vraie
table sans violer une contrainte ; 73 tests verts sur les 4 fichiers du diff ;
horloge décalée J+5, 30, 60, 200, 400 sans rouge. Huit constats, corrigés en
`aacd874275f09c4b2f9ae44b4a8f3878dcac11f5` sans nouvelle review (aucun n'est
de sécurité) :

| # | constat | correctif |
|---|---|---|
| 1 | le contrôle de la migration attendait 11 colonnes, la table en a 12 (`comparables_total`) : rouge sur une migration juste, mesuré sur PG16 | les 12 colonnes nommées une à une ; un test compare cette liste à ce que le writer écrit |
| 2 | un passage incomplet (6 calendriers sur 8 en 503, mesuré) écrivait un lot de 2 comparables sans aucune médiane et purgeait le lot complet — pour un mois, le logement comptant comme « fait » | un échec PASSAGER de calendrier (tout sauf 404) garde le lot en place et le dit au journal ; un 404 (annonce retirée) ne bloque rien |
| 3 | le rattrapage prenait la fraîcheur du cache (90 j) et non celle du relevé (28 j) : une capture de deux mois faisait reculer « relevé le » ; le test ne voyait pas l'écart (contre-épreuve à 28 : verte) | `calendriersDuCache` exige sa fraîcheur ; le script passe `FRAICHEUR_RELEVE_JOURS` ; le test exige l'écart d'une capture de 40 jours |
| 4 | la garde de troncature du script (`.limit(2001)`) ne pouvait pas mordre : PostgREST plafonne à 1000 | lecture des retenus paginée par curseur (`id`), testée au-delà de 1000. Même défaut dans `releverSiDu` : **dette 199** |
| 5 | un lot non nul mais sans nuit faisait tomber le script (`TypeError` sur `nuits[0]`) | `resumerLesNuits` rend `null` quand aucune nuit n'est mesurée — plus de lot vide, plus de purge pour rien |
| 6 | le point 5 du contrôle ne vérifiait que la lecture (`select`) : un `grant insert` passait | les quatre droits, pour `anon` et pour `authenticated` |
| 7 | `2027-02-30` passait `estJour`, et un prix au-delà de l'`integer` levait : une ligne refusée fait refuser le lot entier | un jour se vérifie par aller-retour de date ; un prix au-delà de la borne du type n'est pas un prix |
| 8 | le test « aucun client AirROI » ne lisait que le texte du script | le script TOURNE dans un processus enfant (`tests/outils/banc-resumer-nuits.js`) : `fetch` et `creerClient` fermés, Supabase en double ; à blanc rien, `--go` un lot, dates posées sur l'horloge de l'enfant |

**Hors de la plage, préexistant, que 4c amplifiait** (constat 9) : un logement
relevé en cours de mois rejoue au mois suivant des doublons servis par le
cache, écrit 0 ligne, n'est jamais « fait », et retient les autres jusqu'à ce
que la capture dépasse 28 jours — **dette 198**. 4c n'en est pas la cause, mais
réécrivait ~365 lignes et une purge à chacun de ces passages : le writer lit
désormais le lot en place et ne réécrit pas le même lot (même capture, même
nombre de calendriers), ni ne remplace jamais un lot plus récent. `--forcer`
(script) passe outre le premier garde seulement. Constat 10 (`dejaFaits`
plafonné à 1000, calcul seulement, non mesuré en base) : **dette 199**.

Après correctifs : suite complète 10968/10968 ; horloge décalée J+5 à J+400
sans rouge sur les fichiers touchés ; chaque correctif contre-éprouvé par
mutation (le test rougit quand on retire le correctif).

### 20.11 Migrations et recette de l'étape 1 (14-15 décembre 2026)

**Staging** (`ortyofzzdsthlhqmzsnq`) :
- migration `2026-12-14-comparables-nuits` posée par Thierry le 14 décembre à
  16 h 22 (« Success. No rows returned ») ; contrôle à 16 h 23 : lignes 1 à 5
  à `true` (table, 12 colonnes nommées, RLS active, 0 policy, ni `anon` ni
  `authenticated`), ligne 6 : 0 nuit, 0 logement ;
- branche mergée dans `staging` par le chef de file le 14 décembre à 17 h 15
  (`691cdf4192a020a7a7697c76b8b7db5b2b74dc10`, tête de branche
  `61807c4c62a390733b9ef7d93f08eecb65c1ce7f`) ;
- rattrapage lancé par Thierry depuis une copie détachée de `origin/staging`
  (`dbc2cdd4`, supprimée depuis) : **à blanc** (compte rendu du chef de file
  à 23 h 09) — 1 logement
  (`992d1ebe-c0b4-4c87-bda6-a4d66e5f030c`), 5 calendriers en cache sur 5,
  relevé du 2026-11-25, 341 nuits (2026-11-25 → 2027-10-31), 341 avec
  médiane, rien écrit — puis **`--go`** (compte rendu avant 23 h 54) : 341
  écrites, code 0, aucune garde déclenchée, aucun appel AirROI. Le
  `node_modules` du clone principal de Thierry était vide : le script a tourné
  avec celui de `hotesmart-v23` (même version de `@supabase/supabase-js`) ;
- contrôle SQL après écriture (23 h 54) : 341 nuits, 1 logement, du
  2026-11-25 au 2027-10-31, `releve_le` unique 2026-11-25, 341 avec médiane,
  `comparables_total` = 5, au plus 3 indisponibles sur une nuit.

**Production** (`cjmrizpdyhrcurmgyrhs`) :
- migration `2026-12-14-comparables-nuits` posée par Thierry le 15 décembre à
  0 h 06 (« Success. No rows returned »), AVANT le merge dans `main` ;
- contrôle à 0 h 07 : lignes 1 à 5 à `true` (table, 12 colonnes sur 12, RLS
  active, 0 policy, ni `anon` ni `authenticated`), ligne 6 : 0 nuit,
  0 logement.

**Ordre prévu pour la production** : (1) merge dans `main` par le chef de
file, sur go de Thierry, et déploiement vérifié pour le SHA complet ;
(2) rattrapage **à blanc** par Thierry sur la production (copie détachée
d'`origin/main`, `ENV_FILE` de production), lu avant tout geste ;
(3) **`--go`** par Thierry ; (4) contrôle SQL du nombre de nuits et de
logements. Sans rattrapage, la table se remplit d'elle-même au prochain relevé
mensuel de chaque logement (un par passage du cron) — le rattrapage ne fait
qu'avancer ce moment, sans rien payer.

**Rattrapage de production, fait le 15 décembre 2026** (Thierry, depuis le
Mac ; copie détachée d'`origin/main` `bb5501ff`, supprimée sans `--force`
ensuite). Le seul fichier d'environnement de la machine, `.env.local`, a
d'abord été identifié **PRODUCTION** par `nomDeLaBase`, sans rien afficher.
À blanc puis `--go` : 3 logements à comparables actifs ; `efe1daf1-…` :
5 calendriers sur 6, relevé du 2026-12-01, **365 nuits écrites**, toutes avec
médiane ; `091d9abf-…` et `06d26200-…` : aucun calendrier de moins de
28 jours, rien écrit. Contrôle SQL : 365 nuits, 1 logement, du 2026-12-01 au
2027-11-30, `releve_le` unique 2026-12-01, 365 avec médiane,
`comparables_total` 5, au plus 5 indisponibles. **Les deux logements sans
résumé** : leur relevé de décembre a été servi par une capture de calendrier
du 3 novembre, encore « fraîche » le 1er décembre — c'est la cause de la
dette 198, dont c'est le second symptôme (mesure au registre). Ils n'auront
pas de résumé par nuit avant le relevé de janvier.

### 20.12 Review de l'étape 2 (16 décembre 2026)

Review de `580659b99e1982b3bb4aba24c0cfa368ee79e88a` (le lecteur et l'écran) —
arbre `/home/claude/hotesmart-4c2`, branche `yf-evenements-4c-etape2`, plage
`d2deb7049aec36c4bb9aca47941616876d67968d..580659b99e1982b3bb4aba24c0cfa368ee79e88a`
(5 fichiers). **Aucun constat de sécurité, aucun défaut réel en production.**
Mesures de la review : la vraie bibliothèque supabase-js (sans réseau) produit
`order=nuit.asc,releve_le.asc&limit=500`, le compte en `HEAD` avec
`Prefer: count=exact`, et page 2
`or=(nuit.gt.…,and(nuit.eq.…,releve_le.gt.…))` — syntaxe PostgREST documentée,
curseur unique (clé primaire), boucle qui se termine ; la lecture part après le
403, après le filtre du compte, des archives et du périmètre, et après le 404 ;
aucun message de la base ne sort. Huit constats, corrigés en
`ddcd061049b7cc20c900bc6c3cff483af4398d99` sans nouvelle review :

| # | constat | correctif |
|---|---|---|
| 1 | le test du curseur composite ne coupait aucune nuit (paires pleines, pages de 500) : la mutation « curseur sur la nuit seule » restait verte | une nuit seule en tête décale tout d'une ligne ; le jeu d'essai vérifie que les 500ᵉ et 501ᵉ lignes sont les deux relevés d'une même nuit ; la mutation rougit |
| 2 | le double triait tout seul : sans aucun tri, ou trié sur la nuit seule, le lecteur restait vert | le double ne trie que ce qu'on lui demande (sinon il rend à l'envers) et le test exige `nuit,releve_le` à chaque page |
| 3 | le filtre `actif` du compte n'était gardé par aucun test | les deux doubles exigent `actif = true` ; un test compte 2 actifs sur 4 lignes |
| 4 | l'attente de la lecture sur le chemin « tout tombe » n'était pas testée | lecture lente doublée : `Server-Timing` doit compter toutes les lectures ; la mutation sans `await` rougit |
| 5 | une nuit couverte par le seul ancien lot (purge en échec) était servie sous la date et le nombre de comparables du nouveau | **le dernier relevé seulement**, comme le disait déjà §20.5 |
| 6 | des comparables tous désactivés laissaient servir l'ancien lot, indéfiniment | plus aucun actif : rien n'est servi ; deux règles de lecture écrites pour la page (§20.5) |
| 7 | §20.8 point 8 disait encore +1 requête et ~+16 Ko | +2 requêtes, ~+39 Ko mesurés (366 nuits, ~106 octets par nuit) |
| 8 | un compte `null` sans erreur se lisait « aucun comparable » | il lève : un inconnu n'est pas 0 |

Pour information (pas un défaut) : les 11 tests de
`tests/ecran-evenements.test.js` passaient tous par la panne des comparables
(leur double n'avait pas `gte`) ; il lit désormais sans panne.

Après correctifs : suite complète 11265/11265 ; horloge décalée J+5, 60, 400
sans rouge sur les fichiers touchés ; chaque mutation de la review rougit.

### 20.13 Recette de l'étape 2 sur staging (16 décembre 2026)

Branche mergée dans `staging` par le chef de file
(`53dcd589bedabcdf9bcce62170a71bd7c4022b54`, déploiement à 16:14:34Z). Mesure
dans le navigateur, session de Thierry, logement
`992d1ebe-c0b4-4c87-bda6-a4d66e5f030c` (5 comparables, relevé du 2026-11-25) :

- **la réponse porte les comparables** : 366 nuits, la clé `comparables` sur
  chacune ; 320 nuits couvertes (du 16 décembre au 31 octobre 2027, fin du
  relevé), toutes avec médiane ; les 46 suivantes à `null` (« pas encore
  relevé » à l'étape 3). Racine : `comparables_choisis` 5,
  `comparables_releve` `{ releve_le: '2026-11-25', comparables: 5 }`, aucun
  `comparables_indisponibles`. Exemple, nuit du 16 décembre : prix 90 €,
  médiane 135 €, min 73,10 €, max 224,50 €, 0 indisponible sur 5 ;
- **l'écran est inchangé** : la page s'affiche, sans message d'erreur, et le
  mot « comparable » n'y paraît nulle part ;
- **coût** : 1 appel d'écran au chargement ; `Server-Timing` 17 requêtes en
  tout, dont les 2 lectures des comparables (une page de nuits, le compte des
  choisis — leur nombre exact est garanti par
  `tests/ecran-evenements-comparables.test.js`) ; **+36 658 octets décodés**
  (176 287 contre 139 629 sans les comparables, soit +26 %), 11 439 octets
  transférés pour toute la réponse compressée ; 1,7 à 2,2 s, au-dessus du
  budget de 2 s comme avant le lot (dette 143).

La mesure AVANT de §20.8 (17 requêtes, 204 515 octets) avait été prise en
production sur La bulle : un autre logement, une autre base — les deux mesures
ne se soustraient pas. Le surcoût se lit donc dans la même réponse, avec et
sans les champs du lot.

### 20.14 Étape 3, la page : ce qui est livré (17 décembre 2026)

Tout dans `shared/yield-evenements-rendu.js` (module commun ordinateur et
téléphone), sans un appel de plus :
- **la ligne « C »** de chaque nuit, **dernière de la pile**, sous les années
  passées : « 128 € · 63 % » (médiane, part indisponible arrondie) ; « 63 % »
  seul sans médiane ; vide sur une nuit non couverte. **Grise** (`--surface-2`,
  lettre sur `--line`), jamais une couleur de niveau ni de séjour — un test le
  garde. ⚠ **La lettre « C » ne s'écrit que le lundi**, comme l'année des autres
  lignes (registre §1 : la ligne se lit sur la semaine) — à valider en recette ;
- **le survol** (`title`) et, au toucher, **le détail de la nuit** (le
  téléphone n'a pas de survol) disent la phrase entière : « Mes 8 comparables ·
  prix médian affiché 128 € (95 €–160 €) · 63 % indisponibles (réservées,
  fermées ou bloquées par un séjour minimum) · vous êtes plus cher · relevé le
  5 décembre » ; le nom accessible de la case la porte aussi ;
- **le verdict** (C3) : écart du **prix en vente** à la médiane — le ✎
  (`nuits[].prix_hote`) s'il existe, sinon le prix du moteur (`nuits[].prix`),
  décision de Thierry du 17 décembre 2026 (§20.15) —, strictement sous −8 %
  « moins cher », strictement au-dessus de +8 % « plus cher », sinon « dans le
  marché » ; **prix inconnu, ou ✎ illisibles (`prix_hote_illisibles`) : pas de
  verdict** ;
- **la pastille** « Mes comparables (8) · relevé le 5 déc. » (ou « · pas encore
  relevé »), clé `comparables`, allumée par défaut, gardée par personne comme
  celles des années ; sans année passée, elle tient la barre seule ;
- **les quatre cas de la réponse**, dans l'ordre de §20.5 : panne → une phrase,
  ni ligne ni pastille ; `comparables_choisis === 0` → ni ligne ni pastille, et
  « Aucun comparable choisi pour ce logement. Choisir vos comparables » (lien
  vers `/apps/yield/comparables?bien=…`) ; choisis mais pas encore relevés →
  pastille « pas encore relevé » et lignes vides ; **champs absents** (écran
  sans nuits, cache d'une version d'avant) → **rien**, jamais « aucun choisi » ;
- **relevé de plus de 45 jours** (strictement) : « Vos comparables ont été
  relevés le 20 septembre, il y a plus de 45 jours : leurs prix ont pu changer
  depuis. » — l'âge se compte depuis `aujourdhui` de la réponse, pas l'horloge
  du navigateur ;
- **depuis le cache** : la ligne C reste (ce ne sont pas des réservations,
  `pourLeCache` les garde) ; sans les séjours, la pile ne porte qu'elle ;
- i18n fr, en, es (`yfe.comp_*`, `yfe.couche_comparables*`) ; la légende des
  pastilles devient « Ce qui s'affiche sous chaque nuit ».

**Performance** : aucun appel ni requête de plus (le test de budget de la page
reste à 1 appel d'écran) ; les octets sont ceux de l'étape 2 (§20.13).


### 20.15 Review de l'étape 3 (17 décembre 2026)

Review de `24bc1ab19b6ca6606a374b06b2935ccb49a9c26f` (la page) — arbre
`/home/claude/hotesmart-4c3`, branche `yf-evenements-4c-etape3`, plage
`d40974f7922cb0119a29bbdba82df3d2c3dfb13f..24bc1ab19b6ca6606a374b06b2935ccb49a9c26f`
(7 fichiers). Tous les fichiers cités par la review figurent dans le diff. **Aucun
constat de sécurité** : tout ce qui entre dans le HTML passe par `esc` (titre,
texte de la case, nom accessible, détail) ; le lien est un chemin fixe plus
`encodeURIComponent(data.bien)`, essayé avec `"><script>` ; les classes et
`data-couche` sont des constantes ; les comparables et le lien viennent de la
même réponse que `data.bien`. Vérifié sans défaut : l'ordre des quatre états,
l'âge du relevé compté depuis `aujourdhui`, la bascule `data-couche="comparables"`
(acceptée par `COUCHES` côté serveur), `rendreCouches` identique avec des années,
l'i18n (3133 clés, variables identiques, pluriels ICU). Cinq constats, corrigés
sans nouvelle review :

| # | constat | correctif |
|---|---|---|
| 1 | **défaut réel** : un jour hors période (avant `aujourdhui`, après la fenêtre) gardait les lignes de ses séjours mais pas la ligne C ; la pile étant posée au fond de la case, toutes ses lignes descendaient d'un cran, et une barre de séjour qui le traversait faisait une marche. Un lundi hors période faisait perdre la lettre « C » à la semaine. Cas réel ce jour : Noël commence le samedi 19, sa première semaine part du lundi 14 | la ligne reste, **vide et muette** (`yfe-sejour--comp-hors` : pas de texte, pas de survol, rien dans le nom de la case), avec la lettre le lundi ; éteinte avec la couche |
| 2 | les tests ne tenaient pas les seuils : seuil à 15 %, bornes non strictes, écart rapporté au prix, 47 jours restaient verts | quatre nuits aux bornes (92 €, 108 €, 91 €, 109 € contre une médiane de 100 €) et un relevé de 46 jours |
| 3 | « sous les années passées » n'était pas éprouvé : sans séjours, la pile ne portait que cette année | un test sur le banc avec des séjours de trois années : pile `a0, a1, a2, C` sur chaque nuit |
| 4 | la pastille allumée, remplie de `--line`, se lisait plus éteinte qu'allumée | remplie à l'encre (`--ink`, la maquette) ; l'état éteint, plus spécifique, l'emporte toujours |
| 5 | « toutes les années sont affichées » devenait inexact (les comparables sont une couche) | « tout est affiché », en fr, en, es ; l'assertion de `tests/yf-ecran-evenements-sejours-page.test.js` suit |

**Question de la review, tranchée par Thierry le 17 décembre 2026** : le
verdict comparait `nuits[].prix`, le prix du moteur ; sur une nuit au prix posé
à la main (✎, `prix_hote`), le voyageur voit le ✎ (moteur 140 €, ✎ 180 €,
médiane 175 € : la page disait « moins cher »). **Le verdict compare le prix en
vente** : le ✎ s'il existe, sinon le prix du moteur ; ✎ illisibles, pas de
verdict. ⚠ Limite connue : `prix_hote` n'est servi que sur un bien PILOTÉ
(dette 22) ; sur un bien non piloté, le prix en vente est celui du calendrier,
et le verdict compare encore la prédiction du moteur.

Après correctifs : 16 tests dans le fichier neuf ; les six mutations de la
review rougissent (seuil, bornes non strictes, écart rapporté au prix,
47 jours, ligne C sous cette année, jour hors période sans ligne) ; contre
`24bc1ab` les tests des jours hors période et du prix en vente rougissent ;
horloge décalée J+5, 60, 400 sans rouge sur les deux fichiers de la page ;
suite complète 11351/11351.

### 20.16 Recette de l'étape 3 sur staging (17 décembre 2026)

Branche mergée dans `staging` par le chef de file
(`feb5a12998fbb8d83abae147b3b28014523c2eb9`, déploiement à 08:52:39Z). Recette
faite dans le Chrome de Thierry, à sa demande, logement
`992d1ebe-c0b4-4c87-bda6-a4d66e5f030c` (5 comparables, relevé du 2026-11-25),
événement « Vacances de Noël » (du lundi 14 décembre au dimanche 10 janvier) :

- **la ligne C** est sur les 28 cases, dernière de la pile, sous 2025 et 2024
  (4 lignes par case) : « 134 € · 0 % », « 210 € · 20 % »… ; la lettre « C »
  sur les quatre lundis seulement ;
- **les jours hors période** (14, 15 et 16 décembre, avant aujourd'hui) ont
  leur ligne C vide et muette ; dans chaque semaine, toutes les lignes C sont
  à la même hauteur — le défaut du constat 1 de §20.15 ne se voit plus ;
- **le survol et le détail** disent la phrase entière (« Mes 5 comparables ·
  prix médian affiché 134 € (73 €–225 €) · 0 % indisponibles (…) · vous êtes
  moins cher · relevé le 25 novembre ») ; **le verdict est juste** : prix de
  90 à 115 € sous des médianes de 134 à 275 € ;
- **la pastille** « Mes comparables (5) · relevé le 25 nov. », allumée, à
  l'encre ; la toucher retire les 28 lignes (les années restent), écrit
  `{"couches":{"eteintes":["comparables"]}}` (200), et le choix tient au
  rechargement ; la rallumer les rend (200, `eteintes: []`), et le
  rechargement la garde allumée — état d'origine rétabli ;
- **au format téléphone** (390 px, la page servie dans un cadre de cette
  largeur) : lignes de 134 px, aucun texte coupé, lignes alignées par
  semaine, le détail au toucher porte la phrase.

**La lettre « C » le lundi seulement est gardée** (Thierry a confié la recette
sans demander de changement) ; la mettre dans chaque case reste un changement
d'une ligne si l'usage le demande.
