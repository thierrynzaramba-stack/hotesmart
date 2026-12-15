#!/usr/bin/env node
/* Reconstruit le resume par nuit des comparables (`comparables_nuits`) depuis
 * les calendriers DEJA EN CACHE. À BLANC par défaut ; `--go` écrit.
 *
 * Usage :
 *   ENV_FILE=/chemin/.env.staging node scripts/resumer-comparables-nuits.js
 *   ENV_FILE=/chemin/.env.staging node scripts/resumer-comparables-nuits.js --go
 *   … --go --forcer   (réécrit un lot identique : après un changement de la
 *                       règle de calcul seulement)
 *
 * ⚠ IL NE REMPLACE JAMAIS UN LOT PLUS RÉCENT, et il ne lit que les captures de
 * moins de 28 jours — la fraîcheur du RELEVÉ, pas celle du cache (90 jours).
 * Le writer refuse le premier cas, `calendriersDuCache` le second.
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
const forcer = process.argv.includes('--forcer')
console.log(`Base : ${nom}`)
console.log(aGo ? 'Mode : RÉEL — le résumé sera écrit.' : 'Mode : À BLANC — rien ne sera écrit.')
console.log('Aucun appel AirROI : lecture du cache seulement.')
console.log('')

const { createClient } = require('@supabase/supabase-js')
const supabase = createClient(url, process.env.SUPABASE_SERVICE_KEY)
const { resumerLesNuits, ecrireLesNuits, calendriersDuCache } = require(path.join('..', 'lib', 'marche', 'comparables-nuits'))
const { FRAICHEUR_RELEVE_JOURS } = require(path.join('..', 'lib', 'marche', 'comparables-releves'))

// ⚠ PAGINÉ PAR CURSEUR : PostgREST rend 1000 lignes SANS erreur, quel que soit
// le `.limit()` demandé. Une borne à 2001 ne pouvait donc jamais se déclencher
// (review du 14 décembre, constat 4).
async function retenusActifs () {
  const tout = []
  let apres = 0
  for (;;) {
    const { data, error } = await supabase
      .from('comparables_retenus').select('id, property_id, listing_id')
      .eq('actif', true).gt('id', apres).order('id', { ascending: true }).limit(500)
    if (error) throw new Error(`Lecture impossible : ${error.message}`)
    tout.push(...(data || []))
    if (!data || data.length < 500) return tout
    apres = data[data.length - 1].id
  }
}

;(async () => {
  const retenus = await retenusActifs()
  const parBien = new Map()
  for (const r of retenus) {
    const k = String(r.property_id)
    if (!parBien.has(k)) parBien.set(k, [])
    parBien.get(k).push(String(r.listing_id))
  }
  console.log(`logements avec comparables actifs : ${parBien.size}`)
  let echecs = 0
  for (const [bien, listings] of parBien) {
    const calendriers = await calendriersDuCache(supabase, listings, { fraicheurJours: FRAICHEUR_RELEVE_JOURS })
    const resume = resumerLesNuits({ calendriers })
    if (!resume) { console.log(`\n${bien} : aucune nuit à résumer (${calendriers.length} calendrier(s) de moins de ${FRAICHEUR_RELEVE_JOURS} jours sur ${listings.length})`); continue }
    const avecMediane = resume.nuits.filter(n => n.mediane_cents !== null).length
    console.log(`\n${bien}`)
    console.log(`  calendriers en cache : ${calendriers.length} sur ${listings.length}`)
    console.log(`  relevé le            : ${resume.releveLe}`)
    console.log(`  nuits                : ${resume.nuits.length} (${resume.nuits[0].nuit} → ${resume.nuits[resume.nuits.length - 1].nuit})`)
    console.log(`  avec médiane         : ${avecMediane}`)
    if (!aGo) continue
    try {
      const r = await ecrireLesNuits(supabase, { propertyId: bien, resume, forcer })
      if (r.garde === 'plus_recent_en_place') console.log('  rien écrit           : un relevé plus récent est en place')
      else if (r.garde === 'deja_a_jour') console.log('  rien écrit           : ce relevé est déjà en place (--forcer pour le réécrire)')
      else console.log(`  écrites              : ${r.ecrites}`)
      if (r.purge === 'en_echec') { echecs++; console.log(`  ⚠ ancien relevé non purgé : ${r.erreur}`) }
    } catch (e) { echecs++; console.log(`  ⚠ écriture en échec : ${e && e.message}`) }
  }
  if (!aGo) console.log('\nRelancer avec --go pour l écrire.')
  if (echecs) process.exit(1)
})().catch(e => { console.error('ECHEC :', e && e.message); process.exit(1) })
