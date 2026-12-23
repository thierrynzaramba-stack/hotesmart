# Reviews du lot « Fiches ménage — lot 1 » (branche `menages-fiches`)

Lot qui ne touche PAS l'envoi au voyageur : deux reviews COMPTÉES au plus.

| review | plage | comptée |
|---|---|---|
| Review 1 | `33d6878e..67080e61` | **NON TRACÉE, NON COMPTÉE** (décision du chef de file, 23 décembre 2026 : rapport brut perdu, même cas qu'`accueil-voyageur` §9) |
| Review 2 (correctifs de sécurité) | `67080e61..e33d0e8e` | comptée (1re), ne relit que les correctifs |
| Review finale (tout le lot) | `33d6878e..744b8007` | comptée (2e), **la dernière** : ses constats se corrigent sans nouvelle review |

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
faite par la review elle-même. **Le chef de file ne la compte pas** (23
décembre 2026) : d'où la review finale, plus bas.

Commits du lot, base `main` `33d6878eb82b6bbf46711e6596ba34c434f939c4` :

| commit | contenu |
|---|---|
| `67080e61d861fd431c17e369cd59befed004f170` | tête relue par la review 1 (lot complet) |
| `e33d0e8ef041f8b2602dc2dbbe91a44828a14c86` | correctifs de la review 1, relus par la review 2 |
| `60196d789dfd3920e20dc24d30835e2d4c6ecffe` | constats de la review 2, sans nouvelle review |
| `744b80076569a6dd4b8d6886fe3d039fbb66fb12` | tête relue par la review finale (trace ajoutée, aucun code) |

## Review 1 — 22-23 décembre 2026 — NON TRACÉE, NON COMPTÉE (rapport brut perdu, constats reconstitués)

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

## Review finale (tout le lot) — 23 décembre 2026 — COMPTÉE, la dernière

Demandée par le chef de file le 23 décembre 2026 : la review 1 n'étant pas
comptée, la review 2 ne relisait que les correctifs, et le code du lot n'avait
donc aucune review comptée sur tout son diff. Celle-ci est la **deuxième
review comptée, donc la dernière** : ses constats se corrigent sans nouvelle
review, chacun avec un test qui rougit contre le code d'avant.

- Lancée sur : worktree `/home/claude/hotesmart-fiches`, branche
  `menages-fiches`, plage
  `33d6878eb82b6bbf46711e6596ba34c434f939c4..744b80076569a6dd4b8d6886fe3d039fbb66fb12`,
  en priorité le code de `33d6878e..67080e61`.
- Contrôle d'arbre : l'arbre, la branche, le HEAD (`744b8007`, arbre propre)
  et la plage déclarés par la review en tête de son rapport sont ceux du
  brief.
- Contrôle des fichiers cités : les dix-neuf fichiers « dans le diff » sont
  tous dans `git diff --name-only 33d6878e..744b8007` ; les onze « contexte
  hors diff » sont déclarés comme tels par la review (lus, pas porteurs de
  constat). Les essais ont été faits dans des copies `git archive` sous
  `/tmp/rf-*`.

### Rapport

**Arbre lu** : /home/claude/hotesmart-fiches · **branche** (`git branch --show-current`) : menages-fiches · **HEAD** (`git rev-parse HEAD`) : 744b80076569a6dd4b8d6886fe3d039fbb66fb12 · arbre propre (`git status --short` vide), rien n'y a été modifié · **plage** : 33d6878eb82b6bbf46711e6596ba34c434f939c4..744b80076569a6dd4b8d6886fe3d039fbb66fb12. J'ai relu toute la plage, en commençant par le code de 33d6878e..67080e61.

`git diff --name-only 33d6878eb82b6bbf46711e6596ba34c434f939c4..744b80076569a6dd4b8d6886fe3d039fbb66fb12` :
api/menages-public.js, api/menages.js, apps/menages/public.html, apps/menages/sw.js, docs/kb/dettes-v1.md, docs/kb/menage.md, docs/recette/reviews-menages-fiches.md, docs/specs/spec-fiches-menage.md, lib/cleaning/fiche.js, migrations/2026-12-22-controle-menage-fiches.sql, migrations/2026-12-22-menage-fiches.sql, pages/guide.html, pages/menages.html, shared/aide/reperes/menages.json, shared/i18n/en.json, shared/i18n/es.json, shared/i18n/fr.json, shared/ui.css, tests/aide-reperes-menages.test.js, tests/fiches-menage-dom.test.js, tests/fiches-menage-pwa-dom.test.js, tests/fiches-menage.test.js, tests/menages-public-filtre-presta.test.js, tests/menages-rang-et-vu.test.js

Essais faits hors de l'arbre, dans des copies `git archive` de 744b8007 : /tmp/rf-fiches (les sondes), /tmp/rf-mut1 et /tmp/rf-mut2 (les mutants), /tmp/rf-fix (l'essai du correctif proposé).

Tests lancés :
- **Dans l'arbre**, les 6 fichiers du brief : 153/153.
- **Dans /tmp**, voisins non modifiés par le lot : i18n (3 fichiers), masquage-hidden, menages-v5, contrat-front-api, pages-ids, pwa-nav, soit 119/119. Puis aide-reperes : 11/11.
- **Horloge décalée** à J+60 et J+400 sur les 5 fichiers de tests du lot : 144/144.

## Verdict : aucun constat de SÉCURITÉ

S1, S2, C1, C2 et M1 à M5 sont fermés, chacun vérifié dans le code. C2 est aussi vérifié par mutant : saboter le `neq('status','cancelled')` du planning fait rougir « un ménage ANNULÉ ne revient pas au planning ». Mais le correctif de S2 a introduit un défaut de démarrage de la PWA (constat 1).

## CORRECTION

**1. La PWA de la prestataire ne démarre plus au premier lancement avec un nouveau lien, sur un téléphone qui gardait une fiche d'un autre lien.**
- Où :
  - `apps/menages/public.html:3897-3901` (`appliquerFichesDuServeur`) ;
  - avec `:3830` (`lireGarde` appelle `oublierFiches(null)`) et `:3849` (`listeFiches = null`, posé AVANT le premier `await`) ;
  - appelée depuis `loadData` (`:2117`), elle-même attendue par `init()` (`:1729`), lancé sans `catch` (`:6425`).
- Mécanisme : `listeFiches = liste.map(...)` vient d'être posé. `lireGarde()` voit un autre porteur et appelle `oublierFiches(null)`, qui remet `listeFiches` à `null` de façon synchrone. La ligne suivante, `new Set(listeFiches.map(...))`, lève alors `TypeError`.
- Scénario : c'est le cas même que S2 vise. L'hôte régénère le lien et la prestataire ouvre le nouveau lien sur le même téléphone. Ou bien deux prestataires partagent un téléphone et alternent leurs liens.
- Conséquence : `init` est rejeté, l'écran reste sur « Chargement... », et rien n'est branché (ni filtres, ni relecture, ni boutons). Le stockage a été vidé entre-temps, donc le lancement suivant marche. Sur un téléphone partagé, la casse revient à CHAQUE alternance.
- Mesuré :
  - sonde A (harnais de `tests/fiches-menage-pwa-dom.test.js`, `appliquerFichesDuServeur(LISTE)` sur une garde d'un autre porteur) : « Cannot read properties of null (reading 'map') » ;
  - sonde B (vrai script de la page dans jsdom) : sans garde, `init` ok et l'en-tête dit « Regina » ; avec la garde d'un autre lien, `init` rejeté et l'en-tête reste « Chargement... ».
- Trou de test : le test existant « UN AUTRE LIEN SUR LE MÊME TÉLÉPHONE » (`tests/fiches-menage-pwa-dom.test.js:179`) appelle `lireGarde()` seul, jamais `appliquerFichesDuServeur`.
- Correctif : appeler `lireGarde()` AVANT d'affecter `listeFiches`, en intervertissant les lignes 3899 et 3900. Essayé dans /tmp/rf-fix : les sondes A et B passent au vert, et `fiches-menage-pwa-dom` + `fiches-menage` donnent 56/56.
- Test qui rougit contre 744b8007 : `monter({ garde: GARDE('autre-porteur') })`, puis `appliquerFichesDuServeur(LISTE)` ne lève pas, la carte est visible, `estConfie('B1') === true` et `lu().liste` vaut `LISTE`.

## MINEUR

**2. Le texte de la fiche se normalise en temps quadratique, AVANT le contrôle de longueur** — `lib/cleaning/fiche.js:36-37` et `:95-96`.
- `replace(/\s+$/, '')` sur une longue suite d'espaces suivie d'un caractère coûte un temps quadratique.
- Mesuré : `ecrireTexte` sur 120 000 espaces + « x » prend **5,8 s** de CPU, puis rend `texte_trop_long`. Le corps peut atteindre environ 4,5 Mo, ce qui bloque la fonction jusqu'à son délai maximal.
- Il faut être authentifié, avoir `menages: write` et un bien existant dans le compte : ce n'est donc pas une fuite. Mais c'est un blocage de fonction à la portée de tout hôte.
- Correctif : `trimEnd()` (linéaire, mêmes blancs que `\s`), ou refuser la longueur brute avant de normaliser.
- Test : `' '.repeat(300000) + 'x'` est refusé en moins d'une seconde. Contre 744b8007, il prend plusieurs dizaines de secondes.

**3. L'ajout d'une photo n'est traversé par aucun test de bout en bout** — `api/menages.js:982`, `pages/menages.html:1333`.
- Mutant (/tmp/rf-mut1) : retirer `replace(/^data:image\/jpeg;base64,/, '')` casse TOUT envoi réel, car la page envoie une adresse `data:` et le décodage rend `75 ab 5a 8a` au lieu de `ff d8 ff`, donc un refus « type ». Pourtant `fiches-menage` + `fiches-menage-dom` restent à 54/54.
- Ce qui manque :
  - côté endpoint, seul un PNG en base64 nu est testé (`tests/fiches-menage.test.js:404`) ;
  - côté page, `ajouterPhotoFiche` n'est jamais exécuté.
- Correctif : un test d'endpoint « succès » avec le préfixe `data:image/jpeg;base64,` (upload puis insert, photo rendue), et un test DOM de l'ajout avec `preparerJpeg` doublé.

**4. Des adresses signées périmées sont réaffichées** — `pages/menages.html:1199`, `apps/menages/public.html:4077`, `lib/cleaning/fiche.js:30` (une heure).
- Côté hôte : `ouvrirFiches` ne relit pas la fiche quand on rouvre le volet sur le même logement.
- Côté PWA : replier ou déplier un bloc repeint les mêmes URL.
- Au-delà d'une heure, les images peuvent être cassées, selon le cache du navigateur (non mesuré en navigateur).
- Correctif : toujours relire à l'ouverture du volet (un appel), et côté PWA relire la fiche si `lu_le` dépasse environ 50 minutes.

**5. Le focus est perdu pendant la saisie** — `pages/menages.html:1330` et `:1355`.
- Le `finally` des envois (texte, photo) repeint tout le volet. Un hôte qui tape dans un bloc pendant qu'un envoi termine perd le focus en pleine frappe.
- Ce qui a déjà été tapé reste dans le brouillon (aucune perte de données). Ce qui est tapé après le repeint ne va nulle part.
- Correctif : ne repeindre que le bloc concerné, ou restaurer le focus et le curseur.

**6. La fonction trigger n'a pas de `set search_path`** — `migrations/2026-12-22-menage-fiches.sql:89-110`.
- La convention du dépôt (32 migrations) n'est pas suivie, et l'avertissement `function_search_path_mutable` de Supabase se lèvera.
- Pas de risque réel : la fonction n'est pas `security definer` et seule la clé service insère.
- Correctif : `set search_path = public` (le contrôle n'a pas à changer).

**7. Spec et KB décalés du code** — `docs/specs/spec-fiches-menage.md`.
- `:190-191` : « au chargement … de l'app de la prestataire : 0 appel, 0 requête de plus » est faux depuis e33d0e8e. Le GET du planning lance `biensConfies`, soit au moins 2 requêtes Supabase de plus, en parallèle, à chaque relecture.
- `:185` : « Lecture tronquée : sans objet » ignore la pagination de `biensConfies`.
- `:170` : « un bien dans le périmètre » devrait dire « un bien CONFIÉ ».
- Correctif : remesurer et réécrire ces trois points.

**8. Robustesse d'entrée (anecdotique)** — `lib/cleaning/fiche.js:32`, `:94`, `:114`.
- `estRubrique` compare `String(r)`. Une rubrique envoyée en tableau (`['acces']`) passe donc le contrôle puis échoue en base : on rend une panne 503 au lieu d'un 400.
- Correctif : exiger `typeof r === 'string'`.

**Note de test, sans correctif exigé** : la borne des 8 photos sous concurrence (verrou advisory dans le trigger) n'est prouvée que par raisonnement, car PGlite n'a qu'une connexion. Le raisonnement tient : en READ COMMITTED, le `count` pris après le verrou voit l'insertion validée de l'autre transaction.

## Vérifié sans constat

- **Gardes hôte** (`api/menages.js`, `gardeFiche`) :
  - ordre : session, puis `requirePermission` (`menages` read/write, `compteDelegue: true`), puis référence 400, puis périmètre 403, puis `bienDuCompte` 404/503 ;
  - un membre `menages: read` est refusé en 403 sur les trois écritures ;
  - un délégué écrit sur le compte du titulaire (`accountUserId`), avec l'auteur = la session ;
  - sans X-Compte, il n'écrit que sur son propre compte et ses propres biens ;
  - la lecture admin est refusée en écriture ;
  - `private, no-store` est posé avant tout refus, 405 compris.
- **Cloisonnement du writer** :
  - chaque select, delete et upsert porte `user_id` ET `property_id` ;
  - une photo d'un autre compte ou d'un autre logement rend « introuvable » ;
  - aucun `maj_par`, `user_id` ni `chemin` dans les réponses ;
  - chemin `<uuid>.jpg` sans compte ; JPEG vérifié par signature ; 2 Mo ;
  - décodage base64 seulement après les gardes.
- **Lecture prestataire** (`ficheDuLogement`) :
  - jeton (503/401), personne active `access_mode = 'lien'`, puis « non confié » (403) jugé avant « introuvable » (404), donc pas d'énumération ;
  - `biensConfies` : compte + personne + `active` / `neq cancelled` (`status` NOT NULL) + `gte depuis`, paginée par ordre stable, panne et jamais liste tronquée ;
  - champ `fiches` du planning : id et nom seulement, `null` sur panne, sans casser le planning.
- **Migration** :
  - RLS active et `revoke` des droits par défaut de Supabase (avec contre-épreuve) ;
  - trigger BEFORE INSERT : verrou advisory puis comptage, rejouable ;
  - bucket privé, JPEG, 2 Mo, aucune policy storage dans le dépôt (les policies de la base réelle ne sont pas vérifiables d'ici) ;
  - le contrôle rend 7 lignes.
- **Ordre fichier / ligne** : à l'ajout, fichier puis ligne, et le fichier est retiré si la ligne échoue (la borne de la base devient un 409) ; au retrait, ligne puis fichier.
- **XSS** : toutes les interpolations des deux pages passent par `esc` / `echapper` (texte, légende, nom, id, URL, attributs) ; les rubriques viennent de listes fixes.
- **PWA hors ligne** :
  - en ligne, le serveur passe avant la copie gardée ;
  - un 403/404 oublie le logement, un 401 oublie tout ;
  - les photos sont balayées et relues après chaque dépôt ; stockage plein, aucune photo ;
  - rien n'est écrit ni effacé en aperçu ;
  - le service worker ne met en cache ni `/api/` ni `supabase.co`, et préserve `menages-fiches-photos-v1`.
- **Cohabitation** : vues Avis/calendrier (`vueFiche`, `masquerOngletAvis`), fermeture de la fenêtre d'un ménage avant d'ouvrir la fiche, Échap (zoom ; côté hôte, l'ordre cfg > fiche > fiches > équipe), voile, barre « Quitter sans enregistrer », C3/C4/M5.
- **Correctifs précédents** : C2 (mutant rouge) et M1(ii) (le test exige `gte departure_date`) tiennent.
- **Aide** : guide, 6 repères, clé `${rub}` technique, i18n en trois langues (`i18n-check` : 4066 clés de chaque côté).
- **Performance** : rien n'est ajouté au chargement de `/menages`, et la fiche n'est lue qu'à l'ouverture du volet.

## Fichiers cités

- **Dans le diff** : apps/menages/public.html, lib/cleaning/fiche.js, api/menages.js, api/menages-public.js, pages/menages.html, apps/menages/sw.js, migrations/2026-12-22-menage-fiches.sql, migrations/2026-12-22-controle-menage-fiches.sql, docs/specs/spec-fiches-menage.md, docs/kb/menage.md, pages/guide.html, shared/aide/reperes/menages.json, tests/fiches-menage.test.js, tests/fiches-menage-dom.test.js, tests/fiches-menage-pwa-dom.test.js, tests/menages-public-filtre-presta.test.js, tests/menages-rang-et-vu.test.js, tests/aide-reperes-menages.test.js, docs/recette/reviews-menages-fiches.md.
- **Contexte hors diff** (lus, non cités comme constat) : lib/require-permission.js, lib/permissions.js, lib/photo-bien.js, shared/photo-bien-client.js, migrations/2026-09-03-menages-entite.sql, migrations/0000-schema-initial.sql, migrations/2026-11-09-compte-de-charges.sql, vercel.json, CLAUDE.md, tests/pwa-mes-jours-dom.test.js (harnais repris pour la sonde B), tests/aide-reperes.test.js.

Rien de neuf à retenir en mémoire.

### Suite donnée (sans nouvelle review : c'était la dernière)

Tous les constats sont corrigés dans le commit qui suit `744b8007`. Chaque
test neuf a été lancé contre une copie `git archive` de `744b8007` hors de
l'arbre (`/tmp/ce3`) : **8 rouges sur 8** pour les constats 1, 2, 4, 5, 6 et 8.
Les deux tests du constat 3 couvrent un chemin que le code d'avant suivait
juste mais qu'aucun test ne traversait : ils sont verts contre `744b8007` par
construction, et **rouges contre les mutants** (le mutant de la review côté
endpoint, `readAsText` à la place de `readAsDataURL` côté page).

| constat | ce qui a été fait | tenu par |
|---|---|---|
| RF·1 | `appliquerFichesDuServeur` lit la garde AVANT de poser la liste en mémoire | `tests/fiches-menage-pwa-dom.test.js` « UN NOUVEAU LIEN SUR UN TÉLÉPHONE QUI GARDAIT L'ANCIEN » (contre `744b8007` : « Cannot read properties of null (reading 'map') ») |
| RF·2 | `normaliserTexte` par `trimEnd()` (linéaire, mêmes blancs que `\s`) | `tests/fiches-menage.test.js` : 300 000 blancs + « x » refusés en moins d'une seconde, sans rien écrire ; mêmes blancs retirés qu'avant |
| RF·3 | aucun changement de code (le chemin était juste) | `tests/fiches-menage.test.js` : envoi `data:image/jpeg;base64,` déposé (octets `ff d8 ff`), inscrit, rendu ; `tests/fiches-menage-dom.test.js` : `ajouterPhotoFiche` exécuté de bout en bout |
| RF·4 | hôte : la fiche est relue à CHAQUE ouverture du volet ; PWA : replier ou déplier un bloc au-delà de 50 minutes relit la fiche, blocs ouverts et position gardés | `tests/fiches-menage-dom.test.js` (2 lectures pour 2 ouvertures) ; `tests/fiches-menage-pwa-dom.test.js` (horloge avancée de 51 minutes) |
| RF·5 | `renderFiches` retrouve le champ qui avait le focus par son attribut, et son curseur | `tests/fiches-menage-dom.test.js` : champ repeint, même curseur `[10, 12]` |
| RF·6 | `set search_path = public` sur la fonction du trigger ; le contrôle est inchangé | `tests/fiches-menage.test.js` (migration) ; sur staging, la ligne `alter function … set search_path` est à coller par Thierry |
| RF·7 | spec §3.4 (bien CONFIÉ), §3.5 points 1, 6, 7 et 8 remesurés, comptes de tests ; KB à jour | — |
| RF·8 | `estRubrique` exige une chaîne | `tests/fiches-menage.test.js` : module et endpoint (400 `rubrique`, rien écrit) |

La note de test sur la borne des 8 photos sous concurrence reste une note :
PGlite n'a qu'une connexion, et le raisonnement de la review tient.

## Review du passage aux étapes (décision D13) — 23 décembre 2026

En recette staging, Thierry a changé le modèle de la fiche AVANT la mise en
production (décision D13, spec §1) : chaque bloc = un texte d'introduction
puis des étapes (texte, photo facultative). Le commit `8325c6c1` remplace la
galerie de photos. Le chef de file en a été prévenu : la limite de deux
reviews comptées est atteinte sur ce lot, et **c'est à lui de dire comment
cette review se compte**. Ses constats se corrigent sans nouvelle review.

- Lancée sur : worktree `/home/claude/hotesmart-fiches`, branche
  `menages-fiches`, plage
  `3088c55c4ffd5e2313ef9bebd3e2ee5357566d50..8325c6c155f12665d1f79695eb2be55ccd7fa41b`
  (un seul commit).
- Contrôle d'arbre : l'arbre, la branche, le HEAD (`8325c6c1`, arbre propre)
  et la plage déclarés par la review sont ceux du brief.
- Contrôle des fichiers cités : les douze fichiers « dans le diff » sont tous
  dans `git diff --name-only 3088c55c..8325c6c1` ; les cinq « contexte hors
  diff » sont déclarés comme tels (dont `apps/menages/sw.js`, porteur du
  constat C3, et `api/menages-public.js`, que mon brief disait à tort touché
  par des commentaires — la review l'a relevé).

### Rapport

## Arbre, branche, HEAD, plage

- Arbre lu : `/home/claude/hotesmart-fiches`. Il n'a pas été modifié (`git status --short` vide en fin de review). Les mutants et sondes ont tourné dans `/tmp/rd-fiches` (copie faite par `git archive`).
- Branche (`git branch --show-current`) : `menages-fiches`.
- HEAD (`git rev-parse HEAD`) : `8325c6c155f12665d1f79695eb2be55ccd7fa41b`.
- Plage : `3088c55c4ffd5e2313ef9bebd3e2ee5357566d50..8325c6c155f12665d1f79695eb2be55ccd7fa41b`, un seul commit (« Fiches ménage, lot 1 : chaque bloc = une introduction puis des étapes (D13) »).
- `git diff --name-only` sur la plage :
  - api/menages.js
  - apps/menages/public.html
  - docs/kb/dettes-v1.md
  - docs/kb/menage.md
  - docs/specs/spec-fiches-menage.md
  - lib/cleaning/fiche.js
  - migrations/2026-12-22-controle-menage-fiches.sql
  - migrations/2026-12-22-menage-fiches.sql
  - pages/guide.html
  - pages/menages.html
  - shared/aide/reperes/menages.json
  - shared/i18n/en.json
  - shared/i18n/es.json
  - shared/i18n/fr.json
  - shared/ui.css
  - tests/fiches-menage-dom.test.js
  - tests/fiches-menage-pwa-dom.test.js
  - tests/fiches-menage.test.js

Remarque sur le brief : `api/menages-public.js` n'est pas dans le diff, même pour des commentaires. Je ne le cite que comme contexte.

Tests lancés dans l'arbre :
- Les cinq fichiers indiqués : 146/146 verts.
- `aide-reperes`, `menages-rang-et-vu`, `masquage-hidden` : 61/61 verts.
- Les trois fichiers fiches à J+60 (horloge décalée) : 96/96 verts.
- `node scripts/i18n-check.js` : 4081 clés en fr, en et es.

## Sécurité

**Aucun constat de sécurité.**
- Chaque requête du writer sur `menage_fiche_etapes` porte `user_id` et `property_id` : lecture, update, delete, renumérotation, et l'étape relue par `lireEtape`.
- Une étape d'un autre compte ou d'un autre logement rend 404 `introuvable`, sans moyen de savoir si elle existe ailleurs. Le déplacement reste dans le bloc de l'étape.
- Les réponses ne portent ni compte, ni auteur, ni champ `chemin`.
- Le base64 n'est décodé qu'après `gardeFiche`. Le contenu est jugé côté serveur (JPEG, 2 Mo).
- Un membre `menages: read` reçoit 403 sur les 7 actions (testé).
- Pas de XSS : tout est échappé dans les deux écrans (textes, URL, identifiants, `data-*`), et `rub` vient d'une liste fixe.
- La migration garde la RLS, les `revoke`, un trigger à verrou, un `search_path` fixe, et `chemin unique` qui accepte plusieurs NULL.

## Correction

**C1 — La migration ne retire pas l'ancienne galerie : sur staging, le contrôle ne peut jamais rendre 8 « ok ».**
- Où : `migrations/2026-12-22-menage-fiches.sql` (en entier), `migrations/2026-12-22-controle-menage-fiches.sql:55`, `docs/specs/spec-fiches-menage.md:438`, `docs/kb/menage.md:5620-5621`.
- Le contrôle exige que `menage_fiche_photos` ait disparu. Le KB dit que staging l'a portée, et la spec demande de coller la migration « sur staging comme en production ». Pourtant rien ne supprime la table, ni sa fonction `menage_fiche_photos_max`, ni ses fichiers dans le bucket.
- Mesuré sur PGlite (ancienne migration de 3088c55c, puis la nouvelle) : 7 « ok » et `ancienne table photos retiree = ENCORE LA`. Les deux fonctions sont présentes.
- La spec dit encore « attend 7 lignes ».
- Correctif : ajouter à la migration un bloc gardé comme `charges_adresses` (`do $$ … drop table public.menage_fiche_photos …`) et `drop function if exists public.menage_fiche_photos_max()`. Dire ce qu'on fait des fichiers de staging : effacer leurs `chemin` avant le drop, ou les déclarer orphelins. Passer la spec à 8 lignes.

**C2 — Une nouvelle étape envoyée avec photo laisse la photo jointe : un second clic crée un doublon.**
- Où : `pages/menages.html:1454-1466`, en particulier 1462.
- Scénario (sonde jsdom) : l'hôte tape « Faire le lit », joint une photo, touche « Ajouter l'étape », puis continue de taper pendant l'envoi.
- Le serveur crée l'étape avec sa photo. Mais comme le brouillon a changé, la carte reste ouverte avec `nouvellePhoto` toujours joint et visible.
- Le clic suivant envoie un second `fiche_etape_ajouter` avec la même photo. Mesuré : `[["Faire le lit",true],["Faire le lit avec les draps blancs",true]]`, soit deux étapes et deux fichiers.
- Correctif : une fois l'étape acceptée, vider `nouvellePhoto` dans tous les cas (elle est partie). Mieux : faire du surplus tapé le brouillon `e:<id>` de l'étape créée, plutôt qu'une nouvelle étape.

**C3 — Le service worker de la prestataire n'est pas re-bumpé, alors que `public.html` change de modèle.**
- Où : `apps/menages/public.html` (dans le diff) et `apps/menages/sw.js:31` (contexte, hors diff), resté à `hotesmart-clean-v9-fiches`.
- C'est la valeur posée par la base 3088c55c, donc celle de staging, d'après le merge 1af4d8fa annoncé par le chef de file. Je n'ai pas pu le vérifier ici : l'objet 1af4d8fa est absent du dépôt local.
- Le service worker est network-first, mais une navigation avec jeton n'est jamais remise en cache. Hors ligne, le repli sert donc le `./public.html` mis en cache à l'installation, c'est-à-dire la version galerie.
- Ce code lit `rubriques[r].photos` dans une fiche désormais gardée en `etapes`. Résultat en mode avion : aucune étape affichée. Et son balayage, quand il tourne, ne désigne plus aucune photo gardée.
- Or le test « mode avion » est au plan de recette. La production n'est pas touchée : `origin/main` est en `v8-etoiles`.
- Correctif : bumper `CACHE_VERSION` (par exemple `hotesmart-clean-v10-fiches-etapes`) avant le merge staging.

## Mineur

- **M1** `pages/menages.html:1554` : une photo jointe à la nouvelle étape du bloc A est perdue sans avertissement si l'hôte ouvre « Ajouter une étape » dans le bloc B (`nouvellePhoto = null`). Le volet se ferme ensuite sans rien demander (sondé). Correctif : une photo jointe par bloc, ou refuser d'ouvrir une seconde carte non vide.
- **M2** `lib/cleaning/fiche.js:96-117` et `apps/menages/public.html:4024` : la date « mise à jour le » de la PWA ne lit que l'introduction, et `maj_le` des étapes n'est pas renvoyé. Une étape changée aujourd'hui affiche une date ancienne, ou aucune. Correctif : renvoyer par bloc le plus récent des `maj_le` (introduction et étapes).
- **M3** `pages/menages.html:1593` : la première frappe dans une étape repeint tout le volet et remplace le champ en cours de saisie. Le focus est rendu, mais la saisie prédictive d'un téléphone peut casser. L'introduction, elle, évite ce repeint. Non vérifié sur appareil. Correctif : rendre le bouton « Enregistrer » de l'étape toujours présent, désactivé, et l'allumer avec `allumer`.
- **M4** `pages/menages.html:1257` et `1289`, `shared/aide/reperes/menages.json` : `menages.fiche-ajouter-photo` est posé sur N+1 éléments du même bloc avec la même clé `${rub}`. La cible est ambiguë pour le surlignage, et absente quand un bloc n'a aucune étape. Correctif : clé `bloc|etape`, ou le repère sur la seule carte de nouvelle étape.
- **M5** Docs périmées :
  - `docs/specs/spec-fiches-menage.md:438` dit « 7 lignes » (il y en a 8) ;
  - `docs/specs/spec-fiches-menage.md:421` dit « 6 repères » (il y en a 7) ;
  - `docs/kb/menage.md:5635-5636` cite `fiche_photo` et `fiche_photo_retirer`, qui n'existent plus ;
  - le commentaire de `pages/menages.html:120` dit encore « jusqu'à 8 photos ».
- **M6** `pages/menages.html`, `texteRefusFiche` : `introuvable` (étape supprimée ailleurs) affiche « réessayez », ce qui ne peut pas aboutir. Correctif : le même message que `conflit` (« rouvrez la fiche »).

## Tests

- **T1** `tests/fiches-menage.test.js:189` : l'assertion `gestes.findIndex(...) < gestes.length` est toujours vraie. L'ordre « fichier d'abord, ligne ensuite » à l'ajout n'est tenu par rien : un mutant qui insère la ligne avant l'envoi du fichier reste vert (55/55). Correctif : dans `repondre`, au moment de l'insert, exiger que l'envoi du fichier soit déjà enregistré.
- **T2** `tests/fiches-menage.test.js:272` : « la ligne d'abord, le fichier ensuite » n'est pas tenu. Un mutant qui efface le fichier avant l'update reste vert (55/55). Les branches `conflit` et `panne` de `retirerPhotoEtape` (`lib/cleaning/fiche.js:263`) ne sont traversées par aucun test. Correctif : dans le rappel `remove` du double, exiger l'update déjà enregistré, et ajouter un cas où l'update rend `[]` (aucun fichier effacé).
- **T3** `tests/fiches-menage-dom.test.js` : le constat C3 (« ce qui est tapé pendant l'envoi reste ») n'est testé que pour l'introduction. Un mutant qui efface sans condition le brouillon d'une étape dans `enregistrerEtapeFiche` (`pages/menages.html:1442`) reste vert (22/22). Le cas de la nouvelle étape (C2) n'est pas testé non plus. Correctif : reprendre le test C3 pour le texte d'une étape et pour une nouvelle étape avec photo.

## Vérifié sans constat

- Cloisonnement `user_id` + `property_id` de chaque requête, et étape introuvable ailleurs (testé, filtres appliqués par le double).
- Membre `menages: read` en 403, et gestes d'écriture absents du DOM.
- Gardes de l'endpoint inchangées ; décodage après la garde ; correspondance des codes vers 400/404/409/413/503.
- Changement de photo conditionné à l'ancien chemin (`conflit`, nouveau fichier retiré).
- Renumérotation au déplacement limitée au bloc, réparation des doublons d'`ordre`.
- Borne de 12 étapes dans le writer et par trigger à verrou (PGlite).
- Deux touchers, et toucher ailleurs désarme ; un seul geste à la fois (`enCours`) ; réponse ignorée après un changement de logement ou de lecture.
- Fermer ou changer de logement avec un brouillon demande d'abord (nouvelle étape et photo jointe comprises).
- Focus rendu au repeint (champs d'étape inclus) ; relecture à l'ouverture du volet.
- PWA : affichage échappé ; garde sans adresses ; cache par identifiant de fichier (photo changée ou retirée : l'ancienne sort) ; balayage ; effacements 401/403/404 ; rien en aperçu ; course des photos ; relecture après 50 minutes ; zoom avec la consigne.
- Une fiche gardée à l'ancien format (`photos`) dans le nouveau code s'affiche sans erreur, et ses photos sont balayées.
- Correctifs précédents intacts : `biensConfies`, `trimEnd`, rubrique en chaîne.
- i18n complète en trois langues, aucune clé supprimée encore utilisée ; icônes présentes ; repères et guide cohérents avec le test ; tailles d'octets de la spec exactes (le gzip diffère de quelques octets selon l'outil) ; comptes de tests de la spec exacts (55/22/19).

## Fichiers cités

- Dans le diff :
  - lib/cleaning/fiche.js
  - api/menages.js
  - pages/menages.html
  - apps/menages/public.html
  - migrations/2026-12-22-menage-fiches.sql
  - migrations/2026-12-22-controle-menage-fiches.sql
  - docs/specs/spec-fiches-menage.md
  - docs/kb/menage.md
  - shared/aide/reperes/menages.json
  - tests/fiches-menage.test.js
  - tests/fiches-menage-dom.test.js
  - tests/fiches-menage-pwa-dom.test.js
- Contexte, hors diff :
  - apps/menages/sw.js (C3)
  - api/menages-public.js (lecture de la prestataire)
  - tests/outils/base-enregistreuse.js
  - tests/aide-reperes-menages.test.js
  - migrations/2026-11-23-charges-adresses-email.sql (précédent du drop gardé)


### Suite donnée (sans nouvelle review)

Tous les constats sont corrigés dans le commit qui suit `79bb9765`. Contre une
copie `git archive` de `8325c6c1` hors de l'arbre (`/tmp/ce4`), **9 tests
neufs rougissent** (C1, C3, M1, M2, M3, M4, M6, C2, et le test de bout en bout
dont l'assertion suit le nouvel état). Les tests des trois trous (T1 à T3)
couvrent un code qui était juste : ils sont verts contre `8325c6c1` et
**rouges contre les mutants de la review** (ligne insérée avant le fichier,
fichier retiré avant la ligne, brouillon d'étape effacé sans condition).

| constat | ce qui a été fait | tenu par |
|---|---|---|
| RE·C1 | la migration retire elle-même `menage_fiche_photos` et `menage_fiche_photos_max()` (table de staging seul ; en production ces deux lignes ne font rien ; ses fichiers restent orphelins dans le bucket privé de staging) ; spec à 8 lignes | `tests/fiches-menage.test.js` : une base à l'état de staging (table, fonction, trigger, une photo) reçoit la migration, le contrôle rend 8 « ok », la fonction a disparu |
| RE·C2 | l'étape créée emporte sa photo et la carte se ferme toujours ; ce qui a été tapé pendant l'envoi devient le brouillon de l'étape créée | `tests/fiches-menage-dom.test.js` : une seule étape créée, puis `fiche_etape_texte` sur elle |
| RE·C3 | `CACHE_VERSION` → `hotesmart-clean-v10-fiches-etapes` (`apps/menages/sw.js`, ajouté au diff du lot) | `tests/fiches-menage.test.js` |
| RE·M1 | une carte « nouvelle étape » par bloc, chacune avec sa photo jointe | `tests/fiches-menage-dom.test.js` |
| RE·M2 | la date d'un bloc est sa dernière modification, introduction ou étape | `tests/fiches-menage.test.js` |
| RE·M3 | le bouton « Enregistrer » d'une étape est toujours là, allumé ou éteint sans repeindre le champ | `tests/fiches-menage-dom.test.js` (le champ en cours de saisie n'est pas remplacé) |
| RE·M4 | le repère `menages.fiche-ajouter-photo` ne vit plus que sur « Joindre une photo » de la carte de nouvelle étape ; libellé du catalogue à jour | `tests/fiches-menage-dom.test.js` |
| RE·M5 | spec (8 lignes, 7 repères, procédure de staging), KB (gestes de l'endpoint, retrait de l'ancienne table), commentaire de `pages/menages.html` | — |
| RE·M6 | `introuvable` dit « rouvrez la fiche », comme `conflit` | `tests/fiches-menage-dom.test.js` |
| RE·T1 | l'ordre fichier puis ligne est vérifié au moment même de l'insert | mutant : rouge |
| RE·T2 | l'ordre ligne puis fichier est vérifié au moment du retrait ; branches `conflit` et `panne` traversées, aucun fichier effacé | mutant : rouge |
| RE·T3 | le texte d'une étape tapé pendant son enregistrement reste ; la nouvelle étape avec photo est couverte par RE·C2 | mutant : rouge |
