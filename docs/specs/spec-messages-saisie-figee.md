# Spec — La zone de saisie de Messages reste en bas de l'écran

Lot du fil messagerie. Branche `messages-saisie-figee`, partie de `main`
`4498d3cb`. Demande de Thierry du 9 décembre 2026, au premier envoi réel du
lot `messages-resa-directe` : « sur la page des messages le champ de saisie
de texte est tout en bas de page. Fige-le en bas de l'écran. »

## 1. Constat, mesuré en production (9 décembre 2026, son écran)

- Fenêtre de 730 px de haut, ordinateur (1536 px de large). La page Messages
  faisait **3 634 px** : la grille `.msg-layout` avait une hauteur MINIMALE
  (`min-height: calc(100vh - 81px)`) et aucune hauteur maximale, donc un long
  fil l'allongeait — et la zone de saisie, en pied de colonne, partait au pied
  du document.
- Le reste était déjà prévu pour défiler dans sa colonne :
  `.msg-fil__deroule` et `.msg-deroule` sont en `overflow-y: auto`, et
  l'ouverture d'un fil fait `deroule.scrollTop = deroule.scrollHeight`. Il
  manquait seulement la hauteur bornée.
- Le téléphone n'a pas ce défaut : son fil est déjà plein écran
  (`position: fixed; inset: 0`), saisie en bas.

## 2. Ce qui change

Dans `shared/ui.css`, pour l'ordinateur seul (`min-width: 900px`) : le body de
la page (`<body class="page-messages">`) devient une colonne de la hauteur de
l'écran (`100vh`, puis `100dvh`), la barre du haut garde sa hauteur, et
`.msg-layout` prend ce qui reste (`flex: 1 1 auto; min-height: 0`) avec une
rangée bornée (`grid-template-rows: minmax(0, 1fr)`). La liste et le fil
défilent chacun dans sa colonne ; la saisie reste en bas de l'écran.

⚠ **Pas de « 100vh moins 81 px »** — c'était la première version, retirée sur
le constat 1 de la review : la barre du haut est en `flex-wrap` et fait 81 px
sur une ligne, **141 px sur deux, 191 px sur trois** (en français, sous
1130 px de large : iPad à l'horizontale, 1280 px zoomé à 125 %, demi-écran).
Une constante y mettait la saisie 60 à 110 px sous le bas de l'écran.

Et dans `renderFil` (pages/messages.html), la descente au dernier message se
fait **en dernier**, après l'affichage de la saisie et de l'état de l'IA
(constat 2) : chacun raccourcit la colonne, et descendre avant laissait le
dernier message coupé d'environ 70 px au premier fil ouvert.

Éprouvé avant d'écrire le code, dans la page de production (règle injectée) :
page à 730 px pour un écran de 730, saisie visible. Puis, après les
correctifs, en Chrome sans écran sur la vraie barre et le vrai `<main>` de la
page (harnais hors dépôt, 30 conversations, 40 bulles), à 1536, 1280, 1130,
1024, 950 et 900 px de large : page = hauteur de l'écran, saisie visible,
barre de 81, 141 ou 191 px absorbée, liste et fil défilants, dernier message
entièrement visible.

**Changement visible à la recette** (relevé par la review, conforme au fil en
direct) : le fil défilant vraiment sur ordinateur, la pastille « Nouveau
message » et le maintien de la position quand on lit plus haut fonctionnent
désormais aussi sur ordinateur — ils ne pouvaient pas se déclencher tant que
la page entière défilait.

## 3. Inventaire

Rien n'est retiré ni déplacé. La page ne défile plus d'un bloc sur
ordinateur : ce sont ses deux colonnes qui défilent. Le téléphone est
inchangé.

## 4. Mobile

Sans objet : le fil du téléphone est déjà plein écran, saisie en bas. Le test
garde que la hauteur fixée ne s'applique pas sous 900 px.

## 5. Performance (case obligatoire)

1. Un écran = un endpoint : sans objet, aucun appel ajouté.
2. Donnée non urgente : sans objet.
3. Cache navigateur : sans objet.
4. `private, no-store` : sans objet (aucun endpoint touché).
5. Statiques versionnés : `shared/ui.css` n'a pas d'empreinte `?v=` aujourd'hui
   (lien direct depuis les pages) ; le lot n'y change rien.
6. 1000 lignes : sans objet.
7. Budget : inchangé, aucun appel ni requête de plus.
8. Mesure avant / après : hauteur du document **3 634 px → 730 px** en
   production sur son écran (règle injectée) ; harnais à 643 px de hauteur
   utile : **2 838 → 643** à 1536 px, **3 768 → 643** à 1024 px,
   **3 818 → 643** à 900 px. Appels, requêtes, octets **inchangés** (style et
   ordre de deux lignes dans `renderFil`).

## 6. Tests

`tests/messages-saisie-figee.test.js`, lu par déclaration (une écriture
équivalente reste verte) :
- la page en colonne de la hauteur de l'écran, et la grille qui prend ce qui
  reste — sans hauteur constante (rougissent contre `main`) ;
- la descente au dernier message, unique dans `renderFil`, APRÈS la saisie et
  l'état de l'IA (rougit contre `main`) ;
- gardes : les colonnes défilantes ; le téléphone sans hauteur imposée (ni
  hors media query, ni dans le bloc téléphone) et son fil plein écran.

Mutations sur copies, toutes rouges : constante remise, `min-height: 0`
retiré, descente remise avant la saisie, hauteur posée hors media query,
classe du body retirée.

## 7. Review

Une review (lot d'écran, pas d'envoi au voyageur), trace :
`docs/recette/reviews-messages-saisie-figee.md`. Aucun constat de sécurité :
correctifs sans nouvelle review.
