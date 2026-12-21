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
son go** ; pour l'expéditeur, une proposition seulement (§6 — changé ensuite
sur décision de Thierry du 21 décembre 2026).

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
- l'expéditeur (§6) — changé ensuite, hors du code, sur décision de Thierry.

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

Jusqu'au 21 décembre 2026, la production envoyait par le SMTP de Brevo avec
l'expéditeur `thierrynzaramba@gmail.com`. Une adresse @gmail.com envoyée par un autre
serveur que Gmail échoue aux contrôles d'authentification du domaine
(DMARC de gmail.com) : risque de courriers indésirables, ou de refus.

L'appli envoie déjà ses propres e-mails par Brevo sous
« HôteSmart <alertes@hotesmart.fr> » (`lib/platform-notify.js`) : le domaine
hotesmart.fr est donc utilisable chez Brevo. **Proposition** (faite le
20 décembre, tranchée plus bas) : dans Supabase
(production), Authentication → Emails → SMTP Settings → *Sender email
address*, remplacer l'adresse @gmail.com par une adresse @hotesmart.fr —
`alertes@hotesmart.fr` (déjà éprouvée) ou `contact@hotesmart.fr` (les
réponses arriveraient à Thierry). Décision et geste : Thierry. À vérifier
avant : l'authentification du domaine dans Brevo est toujours active (elle a
déjà disparu une fois, `docs/specs/spec-canal-email-resa-directe.md`).

**Décision de Thierry (21 décembre 2026, 13:53, heure de Paris) : une adresse qui ne reçoit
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
   et la source actuels dans `docs/emails/auth/avant/<projet>/` (`staging` ou
   `prod` ; commit sur la
   branche). Sans cette copie, un collage raté n'a rien à quoi revenir — le
   bouton « Reset template » de Supabase rend le modèle de BASE, pas le
   modèle français de la production (review §9, constat 8).
2. Coller sujet et source (README, « Coller un modèle »), enregistrer, vérifier
   l'aperçu.
3. Envoyer un vrai e-mail de chaque flux qui en a un dans l'appli
   (inscription, mot de passe oublié, changement d'adresse) et l'ouvrir dans
   Gmail.

### Journal de pose

Heures de Paris, comme les commits.

| Date | Projet | Ce qui a été fait | Par |
|---|---|---|---|
| 21 décembre 2026, 00:50 | staging | **rien** : le navigateur de Thierry, seul accès au tableau de bord de Supabase, ne répondait plus | — |
| 21 décembre 2026, fin de matinée, terminée à 12:25 | staging | **les six modèles posés** (sujet et source), depuis `2e6f0d93` (12:21), né de cette même pose. Avant : les six modèles de BASE de Supabase (anglais, 124 à 270 caractères), que « Reset template » restitue — d'où l'absence de copie dans `avant/`. Vérifié pour chacun après rechargement de la page : sujet identique, et source identique à `docs/emails/auth/<modèle>.html` en longueur et en empreinte (points de code ; formule dans `docs/emails/auth/avant/prod/README.md`) | fil PWA, dans le Chrome de Thierry |
| 21 décembre 2026, 13:48-13:52 | staging | **Recette** avec `thierrynzaramba+v5a@gmail.com` : inscription (e-mail reçu en boîte de réception, rendu V5 correct dans Gmail, lien `type=signup` cliqué, compte activé) et mot de passe oublié (e-mail reçu, lien `type=recovery` cliqué, nouveau mot de passe enregistré) | fil PWA, sur demande de Thierry |
| 21 décembre 2026, avant 14:08 | production | **Go prod de Thierry**, ouvert au chef de file : merge du code (`main` `5da0fb50a4fb75d793ea9bdac84154e830b9fe62`, déployé à 14:08:43), puis, dans l'ordre, sauvegarde, pose des six modèles, expéditeur, e-mail d'essai | chef de file |
| 21 décembre 2026, 15:30-15:59 | production | **Sauvegarde** des quatre modèles français dans `docs/emails/auth/avant/prod/` (sujets et empreintes dans son README) : sujets, longueurs et empreintes relevés par le fil, sources copiées par Thierry depuis le tableau de bord, chaque copie vérifiée identique au modèle en ligne. Invite user et Reauthentication étaient les modèles de base de Supabase, sans copie (même README) | Thierry, guidé par le fil |
| 21 décembre 2026, 16:03-16:10 | production | Sur l'accord de Thierry (16:03) pour que le fil colle lui-même, en sa présence. **Pose des six modèles** depuis `main` `5da0fb50a4fb75d793ea9bdac84154e830b9fe62`, vérifiée après rechargement de chaque page (sujet, longueur et empreinte identiques à `docs/emails/auth/<modèle>.html`). **Expéditeur** passé à « HôteSmart <noreply@hotesmart.fr> » (§6), relu après rechargement. **E-mail d'essai** : « mot de passe oublié » pour `thierrynzaramba+essai1@gmail.com`, reçu à 16:10:05, boîte de réception (Principale), expéditeur « HôteSmart <noreply@hotesmart.fr> » sans réécriture, rendu V5 correct dans Gmail ; lien non cliqué | fil PWA, dans le Chrome de Thierry |

**Reste en production** (déroulé, étape 3) : aucun e-mail d'inscription ni de
changement d'adresse n'y a été envoyé, et aucun lien n'y a été cliqué de bout
en bout depuis la pose. Le passage d'un lien par le suivi de Brevo, lui, a déjà
été éprouvé : la recette de production du lot inscription-v5
(20 décembre 2026) a confirmé un compte par un lien de l'ancien modèle, envoyé
par le même Brevo. À faire au prochain envoi réel, ou à abandonner : décision
de Thierry.

⚠ **Constaté à la première pose** : collée dans l'éditeur de Supabase, l'espace
insécable U+00A0 devenait une espace ordinaire — même longueur, aucun message.
Les modèles écrivent donc l'entité `&nbsp;` (commit `2e6f0d93`), et le test
refuse le caractère. La vérification par empreinte, et non par longueur, est ce
qui l'a montré : à refaire à chaque pose.

⚠ **Constaté à l'e-mail d'essai de production** : le suivi des clics de Brevo
réécrit les liens (bouton et lien de secours) et l'adresse du logo vers son
domaine de suivi (`*.sendibt3.com`) ; le TEXTE du lien de secours reste
l'adresse Supabase. Ce n'est pas né de ce lot : la production passait déjà
par Brevo. L'enjeu : le lien à usage unique, qui porte le jeton de connexion,
transite par le redirecteur de Brevo, et un bouton de mot de passe qui pointe
vers un domaine inconnu ressemble à de l'hameçonnage. Thierry veut couper ce
suivi pour ces e-mails (21 décembre 2026),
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

## 11. Review du lot « sauvegarde » (21 décembre 2026, sous-agent, texte intégral)

Branche `emails-auth-sauvegarde-prod`. Plage relue :
`d756a403b1619592c2ddf286cd58579a2b8895bc..a7d54ad7e50c90a6e359dd2ba1f488cda8dedd3f`,
arbre `/home/claude/hs-emails-sauv`. Aucun constat de sécurité : les
correctifs passent sans nouvelle review. Texte rendu par la review :

> Arbre lu : `/home/claude/hs-emails-sauv`, branche `emails-auth-sauvegarde-prod`, HEAD `a7d54ad7e50c90a6e359dd2ba1f488cda8dedd3f`.
> Plage : `d756a403b1619592c2ddf286cd58579a2b8895bc..a7d54ad7e50c90a6e359dd2ba1f488cda8dedd3f`, un seul commit et 7 fichiers. Je n'ai rien modifié : `git status` ne montre que `node_modules`, non suivi.
>
> **Aucun constat de sécurité.** Il y a 3 défauts et 5 points mineurs, tous dans le texte.
>
> ## Ce que j'ai vérifié
>
> - **Longueurs et empreintes : les quatre sont exactes.** Je les ai recalculées en Python puis en Node sur les fichiers tels qu'ils sont dans le commit :
>
>   | Fichier | Longueur | Empreinte |
>   |---|---|---|
>   | `confirm-sign-up.html` | 1991 | 2668627371 |
>   | `magic-link-or-otp.html` | 1968 | 2584842719 |
>   | `change-email-address.html` | 1996 | 3309323382 |
>   | `reset-password.html` | 2019 | 3561345037 |
>
>   Les fichiers n'ont ni retour chariot (CR) ni fin de ligne finale. Les sujets sont les mêmes que l'inventaire du §2 de la spec.
> - **SHA cité :** `5da0fb50a4fb75d793ea9bdac84154e830b9fe62` existe et fait partie de l'historique de `origin/main`. Les six modèles V5 n'ont pas changé entre ce SHA et la tête.
> - **Renvois :** le lien `../../README.md` mène bien à `docs/emails/auth/README.md`, qui a la section « Coller un modèle ». Les renvois au §6 et au §7 sont justes.
> - **Secrets :** aucun jeton, aucune clé, aucun lien à usage unique, aucun mot de passe. Les anciens modèles ne contiennent que `{{ .ConfirmationURL }}`. Deux adresses sont nouvelles :
>   - `thierrynzaramba+essai1@gmail.com`, un alias d'une adresse déjà présente dans le dépôt ;
>   - `thierrynzaramba@10994344.brevosend.com`, où le nombre est probablement l'identifiant du compte Brevo. Ce n'est pas un secret.
> - **Mise en ligne :** `.vercelignore` (hors du diff) exclut `docs/` et `*.md` du déploiement, donc ces fichiers ne sont pas servis.
> - **Tests :** `tests/emails-auth-v5.test.js` (hors du diff, cité parce que tu l'as demandé) ne peut pas être gêné par `avant/` :
>   - ligne 45, la lecture du dossier n'est pas récursive et ne garde que les `.html`, donc le dossier `avant` est ignoré ;
>   - ligne 153, seul `docs/emails/auth/README.md` est lu, et seulement les lignes qui commencent par « | \`<modèle>.html\` » ; la ligne 39 modifiée n'en fait pas partie ;
>   - le générateur n'écrit que les six fichiers du haut du dossier.
>
>   **Suite complète sur la tête : 11 851 tests, 11 851 verts, 0 rouge.**
>
> ## Constats
>
> 1. **Défaut — `docs/specs/spec-emails-auth-v5.md:136`, colonne « Par » : l'accord daté arrive après le début de la pose.**
>    - L'accord est à 16:03 heure de Paris, soit 15:03 UTC.
>    - La même ligne place la sauvegarde et la pose à 14:30-15:10 UTC, soit 15:30-16:10 à Paris.
>    - Tel quel, soit l'accord de 16:03 ne couvre que l'e-mail d'essai, et le go de la pose n'est noté nulle part. Soit une heure est fausse.
>    - Je n'ai pas pu trancher : la conversation de Thierry est hors de l'arbre.
>    - Correction : noter le go de la pose en production avec son heure, distinct de l'accord pour l'e-mail d'essai. Le §1, lignes 14-15, exige « rien en production sans son go ».
>
> 2. **Mineur — fuseaux horaires mélangés.**
>    - `:97` : « 13:53 » sans fuseau.
>    - `:136` : de l'UTC (« 14:30-15:10 (UTC) », « 15:10:05Z ») à côté de l'heure de Paris (« 16:03 »).
>    - `:134-135` : sans fuseau. Si « 12:20 » est l'heure de Paris, la pose précède d'une minute le commit `2e6f0d93`, daté 12:21:18 +0100.
>    - Correction : un seul fuseau, l'heure de Paris comme les commits, annoncé en tête du journal (15:30-16:10, reçu à 16:10:05).
>
> 3. **Défaut — `spec-emails-auth-v5.md:126-128` contre `:136` : le journal ne dit pas ce qui reste à faire.**
>    - L'étape 3 du déroulé demande un vrai e-mail pour l'inscription, le mot de passe oublié et le changement d'adresse.
>    - En production, seul « mot de passe oublié » a été envoyé, et le lien n'a pas été cliqué.
>    - `docs/emails/auth/README.md:39` dit « posés le 21 décembre 2026 », ce qui se lit comme terminé.
>    - Correction : ajouter « Reste : e-mails d'inscription et de changement d'adresse ; clic d'un lien de bout en bout, à travers le suivi Brevo », ou noter pourquoi on y renonce.
>
> 4. **Défaut — `docs/emails/auth/avant/prod/README.md:9` (et `spec:135-136`) : on ne peut pas recalculer les empreintes depuis le dépôt.**
>    - « djb2 sur les points de code » ne dit pas quelle variante, et la formule n'est écrite nulle part (`git grep djb2` ne trouve que ces deux mentions).
>    - Pour `confirm-sign-up.html`, le djb2 classique (x*33 + c) donne 282153815, et la variante XOR sur les octets UTF-8 donne 1008654250. Aucun des deux ne donne 2668627371.
>    - Même problème pour la colonne « Longueur » : elle compte des points de code, alors que les fichiers font 1999, 1979, 2006 et 2033 octets. `wc -c` ne retombe pas sur la colonne.
>    - Correction : écrire dans le README `x=5381 ; pour chaque point de code c : x=((x*33)^c)>>>0`, et « Longueur (points de code) ».
>
> 5. **Mineur — `avant/prod/README.md:7-9` : fins de ligne.**
>    - Le dépôt n'a pas de `.gitattributes`. Sur le PC Windows, Git extrait ces fichiers avec des fins de ligne Windows (CRLF) : 37 caractères de plus, et une autre empreinte.
>    - C'est le même piège que le constat 3 de la review du §9.
>    - Correction : préciser « fins de ligne Unix (LF) » à côté des chiffres.
>
> 6. **Mineur — `avant/prod/README.md:18-20` : Invite user et Reauthentication sans copie.**
>    - « (« You have been invited », 197 caractères) » ne vaut que pour Invite user. Les 197 caractères sont cohérents avec le modèle de base de Supabase tel que je le connais.
>    - Reauthentication n'a ni sujet ni longueur. D'après `spec:26`, son sujet est « Confirm Reauthentication ».
>    - « rend à l'identique » n'est pas mesuré (pas d'empreinte), et dépend de Supabase, qui peut changer ses modèles de base.
>    - Le déroulé, `spec:119`, dit « pour chacun des six modèles ».
>    - Correction : copier ces deux sources aussi (quelques centaines de caractères). À défaut, une ligne par modèle avec sujet, longueur et empreinte.
>
> 7. **Mineur — `spec-emails-auth-v5.md:82-83`, `:89-93`, `:15`, `:60` : le texte se contredit depuis le nouveau titre du §6.**
>    - Le §6 dit encore au présent « En production, Supabase envoie … avec l'expéditeur `thierrynzaramba@gmail.com` », et garde « **Proposition** … Décision et geste : Thierry ».
>    - Le §1 dit « une proposition seulement », et le §3 « Hors du lot : l'expéditeur ».
>    - Correction : passer les lignes 82-83 à l'imparfait (« envoyait jusqu'au 21 décembre 2026 »), et ajouter au §3 « (changé ensuite sur décision de Thierry, §6) ».
>
> 8. **Mineur — `spec-emails-auth-v5.md:144-152` : l'enjeu manque pour la décision de Thierry.**
>    - Avec le suivi des clics, le lien de confirmation à usage unique, qui porte le jeton, passe par le redirecteur de Brevo, qui le conserve pour faire la redirection.
>    - Un e-mail de mot de passe dont le bouton pointe vers `sendibt3.com` ressemble aussi à de l'hameçonnage.
>    - Correction : une phrase d'enjeu avant les trois options.
>
> 9. **Mineur — `docs/emails/auth/README.md:33` et `spec:120` : nom du dossier.** Le texte dit `avant/<projet>/`, le tableau nomme le projet « production », mais le dossier s'appelle `prod`. Correction : écrire `avant/<projet>/` (`staging` ou `prod`).
>
> Aucun de ces constats ne touche à la sécurité : selon la règle « une review par commit », ils se corrigent sans nouvelle review.

## 12. Suite donnée à la review du §11

| Constat | Suite |
|---|---|
| 1 — accord daté après le début de la pose | **corrigé** : le journal sépare le go prod (avant 14:08, au chef de file), la sauvegarde (15:30-15:59, Thierry guidé) et la pose par le fil sur son accord de 16:03 |
| 2 — fuseaux mélangés | **corrigé** : tout le journal en heure de Paris, annoncé en tête ; la pose de staging datée « terminée à 12:25 » (commit `30f03c6e` à 12:26), le constat qui a donné `2e6f0d93` (12:21) venant d'elle |
| 3 — ce qui reste | **corrigé** : paragraphe « Reste en production » sous le journal ; ligne de la recette de staging ajoutée ; renvoi au journal dans le README |
| 4 — empreinte non recalculable | **corrigé** : formule et unité (points de code) écrites dans `avant/prod/README.md`, renvoi depuis le journal |
| 5 — fins de ligne | **corrigé** : « LF » et la conduite à tenir devant un CRLF, dans le même README |
| 6 — Invite user et Reauthentication | **corrigé en partie** : tableau de ce qui a été relevé (Invite user : sujet, 197, 598969721 ; Reauthentication : sujet de l'inventaire, rien d'autre). Les sources ne peuvent plus être copiées : elles sont remplacées, et c'est dit |
| 7 — §1, §3, §6 contredits | **corrigé** : §6 à l'imparfait, proposition datée ; §1 et §3 renvoient au changement décidé par Thierry |
| 8 — enjeu du suivi Brevo | **corrigé** : phrase d'enjeu avant la décision |
| 9 — `avant/<projet>/` contre `prod` | **corrigé** : « (`staging` ou `prod`) » dans le README et la spec |

