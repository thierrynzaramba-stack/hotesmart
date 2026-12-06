# La politique de confidentialité (`/confidentialite`)

Page publique exigée par le Play Store (PWA lot 5, spec
`docs/specs/spec-pwa-lot5-play-store.md` sur la branche
`pwa-lot-5-play-store-spec`, PR 37, question Q8). Go de Thierry pour créer la
page le 2 décembre 2026 : il la relit avant toute mise en ligne.

## 1. Ce que la page est, et ce qui la tient

- `pages/confidentialite.html`, servie sur `/confidentialite` (`vercel.json`).
  Autonome : aucun script, aucune ressource externe, polices hébergées chez
  nous. Classée hors périmètre dans `tests/pages-non-delegables.test.js`.
- `tests/confidentialite-page.test.js` tient la page au code : chaque
  prestataire appelé par le serveur, et chaque ressource externe chargée par le
  navigateur, doit y être nommé.
- Les marques « [À COMPLÉTER …] » bloquent la publication : elles doivent
  toutes disparaître avant la production.

## 2. Trace de la review (2 décembre 2026)

Sous-agent, arbre `/home/claude/hs-conf`, branche `pwa-lot-5-confidentialite`,
diff non commité sur `dfa0a4cab5b1c8851cbc755eda2db023c1b2a8f6`. Copiée telle
quelle :

> Arbre lu : /home/claude/hs-conf ; HEAD : dfa0a4cab5b1c8851cbc755eda2db023c1b2a8f6 ; fichiers du diff : pages/confidentialite.html (non suivi), tests/confidentialite-page.test.js (non suivi), vercel.json, tests/pages-non-delegables.test.js
>
> Tests lancés : confidentialite-page 7/7, pages-non-delegables 39/39, et six tests qui parcourent toutes les pages (masquage-hidden, i18n-version, imports-modules, menu-accessible, nav-i18n-cles, pwa-nav) : 101/101. Je n'ai rien modifié.
>
> ## Exactitude de la page
>
> **1. Bloquant — pages/confidentialite.html:164 et :171 : « Elles sont supprimées quand vous supprimez votre compte » est faux.**
> - `delete-account/index.ts` ne purge que `ORPHAN_TABLES = ['messages']`, puis compte sur les suppressions en cascade (« les FK ON DELETE CASCADE purgent le reste »).
> - Cette liste date du 11 juillet (commit `373e30a1c`). Environ 150 migrations sont arrivées depuis, et plusieurs tables n'ont aucune clé étrangère :
>   - `factures_voyageur` (2026-11-10) : `user_id uuid not null,` sans `references`, avec `dest_nom`, `dest_adresse_ligne1`, `dest_tva` et `dest_siren`.
>   - `gift_card_offers` (2026-11-30) : `user_id uuid not null,` sans clé étrangère. `gift_cards` pointe vers elle en `on delete restrict`. Les données de l'acheteur restent donc.
>   - `ia_appels` : `user_id uuid,` sans clé étrangère.
> - Les fichiers stockés (photos des logements, factures scannées dans `lib/charges.js`) ne sont jamais supprimés par la fonction.
> - Rien n'est retiré chez Channex, Stripe ni Brevo.
>
> **2. Bloquant — :166 « Les pièces comptables sont conservées pendant la durée imposée par la loi ».** Aucun code ne gère cette durée de conservation, et le code fait l'inverse sur les factures de charges : `charges.user_id … references auth.users (id) on delete cascade` (2026-11-09-compte-de-charges.sql:34-35). Les factures fournisseurs partent avec le compte. Les factures voyageur, elles, restent seulement parce qu'il manque une clé étrangère (constat 1).
>
> **3. Bloquant — :173 « Prestataire de ménage : demandez à votre hôte de vous retirer de son équipe », sous le titre « Supprimer … vos données ».** Retirer une prestataire la désactive, sans rien effacer : `api/membres.js:509` `update({ active: actif })`. Le seul `profiles.delete()` (l.320/328) sert à annuler une création ratée. Le nom, le téléphone et l'e-mail restent.
>
> **4. Bloquant — :183 « Les clés d'accès aux prestataires … ne sont jamais envoyées à votre navigateur » est faux.**
> - `components/sidebar.js:407-408` lit les clés dans le navigateur : `.from('api_keys').select('api_key, seam_api_key, seam_enabled, brevo_api_key, brevo_enabled')`. Ce composant est chargé par 18 pages.
> - `pages/connexions.html:351` lit aussi `seam_api_key`.
> - Ce sont les clés Beds24, Seam et Brevo de l'hôte, lues par lui seul (règle d'accès `auth.uid()`), mais la phrase est fausse. Il faut la reformuler, ou corriger ce code dans un autre lot (il ne lit les clés que pour savoir si elles existent).
>
> **5. Mineur — :182 « le cloisonnement est appliqué par la base de données elle-même ».** C'est vrai pour les accès directs depuis le navigateur. En revanche, 66 fichiers `api/` lisent avec la clé `service_role`, qui passe outre ce filtrage : là, ce sont les gardes du serveur (`requirePermission`) qui cloisonnent. Écrire « par la base de données et par un contrôle à chaque accès serveur ».
>
> **6. Mineur — :112 « cautions ».** Aucune caution n'est encaissée par Stripe dans le code. `caution` n'existe que comme module d'abonnement (`api/stripe.js:40`) et comme description commerciale (`pages/abonnement.html:185`). Pour le reste, « aucun numéro de carte » est juste côté code : les trois paiements passent par `checkout.sessions.create`. À vérifier quand même : `bookings_snapshot.raw` garde la réponse brute du gestionnaire de canaux (`lib/bookings-snapshot.js:447` `const rawEntrant = … booking`). Si Channex ou Beds24 y joignent des informations de carte, même masquées, elles sont stockées. Je n'ai pas pu le vérifier dans cet arbre.
>
> **7. Mineur — :148, rôles d'Anthropic incomplets.** Le journal des appels compte aussi `avis_redaction`, `avis_traduction`, `extraction_kb`, `detection_messages` et `assistant` (api/grok.js). La page ne cite que les réponses, le classement des avis et la lecture des factures. Même manque à :133 (finalités).
>
> **8. Mineur — :154, Microsoft manque.** `lib/push/abonnements.js:28` accepte `'.notify.windows.com'` (Edge). La page ne cite que Google, Mozilla et Apple.
>
> **9. Mineur — :155, mauvais domaine et mauvais rôle.** L'hôte appelé est `api-adresse.data.gouv.fr` et non « api.gouv.fr ». Il sert à géolocaliser l'adresse du logement (`lib/marche/profil-bien.js:62`, `geocoder`) pour le marché, pas à compléter des adresses. Et `data.education.gouv.fr` n'est appelé que par `scripts/importer-vacances-scolaires.js`, jamais pendant le service.
>
> **10. Mineur — :153, OpenRouter.** L'outil est bien réservé au fondateur (`api/labo-ia.js:72`), mais il envoie à OpenRouter les `messages` et `bookings_snapshot` de ses logements, donc des données de voyageurs. Il faut le dire.
>
> **11. Mineur — :127 « n'accède ni … à vos photos ».** Cela contredit :87 (photos) et :107 (« factures … que vous photographiez »). Il y a des champs fichier dans `pages/charges.html` et `shared/logement-fiche.js`. Écrire plutôt « seulement les photos ou fichiers que vous choisissez d'envoyer ». La phrase « seulement l'autorisation d'afficher des notifications » est invérifiable : il n'y a aucun projet Android dans l'arbre.
>
> **12. Mineur — :152, AirROI.** C'est la position et les caractéristiques du logement de l'hôte qui partent (`lib/airroi/client.js:403-404` : latitude, longitude, chambres, salles de bain, voyageurs), pas celles des « logements comparés ».
>
> **13. Mineur — données oubliées.**
> - :92 : les réservations directes sont saisies par le voyageur lui-même (`pages/book.html`).
> - :80 : les entités juridiques, et les contacts prévenus (`notifications_contacts` : e-mail et téléphone de tiers).
> - :88 : la base de connaissance (Wi-Fi, consignes).
> - :122 : les journaux Vercel contiennent l'adresse IP.
>
> **14. Mineur — :9 et :60, références introuvables.** La spec citée `docs/specs/spec-pwa-lot5-play-store.md` n'existe pas dans l'arbre, et rien d'autre ne mentionne `com.hotesmart.app` : l'identifiant n'est rattaché à aucune configuration.
>
> Vérifiés et exacts :
> - mot de passe jamais en clair (Supabase Auth) ;
> - `ia_appels` sans contenu (`lib/ia/journal.js:81-101` : compteurs, modèle, coût et un extrait d'erreur) ;
> - régions Paris (`vercel.json` `cdg1` ; Supabase eu-west-3 selon docs/kb/performance.md) ;
> - abonnements aux notifications supprimés à la déconnexion (`shared/supabase.js` puis `oublierAppareil`, et au pire au premier envoi refusé en 404/410) ;
> - abonnements des prestataires supprimés au nouveau lien (déclencheur `purger_push_prestataire` sur `pwa_token`, `active` et `access_mode`) ;
> - aucun outil de mesure d'audience ;
> - aucun prestataire serveur manquant parmi les hôtes écrits en clair dans `api/` et `lib/`.
>
> ## Le test
>
> **15. Bloquant — tests/confidentialite-page.test.js:101-106, et l'annonce faite en :10-13 et dans la page en :21-24.** `SDK_SERVEUR` est une liste de bibliothèques connues. Il ne rejette jamais une bibliothèque inconnue : un `require('openai')` ou `require('twilio')` passe vert. Je l'ai vérifié en essayant la regex sur un cas fabriqué. Correctif : classer chaque dépendance de `package.json` et faire échouer le test sur toute dépendance non classée.
>
> **16. Mineur — :123, ce que la regex laisse passer.** Elle rate une adresse construite à l'exécution (`` `https://${x}.api.com` ``), une concaténation (`"https://"+HOTE`), une URL lue dans `process.env.*` (hors `CHANNEL_BASE_URL`) et une adresse en majuscules (`[a-z]{2,}`). À l'inverse, elle fait échouer le test sur un simple lien de documentation en commentaire (essai : `developer.mozilla.org` est capturé). Le message d'erreur dit alors d'ajouter ce site à la page, ce qui serait faux. C'est d'ailleurs ce mécanisme qui fait compter `data.education.gouv.fr` à cause d'un lien affiché (`api/yield-evenements.js:269`).
>
> **17. Mineur — :118 et :134, ce qui est scanné.** Seuls les `.js` de `api/` et `lib/` sont lus ; `supabase/functions` (`.ts`) ne l'est pas. Et Supabase n'est détecté que grâce à des commentaires de `lib/empreinte-base.js` (l.80-89) : il faudrait plutôt détecter `require('@supabase/supabase-js')`.
>
> **18. Mineur — :139-151, côté navigateur.**
> - Dossiers non lus : `components/` (code chargé par le navigateur), `core/`, `public/`, `index.html`, et aucun `.css`.
> - Formes non détectées (vérifié sur des exemples) : `&lt;img src&gt;`, `&lt;iframe src&gt;`, `fetch('https://…')`, `@import` et `url(https://…)` en CSS, `L.tileLayer(` vers un autre serveur de cartes, `src="//…"`, `s.src = "https://…"`.
> - `attendus.size &gt; 0` ne garantit presque rien.
>
> **19. Mineur — :66-68.** Ces contrôles ne voient ni `href="//fonts…"` ni `@import "https://…"` sans `url()`. Le test des services de notification (:104) ne vérifie qu'une étiquette générique : il ne voit pas Microsoft (constat 8).
>
> ## Autres points
>
> **20. Mineur — aucune page ne renvoie vers /confidentialite**, ni la page Compte ni l'écran de connexion. La règle Google Play sur les données utilisateur demande, à ma connaissance, un lien vers la politique dans l'application elle-même, en plus de celui donné dans la Play Console. C'est à prévoir dans ce lot ou dans le suivant.
>
> **21. Sans suite.** La réécriture dans vercel.json est correcte : destination sans `.html` et aucune règle générique ne passe avant. La ligne ajoutée au recensement est juste. Les contrastes passent (encre secondaire 7,9:1, lien 6,3:1, mentions « à compléter » 6,2:1). `lang="fr"`, la hiérarchie des titres et les `th` du tableau sont en place ; un `scope="col"` serait un plus, sans obligation. Les polices `/public/polices` sont référencées comme dans `pages/bon.html`.

Contrôle de l’arbre : les quatre fichiers cités comme lieux de défaut sont exactement ceux du diff (les autres fichiers sont cités comme preuves).

## 3. Ce que chaque constat est devenu (2 décembre 2026)

Aucun constat de sécurité au sens de la règle (fuite entre comptes, garde,
authentification) : ce sont des écarts entre la page et le code. Corrigés
sans nouvelle review.

| constat | suite |
|---|---|
| 1 suppression incomplète | **Tranché par Thierry le 2 décembre 2026 : option 2**, publier en disant ce qui reste plutôt que corriger avant. La rubrique 6 liste ce que la suppression laisse et renvoie à une demande écrite. **Dette 171.** Le test exige la phrase, et rougit si `ORPHAN_TABLES` change dans la fonction de suppression : la page se met à jour dans le lot qui solde la dette. |
| 2 pièces comptables | **Tranché par Thierry le 3 décembre 2026 : option 1.** L'hôte conserve lui-même ses pièces comptables : la rubrique 6 lui dit de les télécharger exercice par exercice (« Télécharger l'exercice », page Charges) avant de supprimer son compte, et que leur enregistrement part avec lui. Option écartée : garder les factures pendant la durée légale après la suppression. Le test rougit si le libellé du bouton change, si l'export disparaît, ou si une migration rompt le lien en cascade entre `charges` et le compte. |
| 3 prestataire retirée | Corrigé : la page dit que le retrait coupe l'accès sans effacer, et renvoie à une demande écrite. |
| 4 clés lues par le navigateur | Corrigé dans la page : les clés de HôteSmart restent sur le serveur, celles que l'hôte saisit lui-même ne sont lisibles que par lui. Le code (`components/sidebar.js`, `pages/connexions.html`) n'est pas touché : hors périmètre de ce lot. |
| 5 cloisonnement | Corrigé : base de données ET contrôle à chaque accès serveur. |
| 6 cautions | Retiré. `bookings_snapshot.raw` non vérifié ici : la phrase sur les cartes est restreinte aux paiements faits PAR HôteSmart. |
| 7 usages d'Anthropic | Complété (finalités et tableau). |
| 8 Microsoft | Ajouté ; le test lit la liste de `lib/push/abonnements.js` et exige chaque société. |
| 9 Base Adresse Nationale | Corrigé : bon domaine, bon rôle (localisation pour le marché). `data.education.gouv.fr` sort du tableau : lien affiché, import par script hors service. |
| 10 OpenRouter | Complété : peut transmettre les messages et réservations des logements de l'éditeur. |
| 11 photos | Corrigé : seuls les fichiers que l'utilisateur choisit d'envoyer. Les permissions Android se vérifieront au build (spec §7). |
| 12 AirROI | Corrigé : la position et les caractéristiques du logement de l'hôte. |
| 13 données oubliées | Ajoutées : réservation directe saisie par le voyageur, entités juridiques, contacts prévenus, base de connaissance, adresse IP chez l'hébergeur. |
| 14 spec hors de l'arbre | Le commentaire de tête nomme la branche de la spec (PR 37). `com.hotesmart.app` sera rattaché par le build de l'application (spec Q5). |
| 15 dépendances non rejetées | Corrigé : chaque dépendance de `package.json` est classée (prestataire nommé, ou bibliothèque locale avec sa raison) ; une dépendance non classée rougit. |
| 16 limites de la regex | Hôtes en majuscules lus ; `LIENS_AFFICHES` pour un lien montré, `IMPORTS_DE_CODE` pour `esm.sh`. **Limite assumée et écrite en tête du test** : une adresse construite à l'exécution n'est pas vue. |
| 17 périmètre serveur | `supabase/functions` (`.ts`) balayé ; Supabase détecté par `@supabase/supabase-js`. |
| 18 périmètre navigateur | `components/`, `core/`, `public/`, `index.html` et les `.css` balayés ; formes ajoutées : `img`/`iframe`/`source`/`video`/`audio`/`embed`, `fetch`, `@import`, `url()`, `.src =`, `tileLayer`, et le `//hôte` sans protocole. Les quatre chargements connus doivent être vus. |
| 19 page elle-même | `//hôte`, `@import`, `url()` et les médias refusés dans la page ; Microsoft vérifié (constat 8). |
| 20 lien dans l'application | **Question produit à Thierry** (touche `pages/`, donc son accord). |
| 21 | `scope="col"` ajouté aux en-têtes du tableau. |

Contre-épreuves du test renforcé, chaque fichier restauré après : une
dépendance `twilio` ajoutée → rouge ; Microsoft retiré de la page → rouge ;
un `fetch` vers un hôte inconnu dans `components/sidebar.js` → rouge ; un
`@import` externe dans `shared/ui.css` → rouge.

## 4. Le lien dans l'application (constat 20) — vérifié dans la doc Google

**Vérifié le 4 décembre 2026, à la demande de Thierry, avant d'avancer.** La
règle « User Data » de Google Play (support.google.com, article 10144311)
exige de TOUTES les applications un lien vers la politique dans le champ de la
Play Console ET un lien ou le texte de la politique dans l'application
elle-même ; l'aide de la Play Console (article 9815348) le répète, « même si
l'application n'accède à aucune donnée personnelle ». Ne pas mettre de lien
n'était donc pas une option.

**Décision de Thierry (4 décembre 2026) : un lien discret** « Politique de
confidentialité » :
- en bas de l'écran de connexion (`pages/login.html`), HORS des deux
  formulaires, donc visible sur l'onglet Connexion comme sur Inscription ;
- sur la page Compte (`pages/compte.html`), dans le bloc « Supprimer mon
  compte ».

Le test charge chaque page dans jsdom (scripts non exécutés, feuilles locales
injectées) et exige : un seul lien, son libellé, qu'il ne soit masqué ni par
lui-même ni par AUCUN ancêtre (`hidden` ou `display: none` calculé), et qu'il
ne vive dans aucune zone que l'interface masque selon l'onglet ou l'état
(`#form-login`, `#form-register` ; `#del-step1`, `#del-step2`). Première
version trop faible, relevée par la review ci-dessous ; contre-épreuves de la
version corrigée, toutes rouges : lien dans `#form-register` ; `hidden` ou
`display:none` en ligne sur le bloc du lien (Compte) ; lien dans `#del-step2` ;
`display: none` dans la feuille (connexion) ; `<div hidden>` autour du bloc
(connexion) ; lien retiré (Compte).

**Case performance : sans objet.** Un lien statique, aucune requête, aucun
fichier chargé en plus.

⚠ **La même page Google pèse sur la dette 171.** La règle de suppression de
compte exige qu'une suppression demandée efface les données liées au compte ;
seules peuvent rester celles gardées pour une raison légitime (sécurité,
fraude, obligation réglementaire), et il faut le dire. Les offres de cartes
cadeaux encore valables peuvent relever de cette exception ; le journal des
appels d'IA, les photos et les factures envoyées, non. **Recommandation faite
à Thierry : solder la dette 171 avant la publication de l'application.**

⚠ **Et la page Compte dit déjà plus que le code** : « Toutes vos données
(réservations, messages, configurations, ménages) seront supprimées » — vrai
pour ces quatre familles, faux pour ce que liste la dette 171. Non modifié dans
ce lot (l'accord de Thierry portait sur le lien) : question posée.

### Trace de la review du lien (4 décembre 2026)

Sous-agent, arbre `/home/claude/hs-conf`, branche `pwa-lot-5-confidentialite`,
diff non commité sur `f586708e54ec4b7cd3c6552b8612a2362c008905`. Les quatre
fichiers qu'elle cite sont ceux du diff. Copiée telle quelle :

> Le lien lui-même est correct sur les deux pages. Ce sont les tests qui sont trop faibles : ils peuvent passer au vert alors que le lien est masqué ou mal placé, et la KB les décrit comme plus solides qu'ils ne le sont. Aucun constat bloquant.
>
> **Arbre lu :** `/home/claude/hs-conf`, branche `pwa-lot-5-confidentialite`, tête `f586708e54ec4b7cd3c6552b8612a2362c008905`, diff non commité. Rien n'a été modifié dans l'arbre (`git status` identique avant et après).
>
> **Compte des tests** — 67 tests, 67 verts, 0 rouge.
>
> **1. Mineur — tests/confidentialite-page.test.js:139-140 — le test de placement passe si le lien est dans le formulaire d'inscription.** Le test vérifie seulement que `<div class="login-legal">` apparaît après `reg-error` dans le texte du fichier. Il ne vérifie pas que le lien est sorti de `#form-register`. Contre-épreuve sur une copie dans /tmp : lien placé entre `reg-error` et le `</div>` de fermeture de `#form-register`. Le lien n'est alors plus visible sur l'onglet Connexion, et le test reste vert. Correctif suggéré : vérifier l'élément parent du lien (`.login-box` direct, ou aucun ancêtre `#form-login` / `#form-register`) avec jsdom.
>
> **2. Mineur — tests/confidentialite-page.test.js:134 — le contrôle « lien masqué » ne regarde que la balise `<a>`.** Masquer un élément qui contient le lien n'est pas détecté. Contre-épreuves, toutes vertes : compte, `<div class="compte-legal" hidden>` ; compte, `style="display:none"` sur ce même div ; compte, lien déplacé dans `#del-step2` (masqué au chargement) ; login, `.login-legal { display: none; }` dans la feuille de style ; login, `<div hidden>` placé autour de `.login-legal`. Sur login, `hidden` ou `style` posés sur `.login-legal` lui-même font bien rougir le test, mais par hasard : la recherche du texte exact ne trouve plus rien. Ce n'est pas le contrôle de masquage qui agit.
>
> **3. Mineur — docs/kb/confidentialite.md:157 — la KB affirme plus que ce que le test vérifie.** « Le test vérifie … l'absence de masquage, et la place du lien » est faux au sens fort, d'après les constats 1 et 2. Les deux contre-épreuves citées dans la KB sont exactes. Il manque le cas symétrique, lien dans le formulaire d'inscription, qui reste vert.
>
> **Vérifié et juste.** Dans jsdom, la chaîne des parents est login : `a < div.login-legal < div.login-box` ; compte : `a < div.compte-legal < div.compte-card < div.compte-wrap`. Le code des onglets ne bascule que `#form-login` et `#form-register`. Sur compte.html, `del-step1` et `del-step2` sont des voisins du lien, pas des parents. Balises `<div>` équilibrées. Contraste `--text2` sur blanc ≈ 5,3:1. `href="/confidentialite"` absolu, marche depuis `/pages/login.html` comme depuis `/login` ; le service worker laisse passer la navigation au réseau. Le nouveau test rougit contre le code d'avant. Le reste du §4 est exact.
>
> **Hors du diff (existait déjà).** Dans pages/login.html, `?mode=signup` appelle `onglet.click()` avant que les écouteurs des onglets soient posés. Ce clic ne fait donc rien et l'onglet Inscription ne s'ouvre pas. À signaler à la session qui tient le parcours d'invitation.

**Suite donnée.** Constats 1 et 2 : test réécrit sur jsdom (ancêtres et zones
masquables), les cinq contre-épreuves de la review rougissent désormais. Constat
3 : le §4 dit ce que le test vérifie vraiment. Aucun constat de sécurité : pas
de nouvelle review. Le défaut hors du diff (`?mode=signup` sans effet) est
signalé au chef de file.

## 5. L'éditeur (6 décembre 2026)

**Décision de Thierry : l'entreprise individuelle de Thierry**, « on modifiera
après » — donc provisoire, à revoir si une société édite HôteSmart. La page
dit : « Thierry Nzaramba, entrepreneur individuel (EI), SIREN 530 957 786 ».
La mention « entrepreneur individuel » accompagne le nom sur les documents
d'une entreprise individuelle. Le test exige la forme et vérifie la clé de
contrôle du SIREN (contre-épreuves : un chiffre changé → rouge ; la forme
retirée → rouge). Restent « À COMPLÉTER » : date de mise en ligne, adresse
(domiciliation à souscrire, spec Q7), e-mail de contact, garanties des
transferts hors UE.

## 6. L'adresse de contact (6 décembre 2026)

**Décision de Thierry : contact@hotesmart.fr, renvoyée vers sa boîte Gmail.**
Écrite aux trois endroits de la page (contact pour les données, suppression
sans accès au compte, exercice des droits), en lien `mailto:`. Le test exige
la même adresse partout et refuse toute adresse sur `reply.hotesmart.fr` : ce
sous-domaine est lu par `/api/inbound-email` (réponses des voyageurs), une
demande d'effacement y serait perdue. Contre-épreuve : une adresse
`@reply.hotesmart.fr` → rouge.

⚠ **Le test ne peut pas vérifier que l'adresse REÇOIT.** Le renvoi se crée
chez le bureau d'enregistrement de hotesmart.fr, à la main ; tant qu'il
n'existe pas, la page promet une adresse morte. **Condition de mise en ligne :
envoyer un e-mail à contact@hotesmart.fr et le voir arriver dans le Gmail.**

**Renvoi créé et éprouvé le 6 décembre 2026.** Chez IONOS (pack E-mail Basic
de hotesmart, contrat 92857811), redirection contact@hotesmart.fr →
la boîte Gmail de Thierry, créée sur son « oui » ; redirections illimitées
dans ce pack, aucun achat. Les e-mails renvoyés ne passent pas par le filtre
anti-spam d'IONOS. Test de Thierry à 23:03 : un e-mail envoyé depuis une autre
adresse est **reçu** dans le Gmail. La condition de mise en ligne de ce
paragraphe est remplie.

## 7. Les transferts hors de l'Union européenne (vérifiés le 6 décembre 2026)

Go de Thierry pour chercher, prestataire par prestataire, où vont les données
et sur quelle garantie. Sources lues le 6 décembre 2026 :

| prestataire | où | garantie | source |
|---|---|---|---|
| Brevo | France, serveurs dans l'UE (Google Cloud) | aucun transfert | help.brevo.com, « Data storage location » |
| Beds24 | Beds24 GmbH, Berlin | aucun transfert | beds24.com/dataprocessingagreement.html |
| Base Adresse Nationale | service public français | aucun transfert | — |
| Supabase | base à Paris (eu-west-3) ; assistance et sous-traitants aux États-Unis et à Singapour | clauses contractuelles types (SCC) incorporées au DPA | supabase.com, « Data Residency and Transfers FAQ » (6 octobre 2026) |
| Vercel | fonctions à Paris (cdg1) ; Vercel Inc. aux États-Unis | certifiée au cadre UE–États-Unis (DPF) + SCC | vercel.com/kb/guide/is-vercel-certified-under-dpf |
| Stripe | États-Unis | DPF en premier, puis SCC (ordre de précédence du Data Transfers Addendum) | stripe.com/legal/dta, stripe.com/legal/dpa/faqs |
| Anthropic | États-Unis (contrat avec Anthropic Ireland pour un client de l'EEE) | SCC incorporées au DPA, accepté avec les conditions commerciales | anthropic.com/legal/data-processing-addendum, support.claude.com 7996862 |
| Channex | Channex.io LTD, Royaume-Uni | décision d'adéquation de la Commission, renouvelée en décembre 2025 jusqu'en 2031 | channex.io/policy ; cnil.fr (23 décembre 2025) |
| **Seam** | Seam Labs, Inc., États-Unis | **non trouvée** : aucun DPA public ni mécanisme de transfert dans sa politique | seam.co/legal |
| **AirROI** | AirROI LLC | **non trouvée** : conditions d'utilisation seulement | airroi.com/tos |
| **OpenRouter** | OpenRouter, Inc., États-Unis | **incertaine** : un DPA avec SCC existe, mais son aide indique qu'il se signe séparément (offre entreprise) | openrouter.ai/data-processing-agreement ; aide OpenRouter |

La page dit ce qui est vérifié, et garde une seule marque « À COMPLÉTER » pour
les trois dernières lignes. Les services contactés directement par le
navigateur (notifications, Google Fonts, jsDelivr, cdnjs, OpenStreetMap) sont
couverts par une phrase : ils reçoivent l'adresse IP et appliquent leur propre
politique. Le test exige que chaque prestataire serveur du tableau soit rangé
dans la liste des transferts (contre-épreuve : Stripe retiré → rouge).

⚠ **Vérifié sur pièces publiques, pas sur les comptes de Thierry** : que le
DPA de chaque prestataire s'applique bien à SON compte (offre gratuite ou
payante, date d'acceptation) n'a pas été vérifié ici.
