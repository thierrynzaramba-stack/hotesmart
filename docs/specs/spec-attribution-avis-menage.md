# Attribuer chaque avis au ménage qui a préparé le séjour

Décision de Thierry : go du 6 décembre 2026, 21:36, sur la proposition faite
après sa question « pourquoi Lena Lou n'a pas de commentaire sur ses ménages
faits ».

Ce lot réalise enfin ce que la spec prestataires annonçait au §11.7 (« la voie 1
passe du `pwa_token` au `menages.provider_id` ; l'avis pointe le ménage, le
ménage porte la prestataire ») et qui n'avait jamais été codé.

## 1. Constat, mesuré en production le 6 décembre 2026

Avis validés dont le séjour commence à partir du 5 septembre 2026, rangés par la
personne du dernier ménage fait avant l'arrivée du voyageur :

| bien | prestataire | avis | propreté saluée | remarques | rattachés à elle |
|---|---|---|---|---|---|
| Ofuro Futari | Lena Lou | 24 | 10 | 0 | 0 |
| Ofuro Futari | Tiphaine | 30 | 12 | 0 | 0 |
| Ofuro Futari | Lola | 1 | 0 | 0 | 0 |
| La bulle | Régina | 42 | 11 | 1 | 2 |
| La bulle | Ana | 1 | 1 | 0 | 0 |
| Cœur de vie 23 | Régina | 14 | 2 | 2 | 4 |
| Cœur de vie 23 | Ana | 3 | 0 | 0 | 0 |

Trois défauts, qui s'additionnent :

1. **Le lien automatique ne se fait plus.** `lib/cron-rattacher-menages.js`
   rattache un avis aux `menage_events` de SA réservation, et renonce dès que
   deux jetons y figurent. Or les notifications partent à toutes les
   prestataires d'un bien : sur Ofuro Futari, deux ou trois par réservation.
   Aucun avis du bien n'est rattaché depuis l'arrivée de la seconde.
2. **Les périodes déclarées prennent le relais, à tort.** Tiphaine porte
   « Ofuro Futari depuis le 14 septembre, sans fin » : tous les avis du bien lui
   sont comptés, dont les 10 compliments de Lena Lou. Régina porte « toujours »
   sur La bulle et Cœur de vie 23 : les avis des ménages d'Ana lui reviennent.
3. **Le lien vise le mauvais ménage.** Les événements d'une réservation sont
   ceux du ménage fait APRÈS le départ de ce voyageur. Son avis juge le ménage
   fait AVANT son arrivée. Même décalage sur le pouce du planning
   (`api/garde.js`), posé sur le ménage du départ du voyageur.

## 2. Les règles

1. **Un avis se rattache au ménage qui a préparé le séjour** : le dernier
   ménage de départ du même bien et du même compte, non annulé, qui n'est pas
   un ménage de l'hôte (`hote-…`), dont le jour est au plus tard le jour
   d'arrivée du voyageur (`stay_start`).
2. **Un avis non rattachable reste non rattaché** : sans date d'arrivée, sans
   ménage avant elle, ou avec deux ménages de départ le même jour sur le même
   bien. On ne choisit pas « le plus probable ».
3. **La personne est celle qui porte ce ménage** (`menages.provider_id`), lue à
   chaque affichage : une réassignation du ménage déplace l'avis avec lui. Un
   ménage sans personne n'attribue l'avis à personne.
4. **La bascule est le 3 septembre 2026**, jour où la liste des ménages
   (`menages`) est née et où chaque ménage a reçu sa personne. Un avis dont le
   séjour commence ce jour-là ou après — à défaut d'arrivée connue, dont le
   séjour finit ce jour-là ou après ; à défaut, reçu ce jour-là ou après — ne
   s'attribue QUE par son ménage. Avant : les deux voies d'avant,
   inchangées (événement du ménage, périodes déclarées). Les deux ères sont
   disjointes, donc aucun avis n'est compté deux fois.
5. **Le pouce du planning se pose sur le ménage qui a préparé le séjour.**
6. **La carte de la page Avis nomme la même personne** (« ménage : … »).
   Décision de Thierry du 6 décembre 2026, après la review : « l'avis propreté
   compte pour la personne qui a fait le ménage avant l'arrivée du locataire,
   point. » Elle ne nomme plus celle du ménage du départ du voyageur.

## 3. Données — `migrations/2026-12-06-avis-menage-prepare.sql`

- `ota_reviews.menage_id uuid` → `menages(id)`, `on delete set null` (un avis
  est un fait : il redevient non rattaché, il ne disparaît pas), et son index
  partiel. La relation déclarée permet à PostgREST de compter par
  `menages!inner(provider_id)` côté base, sans rapatrier d'identifiants.
- **La règle, écrite une fois** : `menage_prepare(compte, bien, jour)`. Le
  writer et la carte passent par elle.
- **Writer unique** : `rattacher_avis_au_menage()`, ensembliste. À chaque
  passage, il remet CHAQUE lien d'accord avec la règle : il pose les vides, et
  il défait ou reprend ceux qui ne la tiennent plus (ménage annulé — la sync
  annule, elle ne supprime pas —, ménage plus proche apparu, second ménage le
  même jour, arrivée qui a bougé, lien posé à la main). Il ne touche aucune
  autre colonne.
- **Lecture de la carte** : `preparateurs_des_sejours(compte, séjours)`, une
  lecture par lot de 500 séjours (borne `db-max-rows`), qui rend aussi le nom
  (jointure sur le profil du compte). Le compte est filtré deux fois. Une date
  d'arrivée invalide est écartée côté serveur avant l'envoi : elle ferait lever
  le lot entier. Un lot en panne n'efface pas les noms des autres.
- Les trois fonctions sont exécutables par `service_role` seul.
- La migration l'appelle une fois à la fin : l'historique est rattaché au
  collage, sans script ni attente du cron.
- Contrôle : `2026-12-06-controle-avis-menage-prepare.sql`, lecture seule.

## 4. Le code

| fichier | ce qui change |
|---|---|
| `lib/cron-rattacher-menages.js` | appelle la fonction à chaque passage (cadence quotidienne inchangée) ; l'ancienne boucle sur les événements reste, pour l'ère d'avant |
| `lib/attribution-prestataire.js` | nouvelle voie « ménage préparé » dans `filtresAttribution` (comptage) et `avisDuPrestataire` (liste) ; l'ancienne voie et les périodes bornées à l'ère d'avant |
| `api/garde.js` | le retour d'un ménage se lit par `menage_id` |
| `api/avis.js` | « ménage : … » de la carte = `preparateurs_des_sejours` (plus le ménage du départ) |
| `lib/stats-avis.js` | une voie `optionnelle` dont la relation manque compte zéro (migration absente) |

Inchangés, parce qu'ils consomment ces fonctions : le volet Équipe
(`api/menages.js`), la vue Avis de la prestataire (`api/menages-public.js`).

**Migration absente** (déploiement avant le collage) : une SONDE en GET
(zéro ligne, une fois par client, re-sondée toutes les 5 minutes si absente)
dit si la relation existe — les comptages sont des HEAD, dont l'erreur arrive
sans code. Absente (PGRST200 nommant `menages`, et rien d'autre), la voie 0
est sautée avec un avertissement ; les voies d'avant la bascule continuent ;
la carte perd le nom sans retomber sur le ménage du départ. Toute autre erreur
reste une panne. L'ordre reste : migration d'abord.

## 5. Inventaire

Rien n'est retiré. Les périodes déclarées et l'ancienne voie restent, bornées
aux séjours d'avant la bascule. Le nom de la carte change de sens (décision
§2.6) : il disait qui avait nettoyé après le voyageur, il dit qui avait préparé
son arrivée. Les données des périodes (celles de Tiphaine
ouvertes « sans fin ») ne sont pas modifiées : la règle 4 suffit à les borner.

## 6. Performance

Aucun écran ne change : ni HTML, ni appel ajouté depuis le navigateur.

- Compteur d'une personne (volet Équipe, en-tête de sa page) : une voie de
  plus, soit **4 comptages `head: true` de plus** par personne — zéro ligne
  transférée. Compté par le test du double.
- Planning : la lecture des avis reste **une requête** jusqu'à 100 ménages
  passés dans la fenêtre, puis une par tranche de 100 (borne de longueur
  d'URL), en parallèle.
- Le rattachement est une donnée non urgente : calculé une fois par jour par le
  cron, jamais à la lecture.
- ⚠ Coût à surveiller : le writer recalcule `menage_prepare` pour TOUS les avis
  datés, tous comptes confondus, à chaque passage (deux lectures d'index par
  avis, `menages_bien_idx`). Négligeable aujourd'hui (~800 avis) ; à l'échelle
  visée, borner le recalcul aux séjours récents (les ménages passés ne bougent
  plus) — c'est le geste à faire, pas une table de plus.
- La carte de la page Avis : un appel `preparateurs_des_sejours` par lot de 500
  séjours, et plus de lecture des profils (le nom vient de la fonction).

## 7. Limites assumées

- Un ménage manquant entre deux séjours (réservation importée sans ménage)
  ferait rattacher l'avis au ménage d'avant. La couche sync crée un ménage par
  réservation : non observé.
- Le lien suit la règle au passage quotidien du cron : entre une annulation et
  ce passage, la voie 0 écarte déjà le ménage annulé (`status <> cancelled`),
  mais un ménage plus proche apparu n'est pris en compte que le lendemain.
- 8 avis reçus après la bascule n'ont pas de séjour connu : non attribués.
- La personne est celle qui porte le ménage, pas celle qui l'a marqué fait.
  Si une autre l'a fait à sa place, réassigner le ménage suffit, même après
  coup : l'avis suit.
- La carte calcule en direct ; le compteur lit le lien posé chaque jour. Entre
  l'apparition d'un ménage plus proche et le passage suivant du cron, ils
  peuvent nommer deux personnes différentes, pour au plus un jour.
- Avant la bascule, la carte nomme la personne du ménage de la reprise
  historique du 3 septembre 2026 (le rang 1 du bien à cette date), comme
  l'ancienne carte ; le compteur, lui, suit les voies d'avant.

## 8. Recette

Staging puis production, migration d'abord (le code lit la colonne) :
1. coller la migration, puis le contrôle — 7 lignes `ok = true` ;
2. volet Équipe de `/menages` : Lena Lou a des pouces ; Tiphaine n'a plus ceux
   de Lena Lou ;
3. page de Lena Lou, onglet Avis : ses avis listés ;
4. planning : le pouce d'un séjour est sur le ménage d'avant l'arrivée ;
5. page Avis : « ménage : … » nomme la même personne que le compteur.
