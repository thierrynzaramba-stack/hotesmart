# Lot `menages-mois-visible` — le nom du mois reste à l'écran quand on fait défiler les jours

Demande de Thierry, 22 décembre 2026 :

> « sur la page de calendrier des prestataires, sur mobile, quand on défile, le
> mois finit par ne plus être affiché et on ne sait plus le mois en cours »

## 1. Cause, mesurée dans le code

La page Ménages (le planning de garde des prestataires) et le Calendrier
ordinateur partagent la même bande des dates : `shared/bande-jours.js`
(décision du 13 octobre 2026 : un seul composant pour les deux plannings).

Cette bande rendait **une cellule de 46 px par jour** sur la ligne des mois. Le
nom du mois n'était écrit **que dans la cellule du premier jour**. Dès qu'on
faisait défiler vers la droite au-delà de ce jour, le nom sortait de l'écran.
Au téléphone, l'écran montre sept jours environ : le mois disparaissait dès la
première semaine.

Le défaut est le même au Calendrier sur ordinateur, sur les vues de 3, 6 et
12 mois. Il ne concerne pas le Calendrier au téléphone, qui affiche un mois à
la fois avec son nom en en-tête collant.

## 2. Correction

- **`shared/bande-jours.js`** rend **une cellule par mois**, étalée sur ses
  jours (`grid-column: span N`). Le nom est dans un élément intérieur,
  `.cal-bande__mois-nom`. La somme des N vaut le nombre de jours : la ligne des
  mois reste alignée sur celle des dates.
- **`shared/ui.css`** rend `.cal-bande__mois-nom` **collant** au bord de départ
  (`position: sticky`, `inset-inline-start: calc(var(--cal-col, 0px) + 1px)`) :
  - à l'ordinateur, il se cale juste après l'angle (110 px) ;
  - au téléphone, sur la page Ménages, `--cal-col` vaut 0 et il se cale au bord.

  Un élément collant ne sort pas de sa cellule. Il suit donc le défilement tant
  que son mois est à l'écran, et le mois suivant le **pousse** en arrivant.
- Le liseré bleu du début de mois reste à sa place, au premier jour.

Une seule modification dans le composant partagé corrige les deux écrans. Le
mobile et l'ordinateur ne divergent pas (règle « le mobile suit
l'ordinateur »).

## 3. Mesure du comportement (Chrome sans tête, banc hors dépôt)

Le banc pose la bande réelle (`bandeJoursHtml`, `theme.css`, `ui.css`) dans le
gabarit de chaque écran. Il fait défiler la page et relève la position du nom
du mois à l'écran. Fenêtre : 91 jours à partir du 22 décembre 2026.

**Page Ménages au téléphone** (`.men-tete` synchronisée par `scrollLeft`) :

| défilement | noms visibles (bord gauche en px) |
|---|---|
| 0 | décembre 2026 à 19, janvier 2027 à 479 |
| 200 | décembre 2026 à 17 (collé) |
| 400 | décembre 2026 à −34, poussé par janvier 2027 à 79 |
| 600 | janvier 2027 à 17 (collé) |
| 2300 | février 2027 à 17 (collé) |

**Calendrier à l'ordinateur** (`.cal-planning`) : l'angle occupe 49 à 159 px.

| défilement | noms visibles (bord gauche en px) |
|---|---|
| 300 | décembre 2026 collé à 159 |
| 600 | janvier 2027 collé à 159 |
| 1500 | janvier 2027 collé à 159 |
| 2800 | février 2027 collé à 159 |

Les cellules des mois couvrent 4186 px, comme celles des jours (91 × 46 px).
La page Ménages à l'ordinateur colle aussi à 159 px.

**Mois d'un ou deux jours en début de fenêtre** (la page Ménages part
d'aujourd'hui : cela arrive les 30 et 31 du mois). Le nom est plus large que
sa cellule, donc il ne peut pas coller. Il se coupe par « … » au lieu de
déborder sous le mois suivant (constat 2 de la review) :

| fenêtre depuis | décembre 2026 (bord droit) | janvier 2027 (bord gauche) |
|---|---|---|
| 30 décembre | 109, coupé | 111 |
| 31 décembre | 63, coupé | 65 |

Dès qu'on fait défiler, le nom de janvier se colle au bord (17 px).

## 4. Inventaire

Rien n'est retiré ni déplacé. Le nom du mois et son liseré de début existaient
déjà ; seul le nom suit maintenant le défilement.

## 5. Performance

Ce lot touche le front, donc il porte la case « performance ».

1. **Endpoint d'écran** : sans objet. Aucun appel n'est ajouté ni modifié.
2. **Donnée non urgente** : sans objet. Aucune donnée n'est affichée en plus.
3. **Cache navigateur** : sans objet. Aucune donnée de compte n'est concernée.
4. **`private, no-store`** : sans objet. Aucun endpoint n'est touché.
5. **Fichiers statiques** : `shared/ui.css` et `shared/bande-jours.js` gardent
   le cache par défaut de Vercel, qui revalide. Il n'y a donc pas de version à
   changer. Le service worker de l'hôte (`/api/pwa?f=sw`) change de version à
   chaque déploiement.
6. **Lecture tronquée** : sans objet. Ce lot ne fait aucune lecture.
7. **Budget par écran** : inchangé, avec 0 appel en plus. La ligne des mois
   porte moins de nœuds : 13 cellules au lieu de 364 en vue 12 mois.
8. **Mesure avant / après** :
   - appels : 0 → 0 en plus ;
   - requêtes : 0 → 0 en plus ;
   - HTML de la ligne des mois, à 30, 91, 182 et 364 jours :
     1182 / 3507 / 6970 / 13917 octets avant, 286 / 568 / 985 / 1840 après ;
   - `ui.css` : 204 468 → 205 379 octets, soit 50 908 → 51 216 en gzip -6.

## 6. Guide et repères

- **Guide mis à jour** : `pages/guide.html`. Une phrase dans la section Ménages,
  « Voir qui est de garde », et une dans la section Calendrier, « Sur
  ordinateur ». Elles disent que le nom du mois reste affiché pendant le
  défilement.
- **Repères : sans objet.** Le lot n'ajoute aucune action : le nom du mois ne
  se touche pas, il se lit.

## 7. Tests

`tests/bande-mois-collant.test.js` contient six tests :

- **Quatre tests rougissent contre `main`**, avant le lot (contre-épreuve par
  `git archive`). Ils vérifient :
  - une cellule par mois, avec un étalement exact et une somme égale au nombre
    de jours ;
  - le nom de chaque mois, y compris le mois entamé ;
  - les mois d'un seul jour ;
  - la règle collante calée sur `--cal-col`.
- **Deux gardes négatives**, vertes avant comme après :
  - aucun `overflow`, `contain` ou `transform` sur les ancêtres du nom, car il
    lui volerait son conteneur collant. Cela couvre aussi les sélecteurs
    composés (`.cal-bande:hover`) et le div nu de la page Ménages ;
  - la synchronisation de la page Ménages se fait par `scrollLeft`, pas par
    `transform`.

jsdom ne calcule aucune mise en page. Le comportement lui-même est la mesure
du §3, et il se vérifie en recette.

## 8. Recette (avec Thierry, sur staging)

1. Au téléphone, page **Ménages**, vue 3 mois : faire glisser les jours vers
   la gauche. Le nom du mois reste en haut à gauche. Au 1er du mois suivant,
   le nouveau nom pousse l'ancien.
2. À l'ordinateur, page **Calendrier**, vue 3 mois : même geste. Le nom reste
   juste à droite de l'angle des biens.
3. Vérifier que les dates restent bien sous leur mois : le liseré bleu tombe
   sur le 1er.

## 9. Review

Une review a été lancée sur l'arbre `/home/claude/hotesmart-mois`, branche
`menages-mois-visible`, plage
`1eab6ca38f3d0ac1435995a88063a661f6e7501e..d016277368bc0cf0ffe7673889dfc86f20a0bbe7`.
Elle a confirmé l'arbre et le SHA lus. Elle ne relève aucun constat de
sécurité, et quatre constats mineurs, corrigés sans nouvelle review :

1. **L'en-tête de `shared/bande-jours.js` n'était plus à jour.** Il est
   réécrit : une cellule par mois, le nom collant, et l'obligation d'un
   conteneur grid à colonnes de 46 px.
2. **Le nom d'un mois d'un ou deux jours débordait sous le mois suivant.** Il
   se coupe maintenant par « … » : `max-width: 100%` et `text-overflow` sur le
   nom lui-même. Cela ne casse pas le collage. Mesure au §3.
3. **Les tests 4 et 5 étaient partiels.**
   - Le test 4 lit désormais **toutes** les règles du nom, media queries
     comprises, et refuse qu'une seule lui retire le collant.
   - Le test 5 couvre les sélecteurs composés, `contain` et `transform`, et
     le div nu de la page Ménages. Il ne vise plus le nom lui-même.
   - Les trois sabotages ont été éprouvés sur une copie, et chacun rougit :
     `overflow-x: hidden` sur `.cal-bande__l`, `position: static` au téléphone,
     et `transform` sur `.cal-bande:hover`.
4. **Deux chiffres de la spec étaient faux.** Le §2 et le §5.8 sont corrigés
   (`var(--cal-col, 0px)`, et la mesure gzip -6 refaite).

**Point de recette relevé par la review.** Toutes les mesures sont faites dans
Chrome. Au téléphone, le collage repose sur un conteneur `overflow: hidden`
qu'on fait défiler par script. Safari (iPhone) n'a pas été mesuré : l'étape 1
de la recette se fait donc **sur le vrai téléphone de Thierry**.
