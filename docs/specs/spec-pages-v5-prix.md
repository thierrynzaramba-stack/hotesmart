# Pages V5, lot 3 — « Prédiction de prix » (`apps/yield/prix.html`)

Fil logements. Écrit AVANT le code.

## 1. Décision de Thierry (19 décembre 2026)

« Fait aussi les pages YieldFlow ». Toutes les pages YieldFlow sont en V5 et
traduites (lot `pages-v5-yieldflow`, en production le 16 décembre 2026), sauf
celle-ci, que Thierry avait écartée le 13 décembre (« elle est traitée dans
Calendrier », `docs/specs/spec-pages-v5.md` §1). Question posée le
19 décembre, réponse : **« V5 puis traduction »**, comme Prestataires :

- **lot 3a** (ce document, branche `pages-v5-prix`) : l'habillage V5. Mêmes
  fonctions, mêmes gestes, **textes français inchangés** ;
- **lot 3b** : la traduction fr / en / es, dans un lot à part, après la mise
  en production de 3a.

La spec de novembre (`integration-v5-lot-2d`, §13, « spec seule ») a servi de
point de départ. La page a changé depuis : la fenêtre « Quand vos prix
bougent » est devenue une page (sous-lot 4d, étape 4) et la légende a été
supprimée (dettes 159-160). 2 814 lignes alors, 2 044 aujourd'hui.

⚠ **Cet écran ÉCRIT des prix** (pilote, fenêtre, grille, ✎). Règle 5 de la
coordination : la vérification après le merge se fait avec Thierry.

## 2. Ce qui change (lot 3a)

- **La coquille V5** à la place de l'ancienne : `shared/theme.css` et
  `shared/ui.css` au lieu de `public/style.css` ; barre du haut, menu ≡ et
  barre du bas (`shared/nav.js`, `monterCoquille`) au lieu de la barre latérale
  (`components/sidebar.js`) ; la rangée d'onglets YieldFlow
  (`shared/yieldflow-onglets.js`), « Prédiction de prix » marqué comme écran
  courant — c'est ainsi que les quatre autres écrans y mènent déjà.
- **Les styles de la page** sont réécrits sur les jetons de la charte (§4) :
  plus aucun hexa dans la page.
- **Le texte de la page ne bouge pas** (lot 3b). Seuls la coquille et l'onglet
  du navigateur parlent la langue de l'hôte, comme sur Prestataires au lot 2a.
- **Délégable, comme avant** (`tests/pages-non-delegables.test.js`).
- **Hors du lot** : aucun fichier `api/`, `lib/`, `core/`, `migrations/`, ni
  `vercel.json`. Les chemins d'écriture sont identiques (§3).

## 3. Inventaire — conservé, déplacé, retiré (AVEC raison)

« Retiré » : aucune ligne. Chaque écriture garde son endpoint, son corps, son
en-tête de compte, sa confirmation et son ordre.

| Fonction / information | Sort |
|---|---|
| Titre « Prédiction de prix » | conservé (titre de page V5) |
| Barre : logement (vivants du compte courant, `?bien=` honoré s'il est du compte), bouton ACTIVÉ / DÉSACTIVÉ, mois précédent / suivant, CA du bandeau et N-1 au même délai, lien « Quand vos prix bougent » qui suit le logement | conservés |
| Ancienne adresse `?evenements=1` : renvoi vers la page des événements, avec le logement s'il est valide | conservé |
| `?activer=1` (porte du calendrier) : quitte l'adresse dès sa lecture, n'ouvre la confirmation que sur le logement désigné et affiché | conservé |
| **Bascule du pilote** (`/api/yield-pilote`) : confirmation SOUS le bouton dans les deux sens ; à l'activation, « N nuits ont déjà un prix au calendrier », compté par le serveur, et une fenêtre exigée ; à la désactivation, « N nuits gardent votre prix YieldFlow » ; « réglage illisible » si l'état ne se lit pas | conservé |
| **Fenêtre d'ouverture** : réglage, lecture des nuits qui sortiraient, confirmation du retrait (nombre et bornes), nouvelle demande sur 409, relecture après un refus, bilan du retrait ; « dernier passage » et ses comptes (sans prix, sous le plancher) | conservé |
| Bande des douze mois (radar) : CA vendu et N-1 par tuile, point d'alerte, état du mois au survol, mois courant marqué | conservé |
| Tendance du mois (seulement quand elle agit) | conservé |
| **Grille du bien** et **grille fixée par l'hôte** (`/api/yield-grille`) : ✎ par niveau, vérification serveur, « N nuits vont changer de prix », Appliquer, × « au calcul » ; fourchette Exceptionnel | conservé |
| Tableau du mois : une ligne par nuit, groupée par segment, en-tête de groupe, appariement N-1, preuve, « Pourquoi ? » (audit replié), barres de séjour N et N-1, colonne « Prix de départ » (lecture seule) | conservé |
| **Le ✎ de l'hôte sur une nuit** (`apiClient.calendar.save(…, { prix_hote: true })`) et son retrait (`retirerPrixHote`, confirmation « Retirer votre prix du JJ/MM/AAAA ? ») | conservé |
| Pied du mois (totaux) ; grille du marché repliée (`/api/yield-marche`, lue à l'ouverture) | conservés |
| États de page : liste des logements illisible, aucun logement, lecture du mois impossible | conservés |
| Barre latérale et son sous-menu YieldFlow | **déplacés** : menu V5 et rangée d'onglets YieldFlow, comme les quatre autres écrans |

## 4. Forme

### 4.1 Les variables de l'ancienne feuille

`public/style.css` n'est plus chargée. Le pont `.out-pont` de `shared/ui.css`
fournit déjà `--bg`, `--text`, `--text2`, `--border2`. Les autres sont
réécrites dans la page sur les jetons de la charte :

| ancien | valeur ancienne | jeton V5 | valeur |
|---|---|---|---|
| `--text3` | `#9b9b9b` | `--muted-2` | `#9B9B9B` |
| `--bg2` | `#f5f5f3` | `--surface-2` | `#F7F7F7` |
| `--bg3` | `#efefed` | `--line` | `#EBEBEB` |
| `--border` | `rgba(0,0,0,.1)` | `--border` (charte) | `#DDDDDD` |
| `--radius` | `8px` | `--radius-tile` | `12px` |
| `--radius-lg` | `12px` | `--radius-card` | `16px` |

### 4.2 Les couleurs en dur

Les couleurs qui disent un **sens** passent sur les jetons d'état de la
charte, comme « Tarification dynamique » au lot 2c : vert = hausse, activé,
vendu ; rouge = baisse, alerte, retard ; ambre = réserve, fermé à la vente.
Les couleurs **décidées par Thierry pour cet écran** et qui ne sont pas un
état (séjours gris, prix de l'hôte, pont) passent telles quelles dans
`shared/theme.css` en jetons `--yp-*`, sans changer de valeur. Table complète
au §7 (rempli au code).

## 5. Case performance (huit points)

1. **Endpoint d'écran** — non tenu, comme avant : la page lit ses logements
   (RLS) puis ses six endpoints. Un `/api/ecran/prix` serait un fichier
   `api/`, hors du lot.
2. **Donnée non urgente** — sans objet : rien n'est ajouté ni déplacé.
3. **Cache navigateur** — aucun ajouté. Cet écran porte des prix qui
   s'écrivent : ils se relisent.
4. **`private, no-store`** — aucun endpoint touché.
5. **Statiques** — comme les autres écrans V5 (feuilles partagées).
6. **Lecture tronquée** — la liste des logements d'un compte, inchangée.
7. **Budget** — `tests/budget-ecran.test.js` compte désormais
   `apps/yield/prix.html`, avec les sites d'appel d'avant, mesurés :
   `/api/yield-pilote` 5, `/api/yield-prix` 1, `/api/yield-grille` 2,
   `/api/yield-marche` 1, `/api/marche-comparables` 1,
   `/api/yield-evenements` 1. Les lectures Supabase de l'ancienne barre
   latérale disparaissent.
8. **Mesure AVANT / APRÈS** — à la recette, production contre staging, même
   compte, comme aux lots 2a et 2b (§8).

## 6. Mobile

Une seule page pour les deux écrans. La rangée d'onglets défile au téléphone ;
le tableau du mois garde son défilement horizontal ; la barre passe à la
ligne. Règles existantes à 640 px conservées.

## 7. Couleurs : la table complète

| règle(s) | avant | après |
|---|---|---|
| hausse, CA N-1 en hausse, tuile « up », bouton ACTIVÉ (encre et bord) | `#0F7B3E`, `#1B7F3B` | `--ok-ink` |
| fond du bouton ACTIVÉ | `#EAF6EE` (survol `#DDF0E3`) | `--ok-soft` (survol : 10 % de `--ok-ink` dans `--ok-soft`) |
| baisse, alerte, retard, refus, chevauchement de séjours, × au survol | `#B02A37`, `#B23A2A`, `#96302B` | `--danger-ink` |
| × d'un niveau fixé (repli) | `var(--niv-encre, #B02A37)` | `var(--niv-encre, var(--danger-ink))` |
| tuile en retard | fond `#FDECEA`, bord `#F0C2BC`, survol `#FBE1DD` | `--danger-soft` ; bord et survol par `color-mix` de `--danger-ink` |
| tuile fermée à la vente, ligne fermée | `#FBF1DA`, bord `#E6D3A8`, survol `#F7E9C9`, liseré `#B8860B` | `--warn-soft`, `color-mix` de `--amber`, liseré `--amber` |
| textes de réserve (incertain, non calculable, indicateur de grille, avertissement du marché) | `#8A6D3B` | `--warn` |
| fond de l'indicateur « grille mince », bord | `#FFF8E6`, `#F0DFB0` | `--amber-soft`, `color-mix` de `--amber` |
| marque « pont » | `#F3E8D0` / `#7A5B1E` | `--amber-soft` / `--warn` |
| point d'alerte ambre | `#B8860B` | `--amber` |
| point gris, pastille d'état éteint | `#C9C9C9` | `--muted-2` |
| ligne vendue | `#E8F2EC`, liseré `#2E7D52` | `--ok-soft`, liseré `--ok` |
| ligne vendue passée | `#EFF5F1`, liseré `#9DC4AE` | `color-mix` de `--ok-soft` et de `--ok` dans `--surface` |
| ligne « non renseignée » | liseré `#C9C9C9`, tirets `#D8D8D8` | `--border` |
| ligne vide passée | `#FAFAFA`, liseré `#E4E4E4` | `--surface-2`, liseré `--line` |
| séjour non confirmé / N-1 / N-1 non confirmé | `#DADADA` / `#8C8C8C` / `#E6E6E6` | `--border` / `--muted-2` / `--line` (trois gris neutres distincts, décision du 30 novembre 2026 tenue) |
| rail des barres de séjour | `rgba(0,0,0,.045)` | 4,5 % de `--ink` (`color-mix`) |
| liseré d'une pastille de niveau (repli) | `rgba(0,0,0,.08)` | `--line` |
| état de page en erreur | `#F5C2C7` / `#FFF5F5` / `#842029` | bord `color-mix`, `--danger-soft`, `--danger-ink` |
| boutons de la fenêtre et de la grille | `var(--text2, #1d1d1f)` sur `#fff` | `--ink` sur `--on-ink` (bouton principal du socle) |
| **prix posé par l'hôte** (mot et liseré) | `#5A3E8A` | **`--yp-hote: #5A3E8A`** (nouveau jeton, même valeur) |
| **prime prouvée par N-1** (« + ») | `#3A4A8A` | **`--yp-prime: #3A4A8A`** (nouveau jeton, même valeur) |

Le séjour de cette année reste à l'encre (`--text`, pont), les cinq niveaux
restent ceux de la charte (`.out-pont .n-*`), et « pas encore ouverte » garde
son gris pointillé (`--muted-2`, l'ancien `--text3` au caractère).

Une retouche hors couleur, nommée : le sélecteur de logement reçoit le champ
du socle (`out-saisie`) et un nom pour les lecteurs d'écran (« Logement ») ;
l'ancienne feuille le stylait par son identifiant.

## 8. Mesures

(Rempli à la recette.)
