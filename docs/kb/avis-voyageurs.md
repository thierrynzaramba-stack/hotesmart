# KB — avis voyageurs : `ota_reviews`

<!-- SOURCES (mapping inverse). ⚠️ DOC en tête de ces fichiers pointe ici. Modif = MÊME COMMIT. -->
> Sources : `lib/cron-channel-reviews.js` (**seul writer** à ce jour),
> `migrations/2026-09-02-ota-reviews.sql` (schéma de référence),
> `docs/specs/spec-avis-voyageurs.md` (spec et écarts).
>
> Mots-clés routage chat : avis, review, note, score, propreté, Airbnb, Booking,
> réponse hôte, ota_reviews.

## 1. Place dans l'architecture

`ota_reviews` appartient au **cœur de données** : écrite par la couche sync
seule, lue par la fiche prestataire et par le futur module de pricing. Aucune app
n'interroge un provider directement (`docs/kb/coeur-de-donnees.md`).

Le rattachement à la réservation se fait par `booking_uid`
(= `bookings_snapshot.booking_id`), résolu en matchant `ota_reservation_id`
contre `snapshot->>'otaReservationCode'`, **toujours filtré par `user_id`**.

## 2. Channex n'a pas une clé par hôte

C'est la différence majeure avec Beds24, et la source du seul vrai risque de ce
module. HôteSmart tourne sous **une clé plateforme** : `GET /reviews` renvoie les
avis de **tous les comptes mélangés**. Le rattachement au bon `user_id` passe
entièrement par `properties.provider_property_id` — comme le fait déjà
`lib/cron-channel-feed.js` pour les réservations.

Le poll distingue trois issues et **n'écrit dans aucune des trois** :

| issue | pourquoi on n'écrit pas |
|---|---|
| bien absent | l'avis n'appartient à aucun compte HôteSmart |
| bien **ambigu** (2 lignes) | `provider_property_id` n'a aucune unicité globale ; deviner = écrire l'avis d'un hôte chez un autre |
| panne SQL | une panne n'est pas une absence |

## 3. Ce que les données réelles ont démenti

Relevé sur les 70 avis du premier poll (68 Airbnb, 2 Booking.com) :

- **`reply` est un objet, pas une chaîne**, et il est **vide** dans 68 cas sur 70.
  Écrit tel quel dans une colonne `text`, il produisait la chaîne `"{}"` : une
  réponse fantôme sur 68 lignes. La forme réelle est `{ reply: "<texte>" }`. Le
  signal fiable du « déjà répondu » est `is_replied`, pas la présence de `reply`.
- **Les échelles de notes ne coïncident pas entre OTA.** Chez Booking, un
  `overall_score` de 1 coexiste avec des catégories toutes à 2.5. D'où le choix
  de **stocker brut** : la mise à l'échelle est un calcul d'app, corrigeable ; une
  conversion à l'ingestion serait gravée dans le cœur.
- **`raw_content` n'a pas les mêmes clés selon l'OTA** :
  `{public_review, private_feedback}` chez Airbnb, `{headline, positive, negative}`
  chez Booking, où tout est public.

## 4. Dette — la résolution des avis anciens

**11 avis sur 70 seulement sont rattachés à une réservation.** Ce n'est pas un
défaut du poll : les avis couvrent **octobre 2024 → août 2026**, quand
`bookings_snapshot` ne garde que **17 réservations** de ce bien, sur une fenêtre
de six semaines. 11 sur 17, c'est le maximum atteignable aujourd'hui.

**Arbitrage rendu (2 septembre 2026) : on accepte 11/70.** Ni élargissement de la
fenêtre de fetch des réservations, ni dates approximées depuis `received_at` —
**jamais de donnée inventée dans le cœur**.

**Ce qui lèvera la dette** : le chantier **historique des réservations** (fil
YieldFlow). Quand cet historique existera, les avis non résolus seront re-matchés
contre lui. **Aucun code à écrire pour cela** : le poll relit tous les avis à
chaque passage quotidien et retente la résolution de chacun tant que
`booking_uid` est null. L'historique importé sera donc absorbé au passage suivant,
sans reprise manuelle.

Conséquence à connaître d'ici là : les 59 avis non résolus n'ont ni `stay_start`
ni `stay_end`, donc **aucun ancrage temporel pour le pricing**. Les 11 résolus
gardent leurs dates même si leur snapshot disparaît, puisqu'elles sont
dénormalisées à l'ingestion.

## 5. Garde-fous du poll dans le cron

- **Cadence quotidienne** par marqueur `cron_logs.id = 'channel_reviews_poll'`.
- **Le marqueur est posé AVANT le travail.** Posé après, une invocation tuée par
  le plafond de 60 s ne l'aurait jamais écrit : le poll serait reparti à chaque
  tick de 5 min, en boucle, mangeant le budget du reste du cycle. Le prix de ce
  choix est de perdre au pire une journée d'avis, que le passage suivant rattrape
  puisqu'il relit tout et que l'upsert est idempotent.
- **Budget mur de 20 s**, reliquat au lendemain.
- **Index des codes OTA chargé une fois par compte.** Une requête
  `bookings_snapshot` par avis coûtait 26 s pour un budget de 20 s. La clé de cet
  index est le code OTA seul — licite **uniquement** parce que l'index est
  construit par `.eq('user_id', …)` et rangé sous ce `user_id` : le cloisonnement
  est porté par la structure. Fusionner ces index entre comptes réintroduirait la
  collision que `REVIEW.md` règle 1 décrit.
- **Écriture par lot, une requête par page.** L'upsert unitaire coûtait ~140 ms
  pièce, ce qui plafonnait le passage à environ **140 avis** une fois le budget
  atteint. Comme le poll repart toujours de la page 1 et qu'il n'y a pas de
  curseur, les avis au-delà n'auraient jamais été ingérés — ni ce jour-là, ni
  les suivants. Le lot ramène 70 avis de 9,8 s à **2,3 s** et repousse le plafond
  à plusieurs milliers. L'ordre est explicite (`order[received_at]=desc`) pour
  que, si troncature il y a, ce soient les avis les plus anciens qui attendent.
- **Une troncature sur budget n'est jamais silencieuse** : elle remonte dans
  `results.errors` du cycle. Une troncature muette ressemble à un passage réussi.
- **Dette connue** : il n'y a pas de curseur de reprise. À très grande échelle,
  la parade reste le lot + le signalement. Un curseur (page atteinte ou
  `received_at` du dernier avis) serait la vraie réponse le jour venu.

## 6. Reste à faire

- ~~Webhook `updated_review`~~ **fait**. Routé par `api/channel-events.js`, le
  **2e** webhook — celui qui existe parce que `api/channel-webhook.js` porte la
  mention « code certifié Channex, NON modifié » et que la certification PMS est
  en revue. Le propos de ce fichier est donc élargi aux avis, ce que son en-tête
  assume. Un 3e webhook dédié aurait été plus propre sémantiquement, mais le
  gestionnaire de canaux peut refuser un webhook de plus (le fichier prévoit
  déjà ce refus pour le 2e), et le poll reste la source de vérité de toute façon.
  - **Le webhook écrit par le MÊME writer que le poll** (`preparerAvis` +
    `upsertAvis`) : mêmes gardes de cloisonnement, même contrainte
    d'idempotence. Rejouer un event est sans effet.
  - Le payload n'étant pas documenté, les deux formes sont acceptées : avis
    complet, ou identifiant seul suivi d'une relecture `GET /reviews/:id`.
  - Le webhook répond **200 même en échec**, exception réseau comprise : le
    routage a son propre `try/catch`, qui ne rejoint pas le `catch` global du
    handler (celui-ci répond 500, donc « retente »). Sans lui, une coupure vers
    le gestionnaire suffisait à lancer une boucle de rejeu et à réveiller le
    canal fondateur pour une panne que le poll rattrape seul.
  - ⚠ **La cible de `register` est construite par le serveur, jamais reçue.**
    C'est le point qui a coûté deux constats de sécurité successifs, chacun
    trouvé sur le correctif du précédent.
    1. `callback_url` venait du client et désignait la cible d'un `PUT` : une
       session authentifiée quelconque réécrivait le masque du webhook
       **certifié** — dont l'URL est publique — coupant `booking;message` pour
       tous les hôtes Channex, avec une réponse « succès ».
    2. Le correctif validait alors le **chemin** de cette URL. Insuffisant :
       `https://evil.example.com/api/channel-events` a un chemin parfaitement
       valide, et le `POST` de création y aurait fait livrer, en clair,
       `CHANNEL_WEBHOOK_SECRET` et le bypass Vercel — de quoi ensuite forger
       des events sur le webhook certifié.

    **La leçon** : on ne valide pas une donnée client qui désigne une
    ressource, on ne l'utilise pas. L'URL est bâtie depuis `DOMAINES_APP` ; un
    `callback_url` fourni et divergent est refusé au lieu d'être ignoré en
    silence. Filet redondant conservé : tout webhook dont le masque contient
    `booking` ou `message` est refusé, casse ignorée.

    Le `PUT` renvoie aussi `headers` et `request_params` : les omettre ferait
    perdre le secret partagé si le gestionnaire remplace l'objet au lieu de le
    fusionner — webhook mort, pas seulement masque cassé. Et une entrée trouvée
    sans identifiant arrête le traitement au lieu de tomber sur la création,
    qui produirait un doublon livrant chaque event deux fois.
  - Si la liste des webhooks est illisible, **aucune création à l'aveugle** :
    un doublon livrerait chaque event deux fois.
  - ⚠ **Élargir `CHANNEL_EVENTS` ne suffit pas** sur un webhook déjà enregistré.
    L'action `register` cherche l'existant et le met à jour (`PUT`), et ne crée
    qu'à défaut. Sans cette mise à jour côté Channex, `updated_review` n'arrive
    jamais — dégradé, pas cassé : le poll continue.
- **Beds24** : aucune lecture d'avis identifiée à ce jour. En attente de
  vérification de la doc Swagger authentifiée.
- **Classification IA** de la propreté (`ai_clean_verdict`, `ai_clean_excerpt`).

## 6 bis. L'écriture par lot écrasait l'ancrage de séjour

**Défaut réel, vérifié en base puis corrigé.** La liste de colonnes d'un upsert
PostgREST est déterminée **par requête**, pas par ligne : supabase-js envoie
l'union des clés de toutes les lignes, et les clés absentes d'une ligne partent
à `NULL`.

Conséquence : dès qu'**un** avis d'une page résolvait sa réservation,
`booking_uid`, `stay_start` et `stay_end` entraient dans le `DO UPDATE SET` de
**toute la page**, et tous les autres avis voyaient leur ancrage écrasé à `null`.
Un témoin posé à la main est revenu à `null` au poll suivant — la preuve a été
faite en base, pas déduite.

Un commentaire de `versLigne` affirmait exactement le contraire (« PostgREST ne
met dans le DO UPDATE SET que les colonnes présentes »). **Il avait tort**, et
c'est le genre de commentaire qui empêche de chercher le bug.

L'effet était invisible sur un passage isolé — les mêmes 11 avis se résolvaient à
chaque fois — mais il se serait manifesté à mesure que les réservations sortent
de la fenêtre de fetch, en vidant progressivement l'ancrage dont le pricing et la
fiche prestataire dépendent. C'est-à-dire en aggravant silencieusement la dette
du §4 au lieu de la laisser stable.

**Correctif** : `upsertAvis` écrit deux lots **homogènes en clés** — les lignes
qui portent l'ancrage, et celles qui ne le portent pas. Le second groupe ne
mentionne pas ces colonnes, donc ne peut plus les toucher. Ne pas refusionner ces
deux lots.

## 7. Classification de la propreté — deux étages

**Étage 1, une règle déterministe, aucun appel IA.** Airbnb livre déjà des tags
de propreté (`squeaky_clean_bathroom`, `pristine_kitchen`, `spotless_*`,
`free_of_clutter`) et une note de catégorie.

⚠ **La polarité se lit dans le tag, elle ne se devine pas.** Les tags portent
`_positive_` ou `_negative_` en clair. Une première version déduisait la polarité
de la racine lexicale, avec deux verdicts faux : `_positive_stainless_steel_…`
contient « stain » et produisait **`remarque`** — un tag élogieux transformé en
reproche adressé au prestataire, sans extrait pour le vérifier, puisque l'étage 1
n'en pose jamais. Et `_negative_cleanliness_other` n'était pas reconnu : sans
texte, l'avis finissait `rien_signale` alors que le voyageur avait explicitement
signalé un problème. Sur les 70 avis réels, aucun verdict ne change — le
correctif est préventif, le défaut était bien réel. Payer un modèle pour redire ce
qu'Airbnb dit en clair serait absurde — et surtout moins auditable : une règle se
relit, un verdict de modèle se croit.

**Étage 2, Haiku, seulement sur ce que la règle ne tranche pas.** 30 des 70
premiers avis n'ont **aucun** tag (Booking n'en fournit jamais), et 13 parlent de
propreté dans leur texte sans qu'aucun tag ne le signale.

**Première passe réelle sur les 70 avis** : 27 tranchés par la règle, 41 par
l'IA, 2 sans texte, **0 erreur**. Verdicts : 40 `positif`, 1 `remarque`,
29 `rien_signale`.

### Ce que l'étage 2 a trouvé et qu'aucun signal structuré ne donnait

La seule `remarque` du jeu porte sur un avis dont le `score_clean` vaut **10/10**
et qui porte **quatre tags positifs**. Le défaut est dans le **retour privé** :
« la bouilloire n'était pas du tout propre ». Ni la note, ni les tags, ni l'avis
public ne l'auraient jamais révélé. C'est exactement ce que l'étage 2 existe pour
attraper.

### ⚠ Asymétrie assumée entre OTA — ne pas « harmoniser »

Le seuil de note (`score_clean ≤ 6` → `remarque`) ne s'applique **qu'à Airbnb**,
dont l'échelle sur 10 est connue et cohérente. Chez Booking, les échelles ne
coïncident pas : `overall_score` de 1 avec toutes les catégories à 2.5, overall
de 10 avec catégories à 7.5. Comme on stocke brut sans normaliser (§3), un seuil
sur ces valeurs serait un pari. **Les avis Booking sans tag passent directement à
l'étage 2 : le texte tranche.**

### Rien d'invérifiable n'entre en base

- un verdict hors des trois classes est **rejeté** (la colonne porte un CHECK) ;
- **l'extrait est vérifié comme citation réelle** : s'il ne se retrouve pas mot
  pour mot dans le texte, il est mis à `null`. Une reformulation affichée au
  prestataire passerait pour une parole du voyageur. Mesuré : **0 extrait non
  retrouvé** sur les 13 posés.
  - Limite connue : la comparaison est stricte. Un avis dont le texte contient
    « tres propre » a perdu son extrait pour un écart de forme. Verdict correct,
    citation absente. Normaliser les espaces et la casse avant comparaison
    récupérerait ces cas — dette mineure, non traitée.
- un **échec** (appel IA en erreur, réponse illisible) **ne pose pas**
  `ai_analyzed_at` : l'avis repasse. Le poser le sortirait de la file pour
  toujours.
- un avis **sans tag et sans texte** est classé `rien_signale` et sort de la
  file : sinon il y reviendrait à chaque passage, indéfiniment (2 avis sur 70).

### Réanalyse quand le texte change

Trigger `ota_reviews_touch` (migration `2026-09-02-ota-reviews-reanalyse.sql`) :
si `content`, `content_public` ou `content_private` change, `ai_analyzed_at`,
`ai_clean_verdict` et `ai_clean_excerpt` repassent à `null`. Un verdict périmé
sur la fiche prestataire serait pire que pas de verdict.

**`reply` en est volontairement exclu** : quand l'hôte répond, l'avis change,
mais ce que le voyageur a dit de la propreté ne change pas. Réanalyser dessus
ferait repasser tout l'historique par le modèle pour un verdict identique.

Le trigger plutôt que du code parce que deux writers alimentent la table et que
le poll écrit **par lot sans relire l'existant** : la comparaison côté JS
coûterait une lecture par avis — le coût qu'on a justement supprimé. Le trigger
voit `OLD` et `NEW`, aucun writer ne peut l'oublier.

### Dette assumée — aucune alerte sur une boucle de réanalyse

Le trigger remet un avis en file dès que son texte change. Si un provider
renvoyait un jour un champ texte de façon **instable** — `content` peuplé un
jour, absent le lendemain — le trigger remettrait les mêmes avis en file à chaque
poll, indéfiniment, et rien ne le distinguerait d'un rattrapage normal : le bilan
afficherait `ia: 20` chaque cycle, ce qui ressemble à du travail.

**Décision : dette, pas de code d'alerte.** Le seul garde-fou posé est le compte
`reste_en_file` (avis à `ai_analyzed_at is null`) dans le log de fin de bloc du
cron. Une boucle s'y lit à l'œil nu : le compte ne descend jamais alors que le
bilan annonce du travail à chaque cycle. C'est la surveillance existante des
cycles qui sert de détecteur, sans mécanisme neuf à maintenir.

Ce qui déclencherait le passage à une vraie alerte : un `reste_en_file` stable ou
croissant sur plusieurs cycles alors que `ia` reste non nul.

### Coût réel, mesuré

Un appel : **418 tokens d'entrée, 45 de sortie**. Sur les 70 avis, seuls 41 ont
appelé le modèle → environ **17 000 tokens d'entrée et 1 800 de sortie** pour
tout l'historique. Aux tarifs Haiku, cela se compte en **centimes, une fois**.

En rythme de croisière, 70 avis couvrent presque deux ans sur un bien, soit ~3
par mois ; à dix biens, ~30 avis/mois dont la moitié tranchée par la règle. **Le
coût n'est pas un critère de décision ici** — l'auditabilité l'est.

### Garde-fous dans le cron (bloc 4sexies)

**Cadence horaire**, marqueur posé avant le travail, budget mur de 15 s, lot
borné à 20 avis.

⚠ **Le lot et la cadence ne règlent pas la même chose** : le lot plafonne le
**coût d'un passage**, la cadence fixe le **débit**. À 24 h, le débit maximal
était de 20 avis/jour **pour toute la plateforme** — un hôte connectant un compte
de 200 avis d'historique monopolisait la file dix jours, et comme le tri est
`received_at desc`, les avis entrants passaient devant l'historique, qui n'aurait
jamais été servi dès que le flux approche 20/jour. À l'heure : 480/jour, au même
coût unitaire.

Deux autres pièges de file, fermés :
- `received_at` est **nullable**, et PostgreSQL trie `DESC` en `NULLS FIRST` : un
  avis sans date restait en tête à chaque passage. Combiné à un échec permanent,
  il squattait le premier slot indéfiniment ; vingt bloquaient toute la file.
  D'où `nullsFirst: false`.
- Un avis en échec n'est pas marqué, donc il repasse — voulu. Mais un échec
  **permanent** (clé d'API expirée) était rejoué chaque jour **sans que rien ne
  le signale**. Le compte d'avis non classés remonte désormais dans les erreurs
  du cycle. Mesuré sur la première passe : ~12 s pour 20 avis, et le budget
a effectivement coupé une passe à 15 avis — le garde-fou fonctionne. Le reliquat
part au passage suivant, la file étant persistante en base.

## 8. Affichage et saisie manuelle

### Page `/avis`, pas un onglet de la fiche bien

`biens-detail.html` est en sommeil (il redirige vers `/biens`), la question
« qu'est-ce qui remonte ? » est transversale avant d'être par bien, et la sidebar
a déjà le mécanisme : `siLire('avis', …)` fait apparaître l'entrée pour
`avis: read` et la supprime pour `avis: none`.

Un avis **non encore analysé** affiche « Analyse en cours », jamais le badge
gris : celui-ci signifie « regardé, rien à signaler », ce qui serait faux.

Le compteur des remarques sur 30 jours est calculé **côté serveur** : le front ne
reçoit que les premières lignes, il ne peut pas compter juste.

### Le domaine `avis` ne donne pas accès aux données de réservation

C'est le point qui a coûté **deux constats successifs**, le second sur le
correctif du premier — exactement le même enchaînement que sur `register`.

1. `sejours` était gardé en `avis: read` alors qu'il renvoie le **nom des
   voyageurs** et leurs dates. Passé en `write`.
2. Mais `CHAMPS`, la liste des colonnes servie par `list` — qui reste en
   `read` — contenait toujours `guest_name`, `stay_start`, `stay_end`,
   `booking_uid` et `ota_reservation_id`. **Fermer une action et laisser la même
   donnée sortir par l'autre ne ferme rien.** Un membre `avis: read` /
   `reservations: none` obtenait toujours le nom du voyageur et ses dates, pour
   tout bien de son périmètre ayant un avis.

**La règle qui en sort** : le domaine `avis` donne accès au **contenu** des avis,
pas à l'**identité** des voyageurs ni à leurs séjours, qui relèvent de
`reservations`. `CHAMPS` ne contient donc que les colonnes réellement
affichées — `content_private` compris, retiré par moindre exposition puisque
l'extrait de propreté suffit.

Un test vérifie les deux sens : aucune colonne interdite dans la liste, **et**
aucune colonne renvoyée qui ne soit affichée par la page. C'est ce second test
qui empêchera la liste de regrossir au prochain ajout.

#### Troisième reprise (3 septembre 2026) : la même porte, rouverte par mégarde

Le lot « dates de séjour » a **remis `stay_start` / `stay_end` dans `CHAMPS`** —
pour une bonne raison d'affichage (une date de réception se lisait comme une date
de séjour), mais en rouvrant exactement la porte ci-dessus. Le commentaire qui
l'interdit était toujours là, trois lignes plus haut, inchangé.

Deux leçons, l'une sur le code, l'autre sur les tests :

- **Un comportement volontaire qui contredit une décision gravée doit réécrire la
  décision, pas se poser à côté d'elle.** Deux commentaires opposés dans le même
  bloc, c'est la garantie que le suivant tranchera au hasard.
- **Le test qui gardait cette liste ne pouvait pas échouer.** Quatre antislashs
  dans un littéral JS donnent `\b` littéral : la regex cherchait la chaîne
  `\bstay_start\b` en caractères bruts, absente de tout code source. Il était
  vert depuis son écriture, et l'est resté pendant la réouverture. Une
  comparaison de chaîne (`bloc.includes`) ne peut pas se tromper.

**Règle tranchée** : le **contenu** de l'avis reste sous `avis` ; le **séjour**
qu'il désigne suit `reservations`. Concrètement, `CHAMPS_AVEC_SEJOUR` ajoute les
deux dates **seulement** si `peutLire(contexte, 'reservations', null)` — sinon la
colonne n'est même pas sélectionnée, et l'écran affiche « Reçu le… », étiqueté
comme tel. Trois tests de **comportement** couvrent les trois cas (sans droit,
avec droit, titulaire) ; le garde textuel porte maintenant sur les deux listes.

⚠️ **Dette assumée** : `sejours` sert toujours le nom du voyageur et les dates à
un membre `avis: write` / `reservations: none`. Le compromis tient (`write` est
un cran au-dessus, et l'action ne sert qu'au formulaire de saisie), mais les deux
règles ne coïncident pas. Les aligner retirerait le rattachement à un séjour aux
membres qui saisissent des avis sans droit sur les réservations : c'est une
décision produit, pas un correctif.

#### Et les dates nues se lisent en UTC

`stay_start` / `stay_end` sont des colonnes `date`. `new Date('2026-08-15')` vaut
minuit **UTC** : formaté en heure locale, ce jour s'affiche « 14 août » à l'ouest
de Greenwich — donc pour un hôte ou une prestataire en Guadeloupe, en Martinique
ou en Guyane. Un séjour décalé d'un jour a le même effet qu'une date inventée.
Les dates de calendrier se formatent donc en `timeZone: 'UTC'` ; `received_at`,
qui est un instant réel, reste en heure locale. Les tests **forcent** le fuseau :
verts sur une machine à Paris, ils restaient aveugles au défaut.

### `sejours` exige `write`, alors qu'il ne fait que lire

Cette action renvoie le **nom des voyageurs** et leurs dates de séjour. En
`read`, un membre `avis: read` / `reservations: none` aurait obtenu la liste
nominative des occupants d'un bien — une donnée que son profil lui refuse partout
ailleurs. **Un domaine ne doit pas en ouvrir un autre.** Elle ne sert qu'au
formulaire de saisie, déjà réservé à `write` : rien n'est perdu.

### Saisie manuelle

`provider = 'manuel'`, `source ∈ {sms, email, oral}`, identifiant **UUID** — deux
voyageurs peuvent dire la même chose, une empreinte du contenu les confondrait —
avec garde anti-double-clic au formulaire. Ni note ni tags : c'est ce qui envoie
la classification **directement à l'étage 2**, le texte étant le seul signal.

Classification **au fil de l'eau** : l'hôte voit le verdict tout de suite. Un
échec n'est pas bloquant, `ai_analyzed_at` reste null et le cron reprend.
`classerUnAvis` est partagée par le cron et la saisie : mêmes gardes.

Le rattachement à un séjour est optionnel. Un séjour d'un **autre bien** ne
rattache rien et ne bloque pas : l'avis est saisi sans ancrage plutôt que perdu,
mais il n'emprunte pas des dates qui ne le concernent pas.

### Pièges rencontrés, et pourquoi ils comptent

- **`apiCall` LÈVE**, il ne renvoie pas `{ error }`. Traiter son retour comme un
  objet d'erreur donnait une page blanche au premier 403 — le cas **normal** d'un
  membre au périmètre restreint, pas un cas limite. Un test vérifie désormais que
  chaque appel est **dans** un bloc `try` (et non qu'il existe autant de `try`
  que d'appels : trois `try` placés n'importe où auraient suffi).
- **Une date peut être reportée en silence.** `'2026-02-30'` est acceptée par
  `new Date()` puis devient le 2 mars : donnée fausse dans le cœur, jamais
  signalée. La date reparsée est comparée à la saisie.
- **Une date de forme valide peut être impossible.** `'2026-13-45'` passe un
  regex `\d{4}-\d{2}-\d{2}`, puis `new Date().toISOString()` lève un
  `RangeError` : 500 au lieu de 400, et l'appelant croit à une panne serveur
  alors que c'est sa saisie. La validité est vérifiée, et le handler porte un
  filet global comme `api/menages.js`.
- **Une panne n'est pas une absence** : l'erreur de la requête « biens » était
  jetée, la page annonçait un succès en affichant « Bien inconnu » sur tous les
  avis, filtre et formulaire vides.
- **Les biens sans `provider_property_id`** (créés mais pas encore provisionnés)
  sont écartés : ils produisaient une `<option value="">` que le formulaire
  refusait après l'avoir présentée comme choisie.
- **Les helpers sont posés sur `window` AVANT les `await`** : posés après, une
  exception de `renderSidebar` les laissait indéfinis alors que
  `DOMContentLoaded` se déclenchait quand même.
- **Un double de test doit porter TOUTES les clés de la vraie table.** Le double
  de `ota_reviews` ignorait `user_id` : retirer `.eq('user_id', …)` de l'endpoint
  — la défense principale, la service key contournant la RLS — laissait les
  quatre tests de lecture au vert.

## 9. Signalements détectés dans la messagerie (lot 6)

Un voyageur a écrit : « **je ne voulais pas le marquer sur Airbnb** mais vous
devriez contrôler un peu le travail de femme de ménage […] dans la limite
inférieure de l'acceptable ». Cette phrase n'existe **nulle part ailleurs** :
ni tag OTA, ni note, ni avis public. C'est la justification du lot, et elle est
plus forte que n'importe quel argument théorique.

**Sur 70 jours de messagerie réelle : 5 signalements**, contre **1 seule
remarque sur 70 avis couvrant deux ans**. La messagerie est, de loin, la source
la plus riche sur la propreté — l'inverse de la hiérarchie qu'on avait supposée
en ouvrant le chantier.

### Pas d'étage 1, et c'est mesuré

Un message n'a ni tag ni note : aucune règle déterministe n'est possible. Et un
pré-filtre lexical serait **dangereux** — sur les données réelles il remonte
25 messages dont **19 faux positifs** (« fournissez-vous draps et serviettes ? »,
« nous avons vidé les poubelles ») et raterait les formulations indirectes.
À ~5,5 entrants/jour, tout classer coûte quelques centimes par mois.

Les quatre exclusions du prompt viennent **chacune** d'un faux positif constaté,
pas d'une précaution théorique. Résultat du rattrapage : **359 messages,
5 détections, 0 faux positif**.

### La validation humaine est la garantie centrale

Une détection naît en `statut = 'detecte'`, s'affiche avec un bandeau
« Détecté dans un message · À confirmer avant d'être compté », et n'entre dans
**aucun** indicateur avant confirmation. Aucun reproche ne parviendra à la
prestataire sans que l'hôte l'ait validé.

⚠ **L'écriture est en `DO NOTHING`, pas `DO UPDATE`.** `versLigne` pose toujours
`statut: 'detecte'` : avec un upsert classique, retraiter un message repassait
une détection **confirmée** en attente et faisait **réapparaître** une détection
ignorée, que l'hôte ne pouvait plus écarter. Le retraitement n'est pas théorique
— un échec en milieu de lot fait rejouer les messages déjà traités. Ce que le
modèle dirait de différent à une seconde lecture n'a aucune valeur face à une
décision humaine déjà prise.

### La file : ni gel, ni perte silencieuse

Le curseur est **global** (`cron_logs.messages_classify_cursor`), contrairement
au marqueur par ligne des avis (`ai_analyzed_at`). Cette différence a coûté deux
correctifs successifs, chacun créant le défaut inverse :

1. `continue` sur échec → le curseur avançait, le message était **perdu
   définitivement**. Quatre l'ont été au rattrapage.
2. `break` sans avancer → la file **gelait pour toujours**. Un message que le
   modèle ne sait pas traiter — citation trop longue tronquée par `max_tokens`,
   donc JSON invalide — rejouait le même lot toutes les heures, et aucun message
   postérieur n'était jamais analysé. C'est ce que `REVIEW.md` règle 3 interdit.

**La bonne réponse est un compteur d'échecs consécutifs borné** (3), stocké dans
`total_messages` de la ligne curseur. Au troisième, le message est sauté **et
signalé**. Et `dernierTraite` conserve le dernier **succès** : jeter le travail
déjà fait du lot était précisément ce qui rouvrait la porte au retraitement.

**Curseur sur `created_at`, jamais `sent_at`** : `created_at` est la date
d'insertion, monotone, donc un message importé tardivement est vu.

**Les messages sortants ne sont jamais analysés** — analyser nos propres
réponses produirait des détections sur nos mots.

### Une panne n'est pas une absence — trois fois

La lecture du bien ignorait `error` : un 503 transitoire passait pour « bien
inconnu », le curseur avançait, la détection était perdue — et le cache
mémorisait le `null` pour tout le lot. Idem sur `bookings_snapshot`, où une panne
gravait une détection **sans ancrage de séjour** alors que le schéma prévoit une
résolution tardive. L'écriture ratée perdait aussi la détection. Les trois
suivent maintenant la même règle : **on ne dépasse pas ce qui n'a pas été
traité**.

`sans_bien` remonte dans les erreurs du cycle : un compte dont les
`property_id` ne résolvent jamais perdrait 100 % de ses détections sans un mot.

## 10. Clôture du chantier — bilan des lots 1 à 6

**Chantier clos le 3 septembre 2026**, Beds24 compris (§11) — la question qui
restait ouverte a été tranchée par la doc officielle le jour même.

### Ce qui existe

| lot | livré |
|---|---|
| 1 | table `ota_reviews` (cœur), schéma tiré de la sonde réelle |
| 2 | poll quotidien Channex → 70 avis, idempotent |
| 3 | webhook `updated_review` sur le 2ᵉ webhook, writer partagé avec le poll |
| 4 | classification propreté en deux étages, règle avant IA |
| 5 | page `/avis`, saisie manuelle (SMS / email / oral) |
| 6 | détection automatique dans les messages entrants, avec validation humaine |
| 7 | poll Beds24 des avis Booking.com — 93 avis, Airbnb hors de portée de l'API |

### Les chiffres finaux

- **168 entrées dans le cœur** : **93 Beds24** (Booking.com), **70 Channex**
  (68 Airbnb, 2 Booking.com), **5 détections en messagerie**. Couverture de
  septembre 2023 à août 2026.
- **17 remarques de propreté confirmées**, dont **5 validées à la main depuis la
  messagerie** — le circuit de validation humaine a donc fonctionné en
  conditions réelles, sur des signalements qu'aucune autre source ne portait.
  Décomposition : 11 Beds24, 1 Channex, 5 messagerie.
- **Couverture Booking.com complète sur les trois biens.** Les avis Airbnb des
  deux biens Beds24 restent hors de portée : l'API ne les expose pas (§11), ils
  viendront avec la migration Channex de ces biens.
- **1 seule remarque de propreté** dans ces 70 avis — et elle venait du **retour
  privé** d'un avis noté 10/10 avec quatre tags positifs (« la bouilloire n'était
  pas du tout propre »). Ni la note ni les tags ne l'auraient révélée.
- **359 messages entrants** analysés, **5 détections, 0 faux positif**, toutes
  rattachées à leur séjour.
- **11 avis sur 70** rattachés à une réservation — limite structurelle assumée
  (§4). Les messages, eux, se rattachent presque toujours.
- Coût mesuré : **418 tokens d'entrée, 45 de sortie** par appel. Quelques
  centimes pour tout l'historique, moins d'un centime par mois en croisière.

### Les trois leçons qui valent au-delà de ce chantier

**1. Un double de test doit modéliser la TABLE, pas la ligne attendue.**
Quatre fois dans ce chantier, un double trop permissif a laissé passer un défaut
réel. Le cas le plus instructif : tolérer l'absence d'un filtre
(`profile_id == null` → on renvoie quand même) ne suffisait **pas** — en base,
une requête sans filtre ne rend pas *rien*, elle rend **la première ligne
venue**. Il a fallu ajouter une **ligne leurre** très permissive à côté de la
ligne attendue pour que retirer le filtre fasse enfin échouer la suite. Résultat
mesuré : de 0 à 12 tests en échec sur la même mutation.

**2. Un extrait de modèle se vérifie contre le texte — mais pas au caractère
près.** `texte.includes(extrait)` rejetait **4 citations légitimes sur 5** pour
de simples écarts d'espaces. `lib/extrait-verifie.js` rend la portion du **texte
d'origine** et ne tolère que les espaces : une reformulation ou une concaténation
de passages non contigus reste rejetée — cas vérifiés sur les données réelles.
Le contrôle doit être strict sur les **mots**, souple sur la **forme**.

**3. `DO NOTHING` dès qu'une décision humaine est en jeu.** Un upsert qui
réécrit toutes les colonnes annule silencieusement une validation. La règle :
une relecture automatique ne prime jamais sur une décision prise par une
personne.

### Ce que les données ont démenti, à chaque lot

Le chantier a été conçu sur des hypothèses que les mesures ont retournées :
`reply` est un objet vide et non une chaîne ; les échelles de notes ne coïncident
pas entre OTA ; `provider_msg_id` manque sur un tiers des messages ; et surtout,
**la messagerie s'est révélée cinq fois plus riche que les avis** sur la
propreté. Aucune de ces corrections n'aurait été trouvée sans confronter le code
aux données réelles avant de le déclarer fini.

## 11. Beds24 — tranché, et l'erreur d'étape 0 corrigée

**`GET /channels/booking/reviews` EXISTE.** L'étape 0 l'avait déclaré absent :
**la sonde testait `/review` au singulier**. Source de la correction :
documentation officielle Beds24, vérifiée par le product owner le
3 septembre 2026.

### Le piège qui avait produit la fausse conclusion

```
400  /channels/booking/reviews          ← existe, valide ses paramètres
200  /channels/booking/reviewsXYZ  null ← chemin INEXISTANT
```

**Sous `/channels/`, un chemin inexistant répond `200 null`, pas 404.** C'est
exactement ce qui avait trompé l'étape 0. Le témoin négatif — appliqué côté
Channex, oublié ici — est ce qui distingue « l'API ne l'expose pas » de « je
n'ai pas trouvé le bon chemin ». **Ne jamais conclure à l'absence d'un endpoint
sans avoir vérifié ce que rend un chemin volontairement faux.**

`from` est **obligatoire** : sans lui, `400 Invalid data` quels que soient les
autres paramètres. Le jeton doit porter le scope `read:channels`.

### ⚠ Booking.com seulement — limite d'API, pas choix produit

La doc officielle expose `GET /channels/booking/reviews` mais **aucun équivalent
Airbnb** : côté Airbnb, seuls `users`, `listings` et un POST d'actions existent.
**Les avis Airbnb des biens Beds24 n'entreront dans le cœur qu'à la migration
Channex de ces biens.** Source : documentation officielle Beds24, vérifiée le
3 septembre 2026.

### Volume et structure

**93 avis** — 24 sur La bulle, 69 sur Cœur de vie 23, de septembre 2023 à
août 2026. Plus que les 70 avis Channex.

Deux pièges du format, tous deux mesurés :

- **`content` est un OBJET** — `{headline, positive, negative, language_code}` —
  et vaut `null` dans 29 cas sur 93. Écrit tel quel dans une colonne `text`, il
  aurait donné « [object Object] » : le même piège que le `reply` de Channex,
  qui avait produit 68 réponses fantômes.
- **`created_timestamp` n'est ni ISO ni fuseau** (`2026-06-19 12:34:53`). Traité
  comme UTC explicitement, plutôt que de laisser le moteur deviner selon la
  machine qui exécute le cron.

### L'asymétrie du seuil porte sur le PROVIDER, pas sur l'OTA

Mesure décisive : chez **Beds24**, `review_score` et les catégories sont toutes
sur 10 et la moyenne des catégories colle au score global (9 pour 9,2 ; 10 pour
10). Chez **Channex**, le même Booking.com donnait un overall de 1 avec des
catégories à 2.5.

**L'incohérence vient donc de Channex, pas de Booking.com.** Le seuil
`clean ≤ 6` s'applique à Beds24/Booking et à Airbnb ; il reste exclu pour
Channex/Booking. C'est pourquoi la condition regarde le **provider** — «
harmoniser » sur l'OTA réintroduirait le pari qu'on refuse.

### Résultats du premier poll réel

**93 lus, 93 écrits, 0 erreur, 17 rattachés à un séjour.** Classification :
**11 remarques, 10 positifs, 72 non évoquée**, avec 17 extraits cités.

Les **5 avis notés `clean ≤ 5`** sont tous classés `remarque`, dont deux qui
n'ont **aucun texte** — la note seule suffit, et c'est précisément ce que
l'étage 1 apporte ici.

**La consigne multilingue a été validée sur le terrain** : un extrait espagnol
est cité **non traduit** — « Las camas están sin hacer, te dejan las sábanas (en
nuestro caso unas estaban rotas) ». Sans elle, le modèle aurait traduit et le
contrôle de citation aurait rejeté l'extrait : verdict correct, citation perdue.

### Deux défauts que seul le passage réel a révélés

- **`provider` manquait au `select` de la file de classification.**
  `echelleFiable()` recevait `undefined`, donc le seuil ne s'appliquait
  **jamais** : trois avis notés 2.5 et 5 en propreté passaient pour
  « rien_signale ». Aucun test unitaire ne pouvait le voir — il a fallu lire le
  SQL réel. Un test vérifie désormais les colonnes du select.
- **Le poll s'en remettait à « un rattrapage commun » qui n'existe pas.** La
  passe séparée avait été retirée au lot 2. Résultat : **0 avis rattaché sur 93**
  alors que 17 l'étaient. La résolution se fait maintenant à l'ingestion, comme
  côté Channex. Supposer un mécanisme au lieu de le vérifier : le chantier l'a
  payé trois fois.

### Dépendance à connaître

Beds24 **honore `propertyId`** sur cet endpoint — vérifié par le split réel
(24 avis sur La bulle, 69 sur Cœur de vie 23). Ce n'est pas le cas partout :
`/bookings` oblige à refiltrer côté client. Les payloads d'avis ne portent pas
de `propertyId`, donc **aucun filtre de repli n'est écrivable** : si Beds24
changeait ce comportement, les avis seraient écrits sous le bien courant de la
boucle. À surveiller si le split cesse de correspondre à l'interface.

### Ce que cet historique vaut pour la fiche prestataire

**Régina est la femme de ménage de La bulle et de Cœur de vie 23 depuis le
début** (fait établi par le product owner). Les remarques de propreté de ces deux
biens, 2023-2026, concernent donc son travail, et l'historique pourra lui être
rattaché **rétroactivement** — lot du chantier prestataires.

⚠ **Cette exception ne devient pas la règle.** Tout ménage futur se rattache par
`menage_event` : une seconde femme de ménage arrive, et seul le lien au ménage
précis dira qui a préparé quel séjour. Rattacher « au prestataire du bien »
attribuerait à l'une le travail de l'autre dès la première semaine.
Détail : `docs/specs/spec-prestataires-menage.md` §6.

### État du cœur

**168 avis** au total : 93 Beds24, 70 Channex, 5 détections en messagerie.


## 12. `ratioProprete` — la fonction partagée

`lib/stats-avis.js`. **Deux écrans l'appellent, aux destinataires différents** :
`/avis` côté hôte, et la fiche prestataire. Ne pas la dupliquer — deux chiffres
calculés différemment pour la même chose finiraient par se contredire, et c'est
celui montré à la prestataire qui perdrait sa crédibilité.

```js
ratioProprete(sb, {
  userId,          // OBLIGATOIRE — sans lui, rien n'est compté et aucune requête n'est émise
  periode,         // '15j' | '30j' | '6mois' | 'toujours'.  Défaut '30j' ; une clé
                   // inconnue y retombe (élargir en silence serait pire)
  refs,            // null = tous les biens du compte | [] = AUCUN | ['209413', …]
  menageEventIds,  // null = tous | [] = AUCUN | ['uuid', …]  ← la fiche prestataire
  maintenant       // horloge injectable
})
→ { total, positif, remarque, rien_signale, non_analyses, periode, depuis, erreur? }
```

**Quatre invariants, chacun vérifié par mutation :**

1. **`user_id` toujours filtré.** Le cron et les endpoints tournent en service
   key : la RLS ne les protège pas, ce filtre est la seule défense.
2. **`statut = 'confirme'` seul.** Une détection en attente n'est pas un fait :
   la compter reviendrait à reprocher à la prestataire quelque chose que l'hôte
   n'a pas validé.
3. **`[]` n'est pas `null`.** Un tableau vide veut dire « aucun » et rend zéro,
   sans même émettre de requête. Les confondre montrerait à un membre au
   périmètre vide — ou à une prestataire sans ménage rattaché — les chiffres de
   tout le compte.
4. **Une panne n'est pas zéro.** Elle rend `erreur: true` plutôt que des
   compteurs à zéro, qui se liraient comme un résultat.

Un avis **non analysé** est compté dans `non_analyses`, jamais dans
`rien_signale` : le ranger là ferait croire que la question a été tranchée.

**Ce que la fonction ne fait PAS** : décider de ce qui est montré à qui. Ce
filtre appartient à l'appelant — pour la prestataire,
`docs/specs/spec-prestataires-menage.md` §6.

### L'affichage

Sélecteur de période mémorisé en `localStorage` (`avis_periode`), défaut 30 jours,
avec repli silencieux si le stockage est indisponible — c'est un confort
d'affichage, pas une donnée du compte. Le ratio est rendu par deux icônes SVG,
pouce haut et pouce bas : **pas d'emoji**, dont le rendu dépend de la police du
système.

Les avis portent une **étiquette d'origine** colorée — Messagerie, Avis Airbnb,
Avis Booking, SMS, Email, De vive voix. Elle dit d'où vient l'avis, pas ce qu'il
vaut : une détection en messagerie et un avis public n'ont ni la même fiabilité
ni le même statut, les confondre visuellement ferait lire l'une pour l'autre.

## 13. Chantier clos — 3 septembre 2026

**Sept lots, de la table au signalement automatique.** Ce qui existe :

| | |
|---|---|
| **Sources** | Channex (poll quotidien + webhook `updated_review`), Beds24 (poll quotidien, Booking.com), messagerie (détection horaire), saisie manuelle (SMS / email / oral) |
| **Cœur** | `ota_reviews` — un writer par source, une contrainte d'idempotence, jamais deux entrées pour un même avis |
| **Classification** | deux étages : règle déterministe sur les tags et les notes, Haiku sur ce qu'elle ne tranche pas |
| **Humain** | validation des détections, requalification définitive des verdicts |
| **Affichage** | `/avis` — étiquettes d'origine, badges de propreté, extraits cités, ratio sur période |
| **Partagé** | `ratioProprete` — la fiche prestataire la consommera telle quelle (§12) |

### Ce que ce chantier a coûté, et ce qu'il faut en retenir

**Onze reviews, et chacune a trouvé au moins un défaut réel** dans du code qui
passait les tests. Trois enchaînements où le correctif d'un constat en a créé un
autre — `register` (chemin validé, hôte libre), la file des messages (`continue`
qui perdait, puis `break` qui gelait), et le verdict humain (garde en lecture,
puis TOCTOU à l'écriture). **À chaque fois, c'est la re-review imposée qui a
rattrapé le second trou.**

**Le motif dominant, cinq fois : un double de test trop permissif.** Le code
était juste ; rien ne l'empêchait de cesser de l'être. La leçon la plus
coûteuse : **tolérer l'absence d'un filtre ne suffit pas** — en base, une requête
sans filtre ne rend pas *rien*, elle rend **la première ligne venue**. Il a fallu
une ligne leurre pour que la mutation morde enfin.

**Et systématiquement, ce sont les données réelles qui ont tranché**, pas le
raisonnement : `reply` objet vide (68 réponses fantômes), échelles de notes
incohérentes chez un provider et pas chez l'autre, `provider_msg_id` absent d'un
tiers des messages, quatre extraits sur cinq perdus pour un écart d'espaces,
`provider` manquant d'un `select` — invisible en test, révélé au premier passage
sur 93 avis. **Aucun de ces défauts n'aurait été trouvé sans confronter le code
aux données avant de le déclarer fini.**

### Règles nées de ce chantier

- `REVIEW.md` **règle 11 durcie** : une donnée client qui désigne une ressource
  ne se valide pas, elle ne s'utilise pas.
- `REVIEW.md` **règle 12** : une sonde sur une API tierce est en lecture seule.
- **Jamais de donnée inventée dans le cœur** — appliqué au refus d'approximer une
  date de séjour, puis au refus de reconstituer des `menage_events` historiques.

### La suite

La fiche prestataire consomme `ratioProprete` avec `menageEventIds`, et n'affiche
de l'extrait que ce que `spec-prestataires-menage.md` §6 autorise : l'extrait
seul, étiqueté « retour privé » quand il en vient, jamais le nom du voyageur,
coupé par `self_view_reviews`.

## 14. Une carte par séjour — recette du 7 octobre 2026

Retours de Thierry sur la page `/avis` en production, diagnostic fait en lecture
seule le 8 octobre 2026, décisions de Thierry du même jour.

### Ce que les données ont montré
- **Les avis « 0/10 » sans texte ne sont pas des coquilles** : 24 avis Airbnb
  marqués `is_hidden` (août à octobre 2026), déposés par le voyageur et cachés
  par Airbnb tant que l'hôte n'a pas évalué (double aveugle). Ils gonflaient le
  total (688 au lieu de 664) et entraient à 0 dans la moyenne. La page faisait
  en plus sa moyenne sur les 500 premières lignes reçues : 9,0 affiché, **9,57**
  réel (Airbnb 9,72, Booking 8,72).
- **« ménage : test »** : un profil prestataire de test (3 septembre 2026,
  désactivé) resté sur 13 ménages passés de Colomiers.
- **Guillem Cristofol** : deux réservations Airbnb distinctes (21-22 et
  22-23 septembre), pas un doublon.
- **Deux évaluations publiées appellent le voyageur « hôte »** (Angela, Cœur de
  vie 23 ; Mickaël, La bulle, qui parle aussi de « futurs propriétaires »).
  Elles sont en ligne chez Airbnb : se corrigent à la main là-bas.

### Ce qui change
- **Une carte par séjour** (`lib/avis/cartes.js`, action `cartes`,
  `core/avis/cartes.js`) : en tête voyageur, bien, dates, plateforme,
  prestataire ; « Son avis » (note, texte, classement propreté — le menu seul
  au droit d'écriture, le badge seul sinon, jamais les deux) ; « Notre avis »
  (texte, statut, origine). Remplace la liste des évaluations
  (`core/avis/liste-evaluations.js`, supprimé).
- **Trois sections** : en attente de notation (triée par délai restant),
  récents (20 jours), anciens (repliée, lue à l'ouverture). Une évaluation hors
  délai s'affiche « expirée » dans Anciens et sort de « vous attendent ».
- **L'avis masqué** s'affiche « avis déposé, masqué par Airbnb jusqu'à votre
  évaluation », hors compteur et hors moyenne (`lib/stats-avis.js` :
  `is_hidden = false` dans le ratio, `noteMoyenne` paginée sur toute la
  période — la même fonction sert la fiche prestataire).
- **L'origine de notre avis** : colonne `guest_evaluations.origine_texte`
  (migration `2026-10-08-avis-origine-texte.sql`), décidée à la publication
  (`lib/avis/origine.js`) : `humain` (le texte envoyé diffère de celui en
  base), `ia_valide`, `ia_auto`, `ailleurs`. Avant la colonne : rattrapage par
  `scripts/rattraper-origine-avis.js` — publiée par un profil → `ia_valide` ;
  sans profil, indécidable → « rédigé par l'IA » seul. Sans la migration,
  l'écriture est rejouée sans la colonne, jamais perdue.
- **La consigne de l'IA** (`lib/avis/redaction.js`) : le voyageur n'est jamais
  « hôte », jamais « propriétaires », formulations neutres (le genre n'est
  connu nulle part : jamais déduit du prénom), 2 à 3 phrases, ouverture tirée
  au sort, au moins un mot-clé de l'hôte, rien d'affirmé hors des points cochés.
  Vérifié **après coup** en français et en anglais (hôte, propriétaire, genre) :
  un texte fautif est réécrit une fois avec la raison, puis rendu à l'hôte.
- **Le bouton ☰** ne recouvre plus le titre : `.topbar` laisse sa place au
  bouton sous 768 px (`components/sidebar.js`, règle commune).

### Sécurité, inchangée
La carte d'un avis seul ne montre le voyageur et les dates qu'au droit
`reservations` (même règle que `list`) ; une carte qui porte une évaluation les
montre, comme la liste des évaluations le faisait. Même périmètre par bien,
même garde `avis: read`.

### Review de ed445b2 (aucun constat de sécurité)
Corrigé : les contrôles IA refusaient des textes justes (le verbe *to host*,
« aux hôtes », le « il » impersonnel) ; le nettoyage du profil « test » aurait
violé `menages_accepted_a_un_porteur` (un ménage `accepted` doit avoir un
porteur : `--statut=completed|unassigned` est exigé) ; une prestataire qui
publie est dite telle (`ia_presta`) ; un échec de publication passe devant tout
et n'expire pas ; le délai se juge à l'instant (plus de « -0 jour ») ; le lien
explicite de l'évaluation prime sur la réservation de l'avis ; sans le droit
`reservations`, ni le nom, ni les dates, ni la prestataire, ni l'identifiant de
réservation ne sortent, et nom et dates ne sont même pas lus ; une liste
tronquée le dit.

**Dettes notées :**
- la période ne filtre que les compteurs, plus la liste : les sections sont
  temporelles (20 jours, anciens) par décision de Thierry, mais le sélecteur se
  lit encore comme un filtre de liste ;
- les compteurs lisent la colonne `is_hidden` normalisée (champ absent = visible),
  la carte lit le brut strictement : un avis Airbnb sans `is_hidden` dans son brut
  s'afficherait masqué tout en comptant ; la liste PWA de la prestataire ne filtre
  pas les masqués ;
- les actions `list` et `evaluations` n'ont plus d'appelant à l'écran ; leur
  test « chaque colonne est affichée » ne prouve plus grand-chose ;
- la règle `.topbar` du ☰ touche toutes les pages : vérifiée à l'œil sur Avis
  seulement ;
- la garantie V2 (`tests/v2-marche-aucune-ecriture-calendrier.test.js`) ne
  regarde plus que les zones V2 : un futur fichier V2 hors de ces préfixes
  passerait sans contrôle.

### Échéance et avis visible — recette du 9 octobre 2026
**Constat.** Julien Darmon (départ 13 septembre) : son avis était lisible et la
page affichait « 5 jours restants ». Neuf évaluations nées de l'objet Channex
(départs du 12 au 28 septembre) portaient son `expired_at` (réception + ~30
jours) au lieu de l'échéance d'Airbnb (départ + 14 jours) ; les évaluations
nées au départ (`naitreAuDepart`, depuis le 30 septembre) étaient justes.

**Règles (décisions de Thierry).**
1. Avis du voyageur visible + notre avis non publié = évaluation **expirée** :
   bouton retiré, hors « En attente de notation » (`lib/avis/cartes.js`) ; la
   publication est refusée et écrit `expiree` (`api/avis.js`,
   `evaluationPublier` — l'auto-validation passe par là).
2. L'échéance d'une évaluation née de l'objet est **réception + 14 jours**
   (l'objet arrive au départ), la plus proche avec celle de Channex
   (`lib/avis/naissance.js`).
3. L'auto-validation ne vise jamais une évaluation fermée : échéance juste
   (elle désarme à l'échéance) et refus de publication si l'avis est visible.

Réparation des évaluations déjà nées : `scripts/corriger-echeance-avis.js`
(à blanc par défaut).
- **Review de 1ad5881 (aucun constat de sécurité)** : un `echec_publication`
  n'est **jamais** passé en `expiree` (ni par la publication, ni par le script)
  — notre avis est peut-être parti, et c'est justement ce qui a révélé celui du
  voyageur ; seule la relecture chez le provider tranche. « Visible » exige une
  note ou un texte (`voyageurAEcrit`, même preuve que le rangement). Un avis
  visible **avant** réception + 14 jours range en `evaluee_ailleurs` (l'hôte a
  évalué sur Airbnb), après en `expiree`. Le script arrête tout sur une lecture
  en échec. Limite : un objet reçu longtemps après le départ (rattrapage) donne
  une échéance trop tardive, bornée par celle de Channex.

---

## §12 — La note globale : sur 5, convertie et arrondie à un seul endroit (20 octobre 2026)

**Décision de Thierry**, après la recette de la liste V5 des logements :

> « Tout sur 5. Les notes Booking (/10) sont divisées par 2 avant la moyenne,
> pondérée par le nombre d'avis de chaque canal. Affichage : "4,8 / 5 · 336
> avis". Un arrondi à une décimale, jamais d'arrondi intermédiaire. Même règle
> partout où une note globale s'affiche (accueil, /avis). »

### Ce que la mesure dit des échelles

Relevé du 20 octobre 2026 sur les 702 avis de production, en lecture seule :

| source | notes | min | max | au-dessus de 5 |
|---|---|---|---|---|
| channex / airbnb | 598 | 0 | 10 | **563** |
| beds24 / booking | 94 | 3 | 10 | 90 |
| channex / booking | 5 | 1 | 10 | 3 |

Airbnb note ses séjours **sur 5 étoiles**, mais livre la note **déjà ramenée sur
10** : 563 notes sur 598 dépassent 5, ce qui est impossible sur une échelle à 5,
et les catégories d'un séjour parfait valent 10. **Les deux canaux sont stockés
sur la même échelle** — « diviser Booking par 2 mais pas Airbnb » afficherait des
notes Airbnb à 9,8 sur 5.

Le cœur ne normalise rien à l'ingestion, et c'est voulu (migration
`2026-09-02-ota-reviews` : « convertir ici graverait l'erreur dans le cœur »).
La mise à l'échelle est un calcul d'app, et elle vit dans **`lib/avis/echelle.js`**.

### Les deux défauts fermés

**1. Le double arrondi.** `noteMoyenne` arrondissait la moyenne sur 10, puis
l'écran divisait par 2 et arrondissait encore. Mesuré sur la production :
Colomiers, 653 points sur 69 avis = 9,4638 sur 10, soit exactement **4,732 sur
5** — affiché **4,8**, alors que la valeur juste est **4,7**.

**2. L'objet d'avis vide.** La population était « une note non nulle »
(`.not('overall_score','is',null)`), ce qui laissait passer les **zéros**.
L'objet Channex naît au départ, caché et vide. S'il arrive **révélé et vide**,
la ligne porte `is_hidden: false` et `overall_score: 0`, et entrait à 0/10 dans
la note. Ce qui ferme le cas, c'est `microSurCinq` et son **`v > 0`** — pas un
filtre de population.

⚠ **Cette ligne disait qu'Airbnb révèle l'objet au bout de 14 jours « même si
le voyageur n'a rien écrit ». La mesure du 18 novembre 2026 dit l'inverse** :
sans avis écrit, l'objet **reste masqué** (42 cartes au-delà de 14 jours sur les
4 biens ; deux départs vérifiés sur les commentaires publics de La bulle, absents
alors que l'avis voisin y est). C'est ce qui fonde « Pas d'avis du voyageur »
(spec avis-v5 `spec-refonte-ui-v5-lot-avis.md` §11). La garde `v > 0` reste :
elle ne coûte rien.

⚠ **CE N'EST PAS `voyageurAEcrit`, et cette ligne a dit le contraire pendant
une journée.** La première version appelait bien ce prédicat (« une note > 0
OU un texte »), et la revue l'a mesuré **inerte** : la requête force déjà
`is_hidden = false`, donc sa première condition ne mord jamais ; une note > 0
passe quel que soit le texte, et une note <= 0 est de toute façon écartée par
`microSurCinq`. Le retirer ne faisait rougir aucun test, et il obligeait à
rapatrier **deux colonnes de texte** — un millier de lignes par page. Il a donc
été retiré du code le jour même ; cette phrase, elle, était restée. La
corriger est le genre de dette que `rotation-secret-webhook.md` a déjà coûtée
au dépôt : un document qui affirme le contraire du code se fait implémenter.
Là où le prédicat compte vraiment, c'est dans `lib/logement/lecture.js`, qui
calcule un **total** d'avis : un objet vide y fausserait le compte, et
`microSurCinq` ne le verrait pas.

⚠ **Les 33 zéros d'Airbnb en production sont exactement les 33 avis masqués** :
le cas est réel, le chemin tourne tous les jours, et zéro ligne est concernée
aujourd'hui.

### L'arrondi se fait en entiers

Avec des flottants, l'arrondi d'un ex æquo à `.x5` dépendait du **nombre
d'avis** : pour une population dont la moyenne exacte vaut 4,85, le calcul
rendait 4,9 à n=1, 4,8 à n=20, 4,9 à n=100, 4,8 à n=332. **Un avis de plus,
identique aux autres, faisait bouger la note de 0,1.** La somme se fait en
micro-unités entières — exacte pour toute note multiple de 0,000002, donc pour
toutes les notes réelles — et la règle de demi est écrite : **au plus proche, le
demi vers le haut**.

### Avant / après, mesuré sur la production

Les deux implémentations réelles jouées côte à côte (celle de `main` extraite
par `git archive`, celle de la branche), sur les quatre périodes et bien par
bien :

| période | bien | avant | après |
|---|---|---|---|
| toujours | **Colomiers** | **4,8 / 5** · 69 avis | **4,7 / 5** · 69 avis |
| toujours | les trois autres, et le compte entier | inchangé | inchangé |
| 15 j / 30 j / 6 mois | tous | inchangé | inchangé |

**Un seul chiffre bouge, et c'est l'arrondi.** Le nombre d'avis est identique
partout (664 → 664) : aucun objet vide en production aujourd'hui — le correctif
ferme le chemin, il ne répare pas un dégât existant.

### Ce qui change à l'écran

- `/aujourdhui` : la note du compte et celle de chaque bien ne sont plus
  divisées par l'écran ; `noteSur5` a été **retirée** de `shared/aujourdhui.js`.
- `/avis` : la tuile affiche « **4,8** — note moyenne **sur 5** » là où elle
  affichait « 9,6 — note moyenne sur 10 ».
- `/logements` (lot V5) : « ★ 4,9 / 5 · 336 avis ».

Les endpoints descendent `note_sur_5` et **plus `moyenne`** : un champ sur 10
qui subsisterait inviterait un écran à le rediviser, et c'est exactement le
défaut refermé ici.

### Ce qui reste différent d'un écran à l'autre, et pourquoi

L'accueil lit la note des **30 derniers jours** (`periode=30j`) ; la liste des
logements lit **tous** les avis du logement. Les deux sont justes et ne mesurent
pas la même chose — un même bien peut afficher « 5,0 / 5 · 2 avis » sur
l'accueil et « 4,9 / 5 · 336 avis » sur sa carte. À trancher si l'écart gêne.

## 15. `notes` — les deux nombres de l'accueil, sans les cartes (20 octobre 2026)

**Trois actions lisent les mêmes avis, et il faut savoir laquelle appeler.**

| action | ce qu'elle rend | ce qu'elle coûte |
|---|---|---|
| `cartes` | les cartes par séjour, les trois sections, les biens, le ratio **et** les notes | jusqu'à 5000 avis + 2000 évaluations + séjours + ménages, cartes assemblées **deux fois** |
| `list` | la liste des avis | une lecture paginée |
| **`notes`** | **`note_sur_5` et le nombre d'avis — global ET par bien** | **une lecture paginée de `ota_reviews`, quatre colonnes** |

⚠ **POURQUOI `notes` EXISTE.** `pages/aujourdhui` appelait `cartes` une fois
pour le compte **puis une fois par bien**, pour n'en garder que la note et le
nombre d'avis. Mesure de Thierry en production :
**4 appels, 10,7 s puis 3 × 4–5 s, environ 75 % des ~20 s** de la page. Tout le
reste — les cartes, les séjours, le ratio — était calculé puis jeté.
Détail et mesures : `docs/kb/performance.md` §4.5.

⚠ **ELLE REND `note_sur_5`, COMME `noteMoyenne`** (§12) : la conversion et
l'unique arrondi passent par `lib/avis/echelle.js`, en **micro-unités
entières**, et aucun écran ne redivise. Le groupement par bien somme ces
micro-unités, donc chaque avis pèse 1 — on ne moyenne **jamais** des moyennes
de biens, ce qui donnerait le même poids à un bien de 332 avis et à un bien
de 2.

⚠ **ET ELLE LIT EXACTEMENT LES MÊMES LIGNES QUE `noteMoyenne`, PAR
CONSTRUCTION.** `noteMoyenne` **est** la vue globale de `notesDuPerimetre` :
une seule requête (`requeteDesNotes`, bâtie sur `avisQuiComptent`), une seule
boucle, une seule branche d'erreur. Conséquence à dire en face : la parité
entre les deux est **structurelle**, donc un test qui les compare l'une à
l'autre ne prouve rien. Ce qui prouve : les chiffres écrits en clair dans les
tests, et `scripts/verifier-parite-notes.js`, qui compare au `noteMoyenne` du
**lot Avis** extrait par `git archive`.

⚠ **LE GLOBAL N'EST PAS LA SOMME DES BIENS AFFICHÉS.**
`ota_reviews.property_id_ref` est `text NOT NULL` **sans clé étrangère**
(`migrations/2026-09-02-ota-reviews.sql:27` ; seul `property_id` porte la FK).
Un re-keying Beds24 → Channex, un bien dont `provider_property_id` repasse à
NULL pendant une bascule, ou un bien supprimé laissent donc des avis dont la
référence ne désigne plus aucun bien du compte : ils comptent **au global** —
ils comptaient déjà dans l'appel global d'avant — et dans aucun groupe que
l'écran sache afficher. `scripts/verifier-parite-notes.js` les **signale sans
bloquer** : c'est une donnée réelle, pas une fuite de périmètre.
(Le garde `property_id_ref == null` dans `notesDuPerimetre` est une ceinture :
la colonne est `not null`, zéro ligne nulle en production.)

⚠ **LES GARDES SONT CELLES DE `cartes`, PAS UNE VERSION ALLÉGÉE.** Domaine
`avis` en lecture avec `compteDelegue`, périmètre appliqué **en SQL**, 403 pour
un bien hors périmètre, et un périmètre **vide** rend zéro — jamais « tous »,
qui donnerait à un membre révoqué le compte entier. Un endpoint rapide qui
garde moins n'est pas rapide, c'est une fuite.

**Une panne se dit** : la lecture en échec rend **503**, pas
`{ note_sur_5: null, notes: 0 }`, qui se lirait « aucun avis ». Et une lecture
**rognée** se dit aussi : le compte exact est demandé avec la première page,
dans la même requête, et `tronque` dit qu'on a lu moins que le total — une
page plus courte que demandée veut dire « fin des données », mais aussi
« `db-max-rows` a rogné », et les deux sont indistinguables sans total. Côté page, la tuile se masque — comme
avant. Ce qui change : c'était N+1 lectures indépendantes, c'est maintenant tout
ou rien. Assumé — une seule lecture, une seule vérité.

**`cartesLister` et la page `/avis` ne sont pas touchées.** `notes` est une
action de plus.

**Parité prouvée sur les données réelles** : `scripts/verifier-parite-notes.js`,
production du 20 octobre 2026, **28 comparaisons, 0 divergence**, 1570 notes
comptées de chaque côté, sur les quatre périodes. Sur « toujours » : global
**4,8/5 sur 664 avis**, Colomiers **4,7/5 sur 69**, La bulle 4,9/5 sur 332,
Cœur de vie 23 4,7/5 sur 244, Ofuro Futari 5/5 sur 19.
La référence est le `noteMoyenne` du **lot Avis** (`fix-note-globale-sur-5`),
extrait par `git archive` — pas l'état d'avant ce lot-ci, qui rendait encore
`moyenne` sur 10. Le script refuse de tourner si ce qu'il a extrait ne rend pas
`note_sur_5`, ou s'il contient déjà `notesDuPerimetre`.

⚠ **ET UN PIÈGE TROUVÉ EN ÉCRIVANT CE LOT, qui vaut pour tout le dépôt.**
`sb.from('t').eq(...).select(...)` **ne compile pas** : `from()` rend un
QueryBuilder qui n'expose que `select`/`insert`/`update`/`upsert`/`delete`, et
`eq` n'apparaît qu'**après** `select`. Écrit dans cet ordre, le code lève un
`TypeError` en production — pendant que les doubles de test, dont la chaîne
accepte tout dans n'importe quel ordre, restent **verts**.
`tests/stats-avis.test.js` porte désormais un double qui a la **forme** du vrai
client et refuse cet ordre.

## 16. La page `/avis` au socle V5 — 8 novembre 2026

Spec du lot et maquettes : `docs/specs/avis-v5/`. Ce qui change, et ce qu'il
faut savoir pour y toucher :

- **Un appel au chargement** : `/api/ecran/avis`. Il appelle `cartesLister` et
  `autoValidationLire` d'`api/avis.js` (exportés sous `module.exports.ecran`)
  **tels quels** : les gardes de périmètre ne sont écrites qu'une fois. Avant :
  trois appels `/api` et dix lectures Supabase du vieux socle, écran complet à
  4,8 s (production, compte de Thierry, 734 séjours).
- **« À traiter » remplace « En attente de notation »** et reçoit aussi les avis
  **détectés** dans un message. Une carte qui n'avait qu'une détection, sans
  évaluation, disparaît de Récents : elle n'avait rien d'autre à dire. Les
  détections des Anciens sont servies **même section fermée**
  (`anciens_a_traiter`, assemblées en mémoire, aucune lecture de plus).
- **Le cache navigateur ne garde jamais les cartes** : seulement les chiffres,
  les logements, les périodes et la publication automatique. Il ne connaît
  pas les droits et ne se vide qu'à la déconnexion.
- **La dernière lecture demandée gagne** (`monter` numérote ses lectures), et la
  page peut relire avant la première réponse (`surPret`).
- **Les textes passent par `t`** (I18n de la page). `TEXTES_FR` est le repli du
  module, et il doit rester **identique** à `fr.json` —
  `tests/avis-cartes-i18n.test.js` rougit sinon. Une origine que l'écran ne
  connaît pas garde le libellé envoyé par le serveur.
- **La photo du bien** vient de la liste `biens` de la réponse (`photo_url`),
  retrouvée par `carte.bien_ref`. Un bien archivé n'est plus dans cette liste :
  sa carte garde son nom, avec l'initiale à la place de la photo.
- **Les gestes ne changent pas d'endpoint** : corriger, confirmer, saisir et
  lister les séjours de la saisie passent toujours par `api/avis.js`, avec
  leurs gardes d'écriture.
- **`Server-Timing` compte les requêtes** par `lib/compte-requetes.js`
  (`AsyncLocalStorage` sur `fetch`), parce que l'appel d'écran réutilise des
  lectures qu'on ne peut pas compter une à une sans les réécrire.
- **Reste du lot** : l'étape 2 met les trois chiffres en résumé
  (`resume_bien_avis`, décision de Thierry du 8 novembre 2026), avec l'heure du
  calcul à l'écran. La fenêtre d'évaluation est restylée dans un lot à part.
## Notifications de l'hôte et de son équipe (PWA lot 2c-2, 9 novembre 2026)

Deux événements partent par le point d'envoi unique
(`lib/notifications/evenements-avis.js`, docs/kb/pwa.md §11.4), selon les
réglages de chaque personne qui a le domaine `avis` sur le bien :
- **Nouvel avis** — depuis `upsertAvis`, le writer unique : seulement un avis que
  l'écriture ajoute (lu avant), reçu depuis moins de trois jours, dix au plus par
  compte et par écriture ; une lecture ratée ne prévient personne. Le bien, la
  note sur 5 (la conversion de l'écran, `lib/avis/echelle.js`) et le canal —
  **jamais le nom du voyageur** (le domaine `avis` se délègue sans
  `reservations`), jamais le texte.
- **Avis révélé** — un avis Airbnb masqué ne prévient pas (l'objet naît au
  départ, masqué et vide, que le voyageur écrive ou non) ; quand il devient
  visible ET que le voyageur a écrit, une notification donne la vraie note. Un
  avis révélé vide ne prévient pas.
- **Évaluation du voyageur** — depuis `noterEtEnvoyer`, une fois par palier comme
  la tâche : la prestataire a rempli, J-5, J-1, puis le rappel et l'échec de la
  publication automatique. Formulation neutre (un membre en lecture seule la
  reçoit aussi). Le lien ouvre la fenêtre d'évaluation (`/avis?evaluer=`).


## 17. Les étoiles de propreté d'Airbnb comptent — 20 décembre 2026

Décisions de Thierry, spec `docs/specs/spec-avis-proprete-etoiles.md`. La
catégorie `clean` d'Airbnb (`score_clean`, sur 10 : une étoile vaut 2) ne
servait qu'au seuil bas ; un avis à 5 étoiles en propreté sans un mot sur le
ménage restait « rien signalé ».

- **La règle** : 5 étoiles = positif (même sans texte), 4 = neutre (« un défaut
  relevé », même avec un compliment), 3 ou moins = remarque ; un reproche — une
  mention négative cochée, ou le texte lu par l'IA — l'emporte toujours.
  Airbnb seulement : Booking n'a pas d'étoiles et garde son traitement (§ du
  seuil de note, `echelleFiable`).
- **Un seul module** : `lib/avis/etoiles-proprete.js`. La classification
  l'applique EN DERNIER (`combinerAvecEtoiles` dans `classerUnAvis`) : l'ordre
  des étages ne bouge pas. ⚠ Une mention POSITIVE n'évite plus l'IA sur un avis
  à 4 ou 5 étoiles qui a un texte : c'est elle qui voit le reproche (un appel
  de plus par avis de ce type). À 3 étoiles ou moins, rien à lire.
- **Une note nulle n'est ni une étoile ni une note basse** (`note_basse` exige
  `score_clean > 0`).
- **Une note nulle n'est pas une étoile** : l'avis masqué arrive sans note,
  l'objet révélé vide à 0. Les deux restent hors de la règle.
- **L'historique** (`migrations/2026-12-20-avis-proprete-etoiles.sql`, contrôle
  à côté, À COLLER APRÈS LE DÉPLOIEMENT) : le verdict se dérive du verdict
  stocké et des étoiles, sans IA ; puis les avis qu'une mention positive
  tranchait sans lecture (330) et 2 remarques sans extrait ni mention négative
  sont remis en file, relus par le cron à 20 par heure. Jamais un verdict
  humain. Mesure de production du 20 décembre 2026 : positif 379 → 538,
  remarque 25 → 26, rien signalé (visibles) 224 → 64, avant relecture.
- **Limite** : le trigger de réanalyse ne réagit qu'au texte ; une note ou des
  mentions qui changeraient seules ne reclassent pas l'avis (non observé).
- **L'affichage** : « Propreté n/5 » sur la carte de l'avis, sur la fiche du
  ménage (un neutre noté y apparaît désormais, sans pouce) et dans l'app de la
  prestataire (idem). ⚠ Cela amende `spec-prestataires-menage.md` §6, qui ne
  montrait à la prestataire que l'extrait : elle voit maintenant aussi les
  étoiles de propreté — jamais la note globale, jamais le nom du voyageur.
