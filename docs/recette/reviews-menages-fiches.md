# Reviews du lot « Fiches ménage — lot 1 » (branche `menages-fiches`)

Lot qui ne touche PAS l'envoi au voyageur : deux reviews au plus. La review 1 a
trouvé deux constats de SÉCURITÉ (S1, S2) ; leurs correctifs ont été relus UNE
fois (review 2, limitée à leur diff), qui n'a trouvé aucun constat de sécurité.
Ce que la review 2 a relevé est corrigé sans nouvelle review (CLAUDE.md, « une
review par commit »).

⚠ **Trace écrite le 23 décembre 2026, après coup**, à la demande du chef de
file (remise de `60196d78` refusée : trace absente). Le **rapport de la
review 2 est recopié mot pour mot**. Le **rapport brut de la review 1 a été
perdu au compactage de la session** : le retour du sous-agent n'est conservé ni
sur le disque, ni dans l'historique relu de la conversation, qui garde en
revanche le BRIEF. La section de la review 1 est donc **reconstituée**, et elle
le dit à chaque endroit où c'est le cas — même geste que la trace
d'`accueil-voyageur` (`docs/specs/spec-accueil-voyageur.md` §9, « Review 1 —
NON TRACÉE, NON COMPTÉE »). Ce qui en est sûr :
le brief (recopié de l'historique), et le commit qui a corrigé chaque constat.
Ce qui ne l'est pas : la formulation des constats, et la déclaration d'arbre
faite par la review elle-même. **Le chef de file décide si cette review 1 se
compte.**

Commits du lot, base `main` `33d6878eb82b6bbf46711e6596ba34c434f939c4` :

| commit | contenu |
|---|---|
| `67080e61d861fd431c17e369cd59befed004f170` | tête relue par la review 1 (lot complet) |
| `e33d0e8ef041f8b2602dc2dbbe91a44828a14c86` | correctifs de la review 1, relus par la review 2 |
| `60196d789dfd3920e20dc24d30835e2d4c6ecffe` | constats de la review 2, sans nouvelle review |

## Review 1 — 22-23 décembre 2026 (rapport brut perdu, constats reconstitués)

- Lancée sur (recopié du brief) : worktree `/home/claude/hotesmart-fiches`,
  branche `menages-fiches`, plage
  `33d6878eb82b6bbf46711e6596ba34c434f939c4..67080e61d861fd431c17e369cd59befed004f170`.
  Le brief disait « Ne sors pas de cet arbre (ne lis pas /home/claude/hotesmart,
  autre lot). Commence ton rendu en disant quel arbre et quel SHA tu as lus »,
  et listait les fichiers du diff.
- **Contrôle d'arbre : NON RECOPIABLE.** La ligne d'en-tête de la review
  (arbre et SHA lus) est perdue avec son rapport. Ce qui l'atteste
  indirectement, et seulement indirectement : chacun des constats ci-dessous
  porte sur un fichier de `git diff --name-only 33d6878e..67080e61`, et chacun a
  été retrouvé au lieu décrit dans `67080e61` au moment de le corriger.
- **Fichiers cités (reconstitués)**, tous dans `git diff --name-only
  33d6878e..67080e61` : `api/menages-public.js`, `api/menages.js`,
  `lib/cleaning/fiche.js`, `apps/menages/public.html`, `pages/menages.html`,
  `pages/guide.html`, `docs/specs/spec-fiches-menage.md`, `docs/kb/menage.md`,
  `tests/fiches-menage.test.js`, `tests/fiches-menage-dom.test.js`.
  **Contexte hors diff** : S3 porte sur la suppression d'un compte, que le lot
  ne touche pas (dette 171, `docs/kb/dettes-v1.md`) ; le fichier exact qu'elle
  citait n'est pas recopiable. `tests/fiches-menage-pwa-dom.test.js`, qui
  apparaît dans la colonne « corrigé dans », n'est pas cité par la review : il
  est CRÉÉ par le correctif de T3.

### Constats (reconstitués) et commit qui corrige chacun

| constat | gravité | où | ce qui se passait | corrigé dans |
|---|---|---|---|---|
| R1·S1 | **SÉCURITÉ** | `api/menages-public.js` (lecture de la fiche), `lib/cleaning/fiche.js` | `public_tokens.property_ids` vide veut dire « tous les biens du compte » : une prestataire lisait la fiche — l'entrée du logement, ses photos — de logements où elle ne travaille pas | `e33d0e8e` : `biensConfies` (liaison active OU ménage non annulé qu'elle porte depuis J−14, borné par le périmètre du lien), lue par la fiche ET par le planning (champ `fiches`) |
| R1·S2 | **SÉCURITÉ** | `apps/menages/public.html` | la fiche gardée hors ligne (texte et photos) n'était jamais effacée : lien régénéré, logement retiré, autre lien sur le même téléphone | `e33d0e8e` : `oublierFiches` (403/404 un logement, 401 ou autre jeton tout), `appliquerFichesDuServeur`, relecture serveur avant affichage en ligne |
| R1·S3 | gravité non recopiable ; aucune lecture ouverte | suppression de compte (hors lot) | les photos du bucket `menage-fiches` restent quand un compte est supprimé : `menage_fiche_photos` part en cascade, plus rien ne désigne les fichiers | **noté, pas corrigé** : ajouté à la dette 171 dans `e33d0e8e` |
| R1·C1 | correction | `apps/menages/public.html` | démarrée hors ligne, la PWA n'offrait aucune porte vers la fiche gardée | `e33d0e8e` : carte « Fiches des logements » peinte depuis la liste gardée |
| R1·C2 | correction | `apps/menages/public.html` | la porte (« Biens affichés ») n'existait que pour les logements ayant des ménages affichés | `e33d0e8e` : carte servie par le planning (`fiches`) |
| R1·C3 | correction | `pages/menages.html` | un texte tapé pendant l'enregistrement était perdu au retour | `e33d0e8e` : le brouillon plus récent reste |
| R1·C4 | correction | `pages/menages.html` | changer de logement pendant un envoi affichait la réponse sur l'autre logement | `e33d0e8e` : sélecteur éteint pendant l'envoi, logement et lecture revérifiés au retour |
| R1·mineurs | mineur | `pages/menages.html`, `lib/cleaning/fiche.js`, `api/menages.js` | 403/404 traités comme une panne (« Réessayer ») ; erreur de retrait du fichier non journalisée ; `<img>` sans adresse ; « Quitter sans enregistrer » après un changement de logement ne menait pas au logement demandé ; commentaire d'en-tête d'`ecrireNote` séparé de sa fonction par le nouveau bloc | `e33d0e8e` |
| R1·doc | mineur | `docs/specs/spec-fiches-menage.md`, `pages/guide.html`, `docs/kb/menage.md` | nom du writer faux (`lib/menages/…`), repère inexistant `menages.fiche-rubrique`, porte « sur la bulle », promesse hors ligne, description des tests | `e33d0e8e` |
| R1·T1 | test | `tests/fiches-menage.test.js` | le banc PGlite n'avait pas les droits par défaut de Supabase : le contrôle « aucun droit client » serait vert sans les `revoke` | `e33d0e8e` : droits par défaut + contre-épreuve sans `revoke` |
| R1·T2 | test | `tests/fiches-menage-dom.test.js` | « rien au chargement » ne prouvait rien (le banc retire `init()`) | `e33d0e8e` : assertion retirée, test des appelants de `chargerFiche` |
| R1·T3 | test | `tests/fiches-menage.test.js` | la logique hors ligne de la PWA n'était traversée par aucun test exécuté (expressions régulières seulement) | `e33d0e8e` : `tests/fiches-menage-pwa-dom.test.js`, qui exécute le bloc dans jsdom |
| R1·T4 | test | `tests/fiches-menage.test.js` | aucun test qu'une écriture déléguée va au compte du titulaire | `e33d0e8e` |
| R1·T5 | test | `tests/fiches-menage-dom.test.js` | aucun test d'injection | `e33d0e8e` : texte et légende piégés, côté hôte et côté PWA |

Contre-épreuve des correctifs : les tests neufs rougissent contre `67080e61`
(copie `git archive` hors de l'arbre). Suite complète sur `e33d0e8e` :
11918/11918.

## Review 2 (correctifs de sécurité) — 23 décembre 2026

- Lancée sur : worktree `/home/claude/hotesmart-fiches`, branche
  `menages-fiches`, plage
  `67080e61d861fd431c17e369cd59befed004f170..e33d0e8ef041f8b2602dc2dbbe91a44828a14c86`.
- Contrôle d'arbre : l'arbre, la branche, le HEAD (`e33d0e8e`, arbre propre)
  et la plage déclarés par la review en tête de son rapport sont ceux du brief.
- Contrôle des fichiers cités : `api/menages-public.js`,
  `apps/menages/public.html`, `lib/cleaning/fiche.js`, `pages/menages.html` et
  `tests/menages-public-filtre-presta.test.js` sont tous dans
  `git diff --name-only 67080e61..e33d0e8e`. M3 cite
  `apps/menages/public.html:3195` en le disant « non modifié » : la LIGNE ne
  l'est pas, le fichier est dans le diff — elle est citée parce que S1 change
  son effet. `/tmp/rr-fiches` est la copie hors de l'arbre où la review a fait
  ses essais.

### Rapport

**Arbre lu** : /home/claude/hotesmart-fiches · **branche** : menages-fiches · **HEAD** : e33d0e8ef041f8b2602dc2dbbe91a44828a14c86 · **plage** : 67080e61d861fd431c17e369cd59befed004f170..e33d0e8ef041f8b2602dc2dbbe91a44828a14c86 (arbre propre, rien modifié ; les essais ont été faits dans /tmp/rr-fiches).

Fichiers de la plage (`git diff --name-only`) :
api/menages-public.js, api/menages.js, apps/menages/public.html, docs/kb/dettes-v1.md, docs/kb/menage.md, docs/specs/spec-fiches-menage.md, lib/cleaning/fiche.js, pages/guide.html, pages/menages.html, shared/i18n/en.json, shared/i18n/es.json, shared/i18n/fr.json, tests/fiches-menage-dom.test.js, tests/fiches-menage-pwa-dom.test.js, tests/fiches-menage.test.js, tests/menages-public-filtre-presta.test.js, tests/menages-rang-et-vu.test.js

Tests passés dans l'arbre : les 5 fichiers du lot donnent 132/132. Tous les fichiers de tests qui touchent le planning, la PWA ou le module fiche donnent 1112/1112.

## Verdict : aucun constat de SÉCURITÉ. S1 est fermé. S2 est fermé, sauf un reste en cas de course, que l'app ne peut pas afficher (C1).

**S1, vérifié point par point :**
- **Ordre des gardes de `ficheDuLogement`** (api/menages-public.js:1914-1942) : jeton (503 ou 401), puis personne active (503 ou 401), puis `bien` (400), puis `biensConfies` (503 sur panne, 403 si non confié), puis `bienDuCompte` (503 ou 404), puis seulement la lecture. Un logement non confié ne lit rien.
- **`profilId` nul** : la liste rendue est vide, donc 403. Un profil inactif est refusé avant (401).
- **Ménage annulé ou d'une autre prestataire** : exclus (`neq status cancelled`, `eq provider_id`). `status` est NOT NULL, donc le `neq` ne perd aucune ligne.
- **Autre compte** : `user_id` filtre les deux lectures de `biensConfies`, `bienDuCompte` et `lireFiche`.
- **`bien` piégé** : comparaison exacte sur une chaîne. Un paramètre répété devient une chaîne jointe, donc 403.
- **Planning et fiche** : même fonction, même `depuis`, même borne de périmètre.
- **Remplaçante** : les tours de proposition sont tirés des liaisons actives, donc une remplaçante sollicitée peut se préparer.
- **Champ `fiches` du planning** : mesuré par un essai dans /tmp, il rend seulement `[{"id":"209413","nom":"La bulle"}]`. Il est borné au compte et au périmètre, et vaut `null` sur panne grâce au `.catch`. Le planning n'est pas cassé par une panne de `biensConfies`.

**S2, vérifié :**
- **En ligne** : la fiche passe par le serveur avant tout affichage.
- **Effacements** : un 403 ou 404 efface ce logement ; un 401 ou un autre jeton efface tout.
- **Aperçu** : aucune écriture ni effacement côté hôte (APERCU gardé partout).
- **Service worker** : l'app ne met en cache ni `/api/` ni `supabase.co`, donc il ne garde ni le JSON de la fiche ni les adresses signées.

**XSS** : rien trouvé. La carte et la vue de la fiche échappent l'id, le nom, le texte, la légende et l'id de photo. Le message de refus côté hôte passe par `esc(t())`.

## CORRECTION

**C1. Course : des photos restent dans le cache après l'oubli d'un logement, et plus rien ne les efface** — apps/menages/public.html:3892-3904 (`garderPhotosFiche`), avec 3870-3887 et 3839-3857.
- **Scénario** : la fiche B1 répond 200, puis `garderPhotosFiche` télécharge les photos une à une (jusqu'à 32 de 2 Mo, donc long en 3G). Pendant ce temps, une relecture du planning rend `fiches` sans B1 : le texte est effacé, et les photos déjà là aussi. Mais les `cache.put` qui suivent remettent les autres photos. Elles ne sont plus référencées par aucune fiche gardée, donc ni un 403 ni la liste ne les effaceront ; seuls un 401 ou un changement de jeton le feront.
- **Reproduit dans /tmp** : les 4 photos p1 à p4 restent dans `menages-fiches-photos-v1`, avec une garde à `fiches: {}`.
- **Portée** : l'app n'y donne plus accès (aucune fiche gardée ne les désigne). Ce n'est donc pas une réouverture, mais l'effacement promis par S2 n'a pas lieu.
- **Même famille, sans gravité** : un 200 arrivé après le retrait remet la fiche dans la garde. Ça se répare à la relecture suivante du planning en ligne, et la carte (qui suit `liste`) ne l'affiche pas.
- **Même effet hors course** : un stockage local plein. `ecrireGarde` échoue sans rien dire, alors que les photos sont déjà en cache.
- **Correctif** : à chaque oubli et à chaque relecture du planning, balayer `cache.keys()` et supprimer toute photo `/__fiche-photo/<id>` qu'aucune fiche gardée ne désigne ; dans `garderPhotosFiche`, revérifier avant chaque `put` que le logement est encore dans la garde.

**C2. Le correctif a rendu aveugle un garde-fou existant** — tests/menages-public-filtre-presta.test.js:253.
- **Cause** : le test « un ménage ANNULÉ ne revient pas au planning » prend `journal.find(a => a.table === 'menages')`. La première lecture de `menages` est désormais celle de `biensConfies`, lancée en parallèle (vérifié dans /tmp). Le test vérifie donc le `neq` de `biensConfies`, plus celui de la liste du planning.
- **Contre-épreuve** : en retirant `.neq('status', 'cancelled')` de `requeteMenages` (api/menages-public.js:857), le test reste vert.
- **Correctif** : `journal.find(a => a.table === 'menages' && a.or)`, comme pour les deux autres tests corrigés dans ce fichier.

## MINEUR

**M1. Le câblage de S2 et la borne de S1 ne sont pas tenus par les tests.** Trois contre-épreuves dans une copie dans /tmp, aucun rouge de plus :
- (i) Retirer `appliquerFichesDuServeur(data.fiches)` et `if (res.status === 401) oublierFiches(null)` de `loadData` (apps/menages/public.html:2107 et 2117). Le test de la PWA n'extrait que le bloc de la fiche, donc l'effacement principal de S2 (un logement retiré via le planning) n'est pas tenu.
- (ii) Retirer `.gte('departure_date', depuis)` (lib/cleaning/fiche.js:192). Une prestataire garderait alors à vie la fiche de tout logement où elle a fait un ménage.
- (iii) Aucun test ne lit le champ `fiches` de la réponse du planning : seulement id et nom, et `null` sur panne.
- **Correctif** : trois tests ciblés.

**M2. Un logement confié au nom vide disparaît de la carte** — api/menages-public.js:1236.
- `filter(r => propNameById[r])` écarte un logement confié dont le nom est `''`. La PWA oublie alors sa fiche à chaque chargement, alors que `ficheDuLogement` la sert en 200.
- **Correctif** : tester la présence de la clé (`r in propNameById`) plutôt que la valeur.

**M3. Le bouton de la fiche d'un ménage peut mener à un refus** — apps/menages/public.html:3195 (non modifié, mais son effet change avec S1).
- La fiche d'un ménage affiche « Fiche du logement » pour tout ménage : un ménage « à prendre » sur un logement non confié, ou proposé à la main hors liaison. Le serveur répond maintenant 403 « pas disponible ».
- **Correctif** : n'afficher le bouton que si `m.propId` figure dans `lireGarde().liste`.

**M4. Coût des nouvelles lectures** — lib/cleaning/fiche.js:190-192 et api/menages-public.js:1930-1936.
- La lecture `menages` de `biensConfies` n'a pas de borne haute et rend une ligne par ménage. Au-delà de 1000 lignes elle serait tronquée en silence (sans danger, puisque ça ne fait que retirer des logements), et elle coûte à chaque planning.
- Dans `ficheDuLogement`, `biensConfies` puis `bienDuCompte` sont lancés l'un après l'autre.
- Le planning, lui, ajoute deux lectures en parallèle, sans bloquer.
- **Correctif** : borner par la fenêtre de visibilité (ou dédoublonner côté base), et lancer `biensConfies` et `bienDuCompte` avec `Promise.all`.

**M5. Un message d'échec peut s'afficher sur le mauvais logement** — pages/menages.html:1327, 1350, 1366.
- Le `catch` des trois gestes de l'hôte écrit `fiches.messages[rub]` sans la garde logement/lecture que le `try` vient de recevoir (C4).
- **Scénario** : un enregistrement sur A est en cours, l'hôte choisit « Quitter sans enregistrer » vers B, puis l'enregistrement sur A échoue : le message d'erreur s'affiche dans la rubrique de B.
- **Correctif** : poser la même garde `bien`/`lecture` dans le `catch`.

Rien à signaler pour la mémoire.

### Suite donnée (sans nouvelle review, aucun constat de sécurité)

Tous corrigés dans `60196d789dfd3920e20dc24d30835e2d4c6ecffe`. Chaque test
neuf rougit contre `e33d0e8e` (copie `git archive` hors de l'arbre) ; suite
complète 11930/11930, horloge décalée J+5/60/400 sur les fichiers touchés :
144/144.

| constat | ce qui a été fait | tenu par |
|---|---|---|
| R2·C1 | photos BALAYÉES contre ce qui reste gardé, à chaque oubli et à chaque relecture du planning ; une photo n'entre que pour une fiche encore gardée, relue après chaque dépôt ; texte gardé AVANT les photos (stockage plein = aucune photo) ; une réponse arrivée après le retrait n'est gardée que si le logement est confié (`estConfie`) | `tests/fiches-menage-pwa-dom.test.js` : course, réponse tardive, balayage, stockage plein |
| R2·C2 | le test relit la lecture de SA LISTE (`.or()`) ; et un test voisin vérifie que CHAQUE lecture de `menages` du planning est bornée au compte et à la personne | sabotage du `neq` du planning : rouge ; sabotage du filtre de compte, puis de personne, de `biensConfies` : rouge |
| R2·M1 | (i) test du câblage de `loadData` ; (ii) borne `depuis` vérifiée ; (iii) champ `fiches` : id et nom seulement, `[]` sans liaison, `null` sur panne sans casser le planning | `tests/fiches-menage.test.js`, `tests/menages-rang-et-vu.test.js` |
| R2·M2 | présence de la clé, pas sa valeur | `tests/menages-rang-et-vu.test.js` (nom vide) |
| R2·M3 | bouton seulement si `estConfie(m.propId)` — liste en mémoire (vaut aussi en aperçu), sinon la liste gardée ; un 403 retire aussi le logement de la carte | `tests/fiches-menage.test.js`, `tests/fiches-menage-pwa-dom.test.js` |
| R2·M4 | `biensConfies` paginée (ordre stable, 10 pages au plus), ne lève jamais : au-delà, ou sur erreur, panne ; dans la fiche, `biensConfies` et `bienDuCompte` en parallèle, ordre des refus inchangé | `tests/fiches-menage.test.js` (pagination, plafond, exception) |
| R2·M5 | garde logement/lecture dans les trois `catch` | `tests/fiches-menage-dom.test.js` (échec sur La bulle après « Quitter » vers Cœur de vie 23) |
