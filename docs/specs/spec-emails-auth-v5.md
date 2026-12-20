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

Le changement d'adresse peut partir **aux deux adresses** (changement
sécurisé) : son texte nomme l'ancienne et la nouvelle, et vaut pour les deux.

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

## 6. Expéditeur — proposition, rien n'est changé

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

## 7. Pose

| Projet | Posé | Vérifié |
|---|---|---|
| staging `ortyofzzdsthlhqmzsnq` | voir le journal ci-dessous | aperçu du tableau de bord |
| production `cjmrizpdyhrcurmgyrhs` | **non : go de Thierry** | — |

## 8. Guide et repères : sans objet

Aucun écran de l'appli ne change : ce sont des e-mails, envoyés par Supabase.
