# Reviews — lot `messages-saisie-figee`

Lot d'écran (pas d'envoi au voyageur) : **une** review. Spec :
`docs/specs/spec-messages-saisie-figee.md`.

## Review 1 — 9 décembre 2026

- **Arbre** : `/home/claude/hotesmart-saisie`, branche `messages-saisie-figee`.
- **Plage** : `4498d3cb13e44e3d5bae84405a2c07dd546864ac..4b2c84a1fe6acdfc2a1dbbee436596838345e91b`.
- **Contrôle de l'arbre** : la review rend HEAD `4b2c84a1…` et la bonne
  branche. Fichiers du diff cités : `shared/ui.css`,
  `tests/messages-saisie-figee.test.js` et la spec. `pages/messages.html`
  n'était pas dans le diff ; il est cité comme contexte, dans ce même arbre.
- **Sécurité** : aucun constat.

| # | gravité | constat | suite |
|---|---|---|---|
| 1 | à corriger | 81 px ne vaut que si la barre tient sur une ligne. Elle fait 141 px sur deux lignes et 191 px sur trois (en français, sous 1130 px de large), et la saisie passait alors 60 à 110 px sous l'écran. | **Corrigé** : body en colonne de la hauteur de l'écran, et la grille prend ce qui reste. |
| 2 | à corriger | `renderFil` descendait au dernier message avant de montrer la saisie, si bien que le dernier message était coupé d'environ 70 px au premier fil ouvert. | **Corrigé** : la descente est passée en fin de `renderFil`. |
| 3 | mineur | `100vh` sur tablette avec barre d'adresse. | **Corrigé** : `100dvh` après `100vh`, dans la règle du correctif 1. |
| 4 | — | Défilement de la fenêtre : rien de cassé. La pastille « Nouveau message » fonctionne désormais aussi sur ordinateur. | Signalé pour la recette (spec §2). |
| 5-7 | — | Tiroirs et menus, autres pages, frontière 900 / 899 px : rien à signaler. | — |
| 8 | mineur | Le test 3 restait vert si on supprimait la descente : la chaîne existe ailleurs. | **Corrigé** : le test est borné à `renderFil` et exige l'ordre. |
| 9 | mineur | Le test du téléphone ne voyait pas une hauteur posée hors media query. | **Corrigé** : la règle de base et le bloc téléphone sont lus par déclaration. |
| 10 | mineur | Le test 1 lisait le texte exact de la règle. | **Corrigé** : il lit déclaration par déclaration. |

## Après les correctifs

Mutations faites sur des copies de l'arbre. Les cinq sont rouges :
- constante remise ;
- `min-height: 0` retiré ;
- descente remise avant la saisie ;
- hauteur posée hors media query ;
- classe du body retirée.

Contre-épreuve contre `main` (`git archive 4498d3cb…`) : 3 rouges, sur les trois tests du lot. Les 2 gardes restent verts.

Mesure en Chrome sans écran, sur la vraie barre et le vrai `<main>`, avec un harnais hors dépôt :

| largeur | barre du haut | page avant → après | résultat |
|---|---|---|---|
| 1536 px | 81 px | 2 838 → 643 | saisie visible, fil et liste défilants, dernier message entier |
| 1280 px | 81 px | — → 643 | idem |
| 1130 px | 81 px | — → 643 | idem |
| 1024 px | 141 px | 3 768 → 643 | idem |
| 950 px | 141 px | — → 643 | idem |
| 900 px | 191 px | 3 818 → 643 | idem |

643 px est la hauteur utile de la fenêtre. Un tiret signifie que l'état d'avant n'a pas été mesuré à cette largeur.
