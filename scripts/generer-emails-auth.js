#!/usr/bin/env node
// scripts/generer-emails-auth.js
//
// Régénère les six modèles d'e-mails d'authentification de Supabase dans
// docs/emails/auth/, depuis lib/emails-auth.js et les couleurs de
// shared/theme.css. Usage : node scripts/generer-emails-auth.js
//
// tests/emails-auth-v5.test.js refuse un fichier en retard sur sa source : un
// modèle retouché à la main, ou une couleur du thème changée sans régénérer,
// est un rouge.

const fs = require('fs')
const path = require('path')
const { MODELES, rendre, couleursDuTheme } = require('../lib/emails-auth')

const DOSSIER = path.join(__dirname, '..', 'docs', 'emails', 'auth')

function fichiers () {
  const c = couleursDuTheme()
  return MODELES.map(m => ({ chemin: path.join(DOSSIER, `${m.slug}.html`), contenu: rendre(m, c) }))
}

if (require.main === module) {
  fs.mkdirSync(DOSSIER, { recursive: true })
  for (const f of fichiers()) {
    fs.writeFileSync(f.chemin, f.contenu)
    console.log('écrit :', path.relative(path.join(__dirname, '..'), f.chemin))
  }
}

module.exports = { fichiers, DOSSIER }
