#!/usr/bin/env node
/* Reconstruit le resume par nuit des comparables (`comparables_nuits`) depuis
 * les calendriers DEJA EN CACHE. À BLANC par défaut ; `--go` écrit.
 *
 * Usage :
 *   ENV_FILE=/chemin/.env.staging node scripts/resumer-comparables-nuits.js
 *   ENV_FILE=/chemin/.env.staging node scripts/resumer-comparables-nuits.js --go
 *
 * ⚠ IL NE PAIE RIEN, ET C'EST TOUTE SA RAISON D'ÊTRE. Il ne construit pas de
 * client AirROI : il relit `airroi_cache`, que le relevé mensuel remplit déjà.
 * Il sert à remplir la table au déploiement du sous-lot 4c sans attendre le
 * prochain relevé de chaque logement, et à la refaire si une écriture a échoué.
 *
 * ⚠ IL TOURNE AUSSI SUR LA PRODUCTION, à la différence de
 * `relever-comparables.js` : celui-là dépense, celui-ci non. Il n'écrit qu'un
 * résumé que le relevé suivant réécrira de toute façon. Mais la base doit être
 * NOMMÉE : une base inconnue est refusée.
 *
 * Spec : docs/specs/spec-yf-ecran-evenements.md §20.
 */
const fs = require('fs')
const path = require('path')

const envFile = process.env.ENV_FILE
if (!envFile) {
  console.error('ECHEC : ENV_FILE est obligatoire. Exemple :')
  console.error('  ENV_FILE=~/hotesmart/.env.staging node scripts/resumer-comparables-nuits.js')
  process.exit(2)
}
for (const l of fs.readFileSync(envFile, 'utf8').split('\n')) {
  const i = l.indexOf('=')
  if (i <= 0 || l.trim().startsWith('#')) continue
  process.env[l.slice(0, i).trim()] = l.slice(i + 1).trim().replace(/\r$/, '').replace(/^["']|["']$/g, '')
}

const { nomDeLaBase } = require(path.join('..', 'lib', 'empreinte-base'))
const url = process.env.SUPABASE_URL || ''
const nom = nomDeLaBase(url)
if (nom !== 'PRODUCTION' && nom !== 'STAGING') { console.error(`REFUS : base « ${nom} » non reconnue. Un résultat sans base nommée ne vaut rien.`); process.exit(3) }

const aGo = process.argv.includes('--go')
console.log(`Base : ${nom}`)
console.log(aGo ? 'Mode : RÉEL — le résumé sera écrit.' : 'Mode : À BLANC — rien ne sera écrit.')
console.log('Aucun appel AirROI : lecture du cache seulement.')
console.log('')

const { createClient } = require('@supabase/supabase-js')
const supabase = createClient(url, process.env.SUPABASE_SERVICE_KEY)
const { resumerLesNuits, ecrireLesNuits, calendriersDuCache } = require(path.join('..', 'lib', 'marche', 'comparables-nuits'))

// La même borne que le relevé : au-delà, la liste serait tronquée en silence.
const RETENUS_MAX = 2000

;(async () => {
  const { data: retenus, error } = await supabase
    .from('comparables_retenus').select('property_id, listing_id').eq('actif', true).limit(RETENUS_MAX + 1)
  if (error) { console.error('Lecture impossible :', error.message); process.exit(1) }
  if ((retenus || []).length > RETENUS_MAX) {
    console.error(`REFUS : plus de ${RETENUS_MAX} comparables actifs, la liste serait tronquée.`)
    process.exit(1)
  }
  const parBien = new Map()
  for (const r of retenus || []) {
    const k = String(r.property_id)
    if (!parBien.has(k)) parBien.set(k, [])
    parBien.get(k).push(String(r.listing_id))
  }
  console.log(`logements avec comparables actifs : ${parBien.size}`)
  let echecs = 0
  for (const [bien, listings] of parBien) {
    const calendriers = await calendriersDuCache(supabase, listings)
    const resume = resumerLesNuits({ calendriers })
    if (!resume) { console.log(`\n${bien} : aucun calendrier en cache sur ${listings.length} comparable(s) — rien à résumer`); continue }
    const avecMediane = resume.nuits.filter(n => n.mediane_cents !== null).length
    console.log(`\n${bien}`)
    console.log(`  calendriers en cache : ${calendriers.length} sur ${listings.length}`)
    console.log(`  relevé le            : ${resume.releveLe}`)
    console.log(`  nuits                : ${resume.nuits.length} (${resume.nuits[0].nuit} → ${resume.nuits[resume.nuits.length - 1].nuit})`)
    console.log(`  avec médiane         : ${avecMediane}`)
    if (!aGo) continue
    try {
      const r = await ecrireLesNuits(supabase, { propertyId: bien, resume })
      console.log(`  écrites              : ${r.ecrites}`)
      if (r.purge === 'en_echec') { echecs++; console.log(`  ⚠ ancien relevé non purgé : ${r.erreur}`) }
    } catch (e) { echecs++; console.log(`  ⚠ écriture en échec : ${e && e.message}`) }
  }
  if (!aGo) console.log('\nRelancer avec --go pour l écrire.')
  if (echecs) process.exit(1)
})().catch(e => { console.error('ECHEC :', e && e.message); process.exit(1) })
