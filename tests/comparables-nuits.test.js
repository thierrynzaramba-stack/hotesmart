// Sous-lot 4c de l'ecran Evenements : le resume des comparables, NUIT PAR NUIT.
// Spec : docs/specs/spec-yf-ecran-evenements.md §20.
//
// ⚠ DATES FIGEES, PARCE QUE LE MODULE INJECTE LE TEMPS : le calcul est pur, la
// relecture du cache recoit `maintenant`, le releve recoit `now`. Regle du
// depot — dates relatives si le test lit l'horloge, figees s'il l'injecte.
const test = require('node:test')
const assert = require('node:assert')
const fs = require('fs')
const path = require('path')

const {
  resumerLesNuits, ecrireLesNuits, calendriersDuCache, lireLesNuits, PRIX_MIN, MOTIF_PEU_DE_PRIX
} = require('../lib/marche/comparables-nuits')
const { cleCanonique } = require('../lib/airroi/client')
const { releverSiDu } = require('../lib/marche/comparables-releves')

const RACINE = path.join(__dirname, '..')
const lire = (f) => fs.readFileSync(path.join(RACINE, f), 'utf8')
const jour = (date, available, rate) => ({ date, available, rate, min_nights: 2 })
const cal = (listingId, jours, releveLe = '2026-12-05') => ({ listingId, jours, releveLe })
const nuitDe = (r, d) => r.nuits.find(n => n.nuit === d)

// ─── Le calcul ─────────────────────────────────────────────────────────────

test('LE TEST QUI COMPTE : mediane, min et max des prix affiches, en centimes', () => {
  const r = resumerLesNuits({
    calendriers: [
      cal('1', [jour('2026-12-20', true, 100)]),
      cal('2', [jour('2026-12-20', false, 140)]),
      cal('3', [jour('2026-12-20', true, 120.5)])
    ]
  })
  const n = nuitDe(r, '2026-12-20')
  assert.strictEqual(n.mediane_cents, 12050)
  assert.strictEqual(n.min_cents, 10000)
  assert.strictEqual(n.max_cents, 14000)
  assert.strictEqual(n.motif, null)
})

test('une mediane sur un nombre PAIR de prix est la moyenne des deux du milieu, arrondie', () => {
  const r = resumerLesNuits({
    calendriers: ['1', '2', '3', '4'].map((id, i) => cal(id, [jour('2026-12-20', true, [100, 110, 121, 200][i])]))
  })
  // (110 + 121) / 2 = 115,50 € → 11550 centimes.
  assert.strictEqual(nuitDe(r, '2026-12-20').mediane_cents, 11550)
})

test('LE TEST QUI COMPTE : sous 3 prix, PAS de mediane, et le MOTIF le dit', () => {
  // Une mediane de deux annonces est l'une des deux : on ne l'affiche pas.
  assert.strictEqual(PRIX_MIN, 3)
  const r = resumerLesNuits({
    calendriers: [
      cal('1', [jour('2026-12-20', true, 100)]),
      cal('2', [jour('2026-12-20', true, 140)]),
      cal('3', [jour('2026-12-20', false, null)])
    ]
  })
  const n = nuitDe(r, '2026-12-20')
  assert.strictEqual(n.mediane_cents, null)
  assert.strictEqual(n.min_cents, null)
  assert.strictEqual(n.max_cents, null)
  assert.strictEqual(n.motif, MOTIF_PEU_DE_PRIX, 'un null sans motif devient un zero des qu on l additionne')
  // Mais la nuit reste MESUREE : le taux d'indisponibilite tient sans prix.
  assert.strictEqual(n.comparables_mesures, 3)
  assert.strictEqual(n.comparables_avec_prix, 2)
  assert.strictEqual(n.indisponibles, 1)
})

test('LE TEST QUI COMPTE : un prix nul, negatif, vide ou booleen n est pas un prix', () => {
  const r = resumerLesNuits({
    calendriers: [0, -50, '', true, '  ', 'abc'].map((p, i) => cal(String(i), [jour('2026-12-20', true, p)]))
  })
  const n = nuitDe(r, '2026-12-20')
  assert.strictEqual(n.comparables_avec_prix, 0)
  assert.strictEqual(n.mediane_cents, null)
})

test('LE TEST QUI COMPTE : seul `available === false` est indisponible — un champ ABSENT ne l est pas', () => {
  const r = resumerLesNuits({
    calendriers: [
      cal('1', [{ date: '2026-12-20', rate: 100 }]),
      cal('2', [jour('2026-12-20', null, 110)]),
      cal('3', [jour('2026-12-20', false, 120)])
    ]
  })
  assert.strictEqual(nuitDe(r, '2026-12-20').indisponibles, 1)
})

test('LE TEST QUI COMPTE : le passe de CHAQUE calendrier est ecarte, sur SA capture', () => {
  // AirROI rend des jours deja ecoules au moment ou il releve : une nuit
  // passee « indisponible » le serait toujours, et gonflerait le taux.
  const r = resumerLesNuits({
    calendriers: [
      cal('1', [jour('2026-12-03', false, 90), jour('2026-12-10', true, 100)], '2026-12-05'),
      cal('2', [jour('2026-12-08', false, 95), jour('2026-12-10', true, 110)], '2026-12-09')
    ]
  })
  assert.deepStrictEqual(r.nuits.map(n => n.nuit), ['2026-12-10'],
    `des nuits anterieures a leur capture sont restees : ${JSON.stringify(r.nuits.map(n => n.nuit))}`)
})

test('LE TEST QUI COMPTE : `releve_le` est la capture la PLUS ANCIENNE du lot', () => {
  // La page dira « releve le … » : un lot de captures d'ages differents ne
  // se rajeunit pas en prenant la plus fraiche.
  const r = resumerLesNuits({
    calendriers: [
      cal('1', [jour('2026-12-20', true, 100)], '2026-12-09'),
      cal('2', [jour('2026-12-20', true, 100)], '2026-12-02'),
      cal('3', [jour('2026-12-20', true, 100)], '2026-12-05')
    ]
  })
  assert.strictEqual(r.releveLe, '2026-12-02')
  assert.strictEqual(r.total, 3)
})

test('une annonce qui repete un jour compte UNE fois pour cette nuit', () => {
  const r = resumerLesNuits({
    calendriers: [cal('1', [jour('2026-12-20', false, 100), jour('2026-12-20', false, 100)])]
  })
  const n = nuitDe(r, '2026-12-20')
  assert.strictEqual(n.comparables_mesures, 1)
  assert.strictEqual(n.indisponibles, 1)
})

test('les invariants de la table tiennent sur un lot quelconque', () => {
  // Les memes contraintes que la migration : une ligne qui les viole serait
  // refusee par la base, et le lot entier avec elle.
  const jours = (i) => Array.from({ length: 40 }, (_, k) => {
    const d = new Date(Date.UTC(2026, 11, 5 + k)).toISOString().slice(0, 10)
    return jour(d, (k + i) % 3 === 0 ? false : (k % 5 === 0 ? undefined : true), (k + i) % 4 === 0 ? null : 80 + k + i)
  })
  const r = resumerLesNuits({ calendriers: [0, 1, 2, 3, 4].map(i => cal(String(i), jours(i))) })
  assert.ok(r.nuits.length > 0)
  for (const n of r.nuits) {
    assert.ok(n.comparables_mesures > 0 && n.comparables_mesures <= r.total, JSON.stringify(n))
    assert.ok(n.indisponibles <= n.comparables_mesures, JSON.stringify(n))
    assert.ok(n.comparables_avec_prix <= n.comparables_mesures, JSON.stringify(n))
    assert.ok(n.mediane_cents !== null || n.motif, `un null sans motif : ${JSON.stringify(n)}`)
    if (n.mediane_cents !== null) assert.ok(n.min_cents <= n.mediane_cents && n.mediane_cents <= n.max_cents, JSON.stringify(n))
  }
})

test('LE TEST QUI COMPTE : un jour qui n existe pas, ou un prix hors du type, ne fait pas refuser le lot', () => {
  // Postgres refuse `2027-02-30` et un integer > 2^31-1 : UNE ligne refusee
  // fait refuser l'upsert entier (review du 14 decembre, constat 7).
  const r = resumerLesNuits({
    calendriers: ['1', '2', '3'].map(id => cal(id, [
      jour('2027-02-29', true, 100), jour('2027-02-30', true, 100),
      jour('2027-03-01', true, id === '1' ? 1e12 : 100)
    ]))
  })
  assert.deepStrictEqual(r.nuits.map(n => n.nuit), ['2027-03-01'])
  assert.strictEqual(r.nuits[0].comparables_avec_prix, 2)
  for (const n of r.nuits) for (const k of ['mediane_cents', 'min_cents', 'max_cents']) {
    assert.ok(n[k] === null || n[k] <= 2147483647, `${k} hors du type integer : ${n[k]}`)
  }
})

test('LE TEST QUI COMPTE : des calendriers lisibles mais sans AUCUNE nuit a venir rendent `null`', () => {
  // Un lot vide ecrirait zero ligne et purgerait quand meme le releve en place.
  assert.strictEqual(resumerLesNuits({ calendriers: [cal('1', [jour('2026-12-01', false, 90)], '2026-12-05')] }), null)
})

test('aucun calendrier lisible : `null`, pas un resume vide qui ferait croire a un releve', () => {
  assert.strictEqual(resumerLesNuits({ calendriers: [] }), null)
  assert.strictEqual(resumerLesNuits({ calendriers: [cal('1', [])] }), null)
  assert.strictEqual(resumerLesNuits({ calendriers: [{ listingId: '1', jours: [jour('2026-12-20', true, 1)], releveLe: 'hier' }] }), null)
  assert.strictEqual(resumerLesNuits(), null)
})

// ─── L'ecriture ────────────────────────────────────────────────────────────

function baseNuits ({ erreurUpsert = null, erreurPurge = null, enPlace = [], erreurLecture = null } = {}) {
  const vu = { gestes: [] }
  const client = {
    from (table) {
      const q = {
        select () { vu.gestes.push({ geste: 'lecture', table, filtres: [] }); return q },
        order () { return q },
        limit () { return Promise.resolve({ data: erreurLecture ? null : enPlace, error: erreurLecture }) },
        upsert (lignes, opts) {
          vu.gestes.push({ geste: 'upsert', table, lignes, opts })
          return { select: () => Promise.resolve(erreurUpsert ? { data: null, error: erreurUpsert } : { data: lignes.map(l => ({ nuit: l.nuit })), error: null }) }
        },
        delete () { vu.gestes.push({ geste: 'delete', table, filtres: [] }); return q },
        eq (c, v) { vu.gestes[vu.gestes.length - 1].filtres.push(['eq', c, v]); return q },
        neq (c, v) { vu.gestes[vu.gestes.length - 1].filtres.push(['neq', c, v]); return q },
        then (r) { return Promise.resolve({ data: null, error: erreurPurge }).then(r) }
      }
      return q
    }
  }
  return { client, vu }
}

const RESUME = resumerLesNuits({
  calendriers: ['1', '2', '3'].map(id => cal(id, [jour('2026-12-20', true, 100), jour('2026-12-21', false, 120)]))
})

test('LE TEST QUI COMPTE : on ECRIT d abord, on PURGE ensuite — et la purge garde le releve ecrit', async () => {
  const { client, vu } = baseNuits()
  const r = await ecrireLesNuits(client, { propertyId: 'bien-A', resume: RESUME })
  assert.deepStrictEqual(vu.gestes.map(g => g.geste), ['lecture', 'upsert', 'delete'],
    'dans l autre ordre, une ecriture en echec laisserait le logement sans aucune ligne')
  const [, up, del] = vu.gestes
  assert.strictEqual(up.table, 'comparables_nuits')
  assert.strictEqual(up.opts.onConflict, 'property_id,nuit,releve_le')
  for (const l of up.lignes) {
    assert.strictEqual(l.property_id, 'bien-A')
    assert.strictEqual(l.releve_le, '2026-12-05')
    assert.strictEqual(l.comparables_total, 3)
  }
  assert.deepStrictEqual(del.filtres, [['eq', 'property_id', 'bien-A'], ['neq', 'releve_le', '2026-12-05']],
    'la purge doit viser CE logement et lui seul, et garder le releve qui vient d etre ecrit')
  assert.deepStrictEqual(r, { ecrites: 2, purge: 'faite' })
})

test('LE TEST QUI COMPTE : une ecriture refusee leve, et NE PURGE PAS', async () => {
  const { client, vu } = baseNuits({ erreurUpsert: { message: 'violates check constraint' } })
  await assert.rejects(ecrireLesNuits(client, { propertyId: 'bien-A', resume: RESUME }), /violates check/)
  assert.deepStrictEqual(vu.gestes.map(g => g.geste), ['lecture', 'upsert'], 'l ancien releve a ete efface sans que le nouveau soit en place')
})

test('LE TEST QUI COMPTE : un lot PLUS RECENT en place n est jamais remplace, meme force', async () => {
  // Le rattrapage relit un cache qui peut etre plus vieux que le dernier
  // releve du cron : il ne doit pas faire reculer « releve le ».
  for (const forcer of [false, true]) {
    const { client, vu } = baseNuits({ enPlace: [{ releve_le: '2026-12-09', comparables_total: 8 }] })
    const r = await ecrireLesNuits(client, { propertyId: 'bien-A', resume: RESUME, forcer })
    assert.deepStrictEqual(r, { ecrites: 0, purge: 'sans_objet', garde: 'plus_recent_en_place' })
    assert.deepStrictEqual(vu.gestes.map(g => g.geste), ['lecture'])
    assert.deepStrictEqual(vu.gestes[0].filtres, [['eq', 'property_id', 'bien-A']], 'la lecture du lot en place doit viser CE logement')
  }
})

test('LE TEST QUI COMPTE : le MEME lot n est pas reecrit a chaque passage — sauf `forcer`', async () => {
  // Review du 14 decembre, constat 9 : le releve peut repasser plusieurs fois
  // sur un logement servi par le cache ; sans ce garde, ~365 lignes et une
  // purge a chaque passage.
  const meme = [{ releve_le: '2026-12-05', comparables_total: 3 }]
  const a = baseNuits({ enPlace: meme })
  assert.deepStrictEqual(await ecrireLesNuits(a.client, { propertyId: 'bien-A', resume: RESUME }),
    { ecrites: 0, purge: 'sans_objet', garde: 'deja_a_jour' })
  assert.deepStrictEqual(a.vu.gestes.map(g => g.geste), ['lecture'])
  const b = baseNuits({ enPlace: meme })
  assert.deepStrictEqual(await ecrireLesNuits(b.client, { propertyId: 'bien-A', resume: RESUME, forcer: true }),
    { ecrites: 2, purge: 'faite' })
  // Meme capture mais un autre nombre de calendriers : c'est un autre lot.
  const c = baseNuits({ enPlace: [{ releve_le: '2026-12-05', comparables_total: 8 }] })
  assert.strictEqual((await ecrireLesNuits(c.client, { propertyId: 'bien-A', resume: RESUME })).ecrites, 2)
  // Un lot plus ANCIEN en place est remplace.
  const d = baseNuits({ enPlace: [{ releve_le: '2026-11-05', comparables_total: 3 }] })
  assert.strictEqual((await ecrireLesNuits(d.client, { propertyId: 'bien-A', resume: RESUME })).ecrites, 2)
})

test('une lecture du lot en place en echec leve, et n ecrit rien', async () => {
  const { client, vu } = baseNuits({ erreurLecture: { message: 'timeout' } })
  await assert.rejects(ecrireLesNuits(client, { propertyId: 'bien-A', resume: RESUME }), /lot en place : timeout/)
  assert.deepStrictEqual(vu.gestes.map(g => g.geste), ['lecture'])
})

test('une purge en echec se DIT, sans faire tomber l ecriture', async () => {
  const { client } = baseNuits({ erreurPurge: { message: 'timeout' } })
  const r = await ecrireLesNuits(client, { propertyId: 'bien-A', resume: RESUME })
  assert.deepStrictEqual(r, { ecrites: 2, purge: 'en_echec', erreur: 'timeout' })
})

test('un resume vide n ecrit rien et ne purge rien', async () => {
  const { client, vu } = baseNuits()
  assert.deepStrictEqual(await ecrireLesNuits(client, { propertyId: 'bien-A', resume: null }), { ecrites: 0, purge: 'sans_objet' })
  assert.strictEqual(vu.gestes.length, 0, 'une purge sans ecriture effacerait le dernier releve pour rien')
})

// ─── La relecture du cache ─────────────────────────────────────────────────

function baseCache (lignes, vu = {}) {
  return {
    from (table) {
      vu.table = table
      const q = {
        select () { return q },
        filter (c, op, v) { vu.filtre = [c, op, v]; return Promise.resolve({ data: lignes, error: null }) }
      }
      return q
    }
  }
}
const CLE = (id) => cleCanonique('GET /listings/live/calendar', { listing_id: id, currency: 'native' })

test('LE TEST QUI COMPTE : la cle du cache est CELLE du client, pas une recopie', async () => {
  // Une cle reconstruite a la main ne trouverait rien, en silence : le
  // rattrapage dirait « aucun calendrier en cache » sur un cache plein.
  assert.match(lire('lib/airroi/client.js'),
    /calendrierAnnonce:\s*\(listingId, ctx\)\s*=>\s*appeler\('GET \/listings\/live\/calendar', \{ listing_id: String\(listingId\), currency: 'native' \}/,
    'les parametres de calendrierAnnonce ont change : la cle du rattrapage doit suivre')
  const vu = {}
  const lignes = [{ cle: CLE('111'), reponse: JSON.stringify({ results: [jour('2026-12-20', true, 100)] }), recupere_le: '2026-12-05T10:00:00Z' }]
  const out = await calendriersDuCache(baseCache(lignes, vu), ['111'], { maintenant: new Date('2026-12-14T08:00:00Z'), fraicheurJours: 28 })
  assert.strictEqual(vu.table, 'airroi_cache')
  assert.deepStrictEqual(vu.filtre, ['cle', 'in', `("${CLE('111').replace(/"/g, '\\"')}")`])
  assert.deepStrictEqual(out.map(c => [c.listingId, c.releveLe, c.jours.length]), [['111', '2026-12-05', 1]])
})

test('LE TEST QUI COMPTE : la fraicheur est celle qu on donne — 28 jours ecartent une capture de 40', async () => {
  // Review du 14 decembre, constat 3 : a 90 jours (le cache), une capture de
  // 40 jours passait, et faisait reculer « releve le » d'autant.
  const lignes = [
    { cle: CLE('1'), reponse: '{"results":[]}', recupere_le: '2026-11-04T10:00:00Z' },
    { cle: CLE('2'), reponse: '{"results":[{"date":"2026-12-20","available":true,"rate":100}]}', recupere_le: '2026-12-01T10:00:00Z' }
  ]
  const out = await calendriersDuCache(baseCache(lignes), ['1', '2'], { maintenant: new Date('2026-12-14T08:00:00Z'), fraicheurJours: 28 })
  assert.deepStrictEqual(out.map(c => c.listingId), ['2'])
})

test('la fraicheur est OBLIGATOIRE : une valeur par defaut serait une recopie de plus', async () => {
  await assert.rejects(calendriersDuCache(baseCache([]), ['1'], {}), /fraicheurJours requis/)
  await assert.rejects(calendriersDuCache(baseCache([]), ['1']), /fraicheurJours requis/)
})

test('LE TEST QUI COMPTE : la capture se date A PARIS, comme dans le releve', async () => {
  // 23 h 30 UTC le 13 = 0 h 30 a Paris le 14 : dater en UTC vieillirait le
  // lot d'un jour, et une nuit du 14 passerait pour anterieure a la capture.
  const lignes = [{ cle: CLE('1'), reponse: '{"results":[]}', recupere_le: '2026-12-13T23:30:00Z' }]
  const out = await calendriersDuCache(baseCache(lignes), ['1'], { maintenant: new Date('2026-12-14T08:00:00Z'), fraicheurJours: 28 })
  assert.strictEqual(out[0].releveLe, '2026-12-14')
})

test('une reponse illisible est ignoree, pas une exception qui arrete le rattrapage', async () => {
  const lignes = [
    { cle: CLE('1'), reponse: '{pas du json', recupere_le: '2026-12-05T10:00:00Z' },
    { cle: CLE('2'), reponse: '{"pas":"de results"}', recupere_le: '2026-12-05T10:00:00Z' }
  ]
  assert.deepStrictEqual(await calendriersDuCache(baseCache(lignes), ['1', '2'], { maintenant: new Date('2026-12-14T08:00:00Z'), fraicheurJours: 28 }), [])
  assert.deepStrictEqual(await calendriersDuCache(baseCache([]), [], { fraicheurJours: 28 }), [])
})

// ─── Le branchement sur le releve mensuel ──────────────────────────────────

function baseReleve ({ nuitsLeve = false } = {}) {
  // ⚠ Le double rend `[]` a la lecture du lot en place : aucun lot, on ecrit.
  const vu = { ordre: [], nuits: [] }
  const client = {
    from (table) {
      const rep = () => {
        if (table === 'comparables_retenus') return { data: ['111', '222', '333'].map(l => ({ property_id: 'bien-A', listing_id: l, user_id: 'u1' })), error: null }
        if (table === 'airroi_appels') return { data: [{ cout_usd: 0 }], error: null }
        return { data: [], error: null }
      }
      const q = {
        select () { return q },
        eq () { return q },
        neq () { return q },
        in () { return q },
        gte () { return q },
        order () { return q },
        delete () { vu.ordre.push(`delete:${table}`); return q },
        limit () { return Promise.resolve(rep()) },
        upsert (lignes) {
          vu.ordre.push(`upsert:${table}`)
          if (table === 'comparables_nuits') {
            if (nuitsLeve) throw new Error('reseau coupe')
            vu.nuits.push(...lignes)
          }
          return { select: () => Promise.resolve({ data: lignes.map((_, i) => ({ id: i, nuit: lignes[i].nuit })), error: null }) }
        },
        then (r) { return Promise.resolve(rep()).then(r) }
      }
      return q
    }
  }
  return { client, vu }
}
const clientAirroi = () => ({
  estimer: async () => 0.6,
  marge: async () => 5,
  metriquesAnnonce: async () => ({ recupereLe: '2026-12-05T10:00:00Z', donnees: { results: [{ date: '2026-11', revenue: 3000 }] } }),
  calendrierAnnonce: async (id) => ({
    recupereLe: '2026-12-05T10:00:00Z',
    donnees: { results: [jour('2026-12-20', id !== '111', Number(id) / 2), jour('2026-12-21', true, 90)] }
  })
})

test('LE TEST QUI COMPTE : le releve ecrit le resume par nuit, APRES les releves mensuels, sans appel de plus', async () => {
  const appels = { cal: 0 }
  const c = clientAirroi()
  const cal0 = c.calendrierAnnonce
  c.calendrierAnnonce = async (id) => { appels.cal++; return cal0(id) }
  const { client, vu } = baseReleve()
  const resultats = { errors: [] }
  const r = await releverSiDu(resultats, {
    supabase: client, client: c, forcer: true,
    now: () => new Date('2026-12-14T03:00:00Z').getTime(),
    marqueur: { ecrire: async () => {} }
  })
  assert.strictEqual(appels.cal, 3, 'le resume a provoque des appels AirROI de plus')
  assert.ok(vu.ordre.indexOf('upsert:comparables_releves') < vu.ordre.indexOf('upsert:comparables_nuits'),
    `ordre : ${vu.ordre.join(', ')}`)
  const n20 = vu.nuits.find(n => n.nuit === '2026-12-20')
  assert.strictEqual(n20.property_id, 'bien-A')
  assert.strictEqual(n20.comparables_total, 3)
  assert.strictEqual(n20.indisponibles, 1)
  assert.strictEqual(n20.mediane_cents, 11100)
  assert.deepStrictEqual(r.nuits, { ecrites: 2, purge: 'faite' })
  assert.deepStrictEqual(resultats.errors, [])
})

test('LE TEST QUI COMPTE : un resume en echec se DIT, et ne retient ni les releves ni le marqueur', async () => {
  const { client, vu } = baseReleve({ nuitsLeve: true })
  const resultats = { errors: [] }
  let marque = null
  const r = await releverSiDu(resultats, {
    supabase: client, client: clientAirroi(), forcer: true,
    now: () => new Date('2026-12-14T03:00:00Z').getTime(),
    marqueur: { ecrire: async (iso, n) => { marque = n } }
  })
  assert.ok(vu.ordre.includes('upsert:comparables_releves'), 'les releves mensuels n ont pas ete ecrits')
  assert.ok(r.ecrites > 0, JSON.stringify(r))
  assert.ok(marque !== null, 'le marqueur n a pas ete pose : un echec du resume a bloque le releve')
  assert.ok(resultats.errors.some(e => /resume par nuit/.test(e.error)), `echec muet : ${JSON.stringify(resultats.errors)}`)
  assert.deepStrictEqual(r.nuits, { ecrites: 0, erreur: true })
})

test('LE TEST QUI COMPTE : un calendrier en echec PASSAGER garde le lot en place, et le dit', async () => {
  // Review du 14 decembre, constat 2 (mesure : 6 calendriers sur 8 en 503
  // ecrivaient un lot de 2 et purgeaient le lot complet, pour un mois).
  const c = clientAirroi()
  const cal0 = c.calendrierAnnonce
  c.calendrierAnnonce = async (id) => {
    if (id === '222') throw Object.assign(new Error('[airroi] GET /listings/live/calendar : HTTP 503'), { http: 503 })
    return cal0(id)
  }
  const { client, vu } = baseReleve()
  const resultats = { errors: [] }
  const r = await releverSiDu(resultats, {
    supabase: client, client: c, forcer: true,
    now: () => new Date('2026-12-14T03:00:00Z').getTime(),
    marqueur: { ecrire: async () => {} }
  })
  assert.ok(!vu.ordre.some(o => o.endsWith(':comparables_nuits')), `le lot en place a ete touche : ${vu.ordre.join(', ')}`)
  assert.deepStrictEqual(r.nuits, { ecrites: 0, garde: 'calendriers_en_echec', echecs: 1 })
  assert.ok(resultats.errors.some(e => /resume par nuit reporte : 1 calendrier/.test(e.error)), JSON.stringify(resultats.errors))
  assert.ok(vu.ordre.includes('upsert:comparables_releves'), 'le releve mensuel lui-meme ne doit pas etre retenu')
})

test('LE TEST QUI COMPTE : une annonce RETIREE (404) ne bloque pas le resume', async () => {
  // Sinon une annonce disparue bloquerait le logement pour toujours.
  const c = clientAirroi()
  const cal0 = c.calendrierAnnonce
  c.calendrierAnnonce = async (id) => {
    if (id === '222') throw Object.assign(new Error('[airroi] HTTP 404'), { http: 404 })
    return cal0(id)
  }
  const { client, vu } = baseReleve()
  const r = await releverSiDu({ errors: [] }, {
    supabase: client, client: c, forcer: true,
    now: () => new Date('2026-12-14T03:00:00Z').getTime(),
    marqueur: { ecrire: async () => {} }
  })
  assert.ok(vu.ordre.includes('upsert:comparables_nuits'), `ordre : ${vu.ordre.join(', ')}`)
  assert.strictEqual(vu.nuits[0].comparables_total, 2)
  assert.strictEqual(r.nuits.ecrites, 2)
})

// ─── La migration ──────────────────────────────────────────────────────────

const SQL = lire('migrations/2026-12-14-comparables-nuits.sql')
const sansCommentaires = SQL.split('\n').map(l => l.replace(/--.*$/, '')).join('\n').replace(/\s+/g, ' ')

test('LE TEST QUI COMPTE : la cle porte `releve_le`, et le writer s appuie dessus', () => {
  assert.match(sansCommentaires, /primary key \(property_id, nuit, releve_le\)/i)
  assert.match(lire('lib/marche/comparables-nuits.js'), /onConflict: 'property_id,nuit,releve_le'/)
})

test('LE TEST QUI COMPTE : RLS active, aucune policy, ni anon ni authenticated', () => {
  assert.match(sansCommentaires, /alter table public\.comparables_nuits enable row level security/i)
  assert.match(sansCommentaires, /revoke all on public\.comparables_nuits from anon, authenticated/i)
  assert.doesNotMatch(sansCommentaires, /create policy/i)
})

test('LE TEST QUI COMPTE : une mediane absente porte son motif, en base aussi', () => {
  assert.match(sansCommentaires, /check \( ?mediane_cents is not null or motif is not null ?\)/i)
  assert.match(sansCommentaires, /references public\.properties\(id\) on delete cascade/i)
})

test('les colonnes de la migration sont exactement celles que le writer ecrit', () => {
  const colonnes = [...sansCommentaires.matchAll(/(?:\(|, ) ?([a-z_]+) (uuid|date|integer|text|timestamptz)\b/gi)].map(m => m[1]).sort()
  const ecrites = Object.keys({ property_id: 1, releve_le: 1, comparables_total: 1, ...RESUME.nuits[0] }).concat('created_at').sort()
  assert.deepStrictEqual(colonnes, ecrites)
})

test('LE TEST QUI COMPTE : le controle nomme EXACTEMENT les colonnes que le writer ecrit', () => {
  // Review du 14 decembre, constat 1 : le controle comptait 11 colonnes pour
  // 12 reelles, donc rouge sur une migration juste.
  const ctl = lire('migrations/2026-12-14-controle-comparables-nuits.sql').replace(/--.*$/gm, '')
  const bloc = ctl.match(/column_name in \(([^)]*)\)/)
  assert.ok(bloc, 'le controle ne nomme plus les colonnes')
  const nommees = [...bloc[1].matchAll(/'([a-z_]+)'/g)].map(m => m[1]).sort()
  const ecrites = Object.keys({ property_id: 1, releve_le: 1, comparables_total: 1, ...RESUME.nuits[0] }).concat('created_at').sort()
  assert.deepStrictEqual(nommees, ecrites)
  assert.match(ctl, new RegExp(`count\\(\\*\\) = ${ecrites.length},`))
  // Les quatre droits, pas la seule lecture (constat 6).
  assert.strictEqual((ctl.match(/'select,insert,update,delete'/g) || []).length, 2)
})

test('les lignes de la migration et du controle tiennent sous 60 caracteres (collage manuel)', () => {
  for (const f of ['migrations/2026-12-14-comparables-nuits.sql', 'migrations/2026-12-14-controle-comparables-nuits.sql']) {
    const longues = lire(f).split('\n').filter(l => l.length >= 60)
    assert.deepStrictEqual(longues, [], `${f} : lignes trop longues`)
  }
})

// ─── Le script de rattrapage ───────────────────────────────────────────────

// ⚠ LE COMPORTEMENT, PAS LE TEXTE (review du 14 decembre, constat 8) : le
// script tourne pour de vrai dans un processus enfant, avec le reseau, le
// client AirROI et Supabase remplaces par le banc tests/outils/banc-resumer-nuits.js.
// ⚠ LE TEST NE CALCULE AUCUNE DATE : il donne des ECARTS en jours, et le banc
// les pose sur l'horloge de l'ENFANT — celle que le script lit. Le decalage des
// contre-epreuves ne traverse pas `spawnSync`.
const os = require('os')
const { spawnSync } = require('child_process')

function lancerScript (args, donnees) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'resumer-nuits-'))
  const env = path.join(dir, '.env')
  fs.writeFileSync(env, 'SUPABASE_URL=https://ortyofzzdsthlhqmzsnq.supabase.co\nSUPABASE_SERVICE_KEY=banc\n')
  fs.writeFileSync(path.join(dir, 'donnees.json'), JSON.stringify(donnees))
  const r = spawnSync(process.execPath, [
    '--require', path.join(RACINE, 'tests', 'outils', 'banc-resumer-nuits.js'),
    path.join(RACINE, 'scripts', 'resumer-comparables-nuits.js'), ...args
  ], {
    cwd: RACINE,
    env: { PATH: process.env.PATH, ENV_FILE: env, BANC_DONNEES: path.join(dir, 'donnees.json'), BANC_SORTIE: path.join(dir, 'sortie.json') },
    encoding: 'utf8',
    timeout: 30000
  })
  const gestes = fs.existsSync(path.join(dir, 'sortie.json')) ? JSON.parse(fs.readFileSync(path.join(dir, 'sortie.json'), 'utf8')) : []
  fs.rmSync(dir, { recursive: true, force: true })
  return { code: r.status, sortie: (r.stdout || '') + (r.stderr || ''), gestes }
}

const DONNEES = {
  // 1200 retenus : au-dela de 1000, la pagination est obligatoire (constat 4).
  retenus: Array.from({ length: 1200 }, (_, i) => ({ id: i + 1, property_id: i < 1197 ? 'bien-X' : 'bien-A', listing_id: String(1000 + i) })),
  cache: ['2197', '2198', '2199'].map((id, k) => ({ listingId: id, prix: 100 + k * 10, captureIlYA: 5 }))
    // Une capture de 40 jours : plus vieille que le releve (28), ecartee.
    .concat([{ listingId: '2196', prix: 500, captureIlYA: 40 }])
}

test('LE TEST QUI COMPTE : le rattrapage ne paie rien et n ecrit rien A BLANC', () => {
  const r = lancerScript([], DONNEES)
  assert.strictEqual(r.code, 0, r.sortie)
  assert.ok(r.gestes.length >= 1 && r.gestes[0].geste === 'debut', 'le banc n a pas ete charge : le test ne demontre rien')
  assert.deepStrictEqual(r.gestes.filter(g => g.geste !== 'debut'), [], `gestes a blanc : ${JSON.stringify(r.gestes)}`)
  assert.match(r.sortie, /À BLANC/)
})

test('LE TEST QUI COMPTE : avec --go, il ecrit le lot de bien-A sans aucun appel reseau ni client AirROI', () => {
  const r = lancerScript(['--go'], DONNEES)
  assert.strictEqual(r.code, 0, r.sortie)
  assert.ok(!r.gestes.some(g => g.geste === 'fetch' || g.geste === 'creerClient'), `chemin payant : ${JSON.stringify(r.gestes)}`)
  const ups = r.gestes.filter(g => g.geste === 'upsert')
  assert.strictEqual(ups.length, 1, `bien-A n a pas ete trouve au-dela des 1000 premiers retenus : ${r.sortie}`)
  assert.strictEqual(ups[0].table, 'comparables_nuits')
  // Trois calendriers de 5 jours ; celui de 40 jours est ecarte.
  assert.strictEqual(ups[0].total, 3, 'la capture de 40 jours a ete prise : fraicheur du cache au lieu de celle du releve')
  assert.strictEqual(ups[0].releve_le, r.gestes[0].capturesIlYA['2197'])
})

test('avec --go, un lot plus recent en place n est pas remplace', () => {
  const r = lancerScript(['--go'], { ...DONNEES, enPlace: [{ releveDans: 1, total: 8 }] })
  assert.strictEqual(r.code, 0, r.sortie)
  assert.ok(!r.gestes.some(g => g.geste === 'upsert' || g.geste === 'delete'), JSON.stringify(r.gestes))
  assert.match(r.sortie, /plus récent est en place/)
})

test('le rattrapage refuse une base qu il ne sait pas nommer', () => {
  assert.match(lire('scripts/resumer-comparables-nuits.js'), /nom !== 'PRODUCTION' && nom !== 'STAGING'/)
})

// ─── La lecture par l'ecran (etape 2) ──────────────────────────────────────

// ⚠ UN DOUBLE AUSSI STRICT QUE LE VRAI (REVIEW.md regle 22) : il applique les
// filtres du lecteur, curseur compris, le plafond de PostgREST, et SEULEMENT
// les tris demandes — sans `order`, il rend les lignes a l'envers. Review de
// l'etape 2 : un double qui triait tout seul laissait passer un lecteur sans
// tri, dont la pagination saute des lignes chez le vrai.
function baseLecture ({ lignes = [], retenus = null, erreurNuits = null, erreurCompte = null, compteNul = false, plafond = 1000 } = {}) {
  const vu = { pages: 0, filtres: [], tris: [], compte: null }
  return {
    vu,
    client: {
      from (table) {
        const f = { eq: {}, gte: null, or: null, limit: Infinity, ordres: [] }
        const q = {
          select () { return q },
          eq (c, v) { f.eq[c] = v; return q },
          gte (c, v) { f.gte = [c, v]; return q },
          or (expr) { f.or = expr; vu.filtres.push(expr); return q },
          order (c, o) { f.ordres.push([c, !(o && o.ascending === false)]); return q },
          limit (n) { f.limit = n; return q },
          then (ok, ko) {
            if (table === 'comparables_retenus') {
              vu.compte = { ...f.eq }
              if (erreurCompte) return Promise.resolve({ count: null, error: erreurCompte }).then(ok, ko)
              if (compteNul) return Promise.resolve({ count: null, error: null }).then(ok, ko)
              const liste = retenus || [{ property_id: 'bien-A', actif: true }]
              const n = liste.filter(r => Object.entries(f.eq).every(([c, v]) => r[c] === v)).length
              return Promise.resolve({ count: n, error: null }).then(ok, ko)
            }
            vu.pages++
            vu.tris.push(f.ordres.map(o => o[0]).join(','))
            if (erreurNuits) return Promise.resolve({ data: null, error: erreurNuits }).then(ok, ko)
            let r = lignes.filter(l => l.property_id === f.eq.property_id && l.nuit >= f.gte[1])
            if (f.or) {
              const m = f.or.match(/^nuit\.gt\.(\S+),and\(nuit\.eq\.(\S+),releve_le\.gt\.(\S+)\)$/)
              assert.ok(m, `curseur inattendu : ${f.or}`)
              r = r.filter(l => l.nuit > m[1] || (l.nuit === m[2] && l.releve_le > m[3]))
            }
            if (f.ordres.length) {
              r = r.slice().sort((a, b) => {
                for (const [c, asc] of f.ordres) {
                  const d = String(a[c]).localeCompare(String(b[c]))
                  if (d) return asc ? d : -d
                }
                return 0
              })
            } else r = r.slice().reverse()
            return Promise.resolve({ data: r.slice(0, Math.min(f.limit, plafond)), error: null }).then(ok, ko)
          }
        }
        return q
      }
    }
  }
}
const ligneNuit = (nuit, releve_le, o = {}) => ({
  property_id: 'bien-A', nuit, releve_le, mediane_cents: 12800, min_cents: 9500, max_cents: 16000,
  comparables_mesures: 8, comparables_avec_prix: 7, indisponibles: 5, comparables_total: 8, motif: null, ...o
})
const joursDepuis = (d, n) => Array.from({ length: n }, (_, i) => new Date(Date.parse(`${d}T00:00:00Z`) + i * 864e5).toISOString().slice(0, 10))

test('LE TEST QUI COMPTE : le lecteur rend chaque nuit en EUROS, le releve et les comparables choisis', async () => {
  const retenus = Array.from({ length: 8 }, () => ({ property_id: 'bien-A', actif: true }))
  const { client } = baseLecture({ lignes: [ligneNuit('2026-12-20', '2026-12-05'), ligneNuit('2026-12-21', '2026-12-05', { mediane_cents: null, min_cents: null, max_cents: null, comparables_avec_prix: 2, motif: MOTIF_PEU_DE_PRIX })], retenus })
  const r = await lireLesNuits(client, 'bien-A', { depuis: '2026-12-16' })
  assert.strictEqual(r.choisis, 8)
  assert.deepStrictEqual(r.releve, { releve_le: '2026-12-05', comparables: 8 })
  assert.deepStrictEqual(r.parNuit.get('2026-12-20'), { mediane: 128, min: 95, max: 160, mesures: 8, avec_prix: 7, indisponibles: 5, motif: null })
  assert.deepStrictEqual(r.parNuit.get('2026-12-21'), { mediane: null, min: null, max: null, mesures: 8, avec_prix: 2, indisponibles: 5, motif: MOTIF_PEU_DE_PRIX },
    'une mediane absente garde son motif jusqu a la page')
})

test('LE TEST QUI COMPTE : seuls les comparables ACTIFS de CE logement se comptent', async () => {
  // Review de l'etape 2, constat 3 : sans le filtre `actif`, un ancien choix
  // desactive se comptait encore.
  const retenus = [
    { property_id: 'bien-A', actif: true }, { property_id: 'bien-A', actif: true },
    { property_id: 'bien-A', actif: false }, { property_id: 'bien-B', actif: true }
  ]
  const { client, vu } = baseLecture({ lignes: [ligneNuit('2026-12-20', '2026-12-05')], retenus })
  const r = await lireLesNuits(client, 'bien-A', { depuis: '2026-12-16' })
  assert.strictEqual(r.choisis, 2)
  assert.deepStrictEqual(vu.compte, { property_id: 'bien-A', actif: true })
})

test('LE TEST QUI COMPTE : une nuit COUPEE en bout de page ne perd pas sa seconde ligne — curseur composite et tri', async () => {
  // Review de l'etape 2, constat 1 : un jeu d'essai en paires pleines ne coupe
  // aucune nuit (chaque page de 500 s'arrete sur une fin de nuit). Ici, une nuit
  // seule en tete DECALE tout d'une ligne : la 500e ligne est le releve de
  // novembre d'une nuit, la 501e son releve de decembre.
  const jours = joursDepuis('2026-12-16', 300)
  const lignes = [ligneNuit(jours[0], '2026-12-05')]
  for (const d of jours.slice(1)) lignes.push(ligneNuit(d, '2026-11-05', { mediane_cents: 10000 }), ligneNuit(d, '2026-12-05'))
  // ⚠ LE JEU D'ESSAI SE VERIFIE (REVIEW.md regle 19.4) : la coupure est la ou
  // le test la croit.
  const tries = lignes.slice().sort((a, b) => a.nuit.localeCompare(b.nuit) || a.releve_le.localeCompare(b.releve_le))
  assert.strictEqual(tries[499].releve_le, '2026-11-05')
  assert.strictEqual(tries[500].releve_le, '2026-12-05')
  assert.strictEqual(tries[499].nuit, tries[500].nuit)
  const coupee = tries[499].nuit
  const { client, vu } = baseLecture({ lignes })
  const r = await lireLesNuits(client, 'bien-A', { depuis: '2026-12-16' })
  assert.strictEqual(r.parNuit.size, 300, `nuits perdues : ${300 - r.parNuit.size}`)
  assert.ok(r.parNuit.has(coupee), `la nuit coupee ${coupee} a perdu son releve de decembre`)
  assert.strictEqual(r.parNuit.get(coupee).mediane, 128)
  assert.ok(vu.pages >= 2, 'la lecture n a pas pagine')
  // ⚠ LE TRI EST CELUI DU CURSEUR, sur chaque page : sans lui, le vrai
  // PostgREST rend un ordre quelconque et le curseur saute des lignes.
  assert.ok(vu.tris.every(t => t === 'nuit,releve_le'), `tris demandes : ${vu.tris.join(' | ')}`)
})

test('LE TEST QUI COMPTE : le DERNIER releve seulement — une nuit que seul l ancien couvre n est pas servie', async () => {
  // Review de l'etape 2, constat 5 : sinon elle portait les valeurs de
  // novembre sous la date et le nombre de comparables de decembre.
  const lignes = [
    ligneNuit('2026-12-20', '2026-11-05', { mediane_cents: 10000, comparables_total: 5 }), ligneNuit('2026-12-20', '2026-12-05'),
    ligneNuit('2026-12-21', '2026-11-05', { mediane_cents: 10000, comparables_total: 5 })
  ]
  const r = await lireLesNuits(baseLecture({ lignes }).client, 'bien-A', { depuis: '2026-12-16' })
  assert.deepStrictEqual([...r.parNuit.keys()], ['2026-12-20'])
  assert.strictEqual(r.parNuit.get('2026-12-20').mediane, 128)
  assert.deepStrictEqual(r.releve, { releve_le: '2026-12-05', comparables: 8 })
})

test('aucun releve : `releve` null, `choisis` dit s il y a des comparables — « pas encore releve » n est pas « aucun choisi »', async () => {
  const a = await lireLesNuits(baseLecture({ retenus: Array.from({ length: 5 }, () => ({ property_id: 'bien-A', actif: true })) }).client, 'bien-A', { depuis: '2026-12-16' })
  assert.deepStrictEqual([a.choisis, a.releve, a.parNuit.size], [5, null, 0])
  const b = await lireLesNuits(baseLecture({ retenus: [] }).client, 'bien-A', { depuis: '2026-12-16' })
  assert.deepStrictEqual([b.choisis, b.releve], [0, null])
})

test('LE TEST QUI COMPTE : plus aucun comparable actif — l ancien releve n est plus servi', async () => {
  // Review de l'etape 2, constat 6 : un lot resume sur des comparables retires
  // depuis ne decrit plus le marche de l'hote, et le releve mensuel ne le
  // remplacera pas.
  const r = await lireLesNuits(baseLecture({ lignes: [ligneNuit('2026-12-20', '2026-12-05')], retenus: [{ property_id: 'bien-A', actif: false }] }).client, 'bien-A', { depuis: '2026-12-16' })
  assert.deepStrictEqual([r.choisis, r.releve, r.parNuit.size], [0, null, 0])
})

test('une lecture en panne LEVE — l appelant decide, rien n est rendu a moitie ; un compte illisible n est pas 0', async () => {
  await assert.rejects(lireLesNuits(baseLecture({ erreurNuits: { message: 'relation absente' } }).client, 'bien-A', { depuis: '2026-12-16' }), /lecture : relation absente/)
  await assert.rejects(lireLesNuits(baseLecture({ erreurCompte: { message: 'timeout' } }).client, 'bien-A', { depuis: '2026-12-16' }), /comparables choisis : timeout/)
  await assert.rejects(lireLesNuits(baseLecture({ compteNul: true }).client, 'bien-A', { depuis: '2026-12-16' }), /compte illisible/)
  await assert.rejects(lireLesNuits(baseLecture().client, 'bien-A', { depuis: 'hier' }), /depuis invalide/)
})

test('le lecteur ne lit que les nuits a partir du jour demande, et que ce logement', async () => {
  const { client } = baseLecture({ lignes: [ligneNuit('2026-12-10', '2026-12-05'), ligneNuit('2026-12-20', '2026-12-05'), { ...ligneNuit('2026-12-20', '2026-12-05'), property_id: 'bien-B', mediane_cents: 99900 }] })
  const r = await lireLesNuits(client, 'bien-A', { depuis: '2026-12-16' })
  assert.deepStrictEqual([...r.parNuit.keys()], ['2026-12-20'])
  assert.strictEqual(r.parNuit.get('2026-12-20').mediane, 128)
})
