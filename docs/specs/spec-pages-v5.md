# Passage des dernières pages en V5 — spec

Fil logements, ouverte le 13 décembre 2026. Branche `pages-v5-petites`
(worktree `/home/claude/hotesmart-pages-v5`), partie de main `44d6a75a`.

## 1. Décisions de Thierry (13 décembre 2026)

- **Priorité** au passage des pages en V5 et au menu V5 (« priorité au passage
  des pages a la v5 et nouveau menu »).
- **Les petites pages d'abord** (Réservation directe, Prestataires, Analyse
  GuestFlow), YieldFlow ensuite.
- **Le menu est le menu V5 actuel** (`shared/nav.js` : cinq onglets et le menu
  ≡), posé sur ces pages. Pas de refonte du menu lui-même.
- **La prédiction des prix n'est pas de ce chantier** : « ne fait pas la partie
  prédiction des prix, elle est traitée dans calendrier ». `apps/yield/prix.html`
  est donc hors périmètre.
- **Prestataires : portée telle quelle** (mêmes fonctions, habillage et menu V5).
  Hypothèse prise faute de réponse (question posée le 13 décembre, proposition
  recommandée) ; à confirmer par Thierry avant le lot qui la touche.
- **Analyse historique (GuestFlow) : EN ATTENTE.** Trois voies posées (la ranger
  dans la Base de connaissance en lisant le cœur ; la porter telle quelle,
  limitée à Beds24 ; la retirer). Pas de réponse : le lot qui la touche ne
  démarre pas sans elle.

## 2. Inventaire des pages à l'ancien menu (main `44d6a75a`)

Onze pages chargent encore `components/sidebar.js` (les anciennes pages
« Biens » sont des renvois déclaratifs de `vercel.json`) :

| groupe | pages | lot |
|---|---|---|
| Réservation directe | `apps/reservation-directe/index.html` | **1** |
| Ménages | `apps/menages/prestataires.html` (2 616 lignes) | 2 |
| GuestFlow | `apps/agent-ai/analyze.html` | 3 (en attente de Thierry) |
| YieldFlow | `apps/yield/index.html`, `marche.html`, `marche-temperature.html`, `marche-global.html`, `comparables.html` ; `evenements.html` (déjà V5, charge encore l'ancien menu) | plus tard |
| hors chantier | `apps/yield/prix.html` (décision de Thierry, §1) | — |

## 3. Lot 1 — Réservation directe

### 3.1 Ce qui change

La page garde son adresse (`/apps/reservation-directe`, celle du menu ≡) et
son unique source (`GET /api/booking-links`). Elle passe à la coquille V5 :
barre du haut et barre du bas de `shared/nav.js`, `shared/theme.css` et
`shared/ui.css`, textes en `shared/i18n/` (fr, en, es), aucun hexa, aucun
emoji. Le rendu et les gestes vivent dans `shared/reservation-directe-vue.js`,
testé dans un DOM ; la page ne fait que l'amorcer.

### 3.2 Inventaire (la forme ne supprime jamais le fond)

| fonction ou information | sort |
|---|---|
| Titre « Réservation directe », sous-titre « Vos liens de réservation, bien par bien » | conservés (sans l'emoji 🔗) |
| Page non délégable (`exigerCompteProprePage`, la vente reste sur le compte propre) | conservée |
| Par logement : nom, prix de base et devise par nuit (ou « aucun prix de base »), capacité | conservés |
| Pastille d'état : « ne peut pas vendre » / « N liens actifs » / « aucun lien actif » | conservée |
| Encadré du motif de blocage, CINQ motifs (`sans_lien_provider`, `multi_unites_non_supporte`, `sans_ecriture_crs`, `bien_inconnu`, `bien_archive`) avec leur phrase | conservés — le garde-fou « tout motif a sa phrase » est retargé sur les clés i18n |
| Conditions d'annulation : sélecteur (4 politiques) et aide (affichée avant le paiement, figée sur chaque réservation) | conservés |
| Liens : état actif / suspendu (logement archivé) / révoqué ; site (modifiable) ; coefficient en % (modifiable, 1 à 1000) ; adresse à coller | conservés |
| Gestes d'un lien : Copier, Aperçu, Révoquer (avec confirmation) ; sur un logement archivé, ni Copier ni Aperçu, Révoquer reste | conservés — garde-fou retargé sur le module |
| Créer un lien (site, coefficient, défaut 100 %), absent si le logement ne peut pas vendre, avec la phrase qui dit pourquoi (deux phrases : archivé / autre motif) | conservés |
| Aide du coefficient (110 % plus cher, 90 % moins cher, ne touche jamais vos tarifs) | conservée |
| Messages : « Adresse copiée », copie impossible, « Lien révoqué », « Lien créé », « Conditions enregistrées », « Modifié » ; avertissement après création sur un logement qui ne vend pas | conservés |
| Les cinq refus du serveur traduits (`coefficient_invalide`, `titulaire_uniquement`, `politique_invalide`, `lien_inconnu`, `bien_requis`) ; repli « Enregistrement impossible » | conservés |
| Après un échec : la liste est relue (l'écran ne reste jamais sur une valeur refusée) | conservé |
| Une modification de champ ne repeint pas la page (le focus et la saisie d'un autre logement restent) | conservé |
| Compte sans logement : phrase dédiée ; panne de lecture : phrase dédiée | conservés |
| Ancien menu latéral | **remplacé** par le menu V5 (aucun onglet du haut actif : la page vit dans le menu ≡) |
| Sous-entrée « Paiements » de l'ancien menu latéral (vers `/settings?onglet=connexions#stripe`) | **déplacée** : menu ≡ → Réglages → Connexions (relecture 1, constat 6) |
| Libellé d'un lien : aucune limite de saisie dans l'ancienne page, 120 caractères côté serveur | `maxlength="120"`, la borne du serveur (relecture 1, constat 4) |

Aucune fonction retirée.

**Trois retouches de texte, nommées pour qu'aucune ne passe pour un oubli :**
« bien par bien » devient « logement par logement » (le vocabulaire V5) ; la
phrase du motif `bien_archive` envoie réactiver « depuis Logements » et non plus
« depuis Mes biens », l'écran qui porte ce geste aujourd'hui (`/biens` redirige
vers `/logements`) ; un motif inconnu de l'écran affiche « Ce logement ne peut
pas vendre pour l'instant » au lieu du code technique — les cinq connus gardent
chacun leur phrase, dans les trois langues, et le garde-fou le vérifie pour
chaque motif que ses cas font sortir de `raisonNonVendable` (un motif neuf n'y
entre que si l'on ajoute son cas).

### 3.3 Case performance

1. **Un endpoint d'écran** : `GET /api/booking-links` (liste du compte), un
   seul appel au chargement (test de budget). Les gestes ne partent que sur un
   clic ou un changement.
2. **Donnée non urgente** : sans objet — des liens et des conditions de vente,
   pas d'agrégat.
3. **Cache navigateur** : aucun. Des liens de VENTE : un lien révoqué ne doit
   jamais réapparaître depuis une copie.
4. **`private, no-store` avant le premier refus** : ajouté en tête de
   `api/booking-links.js`, AVANT le 405 de méthode (dette 90). Aujourd'hui le
   405 part sans en-tête.
5. **Statiques** : sans objet au-delà de la règle commune (feuilles V5
   partagées).
6. **Lectures bornées** : la liste lit `properties` du compte et
   `booking_links` de ces logements, sans borne. Bornées, et une borne atteinte
   **refuse** (500 `indisponible`) plutôt que de tronquer en silence.
7. **Budget et `Server-Timing`** : `total;dur=…;desc="N requêtes"` sur la
   liste ; test du nombre d'appels au chargement.
8. **Mesure AVANT** (production, 13 décembre 2026, Resource Timing, compte de
   Thierry, 4 logements, 14 lignes de liens) : **9 appels** au chargement
   (2 `/api` — `membres` 441 octets, `booking-links` 1 603 octets — et
   7 lectures Supabase, celles de l'ancien menu), document 17 364 octets,
   chargement 1 435 ms, **dernier appel à 5 440 ms**, aucun `Server-Timing`.
   **APRÈS** : en recette.

### 3.4 Mobile

Une seule page pour les deux écrans. Au téléphone, le tableau des liens devient
une pile de cartes (état, site, coefficient, adresse, gestes), sans défilement
horizontal ; les gestes gardent 44 px de cible.

### 3.5 Sécurité

Aucune garde ne change : la page reste non délégable, le serveur reste la garde
réelle (`reglages` en lecture pour la liste, écriture et titulaire pour les
gestes). Le seul changement serveur est d'ordre (en-tête privé avant le 405),
de borne et de mesure.

### 3.6 Tests et contre-épreuve

- Suite complète à l'heure réelle (13 décembre 2026, avant relecture) : **10 942 tests, 1 rouge** — `tests/charges-page.test.js`, causé par la position de la section `rd-*` dans `shared/ui.css` (son test lit le DERNIER bloc mobile de la feuille) ; section déplacée avant la page Charges, 86/86.
- Balayage à **J+60** : **10 942 tests, 1 rouge**, le §22.11 connu (dette 124).
- Contre-épreuve sur `44d6a75a` : 3 tests de l'endpoint, les 2 garde-fous reciblés de `tests/moteur-reservation.test.js` et les 16 tests DOM rougissent ; la ligne du test de budget reste verte (règle 19, notée dans le test : les huit autres appels venaient de l'ancien menu, que ce test ne lit pas).

### 3.7 Relecture 1 (agent distinct, `44d6a75a..51495787`) — rapport intégral

Copie mot pour mot de `/home/claude/revues/pages-v5-lot1-relecture-1.md`. **Aucun constat de sécurité** : les six constats sont corrigés sans nouvelle relecture (règle « une review par commit »).

Arbre lu : `/home/claude/hotesmart-pages-v5`, branche `pages-v5-petites`, HEAD `514957875020020b64f240a9d16f8d2dc9ed9b82`, plage `44d6a75ae0c05050188bc79e0ca25341f1d44ab7..514957875020020b64f240a9d16f8d2dc9ed9b82`. Fichiers examinés, tous dans la plage : `api/booking-links.js`, `apps/reservation-directe/index.html` (avant et après), `shared/reservation-directe-vue.js`, `shared/ui.css`, `shared/i18n/fr.json`, `en.json`, `es.json`, `tests/booking-links-endpoint.test.js`, `tests/budget-ecran.test.js`, `tests/moteur-reservation.test.js`, `tests/reservation-directe-vue.test.js`, `docs/specs/spec-pages-v5.md`, `docs/kb/moteur-reservation.md`.
Lus seulement pour comprendre, aucun n'est cité dans un constat : `lib/compte-requetes.js`, `lib/require-permission.js`, `shared/i18n/i18n.modele.js`, `shared/nav.js`, `components/sidebar.js`, `shared/compte-courant.js`, `REVIEW.md`.

**Aucun constat de sécurité.**
- **Échappement :** tout ce qui vient du serveur ou d'une traduction passe par `esc`. Ça vaut pour le texte, les attributs `value` et `data-*`, l'adresse du lien et l'`aria-label`. `riche()` échappe avant de mettre le gras. Les messages et les erreurs passent par `textContent`.
- **Gardes inchangées :** le contrôle titulaire en écriture (`:184`) et la vérification par bien sont intacts.
- **En-tête privé :** `private, no-store` est posé en tête de `gerer`, avant OPTIONS, le 405 et le 400 « corps illisible ».
- **Le wrapper `compterRequetes` :** il ne change aucun statut ni aucun corps de réponse. La fonction rend désormais `undefined` au lieu de `res`, mais Vercel n'utilise pas cette valeur.
- **Les bornes :** chaque `throw` de borne est attrapé et finit en 500 `indisponible`, sur la liste comme sur la lecture d'un bien. Le constat 1 porte sur la valeur de la borne, pas sur ce chemin.

**Tests :** les 7 fichiers ciblés sont verts, ainsi que 46 fichiers qui touchent la page ou `ui.css` (1433 sur 1433). La suite complète n'a pas fini en moins de 10 minutes, je ne l'ai donc pas mesurée. `scripts/i18n-check.js` donne 2479 clés dans les trois langues.

#### Constats

**1. Défaut — `api/booking-links.js:79` (`LIENS_MAX = 5000`), lectures `:133` et `:284`, test `tests/booking-links-endpoint.test.js:49`, `:356-372`, KB `docs/kb/moteur-reservation.md:255`.**
- **Le problème :** PostgREST plafonne `.limit(5001)` à 1000 lignes, sans erreur. Le dépôt le sait déjà (même constat déjà relevé dans `spec-compte-de-charges.md`). Donc `l.length > 5000` n'arrive jamais : au-delà de 1000 liens, la liste est **tronquée en silence**. C'est exactement ce que le lot annonce empêcher (point 6, et la KB qui parle de « 5 000 liens »).
- **Pourquoi le test ne le voit pas :** le double de Supabase applique `limit` sans le plafond de 1000. Il est plus permissif que le vrai (`REVIEW.md` règle 22). Les deux tests de borne valident donc une garantie qui n'existe pas.
- **Scénario mesuré :** j'ai relancé le fichier de tests avec un double plafonné comme PostgREST (`Math.min(limite, 1000)`). Le test 22 (5001 liens) rend **200 au lieu de 500**, et le test 23 rend **1000 liens au lieu de 5000**.
- **Impact aujourd'hui :** aucun, le compte de Thierry a 14 liens.
- **Correction :**
  - `LIENS_MAX` à 999 au plus (ou 500, comme pour les logements), ou une lecture paginée par `range`.
  - Plafonner le double à 1000.
  - Remplacer 5000 par 999 dans le test « sous la borne ».
  - Corriger la KB.

**2. Mineur (visuel, mesuré) — `shared/ui.css:2418` et `apps/reservation-directe/index.html:48`.**
- **Le problème :** la classe `.rd-tete` sert à deux endroits, l'en-tête de la page et l'en-tête de chaque carte. La règle de la carte (`display:flex; justify-content:space-between`) s'applique donc aussi à l'en-tête de page.
- **Effet à l'ordinateur :** le titre et le sous-titre sont sur la même ligne, le sous-titre est poussé au bord droit. Mesuré dans Chrome headless : à 1280 px, le h1 est à x=81 et le sous-titre à x=842, à la même hauteur. Au-dessous de 900 px ils s'empilent correctement.
- **Correction :** donner un autre nom de classe à l'en-tête de page (par exemple `rd-entete`), ou écrire `.rd-bien .rd-tete`.

**3. Mineur (visuel, mesuré) — `shared/ui.css:2436` (première colonne à 170 px) et `:2422` (`white-space:nowrap`).**
- **Le problème :** la pastille « suspendu (logement archivé) » mesure 206 px en français, 218 en anglais et 247 en espagnol, dans une colonne de 170 px. Elle déborde sur le champ « Site » de la même ligne, pour chaque lien d'un logement archivé.
- **Au téléphone :** à 320 px en espagnol, la ligne déborde de 24 px.
- **Limite de la mesure :** police de repli, Plus Jakarta Sans n'étant pas téléchargeable depuis ici.
- **Correction :** colonne en `minmax(170px, max-content)`, ou autoriser le retour à la ligne de la pastille dans `.rd-lien__etat`.

**4. Mineur — `shared/reservation-directe-vue.js:74` et `:102`.**
- **Le problème :** `maxlength="80"` est nouveau. Le serveur accepte 120 caractères (`api/booking-links.js:217`, `:263`) et l'ancienne page n'avait aucune limite. Le changement n'est pas nommé dans l'inventaire §3.2.
- **Scénario :** un lien créé avec 100 caractères de libellé (ancienne page ou script de service). Le navigateur interdit d'y insérer un caractère tant que l'hôte n'en a pas effacé au moins 20.
- **Correction :** `maxlength="120"`, ou nommer la limite dans l'inventaire.

**5. Mineur (test) — `tests/reservation-directe-vue.test.js:18-22` et `:87`.**
- **Le problème :** le double de `t` n'exécute pas le pluriel ICU. Dans le test, la pastille rendue est littéralement `{n, plural, one {# lien actif} other {# liens actifs}}` (vérifié). L'assertion `/1 lien actif|lien actif/` trouve donc son texte dans le modèle lui-même (`REVIEW.md` règle 22, seconde moitié).
- **Conséquence :** une mutation qui passerait un mauvais compte resterait verte (compter les liens révoqués, ou oublier `{ n }`).
- **Correction :** utiliser la vraie fonction `plural`, affirmer exactement « 1 lien actif », et ajouter un cas avec 2 liens actifs et 1 révoqué qui doit donner « 2 liens actifs ».

**6. Mineur (inventaire) — `docs/specs/spec-pages-v5.md:68`.**
- **Le problème :** l'ancien menu latéral de cette page avait une sous-entrée « Paiements » (vers `/settings?onglet=connexions#stripe`). La ligne d'inventaire « Ancien menu latéral remplacé » ne la nomme pas.
- **Ce qui reste :** aucune fonction n'est perdue. On y accède par le menu ≡ → Réglages → Connexions.
- **Correction :** une ligne dans l'inventaire : « déplacée : Réglages → Connexions ».

#### Vérifié sans constat
- **Régressions :** l'inventaire de l'ancienne page est complet. Les phrases françaises sont identiques, à part les trois retouches annoncées. Les gestes, la confirmation, la relecture après un refus et le fait qu'une modification de champ ne repeigne pas la page sont conservés. L'en-tête `X-Compte` est maintenant envoyé, sans effet puisque la page reste sur le compte propre.
- **Mobile :** à 320 et 375 px, la grille en cartes tient sans défilement horizontal (hors constat 3), et toutes les cibles font 44 px.
- **Échappement :** il est correct partout, mais aucun test ne rend une donnée hostile. Je ne le compte pas comme constat, puisqu'il n'y a pas de défaut derrière.

#### Suites données

1. `LIENS_MAX` à 999 (borne + 1 = 1000, le plafond PostgREST) ; le double plafonne `limit` à 1000 comme le vrai ; tests à 1500 liens (refus) et 999 (passe), plus la lecture des liens d'UN bien ; KB corrigée.
2. En-tête de page en `.rd-entete`.
3. La pastille d'état passe à la ligne dans sa colonne (`white-space: normal`).
4. `maxlength="120"`, la borne du serveur ; nommé dans l'inventaire.
5. Le test exécute le vrai pluriel ; « 1 lien actif » exact, et un cas 2 actifs + 1 révoqué → « 2 liens actifs ». Mutation « compter tous les liens » : le test rougit.
6. Sous-entrée « Paiements » nommée dans l'inventaire (déplacée vers Réglages → Connexions).

### 3.8 Recette staging (13 décembre 2026, avec Thierry)

Staging `fb3c88f5` (contient `9ac77e1a`). Gestes faits sur go de Thierry, sur le seul logement « Recette — Création V5 ».

**Lecture seule — conforme.** Menu V5, aucun onglet actif, ancien menu absent ; 8 logements, motifs en clair (« Ce logement n'est pas encore géré par Channex… »), « aucun prix de base » dit quand il manque, création proposée seulement sur les logements qui peuvent vendre, liens révoqués grisés et sans gestes.

**Gestes — tous conformes :**
- Créer « Recette V5 » à 105 % : « Lien créé. », lien actif avec Copier, Aperçu et Révoquer, pastille « 1 lien actif ».
- Prix à 110 % : « Modifié. », sans repeindre la page (une saisie témoin dans le champ de création est restée intacte).
- Copier : « Adresse copiée. » (presse-papiers réel).
- Aperçu : ouvre l'adresse du lien ; la page publique répond 200.
- Conditions à « Remboursable jusqu'à J-14 » : « Conditions enregistrées. », relues identiques après rechargement, puis remises à « Non remboursable ».
- Révoquer, confirmation refusée : aucun appel ne part, le lien reste actif. Confirmation acceptée : « Lien révoqué. », état « révoqué », champs grisés, plus de gestes, pastille « aucun lien actif » ; l'API publique répond **404 `lien_inconnu`** pour ce jeton.
- La fenêtre de confirmation a été simulée dans la page (une vraie boîte de dialogue bloque le pilotage de Chrome) ; son texte est bien celui de la clé `directe.confirmer_revoquer`.

**Mesure APRÈS (point 8), staging, compte de recette à 8 logements :**

| | AVANT (prod, 13/12) | APRÈS, premier chargement | APRÈS, rechargement |
|---|---|---|---|
| Appels | 9 (2 `/api` + 7 Supabase) | 4 (session, `membres`, `onboarding_state`, `booking-links`) | 2 (`onboarding_state`, `booking-links`) |
| Document | 17 364 o | 6 558 o | 6 558 o |
| `load` | 1 435 ms | 1 074 ms | 194 ms |
| Écran complet (fin du dernier appel) | 5 440 ms | 3 757 ms (session rafraîchie + fonctions froides) | **1 036 ms** |
| `booking-links` | 1 603 o, sans Server-Timing | 1 126 o | 450 ms, **5 requêtes** |

Les deux mesures ne sont pas prises au même endroit (prod contre staging, comptes différents) : la mesure APRÈS en production se fera après le go. Les appels qui restent hors de l'écran (`membres`, `onboarding_state`) sont ceux du socle V5, communs à toutes les pages.

**Reste à voir :** le téléphone. Thierry n'a pas pu regarder ce soir, et la fenêtre de Chrome n'a pas pu être réduite d'ici. La relecture 1 a mesuré l'affichage en cartes à 320 et 375 px (Chrome headless) : pas de défilement horizontal, cibles à 44 px.
