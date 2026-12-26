# Spec — Fiches ménage, contrôle photo et nettoyages périodiques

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
| D3 | Contrôle photo : quand | L'hôte choisit, par logement : **systématique** (à chaque ménage) ou **aléatoire**. |
| D4 | Contrôle photo : le geste | **Le contrôle devient une étape du « Fait »**. Quand un contrôle est demandé, toucher « Fait » ouvre l'étape photos, et le ménage n'est fait qu'une fois les photos prises. |
| D5 | Aléatoire : réglage | **Un pourcentage** (ex. 25 % des ménages). |
| D6 | Nettoyages périodiques | **Tous les X** (jours, semaines ou mois), au choix de l'hôte : **soit dans un ménage**, soit en **ménage dédié**. |
| D7 | Ménage dédié : qui | **L'hôte choisit la personne**, fixée dans la règle, comme pour un ménage sans réservation aujourd'hui. |
| D8 | Conservation des photos de contrôle | **6 mois**, puis effacées automatiquement. |
| D9 | Prévenir l'hôte d'un contrôle fait | **L'hôte choisit dans ses notifications** : un événement « Contrôle photo fait » rejoint le tableau « Quand vous prévenir » de Réglages → Notifications. |
| D10 | Ménages sans réservation | **Fiche et contrôle photo comme un ménage de départ**, tirage aléatoire compris. |
| D11 | Tâche périodique non cochée au « Fait » | **Pas bloquante** : le ménage est validé, la tâche est notée « pas faite », l'hôte le voit, et elle revient au ménage suivant. |
| D13 | Une suite d'étapes (23 décembre 2026, en recette, avant la mise en production) | **Les quatre blocs, Accès compris, = un texte d'introduction PUIS une suite d'ÉTAPES**, dans l'ordre où elles se font. Une étape = **le texte de l'action** (obligatoire) et **une photo facultative** (Thierry : « une photo avec légende, un texte pour décrire une action, et un autre bloc photo texte »). Les étapes se modifient, se réordonnent et se suppriment. Défauts posés par Claude, à confirmer en recette : **12 étapes** au plus par bloc, **500 caractères** par étape. Remplace la galerie de 8 photos légendées de D1. |
| D12 | Organisation | **Les informations sont organisées en BLOCS, et chaque bloc se configure** (Thierry, 22 décembre 2026, après la maquette V1 : « on organise les informations par bloc comme ça on peut configurer chaque bloc ; on y paramétrera des contrôles photo par exemple »). Les quatre rubriques sont ces blocs. Le contrôle photo se règle **dans** le bloc, pas à part. |

## 2. Découpage en trois lots

Chaque lot est livrable seul, dans cet ordre :

1. **Lot 1 — La fiche ménage du logement.** L'hôte la remplit ; la
   prestataire la lit dans son app.
2. **Lot 2 — Le contrôle photo.** Il comprend les points de vue, le mode
   systématique ou aléatoire, l'étape photos du « Fait » et les photos chez
   l'hôte.
3. **Lot 3 — Les nettoyages périodiques.** Il couvre les règles « tous les X »,
   la tâche ajoutée à un ménage et le ménage dédié.

Le lot 2 et le lot 3 ajoutent chacun une étape au « Fait ». Ils partagent donc
le même déroulé d'étapes, posé au lot 2 et étendu au lot 3.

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

## 4. Lot 2 — Le contrôle photo

### 4.1 Réglages de l'hôte, BLOC PAR BLOC (D12)

Chaque bloc de la fiche a deux volets : **« Consignes et photos »** (le lot 1)
et **« Contrôle photo »**. Le contrôle se règle donc par bloc et par logement.
Par exemple, Mise en place est contrôlée au hasard sur 25 % des ménages,
Déroulé du ménage à chaque ménage, et Accès jamais.

- **Quand** : Jamais · À chaque ménage · Au hasard (D3).
- **Pourcentage**, pour « au hasard » seulement : de 5 % à 95 %, par pas de
  5 (D5).
- **Points de vue** : une liste ordonnée, de 1 à 12 points par bloc. Chaque
  point a :
  - un libellé (« Salle de bain depuis la porte ») ;
  - une **photo modèle** facultative, prise par l'hôte. La prestataire voit
    ainsi le cadrage attendu.

### 4.2 Le tirage aléatoire

- Il est fait **une seule fois par ménage et par bloc**, par le serveur, **le jour du
  ménage**, au premier passage sur ce ménage. Ce passage est le premier « Fait »
  ou la première lecture du jour par la prestataire. Le résultat est enregistré
  et ne se rejoue pas.
- **La prestataire ne le connaît pas avant d'avoir touché « Fait »**. Sinon le
  contrôle ne contrôle plus rien.
- **Il vaut pour tous les ménages du logement**, ménages sans réservation
  compris (D10).
- Le tirage enregistre le pourcentage en vigueur. Si l'hôte change le réglage
  ensuite, un tirage déjà fait ne bouge pas.

### 4.3 L'étape photos du « Fait » (D4)

Quand un contrôle est demandé sur ce ménage, toucher « Fait » ouvre l'étape
**« Photos de contrôle »**. Les points de vue y sont regroupés par bloc, et
seuls les blocs demandés ce jour-là y figurent :

- Chaque point de vue s'affiche avec son libellé et sa photo modèle. Un bouton
  ouvre l'appareil photo du téléphone ; la galerie n'est pas proposée.
- Une photo prise peut être reprise tant que le ménage n'est pas validé.
- **« Valider le ménage » reste gris tant qu'il manque une photo.** Une fois la
  dernière photo prise, le ménage est fait. Le « Fait » d'aujourd'hui ne change
  pas : c'est le même writer (`marquerFait`), appelé après les photos.

Sans contrôle demandé, « Fait » marche comme aujourd'hui, en un toucher.

**Sans réseau** (logement en montagne, cave). Les photos restent sur le
téléphone et partent dès que le réseau revient. Le « Fait » attend dans la
file d'attente de l'app, qui existe déjà, et ne part qu'après les photos.
L'écran dit « En attente d'envoi ».

### 4.4 Ce que voit l'hôte

Sur la **fiche du ménage** (`/menages`), une section **« Contrôle photo »** :

- les photos, chacune à côté de son modèle ;
- l'heure de la prise.

Sur le planning, une petite marque signale un ménage contrôlé. Elle reprend
la forme de l'encoche « Vu ».

**Prévenir l'hôte (D9).** L'événement **« Contrôle photo fait »** entre dans
le tableau « Quand vous prévenir » (Réglages → Notifications). Il suit les
règles du tableau : canaux au choix, heures calmes, droits. Ce n'est pas une
urgence.
Proposé par défaut : **notification seule**, sans e-mail ni SMS. C'est une
information à consulter, pas une intervention.

**Conservation (D8).** Les photos de contrôle sont effacées **6 mois** après
leur prise, par le cron quotidien. Les lignes de `controle_photos` restent,
marquées effacées, pour que la fiche du ménage dise « photos effacées après
6 mois » plutôt que rien.
Les **photos modèles** de l'hôte ne sont pas concernées : elles vivent tant que
le point de vue existe.

### 4.5 Données (lot 2)

| Table | Rôle |
|---|---|
| `controle_reglages` | Une ligne par logement ET par bloc (`rubrique`) : `mode` (`aucun` · `systematique` · `aleatoire`) et `pourcentage`. |
| `controle_points` | Les points de vue d'un bloc : `rubrique`, `libelle`, `photo_modele_chemin`, `ordre`, `actif`. |
| `controle_tirages` | Une ligne par ménage et par bloc : `menage_id`, `rubrique`, `demande` (vrai/faux), `mode` et `pourcentage` au moment du tirage, `tire_le`. |
| `controle_photos` | Une ligne par photo : `menage_id`, `point_id`, `chemin`, `prise_le`, le jeton de la prestataire qui l'a prise. |

**Photos** : bucket **privé** `menage-controles`, avec URL signées.

---

## 5. Lot 3 — Les nettoyages périodiques

### 5.1 Une règle

Par logement, l'hôte crée des règles :

- **Tâche** : un libellé (« Vitres », « Four », « Dessous du lit ») et une
  consigne facultative.
- **Fréquence** : tous les X jours, semaines ou mois (D6).
- **Mode** (D6), au choix :
  - **Dans un ménage** : la tâche s'ajoute au **premier ménage de départ**
    qui tombe à l'échéance ou après ;
  - **Ménage dédié** : un ménage sans réservation est créé à l'échéance,
    pour la personne fixée dans la règle (D7). Il porte l'étiquette
    « Périodique » et la tâche en consigne.

L'échéance part de la **dernière fois où la tâche a été faite**. À la création
de la règle, elle part de la date de création.

### 5.2 Chez la prestataire

- **Dans un ménage** : la tâche est visible **à l'avance** sur le ménage,
  comme une consigne (« À faire aussi : vitres »). Au « Fait », une étape
  **« Tâches périodiques »** demande de cocher chaque tâche.
  Une tâche non cochée ne bloque pas (D11) : le ménage est validé, la tâche
  est notée « pas faite » et revient au ménage suivant.
- **Ménage dédié** : c'est un ménage sans réservation ordinaire, déjà connu
  de l'app, avec sa tâche en consigne.

### 5.3 Chez l'hôte

- La liste des règles du logement montre, pour chaque tâche, la **dernière
  fois** et la **prochaine échéance**.
- La fiche du ménage dit quelles tâches y étaient prévues et lesquelles ont
  été cochées.

### 5.4 Données (lot 3)

| Table | Rôle |
|---|---|
| `taches_periodiques` | Les règles : `property_id`, `libelle`, `consigne`, `intervalle_n`, `intervalle_unite`, `mode`, `provider_id` (ménage dédié), `derniere_fois`, `actif`. |
| `taches_periodiques_suivi` | Une ligne par tâche et par ménage : `tache_id`, `menage_id`, `statut` (`prevue` · `faite` · `pas_faite`), `le`. |

Le rattachement d'une tâche à un ménage et la création d'un ménage dédié sont
faits par le **cron quotidien**, en un seul writer.

---

## 6. Points tranchés

Le 22 décembre 2026, Thierry a tranché tous les points ouverts (D8 à D11).
Il ne reste aucune question avant le code.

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
