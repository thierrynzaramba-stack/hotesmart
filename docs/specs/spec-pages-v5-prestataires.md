# Pages V5 — lot 2a : Prestataires, habillage V5

Chantier « passage des pages en V5 » (spec du lot 1 : `docs/specs/spec-pages-v5.md`,
branche `pages-v5-petites`). Page : `apps/menages/prestataires.html`.
KB : `docs/kb/menage.md` (en-tête de la page : même commit).

## 1. Décisions de Thierry (14 décembre 2026)

- **Prestataires : portée telle quelle** — mêmes fonctions, même adresse,
  habillage et menu V5.
- **Découpage : l'habillage d'abord.** Lot 2a : menu, en-tête et couleurs V5,
  textes français inchangés, logique intacte. La traduction des ~200 textes en
  fr/en/es est un **lot 2b à part**, inscrite en **dette 202** d'ici là. Motif : la page
  porte 70 fonctions délicates (frontière des writers `/api/membres` et
  `/api/menages`, rang, disponibilités A/B) ; mêler l'habillage et l'extraction
  des textes doublerait ce qu'une relecture doit couvrir.
- **Analyse historique** (`apps/agent-ai/analyze.html`) : **déplacée dans la Base
  de connaissance**, en lisant le cœur (lot 3, spec à venir).

## 2. Ce qui change dans le lot 2a

| | avant | après |
|---|---|---|
| Feuilles | `/public/style.css` | police Plus Jakarta Sans, `/shared/theme.css`, `/shared/ui.css` |
| Menu | ancien menu latéral (`renderSidebar('menages-prestataires')`) | barre V5 et menu ≡ (`shared/nav.js`), barre du bas au téléphone ; aucun onglet actif (l'adresse n'est pas `/menages`) |
| Retour | par l'ancien menu latéral | un lien « Ménages » en tête de page vers `/menages`, libellé par la clé existante `nav.cleaning` (aucun texte neuf) |
| Couleurs | variables de l'ancienne feuille (`--bg`, `--text2`, `--green`…) et 32 hexas hors commentaires (20 avant le script, 12 dedans ; mesure de la relecture 1) | une **correspondance à portée de page** traduit chaque ancienne variable en jeton V5 ; les 28 hexas deviennent des jetons |
| Pictogrammes | 🧹 👁 ✏️ 📅 ⭐ 📋 👤 ⚠️ dans les cartes et les messages | retirés ; le bouton 📋 (icône seule, « Copier le lien » au survol) devient un bouton texte « Copier ». Les signes texte ✓ ✕ ✎ ⚠, déjà employés par les pages V5, restent |
| Textes | français en dur | **inchangés** (lot 2b) |
| Script | — | **aucune fonction modifiée**, hors le démarrage (menu V5 au lieu de l'ancien, dans un `try` qui ne bloque jamais le chargement ; initiales ; `<html lang="fr">` gardé) et les couleurs ou pictogrammes dans les gabarits |

La correspondance des variables vit **dans la page**, sur son `<main>` et son
bandeau de confirmation — pas dans `shared/ui.css` : elle ne vaut que pour une
page qui parle encore l'ancien vocabulaire, et disparaîtra au lot 2b.

## 3. Inventaire (la forme ne supprime jamais le fond)

Tout est **conservé**, à l'identique :
- la liste des prestataires (nom, « nom manquant », lien à copier, aperçu,
  modifier, supprimer, biens assignés avec rang, jours visibles, contacts,
  « lien seul — aucun ménage assignable ») ;
- le réglage de compte « Retrait d'un ménage » (délai, état) ;
- le formulaire création / modification : prénom et nom requis, téléphone,
  e-mail, cases SMS / e-mail et leur avertissement, biens accessibles avec rang
  et engagement, jours confiés par bien, avertissement de rang ;
- en modification : ses jours de travail (récurrence A/B, calendrier cliquable
  et à glisser, horizon, légende), ses congés (poser, retirer), ce qu'elle voit
  des autres, « elle peut déclarer ses absences », l'évaluation des voyageurs
  (participation, pouvoir) ;
- visibilité du calendrier, période du ratio d'avis ;
- l'ouverture directe `?presta=<id>` et `?nouveau=1` depuis `/menages` ;
- la garde « page non délégable » (`exigerCompteProprePage`) ;
- le bandeau de confirmation (« Lien copié ! », « Prestataire créé ! »…).

**Déplacé** : la navigation de l'ancien menu latéral → barre V5 et menu ≡.
**Retiré** : rien.

## 4. Case performance (8 points)

1. **Un endpoint d'écran** : sans objet pour un habillage. La page garde ses
   lectures (`/api/menages?contacts=1`, liaisons, disponibilités, bus du cœur) ;
   les regrouper serait toucher la logique, hors du lot 2a.
2. **Donnée non urgente** : aucune ; tout ce que la page montre est de la
   configuration vivante.
3. **Cache navigateur** : aucun, inchangé.
4. **`private, no-store`** : endpoints inchangés.
5. **Statiques versionnés** : comme les autres pages V5.
6. **Lectures bornées** : endpoints inchangés.
7. **Budget** : le test de budget compte les sites d'appel de la page ; l'ancien
   menu latéral en ajoutait au chargement, que la page ne voit pas.
8. **Mesure AVANT / APRÈS** (14 décembre 2026, compte de Thierry ; détail §8) :

   | | Appels | Fin du dernier appel | Taille de la page |
   |---|---|---|---|
   | AVANT, production, premier chargement | 13 | 5 688 ms | 144 786 o |
   | AVANT, production, rechargement | 12 | 2 095 ms | |
   | APRÈS, staging, premier chargement | 6 | 5 127 ms | 151 091 o |
   | APRÈS, staging, rechargement | 4 | 1 879 ms | |

   L'ancien menu latéral faisait à lui seul la moitié des appels ; la page
   grossit de 6 305 o (en-tête, menu et barre V5 dans le document).

## 5. Mobile

La page n'avait de règle mobile que pour la carte « ce qu'elle voit des
autres » et le rang (44 px). Le lot 2a apporte la barre du bas V5 ; la mise en
page du formulaire au téléphone se vérifie en recette, sans promesse au-delà de
ce que la page faisait.

## 6. Tests et contre-épreuve

- Suite complète à l'heure réelle sur `e448f066` : **10 939 tests, 0 rouge** ; à **J+60** : 1 rouge, le §22.11 connu (dette 124).
- Contre-épreuve de `tests/prestataires-v5.test.js` sur `74f266c8` : 7 rouges sur 9 ; les 2 verts sont des gardes de non-régression (notées dans le test, règle 19).
- Mutation après la relecture : remettre `.prs .form-input` fait rougir le test de force des règles reprises.

## 7. Relecture 1 (agent distinct, `74f266c8..e448f066`) — rapport intégral

Copie mot pour mot de `/home/claude/revues/pages-v5-lot2a-relecture-1.md`. **Aucun constat de sécurité** : les sept constats sont corrigés sans nouvelle relecture.

Arbre lu : `/home/claude/hotesmart-pages-v5-l2`, branche `pages-v5-prestataires`, HEAD `e448f06650628865409fb156f493c981f0baf5c7`, plage `74f266c85e7a5b542b2efe0d8bb90f9e216f4ca1..e448f06650628865409fb156f493c981f0baf5c7`. Fichiers examinés : `apps/menages/prestataires.html`, `docs/kb/menage.md`, `docs/specs/spec-pages-v5-prestataires.md`, `tests/prestataires-v5.test.js`. J'ai aussi lu, sans les citer dans un constat : `shared/ui.css`, `shared/theme.css`, `shared/nav.js`, `shared/i18n/i18n.modele.js`, `shared/compte-courant.js`, `public/style.css`, et les tests DOM de la page.

**Aucun constat de sécurité.** Un défaut, cinq mineurs.

#### Constats

**1. Défaut — `apps/menages/prestataires.html:39-42`, contre les lignes 72, 75, 175 et 192.**
- **Ce qui ne va pas :** la règle `.prs .form-input` est plus forte (0,2,0) que `.visibility-select`, `.rang-select` et `.rang-num` (0,1,0). Elle leur impose `width: 100%`, `padding` et `min-height: 40px`. Avant le lot, ces règles gagnaient par l'ordre (même force).
- **Mesuré dans Chrome sans écran, en 1280 px, avec la vraie feuille de la page :**
  - Carte « Retrait d'un ménage » : le menu fait 958 px de large, et le texte est écrasé dans une colonne de 66 × 342 px.
  - « Visibilité du calendrier » et « Période du ratio » : texte en 68 × 149 px, menu à 914 px.
  - Ligne d'un bien : sa hauteur passe de 41 à 131 px. « Elle confirme » et « Rang » prennent chacun toute une ligne.
  - Au téléphone, la règle des 44 px pour le rang (ligne 175) est perdue : 40 px.
  - Ancienne page, même largeur : menus de 120, 204, 246 et 92 px, tout sur une ligne.
- **Correction :** baisser la force des règles reprises de l'ancienne feuille, par exemple `:where(.prs) .form-input`, `:where(.prs) .btn`, etc. Ou ajouter `.prs` devant les trois règles de largeur. `tests/prestataires-v5.test.js` ne voit pas ce cas.

**2. Mineur — `apps/menages/prestataires.html:126` (gabarit ligne 2259).**
- **Ce qui ne va pas :** l'ancienne feuille remettait toutes les marges à zéro (`* { margin: 0; padding: 0 }`). Sans elle, le `<h6>` du titre de mois reprend la marge par défaut du navigateur, soit 28 px au-dessus.
- **Mesuré :** l'écart entre la navigation des mois et le titre passe de 8 à 36 px, au-dessus de chaque mois du calendrier des jours de travail.
- **Correction :** `.dispo-mois h6 { margin: 0 0 6px }`.

**3. Mineur (robustesse) — `apps/menages/prestataires.html:531-539`.**
- **Ce qui ne va pas :** `await I18n.init()` passe avant `loadProperties()`, sans `try`.
- **Scénario :** `/shared/i18n/i18n.js` (une fonction serveur derrière une réécriture), `langues.json` ou `fr.json` ne répond pas. L'appel lève, `init()` est rejetée, et `error-handler` se contente de journaliser. La page reste sur « Chargement... » et « + Nouveau prestataire » ne répond pas.
- **Avant le lot :** l'ancien menu latéral avait un `try/catch` (`getApiStatus`). Ici le menu n'est que décoratif et les textes de la page ne dépendent pas d'I18n, donc ce couplage est évitable.
- **Correction :** entourer le bloc du menu V5 d'un `try/catch` qui journalise, puis continuer le chargement.

**4. Mineur — `apps/menages/prestataires.html:217`.**
- **Ce qui ne va pas :** la pastille `data-bind="initials"` n'est jamais remplie. Le bouton du menu ≡ montre un rond vide. Les autres pages V5 qui ont cet en-tête la remplissent (`pages/charges.html`, `pages/menages.html`…).
- **Correction :** une ligne dans `init()` avec `currentSession.user.email`.

**5. Mineur — `apps/menages/prestataires.html:538-539`.**
- **Ce qui ne va pas, en deux points :**
  - `I18n.apply(document)` met `<html lang>` dans la langue de l'hôte (en ou es) alors que la page reste en français jusqu'au lot 2b. Le lecteur d'écran et le correcteur des champs Prénom, Nom et Motif partent alors dans la mauvaise langue.
  - Changer de langue recharge la page (`i18n:changed` → `location.reload()`). Un formulaire en cours de saisie est perdu, alors que `I18n.set` retraduit déjà la barre sans recharger.
- **Correction :** remettre `document.documentElement.lang = 'fr'` après l'application, et ne pas recharger avant le lot 2b.

**6. Mineur, déjà présent avant le lot (téléphone) — `apps/menages/prestataires.html:51-53`.**
- **Ce qui ne va pas :** en 375 px, les boutons Voir / Modifier / Supprimer de la carte débordent. Leur bord droit est à 393 px, celui de la carte à 315 px. La page entière défile alors à l'horizontale (largeur 393 pour 375).
- **Avant le lot :** le débordement existait déjà (405 contre 315), mais il restait dans la zone de défilement `.content`.
- **Correction :** à voir en recette, par exemple `flex-wrap: wrap` sur `.presta-card-header` dans la règle ≤ 600 px.

**7. Mineur (doc) — `docs/specs/spec-pages-v5-prestataires.md:27`.**
- **Ce qui ne va pas :** la spec annonce « 28 hexas (21 dans le style, 7 dans le script) ». Compté sur `74f266c8` hors commentaires : 32 occurrences, 20 avant le script et 12 dedans. La liste des pictogrammes oublie aussi ⭐, qui a bien été retiré.
- **Correction :** remplacer le chiffre par la mesure.

#### Vérifié, sans constat
- **Logique :**
  - Hors du démarrage, chaque modification du script ne touche qu'une couleur, un pictogramme, ou `⚠️` remplacé par `⚠`.
  - Le seul identifiant retiré est `sidebar`, et aucun `getElementById` ne l'utilise. Tous les identifiants cherchés par le script existent.
  - Les nouveaux imports n'entrent en conflit avec aucun nom local. L'import retiré, `renderSidebar`, ne servait qu'au démarrage.
  - Si `comptes()` est vide, le menu se construit sans erreur.
- **Sécurité :**
  - `await exigerCompteProprePage` reste la première instruction, avant `requireAuth()` et avant toute lecture.
  - L'échappement des gabarits est intact (`echapper` sur le nom du prestataire et le nom des biens), et le lot n'ajoute aucune insertion de texte non échappé.
- **Variables :** chaque variable employée est un jeton V5 ou passe par la correspondance. Aucun élément hors de `.prs` et `.copy-toast` n'emploie une ancienne variable. Seule `.content` a perdu son ancien style ; le remplissage de `.page` prend le relais.
- **Mobile :**
  - En 375 px, la barre du bas (70 px) ne masque pas le bas du formulaire. Page défilée jusqu'en bas, le bouton « Créer » finit à 587 px et la barre commence à 675 px.
  - Le bandeau de confirmation passe au-dessus de la barre, comme sur `/menages`.
  - Entre 721 et 899 px, il n'y a pas de barre du bas.
- **Tests :**
  - `prestataires-v5` : 7 tests sur 9 deviennent rouges contre l'ancienne page (contre-épreuve par `git archive` dans `/tmp`). Les 2 verts sont les gardes de non-régression annoncées.
  - Les tests DOM retirent les `import` d'une ligne et l'appel à `init()`. Le nouvel import tient sur une ligne et le menu V5 est posé dans `init()`, donc ces tests restent valables.
  - Suite complète dans cet arbre : 10939 tests, 10939 verts, 0 rouge.

#### Incident pendant la review
Pendant la review, j'ai créé par erreur un fichier de travail dans l'arbre : `apps/menages/prestataires.html.ids`, non suivi par git. Je l'ai supprimé dans la minute ; `git status` ne montre plus rien d'autre que `node_modules`, déjà présent avant. Rien n'a été commité ni poussé.

#### Suites données

1. Les classes reprises de l'ancienne feuille passent sous `:where(.prs)` : même force qu'une classe seule, et `.visibility-select`, `.rang-select`, `.rang-num` regagnent par l'ordre. Test : aucune n'est écrite `.prs .x`, et les trois règles de largeur viennent après (mutation vérifiée : rouge).
2. `.dispo-mois h6 { margin: 0 0 6px }`.
3. Le menu V5 est dans un `try` qui journalise ; le chargement des données continue quoi qu'il arrive.
4. Les initiales de la pastille du menu sont remplies.
5. `<html lang="fr">` est gardé jusqu'au lot 2b, et un changement de langue ne recharge plus la page.
6. Au téléphone (≤ 600 px), l'en-tête de carte et ses boutons passent à la ligne.
7. Spec : 32 hexas mesurés (20 + 12), ⭐ ajouté à la liste des pictogrammes.

## 8. Recette (14 décembre 2026, avec Thierry)

Staging à `03f3c7af` (merge de `6b5f2353`). Geste d'écriture autorisé par
Thierry : modifier une prestataire de recette, puis remettre l'état d'avant.

- **Habillage** : en-tête V5, menu ≡ avec les initiales, barre du bas ;
  l'ancien menu latéral a disparu ; `<html lang="fr">` ; lien de retour
  « Ménages » ; les 5 prestataires de recette s'affichent.
- **Lecture** : « Modifier » ouvre le formulaire, ses listes gardent leur
  largeur (constat 1 de la relecture : 240 px et 92 px, pas toute la largeur) ;
  « Annuler » le referme ; les disponibilités de la prestataire se chargent.
  Aucune écriture pendant ces gestes.
- **Écriture** (« Carla Recette ») : téléphone vide → « 06 00 00 00 01 »,
  « Sauvegarder les modifications » → « ✓ Prestataire modifié ! », relu au
  formulaire suivant ; puis remis à vide, même message, relu vide. Les cases
  SMS et e-mail n'ont pas bougé (figées en modification, comme avant le lot).
  Aucune alerte d'erreur. Staging revient à son état d'avant.
- **Mesures** : §4 point 8.
- Le téléphone n'a pas été vu à cette recette.

**Conforme.**


## 9. Lot 2b : la page dans la langue de l'hôte (dette 202)

Lancé le 17 décembre 2026 (« go » de Thierry). Branche
`pages-v5-prestataires-i18n`, partie de `main` `d40974f7`.

### 9.1 Ce qui change

| | avant (lot 2a) | après |
|---|---|---|
| Textes | ~200 phrases françaises en dur (gabarit, script, `alert`, `confirm`, bandeau) | une clé `prs.*` chacune, dans `shared/i18n/fr.json`, `en.json`, `es.json` ; **le français affiché est inchangé, au caractère**, à deux écarts voulus près (§9.6) ; le gabarit garde son français comme **texte de repli** si les traductions ne se chargent pas (§9.8, constat 1) |
| Langue de la page | `<html lang="fr">` forcé, aucun rechargement au changement | la langue de l'hôte (`I18n.apply`), et **rechargement au changement de langue**, comme toutes les pages V5 (`i18n:changed` → `location.reload()`) |
| Dates, mois, jours | `toLocaleDateString('fr-FR')`, noms et lettres des jours écrits en français | `Intl` dans la langue de l'hôte (`I18n.lang`) ; lettres des jours par `weekday: 'narrow'` (L M M J V S D en français, comme avant) ; la date « Réglé le … » de la visibilité **avec son mois en lettres** (décision de Thierry du 17 décembre 2026 : en chiffres, l'anglais écrivait « 10/2/2026 » pour le 2 octobre) |
| Pluriels | faits à la main (`bien${n > 1 ? 's' : ''}`) | pluriels ICU du moteur i18n |
| Logique | — | **aucune fonction métier modifiée** : seuls changent les textes, et la façon de les composer |

Le terme anglais suit le vocabulaire déjà traduit de `/menages` : *cleaner*,
*property*, *clean*, *rank*, *time off*, *offer*, et « she » ; l'espagnol :
*limpiadora*, *alojamiento*, *limpieza*, *rango*, *vacaciones*, *propuesta*,
vouvoiement (*usted*).

### 9.2 Hors champ, et dit

- **Le signe ⚠** reste dans la page, devant le texte traduit : les
  dictionnaires n'ont pas d'emoji (`tests/aujourdhui.test.js`), et ⚠ en est
  un pour Unicode. ✓ ✎ ✕ n'en sont pas, ils restent dans les textes.
- **Les messages du serveur** (`data.error` de `/api/membres`, `/api/menages`,
  `/api/disponibilites`, `erreur` du bus des avis, `error.message` de
  Supabase) restent dans la langue du serveur : la page les affiche tels
  qu'elle les reçoit, après son propre préfixe traduit.
- **La page de refus « page non délégable »** (`exigerCompteProprePage` de
  `shared/compte-courant.js`) est commune à plusieurs pages et s'affiche avant
  le chargement des traductions : elle reste en français, comme ailleurs.
- **La correspondance des anciennes variables de couleur** (§2, « disparaîtra
  au lot 2b ») reste en place : la retirer touche les styles en ligne de tout
  le script, hors de la traduction. Elle ne change rien à l'écran.

### 9.3 Inventaire (la forme ne supprime jamais le fond)

Tout est **conservé**, à l'identique : chaque fonction de l'inventaire du §3,
chaque avertissement, chaque refus, chaque bandeau. Rien n'est déplacé, rien
n'est retiré. Seule la langue suit l'hôte.

### 9.4 Preuves

- **Parité du français, au caractère** : l'ancienne page (`main`) et la
  nouvelle (dictionnaire français) sont rendues dans les mêmes scénarios
  (liste variée, création, modification, jours de travail simples, alternés et
  illisibles, congés, trace, visibilité, canaux, refus, réglage de retrait) ; le
  texte visible, les attributs (`title`, `placeholder`, `aria-label`) et les
  messages (`alert`, `confirm`, bandeau) doivent être identiques.
- **Aucun texte en dur** : rendue avec un moteur qui affiche chaque clé entre
  crochets **avec ses variables**, la page ne montre que des clés `prs.*` (ou
  du socle), des données et ce qu'écrit `Intl` — y compris dans ce qui passe
  par une variable (un `join(', et ')` en dur se voit).
- **Anglais et espagnol** : en anglais, aucun caractère accentué hors des
  données, aucune clé brute ; dans les deux langues, aucun morceau fixe d'une
  phrase française (variables et gras ôtés, cas des pluriels dépliés).
- **Mêmes variables et même gras** dans les trois langues, clé par clé.
- **Données piégées** : un nom, un libellé, un motif, un auteur ou un message
  du serveur qui porte du HTML ne devient jamais un élément du document.
- **Texte de repli** : le français du gabarit est, au caractère, la valeur de
  sa clé.
- `node scripts/i18n-check.js` : les trois langues ont les mêmes clés.

### 9.5 Case performance (8 points)

1. **Un endpoint d'écran** : sans objet, lectures inchangées (§4).
2. **Donnée non urgente** : aucune.
3. **Cache navigateur** : aucun, inchangé.
4. **`private, no-store`** : endpoints inchangés.
5. **Statiques versionnés** : les dictionnaires le sont déjà (empreinte calculée
   au déploiement, cache d'un an). Ils grossissent pour toutes les pages : la
   mesure est au §9.6.
6. **Lectures bornées** : inchangées.
7. **Budget** : aucun appel ajouté ; le changement de langue recharge la page,
   comme ailleurs.
8. **Mesure AVANT / APRÈS** : §9.6.

### 9.6 Mesures (17 décembre 2026)

**Appels** : aucun ajouté. La page chargeait déjà `fr.json` (le socle V5) ; un
hôte anglophone ou hispanophone charge aussi sa langue, comme sur toute page
V5. La mesure réseau AVANT (production) / APRÈS (staging) a été faite à la
recette : §9.9.

**Octets**, mesurés sur les fichiers (`main` `d40974f7` → la branche) :

| | avant | après | écart | compressé (gzip -9) |
|---|---|---|---|---|
| `fr.json` | 217 225 | 231 000 | +13 775 | 58 173 → 62 280 (+4 107) |
| `en.json` | 202 263 | 214 920 | +12 657 | 55 569 → 59 351 (+3 782) |
| `es.json` | 214 119 | 227 819 | +13 700 | 58 140 → 62 190 (+4 050) |
| la page | 151 091 | 152 122 | +1 031 | 46 146 → 46 296 |

(La page regagne ce que le lot lui avait retiré : son gabarit porte de nouveau
son français, en texte de repli.)

Les dictionnaires sont communs à toutes les pages et mis en cache un an : un
hôte paie ces 4 Ko compressés une fois par version des traductions, pas à
chaque page.

**Parité du français** (§9.4), mesurée le **17 décembre 2026 à 08:27 UTC**
(les scénarios ont des dates relatives : le nombre d'octets dépend du jour)
par `tests/outils/prestataires-scenarios.js`, sur la page de `main` et celle de
la branche : **78 états, 366 960 octets de texte comparés** (texte visible,
`title`, `placeholder`, `aria-label`, `alert`, `confirm`, bandeau et textes
passagers). **Deux écarts, tous deux voulus**, et rien d'autre : rejoués sur la
page d'avant, il reste 0 écart sur les 78 états.
- l'ancienne page écrivait « Studio, Chalet, Loft **n'auraont** plus personne
  d'office » (pluriel fait main, `n'aura${n > 1 ? 'ont' : ''}`) ; la nouvelle
  écrit « n'auront » ;
- « Réglé le 20/11/2026 » devient « Réglé le **20 novembre 2026** »
  (décision de Thierry, §9.1).
Sensibilité de la mesure : douze valeurs françaises altérées une à une, douze
écarts vus.

**Contre-épreuves** de `tests/prestataires-i18n.test.js` (9 tests) : contre la
page de `main`, 8 rouges sur 9 — le neuvième, qui compare les variables des
trois dictionnaires, n'a pas de clé `prs.*` à lire dans l'arbre d'avant. Et
rouge à chaque mutation : un texte remis en dur, y compris dans une variable
(`join(', et ')`, `join(' et ')`) ou caché derrière un mot de donnée
(« lien », « SMS ») ; une clé retirée de l'anglais ; une phrase française
recopiée en espagnol ou en anglais, avec ou sans accent ; un pluriel français
laissé en anglais ; un pluriel refait à la main ; les mois ou les lettres des
jours forcés en français ; une variable perdue ou en trop ; un gras non
refermé ; le texte de repli vidé ou divergent ; l'échappement retiré de
`riche()` ou de l'avertissement « plus personne d'office ». Limite dite dans le
test : un mot de moins de huit lettres recopié du français dans une autre
langue n'est pas vu par le contrôle des morceaux ; il l'est par celui des
crochets s'il est écrit dans la page.

### 9.7 Relecture 1 (agent distinct, `d40974f7..676c27be`) — rapport intégral

Copie mot pour mot de `/home/claude/revues/pages-v5-lot2b-relecture-1.md`.
**Aucun constat de sécurité** : les constats sont corrigés sans nouvelle
relecture (§9.8). ⚠ Le brief donnait un SHA complet de `main` inventé
(`d40974f7bc8a…`) : la relecture l'a vu, et a lu le bon parent, `d40974f7`
(`d40974f7922cb0119a29bbdba82df3d2c3dfb13f`). L'erreur était dans le brief,
pas dans l'arbre relu.

(rapport de l'agent de review, reproduit tel quel — 17 décembre 2026)

- **Arbre** : `/home/claude/hotesmart-presta-i18n`, lu au travers d'une copie `git archive` dans `/tmp/rv2b/arbre`. La page d'avant est dans `/tmp/rv2b/avant`. L'arbre relu n'a pas été modifié : `git status` ne montre que le lien `node_modules`, qui existait avant la relecture.
- **Branche** : `pages-v5-prestataires-i18n`
- **SHA relu** : `676c27be02a4c2df28d7e4ab4ec638486fad91be`
- **Plage** : `d40974f7..676c27be`. C'est un seul commit, et il touche 16 fichiers.
- **SHA du brief faux** : le SHA complet de `main` donné dans le brief (`d40974f7bc8a3e2b…`) n'existe pas. `d40974f7` se résout en `d40974f7922cb0119a29bbdba82df3d2c3dfb13f`, qui est bien le parent de `676c27be`. C'est lui qui a servi de « page d'avant ».

## CONSTAT DE SÉCURITÉ : non

Aucune injection, aucune fuite, aucune garde contournée. Le lot est même un peu plus sûr qu'avant (détail dans « Ce qui a été vérifié et tient »). Il reste un trou de test sur l'échappement (constat 4), mais aucun défaut dans le code.

## Constats

### 1. Moyen — Si les traductions ne se chargent pas, la page devient illisible, et le commentaire du code dit le contraire

- **Lieu** : `apps/menages/prestataires.html:532-535` et `:549-567`, plus tout le gabarit (`:244-505`).
- **Cause** : tous les textes du gabarit sont maintenant des éléments `data-i18n` vides. Seul `I18n.apply`, placé dans le `try`, les remplit. Si `I18n.init()` échoue, ou si `window.I18n` est absent, rien ne les remplit. Les commentaires des lignes 533 et 554 affirment pourtant que « la page montre alors ses clés ».
- **Scénario** : `/shared/i18n/i18n.js` (servi par la fonction `api/i18n.js`) ou `fr.json` ne répond pas. La page charge ses données, mais :
  - le bouton « + Nouveau prestataire » et le bouton « Annuler » sont vides ;
  - les options des cinq listes déroulantes sont vides, dont `#retrait-delai`, qui enregistre dès qu'on change sa valeur (`:2644`) : l'hôte peut régler un délai sans voir ce qu'il choisit ;
  - les champs de saisie n'ont plus de texte d'exemple, et les titres sont vides.
- **Mesure** (jsdom, page montée sans `I18n`) :

  | | avant | après |
  |---|---|---|
  | `btn-show-form` | `"+ Nouveau prestataire"` | `""` |
  | options de `#retrait-delai` | `["Jusqu'au dernier moment","12 h avant",…]` | `["","","","",""]` |
  | texte d'exemple du prénom | `"Prénom * (ex: Marie)"` | `null` |
  | carte d'une prestataire | textes français | clés brutes (`prs.voir prs.modifier …`) |

- **Contexte** : les autres pages V5 bloquent entièrement sur cet échec (`pages/menages.html:3172`). Celle-ci reste plus tolérante qu'elles, mais elle recule par rapport au lot 2a, dont la relecture 1 (constat 3) exigeait que la page reste utilisable.
- **Correction**, deux options :
  - **(a)** Remettre le texte français comme contenu des éléments `data-i18n` du gabarit. `apply` l'écrase en temps normal. Mesuré : les tests restent verts avec ce repli (mutation M4). C'est la seule façon de garder une page en français quand `fr.json` lui-même ne répond pas.
  - **(b)** Au minimum, dans le `catch` : appeler `I18n.apply(document)` si `window.I18n` existe, sinon remplir chaque `[data-i18n]` vide avec sa clé.
  - Dans les deux cas, corriger les commentaires des lignes 533 et 554.

### 2. Mineur — Le test « aucun texte en dur » ne voit pas un texte passé en variable (REVIEW.md règle 22 : le double de traduction est plus permissif que le vrai)

- **Lieu** : `tests/outils/i18n-banc.js:47`, `tests/prestataires-i18n.test.js:31-34, 70, 74`.
- **Cause, en trois points** :
  - Le dictionnaire « crochets » remplace chaque clé par `[clé]`, sans ses variables. Tout ce qui passe par `{quoi}`, `{jours}`, `{qui}`, `{manques}`… disparaît donc du rendu examiné.
  - `DONNEES` est retiré par sous-chaîne (`'lien'`, `'refus'`, `'public'`, `'update'`, `'bus'`, `'maj'`, `'x'`, `'Vacances'`…). Un mot en dur qui contient l'un d'eux est masqué.
  - L'exemption `/^[MTWFSAB]+$/` laisse passer « SMS », « AB ».
- **Mesure** (mutations dans la copie, 174 tests des fichiers ciblés) :
  - **M1** `parts.join(', et ')` à la ligne 2112 : 0 rouge. C'est exactement le motif que le lot venait de retirer. Le français affiché reste identique, et l'anglais affiche « …of her properties, et those of Lola ».
  - **M3** `join(' et ')` dans `hint_travaille` : 0 rouge.
  - **M16** « lien » et **M17** « SMS » ajoutés en dur sur le bouton Copier : le test 1 reste vert. Le témoin **M18** (« ici ») le fait rougir.
- **Effet sur la documentation** : spec §9.4 (l.251), §9.6 (l.303) et KB `menage.md:503` disent « refuse un texte en dur ». Ce n'est vrai que pour un texte posé directement dans la page.
- **Correction** :
  - garder les variables dans le dictionnaire crochets, par exemple `⟦k⟧ {a} {b}` construit à partir des variables de la valeur française ;
  - retirer `DONNEES` par mot entier (un `Set`) et non par sous-chaîne ;
  - limiter l'exemption des lettres à la grille du calendrier.

### 3. Mineur — Rien ne vérifie que les variables et le gras (`**`) sont les mêmes dans les trois langues

- **Lieu** : `tests/prestataires-i18n.test.js` (contrôle absent), `shared/i18n/{fr,en,es}.json`.
- **Mesure** : chacune de ces mutations laisse les 6 tests verts :
  - **M8** : en `prs.creation_impossible` sans `{raison}` (le motif du serveur est perdu) ;
  - **M9** : en `prs.ancre` sans `{au}` ;
  - **M14** : es avec une variable `{extra}` en trop (« {extra} » s'afficherait tel quel) ;
  - **M15** : fr `**` non refermé.
- **État actuel, mesuré** : les 187 clés ont les mêmes variables et le même nombre de `**` dans les trois langues. Aucun défaut aujourd'hui ; c'est la garde qui manque.
- **Correction** : ajouter un test d'une dizaine de lignes : même ensemble de `{var}` et même nombre pair de `**` pour chaque clé `prs.*`, dans les trois langues.

### 4. Mineur — L'échappement des puits HTML réécrits n'est tenu par aucun test (REVIEW.md règle 20)

- **Lieu** : `apps/menages/prestataires.html:539` (`riche`), `:936` (`avert-rang`), et les autres `innerHTML` réécrits.
- **Mesure** : avec M6 (`riche` sans `echapper`) et M7 (`avert-rang` sans `echapper`) appliquées ensemble, les fichiers ciblés passent à **174/174 verts**. Les puits sont justes aujourd'hui (voir plus bas), mais c'est la relecture qui les tient, pas un test.
- **Correction** : ajouter aux scénarios une passe avec des données piégées. Mettre `<img data-pwn …>**g**{n}` dans le nom de bien, le libellé, le prénom et le nom, le motif, `regle_par`, les dates de congé et les messages d'erreur. Exiger `querySelectorAll('[data-pwn]').length === 0`, et vérifier que M6 et M7 la font rougir (contre-épreuve). Mon outil `/tmp/rv2b/outils/injection.js` fait déjà la moitié du travail.

### 5. Mineur — Le test 6 vérifie en partie le banc et Node, pas la page

- **Lieu** : `tests/prestataires-i18n.test.js:136-146`.
- **Cause, en deux points** :
  - `<html lang>` est posé par `monter`, qui appelle `I18n.apply` (`prestataires-scenarios.js:92`). Mesuré : la page d'avant passe cette assertion dans les trois langues, alors qu'elle forçait `lang='fr'`.
  - `assert.equal(nom, mois)` compare le `Intl` de Node à une constante : la page n'intervient pas.
- **Couverture réelle** : elle existe ailleurs. `prestataires-v5` vérifie que `lang = 'fr'` n'est plus forcé ; le test des crochets rougit si les mois sont forcés en français (M5 : rouge). Le titre du test promet donc plus qu'il ne vérifie.
- **Correction** : vérifier le mois sur la page (`#dispo-titre` après `peindreMois`) et reformuler l'assertion sur `lang`.

### 6. Mineur (sens produit) — En anglais, les dates en chiffres sont ambiguës

- **Lieu** : `apps/menages/prestataires.html:2115` (`toLocaleDateString(langue())`).
- **Mesure** : le rendu anglais affiche « Set on 10/2/2026. » (2 octobre) et « Set on 12/1/2026. » (1er décembre). Un hôte anglophone européen lit « 10 février » et « 12 janvier ». Avant le lot, la page utilisait `fr-FR`.
- **Correction** :
  - soit écrire le mois en lettres (`{ day: 'numeric', month: 'long', year: 'numeric' }`) : cela crée un second écart voulu dans la parité française (« 20 novembre 2026 » au lieu de « 20/11/2026 »), donc c'est à Thierry de trancher ;
  - soit donner une locale à chaque langue dans `langues.json` (hors de ce lot).

### 7. Cosmétique — Nuances de traduction

- **ES `prs.vis_pris_par`** (« Las limpiezas hechas por ») et **`prs.vis_par_bien`** (« que hacen otras ») disent « faites par ». Le français et l'anglais disent « pris par » / « taken by » : il s'agit de ménages à venir, déjà acceptés par une autre. Proposition : « asumidas por », « que han tomado otras ».
- **EN `prs.eval_valider`** : « She publishes herself » est ambigu ; proposition : « She publishes it herself ».
- **ES `prs.eval_valider`** : « Ella misma publica » plutôt que « Ella publica ella misma ».
- **ES `prs.et_liste`** : « , y » ; la virgule avant « y » n'est pas d'usage en espagnol.

### 8. Info — Mesures de la spec

- **Appels et requêtes non mesurés** (§9.5 point 8 et §9.6) : seuls les octets sont mesurés, le reste est renvoyé à la recette. CLAUDE.md demande trois nombres mesurés. Le raisonnement tient : la page chargeait déjà `I18n.init` et la langue de l'hôte au lot 2a, et aucune lecture de données n'a changé. À fermer à la recette, comme annoncé.
- **« 363 033 octets comparés »** : ce nombre dépend du jour, à cause des dates relatives des scénarios. J'ai mesuré 362 949 le 17 décembre. Selon la règle 18, la spec devrait dater cette mesure.

## Ce qui a été vérifié et tient

### Sécurité

- **Les sorties HTML échappent tout** : les 18 `innerHTML` de la page échappent le texte traduit et les données. `riche()` échappe avant de poser `<b>`, et son `style` est une constante du code.
- **Données piégées sans effet** : `**` dans une donnée ne fait que décaler le gras (cosmétique). `{n}` dans une donnée n'est pas réinterprété, car le moteur remplace par une fonction, en une seule passe.
- **Attributs statiques** : `data-i18n-vars` et `data-i18n-attr` sont figés dans le gabarit, aucun n'est créé par le script. Les `title` et `aria-label` passent par `echapper`, qui échappe aussi les guillemets.
- **Aucun changement côté serveur** : pas de requête nouvelle, pas de garde touchée, `exigerCompteProprePage` est intact.
- **Mesure avec données piégées** (12 champs) : 0 élément injecté après le lot, contre 6 avant. L'ancien `<b>${dateLisible(c.debut)}</b>` n'était pas échappé, et le lot l'a fermé. `ligneJours` échappe maintenant son étiquette ; `aide-contact` passe de `innerHTML` à `textContent`.
- **Hors lot, non aggravé** : `p.token`, `p.id` et `c.id` restent insérés sans échappement. Ce sont des identifiants produits par le serveur, et le lot n'y touche pas.

### Logique

- **Les 86 blocs du diff relus un par un** : seuls les textes et leur assemblage changent.
- **`libPeriodeRatio`** remplace `LIB_PERIODE_RATIO[v]`. Il ignore désormais les clés du prototype (`constructor`), qui affichaient une fonction avant : c'est plus sûr.
- **Aucun `t` masqué qui appellerait la traduction** : les `t` locaux de `echapper`, `jourDe`, `lundiDe`, `numSemaine` et les deux échanges `const t` (portée de bloc) n'appellent jamais `t()`. Le `t` de `ligneJours`, qui aurait masqué la traduction, est renommé `etiquette`.
- **Aucun texte lu au chargement du module** : `AIDE_CONTACT`, `NOMS_SEM`, `LIB_PERIODE_RATIO` et les lettres de `JOURS` sont retirés ou calculés à l'usage. `JOURS` (l.863) est déclaré avant `JOURS_SEM` (l.1897), et `init()` est appelé en dernier (l.2677).
- **Calcul des jours sûr** : `r.jours` est un tableau d'entiers (`lireRrule`), donc `Date.UTC(2026, 0, 4 + n)` calcule le bon jour.
- **Rechargement au changement de langue** : la spec le déclare, et 13 autres pages V5 font de même. Il fait perdre une saisie non enregistrée, et `?presta=` rouvre la fiche après rechargement.

### Le français au caractère (ma propre mesure)

- **78 états, 1 seul écart**, voulu : « n'auraont » devient « n'auront ».
- **Couverture des scénarios** :
  - les 186 valeurs françaises `prs.*` affichées par la page apparaissent toutes dans le rendu français ; la 187e, `titre_onglet`, est identique au `<title>` du gabarit ;
  - chaque texte français de l'ancienne page apparaît dans l'ancien rendu ;
  - le pluriel est exercé en `one` et en `other` dans les trois langues.

### Traductions

- **Contrôles structurels** : 187 clés dans chaque langue, mêmes variables, même nombre de `**`, aucun emoji (✓ ✎ ✕ n'en sont pas). `scripts/i18n-check.js` : 3303 clés dans chaque langue, code de sortie 0.
- **Lettres des jours** : « L M M J V S D », « M T W T F S S », « L M X J V S D ».
- **Sens** : aucun contresens trouvé en dehors des nuances du constat 7.

### Tests

- **Horloge** : 174/174 verts à J+0, J+60 et J+200.
- **Contre-épreuve sur la page d'avant** : `prestataires-i18n` rend 6 rouges sur 6.
- **Mutations qui rougissent bien** : mois en `fr-FR` (M5), pluriel français resté en anglais (M11), clé retirée de l'anglais (M12), phrase française recopiée en espagnol (M13), mot en dur visible (M18), pluriel du moteur cassé (M19), ancre du banc déplacée (M20).
- **Le banc i18n** évalue le vrai moteur et lève une erreur si l'ancre disparaît.
- **`pwa-prendre-menage`** garde sa force : inverser la relecture et le message le fait rougir.
- **Tests DOM** : les cinq tests DOM retouchés vérifient le texte rendu en français, pas la clé.

### Spec et KB

- **Chiffres exacts** : 187 clés, 78 états, 6/6 rouges contre `main`. Les tailles brutes de `fr.json`, `en.json`, `es.json` et de la page sont exactes à l'octet ; les tailles compressées diffèrent de 8 octets d'en-tête gzip.
- **Énoncés vérifiés** : la correspondance des anciennes variables de couleur est bien restée en place (spec §9.2), et la page de refus « non délégable » est bien en français.

## Fichiers lus

**Dans la plage** (les 16) :
- `apps/menages/prestataires.html` : diff complet, et sections entières pour `init`, la liste, les biens, la visibilité, la récurrence, les mois et le retrait ;
- `docs/kb/menage.md` et `docs/specs/spec-pages-v5-prestataires.md` : diffs ;
- `shared/i18n/{fr,en,es}.json` : diff, et les 187 clés `prs.*` relues dans les trois langues ;
- `tests/outils/i18n-banc.js`, `tests/outils/prestataires-scenarios.js`, `tests/prestataires-i18n.test.js` : en entier ;
- `tests/prestataires-v5.test.js` et `tests/pwa-prendre-menage.test.js` : diff, et le test retouché ;
- `tests/prestataires-{calendrier,canaux,eval,formulaire,nom}-dom.test.js` : diffs.

**À part** :
- `shared/i18n/i18n.modele.js` (en entier) ;
- `shared/nav.js` (l.80-101) ;
- `tests/outils/source-traduite.js` ;
- `lib/cleaning/availability.js` (`lireRrule`) ;
- `scripts/i18n-check.js` (début, et exécution) ;
- `REVIEW.md` (sommaire, règles 20 et 22) ;
- `CLAUDE.md` ;
- `pages/menages.html` (l.3169-3180), et une recherche de `i18n:changed` dans `pages/` et `apps/` ;
- `shared/compte-courant.js` (signature de `exigerCompteProprePage`) ;
- la page d'avant, `/tmp/rv2b/avant/apps/menages/prestataires.html`.

**Mes outils de mesure** : dans `/tmp/rv2b/outils/` (`parite.js`, `couverture.js`, `nonvus-fr.js`, `degrade.js`, `injection.js`, `muter.sh`). Les mutations ont été faites dans `/tmp/rv2b/mut`, et chacune a été restaurée et vérifiée avec `cmp`.

### 9.8 Suites de la relecture 1

| Constat | Suite |
|---|---|
| 1. Page vide sans traductions | Le gabarit porte de nouveau son **français, en texte de repli** (53 éléments, 7 attributs) ; `I18n.apply` l'écrase en temps normal. Sans traductions, le gabarit reste lisible — boutons, listes, délai de retrait — et le script montre ses clés. Test : le repli est, au caractère, la valeur française de sa clé. Commentaires corrigés. |
| 2. Texte en dur passé par une variable | Le dictionnaire « crochets » garde les **variables** de chaque clé ; les données sont des mots entiers (`Set`), les messages du serveur des scénarios des mots d'aucune langue (`Qerr1`…) ; la photo sépare les nœuds de texte, donc une lettre seule est une case du calendrier et rien d'autre. Rougissent maintenant : `join(', et ')`, `join(' et ')`, « lien » et « SMS » en dur. |
| 3. Variables et gras entre langues | Nouveau test : mêmes variables et même nombre de `**` pour chaque clé `prs.*`, gras refermé en français. Rougissent : variable perdue, variable en trop, `**` non refermé. |
| 4. Échappement non tenu par un test | Les scénarios se jouent aussi avec des **données piégées** (HTML, `**`, `{n}` dans chaque nom, libellé, motif, auteur, message du serveur, et un congé dont les dates ne sont pas des dates, seul chemin vers `riche()`) ; la photo compte les éléments injectés. 0 aujourd'hui ; la page d'avant en a (dates de congé non échappées) ; `riche` sans `echapper` et l'avertissement sans `echapper` rougissent. |
| 5. Test 6 qui vérifiait le banc | Il lit ce que la **page** peint : lettres des jours confiés et titre des mois du calendrier, dans les trois langues. `<html lang>` non forcé reste tenu par `prestataires-v5`. |
| 6. Dates en chiffres ambiguës en anglais | **Soumis à Thierry, qui choisit le mois en lettres** (17 décembre 2026) : « Réglé le 20 novembre 2026 », « Set on November 20, 2026 ». Second écart voulu de la parité, tenu par un test. |
| 7. Nuances de traduction | Appliquées : es « asumidas por », « que han tomado otras », « Ella misma publica », « y » sans virgule ; en « She publishes it herself ». |
| 8. Mesures | La parité est datée (§9.6). Appels et requêtes : mesurés à la recette, comme annoncé. |

### 9.9 Recette sur staging (17 décembre 2026, avec Thierry)

Branche recettée : `staging` `81e9a8e2` (merge de `c12ba7ad` par le chef de
file). Page lue dans le navigateur de Thierry, sans aucun enregistrement ; la
langue du compte a été passée en anglais, puis en espagnol, puis remise en
français, avec son accord.

**Français, anglais, espagnol : conformes**, sur l'en-tête, la liste, la fiche
ouverte par « Modifier » (canaux de notification, biens, rangs, jours confiés),
ses jours de travail, son calendrier, ses congés et la visibilité. Le
changement de langue recharge la page dans la nouvelle langue.

**Un défaut, en espagnol seulement** : les titres de mois du calendrier
s'affichaient « Diciembre **De** 2026 ». Cause : le CSS
`text-transform: capitalize` met une majuscule à chaque mot, et l'espagnol
écrit « diciembre de 2026 ». Invisible en français et en anglais, et invisible
de la suite, parce que jsdom n'applique pas le CSS. **Thierry choisit de
corriger avant la production.** Correctif sur la branche : la règle CSS est
retirée et le script pose une seule majuscule, en tête du titre
(`titreMois`) ; au milieu d'une phrase (« réglable jusqu'en décembre 2027 »),
le mois reste en minuscule. Nouveau test : le texte peint dans les trois
langues (« Diciembre de 2026 ») ET l'absence de `capitalize` dans les styles
de la page. Contre-épreuves : rouge contre `c12ba7ad`, rouge si le titre
repasse par `moisLisible`, rouge si la majuscule n'est plus posée. En
français, rien ne change à l'écran (le CSS mettait déjà la majuscule) ; le
texte du nœud, lui, porte maintenant la majuscule que le CSS posait.

⚠ **Même défaut ailleurs, hors de ce lot** : `shared/ui.css` capitalise de la
même façon `.cal-mois__nav b` (titre du mois de `/calendrier`) et
`.men-cfg__moisNom` (calendrier de la fenêtre de configuration de `/menages`),
tous deux écrits par `Intl` dans la langue de l'hôte. Signalé au chef de file
pour le registre.

**Mesure réseau AVANT / APRÈS** (règle « chargement rapide », point 8), même
compte, page `/apps/menages/prestataires`, cache navigateur chaud :

| | AVANT (production) | APRÈS (staging) |
|---|---|---|
| appels au total | 34 | 34 |
| séquence données + traductions | 7 : `i18n.js`, `onboarding_state`, `langues.json`, `fr.json`, `/api/menages`, `public_tokens`, `menage_reglages` | les mêmes 7, dans le même ordre |
| dictionnaire | depuis le cache | depuis le cache (0 octet transféré) |
| fin du dernier appel | 1 183 ms | 2 574 ms |
| requêtes serveur | inchangées par construction : le lot ne touche aucun endpoint ni aucune lecture Supabase | idem |
| octets | non relevés en total à la recette ; par fichier au §9.6 (+4 Ko compressés par dictionnaire, une fois par version) | idem |

L'écart de durée vient des temps de réponse du serveur de staging
(`/api/menages` 1,4 s contre 0,6 s ; `onboarding_state` 0,64 s contre 0,13 s),
que le lot ne touche pas. **Budget (« écran complet < 2 s »)** : tenu en production avant
(1 183 ms), dépassé sur staging après (2 574 ms) pour cette seule raison ; le
lot n'ajoutant ni appel ni requête, la mesure se refait en production après le
go. Aucun appel ajouté ni retiré. Un premier relevé sur
staging portait un appel `/api/membres` et un rafraîchissement de jeton de
plus : artefact de session, absent au relevé suivant.

### 9.10 Relecture du correctif de recette (agent distinct, `c12ba7ad..c68d77d2`) — rapport intégral

Archivé aussi hors dépôt (`/home/claude/revues/pages-v5-lot2b-recette-relecture-1.md`).

Arbre lu : `/home/claude/hotesmart-presta-i18n`, branche `pages-v5-prestataires-i18n`, tête `c68d77d27b723bfe559bc7e33ac37a0222060392`. Plage relue : `c12ba7ad..c68d77d2`, soit 4 fichiers : `apps/menages/prestataires.html`, `tests/prestataires-i18n.test.js`, `docs/specs/spec-pages-v5-prestataires.md`, `docs/kb/menage.md`.

Le correctif de la page est juste. Mais la modification du test 6 le fait rougir à tort tout le mois de mai.

## CONSTAT DE SÉCURITÉ : non

## Constats

**1. `tests/prestataires-i18n.test.js:172-180` — le test 6 rougit tout le mois de mai, alors que la page est correcte. Gravité moyenne.**
- **Origine :** ce commit, par la comparaison en minuscules.
- **Cause :** le test cherche le mois anglais comme sous-chaîne du titre espagnol. En minuscules, « mayo de 2027 » contient « may ». Avant, la casse l'empêchait (« May » n'est pas dans « mayo »).
- **Mesure à horloge décalée** (`JOURS=N node --require ./tests/outils/horloge-decalee.js --test --test-name-pattern=… tests/prestataires-i18n.test.js`) :
  - J+134 (30 avril 2027) : `# fail 0`
  - J+135 (1er mai 2027) : `error: 'es : mois écrit en en'`, `# fail 1`
  - J+165 (31 mai) : même rouge
  - J+166 (1er juin) : `# fail 0`
  - Tous les autres mois de l'année (J+15, 60, 88, 110, 180, 200, 241, 272, 302, 333, 363) : `fail 0`.
- **Contre-épreuve :** ancien code et ancien test à J+140 et J+165 : `fail 0`. Le rouge vient donc bien de l'assouplissement.
- **Preuve directe :** `"mayo de 2027".includes("may")` rend `true`, alors que `"mayo de 2027".includes("May")` rend `false`.
- **Correctif proposé** (essayé sur une copie hors de l'arbre) : comparer par mot entier, comme le dit déjà le commentaire « on compare le MOT ». On construit `const mots = new Set(titre.split(/[^\p{L}]+/u))`, puis `mots.has(...)` à la place des deux `includes`. Résultat : vert à J+0, J+135 et J+165.
- **Effet sur la preuve :** l'assouplissement ne crée pas de faux vert. Une page qui écrirait la mauvaise langue reste attrapée par la vérification du mois étranger. Le défaut est un faux rouge, pas une preuve affaiblie.

**2. `tests/prestataires-i18n.test.js:192-194` (et la phrase de `docs/kb/menage.md` qui le décrit) — le test ne lit que les `<style>` de la page. Gravité mineure.**
- Une règle `text-transform: capitalize` remise sur ces éléments depuis `shared/ui.css` (que la page charge) passe le test.
- Contre-épreuve : avec `.dispo-titre-mois, .dispo-mois h6 { text-transform: capitalize; }` ajouté à `shared/ui.css` sur une copie, le test reste vert.
- C'est une limite, pas un défaut actuel : `shared/ui.css`, lu en contexte, ne vise aucun élément de cette page avec `capitalize`. La phrase du KB (« un test sur le source qui refuse la règle ») pourrait préciser « les styles de la page ».

**3. `docs/specs/spec-pages-v5-prestataires.md` §9.9, tableau de mesure — incomplet par rapport au point 8 de la règle « chargement rapide ». Gravité mineure, documentation.**
- La règle demande trois nombres : appels, requêtes, octets. Le §9.9 donne les appels (34 / 34) et des durées. Les octets sont mesurés sur les fichiers au §9.6, mais pas le total transféré avant / après, ni le nombre de requêtes.
- Le lot ne touche aucun endpoint, donc les requêtes sont inchangées par construction. Il suffirait de l'écrire.
- La durée après (2 574 ms) dépasse le budget de 2 s. La spec l'attribue à la lenteur de staging, sans la comparer au budget.

**Hors plage, signalé seulement — à ne pas traiter dans ce commit.** Sous `TZ=Pacific/Kiritimati` (UTC+14), le test 5 (« Réglé le 20 novembre 2026 ») rend « 21 novembre ».
- La date de la ligne 2133 de la page est formatée sans `timeZone`.
- C'est déjà rouge sur `c12ba7ad` (mesuré), donc ce n'est pas ce commit.

## Ce qui a été vérifié et tient

- **Rendu de `titreMois`** (Node 22) : « Décembre 2026 », « December 2026 », « Diciembre de 2026 ». `toLocaleUpperCase(langue())` est correct. Une langue invalide aurait déjà fait planter `moisLisible`, donc aucun nouveau cas d'échec.
- **Aucun autre affichage de mois touché :**
  - Les deux règles retirées ne visaient que `#dispo-titre` (seul élément `.dispo-titre-mois`, ligne 398) et les `<h6>` de `peindreMois` (ligne 2277).
  - Les deux passent par `titreMois`.
  - `prs.horizon` garde `moisLisible`, donc le mois reste en minuscule en français et en espagnol dans la phrase.
  - Plus aucun `capitalize` dans la page. La seule autre règle de casse (`uppercase`, ligne 176) concerne les libellés de formulaire.
  - En français, l'écran est inchangé : « Décembre 2026 — Janvier 2027 », comme ce que faisait le CSS.
- **`echapper` autour du titre du `<h6>`** : aucun effet sur un texte d'`Intl`, qui ne contient pas de caractère réservé. C'est une sécurité de plus, l'ancien code ne l'avait pas.
- **Sécurité :** le titre vient d'`Intl`, posé par `textContent` ou échappé. Aucune donnée utilisateur, aucune injection.
- **Le test 7 rougit bien contre l'ancien code** (`git archive` de `c12ba7ad` hors de l'arbre, test neuf copié) :
  - `not ok 7`, d'abord sur la vérification du CSS ;
  - CSS retiré de l'ancien code, il rougit encore sur le texte : `expected 'Décembre 2026 — Janvier 2027'`, `actual 'décembre 2026 — janvier 2027'` ;
  - variante où le `<h6>` repasse par `moisLisible` : rouge ;
  - variante où `titreMois` ne met plus la majuscule : rouge.
- **Le test 7 tient dans le temps :** vert sur les 12 mois mesurés et sous UTC+14. La page et le test calculent tous deux en UTC.
- **Suite demandée :** `node --test tests/prestataires-i18n.test.js tests/prestataires-*-dom.test.js tests/prestataires-v5.test.js` rend 107 tests, 107 verts, `fail 0`.
- **Docs :**
  - Le §9.9 et le KB disent vrai sur la cause, le correctif, les contre-épreuves et l'absence de changement en français.
  - `81e9a8e2` existe bien : merge de `c12ba7ad` dans staging, parents `e31f5628` et `c12ba7ad` (vérifié par `gh api`).
  - Les deux autres endroits signalés (`.cal-mois__nav b` ligne 863 et `.men-cfg__moisNom` ligne 1471 de `shared/ui.css`) sont bien remplis par `Intl` dans la langue de l'hôte (`pages/calendrier.html:977`, `pages/menages.html:2248`, lus en contexte).
  - Les mesures réseau de la recette ne sont pas vérifiables d'ici.
- **Arbre intact :** aucun fichier modifié (`git status --short` : seulement `?? node_modules`, déjà présent). Copies temporaires supprimées.

## Fichiers lus

- **Du diff :** `apps/menages/prestataires.html`, `tests/prestataires-i18n.test.js`, `docs/specs/spec-pages-v5-prestataires.md`, `docs/kb/menage.md`.
- **En contexte seulement :** `shared/ui.css`, `shared/theme.css`, `shared/i18n/{fr,en,es}.json` (clé `prs.horizon`), `apps/menages/public.html`, `pages/calendrier.html`, `pages/menages.html`, `tests/outils/prestataires-scenarios.js`, `tests/outils/horloge-decalee.js` (exécuté).

### 9.11 Suites de la relecture du correctif

Aucun constat de sécurité : corrigé sans nouvelle relecture.

| Constat | Suite |
|---|---|
| 1. Test 6 rouge tout le mois de mai | Comparaison par **mot entier** en minuscules (`mots.has`), plus par sous-chaîne. Vert à J+0, J+135 (1er mai 2027) et J+165 (31 mai). Une page qui écrit le mois en français dans les trois langues reste rouge (tests 1, 2, 6 et 7). |
| 2. Seuls les `<style>` de la page étaient lus | Le test lit aussi les feuilles locales que la page charge (`shared/theme.css`, `shared/ui.css`) et refuse un `capitalize` sur un sélecteur `dispo-`. Rouge si on l'ajoute à `shared/ui.css`. KB précisé. |
| 3. Mesure incomplète | §9.9 : requêtes (inchangées par construction), octets (non relevés en total, par fichier au §9.6), budget comparé. |
| Hors plage : test 5 sous UTC+14 | Déjà vrai sur `c12ba7ad`. La date « Réglé le … » suit le fuseau de l'hôte, ce qui est voulu ; c'est le test qui suppose un fuseau entre UTC−10 et UTC+13. Suite et CI tournent en UTC. Noté, non traité. |
