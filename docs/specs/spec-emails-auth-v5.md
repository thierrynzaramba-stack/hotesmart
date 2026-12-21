# Spec — E-mails d'authentification en V5

Lot `emails-auth-v5`, fil PWA. Modèles : `docs/emails/auth/`, source
`lib/emails-auth.js`, générateur `scripts/generer-emails-auth.js`, test
`tests/emails-auth-v5.test.js`.

## 1. Décision de Thierry (20-21 décembre 2026)

Après la recette de l'inscription V5, trois remarques lui ont été remontées :
le modèle de staging est celui de base (anglais, sans mise en page), celui de
la production garde l'ancienne couleur de marque, et l'expéditeur est une
adresse @gmail.com. Sa décision : **« email v5 tu les fais cette nuit en
autonomie »**. Lecture retenue : refaire en V5 les modèles d'authentification
de Supabase, les poser sur staging pour la recette, **rien en production sans
son go** ; pour l'expéditeur, une proposition seulement (§6).

## 2. Inventaire — la production au 21 décembre 2026 (lecture seule)

| Modèle | Avant | Lien |
|---|---|---|
| Confirm sign up | français, mis en page, ancienne couleur ; « Confirmez votre inscription à HôteSmart » | `{{ .ConfirmationURL }}` |
| Reset password | français, mis en page ; « Réinitialisation de votre mot de passe HôteSmart » | `{{ .ConfirmationURL }}` |
| Change email address | français, mis en page ; « Confirmez votre nouvelle adresse email HôteSmart » | `{{ .ConfirmationURL }}` |
| Magic link or OTP | français, mis en page ; « Votre lien de connexion HôteSmart » | `{{ .ConfirmationURL }}` |
| Invite user | **modèle de base, anglais** ; « You have been invited » | `{{ .ConfirmationURL }}` |
| Reauthentication | **modèle de base, anglais** ; « Confirm Reauthentication » | `{{ .Token }}` (code) |

Staging : les six sont les modèles de base de Supabase.

Sort de chaque élément :
- **mécanique des liens : conservée** (`{{ .ConfirmationURL }}` partout,
  `{{ .Token }}` pour la réauthentification). L'appli consomme le fragment
  `#access_token=…` (`index.html`, `pages/reset-password.html`) et n'emploie
  ni `token_hash` ni `verifyOtp` ; en changer est un autre lot ;
- **sujets : conservés**, sauf « adresse email » → « adresse e-mail », et les
  deux modèles anglais traduits ;
- **lien de secours** (« Si le bouton ne fonctionne pas… ») : conservé, il
  existait dans le modèle de production ;
- **mise en page : refaite en V5** (fond `--surface-2`, carte `--surface`,
  bordure `--border`, texte `--ink`, bouton à bord `--ink` comme
  `.btn--primary`), logo V5 en PNG ;
- **textes : réécrits**, sans rien promettre que Supabase ne garantisse (pas de
  durée de validité, qui est un réglage du projet).

Le changement d'adresse part **aux deux adresses** (changement sécurisé,
réglage par défaut de Supabase) et ne s'applique qu'après **les deux**
confirmations : son texte le dit, et vaut pour les deux destinataires. Il ne
nomme que la nouvelle adresse : l'ancienne n'a rien à faire dans un e-mail
envoyé à une adresse pas encore vérifiée (review §9, constats 2 et 6).

L'e-mail d'inscription ne dit plus « ensuite, connectez-vous » : le clic sur le
lien ouvre déjà la session (`index.html` → `/pages/aujourdhui`, constaté en
recette le 20 décembre 2026 : validation et connexion à la même minute).

## 3. Hors du lot

- les notifications de sécurité de Supabase (« Password changed »,
  « Email address changed »…) : non touchées ;
- la mécanique des liens (§2) ;
- l'expéditeur (§6).

## 4. Case performance

Sans objet : aucun écran de l'appli ne change, aucune requête n'est ajoutée.
Le seul fichier servi par le site est le logo, déjà en ligne
(`/shared/pwa/icone-192.png`, 192 px, PNG).

## 5. Mobile

E-mail fluide, carte de 480 px au plus. Aperçus rendus à 720 et 375 px de
large pour les six modèles (Chrome sans tête, variables remplacées par des
valeurs d'exemple).

Outlook (bureau, Windows) : police sur chaque cellule, Segoe UI en tête (sinon
Times New Roman), marge du bouton sur sa cellule, texte d'aperçu masqué par
`mso-hide:all`. La largeur maximale de 480 px y reste ignorée (carte pleine
largeur) : les commentaires conditionnels `<!--[if mso]>` qui la régleraient
sont retirés par le gabarit Go de Supabase (review §9, constat 5).

## 6. Expéditeur — « HôteSmart <noreply@hotesmart.fr> » depuis le 21 décembre 2026

En production, Supabase envoie par le SMTP de Brevo avec l'expéditeur
`thierrynzaramba@gmail.com`. Une adresse @gmail.com envoyée par un autre
serveur que Gmail échoue aux contrôles d'authentification du domaine
(DMARC de gmail.com) : risque de courriers indésirables, ou de refus.

L'appli envoie déjà ses propres e-mails par Brevo sous
« HôteSmart <alertes@hotesmart.fr> » (`lib/platform-notify.js`) : le domaine
hotesmart.fr est donc utilisable chez Brevo. **Proposition** : dans Supabase
(production), Authentication → Emails → SMTP Settings → *Sender email
address*, remplacer l'adresse @gmail.com par une adresse @hotesmart.fr —
`alertes@hotesmart.fr` (déjà éprouvée) ou `contact@hotesmart.fr` (les
réponses arriveraient à Thierry). Décision et geste : Thierry. À vérifier
avant : l'authentification du domaine dans Brevo est toujours active (elle a
déjà disparu une fois, `docs/specs/spec-canal-email-resa-directe.md`).

**Décision de Thierry (21 décembre 2026, 13:53) : une adresse qui ne reçoit
pas, `noreply@hotesmart.fr`**, nom « HôteSmart ». Ce qui l'a déclenchée : sur
staging, l'expéditeur s'affichait « Supabase Auth », et en production
l'adresse @gmail.com était réécrite par Brevo en
`thierrynzaramba@10994344.brevosend.com` (Brevo n'envoie pas au nom d'un
domaine gratuit) — les deux prêtaient à confusion.

Vérifié dans Brevo avant le changement, en lecture seule : domaine
`hotesmart.fr` « Authentifié » (et `reply.hotesmart.fr`) ; la liste des
expéditeurs ne porte que des adresses @gmail.com, mais `alertes@hotesmart.fr`
est livré sous sa propre adresse — le domaine authentifié suffit. Posé le même
jour en production (Authentication → Emails → SMTP Settings → *Sender email
address*) ; hôte, port, identifiant et mot de passe SMTP inchangés. Preuve :
l'e-mail d'essai du journal (§7) arrive sous « HôteSmart
<noreply@hotesmart.fr> », sans réécriture.

Staging garde le service d'envoi intégré de Supabase : il affiche « Supabase
Auth » et ce nom ne se règle pas. Aucun hôte ne voit staging.

## 7. Pose

Déroulé, projet par projet :
1. **Sauvegarder l'existant** : pour chacun des six modèles, copier le sujet
   et la source actuels dans `docs/emails/auth/avant/<projet>/` (commit sur la
   branche). Sans cette copie, un collage raté n'a rien à quoi revenir — le
   bouton « Reset template » de Supabase rend le modèle de BASE, pas le
   modèle français de la production (review §9, constat 8).
2. Coller sujet et source (README, « Coller un modèle »), enregistrer, vérifier
   l'aperçu.
3. Envoyer un vrai e-mail de chaque flux qui en a un dans l'appli
   (inscription, mot de passe oublié, changement d'adresse) et l'ouvrir dans
   Gmail.

### Journal de pose

| Date | Projet | Ce qui a été fait | Par |
|---|---|---|---|
| 21 décembre 2026, 00:50 | staging | **rien** : le navigateur de Thierry, seul accès au tableau de bord de Supabase, ne répondait plus | — |
| 21 décembre 2026, 12:20-12:40 | staging | **les six modèles posés** (sujet et source), depuis `2e6f0d93`. Avant : les six modèles de BASE de Supabase (anglais, 124 à 270 caractères), que « Reset template » restitue — d'où l'absence de copie dans `avant/`. Vérifié pour chacun après rechargement de la page : sujet identique, et source identique à `docs/emails/auth/<modèle>.html` en longueur et en empreinte (djb2 sur les points de code) | fil PWA, dans le Chrome de Thierry |
| 21 décembre 2026, 14:30-15:10 (UTC) | production | **Sauvegarde** des quatre modèles français dans `docs/emails/auth/avant/prod/` (sujets et empreintes dans son README) ; Invite user et Reauthentication étaient les modèles de base de Supabase, sans copie. **Pose des six modèles** depuis `main` `5da0fb50a4fb75d793ea9bdac84154e830b9fe62`, vérifiée après rechargement de chaque page (sujet, longueur et empreinte identiques à `docs/emails/auth/<modèle>.html`). **Expéditeur** passé à « HôteSmart <noreply@hotesmart.fr> » (§6), relu après rechargement. **E-mail d'essai** : « mot de passe oublié » pour `thierrynzaramba+essai1@gmail.com`, reçu à 15:10:05Z, boîte de réception (Principale), expéditeur « HôteSmart <noreply@hotesmart.fr> » sans réécriture, rendu V5 correct dans Gmail ; lien non cliqué | fil PWA, dans le Chrome de Thierry, sur son accord (16:03, heure de Paris) et en sa présence |

⚠ **Constaté à la première pose** : collée dans l'éditeur de Supabase, l'espace
insécable U+00A0 devenait une espace ordinaire — même longueur, aucun message.
Les modèles écrivent donc l'entité `&nbsp;` (commit `2e6f0d93`), et le test
refuse le caractère. La vérification par empreinte, et non par longueur, est ce
qui l'a montré : à refaire à chaque pose.

⚠ **Constaté à l'e-mail d'essai de production** : le suivi des clics de Brevo
réécrit les liens (bouton et lien de secours) et l'adresse du logo vers son
domaine de suivi (`*.sendibt3.com`) ; le TEXTE du lien de secours reste
l'adresse Supabase. Ce n'est pas né de ce lot : la production passait déjà
par Brevo. Thierry veut couper ce suivi pour ces e-mails (21 décembre 2026),
mais le compte Brevo n'offre aucun réglage pour le faire — la page « Suivi »
des e-mails transactionnels ne propose que l'anonymisation, et le forum de
Brevo renvoie au support, au cas par cas. **Suite à décider par Thierry** :
demande au support Brevo, autre service d'envoi pour ces e-mails, ou statu quo.

## 8. Guide et repères : sans objet

Aucun écran de l'appli ne change : ce sont des e-mails, envoyés par Supabase.

## 9. Review du 21 décembre 2026 (sous-agent, texte intégral)

Plage relue : `7a593f201b40b18ac0edcd30076a493589661421..4aceef7a020b50c188491fb91af55ac276c6cdbb`,
arbre `/home/claude/hs-emails`, branche `emails-auth-v5`. Aucun constat de
sécurité : les correctifs passent sans nouvelle review. Texte rendu par la
review, sans retouche :

> Arbre lu : `/home/claude/hs-emails`, branche `emails-auth-v5`, HEAD `4aceef7a020b50c188491fb91af55ac276c6cdbb`. Plage relue : `7a593f201b40b18ac0edcd30076a493589661421..4aceef7a020b50c188491fb91af55ac276c6cdbb`. Elle contient exactement les 11 fichiers annoncés. Je n'ai rien modifié dans l'arbre : `git status` ne montre que `node_modules`, non suivi.
>
> **Ce que j'ai mesuré**
> - **Suite complète sur la tête :** 11 823 tests, **1 rouge**. C'est le constat 1.
> - **Rendu réel des six modèles :** je les ai passés dans le vrai `html/template` de Go (Go installé localement, petit programme dans `/tmp`, supprimé ensuite), avec des valeurs volontairement malveillantes.
>   - Les six s'analysent et se remplissent sans erreur.
>   - Les adresses des liens ressortent intactes.
>   - Une adresse e-mail contenant `"><img onerror…>` ressort neutralisée.
>   - Une adresse `javascript:` est remplacée par `#ZgotmplZ`, donc rendue inoffensive.
>   - Les commentaires HTML sont retirés du rendu.
>
> ## Constats
>
> **1. DÉFAUT — bloque la remise, la suite n'est plus à zéro.** `lib/emails-auth.js:36` et `:223`.
> - **Problème :** `tests/adresse-publique.test.js`, test « LE TEST QUI COMPTE : plus aucune adresse du site recopiée dans le code serveur », rougit. Il refuse toute ligne non commentée de `lib/` qui contient `hotesmart.com` en dehors de `lib/adresse-publique.js`. Les deux lignes en cause sont `LOGO_URL` et le lien du pied de page.
> - **Correction :**
>   - `const { ADRESSE_PUBLIQUE_PAR_DEFAUT } = require('./adresse-publique')` ;
>   - `LOGO_URL = ADRESSE_PUBLIQUE_PAR_DEFAUT + '/shared/pwa/icone-192.png'` ;
>   - pour le pied de page : le lien vient de la même constante, et le texte affiché de `new URL(ADRESSE_PUBLIQUE_PAR_DEFAUT).host`.
> - **À éviter :** `adressePublique()`. Elle lit l'environnement : un générateur lancé avec un `APP_URL` de staging changerait les fichiers.
> - Les fichiers générés restent identiques au caractère.
>
> **2. DÉFAUT — texte du changement d'adresse.** `lib/emails-auth.js:110-115`.
> - **Problème :** l'e-mail dit seulement « cliquez sur le bouton ci-dessous ». Avec le changement sécurisé, le changement n'a lieu qu'une fois **les deux** e-mails confirmés. C'est le réglage par défaut de Supabase (`double_confirm_changes = true` dans `supabase/config.toml`).
> - **Scénario :**
>   1. L'hôte clique dans un seul des deux e-mails.
>   2. Supabase renvoie vers le site avec `#message=Confirmation link accepted…`, sans jeton.
>   3. `index.html:63` ne réagit qu'à `access_token|refresh_token` : l'hôte voit la page d'accueil, sans aucun retour.
>   4. `settings.html` annonce « Un e-mail de confirmation » au singulier (`fr.json:2069`).
>   5. L'hôte croit son adresse changée ; elle ne l'est pas.
> - **Correction :** une phrase vraie avec ou sans le changement sécurisé, par exemple : « Si ce message vous parvient aussi à votre autre adresse, confirmez depuis les deux e-mails : le changement n'a lieu qu'après les deux confirmations. »
>
> **3. DÉFAUT — faux rouge du test sur le PC Windows.** `tests/emails-auth-v5.test.js:36`.
> - **Problème :** la comparaison se fait au caractère, sans normaliser les fins de ligne.
> - **Scénario :** le dépôt n'a pas de `.gitattributes`, et Git pour Windows extrait par défaut en fins de ligne Windows (CRLF). Sur le PC de Thierry, les six HTML sont donc en CRLF alors que `rendre()` produit des fins de ligne Unix. Le test annonce « n'est pas à jour » sans aucun vrai écart.
> - Le dépôt connaît déjà ce cas : `tests/messages-v5.test.js:82` normalise les `\r`.
> - **Correction :** `fs.readFileSync(...).replace(/\r\n/g, '\n')`.
> - Encodage : UTF-8 en lecture comme en écriture, cohérent. Un BOM rendrait le test rouge, ce qui est voulu.
>
> **4. mineur — le test ne vérifie pas où sont les liens.** `tests/emails-auth-v5.test.js:47-61`, `:91`, `:112`.
> - **Problème :** le test compte trois `{{ .ConfirmationURL }}`, sans vérifier où ils sont placés.
> - **Ce qui passerait quand même :**
>   - un bouton `href="#"` avec l'adresse écrite trois fois dans le texte ;
>   - un `href="https://…?u={{ .ConfirmationURL }}"`, que Go encoderait comme un paramètre.
> - **Correction :** vérifier les chaînes exactes, c'est-à-dire 2 × `href="{{ .ConfirmationURL }}"`, 1 × `>{{ .ConfirmationURL }}</a>`, et `>{{ .Token }}</div>` pour le code.
> - **Même famille :**
>   - Le test des couleurs ne voit que les hexas à 6 chiffres : `#fff`, `rgb()` ou `white` passeraient.
>   - Le sujet qu'on colle est celui du README (lignes 111-116). C'est une copie manuelle de `MODELES[].sujet` que rien ne compare. `<title>` n'est pas le sujet pour Supabase. Il faudrait vérifier que chaque `m.sujet` figure dans le README.
>
> **5. mineur — rendu dans Outlook bureau (Windows).** `lib/emails-auth.js:171-172`, `:193`, `:195`, `:199`.
> - **Problèmes, tous cosmétiques :**
>   - La police n'est posée que sur `<body>` (retiré par Gmail) et sur le bouton. Elle commence par 'Plus Jakarta Sans', absente partout : Outlook risque d'afficher du Times New Roman.
>   - Le `padding` posé sur `<a>` est ignoré par Outlook : le texte du bouton est collé à la bordure. Le bouton reste cliquable, et le lien de secours existe.
>   - `max-width:480px` est ignoré : la carte prend toute la largeur.
>   - Le texte d'aperçu caché n'a pas `mso-hide:all`.
> - **Correction :**
>   - mettre `font-family` sur les `<td>` ;
>   - mettre le padding aussi sur le `<td>` du bouton ;
>   - ajouter `mso-hide:all` au texte d'aperçu.
> - ⚠ Pour une correction future : ne pas utiliser `<!--[if mso]>`. Go retire tous les commentaires du rendu, ce que j'ai vérifié.
>
> **6. mineur — confidentialité du changement d'adresse.** `lib/emails-auth.js:110`, `:115`.
> - **Problème :** `{{ .Email }}` part aussi à la nouvelle adresse, qui n'est pas encore vérifiée. Une adresse mal tapée apprend à un inconnu l'adresse actuelle de l'hôte, et qu'il a un compte HôteSmart. Le modèle de base de Supabase fait pareil : c'est un choix à assumer, ou à retirer.
> - **Autre point :** côté ancienne adresse, « Ignorez cet e-mail » est un peu court. Le changement exige le mot de passe (`settings.html:963-967`), donc quelqu'un le connaît. Ajouter « et changez votre mot de passe ».
>
> **7. mineur — texte de l'inscription.** `lib/emails-auth.js:69`.
> - **Problème :** « Ensuite, connectez-vous » est inutile. Le clic ouvre déjà une session (`index.html:63` → `/pages/aujourdhui` avec les jetons).
> - C'est cohérent avec `connexion.envoye_texte` (`fr.json:3741`) : à garder ou simplifier.
>
> **8. mineur — documentation.** `docs/specs/spec-emails-auth-v5.md:88`.
> - **Problème :** la spec renvoie à « voir le journal ci-dessous », mais il n'y a aucun journal, et le README (ligne 127) renvoie lui-même à ce §7.
> - **Manque :** aucune copie des quatre modèles français actuellement en production n'est gardée. Si un collage échoue en production, il n'y a rien à recoller.
> - **Correction :** une section « Journal de pose », et une sauvegarde des modèles actuels de production avant le go.
>
> ## Point par point
> 1. **Sécurité et justesse des liens : rien.**
>    - Les échappements de Go sont corrects (voir le rendu ci-dessus).
>    - L'appli sait consommer chaque lien :
>      - inscription, invitation, lien magique et changement d'adresse arrivent sur `index.html:63`, puis `/pages/aujourdhui` ;
>      - le mot de passe oublié passe par le `redirectTo` de `forgot-password.html:65-66`, puis par `PASSWORD_RECOVERY` dans `reset-password.html:62-64` ;
>      - la réauthentification envoie un code, et l'appli n'appelle jamais `reauthenticate()`, comme le dit le README.
>    - Aucune information sensible au-delà du modèle de base de Supabase, à part le point 6.
> 2. **Compatibilité des messageries : seulement le constat 5.**
>    - Les tables, les styles en ligne, le lien de secours et le texte d'aperçu caché sont corrects.
>    - Le logo est un PNG de 192 × 192 présent dans le dépôt, affiché à 40 × 40, avec un `alt` vide justifié par le texte voisin.
> 3. **Textes : constats 2, 6 et 7.**
>    - Sinon le français est correct et les espaces insécables sont en place.
>    - Les sujets du README et ceux de la source correspondent (vérifié à la main).
>    - Aucune durée de validité n'est promise, et « ne sert qu'une fois » est exact.
> 4. **Tests : constats 3 et 4.**
> 5. **Règles du dépôt : constat 1.**
>    - CommonJS respecté, aucun secret.
>    - Les références des projets et les adresses e-mail citées existent déjà dans la base.
>    - Aucun fichier hors du lot.

## 10. Suite donnée à la review

| Constat | Suite |
|---|---|
| 1 — adresse du site recopiée | **corrigé** : `SITE = ADRESSE_PUBLIQUE_PAR_DEFAUT` (`lib/adresse-publique.js`), logo et pied de page en dérivent ; le test le vérifie |
| 2 — changement d'adresse, deux confirmations | **corrigé** : phrase des deux confirmations ; test |
| 3 — fins de ligne Windows | **corrigé** : comparaison après `\r\n` → `\n` ; contre-épreuve sur un fichier en CRLF : vert |
| 4 — place des liens, couleurs, sujets | **corrigé** : chaînes exactes (`href="{{ .ConfirmationURL }}"` ×2, `>{{ .ConfirmationURL }}</a>`, `>{{ .Token }}</div>`) ; hexas courts, `rgb()`/`hsl()`, couleurs nommées refusés ; sujets et noms des modèles comparés au README |
| 5 — Outlook | **corrigé** : police sur chaque cellule, Segoe UI en tête, marge du bouton sur sa cellule, `mso-hide:all` ; largeur maximale non réglable (§5) |
| 6 — ancienne adresse et mot de passe | **corrigé** : `{{ .Email }}` retiré de tous les modèles (test) ; « Si vous avez un compte HôteSmart, changez aussi votre mot de passe » |
| 7 — « ensuite, connectez-vous » | **corrigé** : phrase retirée de l'e-mail. `connexion.envoye_texte` de la page de connexion la garde : elle n'est pas fausse, et la page est hors de ce lot |
| 8 — journal et sauvegarde | **corrigé** : déroulé de pose avec sauvegarde préalable de l'existant, journal (§7) |

Après la review, à la pose sur staging : espaces insécables passées en entité
`&nbsp;` (§7). Mineur, sans nouvelle review.

Contre-épreuves (copies hors de l'arbre) : bouton en `href="#"` → 2 rouges ;
`{{ .Email }}` remis → 2 ; police retirée des cellules → 2 ; sujet du README
changé → 1 ; fichier en CRLF → 0, comme voulu.
