// tests/fiches-menage.test.js
// Lot 1 du chantier fiches ménage (spec docs/specs/spec-fiches-menage.md §3) :
// la fiche d'un logement — quatre blocs, un texte et jusqu'à 8 photos chacun —
// écrite par l'hôte (/api/menages), lue par la prestataire (/api/menages-public).
//
// Quatre étages, chacun prouvé où il vit :
//   1. le module (lib/cleaning/fiche.js) : cloisonnement, bornes, ordre fichier
//      puis ligne, trois issues (ok / refus / panne) ;
//   2. la migration, APPLIQUÉE à un vrai Postgres (PGlite) : la borne des
//      8 photos tenue en base, la RLS, le contrôle ;
//   3. les deux endpoints, avec leurs gardes ;
//   4. les écrans : ce qui ne doit jamais y être (un champ de code), et ce qui
//      doit y être (les portes, la garde de l'aperçu, le cache préservé).
//
// Aucune date lue à l'horloge : rien ici ne dépend du jour.

process.env.SUPABASE_URL = process.env.SUPABASE_URL || 'http://localhost:54321'
process.env.SUPABASE_SERVICE_KEY = process.env.SUPABASE_SERVICE_KEY || 'test-key'

const test = require('node:test')
const assert = require('node:assert')
const fs = require('node:fs')
const path = require('node:path')
const Module = require('node:module')
const { baseEnregistreuse, filtre } = require('./outils/base-enregistreuse')

const RACINE = path.join(__dirname, '..')
const lire = (...p) => fs.readFileSync(path.join(RACINE, ...p), 'utf8')
const fiche = require('../lib/cleaning/fiche')

const U = '11111111-1111-4111-8111-111111111111'      // le compte
const MEMBRE = '22222222-2222-4222-8222-222222222222'
const BIEN = '209413'
const JPEG = Buffer.concat([Buffer.from([0xFF, 0xD8, 0xFF, 0xE0]), Buffer.alloc(200, 1)])
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4E, 0x47]), Buffer.alloc(200, 1)])
const PHOTO_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'

// Chaque requête sur une table de la fiche porte le compte ET le bien.
function cloisonnee (requetes, tables = ['menage_fiches', 'menage_fiche_photos']) {
  const vues = requetes.filter(r => tables.includes(r.table) && r.op !== 'insert' && r.op !== 'upsert')
  for (const r of vues) {
    assert.strictEqual(filtre(r, 'user_id'), U, `${r.table} ${r.op} sans le compte`)
    assert.strictEqual(String(filtre(r, 'property_id')), BIEN, `${r.table} ${r.op} sans le bien`)
  }
  return vues.length
}

// ─── 1. Le module ───────────────────────────────────────────────────────────

test('QUATRE BLOCS FIXES, dans l’ordre de l’écran, et la migration tient la même liste', () => {
  assert.deepStrictEqual(fiche.RUBRIQUES, ['acces', 'deroule', 'equipements', 'mise_en_place'])
  assert.deepStrictEqual(Object.keys(fiche.ficheVide()), fiche.RUBRIQUES)
  const sql = lire('migrations', '2026-12-22-menage-fiches.sql')
  for (const r of fiche.RUBRIQUES) assert.ok(sql.includes(`'${r}'`), `${r} dans la contrainte`)
  assert.ok(sql.includes(`char_length(texte) <= ${fiche.TEXTE_MAX}`), 'la borne du texte est la même')
  assert.ok(sql.includes(`n >= ${fiche.PHOTOS_MAX}`), 'la borne des photos est la même')
  for (const l of sql.split('\n')) assert.ok(l.length < 60, `ligne trop longue (collage manuel) : ${l}`)
  // Constat 6 de la review finale : la fonction fixe son search_path.
  const fonction = sql.match(/create or replace function\s+public\.menage_fiche_photos_max\(\)[\s\S]*?as \$\$/)[0]
  assert.match(fonction, /\n\s*set search_path = public\s*\n/)
})

test('AUCUN CODE D’ACCÈS (décision D2) : ni colonne, ni champ, dans la base comme dans le module', () => {
  const sql = lire('migrations', '2026-12-22-menage-fiches.sql').replace(/--.*$/gm, '')
  assert.ok(!/\bcode\b/i.test(sql), 'une colonne de code dans la migration')
  assert.ok(!fiche.RUBRIQUES.some(r => /code/.test(r)))
})

test('lireFiche : les quatre blocs TOUJOURS présents, cloisonnés par compte ET bien, photos signées', async () => {
  const { client, requetes, gestes } = baseEnregistreuse((r) => {
    if (r.table === 'menage_fiches') return { data: [{ rubrique: 'acces', texte: 'Porte vitrée à droite', maj_le: '2026-12-22T10:00:00Z' }] }
    if (r.table === 'menage_fiche_photos') return { data: [
      { id: 'p1', rubrique: 'mise_en_place', chemin: `${U}/p1.jpg`, legende: 'Le lit', ordre: 1 },
      { id: 'p2', rubrique: 'inconnue', chemin: `${U}/p2.jpg`, legende: '', ordre: 2 }
    ] }
  })
  const r = await fiche.lireFiche(client, { userId: U, propertyId: BIEN })
  assert.ok(r.ok)
  assert.deepStrictEqual(Object.keys(r.rubriques), fiche.RUBRIQUES)
  assert.strictEqual(r.rubriques.acces.texte, 'Porte vitrée à droite')
  assert.strictEqual(r.rubriques.deroule.texte, '')
  assert.deepStrictEqual(r.rubriques.mise_en_place.photos.map(p => p.id), ['p1'], 'une rubrique inconnue ne sort pas')
  assert.match(r.rubriques.mise_en_place.photos[0].url, /lire/)
  assert.strictEqual(cloisonnee(requetes), 2)
  const s = gestes.find(g => g.nom === 'createSignedUrls')
  assert.strictEqual(s.bucket, 'menage-fiches')
  assert.ok(s.args[1] <= 3600, 'une URL signée vit une heure au plus')
})

test('lireFiche : une photo SANS URL signée n’est pas montrée (pas d’image cassée chez elle)', async () => {
  const { client } = baseEnregistreuse((r) => {
    if (r.table === 'menage_fiche_photos') return { data: [
      { id: 'p1', rubrique: 'acces', chemin: `${U}/p1.jpg`, legende: '', ordre: 1 },
      { id: 'p2', rubrique: 'acces', chemin: `${U}/p2.jpg`, legende: '', ordre: 2 }] }
    return { data: [] }
  }, { createSignedUrls: (chemins) => ({ data: [{ path: chemins[0], signedUrl: 'https://s/1', error: null },
                                                { path: chemins[1], signedUrl: null, error: 'absent' }], error: null }) })
  const r = await fiche.lireFiche(client, { userId: U, propertyId: BIEN })
  assert.deepStrictEqual(r.rubriques.acces.photos.map(p => p.id), ['p1'])
})

test('lireFiche : UNE PANNE N’EST PAS UNE FICHE VIDE — base ou stockage', async () => {
  const base = baseEnregistreuse((r) => r.table === 'menage_fiches' ? { error: { message: 'timeout' } } : { data: [] })
  assert.deepStrictEqual(await fiche.lireFiche(base.client, { userId: U, propertyId: BIEN }), { panne: true })
  const stock = baseEnregistreuse((r) => r.table === 'menage_fiche_photos'
    ? { data: [{ id: 'p1', rubrique: 'acces', chemin: 'x', ordre: 1 }] } : { data: [] },
  { createSignedUrls: () => ({ data: null, error: { message: '503' } }) })
  assert.deepStrictEqual(await fiche.lireFiche(stock.client, { userId: U, propertyId: BIEN }), { panne: true })
})

test('ecrireTexte : refus d’un bloc inconnu et d’un texte trop long, sans rien écrire', async () => {
  const { client, requetes } = baseEnregistreuse()
  assert.deepStrictEqual(await fiche.ecrireTexte(client, { userId: U, propertyId: BIEN, rubrique: 'code', texte: 'x' }), { refus: 'rubrique' })
  assert.deepStrictEqual(await fiche.ecrireTexte(client, { userId: U, propertyId: BIEN, rubrique: 'acces', texte: 'x'.repeat(2001) }), { refus: 'texte_trop_long' })
  assert.strictEqual(requetes.length, 0)
})

test('ecrireTexte : un upsert sur (compte, bien, bloc), retours à la ligne unifiés, auteur gardé', async () => {
  const { client, requetes } = baseEnregistreuse()
  const r = await fiche.ecrireTexte(client, { userId: U, propertyId: BIEN, rubrique: 'deroule', texte: 'Salle de bain\r\nPuis la cuisine  \n\n', par: MEMBRE })
  assert.ok(r.ok)
  assert.strictEqual(r.texte, 'Salle de bain\nPuis la cuisine')
  const up = requetes.find(q => q.op === 'upsert')
  assert.strictEqual(up.table, 'menage_fiches')
  assert.deepStrictEqual({ u: up.charge.user_id, b: up.charge.property_id, r: up.charge.rubrique, par: up.charge.maj_par },
                         { u: U, b: BIEN, r: 'deroule', par: MEMBRE })
  assert.strictEqual(up.options.onConflict, 'user_id,property_id,rubrique')
  const panne = baseEnregistreuse(() => ({ error: { message: 'x' } }))
  assert.deepStrictEqual(await fiche.ecrireTexte(panne.client, { userId: U, propertyId: BIEN, rubrique: 'acces', texte: 'a' }), { panne: true })
})

test('ajouterPhoto : le CONTENU décide (JPEG), la taille est bornée, et rien n’est envoyé sur un refus', async () => {
  const { client, gestes } = baseEnregistreuse(() => ({ data: [] }))
  assert.deepStrictEqual(await fiche.ajouterPhoto(client, { userId: U, propertyId: BIEN, rubrique: 'acces', octets: PNG }), { refus: 'type' })
  const gros = Buffer.concat([JPEG, Buffer.alloc(fiche.TAILLE_MAX)])
  assert.deepStrictEqual(await fiche.ajouterPhoto(client, { userId: U, propertyId: BIEN, rubrique: 'acces', octets: gros }), { refus: 'taille' })
  assert.deepStrictEqual(await fiche.ajouterPhoto(client, { userId: U, propertyId: BIEN, rubrique: 'x', octets: JPEG }), { refus: 'rubrique' })
  assert.strictEqual(gestes.length, 0)
})

test('ajouterPhoto : 8 photos déjà là → refus PROPRE avant tout envoi', async () => {
  const { client, gestes } = baseEnregistreuse((r) => r.table === 'menage_fiche_photos' && r.op === 'select'
    ? { data: Array.from({ length: 8 }, (_, i) => ({ ordre: i + 1 })) } : { data: null })
  assert.deepStrictEqual(await fiche.ajouterPhoto(client, { userId: U, propertyId: BIEN, rubrique: 'acces', octets: JPEG }), { refus: 'trop_de_photos' })
  assert.strictEqual(gestes.length, 0)
})

test('ajouterPhoto : le fichier dans le bucket PRIVÉ, nom aléatoire SANS compte ni bien ; puis la ligne, à la suite', async () => {
  const { client, requetes, gestes } = baseEnregistreuse((r) => r.table === 'menage_fiche_photos' && r.op === 'select'
    ? { data: [{ ordre: 1 }, { ordre: 4 }] } : { data: null })
  const r = await fiche.ajouterPhoto(client, { userId: U, propertyId: BIEN, rubrique: 'mise_en_place', octets: JPEG, legende: '  Le   lit ' })
  assert.ok(r.ok)
  const up = gestes.find(g => g.nom === 'upload')
  assert.strictEqual(up.bucket, 'menage-fiches')
  assert.match(up.args[0], /^[0-9a-f-]{36}\.jpg$/)
  assert.ok(!up.args[0].includes(BIEN) && !up.args[0].includes(U), 'le chemin ne révèle ni le bien ni le compte (il voyage dans l’URL signée)')
  assert.strictEqual(up.args[2].upsert, false)
  const ins = requetes.find(q => q.op === 'insert')
  assert.deepStrictEqual({ chemin: ins.charge.chemin, ordre: ins.charge.ordre, legende: ins.charge.legende, u: ins.charge.user_id, b: ins.charge.property_id },
                         { chemin: up.args[0], ordre: 5, legende: 'Le lit', u: U, b: BIEN })
  assert.strictEqual(r.photo.legende, 'Le lit')
})

test('ajouterPhoto : la ligne refusée → le fichier est RETIRÉ ; la borne de la base devient un refus propre', async () => {
  for (const [msg, attendu] of [['timeout', { panne: true }], ['menage_fiche_photos_max', { refus: 'trop_de_photos' }]]) {
    const { client, gestes } = baseEnregistreuse((r) => r.op === 'insert' ? { error: { message: msg } } : { data: [] })
    assert.deepStrictEqual(await fiche.ajouterPhoto(client, { userId: U, propertyId: BIEN, rubrique: 'acces', octets: JPEG }), attendu)
    const up = gestes.find(g => g.nom === 'upload'); const rm = gestes.find(g => g.nom === 'remove')
    assert.ok(rm, `aucun retrait du fichier après « ${msg} »`)
    assert.deepStrictEqual(rm.args[0], [up.args[0]])
  }
})

test('retirerPhoto : la ligne d’abord, cloisonnée ; le fichier ensuite ; une photo d’ailleurs est introuvable', async () => {
  const { client } = baseEnregistreuse()
  assert.deepStrictEqual(await fiche.retirerPhoto(client, { userId: U, propertyId: BIEN, photoId: 'pas-un-uuid' }), { refus: 'photo' })
  const vide = baseEnregistreuse((r) => r.op === 'delete' ? { data: [] } : { data: null })
  assert.deepStrictEqual(await fiche.retirerPhoto(vide.client, { userId: U, propertyId: BIEN, photoId: PHOTO_ID }), { refus: 'introuvable' })
  assert.strictEqual(vide.gestes.length, 0, 'aucun fichier touché pour une photo introuvable')
  const ok = baseEnregistreuse((r) => r.op === 'delete' ? { data: [{ chemin: `${U}/x.jpg` }] } : { data: null })
  assert.deepStrictEqual(await fiche.retirerPhoto(ok.client, { userId: U, propertyId: BIEN, photoId: PHOTO_ID }), { ok: true })
  const del = ok.requetes.find(q => q.op === 'delete')
  assert.strictEqual(filtre(del, 'id'), PHOTO_ID)
  cloisonnee(ok.requetes)
  assert.deepStrictEqual(ok.gestes.find(g => g.nom === 'remove').args[0], [`${U}/x.jpg`])
})

test('biensConfies : liaison ACTIVE ou ménage qu’elle porte, bornés par le périmètre du lien ; panne = panne', async () => {
  const PROF = 'pp'
  const base = baseEnregistreuse((r) => {
    if (r.table === 'property_cleaning_providers') return { data: [{ property_id: BIEN }, { property_id: 'HORS' }] }
    if (r.table === 'menages') return { data: [{ property_id: 'SANSRESA' }] }
  })
  const r = await fiche.biensConfies(base.client, { userId: U, profilId: PROF, perimetre: [], depuis: '2026-12-01' })
  assert.deepStrictEqual(r.refs.sort(), [BIEN, 'HORS', 'SANSRESA'].sort())
  const l = base.requetes.find(q => q.table === 'property_cleaning_providers')
  assert.deepStrictEqual([filtre(l, 'user_id'), filtre(l, 'provider_id'), filtre(l, 'active')], [U, PROF, true])
  const m = base.requetes.find(q => q.table === 'menages')
  assert.deepStrictEqual([filtre(m, 'user_id'), filtre(m, 'provider_id')], [U, PROF])
  // M1 (ii) de la re-review : sans cette borne, elle garderait À VIE la fiche
  // de tout logement où elle a fait un ménage.
  assert.ok(m.filtres.some(f => f[0] === 'gte' && f[1] === 'departure_date' && f[2] === '2026-12-01'), 'depuis : la borne basse')
  assert.ok(m.filtres.some(f => f[0] === 'neq' && f[1] === 'status' && f[2] === 'cancelled'), 'un ménage annulé ne confie rien')
  const borne = await fiche.biensConfies(base.client, { userId: U, profilId: PROF, perimetre: [BIEN], depuis: '2026-12-01' })
  assert.deepStrictEqual(borne.refs, [BIEN])
  const panne = baseEnregistreuse((r) => r.table === 'menages' ? { error: { message: 'x' } } : { data: [] })
  assert.deepStrictEqual(await fiche.biensConfies(panne.client, { userId: U, profilId: PROF, perimetre: [], depuis: '2026-12-01' }), { panne: true })
  assert.deepStrictEqual(await fiche.biensConfies(base.client, { userId: U, profilId: null, perimetre: [], depuis: '2026-12-01' }), { ok: true, refs: [] })
})

test('biensConfies PAGINE (M4 de la re-review) : une page pleine fait lire la suivante ; au-delà du plafond, ou sur exception, c’est une panne', async () => {
  const pleine = (n, ref) => Array.from({ length: n }, () => ({ property_id: ref }))
  const base = baseEnregistreuse((r) => {
    if (r.table === 'menages') return { data: r.plage && r.plage[0] === 0 ? pleine(1000, 'A') : pleine(3, 'B') }
    return { data: [] }
  })
  const r = await fiche.biensConfies(base.client, { userId: U, profilId: 'pp', perimetre: [], depuis: '2026-12-01' })
  assert.deepStrictEqual(r.refs.sort(), ['A', 'B'], 'la seconde page est lue')
  const pages = base.requetes.filter(q => q.table === 'menages').map(q => q.plage[0])
  assert.deepStrictEqual(pages, [0, 1000])
  assert.ok(base.requetes.filter(q => q.table === 'menages').every(q => q.ordre.length), 'une page sans ordre rend des doublons et des trous')
  const sansFin = baseEnregistreuse((r2) => r2.table === 'menages' ? { data: pleine(1000, 'A') } : { data: [] })
  assert.deepStrictEqual(await fiche.biensConfies(sansFin.client, { userId: U, profilId: 'pp', perimetre: [], depuis: '2026-12-01' }), { panne: true })
  const leve = { from () { throw new Error('client cassé') } }
  assert.deepStrictEqual(await fiche.biensConfies(leve, { userId: U, profilId: 'pp', perimetre: [], depuis: '2026-12-01' }), { panne: true })
})

test('normaliserTexte est LINÉAIRE (constat 2 de la review finale) : 300 000 blancs puis un caractère, refusés en moins d’une seconde', async () => {
  const { client, requetes } = baseEnregistreuse(() => ({ data: null }))
  const debut = Date.now()
  const r = await fiche.ecrireTexte(client, { userId: U, propertyId: BIEN, rubrique: 'acces', texte: ' '.repeat(300000) + 'x', par: U })
  const duree = Date.now() - debut
  assert.deepStrictEqual(r, { refus: 'texte_trop_long' })
  assert.ok(duree < 1000, `${duree} ms`)
  assert.strictEqual(requetes.length, 0, 'rien écrit')
  // Les mêmes blancs qu'avant (`\s`) : espaces, tabulations, insécables, fins de ligne.
  assert.strictEqual(fiche.normaliserTexte('Porte\r\nà droite \t\u00a0\u2028\ufeff\n'), 'Porte\nà droite')
})

test('UNE RUBRIQUE EST UNE CHAÎNE (constat 8 de la review finale) : un tableau est refusé, pas envoyé à la base', async () => {
  assert.strictEqual(fiche.estRubrique(['acces']), false)
  assert.strictEqual(fiche.estRubrique('acces'), true)
  const { client, requetes } = baseEnregistreuse(() => ({ data: null }))
  assert.deepStrictEqual(await fiche.ecrireTexte(client, { userId: U, propertyId: BIEN, rubrique: ['acces'], texte: 'x', par: U }), { refus: 'rubrique' })
  assert.deepStrictEqual(await fiche.ajouterPhoto(client, { userId: U, propertyId: BIEN, rubrique: ['acces'], octets: JPEG }), { refus: 'rubrique' })
  assert.strictEqual(requetes.length, 0)
})

// ─── 2. La migration, sur un vrai Postgres ──────────────────────────────────

// ⚠ LES DROITS PAR DÉFAUT DE SUPABASE (constat T1 de la review) : sans eux,
// le contrôle « aucun droit client » serait vert même sans les `revoke`.
const SOCLE = `
  create role anon; create role authenticated;
  alter default privileges in schema public grant all on tables to anon, authenticated;
  create schema auth; create table auth.users (id uuid primary key);
  create schema storage;
  create table storage.buckets (id text primary key, name text, public boolean,
    file_size_limit bigint, allowed_mime_types text[]);
`
let db
test.before(async () => {
  const { PGlite } = await import('@electric-sql/pglite')
  db = new PGlite()
  await db.exec(SOCLE)
  await db.query('insert into auth.users values ($1)', [U])
})

test('LA CONTRÔLE ÉCHOUE sur une base qui n’a pas reçu la migration', async () => {
  const r = await db.query(lire('migrations', '2026-12-22-controle-menage-fiches.sql'))
  assert.strictEqual(r.rows.length, 7)
  assert.ok(r.rows.some(l => l.etat !== 'ok'))
})

test('la migration s’applique, se rejoue, et le contrôle rend 7 lignes « ok »', async () => {
  await db.exec(lire('migrations', '2026-12-22-menage-fiches.sql'))
  await db.exec(lire('migrations', '2026-12-22-menage-fiches.sql'))
  const r = await db.query(lire('migrations', '2026-12-22-controle-menage-fiches.sql'))
  assert.deepStrictEqual(r.rows.map(l => l.etat), Array(7).fill('ok'))
  const b = (await db.query(`select public, file_size_limit, allowed_mime_types from storage.buckets where id = 'menage-fiches'`)).rows[0]
  assert.deepStrictEqual({ ...b, file_size_limit: Number(b.file_size_limit) }, { public: false, file_size_limit: 2097152, allowed_mime_types: ['image/jpeg'] })
})

test('CONTRE-ÉPREUVE : la même migration SANS ses `revoke` fait dire « DROIT CLIENT » au contrôle', async () => {
  const { PGlite } = await import('@electric-sql/pglite')
  const autre = new PGlite()
  await autre.exec(SOCLE)
  const sansRevoke = lire('migrations', '2026-12-22-menage-fiches.sql').replace(/revoke all on [\s\S]*?from anon, authenticated;/g, '')
  await autre.exec(sansRevoke)
  const r = await autre.query(lire('migrations', '2026-12-22-controle-menage-fiches.sql'))
  assert.strictEqual(r.rows.find(l => l.point === 'aucun droit client').etat, 'DROIT CLIENT')
})

test('LA BASE TIENT LA BORNE : une 9e photo dans un bloc est refusée, un autre bloc reste libre', async () => {
  const ins = (rub, i) => db.query(
    'insert into menage_fiche_photos (user_id, property_id, rubrique, chemin) values ($1, $2, $3, $4)',
    [U, BIEN, rub, `${U}/${rub}-${i}.jpg`])
  for (let i = 0; i < 8; i++) await ins('acces', i)
  await assert.rejects(ins('acces', 8), /menage_fiche_photos_max/)
  await ins('deroule', 0)
  const n = (await db.query(`select count(*)::int n from menage_fiche_photos where rubrique = 'acces'`)).rows[0].n
  assert.strictEqual(n, 8)
})

test('la base refuse un bloc inconnu et un texte de plus de 2 000 caractères', async () => {
  await assert.rejects(db.query(`insert into menage_fiches (user_id, property_id, rubrique) values ($1, $2, 'code')`, [U, BIEN]))
  await assert.rejects(db.query(`insert into menage_fiches (user_id, property_id, rubrique, texte) values ($1, $2, 'acces', $3)`, [U, BIEN, 'x'.repeat(2001)]))
  await db.query(`insert into menage_fiches (user_id, property_id, rubrique, texte) values ($1, $2, 'acces', $3)`, [U, BIEN, 'x'.repeat(2000)])
})

// ─── 3. Les endpoints ───────────────────────────────────────────────────────

function reponse () {
  const r = { code: null, body: null, entetes: {} }
  r.status = c => { r.code = c; return r }
  r.json = b => { r.body = b; return r }
  r.setHeader = (k, v) => { r.entetes[k.toLowerCase()] = v }
  r.end = () => r
  return r
}

function installer (client, modules) {
  const abs = require.resolve(path.join(RACINE, 'node_modules/@supabase/supabase-js'))
  const m = new Module(abs); m.exports = { createClient: () => client }; m.loaded = true
  require.cache[abs] = m
  for (const mod of modules) { try { delete require.cache[require.resolve(mod)] } catch {} }
}

// ── Côté hôte ──
function hote ({ user = U, profil = null, permissions = null, bienExiste = true, panneBien = false, repondre = () => null } = {}) {
  const base = baseEnregistreuse((r) => {
    if (r.table === 'profiles') return { data: profil }
    if (r.table === 'profile_permissions') return { data: permissions }
    if (r.table === 'properties') {
      if (panneBien) return { error: { message: 'timeout' } }
      return { data: bienExiste && String(filtre(r, 'provider_property_id')) === BIEN && filtre(r, 'user_id') === U
        ? { provider_property_id: BIEN, name: 'La bulle' } : null }
    }
    return repondre(r) || { data: [] }
  })
  base.client.auth = { getUser: async () => (user ? { data: { user: { id: user } }, error: null } : { data: null, error: { message: 'x' } }) }
  installer(base.client, ['../lib/require-permission', '../lib/permissions', '../api/menages', '../lib/cleaning/fiche'])
  return { handler: require('../api/menages'), ...base }
}
const get = (q, entetes = {}) => ({ method: 'GET', query: q, headers: { authorization: 'Bearer jeton', ...entetes } })
const post = (body, entetes = {}) => ({ method: 'POST', query: {}, body, headers: { authorization: 'Bearer jeton', ...entetes } })
const PROFIL_MEMBRE = { id: 'pr1', account_user_id: U, member_user_id: MEMBRE, active: true, accepted_at: '2026-01-01' }

test('HÔTE · sans session : 401, et aucune lecture de fiche', async () => {
  const { handler, requetes } = hote({ user: null })
  const res = reponse()
  await handler(get({ action: 'fiche', bien: BIEN }), res)
  assert.strictEqual(res.code, 401)
  assert.ok(!requetes.some(r => r.table.startsWith('menage_fiche')))
  assert.strictEqual(res.entetes['cache-control'], 'private, no-store')
})

test('HÔTE · le titulaire lit la fiche de son logement : quatre blocs, cloisonnés', async () => {
  const { handler, requetes } = hote({ repondre: (r) => r.table === 'menage_fiches' ? { data: [{ rubrique: 'acces', texte: 'Porte' }] } : null })
  const res = reponse()
  await handler(get({ action: 'fiche', bien: BIEN }), res)
  assert.strictEqual(res.code, 200)
  assert.deepStrictEqual(Object.keys(res.body.rubriques), fiche.RUBRIQUES)
  assert.strictEqual(res.body.rubriques.acces.texte, 'Porte')
  cloisonnee(requetes)
})

test('HÔTE · un logement INVENTÉ (absent du compte) : 404, aucune lecture de fiche', async () => {
  const { handler, requetes } = hote({ bienExiste: false })
  const res = reponse()
  await handler(get({ action: 'fiche', bien: BIEN }), res)
  assert.strictEqual(res.code, 404)
  assert.ok(!requetes.some(r => r.table.startsWith('menage_fiche')))
})

test('HÔTE · une panne en lisant le logement est un 503, pas un 404', async () => {
  const { handler } = hote({ panneBien: true })
  const res = reponse()
  await handler(get({ action: 'fiche', bien: BIEN }), res)
  assert.strictEqual(res.code, 503)
})

test('HÔTE · un membre limité à un AUTRE logement : 403 « hors périmètre », rien lu', async () => {
  const { handler, requetes } = hote({ user: MEMBRE, profil: PROFIL_MEMBRE,
    permissions: { menages: 'write', property_scope: 'selected', property_ids: ['999999'] } })
  const res = reponse()
  await handler(get({ action: 'fiche', bien: BIEN }, { 'x-compte': U }), res)
  assert.strictEqual(res.code, 403)
  assert.ok(!requetes.some(r => r.table.startsWith('menage_fiche')))
})

test('HÔTE · un membre `menages: read` lit, mais n’ÉCRIT pas : 403, rien écrit', async () => {
  const { handler, requetes, gestes } = hote({ user: MEMBRE, profil: PROFIL_MEMBRE,
    permissions: { menages: 'read', property_scope: 'all' } })
  const lu = reponse()
  await handler(get({ action: 'fiche', bien: BIEN }, { 'x-compte': U }), lu)
  assert.strictEqual(lu.code, 200)
  for (const corps of [{ action: 'fiche_texte', property_id: BIEN, rubrique: 'acces', texte: 'x' },
                       { action: 'fiche_photo', property_id: BIEN, rubrique: 'acces', data: JPEG.toString('base64') },
                       { action: 'fiche_photo_retirer', property_id: BIEN, photo_id: PHOTO_ID }]) {
    const res = reponse()
    await handler(post(corps, { 'x-compte': U }), res)
    assert.strictEqual(res.code, 403, corps.action)
  }
  assert.ok(!requetes.some(r => r.table.startsWith('menage_fiche') && r.op !== 'select'))
  assert.strictEqual(gestes.length, 0)
})

test('HÔTE · le titulaire enregistre un texte : upsert sur son compte, auteur = la session', async () => {
  const { handler, requetes } = hote()
  const res = reponse()
  await handler(post({ action: 'fiche_texte', property_id: BIEN, rubrique: 'acces', texte: 'Clés dans la boîte grise' }), res)
  assert.strictEqual(res.code, 200)
  const up = requetes.find(r => r.op === 'upsert')
  assert.deepStrictEqual({ u: up.charge.user_id, b: up.charge.property_id, par: up.charge.maj_par }, { u: U, b: BIEN, par: U })
})

test('HÔTE · un membre délégué `menages: write` écrit sur le compte du TITULAIRE, et c’est lui l’auteur', async () => {
  const { handler, requetes } = hote({ user: MEMBRE, profil: PROFIL_MEMBRE,
    permissions: { menages: 'write', property_scope: 'all' } })
  const res = reponse()
  await handler(post({ action: 'fiche_texte', property_id: BIEN, rubrique: 'acces', texte: 'x' }, { 'x-compte': U }), res)
  assert.strictEqual(res.code, 200)
  const up = requetes.find(r => r.op === 'upsert')
  assert.deepStrictEqual({ u: up.charge.user_id, par: up.charge.maj_par }, { u: U, par: MEMBRE })
})

test('HÔTE · UNE PHOTO TELLE QUE LA PAGE L’ENVOIE (adresse `data:image/jpeg;base64,`) : décodée, déposée, inscrite, rendue (constat 3 de la review finale)', async () => {
  const { handler, gestes, requetes } = hote()
  const res = reponse()
  await handler(post({ action: 'fiche_photo', property_id: BIEN, rubrique: 'acces',
    data: 'data:image/jpeg;base64,' + JPEG.toString('base64'), legende: 'Porte' }), res)
  assert.strictEqual(res.code, 200, JSON.stringify(res.body))
  const up = gestes.find(g => g.nom === 'upload')
  assert.ok(up, 'le fichier est déposé')
  assert.deepStrictEqual([...up.args[1].subarray(0, 3)], [0xff, 0xd8, 0xff], 'ce sont les octets du JPEG, pas ceux du préfixe')
  assert.ok(requetes.some(q => q.table === 'menage_fiche_photos' && q.op === 'insert'), 'puis la ligne')
  assert.ok(res.body.photo && res.body.photo.id, 'la photo est rendue')
  assert.strictEqual(res.body.photo.legende, 'Porte')
  // Le chemin voyage DANS l'adresse signée (d'où `<uuid>.jpg`, sans compte) ;
  // la réponse, elle, ne le donne pas comme champ.
  assert.ok(!('chemin' in res.body.photo), 'pas de champ chemin')
})

test('HÔTE · une rubrique envoyée en TABLEAU : 400 « rubrique », rien écrit (constat 8)', async () => {
  const { handler, requetes } = hote()
  const res = reponse()
  await handler(post({ action: 'fiche_texte', property_id: BIEN, rubrique: ['acces'], texte: 'x' }), res)
  assert.strictEqual(res.code, 400)
  assert.strictEqual(res.body.code, 'rubrique')
  assert.ok(!requetes.some(q => q.op === 'upsert'))
})

test('HÔTE · un fichier qui n’est pas un JPEG : 400 avec son code, rien envoyé', async () => {
  const { handler, gestes } = hote()
  const res = reponse()
  await handler(post({ action: 'fiche_photo', property_id: BIEN, rubrique: 'acces', data: PNG.toString('base64') }), res)
  assert.strictEqual(res.code, 400)
  assert.strictEqual(res.body.code, 'type')
  assert.strictEqual(gestes.length, 0)
})

// ── Côté prestataire ──
const TOKEN = 'regina-x6w01q'
function presta ({ token = { user_id: U, property_ids: [BIEN] }, panneToken = false,
                   profil = { id: 'pp', first_name: 'Régina', active: true }, bienExiste = true,
                   liaisons = [{ property_id: BIEN }], menagesPortes = [], panneLiaisons = false,
                   repondre = () => null } = {}) {
  const base = baseEnregistreuse((r) => {
    if (r.table === 'public_tokens') return panneToken ? { error: { message: 'timeout' } } : { data: token }
    if (r.table === 'property_cleaning_providers') return panneLiaisons ? { error: { message: 'x' } }
      : { data: filtre(r, 'provider_id') === 'pp' && filtre(r, 'active') === true ? liaisons : [] }
    if (r.table === 'menages') return { data: filtre(r, 'provider_id') === 'pp' ? menagesPortes : [] }
    if (r.table === 'profiles') return { data: profil }
    if (r.table === 'properties') return { data: bienExiste && filtre(r, 'user_id') === U ? { provider_property_id: BIEN, name: 'La bulle' } : null }
    return repondre(r) || { data: [] }
  })
  installer(base.client, ['../api/menages-public', '../lib/cleaning/fiche'])
  return { handler: require('../api/menages-public'), ...base }
}
const reqP = (q = {}) => ({ method: 'GET', query: { token: TOKEN, action: 'fiche', bien: BIEN, ...q }, headers: {} })

test('PRESTATAIRE · jeton inconnu ou personne active derrière : 401, aucune lecture de fiche', async () => {
  for (const o of [{ token: null }, { profil: { id: 'pp', active: false } }, { profil: null }]) {
    const { handler, requetes } = presta(o)
    const res = reponse()
    await handler(reqP(), res)
    assert.strictEqual(res.code, 401, JSON.stringify(o))
    assert.ok(!requetes.some(r => r.table.startsWith('menage_fiche')))
  }
})

test('PRESTATAIRE · une panne en lisant le jeton : 503 (la PWA ne lit pas « lien invalide »)', async () => {
  const { handler } = presta({ panneToken: true })
  const res = reponse()
  await handler(reqP(), res)
  assert.strictEqual(res.code, 503)
})

test('PRESTATAIRE · un logement qui ne lui est pas confié : 403, rien lu', async () => {
  // La liaison existe, mais le périmètre du lien est posé ailleurs : il borne.
  const { handler, requetes } = presta({ token: { user_id: U, property_ids: ['999999'] } })
  const res = reponse()
  await handler(reqP(), res)
  assert.strictEqual(res.code, 403)
  assert.ok(!requetes.some(r => r.table.startsWith('menage_fiche')))
})

test('PRESTATAIRE · un logement absent du compte : 404', async () => {
  const { handler } = presta({ bienExiste: false })
  const res = reponse()
  await handler(reqP(), res)
  assert.strictEqual(res.code, 404)
})

test('PRESTATAIRE · la fiche : le texte, les photos signées, le nom du logement — ni auteur, ni compte', async () => {
  const { handler, requetes } = presta({ repondre: (r) => {
    if (r.table === 'menage_fiches') return { data: [{ rubrique: 'acces', texte: 'Porte vitrée', maj_le: '2026-12-22T10:00:00Z', maj_par: MEMBRE }] }
    if (r.table === 'menage_fiche_photos') return { data: [{ id: 'p1', rubrique: 'acces', chemin: 'f0e1d2c3-0000-4000-8000-000000000001.jpg', legende: 'Porte', ordre: 1 }] }
    return null
  } })
  const res = reponse()
  await handler(reqP(), res)
  assert.strictEqual(res.code, 200)
  assert.strictEqual(res.body.nom, 'La bulle')
  assert.strictEqual(res.body.rubriques.acces.texte, 'Porte vitrée')
  assert.strictEqual(res.body.rubriques.acces.photos[0].legende, 'Porte')
  const brut = JSON.stringify(res.body)
  assert.ok(!brut.includes(MEMBRE) && !brut.includes(U), 'ni l’auteur ni le compte ne sortent')
  assert.ok(!brut.includes('chemin'), 'le chemin dans le bucket ne sort pas')
  cloisonnee(requetes)
  assert.strictEqual(res.entetes['cache-control'], 'private, no-store')
})

test('PRESTATAIRE · LE TEST QUI COMPTE (constat S1) : un lien « tous les biens » sans liaison ni ménage sur ce logement NE LIT PAS sa fiche', async () => {
  const { handler, requetes } = presta({ token: { user_id: U, property_ids: [] }, liaisons: [], menagesPortes: [] })
  const res = reponse()
  await handler(reqP(), res)
  assert.strictEqual(res.code, 403)
  assert.ok(!requetes.some(r => r.table.startsWith('menage_fiche')), 'rien lu')
})

test('PRESTATAIRE · le même lien lit la fiche d’un logement CONFIÉ : par une liaison active, ou par un ménage qu’elle porte', async () => {
  for (const o of [{ liaisons: [{ property_id: BIEN }] }, { liaisons: [], menagesPortes: [{ property_id: BIEN }] }]) {
    const { handler } = presta({ token: { user_id: U, property_ids: [] }, ...o })
    const res = reponse()
    await handler(reqP(), res)
    assert.strictEqual(res.code, 200, JSON.stringify(o))
  }
})

test('PRESTATAIRE · une panne en lisant ses liaisons : 503, jamais une ouverture', async () => {
  const { handler, requetes } = presta({ panneLiaisons: true })
  const res = reponse()
  await handler(reqP(), res)
  assert.strictEqual(res.code, 503)
  assert.ok(!requetes.some(r => r.table.startsWith('menage_fiche')))
})

// ─── 4. Les écrans ──────────────────────────────────────────────────────────

const sansCommentaires = (s) => s.replace(/<!--[\s\S]*?-->/g, '').replace(/\/\*[\s\S]*?\*\//g, '').split('\n').filter(l => !/^\s*\/\//.test(l)).join('\n')

test('PAGE MÉNAGES : le bouton « Fiches », son volet, lu À L’OUVERTURE seulement, et aucun champ de code', () => {
  const p = lire('pages', 'menages.html')
  assert.match(p, /data-bind="ouvrir-fiches" data-aide="menages\.bouton-fiches"/)
  assert.match(p, /data-bind="fiches" hidden/)
  const code = sansCommentaires(p)
  assert.ok(code.includes("'/api/menages?action=fiche&bien='"), 'la lecture de la fiche')
  // ⚠ La fiche n'est pas lue au chargement du planning : seul `chargerFiche`
  // l'appelle, et seuls l'ouverture du volet et le changement de logement
  // appellent `chargerFiche`.
  const appels = [...code.matchAll(/action=fiche/g)].length
  assert.strictEqual(appels, 1)
  assert.ok(!/name="code"|data-fb-code|fiche_code/.test(code), 'un champ de code')
  assert.ok(code.includes("t('menages.fiches.pas_de_code')"), 'le rappel sous le bloc Accès')
  assert.ok(!/window\.confirm|confirm\(/.test(code.match(/function brancherFiches[\s\S]*?\n\}/)[0]), 'jamais window.confirm')
})

test('APP DE LA PRESTATAIRE : deux portes vers la fiche, une vue avec son retour, rien gardé en aperçu', () => {
  const p = lire('apps', 'menages', 'public.html')
  const code = sansCommentaires(p)
  assert.match(p, /<section id="fiche-vue"/)
  assert.match(p, /id="fiche-retour"/)
  assert.ok((code.match(/data-fiche-bien="\$\{echapper\(/g) || []).length >= 2, 'la carte « Fiches des logements » ET la fiche d’un ménage')
  assert.match(p, /id="carte-fiches"/)
  assert.ok(code.includes('action=fiche&bien='), 'la lecture')
  const garder = code.match(/function garderFiche \(bien, fiche\) \{[\s\S]*?\n {2}\}/)[0]
  assert.match(garder, /if \(APERCU\) return/)
  const photos = code.match(/async function garderPhotosFiche[\s\S]*?\n {2}\}/)[0]
  assert.match(photos, /APERCU/)
  assert.ok(!/data-aide=/.test(p), 'l’aide sert l’hôte, pas la prestataire')
  // M3 de la re-review : le bouton de la fiche d'un ménage seulement pour un logement confié.
  assert.match(code, /m\.propId && estConfie\(m\.propId\)\s*\?\s*`<div class="modal-fiche">/)
})

test('APP DE LA PRESTATAIRE : le planning CÂBLE les effacements (M1 de la re-review — le test DOM n’extrait que le bloc de la fiche)', () => {
  const code = sansCommentaires(lire('apps', 'menages', 'public.html'))
  const charger = code.match(/async function loadData\(token[\s\S]*?\n {4}appliquerFichesDuServeur\(data\.fiches\)/)
  assert.ok(charger, 'loadData applique la liste servie, juste après avoir lu la réponse')
  const corps = charger[0]
  assert.match(corps, /if \(!res\.ok\) \{[\s\S]*?if \(res\.status === 401\) oublierFiches\(null\)/, 'un lien invalide oublie tout')
  assert.match(corps, /catch \(err\) \{[\s\S]*?peindreCarteFiches\(lireGarde\(\)\.liste\)[\s\S]*?return \{ ok: false, reseau: true \}/, 'sans réseau, la carte gardée')
  const json = corps.indexOf('await res.json()')
  assert.ok(json > 0 && json < corps.lastIndexOf('appliquerFichesDuServeur(data.fiches)'))
})

test('LE SERVICE WORKER DE LA PRESTATAIRE GARDE LES PHOTOS DES FICHES à chaque mise à jour', () => {
  const sw = lire('apps', 'menages', 'sw.js')
  assert.match(sw, /const CACHE_FICHES = 'menages-fiches-photos-v1'/)
  assert.match(sw, /k !== CACHE_VERSION && k !== CACHE_FICHES/)
  assert.ok(lire('apps', 'menages', 'public.html').includes("'menages-fiches-photos-v1'"), 'la page et le service worker nomment le même cache')
})
