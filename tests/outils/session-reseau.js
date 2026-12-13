'use strict'
// Les deux règles de session de shared/supabase.js (spec-session-iphone.md),
// LUES DANS LE FICHIER et évaluées hors navigateur : le module importe
// supabase-js depuis un CDN, donc il ne se charge pas sous Node. Les tests
// exécutent ainsi la VRAIE règle, jamais une copie qui pourrait diverger.
const fs = require('fs')
const path = require('path')

const SOURCE = fs.readFileSync(path.join(__dirname, '..', '..', 'shared', 'supabase.js'), 'utf8')

function extraire (nom) {
  const debut = SOURCE.search(new RegExp(`^export (?:async )?function ${nom}\\b`, 'm'))
  if (debut < 0) throw new Error(`shared/supabase.js : ${nom} introuvable`)
  const fin = SOURCE.indexOf('\n}\n', debut)
  return SOURCE.slice(debut, fin + 2).replace(/^export /, '')
}

// `supabase` : le double du client, seul point injecté.
function reglesDeSession (supabase) {
  // eslint-disable-next-line no-new-func
  return new Function('supabase', `${extraire('estPanneReseau')}\n${extraire('lireSession')}\nreturn { estPanneReseau, lireSession }`)(supabase)
}

const { estPanneReseau } = reglesDeSession(null)

module.exports = { reglesDeSession, estPanneReseau }
