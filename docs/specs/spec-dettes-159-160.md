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

⚠ **Pour la 159, cette décision a été remplacée le même jour en recette : la
légende est SUPPRIMÉE (§8).** Le texte ci-dessous reste comme histoire.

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

⚠ **Remplacé par le §8 : la légende est supprimée.** Le texte ci-dessous
décrit l'état d'avant la recette et reste comme histoire.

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
7. Budget par écran : **inchangé**, le lot ne change que des règles CSS
   (après le §8 : il retire la légende, ses balises et ses styles).
8. Mesure avant / après : **0 appel, 0 requête de plus** ; après le §8, la
   page s'allège de la légende et de ses styles, sans requête de plus ni de
   moins.

## 5. Mobile

Même page, mêmes règles au téléphone : la légende y disparaît aussi (§8), et
la période coupée y a le même rendu. Rien à reporter.

## 6. Tests

⚠ **État final au §8** (`tests/dettes-159-160.test.js` : « plus de légende »,
« les lignes gardent chacune leur marque », période coupée). Ce qui suit
décrit les tests de la première réponse à la 159, retirés avec la légende.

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

1. ~~Prédiction de prix : la légende montre « vendue » et « fermée » avec leur
   trait de couleur, « à vendre » blanc sans trait, « non renseignée » en
   tirets, « pas encore ouverte » en pointillés (mois de juin 2027 sur Cœur de
   vie 23), « passée, restée vide » au trait pâle (mois en cours).~~ Remplacé
   par §8 : plus de légende sous la grille, sur ordinateur comme au téléphone ;
   les lignes du tableau gardent leurs couleurs.
2. Liste des périodes : une période « Ne plus en tenir compte » a un fond gris
   et un bord en tirets, et son chiffre de niveau reste aussi lisible que celui
   des autres lignes.

## 8. Recette du 2 décembre 2026 : la légende est supprimée

**Décision de Thierry, en recette sur staging** (lot mergé à
`62034378cab8aad06f90bd92e5401184fe95997f`) : « supprime la légende ». La
dette 159 est donc soldée par la suppression, pas par le dessin du §2.

**Inventaire — ce qui est retiré, et avec quelle raison.** Le bloc
`.yp-legende` entier, sous la grille des niveaux, sur ordinateur et au
téléphone : les six états de nuit (vendue, à vendre, fermée, non renseignée,
pas encore ouverte, passée restée vide), les quatre barres de séjour (séjour,
non confirmé, N-1 vendu à ce délai, N-1 vendu plus tard), les deux exemples
« 128 € l'an dernier » et leurs infobulles. Raison : la décision de Thierry.
**Conséquence assumée** : les couleurs des lignes ne sont plus expliquées
nulle part à l'écran — c'est la seule fonction que la légende portait. Ce qui
reste lisible sans elle : « pas encore ouverte » est écrit en toutes lettres
sur sa ligne, avec la date d'ouverture ; le N-1 garde son gras ou son gris.

**Ce qui ne bouge pas.** Les styles des lignes du tableau (fonds, traits,
pointillés, tirets) restent ceux d'avant le lot, à la virgule près : ils ne
partagent plus leur règle avec aucun carré. La dette 160 (période coupée) est
inchangée.

**Code.** `apps/yield/prix.html` : fonction `legende`, son appel dans le
rendu et ses styles (`.yp-legende`, `.yp-lg`, `.yp-lg i`, `.yp-lg.barre i`, et
les sélecteurs `.yp-lg i.e-…` ajoutés au §2) retirés ; un commentaire à la
place de la fonction et un au-dessus des états disent la décision, pour qu'un
futur lot ne la recrée pas sans elle. `docs/specs/inventaire-calendrier-yieldflow.md`
(ligne « Tableau du mois ») le dit aussi.

**Tests.** `tests/dettes-159-160.test.js` : les trois tests de légende sont
remplacés par deux — « plus de légende » (ni fonction, ni appel, ni bloc, ni
style, et la décision écrite dans la page ; rougit contre `main` et contre la
tête d'avant `f8b3e8bd`) et « les lignes gardent chacune leur marque » (une
règle à elles seules, avec fond ou trait). Gardes réécrits :
`tests/palette-bleue-prediction.test.js` (balayage des couleurs sur les
seules règles de la page ; séjours N-1 et non confirmés vérifiés par leur
règle), `tests/pilote-fenetre.test.js` (« pas encore ouverte » dit par la
ligne), `tests/prix-hote.test.js` (la tranche du radar se borne à
`tendanceDuMois`, la fonction qui suit désormais).

**Performance.** Inchangée : 0 appel, 0 requête ; la page s'allège de la
légende et de ses styles.

**Recette.** Prédiction de prix, sur ordinateur et au téléphone : plus de
légende entre la grille des niveaux et le tableau ; les lignes ont gardé leurs
couleurs ; le point 2 du §7 (période coupée) reste à regarder.
