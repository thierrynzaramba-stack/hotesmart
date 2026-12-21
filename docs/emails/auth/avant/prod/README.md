# Modèles de production d'avant la V5 (projet `cjmrizpdyhrcurmgyrhs`)

Sauvegarde prise le 21 décembre 2026, juste avant la pose des modèles V5
(`docs/specs/spec-emails-auth-v5.md`, §7). **Ces fichiers ne sont plus en
service** : ils servent à revenir en arrière si un jour il le faut.

Chaque fichier est la source copiée telle quelle depuis le tableau de bord de
Supabase, en fins de ligne Unix (LF) et sans fin de ligne finale. Il a été
comparé au modèle en ligne avant la pose : même longueur, même empreinte.

- **Longueur** : en points de code (caractères), pas en octets — `wc -c` donne
  davantage, à cause des lettres accentuées.
- **Empreinte** : `x = 5381`, puis pour chaque point de code `c` du fichier,
  `x = ((x * 33) ^ c) >>> 0` (JavaScript ; en Python, `& 0xFFFFFFFF`).
- Un fichier extrait en fins de ligne Windows (CRLF) donne d'autres chiffres :
  ramener `\r\n` à `\n` avant de comparer.

| Fichier | Modèle dans Supabase | Sujet d'alors | Longueur | Empreinte |
|---|---|---|---|---|
| `confirm-sign-up.html` | Confirm sign up | Confirmez votre inscription à HôteSmart | 1991 | 2668627371 |
| `magic-link-or-otp.html` | Magic link or OTP | Votre lien de connexion HôteSmart | 1968 | 2584842719 |
| `change-email-address.html` | Change email address | Confirmez votre nouvelle adresse email HôteSmart | 1996 | 3309323382 |
| `reset-password.html` | Reset password | Réinitialisation de votre mot de passe HôteSmart | 2019 | 3561345037 |

Deux modèles n'ont pas de copie : ils portaient encore les modèles de base de
Supabase, en anglais, et le bouton « Reset template » les rend. Leur source n'a
pas été copiée avant d'être remplacée ; ce qui en a été relevé :

| Modèle dans Supabase | Sujet d'alors | Longueur | Empreinte |
|---|---|---|---|
| Invite user | You have been invited | 197 | 598969721 |
| Reauthentication | Confirm Reauthentication (inventaire du 21 décembre, spec §2) | non relevée | non relevée |

Pour revenir à l'un de ces modèles : coller son sujet et le fichier ENTIER
dans le modèle correspondant (`../../README.md`, « Coller un modèle »), puis
noter le geste au journal de pose.
