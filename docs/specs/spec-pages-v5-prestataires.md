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
| Textes | ~200 phrases françaises en dur (gabarit, script, `alert`, `confirm`, bandeau) | une clé `prs.*` chacune, dans `shared/i18n/fr.json`, `en.json`, `es.json` ; **le français affiché est inchangé, au caractère** (§9.4) |
| Langue de la page | `<html lang="fr">` forcé, aucun rechargement au changement | la langue de l'hôte (`I18n.apply`), et **rechargement au changement de langue**, comme toutes les pages V5 (`i18n:changed` → `location.reload()`) |
| Dates, mois, jours | `toLocaleDateString('fr-FR')`, noms et lettres des jours écrits en français | `Intl` dans la langue de l'hôte (`I18n.lang`) ; lettres des jours par `weekday: 'narrow'` (L M M J V S D en français, comme avant) |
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
- **Aucun texte en dur** : rendue avec un moteur qui affiche la clé entre
  crochets, la page ne montre que des clés `prs.*` (ou du socle) et des
  données.
- **Anglais et espagnol** : la page rendue en anglais ne contient aucun
  caractère accentué hors des données ; en espagnol, aucune phrase française
  du dictionnaire.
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
V5. La mesure réseau AVANT (production) / APRÈS (staging) se fait à la recette,
comme au lot 2a (§4 point 8).

**Octets**, mesurés sur les fichiers (`main` `d40974f7` → la branche) :

| | avant | après | écart | compressé (gzip -9) |
|---|---|---|---|---|
| `fr.json` | 217 225 | 231 000 | +13 775 | 58 173 → 62 280 (+4 107) |
| `en.json` | 202 263 | 214 917 | +12 654 | 55 569 → 59 349 (+3 780) |
| `es.json` | 214 119 | 227 818 | +13 699 | 58 140 → 62 189 (+4 049) |
| la page | 151 091 | 149 438 | −1 653 | 46 146 → 45 188 |

Les dictionnaires sont communs à toutes les pages et mis en cache un an : un
hôte paie ces 4 Ko compressés une fois par version des traductions, pas à
chaque page.

**Parité du français** (§9.4), mesurée par
`tests/outils/prestataires-scenarios.js` sur la page de `main` et celle de la
branche : **78 états, 363 033 octets de texte comparés** (texte visible,
`title`, `placeholder`, `aria-label`, `alert`, `confirm`, bandeau et textes
passagers), **un seul écart, voulu** : l'ancienne page écrivait « Studio,
Chalet, Loft **n'auraont** plus personne d'office » (pluriel fait main,
`n'aura${n > 1 ? 'ont' : ''}`) ; la nouvelle écrit « n'auront ». Sensibilité
de la mesure : douze valeurs françaises altérées une à une, douze écarts vus.

**Contre-épreuves** de `tests/prestataires-i18n.test.js` : contre la page de
`main`, 6 rouges sur 6 ; et rouge à chaque mutation — un texte remis en dur,
une clé retirée de l'anglais, une phrase française recopiée en espagnol ou en
anglais (avec ou sans accent), un pluriel français laissé en anglais, un
pluriel refait à la main, les mois ou les lettres des jours forcés en
français. Limite dite dans le test : un mot de moins de huit lettres recopié
du français dans une autre langue n'est pas vu par le contrôle des
morceaux ; il l'est par celui des crochets s'il est écrit dans la page.
