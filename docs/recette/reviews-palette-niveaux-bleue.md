# Review du lot « palette bleue » — trace

- **Arbre** : `/home/claude/hotesmart-palette`
- **Branche** : `palette-niveaux-bleue`
- **Plage relue** : `ea29e744d92a6f4fee74e43e95e427ade541d174..7505fb96edaed6224989360326c38724062e751a`
  (un commit, 13 fichiers). SHA collés depuis `git rev-parse`.
- **Le rapport nomme lui-même l'arbre et le SHA lus**, conformes au brief.
- **Une review**, aucun constat de sécurité (CSS, HTML, commentaires et tests
  seulement) : les correctifs partent sans nouvelle review. Le lot ne touche pas
  l'envoi au voyageur.

## Fichiers cités par le rapport

| fichier cité | dans `git diff --name-only` de la plage |
|---|---|
| `apps/yield/prix.html`, `shared/temperature-calendrier.js`, `shared/yield-evenements.css`, `shared/theme.css`, `public/style.css` | oui |
| `tests/palette-niveaux.test.js`, `tests/palette-bleue-prediction.test.js`, `docs/specs/spec-palette-niveaux-bleue.md` | oui |
| `apps/yield/marche-global.html` | **hors plage, et c'est voulu** : le brief demandait de chercher dans tout le dépôt ce qui lit les niveaux ; le rapport le signale lui-même (constat 3) |

## Ce que la review a re-mesuré, sans constat

Contrastes du tableau §2 (13,66 / 10,15 / 6,99 / 6,82 / 11,65 et 9,15 / 6,79 /
4,68 / 5,35 / 9,15), teintes et écarts entre niveaux voisins ; contre-épreuve
7 rouges sur 13 contre `main` ; suite 9 653 verts ; séjour à l'encre et contour
« chevauche » (2,68:1 contre 1,51 avant) ; bande « sans niveau » `--text2`
(5,33:1) ; frise V5 ; aucun niveau sur l'accueil, le calendrier ni les
comparables ; aucun mode sombre actif.

## Suite donnée

| constat | gravité | suite |
|---|---|---|
| 1 — légende : « pas encore ouverte » (barre `--text3`) à 1,21:1 de « séjour N-1 » (barre `#8C8C8C`), même forme ; « à vendre » contre « passée » à 1,04:1 | défaut | **corrigé** : la légende dessine l'état comme sa ligne (carré blanc à bord gauche pointillé, `pt()`), test Prédiction 3. « À vendre » / « passée » : défaut d'avant (1,13:1), **dette 159** du registre (§4 de la spec) |
| 2 — calendrier du marché : favorable / pic à 1,71:1, encre blanche sur les deux, pas de chiffre de niveau dans la case | défaut | **décision de Thierry (30 novembre) : « bleu + repère sur Pic »** — anneau clair de 2 px sur les cinq consommateurs ; phrase de la spec corrigée ; test dédié |
| 3 — `apps/yield/marche-global.html` : années en bleus de la même famille que les niveaux (courbe N à 1,12:1 du niveau 5) ; « ++ » de `prix.html` à ΔE 6,1 du niveau 4 | défaut (inventaire) | **décision de Thierry (30 novembre) : « années en gris »** — `#ABABAB` / `--text2` / `--text`, test dédié. Le « ++ » est un texte, pas un fond : laissé |
| 4 — chiffres faux et commentaires périmés (2,99 → 2,55 ; 2,19 → 1,71 ; en-têtes de `yield-evenements.css` et du module ; « la ligne bleue » ; « 3,36:1 au pire » ; « 1,02-1,45:1 » ; liseré « 4 ou 5 » ; « moitié moins saturée ») | mineur | **corrigés** |
| 5 — la règle 3 ne mesurait pas la distance au bleu des actions (#4470C4 passait) | mineur | **corrigé** : écart CIELAB ≥ 40 à `--blue` et `--info`, chroma ≤ 35 ; prouvé par mutation |
| 6 — liseré mesuré contre son seul fond ; `var(--blue)` / `rgb()` non vus ; « distinct de non renseignée » vérifié par les seuls tirets | mineur | **corrigés** : meilleur du fond ou du liseré ≥ 3:1 sur les quatre fonds de ligne ; `var(--blue|--info)` et `rgb()/hsl()` refusés ; écart de couleur ≥ 1,3:1 exigé |
| 7 — `.qpb-l.coupee { opacity: .55 }` atténue l'encre (pastille 3 à 2,45:1) | mineur, préexistant | **dette 160** du registre (§4 de la spec) |
