// tests/avis-menage-prepare-sql.test.js
// Spec : docs/specs/spec-attribution-avis-menage.md §2 et §3
//
// ⚠ LA MIGRATION EST APPLIQUEE A UN VRAI POSTGRES (PGlite), et sa fonction est
// APPELEE : c'est elle, seule, qui ecrit `ota_reviews.menage_id`. Le choix du
// menage se prouve donc ici, pas dans un double.
//
// Les dates sont FIGEES : la fonction ne lit pas l'horloge.

const test = require('node:test')
const assert = require('node:assert')
const fs = require('node:fs')
const path = require('node:path')

const lire = f => fs.readFileSync(path.join(__dirname, '..', 'migrations', f), 'utf8')
const MIGRATION = lire('2026-12-06-avis-menage-prepare.sql')
const CONTROLE = lire('2026-12-06-controle-avis-menage-prepare.sql')
const A = '11111111-1111-4111-8111-111111111111'
const B = '22222222-2222-4222-8222-222222222222'
const LENA = '33333333-3333-4333-8333-333333333333'
const TIPH = '44444444-4444-4444-8444-444444444444'

const SOCLE = `
  create role anon; create role authenticated; create role service_role;
  alter default privileges in schema public grant all on functions to anon, authenticated;
  create table public.menages (
    id uuid primary key default gen_random_uuid(),
    user_id uuid not null, property_id text not null, booking_id text not null,
    departure_date date not null, status text not null default 'accepted',
    provider_id uuid);
  create table public.ota_reviews (
    id uuid primary key default gen_random_uuid(),
    user_id uuid not null, property_id_ref text not null,
    stay_start date, statut text default 'confirme');
`

let db
const menage = async (jour, extra = {}) => {
  const m = { user: A, bien: 'OFURO', booking: 'b-' + jour + '-' + Math.random(), status: 'accepted', provider: null, ...extra }
  return (await db.query(
    'insert into menages (user_id, property_id, booking_id, departure_date, status, provider_id) values ($1,$2,$3,$4,$5,$6) returning id',
    [m.user, m.bien, m.booking, jour, m.status, m.provider])).rows[0].id
}
const avis = async (arrivee, extra = {}) => {
  const a = { user: A, bien: 'OFURO', ...extra }
  return (await db.query('insert into ota_reviews (user_id, property_id_ref, stay_start) values ($1,$2,$3) returning id',
    [a.user, a.bien, arrivee])).rows[0].id
}
const rattacher = async () => (await db.query('select public.rattacher_avis_au_menage() as n')).rows[0].n
const menageDe = async id => (await db.query('select menage_id from ota_reviews where id = $1', [id])).rows[0].menage_id

test.before(async () => {
  const { PGlite } = await import('@electric-sql/pglite')
  db = new PGlite()
  await db.exec(SOCLE)
})

test('le controle ECHOUE sur une base qui n a pas recu la migration', async () => {
  await assert.rejects(db.query(CONTROLE))
})

test('la migration s applique, se REJOUE, et son controle rend 6 lignes ok', async () => {
  await db.exec(MIGRATION)
  await db.exec(MIGRATION)
  const r = await db.query(CONTROLE)
  assert.equal(r.rows.length, 6)
  for (const l of r.rows) assert.equal(l.ok, true, `${l.controle} : ${l.detail}`)
})

test('l avis va au DERNIER menage de depart au plus tard le jour d arrivee — pas au menage d apres', async () => {
  const avant = await menage('2026-10-01', { provider: TIPH })
  const prepare = await menage('2026-10-10', { provider: LENA })
  await menage('2026-10-14', { provider: TIPH })   // le depart de CE voyageur : pas le sien
  const memeJour = await avis('2026-10-10')
  const apresUnTrou = await avis('2026-10-12')
  await rattacher()
  assert.equal(await menageDe(memeJour), prepare)
  assert.equal(await menageDe(apresUnTrou), prepare)
  assert.notEqual(await menageDe(memeJour), avant)
})

test('un menage ANNULE ou DE L HOTE ne prepare aucun sejour', async () => {
  const vrai = await menage('2026-11-01', { bien: 'BULLE', provider: LENA })
  await menage('2026-11-03', { bien: 'BULLE', status: 'cancelled', provider: TIPH })
  await menage('2026-11-04', { bien: 'BULLE', booking: 'hote-xyz', provider: TIPH })
  const a = await avis('2026-11-05', { bien: 'BULLE' })
  await rattacher()
  assert.equal(await menageDe(a), vrai)
})

test('NON rattache : sans arrivee, sans menage avant, ou deux menages le meme jour', async () => {
  await menage('2026-12-01', { bien: 'CDV' })
  await menage('2026-12-01', { bien: 'CDV' })
  const ambigu = await avis('2026-12-02', { bien: 'CDV' })
  const tropTot = await avis('2026-11-20', { bien: 'CDV' })
  const sansDate = await avis(null, { bien: 'CDV' })
  await rattacher()
  assert.equal(await menageDe(ambigu), null)
  assert.equal(await menageDe(tropTot), null)
  assert.equal(await menageDe(sansDate), null)
})

test('CLOISONNEMENT : le menage d un autre compte, meme reference de bien, est ignore', async () => {
  const mien = await menage('2026-09-10', { bien: 'PARTAGE' })
  await menage('2026-09-12', { user: B, bien: 'PARTAGE' })
  const a = await avis('2026-09-13', { bien: 'PARTAGE' })
  const deB = await avis('2026-09-11', { user: B, bien: 'PARTAGE' })
  await rattacher()
  assert.equal(await menageDe(a), mien)
  assert.equal(await menageDe(deB), null)
})

test('un lien pose n est jamais reecrit, et un second passage ne rattache rien', async () => {
  const ancien = await menage('2027-01-01', { bien: 'FIXE' })
  const a = await avis('2027-01-10', { bien: 'FIXE' })
  await rattacher()
  assert.equal(await menageDe(a), ancien)
  await menage('2027-01-05', { bien: 'FIXE' })
  assert.equal(await rattacher(), 0)
  assert.equal(await menageDe(a), ancien)
})

test('la fonction rend le nombre d avis rattaches par CE passage', async () => {
  await menage('2027-02-01', { bien: 'COMPTE' })
  await avis('2027-02-02', { bien: 'COMPTE' })
  await avis('2027-02-03', { bien: 'COMPTE' })
  assert.equal(await rattacher(), 2)
  assert.equal(await rattacher(), 0)
})

test('supprimer le menage remet le lien a vide (SET NULL), l avis reste', async () => {
  const m = await menage('2027-03-01', { bien: 'SUPPR' })
  const a = await avis('2027-03-02', { bien: 'SUPPR' })
  await rattacher()
  assert.equal(await menageDe(a), m)
  await db.query('delete from menages where id = $1', [m])
  assert.equal(await menageDe(a), null)
})

test('le controle passe au ROUGE sur un lien hors regle', async () => {
  const apres = await menage('2027-04-10', { bien: 'FAUX' })
  const a = await avis('2027-04-05', { bien: 'FAUX' })
  await db.query('update ota_reviews set menage_id = $1 where id = $2', [apres, a])
  const r = await db.query(CONTROLE)
  const l6 = r.rows.find(l => l.controle.startsWith('6'))
  assert.equal(l6.ok, false)
  await db.query('update ota_reviews set menage_id = null where id = $1', [a])
})
