# Spec — Fiches ménage : la fiche, le contrôle de fin de ménage, les blocs périodiques et le relevé d'heures

Chantier demandé par Thierry le 22 décembre 2026 :

> « la création de fiche ménage. objectif montrer le fonctionnement du ménage,
> les accès, comment utiliser les équipements, la mise en place, les nettoyages
> périodiques. aussi les fiches de contrôle (demande de faire des photos sur des
> points de vue définis) »

C'est la suite annoncée par `spec-prestataires-menage.md` §418 : « Check-lists
photo de fin de ménage (standard du marché — Turno/Breezeway — à envisager
ensuite) ».

**Boussoles.** Le chantier sert la stratégie du 18 décembre 2026 : logiciel
gratuit, prestataires payants. Une prestataire nouvelle sur un logement sait
quoi faire sans appeler l'hôte. L'hôte voit la preuve du travail sans se
déplacer. Il résout deux douleurs aiguës de l'hôte à distance : la formation
d'une remplaçante, et la confiance dans un ménage qu'il ne voit pas.

---

## 1. Décisions de Thierry (22 décembre 2026)

| # | Sujet | Décision |
|---|---|---|
| D1 | Forme de la fiche ménage | **Rubriques fixes**, chacune avec un texte et des photos : Accès, Déroulé du ménage, Équipements, Mise en place. |
| D2 | Codes d'accès | **Pas de code d'accès pour le moment.** La rubrique Accès décrit le chemin et l'emplacement des clés, sans code. |
| D3 | Contrôle photo : quand | ~~L'hôte choisit, par logement : **systématique** (à chaque ménage) ou **aléatoire**.~~ **Remplacée par D16** (27 décembre 2026). |
| D4 | Contrôle photo : le geste | **Le contrôle devient une étape du « Fait »**. Quand un contrôle est demandé, toucher « Fait » ouvre l'étape photos, et le ménage n'est fait qu'une fois les photos prises. |
| D5 | Aléatoire : réglage | ~~**Un pourcentage** (ex. 25 % des ménages).~~ **Remplacée par D16** : la fréquence se dit en toutes lettres. |
| D6 | Nettoyages périodiques | **Tous les X** (jours, semaines ou mois), au choix de l'hôte : **soit dans un ménage**, soit en **ménage dédié**. |
| D7 | Ménage dédié : qui | **L'hôte choisit la personne**, fixée dans la règle, comme pour un ménage sans réservation aujourd'hui. |
| D8 | Conservation des photos de contrôle | **6 mois**, puis effacées automatiquement. |
| D9 | Prévenir l'hôte d'un contrôle fait | **L'hôte choisit dans ses notifications** : un événement « Contrôle photo fait » rejoint le tableau « Quand vous prévenir » de Réglages → Notifications. Renommé « Contrôle de fin de ménage fait » avec D14. |
| D10 | Ménages sans réservation | **Fiche et contrôle photo comme un ménage de départ**, tirage aléatoire compris. |
| D11 | Tâche périodique non cochée au « Fait » | **Pas bloquante** : le ménage est validé, la tâche est notée « pas faite », l'hôte le voit, et elle revient au ménage suivant. |
| D13 | Une suite d'étapes (23 décembre 2026, en recette, avant la mise en production) | **Les quatre blocs, Accès compris, = un texte d'introduction PUIS une suite d'ÉTAPES**, dans l'ordre où elles se font. Une étape = **le texte de l'action** (obligatoire) et **une photo facultative** (Thierry : « une photo avec légende, un texte pour décrire une action, et un autre bloc photo texte »). Les étapes se modifient, se réordonnent et se suppriment. Défauts posés par Claude, à confirmer en recette : **12 étapes** au plus par bloc, **500 caractères** par étape. Remplace la galerie de 8 photos légendées de D1. |
| D12 | Organisation | **Les informations sont organisées en BLOCS, et chaque bloc se configure** (Thierry, 22 décembre 2026, après la maquette V1 : « on organise les informations par bloc comme ça on peut configurer chaque bloc ; on y paramétrera des contrôles photo par exemple »). Les quatre rubriques sont ces blocs. Le contrôle photo se règle **dans** le bloc, pas à part. |
| D14 | Le contrôle de fin de ménage (27 décembre 2026) | **Chaque bloc peut être contrôlé à la fin du ménage, quand la prestataire touche « Fait ».** Deux formes : une **case à cocher** (« Fait » ou « Pas fait ») et une **photo de contrôle**. Étend D4 : le contrôle reste une étape du « Fait ». |
| D15 | Ce qui est contrôlé | **Les étapes du bloc ET des points de contrôle ajoutés par l'hôte.** La forme se choisit **ligne par ligne** : une étape peut être cochée, photographiée, ou pas contrôlée (Thierry : « on fait alors par étape »). |
| D16 | La fréquence, en toutes lettres | **Par bloc** : Jamais · À chaque ménage · 1 ménage sur 2 · 1 ménage sur 3 · Tous les jours · Tous les 2 jours · Toutes les semaines. « 1 sur 2 » et « 1 sur 3 » sont **tirés au hasard** (la prestataire ne peut pas deviner). « Tous les jours », « tous les 2 jours », « toutes les semaines » : le contrôle tombe sur le **premier ménage qui a lieu au moins 1, 2 ou 7 jours après le dernier contrôle du bloc**. Remplace D3 et D5. |
| D17 | Une case « Pas fait » | **Permise et signalée** : la prestataire répond « Fait » ou « Pas fait » à chaque ligne à cocher, le ménage est validé, et l'hôte voit les « Pas fait ». |
| D18 | Un bloc en tâche périodique (27 décembre 2026) | **Tout bloc peut devenir périodique** — l'un des quatre blocs fixes, ou un bloc ajouté par l'hôte (« Vitres », « Grand ménage ») — pour le **sortir du ménage classique**. Mode au choix : **inclus dans un ménage** ou **à part** (ménage dédié). Remplace les « tâches » séparées du lot 3. |
| D19 | Un bloc « à part » pendant un séjour | **Au choix de l'hôte**, une case par bloc : « Aussi pendant un séjour » (ménage d'un long séjour). Décochée, le ménage attend que le logement soit libre. |
| D20 | Le temps passé | **L'hôte active ou non le relevé d'heures** ; s'il est actif, la prestataire remplit son temps à la fin, au « Fait ». Vaut pour les ménages et pour les blocs périodiques. |
| D21 | L'historique des heures | **Dans l'app de la prestataire, un total d'heures par mois.** |

## 2. Découpage en quatre lots

Chaque lot est livrable seul, dans cet ordre :

1. **Lot 1 — La fiche ménage du logement.** L'hôte la remplit ; la
   prestataire la lit dans son app.
2. **Lot 2 — Le contrôle de fin de ménage** (D14 à D17). Il comprend, bloc par
   bloc, la fréquence et les lignes contrôlées (étapes et points ajoutés, à
   cocher ou en photo), l'étape « Contrôle » du « Fait », et les réponses chez
   l'hôte.
3. **Lot 3 — Les blocs périodiques** (D18, D19). Tout bloc, fixe ou ajouté,
   peut sortir du ménage classique et revenir tous les X jours, semaines ou
   mois, inclus dans un ménage ou à part.
4. **Lot 4 — Le relevé d'heures** (D20, D21). Le temps passé saisi au « Fait »
   quand l'hôte l'active, et le total d'heures par mois dans l'app de la
   prestataire. Il peut passer avant les lots 2 et 3.

Les lots 2, 3 et 4 ajoutent chacun une étape au « Fait » : contrôle, blocs
périodiques, temps passé, dans cet ordre. Ils partagent donc le même déroulé
d'étapes, posé par le premier livré et étendu par les suivants.

---

## 3. Lot 1 — La fiche ménage du logement

### 3.1 Contenu

Quatre rubriques fixes, dans cet ordre :

| Rubrique | Ce que l'hôte y met (exemples affichés en aide) |
|---|---|
| **Accès** | Comment entrer : portail, étage, emplacement des clés, parking. **Sans code** (D2). |
| **Déroulé du ménage** | L'ordre des pièces, le linge (où il est, où va le sale), les poubelles, ce qu'on vérifie avant de partir. |
| **Équipements** | Le mode d'emploi : lave-linge, jacuzzi, chaudière, aspirateur, produits. |
| **Mise en place** | Ce que le voyageur trouve à son arrivée : le lit fait, les serviettes, le kit d'accueil. Une photo modèle par élément. |

Chaque rubrique porte (décision D13, qui remplace la galerie de photos de D1) :

- **un texte d'introduction** (2 000 caractères au plus, retours à la ligne
  gardés), facultatif ;
- **jusqu'à 12 étapes**, dans l'ordre où elles se font. Une étape = **le texte
  de l'action** (obligatoire, 500 caractères au plus) et **une photo
  facultative**.

Une rubrique vide (ni introduction, ni étape) ne s'affiche pas chez la
prestataire.

⚠ **Aucun code dans la fiche (D2).** Sous le champ Accès, une phrase le
rappelle à l'hôte : « N'écrivez pas de code ici. » Le texte reste libre : rien
n'empêche techniquement d'y taper un code, et la phrase est le seul garde-fou.

### 3.2 Où l'hôte la remplit

Dans **l'app Ménages** (`/menages`), parce que c'est un réglage de l'app
(CLAUDE.md, « config d'app vs config générale »).

**Maquettes validées par Thierry le 22 décembre 2026** (« la V1 me
convient ») : `https://claude.ai/artifact/HJdhoxHzv5zjP5pWhLmVsH`. Elles
contiennent cinq écrans :

- le volet de l'hôte à l'ordinateur ;
- le volet de l'hôte au téléphone ;
- le planning de la prestataire ;
- la fiche lue par la prestataire ;
- un bloc avec son contrôle photo, qui annonce le lot 2.

Un bouton **« Fiches »** dans l'en-tête, à côté d'« Équipe », ouvre un volet :

- à l'ordinateur, le volet fait 460 px, à droite ;
- au téléphone, il occupe tout l'écran.

Le volet a un **sélecteur de logement** en haut et les quatre rubriques
dessous. Dans une rubrique ouverte :

- l'**introduction**, avec son compteur et son propre bouton « Enregistrer » ;
- les **étapes**, numérotées : chacune avec sa photo (s'il y en a une), sa
  consigne, et ses gestes — « Enregistrer » (dès que la consigne change),
  « Ajouter / Changer la photo » (envoyée aussitôt), « Retirer la photo » et
  « Supprimer » (deux touchers), monter et descendre ;
- **« Ajouter une étape »** ouvre une carte de saisie : la consigne, une photo
  jointe si l'hôte le veut (montrée avant l'envoi), puis « Ajouter l'étape ».

### 3.3 Ce que voit la prestataire

Dans son app (`apps/menages/public.html`) :

- une carte **« Fiches des logements »**, qui liste les logements qui lui sont
  confiés ;
- un bouton **« Fiche du logement »** dans la fiche de chacun de ses ménages,
  seulement quand ce logement est dans la liste (un ménage « à prendre » sur un
  logement non confié n'y mène pas à un refus) ;
- la fiche s'ouvre en plein écran, avec les quatre rubriques repliables :
  l'introduction, puis les étapes numérotées, la photo au-dessus de sa
  consigne ; une photo s'agrandit au toucher, sa consigne écrite dessous.
- **sur ordinateur** (au-delà de 720 px, recette du 26 décembre 2026, demande
  de Thierry) : la fiche tient dans une colonne de lecture de 860 px au
  centre, les étapes sont séparées d'un filet, et une étape illustrée met sa
  photo en vignette de 240 px **à droite** de sa consigne, agrandie au clic.
  Une étape sans photo garde toute la largeur. Avant, la règle du téléphone
  donnait sur un écran de 1440 px une photo de 1340 px de large (1000 px de
  haut pour une seule étape) : la fiche remplie de recette mesurait 11 880 px
  de haut, 4 071 après. Le téléphone ne change pas (capture identique au pixel).

Elle voit la fiche **des logements qui lui sont confiés**, à tout moment, et pas
seulement le jour d'un ménage : une remplaçante doit pouvoir se préparer avant.

⚠ **« Confié » n'est PAS le périmètre du lien** (constat S1 de la review du
23 décembre 2026). `public_tokens.property_ids` vide veut dire « tous les
logements du compte » : s'en servir aurait ouvert à une prestataire la fiche
— l'entrée du logement — de biens où elle ne travaille pas. Un logement est
confié quand elle y a une **liaison active** (`property_cleaning_providers`)
ou qu'elle y **porte un ménage** non annulé depuis 14 jours ou à venir ; le
périmètre du lien, s'il est posé, borne en plus. Une seule règle :
`biensConfies` (`lib/cleaning/fiche.js`), lue par la fiche ET par le planning,
qui sert la liste de la carte (`fiches`, `null` sur panne).

**Hors ligne.** Elle doit pouvoir lire la fiche dans un logement sans réseau :

- le texte est gardé sur le téléphone, avec la liste de la carte ;
- les photos déjà vues le sont aussi, dans un cache à part que le service
  worker ne vide pas à chaque version.

Cette mise en cache est permise : la fiche ne porte aucun code (D2, et
CLAUDE.md « chargement rapide », point 3). ⚠ **Mais elle s'efface**
(constat S2) : en ligne, la fiche se relit au serveur avant tout affichage (la
copie gardée ne sert que sans réseau) ; un refus (403, 404) efface ce
logement ; un lien invalide (401) ou un autre lien sur le même téléphone efface
tout ; un logement absent de la liste servie par le planning est oublié. Une
panne n'efface rien. En aperçu (le cadre de l'hôte), rien n'est gardé.
Les photos se **balaient** contre ce qui reste gardé (re-review, C1) : un
téléchargement en cours ne remet rien après un retrait, et une fiche que le
stockage plein n'a pas pu garder ne fait entrer aucune photo. La lecture des
logements confiés est **paginée** et rend une panne plutôt qu'une liste tronquée.

### 3.4 Données

| Table | Colonnes | Rôle |
|---|---|---|
| `menage_fiches` | `user_id`, `property_id` (texte, réf provider, comme `menages`), `rubrique` (`acces` · `deroule` · `equipements` · `mise_en_place`), `texte`, `maj_le`, `maj_par` | Une ligne par logement et par rubrique ; unique (`user_id`, `property_id`, `rubrique`). |
| `menage_fiche_etapes` | `id`, `user_id`, `property_id`, `rubrique`, `texte` (1 à 500), `chemin` (nul : pas de photo ; unique), `ordre`, `cree_le`, `maj_le`, `maj_par` | Les étapes d'une rubrique (D13). 12 au plus par rubrique, tenu par le writer ET par un trigger à verrou. |

**Writer unique** : `lib/cleaning/fiche.js`, appelé par un seul endpoint côté
hôte (garde `requirePermission`, domaine `menages`, niveau `write`, compte
délégué accepté). **RLS active** sur les deux tables.

Les gestes, tous `POST /api/menages` : `fiche_texte` (l'introduction),
`fiche_etape_ajouter` (texte, photo facultative), `fiche_etape_texte`,
`fiche_etape_photo` (poser ou changer), `fiche_etape_photo_retirer`,
`fiche_etape_retirer`, `fiche_etape_deplacer` (`haut` / `bas` ; le bloc est
renuméroté, l'ordre obtenu est rendu). Chaque geste sur une étape la relit par
`id` ET compte ET logement : l'étape d'ailleurs est introuvable.

- **Fichier d'abord, ligne ensuite** à l'ajout (ligne refusée → fichier retiré).
- **Changer la photo** : le nouveau fichier, puis la ligne **à condition
  qu'elle désigne encore l'ancien** (sinon `conflit`, et c'est le nouveau
  fichier qui part), puis l'ancien retiré.
- **Retirer** : la ligne d'abord, le fichier ensuite.
- **L'identifiant d'une photo est le nom de son fichier** : il change avec la
  photo, si bien que l'app de la prestataire ne ressert jamais une ancienne
  image gardée hors ligne sous une étape.

**Photos** : bucket **privé** `menage-fiches`. Le chemin est `<uuid>.jpg`,
sans le compte : l'adresse signée remise à la prestataire contient ce chemin.

- La photo est réduite sur l'appareil (`shared/photo-bien-client.js`, JPEG,
  2 Mo au plus), puis envoyée à `/api/menages`. Le serveur vérifie que c'est
  bien un JPEG et la dépose avec la clé service, comme la photo d'un logement
  (`api/property-photo.js`).
- La lecture passe par des URL signées de courte durée.
- Ce n'est **pas** le bucket public `property-photos`, parce qu'une photo de
  l'emplacement des clés ne doit pas être lisible par quiconque a l'adresse.

**Lecture prestataire** : `api/menages-public.js`, nouvelle action
`fiche&bien=<id>`, derrière les gardes du lien. Elle exige un profil actif,
`access_mode = 'lien'` et un bien **CONFIÉ** (§3.3 : liaison active ou ménage
qu'elle porte, borné par le périmètre du lien s'il est posé). La réponse porte
le texte et des URL signées.

### 3.5 Case performance (lot 1)

1. **Endpoint d'écran.** La fiche est lue en un appel (rubriques et URL
   signées ensemble). Côté hôte, l'appel est fait à CHAQUE ouverture du
   volet (les adresses sont signées pour une heure, review finale constat 4) :
   rien n'est ajouté au chargement de `/menages`. Côté prestataire, la liste
   des fiches arrive avec le planning, sans appel de plus.
2. **Donnée non urgente.** Sans objet : c'est un contenu saisi, pas un calcul.
3. **Cache navigateur.** Oui côté prestataire, pour le hors-ligne. La fiche
   n'a ni code, ni paiement, ni surréservation.
4. **`private, no-store`.** Oui sur les deux endpoints, posé avant le premier
   refus.
5. **Statiques.** Pas de nouveau fichier statique partagé. Le service worker
   de la prestataire change de version (`CACHE_VERSION`).
6. **Lecture tronquée.** La fiche : sans objet (4 rubriques et 48 étapes au
   plus par logement). Les logements confiés (`biensConfies`, une ligne par
   ménage) : **paginés** par ordre stable, 10 pages au plus ; au-delà, ou sur
   erreur, c'est une panne — jamais une liste tronquée.
7. **Budget.** Aucun appel HTTP ajouté au premier affichage des deux écrans.
8. **Mesure avant / après**, sur l'arbre du lot comparé à `main`
   (remesurée après la décision D13, 23 décembre 2026) :
   - au chargement de `/menages` : **0 appel, 0 requête de plus** ;
   - au chargement de l'app de la prestataire (et à chaque relecture du
     planning) : **0 appel de plus, 2 requêtes Supabase de plus**, lancées en
     parallèle des lectures existantes (liaisons actives et ménages portés,
     `biensConfies`) ; une page de plus par tranche de 1 000 lignes ;
   - à l'ouverture du volet de l'hôte, et à la lecture d'une fiche par la
     prestataire : 1 appel, qui fait 3 requêtes (le logement, les blocs, les
     photos) et 1 lot d'URL signées — plus les 2 requêtes de `biensConfies`
     côté prestataire, en parallèle du logement ;
   - `pages/menages.html` : 179 130 → 209 370 octets, soit 56 177 → 64 031
     compressés (gzip -9) ;
   - `shared/ui.css` : 205 379 → 210 608 octets, soit 50 920 → 51 763
     compressés ;
   - `apps/menages/public.html` : 350 874 → 374 671 octets, soit 111 401 →
     118 317 compressés ; 376 288 octets (118 847 compressés) après la mise
     en page ordinateur de la recette du 26 décembre 2026 (règle CSS seule,
     aucun appel ni requête de plus).
   - chaque geste sur une étape : 1 appel ; l'ajout, la modification, la
     suppression et le retrait de photo font 1 à 3 requêtes, le déplacement
     2 lectures plus une écriture par étape renumérotée (2 d'ordinaire).

### 3.6 Guide et repères (lot 1)

- **Guide** : `pages/guide.html`, section Ménages, nouvelle sous-section
  « La fiche ménage d'un logement ». Elle dit quoi mettre dans chaque rubrique
  et rappelle qu'on n'y écrit pas de code.
- **Repères** : `menages.bouton-fiches`, `menages.fiche-selecteur-logement`,
  et, avec la rubrique pour clé, `menages.fiche-bloc`, `menages.fiche-texte`
  (l'introduction), `menages.fiche-enregistrer` (celui de l'introduction),
  `menages.fiche-ajouter-etape` et `menages.fiche-ajouter-photo` (la photo
  d'une étape, ou celle jointe à une nouvelle étape).

---

## 4. Lot 2 — Le contrôle de fin de ménage

Décisions D14 à D17 (Thierry, 27 décembre 2026), qui reprennent D4, D8, D9 et
D10. Le contrôle se règle **dans chaque bloc** de la fiche (D12) : il porte
sur ce que le bloc demande de faire.

### 4.1 Réglages de l'hôte, bloc par bloc

Chaque bloc de la fiche a deux volets : **« Consignes »** (le lot 1) et
**« Contrôle »**. Le volet « Contrôle » porte deux réglages.

**1. La fréquence du bloc (D16)**, en toutes lettres :

| Choix | Quand le contrôle est demandé |
|---|---|
| Jamais | jamais (défaut) |
| À chaque ménage | à chaque ménage |
| 1 ménage sur 2 | au hasard, une chance sur deux à chaque ménage |
| 1 ménage sur 3 | au hasard, une chance sur trois à chaque ménage |
| Tous les jours | au premier ménage qui a lieu au moins 1 jour après le dernier contrôle du bloc |
| Tous les 2 jours | au premier ménage qui a lieu au moins 2 jours après le dernier contrôle du bloc |
| Toutes les semaines | au premier ménage qui a lieu au moins 7 jours après le dernier contrôle du bloc |

Les jours se comptent en **dates** (heure de Paris), pas en heures : un ménage
le 3 et un contrôle le 1er font 2 jours. Le « dernier contrôle du bloc » est
le dernier ménage **fait** de ce logement où ce bloc a été contrôlé. Sans
contrôle passé, le premier ménage est contrôlé.

Par exemple : Mise en place contrôlée 1 ménage sur 3, Déroulé du ménage à
chaque ménage, Équipements toutes les semaines, Accès jamais.

**2. Les lignes contrôlées (D15)** — la liste de ce que la prestataire coche
ou photographie. Elle a deux sources :

- **Les étapes du bloc.** Chacune reçoit un réglage : **Pas contrôlée**
  (défaut), **À cocher** ou **Photo**. Pour une étape en « Photo », la photo de
  l'étape, si elle en a une, sert de **modèle** : la prestataire voit le
  cadrage attendu.
- **Les points de contrôle ajoutés par l'hôte**, pour ce qui n'est pas une
  étape (« Le chauffage est sur 17 °C », « La porte-fenêtre est fermée à
  clé »). Chaque point a un libellé (200 caractères au plus), une forme
  (**À cocher** ou **Photo**) et, pour une photo, une **photo modèle**
  facultative. Les points se réordonnent et se suppriment ; ils viennent après
  les étapes.

Défauts posés par Claude, à confirmer en recette : **12 points ajoutés** au
plus par bloc ; les points ajoutés **ne s'affichent pas** dans la fiche que la
prestataire lit, seulement au contrôle.

Un bloc dont la fréquence n'est pas « Jamais » mais qui n'a **aucune ligne
contrôlée** ne demande rien : le volet le dit (« Aucune ligne à contrôler :
choisissez des étapes ou ajoutez un point »).

Une étape supprimée emporte son réglage. Une étape dont le texte change garde
son réglage ; les contrôles déjà faits gardent le texte d'alors (§4.5).

### 4.2 Le tirage

- Il est fait **une seule fois par ménage et par bloc**, par le serveur, **le
  jour du ménage**, au premier passage sur ce ménage : le premier « Fait » ou
  la première lecture du jour par la prestataire. Le résultat est enregistré
  et ne se rejoue pas.
- Il vaut pour « 1 sur 2 » et « 1 sur 3 » (hasard), comme pour les fréquences
  en jours (comparaison des dates) et « À chaque ménage » : une seule règle,
  un seul moment.
- **La prestataire ne le connaît pas avant d'avoir touché « Fait »**. Sinon le
  contrôle ne contrôle plus rien.
- **Il vaut pour tous les ménages du logement**, ménages sans réservation
  compris (D10).
- Le tirage enregistre la fréquence en vigueur. Si l'hôte change le réglage
  ensuite, un tirage déjà fait ne bouge pas.
- **Il se fait pour les quatre blocs d'un coup** (review 1 du lot 2, constat
  C3) : un bloc « Jamais », ou sans ligne contrôlée, s'enregistre « non » avec
  sa fréquence. Tirer bloc par bloc laissait un bloc réglé dans la journée se
  faire tirer sur un ménage déjà fait.
- **Un ménage déjà marqué fait n'est plus tiré** (review 2, M14) — par l'hôte,
  par exemple, avant que le « Fait » de la prestataire, parti hors ligne, ne
  revienne. Un contrôle tiré AVANT reste à rendre.
- ⚠ **Conséquence à connaître en recette** (review 2, M16) : les quatre blocs
  se tirent à la première lecture du planning par la prestataire, souvent le
  matin. Un contrôle que l'hôte active ensuite dans la journée vaut pour les
  ménages suivants, pas pour celui du jour.

### 4.3 L'étape « Contrôle » du « Fait » (D4, D14)

Quand au moins un bloc est contrôlé sur ce ménage, toucher « Fait » ouvre
l'étape **« Contrôle de fin de ménage »**. Seuls les blocs demandés ce jour-là y
figurent, chacun avec ses lignes dans l'ordre :

- **Ligne à cocher** : deux boutons, **« Fait »** et **« Pas fait »**. Chaque
  ligne demande une réponse. « Pas fait » ouvre un champ facultatif « Pourquoi ? »
  (200 caractères) — **il n'empêche pas de valider (D17)**.
- **Ligne photo** : le libellé et le modèle, et un bouton qui ouvre l'appareil
  photo du téléphone ; la galerie n'est pas proposée. Une photo prise peut
  être reprise tant que le ménage n'est pas validé. **La photo reste
  obligatoire** (D4).
- **« Valider le ménage » reste gris tant qu'une ligne à cocher est sans
  réponse ou qu'une photo manque.** Une fois validé, le ménage est fait : c'est
  le même writer (`marquerFait`), appelé après le contrôle.

Sans contrôle demandé, « Fait » marche comme aujourd'hui, en un toucher.

**Sans réseau** (logement en montagne, cave). Réponses et photos restent sur le
téléphone et partent dès que le réseau revient. Le « Fait » attend dans la
file d'attente de l'app, qui existe déjà, et ne part qu'après elles. L'écran
dit « Hors ligne : contrôle enregistré. Il partira au retour de la
connexion. », et chaque photo pas encore envoyée le porte en légende.

**Ce que le planning a annoncé reste sur le téléphone** (review 1, constat
C1) : l'app rouverte sans réseau dans le logement, après que le téléphone l'a
fermée en arrière-plan, sait encore qu'un contrôle est demandé. Le planning
retient le ménage le plus récent d'abord : une prestataire qui a beaucoup de
ménages non marqués ne perd pas celui du jour.

**Ce qui se passe au retour du réseau, si le serveur refuse** (constaté au
codage). Un « Fait » envoyé hors ligne alors qu'un contrôle était demandé —
l'app ne le savait pas encore —, ou un contrôle validé hors ligne pendant que
l'hôte ajoutait une ligne, est refusé. Le ménage redevient « à faire » et le
bandeau de l'app le dit : « Contrôle de fin de ménage demandé pour le ménage
du JJ/MM : ouvrez-le et touchez « Marquer fait » », et ce bandeau survit au
rechargement de l'app. Les photos déjà parties restent au serveur ; elles se
reprennent à la réouverture.

⚠ **Conséquence à connaître (review 1, constat C1)** : tant que le ménage n'est
pas fait, le code d'arrivée du voyageur suivant reste retenu. Une prestataire
qui a touché « Fait » hors ligne sans que l'app connaisse le contrôle, et qui
est partie, doit revenir — ou l'hôte marque le ménage fait lui-même.

**Un bloc tiré, puis vidé par l'hôte** (toutes ses lignes retirées depuis le
tirage) n'a rien à rendre : il se valide vide au « Fait », sans arrêter la
prestataire.

### 4.4 Ce que voit l'hôte

Sur la **fiche du ménage** (`/menages`), une section **« Contrôle de fin de
ménage »**, bloc par bloc :

- chaque ligne à cocher avec sa réponse ; un **« Pas fait »** est mis en
  évidence, avec son « Pourquoi ? » s'il a été écrit ;
- chaque photo à côté de son modèle, avec l'heure de la prise.

Sur le planning, une petite marque signale un ménage contrôlé. Elle reprend la
forme de l'encoche « Vu », et passe en couleur d'alerte quand une ligne est
« Pas fait ».

**Prévenir l'hôte (D9).** L'événement **« Contrôle de fin de ménage fait »**
entre dans le tableau « Quand vous prévenir » (Réglages → Notifications). Il
suit les règles du tableau : canaux au choix, heures calmes, droits. Son texte
dit combien de lignes sont « Pas fait ». Par défaut, il prend **les canaux
communs du tableau** — notification et e-mail, sans SMS (Q23). Une exception à
cette règle n'appartient qu'à Thierry : le catalogue n'en connaît que deux
(Q26, Q28), et `tests/notifications-reglages.test.js` les compte. La première
version de cette spec proposait « notification seule » ; c'était une troisième
exception que personne n'avait décidée, retirée au codage du lot 2. À confirmer
en recette.

**Conservation (D8).** Les photos de contrôle sont effacées **6 mois** après
leur prise, par le cron quotidien. Les réponses restent, la photo marquée
effacée, pour que la fiche du ménage dise « photo effacée après 6 mois »
plutôt que rien. Les **photos modèles** des points ajoutés ne sont pas
concernées : elles vivent tant que le point existe.

### 4.5 Données (lot 2)

| Table | Rôle |
|---|---|
| `controle_reglages` | Une ligne par logement ET par bloc (`rubrique`) : `frequence` (`jamais` · `chaque` · `un_sur_2` · `un_sur_3` · `jour` · `deux_jours` · `semaine`). |
| `controle_lignes` | Les lignes contrôlées d'un bloc : `source` (`etape` avec `etape_id`, supprimée avec l'étape · `point` avec `libelle` et `modele_chemin`), `forme` (`case` · `photo`), `ordre`. Une étape « Pas contrôlée » n'a pas de ligne. Douze points au plus par bloc, tenus par un trigger. |
| `controle_tirages` | Une ligne par ménage et par bloc (clé primaire) : `menage_id`, `rubrique`, `jour` (la date du ménage), `demande` (vrai/faux), la `frequence` au moment du tirage, `tire_le`, `valide_le` (le contrôle rendu). |
| `controle_reponses` | Une ligne par ligne contrôlée d'un ménage : `menage_id`, `ligne_id`, le **libellé et la forme copiés** au moment du contrôle (l'historique ne bouge pas si l'hôte réécrit l'étape), `reponse` (`fait` · `pas_fait`, pour une case), `pourquoi`, `chemin` (pour une photo), `repondu_le`, la prestataire (`provider_id`). |

Tout passe par la clé service, derrière les gardes des deux endpoints, comme
au lot 1 : RLS active, aucun droit client.

**Photos** : bucket **privé** `menage-controles`, avec URL signées.

### 4.6 Case performance (lot 2)

1. **Un écran, un endpoint** : le volet « Contrôle » est servi par la lecture
   de fiche du lot 1 (`fiche_lire`, même appel) ; l'étape « Contrôle » du
   « Fait » par l'endpoint prestataire existant (un appel pour le tirage et
   les lignes).
2. **Donnée non urgente** : sans objet — réponses et photos sont du temps réel.
3. **Cache navigateur** : aucun pour le tirage ni pour les réponses (un
   contrôle se relit au serveur) ; la file hors ligne existante garde ce qui
   attend l'envoi.
4. **`private, no-store`** sur toutes les réponses, posé avant le premier refus.
5. **Fichiers statiques** : `pages/menages.html` et `apps/menages/public.html`,
   déjà versionnés ; le service worker change de version.
6. **Lectures bornées** : au plus 4 blocs × (12 étapes + 12 points) par
   ménage, aucune lecture ouverte ; le « dernier contrôle du bloc » se lit
   par une requête bornée à 1 ligne.
7. **Budget** : le « Fait » sans contrôle ne fait pas d'appel de plus ; avec
   contrôle, un appel pour ouvrir l'étape, un par photo, un pour valider.
8. **Mesure avant / après** (relevée au codage, 27 décembre 2026, sur la base
   en mémoire de `tests/outils/base-memoire.js`) :
   - **Appels du navigateur** : inchangés à l'ouverture du volet Fiches (un
     appel, qui porte désormais les réglages du contrôle) et à l'ouverture du
     planning de la prestataire (un appel). La fiche d'un ménage contrôlé fait
     un appel de plus, à son ouverture seulement.
   - **Requêtes serveur** : un ménage du jour sans aucun contrôle réglé coûte
     **3 lectures** lancées ensemble (un aller-retour), plus, la première
     fois seulement, l'écriture des quatre « non » et sa relecture (**5**) ;
     le premier passage sur un ménage dont un bloc est demandé, **8 requêtes
     et 1 signature d'adresses** ; les passages suivants, **6 et 1** ; une
     fréquence en jours ajoute **une** lecture bornée à une ligne par bloc. Le
     planning de la prestataire borne ce calcul à **10 ménages**, les plus
     récents d'abord, et ne tire rien en aperçu.
   - **Le « Fait »** (review 1, M3) : sans contrôle annoncé par le planning,
     aucun appel de plus ; annoncé, un appel pour relire les lignes.
   - **Octets** : `apps/menages/public.html` 376 288 → 401 829 (118 835 →
     125 465 compressés) ; `pages/menages.html` 210 204 → 235 275 (64 393 →
     69 258) ; `shared/ui.css` 210 608 → 213 338 (51 763 → 52 306).

### 4.7 Guide et repères (lot 2)

- Guide, section Ménages : le volet « Contrôle » d'un bloc (fréquence, lignes,
  points ajoutés) ; section prestataire : l'étape « Contrôle de fin de
  ménage ».
- Repères posés : `menages.fiche-controle-frequence`,
  `menages.fiche-controle-ligne`, `menages.fiche-controle-ajouter-point`
  (clé : le bloc), et `menages.controle-menage` (la section de la fiche d'un
  ménage). Pas de repère dans l'app de la prestataire : l'aide sert l'hôte.

### 4.8 Lot 2 — ce qui est livré

- **Base** : `migrations/2026-12-27-menage-controles.sql` (quatre tables, RLS,
  aucun droit client, trigger des 12 points, bucket privé `menage-controles`),
  contrôle `2026-12-27-controle-menage-controles.sql` à **9 « ok »**. Elle
  suppose le lot 1 appliqué.
- **Module** : `lib/cleaning/controle.js`, seul writer des quatre tables et du
  bucket. Trois issues (ok, refus, panne), chaque requête cloisonnée par le
  compte. Le tirage s'écrit sans écraser (`ignoreDuplicates`) puis se relit :
  deux lectures simultanées ne rendent jamais deux tirages différents.
- **Hôte** (`/api/menages`, `pages/menages.html`) : huit gestes de réglage,
  derrière `menages: write` ; la lecture du contrôle rendu d'un ménage ; la
  marque du planning servie par `api/garde.js` (une panne retire les marques,
  pas le planning).
- **Prestataire** (`/api/menages-public`, `apps/menages/public.html`) :
  `controleOuvrir`, `controlePhoto`, `controleValider`. **« Marquer fait »
  refuse (409) un ménage dont un contrôle est demandé**, et `controleValider`
  fait le tirage s'il manque : ni un appel direct ni une ancienne version de
  l'app ne contournent le contrôle. Un ménage qui n'est pas le sien ne s'ouvre
  que sur un logement **confié** (`biensConfies`, review 1, constat S1). Service worker en `v11`, cache des photos
  de contrôle préservé à chaque mise à jour.
- **Hôte prévenu** : événement `controle_fait` (lettre `q`), canaux par défaut
  du tableau.
- **Conservation** : purge quotidienne des photos de plus de 183 jours par le
  cron (tâche `purge_controles`, marqueur `purge-controles`).

---

## 5. Lot 3 — Les blocs périodiques

Décisions D6, D7, D11, D18 et D19. Le lot 3 ne porte plus de « tâches »
séparées de la fiche : **une tâche périodique est un bloc** (D18), avec ses
étapes, ses photos et son contrôle.

### 5.1 Un bloc périodique

- **Tout bloc peut devenir périodique** (D18) : l'un des quatre blocs fixes,
  ou un **bloc ajouté** par l'hôte (« Vitres », « Four », « Grand ménage »).
  Un bloc ajouté se remplit comme les autres : une introduction, des étapes
  (photo facultative), et son volet « Contrôle » (lot 2).
- **Un bloc périodique sort du ménage classique** : il ne figure plus dans
  tous les ménages, seulement dans ceux où il tombe. Décocher la périodicité
  d'un bloc fixe le remet dans tous les ménages.
- Son troisième volet, **« Périodicité »**, porte :
  - **la fréquence** : tous les X jours, semaines ou mois (D6) ;
  - **le mode** (D6) :
    - **Inclus dans un ménage** : le bloc s'ajoute au **premier ménage de
      départ** qui tombe à l'échéance ou après ;
    - **À part** : un ménage sans réservation est créé à l'échéance, pour la
      personne fixée dans le réglage (D7). Il porte l'étiquette
      « Périodique » et le bloc en consigne ;
  - pour le mode « À part » seulement, la case **« Aussi pendant un
    séjour »** (D19) :
    - **cochée** : le ménage tombe à son échéance, même si des voyageurs
      sont dans le logement (le ménage de la semaine d'un long séjour) ;
    - **décochée** (défaut) : il tombe au premier jour, à l'échéance ou
      après, où aucun séjour n'est en cours. Un jour de départ compte : le
      ménage se fait après le départ.
- L'échéance part de la **dernière fois où le bloc a été fait**. À la création
  du réglage, elle part de la date de création.

Défauts posés par Claude, à confirmer en recette : **8 blocs ajoutés** au plus
par logement, **60 caractères** pour leur titre.

### 5.2 Chez la prestataire

- **Inclus dans un ménage** : le bloc est visible **à l'avance** sur le ménage
  (« À faire aussi : Vitres »), et ses étapes s'ajoutent à la fiche de ce
  jour-là. Au « Fait », une étape **« Blocs périodiques »** demande de cocher
  chaque bloc. Un bloc non coché ne bloque pas (D11) : le ménage est validé, le
  bloc est noté « pas fait » et revient au ménage suivant.
- **À part** : c'est un ménage sans réservation ordinaire, déjà connu de
  l'app, avec le bloc en consigne. Pendant un séjour, le ménage dit
  **« Voyageurs présents »**.
- **Le contrôle** (lot 2) d'un bloc périodique n'est tiré que les jours où le
  bloc tombe.

### 5.3 Chez l'hôte

- La liste des blocs périodiques du logement montre, pour chacun, le
  **mode**, la **dernière fois** et la **prochaine échéance**.
- La fiche du ménage dit quels blocs périodiques y étaient prévus et lesquels
  ont été cochés.

### 5.4 Données (lot 3)

| Table | Rôle |
|---|---|
| `menage_fiche_blocs` | Les blocs ajoutés par l'hôte : `user_id`, `property_id`, `titre`, `ordre`. Leur introduction et leurs étapes vivent dans les tables du lot 1 (`menage_fiches`, `menage_fiche_etapes`), dont la contrainte sur `rubrique` s'élargit à l'identifiant d'un bloc ajouté. |
| `blocs_periodiques` | Le réglage d'un bloc périodique : `property_id`, le bloc (`rubrique` fixe ou bloc ajouté), `intervalle_n`, `intervalle_unite`, `mode` (`inclus` · `a_part`), `pendant_sejour`, `provider_id` (mode « À part »), `derniere_fois`, `actif`. |
| `blocs_periodiques_suivi` | Une ligne par bloc et par ménage : `bloc_periodique_id`, `menage_id`, `statut` (`prevu` · `fait` · `pas_fait`), `le`. |

Le rattachement d'un bloc à un ménage et la création d'un ménage « À part »
sont faits par le **cron quotidien**, en un seul writer.

### 5.5 Découpage en deux remises (décidé au codage, 28 décembre 2026)

Le lot 3 se remet en deux fois au chef de file, chacune avec ses six éléments :

- **3a — les blocs ajoutés.** L'hôte ajoute, renomme, déplace et supprime un
  bloc (« Vitres », « Four ») ; il se remplit comme les quatre blocs fixes
  (introduction, étapes, photos, volet « Contrôle »). Utile seul : un bloc
  ajouté et non périodique figure dans tous les ménages, comme un bloc fixe.
- **3b — la périodicité** (§5.1 à §5.4 pour le reste) : volet
  « Périodicité », cron, étape « Blocs périodiques » au « Fait », ménages
  « À part », fiche du ménage.

Règles techniques de 3a :

- **L'identifiant d'un bloc ajouté est `bloc-<uuid>`**, rangé dans la colonne
  `rubrique` des tables des lots 1 et 2 : une seule forme partout, et les
  writers existants (texte, étapes, photos, contrôle) servent tels quels. Les
  six contraintes `rubrique in (…)` s'élargissent à ce motif, en base.
- **Un bloc ajouté n'existe que s'il est dans `menage_fiche_blocs`** pour ce
  compte et ce logement : tout writer qui reçoit un `bloc-…` le relit avant
  d'écrire. Le motif seul ne suffit pas.
- **Supprimer un bloc emporte tout ce qui lui appartient** — introduction,
  étapes et leurs photos, réglage et lignes de contrôle et leurs modèles —
  mais **garde l'historique** : les tirages et les réponses déjà rendues
  restent. Le bloc est **marqué supprimé** (`supprime_le`), pas effacé : son
  titre reste lisible dans la fiche d'un ménage passé, et il ne compte plus
  dans les huit.
- Huit blocs ajoutés au plus par logement, tenu en base ; titre de 1 à 60
  caractères. Les blocs ajoutés suivent les quatre blocs fixes, dans l'ordre
  choisi par l'hôte.

**Le titre dans l'historique (décision de Thierry du 28 décembre 2026,
review 1 C9).** Le titre d'un bloc ajouté est COPIÉ au rendu du contrôle
(`controle_tirages.titre`), comme le libellé des lignes au lot 2 : renommer
le bloc ensuite ne réétiquette pas les contrôles déjà rendus. Un contrôle
pas encore rendu suit le titre courant ; un bloc fixe ne copie rien (son
titre est traduit).

### 5.6 Case performance (lot 3)

1. **Un écran = un endpoint** : les blocs ajoutés arrivent dans la lecture de
   la fiche déjà existante (`/api/menages?action=fiche`, et la fiche servie
   avec le planning de la prestataire) — aucun appel nouveau.
2. **Donnée non urgente** : sans objet en 3a. En 3b, la « prochaine échéance »
   est un calcul sur une ligne (dernière fois + intervalle), fait à la
   lecture ; le rattachement aux ménages est fait par le cron quotidien.
3. **Cache navigateur** : la fiche de la prestataire garde ses blocs ajoutés
   dans le même stockage que la fiche (`menages-fiches-v1`), effacé comme elle.
4. **`private, no-store`** : les endpoints existants le posent déjà.
5. **Statiques versionnés** : le service worker de la prestataire change de
   version en 3a (ses blocs ajoutés).
6. **Lectures bornées** : `menage_fiche_blocs` a huit lignes au plus par
   logement ; la lecture de la fiche est bornée au logement.
7. **Budget** : la table des blocs est lue en parallèle des autres lectures,
   aucune n'est mise en série — le temps de réponse ne bouge pas.
8. **Mesure avant / après (3a, 28 décembre 2026)** — comptée sur la base en
   mémoire de `tests/outils/base-memoire.js`, code d'avant (`3716c104`) contre
   le lot, logement sans bloc ajouté :

   | lecture | appels | requêtes avant → après | octets avant → après |
   |---|---|---|---|
   | volet Fiche de l'hôte (fiche + réglages du contrôle) | 1 → 1 | 4 → 6 | 494 → 505 |
   | fiche servie à la prestataire | 1 → 1 | 2 → 3 | — |
   | tirage du contrôle, 10 ménages | 0 → 0 | 5 → 6 | — |

   Le volet de l'hôte lit la table des blocs **deux fois** (la fiche et le
   contrôle, chacun la sienne), en parallèle : une table de huit lignes au
   plus par logement, choisie plutôt qu'une lecture en série qui ajouterait
   un aller-retour. `lignesDuControle` et `lireReponses` ne lisent les titres
   des blocs que si un bloc ajouté est en jeu. Les octets d'un logement avec
   blocs ajoutés croissent avec leur contenu, comme pour les blocs fixes.
   Avec des blocs ajoutés (review 1, constats 4, 6 et 8) : un ménage porte
   jusqu'à 12 tirages, donc les lectures des tirages sont **paginées** ; les
   titres se lisent **par identifiants** (jamais tout l'historique des blocs
   supprimés) ; et le dernier contrôle de chaque bloc en fréquence de jours se
   lit **en parallèle** pour un même ménage, au lieu de 12 allers-retours en
   série.

### 5.7 Règles techniques de 3b (décidé au codage, 28 décembre 2026)

**Le réglage** (`blocs_periodiques`, une ligne par logement et par bloc) :

- Fréquence : **1 à 365 jours, 1 à 52 semaines, 1 à 24 mois**. Un mois de plus
  le 31 janvier tombe le dernier jour de février.
- **L'échéance part du plus récent de deux jours** : la dernière fois où le
  bloc a été **fait**, et le jour où la périodicité a été **cochée**
  (`depuis`). Recocher un bloc repart donc du jour où on le recoche, pas d'une
  vieille « dernière fois ».
- Le mode « À part » exige une personne, et le droit **`prestataires:
  write`** (c'est confier des ménages à quelqu'un, comme « Ajouter un
  ménage ») — pour le poser, le changer, le décocher, et pour **supprimer**
  un bloc ajouté réglé « À part » (review 1, C1) ; le reste du réglage
  demande `menages: write`, comme la fiche.
- **Décocher** la périodicité retire le bloc des ménages où il était prévu et
  pas encore fait ; un ménage « À part » qui ne porte plus rien est annulé, et
  la personne est prévenue (comme une suppression par l'hôte).
- **Modifier** un réglage fait de même, puis replace le bloc tout de suite.
  Le réglage s'écrit **d'abord**, puis la libération suit (review 2, R2) :
  une panne de l'écriture ne touche à rien, et personne n'est prévenu.
  Chaque ligne « prévu » porte l'**heure du réglage** sous lequel elle a été
  posée (`reglage_le`) : le placement libère toute ligne posée sous un
  réglage antérieur. Une libération restée à mi-chemin est donc reprise par
  le placement suivant, et un placement qui a lu l'ancien réglage ne peut
  plus laisser le ménage à l'ancienne personne. Un ménage déplacé par l'hôte
  garde l'heure de son réglage : il reste où il est (C4).
  Pour un ménage « Périodique », l'**annulation** se fait **avant** la
  suppression de sa dernière ligne (review 2, R1) : une panne laisse la ligne,
  et le réessai annule. Le placement annule aussi tout ménage « Périodique »
  à venir resté sans aucune ligne « prévu », s'il a été créé il y a plus de
  5 minutes (pour ne pas croiser une passe qui le crée), et sa personne est
  prévenue.
  « Enregistrer » replace même sans changement : il répare ainsi une passe
  restée à moitié.
- Un bloc ajouté **supprimé** perd sa périodicité ; si cette extinction a
  échoué, le placement suivant la fait (review 1, C2), et décocher reste
  possible sur un bloc supprimé.

**Le placement** (`lib/cleaning/periodiques.js`, **seul writer** du suivi et
des ménages « Périodique ») — une fois par jour, **entre 8 h et 21 h** (heure
de Paris : jamais de notification la nuit), et tout de suite après chaque
enregistrement d'un réglage. Un logement en panne est noté au marqueur du
cron, et seuls les logements en panne sont rejoués dans la journée (review 1,
C8). Le placement libère aussi les ménages encore prévus d'un réglage décoché
(C3) — il lit ces lignes **avant** les réglages, et relit l'état d'un réglage
juste avant de le libérer, pour ne jamais prendre pour orpheline la ligne
qu'une autre passe vient de poser (review 2, R3) :

- **Au plus UN ménage prévu par bloc** à un instant donné, tenu en base.
- **Le prochain passage** commence au plus tard de trois jours : l'échéance,
  aujourd'hui, et le lendemain du dernier passage (fait, pas fait, ou ménage
  « À part » supprimé). Un bloc « pas fait » revient donc au ménage **suivant**,
  jamais au même jour (D11).
- **Inclus** : le premier ménage **de départ** (pas un ménage de l'hôte), non
  annulé et pas encore fait, à partir de ce jour. Une réservation plus proche
  qui arrive ensuite **reprend** le bloc ; un ménage du jour ou passé, pas
  encore marqué fait, **le garde**. Sans ménage connu, le bloc attend — la
  liste dit « en attente du prochain ménage ».
- **À part** : un ménage sans réservation, type **« Périodique »**, créé **7
  jours** avant son jour (la personne le voit venir), confié à la personne du
  réglage, avec le bloc en consigne et la notification habituelle. Sans
  « Aussi pendant un séjour », son jour est le premier où aucun séjour n'est
  **en cours** : un jour d'arrivée et un jour de départ comptent comme libres
  (le logement l'est le matin), cherché sur **60 jours**. Deux blocs « À part »
  tombant le même jour pour la même personne partagent un ménage.
- Un ménage « Périodique » **créé reste où il est**, quel que soit son jour :
  l'hôte peut l'avancer, le retarder ou changer la personne, le placement ne
  le défait pas (review 1, C4). Une réservation
  arrivée après sa création ne le déplace pas non plus : l'app de la
  prestataire dit « Voyageurs présents ».
- **Supprimer un ménage « Périodique »** le **reporte** : la tâche reste due,
  et un nouveau ménage est créé au premier jour libre suivant. Pour l'arrêter,
  on décoche la périodicité.
- Ce qui **bloque** se dit dans la liste du logement (`blocage`) : la personne
  n'a plus accès au logement, ou aucun jour libre sur 60 jours. Un logement
  archivé ne reçoit plus rien.

**Au « Fait »** (D11) :

- L'app montre une étape **« Blocs périodiques »** après le contrôle (ou
  seule, s'il n'y a pas de contrôle) : une case par bloc prévu. Non cochée =
  **pas fait**, et le ménage est validé quand même.
- Les réponses s'écrivent **avant** le contrôle et le « Fait » : un « Fait »
  refusé parce qu'un contrôle est dû les garde (review 1, C7).
- Le serveur n'écrit que les blocs **répondus** ; un bloc prévu sur un ménage
  marqué fait sans réponse (écran de l'hôte, ancienne version de l'app) passe
  « pas fait » au placement suivant, et une réponse arrivée ensuite de la
  prestataire (file hors ligne) l'emporte.
- **Fait** avance la « dernière fois » au jour du ménage. Le titre d'un bloc
  ajouté est **copié** au rendu, comme pour le contrôle (C9).

**Le contrôle** (lot 2) : un bloc périodique ne se tire que sur les ménages où
il est prévu ; un ménage « Périodique » ne tire **que** ses blocs périodiques.

**Ce que voit chacun** :

- **L'hôte** : dans chaque bloc, un volet « Périodicité » (case, fréquence,
  mode, personne, « Aussi pendant un séjour », Enregistrer) ; en tête de la
  fiche, la liste des blocs périodiques du logement (fréquence, mode, dernière
  fois, prochaine échéance, ménage prévu, blocage) ; sur la fiche d'un
  ménage, les blocs prévus et leur réponse.
- **La prestataire** : « À faire aussi : Vitres » sur le ménage (liste et
  fenêtre), l'étiquette « Périodique » d'un ménage à part, « Voyageurs
  présents » s'il y a lieu, et l'étiquette de périodicité sur le bloc dans la
  fiche du logement.

**À confirmer en recette** (défauts posés par Claude) : 7 jours d'avance pour
un ménage « À part » ; 8 h à 21 h pour le placement quotidien ; jour d'arrivée compté
libre ; suppression d'un ménage « Périodique » = report ; la fiche du
logement montre les blocs périodiques avec leur étiquette.

### 5.8 Case performance (3b)

1. **Un écran = un endpoint** : la liste et les réglages arrivent dans
   `/api/menages?action=fiche` ; les blocs prévus d'un ménage dans les
   lectures existantes (planning de la prestataire, `controle_menage` de
   l'hôte, planning de l'hôte pour la marque). Écrire un réglage = un appel.
2. **Donnée non urgente** : la « prochaine échéance » est une addition sur une
   ligne, faite à la lecture (pas un agrégat) ; le placement, lui, est fait
   par le cron quotidien et à l'enregistrement — jamais à la lecture.
3. **Cache navigateur** : le planning de la prestataire (déjà gardé hors
   ligne) porte les blocs prévus de chaque ménage ; rien de nouveau côté hôte.
4. **`private, no-store`** : endpoints existants, déjà posés ; l'action
   d'écriture neuve passe par le même `POST /api/menages`.
5. **Statiques versionnés** : le service worker de la prestataire passe en
   v13.
6. **Lectures bornées** : réglages ≤ 12 par logement ; suivi lu par
   identifiants de ménages, en paquets de 150 et en pages ; séjours lus sur
   60 jours pour un logement.
7. **Budget** : les lectures neuves partent en parallèle des existantes.
8. **Mesure avant / après (3b, 28 décembre 2026)** — comptée sur la base en
   mémoire de `tests/outils/base-memoire.js`, code d'avant (lot 3a,
   `d7405a56`) contre le lot, logement sans réglage périodique :

   | lecture | appels | requêtes avant → après | octets avant → après |
   |---|---|---|---|
   | volet Fiche de l'hôte (appel complet, garde comprise) | 1 → 1 | 8 → 10 | 505 → 522 |
   | fiche servie à la prestataire | 1 → 1 | 3 → 4 | — |
   | tirage du contrôle, 10 ménages | 0 → 0 | 6 → 8 | — |
   | blocs prévus du planning de la prestataire, 30 ménages | — | 0 → 1 (2 si un bloc ajouté est prévu) | — |

   Les deux lectures neuves du volet de l'hôte (réglages, ménages prévus) et
   les deux du tirage (réglages actifs, blocs rattachés) partent **en
   parallèle** des lectures existantes : aucun aller-retour de plus. Le
   planning de l'hôte lit le suivi une fois (une marque, sans titres) ; la
   fiche d'un ménage une fois de plus que le contrôle, en parallèle. Le
   « Fait » d'un ménage qui porte des blocs lit le profil et le suivi, puis
   écrit une ligne par bloc répondu ; un « Fait » sans bloc ne change pas.
   Le placement (cron, « Enregistrer ») lit en plus, par logement, les lignes
   « prévu » de ses ménages « Périodique » à venir, s'il en a (review 2, R1),
   et relit l'état d'un réglage avant chaque libération d'orpheline (R3) :
   rien de cela n'est sur un écran.

---

## 5 ter. Lot 3c — La fiche du logement en fenêtre (page de la prestataire)

Demandes de Thierry pendant la recette du lot 3b (29 décembre 2026), sur
maquette validée le même soir : « la structure doit être claire, pas de texte
sans titre ». Ce lot ne touche que la page de la prestataire
(`apps/menages/public.html`) : aucun endpoint, aucune table, aucune migration.

### 5 ter.1 Ce qui change

1. **La fiche s'ouvre dans une fenêtre**, par-dessus le calendrier, sur
   téléphone comme sur ordinateur. Elle ne remplace plus la page : le
   calendrier reste dessous. Elle se ferme par la croix ✕ (« Fermer la
   fiche » pour un lecteur d'écran), par Échap, ou en appuyant ET relâchant sur
   le voile autour (une sélection de texte qui finit sur le voile ne ferme
   rien). Au clavier, Tab reste dans la fenêtre ; le focus revient à ce qui l'a
   ouverte, ou au bouton « Fiche » du même logement si la carte a été
   repeinte entre-temps. Fermée avant la réponse, la fiche ne se dessine pas
   mais se garde encore sur le téléphone, et un refus s'applique encore. Sur ordinateur, elle est centrée (760 px au
   plus) ; sur téléphone, elle prend l'écran à 8 px des bords. Son contenu
   défile dans la fenêtre, et la page dessous ne bouge pas. La photo agrandie
   passe par-dessus la fenêtre. Les deux portes restent : la carte
   « Mes logements » et le bouton « Fiche du logement » de la fiche d'un
   ménage.
2. **À l'ouverture, tous les blocs sont repliés** : la prestataire voit le
   titre de chaque bloc (et son étiquette périodique), puis touche un titre
   pour déplier son contenu. Le premier bloc n'est plus ouvert d'office. Une
   relecture en place (adresses de photos périmées) garde les blocs ouverts
   et la position dans la fenêtre : le contenu reste affiché jusqu'à la
   réponse.
3. **Aucun texte sans titre** : dans un bloc déplié, l'introduction est
   annoncée par le sous-titre « Introduction », et les étapes par « Étapes »,
   comme côté hôte. Un bloc sans introduction n'a que « Étapes », et
   inversement.
4. **La vignette du logement** : en tête de la fenêtre et sur chaque ligne de
   la carte, la photo du logement quand l'hôte l'a mise, sinon ses initiales.
   C'est la fabrique unique `vignetteBien` (déjà celle du fil et de la liste
   des trente jours), et la photo est celle que le planning sert déjà
   (`biens[].photo`).
5. **Une seule carte « Mes logements »**, à la place de « Biens affichés » et
   de « Fiches des logements ». Par logement, une ligne : la case « afficher
   sur le calendrier » (elle reste visible : c'est elle qui dit l'état partout),
   la vignette, le nom, l'état écrit (« Affiché sur le calendrier » ou
   « Masqué du calendrier »), et le bouton « Fiche » quand la fiche lui est
   confiée. Un logement confié que le planning ne connaît pas encore (liste
   gardée hors ligne au démarrage) a sa ligne, avec le bouton, sans case.

### 5 ter.2 Inventaire

- **Conservé** : le filtre d'affichage (même `activeProps`, même repeint du
  calendrier et de « Mes jours »), la liste des fiches confiées (même source,
  même garde sur le téléphone, même oubli d'un logement retiré), la lecture
  hors ligne et ses photos gardées, la photo agrandie avec sa consigne,
  l'étiquette d'un bloc périodique (lot 3b), le bloc vide non montré, les
  messages de chargement, de refus, de panne et de fiche vide.
- **Déplacé** : la fiche, de la pleine page à une fenêtre ; « ‹ Mon
  calendrier » devient la croix ✕ (le même identifiant, `fiche-retour`).
- **Retiré, avec raison** : la carte « Fiches des logements » (fusionnée dans
  « Mes logements ») ; les pilules du filtre (choix du 16 octobre 2026 pour
  gagner de la hauteur), remplacées par des lignes parce que chaque logement
  porte désormais sa vignette et son bouton « Fiche » — décision de Thierry ;
  l'ouverture d'office du premier bloc (demande de Thierry).

### 5 ter.3 Case performance (3c)

1. **Un écran = un endpoint** : sans objet. La fenêtre garde
   `GET /api/menages-public?action=fiche` ; la carte lit le planning déjà
   chargé. Aucun appel ajouté.
2. **Donnée non urgente** : sans objet, aucune donnée neuve.
3. **Cache navigateur** : inchangé (la fiche gardée hors ligne ne porte aucun
   code d'accès, décision D2).
4. **`private, no-store`** : inchangé, aucun endpoint touché.
5. **Statiques versionnés** : le service worker de la prestataire passe en
   v14.
6. **Lectures bornées** : sans objet.
7. **Budget** : aucun appel, aucune requête de plus ; les vignettes sont des
   images `loading="lazy"` déjà servies au fil.
8. **Mesure avant / après (3c, 29 décembre 2026)** : appels 0 → 0 et requêtes
   0 → 0 à l'ouverture de la carte et de la fiche ; la page passe de
   411 088 à 422 836 octets (+11 748 : la fenêtre, la carte, leurs styles
   et leur clavier).

**Guide** : la section « La fiche du logement » (application de la
prestataire) est mise à jour. **Repères** : sans objet — la page de la
prestataire n'est pas un écran de l'aide (`lib/aide/ecrans.js`).

---

## 5 bis. Lot 4 — Le relevé d'heures

Décisions D20 et D21. Il ne dépend que du « Fait » d'aujourd'hui : il peut
être livré avant les lots 2 et 3 si Thierry le préfère.

### 5 bis.1 Le réglage de l'hôte (D20)

L'hôte choisit, **pour chaque prestataire**, dans sa fenêtre de configuration
(volet Équipe de `/menages`) : **« Relevé d'heures : oui / non »** (non par
défaut). Défaut posé par Claude, à confirmer en recette : le réglage vit sur
la prestataire, parce qu'il sert à la payer.

### 5 bis.2 Au « Fait »

Si le relevé est actif pour elle, la **dernière étape du « Fait »** est
**« Temps passé »** : heures et minutes, par pas de 5 minutes, obligatoire. Elle
vaut pour tout ménage : de départ, sans réservation, « À part » (lot 3). Le
temps d'un bloc périodique inclus est compris dans celui du ménage.

Sans relevé, rien ne change. Sans réseau, le temps part avec le « Fait », par
la même file d'attente.

### 5 bis.3 Dans l'app de la prestataire (D21)

Une carte **« Mes heures »** : le **total d'heures du mois en cours** et des
mois passés (12 mois au plus), calculé sur ses ménages faits avec un temps
saisi. Pas de montant, pas de détail par ménage.

### 5 bis.4 Chez l'hôte

Le temps passé s'affiche sur la fiche du ménage. Défaut posé par Claude, à
confirmer : **l'hôte peut le corriger** ; la correction garde qui et quand. La
prestataire ne le modifie plus une fois le ménage validé.

### 5 bis.5 Données et catégorie (lot 4)

- `menages.temps_passe_min` (entier, `null` sans relevé), `temps_saisi_le`,
  `temps_corrige_par`, `temps_corrige_le`.
- `releve_heures` (vrai/faux) sur la fiche de la prestataire.
- **Catégorie de l'affichage** (règle « donnée non urgente ») : le total du
  mois est de la **donnée temps réel** — il change à chaque « Fait », et la
  prestataire le regarde juste après. Il se lit à la demande, par une
  requête agrégée bornée à 13 mois et à une prestataire, pas par un résumé.

---

## 6. Points tranchés

Le 22 décembre 2026, Thierry a tranché tous les points ouverts (D8 à D11),
puis D13 le 23 et D14 à D21 le 27 décembre. Le même jour, il a fixé l'ordre :
« on fait dans l'ordre » — lots 2, 3 puis 4, chacun remis au chef de file
avant que le suivant commence. Restent les **défauts posés par
Claude, à confirmer en recette** : 12 étapes et 500 caractères par étape
(lot 1) ; 12 points ajoutés par bloc, points ajoutés absents de la fiche lue,
photo de contrôle obligatoire, « Pourquoi ? » facultatif, notification et
e-mail par défaut pour « Contrôle de fin de ménage fait » (lot 2) ; 8 blocs
ajoutés et 60 caractères de titre (lot 3) ; relevé d'heures réglé par
prestataire, au pas de 5 minutes, corrigible par l'hôte (lot 4).

## 7. Lot 1 — ce qui est livré

- **Hôte** (`pages/menages.html`) : un bouton « Fiches » ouvre le volet. On y
  choisit le logement, et les quatre blocs sont repliables.
  - Chaque bloc a une introduction avec son compteur et son bouton
    « Enregistrer », puis ses étapes (D13) : consigne, photo facultative,
    modification, photo posée / changée / retirée, montée, descente,
    suppression ; retrait et suppression en deux touchers.
  - Le bloc Accès rappelle de ne pas écrire de code.
  - Le texte non enregistré est protégé : changer de logement ou fermer le
    volet demande d'abord.
  - Un membre en lecture seule lit la fiche sans pouvoir la modifier, et le
    serveur refuse ses écritures.
- **Prestataire** (`apps/menages/public.html`) :
  - Deux portes mènent à la fiche : la carte « Fiches des logements » et la
    fiche d'un ménage. La vue a son retour, ses blocs repliables, les étapes
    numérotées, et les photos s'agrandissent au toucher avec leur consigne.
  - Hors ligne, elle relit la dernière fiche gardée, carte comprise. Ce qui
    est gardé s'efface selon les règles du §3.3. Rien n'est gardé en aperçu.
- **Guide et repères** :
  - `pages/guide.html` porte une sous-section « La fiche ménage d'un
    logement » (section Ménages), avec un `data-repere` par étape, et un
    passage « La fiche du logement » dans la section 11.
  - `shared/aide/reperes/menages.json` reçoit 7 repères.
- **Tests** :
  - `tests/fiches-menage.test.js` (60) : le module dont `biensConfies`, la
    migration sur PGlite avec les droits par défaut de Supabase, les deux
    endpoints (délégation, périmètre confié), et le balisage des écrans ;
  - `tests/fiches-menage-dom.test.js` (27) : le volet de l'hôte, exécuté
    dans jsdom, texte piégé compris ;
  - `tests/fiches-menage-pwa-dom.test.js` (19) : la logique de l'app de la
    prestataire, exécutée dans jsdom — affichage échappé, hors ligne,
    effacements, course des photos, stockage plein, aperçu ;
  - le champ `fiches` du planning est tenu dans
    `tests/menages-rang-et-vu.test.js` (id et nom seulement, nom vide, `null`
    sur panne).

### Migration

- `migrations/2026-12-22-menage-fiches.sql`, puis le contrôle
  `2026-12-22-controle-menage-fiches.sql`, qui attend 8 lignes à `ok`. La
migration retire elle-même l'ancienne table des photos (`menage_fiche_photos`,
qui n'a existé que sur staging) et sa fonction : sur staging, il n'y a rien
d'autre à coller ; ses fichiers restent orphelins dans le bucket privé de
staging.
- **À coller avant de déployer le code**, sur staging comme en production :
  sans les tables, le volet répond « La fiche n'a pas pu être lue ».
- Le script crée le bucket privé.
