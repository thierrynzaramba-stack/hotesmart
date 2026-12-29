// tests/fiches-menage.test.js
// Lot 1 du chantier fiches ménage (spec docs/specs/spec-fiches-menage.md §3) :
// la fiche d'un logement — quatre blocs, chacun un texte d'introduction puis
// jusqu'à 12 ÉTAPES (texte de l'action, photo facultative ; décision D13 de
// Thierry, 23 décembre 2026) — écrite par l'hôte (/api/menages), lue par la
// prestataire (/api/menages-public).
//
// Quatre étages, chacun prouvé où il vit :
//   1. le module (lib/cleaning/fiche.js) : cloisonnement, bornes, ordre fichier
//      puis ligne, trois issues (ok / refus / panne) ;
//   2. la migration, APPLIQUÉE à un vrai Postgres (PGlite) : la borne des
//      12 étapes tenue en base, la RLS, le contrôle ;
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
const E1 = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
const E2 = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'
const E3 = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc'
const F1 = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd.jpg'   // un fichier en place

// Chaque requête sur une table de la fiche porte le compte ET le bien.
function cloisonnee (requetes, tables = ['menage_fiches', 'menage_fiche_etapes']) {
  const vues = requetes.filter(r => tables.includes(r.table) && r.op !== 'insert' && r.op !== 'upsert')
  for (const r of vues) {
    assert.strictEqual(filtre(r, 'user_id'), U, `${r.table} ${r.op} sans le compte`)
    assert.strictEqual(String(filtre(r, 'property_id')), BIEN, `${r.table} ${r.op} sans le bien`)
  }
  return vues.length
}
const etapeEnBase = (extra = {}) => ({ id: E1, rubrique: 'deroule', chemin: F1, ordre: 1, ...extra })

// ─── 1. Le module ───────────────────────────────────────────────────────────

test('QUATRE BLOCS FIXES, dans l’ordre de l’écran, et la migration tient les mêmes bornes', () => {
  assert.deepStrictEqual(fiche.RUBRIQUES, ['acces', 'deroule', 'equipements', 'mise_en_place'])
  assert.deepStrictEqual(Object.keys(fiche.ficheVide()), fiche.RUBRIQUES)
  assert.deepStrictEqual(fiche.ficheVide().acces, { texte: '', maj_le: null, etapes: [] })
  const sql = lire('migrations', '2026-12-22-menage-fiches.sql')
  for (const r of fiche.RUBRIQUES) assert.ok(sql.includes(`'${r}'`), `${r} dans la contrainte`)
  assert.ok(sql.includes(`char_length(texte) <= ${fiche.TEXTE_MAX}`), 'la borne de l’introduction est la même')
  assert.match(sql, new RegExp(`char_length\\(texte\\) between 1\\s+and ${fiche.ETAPE_TEXTE_MAX}\\)`), 'la borne d’une étape est la même')
  assert.ok(sql.includes(`n >= ${fiche.ETAPES_MAX}`), 'la borne des étapes est la même')
  assert.ok(!/create table[^;]*menage_fiche_photos/.test(sql), 'plus de table de galerie (décision D13)')
  for (const l of sql.split('\n')) assert.ok(l.length < 60, `ligne trop longue (collage manuel) : ${l}`)
  // Constat 6 de la review finale : la fonction fixe son search_path.
  const fonction = sql.match(/create or replace function\s+public\.menage_fiche_etapes_max\(\)[\s\S]*?as \$\$/)[0]
  assert.match(fonction, /\n\s*set search_path = public\s*\n/)
})

test('AUCUN CODE D’ACCÈS (décision D2) : ni colonne, ni champ, dans la base comme dans le module', () => {
  const sql = lire('migrations', '2026-12-22-menage-fiches.sql').replace(/--.*$/gm, '')
  assert.ok(!/\bcode\b/i.test(sql), 'une colonne de code dans la migration')
  assert.ok(!fiche.RUBRIQUES.some(r => /code/.test(r)))
})

test('lireFiche : les quatre blocs TOUJOURS présents, cloisonnés ; l’introduction, puis les étapes dans l’ordre, photo signée ou rien', async () => {
  const { client, requetes, gestes } = baseEnregistreuse((r) => {
    if (r.table === 'menage_fiches') return { data: [{ rubrique: 'acces', texte: 'Porte vitrée à droite', maj_le: '2026-12-22T10:00:00Z' }] }
    if (r.table === 'menage_fiche_etapes') return { data: [
      { id: E1, rubrique: 'deroule', texte: 'Ouvrir les fenêtres', chemin: null, ordre: 1 },
      { id: E2, rubrique: 'deroule', texte: 'Changer les draps', chemin: F1, ordre: 2 },
      { id: E3, rubrique: 'inconnue', texte: 'x', chemin: null, ordre: 3 }
    ] }
  })
  const r = await fiche.lireFiche(client, { userId: U, propertyId: BIEN })
  assert.ok(r.ok)
  assert.deepStrictEqual(Object.keys(r.rubriques), fiche.RUBRIQUES)
  assert.strictEqual(r.rubriques.acces.texte, 'Porte vitrée à droite')
  assert.deepStrictEqual(r.rubriques.acces.etapes, [])
  const d = r.rubriques.deroule.etapes
  assert.deepStrictEqual(d.map(e => e.id), [E1, E2], 'dans l’ordre ; une rubrique inconnue ne sort pas')
  assert.strictEqual(d[0].photo, null, 'une étape sans photo est une consigne')
  assert.strictEqual(d[1].photo.id, F1.replace('.jpg', ''), 'l’identifiant de la photo est celui de son fichier')
  assert.match(d[1].photo.url, /lire/)
  assert.ok(!JSON.stringify(r).includes('"chemin"'), 'jamais le chemin comme champ')
  assert.strictEqual(cloisonnee(requetes), 2)
  const et = requetes.find(q => q.table === 'menage_fiche_etapes')
  assert.deepStrictEqual(et.ordre.map(o => o[0]), ['ordre', 'cree_le'])
  const s = gestes.find(g => g.nom === 'createSignedUrls')
  assert.strictEqual(s.bucket, 'menage-fiches')
  assert.deepStrictEqual(s.args[0], [F1], 'seules les étapes AVEC photo sont signées')
  assert.ok(s.args[1] <= 3600, 'une URL signée vit une heure au plus')
})

test('lireFiche : une photo SANS URL signée n’est pas inventée — l’étape reste, sans photo', async () => {
  const { client } = baseEnregistreuse((r) => {
    if (r.table === 'menage_fiche_etapes') return { data: [
      { id: E1, rubrique: 'acces', texte: 'a', chemin: 'f1.jpg', ordre: 1 },
      { id: E2, rubrique: 'acces', texte: 'b', chemin: 'f2.jpg', ordre: 2 }] }
    return { data: [] }
  }, { createSignedUrls: (chemins) => ({ data: [{ path: chemins[0], signedUrl: 'https://s/1', error: null },
                                                { path: chemins[1], signedUrl: null, error: 'absent' }], error: null }) })
  const r = await fiche.lireFiche(client, { userId: U, propertyId: BIEN })
  assert.deepStrictEqual(r.rubriques.acces.etapes.map(e => [e.id, e.photo && e.photo.id]), [[E1, 'f1'], [E2, null]])
})

test('lireFiche : UNE PANNE N’EST PAS UNE FICHE VIDE — base ou stockage ; aucune photo = aucun appel au stockage', async () => {
  const base = baseEnregistreuse((r) => r.table === 'menage_fiches' ? { error: { message: 'timeout' } } : { data: [] })
  assert.deepStrictEqual(await fiche.lireFiche(base.client, { userId: U, propertyId: BIEN }), { panne: true })
  const etapes = baseEnregistreuse((r) => r.table === 'menage_fiche_etapes' ? { error: { message: 'timeout' } } : { data: [] })
  assert.deepStrictEqual(await fiche.lireFiche(etapes.client, { userId: U, propertyId: BIEN }), { panne: true })
  const stock = baseEnregistreuse((r) => r.table === 'menage_fiche_etapes'
    ? { data: [{ id: E1, rubrique: 'acces', texte: 'a', chemin: 'x.jpg', ordre: 1 }] } : { data: [] },
  { createSignedUrls: () => ({ data: null, error: { message: '503' } }) })
  assert.deepStrictEqual(await fiche.lireFiche(stock.client, { userId: U, propertyId: BIEN }), { panne: true })
  const sansPhoto = baseEnregistreuse((r) => r.table === 'menage_fiche_etapes'
    ? { data: [{ id: E1, rubrique: 'acces', texte: 'a', chemin: null, ordre: 1 }] } : { data: [] })
  assert.ok((await fiche.lireFiche(sansPhoto.client, { userId: U, propertyId: BIEN })).ok)
  assert.strictEqual(sansPhoto.gestes.length, 0)
})

test('ecrireTexte (l’introduction) : refus d’un bloc inconnu et d’un texte trop long, sans rien écrire', async () => {
  const { client, requetes } = baseEnregistreuse()
  assert.deepStrictEqual(await fiche.ecrireTexte(client, { userId: U, propertyId: BIEN, rubrique: 'code', texte: 'x' }), { refus: 'rubrique' })
  assert.deepStrictEqual(await fiche.ecrireTexte(client, { userId: U, propertyId: BIEN, rubrique: 'acces', texte: 'x'.repeat(2001) }), { refus: 'texte_trop_long' })
  assert.strictEqual(requetes.length, 0)
})

test('ecrireTexte (l’introduction) : un upsert sur (compte, bien, bloc), retours à la ligne unifiés, auteur gardé', async () => {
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

test('ajouterEtape : refus PROPRES — bloc, texte vide ou trop long, photo qui n’est pas un JPEG ou trop lourde — sans rien écrire ni envoyer', async () => {
  const { client, requetes, gestes } = baseEnregistreuse(() => ({ data: [] }))
  const a = (o) => fiche.ajouterEtape(client, { userId: U, propertyId: BIEN, rubrique: 'deroule', texte: 'Ouvrir', ...o })
  assert.deepStrictEqual(await a({ rubrique: 'x' }), { refus: 'rubrique' })
  assert.deepStrictEqual(await a({ texte: '  \n\t ' }), { refus: 'texte_vide' }, 'une étape est d’abord une consigne')
  assert.deepStrictEqual(await a({ texte: 'x'.repeat(fiche.ETAPE_TEXTE_MAX + 1) }), { refus: 'texte_trop_long' })
  assert.deepStrictEqual(await a({ octets: PNG }), { refus: 'type' })
  assert.deepStrictEqual(await a({ octets: Buffer.concat([JPEG, Buffer.alloc(fiche.TAILLE_MAX)]) }), { refus: 'taille' })
  assert.strictEqual(requetes.length + gestes.length, 0)
})

test('ajouterEtape : 12 étapes déjà là → refus PROPRE avant tout envoi', async () => {
  const { client, gestes, requetes } = baseEnregistreuse((r) => r.table === 'menage_fiche_etapes' && r.op === 'select'
    ? { data: Array.from({ length: 12 }, (_, i) => ({ ordre: i + 1 })) } : { data: null })
  assert.deepStrictEqual(await fiche.ajouterEtape(client, { userId: U, propertyId: BIEN, rubrique: 'acces', texte: 'a', octets: JPEG }), { refus: 'trop_d_etapes' })
  assert.strictEqual(gestes.length, 0)
  assert.ok(!requetes.some(q => q.op === 'insert'))
})

test('ajouterEtape AVEC photo : le fichier dans le bucket PRIVÉ, nom aléatoire SANS compte ni bien ; puis la ligne, à la suite', async () => {
  const { client, requetes, gestes } = baseEnregistreuse((r) => r.table === 'menage_fiche_etapes' && r.op === 'select'
    ? { data: [{ ordre: 1 }, { ordre: 4 }] } : { data: null })
  const r = await fiche.ajouterEtape(client, { userId: U, propertyId: BIEN, rubrique: 'mise_en_place', texte: '\n  Faire le lit  \n', octets: JPEG, par: MEMBRE })
  assert.ok(r.ok, JSON.stringify(r))
  const up = gestes.find(g => g.nom === 'upload')
  assert.strictEqual(up.bucket, 'menage-fiches')
  assert.match(up.args[0], /^[0-9a-f-]{36}\.jpg$/)
  assert.ok(!up.args[0].includes(BIEN) && !up.args[0].includes(U), 'le chemin ne révèle ni le bien ni le compte (il voyage dans l’URL signée)')
  assert.strictEqual(up.args[2].upsert, false)
  const ins = requetes.find(q => q.op === 'insert')
  assert.strictEqual(ins.table, 'menage_fiche_etapes')
  assert.deepStrictEqual({ chemin: ins.charge.chemin, ordre: ins.charge.ordre, texte: ins.charge.texte, u: ins.charge.user_id, b: ins.charge.property_id, r: ins.charge.rubrique, par: ins.charge.maj_par },
                         { chemin: up.args[0], ordre: 5, texte: 'Faire le lit', u: U, b: BIEN, r: 'mise_en_place', par: MEMBRE })
  assert.deepStrictEqual({ id: r.etape.id, texte: r.etape.texte, photo: r.etape.photo.id }, { id: ins.charge.id, texte: 'Faire le lit', photo: up.args[0].replace('.jpg', '') })
})

test('ajouterEtape : LE FICHIER PART AVANT LA LIGNE — vérifié au moment même de l’insert (constat T1 de la review des étapes)', async () => {
  let base = null
  let fichierDejaLa = null
  base = baseEnregistreuse((r) => {
    if (r.op === 'insert') fichierDejaLa = base.gestes.some(g => g.nom === 'upload')
    return r.op === 'select' ? { data: [] } : { data: null }
  })
  assert.ok((await fiche.ajouterEtape(base.client, { userId: U, propertyId: BIEN, rubrique: 'acces', texte: 'a', octets: JPEG })).ok)
  assert.strictEqual(fichierDejaLa, true)
})

test('ajouterEtape SANS photo : aucune écriture au stockage, `chemin` nul, et l’étape rendue sans photo', async () => {
  const { client, requetes, gestes } = baseEnregistreuse((r) => r.op === 'select' ? { data: [] } : { data: null })
  const r = await fiche.ajouterEtape(client, { userId: U, propertyId: BIEN, rubrique: 'deroule', texte: 'Aérer', octets: null })
  assert.ok(r.ok)
  assert.strictEqual(gestes.length, 0)
  const ins = requetes.find(q => q.op === 'insert')
  assert.deepStrictEqual({ chemin: ins.charge.chemin, ordre: ins.charge.ordre }, { chemin: null, ordre: 1 })
  assert.strictEqual(r.etape.photo, null)
})

test('ajouterEtape : la ligne refusée → le fichier est RETIRÉ ; la borne de la base devient un refus propre', async () => {
  for (const [msg, attendu] of [['timeout', { panne: true }], ['menage_fiche_etapes_max', { refus: 'trop_d_etapes' }]]) {
    const { client, gestes } = baseEnregistreuse((r) => r.op === 'insert' ? { error: { message: msg } } : { data: [] })
    assert.deepStrictEqual(await fiche.ajouterEtape(client, { userId: U, propertyId: BIEN, rubrique: 'acces', texte: 'a', octets: JPEG }), attendu)
    const up = gestes.find(g => g.nom === 'upload'); const rm = gestes.find(g => g.nom === 'remove')
    assert.ok(rm, `aucun retrait du fichier après « ${msg} »`)
    assert.deepStrictEqual(rm.args[0], [up.args[0]])
  }
})

test('modifierEtape : identifiant et texte contrôlés ; un update cloisonné ; une étape d’ailleurs est introuvable', async () => {
  const { client, requetes } = baseEnregistreuse()
  assert.deepStrictEqual(await fiche.modifierEtape(client, { userId: U, propertyId: BIEN, etapeId: 'pas-un-uuid', texte: 'a' }), { refus: 'etape' })
  assert.deepStrictEqual(await fiche.modifierEtape(client, { userId: U, propertyId: BIEN, etapeId: E1, texte: ' ' }), { refus: 'texte_vide' })
  assert.strictEqual(requetes.length, 0)
  const vide = baseEnregistreuse(() => ({ data: [] }))
  assert.deepStrictEqual(await fiche.modifierEtape(vide.client, { userId: U, propertyId: BIEN, etapeId: E1, texte: 'a' }), { refus: 'introuvable' })
  // Depuis le lot 3a (review 1, constat 2), l'étape est RELUE avant d'être
  // modifiée : une étape restée d'un bloc ajouté supprimé ne se modifie plus.
  const ok = baseEnregistreuse((r) => r.op === 'update' ? { data: [{ id: E1 }] } : r.op === 'select' ? { data: [etapeEnBase()] } : { data: null })
  const r = await fiche.modifierEtape(ok.client, { userId: U, propertyId: BIEN, etapeId: E1, texte: 'Changer les draps\r\n', par: MEMBRE })
  assert.deepStrictEqual(r, { ok: true, etape: { id: E1, texte: 'Changer les draps' } })
  const u = ok.requetes.find(q => q.op === 'update')
  assert.strictEqual(filtre(u, 'id'), E1)
  assert.strictEqual(u.charge.maj_par, MEMBRE)
  assert.ok(!('chemin' in u.charge), 'le texte seulement')
  cloisonnee(ok.requetes)
})

test('photoEtape : le NOUVEAU fichier, puis la ligne si elle désigne encore l’ANCIEN, puis l’ancien retiré', async () => {
  const { client, requetes, gestes } = baseEnregistreuse((r) => {
    if (r.op === 'select') return { data: [etapeEnBase()] }
    if (r.op === 'update') return { data: [{ id: E1 }] }
    return { data: null }
  })
  const r = await fiche.photoEtape(client, { userId: U, propertyId: BIEN, etapeId: E1, octets: JPEG, par: MEMBRE })
  assert.ok(r.ok, JSON.stringify(r))
  const noms = gestes.map(g => g.nom)
  assert.ok(noms.indexOf('upload') < noms.indexOf('remove'), 'le nouveau d’abord, l’ancien ensuite')
  const neuf = gestes.find(g => g.nom === 'upload').args[0]
  assert.deepStrictEqual(gestes.find(g => g.nom === 'remove').args[0], [F1], 'c’est l’ANCIEN qui part')
  const u = requetes.find(q => q.op === 'update')
  assert.strictEqual(u.charge.chemin, neuf)
  assert.ok(u.filtres.some(f => f[0] === 'eq' && f[1] === 'chemin' && f[2] === F1), 'à condition qu’elle désigne encore l’ancien')
  assert.strictEqual(r.photo.id, neuf.replace('.jpg', ''))
  cloisonnee(requetes)
})

test('photoEtape : une étape SANS photo se compare à `chemin is null` ; rien d’ancien à retirer', async () => {
  const { client, requetes, gestes } = baseEnregistreuse((r) => {
    if (r.op === 'select') return { data: [etapeEnBase({ chemin: null })] }
    if (r.op === 'update') return { data: [{ id: E1 }] }
    return { data: null }
  })
  assert.ok((await fiche.photoEtape(client, { userId: U, propertyId: BIEN, etapeId: E1, octets: JPEG })).ok)
  assert.ok(requetes.find(q => q.op === 'update').filtres.some(f => f[0] === 'is' && f[1] === 'chemin' && f[2] === null))
  assert.ok(!gestes.some(g => g.nom === 'remove'))
})

test('photoEtape : refus avant tout envoi (type, étape introuvable) ; la ligne qui a changé entre-temps → le NOUVEAU fichier part, `conflit`', async () => {
  const a = baseEnregistreuse(() => ({ data: [etapeEnBase()] }))
  assert.deepStrictEqual(await fiche.photoEtape(a.client, { userId: U, propertyId: BIEN, etapeId: E1, octets: PNG }), { refus: 'type' })
  assert.strictEqual(a.gestes.length, 0)
  const absente = baseEnregistreuse(() => ({ data: [] }))
  assert.deepStrictEqual(await fiche.photoEtape(absente.client, { userId: U, propertyId: BIEN, etapeId: E1, octets: JPEG }), { refus: 'introuvable' })
  assert.strictEqual(absente.gestes.length, 0)
  const change = baseEnregistreuse((r) => r.op === 'select' ? { data: [etapeEnBase()] } : { data: [] })
  assert.deepStrictEqual(await fiche.photoEtape(change.client, { userId: U, propertyId: BIEN, etapeId: E1, octets: JPEG }), { refus: 'conflit' })
  const neuf = change.gestes.find(g => g.nom === 'upload').args[0]
  assert.deepStrictEqual(change.gestes.filter(g => g.nom === 'remove').map(g => g.args[0]), [[neuf]], 'l’ancienne photo reste intacte')
})

test('retirerPhotoEtape : la ligne d’abord (chemin nul, si c’est encore le même), le fichier ensuite ; sans photo, rien', async () => {
  const sans = baseEnregistreuse(() => ({ data: [etapeEnBase({ chemin: null })] }))
  assert.deepStrictEqual(await fiche.retirerPhotoEtape(sans.client, { userId: U, propertyId: BIEN, etapeId: E1 }), { ok: true })
  assert.ok(!sans.requetes.some(q => q.op === 'update') && !sans.gestes.length)
  const { client, requetes, gestes } = baseEnregistreuse((r) => {
    if (r.op === 'select') return { data: [etapeEnBase()] }
    if (r.op === 'update') return { data: [{ id: E1 }] }
    return { data: null }
  })
  assert.deepStrictEqual(await fiche.retirerPhotoEtape(client, { userId: U, propertyId: BIEN, etapeId: E1 }), { ok: true })
  const u = requetes.find(q => q.op === 'update')
  assert.strictEqual(u.charge.chemin, null)
  assert.ok(u.filtres.some(f => f[0] === 'eq' && f[1] === 'chemin' && f[2] === F1))
  assert.deepStrictEqual(gestes.find(g => g.nom === 'remove').args[0], [F1])
  cloisonnee(requetes)
})

test('retirerPhotoEtape : LA LIGNE AVANT LE FICHIER — vérifié au moment du retrait ; ligne qui a changé = `conflit`, panne = panne, et aucun fichier effacé (constat T2)', async () => {
  let base = null
  let ligneDejaEcrite = null
  base = baseEnregistreuse((r) => {
    if (r.op === 'select') return { data: [etapeEnBase()] }
    if (r.op === 'update') return { data: [{ id: E1 }] }
    return { data: null }
  }, { remove: (chemins) => { ligneDejaEcrite = base.requetes.some(q => q.op === 'update'); return { data: [], error: null } } })
  assert.ok((await fiche.retirerPhotoEtape(base.client, { userId: U, propertyId: BIEN, etapeId: E1 })).ok)
  assert.strictEqual(ligneDejaEcrite, true)
  for (const [rep, attendu] of [[{ data: [] }, { refus: 'conflit' }], [{ error: { message: 'x' } }, { panne: true }]]) {
    const b = baseEnregistreuse((r) => r.op === 'select' ? { data: [etapeEnBase()] } : rep)
    assert.deepStrictEqual(await fiche.retirerPhotoEtape(b.client, { userId: U, propertyId: BIEN, etapeId: E1 }), attendu)
    assert.ok(!b.gestes.some(g => g.nom === 'remove'), 'la photo reste en place')
  }
})

test('lireFiche : la date d’un bloc est sa DERNIÈRE modification, introduction ou étape (constat M2)', async () => {
  const { client } = baseEnregistreuse((r) => {
    if (r.table === 'menage_fiches') return { data: [{ rubrique: 'acces', texte: 'a', maj_le: '2026-12-01T10:00:00Z' }] }
    if (r.table === 'menage_fiche_etapes') return { data: [
      { id: E1, rubrique: 'acces', texte: 'x', chemin: null, ordre: 1, maj_le: '2026-12-23T09:00:00Z' },
      { id: E2, rubrique: 'deroule', texte: 'y', chemin: null, ordre: 1, maj_le: '2026-12-20T09:00:00Z' }] }
  })
  const r = await fiche.lireFiche(client, { userId: U, propertyId: BIEN })
  assert.strictEqual(r.rubriques.acces.maj_le, '2026-12-23T09:00:00Z', 'l’étape est plus récente que l’introduction')
  assert.strictEqual(r.rubriques.deroule.maj_le, '2026-12-20T09:00:00Z', 'un bloc sans introduction prend la date de ses étapes')
  assert.strictEqual(r.rubriques.equipements.maj_le, null)
})

test('supprimerEtape : la ligne d’abord, cloisonnée ; son fichier ensuite ; une étape d’ailleurs est introuvable', async () => {
  const { client } = baseEnregistreuse()
  assert.deepStrictEqual(await fiche.supprimerEtape(client, { userId: U, propertyId: BIEN, etapeId: 'pas-un-uuid' }), { refus: 'etape' })
  const vide = baseEnregistreuse((r) => r.op === 'delete' ? { data: [] } : { data: null })
  assert.deepStrictEqual(await fiche.supprimerEtape(vide.client, { userId: U, propertyId: BIEN, etapeId: E1 }), { refus: 'introuvable' })
  assert.strictEqual(vide.gestes.length, 0, 'aucun fichier touché pour une étape introuvable')
  const ok = baseEnregistreuse((r) => r.op === 'delete' ? { data: [{ chemin: F1 }] } : { data: null })
  assert.deepStrictEqual(await fiche.supprimerEtape(ok.client, { userId: U, propertyId: BIEN, etapeId: E1 }), { ok: true })
  assert.strictEqual(filtre(ok.requetes.find(q => q.op === 'delete'), 'id'), E1)
  cloisonnee(ok.requetes)
  assert.deepStrictEqual(ok.gestes.find(g => g.nom === 'remove').args[0], [F1])
  const sansPhoto = baseEnregistreuse((r) => r.op === 'delete' ? { data: [{ chemin: null }] } : { data: null })
  assert.ok((await fiche.supprimerEtape(sansPhoto.client, { userId: U, propertyId: BIEN, etapeId: E1 })).ok)
  assert.strictEqual(sansPhoto.gestes.length, 0)
})

test('deplacerEtape : le bloc est RENUMÉROTÉ dans le nouvel ordre, seules les étapes qui changent sont écrites ; l’ordre obtenu est rendu', async () => {
  const { client } = baseEnregistreuse()
  assert.deepStrictEqual(await fiche.deplacerEtape(client, { userId: U, propertyId: BIEN, etapeId: E1, sens: 'gauche' }), { refus: 'sens' })
  const liste = [{ id: E1, ordre: 1 }, { id: E2, ordre: 2 }, { id: E3, ordre: 3 }]
  const b = baseEnregistreuse((r) => {
    if (r.op === 'select' && r.unique) return { data: [etapeEnBase({ id: E3 })] }
    if (r.op === 'select') return { data: liste }
    return { data: null }
  })
  const r = await fiche.deplacerEtape(b.client, { userId: U, propertyId: BIEN, etapeId: E3, sens: 'haut' })
  assert.deepStrictEqual(r, { ok: true, ordre: [E1, E3, E2] })
  const lu = b.requetes.find(q => q.op === 'select' && !q.unique)
  assert.strictEqual(filtre(lu, 'rubrique'), 'deroule', 'le bloc de l’étape, et lui seul')
  const ecrits = b.requetes.filter(q => q.op === 'update').map(q => [filtre(q, 'id'), q.charge.ordre])
  assert.deepStrictEqual(ecrits, [[E3, 2], [E2, 3]])
  cloisonnee(b.requetes)
  // Déjà en tête : rien ne bouge, rien n'est écrit.
  const tete = baseEnregistreuse((q) => q.op === 'select' && q.unique ? { data: [etapeEnBase()] } : { data: liste })
  assert.deepStrictEqual(await fiche.deplacerEtape(tete.client, { userId: U, propertyId: BIEN, etapeId: E1, sens: 'haut' }), { ok: true, ordre: [E1, E2, E3] })
  assert.ok(!tete.requetes.some(q => q.op === 'update'))
  // Une panne au milieu : panne, pas un ordre inventé.
  const panne = baseEnregistreuse((q) => q.op === 'update' ? { error: { message: 'x' } } : (q.unique ? { data: [etapeEnBase({ id: E3 })] } : { data: liste }))
  assert.deepStrictEqual(await fiche.deplacerEtape(panne.client, { userId: U, propertyId: BIEN, etapeId: E3, sens: 'haut' }), { panne: true })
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
  assert.deepStrictEqual(await fiche.ajouterEtape(client, { userId: U, propertyId: BIEN, rubrique: ['acces'], texte: 'x', octets: JPEG }), { refus: 'rubrique' })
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
  assert.strictEqual(r.rows.length, 8)
  assert.ok(r.rows.some(l => l.etat !== 'ok'))
})

test('la migration s’applique, se rejoue, et le contrôle rend 8 lignes « ok »', async () => {
  await db.exec(lire('migrations', '2026-12-22-menage-fiches.sql'))
  await db.exec(lire('migrations', '2026-12-22-menage-fiches.sql'))
  const r = await db.query(lire('migrations', '2026-12-22-controle-menage-fiches.sql'))
  assert.deepStrictEqual(r.rows.map(l => l.etat), Array(8).fill('ok'))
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

test('LE CONTRÔLE VOIT L’ANCIENNE TABLE DES PHOTOS (staging l’a portée) : « ENCORE LA » tant qu’elle n’est pas retirée', async () => {
  const { PGlite } = await import('@electric-sql/pglite')
  const autre = new PGlite()
  await autre.exec(SOCLE)
  await autre.exec(lire('migrations', '2026-12-22-menage-fiches.sql'))
  await autre.exec('create table public.menage_fiche_photos (id uuid primary key)')
  const r = await autre.query(lire('migrations', '2026-12-22-controle-menage-fiches.sql'))
  assert.strictEqual(r.rows.find(l => l.point === 'ancienne table photos retiree').etat, 'ENCORE LA')
})

test('SUR UNE BASE QUI A PORTÉ L’ANCIENNE GALERIE (staging), LA MIGRATION LA RETIRE : table, fonction, et le contrôle rend 8 « ok » (constat C1 de la review des étapes)', async () => {
  const { PGlite } = await import('@electric-sql/pglite')
  const staging = new PGlite()
  await staging.exec(SOCLE)
  await staging.query('insert into auth.users values ($1)', [U])
  // L'état de staging avant la décision D13 : la table, sa fonction, son trigger, une photo de recette.
  await staging.exec(`
    create table public.menage_fiches (user_id uuid, property_id text, rubrique text, texte text, maj_le timestamptz, maj_par uuid,
      primary key (user_id, property_id, rubrique));
    create table public.menage_fiche_photos (id uuid primary key default gen_random_uuid(), user_id uuid,
      property_id text, rubrique text, chemin text unique, legende text, ordre int, cree_le timestamptz default now());
    create function public.menage_fiche_photos_max() returns trigger language plpgsql as $$ begin return new; end $$;
    create trigger menage_fiche_photos_max before insert on public.menage_fiche_photos
      for each row execute function public.menage_fiche_photos_max();`)
  await staging.query(`insert into public.menage_fiche_photos (user_id, property_id, rubrique, chemin) values ($1, $2, 'acces', 'vieux.jpg')`, [U, BIEN])
  await staging.exec(lire('migrations', '2026-12-22-menage-fiches.sql'))
  const r = await staging.query(lire('migrations', '2026-12-22-controle-menage-fiches.sql'))
  assert.deepStrictEqual(r.rows.map(l => l.etat), Array(8).fill('ok'))
  const fn = await staging.query(`select count(*)::int n from pg_proc where proname = 'menage_fiche_photos_max'`)
  assert.strictEqual(fn.rows[0].n, 0, 'la fonction de l’ancienne borne est retirée')
})

test('LA BASE TIENT LA BORNE : une 13e étape dans un bloc est refusée, un autre bloc reste libre ; une photo est facultative, un texte non', async () => {
  const ins = (rub, i, chemin = null, texte = `Étape ${i}`) => db.query(
    'insert into menage_fiche_etapes (user_id, property_id, rubrique, texte, chemin, ordre) values ($1, $2, $3, $4, $5, $6)',
    [U, BIEN, rub, texte, chemin, i])
  for (let i = 0; i < 12; i++) await ins('acces', i, i % 2 ? `f-${i}.jpg` : null)
  await assert.rejects(ins('acces', 12), /menage_fiche_etapes_max/)
  await ins('deroule', 0)
  const n = (await db.query(`select count(*)::int n from menage_fiche_etapes where rubrique = 'acces'`)).rows[0].n
  assert.strictEqual(n, 12)
  await assert.rejects(ins('equipements', 0, null, ''), 'un texte vide')
  await assert.rejects(ins('equipements', 1, null, 'x'.repeat(501)), 'un texte de plus de 500 caractères')
  await assert.rejects(ins('equipements', 2, 'f-1.jpg'), 'un même fichier pour deux étapes')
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
                       { action: 'fiche_etape_ajouter', property_id: BIEN, rubrique: 'acces', texte: 'x', data: JPEG.toString('base64') },
                       { action: 'fiche_etape_texte', property_id: BIEN, etape_id: E1, texte: 'x' },
                       { action: 'fiche_etape_photo', property_id: BIEN, etape_id: E1, data: JPEG.toString('base64') },
                       { action: 'fiche_etape_photo_retirer', property_id: BIEN, etape_id: E1 },
                       { action: 'fiche_etape_retirer', property_id: BIEN, etape_id: E1 },
                       { action: 'fiche_etape_deplacer', property_id: BIEN, etape_id: E1, sens: 'haut' }]) {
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

test('HÔTE · UNE ÉTAPE AVEC SA PHOTO TELLE QUE LA PAGE L’ENVOIE (adresse `data:image/jpeg;base64,`) : décodée, déposée, inscrite, rendue (constat 3 de la review finale)', async () => {
  const { handler, gestes, requetes } = hote()
  const res = reponse()
  await handler(post({ action: 'fiche_etape_ajouter', property_id: BIEN, rubrique: 'acces', texte: 'La boîte à clés',
    data: 'data:image/jpeg;base64,' + JPEG.toString('base64') }), res)
  assert.strictEqual(res.code, 200, JSON.stringify(res.body))
  const up = gestes.find(g => g.nom === 'upload')
  assert.ok(up, 'le fichier est déposé')
  assert.deepStrictEqual([...up.args[1].subarray(0, 3)], [0xff, 0xd8, 0xff], 'ce sont les octets du JPEG, pas ceux du préfixe')
  const ins = requetes.find(q => q.table === 'menage_fiche_etapes' && q.op === 'insert')
  assert.ok(ins, 'puis la ligne')
  assert.deepStrictEqual({ u: ins.charge.user_id, par: ins.charge.maj_par, chemin: ins.charge.chemin }, { u: U, par: U, chemin: up.args[0] })
  assert.deepStrictEqual({ texte: res.body.etape.texte, photo: res.body.etape.photo.id }, { texte: 'La boîte à clés', photo: up.args[0].replace('.jpg', '') })
  // Le chemin voyage DANS l'adresse signée (d'où `<uuid>.jpg`, sans compte) ;
  // la réponse, elle, ne le donne pas comme champ.
  assert.ok(!JSON.stringify(res.body).includes('"chemin"'), 'pas de champ chemin')
})

test('HÔTE · une étape SANS photo (champ absent ou vide) : aucune écriture au stockage', async () => {
  for (const data of [undefined, '', null]) {
    const { handler, gestes, requetes } = hote()
    const res = reponse()
    await handler(post({ action: 'fiche_etape_ajouter', property_id: BIEN, rubrique: 'deroule', texte: 'Aérer', data }), res)
    assert.strictEqual(res.code, 200, String(data))
    assert.strictEqual(gestes.length, 0)
    assert.strictEqual(requetes.find(q => q.op === 'insert').charge.chemin, null)
  }
})

test('HÔTE · les gestes sur une étape passent par la garde, et visent l’étape DU compte et DU logement', async () => {
  const cas = [
    [{ action: 'fiche_etape_texte', etape_id: E1, texte: 'Nouveau' }, 'update'],
    [{ action: 'fiche_etape_photo', etape_id: E1, data: JPEG.toString('base64') }, 'update'],
    [{ action: 'fiche_etape_photo_retirer', etape_id: E1 }, 'update'],
    [{ action: 'fiche_etape_retirer', etape_id: E1 }, 'delete'],
    [{ action: 'fiche_etape_deplacer', etape_id: E1, sens: 'bas' }, 'select']
  ]
  for (const [corps, op] of cas) {
    const { handler, requetes } = hote({ repondre: (r) => {
      if (r.table !== 'menage_fiche_etapes') return null
      if (r.op === 'select') return { data: r.unique ? [etapeEnBase()] : [{ id: E1, ordre: 1 }, { id: E2, ordre: 2 }] }
      return { data: [{ id: E1, chemin: F1 }] }
    } })
    const res = reponse()
    await handler(post({ ...corps, property_id: BIEN }), res)
    assert.strictEqual(res.code, 200, `${corps.action} : ${JSON.stringify(res.body)}`)
    const vues = requetes.filter(q => q.table === 'menage_fiche_etapes')
    assert.ok(vues.some(q => q.op === op), corps.action)
    cloisonnee(requetes)
  }
})

test('HÔTE · une étape d’un autre compte ou d’un autre logement est INTROUVABLE (404), rien touché', async () => {
  for (const action of ['fiche_etape_texte', 'fiche_etape_photo', 'fiche_etape_photo_retirer', 'fiche_etape_retirer', 'fiche_etape_deplacer']) {
    // La base rend la ligne d'un AUTRE compte : le filtre `user_id` du double l'écarte.
    const { handler, requetes, gestes } = hote({ repondre: (r) => r.table === 'menage_fiche_etapes'
      ? { data: r.op === 'select' ? [{ ...etapeEnBase(), user_id: MEMBRE }] : [] } : null })
    const res = reponse()
    await handler(post({ action, property_id: BIEN, etape_id: E1, texte: 'x', sens: 'haut', data: JPEG.toString('base64') }), res)
    assert.strictEqual(res.code, 404, action)
    assert.strictEqual(res.body.code, 'introuvable')
    assert.ok(!gestes.some(g => g.nom === 'remove'), action)
  }
})

test('HÔTE · une rubrique envoyée en TABLEAU : 400 « rubrique », rien écrit (constat 8)', async () => {
  const { handler, requetes } = hote()
  const res = reponse()
  await handler(post({ action: 'fiche_texte', property_id: BIEN, rubrique: ['acces'], texte: 'x' }), res)
  assert.strictEqual(res.code, 400)
  assert.strictEqual(res.body.code, 'rubrique')
  assert.ok(!requetes.some(q => q.op === 'upsert'))
})

test('HÔTE · un fichier qui n’est pas un JPEG : 400 avec son code, rien envoyé ; une étape sans texte : 400 « texte_vide »', async () => {
  for (const corps of [{ action: 'fiche_etape_ajouter', rubrique: 'acces', texte: 'x', data: PNG.toString('base64') },
                       { action: 'fiche_etape_photo', etape_id: E1, data: PNG.toString('base64') }]) {
    const { handler, gestes } = hote({ repondre: (r) => r.table === 'menage_fiche_etapes' ? { data: [etapeEnBase()] } : null })
    const res = reponse()
    await handler(post({ ...corps, property_id: BIEN }), res)
    assert.strictEqual(res.code, 400, corps.action)
    assert.strictEqual(res.body.code, 'type')
    assert.strictEqual(gestes.length, 0)
  }
  const { handler, requetes } = hote()
  const res = reponse()
  await handler(post({ action: 'fiche_etape_ajouter', property_id: BIEN, rubrique: 'acces', texte: '   ' }), res)
  assert.deepStrictEqual([res.code, res.body.code], [400, 'texte_vide'])
  assert.ok(!requetes.some(q => q.op === 'insert'))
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

test('PRESTATAIRE · la fiche : l’introduction, les étapes et leurs photos signées, le nom du logement — ni auteur, ni compte', async () => {
  const { handler, requetes } = presta({ repondre: (r) => {
    if (r.table === 'menage_fiches') return { data: [{ rubrique: 'acces', texte: 'Porte vitrée', maj_le: '2026-12-22T10:00:00Z', maj_par: MEMBRE }] }
    if (r.table === 'menage_fiche_etapes') return { data: [{ id: E1, rubrique: 'acces', texte: 'La boîte à clés', chemin: 'f0e1d2c3-0000-4000-8000-000000000001.jpg', ordre: 1, maj_par: MEMBRE }] }
    return null
  } })
  const res = reponse()
  await handler(reqP(), res)
  assert.strictEqual(res.code, 200)
  assert.strictEqual(res.body.nom, 'La bulle')
  assert.strictEqual(res.body.rubriques.acces.texte, 'Porte vitrée')
  assert.deepStrictEqual(res.body.rubriques.acces.etapes.map(e => [e.texte, e.photo.id]), [['La boîte à clés', 'f0e1d2c3-0000-4000-8000-000000000001']])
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

test('APP DE LA PRESTATAIRE (lot 3c, review 1) : la fenêtre ne se cache que par `fermerFiche` ; la carte se peint APRÈS la mise à jour des logements', () => {
  const p = lire('apps', 'menages', 'public.html')
  const code = sansCommentaires(p)
  assert.doesNotMatch(code, /getElementById\('fiche-vue'\)\.style\.display = 'none'/, 'aucun chemin ne masque la fenêtre en direct (constat 7)')
  for (const f of ['function montrerAvis ()', 'function montrerCalendrier ()', 'function ouvrirEtapeControle (']) {
    const i = code.indexOf(f)
    assert.ok(i > 0, f)
    assert.match(code.slice(i, i + 1500), /fermerFiche\(\{ rendreFocus: false \}\)/, f + ' passe par fermerFiche')
  }
  const lecture = code.slice(code.indexOf('const data = await res.json()'), code.indexOf('newsItems = data.events'))
  assert.ok(lecture.indexOf('appliquerFichesDuServeur(data.fiches)') > lecture.indexOf('activeProps = biensConnus'),
    'la carte se peint avec les logements de CETTE lecture (constat 8)')
})

test('APP DE LA PRESTATAIRE : deux portes vers la fiche, une FENÊTRE avec son « Fermer » (lot 3c), rien gardé en aperçu', () => {
  const p = lire('apps', 'menages', 'public.html')
  const code = sansCommentaires(p)
  assert.match(p, /<div class="fiche-fenetre" id="fiche-vue" style="display:none" role="dialog" aria-modal="true" aria-labelledby="fiche-titre">/)
  assert.match(p, /id="fiche-retour" aria-label="Fermer la fiche"/)
  assert.ok((code.match(/data-fiche-bien="\$\{echapper\(/g) || []).length >= 2, 'la carte « Mes logements » ET la fiche d’un ménage')
  assert.doesNotMatch(p, /id="carte-fiches"/, 'une seule carte : « Mes logements »')
  assert.match(p, /<div class="filter-title">Mes logements<\/div>/)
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
  assert.match(corps, /if \(!res\.ok\) \{[\s\S]*?if \(res\.status === 401\) \{? ?oublierFiches\(null\)/, 'un lien invalide oublie tout')
  // Lot 2 (review 1, C1 et M10) : et les contrôles gardés, photos comprises.
  assert.match(corps, /if \(res\.status === 401\) \{ oublierFiches\(null\); oublierControles\(\) \}/)
  assert.match(corps, /catch \(err\) \{[\s\S]*?peindreCarteFiches\(lireGarde\(\)\.liste\)[\s\S]*?return \{ ok: false, reseau: true \}/, 'sans réseau, la carte gardée')
  const json = corps.indexOf('await res.json()')
  assert.ok(json > 0 && json < corps.lastIndexOf('appliquerFichesDuServeur(data.fiches)'))
})

test('LE SERVICE WORKER DE LA PRESTATAIRE A CHANGÉ DE VERSION AVEC LE MODÈLE DES ÉTAPES (constat C3) : une ancienne coquille hors ligne n’afficherait aucune étape', () => {
  const sw = lire('apps', 'menages', 'sw.js')
  const version = sw.match(/const CACHE_VERSION = '([^']+)'/)[1]
  assert.notStrictEqual(version, 'hotesmart-clean-v9-fiches', 'la coquille du modèle « galerie »')
  // Rebumpé depuis par le lot 2 (le contrôle de fin de ménage) : la version
  // doit être celle des étapes ou une plus récente, jamais la galerie.
  const n = Number((version.match(/-v(\d+)-/) || [])[1])
  assert.ok(n >= 10, `version ${version}`)
})

test('LE SERVICE WORKER DE LA PRESTATAIRE GARDE LES PHOTOS DES FICHES à chaque mise à jour', () => {
  const sw = lire('apps', 'menages', 'sw.js')
  assert.match(sw, /const CACHE_FICHES = 'menages-fiches-photos-v1'/)
  assert.match(sw, /k !== CACHE_VERSION && k !== CACHE_FICHES/)
  assert.ok(lire('apps', 'menages', 'public.html').includes("'menages-fiches-photos-v1'"), 'la page et le service worker nomment le même cache')
})
