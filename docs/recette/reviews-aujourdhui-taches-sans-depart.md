# Review du lot « Accueil : tâches d'un membre sans droit Ménages » (branche `aujourdhui-taches-sans-depart`)

Lot qui ne touche pas l'envoi au voyageur : une review. Aucun constat de
sécurité : les défauts et les mineurs sont corrigés sans nouvelle review
(CLAUDE.md, « une review par commit »). Le rapport est recopié mot pour mot.

## Review 1 — reçue le 17 décembre 2026

- Lancée sur : `/home/claude/hotesmart`, branche `aujourdhui-taches-sans-depart`,
  plage `0aff4177fc094a240f96d312f2f4d3322b884c79..e470a1e7d4fe58bd5dcf452314b0dce85a403759`.
- Contrôle d'arbre : arbre, branche, HEAD et plage déclarés = ceux du brief.
- Contrôle des fichiers cités : les trois fichiers du diff ; les autres sont
  annoncés comme lus hors du diff.

### Rapport

Arbre lu : /home/claude/hotesmart. Branche : aujourdhui-taches-sans-depart. HEAD : e470a1e7d4fe58bd5dcf452314b0dce85a403759. Plage : 0aff4177fc094a240f96d312f2f4d3322b884c79..e470a1e7d4fe58bd5dcf452314b0dce85a403759, soit un commit et trois fichiers : api/ecran/aujourdhui.js, docs/kb/aujourdhui.md, tests/ecran-aujourdhui-isolation.test.js.

Lus hors du diff : api/menages.js, shared/aujourdhui.js, pages/aujourdhui.html, shared/i18n/fr.json, lib/bookings-snapshot-status.js, lib/bookings-snapshot.js, lib/biens-vivants.js, lib/permissions.js, lib/attribution-prestataire.js, lib/cron-channel-reviews.js, lib/cron-arrival-code.js, lib/alert-notify.js, lib/cron-classify.js, lib/guestflow/brouillons-dus.js, api/messages.js, docs/kb/dettes-v1.md (dette 117), REVIEW.md (règles 19, 20, 22).

Je n'ai rien écrit dans l'arbre. Tout le travail s'est fait sur des copies `git archive` dans /tmp : /tmp/rev-apres, /tmp/rev-avant, /tmp/rev-full, /tmp/demo et /tmp/mut-work, avec les scripts de mutation dans /tmp/mut-scripts.

#### SÉCURITÉ

Aucune fuite trouvée. Le détail est dans « Vérifié sans constat ». Il y a une faiblesse de test sur la garde de périmètre, classée en mineur m-4.

#### DÉFAUTS

**D-1. Une tâche dont le départ est périmé ne se complète pas : le membre perd ce que le titulaire voit.**
- Où : api/ecran/aujourdhui.js:399 et :414. Seule une tâche avec `!t.departure` est candidate.
- Scénario :
  - Une tâche `status: 'pending'` est créée avec un départ, par exemple `info_unknown` dans lib/cron-classify.js:1193 ou une escalade à :1916. Son départ est le 12 décembre.
  - Le voyageur déplace son séjour du 5 au 8 janvier.
  - Aucun writer ne remet `agent_tasks.departure` à jour. J'ai vérifié tous les `update` de la table. lib/guestflow/brouillons-dus.js:236-240 n'expire que les `pending_validation`.
  - Le 17 décembre, le titulaire garde la tâche par `enCoursSansBien`, et le membre la perd.
- Preuve dans /tmp/demo, test D1 : titulaire `['S']`, membre `[]`.
- Correctif :
  - Les candidates deviennent `t.book_id != null && (!t.departure || String(t.departure).slice(0,10) < jour)`.
  - Quand un séjour actif est trouvé dans la fenêtre, on remplace `departure` et `arrival` par ceux du cœur, qui sont la vérité.
  - Une tâche dont le départ est déjà ≥ jour est gardée de toute façon : elle ne coûte aucune lecture.
  - Ce correctif élargit la liste d'identifiants, donc il faut D-3 avec lui.

**D-2. Pour un membre à périmètre « all », des séjours rattachés à aucun bien du compte font apparaître des tâches que le titulaire ne voit pas.**
- Où : api/ecran/aujourdhui.js:416-422 et :444.
- Ce que fait `/api/menages` : il ne lit que `.in('property_id', properties.map(p => p.provider_property_id))`, sur les biens dont `provider_property_id` n'est pas nul (api/menages.js:136-143 et :186-189).
- Ce que fait le lot : `bornerRef` ne filtre rien quand le périmètre est « all ». Toutes les lignes du compte sont donc lues, y compris celles d'une clé morte. Et `providerDe` ne connaît pas ce bien : un statut brut Beds24 « black » passe alors pour `confirmed`.
- Le cas est réel et mesuré. La dette 117 (docs/kb/dettes-v1.md:136) décrit des séjours restés sous `169567` après la bascule, avec un statut que `mergeSnapshot` ressuscite, et « deux bascules sont encore attendues ».
- Preuve dans /tmp/demo, test D2 : titulaire `[]`, membre `['O']`.
- Correctif : à :444, ajouter `if (!providerDe.has(String(r.property_id))) continue`. On retrouve exactement la population de `/api/menages`.

**D-3. La liste `.in('booking_id', ids)` peut dépasser la longueur d'URL admise.**
- Où : api/ecran/aujourdhui.js:419. La liste peut compter jusqu'à 200 identifiants (TACHES_MAX).
- Mesure locale avec postgrest-js, sans aucun appel réseau, pour des identifiants UUID (ceux de Channex) :

| Identifiants | Longueur d'URL |
|---|---|
| 50 | 2 216 octets |
| 100 | 4 166 octets |
| 150 | 6 116 octets |
| 200 | 8 066 octets |

- Ces longueurs ne comptent pas encore le `.in('property_id', …)` d'un membre restreint.
- Le dépôt situe le mur à environ 8 Ko : lib/attribution-prestataire.js:100-110 (`MAX_IDS = 150`) et lib/cron-channel-reviews.js:306-310 (paquets de 100).
- Au-delà du mur, la lecture échoue et le lot pousse `taches_sejours`. Toutes ces tâches disparaissent, et D-4 s'y ajoute.
- Le compte de Thierry porte 222 tâches ouvertes. Je n'ai pas pu mesurer combien n'ont pas de départ.
- Correctif : des paquets de 100 identifiants lus en parallèle, chacun passé par `compter`. Ou un rpc SQL.

**D-4. La panne est nommée, mais l'écran ne lit pas ce nom : il affiche « Rien à valider ».**
- Où : api/ecran/aujourdhui.js:435 et :438. Côté page, pages/aujourdhui.html:1186-1189 : `tachesPlafonnees` ne lit que `'taches'`. Puis pages/aujourdhui.html:1209-1212 affiche l'état vide `validate.empty` (« Rien à valider ») ou un compte exact.
- Scénario : la lecture des séjours échoue (ou bute sur D-3). Un membre dont les tâches n'ont pas de départ lit « Rien à valider ». C'est un écran menteur : le serveur sait que la liste est incomplète, et l'écran affirme le contraire.
- Ce n'est pas une régression : avant le lot, ces tâches disparaissaient aussi. Mais le nom posé par le lot n'est lu par personne.
- Correctif :
  - Dans la page, traiter `indisponibles` ou `tronquees` contenant `taches_sejours` comme le plafond : compte affiché « N+ », et un libellé « liste incomplète » à la place de « Rien à valider » (nouvelle clé i18n, plus un test DOM).
  - Si le lot ne s'étend pas à la page, l'inscrire comme dette au KB.

#### MINEURS

**m-1. Périmètre sans clé UUID (`uuidIntrouvable`, ligne :426) : la carte des providers est vide, et rien ne le dit.**
- Un blocage Beds24 brut devient un séjour.
- `lireBiens` sort avant de pousser `'biens'` pour un membre qui n'a que `messages`, donc `indisponibles` reste vide.
- Preuve dans /tmp/demo, test D3 : titulaire `[]`, membre `['K']`, `indisponibles []`.
- Correctif : lire `properties` par `provider_property_id` avec `bornerRef`. La colonne est de type texte, donc pas de 22P02 et plus besoin de la branche `uuidIntrouvable`. C'est aussi le filtre de `/api/menages` (`filtrePerimetreSql(…, 'provider_property_id')`). Avec D-2, le cas est fermé.

**m-2. Le repli par réservation seule (:446 et :449) garde la première ligne lue, sans `.order`.**
- Pour une tâche clée en UUID (cas E), ou pour un identifiant Beds24 réutilisé sur deux biens du périmètre, les dates écrites dans la tâche peuvent venir de l'autre bien. Et lequel l'emporte peut changer d'une requête à l'autre.
- Le résultat « garder ou retirer » est inchangé : `enCoursSansBien` fait pareil, et toutes les lignes lues sont dans la fenêtre. `carteTache` n'affiche pas ces dates. Seul le JSON porte des dates possiblement fausses.
- Correctif : ajouter `id` au select de `properties`, convertir `t.property_id` de l'UUID vers la clé provider avant la clé composite, et garder le repli seulement en dernier.

**m-3. Règle 19.**
- Trois des quatre tests neufs rougissent contre le code d'avant, chacun pour sa raison :
  - le départ de A vaut `null` ;
  - le membre voit `['D']` au lieu de `['A','D','E']` ;
  - « la panne est muette ».
- Le quatrième (« ne paient aucune lecture de plus ») reste vert contre le code d'avant. Contre la version naïve, garde `!droits.menages` retirée (M11), il rougit. Mais son en-tête ne dit pas que c'est un test de non-régression, comme la règle 19 §2 le demande.

**m-4. Le contre-contrôle de périmètre est seulement structurel (règles 20 et 22).**
- Retirer `bornerRef` sur les séjours (M2) n'est rattrapé que par l'assertion `bornes(lecture)`.
- Le comportement ne change pas : R1@BULLE_REF est lue avant R1@AUTRE_REF, et `parResa` garde la première.
- Si l'on inverse l'ordre des lignes de fixture (M2b), E prend le départ du bien interdit (2027-01-16) : le contrôle devient comportemental.
- M1 (sans `user_id`) est dans le même cas : aucune ligne d'un autre compte dans les fixtures.
- Correctif : ajouter une tâche sur BULLE_UUID dont la réservation n'existe que sur AUTRE_REF, et une ligne d'un autre compte sous la clé BULLE_REF. Pour les deux, exiger un départ `null`.

**m-5. Mutations restées vertes.**

| Mutation | Ce qu'elle change |
|---|---|
| M7 | `.gt` au lieu de `.gte` : le départ du jour est exclu |
| M8 / M8b | fenêtre de 399 ou de 450 jours |
| M10 | l'arrivée est écrasée sans condition |
| M13 | la troncature n'est plus annoncée |
| M14 | `biens.error` est avalé |
| M15 | la réservation seule passe avant le couple |
| M16 | `.limit` retiré |
| M18 | après la panne, le code continue au lieu de sortir — sans effet sur le résultat, donc pas un trou de test |
| M19 | un départ déjà porté est écrasé |

- M19 est vert parce que l'assertion sur D ne peut pas échouer : il n'y a pas de séjour R4 dans les fixtures (règle 19 §4).
- Fixtures à ajouter : départs à `dans(0)`, `dans(400)` et `dans(401)` ; un séjour R4 avec un autre départ ; une tâche avec arrivée mais sans départ ; `pannes: ['properties']`.

**m-6. Les filets génériques ne couvrent pas les nouvelles lectures.**
- Le test « CHAQUE lecture du membre restreint est bornée » (tests:693) et le tamis de la réponse (:906) tournent avec TOUS_DOMAINES, et sans tâche dépourvue de départ. `completerDeparts` ne s'y exécute donc jamais.
- Correctif : rejouer le filet générique avec `domaines: ['messages']` et une tâche sans départ.

**m-7. Le test de parité (tests:1623) recopie la règle du titulaire à la main.**
- Son oracle est `status === 'confirmed' && property_id === BULLE_REF`, une troisième copie de la règle.
- Ses fixtures ne peuvent pas exercer D-1 ni D-2. Les scénarios D1 et D2 de /tmp/demo sont rouges aujourd'hui, et ils feraient les bons tests.

**m-8. Une exception dans `completerDeparts` emporterait toute la liste.**
- La fonction tourne sous `sur('taches', …)`. Une exception, et non un `{error}`, mettrait `taches` à `null` : toute la liste serait perdue au lieu d'être nommée `taches_sejours`.
- La probabilité est faible. Correctif : un try/catch local qui nomme la panne.

**m-9. Performance.**
- Pour ce membre, le bloc des tâches fait deux allers-retours en série. Cela reste dans le `Promise.all` général.
- La lecture de `properties` n'a pas de borne de lignes, comme `lireBiens`.
- Sans `.order`, une troncature garderait un sous-ensemble arbitraire. Ce n'est pas atteignable avec 200 identifiants au plus.

#### KB (docs/kb/aujourdhui.md:71)

Trois points sont inexacts :
- « Même règle que /api/menages » : `/api/menages` se borne aux biens présents dans `properties` (voir D-2). Et « clé bien + réservation puis réservation seule » est la règle de `tachesOuvertes`, pas celle de `/api/menages`.
- « Exactement les tâches du titulaire » : c'est faux dans les cas D-1, D-2 et m-1.
- « Une panne se nomme taches_sejours » : c'est vrai dans le JSON, mais l'écran affiche alors « Rien à valider » (D-4). Le KB ne dit pas non plus que seules les tâches à départ nul sont complétées, ni que la lecture ne part que si au moins une tâche en manque.

#### VÉRIFIÉ SANS CONSTAT

- **Compte.** `.eq('user_id', compte)` est posé sur les deux lectures, et le compte vient de la garde.
- **Forme des clés.** `bornerRef` borne `bookings_snapshot.property_id` (texte) et `bornerUuid` borne `properties.id` (uuid) : le piège UUID est respecté. Le code n'utilise que `.in`, jamais `.or`.
- **Membre sans `messages` ou périmètre vide.** Lancé dans /tmp/demo (test D5) : zéro lecture des séjours des tâches dans les deux cas.
- **Hors périmètre.** Les séjours sont bornés, donc le repli par réservation ne peut apparier qu'à l'intérieur du périmètre. Aucune date d'un bien interdit n'apparaît dans la réponse.
- **Donnée apprise.** Les dates de séjour du périmètre sont déjà servies à `messages: read` par api/messages.js:1315-1316 (`firstNight` / `lastNight`). Aucune nouvelle classe de donnée n'est exposée.
- **Parité confirmée sur les autres points :**
  - biens archivés : jamais « épuisés » tant qu'un séjour reste dans la fenêtre, d'après `archivesEpuisees` ;
  - statut : même `isActiveStatus` (lib/bookings-snapshot réexporte lib/bookings-snapshot-status), avec le provider du bien en défaut ;
  - fenêtre [jour, jour+400] : la même que le `from`/`to` envoyé par la page (pages/aujourdhui.html:1130) ;
  - départ du jour : bien inclus (test D4 vert).
- **Titulaire et membre avec `menages`.** Zéro lecture de plus : le test 3 est vert, et M11 le fait rougir.
- **Horloge.** `finSejours` (:237-240) est dérivé de `jour`, et `jourParis` n'est toujours appelé que deux fois (test :1273 vert).
- **Compteur.** `compter` passe sur les deux lectures, donc `Server-Timing` et `cout` les comptent.
- **Banc (règle 22).** Il applique bien ses filtres, y compris `snapshot->>departure`, et le typage uuid de `properties.id`.
- **Suites lancées.**
  - Fichier de tests du lot : 46/46.
  - Horloge décalée à J+1, J+30, J+200 et J+400 : 46/46 à chaque palier.
  - Fichiers `aujourdhui*`, `accueil*` et `ecran*` : 414/414.
  - La suite complète, je ne l'ai pas mesurée : elle a dépassé 590 s dans mon exécution et a été coupée.

Rien de nouveau à garder en mémoire.

### Suite donnée (sans nouvelle review)

- D-1 : candidate = réservation présente et départ absent OU passé ; quand le
  cœur donne un séjour actif, départ ET arrivée sont remplacés. Testé (tâche S).
- D-2 : un séjour rattaché à aucun bien du compte ne compte plus (population
  de `/api/menages`). Testé (tâche O, clé 169567).
- D-3 : réservations par paquets de 100, lus en parallèle, chacun compté.
  Testé (200 tâches → deux paquets de 100).
- D-4 : la page lit `taches_sejours` (indisponible ou tronqué) : compte
  « N+ », et « Lecture impossible, rechargez la page » (`validate.unavailable`,
  fr/en/es) au lieu de « Rien à valider ». Tests vm sur `renderTaches`, deux
  mutants rouges. Le plafond de 200 (`taches`) garde son comportement.
- m-1 : les biens se lisent par `provider_property_id` avec `bornerRef`
  (colonne texte) ; la branche `uuidIntrouvable` disparaît. Testé (périmètre
  sans clé UUID, blocage Beds24).
- m-2 : `id` au select des biens ; la clé UUID d'une tâche est ramenée à la
  clé provider avant le couple ; lecture ordonnée par bien. Testé (tâche E,
  l'autre bien rendu en premier).
- m-3 : en-tête « non-régression » sur le test de coût.
- m-4 : tâche X (réservation seulement hors périmètre) et Y (réservation d'un
  autre compte sous la même clé) : départ `null` exigé.
- m-5 : départs à +0, +400, +401 ; séjour R4 qui contredit un départ déjà
  porté ; arrivée sans départ ; panne de `properties` ; troncature à 1000 ;
  plafond `.limit` et ordre vérifiés. Mutants rejoués : 17, tous rouges.
- m-6 : le filet générique (compte + borne de chaque lecture) est rejoué pour
  un membre `messages` seul ; `bornes()` reconnaît `provider_property_id`.
- m-7 : l'oracle du titulaire passe par `isActiveStatus` du dépôt et les biens
  du compte ; ses fixtures portent les cas D-1 et D-2.
- m-8 : try/catch local, l'exception se nomme `taches_sejours`. Testé.
- m-9 : noté ; la lecture des biens est bornée par le périmètre.
- KB : réécrit (candidates, population, appariement, coût, lecture par la page).
