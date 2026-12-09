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
    minute (on ne relit pas à chaque bascule d'application) ;
  - au retour du réseau (`online`).
- **Jamais pendant un geste** : feuille ouverte, prise, retrait, « Vu »,
  réglage de ses jours, file d'envoi en cours, geste des notifications. La
  relecture est remise au passage suivant.
- **Jamais en aperçu de l'hôte** (`?apercu=1`), et jamais sans réseau (le
  bandeau « Hors ligne » existant le dit déjà).
- **Le filtre de biens survit** : un bien décoché le reste ; un bien nouveau
  arrive coché, comme au démarrage.
- **L'écran garde ce qu'il a** quand la relecture échoue — même règle que
  `rechargerApresPrise` : on ne repeint jamais sur une réponse ratée.
- **Le bandeau** : `Pas à jour · dernière mise à jour à HH:MM` (heure locale
  du téléphone), ou `Pas à jour` s'il n'y a jamais eu de lecture réussie sur
  ce téléphone. L'heure de la dernière lecture réussie est gardée sur le
  téléphone (`localStorage`, clé `menages-relu-le-v1`), pour qu'un démarrage
  sans réseau dise l'âge des données en cache. Ordre des messages, inchangé
  pour les deux premiers : « Hors ligne », puis « N action(s) en attente »,
  puis « Pas à jour ». Il disparaît à la première relecture réussie.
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
3. **Cache navigateur** : sans objet, rien n'est mis en cache par le lot.
   L'heure de la dernière lecture réussie est gardée, pas la donnée.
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

- `tests/pwa-presta-relecture-auto.test.js` (9 tests) monte la vraie page dans
  jsdom, capture la minuterie et pilote la visibilité, le réseau et les
  réponses du serveur. Contre-épreuve : contre `main`, les 9 rougissent.
- `tests/pwa-mes-jours-dom.test.js` et
  `tests/pwa-presta-notifications-dom.test.js` désarment la minuterie :
  celle de jsdom gardait le processus vivant, et les fichiers ne finissaient
  plus. Le second accepte les deux lectures du retour dans l'app ; ce qu'il
  garde (la carte des notifications se relit sans appel réseau) ne change pas.

## 8. Constat préexistant, hors lot

Un serveur en panne (503) **au démarrage** affiche « Token invalide » : c'est
faux, le lien est bon, et la prestataire n'a que le rechargement à la main.
La relecture automatique ne s'arme pas dans ce cas, puisque l'écran a été
remplacé. À numéroter par le chef de file si Thierry veut le traiter : le
démarrage distinguerait un refus (4xx) d'une panne (5xx), et une panne
garderait l'écran avec le bandeau « Pas à jour ».
