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
- **Changer de langue recharge la page**, comme sur les autres écrans V5. Cet
  écran écrit des prix : s'il y a une saisie ouverte (✎ d'une nuit ou d'un
  niveau, confirmation de bascule, retrait de fenêtre, fenêtre modifiée et pas
  enregistrée) ou un enregistrement parti (les cinq écritures passent par un
  compteur `enVol`), la page demande avant de recharger (`yp.langue_perte`).
- **Sans dictionnaires, l'écran marche quand même** : `I18n.init()` en échec
  est journalisé, la coquille affiche ses clés, la page lit et écrit ses prix
  comme avant le lot (qui ne dépendait pas de l'i18n).
- **Délégable, comme avant** (`tests/pages-non-delegables.test.js`).
- **Hors du lot** : aucun fichier `api/`, `lib/`, `core/`, `migrations/`, ni
  `vercel.json`. Les chemins d'écriture sont identiques (§3).

## 3. Inventaire — conservé, déplacé, retiré (AVEC raison)

« Retiré » : une seule ligne, le bandeau de l'ancienne barre latérale, déjà
décidé. Chaque écriture garde son endpoint, son corps, son en-tête de compte,
sa confirmation et son ordre.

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
| Bandeau d'incitation de l'ancienne barre latérale (onboarding, abonnement, `components/sidebar.js`) | **retiré**, avec la barre : décision de Thierry du 15 décembre 2026 pour les écrans YieldFlow (`spec-integration-v5-lot-2.md`, ligne du bandeau) |

## 4. Forme

### 4.1 Les variables de l'ancienne feuille

`public/style.css` n'est plus chargée. Le pont `.out-pont` de `shared/ui.css`
fournit déjà `--bg`, `--text`, `--text2`. Il fournit aussi `--border2`, mais
égal à `--border` : la séparation des deux moitiés du tableau (demande de
Thierry) se confondait alors avec le bord ordinaire. Elle lit `--yp-separateur`
(l'ancien noir à 20 %, pris sur l'encre). Les autres sont réécrites dans la
page sur les jetons de la charte :

| ancien | valeur ancienne | jeton V5 | valeur |
|---|---|---|---|
| `--text3` | `#9b9b9b` | `--muted-2` | `#9B9B9B` |
| `--bg2` | `#f5f5f3` | `--surface-2` | `#F7F7F7` |
| `--bg3` | `#efefed` | `--line` | `#EBEBEB` |
| `--border` | `rgba(0,0,0,.1)` | `--border` (charte) | `#DDDDDD` |
| `--radius` | `8px` | `--radius-tile` | `12px` |
| `--radius-lg` | `12px` | `--radius-card` | `16px` |
| `--border2` | `rgba(0,0,0,.2)` | `--yp-separateur` | 20 % de `--ink` |

**La remise à zéro.** L'ancienne feuille remettait à zéro marges et retraits de
tout élément (`* { margin: 0; padding: 0 }`) ; le socle ne le fait que pour
`h1`-`h3` et `p`. La page garde donc la même remise à zéro, limitée à son
contenu (`.yp-barre`, `#yp-confirm`, `#yp-contenu`, `#yp-pilote`) et sans
spécificité (`:where`), pour que toute règle de la page ou du socle la
surclasse comme avant. Le corps passe de 14px/1,5 à la taille du socle
(15px/1,4) ; presque toutes les règles de la page fixent leur taille.

### 4.2 Les couleurs en dur

Les couleurs qui disent un **sens** passent sur les jetons d'état de la
charte, comme « Tarification dynamique » au lot 2c : vert = hausse, activé,
vendu ; rouge = baisse, alerte, retard ; la famille `--warn` = réserve, fermé
à la vente. L'accent `--amber` n'est pris pour aucun état : la charte le
réserve à « un seul moment par écran ».
Les marques **propres à cet écran** et qui ne sont pas un état (prix de
l'hôte, prime N-1, marque « pont », séparateur des deux moitiés) passent dans
`shared/theme.css` en jetons `--yp-*`, à leur valeur d'avant. Les trois gris
des séjours, eux, passent sur les trois gris de la charte (`--border`,
`--muted-2`, `--line`) : des valeurs voisines, neutres et distinctes, comme
le demande la décision du 30 novembre 2026. Table complète au §7.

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
| tuile fermée à la vente, ligne fermée | `#FBF1DA`, bord `#E6D3A8`, survol `#F7E9C9`, liseré `#B8860B` | `--warn-soft`, bord et survol par `color-mix` de `--warn`, liseré `--warn` |
| textes de réserve (incertain, non calculable, indicateur de grille, avertissement du marché) | `#8A6D3B` | `--warn` |
| fond de l'indicateur « grille mince », bord | `#FFF8E6`, `#F0DFB0` | `--amber-soft`, `color-mix` de `--amber` |
| **marque « pont »** | `#F3E8D0` / `#7A5B1E` | **`--yp-pont-fond` / `--yp-pont-encre`** (nouveaux jetons, mêmes valeurs ; distincte de l'avertissement « grille mince ») |
| point d'alerte ambre | `#B8860B` | `--warn` |
| séparation des deux moitiés du tableau | `--border2` (`rgba(0,0,0,.2)`) | **`--yp-separateur`** : 20 % de `--ink` |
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

Recette du **20 décembre 2026**, avec Thierry, dans son Chrome, même compte
sur les deux environnements. AVANT = production (`www.hotesmart.com`, page de
`main`), logement « Cœur de vie 23 ». APRÈS = staging (`af0faa49`), logement
« Recette — Création V5 ». Deuxième chargement de chaque page (cache
navigateur chaud), mesuré par l'API Performance du navigateur, 7 s après la
navigation.

| | AVANT (prod) | APRÈS (staging) |
|---|---|---|
| appels `/api` | 5 : `membres`, `yield-pilote`, `marche-comparables`, `yield-evenements`, `yield-prix` | 4 au second chargement (`membres` n'est relu qu'au premier, 5 alors) : mêmes endpoints |
| requêtes Supabase du navigateur | **10** : `auth/v1/user` ×2, `api_keys`, `accounts`, `subscriptions` ×2, `onboarding_state` ×2, `properties` ×2 | **2** : `onboarding_state`, `properties` |
| ressources | 39 | 39 |
| octets transférés | 181 880 | 150 840 |
| corps des ressources du site (hors Supabase) | 317 079 | 767 337 |
| dont la page | 135 475 | 139 651 |

**Ce que disent ces chiffres.**
- **Les appels de la page ne changent pas** : mêmes cinq endpoints, mêmes
  lectures (aucun fichier `api/` dans le lot).
- **Huit requêtes Supabase de moins** : ce sont celles de l'ancienne barre
  latérale et de son bandeau (clés, abonnements, compte, utilisateur, second
  `properties` et second `onboarding_state`).
- **Les octets en plus sont ceux du socle V5**, communs à toutes les pages V5
  et servis depuis le cache : `ui.css` (203 613), `fr.json` (233 552),
  `theme.css` (11 407), `nav.js`, `i18n.js`, `icons.svg`. Transférés : 0. Un
  hôte qui arrive des quatre autres écrans YieldFlow, déjà en V5, les a.
- **Le temps de fin du dernier appel** (prod 5 119 ms, staging 2 207 ms)
  **n'est pas comparable** : les données diffèrent (le marché de Cœur de vie
  23 pèse 28 987 octets contre 176 sur le logement de recette). Les
  endpoints n'ont pas changé.

**Point 8 de la revue, vu à l'écran** (styles calculés, prod contre staging,
mêmes sélecteurs) :
- marges et retraits identiques partout (barre, bloc pilote, fenêtre,
  grille, tableau, boutons, listes des « pourquoi ») : la remise à zéro tient ;
- le texte de base passe de 14 px à 15 px, interligne inchangé (21 px) ;
- les cellules du tableau gardent 12 px, interligne 18 → 16,8 px (le socle
  donne 1,4 au lieu de 1,5) : les lignes sont un peu plus serrées ;
- nuit fermée : fond `--warn-soft`, liseré `--warn` (rgb 154, 91, 0) ;
  séparateur des deux moitiés : encre à 20 %, 1,5 px, contre le bord
  ordinaire `--border` à 0,5 px.

Thierry, à l'écran, staging contre prod : **conforme**.

## 9. Revue (19 décembre 2026)

Une revue par un agent distinct, sur l'arbre `/home/claude/hotesmart-prix-v5`,
branche `pages-v5-prix`, plage
`9b8f12fb14d69956e22666be5d1e275cd250dc96..ca346460e896bfe8dad56c6444db1fd75f1b9189`.
**Aucun constat de sécurité** : les correctifs se font sans nouvelle revue
(CLAUDE.md, « une review par commit »).

### 9.1 Ce qui a été corrigé

| constat | correctif | test |
|---|---|---|
| 1 — fenêtre modifiée, pas enregistrée | la garde compare les champs à leur valeur rendue (`defaultValue`, `defaultSelected`) | « logement piloté, rien d'ouvert… » |
| 2 — écriture partie | compteur `enVol` sur les cinq écritures ; la garde le lit | ✎ d'une nuit, retrait du ✎, fenêtre en vol ; inventaire des cinq ; « une écriture terminée ne laisse pas de question » |
| 3 — faux positif temporaire | **gardé** : après une erreur réseau du ✎ de grille, et pendant les 5 s du message « passage quotidien », la zone est ouverte et la question est posée. Ce sont deux états de la page d'avant, sans bouton « Fermer » pour le premier ; le corriger toucherait au fond. | — |
| 4 — « fermée » sur l'accent ambre | famille d'état `--warn` (liseré, bord, survol, point d'alerte) | « l'état fermée … ne prennent pas l'accent ambre » |
| 5 — séparation des moitiés éteinte | `--yp-separateur` (20 % de l'encre, l'ancien `--border2`) | « la séparation des deux moitiés reste plus forte » |
| 6 — §4.2 faux, pont = avertissement | §4.2 réécrit ; pont sur `--yp-pont-fond` / `--yp-pont-encre`, valeurs d'avant | « la marque pont et l'avertissement… » |
| 7 — écran blanc sans dictionnaires | `I18n.init()` en échec est journalisé, la page continue | « dictionnaires injoignables… » |
| 8 — remise à zéro perdue | même remise à zéro, limitée au contenu, sans spécificité (§4.1) | « le contenu de l'écran garde la remise à zéro… » |
| 9 — test de la garde trop étroit | les tests ci-dessus | contre-épreuves : chaque test neuf rougit contre `ca346460` (10 sur 20) ; mutations une à une (compteur retiré d'une écriture, jamais redescendu, garde de fenêtre retirée, unité non surveillée, filet i18n retiré) : chacune rougit son test |
| 10 — bandeau absent de l'inventaire | ligne ajoutée au §3 | — |

La question posée devient « Une saisie ou un enregistrement est en cours sur
cette page. Recharger la page dans la nouvelle langue l'interrompra.
Recharger quand même ? » (fr, en, es).

### 9.2 Le rapport, tel quel

Revue terminée : **0 constat de sécurité, 2 défauts, 7 mineurs**. Le fond n'a pas bougé. Le premier défaut est dans la garde de rechargement, le second dans le choix de couleur de l'état « fermée ».

**Arbre lu :** `/home/claude/hotesmart-prix-v5`, branche `pages-v5-prix`, HEAD `ca346460e896bfe8dad56c6444db1fd75f1b9189`, plage `9b8f12fb14d69956e22666be5d1e275cd250dc96..ca346460e896bfe8dad56c6444db1fd75f1b9189`.
**Fichiers du diff :** `apps/yield/prix.html`, `docs/specs/spec-pages-v5-prix.md`, `shared/i18n/en.json`, `shared/i18n/es.json`, `shared/i18n/fr.json`, `shared/theme.css`, `tests/budget-ecran.test.js`, `tests/pages-v5-prix.test.js`, `tests/palette-bleue-prediction.test.js`, `tests/prix-hote.test.js`.
Lecture seule : `git status --short` ne montre que `node_modules`, déjà présent. Mes essais sont hors de l'arbre, dans `/tmp/rv-scratch/` ; l'ancien arbre est extrait par `git archive` dans `/tmp/rv-prix-avant/`.

## Constats

**1. `apps/yield/prix.html:680-681` — DÉFAUT.** La garde `saisieEnCours` ne voit pas une fenêtre d'ouverture modifiée mais pas encore enregistrée.
- **Scénario :** l'hôte (pilote activé) tape 45 dans « ouvrir … jours », puis change de langue avant de cliquer « Modifier ». La page se recharge sans question et la valeur est perdue.
- **Mesuré** (`/tmp/rv-scratch/garde.test.js`, banc réel) : valeur 120 → 45, `i18n:changed` → `confirmations []`, `navigations 1`.
- **Correction possible :** comparer `value` à `defaultValue` pour `yp-fen-valeur`, et l'option choisie à l'option initiale pour `yp-fen-type`.

**2. Même garde — MINEUR.** Les écritures déjà parties ne sont pas couvertes : la fenêtre sans retrait (« Enregistrement… »), le ✎ d'une nuit après OK (l.2035), et `retirerPrixHote`. La requête est partie, mais l'hôte perd le bilan ou le refus du serveur.
- **Mesuré pour la fenêtre** (`/tmp/rv-scratch/vol.test.js`) : POST envoyé, état « Enregistrement… », `i18n:changed` → `confirmations []`, rechargement.
- Le ✎ d'une nuit a seulement été lu, pas mesuré.

**3. Même garde — MINEUR, faux positif temporaire (lu, pas mesuré).**
- Après une erreur réseau de `verifierGeste` (l.1472), la zone reste ouverte sans bouton « Fermer » : la question est posée jusqu'au prochain rendu.
- Même effet pendant les 5 s du message « Enregistré… passage quotidien ».
- Sinon, aucun faux positif permanent : `#yp-confirm` et `#yp-grille-geste` sont masqués par défaut. Tous les identifiants lus par la garde existent.

**4. `apps/yield/prix.html:136, 148, 208` — DÉFAUT (forme, règle de charte).** L'état « fermée à la vente » (liseré de ligne, bord de tuile) et le point d'alerte ambre passent sur `--amber`.
- La charte (`docs/specs/spec-refonte-ui-v5.md` §2) réserve `--amber` à « un seul moment par écran : ce qu'HôteSmart a fait ou attend ». Ici, un état prend une couleur réservée, sur jusqu'à 31 lignes et 12 tuiles.
- **Contraste mesuré :**

| Élément | Avant | Après |
|---|---|---|
| Point d'alerte (sur blanc) | #B8860B, 3,25:1 | #F5A524, **2,04:1** (sous le 3:1 d'un repère non textuel) |
| Liseré de ligne fermée | 2,90:1 | 1,87:1 |

- La table §7 le déclare bien : c'est le choix qui pose problème, pas la table. `--warn` (5,43:1) ou `--amber-text` (3,76:1) conviendraient.

**5. `apps/yield/prix.html:235, 239, 241, 302` — MINEUR.** La « séparation visible entre les deux moitiés » (demande de Thierry) lit `--border2`. Le pont `.out-pont` le pose égal à `--border`.
- **Mesuré :** contraste séparateur / bord ordinaire 1,29 → **1,00** (même #DDDDDD) ; séparateur sur blanc 1,61 → 1,36. Seule l'épaisseur distingue encore les deux traits.
- Ce changement n'est dit ni au §4.1 ni au §7.

**6. `docs/specs/spec-pages-v5-prix.md:83-89` contre `:129` et `:136` — MINEUR (spec).**
- Le §4.2 dit que le pont et les séjours gris « passent tels quels en jetons `--yp-*`, sans changer de valeur ».
- Le §7 et le code les mettent sur des jetons de la charte, avec d'autres valeurs. Une des deux lignes est fausse.
- **Effet visible :** la marque « pont » (l.310) a désormais les couleurs exactes de l'avertissement « grille mince » `.yp-indic` (l.366), `--warn` sur `--amber-soft`. Une nuit de valeur se lit comme une mise en garde.

**7. `apps/yield/prix.html:667` — MINEUR.** `await I18n.init()` passe avant `requireAuth` : si les dictionnaires ne chargent pas, l'écran reste blanc.
- **Mesuré** (`/tmp/rv-scratch/i18n-panne.test.js`) : nouvel arbre → `requireAuth` jamais appelé, 0 appel `/api`, contenu vide. Ancien arbre → 4 lectures, mois affiché.
- C'est le choix du socle V5 (`apps/yield/index.html:294` fait pareil) : à trancher, pas à corriger d'office.

**8. MINEUR, supposé (non vu en navigateur).** L'ancienne feuille remettait à zéro les marges et retraits de tous les éléments (`* { margin:0; padding:0 }`) ; le socle V5 ne le fait pas, et le §4.1 ne le dit pas.
- Prennent les valeurs par défaut du navigateur : `.yp-hote-x` (l.457), `.yp-nav button`, et `<ul class="dit">` du bloc marché (l.1976), qui gagne un retrait de 40 px.
- Le corps passe aussi de 14px/1.5 à 15px/1.4. La plupart des règles fixent leur taille.
- À vérifier en recette.

**9. `tests/pages-v5-prix.test.js:144-155` — MINEUR (test).** Le test de la garde ne couvre que la confirmation d'activation. Ni le ✎ d'une nuit, ni le ✎ de la grille, ni le retrait, ni la fenêtre : c'est pourquoi le constat 1 passe au vert.
- **Contre-épreuve sur l'ancien arbre :**

| Test | Rouges contre l'ancien code |
|---|---|
| `pages-v5-prix` | 7 / 9 |
| `palette-bleue-prediction` | 1 / 4 |
| `prix-hote` | 1 / 13 |
| `budget-ecran` | 0 / 14 |

- Ce qui reste vert sur l'ancien code est de la non-régression, et c'est normal : les tests 3 et 4 de `pages-v5-prix` (« le fond ne bouge pas », X-Compte), 3 des 4 tests de palette, 12 des 13 de `prix-hote`, et `budget-ecran` (son en-tête le dit, et ça confirme que les comptes sont bien ceux d'avant).

**10. MINEUR (spec, inventaire).** Le bandeau d'incitation (onboarding et abonnement) que l'ancienne barre latérale affichait (`components/sidebar.js:143`) disparaît. Le §3 ne le nomme pas.
- La décision de Thierry du 15 décembre le retire des écrans YieldFlow (`spec-integration-v5-lot-2.md:125`) ; il manque seulement la ligne dans l'inventaire.

## Ce qui a été vérifié sans constat

- **Fond :**
  - Hors du `<script type="module">`, seule la coquille V5 change (styles, en-tête, scripts) ; dans le module, seuls les imports et `init` (l.667-686).
  - Ordre d'init : `?evenements=1` → `I18n.init` → `requireAuth` → lecture puis effacement de `?activer=1` → coquille → `chargerBiens` (`?bien=`).
  - Les identifiants du HTML sont identiques, sauf `#sidebar`. Chaque `el('…')` lu par le JS existe dans la page.
  - `apiClient.calendar.save`, `retirerPrixHote`, les confirmations et les en-têtes X-Compte ne changent pas.
  - Le contexte de compte est chargé par `requireAuth` (`components/auth-guard.js:250`), pas par l'ancienne barre latérale.
- **Variables CSS :** les 28 variables lues par la page sont définies dans `theme.css` ou `ui.css`. Les 38 couleurs retirées figurent toutes au §7, et ses lignes correspondent au code.
- **Couleurs d'état :** aucune règle d'état ou de séjour n'emploie `--niveau-*`, `--info` ni `--blue` (test de palette avec alias résolus : vert).
- **`hidden` :** `node --test tests/masquage-hidden.test.js` → 8/8.
- **Mobile :** le bloc 640 px est inchangé (aucun bloc de différence dans cette zone). `.yp-wrap` et `.yp-radar` gardent leur défilement horizontal ; la rangée d'onglets défile par `.out-yf` (`ui.css`). Rien de vu en navigateur réel.
- **Suites :** suite complète 11 583 / 11 583, 0 rouge. Tests du lot à horloge décalée J+30 et J+200 : 26/26. `i18n-check` OK (3 333 clés par langue). Autour : `page-outil` 8/8, `integration-v5-lot-2` 33/33, `pages-non-delegables` 33/33, `v2-marche-aucune-ecriture-calendrier` 12/12. Les 28 fichiers de tests qui citent `yield/prix` sont tous verts.
- **Sécurité :** aucune écriture, aucun endpoint, aucune garde ajoutés. `nav.js` ne fait aucun appel réseau. Le sélecteur de compte et la déconnexion existaient déjà dans l'ancienne barre latérale.

Constats de sécurité : 0

## 10. Lot 3b : la page dans la langue de l'hôte

Lancé le 20 décembre 2026, après la mise en production du lot 3a (`main`
`0ab4c3ad`, décision « V5 puis traduction » du 19 décembre). Branche
`pages-v5-prix-i18n`, partie de `main` `0ab4c3ad5e2ead7541c4fa593910af728f79d257`.
Même méthode que Prestataires au lot 2b (`spec-pages-v5-prestataires.md` §9).

### 10.1 Les trois décisions de Thierry (20 décembre 2026)

| question | réponse |
|---|---|
| La page écrit « 3 nuit(s) », « fermée(s) »… à 16 endroits | **Vrais pluriels**, dans les trois langues : le français affiché change à ces endroits (« 1 nuit », « 3 nuits », et les accords qui suivent : « elle s’ouvrira seule », « son prix »…) |
| 8 dates en chiffres (« le 20/12/2026 ») | **Mois en lettres partout** : « 20 déc. 2026 », « Dec 20, 2026 », « 20 dic 2026 » — comme la décision du 17 décembre sur Prestataires |
| Ce que le moteur écrit (segments, motifs, tendance, messages du serveur) | **Reste en français**, comme sur Synthèse et Événements ; sa traduction est un lot de contenu à part, pour les trois écrans |

**Plus tard le même jour, deux précisions de Thierry** (relayées par le chef de
file, puis tranchées par Thierry dans cette fenêtre) :

- Les textes des modules partagés du moteur — `yield-motifs`,
  `prix-depart-jours` (raisons et motifs), `yield-libelles-feries`,
  `yield-niveau-periode` — **seront traduits en anglais et en espagnol, dans
  un lot 3c séparé** : le 3b part en recette tel quel. Le 3c couvre tous les
  écrans YieldFlow qui les affichent (Prédiction de prix, Événements,
  Comparables, Synthèse), et vient après le lot du fil intégration qui crée
  `yield-niveau-periode`. Avec lui, le moteur cessera d'être marqué dans
  `tests/prix-i18n.test.js` : la page entière, en anglais et en espagnol, ne
  montrera plus aucune phrase française.
- **Guide et repères d'aide** (sixième élément de la remise, CLAUDE.md
  « AIDE HÔTESMART ») : **sans objet pour le 3b** — aucune action, aucun
  élément ni aucune étape du guide (section 31) ne change, seule la langue.
  Les repères de « Prédiction de prix » et des autres écrans de ce fil
  viennent dans un **lot dédié, juste après**.

### 10.2 Ce qui change

| | avant (lot 3a) | après |
|---|---|---|
| Textes | ~300 phrases françaises en dur (gabarit, script, `confirm`, `alert`, infobulles) | une clé chacune : **296 clés `yp.*`** neuves dans `fr.json`, `en.json`, `es.json`, et les clés déjà traduites du socle là où le français était identique (`yfnav.prediction`, `yfm.logement`, `yfm.biens_illisibles`, `yfm.aucun_bien`, `yfm.lecture`, `yfm.col_niveau`, `yfe.niveau_1` à `_5`) |
| Le gabarit | — | garde son français comme **texte de repli** (`data-i18n`, `data-i18n-attr`) |
| Pluriels | faits à la main (`nuit(s)`, `nuit${n > 1 ? 's' : ''}`) | pluriels ICU du moteur i18n |
| Dates | `JJ/MM/AAAA`, tables `MOIS`, `JOURS`, `ABREV` en français, `toLocaleString('fr-FR')` | `Intl` dans la langue de l'hôte (`formaterDate`, `moisIso` de `shared/page-outil.js`) ; « 1er » en français, comme l'ancien `jourFrLong` |
| Nombres, euros, pourcentages | `${n} €`, `${v} %` écrits à la main ; `Intl` figé en `fr-FR` | `I18n.num` (Intl) partout ; fourchettes de prix par `Intl.NumberFormat.formatRange` (« 170–260 € », « €170 – €260 ») |
| Titre du mois | `text-transform: capitalize` sur un texte en minuscules | majuscule posée par le JS (`titreMois`), une seule, en tête — « Diciembre de 2026 » (dette 207) ; l'exemption de `tests/titres-de-mois.test.js` est retirée |
| Noms des NIVEAUX (Base … Exceptionnel) et des JOURS venus du moteur | affichés tels quels | traduits **à l'affichage** par leur rang (`nomNiveau`, `jourDuMoteur`, `jourPluriel`) ; l'étiquette « Très haut · samedi » l'est par ses deux noms. `data-niveau`, envoyé à l'API, garde le nom du moteur |
| Ordinaux, listes | « 1<sup>re</sup> », « 2<sup>e</sup> » ; « A, B et C » à la main | `Intl.PluralRules` (type ordinal) + suffixe du dictionnaire (« 3rd », « 3ª ») ; `Intl.ListFormat` |
| `shared/prix-depart-jours.js` | textes en français | `detailDepart`, `celluleDepart`, `motifNonCalcule` prennent un argument de langue facultatif (`L` / `t`) ; sans lui, le rendu d'avant au caractère (`tests/prix-depart-jours.test.js` inchangé) |
| Logique | — | **aucune fonction métier modifiée** : seuls changent les textes et la façon de les composer. Aucun fichier `api/`, `lib/`, `migrations/` |

Le vocabulaire suit celui des écrans YieldFlow déjà traduits : *night*,
*property*, *grid*, *level*, *window*, *blocked date*, *Y-1* ; en espagnol
*noche*, *alojamiento*, *tabla*, *nivel*, *ventana*, *bloqueo*, *N-1*,
vouvoiement (*usted*). L'« étage » de l'appariement N-1 devient *tier* /
*etapa*, pour ne pas se confondre avec les niveaux de la grille.

### 10.3 Hors champ, et dit

- ⚠ **Levé par le lot 3c (§11)** pour les motifs, les segments, les noms des
  périodes et les raisons du prix de départ. Ce qui suit reste vrai pour les
  phrases écrites par le SERVEUR.
- **Ce que le moteur écrit reste en français** (décision du 20 décembre) :
  titres et explications des motifs (`shared/yield-motifs.js`), noms des
  segments (`nomSegment`, `n.libelle`), résumés et détails des couches, résumés
  des preuves (`p.resume`), position empruntée (`reference_empruntee`), raisons
  et motifs du prix de départ (`composerJours`), messages et refus du serveur
  (`d.error`, `d.raison`, `d.message`, `refus(code)`, `a.phrase`).
- **`TEXTES_PROJECTION.case`** n'était lue nulle part : elle n'a pas été
  traduite, et a quitté la table.
- **Sans dictionnaires** (fichiers JSON injoignables) : comme Prestataires
  (lot 2b, relecture 1, constat 1), la coquille V5 n'est pas montée —
  `I18n.apply` écraserait le français du gabarit par des clés —, le gabarit
  garde son français et le script montre ses clés. **L'écran se consulte,
  mais aucun prix ne se modifie** (décision de Thierry du 20 décembre 2026,
  revue du lot 3b, constat 1 — §10.10) : un bandeau en français le dit
  (« Les textes de cette page n’ont pas pu se charger. Vous pouvez consulter
  vos prix, mais pas les modifier : rechargez la page. »), et chacun des dix
  gestes d'écriture (activer, désactiver, la fenêtre et son retrait, la
  grille — fixer, vérifier, appliquer —, le ✎ et son retrait) s'arrête à
  l'ouverture de son panneau, puis une seconde fois juste avant l'appel
  réseau. Le filet du lot 3a (constat 7 : pas d'écran blanc) tient.
- **Si seul le dictionnaire de la langue choisie est injoignable** (revue,
  constat 4) : le français de repli s'affiche, mais `I18n.lang` reste la
  langue demandée, donc dates et nombres sont écrits dans cette langue. C'est
  le module partagé `shared/i18n/i18n.modele.js`, commun à toutes les pages
  V5 : **hors champ de ce lot**, inscrit en **dette 208** (numéro donné par le
  chef de file). Les écritures, elles, sont
  bloquées (le chargement a échoué).

### 10.4 Inventaire

Tout est **conservé**, à l'identique : chaque fonction du §3, chaque
confirmation, chaque refus, chaque infobulle. Rien n'est déplacé, rien n'est
retiré (hors la table morte du §10.3). Seule la langue suit l'hôte.

### 10.5 Case performance

1. Un écran = un endpoint : **sans objet**, aucun appel ajouté ni retiré.
2. Donnée non urgente : sans objet.
3. Cache navigateur : sans objet.
4. `private, no-store` : sans objet (aucun endpoint touché).
5. Fichiers statiques : les dictionnaires grossissent, servis versionnés et en
   cache comme avant (mesuré sur les fichiers, `main` `0ab4c3ad` → la branche) :

   | | avant | après | écart | gzip -9 |
   |---|---|---|---|---|
   | `fr.json` | 233 552 | 261 909 | +28 357 | 62 901 → 70 092 (+7 191) |
   | `en.json` | 217 294 | 243 436 | +26 142 | 59 950 → 66 829 (+6 879) |
   | `es.json` | 230 342 | 257 957 | +27 615 | 62 858 → 69 920 (+7 062) |
   | la page | 139 651 | 140 086 | +435 | 43 234 → 43 224 |

   (Mesuré après les correctifs de la revue, §10.10.)

   Un hôte paie ces ~7 Ko compressés une fois par version des traductions,
   pas à chaque page.
6. Lectures tronquées : sans objet.
7. Budget : `tests/budget-ecran.test.js` inchangé (mêmes appels).
8. Mesure AVANT / APRÈS : à la recette, production contre staging (§10.9).

### 10.6 La parité du français

Mesurée le **20 décembre 2026** par `tests/outils/prix-parite.js`, sur la page
de `main` `0ab4c3ad` (extraite par `git archive`) et celle de la branche,
dans les mêmes scénarios (`tests/outils/prix-scenarios.js`) : **153 photos,
2 344 280 caractères comparés** (texte du contenu, `title`, `aria-label`,
détail du prix de départ, `confirm` et `alert`, onglet du navigateur), blancs
réduits. **7 001 écarts, tous dans les cinq catégories voulues, et aucun
autre** :

| catégorie | écarts | exemple |
|---|---|---|
| vrais pluriels (décision 1) | 4 687 | « 1 nuit(s) non renseignée(s) » → « 1 nuit non renseignée » ; « leur rythme » → « son rythme » ; « 1 mois glissants » → « 1 mois glissant » ; « YieldFlow les enverra » → « l’enverra » (une nuit) |
| barres de séjour | 1 050 | « 1 déce → 4 déce » → « 1er déc. → 4 déc. » (l'ancienne abréviation coupait le mois à quatre lettres : « avri », « octo ») |
| dates en lettres (décision 2) | 846 | « le 01/03/2027 » → « le 1er mars 2027 » ; « du 10/12/2026 » → « du 10 déc. 2026 » |
| nombres écrits par Intl | 312 | « +1234 € » → « +1 234 € » ; « 88.5 € » → « 88,5 € » |
| titre du mois | 106 | « décembre 2026 » → « Décembre 2026 » : la majuscule était déjà à l'écran (`capitalize`), elle est maintenant dans le texte |

Le détail du prix de départ, lui, est identique au caractère.

**Remesurée après les correctifs de la revue** (§10.10) : **7 109 écarts =
les 7 001 ci-dessus, et 108 de plus, tous le même** — le texte du bandeau
« sans textes », présent dans le gabarit et **caché** (`hidden`) dès que les
dictionnaires répondent ; l'outil lit le texte du document, caché compris. La
place du « € » après la saisie et le mois des tuiles (« déc. 26 ») sont
identiques en français.

### 10.7 Preuves

- `tests/prix-i18n.test.js` (nouveau, 12 tests), sur ~150 états de la page
  montée :
  - **aucun texte en dur** : rendue avec un moteur qui affiche chaque clé
    `[clé]` **avec ses variables**, la page ne montre que des clés, des données
    (mots d'aucune langue, relevés **un par un** dans le fichier des
    scénarios), et ce qu'Intl écrit. Ce que le moteur écrit est **marqué à la
    source** (`motif`, `nomSegment`, `refus` rendent une marque sans lettre) :
    un même texte écrit en dur dans la page reste visible (revue, constat 2) ;
  - **en anglais**, aucun caractère accentué ni aucune clé brute hors des
    données et du moteur ;
  - **en espagnol**, aucun morceau de phrase française du dictionnaire ;
  - chaque clé employée existe dans les trois langues, chaque clé `yp.*` sert ;
  - mêmes variables, même gras, pluriels cohérents dans les trois langues ;
  - **données piégées** (HTML dans les données du moteur, les messages du
    serveur, les séjours) : aucune ne devient un élément ;
  - le gabarit garde, au caractère, la valeur française de sa clé ; et sans
    dictionnaires, il garde son français et l'écran travaille ;
  - **sans dictionnaires, aucun prix ne peut être modifié** : bandeau visible,
    et chaque geste d'écriture essayé par l'interface — désactiver, activer
    (au clic et par `?activer=1`), la fenêtre, la grille (fixer, remettre au
    calcul), le ✎ et son retrait — n'ouvre rien, ne demande rien, et n'envoie
    rien au serveur ;
  - les accords du français, les dates, ordinaux et jours dans chaque langue,
    le titre du mois espagnol à une seule majuscule.
- Les garde-fous qui lisaient des phrases dans la source lisent la **source
  traduite** (`tests/outils/source-traduite.js`) : `prix-hote`,
  `prix-hote-survie`, `nuits-du-moteur`, `pilote-fenetre`, `pilote-tarifaire`,
  `v2-marche-aucune-ecriture-calendrier` ; `yf-bien-demande` injecte `t` et
  `ech` dans son banc ; `pages-v5-prix` attend maintenant la page en anglais.

### 10.8 Mobile

Aucune règle de mise en page touchée. Les textes anglais et espagnols sont de
longueur voisine ; le bloc 640 px se regarde à la recette.

### 10.9 Mesures

Recette du **20 décembre 2026**, avec Thierry, dans son Chrome, même compte
sur les deux environnements. AVANT = production (`www.hotesmart.com`, page du
lot 3a, `main`), logement « Cœur de vie 23 ». APRÈS = staging (`f7116a5f`,
branche à `27c9160b`), logement « Recette — Création V5 ». Deuxième
chargement de chaque page (cache navigateur chaud), mesuré par l'API
Performance du navigateur, 7 s après la navigation, en français.

| | AVANT (prod) | APRÈS (staging) |
|---|---|---|
| appels `/api` | 4 : `yield-pilote`, `yield-evenements`, `marche-comparables`, `yield-prix` | 4 : les mêmes |
| requêtes Supabase du navigateur | 2 : `onboarding_state`, `properties` | 2 : les mêmes |
| ressources | 40 | 41 |
| octets transférés | 185 910 | 151 275 |
| corps des ressources du site (hors Supabase) | 1 034 793 | 886 780 |
| dont la page | 139 651 | 140 086 (+435) |
| dont `fr.json` | 233 552 (transféré : 0) | 261 909 (transféré : 0) |

**Ce que disent ces chiffres.**
- **Les appels et les lectures ne changent pas** : mêmes quatre endpoints,
  mêmes deux requêtes Supabase (aucun fichier `api/` dans le lot).
- **Les fichiers chargés sont les mêmes.** L'écart d'une ressource n'est pas
  du lot : selon le passage, le navigateur relit ou non une police, un second
  `logo.svg` ou le jeton de session (`auth/v1/token`). Un premier chargement
  de la prod, relevé ensuite, donnait 41 ressources.
- **Ce que le lot ajoute** : 28 357 octets à `fr.json` (servi depuis le cache,
  0 transféré) et 435 octets à la page. Les autres écarts de corps viennent
  des autres lots déjà sur staging et des données des logements, différentes
  d'un environnement à l'autre.
- **La fin du dernier appel** (prod 2 480 ms, staging 1 641 ms) **n'est pas
  comparable** : les données diffèrent d'un environnement à l'autre.

**Les trois langues, vues à l'écran** (staging, Thierry a autorisé le
changement de langue dans son navigateur, puis le retour au français) :
- logements « Recette — Loft Pilotable » (pilote désactivé, grille, N-1) et
  « Recette — Studio Centre » (pilote activé, fenêtre de 120 jours) ;
- relus en français, en anglais et en espagnol : titre de l'onglet, titre,
  onglets YieldFlow, état du pilote, mois (« Décembre 2026 »,
  « December 2026 », « Diciembre de 2026 »), CA et N-1, tuiles (« déc. 26 »,
  « DEC ’26 », « DIC 26 »), grille, en-têtes du tableau, regroupements des
  jours, détail d'une nuit, bloc du pilote et sa fenêtre, confirmation
  d'activation (avec « 20 nuits ont déjà un prix au calendrier » et
  « 1 nuit garde votre prix YieldFlow »), confirmation de désactivation,
  saisie de la grille (« Base : fixer à [champ] € », « Base: set to €[champ] »,
  « Base: fijar en [champ] € ») ;
- chaque panneau refermé par **Annuler** : aucune écriture (aucun appel à
  `yield-grille` ni au calendrier) ;
- restent en français, comme prévu, les seuls textes du moteur (« Hors
  vacances », « Vacances de Noël », « Réveillon », « Déjà vendue — … ») :
  lot 3c (§10.1) ;
- **non vu à l'écran** : le ✎ d'une nuit. Sur staging, aucune nuit n'est
  ouverte à la vente (pas de cron), donc aucun ✎ de nuit n'est rendu. Les
  tests le couvrent (`tests/prix-i18n.test.js`, scénarios « main de
  l'hôte ») ;
- **non vu à l'écran non plus** : le bandeau « sans textes ». Il faudrait
  couper les dictionnaires. Couvert par le test « sans dictionnaires, aucun
  prix ne peut être modifié ».

Thierry, à l'écran : **conforme**.

### 10.10 Revue (20 décembre 2026)

Une revue par un agent distinct, sur l'arbre `/home/claude/hotesmart-prix-i18n`,
branche `pages-v5-prix-i18n`, plage
`0ab4c3ad5e2ead7541c4fa593910af728f79d257..595b2df75d90c5fad683d735b823647528e28038`.
Chaque fichier cité est dans le diff de la plage. **Aucun constat de
sécurité** : les correctifs se font sans nouvelle revue (CLAUDE.md, « une
review par commit »).

#### 10.10.1 Ce qui a été corrigé

| constat | correctif | test |
|---|---|---|
| 1 — sans dictionnaires, avertissements en clés et écritures possibles | **décision de Thierry (20 décembre) : bloquer les modifications.** Bandeau `#yp-sans-textes` en français dans le gabarit ; garde `ecritureRefusee()` à l'ouverture de chacun des dix gestes, et avant l'écriture du ✎ | « sans dictionnaires, aucun prix ne peut être modifié » — rouge contre `595b2df7` |
| 2 — listes blanches trop larges | le moteur est **marqué à la source** dans les rendus jugés (plus de retrait par sous-chaîne) ; les données sont relevées **une par une** (plus « tout mot en Q ») ; les marques ne sont plus ôtées sous crochets | mutations : « Pas de comparable », « Quotidien » et « YieldFlow » écrits en dur à côté de « Tout le calcul » — chacune rougit le test |
| 3 — « Dec 26 » se lit 26 décembre | la forme du mois des tuiles vit dans la traduction, `yp.radar_mois` : « déc. 26 », « Dec ’26 », « dic 26 » | — |
| 4 — seul `en.json` injoignable | **hors champ** (module partagé), dit au §10.3, **dette 208** ; les écritures sont bloquées dans ce cas aussi | — |
| 5 — « € » après la saisie en anglais | `yp.champ_euros` : « {champ} € », « €{champ} » — le champ est du HTML construit par la page, ses valeurs échappées | — |
| 6 — type de fenêtre inconnu | **gardé** : le serveur refuse tout autre type (`fenetre_type_inconnu`), aucun effet mesurable | — |

Rapport archivé tel quel :
`/home/claude/revues/revue-pages-v5-prix-i18n-595b2df7.md`.

#### 10.10.2 Le rapport, tel quel

Revue terminée, lecture seule (l'arbre est intact, `git status` ne montre que `node_modules`). J'ai trouvé 2 défauts et 4 points mineurs, aucun de sécurité. La parité du français est reproduite à l'identique et la suite complète est à zéro rouge.

**Arbre lu :** `/home/claude/hotesmart-prix-i18n`, branche `pages-v5-prix-i18n`, HEAD `595b2df75d90c5fad683d735b823647528e28038`.
**Plage :** `0ab4c3ad5e2ead7541c4fa593910af728f79d257..595b2df75d90c5fad683d735b823647528e28038`

**Fichiers du diff :**
- apps/yield/prix.html
- docs/specs/spec-pages-v5-prix.md
- shared/i18n/en.json, es.json, fr.json
- shared/prix-depart-jours.js
- tests/nuits-du-moteur.test.js, tests/outils/prix-parite.js, tests/outils/prix-scenarios.js
- tests/pages-v5-prix.test.js, tests/pilote-fenetre.test.js, tests/pilote-tarifaire.test.js
- tests/prix-hote-survie.test.js, tests/prix-hote.test.js, tests/prix-i18n.test.js
- tests/titres-de-mois.test.js, tests/v2-marche-aucune-ecriture-calendrier.test.js, tests/yf-bien-demande.test.js

Mes essais sont dans `/tmp/rv-prix/` : extraction de main et de la branche par `git archive`, copie modifiée pour les essais par mutation, scripts dans `essais/`.

## Constats

**1. apps/yield/prix.html:748-749 (et toutes les écritures) — DÉFAUT**
- **Ce qui casse :** quand les dictionnaires sont injoignables, les avertissements d'écriture s'affichent en clés brutes, et l'écriture part quand même.
- **Mesuré sur la branche :** le panneau d'activation affiche seulement `yp.act_avertiryp.compte_nyp.act_prix_hoteyp.act_jusquou…yp.activeryp.annuleryp.act_regle`. Le clic sur « yp.activer » envoie bien `POST /api/yield-pilote`.
- **Mesuré sur main `0ab4c3ad`, même scénario :** le panneau affichait « L’IA de prédiction des prix va modifier vos tarifs… 5 nuits ont déjà un prix au calendrier… YieldFlow va les remplacer… ».
- **Pourquoi c'est un défaut :** c'est un recul du filet du lot 3a (constat 7), sur un écran qui écrit des prix. La spec §10.3 l'accepte « comme Prestataires ». Ce choix est à faire confirmer par Thierry.
- **Pistes :** quand `traductions === false`, désactiver les boutons d'écriture, ou afficher un bandeau.

**2. tests/prix-i18n.test.js:42-57 — DÉFAUT (test)**
- **Ce qui casse :** les listes blanches peuvent masquer du vrai texte en dur.
  - `MOTEUR` retire 172 textes du moteur par sous-chaîne exacte, par exemple « Pas de comparable », « Pont », « Prime retirée ».
  - `DONNEE` retire tout mot qui commence par `Q`, ainsi que « YieldFlow ».
- **Mesuré, sur une copie de la branche dans /tmp :**
  - le tiret de prix.html:1903 remplacé en dur par « Pas de comparable » ;
  - le mot « Quotidien » ajouté en dur après « Tout le calcul » ;
  - résultat : `# pass 11 / # fail 0`.
- **Conséquence :** « LE TEST QUI COMPTE : aucun texte en dur » ne tient pas ce que dit son nom.
- **Piste :** un marqueur de donnée qui ne soit pas une lettre, et retirer le texte du moteur seulement là où le moteur écrit, par égalité de champ.

**3. apps/yield/prix.html:1293 — MINEUR**
- En anglais, les tuiles du radar se lisent comme des dates : « Dec 26 », « Jan 27 » font penser au 26 décembre et au 27 janvier.
- Mesuré avec Intl en anglais : `Jan 26 | May 26 | … | Dec 26`. Le français (« déc. 26 ») et l'espagnol (« dic 26 ») ne changent pas.

**4. apps/yield/prix.html:748-749 — MINEUR**
- **Ce qui casse :** si seul `en.json` est injoignable, `I18n.init` lève une erreur après avoir chargé `fr.json`. `I18n.lang` reste alors à `en`, et `t()` rend le français du repli.
- **Mesuré :** la ligne affiche « s’ouvrira le Mar 1, 2027 », le titre affiche « December 2026 », et la coquille n'est pas montée. Le texte est en français mais les dates et les nombres sont en anglais.

**5. apps/yield/prix.html:1552 et 2137 — MINEUR**
- Le « € » est écrit en dur après le champ de saisie (`…> €`). En anglais, l'usage est de le mettre avant le montant. C'est de la typographie, pas un mot.

**6. apps/yield/prix.html:989-993 (`champsFenetre`) — MINEUR, aucun effet mesurable**
- C'est la seule modification de logique que j'ai trouvée.
- Pour un type de fenêtre autre que « jours » ou « mois » :
  - avant, aucune option n'était `selected`, donc `fenetreModifiee()` valait vrai ;
  - après, « jours » est sélectionné.
- Ce cas ne peut pas se produire : le serveur refuse tout autre type (`lib/pilote-tarifaire.js:226`, `fenetre_type_inconnu`).
- Au passage, `value` est maintenant échappé, ce qui est un gain.

## Points sans constat

**1. Le fond**
- Mesuré par diff des deux modules : appels `fetch`, `apiClient`, `method`, `body`, `qs`, `confirme`, `prix_hote: true`, jetons, `enVol` et ids DOM sont identiques. Seul `id="${prefixe}-…"` change d'écriture et rend les mêmes ids. `enteteCompte` apparaît 11 fois sur les deux versions.
- `data-niveau` envoie toujours le nom du moteur. `nomNiveau` ne sert qu'à l'affichage.
- La garde de langue est vérifiée : le `confirm` est demandé, l'annulation garde la saisie et ne recharge pas la page.
- `prix-depart-jours.js` sans `L` ni `t` : `tests/prix-depart-jours.test.js` est inchangé et vert, et `prix.html` est le seul appelant.
- Changement de balises : `<strong>` devient `<b>` à 6 endroits. Aucune règle CSS ne vise `strong` dans la page.

**2. L'échappement**
- Les 5 `brut()` portent tous du HTML déjà construit par `ech`, `th` ou `ordinal`.
- Une sonde de données piégées plus large que le test du lot (valeur de fenêtre, bilan, radar, nom de niveau inconnu, rang, segment, canal, statut, délai, message de refus de la grille), en fr, en et es : 0 élément injecté.

**3. Les traductions**
- Aucune `{var}` à l'intérieur d'un cas de pluriel, toutes les accolades sont équilibrées, le cas `other` est partout, et chaque clé a les mêmes variables et le même gras dans les trois langues (vérifié par script).
- `tests/i18n-parametres.test.js` passe, mais il ne lit ni les 28 appels `th(` ni les 19 clés choisies par ternaire. Je l'ai donc remplacé par un enrobage d'`I18n.t` sur les 153 photos × 3 langues : aucune variable manquante, aucune accolade restante.
- Je n'ai trouvé aucun contresens sur l'activation, le retrait de la fenêtre, la grille ou le ✎.
- Aucun texte français en dur : les seuls accents restants dans le code sont les noms de niveau du moteur (`NUMERO`, `CLASSES`).

**4. La parité du français**
- Reproduite à l'identique : 153 photos, 2 344 280 caractères, 7 001 écarts.
- Les 55 écarts distincts tombent tous dans les cinq catégories du §10.6, avec les mêmes comptes que la spec : 4 687 / 1 050 / 846 / 312 / 106.

**5. Les dates et les nombres**
- Les jours ISO sont lus en UTC à midi.
- « 1er » n'est ajouté qu'en français.
- `formatRange` et `formatRangeToParts` sont dans un `try` avec repli.
- Le signe « ≃ » ne peut pas apparaître, car le plafond est strictement supérieur au prix (`lib/yield/suggestion.js:294`, `grille-hote.js:93`).
- Les signes sont conformes : « +0 € » sur les tuiles, « 0 € » dans le prix de départ, « - » en U+002D.
- Les ordinaux sont corrects : 1re, 3rd, 3ª.

**6. Les tests**
- Contre-épreuve sur la page de main : 8 rouges sur 11. Les 3 verts sont le test 5 (statique), le 6 (données piégées) et le 8 (sans dictionnaires), qui sont de la non-régression.
- Si on retire la garde `if (traductions)`, le test 8 rougit.
- Avec l'horloge décalée à J+17, J+45 et J+200 : 11 sur 11.
- Suite complète : 11 620 tests, 0 rouge.

**7. La sécurité**
- Le lot n'ajoute aucune écriture, aucun endpoint, aucune garde contournée, et ne touche ni `api/` ni `lib/`.

Constats de sécurité : 0

## 11. Lot 3c : ce que le moteur écrit, dans la langue de l'hôte

Branche `yieldflow-moteur-i18n`, partie de `main` `5fd45f79`. Fil logements.

### 11.1 Les décisions de Thierry (20 décembre 2026)

1. **Traduire les textes du moteur** qui s'affichent dans les écrans : motifs
   (`shared/yield-motifs.js`), noms des fériés (`shared/yield-libelles-feries.js`),
   raisons du prix de départ (`shared/prix-depart-jours.js`). « Fait le » :
   les trois modules disponibles maintenant ; `yield-niveau-periode` plus tard,
   quand le lot intégration du fil YieldFlow l'aura créé.
2. **« Oui, avec les noms »** : les noms que le moteur envoie (vacances, dates
   commerciales, fériés, ponts, week-ends prolongés) sont traduits aussi.
3. **« Oui, comme Événements »** : en français, la Prédiction de prix écrit les
   noms comme Événements (« Pont de l’Ascension », « Week-end de Pâques »),
   plus les noms bruts (« pont Ascension », « week-end prolongé (Lundi de
   Pâques) »).
4. **« Oui, aligner aussi »** : même alignement sur Tarification dynamique.
5. **« Oui, corrige dans ce lot »** (revue, constat 2) : « Attention : cette
   nuit-là était … » écrit le nom seul d'un événement de l'hôte ou d'une date
   commerciale (« Festival jazz », « Saint-Valentin »), plus le code brut
   (« evenement — Festival jazz », « commercial — Saint valentin »).

### 11.2 Ce qui change

- **Le français des modules reste la SOURCE.** Chaque fonction accepte un `t`
  facultatif ; sans lui, le rendu d'avant au caractère. Une clé absente d'un
  dictionnaire retombe sur le français, jamais sur la clé. `fr.json` porte la
  copie exacte, tenue par `tests/yield-moteur-i18n.test.js`.
- **273 clés par langue** : `ymt`/`ymq` (titre, explication des motifs et des
  drapeaux d'écran), `ymnt`/`ymnq` (niveaux de référence), `ymr` (refus),
  `yms` (segments), `ym.*` (repli), `ymf`/`ymfa` (fériés : nom, forme
  après « Week-end »/« Pont », compositions), `ymv`/`ymvc` (vacances : nom
  entier, nom court), `ymc` (dates commerciales), `yp.dr_*`/`yp.dm_*`
  (raisons et motifs du prix de départ).
- **Nouveau module `shared/yield-noms-moteur.js`** : `nomDuMoteur({ segment,
  nom }, t)` écrit un nom posé par le moteur (`libelle` d'une nuit, `nom`
  d'une entrée du calendrier) selon son segment. Un événement de l'hôte
  (`evenement:…`) garde le nom tapé ; un nom inconnu reste tel quel.
- **Prix de départ** : `composerJours` garde ses phrases françaises
  (`raisons`) et y ajoute les mêmes en données (`raisons_l`, `motif_cle`) ;
  `detailDepart` les écrit dans la langue de l'écran. Le module reste sans
  `import` (trois bancs de test le chargent tel quel) : le nom d'un événement
  lui vient de la page (`L.nomEvenement`).
- **Prédiction de prix** : motifs, segments, refus et noms par le
  dictionnaire ; en-tête de groupe et infobulle du pont par `nomDuMoteur`.
- **Tarification dynamique** : motifs, drapeaux, niveau de référence, refus,
  segments et la colonne des périodes, idem.
- **Ce qui fait bouger vos prix** : les motifs s'affichent dans les trois
  langues (avant : en français seulement, rien ailleurs) ; hors du français,
  les noms passent par la même table via le dictionnaire. **En français,
  rien ne bouge** : la table seule, sans dictionnaire, comme avant.

### 11.3 Hors champ, et dit

- **Les phrases écrites par le SERVEUR restent en français** : résumés et
  détails des couches, résumés des preuves (`p.resume`), position empruntée,
  message et motif du prix de départ venus de l'API (« données
  insuffisantes »), messages d'erreur (`d.error`, `d.raison`, `d.message`),
  avertissements du marché (`a.phrase`). **Dette 210** (numéro donné par le
  chef de file, registre `docs/kb/dettes-v1.md`).
- **`shared/yield-niveau-periode.js`** : absent de `main`, il viendra avec le
  lot intégration du fil YieldFlow ; sa traduction suivra (décision 1).

### 11.4 Inventaire

Tout est conservé. Changent seulement, en français : les noms des ponts,
fériés et week-ends prolongés sur la Prédiction de prix et Tarification
dynamique (décisions 3 et 4), et le nom d'un événement de l'hôte ou d'une
date commerciale dans « Attention : cette nuit-là était … » (décision 5).
Les noms courts des vacances gardent au caractère l'écriture d'avant de
`nomSegment` (« Pont de l'ascension », « Début des vacances d'été »).

### 11.5 Case performance

1. Un écran = un endpoint : **sans objet**, aucun appel réseau ajouté.
2. à 4. et 6. : sans objet (aucun endpoint, aucun cache, aucune lecture).
5. Fichiers statiques, `main` `5fd45f79` → la branche (octets ; gzip -9) :

   | | avant | après | écart | gzip avant → après |
   |---|---|---|---|---|
   | `fr.json` | 265 656 | 292 516 | +26 860 | 71 172 → 77 834 (+6 662) |
   | `en.json` | 246 971 | 271 912 | +24 941 | 67 872 → 74 201 (+6 329) |
   | `es.json` | 261 607 | 287 785 | +26 178 | 71 053 → 77 647 (+6 594) |
   | `yield-noms-moteur.js` (nouveau) | — | 5 968 | +5 968 | — → 2 486 |
   | `yield-motifs.js` | 28 552 | 32 474 | +3 922 | 8 955 → 10 314 |
   | `yield-libelles-feries.js` | 5 539 | 8 149 | +2 610 | 2 484 → 3 473 |
   | `prix-depart-jours.js` | 11 837 | 15 625 | +3 788 | 4 813 → 6 054 |
   | `yield-evenements-rendu.js` | 99 837 | 100 614 | +777 | 30 234 → 30 646 |
   | `prix.html` | 140 854 | 141 394 | +540 | 43 370 → 43 584 |
   | `index.html` | 64 549 | 64 671 | +122 | 19 927 → 19 966 |
   | `evenements.html` | 71 172 | 71 266 | +94 | 20 964 → 21 015 |

   (Mesuré après les correctifs de la revue, §11.10.)

   **Deux modules de plus** sur la Prédiction de prix et Tarification
   dynamique (`yield-noms-moteur.js` et `yield-libelles-feries.js`, qu'elles
   ne chargeaient pas : 2,5 + 3,5 Ko compressés, un niveau d'import de plus),
   **un de plus** sur Événements (`yield-noms-moteur.js`). Servis comme les
   autres modules `shared/` (revue, constat 6).
7. Budget : `tests/budget-ecran.test.js` inchangé (mêmes appels d'API).
8. Mesure AVANT / APRÈS : à la recette, production contre staging.

### 11.6 La parité du français

Mesurée sur les 153 photos des scénarios de la Prédiction de prix, arbre
`main` `5fd45f79` contre la branche (mêmes scénarios, qui portent désormais
des noms réels du moteur et un événement déclaré, donc la raison « majoré
de … » ; blancs réduits, l'espace insécable qu'`Intl` pose avant « € » n'est
pas un écart de texte) : **3 écarts distincts, tous voulus** (décision 3) —
« pont Ascension » → « Pont de l’Ascension » dans l'en-tête de groupe (105
photos), dans l'infobulle du jour de pont (105) et dans les raisons du prix
de départ (6). Les raisons du prix de départ, rendues en français par le
dictionnaire, sont au caractère les phrases d'avant (test dédié).

### 11.7 Preuves

- `tests/yield-moteur-i18n.test.js` (15 tests) : copie exacte du français,
  trois langues et mêmes variables, aucune clé orpheline, couverture des 11
  fériés du moteur, des 3 dates commerciales (`DATES` et `occurrences` du
  moteur) et des 7 noms de vacances officiels (marqueur « Début des Vacances
  d'Été » compris), segment d'événement et de date commerciale par son nom,
  rendu sans `t`, toutes les formes de raison du prix de départ (euros par
  `Intl`), repli français d'une clé de raison absente, noms du moteur dans les
  trois langues, et l'écran Événements monté en fr, en et es.
- `tests/prix-i18n.test.js` : le moteur n'est plus marqué ; le test des
  crochets juge aussi ses textes, et l'anglais et l'espagnol jugent le détail
  du prix de départ entier.
- `tests/integration-v5-lot-2.test.js` : Tarification dynamique montée dans
  les trois langues avec des noms réels du moteur.
- `tests/yf-ecran-evenements-page.test.js` : l'assertion « hors du français,
  la composition i18n » devient la traduction décidée.
- **Contre-épreuve** (arbre `main` extrait par `git archive`) : les 18 tests
  neufs ou changés du commit `661012d6` rougissent ; les tests montés rougissent pour leur cause
  (« fr : « Pont de l’Ascension » », « en : « Christmas holidays » » avec les
  dictionnaires de la branche et le code de `main`).
- Suite complète, après les correctifs de la revue : **11 807 / 11 807** à
  l'heure réelle ; **11 806 / 11 807** à J+60, le seul rouge étant §22.11
  (« le GET calcule les 8 cases depuis le CACHE seul », dette 124, connu).

### 11.8 Mobile

Sans objet : ces trois écrans n'ont pas de version mobile distincte.

### 11.9 Guide et repères

Sans objet : aucun élément d'écran ajouté, retiré ou renommé ; seuls des
textes changent de langue.

### 11.10 Revue (20 décembre 2026)

Agent distinct, arbre `/home/claude/hotesmart-moteur-i18n`, branche
`yieldflow-moteur-i18n`, plage `5fd45f79..661012d6` (SHA complets dans le
rapport). **Aucun constat de sécurité** ; un défaut, sept mineurs. Tous les
fichiers cités sont dans le diff du lot.

**Ce qui a été corrigé** (une revue, aucun constat de sécurité : pas de
seconde revue) :

1. **Défaut** — le marqueur « Début des Vacances d'Été » (production, dette 33)
   restait en français en anglais et en espagnol : ajouté à la table des
   vacances et aux trois dictionnaires ; le test le couvre.
2. **`nomSegment`** écrivait « evenement — … » et « commercial — … » :
   corrigé sur décision de Thierry (§11.1, décision 5) ; test dédié.
3. **Raisons du prix de départ** : une clé absente retombe sur la phrase
   française, plus sur la clé ; test dédié (dictionnaire anglais privé des
   clés `yp.dr_*`/`yp.dm_*`).
4. **Test des dates commerciales** : il lit `DATES` et `occurrences` du
   moteur, plus le fichier par expression régulière, et sa dernière assertion
   s'exécute.
5. **Preuve des raisons** : `euros` par `Intl` dans le test, blancs réduits ;
   les scénarios portent un événement déclaré, donc la raison « majoré » entre
   dans les 153 photos et dans la parité (§11.6).
6. **Case performance** : deux modules de plus sur la Prédiction de prix et
   Tarification dynamique, un sur Événements (§11.5).
7. **Traductions** : « spans a factor of two », « overstated », « está
   inflada ».

En passant, les noms courts des vacances reprennent au caractère l'écriture
d'avant de `nomSegment` (« Pont de l'ascension ») : la première version y
mettait une majuscule que personne n'avait décidée.

**Contre-épreuve** : contre le commit relu (`661012d6`, extrait par
`git archive`), les trois tests des constats 1, 2 et 3 rougissent, chacun pour
sa cause (« Début des Vacances d'Été → debut_des_vacances_d_ete »,
`nomSegment`, `yp.dr_saison` affichée brute).

#### Le rapport, tel quel

**Arbre lu :** `/home/claude/hotesmart-moteur-i18n`, branche `yieldflow-moteur-i18n`, HEAD `661012d661c1b9ce1370e9c3725388a3b711aebd`. Plage relue : `5fd45f79c3bb1e3982f5bd0ed76fd4ea334cb6a1..661012d661c1b9ce1370e9c3725388a3b711aebd` (un commit, 21 fichiers). Je n'ai modifié aucun fichier du dépôt ; mes essais sont dans `/tmp/rv-3c/`, hors du dépôt. Les fichiers `lib/` et `api/` ont été lus seulement pour comparer avec les formes réelles du moteur ; aucun constat ne porte sur eux.

Aucun constat de sécurité. Un défaut, sept points mineurs.

## Constats

1. **Défaut** — `shared/yield-noms-moteur.js:30` (table `VACANCES`)
   - **Ce qui se passe :** « Début des Vacances d'Été » n'est pas dans la table. C'est un marqueur d'un jour présent en production : la dernière période de `school_holidays` y est ce marqueur, au 3 juillet 2027 (dette 33). En anglais et en espagnol, ce nom reste en français sur les trois écrans : « Début des Vacances d'Été — your zone » sur la carte et la frise d'Événements, dans l'en-tête de groupe et les raisons de Prédiction de prix, et dans la colonne Période de Tarification dynamique.
   - **Reproduire :** appeler `nomDuMoteur({ segment: "vacances_zone_du_bien:début_des_vacances_d'été", nom: "Début des Vacances d'Été" }, tEn)`, qui rend le nom français. `nomEvenement({ type: 'vacances_zone', nom: "Début des Vacances d'Été" }, tEn, false)` rend « Début des Vacances d'Été — your zone ».
   - **Correction :**
     - ajouter `debut_des_vacances_d_ete` à `VACANCES` (c'est la clé que donnent `cleVacances` et `nomCourt` du moteur, qui ne retirent pas « Début des ») ;
     - ajouter `ymv.*` et `ymvc.*` dans les trois dictionnaires ;
     - ajouter ce nom à la liste `officiels` du test.

2. **Mineur, existait avant le lot** — `shared/yield-motifs.js:532`, visible à `apps/yield/prix.html:1800`
   - **Ce qui se passe :** `nomSegment` ne connaît pas le segment `evenement`. Si la nuit de l'an dernier était dans un événement de l'hôte, la page écrit « Careful: that night was **evenement — Festival jazz** ». Le code `evenement` apparaît brut, dans toutes les langues, français compris.
   - **Reproduire :** `nomSegment('evenement:festival_jazz', tEn)`.
   - **Correction :** ajouter une clé `yms.evenement` (et passer `commercial:` par `nomCommercial`), à faire trancher par Thierry puisque le français changerait.

3. **Mineur** — `shared/prix-depart-jours.js:173` et `:191-208`
   - **Ce qui se passe :** `raisonEcrite` et `MOTIFS_DEPART` appellent `L.t` directement, sans le garde-fou « clé absente → français » que les autres modules ont (`traduit`, décision 1). Avec le vrai `I18n.t`, le repli sur le dictionnaire français couvre le cas. Mais avec un `t` qui rend la clé, une clé `yp.dr_*` absente s'afficherait telle quelle.
   - **Correction :** même motif que `traduit`, avec en repli la phrase française correspondante de `raisons`.

4. **Mineur, test** — `tests/yield-moteur-i18n.test.js:87`
   - **Ce qui se passe :** `DC.occurrencesEntre` n'existe pas. Le module exporte `PREFIXE`, `DATES`, `cleSegment`, `samediLePlusProche`, `occurrences` et `datesCommerciales`. Donc `occ` vaut `null` et la dernière assertion ne s'exécute jamais.
   - **Correction :** utiliser `DC.DATES`, ou `DC.occurrences(...)`, à la place de l'expression régulière appliquée au fichier source.

5. **Mineur, preuve plus étroite que ce qu'annonce la spec** — `tests/yield-moteur-i18n.test.js:145` et spec §11.6
   - **Ce qui se passe :** l'égalité « au caractère » des raisons est prouvée avec un faux `euros: v => \`${v} €\``. Sur la vraie page, `L.euros` passe par Intl : « majoré de 27 € » porte désormais une espace insécable U+00A0 au lieu d'une espace simple. C'est invisible, et les écarts sont entiers, donc pas d'arrondi. Mais les 153 photos des scénarios n'ont aucun événement déclaré, donc la raison « majoré » n'y passe jamais.
   - **Correction :** le dire dans la spec, ou faire tourner le test avec un `euros` construit sur Intl.

6. **Mineur, case performance** — `docs/specs/spec-pages-v5-prix.md:789`
   - **Ce qui se passe :** la spec annonce « un module de plus sur les trois écrans ». Sur `prix.html` et `index.html`, il y en a deux : `yield-noms-moteur.js` importe `yield-libelles-feries.js`, que ces deux pages ne chargeaient pas sur `main` (vérifié). Cela fait environ 2,3 + 3,5 Ko compressés, et un niveau d'import de plus dans le graphe des modules. Sur Événements, c'est bien +1.
   - **Correction :** corriger les nombres dans la case.

7. **Mineur, traduction** — `shared/i18n/en.json` et `shared/i18n/es.json`
   - `en.json:3837` : « the range goes from one to double » est obscur (le français dit « du simple au double ») ; proposer « the range spans a factor of two ».
   - `en.json:3787` : « flattering » ; proposer « overstated ».
   - `es.json:3787` : « favorable de más » ; proposer « está inflada ».

## Points vérifiés sans constat

- **Sécurité :** tous les endroits où un texte traduit ou un nom entre dans le HTML l'échappent (`ech`, `esc`, ou `tHtml`, qui échappe aussi ses variables). Le texte venu du serveur reste échappé. Aucun chemin ne permet à une traduction ou à un nom de devenir un élément.
- **Le français d'Événements ne bouge pas :** écran capturé sur `main` (extrait par `git archive`) et sur la branche avec `banc-evenements`, écran normal et écran sans niveaux, 12 cartes et 20 nuits ouvertes : 155 252 octets, identiques au `cmp`.
- **Formes réelles du moteur, toutes reconnues** (14 cas passés dans `nomDuMoteur`) : `pont X`, `pont:pont_x`, les 11 fériés, `week-end prolongé (X)` (« é » précomposé vérifié à l'octet), les jointures « et », le suffixe « — votre zone / autre zone » de `nommer` (tiret cadratin vérifié), `vacances_*:<nomCourt>`, `commercial:*` et `evenement:*`. Un événement de l'hôte n'est jamais traduit. Tarification dynamique ne voit aucun segment `commercial` ni `evenement`.
- **Sans `t`, le rendu d'avant :** `motif` rend la même forme ; `t` contrôlé par `typeof`. Décisions 3 et 4 appliquées sur Prédiction de prix (en-tête, infobulle du pont, raisons) et Tarification dynamique (colonne Période).
- **`raisons_l` et `raisons` :** correspondance des effets juste ; source jamais nulle sur un jour calculé ; variables identiques en fr, en et es.
- **Traductions :** les 214 clés `ymt`/`ymq`/`ymnt`/`ymnq`/`ymr`/`yms` lues en entier, ainsi que `ymf`/`ymfa`/`ymv`/`ymvc`/`ymc`/`yp.dr_*`/`yp.dm_*`. Aucun contresens hors du point 7, aucune clé laissée identique au français, aucun tutoiement. Le rendu anglais monté d'Événements ne contient aucun mot accentué hors des données.
- **Phrases du serveur :** restent en français, comme décidé.
- **Tests :** les 5 fichiers touchés 104/104 ; 40 fichiers liés 748/748 ; `yield-moteur-i18n` à J+30 et J+200 13/13 ; `scripts/i18n-check.js` 3973 clés dans chacune des trois langues. Les bancs injectent les vraies fonctions. Le retrait du « moteur marqué » est compensé par le dictionnaire à crochets, qui couvre aussi les clés `ym*`.
- **Cache des dictionnaires :** version calculée au déploiement, rien à incrémenter à la main.
