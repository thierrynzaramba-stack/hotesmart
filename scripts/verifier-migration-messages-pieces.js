#!/usr/bin/env node
// scripts/verifier-migration-messages-pieces.js
// Spec : docs/specs/spec-messages-photos.md §3 et §7.
//
// PROUVE, SUR LA BASE, QUE LA MIGRATION 2026-12-15-messages-pieces EST POSEE
// ET FERMEE : la table existe avec ses colonnes, elle est refusee au
// navigateur (visiteur et session connectee), et l'espace `messages-photos`
// existe, PRIVE, avec sa limite de taille et ses types d'image. Une regex sur
// le fichier SQL dit ce qu'on a ECRIT ; ce script dit ce que la base FAIT.
//
// Usage :
//   node --env-file=.env.staging scripts/verifier-migration-messages-pieces.js
//
// ⚠ LECTURE SEULE DANS LES TABLES DU PRODUIT : il n'y ecrit rien, il peut
// donc tourner sur la production. Si TEST_EMAIL / TEST_PASSWORD sont fournis,
// il OUVRE UNE SESSION de ce compte (une ecriture dans `auth`, rien d'autre).
//
// ⚠ UN ECHEC SORT EN ECHEC : `ko()` pose le code de sortie.
const { createClient } = require('@supabase/supabase-js')
const { nomDeLaBase } = require('../lib/empreinte-base')
const { BUCKET, TABLE, MAX_OCTETS } = require('../lib/messages/pieces')

const URL = process.env.SUPABASE_URL
const KEY = process.env.SUPABASE_SERVICE_KEY
const ANON = process.env.SUPABASE_ANON_KEY
if (!URL || !KEY || !ANON) {
  console.error('SUPABASE_URL / SUPABASE_SERVICE_KEY / SUPABASE_ANON_KEY requis.')
  process.exit(1)
}
const projet = String(URL).replace(/^https?:\/\//, '').split('.')[0]
const base = nomDeLaBase(URL)
if (base === 'INCONNUE') {
  console.error(`ECHEC : base inconnue (« ${projet} ») — ni staging ni production.`)
  process.exit(1)
}

let echecs = 0
const ok = (m) => console.log(`  ok    ${m}`)
const ko = (m) => { console.error(`  ECHEC ${m}`); echecs++; process.exitCode = 1 }

// Un refus, c'est 42501 et rien d'autre : « 0 ligne » ne prouve pas un refus
// (la table est vide juste apres la migration).
const refusVrai = (r) => !!(r && r.error && String(r.error.code) === '42501')
async function refuse (client, etiquette) {
  const r = await client.from(TABLE).select('id').limit(1)
  if (refusVrai(r)) ok(`${etiquette} : la table est refusee (42501)`)
  else ko(`${etiquette} : la table n'est PAS refusee — ${r.error ? (r.error.code || '?') + ' ' + r.error.message : (r.data || []).length + ' ligne(s), sans refus'}`)
}

const TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif']

async function main () {
  console.log(`Base : ${base} (${projet})`)
  const service = createClient(URL, KEY, { auth: { persistSession: false } })

  // 1. La table, ses colonnes, et la jointure que /api/messages embarque.
  const t = await service.from(TABLE)
    .select('id, message_id, user_id, ordre, source_url, statut, chemin, type_mime, octets, echecs, motif, cree_le, copiee_le')
    .limit(0)
  if (t.error) ko(`table ${TABLE} illisible : ${t.error.code || ''} ${t.error.message}`)
  else ok(`table ${TABLE} presente, colonnes attendues`)
  const j = await service.from('messages').select('id, pieces:messages_pieces(ordre, statut, chemin)').limit(1)
  if (j.error) ko(`jointure messages -> ${TABLE} : ${j.error.code || ''} ${j.error.message}`)
  else ok('jointure messages -> messages_pieces connue de PostgREST')
  const file = await service.from(TABLE).select('id', { count: 'exact', head: true }).eq('statut', 'a_copier')
  if (file.error) ko('file de copie illisible : ' + file.error.message)
  else ok(`file de copie : ${file.count} piece(s) a copier`)

  // 2. L'espace : present, PRIVE, borne.
  const b = await service.storage.getBucket(BUCKET)
  if (b.error || !b.data) ko(`espace ${BUCKET} absent : ${b.error ? b.error.message : 'rien'}`)
  else {
    const e = b.data
    if (e.public !== false) ko(`espace ${BUCKET} PUBLIC — il doit etre prive`)
    else ok(`espace ${BUCKET} prive`)
    if (Number(e.file_size_limit) !== MAX_OCTETS) ko(`limite de taille ${e.file_size_limit}, attendu ${MAX_OCTETS}`)
    else ok(`limite de taille ${MAX_OCTETS} octets`)
    const types = [...(e.allowed_mime_types || [])].sort()
    if (JSON.stringify(types) !== JSON.stringify([...TYPES].sort())) ko(`types admis ${types.join(', ') || '(aucun filtre)'}`)
    else ok(`types admis : ${types.join(', ')}`)
  }

  // 3. Fermee au navigateur : la table, ET l'espace. `public: false` ne suffit
  // pas : une regle d'acces trop large posee depuis le tableau de bord
  // ouvrirait la liste des fichiers (review 1, constat 12). On compare ce que
  // le service voit a ce que voit la cle publique.
  const visiteur = createClient(URL, ANON, { auth: { persistSession: false } })
  await refuse(visiteur, 'visiteur (cle publique)')
  const vu = await service.storage.from(BUCKET).list('', { limit: 1 })
  const cache = await visiteur.storage.from(BUCKET).list('', { limit: 1 })
  if (vu.error) ko(`espace illisible par le service : ${vu.error.message}`)
  else if (!(vu.data || []).length) console.log('  --    espace vide : le refus de lister au visiteur n\'est PAS prouve (aucun fichier a cacher)')
  else if (cache.error || !(cache.data || []).length) ok('visiteur : l\'espace ne lui montre aucun fichier')
  else ko(`visiteur : l'espace lui montre ${cache.data.length} entree(s) — une regle d'acces l'ouvre`)
  if (process.env.TEST_EMAIL && process.env.TEST_PASSWORD) {
    const connecte = createClient(URL, ANON, { auth: { persistSession: false } })
    const s = await connecte.auth.signInWithPassword({ email: process.env.TEST_EMAIL, password: process.env.TEST_PASSWORD })
    if (s.error) ko('connexion du compte test : ' + s.error.message)
    else await refuse(connecte, 'session connectee')
  } else {
    console.log('  --    session connectee non verifiee (TEST_EMAIL / TEST_PASSWORD absents)')
  }

  console.log(echecs ? `\nECHEC : ${echecs} defaut(s).` : '\nOK : migration posee, table fermee au navigateur, espace prive.')
}

main().catch((err) => { console.error('ECHEC inattendu :', err.message); process.exitCode = 1 })
