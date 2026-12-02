# Review du lot « dettes 159 et 160 » — trace

- **Arbre** : `/home/claude/hotesmart-dettes159`
- **Branche** : `dettes-159-160`
- **Plage relue** : `449411dca43784df06b4a1b8098bddaa7be2fba3..5a384d028a300eccb9eac357436a8c29cc0af149`
  (un commit). SHA collés depuis `git rev-parse`.
- **Le rapport nomme lui-même l'arbre et le SHA lus** : `/home/claude/hotesmart-dettes159`,
  branche `dettes-159-160`, `HEAD` = `5a384d028a300eccb9eac357436a8c29cc0af149`,
  « exactement les 6 fichiers annoncés », conformes au brief. Rien modifié dans
  l'arbre ; mutations faites sur une copie `git archive` dans `/tmp`.
- **Une review**, aucun constat de sécurité (`e()` n'est appelée qu'avec des
  classes littérales, `ech(titre)` conservé) : les correctifs partent sans
  nouvelle review (CLAUDE.md, « une review par commit »). Le lot ne touche pas
  l'envoi au voyageur. Correctifs : `cd1668dfbbe854c5d50b87799feb7b0fcfe31d8b`.

## Fichiers cités par le rapport

| fichier cité | dans `git diff --name-only` de la plage |
|---|---|
| `apps/yield/prix.html` | oui |
| `tests/dettes-159-160.test.js` | oui |
| `tests/palette-bleue-prediction.test.js` | oui |
| `tests/pilote-fenetre.test.js` | oui (cité parmi les tests lancés, sans constat) |
| `docs/specs/spec-dettes-159-160.md` | oui |
| `docs/kb/dettes-v1.md` | oui (lu pour le contexte, sans constat) |
| « les 8 autres fichiers de tests qui lisent `prix.html` » | **hors plage** — lancés seulement (104/104 verts), aucun constat ne les vise |

## Ce que la review a re-mesuré, sans constat

- sélecteurs groupés tous valides (un seul invalide ferait tomber la règle des
  lignes avec) ;
- cascade : `.yp-lg i.e-…` (0,2,1) l'emporte sur la base `.yp-lg i` (0,1,1),
  le bord gauche est remplacé (2px pointillés ou tirets), les trois autres
  côtés gardent leur 1px `--border2` ; `.yp-lg i.passe.e-vide` (0,3,1)
  l'emporte sur `.yp-lg i.e-vide` ; `.qpb-l.coupee` (0,2,0) remplace style et
  couleur du bord de `.qpb-l` ;
- **les lignes du tableau sont inchangées au pixel** : rendu Chrome headless
  avant / après, zone du tableau à écart 0 (week-end, passé vendu,
  `cliquable:hover`) ;
- rendu des six carrés à l'échelle ×8 : vendue trait vert, fermée trait ambre,
  à vendre blanc sans trait, non renseignée tirets + trait `#C9C9C9`, pas encore
  ouverte pointillés + trait `--text3`, passée trait `#E4E4E4` très pâle ;
- plus aucun appel à `c(` ni `pt(` dans `legende` ; `.yp-lg.pointille`
  n'est utilisé nulle part ailleurs ;
- période coupée distincte d'une active (fond `--bg2`, tirets, nom `--text2`,
  pas de flèches), pastille à ses couleurs, règle mobile intacte ;
- contre-épreuve contre `main` refaite : 3 rouges, chacun pour sa raison ;
  21/21 sur les trois fichiers du lot.

## Suite donnée

| constat | gravité | suite |
|---|---|---|
| 1 — la mesure du contraste du nom se contourne : `\b\.qpb-l-txt` ne correspond jamais, un `color` posé sur `.qpb-l.coupee` n'est pas lu, une couleur non résolue (`#ddd`, `rgb()`) est sautée par le `if (encre)` ; trois mutations restaient vertes | à corriger | **corrigé** : TOUTE couleur posée par une règle de période coupée est lue et doit tenir 4,5:1 sur le fond ; une couleur illisible pour le test rougit ; hexa court résolu. Mutations `.qpb-l-txt` à `#DDDDDD`, `b` à `#ddd`, ligne à `#DDDDDD`, ligne à `rgb(0,0,0)` : toutes rouges |
| 2 — une « forme » différente ne vérifie pas que le trait se voit : un trait `#FBFBFB` sur `#FAFAFA` passait, alors que « à vendre » / « passée » ne sont séparés que par ce trait (1,22:1) | mineur | **corrigé** : quand deux états neutres ne diffèrent que par la présence d'un trait, il doit tenir 1,2:1 contre son fond (fige la décision de Thierry). Mutation `#FBFBFB` : rouge |
| 3 — le test ne modélise pas la cascade : `.yp-legende .yp-lg i { box-shadow: none }` ou `.yp-legende i.e-vendue { … }` faisaient mentir la légende sans rougir | mineur | **corrigé** : test neuf « aucune autre règle ne redessine un carré de la légende » — toute règle qui pose fond, ombre ou bord sur un `i` de la légende est refusée, hors `.yp-lg i`, `.yp-lg.barre i`, `.yp-lg i.e-vide` et les règles partagées avec une ligne. Les deux mutations : rouges |
| 4 — le balayage des couleurs de `palette-bleue-prediction` ne voyait plus `.yp-table tr.passe.e-vide` ni `.yp-lg i.e-vide` ; commentaire « déjà balayé » faux | mineur | **corrigé** : regex élargie à `.yp-(?:table tr\|lg i)…\.e-…`, commentaire corrigé. Mutation « passée » en `#AFC9DF` : 2 rouges |
| 5 — « `--text2` (5,33:1) » est le contraste sur blanc ; sur `--bg2` le nom est à 4,88:1 | mineur | **corrigé** dans `apps/yield/prix.html` et la spec §2 |

**Après correctifs** : `tests/dettes-159-160.test.js` passe à 4 tests ;
contre-épreuve contre `main` : 4 rouges, chacun pour sa raison ; témoin sans
mutation vert ; suite 9 700/9 700 ; tests touchés verts à J+60 et J+200.

## À regarder en recette (relevé par la review, pas des constats)

- `.qpb-mesure` (`--text3`) est à 2,55:1 sur la ligne coupée — préexistant, et
  pire avant avec l'opacité.
- À 12 px, « non renseignée » et « pas encore ouverte » se séparent surtout par
  la teinte du trait (`#C9C9C9` contre `#9B9B9B`, 1,67:1) : tirets et
  pointillés se lisent peu à cette taille.
