// lib/emails-auth.js
//
// LES SIX E-MAILS D'AUTHENTIFICATION DE SUPABASE, EN V5 ET EN FRANÇAIS.
// Spec : docs/specs/spec-emails-auth-v5.md (décision de Thierry du
// 21 décembre 2026).
//
// ⚠ LE DÉPÔT EST LA SOURCE, LE TABLEAU DE BORD DE SUPABASE EST UNE COPIE.
// Ces modèles ne sont servis par aucun déploiement : ils se collent à la main
// dans Supabase (Authentication → Emails → Templates), sur staging puis sur la
// production. Toute retouche se fait ICI, se régénère par
// `node scripts/generer-emails-auth.js`, puis se recolle. Un modèle retouché
// dans le tableau de bord sans passer par ici est perdu au collage suivant.
//
// ⚠ UNE SEULE MISE EN PAGE POUR LES SIX : c'est la raison d'être de ce module.
// Six fichiers écrits à la main divergent au premier changement.
//
// ⚠ LES COULEURS VIENNENT DE shared/theme.css (thème clair), lues au moment de
// la génération : un e-mail ne connaît pas `var(--…)`, il lui faut des hexas
// en ligne, mais aucun n'est écrit ici. Le thème clair seulement : les
// messageries qui inversent les couleurs le font elles-mêmes.
//
// ⚠ LES LIENS SONT CEUX DE SUPABASE, `{{ .ConfirmationURL }}`, comme dans les
// modèles en production au 21 décembre 2026 : l'application consomme le
// fragment `#access_token=…` (index.html, pages/reset-password.html) et
// n'utilise ni `token_hash` ni `verifyOtp`. Changer de mécanique de lien est
// un autre lot. La réauthentification, elle, envoie un CODE (`{{ .Token }}`).

const fs = require('fs')
const path = require('path')

const THEME = path.join(__dirname, '..', 'shared', 'theme.css')

// Le logo hébergé : un PNG, parce que Gmail et Outlook n'affichent pas le SVG.
// L'adresse est celle de la production même pour staging : c'est la même
// image, et `{{ .SiteURL }}` dépend d'un réglage qui peut changer de forme.
const LOGO_URL = 'https://www.hotesmart.com/shared/pwa/icone-192.png'

// Les jetons du thème clair dont l'e-mail a besoin.
const JETONS = ['ink', 'muted', 'line', 'border', 'surface', 'surface-2']

function couleursDuTheme (source = fs.readFileSync(THEME, 'utf8')) {
  const debut = source.indexOf(':root {')
  if (debut < 0) throw new Error('theme.css : bloc :root introuvable')
  const fin = source.indexOf('\n}', debut)
  const bloc = source.slice(debut, fin)
  const couleurs = {}
  for (const nom of JETONS) {
    const m = bloc.match(new RegExp(`--${nom}:\\s*(#[0-9A-Fa-f]{6})\\b`))
    if (!m) throw new Error(`theme.css : jeton --${nom} introuvable dans le thème clair`)
    couleurs[nom] = m[1].toUpperCase()
  }
  return couleurs
}

// Le contenu de chaque e-mail. `lien` : la variable Supabase du bouton ;
// `code` : la variable affichée en grand à la place d'un bouton.
// ⚠ Les textes ne promettent rien que Supabase ne garantisse : pas de durée de
// validité (c'est un réglage du projet), pas de « nous ne vous demanderons
// jamais… ».
const MODELES = [
  {
    slug: 'confirm-sign-up',
    tableau: 'Confirm sign up',
    sujet: 'Confirmez votre inscription à HôteSmart',
    aperçu: 'Un clic pour activer votre compte HôteSmart.',
    titre: 'Bienvenue sur HôteSmart',
    paragraphes: [
      'Merci de votre inscription. Pour activer votre compte, confirmez votre adresse e-mail en cliquant sur le bouton ci-dessous.',
      'Ensuite, connectez-vous avec l’adresse et le mot de passe choisis à l’inscription.'
    ],
    bouton: 'Confirmer mon adresse',
    lien: '{{ .ConfirmationURL }}',
    ignorer: 'Vous n’avez pas créé de compte HôteSmart ? Ignorez cet e-mail : aucun compte ne sera activé.'
  },
  {
    slug: 'invite-user',
    tableau: 'Invite user',
    sujet: 'Votre invitation à HôteSmart',
    aperçu: 'Un compte HôteSmart vous attend.',
    titre: 'Vous avez reçu une invitation',
    paragraphes: [
      'Un compte HôteSmart a été créé pour vous. Cliquez sur le bouton ci-dessous pour l’activer.'
    ],
    bouton: 'Accepter l’invitation',
    lien: '{{ .ConfirmationURL }}',
    ignorer: 'Vous ne vous attendiez pas à cette invitation ? Ignorez cet e-mail.'
  },
  {
    slug: 'magic-link-or-otp',
    tableau: 'Magic link or OTP',
    sujet: 'Votre lien de connexion HôteSmart',
    aperçu: 'Connectez-vous à HôteSmart en un clic.',
    titre: 'Votre lien de connexion',
    paragraphes: [
      'Cliquez sur le bouton ci-dessous pour vous connecter à HôteSmart. Ce lien ne sert qu’une fois.'
    ],
    bouton: 'Me connecter',
    lien: '{{ .ConfirmationURL }}',
    ignorer: 'Vous n’avez pas demandé à vous connecter ? Ignorez cet e-mail.'
  },
  {
    slug: 'change-email-address',
    tableau: 'Change email address',
    sujet: 'Confirmez votre nouvelle adresse e-mail HôteSmart',
    aperçu: 'Un clic pour confirmer le changement d’adresse.',
    titre: 'Confirmez votre nouvelle adresse',
    // ⚠ Supabase peut envoyer cet e-mail AUX DEUX adresses (changement
    // sécurisé) : le texte vaut pour l'ancienne comme pour la nouvelle.
    paragraphes: [
      'Vous avez demandé à remplacer l’adresse e-mail de votre compte HôteSmart, {{ .Email }}, par {{ .NewEmail }}.',
      'Pour confirmer ce changement, cliquez sur le bouton ci-dessous.'
    ],
    bouton: 'Confirmer le changement',
    lien: '{{ .ConfirmationURL }}',
    ignorer: 'Vous n’êtes pas à l’origine de cette demande ? Ignorez cet e-mail : l’adresse de votre compte ne changera pas.'
  },
  {
    slug: 'reset-password',
    tableau: 'Reset password',
    sujet: 'Réinitialisation de votre mot de passe HôteSmart',
    aperçu: 'Choisissez un nouveau mot de passe.',
    titre: 'Choisissez un nouveau mot de passe',
    paragraphes: [
      'Vous avez demandé à réinitialiser le mot de passe de votre compte HôteSmart. Cliquez sur le bouton ci-dessous pour en choisir un nouveau.'
    ],
    bouton: 'Choisir un nouveau mot de passe',
    lien: '{{ .ConfirmationURL }}',
    ignorer: 'Vous n’avez rien demandé ? Ignorez cet e-mail : votre mot de passe actuel reste valable.'
  },
  {
    slug: 'reauthentication',
    tableau: 'Reauthentication',
    sujet: 'Votre code de vérification HôteSmart',
    aperçu: 'Votre code pour confirmer l’opération en cours.',
    titre: 'Votre code de vérification',
    paragraphes: [
      'Saisissez ce code dans HôteSmart pour confirmer l’opération en cours :'
    ],
    code: '{{ .Token }}',
    ignorer: 'Vous n’avez rien demandé ? Ignorez cet e-mail et ne communiquez ce code à personne.'
  }
]

// Polices : celle de la charte en premier, puis celles du système. La plupart
// des messageries n'ont pas Plus Jakarta Sans ; aucune n'est chargée d'ailleurs.
const POLICE = "'Plus Jakarta Sans', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif"

// Typographie française : espace insécable devant « ? », « : », « ! » et
// dans les guillemets, pour qu'aucun signe ne parte seul à la ligne.
const NBSP = '\u00a0'
function typo (texte) {
  return texte.replace(/ ([?:!»])/g, `${NBSP}$1`).replace(/« /g, `«${NBSP}`)
}

// ⚠ Rien n'est échappé : les textes sont les nôtres, écrits ci-dessus, et les
// variables `{{ … }}` sont échappées par Supabase lui-même (gabarit Go
// html/template). Le test refuse tout `<` ou `>` dans les textes.
function rendre (modele, c = couleursDuTheme()) {
  const p = (texte, style) => `<p style="margin:0 0 12px;${style}">${typo(texte)}</p>`
  const corps = modele.paragraphes.map(t => p(t, `font-size:15px;line-height:1.6;color:${c.ink};`)).join('\n              ')
  const action = modele.code
    ? `<tr>
            <td style="padding:8px 32px 8px;">
              <div style="font-size:32px;font-weight:800;letter-spacing:6px;color:${c.ink};background:${c['surface-2']};border:1px solid ${c.line};border-radius:12px;padding:16px;text-align:center;">${modele.code}</div>
            </td>
          </tr>`
    : `<tr>
            <td style="padding:8px 32px 8px;">
              <table role="presentation" cellpadding="0" cellspacing="0" border="0">
                <tr>
                  <td style="border:1px solid ${c.ink};border-radius:999px;background:${c.surface};">
                    <a href="${modele.lien}" style="display:inline-block;padding:13px 24px;font-family:${POLICE};font-size:15px;font-weight:600;color:${c.ink};text-decoration:none;border-radius:999px;">${typo(modele.bouton)}</a>
                  </td>
                </tr>
              </table>
            </td>
          </tr>
          <tr>
            <td style="padding:16px 32px 0;">
              ${p('Si le bouton ne fonctionne pas, copiez ce lien dans votre navigateur :', `font-size:13px;line-height:1.5;color:${c.muted};`)}
              <p style="margin:0;font-size:13px;line-height:1.5;word-break:break-all;"><a href="${modele.lien}" style="color:${c.ink};text-decoration:underline;">${modele.lien}</a></p>
            </td>
          </tr>`
  return `<!DOCTYPE html>
<html lang="fr">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="color-scheme" content="light">
  <meta name="supported-color-schemes" content="light">
  <title>${modele.sujet}</title>
</head>
<body style="margin:0;padding:0;background:${c['surface-2']};font-family:${POLICE};">
  <!-- Modèle généré par scripts/generer-emails-auth.js depuis lib/emails-auth.js : ne pas retoucher ici. -->
  <div style="display:none;max-height:0;overflow:hidden;opacity:0;">${typo(modele.aperçu)}</div>
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:${c['surface-2']};">
    <tr>
      <td align="center" style="padding:32px 16px;">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:480px;background:${c.surface};border:1px solid ${c.border};border-radius:16px;">
          <tr>
            <td style="padding:32px 32px 0;">
              <table role="presentation" cellpadding="0" cellspacing="0" border="0">
                <tr>
                  <td style="vertical-align:middle;"><img src="${LOGO_URL}" width="40" height="40" alt="" style="display:block;width:40px;height:40px;border:0;border-radius:10px;"></td>
                  <td style="vertical-align:middle;padding-left:12px;font-size:18px;font-weight:800;color:${c.ink};">HôteSmart</td>
                </tr>
              </table>
            </td>
          </tr>
          <tr>
            <td style="padding:28px 32px 4px;">
              <h1 style="margin:0 0 12px;font-size:22px;line-height:1.3;font-weight:800;color:${c.ink};">${typo(modele.titre)}</h1>
              ${corps}
            </td>
          </tr>
          ${action}
          <tr>
            <td style="padding:24px 32px 32px;">
              <p style="margin:0;padding-top:16px;border-top:1px solid ${c.line};font-size:13px;line-height:1.5;color:${c.muted};">${typo(modele.ignorer)}</p>
            </td>
          </tr>
        </table>
        <p style="margin:16px 0 0;font-size:12px;line-height:1.5;color:${c.muted};">HôteSmart · <a href="https://www.hotesmart.com" style="color:${c.muted};text-decoration:underline;">www.hotesmart.com</a></p>
      </td>
    </tr>
  </table>
</body>
</html>
`
}

module.exports = { MODELES, LOGO_URL, JETONS, couleursDuTheme, rendre, typo }
