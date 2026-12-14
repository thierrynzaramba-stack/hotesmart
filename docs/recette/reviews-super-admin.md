# Reviews du lot « Super admin V1 » (branche `super-admin-v1`)

Lot qui ne touche PAS l'envoi au voyageur : deux reviews au plus. La review 1 a
trouvé un constat de SÉCURITÉ ; ses correctifs ont été relus UNE fois (review
2, limitée à leur diff), qui n'a trouvé aucun constat de sécurité. Ce que la
review 2 a relevé est corrigé sans nouvelle review (CLAUDE.md, « une review
par commit »). Les rapports sont recopiés ici mot pour mot.

## Review 1 — reçue le 15 décembre 2026

- Lancée sur : `/home/claude/hotesmart`, branche `super-admin-v1`, plage
  `a94f7ba5e7b968b1f7e0ef4793b84cd6b4eb9962..f74de04e33569aa64c7a2202fb403c8eedd7f9f5`.
- Contrôle d'arbre : l'arbre, la branche et le SHA déclarés par la review en
  tête de son rapport sont ceux du brief.
- Contrôle des fichiers cités : les huit fichiers « dans le diff » sont tous
  dans `git diff --name-only a94f7ba5..f74de04e`. Les six « hors diff » sont
  cités, à la demande du brief, comme chemins DEVENUS ATTEIGNABLES par la
  lecture admin — ce sont eux qui fondent le constat 1.
- Pendant la review, deux fichiers non commités étaient en cours dans l'arbre
  (la porte de l'endpoint via `requirePermission`) : la review les a écartés
  et a lu les blobs de `f74de04`. Ces changements sont dans le commit des
  correctifs, relu par la review 2.

### Rapport

J'ai lu l'arbre `/home/claude/hotesmart`, branche `super-admin-v1`, HEAD `f74de04e33569aa64c7a2202fb403c8eedd7f9f5` (vérifié par `git rev-parse HEAD`), sur la plage `a94f7ba5e7b968b1f7e0ef4793b84cd6b4eb9962..f74de04e33569aa64c7a2202fb403c8eedd7f9f5`.

⚠ Pendant la review, deux fichiers sont apparus modifiés et non commités dans cet arbre : `api/admin-rur5dlryc0.js` (la porte passe désormais par `requirePermission` titulaire) et `tests/super-admin.test.js`. Ces modifications n'ont pas été relues. Mes constats portent sur les blobs commités de f74de04. J'ai relancé les tests sur un `git archive f74de04` extrait hors de l'arbre : super-admin 21/21, lecture-admin 24/24, lecture-admin-front 9/9. pages-non-delegables : 34/34, lancé dans l'arbre, ce fichier n'étant pas modifié.

#### Constats

**1. SÉCURITÉ — le fondateur en lecture admin peut écrire sur le compte d'un hôte**
- **Où :** `lib/require-permission.js:180-182` (`compteDemande`) et `:527-537` (étape 5). Le commentaire `:193-197` affirme « Aucun endpoint n'a donc à connaître ce mode ».
- **Ce qui se passe :** la lecture admin donne `read` partout, mais au moins un endpoint écrit derrière une garde `read`. `api/channel-property.js:1342-1375` : un POST `{action:'relever_canaux'}` est gardé par `reservations` en lecture avec `compteDelegue`, puis appelle `rafraichirCanauxDuCompte({ userId: garde.accountUserId })`.
- **Ce que ça déclenche :** des appels au partenaire, l'upsert de `canaux_du_bien`, l'horloge `canaux_releve` et éventuellement une ligne `automation_incidents` (`reportIncident`, `lib/canaux-du-bien.js:422-472`).
- **Scénario :** le fondateur fait « Voir » sur le compte A. Ensuite un POST `/api/channel-property` avec `X-Compte: A` et `{action:'relever_canaux'}` répond 200 et écrit sur A. Le bouton « Actualiser » de `pages/biens.html:557` n'est pas soumis à un droit d'écriture.
- **Avant le lot :** 403 dès `compteDemande`. Cela contredit la spec §3 et §7 (« toute écriture refusée en 403 »), et aucun test ne vérifie cette affirmation.
- **Correctif :**
  - Dans `requirePermission` (étape 5) et dans `contexteDEcran`, quand le profil synthétique est appliqué, refuser en 403 toute méthode autre que GET ou HEAD.
  - Rendre `lectureAdmin: true` dans le résultat de la garde.
  - Ajouter un test : lecture admin + POST, PUT ou DELETE sur une garde `read` doit rendre 403.

**2. Défaut — une écriture en base atteignable par `contexteDEcran`**
- **Où :** `lib/require-permission.js:701-715`.
- **Ce qui se passe :** `api/ecran/evenements.js:127` exige seulement `peutLire(reservations)` puis, sur un PUT, fait un upsert dans `preferences_ecran` (`:94`) avec `user_id` = fondateur et `compte_id` = A.
- **Scénario :** en lecture admin, masquer une couche de l'écran Événements enregistre une ligne en base.
- **Impact :** la ligne appartient au fondateur et l'hôte ne la voit pas, mais c'est une écriture que la spec exclut.
- **Correctif :** le même refus de méthode que le constat 1.

**3. Défaut — appels IA facturés imputés au compte de l'hôte**
- **Où :** `lib/require-permission.js:180-182`. `compteDemande` est aussi appelé par `api/grok.js:57-59`.
- **Ce qui se passe :** pour le fondateur, `compteDemande` rend maintenant `{compte: A}`. Un POST `/api/grok` avec `X-Compte: A` lance donc un appel Claude facturé et le journalise dans `ia_appels` avec `user_id = A`.
- **Scénario :** atteignable par une requête faite à la main. L'écran Messages ne montre pas « Aperçu AI » en lecture admin (tiroir réservé au titulaire).
- **Avant le lot :** l'appel était imputé au fondateur.
- **Correctif :** ne réserver l'exception fondateur qu'aux deux gardes (un paramètre de `compteDemande`, à `false` par défaut), ou bien dans `grok.js` utiliser `appelant` quand `cible.lectureAdmin` est vrai.

**4. Défaut — fondateur avec un profil réel désactivé ou non accepté**
- **Où :** `lib/require-permission.js:172-182`.
- **Ce qui se passe :** la branche fondateur se déclenche aussi quand il a un profil réel inactif ou une invitation en attente. Mesuré :
  - `requirePermission` rend 403, car le profil réel l'emporte et la lecture admin ne s'applique jamais. Le commentaire `:176-179` (« il le regarde en lecture ») est donc faux.
  - `contexteDEcran` rend `ok: true` avec le profil inactif, alors qu'avant le lot il rendait 403. Cela contredit le commentaire `:702` (« reste un refus, comme avant »).
- **Fuite aujourd'hui :** aucune. Les neuf endpoints qui consomment `contexteDEcran` revérifient tous les droits (`peutLire`, `estTitulaireDuCompte`, `refsDuPerimetre`) ; je les ai vérifiés. C'est le contrat de la garde qui est affaibli.
- **Correctif :** prendre la branche fondateur seulement quand `!data`, garder le refus pour un profil inactif ou en attente, et ajouter un test pour ce cas.

**5. Mineur — un appel Auth de plus et un 503 au lieu d'un 403 pour les non-fondateurs**
- **Où :** `lib/require-permission.js:180`.
- **Ce qui se passe :** `estFondateur(appelant)` est appelé sans l'e-mail déjà connu. Chaque requête `X-Compte` refusée, même pour un non-fondateur, coûte donc un `auth.admin.getUserById`.
- **Scénario :** si l'API Auth admin tombe, un membre révoqué dont l'onglet garde encore le compte reçoit 503 au lieu de 403. Le filet côté navigateur (`oublierCacheComptes` sur 403) ne se déclenche alors plus.
- **Correctif :** passer l'e-mail de session (`requirePermission` le connaît déjà, et `verifierSession` peut le rendre).

**6. Défaut (test) — `tests/lecture-admin-front.test.js:35-36`**
- **Ce qui se passe :** `sessionStorage` et `localStorage` partagent le même stockage dans le banc de test.
- **Mutation mesurée hors de l'arbre :** si `hs.lecture_admin` passe en `localStorage`, ce qui viole la décision « meurt avec l'onglet » (`shared/compte-courant.js:43-46`, `:63`, `:76`, `:88-90`), les tests restent à 9/9 verts.
- **Correctif :** deux stockages distincts dans le banc, et vérifier que la clé est dans `sessionStorage` et absente de `localStorage`.

**7. Mineur — un 404 reconnaissable**
- **Où :** `api/admin-rur5dlryc0.js:33` et `:68`.
- **Ce qui se passe :** le 404 de l'endpoint est un JSON `{"error":"Introuvable"}` avec `cache-control: private, no-store` et `vary`. Il se distingue du 404 de la plateforme pour une route inexistante, et la page HTML est de toute façon servie en 200 à tout le monde.
- **Conséquence :** la discrétion ne repose que sur le suffixe aléatoire, ce qui suffit. Mais la justification A2 de la spec (« un 401/403 révélerait l'adresse ») ne tient pas telle quelle.
- **Correctif :** corriger la phrase de la spec. Aucun changement de code nécessaire.

**8. Mineur — les écrans de l'hôte survivent à l'onglet**
- **Où :** `shared/compte-courant.js:273-283`.
- **Ce qui se passe :** en lecture admin, les écrans de l'hôte sont mis en cache dans `localStorage` (`shared/cache-ecran.js`, 12 h, clé fondateur+A). Ce cache survit à la fermeture de l'onglet. Il n'est vidé qu'en revenant sur la page admin (`pages/admin-rur5dlryc0.html:99`) ou à la déconnexion.
- **Conséquence :** des données de l'hôte restent sur le poste du fondateur, ce qui contredit « meurt avec l'onglet ».
- **Correctif :** ne pas écrire le cache d'écran en lecture admin, ou le vider au « Quitter ».

#### Vérifié, rien à signaler
- **Porte de l'endpoint :** en-tête privé posé avant le 404 de méthode, 404 pour tout non-fondateur avant toute lecture en base, `X-Compte` basculé refusé.
- **Isolation (REVIEW.md règle 1) :** les biens sont indexés par `user_id`, les canaux par `user_id|bien`, et le leurre c4 du test fait bien rougir une clé simple.
- **Lectures par curseur :** sur `id`, avec `tronque` signalé.
- **`null` jamais transformé en 0 :** CA en échec ou de 1 000 lignes = `null`, colonnes de `revenus_annee` vérifiées dans la migration, pied de tableau « au moins ».
- **Injection dans la page :** tout ce qui vient d'un hôte passe par `echapper` ou `textContent`. `biens` et `biens_archives` sont des nombres calculés côté serveur.
- **Adresse de la page :** citée seulement par la page elle-même, `api/`, `tests/` et `docs/` ; `tests/` et `docs/` sont exclus par `.vercelignore`.
- **Côté serveur, rien de neuf pour un non-fondateur ni d'autre compte :** aucun accès en plus pour un non-fondateur. Le fondateur n'atteint jamais un compte autre que celui nommé par `X-Compte`, car `demandeLectureAdmin` compare l'en-tête au compte de la ressource. Une panne Auth donne 503, jamais un accès.

#### Fichiers cités
**Dans le diff (portent les constats) :** `lib/require-permission.js`, `shared/compte-courant.js`, `api/admin-rur5dlryc0.js`, `pages/admin-rur5dlryc0.html`, `tests/lecture-admin-front.test.js`, `tests/lecture-admin.test.js`, `lib/admin-comptes.js`, `docs/specs/spec-super-admin.md`.

**Hors diff, cités comme chemins devenus atteignables (demandé par le brief) :** `api/channel-property.js`, `lib/canaux-du-bien.js`, `api/ecran/evenements.js`, `api/grok.js`, `pages/biens.html`, `shared/cache-ecran.js`.

### Suite donnée

Les huit constats sont corrigés dans
`0f69a15e655d9d40f1f8ba10f18fa7212ebd497b` (un test par constat, contre-éprouvé
contre `f74de04e` : 22 rouges). Le constat 1 étant de SÉCURITÉ, ce commit a eu
sa review de correctifs (review 2).

## Review 2 (correctifs) — reçue le 15 décembre 2026

- Lancée sur : `/home/claude/hotesmart`, branche `super-admin-v1`, plage
  `f74de04e33569aa64c7a2202fb403c8eedd7f9f5..0f69a15e655d9d40f1f8ba10f18fa7212ebd497b`.
- Contrôle d'arbre : l'arbre, la branche, le HEAD et la plage déclarés par la
  review sont ceux du brief.
- Contrôle des fichiers cités : `lib/require-permission.js`,
  `api/admin-rur5dlryc0.js`, `shared/cache-ecran.js` et les trois fichiers de
  test sont dans `git diff --name-only f74de04e..0f69a15e`.
  `shared/compte-courant.js` n'y est pas : il est cité comme lieu d'une
  mutation de test (constat 3), pas comme lieu d'un défaut. `api/grok.js`,
  `api/menages.js`, `api/disponibilites.js`, `api/channel-property.js`,
  `api/ecran/evenements.js`, la bibliothèque Auth et `REVIEW.md` sont cités
  comme appelants vérifiés à la demande du brief (A).

### Rapport

Arbre /home/claude/hotesmart, branche super-admin-v1, HEAD 0f69a15e655d9d40f1f8ba10f18fa7212ebd497b (arbre propre). Plage relue : f74de04e..0f69a15e (1 commit).

**Verdict : aucun constat SÉCURITÉ.** Les correctifs 1, 3, 4, 5 et 8 ferment leur constat, et la porte admin est correcte. Il reste 1 défaut de test et 5 mineurs (4 de test, 2 de code).

Méthode : sondes et mutants lancés hors de l'arbre (git archive dans /tmp, supprimé ensuite). Dans l'arbre, seuls les 3 fichiers de test ont tourné : 76/76 verts.

#### Constats

**1. DÉFAUT (test) — la réponse « muette » de la porte admin n'est pas testée**
- Où : `tests/super-admin.test.js:58-64` (le double de réponse) et `:148` (les tests de porte) ; code concerné `api/admin-rur5dlryc0.js:59`.
- Scénario : j'ai remplacé `reponseMuette()` par la vraie `res` (mutant). Les 21 tests restent verts.
- Pourquoi : le double accepte une seconde écriture. Le 401 de la garde est donc écrasé par le 404 de l'endpoint, et seul le 404 est vu.
- En production, ce mutant enverrait le 401 « Non autorisé » à quiconque sonde l'adresse sans jeton : la décision D3 tomberait sans qu'un test rougisse.
- Correctif : le double enregistre chaque `status` (ou lève sur `json` si `headersSent`, comme Node), et les tests de porte affirment `[404]`. Mieux : ne plus doubler `requirePermission`. Le banc double déjà `createClient`, que le vrai module utiliserait ; « aucune lecture en base » serait alors mesuré sur la vraie garde.

**2. MINEUR (test) — la garde de `lire` du cache d'écran n'est pas testée**
- Où : `tests/lecture-admin-front.test.js:187` ; code `shared/cache-ecran.js:181`.
- Scénario : sans la ligne `if (enLectureAdmin(...)) return null`, tout reste vert. Comme `ecrire` est bloqué, le `localStorage` est vide et `lire` rend `null` de toute façon.
- Correctif : écrire une entrée (MOI, HOTE) avant de poser la lecture admin, puis affirmer que `lire` rend `null`.

**3. MINEUR (test, règle 22) — l'entrée de session est fabriquée à la main**
- Où : `tests/lecture-admin-front.test.js:184` pose `{ moi, compte }` à la main ; le test `:199` ne compare que la clé.
- Scénario : j'ai renommé le champ `moi` dans `shared/compte-courant.js:77` et dans son lecteur. Les tests restent verts, alors qu'en production `enLectureAdmin` ne correspondrait plus jamais et que les écrans de l'hôte seraient gardés 12 h en `localStorage`.
- Correctif : poser l'entrée par le vrai `entrerLectureAdmin` (le banc le charge déjà), puis appeler cache-ecran sur le même `sessionStorage`.

**4. MINEUR (test) — le test « intrus en POST » ne garde pas ce qu'il annonce**
- Où : `tests/lecture-admin.test.js:321`.
- Il ne passe que par `compteDelegue`, où `compteDemande` refuse avant `profilLectureAdmin`.
- Scénario : j'ai déplacé le contrôle de méthode avant `estFondateur` (mutant). Tout reste vert. Effet réel d'une telle régression : seulement le message (sur le chemin `bien`, un intrus lirait « Lecture seule » au lieu de « Droits insuffisants »), aucun accès.
- Correctif : ajouter la variante `bien: BIEN_A.id`, X-Compte = A, POST, utilisateur INTRUS, qui affirme le corps « Droits insuffisants ».

**5. MINEUR (code) — reste du constat 5 quand l'endpoint passe `userId`**
- Où : `lib/require-permission.js:519` → `:186-190` → `:247-258`. Endpoints concernés : `api/menages.js:105`, `api/disponibilites.js:96`, `api/channel-property.js:254` (tous `verifierSession` puis `requirePermission({ userId, compteDelegue: true })`).
- Mécanisme : l'e-mail est inconnu, donc chaque appelant sans ligne de profil sur le compte d'X-Compte coûte un `getUserById`.
- Sonde : un intrus avec Auth admin en panne reçoit 503 au lieu de 403 (1 appel) ; avec Auth en état, 403 mais 1 appel quand même. Avant le lot : 0 appel. Le refus reste fermé.
- Le constat 5 tel qu'il était posé (membre révoqué) est bien fermé partout : un membre désactivé garde sa ligne de profil, donc 403 et 0 appel, même Auth en panne.
- Correctif : `lireSession` mémorise `{ id, email }` sur `req` (Symbol ou WeakMap), et `requirePermission` le réutilise quand `userIdVerifie` correspond.

**6. MINEUR (code) — méthode absente traitée comme GET**
- Où : `lib/require-permission.js:289`, `String(req?.method || 'GET')`.
- Sonde : méthode `''`, `undefined` ou `null` → `ok: true` dans les deux gardes. Ce n'est pas atteignable sur Vercel (Node fournit toujours la méthode), mais c'est une ouverture par défaut, contraire au principe « échouer fermé » du module.
- Correctif : `String(req?.method || '').toUpperCase()`, ce qui refuse une méthode vide.

#### Vérifié sans constat

**A. Les correctifs ferment leur constat**
- `'post'` et `'Post'` → 403 « Lecture seule » ; OPTIONS et PROPFIND → 403 ; HEAD passe.
- Pourquoi HEAD n'ouvre aucune écriture :
  - tous les endpoints gardés par `contexteDEcran` refusent ce qui n'est pas GET (405) ;
  - les endpoints en `ecriture = req.method !== 'GET'` (booking-links, yield-grille, yield-pilote, yield-evenements, yield-exceptions, agent-config) envoient HEAD vers une garde `write`, qui refuse ;
  - `channel-property` ne traite POST qu'explicitement (`:1335`) et rend 405 au reste ;
  - aucun « method override » dans le code.
- `userId` déjà vérifié : le contrôle de méthode s'applique (403 « Lecture seule »).
- Appelants de `compteDemande` dans api/ et lib/ : seulement `api/grok.js:57`, sans option, donc refus et coût imputé à l'appelant, sans appel Auth.
- Le PUT de `api/ecran/evenements.js:105-127` est refusé par `contexteDEcran`.
- Limite de la règle : un GET qui écrirait derrière une garde `read` n'est pas couvert par construction. Je n'en ai trouvé aucun dans les endpoints relus (ecran/*, GET de channel-property, GET de menages, actions de lecture d'avis.js, incidents-acquitter, diagnostic, channel-rateplan, membres). Ce n'est pas un recensement des 49 endpoints.

**B. Rien de nouveau n'est ouvert**
- `compteDemande` sans l'option est identique à la version d'avant le lot (a94f7ba5, comparé ligne à ligne).
- `verifierSession` garde son contrat (identifiant ou null, mêmes 401, même en-tête).
- Membre délégué ordinaire : comportement inchangé (un membre en lecture passe toujours un POST derrière une garde `read`, comme avant ; aucun appel Auth).
- Fondateur avec un vrai profil actif : son profil réel l'emporte.
- Bien de B avec X-Compte = A → refusé.
- L'e-mail de session vient de `getUser`, donc de la base Auth et non des claims du jeton : c'est l'équivalent de `getUserById`.

**C. Porte de l'endpoint admin**
- `posterEnTetesPrives(res)` est appelé à `:73`, avant le 404 de méthode.
- `FOUNDER_EMAIL` absent : sortie avant tout appel Auth (`:54-58`).
- `requirePermission({ domaine: 'titulaire' })`, sans bien, réservation ni délégation, sort à l'étape 4 (`:541-547`) sans aucune requête en base.
- La réponse muette n'émet rien ; le contrôle X-Compte vient après l'identité.
- Le 500 du `catch` n'est pas atteignable par quelqu'un qui sonde : auth-js 2.102.1 rend les erreurs réseau et HTTP au lieu de les lever (`fetch.js:100-119`).

**D. Les tests rougissent-ils ?**
- Contre le code d'avant (f74de04), 23 tests neufs ou modifiés rougissent, tous sur des affirmations de comportement (constats 1 à 5, 8, et la porte).
- Restent verts contre ce code, comme attendu pour des tests de non-régression : intrus en POST, cache hors lecture admin, panne Auth à e-mail inconnu.
- L'assertion « jamais en localStorage » rougit bien contre la version naïve (lecture admin stockée en `localStorage`).
- Les mutants qui restent verts sont ceux des constats 1 à 4.

#### Fichiers cités
/home/claude/hotesmart/lib/require-permission.js, /home/claude/hotesmart/api/admin-rur5dlryc0.js, /home/claude/hotesmart/shared/cache-ecran.js, /home/claude/hotesmart/shared/compte-courant.js, /home/claude/hotesmart/tests/super-admin.test.js, /home/claude/hotesmart/tests/lecture-admin.test.js, /home/claude/hotesmart/tests/lecture-admin-front.test.js, /home/claude/hotesmart/api/grok.js, /home/claude/hotesmart/api/menages.js, /home/claude/hotesmart/api/disponibilites.js, /home/claude/hotesmart/api/channel-property.js, /home/claude/hotesmart/api/ecran/evenements.js, /home/claude/hotesmart/node_modules/@supabase/auth-js/dist/main/lib/fetch.js, /home/claude/hotesmart/REVIEW.md (règles 19 et 22)

### Suite donnée (sans nouvelle review, aucun constat de sécurité)

Les six constats sont corrigés dans le commit qui suit `0f69a15e` :
- 1 : le double de réponse enregistre chaque statut et lève sur une seconde
  réponse ; les tests de porte affirment `[404]`. Mutant de la review
  (vraie `res` passée à la garde) : 2 rouges.
- 2 et 3 : l'entrée est posée par le vrai `entrerLectureAdmin`, sur le même
  `sessionStorage` que le cache d'écran ; un écran gardé avant la lecture
  admin ne se relit pas. Mutant de la review (champ `moi` renommé) : rouge.
- 4 : variante intrus + POST sur un bien de A, corps « Droits insuffisants ».
- 5 : `lireSession` mémorise la session dans une WeakMap par requête,
  réutilisée par `requirePermission({ userId })` ; testé par le chemin
  `verifierSession` puis garde, Auth admin en panne.
- 6 : une méthode absente n'est plus un GET (refus).
