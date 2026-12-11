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

- **Q6 — Où s'ouvre l'assistant de connexion des plateformes, une fois la carte
  « Mes plateformes » retirée** (question née du code, 8 décembre 2026 : la
  carte n'était pas « sans fonction » — le bouton « Connecter » de la fiche d'un
  logement mène à `/pages/connexions?bien=…`, et le retour de secours de la
  connexion Airbnb revient sur `/pages/connexions?airbnb_return=1`).
  **Tranchée le 8 décembre 2026 : comme aujourd'hui.** La fiche renvoie vers
  Réglages › Connexions, qui ouvre l'assistant directement, sans afficher de
  liste ; le retour Airbnb y revient aussi.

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

## 11. Étape 2a — Connexions (branche `reglages-v5-etape2`, partie de `reglages-v5`)

L'étape 2 se coupe en deux sous-lots, chacun avec sa relecture et sa
recette : **2a Connexions**, **2b Abonnement** (domaine argent, recette avec
Thierry juste après le merge).

### 11.1 Inventaire, carte par carte

| Élément | Source | Sort | Raison |
|---|---|---|---|
| Beds24 : les 4 étapes, le code d'invitation à usage unique, « Connecter », l'état, l'information sur le jeton de renouvellement, le texte « expire après 24 h », « Renouveler le jeton », le lien vers l'API Beds24 | `/connexions` | conservé | D3 |
| Brevo : « une seule clé, deux usages » (SMS facturés sur le compte Brevo de l'hôte, e-mails des réservations directes), les 4 étapes, la clé masquée, « Enregistrer », la bascule « Activer l'envoi SMS » | `/connexions` | conservé | D3 |
| Brevo : l'expéditeur des e-mails voyageur — liste des expéditeurs VÉRIFIÉS lue chez Brevo, jamais un champ libre ; les quatre aides (Brevo n'a pas répondu, aucun expéditeur, l'adresse enregistrée n'est plus vérifiée, l'adresse par défaut) ; « gérer mes expéditeurs » ; l'encadré « Où arrivent les réponses de vos voyageurs » | `/connexions` | conservé | ces garde-fous viennent de reviews ; aucun n'est retiré |
| Brevo : « Derniers SMS envoyés » — les 50 derniers, filtre par logement, « Actualiser », compteurs total / envoyés / erreurs, et pour chaque SMS : numéro, date et heure, message, statut, contexte, logement, erreur | `/apps/sms` | **déplacé en lecture** | Q2 bis. Deux corrections : le nom du logement vient du compte (l'ancienne page codait en dur deux noms), et tout est échappé (l'ancienne page injectait le message tel quel dans la page) |
| Seam : les étapes, l'état, la clé (`seam_`) et la bascule « Activer les serrures » ; les serrures supportées (Igloo Home, Nuki, Yale, August, Schlage, Tedee…) et le tarif de Seam (gratuit jusqu'à 1000 appels par mois), repris tels quels | `/connexions` (état, étapes) et `/apps/serrures` (clé, bascule, serrures, tarif) | **regroupés ici** | D3 et Q1. `/apps/serrures` garde sa propre saisie jusqu'à l'étape 3, qui la retire avec le reste de la page. Serrures et tarif ajoutés après la relecture 1 (constat 12) |
| Stripe des réservations directes : l'état (connecté, mode réel ou test, webhook manquant, les 4 derniers caractères de la clé), le guide en 5 étapes avec les 4 droits exacts, le champ `rk_` qui refuse une `sk_` avant l'envoi, « Connecter », « Remplacer la clé » / « Annuler », « Déconnecter » (avec confirmation), et le repli « webhook manuel » (adresse, événements, secret `whsec_`) | `/apps/reservation-directe/paiements` | **déplacé** | Q3. La clé ne se réaffiche jamais, comme avant |
| « Mes plateformes » : la liste des logements | `/connexions` | **retirée** | Q5 |
| « Mes plateformes » sans aucun logement : « Créez d'abord un bien » | `/connexions` | **déplacé** sur `/logements` vide : « Relier Airbnb ou Booking.com » mène à la création d'un logement, et l'aide le dit | décision de Thierry du 8 décembre 2026 (relecture 1, constat 1) |
| « Mes plateformes » : `?bien=<id>` ouvre l'assistant sur ce logement, et le dit s'il ne le connaît pas ; `?airbnb_return=1` reprend la connexion Airbnb | `/connexions` | **conservés, sans la liste** | Q6. Le lien de la fiche (`shared/logement-fiche.js`) et le retour Airbnb (`pages/airbnb-retour.html`) pointent désormais `/settings?onglet=connexions&…` |
| La fenêtre « EN SOMMEIL » (cadre Channex brut, `/api/channel-connect`) | `/connexions` | non reprise | aucun bouton ne l'ouvrait ; l'endpoint reste, et le code reste dans l'historique pour une réactivation |
| « Stripe — Bientôt », « Airbnb — Bientôt » | `/connexions` | retirées | Q5 |
| `/connexions`, `/pages/connexions` | — | **renvoi** vers `/settings?onglet=connexions`, en gardant `bien` et `airbnb_return` | une seule page pour ces réglages |
| `/apps/reservation-directe/paiements` | — | **renvoi** vers `/settings?onglet=connexions#stripe` | Q3 |

L'assistant lui-même (`components/connexions.js`, `airbnb-connect.js`,
`booking-connect.js`) ne change pas. Il dessine avec les variables de l'ancien
socle ; la page lui fournit leur équivalent V5, limité à ses trois fenêtres.

### 11.2 Case performance

1. **Un écran = un endpoint d'écran : `/api/ecran/connexions`.** Une seule
   lecture de la ligne `api_keys` porte les états de Beds24, Brevo et Seam ;
   en parallèle : `stripe_accounts`, les 50 derniers `sms_logs`, et les noms des
   logements du compte. Les états viennent des MÊMES fonctions que les
   endpoints d'origine (`lib/connexions/etat.js`), pour qu'ils ne divergent pas.
   Deux appels restent à part, et c'est voulu : la liste des expéditeurs
   Brevo (un appel à Brevo lui-même, lent, et seulement si Brevo est
   configuré : elle arrive après le premier affichage) et `/api/channel-property`
   (seulement quand `?bien=` est dans l'adresse).
2. **Donnée non urgente** : sans objet (des états de configuration, lus tels
   quels).
3. **Cache navigateur** : aucun. Des réglages qu'on modifie sur place, et l'état
   d'un compte de paiement (interdit de cache).
4. **`private, no-store` avant le premier refus** : posé en tête du nouvel
   endpoint, avant le 405 (test).
5. **Fichiers statiques** : le module de la rubrique (`shared/reglages-connexions.js`)
   suit le régime des autres modules partagés (revalidés à chaque chargement,
   pas de cache long sans version).
6. **1000 lignes** : `sms_logs` est borné à 50 (comme avant) ; les logements
   d'un compte restent loin de 1000.
7. **Budget** : la rubrique coûte 1 appel (l'écran), plus 1 si Brevo est
   configuré (les expéditeurs) ; l'endpoint fait 4 requêtes, portées par
   `Server-Timing`. Un test compte les appels de la rubrique
   (`tests/reglages-connexions.test.js`) ; pour les requêtes, le test ne
   vérifie que la présence de l'en-tête, et leur nombre se lit en recette
   (corrigé après la relecture 1, constat 10 : la phrase disait « un test
   compte les deux »).
8. **Mesure AVANT** (production, 8 décembre 2026, Resource Timing) :
   `/connexions` 14 appels, 42 142 octets, 594 ms ; `/apps/reservation-directe/paiements`
   12 appels (2 `/api`, 10 Supabase), 21 163 octets, 549 ms. **APRÈS**
   (staging, 9 décembre 2026, mêmes conditions, `/settings?onglet=connexions`
   rechargée) : **2 appels** — `onboarding_state` (`requireAuth`) et
   `/api/ecran/connexions` (1 211 octets ; `Server-Timing` : **6 requêtes**,
   291 ms côté serveur) —, contre 14 et 12 sur les deux anciennes pages ;
   chargement 339 ms, dernier appel terminé à 973 ms. Le document `/settings`
   (28 613 octets en brotli) est commun aux cinq rubriques (§4.1, point 8).

### 11.3 Sécurité

- L'endpoint d'écran est réservé au titulaire du compte (`contexteDEcran` puis
  `estTitulaireDuCompte`) : les cinq pages d'origine étaient non délégables.
- Il ne rend AUCUNE valeur secrète : des booléens (« configuré », « activé »),
  l'adresse de l'expéditeur, et pour Stripe le seul rendu public existant
  (`etatPublic` : mode, 4 derniers caractères, état du webhook).
- Les écritures restent sur leurs endpoints, avec leurs gardes, inchangées.


### 11.4 Ce qui change à l'écran sans changer de fonction

Trois corrections, faites en reprenant les textes, et dites ici pour qu'aucune
ne passe pour un oubli :

- **L'aide de l'expéditeur ne dit plus que les réponses arrivent dans la boîte
  mail.** L'ancienne aide l'affirmait, alors que l'encadré juste en dessous —
  et le circuit réel depuis l'inbound-email — dit l'inverse : les réponses
  arrivent dans la messagerie, avec une copie par e-mail. La phrase périmée est
  retirée ; l'encadré reste.
- **« Attention : » remplace le symbole ⚠** dans les étapes Beds24 et Stripe
  (règle V5 : aucun emoji).
- **« Webhook manquant » ne s'affiche plus quand le webhook a été créé à la
  main.** L'ancienne page l'affichait pour tout état autre qu'« automatique »,
  donc aussi pour « manuel » — l'hôte qui avait suivi le repli lisait encore
  qu'il manquait.

Deux défauts des anciens écrans ne sont pas repris : la bascule SMS de Brevo
qui affichait « Connecté » et « SMS activé » sans clé (le serveur l'accepte),
désormais inerte tant que la clé manque ; et l'historique des SMS qui injectait
le message tel quel dans la page. Les deux sont tenus par un test
(`tests/reglages-connexions.test.js`).

⚠ **Correction (relecture 1, constat 11)** : une première version de ce
paragraphe disait que la bascule Seam de l'ancien écran affichait « Serrures
activées » quand le serveur refusait. C'est faux : `/apps/serrures` lisait déjà
la réponse. La rubrique la lit aussi ; ce n'est pas une correction. Le message
du commit `b36846ac` porte encore cette affirmation, et ne se corrige pas.

### 11.5 Ce que l'étape 2a laisse à l'étape 3

- Le menu ≡ garde son entrée provisoire « Connexions » vers `/connexions`, qui
  renvoie à la rubrique ; l'étape 3 retire la section Outils.
- `/apps/serrures` garde sa propre saisie de clé jusqu'à l'étape 3 (le code
  d'accès manuel part sur la fiche du logement, Q1).
- `/apps/sms` reste en service jusqu'à l'étape 3 (retrait de l'envoi manuel, Q2).
- `components/sidebar.js` (ancien menu) pointe encore `/connexions` et
  `/apps/reservation-directe/paiements` : les deux renvoient à la rubrique.
  Son entrée « Booking & Airbnb » arrive donc sur une rubrique sans Airbnb ni
  Booking ; l'étape 3 la retire avec l'ancien menu.

### 11.6 Recette du 9 décembre 2026 (staging, avec Thierry, captures montrées)

Conformes : les quatre cartes (Beds24, Brevo et les derniers SMS, Seam,
Stripe en mode test, clé par ses quatre derniers caractères), le lien
« Connecter Brevo » qui ouvre la rubrique sur place, le lien « Connecter mes
plateformes » de la fiche d'un logement (l'assistant s'ouvre sur ce logement),
et le téléphone. Les champs de clé (Beds24, Brevo, Seam) n'étaient pas
pré-remplis par Chrome (relecture 1, constat 13). Deux défauts, corrigés sur
cette branche (règle 8, `27764d56`) :
- « Connecter Brevo » ouvrait Connexions **à la hauteur des Notifications**,
  au milieu de la carte Brevo, titre caché : la rubrique s'ouvre en haut
  (étape 1), puis sur la carte Brevo ; `#brevo` dans l'adresse fait de même,
  comme `#stripe`.
- Au téléphone, le menu des logements des derniers SMS **dépassait de sa
  carte** (il prend la largeur du nom le plus long) : `max-width: 100%`.

**Restent pour la production, après le go** (staging ne peut pas les
montrer) :
- le contenu de la fenêtre de connexion des plateformes : le logement de test
  pointe vers une propriété fictive (`STG-BIEN-1`), et le partenaire répond
  502 à `/api/channel-mapping` — code inchangé par ce lot
  (`components/connexions.js`) ; en production, sur La bulle, ouvrir la
  fenêtre et la refermer sans rien changer ;
- le retour d'Airbnb quand la fenêtre est bloquée ;
- le nom du logement des anciens SMS après une bascule de référence
  (relecture 1, constat 13) : staging n'a aucun SMS.

## 12. Étape 2a — Relecture 1 (agent distinct, 8 décembre 2026) — rapport mot pour mot

> # Relecture 1 — Réglages V5, étape 2a (Connexions)
>
> - Arbre lu : `/home/claude/hotesmart-reglages-2`
> - Branche : `reglages-v5-etape2`
> - HEAD lu : `b36846ac5e18be60b9e601bcbafff5b2bd1d3150` (`git rev-parse HEAD`)
> - Plage relue : `b07ba4bd12bffd1fe4332c00d0790452a41954a5..b36846ac5e18be60b9e601bcbafff5b2bd1d3150`
>   (3 commits : `1ccb8e08` spec, `1e9a727b` endpoint d'écran, `b36846ac` rubrique)
> - Fichiers de la plage (33) : api/beds24-setup.js, api/ecran/connexions.js, api/serrures.js, api/sms.js,
>   api/stripe-hote.js, apps/reservation-directe/paiements.html, docs/specs/spec-reglages-v5.md,
>   lib/connexions/etat.js, pages/airbnb-retour.html, pages/connexions.html, pages/settings.html,
>   shared/i18n/{fr,en,es}.json, shared/logement-fiche.js, shared/logements-liste.js,
>   shared/reglages-assistant.js, shared/reglages-connexions.js, et 16 fichiers de tests
>   (dont tests/outils/banc-reglages.js).
> - Aucun fichier de l'arbre n'a été modifié. Les vérifications de comportement ont tourné sur le banc
>   de la page (`tests/outils/banc-reglages.js`), par un script passé sur l'entrée standard, sans fichier.
> - Tests lancés, fichier par fichier : reglages-connexions, connexions-ecran, bascule-logements-v5,
>   reglages-v5, pages-non-delegables, expediteur-email, cache-prive-endpoints, garde-colonne-selectionnee,
>   ecrans-sans-biens-archives, notifications-contacts-ecran, migration-adressage-provider,
>   logements-liste-dom, logements-page-dom, logement-fiche-dom, inbound-email, masquage-hidden,
>   i18n-parametres, i18n-doublons, i18n-version, require-se-resout, accueil-rapide,
>   info-manquante-regles, stripe-hote : **730 tests, 0 rouge**.
>
> Bilan : **aucun constat de sécurité.** Un constat de fonction à trancher par Thierry (un lien « Relier
> Airbnb ou Booking.com » qui ne mène plus à rien), quatre défauts de comportement (tous mesurés sur le
> banc, deux hérités de l'ancienne page), quatre constats de tests et quelques mineurs.
>
> ---
>
> ## Constats
>
> ### 1. FONCTION (décision produit) — « Relier Airbnb ou Booking.com » mène à une rubrique sans Airbnb ni Booking
>
> **Où.** `shared/logements-liste.js:495` (état vide de /logements, bouton `logements.vide_connecter` =
> « Relier Airbnb ou Booking.com »). Aussi l'ancien menu : `components/sidebar.js:94`, entrée
> « Booking & Airbnb » vers `/connexions` (hors plage, mais son renvoi est dans la plage).
>
> **Ce qui se passe.** Un hôte sans aucun logement clique « Relier Airbnb ou Booking.com ». Il arrive sur
> Réglages › Connexions, sans `?bien=`. La rubrique montre Beds24, Brevo, Seam et Stripe : le mot
> Airbnb ou Booking n'y apparaît nulle part, et rien n'est dit. Avant, `/pages/connexions` montrait la
> carte « Mes plateformes (Booking, Airbnb…) ». Sans bien éligible, elle disait « Aucun bien éligible
> pour le moment. Créez d'abord un bien » avec un lien vers `/logements/nouveau`.
>
> Q5 retire la carte, et Q6 ne garde que `?bien=` et `?airbnb_return=1`. Ce lien-là n'est couvert ni
> par Q6 ni par l'inventaire §11.1 : le commit le cite seulement parmi les liens retargetés.
>
> **Proposition.** À trancher par Thierry : pointer ce bouton vers `/logements/nouveau` (c'est ce que
> l'ancienne page finissait par conseiller), ou changer son libellé pour Beds24, ou afficher un message
> dans la rubrique quand on y arrive par ce chemin. L'ajouter ensuite à §11.1.
>
> ### 2. DÉFAUT (hérité, mais contraire à la règle que le module s'est donnée) — après « Enregistrer » la clé Brevo, l'écran annonce un expéditeur par défaut qui n'est pas celui du serveur
>
> **Où.** `shared/reglages-connexions.js:182` (`await chargerExpediteurs(null)`). L'adresse enregistrée
> n'est pas non plus mise à jour après `saveSender` (`:262-264`).
>
> **Ce qui se passe** (mesuré sur le banc). L'expéditeur enregistré est `b@x.fr`, et la liste Brevo
> porte `a@x.fr` puis `b@x.fr`. L'hôte recolle sa clé Brevo et clique « Enregistrer ». Le menu passe
> alors sur `a@x.fr`, et l'aide dit « Par défaut : A — a@x.fr ». Or `saveConfig` ne touche pas
> `brevo_sender_email`, donc le serveur continue d'envoyer au nom de `b@x.fr`. Si la nouvelle clé
> vient d'un autre compte Brevo, l'adresse enregistrée n'y est plus vérifiée et plus aucun e-mail ne
> part. L'écran dit pourtant « Par défaut », exactement ce que le commentaire de `:241-243` interdit.
> Si l'hôte clique « Enregistrer » sous le menu sans y prêter attention, il change d'expéditeur sans le
> vouloir. L'ancienne page avait le même `loadSenders(null)` : le défaut est hérité, pas introduit.
>
> **Proposition.** Garder l'adresse enregistrée dans l'état du module (`lu.brevo.senderEmail`, mise à
> jour après un `saveSender` réussi). Passer cette adresse à `chargerExpediteurs`. Ajouter un test
> avec un expéditeur enregistré, puis `saveConfig`.
>
> ### 3. DÉFAUT (introduit) — le filtre de l'historique reste sur un logement alors que la liste revient à « tous »
>
> **Où.** `shared/reglages-connexions.js:278-286` : le filtre n'est rempli qu'une fois
> (`dataset.rempli`), et sa valeur n'est jamais remise à zéro. `:110` : `charger()` rappelle
> `rendreHistorique(lu.sms, …)` à chaque ouverture de la rubrique.
>
> **Ce qui se passe** (mesuré). L'hôte filtre sur « La bulle » : total 1. Il passe sur Équipe, puis
> revient sur Connexions. Le menu affiche toujours « La bulle », mais la liste et les compteurs
> montrent les 50 derniers SMS de tous les logements (total 2 dans la mesure). L'ancienne page n'avait
> pas ce défaut : son onglet relisait avec la valeur du filtre.
>
> **Proposition.** Dans `charger()`, remettre `sms-filtre` sur `''` avant `rendreHistorique`, ou
> relancer la lecture filtrée si une valeur est choisie. Ajouter un test filtre → autre rubrique →
> retour. Au passage, deux changements rapides du filtre peuvent répondre dans le désordre : prendre la
> dernière demande seulement.
>
> ### 4. DÉFAUT (hérité) — sans clé Brevo, la bascule SMS affiche « Connecté »
>
> **Où.** `shared/reglages-connexions.js:188-200`, et côté serveur `api/sms.js` `toggleConfig` (hors
> diff), qui répond `success: true` même sans ligne ni clé.
>
> **Ce qui se passe** (mesuré). L'état est « Non configuré ». Un clic sur « Activer l'envoi SMS »
> affiche la pastille « Connecté » et le message « SMS activé. », alors qu'aucune clé n'existe. Même
> chose quand l'état Brevo est « État indisponible » (`brevo: null`) : la bascule reste active.
> L'ancienne page `/connexions` faisait pareil. Seam, lui, est protégé : le serveur rend 409 sans clé.
> Le lot annonce pourtant « une bascule ne fait pas croire qu'elle a basculé ».
>
> **Proposition.** Désactiver la bascule tant que `configured` n'est pas vrai, ou laisser la pastille
> sur « Non configuré » si la clé manque. Plus solide : un 409 côté serveur, comme pour Seam (mais
> `api/sms.js` touche l'envoi de SMS, donc un lot à part).
>
> ### 5. DÉFAUT (introduit) — une panne réseau à l'ouverture laisse les quatre pastilles sur « Vérification… »
>
> **Où.** `shared/reglages-connexions.js:97-104`. `appeler` (`pages/settings.html:1679`) laisse
> remonter le rejet de `fetch`.
>
> **Ce qui se passe** (mesuré). Si `fetch('/api/ecran/connexions')` rejette (hors ligne, coupure),
> `charger()` lève une exception avant de toucher aux pastilles. Les quatre restent sur
> « Vérification… », sous le message général « Lecture impossible ». Le test « une panne de l'écran ne
> laisse aucun Vérification… » ne couvre que le statut 500. Même famille de défaut : `sms-filtre.onchange`
> (`:309`) et `btn-stripe-annuler` (`:427`) n'ont pas de `try`. Un rejet y devient une promesse non
> gérée, et l'écran reste sur son état d'avant.
>
> **Proposition.** Un `try/catch` dans `charger()` qui suit le même chemin que `!r.ok`, et le même
> filet sur les deux gestes. Ajouter le cas « fetch rejette » au test de panne.
>
> ### 6. DÉFAUT (performance, mineur) — le SDK Stripe entre dans le démarrage à froid de trois endpoints
>
> **Où.** `lib/connexions/etat.js:20`, qui charge `../stripe-hote`, et donc `require('stripe')`.
>
> **Ce qui se passe.** `api/sms.js`, `api/serrures.js` et `api/beds24-setup.js` chargent maintenant le
> SDK Stripe (19 Mo sur disque, environ 50 ms de `require` mesurés ici) pour trois booléens. Les
> modules qui chargent `api/sms` le chargent aussi : `lib/alert-notify`,
> `lib/cleaning/notifier-prestataire`, `lib/notifications/envoi`. Le cron le chargeait déjà, donc
> rien ne change pour lui. Mais les trois endpoints HTTP paient ce coût à chaque démarrage à froid.
>
> **Proposition.** Charger `../stripe-hote` à l'intérieur d'`etatStripe` seulement, ou sortir
> `etatPublic`, `urlWebhook` et `EVENEMENTS` dans un module léger, sans SDK.
>
> ### 7. TEST — le vrai parcours Q6 n'est exécuté par aucun test (recette obligatoire)
>
> **Où.** `tests/outils/banc-reglages.js` remplace `chargerAssistant` par un double.
> `shared/reglages-assistant.js` n'est vérifié que par expression régulière
> (`tests/bascule-logements-v5.test.js`).
>
> **Ce qui n'est pas couvert.** Le chargement à la demande de `components/connexions.js` et
> `airbnb-connect.js` dans la page V5. Le rendu de leurs fenêtres avec les variables fournies par
> `.cx-modal, .ab-modal, .bk-modal`. Et le vrai `bootstrapAirbnbReturn` : il lit `sessionStorage`,
> puis fait `history.replaceState({}, …)`, qui garde `?onglet=connexions`. À la lecture, tout cela me
> paraît juste : les composants n'utilisent pas `window._session`, `api-client` lit la session
> lui-même, toutes les variables CSS utilisées existent dans `theme.css`, et il n'y a pas de collision
> d'`id`. Seul `.btn-danger` (bouton « Déconnecter » de Booking) n'a pas de style, comme avant. Mais
> rien de tout cela n'est exécuté par un test.
>
> **Proposition.** À la recette sur staging, trois cas : la fiche d'un bien Channex → « Connecter mes
> plateformes » ; une popup Airbnb bloquée (repli pleine page) ; et le téléphone. Rien à coder.
>
> ### 8. TEST — « le secret du webhook manuel part » passe sans prouver la relecture
>
> **Où.** `tests/reglages-connexions.test.js:383-392`, assertion de la ligne 391.
>
> **Ce qui se passe.** L'état initial (`ECRAN()`) porte déjà `webhook: 'automatique'`, donc
> « Webhook manquant » n'a jamais été affiché. L'assertion
> `!includes('Webhook manquant')` passe donc même si `relireStripe()` était supprimé.
>
> **Proposition.** Partir d'un état `webhook: 'manquant'` avec `webhook_manuel`. Vérifier que
> `GET /api/stripe-hote` part après le POST, et que la pastille et le repli disparaissent.
>
> ### 9. TEST — les quatre endpoints refactorés ne sont vérifiés que dans leur source
>
> **Où.** `tests/connexions-ecran.test.js:203-221`.
>
> **Ce qui se passe.** Le test cherche les chaînes `etatSeam(`, `etatBeds24(`, etc. Il passerait si
> l'appel existait sans que son résultat soit rendu. Aucun test n'appelle par HTTP `api/serrures`
> (`config`), `api/beds24-setup` (`status`) ou le `GET` d'`api/stripe-hote`. À la lecture, les quatre
> réponses sont identiques à l'avant, cas nuls et repli de colonnes compris (voir plus bas) : le risque
> est donc faible.
>
> **Proposition.** Facultatif : un appel par endpoint avec un client doublé, qui compare la réponse à
> l'ancienne forme.
>
> ### 10. TEST / SPEC — Server-Timing : « un test compte les deux » n'est vrai qu'à moitié
>
> **Où.** Spec §11.2 point 7 (`docs/specs/spec-reglages-v5.md:799`) ; `tests/connexions-ecran.test.js:184-187`.
>
> **Ce qui se passe.** Le test ne vérifie que la forme de `Server-Timing` (`\d+ requêtes`). Avec le
> client doublé, ce nombre vaut 0. Les quatre lectures sont bien comptées, mais par le journal du
> double (`:140-149`), pas par l'en-tête. Point 8 de la case performance : la mesure APRÈS reste « en
> recette ». La case n'est donc pas complète tant que la recette n'a pas eu lieu.
>
> **Proposition.** Corriger la phrase de la spec, et reporter les trois nombres APRÈS après la recette.
>
> ### 11. MINEUR (spec et journal) — la bascule Seam n'était pas un défaut de l'ancien écran
>
> **Où.** Spec §11.4 (`docs/specs/spec-reglages-v5.md:832`). Message de `b36846ac` : « Corrigés au
> passage : la bascule Seam lit la réponse ». Titre du test `tests/reglages-connexions.test.js:264`.
>
> **Ce qui se passe.** À `b07ba4bd`, `apps/serrures/index.html` lisait déjà la réponse : `if (!r.ok)`,
> remise de la case, message d'erreur, avec le commentaire « La reponse est LUE ». La correction date
> au moins de `82720dc8`. Le test est juste pour le nouveau code. C'est l'affirmation « défaut de
> l'ancien écran, corrigé ici » qui est fausse.
>
> **Proposition.** Corriger §11.4 et le titre du test. Le message de commit ne se corrige pas : la
> spec doit donc dire juste.
>
> ### 12. MINEUR — informations de Seam et « Actualiser » absents, et non inventoriés
>
> - `/apps/serrures` (onglet Configuration) affichait : « Serrures supportées : Igloo Home, Nuki, Yale,
>   August, Schlage, Tedee… », « Tarif Seam : gratuit jusqu'à 1000 appels/mois », et l'étape
>   « Connectez vos serrures (Igloo Home, Nuki, Yale…) ». La carte Seam de la rubrique
>   (`pages/settings.html:548`, `reglages.cx_seam_1..3`) ne les reprend pas, et §11.1 ne les cite pas.
>   Elles restent visibles sur `/apps/serrures`, mais l'étape 3 retire cette page.
> - `/apps/sms` (Historique) avait un bouton « ↻ Actualiser ». Il n'est pas repris : rouvrir la
>   rubrique relit la liste. Ce n'est pas dit dans §11.1.
>
> **Proposition.** Les reprendre, ou les inscrire dans §11.1 avec leur raison.
>
> ### 13. MINEUR (divers)
>
> - `lib/connexions/etat.js:17` cite `tests/connexions-etat.test.js`, qui n'existe pas. Les tests sont
>   dans `tests/connexions-ecran.test.js`.
> - `api/sms.js:166` : le recensement des appelants HTTP nomme encore `pages/connexions.html`.
>   L'appelant est maintenant `pages/settings.html`, ce qui ne change pas le raisonnement CORS.
> - `pages/settings.html:1338` : le lien « Connecter Brevo » des Notifications recharge toute la page
>   au lieu d'ouvrir la rubrique sur place. Cela fonctionne, mais c'est plus lent.
> - `monterConnexions` exporte `expediteursLus`, que personne n'utilise.
> - (incertain) Le nom d'un logement dans l'historique vient de `provider_property_id`. Si cette
>   référence change à la bascule Beds24 → Channex, les SMS d'avant la bascule perdent leur nom, et le
>   filtre ne les retrouve plus. Non mesuré.
> - (incertain, hérité) Les champs de clé `brevo-key` et `seam-key` sont de type `password` avec
>   `autocomplete="off"`, sur une page qui porte aussi des champs de mot de passe de connexion. Chrome
>   ignore souvent `off` sur un champ mot de passe. Il pourrait remplir un champ de clé vide avec le
>   mot de passe enregistré, ou proposer d'enregistrer une clé comme mot de passe. À regarder en
>   recette.
>
> ---
>
> ## Vérifié et trouvé juste
>
> - **Endpoint d'écran.** `posterEnTetesPrives` est appelé avant le 405 (`Allow: GET`). Ensuite
>   `contexteDEcran`, puis `estTitulaireDuCompte` : un membre, ou un `X-Compte` vers un autre compte,
>   reçoit 403 sans aucune lecture (testé, 0 requête). Les quatre lectures sont bornées par
>   `user_id = accountUserId`. `sms_logs` est limité à 50 et lu par colonnes nommées. Une lecture en
>   panne rend `null`, jamais « non configuré ». La réponse ne contient que des booléens, l'expéditeur,
>   `etatPublic` de Stripe et l'adresse du webhook quand il manque. Celle-ci était déjà rendue par
>   `GET /api/stripe-hote`, et son jeton ne sert qu'à router. Aucune clé, aucun jeton de
>   renouvellement, aucun chiffré n'en sort (testé avec des valeurs marquées). La fonction se
>   déploie dans la région globale `cdg1`. On passe de 79 à 80 fonctions.
> - **Refactor des quatre endpoints.** Les gardes sont inchangées. Les réponses sont identiques pour
>   une ligne nulle (`etatSeam(null).enabled` reste `true`, `etatBrevo` n'est actif que sur `true`)
>   et pour le repli de colonnes d'`api/sms.js`. Les imports retirés d'`api/stripe-hote.js` ne sont
>   plus utilisés ailleurs. `node -c` passe sur les six fichiers serveur.
> - **Injection HTML.** `rendreRiche` échappe tout avant de poser ses trois marques. L'URL d'un lien
>   ne vient que des attributs `data-lien-*` de la page. La seule valeur serveur interpolée dans une
>   traduction riche (`cx_exp_plus_verifie`, l'adresse) est échappée après l'interpolation, et `t()`
>   interpole brut. Dans l'historique, tout est échappé (numéro, message, contexte, erreur, nom du
>   logement). Les expéditeurs passent par le DOM, alors que l'ancienne page injectait le nom et
>   l'adresse dans `innerHTML`.
> - **Clés.** Une clé `sk_` est refusée avant l'envoi (testé, aucun appel). Les champs de clé sont
>   vidés après acceptation. Les points du masque ne repartent jamais comme une clé. Les 4 derniers
>   caractères seulement. Aucun bouton « afficher ». La page n'envoie aucun `X-Compte`.
> - **Renvois.** `pages/connexions.html` ne transmet que `bien` et `airbnb_return=1`, vers un chemin
>   fixe : pas de redirection ouverte. `paiements.html` renvoie vers `#stripe`. Les deux sortent bien
>   de la liste des pages non délégables, puisqu'ils ne portent plus de fonction, et
>   `pages/settings.html` porte la garde.
> - **Fonctions de l'ancien écran conservées.** Beds24 (4 étapes, code, renouvellement, note 24 h,
>   lien), Brevo (contexte, étapes, masque, bascule, expéditeur vérifié et ses quatre aides,
>   encadré du circuit de retour), Stripe (guide, 4 droits, règle, `rk_`, Remplacer / Annuler,
>   confirmation avant Déconnecter, repli `whsec_`, messages du serveur). Un refus de bascule Brevo ou
>   Seam laisse la bascule où elle était.
> - **Q6.** `?bien=` ouvre l'assistant sur ce logement, sans liste, une seule fois par chargement. Le
>   critère d'éligibilité est celui d'avant (bien chez le canal ou en migration). Un identifiant
>   inconnu ou une liste illisible sont signalés. `?airbnb_return=1` reprend la connexion sans lire la
>   liste.
> - **Budget.** Un appel à l'ouverture, puis les expéditeurs seulement si Brevo est configuré. Aucun
>   appel avant la garde. Une autre rubrique ne lit rien des connexions. Au téléphone : vue liste,
>   puis vue rubrique.
> - **Traductions.** Toutes les clés `data-i18n` de la page existent en fr, en et es. Pas d'emoji.
>   Chaque texte riche trouve ses liens dans les trois langues (testé).

### Suite donnée

Aucun constat de SÉCURITÉ : pas de re-relecture (règle « une review par
commit »). Les défauts, tests et mineurs sont corrigés dans le commit suivant.

| Constat | Suite |
|---|---|
| 1. FONCTION — « Relier Airbnb ou Booking.com » de `/logements` vide mène à une rubrique sans Airbnb ni Booking | **Tranché par Thierry le 8 décembre 2026 : « Créer d'abord »** — le bouton mène à la création d'un logement (`/logements/nouveau`), et l'aide dit « Créez le logement, puis reliez-le à Airbnb ou Booking depuis sa fiche. » ; test. L'entrée « Booking & Airbnb » de l'ancien menu (`components/sidebar.js`) reste vers `/connexions` jusqu'à l'étape 3, qui retire l'ancien menu |
| 2. DÉFAUT — recoller la clé Brevo présélectionnait le premier expéditeur | corrigé : l'adresse enregistrée est gardée dans l'état du module, mise à jour après « Enregistrer » ; test |
| 3. DÉFAUT — filtre de l'historique resté sur un logement au retour | corrigé : le filtre revient à « Tous » à chaque lecture de l'écran, et seule la réponse à la dernière demande est affichée ; deux tests |
| 4. DÉFAUT — bascule SMS « activée » sans clé | corrigé : bascule inerte tant que la clé manque ou que l'état est illisible ; test. Le 409 côté serveur reste à faire, hors lot |
| 5. DÉFAUT — réseau coupé : pastilles bloquées sur « Vérification… » | corrigé : même chemin qu'un refus (chaque carte « État indisponible ») ; le filtre, « Actualiser » et « Annuler » de Stripe protégés aussi ; test |
| 6. Performance — la bibliothèque Stripe chargée par trois endpoints qui n'en ont pas besoin | corrigé : chargée à la demande dans `etatStripe` seulement ; test en processus neuf |
| 7. TEST — le vrai parcours Q6 n'est exécuté par aucun test | trois cas ajoutés à la recette staging : fiche d'un bien Channex, retour Airbnb avec fenêtre bloquée, téléphone |
| 8. TEST — l'assertion « pas de Webhook manquant » passait d'office | corrigé : le test part de « manquant » et vérifie la relecture après l'envoi du secret |
| 9. TEST — les quatre endpoints refactorés vérifiés seulement par lecture du code | laissé : la relecture a vérifié les réponses identiques ; risque faible |
| 10. SPEC — « un test compte les deux » | corrigé dans §11.2 point 7 ; la mesure APRÈS reste à faire en recette |
| 11. MINEUR — affirmation fausse sur la bascule Seam | corrigé dans §11.4 et dans le titre du test ; le message du commit ne se corrige pas |
| 12. MINEUR — serrures supportées, tarif Seam, « Actualiser » | repris dans la rubrique, et inscrits dans §11.1 |
| 13. MINEUR — divers | commentaire de `lib/connexions/etat.js` et d'`api/sms.js` corrigés ; « Connecter Brevo » ouvre la rubrique sur place ; `expediteursLus` retiré. Les deux points incertains (nom de logement des anciens SMS après une bascule de référence, `autocomplete` des champs de clé dans Chrome) passent en recette |

## 13. Étape 2b — Abonnement (branche `reglages-v5-etape2b`, partie de `reglages-v5-etape2`)

**Décision Q7 de Thierry (8 décembre 2026, soir) : « reprends tel quel, nous
verrons à la fin la facturation ».** La rubrique reprend à l'identique les
quatre cartes de modules de `/abonnement` (GuestFlow, Ménages, Serrures,
Caution « Bientôt »), avec leurs prix et leurs gestes. ⚠ Elles ne disent pas le
modèle que le serveur applique déjà : `lib/billing.js` crée un abonnement
UNIQUE par logement (19 € les deux premiers, 15 € du 3e au 9e, 10 € dès le
10e, essai de 15 jours sans carte) pour tout compte hors beta. Cet écart est
connu, et il est renvoyé au chantier facturation : ce lot n'y touche pas, et
**`api/stripe.js` n'est pas modifié**.

### 13.1 Inventaire

| Élément | Avant (`/abonnement`) | Après | Raison |
|---|---|---|---|
| Titre « Mon abonnement » et sous-titre « Activez les modules… essai gratuit de 15 jours » | en tête de page | titre : celui de la rubrique (« Abonnement ») ; sous-titre **conservé** en tête de la rubrique | les cinq rubriques portent leur nom |
| Logo, « Mon compte », « Se déconnecter » | en-tête de la page | **retirés** | la coquille V5 les porte : menu ≡, rubrique Mon compte, bouton Se déconnecter |
| Bandeaux de retour de Stripe : essai démarré (avec le module), paiement abandonné | `?success=true&module=` / `?canceled=true` | **conservés** | Stripe revient toujours sur `/pages/abonnement.html` : le renvoi transmet `success`, `canceled` et `module`, et rien d'autre |
| Compte en beta : « aucun paiement requis » à la place des offres | lecture `accounts.is_beta` | **conservé** | — |
| Erreur de chargement | bandeau avec le message technique brut | **conservée**, en texte simple | le message technique de la base ne parle pas à l'hôte |
| Les quatre cartes : nom, étiquette « Requis » / « Bientôt », état en mot, prix et détail, description, échéance (fin d'essai, renouvellement ou fin, paiement en échec), quantité | `MODULES` codé dans la page | **conservées à l'identique**, textes dans les trois dictionnaires | Q7 |
| « Démarrer mon essai gratuit » : fenêtre « Combien de … ? », 1 à 50, aide propre à GuestFlow et aux Serrures, « Redirection vers Stripe… » | `POST /api/stripe?action=create_checkout` | **conservé**, même appel | — |
| « Gérer le paiement » / « Mettre à jour la CB » (portail Stripe) | `action=portal` | **conservés**, même appel | — |
| « Annuler » : confirmation, puis accès conservé jusqu'à la fin de la période | `action=cancel_subscription` | **conservé**, même appel, état relu ensuite | — |
| Messages d'erreur rendus par `/api/stripe` | bandeau | **conservés**, échappés | — |
| Symboles ✓ et ⚠ dans les bandeaux et l'état « Paiement en échec » | texte | **retirés** ; le mot reste | règle V5 : aucun emoji |
| Dates en `fr-FR` | `toLocaleDateString('fr-FR')` | **dans la langue de l'interface** | i18n V5 |
| Quantité saisie | `Number(valeur) \|\| 1`, bornée à 1-50 | bornée à 1-50 **et entière** | une quantité à virgule partait telle quelle chez Stripe, qui la refuse |
| Bandeau de retour : le module nommé par son identifiant (« pour menage ») | `escHtml(mod)` | nommé par son **titre** (« pour Ménages »), et seulement s'il est l'un des quatre | — |
| Bouton de la fenêtre « Démarrer mon essai → » | flèche dans le libellé | **sans la flèche** | règle V5 : aucun symbole décoratif |
| Pendant un appel : « Annuler » et le portail | cliquables | **désactivés** jusqu'à la réponse | un double clic envoyait deux demandes |
| « Démarrer mon essai » : bouton bloqué sur « Redirection vers Stripe… » | jusqu'au départ de la page | **conservé** ; la fenêtre ne se ferme ni ne se rouvre pendant l'appel, et se libère au retour par « précédent » | relecture 1, constat 1 |
| Fermer la fenêtre « Combien de … ? » | « Annuler » ou clic à côté | **plus Échap**, et le retour du téléphone vers la liste | — |
| Messages d'erreur par défaut (« Erreur », « Erreur Portal ») | libellés techniques | phrases (« Une erreur est survenue. », « Le portail de paiement n'a pas pu s'ouvrir. ») | — |
| Couleurs d’état | « Impayé » sans couleur | « Impayé » en **ambre**, comme « Paiement en échec » ; le bandeau « paiement abandonné » reste orange | un impayé demande un geste |
| Lecture de `accounts` en panne | traitée comme « pas en beta » : les offres s'affichaient | **« Erreur de chargement »**, aucune offre ; un compte sans ligne reste « pas en beta » | relecture 1, constat 2 : la table est dans le schéma versionné, une erreur est une vraie panne |

### 13.2 Case performance

1. **Un écran = un endpoint : `/api/ecran/abonnement`.** Deux lectures en
   parallèle : `accounts.is_beta` et les lignes `subscriptions` du compte.
   L'ancienne page les faisait depuis le navigateur, plus une lecture de
   session.
2. **Donnée non urgente** : sans objet. L'état d'un abonnement est un état de
   paiement : lu tel quel, jamais résumé.
3. **Cache navigateur** : aucun (paiement : interdit de cache).
4. **`private, no-store` avant le premier refus**, 405 compris (test).
5. **Fichiers statiques** : le module de la rubrique
   (`shared/reglages-abonnement.js`) suit le régime des autres modules partagés.
6. **1000 lignes** : au plus une ligne `subscriptions` par module.
7. **Budget** : 1 appel à l'ouverture de la rubrique, tenu par un test ;
   `Server-Timing` porte le nombre de requêtes.
8. **Mesure AVANT** (§4.0) : `/abonnement` 3 appels (Supabase), 20 838 octets,
   370 ms. **APRÈS** (staging, 9 décembre 2026, mêmes conditions,
   `/settings?onglet=abonnement` rechargée) : **2 appels** — `onboarding_state`
   (`requireAuth`) et `/api/ecran/abonnement` (**331 octets** ;
   `Server-Timing` : **3 requêtes**, 298 ms côté serveur) ; chargement 293 ms,
   dernier appel terminé à 842 ms. Le document `/settings` (28 613 octets en
   brotli) est commun aux cinq rubriques (§4.1, point 8).

### 13.3 Sécurité

- L'endpoint d'écran est réservé au titulaire : `facturation` ne se délègue
  jamais, et l'ancienne page était non délégable.
- Les gestes restent sur `/api/stripe`, inchangé : sa garde
  `facturation: write` et son refus des comptes en beta tiennent.
- Le renvoi de `/pages/abonnement.html` ne transmet que `success`, `canceled`
  et `module`, et `module` seulement s'il est l'un des quatre identifiants.

### 13.4 Mobile

La rubrique suit la coquille (liste, puis rubrique) ; les cartes passent sur
une colonne au téléphone, comme l'ancien écran sous 720 px.

### 13.5 Recette du 9 décembre 2026 (staging, avec Thierry, captures montrées)

Conformes : les quatre cartes reprises telles quelles (GuestFlow AI
« Requis », Ménages, Serrures, Caution « Bientôt » et inactive), la fenêtre
« Combien de biens ? » (ordinateur et téléphone, « Annuler » ne part pas chez
Stripe), le bandeau vert au retour d'un essai démarré et le bandeau orange au
retour d'un paiement abandonné (par l'ancienne adresse
`/pages/abonnement.html?success=true&module=guestflow`, puis `?canceled=true`).

**Le vrai parcours n'a pas pu se faire sur staging.** « Démarrer mon essai »
(GuestFlow AI, 1 bien, go de Thierry) a été refusé par Stripe :
`api/stripe.js` résout les tarifs des modules par leur `lookup_key`
(`guestflow_base`…), et le compte Stripe de test branché sur staging n'en a
aucun. Code inchangé par ce lot. **Décision de Thierry : le parcours (essai,
retour, annulation, portail) se teste en production après le go**, où Stripe
est aussi en mode test ; le premier geste dira si les tarifs y existent — s'ils
manquent, l'ancienne page d'abonnement était déjà en panne en production.

**Un défaut, corrigé sur cette branche (décision de Thierry, `d321e92e`)** :
le refus s'affichait tel que Stripe l'écrit (« You must provide one of
`price` or `price_data`… »), comme sur l'ancienne page. Un 5xx d'`/api/stripe`
affiche désormais la phrase traduite (« Impossible d'ouvrir le paiement pour
le moment. » pour l'essai, les replis existants pour l'annulation et le
portail) ; un 4xx garde sa phrase écrite pour l'hôte ; le détail reste au
journal du serveur.

## 14. Étape 2b — Relecture 1 (agent distinct, 8 décembre 2026) — rapport mot pour mot

> # Relecture 1 — Réglages V5, étape 2b (rubrique Abonnement)
>
> - **Arbre lu** : `/home/claude/hotesmart-reglages-2b` (aucun autre clone ni worktree ouvert)
> - **Branche** : `reglages-v5-etape2b` (HEAD = `824a7172981ef0a6f6cef6627556099a83b6aafa`)
> - **Plage** : `e76e89e460c504bf99487a1ff7ca39db6106d0ed..824a7172981ef0a6f6cef6627556099a83b6aafa` (un commit, 15 fichiers)
> - Lecture seule : aucun fichier modifié. Les sondes ont été lancées en `node -e` sur le banc `tests/outils/banc-reglages.js`, sans rien écrire dans l'arbre.
>
> **Aucun constat de sécurité** (fuite entre comptes, contournement de garde, injection). Deux constats ARGENT, deux DÉFAUTS, des trous de tests et des mineurs.
>
> ---
>
> ## 1. ARGENT — un essai peut partir deux fois vers Stripe (bouton réactivé pendant la redirection, Échap pendant l'appel)
>
> **Où** : `shared/reglages-abonnement.js:191-194` (le `finally` du bouton de confirmation), `:158` (`ouvrirFenetre` réactive le bouton), `:163-171` (fermeture par Échap ou par un clic à côté).
>
> **Ce qui se passe** :
>
> - (a) Après une réponse correcte de `create_checkout`, `o.aller(url)` affecte `location.href`, puis le `finally` **réactive tout de suite** le bouton et remet le libellé « Démarrer mon essai ». La fenêtre reste ouverte. Tant que Stripe Checkout n'a pas fini de charger (de quelques centaines de millisecondes à quelques secondes), un nouveau clic envoie un **second** `POST /api/stripe?action=create_checkout`. Sur le banc : 1er clic → `disabled=false`, texte « Démarrer mon essai », fenêtre ouverte ; 2e clic → **2 create_checkout**, 2 navigations.
>   L'ancienne page laissait le bouton désactivé sur « Redirection vers Stripe… » en cas de succès : elle ne le réactivait que dans ses branches d'erreur. La spec §13.1 (ligne 1173) écrit « Redirection vers Stripe… » **conservé**, alors que ce libellé disparaît justement pendant la redirection.
> - (b) Si on appuie sur Échap, ou si on clique à côté, **pendant** l'appel, la fenêtre se ferme mais l'appel continue. L'hôte croit avoir abandonné et part quand même chez Stripe. Pire : en ouvrant ensuite « Démarrer » sur un autre module, `ouvrirFenetre` remet `disabled = false` alors que le premier appel est encore en vol, ce qui permet un second appel en parallèle. Sur le banc : Échap pendant l'appel « menage », puis « serrure » → **2 create_checkout en vol, 2 navigations**. L'ancienne page ne réactivait pas le bouton en rouvrant la fenêtre : le second appel y était bloqué.
>
> **Pourquoi c'est de l'argent** : tant qu'aucune ligne `subscriptions` n'existe (premier essai), `/api/stripe` crée un **client Stripe** à chaque `create_checkout`. Deux appels donnent deux clients et deux sessions Checkout, dont un client orphelin chez Stripe. L'hôte peut aussi atterrir sur le paiement d'un module qu'il pensait avoir abandonné.
>
> **Proposition** :
> - en cas de succès, ne rien réactiver : déplacer la remise à zéro du bouton dans les deux branches d'erreur, comme l'ancienne page ;
> - tenir un drapeau « en cours » dans `monterAbonnement` : pendant l'appel, Échap et le clic à côté ne ferment pas la fenêtre, et `ouvrirFenetre` refuse de s'ouvrir ;
> - sur `pageshow` avec `persisted` (retour arrière depuis Stripe, page restaurée du cache du navigateur), fermer la fenêtre et remettre le bouton.
>
> Même mécanisme, sans effet d'argent, pour le portail (`:218`) : le bouton se réactive pendant la redirection, et un second clic ouvre une seconde session de portail. MINEUR.
>
> ## 2. ARGENT (à trancher) — une lecture de `accounts` en panne fait proposer les offres à un compte en beta
>
> **Où** : `api/ecran/abonnement.js:18-22` et `:63` (`beta: !compteLu.error && …`) ; le test `tests/abonnement-ecran.test.js:130-132` fige ce choix.
>
> **Ce qui se passe** : si la lecture de `accounts` échoue (panne passagère de la base ou du réseau) → `beta: false` → les quatre cartes s'affichent avec « Démarrer mon essai gratuit » pour un compte **en beta**. C'est précisément le cas que la relecture devait chercher (« un écran qui proposerait Démarrer… à un compte en beta, lecture en panne »).
>
> **Pourquoi l'argument de parité est affaibli** : le commentaire justifie ce choix par « la table a longtemps pu manquer ». Or le schéma initial versionné des migrations définit maintenant `accounts.is_beta boolean NOT NULL DEFAULT false`. Une erreur sur cette lecture n'est donc plus une table absente, c'est une vraie panne. Le risque reste limité : au clic, `/api/stripe` relit `accounts` et refuse en 403 si la lecture passe cette fois. Mais si cette seconde lecture échoue aussi, le serveur laisse partir le paiement.
>
> **Point de procédure** : l'écart est documenté dans le code mais pas dans la spec §13.1 (ligne 1170, « conservé », sans mot sur la panne).
>
> **Proposition** (décision de Thierry) :
> - `compteLu.error` → `beta: null` ;
> - dans `rendre`, `beta == null` affiche « Erreur de chargement », sans offre ;
> - une ligne absente (`data === null`, sans erreur) reste « pas en beta », ce qui est légitime ;
> - adapter le test.
>
> À défaut, inscrire le choix dans §13.1 avec sa raison.
>
> ## 3. DÉFAUT — au téléphone, le retour laisse la fenêtre « Combien de… ? » ouverte par-dessus la liste
>
> **Où** : `pages/settings.html:770-777` (`montrerListe` ne ferme que `#overlay`), `:779` (`ouvrirRubrique`), `:838` (`popstate`). `shared/reglages-abonnement.js:221` n'expose pas de fermeture.
>
> **Ce qui se passe** : au téléphone, on ouvre Abonnement (l'adresse est poussée), on touche « Démarrer » (la fenêtre s'ouvre), puis on fait le retour du téléphone → `popstate` → `montrerListe()`. La vue passe à `liste`, l'adresse à `''`, et **la fenêtre reste ouverte**. Mesuré au banc avec `minuteurs: true` : `vue liste`, fenêtre `open` = true. Son bouton reste actif et part chez Stripe. C'est le défaut que la relecture 1 de l'étape 1 (constat 2) avait fermé pour la fenêtre d'un profil.
>
> **Proposition** : que `monterAbonnement` rende aussi `fermer`, et que `montrerListe` et `ouvrirRubrique` (quand `nom !== 'abonnement'`) l'appellent. Ajouter le test, calqué sur « relecture 1, constat 2 » de `tests/reglages-v5.test.js`.
>
> ## 4. DÉFAUT — un message de la rubrique reste affiché à tort quand on y revient
>
> **Où** : `pages/settings.html:788` (`message('')` ne vide que `#msg`) et `:1778-1790` (`ouvrirAbonnement`). `#msg-abonnement` n'est jamais vidé à l'ouverture.
>
> **Ce qui se passe** : « Gérer le paiement » → refus « Aucun compte de facturation trouvé ». On passe à Mon compte, puis on revient sur Abonnement : l'état est relu, mais **le message d'erreur est toujours là** (mesuré au banc). Même chose pour le bandeau « Votre essai gratuit a démarré pour Ménages », qui survit à tous les allers-retours. Le test `tests/reglages-abonnement.test.js:288` masque le message **à la main** avant de rouvrir la rubrique. Il vérifie bien que le bandeau n'est pas redit, mais il cache que le message persiste.
>
> **Proposition** : vider `#msg-abonnement` à chaque ouverture de la rubrique, sauf à la première quand le bandeau de retour de Stripe vient d'être posé.
>
> ## 5. TEST — les cas des constats 1, 3 et 4 ne sont pas couverts
>
> - `tests/reglages-abonnement.test.js:157-178` vérifie la navigation vers Stripe, mais ni l'état du bouton après la navigation, ni la fenêtre. Le constat 1 (a) passe donc au vert. À ajouter :
>   - après la navigation, le bouton reste désactivé sur « Redirection vers Stripe… » ;
>   - Échap ou un clic à côté pendant l'appel ne ferme pas la fenêtre, ou n'envoie rien vers Stripe ;
>   - rouvrir la fenêtre pendant un appel ne réactive pas le bouton.
> - Aucun test ne couvre le retour du téléphone avec la fenêtre ouverte (constat 3), ni le message périmé (constat 4).
> - `tests/abonnement-ecran.test.js:130-132` fige la règle du constat 2 : à changer si Thierry tranche dans l'autre sens.
>
> ## 6. À SIGNALER, PRÉEXISTANT (pas une régression du lot) — au retour de Stripe, l'écran peut redire « Démarrer » pour le module qu'on vient de prendre
>
> **Où** : `pages/settings.html:1778-1790`, `shared/reglages-abonnement.js:132-138`.
>
> Au retour (`?success=true&module=menage`), la rubrique relit `subscriptions` immédiatement. Si le webhook `checkout.session.completed` n'est pas encore arrivé, la carte Ménages affiche « Non activé » et « Démarrer mon essai gratuit » sous le bandeau « Votre essai gratuit a démarré pour Ménages ». Un nouveau clic passe le contrôle « déjà une souscription » du serveur, faute de ligne, et peut ouvrir un second abonnement avec un second essai.
>
> C'est **identique** à l'ancienne page, donc conforme à Q7 : je ne le compte pas comme constat du lot. Je le signale parce qu'il touche l'argent. Piste peu coûteuse, à décider plus tard : quand `success=true&module=X` est présent, ne pas proposer « Démarrer » sur X tant qu'aucune ligne n'est lue, ou relire une fois après quelques secondes. Fréquence réelle non mesurée (**incertain**).
>
> ## 7. MINEUR — écarts avec l'ancienne page non inscrits dans la spec §13.1
>
> Tous sont visibles, aucun n'est dangereux. Il suffit de les inscrire, ou de revenir à l'identique.
>
> - La flèche de « Démarrer mon essai → » (bouton de la fenêtre) disparaît : la ligne 1177 ne cite que ✓ et ⚠.
> - Le libellé « Redirection vers Stripe… » n'est pas tenu pendant la redirection (constat 1).
> - « Annuler » et le portail sont désactivés pendant l'appel (nouveau, plutôt mieux).
> - Échap ferme la fenêtre (nouveau).
> - Textes de repli changés :
>   - « Erreur » → « Une erreur est survenue. » ;
>   - « Erreur Portal » → « Le portail de paiement n'a pas pu s'ouvrir. » ;
>   - « Erreur de création du paiement » prend un point final.
> - Couleurs :
>   - le bandeau « paiement abandonné » passe d'orange (`warning`) à gris (`info`) ;
>   - l'état `unpaid` devient ambre (il était sans couleur avant, `pages/settings.html:212`) ;
>   - `incomplete` et `incomplete_expired` passent au gris.
> - Si `success=true` et `canceled=true` arrivent ensemble, c'est maintenant « succès » qui l'emporte (avant : « abandon »). Sans portée réelle.
>
> ## 8. MINEUR — divers
>
> - `shared/i18n/es.json:2306` : « ¿Cuántos {unite}? » donne « ¿Cuántos cerraduras? » dans la fenêtre des Serrures (accord en genre). Proposition : « ¿Cuántas unidades? », ou une clé par unité.
> - `pages/settings.html:1826` : le menu ≡ « Outils » des Réglages mène encore à `/abonnement`. Depuis la page Réglages elle-même, cela recharge toute la page par le renvoi pour arriver sur une rubrique qu'on pourrait ouvrir sur place. Même précédent que `/connexions` à l'étape 2a, et section provisoire : à retirer à l'étape 3.
> - Spec §13.2, point 8 : la mesure APRÈS est renvoyée « en recette ». La règle demande trois nombres mesurés ; à compléter avant le go prod.
>
> ---
>
> ## Vérifié et trouvé juste
>
> - **Garde de l'endpoint**
>   - `private, no-store` est posé avant le 405, et avant le 403 du membre.
>   - Un membre délégué est refusé en 403 par `estTitulaireDuCompte` **avant** toute lecture de `accounts` ou `subscriptions`. Le test retire la vérification si on l'enlève, il n'est donc pas creux.
>   - Les deux lectures sont bornées par `user_id` = compte et partent en parallèle.
>   - Colonnes : celles de l'ancienne page, ni identifiant d'abonnement ni client Stripe.
>   - Une panne de `subscriptions` rend `null`, donc « Erreur de chargement » et aucune carte.
>   - Une exception rend 500 sans détail.
>   - La page n'envoie aucun `X-Compte`.
> - **Injection** : tout ce qui entre dans `innerHTML` passe par `esc` : état inconnu, quantité, textes traduits. Les classes viennent d'une liste fermée, `data-module` vient de constantes. Les messages de `/api/stripe` et le bandeau de retour passent par `textContent`.
> - **Quantité** : toujours un entier entre 1 et 50 (`''`, `0`, `-3`, `2.7`, `80`, `abc`, `1e3` sondés).
> - **Lecture en panne, réseau coupé, 401/403/500, corps non JSON** : aucune carte, jamais « Démarrer ».
> - **Compte en beta** : aucune carte.
> - **Renvoi `pages/abonnement.html`**
>   - Il ne va que vers `/settings?…` (pas de redirection ouverte).
>   - Il ne transmet que `success=true`, `canceled=true` et un module parmi les quatre, encodés par `URLSearchParams`.
>   - `noscript` reste sûr.
> - **Retour de Stripe, de bout en bout** :
>   - `success_url`, `cancel_url` et `return_url` pointent toujours sur `/pages/abonnement.html` ;
>   - le renvoi mène à `/settings?onglet=abonnement&…` ;
>   - la rubrique s'ouvre après la garde et dit le bandeau une seule fois ;
>   - l'adresse est nettoyée en `?onglet=abonnement`, et le retour du bouton de l'en-tête au téléphone ramène à la liste ;
>   - le retour du portail n'affiche aucun bandeau, comme avant.
> - **Parité des gestes et des libellés, état par état** : aucun, `trialing`, `active`, `active` avec fin de période, `past_due`, `unpaid`, `canceled`, `incomplete`, `incomplete_expired`, état inconnu, et Caution dans tous les états. Les échéances, la quantité et les prix sont identiques à `renderCard` de `e76e89e4`.
> - **Échap** : le gestionnaire n'agit que si `#abo-fenetre` est ouverte. La page n'a aucun gestionnaire Échap pour `#overlay`, donc aucune fenêtre ne ferme l'autre.
> - **Budget** : un appel à l'ouverture, aucun avant la garde (tests). `abonnement.js` est bien exempté dans `tests/ecrans-sans-biens-archives.test.js`, il ne lit pas `properties`.
> - **Tests lancés** :
>   - `tests/reglages-abonnement.test.js`, `tests/abonnement-ecran.test.js`, `tests/reglages-v5.test.js`, `tests/pages-non-delegables.test.js`, `tests/ecrans-sans-biens-archives.test.js` → **109/109** ;
>   - six fichiers voisins (cache privé, budget, cache d'écran, contexte d'écran, masquage `hidden`, balises) → **76/76** ;
>   - `scripts/i18n-check.js` → 2317 clés dans les trois langues.

### Suite donnée

Aucun constat de SÉCURITÉ (fuite entre comptes, contournement de garde,
authentification) : pas de re-relecture. Tout est corrigé dans le commit
suivant, sauf ce qui est dit.

| Constat | Suite |
|---|---|
| 1. ARGENT — un essai peut partir deux fois | corrigé : le bouton reste bloqué sur « Redirection vers Stripe… » après la réponse (seul un échec rend la main) ; pendant l'appel, la fenêtre ne se ferme pas (Échap, Annuler, clic à côté, retour du téléphone) et ne se rouvre pas sur un autre module ; au retour par « précédent » (cache de navigation), elle se libère. Test qui rougit contre `824a7172` |
| 2. ARGENT — une panne de lecture de `accounts` affiche les offres | corrigé dans le sens proposé : `beta: null` sur une panne, et l'écran dit « Erreur de chargement » ; un compte sans ligne reste « pas en beta ». C'est un choix technique (que dire quand une lecture échoue), sans effet sur ce que voit un compte qui se lit normalement ; inscrit au §13.1. Tests |
| 3. DÉFAUT — au téléphone, la fenêtre reste ouverte sur la liste | corrigé : le retour vers la liste ferme la fenêtre (sauf pendant un appel) ; test |
| 4. DÉFAUT — un message périmé survit aux allers-retours | corrigé : la rubrique efface son message à chaque ouverture ; le test qui le masquait à la main ne le fait plus, et un test le tient |
| 5. TEST | couverts : quatre tests ajoutés, et le test de la beta suit le constat 2 |
| 6. Préexistant — au retour de Stripe avant le webhook, la carte peut reproposer « Démarrer » | non changé (identique à l'ancienne page, Q7) ; inscrit au registre : **dette 188** (numéro donné par le chef de file le 8 décembre 2026) |
| 7. MINEUR — écarts non inscrits | inscrits au §13.1 ; le bandeau « paiement abandonné » redevient orange, comme avant |
| 8. MINEUR — espagnol, menu ≡, mesure APRÈS | espagnol corrigé (« ¿Qué cantidad de {unite}? ») ; l'entrée « Outils » du menu ≡ part avec l'étape 3 ; la mesure APRÈS se fait en recette |

## 15. Étape 3 — menu ≡ sans Outils, codes d'accès sur la fiche, fin de l'envoi manuel de SMS (branche `reglages-v5-etape3`, partie de `reglages-v5-etape2b`)

Statut : **inventaire écrit le 9 décembre 2026 ; Q8, Q9 et Q10 tranchées le
même soir (§15.6)**. Rappel des décisions : D1, D2, Q1, Q2,
Q2 bis, Q4 (§1 et §6).

### 15.1 Le menu ≡ (D1, D2, Q4)

| Élément | Sort | Où, et pourquoi |
|---|---|---|
| Section « Outils » et son libellé, et le libellé « Général » qui la séparait du reste | **retirés** de `shared/nav.js` | D1 |
| Outils › YieldFlow | **retiré** | D2 : la page Calendrier porte déjà son lien (« Tarification », `/apps/yield/prix`) |
| Outils › Serrures, SMS, Connexions, Abonnement | **retirés** | rubriques de Réglages (D3) ; les codes d'accès vont sur la fiche du logement (Q1), l'envoi manuel de SMS disparaît (Q2) |
| Outils › Réservation directe | **déplacée : entrée propre du menu**, titulaire seul | Q4 ; `options.directe`, par défaut `options.reglages` (titulaire), sur le modèle de `options.charges` |
| La liste « Outils » recopiée dans huit pages (`aujourdhui`, `calendrier`, `logements`, `logement`, `logement-nouveau`, `messages`, `menages`, `settings`) | **retirée** | plus de section ; `renderMenu` n'en reçoit plus |
| Clés `nav.tools`, `nav.account_menu`, `nav.tool_*` | **retirées** des trois dictionnaires, sauf `nav.tool_direct` renommée `nav.direct` | plus aucun texte ne les porte |

### 15.2 Les codes d'accès sur la fiche du logement (Q1)

**Ce qu'est la serrure d'un logement aujourd'hui.** Le cœur porte le lien :
`property_locks` (logement, rôle) → `locks` (`seam_device_id`, `label`,
`brand`). La fiche lit déjà ce lien (`lib/logement/lecture.js`,
`lireSerrures`) et affiche « Serrure : N » dans son bloc Réglages. Les codes
automatiques des arrivées passent par lui (`lib/cron-arrival-code.js`).
`/apps/serrures`, lui, ne le lit **pas** : il liste **tous** les appareils de
la clé Seam, rattachés ou non.

Inventaire de `/apps/serrures`, onglet Serrures, appareil par appareil :

| Élément | Sort |
|---|---|
| Nom de l'appareil, marque | conservés : une ligne par serrure du logement (nom et marque du cœur) |
| Verrouillée / ouverte, batterie, mode « connecté » ou « hors ligne » et son explication (codes hors ligne ni modifiables ni supprimables) | conservés, lus chez Seam **à l'ouverture** de la fenêtre des codes (temps réel, §15.4) |
| Identifiant technique de l'appareil (`device_id`) affiché | **retiré** : il ne sert qu'au code, et le client n'en a plus besoin (§15.5) |
| « Générer code » : voyageur, début, fin, défaut maintenant → +7 jours ; le code affiché, « Copier » | conservés — à la minute, en **heure locale** (l'ancienne page pré-remplissait l'heure UTC dans un champ local, donc décalée d'une à deux heures) ; un numéro encore en calcul chez Seam est dit, pas inventé |
| « Voir codes » : nom, code, dates ; « Supprimer » (refusé pour un code hors ligne) avec confirmation | conservés |
| État vide « module optionnel » avec « Configurer Seam » | **déplacé** : un logement sans serrure dit « Aucune serrure » (déjà le cas) ; la clé se règle dans Réglages › Connexions |
| Onglet Configuration (clé, activer) | **déjà déplacé** dans Réglages › Connexions (étape 2a) |

Un appareil Seam **non rattaché à un logement** n'apparaît sur aucune fiche
(§15.6, question Q9).

### 15.3 Le SMS manuel (Q2, Q2 bis)

- `/apps/sms` (envoi à la main, modèles rapides) : **retiré**, la page devient
  un renvoi vers Réglages › Connexions, sur la carte Brevo (l'historique y est
  en lecture depuis l'étape 2a).
- L'envoi HTTP de `/api/sms` (POST sans `action`) : **retiré**, plus aucun écran
  ne l'appelle (recensé : seul `apps/sms/index.html`). `sendSms`, exportée et
  utilisée par les alertes, les ménages et les notifications, **reste** : seule
  la porte HTTP ferme (« pas de porte sans écran », Q2).

### 15.4 Case performance

1. **Un écran = un endpoint** : la fiche garde `/api/logement` (inchangé).
   Les codes et l'état des serrures ne s'y ajoutent **pas** : ils coûtent un
   appel à Seam par serrure et ne servent qu'à qui les demande. Ils se lisent
   **à l'ouverture** de la fenêtre « Codes d'accès », en **un** appel
   (`GET /api/serrures?action=logement&bien=<uuid>`), qui interroge Seam en
   parallèle pour les serrures du logement.
2. **Donnée non urgente** : sans objet — codes et état d'une serrure sont du
   temps réel.
3. **Cache navigateur** : **interdit** (un code d'accès) ; la fenêtre relit à
   chaque ouverture.
4. **`private, no-store`** sur l'action `logement`, posé avant le premier refus.
5. **Fichiers statiques** : le module de la fenêtre suit le régime des modules
   partagés.
6. **1000 lignes** : les serrures d'un logement sont lues bornées par le
   logement ; les codes viennent de Seam, une page par serrure (la réponse de
   Seam n'est pas paginée côté HôteSmart : borne dite, à vérifier en recette).
7. **Budget** : la fiche ne fait aucun appel de plus à son ouverture (test) ;
   la fenêtre, un seul (test) ; `Server-Timing` porte les requêtes. Côté
   serveur, `codes_acces` (Q13) ajoute à la fiche une à deux lectures du
   cœur, en parallèle des autres, et seulement pour un profil qui a
   `reservations` en écriture (test : aucune lecture des serrures sinon).
8. **Mesure AVANT** (production, 9 décembre 2026, Resource Timing, page
   rechargée) : `/apps/serrures` **10 appels** au chargement (1 `/api`
   — `serrures?action=config`, 334 octets — et 9 lectures Supabase, dont
   celles de l'ancien menu), chargement 1 239 ms, dernier appel à 3 315 ms ;
   puis, à l'onglet Serrures, `action=locks` (Seam), et un appel `codes` par
   serrure dépliée. **APRÈS** (staging, 11 décembre 2026, `d6421e5b`,
   Resource Timing, fiche « Recette — Création V5 ») : la fiche fait **un
   seul appel** `/api` (`/api/logement?id=`, 1 265 octets, `private,
   no-store`) et 2 lectures Supabase (session) ; chargement 473 ms, dernier
   appel à 1 747 ms ; `codes_acces: false` — staging n'a aucune serrure
   rattachée à un compte, donc pas de bouton, et la fenêtre ne s'y mesure
   pas : **sa mesure (un appel, `Server-Timing` requêtes et appels Seam) se
   fait en production, avec Thierry, sur une vraie serrure.**
   Recette du même jour, conforme : `/apps/serrures` → `/logements`,
   `/apps/sms` → `/settings?onglet=connexions#brevo`, menu ≡ sans section
   « Outils » (Réglages, Avis, Charges, Réservation directe, Aide,
   Déconnexion), ancien menu latéral repointé vers les rubriques de
   Réglages et sans « Booking & Airbnb ».

Menu ≡ et `/apps/sms` : sans objet au-delà du point 8 (un renvoi ne lit rien).

### 15.5 Sécurité

- **Le client ne désigne plus un appareil Seam.** Aujourd'hui `generateCode`,
  `codes` et `deleteCode` prennent un `lock_id` (identifiant Seam) venu du
  client, et seule la clé Seam les borne. Sur la fiche, le client désigne un
  **logement** et une **serrure du cœur** (`locks.id`) ; le serveur vérifie que
  la serrure est rattachée à ce logement, sur ce compte, et en déduit
  l'appareil.
- **La garde devient celle du logement.** Les actions de codes restent du
  domaine `reservations`, **en écriture pour les trois — lire compris**
  (Q11) : un code ouvre la porte, le voir c'est pouvoir s'en servir. Et le
  logement est la ressource : un membre limité à un logement ne touche plus
  aux serrures des autres. Aujourd'hui, sans ressource, il le pouvait. La clé
  Seam utilisée est celle du compte du logement (le titulaire) : c'est la
  délégation voulue.
- **Supprimer un code** : le serveur vérifie chez Seam que le code appartient
  bien à l'appareil de cette serrure avant de le supprimer.
- Les anciennes actions à `lock_id` libre (`locks`, `codes`, `generateCode`,
  `deleteCode`) n'ont plus d'écran après le renvoi d'`/apps/serrures` :
  **retirées**, et leur appel rend 400 « Action non reconnue » (test).
  `generateAccessCode`, exportée, n'avait aucun autre appelant (mesuré par
  `git grep`) : retirée avec elles ; `getSeamKey` reste.
- **Un code hors ligne ne se supprime pas** : le serveur le refuse en 409
  (`hors_ligne`) avant tout appel de suppression, et la fenêtre n'en propose
  pas le geste.
- Le code d'accès n'est jamais mis en cache, ni journalisé en clair côté
  serveur.

### 15.6 Questions à trancher (une par une)

- **Q8 — Où mène l'ancienne adresse `/apps/serrures`** une fois la page
  retirée ? Ce qu'elle portait est maintenant à deux endroits : la clé dans
  Réglages › Connexions, les codes sur la fiche de chaque logement.
  **Tranchée le 9 décembre 2026 : la liste des logements** (`/logements`) —
  les codes se font logement par logement.
- **Q9 — Une serrure Seam non rattachée à un logement** n'apparaît plus
  nulle part pour générer un code à la main (aucun écran ne fait le
  rattachement aujourd'hui). À mesurer en production avant de trancher : les
  appareils de la clé contre les serrures des fiches.
  **Mesuré en production le 9 décembre 2026** (lecture seule, compte de
  Thierry) : la clé Seam porte **3** appareils. « Au 23 » est rattaché à Cœur
  de vie 23 (rôle `main`), « La bulle » à La bulle (`main`), « Le 39
  Colomiers » à **aucun** logement — Colomiers est archivé ; Ofuro Futari n'a
  pas de serrure. **Tranchée le même soir : acceptable.** La serrure de
  Colomiers ne reçoit plus de code manuel ; on la rattachera le jour où elle
  resservira. (Au passage : `/apps/serrures` affichait l'état vide alors que
  l'API rendait les trois appareils — un défaut de l'ancienne page, qui part
  avec elle.)
- **Q10 — L'ancien menu** (`components/sidebar.js`, encore porté par une
  quinzaine d'anciennes pages) : ses entrées « Connexions », « Beds24 »,
  « Booking & Airbnb », « Seam Serrures », « Brevo SMS », « Mon compte »,
  « Abonnement » mènent à des pages devenues des renvois. Les repointer vers
  les rubriques (et retirer « Booking & Airbnb », Q5), ou retirer l'ancien menu
  lui-même (ce qui demande de passer ces pages à la coquille V5, hors lot) ?
  **Tranchée le 9 décembre 2026 : repointer les entrées.** Chacune mène à sa
  rubrique ; « Booking & Airbnb » est retirée ; l'ancien menu reste sur ces
  pages.
- **Q11 — Qui voit et génère les codes d'un logement ?** Le titulaire seul,
  ou aussi un membre délégué sur ce logement ?
  **Tranchée le 9 décembre 2026 : les membres avec droit Réservations** — un
  membre qui peut modifier les réservations de ce logement peut aussi voir,
  générer et supprimer ses codes. Lire demande donc `reservations` **en
  écriture** (§15.5), et le bouton « Codes d'accès » de la fiche suit le même
  droit que « Publier mes prix » (masquage doublé de la garde serveur : 403).
- **Q12 — Une serrure rattachée à deux logements** (porte d'immeuble) : un
  membre limité à l'un des deux voit-il et génère-t-il ses codes ? (Question
  née du constat 1 de la relecture 1, §15.8.)
  **Tranchée le 9 décembre 2026 : non.** Pour un membre limité, une serrure
  rattachée AUSSI à un logement hors de son périmètre est écartée — elle
  n'apparaît pas dans la fenêtre, et générer ou supprimer sur elle rend 404,
  sans appel à Seam. Le titulaire et un membre « tous les logements » la
  gardent. Cela ferme la voie du RATTACHEMENT du constat 1 : une serrure
  qu'un membre rattacherait à son logement reste rattachée au sien, donc
  écartée. **La voie de l'APPAREIL** (relecture 2, constat 1, §15.9) est
  fermée par Q14 : seul le titulaire écrit une serrure.
- **Q13 — Le droit du bouton « Codes d'accès »** : `reservations` en écriture
  seul, ou en plus `reglages` en lecture (le bloc des serrures) ? (Constat 4.)
  **Tranchée le 9 décembre 2026 : `reservations` en écriture seul.** La fiche
  (`GET /api/logement?id=`) descend `codes_acces` : `true` si ce logement a une
  serrure dont CE profil peut gérer les codes (même règle que Q12), `false`
  sinon, `null` en cas de panne. Le bouton s'affiche sur `codes_acces === true`
  et `peutPublier`, même quand le bloc des serrures est refusé. La garde
  serveur reste `reservations` en écriture.

### 15.7 Mobile

La fiche du logement et sa fenêtre suivent la coquille (une colonne au
téléphone) ; la fenêtre des codes se lit et s'utilise au doigt (champs date et
heure natifs).

### 15.8 Relecture 1 (9 décembre 2026) — rapport copié tel quel

Relecture par un agent distinct, sur `/home/claude/hotesmart-reglages-3`,
branche `reglages-v5-etape3`, plage
`7543748e8fc85d6148a7e978108a25c4552bb07c..15e04130bfee1110bfa0d08a41eae3e93d4ec176`.
Tous les fichiers cités figurent dans le diff de la plage. Suites données
sous le rapport.

````markdown
# Relecture 1 — Réglages V5, étape 3

- **Arbre lu** : `/home/claude/hotesmart-reglages-3` (aucun autre arbre ouvert)
- **Branche** : `reglages-v5-etape3`
- **SHA de tête lu** : `15e04130bfee1110bfa0d08a41eae3e93d4ec176`
- **Plage** : `7543748e8fc85d6148a7e978108a25c4552bb07c..15e04130bfee1110bfa0d08a41eae3e93d4ec176` (6 commits, 37 fichiers, ceux de `/tmp/etape3-fichiers.txt`)
- **Tests** : les 13 fichiers de tests du diff sont verts, un par un. Suite complète sur l'arbre : **10705 tests, 10705 verts, 0 rouge**. Les tests neufs rougissent bien contre le code d'avant (vérifié à la lecture : anciennes actions `locks`/`generateCode`, envoi SMS, session absente).
- Deux constats front (n° 3 et n° 8) ont été **mesurés** : module monté dans jsdom, en mémoire, sans écrire de fichier.

---


### 15.9 Relecture 2 (10 décembre 2026) — les correctifs seulement, rapport copié tel quel

Seule re-relecture permise (constat de sécurité en relecture 1). Agent
distinct, sur `/home/claude/hotesmart-reglages-3`, branche
`reglages-v5-etape3`, plage
`15e04130bfee1110bfa0d08a41eae3e93d4ec176..4c4237cb5a246f61f9f3afad3702aada93d199f1`.
Tous les fichiers cités figurent dans le diff de la plage.

````markdown
# Relecture 2 — Réglages V5, étape 3 (les correctifs seulement)

- **Arbre lu** : `/home/claude/hotesmart-reglages-3`. Aucun autre arbre ni clone n'a été ouvert.
- **Branche** : `reglages-v5-etape3`
- **SHA de tête lu** : `4c4237cb5a246f61f9f3afad3702aada93d199f1`
- **Plage** : `15e04130bfee1110bfa0d08a41eae3e93d4ec176..4c4237cb5a246f61f9f3afad3702aada93d199f1`, soit 2 commits (`55220a64`, `4c4237cb`) et 19 fichiers, ceux de `/tmp/etape3-correctifs.txt`. Tous les fichiers cités ci-dessous en font partie.
- **Tests** :
  - Les 5 fichiers de tests de la plage passent, lancés un par un : `endpoints-groupe4` 40/40, `logement-endpoint` 39/39, `logement-fiche-dom` 116/116, `serrures-du-logement` 22/22, `serrures-vue-dom` 35/35.
  - Suite complète sur l'arbre : **10730 tests, 10730 verts, 0 rouge**.
- **Mesures** : trois scénarios ont été rejoués en mémoire (`node -e`, sans écrire de fichier) contre le vrai `lib/serrures/du-logement.js`. Le vrai `getCode` de `lib/providers/seam.js` a aussi été appelé sur un 404 simulé. L'arbre n'a pas bougé (`git status` : seul `node_modules` non suivi).

## Verdict sur le constat 1 de la relecture 1 : **NON FERMÉ**

Ce qui est fermé :
- Le **lien** `property_locks` est fermé sur les trois actions (`logement`, `genererCode`, `supprimerCode`) et sur `codes_acces`.
- La serrure doit appartenir au compte, et une serrure sans `user_id` est écartée.
- Pour un membre limité, une serrure rattachée aussi à un logement hors de son périmètre est écartée.
- Les deux appelants passent le périmètre : `api/serrures.js:87` et `api/logement.js:189-192`.

Ce qui reste ouvert : l'**appareil** désigné par la serrure. Le membre peut toujours réécrire cette colonne (constat 1 ci-dessous). Une seconde faille, conditionnée par les données, est décrite au constat 2.

---

## 1. SÉCURITÉ — un membre limité peut toujours viser la porte d'un autre logement, en réécrivant `locks.seam_device_id`

**Où** :
- `lib/serrures/du-logement.js:53-59` : l'appareil vient de `k.seam_device_id`, qui est la seule preuve retenue.
- Affirmations contredites :
  - `docs/specs/spec-reglages-v5.md:1887-1888` : « C'est aussi ce qui ferme le constat 1 ».
  - `docs/kb/codes-acces.md:142-145`.
  - `lib/serrures/du-logement.js:30-33`.

**Le problème.** Q12 vérifie **à quels logements** une serrure est rattachée. Elle ne vérifie pas **quel appareil** cette serrure désigne. Or :
- La table `locks` est lisible sans périmètre. La relecture 1 le relevait déjà (copiée en `docs/specs/spec-reglages-v5.md:1929`).
- Elle est aussi **inscriptible sans périmètre**. La politique RLS `locks_write` est `for all` (insertion, modification, suppression) avec `can_write(user_id, 'reglages')`, sans bien.

Un membre `reglages: write` limité à A1 peut donc modifier, créer ou supprimer **n'importe quelle** ligne `locks` du compte. Aucun écran ni endpoint du dépôt n'écrit `locks` : seul un appel direct à Supabase avec le jeton du membre le permet. C'est exactement la manœuvre du scénario de la relecture 1.

**Scénario.**
- **Données** : compte T, logements A1 (`lk-1`) et A2 (`lk-2`, appareil `dev-A2`). Membre M : `property_scope: selected` = {A1}, `reservations: write`, `reglages: write`.
1. M lit `locks` et obtient `dev-A2`.
2. M passe `lk-2.seam_device_id` à `'x'`, pour libérer la contrainte d'unicité, puis `lk-1.seam_device_id` à `dev-A2`. La RLS accepte les deux écritures.
   - Variante : M supprime `lk-2`. La cascade efface aussi le rattachement à A2, que la RLS de `property_locks` lui aurait refusé. M crée ensuite une serrure `{ user_id: T, seam_device_id: dev-A2 }` et la rattache à A1.
3. `lk-1` est du compte et rattachée à A1 seul : elle passe le filtre « du compte » **et** le filtre Q12. Avec `GET ?action=logement&bien=A1`, M lit les codes des voyageurs de A2. Avec `POST genererCode { bien: A1, serrure: 'lk-1' }`, il crée un code valide sur la porte de A2, avec la clé Seam de T.

**Mesuré.** `genererCode({ perimetre: ['chx-bulle', <uuid>], serrure: 'lk-1' })`, où `lk-1` est rattachée à `chx-bulle` seule et porte l'appareil de l'autre logement. Résultat : 200, et `generateCode` est appelé sur `dev-autre`.

**Effet de bord hors du diff, même cause.** Le cron des codes d'arrivée lit lui aussi `locks.seam_device_id`. Après l'échange, les voyageurs de A1 recevraient un code de la porte de A2. Ce chemin existait avant le lot. Le lot rend la faille exploitable directement depuis la fenêtre.

**Correctif proposé** (une décision de Thierry, puis une migration) :
- (a) **Réserver les écritures sur `locks` au titulaire du compte** (`auth.uid() = user_id`) ou, au minimum, aux membres « tous les logements ». Aucun écran n'écrit `locks`, donc ce changement ne coûte rien au fonctionnement.
  - Appliquer la migration sur staging et en prod **avant le merge**.
  - Joindre un script de vérification : un membre limité qui fait un PATCH sur `locks` est refusé, le titulaire passe.
  - Il n'y a pas d'autre défense côté serveur : une fois l'échange fait, rien dans le cœur ne distingue un appareil réécrit d'un vrai.
- (b) Sinon, écrire le risque comme **accepté** au §15.5. Cela contredirait l'intention de Q12.
- Dans les deux cas, corriger les affirmations de fermeture, qui sont fausses aujourd'hui : « ferme le constat 1 » dans la spec et dans la lib, et la promesse de la KB qu'un rattachement ajouté à la main suffit à fermer la serrure.

⚠ Selon la règle du dépôt, cette relecture est la dernière. Le correctif ne repassera pas en relecture : sa preuve doit donc être le script de vérification de la migration.

---

## 2. SÉCURITÉ (dépend des données) — la vérification des rattachements ignore ceux dont `user_id` est vide ou diffère

**Où** : `lib/serrures/du-logement.js:65-71`. La seconde lecture filtre `.eq('user_id', compte)`.

**Le problème.** La question posée par Q12 est : « cette serrure est-elle rattachée à un logement hors du périmètre ? ». Le code n'y répond qu'avec les lignes `property_locks` dont `user_id = compte`. Or `property_locks.user_id` accepte la valeur nulle. Un rattachement ancien de la serrure à A2 avec `user_id` nul est donc **invisible** pour le test, qui laisse passer : l'échec est ouvert.

Ce filtre vient de la proposition de la relecture 1 (son point 2, « `property_locks` filtré par `lock_id` et `user_id = compte` »). C'est la proposition qui était trop large.

**Scénario mesuré.**
- Données : `lk-3` est rattachée à `chx-autre` par une ligne dont `user_id` est nul. M ajoute le rattachement `{ lk-3, chx-bulle, user_id: T }`, que la RLS lui accepte.
- Résultat : `genererCode(serrure: 'lk-3', perimetre: ['chx-bulle', <uuid>])` rend 200, et `generateCode` est appelé sur `dev-autre`.
- M ne peut pas créer lui-même la ligne au `user_id` nul (la RLS le refuse). Le risque dépend donc des données de production.

**Correctif.**
- Retirer `.eq('user_id', compte)` de la seconde lecture. `lock_id` désigne une serrure déjà prouvée du compte (ligne 53), donc **tout** rattachement de cette serrure compte, quel que soit son `user_id`. L'échec devient fermé.
- Ajouter un test.
- Élargir la mesure « À mesurer avant le go prod » (`docs/specs/spec-reglages-v5.md:2091-2096`) aux rattachements. SQL en lecture seule, lignes courtes pour le collage :

```sql
select count(*) from property_locks pl
join locks l on l.id = pl.lock_id
where pl.user_id is null
   or pl.user_id <> l.user_id;
```

---

## 3. Mineur (échec fermé, pas une fuite) — une serrure rattachée sous la clé CIBLE d'un bien en migration est retirée au membre qui a droit à ce logement

**Où** :
- `lib/serrures/du-logement.js:64` et `:71`.
- Le périmètre vient de `refsDuPerimetre` (`api/serrures.js:87`, `api/logement.js:190`).

**Le problème.** Le périmètre fusionne `property_ids` (UUID) et `property_refs`. Le trigger qui tient `property_refs` n'y met que le `provider_property_id`, jamais `migration_target_property_id`. Pourtant, `serruresDuLogement` lit bien les rattachements sous la clé cible (via `clesTextDuBien`).

Conséquence : une serrure de A1 rattachée sous la clé cible de A1, ou sous une ancienne clé de A1 restée en base, est jugée « hors périmètre ». Le membre la perd dans la fenêtre, reçoit `codes_acces: false`, et un 404 sur ses codes. Le titulaire la garde. Le cas « UUID ou référence texte » est bien traité : `property_locks.property_id` est en texte et se compare aux références.

**Mesuré.** Bien avec `provider_property_id: 'b24-1'` et `migration_target_property_id: 'chx-bulle'`, serrure rattachée à `chx-bulle`. Membre `[BIEN.id, 'b24-1']` : `[]`. Titulaire : `['lk-1']`.

**Correctif.** Ajouter à l'ensemble des clés permises le `migration_target_property_id` des biens du périmètre (une lecture de `properties` sur leurs UUID). À défaut, l'écrire dans la KB comme limite connue.

---

## 4. Mineur — `.limit(500)` sur la lecture des rattachements tronque du côté OUVERT

**Où** : `lib/serrures/du-logement.js:69`.

**Le problème.** Si une serrure a plus de 500 rattachements, ceux qui sont coupés ne comptent pas dans `hors`, et la serrure passe. Un membre ne peut pas provoquer ce cas : la contrainte unique `(lock_id, property_id)` et la RLS limitent ses ajouts aux clés de son périmètre. Mais le code va contre la règle 6 du dépôt (« jamais de lecture tronquée en silence »), et du côté dangereux.

**Correctif.** `if ((tous || []).length >= 500) throw new Error(...)` : échec fermé, comme la panne de lecture deux lignes plus haut. Sinon, paginer.

---

## 5. Mineur — l'option `perimetre` vaut `null` par défaut, c'est-à-dire « titulaire »

**Où** : `lib/serrures/du-logement.js:35`, `:106`, `:128`, `:160`, `:186`.

**Le problème.** Un futur appelant qui oublie l'option obtient la sémantique la plus large, sans erreur. Les deux appelants actuels la passent bien (`api/serrures.js:87`, `api/logement.js:190`).

**Correctif.** Rendre l'option obligatoire : lever si elle vaut `undefined`, et faire passer `null` explicitement pour le titulaire. Les tests de la lib le passeront eux aussi.

---

## 6. Mineur — des tests qui ne peuvent pas voir ce qu'ils annoncent

- **`Server-Timing`** (`tests/endpoints-groupe4.test.js:417`) : le test lit le **texte source** avec une expression régulière. Il passerait même si le compte était faux à l'exécution, par exemple si le contexte `AsyncLocalStorage` se perdait. À la lecture, le code est juste : tout le traitement est enveloppé dans `compterRequetes`, et `requetesJusquIci()` est lu avant de répondre. Le test, lui, ne le prouve pas.
- **404 contre 503 à la suppression** : la distinction repose sur `e.status`, posé par `lib/providers/seam.js:61-62`. Le test de la lib (`tests/serrures-du-logement.test.js:221`) fournit un fournisseur factice qui pose `status` lui-même, et aucun test d'endpoint n'envoie `supprimerCode` vers un code inconnu, alors que le banc `seamBanc` rend déjà 404 sur `/access_codes/get` (`tests/endpoints-groupe4.test.js:307`). Si quelqu'un retirait `e.status = r.status`, tout 404 de Seam deviendrait un 503, et rien ne rougirait.
  - Mesuré aujourd'hui : le vrai `getCode` lève bien avec `status = 404`.
  - À ajouter : un test d'endpoint où un code inconnu donne 404, et un Seam qui rend 500 donne 503 sans suppression.
- **Constat 2** : les deux bancs filtrent `property_locks` par `user_id` **exactement comme le code** (`tests/serrures-du-logement.test.js:52`, `tests/endpoints-groupe4.test.js:95`). Ils ne peuvent donc pas contenir un rattachement qui échappe à ce filtre.

---

## 7. Mineur — le guide ne dit pas ce que Q12 et Q13 ont décidé

- `pages/guide.html:547` dit « sous « Serrure », touchez « Codes d'accès » ». Depuis Q13, un membre « réservations seulement » voit le bouton **sans** la ligne « Serrure », qui relève de `reglages` (`shared/logement-fiche.js:1198-1217`).
- `pages/guide.html:554`, « Qui peut le faire », omet Q12 : une porte partagée avec un logement hors du périmètre d'un membre lui est fermée.

---

## Les autres correctifs, vérifiés sans constat

- **Constat 5 (404 ou 503)** : un 404 de Seam donne 404. Toute autre erreur donne 503 `seam`, y compris une erreur sans statut (délai dépassé, réponse qui n'est pas du JSON), et rien n'est supprimé. Le message `err_seam` est affiché (`shared/serrures-vue.js:89`).
- **Constat 6 (`Server-Timing`)** : `t0` est pris en tête du handler, et toute la requête est comptée (session, garde, clé Seam, lecture). Les appels à Seam ne sont pas comptés comme requêtes Supabase : c'est voulu, ils sont annoncés à part.
- **Constat 7 (405 avant la clé)** : la méthode est contrôlée avant `getSeamKey` (`api/serrures.js:100-104`), après la garde. Un membre sans droit reçoit donc 403 avant 405, ce qui est acceptable. L'en-tête privé est déjà posé à ce moment-là. C'est testé.
- **Constats 3 et 8 (numéro jamais perdu, état « en vol », lecture unique)** :
  - `enVol` reste vrai pendant la relecture qui suit un geste.
  - « Actualiser » est ignoré pendant un geste, et une lecture périmée est ignorée grâce au jeton `lecture`.
  - Si la relecture échoue, le numéro est placé en tête de la fenêtre, avec `role="status"`.
  - Tous ces cas sont testés.
  - Réserve sans gravité : le prochain « Actualiser » efface ce bloc. Le code reste alors visible dans la liste dès que Seam répond.
- **Constat 2 (`refusGeres`)** : les codes 400, 409, 500 et 503 sont déclarés, plus 404 pour la suppression. La barre globale tait déjà 401, 403 et 404 par défaut, donc plus aucun refus n'est dit deux fois.
- **Constat 10 (lien vers Réglages)** : le lien n'est montré qu'au titulaire (`pages/logement.html:726`). Les autres lisent « demandez au titulaire » (`err_cle_membre`, présent dans les trois langues). C'est de l'interface seulement : la clé reste protégée par sa propre garde.
- **Q13 (`codes_acces`, `api/logement.js:189-201`)** :
  - Même droit (`reservations` en écriture sur le bien) et même règle de périmètre que la fenêtre.
  - `false` sans le droit, sans aucune lecture des serrures (testé).
  - `null` en cas de panne, la promesse est rattrapée, et la fiche ne tombe pas.
  - Le bouton exige `codes_acces === true` **et** le droit de publier ; la garde serveur rend 403 de toute façon.
- **Profil inactif ou invitation non acceptée** : `refsDuPerimetre` rend `[]`, donc rien n'est ouvert, et la garde refuse de toute façon.
- **Membre « tous les logements »** : périmètre `null`, il garde la porte partagée, conformément à Q12.
- **Serrure sans `user_id`** : écartée, l'échec est fermé. La mesure avant prod est prévue au §15.8 (à élargir, voir le constat 2).
- **Q12 dans la fenêtre** : les tests rougissent bien contre le code d'avant. À `55220a64`, sans `perimetre`, `lk-3` serait listée puis générée en 200.
````

**Suites.** Corrigés sans nouvelle relecture : 2 (plus de filtre `user_id`
sur les rattachements, testé avec un rattachement sans `user_id` et un
d'un autre compte), 3 (les clés du logement lui-même comptent dans le
périmètre, clé cible de migration comprise), 4 (borne atteinte = refus),
5 (`perimetre` obligatoire), 6 (404 et 503 à la suppression par le vrai
fournisseur), 7 (guide). Le test `Server-Timing` lit bien l'exécution :
hors comptage, l'en-tête dirait « null requêtes » et la forme `\d+
requêtes` rougirait.

**Constat 1 : Q14 tranchée (a) — migration ci-dessous ; fermé quand son
contrôle est vert sur la base.** Il n'y aura pas de troisième
relecture : si la migration est retenue, sa preuve est son script de
vérification (un PATCH d'un membre limité refusé, celui du titulaire
accepté), sur staging puis en production.

- **Q14 — Qui peut écrire une serrure (`locks`) dans la base ?** La règle
  d'accès actuelle (`locks_write`) laisse un membre `reglages` en écriture,
  même limité à un logement, modifier toute serrure du compte — donc
  changer l'appareil d'une de ses serrures pour celui d'un autre logement,
  et en obtenir les codes. Aucun écran n'écrit `locks` aujourd'hui.
  (a) Réserver ces écritures au titulaire, par une migration ; (b) accepter
  le risque et l'écrire ici.
  **Tranchée le 10 décembre 2026 : (a), réserver au titulaire.** Migration
  `migrations/2026-12-10-serrures-ecriture-titulaire.sql` : `locks_write`
  devient `auth.uid() = user_id` (lecture inchangée). Contrôle
  `migrations/2026-12-10-controle-serrures-ecriture-titulaire.sql`, en
  lecture seule (transaction annulée) : la politique, puis un ESSAI
  d'écriture sous le rôle des navigateurs — un autre que le titulaire
  modifie 0 serrure, le titulaire 1. **À appliquer sur staging avant la
  recette, et en production sur go de Thierry AVANT le merge** ; le contrôle
  doit rendre 4 lignes `ok = true` sur chaque base. C'est la preuve du
  correctif (pas de troisième relecture). Coût fonctionnel nul : aucun code
  navigateur n'écrit `locks` (test). Effet de bord voulu : le cron des codes
  d'arrivée lit lui aussi `locks.seam_device_id`, que plus personne d'autre
  que le titulaire ne peut changer.
  **Appliquée sur STAGING le 10 décembre 2026 (23:32), par Thierry** ;
  contrôle à 23:51 : « 4 sur 4 » — 1 titulaire seul (`(auth.uid() =
  user_id)`), 2 RLS et lecture, 3 un autre : 0 serrure modifiée, 4 le
  titulaire : 1 modifiée. Le contrôle a été réécrit deux fois ce soir-là :
  l'éditeur SQL n'affiche que la dernière instruction (d'où le bloc `do` qui
  finit par une exception, qui annule ET affiche), et staging n'avait aucune
  serrure rattachée à un compte (d'où la serrure d'essai, créée par le bloc
  au nom du premier compte de `profiles_legacy`, que la clé `fk_locks_user`
  exige, et annulée avec le reste).
  **Appliquée en PRODUCTION le 11 décembre 2026 (00:54), par Thierry, sur
  son go** ; contrôle à 00:56 : « 4 sur 4 » (mêmes quatre points). Puis les
  comptages en lecture seule (§15.8) : 3 serrures, 2 rattachements,
  **0** serrure rattachée sans compte, **0** rattachement sans compte,
  **0** rattachement dont le compte diffère de celui de la serrure, **0**
  rattachement orphelin. Aucune serrure de production n'est écartée par
  l'exigence `locks.user_id` ; la troisième serrure n'est rattachée à
  aucun logement (Q9).

## 1. SÉCURITÉ — un membre limité à un logement peut atteindre la serrure d'un autre logement en la rattachant au sien

**Où** : `lib/serrures/du-logement.js:25-48` (`serruresDuLogement`), utilisé par `api/serrures.js:76` et `:86-117` pour les trois actions.

**Le problème.** Le serveur fait confiance au lien `property_locks` → `locks` comme seule preuve qu'une serrure « est celle du logement ». Or ce lien peut être écrit par un membre dont le périmètre est restreint :
- d'après les politiques RLS, la table `locks` est lisible avec `reglages` en lecture **sans périmètre** (`can_read(user_id, 'reglages')`) : un membre voit les identifiants de **toutes** les serrures du compte ;
- `property_locks` est inscriptible avec `reglages` en écriture **sur le bien de la ligne** : rien ne vérifie que `lock_id` désigne une serrure de ce logement, ni même de ce compte (la clé étrangère ne regarde pas les droits).

Avant ce diff, c'était sans conséquence : les actions de codes n'étaient pas délégables (le compte visé était celui de l'appelant). Ce diff ouvre la **délégation** (Q11, avec la clé Seam du titulaire), donc l'intégrité de `property_locks` devient une frontière de sécurité.

**Scénario concret.** Compte du titulaire T, logements A1 et A2, une serrure chacun (`lk-1` ↔ A1, `lk-2` ↔ A2). Membre M : périmètre « sélection » = {A1}, `reservations: write`, `reglages: write`.
1. M lit `locks` depuis le navigateur (RLS) et obtient `lk-2`.
2. M insère `property_locks { user_id: T, property_id: <clé texte de A1>, lock_id: lk-2 }`. La RLS accepte, puisque A1 est dans son périmètre. On peut aussi passer par l'écran d'association serrure ↔ bien, qui liste toutes les serrures du compte.
3. `GET /api/serrures?action=logement&bien=A1` : la garde passe (A1 est dans le périmètre), `serruresDuLogement` rend `lk-2`, et Seam est interrogé avec la clé de T. **M lit les numéros de porte des voyageurs de A2.**
4. `POST { action: 'genererCode', bien: A1, serrure: 'lk-2' }` crée **un code valide sur la porte de A2**. Sur une serrure connectée, `supprimerCode` permet aussi de retirer les codes des voyageurs de A2.

Variante sans manœuvre : une serrure **réellement partagée** (porte d'immeuble rattachée à A1 et à A2) donne au membre limité à A1 les numéros des voyageurs de A2. C'est peut-être voulu, mais ce n'est écrit nulle part : la décision revient à Thierry.

Variante entre comptes, plus faible : `locks.user_id` n'est jamais comparé au compte. Un rattachement vers la serrure d'un autre compte (UUID à connaître) ferait sortir son nom et sa marque. Les appels Seam échoueraient, puisque la clé n'est pas la bonne. La spec §15.5 (`docs/specs/spec-reglages-v5.md:1817-1820`) dit « le serveur vérifie que la serrure est rattachée à ce logement, **sur ce compte** » : c'est vrai pour la ligne de lien, pas pour la serrure.

**Correctif proposé.**
1. Dans `serruresDuLogement`, exiger que la serrure soit du compte : `locks!inner(id, label, brand, seam_device_id, user_id)` et `.eq('locks.user_id', compte)`, ou un filtre JS `k.user_id === compte`. Avant, mesurer en production les lignes `locks.user_id IS NULL`, puisque la colonne accepte la valeur nulle.
2. Pour un appelant qui n'est pas titulaire, ne retenir une serrure que si **tous** les logements auxquels elle est rattachée (`property_locks` filtré par `lock_id` et `user_id = compte`) sont dans son périmètre. Il faut pour cela passer `garde.contexte` à la lib. Sinon, refuser en 403 ou ne pas exposer la serrure.
3. Test : membre en `property_scope: 'selected'` sur A1, lien `lk-2` (serrure de A2) rattaché aussi à A1. Attendu : `lk-2` absente de `logement`, et `genererCode` refusé, sans aucun appel Seam.
4. Si Thierry préfère accepter le risque (un membre `reglages: write` est de confiance), l'écrire au §15.5 comme risque accepté.

---

## 2. Défaut — chaque refus de la fenêtre affiche aussi la barre rouge globale (« deux messages pour un refus »)

**Où** : `shared/api-client.js:139-145`. Les trois appels de `api.serrures` ne déclarent pas `refusGeres`.

**Le problème.** La fenêtre affiche elle-même ses refus : clé absente (400), refus de dates (400), `hors_ligne` (409), panne (500/503). Le client journalise pourtant ces statuts sans `gere: true`. En production, la barre d'erreur globale ne passe sous silence que 401, 403 et 404 : pour 400, 409, 500 et 503, l'hôte lit le message de la fenêtre **et** la barre « Une erreur est survenue ». C'est exactement le défaut corrigé pour la fenêtre des entités juridiques (recette du 9 novembre 2026), dont le client déclare `{ refusGeres: [400, 404, 409, 503] }` quelques lignes plus bas.

**Scénario.** Clé Seam désactivée sur le compte. L'hôte ouvre « Codes d'accès » et lit « Aucune clé Seam n'est enregistrée… » dans la fenêtre, plus la barre rouge générique en bas d'écran. Même chose pour « Un code dure au plus un an » (refus serveur `trop_long`).

**Correctif.** Ajouter `{ refusGeres: [400, 409, 500, 503] }` aux trois appels de `serrures` dans `shared/api-client.js`, et un test qui vérifie la déclaration, comme pour les entités juridiques.

---

## 3. Défaut — le numéro d'un code fraîchement généré est perdu si la relecture échoue (mesuré)

**Où** : `shared/serrures-vue.js:256-275`.

**Le problème.** Après un `generer` réussi, la vue appelle `charger()`, qui **efface** `racine`. Le numéro n'est affiché que dans la section **relue**. Si la relecture échoue (Seam ou serveur indisponible juste après la création), `charger()` peint « Les codes ne sont pas lisibles… », la section n'existe plus, et le numéro reçu du serveur n'est jamais montré.

**Scénario mesuré** (jsdom, `lire` qui réussit puis rend 500, `generer` qui rend `code: '4821'`) : après la soumission, la fenêtre affiche seulement `[serrures.err_lecture]`, et `4821` n'apparaît nulle part. Un vrai code de porte valable 7 jours existe donc chez Seam sans que l'hôte en connaisse le numéro. Il en génère un second, et deux codes valides circulent.

**Correctif.** Afficher le résultat **indépendamment** de la relecture : le peindre dans une zone hors de la liste repeinte (en tête de `racine` après `charger()`, quel que soit son sort), ou ne pas repeindre la liste en cas d'échec de la relecture. Ajouter un test : relecture en panne après génération, le numéro reste visible.

---

## 4. Défaut — le droit du bouton « Codes d'accès » n'est pas celui que disent la spec et la KB

**Où** : `shared/logement-fiche.js:1198-1212` (le bouton vit **dans** la branche du bloc `serrures`). Affirmations contredites : `docs/kb/codes-acces.md:118-119` (« présent dès qu'une serrure est rattachée et que le profil a `reservations` en écriture sur ce logement ») et `docs/specs/spec-reglages-v5.md:1875-1876` (« suit le même droit que « Publier mes prix » »).

**Le problème.** Le bloc `serrures` de la fiche est refusé à qui n'a pas `reglages` en lecture. Le bouton exige donc **en plus** `reglages: read`, ce que ni Q11, ni la KB, ni le serveur n'exigent. Le test `tests/logement-fiche-dom.test.js` (« ABSENT … quand les serrures sont refusées ») fige ce comportement comme voulu. À l'inverse, `GET …action=logement` rend à un membre `reservations: write` / `reglages: none` le nom, la marque, l'état et la batterie des serrures. La fiche, elle, range ces informations sous `reglages`, et le commentaire qui justifiait ce rangement par l'ancienne action `locks: ['reglages', 'read']` ne correspond plus à rien, puisque `api/serrures.js:50-55` retire cette action.

**Scénario.** Membre « réservations seulement » (`reservations: write`, `reglages: none`) sur La bulle : le serveur l'autorise (200), mais il ne voit jamais le bouton. La KB lui promet le contraire.

**Correctif.** Faire trancher Thierry, puis aligner les trois :
- (a) le bouton suit `reservations: write` seul : il faut alors savoir qu'une serrure existe sans le bloc `reglages`, par exemple un booléen « a une serrure » descendu par l'endpoint de la fiche ;
- (b) on garde la double condition, et on corrige la KB, la spec §15.6 Q11 et peut-être la garde serveur (`reglages: read` en plus pour `logement`).

---

## 5. Mineur — une panne de Seam à la suppression est lue comme « ce code n'est pas sur cette serrure »

**Où** : `lib/serrures/du-logement.js:165-169`.

**Le problème.** `try { lu = await getCode(...) } catch { lu = null }`, puis 404 « Ce code n'est pas sur cette serrure ». Une panne Seam (500, délai dépassé) devient ainsi un refus de fait. Le dépôt pose que « je ne sais pas » n'est pas « non ». Côté écran, le libellé générique masque la différence, mais les journaux serveur et les codes de statut mentent.

**Correctif.** Ne rendre 404 que si Seam répond « introuvable » (statut 404 de `seamFetch`) ou si le `device_id` diffère. Pour toute autre erreur, laisser lever (500) ou rendre 503.

---

## 6. Mineur — `Server-Timing` ne compte qu'une partie de la requête

**Où** : `api/serrures.js:87-96`.

**Le problème.** `t0` est pris **après** la garde, et `compterRequetes` n'enveloppe que `lireLeLogement`. La session, la résolution du bien, le profil et les droits, puis `getSeamKey`, ne sont ni chronométrés ni comptés. L'en-tête annonce environ 2 requêtes là où la requête en fait 5 à 7. La mesure « APRÈS » du §15.4 (point 8) s'appuiera sur ce chiffre. Les autres endpoints d'écran comptent depuis le début du handler.

**Correctif.** Prendre `t0` en tête du handler et envelopper tout le traitement dans `compterRequetes`, ou utiliser `requetesJusquIci()` comme les endpoints d'écran.

---

## 7. Mineur — le 405 arrive après la lecture de la clé

**Où** : `api/serrures.js:88-92` et `:100`.

**Le problème.** `getSeamKey` est appelé avant le contrôle de méthode. Un `POST action=logement` coûte une lecture inutile, et sur un compte sans clé il rend 400 « Clé Seam non configurée » au lieu de 405. L'en-tête privé est bien déjà posé : ce n'est pas un problème de cache.

**Correctif.** Contrôler la méthode attendue par action (GET pour `logement`, POST pour les deux autres) avant `getSeamKey`.

---

## 8. Mineur — « Actualiser » pendant une génération en vol fait perdre le message d'erreur (mesuré)

**Où** : `shared/serrures-vue.js:347` (Actualiser sans garde d'état « en vol ») et `:276-282`.

**Le problème.** « Actualiser » repeint `racine` pendant que `generer` est en vol. Si la génération échoue ensuite, le message est écrit dans le formulaire **détaché** : l'hôte ne voit rien, et le formulaire a disparu.

**Scénario mesuré** (jsdom : soumission, `charger()` pendant l'attente, puis refus `trop_long`) : `refus_trop_long` n'apparaît pas dans la fenêtre. Deux clics rapides sur « Actualiser » lancent aussi deux lectures, et la dernière qui répond l'emporte.

**Correctif.** Désactiver « Actualiser » tant que `enVol` vaut vrai (ou l'ignorer), et ne garder qu'une lecture à la fois (jeton de génération : on ignore une réponse périmée).

---

## 9. Mineur — accessibilité après une génération ou une suppression

**Où** : `shared/serrures-vue.js:263-275` et `:220-223`.

**Le problème.** Après la repeinte, le focus tombe sur `body`. Le résultat « Code généré » n'est ni annoncé (pas de `role="status"` ni d'`aria-live`) ni focalisé : un lecteur d'écran n'apprend pas le numéro. Le piège de focus rattrape la tabulation suivante, mais rien n'est dit.

**Correctif.** Mettre `role="status"` sur `[data-resultat]` (ou y placer le focus, avec `tabindex="-1"`). Après une suppression, remettre le focus sur la section de la serrure ou sur « Actualiser ».

---

## 10. Mineur — le lien « Ouvrir Réglages › Connexions » est sans issue pour un membre

**Où** : `shared/serrures-vue.js:175-178`.

**Le problème.** Depuis Q11, la fenêtre sert aussi des membres délégués. Pour eux, « clé absente » mène à Réglages, qui est réservé au titulaire.

**Correctif.** N'afficher le lien qu'au titulaire (la page connaît `estTitulaire()` : le passer en option), et dire aux autres « Demandez au titulaire du compte… ».

---

## 11. Mineur — voile en couleur littérale

**Où** : `shared/serrures-vue.js:26`.

**Le problème.** `background: rgb(0 0 0 / 0.4)` ne passe pas par le jeton `--scrim` du thème, qui existe et change en mode sombre. Il n'y a pas d'hexa, donc le test passe. Un précédent identique existe dans la fenêtre des entités juridiques.

**Correctif.** `background: var(--scrim)`.

---

## 12. Mineur — trous de tests et de documentation

- **Le périmètre restreint n'est jamais testé sur l'endpoint des codes.** Tous les profils de `tests/endpoints-groupe4.test.js` sont en `property_scope: 'all'`. La promesse centrale du §15.5 (« un membre limité à un logement ne touche plus aux serrures des autres ») n'a pas de test dédié : il faut un membre en `selected` sur un autre logement → 403 sur `logement`, `genererCode` et `supprimerCode`, sans appel Seam. Le test du constat 1 compléterait.
- **Le chemin réel de génération n'est traversé par aucun test.** `tests/serrures-du-logement.test.js` injecte toujours `fournisseur`, et `tests/endpoints-groupe4.test.js` ne teste `genererCode` qu'en 403 et en 405. La chaîne `api/serrures.js` → `genererCode` → `lib/providers/seam.js` (`generateCode` avec `pollForPin: false`, puis `getCode`) n'est exécutée nulle part. Le contrat lu à la main est juste (`seam_code_id`, `code`), mais c'est exactement la famille du défaut « envoi par défaut jamais exécuté ». À ajouter : un test d'endpoint avec le banc `seamBanc` (route `/access_codes/create`) et une pause injectée ou un temporisateur factice.
- **Guide utilisateur** : aucune section sur les codes d'accès de la fiche, alors que la règle du dépôt est d'alimenter le guide à chaque fonctionnalité.

---

## Catégories sans constat

- **Identifiant d'appareil Seam venu du client** : aucun. Le client n'envoie que `bien`, `serrure` (id du cœur) et `code`, et `device_id` ne sort jamais vers l'écran (testé). Les anciennes actions rendent 400 « Action non reconnue » (testé), et `generateAccessCode` n'a plus aucun appelant.
- **Suppression** : l'appartenance du code est bien vérifiée chez Seam (`device_id` du code = appareil de la serrure) avant `deleteCode`, et un code hors ligne est refusé en 409 avant toute suppression (testé, y compris par le vrai provider). Seule réserve : le constat 5.
- **Clé Seam** : c'est celle du compte **du logement** (`garde.accountUserId` = propriétaire du bien), testé avec l'en-tête `Authorization`.
- **`private, no-store`** : posé par `verifierSession` avant le premier refus, donc avant le 400 « Action non reconnue », le 400 « bien requis », le 403 et le 405 (testé). Aucun cache côté vue : pas de stockage, relecture à chaque ouverture.
- **`api/sms.js`** : rien à signaler. `verifierSession` en tête (401 sans session, avant toute lecture, testé) ; l'identité reste la personne connectée, comme avant ; l'envoi HTTP rend 400 sans appel à Brevo ni écriture. `sendSms` reste exportée et inchangée, et ses appelants serveur (alertes, ménages, notifications, surréservation) la chargent par `require`. Les autres appelants HTTP n'utilisent que `saveConfig`, `toggleConfig`, `saveSender`, `senders` et `logs`.
- **Front, autres points** : pas de texte en dur, d'hexa ou d'emoji dans la vue ; i18n complet (fr/en/es, 2376 clés chacune, vérificateur i18n du dépôt vert) ; `aria-modal` doublé d'un vrai piège de focus, Échap, voile et croix ferment, focus rendu (testé) ; double clic et double envoi gardés par `enVol` et `disabled` ; dates saisies en heure locale puis converties en ISO UTC, affichées en local (l'ancien décalage UTC est corrigé) ; « Supprimer » absent pour un code ou une serrure hors ligne.
- **Menu ≡ et ancien menu** : plus de section « Outils » dans aucune page ; « Réservation directe » derrière le drapeau du titulaire ; liens de l'ancien menu repointés vers des renvois existants ; aucune clé i18n orpheline.
- **À vérifier en recette (hors diff)** : `generateCode` force toujours `is_offline_access_code: true`. Sur une serrure **connectée**, « Générer un code » pourrait donc être refusé par Seam. Ce comportement est hérité de l'ancienne page, et les serrures réelles sont toutes Igloohome hors ligne.
````

**Suites (en cours, 9 décembre 2026 au soir).** Corrigés sans attendre
(techniques) : 1, partie « la serrure doit être du compte » ; 2 ; 3 ; 5 ; 6 ;
7 ; 8 ; 9 ; 10 ; 11 ; 12 (périmètre restreint testé, génération réelle
traversée, guide utilisateur). Puis, sur les décisions de Thierry du même soir : 1,
partie « serrure rattachée hors du périmètre du membre » (Q12 : écartée), et 4
(Q13 : le bouton suit `reservations` en écriture seul, `codes_acces`
descendu par la fiche). Le constat 1 est de sécurité : ses correctifs
repassent UNE relecture.

**À mesurer avant le go prod** : la serrure doit désormais appartenir au
compte (`locks.user_id`). Une serrure de production sans `user_id` serait
écartée — de la fenêtre comme de `codes_acces`. Compter en production, en
lecture seule, les serrures rattachées à un logement dont `user_id` est vide
ou diffère du compte du logement ; si le compte n'est pas zéro, c'est une
correction de données à faire sur go de Thierry, avant le merge. Et compter
aussi les rattachements incohérents (relecture 2, constat 2) :
`select count(*) from property_locks pl join locks l on l.id = pl.lock_id
where pl.user_id is null or pl.user_id <> l.user_id;`
