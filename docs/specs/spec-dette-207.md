# Dette 207 — un titre de mois prend une seule majuscule, en tête

Fil logements, 17 décembre 2026, accord de Thierry du même jour (« oui » à
« la page Événements, puis la dette 207 »). Branche `fix-dette-207`, partie de
main `79886d89`.

## 1. Le défaut

`Intl` écrit le mois dans la langue de l'hôte, et l'espagnol écrit
« diciembre de 2026 ». Le CSS `text-transform: capitalize` met une majuscule à
CHAQUE mot : l'écran affichait « Diciembre De 2026 ». Invisible en français et
en anglais, et invisible de jsdom, qui n'applique pas le CSS. Relevé à la
recette du lot 2b des pages V5 (Prestataires, corrigé dans ce lot-là) ; la
dette 207 nommait deux autres écrans.

## 2. Ce qui change

| écran | élément | avant | après |
|---|---|---|---|
| `/calendrier` | titre du mois (`.cal-mois__nav b`, téléphone) | `capitalize` dans `shared/ui.css` | majuscule posée par la page (`moisTitre`) |
| `/menages`, fenêtre de configuration | titre des deux mois (`.men-cfg__moisNom`) | `capitalize` dans `shared/ui.css` | majuscule posée par `nomMois` |
| marché global et température (YieldFlow) | navigation et vue des douze mois (`.tc-nav h3`, `.tc-mois h3`) | `capitalize` dans les styles du module | majuscule posée par `titreMois` — **trouvé en cherchant, hors du texte de la dette** |

Rien d'autre ne bouge : en français et en anglais, l'écran est le même qu'avant
(le CSS posait déjà cette majuscule-là) ; seul le texte du nœud la porte
maintenant. Les tests qui lisaient le titre en minuscule (« octobre 2026 »)
lisent ce que l'écran montrait déjà (« Octobre 2026 »).

## 3. Inventaire de `capitalize` (la forme ne supprime jamais le fond)

Trois règles restent, et c'est voulu : leur texte n'est pas écrit par `Intl`
dans la langue de l'hôte.

| fichier | règles | raison, vérifiée par le test dans le source |
|---|---|---|
| `pages/book.html` | 1 | le mois vient de la table du moteur (`t.mois`), un mot |
| `apps/menages/public.html` | 3 | dates en français fixe (`fr-FR`) |
| `apps/yield/prix.html` | 1 | le mois vient de la table française `MOIS` |

## 4. Preuves

- `tests/titres-de-mois.test.js` :
  - inventaire des règles `capitalize` de tout ce que le site sert (`shared/`,
    `pages/`, `apps/`, `components/`, `public/`, `core/` et les pages à la
    racine ; feuilles, `<style>`, styles en ligne et styles injectés par les
    modules ; la règle en toute casse et sa forme JavaScript `textTransform`),
    commentaires exclus. Seules les trois exemptions sont admises, et la raison
    de chacune est vérifiée dans le source ;
  - `/calendrier` au téléphone : « Diciembre de 2026 », « Décembre 2026 »,
    « December 2026 » ;
  - calendrier du marché, navigation et douze mois, dans les trois langues et
    sans langue (français d'avant).
- `tests/menages-mode-rang-dom.test.js` : la fenêtre de configuration,
  « Diciembre de 2026 / Enero de 2027 » et ses équivalents fr et en.
- Contre-épreuves : les quatre tests rougissent sur main `79886d89`. Une règle
  `capitalize` ajoutée à `shared/ui.css` rougit ; `public.html` qui passerait
  à la langue de l'hôte rougit aussi.

## 5. Case performance (8 points)

1. Endpoint d'écran : sans objet, aucun appel ajouté ni retiré.
2. Donnée non urgente : sans objet.
3. Cache navigateur : sans objet.
4. `private, no-store` : sans objet, aucun endpoint touché.
5. Fichiers statiques : `shared/ui.css` et `shared/temperature-calendrier.js`
   changent de contenu, mêmes règles de cache qu'avant.
6. Lecture tronquée : sans objet.
7. Budget : inchangé, aucun appel ni requête.
8. Mesure AVANT / APRÈS : aucun appel ni requête ajouté ou retiré ; les
   octets au §6.

## 6. Mesures (fichiers, main `79886d89` → la branche)

| fichier | octets | compressé (gzip -9) |
|---|---|---|
| `shared/ui.css` | 203 390 → 203 334 (−56) | 50 347 → 50 322 |
| `shared/temperature-calendrier.js` | 24 707 → 25 032 (+325) | 8 654 → 8 833 |
| `pages/calendrier.html` | 167 405 → 167 645 (+240) | 50 082 → 50 189 |
| `pages/menages.html` | 173 408 → 173 648 (+240) | 54 438 → 54 570 |

L'essentiel de l'ajout est fait des commentaires qui disent pourquoi.

## 7. Relecture 1 (agent distinct, `79886d89..dfc022d0`) — rapport intégral

Archivé aussi hors dépôt (`/home/claude/revues/dette-207-relecture-1.md`).

Arbre lu : `/home/claude/hotesmart-dette-207`, branche `fix-dette-207`, tête `dfc022d09be19392c0fb414f91c109c102e96c58`, plage `79886d8981d2e839ef11bc1f4af801955e4fa0c5..dfc022d09be19392c0fb414f91c109c102e96c58`.

## CONSTAT DE SÉCURITÉ : non

## Constats

1. **tests/titres-de-mois.test.js:52 et :47 — gravité moyenne (le test est plus faible qu'il ne le dit, aucun défaut dans le code d'aujourd'hui).** L'inventaire des règles `capitalize` ne voit pas certaines zones du site. Une règle `capitalize` ajoutée à ces endroits laisse le test vert.
   - **Retrait des commentaires trop large.** `sansCommentaires` retire les blocs `/* */` **avant** les commentaires HTML, et sans regarder ce qui précède le `/*`. Deux fichiers sont en grande partie ignorés :
     - `pages/aujourdhui.html` : les lignes 26 à 1690 (93 373 caractères). Le `/*` vient de « i18n/*.json » dans le commentaire HTML de la ligne 26, et la zone court jusqu'au premier `*/` du script. C'est justement l'accueil, qui écrit des mois par `Intl` dans la langue de l'hôte (lignes 2330, 2920, 3293).
     - `shared/logement-fiche.js` : les lignes 330 à 1198 (48 075 caractères), à cause de `accept="image/*"` (ligne 330).
   - **Fichiers servis non parcourus.** `core/` (servi : `pages/avis.html` importe `/core/avis/cartes.js`, et `core/avis/fenetre-evaluation.js` injecte sa propre feuille de style sur quatre écrans) et `index.html` à la racine (il a un `<style>`).
   - **Preuve.** Copie de la branche dans /tmp, ajout d'une règle, puis lancement du test « exemptions » :
     ```
     1. capitalize dans core/avis/fenetre-evaluation.js (styles injectés)  → # pass 1  # fail 0
     2. capitalize dans le <style> de index.html                           → # pass 1  # fail 0
     3. capitalize dans shared/logement-fiche.js, ligne 600                → # pass 1  # fail 0
     5. style="text-transform: capitalize" dans aujourdhui.html, ligne 1000 → # pass 1  # fail 0
     4. témoin : même ajout dans shared/ui.css                             → # pass 0  # fail 1
     6. témoin : même ajout dans aujourdhui.html, ligne 3000 (zone vue)    → # pass 0  # fail 1
     ```
   - **Correctif mesuré sur l'arbre réel.** Ajouter `core` aux dossiers parcourus et `index.html`. Retirer d'abord les commentaires HTML `<!-- -->`, puis les `/* */` seulement en début de ligne ou après un blanc, `{`, `}` ou `;` (`(^|[\s{};])\/\*`).
     - Résultat sur l'arbre réel : 143 fichiers, exactement les trois mêmes exemptions (`book.html:1`, `public.html:3`, `prix.html:1`). Le commentaire de `apps/menages/prestataires.html:1939` reste retiré.
     - Résultat sur la copie piégée : `shared/logement-fiche.js` et `index.html` sont bien vus.

2. **tests/titres-de-mois.test.js:53 — gravité mineure.** La recherche ne repère que `text-transform: capitalize` en minuscules. Elle ne voit ni une écriture en majuscules (le CSS accepte `TEXT-TRANSFORM: Capitalize`), ni la forme JavaScript `style.textTransform = 'capitalize'`. Aucun cas dans le dépôt aujourd'hui (`grep -rni capitalize` sur tout le dépôt). Le correctif du constat 1 peut inclure `/text-transform\s*:\s*capitalize|textTransform\s*[:=]\s*['"\`]capitalize/gi`.

3. **docs/specs/spec-dette-207.md:43-44 et docs/kb/dettes-v1.md:216 — gravité mineure (le document dit plus que le code).**
   - La spec annonce un « inventaire de toutes les règles `capitalize` du site (CSS, `<style>`, styles des modules) ».
   - Le registre dit « inventorie toutes les règles `capitalize` du site ».
   - Les deux sont faux pour `core/`, `index.html` et les zones du constat 1. À corriger avec le constat 1, ou à nuancer.

4. **Remarque sans gravité.**
   - `shared/temperature-calendrier.js:45` : le commentaire dit « Au milieu d'une phrase, le mois reste `moisL` ». Or `moisL` n'a plus aucun autre appelant que `titreMois` (vérifié par `grep`). Ce n'est pas faux, mais la phrase décrit un usage qui n'existe pas.
   - L'une des trois règles exemptées de `apps/menages/public.html`, `.dispo-mois h6` (ligne 211), ne vise aucun élément : il n'y a aucun `<h6>` dans la page. Exemption sans danger.

## Ce qui a été vérifié et tient

**1. Les titres sont corrects sur les trois écrans.**
- Résultat obtenu : « Diciembre de 2026 », « Décembre 2026 », « December 2026 » sur `/calendrier` au téléphone, dans la fenêtre de configuration de `/menages`, et dans le calendrier du marché (navigation et vue des douze mois).
- Sans `parlerLangue`, le module retombe sur `moisFr`, puis `toLocaleUpperCase('fr')` donne « Décembre 2026 ».
- Si `langue.date` lève une erreur, le texte retombe sur `moisFr`.
- Si l'objet de langue n'a pas de `lang` (cas du test d'intégration), la langue retenue est `'fr'`.
- En réel, `I18n.lang` existe bien : c'est un getter de `shared/i18n/i18n.modele.js:137`, et les deux pages du marché appellent `parlerLangue(I18n)`.
- `toLocaleUpperCase` reçoit la langue de la page (`langue()` dans `calendrier.html:150` et `menages.html:199`). Il ne lève pas d'erreur plus souvent que `Intl.DateTimeFormat`, appelé juste avant.

**2. Aucun autre affichage n'est touché.**
- Chacune des quatre classes (`cal-mois__nav`, `men-cfg__moisNom`, `tc-nav`, `tc-mois`) n'est utilisée qu'à un seul endroit, le titre de mois.
- `moisTitre`, `nomMois` (dans `menages.html`) et `titreMois` ne servent qu'aux titres.
- Les dates au milieu d'une phrase (`jourL` dans les `aria-label`, `dateLongue`) restent en minuscule. Le test d'intégration le prouve avec « 5 octobre 2026 : Pic, Fête ».
- Le libellé `mois-libelle` de `calendrier.html` est masqué sur les deux écrans.
- Sur l'ensemble du dépôt, plus aucun `capitalize` ne touche un texte écrit par `Intl` dans la langue de l'hôte.

**3. Sécurité.** Les titres restent échappés comme avant : `esc(moisTitre)`, `esc(nomMois(m))`, `ech(titreMois(m))`. Aucune insertion nouvelle.

**4. Les trois exemptions sont réellement sans danger.**
- `pages/book.html` : le titre vient de la table `t.mois`, un mot par mois (l'espagnol donne « Diciembre 2026 »).
- `apps/menages/public.html` : le titre vient de `moisLisible`, toujours en `fr-FR`, et la page n'utilise aucun `I18n`.
- `apps/yield/prix.html` : `#yp-mois` vient de la table française `MOIS`, et la page n'utilise aucun `I18n`.

**5. Tests.**
- Suite demandée : 370 tests, 370 verts, 0 rouge. `tests/prestataires-i18n.test.js` et `tests/masquage-hidden.test.js` : 18 verts sur 18.
- Contre-épreuve sur l'ancien code (`git archive 79886d89` + tests neufs) : 12 rouges sur 116. Ce sont les 4 tests neufs et les 8 tests modifiés. L'inventaire y liste `shared/temperature-calendrier.js: 2` et `shared/ui.css: 2`.
- Horloge décalée de 60 et 200 jours : 116 verts sur 116, 0 rouge.

**6. Les tests modifiés n'ont rien perdu.** Seule la casse attendue change.
- Le test d'intégration en espagnol passe de `/octubre/` à une égalité stricte (`'Octubre de 2026'`). Il est donc plus exigeant.
- `rendre('fr')`, rendu avec le dictionnaire, est toujours comparé caractère par caractère au rendu sans langue.

**7. Documents.**
- Les mesures d'octets du §6 de la spec sont exactes au caractère près (brut et gzip -9, pour les quatre fichiers).
- La base `79886d89` est bien dans `origin/main`. `main` a avancé depuis, sans toucher aucun fichier du diff et sans ajouter de `capitalize`.
- La forme de la ligne 207 du registre (barrée + « SOLDÉE ») est celle des autres dettes soldées.

**8. Propreté de la review.** Les dossiers temporaires de /tmp ont été supprimés. L'arbre est intact : `git status` ne montre que le lien `node_modules`, déjà présent avant la review.

## Fichiers lus

**Dans le diff :** `shared/ui.css`, `pages/calendrier.html`, `pages/menages.html`, `shared/temperature-calendrier.js`, `tests/titres-de-mois.test.js`, `tests/menages-mode-rang-dom.test.js`, `tests/temperature-calendrier-dom.test.js`, `tests/marche-global-page-dom.test.js`, `tests/integration-v5-lot-2.test.js`, `docs/kb/dettes-v1.md`, `docs/specs/spec-dette-207.md`.

**Lus pour le contexte seulement :**
- les exemptions : `pages/book.html`, `apps/menages/public.html`, `apps/yield/prix.html` ;
- la langue et les dates : `shared/i18n/i18n.modele.js`, `shared/calendrier-contrat.js` (`dateIntl`) ;
- les appels à `parlerLangue` : `apps/yield/marche-temperature.html`, `apps/yield/marche-global.html` ;
- les angles morts du constat 1 : `pages/aujourdhui.html`, `shared/logement-fiche.js`, `core/avis/fenetre-evaluation.js`, `index.html`, `public/style.css`, `pages/biens.html`, `apps/menages/prestataires.html` (ligne 1939).

## 8. Suites de la relecture 1

Aucun constat de sécurité : corrigé sans nouvelle relecture.

| Constat | Suite |
|---|---|
| 1. Inventaire plus étroit qu'annoncé | `core/` et les pages à la racine sont parcourus ; commentaires HTML retirés d'abord, puis un `/*` seulement en début de ligne ou après un blanc, `{`, `}` ou `;`. Le test vérifie qu'il voit `index.html` et `core/avis/fenetre-evaluation.js`. Rouges maintenant : une règle dans les styles injectés de `core/`, dans le `<style>` d'`index.html`, dans `shared/logement-fiche.js` après `image/*`, dans `pages/aujourdhui.html` ligne 1000. Sur l'arbre réel : les trois mêmes exemptions. |
| 2. Casse et forme JavaScript | La règle se cherche en toute casse, et `textTransform = 'capitalize'` aussi. Rouges : `TEXT-TRANSFORM: Capitalize` dans `shared/ui.css`, `style.textTransform = "capitalize"` dans `shared/nav.js`. |
| 3. Documents qui disaient plus que le code | Spec §4 et registre décrivent maintenant le périmètre réel. |
| 4. Remarques | Commentaire de `titreMois` corrigé. La règle `.dispo-mois h6` de `public.html`, qui ne vise rien, reste comptée telle quelle : la retirer sort de la dette. |
