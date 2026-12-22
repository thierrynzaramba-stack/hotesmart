# E-mails d'authentification (Supabase Auth)

Les six e-mails que Supabase envoie pour l'authentification, en V5 et en
français. Spec : `docs/specs/spec-emails-auth-v5.md`.

⚠ **Ces fichiers sont GÉNÉRÉS.** La source est `lib/emails-auth.js` (textes et
mise en page) et `shared/theme.css` (couleurs, thème clair). Pour changer un
e-mail : modifier la source, puis `node scripts/generer-emails-auth.js`.
`tests/emails-auth-v5.test.js` refuse un fichier en retard sur sa source.

⚠ **Aucun déploiement ne les pose.** Ils se collent à la main dans le tableau
de bord de Supabase : **staging d'abord, puis la production sur go de
Thierry**. Un modèle modifié dans le tableau de bord sans passer par ici sera
écrasé au collage suivant.

| Fichier | Modèle dans Supabase | Sujet | Envoyé quand |
|---|---|---|---|
| `confirm-sign-up.html` | Confirm sign up | Confirmez votre inscription à HôteSmart | inscription et « Renvoyer l'e-mail » (`pages/login.html`) |
| `reset-password.html` | Reset password | Réinitialisation de votre mot de passe HôteSmart | « Mot de passe oublié » (`pages/forgot-password.html`) |
| `change-email-address.html` | Change email address | Confirmez votre nouvelle adresse e-mail HôteSmart | changement d'adresse (`pages/settings.html`) |
| `magic-link-or-otp.html` | Magic link or OTP | Votre lien de connexion HôteSmart | « Send magic link » du tableau de bord ; aucun écran de l'appli |
| `invite-user.html` | Invite user | Votre invitation à HôteSmart | « Invite user » du tableau de bord ; les invitations de l'appli passent par `pages/invitation.html`, pas par Supabase |
| `reauthentication.html` | Reauthentication | Votre code de vérification HôteSmart | aucun écran de l'appli à ce jour |

## Coller un modèle

Dans Supabase : **Authentication → Emails → Templates →** le modèle du
tableau. **Subject** = le sujet ci-dessus. **Body** (onglet « Source ») =
le fichier ENTIER, remplaçant tout l'existant. **Save changes.** Puis l'onglet
« Preview » pour vérifier.

⚠ **Avant de coller, sauvegarder l'existant** (sujet et source de chaque
modèle) dans `avant/<projet>/` (`staging` ou `prod`) : « Reset template » rend
le modèle de base de Supabase, pas le modèle actuel.

| Projet | Référence | Journal de pose |
|---|---|---|
| staging | `ortyofzzdsthlhqmzsnq` | `docs/specs/spec-emails-auth-v5.md`, §7 |
| production | `cjmrizpdyhrcurmgyrhs` | idem — posés le 21 décembre 2026 (ce qui reste : journal) ; modèles d'avant dans `avant/prod/` |
