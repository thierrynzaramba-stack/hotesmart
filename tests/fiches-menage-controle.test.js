// tests/fiches-menage-controle.test.js
// Lot 2 du chantier fiches ménage : LE CONTRÔLE DE FIN DE MÉNAGE (spec
// docs/specs/spec-fiches-menage.md §4, décisions D14 à D17 de Thierry,
// 27 décembre 2026). Chaque bloc de la fiche peut être contrôlé au « Fait » :
// des lignes à cocher (Fait / Pas fait) et des photos, à une fréquence réglée
// bloc par bloc.
//
// Trois étages, chacun prouvé où il vit :
//   1. le module (lib/cleaning/controle.js), sur une base EN MÉMOIRE qui
//      applique ses requêtes (tests/outils/base-memoire.js) : le tirage, sa
//      course, la validation, les photos, la conservation ;
//   2. la migration, APPLIQUÉE à un vrai Postgres (PGlite) : bornes, cascades,
//      RLS, et le contrôle à 9 « ok » ;
//   3. l'endpoint de la prestataire : « Marquer fait » s'arrête sur un contrôle
//      demandé, et `controleValider` ne le contourne pas.
//
// Les DATES : le module reçoit `aujourdhui` en argument (aucune horloge lue) ;
// l'endpoint, lui, lit l'horloge de Paris — ses ménages sont datés d'avant-hier.

process.env.SUPABASE_URL = process.env.SUPABASE_URL || 'http://localhost:54321'
process.env.SUPABASE_SERVICE_KEY = process.env.SUPABASE_SERVICE_KEY || 'test-key'

const test = require('node:test')
const assert = require('node:assert')
const fs = require('node:fs')
const path = require('node:path')
const Module = require('node:module')
const crypto = require('node:crypto')
const { baseMemoire } = require('./outils/base-memoire')

const RACINE = path.join(__dirname, '..')
const lire = (...p) => fs.readFileSync(path.join(RACINE, ...p), 'utf8')
const controle = require('../lib/cleaning/controle')

const U = '11111111-1111-4111-8111-111111111111'       // le compte
const AUTRE = '99999999-9999-4999-8999-999999999999'   // un autre compte
const BIEN = '209413'
const E1 = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'     // « Faire le lit », avec photo
const E2 = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'     // « Vider les poubelles »
const E_AUTRE = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc' // une étape d'un autre compte
const M = (n) => `0000000${n}-0000-4000-8000-00000000000${n}`
const JPEG = Buffer.concat([Buffer.from([0xFF, 0xD8, 0xFF, 0xE0]), Buffer.alloc(200, 1)])
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4E, 0x47]), Buffer.alloc(200, 1)])
const AUJ = '2026-12-27'
const menage = (n, jour = AUJ) => ({ id: M(n), property_id: BIEN, departure_date: jour })

function base (tables = {}) {
  const b = baseMemoire({
    tables: {
      menage_fiche_etapes: [
        { id: E1, user_id: U, property_id: BIEN, rubrique: 'deroule', texte: 'Faire le lit', chemin: 'lit.jpg', ordre: 1, cree_le: '2026-12-20T10:00:00Z' },
        { id: E2, user_id: U, property_id: BIEN, rubrique: 'deroule', texte: 'Vider les poubelles', chemin: null, ordre: 2, cree_le: '2026-12-20T10:01:00Z' },
        { id: E_AUTRE, user_id: AUTRE, property_id: BIEN, rubrique: 'deroule', texte: 'Ailleurs', chemin: null, ordre: 1, cree_le: '2026-12-20T10:00:00Z' }
      ],
      controle_reglages: [], controle_lignes: [], controle_tirages: [], controle_reponses: [],
      ...tables
    },
    uniques: {
      controle_reglages: [['user_id', 'property_id', 'rubrique']],
      controle_lignes: [['etape_id'], ['modele_chemin']],
      controle_tirages: [['menage_id', 'rubrique']],
      controle_reponses: [['menage_id', 'ligne_id'], ['chemin']]
    },
    defauts: {
      controle_lignes: () => ({ id: crypto.randomUUID(), cree_le: new Date().toISOString(), libelle: null, modele_chemin: null }),
      controle_tirages: () => ({ tire_le: new Date().toISOString(), valide_le: null }),
      controle_reponses: () => ({ id: crypto.randomUUID(), photo_efface_le: null })
    },
    // La garde des 12 points, comme le trigger de la migration (le vrai est
    // prouvé sur PGlite plus bas).
    declencheurs: {
      controle_lignes: (l, { table }) => l.source === 'point' &&
        table('controle_lignes').filter(x => x.source === 'point' && x.user_id === l.user_id &&
          x.property_id === l.property_id && x.rubrique === l.rubrique).length >= 12
        ? { message: 'controle_points_max' } : null
    }
  })
  // La photo de l'étape « Faire le lit », dans le bucket des FICHES (lot 1).
  b.fichiers('menage-fiches').set('lit.jpg', JPEG)
  return b
}
const ctx = { userId: U, propertyId: BIEN }
// Le Déroulé contrôlé : E1 en photo, E2 à cocher, un point à cocher.
async function deroule (b, frequence = 'chaque') {
  assert.ok((await controle.ecrireFrequence(b.client, { ...ctx, rubrique: 'deroule', frequence })).ok)
  assert.ok((await controle.formeEtape(b.client, { ...ctx, etapeId: E1, forme: 'photo' })).ok)
  assert.ok((await controle.formeEtape(b.client, { ...ctx, etapeId: E2, forme: 'case' })).ok)
  const p = await controle.ajouterPoint(b.client, { ...ctx, rubrique: 'deroule', libelle: 'Chauffage sur 17 °C', forme: 'case' })
  assert.ok(p.ok)
  const ligneDe = (etapeId) => b.lignes('controle_lignes').find(l => l.etape_id === etapeId).id
  return { photo: ligneDe(E1), poubelles: ligneDe(E2), chauffage: p.point.id }
}
const tirer = (b, menages, extra = {}) => controle.tirerControles(b.client, { userId: U, menages, aujourdhui: AUJ, ...extra })
const tirage = (b, id, rub = 'deroule') => b.lignes('controle_tirages').find(t => t.menage_id === id && t.rubrique === rub)
const valide = (id, jour, rub = 'deroule') => ({ menage_id: id, rubrique: rub, user_id: U, property_id: BIEN, jour, demande: true, frequence: 'semaine', tire_le: `${jour}T09:00:00Z`, valide_le: `${jour}T11:00:00Z` })

// ─── 1. Le module ───────────────────────────────────────────────────────────

test('SEPT FRÉQUENCES EN TOUTES LETTRES (D16), dans l’ordre de l’écran, et la migration tient les mêmes valeurs et bornes', () => {
  assert.deepStrictEqual(controle.FREQUENCES, ['jamais', 'chaque', 'un_sur_2', 'un_sur_3', 'jour', 'deux_jours', 'semaine'])
  assert.deepStrictEqual(controle.FORMES, ['case', 'photo'])
  assert.strictEqual(controle.POINTS_MAX, 12)
  assert.strictEqual(controle.CONSERVATION_JOURS, 183, 'six mois (D8)')
  const sql = lire('migrations', '2026-12-27-menage-controles.sql')
  for (const f of controle.FREQUENCES) assert.ok(sql.includes(`'${f}'`), `${f} dans la contrainte`)
  assert.ok(sql.includes(`n >= ${controle.POINTS_MAX}`), 'la borne des points est la même')
  assert.match(sql, new RegExp(`char_length\\(libelle\\) between 1\\s+and ${controle.LIBELLE_MAX}\\)`))
  assert.match(sql, new RegExp(`char_length\\(pourquoi\\) <= ${controle.POURQUOI_MAX}\\)`))
  for (const f of ['2026-12-27-menage-controles.sql', '2026-12-27-controle-menage-controles.sql']) {
    for (const l of lire('migrations', f).split('\n')) assert.ok(l.length < 60, `${f} : ligne trop longue (collage manuel) : ${l}`)
  }
  const fonction = sql.match(/create or replace function\s+public\.controle_points_max\(\)[\s\S]*?as \$\$/)[0]
  assert.match(fonction, /\n\s*set search_path = public\s*\n/)
})

test('TIRAGE : LES QUATRE BLOCS D’UN COUP, une fois — « À chaque ménage » demandé ; « Jamais » et un bloc sans ligne enregistrés « non » avec leur fréquence (review 1, C3)', async () => {
  const b = base()
  await deroule(b, 'chaque')
  // Accès : une fréquence, mais aucune ligne contrôlée → « non ».
  await controle.ecrireFrequence(b.client, { ...ctx, rubrique: 'acces', frequence: 'chaque' })
  const r = await tirer(b, [menage(1)])
  assert.ok(r.ok)
  const non = { demande: false, valide_le: null }
  assert.deepStrictEqual(r.tirages.get(M(1)), { acces: non, deroule: { demande: true, valide_le: null }, equipements: non, mise_en_place: non })
  assert.deepStrictEqual({ ...tirage(b, M(1)), tire_le: null }, { menage_id: M(1), rubrique: 'deroule', user_id: U, property_id: BIEN, jour: AUJ, demande: true, frequence: 'chaque', tire_le: null, valide_le: null })
  assert.deepStrictEqual([tirage(b, M(1), 'acces').frequence, tirage(b, M(1), 'equipements').frequence], ['chaque', 'jamais'])
  await tirer(b, [menage(1)])
  assert.strictEqual(b.lignes('controle_tirages').length, 4, 'une seule fois')
})

test('UN MÉNAGE TIRÉ NE SE RETIRE PLUS (review 1, C3) : l’hôte qui règle un bloc dans la journée ne fait pas demander un contrôle sur un ménage déjà passé', async () => {
  const b = base()
  await tirer(b, [menage(1)])
  assert.deepStrictEqual(b.lignes('controle_tirages').map(t => [t.rubrique, t.demande, t.frequence]),
    [['acces', false, 'jamais'], ['deroule', false, 'jamais'], ['equipements', false, 'jamais'], ['mise_en_place', false, 'jamais']])
  await deroule(b, 'chaque')
  const r = await tirer(b, [menage(1), menage(2)])
  assert.strictEqual(r.tirages.get(M(1)).deroule.demande, false, 'le tirage du matin ne bouge pas')
  assert.strictEqual(r.tirages.get(M(2)).deroule.demande, true, 'le ménage suivant, si')
  const c = await controle.controleDuMenage(b.client, { userId: U, menage: menage(1), aujourdhui: AUJ })
  assert.deepStrictEqual(c.attente, [])
})

test('TIRAGE « 1 sur 2 », « 1 sur 3 » AU HASARD, et un « non » ENREGISTRÉ ne se retire pas (sinon on retirerait jusqu’à tomber sur oui)', async () => {
  const b = base()
  await deroule(b, 'un_sur_2')
  assert.strictEqual((await tirer(b, [menage(1)], { aleatoire: () => 0.49 })).tirages.get(M(1)).deroule.demande, true)
  assert.strictEqual((await tirer(b, [menage(2)], { aleatoire: () => 0.5 })).tirages.get(M(2)).deroule.demande, false)
  assert.strictEqual(tirage(b, M(2)).demande, false, 'le « non » est en base')
  assert.strictEqual((await tirer(b, [menage(2)], { aleatoire: () => 0 })).tirages.get(M(2)).deroule.demande, false, 'pas de second tirage')
  await controle.ecrireFrequence(b.client, { ...ctx, rubrique: 'deroule', frequence: 'un_sur_3' })
  assert.strictEqual((await tirer(b, [menage(3)], { aleatoire: () => 0.33 })).tirages.get(M(3)).deroule.demande, true)
  assert.strictEqual((await tirer(b, [menage(4)], { aleatoire: () => 0.34 })).tirages.get(M(4)).deroule.demande, false)
})

test('JAMAIS AVANT LE JOUR DU MÉNAGE : un ménage de demain n’est pas tiré (la prestataire le saurait d’avance) ; le jour même, si', async () => {
  const b = base()
  await deroule(b, 'chaque')
  const r = await tirer(b, [menage(1, '2026-12-28'), menage(2, AUJ)])
  assert.strictEqual(r.tirages.get(M(1)), undefined)
  assert.strictEqual(r.tirages.get(M(2)).deroule.demande, true)
  assert.deepStrictEqual([...new Set(b.lignes('controle_tirages').map(t => t.menage_id))], [M(2)])
})

test('FRÉQUENCE EN JOURS : le premier ménage au moins N jours après le DERNIER CONTRÔLE RENDU du bloc — ni un tirage non rendu, ni un contrôle postérieur ne comptent', async () => {
  const b = base()
  await deroule(b, 'semaine')
  assert.strictEqual((await tirer(b, [menage(1, '2026-12-20')])).tirages.get(M(1)).deroule.demande, true, 'jamais contrôlé : on contrôle')
  b.lignes('controle_tirages').length = 0
  b.lignes('controle_tirages').push(valide(M(9), '2026-12-20'))
  // Un tirage DEMANDÉ mais pas rendu, plus récent : il ne compte pas.
  b.lignes('controle_tirages').push({ ...valide(M(8), '2026-12-25'), valide_le: null })
  // Un contrôle rendu APRÈS la date du ménage tiré : il ne compte pas non plus.
  b.lignes('controle_tirages').push(valide(M(7), '2026-12-30'))
  const r = await tirer(b, [menage(1, '2026-12-26'), menage(2, '2026-12-27')])
  assert.strictEqual(r.tirages.get(M(1)).deroule.demande, false, '6 jours après')
  assert.strictEqual(r.tirages.get(M(2)).deroule.demande, true, '7 jours après')

  const d = base()
  await deroule(d, 'deux_jours')
  d.lignes('controle_tirages').push(valide(M(9), '2026-12-24'))
  const r2 = await tirer(d, [menage(1, '2026-12-25'), menage(2, '2026-12-26')])
  assert.deepStrictEqual([r2.tirages.get(M(1)).deroule.demande, r2.tirages.get(M(2)).deroule.demande], [false, true])

  const j = base()
  await deroule(j, 'jour')
  j.lignes('controle_tirages').push(valide(M(9), '2026-12-26'))
  const r3 = await tirer(j, [menage(1, '2026-12-26'), menage(2, AUJ)])
  assert.deepStrictEqual([r3.tirages.get(M(1)).deroule.demande, r3.tirages.get(M(2)).deroule.demande], [false, true], 'un second ménage le même jour n’est pas recontrôlé')
})

test('UNE COURSE ENTRE DEUX LECTURES : la base tranche (insertion sans écraser), la RELECTURE fait foi — jamais deux tirages différents', async () => {
  const b = base()
  await deroule(b, 'un_sur_2')
  let fait = false
  b.crochet((r) => {
    if (!fait && r.table === 'controle_tirages' && r.op === 'upsert') {
      fait = true
      // L'autre lecture a tiré « non » juste avant nous.
      b.lignes('controle_tirages').push({ menage_id: M(1), rubrique: 'deroule', user_id: U, property_id: BIEN, jour: AUJ, demande: false, frequence: 'un_sur_2', tire_le: 'x', valide_le: null })
    }
  })
  const r = await tirer(b, [menage(1)], { aleatoire: () => 0 })
  assert.strictEqual(r.tirages.get(M(1)).deroule.demande, false, 'le « oui » de ce passage a perdu')
  assert.strictEqual(b.lignes('controle_tirages').filter(t => t.rubrique === 'deroule').length, 1)
  const ups = b.requetes.find(q => q.table === 'controle_tirages' && q.op === 'upsert')
  assert.deepStrictEqual(ups.options, { onConflict: 'menage_id,rubrique', ignoreDuplicates: true })
})

test('UNE PANNE N’EST PAS « RIEN À CONTRÔLER » : lecture des réglages, des lignes, du dernier contrôle ou écriture du tirage en panne → panne, rien d’écrit', async () => {
  for (const [cle, freq] of [['controle_reglages:select', 'chaque'], ['controle_lignes:select', 'chaque'], ['controle_tirages:upsert', 'chaque'], ['controle_tirages:select', 'semaine']]) {
    const b = base()
    await deroule(b, freq)
    b.panne(cle)
    assert.deepStrictEqual(await tirer(b, [menage(1)]), { panne: true }, cle)
    assert.strictEqual(b.lignes('controle_tirages').length, 0, cle)
  }
})

test('VALIDER : chaque case a sa réponse et chaque photo son fichier (D4), sinon un refus qui NOMME ce qui manque ; « Pas fait » est permis et compté (D17)', async () => {
  const b = base()
  const l = await deroule(b)
  await tirer(b, [menage(1)])
  const v0 = await controle.validerControle(b.client, { userId: U, menage: menage(1), reponses: [] })
  assert.deepStrictEqual(v0, { refus: 'photo_manquante', manquantes: [l.poubelles, l.chauffage], photosManquantes: [l.photo] })
  assert.ok((await controle.photoReponse(b.client, { userId: U, menage: menage(1), ligneId: l.photo, octets: JPEG, providerId: 'pp' })).ok)
  const v1 = await controle.validerControle(b.client, { userId: U, menage: menage(1), reponses: [{ ligne_id: l.poubelles, reponse: 'fait' }, { ligne_id: l.chauffage, reponse: 'peut-etre' }] })
  assert.deepStrictEqual(v1, { refus: 'reponses_incompletes', manquantes: [l.chauffage], photosManquantes: [] })
  assert.strictEqual(tirage(b, M(1)).valide_le, null, 'rien de validé sur un refus')
  const v2 = await controle.validerControle(b.client, { userId: U, menage: menage(1), providerId: 'pp', reponses: [
    { ligne_id: l.poubelles, reponse: 'fait', pourquoi: 'ignoré sur un « Fait »' },
    { ligne_id: l.chauffage, reponse: 'pas_fait', pourquoi: '  Radiateur   bloqué  ' + 'x'.repeat(300) }
  ] })
  assert.deepStrictEqual(v2, { ok: true, pasFait: 1, rubriques: ['deroule'] })
  assert.ok(tirage(b, M(1)).valide_le)
  const rep = Object.fromEntries(b.lignes('controle_reponses').map(r => [r.ligne_id, r]))
  assert.deepStrictEqual([rep[l.poubelles].libelle, rep[l.poubelles].reponse, rep[l.poubelles].pourquoi], ['Vider les poubelles', 'fait', null], 'libellé COPIÉ de l’étape')
  assert.strictEqual(rep[l.chauffage].reponse, 'pas_fait')
  assert.ok(rep[l.chauffage].pourquoi.startsWith('Radiateur   bloqué'), 'début nettoyé, texte gardé')
  assert.strictEqual(rep[l.chauffage].pourquoi.length, controle.POURQUOI_MAX)
  assert.strictEqual(rep[l.photo].libelle, 'Faire le lit')
  assert.strictEqual(rep[l.chauffage].provider_id, 'pp')
})

test('VALIDER EST IDEMPOTENT (la file hors ligne rejoue) : un contrôle rendu répond « deja » sans rien réécrire ; un ménage sans contrôle demandé répond « rien »', async () => {
  const b = base()
  const l = await deroule(b)
  await tirer(b, [menage(1)])
  await controle.photoReponse(b.client, { userId: U, menage: menage(1), ligneId: l.photo, octets: JPEG })
  const reponses = [{ ligne_id: l.poubelles, reponse: 'fait' }, { ligne_id: l.chauffage, reponse: 'fait' }]
  assert.ok((await controle.validerControle(b.client, { userId: U, menage: menage(1), reponses })).ok)
  const avant = b.requetes.length
  assert.deepStrictEqual(await controle.validerControle(b.client, { userId: U, menage: menage(1), reponses }), { ok: true, deja: true, pasFait: 0 })
  assert.ok(!b.requetes.slice(avant).some(q => q.op !== 'select'), 'aucune écriture au rejeu')
  assert.deepStrictEqual(await controle.validerControle(b.client, { userId: U, menage: menage(2), reponses: [] }), { ok: true, rien: true, pasFait: 0 })
})

test('PHOTO DE CONTRÔLE : refus d’une ligne à cocher, d’un bloc non demandé, d’un fichier qui n’est pas un JPEG, d’un contrôle déjà rendu — sans rien envoyer', async () => {
  const b = base()
  const l = await deroule(b)
  const envoi = () => b.gestes.filter(g => g.nom === 'upload').length
  assert.deepStrictEqual(await controle.photoReponse(b.client, { userId: U, menage: menage(1), ligneId: l.photo, octets: JPEG }), { refus: 'non_demande' })
  await tirer(b, [menage(1)])
  assert.deepStrictEqual(await controle.photoReponse(b.client, { userId: U, menage: menage(1), ligneId: l.poubelles, octets: JPEG }), { refus: 'forme' })
  assert.deepStrictEqual(await controle.photoReponse(b.client, { userId: U, menage: menage(1), ligneId: l.photo, octets: PNG }), { refus: 'type' })
  assert.strictEqual(envoi(), 0)
  await controle.photoReponse(b.client, { userId: U, menage: menage(1), ligneId: l.photo, octets: JPEG })
  await controle.validerControle(b.client, { userId: U, menage: menage(1), reponses: [{ ligne_id: l.poubelles, reponse: 'fait' }, { ligne_id: l.chauffage, reponse: 'fait' }] })
  assert.deepStrictEqual(await controle.photoReponse(b.client, { userId: U, menage: menage(1), ligneId: l.photo, octets: JPEG }), { refus: 'deja_valide' })
  assert.strictEqual(envoi(), 1)
})

test('PHOTO DE CONTRÔLE : un nom ALÉATOIRE (ni compte, ni bien, ni ménage) ; reprise = le nouveau fichier, puis la ligne, puis l’ancien retiré — une seule réponse', async () => {
  const b = base()
  const l = await deroule(b)
  await tirer(b, [menage(1)])
  const p1 = await controle.photoReponse(b.client, { userId: U, menage: menage(1), ligneId: l.photo, octets: JPEG })
  assert.ok(p1.ok && p1.photo.url)
  const [c1] = [...b.fichiers(controle.BUCKET).keys()]
  assert.match(c1, /^[0-9a-f-]{36}\.jpg$/)
  for (const x of [U, BIEN, M(1)]) assert.ok(!c1.includes(x))
  const p2 = await controle.photoReponse(b.client, { userId: U, menage: menage(1), ligneId: l.photo, octets: JPEG })
  const fichiers = [...b.fichiers(controle.BUCKET).keys()]
  assert.strictEqual(fichiers.length, 1, 'l’ancien fichier est parti')
  assert.notStrictEqual(fichiers[0], c1)
  assert.strictEqual(p2.photo.id, fichiers[0].replace(/\.jpg$/, ''))
  assert.strictEqual(b.lignes('controle_reponses').length, 1)
  assert.strictEqual(b.lignes('controle_reponses')[0].chemin, fichiers[0])
})

test('UNE LIGNE SUPPRIMÉE PAR L’HÔTE ENTRE LA PHOTO ET LA VALIDATION : elle n’est plus demandée, et sa photo orpheline part (fichier compris)', async () => {
  const b = base()
  const l = await deroule(b)
  const p = await controle.ajouterPoint(b.client, { ...ctx, rubrique: 'deroule', libelle: 'La terrasse', forme: 'photo' })
  await tirer(b, [menage(1)])
  await controle.photoReponse(b.client, { userId: U, menage: menage(1), ligneId: l.photo, octets: JPEG })
  await controle.photoReponse(b.client, { userId: U, menage: menage(1), ligneId: p.point.id, octets: JPEG })
  const orpheline = b.lignes('controle_reponses').find(r => r.ligne_id === p.point.id).chemin
  assert.ok((await controle.supprimerPoint(b.client, { ...ctx, pointId: p.point.id })).ok)
  const v = await controle.validerControle(b.client, { userId: U, menage: menage(1), reponses: [{ ligne_id: l.poubelles, reponse: 'fait' }, { ligne_id: l.chauffage, reponse: 'fait' }] })
  assert.ok(v.ok)
  assert.ok(!b.lignes('controle_reponses').some(r => r.ligne_id === p.point.id))
  assert.ok(!b.fichiers(controle.BUCKET).has(orpheline))
})

test('UN BLOC TIRÉ DONT L’HÔTE A RETIRÉ TOUTES LES LIGNES : « vide » — rien à remplir, et il se valide sans réponse', async () => {
  const b = base()
  await controle.ecrireFrequence(b.client, { ...ctx, rubrique: 'deroule', frequence: 'chaque' })
  const p = await controle.ajouterPoint(b.client, { ...ctx, rubrique: 'deroule', libelle: 'Chauffage', forme: 'case' })
  await tirer(b, [menage(1)])
  await controle.supprimerPoint(b.client, { ...ctx, pointId: p.point.id })
  const c = await controle.controleDuMenage(b.client, { userId: U, menage: menage(1), aujourdhui: AUJ })
  assert.deepStrictEqual(c, { ok: true, attente: ['deroule'], blocs: [], vides: ['deroule'] })
  assert.ok((await controle.validerControle(b.client, { userId: U, menage: menage(1), reponses: [] })).ok)
  assert.ok(tirage(b, M(1)).valide_le)
})

test('LES LIGNES QUE VOIT LA PRESTATAIRE : étapes dans l’ordre de la fiche, puis points ; modèle = la photo de l’étape (bucket des fiches) ; `deja` = sa photo envoyée', async () => {
  const b = base()
  const l = await deroule(b)
  await tirer(b, [menage(1)])
  await controle.photoReponse(b.client, { userId: U, menage: menage(1), ligneId: l.photo, octets: JPEG })
  const c = await controle.controleDuMenage(b.client, { userId: U, menage: menage(1), aujourdhui: AUJ })
  assert.deepStrictEqual(c.attente, ['deroule'])
  const lignes = c.blocs[0].lignes
  assert.deepStrictEqual(lignes.map(x => [x.libelle, x.forme]), [['Faire le lit', 'photo'], ['Vider les poubelles', 'case'], ['Chauffage sur 17 °C', 'case']])
  assert.match(lignes[0].modele.url, /\/menage-fiches\/lit\.jpg/)
  assert.match(lignes[0].deja.url, /\/menage-controles\//)
  assert.strictEqual(lignes[1].modele, null)
  assert.strictEqual(lignes[1].deja, null)
})

test('FORME D’UNE ÉTAPE : le bloc vient de l’ÉTAPE relue en base ; une étape d’un autre compte est introuvable ; « Pas contrôlée » retire la ligne ; changer de forme ne la double pas', async () => {
  const b = base()
  assert.deepStrictEqual(await controle.formeEtape(b.client, { ...ctx, etapeId: E_AUTRE, forme: 'case' }), { refus: 'introuvable' })
  assert.deepStrictEqual(await controle.formeEtape(b.client, { ...ctx, etapeId: E1, forme: 'video' }), { refus: 'forme' })
  await controle.formeEtape(b.client, { ...ctx, etapeId: E1, forme: 'case' })
  await controle.formeEtape(b.client, { ...ctx, etapeId: E1, forme: 'photo' })
  assert.deepStrictEqual(b.lignes('controle_lignes').map(x => [x.etape_id, x.rubrique, x.forme, x.source]), [[E1, 'deroule', 'photo', 'etape']])
  await controle.formeEtape(b.client, { ...ctx, etapeId: E1, forme: 'aucune' })
  assert.strictEqual(b.lignes('controle_lignes').length, 0)
})

test('POINTS AJOUTÉS : 12 au plus par bloc, refusé AVANT tout envoi ; un modèle sur une case est refusé ; un libellé vide aussi', async () => {
  const b = base()
  for (let i = 0; i < 12; i++) assert.ok((await controle.ajouterPoint(b.client, { ...ctx, rubrique: 'acces', libelle: `Point ${i}`, forme: 'case' })).ok)
  assert.deepStrictEqual(await controle.ajouterPoint(b.client, { ...ctx, rubrique: 'acces', libelle: 'Un de trop', forme: 'photo', octets: JPEG }), { refus: 'trop_de_points' })
  assert.ok((await controle.ajouterPoint(b.client, { ...ctx, rubrique: 'deroule', libelle: 'Autre bloc', forme: 'case' })).ok, 'un autre bloc reste libre')
  assert.deepStrictEqual(await controle.ajouterPoint(b.client, { ...ctx, rubrique: 'deroule', libelle: 'X', forme: 'case', octets: JPEG }), { refus: 'modele' })
  assert.deepStrictEqual(await controle.ajouterPoint(b.client, { ...ctx, rubrique: 'deroule', libelle: '   ', forme: 'case' }), { refus: 'libelle_vide' })
  assert.strictEqual(b.gestes.filter(g => g.nom === 'upload').length, 0)
})

test('CE QUE L’HÔTE LIT : un bloc attendu n’a pas encore de lignes ; un bloc rendu garde le libellé COPIÉ même si l’étape est réécrite ensuite', async () => {
  const b = base()
  const l = await deroule(b)
  await tirer(b, [menage(1)])
  const avant = await controle.lireReponses(b.client, { userId: U, menageId: M(1) })
  assert.deepStrictEqual(avant.blocs.map(x => [x.rubrique, x.rendu, x.lignes.length]), [['deroule', false, 0]])
  await controle.photoReponse(b.client, { userId: U, menage: menage(1), ligneId: l.photo, octets: JPEG })
  await controle.validerControle(b.client, { userId: U, menage: menage(1), reponses: [{ ligne_id: l.poubelles, reponse: 'pas_fait', pourquoi: 'Plus de sacs' }, { ligne_id: l.chauffage, reponse: 'fait' }] })
  b.lignes('menage_fiche_etapes').find(e => e.id === E2).texte = 'Texte réécrit'
  const r = await controle.lireReponses(b.client, { userId: U, menageId: M(1) })
  const lignes = r.blocs[0].lignes
  assert.ok(r.blocs[0].rendu)
  const pb = lignes.find(x => x.libelle === 'Vider les poubelles')
  assert.deepStrictEqual([pb.reponse, pb.pourquoi], ['pas_fait', 'Plus de sacs'])
  assert.ok(lignes.find(x => x.forme === 'photo').photo.url)
  assert.deepStrictEqual(await controle.lireReponses(b.client, { userId: AUTRE, menageId: M(1) }), { ok: true, blocs: [] }, 'un autre compte ne lit rien')
})

test('L’ÉTAT DU PLANNING : « attendu » tant que rien n’est rendu, « fait » ensuite avec le nombre de « Pas fait » ; un ménage sans contrôle demandé n’a pas de marque', async () => {
  const b = base()
  const l = await deroule(b, 'un_sur_2')
  await tirer(b, [menage(1)], { aleatoire: () => 0 })
  await tirer(b, [menage(2)], { aleatoire: () => 0.9 })
  let e = await controle.etatsControles(b.client, { userId: U, menageIds: [M(1), M(2), M(3)] })
  assert.deepStrictEqual([...e.etats], [[M(1), { etat: 'attendu', pasFait: 0 }]])
  await controle.photoReponse(b.client, { userId: U, menage: menage(1), ligneId: l.photo, octets: JPEG })
  await controle.validerControle(b.client, { userId: U, menage: menage(1), reponses: [{ ligne_id: l.poubelles, reponse: 'pas_fait' }, { ligne_id: l.chauffage, reponse: 'pas_fait' }] })
  e = await controle.etatsControles(b.client, { userId: U, menageIds: [M(1), M(2)] })
  assert.deepStrictEqual([...e.etats], [[M(1), { etat: 'fait', pasFait: 2 }]])
  b.panne('controle_tirages:select')
  assert.deepStrictEqual(await controle.etatsControles(b.client, { userId: U, menageIds: [M(1)] }), { panne: true })
})

test('CONSERVATION (D8) : une photo de plus de six mois — le FICHIER d’abord, puis la ligne marquée effacée, la réponse reste ; un stockage en panne ne touche à rien', async () => {
  const maintenant = Date.parse('2027-07-01T12:00:00Z')
  const vieux = new Date(maintenant - 200 * 86400000).toISOString()
  const recent = new Date(maintenant - 100 * 86400000).toISOString()
  const ligne = (chemin, repondu_le) => ({ id: crypto.randomUUID(), menage_id: M(1), user_id: U, property_id: BIEN, rubrique: 'deroule', ligne_id: null, libelle: 'x', forme: 'photo', reponse: null, chemin, photo_efface_le: null, repondu_le })
  const b = base({ controle_reponses: [ligne('vieux.jpg', vieux), ligne('recent.jpg', recent)] })
  b.fichiers(controle.BUCKET).set('vieux.jpg', JPEG)
  b.fichiers(controle.BUCKET).set('recent.jpg', JPEG)
  b.stockage(true)
  assert.deepStrictEqual(await controle.purgerPhotos(b.client, { maintenant }), { panne: true })
  assert.strictEqual(b.lignes('controle_reponses')[0].chemin, 'vieux.jpg', 'ligne intacte : reprise demain')
  b.stockage(false)
  assert.deepStrictEqual(await controle.purgerPhotos(b.client, { maintenant }), { ok: true, effacees: 1 })
  assert.deepStrictEqual([...b.fichiers(controle.BUCKET).keys()], ['recent.jpg'])
  const [v, r] = b.lignes('controle_reponses')
  assert.deepStrictEqual([v.chemin, v.photo_efface_le], [null, new Date(maintenant).toISOString()])
  assert.strictEqual(r.chemin, 'recent.jpg')
})

test('LA PURGE EST QUOTIDIENNE (marqueur `purge-controles`), posé APRÈS le travail : une purge ratée repart au passage suivant', async () => {
  const maintenant = Date.parse('2027-07-01T12:00:00Z')
  const b = base({ cron_logs: [] })
  b.panne('controle_reponses:select')
  assert.deepStrictEqual(await controle.purgerPhotosSiDue(b.client, { maintenant }), { panne: true })
  assert.strictEqual(b.lignes('cron_logs').length, 0, 'pas de marqueur sur une panne')
  b.reparer()
  assert.ok((await controle.purgerPhotosSiDue(b.client, { maintenant })).ok)
  assert.deepStrictEqual(b.lignes('cron_logs').map(x => [x.id, x.last_run]), [['purge-controles', new Date(maintenant).toISOString()]])
  assert.deepStrictEqual(await controle.purgerPhotosSiDue(b.client, { maintenant: maintenant + 3600000 }), { ok: true, saute: true, effacees: 0 })
})

test('CLOISONNEMENT : de bout en bout (réglage, tirage, photo, validation, lecture), chaque requête sur une table du contrôle porte LE COMPTE', async () => {
  const b = base()
  const l = await deroule(b)
  await tirer(b, [menage(1)])
  await controle.photoReponse(b.client, { userId: U, menage: menage(1), ligneId: l.photo, octets: JPEG })
  await controle.validerControle(b.client, { userId: U, menage: menage(1), reponses: [{ ligne_id: l.poubelles, reponse: 'fait' }, { ligne_id: l.chauffage, reponse: 'fait' }] })
  await controle.lireReponses(b.client, { userId: U, menageId: M(1) })
  await controle.lireControle(b.client, ctx)
  await controle.etatsControles(b.client, { userId: U, menageIds: [M(1)] })
  const tables = ['controle_reglages', 'controle_lignes', 'controle_tirages', 'controle_reponses', 'menage_fiche_etapes']
  const vues = b.requetes.filter(r => tables.includes(r.table))
  assert.ok(vues.length > 20)
  for (const r of vues) {
    if (r.op === 'insert' || r.op === 'upsert') {
      for (const x of [].concat(r.charge)) assert.strictEqual(x.user_id, U, `${r.table} ${r.op} sans le compte`)
    } else {
      assert.ok(r.filtres.some(f => f[0] === 'eq' && f[1] === 'user_id' && f[2] === U), `${r.table} ${r.op} sans le compte`)
    }
  }
})

// ─── 2. La migration, sur un vrai Postgres ──────────────────────────────────

const SOCLE = `
  create role anon; create role authenticated;
  alter default privileges in schema public grant all on tables to anon, authenticated;
  create schema auth; create table auth.users (id uuid primary key);
  create schema storage;
  create table storage.buckets (id text primary key, name text, public boolean,
    file_size_limit bigint, allowed_mime_types text[]);
  create table public.menages (id uuid primary key);
`
const LOT1 = () => lire('migrations', '2026-12-22-menage-fiches.sql')
const LOT2 = () => lire('migrations', '2026-12-27-menage-controles.sql')
const CTRL = () => lire('migrations', '2026-12-27-controle-menage-controles.sql')
async function pg () {
  const { PGlite } = await import('@electric-sql/pglite')
  const db = new PGlite()
  await db.exec(SOCLE)
  await db.query('insert into auth.users values ($1)', [U])
  return db
}
let db
test.before(async () => { db = await pg() })

test('LE CONTRÔLE ÉCHOUE sur une base qui n’a reçu NI le lot 1 NI le lot 2 : 9 lignes, pas toutes « ok »', async () => {
  const r = await db.query(CTRL())
  assert.strictEqual(r.rows.length, 9)
  assert.strictEqual(r.rows.find(l => l.point === 'lot 1 present (etapes)').etat, 'LOT 1 ABSENT')
  assert.ok(r.rows.some(l => l.etat === 'ABSENTE'))
})

test('la migration s’applique APRÈS le lot 1, se rejoue, et le contrôle rend 9 lignes « ok » ; bucket privé, JPEG, 2 Mo', async () => {
  await db.exec(LOT1())
  await db.exec(LOT2())
  await db.exec(LOT2())
  const r = await db.query(CTRL())
  assert.deepStrictEqual(r.rows.map(l => l.etat), Array(9).fill('ok'))
  const b = (await db.query(`select public, file_size_limit, allowed_mime_types from storage.buckets where id = 'menage-controles'`)).rows[0]
  assert.deepStrictEqual({ ...b, file_size_limit: Number(b.file_size_limit) }, { public: false, file_size_limit: 2097152, allowed_mime_types: ['image/jpeg'] })
})

test('CONTRE-ÉPREUVE : sans ses `revoke`, le contrôle dit « DROIT CLIENT » ; sans RLS, « RLS COUPEE »', async () => {
  const a = await pg()
  await a.exec(LOT1())
  await a.exec(LOT2().replace(/revoke all on public\.controle_\w+\s+from anon, authenticated;/g, ''))
  assert.strictEqual((await a.query(CTRL())).rows.find(l => l.point === 'aucun droit client').etat, 'DROIT CLIENT')
  await a.exec('alter table public.controle_tirages disable row level security')
  assert.strictEqual((await a.query(CTRL())).rows.find(l => l.point === 'RLS sur les quatre tables').etat, 'RLS COUPEE')
})

test('LA BASE TIENT LES 12 POINTS par bloc (les étapes ne comptent pas) ; un point sans libellé, une étape avec libellé sont refusés', async () => {
  const etape = (await db.query(`insert into menage_fiche_etapes (user_id, property_id, rubrique, texte, ordre) values ($1, $2, 'acces', 'Une étape', 1) returning id`, [U, BIEN])).rows[0].id
  await db.query(`insert into controle_lignes (user_id, property_id, rubrique, source, etape_id, forme) values ($1, $2, 'acces', 'etape', $3, 'case')`, [U, BIEN, etape])
  const point = (i, rub = 'acces') => db.query(`insert into controle_lignes (user_id, property_id, rubrique, source, libelle, forme, ordre) values ($1, $2, $3, 'point', $4, 'case', $5)`, [U, BIEN, rub, `Point ${i}`, i])
  for (let i = 0; i < 12; i++) await point(i)
  await assert.rejects(point(12), /controle_points_max/)
  await point(0, 'deroule')
  await assert.rejects(db.query(`insert into controle_lignes (user_id, property_id, rubrique, source, forme) values ($1, $2, 'deroule', 'point', 'case')`, [U, BIEN]), /controle_lignes_source/)
  await assert.rejects(db.query(`insert into controle_lignes (user_id, property_id, rubrique, source, etape_id, libelle, forme) values ($1, $2, 'acces', 'etape', gen_random_uuid(), 'x', 'case')`, [U, BIEN]))
})

test('CASCADES : supprimer l’étape emporte sa ligne ; supprimer une ligne garde la réponse (historique) ; supprimer le ménage emporte tirages et réponses', async () => {
  const m = crypto.randomUUID()
  await db.query('insert into public.menages values ($1)', [m])
  const etape = (await db.query(`insert into menage_fiche_etapes (user_id, property_id, rubrique, texte, ordre) values ($1, $2, 'equipements', 'Lave-linge', 1) returning id`, [U, BIEN])).rows[0].id
  const ligne = (await db.query(`insert into controle_lignes (user_id, property_id, rubrique, source, etape_id, forme) values ($1, $2, 'equipements', 'etape', $3, 'case') returning id`, [U, BIEN, etape])).rows[0].id
  await db.query(`insert into controle_tirages (menage_id, rubrique, user_id, property_id, jour, demande, frequence) values ($1, 'equipements', $2, $3, '2026-12-27', true, 'chaque')`, [m, U, BIEN])
  await db.query(`insert into controle_reponses (menage_id, user_id, property_id, rubrique, ligne_id, libelle, forme, reponse) values ($1, $2, $3, 'equipements', $4, 'Lave-linge', 'case', 'fait')`, [m, U, BIEN, ligne])
  await assert.rejects(db.query(`insert into controle_reponses (menage_id, user_id, property_id, rubrique, libelle, forme, reponse) values ($1, $2, $3, 'equipements', 'x', 'case', 'peut_etre')`, [m, U, BIEN]))
  await assert.rejects(db.query(`insert into controle_reponses (menage_id, user_id, property_id, rubrique, libelle, forme, pourquoi) values ($1, $2, $3, 'equipements', 'x', 'case', $4)`, [m, U, BIEN, 'x'.repeat(201)]))
  await db.query('delete from menage_fiche_etapes where id = $1', [etape])
  assert.strictEqual((await db.query('select count(*)::int n from controle_lignes where id = $1', [ligne])).rows[0].n, 0)
  const rep = (await db.query('select ligne_id, libelle from controle_reponses where menage_id = $1', [m])).rows
  assert.deepStrictEqual(rep, [{ ligne_id: null, libelle: 'Lave-linge' }])
  await db.query('delete from public.menages where id = $1', [m])
  assert.strictEqual((await db.query('select count(*)::int n from controle_tirages where menage_id = $1', [m])).rows[0].n, 0)
  assert.strictEqual((await db.query('select count(*)::int n from controle_reponses where menage_id = $1', [m])).rows[0].n, 0)
})

test('UN TIRAGE PAR MÉNAGE ET PAR BLOC, tenu par la clé : une seconde insertion est ignorée, pas doublée', async () => {
  const m = crypto.randomUUID()
  await db.query('insert into public.menages values ($1)', [m])
  const ins = (demande) => db.query(`insert into controle_tirages (menage_id, rubrique, user_id, property_id, jour, demande, frequence) values ($1, 'acces', $2, $3, '2026-12-27', $4, 'un_sur_2') on conflict (menage_id, rubrique) do nothing`, [m, U, BIEN, demande])
  await ins(false)
  await ins(true)
  assert.deepStrictEqual((await db.query('select demande from controle_tirages where menage_id = $1', [m])).rows, [{ demande: false }])
})

// ─── 3. L'endpoint de la prestataire ────────────────────────────────────────

const TOKEN = 'regina-x6w01q'
const PP = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd'
const AVANT_HIER = (() => { const d = new Date(Date.now() - 2 * 86400000); return d.toISOString().slice(0, 10) })()

function installerPresta (b) {
  const remplacer = (rel, exports) => {
    const abs = require.resolve(path.join(RACINE, rel))
    const m = new Module(abs); m.exports = exports; m.loaded = true
    require.cache[abs] = m
  }
  remplacer('node_modules/@supabase/supabase-js', { createClient: () => b.client })
  remplacer('lib/cron-property-status.js', { markReady: async () => {} })
  const appels = []
  remplacer('lib/notifications/evenements-menages.js', new Proxy({}, {
    get: (o, nom) => async (x) => { appels.push({ nom, x }) }
  }))
  for (const mod of ['../api/menages-public', '../lib/stats-avis', '../lib/attribution-prestataire']) {
    try { delete require.cache[require.resolve(mod)] } catch {}
  }
  return { handler: require('../api/menages-public'), appels }
}
function presta (b) {
  b.lignes('public_tokens').push({ token: TOKEN, user_id: U, property_ids: [BIEN] })
  b.lignes('profiles').push({ id: PP, account_user_id: U, pwa_token: TOKEN, access_mode: 'lien', first_name: 'Régina', active: true })
  b.lignes('menages').push({ id: M(1), user_id: U, property_id: BIEN, booking_id: 'b1', departure_date: AVANT_HIER, provider_id: PP, status: 'accepted', offered_to: null, proposee_a: null })
  return installerPresta(b)
}
function reponse () {
  const r = { code: 200, body: null }
  r.status = c => { r.code = c; return r }
  r.json = b => { r.body = b; return r }
  r.setHeader = () => {}
  r.end = () => r
  return r
}
const postP = (action, extra = {}) => ({ method: 'POST', query: { token: TOKEN }, headers: {},
  body: { action, booking_id: 'b1', property_id: BIEN, departure_date: AVANT_HIER, ...extra } })
const faits = (b) => b.lignes('menage_done').filter(x => x.booking_id === 'b1')

test('PRESTATAIRE · « Marquer fait » sur un ménage dont un bloc est contrôlé : 409 « contrôle », le tirage est fait, et le ménage n’est PAS marqué', async () => {
  const b = base({ menage_done: [] })
  await deroule(b, 'chaque')
  const { handler } = presta(b)
  const res = reponse()
  await handler(postP('markDone'), res)
  assert.strictEqual(res.code, 409)
  assert.deepStrictEqual([res.body.controle, res.body.code], [true, 'controle'])
  assert.strictEqual(tirage(b, M(1)).demande, true)
  assert.strictEqual(faits(b).length, 0)
})

test('PRESTATAIRE · LE TEST QUI COMPTE : `controleValider` envoyé à la main sur un ménage PAS ENCORE TIRÉ ne contourne pas le contrôle — tirage, puis refus, rien de marqué', async () => {
  const b = base({ menage_done: [] })
  await deroule(b, 'chaque')
  const { handler } = presta(b)
  const res = reponse()
  await handler(postP('controleValider', { reponses: [] }), res)
  assert.strictEqual(res.code, 409)
  assert.strictEqual(res.body.code, 'photo_manquante')
  assert.ok(Array.isArray(res.body.manquantes) && Array.isArray(res.body.photos_manquantes))
  assert.strictEqual(tirage(b, M(1)).valide_le, null)
  assert.strictEqual(faits(b).length, 0)
})

test('PRESTATAIRE · ouvrir, photographier, valider : le ménage est marqué fait par le MÊME writer, l’hôte prévenu UNE fois avec le nombre de « Pas fait » ; le rejeu ne repréviens pas', async () => {
  const b = base({ menage_done: [] })
  const l = await deroule(b, 'chaque')
  const { handler, appels } = presta(b)
  let res = reponse()
  await handler(postP('controleOuvrir'), res)
  assert.strictEqual(res.code, 200)
  assert.deepStrictEqual(res.body.controle.blocs[0].lignes.map(x => x.id), [l.photo, l.poubelles, l.chauffage])
  res = reponse()
  await handler(postP('controlePhoto', { ligne_id: l.photo, data: `data:image/jpeg;base64,${JPEG.toString('base64')}` }), res)
  assert.strictEqual(res.code, 200)
  assert.strictEqual(b.lignes('controle_reponses')[0].provider_id, PP, 'l’auteur est la porteuse du lien, pas le corps de la requête')
  const reponses = [{ ligne_id: l.poubelles, reponse: 'fait' }, { ligne_id: l.chauffage, reponse: 'pas_fait', pourquoi: 'Bloqué' }]
  res = reponse()
  await handler(postP('controleValider', { reponses }), res)
  assert.strictEqual(res.code, 200)
  assert.deepStrictEqual(res.body, { success: true, pas_fait: 1 })
  assert.strictEqual(faits(b).length, 1)
  assert.strictEqual(faits(b)[0].done_by_token, TOKEN)
  assert.deepStrictEqual(appels.filter(a => a.nom === 'notifierControleFait').map(a => [a.x.compte, a.x.propertyId, a.x.pasFait]), [[U, BIEN, 1]])
  res = reponse()
  await handler(postP('controleValider', { reponses }), res)
  assert.strictEqual(res.code, 200)
  assert.strictEqual(faits(b).length, 1)
  assert.strictEqual(appels.filter(a => a.nom === 'notifierControleFait').length, 1, 'le rejeu de la file ne repréviens pas')
})

test('PRESTATAIRE · un bloc tiré puis vidé par l’hôte ne bloque pas « Marquer fait » : il se valide vide, et le ménage passe', async () => {
  const b = base({ menage_done: [] })
  await controle.ecrireFrequence(b.client, { ...ctx, rubrique: 'acces', frequence: 'chaque' })
  const p = await controle.ajouterPoint(b.client, { ...ctx, rubrique: 'acces', libelle: 'Boîte à clés fermée', forme: 'case' })
  const { handler } = presta(b)
  let res = reponse()
  await handler(postP('markDone'), res)
  assert.strictEqual(res.code, 409)
  await controle.supprimerPoint(b.client, { ...ctx, pointId: p.point.id })
  res = reponse()
  await handler(postP('markDone'), res)
  assert.strictEqual(res.code, 200, JSON.stringify(res.body))
  assert.ok(tirage(b, M(1), 'acces').valide_le)
  assert.strictEqual(faits(b).length, 1)
})

test('PRESTATAIRE · une panne en lisant le contrôle coupe « Marquer fait » en 503 (l’action reste dans la file) — ne pas savoir n’est pas « rien de demandé »', async () => {
  const b = base({ menage_done: [] })
  await deroule(b, 'chaque')
  const { handler } = presta(b)
  b.panne('controle_reglages:select')
  const res = reponse()
  await handler(postP('markDone'), res)
  assert.strictEqual(res.code, 503)
  assert.strictEqual(faits(b).length, 0)
})

test('PRESTATAIRE · un ménage FUTUR ne s’ouvre pas au contrôle (400), et rien n’est tiré', async () => {
  const b = base({ menage_done: [] })
  await deroule(b, 'chaque')
  const { handler } = presta(b)
  const demain = new Date(Date.now() + 2 * 86400000).toISOString().slice(0, 10)
  const res = reponse()
  await handler(postP('controleOuvrir', { departure_date: demain }), res)
  assert.strictEqual(res.code, 400)
  assert.strictEqual(b.lignes('controle_tirages').length, 0)
})

test('PRESTATAIRE · le ménage d’une AUTRE prestataire : 403 sur les trois gestes du contrôle, rien tiré ni écrit', async () => {
  const b = base({ menage_done: [] })
  const l = await deroule(b, 'chaque')
  const { handler } = presta(b)
  b.lignes('menages')[0].provider_id = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee'
  for (const [action, extra] of [['controleOuvrir', {}], ['controlePhoto', { ligne_id: l.photo, data: JPEG.toString('base64') }], ['controleValider', { reponses: [] }]]) {
    const res = reponse()
    await handler(postP(action, extra), res)
    assert.strictEqual(res.code, 403, action)
  }
  assert.strictEqual(b.lignes('controle_tirages').length, 0)
  assert.strictEqual(b.lignes('controle_reponses').length, 0)
  assert.strictEqual(faits(b).length, 0)
})

// ─── 4. L'endpoint de l'hôte ────────────────────────────────────────────────
// Le montage du lot 1 (tests/fiches-menage.test.js) : la garde lit le profil,
// les droits et le logement ; le reste répond ce que le test dicte.

const { baseEnregistreuse, filtre } = require('./outils/base-enregistreuse')
const MEMBRE = '22222222-2222-4222-8222-222222222222'
const PROFIL_MEMBRE = { id: 'pr1', account_user_id: U, member_user_id: MEMBRE, active: true, accepted_at: '2026-01-01' }
function hote ({ user = U, profil = null, permissions = null, repondre = () => null } = {}) {
  const b = baseEnregistreuse((r) => {
    if (r.table === 'profiles') return { data: profil }
    if (r.table === 'profile_permissions') return { data: permissions }
    if (r.table === 'properties') {
      return { data: String(filtre(r, 'provider_property_id')) === BIEN && filtre(r, 'user_id') === U
        ? { provider_property_id: BIEN, name: 'La bulle' } : null }
    }
    return repondre(r) || { data: [] }
  })
  b.client.auth = { getUser: async () => (user ? { data: { user: { id: user } }, error: null } : { data: null, error: { message: 'x' } }) }
  const abs = require.resolve(path.join(RACINE, 'node_modules/@supabase/supabase-js'))
  const m = new Module(abs); m.exports = { createClient: () => b.client }; m.loaded = true
  require.cache[abs] = m
  for (const mod of ['../lib/require-permission', '../lib/permissions', '../api/menages']) {
    try { delete require.cache[require.resolve(mod)] } catch {}
  }
  return { handler: require('../api/menages'), ...b }
}
const getH = (q, entetes = {}) => ({ method: 'GET', query: q, headers: { authorization: 'Bearer jeton', ...entetes } })
const postH = (body, entetes = {}) => ({ method: 'POST', query: {}, body, headers: { authorization: 'Bearer jeton', ...entetes } })
const P1 = 'ffffffff-ffff-4fff-8fff-ffffffffffff'
const GESTES_HOTE = [
  { action: 'controle_frequence', rubrique: 'deroule', frequence: 'chaque' },
  { action: 'controle_etape', etape_id: E1, forme: 'photo' },
  { action: 'controle_point_ajouter', rubrique: 'deroule', libelle: 'x', forme: 'photo', data: JPEG.toString('base64') },
  { action: 'controle_point_modifier', point_id: P1, libelle: 'x', forme: 'case' },
  { action: 'controle_point_photo', point_id: P1, data: JPEG.toString('base64') },
  { action: 'controle_point_photo_retirer', point_id: P1 },
  { action: 'controle_point_retirer', point_id: P1 },
  { action: 'controle_point_deplacer', point_id: P1, sens: 'haut' }
]

test('HÔTE · un membre `menages: read` ne règle RIEN du contrôle : 403 sur les huit gestes, aucune écriture, aucun fichier', async () => {
  const { handler, requetes, gestes } = hote({ user: MEMBRE, profil: PROFIL_MEMBRE, permissions: { menages: 'read', property_scope: 'all' } })
  for (const corps of GESTES_HOTE) {
    const res = reponse()
    await handler(postH({ ...corps, property_id: BIEN }, { 'x-compte': U }), res)
    assert.strictEqual(res.code, 403, corps.action)
  }
  assert.ok(!requetes.some(r => r.table.startsWith('controle_')))
  assert.strictEqual(gestes.length, 0)
})

test('HÔTE · le titulaire règle la fréquence sur SON compte (auteur = la session) ; un délégué `menages: write` écrit sur le compte du titulaire, en son nom', async () => {
  let h = hote()
  let res = reponse()
  await h.handler(postH({ action: 'controle_frequence', property_id: BIEN, rubrique: 'deroule', frequence: 'un_sur_3' }), res)
  assert.deepStrictEqual([res.code, res.body], [200, { ok: true, frequence: 'un_sur_3' }])
  let up = h.requetes.find(r => r.table === 'controle_reglages' && r.op === 'upsert')
  assert.deepStrictEqual([up.charge.user_id, up.charge.property_id, up.charge.maj_par], [U, BIEN, U])
  h = hote({ user: MEMBRE, profil: PROFIL_MEMBRE, permissions: { menages: 'write', property_scope: 'all' } })
  res = reponse()
  await h.handler(postH({ action: 'controle_frequence', property_id: BIEN, rubrique: 'deroule', frequence: 'semaine' }, { 'x-compte': U }), res)
  assert.strictEqual(res.code, 200)
  up = h.requetes.find(r => r.table === 'controle_reglages' && r.op === 'upsert')
  assert.deepStrictEqual([up.charge.user_id, up.charge.maj_par], [U, MEMBRE])
})

test('HÔTE · une fréquence inconnue, un bloc inconnu : 400 avec leur code, rien écrit', async () => {
  const h = hote()
  for (const [corps, code] of [[{ rubrique: 'deroule', frequence: 'parfois' }, 'frequence'], [{ rubrique: 'cuisine', frequence: 'chaque' }, 'rubrique'], [{ rubrique: ['deroule'], frequence: 'chaque' }, 'rubrique']]) {
    const res = reponse()
    await h.handler(postH({ action: 'controle_frequence', property_id: BIEN, ...corps }), res)
    assert.deepStrictEqual([res.code, res.body.code], [400, code])
  }
  assert.ok(!h.requetes.some(r => r.op !== 'select'))
})

test('HÔTE · la fiche porte les réglages du contrôle ; une panne en les lisant rend `controle: null` (« indisponible »), jamais quatre blocs à « Jamais »', async () => {
  let h = hote({ repondre: (r) => r.table === 'controle_reglages' ? { data: [{ rubrique: 'acces', frequence: 'semaine' }] } : null })
  let res = reponse()
  await h.handler(getH({ action: 'fiche', bien: BIEN }), res)
  assert.strictEqual(res.code, 200)
  assert.deepStrictEqual(Object.keys(res.body.controle), ['acces', 'deroule', 'equipements', 'mise_en_place'])
  assert.strictEqual(res.body.controle.acces.frequence, 'semaine')
  h = hote({ repondre: (r) => r.table === 'controle_reglages' ? { error: { message: 'timeout' } } : null })
  res = reponse()
  await h.handler(getH({ action: 'fiche', bien: BIEN }), res)
  assert.strictEqual(res.code, 200, 'la fiche reste lisible')
  assert.strictEqual(res.body.controle, null)
})

test('HÔTE · le contrôle rendu d’un ménage : relu DANS LE COMPTE (un ménage d’ailleurs ne trouve rien) ; jour mal formé 400 ; un membre limité à un autre logement 403', async () => {
  let h = hote({ repondre: (r) => r.table === 'menages' ? { data: filtre(r, 'user_id') === U && filtre(r, 'booking_id') === 'b1' ? { id: M(1) } : null } : null })
  let res = reponse()
  await h.handler(getH({ action: 'controle_menage', bien: BIEN, booking: 'b-ailleurs', jour: AUJ }), res)
  // Lot 3b : la réponse porte aussi les blocs périodiques du ménage (aucun).
  assert.deepStrictEqual([res.code, res.body], [200, { ok: true, blocs: [], periodiques: [] }])
  assert.ok(!h.requetes.some(r => r.table.startsWith('controle_')))
  res = reponse()
  await h.handler(getH({ action: 'controle_menage', bien: BIEN, booking: 'b1', jour: AUJ }), res)
  assert.strictEqual(res.code, 200)
  for (const r of h.requetes.filter(q => q.table.startsWith('controle_'))) assert.strictEqual(filtre(r, 'user_id'), U)
  res = reponse()
  await h.handler(getH({ action: 'controle_menage', bien: BIEN, booking: 'b1', jour: '27/12/2026' }), res)
  assert.strictEqual(res.code, 400)
  h = hote({ user: MEMBRE, profil: PROFIL_MEMBRE, permissions: { menages: 'read', property_scope: 'selected', property_ids: ['999999'] } })
  res = reponse()
  await h.handler(getH({ action: 'controle_menage', bien: BIEN, booking: 'b1', jour: AUJ }, { 'x-compte': U }), res)
  assert.strictEqual(res.code, 403)
  assert.ok(!h.requetes.some(r => r.table === 'menages' || r.table.startsWith('controle_')))
})

// ─── Correctifs de la review 1 (docs/recette/reviews-menages-fiches-lot2.md) ──

test('C2 · VALIDER UN SECOND BLOC N’EFFACE PAS LES PHOTOS D’UN BLOC DÉJÀ RENDU : seules les photos orphelines des blocs validés ICI partent', async () => {
  const b = base()
  const l = await deroule(b)
  await controle.ecrireFrequence(b.client, { ...ctx, rubrique: 'mise_en_place', frequence: 'chaque' })
  const p = await controle.ajouterPoint(b.client, { ...ctx, rubrique: 'mise_en_place', libelle: 'Le kit d’accueil', forme: 'photo' })
  await tirer(b, [menage(1)])
  await controle.photoReponse(b.client, { userId: U, menage: menage(1), ligneId: l.photo, octets: JPEG })
  await controle.photoReponse(b.client, { userId: U, menage: menage(1), ligneId: p.point.id, octets: JPEG })
  // État SIMULÉ : le Déroulé rendu le premier, la Mise en place encore en
  // attente (un tirage des quatre blocs d'un coup ne le produit plus que par
  // une validation interrompue ; le correctif reste une protection).
  const photoDeroule = b.lignes('controle_reponses').find(r => r.ligne_id === l.photo).chemin
  // L'hôte supprime l'étape photo du Déroulé APRÈS le rendu : sa réponse garde
  // sa photo (historique), sa ligne n'existe plus.
  b.lignes('controle_tirages').find(t => t.rubrique === 'deroule').valide_le = '2026-12-27T10:00:00Z'
  await controle.formeEtape(b.client, { ...ctx, etapeId: E1, forme: 'aucune' })
  const v = await controle.validerControle(b.client, { userId: U, menage: menage(1), reponses: [] })
  assert.deepStrictEqual(v, { ok: true, pasFait: 0, rubriques: ['mise_en_place'] })
  assert.ok(b.lignes('controle_reponses').some(r => r.chemin === photoDeroule), 'la photo du Déroulé rendu reste')
  assert.ok(b.fichiers(controle.BUCKET).has(photoDeroule))
})

test('C4 · DEUX VALIDATIONS SIMULTANÉES : une seule pose `valide_le`, l’autre répond « déjà rendu » — l’hôte n’est prévenu qu’une fois', async () => {
  const b = base()
  const l = await deroule(b)
  await tirer(b, [menage(1)])
  await controle.photoReponse(b.client, { userId: U, menage: menage(1), ligneId: l.photo, octets: JPEG })
  // Juste avant SA mise à jour, l'autre validation est passée.
  b.crochet((r) => {
    if (r.table === 'controle_tirages' && r.op === 'update' && r.charge.valide_le) {
      for (const t of b.lignes('controle_tirages')) if (t.menage_id === M(1) && t.demande && !t.valide_le) t.valide_le = '2026-12-27T09:59:59Z'
    }
  })
  const v = await controle.validerControle(b.client, { userId: U, menage: menage(1), reponses: [{ ligne_id: l.poubelles, reponse: 'fait' }, { ligne_id: l.chauffage, reponse: 'pas_fait' }] })
  assert.deepStrictEqual(v, { ok: true, deja: true, pasFait: 0 })
})

test('M5 · UNE PURGE QUI A REMPLI SON LOT NE POSE PAS LE MARQUEUR : le passage suivant reprend le retard', async () => {
  const maintenant = Date.parse('2027-07-01T12:00:00Z')
  const vieux = new Date(maintenant - 200 * 86400000).toISOString()
  const reponses = Array.from({ length: 501 }, (_, i) => ({ id: crypto.randomUUID(), menage_id: M(1), user_id: U, property_id: BIEN, rubrique: 'deroule', ligne_id: null, libelle: 'x', forme: 'photo', reponse: null, chemin: `p${i}.jpg`, photo_efface_le: null, repondu_le: vieux }))
  const b = base({ controle_reponses: reponses, cron_logs: [] })
  const r1 = await controle.purgerPhotosSiDue(b.client, { maintenant })
  assert.deepStrictEqual([r1.effacees, r1.reste], [500, true])
  assert.strictEqual(b.lignes('cron_logs').length, 0)
  const r2 = await controle.purgerPhotosSiDue(b.client, { maintenant: maintenant + 300000 })
  assert.strictEqual(r2.effacees, 1)
  assert.strictEqual(b.lignes('cron_logs').length, 1, 'le retard est rattrapé : marqueur posé')
})

test('M11 · LES « PAS FAIT » SE COMPTENT EN PAGES : au-delà de 1000 lignes, le compte reste juste', async () => {
  const b = base({
    controle_tirages: [{ menage_id: M(1), rubrique: 'deroule', user_id: U, property_id: BIEN, jour: AUJ, demande: true, frequence: 'chaque', valide_le: 'x' }],
    controle_reponses: Array.from({ length: 1003 }, () => ({ id: crypto.randomUUID(), menage_id: M(1), user_id: U, reponse: 'pas_fait' }))
  })
  const e = await controle.etatsControles(b.client, { userId: U, menageIds: [M(1)] })
  assert.deepStrictEqual([...e.etats], [[M(1), { etat: 'fait', pasFait: 1003 }]])
})

test('S1 · PRESTATAIRE · un ménage QUE PERSONNE NE PORTE ne s’ouvre que sur un logement CONFIÉ : sans liaison ni ménage à elle, 403 sur les trois gestes, rien lu ni écrit', async () => {
  const b = base({ menage_done: [], property_cleaning_providers: [] })
  await deroule(b, 'chaque')
  const { handler } = presta(b)
  b.lignes('menages')[0].provider_id = null
  for (const [action, extra] of [['controleOuvrir', {}], ['controlePhoto', { ligne_id: E1, data: JPEG.toString('base64') }], ['controleValider', { reponses: [] }]]) {
    const res = reponse()
    await handler(postP(action, extra), res)
    assert.strictEqual(res.code, 403, action)
    assert.match(res.body.error, /pas confié/)
  }
  assert.strictEqual(b.lignes('controle_tirages').length, 0)
  assert.strictEqual(faits(b).length, 0)
  // Le même ménage, sur un logement où une liaison active la place : il s'ouvre.
  b.lignes('property_cleaning_providers').push({ user_id: U, property_id: BIEN, provider_id: PP, active: true })
  const res = reponse()
  await handler(postP('controleOuvrir'), res)
  assert.strictEqual(res.code, 200)
})

test('S1 · PRESTATAIRE · une panne en lisant les logements confiés est un 503, jamais une ouverture', async () => {
  const b = base({ menage_done: [], property_cleaning_providers: [] })
  await deroule(b, 'chaque')
  const { handler } = presta(b)
  b.lignes('menages')[0].provider_id = null
  b.panne('property_cleaning_providers:select')
  const res = reponse()
  await handler(postP('controleOuvrir'), res)
  assert.strictEqual(res.code, 503)
  assert.strictEqual(b.lignes('controle_tirages').length, 0)
})

test('C4 · PRESTATAIRE · le « Fait » qui échoue APRÈS la validation ne fait pas perdre la nouvelle à l’hôte : prévenu une fois, le rejeu ne repréviens pas', async () => {
  const b = base({ menage_done: [] })
  const l = await deroule(b, 'chaque')
  const { handler, appels } = presta(b)
  await handler(postP('controleOuvrir'), reponse())
  const ph = reponse()
  await handler(postP('controlePhoto', { ligne_id: l.photo, data: JPEG.toString('base64') }), ph)
  assert.strictEqual(ph.code, 200)
  const reponses = [{ ligne_id: l.poubelles, reponse: 'fait' }, { ligne_id: l.chauffage, reponse: 'fait' }]
  b.panne('menage_done:upsert')
  let res = reponse()
  await handler(postP('controleValider', { reponses }), res)
  assert.strictEqual(res.code, 500)
  assert.strictEqual(appels.filter(a => a.nom === 'notifierControleFait').length, 1)
  b.reparer()
  res = reponse()
  await handler(postP('controleValider', { reponses }), res)
  assert.strictEqual(res.code, 200)
  assert.strictEqual(faits(b).length, 1)
  assert.strictEqual(appels.filter(a => a.nom === 'notifierControleFait').length, 1)
})

test('C1 et M2 · LE PLANNING DE LA PRESTATAIRE : le ménage le plus RÉCENT d’abord avant la coupe à dix, et rien n’est tiré en aperçu', () => {
  const src = lire('api', 'menages-public.js')
  const bloc = src.slice(src.indexOf('LE CONTRÔLE DE FIN DE MÉNAGE QUI L\'ATTEND'), src.indexOf('controles,\n'))
  assert.match(bloc, /\.sort\(\(a, b\) => String\(b\.departure_date\)\.localeCompare\(String\(a\.departure_date\)\)\)\s*\.slice\(0, 10\)/)
  assert.ok(bloc.indexOf('if (enApercu(req))') < bloc.indexOf('tirerControles'), 'l’aperçu sort avant le tirage')
})

test('M14 · PRESTATAIRE · UN MÉNAGE DÉJÀ MARQUÉ FAIT (par l’hôte) NE SE TIRE PLUS : le « Fait » rejoué par la file passe, rien n’est tiré ni demandé', async () => {
  const b = base({ menage_done: [] })
  await deroule(b, 'chaque')
  const { handler } = presta(b)
  b.lignes('menage_done').push({ id: crypto.randomUUID(), user_id: U, property_id: BIEN, booking_id: 'b1', departure_date: AVANT_HIER, done_by_token: null })
  let res = reponse()
  await handler(postP('markDone'), res)
  assert.strictEqual(res.code, 200, JSON.stringify(res.body))
  res = reponse()
  await handler(postP('controleOuvrir'), res)
  assert.deepStrictEqual(res.body.controle, { attente: [], blocs: [] })
  res = reponse()
  await handler(postP('controleValider', { reponses: [] }), res)
  assert.strictEqual(res.code, 200)
  assert.strictEqual(b.lignes('controle_tirages').length, 0)
  assert.strictEqual(faits(b).length, 1)
})

test('M14 · PRESTATAIRE · un contrôle TIRÉ AVANT que l’hôte marque le ménage fait reste à rendre : sa validation passe, et ne retire rien', async () => {
  const b = base({ menage_done: [] })
  const l = await deroule(b, 'chaque')
  const { handler, appels } = presta(b)
  await handler(postP('controleOuvrir'), reponse())
  await handler(postP('controlePhoto', { ligne_id: l.photo, data: JPEG.toString('base64') }), reponse())
  b.lignes('menage_done').push({ id: crypto.randomUUID(), user_id: U, property_id: BIEN, booking_id: 'b1', departure_date: AVANT_HIER, done_by_token: null })
  const res = reponse()
  await handler(postP('controleValider', { reponses: [{ ligne_id: l.poubelles, reponse: 'fait' }, { ligne_id: l.chauffage, reponse: 'fait' }] }), res)
  assert.strictEqual(res.code, 200)
  assert.ok(tirage(b, M(1)).valide_le)
  assert.strictEqual(b.lignes('controle_tirages').length, 4)
  assert.strictEqual(appels.filter(a => a.nom === 'notifierControleFait').length, 1)
})
