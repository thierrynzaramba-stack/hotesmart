# Spec — Réglages V5 : la page à rubriques et le menu ≡ définitif

Statut : **questions tranchées le 8 décembre 2026 ; case performance à mesurer**. Fil logements.
Branche `reglages-v5`, partie de `main` `c95b146e`.
Maquette validée : https://claude.ai/artifact/L7AGZ13oqBeDh53uaRLm6m (ordinateur,
téléphone, menu ≡).

Règle du dépôt appliquée : **la forme ne supprime jamais le fond**. Chaque
fonction des pages remplacées est conservée, déplacée ou retirée AVEC raison
(§3). Rien n'est codé tant que les questions du §6 sont ouvertes.

## 1. Décisions de Thierry

- **D1 (7 déc. 2026)** : option 1, vue sur maquette et validée (« c'est ok »).
  La page Réglages passe au socle V5 avec **son propre menu de rubriques** (à
  gauche sur ordinateur ; liste puis rubrique en plein écran sur téléphone), et
  le **menu ≡ perd sa section « Outils » provisoire**.
- **D2 (7 déc. 2026)** : YieldFlow est désormais un bouton de la page
  Calendrier, **on le laisse ici**. Il n'entre pas dans Réglages et sort du
  menu ≡.
- **D3 (7 déc. 2026)** : ce qui va dans Réglages, c'est **la configuration
  générale du compte** (« et le reste bien sûr » : compte, équipe,
  notifications, abonnement) **et les services branchés par une simple clé et
  très peu de paramètres**.

Conséquence de D3, appliquée dans l'inventaire : un **outil de travail** (générer
un code d'accès à la main, envoyer un SMS à la main) n'est pas un réglage, même
s'il vit aujourd'hui à côté d'une clé. Où il va est une question (§6).

## 2. Lectures faites

`CLAUDE.md` ; `docs/specs/spec-refonte-ui-v5.md` §3 et §7 (menu ≡ : Réglages
« compte, équipe, facturation », Avis, Aide, Déconnexion) ; `shared/nav.js`
(`renderMenu`, section Outils) ; l'appel de menu de `pages/aujourdhui.html` et
des six autres pages V5 (liste « Outils » recopiée sept fois) ;
`pages/settings.html` ; `pages/compte.html` ; `pages/abonnement.html` ;
`pages/connexions.html` ; `apps/serrures/index.html` ; `apps/sms/index.html` ;
`apps/reservation-directe/paiements.html` (clé Stripe restreinte).

## 3. Inventaire — conservé, déplacé, retiré (avec raison)

### 3.1 Le menu ≡

| Élément aujourd'hui | Sort | Où, et pourquoi |
|---|---|---|
| Sélecteur de compte | conservé | en tête du menu, inchangé. |
| Réglages (titulaire) | conservé | il mène à la nouvelle page. |
| Avis, Charges, Aide, langue, Déconnexion | conservés | inchangés (maquette, cadre « Menu ≡ »). |
| Outils › YieldFlow | **retiré du menu** | D2 : bouton de la page Calendrier. |
| Outils › Réservation directe | **déplacée : entrée propre du menu ≡** | Q4 (décision de Thierry) : elle garde une entrée à elle, titulaire seul comme aujourd'hui. |
| Outils › Serrures, SMS, Connexions, Abonnement | **déplacés** | rubriques de Réglages (D3). |
| La liste « Outils » recopiée dans sept pages | **retirée** | plus de section Outils ; `renderMenu` n'en reçoit plus. |

### 3.2 Rubriques de la page Réglages

| Rubrique | Ce qu'elle reprend | Source aujourd'hui |
|---|---|---|
| Mon compte | changer le mot de passe ; changer l'e-mail ; se déconnecter ; supprimer le compte (mot de passe + « SUPPRIMER ») | `pages/compte.html` |
| Équipe et droits | liste des profils ; Ajouter ; fenêtre d'un profil (identité, droits par domaine, logements) ; refus « réservé au titulaire » ; renvoi vers l'équipe ménage | `/settings`, onglet Équipe |
| Notifications | recevoir sur cet appareil ; m'envoyer un essai ; ne plus recevoir ; mes appareils ; « Quand vous prévenir » (14 événements) ; heures calmes | `/settings`, onglet Notifications |
| Abonnement | formule et état ; nombre de logements ; essai ; gérer le paiement (portail Stripe) ; mettre à jour la carte ; modules (GuestFlow, Ménages, Serrures, Caution CB) | `/abonnement` |
| Connexions | Beds24 (code d'invitation, renouveler le jeton) ; Brevo (clé, SMS on/off, expéditeur vérifié, où arrivent les réponses) ; Seam (clé, statut) ; Stripe des réservations directes (clé restreinte `rk_`, Q3) | `/connexions`, `/apps/serrures`, `/apps/sms`, `/apps/reservation-directe/paiements` |

Le doublon disparaît : la clé Brevo se saisit aujourd'hui à deux endroits
(`/connexions` et `/apps/sms`), la clé Seam aussi (`/apps/serrures`, et
`/connexions` y renvoie). Une seule saisie, dans Connexions.

### 3.3 Ce qui n'est pas un réglage (D3) — à trancher

| Élément | Aujourd'hui | Question |
|---|---|---|
| Générer un code d'accès à la main (voyageur, début, fin) ; voir les codes | `/apps/serrures` | **déplacé sur la fiche du logement** (Q1) |
| Envoyer un SMS à la main (destinataire, logement, modèles rapides) | `/apps/sms` | **retiré** (Q2, décision de Thierry) |
| Historique des SMS (manuels et alertes automatiques) | `/apps/sms` | **déplacé en lecture** sous la carte Brevo de Connexions (Q2 bis) |
| Carte « Mes plateformes (Booking, Airbnb…) » | `/connexions` | **retirée** (Q5) : la fiche de chaque logement porte « Connecter / Gérer les connexions » (`connecterHtml`, `shared/logement-fiche.js`), et la modale de la carte est marquée « EN SOMMEIL » dans la page. |
| Cartes « Stripe — Bientôt » et « Airbnb — Bientôt » | `/connexions` | **retirées** (Q5) : aucune fonction. |

### 3.4 Ce qui reste hors du lot

- `?onglet=avis` continue de mener à `/avis?reglages=1` (les réglages des avis
  vivent sur la page Avis).
- Les prestataires de ménage restent dans Ménages (règle « config d'app vs
  config générale »).
- Les entités juridiques restent sur la fiche du logement (décision du fil
  facturation).

## 4. Case performance

### 4.0 Mesure AVANT (production, 8 décembre 2026 vers 00 h 30, lecture seule)

Mesurée dans Chrome par Resource Timing, compte titulaire, page rechargée.

| Page | Appels réseau | Détail | Octets | Chargement |
|---|---|---|---|---|
| `/settings` (onglet Équipe) | 10 | 2 `/api/membres` (`mes_comptes`, `list`) + 8 lectures Supabase directes | 71 044 | 692 ms |
| `/connexions` | 14 | 4 `/api` + 10 Supabase | 42 142 | 594 ms |
| `/abonnement` | 3 | Supabase | 20 838 | 370 ms |
| `/pages/compte.html` | 1 | — | 15 759 | 369 ms |

⚠ **Deux limites de la mesure, dites telles quelles.** Les octets des lectures
Supabase ne sont pas mesurables par Resource Timing (domaine tiers sans
`Timing-Allow-Origin` : `transferSize` rend 0) ; les colonnes « octets » ne
comptent donc que le même domaine. Et l'onglet Notifications n'a pas été
mesuré : Chrome s'est déconnecté pendant la mesure (ordinateur en veille). Ses
appels se lisent dans le code : `/api/push` en lecture (`P.etatServeur`), plus
une relecture à chaque geste sur un appareil.

Des 8 lectures Supabase de `/settings`, trois viennent de l'ancienne barre
latérale (`components/sidebar.js` : `api_keys`, `properties`, `subscriptions`)
et disparaissent avec la coquille V5, qui n'a pas de barre latérale.

### 4.1 Les huit points (étape 1 : coquille, Mon compte, Équipe, Notifications)

1. **Un écran = un endpoint d'écran.** La page ne charge QUE la rubrique
   ouverte, et chaque rubrique a déjà UN endpoint : Équipe → `/api/membres`
   (`list`), Notifications → `/api/push` (lecture), Mon compte → la relecture
   de l'utilisateur (`supabase.auth.getUser`, comme l'ancienne page : une
   adresse changée et confirmée doit servir à vérifier le mot de passe). Au
   téléphone, la liste des rubriques n'appelle rien. Pas de
   `/api/ecran/reglages` : il assemblerait trois
   rubriques dont une seule est visible, et le dépôt est à 79 fonctions sur
   100. Les écritures restent des actions de l'hôte, hors premier affichage.
2. **Donnée non urgente** : sans objet. Aucun chiffre calculé : profils,
   droits, réglages de notification et identité sont de la configuration lue
   telle quelle.
3. **Cache navigateur** : aucun cache d'écran. Les deux rubriques à données
   portent des droits et des réglages qu'on MODIFIE sur place ; afficher un
   état périmé puis enregistrer depuis lui écraserait la version à jour (un
   droit retiré entre-temps reviendrait). Le seul cache est celui de la
   coquille (`hs.ctx.comptes` en `sessionStorage`, existant, vidé à la
   déconnexion).
4. **`private, no-store` avant le premier refus** : déjà tenu par les deux
   endpoints (`api/push.js` le pose avant le 405, dette 90 ; `/api/membres`
   passe par la garde, `tests/cache-prive-endpoints.test.js`). Ce lot ne
   touche aucun endpoint.
5. **Fichiers statiques versionnés** : la page charge `theme.css`, `ui.css`,
   `icons.svg` et `i18n.js` comme les autres pages V5 ; le versionnement des
   dictionnaires est celui du socle (`api/i18n.js`). Rien de neuf.
6. **Lecture tronquée à 1000 lignes** : les deux lectures existantes sont
   bornées par la réalité d'un compte (profils de l'équipe, logements du
   compte : quelques dizaines au plus) ; `/api/push` borne les logements
   (`PLAFOND_BIENS = 1000`, refus au-delà), les contacts (100) et les appareils
   (10). Ce lot ne touche aucune lecture.
7. **Budget** : un test compte les appels de la page au chargement, par
   rubrique — Mon compte : 1 (`getUser`) ; Équipe : 1 (`membres.list`) ;
   Notifications : 1 (`/api/push`) ; la liste du téléphone : 0. Attendu
   chiffré, pas borné (`tests/reglages-v5.test.js`).
8. **Mesure APRÈS** : faite en recette sur staging, mêmes conditions (Chrome,
   rechargement, rubrique Équipe puis Notifications), et reportée ici avant le
   go prod. Attendu de la lecture du code, à confirmer par la mesure :
   `/settings` passe de 10 appels à 7 (les trois lectures de la barre latérale
   disparaissent).

### 4.2 Coordination : les branches `integration-v5-lot-*` non mergées

Cinq branches du 15 novembre (`origin/integration-v5-lot-1` `fb93b24e` à
`-lot-2d` `b8ba068a`) passent en V5 `pages/connexions.html`,
`pages/abonnement.html`, `apps/serrures`, `apps/sms` et touchent
`shared/nav.js` (avec un `shared/page-outil.js` absent de `main`). Aucune
n'est dans `main`. **L'étape 1 ne touche aucun de ces fichiers.** L'étape 2
(Connexions, Abonnement) les recouvre : avant de la commencer, le chef de file
dit si ces branches vivent encore ou si l'étape 2 repart de `main`.

## 5. Mobile

Une seule page, les deux tailles (règle « le mobile suit l'ordinateur ») :
liste des rubriques, puis rubrique en plein écran avec retour à la liste
(maquette, cadre « Téléphone »).

## 6. Questions à trancher (une par une)

- **Q1 — Le code d'accès manuel** (Serrures) : **tranchée le 8 décembre 2026 :
  sur la fiche du logement.** Chaque logement équipé d'une serrure porte
  « Générer un code » (voyageur, début, fin) et la liste de ses codes. La
  serrure appartient au logement ; la clé Seam, elle, reste dans Réglages ›
  Connexions.
- **Q2 — Le SMS manuel** : **tranchée le 8 décembre 2026 : on le retire.**
  Plus d'envoi de SMS à la main (destinataire libre, modèles rapides) ; les SMS
  automatiques d'HôteSmart continuent. L'action serveur `send` de `/api/sms`
  n'a alors plus d'écran : son retrait ou son maintien se décide au code (pas
  de fonction en double, pas de porte sans écran).
- **Q2 bis — L'historique des SMS** : il liste aussi les SMS d'alerte
  automatiques envoyés à l'hôte (`sms_logs`, écrit par `lib/cron-alerting.js`).
  Retiré avec l'outil, ou gardé en lecture ? **Tranchée le 8 décembre 2026 :
  gardé en lecture**, dans Réglages › Connexions sous la carte Brevo
  (« Derniers SMS envoyés »), pour vérifier qu'une alerte est bien partie.
- **Q3 — La clé Stripe des réservations directes** : **tranchée le
  8 décembre 2026 : dans Réglages › Connexions** (carte Stripe, clé restreinte
  `rk_`, la clé secrète `sk_` toujours refusée). Elle quitte l'app Réservation
  directe.
- **Q4 — Réservation directe** : **tranchée le 8 décembre 2026 : une entrée à
  elle dans le menu ≡** (l'app ne change pas dans ce lot ; sa clé Stripe passe
  dans Connexions, Q3).
- **Q5 — Les cartes sans fonction** : **tranchée le 8 décembre 2026 :
  retirées** (« Mes plateformes », « Stripe — Bientôt », « Airbnb — Bientôt »).

Toutes les questions sont tranchées, et la case performance (§4) est remplie.

## 7. Découpage proposé (après les questions)

1. Coquille V5 + Mon compte, Équipe et droits, Notifications ; `/settings` et
   `/pages/compte.html` servis par la nouvelle page.
2. Connexions et Abonnement.
3. Menu ≡ sans Outils (Réservation directe en entrée propre), code d'accès
   manuel sur la fiche du logement (Q1), retrait de l'envoi manuel de SMS (Q2),
   redirections des anciennes pages.

Chaque étape : desktop et mobile ensemble, une relecture, recette staging avec
Thierry, prod sur son go.

## 8. Étape 1 — ce qui est livré (branche `reglages-v5`)

Une seule page, `pages/settings.html`, servie à `/settings` : la coquille V5
(barre du haut, menu ≡, barre du bas), la liste des rubriques, et trois
rubriques ouvertes sur place — Mon compte, Équipe et droits, Notifications.
Connexions et Abonnement restent des liens vers leur page (étape 2).

| Élément | Sort | Raison |
|---|---|---|
| Équipe et droits (liste, fenêtre d'un profil en quatre blocs, refus, lien, désactivation) | conservé, à l'identique | logique reprise ligne à ligne ; seuls les textes passent par les traductions |
| Notifications (cet appareil, mes appareils, quand vous prévenir, heures calmes, contacts prévenus) | conservé, à l'identique | idem ; ses deux fichiers de test (58 tests) tournent inchangés dans leurs vérifications |
| Mon compte (informations, mot de passe, e-mail, déconnexion, suppression) | déplacé de `/pages/compte.html` | D3 ; `/pages/compte` redirige vers `/settings?onglet=compte` (`vercel.json`), et le fichier n'est plus qu'un renvoi |
| Le mot à taper pour supprimer le compte | traduit (SUPPRIMER, DELETE, ELIMINAR) | le texte qui le demande est traduit : le mot doit l'être aussi |
| Les emoji (⚠️ du nom manquant), les hexas, le style d'avant | retirés | règles V5 |
| `window._supabase` | retiré | il ne servait qu'à l'ancien onglet Avis, parti le 2 octobre 2026 (`core/avis/appel.js` n'est plus chargé ici) |
| La barre latérale d'avant | remplacée par la coquille V5 | ses trois lectures (`api_keys`, `properties`, `subscriptions`) disparaissent |
| Le menu ≡ « Outils » | conservé sur cette page | provisoire, comme sur les autres pages, jusqu'à l'étape 3 |

**Liens laissés tels quels, et pourquoi.** `pages/abonnement.html` et
`components/sidebar.js` pointent encore `/pages/compte.html` : la redirection
les mène à la bonne rubrique. Ces deux fichiers sont recouverts par les
branches `integration-v5-lot-*` (§4.2) et par l'étape 2 ; les toucher ici
ouvrirait un conflit pour un lien qui marche.

**Recette (staging, avec Thierry).** Ordinateur puis téléphone : ouvrir
Réglages depuis le menu ≡ ; passer d'une rubrique à l'autre ; au téléphone, le
retour ramène à la liste ; Mon compte affiche l'adresse et la date ; Équipe :
ouvrir un profil, changer un droit, enregistrer ; Notifications : la page
ouverte par la notification d'essai ; l'ancienne adresse `/pages/compte` ;
puis la mesure APRÈS (§4.1, point 8).

