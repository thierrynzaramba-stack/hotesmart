# Spec — dettes 159 et 160 : la légende et la période coupée de la Prédiction de prix

Lot `dettes-159-160`, parti de `main` `449411dca43784df06b4a1b8098bddaa7be2fba3`.
Domaine yield. Une seule page : `apps/yield/prix.html`.

## 1. Les deux défauts (registre `docs/kb/dettes-v1.md`)

- **159** — dans la légende, « à vendre » (`#F5F5F3`), « non renseignée »
  (`#FFFFFF`) et « passée, restée vide » (`#FAFAFA`) étaient trois carrés presque
  blancs, à 1,04 à 1,09:1 les uns des autres. Défaut d'avant le lot
  `palette-niveaux-bleue`, que ce lot avait laissé.
- **160** — `.qpb-l.coupee { opacity: .55 }` pâlissait toute la ligne d'une
  période coupée, pastille de niveau comprise : en bleu acier, le chiffre du
  niveau 3 tombait à 2,45:1, celui du 2 à 2,92:1.

## 2. Décision de Thierry (2 décembre 2026, sur une proposition dessinée)

« OK comme dessiné » :

- **159 — chaque état de la légende se dessine comme sa ligne** : même fond, même
  trait gauche, même bord pointillé ou en tirets. Le carré porte la CLASSE de la
  ligne (`<i class="e-…">`) et sa règle est déclarée dans le MÊME sélecteur que la
  ligne (`.yp-table tr.e-…, .yp-lg i.e-…`) : la légende ne peut plus diverger du
  tableau. Les trois neutres se séparent par la forme de leur bord gauche :
  « à vendre » sans trait (sa marque est la pastille de niveau), « non
  renseignée » en tirets, « pas encore ouverte » en pointillés, « passée,
  restée vide » d'un trait plein très pâle — aussi pâle que dans le tableau,
  c'est voulu (le passé reste « éteint »).
- **160 — on atténue le fond et le bord, jamais l'encre** (la règle de
  `shared/yield-evenements.css`) : fond `--bg2`, bord en tirets `--border2`, nom
  en `--text2` (4,88:1 sur `--bg2`). La pastille de niveau garde ses couleurs.

## 3. Inventaire

Rien n'est retiré. Les six entrées d'état de la légende restent, dans le même
ordre, avec les mêmes textes et les mêmes infobulles ; les quatre barres de
séjour et les deux exemples « 128 € » sont inchangés. Le style des LIGNES du
tableau n'est pas modifié : seuls les sélecteurs de la légende leur sont
ajoutés. La période coupée garde son menu « Reprendre en compte » et sa
pastille.

## 4. Performance (règle du dépôt, huit points)

1. Un écran = un endpoint d'écran : **sans objet**, aucun appel ajouté ni retiré.
2. Donnée non urgente en résumé : **sans objet**, aucune donnée nouvelle.
3. Cache navigateur : **sans objet**.
4. `private, no-store` : **sans objet**, aucun endpoint touché.
5. Fichiers statiques versionnés : **sans objet**, styles en ligne dans la page.
6. Lecture tronquée à 1000 lignes : **sans objet**, aucune lecture.
7. Budget par écran : **inchangé**, le lot ne change que des règles CSS et
   l'écriture de six balises de légende.
8. Mesure avant / après : **0 appel, 0 requête de plus** ; quelques
   centaines d'octets de CSS de plus dans la page, sans requête supplémentaire.

## 5. Mobile

La légende et la liste des périodes sont les mêmes au téléphone (même page,
mêmes règles) : rien à reporter.

## 6. Tests

- `tests/dettes-159-160.test.js` (neuf, 4 tests). Il lit les trois formes
  d'entrée qu'a connues la légende (`c(couleur)`, `pt()`, `e(classe)`) pour
  rougir contre le code d'avant **pour sa propre raison**. Contre-épreuve par
  `git archive origin/main` : 4 rouges — trois neutres de même forme à
  1,04-1,09:1 ; des carrés dessinés par une couleur écrite ; une règle à part
  (`.yp-lg.pointille i`) qui redessine un carré ; `opacity: .55` sur la période
  coupée.
- Durci après la review du 2 décembre 2026 (aucun constat de sécurité ; trace
  complète : `docs/recette/reviews-dettes-159-160.md`) : un
  trait qui seul sépare deux états doit tenir 1,2:1 contre son fond ; aucune
  règle hors de celle de la ligne ne redessine un carré ; toute couleur posée
  par une règle de période coupée est lue et tient 4,5:1. Sept mutations
  (texte à `#ddd`, couleur `rgb()`, trait invisible, règle de légende qui
  efface, sélecteur voisin, « passée » en bleu) rougissent ; le témoin reste
  vert.
- Le balayage des couleurs de `tests/palette-bleue-prediction.test.js` couvre
  désormais les carrés de légende (`.yp-lg i.e-…`) et le passé.
- Gardes réécrits : `tests/palette-bleue-prediction.test.js` et
  `tests/pilote-fenetre.test.js` (la légende appelle désormais `e('e-…')`).

## 7. Recette (staging, Cœur de vie 23 et La bulle)

1. Prédiction de prix : la légende montre « vendue » et « fermée » avec leur
   trait de couleur, « à vendre » blanc sans trait, « non renseignée » en
   tirets, « pas encore ouverte » en pointillés (mois de juin 2027 sur Cœur de
   vie 23), « passée, restée vide » au trait pâle (mois en cours).
2. Liste des périodes : une période « Ne plus en tenir compte » a un fond gris
   et un bord en tirets, et son chiffre de niveau reste aussi lisible que celui
   des autres lignes.
