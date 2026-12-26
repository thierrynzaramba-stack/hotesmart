# Spec — Offres et grilles tarifaires (26 décembre 2026)

Fil « abonnements ». Branche `offres-grilles-spec`, partie de `main` `33d6878eb82b6bbf46711e6596ba34c434f939c4`.

**SPEC SEULE. Aucune ligne de code avant le go de Thierry sur cette spec.**
Domaine **ARGENT** : Thierry présent juste après chaque merge de chaque lot.

Source : décisions de Thierry du 23 au 26 décembre 2026, transmises par le fil
« offre et prix » au chef de file, puis à ce fil.

---

## 1. Décisions de Thierry (reçues, non rediscutées ici)

| # | Décision |
|---|---|
| D1 | **Grille n° 1**, trois offres : Gratuit, Starter, Pro (détail §1.1). |
| D2 | Les quotas sont comptés **par compte**, pas par logement. |
| D3 | Contrat **sans engagement** pour les deux parties. |
| D4 | **Aucune garantie de prix** : les tarifs peuvent changer, y compris pour les abonnés en place. Nulle part « prix garanti » ou « prix bloqué ». |
| D5 | Un changement de prix s'applique au **premier renouvellement mensuel qui tombe au moins 15 jours après l'annonce** ; l'hôte peut partir sans frais avant. |
| D6 | Système « **comme les droits d'accès** » : une grille est une fiche **figée** (nom, numéro, date, et pour chaque offre son prix, ce qui est inclus, ses quotas). On ne modifie jamais une grille publiée : on en crée une nouvelle. |
| D7 | Chaque compte porte **sa grille et son offre**. Par défaut un ancien client reste sur sa grille ; Thierry décide, grille par grille, de basculer des comptes après le préavis. |
| D8 | **Un seul point de contrôle côté serveur** : « ce compte y a-t-il droit, lui reste-t-il du quota ? ». L'écran masque ou propose l'offre supérieure ; le serveur refuse. |
| D9 | La **version des CGV acceptée**, avec la date et l'heure, est enregistrée à l'abonnement ; chaque version reste consultable. Le texte va à l'avocat de Thierry. |
| D10 | Espace fondateur : la liste des grilles avec, pour chacune, le **nombre de comptes**. Pas de plafond de comptes par grille. |
| D11 | **Un prix Stripe par ligne de grille, jamais modifié.** |

### 1.1 La grille n° 1

| | Gratuit | Starter | Pro |
|---|---|---|---|
| Logements | 1 ou 2 | 1 ou 2 | 3 et plus |
| Prix par mois | 0 €, sans limite de durée | 19 € | 49 € pour 3, puis 12,90 € par logement en plus |
| Réponses de l'IA | 30 par mois et par compte, puis l'IA s'arrête jusqu'au mois suivant | sans quota | sans quota |
| Prix automatiques | 2 mois glissants | 12 mois | 12 mois |
| Codes de serrure | à la main | automatiques | automatiques |
| Ventes en direct | 3 offertes, une seule fois | illimitées | illimitées |
| Factures voyageurs | 3 offertes, une seule fois | illimitées | illimitées |
| Cartes cadeaux | **point ouvert e** | illimitées | illimitées |
| Équipe et droits | non | non | oui |
| Comparables | non | non | oui |

Inclus dans les trois offres, sans quota : calendrier, synchronisation,
réservations, messagerie, messages programmés, traduction, ménage, factures
fournisseurs, remboursements, avis, évaluation automatique des voyageurs,
notifications.

---

## 2. Lectures faites

`api/stripe.js`, `api/stripe-hote.js`, `api/ecran/abonnement.js`,
`lib/billing.js` et ses trois appelants, `lib/cron-shared.js`
(`hasActiveSubscription`), `components/sidebar.js`,
`components/onboarding-banner.js`, `pages/login.html`,
`pages/guide.html` §36, `docs/specs/spec-reglages-v5.md` §13,
`docs/specs/spec-super-admin.md`, `docs/kb/dettes-v1.md` (dettes 5, 188, 193,
195), `migrations/0000-schema-initial.sql` (tables `accounts`,
`subscriptions`, `stripe_accounts`, et leurs règles d'accès),
`migrations/2026-09-02-droits-lot6.sql`, `lib/permissions.js`.

Tout ce qui suit est lu **dans le dépôt**. Rien n'a été mesuré en base de
production ni dans le tableau de bord Stripe : chaque point qui en dépend le dit.

---

## 3. Inventaire de l'existant — gardé, déplacé, retiré (avec raison)

### 3.0 Le constat qui commande le reste : trois modèles de prix cohabitent

| Modèle | Où | État |
|---|---|---|
| **A. Par module** (GuestFlow, Ménages, Serrures, Caution), essai de 15 jours avec carte | `api/stripe.js`, table `subscriptions`, rubrique Réglages › Abonnement | C'est ce que l'hôte **voit**. |
| **B. Par logement** (19 € les deux premiers, 15 € du 3e au 9e, 10 € dès le 10e), essai de 15 jours sans carte, un abonnement unique par compte | `lib/billing.js`, colonnes `accounts.stripe_*`, `sub_*`, `trial_*` | C'est ce que le serveur **applique** à tout compte hors bêta dès qu'un logement devient actif. Écart déjà noté dans spec-reglages-v5 §13. |
| **C. Grille n° 1** (Gratuit, Starter, Pro) | cette spec | Décidé, rien de codé. |

Le lot remplace A et B par C. Tant qu'il n'est pas livré, **un compte qui
sortirait de la bêta recevrait le modèle B**, qui n'est plus le prix décidé.

### 3.1 Élément par élément

| Élément | Aujourd'hui | Proposition | Raison |
|---|---|---|---|
| Table `subscriptions` (une ligne par module : `guestflow`, `menage`, `serrure`, `caution`) | Écrite par le webhook de `api/stripe.js`. Lue par l'écran Abonnement, `lib/cron-shared.js`, `components/sidebar.js`, `components/onboarding-banner.js`. | **Retirée du chemin**, en dernier lot. La table reste en base, plus lue ni écrite, tant que Thierry n'a pas dit de la supprimer. | Le modèle par module disparaît (D1). Nombre de lignes en production : **non mesuré**, à lire avant le lot de retrait. |
| `accounts.is_beta` | Coupe tout appel Stripe (`api/stripe.js`, `lib/billing.js`) et affiche « aucun paiement requis ». | **Gardé** tant que la question h n'est pas tranchée. | C'est le seul statut des comptes actuels. Que deviennent-ils à l'ouverture : question h. |
| Colonnes `accounts.stripe_customer_id`, `stripe_subscription_id`, `sub_status`, `sub_quantity`, `trial_started_at`, `trial_ends_at` | Écrites par `lib/billing.js` (modèle B). | **Client Stripe gardé** ; l'état d'abonnement **déplacé** dans la nouvelle table du compte (§4.2). Essai de 15 jours : **retiré** (question i). | Un compte = un client Stripe, cela reste vrai. Le reste décrit le modèle B. |
| `lib/billing.js` (`syncAccountBilling`) | Appelé à l'activation d'un logement (`api/channel-events.js`, `lib/cron-beds24-props.js`) et à l'archivage (`lib/logement/archive.js`). | **Les trois points d'appel sont gardés**, le contenu est **réécrit** sur la grille. | Ce sont les trois moments où le nombre de logements change. La règle du 7 novembre (« archiver arrête la facturation tout de suite ») est conservée. |
| `api/stripe.js` — paiement par module, annulation, portail | `MODULE_PRICES`, `TRIAL_DAYS`, `create_checkout`, `cancel_subscription`, `portal`. | Paiement par module **retiré** ; **remplacé** par « passer à une offre ». Annulation et portail **gardés**. | D1. Garde `facturation: write` (non délégable) conservée. |
| `api/stripe.js` — webhook | Vérifie la signature, écrit `subscriptions`. | **Gardé**, réécrit vers la nouvelle table. | Dette 193 : le compte Stripe des abonnements n'a **aucune destination de webhook** (constat du 9 décembre). Prérequis du lot Stripe. |
| `api/stripe-hote.js` | Connexion du compte Stripe **de l'hôte** pour la vente en direct. | **Gardé tel quel, hors du lot.** | Ce n'est pas l'abonnement à HôteSmart. Le quota « ventes en direct » se contrôle à la création d'une vente, pas ici. |
| `api/ecran/abonnement.js` (spec-reglages-v5 §13) | Rend `beta` et les lignes `subscriptions`. | Endpoint **gardé** (un écran = un endpoint, titulaire seul, `private, no-store`), contenu **remplacé** : offre, grille, prix, quotas restants. | Les règles de lecture en panne (`null`, jamais une liste vide) sont conservées. |
| Rubrique Réglages › Abonnement, `shared/reglages-abonnement.js` | Quatre cartes de modules. | **Remplacées** par l'offre du compte et les deux autres offres. | D1. Décision Q7 du 8 décembre : « nous verrons à la fin la facturation » — c'est ce lot. |
| `pages/abonnement.html` | Renvoi vers la rubrique, reçoit le retour de Stripe. | **Gardé.** | Stripe y revient. |
| `lib/cron-shared.js` `hasActiveSubscription` et la signature « — propulsé par GuestFlow » | Ajoutée aux messages des comptes **sans** abonnement GuestFlow, sur le chemin Beds24. | **Déplacée** derrière le point de contrôle, ou **retirée** : question j. | La grille n° 1 ne parle pas de signature. |
| `components/sidebar.js`, `components/onboarding-banner.js` | Lisent `subscriptions` et `accounts` **depuis le navigateur**. | Lectures **retirées** ; l'état vient de l'endpoint d'écran. | Règle « un écran = un endpoint ». |
| `pages/guide.html` §36 « Votre abonnement » | Décrit l'essai, la bêta, l'annulation. | **Réécrite** au lot qui change l'écran (sixième élément de la remise). | Le guide suit l'écran. |
| Dette 5 (`active_at` jamais remis à `null`) | La quantité facturée ne décroît pas au retrait d'un bien. | **À solder dans le lot Stripe.** | Le prix du Pro dépend du nombre de logements. |
| Dette 188 (second essai possible avant le webhook) | Préexistante. | **Soldée par construction** : plus d'essai par module ; le passage à une offre refuse un compte qui a déjà un abonnement Stripe ouvert, lu **chez Stripe**. | Argent. |

### 3.2 L'inscription V5 enregistre-t-elle la version du texte accepté ? **Non.**

- `pages/login.html` ne porte qu'un **lien** vers `/confidentialite` (ligne 166). Aucune case à cocher.
- Aucune colonne, aucune table, aucun endpoint de `api/` ou `lib/` n'enregistre une acceptation ni une version de texte pour l'hôte.
- La seule mécanique voisine est celle des cartes cadeaux (`lib/bons-cadeaux/conditions-vente.js`), pour le **voyageur**, et la dette 195 dit que son texte n'est pas archivé.
- Aucune CGV dans le dépôt. Seule page légale : `pages/confidentialite.html`.

Le constat du chef de file est confirmé.

### 3.3 Constat de sécurité, hors du périmètre annoncé — à vérifier en base

Dans les migrations du dépôt, `accounts` et `subscriptions` portent une règle
d'**écriture** ouverte au titulaire (`accounts_write`, `subscriptions_write` :
`can_write(user_id, 'facturation')`, `migrations/2026-09-02-droits-lot6.sql`).

- Un commentaire de `api/stripe.js` dit l'inverse : « aucune policy d'écriture client sur `accounts` ».
- Si la base de production est conforme aux migrations, un titulaire peut écrire lui-même `is_beta = true` sur son compte, ou une ligne `subscriptions` « active », **sans passer par le serveur**.
- **Non mesuré en base** : ni les règles réellement en place, ni d'éventuels droits par colonne.

Conséquence pour le modèle : la grille et l'offre d'un compte **ne vont pas
dans `accounts`** tant que ce point n'est pas fermé. §4.2 les met dans une
table que seul le serveur écrit. Fermer l'écriture sur `accounts` et
`subscriptions` est le **lot 0**.

---

## 4. Le modèle

### 4.1 Les grilles, figées une fois publiées

- **`grilles`** : numéro (unique, 1, 2, 3…), nom, état (`brouillon` ou `publiee`), date de publication.
- **`grille_offres`** : une ligne par offre d'une grille. Code (`gratuit`, `starter`, `pro`), nom affiché, ordre, logements minimum et maximum, prix de base, nombre de logements inclus dans le prix de base, prix par logement en plus, devise. Montants en **centimes entiers**.
- **`grille_droits`** : une ligne par offre et par clé de droit (§4.3). Type : `inclus`, `non`, `limite` (une valeur : 2 mois de prix automatiques), `quota` (un plafond et sa période : `mois` ou `une_fois`).
- **Figée par la base, pas par le code** : une fois `publiee`, toute modification ou suppression de la grille, de ses offres ou de ses droits est refusée par un déclencheur. Un brouillon se modifie librement.
- **Créer une grille = une migration**, relue comme le reste. Pas d'écran de saisie dans ce chantier (question k).
- **La grille des nouveaux comptes** : un réglage unique, à part des fiches, qui dit quelle grille reçoit un compte qui s'inscrit. C'est le seul élément qui bouge quand une nouvelle grille est publiée.

Le point ouvert **a** décide si `grille_droits` fait partie de la fiche figée
(recommandation du fil « offre et prix » : oui, prix et contenu ensemble). Le
modèle ci-dessus suit cette recommandation ; si Thierry choisit « le prix
seulement », `grille_droits` sort de la grille et devient un contenu commun.

### 4.2 La grille et l'offre portées par chaque compte

- **`comptes_offres`** : une ligne par compte. Grille, offre, date de début, et l'état Stripe (identifiant d'abonnement, état, fin de période, arrêt programmé).
- **Écrite par le serveur seulement** (règle d'accès fermée au navigateur, comme `stripe_accounts`). Un seul module l'écrit : `lib/offres/compte.js`.
- **`comptes_offres_journal`** : chaque changement (inscription, passage à une offre, retour au Gratuit, bascule de grille) avec la date, l'ancien et le nouvel état, et qui l'a déclenché (hôte, Stripe, fondateur). Jamais modifié.
- Un compte **sans ligne** n'a droit à rien de payant : l'absence n'est jamais lue comme « tout inclus ».
- Les comptes existants reçoivent leur ligne par la migration du lot 1 (question h).

### 4.3 Le point de contrôle serveur unique

Un seul module : **`lib/offres/controle.js`**, une seule question.

```
verifier(compte, cle, { consommer })
  → { ok: true, reste }                                   // reste = null si sans quota
  → { ok: false, motif: 'hors_offre',   offre_requise }
  → { ok: false, motif: 'quota_epuise', revient_le }      // revient_le = null si « une seule fois »
  → { ok: false, motif: 'indisponible' }                  // lecture en panne
```

- **Un endpoint refuse en 403**, avec le motif. Jamais un 200 vide, jamais un refus de validation à la place.
- **Une lecture en panne refuse** (`indisponible`), elle n'ouvre pas. Exception à trancher : question l.
- **Le masquage ne suffit jamais** (règle absolue du dépôt). L'écran lit ses droits dans son endpoint d'écran pour masquer ou proposer l'offre supérieure ; le geste est refusé par le serveur même si le masquage tombe.
- **Hors requête HTTP** (cron : réponses de l'IA, codes automatiques, prix automatiques) : la même fonction. Le traitement saute le compte et le dit dans son journal ; aucun incident n'est levé pour un quota atteint, c'est un état normal.
- **Le catalogue des clés** vit dans un seul fichier, `lib/offres/cles.js`. Une clé absente du catalogue est refusée.

| Clé | Ce qu'elle garde | Où le contrôle se pose (à confirmer au lot) |
|---|---|---|
| `ia.reponses` | quota mensuel | la génération d'une réponse IA (cron et « Proposer une réponse ») |
| `prix_auto.horizon` | limite, en mois | le pilote quotidien et l'écran Prédiction de prix |
| `serrures.codes_auto` | inclus ou non | la génération automatique d'un code à l'arrivée |
| `vente_directe` | quota « une fois » | la création d'une vente du moteur |
| `factures_voyageur` | quota « une fois » | l'émission d'une facture voyageur |
| `cartes_cadeaux` | inclus ou non (point e) | la vente d'une carte cadeau |
| `equipe` | inclus ou non | l'ajout d'un membre, `api/membres.js` |
| `comparables` | inclus ou non | `api/marche-comparables.js` et le bloc de l'accueil |
| `logements.nombre` | limite | la création et l'activation d'un logement (point d) |

Deux tests tiennent le point unique :
1. chaque clé du catalogue est appelée par au moins un endpoint ou un traitement ;
2. chaque endpoint de la liste refuse en **403** un compte hors offre — le test retire le masquage et appelle.

Ce que le contrôle **ne fait pas** : il ne remplace pas les droits d'accès des
membres (`lib/permissions.js`). Les deux se cumulent : le compte doit avoir
l'offre **et** le membre doit avoir le droit.

### 4.4 Les quotas, comptés par compte

- **`quotas_consommes`** : compte, clé, période, compteur. Période = le mois (`2027-01`, **jour de Paris**) ou `une_fois`.
- **Consommer est une seule opération en base** : « ajoute 1 si le compteur est sous le plafond », qui répond oui ou non. Deux gestes simultanés ne peuvent pas dépasser le plafond.
- **Le compteur compte ce qui a réussi.** Une réponse de l'IA qui échoue ne consomme rien ; une vente abandonnée avant paiement non plus. Le moment exact de la consommation, clé par clé, est écrit au lot 2.
- **« Une seule fois »** : le compteur ne revient jamais à zéro, y compris après un passage en Starter puis un retour au Gratuit (question m).
- **Changer d'offre ne remet pas les compteurs à zéro.** En Starter le plafond n'existe plus, c'est tout.
- **Écrite par le serveur seulement.**

### 4.5 La version des CGV acceptée

La spec ne porte que la **mécanique**. Le texte est celui de l'avocat de Thierry.

- **`cgv_versions`** : numéro de version, date de mise en ligne, **empreinte** du texte. Figée comme une grille. Chaque version reste consultable à une adresse stable (`/cgv/<version>`), la dernière à `/cgv`.
- **`cgv_acceptations`** : compte, utilisateur, version, **date et heure**, grille et offre au moment de l'acceptation. Jamais modifiée, jamais supprimée par l'appli.
- **Quand** : au passage à une offre payante (D9), par une case à cocher **non cochée d'avance**. Le serveur refuse le passage sans acceptation de la version en cours — la case n'est qu'un affichage.
- **À l'inscription** (offre Gratuit) : question n.
- **Nouvelle version des CGV** pour un abonné en place : question o.
- Aucune adresse IP n'est enregistrée tant que Thierry et son avocat ne l'ont pas demandé (donnée personnelle de plus, à déclarer dans `/confidentialite`).

### 4.6 Stripe : un prix par ligne de grille, jamais modifié

- **`grille_prix_stripe`** : grille, offre, composant (`base` ou `logement_en_plus`), mode (`test` ou `reel`), identifiant du prix Stripe, montant. Figée avec la grille.
- Grille n° 1 : **trois prix** par mode — Starter base 19 €, Pro base 49 €, Pro logement en plus 12,90 €. Le Gratuit n'a aucun prix Stripe et aucun abonnement Stripe.
- **Publier une grille vérifie** que chaque prix existe chez Stripe et porte exactement le montant de la fiche. Un écart refuse la publication.
- Le code ne cherche plus un prix par `lookup_key` : il lit l'identifiant dans la grille **du compte**. Un prix créé plus tard chez Stripe ne peut pas changer ce que paie un compte.
- **Un abonnement Stripe par compte.** Pro : le prix de base, plus « logement en plus » × (logements actifs − 3). La quantité suit le nombre de logements par les trois points d'appel existants (§3.1).
- **Un changement de prix** (D5) = une bascule vers une autre grille : §4.7. Jamais la modification d'un prix.
- Prorata à l'ajout ou au retrait d'un logement en cours de mois : question p.
- Hors taxes ou toutes taxes comprises : point ouvert **b**. Il décide du montant créé chez Stripe : **aucun prix Stripe ne se crée avant sa réponse.**
- Prérequis mesurés ailleurs, à lever avant ce lot : dette 193 (aucun webhook), Stripe encore en mode test (bloquant pré-lancement de CLAUDE.md).

### 4.7 Basculer des comptes vers une nouvelle grille

- Thierry décide grille par grille (D7). Geste du fondateur : « annoncer la bascule de la grille X vers la grille Y ».
- **`grille_bascules`** : grille de départ, grille d'arrivée, date de l'annonce. Jamais modifiée.
- Pour chaque compte : la bascule s'applique à son **premier renouvellement tombant au moins 15 jours après l'annonce** (D5). La date est calculée par compte et affichée au fondateur avant qu'il confirme.
- L'annonce **envoie l'e-mail** aux hôtes concernés : c'est elle qui fait courir le délai. Texte : avec les CGV, chez l'avocat.
- Un compte qui part avant sa date ne paie jamais le nouveau prix.
- Ce lot vient **en dernier** : il n'a d'objet qu'à la grille n° 2.

### 4.8 Le compteur de comptes par grille, dans l'espace fondateur

- Sur la page du fondateur existante (`api/admin-rur5dlryc0.js`), mêmes gardes : fondateur seul, tout refus en 404.
- Une liste : numéro, nom, date de publication, et par offre le **nombre de comptes**. Lecture seule. Aucun plafond (D10).
- Catégorie de la donnée : §5.

---

## 5. Case « performance » (obligatoire)

### 5.1 Catégorie de chaque donnée affichée

| Donnée | Écran | Catégorie | Raison |
|---|---|---|---|
| Offre et grille du compte | Réglages › Abonnement, et tout écran qui masque | **temps réel** | état de paiement et de droit : relu, jamais résumé, jamais en cache navigateur |
| Quota restant | idem | **temps réel** | un compteur périmé laisserait passer ou refuserait à tort |
| État de l'abonnement Stripe, prochaine échéance | Réglages › Abonnement | **temps réel** | paiement |
| Prix et contenu des offres d'une grille | Réglages › Abonnement, site public | **figé** | ne change jamais après publication : ni temps réel ni résumé |
| Version des CGV acceptée, date | Réglages › Abonnement | **temps réel** | état de compte, une ligne |
| **Nombre de comptes par grille** | espace fondateur | **non urgent, mais pas un résumé pré-calculé — à valider** | voir ci-dessous |

**Le nombre de comptes par grille est-il un résumé ?** C'est une statistique,
donc une donnée non urgente au sens de la règle. Proposition : **pas de table
de résumé**, et la raison se mesure.
- C'est un comptage de `comptes_offres` groupé par grille et offre : **une** requête, une ligne par compte, sur une table que rien d'autre ne charge.
- La page n'est ouverte que par le fondateur, pas par chaque hôte à chaque écran : le coût ne croît pas avec le nombre d'hôtes connectés.
- Précédent : le CA de la même page lit un agrégat sans table de résumé (« et c'est mesuré », spec-super-admin §4).
- Le comptage se fait **en base** (`count` groupé), jamais en ramenant les lignes : pas de troncature à 1 000.
- L'écran affiche l'heure de lecture, comme le reste de la page.
- Le test qui refuse un calcul non urgent à la lecture reçoit une exemption **nommée et comptée**, avec ce motif.

Si le chef de file ou Thierry préfère un résumé quotidien, c'est une table de
plus et une ligne dans le cron quotidien ; le reste du modèle ne change pas.

### 5.2 Les huit points

1. **Un écran = un endpoint.** Réglages › Abonnement reste sur `/api/ecran/abonnement`. Les autres écrans reçoivent leurs droits **dans leur endpoint d'écran existant** : aucun appel de plus depuis le navigateur.
2. **Non urgent** : seul le compteur du fondateur (§5.1).
3. **Cache navigateur** : **aucun** pour l'offre, les quotas et l'état de paiement. Un écran affiché depuis le cache masque selon le dernier état connu ; le serveur refuse de toute façon.
4. **`private, no-store` avant le premier refus**, 405 compris. Le 403 du point de contrôle aussi.
5. **Fichiers statiques** : régime commun (`?v=<empreinte>`).
6. **1 000 lignes** : `comptes_offres` et `quotas_consommes` se lisent par compte (une et quelques lignes). Le compteur du fondateur compte en base. La bascule d'une grille parcourt les comptes **par curseur**.
7. **Budget** : le contrôle coûte **une lecture** par appel gardé (l'offre du compte), plus une écriture quand il consomme. Le contenu d'une grille, figé, se garde en mémoire du serveur sans limite de durée. Budget tenu par un test qui compte les requêtes, et par `Server-Timing`.
8. **Mesure AVANT / APRÈS** : à faire au lot 2 sur trois endpoints gardés (appels, requêtes, octets). AVANT connu pour l'écran Abonnement : 2 appels, 331 octets, 3 requêtes (spec-reglages-v5 §13.2).

### 5.3 Mobile

Chaque écran qui masque ou propose l'offre supérieure le fait à l'identique au
téléphone. Le texte de proposition vit dans un module partagé, pas dans chaque
page. Le guide dit aujourd'hui que l'abonnement se gère « depuis un navigateur,
pas depuis l'application installée » : conservé (question q).

---

## 6. Points ouverts — à trancher par Thierry, un par un

Ce fil ne tranche aucun de ces points.

### 6.1 Transmis par le fil « offre et prix »

| | Question |
|---|---|
| **a** | La grille fige-t-elle aussi le **contenu** des offres, ou seulement le prix ? (Recommandation du fil « offre et prix » : prix et contenu ensemble.) |
| **b** | Prix affichés **hors taxes** ou **toutes taxes comprises** ? |
| **c** | Doubles comptes : compter ensemble les comptes reliés au même compte Airbnb ? À vérifier d'abord : le partenaire technique fournit-il cet identifiant. Cas non couverts : hôte Booking seul, hôte à deux comptes Airbnb. |
| **d** | Un compte Gratuit ou Starter qui ajoute un 3e logement : **blocage**, ou **passage proposé au Pro** ? |
| **e** | Deux lignes posées par le fil et non confirmées une à une : « cartes cadeaux : non » en Gratuit ; pas d'offre gratuite à partir de 3 logements. |
| **f** | Prix de l'espace prestataire (forfait ou par ménage) : non décidé, **hors de ce lot**. |
| **g** | Coût de l'IA par logement : non chiffré. |

### 6.2 Apparus à l'inventaire

| | Question |
|---|---|
| **h** | Les comptes actuels (tous en bêta) : sur quelle offre de la grille n° 1 entrent-ils, et paient-ils ? |
| **i** | L'essai gratuit de 15 jours (modèles A et B) disparaît-il, le Gratuit en tenant lieu ? |
| **j** | La signature « — propulsé par GuestFlow » sur les messages des comptes sans abonnement : gardée en Gratuit, ou retirée ? |
| **k** | Créer une grille : par une migration relue (proposition), ou par un écran du fondateur ? |
| **l** | Lecture de l'offre en panne : tout refuser (proposition), ou laisser passer le socle commun aux trois offres ? |
| **m** | « 3 offertes, une seule fois » : après un passage en Starter puis un retour au Gratuit, le compteur repart-il de zéro ? (Proposition : non.) |
| **n** | À l'inscription en Gratuit : l'hôte accepte-t-il les CGV (case et version enregistrée), ou seulement au passage au payant ? Question pour l'avocat aussi. |
| **o** | Nouvelle version des CGV : les abonnés en place doivent-ils la ré-accepter, et que se passe-t-il s'ils ne le font pas ? Question pour l'avocat. |
| **p** | Pro : un logement ajouté en cours de mois est-il facturé au prorata tout de suite ? Un logement retiré donne-t-il un avoir ? (Aujourd'hui : prorata à l'ajout, rien au retrait.) |
| **q** | Passer à une offre payante depuis l'application installée (Android) : toujours renvoyé vers le navigateur ? |
| **r** | Retour d'une offre payante au Gratuit (arrêt, impayé) : que deviennent les membres de l'équipe, les codes automatiques et les prix automatiques au-delà de 2 mois déjà en place ? |
| **s** | Paiement en échec : combien de temps le compte garde-t-il son offre avant de revenir au Gratuit ? |

---

## 7. Découpage en lots et ordre des migrations

Un lot = une branche partie de `main`, une PR brouillon. **Thierry présent
juste après chaque merge.** Aucun lot ne démarre avant le go sur cette spec ;
les questions qui bloquent un lot sont nommées.

| Lot | Contenu | Ce que l'hôte voit | Bloqué par |
|---|---|---|---|
| **0** | Sécurité : mesurer en base les règles d'écriture de `accounts` et `subscriptions`, puis les fermer au navigateur. | rien | — |
| **1** | Grilles figées, grille n° 1 en données, grille et offre de chaque compte, journal. Compteur dans l'espace fondateur. | rien | a, e, h |
| **2** | Point de contrôle et quotas, **en observation** : il compte et journalise ce qu'il refuserait, il ne refuse rien. Mesure AVANT / APRÈS. | rien | l, m |
| **3** | Le contrôle **refuse**. Écrans : masquage, proposition de l'offre supérieure, quotas restants. Réglages › Abonnement et guide §36 réécrits. | tout | d, j, r, et h appliquée |
| **4** | CGV : versions, acceptation, pages consultables. | la case à cocher | texte de l'avocat, n, o |
| **5** | Stripe : prix par ligne de grille, passage à une offre, webhook, quantité qui suit les logements. Remplace `lib/billing.js` (modèle B) et le paiement par module (modèle A). Dettes 5 et 188. | le paiement | b, i, p, q, s, dette 193, lot 4 |
| **6** | Retrait de l'ancien : `subscriptions` plus lue ni écrite, lectures du navigateur retirées. | rien | lot 5 en production |
| **7** | Bascule de grille avec préavis. | l'e-mail d'annonce | une grille n° 2 |

Le lot 2 en observation donne, sur les comptes réels, ce que la grille
refuserait **avant** de refuser quoi que ce soit — et le début d'une réponse au
point g (nombre de réponses de l'IA par compte et par mois).

### 7.1 Ordre des migrations

Chacune a son script de contrôle, comme les migrations existantes ; staging
puis production.

| Ordre | Lot | Migration | Dépend de |
|---|---|---|---|
| M0 | 0 | Fermer l'écriture du navigateur sur `accounts` et `subscriptions` | la mesure en base |
| M1 | 1 | `grilles`, `grille_offres`, `grille_droits`, déclencheurs de gel, réglage « grille des nouveaux comptes » | — |
| M2 | 1 | Données : la grille n° 1, publiée | M1 ; a, e |
| M3 | 1 | `comptes_offres`, `comptes_offres_journal` ; une ligne par compte existant | M2 ; h |
| M4 | 1 | Un compte créé reçoit sa ligne (déclencheur d'inscription existant, `handle_new_user`) | M3 |
| M5 | 2 | `quotas_consommes` et l'opération « consommer » | M3 |
| M6 | 4 | `cgv_versions`, `cgv_acceptations` | M3 |
| M7 | 5 | `grille_prix_stripe` et les identifiants de la grille n° 1 | M2 ; b |
| M8 | 5 | État Stripe dans `comptes_offres` : reprise de ce que `accounts` porte | M3 |
| M9 | 7 | `grille_bascules` | M3 |

Aucune migration ne supprime de table ni de colonne dans ce chantier.

---

## 8. Hors du lot

- Le **texte** des CGV (avocat).
- Le prix de l'espace prestataire (point f).
- Le coût de l'IA par logement (point g), sauf la mesure que donne le lot 2.
- La page de prix du site public : elle lira la grille des nouveaux comptes, dans un lot du fil SEO ou site public.
- Le plan de test (50 comptes, 20 hôtes payants) : il ne demande aucune mécanique de plus, D10 excluant un plafond par grille.

## 9. Guide et repères

**Sans objet pour cette remise** : rien n'est codé, aucun écran ne change. Le
lot 3 réécrira `pages/guide.html` §36 et posera les repères de la rubrique
Abonnement (`shared/aide/reperes/`).
