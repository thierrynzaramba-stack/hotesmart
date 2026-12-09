# Spec — App des prestataires : relecture automatique et bandeau « Pas à jour »

Lot `menages-pwa-recharge-auto`, fil PWA, 9 décembre 2026.
Page : `apps/menages/public.html` (l'app des prestataires de ménage, PWA).

## 1. Décisions de Thierry (9 décembre 2026)

| # | Décision |
|---|---|
| R1 | Les ménages se relisent **quand la prestataire revient dans l'app**, et **toutes les 5 minutes** tant qu'elle est ouverte. |
| R2 | Si la relecture échoue, un bandeau dit **« Pas à jour · dernière mise à jour à HH:MM »**. |

Avant ce lot, l'app ne relisait ses ménages qu'à l'ouverture de la page ou
après un geste de la prestataire (prise, retrait, « Vu », réponse à une
offre). Un ménage confié par l'hôte pendant que l'app restait ouverte sur le
téléphone n'apparaissait qu'au prochain rechargement fait à la main.

## 2. Comportement

- **Ce qui est relu** : ses ménages (`GET /api/menages-public?token=…`), puis
  ses jours (`action=disponibilites`) par la lecture silencieuse existante
  `relireSilencieusement`, qui garde l'écran sur un échec et repose les
  écritures en vol.
- **Quand** :
  - toutes les 5 minutes (`setInterval`), seulement si l'app est visible ;
  - au retour dans l'app (`visibilitychange` → visible), au plus une fois par
    minute (on ne relit pas à chaque bascule d'application) ; la lecture du
    démarrage compte, donc pas de relecture dans la minute qui suit
    l'ouverture ;
  - au retour du réseau (`online`), et, si des actions attendaient, juste
    après leur envoi (`flushPendingQueue`).
- **Jamais pendant un geste** : feuille ouverte, retrait, « Vu », réglage de
  ses jours, file d'envoi en cours, geste des notifications. La relecture est
  remise au passage suivant. La garde se relit **à l'arrivée** de la lecture
  des ménages : si un geste a commencé pendant le vol, rien n'est repeint et
  ses jours ne sont pas relus ; la réponse de ses jours est jetée de même si un
  geste a commencé pendant sa lecture, et un droit déjà retiré ne referme pas
  une feuille qu'elle vient d'ouvrir.
- **Calendrier pas encore chargé** (lecture du démarrage pas aboutie) : la
  relecture relance cette lecture-là, qui montre le calendrier.
- **Jamais en aperçu de l'hôte** (`?apercu=1`), et jamais sans réseau (le
  bandeau « Hors ligne » existant le dit déjà).
- **Le filtre de biens survit** : un bien décoché le reste ; un bien nouveau
  arrive coché, comme au démarrage. C'est `loadData` qui le garde, en mode
  silencieux : cela vaut aussi pour les rechargements qui suivent une prise ou
  une réponse à une offre, qui recochaient tout avant ce lot.
- **L'écran garde ce qu'il a** quand la relecture échoue — même règle que
  `rechargerApresPrise` : on ne repeint jamais sur une réponse ratée.
- **Le bandeau** : `Pas à jour · dernière mise à jour à HH:MM` (heure locale
  du téléphone), `… le JJ/MM à HH:MM` si cette lecture date d'un autre jour
  (une app reste ouverte des jours), ou `Pas à jour` s'il n'y a eu aucune
  lecture réussie depuis l'ouverture. L'heure est celle de ce qui est À
  L'ÉCRAN : rien n'est gardé sur le téléphone, puisqu'aucun ménage n'y est
  gardé non plus (un démarrage sans réseau montre un écran vide). Ordre des
  messages, inchangé pour les deux premiers : « Hors ligne », puis
  « N action(s) en attente », puis « Pas à jour ». Il disparaît à la première
  relecture réussie.
- **Démarrage refusé par le serveur** : `loadData` remplace l'écran par
  « Token invalide » ; le démarrage s'arrête là, et la relecture n'est pas
  armée. Avant ce lot, la suite du démarrage repeignait des éléments
  disparus et levait une `TypeError` (`filter-list` nul).

## 3. Catégorie de la donnée

Ménages du jour et à venir, disponibilités : **temps réel**. Aucun résumé ;
la relecture lit la vérité serveur, comme l'ouverture de l'app.

## 4. Case performance

1. **Un écran = un endpoint d'écran** : sans objet pour ce lot. L'app garde
   ses deux lectures existantes (ménages, jours) ; le lot n'en ajoute aucune,
   il les rejoue.
2. **Donnée non urgente en résumé** : sans objet, tout est temps réel (§3).
3. **Cache navigateur** : sans objet, rien n'est mis en cache ni gardé sur le
   téléphone par le lot.
4. **`private, no-store`** : inchangé, l'endpoint n'est pas touché.
5. **Fichiers statiques versionnés** : sans objet, aucun fichier statique
   ajouté.
6. **Lecture tronquée à 1000 lignes** : sans objet, aucune lecture neuve côté
   serveur.
7. **Budget par écran** : le premier affichage ne change pas, aucun appel de
   plus au démarrage. Le test `tests/pwa-presta-relecture-auto.test.js` compte
   les appels de chaque relecture : exactement deux.
8. **Mesure avant / après**, en production le 9 décembre 2026 sur les
   4 prestataires à lien, en mode aperçu (`apercu=1`, qui n'horodate rien) :

   | lecture | octets | durée |
   |---|---|---|
   | ménages | 6 903 à 16 326 | 640 à 925 ms |
   | jours | 58 à 1 063 | 243 à 357 ms |

   - **Avant** : 2 appels à l'ouverture, puis plus rien tant que la page
     n'est pas rechargée.
   - **Après** : les mêmes 2 appels à l'ouverture, puis 2 appels par
     relecture, au plus toutes les 5 minutes pendant que l'app est visible.
     Soit au plus 24 appels et environ 210 Ko par heure d'app ouverte et
     visible, au maximum mesuré (17,4 Ko par relecture). Rien quand l'app est
     en arrière-plan.
   - **Requêtes Supabase : non mesurées.** L'endpoint ne porte pas
     `Server-Timing`. Chaque relecture coûte les requêtes d'une ouverture de
     l'app : pas une requête de plus, mais plus souvent.

## 5. Inventaire

Aucune fonction retirée ni déplacée. Le bandeau existant gagne un troisième
message. Le message de démarrage « Token invalide » est inchangé.

## 6. Mobile

Sans objet : l'app des prestataires est elle-même l'écran mobile, il n'y a
pas de version ordinateur à reporter.

## 7. Tests

- `tests/pwa-presta-relecture-auto.test.js` (14 tests) monte la vraie page
  dans jsdom, capture la minuterie et pilote la visibilité, le réseau et les
  réponses du serveur (et peut suspendre la lecture des ménages, pour un geste
  pendant le vol). Contre-épreuves : contre `main`, les 14 rougissent ; contre
  l'état relu par la review 1 (`fc907520`), les 6 tests de ses constats
  rougissent.
- **Les quatre bancs jsdom de la page désarment la minuterie**
  (`w.setInterval = () => 0`) : `tests/pwa-mes-jours-dom.test.js`,
  `tests/pwa-presta-notifications-dom.test.js`,
  `tests/pwa-menage-hote-dom.test.js`, `tests/pwa-xss-fiche.test.js`. Celle de
  jsdom garde le processus vivant : le fichier ne finit jamais, sans erreur ni
  rouge (review 1, constat 1). Un banc neuf qui monte la page doit faire de
  même ; la page le dit au-dessus de `brancherRelectureAuto`.
- `tests/pwa-presta-notifications-dom.test.js` accepte les deux lectures du
  retour dans l'app ; ce qu'il garde (la carte des notifications se relit sans
  appel réseau) ne change pas.
- `tests/pwa-mes-jours-dom.test.js`, « la liste se repeint au retour au
  premier plan » : le retour se fait hors ligne, pour que la relecture ne
  parte pas et que seul le réveil puisse repeindre (il était devenu aveugle,
  review 1, constat 5).
- Reviews : `docs/recette/reviews-menages-relecture-auto.md`.

## 8. Constats préexistants, hors lot

Un serveur en panne (503) **au démarrage** affiche « Token invalide » : c'est
faux, le lien est bon, et la prestataire n'a que le rechargement à la main.
La relecture automatique ne s'arme pas dans ce cas, puisque l'écran a été
remplacé. À numéroter par le chef de file si Thierry veut le traiter : le
démarrage distinguerait un refus (4xx) d'une panne (5xx), et une panne
garderait l'écran avec le bandeau « Pas à jour ».

Relevé aussi par la review 1 : `commentsMap` n'est jamais vidé par `loadData`.
Une note retirée par l'hôte reste donc affichée malgré la relecture, jusqu'au
rechargement de la page. À numéroter de même.
