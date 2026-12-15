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

---

# Seconde review — correctif de recette « supprime la légende »

- **Arbre** : `/home/claude/hotesmart-dettes159`
- **Branche** : `dettes-159-160`
- **Plage relue** : `f8b3e8bddd90133eba90c44cb4a1173117b7f1ee..89117928793c064e664c5b398c8f879313c892e1`
  (un commit : la suppression de la légende, décision de Thierry en recette du
  2 décembre 2026 sur staging `62034378cab8aad06f90bd92e5401184fe95997f`, spec §8).
- **Le rapport nomme lui-même l'arbre et le SHA lus** : `/home/claude/hotesmart-dettes159`,
  `HEAD` = `89117928793c064e664c5b398c8f879313c892e1`, conformes au brief.
- **Seconde et dernière review du lot** (le lot ne touche pas l'envoi au
  voyageur : deux au plus). Aucun constat de sécurité, rien de bloquant : les
  correctifs partent sans nouvelle review.

## Fichiers cités par le rapport

| fichier cité | dans `git diff --name-only` de la plage |
|---|---|
| `apps/yield/prix.html` | oui |
| `docs/specs/spec-dettes-159-160.md` | oui |
| `docs/specs/inventaire-calendrier-yieldflow.md` | oui |
| `docs/kb/dettes-v1.md` | oui (lu, cohérent, sans constat) |
| `tests/dettes-159-160.test.js` | oui |
| `tests/palette-bleue-prediction.test.js` | oui |
| `tests/pilote-fenetre.test.js` | oui (lancé, sans constat) |
| `tests/prix-hote.test.js` | oui (lancé, sans constat) |
| « les 28 fichiers de test qui lisent prix.html » | **hors plage** — lancés seulement (653/653), aucun constat ne les vise |

## Ce que la review a re-mesuré, sans constat

- plus aucune référence vivante à `legende`, `yp-legende`, `yp-lg`,
  `pointille` dans la page (commentaires seulement) ; rendu radar →
  tendanceDuMois → grilleDuBien → tableau → pied → blocMarche ; script inline
  valide (`node --check`) ; aucune autre page ni feuille ne référence
  `.yp-legende` ;
- règles des lignes `.yp-table tr.…` **identiques à `449411dc`** (diff,
  tirets, pointillés, passé compris) ; par rapport à `main`, le diff de la page
  ne porte plus que le retrait de la légende, la dette 160 et des
  commentaires ; `.qpb-l.coupee` intact ;
- 34/34 sur les quatre fichiers ; « plus de légende » rouge contre `449411dc`
  et `f8b3e8bd` ; « les lignes gardent leur marque » vert contre `main`, rouge
  contre `f8b3e8bd` ; seules les protections propres à la légende sont
  parties.

## Suite donnée

| constat | gravité | suite |
|---|---|---|
| 1 — la spec décrit encore la légende hors du §8 : §3 Inventaire (« Rien n'est retiré »), §4 points 7-8, §5, §6 | à corriger | **corrigé** : bannière « remplacé par le §8 » en tête du §3 et du §6, §4 points 7-8 et §5 réécrits |
| 2 — trois commentaires de la page parlent encore d'« une légende » (l'un d'elle-même, deux de la grille) | mineur | **corrigé** : « plus aucune légende ne l'explique depuis le 2 décembre 2026 » ; « la grille » ailleurs |
| 3 — l'inventaire V5 dit « pas encore ouverte » **bleu** pointillé | mineur, préexistant | **corrigé** : gris pointillé depuis le 30 novembre 2026 |
| 4 — le test « les lignes gardent leur marque » interdisait tout regroupement de sélecteurs, au-delà de son but | mineur | **corrigé** : seul un sélecteur `.yp-lg` / `.yp-legende` dans la règle est refusé. Contre-épreuves inchangées (rouge contre `f8b3e8bd`, vert contre `main`) |
| 5 — titre de test « ont chacun leur gris » alors que seule l'existence des règles est vérifiée | mineur | **corrigé** : « ont chacun leur règle » |
