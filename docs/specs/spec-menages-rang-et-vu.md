# Spec — Ménages : la porteuse en réserve ne voit pas le ménage, et la coche « Vu » au planning

Lot `menages-rang-et-vu`, fil ménages, 17 décembre 2026.

## 1. Décisions de Thierry (17 décembre 2026)

Constat de départ, en production : Sophia porte d'office le ménage d'Ofuro
Futari du 18 décembre, et le moteur l'a proposé le même matin à Tiphaine et à
Lena, classées au-dessus d'elle (rang plus petit, avec validation). Son app
affichait à la fois « proposé à quelqu'un », une coche verte (« Vu ») et
« Ce ménage est proposé à quelqu'un d'autre. Il reste le vôtre tant que
personne ne l'a accepté. » Thierry : « on ne comprend pas si elle a le ménage
ou pas ».

| # | Décision |
|---|---|
| R1 | « Elle le voit quand il n'est pas pris par les personnes du rang au-dessus d'elle. » Tant qu'une prestataire classée au-dessus d'elle peut encore le prendre, la porteuse ne le voit **pas du tout** dans son app. |
| R2 | Elle le voit, **et reçoit sa notification**, quand la proposition se termine sans preneuse (échéance, ou refus de toutes). |
| R3 | Pendant ce temps, **pas d'alerte « Pas vu »** sur elle chez l'hôte (ni dans la bulle, ni par la relance de 9 h). |
| R4 | Sur le planning de la page Ménages de l'hôte : **« une petite encoche comme celle qui est utilisée pour Vu, avec la légende au survol »** pour distinguer les ménages vus et pas vus. |
| R5 | Après la review 1 : **« ok pour les ménages de moins de 48h »** — à moins de 48 heures du départ, un ménage n'est **jamais** caché. Une proposition peut courir jusqu'à minuit le jour du départ : cachée jusque-là, la porteuse le découvrirait trop tard pour le faire. Elle le voit alors avec la mention « proposé à quelqu'un ». |

**Lecture retenue pour R1, avant la fenêtre de proposition** (question posée
deux fois, Thierry n'a pas compris la question ; lecture prise au plus près de
sa phrase, à vérifier en recette) : un ménage attribué d'office longtemps à
l'avance reste caché tant que des prestataires classées au-dessus doivent
encore être sollicitées, **y compris avant J-7**, quand la proposition n'est
pas encore partie. Il apparaît donc une seule fois, à la fin du tour du
dessus. L'autre lecture (visible dès la réservation, caché pendant le tour,
revenu après) le faisait disparaître puis réapparaître.

## 2. La règle, écrite une fois

`lib/cleaning/cache-a-la-porteuse.js`, fonction `cacheALaPorteuse(m, { liaisons, choix, maintenant })` :

0. **Départ à moins de 48 heures** (R5) → **visible**. La borne est celle de
   l'alerte « Pas vu » (`JOURS_IMMINENT`) : deux jours calendaires à Paris —
   aujourd'hui, demain, après-demain.
1. Pas de porteuse, ou ménage de l'hôte (sans réservation) → **visible** (rien à cacher).
2. **Un tour court** (`proposee_a` non vide, échéance pas encore passée) →
   caché **si et seulement si toutes** les sollicitées sont classées
   **strictement au-dessus** d'elle sur ce bien (liaisons actives). Une
   proposition faite par l'hôte à une personne de même rang ou en dessous, ou
   à une personne sans liaison, la laisse visible, avec la mention existante.
   **Un tour échu ne cache plus**, même si le cron ne l'a pas encore effacé
   (review 1, constat 5).
3. **Pas de tour, ménage qui n'a pas été attribué par le moteur**
   (`assigned_by` autre que `auto`, en pratique `manual`) → **visible** :
   l'hôte l'a choisie, et la pose différée des tours (`poserNouveauxTours`)
   ne touche qu'aux ménages `auto`.
4. **Pas de tour, dans la fenêtre de proposition ou départ passé** → **visible**
   : dans la fenêtre, c'est la base qui dit la vérité (le cron pose les tours
   toutes les 5 minutes).
5. **Pas de tour, avant la fenêtre** → caché si le tour que le moteur
   poserait (`tourQuePoseraitLeMoteur` : `deciderParGarde` sans fenêtre, avec
   la **mémoire des refus**) désigne **cette même porteuse** et vise des
   personnes classées **au-dessus** d'elle. C'est exactement le tour que la pose
   différée posera à J-7 : une personne sans jours réglés, ou qui a déjà
   refusé, ne cache rien (review 1, constats 1 et 6).

Sans les liaisons du bien (panne de lecture), la règle rend **visible** :
l'app retombe sur l'affichage d'avant ce lot, jamais sur un ménage perdu.

## 3. Où la règle s'applique

| lieu | effet |
|---|---|
| `api/menages-public.js` (liste de la prestataire) | les ménages qu'elle porte et qui lui sont cachés sortent de la liste, donc du calendrier, de la liste des 30 jours et des pastilles |
| `api/garde.js` | chaque ménage porte `cacheALaPorteuse` (booléen) |
| `shared/menages-a-traiter.js` (`nonVuPar`) | une porteuse à qui le ménage est caché n'est jamais « Pas vu » (bulle, en-tête de sa fiche) |
| `lib/cleaning/relance-validation.js` | **inchangé** : la relance ne vise que les départs du jour et du lendemain, toujours à moins de 48 heures, donc jamais cachés (R5) |
| fin de tour par **échéance** (`expirerPropositions`, cron) | si le tour expiré était au-dessus d'elle et qu'aucun autre tour au-dessus ne suit → avis « nouveau ménage » à la porteuse |
| fin de tour par **refus** de la dernière sollicitée (`repondreALOffre`) | idem |
| « **Retirer la proposition** » par l'hôte (`reassigner`) | idem |
| « **Personne** » ou « **Assigner** » à une autre par l'hôte | la porteuse à qui le ménage était caché ne reçoit **pas** « ne vous est plus confié » : elle ne l'a jamais vu |
| réactivation d'un ménage annulé (`sync-menages-entite`) | pas d'avis « de nouveau prévu » / « nouveau » à une porteuse à qui le ménage est caché |
| **annulation** d'un ménage (réservation annulée, dates déplacées) | pas d'avis « annulé » à une porteuse à qui il était caché (review 1, constat 2) |

**L'avis de fin de tour** est celui d'un « Assigner » de l'hôte
(`notifierAssignation`). Avant de partir, il **relit la ligne et rejuge la
règle** : il ne prévient que d'un ménage réellement visible (review 1,
constat 1), et se tait si la relecture est en panne (constat 7). Il ne part
pas non plus quand la relance « Vu » du même passage s'en charge (départ
aujourd'hui ou demain, après 9 h, pas encore vu, **relance du jour pas encore
partie** — constat 4) : deux messages en une minute sinon — même garde que la
synchronisation (Q52). À l'échéance, il n'attend un tour suivant que pour un
ménage que la pose différée reprendra (`auto`, mode `garde`, constat 3).

**Ce que le lot ne fait pas, et pourquoi** :
- Un ménage caché avant la fenêtre qui y entre **sans** que personne au-dessus
  ne soit sollicité (personne de garde ce jour-là, jours non réglés) devient
  visible sans avis dédié : la relance « Vu » de J-1 à 9 h le lui annonce.
- « Proposer » par l'hôte à une personne classée au-dessus de la porteuse la
  cache, sans message : elle n'avait pas à agir, et elle le reverra si
  personne ne l'accepte.

## 4. Planning de l'hôte : la coche « Vu » (R4)

- Sur la pastille d'un ménage **à faire** (pas fait), **qui a une porteuse**,
  **départ aujourd'hui ou plus tard**, et **vu par elle** (`vuLe`, déjà servi
  par `/api/garde`, valable seulement pour la porteuse actuelle) : une petite
  coche verte en bas de la pastille, à la place du pouce des ménages faits
  (les deux ne coexistent jamais).
- **Légende au survol** de la coche : « Vu par Sophia le 17 déc. à 13:07 ».
- L'infobulle de la case dit aussi l'état, pour les deux cas : « Vu par … le
  … » ou « Pas encore vu par … » — et, pour un ménage caché à sa porteuse,
  « Pas encore montré à … : proposé d'abord à celles classées avant elle ».
- La couleur n'est jamais seule : la coche porte son pictogramme, et
  l'infobulle le dit en mots.

## 5. Catégorie de la donnée

Ménages, propositions, « Vu » : **temps réel**. Aucun résumé.

## 6. Case performance

1. **Un écran = un endpoint d'écran** : inchangé. Aucun appel ajouté au
   navigateur, ni côté prestataire ni côté hôte.
2. **Donnée non urgente en résumé** : sans objet (§5).
3. **Cache navigateur** : sans objet, rien n'est mis en cache.
4. **`private, no-store`** : inchangé, posé par les deux endpoints avant le
   premier refus.
5. **Fichiers statiques versionnés** : inchangé.
6. **Lecture tronquée à 1000 lignes** : les liaisons et disponibilités sont
   lues par `chargerLiaisons` / `chargerDisponibilites`, déjà paginées par
   curseur.
7. **Budget par écran** :
   - `/api/garde` : **0 requête de plus** (liaisons et disponibilités déjà
     lues), un booléen par ménage.
   - `/api/menages-public` (liste) : **0 requête de plus** si elle ne porte
     aucun ménage ; sinon **1** (les liaisons des biens de ses ménages), et
     **3 de plus** (règles, exceptions et congés de disponibilité, lus par
     `chargerDisponibilites`) seulement si un ménage qu'elle porte est avant
     la fenêtre sur un bien où quelqu'un de classé au-dessus doit valider.
     Compté par `tests/menages-rang-et-vu.test.js` (« lot : … »).
   - Relance « Vu » (cron) : **0 requête de plus** (inchangée, R5).
   - Gestes de l'hôte (`reassigner`), fin de tour par refus ou par échéance,
     annulation : jusqu'à une dizaine de lectures de plus (liaisons,
     disponibilités, refus, relecture de la ligne), sur le geste ou le cycle
     concerné seulement — jamais à l'ouverture d'un écran.
8. **Mesure avant / après** : appels HTTP du navigateur **inchangés** des
   deux côtés (0 de plus, aucun écran ne fait d'appel neuf) ; requêtes
   Supabase comptées par les tests ci-dessus ; octets : un booléen
   `cacheALaPorteuse` par ménage dans `/api/garde`, des ménages en moins dans
   la liste de la prestataire. La mesure de production sera relevée en recette.

## 7. Inventaire

Aucune fonction retirée ni déplacée. La mention « proposé à quelqu'un » reste
pour le cas où la proposition ne vise pas des personnes classées au-dessus
(proposition de l'hôte à une personne de même rang ou en dessous).

## 8. Mobile

La page Ménages de l'hôte est la même sur ordinateur et téléphone : la coche
est posée sur la pastille, qui rétrécit déjà au-dessous de 900 px. L'app des
prestataires est elle-même l'écran mobile.

## 9. Tests

- `tests/menages-rang-et-vu.test.js` (28) : la règle (les cinq cas du §2,
  dont le vrai moteur avant la fenêtre), ses lectures comptées, l'avis de fin
  de tour (relance du passage, « Vu » déjà posé, autre porteuse, départ
  passé), la liste de la prestataire, `nonVuPar`, la coche du planning
  (fonctions extraites de la page).
- Ajoutés aux bancs existants : `tests/garde-endpoint.test.js` (le drapeau,
  `assigned_by` lu), `tests/menages-valider.test.js` (relance ni envoyée ni
  marquée), `tests/menages-public-offre.test.js` (fin de tour par refus),
  `tests/cleaning-sync-menages-entite.test.js` (fin de tour par échéance,
  rang au-dessus restant, réactivation), `tests/menages-reassignation.test.js`
  (« Personne » sans retrait, « Retirer la proposition » qui prévient).
  Chaque cas a son témoin (même geste, rien de caché : comportement d'avant).
- **Contre-épreuve** (`git archive` de `main`, tests du lot copiés) : tous les
  tests neufs rougissent, sauf les témoins ; avec la seule règle ajoutée à
  `main`, les 8 tests de la liste, de `nonVuPar` et du planning rougissent.

## 10. Review 1 (17 décembre 2026), puis R5

R5 a rendu sans objet les changements de la relance (constats 4 et 5 côté
relance, constat 8 côté relance) : `lib/cleaning/relance-validation.js` et
`tests/menages-valider.test.js` sont revenus à leur état de `main`.



Aucun constat de sécurité. Neuf constats, tous corrigés sans nouvelle review
(règle « une review par commit ») : trace copiée dans
`docs/recette/reviews-menages-rang-et-vu.md`.
