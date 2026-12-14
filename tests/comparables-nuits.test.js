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
  resumerLesNuits, ecrireLesNuits, calendriersDuCache, PRIX_MIN, MOTIF_PEU_DE_PRIX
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

test('aucun calendrier lisible : `null`, pas un resume vide qui ferait croire a un releve', () => {
  assert.strictEqual(resumerLesNuits({ calendriers: [] }), null)
  assert.strictEqual(resumerLesNuits({ calendriers: [cal('1', [])] }), null)
  assert.strictEqual(resumerLesNuits({ calendriers: [{ listingId: '1', jours: [jour('2026-12-20', true, 1)], releveLe: 'hier' }] }), null)
  assert.strictEqual(resumerLesNuits(), null)
})

// ─── L'ecriture ────────────────────────────────────────────────────────────

function baseNuits ({ erreurUpsert = null, erreurPurge = null } = {}) {
  const vu = { gestes: [] }
  const client = {
    from (table) {
      const q = {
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
  assert.deepStrictEqual(vu.gestes.map(g => g.geste), ['upsert', 'delete'],
    'dans l autre ordre, une ecriture en echec laisserait le logement sans aucune ligne')
  const [up, del] = vu.gestes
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
  assert.deepStrictEqual(vu.gestes.map(g => g.geste), ['upsert'], 'l ancien releve a ete efface sans que le nouveau soit en place')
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
  const out = await calendriersDuCache(baseCache(lignes, vu), ['111'], new Date('2026-12-14T08:00:00Z'))
  assert.strictEqual(vu.table, 'airroi_cache')
  assert.deepStrictEqual(vu.filtre, ['cle', 'in', `("${CLE('111').replace(/"/g, '\\"')}")`])
  assert.deepStrictEqual(out.map(c => [c.listingId, c.releveLe, c.jours.length]), [['111', '2026-12-05', 1]])
})

test('LE TEST QUI COMPTE : au-dela de la fraicheur du client (90 j), le cache ne compte plus', async () => {
  const lignes = [
    { cle: CLE('1'), reponse: '{"results":[]}', recupere_le: '2026-09-01T10:00:00Z' },
    { cle: CLE('2'), reponse: '{"results":[{"date":"2026-12-20","available":true,"rate":100}]}', recupere_le: '2026-12-01T10:00:00Z' }
  ]
  const out = await calendriersDuCache(baseCache(lignes), ['1', '2'], new Date('2026-12-14T08:00:00Z'))
  assert.deepStrictEqual(out.map(c => c.listingId), ['2'])
})

test('LE TEST QUI COMPTE : la capture se date A PARIS, comme dans le releve', async () => {
  // 23 h 30 UTC le 13 = 0 h 30 a Paris le 14 : dater en UTC vieillirait le
  // lot d'un jour, et une nuit du 14 passerait pour anterieure a la capture.
  const lignes = [{ cle: CLE('1'), reponse: '{"results":[]}', recupere_le: '2026-12-13T23:30:00Z' }]
  const out = await calendriersDuCache(baseCache(lignes), ['1'], new Date('2026-12-14T08:00:00Z'))
  assert.strictEqual(out[0].releveLe, '2026-12-14')
})

test('une reponse illisible est ignoree, pas une exception qui arrete le rattrapage', async () => {
  const lignes = [
    { cle: CLE('1'), reponse: '{pas du json', recupere_le: '2026-12-05T10:00:00Z' },
    { cle: CLE('2'), reponse: '{"pas":"de results"}', recupere_le: '2026-12-05T10:00:00Z' }
  ]
  assert.deepStrictEqual(await calendriersDuCache(baseCache(lignes), ['1', '2'], new Date('2026-12-14T08:00:00Z')), [])
  assert.deepStrictEqual(await calendriersDuCache(baseCache([]), [], new Date()), [])
})

// ─── Le branchement sur le releve mensuel ──────────────────────────────────

function baseReleve ({ nuitsLeve = false } = {}) {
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

test('les lignes de la migration et du controle tiennent sous 60 caracteres (collage manuel)', () => {
  for (const f of ['migrations/2026-12-14-comparables-nuits.sql', 'migrations/2026-12-14-controle-comparables-nuits.sql']) {
    const longues = lire(f).split('\n').filter(l => l.length >= 60)
    assert.deepStrictEqual(longues, [], `${f} : lignes trop longues`)
  }
})

// ─── Le script de rattrapage ───────────────────────────────────────────────

test('LE TEST QUI COMPTE : le rattrapage ne construit AUCUN client AirROI', () => {
  const code = lire('scripts/resumer-comparables-nuits.js').split('\n').filter(l => !/^\s*(\/\/|\*|\/\*)/.test(l)).join('\n')
  assert.doesNotMatch(code, /creerClient|airroi\/client|airroi', 'client'/, 'le rattrapage pourrait payer')
  assert.match(code, /calendriersDuCache/)
  // ⚠ A BLANC PAR DEFAUT : l'ecriture est derriere `--go`.
  assert.match(code, /if \(!aGo\) continue\s*\n\s*try \{\s*\n\s*const r = await ecrireLesNuits/)
  assert.match(code, /nom !== 'PRODUCTION' && nom !== 'STAGING'/, 'une base non nommee doit etre refusee')
})
