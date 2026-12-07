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

À remplir avant le code, avec les mesures AVANT faites en production
(appels, requêtes, octets) sur `/settings`, `/connexions`, `/abonnement`,
`/pages/compte.html`.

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

Toutes les questions sont tranchées. Reste la case performance (§4), mesurée
avant le premier code.

## 7. Découpage proposé (après les questions)

1. Coquille V5 + Mon compte, Équipe et droits, Notifications ; `/settings` et
   `/pages/compte.html` servis par la nouvelle page.
2. Connexions et Abonnement.
3. Menu ≡ sans Outils (Réservation directe en entrée propre), code d'accès
   manuel sur la fiche du logement (Q1), retrait de l'envoi manuel de SMS (Q2),
   redirections des anciennes pages.

Chaque étape : desktop et mobile ensemble, une relecture, recette staging avec
Thierry, prod sur son go.
