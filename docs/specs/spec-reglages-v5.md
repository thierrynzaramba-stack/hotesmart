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

