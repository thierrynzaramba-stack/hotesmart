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
  2026). L'arbitrage du 13 septembre — « aucune reconduction silencieuse » —
  ne tient plus que pour la **date variable** : elle se propose, l'hôte confirme.
  Pour la date fixe, rien n'est deviné : mêmes jours l'année d'après, durée
  gardée, 29 février reporté à l'année qui en a un.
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
- **L'interrupteur vaut pour l'événement**, posé sur toutes ses éditions. Couper,
  ou passer à « date variable », **retire après confirmation** les éditions
  revenues seules et **pas commencées**, celle qu'on règle comprise (décision 8) ;
  une édition en cours n'est jamais retirée.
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
