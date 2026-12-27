# KB — App ménage prestataire

<!-- SOURCES (mapping inverse). ⚠️ DOC en tête de ces fichiers pointe ici. Modif = MÊME COMMIT. -->
> Sources : `apps/menages/index.html` (planning côté hôte), `apps/menages/garde.html` +
> `api/garde.js` (planning de garde, lot 3.4), `api/menages.js` (endpoint hôte :
> biens + réservations), `apps/menages/prestataires.html` (création prestataire + lien, côté hôte),
> `apps/menages/public.html` (app prestataire + PWA), `api/menages-public.js` (endpoint public :
> tâches, markDone, markUndone), `lib/cron-arrival-code.js` (conditionnement ménage → code),
> `lib/cleaning/sync-menages.js` (notifications prestataire, cf. `booking-changes.md`)

## Le ménage est une entité (lot 2.1, 3 septembre 2026)

La table **`menages`** porte le ménage. Avant, il n'existait nulle part : la PWA
le **dérivait** de `bookings_snapshot.departure`. Conception : `docs/specs/spec-prestataires-menage.md` §11.

- **Identité** : `(user_id, property_id, booking_id, departure_date)` — la même que
  `menage_done`, et celle que la file hors ligne de la PWA envoie déjà.
  ⚠️ `property_id` est du **TEXT** (`provider_property_id`), comme les tables voisines.
- **Writer unique** : `lib/cleaning/sync-menages-entite.js`, appelé à chaque cycle du cron.
  Réconciliateur (il balaye la fenêtre) et **idempotent** — deux passages sans changement
  n'écrivent rien.
- ⚠️ **Ne pas confondre avec `menage_events`**, qui reste un **journal de notifications** :
  une ligne par prestataire notifiée ET par type d'événement (168 lignes pour 151 couples
  bien/réservation). C'est pour cela que le cycle de vie n'y a **pas** été greffé.
- ⚠️ **`menages` ne dit pas si le ménage est FAIT.** `menage_done` reste la seule vérité
  là-dessus — writer = la PWA, file hors ligne qui en dépend.
- **Seul un séjour `confirmed` produit un ménage.** `blocked` (blocage propriétaire) et
  `request` n'en produisent pas : c'est la source historique des ménages fantômes.
- **Fenêtre** : départs de J−30 à J+180. Au-delà, l'historique ne change plus.
  ⚠️ La lecture est **ordonnée et plafonnée** (500 lignes, plafond **global**). Si le plafond
  mord, **aucune annulation n'a lieu ce cycle** : `vivants` serait construit sur un
  sous-ensemble, et des ménages bien vivants seraient annulés. Créer reste sûr.
- **Le statut se lit avec `isActiveStatus(snap, providerDuBien)`**, jamais par comparaison de
  texte : une ligne antérieure à l'unification du 31 août porte le statut **brut** du provider
  (Beds24 appelle `new` une réservation confirmée). La comparer à `'confirmed'` faisait passer
  un séjour vivant pour disparu — et le writer annulait son ménage pendant que le planning de
  l'hôte continuait de l'afficher. Le `provider` du bien est **obligatoire**, sinon `black`
  retombe sur `confirmed` et le ménage fantôme revient.
- **Un ménage annulé à tort est ressuscité** dès que sa réservation reparaît : sans ce chemin,
  il disparaissait de la PWA pour de bon.
- ⚠️ **Un bien inconnu de `properties` est SAUTÉ**, et ses ménages ne sont **pas** annulés.
  Sans provider, `canonicalStatus('black', undefined)` retombe sur `confirmed` : un blocage
  propriétaire redeviendrait un ménage. Et un bien qu'on ne sait pas lire n'est pas un bien
  dont les séjours ont disparu — c'est un bien sur lequel on ne se prononce pas.
- **Une désassignation manuelle reste `assigned_by='manual'`.** Remettre `null` rendait le
  geste invisible au writer, qui rendait le ménage à la référente dans les cinq minutes.
  Laisser un ménage sans personne **est** une décision de l'hôte.
- **Les ménages restés sans personne sont réassignés à chaque cycle** — le cas de tout nouvel
  hôte qui branche son PMS avant de configurer ses prestataires. ⚠️ Jamais un
  `assigned_by='manual'`, jamais une offre en cours : ce serait défaire une décision.
- **Une réservation annulée ou déplacée** met le ménage en `cancelled` — elle ne le supprime
  pas : une prestataire a pu s'organiser autour, et l'historique de qualité s'appuie dessus.

### Disponibilités (lot 3.1, consommées par le moteur au lot 3.3)

`lib/cleaning/availability.js` répond à une seule question : **cette personne
est-elle disponible ce jour-là ?** Depuis le lot 3.3, `chargerDisponibilites` les lit par lot
et le moteur s'en sert pour établir la garde du jour. ⚠️ **Une panne de cette lecture COUPE le
cycle** : retomber sur des maps vides ferait paraître tout le monde disponible — « aucune règle
= disponible » — et les ménages partiraient à des gens en congé, sans que rien ne le signale.

L'ordre de décision, et il compte :
1. une **exception** pour ce jour tranche, **dans les deux sens** — c'est ce qui
   permet de dire « pas ce samedi-là » sans défaire sa récurrence ;
2. **aucune règle active = disponible**. C'est le cas de Régina, et c'est ce qui
   rend le système sans effet tant que personne n'a rien déclaré ;
3. sinon, disponible si au moins une règle couvre ce jour.

⚠️ **Aucune récurrence codée à la main** — la lib `rrule` (RFC 5545). « Les
week-ends une semaine sur deux » s'écrit `FREQ=WEEKLY;INTERVAL=2;BYDAY=SA,SU`
avec un `DTSTART` qui sert d'**ancrage** : c'est lui qui dit quelle semaine est
« on ». Réimplémenter ça à la main, c'est réimplémenter un calendrier — les
années bissextiles, les changements d'heure et les semaines à cheval sur deux
mois s'y cassent en silence. ⚠️ **L'hôte ne voit jamais la chaîne** :
`construireRrule` la fabrique à partir de cases (jours + cadence + date de
départ).

⚠️ **Tout est normalisé à MIDI UTC**, jamais minuit : à minuit, le moindre
décalage de fuseau fait basculer la date d'un jour. Même piège que les dates de
séjour et le planning, corrigé deux fois avant celui-ci. Convention des jours :
**0 = dimanche … 6 = samedi**, celle de `weekdays` et de `getUTCDay()`.

⚠️ **Une règle illisible rend INDISPONIBLE**, elle n'est pas ignorée. L'ignorer
ferait paraître la personne disponible tous les jours : on lui assignerait des
ménages qu'elle ne peut pas faire, et personne ne le saurait avant le jour J.
Indisponible, le ménage part ailleurs ou devient non assigné — et là, il y a une
alerte. Une panne coupe, elle n'ouvre pas.
⚠️ **Une règle VIDE n'est pas une absence de règle** : le filtre écartait les
`rrule` vides, si bien qu'une personne dont l'unique règle était corrompue
retombait sur « aucune règle = disponible » et se voyait attribuer des ménages
tous les jours. Défaut trouvé en écrivant les tests, pas par une review.

`requires_ack` vit sur la **liaison**, pas sur le rang : une attitrée du week-end
en rang 2 ne doit pas être condamnée à confirmer pour toujours. Reprise fidèle :
rang 1 → `false` (d'office, comme aujourd'hui), rang 2+ → `true`.

### La garde du jour (lot 3.2, consommée par le moteur au lot 3.3)

`lib/cleaning/garde.js` répond à : **qui est de garde sur ce bien, ce jour-là ?**
`responsableDuJour(bien, date)` et `planningDeGarde({ biens, du, au })` sont des **fonctions
pures**. ⚠️ **Depuis le lot 3.3, le moteur les consomme** (`deciderParGarde` dans
`lib/cleaning/assign.js`) : voir « Qui fait le ménage ». Un test vérifie qu'aucun chemin de
`api/` ni de `lib/` ne décide plus par `rang === 1`.

⚠️ **« Référente d'un bien » n'existe plus comme statut.** C'est l'apparence qu'a une personne
attitrée tous les jours. La référence est **par journée** : pour chaque bien et chaque jour, la
responsable est la première — **par rang croissant** — parmi les personnes **attitrées ce
jour-là** (`weekdays`) **et disponibles** (`availability.js`). La **remplaçante** est la
**suivante disponible**, pas « celle de rang 2 » : un rang 2 en congé ce jour-là n'est pas la
remplaçante de ce jour, le rang 3 l'est.

⚠️ **`weekdays` vide ou NULL = attitrée TOUS LES JOURS.** C'est ce qui rend le modèle
rétrocompatible **sans aucune migration** : Régina, sans `weekdays`, est de garde tous les jours
sur ses deux biens — exactement l'état actuel. Lire le vide comme « aucun jour » aurait vidé le
planning au premier déploiement.

⚠️ **La garde est CALCULÉE, jamais stockée.** Pas de table `garde_jour`. Une garde persistée
serait de la donnée dérivée qui diverge dès qu'une règle change entre deux cycles, sans que rien
ne le signale — ce dépôt a payé ce prix deux fois (snapshots fantômes, double writer de
`public_tokens`). Elle **est** déterminée pour n'importe quel jour futur, à tout instant : ne pas
être stockée ne veut pas dire ne pas être décidée. Une table ne se justifiera que le jour où l'on
voudra l'**historique** de qui était de garde.

⚠️ **Deux filtres distincts, à ne pas confondre** : `weekdays` dit quels **jours elle prend**, la
RRULE dit quels **jours elle est là**. Se déclarer disponible un mardi ne rend pas attitrée le
mardi — sinon une prestataire du week-end recevrait des ménages en semaine.

⚠️ **`requires_ack` est transporté par cette brique, INTERPRÉTÉ par le moteur** (lot 3.3) :
`garde.js` informe, `deciderParGarde` tranche entre « portée d'office » et « proposée » (§12.4).
**Absent, il vaut `true`** — le défaut de la
colonne, et le prudent : devenir « assignée d'office » par omission d'un champ, ce serait engager
quelqu'un sans son accord.

⚠️ **L'ordre est déterministe à rang égal** (départage par `provider_id`). Sans lui, la
responsable changeait d'un appel à l'autre selon l'ordre renvoyé par PostgREST : le ménage
passait de main en main sans que rien n'ait bougé.

⚠️ **Trou de garde : visible, pas alerté** (§12.6). `planningDeGarde` liste les couples
(bien, jour) sans personne, **y compris les jours sans réservation** — c'est ce qui permet de voir
venir. L'alerte ne part que si un **ménage existe** ce jour-là sans personne : c'est au 3.3 de
croiser les deux.

⚠️ **Cloisonnement multi-comptes** : les disponibilités sont lues par clé composite
`user_id|provider_id` (REVIEW.md règle 1). Le moteur tourne en service key, qui contourne la
RLS : indexée sur le seul `provider_id`, l'exception d'un autre hôte mettrait Régina en congé
chez celui-ci.

⚠️ **Fenêtre bornée à 92 jours**, et une fenêtre inversée ou illisible **coupe**. Au-delà, c'est
un appelant qui se trompe : l'écran affiche une semaine, le moteur un jour. L'itération se fait à
**midi UTC** — incrémenter de 24 h depuis minuit local rend deux fois le même jour au changement
d'heure. Une mémoïsation `(personne, jour)` vit **le temps de l'appel seulement** : la garder
entre deux appels serait la garde stockée que le §12.2 refuse.

### L'écran « Planning » — le calendrier de garde (lot 3.4, 4 septembre 2026)

`apps/menages/garde.html` + `api/garde.js`.

⚠️ **NOMMAGE, tranché le 5 septembre 2026.** Le sous-menu Ménages dit désormais
**Ménages · Planning · Prestataires** :
- **Ménages** (`/apps/menages`) = ce qu'on **fait** — affecter, noter, marquer fait ;
- **Planning** (`/apps/menages/garde`) = le **calendrier de garde**, cet écran.

Avant, « Planning » désignait l'écran d'affectation et le calendrier s'appelait « Garde » : deux
plannings, dont aucun ne portait le mot au bon endroit. ⚠️ **Les URL et les clés `activePage`
n'ont PAS bougé** — un lien envoyé par SMS ou mis en favori doit continuer d'ouvrir la même page ;
un renommage d'étiquette ne casse pas d'adresse. Un test fige l'ordre et les libellés : un
renommage partiel recréerait le doublon qu'on vient de lever.
⚠️ **Dette de nommage assumée** : l'app elle-même s'appelle encore « Gestion ménages »
(`shared/config.js`), donc la nav lit « Gestion ménages › Ménages ». Redondant, mais changer le
nom de l'app touche toutes les pages du domaine — à faire dans un lot dédié.
Il répond à une seule question : **mes logements sont-ils couverts cette semaine ?**

⚠️ **LA MÊME GRILLE QUE LE CALENDRIER DES RÉSERVATIONS ET TARIFS** (`pages/biens-calendrier.html`),
déclinée aux ménages — décision du product owner du 5 septembre 2026, après un premier essai en
calendrier vertical qui ne convenait pas. Ce n'est **pas** une réinvention : même barre de
contrôles collante (sélecteur de biens, période), mêmes pastilles de mois, même bande de mois,
même `table.cal` avec le libellé figé à gauche, mêmes classes `weekend` / `today` / `month-start`,
et les primitives de dates viennent du **noyau partagé** (`shared/calendar-core.js`). Deux écrans qui montrent des jours et des biens doivent se lire
pareil : une seconde grammaire visuelle, c'est un second apprentissage — et réécrire `toISO` ou
la largeur de colonne, c'était garantir que les deux grilles se décalent.

**Deux lignes par bien** : « Garde » (le **prénom en entier**) et « Ménage » (son état). Un
`title` porte la phrase complète au survol, un clic ouvre le détail.

⚠️ **LE PRÉNOM EN ENTIER, pas une initiale** (décision du 5 septembre 2026). Les colonnes
s'élargissent en conséquence — **84 px**, et **62 px sous 640 px de large** — la grille défile,
et on lit qui c'est sans survoler. Mesuré : 10,7 jours visibles sur un portable, 4,0 sur un
iPhone SE ; « Régina » et « Marie » passent entiers partout, « Christine » devient « Christi… »
sur téléphone.
⚠️ **L'ellipse est CSS, jamais une coupe en JavaScript** : couper à N caractères tranche au
milieu d'un accent composé — « Régina » y devient « Re… » — et ne sait pas ce qui tient
réellement dans une case dont la largeur change avec l'écran.
⚠️ **La largeur est propre à cet écran** (variable CSS `--case`, lue par le script). `CELL_W`
(34 px) reste celle du calendrier des tarifs, qui n'affiche que des chiffres : l'élargir là-bas
pour nos besoins aurait élargi un écran qui n'en a pas besoin, et les deux partagent le module.
⚠️ **La couleur stable par personne** — dérivée de son identifiant, pas de l'ordre d'affichage,
qui changeait au premier congé — est un **liseré gauche plus un fond très clair**, pas un aplat :
trois biens l'un sous l'autre en aplat plein faisaient un mur de couleur où le prénom se lisait
moins bien que le calme.
⚠️ **Une seule infobulle, celle de la CELLULE.** `.gard` est en `display: block` et remplit la
case : un `title` posé dessus gagne au survol et masque celui du `<td>` — seule voie d'accès à
« désactivée », « jours à régler », la remplaçante et le nom du bien. L'hôte aurait survolé une
case rouge pour n'y lire qu'un prénom.
⚠️ **Le `resize` ne redessine QUE la bande de mois**, jamais la grille : `rendre()` recentre sur
aujourd'hui et réactive la première pastille, or sur Chrome Android la simple rétractation de la
barre d'URL émet `resize` — l'hôte qui consultait la mi-octobre était ramené sur le jour même.
Et jamais par-dessus un état d'erreur ou de chargement (`grilleAffichee`) : `donnees` garde la
dernière réponse reçue, et redessiner sur ce seul critère repeignait une ancienne grille à la
place de « Chargement… ».

⚠️ **La grille commence 7 jours AVANT aujourd'hui** — la seule divergence assumée avec le
calendrier des tarifs, qui n'a aucune raison de montrer le passé. Le retour de propreté ne
s'affiche que sur un ménage **passé** : une grille démarrant aujourd'hui ne l'aurait jamais
montré. « Aujourd'hui » recentre.

⚠️ **La borne de fenêtre est écrite DES DEUX CÔTÉS, et elles doivent concorder** : le front
demandait 90 + 7 = 97 jours pour « 3 mois », le serveur en accepte 92 — l'option répondait 400 et
l'écran affichait « Service indisponible ». Elle était morte à la livraison, et le test qui la
couvrait prenait une fenêtre de 91 jours que l'écran ne demande jamais : vert sur une
fonctionnalité cassée. Le test dérive désormais les bornes de la **même formule que le front**.

⚠️ **`jours` n'est affecté qu'au SUCCÈS.** Le muter avant le fetch laissait, sur erreur, une
fenêtre de 3 mois en mémoire avec les données d'un mois : cocher un bien dans le sélecteur
repeignait 60 jours en « aucun ménage / personne de garde » — du silence là où des alertes
peuvent exister.

⚠️ **`orphaned` se teste AVANT `differe`, et `differe` exige un départ FUTUR.** Un ménage refusé
n'a ni porteur ni offre : dès que son départ sort de la fenêtre de proposition, il satisfait
aussi `differe` et s'affichait « proposition à venir », cachant la décision humaine que ce statut
réclame. Et `dansLaFenetreDeProposition` étant bornée des deux côtés, un départ **passé** en sort
également : le ménage se décrivait « le départ est encore loin » pour un séjour terminé que
personne n'a fait. Depuis que la grille montre les sept jours écoulés, ce n'était plus un cas
rare mais une garantie.

⚠️ **Sur un jour à plusieurs ménages, la case montre le PLUS GRAVE** (et leur nombre en exposant).
Elle n'en montrait que le premier : un ménage porté cachait un second que personne n'a. Le détail
au clic les liste tous — mais la grille est ce que l'hôte parcourt pour repérer un problème.

⚠️ **Périodes : 1 et 3 mois seulement**, là où le calendrier des tarifs propose jusqu'à 12. Une
garde à un an n'a aucun sens — les règles de disponibilité auront changé avant, et l'écran
afficherait une prévision présentée comme un fait. La borne serveur (92 jours) dit la même chose.

⚠️ **La densité reste le sujet.** La case porte un prénom et un marqueur (✓ ⏳ ⚠ ·, plus un
👍/👎 discret quand un retour existe), **jamais un extrait**. Un pavé par cellule ruinerait ce
qui fait l'intérêt d'un calendrier. Tout le reste — délai, motif de refus, remplaçante, phrase
du voyageur — est au **survol** et au **clic**.

⚠️ **La garde vient de `planningDeGarde`, la MÊME brique que le moteur** (§12.2). Recopier la
règle côté écran, c'était garantir que les deux divergent : l'hôte aurait lu un planning qui ne
dit pas ce que le cron fait. Un test vérifie que l'endpoint importe bien la brique.

⚠️ **Le rouge est CONDITIONNEL, et DEUX FOIS** (§12.6) :
- un jour sans personne **et sans ménage** affiche un `—` gris : un bien n'a pas de départ tous
  les jours, et peindre chaque case vide noierait les vrais trous ;
- un **bien non confié** (aucune liaison) affiche « non confié », jamais du rouge. Le moteur
  sépare « aucune liaison » de « personne ce jour-là » et n'alerte que sur le second (décision du
  3 septembre) ; les confondre peignait en rouge chaque départ d'un hôte qui fait son ménage
  lui-même — l'écran entier rouge, et l'hôte cesse de le regarder. Trouvé en review.

Le même jour, sur un bien confié, **avec** un ménage : rouge. C'est exactement la règle qui
décide des alertes du moteur — les deux doivent dire la même chose.

⚠️ **Une responsable que le moteur ne sollicitera JAMAIS est signalée** (« jours à régler ») :
une liaison « à confirmer » sans `weekdays` est candidate (null = tous les jours) donc affichée
comme responsable, mais la restriction du §12.9c l'exclut de toute proposition. L'écran affichait
« Marie est de garde » juste au-dessus de « ménage — personne » : deux affirmations
contradictoires, sans indice que le problème est un réglage.

⚠️ **« Pas encore proposé » n'est PAS « personne ».** Au-delà de la fenêtre de proposition
(§12.9b), un ménage dont la responsable doit confirmer reste `unassigned` sans offre — le moteur
dit qu'il n'y a rien à signaler. L'écran affiche « proposition à venir », pas du rouge : le
peindre en alerte sous la pastille de sa responsable affichait deux affirmations contradictoires
sur la même ligne, et un clic sur « semaine suivante » suffisait à rougir tout l'écran.

⚠️ **Une prestataire DÉSACTIVÉE est signalée.** La désactivation supprime sa ligne
`public_tokens` — sa PWA ne s'ouvre plus — sans toucher ses liaisons : elle reste « de garde »
pour le calcul. L'afficher en violet laissait l'hôte compter sur quelqu'un qui ne verra jamais
le ménage. **La remplaçante** porte elle aussi « jours à régler » le cas échéant : un filet de
sécurité qui n'existe pas doit se voir.

⚠️ **Deux avis peuvent porter sur le MÊME séjour** (un avis OTA et une détection dans les
messages, tous deux confirmés). L'arbitrage est explicite : une **requalification humaine** prime
— c'est une décision — et à défaut la **remarque** prime sur le compliment. Sans règle, l'ordre
de PostgREST décidait, et une remarque pouvait être masquée d'un appel à l'autre.

⚠️ **Sans `prestataires: read`, pas même l'IDENTIFIANT.** Rendu jour par jour et bien par bien,
un UUID stable suffit à reconstituer le calendrier de présence et d'absence du personnel — ce que
`api/disponibilites.js` refuse précisément à `menages: read`. Un identifiant est une identité
quand il est constant.

⚠️ **Une échéance passée ne se dit pas « réponse avant »** : entre l'expiration et le passage du
cron, l'écran annonçait un délai déjà écoulé — l'inverse de l'information qu'il porte. Il affiche
« délai dépassé ».

⚠️ **Quatre états de ménage, à ne pas confondre** : porté (pastille violette), proposé
(⏳ + **le délai de réponse, en heure de Paris** — c'est lui qui dit s'il faut agir maintenant ou
attendre), **refusé** (⚠ + le motif du journal), personne. « Refusé » et « personne » ne sont
pas la même chose — le premier demande une décision, le second attend peut-être encore le moteur.

**Trois droits, et ils ne recouvrent pas la même chose :**
- `menages: read` — l'entrée de l'écran : voir la **couverture** ;
- `prestataires: read` — les **prénoms**. Sans lui, l'écran dit « quelqu'un » / « personne » :
  un propriétaire délégué voit que son bien est couvert, sans l'identité de votre personnel ;
- `avis: read` — le **retour de propreté DU SÉJOUR** sur les ménages déjà passés (voir plus bas).

**Le retour de propreté, attaché au MÉNAGE** (décision du product owner, 4 septembre 2026) :
⚠️ **Pas de compteur global de personne sur cet écran.** Le ratio d'une prestataire est sa fiche
**qualité** : il vit sur `/avis` et dans sa PWA. Ici on montre ce que le voyageur a dit de **CE
séjour-là** — le seul retour qui aide à lire un planning.
- **Seulement sur un ménage PASSÉ**, jugé en heure de Paris. Un avis ne peut pas concerner un
  séjour qui n'a pas eu lieu : ce serait au mieux l'avis d'un autre séjour du même bien, au pire
  un rattachement faux présenté comme un fait ;
- ⚠️ **rattaché au ménage qui a PRÉPARÉ le séjour** (`ota_reviews.menage_id`, depuis le
  6 décembre 2026 — voir la section dédiée en fin de fichier). L'ancien rapprochement par le
  couple (bien, réservation) posait le pouce sur le ménage du DÉPART du voyageur, donc sur le
  mauvais ménage ;
- **`statut = 'confirme'` seulement** : c'est la validation humaine. Une détection en attente
  n'est pas un fait, et l'afficher sur un planning en ferait un ;
- **rien quand il n'y a rien.** Un ménage sans avis rattaché, ou dont le verdict est
  `rien_signale`, n'affiche **rien** — pas de « pas encore d'avis », qui remplirait l'écran de
  vide et ferait douter d'un travail correct ;
- ⚠️ **jamais le nom du voyageur, jamais le texte complet** : seul l'extrait sort.
  `content_public` et `content_private` servent uniquement à décider de l'étiquette, côté
  serveur ;
- ⚠️ **« retour privé » dès que l'extrait n'est pas CERTAINEMENT public** — même règle et même
  code que la PWA (`extraitEstPrive`). Un extrait à cheval sortait sinon comme public, et l'hôte
  lisait sur son planning une phrase que le voyageur n'avait pas rendue publique ;
- une **requalification humaine** est signalée : l'hôte doit savoir qu'il lit sa propre
  correction, pas le verdict de la machine ;
- **une panne de lecture des avis ne coupe pas l'écran** : sans retour, le planning reste juste.
  C'est la différence avec les liaisons, dont l'absence rendrait la garde fausse.

⚠️ **AUCUN RÉGLAGE ICI** (règle de config d'app, CLAUDE.md). Un ménage porte un lien vers le
Planning, où la réassignation existe déjà : dupliquer ce geste sur deux écrans, ce serait deux
writers pour la même décision.

⚠️ **Fenêtre bornée à 31 jours, et une fenêtre trop large est REFUSÉE, pas tronquée** : un écran
qui affiche six jours sur sept sans le dire laisse croire que le septième n'a pas de ménage.
`planningDeGarde` évalue la récurrence par (personne, jour) — une fenêtre d'un an demandée par
une URL bricolée ferait des dizaines de milliers d'évaluations.

⚠️ **Le champ `raison` ne sort QUE sous `prestataires: read`.** `assignment_reason` porte des
prénoms (« Refusé par Marie… », « reste chez Régina ») : rendu sans condition, il affichait à un
propriétaire délégué exactement ce que la garde venait de masquer. Sans le droit, le **statut**
suffit — c'est lui qui commande une action.

⚠️ **Une lecture tronquée est DITE** (bandeau « liste incomplète »). Un ménage hors du lot rend
son jour « sans ménage » : il s'afficherait en gris au lieu du rouge, et l'alerte que cet écran
existe pour montrer deviendrait un silence.

⚠️ **Une panne des liaisons ou des disponibilités COUPE (503).** Une garde calculée sur des
données partielles afficherait « personne » sur des jours couverts, ou quelqu'un qui est en
congé : un écran faux est pire qu'un écran en panne — celui-là, on le rouvre. L'annuaire, lui,
ne coupe pas : sans prénoms l'écran reste juste (« quelqu'un »).

**Dette assumée** : pas de filtre de biens sur cet écran (le Planning en a un). À quinze biens,
les blocs s'allongent ; le jour où un compte y arrive, c'est le même composant à reprendre.

### Régler les jours et les disponibilités (lot 3.5, 4 septembre 2026)

C'est l'écran qui **débloque** le lot 3.3 : sans jours réglés, aucune proposition ne partait
(§12.9c). Tout se passe dans la **fiche prestataire** (`apps/menages/prestataires.html`) —
config d'app, donc dans l'app (CLAUDE.md).

**Par bien, trois réglages qui ne disent pas la même chose :**
- la **case du bien** : est-ce qu'elle y intervient ;
- les **jours L-D** → `weekdays` : quels jours vous lui **confiez ce bien** ;
- l'**engagement** → `requires_ack` : d'office, ou elle confirme.

⚠️ **Le rang n'apparaît plus à l'écran.** Il ne sert qu'à départager deux personnes et à décider
qui remplace (§12.1) ; le faire choisir revenait à faire régler l'engagement par la bande. Le
front le déduit maintenant de l'engagement (d'office → 1) au lieu de l'inverse.

⚠️ **La règle « le rang qui bouge retranche `requires_ack` » du lot 3.3 est RETIRÉE.** Elle
n'existait que faute d'écran. La garder ferait **deux writers de la même colonne**, dont un
implicite — la faute du double writer de `public_tokens` : le rang aurait défait en silence un
mode d'engagement choisi. Ce qui reste : un champ **absent** ne remet rien à zéro (un écran plus
ancien ne doit pas effacer un réglage), et à la **création seulement**, le rang donne encore le
défaut.

⚠️ **TROIS états de `weekdays`, et aucun ne veut dire la même chose** (révisé au 3.5, trouvé en
review) :
- **NULL** = attitrée **tous les jours** — la rétrocompatibilité du §12.1, l'état de toutes les
  liaisons d'avant ce lot ;
- **`[]`** = **aucun jour**, un choix explicite de l'hôte. `garde.js` les distingue désormais :
  les confondre faisait l'inverse exact du geste — l'hôte décochait tout, et elle restait
  attitrée sept jours sur sept, sans le moindre signe ;
- **champ absent** dans la requête = « je ne me prononce pas », et le serveur garde l'existant.

⚠️ **L'écran affiche NULL comme « tous les jours »** (toutes les cases cochées). L'afficher vide
se lisait « aucun jour » : le premier enregistrement d'une fiche envoyait alors `[]` et retirait
tous les jours d'une prestataire sans que l'hôte l'ait voulu ni vu.

⚠️ **Le piège est dit à l'écran, pour les DEUX cas** : sans jour confié, une personne qui
confirme ne sera jamais sollicitée, et une personne d'office ne recevra **aucun ménage** — elle
sort des candidates. N'avertir que la première laissait passer le geste le plus destructeur en
silence. Le découvrir en production, c'est le découvrir
trop tard.

**Ses disponibilités** (`api/disponibilites.js`, droit `prestataires: write`) : récurrence
(« le week-end, une semaine sur deux ») et exceptions ponctuelles, dans les deux sens.
⚠️ **Aucune chaîne RRULE ne transite par l'écran** — ni dans un sens ni dans l'autre. L'hôte
envoie des jours et une cadence, `construireRrule` produit le standard, et la lecture ne rend
que le **libellé**. Une chaîne acceptée du client serait une expression exécutée par la lib
`rrule` sur les données d'un autre compte, et un `COUNT=100000` suffirait à faire tourner le
moteur pour rien à chaque cycle.
⚠️ **Retirer une règle la DÉSACTIVE** ; une exception, elle, se supprime. Une règle effacée
emporterait la raison pour laquelle des ménages passés ont été attribués comme ils l'ont été.
⚠️ **La lecture des exceptions a un PLANCHER** (J−30). Triée par date croissante et plafonnée,
une lecture sans plancher finit par ne rendre que du passé : les congés à venir tombent hors du
lot, et l'hôte confie des ménages sur des jours d'absence en croyant qu'aucun n'est déclaré.
⚠️ **Une panne de lecture répond 503**, jamais une liste vide : « aucune règle » veut dire
« disponible tous les jours », et l'afficher sur une panne ferait croire à l'hôte que sa
prestataire n'a aucune contrainte.

**« Mes jours » dans la PWA** (`api/menages-public.js` — l'onglet s'appelait « Mes absences »
jusqu'au 15 septembre 2026) :
- ⚠️ **Chaque sonde ne dévoile que SON onglet.** `initDisponibilites` affichait la barre entière,
  donc l'onglet **Avis** avec elle — y compris pour quelqu'un dont `self_view_reviews` est à
  `false`, l'inverse exact de ce que ce droit garantit. Et un droit retiré sur les avis masque le
  **seul** bouton Avis, jamais la barre : elle emportait « Mes jours » jusqu'au rechargement ;
- ⚠️ **double garde, jamais l'une sans l'autre** — le **token** identifie la personne, le droit
  **`self_availability`** dit si elle gère ses absences. Le token seul autoriserait n'importe
  quel porteur de lien du compte ; le droit seul ne désignerait personne ;
- ⚠️ **le défaut est `none`, l'inverse de `self_view_reviews`** : consulter ses avis ne change
  rien pour personne, se retirer du planning engage le logement de quelqu'un d'autre. Une ligne
  de droits absente n'ouvre donc pas l'écriture. **Mais un profil `lien` naît à `write`**
  (`api/membres.js`) — sans quoi l'onglet n'existait pour personne et le lot était inatteignable ;
  la fiche porte la case qui le coupe ;
- ~~elle déclare une ABSENCE, jamais une présence~~ — **RÈGLE TOMBÉE LE 1er OCTOBRE 2026**
  (voir « Une exception prime sur la récurrence, dans les deux sens », en fin de fichier). Une
  exception d'un jour se pose dans les deux sens ; `available` est un booléen, absent = absence,
  toute autre valeur = 400 ;
- ⚠️ **elle ne touche jamais ses jours attitrés** — décision de l'hôte (§12.9d) : pouvoir s'en
  retirer lui permettrait de quitter un bien sans qu'il l'apprenne ;
- ⚠️ **« rien à supprimer » n'est pas « ce n'est pas à vous »** : un double tap sur « Annuler »
  (3G, PWA) annonçait à la prestataire que son employeur avait posé une absence qu'elle venait
  elle-même de retirer. Zéro ligne touchée déclenche une relecture : plus rien sur ce jour →
  succès idempotent ; une ligne de l'hôte → 409 ;
- ⚠️ **elle ne défait que ce QU'ELLE a déclaré** (`source = 'prestataire'`). Effacer une absence
  posée par l'hôte la remettrait candidate sur un jour dont il l'avait retirée, sans qu'il
  l'apprenne — 409 explicite ;
- ⚠️ **et elle ne se l'approprie pas non plus.** Un `upsert` sur `(provider_id, date)` met à jour
  la ligne **quelle qu'elle soit** et bascule sa `source` : l'absence de l'hôte devenait la
  sienne, donc effaçable en deux gestes. Le chemin est une séquence — mettre à jour SA ligne
  (`source = 'prestataire'`), sinon insérer, et si la contrainte d'unicité refuse, c'est que le
  jour est occupé par l'hôte : 409. Trouvé en review, c'était le défaut le plus grave du lot ;
- ⚠️ **« aujourd'hui » se lit en heure de PARIS** (`todayInParis()`), pas en UTC : entre minuit
  et 2 h du matin l'été, l'UTC est encore la veille et la garde « pas dans le passé » laissait
  passer ;
- ⚠️ **pas de déclaration dans le passé**, et **aucune file hors ligne** : une absence rejouée
  deux heures plus tard porterait sur un planning qui a bougé, et l'écran ne peut pas dire
  « c'est enregistré » quand rien n'est parti. Hors ligne, il le dit.

**Effet immédiat** : dès qu'un bien a des jours réglés, la restriction du §12.9c se lève d'elle-même
— les propositions repartent, sans autre geste.

### La page Prestataires en V5 — habillage seul (lot 2a, 14 décembre 2026)

`apps/menages/prestataires.html` porte le socle V5 : barre et menu ≡ de
`shared/nav.js`, barre du bas au téléphone, `shared/theme.css` et
`shared/ui.css` à la place de `/public/style.css`, et un lien « Ménages » vers
`/menages` en tête (la page n'est pas un onglet). **Décision de Thierry : la
page est portée telle quelle, et l'habillage passe d'abord** — textes français
et logique inchangés ; la traduction fr/en/es est le lot 2b. Spec :
docs/specs/spec-pages-v5-prestataires.md.

- Les styles et gabarits parlent encore l'ancien vocabulaire (`--bg`,
  `--text2`, `--green`…) : une **correspondance à portée de page** (sur
  `.prs`, le `<main>`, et le bandeau de confirmation) traduit chaque ancienne
  variable en jeton V5. Annoncée pour disparaître au lot 2b, elle est restée :
  la retirer touche les styles en ligne de tout le script, hors de la
  traduction (spec §9.2).
  `tests/prestataires-v5.test.js` refuse toute variable employée qui ne serait
  ni un jeton V5 ni traduite.
- Plus aucun hexa ni pictogramme affiché ; le bouton qui copiait le lien
  (icône seule) dit maintenant « Copier ».
- Le menu V5 se pose **dans `init()`** : les tests DOM de la page évaluent le
  module sans appeler `init()`.

### La page Prestataires dans la langue de l'hôte (lot 2b, 17 décembre 2026)

Dette 202 soldée. **Aucun texte en dur** : chaque texte est une clé `prs.*`
de `shared/i18n/` (fr, en, es) — par `data-i18n` dans le gabarit, par `t()`
dans le script — et le **français est resté identique au caractère** (parité
mesurée sur 78 états de la page, spec §9.6 ; deux écarts voulus :
« n'auraont » corrigé en « n'auront », et la date « Réglé le … » de la
visibilité avec son mois en lettres, décision de Thierry). Le gabarit garde son
français comme **texte de repli** : si les traductions ne se chargent pas, ses
boutons et ses listes restent lisibles (le script montre alors ses clés).
Spec : docs/specs/spec-pages-v5-prestataires.md §9.

- `<html lang>` suit l'hôte, et un changement de langue **recharge la page**,
  comme toutes les pages V5.
- Dates, mois et jours par `Intl` dans la langue de l'hôte ; les lettres des
  jours sont la forme `narrow` (L M M J V S D en français, comme avant).
- ⚠ **Un titre de mois prend UNE majuscule, en tête, posée par le script**
  (`titreMois`), jamais par le CSS `text-transform: capitalize`, qui en met une
  à chaque mot : l'espagnol écrit « diciembre de 2026 », et l'écran affichait
  « Diciembre De 2026 » (trouvé en recette sur staging, 17 décembre 2026).
  jsdom n'applique pas le CSS : c'est un test qui refuse la règle dans les styles
  de la page et dans les feuilles partagées qu'elle charge.
- Pluriels ICU du moteur (`prs.office_sur`) ; « n'aura / n'auront » en deux
  clés, le moteur ne permettant pas de variable dans un cas de pluriel.
- Les **messages du serveur** (`data.error`, `erreur` du bus, `error.message`)
  restent dans la langue du serveur, après le préfixe traduit de la page. La
  page de refus « non délégable » de `shared/compte-courant.js` reste en
  français, comme ailleurs.
- Les tests DOM de la page montent le **vrai moteur** de traduction, en
  français (`tests/outils/i18n-banc.js`). `tests/prestataires-i18n.test.js`
  rend la page dans 78 états (`tests/outils/prestataires-scenarios.js`) et
  refuse : un texte en dur, y compris passé par une variable ; du français
  dans le rendu anglais ou espagnol ; une clé absente d'une langue, ou que la
  page n'emploie pas ; des variables ou un gras qui diffèrent entre langues ;
  une donnée piégée qui devient du HTML ; un texte de repli qui n'est pas la
  valeur française de sa clé.

### Créer un prestataire (lot 2.5)

⚠️ **Tout se passe dans `apps/menages/prestataires.html`.** `/settings` ne gère plus les
prestataires depuis le 2 septembre (`cb53217`) : un prestataire n'a pas accès à HôteSmart,
seulement à l'app ménage.

- **La création passe par `/api/membres` (mode `lien`)**, qui pose le **profil**, ses droits
  **et** la ligne `public_tokens` avec le même jeton et le même périmètre.
  ⚠️ **Pourquoi ce changement** : l'écran insérait directement dans `public_tokens`, sans
  profil. Or les ménages sont assignés à des **profils** (`menages.provider_id` → `profiles.id`) :
  un prestataire créé ainsi ne pouvait recevoir **aucune** assignation, et sa PWA ne lui
  montrait que les ménages qui n'étaient à personne. Le parcours de création d'un prestataire
  *utilisable* n'existait nulle part.
- ⚠️ **Frontière des writers de `public_tokens`** : `/api/membres` possède `token` et
  `property_ids` ; l'app ménage garde `label`, `visibility_days` et `ratio_periode` — des
  réglages d'affichage qui n'ont rien à faire dans la gestion des personnes. La modification
  d'un prestataire **ayant un profil** passe donc par `/api/membres` (action `update`) pour ses
  biens ; les écrire en direct laissait `profile_permissions.property_ids` (uuid[]) diverger de
  `public_tokens.property_ids` (text[]). Un **lien sans profil** n'a pas d'autre writer : cet
  écran reste le sien.
  ⚠️ Nuance assumée : `synchroniserTokenPwa` pose `label` et `visibility_days` **à la création**
  (valeurs par défaut) ; l'écran les réécrit juste après avec la saisie.
  ⚠️ **`public_tokens.property_ids` s'écrit dans cet écran, y compris pour un prestataire ayant
  un profil.** `/api/membres` refuse d'y toucher en édition — son commentaire désigne nommément
  cet écran comme seul writer, parce qu'il n'affiche pas le périmètre et l'écraserait à
  l'aveugle. Le lui retirer rendait la propriété **circulaire** : plus personne ne l'écrivait,
  et décocher un bien ne retirait pas l'accès de la prestataire aux voyageurs de ce bien — c'est
  la seule source que lit la PWA. Il n'y a pas deux writers pour autant : `/api/membres` écrit
  `profile_permissions.property_ids` (uuid[]), l'écran écrit `public_tokens.property_ids`
  (text[]) — deux tables, deux représentations, le même geste.
  ⚠️ **ET LES DEUX SORTENT DE `saisieDesBiens()`, PAS D'UNE RELECTURE DU DOM (14 sept. 2026).**
  `saveEdit` lisait sa propre page pour composer `property_ids` :
  `querySelectorAll('#prop-checkboxes input:checked')`. Ce sélecteur a été écrit le 9 avril,
  quand ce conteneur ne portait **que** les cases de biens ; le lot 3.5 (b2f1011, 4 septembre) y
  a placé **7 cases de jours par bien** sans le resserrer. Depuis, chaque enregistrement écrivait
  les **jours de la semaine** dans un tableau de références de biens. Mesuré en production :
  **23 entrées pour 2 biens** chez Régina, 26 chez Tiphaine — `["0db6b39b…","1","2","3","4","5","6","0", …]`.
  Les cases d'un bien **décoché** comptaient aussi : `majEtatDesRangs` les *désactive* sans les
  décocher, et `disabled` n'empêche pas `:checked`.
  ⚠️ **Rien ne se voyait.** Les valeurs "0".."6" ne correspondent à aucune référence de bien :
  les pastilles « BIENS ASSIGNÉS » restaient justes, le filtrage de la PWA aussi. Le jour où un
  hôte Beds24 arrive, ses propIds sont numériques — et "1".."6" désigneraient alors de vrais
  biens.
  ⚠️ **La correction n'est pas de resserrer le sélecteur, c'est de le supprimer.**
  `saisieDesBiens()` dit déjà quels biens sont cochés, et c'est elle qui alimente `/api/membres`
  **et** `enregistrerLiaisons`. Deux lectures du même geste pouvaient diverger ; il n'y en a plus
  qu'une, et les deux représentations restent synchrones **par construction**.
  ⚠️ **ET LE CORRECTIF A OUVERT UN AUTRE CHEMIN, que la review a vu.** Tant que
  `saveEdit` relisait le DOM, les sept cases de jours — cochées et seulement
  `disabled` — gardaient `property_ids` **non vide**, donc restrictif. En retirant
  la pollution, on a rendu le tableau **vide** atteignable d'un geste naturel :
  « je la retire de ses biens le temps d'un remplacement ». Or dans
  `public_tokens` une liste vide veut dire **« aucune restriction »** — c'est ce
  que lisent `api/menages-public.js`, `lib/cleaning/sync-menages.js` et
  `lib/cron-arrival-code.js` — et ce geste donnait à la prestataire le planning,
  les voyageurs et **les codes d'arrivée de tous les biens du compte**.
  `api/membres.js` ne rattrape rien : `perimetrePwaExploitable` est explicitement
  désactivée en édition. La garde est donc côté écran : `perimetreRefuse()`,
  partagée par la création et la modification, **avant toute écriture** — refuser
  après l'appel à `/api/membres` laisserait les deux tables en désaccord.
  Retirer quelqu'un se fait avec **« Supprimer »**, pas en décochant.
  ⚠️ **Leçon à garder** : « une seule source de vérité » ne suffit pas si la
  valeur qu'elle produit peut être **lue à l'envers** en aval. La pollution
  masquait la faute ; la supprimer l'a révélée.
  ⚠️ **Un bien sans `uuid` est refusé, plus filtré.** `/api/membres` reçoit des
  UUID et `public_tokens` des références provider : le `.filter(Boolean)` en
  retirait un d'un seul côté, en silence — la divergence même que ce correctif
  prétend fermer.
  ⚠️ **Aucun des 1400 tests ne pouvait le voir**, et c'est la leçon : `pages-ids`,
  `contrat-front-api` et `js-navigateur-parse` lisent le HTML comme du **texte**. Aucun
  n'*exécutait* un `querySelectorAll`. `tests/prestataires-formulaire-dom.test.js` monte un vrai
  DOM (jsdom), exécute le vrai script de la page, et sa contre-épreuve rejoue la ligne d'avril
  pour vérifier qu'elle ramène bien les 21 jours — sinon le test ne prouverait rien.
  ⚠️ **Le corps envoyé à `/api/membres` DOIT porter `action`.** L'endpoint la lit **avant tout
  le reste** — avant même la session — et rejette en 400 « Action inconnue » ce qu'il ne
  reconnaît pas. La création l'avait oubliée : elle échouait **entièrement** en production,
  alors que 1063 tests passaient. Aucun ne confrontait le corps envoyé par un écran aux actions
  acceptées par un endpoint : c'est l'angle mort exact entre les tests serveur et les tests
  d'écran, désormais couvert par `tests/contrat-front-api.test.js`.
  ⚠️ **Le corps envoyé à `/api/membres` porte `profile_id`, pas `id`.** Envoyer `id` rend 400 et
  `saveEdit` sortait avant d'écrire quoi que ce soit : modifier ou supprimer un prestataire créé
  depuis le lot 2.5 était totalement inopérant.
  ⚠️ **Dette connue** : `/api/membres` exige `equipe: write`, qui est **non délégable**. Cet
  écran n'est donc utilisable que par le titulaire du compte — alors que l'action `liaisons`,
  elle, est déléguée et gardée par `prestataires: write`. Échoue fermé, mais l'asymétrie est
  réelle : un gestionnaire ne peut pas créer une prestataire depuis cet écran.
- **Téléphone et email, facultatifs, saisis dans la fiche** (4 septembre 2026).
  ⚠️ **Sans eux, rien ne notifie.** `lib/cleaning/notifier-prestataire.js` envoie un SMS si le
  profil porte un `phone`, un email s'il porte un `email` — et **se tait** sinon. L'écran ne les
  envoyait pas alors que `/api/membres` les accepte depuis le lot 2.5 : toute prestataire créée
  ici n'avait **aucun canal**, et le geste « assigner en urgence » restait muet. Les laisser
  vides reste un choix légitime — une prestataire qui ouvre sa PWA plusieurs fois par jour n'en
  a pas besoin — mais c'est désormais un choix, pas une fatalité.
  ⚠️ **Les champs partent MÊME VIDES en édition** : `/api/membres` ne touche à un champ que s'il
  est présent dans le corps. Ne pas l'envoyer rendrait un numéro ineffaçable une fois posé. Ils
  sont donc **pré-remplis depuis le profil** (`/api/menages` les rend, sous la garde
  `prestataires`) — les laisser vides aurait effacé un numéro existant au premier
  enregistrement.
  ⚠️ **L'email d'un accès par lien était FIGÉ.** La garde d'`/api/membres` portait sur
  `accepted_at` ; or un accès par lien naît `accepted_at` rempli — il est utilisable tout de
  suite — sans jamais porter de `member_user_id`. Son email n'identifie donc **aucun** compte
  auth : il sert à la prévenir. La garde porte désormais sur `member_user_id`, ce qui laisse
  l'intention d'origine intacte pour un accès par compte (les deux colonnes y sont écrites dans
  le même update, à l'acceptation).
  ⚠️ **Ce que la notification couvre RÉELLEMENT** (mis à jour au lot 3.3) : le geste
  « assigner » (`api/menages.js`) **et** toute PROPOSITION posée par le moteur —
  `notifierProposition`, avec son **échéance dans le message** : à l'approche du départ
  (`poserPropositionsDues`), à l'escalade après un refus (`api/menages-public.js`), et au
  rattrapage d'une liaison qui vient d'être créée (`POST liaisons` — le cron ne repassera pas
  dessus, c'est ici ou nulle part). Reste **muette** : l'assignation d'office décidée par le
  cron, qui n'attend de réponse de personne et se voit dans la PWA. L'aide de l'écran dit
  exactement cela — en promettre plus serait la faute du commit `c6d0553`, « elle a été prévenue
  était un mensonge ».
  ⚠️ **Plafond d'envois** : 30 propositions notifiées par cycle de cron, 10 par enregistrement
  de fiche. La fenêtre de 7 jours borne déjà la source ; le plafond protège la clé Brevo de
  l'hôte d'une bascule de masse. Le reliquat part au cycle suivant — la proposition, elle, est
  déjà posée en base.
  ⚠️ **Les coordonnées ne sortent que sur `GET /api/menages?contacts=1`.** Ce n'est **pas** une
  garde de droit — la garde reste `peutLire(…, 'prestataires')`, inchangée, et qui l'a franchie
  obtient les coordonnées en ajoutant le paramètre. C'est un opt-in qui évite une exposition
  **incidente** : le planning (`apps/menages/index.html`) appelle le même endpoint et ne lit que
  `id`, `prenom`, `actif` — il recevait les numéros personnels de tout le personnel de ménage
  sans jamais les afficher. Une donnée qu'un écran n'utilise pas n'a pas à transiter par lui.
  ⚠️ **Un lien SANS profil coupe les deux champs**, il ne les laisse pas vides. `saveEdit` saute
  tout l'appel `/api/membres` quand aucun profil n'est rattaché : une saisie y serait jetée en
  silence, et l'écran annonçait quand même « ✓ Prestataire modifié ! » — `showToast` écrase
  `textContent`, donc l'avertissement « lien sans personne » était remplacé avant d'être lu.
  ⚠️ **Le verdict se lit AVANT `resetForm()`**, qui remet `editionEnCours` à `null`. Le tester
  après rendait `!editionEnCours` toujours vrai : chaque enregistrement réussi s'annonçait
  « ⚠️ Lien sans personne », et le toast de succès devenait inatteignable — l'inverse exact du
  défaut qu'on corrigeait. Trouvé en revue, couvert par `tests/contrat-front-api.test.js`.
  ⚠️ **« Pas de profil » et « on n'a pas pu le savoir » ne se disent pas pareil.** `profilLie`
  rend `null` dans les deux cas ; `rapprochementSur` les sépare, comme le fait déjà
  `deletePrestataire`. Conseiller « recréez le prestataire » sur une simple panne de lecture de
  `public_tokens` pousserait à détruire une prestataire fonctionnelle.
  ⚠️ **Le nom ne part PAS vers le profil.** Ce champ est pré-rempli depuis `public_tokens.label`,
  qui vaut « Prénom Nom » dès qu'un `last_name` existe. Le renvoyer en `first_name` écrirait
  « Régina Dupont » dans le prénom en laissant `last_name` à « Dupont » : planning, « Bonjour … »
  du SMS et `/settings` afficheraient « Régina Dupont Dupont », sans aucun champ ici pour
  réparer. **Dette assumée** : `label` et `first_name` peuvent diverger au renommage — le
  renommage du profil reste à la page Équipe.
- ⚠️ **Le rapprochement lien ↔ profil se fait EN BASE, par le jeton** (`public_token_id`, posé
  par `/api/menages`) — jamais par comparaison de prénoms. `public_tokens.label` vaut
  « Prénom Nom » dès qu'un nom de famille existe : un accent, une casse, un renommage ou un
  homonyme rompait le rapprochement, et l'écran affichait « lien seul » sur une prestataire
  fonctionnelle, dont les rangs devenaient non modifiables.
- ⚠️ **Retirer un prestataire désactive la PERSONNE**, pas seulement le lien. Le moteur
  n'interroge jamais `public_tokens` : effacer le seul lien laissait le profil et ses liaisons
  actifs, et le cron continuait d'attribuer des ménages — d'office si elle était référente — à
  quelqu'un qui ne les verrait jamais. Le bien paraissait couvert et ne l'était pas.
- **Le rang se règle bien par bien**, avec « Suppléante » par défaut. Le cas réel est mixte
  (suppléante ici, référente ailleurs), et **on ne devient pas référente par accident** : le
  référent est assigné d'office, sans confirmation.
- **Poser une liaison rattrape immédiatement les ménages à venir sans personne.** Le cron le
  fait déjà à chaque cycle, mais jusqu'à **cinq minutes plus tard**, et rien à l'écran
  n'explique ce vide — le premier test humain réel est tombé exactement dedans : une référente
  venait d'être posée, son planning était vide, et il fallait deviner qu'il suffisait
  d'attendre.
  ⚠️ **Seulement les ménages à venir, et seulement `unassigned`** : jamais le passé (réécrire
  l'histoire attribuerait à quelqu'un un travail qu'il n'a pas fait, et l'attribution des avis
  suit cette assignation), jamais un `orphaned` (quelqu'un a refusé), jamais un
  `assigned_by='manual'` (l'hôte a tranché), jamais un ménage déjà assigné.
  ⚠️ Le rattrapage vise **qui est de garde CE JOUR-LÀ**, pas la personne dont on enregistre la
  fiche : si quelqu'un d'autre est assigné d'office sur ce bien, c'est lui qui prend les ménages.
  ⚠️ Depuis le lot 3.3, **chaque ménage est décidé par la garde de son jour** : la version
  précédente écrivait le même prestataire — le rang 1 — sur tous les ménages à venir, quelle que
  soit leur date, si bien qu'une attitrée du week-end héritait des ménages du mardi. Les
  propositions qu'il pose sont **notifiées ici ou nulle part** : le cron ne repassera pas dessus.
- **Un bien qui n'a plus PERSONNE D'OFFICE est signalé, pas bloqué** — à l'écran avant
  d'enregistrer, et par le serveur dans `sans_referent` (nom de clé conservé : c'est le contrat
  du front). Ses ménages y seront **proposés**, et ne resteront sans personne que si nul ne
  répond — l'ancien message « naîtront non assignés » était devenu faux.
- **Les biens retirés sont désactivés, pas supprimés** : une liaison supprimée emporterait la
  trace de qui intervenait, alors que les ménages passés la référencent.
- La carte d'un lien **sans profil** (créé avant ce lot) porte « ⚠ lien seul — aucun ménage
  assignable ». C'est le cas du token de Tiphaine, identité historique inchangée.

### Qui fait le ménage (lot 3.3, 4 septembre 2026 — la garde du jour décide)

`property_cleaning_providers (property_id, provider_id, rang, weekdays, requires_ack, active)`
dit qui intervient sur quel bien. **Ce n'est plus le rang qui décide**, c'est la **garde du
jour** (§12) : `deciderParGarde(bien, date)` retient les personnes **attitrées ce jour-là**
(`weekdays`) et **disponibles** (RRULE + exceptions), classées par rang croissant.

⚠️ **Règle d'engagement : `requires_ack`, pas le rang** (§12.3).
- `requires_ack = false` → elle **PORTE** le ménage d'office, il naît `accepted` ;
- `requires_ack = true` → elle reçoit une **PROPOSITION** (modèle parallèle).

⚠️ **L'invariant de la porteuse** (§12.4) : *le ménage est porté par la première candidate qui
n'a rien à confirmer, et proposé à celle qui est de garde ce jour-là.* Le cas réel de
Bagnères : Régina (tous les jours, d'office) **porte**, la seconde (week-end une semaine sur
deux, doit confirmer) est **sollicitée** — le samedi « on » seulement. Le samedi « off » et le
mardi, Régina porte seule et **rien n'est proposé**.

⚠️ **RENVERSÉ LE 29 NOVEMBRE 2026 (décision de Thierry, docs/specs/spec-menages-mode-et-rang.md) :
le rang compte pour toutes.** Quand une porteuse d'office existe, seules les candidates à
confirmer classées **avant** elle (rang strictement plus petit) sont sollicitées à côté ; à rang
égal, d'office gagne. Le cas de Bagnères ci-dessus s'écrit désormais seconde rang 1, Régina
rang 2. Le paragraphe suivant est gardé pour l'histoire de la décision.

⚠️ **La file de proposition, ce sont les candidates qui doivent confirmer** — pas seulement
celles placées avant la porteuse. Lire « proposé à la première du classement si différente » au
pied de la lettre ne proposait plus jamais rien sur le seul cas réel du dépôt (Régina est rang 1
ET d'office) : proposition et escalade seraient nées mortes.

⚠️ **ON NE PROPOSE QU'AUX LIAISONS DONT LES `weekdays` SONT RÉGLÉS** (décision du
4 septembre 2026, **à revoir au lot 3.5** — spec §12.9c). `weekdays` vide vaut « tous les
jours », donc sans cette restriction toute liaison « à confirmer » recevrait un SMS **par
départ**, pour des jours qu'elle n'a jamais déclaré prendre — et aucun écran ne permet encore
de les régler. La restriction ne porte **que** sur la proposition : la porteuse d'office n'est
pas concernée (elle ne confirme rien), et Régina, sans `weekdays`, porte comme avant.
⚠️ Pour un ménage déjà en base, l'alerte est **bornée à la fenêtre de proposition** — c'est une
garde anti-rejeu, pas un confort : ces ménages restent `unassigned` par conception et repassent
donc dans la boucle toutes les cinq minutes, or `reportIncident` n'anti-spamme que l'**envoi** et
insère une ligne `automation_incidents` à tous les coups (~860 lignes/jour pour trois biens —
exactement la boucle d'écriture que la sonde `table_growth` existe pour attraper).
⚠️ L'alerte part **aussi pour un ménage déjà en base**, pas seulement à la création : un départ
lointain devenu proche, un congé posé depuis, une restriction introduite après — sans quoi le
ménage restait sans personne et sans le moindre signal jusqu'au jour du départ, contre ce que la
spec et le guide promettent. Un départ **encore lointain**, lui, n'alerte pas : on ne signale un
manque de réglage que quand il commence à compter.
⚠️ Quand cela laisse un ménage que **personne ne porte**, l'hôte **est alerté** avec ce motif :
le silence porte sur le SMS, pas sur un logement sans personne. Statut `unassigned`, jamais
`orphaned` — le jour où les jours sont réglés, le rattrapage reprend le ménage tout seul.

⚠️ **La proposition est posée À L'APPROCHE DU DÉPART** (`JOURS_PROPOSITION = 7`), jamais à la
création d'un départ lointain. Une proposition expire en 48 h : posée six mois à l'avance, elle
serait morte avant le séjour, la file serait épuisée, et la responsable du jour n'aurait plus
jamais l'occasion de prendre ce ménage. C'est **aussi** la garde d'envoi de masse (REVIEW.md
règle 2) : le writer balaye J−30/J+180, et proposer à la création aurait envoyé un SMS par
réservation future de l'historique à la première activation d'un compte. Entre-temps, personne
n'est découvert : la porteuse a le ménage depuis sa création. Job : `poserPropositionsDues`.

⚠️ **L'escalade est automatique** — refus ou expiration : la candidate suivante du jour est
sollicitée, **en sautant celles que le journal connaît** (`declined`, `expired`). Sans cette
mémoire, on reproposerait à qui vient de dire non, toutes les cinq minutes. Quand la file est
épuisée, le ménage **reste chez sa porteuse** : l'escalade se termine d'elle-même. Le refus
escalade **dans le même update** que le refus lui-même — le calculer après laisserait le ménage
sans proposition, et `orphaned` avec une alerte, entre les deux écritures.

⚠️ **Un `orphaned` d'EXPIRATION est repris, un `orphaned` de REFUS ne l'est pas.** Ce qui les
distingue n'est pas le statut mais le **verrou** : un refus pose `assigned_by = 'manual'` — une
décision humaine, qu'on ne rouvre pas ; une expiration ne le pose pas — le silence n'est pas une
décision. Trouvé en review : exclure `orphaned` de la pose différée arrêtait l'escalade dans le
seul cas où elle compte (bien sans personne d'office, deux candidates, la première ne répond
pas — la seconde n'était jamais sollicitée, et rien ne ressuscite ce statut ailleurs).

⚠️ **Le refus pose la porteuse d'office MÊME quand il n'y a personne à solliciter.** Sortir dès
qu'aucune proposition n'est possible jetait ce repli — et depuis la restriction sur les jours
attitrés, c'est le cas de **tous** les biens en production tant que le lot 3.5 n'existe pas. Le
refus partait alors en `orphaned` + verrou `manual` : plus aucun chemin ne reprend ce ménage (ni
le writer, ni la pose différée, ni le rattrapage), et le logement reste sans personne pour
toujours avec une candidate d'office juste à côté. Trouvé en review.

⚠️ **Le refus pose AUSSI la porteuse d'office quand il y en a une.** Sur un ménage que personne
ne porte alors que la garde du jour désigne quelqu'un en `requires_ack = false` — l'hôte vient
de la lier, ou son congé s'est terminé — n'écrire que la proposition laissait `provider_id` nul :
la candidate d'office ne le recevait jamais, et le rattrapage du writer sautait la ligne
puisqu'une proposition y est posée.

### Congés, exceptions, règles — la précédence à quatre étages (15 sept. 2026)

Une personne est disponible un jour donné selon cet ordre, et il ne se discute pas :

| Rang | Ce qui tranche | Effet |
|---|---|---|
| **1** | un **congé** (`conges_plages`) couvre le jour | **absente** — et le jour sera **verrouillé** à l'écran (lot 2b) |
| **2** | une **exception** (`provider_availability_exceptions`) pour ce jour | ce qu'elle dit, dans les deux sens |
| **3** | une **règle** (`provider_availability_rules`) couvre le jour | disponible |
| **4** | **aucune règle** active | disponible |

⚠️ **Les étages 2, 3 et 4 sont inchangés depuis le lot 3.1.** Le congé s'ajoute **au-dessus** :
un appelant qui ne passe pas `conges` obtient exactement le verdict d'avant.

### L'écran hôte : le calendrier EST le formulaire (lot 2b, 15 sept. 2026)

`apps/menages/prestataires.html` ne montre plus une liste de règles et un champ date, mais un
**calendrier sur un an glissant** — c'est là que « verrouillé » cesse d'être une promesse.

- **Un clic bascule un jour, un glissé bascule la plage**, et le sens est celui du **jour d'où
  part le geste** — pas de la plus petite date. ⚠️ La première version échangeait les bornes avant
  de calculer le sens : un glissé de **vendredi vers mercredi**, mercredi étant déjà rouge,
  repassait les trois jours en **vert** et effaçait l'absence du mercredi. L'inverse exact du
  geste. Le survol filtre comme l'appui (ni passé, ni congé), sinon la sélection s'étire bien
  au-delà de ce qui va changer.
- ⚠️ **AUCUNE capture de pointeur** (`setPointerCapture`), et c'est le contraire d'un oubli. La
  capture retargette tous les événements suivants vers l'élément capturant, `pointerover` compris :
  `e.target.closest()` rendrait toujours la case de départ, et un glissé de trois jours n'en
  basculerait qu'un. **jsdom n'implémente pas cette méthode** — le test passait donc sur un faux
  vert, dans le fichier même qui dit vouloir les fermer. Un test lit désormais le source pour
  interdire tout appel vivant : c'est le seul cas où un DOM ne peut pas aider.
- **Un jour vert peut l'être pour deux raisons** — la récurrence le couvre, ou il a été réglé à la
  main. Le **point** les distingue ; sans lui, retirer une récurrence laisserait des jours
  inexplicables. Et recliquer un jour réglé à la main **le rend à la récurrence** : on retire
  l'exception au lieu d'en empiler une redondante.
- **Les jours d'un congé sont verrouillés** : barrés, hors du parcours clavier, insensibles au
  clic, et leur infobulle dit *comment* les libérer — supprimer le congé. Un écran qui bloque sans
  dire par où sortir envoie chercher un bouton qui n'existe pas.
- **Semaine A / Semaine B** : le bouton « Une semaine sur deux… » dédouble la ligne des sept jours.
  L'**ancrage est écrit** sous les lignes (« Cette semaine est une semaine A — du … au … (n° 38) »)
  et **la lettre est rappelée à gauche de chaque semaine du calendrier**. Sans ça, « une semaine
  sur deux » ne désigne rien : la règle s'ancre sur le jour du clic, une date que personne ne voit,
  et deux prestataires réglées à quinze jours d'écart travaillent les semaines opposées sans
  qu'aucun écran ne l'explique.
- **Revenir à « toutes les semaines » garde la semaine A**, et l'écran le dit. Fusionner les deux
  lots aurait inventé un rythme que personne n'a réglé.
- ⚠️ **Chaque geste verrouille le bloc pendant son écriture.** Sur un calendrier, deux clics
  rapides partent en parallèle : sans ce verrou, la seconde écriture se calcule sur un état que la
  première vient de changer, et le résultat dépend de l'ordre d'arrivée des réponses.
- ⚠️ **Une récurrence s'enregistre en REMPLAÇANT : on retire, puis on pose.** L'inverse laisserait,
  sur une panne au milieu, deux récurrences actives qui s'additionnent — le moteur unit les règles,
  et elle serait disponible les jours des deux. **L'échec du retrait est lu sur les trois chemins**
  (enregistrement, bascule A/B, inversion) : deux d'entre eux l'ignoraient, ce qui produisait
  exactement la situation que l'ordre retirer-puis-poser existe pour empêcher.
- ⚠️ **On retire TOUTES les règles actives, y compris celles qu'on ne sait pas relire.** Le serveur
  rend `jours: null` pour une règle d'un format que `lireRrule` n'interprète pas (`FREQ=DAILY`
  écrite à la main). Ne retirer que les lisibles faisait du « remplacement » une **addition** : la
  règle opaque restait active, invisible, sans issue par l'interface. L'écran la **compte et le
  dit** plutôt que de prétendre qu'il n'y a aucune règle.
- ⚠️ **Les règles multiples FUSIONNENT à l'affichage.** L'écran d'avant posait autant de règles
  qu'on cliquait sur « Ajouter » : une prestataire peut porter « tous les lundis » **et** « tous
  les samedis ». N'en montrer qu'une donnait un écran qui se contredit — les cases disaient lundi,
  le calendrier peignait aussi les samedis — puis le premier clic retirait tout et ne reposait que
  la ligne affichée. Les samedis disparaissaient en silence.
- ⚠️ **« Cette semaine est une semaine A » est vrai PAR CONSTRUCTION** : A est *le lot qui couvre
  la semaine en cours*, pas « la première règle par ordre d'ancrage ». Avec l'ancienne définition,
  vider la ligne A faisait remonter B et la phrase changeait de lettre sans que personne ne l'ait
  demandé. Inverser échange donc les **ancrages** des deux lots — le contenu des deux lignes
  s'échange, on ne renomme pas une étiquette.
- ⚠️ **Le mode « une semaine sur deux » survit à l'absence de règle.** Sans drapeau d'écran, le
  bouton ne posait rien quand aucun jour n'était coché, donc le mode n'était pas déductible, donc
  l'écran repeignait une ligne simple : il paraissait mort — et c'est le parcours d'une prestataire
  qu'on vient de créer.
- ⚠️ **Un échec pendant un glissé s'annonce et arrête.** Sur un 503 au milieu d'une plage de dix
  jours, poursuivre laissait l'hôte devant un calendrier à moitié basculé, sans un mot.
- ⚠️ **`lireRrule` est ce qui permet de recocher les cases sans qu'une RRULE atteigne l'écran.**
  La règle du §2 interdit qu'une chaîne descende vers le client ou en remonte ; le serveur relit
  donc la sienne et rend `jours` / `cadence` / `ancre`. Le libellé est pour l'œil, ceci est pour
  les cases. ⚠️ **Les deux conventions de jours diffèrent** : `rrule` compte **lundi = 0**
  (RFC 5545), l'application **dimanche = 0** (`getUTCDay()`, `weekdays`). Confondre les deux
  décale toute la semaine d'un cran, en silence.
- **Éprouvé dans un vrai DOM** (`tests/prestataires-calendrier-dom.test.js`, jsdom) : verrouillage,
  clic, glissé, retour à la récurrence, lettres A/B, et l'absence de toute RRULE dans les échanges.
  ⚠️ jsdom n'implémente pas `PointerEvent` — les tests dispatchent l'événement par son **type**,
  ce que la page écoute réellement.

### La fiche V5 : le calendrier se touche, et le SENS vient du serveur (14 oct. 2026)

Étape 1 de la reprise des derniers gestes de `apps/menages/prestataires.html` dans
`pages/menages.html`. Le calendrier deux mois de la fiche était **en lecture** ; il bascule
désormais un jour au clic — poser une absence pour elle, ou la remettre au travail.

- ⚠️ **`/api/disponibilites` rend `jours[].sans_exception`** : ce que le jour vaudrait **si on
  retirait son exception**, calculé par le même `estDisponible` que `dispo`. C'est lui qui décide
  du geste — **retirer** l'exception quand la récurrence dit déjà ce que l'hôte veut, **poser**
  sinon. Sans ce champ, l'écran pose toujours : un aller-retour laisse une exception redondante,
  le jour reste figé « à la main », il survit au retrait de la récurrence, et plus rien ne
  l'explique. L'ancien écran évitait ce défaut en **recalculant la précédence côté client** —
  exactement ce que la V5 s'interdit (une seconde implémentation finit par contredire le moteur).
- **Les congés comptent dans `sans_exception`** : ils priment sur tout, exception comprise. Un
  jour sous congé vaut donc `false` des deux côtés, et son bouton est inerte — la donnée dit la
  même chose que l'écran.
- **`jours[].exception` sort avec son `id`** : `retirerException` n'accepte qu'un identifiant.
  Sans lui, le second clic ne pourrait qu'empiler l'exception contraire.
- ⚠️ **`poserException` repose `created_at` à chaque écriture.** L'upsert remplace une ligne
  existante : sans cela, corriger aujourd'hui une absence qu'elle a déclarée il y a deux semaines
  gardait la date de SA déclaration, et la fiche affichait « Réglé par vous » avec la date de
  l'autre. La ligne porte UNE décision, et sa date est celle de cette décision.
- **Deux traces, le même en-tête** (demande de Thierry) : « Réglé par elle · date » et « Réglé par
  vous · date », au-dessus de la section. Elles lisent les règles **et** les exceptions — depuis
  que le calendrier se touche, le geste le plus courant de l'hôte est une absence ponctuelle, et
  une trace qui ne lirait que les récurrences resterait muette après dix clics. ⚠️ **Elle ne dit
  pas QUI** : les deux tables portent `source`, pas d'auteur — un délégué apparaît donc comme
  « vous ». Seule la visibilité nomme le sien (`updated_by`). ⚠️ **Et le plancher du serveur porte
  sur la DATE de l'exception, pas sur celle du geste** : un geste de l'an dernier sur une date à
  venir compte dans la trace, un geste d'hier sur une date vieille d'un mois n'y est pas —
  approximation assumée, ce qui intéresse l'hôte vit dans le futur.
- **44 px de cible au doigt** (demande de Thierry) : au téléphone, les deux mois s'empilent en
  pleine largeur et chaque case prend sa part — 48 px mesurés sur 390 px. Une cible de 32 px avec
  4 px de gouttière fait rater le jour voisin, et **une absence posée sur le mauvais jour ne se
  voit pas** : elle se découvre quand personne ne vient.
- **« Corriger pour elle » reste** tant que la récurrence A/B ne se règle pas ici (étape 2) : le
  retirer fermerait le seul chemin vers elle.

**Et elle le voit dans son application, sans SMS** (décision de Thierry) : le point du calendrier
de la PWA marque désormais les exceptions des **deux** sources, et le titre dit laquelle —
« Absence posée par votre employeur » / « Venue demandée par votre employeur ». ⚠️ **La phrase vient
du SENS de l'exception (`available`), pas de l'état final du jour** : `jourTravaille` porte une
couche d'affichage qui rend « travaillé » tout jour portant un ménage, et choisir la phrase dessus
annonçait « Venue demandée » sur un jour où l'hôte venait de poser une **absence** — pendant que la
feuille du même jour disait l'inverse (constat de la revue de fc6c27d). Il ne marquait que
les siennes : un jour réglé par l'hôte s'éteignait comme un jour ordinaire hors de ses jours
habituels, sans aucune marque. **Un seul point pour les deux** — deux points de sens différent
dans 44 px, c'est un point qu'on ne sait plus lire — et la feuille du jour dit la phrase entière,
comme elle le faisait déjà.

⚠️ **ON NE RETIRE QUE LES GESTES DE L'HÔTE** (constat de la revue de fc6c27d). Défaire une absence
que la **prestataire** a déclarée supprimerait sa ligne : le jour redeviendrait un jour ordinaire de
sa récurrence — sans point, sans phrase, sans SMS — et elle n'apprendrait **nulle part** qu'on
l'attend. C'est pourtant le geste qui compte le plus : *« je sais que tu t'es déclarée absente,
viens quand même »*. On **pose** donc une exception `source: 'hote'` par-dessus la sienne, au prix
d'une exception que la récurrence dirait déjà — **la trace vaut mieux que la pureté**. Rien ne
s'empile pour autant (contrainte SQL sur `provider_id, date`) et le cycle converge : poser,
reposer l'absence, puis retirer rend le jour à sa récurrence.

⚠️ **La table de vérité du clic vit dans `shared/presta-etat.js`** (`gesteDuJour`), comme celle des
jours confiés — éprouvée sans DOM par `tests/presta-etat.test.js`. La revue l'a relevée : quatre
sorties pour un seul clic, et rien ne les couvrait. C'est aussi la divergence entre le rendu et le
clic qui avait déjà inversé un geste sur une liaison vierge (re-revue de e528ca1).

⚠️ **`poserException` borne ses dates comme `poserConge`** (J−30 → J+400). `lire()` ne rend les
exceptions que depuis `jourMoins(30)` : une exception posée plus tôt était insérée avec succès,
n'apparaissait dans aucune réponse, et `retirerException` — qui n'accepte qu'un `id` — devenait
inatteignable. Une ligne indélébile, créée par un geste qui annonce « enregistré ». La garde ne
vivait que dans l'écran, **en heure locale du navigateur** : un hôte à UTC−8 à 18 h est déjà le
lendemain à Paris.

### L'écran prestataire : « Mes jours de travail » (lot 2b, 15 sept. 2026)

`apps/menages/public.html`, onglet **« Mes jours »**. Le même calendrier sur un an glissant que
côté hôte, mais réécrit pour un pouce, un téléphone et une personne qui n'a pas de seconde chance :
un geste qui part de travers ne se rattrape pas d'un Ctrl-Z.

- **Trois cartes, dans cet ordre** : *Mes jours de travail* (ses règles, en lecture), le
  **calendrier**, puis *Je serai absente plusieurs jours* (le congé en plage, et la liste des
  siens). Elle voit d'abord ce qui est convenu, ensuite ce qu'elle peut en retirer.
- ⚠️ **ELLE RÈGLE SES JOURS HABITUELS ELLE-MÊME — décision inversée le 15 septembre 2026.**
  La première version les gardait à l'hôte seul (« c'est l'organisation du travail, pas une
  déclaration d'absence ») et n'affichait que des pastilles mortes. Thierry a tranché l'inverse :
  les **cases à cocher** sont dans « Mes jours », et `api/menages-public.js` expose `poserRegle` /
  `retirerRegle`, gardés par le même `self_availability: 'write'` que ses absences. Les lignes
  **A/B** y sont réglables avec leur ancrage (« Cette semaine est une **semaine A** », plus le
  bouton qui l'inverse), et la lettre revient à gauche de chaque semaine du calendrier.
  ⚠️ **Sans le droit d'écriture, les cases restent VISIBLES mais figées** : les cacher lui ferait
  croire qu'elle n'a aucun jour habituel.
### Le pendant de l'inversion : l'hôte l'apprend (15 sept. 2026)

La décision de lui donner la main sur ses jours ouvrait une dette qui **n'était pas technique** :
elle peut se retirer d'un jour sur lequel l'hôte compte, et rien ne l'en prévenait. *La garde
d'avant n'était pas un verrou de code, c'était cette décision-là.* Trois pièces la ferment.

⚠️ **AUCUNE RÈGLE VEUT DIRE « DISPONIBLE TOUS LES JOURS », PAS « AUCUN JOUR ».** C'est l'étage 4
de la précédence, et la première version du résumé l'avait **inversé** — donc le message disait
l'inverse de la réalité sur les **deux gestes les plus fréquents** :
- **premier réglage** (aucune règle → le samedi) : elle se retire **six jours sur sept**, et l'hôte
  lisait « elle se déclare disponible le samedi ». Pire : `perdus` était vide, donc **aucun ménage
  proposé n'était repris** — le trou que ce lot existe pour fermer restait ouvert *sur le cas
  nominal*, puisque aucune prestataire n'a de règle en production ;
- **tout décocher** : elle devient disponible 7/7, et l'hôte lisait « elle ne travaille plus le
  lundi, le mardi et le mercredi ».

Un lot **sans ligne** vaut donc la semaine entière. ⚠️ Mais des règles **toutes illisibles** ne sont
pas « aucune règle » : `regleCouvre` rend `null`, le moteur les compte, et l'ensemble vide est alors
juste. On distingue l'absence de **ligne** de l'absence de **jour lisible**. Et « les sept jours
cochés » vaut « aucune règle » : les distinguer annonçait un changement de rythme à qui venait
simplement de cocher ses sept cases.

- **On le dit en JOURS, pas en règles** (`lib/cleaning/changement-regles.js`). « Règle #a4f2
  désactivée » ne dit rien à personne : l'hôte ne sait pas ce qu'il a perdu. On compare les
  **jours couverts** avant et après, jamais les lignes de la table → « **Lola ne travaille plus le
  samedi à partir du 16 septembre 2026.** »
- ⚠️ **La perte se dit AVANT le gain** : c'est elle qui demande un geste. Et un jour **gagné** ne
  promet pas de travail — on le dit explicitement, parce que `weekdays` (ce que l'hôte confie) et
  la récurrence (où elle est) sont deux filtres distincts.
- ⚠️ **On se TAIT quand rien n'a changé, et c'est une décision.** L'écran renvoie tout le réglage à
  chaque geste : rouvrir l'onglet et recocher le même jour produit une écriture sans changement
  réel. Alerter dessus apprendrait à l'hôte à ignorer ces messages — et *c'est précisément celui-là
  qu'il ne faut pas apprendre à ignorer*. Même raison pour la **cadence seule** qui bouge : ce
  n'est pas une perte de couverture, on ne nomme donc aucun jour perdu.
- ⚠️ **Un seul message par personne et par jour.** Elle coche ses jours un par un : cinq cases
  produiraient cinq alertes pour un seul changement. Le message du jour **s'agrège** au lieu de se
  dupliquer ; le lendemain, un nouveau changement se dit.
- **Le moteur reprend les PROPOSITIONS, jamais les engagements**
  (`lib/cleaning/apres-changement-regles.js`). Un ménage `accepted` ne bouge pas : *un engagement
  ne se défait que par un humain* — elle a dit oui, quelqu'un compte dessus, et l'alerte de refus
  couvre déjà ce cas. Ni un `assigned_by: 'manual'` (le verrou de l'hôte), ni un ménage déjà porté
  par quelqu'un d'autre.
- ⚠️ **On ne recalcule pas, on REND LA MAIN.** `offered_to` et le statut repassent à zéro :
  `sync-menages-entite` réévalue à chaque cycle tout ménage sans porteur, sans offre et sans
  verrou, avec sa garde d'engagement, son escalade et sa mémoire des refus. Recopier
  `deciderParGarde` ici aurait fait un **second moteur** — la faute que ce dépôt a déjà payée.
- ⚠️ **La reprise est CONDITIONNELLE** (`.eq('offered_to', …).is('provider_id', null)` dans
  l'`update`) : entre la lecture et l'écriture, elle a pu **accepter** depuis son téléphone. Sans
  cette condition, on effacerait une acceptation qui vient d'arriver.
- **Et la TRACE reste** : `provider_availability_rules.source` (migration du 15 sept., table alors
  **vide** — 0 ligne, donc aucune requalification). La fiche affiche « ✎ Jours modifiés par elle
  depuis son application, le … ». *Une notification se rate — SMS non lu, e-mail classé ; la trace,
  elle, reste.* L'hôte qui découvre un trou de garde dans trois semaines remonte à la cause sans
  dépendre d'un message qu'il n'a plus. Affichée **seulement si c'est elle** : « modifié par vous »
  n'apprend rien, et une mention permanente s'apprend à ne plus se lire.
- **Le canal est celui qui existe** (`alertReglesModifiees`, jumelle d'`alertMenageRefuse`) : une
  ligne dans les tâches de l'hôte, **qui reste**, plus l'envoi SMS/e-mail configuré, **qui peut se
  rater**. Les deux, parce qu'un SMS non lu ne doit pas effacer l'information.
- ⚠️ **La ligne de tâche porte un `book_id` SYNTHÉTIQUE** (`prestataire:<id>`). Sans lui elle
  n'existait **pour personne** : `apps/agent-ai/messagerie.html`, le seul écran qui rend
  `agent_tasks`, écarte les lignes sans booking dans ses **deux** chemins — tout en les comptant
  dans `pendingTasks`. L'hôte lisait « · 1 à traiter » et ne trouvait la tâche nulle part. C'est la
  première tâche du dépôt sans réservation, et le rendu ne le prévoyait pas.
- ⚠️ **L'agrégation AGRÈGE, elle n'écrase pas.** La première version **remplaçait** le résumé :
  elle retire le samedi, le message part ; elle retire le dimanche, et le samedi **disparaissait**
  du message. « Un seul message par jour » ne doit pas vouloir dire « un seul changement par jour ».
  La tâche repasse aussi à `pending_validation` — sinon le second changement s'écrivait dans une
  ligne déjà classée — et **on renotifie** : l'envoi n'était fait qu'à l'insert.
- ⚠️ **Le marqueur du jour est en heure de PARIS**, comme la date affichée. En UTC, entre minuit et
  2 h l'été, il portait **la veille** : deux alertes pour une même soirée, ou une agrégation
  par-dessus la journée précédente.
- ⚠️ **`maybeSingle` remplacé par `.order().limit(1)` + lecture de l'erreur.** Il lève en PGRST116
  dès qu'il y a deux lignes — course, ou panne — et l'erreur non lue se déguisait en « aucune
  ligne » : on insérait alors une ligne de plus à **chaque** appel du jour. Même piège que sur
  `conges_plages`, déjà payé.
- ⚠️ **On compte ce qui a RÉELLEMENT bougé** (`.select('id')` sur l'update). Sans lui, la garde
  conditionnelle protégeait bien la base — elle a pu accepter entre-temps — mais on comptait quand
  même la reprise : l'hôte lisait « 1 ménage repris, à réattribuer » sur un ménage qu'elle venait
  d'accepter, et le confiait à quelqu'un d'autre. **Deux personnes sur le même départ.** *La garde
  protégeait la base et le message la contredisait.*
- ⚠️ **On INFORME avant de reprendre**, et la boucle est **bornée** (`MAX_REPRISES`). Cette
  fonction est attendue avant la réponse, dans une fonction serverless qui peut être coupée : si
  la coupure tombe au milieu, mieux vaut l'information partie et la reprise à moitié faite que
  l'inverse — une reprise sans annonce laisse l'hôte devant des ménages rendus au moteur sans
  savoir pourquoi, et son geste suivant (retaper la même chose) ne dirait plus rien puisque
  `avant === apres`. **Le silence serait alors définitif.**
- ⚠️ **Limite connue : sans bien, pas d'envoi.** `sendAlertNotifications` lit la configuration
  d'alerte **par bien** ; un changement de règles concerne la personne. On attache le message au
  bien d'un ménage repris — là où l'hôte a quelque chose à faire — et à défaut à l'un des siens.
  La ligne de tâche, elle, est posée dans tous les cas.

**Dette restante, non fermée ici** : un ménage **déjà accepté** sur un jour qu'elle vient de
retirer reste le sien, et ses deux onglets se contredisent — « Mes jours » peint le jour en rouge,
« Planning » lui montre le ménage. C'est le choix assumé (un engagement ne se défait que par un
humain), mais l'écran ne l'explique pas encore.
- ⚠️ **UN SEUL ALLER-RETOUR POUR TOUT LE RÉGLAGE** (`reglerMesJours`), et c'est une correction de
  review. La première version exposait `poserRegle` / `retirerRegle` et l'écran enchaînait
  « retirer tout, puis reposer » : **le réseau d'un téléphone coupe au milieu**, le retrait passe,
  la pose non, et **toutes ses règles disparaissent** — donc « aucune règle active », donc
  **disponible tous les jours** (étage 4 de la précédence), l'inverse exact de ce qu'elle
  demandait — pendant que l'écran annonçait une panne serveur. Un seul appel retire au client la
  possibilité d'être interrompu au milieu.
- ⚠️ **ON INSÈRE AVANT DE DÉSACTIVER, et l'ordre est la garde.** L'inverse laisse zéro règle si la
  seconde moitié échoue. Dans cet ordre, un échec laisse l'ancien **et** le nouveau actifs : elle
  est disponible sur l'union, ce que l'écran **affiche fidèlement** et que le geste suivant
  corrige. *Entre deux états dégradés, on choisit celui qui se voit et qui ne dit pas le contraire
  de ce qui s'est passé.* Et la désactivation vise les **id** relus, jamais un filtre
  `active = true` — qui emporterait ce qu'on vient d'insérer.
- ⚠️ **Le plafond et la lecture sont LA MÊME borne** (`MAX_REGLES_ACTIVES`). La première version
  plafonnait à 100 en ne lisant que 50 : entre les deux, l'écran ne voyait que la moitié des
  règles, le remplacement redevenait une **addition**, et les règles au-delà restaient actives —
  invisibles, appliquées par le moteur, sans issue par l'interface. Le plafond décrivait
  exactement le danger qu'il n'écartait pas.
- ⚠️ **Les cases se verrouillent pendant l'envoi.** Sans ça, une seconde tape partait dans un
  `return` **muet** : le navigateur avait coché la case, la requête ne partait pas, le repeint la
  décochait — et le message affichait « ✓ » pour le geste précédent. *Une case grisée ne ment pas ;
  un retour muet, si.*
- ⚠️ **La phrase « vous êtes comptée disponible tous les jours » est REVENUE**, mais seulement
  quand elle est vraie (zéro règle active) et sous des cases visibles. Elle avait été retirée
  parce qu'elle était le seul contenu de la carte sur un profil vierge ; mais depuis que les cases
  s'écrivent, **tout décocher est le geste le plus lourd disponible ici**, et c'est la seule ligne
  qui dit ce qu'il veut dire. La retirer et rendre les cases écrivibles dans le même commit était
  la combinaison malheureuse.
- ⚠️ **Cocher un jour ne suffit pas à en recevoir du travail, et l'aide le taisait.** Deux filtres
  distincts décident : `weekdays` dit quels jours l'hôte lui **confie** un bien, la récurrence dit
  quels jours elle **est là**. Elle coche le mardi, l'écran le peint vert, et elle n'aura jamais un
  ménage le mardi. C'est le geste naturel de qui veut plus de travail — l'aide le dit maintenant.
- ⚠️ **La validation vit dans `lib/cleaning/regles.js`, partagée avec `api/disponibilites.js`.**
  Deux endpoints écrivent maintenant la même chose ; recopier la validation aurait produit deux
  règles pour un seul objet, et ce dépôt a déjà payé trois fois le prix de la copie qui devient
  plus permissive que l'original. Un test **lit le source** des deux fichiers pour l'exiger — une
  divergence future ne se verrait pas autrement, chacun restant juste de son côté.
  ⚠️ En déplaçant `libelle`, les noms de jours ont failli passer au **pluriel** : un libellé est
  **stocké**, le changer aurait fait diverger les règles neuves des anciennes sans que personne
  l'ait demandé.
- **Deux mois à la fois**, côte à côte au-delà de 680 px, empilés en dessous — donc empilés sur un
  téléphone, où cet écran vit le plus. La borne de navigation suit : le dernier pas utile est
  `DISPO_MOIS - 2`, sinon le second mois sortirait de l'horizon d'un an que le serveur accepte.
- ⚠️ **Le texte « Aucun jour habituel n'est réglé… » est RETIRÉ.** Sur un profil vierge — et
  **aucune prestataire n'a de règle en production**, vérifié sur les six — c'était le seul contenu
  de la carte : ça se lisait comme un écran qui n'a pas fini de charger.
- ⚠️ **Le mode « une semaine sur deux » survit à l'absence de règle** (`forceAlternee`). Sans ce
  drapeau, basculer en quinzaine sans aucun jour coché ne posait rien, donc l'écran repeignait une
  ligne simple : le bouton paraissait mort. C'est le parcours de **tous** les profils aujourd'hui.
- ⚠️ **La légende explique le point** (« le point = choisi à la main »). La maquette portait quatre
  entrées, l'écran n'en avait que trois : le point était dessiné et jamais expliqué.
- ~~Une tape, pas un glissé~~ — **le glissé existe depuis le 1er octobre 2026, derrière un appui
  long** (voir « Glisser sur le calendrier », en fin de fichier). Une tape courte ouvre toujours
  la feuille du jour ; le défilement n'est retenu que pendant une sélection. Cibles tactiles de
  44 px minimum.
- ⚠️ **Elle ne défait que ce qu'elle a déclaré.** Une absence de `source: 'hote'` ne se retire
  pas : l'écran refuse le geste et **dit pourquoi** plutôt que de partir chercher un 409. Un jour
  de congé est verrouillé (`tabindex="-1"`). ~~Un jour qu'elle ne travaille déjà pas n'appelle
  personne~~ — **tombé le 1er octobre 2026** : un jour de repos se rend disponible pour ce
  jour-là (fin de fichier).
- ⚠️ **Hors ligne, rien ne part, et l'écran le dit.** Le planning a une file d'attente ; une
  absence, non. La rejouer plus tard porterait sur un planning qui a bougé, et on ne peut pas
  annoncer « c'est enregistré » quand rien n'est parti.
- ⚠️ **Tout message survit au repeint** (`dire()`). Chaque écriture se termine par une relecture,
  donc par `peindreMesJours()` : sans drapeau, la phrase d'accueil effaçait dans la même seconde
  le « ✓ Absence enregistrée » qu'elle venait de déclencher. Elle touchait un jour, la case
  virait au rouge, et **aucun mot ne confirmait** — sur un téléphone c'est exactement le moment
  où l'on retouche pour être sûre, donc où l'on défait ce qu'on vient de faire. Trouvé par le
  test DOM, pas à la relecture.
- ⚠️ **Une panne ne s'affiche jamais comme « aucune absence »**, et une règle illisible ne peint
  pas le mois en vert : le cas prudent plutôt qu'un calendrier qui ment.
- **Éprouvé dans un vrai DOM** (`tests/pwa-mes-jours-dom.test.js`, jsdom, 24 tests) : le **vrai**
  script de la page est monté, pas une copie. ⚠️ jsdom n'implémente ni `matchMedia` ni
  `navigator.onLine` en écriture — les deux sont posés par le test, et le double **rejoue les
  effets du serveur**, pas seulement ses `ok` : un stub complaisant rendrait tout geste
  indétectable.

⚠️ **LE DÉFAUT QUI A FAILLI PARTIR EN PRODUCTION, ET CE QU'IL APPREND.**
`mesDisponibilites` (`api/menages-public.js`) rendait `{ id, label }` : le **libellé seul**,
ce qui suffisait tant que la PWA affichait une liste de phrases. Le calendrier, lui, lit
`jours`/`cadence`/`ancre`. Conséquence pour une prestataire qui a **au moins une règle active** :
mois entier peint en **rouge**, carte « Mes jours de travail » sans une seule pastille allumée, et
**plus aucune absence d'un jour déclarable** (`basculerMonJour` bute sur « Vous ne travaillez déjà
pas ce jour-là ») — une régression sur l'écran d'avant, où le champ date + « Déclarer » partait
toujours. Seul le congé en plage restait utilisable.

- **Pourquoi personne ne l'a vu.** Le seul profil qu'on regardait (Régina) n'a **aucune** règle,
  et sans règle tout est disponible : l'écran était juste. Le défaut n'existait que pour les
  profils qu'on ne testait pas.
- **Pourquoi les 20 tests étaient verts.** Le double du test DOM rendait la forme de
  `/api/disponibilites` (l'écran **hôte**), pas celle de `/api/menages-public`. *Un double plus
  riche que le serveur* — REVIEW.md règle 8, et le troisième épisode de cette famille dans ce
  dépôt. Pire : le test « une règle illisible ne peint pas le calendrier en vert » **assertait**
  un mois entièrement rouge ; la production était en permanence dans le cas dégradé, et un test
  le certifiait correct.
- **Pourquoi un test d'endpoint le garantissait.**
  `tests/menages-public-disponibilites.test.js` gravait
  `deepStrictEqual(regles, [{ id, label }])`. **Deux tests verts affirmaient deux contrats
  incompatibles.** Le contrat à tenir n'était pas « seulement id et label » — c'était « **la
  chaîne RRULE ne descend pas** » (§2 de la spec). Rendre de quoi **dessiner** une règle n'est pas
  rendre de quoi la **réécrire** : la forme sort, la chaîne non, et aucune action serveur ne la
  prend en entrée.
- **Correctif** : `lireRrule` côté PWA aussi, **la même projection** que l'écran hôte ; le double
  du test DOM passe désormais par `construireRrule`/`lireRrule`, donc il ne peut plus diverger de
  l'endpoint sans rougir ; et un test reproduit le cas de production — *avec* une règle, ses jours
  restent verts **et** déclarables.

### Deux canaux de notification, pas une déduction (point 3, 15 sept. 2026)

Jusqu'ici le canal se **déduisait** de la coordonnée : `notifier-prestataire.js` envoyait un SMS
s'il y avait un `phone`, un e-mail s'il y avait un `email`. Renseigner un numéro, c'était accepter
de le faire sonner — et **le seul moyen de ne pas notifier était d'effacer la coordonnée**, donc de
perdre le moyen de l'appeler.

`profiles.notify_sms` / `notify_email` (migration `2026-09-15-profiles-canaux-notification.sql`)
portent maintenant l'intention. **L'envoi exige les deux** : `canalOuvert(prof, canal)` =
coordonnée **ET** intention.

- ⚠️ **Défaut `true` des deux côtés, et c'est ce qui rend la migration sans effet.** Avec
  l'intention à `true` partout, « intention ET coordonnée » vaut exactement « coordonnée » — le
  comportement d'avant, pour chaque ligne déjà en base. Un défaut `false` aurait rendu muet, en
  silence, tout le personnel de ménage existant.
- ⚠️ **`!== false`, jamais `=== true`**, aux quatre endroits (notifieur, `api/menages`,
  `api/membres`, l'écran). Un champ absent — ligne d'avant la migration, `contacts=1` oublié,
  profil construit à la main — doit valoir **oui**. Le lire « non » rendrait muet par omission.
  C'est le défaut déjà payé sur `self_availability` : une case décochée par une panne, puis
  **gravée** au premier enregistrement.
- ⚠️ **À la modification, un canal absent du corps n'est PAS réécrit.** Le panneau réduit de
  certains écrans n'affiche pas ces cases : les reconduire à `true` rallumerait un canal que
  l'hôte avait coupé, au premier enregistrement fait depuis un autre écran. Absent = « je n'y
  touche pas ».
- ⚠️ **Seul un `false` explicite ferme un canal** (`false`, `"false"`, `0`, `"0"`). Tout le reste
  laisse ouvert : couper une notification est un geste, pas une interprétation.
- ⚠️ **L'intention se garde quand la coordonnée manque.** `notify_sms = true` sans numéro
  n'envoie rien ; le jour où l'hôte saisit le numéro, le SMS part. Écrire `false` faute de numéro
  aurait rendu muette une coordonnée ajoutée plus tard.
- **L'écran** (`apps/menages/prestataires.html`) : la case **suit ce qu'on tape** (défaut = les
  canaux qui ont une coordonnée), puis **se fige au premier clic** — un défaut qui s'applique
  après un geste n'est plus un défaut, c'est un écrasement : décocher « SMS » puis corriger une
  faute de frappe dans le numéro recochait la case. Une fiche existante arrive **figée** : son
  état vient du serveur, jamais d'un recalcul.
- **Ce qui est signalé, et ce qui ne l'est pas** : « coché sans coordonnée » est une promesse qui
  ne sera pas tenue → avertissement. « Coordonnée sans sa case » est le **but du lot** (garder un
  numéro pour l'appeler) → rien. Et **aucun canal ouvert** → avertissement séparé : l'assignation
  d'urgence sera muette.
- **Un seul point de passage** : `lib/cleaning/notifier-prestataire.js` est le seul chemin qui
  notifie une prestataire — vérifié en balayant tous les appels à `sendSms` / `sendPlatformEmail`
  du dépôt, pas supposé. (Leçon des six points de câblage des congés.)
- **Éprouvé** : `tests/cleaning-notifier.test.js` (les quatre combinaisons + un test de **câblage**
  qui lit le `select` — sans les colonnes, `undefined !== false` fait tout repartir comme avant et
  aucun test de comportement ne le verrait), `tests/membres-endpoint.test.js`, et
  `tests/prestataires-canaux-dom.test.js` (11 tests, vrai DOM : le réglage vit dans
  l'interaction, pas dans un corps de requête).

⚠️ **CE QUE LA REVIEW A TROUVÉ, ET QUI CONTREDISAIT L'INVARIANT CI-DESSUS.**
L'écran envoyait **toujours** l'état des deux cases à la création — y compris celui qu'il avait
lui-même déduit de la coordonnée. Une prestataire créée avec son **seul numéro** partait donc avec
`notify_email: false` **gravé** : le jour où l'hôte ajoutait son adresse — geste qui suffisait
avant ce lot — plus rien ne partait, et rien ne le disait. C'est le cas le plus fréquent : presque
personne n'a les deux coordonnées au moment de la création. Le serveur respectait la règle, l'écran
la défaisait en envoyant son **défaut** comme une décision.
**`canauxTranches()` n'envoie qu'un canal réellement touché** ; un champ absent laisse le serveur à
`true`, c'est-à-dire « quand tu auras la coordonnée, sers-t'en ». À la modification la question ne
se pose pas : la fiche arrive figée depuis le serveur, chaque case y porte déjà une décision.

⚠️ **Un avertissement permanent n'en est pas un.** Le formulaire vierge affichait « aucun canal
actif » avant la moindre frappe : vu à **chaque** création, il s'apprend à ne plus se lire — au
moment même où il compte. Il se tait aussi quand les cases sont **coupées** (lien sans profil) :
conseiller de saisir un numéro sur un écran où rien ne s'enregistre est un mensonge d'écran.

⚠️ **Le vérificateur de contrat lit 900 caractères de corps, et pas un de plus.**
`tests/contrat-front-api.test.js` retrouve un `JSON.stringify({…})` par regex bornée : au-delà,
l'appel n'est **pas retenu** et les contrôles de contrat de cet appel ne s'exécutent plus. Trois
lignes de commentaire ajoutées dans le corps de `create` l'ont fait passer à 1046 caractères — le
parcours de création n'était plus vérifié. Le défaut est bruyant, mais son message ne disait pas
la cause. Un test garde désormais le vérificateur lui-même (`les corps de POST restent LISIBLES`).
**Corollaire : les explications vont au-dessus de l'appel, pas dans le littéral.**

⚠️ **Et il a TROIS cécités, pas une.** (a) un corps de plus de 900 caractères ; (b) une fin de
littéral au-delà de la fenêtre de 1400 caractères ouverte depuis `fetch(` — donc un commentaire
placé **entre `fetch(` et `JSON.stringify`** y coûte plein tarif ; (c) un corps qui n'est pas un
littéral. Mesurer la seule longueur laissait deux portes ouvertes. Le test porte maintenant
d'abord une **contre-épreuve** — le lecteur retrouve-t-il encore les trois POST `/api/membres` de
la fiche ? — qui ne dépend d'aucune limite interne. Contre-épreuve de la contre-épreuve faite :
400 caractères ajoutés dans l'appel le plus serré (`update`, à 1047/1400) font bien rougir.
*Un vérificateur qui n'a rien lu doit échouer, pas se taire.*

### La notification d'abord, le SMS en secours (PWA lot 3, 18 nov. 2026)

Depuis le lot 3 PWA (décisions Q40 à Q42 de Thierry ; spec
`docs/specs/spec-pwa-lot3-prestataires.md` §5-§6 ; KB `docs/kb/pwa.md` §13), les trois envois
de `notifier-prestataire.js` — **attribué**, **à confirmer**, **« Vu » attendu** — partent
d'abord en **notification** sur les téléphones qu'elle a abonnés depuis sa page
(`push_abonnements_prestataires`, par profil), **à toute heure**.

- **Le SMS ne part que si AUCUN appareil ne l'a reçue** : aucun abonné, tous morts (404/410, la
  ligne est retirée), tous en échec, notifications non configurées, ou lecture des appareils en
  panne. Et toujours sous ses deux conditions d'avant (`canalOuvert` : un numéro **et**
  `notify_sms` non décoché). Décocher « SMS » reste donc un geste qui tient.
- ⚠️ **SAUF L'URGENT (décision Q46 de Thierry, 18 nov. 2026)** : un ménage d'**aujourd'hui ou de
  demain** (heure de Paris, `estUrgent`) garde son SMS, notification reçue ou non. « Reçue » veut
  dire **acceptée par le service d'Apple ou de Google**, pas vue : un téléphone éteint ou sans
  données compte comme ayant reçu, et un téléphone qui n'est pas le sien (son lien abonné par
  quelqu'un d'autre, l'hôte en recette par exemple) aussi. Pour le geste d'urgence — un ménage
  attribué deux heures avant le départ —, le SMS reste la ceinture. **Conséquence : les rappels
  « Vu » (la veille, le jour même) gardent toujours leur SMS.** Une date illisible est traitée
  comme urgente. Un SMS décoché par l'hôte ne part pas, même urgent.
- ⚠️ **Un service d'envoi muet ne bloque ni le cron ni le clic de l'hôte** (review de l'étape 3,
  constat 2) : les appareils d'une prestataire sont appelés **en parallèle** (une notification
  coûte au plus un délai de 5 s, quel que soit leur nombre), et un service qui dépasse son délai
  ou tombe en erreur réseau est **mis en pause cinq minutes** dans l'instance (disjoncteur par
  nom d'hôte : Apple, Google…) — la notification compte alors comme non reçue et le SMS part
  aussitôt. Le lot 2 (personnes avec un compte) garde son déroulé, un appareil après l'autre.
- **L'e-mail ne change pas** : il part comme avant, notification reçue ou non.
- **L'hôte le voit sur sa fiche** (étape 5, 19 nov. 2026) : `/menages`, fenêtre de
  configuration, section « Notifications » — « Reçoit les notifications sur N téléphone(s) »,
  « N'a pas activé les notifications », ou « état illisible » si la lecture a échoué (`null`,
  jamais 0). « Aucun canal actif » ne s'affiche plus quand un téléphone les reçoit. Détail :
  `docs/kb/pwa.md` §13.13.
- **Le bilan** gagne `push: n` (le nombre d'appareils dont le service a accepté la notification) à côté de `sms` et
  `email`. ⚠️ **Les compteurs des appelants lisent `aEtePrevenue(bilan)`**
  (`lib/cleaning/bilan-notification.js`) : relire `sms || email` à la main ferait compter
  « muette » une personne prévenue sur son téléphone — `relance-validation.js` et les deux
  compteurs de `sync-menages-entite.js` le lisent.
- **Le message** : titre « HôteSmart », texte court (jour et logement, jamais un voyageur), et
  le toucher ouvre **sa page sans jeton** (`/apps/menages/public.html`, constante
  `PAGE_PRESTATAIRE`). ⚠️ **L'expéditeur est la garantie** : sur iPhone 18.4+, le système ouvre
  le message sans passer par son service worker. Un ménage = une notification à l'écran
  (`tag = menage-<bien>-<départ>`) ; la suivante remplace la précédente **et sonne**.
- ⚠️ **`lib/push/envoyer.js` est chargé à la demande**, pas en tête : ce module est requis par
  l'API de la page de la prestataire, dont le démarrage à froid ne paie pas `web-push`.
- **Éprouvé** : `tests/cleaning-notifier.test.js` avec le **vrai** chemin d'envoi (clés VAPID
  réelles, message chiffré ; seul le service de push est simulé).
- **Deux avis de plus (étape 4, Q40, Q44, Q45)**, même règle et mêmes canaux :
  - **annulé ou déplacé** (`notifierAnnulation`) — le moteur (`synchroniserMenages`) prévient,
    APRÈS l'annulation et le journal, la porteuse et chaque prestataire à qui le ménage était
    proposé ; « Ménage du {jour} - {bien} annulé : la réservation est annulée ou son départ a
    changé. » Un départ déplacé fait naître un autre ménage : **annoncé s'il naît dans la
    fenêtre de proposition** (Q52, ci-dessous) ; plus loin, une porteuse d'office le voit dans
    sa page et la relance « Vu » de la veille le rappelle (le moteur en crée des centaines au
    branchement d'un PMS : c'est la garde d'envoi de masse).
  - **retiré par l'hôte** (`notifierRetrait`) — `api/menages.js` (`reassigner`) prévient celles
    qui PERDENT le ménage : « Personne », « Retirer la proposition », une attribution qui change
    la porteuse, une nouvelle proposition qui remplace l'ancienne ; « Le ménage du {jour} -
    {bien} ne vous est plus confié. » Jamais celle qui le reçoit ou le garde.
  - **revenu** (`notifierRetour`, **Q47** de Thierry, 19 nov. 2026) — un ménage annulé dont la
    réservation revient (prolongation demandée puis annulée) : à la résurrection, le **« Vu »
    est effacé** (`vu_le`, `vu_par` à `null` — sa validation d'avant ne vaut plus : l'hôte
    relit « Pas vu », les relances repartent), et sa porteuse est prévenue, ménage à venir
    seulement : « Le ménage du {jour} - {bien} est de nouveau prévu. » si elle en était,
    l'avis « Nouveau ménage » si la garde le donne à une autre. Un ménage **verrouillé**
    (`assigned_by = 'manual'`) revient **tel qu'il était** : chez sa porteuse si elle est
    encore active — elle reçoit « de nouveau prévu » —, sans personne s'il n'en avait pas
    (refus, « Personne ») ou si sa porteuse a été désactivée depuis. ⚠️ Corrigé en recette le
    29 novembre 2026 : la branche vidait `provider_id`, donc un ménage **confié à la main**
    (« Assigner » pose aussi le verrou) revenait sans personne et sans avis
    (docs/kb/pwa.md §13.19).
  - **né ou repris près du départ** (**Q52** de Thierry, 29 nov. 2026, recette du lot 3) —
    `colonnesAssignation` pose une proposition DANS la fenêtre (J-1 à J+7) sur trois chemins :
    création, résurrection, rattrapage d'un ménage sans personne (le cas nominal : une liaison
    posée après le branchement du PMS). La pose différée (`poserNouveauxTours`) saute ensuite
    le ménage, déjà proposé : rien ne partait, et la proposition expirait comme un **refus**.
    Désormais, sur les trois chemins : « Ménage à confirmer » (échéance de la ligne ÉCRITE) à
    chaque sollicitée ; « Nouveau ménage » à une porteuse d'office **seulement s'il n'y a pas de
    tour** (la sollicitée peut la remplacer, et la pose différée ne prévient pas la porteuse non
    plus) et seulement à venir — à la résurrection, l'attribution garde son avis Q47.
    ⚠️ **Pas de « Nouveau ménage » quand la relance « Vu » du même passage s'en charge** : départ
    aujourd'hui ou demain, après 9 h (Paris) — elle tourne juste après et dit déjà « un ménage
    vous a été attribué ». Avant 9 h l'avis part, comme pour un « Assigner » de l'hôte.
    ⚠️ **Une proposition que personne n'a annoncée est retirée** (plafond ou durée atteints) :
    écriture conditionnelle sur le tour exact, `status` repassé `accepted` ou `unassigned` ; la
    pose différée la repose avec son avis et une échéance neuve. Un tour en partie annoncé reste.
    Un départ **lointain** : sa proposition est annoncée à son entrée dans la fenêtre ; une
    porteuse d'office lointaine, elle, n'a que sa page et la relance de la veille.
  - **proposé par l'hôte** (**Q48** de Thierry, 19 nov. 2026) — `reassigner`, geste
    « Proposer » : celle à qui l'hôte propose reçoit « Ménage à confirmer », avec l'échéance
    écrite, ménage à venir seulement. Ce silence (« c'est la PWA qui l'annonce ») datait d'avant
    les notifications, quand chaque avis coûtait un SMS.
  - ⚠️ **Qui perd** : un seul calcul, `perdants(avant, après)` (`lib/cleaning/menage-perdants.js`,
    sans dépendance) — participantes d'avant (porteuse, `proposee_a`, `offered_to`) qui ne le
    sont plus après. Pour l'hôte, l'état d'après est l'état ÉCRIT, champ par champ : un champ
    que le geste n'écrit pas garde sa valeur d'avant.
  - ⚠️ **Seulement un ménage À VENIR** (départ aujourd'hui ou plus tard, à Paris) : une
    correction de l'historique ne réveille personne.
  - ⚠️ **Les avis du moteur (né ou repris, annulé, revenu) partent ensemble, sous un plafond
    ET une limite de durée** (`MAX_NOTIFS_PAR_CYCLE`, `BUDGET_AVIS_MS` = 15 s ; les plus
    proches d'abord, et à date égale : annulation, proposition, retour, attribution) : ce qui
    les déclenche en nombre est la perte partielle des réservations d'un bien, ou une première
    activation. Un avis d'annulation, de retour ou d'attribution non envoyé est **perdu** ; une
    **proposition** non annoncée est **retirée**, donc reposée avec son avis. Le compte
    `avis_non_envoyes`, détaillé par type, remonte dans **`results.errors`**.
    Ce plafond n'est pas partagé avec celui des propositions (`propositions_dues`) : au pire,
    30 + 30 avis par cycle.

### Le nom de famille est obligatoire (point 4, 15 sept. 2026)

**Pourquoi, et ce n'est pas de l'état civil.** Un prénom seul ne **désigne** personne dès qu'il y a
deux Marie : ni dans la liste des prestataires, ni dans le planning, ni dans les avis, ni dans le
SMS qui arrive chez elle. Ce dépôt a déjà payé la **fusion d'une identité dupliquée**, faute de
savoir si deux lignes parlaient de la même personne.

- **Serveur** (`api/membres.js`, seul writer de `profiles` — vérifié, un seul INSERT dans tout le
  dépôt) : `create` refuse un `last_name` **absent ou vide** ; `update` refuse un `last_name`
  **envoyé et vide**.
- ⚠️ **Et c'est cette asymétrie qui rend la règle NON RÉTROACTIVE.** À la modification, un champ
  **absent** n'est pas touché : les fiches d'avant restent modifiables par tout writer qui ne
  s'occupe pas du nom, rien de ce qui tourne ne casse. L'obligation lie les **formulaires**, qui
  eux envoient toujours le champ. *Une obligation qui fige l'existant n'est pas une obligation,
  c'est une panne.*
- **L'écran prestataire avait UN seul champ**, envoyé en `first_name` à la création et **pas envoyé
  du tout** à la modification. Le libellé du lien et le prénom du profil divergeaient donc, et rien
  ici ne permettait de réparer un nom — il fallait passer par la page Équipe. Deux champs
  maintenant, pré-remplis **depuis le profil** (jamais depuis `public_tokens.label`, qui vaut
  « Prénom Nom » : le recharger dans un champ « prénom » écrivait « Régina Martin » dans le prénom
  en laissant `last_name` à « Martin », d'où **« Régina Martin Martin »** dans le planning et dans
  le SMS). **Le libellé est COMPOSÉ**, il n'est pas une troisième saisie — et par la même
  composition que `api/membres.js`, sinon la liste dirait autre chose que le SMS.
- **« Nom manquant » se voit dans la LISTE**, pas seulement dans la fiche : il faut pouvoir les
  solder une par une sans ouvrir les dix fiches. ⚠️ **Seulement quand on SAIT** : sans profil
  rattaché, ou si le rapprochement a échoué, l'absence de nom n'est pas un constat mais une
  **ignorance** — l'afficher comme un défaut enverrait réparer ce qui va bien.
- ⚠️ **Un lien SANS profil reste enregistrable.** Rien n'y écrit `profiles` : seul le libellé part.
  Exiger un nom de famille rendrait ces liens **définitivement** non enregistrables — le blocage
  rétroactif exact qu'on refuse.
- **`/settings`** porte la même règle des deux côtés (libellé « Nom * » + refus avant l'aller-retour).
- **Éprouvé** : `tests/prestataires-nom-dom.test.js` (10 tests, vrai DOM) et
  `tests/membres-endpoint.test.js` (les six cas : absent, vide, blanc, effacement refusé, champ
  absent toléré, réparation).
⚠️ **TOUTE LA POPULATION EXISTANTE PORTE LE NOM COMPLET DANS `first_name`, ET C'EST LE CAS
NOMINAL.** L'ancien écran n'avait qu'un champ et l'envoyait tel quel en `first_name` : chaque fiche
créée depuis lui vaut `{ first_name: 'Régina Martin', last_name: null }`. Le commit corrigeait la
**source** du pré-remplissage (le profil au lieu du libellé) — mais le profil était déjà pollué.
L'hôte ouvrait la fiche, voyait « Régina Martin » en prénom et un nom vide, tapait « Martin », et
le libellé composé devenait **« Régina Martin Martin »** : dans la liste, et dans l'en-tête de la
PWA de la prestataire elle-même. Le défaut exact que ce lot annonce fermer, atteint par la porte
qu'il ouvre. *Il n'y a pas d'autre population que celle-là.*

- **`couperNomEnUnBloc()` propose la coupe à l'écran** (dernier mot → nom, le reste → prénom) et
  **le dit**. ⚠️ **On propose, on n'impose pas** : « Marie-Claire Dupont » se coupe bien,
  « Jean Pierre Martin » non, et la machine n'a aucun moyen de le savoir. L'hôte voit les deux
  champs remplis et corrige — c'est pour ça que la coupe se fait **à l'écran et jamais en base**.
- **Un filet au clic** : un prénom qui se termine déjà par le nom est refusé, avec le libellé
  qu'il aurait produit.
- ⚠️ **La fixture du test était la version confortable du cas dangereux** (REVIEW.md règle 8) :
  `{ prenom: 'Régina', nom: null }` est le seul cas qui **n'existe pas** en production. Les tests
  partent maintenant de `{ prenom: 'Régina Martin', nom: null }`.

⚠️ **LE CAS « LIEN SANS PROFIL » DIT OÙ VA LE NOM.** Le téléphone et l'e-mail y sont coupés ; le
champ nom reste ouvert et enregistre quelque chose — mais dans le **libellé du lien**, jamais dans
`profiles`. Le taire laisserait croire qu'on nomme une personne. ⚠️ Le drapeau est **explicite**
(`lienSansProfil`), pas déduit de `profil === null` : `resetForm` passe aussi `null`, et le
formulaire de **création** aurait affiché « ce lien n'est rattaché à aucune personne » à vide.

**Dettes constatées en review, non corrigées ici :**
- **Le titulaire n'a jamais de nom de famille, et rien ne peut lui en donner.** Le trigger
  `handle_new_user` pose `first_name = split_part(email, '@', 1)` et **aucun** `last_name`, alors
  que `pages/login.html` collecte bien les deux à l'inscription et les met dans les métadonnées
  auth — que le trigger ignore. Son profil est ensuite non modifiable (`is_owner` refusé par
  l'API, pas de bouton dans `/settings`). La règle a donc un **trou permanent** sur le seul profil
  que tous les autres voient : le sélecteur de comptes et la page d'invitation affichent
  « thierrynzaramba ». Pré-existant. `/settings` ne marque pas le titulaire, justement pour ne pas
  désigner un défaut que personne ne peut réparer de là.
- **Réparer un nom depuis `/settings` ne met pas `public_tokens.label` à jour.** `modifier()` ne
  touche volontairement pas cette table (un seul writer, `apps/menages/prestataires.html`). La
  carte et l'en-tête de la PWA gardent donc l'ancien nom jusqu'au prochain enregistrement de la
  fiche côté ménage. Divergence pré-existante, rendue atteignable plus souvent. **Ne pas la
  corriger en ouvrant un second writer** sans trancher la règle d'architecture.

⚠️ **QUESTION PRODUIT OUVERTE — LES SOCIÉTÉS, et elle a une conséquence technique.** Le placeholder
disait « ex: Marie, Société Propre+ » : une entreprise n'a pas de nom de famille. Or **le SMS, la
PWA et les motifs d'assignation saluent avec `first_name` SEUL** — jamais le nom, jamais le
libellé (`notifier-prestataire.js`, `api/menages-public.js`). Couper « Société Propre+ » en deux
donne donc « **Bonjour Société,** » dans le SMS et « Accepté par Société. » dans le planning, là où
le champ unique donnait « Bonjour Société Propre+ ». Si l'on retient une case « c'est une
société », **ces quatre points d'appel doivent retomber sur le nom complet**, sinon la case ne
règle que l'obligation de saisie et pas le problème qu'elle vise.

⚠️ **Le garde-fou du vérificateur de contrat a servi le jour même.** En ajoutant un commentaire
dans le corps de `update`, la suite est passée à 11 rouges et le test a **nommé la cause** —
« appels() ne retrouve plus que 2 POST /api/membres … sortez les commentaires de l'appel » — au
lieu de laisser chercher un appel disparu. C'est exactement ce qu'on lui demandait.

**Dette notée, non corrigée ici** (partagée avec l'écran hôte, à solder ensemble) :
- la lettre A/B se calcule en `% 2` en dur alors que la cadence va jusqu'à **4** : sur « toutes
  les 3 semaines », la colonne de gauche annonce un rythme que les cases (correctes) ne suivent
  pas ;
- les jours **passés** du mois courant ignorent congés et exceptions (le serveur borne au futur,
  le calendrier dessine le mois entier) — cosmétique, cases grisées et non cliquables ;
- un jour de la **semaine d'ancrage** antérieur à l'ancre est peint travaillé alors que `rrule`
  n'émet rien avant `DTSTART` — une seule semaine par règle.

⚠️ **Pourquoi un étage, et pas un rang égal à l'exception.** Une exception est une correction
d'**un** jour ; un congé est une **plage** qu'on supprime d'un geste. Au même rang, une exception
« disponible » posée par mégarde au milieu de vacances rendrait la personne assignable un jour
que le calendrier montre verrouillé — et rien ne le signalerait.

⚠️ **Pourquoi une table, et pas des exceptions en série.** Huit lignes isolées ne disent pas
qu'elles formaient un congé : ni lesquelles verrouiller, ni quoi supprimer ensemble. La plage est
l'objet, pas ses jours.

⚠️ **Aucune contrainte d'anti-chevauchement, et c'est réfléchi.** Deux congés qui se recouvrent ne
sont pas une incohérence : la disponibilité est une **union**, et supprimer l'un laisse l'autre
verrouiller ses jours. Prolonger un congé en en posant un second par-dessus est un geste légitime.

⚠️ **Une plage ILLISIBLE ne couvre rien — symétrique inverse d'une règle illisible.** Une règle
qu'on ne sait pas lire rend **indisponible** (on n'envoie pas quelqu'un sur une règle
incomprise) ; une plage qu'on ne sait pas lire ne doit pas effacer quelqu'un du planning **pour
toujours**. On l'ignore, et les autres étages tranchent.

⚠️ **Les congés se chargent partout où les règles se chargent — SIX points de passage, pas
quatre.** `estDisponible` sait les lire, mais il ne lit que ce qu'on lui **donne** :
`chargerDisponibilites`, `contexteDispo`, `api/garde.js`, `sync-menages-entite.js`, **`api/menages.js`
(rattrapage à la création d'une liaison)** et **`api/menages-public.js` (remplaçante après un
refus)**.

**Vécu, le jour même.** Le premier commit du lot en a câblé quatre et a affirmé « partout ». Les
deux manquants ont été trouvés en review, classés **critiques** : une prestataire en congé tout
septembre se voyait attribuer les ménages de septembre en `accepted` par le rattrapage — et le cron
ne repassait pas dessus, puisqu'ils n'étaient plus `unassigned`. L'autre proposait un remplacement
à quelqu'un en vacances, SMS compris.

⚠️ **Aucun test d'unité ne pouvait le voir**, et c'est la leçon : `estDisponible` était juste,
`congeCouvrant` était juste, la précédence était juste, tous leurs tests verts. Ce qui manquait
n'était pas une règle, c'était un **câble**. Un défaut de câblage ne se teste pas en éprouvant les
deux bouts — il se teste en vérifiant qu'ils sont **reliés** : `tests/dispos-cablage.test.js` lit
le source, dérive la liste des appelants au lieu de la recopier, et échoue si l'un d'eux transmet
`regles` sans `conges`.

**Qui écrit quoi** — décision du 15 septembre 2026 :
- **l'hôte** pose et retire tout : règles, exceptions, congés (`/api/disponibilites`) ;
- **la prestataire** déclare ses **absences** — un jour (`declarerIndisponibilite`) ou une plage
  (`declarerConge`) — sous `self_availability = write`. Ses **règles récurrentes** sont
  l'**organisation du travail** : elle les voit, elle ne les change pas. Le serveur n'expose
  aucune action dessus, et un test l'exige.
- **elle ne retire que ce qu'elle a déclaré** (`source = 'prestataire'`), congés compris. Un congé
  posé par l'hôte n'est pas le sien à défaire : le lui laisser effacer la remettrait candidate sur
  des jours dont il l'avait retirée, sans qu'il l'apprenne.
- ⚠️ **Les congés sont bornés en lecture sur `fin`, jamais sur `debut`.** Un congé commencé en juin
  qui couvre juillet disparaîtrait de l'écran dès le 1er juillet alors qu'il verrouille encore des
  jours : l'hôte le croirait terminé et confierait des ménages pendant les vacances.

⚠️ **Les lectures du moteur se PAGINENT, elles ne se tronquent pas** (règles, exceptions,
journal des refus). Lever à la première page pleine faisait rendre `interrompu:'db'` au writer —
donc plus **aucune** création, annulation ni alerte, à chaque cycle et sans reprise ; trois
prestataires à qui on déclare leurs congés de l'année suffisaient. Et une troncature silencieuse
du **journal** ferait redevenir « candidate » une personne qui a refusé : un SMS toutes les 48 h
jusqu'au départ.

La **réassignation manuelle** (`POST /api/menages`) emprunte le même chemin : réassigner vers
quelqu'un d'`requires_ack = false` l'engage, vers quelqu'un qui confirme lui laisse le choix.
Elle pose `assigned_by='manual'`, ce qui **verrouille** le ménage — l'automate n'y touche plus
jamais. Droit requis : **`prestataires: write`**, pas `menages`.

⚠️ **Une panne de lecture du droit `self_availability` n'est PAS un droit coupé.** L'API rend
`permissions: null` dans ce cas, l'écran grise la case et n'envoie rien : sans ce drapeau, un
timeout PostgREST décochait la case, et le premier enregistrement réécrivait `'none'` —
révocation définitive d'un droit que personne n'avait touché. Même schéma que `rapprochement`.

⚠️ **`requires_ack` est POSÉ par `POST liaisons`**, depuis le choix référente/suppléante de
l'écran, faute de réglage dédié (lot 3.5). Il vaut `true` par défaut en base : sans cette
écriture, une prestataire désignée comme référente ne portait plus rien d'office.
**Le rang envoyé est une INTENTION : quand il bouge, il retranche ; quand il ne bouge pas, le
réglage existant est conservé.** Les deux fautes symétriques ont été vues : toujours recalculer
écrasait un réglage fin à chaque enregistrement de la fiche ; ne jamais recalculer rendait la
**promotion impossible** — échanger les rangs de deux personnes ne changeait rien, et aucun
écran n'expose `requires_ack` pour corriger.

⚠️ **Aucun forçage** : sans candidate, le ménage reste **non assigné**. Jamais de repli
sur « le prestataire du bien d'à côté » — l'attribution des remarques de propreté suit cette
assignation, et un reproche qui tombe sur la mauvaise personne coûte plus cher qu'une case vide.

⚠️ **L'alerte « personne de garde » ne part QUE sur un TROU DE GARDE un jour où un ménage
existe** (§12.6) : le bien a des prestataires, et aucune n'est là ce jour-là. Elle ne part
**pas** pour un bien sans aucune liaison (il n'est pas géré — alerter à chaque départ noierait
les vraies alertes), ni quand une proposition est en cours ou différée (quelqu'un est
identifié, rien n'est découvert). Les trous des jours **sans** réservation restent visibles à
l'écran (lot 3.4) et ne sont jamais alertés.

⚠️ **Les ménages d'avant le lot 3.3 ne sont jamais repris.** Le nouveau moteur pose
`assignment_mode = 'garde'` ; les 179 ménages `accepted` du 4 septembre portent `'priorite'` et
aucun chemin ne les recalcule — un engagement pris avec quelqu'un ne se rouvre pas.

### Ce que chaque écran montre

- **PWA** : chaque prestataire ne voit que **ses** ménages (`menages.provider_id` = le profil
  derrière son token).

  ⚠️ **PAS DE PROFIL ACTIF, PAS D'ACCÈS — sans exception (14 septembre 2026).**
  `api/menages-public.js` résout le porteur par `profilActifDuJeton(userId, token)` : un jeton
  dont aucun `profiles` **actif**, de `access_mode = 'lien'`, ne porte le `pwa_token` rend
  **401**, quelle que soit la ligne `public_tokens` qui existe encore en base. La même réponse
  sur **tous** les chemins : planning, vue Avis, « Mes jours », acceptation d'offre,
  `markDone` / `markUndone`, `markRead`.

  ⚠️ **Ce que cette règle remplace, et pourquoi.** Il y avait un « **pont de convergence** » :
  un jeton sans profil retombait sur l'ancien filtrage **par bien** pour ne voir « que ce qui
  n'est assigné à personne ». Le pont était une porte. Audit du 14 septembre : le lien de
  **Tiphaine** — profil **inactif**, sans `pwa_token`, décrit comme une identité historique
  *sans accès* — répondait **200 avec 11 séjours d'Ofuro Futari, prénoms et noms des voyageurs
  compris**. Le filtre par personne ne s'appliquait pas faute de personne, et les
  **réservations** n'étaient filtrées par rien d'autre : seule la liste `menages` sortait à
  `null`. Sa ligne `public_tokens` d'avant la convergence lui survivait, et elle suffisait.

  ⚠️ **Le prix est assumé.** Un lien créé avant la convergence cesse de fonctionner, y compris
  sur un bien dont personne n'est assigné. Le remède est de recréer la prestataire depuis sa
  fiche, ce qui pose un profil. Décision du product owner, 14 septembre 2026 : *la garde par
  profil prime, elle ne coexiste pas.*

  ⚠️ **CONSÉQUENCE EN AVAL, TROUVÉE EN REVIEW : les CODES D'ARRIVÉE.**
  `lib/cron-arrival-code.js` comptait un `public_tokens` comme « prestataire
  affecté » sur la seule foi de `property_ids`, sans regarder s'il y avait
  quelqu'un derrière. Or `property_status.last_menage_at` n'a qu'un writer,
  `markReady`, appelé uniquement par le `markDone` de cet endpoint — qui rend
  désormais 401 pour un lien orphelin (le « marquer fait » de l'écran hôte ne
  vit que dans le `localStorage` du navigateur). La garde aurait donc exigé un
  ménage que **personne ne peut plus valider** : plus aucun code d'arrivée sur ce
  bien, pour tous les séjours suivants, sans aucun écran pour débloquer.
  La règle est maintenant la même des deux côtés : **un jeton ne couvre rien s'il
  ne désigne personne**. Non atteint en production — aucun jeton orphelin ne
  subsiste — mais silencieux le jour où il le serait.
  ⚠️ **Une panne coupe en 503, jamais en 401.** Le front supprime une action de sa file
  d'attente sur tout 4xx : rendre « lien invalide » sur un timeout PostgREST détruirait un
  « ménage fait » en attente de renvoi, et ferait passer une indisponibilité passagère pour un
  accès révoqué. La vue Avis ignorait d'ailleurs cette erreur — elle rendait `actif: false`,
  c'est-à-dire « droit retiré » — et c'est corrigé par la même fonction.
  ⚠️ **DETTE — RIEN NE SAIT RANIMER UN PROFIL DONT LA LIGNE PWA A ÉTÉ SUPPRIMÉE (14 sept. 2026).**
  `deactivate` supprime la ligne `public_tokens` — à raison, sans quoi le lien continuerait
  d'ouvrir. Mais aucun chemin ne fait le geste inverse :
  - `reactivate` teste `access_mode === 'lien' && profil.pwa_token`. Un profil **sans jeton**
    saute tout le bloc : il repasse `active` sans lien, et **sans même l'avertissement** prévu.
  - `regenerate` cherche la ligne portant l'**ancien** jeton, n'en trouve aucune, annule et rend
    409 « Ce prestataire n'a pas encore de biens affectés ».
  - L'écran Prestataires compose ses cartes depuis `public_tokens` : un profil sans ligne n'y
    apparaît pas, donc on ne peut même pas lui affecter de biens.
  ⚠️ **Ce n'est PAS le refus de deviner le périmètre qui est en cause — celui-là est juste**
  (`basculerActivite` explique pourquoi : reconstruire depuis `profile_permissions` élargissait
  en silence). Ce qui manque, c'est de pouvoir le **donner** : une action qui reçoit un
  périmètre explicite, génère un jeton et réinsère la ligne PWA — exactement ce que
  `synchroniserTokenPwa` fait déjà à la création. Ranimer un lien, c'est le créer.
  **Vécu** : Tiphaine, profil historique inactif et sans jeton, devait redevenir prestataire.
  Faute de chemin, un **second profil** a été créé — et son passé (81 avis) est resté sur le
  premier. Voir la fusion ci-dessous.
  ⚠️ **UNE PERSONNE, UN PROFIL — et la fusion se trace dans la donnée.**
  Deux profils pour la même personne, c'est le « deux annuaires » que la spec profils et droits
  existe pour éviter : la fiche prestataire aurait montré quelqu'un **sans passé** pendant que
  81 avis dormaient sous une identité éteinte. Correctif retenu le 14 septembre 2026 : les
  lignes `prestataire_periodes` ont été **repointées** vers le profil vivant, l'ancien profil
  supprimé (plus rien ne le référençait), et **la note de chaque période porte la raison** —
  sans quoi des avis de 2024 sous un profil créé en septembre 2026 se lisent comme un bug.
  ⚠️ **Dette, lot 2.5** : créer une personne se fait dans **Réglages → Équipe et droits**
  (`api/membres.js`, mode `lien`), qui pose le profil **et** le token. Le formulaire de l'app
  ménage ne crée qu'un lien de consultation — un encart le dit désormais à l'écran.
- ⚠️ **Le fil d'actualités est filtré lui aussi.** `menage_events` est diffusé **par bien** et
  n'a **pas** de `provider_id` : lu par `.eq('token', …)` seul, le bandeau affichait à une
  nouvelle prestataire le nom du voyageur, l'arrivée et le départ de **chaque** réservation du
  bien — pendant que `bookings` et `done`, eux, étaient bien filtrés. Seuls passent les
  événements portant sur un de ses ménages, plus les **notes de l'hôte**, qui ne désignent
  aucune réservation.
- ⚠️ **`markDone` / `markUndone` vérifient que le ménage est le sien.** Ces deux actions ne
  regardaient ni le périmètre du token ni l'assignation : elles écrivaient sur le
  `property_id`/`booking_id` **fournis par le client**. N'importe quel porteur de lien pouvait
  marquer fait — ou **défaire** — le ménage de quelqu'un d'autre. Repli quand aucun ménage
  n'existe encore en base (la table est récente, le writer ne couvre que J−30/J+180) : le
  périmètre du token s'applique, et refuser aurait cassé le rattrapage à 14 jours de la PWA.
### La responsabilité ne se transfère qu'à l'acceptation (4 septembre 2026)

⚠️ **Une proposition ne retire rien à personne.** Elle vit dans `offered_to` / `offer_expires_at`,
**à côté** de `provider_id` — jamais à sa place.

- Un ménage proposé à une suppléante **reste** chez la référente : il ne quitte ni son planning
  PWA ni sa responsabilité, et y porte la mention discrète « proposé à quelqu'un ».
  ⚠️ **Il n'existe aucun état où personne ne porte un ménage couvert par une référente** —
  l'ancien modèle écrasait `provider_id` et laissait un logement sans personne pendant tout le
  temps de la réflexion.
- **L'acceptation fait le transfert**, atomiquement : `provider_id` devient la suppléante, la
  proposition s'efface, et le journal trace les deux côtés. C'est le seul endroit où la
  responsabilité change de mains.
- **Refus ou expiration** : la proposition s'annule, le ménage reste chez sa porteuse comme si
  de rien n'était. Événement au journal (`declined` / `expired`), **aucune alerte** — rien n'est
  découvert, et alerter là-dessus noierait les vraies alertes. Le sélecteur de réassignation
  redevient libre.
  ⚠️ **Depuis le lot 3.3, la candidate SUIVANTE du jour prend le relais** — escalade immédiate
  au refus (dans le même update), au cycle suivant pour une expiration
  (`poserPropositionsDues`). Le journal est la mémoire : on ne repropose jamais à qui a déjà
  refusé ou laissé expirer. **Une escalade réussie n'alerte pas** : quelqu'un vient d'être
  sollicité.
- **`orphaned` ne concerne que le cas où PERSONNE ne porte ET la file est épuisée** : un bien
  sans porteuse dont la dernière candidate refuse ou ne répond pas. Là, alerte forte et décision
  humaine — le refus pose alors `assigned_by='manual'`, l'expiration non (le silence n'est pas
  une décision, et la pose différée doit pouvoir solliciter la suivante au même cycle).
- **Délai** : 48 h, **jamais au-delà de la veille du départ à 18 h**. ⚠️ Si l'échéance serait
  déjà passée, la proposition est **refusée** (409) plutôt qu'envoyée morte-née : une
  proposition doit laisser un vrai délai de réponse. L'hôte assigne alors directement.
- La PWA de la suppléante affiche **le délai restant** sur chaque proposition ; celle de la
  référente voit le ménage normalement, avec la mention. Le **prénom de la sollicitée n'est pas
  transmis à la porteuse** : savoir qu'une proposition est en cours lui suffit.
- Job `expirerPropositions` dans le cron, juste après la réconciliation. ⚠️ Il **exclut les
  ménages annulés** : l'annulation n'efface pas la proposition, et sans ce filtre un ménage
  annulé repassait en `orphaned`, réapparaissait au planning et déclenchait une alerte pour une
  réservation qui n'existe plus.
### Deux gestes, pas un (4 septembre 2026)

Dans la modale du planning hôte, deux boutons distincts :

- **« Proposer (elle confirme) »** — le geste par défaut. Le ménage **reste chez
  son porteur** jusqu'à l'acceptation. Possible **à tout moment**, dernière minute
  comprise ; seule l'échéance s'ajuste (une heure quand la veille est passée).
- **« Assigner (immédiat) »** — le geste d'**urgence** : transfert tout de suite,
  sans confirmation, **sans aucune limite de délai**. Quelqu'un se décommande à
  deux heures du départ, il faut que le ménage soit fait.

⚠️ **Le défaut reste « proposer »**, et un `mode` inconnu y retombe : engager
quelqu'un sans son accord doit rester un choix explicite, jamais ce qui arrive
par accident.

⚠️ **La notification vérifie ce qui est RÉELLEMENT parti.** `sendSms` et
`sendPlatformEmail` **ne lèvent jamais** : clé Brevo absente, `brevo_enabled` à
false, numéro invalide — tout ressort en `{ success: false }`. Un `try/catch`
n'attrape donc rien, et le bilan valait « envoyé » quoi qu'il arrive : l'écran
affichait « Elle a été prévenue » à un hôte sans Brevo, qui croyait avoir confié
son logement. Le bilan se lit sur la **valeur de retour**.
⚠️ **Le lien du SMS porte son jeton.** Sans `?token=`, la PWA affiche « Lien
invalide » sur tout appareil qui ne l'a pas déjà en `localStorage` — c'est-à-dire
le téléphone où elle ouvre le SMS pour la première fois, ou le navigateur intégré
de l'app SMS.
⚠️ **Tiret simple, pas cadratin** : « — » n'est pas dans GSM-7 et fait basculer
tout le message en UCS-2, soit 2 à 3 SMS au lieu d'un sur la clé de l'hôte.

⚠️ **Une assignation directe est NOTIFIÉE** (`lib/cleaning/notifier-prestataire.js`,
SMS via la clé Brevo de l'hôte + email plateforme). Le ménage apparaît aussitôt
dans sa PWA — mais personne ne regarde sa PWA toutes les cinq minutes : sans
notification, le geste d'urgence serait muet, et le logement pas préparé alors
que l'hôte croit l'avoir confié. L'envoi est **best-effort** : l'assignation est
déjà écrite, un envoi raté ne la défait pas et ne fait pas échouer la requête.
L'écran dit ce qui est **réellement** parti, plutôt que de promettre un SMS.

- ⚠️ **Re-choisir la porteuse dans le sélecteur RETIRE la proposition**, sans la déloger
  (`offer_withdrawn` au journal). C'était le geste manquant : « — personne — » retirait *aussi*
  la porteuse, et resélectionner une porteuse non-référente écrivait `offered_to = provider_id`,
  ce que la base refuse.
- ⚠️ **La garde d'écriture (`markDone` / `markUndone`) lit `offered_to`, pas le statut.**
  Elle testait `status === 'offered'`, en supposant que proposition impliquait ce statut — le
  modèle parallèle casse l'équivalence. Un ménage sous proposition redevenait « à personne » :
  n'importe quelle prestataire du compte pouvait le marquer fait, ou le **défaire**. La porteuse,
  elle, garde toujours l'action : le ménage reste le sien.
- ⚠️ **Délai minimum de 2 h.** « Pas zéro » ne suffisait pas : un départ le lendemain à 15h59 UTC
  produisait une proposition valable **une minute**, tuée par le passage de cron suivant.

### Répondre à une offre (lot 2.2)

Un ménage `offered` porte le badge **« À CONFIRMER »** sur sa carte, et la fiche propose
**« J'accepte »** / **« Je ne peux pas »** — à la place du bouton « Marquer fait », qui n'a pas
de sens tant que rien n'est accepté. ⚠️ **Celle qui est assignée d'office (`requires_ack =
false`) ne voit jamais ces boutons** : son ménage naît `accepted`, rien ne change pour Régina.

- **L'acceptation est atomique** : la condition `status='offered' AND provider_id=<elle>` est
  posée **dans** l'update, pas testée avant. Zéro ligne modifiée = l'offre n'est plus valide
  (retirée, réassignée à la main, prise par une autre) → **409, « ce ménage ne vous est plus
  proposé »**. C'est ce qui rend une double affectation impossible.
- **Un refus met le ménage en `orphaned` ET pose `assigned_by='manual'`.**
  ⚠️ Le statut seul ne suffisait pas : la boucle de rattrapage le respectait, mais deux autres
  chemins du writer l'ignoraient — un départ déplacé passe le ménage à `cancelled`, et s'il
  reparaît, la résurrection **recalculait** l'assignation, donc re-proposait le ménage à la
  personne qui venait de le refuser. Il suffisait qu'un voyageur décale son départ puis revienne
  dessus. Un refus **est** une décision humaine : il se verrouille comme celles de l'hôte, et le
  verrou est respecté partout — y compris à la résurrection.
- ⚠️ **L'alerte va à l'HÔTE, pas au fondateur.** `reportIncident` est le canal
  plateforme/fondateur (`docs/kb/alertes.md` : « à ne pas exposer aux hôtes »). Le refus passe
  par `alertMenageRefuse` (`lib/alert-notify.js`) : une **tâche in-app** — toujours visible,
  sans configuration préalable — plus un SMS/email best-effort. C'est le seul cas où personne
  ne prend le relais automatiquement, et le guide utilisateur promet à l'hôte qu'il sera
  prévenu : la promesse doit être tenue par le code.
- Sur le planning hôte, un ménage refusé porte **« ⚠ refusé »** et non « personne » : les
  confondre laissait l'hôte sans savoir qu'il doit agir.
- ⚠️ **Le serveur refuse un `markDone` sur un ménage encore `offered`.** La règle « on ne fait
  pas un ménage qu'on n'a pas accepté » n'existait que dans le front.
- ⚠️ **Aucune file hors ligne** ici, contrairement à « marquer fait ». Accepter est une
  **course** : rejouer une acceptation vieille de deux heures ferait croire à un engagement que
  le serveur a peut-être déjà donné à quelqu'un d'autre. Hors ligne, l'écran le dit et ne
  promet rien.
- **Un lien sans profil ne peut pas répondre** : il ne porte aucune assignation, et le laisser
  faire écrirait une acceptation au nom de personne. Depuis le 14 septembre 2026 la réponse est
  **401** et non plus 403 : le lien est *invalide*, pas seulement insuffisant pour ce geste —
  distinguer les deux laissait entendre qu'un jeton sans personne reste un jeton valable.
- ⚠️ **Côté PWA, un 401 n'est PAS une panne.** `chargerAvis` ne distinguait que le 503 :
  une prestataire désactivée pendant qu'elle avait l'onglet ouvert voyait « Service
  indisponible — Réessayez dans un instant » et réessayait indéfiniment. 401 et 403 retombent
  désormais sur le même geste que « droit retiré » — `masquerOngletAvis()`, une seule fonction
  pour les deux chemins, sans quoi ils auraient divergé au premier ajustement.

- **Écran hôte** : une pastille par ménage — le prénom, en pointillés quand c'est `offered`
  (un suppléant qui n'a pas répondu n'est **pas** un ménage couvert), « personne » en clair
  quand il n'y a pas d'assignation. Le sélecteur de la modale réassigne en deux clics.

## Où viennent les données
L'app ménage lit les biens dans la table **properties** et les réservations dans
**bookings_snapshot** (alimentés par la couche de synchronisation, tous providers). Elle
fonctionne donc pour **tous les hôtes** — équipés Beds24 **comme** connectés en direct
(Airbnb/Booking via le channel manager interne). Plus aucun appel Beds24 en direct, plus de
message « Beds24 non configuré ». Clé d'identification des biens = `provider_property_id`
(commune aux tokens, à `menage_done` et à `property_status`).

**Deux endpoints, une même source** :
- `api/menages.js` — planning **de l'hôte** (`/apps/menages`), session vérifiée serveur ;
- `api/menages-public.js` — planning **du prestataire**, accès par token.

Seuls les séjours au statut canonique `confirmed` donnent lieu à un ménage : une
annulation, un **blocage propriétaire** Beds24 (`black`) ou une **demande non
confirmée** (`request`) n'apparaissent pas au planning. Voir
`docs/kb/bookings-snapshot.md`.

⚠️ **Aucun appel provider dans ce domaine.** Ni `/api/beds24`, ni `lib/channels/`, ni
`shared/properties.js` (qui interroge Beds24) dans `apps/menages/*`,
`api/menages*.js` ou `lib/cleaning/*`. C'est le critère de clôture de
l'unification — un appel provider ici rendrait à nouveau les biens Channex
invisibles. Vérifiable par grep.

Un bien Beds24 tout juste ajouté n'apparaît qu'après son passage par le cron, qui le
matérialise dans `properties` (délai maximum 5 minutes).

**Chargement.** Les trois lectures d'initialisation (sidebar, planning, notes)
partent en parallèle ; la grille s'affiche dès que le planning est là, sans attendre
les notes, qui n'alimentent qu'un badge. En série, leurs latences s'additionnaient
avant le premier pixel.

`api/menages.js` logue une ligne de chrono par requête
(`[menages] auth=… properties=… snapshots=… mapping=… total=…`), pour identifier une
étape lente sans instrumenter à l'aveugle.

⚠️ **Reste à traiter, chantier séparé** : la barre latérale (`components/sidebar.js`,
`getApiStatus`) enchaîne `api_keys`, `properties` et `subscriptions` **en série**, et
la capture réseau montre des appels **dupliqués** à l'initialisation (`user` ×2,
`subscriptions` ×2, `onboarding_state` ×2 — ce dernier depuis `components/auth-guard.js`).
Ces requêtes concernent **toutes** les pages de l'app, pas seulement le planning :
à corriger avec leurs propres tests, pas en marge d'un chantier ménage.

**Le planning n'est jamais vide par accident.** Sur erreur de chargement (session
expirée, réseau, 500), les deux pages affichent un message explicite au lieu d'un
planning vide — celui-ci serait indiscernable de « aucune réservation », exactement
le symptôme que ce module vient de corriger pour les biens Channex.

La lecture est bornée et triée côté SQL (`snapshot->>departure`), et le front demande
une fenêtre de ±12 mois : sans cela, le cap de pagination PostgREST (1000 lignes par
défaut) tronquerait le planning dans un ordre non déterministe, et des ménages de la
semaine en cours pourraient disparaître sans aucune erreur. Le champ `tronque` de la
réponse signale le cas.

## 1. Parcours d'installation

### Côté hôte (créer un prestataire + son lien)
Dans **App ménage → Prestataires** (`/apps/menages/prestataires`) :
- Renseigner un **nom**, **cocher les biens** que ce prestataire verra, régler la **fenêtre de
  visibilité** (jours à venir, défaut 30).
- **Créer et générer le lien** → un **lien personnel** est généré :
  `…/apps/menages/public?token=<token>`. Bouton **📋 Copier**.
- **Éditer** un prestataire met à jour nom / biens / jours **sans changer le lien** (le token reste
  le même). Il n'y a **pas de bouton « régénérer le lien »** : pour obtenir un nouveau lien, il faut
  **supprimer puis recréer** le prestataire.
- **Supprimer** un prestataire → **le lien ne fonctionne plus**.

### Côté prestataire (ce qu'il voit)
En ouvrant le lien (**aucun compte à créer**), il arrive sur **« HôteSmart Clean »** :
- un **mini-calendrier** (jours avec ménage à faire / faits) et des **cartes de ménage par bien** ;
- il **coche « fait » en un clic** ; les ménages faits passent barrés/estompés ;
- certains ménages peuvent apparaître **grisés « obsolètes » (⏭)** (réservation modifiée/annulée) ;
- **fenêtre** affichée : **14 derniers jours** (pour rattraper un ménage en retard) + la visibilité
  future du token.
- Il **ne voit que les biens qui lui sont affectés**.
- **Nouveautés (🔔)** : réservations nouvelles/modifiées/annulées + notes de l'employeur.
  Le prestataire les **acquitte** en cliquant une notif ou via **« ✓ Tout marquer lu »**.
  L'acquittement est **persisté même hors-ligne** (miroir local + file de sync rejouée à la
  reconnexion) : une notif acquittée **ne réapparaît plus** au rechargement.

### Onglet « Avis » (ce que le prestataire voit de son propre travail)
Un second onglet apparaît à côté de « Planning » **quand l'hôte le permet**.

- **Qui le voit** : le droit `self_view_reviews` du profil (défaut **oui**). À `false`,
  l'onglet **n'apparaît pas du tout** — pas d'écran « accès refusé ».
  ⚠️ **Dette** : ce droit n'a **aucun contrôle dans `/settings`** aujourd'hui. `api/membres.js`
  l'accepte, le serveur et la PWA le respectent, mais l'hôte n'a pas de case à décocher — il
  faut passer par la base. Le contrôle est à poser avec la fiche prestataire.
  ⚠️ **Dette** : la sonde d'ouverture (`action=avis` sans `detail=1`) sert seulement à savoir si
  l'onglet existe, mais le serveur calcule quand même le ratio complet (attribution + 4 `count`),
  à **chaque ouverture de la PWA**, y compris pour qui n'ouvre jamais l'onglet. Un paramètre
  `sonde=1` ne rendant que `{ autorise }` économiserait ces requêtes.
- **Ratio permanent** : les mêmes 👍/👎 s'affichent **dans l'en-tête de la PWA**, à côté du
  nom — visibles dès l'ouverture et sur **tous** les onglets, avec le total et la période en
  petit (« 98 avis · depuis le début »). C'est le rappel d'objectif quotidien.
  ⚠️ Il ne s'affiche **que sur des chiffres sûrs** : panne de comptage, champ manquant ou
  comptage partiel, il reste **masqué** — un rappel permanent qui annoncerait un faux chiffre
  serait pire que pas de rappel. L'onglet Avis, lui, explique.
- **En tête de l'onglet** : le nombre d'avis pris en compte (avec sa période), puis
  👍 propreté saluée / 👎 remarques. Ces chiffres sortent de la **même fonction** que la page
  hôte `/avis` (`lib/stats-avis.js`) : deux compteurs calculés séparément finiraient par se
  contredire.
- **DEUX PÉRIODES, DEUX FONCTIONS — ne pas les confondre.**
  - **L'en-tête** suit `public_tokens.ratio_periode`, réglée par l'hôte dans
    `apps/menages/prestataires.html` (15 j / 30 j / 6 mois / depuis le début), défaut
    **« depuis le début »**. C'est **l'objectif fixé** : aucun paramètre client ne l'atteint,
    et la prestataire ne peut pas le déplacer.
  - **L'onglet Avis** porte un **sélecteur local** (mêmes quatre choix, défaut « depuis le
    début »), mémorisé dans le `localStorage` de son appareil — il ne remonte à personne.
    Il gouverne le compteur en tête d'onglet **et** la liste, jamais l'en-tête.
  - Les deux chiffres peuvent donc **différer à l'écran**, et chacun porte sa période écrite :
    c'est la seule façon qu'aucun ne se lise à la place de l'autre.
  ⚠️ La période n'est **pas une garde de confidentialité** : la consultation porte sur des avis
  qui sont déjà les siens, et c'est `self_view_reviews` qui coupe tout. Une période courte
  cadre un objectif, elle ne restreint pas un accès.
  ⚠️ Les deux valeurs sont validées **explicitement** contre les quatre clés, en base comme en
  query string : `periodeNormalisee` retombe sur `'30j'`, ce qui rétrécirait un compteur sans
  que personne ne l'ait demandé. Le repli est **asymétrique à dessein** : paramètre *absent* →
  on suit l'objectif de l'hôte ; paramètre *présent mais invalide* → « depuis le début », le
  même repli que le sélecteur du front, pour que les deux ne se contredisent pas.
  ⚠️ L'attribution des avis (`avisDuPrestataire`) est résolue **une seule fois par requête** et
  passée aux deux comptages et à la liste — elle l'était trois fois, avec les mêmes arguments,
  sur un endpoint ouvert sans session que le porteur d'un lien peut marteler.
- **En dessous** : la liste des avis qui **parlent de propreté** (date, bien, extrait). Les avis
  qui n'évoquent pas le ménage ne sont pas listés — ils restent comptés dans le total.
- **La date identifie LE ménage** : « Séjour du 12 au 15 août » quand `stay_start`/`stay_end`
  sont connus. ⚠️ Sinon, la date de réception est affichée **étiquetée comme telle**
  (« Avis reçu le 3 septembre ») et **jamais** présentée comme un séjour : la prestataire
  irait chercher la mauvaise intervention. Rien n'est comblé — l'import de l'historique des
  réservations fera basculer ces avis vers leur vraie date de séjour, sans rien changer ici.
  Même règle sur la page hôte `/avis`.
  ⚠️ Les dates de séjour sont des colonnes `date` : elles se formatent **en UTC**. En heure
  locale, `2026-08-15` s'affiche « 14 août » à l'ouest de Greenwich — donc pour une
  prestataire en Guadeloupe, Martinique ou Guyane. Un séjour décalé d'un jour a le même effet
  qu'une date inventée. `received_at` est un instant réel : il reste en heure locale.
- **Côté hôte, les dates de séjour suivent le droit `reservations`**, pas `avis` : le contenu
  d'un avis relève d'`avis`, mais les dates d'occupation d'un bien relèvent de `reservations`
  (c'est pour elles que l'action `sejours` est montée à `write`). Un membre `avis: read` /
  `reservations: none` voit « Reçu le… » — l'information reste vraie, seulement moins précise,
  et la colonne n'est même pas sélectionnée.
- **Étiquette « retour privé »** : l'extrait vient d'un message que le voyageur **n'avait pas
  rendu public**. À ne pas citer ailleurs.
- **Jamais** : le nom du voyageur, le texte complet de l'avis, la note. Le serveur ne les envoie
  pas (`api/menages-public.js`, `action=avis`).
- **Quels avis** : depuis la bascule du 3 septembre 2026, ceux des séjours qu'elle a
  **préparés** (le ménage qu'elle porte, `ota_reviews.menage_id`) ; avant, ceux attribués par
  `menage_events` ou par une **période déclarée** (`prestataire_periodes`). Un avis non
  attribuable reste **non attribué** (section « Chaque avis va à la personne… », fin de fichier).
- **Un avis sans extrait** (la règle de l'étage 1 n'en pose jamais ; la requalification par
  l'hôte l'efface) affiche **« sans détail rapporté »**, jamais une carte vide : un reproche
  muet ne peut être ni vérifié ni situé.
- **États distincts** : « chargement », « service indisponible, réessayez » (**panne** : 503 ou
  `ratio.erreur`), et « aucun avis pour l'instant » (**vrai** zéro). ⚠️ Une panne ne doit
  **jamais** s'afficher comme « 0 avis » : la prestataire en tirerait une conclusion fausse
  sur son travail.
- ⚠️ **LE COMPTEUR EST EXACT, LA LISTE EST PAGINÉE — CE SONT DEUX CHOSES (14 sept. 2026).**
  Le ratio comptait `.in('id', idsAttribues)`, et cette liste est bornée à `MAX_IDS = 150` par
  la longueur d'URL. Le compteur héritait donc de la borne de la **liste**. Mesuré en
  production : **Régina a 577 avis attribuables, sa PWA en affichait 150**, marqués
  « tronqués » — et `renderEnteteRatio` masque l'en-tête dès `tronque`, donc son rappel
  quotidien **n'a jamais rien affiché**. 74 % de son travail invisible pour elle. Le chiffre
  n'était même pas un sous-total : la borne s'appliquait **deux fois** (150 par période, puis
  150 au global) sur des lignes qu'aucun `order` ne fixait — il pouvait changer d'un appel à
  l'autre. Sa vue « 30 jours » annonçait 17 ; la vérité est 19.
  **`filtresAttribution` rend désormais des FILTRES, pas des identifiants** : `ratioProprete`
  les applique en `head: true` et somme leurs `count`. Aucun identifiant ne transite, le
  compteur est exact quel qu'en soit le nombre, et `ratio.tronque` **n'existe plus**.
  `listeTronquee` reste : une liste s'affiche par pages, et elle le dit.
- ⚠️ **Deux pièges que le comptage par filtres crée et que la `Map` n'avait pas.**
  `avisDuPrestataire` dédoublonnait par id ; une somme de `count`, non.
  **(a)** Un avis qui relève des deux voies — son ménage est précisément le sien *et* il tombe
  dans une période déclarée — serait compté deux fois : l'intersection est donc retirée, avec
  un signe négatif porté par le filtre lui-même. Gonfler le total **adoucirait** son ratio de
  remarques ; un chiffre faux dans le sens flatteur reste un chiffre faux.
  **(b)** Deux périodes qui se chevauchent sur le **même bien** compteraient deux fois les
  mêmes avis : les intervalles sont **fusionnés par bien** avant tout comptage.
- ⚠️ **LE JOUR DE BORD : `stay_end` est un `date`, `received_at` un `timestamptz`.**
  `received_at <= '2026-08-31'` vaut `<= 2026-08-31 00:00:00` : un avis **reçu ce jour-là à
  18 h était exclu du compteur**, pendant que `dansLaPeriode` — qui alimente la **liste** —
  tronque à `slice(0,10)` et l'incluait. Les deux se contredisaient exactement sur le jour de
  bord, et comme 136 avis sur 168 n'ont pas de `stay_end`, c'est la branche dominante. La borne
  haute passe donc par `received_at.lt.<lendemain>`, jamais `lte.<fin>` ; la borne basse, elle,
  est déjà inclusive (`>= debut` vaut `>= debut 00:00:00`). Les bornes de `prestataire_periodes`
  sont inclusives des deux côtés (migration du 3 septembre).
- ⚠️ **UNE LISTE QUI COUPE DOIT LE DIRE, SURTOUT DEPUIS QUE LE COMPTEUR EST EXACT.**
  La voie « ménage précis » tronquait **sans** lever `tronque` (la voie « périodes » le faisait).
  Tant que les deux venaient des mêmes 150 identifiants, la contradiction était invisible ;
  compteur exact + liste muette donnait « 577 avis pris en compte » au-dessus d'une liste
  amputée **présentée comme complète**. Elle lève désormais le drapeau, et la liste est
  plafonnée sur les **avis** (triés par date) et non plus sur les `menage_events` — trier les
  *événements* du plus récent choisissait ceux dont les avis ne sont pas encore arrivés, donc
  les lignes les **moins** susceptibles d'en porter. La clé étrangère rend cette double lecture
  inutile : on interroge `ota_reviews` directement.
- ⚠️ **La borne globale trie par DATE, pas par ordre d'insertion.** La `Map` se remplit voie 1
  puis voie 2 : trancher sur ses clés prenait toute la voie 1 avant de regarder la voie 2. Un
  `order` posé dans chaque voie n'ordonne qu'à l'intérieur d'une voie — la promesse « les plus
  récents » ne tenait pas dès qu'il y en avait deux.
- ⚠️ **Le coût : une voie = QUATRE requêtes** (un comptage par verdict), et l'endpoint en lance
  jusqu'à deux séries. Une voie par bien donnait **88 requêtes** par chargement de PWA pour un
  hôte à cinq biens — sur un endpoint ouvert sans session. Les intervalles qui partagent les
  **mêmes bornes** sont donc regroupés en un seul `.in('property_id_ref', …)` : même sémantique,
  moins d'allers-retours. Mesuré : Régina passe de 5 voies à 3, Tiphaine de 2 à 1, résultats
  identiques. La liste de références est tronçonnée à 100, pour la même raison d'URL que
  `MAX_IDS` — l'oublier aurait recréé un cran plus loin le défaut qu'on venait de fermer.
- ⚠️ **La voie « ménage précis » a besoin d'une relation DÉCLARÉE.** PostgREST n'expose un embed
  que si une clé étrangère existe : c'est l'objet de
  `migrations/2026-09-14-ota-reviews-menage-event-fk.sql`
  (`ON DELETE SET NULL`, jamais `CASCADE` — un avis est un fait, il redevient non attribué, il
  ne disparaît pas). Son absence est toute l'origine de la borne.

### Installation PWA (facultative)
L'app est installable sur l'écran d'accueil :
- **Android (Chrome)** : menu ⋮ → **Installer l'application / Ajouter à l'écran d'accueil**.
- **iOS (Safari)** : **Partager** → **Sur l'écran d'accueil**.
L'icône « Clean » apparaît alors comme une app ; elle **fonctionne hors-ligne** et se synchronise au
retour du réseau.

## 2. Pas de prestataire / l'hôte fait le ménage lui-même
- **Le conditionnement ménage → code ne s'applique que si un suivi ménage existe** sur le bien.
  « Suivi existe » = **un prestataire est affecté au bien** OU **au moins un ménage déjà validé**.
  **Sans suivi ménage** (bien géré en direct, pas d'app ménage, aucun prestataire), le code d'accès
  **part normalement** — il n'est **jamais bloqué** en attente d'une validation impossible. Un
  prestataire **fraîchement affecté** (aucun ménage encore validé) **active** déjà le conditionnement.
- Quand un suivi existe : pour un **2ᵉ voyageur et suivants**, le code n'est envoyé qu'après
  **validation du ménage** du séjour précédent. Le **premier voyageur** est toujours exempté.
- **L'hôte peut être son propre prestataire** : il se crée un lien prestataire sur ses propres biens
  et valide lui-même les ménages (active alors le conditionnement).

## 3. Dévalidation d'un ménage
- Un ménage validé **peut être décoché** (`markUndone`) : la validation est supprimée et
  `last_menage_at` est **recalculé** sur les ménages restants (s'il n'en reste aucun, la valeur est
  **laissée telle quelle**, pas remise à zéro).
- **Effet sur le code voyageur** :
  - si le code était **déjà envoyé**, **dévalider ne l'annule pas** (le code reste valable) ;
  - si le code **n'était pas encore parti** (en attente du ménage), dévalider **re-bloque** l'envoi
    jusqu'à une nouvelle validation.

## 4. Réponses type support
- « J'ai perdu le lien » → l'hôte le retrouve et le **recopie** dans **App ménage → Prestataires**
  (bouton 📋). Le lien est **stable** ; pour en changer, **supprimer + recréer** le prestataire.
- « J'ai validé par erreur » → **décocher** le ménage. Si le code voyageur est **déjà parti**, il
  reste valable ; sinon l'envoi est re-bloqué jusqu'à re-validation.
- « Le prestataire ne voit pas un ménage » → vérifier : le **bien est-il coché** pour ce prestataire ;
  la **date tombe-t-elle dans la fenêtre** (14 j passés + visibilité future) ; la **réservation
  est-elle bien synchronisée** (présente dans le planning du bien) ; la réservation n'est-elle pas
  **annulée** (les annulations ne créent pas de ménage).

## Lien avec les codes d'accès
La validation du ménage est la **condition d'envoi du code** voyageur (sauf 1er voyageur). Détail
dans `codes-acces.md`.


## ⚠️ « Marquer fait » côté hôte ne vit que dans le navigateur

Trouvé au test humain de l'étape 5 : basculé sur un compte partagé avec
`menages: read`, le bouton « ✓ Marquer fait » restait actif.

**Diagnostic** : ni faille de périmètre, ni refus serveur — une troisième
possibilité. `markDone()` dans `apps/menages/index.html` n'écrit **rien en
base** : il ne touche que `localStorage['menages-done']`.

**Conséquences, indépendantes de la délégation :**

- Un ménage marqué fait par le prestataire dans sa PWA écrit `menage_done`
  (117 lignes en production via `api/menages-public`) — l'hôte **ne le voit
  pas**.
- L'hôte ne retrouve pas ses propres marquages sur un autre appareil.
- Rien n'est partagé dans l'équipe.

Le bouton est désormais retiré en lecture seule — il donnait l'illusion d'une
action partagée. Mais **le défaut de fond reste** : la page hôte doit être
branchée sur `menage_done`, comme la PWA l'est déjà. Chantier à part.

## Backlog — notifications PUSH de la PWA prestataire

**Lot dédié, après le chantier garde.** Web Push via le service worker qui existe
déjà (`apps/menages/sw.js`) : un canal **natif et gratuit** pour les propositions
de ménage et les rappels, là où le SMS coûte à chaque envoi sur la clé Brevo de
l'hôte.

Ce qu'il faudra :
- un **abonnement push par prestataire**, stocké côté serveur (endpoint +
  clés du navigateur), posé depuis la PWA à l'acceptation de la permission ;
- l'**envoi depuis le serveur en VAPID** (paire de clés à générer, la publique
  servie à la PWA, la privée en variable d'environnement) ;
- un **repli SMS pour l'urgent** quand la prestataire n'a pas d'abonnement — le
  push ne remplace pas le canal d'urgence, il l'économise.

⚠️ **iOS exige que la PWA soit installée sur l'écran d'accueil** pour recevoir
des notifications ; sur Android le navigateur suffit. À documenter dans
`pages/guide.html`, au même endroit que l'installation de la PWA — sans quoi une
prestataire sur iPhone ne recevra jamais rien sans comprendre pourquoi.

⚠️ **Un abonnement push n'est pas une garantie de réception** : permission
révoquée, appareil éteint, abonnement expiré. Le serveur doit lire le retour de
l'envoi et le traiter comme `notifierAssignation` traite déjà le SMS — sur la
**valeur de retour**, jamais sur l'absence d'exception. C'est le défaut qui a
fait afficher « Elle a été prévenue » sans que rien ne parte.

## Limite produit : les biens Beds24 ne se pilotent pas dans le calendrier

Les prix et disponibilités d'un bien Beds24 se modifient **dans Beds24**.
HôteSmart n'y pousse pas d'ARI — c'est assumé, pas un défaut.

Jusqu'ici la mention vivait dans le sélecteur multiple du calendrier : il fallait
l'**ouvrir** pour la voir. Un hôte 100 % Beds24 arrivait donc sur un calendrier
vide sans explication, et un membre dont le périmètre ne contient que du Beds24
encore plus — lui ne peut même pas changer de bien.

Rendu explicite :

- **Bureau** : bandeau permanent nommant les biens concernés, avec un message
  distinct quand **aucun** bien n'est pilotable.
- **Mobile** : la page les *proposait* dans son sélecteur, et l'hôte découvrait
  le refus seulement à l'enregistrement (`local_only`). Ils en sont désormais
  exclus, et leur absence est expliquée.

## Le clic « je ne suis pas disponible » — refonte v2, lot 1 (17 septembre 2026)

Verdict des prestataires sur la v1 : **« trop lent »**, reproche n° 1. Il était
mérité, et la cause n'était pas celle qu'on suppose.

### La mesure, avant tout correctif

Un clic coûtait **deux allers-retours réseau enchaînés**, pas un :

```
envoiEnCours = true              ← tout le calendrier gelé
la case passe à 45 % d'opacité   ← elle ne change PAS d'état
await envoyer(...)               ← requête 1 : l'écriture
await chargerDisponibilites()    ← requête 2 : relecture COMPLÈTE
```

La relecture coûte **6 requêtes base enchaînées** côté serveur (`public_tokens`
→ `profiles` → `profile_permissions` → exceptions → règles → congés) pour des
données déjà en mémoire. L'écriture en refait 3 pour son propre contrôle de
droits : **~10 allers-retours base par clic**.

Plancher mesuré en production le 17 septembre, jeton invalide — donc **une
seule** requête base avant le refus :

```
401  1,073 s    401  0,708 s    401  0,787 s    401  0,798 s    401  0,422 s
```

**~0,8 s médian pour le cas le plus court possible**, depuis un poste filaire.
Le vrai clic en faisait dix fois plus, deux fois de suite, sur un téléphone.

⚠️ **Ce n'était PAS le repeint.** `peindreMesJours` redessine 31 cases en DOM
local : négligeable. Chercher du côté du rendu aurait fait perdre le lot.

### Le correctif : rendu optimiste, et rien de plus

L'état bascule **tout de suite**, l'envoi part derrière, et **on ne relit plus** —
basculer un jour ne change ni les règles ni les congés, la relecture ne
rapportait rien que l'écran ne sache déjà.

⚠️ **Le rattrapage est la contrepartie, pas une option.** Un rendu optimiste qui
ne sait pas revenir en arrière ne rend pas l'écran rapide : il le rend
**menteur**, ce qui est pire que lent. Sur échec on remet l'état exact d'avant et
on le dit — « Connexion impossible. Votre journée n'a pas changé. »

⚠️ **Verrou par jour, plus par écran.** `envoiEnCours` gelait tout le
calendrier : taper un second jour pendant l'envoi du premier ne faisait rien,
sans le moindre signe — ce qui se lit « l'application ne répond pas ». On
n'empêche plus que la course sur **le même jour**, la seule qui puisse partir en
double.

La ligne créée localement ne porte **pas d'`id`** : les deux écritures se font
par DATE (`declarer`/`retirerIndisponibilite`) et le rendu ne lit que `date`,
`available` et `source`. La classe `.dispo-case.envoi` (45 % d'opacité) est
supprimée : il n'y a plus d'attente à signaler puisque l'état bascule.

### ⚠️ La place du verrou est le piège

Première version du correctif, attrapée en me relisant : `enVolParJour` était
testé **après** la bascule optimiste. Une seconde tape sur le même jour
inversait donc l'écran, puis sortait **sans rien envoyer**. La première écriture
aboutissait, et l'écran affichait durablement **l'inverse** de ce que le serveur
avait enregistré — exactement le mensonge que le rattrapage existe pour
empêcher, réintroduit par la garde censée protéger l'écriture.

Le test ne l'avait pas vu parce qu'il **comptait les écritures** sans regarder
l'état final : une seule écriture, test au vert, écran faux. Il vérifie
désormais les deux, et la contre-épreuve a été refaite en réintroduisant le
défaut — il tombe.

**Règle à retenir : un verrou qui protège une écriture se pose AVANT la
mutation qu'il garde, jamais entre les deux.**

### ⚠️ Un verrou par jour impose un rattrapage PAR JOUR

Trois défauts trouvés en review, tous la même racine : le rattrapage restituait
un **instantané de tout le tableau** alors que le verrou était devenu par jour.

1. **L'échec d'un jour effaçait l'absence d'un autre.** Deux écritures peuvent
   être en vol en même temps ; l'échec de la première remettait l'état d'avant la
   seconde, effaçant de l'écran une absence pourtant enregistrée côté serveur.
2. **Un rattrapage tardif écrasait des données fraîches.**
   `chargerDisponibilites` remplace `mesJours` **en entier** : restituer un
   instantané par-dessus effaçait ce que le rechargement venait d'apprendre —
   par exemple une absence que l'employeur venait de poser.
3. **Un rechargement en cours d'envoi faisait retomber la case.** Le serveur rend
   l'état qu'il *connaît* ; il ne connaît pas encore l'écriture partie à
   l'instant. Revenir sur l'onglet pendant un envoi faisait retomber la case,
   avec « ✓ Absence enregistrée » toujours affiché au-dessus.

Le correctif tient en trois pièces : le rattrapage ne touche **que le jour
concerné**, il **ne fait rien** si `mesJours` a été remplacé entre-temps
(comparaison d'identité), et `enVolParJour` est devenu une **Map** portant la
valeur voulue, que `reappliquerEnVol()` repose après chaque rechargement.

**Règle : lever un verrou global oblige à reprendre tout ce qu'il protégeait
implicitement.** Ici il garantissait qu'aucune autre écriture ni aucun
rechargement ne pouvait s'intercaler — trois invariants, gratuits tant qu'il
était là, à reconstruire un par un dès qu'il est parti.

### ⚠️ On n'affirme pas ce qu'on ne sait pas

Le chemin `catch` annonçait « Connexion impossible. Votre journée n'a pas
changé. » Or `fetch` lève aussi bien quand la requête n'est **jamais partie** que
quand c'est la **réponse** qui s'est perdue — et `declarerIndisponibilite` est
idempotent côté serveur, donc le second cas laisse l'absence bien enregistrée.
La phrase était donc fausse une fois sur deux, et depuis la disparition de la
relecture systématique, plus rien ne venait la corriger.

Désormais : on **redemande au serveur** (`relireSilencieusement`, sans panneau
d'erreur), et c'est sa vérité qui s'affiche. Si lui non plus ne répond pas, alors
seulement on restitue, avec une phrase qui n'affirme rien de plus —
« Connexion impossible. Réessayez dans un instant. »

⚠️ Distinction qui porte tout : un **`!ok`** est un refus **connu** (le serveur a
répondu non) — on restitue et on l'affirme. Un **`catch`** est une issue
**inconnue** — on va vérifier avant de parler.

### La contre-épreuve

Les tests neufs ont été passés **contre l'ancien code** (`git stash` du seul
`public.html`) : 4 des 5 tombent.

```
✖ un clic = UNE écriture, et AUCUNE relecture
✖ la case bascule AVANT que le serveur ait répondu
✖ le calendrier n'est plus GELÉ pendant l'envoi
✖ une COUPURE en cours d'envoi REMET la journée comme elle était
```

Les deux autres passaient déjà : ils **gardent un acquis** (pas de double envoi
sur le même jour, rattrapage sur refus serveur) plutôt que de prouver un ajout —
et c'est dit dans leur commentaire, pour qu'on ne les lise pas comme des preuves.

⚠️ Le harnais a reçu une **suspension d'écriture déterministe**
(`suspendreEcriture` + `libererEcritures()`). Sans elle, on ne peut pas
distinguer « l'écran a basculé tout de suite » de « l'écran a attendu le
serveur » — c'est-à-dire qu'on ne peut pas tester le défaut qu'on vient de
corriger. Une première version minutait (`souffler(10)` contre un délai de
120 ms) : ça tient sur un poste au repos et lâche sur une machine chargée, ce
qui fait d'un test un tirage au sort. L'écriture reste désormais en vol tant que
le test ne la libère pas — aucune horloge dans la boucle.

⚠️ **Deux contre-épreuves ont trouvé des tests faux avant de valider du code.**
L'un comptait les écritures sans regarder l'état final : il passait alors que
l'écran affichait l'inverse du serveur. L'autre laissait l'écriture **réussir**,
donc n'exerçait jamais le rattrapage qu'il prétendait éprouver. Un test qui ne
tombe pas sur le code défectueux ne prouve rien — c'est la seule façon de le
savoir.

Deux tests existants protégeaient une mécanique disparue (`.envoi`). Ils ont été
**réorientés sur le vrai invariant** — le rattrapage — plutôt que supprimés : le
cas qu'ils décrivaient (une coupure en sous-sol) reste le cas fréquent.

## Le calendrier fusionné de la PWA — refonte v2, lot 2 (17 septembre 2026)

Le calendrier au mois porte désormais **trois informations dans la même case** :
si elle travaille (le fond), ce qu'elle a à faire (les points), et ce que
**personne** ne fait (la bulle).

### Ce qu'est un « ménage à prendre »

Ceux que **personne ne porte**, sur **ses biens**. Trois états produisent un
ménage durablement sans responsable, et deux seulement sont proposés :

| état | proposé ? | pourquoi |
|---|---|---|
| `orphaned` | **oui**, quel que soit `assigned_by` | quelqu'un a refusé, ou toutes les candidates ont été sollicitées sans suite. Le cron ne le réassigne jamais — « une boucle dont personne ne sortirait » |
| `unassigned` sans verrou | **oui** | aucune candidate disponible ce jour-là. Le cron réessaie toutes les 5 min, sans succès, par conception |
| `unassigned` + `assigned_by = 'manual'` | **NON** | l'hôte a **désassigné à la main**. Laisser un ménage sans personne **est** une décision (§3) : on ne la défait pas par une bulle |

Dans les deux cas proposés, l'hôte a déjà été alerté et **rien ne se débloque
seul**. Cette fonctionnalité est la résolution humaine qui manquait.

### ⚠️ `assigned_by = 'manual'` a DEUX sens, et s'y fier seul vide la fonctionnalité

**Attrapé en review, et c'était le défaut central.** Trois écrivains posent ce
verrou :

| écrivain | statut écrit | ce que ça veut dire |
|---|---|---|
| `api/menages.js` — l'hôte désassigne | `unassigned` | **décision de l'hôte** |
| `api/menages-public.js` — un refus, et personne ne porte | `orphaned` | **un refus**, l'hôte n'y est pour rien |
| `sync-menages-entite.js` — résurrection | `accepted` chez sa porteuse active, sinon `orphaned` | conserve le verrou d'avant, quel qu'il soit (porteuse rendue depuis le 29 novembre 2026) |

Filtrer sur `assigned_by <> 'manual'` écartait donc **tous les ménages refusés** —
c'est-à-dire le cas principal, celui qui a le plus besoin d'un preneur. Et la
prise répondait « Votre hôte gère ce ménage lui-même » à quelqu'un qui regardait
un ménage auquel l'hôte n'avait jamais touché.

**C'est le STATUT qui tranche** : `unassigned` + `manual` = l'hôte a désassigné,
on n'y touche pas ; `orphaned` = personne ne porte, on propose.

⚠️ **Imprécision connue et assumée** : une résurrection force `orphaned` même sur
un verrou d'hôte, qui redevient donc proposable. Il faut qu'une réservation
disparaisse puis revienne sur un ménage désassigné à la main. Se tromper dans ce
sens-là **rend un ménage à quelqu'un** ; se tromper dans l'autre **laisse un
logement sale**. Le vrai correctif est un marqueur distinct en base —
`assigned_by` mélange « décision de l'hôte » et « refus ». **Dette ouverte.**

### ⚠️ On rouvre ici, délibérément, une lecture fermée le 14 septembre

Le « pont de convergence » laissait un jeton **sans profil** voir « ce qui n'est
assigné à personne » — et le lien orphelin de Tiphaine rendait **11 séjours avec
les noms des voyageurs**. Servir « ce qui n'est assigné à personne » est
littéralement la forme de données qui a fuité.

Ce qui rend cette lecture-ci sûre n'est pas qu'elle soit plus petite, c'est
qu'elle porte les **trois gardes qui manquaient à l'autre** :

1. **Profil actif exigé** — `profilActifDuJeton`, vérifié avant les lectures lourdes ;
2. **Ses biens uniquement** — `propIds`, déjà résolu depuis le token ;
3. **Aucune donnée voyageur** — ni nom, ni occupation, ni arrivée. Un ménage qui
   n'est pas le sien lui dit **où** et **quand**, jamais **qui**.

C'est la troisième qui fait la différence, et un test la garde : la feuille
d'une offre ne doit contenir aucun des mots « Voyageur », « Adultes »,
« Enfants », « Arrivée ».

### ⚠️ Deux pièges SQL sur le même filtre

**Le NULL.** `assigned_by <> 'manual'` vaut NULL — donc faux — quand la colonne
est nulle. Une ligne **sans** `assigned_by` est pourtant le cas le plus courant.
Il faut nommer le NULL : `assigned_by.is.null,assigned_by.neq.manual`.

**Le refiltrage en JS ne rattrape rien.** Le premier jet refiltrait après coup —
ce qui ne peut pas récupérer des lignes que SQL n'a jamais rendues. Un filtre
trop large se corrige en JS ; un filtre trop étroit, jamais.

### Les cinq gardes de la prise (`prendreMenage`)

Les gardes de la **lecture** disent ce qu'on **affiche** ; elles ne protègent
rien d'un appel forgé. Elles sont donc toutes refaites à l'écriture :

1. **Être quelqu'un** — profil actif, sinon l'assignation se ferait au nom de personne ;
2. **Ses biens** — `property_ids` du token (vide = périmètre total, comme partout ici) ;
3. **Pas un ménage passé** — en heure de **Paris** : entre minuit et 2 h l'été, l'UTC est encore la veille ;
4. **Il doit vraiment n'être à personne** — ni porteur, ni proposition en cours, ni verrou de l'hôte, et un statut proposable ;
5. **La course** — la condition est **refaite dans l'écriture**, où elle est atomique (`.is('provider_id', null)`…). Zéro ligne mise à jour = course perdue, donc **409**, jamais un faux succès : sinon elle s'organise autour d'un ménage qui ne lui revient pas.

⚠️ **La prise pose `assigned_by = 'manual'`** — et ne pas l'écrire était un
défaut, trouvé en review. `poserPropositionsDues` sélectionne exactement
`assigned_by = 'auto'` et ne protège le porteur que **s'il est la personne de
garde du jour**. Or ce qu'elle vient de prendre n'a, par construction, personne
de garde : le cron le proposait donc à quelqu'un d'autre, dont l'acceptation le
lui **retirait sans un mot**.

Le verrou dit « quelqu'un a décidé », pas « l'hôte a décidé » — c'est le sens que
lui donne déjà la résurrection (« Décision humaine, conservée »).

### ⚠️ Pas de rendu optimiste sur la prise — contrairement au clic d'absence

Une absence ne concerne qu'elle : si l'envoi échoue, on remet sa journée comme
avant et personne d'autre n'a rien vu. **Prendre un ménage est une course avec
ses collègues.** Afficher « il est à vous » avant que le serveur ait tranché lui
ferait organiser sa journée autour d'un ménage qu'une autre vient peut-être de
prendre. On attend donc le verdict — et comme l'appel est unique, il reste court.

C'est la limite du rendu optimiste, et elle vaut d'être dite : il convient quand
l'écriture ne peut **pas** être refusée pour une raison qu'on ignore.

### Un jour d'absence garde ses offres

La bulle reste à **pleine opacité** sur un jour éteint : le jour recule, pas
l'offre. Prendre ce ménage la rend disponible **pour lui seul** — le reste de sa
journée ne change pas, et la feuille le lui dit explicitement. Sans cette phrase,
elle croit annuler son absence entière.

### ⚠️ Le piège du harnais de test

Une première version des tests posait `bookings` et `aPrendre` à la main après le
montage. Le boot du module appelle `loadData`, qui les **écrasait aussitôt** avec
la réponse du double — les tests échouaient sans que le code soit en cause. Les
données sont désormais servies **par le double**, ce qui fait passer le test par
le vrai chemin de chargement.

⚠️ Et un commentaire contenant des **backticks**, écrit à l'intérieur d'un
template literal, en ferme la chaîne : le fichier de test entier ne compilait
plus. Le message (`Unexpected identifier`) ne désigne pas l'endroit fautif.

### Ce que la review a fermé d'autre sur le lot 2

**La bulle était estompée par des sélecteurs qui l'attrapaient sans le savoir.**
`.dispo-case.off > span:first-of-type` visait le numéro du jour — mais la bulle
est posée **avant** lui dans le balisage, donc c'est elle que le sélecteur
atteignait : un jour absent portant une offre estompait **l'offre** et laissait la
date en clair, l'inverse exact de la décision. Même piège sur
`.dispo-case.conge span`, qui rendait l'offre invisible à 25 % sur une case que le
lot garde justement cliquable. Le numéro porte désormais une classe.

⚠️ **Règle** : dès qu'une case reçoit un second enfant, tout sélecteur qui disait
« le span » ou « le premier span » désigne autre chose qu'avant.

**Les points ne se posaient pas sous le numéro.** `.dispo-case` est `display:flex`
sans `flex-direction: column` : les points s'alignaient **à côté** de la date, la
poussant hors du centre — et à quatre ménages le même jour (aucun plafond) la
ligne débordait la case de 44 px.

**Le marqueur « absence posée à la main » entrait en collision.** Il dessine un
point ; le lot 2 en a ajouté d'autres. Deux points de sens différent dans 44 px,
c'est un seul point qu'on ne sait plus lire. Il est passé en haut à gauche, et
**ancré** — sans `left`, il suivait le flux, donc bougeait au passage en colonne.

**La légende décrivait des couleurs disparues.** Elle montrait encore le rouge des
jours absents et ignorait les deux marques ajoutées. Une légende qui montre des
couleurs absentes de l'écran est pire qu'une légende absente : elle fait douter de
ce qu'on voit.

**Le filtre de biens ignorait les offres**, puis les a fait disparaître. Première
version : `aPrendreDu` ne filtrait pas, donc masquer un logement laissait ses
bulles. Le correctif les a fait disparaître **partout** — parce que la liste des
biens ne venait que de **ses** réservations, et qu'un bien où elle n'a rien
d'assigné est justement le cas le plus fréquent d'un ménage que personne ne fait.
Les biens des offres entrent donc désormais dans cette liste.

**La garde de format manquait sur `prendreMenage`.** Ses voisines
(`accepterMenage`, `markDone`) vérifient `^\d{4}-\d{2}-\d{2}$`. Sans elle, la
garde « pas un ménage passé » — une comparaison de **chaînes** — se contourne :
`"2026-9-7"` est lexicographiquement **supérieur** à `"2026-09-17"` (parce que
`'9' > '0'`), alors que Postgres le lit comme le 7 septembre pour retrouver la
ligne.

**L'échec de la trace d'assignation était muet.** C'est le seul canal par lequel
l'hôte apprend le transfert. Le ménage, lui, **est** pris — l'écriture atomique a
abouti — donc on rend le succès, mais on crie dans les logs : un transfert sans
trace ne doit pas passer inaperçu des deux côtés.

### ⚠️ Deux tests qui ne testaient rien

**Un test à sortie silencieuse.** « Un jour passé à prendre ne s'ouvre pas »
contenait `if (!el) return` : le 1er ou le 2 du mois, le jour visé tombe hors du
calendrier rendu et le test passait **sans rien éprouver** — la garde aurait pu
régresser deux jours par mois sans un mot.

**Et sa correction a introduit un bug de fuseau.** `new Date(y, m, 1)` est minuit
**local**, `iso()` formate en **UTC** : à l'est de Greenwich, le 1er du mois
retombait sur le dernier jour du mois précédent. Le test échouait pour une raison
qui n'était pas la sienne. Il construit désormais sa date par la même arithmétique
que le reste du fichier.

## DETTE — `assigned_by` mélange deux décisions (lot à venir)

**Constat du 17 septembre 2026, à la refonte PWA v2 lot 2.**

La colonne `assigned_by = 'manual'` sert aujourd'hui de verrou pour **deux
décisions qui n'ont rien à voir** :

| écrivain | statut écrit | décision réelle |
|---|---|---|
| `api/menages.js` | `unassigned` | l'**hôte** a désassigné à la main |
| `api/menages-public.js` (refus) | `orphaned` | une **prestataire** a refusé, personne ne porte |
| `api/menages-public.js` (prise, lot 2) | inchangé | une **prestataire** s'est saisie du ménage |
| `lib/cleaning/sync-menages-entite.js` | `accepted` chez sa porteuse active, sinon `orphaned` | résurrection : conserve le verrou d'avant, **quel qu'il soit**, et sa porteuse (29 novembre 2026) |

Le lot 2 s'en sort en lisant le **statut** : `unassigned` + `manual` = l'hôte,
`orphaned` = personne ne porte. Ça tient pour les trois premiers écrivains.

⚠️ **Ça ne tient pas après une résurrection.** Elle force `orphaned` même sur un
verrou d'hôte, qui redevient donc proposable dans les bulles. Il faut qu'une
réservation disparaisse puis revienne sur un ménage que l'hôte avait désassigné
à la main — rare, mais réel.

**Pourquoi on a choisi cette imprécision-là.** Les deux erreurs ne coûtent pas la
même chose : se tromper dans ce sens **rend un ménage à quelqu'un** ; se tromper
dans l'autre **laisse un logement sale**. Entre proposer à tort un ménage que
l'hôte voulait garder et faire disparaître tous les ménages refusés, le choix
n'était pas difficile — mais c'est un choix, pas une solution.

### Ce que le lot devra faire

Distinguer la décision en base plutôt que la déduire. Deux pistes :

1. **Une valeur par décideur** — `assigned_by` passe de `'auto' | 'manual'` à
   `'auto' | 'hote' | 'prestataire'`. Le plus direct, mais il touche tous les
   lecteurs de la colonne (`poserPropositionsDues` filtre sur `'auto'`, la
   résurrection teste `=== 'manual'`).
2. **Une colonne `verrou_par`** à côté, que la résurrection conserve telle
   quelle. Plus additive, moins de lecteurs à reprendre.

⚠️ **Le test qui tranchera** : un ménage désassigné par l'hôte, dont la
réservation disparaît puis revient, ne doit **jamais** réapparaître dans
`a_prendre`. Aucun test ne couvre ce chemin aujourd'hui.

### Passe de vérification des correctifs — ce qu'elle a encore trouvé

Deux constats mineurs, corrigés :

**Les bornes d'écriture étaient plus larges que celles de lecture.** `a_prendre`
borne en haut à `visibility_days` ; `prendreMenage` ne bornait que le passé.
« Lisible donc prenable » était vrai, l'inverse non — un appel forgé pouvait
prendre un ménage au-delà de la fenêtre que l'hôte a ouverte. Aucune donnée n'en
sortait, mais **une garde d'écriture plus large que sa lecture finit toujours par
être celle qui compte**.

**Un test rouge à partir d'UTC+12.** `AUJ` est ancré en UTC (`Date.UTC(…, 12)`)
mais `getDate()` est un getter **local** : au-delà d'UTC+12, midi UTC bascule au
jour local suivant et la date visée retombait hors du calendrier rendu. Corrigé
en `getUTCDate()`, vérifié en local, à UTC+12 et à UTC−11. Et la sortie
silencieuse du 1er du mois passe par `ctx.skip()` : un test qui ne s'exécute pas
doit le dire.

⚠️ **Dette repérée au passage, hors lot** : `le passé ne se modifie pas`
(`tests/pwa-mes-jours-dom.test.js`) échoue à **UTC−11**, et c'est **antérieur au
lot 2** — vérifié en remisant le lot. Même famille que ci-dessus : le fichier
mélange des dates ancrées en UTC et des getters locaux.

**Couverture serveur ajoutée.** La passe a relevé que le lot n'était éprouvé que
côté DOM. `tests/pwa-prendre-menage.test.js` tient désormais les cinq gardes de
l'écriture, le filtre de lecture, l'absence de donnée voyageur, le verrou posé à
la prise — avec une contre-épreuve sur `poserPropositionsDues`, pour que le jour
où son filtre `'auto'` changera, la protection posée ici soit revue.

## Lots 3 et 4, et le vrai coupable de la lenteur (17 septembre 2026)

### Le clic sur une date n'était pas en cause

Test humain en production : « toujours beaucoup trop lent ». Vérification faite
sur le code **réellement servi** : `basculerMonJour` y est bien optimiste
(`appliquerJour()` puis `peindreMesJours()` avant tout `await`). Le lot 1
fonctionnait.

**Cinq autres chemins de la même vue avaient gardé l'ancien circuit** — écriture
puis `await chargerDisponibilites()`, la relecture à 6 requêtes base, écran
verrouillé pendant les deux :

| fonction | ce qu'elle pilote |
|---|---|
| **`enregistrerMesJours`** | **les 7 cases de jours** — le reproche |
| `basculerMonAlternance` | semaine A/B |
| `inverserMonAncrage` | inverser A↔B |
| `poserMonConge` / `retirerMonConge` | les congés |

⚠️ **Le service worker est hors de cause** : il est en *network-first*, un
navigateur en ligne ne sert jamais d'ancien code. `CACHE_VERSION` a quand même
été bumpé — une PWA **installée**, ouverte hors ligne puis revenue, garde
l'ancienne coquille dans l'ancien cache.

### Le verrou était lui-même un correctif

`verrouillerMesCases` avait été posé pour un vrai défaut : une seconde tape
partait dans un `return` **muet** — le navigateur avait déjà coché, la requête ne
partait pas, le repeint décochait, et le message affichait « ✓ » pour le geste
**précédent**. Il rendait l'attente **visible** ; il ne la supprimait pas.

Il est donc **remplacé, pas supprimé** : chaque geste part, et un **numéro
d'ordre** décide qui a le dernier mot — `reglerMesJours` envoie l'état complet lu
à l'instant de l'envoi, donc le dernier envoi est la vérité. Aucun geste avalé,
rien ne gèle.

### ⚠️ Rendre la main tôt n'est PAS généralisable — deux constats critiques

J'avais appliqué le même « rendre la main, réconcilier derrière » aux quatre
autres chemins. **C'était faux, et coûteux.**

**Alternance A/B — perte de tous les jours récurrents.** `forceAlternee` est posé
*avant* la relecture : pendant toute la fenêtre, `enQuinzaine()` rend déjà `true`
alors que le DOM ne contient encore que des cases `data-lot="simple"`. Une tape
dans cet intervalle appelle `lotsASoumettre(true)`, qui lit les lots « a » et
« b » — **tous deux vides** — et envoie deux lots vides. Elle perdait **tous** ses
jours récurrents, donc était comptée **disponible tous les jours**, pendant que
l'écran affichait « ✓ Vos jours sont enregistrés ».

**Ancrage et congés**, même famille : les lignes A/B affichent encore l'ancien
arrangement (une tape réécrit l'ancrage d'avant) ; la ligne de congé reste
cliquable (une seconde tape transforme une annulation **réussie** en
« Impossible d'annuler »).

**La règle : on ne peut rendre la main avant la relecture que si rien dans le DOM
ne peut produire une écriture fausse pendant la fenêtre.** Sur ces quatre
chemins, le DOM **est** la source de l'écriture suivante, et il affiche encore
l'état d'avant. Seul `enregistrerMesJours` s'en passe — là, le DOM est déjà la
vérité qu'on envoie, et un numéro d'ordre départage.

⚠️ **Et lever `envoiEnCours` rendait les autres écrivains aveugles.** Ils gardent
tous leur `if (… || envoiEnCours) return` : cocher mercredi puis toucher « une
semaine sur deux » faisait calculer l'alternance sur un `mesJours` d'**avant** —
mercredi disparaissait sans un mot. D'où `ecrituresRegles`, un **compteur** (la
fonction se rappelle elle-même : un booléen serait baissé par l'appel interne
pendant que l'externe est encore en vol).

### Lot 4 — la porte des avis

Le ratio remplace l'onglet. ⚠️ **La porte et les chiffres n'ont pas la même
condition**, et les confondre enferme dehors :

| situation | chiffres | porte |
|---|---|---|
| comptage sûr | affichés | ouverte |
| panne / comptage tronqué | **tus** — jamais un faux chiffre | **ouverte** (« Mes avis › ») |
| sonde en 503 | tus | **ouverte** — le serveur parle, donc le droit existe |
| droit absent ou **retiré** | — | **fermée** — un ratio survivant au retrait du droit serait une fuite |

Deux défauts trouvés en review sur ce seul point : la porte **survivait au
retrait du droit**, et sur un 503 elle s'ouvrait **vide** (l'`innerHTML` du
premier chargement) pendant que l'onglet avait disparu — plus aucun accès aux
avis, sur le cas même où la vue sait expliquer la panne.

### Lot 3 — la liste des 30 jours

Sous le calendrier : il dit **où** et **quand**, elle dit **quoi**. Ses ménages et
ceux à prendre **mêlés**, triés par date — les séparer obligeait à comparer deux
colonnes pour savoir ce qu'il y a mardi. Ce qui les distingue est leur **allure**.

Trois défauts : les bornes étant inclusives des deux côtés, « 30 prochains
jours » en couvrait **31** ; `data-jour` interpolait une date **serveur** sans
échappement, alors que les bornes de fenêtre sont des comparaisons de chaînes ;
et une **redéclaration de `jourLisible`** cassait le parsing du bloc entier —
attrapée par `js-navigateur-parse` avant le navigateur. La fonction existait
déjà, en plus robuste.

⚠️ **Le filtre de biens ne filtrait qu'une vue sur deux.** Ses gestionnaires
n'appelaient que `routeRender()`, qui ne repeint pas « Mes jours » : masquer un
bien y laissait ses bulles et ses lignes jusqu'au prochain changement d'onglet.

### ⚠️ Un test qui n'assertait rien, et qui couvrait un comportement absent

« La liste suit le filtre de biens » cherchait `input[value="p9"]` — or
`renderFilters` n'émet **pas** d'attribut `value`. Le sélecteur ne trouvait jamais
rien, le `if (c)` sautait tout le corps, et le test passait à vide **sur un
comportement qui n'existait pas**. C'est en le corrigeant qu'on a trouvé le
défaut du filtre.

⚠️ Le harnais a reçu une **suspension de lecture** (`suspendreLectures()` /
`libererLectures()`) : la fenêtre fautive de l'alternance s'ouvre **après**
l'écriture, pendant la relecture. Tenir l'écriture ne l'atteint jamais — vérifié
en réintroduisant le défaut, le test passait sur du vide.

## Lot 5 — le délai de retrait, réglé par l'hôte (17 septembre 2026)

Une prestataire qui a pris un ménage peut s'en retirer **seule** tant qu'il reste
assez de temps ; passé le délai, elle prévient l'hôte. C'est lui qui fixe ce
délai, pour tout son parc.

### ⚠️ Le premier réglage ménage à portée COMPTE

Table **`menage_reglages`**, une ligne par hôte (`user_id` en clé primaire).

Tous les réglages ménage existants vivent sur `public_tokens`
(`visibility_days`, `ratio_periode`) : ils sont **par prestataire**, et c'est
juste — ils décrivent ce que *cette personne* voit. Le délai de retrait, lui, est
une règle qui vaut pour tout le parc. Le poser sur `public_tokens` obligerait à
le répliquer sur chaque jeton, et il **divergerait au premier prestataire
ajouté** : l'hôte croirait avoir réglé une règle, il en aurait réglé N.

**Défaut 24 h**, borné à `[0, 168]`. Le ménage est accroché à un départ ; ce
qu'il faut protéger, c'est le temps pour l'hôte de trouver quelqu'un avant
l'arrivée suivante. 24 h se dit « la veille », une unité qu'une prestataire
comprend sans calcul. **0 est légitime** — l'hôte qui préfère savoir tôt qu'une
prestataire ne viendra pas, plutôt que de la voir renoncer sans le dire. Au-delà
d'une semaine, accepter un ménage « à prendre » reviendrait à s'engager sans
pouvoir se dédire, et personne n'en prendrait.

⚠️ **Un compte sans ligne applique le défaut. Ce n'est pas une panne** — c'est le
cas de tous les comptes le jour où ce lot sort. Une **erreur de lecture**, en
revanche, en est une, et les confondre serait prendre une décision à la place de
l'hôte : appliquer 24 h sur une panne ouvrirait le retrait chez celui qui l'avait
fermé, ou l'inverse. `delaiDeRetrait` distingue donc les deux, et le retrait
répond **503** plutôt que de deviner.

### Les quatre gardes du retrait

1. **Être quelqu'un** — profil actif ;
2. **Ses biens** — `property_ids` du jeton (vide = périmètre total) ;
3. **C'est le sien, et seulement le sien** — se retirer du ménage d'une collègue
   le laisserait sans personne à son insu ;
4. **Le délai de l'hôte** — comparaison en **heures réelles** : « 24 h avant » ne
   veut pas dire « la veille à minuit ».

Plus la course, tranchée **dans** l'écriture (`.eq('provider_id', profil.id)`) :
entre la lecture et l'écriture, l'hôte a pu réassigner.

### Ce que le ménage devient

`provider_id: null`, **`status: 'orphaned'`**, `assigned_by: 'manual'`.

`orphaned` — pas `unassigned` — pour deux raisons qui vont ensemble : il repasse
dans `a_prendre` (qui laisse passer `orphaned` quel que soit le verrou), **et** le
cron ne le redistribue pas dans le dos de l'hôte. Ce statut appelle une décision
humaine, et c'en est une.

### ⚠️ La trace doit porter un événement que la CONTRAINTE accepte

Premier jet : `event: 'released'`. Or `menage_assignment_log` a un `CHECK` qui ne
le connaît pas — et comme **l'échec de la trace est volontairement non
bloquant**, il aurait été refusé **en silence**. Le ménage aurait changé de main
sans que l'hôte en soit informé, c'est-à-dire en cassant la seule chose que cette
ligne garantit. `'orphaned'` est dans la liste, et dit exactement ce qui arrive.

**Règle : un insert dont l'échec est toléré doit être vérifié contre son schéma,
pas contre son intention.** Rien ne le dira à l'exécution.

### L'écran, des deux côtés

**Hôte** — `apps/menages/prestataires.html`, dans sa **propre carte**, hors de la
fiche d'une prestataire : tous les autres réglages de cette page valent pour une
personne, celui-ci pour le parc. Le mettre dans la fiche le ferait lire comme un
réglage de personne. Écriture directe par RLS, comme le reste de la page.

⚠️ **On ne montre pas un défaut qu'on n'a pas pu lire.** Sur une panne, le champ
est désactivé et le dit : afficher « 24 h » ferait croire à l'hôte que c'est
*son* réglage, et il repartirait sans rien changer en croyant l'avoir vérifié.

**Prestataire** — le bouton n'apparaît que si le ménage est le sien, que le délai
le permet, et que le délai a pu être **lu**. Deviner un défaut reviendrait à
décider à la place de l'hôte. La garde reste serveur ; celle-ci ne sert qu'à ne
pas promettre un geste refusé.

⚠️ **Pas de rendu optimiste sur le retrait**, comme sur la prise et pour la même
raison : le retrait rend le ménage à **tout le monde**. L'afficher comme acquis
avant le verdict lui ferait libérer sa journée alors que le serveur peut refuser.

### Ce que la review a trouvé, et la règle qui en sort

**⚠️ `Number(null)` vaut 0, et 0 est fini.** Le défaut de 24 h était écrit, il
n'était jamais **atteint** :

```js
const h = data && data.retrait_delai_heures   // data === null -> h === null
return { heures: Number.isFinite(Number(h)) ? Number(h) : RETRAIT_DELAI_DEFAUT }
```

`maybeSingle()` rend `data === null` pour un compte sans ligne — c'est-à-dire
**tous les comptes le jour de la sortie**. Le délai tombait donc à 0 h : retrait
libre jusqu'à la dernière minute, l'inverse exact de la règle promise. Le même
piège s'était glissé **deux fois de plus** : dans l'écran hôte, et dans la PWA,
où le `null` envoyé *exprès* par le GET pour griser le bouton devenait 0, donc
« aucun délai », donc bouton toujours offert — dans le seul cas pour lequel il
avait été écrit.

**Règle : on teste l'ABSENCE d'une valeur, jamais la finitude de sa conversion.**
`Number()` accepte `null`, `''`, `false` et `[]` et les rend tous finis. Un
`Number.isFinite(Number(x)) ? … : défaut` ne tombe sur son défaut que pour
`undefined`, `NaN` et les chaînes non numériques — presque jamais les cas qu'on
croit couvrir.

**Corollaire sur les tests.** Les tests du lot cherchaient `RETRAIT_DELAI_DEFAUT`
dans la source. Le nom y était : ils passaient. **Un test qui grepe atteste d'une
présence, pas d'un comportement** — il vaut pour une garde qu'on craint de voir
disparaître, jamais pour un calcul. Ceux du correctif exécutent la fonction
livrée, extraite du fichier, avec un faux `supabase`.

**⚠️ `provider_id` survit à l'annulation.** Une résa annulée laisse la ligne en
`status: 'cancelled'` **avec son porteur** — c'est ce sur quoi s'appuie la
résurrection. Le retrait ne testait que `provider_id` : il repassait cette ligne
`orphaned`, donc proposée à toute l'équipe pour un séjour qui n'existe plus, et
sortie **pour toujours** du chemin de résurrection, qui ne cherche que
`cancelled`. Atteignable sans rien forger : la feuille est ouverte quand la sync
annule la résa. Le retrait n'accepte désormais que `accepted` et `offered`.

**⚠️ Une feuille partagée doit remettre à zéro CE QU'ELLE N'AFFICHE PAS.** Le
modal de la PWA sert aux deux gestes. `openModal` remettait `modal-prendre` à
zéro — le commentaire le disait déjà — mais la feuille « prendre » ne remettait
pas `modal-retirer`. Elle ouvrait son ménage A, fermait, touchait une bulle B :
le bouton de A restait affiché sur la feuille de B, et le toucher la retirait
de A. `reinitialiserRetrait()` est appelée par les **deux** ouvertures et par la
fermeture.

**⚠️ Un message d'erreur posé avant une relecture est effacé par elle.** Le refus
d'écriture s'affichait, puis `chargerReglageRetrait()` remettait `etat` à vide :
l'hôte voyait le champ revenir au défaut **sans un mot**, soit précisément le
« il repart en croyant avoir vérifié » que ce bloc existe pour empêcher.

**⚠️ Minuit UTC n'est pas minuit à Paris.** Le délai se comptait depuis
`T00:00:00Z` ; pour un compte à l'ouest, le « 24 h avant » de l'hôte valait
~28 h réelles. `minuitParis()` calcule le décalage à cet instant — testé été et
hiver. Et la borne du passé vit **hors** du `if (heures > 0)` : chez un hôte à
délai zéro, rien d'autre ne borne la date, et un ménage du mois dernier pouvait
basculer `orphaned`.

**⚠️ L'écran et le serveur doivent compter dans le MÊME référentiel.** La passe
ciblée a trouvé que les deux corrections ci-dessus n'avaient été faites **que
côté serveur** : l'écran, lui, comptait toujours depuis minuit UTC et ne bornait
le passé que dans la branche `retraitDelaiH > 0`. Résultat : 2 h de fenêtre l'été
(1 h l'hiver) pendant lesquelles il offrait un bouton que le serveur renvoyait en
409, et, chez un hôte à délai zéro, un ménage du mois dernier jamais marqué fait
gardait son bouton.

C'est le seul endroit de la PWA qui raisonne en Europe/Paris, et c'est voulu :
tout le reste affiche des **jours de calendrier du bien** (`dateNueLocale`,
`toDateStr`), alors que le délai de retrait n'est pas un affichage — c'est la
**règle de l'hôte**, que le serveur applique à Paris. Le helper `minuitParis` est
le même des deux côtés, et un test vérifie qu'ils rendent le **même instant** aux
quatre dates qui comptent, changements d'heure inclus.

**Règle : corriger un référentiel d'un seul côté crée une fenêtre, pas un
correctif.** Une garde client plus permissive que la garde serveur promet
exactement les gestes qu'elle était censée éviter.

La garde de statut est **refaite dans l'écriture**, comme celle du porteur :
entre la lecture et elle, la sync peut annuler la résa sans toucher à
`provider_id`. Une garde lue et non réécrite laisse une fenêtre — étroite, mais
qui rouvre exactement le défaut qu'elle ferme.

Deux derniers points tenus : la lecture du délai part **avant** celle des ménages
faits (un aller-retour en série de plus sur le chemin que le correctif de perf
venait d'accélérer, pour une valeur qui ne sert qu'à griser un bouton), et une
valeur stockée hors des cinq options de la liste s'ajoute à la liste au lieu de
laisser un `select` vide que la première interaction écraserait.

## Lot 6 — les jours habituels basculent tout de suite (18 septembre 2026)

Test humain en prod après le lot 1 : *« cocher un jour de la semaine met du
temps avant de colorer la case »*. Le lot 1 n'avait rendu optimiste que le clic
sur une **date** du calendrier ; le chemin des **règles récurrentes** était resté
entier.

### La mesure, avant de toucher à quoi que ce soit

Dans le vrai DOM, écriture et relecture **tenues séparément** :

| après la tape sur « mardi » | avant | après |
|---|---|---|
| `input.checked` | `true` | `true` |
| pastille `.on` (le seul signal **visible**) | `false` | **`true`** |
| mardi du calendrier | `off` | **coloré** |
| requêtes revenues | **0** | 0 |

⚠️ **L'`<input>` est en `opacity: 0`.** Le navigateur cochait bien la case — mais
personne ne pouvait le voir : la seule marque visible est la classe
`.dispo-pastille.on`, posée par `peindreMesRegles()`, appelée uniquement par
`chargerDisponibilites()`. Soit **après deux requêtes en série** : l'écriture,
puis une relecture complète qui coûte **six allers-retours base**
(`public_tokens`, `profiles`, `profile_permissions`, exceptions, règles, congés).
Plancher réseau mesuré en production : **0,39 s par requête**, avant tout travail
de base.

**Règle : le signal visible n'est pas toujours celui que le navigateur met à
jour.** Une case à cocher masquée derrière un style rend l'état natif inutile —
c'est le repeint qui fait foi, et c'est donc lui qu'il faut avancer.

### Ce que ce chemin a de particulier : il remplace TOUT

`reglerMesJours` désactive **toutes** les règles actives (les opaques comprises —
la lecture `avant` n'a aucun filtre de lisibilité) puis insère le lot reçu. Il
n'y a donc pas *une case* à remettre en cas d'échec : il y a un **lot de règles**
d'avant à restaurer. On en prend une photo complète (`regles` + `forceAlternee`)
avant de muter, et `rendreLesRegles()` la repose.

⚠️ **Le rattrapage est LOCAL, pas une relecture.** Le faire par le réseau
demanderait un troisième aller-retour — et sur un `catch`, il n'aboutirait pas :
l'écran resterait sur des jours partis nulle part, sous un « ✓ enregistrés »
mensonger. La relecture suit quand même, **derrière**, et sans panneau d'erreur
par-dessus le refus qu'on vient d'afficher (`relireSilencieusement`).

⚠️ **On ne restaure que l'état qu'on a muté** (`mesJours === monEtat`). Si une
relecture a remplacé l'objet entre-temps, il porte déjà la vérité du serveur, et
y réécrire un « avant » vieux d'un aller-retour le ferait régresser. Même garde
d'identité qu'au lot 1.

`enVolRegles` fait pour les règles ce que `enVolParJour` fait pour les jours : une
relecture qui atterrit pendant l'envoi ne défait pas la bascule. Sans lui, les
pastilles redevenaient grises toutes seules avec « ✓ Vos jours sont enregistrés »
affiché au-dessus.

### Un effet de bord à traiter, pas à subir

Ces cases se reconstruisent désormais à **chaque tape** et non plus une fois par
aller-retour. Au clavier, la case qu'on venait de cocher disparaissait sous le
doigt et le `Tab` suivant repartait du haut de la page. `peindreMesRegles()`
note laquelle avait le focus et le lui rend.

### ⚠️ Deux tests que la contre-épreuve a démasqués

**Un test qui ne pouvait rien prouver.** J'avais écrit « le verrou est posé AVANT
la mutation ». Déplacer `ecrituresRegles++` après `appliquerRegles` ne fait
rougir **aucun** test — et ne *peut* pas : les deux vivent dans le même bloc
synchrone, rien ne s'exécute entre elles, aucune fenêtre n'est observable.
L'ordre reste celui du KB, par discipline et pour le jour où un `await` s'y
glissera ; le test a été retiré et remplacé par la raison de son absence. Ce qui
est vérifiable — les quatre autres écrivains fermés pendant le vol — l'était déjà.

**Un test qui passait sur le mauvais mécanisme.** « Un refus restaure tout le
lot » passait aussi bien **sans** rattrapage local : c'était la relecture qui
remettait les jours. Il ne testait donc pas ce qu'il annonçait. Relecture tenue
en vol, il rougit quand on retire la restauration.

**Règle : une contre-épreuve qui ne rougit pas accuse le test, pas le
correctif.** Deux fois sur ce lot, c'est le test qui était faux.

### Ce que la review du lot 6 a trouvé : la cible du rattrapage

Quatre constats, dont deux graves, et les deux graves ont **la même racine** :
photographier `mesJours.regles` à l'entrée suppose qu'il porte la vérité du
serveur. C'est faux dès qu'un envoi est déjà en vol.

**⚠️ Deuxième tape pendant un vol.** Ce chemin laisse passer le second geste —
c'est voulu, rien n'est avalé. Mais sa photo capturait alors le lot **optimiste**
du premier : au refus, le rattrapage rendait des jours que personne n'avait
jamais enregistrés.

**⚠️ Relecture pendant un vol.** `reappliquerEnVol` re-tamponne le lot en vol sur
chaque objet fraîchement lu — c'est sa raison d'être. Donc un `mesJours` remplacé
ne porte **pas** la vérité du serveur : il porte l'optimiste. La garde d'identité
`mesJours === monEtat`, écrite sur la prémisse inverse, sautait le rattrapage
exactement là : elle revient sur l'onglet pendant l'envoi, le serveur refuse, et
le mardi reste vert sous « Panne ».

**La correction est une seule idée : on ne rend pas « l'état d'avant », on rend le
dernier lot CONFIRMÉ.** `reglesAvantVol` n'est photographié qu'au **premier**
envoi d'une rafale — `enVolRegles` nul est exactement l'état « rien d'optimiste
en attente ». Et `rendreLesRegles()` l'applique sur l'objet courant, quel qu'il
soit, après avoir coupé `enVolRegles` (sinon la relecture suivante re-tamponnerait
par-dessus ce qu'on vient de rendre).

**⚠️ Un compteur de verrou se relâche dans un `finally`, donc sa montée doit être
suivie d'un `try`.** Entre `ecrituresRegles++` et le `try`, il n'y avait qu'un
`dire()` ; ce lot y avait glissé un `peindreMesJours()` complet — règles, deux
mois de calendrier, agenda, congés. Une exception là-dedans laissait le compteur
en l'air **pour de bon**, et les quatre autres écrivains (alternance, ancrage,
pose et retrait de congé) sortaient en silence pour le reste de la session.

**⚠️ Un droit retiré n'est pas un échec de lecture.** `relireSilencieusement`
rendait `false` sans rien afficher quand `autorise` passait à faux : les cases
restaient actives sous un « Non autorisé » seul, et chaque tape repartait vers le
même 403. C'est le seul cas où le rattrapage silencieux a le droit de remplacer
le panneau. Un seul endroit écrit cet écran désormais (`ecranNonAutorisee`), parce
que les deux chemins de lecture y arrivent.

⚠️ **Ce que cette photo ne sait pas, et qu'il faut lire en face.** Elle rend
l'état d'**avant la rafale**, pas « ce que le serveur a ». Si une tape de la
rafale a été commise en base mais que sa réponse s'est perdue (la suivante a
pris la main, donc son `catch` est avalé), le rattrapage rend **moins** de jours
qu'il n'y en a d'enregistrés — et si la relecture qui suit échoue aussi, rien ne
le corrige avant le prochain chargement. C'est le **prix assumé** : photographier
à chaque tape rendait, lui, des jours que *personne* n'avait enregistrés. Des
deux mensonges, celui-là est le pire, parce qu'il fait croire à une disponibilité
qu'elle n'a pas donnée.

**Et un cinquième constat, sur les tests.** Les deux mécanismes — bascule
optimiste et survie à la relecture — étaient éprouvés **chacun seul** : la
relecture en vol sur le chemin du succès, le refus avec les lectures suspendues.
Le défaut vivait entre les deux. **Règle : deux mécanismes qui se croisent se
testent croisés**, pas l'un après l'autre.

Là encore la contre-épreuve a corrigé un test avant le code : « deux tapes hors
ligne » passait quoi qu'on fasse, parce qu'une coupure qui rejette tout de suite
rattrape la première tape **avant** que la seconde ne parte — les deux envois ne
se chevauchaient jamais. Il faut les **tenir** tous les deux, puis les faire
refuser ensemble.

## « Personne n'est de garde » — le réglage qui manque, et lequel exactement

Constaté sur Colomiers le 18 septembre 2026, à propos d'un ménage du **22 (un mardi)**.
L'alerte disait vrai ; voici comment la lire.

Pour porter un ménage, une prestataire doit franchir **deux filtres, dans cet ordre** :

1. **attitrée ce jour-là** — `property_cleaning_providers.weekdays` (0 = dimanche … 6 =
   samedi). `null` veut dire « tous les jours » ; **`[]` veut dire AUCUN jour** ;
2. **disponible ce jour-là** — sa RRULE active (`provider_availability_rules`), moins ses
   exceptions et ses congés.

État de Colomiers ce jour-là :

| prestataire | attitrée le mardi | disponible le mardi |
|---|---|---|
| Tiphaine | oui (`[0..6]`) | **non** — RRULE actives `SU,WE,TH,FR,SA` et `SU,FR,SA` |
| Lola | **non** (`weekdays = []`) | oui — sa RRULE active inclut `TU` |
| Lena Lou | **non** (`weekdays = []`) | — |

Personne ne franchit donc les deux filtres. **Le réglage qui manque** : confier Colomiers à
Lola sur des jours incluant le mardi (`weekdays` contenant `2`), ou élargir la disponibilité
de Tiphaine au mardi.

⚠️ **`weekdays = []` est un piège de lecture** : c'est le geste « je ne lui confie ce bien
aucun jour », pas « je n'ai rien réglé ». Une liaison active avec `[]` ressemble à une
prestataire rattachée, et n'en est pas une pour le moteur.

Les écrans qui règlent ces deux choses sont les étapes **3.4 (planning de garde)** et
**3.5 (jours attitrés et « Mes disponibilités »)** du chantier prestataires, **non livrées**.
D'ici là, ces réglages se posent en base — et c'est pour ça que l'alerte tourne en boucle sur
un fait que l'hôte ne peut pas corriger depuis son écran.
## Refonte v7 — le calendrier devient LA page de la PWA prestataire (18 septembre 2026)

Cinq lots de présentation (A à E), puis un sixième chantier qui **supprime la
page planning** : la PWA s'ouvre sur le calendrier, il n'y a plus d'onglets.

### Les cinq lots de présentation

- **Lot A — une seule grammaire visuelle.** La case du calendrier ne code plus
  qu'UN état par un fond. Jour indisponible ou passé : le **numéro est barré**,
  pas la case colorée. Jour où elle a un ménage : **fond vert + une pastille
  chiffrée** (`.dispo-compte`). Ménage à prendre : la **bulle neutre à pointe**
  reste, et elle reste sur un jour d'absence — le jour recule, pas l'offre.
- **Lot B — une tape ouvre la feuille du jour.** Elle n'écrit plus directement :
  la feuille montre ce qui s'y passe (ses ménages, les propositions, et la
  bascule de disponibilité quand elle y a droit), et c'est là que le geste se
  fait. **La feuille ignore le filtre de biens**, partout : une première version
  l'avait déplacée sur la liste non filtrée pour une seule section, et les deux
  se sont mises à diverger — la feuille s'ouvrait complètement VIDE en annonçant
  « rien de prévu » sur une journée travaillée.
- **Lot C — les réglages derrière un engrenage**, posé dans les cases mortes de
  la dernière semaine. Les cartes sont **déplacées** par `appendChild`, pas
  recréées : l'élément déménage AVEC ses écouteurs.
- **Lot D — « Nouveau ménage », pas « Nouvelle réservation »**, et une annonce
  **périme à 72 h** côté écran (la ligne reste en base : c'est la trace).
- **Lot E — le ratio d'avis se donne pour cliquable** (souligné sur la PHRASE,
  pas sur les chiffres), et la liste des 30 jours perd son titre.

### ⚠️ Trois défauts de mise en page que les tests de structure n'ont pas vus

C'est la leçon la plus chère du chantier, et elle s'est répétée **trois fois** :

1. `.dispo-pastille` — le compteur du calendrier avait pris le nom de la case à
   cocher 44×44 des jours de semaine, déclarée plus loin. Elle gagnait la
   cascade et déformait toute la grille du mois. Renommé `.dispo-compte`.
2. Le conteneur `display:none` des réglages **englobait le calendrier et la
   liste** : un vrai navigateur n'aurait affiché qu'un onglet VIDE. 96 tests au
   vert.
3. Supprimer un bloc d'écran **sans supprimer son style** laisse une règle
   orpheline qui continue de gagner en silence (`.lien-config`).

**Règle : jsdom lit le DOM, jamais ce qui est visible.** Tout changement de
présentation se relit **dans la feuille de style**, pas dans les tests.

### Le sixième chantier : la page planning disparaît

**La perte se dit avant le gain.** L'inventaire a été rendu à Thierry AVANT toute
suppression. Ses décisions : **pas** de compteurs de semaine, **pas** de couleur
par logement, **pas** de vues Semaine ni Jour, **pas** de mini-calendrier
latéral. « La conception se centre sur les ménages du jour et les ménages à
venir. » Un seul manque était bloquant, et il a été comblé d'abord.

**Ce qui était bloquant : la fiche du ménage n'avait plus de porte.** Le planning
était le SEUL endroit d'où l'on ouvrait `openModal` — donc « Marquer fait », les
infos voyageur, le commentaire de l'hôte. Ses ménages dans la feuille du jour
sont devenus des **boutons** (`data-mien`) qui ouvrent **la même fiche**, pas une
copie : deux fiches du même ménage finiraient par dire deux choses différentes.
Les quatre marques (`✓ FAIT`, `⏳` en attente d'envoi, `📝` consigne de l'hôte,
`⏭` réservation changée) sont portées par la ligne.

### ⚠️ La conséquence la plus lourde : `self_availability = 'none'`

Tant que « Mes jours » était un ONGLET, `autorise: false` le remplaçait par
« Vos absences sont gérées par votre employeur » et la prestataire gardait la
page planning. **L'onglet est devenu la page** : le même message aurait laissé
Régina — droit à `'none'`, ménages attribués d'office — devant une PWA
**entièrement vide**, alors que c'est justement elle qui a le plus de ménages à
lire.

Le calendrier reste donc affiché, avec des disponibilités **vides** et
`modifiable: false`, ce qui ferme déjà partout les gestes d'absence (engrenage,
bascule de la feuille du jour, formulaire de congé). Ses ménages, eux, ne
viennent pas de cette sonde : `loadData` les a déjà.

**⚠️ VIDE N'EST PAS « TOUT BARRÉ ».** `jourTravaille` sans aucune règle ni
exception rend `true` : aucun jour n'est rayé. Le serveur ne dit pas qu'elle ne
travaille pas — il **refuse de répondre** sur ses absences. Barrer le mois entier
lui apprendrait quelque chose de faux sur son propre planning. C'est la même
règle que « une panne ne s'affiche jamais comme *aucune absence* », prise du côté
du droit plutôt que de la panne.

Trois états, donc, et trois phrases distinctes : **écriture** (le mode d'emploi),
**lecture seule** (« vous pouvez consulter vos jours, mais c'est votre employeur
qui pose vos absences »), **aucun droit** (« vos absences sont gérées par votre
employeur »). Une seule phrase pour les deux derniers lui aurait fait chercher
une liste absente.

### ⚠️ Un écran supprimé emporte ses SORTIES, pas seulement ses entrées

La barre d'onglets était le seul **retour** depuis la vue Avis. Sans elle, cette
vue devenait un cul-de-sac dont on ne sortait qu'en rechargeant la PWA — et le
bouton système d'Android ne compte pas : la vue ne change pas l'URL, il
quitterait l'application. Un bouton « ‹ Mon calendrier » (44 px de haut) a été
ajouté ; `masquerOngletAvis` ramène au calendrier au lieu de masquer le seul
accès.

### ⚠️ Le sélecteur de bien et le fil d'actualités sont HORS de `#dispo-contenu`

Demande explicite de Thierry : le sélecteur remonte avec le calendrier. Le fil
d'actualités aussi — c'est le seul endroit où un nouveau ménage s'annonce.
Mais `#dispo-contenu` est masqué tant que la sonde des disponibilités n'a pas
répondu : les y laisser aurait fait disparaître l'annonce d'un nouveau ménage
**parce qu'un AUTRE endpoint était tombé**. Ils vivent donc directement sous
`#dispo-vue`, au-dessus du message d'état.

### ⚠️ Jeton de lecture sur `chargerDisponibilites`

`chargerDisponibilites` remplace `mesJours` **en entier**. Deux lectures peuvent
être en vol en même temps ; la plus LENTE écrivait en dernier, remettant un état
d'avant. Pire : `basculerMonJour` reconnaît un rechargement à l'**identité** de
`mesJours` et renonce alors à restituer — un refus serveur laissait donc
l'absence affichée à l'écran. Même garde que `chargementCourant` côté avis :
seule la dernière demande a le droit d'écrire.

### ⚠️ Le filtre de biens n'était plus dimensionné pour un pouce

`.filter-item { padding: 4px 0 }` donnait une cible de ~20 px. C'était une barre
latérale de BUREAU, masquée sur téléphone au profit d'une feuille à gros boutons
— feuille partie avec la page. Le même style est devenu celui du seul filtre qui
reste, sur l'écran le plus tactile du produit. Passé à `min-height: 44px`, le
`<label>` portant toute la ligne.

Et la **pastille de couleur par bien a disparu** : elle renvoyait aux cartes du
planning (`.prop-color-*`), qui n'existent plus. Une couleur qui ne code plus
rien est une décoration qui ressemble à une information. `PROP_COLORS` et
`getDotColor` étaient d'ailleurs déjà morts.

### ⚠️ Trois pertes de plus, trouvées à la relecture — pas par les tests

Le chantier bloquant (la fiche du ménage) avait été inventorié avant de
supprimer. Ces trois-là ne l'avaient pas été, et aucune n'aurait fait rougir quoi
que ce soit :

1. **Le badge « À CONFIRMER · 2 j restants » vivait sur les cartes du
   planning.** Un ménage qu'elle doit **confirmer avant un délai** ne se
   distinguait plus d'un ménage acquis — ni dans la feuille du jour, ni dans le
   calendrier. La fiche le disait encore, mais il fallait déjà savoir qu'il y
   avait quelque chose à y lire, et le délai, lui, court. `badgeOffre` est
   réintroduit en tête des marques de la ligne.
2. **`.jligne` faisait 40 px.** Cette ligne est devenue le SEUL chemin vers la
   fiche, donc vers « Marquer fait » — le geste le plus fréquent de l'écran.
3. **`isMenageObsolete` lisait le filtre d'affichage.** La feuille du jour lui
   passait `getMenages()`, qui honore `activeProps` : **décocher un bien effaçait
   la marque ⏭ sur tous les autres**. C'est la règle du lot 2 reprise à l'envers
   — *une règle ne se lit jamais à travers un réglage d'affichage* — et elle
   s'est réintroduite par une variable, pas par une décision.

**Règle qui en sort : quand un écran disparaît, on inventorie ce qu'il portait
SEUL — ses entrées, ses sorties, et ses SIGNAUX.** La sortie manquante était le
retour depuis la vue Avis ; le signal manquant était le délai d'une proposition.

### Ce que le ménage a coûté en code mort

La suppression a emporté 10 fonctions (7 de rendu, plus `setCurrentView`,
`initDisponibilites` et `montrerOnglets`), une dizaine d'écouteurs, 39 `<div>` de
mise en page et **122 règles CSS** devenues inatteignables. Le repérage s'est fait par
comparaison : toutes les classes définies dans `<style>` contre tous les jetons
présents ailleurs dans le fichier (HTML et JS confondus) — puis, pour les règles
composées, *un sélecteur qui contient une classe morte ne peut jamais
s'appliquer*. Un `@media` vidé de toutes ses règles est supprimé avec elles.

### ⚠️ Deux contre-épreuves qui n'ont pas mordu, et ce qu'elles ont appris

Onze défauts réintroduits, un par un. Deux n'ont rien fait rougir :

- **Le jeton de lecture** (`lectureDispoCourante`) : le supprimer ne cassait
  aucun test. Le harnais attendait désormais la lecture du démarrage, donc plus
  aucun test ne mettait deux lectures en vol. Un test a été écrit pour ça — il
  **fige** la réponse retenue, parce que le double lit son état au moment du
  `json()` et aurait rendu la donnée FRAÎCHE, ne prouvant rien.
- **Le premier défaut « le sélecteur redescend dans `#dispo-contenu` »** ne
  faisait qu'inverser deux frères que le test ne regarde pas : **le défaut était
  mal choisi, pas le test.** Refait en déplaçant vraiment les deux blocs, il a
  mordu. *Une contre-épreuve qui ne rougit pas accuse le test — à condition que
  le défaut soit bien celui que le test prétend voir.*

### ⚠️ Un second fichier de tests parlait de la barre, et je ne l'avais pas ouvert

`tests/menages-public-vue-avis.test.js` — 14 rouges, découverts par la suite
COMPLÈTE, pas par le fichier que je relisais. Il éprouve la vue Avis avec un DOM
factice et deux faux boutons d'onglet, et il vérifiait `#tabs` au départ,
`setTab('avis')`, `setTab('planning')`, `menage-layout`, `fab-filters`.

**Règle : avant de supprimer un élément d'écran, `grep` sur TOUT le dépôt — pas
seulement sur le fichier qu'on modifie ni sur les tests qu'on connaît.** Ce qui
garde une chose vit rarement à côté d'elle.

Les tests ont été réécrits sur la nouvelle vérité, pas supprimés : « PAS
d'onglet » devient « PAS de porte » (`#entete-ratio`), et le double expose la
porte réelle là où il posait deux faux boutons — sinon le branchement de la
porte ne serait exercé par personne, exactement le trou que ces faux boutons
comblaient.

**Et une assertion vraie par construction y a été trouvée par contre-épreuve** :
« le droit retiré ramène au calendrier » lisait `#dispo-vue` sans l'avoir jamais
masqué. Il faut y ÊTRE pour en revenir.

### Ce que le harnais de test a dû apprendre

La page **charge son calendrier toute seule** depuis qu'elle est la page. Un test
qui en lançait une SECONDE mettait deux lectures en vol, et la plus ancienne
pouvait écrire `mesJours` en dernier — quatre tests de rattrapage sont devenus
rouges sans qu'aucun défaut n'ait été introduit. Le harnais accroche désormais la
promesse du démarrage et l'**attend** au lieu de courir contre elle.

⚠️ **Et l'attente est BORNÉE, et elle accuse.** Sans borne, une page qui ne charge
plus son calendrier au démarrage ne fait pas rougir le test : elle le fait
tourner indéfiniment, et une suite qui pend ne dit rien à personne.

### Ce que la review a trouvé — six constats, dont deux qui vidaient l'écran

**1. Une panne de la sonde effaçait TOUS ses ménages.** `#dispo-months` et
`#carte-agenda` vivent dans `#dispo-contenu` et sont désormais les seuls endroits
où ses ménages s'affichent. Un 503 sur `action=disponibilites` masquait ce
conteneur — alors que les ménages viennent de `loadData`, qui a répondu. C'est la
JUMELLE du constat `self_availability = 'none'` : j'avais traité la branche du
droit et pas celle de la panne. **Une panne sur ses absences n'emporte pas son
travail de la journée.**

Trois états distincts en sortent, et trois phrases : *pas de droit* (« gérées par
votre employeur »), *lecture échouée* (« n'ont pas pu être lues — vos ménages,
eux, sont à jour »), *rafraîchissement échoué sur un état déjà lu* (« ce que vous
voyez peut dater »). Et **une panne après une panne reste une panne** : sur un
état déjà marqué `panneLecture`, « ce que vous voyez peut dater » laisserait
croire qu'on a lu quelque chose un jour.

**2. La fiche relisait l'obsolescence à travers le filtre.** J'avais converti la
ligne de la feuille sur la liste non filtrée ; son SEUL consommateur, la fiche,
ne l'avait pas été. Le même écran marquait le ménage ⏭ et proposait
« ✓ Marquer fait ». *Quand on convertit un lecteur, on convertit tous ses
consommateurs — sinon la contradiction se déplace, elle ne disparaît pas.*

**3 et 4. Deux réussites annoncées dans le bandeau rouge.** `direReglages`
retombe sur `'erreur'` par défaut ; depuis le lot C ces boutons ne vivent que
dans la feuille. L'écriture réussissait et sa confirmation s'affichait comme un
échec. Défaut antérieur à ce chantier, trouvé à son occasion.

**5. Le jeton de lecture n'était posé qu'à moitié.** `relireSilencieusement`
écrit `mesJours` en entier lui aussi, et ne passait ni par l'incrément ni par la
vérification : un chargement parti avant, atterrissant après, se croyait encore
le plus récent.

**6 (latent). `openModal` était le seul écrivain de `#modal-body` à laisser
`jourOuvert` posé.** Sauvé aujourd'hui par un accident de mise en page — la
feuille n'émet le segment de disponibilité que si elle n'a AUCUN ménage ce
jour-là, et les lignes `data-mien` que si elle en a. Le jour où cette exclusion
bougera, le rattrapage repeindrait la feuille du jour par-dessus la fiche.

**Trois de ces correctifs n'étaient gardés par personne** : la contre-épreuve
n'a rien fait rougir pour les constats 1, 3/4 et 6. Un test par constat a été
écrit — un correctif sans test se défait à la prochaine réécriture, en silence.

### La légende disparaît (18 septembre 2026)

Six entrées — « Je travaille », « Je ne travaille pas », « Congé », « absence
posée à la main », « mon ménage », « à prendre » — et la phrase d'accueil
« Touchez un jour pour voir ce qui s'y passe ». Retirées à la demande de
Thierry : **chaque case s'ouvre d'une tape et DIT ce qu'elle porte.** La légende
paraphrasait la feuille du jour sur six lignes de téléphone, entre le mois et la
liste des 30 prochains jours.

J'avais d'abord gardé une exception — l'explication des lettres **A/B** à gauche
de chaque semaine, la seule marque qui ne s'explique nulle part ailleurs sur cet
écran. Thierry l'a fait tomber aussi (« le texte en légende est inutile »).

⚠️ **Ce que ça emporte, et c'est assumé** : en mode quinzaine, les lettres A et B
n'ont plus d'explication sur le calendrier. Le repérage « cette semaine est une
semaine A » reste derrière l'engrenage, dans la carte des jours habituels —
c'est-à-dire à l'endroit même où l'alternance se règle, et où l'on vient quand on
se demande ce que A veut dire.

⚠️ **Le bandeau `#dispo-message`, lui, RESTE.** Ce qui a disparu est son mode
d'emploi *au repos*. Il porte encore les confirmations (« ✓ Absence
enregistrée »), les trois états qu'elle ne peut pas déduire de l'écran (pas de
droit, lecture échouée, rafraîchissement échoué) et les refus. **Et il se VIDE**
au lieu de sauter : sans cette remise à zéro, `oublierLeMessage` n'aurait plus
rien pour remplacer la confirmation, qui suivrait la prestataire de mois en mois.

⚠️ **Le style part avec l'élément** (`.dispo-legende`, deux règles) — la règle du
dépôt : supprimer un bloc d'écran sans supprimer son style laisse une règle
orpheline qui continue de gagner en silence.

⚠️ **Et la contre-épreuve a démasqué une assertion devenue vide de sens.** Le
test « la confirmation survit au repeint, **puis s'efface quand elle change de
mois** » lisait le RETOUR de la phrase d'aide dans le bandeau. Sans la phrase, sa
seconde moitié devenait **vraie par construction** : la confirmation d'une
bascule vit dans la FEUILLE depuis le lot B, le bandeau ne l'a jamais portée.
Supprimer la remise à zéro ne faisait donc rien rougir.

L'effacement est maintenant gardé **là où le bandeau parle vraiment** — sur le
refus qui arrive après la fermeture de la feuille, seul chemin qui y écrit.
**Règle : quand on retire un contenu, on vérifie ce que les tests qui le
lisaient prouvaient encore — supprimer la phrase a suffi à vider une assertion
sans la faire rougir.**


## Une proposition n'est pas un ménage pris (1er octobre 2026)

**Le constat, en prod.** Le ménage du 4 octobre à Ofuro Futari s'affichait en
**vert** dans le calendrier de Lena Lou — « 1 ménage à moi » — alors qu'elle ne
l'avait pas accepté. En base il était `offered`, `provider_id` vide,
`offered_to` = Lena Lou : le cron le lui avait proposé le 1er octobre à 07:45,
à l'expiration de la proposition faite à Lola. Même défaut le 6 octobre chez
Lola. Ce sont les deux seules propositions en cours ce jour-là : **toutes**
étaient touchées.

**La cause : une règle d'affichage, pas la base.** `api/menages-public.js` rend
dans `bookings` les deux familles — ce qu'elle **porte** et ce qu'on lui
**propose** — et les distingue par `menages[].role` (`porteur` / `propose`).
La PWA savait les séparer sur la fiche (`estUneOffre`, badge « À CONFIRMER »),
mais le calendrier, la feuille du jour et `jourTravaille` comptaient toute
réservation reçue comme la sienne. Le planning de garde de l'hôte, lui, disait
juste (« proposé à »).

**Le correctif** (`apps/menages/public.html`) :
- `offreAMoi(b)` lit le rôle ; `mesMenagesDu` / `mesMenagesTousBiens` ne rendent
  plus que ce qu'elle porte, `mesOffresDu` / `mesOffresTousBiens` ce qu'on lui
  propose.
- ⚠️ **Une proposition va dans la BULLE, sans couleur propre** (décision de
  Thierry, 1er octobre 2026, le soir même). Le premier correctif, mis en prod,
  la peignait en **ambre** « à confirmer » ; Thierry l'a vu sur le 4 octobre de
  Lena Lou et a tranché : **ce que personne ne porte se dit par la bulle**,
  comme les ménages non attribués (le 13 et le 15 à Ofuro Futari). La règle de
  couleur est supprimée. La bulle compte les ménages à prendre **et** ce qu'on
  lui propose à elle ; l'infobulle dit « N ménage(s) à confirmer ». **Tant
  qu'elle n'a pas accepté, bulle ; à l'acceptation, le ménage devient le sien
  et passe au vert.**
- La feuille du jour range la proposition sous **« À confirmer »**, jamais sous
  « Votre ménage » ; la ligne ouvre la fiche, où elle accepte ou refuse. Le
  résumé dit « 1 à confirmer ».
- ⚠️ **Une proposition ne rend pas le jour travaillé** (`jourTravaille`) : elle
  n'a rien accepté. Mais **la garde d'absence la tient toujours** — se dire
  absente sous une proposition en cours la laisserait courir ; c'est le
  **refus** qui la libère, et la phrase le dit.
- ⚠️ **`role: 'porteur'` + `propose` reste vert** : le ménage est à elle, une
  collègue est sollicitée en parallèle, rien ne lui est demandé. Un test le
  tient, sans quoi le correctif aurait pu « réparer » dans le mauvais sens.

**Ce qui se passe à l'expiration d'une proposition sans porteuse** (lu dans le
code et vérifié en prod le 1er octobre) : `expirerPropositions` efface l'offre,
passe le ménage `orphaned`, journalise `expired` (qui vaut refus : on ne la
resollicite pas) et lève `menage_non_assigne` — **e-mail fondateur seul**, le
SMS de ce type étant en pause depuis le 17 septembre, et étouffé si une autre
alerte du même bien est partie dans l'heure. `poserPropositionsDues`, au même
cycle, sollicite la suivante disponible ; s'il n'en reste aucune, le ménage
reste `orphaned`, sans relance, « à prendre » dans la PWA de chacune.

**Ce que la review a trouvé** (aucun constat de sécurité, trois mineurs, corrigés
sans seconde review selon la règle) :
- ⚠️ **Sortir les propositions de « mes ménages » a rouvert un bouton qui
  échoue.** La section « Disponibilité » de la feuille était masquée par
  `miensTous`, qui comptait les propositions ; sans elles, « Je ne suis pas
  disponible » réapparaissait et tombait sur la garde « refusez-le d'abord ».
  Elle est maintenant masquée aussi sous `aConfirmer`. **Règle : changer ce
  qu'une liste contient, c'est relire tout ce que sa longueur gardait.**
- La liste des 30 jours : la ligne garde le badge « À CONFIRMER » (et plus de
  couleur propre depuis la décision de la bulle).
- ✓ Effet voulu et désormais testé : une proposition sur un jour de repos ne
  l'allume pas (`.off` reste) — elle n'a rien accepté — et la liste peut donc
  dire « vous êtes absente » au-dessus d'une proposition.

Tests : `tests/pwa-mes-jours-dom.test.js`, section « UNE PROPOSITION N'EST PAS
UN MÉNAGE PRIS » — six tests. Contre-épreuve par `git archive` : quatre rouges
contre le code d'avant le correctif, deux rouges contre son premier jet ; la
contre-épreuve `porteur` est verte partout.

## Une exception prime sur la récurrence, dans les deux sens (1er octobre 2026)

**Le constat.** Tiphaine a des jours d'absence réglés en récurrence (une semaine
sur deux). La rendre disponible exceptionnellement sur UN jour ne marchait pas.
En prod, ses 14 exceptions étaient **toutes des absences** : aucune
disponibilité exceptionnelle n'avait jamais été enregistrée.

**Où ça cassait : l'exception n'était pas enregistrée, et seulement par la PWA.**
Reproduit sur staging : depuis la fiche hôte (`api/disponibilites.js`) les deux
sens s'enregistrent et le moteur les applique (`estDisponible` : congé >
exception > règle). Depuis la PWA :
- l'écran **figeait** le segment sur un jour de repos (« Ce jour n'est pas dans
  vos jours habituels ») et la tape disait « Vous ne travaillez déjà pas ce
  jour-là » ;
- ⚠️ **et le serveur répondait 200 à `available: true` en écrivant `false`.** Un
  succès sur l'inverse de la demande. Un test l'épinglait comme une règle
  (« elle déclare une ABSENCE, jamais une présence ») : REVIEW.md règle 17, un
  test peut figer un bug.

**Pourquoi la raison du lot 2b tombe.** Elle disait : se rendre disponible un
jour que l'hôte ne lui a pas confié la rendrait candidate sans son accord. Mais
**depuis le 15 septembre elle règle elle-même ses jours habituels**
(`reglerMesJours`) : elle pouvait se rendre disponible *tous* les mercredis, pas
*un* mercredi. La garde n'empêchait rien ; elle obligeait à toucher la récurrence
pour un seul jour. Et ce que l'hôte lui **confie** vit ailleurs : ses jours
attitrés (`weekdays`, sur la liaison) filtrent toujours la garde.
⚠️ **Nuance trouvée en review** : `weekdays` **vide = attitrée tous les jours**
(cas de Tiphaine). Là, une disponibilité exceptionnelle la rend bien
**candidate** ce jour-là — et **d'office** si sa liaison est `requires_ack =
false`. C'est exactement ce qu'elle obtenait déjà en réglant ses jours
habituels, donc pas d'élévation de droit ; la seule différence est que
`reglerMesJours` prévient l'hôte (`alertReglesModifiees`) et que l'exception
d'un jour est **silencieuse** — comme l'étaient déjà ses absences. Prévenir
l'hôte d'une exception : **tranché le 2 octobre 2026, oui** (section suivante).

**La règle, désormais, des deux côtés** : une exception sur un jour précis prime
toujours sur la récurrence, dans les deux sens.

**Le correctif :**
- `api/menages-public.js` (`declarerIndisponibilite`) : `available` booléen ;
  **absent = absence** (la PWA déjà installée sur un téléphone n'envoie que la
  date) ; **toute autre valeur = 400**, rien n'est écrit. La mise à jour de SA
  ligne porte le sens demandé ; une ligne de l'hôte n'est jamais écrasée (409,
  inchangé).
- `apps/menages/public.html` : `basculerMonJour` calcule le SENS (l'inverse de ce
  que dit la journée) et la CIBLE (`jourParSesRegles`, la récurrence seule) :
  si la récurrence dit déjà le sens voulu, on **retire** son exception plutôt
  que d'en empiler une redondante ; sinon on pose l'exception du sens voulu,
  en toutes lettres (`available`). Le segment n'est plus figé sur un jour de
  repos.
- ⚠️ **Une absence posée par elle sur un jour que sa récurrence ne couvre plus
  se RETOURNE en disponibilité**, elle ne se retire pas : la retirer laisserait
  le jour éteint, l'inverse de la demande. C'est le cas réel de Tiphaine, dont
  les absences de septembre tombent sur des jours que sa récurrence d'octobre
  ne couvre plus.

**Tests** : `tests/menages-public-disponibilites.test.js` (les deux sens, la
mise à jour du sens, absent = absence, **400 sur valeur invalide** — `'true'`,
`1`, `null`, `{}`… — et la ligne de l'hôte jamais appropriée) ;
`tests/pwa-mes-jours-dom.test.js` (jour de repos rendu disponible, jour
travaillé déclaré absent en toutes lettres, retour à la récurrence, absence
retournée). Six rouges contre le code d'avant (`git archive`). Le double du
harnais écrivait lui aussi toujours `false` : il imitait fidèlement le défaut,
il suit maintenant le serveur.

## Glisser sur le calendrier : appui long, puis glisser (1er octobre 2026)

**La demande de Thierry.** « Je suis disponible » doit pouvoir ouvrir des jours
**en masse**, y compris des jours de repos. Le geste retenu : **glisser sur le
calendrier**, lancé par un **appui long**.

**Pourquoi l'appui long.** Le glissé avait été écarté de la PWA parce qu'il se
bat avec le défilement de la page. Il ne démarre donc qu'après **400 ms
immobile** sur un jour (tolérance 8 px) : un doigt qui bouge avant fait défiler,
exactement comme avant. Une tape courte ouvre la feuille du jour, inchangée.

⚠️ **Le défilement n'est retenu QUE pendant la sélection.** `touch-action` se
décide au toucher — trop tôt pour savoir si l'appui sera long. On retient donc
le `touchmove` (écouteur **non passif**) seulement une fois la sélection lancée ;
avant et après, la page défile. Un test vérifie les trois moments.

⚠️ **Le doigt se suit par sa position** (`elementFromPoint`), pas par la cible
de l'événement : au toucher, le navigateur capture implicitement le pointeur sur
la case de départ. Et **aucun `setPointerCapture`**, pour la raison déjà gravée
côté hôte.

**Ce que fait la plage** (`basculerPlageMesJours`) :
- le **sens** est celui du **premier jour** touché — partir d'un jour fermé
  ouvre, partir d'un jour ouvert ferme (comme l'écran hôte) ;
- chaque jour passe par `basculerMonJour` (option `plage`) : mêmes gardes, même
  rendu immédiat, même retour arrière qu'une tape, et la règle « une exception
  prime sur la récurrence » ; un jour déjà dans le bon sens est sauté ;
- **ne bougent jamais** : le passé, un congé, une exception posée par l'hôte, un
  jour qui porte un ménage à elle ou une proposition qu'on lui fait ;
- ⚠️ **une offre « à prendre » sur la plage n'ouvre pas la prise** : la tape
  directe sur un jour à bulle ouvre la prise (`basculerMonJour` hors feuille) ;
  le glissé, lui, ne règle que la disponibilité ;
- **le premier échec arrête** et le dit (« N jours enregistrés, puis arrêt au
  … ») — même règle que la plage côté hôte ;
- le relâcher est suivi d'un `click` : il est ignoré, sinon la feuille du
  dernier jour s'ouvrirait par-dessus le résultat.

`basculerMonJour` rend désormais `true` / `false` : c'est ce que la plage lit
pour s'arrêter.

**Ce que la review a trouvé** (aucun constat de sécurité ; deux moyens, cinq
faibles, tous corrigés avec un test chacun) :
- ⚠️ **Une plage longue défaisait un jour réglé entre-temps.** `basculerMonJour`
  inversait l'état du jour *au moment où il l'écrivait* : un jour ouvert par un
  autre geste pendant l'envoi était refermé par la plage, sous un « ✓ N jours
  ouverts ». La plage **impose désormais son sens** (`sens`), un jour déjà dans
  ce sens est un succès ; et **une seule plage à la fois** (« un réglage est
  déjà en cours d'envoi »).
- ⚠️ **Un repeint pendant la sélection relâchait le défilement.** Le repeint
  reconstruit les cases ; le `touchmove` d'un vrai doigt reste dirigé vers la
  case de départ, détachée, et ne remontait plus jusqu'à la zone. Il est
  écouté sur **`document`**.
- **L'ancre doit être réglable** (`jourReglable`, la même règle que la plage) :
  un appui long sur un congé ou un jour à ménage ne lance plus de sélection —
  son sens aurait contredit ce que montre la case.
- Le message d'arrêt ne recopie plus le « ✓ » du jour précédent.
- Le `click` ignoré après un glissé ne vaut **que pour le dernier jour** : au
  doigt, le navigateur n'envoie souvent aucun click, et la tape suivante sur un
  autre jour était avalée.
- Un **second doigt** ne relance ni ne termine la sélection (`pointerId`).
- Le **menu contextuel** de l'appui long (Chrome Android) est retenu pendant la
  sélection. ⚠️ À confirmer sur un vrai téléphone : jsdom ne le prouve pas.

**Tests** (`tests/pwa-mes-jours-dom.test.js`, section « GLISSER ») : trois jours
de repos ouverts sans ouvrir la feuille ; le doigt qui bouge avant l'appui long
fait défiler et rien ne part ; le défilement retenu pendant la sélection
seulement ; le sens du premier jour ; congé, absence de l'hôte, jour à ménage et
offre intouchés ; arrêt au premier échec ; tape courte inchangée. Cinq rouges
contre le code d'avant (`git archive`), verts aux dates décalées de 27 à 30 jours
(`tests/outils/horloge-decalee.js`).

## L'hôte est prévenu de chaque exception qu'elle pose (2 octobre 2026)

**Décision de Thierry** : quand une prestataire pose ou retire elle-même une
exception d'un jour depuis sa PWA, l'hôte le sait — **un message à chaque
changement, dans les deux sens** (absente un jour habituel, disponible un jour
de repos, et les retraits). Il avait le choix d'un message par heure ou de la
seule tâche ; il a retenu un message par changement, en sachant qu'**un glisser
de 10 jours envoie 10 messages**.

**Le canal est celui de ses jours habituels** (`alertReglesModifiees`, avec
`rassurer: false` — la phrase « les ménages acceptés ne sont pas touchés » est
hors sujet pour une exception) : la **tâche du jour** de cette prestataire
cumule tout, jours habituels et exceptions ensemble, et **reste** ; l'envoi
SMS/e-mail configuré part à chaque changement et peut se rater. Le texte est
en jours : « **Lena s'est déclarée absente le samedi 10 octobre 2026, depuis son
application.** » — « disponible le », « a retiré son absence du », « a retiré sa
disponibilité exceptionnelle du ».

- ⚠️ **Le retrait dit CE QUI a été retiré** : la suppression rend désormais
  `available`. « Elle a retiré une exception » ne dit pas à l'hôte s'il gagne ou
  perd quelqu'un ce jour-là.
- ⚠️ **On se tait quand rien n'a changé** : la ligne d'avant est lue ; une double
  tape qui repose le même sens n'envoie rien. Une lecture en panne ne bloque
  pas l'écriture — au pire on annonce une fois de trop, jamais une de moins.
- ⚠️ **Un refus n'annonce rien** (ligne de l'hôte, valeur invalide, passé).
- **Best-effort** : l'exception est enregistrée avant l'annonce ; une panne
  d'alerte ne fait pas croire à la prestataire que son geste a échoué.
- Le bien sert au **routage** de l'envoi (configuration d'alerte par bien) :
  n'importe laquelle de ses liaisons actives. Sans liaison, la tâche est posée
  mais rien ne part (limite connue de `envoyerSiPossible`).

**Ce que la review a trouvé** (aucun constat de sécurité) — deux défauts qui
faisaient dire FAUX à l'hôte, corrigés dans `alertReglesModifiees` et donc
aussi pour les jours habituels :
- ⚠️ **Le SMS répétait le premier changement de la journée.** Il coupe le résumé
  à 100 caractères, et on renvoyait le CUMUL : un glisser de dix jours envoyait
  dix SMS ne parlant que du premier. Chaque envoi porte désormais **ce
  changement-ci** ; la tâche garde le cumul en entier.
- ⚠️ **Un aller-retour finissait sur le mauvais état.** `deja.includes(texte)`
  écartait tout texte déjà vu dans la journée : absente → disponible → absente,
  et la tâche finissait sur « disponible ». Seule la **répétition immédiate**
  (le cumul se termine déjà par ce changement) est un doublon.
- Le bien de routage est **ordonné** (`unBienDElle`, exportée et réutilisée au
  lieu d'être recopiée) : sans `order`, le message partait ou non selon l'ordre
  de la base, quand l'hôte n'a configuré ses alertes que sur un de ses biens.
- Coût assumé : l'annonce est **attendue** avant la réponse (une fonction
  serverless peut être coupée après) ; un glisser attend chaque envoi.

Tests : `tests/menages-public-disponibilites.test.js`, section « L'HÔTE EST
PRÉVENU » — cinq rouges contre le code d'avant (`git archive`), les tests de
silence verts des deux côtés ; `tests/alert-regles-modifiees.test.js` — le SMS
réellement envoyé (doubles de `sendSms` / `sendPlatformEmail`), trois rouges
contre le premier jet.

### Un glisser = un seul SMS qui résume la plage (2 octobre 2026)

**Décision de Thierry** : un glisser sur plusieurs jours produit **un seul SMS**
qui résume la plage (« **Tiphaine dispo du 12 au 21/10 (10 jours)** »), pas un
par jour ; la **tâche garde le détail jour par jour**. Une tape sur un seul jour
garde son SMS, comme avant.

**Comment** : chaque jour du glisser part avec `plage: true` — le serveur l'écrit
dans la tâche du jour **sans envoi**, marqué « **(glisser)** ». À la fin, la PWA
appelle **`annoncerPlage`**, sans rien d'autre : le serveur relit la tâche,
prend les jours « (glisser) » écrits **après le dernier résumé**, compose le SMS
et inscrit « Résumé envoyé par SMS : « … » » à la fin de la tâche.

⚠️ **Constat de SÉCURITÉ de la review, corrigé** : la première version laissait
la PWA dicter le résumé (bornes, nombre, sens) et ne consommait pas la fenêtre
de 10 minutes — un appel forgé pouvait faire dire à l'hôte « absente du 1er au
30/11 » sans que rien n'ait changé, ou rejouer l'annonce en boucle (SMS
facturés). Désormais **le corps de la requête est ignoré** (le serveur ne se
fie qu'à ce qu'il a lui-même écrit) et **la fenêtre se consomme** (le résumé
inscrit à la fin de la tâche ; un second appel ne trouve plus rien de neuf). Le
résumé est inscrit **avant** l'envoi, et **sous condition** (`.eq('summary', …)`, lignes
touchées comptées) : deux annonces simultanées lisaient le même résumé sans
marque et envoyaient chacune (constat de la re-review, durcissement) — désormais
une seule passe, l'autre ne touche aucune ligne et n'envoie rien.

**Formats** (tranchés seul) : jours contigus d'un même sens → « Tiphaine dispo
du 12 au 21/10 (10 jours) », « du 28/10 au 03/11 », « le 12/10 (1 jour) » ; jours
**non contigus** (congé, ménage, jour déjà dans le bon sens sautés) → « Tiphaine
dispo 7 jours entre le 12 et le 21/10 » — ne pas prétendre à une plage
continue ; sens mêlés → « Tiphaine : dispo 5 jours, absente 2 jours, entre le …
». Le dernier changement d'un jour l'emporte.

⚠️ **Limites connues, assumées** :
- `plage: true` vient du client : forgé, il évite le SMS de ce jour, **jamais la
  trace** — la tâche reçoit le détail dans tous les cas.
- Si l'annonce n'arrive pas (téléphone verrouillé, réseau, ou glisser fini
  avant minuit et annoncé après — la tâche est datée en heure de Paris), l'hôte
  n'a **pas de SMS** pour ce glisser ; la tâche, elle, porte tout. Les jours non
  annoncés partent avec le résumé du glisser suivant du même jour.

**Le harnais** sait maintenant faire partir un vrai SMS (doubles de `sendSms` /
`sendPlatformEmail`, liaison de routage, configuration d'alerte) et enregistre
une mise à jour attendue sans `.select()` — sans quoi le détail jour par jour
était invisible au test.

Tests : « un glisser sur 10 jours donne UN SMS » (rouge contre le code d'avant :
dix SMS), rejouer l'annonce n'envoie rien de plus, le corps forgé est ignoré,
jours non contigus, un seul jour, sens mêlés, une tape seule garde son SMS et
n'est pas ré-annoncée, droit `read` = 403 ; côté PWA, chaque jour part en
`plage` et une seule annonce suit, sans aucune donnée. Le double de la tâche du
jour garde son état d'une écriture à l'autre (sinon le test des 10 jours passait
même si les jours n'écrivaient rien).

## Un test de congé à dates figées (2 octobre 2026)

« poserConge enregistre la plage » (`tests/disponibilites-endpoint.test.js`)
posait un congé figé au 5-12 octobre 2026 ; `poserConge` refuse une fin
antérieure à J-30 en lisant l'horloge réelle : rouge le 12 novembre (J+41),
sans changement de code. Dates rendues relatives (J+3 à J+10), assertions
inchangées ; vert de J à J+365, et la mutation « source du congé » rougit
toujours.

## Voir les ménages pris par d'autres (2 octobre 2026)

Spec : `docs/specs/spec-visibilite-menages-autrui.md` (décisions de Thierry :
portées cumulées, heure de départ du bien, pas de légende, mobile limité à la
carte). **Par défaut, rien ne change** : sans ligne `menage_visibilite`, elle ne
voit que ses ménages.

**Stockage** : table `menage_visibilite` (`user_id`, `profile_id`, `par_bien`,
`profils_vus uuid[]`, `updated_at`, `updated_by`), RLS `prestataires`.
⚠️ **Migration `migrations/2026-10-02-menage-visibilite.sql` NON APPLIQUÉE** :
ni staging ni prod (consigne de la nuit). Tant qu'elle ne l'est pas, ce code ne
peut pas partir sur staging : la lecture du réglage coupe (503) sur une table
absente — c'est voulu (une panne ne doit ni vider ni remplir la vue), mais ça
couperait la PWA de toutes les prestataires.

**Writer** (`api/disponibilites.js`, action `reglerVisibilite`) : domaine
`prestataires`, délégué compris ; chaque prestataire désignée est un profil
`lien` de ce compte ; jamais elle-même ; 20 au plus. **Lecture** (même endpoint,
GET) : `visibilite` dans la réponse, panne = 503.

**Serveur PWA** (`api/menages-public.js`, `menagesDAutrui`) : relu à chaque
lecture du planning ; union des deux portées ; seulement `accepted` / `started`
/ `completed`, par une personne **active** du compte, sur le **périmètre du
lien** ; jamais un ménage déjà dans les siens (porté ou proposé à elle). Liste
**à part** (`autrui`), jamais mêlée à `bookings` ni à `menages` : c'est ce qui
empêche, par construction, qu'elle compte comme « à moi ». **Liste blanche**
construite champ par champ : `{ bien, date, heure, prestataire }`, et un test
d'ÉGALITÉ des clés rougit si un champ s'ajoute.

**Écran PWA** : une pastille **blanche** sur la case, à côté du reste ; le fond,
le vert, la bulle et « jour travaillé » n'en tiennent aucun compte. Au toucher,
une section « Pris par une autre » : bien, heure (« heure non précisée » sinon),
prestataire — en `<div>`, aucun bouton. **Pas de légende** (décision du
18 septembre maintenue par Thierry).

**Fiche hôte** : carte « Ce qu'elle voit des autres » dans le bloc des jours,
écrite au changement de case, verrou du bloc, état dit en clair (« Elle ne voit
que ses propres ménages »), date du dernier réglage. Règles mobiles pour cette
carte seule ; la fiche entière est la **dette 40**.

**Choix tranchés seul, cette nuit, et pourquoi** :
- **Pas de filtre de biens sur les ménages d'autrui dans la PWA** : la liste
  blanche ne porte que le *nom* du bien, pas son identifiant ; ajouter
  l'identifiant pour honorer un filtre d'affichage aurait fait sortir un champ
  de plus que la spec.
- **Pas de ligne dans « Mes 30 jours »** : cette liste dit ce qu'elle a à faire ;
  le travail des autres reste au calendrier et à la feuille.
- **Une personne désactivée** reste désignable et affichée « (désactivée) » si
  elle l'était déjà — sinon une case invisible garderait un réglage qu'on ne
  peut plus défaire ; ses ménages ne sortent plus côté PWA.
- **`updated_by`** = l'identifiant de session de qui a réglé (hôte ou délégué) ;
  la fiche n'affiche que la date (afficher le nom demanderait une lecture de
  plus).
- **Ménages proposés à une autre** (non acceptés) : invisibles aux collègues,
  comme le dit la spec (§11) — seul le PRIS est montré.

Tests (rouges contre `main`) : `tests/menages-public-visibilite.test.js` (sans
réglage zéro partout ; même requête avec/sans : ses ménages et compteurs
identiques ; liste blanche exacte ; par bien, par personne, union ; autre compte
et elle-même ignorées ; panne = 503 ; relu sur ce compte et ce profil — le double
applique vraiment les filtres), `tests/disponibilites-visibilite.test.js` (hôte,
délégué `write`, délégué `read` = 403, autre compte / membre à compte / elle-même
/ plus de 20 / mal formé = 400, lecture et panne), DOM PWA (jamais « à moi »,
détail en lecture seule, heure non précisée, rien sans autorisation) et DOM fiche
(défaut, liste, désactivée cochée, écriture immédiate, refus, règles mobiles).

**Ce que la review a trouvé** (aucun constat de sécurité ; les quatre garde-fous
de la spec — champs sensibles, aucune action, filtrage serveur, délégation et
cloisonnement — vérifiés un par un et tenus). Corrigé sans seconde review :
- les lectures d'autrui partent **en promesse** et en **parallèle** (en série,
  elles rallongeaient tout le planning — ce que `f90874f` avait retiré) ; triées,
  et une troncature au plafond **se dit** dans les journaux ;
- la migration est **rejouable** (`drop policy if exists`) et ne donne plus au
  client que la **lecture** : le writer unique écrit en clé de service, aucune
  autre voie d'écriture n'existe ;
- le vérificateur **dit** qu'une table vide ne prouve pas la RLS (règle 16) ;
- tests ajoutés : un ménage d'un **autre compte** sur le même identifiant de bien
  ne sort jamais ; **aucune action** (prise, fait, défait, retrait) sur le ménage
  d'une autre, même avec ses identifiants devinés — avec un contrôle positif sur
  son propre ménage, sans lequel le test pourrait passer à vide ;
- sous « par bien », les biens concernés sont rappelés.

**Écarts restants, notés et non traités** (à trancher par Thierry) :
- ✓ **« Réglé le … par [nom] »** (décision de Thierry, 2 octobre) : le GET
  rend `regle_par`, résolu par le profil de ce compte dont `member_user_id` est
  `updated_by` — le titulaire a un tel profil comme le délégué. Une panne de
  cette lecture ne coupe rien : la date reste, sans le nom ;
- ✓ **deux mêmes prénoms** se distinguent par l'**initiale du nom**
  (« Marie D. », « Marie P. ») ; un prénom unique reste seul. Le nom vient de
  `/api/menages?contacts=1`, déjà appelé par la fiche ;
- ⚠️ **un délégué n'atteint PAS cette carte** : toute la page Prestataires est
  « non délégable » (`exigerCompteProprePage`, posée parce qu'en mode basculé
  elle montrait les données de la mauvaise personne). Le serveur accepte déjà le
  délégué `prestataires: write` ; l'écran, non. **Décision de Thierry
  (2 octobre)** : la visibilité part en recette ainsi, et l'ouverture de la page
  aux délégués — avec cases grisées « lecture seule » pour qui n'a que la
  lecture — est un **lot séparé** (**dette 47**) ;
- ⚠️ **ORDRE DE DÉPLOIEMENT** : migration appliquée et prouvée
  (`scripts/verifier-migration-menage-visibilite.js` + `select pg_policies`)
  **avant** toute fusion vers staging ou main, sinon la PWA de toutes les
  prestataires répond 503.

### ⚠️ Règle gravée : seule une personne CONNECTÉE modifie les droits d'une prestataire (2 octobre 2026)

**Demande de Thierry.** Les droits et réglages d'une prestataire — ce qu'elle
voit des autres, ses biens, son droit de régler ses absences — ne se modifient
que par une **session HôteSmart** (le titulaire, ou un délégué qui en a le droit).
**Jamais par un lien PWA**, ni le sien ni celui d'une autre : un jeton de
prestataire désigne une personne, il ne l'authentifie pas.

- Le writer de visibilité (`api/disponibilites.js`) commence par
  `verifierSession` : un jeton de prestataire, en `Authorization` comme en
  paramètre, reçoit **401** et rien ne s'écrit.
- La PWA (`api/menages-public.js`) n'a **aucune** action qui touche
  `menage_visibilite` : `reglerVisibilite` y est une action inconnue.
- La base n'offre au client que la **lecture** (`menage_visibilite_select`) :
  aucune autre voie d'écriture.

Tests : `tests/disponibilites-visibilite.test.js` — « un JETON DE PRESTATAIRE
est refusé par le writer de visibilité » (contre-épreuve : garde de session
retirée dans une copie hors de l'arbre → le test rougit) ;
`tests/menages-public-visibilite.test.js` — « la PWA n'a AUCUNE action pour
régler ce qu'elle voit ».

## Proposer à tout un rang (2 octobre 2026)

Spec : `docs/specs/spec-proposition-par-rang.md` (décisions de Thierry : 3 rangs,
la première qui accepte l'a, « Déjà pris par une collègue », pas de SMS aux
autres, l'hôte alerté seulement quand il ne reste personne, délai partagé en
dernière minute). Cas réel qui l'a motivé : Ofuro Futari, dimanche 4 octobre —
Lena et Tiphaine voulues au rang 1, Lola au rang 2.

**Stockage** : `menages.proposee_a uuid[]` (choix de Thierry : une colonne
liste). `null` = pas de proposition ; jamais vide (`menages_proposee_non_vide`),
jamais la porteuse (`menages_proposee_pas_a_soi`), toujours avec une échéance
(`menages_offre_datee`, tolérante aux deux colonnes pendant la bascule). Index
GIN pour « ce qu'on me propose ». ⚠️ **Migration
`migrations/2026-10-02-menages-proposee-a.sql` préparée, NON APPLIQUÉE** ;
preuve par `scripts/verifier-migration-menages-proposee-a.js`.

**`offered_to` n'est plus écrit**, seulement lu en repli par `proposeesDe()`
(`lib/cleaning/assign.js`) — l'unique lecture du tour, partout. La migration
COPIE sans vider ; `rattraperBascule` (début de `expirerPropositions`) reprend à
chaque cycle ce que l'ancien code a pu poser entre migration et déploiement.
Colonne `offered_to` à supprimer dans un lot ultérieur, avec `rattraperBascule`.

**Moteur** (`deciderParGarde`) : `proposees` = toutes les candidates du plus
petit rang de la file (à confirmer, jours réglés, pas dans `exclus`) ; `rang` ;
`rangsRestants`. `offeredTo` reste un alias en lecture du premier.

**Choix faits au codage** :
- **rang par défaut = 1** sur la fiche (il était déduit : d'office = 1, à
  confirmer = 2). Le rang lu en base est borné à 1-3 à l'affichage ;
- **le modèle parallèle est gardé** : porteuse d'office + rang à confirmer →
  la proposition part à côté, au rang entier (spec §2 règle 1, précisée) ;
- **échéance** : `echeanceOffre(depart, maintenant, rangsRestants)` = temps
  jusqu'à la veille 18 h ÷ rangs restants, borné entre 1 h et 48 h ;
- **une ligne de journal par personne** (`offered`, `expired`) : c'est la
  mémoire qui empêche de resolliciter celle qui n'a pas répondu ;
- **acceptation** conditionnelle sur `.contains('proposee_a', [moi])` : la
  première vide le tour, la seconde ne touche rien et relit — porteuse changée
  → 409 « Déjà pris par une collègue. » ;
- **refus partiel** : elle seule est retirée, conditionnel sur le tour EXACT lu
  (`contains` + `containedBy`) ; pas d'escalade, pas d'alerte. La dernière du
  tour → `remplacanteApresRefus` sollicite le rang suivant entier ;
- **expiration** : l'hôte n'est alerté que si `quiResteASolliciter` ne trouve
  plus personne (panne de lecture = on suppose qu'il reste quelqu'un : l'alerte
  attend un cycle plutôt que de partir à tort) ;
- **`rendreAuMoteur`** (changement des règles d'une prestataire) ne retire
  qu'elle du tour.

Tests : `tests/proposition-par-rang.test.js` (moteur, dernière minute J+1 :
trois rangs avant la veille 18 h), et les sections « tour d'un rang » de
`menages-public-offre`, `cleaning-sync-menages-entite`,
`prestataires-formulaire-dom`. Contre-épreuve contre `main` par `git archive` :
tous rougissent, sauf les quatre de non-régression (48 h au loin, plancher 1 h,
veille passée, alerte au dernier rang). Mutation : retirer la garde
`restants.has` fait rougir « un tour EXPIRÉ dont un rang reste… N'ALERTE PAS ».

⚠️ **Ordre de déploiement** : migration appliquée et prouvée **avant** toute
fusion — le nouveau code lit `proposee_a`, une colonne absente fait échouer
planning PWA et cron. Les rangs de la prod se règlent ensuite par Thierry, sur
les fiches (aucune écriture de rang en base par le lot).

### Ce que la review a trouvé (2 octobre 2026) — aucun constat de sécurité

- **Bloquant 1, corrigé** — un ménage ACCEPTÉ par une personne du rang était
  reproposé à sa collègue au cycle suivant (le filtre retirait la porteuse du
  tour au lieu de constater que le tour était gagné), puis renvoyé de l'une à
  l'autre toutes les 5 minutes. `poserPropositionsDues` saute désormais un
  ménage dont la porteuse est dans le rang sollicité.
- **Bloquant 2, corrigé** — entre migration et déploiement, l'ANCIEN code
  écrit `offered_to` sans connaître la liste : acceptation refusée par
  `pas_a_soi`, offre revue par celle qui venait de refuser, expiration en lot
  qui échoue. La migration pose un **déclencheur**
  `menages_offered_to_vers_liste` : `offered_to` posé (non nul) → liste
  `[offered_to]` ; `offered_to` effacé AVEC l'échéance → liste nulle ; rien
  d'autre (une écriture du nouveau code qui efface `offered_to` en gardant une
  offre datée ne touche pas la liste). Il couvre aussi les offres posées par
  l'ancien code invisibles jusqu'au cycle suivant. Pas de serveur Postgres
  local : il s'éprouve sur staging par un bloc `begin … rollback`.
  À retirer avec `offered_to`.
- **Corrigés** : alerte supprimée à tort quand une porteuse d'office est de
  garde mais que personne ne reprend le `orphaned` ; « Déjà pris par une
  collègue » affiché quand c'est l'hôte qui a assigné hors du tour ;
  `offered_to` périmé laissé par un refus partiel.
- **Dette 49** — deux refus SIMULTANÉS dans un tour de deux : les deux
  écritures sont conditionnées sur le même tour exact, la seconde reçoit 409 et
  son refus n'est pas enregistré ; elle reste dans le tour jusqu'à l'échéance.
  Escalade retardée, aucune perte.
- **Dette 50** (antérieure au lot) — `expirerPropositions` met à jour par `id`
  seul : une acceptation commise juste avant l'échéance, entre la lecture du
  cron et son écriture, est écrasée (`orphaned` avec l'acceptante en
  porteuse). Le tour à plusieurs rend la course un peu plus probable.

### Recette staging du 2 octobre 2026 — cinq cas conformes

Validée par Thierry (Anna, Berthe au rang 1, Carla au rang 2) : la première qui
accepte l'a, la seconde lit « Déjà pris par une collègue » ; deux refus du rang
1 → Carla sollicitée dans la même requête ; Carla ne voit rien tant que le rang
1 n'a pas fini ; planning hôte conforme avant et après ; rang changé sur la
fiche et conservé. Échéances réelles conformes au partage (54 h 17 ÷ 2 rangs).
Nettoyage fait sur go (8 lignes de journal, 2 ménages, 3 profils).

**Lot à part, décidé le 2 octobre 2026** : « moins de 3 h par rang → tous les
rangs restants sollicités en même temps ». Ce n'est PAS la règle livrée (spec
§2 bis : 1 h minimum par rang, l'un après l'autre). Choix de Thierry : prod tel
quel, cette règle viendra avec sa spec, son test rouge contre main, sa review
et sa recette.

## Un tour en cours s'élargit à qui devient disponible (2 octobre 2026)

**Cas réel** : Ofuro Futari, ménage du mercredi 7 octobre. Posé à 13 h 20 à Lena
seule (Tiphaine, rang 1 aussi, n'était pas de garde ce mercredi-là : semaine
sans mercredi dans sa récurrence). À 18 h 09, Tiphaine s'ouvre le 7 depuis sa
PWA — et rien ne l'ajoutait : le tour était calculé une fois pour toutes à la
pose. Le cas inverse (devenir indisponible → retirée du tour) existait déjà
(`apres-changement-regles`).

**Correctif** : `elargirToursEnCours` (`lib/cleaning/sync-menages-entite.js`),
appelé à la fin de `poserPropositionsDues` — donc dans l'étape cron existante,
**`api/cron.js` inchangé**. À chaque cycle, chaque tour en cours (garde, auto,
non échu, dans la fenêtre de proposition) est recalculé par le MÊME moteur
(`deciderParGarde` + mémoire des refus) ; les candidates qu'il solliciterait et
qui ne sont pas dans la liste y sont **ajoutées** :
- on ajoute, on ne retire jamais ; **l'échéance ne bouge pas** (la nouvelle
  venue a le temps qui reste, les autres ne voient pas leur tour prolongé) ;
- un point unique couvre tous les chemins (exception de la prestataire ou de
  l'hôte, absence retirée, règle, congé supprimé, rang changé) : l'ajout arrive
  au plus 5 minutes après le geste ;
- **on n'élargit que ce que le journal PROUVE être un tour du moteur** (règle
  renversée après la review, qui y a trouvé un contournement du choix de
  l'hôte) : chaque personne du tour a sa ligne `offered`/`created` d'acteur
  `cron` depuis `offered_at`, et aucune ligne d'un autre acteur. Une proposition
  de l'hôte (qui ne pose pas de verrou `manual`) ou une ligne de journal
  manquante → on n'élargit pas. Vérifié sur les trois tours réels de la prod le
  2 octobre : tous prouvés, dont celui du 7 ;
- **qui a déjà été sollicitée dans ce tour ne revient pas** (sa ligne existe,
  elle n'est plus dans la liste : refus, même non journalisé, ou jour perdu) ;
- **jamais au-delà du rang du tour** (une membre absente par exception datée
  n'est pas retirée : sans cette garde, le moteur aurait ajouté le rang 2 avant
  l'épuisement) ; un rang plus prioritaire, lui, est ajouté ;
- **pas dans la dernière heure** avant l'échéance (elle expirerait avec le tour
  et perdrait le ménage ; à l'expiration, la pose lui donne un tour entier) ;
- plafond de SMS vérifié **avant** d'écrire (jamais ajoutée sans être prévenue) ;
- même garde que la pose : personne ne porte mais la garde désigne une porteuse
  d'office → on ne sollicite pas ;
- jamais vers la porteuse, et rien si la porteuse est du rang sollicité (tour
  déjà gagné) ;
- écriture conditionnelle sur le tour exact lu et le plancher ; une ligne
  `offered` (acteur `cron`) par nouvelle ; plafond **partagé** avec la pose.

**Limite connue** : les tours posés par le rattrapage de l'hôte (`api/menages.js`,
liaison ajoutée) sont journalisés `actor: 'host'` : ils ne sont jamais élargis.
Sens prudent, assumé.

Tests : section « ÉLARGIR » de `tests/cleaning-sync-menages-entite.test.js`
(14 tests ; le double applique les filtres de lecture et l'heure des lignes).
Contre `main` : les deux cas positifs rougissent. Mutations, une par garde
(preuve d'acteur, preuve des membres, déjà sollicitée, plancher, rang,
plafond, porteuse d'office, filtre `auto`) : chacune fait rougir son test.

## La page « Ménages » V5 lit la garde — étape 1, lecture seule (13 octobre 2026)

Lot 4 de la refonte UI (spec `docs/specs/lot-menages-v5/`, fond :
`docs/specs/inventaire-menages.md` parties E/F/G). `pages/menages.html`
(route `/menages`) remplacera à terme l'écran Ménages ET le Planning de
garde ; à cette étape elle n'écrit RIEN et n'est pas encore dans la
navigation (bascule et redirections : étape 4).

**`api/garde.js` étendu, lecture seule** (même commit) :
- `biens[].photo` = `properties.photo_url` (lot photos), `null` sans photo ;
- `menages[].fait` = présence dans `menage_done` — la vérité SERVEUR du
  « fait », celle que la PWA écrit ; l'ancien écran hôte, lui, ne lisait que
  son localStorage (écart D1 de l'inventaire ; l'écriture côté hôte vient à
  l'étape 3, par un writer partagé). Une panne de `menage_done` ne coupe
  PAS le planning : sans « fait », l'écran reste juste (défaut visible),
  même règle que l'annuaire des prénoms.

**Ce que la page dessine** (une ligne par prestataire) : barre = jours où
elle est LA GARDE CALCULÉE (responsable du jour — pas « disponible » au sens
large) ; une porteuse hors garde a une ligne TEMPORAIRE sans barre (décision
§13, remplaçante) ; pastilles = fait (vert + badge retour 👍/👎 serveur) /
pris / non pris (proposition en cours) / non assigné (ligne « Sans
prestataire ») / à venir (différé, jamais une alarme) ; « Personne » =
trous de garde d'un bien GÉRÉ, rouges seulement quand un ménage tombe dedans
(§12.6), gris sinon ; un bien sans liaison n'affiche aucune ligne (décision
du 3 septembre).

**Sans `prestataires: read`** : la page rend UNE ligne neutre par bien
(« quelqu'un »), pas des avatars numérotés P1/P2 — le serveur ne rend AUCUN
identifiant sans ce droit (un identifiant stable, même anonyme, reconstitue
le calendrier de présence du personnel sur la fenêtre : c'est précisément ce
que `nommer()` refuse). Le point est signalé à Thierry : sa décision G8
(« P1, P2 ») n'est pas implémentable sans affaiblir cette garde.

Tests : `tests/menages-v5.test.js` (règles V5, décisions §13 nommées une à
une, lecture seule, un seul endpoint) et la section « Lot Ménages V5 » de
`tests/garde-endpoint.test.js` (photo, fait, panne de menage_done).

### Complément de recette (13 octobre 2026, même étape)

- **Les absences des prestataires sont sur le planning** : `api/garde.js`
  rend `absences[]` (attitrée ce jour-là mais indisponible — congé,
  exception, règle illisible), calculées par LES briques du moteur
  (`attitreeCeJour` + `estDisponible`), jamais une copie. Portée =
  `prestataires: read` (le calendrier personnel du personnel), avec le
  prénom pour qu'une semaine d'absence complète ait une ligne nommée.
  L'écran les dessine en pilule fine hachurée sur la ligne de la personne.
- **Le sélecteur de fenêtre est celui du calendrier** : 1 m / 3 m / 6 m /
  12 m. L'endpoint refuse toujours au-delà de `MAX_JOURS = 92` : la page lit
  par TRANCHES consécutives et fusionne (biens de la première, le reste
  concaténé, `tronque` en OU). Au-delà d'un mois : colonnes fixes et
  défilement horizontal, ordinateur comme téléphone, l'en-tête collant suit.
- Les bulles des biens masqués vivent AU-DESSUS des dates (recette).

### Recette visuelle du 13 octobre 2026 (même commit)

La page `/menages` reprend LE GABARIT du calendrier : bande partagée
`shared/bande-jours.js` (utilisée par les deux pages), blocs bordés,
colonnes 46 px, angle/bulles, barre de période. TROIS états de pastille
(à faire / fait + badge retour / personne pour le faire) ; une absence est
une case vide (décision de Thierry) ; un jour sans aucune prestataire
disponible marque la COLONNE du bien en rouge hachuré avec un « ! » — pas
de ligne « Personne », qui se lisait comme une personne de plus dans
l'équipe ; désactivée = prénom grisé, ligne vide ; pas de bulle d'initiales
dans la colonne des prénoms (la couleur vit sur la barre). Bouton de période actif NOIR sur toutes les pages (le calendrier est
aligné).

**Deux composants PARTAGÉS** (recette : « reprendre, pas imiter ») :
`shared/bande-jours.js` (bande mois + jours, règle des week-ends) et
`shared/reordonner-biens.js` (poignée, souris et doigt). La page Ménages
avait réécrit le second à la main et en avait repayé les quatre défauts que
le calendrier avait déjà corrigés en review (insertion toujours avant la
cible, `draggable` jamais désarmé, `dragstart` non gardé, payload non
filtré) — d'où l'extraction. `api/garde.js` ne calcule plus `absences[]` :
plus aucun écran ne les lit depuis que l'absence est une case vide ; le jour
où un écran en aura besoin, elles viendront de `planningDeGarde`, qui
connaît déjà la disponibilité.

### Étape 2 : « À traiter » (13 octobre 2026)

La règle de l'alerte est un module PUR, `shared/menages-a-traiter.js`, testé
hors DOM : une proposition qui court normalement n'est PAS une alerte (elle
n'entre qu'à moins de 48 h du départ), un ménage différé jamais, un bien non
confié ne produit aucun « sans personnel ». La bulle lit sa PROPRE fenêtre
(J−30 → J+30), indépendante de la période affichée. Une panne de lecture se
dit : on n'annonce jamais « rien à traiter » sur une erreur. Badge ambre de
l'onglet Ménages alimenté par la page (les autres pages : décision de
Thierry en attente, spec §15).

**Trois trous fermés en revue (c197a10)**, tous dans la règle d'alerte :
un ménage REFUSÉ (`orphaned`) porte `differe: true` côté serveur — se fier à
ce seul drapeau le rendait invisible jusqu'à J−7, dans la bulle ET sur le
planning (pastille blanche « à faire ») ; une offre dont l'échéance est
dépassée n'alertait pas tant que le départ était lointain (vécu « erreur
avalée, cron à 200 ») ; et un bien NON CONFIÉ produisait une ligne par
départ, en permanence — le bruit que la décision du 3 septembre 2026 écarte.
La règle lit donc `status` et `gere`, pas seulement `differe`.

### Rattrapage de `menage_done` pour Tiphaine et Lena (13 octobre 2026)

Demande de Thierry, pendant la recette de l'étape 2 : leurs ménages passés
étaient faits mais jamais marqués (elles n'utilisaient pas encore la PWA) —
ils remontaient donc en « non terminé » dans la bulle « À traiter ».

**14 lignes écrites en production** (15 ménages passés, 1 déjà marqué) :
Ofuro Futari, du 18 septembre au 11 octobre 2026, Tiphaine 6, Lena 8. Écrites
par upsert idempotent sur la clé de la PWA
(`user_id, property_id, booking_id, departure_date`), avec
`done_at` = le JOUR du ménage (pas l'instant du rattrapage) et
`done_by_token = NULL` — c'est cette absence de jeton qui distingue le
rattrapage d'un marquage par la prestataire, si la question se pose plus tard.

`property_status.last_menage_at` n'a PAS été touché : ces ménages sont passés,
et le cron recalcule cette valeur.

**À partir de maintenant, elles marquent elles-mêmes depuis la PWA** : ce
geste ne se répète pas. Il contourne sciemment le writer unique
(`api/menages-public.js`), ce qui est acceptable pour un rattrapage
d'historique daté, pas comme habitude.

### « Fait » et « Changer » depuis l'écran de l'hôte (13 octobre 2026, étape 3)

**L'écart D1 est soldé.** `lib/cleaning/menage-fait.js` est LE writer de
`menage_done` : la PWA de la prestataire et l'écran de l'hôte écrivent par la
même porte, chacun derrière SES gardes (jeton + porteuse + fenêtre pour elle,
session + `menages: write` + périmètre pour lui). L'ancien écran hôte ne
marquait que dans `localStorage` — le geste ne quittait pas la machine.

- `POST /api/menages {action:'fait'|'defaire', property_id, booking_id,
  departure_date}` : garde `menages: write` (compteDelegue), bien dans le
  périmètre, **ménage existant et non annulé** (sans ce contrôle, un couple
  inventé créait une ligne orpheline, invisible et indélébile par l'écran).
- `done_by_token` reste **NULL** quand c'est l'hôte : c'est la seule trace qui
  distingue « marqué par la personne qui l'a fait » d'un geste de l'hôte.
- « Annuler » du message rejoue l'INVERSE RÉEL (`defaire`), jamais un simple
  retrait visuel.
- **Changer la prestataire** réutilise la réassignation existante (spec §11.6,
  garde `prestataires: write`), en mode `assigner` : le geste part d'une
  alerte, donc il est immédiat et elle est notifiée. `api/garde.js` expose
  l'annuaire qu'il lisait déjà (`prestataires[]`, actives seulement, rien sans
  `prestataires: read`) — aucune requête de plus.
- Chaque bouton suit SON droit et est **absent du DOM** sinon : griser
  promettrait un geste qu'on refuserait.

**Constats de la revue (7f79406), tous fermés.** Le plus grave : le chemin
hôte acceptait un départ FUTUR, que la PWA refuse — le ménage devenait
« fait », sortait de la liste à traiter, passait vert au planning et
disparaissait de la PWA sans avoir été fait. Même garde des deux côtés
désormais (`todayEnParis`). Les autres :
- `markReady` n'écrit pas « un ménage a eu lieu » mais « le logement est
  propre et LIBRE, maintenant » (`status: ready` + `current_booking_id: null`).
  Régulariser un ménage de la semaine dernière l'aurait annoncé en plein
  séjour — et `defaireFait` ne sait pas le défaire. Le writer reçoit donc
  `majStatut`, que l'appelant tranche : toujours pour la PWA (elle sort du
  logement), seulement pour un départ d'hier ou du jour côté hôte.
- Le writer rend `insere` : « Annuler » n'est offert que si la ligne est NÉE
  du geste. Sinon l'hôte aurait effacé la ligne — et la trace — que la
  prestataire venait de poser.
- Le journal de la PWA ne dit plus « -> ready » quand `markReady` a échoué
  en silence (vécu « erreur avalée, cron à 200 »).
- L'écriture et la relecture ne partagent plus leur `try` : une panne de
  LECTURE disait « le geste n'a pas pu être enregistré » alors que la
  prestataire était déjà notifiée — l'hôte en sollicitait une seconde.
- La personne déjà sur le ménage n'est plus reproposée dans « Changer » :
  la choisir ne transférait rien (le serveur y lit « retirer la proposition »)
  et le message annonçait pourtant « confié à … ».
- `tests/menages-fait-hote.test.js` (11 tests) couvre enfin ce chemin :
  droits, périmètre, 404, 409, départ futur, trace, idempotence.

### La fiche ménage et la note pour la prestataire (13 octobre 2026, étape 3)

**Le bloquant de l'inventaire E.1 est levé.** La note pour la prestataire —
« le code de la boîte a changé », « les poubelles sortent le mardi » — vit
désormais dans la fiche V5, et elle part **par le serveur** :
`POST /api/menages {action:'note'}`.

- **L'ancien écran l'écrivait depuis le NAVIGATEUR** : upsert `menage_comments`
  puis INSERT `menage_events` en boucle, sous RLS. Deux writers côté client,
  dont un journal de notifications.
- **Deux droits, deux effets** : `menages: write` enregistre la note ; la
  TRANSMETTRE exige `prestataires: read` (lecture de `public_tokens`). Un
  membre qui ne l'a pas enregistre bien sa consigne, mais elle ne part pas —
  et la réponse le DIT (`transmise: false`). Annoncer un succès complet ferait
  croire à l'hôte que sa prestataire est prévenue.
- **Le contenu du fil vient du CŒUR** (nom du bien lu dans `properties`,
  voyageur dans `bookings_snapshot`), jamais du corps de la requête : sans
  cela, un appel forgé écrirait n'importe quel nom dans son écran.
- **Une note vide efface sans notifier** : annoncer « note de l'employeur »
  pour une consigne retirée serait un faux événement.
- ⚠ **`api/garde.js` rend la note existante** (`menages[].note`). Sans elle, la
  fiche ouvrait un champ vide sur une consigne existante, et le premier
  enregistrement l'effaçait.

**Les trois étapes** (Q1) : `api/garde.js` rend `etapes {propose, pris, fait,
parElle}` — `offered_at`, `accepted_at`, `menage_done.done_at`. `started` et
`completed` existent au schéma mais **aucun code ne les écrit** : la fiche ne
montre aucun jalon qu'on ne sait pas dater. `done_by_token` **ne sort pas**
(c'est le secret d'accès de la prestataire) : seule sort la réponse à « est-ce
elle qui a marqué ? », que la fiche dit en toutes lettres.

Tests : `tests/menages-note.test.js` (12) et la section « étape 3 » de
`tests/garde-endpoint.test.js` (5).

**Constats de la revue (6822e47).** Le plus grave n'était visible par aucun
test : la fiche appelait `heureParis`, **fonction supprimée d'un nettoyage
précédent**. Elle s'ouvrait VIDE au clic sur un ménage proposé — la pastille
la plus fréquente — parce que l'erreur survenait avant toute écriture dans le
DOM. D'où `tests/pages-v5-identifiants.test.js` : *aucune fonction appelée
n'est inconnue*, sur les pages V5. Il rougit sur ce bug précis
(contre-épreuve faite), et il attrape la classe entière.

Les autres :
- **La note ne part plus à toute l'équipe du bien** mais à qui est SUR ce
  ménage (porteuse + proposées) ; à l'équipe seulement si personne n'est
  encore dessus. L'événement `note` est exempté du filtre d'appartenance côté
  PWA : envoyé à tous, il montrait le nom du voyageur et les bornes du séjour
  à une prestataire qui n'a pas ce ménage. Défaut **repris de l'ancien écran**,
  fermé ici.
- Un séjour **annulé** refuse la note, comme il refuse « fait ».
- `charger()` après une note (et non `chargerATraiter` seul) : sans lui,
  rouvrir la fiche réaffichait l'ANCIENNE note, et un second enregistrement
  l'aurait réécrite par-dessus la nouvelle.
- **Une note illisible se DIT** (`notes_lues: false`) et le champ ne s'ouvre
  pas : un champ vide sur une consigne existante se fait écraser au premier
  enregistrement. « Best-effort » n'allait pas pour cette lecture-là.
- Effacer dit « effacée », plus « transmise ».
- La pastille chiffrée donne accès à **chaque** ménage du jour (bascule) :
  le second n'avait aucune fiche, alors que l'ancien écran les listait.
- Un seul envoi par clic (le fil est un INSERT : deux clics envoyaient la
  consigne deux fois) ; `.men-case` devenu bouton a sa remise à zéro CSS ;
  `.men-fiche` passe après `.men-volet` pour que son z-index s'applique.

## « Dernière ouverture de sa page », et l'alerte « Pas vu » (14 octobre 2026)

**Le besoin, mot de Thierry** : *savoir si une prestataire a bien vu ses
derniers ménages, sans estimation.*

**Inventaire d'avant : rien ne l'enregistrait.** Zéro occurrence de `last_seen`,
`last_opened`, `seen_at` dans le dépôt. Le seul voisin, `menage_events.read`,
est un **booléen par notification**, posé quand elle *tape* sur son fil
(`markRead`), et **sans date** : il dit « elle a acquitté cette notification »,
pas « elle a ouvert sa page ».

**La colonne** : `public_tokens.pwa_vue_le timestamptz`
(`migrations/2026-10-14-pwa-vue-le.sql`, vérifiée par
`scripts/verifier-migration-pwa-vue-le.js`).

**Writer unique, et il est dans le serveur** : le succès du GET planning de
`api/menages-public.js`, juste avant la réponse. Ni le navigateur, ni un
`localStorage`, ni un acquittement de notification.

| Décision | Pourquoi |
|---|---|
| **Sur le JETON, pas sur le profil** | la page EST le lien. « Nouveau lien » doit repartir de « Pas encore ouverte », et la régénération du jeton le donne gratuitement |
| **Seule une synchro SERVEUR compte** | le service worker ne met jamais `/api/` en cache (`apps/menages/sw.js`) : arriver dans ce code veut dire qu'elle a bien reçu des données fraîches. Hors ligne, elle peint un cache qui **ne contient pas** le ménage neuf — elle ne l'a donc pas vu, et l'alerte doit tenir |
| **Une panne d'écriture ne coupe pas sa page** | `try` + test d'erreur : ne pas savoir quand elle a regardé est un confort pour l'hôte, ses ménages du jour non. Une écriture qui **lève** ferait tomber tout le GET dans son `catch` général, donc un 500 — son écran noir pour un horodatage de confort |
| **Un jeton refusé n'horodate rien** | « pas de profil actif, pas d'écriture » ne souffre pas d'exception, et l'horodatage ferait croire qu'elle a regardé |
| **Le retour sur l'onglet ne déclenche aucune requête** | `visibilitychange` ne fait qu'un repeint (`public.html`) : un téléphone posé avec la page ouverte ne fabrique pas un faux « vue il y a 2 minutes » |

**Ce qui sort, et par quelle porte.**

- `/api/garde` rend `vues: { profilId: instant | null }` + `vues_lues`, **sous
  `prestataires: read`** (la carte porte des identifiants stables de personnes,
  exactement ce que `nommer()` refuse sans ce droit). **Le jeton ne sort pas** :
  il sert à joindre, et un test le garde.
- ⚠ **`api/garde.js` refuse les COORDONNÉES**, et son test l'exige depuis
  l'étape 1 : *« l'écran répond à qui est de garde, pas à qui est ce
  voyageur »*. Le numéro du bouton « Appeler » vient donc de
  `/api/menages?equipe=1`, dont l'objet **est** les personnes. *Un même droit ne
  justifie pas de servir une donnée par deux portes.*
- `/api/menages?equipe=1` rend `tel` et `vueLe` par personne — **en deux
  requêtes séparées** de celle des périodes de ratio : grouper ferait dépendre
  les retours voyageurs, en production depuis le 13 octobre, d'une colonne
  neuve. Entre le déploiement et l'application de la migration, le volet
  afficherait « — » partout. **Une nouveauté qui tombe ne doit emporter
  qu'elle-même.**

**L'alerte, dans `shared/menages-a-traiter.js`** : type `pas_vu`, placé **après**
les trois alertes de couverture et **avant** le passé — « personne ne viendra »
est plus grave que « quelqu'un viendra peut-être sans le savoir », qui est plus
urgent qu'un départ déjà manqué.

Trois conditions, **toutes** nécessaires :

1. elle **porte** le ménage, ou il lui est **proposé** ;
2. sa dernière ouverture est **antérieure** à son attribution (`etapes.pris` si
   elle porte, `etapes.propose` sinon) **ou** à la dernière note (`noteLe`) ;
3. le départ est à **moins de 48 h** — comptés en **jours calendaires**, la même
   borne que `non_pris`, pour que deux alertes du même écran ne se contredisent
   pas.

**Une ligne par PERSONNE**, avec son départ le plus proche et le nombre de
ménages concernés : trois départs qu'elle n'a pas vus sont **un** coup de
téléphone. L'alerte s'éteint dès qu'elle ouvre sa page, et **appeler est le seul
geste qui la résout** — rien dans HôteSmart ne peut forcer quelqu'un à ouvrir
son lien. Le bouton est **absent** sans numéro.

**Quatre silences, et chacun a sa raison** :

| Cas | Ce qui se passe | Pourquoi |
|---|---|---|
| `vues_lues: false` (panne) | **rien** | une carte vide voudrait dire « aucune ne l'a jamais ouverte » : un timeout PostgREST fabriquait une pleine page de rouge |
| personne **absente** de la carte | **rien** | son lien n'existe plus (retirée de l'équipe) : annoncer « page jamais ouverte » sur un lien supprimé serait faux, et aucun geste ne l'éteindrait |
| aucun **jalon** connu | **rien** | un ménage d'office ancien peut n'avoir aucune date d'attribution : alerter sur une date qu'on ignore accuse au hasard |
| ménage déjà **marqué fait** | **rien** | elle y est allée |

**Et deux alertes qui ne s'excluent pas** : un ménage proposé, imminent et non
vu produit **`non_pris` ET `pas_vu`**. Elles disent une chose différente —
« personne ne l'a pris » et « la personne sollicitée ne l'a peut-être pas lu » —
et toutes deux sont vraies.

**Ce que je n'ai pas codé, et pourquoi** : « antérieure à l'HORAIRE » n'est pas
mesurable. Il n'existe **aucun horaire par ménage** — c'est
`properties.checkout_time`, un réglage **du bien**. Le prendre pour jalon
ferait sonner l'alerte à chaque modification du bien, y compris un changement
de nom. La date, elle, est couverte **gratuitement** : elle fait partie de
l'identité du ménage, donc un départ décalé crée un **autre** ménage, dont le
`created_at` est postérieur.

## La phrase d'état d'une prestataire : `shared/presta-etat.js` (14 octobre 2026)

**« Est-ce que cette personne recevra des ménages ? »** — la question que
l'écran de configuration ne posait nulle part, et dont la réponse est **la règle
du moteur**, pas une approximation d'écran.

**Le cas réel qui l'a fait écrire** (lecture de la production, 14 octobre
2026) : **Lola est liée ACTIVE à Cœur de vie 23 et La bulle, en « elle
confirme », avec AUCUN jour confié.** Le moteur ne lui proposera **jamais**
rien : elle est candidate (jours `null` = tous les jours), mais la file de
proposition ne retient que les liaisons dont les jours sont **explicitement**
réglés (décision du 4 septembre 2026). **Aucun écran ne le disait**, et seule
une alerte de ménage le révélait — à condition que personne d'autre ne porte le
ménage.

Le module est **pur** et rend des **clés**, jamais du texte (les libellés sont
i18n, sous `menages.equipe.config.*`). Il est partagé par l'ordinateur et le
téléphone : une règle commune vit dans un module commun.

**Deux états, pas trois** (demande de Thierry : *« jamais d'ambre ici »*).
`rien` est réservé au cas où elle ne recevra **aucun** ménage. Un bien mal
réglé **parmi d'autres qui marchent** ne rougit pas l'en-tête : il porte son
avertissement sur sa ligne, là où le geste se fait. Sinon la seule alerte
vraiment grave — « cette personne ne sert à rien » — se noierait dans du rouge
permanent.

**Le motif commande le geste** : `aucun_bien` → « choisir ses biens » ;
`aucun_jour` / `jours_a_regler` → « choisir ses jours ». Deux boutons pour deux
causes différentes.

Et les trois états d'une liaison, repris du moteur sans les réinventer :

| `weekdays` | d'office | elle confirme |
|---|---|---|
| `null` / absent | **OK** — elle ne confirme rien, tous les jours lui vont | **`jours_a_regler`** — jamais sollicitée |
| `[]` | **`aucun_jour`** — jamais candidate | **`aucun_jour`** |
| `[2,3]` | OK | OK |

Un **rang 3** existant se **lit** même si l'écran n'en propose que deux
(décision de Thierry) : on ne mentira pas sur une liaison déjà posée. Un bien
**hors du périmètre** de l'appelant est ignoré, jamais rendu sans nom — et
jamais compté en défaut : alerter un délégué sur un bien qu'il ne peut même pas
ouvrir ne lui laisse aucun geste.


## Les constats de la revue de ac28b1f (14 octobre 2026)

Six défauts, **aucun de sécurité**. Les trois premiers valent d'être retenus.

**1. La synchro de `public_tokens.property_ids` ignorait le périmètre du
délégué.** La désactivation des liaisons, elle, est bornée : un délégué limité
au bien A laisse B et C **actifs**. En écrivant `property_ids` depuis la liste
REÇUE de l'écran, on l'amputait à `['A']` — et la page de la prestataire
cessait de servir B et C : **ses ménages y disparaissaient et ses « fait »
étaient refusés**, pendant que le moteur continuait de les lui attribuer.
C'était le dommage même que la borne de périmètre existe pour empêcher,
réintroduit par l'autre représentation de « ses biens ». **La source est
désormais l'état APRÈS écriture** (`apres`, lu sans borne) : les liaisons
réellement actives de cette personne, tous périmètres confondus.
*Leçon générale : quand une décision a deux représentations, une garde posée
sur l'une ne protège pas l'autre.*

**2. Un périmètre vide tronquait la réponse** (`personne: null`, sans `droits`
ni `lien`) : les trois onglets levaient un TypeError **hors** du try/catch du
chargement, et la fenêtre restait figée sur « Chargement… », sans message et
sans fermeture. Et le cas n'est pas rare : `refsDuPerimetre` rend `[]` pour
**tout état dégradé de délégation** — invitation non acceptée, profil
désactivé, comptes discordants — pas seulement pour un périmètre à zéro bien.
On ne lit rien de plus (aucune requête n'est même construite), **on répond
complètement**.

**3. `pwa_vue_le` était groupé** avec `visibility_days` et `ratio_periode` dans
la fiche — alors que le volet Équipe sépare les deux exprès. Tant que la
migration n'est pas appliquée, le select entier échoue : « Jours visibles »
devient illisible et « Période du ratio » **disparaît**. Deux réglages
existants perdus par une colonne neuve. *Une règle qu'on pose à un endroit se
vérifie à tous les autres : le commentaire du vérificateur de migration
affirmait la séparation, le code de ce chemin ne la faisait pas.*

Les trois autres : l'aperçu de sa page promettait l'horizon réel (jusqu'à
90 jours) en ne lisant que la fenêtre de planning de l'hôte (30 par défaut) —
il annonce maintenant ce qu'il couvre ; `mois=2026-13` passait la validation et
rendait un calendrier **vide**, lu comme « elle n'a aucun jour » ; et le refus
« c'est son dernier logement » comptait des liaisons bornées au périmètre, donc
empêchait un délégué de retirer son seul bien visible — il ne vaut plus que
pour qui voit l'ensemble (`droits.perimetre_complet`).

## « Vu » : l'accusé de réception d'un ménage attribué d'office (14 octobre 2026)

**La demande de Thierry**, recette du 14 octobre : « pour Régina où les ménages
sont attribués d'office, créer un bouton vu sur sa page ; s'il n'est pas validé,
envoie un SMS 24 h avant et le jour J à 9 h. Enlève "Ménage non reçu",
transforme "Non validé". »

**Le trou qu'il ferme.** Une prestataire **référente** (`requires_ack = false`)
n'a rien à confirmer : son ménage naît `accepted`, personne ne lui demande rien,
et rien ne garantit qu'elle l'a lu — alors que l'hôte le croit confié. La
**proposition**, elle, avait déjà sa boucle complète depuis le lot 3.3 :
échéance, notification, escalade au refus. L'attribution d'office n'avait
**rien** entre l'assignation et le départ du voyageur.

`public_tokens.pwa_vue_le` (étape 3 de ce lot) répondait à une question
**voisine mais plus faible** : « a-t-elle ouvert sa page ? », par **LIEN** et
pour tous ses ménages à la fois. Elle ouvre sa page lundi, l'hôte lui ajoute un
ménage mardi, et plus rien ne distingue les deux. La colonne reste — elle sert
encore la **proposition** non vue et le « Vue il y a … » de sa fiche — mais elle
ne décide plus de l'alerte.

**La colonne.** `menages.vu_le` (migration `2026-10-14-menage-vu-le`), plus deux
marqueurs de relance. **Writer unique : `api/menages-public.js`** — le bouton
« Vu », et les **deux gestes par lesquels elle se saisit déjà d'un ménage**
(accepter une proposition, prendre un ménage libre), qui valent validation :
elle a dit oui. Lui réafficher un bouton « Vu » après « J'accepte », et la
relancer parce qu'elle ne l'a pas tapé, lui apprendrait à ignorer les relances.

**Le rattrapage de la migration ne couvre QUE ces deux gestes**
(`assignment_reason like 'Accepte par %'` / `'Pris par %'`). Un ménage attribué
d'office n'a jamais été validé par personne : le dire est exact, et c'est le
point de départ de la relance. Sans ce rattrapage, un ménage accepté la semaine
dernière et qui part demain serait annoncé « non validé » et vaudrait deux SMS
pour un oui déjà donné.

**Le même fait, deux mots.** Elle lit « Vu » sur son bouton ; l'hôte lit
« Non validé » dans sa bulle et sur la fiche. C'est la même colonne. Le type
`pas_vu` de `shared/menages-a-traiter.js` est renommé `non_valide` — nommé par
ce qu'il mesure, et non plus par son indice de remplacement.

**Deux situations, deux sources, dans `nonVuPar`** — et les confondre serait la
faute :
- **elle le PORTE** → `vuLe` tranche, et la carte des ouvertures de liens
  n'entre plus dans la règle. **L'alerte tient donc même quand la lecture de
  `public_tokens` est en panne** : avant, un timeout PostgREST la faisait taire
  entièrement, et l'hôte lisait le calme ;
- **on lui PROPOSE** → il n'y a rien à valider (accepter *est* la validation),
  donc la seule question reste « sait-elle qu'on lui demande quelque chose ? »,
  et c'est la dernière ouverture de sa page qui y répond, comme avant.

`vuLe === undefined` **se tait** (une version antérieure de `/api/garde` ne sert
pas la colonne) : on ne crie pas sur une absence de donnée. Deux tests tiennent
ce silence par les deux bouts — l'un vérifie qu'on se taise, l'autre que
`/api/garde` serve bien le champ, `null` compris.

**Deux bornes nouvelles, et chacune a sa raison.**
1. **Le passé est exclu** (`m.date >= aujourdhui`). Avec `vuLe`, un départ de la
   semaine dernière jamais validé alerterait pour toujours — alors que
   `non_termine` le dit déjà, et mieux. Même borne que le bouton de sa page.
2. **L'en-tête de la fiche prestataire lit désormais LA MÊME FENÊTRE que la
   bulle** (`limiteDeLImminence`, exportée pour n'exister qu'une fois). Elle
   regardait tout ce qui est à venir, ce qui se tenait quand la question était
   « a-t-elle ouvert sa page ? » — une réponse par personne. Un ménage d'office
   pour dans trois mois n'est validé par personne : sans borne, **chaque
   prestataire serait rouge en permanence**, et un rouge permanent n'est plus lu.

**Les deux relances** (`lib/cleaning/relance-validation.js`, branché au cron
après les propositions dues). À **9 h de Paris**, la veille puis le jour même,
tant que `vu_le` est nul. Trois choses y sont délibérées :
- **« à partir de 9 h », pas « à 9 h pile »** : un cycle qui échoue à 9 h 00
  doit rattraper à 9 h 05, et un ménage attribué à 15 h pour demain doit être
  annoncé tout de suite. Avant 9 h, le module **ne marque rien** — marquer
  ferait sauter la relance pour toujours ;
- **deux marqueurs séparés** (`relance_vu_j1_le`, `relance_vu_j0_le`), **par
  ménage**. Un compteur global relancerait deux fois le même jour dès qu'un
  cycle échoue au milieu, et une prestataire qui reçoit deux fois le même SMS
  cesse de les lire. Un seul marqueur ferait sauter le dernier rappel, celui qui
  précède le départ ;
- **deux jours seulement, c'est la garde d'envoi de masse** (REVIEW.md règle 2) :
  la première activation d'un compte ne peut pas produire un SMS par
  réservation future de l'historique.

**Le marqueur se pose même quand rien n'est parti**, et c'est un choix : un
profil sans numéro ni e-mail, ou qui a décoché les deux canaux, ne recevra
jamais rien — réessayer toutes les cinq minutes jusqu'au départ ne lui
apprendrait rien. Le compte `muettes` le dit dans les logs ; l'hôte, lui, le lit
dans sa fiche (« Aucun canal actif »).

**Côté sa page**, une seule règle (`estAValider`) pour le badge « À VALIDER » et
pour le bouton. Les séparer, c'est reproduire en petit le défaut du 14 octobre
sur les cases de jours : le rendu et le geste avaient chacun leur idée de ce que
l'écran montrait. Le geste est **idempotent** (`vu_le is null` dans l'update),
donc rejouable par `fetchWithRetry` ; et il **ne passe jamais par la file hors
ligne**, parce que `enqueuePending` garde UNE action par ménage — y mettre une
validation effacerait un « fait » qui attend d'être envoyé, et elle perdrait son
travail au profit de l'accusé de lecture.

## L'onglet « Ce qu'elle voit » est supprimé (14 octobre 2026)

Décision de Thierry, même recette : « on laisse tomber la page aperçu qu'elle
voit, on reporte "Envoyer le lien / Ouvrir sa page / Nouveau lien" sur la page
configuration. »

L'onglet avait vécu deux formes en une journée — un aperçu reconstitué à partir
des données de l'hôte, puis une **iframe** sur sa vraie page en `?apercu=1`. La
seconde était juste, et coûtait néanmoins **le jeton de la prestataire dans le
DOM de l'écran de l'hôte** à chaque ouverture de l'onglet. Les trois gestes du
lien, eux, servent tous les jours.

Ce qui **reste** : « Ouvrir sa page » en mode lecture seule (`apercu=1`), avec
sa garde d'origine (`estSaPage` : même origine **et** chemin de sa page, pour ne
jamais ouvrir une URL d'invitation dans la session de l'hôte). Le mode
`?apercu=1` de `apps/menages/public.html` reste donc entièrement en place,
bouton « Vu » compris, qui y est masqué comme les autres gestes.

## Les constats de la revue de 20fb83d (14 octobre 2026)

Aucun constat de sécurité : `validerMonMenage` est cloisonné par jeton → compte
→ profil, et l'écriture porte `user_id` + `provider_id` + la condition d'auteur.
Huit défauts réels, dont deux qui rouvraient le trou que le lot vient fermer.

**1. Une colonne neuve ne doit pas pouvoir emporter les colonnes qui marchaient.**
`api/garde.js` et `api/menages-public.js` nommaient `vu_le` dans leur `select`
principal, alors que la migration se colle **à la main, après le push**. Entre
les deux, PostgREST rend 42703 sur le select **entier** — et les deux endpoints
traitent toute erreur de lecture en 503. La page Ménages de l'hôte (bulle,
calendrier de garde, fiche prestataire) **et** la page de chaque prestataire
auraient affiché « service indisponible » jusqu'au collage du SQL. Et ce n'est
pas la première fois : `pwa_vue_le` groupé avec `visibility_days` avait fait
exactement cela à la revue de `ac28b1f`. La deuxième occurrence du même défaut
sur le même lot est ce qui justifie `lib/colonne-absente.js` : le prédicat
existe pour **dégrader**, jamais pour avaler — l'appelant relit sans la colonne,
sert le champ **absent** (et non `null` : les deux ne disent pas la même chose),
et l'alerte se tait au lieu d'accuser tout le monde.

**2. Une validation ne vaut que pour qui l'a posée** (`vu_par`, migration
`2026-10-14-menage-vu-par`). `vu_le` seul dit QUAND, pas QUI. Or un ménage
change de main : l'hôte réassigne, une collègue accepte, le moteur pose une
remplaçante après un refus. La validation d'Anna restait collée au ménage passé
chez Béa — Béa n'avait **ni badge, ni bouton, ni relance**, et l'hôte lisait
« À jour » sur quelqu'un qui n'avait jamais rien lu. **Le trou que ce lot existe
pour fermer, rouvert par le geste le plus courant de l'hôte.**

*Pourquoi `vu_par` plutôt que « remettre `vu_le` à null à chaque
réassignation ».* Il faudrait le faire dans les **six** chemins qui écrivent
`provider_id` aujourd'hui, et dans tous ceux qui viendront ; rien ne le
garantit, et **aucun test ne peut attraper un septième chemin qui n'existe pas
encore**. La donnée porte donc son propriétaire, et un changement de porteuse
rend la validation caduque **tout seul**. Même règle lue aux trois endroits
(`api/garde.js`, `api/menages-public.js`, `lib/cleaning/relance-validation.js`),
et la garde d'idempotence de l'écriture devient une condition d'**auteur** —
sinon la nouvelle porteuse tapait « Vu » et s'entendait répondre « déjà fait »
sans que rien ne soit à son nom.

**3. Le marqueur de relance se pose AVANT l'envoi, et c'est l'ordre qui compte.**
Posé après, un échec durable de l'UPDATE (droit, verrou, migration passée à
moitié) laissait la ligne éligible au cycle suivant : le **même SMS repartait
toutes les cinq minutes**, jusqu'à 288 par jour et par ménage, chez quelqu'un
qui travaille, sur la clé Brevo de l'hôte — et rien ne sonnait nulle part. Le
commentaire d'origine annonçait « un SMS de trop au prochain cycle » ; c'était
une boucle sans sortie. Ce que l'ordre inverse coûte, et c'est assumé : ce
rappel-là est perdu. Il en reste un second, et l'alerte « Non validé » de l'hôte
ne dépend pas de l'envoi. Un échec de marquage **arrête le cycle** : il échouera
sur les lignes suivantes, et continuer n'enverrait que des messages qu'on ne
sait pas marquer.

**4. Le « fait » vit dans `menage_done`, pas dans `menages.status`.** Sans cette
lecture, elle finissait son ménage à 8 h et recevait à 9 h « touchez Vu » sur
une page où le bouton n'existe plus (`estAValider` exclut `m.done`). **Un SMS
auquel on ne PEUT pas obéir** est le plus sûr moyen de lui apprendre à ne plus
les lire — exactement ce que ce module dit vouloir éviter.

**5. Le filtre anti-répétition est posé EN BASE, pas en JS.** Il l'était après
la limite : sur un gros compte, les lignes du jour déjà relancées mangeaient
toutes les places et les ménages de **demain** n'étaient jamais lus, en silence,
avec un bilan qui ressemblait à un cycle calme. Une requête **par jour**,
chacune filtrée sur **son** marqueur ; et la limite atteinte se dit (`lotPlein`).

**6. Une panne de lecture n'est pas un ménage introuvable.** La relecture de
repli de `validerMonMenage` jetait son erreur : un hoquet de la base annonçait
« ce ménage n'est pas le vôtre » à quelqu'un qui venait de le valider. 503,
comme partout dans ce fichier.

**7. Pas de lien, pas d'alerte — même pour la porteuse.** Une personne absente
d'une carte **lue** n'a aucune ligne `public_tokens` : elle n'a pas de page,
donc aucun moyen de valider, et la ligne rouge ne pouvait être éteinte par
aucun geste. *Absente d'une carte lue ≠ carte non lue* : une panne de lecture
(`vuesLues: false`) ne dit rien de personne, et l'alerte tient alors — c'est
tout l'intérêt d'avoir déplacé la règle sur le ménage.

**8. On ne relance pas sur un ménage qui n'est pas sur sa page.** Une liaison
suffit à lui attribuer le ménage, mais c'est `public_tokens.property_ids` qui
décide de ce que sa **page** affiche — et les deux ont divergé dans ce dépôt
(ancien second writer). Elle recevait « touchez Vu », ouvrait sa page, n'y
trouvait rien. Rien n'est marqué dans ce cas : ce n'est pas une relance faite,
c'est un réglage à réparer, et le crier à chaque cycle est le seul signal qui
existe.

## « Vu » / « Pas vu » : le vocabulaire et la place du bouton (14 octobre 2026)

**Retour de recette de Thierry, le soir même** : *« page de la prestataire :
trop de changements. Reviens à la page telle qu'elle était, ajoute UNIQUEMENT
un petit bouton 👁 Vu. »* Et : *« Vocabulaire partout : Vu / Pas vu, jamais
valider / validé / non validé. »*

**Ce qui est retiré.** Le badge « À VALIDER » (et son fond ambre) sur chaque
ligne ; le bouton pleine largeur dans la fiche du ménage ; l'enveloppe `wrap`
de la barre d'actions. Sa page retrouve exactement la mise en page et les
couleurs d'avant le lot — le **seul** ajout visible est le bouton.

**Où vit le bouton, et pourquoi là.** Sur la **ligne** du ménage, dans les deux
surfaces qui listent ses ménages (feuille du jour, liste des jours à venir),
par une fabrique unique. Il est le **frère** de la ligne, pas son enfant : la
ligne EST un `<button>` (elle ouvre la fiche), et un bouton dans un bouton est
invalide — le clic partirait aux deux, elle toucherait « Vu » et la fiche
s'ouvrirait par-dessus. D'où `.jrangee`, qui n'existe que lorsqu'il y a quelque
chose à côté : sans bouton, la ligne garde son rendu d'avant, au pixel près.

Le gestionnaire teste `[data-vu]` **avant** `[data-mien]` et coupe la
propagation : un doigt qui déborde ne doit pas ouvrir la fiche à la place.

**Deux états, une seule règle.** `estPasVu` rend le bouton, `dejaVu` rend la
mention « ✓ Vu » grise et inerte. Montrer l'état vu, et pas seulement l'absence
de bouton, lève le doute exact que cet accusé existe pour lever : sans lui, le
bouton disparaissait au clic et rien ne disait si le geste était parti.

**Une icône, pas un emoji** (demande explicite). `shared/icons.svg` n'a pas
d'œil, et **cette page ne charge pas le sprite du tout** : elle est hors ligne
et dessine ses icônes en ligne, comme les deux pouces des avis. Un `<use href>`
vers un fichier externe serait une dépendance réseau de plus sur un téléphone
en sous-sol. L'œil est donc un SVG inline, à la convention du fichier.

**Un refus se dit là où elle regarde.** Cette page n'a pas de bandeau général :
quand le modal est ouvert, c'est lui qui parle ; sinon le bouton lui-même porte
le mot (« Hors ligne », « Réessayez ») le temps d'être lu. Un échec muet sur un
accusé de lecture serait le pire des deux : elle croirait avoir prévenu.

**Le vocabulaire, et son périmètre.** Le type redevient `pas_vu` — il avait
porté le nom `non_valide` quelques heures. Ce qu'il **mesure**, lui, a bien
changé ce jour-là (le ménage, plus le lien) ; le nom est redevenu le bon.
Libellés : « Pas vu » dans la bulle et sur l'en-tête de la fiche. Le SMS nomme
**exactement** le bouton qu'elle cherchera : *« Un menage vous a ete attribue le
[date] a [bien]. Ouvrez votre page et touchez Vu. »* — un message qui dirait
« validez » devant un bouton qui dit « Vu » lui ferait chercher autre chose.

⚠ **Le périmètre s'arrête là.** Ailleurs dans l'app, « valider » garde son autre
sens : l'hôte qui CONSTATE qu'un ménage est fait (`menages.fait_ok`,
« Ménage validé »), et l'écran `validate.*`. Les renommer confondrait deux
gestes qui n'ont rien à voir. Un test le garde, borné aux clés `menages.*`.

**Le mécanisme ne bouge pas** : `vu_le`, `vu_par`, la caducité au changement de
porteuse, les deux relances à 9 h et leurs marqueurs. Seuls l'habillage, la
place du geste et les mots ont changé.

## Les constats de la revue de 6452d75 (14 octobre 2026)

Aucun constat de sécurité : les gardes serveur de `validerMonMenage` ne sont pas
touchées par ce commit, et la caducité par `vu_par` est appliquée **à la
lecture** — le client reçoit déjà `vu_le: null` quand la validation est celle
d'une porteuse précédente. Quatre défauts d'écran, dont un bloquant.

**1. Un échec rendait le bouton MORT, sur la surface principale.** Le
réarmement (`bouton.disabled = false`) vivait **après** le `return` de la
branche « modal ouvert » — or la feuille du jour **est** le modal, et c'est là
que le bouton vit le plus souvent. Elle touchait « Vu », le POST échouait, elle
lisait « Réessayez »… et le bouton ne repartait plus jamais : le seul moyen de
le réarmer était de fermer puis rouvrir la feuille, ce qu'aucun texte ne disait.
L'accusé n'arrivait donc jamais, l'hôte continuait de lire « Pas vu », et les
deux relances de 9 h continuaient de sonner — **sur quelqu'un qui avait fait le
geste**. *Leçon : un `return` anticipé dans une fonction de récupération d'erreur
est à lire deux fois ; c'est le chemin qu'on teste le moins.*

**2. Le libellé restauré était l'état courant, pas le canonique.**
`const avant = bouton.innerHTML` capturait ce que le bouton affichait à cet
instant — qui pouvait déjà être le message du premier échec. Deux échecs
rapprochés laissaient « Réessayez » à demeure, sur un bouton pourtant cliquable
et fonctionnel. `LIBELLE_VU` est désormais défini une seule fois, posé par le
rendu et restauré par `echecVu`, avec un seul minuteur par bouton
(`clearTimeout`) — deux restaurations qui se croisent écrasaient la bonne.

**3. L'aperçu coupait l'ÉTAT, pas seulement le GESTE.** `.apercu .jvu` masquait
aussi la mention inerte « ✓ Vu ». L'hôte ouvrait l'aperçu précisément pour
savoir si elle avait vu le ménage, et la ligne ressemblait à celle d'un ménage
jamais lu : **l'aperçu mentait sur la seule information que ce lot ajoute à
cette page**. Le sélecteur ne porte plus que sur `[data-vu]`. C'est mot pour mot
la leçon déjà gravée treize lignes plus bas dans le même fichier (revue de
`6d007f3`) : *seules les écritures sont coupées, pas la lecture*. La relire
n'aurait coûté que de regarder le voisin immédiat.

**4. On repeignait avant de recharger.** Les trois autres gestes du fichier font
l'inverse. Repeindre sur l'écriture optimiste puis recharger laissait la feuille
peinte sur une vérité que le rechargement venait de jeter : si l'hôte a changé
de porteuse entre le rendu et le clic, le serveur ressert `vu_le: null`, et
l'agenda montrait « Vu » pendant que la feuille ouverte par-dessus montrait
« ✓ Vu ». Deux surfaces, deux réponses pour le même ménage — exactement ce que
la fabrique unique `boutonVu` existe pour empêcher. Et le repeint est
inconditionnel : `rechargerAssignations` sort en silence sur une panne de
lecture, et sans lui le bouton restait « Vu » alors que l'écriture avait abouti.
Garde au passage : `ouvrirJour(null)` quand la fiche est ouverte sans feuille.

## Une seule bulle, deux zones (14 octobre 2026)

Demande de Thierry pendant la recette : *« mets Vu dans la bulle avec le nom du
bien pour simplifier. On le garde à droite. »*

Ce qui change est **l'habillage, pas la structure**. L'enveloppe `.jrangee`
porte désormais le fond, la bordure et l'arrondi ; la ligne du ménage et le
bouton les perdent, et un trait fin les sépare. On lit un seul bloc.

Ce qui **ne change pas** : ce sont toujours deux boutons **frères**. La ligne
est elle-même un `<button>` (elle ouvre la fiche), et un bouton dans un bouton
ferait partir le clic aux deux — c'est la raison qui avait sorti le bouton de
la ligne au départ, et elle tient toujours. Le trait de séparation n'est pas
décoratif : sans lui, « Vu » se lit comme une étiquette et personne ne le
touche.

Détail attrapé au passage : la coloration du jour courant
(`.agenda-jour.auj`) portait sur l'item, donc sur la **moitié gauche** de la
bulle. Elle porte maintenant sur l'enveloppe.

## Les quatre gestes d'assignation reviennent dans la V5 (14 octobre 2026)

Étape 4, premier des deux chantiers qui conditionnent la suppression des anciens
écrans.

**Ce qui manquait.** La page V5 ne savait qu'**assigner** : un clic sur un
prénom, et le ménage changeait de main sur-le-champ. L'ancien planning
(`apps/menages/index.html`) en portait trois autres, que le serveur distingue
depuis toujours (`api/menages.js`, « DEUX GESTES DISTINCTS ») :

- **« Proposer »** — elle confirme, et le ménage **reste chez sa porteuse** tant
  que personne n'a accepté. C'est le **défaut du serveur** (`mode` absent ⇒
  `proposer`), et la raison est écrite dans le code : *engager quelqu'un sans son
  accord doit rester un choix explicite, pas ce qui arrive par défaut*. L'écran
  V5 faisait précisément l'inverse.
- **« Retirer la proposition »** — elle s'efface, le ménage ne bouge pas. Le
  serveur le reconnaît à ceci : on **re-choisit la porteuse actuelle** en mode
  `assigner`. Viser la personne sollicitée transférerait le ménage à celle qui
  n'a jamais répondu.
- **« Personne »** — `provider_id: null`.

**Une seule fabrique pour les deux surfaces** (le menu de la bulle et la fiche
ménage) : `htmlGestesAssignation` rend, `gesteAssignation` poste,
`brancherGestesAssignation` écoute. Deux listes écrites côte à côte finiraient
par offrir des gestes différents sur le même ménage — c'est le défaut que ce lot
a déjà payé deux fois (les cases de jours, puis le bouton « Vu »).

**L'écran annonce ce que le serveur a FAIT**, lu dans sa réponse (`assignee`,
`retiree`), jamais ce qu'on lui a demandé : « proposé » et « assigné » ne se
disent pas pareil, et le message de proposition dit explicitement ce qui **n'a
pas** changé (« le ménage reste chez sa porteuse »).

**Détail CSS qui a coûté une capture** : `.men-choix button` met tous les boutons
du popover en bloc et en pleine largeur. Une classe seule ne pèse pas assez —
les deux gestes tombaient l'un sous l'autre et le prénom disparaissait sous eux.
Les règles passent donc par le parent (`.men-chx__p .men-chx__b`) au lieu de
toucher à la règle d'origine, qui sert encore aux deux boutons du bas.

## L'ancien planning ménage est fermé (14 octobre 2026)

`apps/menages/index.html` devient une redirection vers `/menages`. Il avait
survécu à l'étape 4 parce qu'il portait trois gestes que la V5 ne reprenait
pas ; la fiche V5 les porte depuis `241ee10`.

**Ce qu'il faisait d'autre, la V5 le fait mieux** — et c'est ce qui rend la
fermeture sans regret :

- **la note** partait en **écriture RLS directe** depuis le navigateur
  (`menage_comments.upsert`), sans passer par aucun endpoint. La V5 passe par
  `/api/menages action:'note'`, son writer, qui sait aussi la **transmettre** à
  la prestataire et le dire ;
- **« Marquer fait » n'écrivait que dans le `localStorage`** (`menages-done`).
  Il ne quittait pas la machine : la prestataire ne le voyait pas, un autre
  appareil de l'hôte non plus, et l'hôte croyait pourtant avoir enregistré
  quelque chose. La V5 écrit en base (`action: 'fait'` → `menage_done`).

**Les tests ont été reportés, pas supprimés.** Le garde-fou « les écritures
restent derrière un droit » vise désormais `pages/menages.html`, et il s'énonce
mieux qu'avant : **deux droits distincts**, `menages:write` pour « Valider » et
`prestataires:write` pour les quatre gestes d'assignation — les confondre
donnerait à un délégué le droit de changer de prestataire parce qu'il peut
cocher un ménage fait. Le garde-fou « ne pas lire un élément qu'on vient de
retirer » devient « aucun **écouteur** posé sur un geste non rendu » : c'est le
cas qui casse vraiment une page, et la V5 rend ses gestes dans des gabarits
conditionnels.

`tests/pages-identifiants.test.js` voit sa liste se vider : cet écran était le
**dernier à appeler l'API en `fetch` brut**. Le test garde sa raison d'être pour
le prochain qui y reviendrait, et vérifie au passage que la liste est vide parce
que l'écran a été redirigé — pas parce qu'on l'a perdu de vue.

**Reste `apps/menages/garde.html`** : lecture seule, remplacé à l'écran, mais sa
suppression emporte 16 garde-fous de rendu à transposer un par un.

## Le planning de garde est fermé : seize garde-fous transposés (14 octobre 2026)

`apps/menages/garde.html` devient une redirection. Il était en **lecture seule**
— il n'a jamais rien écrit — et son unique appel est celui que la page V5 fait
déjà. Ce qui le retenait n'était pas une fonction, c'étaient **seize assertions
de rendu** que `tests/garde-endpoint.test.js` tenait sur lui.

**Un repointage automatique ne marchait pas** : mesuré, 16 échecs sur 18. Ces
assertions décrivaient un écran précis (`delaiTexte`, `GRAVITE`, `--case`,
`renderSidebar('menages-garde')`). Chacune a donc été réécrite en visant ce que
la V5 fait **vraiment**, sous d'autres noms :

| ce qui était gardé | où ça vit en V5 |
|---|---|
| délai affiché, en heure de Paris | `menages.tt_expire` + `heureIntl` (`timeZone: 'Europe/Paris'`) |
| offre périmée signalée | `const expiree` dans `shared/menages-a-traiter.js` |
| « non confié » jamais en rouge | `men-nonconfie` + `const trous = gere ? … : new Set()` |
| un refus n'est pas un report | `m.differe && m.status !== 'orphaned'` |
| la case montre le plus grave | `GRAVITE` + `reduce` sur les ménages du jour |
| prénom entier, ellipse en CSS | pas de `initialeDe`, `text-overflow` dans `ui.css` |
| une seule infobulle | `const titres = ms.map(infobulle)` sur la case |
| largeur de case non recopiée | la grille vient de `shared/calendar-core.js` |
| le resize ne ramène pas sur aujourd'hui | `if (estLarge() !== large)` |
| la liste de ce qui ne doit pas se perdre | **clés i18n**, plus des bouts de phrase |

⚠ **Viser les clés i18n, pas les libellés.** L'ancienne liste cherchait
« personne de garde », « jours à régler », « quelqu'un » dans le HTML. La V5 dit
les mêmes choses avec d'autres mots : une formulation retouchée aurait fait
croire qu'une information avait disparu. Le test vérifie maintenant que la clé
existe **et** qu'elle est employée.

**Deux contrats ont changé, et c'est délibéré :**

1. **La remplaçante du jour n'est plus montrée** — perte assumée, signalée dès
   l'inventaire (§E.2). L'**endpoint** continue de la rendre, et le test garde
   ce contrat serveur intact pour le jour où l'écran la reprendra.
2. **6 et 12 mois sont désormais proposés.** L'ancien écran s'interdisait ces
   fenêtres : les règles de disponibilité auront changé avant, et il aurait
   présenté une prévision comme un fait. La V5 les propose parce que ce qu'elle
   montre loin, ce sont les **ménages et les liaisons**, pas une garde calculée.
   La borne serveur (92 jours) est respectée par **découpage en tranches**, pas
   contournée — et le test vérifie que la plus grande tranche passe, pas
   seulement que 93 jours sont refusés.

**Le sous-menu Ménages tombe à deux entrées** : « Ménages » et « Prestataires ».
Le doublon que le renommage du 5 septembre cherchait à lever — deux écrans
appelés « Planning » — se lève tout seul, les deux ayant fusionné dans la V5.

## L'appli prestataire passe à la charte V5 — CSS SEUL (15 octobre 2026)

Demande de Thierry, en une règle : « aucune modification du HTML généré, du JS,
des textes, des clés i18n, des endpoints ni du comportement. Seuls les styles
changent. Si un point exige de toucher au DOM ou au JS, tu ne le fais pas : tu
le listes. » Ce qui suit est donc une refonte **visuelle**, et la preuve en est
mécanique : tout ce qui suit `</style>` dans `apps/menages/public.html` est
**octet pour octet identique** à la version d'avant. La seule addition hors CSS
est le chargement de `shared/theme.css` et de la police.

### Le socle : seize variables, zéro ligne de `public/style.css` touchée

`public.html` charge `public/style.css`, **partagé avec les trois écrans de
l'hôte** (`index`, `garde`, `prestataires`). Le modifier aurait repeint ces
trois écrans par ricochet. Or ce fichier est presque entièrement piloté par
seize variables (`--bg --bg2 --bg3 --text --text2 --text3 --border --border2
--green --green-bg --amber --amber-bg --radius --radius-lg --primary
--primary-bg`), déclarées sur `:root`.

**On les remappe sur les tokens, dans le `:root` local de la page**, qui est
déclaré après : `.btn`, `.topbar`, `.content`, `.modal` suivent sans qu'une
seule de leurs règles soit réécrite. C'est tout le socle de la bascule.

⚠ **`--border` n'est PAS remappé**, et la raison est une règle du langage :
`:root` et `html` sont le MÊME nœud. Écrire `--border: var(--line)` puis
`--border2: var(--border)` aurait rendu la seconde circulaire — les deux
auraient valu `--line`. Le token `--border` de `theme.css` étant exactement la
bordure de carte V5, on le laisse passer tel quel.

Deux tokens ont été ajoutés à `theme.css`, qui reste le seul fichier où un hexa
a le droit d'exister : **`--muted-2`** (texte tertiaire sur fond CLAIR — à ne
pas confondre avec `--on-ink-muted`, qui se lit sur fond sombre et devient
illisible ici) et **`--scrim`** / **`--shadow-sheet`** pour les feuilles du bas.

### Ce que la charte a changé, et pourquoi

| Avant | Après | La raison |
|---|---|---|
| `.btn-primary` en aplat noir | **blanc, bord noir 1,5 px** | Le noir ne dit plus qu'une chose : « c'est celui-ci qui est choisi » (cases du filtre, faces d'un segment). Un bouton d'ACTION ne se peint pas comme un choix actif |
| Hors ligne en rouge | **fond noir, texte blanc** | Hors ligne est un ÉTAT, pas une erreur. Rien n'a échoué : elle est dans un sous-sol, et ses gestes partiront en remontant |
| « À PRENDRE » terre cuite | **pointillé gris, sans couleur** | Ce qui n'est à personne n'a pas à crier plus fort que le travail acquis |
| Note de l'hôte sur fond jaune | **gris très clair** | Le jaune la mettait au rang d'une alerte : c'est une consigne de travail, qu'on lit |
| Segment vert / gris | **la face choisie en noir, les deux** | Deux couleurs pour deux faces du même réglage laissaient croire qu'une des réponses était la bonne |
| Pastilles A/B vertes et ambre | **vertes dans les deux lignes** | La même case disait deux choses selon la ligne où elle tombait, et l'ambre n'a plus droit qu'à deux emplois : « à confirmer » et le compteur des nouveautés |
| Absence = numéro barré | **barré ET hachuré** | Le barré seul demandait de lire un chiffre de 14 px pour savoir si la journée compte |
| Aujourd'hui en liseré | **pastille noire pleine** | Et la règle porte `:not(.vide)` pour une raison de CASCADE : `.a-moi` est déclarée plus bas à spécificité égale et reprenait le fond |
| Avis sur fond teinté | **carte blanche, liseré gauche 4 px** | Le fond mettait tout l'avis en accusation (ou en éloge) ; ce qu'on lit d'abord doit être le texte |

### Deux défauts de mise en page réglés au passage

- **« Ce mois-ci » n'était stylé nulle part** : `.btn-mini` n'existait que sous
  `.dispo-item`, et ce bouton-là tombait au rendu natif du navigateur — un
  rectangle système au milieu d'un écran dessiné.
- **Les sept pastilles de « Mes jours » ne tenaient pas sur une ligne** à
  390 px (308 px nécessaires, 286 disponibles) : la semaine se repliait en
  4 + 3. L'étiquette « Semaine A » passe au-dessus, et **les vingt-deux pixels
  manquants se prennent sur les marges de la feuille, jamais sur la cible
  tactile** — 44 px sous le pouce reste la règle qui ne se négocie pas.

### ⚠ CE QUE LES TESTS FIGENT, ET QUI A DONC SURVÉCU

`tests/pwa-mes-jours-dom.test.js` lit la feuille de style **mot pour mot** —
c'est voulu : « un test de structure ne voit pas un bouton qui ressemble à du
texte mort ». Quatre assertions portent sur des NOMS de variables ou des
valeurs littérales, et la refonte a dû s'y plier :

1. `.jmarque.fait` doit contenir `var(--green)` — gardé (le vert de « fait »
   est de toute façon celui que la charte autorise) ;
2. `.dispo-bulle` doit contenir `background: var(--bg2)` et
   `border: 1px solid var(--border2)` — gardés, remappés, rendu identique ;
3. `.agenda-item` doit contenir `min-height: 44px` — gardé : **les 52 px de la
   charte viennent du padding**, et le plancher reste la cible du pouce le jour
   où le texte manquerait ;
4. la liste des fonds de case doit valoir EXACTEMENT
   `['a-moi -> var(--green-bg)']` — donc **le jour qui porte un ménage reste
   vert**, là où la charte l'aurait voulu gris. Le passer au gris demandait de
   toucher un test, c'est-à-dire de sortir du périmètre « CSS seul » : c'est un
   point remonté à Thierry, pas une décision prise au passage.

Les deux nouveaux fonds (pastille noire d'aujourd'hui, hachures d'absence)
échappent à cette égalité stricte parce que leurs sélecteurs portent un
`:not(…)` : la regexp du test s'arrête au premier caractère qui n'est ni une
lettre, ni un point, ni un tiret. Ce n'est pas une ruse — c'est la même limite
qui lui évite d'attraper `.dispo-case.manuel::before`, et le test le dit.

### Les dix constats de la revue, et ce qu'ils ont appris

Aucun de sécurité ; tous intégrés dans le commit suivant. Trois méritent d'être
retenus au-delà de ce lot.

**1. Une pastille noire ne suffit pas : tout ce qui se dessine dessus doit
s'inverser avec elle.** `.dispo-case.auj` posait bien le fond noir et inversait
le compteur — mais pas le NUMÉRO. La règle qui le colore
(`.a-moi:not(.off):not(.conge):not(.passe) .dispo-num`) pèse (0,5,0), chaque
`:not()` comptant sa classe, contre (0,4,0) pour celle d'aujourd'hui, et elle
est déclarée après : **un jour où elle a un ménage aujourd'hui — le cas le plus
fréquent de l'écran — perdait sa date, #222222 sur #222222.** Même famille pour
le contour de sélection de l'appui long et le pointillé du congé, tous deux
noirs sur noir.

**2. Une PWA hors ligne ne peut pas dépendre d'une feuille qu'elle ne précache
pas.** Le remappage fait de `theme.css` une dépendance DURE : il pointe les
seize variables de `public/style.css` SUR ses tokens, donc sans lui les valeurs
de repli de l'ancienne feuille sont détruites elles aussi — l'écran n'est pas
dépouillé, il est inutilisable. Pire, le service worker repliait **toute**
requête ratée sur `public.html` : le navigateur recevait du `text/html` pour une
feuille de style. Le repli ne vaut désormais que pour une NAVIGATION
(`req.mode === 'navigate'`) ; une sous-ressource qui manque échoue comme elle
échouerait sans service worker. Et les deux feuilles sont entrées dans
`OFFLINE_URLS`. ⚠ **Corollaire** : une refonte visuelle de cette page oblige à
bumper `CACHE_VERSION`, sans quoi elle n'atteint jamais une PWA installée — les
navigations portent toujours un jeton, donc le handler `fetch` ne les remet
jamais en cache.

**3. Un remappage peut retourner un token contre lui-même.** `--amber:
var(--amber-text)` faisait lire `var(--amber)` à #B87500, un brun sombre, là où
la charte veut l'ambre franc : le compteur des nouveautés sortait comme une
alerte. La leçon est générale — **avant de remapper un nom, chercher qui le
lit** : si une règle attend la valeur D'ORIGINE du token, le remappage la
trahit en silence.

Les autres : la cible tactile des pastilles tombée à 40 px (une `margin` est
hors de la zone de frappe, un `padding` dedans — d'où `background-clip:
content-box`) ; le contraste de la voie ambre à 3,45:1, sous le seuil AA, en
9 px gras (passé à `--warn`, 5,1:1) ; un `@media (max-width: 440px)` écrasé par
le `@media (max-width: 900px)` déclaré plus bas, qui matche aussi à 390 px ; et
un commentaire qui invoquait une « référence circulaire » qui n'en était pas —
dans un dépôt où un document a déjà affirmé le contraire du code, **un
commentaire faux à côté d'une règle juste est de la dette**.

Restent hors périmètre, à trancher par Thierry : `<meta name="theme-color">` et
`background_color`/`theme_color` de `api/manifest.js` sont encore TERRACOTTA —
la PWA installée ouvre sur un écran de démarrage terre cuite avant d'afficher
une page noir et blanc.

### La modernisation du 16 octobre 2026 (toujours CSS seul)

Demande de Thierry après la recette en preview : « optimise l'UI pour
moderniser l'app, garde les couleurs du calendrier ». Le calendrier n'a donc
pas été touché — aucune règle `.dispo-case*`, `.dispo-compte`, `.dispo-bulle`
ni `.dispo-sem`. Quatre gestes ailleurs :

1. **Son prénom passe devant, le nom de l'application derrière.** Le DOM met
   « Planning ménages » en titre et « Régina » en sous-titre : c'est l'ordre
   d'un logiciel, pas celui d'une personne qui ouvre SA page. `column-reverse`
   les échange **à l'œil seulement** — l'ordre de lecture d'un lecteur d'écran
   ne bouge pas, et il reste juste. ⚠ Le `@media (max-width: 900px)` en fin de
   feuille écrasait l'échange (déclaré plus tard, à spécificité égale) : il ne
   porte plus que les tailles, dans le bon sens.
2. **Le filtre de biens passe en pilules.** Trois logements prenaient trois
   lignes de 52 px — un sixième de l'écran — pour un réglage touché une fois
   par mois. ⚠ **La case à cocher reste visible**, et c'est un garde-fou :
   peindre la pilule en noir à l'état coché demanderait `:has()`, inconnu des
   navigateurs d'avant 2022, et l'état du filtre deviendrait invisible sur un
   téléphone ancien.
3. **Le fil des nouveautés ne prend plus l'écran entier** : il défile dans sa
   propre boîte au-delà de ~2,5 annonces (`max-height: 38vh`), avec
   `overscroll-behavior: contain` — sans quoi arriver au bas de la liste fait
   repartir la PAGE derrière.
4. **Deux rangs de surfaces, et c'est toute la hiérarchie de la page.** Le fil
   et le filtre sont des OUTILS : ils passent sur le gris de fond, sans
   bordure. Le calendrier et la liste des trente jours sont le TRAVAIL : ils
   gardent la carte blanche.

Au passage, le titre du mois prend sa propre ligne : « Octobre – Novembre
2026 » demande 190 px, et il en restait 104 entre deux ronds de 44 et la
pilule « Ce mois-ci » — il se cassait sur trois lignes en poussant le
calendrier vers le bas.

### ⚠ LE VERT DES JOURS COCHÉS DEVIENT UN BLEU DU CALENDRIER DES MÉNAGES

Décision de Thierry, même jour : « utilise plutôt une des couleurs du
calendrier général de ménage au lieu du vert ». Le vert de cette page a un sens
précis et il est **pris** — « fait », « ✓ Vu », un avis qui salue la propreté.
L'employer aussi pour « je travaille ce jour-là » lui faisait dire deux choses.

Les pastilles de « Mes jours » prennent donc `--presta-5`, l'un des huit
pastels dont le calendrier de l'hôte peint ses barres de garde
(`shared/presta-couleur.js`) : les deux écrans parlent du même planning, ils
peuvent se partager une palette. ⚠ **Un pastel ne porte pas seul une
sélection** sur un fond déjà très clair : le bord encre la tient, et le chiffre
reste en `--ink` (13:1), là où du blanc sur pastel serait illisible.

Le vert reste exactement là où la charte le veut : `✓ Vu`, « FAIT », le pouce
des avis, et le fond du jour qui porte un ménage — ce dernier étant de toute
façon figé par `tests/pwa-mes-jours-dom.test.js`.

### La recette du 16 octobre : le vert revient, et les biens prennent un visage

Quatre retours de Thierry sur la preview, et le premier revient sur la charte.

**1. « Le jour sous fond noir, ça ne va pas — garde le vert en plus foncé. »**
La pastille noire d'aujourd'hui faisait du jour courant la tache la plus sombre
d'une grille par ailleurs claire : elle criait plus fort que le travail. Elle
passe en `--ok`, le vert foncé — **même famille que le vert pâle du jour qui
porte un ménage, deux intensités, et l'écart dit lequel est aujourd'hui.**

**2. « Planning ménages, sans le balai. »** L'emoji quitte le titre. C'est du
HTML, donc hors du périmètre « CSS seul » des deux commits précédents : il a
été demandé nommément.

**3 et 4. La vignette du bien, dans le fil ET dans la liste des trente jours.**
Le balai du fil disait le TYPE d'événement — ce que le titre de la ligne écrit
déjà en toutes lettres — pendant que le logement, lui, ne se lisait qu'en petit
dessous. La photo du bien identifie le lieu d'un coup d'œil.

Ce qu'il a fallu ajouter pour cela :

- **Côté serveur**, `api/menages-public.js` sert désormais `biens: [{id, nom,
  photo}]` — une liste blanche de trois champs, **servie une fois** plutôt que
  recopiée dans chaque réservation, et déjà filtrée par `allowedIds` : aucun
  bien hors de son périmètre ne peut sortir par là. La photo est l'URL publique
  que `api/garde.js` sert déjà à l'hôte ; la prestataire voit ce logement en y
  entrant.
- **Côté écran**, **une seule fabrique** (`vignetteBien`) pour les deux
  surfaces — même règle que `boutonVu` et `marquesDuMenage` : deux surfaces qui
  dessineraient chacune leur miniature finiraient par montrer la photo d'un
  côté et les initiales de l'autre pour le même logement.
- ⚠ **Sans photo, les initiales du bien, jamais une maison générique** — elle
  ne distinguerait aucun logement d'un autre. C'est la règle déjà écrite dans
  le calendrier de l'hôte, reprise ici.
- ⚠ **Un événement sans `property_id` garde son emoji** : le writer a produit
  des lignes `note` sans ce champ, et une vignette vide vaudrait moins qu'un
  pictogramme.
- ⚠ La vignette est **décorative** (`alt=""`) : le nom du bien est écrit juste
  à côté, l'annoncer deux fois ferait lire « La bulle La bulle ».

## « Vu » entre dans le fil d'actualités (16 octobre 2026)

Demande de Thierry, captures d'écran de la production à l'appui : « dans le cas
de Régina (attribution d'office), le bouton Vu face au ménage programmé **et
face au nouveau ménage**. Quand elle clique sur Vu sur le nouveau ménage, il
s'enlève de la liste, et il est marqué vu dans la liste des ménages. »

**Pourquoi c'est juste.** Le fil est l'endroit où elle APPREND le ménage. Lui
demander de le retrouver trois cartes plus bas, dans la liste des trente jours,
pour en accuser réception, est un détour qu'on lui impose pour rien — et c'est
le détour qui fait qu'un accusé n'arrive jamais, donc que les deux relances de
9 h continuent de sonner.

**La troisième surface, et toujours une seule fabrique.** `boutonVu` est
appelée par la feuille du jour, la liste des trente jours et maintenant le fil.
`tests/menages-v5.test.js` compte ces appels : le chiffre est passé de 2 à 3,
et le commentaire dit ce qu'il garde — **non pas le nombre de surfaces, qui
grandira encore, mais le fait qu'aucune ne dessine son propre bouton**. Le jour
où ce compte monte sans que `boutonVu` soit appelée, deux surfaces se mettront
à dire deux choses du même ménage.

**L'annonce s'éteint quand le ménage est vu.** `annonceEteinte` : une annonce
de type `new` dont le ménage porte `vu_le` ne s'affiche plus. Elle a fait son
travail ; la répéter en gris pendant trois jours pousse vers le bas ce qui
vient vraiment d'arriver.
- ⚠ **Seulement `new`** : un ménage MODIFIÉ ou ANNULÉ garde son annonce même
  s'il a été vu, parce que ce qu'elle annonce n'est pas l'attribution mais le
  changement — et `vu_le`, lui, ne se repose pas.
- ⚠ **Côté écran seulement**, comme la péremption de 72 h : la ligne reste en
  base, c'est la trace, et l'hôte la consulte.
- ⚠ **On valide d'abord, on acquitte ensuite**, et seulement si la validation a
  abouti : acquitter avant ferait disparaître l'annonce d'un ménage que l'hôte
  continue de croire non lu — elle aurait perdu la trace du geste ET le geste.

**Une proposition n'en reçoit pas**, et c'est la garde serveur qui le dit
(`validerMonMenage` écrit sur `provider_id = elle`) : une offre se confirme en
l'acceptant, ce qui pose `vu_le` au même instant. Laisser valider une offre lui
ferait croire qu'elle a répondu — et le ménage expirerait chez quelqu'un
d'autre. La fabrique unique porte déjà cette règle (`estPasVu` exige
`role === 'porteur'`) : le fil l'hérite sans rien réécrire.

**Le bouton porte ici sa propre forme** (bord encre, pilule), contrairement aux
deux autres surfaces où il vit DANS la bulle de la ligne : une annonce n'est
pas un bouton, et sans bord « Vu » s'y lirait comme une étiquette de plus.

### Les cinq constats de la revue, et les deux leçons qui restent

**1. Un filtre doit lire la MÊME règle que la fabrique.** `annonceEteinte`
testait `assign.vu_le` sans exiger `role === 'porteur'`, là où `estPasVu` et
`dejaVu` l'exigent. Or le serveur sert `vu_le` **de la porteuse courante**, pas
de celle qui regarde : sur un ménage dont elle n'a qu'une PROPOSITION, ce champ
porte la date de quelqu'un d'autre. Marie porte le ménage et clique « Vu » ;
l'hôte le propose ensuite à Régina ; l'annonce disparaissait du fil de Régina,
qui n'avait rien vu et à qui il restait une offre à répondre — dans le seul
endroit où elle l'apprend. Le bouton, lui, était bien refusé : **c'est le
filtre qui avait sa propre idée de l'état de l'écran**, exactement le défaut
que la fabrique unique existe pour empêcher.

**2. Un geste qui échoue ne doit pas être acquitté — ni repeint dans la même
tâche.** Le fil appelait `direVu` puis acquittait l'annonce sans attendre de
verdict : `direVu` ne rendait rien. Hors ligne, en 503, en 404, `echecVu`
écrivait « Hors ligne » dans le bouton, puis le `renderNews` suivant remplaçait
`innerHTML` **dans la même tâche** — le nœud était détaché, le message jamais
peint, et le minuteur de réarmement sortait sur `isConnected === false`. Elle
tapait « Vu » dans le métro, rien ne bougeait, l'annonce passait en gris, et
rien n'était parti. `direVu` rend désormais un booléen et **acquitte
elle-même**, seulement en cas de succès.

Les trois autres : l'extinction n'atteignait pas le fil quand le geste venait
d'une autre surface (`routeRender` ne repeint que le calendrier — et l'annonce
restait `read = false` en base pour toujours, donc sans trace pour l'hôte) ; un
ménage introuvable sortait en clic mort, sans repeint ; et `opacity` sur une
carte lue affadissait le bouton qu'on vient d'y mettre pour qu'il soit touché.

### ⚠ L'APERÇU MONTRE LE BOUTON, IL NE LE LAISSE PLUS DISPARAÎTRE (16 oct. 2026)

Vécu en recette, et c'est la leçon du jour. Thierry ouvre la page de Régina
depuis sa fiche — donc en `?apercu=1` — et signale que **le bouton « Vu »
manque**. Il ne manquait pas : l'aperçu le MASQUAIT (`display: none`), avec
« ✓ Tout marquer lu ». Reproduit au banc à l'identique.

**Un aperçu qui retire des éléments ne montre plus « ce qu'elle voit », qui est
sa seule raison d'être.** L'hôte en tire une conclusion fausse sur l'écran de
sa prestataire — ici, que le bouton n'existe pas chez elle. C'est la même
famille de faute que celle corrigée à la revue de `6452d75` : `.jvu` tout court
masquait aussi la mention inerte « ✓ Vu », et l'hôte, venu savoir si elle avait
vu le ménage, voyait une ligne de ménage jamais lu.

Les deux boutons sont donc **affichés et inertes** (`pointer-events: none`,
opacité réduite). Le geste reste coupé deux fois : ici pour ne pas offrir un
bouton dont on sait qu'il échouera, et par le `fetch` patché, **qui est le vrai
garde**. Dire « vu » depuis l'écran de l'hôte éteindrait l'alerte et les deux
relances de 9 h sur quelqu'un qui n'a rien lu.

Ce qui reste MASQUÉ en aperçu, et pourquoi : « Je prends ce ménage », « Je ne
peux plus le faire », « J'accepte », « Je ne peux pas », « Marquer fait », le
segment de disponibilité et l'engrenage. Ceux-là n'informent pas l'hôte sur
l'état de son écran à elle — ce sont des gestes qui n'ont de sens que pour
celle qui les porte. **La ligne de partage est là** : un accusé de lecture dit
où elle en est, une action dit ce qu'elle peut faire.

### Le dessin du bouton « Vu » (16 octobre 2026)

Recette de Thierry : « l'œil avec Vu n'est pas très joli », et « peut-être
enlever Vu quand c'est cliqué ». Deux remarques, deux règles de dessin.

**Un œil demande trois traits ; un cercle en demande un.** Paupière, iris,
pupille : à 15 px, les trois se referment en pâté. Le cercle vide se lit à
toutes les tailles — et surtout **il dit ce qu'il attend**. C'est le
vocabulaire universel de l'accusé de réception, celui des cases à cocher et des
messageries : on n'a pas besoin d'apprendre qu'un rond vide se coche.

**Une fois le geste fait, le mot n'apprend plus rien.** « Vu » nommait un
GESTE ; il n'y a plus de geste. La pastille verte cochée dit l'état à elle
seule, et la ligne s'allège d'autant — c'est visible sur une liste de trente
jours, où le même mot se répétait autant de fois qu'il y a de ménages.
⚠ **Le mot ne disparaît pas pour autant** : il reste dans `title` et
`aria-label`. Un état qui ne se lit qu'à l'œil n'existe pas pour qui utilise un
lecteur d'écran.

Les trois surfaces suivent, puisqu'elles passent toutes par `boutonVu`.

## ⚠ SA PAGE NE DIT PLUS JAMAIS « EMPLOYEUR » (16 octobre 2026)

Décision de Thierry, et elle tranche un arbitrage resté ouvert depuis le
14 octobre — je l'avais laissé de côté en gardant « employeur » par cohérence
interne, ce qui revenait à propager le mauvais mot partout.

**Une prestataire de ménage est INDÉPENDANTE** : elle facture, elle n'est pas
salariée. « Votre employeur » lui donnait un lien de subordination qui n'existe
pas — et, accessoirement, faisait décrire à HôteSmart une relation de travail
qui n'est pas la sienne. Le mot est « votre hôte », partout.

Vingt-neuf occurrences dans `apps/menages/public.html`, onze dans
`api/menages-public.js`, et vingt-cinq dans les tests qui figeaient les phrases.

⚠ **Les commentaires sont purgés aussi, et c'est voulu** : un mot qui reste
dans le code revient dans l'écran. La prochaine phrase écrite sous un
commentaire qui dit « employeur » dira « employeur ».

⚠ **Le serveur de sa page est couvert par le même test.** `api/menages-public.js`
renvoie des phrases que la PWA affiche TELLES QUELLES — « on affiche la phrase
du serveur plutôt que d'en inventer une qui dirait moins ». Purger l'écran sans
purger l'endpoint aurait laissé le mot revenir par la porte de derrière, au
premier refus.

⚠ **ET TOUT CE QUI LUI PARLE QUAND ELLE N'EST PAS DEVANT L'ÉCRAN** (complément
de Thierry, même jour). Un SMS de relance qui dirait « votre employeur »
annulerait tout le travail fait sur la page : **elle lit le message AVANT
d'ouvrir l'application**, et c'est lui qui donne le ton. Les onze fichiers
gardés par `tests/menages-v5.test.js` :

| Ce qu'elle voit | Ce qu'elle reçoit |
|---|---|
| `apps/menages/public.html` | `lib/cleaning/notifier-prestataire.js` — assignation, proposition, « Vu » attendu |
| `api/menages-public.js` | `lib/cleaning/relance-validation.js` — les deux relances de 9 h |
| `shared/i18n/fr.json` | `lib/cleaning/changement-regles.js` — les mots d'un changement de jours |
| `shared/i18n/en.json` | `lib/cleaning/apres-changement-regles.js` — l'annonce et la reprise |
| `shared/i18n/es.json` | `lib/cleaning/sync-menages.js` — le writer de son fil |
| | `api/menages.js` — la note de l'hôte et son événement |

Aucun des six émetteurs ne disait « employeur » au moment du balayage : le test
les garde désormais **fermés**, et c'est là tout son intérêt — un mot ne revient
jamais là où on l'a enlevé, il revient là où personne ne regardait.

Le test vérifie en plus que « votre hôte » est bien présent dans la page : sans
cette seconde moitié, tout supprimer ferait passer le test.

### Un seul nom pour la consigne : « Note de votre hôte »

Elle s'appelait « Note de l'employeur » dans le fil, « Note de l'hôte » dans la
fiche et « Consigne de votre hôte » sur la marque 📝 — **trois noms pour la même
chose**, sur le même écran. C'est « Note de votre hôte », aux trois endroits.

### Le plafond se dit, en trois langues

Les deux messages de refus passent par `shared/i18n` (580 clés) :
`menages.equipe.config.trop_de_regles` pour la fiche, qui reçoit un `code` et
un `max` plutôt qu'une phrase — l'écran est traduit, lui envoyer du français en
dur le rendrait bilingue au premier refus — et
`trop_de_regles_presta` pour sa page.

⚠ **Sa page, elle, n'a pas encore de moteur i18n** (point D13 de l'inventaire :
tout y est en français en dur, des deux côtés). Elle affiche donc la phrase du
serveur ; la clé existe en trois langues pour le jour où ce moteur arrivera,
et le serveur envoie `code: 'trop_de_regles'` à côté de la phrase pour que ce
jour-là rien n'ait à être réécrit.

### Les captures

`docs/specs/pwa-v5/captures/` (avant), `captures-v5/` (après) et
`avant-apres/` (les treize paires côte à côte), toutes en 390 × 844.


## Étape 2 : ses jours habituels se cochent depuis la fiche (16 octobre 2026)

Le dernier des cinq gestes qui n'existaient que dans l'ancien écran, avec la
création. La fiche AFFICHAIT la récurrence et renvoyait l'hôte ailleurs pour la
changer — or c'est le réglage qu'on touche le plus souvent : une prestataire
qui change de jours, c'est tous les mois.

**Ce que la carte porte** : les sept cases (ou deux lignes A/B en quinzaine),
le bouton « Une semaine sur deux… » / « Revenir à toutes les semaines », la
phrase d'ancrage avec ses dates et son numéro de semaine ISO, et le lien
d'inversion. Captures : `docs/specs/pwa-v5/fiche/`.

**Un seul appel, et c'est la transaction** (`reglerJours`). L'ancien écran
enchaînait un `retirerRegle` par règle puis un `poserRegle` par ligne.

⚠ **ON NE MONTRE JAMAIS « AUCUNE CASE COCHÉE »** (précision n° 2 de Thierry).
Une récurrence VIDE ne veut pas dire « elle ne travaille jamais » : elle veut
dire **disponible tous les jours** (étage 4 de la précédence). Sept cases vides
disaient donc l'inverse de la vérité — c'est le piège que l'ancien écran
expliquait par un avertissement. On montre les sept cases **cochées, en gris**,
avec « Tous les jours (par défaut) » : le piège disparaît au lieu d'être
commenté. L'avertissement ne reste que pour le GESTE — au moment où l'hôte
décoche la dernière case — et il dit la vérité : tout décocher la rend
disponible tous les jours, pas introuvable.

⚠ **ON N'ÉCRIT JAMAIS SUR UNE RÈGLE QU'ON NE SAIT PAS RELIRE.** Remplacer
efface : une récurrence que cet écran n'affiche pas serait perdue sans que
personne ne sache ce qu'elle portait. Le geste est alors fermé, et l'écran le
dit.

⚠ **L'INVERSION ÉCHANGE LE CONTENU DES DEUX LIGNES**, elle ne déplace pas
l'ancre. Déplacer l'ancre donnerait le même résultat — mais l'écran afficherait
« semaine A » sur ce qui était B, et l'hôte ne pourrait plus vérifier ce qu'il
vient de faire.

### ⚠ DEUX DÉFAUTS ANTÉRIEURS, QUE SEUL LE BANC A MONTRÉS

Tous deux invisibles à la lecture du code, et visibles en une capture.

**1. `cadence` est un NOMBRE, pas la chaîne `'quinzaine'`.** `lireRrule` rend
l'INTERVAL de la RRULE (1, 2, …) ; la fiche le comparait à `'quinzaine'`. La
comparaison était toujours fausse : **l'alternance A/B ne s'est jamais affichée
dans cette fiche depuis qu'elle existe.** Et le banc lui-même servait
`cadence: 'quinzaine'` — c'est ainsi que le défaut a survécu : **le stub
confirmait le code**. Un banc qui ne dit pas la vérité du serveur ne prouve
rien ; il a été corrigé en même temps.

**2. `semaineAncree` comptait les semaines depuis l'epoch — un JEUDI.**
**Mesuré en production le 16 octobre 2026** (`scripts/diagnostic-parite-semaines.js`,
lecture seule) : **3 règles actives, 0 illisible, 2 de cadence ≥ 2 — et les
DEUX étaient affichées sur la mauvaise ligne.** Leurs ancres tombent toutes
deux un **lundi** (28 septembre et 5 octobre), c'est-à-dire exactement le cas
où le découpage epoch se trompe : 100 % des règles d'alternance du parc.
Les deux ont été posées par la prestataire depuis sa page — qui, elle,
affichait juste.

⚠ **Rien à corriger en base.** Le moteur n'a jamais lu ce calcul (mesure
rejouée : 14 décisions, 7 jours × 2 règles), sa page non plus, l'ancien écran
non plus. Seule la fiche V5 mentait, et elle était en lecture seule jusqu'au
16 octobre : aucune écriture n'a pu en découler. Ce qui a été faussé est ce que
l'hôte **croyait** — il lisait les jours de la semaine B sur la ligne A, et
inversement.

`Date.parse(iso) / 604800000` découpe le temps en tranches de sept jours à
partir du 1er janvier 1970. Deux dates de la même semaine civile tombaient donc
dans deux tranches différentes dès que l'une était un lundi, un mardi ou un
mercredi : une ancre posée en début de semaine faisait afficher la ligne A sur
les jours de B. L'hôte lisait « semaine A » sur ce qui est B, cochait en
conséquence, et **déplaçait la venue de sa prestataire d'une semaine**. On
ramène chaque date à SON lundi avant de compter — la règle que sa page
applique déjà.


## Étape 2, 3e volet : sa page dit qui a réglé ses jours (17 octobre 2026)

Précision n° 4 de Thierry, et le dernier trou du lot. Ses **absences** disaient
déjà leur source — « Absence posée par votre hôte » — mais pas ses **jours
habituels** : son hôte pouvait changer les jours où elle est candidate sans
qu'aucun écran ne le lui dise. Elle ouvrait sa page, voyait d'autres cases
cochées, et n'avait aucun moyen de savoir si elle s'était trompée elle-même.

`api/menages-public.js` lit et sert désormais `source` sur les règles — les
deux moitiés, sinon le champ sort toujours à `undefined` et la mention ne
s'affiche jamais. Défaut `'hote'`, comme la fiche : le seul writer d'avant le
15 septembre 2026 était l'hôte, et une valeur absente ne doit pas se lire
« elle ».

Sa carte « Mes jours de travail » ajoute alors **« Réglés par votre hôte »** ou
**« Réglés par vous »** — la même forme que ses congés, qui disent « — posé par
votre hôte » en trois mots.
- ⚠ **Aussi court que sur ses absences** (recette du 17 octobre). La première
  version ajoutait « Vous pouvez les changer ; prévenez-le » : le droit de
  changer se voit à ce que les cases SE COCHENT, et l'écrire en toutes lettres
  revenait à commenter l'écran plutôt qu'à dire ce qu'il montre.
- ⚠ **DEUX ÉTATS, PAS UN SEUL.** « Réglés par vous » compte autant que l'autre :
  sans lui, l'absence de mention voudrait dire deux choses — « c'est vous » ou
  « on ne sait pas » — et elle ne pourrait pas distinguer ses propres jours
  d'un réglage qu'elle n'a pas fait.
- ⚠ **Seulement si elle peut encore y toucher.** Quand elle ne règle rien,
  l'aide dit déjà « Réglé par votre hôte — pour le changer, dites-le lui » :
  deux fois la même phrase sur le même écran.
- ⚠ **Une seule règle de lui suffit à dire « votre hôte ».** C'est le FAIT qui
  compte — il y a là-dedans quelque chose qu'elle n'a pas décidé — et un
  décompte (« 1 de vos 3 règles ») ne l'aiderait en rien.

### La recette comparative

`docs/specs/pwa-v5/fiche/03-fiche-et-page-cote-a-cote.png` : la fiche de l'hôte
et sa page, avec **les deux vraies règles de production**. Les deux écrans
disent enfin la même chose — ligne A = M · V · S · D, ligne B = V · S · D.
Jusqu'au 16 octobre, la fiche les affichait inversées.

## Les sept constats de la revue de l'étape 2 (18 octobre 2026)

La revue de `70f805d` n'a trouvé **aucun défaut de sécurité** : le cloisonnement
des deux endpoints, le plafond unique, l'absence de repli silencieux quand la
fonction Postgres manque et la migration elle-même sont ressortis conformes.
Elle a trouvé **sept défauts fonctionnels**, dont trois qui vivent dans ce que
le DOM devient APRÈS un clic — c'est-à-dire là où aucun des tests de l'étape 2
ne regardait.

### ⚠ LE PLUS GRAVE : UNE SEMAINE SUR DEUX, LES LIGNES A ET B PARTAIENT ÉCHANGÉES

`ancreConfig()` rendait l'ancre de la **première** règle de quinzaine trouvée,
sans regarder sa parité. Or les deux règles d'un réglage en quinzaine sont
posées dans le même geste : rien ne dit laquelle la base rend en premier. Une
fois sur deux, c'était celle de la ligne **B**. L'écriture envoyait alors les
jours de A ancrés sur la semaine de B, et réciproquement : **ses venues se
décalaient de sept jours, sans cause visible à l'écran**.

L'affichage, lui, n'a jamais menti sur ce point — `semaineAncree` compare chaque
règle à AUJOURD'HUI, et la phrase d'ancrage nomme la semaine A par les dates de
la semaine en cours. C'est l'ÉCRITURE qui contredisait l'affichage.

Le correctif tient en une ligne : **le lot A est la semaine en cours**, donc son
ancre est le lundi de cette semaine. Le rythme n'est pas déplacé pour autant —
les jours de la ligne A sont, par construction, ceux qui tombent cette semaine.
Le commentaire « on garde l'ancrage existant » décrivait une prudence juste
(déplacer une ancre inverse un rythme) appliquée au mauvais endroit : ici,
« garder l'ancrage » et « reprendre la parité d'aujourd'hui » sont la même chose.

⚠ **Sa page portait la même ligne, et elle était juste par accident** :
`lotsASoumettre` lisait `a.ancre`, que `fusion()` ne pose jamais — la valeur
retombait donc toujours sur le lundi courant. On l'a écrit explicitement, pour
que la prochaine version de `fusion` ne réintroduise pas le défaut en ajoutant
une `ancre`.

### Une règle HEBDOMADAIRE appartient aux DEUX semaines

En mode quinzaine, la fiche rangeait toute règle de cadence 1 dans la seule
ligne A. La ligne B n'en montrait rien, et le clic suivant réécrivait les deux
lots en quinzaine : **ces jours-là disparaissaient une semaine sur deux**. Sa
page garde déjà explicitement ce cas (`lotsPwa`) ; la fiche, non. Le cas est
atteignable depuis des données anciennes et depuis l'action `poserRegle`,
toujours vivante.

⚠ **Avant ce lot, la branche était morte** : `cadence` était comparé à la chaîne
`'quinzaine'`, qui ne vaut jamais un nombre. Corriger la comparaison a donc
réveillé un code jamais exécuté — c'est le prix normal d'un défaut d'affichage
qu'on répare, et la raison pour laquelle on le relit en entier plutôt que de
corriger la seule ligne fautive.

### Cocher trois jours d'affilée est l'usage NORMAL, et il perdait deux gestes

`gesteConfig` commence par `if (cfg.occupe) return` : la seconde case cochée
pendant que la première vole sortait **en silence** — pas de message, pas de
réessai. Pire, le repeint du verrou relisait `cfg.dispo`, qui porte encore
l'état d'AVANT : le premier jour **se décochait sous le doigt**.

Deux pièces, toutes deux empruntées à sa page :
- **un modèle optimiste**, en un seul endroit (`reglesCourantesConfig`), qui
  reproduit ce que le serveur fait — il remplace TOUTES les règles actives par
  les lots reçus — et rien d'autre ;
- **une file d'attente d'un seul lot**, drainée dans le `finally` de
  `gesteConfig`. Un seul lot suffit, et c'est un choix : le lot vient du DOM,
  qui porte déjà tout ce qui est coché à cet instant. Le drain vit dans
  `gesteConfig` et pas dans `ecrireRegles`, parce que le verrou peut avoir été
  pris par **n'importe quel** autre geste de la fiche.

⚠ **La garde des règles illisibles, elle, continue de lire `cfg.dispo`** : c'est
une garde sur ce que la BASE porte. La faire lire le modèle optimiste — qui ne
contient que des règles qu'on sait relire — l'aurait fait sauter au second clic.

### L'hôte aussi doit rendre au moteur les propositions des jours retirés

`apresChangementDeRegles` n'existait que pour la PWA : quand la prestataire se
retirait du samedi, les ménages **proposés** le samedi lui étaient repris.
Depuis l'étape 2, l'hôte remplace les mêmes jours depuis la fiche — et c'est
devenu le chemin le plus fréquent. Il retirait le samedi pendant qu'une
proposition du samedi suivant restait chez quelqu'un dont il venait de dire
qu'elle ne vient plus ce jour-là.

Deux options nouvelles sur le module, et chacune dit son sens :
- **`annoncer`** — la REPRISE vaut dans les deux sens, l'ANNONCE non. Dire à
  l'hôte « elle ne travaille plus le samedi » juste après qu'il l'a décidé
  lui-même est faux, et c'est un message de plus qu'on apprend à ne pas lire.
- **`raison`** — ce qui s'écrit sur le ménage rendu au moteur nomme le bon
  auteur : « ce jour a été retiré de ses jours habituels depuis sa fiche ».

⚠ **Ce qui manque encore, et qui est une décision produit, pas un oubli** : rien
ne prévient la PRESTATAIRE que son hôte a changé ses jours habituels. Le canal
existe (`notifier-prestataire.js`), le message n'existe pas. À trancher.

### Trois constats mineurs, et celui qui se répète

- **La case restait cochée après un refus** (règle illisible) : le navigateur
  avait déjà coché, et on sortait sans repeindre. L'écran montrait un jour
  enregistré qui n'était parti nulle part, jusqu'au prochain chargement.
- **Le script de diagnostic lisait sans borne** : PostgREST tronque à 1000
  lignes **sans lever**. Une MESURE qui ne sait pas si elle a tout lu ne mesure
  rien — c'est la troncature muette déjà payée sur `bookings_snapshot`, pour la
  troisième fois dans ce dépôt. Le script pagine désormais, avec un ordre stable.
- **Un commentaire disait l'inverse du code** : `api/menages-public.js` décrivait
  encore « insérer PUIS désactiver — l'ordre est la garde », alors que la
  fonction Postgres désactive puis insère dans une transaction. Le commentaire
  avait survécu au changement qu'il décrivait, et il argumentait contre lui.

### Ce que cette revue a appris sur les tests

Les trois défauts d'écran étaient **invisibles pour tous les tests existants** :
ils lisaient `pages/menages.html` comme du TEXTE, et ont vu que les cases
étaient là. Ils ne pouvaient pas voir ce que le DOM devient après un clic.

`tests/menages-fiche-regles-dom.test.js` monte donc la vraie fiche dans jsdom,
exécute le vrai script de la page, et juge des GESTES. Les sept tests rougissent
contre `70f805d`, chacun sur l'assertion qui nomme son défaut, et restent verts
à J+1, J+3, J+15, J+45, J+60, J+75, J+120, J+200 et J+400.

## Notifications de l'hôte et de son équipe (PWA lot 2c-2, 9 novembre 2026)

Quatre événements partent par le point d'envoi unique
(`lib/notifications/evenements-menages.js`, docs/kb/pwa.md §11.3), chacun selon
les réglages de chaque personne qui a le domaine `menages` sur le bien :
- **Ménage sans personne** (`sync-menages-entite.js`) — **une fois par (compte,
  bien, jour)**, mémorisée dans `message_sent_log` : le writer repasse toutes les
  cinq minutes, et h est urgent par défaut. Seulement dans la fenêtre de
  proposition et pour un ménage qui existe ; vingt au plus par cycle ; une
  expiration de proposition (nouvel épisode) prévient sans la mémoire. Par
  ménage, pas par bien (l'incident fondateur reste un par bien).
- **Ménage pas encore vu** (`relance-validation.js`) — à la relance de la veille,
  une fois ; le jour même seulement si la veille n'a pas eu lieu. Le prénom de la
  prestataire est lu avec son jeton.
- **Ménage refusé** (`lib/alert-notify.js`) — une fois par refus ; **et le retrait
  d'un ménage déjà accepté** depuis son application (`api/menages-public.js`,
  décision de Thierry du 9 novembre 2026).
- **Disponibilités modifiées** (`lib/alert-notify.js`) — à chaque changement
  envoyé, comme les listes ; **la première du jour sonne, les suivantes
  remplacent sans sonner** (décision du 9 novembre 2026).
Aucune de ces notifications ne lève : la passe du ménage continue.

## « Ce que vous lui confiez » refusait tout dès qu'un bien n'avait pas de jours réglés (24 novembre 2026)

**Le symptôme, en production** : confier La bulle (« Proposé en 1er ») à une
prestataire déjà attribuée d'office sur Cœur de vie 23 affichait « Une erreur
est survenue », et le menu revenait sur « Ne pas lui confier ». Console :
`Jours attitrés invalides`. Rien n'était écrit (le refus précède toute écriture).

**La cause** : la fiche V5 (`liaisonsAEnvoyer`, pages/menages.html, depuis le
14 octobre 2026) renvoie TOUTES les liaisons actives en recopiant l'état relu —
`weekdays: null` pour des jours jamais réglés, et pour un bien qu'on confie à
l'instant. `ecrireLiaisons` (api/menages.js) n'acceptait qu'un tableau ou
l'absence du champ : `null` rendait 400. Donc **tout** geste de la section — le
menu d'un bien comme la case d'un jour — échouait dès qu'UN des biens de la
personne avait des jours non réglés.

**Le correctif, côté serveur** : `weekdays: null` vaut ABSENT — on garde ce qui
est en base, `null` pour une liaison neuve. Lu comme absent plutôt qu'écrit tel
quel : une fiche ouverte avant qu'un autre écran règle les jours ne les efface
pas en enregistrant un autre bien. La page n'est pas touchée (refonte V5 en cours).

**Pourquoi aucun test ne l'a vu** : ceux de l'endpoint écrivaient leurs charges
à la main, et aucun ne branchait la page sur le serveur. Les deux tests « LE
GESTE RÉEL » de `tests/menages-liaisons.test.js` prennent la charge à la source :
ils extraient `liaisonsAEnvoyer` de la page et passent sa sortie au handler.
⚠ Aucun appel ne peut plus remettre `null` sur une liaison existante : un geste
« jours non réglés » à venir devra envoyer autre chose qu'un `null`.
⚠ Hors de ce correctif : l'ancien formulaire (apps/menages/prestataires.html)
coche les sept cases d'une liaison à `null` et renvoie `[0..6]` — une liaison
« proposée » jamais sollicitée y passe à « sollicitée tous les jours ».
Review et suites : docs/recette/reviews-liaisons-jours-non-regles.md.

## Le mode et le rang, deux réglages ; le rang compte pour toutes (29 novembre 2026)

Spec : docs/specs/spec-menages-mode-et-rang.md. Décisions de Thierry du 29 novembre 2026.

**Le vécu.** Ana, réglée en « Proposé en 1er » sur La bulle par la fiche V5, recevait une
proposition pour chaque ménage de Régina (d'office, rang 1) : le modèle parallèle du
4 septembre sollicitait une personne à confirmer **à côté** de la porteuse, quel que soit son
rang. Thierry la voulait en **renfort**. Propositions des 3 et 5 décembre retirées à la main,
Ana réglée en « d'office, rang 2 » par l'ancien écran — la fiche V5 ne savait pas le faire.

**La règle** (`deciderParGarde`, lib/cleaning/assign.js) : la porteuse est la première
d'office du classement du jour (inchangé) ; la file de proposition ne garde que les personnes à
confirmer de rang **strictement inférieur** au sien. À rang égal, d'office gagne (« l'autre n'a
pas le temps de valider »). Sans porteuse ce jour-là, la file n'est pas bornée : le renfort est
sollicité. `rangsRestants` est compté sur la file bornée.

**La fiche** (pages/menages.html) : deux menus par bien — **mode** (Ne pas lui confier /
D'office / Avec validation) et **rang** (1-3, masqué si non confié). Changer de mode garde le
rang ; un bien confié à l'instant part en rang 1. Un rang hors 1-3 posé ailleurs s'affiche tel
quel. L'option « Tel quel » du menu unique (14 octobre) disparaît. Sous un bien « avec
validation » classé après (ou au rang d'une) personne d'office, l'avertissement
`av_renfort_1/_n` dit « sollicitée que les jours où {noms} (d'office) est absente » — lu dans
`confies` du volet Équipe (`/api/menages?equipe=1`, aucune requête de plus) ; volet illisible :
rien n'est dit.

**Suites de la review 1** (docs/recette/reviews-menages-mode-et-rang.md) :
- ⚠ **Une personne d'office qui refuse est absente pour ce ménage** : `remplacanteApresRefus`
  retire ses liaisons d'office avant `deciderParGarde`, sinon la borne se calculait contre
  elle et le renfort n'était jamais sollicité (`orphaned` + verrou).
- **Le planning** (`garde.js`) départage un rang égal par le mode — d'office d'abord — puis
  l'identifiant : il disait « responsable : Ana » là où le moteur fait porter Régina.
- **L'avertissement du renfort** se tait derrière un avertissement de jours, compte une
  personne d'office désactivée (le moteur ne lit pas `profiles.active` : lot séparé à
  ouvrir), et exige que la personne d'office couvre tous ses jours (`confies[].jours`).
- **Décision de Thierry (Q3, 29 novembre)** : une proposition déjà partie n'est PAS retirée
  par un changement de rang ou de mode — elle vit jusqu'à son échéance, et si elle est
  acceptée, le ménage passe à celle qui accepte. Le guide le dit. (Q4 : pas d'avertissement
  pour une personne d'office classée après une autre d'office.)
- **Limites connues** : « sur les biens où elle reçoit des propositions »
  (visibilité) compte aussi les biens en renfort ; le GET principal d'`api/menages.js`
  (l. ~371) ne borne pas les liaisons au périmètre d'un délégué — piste pré-existante, à
  mesurer dans un lot séparé.

**Mesure de production avant le lot (29 novembre)** : aucune liaison touchée — la seule
personne à confirmer classée après une porteuse (Lola, La bulle et Cœur de vie 23) n'a aucun
jour réglé. À re-mesurer avant le merge.

**Tests** : tests/cleaning-assign.test.js (le test « la file suit le CLASSEMENT DU JOUR, pas la
place de la porteuse » est remplacé : il gravait la décision renversée ; les fixtures de
Bagnères passent seconde rang 1, Régina rang 2), tests/proposition-par-rang.test.js,
tests/cleaning-garde.test.js, tests/cleaning-sync-menages-entite.test.js,
tests/menages-public-offre.test.js, tests/menages-equipe.test.js,
tests/menages-mode-rang-dom.test.js (les deux menus et l'avertissement, dans un vrai DOM).

## Un ménage passé n'est plus proposé ; un refus ne réveille plus un ménage annulé (2 décembre 2026)

Spec : docs/specs/spec-menages-passes-et-annules.md. Constats (a) et (b) remontés par la
recette du lot 3 PWA, transmis par le chef de file le 30 novembre 2026.

**Décision de Thierry (30 novembre 2026)** : « un ménage dont le jour de départ est passé, faut-il
encore le proposer ? » — « moi-même ». Plus aucune proposition sur un départ passé ; l'hôte
l'attribue avec « Assigner ». Le ménage du jour même reste proposé. Acceptées dans la foulée : la
fiche n'offre plus que « Assigner » sur un ménage passé, et une proposition s'arrête au plus tard
à minuit le jour du départ.

**(a) La garde vit dans `deciderParGarde`, une seule fois** (`departPasse`, comparaison au jour de
PARIS — `jourDeParis` — jamais au jour UTC). Tous les chemins qui proposent passent par elle :
création, réassignation, résurrection, pose différée, élargissement, suite d'une expiration,
relève d'un refus, rattrapage. Un départ passé : porteuse d'office gardée (rien à valider) ;
sinon `unassigned`, motif « Depart passe : a attribuer par l'hote. », `passe: true`, ni
`differee` (motif faux), ni bridée (alerte des jours), ni `orphaned`. Aucune alerte nouvelle :
« À traiter » le montre en « Non terminé ». Une expiration ou un refus sur un ménage que
personne ne porte garde son comportement (`orphaned` + alerte), puisqu'il ne reste personne.
`dansLaFenetreDeProposition` garde sa borne J−1 : elle sert aussi aux alertes de trou de garde.
- `echeanceOffre` est bornée à la **fin du jour de départ** (minuit à Paris, le lendemain) et
  rend `null` quand elle est passée : « pas de proposition ». ⚠ Deux appelants ne le
  traitaient pas (review, constat 2) — la relève d'un refus et le rattrapage — et écrivaient
  un tour sans échéance (`menages_offre_datee`) : corrigés, et `remplacanteApresRefus` ne lit
  plus l'horloge qu'une fois. Un test fige l'invariant « tour non vide ⟹ échéance, au même
  instant ». `minuitParis` a été **déplacé** d'api/menages-public.js vers
  lib/cleaning/menage-perdants.js.
- **Décision de Thierry du 2 décembre 2026 (review, constat 1)** : dans la dernière heure du
  jour de départ, une proposition peut ne durer que quelques minutes (la borne de minuit
  l'emporte sur l'heure minimale). « Proposer quand même », plutôt que « Assigner » seul dès
  23 h. Le guide le dit.
- La fiche juge « passé » au **jour de Paris, relu à chaque rendu** (review, constat 3) : le
  jour du navigateur, figé au chargement, se trompait hors de France et après minuit.
- « Proposer » de l'hôte (`reassigner`, seul chemin hors `deciderParGarde`) : 409 sur un départ
  passé ; une personne d'office reste assignée directement (ce n'est pas une proposition) ;
  « Assigner » et « Personne » restent possibles.

**(b) `repondreALOffre`** refuse un ménage `cancelled` dès la lecture (409), avant tout calcul
de relève, toute écriture et toute notification — « Ce ménage a été annulé. » seulement à une
personne du tour, le refus générique aux autres (review, constat 4) ; et le **refus
final** porte enfin `.neq('status','cancelled')`, comme l'acceptation et le refus « le tour
continue ». Non retenu : effacer la proposition à l'annulation (la résurrection Q47 s'en sert
pour dire « de nouveau prévu »).

**Tests** : tests/cleaning-assign.test.js (le test « une échéance n'est JAMAIS dans le passé »
est retourné pour un jour passé : il n'y a plus d'échéance du tout), tests/cleaning-sync-menages-entite.test.js (le test Q52 « constat 4b », qui gravait
une proposition née pour un départ d'hier, est retourné et le dit),
tests/menages-reassignation.test.js, tests/menages-public-offre.test.js,
tests/menages-liaisons.test.js (rattrapage, échéance nulle), tests/pwa-prendre-menage.test.js
(`minuitParis` lu à sa nouvelle place), tests/menages-mode-rang-dom.test.js (« Proposer »
absent sur un ménage passé, « Retirer la proposition » conservé, dans un vrai DOM). Review :
docs/recette/reviews-menages-passes-et-annules.md.

## Ménage sans réservation : contrôle, supplémentaire, contrôle qualité (3 décembre 2026)

Spec : docs/specs/spec-menage-sans-reservation.md. Décisions de Thierry des 30 novembre et
1er décembre 2026 : l'hôte ajoute un ménage sans réservation depuis la page Ménages seule ; il
choisit la personne, obligatoire ; étiquette (Contrôle · Supplémentaire · Contrôle qualité) et
consigne libre visibles par la prestataire ; un jour, sans heure ; un contrôle qualité retient
le code d'accès (KB codes-acces.md).

- **Identité** : `booking_id` synthétique `hote-<uuid>`. Un seul module connaît le préfixe :
  `lib/cleaning/menage-hote.js` (`estMenageDeLHote`, `sansMenagesDeLHote`, `TYPES`,
  `libelleDuType`). **Pas de colonne `origine`** : elle aurait fait tomber le writer du cron en
  42703 entre le push et la migration. Colonne `menages.type`, et la contrainte
  `menages_type_hote` : `type` existe si et seulement si le `booking_id` est de l'hôte.
- **La consigne est la note du ménage** (`menage_comments`) : même champ dans la fiche, même
  lecture côté PWA, même alerte « Pas vu ».
- **Le moteur n'y touche jamais** : une garde explicite, au plus près de la lecture, sur
  `synchroniserMenages` (sans elle : annulé au premier passage), `expirerPropositions`,
  `rattraperBascule`, `poserNouveauxTours`, `elargirToursEnCours`,
  `rattraperMenagesSansPersonne`, `menagesAReprendre`. Un test par chemin, chacun avec son témoin.
- **Gestes** (`api/menages.js`, garde `prestataires: write`, celle d'« Assigner ») :
  `creer_hote` (naît `accepted` + `manual`, porté par la personne choisie, dont le lien doit
  couvrir le bien ; pas de jour passé ; pas de bien archivé), `modifier_hote` (personne, type,
  jour — un ménage fait ne change plus de jour ; le jour déplace la consigne et efface « Vu »),
  `supprimer_hote` (`cancelled`, porteuse prévenue s'il est à venir). Les gestes d'assignation
  (`reassigner`) sont refusés en 409 sur un ménage de l'hôte.
- **PWA** : servi sous la forme d'une réservation **sans donnée de séjour** (`origine: 'hote'`,
  `type`, `libelle` en français à la place du voyageur), seulement à sa porteuse et sur les
  biens de son lien. Jamais « à prendre » : retiré par elle, il revient à l'hôte. Un ménage de
  l'hôte fait plus tard ne rend pas « obsolète » un ménage de départ.
- **« Fait »** : jamais `property_status` (ni « prêt », ni `last_menage_at`) — un
  « supplémentaire » fait le jour d'un départ, avant le ménage de départ, aurait fait partir le
  code. `defaireFait` ne recale `last_menage_at` que sur des ménages de réservation.
- `api/menages.js` pose `private, no-store` avant le 405 (`posterEnTetesPrives`) ;
  `verifierSession` le posait déjà pour le reste.
- **Review 1 (3 décembre 2026)** — aucun constat de sécurité ; corrigés :
  (1) la PWA ne rend jamais « obsolète » un ménage de l'hôte (un contrôle qualité fait le jour
  de l'arrivée restait grisé, et le code retenu) ; (2) `prendreMenage` refuse un ménage de
  l'hôte, et « fait » n'est permis qu'à sa porteuse ; (3) la panne de lecture des séjours
  précédents de `etatMenage` n'est plus lue « premier séjour » (défaut antérieur) ; (4) un
  changement de jour ou de personne remet les relances « Vu » à zéro ; (5) un INSERT sur colonne
  absente rend `PGRST204`, reconnu ; (6) pas de personne présélectionnée par le navigateur ;
  (7) un ménage de l'hôte à venir garde un bien archivé au planning de l'hôte ; (8) « fait »
  rejoué sur l'ancien jour refusé ; (9) `estMenageDeLHote` ne se replie plus sur `id`, et le
  double du moteur rend les seules colonnes demandées (mutation vérifiée : retirer `booking_id`
  d'un `select` fait rougir) ; (10) clé d'idempotence à la création ; (11) la consigne exige
  `menages: write` ; (12) écritures bornées par `user_id`.
- **Question ouverte à Thierry** (constat 13) : un contrôle qualité prévu avant le TOUT PREMIER
  voyageur d'un bien ne retient rien (pas de départ précédent, donc pas de fenêtre).
- **Review 2 (dernière, limitée aux correctifs)** — aucun constat de sécurité ; corrigés : la clé
  d'idempotence se relit tous biens et jours confondus (une clé = un ménage dans le compte, sinon
  consignes et « faits » se mêlaient) et un geste rejoué rend la ligne en base ; `peutEcrire`
  reçoit le bien en objet ; lectures du bien archivé en parallèle, panne et lot plein testés.
  À guetter au premier cycle de cron après le merge : `[arrival-code] lecture des sejours
  precedents echec` — un bien qui passerait alors de « code envoyé » à « code retenu ».

## Chaque avis va à la personne du ménage qui a préparé le séjour (6 décembre 2026)

Spec : `docs/specs/spec-attribution-avis-menage.md`. Question de Thierry : « pourquoi Lena Lou
n'a pas de commentaire sur ses ménages faits ». Mesuré en production : 24 séjours préparés par
elle sur Ofuro Futari avec un avis validé, 10 compliments, **0 attribué** — et Tiphaine les
comptait tous par une période ouverte « sans fin ».

- **Le lien** : `ota_reviews.menage_id`, le dernier ménage de départ du même bien (non annulé,
  pas un ménage de l'hôte) au plus tard le jour d'arrivée du voyageur. Écrit par la seule
  fonction SQL `rattacher_avis_au_menage()`, appelée chaque jour par
  `lib/cron-rattacher-menages.js` ; la migration rattache l'historique au collage.
- **La personne** : celle qui porte ce ménage (`menages.provider_id`), lue à chaque affichage.
- **La bascule, le 3 septembre 2026** : un avis dont le séjour commence ce jour-là ou après (sans
  séjour connu : reçu ce jour-là ou après) ne s'attribue QUE par son ménage. Avant : les deux
  voies d'origine (`menage_events`, périodes déclarées), inchangées. Deux ères disjointes, aucun
  avis compté deux fois.
- **Non rattaché** reste non rattaché : sans date d'arrivée, sans ménage avant elle, ou deux
  ménages de départ le même jour.
- Le **pouce du planning** se pose sur le ménage qui a préparé le séjour, et la **carte de la
  page Avis** nomme la même personne (décision de Thierry : « l'avis propreté compte pour la
  personne qui a fait le ménage avant l'arrivée du locataire, point »).
- **Une règle, une fonction** : `menage_prepare(compte, bien, jour)`. Le writer
  (`rattacher_avis_au_menage()`) remet chaque jour CHAQUE lien d'accord avec elle — un ménage
  n'est jamais supprimé, la sync l'annule : sans cette reprise, l'avis restait compté à la
  personne d'un ménage annulé. La carte lit `preparateurs_des_sejours`.

## La porteuse en réserve ne voit pas le ménage ; la coche « Vu » au planning (17 décembre 2026)

Spec : `docs/specs/spec-menages-rang-et-vu.md`. Vécu en production : Sophia porte d'office
(rang 2) le ménage d'Ofuro Futari du 18, proposé le matin même à Tiphaine et Lena (rang 1,
avec validation). Son app montrait « proposé à quelqu'un », la coche « Vu » et « il reste le
vôtre tant que personne ne l'a accepté ». Thierry : « on ne comprend pas si elle a le ménage
ou pas ».

- **La règle** (Thierry : « elle le voit quand il n'est pas pris par les personnes du rang
  au-dessus d'elle ») : `lib/cleaning/cache-a-la-porteuse.js`, `cacheALaPorteuse`. Caché si
  le tour en cours vise UNIQUEMENT des personnes classées au-dessus d'elle ; et, avant la
  fenêtre de proposition, si le moteur (`deciderParGarde`) la désigne et dit `differee`
  (ménage `auto` seulement). Dans la fenêtre sans tour en base : visible. Sans liaisons lues :
  visible — une panne ne cache jamais rien.
- **Où** : sa liste (`api/menages-public.js`, avant la jointure : calendrier, 30 jours et
  pastilles suivent) ; `/api/garde` sert `cacheALaPorteuse` ; `nonVuPar` ne la dit pas
  « Pas vu ».
- **Elle l'apprend** (`annoncerALaPorteuse`, même avis qu'« Assigner ») à la fin du tour du
  dessus sans preneuse : échéance (cron, si plus aucun rang au-dessus d'elle ne suit), refus de
  la dernière sollicitée, « Retirer la proposition » par l'hôte. Pas d'avis quand la relance
  « Vu » du même passage s'en charge (départ aujourd'hui ou demain, après 9 h, pas encore vu).
- **Elle ne reçoit pas** « ne vous est plus confié » (« Personne », « Assigner » à une autre)
  ni « de nouveau prévu » (réactivation) pour un ménage qui lui était caché.
- **Lecture retenue avant J-7** (question posée deux fois, non comprise) : caché tant que des
  personnes au-dessus seront sollicitées — il apparaît une seule fois, sans clignoter. À
  vérifier en recette.
- **Jamais à moins de 48 h** (Thierry, après la review 1 : « ok pour les ménages de moins de
  48h ») : une proposition peut courir jusqu'à minuit le jour du départ. Borne de l'alerte
  « Pas vu » : aujourd'hui, demain, après-demain. Conséquence : la relance de 9 h (J0, J-1)
  n'est pas touchée.
- **Planning de l'hôte** : petite coche verte sur la pastille d'un ménage à faire, à venir, vu
  par sa porteuse (à la place du pouce, qui ne vit que sur un ménage fait), légende au survol ;
  l'infobulle de la case dit « vu par … le … », « pas encore vu par … » ou « pas encore montré
  à … ».

## La fiche ménage d'un logement (lot 1 du chantier fiches ménage, 22 décembre 2026)

Spec : `docs/specs/spec-fiches-menage.md` (décisions D1 à D13, trois lots). Maquettes
validées par Thierry : `https://claude.ai/artifact/HJdhoxHzv5zjP5pWhLmVsH`.

- **Quatre blocs fixes** (D1, D12) : Accès, Déroulé du ménage, Équipements, Mise en place.
  Chaque bloc se configurera (le contrôle photo, lot 2, se règle DANS le bloc).
- ⚠ **Une introduction PUIS des ÉTAPES** (D13, décidée par Thierry en recette le
  23 décembre 2026, avant toute mise en production) : chaque bloc a un texte
  d'introduction (2 000 caractères, facultatif), puis jusqu'à 12 étapes ordonnées — le
  texte de l'action (obligatoire, 500 caractères) et une photo FACULTATIVE. La première
  version (une galerie de 8 photos légendées par bloc) n'a jamais servi en production.
- **Aucun code d'accès** (D2) : aucune colonne, et le bloc Accès porte « N'écrivez pas de
  code ici ». La phrase est le seul garde-fou sur le texte libre.
- **Données** : `menage_fiches` (l'introduction : une ligne par compte, bien, bloc) et
  `menage_fiche_etapes` (`texte`, `chemin` nul sans photo, `ordre`) ; `property_id` en TEXT
  (réf provider), comme `menages`. RLS active, aucun droit client. La borne des 12 étapes
  est tenue EN BASE (trigger `menage_fiche_etapes_max`, verrou par bloc), pas seulement par
  le writer. La migration retire elle-même l'ancienne table `menage_fiche_photos` et sa
  fonction (staging seul l'a portée ; ses fichiers y restent orphelins), et son contrôle
  (8 lignes) le vérifie.
- **Gestes sur une étape** : relue par `id` ET compte ET logement à chaque geste. Changer
  sa photo : nouveau fichier, puis la ligne SI elle désigne encore l'ancien (sinon
  `conflit` et le nouveau fichier part), puis l'ancien retiré. Déplacer : le bloc entier est
  renuméroté, l'ordre obtenu est rendu et l'écran l'applique tel quel.
- **L'identifiant d'une photo est le nom de son fichier** (sans `.jpg`) : il change avec la
  photo, donc la PWA ne ressert jamais une ancienne image gardée sous une étape.
- **Photos** : bucket PRIVÉ `menage-fiches`, URL signées d'une heure. Le chemin est
  `<uuid>.jpg` seul : un préfixe de compte serait passé dans l'adresse signée remise à la
  prestataire (trouvé par `tests/fiches-menage.test.js`).
- **Writer unique** : `lib/cleaning/fiche.js`. Trois issues, jamais deux : `ok`,
  `refus` (4xx), `panne` (503) — une panne lue comme fiche vide ferait réécrire ce qui existe.
  Fichier d'abord, ligne ensuite (ligne refusée → fichier retiré) ; au retrait, ligne
  d'abord, fichier ensuite.
- **Hôte** (`/api/menages`) : `GET ?action=fiche&bien=`, `POST fiche_texte` (l'introduction),
  `fiche_etape_ajouter`, `fiche_etape_texte`, `fiche_etape_photo`, `fiche_etape_photo_retirer`,
  `fiche_etape_retirer`, `fiche_etape_deplacer`. Session, `menages` read/write, compte délégué, périmètre, bien
  existant dans le compte. Lu à CHAQUE ouverture du volet « Fiches », et seulement là :
  les adresses des photos sont signées pour une heure (review finale, constat 4 ; côté PWA,
  replier un bloc après 50 minutes relit la fiche).
- **Prestataire** (`/api/menages-public`, `GET ?action=fiche&bien=`) : jeton, personne
  active, bien CONFIÉ, bien existant. À tout moment, pas seulement le jour d'un ménage. Ni
  auteur, ni compte, ni chemin dans la réponse.
- ⚠ **Confié n'est pas le périmètre du lien** (review du 23 décembre 2026, constat S1).
  `property_ids` vide veut dire « tous les biens » : la première version ouvrait ainsi
  l'entrée de logements où elle ne travaille pas. Règle unique, `biensConfies` : liaison
  active, OU ménage non annulé qu'elle porte depuis 14 jours ou à venir ; le périmètre du
  lien, s'il est posé, borne en plus. Le planning la lit aussi et sert `fiches` (la liste
  de la carte « Fiches des logements » ; `null` sur panne, jamais une liste vide).
- **Sur ordinateur** (au-delà de 720 px, recette du 26 décembre 2026) : colonne de 860 px
  au centre, étapes séparées d'un filet, et la photo d'une étape en vignette de 240 px à
  droite de sa consigne (`fiche-etape--photo`, posée seulement sur une étape illustrée).
  La règle du téléphone (photo pleine largeur au-dessus) donnait 1000 px de haut par étape
  sur un écran de 1440 px. Le téléphone ne change pas.
- **Hors ligne** : la PWA garde le texte et la liste (`menages-fiches-v1`, lié à une
  empreinte du jeton) et les photos dans un cache à part (`menages-fiches-photos-v1`) que
  `apps/menages/sw.js` ne purge pas à ses mises à jour. Rien n'est gardé en aperçu.
- ⚠ **Ce qui est gardé s'efface** (constat S2) : en ligne, la fiche se relit au serveur
  AVANT tout affichage — la copie ne sert que sans réseau ; 403/404 efface ce logement,
  401 ou un autre jeton efface tout, un logement sorti de `fiches` est oublié ; une panne
  n'efface rien. Tenu par `tests/fiches-menage-pwa-dom.test.js`, qui EXÉCUTE le bloc de
  la PWA dans jsdom : les tests par expression régulière avaient laissé passer S2.
- ⚠ **Les photos se BALAIENT contre ce qui reste gardé** (re-review, C1) : effacer les
  seules photos d'une fiche retirée laissait celles qu'un téléchargement en cours remettait
  après coup, et plus rien ne les désignait. Une photo n'entre que pour une fiche encore
  gardée, relue après chaque dépôt ; texte gardé AVANT les photos (stockage plein = aucune
  photo). Une réponse arrivée après le retrait ne regarde que si le logement est confié
  (`estConfie`, la liste du serveur, en mémoire même en aperçu).
- ⚠ **Garde d'abord, liste ensuite** (review finale, constat 1) : `lireGarde()` d'un AUTRE
  lien appelle `oublierFiches(null)`, qui remet la liste en mémoire à `null`. Posée avant,
  la liste servie était effacée sous `appliquerFichesDuServeur`, qui levait — et l'app ne
  démarrait plus au premier lancement d'un nouveau lien (le cas même que S2 vise).
- Le volet de l'hôte garde le FOCUS et le curseur à chaque repeint (constat 5) ; le texte
  se normalise par `trimEnd()`, linéaire (constat 2 : l'expression `\s+$` était
  quadratique) ; une rubrique est une chaîne (constat 8).
- `biensConfies` est paginée et ne lève jamais : au-delà de 10 pages ou sur erreur, panne
  (503 pour la fiche, `fiches: null` pour le planning) — jamais une liste tronquée.
- **Suppression de compte** : les photos du bucket restent (dette 171). `menage_fiche_etapes`
  part en cascade, donc une purge doit lire les `chemin` avant `deleteUser`.

## Le contrôle de fin de ménage (lot 2 du chantier fiches ménage, 27 décembre 2026)

Spec : `docs/specs/spec-fiches-menage.md` §4 (décisions D4 et D14 à D17 de Thierry).
Chaque bloc de la fiche peut être contrôlé au « Fait » : des lignes à cocher
(« Fait » / « Pas fait ») et des photos, à une fréquence réglée bloc par bloc.

- **Tables** (`migrations/2026-12-27-menage-controles.sql`, contrôle à 9 « ok ») :
  `controle_reglages` (la fréquence d'un bloc), `controle_lignes` (une étape du bloc ou un
  point ajouté, et sa forme), `controle_tirages` (un par ménage et par bloc, clé primaire),
  `controle_reponses` (le libellé et la forme COPIÉS au moment du contrôle). Bucket privé
  `menage-controles`. Writer unique : `lib/cleaning/controle.js`.
- **Le tirage** se fait le jour du ménage, une fois, au premier passage (lecture du
  planning par la prestataire, ou son « Fait ») — jamais avant : la prestataire ne doit pas
  savoir d'avance qu'elle sera contrôlée. Un « non » s'enregistre aussi, sinon « 1 sur 2 »
  se retirerait jusqu'à tomber sur oui. ⚠ **Les quatre blocs d'un coup** (review 1, C3) :
  un bloc « Jamais » ou sans ligne s'enregistre « non », et un ménage tiré ne se retire
  plus — sinon un bloc réglé dans la journée se tirait sur un ménage déjà fait. Insertion sans écraser (`ignoreDuplicates`), puis
  RELECTURE : la base tranche une course. Les fréquences en jours se comptent depuis le
  dernier contrôle RENDU du bloc, daté au plus le jour du ménage.
- ⚠ **Le « Fait » ne contourne pas le contrôle.** `markDone` tire s'il le faut et répond 409
  `{ controle: true }` quand un bloc est demandé ; `controleValider` tire AVANT de valider
  (constaté au codage : sans ce tirage, un `controleValider` envoyé à la main sur un ménage
  pas encore tiré répondait « rien de demandé » et marquait le ménage fait). Une panne de
  lecture coupe en 503 : ne pas savoir n'est pas « rien de demandé ».
- **Un bloc tiré puis vidé par l'hôte** se valide vide au « Fait » : sinon la prestataire
  restait bloquée sur une étape sans ligne, et l'hôte lisait « attendu » sur un ménage fait.
- **La validation est idempotente** (la file hors ligne rejoue) : un contrôle rendu répond
  `deja` sans rien réécrire. ⚠ L'hôte n'est prévenu qu'une fois, et jamais zéro (review 1,
  C4) : seulement si la mise à jour de CET appel a posé `valide_le` (relue par `.select`),
  et AVANT `marquerFait` — un « Fait » qui échoue ensuite est rejoué par la file, qui lit
  « déjà rendu ». Une ligne supprimée par l'hôte entre la photo et la validation n'est plus
  demandée, et sa photo orpheline part, fichier compris — ⚠ seulement dans les blocs validés
  par cet appel (review 1, C2 : sinon les photos d'un bloc rendu plus tôt partaient).
- ⚠ **Un ménage qui n'est pas le sien ne s'ouvre au contrôle que sur un logement CONFIÉ**
  (review 1, S1) : `menageDeCePorteur` laisse passer un ménage que personne ne porte, et le
  contrôle rend le texte des étapes (Accès compris) et leurs photos. Même règle que la
  fiche : `biensConfies`.
- **App de la prestataire** : « Marquer fait » ouvre l'étape quand un contrôle est demandé ;
  la photo, réduite en JPEG sur le téléphone, part aussitôt prise. Sans réseau, les photos
  attendent dans `menages-controles-photos-v1` (préservé par `apps/menages/sw.js`, `v11`) et
  la validation dans la file, qui envoie les photos d'abord. Un refus au retour du réseau
  (contrôle demandé, ligne ajoutée) est dit par le bandeau, au lieu de laisser le ménage
  redevenir « à faire » en silence. L'aperçu de l'hôte n'ouvre rien : ouvrir fait le
  tirage, une écriture — et le planning servi en aperçu ne tire rien non plus.
- ⚠ **Ce que le planning a annoncé reste sur le téléphone** (`menages-controles-v1`, lié à
  l'empreinte du lien ; review 1, C1) : en mémoire seulement, il disparaissait quand le
  téléphone fermait l'app, et l'app rouverte sans réseau dans le logement envoyait un
  « Fait » que le serveur refusait après le départ de la prestataire — code d'arrivée du
  voyageur suivant retenu. Les « Fait » à refaire y sont gardés aussi. Un lien invalide
  efface tout, photos en attente comprises. Le « Fait » n'appelle le serveur que si le
  planning annonce un contrôle (M3).
- **Hôte** : le volet « Contrôle » sous chaque bloc de la fiche (réglage enregistré au
  geste, sans bouton) ; une marque sur le planning (`api/garde.js` : « attendu », « fait »,
  nombre de « Pas fait » ; une panne retire les marques, pas le planning) ; la section
  « Contrôle de fin de ménage » de la fiche du ménage, lue à son ouverture seulement.
- **Conservation** : photos effacées après 183 jours par le cron (`purge_controles`,
  marqueur quotidien `purge-controles` posé APRÈS le travail) ; la réponse reste, marquée
  « photo effacée ».
- ⚠ **Un `char_length` ne refuse pas un `null`** (trouvé par le test de la migration) : un
  `check (char_length(libelle) between 1 and 200)` accepte un libellé nul, parce qu'un check
  qui vaut `null` passe. La contrainte des points porte donc `libelle is not null`.
- Tests : `tests/fiches-menage-controle.test.js` (module sur base en mémoire, migration sur
  PGlite, endpoints), `tests/fiches-menage-controle-pwa-dom.test.js` (l'étape EXÉCUTÉE
  dans jsdom), `tests/fiches-menage-dom.test.js` (volet, marque, fiche du ménage),
  `tests/garde-endpoint.test.js` (la marque servie).
