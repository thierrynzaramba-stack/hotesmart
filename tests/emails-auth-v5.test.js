// tests/emails-auth-v5.test.js
//
// Les six e-mails d'authentification de Supabase, en V5 et en français
// (docs/specs/spec-emails-auth-v5.md, lib/emails-auth.js).
//
// ⚠ CES MODÈLES NE PASSENT PAR AUCUN DÉPLOIEMENT : ils se collent à la main
// dans le tableau de bord de Supabase. Une faute ne se voit donc qu'à la
// réception d'un vrai e-mail — un lien vide, une variable mal écrite que
// Supabase rend telle quelle, un modèle collé qui n'est plus celui du dépôt.
// Ce test tient ce qui peut l'être avant le collage.

const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

const { MODELES, LOGO_URL, couleursDuTheme, rendre, typo } = require('../lib/emails-auth')
const { fichiers } = require('../scripts/generer-emails-auth')

// Les six modèles d'authentification du tableau de bord de Supabase
// (Authentication → Emails → Templates, rubrique Authentication).
const ATTENDUS = ['confirm-sign-up', 'invite-user', 'magic-link-or-otp', 'change-email-address', 'reset-password', 'reauthentication']

// Les seules variables de gabarit que ces modèles ont le droit d'employer.
// Une variable mal orthographiée (`{{ .ConfirmationUrl }}`) n'est pas une
// erreur pour le dépôt : c'est un e-mail sans lien chez l'hôte.
const VARIABLES = new Set(['{{ .ConfirmationURL }}', '{{ .Token }}', '{{ .Email }}', '{{ .NewEmail }}'])

const parSlug = Object.fromEntries(MODELES.map(m => [m.slug, m]))

test('LE TEST QUI COMPTE : les fichiers de docs/emails/auth sont ceux que la source produit', () => {
  // Un modèle retouché à la main, ou une couleur du thème changée sans
  // régénérer : c'est le fichier qu'on collera, il doit dire ce que dit le code.
  for (const f of fichiers()) {
    assert.ok(fs.existsSync(f.chemin), `${path.basename(f.chemin)} manque : node scripts/generer-emails-auth.js`)
    assert.equal(fs.readFileSync(f.chemin, 'utf8'), f.contenu,
      `${path.basename(f.chemin)} n'est pas à jour : node scripts/generer-emails-auth.js`)
  }
})

test('les six modèles de Supabase, ni plus ni moins', () => {
  assert.deepEqual(MODELES.map(m => m.slug).sort(), [...ATTENDUS].sort())
  const surDisque = fs.readdirSync(path.join(__dirname, '..', 'docs', 'emails', 'auth')).filter(f => f.endsWith('.html')).sort()
  assert.deepEqual(surDisque, ATTENDUS.map(s => `${s}.html`).sort(), 'un fichier en trop ou en moins dans docs/emails/auth')
})

test('LE TEST QUI COMPTE : chaque e-mail porte son lien, ou son code, et rien d autre', () => {
  for (const m of MODELES) {
    const html = rendre(m)
    const vues = html.match(/\{\{[^}]*\}\}/g) || []
    for (const v of vues) assert.ok(VARIABLES.has(v), `${m.slug} : variable inconnue ${v}`)
    const liens = vues.filter(v => v === '{{ .ConfirmationURL }}').length
    if (m.slug === 'reauthentication') {
      assert.equal(liens, 0, 'la réauthentification envoie un code, pas un lien')
      assert.equal(vues.filter(v => v === '{{ .Token }}').length, 1, 'le code doit figurer une fois')
    } else {
      // Trois fois : le bouton, puis le lien de secours (adresse et texte).
      assert.equal(liens, 3, `${m.slug} : le lien doit figurer dans le bouton et dans le lien de secours (adresse et texte)`)
      assert.equal(vues.filter(v => v === '{{ .Token }}').length, 0, `${m.slug} : aucun code`)
    }
  }
})

test('le changement d adresse nomme les deux adresses (il part aux deux)', () => {
  const html = rendre(parSlug['change-email-address'])
  assert.ok(html.includes('{{ .Email }}'))
  assert.ok(html.includes('{{ .NewEmail }}'))
})

test('aucun script, aucune ressource extérieure hormis le logo et le site', () => {
  for (const m of MODELES) {
    const html = rendre(m)
    assert.doesNotMatch(html, /<script|javascript:|<link|<iframe|<form/i, m.slug)
    const urls = html.match(/https?:\/\/[^\s"'<>)]+/g) || []
    for (const u of urls) {
      assert.ok(u === LOGO_URL || u === 'https://www.hotesmart.com', `${m.slug} : adresse inattendue ${u}`)
    }
    assert.ok(html.includes(`src="${LOGO_URL}"`), `${m.slug} : le logo manque`)
  }
})

test('le logo est un PNG présent dans le dépôt (Gmail et Outlook n affichent pas le SVG)', () => {
  assert.match(LOGO_URL, /^https:\/\/www\.hotesmart\.com\/.+\.png$/)
  const local = path.join(__dirname, '..', new URL(LOGO_URL).pathname)
  assert.ok(fs.existsSync(local), `${new URL(LOGO_URL).pathname} n'existe pas dans le dépôt`)
})

test('LE TEST QUI COMPTE : chaque couleur vient du thème clair de shared/theme.css', () => {
  const permises = new Set(Object.values(couleursDuTheme()))
  for (const m of MODELES) {
    for (const h of rendre(m).match(/#[0-9A-Fa-f]{6}\b/g) || []) {
      assert.ok(permises.has(h.toUpperCase()), `${m.slug} : ${h} n'est pas une couleur du thème`)
    }
  }
})

test('les couleurs suivent le thème : un jeton changé change l e-mail', () => {
  const theme = fs.readFileSync(path.join(__dirname, '..', 'shared', 'theme.css'), 'utf8')
  const vrai = couleursDuTheme(theme).ink
  const autre = couleursDuTheme(theme.replace(/(--ink:\s*)#[0-9A-Fa-f]{6}/, '$1#123456'))
  assert.equal(autre.ink, '#123456')
  assert.ok(rendre(parSlug['confirm-sign-up'], autre).includes('#123456'))
  assert.ok(!rendre(parSlug['confirm-sign-up'], autre).includes(vrai))
})

test('en français, sujet compris, et sans balise dans les textes', () => {
  for (const m of MODELES) {
    const html = rendre(m)
    assert.match(html, /<html lang="fr">/)
    assert.match(html, /<meta charset="UTF-8">/)
    assert.ok(m.sujet && m.sujet.includes('HôteSmart'), `${m.slug} : le sujet doit nommer HôteSmart`)
    assert.ok(html.includes(`<title>${m.sujet}</title>`))
    for (const t of [m.sujet, m.aperçu, m.titre, m.bouton, m.ignorer, ...m.paragraphes].filter(Boolean)) {
      assert.doesNotMatch(t, /[<>]/, `${m.slug} : balise dans un texte non échappé`)
    }
  }
})

test('typographie : aucun « ? », « : » ou « » » ne part seul à la ligne', () => {
  assert.equal(typo('Pas reçu ? Oui : « Mot »'), 'Pas reçu\u00a0? Oui\u00a0: «\u00a0Mot\u00a0»')
  for (const m of MODELES) {
    const html = rendre(m).replace(/<!--[\s\S]*?-->/g, '')
    assert.doesNotMatch(html, / [?!»]/, `${m.slug} : espace ordinaire devant un signe double`)
    assert.doesNotMatch(html, /[^\s>] :/, `${m.slug} : espace ordinaire devant deux-points`)
  }
})
