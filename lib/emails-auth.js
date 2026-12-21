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
const { ADRESSE_PUBLIQUE_PAR_DEFAUT } = require('./adresse-publique')

const THEME = path.join(__dirname, '..', 'shared', 'theme.css')

// ⚠ L'ADRESSE DU SITE VIENT DE lib/adresse-publique.js, et c'est sa valeur
// de PRODUCTION, jamais `adressePublique()` : celle-ci lit l'environnement, et
// un générateur lancé avec l'`APP_URL` de staging changerait les fichiers
// (review du 21 décembre 2026, constat 1). Staging affiche donc le logo et le
// lien de la production : c'est la même image, et ces e-mails ne mènent nulle
// part d'autre que leur `{{ .ConfirmationURL }}`.
const SITE = ADRESSE_PUBLIQUE_PAR_DEFAUT
// Le logo hébergé : un PNG, parce que Gmail et Outlook n'affichent pas le SVG.
const LOGO_URL = `${SITE}/shared/pwa/icone-192.png`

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
      'Merci de votre inscription. Pour activer votre compte, confirmez votre adresse e-mail en cliquant sur le bouton ci-dessous.'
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
    // ⚠ Supabase envoie cet e-mail AUX DEUX adresses (changement sécurisé,
    // réglage par défaut) et ne change rien avant les DEUX confirmations :
    // le texte le dit, et vaut pour l'ancienne comme pour la nouvelle adresse
    // (review du 21 décembre 2026, constat 2).
    // ⚠ L'ANCIENNE ADRESSE N'Y FIGURE PAS (`{{ .Email }}`) : la nouvelle n'est
    // pas encore vérifiée, et une faute de frappe apprendrait à un inconnu
    // l'adresse de l'hôte et qu'il a un compte (constat 6).
    paragraphes: [
      'Vous avez demandé à remplacer l’adresse e-mail de votre compte HôteSmart par {{ .NewEmail }}.',
      'Pour confirmer ce changement, cliquez sur le bouton ci-dessous. Si ce message vous parvient aussi à votre autre adresse, confirmez depuis les deux e-mails : le changement n’a lieu qu’après les deux confirmations.'
    ],
    bouton: 'Confirmer le changement',
    lien: '{{ .ConfirmationURL }}',
    ignorer: 'Vous n’êtes pas à l’origine de cette demande ? Ne cliquez pas : l’adresse ne changera pas. Si vous avez un compte HôteSmart, changez aussi votre mot de passe.'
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

// Polices du système seulement, et une police INSTALLÉE SOUS WINDOWS en tête :
// Outlook (bureau) se rabat sur Times New Roman quand la première police de la
// liste lui manque (review, constat 5). Plus Jakarta Sans n'est chargée par
// aucune messagerie : elle n'apportait rien. Posée sur chaque cellule, parce
// que Gmail retire le style de `<body>`.
const POLICE = "'Segoe UI', -apple-system, BlinkMacSystemFont, Roboto, Helvetica, Arial, sans-serif"

// Typographie française : espace insécable devant « ? », « : », « ! » et
// dans les guillemets, pour qu'aucun signe ne parte seul à la ligne.
// ⚠ ÉCRITE EN ENTITÉ `&nbsp;`, PAS EN CARACTÈRE U+00A0 : le collage dans
// l'éditeur de Supabase a changé les U+00A0 en espaces ordinaires, sans
// erreur ni différence de longueur (constaté à la pose sur staging le
// 21 décembre 2026). L'entité est faite de caractères ordinaires et survit à
// tout presse-papiers ; le gabarit Go la laisse telle quelle.
const NBSP = '&nbsp;'
function typo (texte) {
  return texte.replace(/ ([?:!»])/g, `${NBSP}$1`).replace(/« /g, `«${NBSP}`)
}

// ⚠ Rien n'est échappé : les textes sont les nôtres, écrits ci-dessus, et les
// variables `{{ … }}` sont échappées par Supabase lui-même (gabarit Go
// html/template). Le test refuse tout `<` ou `>` dans les textes.
function rendre (modele, c = couleursDuTheme()) {
  // Police posée sur CHAQUE cellule : Gmail retire le style de `<body>`.
  const td = (style, attributs = '') => `<td${attributs} style="font-family:${POLICE};${style}">`
  const p = (texte, style) => `<p style="margin:0 0 12px;${style}">${typo(texte)}</p>`
  const corps = modele.paragraphes.map(t => p(t, `font-size:15px;line-height:1.6;color:${c.ink};`)).join('\n              ')
  const action = modele.code
    ? `<tr>
            ${td('padding:8px 32px 8px;')}
              <div style="font-size:32px;font-weight:800;letter-spacing:6px;color:${c.ink};background:${c['surface-2']};border:1px solid ${c.line};border-radius:12px;padding:16px;text-align:center;">${modele.code}</div>
            </td>
          </tr>`
    // ⚠ Le padding du bouton est AUSSI sur sa cellule : Outlook (bureau)
    // ignore celui d'un `<a>`, et le texte collait à la bordure (constat 5).
    : `<tr>
            ${td('padding:8px 32px 8px;')}
              <table role="presentation" cellpadding="0" cellspacing="0" border="0">
                <tr>
                  ${td(`border:1px solid ${c.ink};border-radius:999px;background:${c.surface};padding:13px 24px;`)}
                    <a href="${modele.lien}" style="display:inline-block;font-family:${POLICE};font-size:15px;font-weight:600;color:${c.ink};text-decoration:none;">${typo(modele.bouton)}</a>
                  </td>
                </tr>
              </table>
            </td>
          </tr>
          <tr>
            ${td('padding:16px 32px 0;')}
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
  <div style="display:none;max-height:0;overflow:hidden;opacity:0;mso-hide:all;">${typo(modele.aperçu)}</div>
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:${c['surface-2']};">
    <tr>
      ${td('padding:32px 16px;', ' align="center"')}
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:480px;background:${c.surface};border:1px solid ${c.border};border-radius:16px;">
          <tr>
            ${td('padding:32px 32px 0;')}
              <table role="presentation" cellpadding="0" cellspacing="0" border="0">
                <tr>
                  ${td('vertical-align:middle;')}<img src="${LOGO_URL}" width="40" height="40" alt="" style="display:block;width:40px;height:40px;border:0;border-radius:10px;"></td>
                  ${td(`vertical-align:middle;padding-left:12px;font-size:18px;font-weight:800;color:${c.ink};`)}HôteSmart</td>
                </tr>
              </table>
            </td>
          </tr>
          <tr>
            ${td('padding:28px 32px 4px;')}
              <h1 style="margin:0 0 12px;font-size:22px;line-height:1.3;font-weight:800;color:${c.ink};">${typo(modele.titre)}</h1>
              ${corps}
            </td>
          </tr>
          ${action}
          <tr>
            ${td('padding:24px 32px 32px;')}
              <p style="margin:0;padding-top:16px;border-top:1px solid ${c.line};font-size:13px;line-height:1.5;color:${c.muted};">${typo(modele.ignorer)}</p>
            </td>
          </tr>
        </table>
        <p style="margin:16px 0 0;font-size:12px;line-height:1.5;color:${c.muted};">HôteSmart · <a href="${SITE}" style="color:${c.muted};text-decoration:underline;">${new URL(SITE).host}</a></p>
      </td>
    </tr>
  </table>
</body>
</html>
`
}

module.exports = { MODELES, SITE, LOGO_URL, JETONS, couleursDuTheme, rendre, typo }
