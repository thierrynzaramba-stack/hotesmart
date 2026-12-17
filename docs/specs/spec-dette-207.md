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
  - inventaire de toutes les règles `capitalize` du site (CSS, `<style>`,
    styles des modules), commentaires exclus. Seules les trois exemptions sont
    admises, et la raison de chacune est vérifiée dans le source ;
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
| `shared/temperature-calendrier.js` | 24 707 → 25 026 (+319) | 8 654 → 8 837 |
| `pages/calendrier.html` | 167 405 → 167 645 (+240) | 50 082 → 50 189 |
| `pages/menages.html` | 173 408 → 173 648 (+240) | 54 438 → 54 570 |

L'essentiel de l'ajout est fait des commentaires qui disent pourquoi.
