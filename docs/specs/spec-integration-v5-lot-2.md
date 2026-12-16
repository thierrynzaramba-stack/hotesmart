# Intégration V5 — lot 2 : les écrans YieldFlow

Fil « intégration V5 », nuit du 14 au 15 novembre 2026. Branche
`integration-v5-lot-2`, **partie de `integration-v5-lot-1`**
(`fb93b24eeb782c2d3bbffca31373043f939b5d11`, elle-même partie de `main`
`082d376e`) : le lot 2 emploie le socle des pages outils que le lot 1 pose
(`shared/page-outil.js`, `HSNav.outils`, le bloc `out-` de `shared/ui.css`).
**Le lot 1 passe avant.** Même définition d'« intégrer » que le lot 1
(`docs/specs/spec-integration-v5-lot-1.md` §1) : la forme change, pas le fond.

## 1. Périmètre, et comment il se livre

| Page | Lignes | Écrit ? | Sous-lot |
|---|---|---|---|
| `apps/yield/marche-temperature.html` | 235 | non (lecture seule) | **2a** |
| `apps/yield/marche.html` | 338 | non (lecture seule) | **2a** |
| `apps/yield/marche-global.html` | 563 | non (lecture seule) | **2a** |
| `apps/yield/comparables.html` | 965 | oui (profil, comparables, stratégie) | 2b |
| `apps/yield/index.html` | 1 196 | oui (exceptions) | 2c |
| `apps/yield/prix.html` | 2 814 | oui (pilote, grille, ✎ — **pousse des prix**) | 2c |

`apps/yield/evenements.html` est hors du lot : déjà en V5, tenu par le fil
Calendrier.

**Lecture la plus raisonnable, écrite ici parce que Thierry dort** : six pages,
6 100 lignes, presque tout leur texte dans des gabarits JavaScript. Un seul
envoi en review serait illisible, et un lot inachevé au matin ne serait remis
à personne. Le lot se livre donc en **trois sous-lots, chacun remis entier**
(spec, code, tests, review, correctifs, poussée) dans l'ordre 2a, 2b, 2c — les
trois pages de lecture seule d'abord, l'écran qui pousse des prix en dernier.
L'inventaire de 2b et 2c s'écrit AVANT leur code, dans cette spec.

## 2. Ce que les pages gardent, et ce qui change pour toutes

- **Délégables**, comme avant (`tests/pages-non-delegables.test.js`) : aucune
  garde de compte propre. La coquille V5 (`monterCoquille`) prend les droits du
  compte courant ; un membre qui lit les réservations voit « YieldFlow » dans
  les outils. ⚠ *Reprise du 15 décembre 2026* : le menu ≡ n'a plus de
  section « Outils » (Réglages V5, étape 3) ; on atteint YieldFlow par la page
  Calendrier, puis d'un écran à l'autre par la rangée d'onglets (§14).
- **L'ancien contrat de mise en page `.layout > .sidebar + .main > .content`
  disparaît** avec la barre latérale ; la page vit dans `main.page`.
- **Les feuilles** : `public/style.css` n'est plus chargée. Chaque page garde
  son bloc `<style>` à elle (comme `pages/logement.html`), réécrit sur les
  jetons de `shared/theme.css` ; les composants communs (carte, avertissement,
  champ, mention) viennent du bloc `out-` de `shared/ui.css`. Les classes de
  niveau `.n-*` que `public/style.css` portait (échelle d'encre des cinq
  niveaux, `tests/palette-niveaux.test.js`) sont reprises dans le bloc `out-`
  sur les jetons `--niveau-*` déjà copiés dans `theme.css`.
- **Les palettes propres au marché** (les bleus du pacing, les ocres de
  l'échelle mensuelle, les trois années du marché global) sont des hexas dans
  les pages : ils passent **tels quels** dans `shared/theme.css`, en jetons
  nommés (`--yf-*`), sans qu'aucune couleur change (§8, point 1).
- **Le texte** des pages passe aux dictionnaires (fr, en, es), y compris ses
  accords (pluriels ICU) et ses listes (`Intl.ListFormat`). **Restent en
  français, parce qu'ils ne sont pas dans la page** :
  - le texte produit par les modules partagés de YieldFlow
    (`shared/temperature-calendrier.js` : noms des quatre niveaux, mois du
    calendrier, fenêtre de détail d'un jour) — utilisés aussi par d'autres
    écrans, hors du lot ;
  - les phrases et motifs que l'API calcule (`phrase`, `motif`, noms
    d'événements) — `api/` est hors du lot.
  C'est la règle déjà appliquée par l'écran V5 « Ce qui fait bouger vos prix »
  pour les motifs du moteur. Signalé (§8, point 2).
- **Les dates et les nombres** se forment par `Intl` dans la langue de l'hôte
  (en français : la même chose qu'avant, « 15 novembre 2026 », « 12,5 € »).

## 3. Inventaire — sous-lot 2a

« Retiré » : aucune ligne. Ce que faisait l'ancienne barre latérale : comme au
lot 1 (§3.1), à une différence près — ces pages sont délégables, et un membre
voit le menu ≡ du compte courant avec ses droits, comme sur les écrans V5.

### 3.1 `apps/yield/marche-temperature.html` — « La température du marché »

| Fonction / information | Sort |
|---|---|
| Avertissement en tête : estimation selon le modèle AirROI, pas un prix, ne pilote rien | conservé |
| Sélecteur de logement (logements vivants du compte courant, archivés exclus par `sansArchives`) ; lecture refusée, aucun logement : dits | conservé |
| Ligne « Marché : localité (région, pays) · modèle AirROI calculé le … · n jours » | conservé |
| États : marché inconnu (avec motif), capture absente, aucun jour, serveur muet, statut HTTP, réponse illisible ; jeton contre les réponses périmées | conservé |
| 1. Jour par jour : le calendrier commun (module partagé), détail d'un jour au toucher | conservé |
| 2. Mois par mois : niveau, week-end, semaine, avantage, événements (tableau qui défile au téléphone) | conservé |
| 3. Week-end ou semaine : verdict, décompte des mois, sept jours avec leur niveau, meilleur et pire jour | conservé |
| 4. Fériés et événements : nom, niveau, occurrences (dates, nuits) | conservé |
| 5. Événements à créer dans YieldFlow : suggestions à lire (nom, type, période, niveau, récurrent), rien n'est créé | conservé |
| 6. La saison sur deux ans : courbe des écarts en points sur les bandes des quatre niveaux | conservé |

### 3.2 `apps/yield/marche.html` — « Le marché »

| Fonction / information | Sort |
|---|---|
| Avertissement : une estimation du marché, pas un prix ; ne pilote rien | conservé |
| Sélecteur de logement (vivants), refus et absence dits | conservé |
| Ligne « Marché : … · réservations lues le … · méthode … » | conservé |
| États : marché inconnu, aucune étude, serveur muet, statut HTTP ; saisons non calculables (motif) ; régimes absents (méthode antérieure) | conservé |
| Zone de dernière minute : bornes, frise hachurée, phrase | conservé |
| Pacing : échelle nommée, bornes, phrase, horizon dépassé, frise des saisons (longueur = jours, rupture forte / rupture / transition visibles), bornes de la frise, tableau période / saison / frontière | conservé |
| Frontières : rupture forte, rupture, rupture faible, transition, « depuis zéro nuit », force non mesurable, méthode antérieure, sens dit seulement s'il est connu | conservé |
| Forme mensuelle : échelle nommée (« ne se compare pas à celle du pacing »), tableau mois / saison / mesure (indice, années), non calculable dit, aucun mois dit | conservé |
| Limites « non mesurée » listées | conservé |
| Pourquoi le marché monte : pics et causes calendaires, périodes à lire (sans cause connue), périodes masquées comptées, semaine / week-end (écart en %, remplissage, nuits réservées, motif) | conservé |
| Saisons inconnues : liste blanche des classes, nom dit tel quel | conservé |

### 3.3 `apps/yield/marche-global.html` — « Le marché global »

| Fonction / information | Sort |
|---|---|
| Avertissement : une estimation du marché, pas un prix ; ne pilote rien | conservé |
| Sélecteur de logement (vivants) et logement demandé par l'adresse (`?bien=`, gardé par la liste) | conservé |
| Ligne « Marché : … · historique AirROI lu le … » | conservé |
| Deux lectures étanches (historique, modèle AirROI), jeton contre les réponses périmées, fenêtre de détail fermée au changement de logement | conservé |
| RevPAR et remplissage du marché : N, N-1, N-2 superposées, année partielle en pointillés, mois isolé en point plein, mois de trop peu d'annonces en point creux (seuil dit), légende relative, info-bulles, mention « pas un prix pour votre logement » | conservé |
| Nombre de biens sur le marché : 36 mois, barres, couverture partielle en gris, années et initiales (une par trimestre au téléphone), bornes dites | conservé |
| Graphiques dessinés à la largeur de la carte, redessinés au redimensionnement | conservé |
| Calendrier AirROI 12 mois (module commun), départ au mois du résumé ou au mois de Paris, date du modèle | conservé |
| En résumé : la tendance (sens par indicateur, bande ±3 %, verdict sur le RevPAR), week-end ou semaine, niveaux du marché lus dans la grille YieldFlow (chiffre toujours écrit, niveau sur la pastille, jamais sur la ligne), événements détectés, couverture partielle dite, vacances scolaires (sens par période et par zone, phrases de synthèse, date de publication du calendrier officiel, statuts non mesurables) | conservé |

### 3.4 Ce que portait l'ancienne barre latérale sur ces écrans

| Fonction / information | Sort |
|---|---|
| Le sous-menu YieldFlow (Prédiction de prix, Vos événements, Le marché global, Choisir vos comparables) sous l'entrée « Tarification dynamique » | **déplacé** : une rangée d'onglets en tête de chaque écran YieldFlow (`shared/yieldflow-onglets.js`, une seule liste), aux MÊMES adresses et aux MÊMES libellés — lus par un test dans `components/sidebar.js` —, précédée de « Tarification dynamique » (`/apps/yield`, le nom de l'app dans `shared/config.js`). L'écran courant y est marqué ; « La température du marché » et « Le marché », qui n'étaient pas dans ce sous-menu, n'y entrent pas. |
| L'entrée « Tarification dynamique » du menu | déplacée le 15 novembre dans les Outils du menu ≡ (`HSNav.outils`, lot 1) ; **retirée par `main` avant la mise en ligne** (Réglages V5, étape 3 : plus de section « Outils ») — accès par la page Calendrier et la rangée d'onglets (§14) |
| Le bandeau d'incitation, le sélecteur de compte, les badges | sélecteur de compte dans le menu ≡ ; le bandeau, gardé le 15 novembre, est **retiré** de ces écrans (décision de Thierry du 15 décembre 2026, §14.6) |

## 4. Catégorie des données affichées

Inchangée : ces trois pages affichent des données NON URGENTES (marché,
statistiques), déjà servies par des endpoints de lecture de résumés calculés
par le cron (`api/marche-temperature.js`, `api/yield-marche.js`,
`api/marche-global.js`), avec leur date de calcul affichée. Le lot n'y touche
pas.

## 5. Socle V5 appliqué

Comme au lot 1 (§5). Les ajouts au bloc `out-` de `shared/ui.css` restent des
ajouts ; les jetons `--yf-*` ajoutés à `shared/theme.css` aussi.

## 6. PERFORMANCE — les huit points

1. **Endpoint d'écran** — non tenu, et ce n'était pas le cas avant : chaque
   page garde ses appels (lecture des logements sous RLS, puis un ou deux GET).
   Un `/api/ecran/<page>` demanderait un fichier `api/` : hors du lot.
2. **Donnée non urgente** — déjà en résumé pré-calculé, date du calcul
   affichée (§4). Inchangé.
3. **Cache navigateur** — sans objet : aucun ajouté (le lot ne change pas le
   fond).
4. **`private, no-store`** — sans objet : aucun endpoint touché.
5. **Statiques versionnés** — comme au lot 1 (§6, point 5 et §8, point 4).
6. **Lecture tronquée** — la liste des logements d'un compte : quelques
   lignes ; inchangée.
7. **Budget** — `tests/budget-ecran.test.js` compte les sites d'appel des
   pages du sous-lot.
8. **Mesure AVANT / APRÈS** — ci-dessous.

### 6 bis. AVANT (base `fb93b24e`, identique à `main` `082d376e` pour ces pages)

Même outil et même compte de démonstration qu'au lot 1
(`tests/outils/mesurer-pages-outils.js`), avec des réponses minimales des
endpoints YieldFlow (la mesure compte les appels au chargement).

| Page | Appels | dont `/api` | dont lectures Supabase | dont `getUser` | dont dictionnaires | Octets des fichiers du dépôt (gzip) |
|---|---|---|---|---|---|---|
| marche-temperature | 12 | 2 | 8 | 2 | 0 | 166 453 (63 183) |
| marche | 12 | 2 | 8 | 2 | 0 | 152 990 (58 442) |
| marche-global | 13 | 3 | 8 | 2 | 0 | 192 064 (71 739) |
| comparables | 12 | 2 | 8 | 2 | 0 | 206 969 (75 309) |
| index | 12 | 2 | 8 | 2 | 0 | 224 201 (79 962) |
| prix | 15 | 5 | 8 | 2 | 0 | 376 746 (130 526) |

Les 8 lectures Supabase : `onboarding_state` (`requireAuth`), `properties`
(la page), puis la barre latérale (`api_keys`, `properties`, `subscriptions`)
et son bandeau (`onboarding_state`, `accounts`, `subscriptions`).

### 6 ter. APRÈS — sous-lot 2a (même outil, même compte)

| Page | Appels (avant → après) | dont `/api` | dont Supabase | dont `getUser` | dont dictionnaires | Octets des fichiers du dépôt (gzip) |
|---|---|---|---|---|---|---|
| marche-temperature | 12 → **10** | 2 → 2 | 8 → 5 | 2 → 1 | 0 → 2 | 166 453 → 360 156 (63 183 → 115 721) |
| marche | 12 → **10** | 2 → 2 | 8 → 5 | 2 → 1 | 0 → 2 | 152 990 → 344 674 (58 442 → 110 102) |
| marche-global | 13 → **11** | 3 → 3 | 8 → 5 | 2 → 1 | 0 → 2 | 192 064 → 384 195 (71 739 → 123 571) |

- **Deux appels de moins par écran** : les trois lectures de l'ancienne barre
  latérale et son second `getUser` partent ; les deux dictionnaires arrivent
  (le français pèse 125 275 octets, servi en cache un an par sa version).
- **Les octets montent, et c'est le socle V5** : `theme.css`, `ui.css`,
  `nav.js`, le moteur i18n et ses dictionnaires — les mêmes fichiers que les
  écrans V5, donc déjà en cache pour un hôte qui vient de l'un d'eux. Ce que le
  lot 2a ajoute au socle : `ui.css` +2 274 octets (bloc YieldFlow), `theme.css`
  +1 128 (les palettes), `fr.json` +16 843 (255 clés, dont 24 du calendrier
  commun).
- **Les sites d'appel `/api` sont identiques** avant et après (vérifié sur
  `fb93b24e`) ; `tests/budget-ecran.test.js` les compte désormais.

### 6 quater. Contre-épreuve (REVIEW.md règle 19)

`tests/integration-v5-lot-2.test.js` (14 tests) lancé sur l'arbre de
`fb93b24e` extrait par `git archive` hors du dépôt, avec les outils de test du
lot : **11 rouges sur 14**, chacun sur ce que le lot change (socle, coquille,
sous-menu, langue, charte, calendrier commun). Les 3 verts sont des tests de
NON-RÉGRESSION (le motif du serveur reste du texte ; délégable, lecture seule,
logement du compte courant ; identifiants des sélecteurs), verts sur l'ancien
code par construction. Leur mordant est prouvé par mutation sur le nouveau
code : retirer le filtre `user_id` de `marche.html` rougit le test de
délégation ; insérer le motif sans `ech` dans `marche-temperature.html` rougit
le test de sécurité ; renommer `mg-bien` rougit le test des identifiants.

Horloge décalée : les fichiers de test touchés, à J+60 et J+200 :
**213 / 213** aux deux paliers (dont le calendrier commun, `masquage-hidden` et `nav-i18n-cles`). Suite complète : **8 732 tests, 8 732 verts, 0 rouge**.

## 7. Report mobile

Chaque page est vérifiée à 390 px, barre du bas comprise. Les règles
téléphone des pages (`@media (max-width: 640px)`) sont gardées ; celles qui
réglaient le retrait de `.content` disparaissent avec lui (`.page` règle le
sien).

## 8. Points gardés « dans le doute », pour Thierry

1. **Des couleurs entrent dans la charte.** Les bleus du pacing, les ocres de
   l'échelle mensuelle et les trois bleus du marché global étaient des hexas
   dans les pages ; la règle V5 les veut dans `shared/theme.css`. Copiés tels
   quels, sous des noms `--yf-*` : aucune couleur ne change. À valider comme
   ajout à la charte. → **Validé par Thierry le 15 décembre 2026** (§14.6).
   ⚠ **Sauf N et N-1 du marché global** (relecture 2, constat 4) : depuis la
   reprise, elles prennent l'encre V5 (`#222222` et `#717171` au lieu de
   `#1A1A1A` et `#6B6B6B`). Soumis à Thierry, gardé : §14.9.
2. **Ce qui reste en français dans une autre langue : ce que l'API écrit.**
   Les noms des jours de la semaine du bloc « Week-end ou semaine »
   (`lundi`…), les noms d'événements et de suggestions (« Noël », « Saison
   favorable »), les phrases et motifs du calcul (« Vacances de Noël des trois
   zones… »). Ils viennent de `api/` et `lib/`, hors du lot. Le calendrier
   commun (`shared/temperature-calendrier.js`), lui, parle désormais la langue
   de l'hôte quand l'écran le lui demande (`parlerLangue`) — sans cela, il
   garde le français d'avant au caractère : aucun autre appelant ne change.
3. **Le bandeau d'incitation** : comme au lot 1 (§8, point 1). → **Retiré de
   ces écrans, décision de Thierry du 15 décembre 2026** (§14.6).

## 9. Constat mobile par page

Vérifié à 390 px et à 1 280 px dans un vrai navigateur, sur les trois écrans
rendus au banc avec les données réelles de Bagnères (fixtures AirROI du dépôt)
et une étude du marché construite pour la capture.

- Barre du haut, barre du bas, menu ≡ : ceux du socle. Le sous-menu YieldFlow
  défile horizontalement au téléphone, comme les onglets du lot 1.
- « Le marché » : chaque ligne de tableau devient une fiche empilée (règle
  d'avant, gardée) ; la frise du pacing tient sur la largeur.
- « Le marché global » : les douze mois du calendrier AirROI passent sur deux
  colonnes ; les courbes sont dessinées à la largeur de la carte au chargement
  (mesure du navigateur, gardée — au banc, sans mesure, elles prennent la
  largeur de bureau, d'où une capture où elles paraissent petites).
- « La température du marché » : les tableaux et la courbe défilent dans leur
  carte (règle d'avant, gardée), la page ne déborde pas.

## 10. Tests retargetés (aucun affaibli)

| Fichier | Ce qui change, et pourquoi le garde-fou ne perd rien |
|---|---|
| `tests/marche-global-page-dom.test.js` (46) | le banc reçoit le socle V5 (`socleV5` de `tests/outils/banc-page.js` : VRAI moteur i18n, VRAIS dictionnaires, vrais modules) ; les dictionnaires ne comptent pas parmi les appels de la page au serveur ; 60 tours d'attente au lieu de 20 (les dictionnaires se chargent d'abord). **Chaque phrase française y est affirmée au caractère, rendue — aucune assertion retirée.** |
| `tests/marche-global.test.js`, `tests/marche-temperature-page.test.js`, `tests/yield-marche-calendrier.test.js` | lisent la page par `tests/outils/source-traduite.js` : la phrase française de chaque clé est remise À CÔTÉ de la clé, là où le test la cherchait. Une clé inventée ou retirée rougit. |
| `tests/v2-marche-aucune-ecriture-calendrier.test.js` | « le menu YieldFlow mène aux deux pages » : marche-global ne charge plus la barre latérale ; le test exige maintenant les deux adresses et libellés dans `shared/yieldflow-onglets.js` et la page qui s'y déclare. La barre latérale reste exigée (elle sert d'autres écrans). |
| `tests/palette-niveaux.test.js` | « les six écrans chargent la police V5 » : un écran intégré tient sa police du socle (`theme.css` porte `--font`, `ui.css` l'applique au `body`), comme `evenements.html` ; le test l'exige au caractère. Les autres gardent `police-v5`. |
| `tests/budget-ecran.test.js` | les trois écrans y entrent, sites d'appel mesurés avant et après. |

## 10 bis. Review 1 du sous-lot 2a — rapport tel quel, puis correctifs

Relecteur : un agent distinct, lancé sur l'arbre `/home/claude/hv5-lot2-revue`
(worktree détaché), branche `integration-v5-lot-2`, plage
`fb93b24eeb782c2d3bbffca31373043f939b5d11..d65054b82a6c7be78cef0a60e45e3ce167429073`.
Contrôle : chaque fichier cité figure dans `git diff --name-only` de la plage.

> ## Trace
>
> - Arbre lu : `/home/claude/hv5-lot2-revue` (worktree détaché, rien modifié, `git status` vide)
> - SHA (`git rev-parse HEAD`) : `d65054b82a6c7be78cef0a60e45e3ce167429073`
> - Plage : `fb93b24eeb782c2d3bbffca31373043f939b5d11..d65054b82a6c7be78cef0a60e45e3ce167429073` (2 commits : e6ee123e, d65054b8)
> - Fichiers du diff (24) : apps/yield/marche-global.html, apps/yield/marche-temperature.html, apps/yield/marche.html, docs/specs/spec-integration-v5-lot-2.md, shared/README-ui-v5.md, shared/i18n/en.json, shared/i18n/es.json, shared/i18n/fr.json, shared/page-outil.js, shared/temperature-calendrier.js, shared/theme.css, shared/ui.css, shared/yieldflow-onglets.js, tests/budget-ecran.test.js, tests/integration-v5-lot-2.test.js, tests/marche-global-page-dom.test.js, tests/marche-global.test.js, tests/marche-temperature-page.test.js, tests/outils/banc-page.js, tests/outils/mesurer-pages-outils.js, tests/outils/source-traduite.js, tests/palette-niveaux.test.js, tests/v2-marche-aucune-ecriture-calendrier.test.js, tests/yield-marche-calendrier.test.js
>
> Ce que j'ai mesuré : suite complète sur cet arbre **8732 / 8732, 0 rouge**. `scripts/i18n-check.js` : 1984 clés dans chaque langue. Les 255 clés mt/mc/mg/yfm/yfnav/tc existent en fr, en et es, et aucun cas de pluriel ICU ne contient de `{var}`. J'ai aussi rendu l'ancienne et la nouvelle version de marche-temperature et de marche dans le banc, avec des données complètes, pour comparer le texte français.
>
> ## Constats
>
> **1. AUTRE (durcissement de sécurité, rien d'exploitable aujourd'hui) — shared/page-outil.js:117-127 et apps/yield/marche-temperature.html:197**
> - **Le défaut :** `tHtml` insère telle quelle, sans échappement, toute valeur qui n'est pas un nombre. Le défaut est donc « HTML de confiance » : un oubli d'`ech()` ouvre une injection.
> - **Où ça se produit déjà :** `th('mt.sem_decompte', { we: w.mois_week_end, sem: w.mois_semaine, egaux: w.mois_egaux })` passe des champs du serveur bruts. L'ancien code les insérait déjà bruts, donc ce n'est pas une régression.
> - **Scénario :** si `/api/marche-temperature` renvoyait un jour ces décomptes sous forme de chaîne, la chaîne entrerait dans `innerHTML` sans échappement.
> - **Correction proposée :** échapper par défaut toute valeur non numérique, et marquer explicitement les valeurs HTML (par exemple un objet `{ html: '…' }` ou un helper `brut()`). Les trois pages s'y adaptent mécaniquement. À défaut, envelopper ces trois champs dans `ech()`.
>
> **2. AUTRE (TESTS : un garde-fou devenu aveugle) — tests/marche-temperature-page.test.js:59-72, avec apps/yield/marche-temperature.html:158-161**
> - **Le défaut :** le test « toute donnée venue du serveur passe par l'échappement » ne regarde que les expressions `${…}`. Un appel `th('…', { champ: valeur })` placé hors d'un gabarit lui échappe.
> - **Preuve par mutation, en mémoire :** remplacer `region: ech(d.marche.region)` par `region: d.marche.region` dans `mt.meta` laisse le test vert (0 fautif). La même mutation sur `meilleur` est bien détectée, parce que cet appel est à l'intérieur d'un `${}`.
> - **Ce qui ne couvre pas le reste :** le test DOM de tests/integration-v5-lot-2.test.js:194-205 ne pose le piège que sur `motif` (état `marche_inconnu`). `mc.meta` (apps/yield/marche.html:235-236 : localité, région, pays, méthode) n'est couvert par aucun test d'échappement.
> - **Correction proposée :** ajouter un balayage des objets passés à `th(…, { … })` dans les trois pages. Chaque valeur doit être un nombre, ou commencer par `ech(`, `th(`, `nombre(`, `virgule(`, `pct(`, `liste(` ou `` `<b>${ech( ``. Étendre aussi le test DOM au piège sur `marche.localite/region/pays` et `methode`.
>
> **3. RÉGRESSION (texte français changé) — apps/yield/marche-temperature.html:101 et 241**
> - **Le défaut :** l'axe de la courbe « La saison sur deux ans » passe de l'ancien `moisCourt` (4 lettres + « . ») à `Intl` `{ month: 'short', year: '2-digit' }`.
> - **Mesuré dans le banc, ancienne page contre nouvelle :** « octo. 27 » devient « oct. 27 », « avri. 27 » devient « avr. 27 ». Par calcul, « mars. » devient « mars », « nove. » devient « nov. », « déce. » devient « déc. ». C'est le seul écart de texte français sur toute la page.
> - **Correction proposée :** l'accepter comme une amélioration et le dire dans la spec (§2 affirme « la même chose qu'avant »), ou rétablir l'ancien format en français.
> - **Point de comparaison :** sur marche.html, le seul écart mesuré est la précision de `virgule` (6 décimales au plus). Il est invisible, car l'API arrondit force et rapport à 2 décimales.
>
> **4. RÉGRESSION (visuelle) — shared/temperature-calendrier.js:127 et 168, et le pont `.out-pont` de shared/ui.css**
> - **Le défaut :** `.tc-nav button` et `.tc-popup` utilisent `var(--border2)`. Ce jeton n'était défini que par public/style.css, que les pages ne chargent plus, et le pont `.out-pont` ne l'aliase pas. La déclaration `border` devient invalide, donc sans bordure.
> - **Scénario :** sur la température du marché, les boutons ‹ › du calendrier perdent leur cadre (seul le glyphe reste sur la carte blanche). Sur le marché global, la fenêtre de détail d'un jour perd son liseré.
> - **Correction proposée :** ajouter `--border2: var(--border)` au pont `.out-pont`, ou écrire `var(--border2, var(--border))` dans le module.
>
> **5. TRADUCTION — apps/yield/marche-global.html:153**
> - **Le défaut :** `INITIALES` est calculé au chargement du module, avant `await I18n.init()`. Le moteur est alors encore sur `current = 'fr'`.
> - **Mesuré dans le banc en espagnol :** les initiales des graphiques restent « J F M A M J J A S O N D » alors que les info-bulles disent « ene 2024 ». Janvier devrait donner « E ».
> - **Correction proposée :** calculer les initiales à la demande (une fonction appelée dans `superposees` et `sectionBiens`), ou après `I18n.init()`.
>
> **6. TRADUCTION (ponctuation française dans le code) — shared/temperature-calendrier.js:218 et 307**
> - **Le défaut :** `aria-label="${jourL} : ${niveau}…"` écrit « : » avec l'espace française en dur.
> - **Scénario :** en anglais, le lecteur d'écran entend « October 5, 2026 : Peak, Fête ». tests/integration-v5-lot-2.test.js:311 fige d'ailleurs cette forme comme attendue.
> - **Correction proposée :** une clé `tc.aria_jour` (« {jour} : {niveau} » / « {jour}: {niveau} »), puis corriger l'attente du test.
>
> **7. AUTRE (CSS) — shared/yieldflow-onglets.js:32 et shared/ui.css:2563**
> - **Le défaut :** c'est le premier emploi de `.seg__btn` sur un `<a>`. Le composant vise un `<button>`, qui centre son libellé verticalement. Un lien devenu élément flex avec `min-height: var(--control)` (44 px) place son texte en haut.
> - **Scénario :** les libellés des onglets YieldFlow sont collés en haut de leur pilule. C'est un raisonnement, pas une mesure dans un navigateur.
> - **Correction proposée :** `.out-yf a.seg__btn { display: inline-flex; align-items: center; }`.
>
> **8. TRADUCTION (mineur) — shared/i18n/fr.json:514 et en.json:514 (`mt.sem_decompte`)**
> - **Le défaut :** pas d'accord de pluriel. On lit « 1 favour the weekend », « 1 favorecen ». En français, « 1 favorisent » existait déjà avant.
> - **Correction proposée :** des pluriels ICU par compteur, si la spec maintient « y compris ses accords ».
>
> **9. AUTRE (performance, mineur) — apps/yield/marche*.html:8-9**
> - **Le défaut :** le `preconnect` vers `fonts.gstatic.com` (avec crossorigin) a disparu, alors que l'ancienne page l'avait ajouté après une review. C'est aligné sur les pages V5 de référence, mais le fichier de la police coûte de nouveau un DNS et un TLS.
> - **Correction proposée :** le remettre, ou acter l'écart dans la spec §6.
>
> ## Par catégorie
>
> - **Sécurité :** aucune injection exploitable trouvée. Toutes les valeurs du serveur passées à `tHtml`/`th` sont échappées, sauf les trois décomptes du constat 1, déjà bruts avant. `enteteCompte()` est présent sur les 4 `fetch`. Le filtre `user_id` et la garde `?bien=` restent en place, et aucune garde n'est contournée.
> - **Régression de fond :** rien d'autre que les constats 3 et 4. Le jeton contre les réponses périmées, `fermerDetail()` au changement de logement, `?bien=`, le redessin au redimensionnement, le mois de départ AirROI et tous les états sont conservés. Le texte français rendu est identique à l'ancien, hors constat 3 (banc et tests/marche-global-page-dom.test.js).
> - **CSS / socle :** le bloc ajouté à ui.css ne contient que des sélecteurs `.out-*`. Aucun hexa hors de theme.css, et les jetons `--yf-*` reprennent les anciennes couleurs au caractère.
> - **Tests :** les tests retargetés n'ont perdu aucune assertion. Le seul affaiblissement trouvé est celui du constat 2.
>
> Constats de sécurité : 0

**Constats de sécurité : 0** — par la règle du dépôt, les correctifs se font
SANS nouvelle review. Les neuf sont corrigés :

1. **`tHtml` échappe désormais CHAQUE valeur par défaut** (la correction
   principale proposée, pas le repli) : seules les valeurs marquées `brut(html)`
   entrent telles quelles, et `brut` porte un jeton privé (un `Symbol`) — un
   objet quelconque n'en est pas. Les trois pages ont été adaptées : `ech(x)`
   passé en valeur devient `x`, une valeur qui porte du HTML devient `brut(…)`.
   Oublier un échappement ne peut plus ouvrir une injection ; il faudrait
   écrire `brut()` sur une donnée, ce qui se lit. Les trois décomptes du
   serveur sont échappés comme le reste.
2. **Le garde-fou rendu aveugle est refait** : le test de
   `marche-temperature-page` traite `th(…, {…})` comme un contexte échappé
   SAUF s'il contient `brut(` (son contenu reste alors vérifié). Et un test
   DOM rend les TROIS écrans en entier, sur les vraies fixtures, avec un piège
   HTML dans chaque champ texte du serveur (localité, région, pays, méthode,
   motifs, phrases, noms d'événements, de suggestions, de périodes, de zones,
   jours) : aucun ne devient du HTML, et ils sont dits en texte. Mordant prouvé
   par mutation : `brut()` sur la localité de `mc.meta`, sur `meilleur`, ou
   sur le nom d'une période inconnue rougit le test.
3. **Accepté comme amélioration, et dit ici** : l'axe de « La saison sur deux
   ans » s'écrit « oct. 27 », « avr. 27 », « mars 27 » (forme abrégée de la
   langue) au lieu de « octo. 27 », « avri. 27 », « mars. 27 ». C'est le seul
   texte français de ces écrans qui change.
4. `--border2: var(--border)` ajouté au pont `.out-pont`.
5. Les initiales des mois sont calculées à la demande, après le chargement des
   dictionnaires (et échappées).
6. Clé `tc.aria_jour` : « {jour} : {niveau} » en français, « {jour}: {niveau} »
   en anglais et en espagnol ; l'attente du test est corrigée.
7. `.out-yf a.seg__btn { display: inline-flex; align-items: center; }`.
8. `mt.sem_decompte` accorde ses deux compteurs (« 1 favorise », « 3
   favorisent », « 1 est équivalent ») dans les trois langues : le français
   « 1 favorisent » d'avant est corrigé au passage.
9. Le `preconnect` vers `fonts.gstatic.com` est remis sur les trois écrans.

Après correctifs : suite complète **8 733 tests, 8 733 verts, 0 rouge** ;
fichiers touchés à J+60 et J+200 : **214 / 214** ; `i18n-check` vert (1 985
clés par langue).

## 11. Sous-lot 2b — « Choisir vos comparables » (`apps/yield/comparables.html`)

Écrit AVANT le code. Branche `integration-v5-lot-2b`, partie du sous-lot 2a
(`d65054b8`) : elle emploie son sous-menu, ses jetons et ses outils.

### 11.1 Inventaire

« Retiré » : aucune ligne. Tout ce que la page écrit passe par le même
endpoint, avec le même corps (`/api/marche-comparables`, GET puis POST
`profil`, `chercher`, `plus`, `retenir`, `strategie`, `prix`).

| Fonction / information | Sort |
|---|---|
| Introduction (« désignez au moins trois biens… », **Aucun prix**) | conservé |
| Sélecteur de logement (vivants, compte courant) et logement demandé par `?bien=` (gardé par la liste) | conservé |
| Rappel du profil (adresse trouvée, voyageurs, chambres ou studio, pièces, salles de bain, équipements) et « Modifier » | conservé |
| Étape A : adresse (avec son aide), voyageurs, chambres (avec la définition d'une chambre), pièces, salles de bain, sept équipements qui comptent dans le prix, « Valider la description », « Annuler », messages et refus | conservé |
| Étape B : la carte Leaflet et les fonds OpenStreetMap avec leur attribution, la taille du point selon la ressemblance, le contour violet « à vos équipements », le bien de l'hôte, la légende (cinq entrées), la note « position approchée », la carte en panne ou sans position (la liste prend le relais) | conservé |
| La recherche lancée par l'hôte (« Chercher les biens du marché »), « Voir 10 de plus », la note du serveur, les anciens comparables qui ne sont plus proposés | conservé |
| La fiche d'un bien : photos, nom, lien vers l'annonce Airbnb (identifiant numérique seul), ligne voyageurs / chambres / lits / salles de bain / distance, ouverture et ressemblance, badges d'équipements, « trouvé grâce à vos équipements », Type, Note, Avis, détail des notes, distinctions, hôte, réservation (séjour minimum, instantanée, annulation), horaires, photos, description, tous les équipements Airbnb (en français pour les libellés connus), « retenu par l'équipe HôteSmart », alertes d'équipement rare manquant ou en plus, explication, les quatre verdicts (bascule au second clic, focus gardé) | conservé |
| La liste accessible des biens (clavier, lecteur d'écran), les retenus de l'équipe hors de la carte, le pied collant (« Valider mes comparables », compte, message) | conservé |
| Étape C : les trois stratégies avec leur infobulle, l'explication de la voix par hôte, le séjour minimum, ce que pratique le marché, l'alerte « la plupart acceptent 1 nuit », « Enregistrer ma stratégie » | conservé |
| Étape D : le tableau 4 tranches × semaine / week-end avec la fourchette, la provenance de la forme (phase 1 ou hôtes mouvants), la prime week-end pour information, les prix habituels par rang, le marché serré, les alertes « à vérifier », le comparable aberrant, le séjour minimum des comparables, le marché non relié (détail en infobulle), « Relever les prix » | conservé |
| Le sous-menu YieldFlow de la barre latérale | déplacé (§3.4), « Choisir vos comparables » marqué comme écran courant |

### 11.2 Ce qui change de forme

- **Couleurs** : les cinq couleurs de la carte (`COULEUR`) entrent dans
  `shared/theme.css` (`--yf-carte-*`, valeurs identiques) ; Leaflet peint ses
  points par attribut SVG, qui n'accepte pas `var()` : la page lit la valeur
  CALCULÉE du jeton au chargement. Le reste (vert « similaire », ambre des
  alertes, rouge des erreurs) passe sur les jetons d'état de la charte
  (`--ok-ink`, `--warn`, `--danger-ink`…). Les boutons prennent ceux du socle.
- **Langue** : tout le texte de la page passe aux dictionnaires. Les libellés
  d'équipements Airbnb : la table française existante est gardée pour le
  français ; en anglais, le libellé d'Airbnb (qui est anglais) s'affiche tel
  quel ; en espagnol aussi — **dans le doute**, signalé (§11.4).
- **Montants** : « 120 € » se forme par la langue (`yfm.euros`).

### 11.3 Performance

Comme 2a (§6) : pas d'endpoint d'écran (fichier `api/`), donnée déjà servie
depuis un cache (la liste des comparables et les prix de départ sont relevés
par un geste de l'hôte, jamais au chargement), `budget-ecran` compte les sites
d'appel. AVANT : 12 appels (§6 bis). APRÈS : §11.5.

### 11.4 Dans le doute, pour Thierry

1. Les libellés d'équipements Airbnb en espagnol restent ceux d'Airbnb
   (anglais) : une table espagnole est un ajout de contenu, pas une
   intégration.
2. Les messages et notes que l'API écrit (`message`, `note`, `motif`) restent
   en français (`api/` hors du lot).
3. Leaflet et ses tuiles viennent toujours de cdnjs et d'OpenStreetMap
   (inchangé) ; leurs contrôles (« + », « − », attribution) ne se traduisent
   pas — l'attribution d'OpenStreetMap passe par le dictionnaire.
4. **Changer de langue sur cette page** (ajout de la review, constat 3).
   L'ancienne page n'avait pas de sélecteur de langue ; le menu ≡ du socle en
   porte un, et changer de langue RECHARGE l'écran. Avec des choix non
   enregistrés (jugements, description, stratégie), la page demande d'abord ;
   si l'hôte refuse, elle reste, avec ses textes fixes déjà dans la nouvelle
   langue et le reste dans l'ancienne jusqu'au prochain chargement. Lecture
   retenue : ne jamais perdre un choix en silence ; un écran à deux langues
   pendant quelques minutes est le moindre défaut.

### 11.5 Mesures, contre-épreuve, téléphone

**APRÈS** (même outil, même compte) : **12 → 10 appels** au chargement
(`/api` 2 → 2, Supabase 8 → 5, `getUser` 2 → 1, dictionnaires 0 → 2) ; octets
du dépôt 206 969 → 386 635 (gzip 75 309 → 121 945), le socle V5 commun aux
écrans V5. Le site d'appel `/api/marche-comparables` est le même qu'avant
(une fonction `appeler`, le GET au chargement, les POST sur geste) et
`tests/budget-ecran.test.js` le compte.

**Contre-épreuve** : les 7 tests 2b de `tests/integration-v5-lot-2.test.js`
rougissent tous contre l'arbre de `d65054b8` (2a seul) extrait par
`git archive`. Le banc de `tests/comparables-page-dom.test.js` (52 tests) est
retargeté sur le socle V5 sans perdre une assertion : chaque phrase
française y est affirmée rendue, au caractère ; les attentes « noir » et
« blanc » du contour d'un point se lisent dans la charte (`--ink`,
`--surface`) au lieu d'être écrites en dur — la couleur du contour d'un bien
ouvert passe ainsi de `#111` à l'encre de la charte (`#222222`).

⚠ **Corrigé après la review (constat 8) : ce n'est PAS le seul écart de
couleur.** Changent aussi, vers les jetons de la charte : le contour du point
de l'hôte (`#111` → `--ink`), l'ambre des alertes, `.cp-source`, `.cp-erreur`
et `.cp-ok` (§11.2). Les verdicts enfoncés, eux, gardent la couleur EXACTE du
point qu'ils peignent (`--yf-carte-similaire` `#1F8A4C`, `--yf-carte-non`
`#5F6368`) : le premier jet les avait passés à `--ok` et `--muted`, ce qui
cassait le lien voulu par l'ancien code entre le bouton et son point.

**Horloge décalée**, fichiers touchés et voisins : J+60 **194 / 194** ; J+200
192 / 194 — les 2 rouges sont dans `tests/marche-comparables-api.test.js`, un
test d'`api/` que le lot ne touche pas, rouges À L'IDENTIQUE sur l'ancien code
(dette 124 du registre, « dès J+70 »). Suite complète : **8 741 / 8 741**.

**Téléphone** (390 px, vrai navigateur) : le pied collant « Valider mes
comparables » se pose au-dessus de la barre du bas du socle (fixe sous
721 px) au lieu de glisser dessous ; formulaire, fiche et tableau des prix
tiennent dans la largeur. Les boutons prennent le style du socle
(`btn--primary` est cerclé d'encre dans la charte V5, pas plein).

### 11.6 Review 1 du sous-lot 2b — rapport tel quel

Brief : arbre `/home/claude/hv5-lot2b-revue` (worktree détaché), branche
`integration-v5-lot-2b`, plage
`a237e786d85f4303caca8f5e4328403bdfaddb45..105c278e44f28f67ef51e7fdcae08be2bd3d8cf0`.
**Trace vérifiée avant lecture des constats** : le worktree est bien à
`105c278e44f28f67ef51e7fdcae08be2bd3d8cf0`, sans modification ; les dix
fichiers que la review liste sont exactement ceux de mon
`git diff --name-only` sur la plage. Elle cite aussi `shared/ui.css`, qui
n'est pas dans le diff : comme **contexte** (le menu ≡ et `.btn` du socle sur
lesquels la page s'appuie), jamais comme lieu d'un constat — les lignes citées
(116-121, 549, 629) ont été relues dans l'arbre de la review et sont
exactes.

> ## Trace
>
> - Arbre lu : `/home/claude/hv5-lot2b-revue` (worktree détaché). `git rev-parse HEAD` = `105c278e44f28f67ef51e7fdcae08be2bd3d8cf0`. `git status --short` est vide : aucun fichier modifié, aucun commit, aucun checkout.
> - Plage : `a237e786d85f4303caca8f5e4328403bdfaddb45..105c278e44f28f67ef51e7fdcae08be2bd3d8cf0`, trois commits : e036eb15, e034f612, 105c278e.
> - Fichiers du diff (`git diff --name-only`) :
>   - apps/yield/comparables.html
>   - docs/specs/spec-integration-v5-lot-2.md
>   - shared/i18n/en.json
>   - shared/i18n/es.json
>   - shared/i18n/fr.json
>   - shared/theme.css
>   - tests/budget-ecran.test.js
>   - tests/comparables-page-dom.test.js
>   - tests/integration-v5-lot-2.test.js
>   - tests/v2-marche-aucune-ecriture-calendrier.test.js
> - Contrôles faits :
>   - J'ai comparé l'ancienne page (`git show a237e786:…`) à la nouvelle, branche par branche.
>   - J'ai vérifié les 219 clés employées dans les trois langues : rien ne manque. Les variables sont les mêmes d'une langue à l'autre. Aucun `{var}` n'est placé dans un cas de pluriel. Les espaces insécables de `cp.fourchette` sont gardées.
>   - J'ai fait un rendu complet de la page avec une fiche et des prix de départ entièrement remplis, en fr, en et es, avec le vrai moteur i18n (banc `monterPage`, script jetable hors de l'arbre, supprimé ensuite). Résultat : 0 erreur, aucune clé brute affichée.
>   - J'ai lancé les tests touchés et leurs voisins, tous verts :
>     - comparables-page-dom : 52/52
>     - integration-v5-lot-2 : 22/22
>     - v2-marche-aucune-ecriture-calendrier : 12/12
>     - budget-ecran : 15/15
>     - pages-non-delegables : 38/38
>     - yf-bien-demande : 12/12
>     - palette-niveaux : 9/9
>     - biens-vivants-parite : 4/4
>     - i18n-doublons : 20/20
>     - i18n-parametres : 4/4
>     - masquage-hidden : 8/8
>     - nav-i18n-cles : 8/8
>     - `scripts/i18n-check.js` : 2192 clés dans chacune des trois langues.
> - Ce que j'ai vérifié et qui est **conforme** :
>   - **Corps des POST et URL :** identiques pour les six actions (profil, chercher, plus, retenir, stratégie, prix).
>   - **Compte et logement :** `enteteCompte()` est toujours présent dans `appeler`. La lecture des logements garde `eq('user_id', compte)` et `sansArchives`, et la garde `?bien=` est inchangée.
>   - **États de la page :** les jetons `jeton` et `rechercheEnCours` sont conservés, de même que le focus après un verdict, le défilement, le second clic qui annule le verdict et l'ordre de l'étape D.
>   - **Données serveur :** toujours posées en `textContent` ou `setAttribute`.
>   - **HTML Leaflet :** l'attribution et l'infobulle reçoivent un texte du dictionnaire passé par `esc()`.
>   - **Texte riche :** `appliquerRiches` échappe le texte avant de poser ses marques.
>   - **Couleurs de la carte :** `lireCouleurs()` s'exécute après `I18n.init`, après les feuilles chargées, et avant la légende et `charger()`.
>   - **Texte français :** aucun texte n'est évalué au niveau du module. Le français rendu est identique, sauf le point 1 ci-dessous.
>
> ## Constats
>
> 1. **AUTRE — écart de texte français non déclaré.**
>    - Où : shared/i18n/fr.json:524 (`cp.n_avis`) ; appel à apps/yield/comparables.html:736.
>    - Défaut : le moteur remplace `#` par `Intl.NumberFormat(lang)`, qui groupe les milliers. L'ancien code écrivait le nombre brut.
>    - Scénario mesuré au banc : une annonce à 1234 avis affiche « 4,87 sur 5 (1 234 avis) », avec une espace fine insécable U+202F. L'ancienne page affichait « (1234 avis) ». Les autres comptes avec `#` restent sous 1000 en pratique.
>    - La spec §11.5 dit que « chaque phrase française » est rendue au caractère.
>    - Correction : soit accepter l'écart et le nommer dans §11.5, soit passer le nombre en `{v}` brut à côté du `n` qui choisit le pluriel.
>
> 2. **AUTRE (téléphone) — le pied collant passe par-dessus le menu ≡.**
>    - Où : apps/yield/comparables.html:96-97 (`.cp-pied { … z-index: 500 }`) et :108-110.
>    - Défaut : au téléphone, le menu du socle est `position: fixed; top: 64px; z-index: 20` (shared/ui.css:549, 629), sans hauteur maximale. `.topbar__actions` ne crée pas de contexte d'empilement. Le pied (z-index 500, collé à 70 px du bas) se peint donc au-dessus du menu.
>    - Scénario : à l'étape B, l'hôte ouvre ≡. Le menu peut porter une douzaine d'entrées (compte, Réglages, Avis, Aide, six Outils, langue, Déconnexion). Ses dernières entrées passent sous la barre « Valider mes comparables », qui prend aussi leurs touches.
>    - Le 500 servait à passer au-dessus des couches Leaflet. Depuis `isolation: isolate` sur `#cp-map`, il n'est plus nécessaire.
>    - Correction : `z-index` entre 1 et 9. Le pied vient après la carte dans le DOM, et la barre du bas est à 10.
>
> 3. **AUTRE — un changement de langue efface le travail non enregistré.**
>    - Où : apps/yield/comparables.html:367 (`i18n:changed` → `location.reload()`).
>    - Défaut : le motif repris de 2a convient à des écrans en lecture seule. Ici, les verdicts ne sont envoyés qu'au clic sur « Valider mes comparables », et l'ancienne page n'avait pas de sélecteur de langue.
>    - Scénario : l'hôte juge huit biens, puis change de langue dans le menu ≡. La page se recharge et les huit verdicts sont perdus, sans prévenir. Même chose pour un profil ou une stratégie en cours de saisie.
>    - Correction : demander confirmation, ou poser une garde `beforeunload`, quand des verdicts ou une saisie ne sont pas enregistrés. Ou bien re-rendre la page sans la recharger.
>
> 4. **AUTRE (traduction anglaise) — « the your town market ».**
>    - Où : shared/i18n/en.json:628 (`cp.phase1`) avec en.json:624 (`cp.votre_ville`).
>    - Rendu mesuré : « So the season and the weekend come from **the your town market** ». Le français et l'espagnol sont corrects.
>    - Correction : « …come from the market of {ville} (…) ».
>
> 5. **AUTRE (traduction anglaise) — « at the same price than ».**
>    - Où : shared/i18n/en.json:649 (`cp.sejour_comp`, qui contient « than ») avec en.json:648 (`cp.meme_prix`).
>    - Rendu mesuré : « sell the night **at the same price than** those accepting 1 night ».
>    - Correction : retirer « than » de `cp.sejour_comp` en anglais, et le porter dans chaque sens : « {p} cheaper than », « {p} dearer than », « at the same price as ». Les clés sont propres à chaque langue, le français ne change pas.
>
> 6. **AUTRE (traduction) — règle de pluriel française codée en dur.**
>    - Où : apps/yield/comparables.html:718 (`n: d.salles_de_bain > 1 ? 2 : 1`) ; shared/i18n/en.json:526 (`cp.studio_0`).
>    - Rendu mesuré :
>      - dans la fiche : « 0 bathroom » en anglais, « 0 baño » en espagnol ;
>      - dans le rappel du profil, sur la même page : « 0 bathrooms » ;
>      - « studio (0 bedroom) » en anglais.
>    - Correction : `n: d.salles_de_bain > 1 ? 2 : d.salles_de_bain === 1 ? 1 : 0`. Le français reste identique à l'ancien (« 0 salle de bain », « 1,5 salles de bain ») et l'anglais et l'espagnol s'accordent. Écrire aussi « studio (0 bedrooms) ».
>
> 7. **AUTRE (tests) — les tests 2b ne couvrent ni l'en-tête de compte, ni la page entière en anglais et en espagnol.**
>    - Où : tests/integration-v5-lot-2.test.js:393-409 ; tests/comparables-page-dom.test.js:86-87 (`enteteCompte = () => ({})`, `compteCourant = () => null`).
>    - En-tête de compte : aucun test ne vérifie que `X-Compte` et `property_id` partent avec le GET et les six POST. Aucun ne vérifie non plus `eq('user_id', compte)` sur la lecture des logements. Pour les écrans 2a, qui ne font que lire, c'est le rôle du test « restent DÉLÉGABLES… l'en-tête de compte ». Il n'a pas été étendu à la seule page du lot qui écrit. Retirer `...enteteCompte()` de `appeler` laisserait toute la suite au vert.
>    - Langues : le test anglais/espagnol ne regarde que le formulaire statique. Un texte français resté en dur dans la fiche ou l'étape D passerait, et les constats 4 et 5 aussi.
>    - Correction :
>      - Ajouter un test avec `compte: 'C-autre'` qui parcourt les six gestes et vérifie l'en-tête de chacun.
>      - Ajouter un rendu complet en anglais et en espagnol, fiche et prix inclus. Il doit refuser les phrases françaises connues et toute clé `cp.*` affichée brute.
>
> 8. **AUTRE (couleurs, spec) — §11.5 annonce un seul écart de couleur, il y en a plusieurs.**
>    - Où : docs/specs/spec-integration-v5-lot-2.md:446 (« seul écart de couleur du sous-lot ») ; apps/yield/comparables.html:67, :71, :641.
>    - Ce qui change en plus du contour d'un bien ouvert :
>      - le contour du point de l'hôte passe aussi de `#111` à `--ink` (:641) ;
>      - les verdicts enfoncés passent de #1F8A4C à `--ok` #0F7A4F, et de #5F6368 à `--muted` #717171. Ils ne reprennent donc plus la couleur exacte du point qu'ils peignent sur la carte, alors que l'ancien code liait volontairement le vert du bouton à celui du point ;
>      - l'ambre des alertes, `.cp-source`, `.cp-erreur` et `.cp-ok` changent aussi (cohérent avec §11.2, mais contraire à la phrase de §11.5).
>    - Correction : corriger §11.5. Si le lien bouton = point doit être gardé, utiliser `var(--yf-carte-similaire)` et `var(--yf-carte-non)` pour les verdicts enfoncés.
>
> 9. **AUTRE (faible) — aucune garde si un jeton de couleur est vide.**
>    - Où : apps/yield/comparables.html:270-273 (`lireCouleurs`).
>    - Défaut : si `theme.css` est absent ou périmé (antérieur aux `--yf-carte-*`), `getPropertyValue` rend `''`. Leaflet prend alors `fillColor || color`, et les points sont peints de la couleur du bord : blancs sur blanc, invisibles. La légende est vide, sans aucun signal. L'ancienne table en dur ne pouvait pas faillir ainsi.
>    - Le risque reste faible : la feuille est revalidée à chaque chargement et le service worker passe d'abord par le réseau.
>    - Correction : si une valeur lue est vide, journaliser l'erreur et afficher le message « carte en panne », pour que la liste prenne le relais.
>
> 10. **AUTRE (téléphone, non mesuré) — libellés longs dans des boutons qui ne passent pas à la ligne.**
>     - Où : boutons `btn` d'apps/yield/comparables.html (:896-897 `#cp-relever`, :503 `#cp-chercher`).
>     - Défaut : `.btn` impose `white-space: nowrap` et une hauteur fixe (shared/ui.css:116-121). Les anciens `.cp-btn` passaient à la ligne.
>     - Scénario : la recette à 390 px s'est faite en français. « Recoger los precios de sus comparables » (38 caractères) est à la limite de la largeur utile, environ 316 px, et peut déborder de la carte.
>     - Correction : mesurer en espagnol à 390 px. Si ça déborde, ajouter `white-space: normal; height: auto; min-height: var(--control)` sur ces boutons.
>
> Constats de sécurité : 0

### 11.7 Correctifs de la review 1 (2b) — sans nouvelle review

**Zéro constat de sécurité : les dix se corrigent sans seconde review**
(CLAUDE.md, « une review par commit »).

| constat | correctif | test |
|---|---|---|
| 1 | `cp.n_avis` reçoit le nombre BRUT en `{v}`, `n` ne choisit que le pluriel : « (1234 avis) », comme avant | rendu fr « 4,87 sur 5 (1234 avis) » |
| 2 | `.cp-pied` à `z-index: 5` (sous le menu ≡ à 20 et la barre du bas à 10) ; les couches Leaflet restent chez elles par `isolation: isolate` | source : pied < menu et < barre du bas, lus dans `ui.css` |
| 3 | `i18n:changed` demande avant de recharger s'il reste un choix non enregistré (description, jugements, stratégie) ; chaque enregistrement réussi solde sa part. §11.4 point 4 | rendu : rien en cours → recharge sans question ; jugement → question, refus garde la page ; description saisie → question, enregistrée → plus de question |
| 4 | en : « …come from the market of {ville} (…) » | rendu en : « the market of your town », jamais « the your town » |
| 5 | en : « than » / « as » porté par chaque sens ; fr et es inchangés | rendu en : « 10% cheaper than those accepting 1 night » |
| 6 | `n: > 1 ? 2 : === 1 ? 1 : 0` ; en « studio (0 bedrooms) » | rendu : « 0 bathrooms », « 0 baños », et en fr « 0 salle de bain » comme avant |
| 7 | deux tests de COUVERTURE (le code faisait déjà juste) | voir ci-dessous |
| 8 | verdicts enfoncés sur `--yf-carte-similaire` et `--yf-carte-non` (couleur exacte de leur point) ; §11.5 corrigée | source |
| 9 | un jeton vide → erreur journalisée, carte et légende masquées, « carte en panne », la liste prend le relais | rendu avec une charte sans `--yf-carte-*` |
| 10 | `.btn.cp-btn` passe à la ligne (`white-space: normal; height: auto; min-height: var(--control)`), comme les anciens `.cp-btn` | source ; et mesuré ci-dessous |

**Contre-épreuve** (arbre de `105c278e` extrait par `git archive`, nouveau
banc copié dedans) : les tests des constats 3, 4-5-6 et 9 **rougissent**
contre le code d'avant les correctifs. Les deux tests du constat 7 y
**passent**, et c'est voulu : ils couvrent un comportement qui était déjà
juste. Ils sont éprouvés par **mutation**, une à la fois, sur le code
corrigé : retirer `...enteteCompte()` d'`appeler` → le test du compte rougit ;
retirer le filtre `user_id` → il rougit ; remettre en dur la phrase française
de `cp.explication` dans la fiche → le test des langues rougit.

**Banc** : `tests/comparables-page-dom.test.js` reçoit quatre options
(`langue`, `compte`, `confirmer`, `theme`) et une console virtuelle qui
relève les erreurs et les rechargements ; le banc de
`tests/integration-v5-lot-2.test.js` charge désormais la charte comme la page
la charge par son `<link>` (sans elle, comparables refuse à juste titre de
peindre sa carte).

**Téléphone, constat 10 mesuré** : Chrome sans tête, page en espagnol dans un
cadre de 390 px : `#cp-relever` (« Recoger los precios de sus comparables »)
va de 61 à 314 px, aucun bouton ne déborde.
## 12. Sous-lot 2c — « Tarification dynamique » (`apps/yield/index.html`)

Écrit AVANT le code. Branche `integration-v5-lot-2c`, partie de 2b
(`105c278e`), puis **rebasée sur 2b corrigé (`e40effbd`)** après sa review. **« Prédiction de prix » (`prix.html`, 2 814 lignes, l'écran
qui POUSSE des prix) devient le sous-lot 2d** : le plus gros et le plus
risqué, il passe en dernier et seul (lecture la plus raisonnable, Thierry
dort).

### 12.1 Inventaire

« Retiré » : aucune ligne. Le seul chemin d'écriture reste
`/api/yield-exceptions` (POST, DELETE), avec les mêmes corps, la même
confirmation, le même rechargement complet après le geste.

| Fonction / information | Sort |
|---|---|
| Titre « Tarification dynamique » et sous-titre « Ce qui s'est passé, où on en est, et ce qui est normal » | conservé |
| Trois vues (Pilotage par défaut, Bilan, Exploration) en onglets, l'état `aria-selected` | conservé (onglets du socle `.seg`) |
| Barre : logement (vivants, compte courant), Du / Au / Détail (mois, année, jour) en Exploration seulement, Année en Bilan seulement, « Afficher » en Exploration seulement ; l'avertissement « N périodes demandées : c'est trop… » au-delà de 100 périodes, le bouton bloqué | conservé |
| États : lecture du cœur, lecture impossible, erreur du serveur, aucun logement, liste illisible ; jeton contre les réponses périmées | conservé |
| Bloc Sources : nom du logement, cadrage selon la vue, fenêtre, pivot, années d'historique ; alertes (calendrier scolaire incomplet, aucune réservation, périodes fermées à la vente avec leur sens en Bilan et en Pilotage, jours hors référence, limites de lecture) ; pied (réservations, nuits d'historique, capacité, prix plancher) | conservé |
| Réalisé : tableau par période (CA, vs N-1, nuitées, occupation, vs N-1 en points, prix moyen, RevPAR, délai médian, limites), mois à venir écartés en Pilotage, total des périodes écoulées, légendes « capacité estimée » et « occupation en personnes » | conservé |
| À date : portefeuille contre le même délai N-1, délai, N-1 disqualifié, réservations N-1 écartées, les deux explications | conservé |
| Référence : prix médian par type de période, étendue, nuits, réservations, seuils du moteur, nuits de longs séjours et sans prix écartées | conservé |
| Rythme de vente : part des ventes faites par palier, délai médian, nuits datées, limites, trois explications | conservé |
| Projection : prix attendu, jours sur repli, part attendue, nuitées à terminaison et fourchette, avance / retard, limites, quatre explications | conservé |
| Événements à venir : calendrier scolaire absent ou borné, liste (période, jours, événement, compte comme, zones en vacances), deux explications | conservé |
| Périodes hors référence : formulaire (Du, Au, Motif, « Déclarer ») pour qui a le droit d'écrire, phrase de lecture seule sinon, liste et « Supprimer » avec confirmation, retours (déclarée / supprimée / écran non rafraîchi / refus traduit), quatre explications | conservé |
| Les motifs du moteur (`shared/yield-motifs.js` : titres et infobulles) | conservé, **en français** (module commun à l'écran V5 « Ce qui fait bouger vos prix », qui fait de même ; §8 point 2) |
| Le sous-menu YieldFlow | déplacé (§3.4), « Tarification dynamique » marqué comme écran courant |

### 12.2 Forme

Les couleurs en dur (vert hausse, rouge baisse, ambre et indigo des motifs,
fonds d'alerte et d'erreur) passent sur les jetons d'état de la charte
(`--ok-ink`, `--danger-ink`, `--warn`, `--warn-soft`, `--info`…) — mêmes
sens, teintes de la charte. Les montants, pourcentages et nombres se forment
par la langue (`I18n.num`) ; en français, le rendu d'avant.

### 12.3 Performance — les huit points

1. **Endpoint d'écran** — non tenu, comme avant : la page lit ses logements
   (RLS), puis `/api/yield`. Un `/api/ecran/…` serait un fichier `api/`.
2. **Donnée non urgente** — sans objet pour le lot : la synthèse lit
   `/api/yield` comme avant, rien n'est ajouté ni déplacé (le fond ne change
   pas).
3. **Cache navigateur** — aucun ajouté.
4. **`private, no-store`** — aucun endpoint touché.
5. **Statiques versionnés** — comme au lot 1 (§8 point 4).
6. **Lecture tronquée** — la liste des logements d'un compte, inchangée.
7. **Budget** — `tests/budget-ecran.test.js` compte désormais
   `apps/yield/index.html` : `/api/yield` 1 site, `/api/yield-exceptions` 2
   sites (POST, DELETE), exactement ceux de l'ancien écran.
8. **Mesure AVANT / APRÈS** — §12.5.

### 12.4 Dans le doute, pour Thierry

1. **Les motifs du moteur restent en français** (`shared/yield-motifs.js`,
   titres et infobulles des badges « Limites ») : le module est commun avec
   l'écran V5 « Ce qui fait bouger vos prix », qui les affiche aussi en
   français. Les traduire est un lot de contenu à part.
2. **Les messages que l'API écrit** (`error`, `message` de `/api/yield` et
   `/api/yield-exceptions`) restent en français (`api/` hors du lot).
3. **Un mot en italique perdu** : « la part des ventes *finales* » s'écrit
   désormais sans italique (le dictionnaire ne porte que le gras `**`). Le
   texte est identique au caractère.
4. **Couleurs** : vert de hausse, rouge de baisse, ambre et indigo des motifs
   passent sur les jetons d'état de la charte (§12.2) — mêmes sens, teintes
   de la charte.
5. **L'onglet du navigateur** garde « HôteSmart — Tarification » ; le titre de
   la page reste « Tarification dynamique ».
6. **Changer de langue sur cette page** (ajout de la review, constat 3) : avec
   une période hors référence en cours de saisie, la page demande avant de
   recharger ; si l'hôte refuse, elle reste (textes fixes déjà dans la
   nouvelle langue), comme comparables (§11.4 point 4).
7. ⚠ **DÉFAUT D'AVANT, GARDÉ À L'IDENTIQUE — DÉCISION PRODUIT À PRENDRE**
   (review 2c, constat 5). En Pilotage et en Bilan, **changer de logement ne
   recharge rien** : les chiffres du logement précédent restent affichés, le
   bouton « Afficher » est masqué hors Exploration, et une déclaration de
   période répond « Le logement sélectionné a changé : affichez-le
   d'abord. » sans bouton pour le faire. L'ancien écran faisait exactement
   pareil (mesuré par la review sur les deux), et ce lot est tenu à la
   parité. Le correctif proposé : recharger au changement de logement, avec
   les gardes de `changerVue`. À trancher par Thierry, en lot à part. →
   **Corrigé dans ce lot, décision de Thierry du 15 décembre 2026** (§14.6),
   **puis aligné le 16 décembre 2026 sur le correctif d'octobre**
   (`fix-yield-selecteur-bien`), Exploration comprise (§14.10).

### 12.5 Mesures, contre-épreuve, horloge, téléphone

**APRÈS** (même outil, même compte, `tests/outils/mesurer-pages-outils.js`) :
**12 → 10 appels** au chargement (`/api` 2 → 2, Supabase 8 → 5, `getUser`
2 → 1, dictionnaires 0 → 2) ; octets du dépôt 224 201 → 409 533 (gzip
79 962 → 129 491), le socle V5 commun aux écrans V5. Le lot ajoute 139 clés
`yfs.*` aux trois dictionnaires.

**Tests retargetés, sans perdre une assertion** :
- `tests/yield-ecran.test.js` exécute toujours le VRAI code de rendu de la
  page sur une réponse fabriquée. Il lui donne désormais le vrai moteur i18n
  (`moteurI18nNode`, ajouté à `tests/outils/banc-page.js`, qui lit les vrais
  dictionnaires) et les vrais `tHtml` / `brut` / `jourIso` /
  `moisIso` : chaque phrase française y est affirmée au caractère, rendue.
- `tests/yield-motifs.test.js` lit la source TRADUITE
  (`tests/outils/source-traduite.js`) : les reprises des motifs retirés
  (« N-1 est reconstruit, jamais observé », « période(s) fermée(s) à la
  vente ») sont cherchées dans le texte qui s'affiche.
- `tests/budget-ecran.test.js` compte la page (§12.3 point 7).
- ⚠ Pour garder ces deux phrases au caractère, deux clés françaises gardent
  le « (s) » d'avant au lieu d'un pluriel (`yfs.src_fermees`,
  `yfs.src_hors_reference`) ; l'anglais et l'espagnol accordent.

**Tests nouveaux (4, dans `tests/integration-v5-lot-2.test.js`)** :
- socle, coquille, sous-menu marqué, trois vues en onglets du socle ;
- la page entière en anglais et en espagnol ;
- sécurité (non-régression) : nom du logement, motifs déclarés, événements,
  calendrier scolaire et erreur du serveur restent du texte ;
- non-régression : déclarer une période part au même endpoint, avec le même
  corps, puis relit tout, avec le texte d'avant au caractère.

**Contre-épreuve** : l'arbre de `105c278e` est extrait par `git archive` et
reçoit les outils de test du lot. Les deux tests « LE TEST QUI COMPTE »
**rougissent**. Les deux tests de non-régression **passent**, et c'est voulu :
l'ancien écran faisait déjà juste. Ils sont éprouvés par **mutation** sur le
code du lot, une mutation à la fois :
- `<h2>${ech(d.bien.name)}</h2>` → `<h2>${d.bien.name}</h2>` : le test de
  sécurité rougit ;
- `brut()` posé sur le « manque » du calendrier scolaire : il rougit.

**Horloge décalée**, fichiers touchés et voisins (9 fichiers) : J+60
**149 / 149**, J+200 **149 / 149**. Suite complète, après le rebase sur 2b
corrigé : **8 752 / 8 752**.

**Téléphone** (Chrome sans tête, cadre de 390 px, fr et es, réponse remplie) :
la page ne déborde pas (largeur du document 375). Le seul contenu plus large
que l'écran est la rangée de liens du sous-menu YieldFlow, qui défile dans son
propre conteneur (`.out-yf`), comme sur les écrans 2a et 2b. Les tableaux
défilent dans `.yf-scroll`, comme avant.

### 12.6 Review 1 du sous-lot 2c — rapport tel quel

Brief : arbre `/home/claude/hv5-lot2c-revue` (worktree détaché), branche
`integration-v5-lot-2c`, plage
`e40effbd0627ff35771f6387c30769898b676bfb..f45c53f5658947a662a29d5271a91251c3b788e3`.
**Trace vérifiée avant lecture des constats** : worktree à
`f45c53f5658947a662a29d5271a91251c3b788e3`, sans modification ; les dix
fichiers listés sont ceux de mon `git diff --name-only` ; chaque lieu de
constat est dans cette liste, et les fichiers hors liste sont cités comme
contexte, déclarés comme tels.

> ## Trace
>
> - Arbre : `/home/claude/hv5-lot2c-revue` (worktree détaché, branche `integration-v5-lot-2c`).
> - `git -C /home/claude/hv5-lot2c-revue rev-parse HEAD` donne `f45c53f5658947a662a29d5271a91251c3b788e3`, c'est le SHA attendu.
> - `git status --short` est vide au début, et toujours vide à la fin (les tests ont tourné dans l'arbre ; mutations et sondes ont tourné dans une copie `git archive` sous /tmp, supprimée ensuite).
> - Plage relue : `e40effbd0627ff35771f6387c30769898b676bfb..f45c53f5658947a662a29d5271a91251c3b788e3` (3 commits : a850d987, 92dc8897, f45c53f5).
> - Fichiers du diff : apps/yield/index.html, docs/specs/spec-integration-v5-lot-2.md, shared/i18n/en.json, shared/i18n/es.json, shared/i18n/fr.json, tests/budget-ecran.test.js, tests/integration-v5-lot-2.test.js, tests/outils/banc-page.js, tests/yield-ecran.test.js, tests/yield-motifs.test.js.
> - Aucun fichier api/, lib/, core/, migrations/ ni vercel.json dans la plage. shared/page-outil.js, shared/i18n/i18n.modele.js, shared/ui.css et shared/yieldflow-onglets.js ont été lus comme contexte seulement : ils sont hors liste.
>
> **Contrôles faits, et ce qui est conforme**
>
> 1. **Échappement**
>    - `tHtml` échappe la traduction entière, chaque valeur texte, et aussi les nombres (ils passent dans `esc(t(...))`). Le seul `brut()` de la page est sur `cadrage`, qui est lui-même une sortie de `th`.
>    - Toutes les valeurs venues du serveur ou de l'hôte passent par `ech` ou `th` : nom du logement, motif, libellé, zones, `manque`, `error`, `refus()`, `e.message`, `e.id`, `plusTot`/`hier`.
>    - Aucun `innerHTML` nouveau.
>    - Restent bruts, comme avant : `nomPeriode(r.periode)` (ligne 650) et `e.jours` (ligne 914). Ce sont des clés et des nombres calculés par `/api/yield` (`clePeriode` de dates validées), donc pas un vecteur.
>    - Mutations faites sur une copie, une à la fois : libellé brut, zones brutes, `etat` brut, motif brut, `brut(manque)`, nom brut. Le test sécurité 2c rougit à chaque fois.
> 2. **Parité du fond**
>    - Inchangés au caractère : URL `/api/yield`, `enteteCompte()`, `sansArchives` + `eq('user_id', compte)`, jeton `enCours`, `bienAffiche`, corps du POST, URL du DELETE, `window.confirm`, rechargement complet, ordre des blocs par vue, `droits_ecriture`, `[hidden]` (règle dans ui.css, masquage-hidden 8/8).
>    - Garde `?bien=` : elle n'existe ni dans l'ancien écran ni dans le nouveau, la parité est donc tenue.
> 3. **Français rendu**
>    - J'ai exécuté l'ancien et le nouveau `rendre()` sur une réponse riche (les 8 blocs, alertes, exceptions, événements, 3 vues × 2 variantes) et comparé le texte rendu mot à mot. **0 écart.**
>    - Variables `{…}` identiques entre fr, en et es, sauf `yfs.src_hors_reference` (fr `{v}`, en/es `{n}`), qui est déclarée.
>    - Aucune `{var}` dans un cas de pluriel ICU : les deux pluriels en/es n'emploient que `#`.
>    - 139 clés `yfs.*` dans chaque langue, aucune absente ni inutilisée. Les clés empruntées existent dans les trois langues (`yfm.pct`, `mg.non_calculable_mot`, `cp.enregistrement`, `yfm.*`, `yfnav.aria`). `scripts/i18n-check.js` : 2332 clés partout.
>    - Aucun texte en dur dans le script, aucun hexa dans le `<style>`, et tous les jetons CSS employés existent dans theme.css.
> 4. **Rendu en/es** : aucune accolade, ni `undefined`, ni `NaN`.
> 5. **Tests**
>    - Fichiers lancés : yield-ecran 12/12, yield-motifs 10/10, integration-v5-lot-2 27/27, budget-ecran 16/16, masquage-hidden 8/8, biens-vivants-parite 4/4, integration-v5-lot-1 60/60, pages-non-delegables 38/38, yield-exceptions 25/25, i18n-* 36/36.
>    - Horloge décalée J+60 et J+200 sur les trois fichiers du lot : 0 rouge.
>    - Aucune assertion de yield-ecran ni de yield-motifs n'a été modifiée : seul le banc a changé.
>    - Les 4 tests 2c ont des dents. Rougissent par mutation : l'onglet sans `aria-selected` (test 1), les injections (test 3), la suppression du rechargement après déclaration (test 4).
> 6. **Téléphone**
>    - Mesuré avec le chrome-headless-shell épinglé (révision 1243), fenêtre de 390 px, en fr et en es, réponse remplie et formulaire d'exceptions visible : largeur du document 375, aucun élément ne déborde hors de `.yf-scroll`, `.out-yf` et `.out-onglets`. Les onglets de vue font 44 px de haut.
>    - Accessibilité : `aria-selected` est tenu, la tablist a désormais un `aria-label`, le focus visible vient du socle.
>    - Comme avant (pas une régression) : pas de flèches clavier ni de `aria-controls`/`tabpanel`.
>    - Observation de forme : deux rangées `.seg` identiques se suivent, l'une de liens (sous-menu), l'autre d'onglets (vues).
>
> ## Constats
>
> **1. AUTRE — un pourcentage d'évolution négatif tombant sur un demi-point s'arrondit vers zéro**
> - Où : apps/yield/index.html:1061
> - Défaut : `I18n.num(Math.round(pct))` remplace `pct.toFixed(0)`. Or `Math.round(-12.5)` vaut −12, là où `toFixed` donnait −13. Les positifs ne bougent pas. En plus, `I18n.num` groupe les milliers, ce que l'ancien écran ne faisait pas.
> - Scénario mesuré (ancien et nouveau `rendre()` sur la même réponse) : CA 700 € contre 800 € l'an dernier (variation −0,125). L'ancien écran affiche « -13 % », le nouveau « -12 % ». Une variation de +1 234,5 % passe de « +1235 % » à « +1 235 % ». Le français n'est donc pas identique au caractère, et l'arrondi devient asymétrique entre hausses et baisses.
> - Correction : `I18n.num(pct, { maximumFractionDigits: 0, useGrouping: false })`. Intl arrondit les demis en s'éloignant de zéro, comme `toFixed`, ce qui redonne exactement l'ancien rendu.
>
> **2. AUTRE — les débuts en gras des explications perdent leur couleur**
> - Où : apps/yield/index.html:44
> - Défaut : `.yf-explications strong { color: var(--ink) }` ne touche plus rien, parce que `tHtml` produit `<b>` et non plus `<strong>`. Le socle avait prévu le cas pour `.out-note` (`.out-note strong, .out-note b`), pas cette page.
> - Scénario : environ 25 débuts en gras (« Le N-1 est reconstruit, jamais observé », « Médiane, pas moyenne. »…) s'affichent désormais en gris `--muted` au lieu de l'encre. Ce changement visible n'est pas déclaré au §12.4.
> - Correction : `.yf-explications strong, .yf-explications b { color: var(--ink); }`.
>
> **3. AUTRE — un changement de langue efface en silence une période en cours de saisie**
> - Où : apps/yield/index.html:296
> - Défaut : `document.addEventListener('i18n:changed', () => location.reload())` recharge sans condition. Or cette page écrit : le formulaire Du / Au / Motif des exceptions. Le menu ≡ porte un sélecteur de langue (shared/nav.js, hors liste), et l'ancien écran n'avait aucun chemin de ce genre. C'est le même défaut que le constat 3 de la review 2b, corrigé sur comparables.html.
> - Scénario : l'hôte tape « travaux de toiture » et ses deux dates, ouvre le menu, change de langue. La page recharge et la saisie a disparu, sans un mot.
> - Correction : reprendre la garde de comparables. Si `#yf-exc-motif`, `#yf-exc-debut` ou `#yf-exc-fin` n'est pas vide, `confirm(...)` avant de recharger, avec une clé de texte dans les trois dictionnaires.
>
> **4. AUTRE — le chemin « Supprimer » n'est gardé par aucun test, et une assertion ne peut plus échouer**
> - Où : tests/integration-v5-lot-2.test.js (section « Sous-lot 2c », fin du fichier) et tests/yield-ecran.test.js:190
> - Défaut :
>   - Le lot a retraduit la confirmation et les deux messages de suppression, mais rien ne vérifie la confirmation, l'URL du DELETE, le rechargement ni le message rendu.
>   - Dans yield-ecran.test.js:190, la regex `/Périodes écoulées\s*:\s*<strong>0/` cherche `<strong>`, alors que le total est désormais en `<b>`. Elle était déjà sans effet sur ses données (en pilotage, ces deux mois à venir sont filtrés), et elle ne peut plus rien attraper.
> - Scénario mesuré : j'ai retiré `if (!window.confirm(t('yfs.exc_confirmer'))) return` dans une copie. Résultat : integration-v5-lot-2 27/27, yield-ecran 12/12, yield-motifs 10/10, budget-ecran 16/16, yield-exceptions 25/25. Tout reste vert.
> - Correction :
>   - Ajouter un test 2c « supprimer » calqué sur celui du POST. Avec `confirm` qui rend `false` : aucun fetch. Avec `true` : DELETE sur `/api/yield-exceptions?property_id=B1&id=e1`, la synthèse relue une fois, le texte « Période supprimée — la référence a été recalculée. » au caractère, et le texte de la confirmation vérifié.
>   - Écrire la regex `<(?:strong|b)>0`, et lui donner une ligne écoulée dont `ecoulees.length === 0` (un mois en cours en exploration) pour qu'elle porte vraiment.
>
> **5. AUTRE — préexistant, hors périmètre (parité respectée), à signaler à Thierry : en Pilotage et en Bilan, changer de logement ne recharge rien**
> - Où : apps/yield/index.html:318-329 (aucun écouteur `change` sur `#yf-bien`) ; le commentaire de tests/budget-ecran.test.js:247-248 dit l'inverse.
> - Défaut :
>   - « Afficher » est masqué hors Exploration, et seuls « Année » et les onglets déclenchent `charger()`. Un changement de logement laisse donc à l'écran les chiffres du précédent.
>   - Si l'hôte déclare une période ensuite, il lit « Le logement sélectionné a changé : affichez-le d'abord. » alors qu'aucun bouton « Afficher » n'est visible.
> - Scénario mesuré (sonde jsdom, deux logements, ancien et nouvel écran) : après passage de B1 à B2 dans la vue par défaut, 1 lecture `/api/yield` avant comme après, le titre reste « B1 », et « Afficher » est masqué. Comportement identique dans l'ancien écran.
> - Correction (pas dans ce lot, qui est tenu à la parité) : ajouter `el('yf-bien').addEventListener('change', …)` avec les gardes de `changerVue` (pas d'appel si le bouton est désactivé). Corriger tout de suite le commentaire de budget-ecran (« au changement de vue ou de logement »), qui est faux.
>
> **6. AUTRE (mineur) — trois traductions qui se lisent mal**
> - Où : shared/i18n/en.json et shared/i18n/es.json
> - Défaut et correction :
>   - en `yfs.ev_horizon` se termine par un fragment, « To reimport before that date. ». Proposé : « It must be reimported before that date. »
>   - en `yfs.src_fermees_pilotage` : « this is the first thing to do » n'a pas de référent une fois la phrase rendue (« No price can sell there: this is the first thing to do… »). Proposé : « reopening them is the first thing to do… ».
>   - es `yfs.du`/`yfs.au` : « Del » / « Al », en libellés de champs isolés, sonnent mal. Proposé : « Desde » / « Hasta ».
> - Pas de contresens relevé ailleurs. Les motifs du moteur (« Fermé à la vente », « référence élargie ») restent en français dans les phrases en/es, comme le déclare le §12.4.
>
> Constats de sécurité : 0

### 12.7 Correctifs de la review 1 (2c) — sans nouvelle review

**Zéro constat de sécurité : les correctifs se font sans seconde review.**

| constat | correctif | test |
|---|---|---|
| 1 | `I18n.num(pct, { maximumFractionDigits: 0, useGrouping: false })` : l'arrondi et l'écriture d'avant (« -13 % », « +1235 % ») | rendu : −12,5 % → « -13 % », +1234,5 % → « +1235 % » |
| 2 | `.yf-explications strong, .yf-explications b` à l'encre | source |
| 3 | `i18n:changed` demande avant de recharger si Du, Au ou Motif est rempli (clé `yfs.langue_perte`) ; §12.4 point 6 | rendu : sans saisie → recharge sans question ; saisie → question, refus garde la page et la saisie |
| 4 | test « supprimer » (refus : rien ne part ; accord : DELETE `/api/yield-exceptions?property_id=B1&id=e1`, relecture, message d'avant) ; regex `<(?:strong\|b)>0` et un cas Exploration à mois EN COURS où elle porte | voir ci-dessous |
| 5 | **non corrigé, par parité** : §12.4 point 7, décision pour Thierry ; le commentaire faux de `tests/budget-ecran.test.js` est corrigé | — |
| 6 | en « It must be reimported before that date. », « reopening them is the first thing to do… » ; es « Desde » / « Hasta » | — |

**Contre-épreuve** (arbre de `f45c53f5` par `git archive`, tests du correctif
copiés dedans) : les tests des constats 1, 2 et 3 **rougissent**. Les deux
tests du constat 4 y **passent**, et c'est voulu : ils couvrent un
comportement juste mais non gardé. Ils sont éprouvés par **mutation** sur le
code corrigé, une à la fois :
- retirer la confirmation de `supprimerException` → le test « supprimer »
  rougit ;
- remplacer la relecture par `const rendu = true` → il rougit ;
- faire porter le total sur `source.length` au lieu de `ecoulees.length` → le
  test « aucune période écoulée » rougit.

## 14. Reprise du 15 décembre 2026 — une branche, mise à jour sur `main`

(Le §13, spec seule de « Prédiction de prix », vit sur `integration-v5-lot-2d`
et n'est pas repris : Thierry a exclu cet écran du chantier le 14 décembre
2026, « elle est traitée dans Calendrier ».)

**Ce qui s'est passé.** Les sous-lots 2a, 2b et 2c ont été remis le
15 novembre, relus et corrigés, puis ne sont jamais entrés dans `staging`. Le
15 décembre, au chantier « passage des pages en V5 », Thierry a choisi les
écrans YieldFlow, puis décidé que le fil logements reprend ces branches, lot 1
compris. Le fil Calendrier tient `apps/yield/evenements.html` et
`shared/yield-evenements.css`, et n'y prend pas part.

**La forme de la remise.** Une seule branche, `pages-v5-yieldflow`, partie de
`integration-v5-lot-2c` (`279ab858`, qui contient 1, 2a et 2b), dans laquelle
`main` (`f54262c3`) est fusionné. Pas de réécriture : les commits relus en
novembre restent ceux de l'historique, et la relecture de la reprise porte
sur la fusion. Quatre branches remises une à une n'auraient plus de sens : le
lot 1 n'a plus d'écran (ci-dessous), et 2a, 2b, 2c partagent les mêmes
fichiers communs.

### 14.1 Le lot 1 n'a plus d'écran

Les quatre pages du lot 1 sont des **redirections dans `main`** : connexions
et abonnement vers `/settings` (Réglages V5, étapes 2a et 2b), serrures vers
`/logements` et SMS vers la rubrique Brevo de `/settings` (étape 3). Leur
version de novembre est abandonnée, celle de `main` gardée telle quelle. Ce
qui survit du lot 1, parce que les écrans YieldFlow l'emploient :
`shared/page-outil.js` (`monterCoquille`, `tHtml`, `brut`, `esc`,
`listeLocale`, `jourIso`, `moisIso`, `formaterDate`), le bloc `out-` de
`shared/ui.css` et le banc `tests/outils/banc-page.js`.

### 14.2 La fusion, fichier par fichier

| Fichier | Conflit | Résolution |
|---|---|---|
| `apps/serrures/index.html`, `apps/sms/index.html`, `pages/connexions.html`, `pages/abonnement.html` | oui | **version de `main`** (redirections) |
| `tests/expediteur-email.test.js`, `tests/inbound-email.test.js` | oui | **version de `main`** : le lot 1 les avait reciblés sur sa page Connexions, qui n'existe plus |
| `tests/nav-i18n-cles.test.js` | oui | **version de `main`** : 15 clés, aucune section « Outils » |
| `shared/nav.js` | oui | **version de `main`** : le menu ≡ a perdu la section « Outils » (Réglages V5, étape 3), et avec elle la liste `HSNav.outils` du lot 1 |
| `shared/page-outil.js` | non | `monterCoquille` ne passe plus `outils:` au menu ≡ |
| `shared/temperature-calendrier.js` | oui, 4 blocs | **les deux** : les traductions du lot, plus le repère des niveaux de `main` (`--tc-repere`, palette bleue du 30 novembre) aux mêmes 9 endroits |
| `apps/yield/marche-global.html` | oui | **version du lot** ; le seul changement de `main` — les années et les barres passées en gris le 30 novembre — est porté par les jetons `--yf-annee-*` / `--yf-barre*` de `shared/theme.css`, aux valeurs de `main` au caractère (`#ABABAB`, `#6B6B6B`, `#1A1A1A`, `#D6D6D6`) |
| `shared/ui.css` | oui | **les deux** : la feuille de `main`, plus les 237 lignes du bloc `out-`, placées AVANT la page Charges (`tests/charges-page.test.js` lit le dernier bloc téléphone et doit y trouver le sien) ; la copie des cinq niveaux `.out-pont .n-*` resynchronisée sur `public/style.css` (`n-tres-haut`, palette bleue) |
| `tests/budget-ecran.test.js` | oui | **les deux** : l'entrée Réservation directe de `main` et les cinq écrans YieldFlow ; les quatre pages du lot 1 sortent |
| `shared/i18n/{fr,en,es}.json` | non (doublons) | **recomposés** : la version de `main` (2 505 clés) + les 604 clés des écrans YieldFlow (`tc`, `yfs`, `cp`, `yfnav`, `yfm`, `mt`, `mc`, `mg`), aucune collision. Les 265 clés du lot 1 sortent : 14 `serrures.*` doublaient celles de `main` (fiche du logement), les autres n'ont plus de page |
| `shared/yieldflow-onglets.js` | non | « Vos événements » mène à `/apps/yield/evenements`, comme l'ancienne barre latérale depuis le 25 novembre (`541f0360`) |
| `tests/integration-v5-lot-1.test.js` | — | **supprimé** (58 tests sur 60 visaient les quatre pages ou la section « Outils ») ; ceux qui portent sur du code vivant passent dans `tests/page-outil.test.js` |
| `tests/integration-v5-lot-2.test.js` | — | menu ≡ sans section « Outils » (deux tests) ; adresse de « Vos événements » ; années du marché global en gris |

### 14.3 Ce que la reprise ne change pas

Le fond des cinq écrans : leurs appels, leurs gestes, leurs états, leur
inventaire (§3, §11.1, §12.1). Trois points laissés à Thierry en novembre ont
été tranchés le 15 décembre (§14.6) ; les autres (§11.4, §12.4 points 1 à 6 :
ce qui reste en français parce que l'API l'écrit) ne demandent pas de
décision.

### 14.4 Mesures

Les mesures AVANT et APRÈS de novembre (§6 bis, §6 ter, §11.5, §12.5) ont un
mois : la production a changé sous les anciennes pages (menu, palette). Elles
se reprennent à la recette, en production pour AVANT et sur `staging` pour
APRÈS, en Resource Timing. ⚠ L'outil du banc
(`tests/outils/mesurer-pages-outils.js`) rendait « 0 appel » depuis que les
modules de `main` importent `lireSession` et `estAppAndroid` : réparé, et il
refuse désormais une mesure incomplète (§14.7, constat 3).

### 14.5 Relecture 1 de la reprise (15 décembre 2026, rapport reproduit tel quel)

Archivé aussi dans `/home/claude/revues/pages-v5-yieldflow-relecture-1.md`.
Les titres de niveau 2 du rapport sont descendus au niveau 4 pour tenir dans
cette section ; le texte est inchangé.

(rapport de l'agent de review, reproduit tel quel — 15 décembre 2026)

**Arbre lu :** `/home/claude/hotesmart-yf-v5`, branche `pages-v5-yieldflow`, HEAD = `3161c64db68f599760d10898530f217ab432dbc1`. Parents : `279ab858…` et `f54262c344f6eb70b1036e8e09d28dbf863558c5`. La base de fusion est `082d376e85c644687efb57d13101a13e311ebb67`. La plage relue est `f54262c3..3161c64d`, soit 32 fichiers.

**CONSTAT DE SÉCURITÉ : non**

**La branche ne peut pas partir en l'état : la suite complète rend 11 153 tests, 11 152 verts et 1 rouge.**

#### Constats

**1. Bloquant : la fusion fait rougir une garde de `main`, et à moitié en silence**
- **Lieu :** `apps/yield/marche-global.html:26-27` et `shared/theme.css:182-186`.
- **Scénario :** la page déclare maintenant `--mg-n: var(--yf-annee-n)`. Le test de `main` `tests/palette-bleue-prediction.test.js`, ligne 94 (hors plage), exige `--mg-n: var(--text)`. Il échoue sur « l'année N est à l'encre ».
- **Mesure :**
  - Le test rougit aussi lancé seul.
  - Avec la page de `main` posée dans une copie de l'arbre, il est vert : c'est donc la fusion qui le casse.
  - Il y a pire. Sa première moitié (« aucune année en bleu ») ne lit que les hexas écrits dans la page, et la page n'en a plus. Je l'ai vérifié : en remettant N-2 et N en bleu dans `theme.css` (`#9DB9E3`, `#1E3F73`) et en élargissant seulement l'assertion finale, le test passe à 4/4 verts.
- **Correction :** recibler le test pour qu'il lise la vraie valeur des jetons `var(--yf-*)` dans `shared/theme.css` avant de contrôler la teinte, et qu'il exige l'encre pour N (`#1A1A1A`). Il ne faut pas juste élargir la regex (REVIEW.md règle 17). J'ai écrit et éprouvé cette version dans `/tmp` : verte sur `3161c64d`, rouge sur les deux mutations.

**2. Moyen : une garde encore utile a été supprimée sans être portée**
- **Lieu :** `shared/ui.css:2733` (`.out-page .menu { top: calc(64px + var(--bandeau-h, 0px)) }`) et `tests/page-outil.test.js`.
- **Scénario :** le test du lot 1 « au téléphone, le menu ≡ s'ouvre SOUS le bandeau d'incitation » (constat 1 de sa review) est parti avec `tests/integration-v5-lot-1.test.js`. Or les cinq écrans YieldFlow portent `out-page` et appellent le bandeau (par exemple `apps/yield/marche.html:172`).
- **Mesure :** règle retirée dans une copie, les 59 fichiers de test qui touchent `ui.css`, `out-` ou le bandeau restent verts (1 828/1 828). Le §14.2 dit que les tests sur du code vivant sont passés ; celui-ci n'y est pas.
- **Correction :** le porter dans `tests/page-outil.test.js`. Il doit contrôler la règle téléphone, le `top: 64px` du socle, et la classe `out-page` sur les cinq écrans.

**3. Moyen-faible : l'outil de mesure que le §14.4 désigne ne mesure plus rien de juste**
- **Lieu :** `tests/outils/mesurer-pages-outils.js:97` et `:99`.
- **Scénario :**
  - Ligne 97 : l'outil ne fournit pas `lireSession`, que `auth-guard.js` de `main` importe. `requireAuth` lève, et l'outil affiche « 0 appel /api » sur les cinq écrans.
  - Ligne 99 : il ne fournit pas `estAppAndroid`, que le bandeau de `main` importe. Le bandeau lève sans message (la page l'avale par `.catch`), et ses 3 lectures Supabase ne sont plus comptées.
- **Mesure sur `marche.html` :**

  | État de l'outil | Résultat |
  |---|---|
  | Tel quel | 0 appel `/api` |
  | Avec `lireSession` seul | 6 requêtes, dont 2 lectures Supabase |
  | Avec les deux | 10 requêtes, dont 5 lectures Supabase (les chiffres de novembre) |

- **Correction :** fournir les deux à l'outil, et lui faire refuser de rendre une mesure quand un module lève (REVIEW.md règle 16).

**4. Faible, décision produit pour Thierry : le bandeau d'incitation**
- **Lieu :** `renderOnboardingBanner()` dans les cinq écrans (`comparables.html:408`, `index.html:313`, `marche-global.html:202`, `marche-temperature.html:123`, `marche.html:172`).
- **Constat :** ce sont désormais les seuls écrans V5 qui l'affichent. `main` ne l'a mis sur aucun autre, y compris Réservation directe et Prestataires passés en V5 en décembre.
- **Conséquence :** un texte en français seul avec « Voir les offres », et 3 lectures de base en plus à chaque chargement. C'est le point §8.3 resté ouvert, qu'il faut maintenant trancher face à la façon de faire de `main`.

**5. Faible : du code et du style sans emploi partent en production**
- 60 des 75 classes du bloc `out-` n'ont aucun utilisateur, soit environ 18 Ko de `shared/ui.css`, une feuille que chargent tous les écrans V5. Sont concernés entre autres : cartes, états, étapes, fenêtres, le pont `.out-pont .btn`, et les alias `--green` / `--radius` de l'assistant de connexion.
- Même chose pour `poserEtat` et `afficherRetour` (`shared/page-outil.js:56` et `:66`).
- **Correction :** trier, ou inscrire en dette avec une date.

**6. Documentation**
- `docs/specs/spec-integration-v5-lot-2.md:122` (§3.4) et §2 (lignes 37-38) disent encore « YieldFlow dans les Outils du menu ≡ ». L'inventaire doit dire : « retiré par `main` (Réglages V5, étape 3) ; accès par Calendrier et la rangée d'onglets ».
- `shared/README-ui-v5.md` décrit encore le pont `.out-pont` « pour l'assistant de connexion des plateformes », dont la page n'existe plus.

#### Ce qui a été vérifié et tient

- **Rien de `main` n'est perdu**, contrôlé sur chaque fichier modifié des deux côtés :
  - `shared/ui.css` : +243/-0 par rapport à `main`, bloc `out-` placé avant « PAGE CHARGES ».
  - `shared/theme.css` : +41/-0.
  - Dictionnaires : les 2 505 clés de `main` sont toutes présentes à valeur identique, plus 604 clés YieldFlow, aucune collision. Les 251 clés du lot 1 sorties, plus les 14 clés `serrures` déjà dans `main`, font bien les 265 annoncées.
  - `tests/budget-ecran.test.js` : +30/-0, toutes les entrées de `main` restent.
  - `tests/logement-nouveau-dom.test.js` : les tests des heures du logement de `main` sont intacts.
  - `shared/temperature-calendrier.js` : le bloc de styles est identique à `main` au caractère, et le repère des niveaux est présent sur ses cinq usages.
  - `marche-temperature-page` garde le repli `#1C3A5A` de `main`, `v2-marche` garde `comparables-nuits.js`.
  - Les gris du marché global sont repris au caractère, y compris `#6B6B6B` et `#1A1A1A`, qui sont les valeurs de `--text2` et `--text` dans `public/style.css`.
- **Les cinq écrans sont identiques à l'octet à `279ab858`** (la version relue en novembre). Côté code, seuls `page-outil.js` (plus d'`outils:`) et `yieldflow-onglets.js` (adresse de « Vos événements ») changent.
- **Les écrans fonctionnent avec les modules actuels de `main` :**
  - Aucun fichier dont dépendent leurs endpoints n'a été modifié par `main`, sauf trois modules de notification : les contrats d'API sont inchangés.
  - `compte-courant`, `biens-vivants`, `error-handler`, `i18n.js` n'ont pas changé depuis la base.
  - `nav.js`, `auth-guard.js` (qui peut rendre `null` hors connexion ; les pages s'arrêtent alors) et le bandeau sont compatibles. Le banc qui charge le vrai `nav.js` de `main` est vert.
- **Droits :**
  - Les écrans restent délégables.
  - Les logements sont filtrés sur le compte courant et sans les archivés, et `?bien=` est vérifié contre cette liste.
  - Chaque appel porte l'en-tête du compte.
  - Les écritures sont gardées côté serveur : `yield-exceptions` et `marche-comparables` exigent `reglages`/`write`.
- **Sécurité :**
  - Tout texte traduit du calendrier commun passe par l'échappement ; les usages de `tHtml` et `brut()` ont été inspectés ; le test de sécurité de `rendreRiche` est porté.
  - Dictionnaires YieldFlow, dans les trois langues : aucun emoji, `**` et `` ` `` équilibrés, aucune adresse dans une traduction.
  - Aucun secret dans le diff.
- **Les nouvelles gardes de la fusion mordent** :

  | Mutation | Résultat |
  |---|---|
  | Ancienne adresse de « Vos événements » | 2 rouges |
  | Année N repassée en bleu | 1 rouge |
  | `outils:` repassé à la coquille | 1 rouge |
  | Appel de la coquille retiré | 1 rouge |

- **Règles du dépôt :**
  - `node scripts/i18n-check.js` passe (3 109 clés dans chaque langue). Les 580 clés employées existent toutes, y compris les clés composées.
  - Aucun hexa dans les écrans, `page-outil.js` et les onglets ; l'icône `i-menu` existe.
  - Contraste des cinq niveaux avec l'encre V5 : au moins 6,39:1 en texte sombre, 6,82:1 en blanc.
  - Le test `[hidden]` et la police V5 sont verts.
- **Horloge décalée** à J+0, J+60 et J+200 sur les 15 fichiers de test touchés (280 tests) : aucun vrai rouge. Le seul rouge est un artefact de la copie sans `.git`, et le même test est vert dans l'arbre.
- **Hors fusion, sans régression :** le jeton de session est lu une fois au chargement, comme dans les anciennes pages de `main`.

#### Fichiers lus

- **Dans la plage :** les 5 écrans de `apps/yield/`, `shared/page-outil.js`, `shared/yieldflow-onglets.js`, `shared/temperature-calendrier.js`, `shared/theme.css`, `shared/ui.css`, `shared/i18n/{fr,en,es}.json`, `shared/README-ui-v5.md`, `docs/specs/spec-integration-v5-lot-{1,2}.md`, `tests/page-outil.test.js`, `tests/integration-v5-lot-2.test.js`, `tests/budget-ecran.test.js`, `tests/logement-nouveau-dom.test.js`, `tests/palette-niveaux.test.js`, `tests/marche-temperature-page.test.js`, `tests/v2-marche-aucune-ecriture-calendrier.test.js`, `tests/outils/banc-page.js`, `tests/outils/mesurer-pages-outils.js`.
- **Lus à part, sans en faire le lieu d'un constat :**
  - Tests : `tests/palette-bleue-prediction.test.js`, `tests/nav-i18n-cles.test.js`, `tests/integration-v5-lot-1.test.js` (à `279ab858`).
  - Modules communs : `shared/nav.js`, `components/auth-guard.js`, `components/onboarding-banner.js`, `shared/supabase.js`, `shared/app-android.js`, `shared/compte-courant.js` et `shared/biens-vivants.js` (leurs exports).
  - Écrans et styles : `apps/yield/evenements.html`, `pages/calendrier.html`, `components/sidebar.js`, `public/style.css`.
  - Endpoints et outils : les gardes de `api/yield-exceptions.js` et `api/marche-comparables.js`, `scripts/i18n-check.js`.
  - Documentation : `docs/specs/spec-palette-niveaux-bleue.md`, `docs/specs/spec-pages-v5.md`, `REVIEW.md`.
- Les mutations ont été faites dans `/tmp/rv/arbre`, une copie tirée par `git archive`.

```
$ git -C /home/claude/hotesmart-yf-v5 status --short
?? node_modules
```

### 14.6 Décisions de Thierry du 15 décembre 2026

| Question | Décision |
|---|---|
| « Tarification dynamique » : changer de logement ne recharge rien en Pilotage et en Bilan (§12.4 point 7) | **Corriger dans ce lot** : le changement de logement relit l'écran, avec les gardes de `changerVue` ; en Exploration, rien ne change (« Afficher »). ⚠ Remplacé le 16 décembre 2026 (§14.10) : Exploration comprise, une seule garde |
| Le bandeau d'incitation sur ces écrans (§8 point 3) | **Le retirer de ces écrans**, comme sur les autres écrans V5 ; il reste sur les anciennes pages |
| Les couleurs du marché et des comparables entrées dans la charte (§8 point 1) | **Validé** |

### 14.7 Correctifs de la relecture 1 et décisions, sans nouvelle relecture des constats

**Aucun constat de sécurité.** Les constats se corrigent sans nouvelle
relecture (règle « une review par commit ») ; les décisions de Thierry (§14.6)
sont du code neuf, relu avec les correctifs par la relecture 2, la dernière
(deux relectures sans constat de sécurité).

| Constat | Correctif |
|---|---|
| 1. Garde de `main` rouge, et à moitié vide | La page écrit N et N-1 comme `main` (mêmes noms de variables ; les valeurs, elles, deviennent l'encre V5 — relecture 2, constat 4, §14.9) : `--mg-n: var(--text)`, `--mg-n1: var(--text2)` — l'encre, par le pont vers `--ink` et `--muted` du socle V5. Les jetons `--yf-annee-n` et `--yf-annee-n1` sortent de la charte. Le test de `main` remonte désormais chaque `var(--…)` jusqu'à sa valeur (charte, pont, ancien socle) avant de contrôler la teinte : il rougit sur trois mutations (jeton N-2 en bleu, N-1 vers `--info`, alias du pont vers un niveau). |
| 2. Garde du bandeau perdue | Sans objet : le bandeau est retiré (§14.6), et avec lui la règle `--bandeau-h`. Remplacée par une garde : aucun écran V5 YieldFlow ne charge le bandeau, et le bloc `out-` ne décale plus le menu. |
| 3. Outil de mesure faux | L'outil fournit `lireSession` et `estAppAndroid`, et confronte chaque module qu'il évalue à ses propres `import` : un nom non fourni arrête la mesure (« mesure refusée », code de sortie 1, aucun chiffre). Une page qui lève aussi. |
| 4. Bandeau d'incitation | Décision de Thierry : retiré (§14.6). |
| 5. Code et style sans emploi | **Trié.** Le bloc `out-` passe de 18 112 à 6 418 octets (bornes du test ; chiffre corrigé à la relecture 2, constat 9) : 60 classes sans emploi et les alias de l'assistant de connexion (`--bg2`, `--green`, `--radius`, `--radius-lg`) sortent. `poserEtat` et `afficherRetour` sortent de `shared/page-outil.js`. Nouvelle garde : chaque classe du bloc doit être employée par un fichier du front. |
| 6. Documentation | §2 et §3.4 disent le retrait de la section « Outils » et du bandeau ; `shared/README-ui-v5.md` décrit le bloc trié et le pont réel. |

**Décision 1, mesurée** : un test monte l'écran, change de logement en
Pilotage puis en Bilan (une relecture chacun, du bon logement), vérifie qu'une
déclaration de période part alors sur le logement affiché, et qu'en
Exploration rien ne part avant « Afficher ». Deux mutations le rougissent
(écouteur retiré ; garde d'Exploration retirée). (L'Exploration a changé le
16 décembre 2026 : §14.10.)

**Mesure du banc après correctifs** (outil réparé, réponses minimales) :
« Le marché » et « Tarification dynamique » font 6 requêtes au chargement
chacun — 2 appels `/api`, 2 lectures Supabase, 2 dictionnaires —, contre 10
pour « Le marché » avec le bandeau (mesure de la relecture). Les mesures en
conditions réelles se prennent à la recette (§14.4).

### 14.8 Relecture 2 de la reprise (15 décembre 2026, rapport reproduit tel quel)

(rapport de l'agent de review, reproduit tel quel — 15 décembre 2026)

**Arbre lu :** `/home/claude/hotesmart-yf-v5`, branche `pages-v5-yieldflow`, HEAD = `4f33a8d1a8a476530dd29c83f0669633cb1a1546`. Plage relue : `3161c64d..4f33a8d1`, soit 15 fichiers. Toutes les mutations ont été faites dans `/tmp/rv2/arbre`, une copie tirée par `git archive`.

**CONSTAT DE SÉCURITÉ : non**

La suite complète rend **11 156 tests, 0 rouge**. Dans la copie, 3 tests sont rouges parce qu'il n'y a pas de `.git` ; relancés dans l'arbre (ils ne font que lire git), ils passent à 16/16.

## Constats

**1. Moyen. Un changement de logement fait pendant une lecture est ignoré, et le défaut que la décision devait fermer revient.**
- **Lieu :** `apps/yield/index.html:366`, la ligne `if (el('yf-charger').disabled) return` dans `changerBien`.
- **Cause :** `charger()` désactive le bouton dès son départ (ligne 443).
  - Dans `changerVue`, cette garde passe parce que `appliquerVue()` remet d'abord `disabled = false` en Pilotage et en Bilan.
  - `changerBien` n'appelle pas `appliquerVue()`. Pendant une lecture en cours, la garde voit donc le bouton désactivé et sort sans recharger.
- **Scénario :** en Pilotage, l'hôte change de logement pendant la première lecture. Ou bien il passe B1 → B2 → B3 avec les flèches du clavier : chaque appui déclenche un `change`.
- **Mesure :** un banc dans `/tmp` qui retient la réponse de `/api/yield`.
  - Lectures faites : `['B1']`, alors que le sélecteur est sur B2. Les chiffres de B1 s'affichent sous le nom de B2.
  - Une déclaration de période répond « Le logement sélectionné a changé : affichez-le d'abord. », sans bouton pour le faire.
  - B1 → B2 → B3 : lectures `['B1','B2']`, B3 n'est jamais lu.
  - En Bilan, un changement d'année suivi d'un changement de logement : B2 n'est jamais lu.
- **Le test ajouté ne voit pas ce cas.** Il rougit bien sur quatre mutations : écouteur retiré, garde d'Exploration retirée, écran de `3161c64d`, écouteur branché sur `charger`. Mais aucune de ses requêtes n'est en vol au moment du changement.
- **Correction :** supprimer la ligne 366. En Pilotage et en Bilan, elle ne protège rien : l'étendue ne concerne que l'Exploration, qui sort déjà ligne 364, et le jeton `enCours` règle les courses.
  - Mesuré : avec cette ligne retirée, les 3 scénarios passent, et `integration-v5-lot-2` + `budget-ecran` restent à 44/44.
  - Ajouter le test « réponse retenue » de `/tmp/rv2/scripts/course.test.js`.

**2. Faible-moyen. L'outil de mesure ne peut pas mesurer « Choisir vos comparables », et ce refus masque les autres écrans.**
- **Lieu :** `tests/outils/mesurer-pages-outils.js:101` (`injecter`) et `:185`.
- **Mesure :** lancé sur les cinq écrans, l'outil s'arrête sur « MESURE REFUSÉE — comparables : jetons de couleur absents de la charte » (sortie 1), et aucun chiffre ne sort pour les quatre autres.
- **Cause :** jsdom ne suit pas `<link>`, donc `lireCouleurs` lit des jetons vides et l'écrit avec `console.error`. Le banc de `tests/integration-v5-lot-2.test.js` injecte la charte en `<style>` ; l'outil ne le fait pas.
- **Correction mesurée :** injecter `shared/theme.css` de la même façon dans `injecter`. Comparables est alors mesuré à 6 requêtes, sortie 0.

**3. Faible. `importsDe` ne lit pas toutes les formes d'import.**
- **Lieu :** `tests/outils/mesurer-pages-outils.js:86-93`.
- **Formes qui échappent au contrôle :** `import * as NS from`, `import D, * as NS from` (même `D` est perdu) et les imports indentés rendent `[]`. `sansImports` du banc les retire pourtant tous.
- **Faux refus :** un commentaire entre les accolades produit un nom `"// note\n b"`. Ce refus est bruyant, donc sans danger.
- **Module non contrôlé :** `shared/page-outil.js` et les modules YieldFlow passent par `evaluerModule`, sans contrôle.
- **Portée :** aucune forme manquée n'existe aujourd'hui dans les modules évalués, la faille est latente.
- **Le refus marche :** mutation `lireSession` retiré → « mesure refusée : components/auth-guard.js importe lireSession ».
- **Correction :** reconnaître `* as` et l'indentation (`^[ \t]*import`), et passer aussi les autres modules par `evaluerExige`.

**4. Faible. Les années N et N-1 du marché global changent de couleur, et la spec ne le dit pas.**
- **Lieu :** `apps/yield/marche-global.html:29` et `shared/theme.css:175-182`.
- **Ce qui change :** sur `main`, `--text` et `--text2` valaient `#1A1A1A` et `#6B6B6B` (`public/style.css`). Par le pont, ils valent maintenant `--ink #222222` et `--muted #717171`.
- **Mesure :** le contraste entre N-1 et N-2 passe de 2,32 à 2,13:1. N-1 sur blanc passe de 5,33 à 4,88:1.
- **Contradiction avec la spec :** le §14.7 dit « comme main », et le §8 point 1 « aucune couleur ne change », marqué validé.
- **Correction :** l'écrire au §14.7 pour Thierry, ou garder les deux valeurs d'avant en jetons.

**5. Faible. Le test renforcé de la palette laisse passer quatre cas.**
- **Lieu :** `tests/palette-bleue-prediction.test.js:119-128`.
- **Mutations qui le rougissent :** N-2 en bleu à 6 chiffres, N-1 → `--info`, alias du pont vers un niveau, `--muted` rendu bleu, repli bleu dans `var()`, jeton N-2 → `--niveau-3`.
- **Mutations qui passent :**
  - un bleu écrit sur 3 chiffres (`#39F`) ;
  - un bleu sur 8 chiffres ;
  - un bleu en `rgb()` ;
  - un alias qui ne se résout pas. Ce dernier cas est rattrapé par `integration-v5-lot-2`.
- **Correction :** refuser toute valeur terminale qui n'est pas un hexa à 6 chiffres, et tout alias sans définition.

**6. Faible. La garde « chaque classe est employée » donne des faux verts et des faux rouges.**
- **Lieu :** `tests/page-outil.test.js:142-158`.
- **Ce qui marche :** une classe morte ajoutée au bloc la rougit.
- **Faux vert :** la même classe, simplement citée dans un commentaire `.js`, passe. `.out` ne peut jamais être déclarée orpheline, puisque le mot « out » suffit.
- **Faux rouge :** une classe construite par concaténation (`'out-etat--' + type`, exactement le motif de `poserEtat`) est déclarée orpheline à tort.
- **La garde du bandeau, elle, mord :** l'import remis rougit, et la règle `--bandeau-h` remise rougit.

**7. Faible. Des règles sans emploi restent dans le bloc trié.** Le commentaire du bloc et le README disent pourtant « ne restent que les règles qu'un écran emploie ».
- **Lieu :** `shared/ui.css:2517`, `:2519-2521`, `:2549-2550`.
- **Règles concernées :** `.out-pont .btn:not([class*="btn--"])`, `.out-pont .btn.btn-primary`, `.out-note strong`, `.out-note ol/ul`, `.out-note p`, `.out-note p + p`.
- **Pourquoi elles sont mortes :**
  - aucun `.btn` sans modificateur ni `btn-primary` dans les cinq écrans et leurs modules ;
  - `rendreRiche` ne produit que `<b>`, `<code>` et `<a>`.
- La garde ne contrôle que les classes, pas les règles : elle ne peut pas les voir.

**8. Faible. Une période en cours de saisie s'efface sans prévenir quand on change de logement.**
- **Lieu :** `apps/yield/index.html:363`.
- `charger()` remplace le formulaire. C'était déjà le cas pour un changement de vue ou d'année.
- Le changement de langue, lui, demande confirmation (`yfs.langue_perte`). À trancher ; défendable, puisque la saisie portait sur l'ancien logement.

**9. Documentation.**
- `shared/page-outil.js:4-9` annonce encore « dire l'état d'un service, afficher le retour d'un geste ».
- Le §14.7 donne 17 574 → 6 363 octets. Avec les bornes du test, je mesure 17 982 → 6 328 caractères (18 112 → 6 418 octets). Le chiffre de 35 sélecteurs est exact.

## Ce qui a été vérifié et tient

- **Les classes retirées :**
  - Les 63 classes retirées n'apparaissent nulle part dans `apps`, `pages`, `shared`, `components`, `public`, `api` ou `lib`, y compris dans les JSON.
  - Seule `out-page` reste, comme repère dans les cinq écrans, exigé par les tests.
  - Aucune construction dynamique `out-…`.
  - `poserEtat` et `afficherRetour` n'existent plus qu'en homonymes locaux, sans rapport (`pages/biens.html`, `pages/book.html`).
- **Les alias retirés du pont :** pour chaque écran, j'ai parcouru tous les modules qu'il charge. Aucun `var()` sans définition, et aucun ne lit `--bg2`, `--green`, `--radius` ou `--radius-lg`. Seul `apps/yield/prix.html` les lit, et il charge `public/style.css`.
- **Le bandeau et sa règle :**
  - `out-page` n'est porté que par les cinq écrans, et aucun autre écran V5 n'appelle le bandeau.
  - Sans `--bandeau-h`, le menu du socle s'ouvre à `top: 64px`, comme avant.
  - Le marquage « application Android », effet de bord du bandeau, est aussi fait par `shared/nav.js`, que les cinq écrans chargent.
- **Les cinq niveaux copiés :** le test d'égalité reste mordant malgré le reformatage des sélecteurs. Il compare le corps des règles, et le sélecteur tolère les espaces.
- **La mesure du banc :** marché 6, marché global 7, température 6, synthèse 6 requêtes. Cela concorde avec le §14.7.
- **Contre-épreuve à horloge décalée** à J+0, J+60 et J+200 sur les 4 fichiers de test touchés : 0 rouge.
- **Règles du dépôt :**
  - `node scripts/i18n-check.js` passe : 3 109 clés dans chaque langue.
  - Aucun hexa ni emoji ajouté dans les écrans, `page-outil.js` ou `ui.css`.
- **Sécurité :**
  - Aucun fichier `api/` touché, aucun nouveau `innerHTML`.
  - Le sélecteur reste filtré sur le compte et sans les archivés.
  - Les écritures passent par `bienAffiche`.

## Fichiers lus

- **Dans la plage :** les 15 fichiers.
- **Lus à part, sans en faire le lieu d'un constat :**
  - Modules : `components/onboarding-banner.js`, `components/auth-guard.js`, `components/sidebar.js`, `shared/app-android.js`, `shared/biens-vivants.js`, `shared/temperature-calendrier.js`.
  - Banc et dictionnaire : `tests/outils/banc-page.js`, `shared/i18n/fr.json`.
  - Tests lancés dans l'arbre : `tests/reponse-partenaire-execution.test.js`, `tests/v2-marche-aucune-ecriture-calendrier.test.js`.
  - Écrans : `apps/yield/prix.html`, `apps/yield/evenements.html`, pour leurs feuilles.

```
$ git -C /home/claude/hotesmart-yf-v5 status --short
?? node_modules
```

### 14.9 Correctifs de la relecture 2, sans nouvelle relecture

**Aucun constat de sécurité, et c'est la dernière relecture** : deux
relectures sans constat de sécurité, la branche se pousse (règle « une review
par commit »). Les correctifs ne sont pas relus.

| Constat | Correctif |
|---|---|
| 1. Changement de logement pendant une lecture ignoré | La ligne `if (el('yf-charger').disabled) return` sort de `changerBien` : en Pilotage et en Bilan elle ne protégeait rien, et le jeton `enCours` de `charger()` fait gagner la dernière demande. Test ajouté, réponses de `/api/yield` RETENUES : changement pendant la première lecture (la réponse périmée arrive après et ne s'affiche pas ; la déclaration part sur le logement affiché), deux changements rapides, changement d'année puis de logement en Bilan. Il rougit quand la ligne est remise. |
| 2. L'outil ne mesure pas « Choisir vos comparables » | `injecter` pose `shared/theme.css` en `<style>`, comme le banc de `tests/integration-v5-lot-2.test.js`. Les cinq écrans se mesurent, sortie 0 : marché 6 requêtes, marché global 7, température 6, comparables 6, tarification dynamique 6. |
| 3. `importsDe` incomplet | Toutes les formes : défaut, `* as`, accolades, leurs combinaisons, indentées, commentaires entre accolades. `shared/page-outil.js` et les modules YieldFlow passent par `evaluerExige`. |
| 4. Encre de N et N-1 | **Soumis à Thierry, qui garde l'encre V5** (15 décembre 2026). Mesuré : N `#1A1A1A` → `#222222` (sur blanc 17,40 → 15,91:1), N-1 `#6B6B6B` → `#717171` (sur blanc 5,33 → 4,88:1), écart N-1/N-2 2,32 → 2,13:1. §8 point 1 annoté. |
| 5. Test de palette perméable | Une valeur qu'on ne sait pas juger est fautive : hexa à 3, 4 ou 8 chiffres, `rgb()`/`hsl()` et apparentés, alias sans définition. Les quatre mutations qui passaient (`#39F`, `#3366CCFF`, `rgb(51,102,204)`, alias inexistant) le rougissent. |
| 6. Garde « classe employée » | Récrite par MOTS, commentaires ôtés : un nom composé est employé s'il paraît comme mot dans le code ou si un mot finissant par `-` en est le préfixe (nom construit) ; `out` seulement dans un attribut de classe ou un `classList`. Six contre-épreuves : classe fantôme rouge, classe citée en commentaire seulement rouge, `.out` retiré des cinq écrans rouge ; concaténation, gabarit et chaîne verts. (Un lecteur de chaînes fait main a été essayé et abandonné : une expression régulière portant un accent grave le désaligne en silence.) |
| 7. Règles mortes | Sortent : `.out-pont .btn:not([class*="btn--"])`, `.out-pont .btn.btn-primary`, `.out-note strong`, `.out-note ol/ul`, `.out-note p`, `.out-note p + p`. Le bloc fait 6 217 octets, en-tête compris (18 112 avant le premier tri) ; 28 sélecteurs. |
| 8. Saisie effacée au changement de logement | **Soumis à Thierry, qui la laisse s'effacer** (15 décembre 2026) : la saisie portait sur l'ancien logement, même règle que le changement de vue ou d'année. |
| 9. Documentation | En-tête de `shared/page-outil.js` à jour (deux besoins, non plus quatre) ; chiffres du §14.7 corrigés aux bornes du test ; en-tête du bloc dans `shared/ui.css` aussi. |

### 14.10 Le correctif d'octobre absorbé — décision de Thierry du 16 décembre 2026

**Ce qui a été trouvé à la remise.** `staging` porte depuis le 28 octobre 2026
la branche `fix-yield-selecteur-bien` (`508ac3d3`, partie de `main`
`3399dfba`), JAMAIS passée en production : elle corrige le même défaut que la
décision 1 du §14.6 sur l'ancien écran — le sélecteur de logement sans
écouteur — avec une garde partagée `chargerSiPossible` pour les trois gestes
(logement, année, vue), et son test `tests/yield-selecteur-bien.test.js`.
Mesuré contre ce lot avant l'alignement : le merge dans `staging` entrait en
conflit sur `apps/yield/index.html`, et le test de `staging` rendait 7 rouges
sur 8 contre l'écran V5. Les deux correctifs divergeaient aussi sur un point
produit : en Exploration, le correctif d'octobre relit, ce lot attendait
« Afficher ».

**Décision de Thierry du 16 décembre 2026 : « Relire tout de suite »**, comme
le correctif d'octobre — le sélecteur fait toujours relire, une seule règle
pour le logement, l'année et la vue, sauf fenêtre trop large.

**Ce qui est fait.**
- `origin/fix-yield-selecteur-bien` est FUSIONNÉE dans cette branche (elle
  part de `main` : règle 3 tenue). Le conflit sur `apps/yield/index.html` est
  résolu sur l'écran V5, qui reprend la garde d'octobre : `chargerSiPossible`
  (aucun logement → rien ; fenêtre comptée par `periodesDemandees` au-delà de
  100 périodes → rien ; jamais le drapeau `yf-charger.disabled`), branchée sur
  `yf-bien`, `yf-annee` et `changerVue`. `changerBien` disparaît.
- `tests/yield-selecteur-bien.test.js` vient avec la fusion, adapté d'une
  ligne : son banc pose un `I18n` minimal, que l'écran V5 lit. 8/8.
- `tests/integration-v5-lot-2.test.js` : le cas Exploration attend désormais
  une relecture, et aucune quand la fenêtre est trop large.
- Cinq mutations : garde du bouton remise, contrôle de fenêtre retiré,
  sélecteur sur `charger` nu, Exploration exclue (le choix d'hier) rougissent
  les deux fichiers ; année sur `charger` nu n'en rougissait qu'un, par
  lecture du code (chiffre corrigé à la relecture 3, constat 3 ; les tests
  d'exécution ajoutés au §14.12 la rougissent désormais).

**Conséquence pour la file.** `fix-yield-selecteur-bien` ne doit plus passer
seule dans `main` : son contenu y arrive par ce lot, et seul. Dans `staging`,
le merge de ce lot ne bute plus sur ces deux fichiers.

### 14.11 Relecture 3 : le correctif d'octobre absorbé (16 décembre 2026, rapport reproduit tel quel)

Le commit `128ff01d` apportait un comportement neuf (décision de Thierry du
16 décembre 2026), donc sa relecture, une seule, limitée à ce commit.

(rapport de l'agent de review, reproduit tel quel — 16 décembre 2026)

- **Arbre lu :** `/home/claude/hotesmart-yf-v5`
- **Branche :** `pages-v5-yieldflow`
- **HEAD :** `128ff01d7bc0996929cffbd497750346e30ef4d7`, merge de `ab0de84d…` et `508ac3d3…`
- **Plage relue :** `ab0de84d9d098d86e352734fe6795bca8e622c89..128ff01d7bc0996929cffbd497750346e30ef4d7`, soit 4 fichiers : `apps/yield/index.html`, `docs/specs/spec-integration-v5-lot-2.md`, `tests/integration-v5-lot-2.test.js`, `tests/yield-selecteur-bien.test.js`
- **Où j'ai travaillé :** toutes les expériences ont été faites dans des copies tirées par `git archive` : `/tmp/rv3/arbre` (128ff01d) et `/tmp/rv3/ab0` (ab0de84d). Les scénarios sont dans `/tmp/rv3/scen/scenarios.test.js`, les mutations dans `/tmp/rv3/scen/mutations.js` et `/tmp/rv3/scen/appliquer.js`. Les simulations de merge ont écrit leurs objets git dans `/tmp/rv3/obj`. L'arbre relu n'a pas bougé : `git status --short` ne montre que `?? node_modules`, déjà présent avant moi.

**CONSTAT DE SÉCURITÉ : non**

Le lot ne touche que le navigateur. `/api/yield` et `/api/yield-exceptions` gardent leur garde serveur `requirePermission` avec `bienRequis: true`. Les déclarations de période partent toujours avec `property_id: bienAffiche`.

---

## Constats

### 1. La garde laisse partir des fenêtres que l'endpoint refuse : un nouveau chemin vers le 400 en Exploration

- **Gravité :** mineure.
- **Lieu :** `apps/yield/index.html:383-388` (`chargerSiPossible`) et `:432-437` (`periodesDemandees`).
- **Cause :** la garde ne vérifie que le plafond de 100 périodes. Deux refus du serveur lui échappent :
  - la borne de 800 jours (`JOURS_MAX`, `api/yield.js:40` et `:199`), qui touche les détails « par mois » et « par année » ;
  - les dates inversées (fin avant début) : `periodesDemandees` rend alors `null`, et la garde laisse passer.

  Avant ce merge, changer de logement en Exploration ne lisait rien. Désormais la requête part.
- **Scénarios mesurés** (banc de la page, avec un double du serveur qui applique ses vrais refus) :
  - S1 : Exploration, du 2026-06-01 au 2026-01-01, puis changement vers B2. La lecture part, le serveur répond 400, et l'écran affiche « fin antérieure à debut ».
  - S2 : Exploration, du 2024-01-01 au 2026-12-31 par mois. La garde compte 40 périodes et laisse passer. Changement vers B2 : 400, et l'écran affiche « fenêtre trop large (max 800 jours) ».
  - S2b : par année, du 2023-01-01 au 2026-12-31. La garde compte 5 périodes. Même 400.
  - Sur ab0de84d, les trois scénarios ne font partir aucune lecture.
  - Le texte d'erreur est celui du serveur, en français, quelle que soit la langue de l'hôte.
  - Le bouton « Afficher » partait déjà en 400 sur ces fenêtres avant le lot.
  - Aucun chiffre ne s'affiche sous le mauvais nom, et aucune écriture n'est possible : `etat()` vide le contenu.
- **Correction proposée :**
  - dans `periodesDemandees`, traiter aussi plus de 800 jours comme « trop » (un retour au-delà du plafond, ou un motif distinct avec sa clé i18n), pour que `verifierEtendue` prévienne et que la garde refuse ;
  - pour les dates inversées : refuser dans la garde et le dire dans `verifierEtendue`. C'est un choix produit, à soumettre à Thierry.

### 2. Course : une lecture qui atterrit efface l'avertissement, et un changement de logement refusé laisse le logement d'avant à l'écran

- **Gravité :** mineure. La cause est préexistante dans `charger()`, mais ce lot la rend atteignable par le sélecteur de logement en Exploration.
- **Lieu :** `apps/yield/index.html:505` (`el('yf-charger').disabled = false` à l'arrivée de la réponse, sans revérifier la fenêtre) et `:386` (refus silencieux de la garde).
- **Scénario S5, mesuré :**
  1. En Exploration, l'hôte passe de B1 à B2 : la lecture de B2 est en vol.
  2. Il choisit le détail « jour » sur un an. L'écran affiche « 365 périodes demandées… » et « Afficher » est grisé.
  3. La réponse de B2 arrive. Les chiffres de B2 sont peints, l'avertissement disparaît et « Afficher » redevient actif, alors que la fenêtre fait toujours 365 périodes.
  4. L'hôte repasse sur B1 : la garde refuse, aucune lecture ne part. Le contenu reste celui de B2 (titre `<h2>` « Logement B2 », `:665`) alors que le sélecteur affiche B1.
  5. Une déclaration de période est refusée sans POST, avec « Le logement sélectionné a changé : affichez-le d'abord. » La règle `bienAffiche` tient.
  6. Un clic sur « Afficher » part en 400 : « trop de périodes (730, max 200) ».
  - Sur ab0de84d, le même enchaînement garde l'avertissement affiché, car le sélecteur ne lisait rien en Exploration.
- **Correction proposée :**
  - quand la garde refuse pour fenêtre trop large, appeler `etat(t('yfs.trop_de_periodes', { n: periodes }))` : les chiffres périmés disparaissent et le refus devient visible ;
  - à l'arrivée d'une lecture, recalculer le drapeau en Exploration (`vue === 'exploration' && periodes > PERIODES_LISIBLES`) au lieu de le remettre à `false`.

### 3. La spec §14.10 annonce plus de mutations rouges qu'il n'y en a

- **Gravité :** mineure (documentation).
- **Lieu :** `docs/specs/spec-integration-v5-lot-2.md:1295`, « Cinq mutations rougissent les deux fichiers ».
- **Mesure :** chaque mutation a été appliquée à une copie fraîche de la page, et chaque fichier de test lancé seul.

| Mutation | `yield-selecteur-bien` | `integration-v5-lot-2` |
|---|---|---|
| M1 garde du bouton remise | 1 rouge | 1 rouge |
| M2 contrôle de fenêtre retiré | 1 | 1 |
| M3 sélecteur sur `charger` nu | 2 | 1 |
| M4 Exploration exclue | 2 | 1 |
| M5 année sur `charger` nu | 1, **par une regex sur le code** (l. 220-237) | **0** |

- **Correction proposée :** écrire ce qui a été mesuré (quatre mutations sur cinq rougissent les deux fichiers ; la cinquième n'en rougit qu'un, par lecture du code), ou ajouter le test d'exécution du constat 4.

### 4. Les choix de fond de la garde ne sont tenus que par lecture du code, ou pas du tout

- **Gravité :** mineure (tests). Le code est juste aujourd'hui.
- **Lieu :** `tests/yield-selecteur-bien.test.js` (banc, l. 155-237) et `tests/integration-v5-lot-2.test.js:619-634`.
- **Mesure :**
  - **M6, la garde compte les champs de dates au lieu de `fenetreCourante()` : 0 rouge dans les deux fichiers.** C'est pourtant le choix que le commentaire de la garde justifie (« hors Exploration, la vue ne les demande pas »). Comportement sous M6 (S6) : après une fenêtre trop large en Exploration, revenir en Pilotage ne lit rien (0 lecture, l'avertissement périmé reste affiché), et changer de logement en Pilotage ne lit rien non plus. C'est le défaut de recette d'octobre, rouvert dans la vue par défaut. Sur 128ff01d, S6 fait bien une lecture à chaque geste.
  - **M5 et M7** (année et `changerVue` branchés sur `charger` nu) : seule une regex rougit. Comportement mesuré :
    - S7 (compte sans logement, onglet Bilan, changement d'année, onglet Exploration) : sous M5, 1 lecture `property_id=` vide, et « property_id requis » écrase « Aucun logement accessible sur ce compte. » Sous M7, 2 lectures.
    - S9 sous M7 (passage en Exploration avec 365 périodes déjà saisies) : 400 « trop de périodes (730, max 200) ».
  - **M9** (`>=` au lieu de `>`, donc 100 périodes refusées) et **M11** (fenêtre illisible refusée) survivent : la borne de 100 et le cas `null` ne sont figés par aucun test.
- **Correction proposée :**
  - le banc de `yield-selecteur-bien` n'exécute pas `init()`, donc ne pose pas les écouteurs : ces cas vont dans le banc d'intégration. Ajouter S6, S7 et S9. Sur 128ff01d ils donnent 1, 0 et 0 lecture ; ils rougissent respectivement sous M6, M5/M7 et M7 ;
  - ajouter au banc de la garde la borne : 100 jours au détail « jour » part, 101 non.

### 5. Le banc de `yield-selecteur-bien` neutralise mal `init()`, et ne marche que par accident

- **Gravité :** mineure.
- **Lieu :** `tests/yield-selecteur-bien.test.js:120-123`, et `apps/yield/index.html:1157`.
- **Cause :** le motif `^\s*init\(\)\s*$` correspondait à l'ancien écran (`init()` seul sur sa ligne). Il ne correspond plus à l'amorce V5 `init().catch(e => console.error('[yield]', e))`.
- **Mesure :** `init()` s'exécute dans le banc et s'arrête à sa première ligne. Chaque passage journalise `# [yield] TypeError: I18n.init is not a function`. Les mesures de la garde restent valides : `init` meurt avant tout écouteur et toute requête, et `poser()` remet les compteurs à zéro. Mais si l'on ajoutait `init` au double `I18n` — l'évolution naturelle du banc — `init()` irait plus loin sans que rien ne le signale.
- **Correction proposée :**
  - remplacer par `.replace(/^\s*init\(\)[^\n]*$/m, '')` ;
  - affirmer que le remplacement a bien eu lieu (motif présent avant, absent après).
  - Au passage, l. 241 : « porte DEUX sens, pas un » est suivi de trois sens.

### 6. « Afficher » est un quatrième chemin vers `charger()` qui ne passe pas par la garde

- **Gravité :** mineure, préexistante (mesurée aussi sur ab0de84d). C'est hors de la plage, mais dans le contrat « aucun logement → rien ».
- **Lieu :** `apps/yield/index.html:327` (`addEventListener('click', charger)`), `:411` et `:446` (le drapeau remis à `false` par `appliquerVue` et `verifierEtendue`), et le commentaire `:365`.
- **Scénario S8, mesuré sur les deux arbres :** compte sans logement, onglet Exploration. « Afficher » est actif (`disabled: false`). Un clic envoie `GET /api/yield?property_id=&…` : 400, et « property_id requis » écrase « Aucun logement accessible sur ce compte. » Le commentaire `:365` compte « TROIS sens écrits à trois endroits » ; `appliquerVue` (`:411`) en est un quatrième.
- **Correction proposée :** brancher « Afficher » sur `chargerSiPossible`. Une seule règle pour les quatre gestes ; cela ferme aussi le 400 de l'étape 6 du constat 2. Corriger le commentaire.

---

## Ce qui a été vérifié et tient

- **Tests**, sur `tests/integration-v5-lot-2.test.js`, `tests/yield-selecteur-bien.test.js` et `tests/budget-ecran.test.js` : **53/53** à l'heure réelle, à J+60 et à J+200 (outil `horloge-decalee`). `scripts/i18n-check.js` : fr/en/es à 3109 clés.
- **La garde :**
  - `chargerSiPossible`, `changerVue`, `periodesDemandees` et `fenetreCourante` sont identiques au caractère à `508ac3d3` ;
  - la garde ne lit pas `yf-charger.disabled` : M1 rougit les deux fichiers ;
  - les trois gestes passent par elle ;
  - en Exploration, son refus coïncide avec l'avertissement de `verifierEtendue` (même fonction, mêmes entrées) ;
  - le premier chargement appelle `charger()` directement, sur 2026-12-01..2027-11-30 au mois : 14 périodes, le commentaire dit vrai.
- **`enCours` :** les scénarios « en vol » du test d'intégration passent, et M12 (jeton retiré) les rougit.
- **`bienAffiche` :** les déclarations visent le logement affiché ; en cas d'écart, le refus part sans POST (S5). Toute relecture repeint le contenu par `etat()` : aucun formulaire périmé ne survit à un échec.
- **Exploration :**
  - S4 : fenêtre trop large, puis changement de logement, puis correction de la fenêtre. Aucune lecture, aucun chiffre affiché ; « Afficher » lit ensuite le bon logement. L'avertissement reste affiché après la correction, comme avant le lot.
  - S3 : « Du » vidé. La lecture part et le serveur prend l'année civile : pas de 400.
  - S6 : retour en Pilotage depuis une fenêtre trop large, la lecture part.
- **Gain mesuré :** S7 (aucun logement, changement d'année ou de vue) ne fait partir aucune lecture, et le message honnête reste. Sur ab0de84d, le même geste envoyait `property_id=` vide et affichait « property_id requis » : le défaut C1 d'octobre existait encore sur l'écran V5, et ce merge le ferme.
- **Résolution du merge :**
  - tout le code d'octobre (hors commentaires) est présent ;
  - par rapport à ab0de84d, `charger`, `declarerException`, `supprimerException`, `appliquerVue` et `chargerBiens` sont identiques ; `init` ne diffère que par les deux écouteurs ;
  - les apports V5 (`is-on`, `sansArchives`, les textes i18n de `etat`) sont conservés ;
  - `changerBien` ne garantissait rien que la garde ne garantisse, sauf l'exclusion d'Exploration, retirée par décision.
- **Spec §14.10, affirmations vérifiées :**
  - `508ac3d3` part de `3399dfba`, qui est un ancêtre de `origin/main` ;
  - il est dans `origin/staging` depuis `c8b1742d` (28 octobre 2026, 22:08) et n'est pas dans `origin/main` ;
  - le test d'octobre rend 7 rouges sur 8 contre l'écran d'ab0de84d ;
  - l'adaptation du banc tient en une ligne de code ; 8/8 ;
  - le nouveau cas Exploration rougit contre ab0de84d (1 rouge sur 32) ;
  - `git merge-tree` dans `origin/staging` : ab0de84d entre en conflit sur `apps/yield/index.html`, 128ff01d ne bute plus ni sur lui ni sur le test.
  - **À l'attention du chef de file :** 128ff01d entre encore en conflit sur `docs/kb/dettes-v1.md`. Le lot ne modifie pas ce fichier par rapport à `main` : c'est une divergence entre `main` et `staging`.
  - Seule l'affirmation du constat 3 est inexacte.

## Fichiers lus

**Dans la plage :**
- `apps/yield/index.html`
- `docs/specs/spec-integration-v5-lot-2.md` (§12.4, §14.6 à §14.10)
- `tests/integration-v5-lot-2.test.js`
- `tests/yield-selecteur-bien.test.js`

**À part :**
- `CLAUDE.md`, `REVIEW.md` (sommaire des règles)
- `api/yield.js` (validation de la fenêtre, garde)
- `api/yield-exceptions.js` (garde, par grep)
- `lib/yield/capacite.js` (`joursDeLaPeriode`, `JOURS_MAX`)
- `lib/yield/indicateurs.js` (`periodePrecedente`)
- `tests/outils/banc-page.js`
- `docs/kb/restitution-yield.md` et `pages/guide.html` (grep « Exploration »)
- `508ac3d3:apps/yield/index.html`, `508ac3d3:tests/yield-selecteur-bien.test.js`
- `ab0de84d:apps/yield/index.html` (copie `/tmp/rv3/ab0`)
- exécutés seulement : `tests/budget-ecran.test.js`, `scripts/i18n-check.js`

### 14.12 Correctifs de la relecture 3, sans nouvelle relecture

**Aucun constat de sécurité** : les correctifs ne sont pas relus.

| Constat | Correctif |
|---|---|
| 1. Fenêtres que l'endpoint refuse | `refusDeFenetre` dit pourquoi l'endpoint refuserait : fin avant le début (texte du formulaire des périodes, `yfs.exc_fin_avant`), plus de 800 jours (`yfs.trop_de_jours`, nouvelle clé fr/en/es), plus de 100 périodes. La garde et l'avertissement la partagent. Une fenêtre incomplète n'est pas refusée (l'endpoint prend l'année civile). `JOURS_LISIBLES = 800`, comparé par un test à `JOURS_MAX` de `api/yield.js`. |
| 2. Lecture en vol par-dessus l'avertissement | Un refus passe par `refuserFenetre` : il écarte la lecture en vol (`enCours`), grise « Afficher » et dit le motif à la place des chiffres d'avant. |
| 3. Spec | Chiffre des mutations corrigé au §14.10. |
| 4. Choix tenus par lecture du code seulement | Tests d'exécution sur l'écran monté entier (`tests/integration-v5-lot-2.test.js`) : S5, S6, S7, S8, S9, et les deux refus du constat 1. Bornes au banc de la garde : 100 périodes partent, 101 non ; 800 jours partent, 801 non ; quatre ans par année refusés ; fenêtre sans début acceptée. |
| 5. Banc qui neutralise mal `init()` | La ligne d'amorce entière est retirée, et le banc vérifie qu'elle était là puis qu'elle n'y est plus. « DEUX sens » corrigé en « TROIS ». |
| 6. « Afficher » hors de la garde | Branché sur `chargerSiPossible` : une seule règle pour les quatre gestes. Commentaire corrigé (trois sens, quatre endroits). |

**Mutations, chacune sur une copie fraîche de l'écran** (les deux fichiers de
test lancés ensemble) : « Afficher » sur `charger` nu, refus sans écarter la
lecture en vol, refus silencieux, garde sur les champs de dates (M6), année
sur `charger` nu (M5), `changerVue` sur `charger` nu (M7), borne `>=` (M9),
borne des 800 jours retirée, fin avant le début acceptée, fenêtre incomplète
refusée (M11) : **les dix rougissent**. L'écran de `128ff01d` aussi (3
rouges). Fichiers touchés, à J+0, J+60 et J+200 : 64/64.
