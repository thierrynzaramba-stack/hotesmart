# Review du lot « Super admin lot 2 — écrans étroits » (branche `super-admin-mobile`)

Lot qui ne touche ni l'envoi au voyageur ni le serveur : une review. Aucun
constat de sécurité ni de défaut : les constats mineurs sont corrigés sans
nouvelle review (CLAUDE.md, « une review par commit »). Le rapport est
recopié ici mot pour mot.

## Review 1 — reçue le 16 décembre 2026

- Lancée sur : `/home/claude/hotesmart`, branche `super-admin-mobile`, plage
  `bb5501ff75c0536e2bf6a808843ce541f846297d..993751a055a9d9b3f929f4bb064b97614493a39a`.
- Contrôle d'arbre : arbre, branche, HEAD et plage déclarés par la review =
  ceux du brief.
- Contrôle des fichiers cités : `pages/admin-rur5dlryc0.html`,
  `shared/admin-comptes-vue.js`, `tests/super-admin-vue.test.js` et
  `tests/lecture-admin-front.test.js` sont dans le diff. `lib/admin-comptes.js`,
  `.vercelignore` et `REVIEW.md` sont cités comme lus hors du diff, sans
  constat.

### Rapport

Arbre lu : /home/claude/hotesmart, branche super-admin-mobile, HEAD = 993751a055a9d9b3f929f4bb064b97614493a39a. Plage : bb5501ff75c0536e2bf6a808843ce541f846297d..993751a055a9d9b3f929f4bb064b97614493a39a. L'arbre n'a pas été modifié (`git status` vide).

Verdict : aucun constat de sécurité ni de défaut dans le code du lot. J'ai trois constats mineurs, dont deux portent sur la solidité des tests, et une remarque d'affichage.

#### Constats

**1. Mineur (test, E). `tests/super-admin-vue.test.js:114-126`**
Le test « la page » vérifie le câblage par des expressions régulières sur le source, pas par le comportement. Aucun autre test ne charge cette page dans un DOM (les seuls tests qui la lisent font de la recherche de texte). J'ai essayé trois mutations hors de l'arbre, et la suite reste à 7 verts sur 7 pour chacune :
- **M10** : les cartes déplacées hors de `data-bind="vue"`. « Voir le compte » ne réagit plus et les cartes ne sont plus masquées par `vue`.
- **M11** : la ligne `$('cartes').innerHTML = …` est supprimée. L'écran téléphone est vide.
- **M12** : la ligne `$('vue').hidden = false` est supprimée. La page est vide quelle que soit la largeur.

Correctif proposé :
- Charger `PAGE` dans JSDOM et vérifier `vue.contains(cartes) && vue.contains(lignes)` ; cela attrape M10.
- Pour M11 et M12, exécuter le script de la page avec des doubles pour les imports et pour `fetch`.

**2. Mineur (test, C/E). `tests/super-admin-vue.test.js:84-86`**
Le cas « fait » (« Jamais », « Aucun ») n'est vérifié que sur la carte. Mutation M14 : la ligne du tableau affiche un autre libellé que « Jamais » pour un compte jamais connecté. Les tests restent à 7 verts sur 7.
Correctif proposé : boucler sur `[carte, ligneTableau]`, comme le fait le bloc juste au-dessus.

**3. Mineur (hérité de la V1, déplacé tel quel). `shared/admin-comptes-vue.js:51` et `:63`**
Si une date est illisible, `dateHeure` ou `date` rendent `null`, puis `echapper(null)` rend une chaîne vide. La cellule et la case de la carte sont alors vides, sans « — » ni « Jamais ». Le serveur envoie des horodatages Auth valides, donc le cas est improbable.
Correctif proposé : `(f(x) && echapper(f(x))) || TIRET`.

**4. Remarque d'affichage, mesurée (`pages/admin-rur5dlryc0.html:39-40`)**
J'ai mesuré au banc, dans Chrome sans tête, avec une copie hors dépôt, un e-mail de 70 caractères et 4 canaux. À 1280 px comme à 1600 px, le conteneur `.page` limite le tableau à 1102 px. La colonne e-mail fait alors 111 px de large et 162 px de haut, soit environ 7 lignes. Le plafond de 240 px n'est jamais atteint. J'ai essayé un `min-width: 200px` sur cette colonne : le tableau redéborde (1130 px pour 1102 px disponibles) et « Voir » sort du cadre. C'est donc un compromis à arbitrer en recette, pas une erreur.

#### Points vérifiés sans constat

**A. Injection HTML.** Toutes les valeurs venant de l'hôte passent par `echapper`, dans la ligne et dans la carte : e-mail, nom, téléphone (texte et `href`), identifiant (`title` et `data-voir`), canaux via `nomCanal`, année de la carte, dates et CA formatés ; `biens` et `biens_archives` passent par `Number()` ; le pied et le résumé ne contiennent que des nombres et `echapper(euros())`. Le lien `tel:` a un préfixe fixe. Les attributs sont entre guillemets doubles, et `"` est échappé. Les mutations M1 (e-mail), M2 (identifiant), M3 (`tel:`) et M9 (année) font toutes rougir le test d'injection.

**B. Régressions de la page.** Un seul écouteur, sur `vue`, qui contient le tableau et les cartes. Le garde-fou de compte propre passe toujours avant `charger()` ; le nouveau module n'a pas d'effet de bord. Conservés : « Page introuvable. » sur un 404, la recherche, le pied, la légende, `titre-ca`. Aucun appel restant à une fonction déplacée hors de la page.

**C. Règles d'affichage.** Les deux rendus passent par `morceaux`, et les totaux par `totaux`. Léger mieux : un `ca_cents` absent (`undefined`) donne maintenant « indisponible » et « au moins » dans les deux vues. Le serveur envoie toujours `null`, donc rien ne change à l'écran aujourd'hui.

**D. Page difficile à trouver.** `git grep rur5dlryc0 -- shared/` ne rend rien ; le module n'est importé que par la page admin ; les chemins de `docs/` cités en commentaire ne sont pas déployés (`.vercelignore`).

**E. Tests.** Contre le code d'avant, les tests rougissent seulement parce que le module n'existe pas (ENOENT), ce qui ne prouve rien selon la règle 19. 14 mutations hors de l'arbre : 10 font rougir (M1 à M9, M13), 4 restent vertes (M10, M11, M12, M14 — constats 1 et 2). Les tests du module respectent la règle 22.

**Mesures au banc :** à 1280 px et à 1200 px, tableau affiché, aucun débordement, « Voir » à 1179 px pour un bord de cadre à 1192 px. À 1199 px, les cartes. À 390 px (dans une iframe), aucun débordement, bouton haut de 44 px.

### Suite donnée (sans nouvelle review)

- 1 : test dans un vrai DOM (JSDOM) : les quatre zones de rendu sont dans le
  conteneur `vue`, qui commence masqué ; le script peint lignes, cartes et
  résumé et révèle `vue`. Mutant M10 : rouge. (M11 et M12 restent gardés par
  la présence des lignes de peinture, pas par une exécution de la page :
  exécuter le module de page avec ses imports doublés n'a pas été fait.)
- 2 : « Jamais » et « Aucun » vérifiés dans les deux vues.
- 3 : une date illisible affiche « — » dans les deux vues, testé.
- 4 : compromis laissé à la recette de Thierry (un e-mail très long s'étale
  en hauteur plutôt que de pousser « Voir » hors de l'écran).
