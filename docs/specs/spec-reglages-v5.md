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
   `/settings` passe de 10 appels à 8 environ — les trois lectures de la barre
   latérale disparaissent, et `requireAuth`, que l'ancienne page n'appelait
   pas, ajoute la lecture `onboarding_state` (relecture 1, constat 8d). Elle
   est en série sur le chemin du premier affichage : dictionnaires, garde,
   `requireAuth`, puis l'appel de la rubrique.

   **APRÈS, mesurée le 9 décembre 2026 en recette sur staging** (Chrome,
   Resource Timing, compte de test titulaire, page rechargée, Équipe puis
   Notifications) :

   | | Avant (production, §4.0) | Après (staging) |
   |---|---|---|
   | Équipe : appels | 10 (2 `/api/membres` + 8 Supabase) | **2** : `onboarding_state` (`requireAuth`) et `/api/membres` `list` ; **3** au premier chargement de la session, avec `mes_comptes` (sélecteur de compte) |
   | Équipe : octets des appels | — (Supabase non mesurable) | 1 753 (2 196 avec `mes_comptes`) ; `onboarding_state` non mesurable (même limite) |
   | Notifications | non mesuré (§4.0) | **+1 appel** : `/api/push`, 1 784 octets |
   | Document `/settings` | — | 28 613 octets transférés (brotli), 103 847 décompressés : il porte les cinq rubriques |
   | Chargement | 692 ms | 751 ms (fin du dernier appel : 2 014 ms) |

   ⚠ **La mesure dit sa plage.** Le premier chargement de la soirée a pris
   11,6 s, dont 9 s de scripts (bibliothèque Supabase venue du CDN) ; les
   deux suivants, 751 ms et 744 ms, et `/logements` mesurée entre les deux,
   573 ms. Le premier n'est pas reproduit, et il n'est pas propre à ce lot
   (le CDN est le même partout) ; il est noté pour qu'on le reconnaisse s'il
   revient. Les temps de staging et de production ne se comparent pas ; les
   appels, si. L'attendu « 8 environ » était pessimiste : la mesure en
   compte 2 (3), et l'origine des cinq autres lectures Supabase de l'ancienne
   page n'a pas été relevée — seul le résultat est mesuré.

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
| La phrase sur les prestataires (« …ils se gèrent depuis Prestataires. ») | reformulée : une phrase entière, puis le lien « Gérer les prestataires » | un lien traduit ne peut pas finir une phrase dont la ponctuation dépend de la langue (relecture 1, constat 7) |
| Mon compte : « Coordonnées de votre compte. », l'exemple `vous@email.com`, « définitive » et le mot SUPPRIMER en gras | conservés | relecture 1, constat 7 |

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

**Recette faite le 9 décembre 2026 (staging, avec Thierry, captures
montrées).** Conformes : la liste, Mon compte, Équipe, Notifications, et le
téléphone. Deux défauts, corrigés sur cette branche (règle 8) :
- « Nouvel e-mail » arrivait **pré-rempli avec l'adresse actuelle** : Chrome
  y voyait l'identifiant du mot de passe enregistré. Un champ caché
  `autocomplete="username"`, à l'adresse relue au serveur, précède désormais
  le premier mot de passe de la page — la forme que Chromium documente pour
  un formulaire de changement de mot de passe —, et « Nouvel e-mail » passe en
  `autocomplete="off"`. ⚠ À revérifier dans le Chrome de Thierry sur
  staging : le test dit la forme du champ, pas ce que fait le gestionnaire.
  La page n'a aucun `<form>` : pour Chrome, tous ses champs forment un seul
  groupe, clés de Connexions comprises (relecture des correctifs, M2). La
  revérification couvre donc aussi Connexions : les champs de clé restent
  vides, et enregistrer une clé ne propose pas de « mettre à jour le mot de
  passe ».
- Une rubrique s'ouvrait **à la hauteur de la précédente** (le menu de gauche
  reste visible quand on descend) : `ouvrirRubrique` remonte en haut de page.

### 8 bis. Relecture des correctifs de la recette (agent distinct, 9 décembre 2026) — rapport mot pour mot

Une relecture pour les correctifs des trois étapes (`71b296fc`, `27764d56`,
`d321e92e`), chacun lu dans son arbre. Le rapport est aussi sur disque :
`/home/claude/revues/reglages-v5-recette-9dec-relecture-1.md`.

> # Relecture 1 — correctifs de la recette du 9 décembre 2026 (Réglages V5, étapes 1, 2a, 2b)
>
> Relecture seule : rien n'a été modifié, commité ni poussé dans les trois arbres.
> Les contre-épreuves ont tourné hors des arbres, dans `/tmp` (supprimé ensuite).
>
> ## Ce qui a été lu
>
> | # | Arbre | Branche | Commit relu (plage `<sha>^..<sha>`) | Tête de l'arbre |
> |---|---|---|---|---|
> | 1 | `/home/claude/hotesmart-reglages` | `reglages-v5` | `71b296fc9617aee23c105e7dd6cf2be3e8a5e924` | `ed7eaac5` |
> | 2 | `/home/claude/hotesmart-reglages-2` | `reglages-v5-etape2` | `27764d564cca54b6fbcd291406ab7bcd80525d43` | `48fd8214` |
> | 3 | `/home/claude/hotesmart-reglages-2b` | `reglages-v5-etape2b` | `d321e92e27a2c8729958b7d5a80c0023321c663b` | `7a1eebc4` |
>
> Chaque commit est un ancêtre de la tête de son arbre. Entre le commit et la tête,
> seuls `docs/`, `tests/adresse-publique.test.js` et `vercel.json` changent. Les
> fichiers de code relus sont donc les mêmes au commit et sur le disque.
>
> Les fichiers de chaque commit sont bien ceux annoncés :
> - arbre 1 : `pages/settings.html`, `tests/outils/banc-reglages.js`, `tests/reglages-v5.test.js` ;
> - arbre 2 : `pages/settings.html`, `tests/reglages-connexions.test.js`, `tests/notifications-contacts-ecran.test.js` ;
> - arbre 3 : `shared/reglages-abonnement.js`, `shared/i18n/{fr,en,es}.json`, `tests/reglages-abonnement.test.js`.
>
> **Fichiers lus.**
> - **Arbre 1 :**
>   - `pages/settings.html` : l. 1-330 (styles, Mon compte) et 460-660 (`ouvrirRubrique`, clics, retour, `popstate`, `rendreCompte`, mot de passe, e-mail) ;
>   - `tests/outils/banc-reglages.js` en entier ;
>   - `tests/reglages-v5.test.js` : en-tête, les deux tests neufs et leurs voisins ;
>   - `docs/specs/spec-reglages-v5.md` §8.
> - **Arbre 2 :**
>   - `pages/settings.html` : styles l. 153-215, carte Brevo l. 480-560, rubriques l. 700-815, `rendreContacts` l. 1354-1370, Connexions et `init` l. 1700-1800 ;
>   - `shared/reglages-connexions.js` : `charger`, l. 95-145 ;
>   - `shared/ui.css` : `.topbar` ;
>   - `tests/outils/banc-reglages.js` (`defilements`, `hauts`) ;
>   - le diff des deux fichiers de test ;
>   - spec §11.6.
> - **Arbre 3 :**
>   - `shared/reglages-abonnement.js` : l. 39-262 ;
>   - `api/stripe.js` : l. 280-452, plus la liste de tous ses statuts ;
>   - `lib/require-permission.js` : liste de ses réponses 4xx ;
>   - `pages/settings.html` : `appeler` et le montage ;
>   - `pages/abonnement.html` (un renvoi) et `vercel.json` (routes) ;
>   - le diff des trois dictionnaires ;
>   - `tests/reglages-abonnement.test.js` : le diff, et ce qu'il couvre en 4xx et 5xx ;
>   - spec §13.5.
> - **Hors dépôt :** deux pages de documentation Chromium, « Create Amazing Password Forms » et « Password Form Styles that Chromium Understands ».
>
> ## Mesures
>
> **Tests ciblés : tout fichier de `tests/` qui lit `pages/settings.html`, le banc
> des réglages, `reglages-abonnement` ou les dictionnaires.**
>
> | Arbre | Fichiers | Verts | Rouges |
> |---|---|---|---|
> | 1 | 30 | 859 | 0 |
> | 2 | 33 | 957 | 0 |
> | 3 | 34 | 981 | 0 |
>
> `node scripts/i18n-check.js` (arbre 3) : fr, en et es ont chacun 2341 clés.
>
> **Contre-épreuves.** Méthode : `git archive <sha>^` dans un dossier neuf de `/tmp`,
> puis copie des tests neufs, et `node --test`.
> - **Arbre 1 :** 2 rouges sur 36, exactement les deux tests neufs.
>   - Le banc neuf a été copié avec le test. Sans lui, le test tomberait sur
>     `journal.hauts` absent, pas sur le code.
> - **Arbre 2 :** 6 rouges.
>   - Les 3 tests neufs.
>   - Les 3 tests ajustés au lien qui porte maintenant `#brevo`.
> - **Arbre 3 :** 1 rouge, le test neuf.
>   - Il reste rouge avec l'ancien code et les nouveaux dictionnaires. Il rougit
>     donc bien à cause du code.
>
> **Mutations sur une copie de `27764d56` dans `/tmp`.**
> - Sans `carteDemandee = null` : le test neuf rougit. La consommation unique est
>   bien gardée.
> - `scrollIntoView` appelé avant `window.scrollTo(0, 0)` : le test neuf reste
>   **vert**. Voir T1.
>
> ## Constats
>
> ### SÉCURITÉ — aucun
>
> - **Arbre 3.** `messageDeRefus` ne change pas la façon d'afficher. `retour` écrit
>   par `textContent` (`shared/reglages-abonnement.js:77-79`). Le test existant
>   (l. 181-186) garde le cas d'une phrase de serveur contenant `<b>`.
> - **Arbre 1.** Le champ caché n'est dans aucun `<form>` : il n'est jamais envoyé.
>   Sa valeur est l'adresse de la personne connectée, déjà affichée dans
>   `#info-email`.
>
> ### DÉFAUT — aucun
>
> Aucune régression ni cas cassé trouvé. Les cas examinés sont listés en fin de
> rapport.
>
> ### TEST
>
> **T1 — arbre 2, `tests/reglages-connexions.test.js:672-689`. Le test n'établit
> pas l'ordre qu'il annonce.**
> - **Ce qu'il annonce :** le message d'assertion (l. 684) dit « le haut de page
>   d'abord, puis la carte ».
> - **Ce qu'il vérifie :** deux journaux séparés. `defilements` vaut
>   `['card-brevo']` (l. 683) et `hauts` vaut `[[0, 0]]` (l. 684). Rien ne dit
>   dans quel ordre les deux appels ont eu lieu.
> - **Preuve par mutation :** avec `scrollIntoView` placé avant
>   `window.scrollTo(0, 0)` dans `ouvrirRubrique`, le test reste vert. Dans un
>   navigateur, on arriverait alors en haut de la rubrique, pas sur la carte
>   Brevo. C'est le défaut que la recette a relevé.
> - **Le code livré est juste :** `scrollTo` est synchrone dans `ouvrirRubrique`
>   (l. 761), et le défilement vers la carte vient après
>   `await connexions.charger()` (l. 1730-1735).
> - **Correction possible :** un seul journal ordonné dans le banc, par exemple
>   `['haut']` et `['carte', id]` dans le même tableau.
>
> ### MINEUR
>
> **M1 — arbre 1, `pages/settings.html:282`. Espace manquant entre deux attributs.**
> - Le code : `autocomplete="off"data-i18n-attr="placeholder:…"`.
> - C'est une erreur d'analyse HTML (« missing-whitespace-between-attributes »),
>   que les navigateurs rattrapent.
> - Mesuré dans le banc : `autocomplete=off`, `data-i18n-attr` et
>   `placeholder="vous@email.com"` sont bien posés. Aucun effet à l'écran.
> - La ligne est reprise par les merges dans l'arbre 2 (l. 342) et l'arbre 3
>   (l. 362). Un validateur la signalera.
>
> **M2 — arbre 1, `pages/settings.html:255-262`. Le commentaire en dit un peu plus
> que la documentation Chromium, et la recette Chrome devrait couvrir la carte
> Connexions.**
> - **Ce que Chromium documente :**
>   - un champ identifiant masqué en CSS (`display: none`, `type="email"`) ;
>   - un champ identifiant caché recommandé pour un formulaire de changement de
>     mot de passe ;
>   - mais chaque parcours regroupé dans **son propre `<form>`** (« don't skip the
>     `<form>` element », « don't combine multiple processes »).
> - **Ce que fait la page :**
>   - aucun `<form>` ;
>   - dans un seul groupe sans formulaire : 3 champs `current-password`
>     (l. 264, 280, 304 de l'arbre 1) et 2 `new-password`.
>   - Depuis l'étape 2a, s'y ajoutent 4 champs de clé `type="password"`
>     `autocomplete="off"` (arbre 3 : `brevo-key` l. 522, `seam-key` l. 588,
>     `stripe-cle` l. 626, `whsec` l. 644).
> - **Conséquence :**
>   - Le test prouve la forme du champ, pas ce que fait le gestionnaire de mots de
>     passe. La spec §8 le dit déjà.
>   - La page porte maintenant un identifiant que Chrome peut rattacher à n'importe
>     quel champ mot de passe du groupe. La revérification déjà prévue dans le
>     Chrome de Thierry devrait donc aussi couvrir Connexions, après les merges
>     2a et 2b :
>     - les clés Brevo, Seam et Stripe restent vides à l'ouverture ;
>     - enregistrer une clé ne propose pas de « mettre à jour le mot de passe ».
>   - La recette 2a avait vérifié ces champs **avant** l'ajout du champ caché
>     (spec §11.6, relecture 1 constat 13).
> - Ceci est une vérification à faire, pas un défaut constaté.
>
> **M3 — arbre 3. Les phrases des refus 4xx restent en français à l'écran anglais
> ou espagnol.**
> - Toutes les phrases 4xx sont écrites à la main et en français :
>   - `api/stripe.js` : « Module inconnu », « Vous avez déjà une souscription
>     active… », « Aucune souscription active », « Aucun compte de facturation
>     trouvé », « Compte en beta… » ;
>   - `lib/require-permission.js` : « Session invalide », « Droits
>     insuffisants »…
> - `messageDeRefus` les affiche telles quelles. C'est un choix voulu, et ce n'est
>   pas aggravé (avant, tout passait, 5xx compris).
> - Le test anglais neuf ne couvre que le 5xx. À noter seulement si Thierry veut
>   les trois langues aussi pour les refus.
>
> ## Cas examinés sans défaut
>
> ### Étape 1
>
> - **`scrollTo(0, 0)` à chaque ouverture**, y compris au chargement et sur
>   `popstate` :
>   - Au téléphone, le retour vers la liste passe par `montrerListe`, sans remise
>     en haut. Le navigateur rend la position de la liste.
>   - Au retour vers une rubrique, le navigateur restaure la position enregistrée
>     après `popstate`, comme le prévoit HTML.
>   - Le seul effet de bord est qu'un rechargement remet en haut. C'est
>     négligeable.
> - **Accessibilité du champ caché :** `hidden` le retire de l'arbre
>   d'accessibilité ; `aria-hidden` et `tabindex="-1"` sont redondants mais sans
>   effet.
> - **Effet sur d'autres champs :**
>   - Un seul champ de la page porte `username` ou `email` en `autocomplete` (test
>     l. 205).
>   - `f-email` (Équipe) reste `autocomplete="off"`.
>
> ### Étape 2a
>
> - **Connexions déjà ouverte :** le lien « Connecter Brevo » vit dans
>   `#zone-notifications`, qui est caché quand Connexions est ouverte, donc le cas
>   n'existe pas pour lui. Une ancre `#brevo` tapée sur place déclenche une
>   navigation de fragment, puis `popstate`, `ouvrirRubrique('connexions')`, et le
>   défilement : ça marche.
> - **Retour arrière :**
>   - Au téléphone, l'adresse est poussée. Le retour ramène aux Notifications. Le
>     suivant ne redescend pas sur Brevo : la demande est consommée, et l'adresse
>     poussée (`?onglet=connexions`) n'a pas de `#brevo`.
>   - À l'ordinateur, l'adresse est remplacée : aucune entrée d'historique.
> - **Panne du chargement :** `charger` ne lève jamais d'erreur
>   (`shared/reglages-connexions.js:109` attrape le réseau). La demande est donc
>   toujours consommée et ne fuit pas vers l'ouverture suivante.
> - **Course :** si on clique Brevo puis une autre rubrique avant la fin du
>   chargement, `scrollIntoView` vise une carte cachée et ne fait rien. C'était
>   déjà le comportement de `#stripe`.
> - **Titre de la carte :** la barre du haut n'est pas collante
>   (`shared/ui.css:535`), donc `block: 'start'` ne cache pas le titre.
> - **Ancres :** `CARTES_DE_L_ADRESSE[location.hash]` n'a que des clés commençant
>   par `#`. Aucune propriété héritée ne peut répondre.
> - **Menu des derniers SMS au téléphone :**
>   - `.rgl select.rgl-filtre` (l. 192) passe après `.rgl select.f` (l. 60), à
>     spécificité égale, et l'emporte : `width: auto`, `max-width: 100%`.
>   - Le test ne fait que lire la règle (jsdom n'a pas de mise en page). La preuve
>     reste la recette au téléphone.
>
> ### Étape 2b
>
> - **4xx sans phrase :** on affiche la phrase de repli.
> - **5xx avec une phrase utile :** aucun n'existe.
>   - Tous les 5xx d'`api/stripe.js` portent `err.message` (l. 380, 410, 434), ou
>     les erreurs levées « Module inconnu: … » et « Module non géré: … » (l. 69,
>     92). Rien que l'hôte puisse corriger lui-même.
> - **Réponse non JSON (502 ou 504 de Vercel) :** `appeler` rend `data = {}`
>   (`pages/settings.html:1777`), donc la phrase de repli.
> - **Champ `error` qui n'est pas du texte :** on affiche la phrase de repli.
>   Avant, l'écran aurait affiché `[object Object]`.
> - **Autre chemin d'affichage :** aucun. `pages/abonnement.html` n'est plus qu'un
>   renvoi vers `/settings`.
> - **Anciens textes des dictionnaires :** référencés nulle part ailleurs.
> - **Remarque pour la recette en production après le go (spec §13.5) :** si les
>   tarifs Stripe manquent, l'écran dira seulement « Impossible d'ouvrir le
>   paiement pour le moment. ». La cause ne se lira plus que dans le journal Vercel
>   (`[stripe] create_checkout error:`).

#### Suite donnée

Aucun constat de SÉCURITÉ : pas de re-relecture (règle « une review par
commit »). Les autres sont corrigés sans nouvelle relecture.

| Constat | Suite |
|---|---|
| T1. TEST — « le haut de page d'abord, puis la carte » ne vérifiait pas l'ordre | corrigé sur `reglages-v5-etape2` : le banc tient un journal ORDONNÉ des défilements (`journal.ordreDefilements`), et le test exige `['haut', 'card-brevo']` ; contre-épreuve : l'ordre inversé rougit |
| M1. MINEUR — espace manquant entre deux attributs de « Nouvel e-mail » | corrigé |
| M2. MINEUR — le commentaire en disait plus que la documentation Chromium | commentaire réécrit ; la revérification dans le Chrome de Thierry couvre aussi les champs de clé de Connexions (§8) |
| M3. MINEUR — les refus 4xx d'`/api/stripe` restent en français dans toutes les langues | laissé : préexistant, non aggravé ; à reprendre avec le chantier facturation si Thierry veut les trois langues pour les refus |

## 9. Relecture 1 (agent distinct, 8 décembre 2026) — rapport mot pour mot

Arbre `/home/claude/hotesmart-reglages`, branche `reglages-v5`, plage
`c95b146e4bf90aa079101254b310c90c045ad1db..70f45859519cad8c9ca38a95ab1599fa36e51e1a`.

> # Relecture 1 — Réglages V5, étape 1
>
> - Arbre lu : `/home/claude/hotesmart-reglages`
> - Branche : `reglages-v5`
> - HEAD lu : `70f45859519cad8c9ca38a95ab1599fa36e51e1a` (`git rev-parse HEAD`)
> - Plage relue : `c95b146e4bf90aa079101254b310c90c045ad1db..70f45859519cad8c9ca38a95ab1599fa36e51e1a`
> - Fichiers de la plage (14) : docs/specs/spec-reglages-v5.md, pages/compte.html, pages/settings.html,
>   shared/i18n/{fr,en,es}.json, tests/cache-ecran.test.js, tests/notifications-contacts-ecran.test.js,
>   tests/notifications-ecran.test.js, tests/outils/banc-reglages.js, tests/pages-ids.test.js,
>   tests/pages-non-delegables.test.js, tests/reglages-v5.test.js, vercel.json.
> - Aucun fichier de l'arbre n'a été modifié. Les expériences ont tourné sur une copie du banc, hors de l'arbre.
>
> Bilan : un constat de sécurité de portée faible (pas une fuite), aucune régression bloquante, sept constats mineurs.
>
> ---
>
> ## Constats
>
> ### 1. SÉCURITÉ (portée faible : contresens, pas fuite) — la garde de page n'est plus « avant toute lecture »
>
> **Où.** `pages/settings.html:505-510` (clic sur une rubrique), `:512-516` (Retour), `:518-523` (`popstate`),
> qui sont posés au chargement du module, alors que la garde n'est appelée que dans `init`, à `:1390`,
> après `await I18n.init()` (`:1387`).
>
> **Ce qui ne va pas.** L'ancienne page faisait `await exigerCompteProprePage(...)` en tête de module, avec
> un `await` de premier niveau. Rien d'autre ne s'exécutait avant que la garde rende la main, et aucun
> gestionnaire n'était posé. La nouvelle page pose ses gestionnaires d'abord. Un clic sur une rubrique
> appelle donc `ouvrirRubrique`, et donc `membres.list`, `/api/push` ou `getUser`, que la garde soit
> passée ou non.
>
> **Scénarios mesurés** (copie du banc, une seule option ajoutée) :
> - (a) **La garde n'a pas encore rendu la main.** Il reste à charger le contexte de compte : sur cache
>   froid, `mes_comptes`, puis les deux lectures de permissions d'un compte basculé. Pendant ce temps,
>   un clic sur Équipe, puis Notifications, puis Mon compte envoie
>   `['auth.getUser', 'membres.list', 'push.etatServeur']`, et la garde n'est pas passée. Le compte
>   basculé est déjà posé dans le contexte avant les lectures de permissions. Pendant ces deux allers-retours,
>   `membres.list` part donc avec `X-Compte` = le compte partagé. Un membre qui a `equipe: read` voit
>   alors l'équipe du compte partagé sous « Réglages ». La garde remplace ensuite le corps de la page.
>   C'est bref, mais c'est exactement le contresens que cette garde existe pour empêcher.
> - (b) **Les dictionnaires ne se chargent pas** (`I18n.init` rejette, par exemple hors ligne ou si
>   le service des dictionnaires échoue). La garde n'est **jamais** appelée, `requireAuth` non plus. La page affiche la clé
>   brute `reglages.err_lecture`. Un clic sur l'icône de la rubrique Équipe appelle quand même
>   `membres.list`. Mesuré : `gardes passées: 0`, puis `['membres.list']` après le clic.
>
> Ce n'est pas une fuite : `/api/membres` et `/api/push` gardent côté serveur, et chacun ne lit que ce que
> ses droits lui ouvrent. Mais l'invariant que le brief et `tests/reglages-v5.test.js:374` annoncent
> (« la garde passe avant toute lecture ») est faux. Le test passe parce qu'il ne compare que la position
> du texte dans `init` (voir le constat 8a).
>
> **Correction proposée.**
> - Ajouter un drapeau `pret = false`, mis à vrai dans `init` après `requireAuth`, et faire
>   `if (!pret) return` en tête de `ouvrirRubrique`. Autre solution : poser les trois gestionnaires
>   (`:505`, `:512`, `:518`) dans `init`, après la garde.
> - Appeler la garde même quand les dictionnaires manquent :
>   `await I18n.init().catch(() => {})`, puis la garde, avec un `nomPage` de repli.
> - Ajouter un test comportemental : une option du banc où `exigerCompteProprePage` ne rend jamais la main,
>   puis un clic sur chaque rubrique, et l'attendu `appelsMetier()` vide.
>
> ### 2. MINEUR — au téléphone, le Retour laisse la fenêtre d'un profil ouverte par-dessus la liste
>
> **Où.** `pages/settings.html:518-523` (`popstate` → `montrerListe`) ; `fermer()` à `:904` n'est pas appelé.
>
> **Scénario mesuré.** Au téléphone : Équipe (adresse poussée), puis « Modifier » sur un profil, puis le
> retour du téléphone. La vue passe à `liste`, et `#overlay` reste `open`, avec `edite` encore posé.
> L'ancienne page ne poussait rien dans l'historique : le retour quittait la page.
>
> **Correction.** Dans `montrerListe` (ou dans le gestionnaire `popstate`), appeler `fermer()` si
> `#overlay` est ouvert. Pour que le retour ferme d'abord la fenêtre, il faudrait pousser un état à
> l'ouverture du panneau.
>
> ### 3. MINEUR — à l'ordinateur, la vue `liste` montre un volet vide
>
> **Où.** `pages/settings.html:464` (`large()` n'est lu qu'au clic et au chargement) et `:160` (seule la
> règle du téléphone cache le volet).
>
> **Scénario mesuré.** La page est ouverte au téléphone (vue `liste`), puis la fenêtre s'élargit au-delà
> de 899 px : une tablette qu'on tourne (810 → 1080 px), ou une fenêtre redimensionnée. La liste est
> affichée avec, à côté, un volet sans titre et sans aucune zone.
>
> **Correction.** Écouter
> `matchMedia('(max-width: 899px)').addEventListener('change', …)` et ouvrir `equipe` (ou la dernière
> rubrique) quand l'écran devient large sans rubrique active.
>
> ### 4. MINEUR — au téléphone, les messages sont invisibles dans la vue `liste`
>
> **Où.** `#msg` est dans `.rgl-volet` (`pages/settings.html:235`), et `.rgl-volet` est caché en vue
> `liste` (`:160`). `ouvrirRubrique` efface le message (`:481`).
>
> **Scénario.** Un échec de `init` après la garde (`:1421-1424`) n'est jamais vu au téléphone, qui reste
> sur la liste. Ouvrir une rubrique l'efface sans qu'il ait été lu. Même chose pour un geste encore en
> cours quand on touche Retour : par exemple un `charger()` qui échoue, ou une écriture qui répond.
> À l'ordinateur, une réponse d'Équipe arrivée après un changement de rubrique s'affiche sous le titre de
> l'autre rubrique.
>
> **Correction.** Sortir `#msg` du volet et le placer au-dessus de `.rgl-corps`. Il reste dans la coquille
> de la page, et il est visible dans les deux vues.
>
> ### 5. MINEUR (accessibilité) — tout le volet est une région `aria-live`
>
> **Où.** `pages/settings.html:227` : `<section class="rgl-volet" aria-live="polite">`.
>
> Chaque nouveau rendu est annoncé par un lecteur d'écran : le tableau des événements, les plages, les
> contacts, la liste des profils, et le contenu entier de la rubrique à chaque changement. `#msg` porte
> déjà `role="status"`. L'ancienne page n'avait pas de région de ce type.
>
> **Correction.** Retirer `aria-live` de la section.
>
> ### 6. MINEUR — Ctrl/Cmd + clic sur une rubrique n'ouvre plus d'onglet
>
> **Où.** `pages/settings.html:505-510` : `ev.preventDefault()` est appelé sans condition.
>
> **Scénario.** Ctrl + clic (ou Cmd, ou Maj) sur « Notifications » : la rubrique s'ouvre sur place au lieu
> d'un nouvel onglet, alors que l'élément est un vrai lien `href`.
>
> **Correction.** `if (ev.metaKey || ev.ctrlKey || ev.shiftKey || ev.altKey || ev.button !== 0) return`
> avant le `preventDefault`.
>
> ### 7. MINEUR (textes) — petits écarts avec les textes d'avant
>
> - `reglages.prestataires_note` (`shared/i18n/fr.json:1944`, et les mêmes lignes dans en et es) : la phrase
>   se termine sur le lien « Prestataires » **sans point final**. Avant, elle finissait par « …depuis
>   Prestataires. ». « depuis » est aussi devenu « dans ». Proposition : remettre « depuis » et ajouter
>   une clé de ponctuation, ou mettre le point dans le gabarit après le `<a>`.
> - Disparus de « Mon compte » sans être cités dans l'inventaire (spec §8) :
>   - le sous-titre de la carte Informations, « Coordonnées de votre compte. » ;
>   - le placeholder `vous@email.com` ;
>   - la mise en valeur de « définitive » et du mot « SUPPRIMER », qui étaient en `<strong>`.
>
>   Ce n'est pas du fond, mais l'inventaire devrait le dire, ou le rétablir (la mise en valeur peut passer
>   par une `<strong>` du gabarit autour de `{mot}`).
> - en : `reglages.titulaire` = « Holder » (`en.json:1953`) se comprend mal seul sur une pastille.
>   « Account holder » est plus clair. La même traduction anglaise mélange « properties » (`bloc_biens`,
>   `n_biens`, `tous_biens`) et « listings » (`n_contacts_sous` `:2037`, `c_logements`, `c_logement`,
>   `logement_retire`). Choisir un seul mot.
>
> ### 8. MINEUR (tests et spec) — ce que la suite ne voit pas
>
> - a. `tests/reglages-v5.test.js:374` « la garde passe avant toute lecture » est **textuel**. Il compare
>   la position de `await exigerCompteProprePage(` à celle de `requireAuth()` et de
>   `ouvrirRubrique(demandee)` dans `init`. Il passe alors que le constat 1 montre des lectures avant la
>   garde. Il passerait aussi avec la garde absente du chemin réel. Il lui faut le test comportemental
>   proposé au constat 1.
> - b. **Aucun test d'injection sur Équipe ni sur la liste des appareils.** J'ai vérifié par expérience
>   que l'échappement tient : `<img onerror>` dans le prénom, le nom, l'e-mail et l'id d'un profil, dans
>   le nom d'un bien et dans le nom d'un appareil, donne 0 balise injectée. Mais un `esc` retiré dans
>   `ligneProfil` (`pages/settings.html:722-731`), dans `rendrePanneau` ou dans le rendu des appareils
>   (`:1027-1032`) ne ferait rougir aucun test. Le tableau des événements, les plages et les contacts ont
>   le leur (`tests/notifications-ecran.test.js:145`, `tests/notifications-contacts-ecran.test.js:692`).
>   Ajouter le même pour la liste d'équipe et les appareils.
> - c. `tests/reglages-v5.test.js:100` : le commentaire dit « Rouvrir la même rubrique depuis la liste
>   relit son état », mais le test ne vérifie que `dataset.vue`. Il faudrait aussi
>   `journal.push.length === 2`.
> - d. Le banc remplace `requireAuth` (`tests/outils/banc-reglages.js:121`). Le budget ne voit donc pas la
>   lecture `onboarding_state` que `requireAuth` ajoute, et l'ancienne page n'appelait pas `requireAuth`.
>   Cette lecture est sur le chemin critique, en série : dictionnaires → garde → `requireAuth` → appel de
>   la rubrique. Le pronostic de la spec, « `/settings` passe de 10 appels à 7 »
>   (`docs/specs/spec-reglages-v5.md:148-152`), l'oublie. La mesure APRÈS tranchera, mais il faut le
>   savoir pour la lire.
> - e. Le banc n'évalue pas la feuille de style. La règle « jamais la liste et la rubrique cachées toutes
>   les deux » ne tient qu'aux deux règles CSS `:160-161`, et aucun test ne les lit. Un test de source
>   sur ces deux sélecteurs suffirait.
>
> ---
>
> ## Vérifié et trouvé correct
>
> - **Exécution.** 157/157 sur les six fichiers de tests de la plage, plus le test de masquage `[hidden]`
>   du dépôt. 75/75 sur les six autres fichiers de tests du dépôt qui lisent `pages/settings.html`.
>   Horloge décalée J+60 et J+400 : 81/81 sur `tests/reglages-v5.test.js`,
>   `tests/notifications-ecran.test.js` et `tests/notifications-contacts-ecran.test.js`. Le contrôle des
>   dictionnaires du dépôt : 2134 clés dans chaque langue, sans doublon.
> - **Garde.** Elle est importée et appelée, et elle passe avant `requireAuth` et avant l'ouverture de la
>   rubrique dans `init`. Son `nomPage` est traduit. Seule réserve : le constat 1.
> - **Retour à la connexion.** `requireAuth` construit `next` avec le chemin et la recherche, donc
>   `/settings?onglet=…` est conservé. `/pages/compte` → `/settings?onglet=compte` → connexion avec
>   `next` : c'est mieux qu'avant, l'ancienne page compte renvoyait sans `next`.
> - **`?onglet=avis`.** Le renvoi est conservé en tête de `<body>`, avant le module (`:168-173`).
>   **`?onglet=notifications`** ouvre la rubrique sans appeler `membres.list` (mieux qu'avant).
> - **Échappement.** Tous les gabarits `innerHTML` échappent les valeurs du serveur, de l'utilisateur et
>   des traductions, attributs compris : liste d'équipe, fenêtre d'un profil, bloc Accès, appareils,
>   note Brevo, contacts, formulaire de contact, tableau, plages. `p.id` est désormais échappé, ce que
>   l'ancienne page ne faisait pas. `I18n.apply` passe par `textContent` et `setAttribute`, et `message()`
>   par `textContent`. Expérience avec `<img onerror>` : 0 balise injectée.
> - **Suppression du compte.** Mot de passe puis mot de confirmation, refus avant tout appel, jeton lu
>   dans `getSession`, `delete-account`, puis `purgerCachesLocaux()` (import statique), puis
>   `supabase.auth.signOut()`, puis la redirection. Sur échec, le bouton revient et rien n'est purgé. Le
>   serveur ne contrôle que le mot de passe : traduire le mot (DELETE, ELIMINAR) ne change que la
>   confirmation côté écran, et le libellé, le placeholder et le contrôle sont cohérents entre eux.
> - **Équipe, reprise ligne à ligne :**
>   - `DOMAINES`, `NON_DELEGABLES` et `VIDE` ;
>   - le résumé des droits, et « nom manquant », jamais sur le titulaire ;
>   - les profils `lien` masqués ;
>   - la fenêtre en quatre blocs, avec « Modifier » désactivé sur Facturation et Équipe ;
>   - la case « Bien supprimé », et le lien restitué ;
>   - les confirmations Renouveler et Désactiver, et l'avertissement de réactivation ;
>   - la réouverture après création avec le lien ;
>   - le refus 403 distingué de l'échec.
>
>   Les drapeaux `dataset.visible` sont remplacés par `equipeVisible` : un aller-retour remontre le même
>   état, mesuré par le test.
> - **Notifications, reprise ligne à ligne :**
>   - l'ordre de l'état (iPhone d'abord, blocage dit dès l'ouverture), et `texteBloquee` avec
>     `location.host` ;
>   - la visibilité des trois boutons, et le retrait de CET appareil, qui le désabonne ;
>   - le brouillon jamais écrasé, avec `versionNotif` ;
>   - les deux confirmations de surréservation, et six plages au plus ;
>   - les contacts : adresse désinscrite, changement d'adresse, trace au retrait, essai ;
>   - `visibilitychange` limité à la rubrique ouverte.
>
>   Les deux fichiers de test gardent 17 tests et 101 assertions, et 41 tests et 172 assertions. Seul le
>   harnais a changé.
> - **Mon compte.** L'utilisateur est relu par `getUser`, avec la session en repli. Les refus passent
>   avant tout appel, le mot de passe actuel est vérifié avant le changement, les champs sont vidés et les
>   boutons rendus (le `try/finally` corrige l'ancien bouton bloqué sur une exception).
> - **Traductions.** 246 clés `reglages.*` dans chaque langue, avec les mêmes variables dans les trois.
>   Les pluriels ICU sont corrects en fr, en et es (`n_biens`, `essai_envoye`), les `\n\n` des
>   confirmations sont conservés, et aucune clé utilisée ne manque (familles construites comprises,
>   `common.loading` et `nav.*`). Les textes français reprennent ceux d'avant, aux écarts du constat 7
>   près.
> - **CSS / V5.**
>   - Tous les `var(--…)` existent dans les feuilles du socle V5.
>   - Aucune collision avec les classes génériques du socle : celles d'avant (`.row`, `.btn`, `.card`,
>     `.tab`) ne sont plus redéfinies par la page.
>   - `[hidden]` est effectif, et le test de masquage du dépôt est vert.
>   - `data-vue` ne prend que deux valeurs, qui cachent chacune exactement l'une des deux zones, et le
>     Retour est visible jusqu'à 899 px.
>   - Aucun hexa, aucun emoji, aucune forme SVG dessinée. Les icônes existent dans le sprite. La barre du
>     bas (z-index 10) reste sous la fenêtre de profil (40).
> - **Tests mis à jour.**
>   - `pages-ids` est renforcé : clé dans la page **et** valeur française.
>   - `cache-ecran` vise le bon bloc, et `reglages-v5` vérifie en plus l'ordre fetch → purge → signOut.
>   - `pages-non-delegables` range `compte.html` hors périmètre. C'est justifié : un renvoi pur, sans
>     session ni geste, vérifié par `reglages-v5`.
> - **`vercel.json`.** La redirection `/pages/compte` suit le précédent `/pages/biens-nouveau`, et
>   `compte.html` garde un repli `meta refresh` + `location.replace`.
> - **Budget.** Un appel métier par rubrique ouverte, zéro sur la liste au téléphone (hors lecture de
>   `requireAuth`, voir 8d).
> - **Remarque sans conséquence.** `dateCourte` et `I18n.date` lèvent une exception sur une date
>   invalide, là où l'ancienne page affichait « Invalid Date ». Les dates viennent de colonnes horodatées
>   du serveur, ou valent `null`, qui est géré.

### Suite donnée

| Constat | Gravité | Correctif | Test |
|---|---|---|---|
| 1 | sécurité (portée faible) | drapeau `pret`, vrai seulement après la garde et `requireAuth` ; `ouvrirRubrique`, le retour et `popstate` ne font rien avant ; des dictionnaires en panne n'empêchent plus la garde | « tant que la garde n'a pas rendu la main, AUCUN geste ne lit rien » (ordinateur et téléphone), « des dictionnaires en panne n'empêchent pas la garde » — rouges contre `70f45859` |
| 2 | mineur | `montrerListe` referme la fenêtre d'un profil | « le retour referme la fenêtre d'un profil » — rouge contre `70f45859` |
| 3 | mineur | écoute de `matchMedia` : un écran qui s'élargit sans rubrique ouvre Équipe | « un téléphone qui devient large » (le banc sait élargir) — rouge contre `70f45859` |
| 4 | mineur | `#msg` sort du volet, au-dessus des rubriques | « le message se voit dans les deux vues » — rouge contre `70f45859` |
| 5 | mineur | `aria-live` retiré du volet | — |
| 6 | mineur | Ctrl, Cmd, Maj, Alt ou un autre bouton : le lien fait ce qu'un lien fait | « Ctrl ou Cmd + clic » — rouge contre `70f45859` |
| 7 | mineur | phrase des prestataires reformulée ; sous-titre, exemple d'adresse et mises en gras rétablis ; anglais : « Account holder », « listing(s) » partout | le mot à taper est vérifié en `<strong>` |
| 8a | mineur | le test textuel reste, doublé du test comportemental du constat 1 | — |
| 8b | mineur | — (l'échappement tenait) | « aucune balise injectée par un profil, un bien ou un appareil » : garde de NON-RÉGRESSION, vert contre `70f45859`, éprouvée par trois mutations (un `esc` retiré, un nom de bien en HTML) qui le font rougir |
| 8c | mineur | le test vérifie la relecture (`etatServeur` ×2) | — |
| 8d | mineur | pronostic corrigé au §4.1, point 8 | — |
| 8e | mineur | — | les deux règles de la vue téléphone lues dans la source : garde de non-régression, éprouvée par mutation (règle retirée → rouge) |

Le constat 1 est de sécurité : ses correctifs ont droit à UNE re-relecture,
limitée à leur diff (règle « une review par commit »).

## 10. Relecture 2 — re-relecture des correctifs (agent distinct, 8 décembre 2026) — rapport mot pour mot

Arbre `/home/claude/hotesmart-reglages`, branche `reglages-v5`, plage
`70f45859519cad8c9ca38a95ab1599fa36e51e1a..60e472ba35a952c1c806f1c0ab5afeb1cd31a456`
(le diff des correctifs seulement). C'est la re-relecture unique due au
constat de sécurité : elle le confirme fermé. Ses constats se corrigent sans
nouvelle relecture (règle « une review par commit »).

> # Relecture 2 — Réglages V5, étape 1 (re-relecture des correctifs)
>
> - Arbre lu : `/home/claude/hotesmart-reglages`
> - Branche : `reglages-v5`
> - HEAD lu : `60e472ba35a952c1c806f1c0ab5afeb1cd31a456` (`git rev-parse HEAD`)
> - Plage relue : `70f45859519cad8c9ca38a95ab1599fa36e51e1a..60e472ba35a952c1c806f1c0ab5afeb1cd31a456`
> - Fichiers de la plage (7) : docs/specs/spec-reglages-v5.md, pages/settings.html, shared/i18n/{fr,en,es}.json,
>   tests/outils/banc-reglages.js, tests/reglages-v5.test.js.
> - Aucun fichier de l'arbre n'a été modifié. Les expériences ont tourné sur deux copies faites par `git archive`
>   dans `/tmp/rr2` : `tete` (60e472ba), et `avant` (60e472ba, avec la page et les trois dictionnaires de 70f45859).
>
> Bilan : **le constat 1 est fermé**. Aucune lecture réseau ni aucun geste d'écriture ne peut partir avant `pret`.
> Aucun nouveau constat de sécurité. Une régression de portée faible vient du correctif du constat 2 (constat 1
> ci-dessous). Cinq constats mineurs.
>
> ---
>
> ## Constats
>
> ### 1. RÉGRESSION (portée faible) — le retour du téléphone pendant « Désactiver » affiche une erreur technique et laisse la liste périmée
>
> **Où.** `pages/settings.html:489` : `montrerListe` appelle maintenant `fermer()`, qui met `edite` à `null` (`:938`).
> `pages/settings.html:911-917` : le gestionnaire de `btn-activite` relit `edite.active` **après** l'`await`
> (`:915`).
>
> **Scénario mesuré** (banc, téléphone). Équipe, puis « Modifier » sur un profil actif, puis « Désactiver » et
> confirmer. Pendant la requête, on fait le retour du téléphone, puis le serveur répond.
> - À `60e472ba` : `#msg` affiche « Cannot read properties of null (reading 'active') », et ce message est
>   visible dans la vue liste, puisqu'il est désormais hors du volet. La liste n'est pas relue (0 relecture).
>   Quand on rouvre Équipe, le profil désactivé est encore affiché « Actif ».
> - À `70f45859` : le même geste affichait « Profil désactivé. » et relisait la liste (1 relecture).
>
> Le même défaut existait déjà par « Annuler » ou par un clic sur le fond de la fenêtre pendant la requête. Il est
> mesuré identique aux deux SHA. Le correctif lui ouvre un troisième chemin, le plus naturel au téléphone.
>
> **Correction.** Lire l'état avant l'appel : `const etaitActif = edite.active, id = edite.id`, puis n'utiliser que
> ces deux constantes après l'`await`. Cela ferme les trois chemins.
>
> ### 2. MINEUR — après une création, la fenêtre d'un profil se rouvre par-dessus la liste
>
> **Où.** `pages/settings.html:966-972` : après `creer`, puis `charger()`, `ouvrir(frais)` rouvre la fenêtre sans
> regarder la rubrique affichée.
>
> **Scénario mesuré** (banc, téléphone). Équipe, puis « Ajouter » et « Enregistrer ». On fait le retour avant la
> réponse : la vue passe à `liste` et la fenêtre se ferme (correctif du constat 2). À la réponse, la vue reste
> `liste` et la fenêtre se rouvre sur « Ana B », avec « Profil créé. ». C'est l'état que le constat 2 voulait
> supprimer. On peut le juger utile, puisque le lien à copier est là, mais il n'est pas voulu.
>
> **Correction.** Ne rouvrir que si `rubriqueActive === 'equipe'`. Sinon, le message « Profil créé » suffit : il est
> désormais visible dans la liste. Ou bien garder ce comportement et l'écrire.
>
> ### 3. MINEUR — la garde ne passe pas quand le script des traductions manque, et son titre est une clé brute quand les dictionnaires manquent
>
> **Où.** `pages/settings.html:1424-1427` et `:1459-1462`.
>
> - **`window.I18n` absent** (le script des traductions ne s'est pas chargé). Le `try` de `:1424` absorbe
>   l'erreur, mais `:1427` évalue `t('reglages.titre')`, donc `I18n.t`. Cela lève une `ReferenceError` avant
>   l'appel de la garde. Le `catch` de `:1461` rappelle ensuite `t`, ce qui donne un rejet non traité et aucun
>   message.
>   - Mesuré sur une copie du banc sans le module de traduction, à l'ordinateur et au téléphone : `gardes = 0`, et
>     `appels = []` après trois clics et un `popstate`.
>   - Ce n'est donc **pas** un défaut de sécurité, car `pret` reste faux et la page est inerte. Mais le
>     commentaire de `:1421` (« des dictionnaires en panne n'empêchent pas la garde ») ne couvre que le rejet
>     d'`I18n.init`, pas l'absence d'`I18n`.
> - **Dictionnaires en panne, `I18n` présent.** La garde reçoit `nomPage = "reglages.titre"` (mesuré). Sur un
>   compte basculé, la page de refus afficherait donc « reglages.titre concerne votre propre compte ». La
>   relecture 1 proposait un `nomPage` de repli, et il n'a pas été posé.
>
> **Correction.** Calculer le nom dans un `try`, et passer `undefined` quand la traduction est absente. La garde
> prend alors son propre libellé par défaut, sans texte en dur dans la page :
> `let nomPage; try { const n = t('reglages.titre'); if (n !== 'reglages.titre') nomPage = n } catch {}`.
> Protéger de la même façon le `t` du `catch` final.
>
> ### 4. MINEUR (ergonomie) — un toucher sur une rubrique pendant la garde est perdu
>
> **Où.** `pages/settings.html:533-535` : `ev.preventDefault()` est appelé, puis `ouvrirRubrique` sort sur
> `!pret`.
>
> **Scénario mesuré** (banc, garde qu'on libère à la main). On touche « Notifications » pendant la garde :
> `defaultPrevented = true` et aucun appel, ce qui est juste. Une fois la garde passée :
> - au téléphone, la vue reste `liste` et rien ne s'ouvre ;
> - à l'ordinateur, c'est Équipe qui s'ouvre, pas Notifications.
>
> La fenêtre de temps comprend la garde (le contexte de compte, sur cache froid) puis `requireAuth`. Au
> téléphone, la liste est déjà affichée avec ses libellés pendant ce temps, puisque les dictionnaires sont
> appliqués avant la garde. Le toucher semble donc ignoré.
>
> **Correction.** Mettre `if (!pret) return` **avant** `ev.preventDefault()`. Le lien fait alors sa navigation
> native vers `/settings?onglet=…`, c'est-à-dire un nouveau chargement qui repasse par la garde, et aucune lecture
> ne peut partir de cette page-ci. Autre solution : mémoriser la rubrique demandée et l'ouvrir à la fin d'`init`.
>
> ### 5. MINEUR (tests) — trois assertions qui ne mordent pas, ou moins que leur titre
>
> - a. `tests/reglages-v5.test.js:359-360` : les assertions `__pirate === undefined` ne peuvent jamais rougir dans
>   ce banc.
>   - Le banc tourne en jsdom `runScripts: 'outside-only'`, donc les gestionnaires en attribut ne s'exécutent
>     pas, et les images ne se chargent pas.
>   - Mesuré : avec `esc` retiré sur le nom d'un appareil, 1 `<img>` est injectée et `__pirate` reste
>     `undefined`. Un `onclick` en attribut n'est pas exécuté non plus.
>   - Ce qui mord réellement, c'est le compte des `<img>`. Il rougit sur six mutations (voir plus bas).
>   - Retirer ces deux lignes, ou les remplacer par `qq('[onerror]').length === 0`.
> - b. `tests/reglages-v5.test.js:385-395` (constat 8e) : le test rougit si l'une des deux règles disparaît, si la
>   règle du Retour disparaît, ou si `data-vue` prend une troisième valeur (quatre mutations, toutes rouges). Mais
>   il reste **vert** si l'on **ajoute** une règle qui cache aussi la liste, par exemple
>   `.rgl[data-vue="liste"] .rgl-rubriques { display: none; }`, dans le `@media` comme en dehors (mesuré). Son
>   titre (« JAMAIS cachées toutes les deux ») promet plus que ce qu'il vérifie. Pour le tenir, il faut aussi
>   exiger que les seules règles `display: none` qui visent `.rgl-volet`, `.rgl-rubriques` ou `.rgl-tete` sous
>   `data-vue` soient les deux attendues.
> - c. `tests/reglages-v5.test.js:451-464` ne fixe pas `pret` **après** `requireAuth`. Avec la mutation qui pose
>   `pret` entre la garde et `requireAuth`, le test reste vert. C'est sans conséquence de sécurité, puisque la
>   garde est déjà passée, mais le commentaire de `pages/settings.html:470` annonce cet ordre.
>
> ### 6. MINEUR (textes)
>
> - `pages/settings.html:290` et `shared/i18n/fr.json:2138` (`reglages.supp_definitive`) : c'est la **phrase
>   entière** qui passe en gras. L'ancienne page ne mettait en gras que le mot « définitive ». Le choix se défend,
>   puisque la place du mot change selon la langue. Mais l'inventaire (`docs/specs/spec-reglages-v5.md:232`) dit
>   « « définitive » … en gras : conservés ». Il faudrait écrire « la phrase “Cette action est définitive.” en
>   gras ».
> - `shared/i18n/es.json:2137` : « usted@email.com » est inhabituel en espagnol. « nombre@ejemplo.com » est plus
>   naturel. C'est purement cosmétique.
>
> ---
>
> ## Vérifié et trouvé correct
>
> **Constat 1, chemins avant `pret`.** Inventaire complet des gestionnaires posés au chargement du module.
> - Rubriques (`:528`), Retour (`:538`), `popstate` (`:545`) et écouteur `matchMedia` (`:480`) : tous sont arrêtés
>   par `pret`, directement ou par `ouvrirRubrique` (`:496`).
> - `visibilitychange` (`:1357`) exige `rubriqueActive === 'notifications'`, qui ne peut être posé que par
>   `ouvrirRubrique`.
> - Mon compte (mot de passe, e-mail, déconnexion, suppression), Équipe (`btn-ajouter`, `#liste`) et tous les
>   boutons `n-*` vivent dans `#zone-compte`, `#zone-equipe` ou `#zone-notifications`, qui sont `hidden`. Seul
>   `ouvrirRubrique` les découvre (et `afficherZonesEquipe`, qui exige `rubriqueActive === 'equipe'`). Ces
>   éléments sont donc ni cliquables ni focalisables.
> - La fenêtre d'un profil est en `display: none` sans `.open` (`:81-82`), et seul `ouvrir` l'ouvre.
> - `i18n:changed` n'est posé qu'après `pret`.
> - Quand la garde refuse, elle ne rend jamais la main et remplace le corps de la page. `pret` reste faux, et les
>   écouteurs restés sur `window` ne font rien.
> - Quand `requireAuth` ne trouve pas de session, il rend `null`, et `pret` reste faux.
> - Entre `pret = true` et l'ouverture de la rubrique dans `init`, rien n'est attendu (pas d'`await`) : aucun
>   entrelacement n'est possible.
> - Si `I18n.init` ne se termine jamais, la page reste inerte (échec fermé).
>
> **Dictionnaires.** Quand `I18n.init` rejette (503 sur tous les dictionnaires, comme dans le banc), la garde est appelée
> (`gardes = 1`) et la page fonctionne en mode dégradé, avec des clés brutes. Seule réserve : le constat 3.
>
> **Tests du constat 1, éprouvés contre le code d'avant** (copie `avant`, nouveau banc) :
> - le test « tant que la garde n'a pas rendu la main » rougit avec
>   `['auth.getUser', 'membres.list', 'push.etatServeur']`, pour la bonne raison : `gardes === 1` est vérifié,
>   donc on est bien dans la fenêtre de la garde et non dans celle des dictionnaires ;
> - le test « dictionnaires en panne » rougit avec `gardes = 0` ;
> - mutations sur la tête : la condition retirée d'`ouvrirRubrique` rend rouge, `pret` posé avant la garde rend
>   rouge, et le `try` des dictionnaires retiré rend rouge.
>
> **Autres tests ajoutés, rouges contre `70f45859`, chacun pour sa raison** : constat 2 (fenêtre restée ouverte),
> constat 3 (volet vide après l'élargissement), constat 4 (`#msg` dans le volet), constat 6 (`defaultPrevented`),
> et `<strong>` autour du mot à taper. Le test 8c vérifie bien deux `etatServeur`.
>
> **Test d'injection 8b.** Il est vert contre `70f45859`, ce qui est attendu pour une garde de non-régression. Il
> rougit sur six mutations : `esc(nom)` retiré dans `ligneProfil`, `esc(p.email)` retiré, `esc(p.id)` retiré
> dans `data-ouvrir`, `esc` retiré sur le nom d'un appareil, le nom d'un bien en `insertAdjacentHTML`, et
> `p-titre` en `innerHTML`. Réserve : 5a.
>
> **Écouteur `matchMedia`.** Il n'agit que si l'écran devient large, sans rubrique active, et après `pret`. Au
> téléphone, la vue liste ne peut pas porter la fenêtre d'un profil (sauf la course du constat 2). La bascule
> large → étroit ne fait rien. Le zoom d'un ordinateur repasse par le même chemin, comme attendu. Le
> `replaceState(history.state, …)` ne casse pas le Retour ensuite : s'il y a un état `rgl`, `history.back()`, sinon
> la liste.
>
> **`montrerListe` qui ferme la fenêtre.** Un brouillon de droits non enregistré est perdu sans confirmation. C'est
> le comportement d'« Annuler » et de l'ancienne page, où le retour quittait la page : ce n'est pas une
> régression. Les courses en vol sont décrites aux constats 1 et 2. `btn-voir`, `btn-regen` et la modification d'un
> profil existant n'utilisent pas `edite` après leur `await` : aucun défaut.
>
> **Message hors du volet.** `.page` est une colonne flex, et `#msg`, caché par `[hidden]`, n'ajoute pas d'écart.
> Au téléphone, il reste visible dans les deux vues : la vue « rubrique » ne cache que `.rgl-tete` et
> `.rgl-rubriques`. `role="status"` est conservé, et `aria-live` est retiré du volet.
>
> **Ctrl, Cmd, Maj, Alt ou un autre bouton.** Le `return` passe avant `preventDefault`. Un clic au clavier (Entrée)
> ou au doigt a `button === 0`, et ouvre toujours la rubrique sur place.
>
> **Mot de confirmation avec `\u0000`.** `t()` substitue la valeur non nulle, et chaque phrase (fr, en, es) ne
> contient `{mot}` qu'une fois. Le découpage donne bien « Tapez », puis `<strong>SUPPRIMER</strong>`, puis « en
> majuscules pour confirmer ». `replaceChildren` crée des nœuds texte (aucune injection). Le contrôle
> (`del-confirm.value !== t('reglages.supp_mot')`) et le `placeholder` sont inchangés et cohérents. Une phrase sans
> `{mot}` afficherait la phrase suivie du mot, sans plantage.
>
> **Textes.**
> - Les trois clés neuves sont présentes une seule fois dans chaque langue. Il y a 249 clés `reglages.*` par
>   langue, sans doublon brut dans les fichiers, avec les mêmes variables dans les trois, et le contrôle des
>   dictionnaires du dépôt est vert (2137 clés).
> - Le sens est conservé : prestataires (phrase entière, puis lien « Gérer les prestataires »), « Account
>   holder », et « listing(s) » partout dans `reglages.*` en anglais (aucun « propert… » restant).
> - Les clés modifiées ne sont utilisées que par `pages/settings.html`.
>
> **Spec.**
> - Le §9 est identique, au caractère, au rapport de la relecture 1.
> - Le pronostic du §4.1, point 8 est juste : 10 − 3 + 1.
> - Le tableau « Suite donnée » est conforme à ce qui est mesuré, aux réserves 3, 5a et 5b près.
>
> **Exécution.**
> - Sur la tête, `tests/reglages-v5.test.js` passe à 31 sur 31.
> - Dans la copie, les onze fichiers de tests qui lisent la page ou montent le banc, plus le test de masquage
>   `[hidden]`, passent à 221 sur 221.
> - À l'horloge décalée J+60 et J+400, les trois fichiers qui montent le banc passent à 89 sur 89.

### Suite donnée

| Constat | Gravité | Correctif | Test (rouge contre `60e472ba` sauf mention) |
|---|---|---|---|
| 1 | régression faible | Désactiver et Renouveler lisent le profil AVANT l'appel | « Désactiver, puis la fenêtre fermée avant la réponse » |
| 2 | mineur | après une création, la fenêtre ne se rouvre que si Équipe est à l'écran | « un retour à la liste pendant une création » |
| 3 | mineur | titre de la garde calculé à part : sans traduction, `undefined` (titre par défaut de la garde) ; le message d'échec final protégé | « des dictionnaires en panne » : titre `undefined`, et le script des traductions absent |
| 4 | mineur | avant la garde, le clic n'est plus empêché : le lien recharge la page sur la rubrique | « tant que la garde n'a pas rendu la main » : le clic n'est pas `defaultPrevented` |
| 5 | mineur | assertions `__pirate` retirées (jsdom ne charge pas les images) ; le test CSS refuse toute AUTRE règle qui cacherait la liste ou le volet ; un test fixe qu'aucune rubrique ne s'ouvre sans session | gardes de non-régression (vertes contre `60e472ba`) |
| 6 | mineur | seul « définitive » est en gras (phrase traduite avec `{fort}`) ; espagnol : `nombre@correo.com` | le gras est vérifié mot pour mot |

