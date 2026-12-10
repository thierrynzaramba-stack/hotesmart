# Événements YieldFlow — vacances scolaires et jours fériés

Spec : `docs/specs/spec-yieldflow-v1.md` §5 (étape 2, lot 2.3).
Modules : `lib/yield/zones-scolaires.js`, `lib/yield/jours-feries.js`.
Import : `scripts/importer-vacances-scolaires.js`.

## 1. Deux sources, deux traitements opposés — et c'est raisonné

| donnée | traitement | pourquoi |
|---|---|---|
| **vacances scolaires** | importées et **cachées** en base | c'est une **décision administrative** : elle ne se calcule pas, il faut la lire quelque part |
| **jours fériés** | **calculés**, aucune table | ils se **déduisent** : huit dates fixes, trois mobiles dérivées de Pâques par une formule inchangée depuis 1582 |

Importer les jours fériés créerait une dépendance réseau, une table à rafraîchir
et une fenêtre d'années limitée — pour une donnée qu'une vingtaine de lignes
rendent exacte à l'infini.

Inversement, interroger `data.education.gouv.fr` à chaque calcul rendrait le
moteur dépendant d'un tiers pour une donnée publiée **des années à l'avance** et
qui ne bouge pratiquement jamais. D'où le cache, conforme à la règle
d'architecture : provider → cœur → apps.

## 2. Les trois zones, pas seulement celle du bien

Un logement toulousain (zone C) accueille des Parisiens (zone C) mais aussi des
Lyonnais (zone A) et des Lillois (zone B). **La demande dépend des vacances de
toutes les zones**, pas de celle du bien. C'est même l'intérêt du signal :
savoir quelle zone remplit quel bien.

`properties.zone_scolaire` situe le bien — elle ne limite pas le moteur.

## 3. Deux pièges de dates, mesurés sur les données réelles

**Le décalage UTC varie avec l'heure d'été.** La source sert des instants :

```
Vacances de la Toussaint 2025 : 2025-10-17T22:00:00+00:00   (UTC+2)
Vacances de Noël 2025         : 2025-12-19T23:00:00+00:00   (UTC+1)
```

Les deux valent **minuit à Paris** — le 18 octobre et le 20 décembre. Un
`slice(0, 10)` aurait rendu le 17 et le 19 : toutes les dates décalées d'un
jour, et **pas toujours du même côté** selon la saison. La conversion passe par
`Intl` en `Europe/Paris`, qui connaît les règles de changement d'heure.

**`end_date` est le jour de la RENTRÉE, pas le dernier jour de vacances.** La
Toussaint 2025 finit à `2025-11-02T23:00Z`, soit le 3 novembre à Paris — or la
rentrée a bien eu lieu le 3. Le dernier jour de vacances est le 2. Stocker le 3
aurait ajouté un jour de vacances à chaque période, **tous les ans**.

Exception : les marqueurs ponctuels (« Début des Vacances d'Été ») ont
`start === end`. Les reculer d'un jour rendrait une période inversée, que la
contrainte `CHECK` refuserait.

## 4. Les doublons de la source, et le filtre `population`

La source rend **une ligne par académie** : les cinq académies de la zone C
partagent leurs dates, d'où 340 lignes brutes pour 59 périodes réelles. La
déduplication porte sur `(nom, date_debut)` — **la même clé que l'index unique
de la table**, pour que le script et la base soient d'accord sur ce qu'est un
doublon.

Elle rend aussi une ligne par `population` : les **enseignants** rentrent un jour
plus tôt. Garder leurs lignes ferait deux périodes concurrentes pour les mêmes
vacances. Seules `Élèves` et `-` sont retenues.

Une divergence de dates entre académies d'une même zone est **signalée**, jamais
résolue en silence par « la première lue ».

## 5. La zone se lit sur le code postal, pas sur la ville

Mesure du 12 septembre 2026 : un bien porte `city = 'comomiers'` (faute de
frappe) avec `zip_code = '31770'`. Chercher par nom de ville aurait rendu
« inconnu » sur un bien parfaitement localisé. Le code postal vient du provider,
pas d'une saisie libre.

La **Corse** (2A/2B) et les **DOM** ont leurs propres calendriers : la table les
exclut volontairement et rend `null` plutôt qu'une zone devinée. Un test
d'intégrité verrouille la couverture 01-95 hors Corse, sans doublon — il a déjà
trouvé une coquille (`'film'` au lieu d'un numéro de département).

## 6. OpenAgenda : écarté de la V1, sur mesure

**Décision de Thierry, 12 septembre 2026.** Le sondage de la source
(OpenDataSoft, `GET`) :

| département | total | à venir |
|---|---|---|
| Haute-Garonne | 57 897 | 1 684 |
| Hautes-Pyrénées | 3 259 | 212 |

Échantillon des huit premiers à venir près des biens : *Atelier Dessiner au
musée*, *P'tits Artistes 6-12 ans*, *Club des lecteurs*, *Un métier à graver*,
*Visite Cité de l'Espace*.

**Aucun ne déplace quelqu'un qui réserve un logement.** OpenAgenda est un agenda
culturel local — réunions d'information, ateliers, permanences — où le signal
utile au yield (festival, congrès, match qui remplit une ville) est noyé. Et le
dataset ne porte **aucun champ de fréquentation attendue** permettant de l'en
distinguer.

Importer ~1 900 lignes dont aucune n'est garantie exploitable remplirait le cœur
sans rien apporter. **On y reviendra quand l'étape 3 aura montré des écarts
inexpliqués que les vacances ne couvrent pas** — quand le besoin sera démontré
par les chiffres, pas supposé.

## 7. Portée assumée des jours fériés

France **métropolitaine**. L'Alsace-Moselle (Vendredi saint, 26 décembre) et les
DOM (abolition de l'esclavage, dates variables) ont des jours supplémentaires :
non couverts, et c'est dit plutôt que deviné.

## 8. Dates commerciales : le repli et la priorité (V2.0.6, 23 septembre 2026)

Réveillon du Nouvel An, réveillon de Noël et Saint-Valentin sont **calculés**
(`lib/yield/dates-commerciales.js`), actifs par défaut, désactivables par bien.

- **Priorité** : férié > **date commerciale principale** > pont > événement de
  l'hôte > vacances > week-end prolongé > hors vacances. La date commerciale ne
  passe avant le pont que pour sa date elle-même, jamais pour le samedi rattaché.
- **Sans historique** (le cas normal : une nuit par an, il en faut 8), la nuit
  garde le niveau qu'elle aurait **sans** la date — vacances de Noël, vacances
  d'hiver — et non celui d'un jour ordinaire. Détail et mesures :
  `suggestion-yield.md` §3 bis.

## 9. Les événements déclarés : le retour seul, les dates, l'interrupteur (sous-lot 4d, étape 2, 7 décembre 2026)

Spec : `docs/specs/spec-yf-ecran-evenements.md` §19.9. Writer unique :
`lib/yield/evenements.js` ; tâche du cron : `lib/yield/retour-evenements.js`.

- **Une date fixe revient seule** (décisions de Thierry du 2 et du 7 décembre
  2026). Pour la date fixe, rien n'est deviné : mêmes jours l'année d'après,
  durée gardée, 29 février reporté à l'année qui en a un. (La **date variable**
  revient seule aussi depuis l'étape 3, sur une période probable **marquée** :
  §10.)
- **Quand** : dès que l'édition commence au plus tard **le même jour un an plus
  tard** — douze mois de calendrier, la borne de la page. 365 jours laissaient
  dehors, en année bissextile, l'édition du jour anniversaire.
- **La dernière édition décide.** Une édition fixée par l'hôte pour l'an
  prochain devient la dernière : on vise l'année d'après. Les années révolues se
  sautent ; une édition dont des nuits sont encore à venir revient.
- **À la création** d'un événement à date fixe, et au rallumage de
  l'interrupteur, l'édition suivante revient tout de suite si elle tombe dans
  les 12 mois ; sinon, le cron la crée le jour où elle y entre.
- **`reconduit_auto`** marque une édition créée seule. La **chaîne** d'éditions
  revenues seules qui suit l'édition modifiée la suit (décision 9), jusqu'à la
  première édition de l'hôte et jamais une édition commencée ; dès que l'hôte
  touche les dates d'une édition, elle devient la sienne et ne suit plus.
- **L'interrupteur vaut pour l'événement**, posé sur toutes ses éditions. Couper
  **retire après confirmation** les éditions revenues seules et **pas
  commencées**, celle qu'on règle comprise (décision 8) ; changer de sorte
  retire celles de l'autre sorte (§10). Une édition en cours n'est jamais retirée.
- **Supprimer une édition à venir d'une date fixe arrête le retour**
  (décision 10) : sans cela, le cron la recréait le lendemain. Ordre d'écriture : la récurrence d'abord, le
  retrait ensuite — l'inverse laisserait le cron recréer ce que l'hôte vient de
  retirer.
- **La colonne peut manquer** (code parti avant la migration) : les lectures du
  moteur se replient sans elle et le disent une fois — le prix de tous les biens
  ne tombe pas pour une colonne d'affichage.
- **Le cron lit la table par curseur** : une série coupée à la 1000ᵉ ligne
  verrait la mauvaise « dernière édition », et recréerait une édition existante.
  Et il **relit la série juste avant d'écrire** : un geste de l'hôte entre-temps
  n'est pas défait.
- ⚠ **POINT À OBSERVER EN PRODUCTION** (lot clos le 8 décembre 2026, accepté
  ainsi par le chef de file). L'écriture d'une édition revenue seule
  (`reconduit_auto = true`) n'a pas encore été exercée en prod : elle l'a été sur
  staging (recette en six pièces du 8 décembre) et par
  `tests/yf-evenements-etape2.test.js`. Le premier cas prod connu est « Aout
  spacial » (Cœur de vie 23, 31 juillet → 28 août 2027, date fixe) : son édition
  2028 doit être créée par le cron **le 31 juillet 2027**, ou plus tôt par tout
  événement à date fixe dont l'édition suivante entre dans les 12 mois. Ce
  jour-là : `select nom, date_debut, reconduit_auto from yield_events where
  reconduit_auto` doit rendre la ligne, et la page la marquer « revenu tout seul ».
  En prod, `cron_logs` id `retour_evenements` dit le dernier passage de la tâche
  (premier passage : 8 décembre 2026, 12:00:37Z).

## 10. Les dates variables : période probable et rappel (sous-lot 4d, étape 3, 8 décembre 2026)

Spec : `docs/specs/spec-yf-ecran-evenements.md` §19.11. Mêmes fichiers qu'au §9,
plus le rappel (`dates_evenement`, `lib/notifications/`) et l'alerte
d'Aujourd'hui (`api/ecran/aujourdhui.js`, bloc `dates_a_preciser`).

- **Le mot de Thierry** : « on va mettre le tarif haut sur plusieurs dates en
  attendant d'avoir la date précise et de descendre les prix ». Une date
  variable qui « revient chaque année » revient donc **seule**, sur une
  **période probable** : toutes ses nuits sont des nuits de l'événement pour le
  moteur (segment de l'événement, son niveau). Le jour où l'hôte sait, il
  **resserre** (« Modifier les dates ») et les nuits qui sortent redeviennent
  ordinaires.
- **La période probable** (hypothèse annoncée, sans réponse de Thierry) : la
  **place dans le mois** de l'édition précédente (« le 2e samedi de juillet »,
  règle de l'ancienne reconduction proposée), élargie de **7 jours de chaque
  côté**. Une place absente l'année visée (5e dimanche) retombe sur les mêmes
  jours. La marge se **rabote** plutôt que de dépasser 200 jours.
- **Jamais une probable sur une probable** : la suivante se calcule depuis la
  **dernière édition aux vraies dates**. Sans cette règle, chaque année
  élargirait de deux semaines une date que personne n'a vue. Une probable **pas
  finie** attend l'hôte ; une probable **finie sans avoir été resserrée** ne
  bloque plus la série et ne sert jamais de source (review, constat B1 : un
  rappel ignoré arrêtait le retour pour toujours). Elle reste dans l'historique
  du segment, marquée.
- **Une période probable ne devient jamais une date fixe** : ni par le retour
  (`prochaineEditionFixe` l'ignore), ni par l'interrupteur — quitter la date
  variable est refusé tant qu'une période probable non retirée n'est pas finie.
- ⚠ **Point d'attention** : « Les dates sont les bonnes » garde la période
  telle quelle — l'année suivante s'élargit à partir d'ELLE. Un hôte qui
  confirme chaque année sans resserrer verrait la période grandir de deux
  semaines par an. Le geste attendu est de resserrer ; à observer.
- **Le rappel** (hypothèse annoncée) : **3 mois avant le début** de la période,
  jamais dans le passé ; l'hôte le change (« Changer la date de rappel », qui
  remet le rappel à envoyer). Une période probable a **toujours** un rappel :
  contrainte `CHECK` en base, et le writer le dit.
- **Les trois canaux** (décision 5) : notification et e-mail **une fois, à
  partir de 9 h** (marqueur `rappels_evenements` ; la tâche du retour tourne
  vers minuit, et personne n'a d'heures calmes par défaut), par
  le point d'envoi unique (`notifier`, événement **p**, groupe « Prix »,
  domaine `reglages` **en écriture**), réservé **avant** l'envoi
  (`rappel_envoye_le` posé s'il était vide) et **rendu** si personne n'a été
  joint sans que ce soit un choix ; et l'**alerte d'Aujourd'hui**, qui n'est
  pas envoyée mais **lue** dans l'état de l'événement : elle reste tant que
  `dates_probables` est vrai, que le rappel est arrivé **et que la période
  n'est pas finie** (droits `reglages` **et** `reservations`, celui de la page
  où elle mène), et s'éteint quand
  l'hôte **resserre** ou dit **« les dates sont les bonnes »** (hypothèse
  annoncée). Rien à acquitter : pas de seconde vérité à tenir à jour.
- **Les niveaux posés nuit par nuit suivent la place dans la période** : sur une
  période probable, « le 1er samedi » est celui de la période ; après le
  resserrement, celui de l'événement ; une place qui n'existe plus passe en
  « sans nuit ».
- **Le changement de sorte retire l'autre sorte** : passer à « date variable »
  retire l'édition exacte créée seule et crée la probable ; l'inverse aussi.
  **Supprimer** une édition variable non finie arrête le retour (décision 10
  étendue) : sinon le cron la recréerait le lendemain.
- **Les colonnes peuvent manquer** : les lectures se replient d'un cran
  (étape 3 → étape 2 → avant), le moteur ne tombe pas ; les rappels se taisent
  (`colonnes_absentes`).
- **Chaque rappel dû laisse une trace jusqu'au lendemain** (vécu le 10 décembre
  2026, premier rappel réel en prod : marqué parti à 9 h, l'hôte n'a reçu ni
  notification ni e-mail). La notification était partie vers le seul appareil
  abonné au compte — un téléphone qui n'était pas celui de l'hôte. Pour
  l'e-mail, rien ne permettait de savoir : le code ne retenait les erreurs d'un
  rappel parti **nulle part**, et `results.errors` (la ligne `agent-ai` de
  `cron_logs`) n'aurait de toute façon pas survécu au passage suivant. Depuis
  l'étape 4, les jours où un rappel est dû, le marqueur porte la trace :
  `select last_run, errors from cron_logs where id = 'rappels_evenements'`.
  Une ligne `bilan` (dus, envoyés, incomplets, rendus, perdus, archivés,
  `budget_atteint`, `tronque` au-delà de 50 lignes), puis une ligne par rappel
  (`parti`, `incomplet`, `rendu`, `perdu`, `archive`, `reservation_impossible`)
  avec les comptes par canal et les codes d'erreur — jamais une adresse ni un
  texte. ⚠ **Le compte par canal est ce qui parle** : `emails: 0` sans erreur =
  l'e-mail n'a pas été tenté (canal décoché, pas d'adresse) ; `emails: 1` =
  Brevo l'a accepté, chercher en aval. Un passage qui tombe après avoir pris le
  jour écrit `echec`. Vidé au passage du lendemain. Deux passages simultanés :
  la dernière écriture gagne (accepté, rare).
- **Le texte du rappel dit l'année** dès que la période n'est pas dans l'année
  en cours (décision de Thierry, 10 décembre 2026) : « du 20/11/2027 au
  21/11/2027 », jamais « du 20/11 au 21/11 » pour un événement d'un an plus
  tard. `periodeDatee` (`lib/notifications/textes.js`), le jour de Paris passé
  par le cron (`donnees.aujourdhui`).

## 11. Une seule porte : la page des événements (sous-lot 4d, étape 4, 9 décembre 2026)

Spec : `docs/specs/spec-yf-ecran-evenements.md` §19.13.

- **La liste ne dépend pas du calcul.** Vacances, fériés, dates commerciales,
  événements déclarés et réglages de l'hôte se lisent par
  `lireLesEvenementsDuBien` (`lib/yield/contexte-du-bien.js`), la lecture que
  `preparerContexte` fait aussi, **sur les mêmes bornes** (`bornesDuContexte`) :
  un événement fini avant le 1er du mois rayonne encore dans la fenêtre, et
  ses réglages avec. Quand la grille, le calendrier ou les
  réservations tombent, `GET /api/ecran/evenements` rend la liste par
  `assemblerSansCalcul` : même forme, aucun niveau ni prix, chaque nuit avec le
  motif `calcul_impossible`, et `calcul_indisponible` pour la page. Dette 138
  soldée.
- **Une réponse sans calcul ne se met pas en cache** et efface ce qui l'était :
  la visite suivante relit au lieu de repeindre la panne. Elle n'a pas
  d'heure de calcul (`calcule_a` absent) : rien n'a été calculé.
- **L'ancienne fenêtre est retirée.** « Quand vos prix bougent » sur la
  Prédiction de prix est un lien vers `/apps/yield/evenements`, avec le
  logement choisi ; `?evenements=1` y redirige. Son module
  `shared/yield-niveau-periode.js` est retiré avec elle.
- **« Se comporte comme » n'existe plus nulle part** : l'ancienne fenêtre était
  son dernier endroit (dette 170).
- **`GET /api/yield-evenements` reste** pour la colonne « Prix de départ »
  (son `calendrier`). Les champs que seule la fenêtre lisait y sont encore
  servis.
