#!/usr/bin/env node
// scripts/verifier-migration-messages-traductions.js
// Spec : docs/specs/spec-messages-traduction.md §11 (review 1, constat 10).
//
// PROUVE, SUR LA BASE, QUE LA MIGRATION 2026-12-10-messages-traductions EST
// POSEE ET FERMEE AU NAVIGATEUR, et que 2026-12-12-messages-a-traduire-
// voyageurs l'est aussi (la file rend les messages des voyageurs d'abord).
// Une regex sur le fichier SQL dit ce qu'on a ECRIT ; ce script dit ce que la
// base FAIT.
//
// Usage :
//   node --env-file=.env.staging scripts/verifier-migration-messages-traductions.js
//
// ⚠ LECTURE SEULE DANS LES TABLES DU PRODUIT : il n'y ecrit rien, il peut
// donc tourner sur la production. Il lit avec la cle de service (la table et
// les fonctions existent) et avec la cle publique (elles sont FERMEES au
// navigateur). Si TEST_EMAIL / TEST_PASSWORD sont fournis, il OUVRE UNE
// SESSION de ce compte (une ecriture dans `auth`, rien d'autre) pour verifier
// le refus a une session connectee aussi.
//
// ⚠ UN ECHEC SORT EN ECHEC : `ko()` pose le code de sortie des le premier
// defaut, et le bilan final le redit.
const crypto = require('node:crypto')
const { createClient } = require('@supabase/supabase-js')
const { nomDeLaBase } = require('../lib/empreinte-base')
const { ordreDeLaFile } = require('../lib/messages/traduction')

const URL = process.env.SUPABASE_URL
const KEY = process.env.SUPABASE_SERVICE_KEY
const ANON = process.env.SUPABASE_ANON_KEY
if (!URL || !KEY || !ANON) {
  console.error('SUPABASE_URL / SUPABASE_SERVICE_KEY / SUPABASE_ANON_KEY requis.')
  process.exit(1)
}
const projet = String(URL).replace(/^https?:\/\//, '').split('.')[0]
// ⚠ UNE BASE QU'ON NE RECONNAIT PAS EST REFUSEE (regle des scripts,
// lib/empreinte-base.js) : un resultat dont personne ne peut dire de quelle
// base il vient ne prouve rien. Staging et production sont admis — le script
// n'ecrit dans aucune table du produit.
const base = nomDeLaBase(URL)
if (base === 'INCONNUE') {
  console.error(`ECHEC : base inconnue (« ${projet} ») — ni staging ni production.`)
  process.exit(1)
}

let echecs = 0
const ok = (m) => console.log(`  ok    ${m}`)
const ko = (m) => { console.error(`  ECHEC ${m}`); echecs++; process.exitCode = 1 }
const md5 = (s) => crypto.createHash('md5').update(s, 'utf8').digest('hex')
const ARGS_FILE = { p_limite: 0, p_depuis: new Date().toISOString(), p_aujourdhui: new Date().toISOString().slice(0, 10),
  p_echec_avant: new Date().toISOString(), p_echecs_max: 5, p_longueur_max: 3000 }

// ⚠ UN REFUS, C'EST LE CODE 42501 (« permission denied »), ET RIEN D'AUTRE
// (review 2, constat 1). « 0 ligne » n'est PAS un refus : juste apres la
// migration la table est vide, et une table OUVERTE rendrait aussi 0 ligne —
// le cron la remplirait ensuite, lisible par tous. Et une autre erreur (cle
// publique fausse, « Invalid API key ») ne prouve rien non plus.
const refusVrai = (r) => !!(r && r.error && String(r.error.code) === '42501')
async function refuse (client, etiquette) {
  const lecture = await client.from('messages_traductions').select('message_id').limit(1)
  if (refusVrai(lecture)) ok(`${etiquette} : la table est refusee (42501)`)
  else ko(`${etiquette} : la table n'est PAS refusee — ${lecture.error ? (lecture.error.code || '?') + ' ' + lecture.error.message : (lecture.data || []).length + ' ligne(s), sans refus'}`)
  for (const [fonction, args] of [['messages_a_traduire', ARGS_FILE], ['message_empreinte', { p_body: 'x' }]]) {
    const r = await client.rpc(fonction, args)
    if (refusVrai(r)) ok(`${etiquette} : ${fonction} refusee (42501)`)
    else ko(`${etiquette} : ${fonction} n'est PAS refusee — ${r.error ? (r.error.code || '?') + ' ' + r.error.message : 'executee'}`)
  }
}

// ⚠ L'ORDRE DE LA FILE, MESURE SUR LA BASE (migration 2026-12-12) : les
// messages des voyageurs d'abord. La file ne rend pas la direction : elle se
// relit dans `messages` pour les identifiants rendus, en lecture seule.
// « ok » exige la PREUVE : un voyageur place devant un message de l'hote plus
// recent que lui, ce que l'ancien tri par date ne fait jamais (review,
// constat 2). Sans ce cas, la file ne departage pas les deux fonctions : le
// script le dit (« -- ») et le bilan final aussi, au lieu de compter un « ok ».
let ordreProuve = false
async function ordreMesure (service, lignes) {
  const file = lignes || []
  if (!file.length) { console.log('  --    ordre voyageurs d\'abord NON prouve : file vide'); return }
  const d = await service.from('messages').select('id, direction').in('id', file.map(l => l.id))
  if (d.error) { ko('directions de la file illisibles : ' + d.error.message); return }
  const par = new Map((d.data || []).map(r => [r.id, r.direction]))
  // Un message supprime entre les deux lectures est compte a part, hors mesure.
  const o = ordreDeLaFile(file.map(l => (par.has(l.id) ? { direction: par.get(l.id), created_at: l.created_at } : null)))
  if (o.absents) console.log(`  --    ${o.absents} message(s) introuvable(s) a la relecture, hors mesure`)
  if (o.rupture >= 0) ko(`file : un message de voyageur en position ${o.rupture + 1}, apres un message de l'hote — la migration 2026-12-12 (voyageurs d'abord) n'est pas posee`)
  else if (o.prouve) { ordreProuve = true; ok(`file : les ${o.entrants} message(s) de voyageur passent avant les ${o.autres} autre(s), y compris devant des messages de l'hote plus recents (ordre prouve)`) }
  else console.log(`  --    ordre voyageurs d'abord NON prouve : ${o.entrants} message(s) de voyageur, ${o.autres} autre(s), aucun voyageur devant un message de l'hote plus recent`)
}

async function main () {
  console.log(`Base : ${base} (${projet})`)
  const service = createClient(URL, KEY, { auth: { persistSession: false } })

  // 1. Posee : la table, l'empreinte, la file.
  const t = await service.from('messages_traductions').select('message_id, empreinte, textes, traduit_le, echec_le, echec_empreinte, echecs').limit(0)
  if (t.error) ko('table messages_traductions illisible : ' + (t.error.code || '') + ' ' + t.error.message)
  else ok('table messages_traductions presente, colonnes attendues')
  const e = await service.rpc('message_empreinte', { p_body: 'Hola, llegamos a las 18h' })
  if (e.error) ko('message_empreinte : ' + e.error.message)
  else if (e.data !== md5('Hola, llegamos a las 18h')) ko(`message_empreinte rend ${e.data}, le JS attend ${md5('Hola, llegamos a las 18h')}`)
  else ok('message_empreinte = md5 du texte, comme lib/messages/traduction.js')
  const f = await service.rpc('messages_a_traduire', ARGS_FILE)
  if (f.error) ko('messages_a_traduire : ' + f.error.message)
  else ok(`messages_a_traduire executable par le service (${Array.isArray(f.data) ? f.data.length : '?'} ligne pour une limite de 0)`)
  const plein = await service.rpc('messages_a_traduire', { ...ARGS_FILE, p_limite: 100, p_depuis: new Date(Date.now() - 48 * 3600e3).toISOString() })
  if (plein.error) ko('file : ' + plein.error.message)
  else {
    ok(`file du jour : ${plein.data.length} message(s) a traduire`)
    await ordreMesure(service, plein.data)
  }

  // 2. Fermee : ni le visiteur, ni une session connectee.
  await refuse(createClient(URL, ANON, { auth: { persistSession: false } }), 'visiteur (cle publique)')
  if (process.env.TEST_EMAIL && process.env.TEST_PASSWORD) {
    const connecte = createClient(URL, ANON, { auth: { persistSession: false } })
    const s = await connecte.auth.signInWithPassword({ email: process.env.TEST_EMAIL, password: process.env.TEST_PASSWORD })
    if (s.error) ko('connexion du compte test : ' + s.error.message)
    else await refuse(connecte, 'session connectee')
  } else {
    console.log('  --    session connectee non verifiee (TEST_EMAIL / TEST_PASSWORD absents)')
  }

  if (echecs) console.log(`\nECHEC : ${echecs} defaut(s).`)
  else {
    console.log('\nOK : migration posee, fermee au navigateur.')
    if (!ordreProuve) console.log('Ordre « voyageurs d\'abord » NON prouve sur cette file (rien qui departage les deux tris) : pas une preuve que la migration 2026-12-12 est posee.')
  }
}

main().catch((err) => { console.error('ECHEC inattendu :', err.message); process.exitCode = 1 })
