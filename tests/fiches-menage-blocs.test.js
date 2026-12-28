// tests/fiches-menage-blocs.test.js
// Lot 3a du chantier fiches ménage : LES BLOCS AJOUTÉS PAR L'HÔTE (spec
// docs/specs/spec-fiches-menage.md §5.5, décision D18 de Thierry). En plus des
// quatre blocs fixes, l'hôte ajoute les siens (« Vitres », « Four ») ; un bloc
// ajouté se remplit comme les autres — introduction, étapes, photos, contrôle.
//
// Trois étages, chacun prouvé où il vit :
//   1. les modules (lib/cleaning/fiche.js, lib/cleaning/controle.js), sur une
//      base EN MÉMOIRE qui applique leurs requêtes ;
//   2. la migration, APPLIQUÉE à un vrai Postgres (PGlite) après les lots 1
//      et 2 : la table, la borne des huit, les six contraintes élargies, le
//      contrôle à 6 « ok » ;
//   3. l'endpoint de l'hôte : les quatre gestes gardés comme le reste de la
//      fiche, la suppression qui emporte le contrôle du bloc.
//
// Les DATES : le module du contrôle reçoit `aujourdhui` (aucune horloge lue).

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
const fiche = require('../lib/cleaning/fiche')
const controle = require('../lib/cleaning/controle')

const U = '11111111-1111-4111-8111-111111111111'       // le compte
const AUTRE = '99999999-9999-4999-8999-999999999999'   // un autre compte
const BIEN = '209413'
const BIEN2 = '169567'
const B_VITRES = 'b1b1b1b1-b1b1-4b1b-8b1b-b1b1b1b1b1b1'
const B_FOUR = 'b2b2b2b2-b2b2-4b2b-8b2b-b2b2b2b2b2b2'
const B_AUTRE = 'b3b3b3b3-b3b3-4b3b-8b3b-b3b3b3b3b3b3'  // un bloc d'un autre compte
const B_BIEN2 = 'b4b4b4b4-b4b4-4b4b-8b4b-b4b4b4b4b4b4'  // un bloc d'un autre logement
const B_SUPPR = 'b5b5b5b5-b5b5-4b5b-8b5b-b5b5b5b5b5b5'  // un bloc déjà supprimé
const R = (id) => 'bloc-' + id
const RUB_FIXES = ['acces', 'deroule', 'equipements', 'mise_en_place']
const M = (n) => `0000000${n}-0000-4000-8000-00000000000${n}`
const JPEG = Buffer.concat([Buffer.from([0xFF, 0xD8, 0xFF, 0xE0]), Buffer.alloc(200, 1)])
const AUJ = '2026-12-28'
const menage = (n, jour = AUJ, bien = BIEN) => ({ id: M(n), property_id: bien, departure_date: jour })

const bloc = (id, titre, ordre, extra = {}) => ({ id, user_id: U, property_id: BIEN, titre, ordre,
  cree_le: `2026-12-2${ordre}T10:00:00Z`, maj_le: null, maj_par: null, supprime_le: null, ...extra })
const BLOCS = () => [
  bloc(B_VITRES, 'Vitres', 1),
  bloc(B_FOUR, 'Four', 2),
  bloc(B_AUTRE, 'Ailleurs', 1, { user_id: AUTRE }),
  bloc(B_BIEN2, 'Terrasse', 1, { property_id: BIEN2 }),
  bloc(B_SUPPR, 'Balcon', 3, { supprime_le: '2026-12-27T09:00:00Z' })
]

function base (tables = {}) {
  return baseMemoire({
    tables: {
      menage_fiche_blocs: BLOCS(),
      menage_fiches: [], menage_fiche_etapes: [],
      controle_reglages: [], controle_lignes: [], controle_tirages: [], controle_reponses: [],
      ...tables
    },
    uniques: {
      menage_fiches: [['user_id', 'property_id', 'rubrique']],
      controle_reglages: [['user_id', 'property_id', 'rubrique']],
      controle_lignes: [['etape_id'], ['modele_chemin']],
      controle_tirages: [['menage_id', 'rubrique']],
      controle_reponses: [['menage_id', 'ligne_id'], ['chemin']]
    },
    defauts: {
      menage_fiche_blocs: () => ({ cree_le: new Date().toISOString(), supprime_le: null }),
      menage_fiche_etapes: () => ({ id: crypto.randomUUID(), cree_le: new Date().toISOString(), chemin: null }),
      controle_lignes: () => ({ id: crypto.randomUUID(), cree_le: new Date().toISOString(), libelle: null, modele_chemin: null }),
      controle_tirages: () => ({ tire_le: new Date().toISOString(), valide_le: null }),
      controle_reponses: () => ({ id: crypto.randomUUID(), photo_efface_le: null })
    },
    // La borne des huit blocs actifs, comme le trigger de la migration (le
    // vrai est prouvé sur PGlite plus bas).
    declencheurs: {
      menage_fiche_blocs: (l, { table }) => table('menage_fiche_blocs').filter(x => x.user_id === l.user_id &&
        x.property_id === l.property_id && !x.supprime_le).length >= 8
        ? { message: 'menage_fiche_blocs_max' } : null
    }
  })
}
const ecritures = (b, t) => b.requetes.filter(r => r.table === t && r.op !== 'select')

// ─── 1. Les modules ─────────────────────────────────────────────────────────

test('AJOUTER : le titre est ramené à une ligne, le bloc prend le rang suivant et rend `bloc-<uuid>` ; la fiche le sert APRÈS les quatre blocs fixes, avec son titre', async () => {
  const b = base()
  const r = await fiche.ajouterBloc(b.client, { userId: U, propertyId: BIEN, titre: '  Le   four\n et la hotte ', par: U })
  assert.ok(r.ok)
  assert.match(r.bloc.id, /^bloc-[0-9a-f-]{36}$/)
  assert.strictEqual(r.bloc.titre, 'Le four et la hotte')
  const ligne = b.lignes('menage_fiche_blocs').find(x => 'bloc-' + x.id === r.bloc.id)
  assert.deepStrictEqual([ligne.user_id, ligne.property_id, ligne.ordre, ligne.maj_par], [U, BIEN, 3, U])
  const f = await fiche.lireFiche(b.client, { userId: U, propertyId: BIEN })
  assert.ok(f.ok)
  assert.deepStrictEqual(Object.keys(f.rubriques),
    ['acces', 'deroule', 'equipements', 'mise_en_place', R(B_VITRES), R(B_FOUR), r.bloc.id])
  assert.deepStrictEqual(f.blocs.map(x => x.titre), ['Vitres', 'Four', 'Le four et la hotte'],
    'ni le bloc d’un autre compte, ni celui d’un autre logement, ni le bloc supprimé')
  assert.strictEqual(f.rubriques[R(B_VITRES)].titre, 'Vitres')
})

test('AJOUTER · un titre vide, un titre de 61 caractères sont refusés ; le 9e bloc actif aussi — un bloc SUPPRIMÉ ne compte pas', async () => {
  const b = base()
  for (const [titre, code] of [['   ', 'titre_vide'], [null, 'titre_vide'], ['x'.repeat(61), 'titre_trop_long']]) {
    assert.deepStrictEqual(await fiche.ajouterBloc(b.client, { userId: U, propertyId: BIEN, titre }), { refus: code })
  }
  assert.ok((await fiche.ajouterBloc(b.client, { userId: U, propertyId: BIEN, titre: 'x'.repeat(60) })).ok)
  // Vitres, Four, le bloc de 60 caractères : 3 actifs (Balcon est supprimé).
  for (let i = 0; i < 5; i++) assert.ok((await fiche.ajouterBloc(b.client, { userId: U, propertyId: BIEN, titre: 'Bloc ' + i })).ok)
  assert.deepStrictEqual(await fiche.ajouterBloc(b.client, { userId: U, propertyId: BIEN, titre: 'Neuvième' }), { refus: 'trop_de_blocs' })
  assert.ok((await fiche.ajouterBloc(b.client, { userId: U, propertyId: BIEN2, titre: 'Autre logement' })).ok, 'la borne est par logement')
})

test('AJOUTER · deux onglets qui passent tous deux le compte : la BASE refuse le 9e, et le refus reste un refus (pas une panne)', async () => {
  const b = base()
  for (let i = 0; i < 6; i++) await fiche.ajouterBloc(b.client, { userId: U, propertyId: BIEN, titre: 'Bloc ' + i })
  assert.strictEqual(b.lignes('menage_fiche_blocs').filter(x => x.user_id === U && x.property_id === BIEN && !x.supprime_le).length, 8)
  // L'autre onglet a lu le compte AVANT : on simule en masquant le compte.
  b.crochet((r) => { if (r.table === 'menage_fiche_blocs' && r.op === 'select') r.filtres.push(['eq', 'id', 'personne']) })
  assert.deepStrictEqual(await fiche.ajouterBloc(b.client, { userId: U, propertyId: BIEN, titre: 'Course' }), { refus: 'trop_de_blocs' })
})

test('UN BLOC N’EXISTE QUE S’IL EST EN BASE : un `bloc-<uuid>` bien formé mais inconnu, d’un autre compte, d’un autre logement ou supprimé est refusé par les QUATRE writers, et rien n’est écrit', async () => {
  const b = base()
  const inconnu = R(crypto.randomUUID())
  // Bien formé mais pas (ou plus) à ce logement : `bloc_introuvable`, que
  // l'écran dit « supprimé, rouvrez » (review 1, constat 5) ; mal formé :
  // `rubrique`.
  for (const rub of [inconnu, R(B_AUTRE), R(B_BIEN2), R(B_SUPPR), 'bloc-pas-un-uuid']) {
    const base4 = { userId: U, propertyId: BIEN, rubrique: rub, par: U }
    const refus = { refus: rub === 'bloc-pas-un-uuid' ? 'rubrique' : 'bloc_introuvable' }
    assert.deepStrictEqual(await fiche.ecrireTexte(b.client, { ...base4, texte: 'x' }), refus, rub)
    assert.deepStrictEqual(await fiche.ajouterEtape(b.client, { ...base4, texte: 'x', octets: JPEG }), refus, rub)
    assert.deepStrictEqual(await controle.ecrireFrequence(b.client, { ...base4, frequence: 'chaque' }), refus, rub)
    assert.deepStrictEqual(await controle.ajouterPoint(b.client, { ...base4, libelle: 'x', forme: 'photo', octets: JPEG }), refus, rub)
  }
  for (const t of ['menage_fiches', 'menage_fiche_etapes', 'controle_reglages', 'controle_lignes']) assert.strictEqual(ecritures(b, t).length, 0, t)
  assert.strictEqual(b.fichiers('menage-fiches').size + b.fichiers('menage-controles').size, 0, 'aucun fichier déposé')
})

test('UN BLOC AJOUTÉ SE REMPLIT COMME LES AUTRES : introduction, étape avec photo, fréquence, point de contrôle — relus par la fiche et par le contrôle', async () => {
  const b = base()
  const base4 = { userId: U, propertyId: BIEN, rubrique: R(B_VITRES), par: U }
  assert.ok((await fiche.ecrireTexte(b.client, { ...base4, texte: 'Les vitres du séjour' })).ok)
  const e = await fiche.ajouterEtape(b.client, { ...base4, texte: 'Baie vitrée, côté terrasse', octets: JPEG })
  assert.ok(e.ok)
  assert.ok((await controle.ecrireFrequence(b.client, { ...base4, frequence: 'chaque' })).ok)
  assert.ok((await controle.formeEtape(b.client, { userId: U, propertyId: BIEN, etapeId: e.etape.id, forme: 'photo', par: U })).ok)
  assert.ok((await controle.ajouterPoint(b.client, { ...base4, libelle: 'Pas de traces', forme: 'case' })).ok)
  const f = await fiche.lireFiche(b.client, { userId: U, propertyId: BIEN })
  assert.strictEqual(f.rubriques[R(B_VITRES)].texte, 'Les vitres du séjour')
  assert.deepStrictEqual(f.rubriques[R(B_VITRES)].etapes.map(x => x.texte), ['Baie vitrée, côté terrasse'])
  assert.ok(f.rubriques[R(B_VITRES)].etapes[0].photo.url)
  const c = await controle.lireControle(b.client, { userId: U, propertyId: BIEN })
  assert.deepStrictEqual(Object.keys(c.blocs), ['acces', 'deroule', 'equipements', 'mise_en_place', R(B_VITRES), R(B_FOUR)])
  assert.strictEqual(c.blocs[R(B_VITRES)].frequence, 'chaque')
  assert.strictEqual(c.blocs[R(B_VITRES)].etapes[e.etape.id], 'photo')
  assert.deepStrictEqual(c.blocs[R(B_VITRES)].points.map(p => p.libelle), ['Pas de traces'])
})

test('RENOMMER et DÉPLACER : le titre change, l’ordre est renuméroté et rendu ; un bloc supprimé ou d’un autre compte répond `bloc_introuvable`', async () => {
  const b = base()
  assert.deepStrictEqual(await fiche.renommerBloc(b.client, { userId: U, propertyId: BIEN, rubrique: R(B_FOUR), titre: ' Four  et micro-ondes ', par: U }),
    { ok: true, titre: 'Four et micro-ondes' })
  assert.deepStrictEqual(await fiche.renommerBloc(b.client, { userId: U, propertyId: BIEN, rubrique: R(B_FOUR), titre: '' }), { refus: 'titre_vide' })
  const d = await fiche.deplacerBloc(b.client, { userId: U, propertyId: BIEN, rubrique: R(B_FOUR), sens: 'haut' })
  assert.deepStrictEqual(d, { ok: true, ordre: [R(B_FOUR), R(B_VITRES)] })
  assert.deepStrictEqual((await fiche.lireFiche(b.client, { userId: U, propertyId: BIEN })).blocs.map(x => x.titre), ['Four et micro-ondes', 'Vitres'])
  assert.deepStrictEqual(await fiche.deplacerBloc(b.client, { userId: U, propertyId: BIEN, rubrique: R(B_FOUR), sens: 'gauche' }), { refus: 'sens' })
  for (const rub of [R(B_SUPPR), R(B_AUTRE), 'acces']) {
    const attendu = rub === 'acces' ? { refus: 'rubrique' } : { refus: 'bloc_introuvable' }
    assert.deepStrictEqual(await fiche.renommerBloc(b.client, { userId: U, propertyId: BIEN, rubrique: rub, titre: 'x' }), attendu, rub)
    assert.deepStrictEqual(await fiche.deplacerBloc(b.client, { userId: U, propertyId: BIEN, rubrique: rub, sens: 'bas' }), attendu, rub)
    assert.deepStrictEqual(await fiche.supprimerBloc(b.client, { userId: U, propertyId: BIEN, rubrique: rub }), attendu, rub)
  }
  assert.strictEqual(b.lignes('menage_fiche_blocs').find(x => x.id === B_AUTRE).titre, 'Ailleurs')
})

test('SUPPRIMER : le bloc est MARQUÉ, son introduction, ses étapes et leurs photos partent ; son contrôle (réglage, lignes, modèles) part avec `oublierBloc` ; les contrôles déjà RENDUS restent', async () => {
  const b = base()
  const base4 = { userId: U, propertyId: BIEN, rubrique: R(B_VITRES), par: U }
  await fiche.ecrireTexte(b.client, { ...base4, texte: 'Intro' })
  const e = await fiche.ajouterEtape(b.client, { ...base4, texte: 'Baie', octets: JPEG })
  await controle.ecrireFrequence(b.client, { ...base4, frequence: 'chaque' })
  await controle.formeEtape(b.client, { userId: U, propertyId: BIEN, etapeId: e.etape.id, forme: 'case', par: U })
  const p = await controle.ajouterPoint(b.client, { ...base4, libelle: 'Modèle', forme: 'photo', octets: JPEG })
  // Un contrôle déjà rendu sur ce bloc (l'historique).
  b.lignes('controle_tirages').push({ menage_id: M(1), rubrique: R(B_VITRES), user_id: U, property_id: BIEN, jour: '2026-12-20', demande: true, frequence: 'chaque', valide_le: '2026-12-20T12:00:00Z' })
  b.lignes('controle_reponses').push({ id: crypto.randomUUID(), menage_id: M(1), user_id: U, property_id: BIEN, rubrique: R(B_VITRES), ligne_id: p.point.id, libelle: 'Modèle', forme: 'case', reponse: 'fait', chemin: null })
  assert.strictEqual(b.fichiers('menage-fiches').size, 1)
  assert.strictEqual(b.fichiers('menage-controles').size, 1)

  assert.deepStrictEqual(await fiche.supprimerBloc(b.client, { userId: U, propertyId: BIEN, rubrique: R(B_VITRES) }), { ok: true })
  assert.ok(b.lignes('menage_fiche_blocs').find(x => x.id === B_VITRES).supprime_le, 'marqué, pas effacé')
  assert.strictEqual(b.lignes('menage_fiches').filter(x => x.rubrique === R(B_VITRES)).length, 0)
  assert.strictEqual(b.lignes('menage_fiche_etapes').filter(x => x.rubrique === R(B_VITRES)).length, 0)
  assert.strictEqual(b.fichiers('menage-fiches').size, 0, 'la photo de l’étape est retirée')
  assert.deepStrictEqual(await controle.oublierBloc(b.client, { userId: U, propertyId: BIEN, rubrique: R(B_VITRES) }), { ok: true })
  assert.strictEqual(b.lignes('controle_reglages').filter(x => x.rubrique === R(B_VITRES)).length, 0)
  assert.strictEqual(b.lignes('controle_lignes').filter(x => x.rubrique === R(B_VITRES)).length, 0)
  assert.strictEqual(b.fichiers('menage-controles').size, 0, 'la photo modèle du point est retirée')
  assert.strictEqual(b.lignes('controle_tirages').length, 1, 'le tirage rendu reste')
  assert.strictEqual(b.lignes('controle_reponses').length, 1, 'la réponse rendue reste')
  // Plus rien n'est servi, et plus rien ne s'y écrit.
  const f = await fiche.lireFiche(b.client, { userId: U, propertyId: BIEN })
  assert.ok(!(R(B_VITRES) in f.rubriques))
  assert.deepStrictEqual(await fiche.ecrireTexte(b.client, { ...base4, texte: 'Revenir' }), { refus: 'bloc_introuvable' })
  assert.deepStrictEqual(await controle.oublierBloc(b.client, { userId: U, propertyId: BIEN, rubrique: 'acces' }), { refus: 'rubrique' }, 'un bloc fixe ne s’oublie pas')
})

test('CE QUI RESTE D’UN BLOC SUPPRIMÉ (un effacement qui a échoué) N’EST NI SERVI, NI TIRÉ', async () => {
  const b = base({
    menage_fiches: [{ user_id: U, property_id: BIEN, rubrique: R(B_SUPPR), texte: 'Reste', maj_le: null }],
    menage_fiche_etapes: [{ id: crypto.randomUUID(), user_id: U, property_id: BIEN, rubrique: R(B_SUPPR), texte: 'Reste', chemin: null, ordre: 1, cree_le: '2026-12-20T10:00:00Z' }],
    controle_reglages: [{ user_id: U, property_id: BIEN, rubrique: R(B_SUPPR), frequence: 'chaque' }],
    controle_lignes: [{ id: crypto.randomUUID(), user_id: U, property_id: BIEN, rubrique: R(B_SUPPR), source: 'point', libelle: 'Reste', forme: 'case', ordre: 1, cree_le: '2026-12-20T10:00:00Z' }]
  })
  const f = await fiche.lireFiche(b.client, { userId: U, propertyId: BIEN })
  assert.ok(!(R(B_SUPPR) in f.rubriques))
  const c = await controle.lireControle(b.client, { userId: U, propertyId: BIEN })
  assert.ok(!(R(B_SUPPR) in c.blocs))
  const t = await controle.tirerControles(b.client, { userId: U, menages: [menage(1)], aujourdhui: AUJ })
  assert.ok(t.ok)
  assert.ok(!(R(B_SUPPR) in t.tirages.get(M(1))), 'aucun tirage pour le bloc supprimé')
  // Et une étape restée ne reçoit plus de contrôle.
  const etape = b.lignes('menage_fiche_etapes')[0].id
  assert.deepStrictEqual(await controle.formeEtape(b.client, { userId: U, propertyId: BIEN, etapeId: etape, forme: 'case' }), { refus: 'introuvable' })
})

test('LE TIRAGE COUVRE LES BLOCS AJOUTÉS : demandé, servi à la prestataire dans l’ordre de l’hôte, APRÈS les blocs fixes, avec son titre', async () => {
  const b = base({
    controle_reglages: [
      { user_id: U, property_id: BIEN, rubrique: 'acces', frequence: 'chaque' },
      { user_id: U, property_id: BIEN, rubrique: R(B_VITRES), frequence: 'chaque' },
      { user_id: U, property_id: BIEN, rubrique: R(B_FOUR), frequence: 'chaque' }
    ],
    controle_lignes: [
      { id: crypto.randomUUID(), user_id: U, property_id: BIEN, rubrique: 'acces', source: 'point', libelle: 'Porte fermée', forme: 'case', ordre: 1, cree_le: '2026-12-20T10:00:00Z' },
      { id: crypto.randomUUID(), user_id: U, property_id: BIEN, rubrique: R(B_VITRES), source: 'point', libelle: 'Pas de traces', forme: 'case', ordre: 1, cree_le: '2026-12-20T10:00:00Z' },
      { id: crypto.randomUUID(), user_id: U, property_id: BIEN, rubrique: R(B_FOUR), source: 'point', libelle: 'Grille propre', forme: 'case', ordre: 1, cree_le: '2026-12-20T10:00:00Z' }
    ]
  })
  // Le Four passe AVANT les Vitres dans l'ordre de l'hôte.
  await fiche.deplacerBloc(b.client, { userId: U, propertyId: BIEN, rubrique: R(B_FOUR), sens: 'haut' })
  const c = await controle.controleDuMenage(b.client, { userId: U, menage: menage(1), aujourdhui: AUJ })
  assert.ok(c.ok)
  assert.deepStrictEqual(c.blocs.map(x => [x.rubrique, x.titre]), [['acces', null], [R(B_FOUR), 'Four'], [R(B_VITRES), 'Vitres']])
  assert.deepStrictEqual(c.blocs.map(x => x.lignes.map(l => l.libelle)), [['Porte fermée'], ['Grille propre'], ['Pas de traces']])
  const tir = b.lignes('controle_tirages').filter(x => x.menage_id === M(1))
  assert.deepStrictEqual(tir.map(x => x.rubrique).sort(),
    ['acces', 'deroule', 'equipements', 'mise_en_place', R(B_VITRES), R(B_FOUR)].sort(), 'UN tirage par bloc, ajoutés compris')
  // Valider : le contrôle des blocs ajoutés est rendu comme celui des autres.
  const reponses = c.blocs.flatMap(x => x.lignes.map(l => ({ ligne_id: l.id, reponse: 'fait' })))
  const v = await controle.validerControle(b.client, { userId: U, menage: menage(1), reponses, providerId: 'p-ana' })
  assert.ok(v.ok)
  assert.deepStrictEqual(v.rubriques.sort(), ['acces', R(B_FOUR), R(B_VITRES)].sort())
})

test('UN BLOC AJOUTÉ APRÈS LE TIRAGE D’UN MÉNAGE n’est pas tiré pour lui (une fois par ménage, C3) — il l’est au ménage suivant', async () => {
  const b = base({ menage_fiche_blocs: [] })
  const t1 = await controle.tirerControles(b.client, { userId: U, menages: [menage(1)], aujourdhui: AUJ })
  assert.deepStrictEqual(Object.keys(t1.tirages.get(M(1))).sort(), ['acces', 'deroule', 'equipements', 'mise_en_place'])
  const nb = await fiche.ajouterBloc(b.client, { userId: U, propertyId: BIEN, titre: 'Vitres' })
  await controle.ecrireFrequence(b.client, { userId: U, propertyId: BIEN, rubrique: nb.bloc.id, frequence: 'chaque' })
  await controle.ajouterPoint(b.client, { userId: U, propertyId: BIEN, rubrique: nb.bloc.id, libelle: 'Pas de traces', forme: 'case' })
  const t2 = await controle.tirerControles(b.client, { userId: U, menages: [menage(1), menage(2)], aujourdhui: AUJ })
  assert.ok(!(nb.bloc.id in t2.tirages.get(M(1))))
  assert.deepStrictEqual(t2.tirages.get(M(2))[nb.bloc.id], { demande: true, valide_le: null })
  assert.deepStrictEqual(controle.blocsEnAttente(t2.tirages.get(M(2))), [nb.bloc.id])
})

test('L’HISTORIQUE GARDE LE NOM : la fiche du ménage montre le contrôle rendu d’un bloc ajouté SUPPRIMÉ depuis, sous son titre, après les blocs fixes', async () => {
  const b = base({
    controle_tirages: [
      { menage_id: M(1), rubrique: R(B_SUPPR), user_id: U, property_id: BIEN, jour: '2026-12-20', demande: true, frequence: 'chaque', valide_le: '2026-12-20T12:00:00Z' },
      { menage_id: M(1), rubrique: 'deroule', user_id: U, property_id: BIEN, jour: '2026-12-20', demande: true, frequence: 'chaque', valide_le: '2026-12-20T12:00:00Z' }
    ],
    controle_reponses: [
      { id: crypto.randomUUID(), menage_id: M(1), user_id: U, property_id: BIEN, rubrique: R(B_SUPPR), ligne_id: null, libelle: 'Balcon balayé', forme: 'case', reponse: 'pas_fait', pourquoi: 'Pluie', chemin: null, repondu_le: '2026-12-20T12:00:00Z' },
      { id: crypto.randomUUID(), menage_id: M(1), user_id: U, property_id: BIEN, rubrique: 'deroule', ligne_id: null, libelle: 'Lit fait', forme: 'case', reponse: 'fait', chemin: null, repondu_le: '2026-12-20T12:00:00Z' }
    ]
  })
  const r = await controle.lireReponses(b.client, { userId: U, menageId: M(1) })
  assert.ok(r.ok)
  assert.deepStrictEqual(r.blocs.map(x => [x.rubrique, x.titre]), [['deroule', null], [R(B_SUPPR), 'Balcon']])
  assert.deepStrictEqual(r.blocs[1].lignes.map(l => [l.libelle, l.reponse, l.pourquoi]), [['Balcon balayé', 'pas_fait', 'Pluie']])
})

test('C9 · RENOMMER UN BLOC NE RÉÉTIQUETTE PAS L’HISTORIQUE : le titre est COPIÉ au rendu ; un contrôle pas encore rendu suit le titre courant (décision de Thierry du 28 décembre 2026)', async () => {
  const L = crypto.randomUUID()
  const b = base({
    controle_reglages: [{ user_id: U, property_id: BIEN, rubrique: R(B_VITRES), frequence: 'chaque' }],
    controle_lignes: [{ id: L, user_id: U, property_id: BIEN, rubrique: R(B_VITRES), source: 'point', libelle: 'Pas de traces', forme: 'case', ordre: 1, cree_le: '2026-12-20T10:00:00Z' }]
  })
  await controle.controleDuMenage(b.client, { userId: U, menage: menage(1), aujourdhui: AUJ })
  await controle.controleDuMenage(b.client, { userId: U, menage: menage(2), aujourdhui: AUJ })
  const v = await controle.validerControle(b.client, { userId: U, menage: menage(1), reponses: [{ ligne_id: L, reponse: 'fait' }], providerId: 'p' })
  assert.ok(v.ok)
  assert.strictEqual(b.lignes('controle_tirages').find(t => t.menage_id === M(1) && t.rubrique === R(B_VITRES)).titre, 'Vitres')
  assert.ok(!b.lignes('controle_tirages').some(t => RUB_FIXES.includes(t.rubrique) && t.titre), 'un bloc fixe ne copie rien : son titre est traduit')
  await fiche.renommerBloc(b.client, { userId: U, propertyId: BIEN, rubrique: R(B_VITRES), titre: 'Vitres et miroirs' })
  const rendu = await controle.lireReponses(b.client, { userId: U, menageId: M(1) })
  assert.deepStrictEqual(rendu.blocs.map(x => x.titre), ['Vitres'], 'le contrôle rendu garde le titre d’alors')
  const pasRendu = await controle.lireReponses(b.client, { userId: U, menageId: M(2) })
  assert.deepStrictEqual(pasRendu.blocs.map(x => x.titre), ['Vitres et miroirs'], 'pas encore rendu : le titre courant')
})

test('PANNES : une lecture des blocs en panne rend une PANNE (fiche, contrôle, tirage) — jamais une fiche à quatre blocs qui ferait croire les autres disparus', async () => {
  for (const lecture of [
    (b) => fiche.lireFiche(b.client, { userId: U, propertyId: BIEN }),
    (b) => controle.lireControle(b.client, { userId: U, propertyId: BIEN }),
    (b) => controle.tirerControles(b.client, { userId: U, menages: [menage(1)], aujourdhui: AUJ })
  ]) {
    const b = base()
    b.panne('menage_fiche_blocs:select')
    assert.deepStrictEqual(await lecture(b), { panne: true })
  }
  const b = base()
  b.panne('menage_fiche_blocs:select')
  assert.deepStrictEqual(await fiche.ecrireTexte(b.client, { userId: U, propertyId: BIEN, rubrique: R(B_VITRES), texte: 'x' }), { panne: true })
  assert.ok((await fiche.ecrireTexte(b.client, { userId: U, propertyId: BIEN, rubrique: 'acces', texte: 'x' })).ok, 'un bloc fixe ne relit rien')
})

// ─── Les correctifs de la review 1 ──────────────────────────────────────────
// Un bloc SUPPRIMÉ dont des lignes ont survécu (effacement en échec, ou course
// avec la suppression), et un tirage encore en attente sur lui.
const L_RESTE = 'c1c1c1c1-c1c1-4c1c-8c1c-c1c1c1c1c1c1'
const E_RESTE = 'c2c2c2c2-c2c2-4c2c-8c2c-c2c2c2c2c2c2'
const L_DEROULE = 'c3c3c3c3-c3c3-4c3c-8c3c-c3c3c3c3c3c3'
function baseAvecReste () {
  const b = base({
    menage_fiche_etapes: [{ id: E_RESTE, user_id: U, property_id: BIEN, rubrique: R(B_SUPPR), texte: 'Balcon', chemin: 'balcon.jpg', ordre: 1, cree_le: '2026-12-20T10:00:00Z' }],
    controle_lignes: [
      { id: L_RESTE, user_id: U, property_id: BIEN, rubrique: R(B_SUPPR), source: 'point', libelle: 'Balcon balayé', forme: 'photo', modele_chemin: null, ordre: 1, cree_le: '2026-12-20T10:00:00Z' },
      { id: L_DEROULE, user_id: U, property_id: BIEN, rubrique: 'deroule', source: 'point', libelle: 'Lit fait', forme: 'case', modele_chemin: null, ordre: 1, cree_le: '2026-12-20T10:00:00Z' }],
    controle_tirages: [
      { menage_id: M(1), rubrique: R(B_SUPPR), user_id: U, property_id: BIEN, jour: AUJ, demande: true, frequence: 'chaque', valide_le: null },
      { menage_id: M(1), rubrique: 'deroule', user_id: U, property_id: BIEN, jour: AUJ, demande: true, frequence: 'chaque', valide_le: null },
      ...['acces', 'equipements', 'mise_en_place', R(B_VITRES), R(B_FOUR)].map(r => ({ menage_id: M(1), rubrique: r, user_id: U, property_id: BIEN, jour: AUJ, demande: false, frequence: 'jamais', valide_le: null }))]
  })
  b.fichiers('menage-fiches').set('balcon.jpg', JPEG)
  return b
}

test('REVIEW 1 · C1 · UN BLOC SUPPRIMÉ N’EST PLUS EXIGÉ : ni servi à la prestataire, ni demandé à la validation, ni photographiable — et son tirage se valide avec les autres (pas de « attendu » à jamais)', async () => {
  const b = baseAvecReste()
  const c = await controle.controleDuMenage(b.client, { userId: U, menage: menage(1), aujourdhui: AUJ })
  assert.ok(c.ok)
  assert.deepStrictEqual(c.blocs.map(x => x.rubrique), ['deroule'])
  assert.deepStrictEqual(c.vides, [R(B_SUPPR)], 'l’appelant le validera vide')
  assert.deepStrictEqual(await controle.photoReponse(b.client, { userId: U, menage: menage(1), ligneId: L_RESTE, octets: JPEG, providerId: 'p' }), { refus: 'non_demande' })
  assert.strictEqual(b.fichiers('menage-controles').size, 0)
  const v = await controle.validerControle(b.client, { userId: U, menage: menage(1), reponses: [{ ligne_id: L_DEROULE, reponse: 'fait' }], providerId: 'p' })
  assert.ok(v.ok, JSON.stringify(v))
  assert.deepStrictEqual(v.rubriques.sort(), ['deroule', R(B_SUPPR)].sort())
  const e = await controle.etatsControles(b.client, { userId: U, menageIds: [M(1)] })
  assert.deepStrictEqual(e.etats.get(M(1)), { etat: 'fait', pasFait: 0 })
})

test('REVIEW 1 · C2 · UNE ÉTAPE OU UN POINT RESTÉS D’UN BLOC SUPPRIMÉ ne se modifient plus (texte, photo, rang) et ne reçoivent aucun fichier ; la suppression, elle, nettoie toujours', async () => {
  const b = baseAvecReste()
  const base3 = { userId: U, propertyId: BIEN, par: U }
  const introuvable = { refus: 'introuvable' }
  assert.deepStrictEqual(await fiche.modifierEtape(b.client, { ...base3, etapeId: E_RESTE, texte: 'x' }), introuvable)
  assert.deepStrictEqual(await fiche.photoEtape(b.client, { ...base3, etapeId: E_RESTE, octets: JPEG }), introuvable)
  assert.deepStrictEqual(await fiche.retirerPhotoEtape(b.client, { ...base3, etapeId: E_RESTE }), introuvable)
  assert.deepStrictEqual(await fiche.deplacerEtape(b.client, { ...base3, etapeId: E_RESTE, sens: 'bas' }), introuvable)
  assert.deepStrictEqual(await controle.modifierPoint(b.client, { ...base3, pointId: L_RESTE, libelle: 'x', forme: 'case' }), introuvable)
  assert.deepStrictEqual(await controle.photoPoint(b.client, { ...base3, pointId: L_RESTE, octets: JPEG }), introuvable)
  assert.deepStrictEqual(await controle.deplacerPoint(b.client, { ...base3, pointId: L_RESTE, sens: 'bas' }), introuvable)
  assert.deepStrictEqual([...b.fichiers('menage-fiches').keys()], ['balcon.jpg'], 'aucun fichier déposé, l’ancien intact')
  assert.strictEqual(b.fichiers('menage-controles').size, 0)
  assert.strictEqual(b.lignes('menage_fiche_etapes')[0].texte, 'Balcon')
  assert.ok((await fiche.supprimerEtape(b.client, { ...base3, etapeId: E_RESTE })).ok)
  assert.ok((await controle.supprimerPoint(b.client, { ...base3, pointId: L_RESTE })).ok)
  assert.strictEqual(b.fichiers('menage-fiches').size, 0, 'la suppression emporte la photo restée')
})

test('REVIEW 1 · C4 · LES MARQUES DU PLANNING TIENNENT AU-DELÀ DE 1000 TIRAGES : 150 ménages à 12 blocs (1800 lignes), chacun garde son état', async () => {
  const rubs = ['acces', 'deroule', 'equipements', 'mise_en_place', ...Array.from({ length: 8 }, (_, k) => `bloc-0000000${k}-0000-4000-8000-000000000000`)]
  const ids = Array.from({ length: 150 }, (_, k) => `00000000-0000-4000-8000-${String(k).padStart(12, '0')}`)
  const tirages = ids.flatMap(id => rubs.map(r => ({ menage_id: id, rubrique: r, user_id: U, property_id: BIEN, jour: AUJ, demande: true, frequence: 'chaque', valide_le: r === 'acces' ? null : '2026-12-28T10:00:00Z' })))
  const b = base({ controle_tirages: tirages })
  const e = await controle.etatsControles(b.client, { userId: U, menageIds: ids })
  assert.ok(e.ok)
  assert.strictEqual(e.etats.size, 150, 'aucun ménage perdu à la coupe des 1000 lignes')
  assert.ok([...e.etats.values()].every(x => x.etat === 'attendu'), 'le bloc Accès, encore attendu, est vu partout')
  const t = await controle.tirerControles(b.client, { userId: U, menages: ids.map(id => ({ id, property_id: BIEN, departure_date: AUJ })), aujourdhui: AUJ })
  assert.ok(t.ok)
  assert.ok(ids.every(id => Object.keys(t.tirages.get(id)).length === 12), 'la relecture des tirages ne tronque rien non plus')
  assert.strictEqual(b.lignes('controle_tirages').length, 1800, 'et rien n’est retiré une seconde fois')
})

test('REVIEW 1 · C6 · DES CENTAINES DE BLOCS SUPPRIMÉS sur un logement ne font tomber ni le contrôle de la prestataire, ni l’historique de l’hôte : la lecture des titres est bornée aux blocs en jeu', async () => {
  const supprimes = Array.from({ length: 600 }, (_, k) => bloc(`d0000000-0000-4000-8000-${String(k).padStart(12, '0')}`, 'Ancien ' + k, 10 + k, { supprime_le: '2026-12-01T10:00:00Z' }))
  const b = base({
    menage_fiche_blocs: [...BLOCS(), ...supprimes],
    controle_reglages: [{ user_id: U, property_id: BIEN, rubrique: R(B_VITRES), frequence: 'chaque' }],
    controle_lignes: [{ id: crypto.randomUUID(), user_id: U, property_id: BIEN, rubrique: R(B_VITRES), source: 'point', libelle: 'Pas de traces', forme: 'case', ordre: 1, cree_le: '2026-12-20T10:00:00Z' }]
  })
  const c = await controle.controleDuMenage(b.client, { userId: U, menage: menage(1), aujourdhui: AUJ })
  assert.ok(c.ok, JSON.stringify(c))
  assert.deepStrictEqual(c.blocs.map(x => x.titre), ['Vitres'])
  const lecture = b.requetes.filter(r => r.table === 'menage_fiche_blocs' && r.filtres.some(f => f[0] === 'in' && f[1] === 'id'))
  assert.ok(lecture.length >= 1, 'les titres se lisent par identifiants')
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
const LOT3 = () => lire('migrations', '2026-12-28-menage-fiche-blocs.sql')
const CTRL = () => lire('migrations', '2026-12-28-controle-menage-fiche-blocs.sql')
async function pg () {
  const { PGlite } = await import('@electric-sql/pglite')
  const db = new PGlite()
  await db.exec(SOCLE)
  await db.query('insert into auth.users values ($1), ($2)', [U, AUTRE])
  return db
}
let db
test.before(async () => { db = await pg() })

test('MIGRATION · lignes de moins de 60 caractères (collage manuel), pour la migration et son contrôle', () => {
  for (const f of ['2026-12-28-menage-fiche-blocs.sql', '2026-12-28-controle-menage-fiche-blocs.sql']) {
    const longues = lire('migrations', f).split('\n').filter(l => l.length >= 60)
    assert.deepStrictEqual(longues, [], f)
  }
})

test('MIGRATION · le contrôle ÉCHOUE avant elle (table absente, contraintes anciennes, titre absent), puis rend 7 « ok » ; elle se rejoue', async () => {
  await db.exec(LOT1())
  await db.exec(LOT2())
  const avant = (await db.query(CTRL())).rows
  assert.strictEqual(avant.length, 7)
  assert.strictEqual(avant.find(l => l.point === 'titre copie au rendu').etat, 'COLONNE ABSENTE')
  assert.strictEqual(avant.find(l => l.point === 'table menage_fiche_blocs').etat, 'ABSENTE')
  assert.strictEqual(avant.find(l => l.point === 'six contraintes de bloc elargies').etat, 'CONTRAINTE ANCIENNE')
  await db.exec(LOT3())
  await db.exec(LOT3())
  assert.deepStrictEqual((await db.query(CTRL())).rows.map(l => l.etat), Array(7).fill('ok'))
  // Le titre copié : 1 à 60 caractères, ou rien (bloc fixe).
  const m = crypto.randomUUID()
  await db.query('insert into public.menages values ($1)', [m])
  const tirage = (rub, titre) => db.query(`insert into controle_tirages (menage_id, rubrique, user_id, property_id, jour, demande, frequence, titre) values ($1, $2, $3, $4, '2026-12-28', true, 'chaque', $5)`, [m, rub, U, BIEN, titre])
  await tirage('acces', null)
  await tirage('bloc-' + crypto.randomUUID(), 'x'.repeat(60))
  await assert.rejects(tirage('deroule', ''), /titre_check/)
  await assert.rejects(tirage('equipements', 'x'.repeat(61)), /titre_check/)
})

test('MIGRATION · CONTRE-ÉPREUVE : sans ses `revoke`, le contrôle dit « DROIT CLIENT » ; sans RLS, « RLS COUPEE »', async () => {
  const a = await pg()
  await a.exec(LOT1()); await a.exec(LOT2())
  await a.exec(LOT3().replace(/revoke all on public\.menage_fiche_blocs\s+from anon, authenticated;/, ''))
  assert.strictEqual((await a.query(CTRL())).rows.find(l => l.point === 'aucun droit client').etat, 'DROIT CLIENT')
  await a.exec('alter table public.menage_fiche_blocs disable row level security')
  assert.strictEqual((await a.query(CTRL())).rows.find(l => l.point === 'RLS sur menage_fiche_blocs').etat, 'RLS COUPEE')
})

test('MIGRATION · LES SIX TABLES acceptent `bloc-<uuid>` et refusent tout autre identifiant ; les quatre blocs fixes passent toujours', async () => {
  const db = await pg()
  await db.exec(LOT1()); await db.exec(LOT2()); await db.exec(LOT3())
  const id = 'bloc-' + crypto.randomUUID()
  const m = crypto.randomUUID()
  await db.query('insert into public.menages values ($1)', [m])
  const essais = (rub) => [
    () => db.query(`insert into menage_fiches (user_id, property_id, rubrique, texte) values ($1, $2, $3, 'x')`, [U, BIEN, rub]),
    () => db.query(`insert into menage_fiche_etapes (user_id, property_id, rubrique, texte, ordre) values ($1, $2, $3, 'x', 1)`, [U, BIEN, rub]),
    () => db.query(`insert into controle_reglages (user_id, property_id, rubrique, frequence) values ($1, $2, $3, 'chaque')`, [U, BIEN, rub]),
    () => db.query(`insert into controle_lignes (user_id, property_id, rubrique, source, libelle, forme) values ($1, $2, $3, 'point', 'x', 'case')`, [U, BIEN, rub]),
    () => db.query(`insert into controle_tirages (menage_id, rubrique, user_id, property_id, jour, demande, frequence) values ($1, $2, $3, $4, '2026-12-28', true, 'chaque')`, [m, rub, U, BIEN]),
    () => db.query(`insert into controle_reponses (menage_id, user_id, property_id, rubrique, libelle, forme, reponse) values ($1, $2, $3, $4, 'x', 'case', 'fait')`, [m, U, BIEN, rub])
  ]
  for (const essai of essais(id)) await essai()
  for (const faux of ['bloc-pas-un-uuid', 'cuisine', 'BLOC-' + crypto.randomUUID(), id + 'x']) {
    for (const [k, essai] of essais(faux).entries()) await assert.rejects(essai(), /rubrique_check/, `${faux} table ${k}`)
  }
  await db.query(`insert into controle_reglages (user_id, property_id, rubrique, frequence) values ($1, $2, 'mise_en_place', 'chaque')`, [U, BIEN])
})

test('MIGRATION · HUIT BLOCS ACTIFS au plus par logement, tenus en base ; un bloc supprimé ne compte pas ; titre de 1 à 60 caractères', async () => {
  const db = await pg()
  await db.exec(LOT1()); await db.exec(LOT2()); await db.exec(LOT3())
  const ajouter = (titre = 'Bloc', bien = BIEN2) => db.query(`insert into menage_fiche_blocs (user_id, property_id, titre) values ($1, $2, $3) returning id`, [U, bien, titre])
  const ids = []
  for (let i = 0; i < 8; i++) ids.push((await ajouter('Bloc ' + i)).rows[0].id)
  await assert.rejects(ajouter('Neuvième'), /menage_fiche_blocs_max/)
  await db.query('update menage_fiche_blocs set supprime_le = now() where id = $1', [ids[0]])
  await ajouter('Remplaçant')
  await assert.rejects(ajouter('Neuvième encore'), /menage_fiche_blocs_max/)
  await ajouter('Autre logement', '999999')
  await assert.rejects(ajouter('', '777777'), /titre_check/)
  await assert.rejects(ajouter('x'.repeat(61), '888888'), /titre_check/)
  await ajouter('x'.repeat(60), '888888')
})

test('MIGRATION · supprimer le compte emporte ses blocs (cascade)', async () => {
  const a = await pg()
  await a.exec(LOT1()); await a.exec(LOT2()); await a.exec(LOT3())
  await a.query(`insert into menage_fiche_blocs (user_id, property_id, titre) values ($1, $2, 'Vitres')`, [AUTRE, BIEN])
  await a.query('delete from auth.users where id = $1', [AUTRE])
  assert.strictEqual((await a.query('select count(*)::int n from menage_fiche_blocs')).rows[0].n, 0)
})

// ─── 3. L'endpoint de l'hôte ────────────────────────────────────────────────
// Le montage des lots 1 et 2 : la garde lit le profil, les droits et le
// logement ; le reste répond ce que le test dicte.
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
function reponse () {
  const r = { code: 200, body: null }
  r.status = c => { r.code = c; return r }
  r.json = b => { r.body = b; return r }
  r.setHeader = () => {}
  r.end = () => r
  return r
}
const getH = (q, entetes = {}) => ({ method: 'GET', query: q, headers: { authorization: 'Bearer jeton', ...entetes } })
const postH = (body, entetes = {}) => ({ method: 'POST', query: {}, body, headers: { authorization: 'Bearer jeton', ...entetes } })
const GESTES_BLOC = [
  { action: 'fiche_bloc_ajouter', titre: 'Vitres' },
  { action: 'fiche_bloc_renommer', rubrique: R(B_VITRES), titre: 'Vitres et miroirs' },
  { action: 'fiche_bloc_deplacer', rubrique: R(B_VITRES), sens: 'bas' },
  { action: 'fiche_bloc_supprimer', rubrique: R(B_VITRES) }
]

test('HÔTE · un membre `menages: read` ne touche à AUCUN bloc : 403 sur les quatre gestes, aucune écriture', async () => {
  const { handler, requetes } = hote({ user: MEMBRE, profil: PROFIL_MEMBRE, permissions: { menages: 'read', property_scope: 'all' } })
  for (const corps of GESTES_BLOC) {
    const res = reponse()
    await handler(postH({ ...corps, property_id: BIEN }, { 'x-compte': U }), res)
    assert.strictEqual(res.code, 403, corps.action)
  }
  assert.ok(!requetes.some(r => r.op !== 'select'))
})

test('HÔTE · un logement hors du compte : 404 avant tout geste sur un bloc', async () => {
  const { handler, requetes } = hote()
  for (const corps of GESTES_BLOC) {
    const res = reponse()
    await handler(postH({ ...corps, property_id: '000000' }), res)
    assert.strictEqual(res.code, 404, corps.action)
  }
  assert.ok(!requetes.some(r => r.table === 'menage_fiche_blocs'))
})

test('HÔTE · AJOUTER écrit sur le compte du titulaire, au nom de la session ; un titre vide est un 400 parlant ; le 9e un 409', async () => {
  let h = hote({ user: MEMBRE, profil: PROFIL_MEMBRE, permissions: { menages: 'write', property_scope: 'all' } })
  let res = reponse()
  await h.handler(postH({ action: 'fiche_bloc_ajouter', property_id: BIEN, titre: 'Vitres' }, { 'x-compte': U }), res)
  assert.strictEqual(res.code, 200)
  assert.match(res.body.bloc.id, /^bloc-/)
  const ins = h.requetes.find(r => r.table === 'menage_fiche_blocs' && r.op === 'insert')
  assert.deepStrictEqual([ins.charge.user_id, ins.charge.property_id, ins.charge.maj_par, ins.charge.titre], [U, BIEN, MEMBRE, 'Vitres'])
  h = hote()
  res = reponse()
  await h.handler(postH({ action: 'fiche_bloc_ajouter', property_id: BIEN, titre: '  ' }), res)
  assert.deepStrictEqual([res.code, res.body.code], [400, 'titre_vide'])
  h = hote({ repondre: (r) => r.table === 'menage_fiche_blocs' && r.op === 'select' ? { data: Array.from({ length: 8 }, (_, k) => ({ ordre: k + 1 })) } : null })
  res = reponse()
  await h.handler(postH({ action: 'fiche_bloc_ajouter', property_id: BIEN, titre: 'Neuvième' }), res)
  assert.deepStrictEqual([res.code, res.body.code], [409, 'trop_de_blocs'])
})

test('HÔTE · SUPPRIMER marque le bloc PUIS oublie son contrôle (réglage et lignes du bloc, sur ce compte et ce logement) ; un bloc introuvable est un 404 sans rien effacer', async () => {
  let h = hote({ repondre: (r) => r.table === 'menage_fiche_blocs' && r.op === 'update' ? { data: [{ id: B_VITRES }] } : null })
  let res = reponse()
  await h.handler(postH({ action: 'fiche_bloc_supprimer', property_id: BIEN, rubrique: R(B_VITRES) }), res)
  assert.deepStrictEqual([res.code, res.body], [200, { ok: true }])
  const ordre = h.requetes.filter(r => r.op !== 'select').map(r => `${r.table}:${r.op}`)
  assert.strictEqual(ordre[0], 'menage_fiche_blocs:update', 'le bloc est marqué EN PREMIER')
  for (const t of ['menage_fiches', 'menage_fiche_etapes', 'controle_reglages', 'controle_lignes']) {
    const d = h.requetes.find(r => r.table === t && r.op === 'delete')
    assert.ok(d, t)
    assert.deepStrictEqual([filtre(d, 'user_id'), filtre(d, 'property_id'), filtre(d, 'rubrique')], [U, BIEN, R(B_VITRES)], t)
  }
  assert.ok(!h.requetes.some(r => r.table === 'controle_tirages' || r.table === 'controle_reponses'), 'l’historique n’est pas touché')
  h = hote()
  res = reponse()
  await h.handler(postH({ action: 'fiche_bloc_supprimer', property_id: BIEN, rubrique: R(B_VITRES) }), res)
  assert.deepStrictEqual([res.code, res.body.code], [404, 'bloc_introuvable'])
  assert.ok(!h.requetes.some(r => r.op === 'delete'))
})

test('HÔTE · REVIEW 1 · C5 · écrire dans un bloc SUPPRIMÉ dans un autre onglet : 404 `bloc_introuvable` (« rouvrez la fiche »), pour la fiche comme pour le contrôle — jamais un 400 « Rubrique inconnue »', async () => {
  const h = hote({ repondre: (r) => r.table === 'menage_fiche_blocs' ? { data: null } : null })
  for (const corps of [
    { action: 'fiche_texte', rubrique: R(B_VITRES), texte: 'x' },
    { action: 'fiche_etape_ajouter', rubrique: R(B_VITRES), texte: 'x' },
    { action: 'controle_frequence', rubrique: R(B_VITRES), frequence: 'chaque' },
    { action: 'controle_point_ajouter', rubrique: R(B_VITRES), libelle: 'x', forme: 'case' }]) {
    const res = reponse()
    await h.handler(postH({ ...corps, property_id: BIEN }), res)
    assert.deepStrictEqual([res.code, res.body.code], [404, 'bloc_introuvable'], corps.action)
    assert.match(res.body.error, /supprimé/)
  }
  assert.ok(!h.requetes.some(r => r.op !== 'select'))
})

test('HÔTE · la fiche porte ses blocs ajoutés (`blocs`), et leurs réglages de contrôle', async () => {
  const h = hote({ repondre: (r) => r.table === 'menage_fiche_blocs' ? { data: [{ id: B_VITRES, titre: 'Vitres', ordre: 1, cree_le: '2026-12-21', supprime_le: null }] } : null })
  const res = reponse()
  await h.handler(getH({ action: 'fiche', bien: BIEN }), res)
  assert.strictEqual(res.code, 200)
  assert.deepStrictEqual(res.body.blocs, [{ id: R(B_VITRES), titre: 'Vitres' }])
  assert.ok(R(B_VITRES) in res.body.rubriques)
  assert.ok(R(B_VITRES) in res.body.controle)
})
