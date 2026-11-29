# Spec — Ménages : le mode et le rang, deux réglages ; le rang compte pour toutes

Fil ménages, branche `menages-mode-et-rang` (partie de main `c4c91542`). Rédigée le
29 novembre 2026. **Spec seule : aucun code avant le go de Thierry.**

## 1. Le besoin (Thierry, 29 novembre 2026)

> « Deux configs : attribution d'office et avec validation. Puis d'un autre côté
> les rangs, on va à 3 rangs. »
> « Sur le même rang, s'il y a une d'office et une avec validation, celle d'office
> gagne, car l'autre n'a pas le temps de valider. »

Le cas qui l'a fait naître : sur La bulle, Régina est **d'office, rang 1**. Thierry
voulait Ana en **renfort** — rien tant que Régina est là. Mise en « Proposé en
1er » par la fiche V5, Ana a reçu une proposition pour chaque ménage de La bulle
à 7 jours (3 et 5 décembre), **à côté** de Régina : si elle avait accepté, le
ménage passait de Régina à elle. Propositions retirées à la main le 29 novembre ;
Ana réglée en « d'office, rang 2 » par l'ancien écran, faute de ce choix dans la
fiche V5.

## 2. La règle (décisions de Thierry du 29 novembre)

1. **Deux réglages par logement** sur la fiche de la prestataire :
   - **le mode** : « Ne pas lui confier », « D'office » (elle reçoit le ménage
     sans rien valider) ou « Avec validation » (on le lui propose) ;
   - **le rang** : 1, 2 ou 3.
2. **Le rang compte pour toutes, quel que soit le mode.** Pour un logement et un
   jour donnés, on classe les prestataires présentes ce jour-là par rang.
   - La **porteuse** est la première « d'office » du classement : le ménage naît
     à elle (inchangé).
   - Une prestataire « avec validation » ne reçoit une proposition **que si elle
     est classée AVANT la porteuse** (rang strictement plus petit). Classée après,
     elle n'est sollicitée que les jours où personne « d'office » n'est là.
3. **À rang égal, « d'office » gagne** : celle qui valide n'est pas sollicitée.
4. Inchangé : la proposition part à 7 jours du départ, tout le rang en même
   temps, 48 h au plus, jamais après la veille 18 h ; un refus ou un silence fait
   passer au rang suivant ; la porteuse garde le ménage tant que personne n'a
   accepté ; on ne resollicite jamais qui a refusé.

| La bulle, un jour donné | Aujourd'hui | Après ce lot |
|---|---|---|
| Régina d'office r1, Ana validation r2, Régina là | Ana sollicitée **à côté** | **personne n'est sollicité** — Régina porte |
| idem, Régina absente | Ana sollicitée, personne ne porte | inchangé |
| Régina d'office r1, Ana validation **r1** | Ana sollicitée à côté | **personne** (à rang égal, d'office gagne) |
| Ana validation r1, Régina d'office **r2** | Ana sollicitée à côté, Régina porte | inchangé |
| Régina d'office r1, Ana d'office r2, Régina absente | Ana porte | inchangé |

## 3. Ce que ce lot renverse — à dire en toutes lettres

- **Le modèle parallèle du 4 septembre** (spec-prestataires-menage §12.4, précisé
  le 2 octobre dans spec-proposition-par-rang §2 règle 1) : une prestataire « à
  confirmer » était sollicitée **à côté** de la porteuse **quel que soit son
  rang**. Le test `tests/cleaning-assign.test.js` « la file de proposition suit
  le CLASSEMENT DU JOUR, pas la place de la porteuse » l'a gravé, avec ce motif :
  borner la file aux candidates qui priment sur la porteuse « ne proposait plus
  jamais rien sur le seul cas réel du dépôt » (Régina r1 d'office, une seconde r2
  sollicitée ses week-ends). **Ce cas reste exprimable** avec la nouvelle règle :
  la seconde en **rang 1 avec validation** sur ses jours, Régina en **rang 2
  d'office** — Régina porte, la seconde reçoit la proposition à côté.
- **Le menu unique du 14 octobre** (décision de Thierry, recette du lot ménages
  V5) : « D'office / Elle confirme » et le rang avaient été fondus en un seul
  menu, parce que leur combinaison se lisait mal — rien ne disait que le rang ne
  servait qu'à celles qui confirment. **La nouvelle règle lève ce motif** : le
  rang sert désormais à toutes.

## 4. Mesure de production (29 novembre 2026, 21 h 45, via `/api/menages?presta=`)

| Logement | Liaisons actives |
|---|---|
| La bulle | Régina d'office r1 (7 j) ; Ana d'office r2 (7 j) ; Lola validation r2 (aucun jour) |
| Cœur de vie 23 | Ana d'office r1 (7 j) ; Lola validation r2 (aucun jour) |
| Ofuro Futari | Lena validation r1 ; Tiphaine validation r1 ; Lola validation r2 (7 j) — **personne d'office** |
| Colomiers (archivé) | Lola validation r2 (mardi) |

**Effet de la nouvelle règle sur la production : aucun.** La seule « validation »
classée après une porteuse (Lola, La bulle et Cœur de vie 23) n'a aucun jour
réglé : elle n'est déjà jamais sollicitée. Ofuro Futari n'a personne d'office :
la règle 2 ne s'y applique pas. Aucune proposition en cours ne serait retirée.
À re-mesurer juste avant le merge.

## 5. La fiche (pages/menages.html, « Ce que vous lui confiez »)

- Par logement, **deux menus** : **Mode** (Ne pas lui confier / D'office / Avec
  validation) et **Rang** (1 / 2 / 3). Le rang est masqué quand le logement
  n'est pas confié. La ligne des jours est inchangée.
- Confier un logement : mode choisi, **rang 1 par défaut** (comme aujourd'hui).
- L'option « Tel quel : {mode}, rang {rang} » (`choix_autre`) disparaît : toutes
  les combinaisons deviennent réglables, il n'y a plus d'état que l'écran ne
  sait pas montrer.
- Un seul envoi, inchangé : `liaisonsAEnvoyer` → POST `action: 'liaisons'`.
  Le serveur accepte déjà `requires_ack` et un `rang` entier (il borne à 1-9,
  l'écran propose 1-3) : **aucun changement d'écriture**. Seule addition, en
  lecture : le volet Équipe (`/api/menages?equipe=1`) rend `confies` — mode et
  rang de chaque bien confié, tirés des liaisons qu'il lit déjà — pour
  l'avertissement du renfort (Q1). Aucune requête de plus.
- Ancien écran (`apps/menages/prestataires.html`) : il règle déjà mode et rang
  séparément. Seul son texte d'aide change (« le rang 2 n'est sollicité que si
  personne du rang 1 n'a accepté » → la règle 2).

## 6. Le moteur (lib/cleaning/assign.js, `deciderParGarde`)

Une seule ligne de règle : quand une porteuse existe, la file de proposition ne
garde que les candidates « avec validation » de **rang strictement inférieur** au
sien. Rien d'autre ne bouge : escalade, échéance partagée entre les rangs
restants (`rangsRestants` compté sur la file bornée), mémoire des refus,
« à prendre », alertes. `garde.js` (responsable et remplaçante du jour) classe
déjà par rang sans regarder le mode : inchangé.

## 7. Inventaire

| Élément | Sort | Raison |
|---|---|---|
| Menu unique `choixDuBien` (office / p1 / p2 / non / autre) | **remplacé** par deux menus | §2.1 |
| Libellés `choix_p1`, `choix_p2`, `choix_autre`, `choix_office` (fr, en, es) | **retirés / remplacés** par mode et rang | §5 |
| Cases des jours, pointillé « jours non réglés », avertissements `av_*` | conservés | inchangés |
| Bandeau « Reçoit les ménages de… (rang n) » | conservé | dit déjà le rang |
| Texte d'aide du rang, ancien écran | **réécrit** | règle 2 |
| Guide utilisateur (pages/guide.html, « le rang ») | **complété** | règle 2 et 3 |
| KB `docs/kb/menage.md`, spec-proposition-par-rang §2.1, spec-prestataires-menage §12.4 | **mis à jour** | décision renversée, avec renvoi ici |

## 8. Case performance

1. Endpoint d'écran : inchangé (`/api/menages?presta=`), aucun appel ajouté.
2. Donnée non urgente : sans objet (réglage, temps réel).
3. Cache navigateur : sans objet, aucun cache ajouté.
4. `private, no-store` : inchangé (endpoint existant).
5. Fichiers statiques : `pages/menages.html` garde son empreinte de version.
6. Lecture > 1000 lignes : sans objet (aucune lecture ajoutée ; le moteur lit
   les liaisons d'un bien).
7. Budget : le test de comptage des appels de la page doit rester vert, inchangé.
8. Mesure avant / après : appels et octets de l'ouverture de la fiche, mesurés
   en recette (attendu : identiques, deux `<select>` de plus par logement).

## 9. Le mobile

Même page : les deux menus passent l'un sous l'autre sous 600 px, cibles de
44 px, comme la ligne des jours.

## 10. Tests (chacun rouge contre le code actuel)

- Moteur : Régina d'office r1 + validation r2 disponibles → **aucune** proposition ;
  rang égal → aucune ; validation r1 + d'office r2 → proposition à côté
  (non-régression du cas des week-ends, ré-exprimé) ; d'office absente →
  validation r2 sollicitée ; `rangsRestants` compté sur la file bornée.
- Le test « la file suit le CLASSEMENT DU JOUR, pas la place de la porteuse »
  est **réécrit** avec la nouvelle règle : il gravait la décision renversée.
- Fiche : les deux menus envoient la bonne paire (`requires_ack`, `rang`) par le
  vrai `liaisonsAEnvoyer` (même extraction que les tests « LE GESTE RÉEL ») ;
  toutes les combinaisons s'affichent sans « Tel quel ».
- Contre-épreuve à horloge décalée (J+30, J+200) et suite complète à zéro rouge.

## 11. Questions à Thierry

- **Q1 — Avertissement sur la fiche.** *Tranchée par défaut : oui* (go de Thierry du
  29 novembre à 21 h 37 sans réponse à la question ; dit dans le fil). Clés
  `av_renfort_1` / `av_renfort_n`, données lues dans `confies` du volet Équipe. Quand une prestataire « avec validation »
  est classée après une « d'office » du même logement, afficher sous la ligne :
  « Elle ne sera sollicitée que les jours où Régina est absente » ? (Proposé :
  oui — c'est exactement le piège qui a fait naître ce lot.)
- **Q2 — Ana sur La bulle, après le lot.** Elle est aujourd'hui « d'office,
  rang 2 » : les jours où Régina est absente, le ménage lui va **sans qu'elle
  valide**. Préfères-tu « avec validation, rang 2 » (elle doit accepter) ?
  C'est un réglage, pas du code : il se fait après la mise en production.

- **Q3 — Tranchée le 29 novembre 2026 : la laisser expirer.** Une proposition
  déjà partie n'est pas retirée par un changement de rang ou de mode ; elle vit
  jusqu'à son échéance (le guide le dit). Question d'origine :
  Une proposition devenue caduque (review 1, constat D2). Exemple :
  Ana « avec validation » passe de rang 1 à rang 2 sous Régina d'office rang 1,
  alors qu'une proposition lui est déjà partie. Aujourd'hui, elle reste valable
  jusqu'à son échéance (48 h au plus) : si Ana accepte, le ménage quitte Régina.
  **Retirer** la proposition au cycle suivant (5 minutes, Ana prévenue que le
  ménage ne lui est plus proposé), ou la **laisser expirer** ?
- **Q4 — Tranchée le 29 novembre 2026 : non.** Le rappel reste réservé au mode
  « avec validation ». Question d'origine : Avertissement pour une personne
  d'office classée après une autre d'office (cas actuel d'Ana sur La bulle) : « Elle ne recevra un ménage que
  les jours où Régina est absente » ? Q1 ne couvrait que le mode « avec
  validation ».

## 12. Fichiers, reviews, dépendances

- Fichiers du lot : `lib/cleaning/assign.js`, `api/menages.js` (lecture
  `confies`), `pages/menages.html`, `shared/i18n/{fr,en,es}.json`,
  `apps/menages/prestataires.html` (texte), `pages/guide.html`, la KB, les deux
  specs citées ; tests : `cleaning-assign`, `proposition-par-rang`,
  `cleaning-garde`, `cleaning-sync-menages-entite`, `menages-public-offre`,
  `menages-equipe`, `menages-liaisons`, et `menages-mode-rang-dom` (neuf).
- `pages/menages.html` est une page de la refonte V5 : vérifier avec le chef de
  file qu'aucun fil ne la tient. Le lot 3 PWA (sur staging) touche
  `api/menages.js`, pas ces fichiers.
- Pas d'envoi au voyageur : deux reviews au plus.
- Part de main ; aucune dépendance.
