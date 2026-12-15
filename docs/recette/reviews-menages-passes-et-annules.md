# Reviews — menages-passes-et-annules (un ménage passé n'est plus proposé ; un refus ne réveille plus un ménage annulé)

## Review 1 (2 décembre 2026), rapport tel que rendu

Plage relue : `c36d2c3da83a76b1ef8470291df4026714f01f41..6eee76d6cd6e19dd04c10cd573444bc9f2e15542`
(un commit), branche `menages-passes-et-annules`, arbre `/home/claude/hotesmart-passes`.
Relue par un sous-agent distinct, en lecture seule ; contre-épreuve dans une copie `git archive`
hors de l'arbre.

**Fichiers cités, contrôlés contre `git diff --name-only c36d2c3d..6eee76d6` :** dans le diff
`lib/cleaning/assign.js`, `lib/cleaning/menage-perdants.js`, `lib/cleaning/sync-menages-entite.js`,
`api/menages.js`, `api/menages-public.js`, `pages/menages.html`, `pages/guide.html`,
`docs/specs/spec-menages-passes-et-annules.md`, `docs/kb/menage.md` et les tests du lot ; hors
plage, déclarés par la review comme « lus pour contexte » : `lib/cleaning/availability.js`,
`lib/cleaning/apres-changement-regles.js`, `shared/menages-a-traiter.js`,
`shared/calendar-core.js`, `apps/menages/public.html`, `lib/notifications/evenements-menages.js`.

---

## Arbre et SHA lus

- Arbre : `/home/claude/hotesmart-passes` (je n'en suis jamais sorti). Branche `menages-passes-et-annules`, `HEAD` = `6eee76d6cd6e19dd04c10cd573444bc9f2e15542`, vérifié avec `git rev-parse HEAD`.
- Plage : `c36d2c3da83a76b1ef8470291df4026714f01f41..6eee76d6cd6e19dd04c10cd573444bc9f2e15542`, un seul commit, 18 fichiers.
- Je n'ai rien modifié ni commité dans l'arbre (`git status --short` vide). La contre-épreuve a tourné dans `/tmp/review-base`, supprimé ensuite.
- Tous les fichiers cités ci-dessous sont dans `git diff --name-only`, sauf ceux marqués « hors plage, lu pour contexte » :
  - `lib/cleaning/availability.js`, `lib/cleaning/apres-changement-regles.js`
  - `shared/menages-a-traiter.js`, `shared/calendar-core.js`
  - `apps/menages/public.html`, `lib/notifications/evenements-menages.js`

## Ce que j'ai mesuré

- **Suite complète sur `HEAD`** (fuseau Europe/Paris, heure réelle du 2 déc.) : 9868 tests, 9868 verts, `fail 0`.
- **Les 6 fichiers de test du lot + `tests/proposition-par-rang.test.js`** :
  - 0 rouge à J+60 et à J+200 (`tests/outils/horloge-decalee.js`).
  - 52 fichiers ménage/garde/prestataires (1475 tests) : 0 rouge avec `TZ=UTC HEURES=8` (23 h 18 UTC, soit 00 h 18 à Paris) et avec `TZ=Europe/Paris HEURES=7` (23 h 18 à Paris).
- **`node scripts/i18n-check.js`** : 1791 clés en fr, en et es.
- **Contre-épreuve** : les tests du lot copiés sur la base `c36d2c3`, extraite par `git archive`.
  - Rouges sur la base, et pour la bonne raison :
    - `cleaning-assign` : 10 tests (le retourné « échéance », les 4 PASSÉ de `deciderParGarde` sur la porteuse et les deux frontières, les 4 ÉCHÉANCE).
    - Q52 4b retourné.
    - `menages-mode-rang-dom` « PASSÉ : la fiche n'offre plus Proposer ».
    - `menages-public-offre` : les 3 ANNULÉ et PASSÉ « la dernière du tour refuse un ménage d'HIER » (sur la base, la relève est sollicitée : `escalade: true`).
    - `menages-reassignation` « Proposer sur hier → 409 ».
    - `pwa-prendre-menage` : 2 tests (`minuitParis` absent de `lib/`).
  - Verts sur la base, ce qui est attendu (non-régression) : « fenêtre J−1 pour les alertes », « à venir garde ses deux gestes », « Assigner sur hier », « d'office en mode proposer », « le ménage du jour se propose toujours ».
- **Cohérence des règles de jour** : 449 898 combinaisons (instant, date) sur 2026-2027, au pas de 7 minutes, pour les départs J−1, J et J+1. Résultat : 0 écart entre `departPasse`, `echeanceOffre(...) === null` et `!aVenir`. Aucune échéance passée, aucune après minuit à Paris. En revanche, 6145 échéances durent moins d'une heure (minimum 1 min au pas de 7 min). Script écrit dans `/tmp`, puis supprimé.
- **`minuitParis`** : les jours de changement d'heure sont justes.
  - `2026-03-29` → `03-28T23:00Z`, `2026-03-30` → `03-29T22:00Z`.
  - `2026-10-25` → `10-24T22:00Z`, `2026-10-26` → `10-25T23:00Z`.
  - Date illisible → `NaN` ; `echeanceOffre` ne borne alors pas (garde `Number.isFinite`).

## Constats

**1. DÉFAUT, à trancher par Thierry. Des propositions de quelques minutes, voire de quelques secondes, naissent entre 23 h et minuit le jour du départ.**
- Où : `lib/cleaning/assign.js:512-521`. La borne `Math.min(t, fin)` passe sous le plancher d'une heure.
- Mesuré : 6145 cas de moins d'une heure (voir plus haut).
- Scénario hôte : « Proposer » à 23 h 58 sur le ménage du jour.
  1. Le serveur répond 200 et la prestataire reçoit « à confirmer » avec une échéance à minuit, soit 2 minutes.
  2. Vers 00 h 00-00 h 05, le cron (`expirerPropositions`) passe la proposition en `expired`.
  3. Si personne ne porte le ménage : `orphaned`, et alerte à l'hôte vers minuit.
- Même chose dans l'escalade du cron : le rang 1 expire à 23 h 35, le rang 2 est posé à 23 h 40 avec 20 minutes.
- Trois textes deviennent faux pendant cette dernière heure :
  - le commentaire de `reassigner` (« UNE PROPOSITION DOIT LAISSER UN VRAI DELAI DE REPONSE… morte-née ») ;
  - celui d'`echeanceOffre` (« à UNE HEURE au moins ») ;
  - `pages/guide.html:363` (« jamais moins d'une heure par rang »), dans le même paragraphe que « à minuit ».
- `elargirToursEnCours` refuse déjà la dernière heure (son plancher) ; la pose et « Proposer », non.
- À noter : avant le lot, l'escalade continuait toute la nuit après minuit. Le lot améliore donc les choses ; ce constat ne porte que sur la dernière heure.
- Correction : décision produit.
  - Soit on accepte, et on corrige le guide et les commentaires.
  - Soit on ne propose plus dans la dernière heure du jour de départ. La coupure doit alors être posée au même endroit dans `deciderParGarde` (passé = fin du jour − 1 h ≤ maintenant) et dans `echeanceOffre`, sinon le constat 2 devient atteignable.

**2. MINEUR, latent. Deux appelants d'`echeanceOffre` ne traitent pas `null`.**
- Où :
  - `api/menages.js:1786` et `1799-1801` (`rattraperMenagesSansPersonne`) ;
  - `api/menages-public.js:1724`, écrit en `1533-1535` (`remplacanteApresRefus` → refus final).
- Avec un tour non vide et une échéance `null`, ils écrivent `proposee_a` sans `offer_expires_at`. Cela viole `menages_offre_datee` : `bilan.erreur` dans le premier cas, 503 dans le second.
- Ce n'est inatteignable aujourd'hui que parce que `departPasse` équivaut à « échéance null » (0 écart mesuré). L'affirmation de la spec §3.5 et de la KB, « tous ses appelants traitent déjà null », est donc inexacte pour ces deux-là.
- Exception déjà atteignable : `remplacanteApresRefus` lit l'horloge deux fois — `deciderParGarde` en `1688`, sans `maintenant`, puis `Date.now()` en `1724`. Si minuit passe entre les deux appels, qui sont synchrones et donc séparés de quelques microsecondes, le refus rend 503 et n'est pas enregistré (un nouvel essai passe).
- Correction :
  - un seul `maintenant` dans `remplacanteApresRefus` ;
  - traiter `null` comme `colonnesAssignation` (pas de tour) dans les deux appelants ;
  - un test qui fige l'invariant « tour non vide ⟹ échéance non null, au même instant ».

**3. MINEUR, front. La page juge « passé » selon la date du navigateur, le serveur selon Paris.**
- Où : `pages/menages.html:1054`, avec `AUJOURDHUI = toISO(new Date())` en `187` (`toISO` de `shared/calendar-core.js`, hors plage, lu pour contexte).
- Cas concrets :
  - **(a) Hôte à Paris, page restée visible après minuit** : elle ne se recharge que sur `visibilitychange` (`3043-3046`). « Proposer » reste affiché sur le ménage d'hier, et le serveur répond 409 avec un message clair. Sans dégât.
  - **(b) Hôte aux Antilles (UTC−4)** : chaque soir de 19 h locales (18 h l'été) à minuit, « Proposer » est affiché sur le ménage du jour, et le serveur le refuse en 409.
  - **(c) Hôte à La Réunion (UTC+4)** : de 00 h à 03 h locales (02 h l'été), « Proposer » est masqué alors que le serveur l'accepterait encore.
- Pas de faille : la garde serveur est en place. (b) et (c) sont déduits du code ; je n'ai pas fait d'essai en navigateur.
- Correction : calculer `passe` avec le jour de Paris (`toLocaleDateString('sv-SE', { timeZone: 'Europe/Paris' })`), ou faire envoyer l'indicateur par le serveur.

**4. MINEUR, information visible à l'intérieur d'un même compte.**
- Où : `api/menages-public.js:1393-1395`. Le 409 « Ce ménage a été annulé. » est rendu avant de vérifier que l'appelante est dans le tour (`1491` pour le refus ; condition `1428` pour l'acceptation), et ce chemin ne contrôle pas le périmètre du lien.
- Conséquence : toute prestataire active du compte peut désormais distinguer un ménage annulé d'un autre, sur n'importe quel bien du compte. Avant le lot, elle lisait « Cette offre n'est plus disponible » dans les deux cas.
- Limites : rien ne passe d'un compte à l'autre (la lecture filtre sur `user_id`). Il faut connaître le `booking_id` et la date. L'existence du ménage se lisait déjà avant le lot (404 contre 409).
- Correction : ne donner le message « annulé » qu'à une personne présente dans `tourLu`, sinon le 409 générique. Le refus doit toujours venir avant tout calcul.

**5. MINEUR, sans effet aujourd'hui.** Pour un départ passé, `deciderParGarde` rend quand même `passe: false` sur les branches `aucuneLiaison` et `trouDeGarde` (`assign.js:321-330`, via `AUCUNE_CANDIDATE`). Aucun code ne lit `passe` hors des tests. Un futur lecteur de ce champ serait trompé.

## Réponses point par point

**1. Chemins qui proposent.** Tous passent par `deciderParGarde` (vérifié par grep sur `echeanceOffre`, `proposee_a:` et `offer_expires_at:` non nuls) :
- création, réassignation, résurrection, rattrapage du writer : via `colonnesAssignation` ;
- `poserNouveauxTours` (1228) ;
- `elargirToursEnCours` (1421) ;
- `quiResteASolliciter` (1090) ;
- `remplacanteApresRefus` (1688) ;
- `rattraperMenagesSansPersonne` (1780).

Seule exception, gardée : « Proposer » de l'hôte (`reassigner`), qui rend 409 en `api/menages.js:1275-1283`, après les gardes de droits et de périmètre, sans écriture ni notification. Deux chemins écrivent `proposee_a` sans en créer :
- `rattraperBascule` convertit l'ancien `offered_to` et garde l'échéance ;
- `apres-changement-regles` ne fait que réduire un tour.

Aucun chemin ne peut encore proposer un ménage passé. Reliquat de transition : une proposition posée avant le déploiement garde son ancienne échéance, au plus +1 h.

**2. Appelants face à `null`.** Corrects : `colonnesAssignation`, `poserNouveauxTours` (`continue`), `reassigner` (409). Les deux autres : constat 2.

**3. Jour de Paris.** Correct, frontières été/hiver comprises (mesures ci-dessus). `api/menages-public.js` importe `minuitParis` (ligne 19), s'en sert en ligne 2339, et n'en garde aucune copie. La copie navigateur dans `apps/menages/public.html:2898` existait déjà (hors plage, lu pour contexte) et un test vérifie qu'elle reste identique à celle du serveur.

**4. Writer.** Aucune boucle d'écriture ni alerte répétée ajoutée par le lot :
- un ménage passé sans porteuse naît ou revient `unassigned`, `auto`, avec le motif « Depart passe » ;
- la boucle des non-assignés le saute sans écrire ;
- avec une porteuse : une seule écriture `accepted` ;
- la pose et l'élargissement n'écrivent rien ;
- une expiration ou un refus sans porteuse donnent `orphaned` + alerte, une seule fois (`differee` vaut `false` pour un passé, donc `quiResteASolliciter` laisse partir l'alerte).

L'alerte trou de garde à J−1, répétée à chaque cycle, existait avant le lot. Le lot fait disparaître l'alerte « jours non réglés » à J−1, ce que la spec demande. Nouveauté liée au constat 1 : l'alerte à l'hôte part vers minuit quand le tour d'un ménage du jour se termine à minuit.

**5. Constat (b).** Correct. La garde vient avant `tourLu`, avant le calcul de relève, les écritures et les notifications. Les trois `update` portent `.neq('status','cancelled')` (lignes 1433, 1504, 1563). Le journal n'est écrit qu'après une écriture réussie. Seule réserve : constat 4.

**6. Sécurité.** Pas de régression des droits ni du cloisonnement entre comptes. Seule réserve : constat 4.

**7. Tests.**
- Les deux retournements sont justifiés par la décision de Thierry, et seulement par elle. Le test Q52 vérifie `unassigned`, le motif et l'absence d'annonce, comme le demande la spec §3.4.
- Aucun test vacant.
- Trois remarques :
  - « PASSÉ : le ménage DU JOUR reste proposé » ne rougit sur la base que par `c.passe === false` (champ absent avant). C'est normal pour un test de non-régression.
  - « ANNULÉ : le refus final porte la condition » vérifie la présence du `.neq` sans jouer vraiment la course (lu `offered`, mis à jour `cancelled`). Il rougit bien si on retire la condition.
  - Manquent : un test de « Retirer la proposition » conservé sur un ménage passé (inventaire §7), et le test d'invariant du constat 2.

**8. Front.** Voir le constat 3.

---

## Suite donnée (2 décembre 2026, sans nouvelle review : aucun constat de sécurité)

Le lot ne touche pas l'envoi au voyageur : une review, et ses constats se corrigent sans nouvelle
review (CLAUDE.md, « UNE REVIEW PAR COMMIT »). Le constat 4 est classé MINEUR par la review
elle-même (information interne à un compte, rien d'un compte à l'autre).

1. **Décision de Thierry du 2 décembre 2026** (question posée : « ménage du jour, entre 23 h et
   minuit, une proposition ne laisserait que quelques minutes ») : **« Proposer quand même »**.
   Le comportement reste ; corrigés : le commentaire d'`echeanceOffre`, celui de `reassigner`,
   et `pages/guide.html` (« faite le soir même après 23 h, elle ne laisse que quelques minutes
   — « Assigner » reste alors le geste le plus sûr »). Spec §3.5 et KB le disent.
2. **Corrigé.** `remplacanteApresRefus` ne lit plus l'horloge qu'une fois (un `maintenant`
   passé à `deciderParGarde` et à `echeanceOffre`) ; une échéance `null` fait tomber le tour,
   dans `remplacanteApresRefus` comme dans `rattraperMenagesSansPersonne` (qui écrit désormais
   le tour effectif). Tests : invariant « tour non vide ⟹ échéance, au même instant » balayé
   minute par minute autour de minuit, été, hiver et deux changements d'heure
   (tests/cleaning-assign.test.js) ; échéance forcée à `null` dans la relève d'un refus
   (tests/menages-public-offre.test.js) et dans le rattrapage (tests/menages-liaisons.test.js).
   Spec et KB corrigées : leur phrase « tous ses appelants traitent déjà null » était fausse.
3. **Corrigé.** La fiche juge « passé » au jour de Paris, relu à chaque rendu
   (`jourDeParisCourant`, pages/menages.html), et non plus au jour du navigateur figé au
   chargement.
4. **Corrigé.** « Ce ménage a été annulé. » n'est dit qu'à une personne du tour ; les autres
   lisent « Cette offre n'est plus disponible », comme avant le lot. La garde reste avant tout
   calcul. Test ajouté.
5. **Corrigé.** `passe` est calculé avant toute sortie de `deciderParGarde` et porté par les
   branches « aucune liaison » et « trou de garde ». Test ajouté.
- Remarque 7 : ajouté le test « Retirer la proposition » conservé sur un ménage passé
  (tests/menages-mode-rang-dom.test.js).

Contre-épreuve des tests de correction contre le premier commit `6eee76d6` (`git archive` hors
de l'arbre) : rouges — « drapeau sur toutes les branches », « annulé dit seulement au tour »,
« échéance nulle » (relève d'un refus et rattrapage). Verts sur `6eee76d6`, attendu
(non-régression) : l'invariant (la garde le tenait déjà, sauf la double lecture d'horloge, que
le test ne peut pas forcer) et « Retirer la proposition ».
