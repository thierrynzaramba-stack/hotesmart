# Les niveaux de prix en bleu acier — 30 novembre 2026 (branche `palette-niveaux-bleue`)

## 1. Décision

**Thierry, 30 novembre 2026, à la recette de la frise** (spec-yf-ecran-evenements.md §18) :
« la couleur des niveaux de prix ne va pas finalement, l'affichage est terne ».
Trois palettes lui ont été montrées côte à côte (gris actuel, maquette — quatre
bleus et un rouge brique —, bleus seuls) ; il choisit **les bleus seuls**, dans
un lot séparé, parti de `main` une fois la frise en production.

Avant de coder, deux conflits avec ses décisions d'avant lui ont été soumis :
- le **28 octobre 2026**, le bleu est réservé à « ce qui est cliquable » ;
- sur la Prédiction de prix, la barre **séjour** (`#4A7FA8`) et la ligne **« pas
  encore ouverte »** (`#B5C9DA`) sont déjà bleues, et se confondraient avec les
  niveaux 2 à 4.

Une proposition dessinée lui a été montrée (avant / après, Prédiction de prix et
frise) : **« ok »** (30 novembre 2026, 23:44). Elle porte :
- les niveaux en **bleus acier** — une seule teinte, désaturée, distincte du bleu
  vif des boutons (`--blue` / `--info`, `#2563EB`, 221°, 83 %) ;
- la barre **séjour** en **encre** (`--text`), comme sur la page des événements
  depuis le 30 octobre (« une teinte, des transparences, aucune confusion avec
  un niveau ») ;
- **« pas encore ouverte »** en **gris pointillé** ;
- la légende **« à vendre »** en **gris neutre** : elle empruntait la couleur du
  niveau 2, qui devient bleue.
Vendue (vert) et fermée (ambre) ne changent pas.

Elle **remplace** le « choix définitif » du 3 novembre 2026 (échelle d'encre) —
c'est Thierry qui le lève, et l'historique reste dans `docs/kb/charte-ui.md` §3.

## 2. Les cinq valeurs, et ce qui a été mesuré

Les bleus de l'aperçu, **niveaux 3 et 4 retouchés** pour que le chiffre tienne
4,5:1 avec l'encre prise dans l'échelle (V5) : `#6F9FC6` → `#7DA9CE` (4,13 →
4,68:1), `#3F6F99` → `#335E85` (4,18 → 5,35:1). Dit à Thierry avant de coder.

| jeton | valeur | niveau | TSL | encre (YieldFlow) | contraste | encre (V5) | contraste |
|---|---|---|---|---|---|---|---|
| `--niveau-1` | `#DCE5EE` | 1 · Base | 210° 35 % 90 % | `--text` | 13,66:1 | `--niveau-5` | 9,15:1 |
| `--niveau-2` | `#AFC9DF` | 2 · Moyen | 208° 43 % 78 % | `--text` | 10,15:1 | `--niveau-5` | 6,79:1 |
| `--niveau-3` | `#7DA9CE` | 3 · Haut | 207° 45 % 65 % | `--text` | 6,99:1 | `--niveau-5` | 4,68:1 |
| `--niveau-4` | `#335E85` | 4 · Très haut | 209° 45 % 36 % | `--bg` | 6,82:1 | `--niveau-1` | 5,35:1 |
| `--niveau-5` | `#1C3A5A` | 5 · Exceptionnel | 211° 53 % 23 % | `--bg` | 11,65:1 | `--niveau-1` | 9,15:1 |

⚠ **LE NIVEAU 4 CHANGE D'ENCRE** : il portait du texte noir sur le gris
`#8C8C8C` (5,18:1) ; sur `#335E85` le noir tomberait à 2,55:1. Il passe au
**clair**, comme le 5.

⚠ **CE QUE LE BLEU COÛTE, MESURÉ : LE HAUT DE L'ÉCHELLE SE RESSERRE.** Entre
deux niveaux voisins, l'écart de luminance devient 1,35 / 1,45 / 2,74 /
**1,71:1** (1-2, 2-3, 3-4, 4-5), contre 1,11 / 1,22 / 2,31 / **4,73:1** en gris.
Le bas s'écarte, le haut se rapproche : Très haut et Exceptionnel sont deux
bleus foncés. Sur les pastilles et la grille, ce qui les distingue reste le
**chiffre** (règle 2). ⚠ **Mais pas sur le calendrier du marché** (review du
30 novembre 2026) : ses cases portent le numéro du JOUR, pas celui du niveau,
et « favorable » et « pic » ne se séparaient plus que par la couleur, à
1,71:1. **Décision de Thierry, le même soir : « bleu + repère sur Pic »** —
les cases Pic reçoivent un anneau clair de 2 px (§4).

## 3. Les cinq règles de Thierry, réécrites

| règle | avant (3 novembre) | désormais (30 novembre) |
|---|---|---|
| 1 | le niveau colore la pastille ou la case, jamais la ligne ni la page | **inchangée** |
| 2 | le chiffre est toujours écrit | **inchangée** |
| 3 | ambre = fermée / fait pour vous, vert = hausse, rouge = baisse ; rien d'autre n'a de teinte (saturation 0 %) | ambre, vert, rouge **inchangés** ; les niveaux sont **une seule teinte, bleu acier** (200 à 220°, saturation ≤ 60 %), jamais le bleu vif des actions (`--blue`, 83 %) |
| 4 | pas de dégradé ni de brillance | **inchangée** |
| 5 | contraste texte/fond ≥ 4,5:1 sur les cinq | **inchangée** (4,68:1 au pire, niveau 3 en V5) |

⚠ **LE BLEU RÉSERVÉ AU CLIQUABLE (28 octobre) SE PRÉCISE, IL NE TOMBE PAS** :
le bleu **vif** (`--blue`, `--info`) reste aux actions et aux liens ; le bleu
**acier**, désaturé de moitié, porte les niveaux. Les deux se tiennent par la
saturation, et un test le mesure.

## 4. Inventaire (la forme ne supprime jamais le fond)

Tout ce qui lit `--niveau-*`, ou qui était bleu à côté d'un niveau :

| où | ce qui change | pourquoi |
|---|---|---|
| `public/style.css` (source) | cinq valeurs ; `.n-tres-haut` prend l'encre `--bg` | §2 |
| `shared/theme.css` (copie V5, 9 nov.) | cinq valeurs | la copie reste égale à la source |
| `shared/yield-evenements.css` | `.yfe-niv--4` prend l'encre `--niveau-1` | §2 |
| `shared/temperature-calendrier.js` (calendrier du marché) | replis aux nouvelles valeurs ; « favorable » (niveau 4) prend l'encre `--bg` et le liseré `--niveau-1` | le palier suit son niveau (décision du 3 novembre : Creux = 1 … Pic = 5) ; le liseré `--niveau-5` sur `--niveau-4` tombait à 1,71:1 |
| `apps/yield/prix.html` — séjour (`.yp-seg`) | `#4A7FA8` → `--text` ; N-1 `#7C8B9A` → `#8C8C8C` ; non confirmé `#D2DAE2` / `#D5DBE1` → `#DADADA` / `#E6E6E6` ; légende idem | §1 ; les trois anciennes valeurs étaient bleutées |
| `apps/yield/prix.html` — « pas encore ouverte » | `#B5C9DA` → `--text3`, pointillé gardé ; **légende dessinée comme la ligne** (carré blanc à bord gauche pointillé), pas en barre | §1 ; reste distinct de « non renseignée » (`#C9C9C9`, tirets, 1,68:1). En barre `--text3`, la légende était à 1,21:1 de la barre « séjour N-1 » (review du 30 novembre) |
| `apps/yield/prix.html` — légende « à vendre » | `var(--niveau-2)` → `var(--bg2)` | un état n'emprunte pas la couleur d'un niveau |
| `apps/yield/prix.html` — période sans niveau (`.qpb-bande--auto`) | pointillé `--niveau-4` → `--text2` | une période sans niveau ne prend aucune teinte (5,33:1, contre 3,36 avant) |
| `shared/temperature-calendrier.js` — palier « pic » | **anneau clair de 2 px** (`--tc-pic-repere`) sur ses cinq consommateurs (case, petite case, badge, deux légendes) | décision de Thierry du 30 novembre, sur constat de review : favorable / pic à 1,71:1, sans chiffre de niveau dans la case |
| `apps/yield/marche-global.html` — les trois années | `#9DB9E3` / `#5B87C9` / `#1E3F73` → `#ABABAB` / `--text2` / `--text` ; barres `#ABABAB` et `#D6D6D6` | décision de Thierry du 30 novembre, sur constat de review : la page montre des niveaux, et la courbe N était à 1,12:1 du niveau 5 |
| `docs/kb/charte-ui.md` §3 et §3 bis, `docs/charte/tokens.css` | réécrits, historique gardé | |

**Rien n'est retiré.** Le calendrier du marché redevient bleu par ses jetons :
c'est l'effet de la correspondance « Creux = niveau 1 … Pic = niveau 5 »,
confirmé par Thierry le 30 novembre (« bleu + repère sur Pic »).

**Laissé tel quel, et dit** :
- `apps/yield/marche.html` garde son échelle de « pacing » en bleus (`#D8E4F5`
  … `#234E8C`) : la page n'affiche **aucun** niveau, donc rien à confondre sur
  le même écran ;
- les légendes « à vendre » (`--bg2`) et « passée, restée vide » (`#FAFAFA`)
  restent presque identiques (1,04:1 ; 1,13:1 avant le lot) — défaut d'avant,
  à reprendre avec la légende entière : **dette 159** (`docs/kb/dettes-v1.md`) ;
- `.qpb-l.coupee { opacity: .55 }` (période coupée) atténue aussi l'encre : la
  pastille 3 y tombe à 2,45:1 (3,18 avant). Défaut d'avant, un peu aggravé ;
  la règle du dépôt est « on atténue le fond et le bord, jamais l'encre » —
  **dette 160** (`docs/kb/dettes-v1.md`), à reprendre avec la grille des
  périodes.

## 5. Le téléphone

Aucune règle propre au téléphone : les cinq jetons sont les mêmes partout, et
les pages mobiles les lisent par les mêmes classes. Rien n'est recopié.

## 6. Case performance (lot qui touche le front)

1. Un écran = un endpoint : **sans objet**, aucun appel touché.
2. Donnée non urgente : **sans objet**, aucune donnée.
3. Cache navigateur : **inchangé**.
4. `private, no-store` : **sans objet**.
5. Fichiers statiques : **inchangé** dans leur mode de service ; poids : des
   valeurs remplacées, quelques octets.
6. Lecture tronquée : **sans objet**.
7. Budget : **aucun appel ajouté**.
8. Mesure AVANT / APRÈS : **sans objet** pour l'appel (aucun serveur touché) ;
   les octets des feuilles se mesurent sur staging à la recette.

## 7. Recette (Thierry, sur staging puis en production)

1. « Ce qui fait bouger vos prix » : pastilles et barres en bleus, du clair
   (1) au marine (5) ; le chiffre se lit sur chacune.
2. Prédiction de prix : la grille du bien en bleus ; la barre de séjour en
   noir ; « pas encore ouverte » en gris pointillé ; légende « à vendre » en
   gris ; le bouton d'activation reste bleu vif, et ne se confond pas.
3. Le calendrier du marché : ses quatre paliers en bleus (creux → pic).
4. Téléphone : les mêmes couleurs.

## 8. Preuves

- `tests/palette-niveaux.test.js` réécrit à la règle du 30 novembre : table,
  règle 3 (une teinte bleu acier, saturation ≤ 60 %, `--blue` ≥ 75 %), encre
  et liseré de chaque classe (YieldFlow et V5) à leur seuil, replis du
  calendrier égaux à la source, et **le retour du test « les cinq valeurs ne
  vivent que dans la source, sa copie V5 et les replis »** (commentaires
  permis).
- `tests/palette-bleue-prediction.test.js` (neuf) : aucun séjour, état de nuit
  ni entrée de légende de la Prédiction de prix dans la bande bleue des niveaux
  (190-230°, saturation > 8 %) ; séjour à l'encre ; légende égale au tableau ;
  « pas encore ouverte » pointillé `--text3`, « non renseignée » à tirets.
- Trois garde-fous voisins mis aux nouvelles valeurs (replis du calendrier,
  légende « pas encore ouverte »).
- **Après review** : règle 3 mesurée en **écart CIELAB** (chroma des niveaux
  ≤ 35 ; ≥ 40 d'écart avec `--blue` et `--info`) ; pastille visible sur les
  quatre vrais fonds de ligne (meilleur du fond ou du liseré ≥ 3:1) ; encre de
  la copie V5 à 4,5:1 ; « pas encore ouverte » distincte de « non renseignée »
  par la couleur, et dessinée en carré pointillé dans la légende ; aucun
  `var(--blue)`, `var(--info)` ni `rgb()` sur un séjour ou un état ; repère de
  Pic sur ses cinq consommateurs (`tests/temperature-calendrier-dom.test.js`) ;
  années du marché global hors de la bande bleue.

Contre-épreuve contre `main` (`ea29e744`) : 7 rouges sur 13. Les six qui y
restent verts sont prouvés par mutation, une à une :

| mutation | rouge |
|---|---|
| copie V5 divergente (`--niveau-4: #3F6F99`) | valeurs, déclarations nommées |
| encre noire sur le 4 (YieldFlow) ; liseré foncé sur le 4 ; encre V5 du 4 foncée | règle 5 |
| repli gris resté ; liseré « favorable » foncé | retouches du 3 novembre (calendrier) |
| `--blue` désaturé | règle 3 |
| séjour resté bleu ; légende N-1 désaccordée | Prédiction 1 et 2 |
| « à vendre » emprunte le niveau 2 | Prédiction 1 et 3 |
| « pas encore ouverte » restée bleue | Prédiction 1 |
| un bleu de niveau en dur ailleurs | cinq bleus hors des fichiers nommés |
| *après review :* légende « pas encore ouverte » remise en barre | Prédiction 3 |
| *après review :* `--info` désaturé près des niveaux | règle 3 |
| *après review :* séjour en `var(--blue)` | Prédiction 1 et 2 |
| *après review :* « non renseignée » au même gris | Prédiction 3 |
| *après review :* liseré de Base trop pâle | règle 5 (fonds de ligne) |

**Review** : une, sans constat de sécurité ; sept constats, tous traités sans
nouvelle review — deux par décision de Thierry (repère sur Pic, années du
marché global en gris), deux notés en dette (voir §4). Trace :
docs/recette/reviews-palette-niveaux-bleue.md.

Suite complète : **9 655 verts, 0 rouge** (1 saut conditionnel préexistant, le
1er du mois). Horloge décalée J+60 et J+200 : 93/93 sur les fichiers touchés.
