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

Une règle, dans `shared/ui.css`, pour l'ordinateur seul (`min-width: 900px`) :
`.msg-layout { height: calc(100vh - 81px); grid-template-rows: minmax(0, 1fr); }`.
81 px = la barre du haut, mesurée. La liste et le fil défilent chacun dans sa
colonne ; la saisie reste en bas de l'écran.

Éprouvé dans la page de production avant d'écrire le code (règle injectée) :
page à 730 px pour un écran de 730, saisie visible (bas à 729 px), liste et
fil défilants, et à l'ouverture d'un fil la colonne descend au dernier message.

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
8. Mesure avant / après (production, son écran) : hauteur du document
   **3 634 px → 730 px** ; appels, requêtes, octets **inchangés** (CSS seule).

## 6. Tests

`tests/messages-saisie-figee.test.js` : la règle de l'ordinateur (hauteur
fixée, rangée bornée) — rougit contre `main` ; les colonnes défilantes et le
fil plein écran du téléphone (gardes) ; l'ouverture qui descend au dernier
message (garde).
