#!/usr/bin/env node
// scripts/copier-photos.js
// Spec : docs/specs/spec-messages-photos.md §4.2 et §9.
//
// LANCE LA COPIE DES PHOTOS A LA MAIN — la meme fonction que le cron messages
// (`copierPieces`, lib/messages/pieces.js). Pour la recette : STAGING N'A
// AUCUN CRON (docs/STAGING.md §1).
//
// Usage :
//   node --env-file=.env.staging scripts/copier-photos.js           (a blanc : la file seulement)
//   node --env-file=.env.staging scripts/copier-photos.js --go      (copie)
//
// ⚠ IL ECRIT (l'espace prive, et le statut des pieces) avec --go. Il refuse la
// production : la-bas, c'est le cron qui copie. Une base inconnue est refusee.
// ⚠ IL N'AFFICHE NI L'ADRESSE CHANNEX NI LE CHEMIN : une adresse de piece
// s'ouvre sans cle (mesure du 14 decembre 2026).
const { createClient } = require('@supabase/supabase-js')
const { nomDeLaBase } = require('../lib/empreinte-base')
const { copierPieces, TABLE } = require('../lib/messages/pieces')

const URL = process.env.SUPABASE_URL
const KEY = process.env.SUPABASE_SERVICE_KEY
if (!URL || !KEY) { console.error('SUPABASE_URL / SUPABASE_SERVICE_KEY requis.'); process.exit(1) }
const base = nomDeLaBase(URL)
if (base !== 'STAGING') {
  console.error(`REFUS : base ${base}. Ce script ne copie que sur staging ; en production, c'est le cron messages.`)
  process.exit(1)
}
const go = process.argv.includes('--go')

async function main () {
  const db = createClient(URL, KEY, { auth: { persistSession: false } })
  // Un COMPTE par statut, jamais une lecture de lignes : PostgREST tronque a
  // 1000 lignes sans erreur (review 1, constat 10).
  const lire = async () => {
    const n = {}
    for (const statut of ['a_copier', 'copiee', 'echec']) {
      const r = await db.from(TABLE).select('id', { count: 'exact', head: true }).eq('statut', statut)
      if (r.error) throw new Error(r.error.message)
      n[statut] = r.count
    }
    return n
  }
  console.log(`Base : ${base}`)
  console.log('Avant :', JSON.stringify(await lire()))
  if (!go) { console.log('A blanc : rien copie. Relancer avec --go.'); return }
  const bilan = await copierPieces(db, { echeance: Date.now() + 45000 })
  console.log('Copie :', JSON.stringify(bilan))
  console.log('Apres :', JSON.stringify(await lire()))
}

main().catch((e) => { console.error('ECHEC :', e.message); process.exitCode = 1 })
