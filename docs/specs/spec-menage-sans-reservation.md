# Spec — Ménage sans réservation (contrôle, supplémentaire, contrôle qualité)

Lot du fil ménages, branche `menage-sans-reservation`, partie de
`logement-heures` (`62a5e8af276e6352d43f97b7d109e0e02ad28cc9`), premier commit
= merge de `main` (`dfa0a4cab5b1c8851cbc755eda2db023c1b2a8f6`) :
`50d5ff9aea2f9ca55f184d7dd1035c2726e4fa46`. Mesures faites sur cet arbre, le
3 décembre 2026.

⚠ **Ce lot touche l'ENVOI AU VOYAGEUR** (le code d'arrivée, §3.9) : une review
de plus, limitée au diff des correctifs (exception du 27 octobre 2026), et
Thierry présent juste après le merge (règle 5).

## 1. Décisions de Thierry

30 novembre et 1er décembre 2026 :
- L'hôte peut ajouter un ménage **sans réservation** : ménage de contrôle,
  ménage supplémentaire, ménage avec contrôle qualité.
- **Où** : page Ménages seule. Rien sur la page Calendrier.
- **Qui** : l'hôte choisit la personne à la création, comme avec « Assigner ».
  La personne est **obligatoire** : pas de « Personne ». Le moteur n'intervient
  pas.
- **Quoi** : une étiquette (Contrôle · Supplémentaire · Contrôle qualité) et une
  consigne libre, visibles par la prestataire.
- **Quand** : un jour, sans heure (la consigne peut en préciser une).
- **Contrôle qualité** (1er décembre, 00:03) : s'il est prévu entre le départ
  précédent et l'arrivée, le code d'accès n'est envoyé qu'une fois **les deux**
  faits — le ménage de départ ET le contrôle qualité. « Contrôle » et
  « Supplémentaire » ne retiennent rien.

## 2. Ce que le code fait aujourd'hui (mesuré)

- `menages.booking_id` est `text not null`. L'identité d'un ménage est
  `(user_id, property_id, booking_id, departure_date)` : c'est aussi celle de
  `menage_done`, de `menage_comments` et de la file hors ligne de la PWA.
- **Page Ménages (hôte)** : elle lit `/api/garde`, qui lit la table `menages`
  **directement**, sans passer par les réservations. Un ménage sans réservation
  y apparaîtrait déjà, mais sans son étiquette.
- **PWA prestataire** : `api/menages-public.js` part des réservations
  (`bookings_snapshot`), puis ne garde que celles qui ont un ménage à elle.
  L'écran (`apps/menages/public.html`, `enrichirMenage`) fabrique chaque ménage
  **à partir d'une réservation**. Un ménage sans réservation y serait
  **invisible**.
- **Le writer annule tout ménage dont la réservation n'est pas vivante**
  (`lib/cleaning/sync-menages-entite.js`, `synchroniserMenages`, `aAnnuler`).
  Un ménage sans réservation serait donc annulé au premier passage du cron.
- **Les autres chemins du moteur ne l'atteindraient pas, mais par effet de
  bord seulement** : `expirerPropositions`, `rattraperBascule`,
  `elargirToursEnCours` lisent des tours (`proposee_a`, `offered_to`) ;
  `poserNouveauxTours` et `rattraperMenagesSansPersonne` exigent
  `assigned_by` automatique ; `menagesAReprendre` lit les tours. Un ménage de
  l'hôte n'a ni tour ni `assigned_by = 'auto'` — tant qu'aucun geste ne lui en
  donne un.
- **La consigne existe déjà** : la note du ménage (`menage_comments`, writer
  `ecrireNote` dans `api/menages.js`, domaine `menages: write`) est visible de
  la prestataire, part dans son fil d'actualités, et alimente l'alerte
  « Pas vu ».
- **« Fait »** : `lib/cleaning/menage-fait.js`, `marquerFait`. Avec
  `majStatut: true` (la PWA), il appelle `markReady`, qui écrit
  `property_status.status = 'ready'`, `current_booking_id = null` et
  `last_menage_at = maintenant`. `defaireFait` recale `last_menage_at` sur le
  dernier `menage_done` du bien, **tous ménages confondus**.
- **Garde du code d'arrivée** (`lib/cron-arrival-code.js`, `etatMenage`) :
  elle compare `property_status.last_menage_at` au départ précédent. Elle rend
  `'fait' | 'a_faire' | 'premier_sejour' | 'sans_suivi' | 'inconnu'` ;
  `isMenageValidated` laisse partir le code sur les trois premiers « rien ne
  bloque ». Elle est aussi lue par `api/messages.js` (état d'une arrivée) et
  `api/ecran/aujourdhui.js` (`LECTURES_ETAT_MENAGE = 4`, un majorant).
- **Conséquence mesurée** : une prestataire qui marque fait un ménage
  « Supplémentaire » le jour d'un départ, avant le ménage de départ, écrirait
  `last_menage_at` après ce départ — **le code partirait sans que le ménage de
  départ soit fait**. Et un « Supplémentaire » fait pendant un long séjour
  écrirait « logement prêt » sur un logement occupé.

## 3. Règles

3.1 **Un ménage sans réservation est une décision de l'hôte, pas une donnée
provider.** Seul l'hôte le crée, le modifie ou le supprime.

3.2 **Identité.** `booking_id` synthétique `hote-<uuid>`, qui ne peut coïncider
avec aucune référence provider (Beds24 : numérique ; Channex : UUID nu).
L'identité à quatre champs, `menage_done`, `menage_comments` et la file hors
ligne restent inchangés.

3.3 **Origine : un seul signal, le préfixe.** Un seul module la lit :
`lib/cleaning/menage-hote.js`, `estMenageDeLHote(m)`. Pas de colonne
`origine` (écart au brouillon du 1er décembre, et c'est voulu) : deux signaux
peuvent diverger, et une colonne neuve lue par le writer du cron le ferait
tomber en 42703 entre le push et la migration — la panne déjà vécue avec
`vu_le`. La base tient la cohérence : colonne `type` (`'controle' |
'supplementaire' | 'controle_qualite'`), et une contrainte
`(type is not null) = (booking_id like 'hote-%')`.

3.4 **La consigne est la note du ménage** (`menage_comments`), écrite à la
création par le même writer que la note de la fiche. Pas de colonne
`consigne` : la note est déjà vue par la prestataire, déjà modifiable depuis la
fiche, déjà suivie par « Pas vu ».

3.5 **Le moteur ne touche jamais un ménage de l'hôte** : ni annulation, ni
résurrection, ni réassignation, ni proposition, ni élargissement de tour, ni
expiration, ni rattrapage. Une garde explicite par chemin, même là où l'effet
de bord protège aujourd'hui (§2), et un test par garde : `synchroniserMenages`,
`expirerPropositions`, `rattraperBascule`, `poserNouveauxTours`,
`elargirToursEnCours`, `rattraperMenagesSansPersonne`, `menagesAReprendre`.

3.6 **Création** (page Ménages) : bien, jour, personne, étiquette, consigne
(facultative).
- Garde : la même qu'« Assigner », `prestataires: write` (le geste attribue
  une personne), bien dans le périmètre.
- La personne doit être une prestataire **active**, avec un lien, et dont le
  lien **couvre ce bien** — sinon elle ne le verrait pas sur sa page (la PWA ne
  lit que les biens de son lien). Refus 400 nommé.
- Pas de ménage dans le passé : jour ≥ aujourd'hui à Paris.
- Le ménage naît `accepted`, `assigned_by = 'manual'`, porté par elle, avec
  `accepted_at` — exactement l'état écrit par « Assigner ».
- **La consigne garde le droit de la note** : `menages: write`, comme
  `ecrireNote`. Sans lui, une création avec consigne est refusée (403) avant
  toute écriture ; l'écran ne propose alors pas le champ (review 1, constat 11).
- **Idempotente** : le formulaire tire une clé (UUID) à son ouverture et la
  renvoie à chaque essai ; elle fait l'identité (`hote-<clé>`). Le serveur la
  relit avant d'écrire, tous biens et jours confondus : déjà là sur le même
  bien et le même jour, il rend la ligne en base (`deja: true`), rejoue la
  consigne, ne renvoie pas de SMS et le dit ; ailleurs, 409. Une clé n'identifie
  qu'un ménage dans le compte (reviews 1 et 2).
- Elle est prévenue comme pour « Assigner » (`notifierAssignation`), avec
  l'étiquette dans le texte.
- Journal : `menage_assignment_log`, `event = 'manual_assign'`,
  `actor = 'host'`.

3.7 **Modifier / supprimer** : l'hôte seul, depuis la fiche du ménage, qui ne
montre pas les quatre gestes d'assignation (Proposer, Assigner, Retirer la
proposition, Personne) pour un ménage de l'hôte.
- Changer la personne, l'étiquette ou le jour. La personne obéit à §3.6.
- Changer de personne prévient celle qui le perd et celle qui le reçoit
  (`perdants`, PWA lot 3). La validation « Vu » tombe d'elle-même (elle ne vaut
  que pour qui l'a posée).
- Changer de jour déplace la note avec lui, remet « Vu » et ses deux relances
  à zéro, et prévient la porteuse. **Refusé si le ménage est déjà fait** (409) :
  sa ligne `menage_done` porte l'ancien jour. Une nouvelle personne repart
  aussi avec ses relances à zéro (review 1, constat 4).
- Un ménage sans porteuse se modifie sans réattribution implicite : la liste
  des personnes n'en présélectionne aucune (review 1, constat 6).
- Supprimer = `status = 'cancelled'`. La porteuse est prévenue s'il était à
  venir.
- Les gestes d'assignation de `reassigner` sont **refusés côté serveur** sur un
  ménage de l'hôte (409) : le masquage de la fiche ne suffit jamais.

3.8 **Côté prestataire** : le ménage apparaît sur sa page avec son étiquette à
la place du nom du voyageur, et la consigne ; ni arrivée, ni voyageurs. Elle le
marque fait, peut le voir (« Vu »), et peut s'en retirer comme d'un ménage de
départ (mêmes délais). Rien à accepter : l'hôte l'a attribué.
- **Retiré par elle, il n'est pas « à prendre » pour ses collègues** : il
  revient à l'hôte, qui a choisi la personne (décision du 30 novembre), et qui
  est prévenu comme pour tout retrait.
- **Côté serveur aussi** (review 1, constats 2 et 8) : `prendreMenage` le
  refuse (403), et « fait » / « défait » n'est permis qu'à SA porteuse — ni à
  une collègue quand personne ne le porte, ni sur le périmètre du lien quand la
  ligne n'existe plus (déplacé ou supprimé), ni sur un ménage supprimé. Sans
  cela, une collègue pouvait marquer fait un contrôle qualité et libérer le
  code d'arrivée.
- **Jamais « obsolète »** sur sa page : la règle « un voyageur suivant est
  arrivé » grisait « Marquer fait » sur un contrôle qualité fait le jour de
  l'arrivée (review 1, constat 1).

3.9 **Le code d'arrivée.**
- **« Fait » sur un ménage de l'hôte n'écrit jamais `property_status`** :
  ni `last_menage_at`, ni « logement prêt ». Et `defaireFait` ne recale
  `last_menage_at` que sur des ménages de réservation. Sans cela, un
  « Supplémentaire » ferait partir le code (§2).
- **Contrôle qualité** : si un ménage de l'hôte de type `controle_qualite`, non
  annulé, est prévu sur le bien entre le départ précédent et l'arrivée, bornes
  comprises, `etatMenage` exige qu'il soit fait (`menage_done`, par identité),
  **en plus** de la règle actuelle sur le ménage de départ, qui ne change pas.
  Plusieurs contrôles dans la fenêtre : tous.
- État rendu : `'a_faire'` si le ménage de départ manque (c'est le premier à
  faire), sinon `'controle_a_faire'` si un contrôle qualité manque.
  `isMenageValidated` le traite comme bloquant. Un contrôle qualité prévu
  retient le code **même sur un bien `sans_suivi`** : la garde peut retenir
  plus qu'aujourd'hui, jamais moins.
- Sans départ précédent (`premier_sejour`), pas de fenêtre : rien ne change.
- Une lecture tombée rend `'inconnu'`, qui retient le code, comme aujourd'hui —
  y compris celle des séjours précédents, dont l'erreur était avalée et se
  lisait « premier séjour » (défaut antérieur au lot, review 1, constat 3).
- « Contrôle » et « Supplémentaire » ne retiennent rien.

3.10 **Messages** : une arrivée dont le code attend un contrôle qualité le dit
(« contrôle qualité à faire »), dans le fil de la conversation — la liste ne
porte que des pastilles positives (règle de l'ancienne page).

3.10 bis **Bien archivé** : un ménage de l'hôte à venir garde le bien au
planning de l'hôte, comme un départ — la même règle que la page de la
prestataire (review 1, constat 7).

3.11 **Ce qui ne change pas** : « À traiter » signale un ménage de l'hôte
« Non terminé » comme les autres. Aucun avis voyageur ne s'y rattache (aucune
réservation). Il compte dans les ménages faits de la prestataire. Un voyageur
présent ce jour-là ne bloque rien (un ménage supplémentaire pendant un long
séjour est un cas prévu).

## 4. Migration

`migrations/2026-12-03-menages-sans-reservation.sql` :
- `alter table menages add column if not exists type text` ;
- contrainte : `type is null or type in ('controle', 'supplementaire',
  'controle_qualite')` ;
- contrainte : `(type is not null) = (booking_id like 'hote-%')`.

Aucune donnée existante à reprendre : toutes les lignes ont `type` nul et une
référence provider. Le code tolère la colonne absente (lectures en repli
`colonneAbsente`) : sans elle, la création est refusée en 503 et rien d'autre
ne change.

## 5. Inventaire (page Ménages et PWA)

| élément | ménage de réservation | ménage de l'hôte | raison |
|---|---|---|---|
| bouton « Ajouter un ménage » | — | nouveau, page Ménages | décision du 30 novembre |
| nom du voyageur, arrivée, voyageurs | conservés | absents | aucune réservation |
| étiquette | — | à la place du voyageur | décision du 30 novembre |
| note / consigne | conservée | la consigne, même champ | §3.4 |
| Proposer, Assigner, Retirer la proposition, Personne | conservés | remplacés par Modifier, Supprimer | §3.7 |
| Vu, fait, se retirer | conservés | conservés | §3.8 |
| « à prendre » pour les collègues | conservé | absent | §3.8 |
| « Pas vu », « Non terminé » | conservés | conservés | §3.11 |

## 6. Performance (le lot touche le front)

1. **Un écran = un endpoint** : aucun appel nouveau au chargement. La page
   Ménages lit `/api/garde`, qui sert l'étiquette dans sa lecture existante des
   ménages (une colonne de plus). La création et la modification sont des POST
   sur geste.
2. **Donnée non urgente** : sans objet, tout est temps réel.
3. **Cache navigateur** : sans objet (rien de nouveau n'est mis en cache).
4. **`private, no-store` avant le premier refus** : `verifierSession` le pose
   déjà pour tout ce qui passe par elle ; `api/menages.js` le pose aussi avant
   son 405 de méthode (`posterEnTetesPrives`) — vérifié par test.
5. **Statiques versionnés** : les dictionnaires `shared/i18n/*.json` le sont
   déjà, par empreinte, via `/api/i18n` (cache d'un an, `immutable`).
   `shared/ui.css` et `shared/menages-a-traiter.js` sont chargés sans `?v=`,
   comme le reste de la page — état existant, que ce lot ne change pas : il
   n'ajoute aucun cache long.
6. **Lecture tronquée** : aucune lecture nouvelle sans borne. Côté PWA, les
   ménages de l'hôte sont déjà dans la lecture de ses ménages (fenêtre de
   dates). Côté garde du code : une lecture des contrôles qualité bornée par la
   fenêtre départ → arrivée d'un bien, puis `menage_done` sur ces identités.
7. **Budget** : `LECTURES_ETAT_MENAGE` passe de 4 à 6 (majorant), et le test
   de comptage de l'accueil le suit.
8. **Mesure avant / après** (appels, requêtes, octets) : §9.

## 7. Mobile

Une seule page Ménages pour l'ordinateur et le téléphone : la fenêtre de
création tient sur un écran de téléphone. La PWA prestataire est déjà mobile.

## 8. Fichiers

`migrations/2026-12-03-menages-sans-reservation.sql` et son contrôle,
`lib/cleaning/menage-hote.js` (nouveau), `lib/cleaning/sync-menages-entite.js`,
`lib/cleaning/apres-changement-regles.js`, `lib/cleaning/menage-fait.js`,
`lib/cleaning/notifier-prestataire.js`, `lib/cron-arrival-code.js`,
`api/menages.js`, `api/menages-public.js`, `api/garde.js`,
`api/ecran/aujourdhui.js`, `pages/menages.html`, `pages/messages.html`,
`apps/menages/public.html`, `shared/menages-a-traiter.js`, `shared/ui.css`,
`shared/i18n` (fr, en, es), `pages/guide.html`, `docs/kb/menage.md`,
`docs/kb/codes-acces.md`, tests. (`api/messages.js` ne change pas : il rend
déjà l'état d'`etatMenage` tel quel.)

⚠ `lib/cron-arrival-code.js` est aussi modifié par `fix-envoi-trop-de-requetes`
(pas encore dans `main`). Celui des deux qui passe en second fusionne l'autre.

## 9. Mesures

**Avant — page Ménages, staging (`origin/staging`), compte de Thierry,
3 décembre 2026, mesuré dans le navigateur (`performance`)** :
- appels : **3** à `/api` (`/api/membres`, `/api/garde` deux fois : la bulle
  « À traiter » et le planning) ; 46 ressources au total ;
- octets transférés : **174 104** pour la page entière ; corps de
  `/api/garde` : 37 720 et 75 071 octets décodés (2 047 et 2 672 compressés).
- requêtes Supabase par appel : mesurées par le double de test qui compte les
  `from(...)`, sur l'arbre de base (`git archive` de `50d5ff9a`) et sur la
  tête, dans le même test.

**Avant — PWA prestataire** : la mesure dans le navigateur exige le lien
d'une prestataire, qui ne s'affiche pas. Mesurée par le double de test :
requêtes du GET et taille de sa réponse, base contre tête.

**Après** : mêmes mesures, même compte, en recette ; attendu : appels
inchangés (3), requêtes inchangées pour `/api/garde` et le GET de la PWA,
+2 au plus par arrivée pour la garde du code (§6.7).
