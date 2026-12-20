# Spec — Connexion et inscription en V5, message après inscription

Lot `inscription-v5`, fil PWA. Page : `pages/login.html` (onglets Connexion et
Inscription).

## 1. Décisions de Thierry (20 décembre 2026)

- **Les cases de l'inscription ne changent pas** : mêmes champs, mêmes huit
  attentes, même « Autre ».
- **Après la création du compte, un message dit que l'e-mail est envoyé et
  qu'il faut le valider.** Aujourd'hui, l'inscription renvoie vers l'accueil
  sans session : l'hôte retombe sur la connexion, sans un mot.
- **La page passe en V5** (connexion et inscription).

## 2. Inventaire — ce que la page porte aujourd'hui

Tout est **conservé**, sauf mention.

| Élément | Sort |
|---|---|
| Onglets Connexion / Inscription, reconnus par `data-tab` (jamais par leur texte) | conservé ; deviennent des `button` avec `role="tab"` |
| `?mode=signup` ouvre l'Inscription, APRÈS les écouteurs (dette 175) | conservé, même ordre |
| Session lue APRÈS les onglets ; session ouverte → destination | conservé |
| `destination()` : `next` interne seulement (anti-redirection ouverte) ; toute navigation passe par `APRES_CONNEXION` | conservé, inchangé |
| Connexion : e-mail, mot de passe, erreur, lien « Mot de passe oublié ? » | conservé ; la touche Entrée envoie désormais le formulaire |
| Inscription : prénom, nom, e-mail, mot de passe, société (optionnel), nombre de biens (min. 1), huit attentes + « Autre » et sa précision | conservé, mêmes `id`, mêmes valeurs, mêmes métadonnées envoyées |
| Contrôles : prénom et nom requis ; nombre de biens ≥ 1 | conservés |
| Lien « Politique de confidentialité », hors des deux formulaires (Play Store) | conservé |
| Erreur de connexion unique « Email ou mot de passe incorrect » | conservé ; **ajout** : une adresse pas encore validée reçoit son propre message |
| Erreur d'inscription = message anglais de Supabase | **traduit** pour les cas connus (mot de passe refusé, adresse invalide, compte existant, trop de tentatives), repli sur un message générique ; e-mail ou mot de passe vide contrôlé par la page |
| Boutons « Se connecter » et « Créer mon compte » | conservés ; **ajout** : figés pendant l'envoi (un double clic envoyait deux e-mails) |
| Inscription réussie → redirection | **conservé si une session est ouverte** ; sans session (e-mail à valider) → **message de confirmation** (§3) |

## 3. Le message de confirmation

Affiché à la place des onglets et des formulaires :

- titre : « Vérifiez votre boîte mail » ;
- texte : « Un e-mail de confirmation a été envoyé à {email}. Cliquez sur le
  lien qu'il contient pour activer votre compte, puis connectez-vous. » ;
- aide : « Pas reçu ? Regardez dans vos courriers indésirables. » ;
- compte existant : « Vous avez déjà un compte avec cette adresse ?
  Connectez-vous, ou utilisez « Mot de passe oublié ». » (accord de Thierry
  du 20 décembre 2026, review §7 constat 4) ;
- bouton « Renvoyer l'e-mail » (accord de Thierry du 20 décembre 2026,
  review §7 constat 11) : renvoie à l'adresse inscrite
  (`supabase.auth.resend`, type `signup`) et dit « Si cette adresse attend
  sa validation, un nouvel e-mail vient de partir à {email}. ». Il est
  **figé une minute dès l'écran affiché**, avec un compte à rebours
  (« Renvoyer l'e-mail (dans 45 s) »), puis une minute après chaque renvoi
  ou refus pour excès — Supabase refuse un second e-mail vers la même
  adresse avant ce délai. Un autre échec s'affiche et rétablit le bouton
  (review §9) ;
- bouton « Retour à la connexion » : rouvre l'onglet Connexion, l'e-mail déjà
  saisi.

⚠ Supabase ne dit pas si l'adresse avait déjà un compte (protection contre
l'énumération) : le message est le même dans ce cas. **Et dans ce cas, aucun
e-mail ne part** (review §7, constat 4) : d'où la phrase du compte existant.
Le renvoi n'est possible qu'une minute après l'inscription : avant, Supabase
refusait une adresse neuve et acceptait une adresse déjà validée, donc
l'écran les distinguait ; après, il répond pareil aux deux, et le message
reste au conditionnel (review §9, constats 1 et 4).

## 4. Case performance

1. Un écran = un endpoint : **sans objet** — page avant connexion, aucune
   donnée de compte ; seuls appels : Supabase Auth.
2. Donnée non urgente en résumé : **sans objet**.
3. Cache navigateur à clé utilisateur : **sans objet** (aucune donnée de
   compte).
4. `private, no-store` : **sans objet** (aucun endpoint de compte).
5. Fichiers statiques versionnés : les dictionnaires le sont (`?v=` par
   empreinte, cache d'un an). `theme.css`, `ui.css` et `icons.svg` ne le sont
   pas : ils se revalident à chaque ouverture, **comme sur toutes les pages
   V5**. État existant, ni créé ni aggravé par ce lot.
6. Lecture tronquée à 1000 lignes : **sans objet**.
7. Budget : la page ne lit aucune donnée, son seul coût est le premier
   chargement des fichiers V5 (mesure au point 8). Les libellés apparaissent
   quand le dictionnaire est arrivé, comme sur les autres pages V5. Le
   dictionnaire part d'un script classique, avant le module et ses imports
   (Supabase sur un CDN) : il ne les attend pas (review §7, constat 2).
   ⚠ **Sans le moteur de traduction** (`/shared/i18n/i18n.js` absent), les
   libellés restent vides, comme sur toutes les pages V5 ; les gestes, eux,
   marchent (un test le tient). Ce fichier est servi par le même déploiement
   que la page : s'il manque, c'est le site entier qui est cassé. Pas de
   secours propre à cette page.
   ⚠ **La police vient de Google Fonts**, comme sur toutes les pages V5 :
   l'adresse IP du visiteur part chez Google dès cette page, avant toute
   connexion. La politique de confidentialité le couvre (« certaines
   pages »).
8. Mesure avant / après (navigateur sans cache, réseau du site seul,
   Supabase et la police Google à part ; 20 décembre 2026) :

   | | appels au site | octets compressés (gzip) |
   |---|---|---|
   | avant (`main` `d6cb4148`) | 3 | ≈ 12 Ko (page + `public/style.css`) |
   | après | 10 | ≈ 141 Ko pour un navigateur en français |

   L'écart vient de `ui.css` (51 Ko) et du dictionnaire `fr.json` (72 Ko) ;
   un navigateur dans une autre langue charge aussi son dictionnaire
   (+ 69 Ko pour l'anglais). **Ce sont les fichiers de l'accueil**, qui suit
   la connexion : le parcours connexion → accueil ne charge pas plus, il
   charge plus tôt, et la page d'après les trouve en cache.

## 5. Mobile

Une seule page, une colonne : la carte prend toute la largeur au téléphone,
cibles de 44 px (`--control`). Rien à reporter.

## 6. Guide et repères : sans objet

La page est **avant connexion** : elle n'est pas dans `lib/aide/ecrans.js`,
n'a pas de fenêtre d'aide, et `pages/guide.html` n'a pas de section
inscription. Aucun `data-aide` à poser.

## 7. Review du 20 décembre 2026 (sous-agent, texte intégral)

Plage relue : `d6cb4148edc342bc682883c1e3def058b50fc191..d2cc723f66490ea24848f26f7ce4c9a1559230ee`,
arbre `/home/claude/hs-inscr`, branche `inscription-v5`. Aucun constat de
sécurité : les correctifs passent sans nouvelle review (CLAUDE.md, « UNE
REVIEW PAR COMMIT »). Texte rendu par la review, sans retouche :

> Arbre lu : `/home/claude/hs-inscr`, branche `inscription-v5`, HEAD `d2cc723f66490ea24848f26f7ce4c9a1559230ee`. Plage relue : `d6cb4148edc342bc682883c1e3def058b50fc191..d2cc723f66490ea24848f26f7ce4c9a1559230ee`. Je n'ai modifié aucun fichier de l'arbre ; `git status` ne montre que `node_modules`, qui était déjà là.
>
> Pas de constat de SÉCURITÉ bloquant. J'ai trouvé 4 défauts fonctionnels, 1 défaut d'accessibilité, un point de texte à trancher par Thierry et 6 mineurs.
>
> ## Constats
>
> **1. Défaut (risque de sécurité pour plus tard)** — `pages/login.html:79`, `:93`, `:224-233`, `:292`
> - **Problème :** les deux `<form>` envoient le formulaire par le navigateur tant que le module n'a pas posé ses écouteurs `submit`. Or ces écouteurs sont posés après `await getSession()`.
> - **Scénario :** un hôte revient après une pause et son jeton a expiré. Sur un réseau faible, `getSession` réessaie pendant environ 30 s (commentaire de `shared/supabase.js`). Pendant ce temps, il appuie sur Entrée ou sur « Se connecter » : la page se recharge en `/pages/login.html?`. Le `next`, le `mode` et la saisie sont perdus. Je l'ai vérifié dans jsdom : `defaultPrevented = false`, et jsdom tente `requestSubmit`.
> - **Si `getSession` lève** (cas prévu par `tests/login-mode-signup.test.js`), chaque envoi recharge la page. Avant le lot, le clic ne faisait rien.
> - **Pas de fuite aujourd'hui :** aucun champ n'a d'attribut `name`. Mais le jour où on en ajoute un (c'est courant pour les gestionnaires de mots de passe), l'e-mail et le mot de passe partent dans l'URL : historique du navigateur et journaux Vercel.
> - **Correction :** poser les écouteurs `submit` des deux formulaires (ainsi que « Autre » et « Retour ») entre le bloc `mode=signup` et `await getSession()`. L'ordre de la dette 175 est conservé, et le test reste vert puisqu'il ne vérifie que la levée. Ajouter un test : `getSession` en attente, l'envoi doit être `defaultPrevented`.
>
> **2. Défaut** — `pages/login.html:156-161`, et tous les éléments `data-i18n`
> - **(a) Le chargement n'est pas parallèle.** Le commentaire annonce un dictionnaire chargé « en parallèle ». En réalité, `I18n.init()` est dans le module, qui ne s'exécute qu'après ses imports (supabase-js sur cdn.jsdelivr.net, puis `config.js`). Les dictionnaires partent donc après eux, et la carte reste sans libellés pendant tout ce temps. La mesure du §4.8 de la spec met « Supabase à part », alors que Supabase est sur le chemin d'affichage des libellés.
> - **(b) Si `i18n.js` manque ou si `init()` échoue**, la page n'est pas « encore utilisable » :
>   - onglets, libellés, boutons et lien « Mot de passe oublié » sont vides ;
>   - le lien vers la politique de confidentialité est vide, donc invisible (exigence Play Store) ;
>   - les erreurs affichent la clé brute, par exemple `connexion.err_identifiants` ;
>   - la confirmation affiche `connexion.envoye_texte` sans l'adresse (vérifié dans jsdom).
> - **Cas partiel :** navigateur en anglais, `en.json` en échec après `fr.json`. `apply()` n'est jamais appelé, donc les libellés restent vides.
> - L'ancienne page restait lisible sans i18n.
> - **Correction :**
>   - démarrer `init()` dans un `<script>` classique juste après `i18n.js` (`window.hsI18n = window.I18n ? I18n.init().catch(()=>{}) : Promise.resolve()`) et le lire dans le module ;
>   - dans le `catch`, appeler `I18n.apply()` pour couvrir le cas partiel ;
>   - pour l'absence totale du moteur, faire trancher par Thierry : documenter dans la spec §4, ou prévoir un secours minimal ;
>   - corriger le commentaire.
>
> **3. Défaut** — `pages/login.html:264`
> - **Problème :** `validation_failed` est traduit en « adresse invalide ». Or Supabase Auth (`signup.go`, `validateSignupParams`) renvoie `validation_failed` pour un mot de passe vide, et le vérifie avant l'e-mail.
> - **Scénario :** l'hôte oublie le mot de passe et lit « Cette adresse e-mail n'est pas valide. » (reproduit dans jsdom).
> - **Correction :** contrôler côté page que l'e-mail et le mot de passe ne sont pas vides, avec des clés dédiées. Renvoyer `validation_failed` vers le message générique.
>
> **4. Défaut, à trancher par Thierry** — `shared/i18n/{fr,en,es}.json:3741-3742`, `docs/specs/spec-inscription-v5.md:45-46`
> - **Problème :** quand la validation de l'adresse est active et que le compte existe déjà et est validé, Supabase rend un utilisateur factice et n'envoie **aucun** e-mail. Dans le code (`signup.go`), la branche `UserExistsError` journalise puis rend `obfuscatedSignupUser`, sans `sendConfirmation`.
> - **Scénario :** un hôte a oublié qu'il avait un compte. La page lui dit « un e-mail a été envoyé », puis « regardez dans vos indésirables ». C'est une impasse.
> - **Correction :** garder la protection contre l'énumération sans promettre d'e-mail. Par exemple, compléter l'aide : « Vous avez déjà un compte avec cette adresse ? Connectez-vous ou utilisez « Mot de passe oublié ». » Préciser ce cas au §3 de la spec.
>
> **5. Défaut d'accessibilité** — `pages/login.html:39`
> - **Problème :** `.cnx input:focus { outline: none }` s'applique aussi aux 8 cases à cocher, et `border-color` n'a aucun effet sur une case native. Le focus clavier y devient invisible (WCAG 2.4.7).
> - **Correction :** limiter la règle aux champs texte listés ligne 34, et ajouter `.cnx-attente input:focus-visible { outline: 2px solid var(--ink); outline-offset: 2px }`.
>
> **6. Mineur** — `pages/login.html:241-253` et `:312-335`
> - **Navigation :** le `finally` réactive le bouton même quand la page est en train de partir vers la destination. Un second clic relance `signIn` ou `signUp`. Dans le cas « session rendue », un second `signUp` fait clignoter une erreur.
> - **Appel qui lève :** si l'appel lève (stockage ou verrou), le bouton est bien rétabli, mais aucun message ne s'affiche et la promesse rejetée n'est pas traitée (vérifié dans jsdom).
> - **Correction :** ne réactiver le bouton que dans les branches d'erreur, et ajouter un `catch` qui affiche un message générique.
>
> **7. Mineur** — `pages/login.html:262-267`, `shared/i18n/*.json:3736`
> - **Erreurs non traduites :** `user_already_exists` (cas où la validation de l'adresse est désactivée, c'est-à-dire la branche « session » que le lot garde) et `signup_disabled` affichent « Réessayez dans un instant », ce qui ne sert à rien. L'ancienne page affichait « User already registered ».
> - **Mot de passe faible :** `err_mdp_faible` ne donne plus la longueur minimale, que l'ancien message de Supabase indiquait (« at least 6 characters »). Il dit aussi « plus long » alors que `weak_password` peut venir d'un manque de types de caractères ou d'un mot de passe compromis (`error.reasons`).
> - **Correction :** ajouter une clé pour le compte existant, et indiquer le minimum dans le message.
>
> **8. Mineur, accessibilité** — `pages/login.html:74-77`, `:118-119`, `:138`, `:27-28`, `:41`
> - Les onglets n'ont ni `aria-controls` / `tabpanel`, ni navigation aux flèches.
> - Le texte d'un onglet inactif (`--muted` sur `--line`) est à environ 4,1:1, sous le seuil de 4,5:1.
> - Le titre du groupe de cases est un `<label>` sans champ associé : un `fieldset` / `legend` conviendrait mieux.
> - La section de confirmation est à la fois `role="status"` et reçoit le focus, donc risque de double annonce.
> - La page n'a pas de `h1` à l'état normal.
> - Les lignes de cases font 36 px, alors que la spec §5 annonce des cibles de 44 px.
>
> **9. Mineur** — `pages/login.html:104`, `:34-38`
> - **Gestionnaire de mots de passe :** `reg-email` devrait avoir `autocomplete="username"`, pour que le gestionnaire associe l'adresse au nouveau mot de passe.
> - **Zoom iPhone :** les champs en 15 px déclenchent le zoom de Safari au focus. Ce n'est pas une régression (l'ancienne page était en 13 px), mais 16 px corrigerait.
>
> **10. Mineur** — `pages/login.html:8-9`, `:6`
> - **Google Fonts :** la page d'entrée publique charge maintenant Google Fonts, donc transmet l'adresse IP à Google avant toute connexion. C'est couvert par la page de confidentialité (« certaines pages »), mais la spec §4 ne le mentionne pas.
> - **Titre :** l'onglet du navigateur affiche « HôteSmart » au lieu de « HôteSmart — Connexion ».
>
> **11. Mineur, traductions** — `shared/i18n/*.json`
> - En espagnol, le placeholder `usted@email.com` sonne bizarrement ; proposer `nombre@ejemplo.com`.
> - « reconnectez-vous » / « log in again » ne convient pas : l'hôte n'a jamais été connecté. Écrire « connectez-vous » / « log in ».
> - `attente_autre` sert aussi d'`aria-label` et garde son « : ».
> - `err_non_valide` ne propose aucun renvoi si le lien a expiré (`supabase.auth.resend`). Proposition à soumettre à Thierry.
>
> **12. Mineur** — `pages/login.html:233-335`
> - **Problème :** aucun test ne couvre les nouveaux comportements :
>   - session rendue → redirection, ou pas de session → message ;
>   - `email_not_confirmed` ;
>   - la correspondance des codes d'erreur ;
>   - le bouton figé puis rétabli ;
>   - le `preventDefault`.
> - **Correction :** ajouter ces cas dans `tests/login-mode-signup.test.js`, qui exécute déjà le module entier, avec une contre-épreuve sur l'ancien code.
>
> ## Ce qui tient, point par point
>
> - **Sécurité :** `destination()` est inchangé. Les 3 navigations passent par `APRES_CONNEXION`. Aucun `innerHTML` : l'adresse saisie va par `textContent`, et `t()` remplace les variables sans réinterpréter le texte. Aucun mot de passe n'est affiché ni journalisé. Le comportement avec ou sans session est correct (vérifié dans jsdom). Seul risque : le défaut latent du constat 1.
> - **Non-régression :**
>   - les `id`, les 8 valeurs de cases et les métadonnées de `signUp` sont identiques ;
>   - les contrôles prénom/nom et nombre de biens sont conservés ;
>   - l'ordre onglets → `mode=signup` → `getSession` est respecté ;
>   - le lien `/confidentialite` est hors des formulaires et reste visible sur l'écran de confirmation ;
>   - le lien « Mot de passe oublié » est présent.
> - **Codes Supabase :** `email_not_confirmed` n'est renvoyé qu'après un mot de passe juste, donc pas d'énumération. La version 2.118 de supabase-js expose bien `error.code`.
> - **Règles V5 :** aucun hexa, aucun texte en dur, icône uniquement par `<use>`. `[hidden]` est cohérent : `!important` dans `theme.css` et `ui.css`. Les 41 clés `connexion.*` sont identiques en fr/en/es, toutes utilisées, sans doublon.
> - **Tests lancés :** les 7 fichiers qui touchent la connexion : 229/229. Les 6 fichiers qui balaient toutes les pages, i18n compris : 94/94. `scripts/i18n-check.js` passe. La suite complète n'a pas fini en 10 minutes : son compte n'est **pas** mesuré.
>
> Sources externes consultées pour les codes d'erreur : `supabase/auth` sur GitHub, branche master, fichiers `internal/api/signup.go` et `token.go`.

## 8. Suite donnée à la review

| Constat | Suite |
|---|---|
| 1 — envois avant `getSession` | **corrigé** : les écouteurs `submit`, « Autre » et « Retour » sont posés avant la lecture de la session ; test `tests/login-inscription-v5.test.js` (session en attente, session qui lève) |
| 2a — dictionnaire après les imports | **corrigé** : `I18n.init()` part d'un script classique (`window.hsI18nPret`) |
| 2b — échec du dictionnaire | **corrigé** pour l'échec partiel (`apply()` dans le `catch`, le français s'affiche) ; absence totale du moteur **documentée** au §4.7 |
| 3 — `validation_failed` | **corrigé** : e-mail et mot de passe vides contrôlés par la page (`connexion.err_champs`), `validation_failed` → message générique |
| 4 — compte existant, aucun e-mail | **corrigé** sur accord de Thierry : phrase `connexion.envoye_compte_existant` sur l'écran de confirmation (§3) |
| 5 — focus des cases | **corrigé** : la règle de focus ne vise que les champs texte (`.cnx-saisie`), contour visible au clavier sur les cases |
| 6 — bouton réactivé pendant la navigation ; appel qui lève | **corrigé** : bouton figé quand la page part ; `catch` avec message (`connexion.err_connexion`, `connexion.err_inscription`) |
| 7 — `user_already_exists` ; mot de passe faible | **corrigé** : `connexion.err_compte_existe` ; message « pas accepté : plus long et plus varié ». La longueur minimale n'est pas écrite : c'est un réglage du projet Supabase, qui peut changer |
| 8 — accessibilité | **corrigé** : `aria-controls` / `tabpanel`, onglet inactif en `--ink`, `fieldset` / `legend`, plus de `role=status` sur le bloc qui reçoit le focus, `h1` sur la marque (le titre de confirmation devient `h2`), lignes de cases à 44 px. **Non fait** : navigation aux flèches entre les deux onglets (mineur) |
| 9 — `autocomplete`, zoom iPhone | **corrigé** : `username` sur l'e-mail d'inscription, champs en 16 px |
| 10 — Google Fonts, titre de l'onglet | **documenté** au §4.7 ; titre traduit (`connexion.titre_onglet`) |
| 11 — traductions | **corrigé** : `nombre@ejemplo.com`, « connectez-vous » / « log in » / « inicie sesión », champ « Autre » nommé par `aria-labelledby`. **Renvoi du lien de confirmation** : ajouté sur accord de Thierry (§3), commit à part, relu par sa propre review (§9) |
| 12 — tests | **corrigé** : `tests/login-inscription-v5.test.js`, 14 tests. Contre-épreuve hors de l'arbre (`git archive`) : sur `d2cc723f` (avant la review) 7 rouges, exactement les tests des constats 1, 3, 6, 7 ; sur `d6cb4148` (avant le lot) 13 rouges sur 14 |

## 9. Review du renvoi, 20 décembre 2026 (sous-agent, texte intégral)

Plage relue : `9484cb94199ba255141dd1d06365333c5f05bfbd..41f6f75821a95a2d955700642372a064cc930e87`,
arbre `/home/claude/hs-inscr`, branche `inscription-v5`. Aucun constat de
sécurité : les correctifs passent sans nouvelle review. Texte rendu par la
review, sans retouche :

> Arbre lu : `/home/claude/hs-inscr`, branche `inscription-v5`, HEAD `41f6f75821a95a2d955700642372a064cc930e87`. Plage relue : `9484cb94199ba255141dd1d06365333c5f05bfbd..41f6f75821a95a2d955700642372a064cc930e87` (un commit, 6 fichiers). Je n'ai rien modifié dans l'arbre : `git status` ne montre que `node_modules`, non suivi et déjà présent.
>
> **Aucun constat de SÉCURITÉ.**
>
> Ce que j'ai lancé :
> - `tests/login-inscription-v5.test.js` : 17 verts sur 17.
> - `aide-reperes`, `masquage-hidden`, `pages-ids`, `login-mode-signup` et `i18n-*` : 76 verts sur 76.
> - `scripts/i18n-check.js` : 3751 clés en fr, en et es.
> - Contre-épreuves : j'ai modifié `pages/login.html` sur une copie `git archive` dans `/tmp`, puis supprimé la copie.
>
> ## Constats
>
> **1. Défaut**
> - **Où :** `pages/login.html:283-295` et `:341-364`, `docs/specs/spec-inscription-v5.md:57-58`.
> - **Problème :** le bouton ne se fige qu'après un renvoi réussi. Or l'inscription a déjà envoyé le premier e-mail. Supabase impose 60 s entre deux e-mails de confirmation pour un même utilisateur ([doc Supabase, limites d'envoi](https://supabase.com/docs/guides/auth/rate-limits)). Ce que fait `resend`, d'après le code source de Supabase Auth (`internal/api/resend.go`, lu de mémoire, non vérifié sur notre projet) :
>   - compte pas encore validé, dans la minute : refus 429 `over_email_send_rate_limit` ;
>   - compte déjà validé : réponse 200, mais aucun e-mail ne part ;
>   - adresse inconnue : réponse 200.
> - **Scénario A :** l'hôte s'inscrit. L'e-mail met 30 s à arriver, il clique « Renvoyer » au bout de 15 s. Il lit « Trop de tentatives. Réessayez dans quelques minutes. » dès son premier clic. C'est le cas d'usage le plus probable du bouton.
> - **Scénario B (énumération) :** dans cette même minute, une adresse neuve affiche « Trop de tentatives », une adresse déjà validée affiche « Un nouvel e-mail a été envoyé ». L'écran révèle donc si une adresse a déjà un compte validé. La spec dit le contraire (« Le renvoi garde le même anonymat »).
> - **Pourquoi pas SÉCURITÉ :** la page ne crée pas ce signal. N'importe qui peut déjà l'obtenir avec la clé publique, en appelant deux fois de suite l'API d'inscription. En revanche, la phrase de la spec est fausse.
> - **Correction :**
>   - figer le bouton dès `afficherConfirmation`, avec un minuteur de `DELAI_RENVOI_MS` ;
>   - n'utiliser qu'un seul minuteur (`let minuteurRenvoi`), annulé par `clearTimeout` avant chaque nouvel armement ;
>   - corriger la phrase de la spec au §3.
>   
>   Passé la minute, les deux cas répondent 200 et affichent le même message.
>
> **2. Mineur**
> - **Où :** `pages/login.html:351-353` et `:360-363`.
> - **Problème :** après un refus 429, le bouton redevient cliquable tout de suite, alors que le message dit « réessayez dans quelques minutes ».
> - **Scénario :** l'hôte clique dix fois et envoie dix requêtes `/resend`, toutes refusées. Aucun e-mail ne part, mais chacune compte dans la limite par adresse IP que Supabase applique (30 requêtes par 5 min par défaut, d'après la même doc).
> - **Correction :** sur un 429, figer le bouton comme après un succès.
>
> **3. Mineur**
> - **Où :** `pages/login.html:361` et `:285`.
> - **Problème :** le minuteur n'est jamais annulé ni relancé.
> - **Scénario :** renvoi réussi pour l'adresse A à T. L'hôte revient à la connexion et inscrit l'adresse B à T+40 s. Le bouton reste figé par le minuteur de A, puis redevient cliquable à T+60 s, soit 20 s seulement après l'envoi à B. Un clic donne alors un 429.
> - **Correction :** le minuteur unique du constat 1 règle ce cas.
>
> **4. Mineur — décision de Thierry**
> - **Où :** `shared/i18n/fr.json:3751`, et la même ligne dans `en.json` et `es.json`.
> - **Problème :** « Un nouvel e-mail a été envoyé à {email}. » est faux pour une adresse déjà validée : la réponse est 200 et rien ne part. L'hôte attend un e-mail qui ne viendra jamais, alors que la phrase juste au-dessus évoque un compte existant.
> - **Proposition :** « Si cette adresse attend sa validation, un nouvel e-mail vient de partir à {email}. »
>
> **5. Mineur — accessibilité**
> - **Où :** `pages/login.html:155` et `:273-278`.
> - **Problème 1 :** `#renvoi-etat` (`role="status"`) apparaît, texte compris, au moment même où son attribut `hidden` est retiré. Les lecteurs d'écran n'annoncent pas toujours une zone qui apparaît ainsi.
> - **Problème 2 :** le bouton qui a le focus devient `disabled`, donc le focus retombe sur la page.
> - **Scénario :** une personne avec lecteur d'écran clique et n'entend rien.
> - **Correction :** laisser la zone toujours présente. Pour la « masquer », la vider (`textContent = ''`, `className = ''`) au lieu d'utiliser `hidden`.
>
> **6. Mineur — spec**
> - `docs/specs/spec-inscription-v5.md:232` renvoie à un « §9 » qui n'existe pas : la spec s'arrête au §8.
> - `:50` (« un refus … rétablit le bouton ») est à ajuster si le constat 2 est retenu.
>
> **7. Défaut — tests**
> - **Où :** `tests/login-inscription-v5.test.js:298-326`.
> - **Mesuré par contre-épreuve :**
>
> | Modification de `pages/login.html` | Résultat de la suite |
> |---|---|
> | Bouton jamais rétabli après un succès (minuteur supprimé) | 17 verts sur 17 |
> | `btn.disabled = true` placé après `await resend` (un double clic envoie deux fois) | 17 verts sur 17 |
> | Adresse relue dans `#reg-email` au moment du clic | 17 verts sur 17 |
> | Délai ramené à 5 ms | 1 rouge (détecté) |
>
> - **Problème :** ni « le bouton reste figé une minute » ni « pas d'envoi en double » ne sont réellement vérifiés. Le test intitulé « …puis se fige » ne regarde le bouton qu'au moment qui suit le clic.
> - **Correction :**
>   - Remplacer `w.setTimeout` avant de lancer le module. Le module utilise le minuteur de la fenêtre jsdom, et `laisserFiler` celui de Node, donc le remplacement est sans risque. Vérifier `ms === 60000`, appeler la fonction capturée, puis vérifier que le bouton est rétabli.
>   - Deux `click()` synchrones : `appels.resend.length === 1`.
>   - Changer `#reg-email` avant le clic : l'appel doit garder l'adresse inscrite.
>   - Mettre `r.w.close()` dans un `finally` : si une assertion échoue, le minuteur de 60 s reste armé.
>   - Si le constat 1 est retenu : ajouter « clic dans la minute qui suit l'inscription → aucun appel ».
>
> ## Points vérifiés sans constat
>
> - **Sécurité, injection HTML :** rien. Tout passe par `textContent`, et l'interpolation de `{email}` (`shared/i18n/i18n.modele.js:82`) remplace en une seule passe, sans réinterpréter le contenu.
> - **Sécurité, adresse renvoyée :** rien. Elle est fixée à l'affichage de l'écran, dans une variable du module, et n'est jamais relue dans la page.
> - **Sécurité, rafale d'envois :** rien. Le bouton est figé avant l'`await`, ce qui empêche le double clic. Les refus répétés sont traités au constat 2.
> - **Justesse de l'appel :** rien. `resend({ type: 'signup', email })` est conforme à supabase-js v2 : les erreurs réseau et API sont rendues dans `error`, sans exception. Ni `signUp` ni `resend` ne passent d'adresse de retour, ils restent donc cohérents. Le client n'utilise pas PKCE.
> - **Ordre des écouteurs :** rien. Celui du bouton (l. 341) est posé avant `await getSession()` (l. 431).
> - **Règles du dépôt :** rien.
>   - Aucun hexa : les couleurs `--ok-soft` et `--ok-ink` sont des variables déjà utilisées.
>   - Aucun texte en dur.
>   - `[hidden]` est bien appliqué (`masquage-hidden` vert).
>   - Les 4 nouvelles clés sont présentes en fr, en et es.
>   - `aide-reperes` est vert, et le « sans objet » du §6 reste valable : la page s'affiche avant la connexion.
> - **Test de la phrase « compte existant » :** il mesure bien ce qu'il annonce.

## 10. Suite donnée à la review du renvoi

| Constat | Suite |
|---|---|
| 1 — bouton cliquable dans la minute de l'inscription | **corrigé** : figé dès l'écran affiché, compte à rebours sur l'horloge (`connexion.renvoyer_dans`), un seul minuteur ; §3 corrigé |
| 2 — refus pour excès suivi d'un bouton cliquable | **corrigé** : un refus pour excès fige une minute ; les autres échecs rétablissent le bouton |
| 3 — minuteur hérité d'une première inscription | **corrigé** : minuteur unique, réarmé à chaque écran de confirmation |
| 4 — « un nouvel e-mail a été envoyé » faux pour une adresse déjà validée | **corrigé** avec le texte proposé par la review, au conditionnel (fr, en, es) ; **à valider par Thierry** à la recette |
| 5 — zone d'état et focus | **corrigé** : zone toujours présente, vidée au lieu d'être masquée ; `aria-disabled` au lieu de `disabled`, le focus reste sur le bouton |
| 6 — spec | **corrigé** : ce §9 et ce §10 existent ; §3 réécrit |
| 7 — tests | **corrigé** : horloge et minuteurs de la fenêtre doublés pour tous les tests ; 5 tests du renvoi. Contre-épreuve par mutations de la page (copies `git archive` hors de l'arbre) : sans gel initial → 2 rouges ; jamais rétabli → 4 ; gel posé après l'appel (double envoi) → 1 ; adresse relue dans le formulaire → 1 ; sur `41f6f758` → 5 |

Typographie : espaces insécables dans « Mot de passe oublié » et devant
« ? » pour les deux phrases neuves en français (le « » restait seul en bout
de ligne au téléphone).
