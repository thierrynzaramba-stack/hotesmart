// tests/revenus-carte-cadeau-sql.test.js
// Spec : docs/specs/spec-bons-cadeaux.md §17 (lot B2) — KB : docs/kb/bons-cadeaux.md §3.16
//
// D14 (29 novembre 2026), precisee par Thierry le 7 decembre 2026 : la part
// carte cadeau d'un sejour reste dans le chiffre d'affaires du sejour, et elle
// est « recue » tout de suite (l'argent a ete encaisse a la vente de la carte) ;
// seule la part carte bancaire est « a venir » jusqu'au versement.
//
// La migration est appliquee a un VRAI Postgres (PGlite, embarque, aucun
// reseau), deux fois (rejouable). Les dates sont FIGEES et le jour est INJECTE
// (`p_aujourdhui`) : ces tests ne lisent pas l'horloge.

const test = require('node:test')
const assert = require('node:assert')
const fs = require('node:fs')
const path = require('node:path')

const lire = f => fs.readFileSync(path.join(__dirname, '..', 'migrations', f), 'utf8')
const MIGRATION = lire('2026-12-07-revenus-carte-cadeau.sql')
const CONTROLE = lire('2026-12-07-controle-revenus-carte-cadeau.sql')

const MOI = '11111111-1111-4111-8111-111111111111'
const AUTRE = '22222222-2222-4222-8222-222222222222'
const BIEN = '33333333-3333-4333-8333-333333333333'
const AUJOURDHUI = '2026-12-07'
const VERSE_PLUS_TARD = '2027-01-21'   // date de versement a venir
const DEJA_VERSE = '2026-12-02'        // date de versement passee

const SCHEMA = `
  create role anon; create role authenticated; create role service_role;
  create table public.bookings_snapshot (
    id uuid primary key default gen_random_uuid(),
    user_id uuid, booking_id text not null, property_uuid uuid,
    statut_canonique text, est_blocage boolean,
    date_versement date, montant_net_cents integer, montant_est_brut boolean);
  create table public.booking_attempts (
    id uuid primary key default gen_random_uuid(),
    user_id uuid, provider_booking_id text, status text,
    gift_card_cents integer not null default 0);`

async function base () {
  const { PGlite } = await import('@electric-sql/pglite')
  const db = new PGlite()
  await db.exec(SCHEMA)
  await db.exec(MIGRATION)
  await db.exec(MIGRATION)   // REJOUABLE
  return db
}

async function sejour (db, { ref, net = 12000, verse = VERSE_PLUS_TARD, user = MOI, statut = 'confirmed' }) {
  await db.query(`insert into bookings_snapshot (user_id, booking_id, property_uuid, statut_canonique,
    est_blocage, date_versement, montant_net_cents, montant_est_brut)
    values ($1, $2, $3, $4, false, $5, $6, false)`, [user, ref, BIEN, statut, verse, net])
}

async function tentative (db, { ref, carte, user = MOI, statut = 'booked' }) {
  await db.query(`insert into booking_attempts (user_id, provider_booking_id, status, gift_card_cents)
    values ($1, $2, $3, $4)`, [user, ref, statut, carte])
}

async function mois (db, m = VERSE_PLUS_TARD.slice(0, 7)) {
  const { rows } = await db.query('select * from revenus_du_mois($1, $2, $3)', [MOI, m, AUJOURDHUI])
  return rows[0] || null
}

const n = v => Number(v)

test('sans carte cadeau : rien ne change, tout est a venir', async () => {
  const db = await base()
  await sejour(db, { ref: 'A' })
  const r = await mois(db)
  assert.deepStrictEqual([n(r.recu_cents), n(r.a_venir_cents), n(r.total_cents)], [0, 12000, 12000])
})

test('carte 50 € sur un sejour de 120 € pas encore verse : 50 € recus, 70 € a venir', async () => {
  const db = await base()
  await sejour(db, { ref: 'B' })
  await tentative(db, { ref: 'B', carte: 5000 })
  const r = await mois(db)
  assert.deepStrictEqual([n(r.recu_cents), n(r.a_venir_cents), n(r.total_cents)], [5000, 7000, 12000])
  assert.strictEqual(n(r.sejours), 1)
})

test('une fois verse, le sejour est recu en entier, carte comprise', async () => {
  const db = await base()
  await sejour(db, { ref: 'C', verse: DEJA_VERSE })
  await tentative(db, { ref: 'C', carte: 5000 })
  const r = await mois(db, DEJA_VERSE.slice(0, 7))
  assert.deepStrictEqual([n(r.recu_cents), n(r.a_venir_cents), n(r.total_cents)], [12000, 0, 12000])
})

test('une part carte plus grande que le sejour est bornee au montant du sejour', async () => {
  const db = await base()
  await sejour(db, { ref: 'D' })
  await tentative(db, { ref: 'D', carte: 20000 })
  const r = await mois(db)
  assert.deepStrictEqual([n(r.recu_cents), n(r.a_venir_cents), n(r.total_cents)], [12000, 0, 12000])
})

test('la tentative d un AUTRE compte, meme reference, ne compte pas', async () => {
  const db = await base()
  await sejour(db, { ref: 'E' })
  await tentative(db, { ref: 'E', carte: 5000, user: AUTRE })
  const r = await mois(db)
  assert.deepStrictEqual([n(r.recu_cents), n(r.a_venir_cents)], [0, 12000])
})

test('un montant inconnu reste inconnu, carte ou pas', async () => {
  const db = await base()
  await sejour(db, { ref: 'F', net: null })
  await tentative(db, { ref: 'F', carte: 5000 })
  const r = await mois(db)
  assert.deepStrictEqual([n(r.recu_cents), n(r.a_venir_cents), n(r.total_cents), n(r.sans_montant)], [0, 0, 0, 1])
})

test('deux tentatives pour la meme reservation ne doublent pas le sejour', async () => {
  const db = await base()
  await sejour(db, { ref: 'G' })
  await tentative(db, { ref: 'G', carte: 3000, statut: 'refunded' })
  await tentative(db, { ref: 'G', carte: 5000 })
  const r = await mois(db)
  assert.strictEqual(n(r.sejours), 1)
  assert.strictEqual(n(r.total_cents), 12000)
  assert.deepStrictEqual([n(r.recu_cents), n(r.a_venir_cents)], [5000, 7000])
})

test('une tentative sans reference provider ne se rattache a rien', async () => {
  const db = await base()
  await sejour(db, { ref: 'H' })
  await db.query(`insert into booking_attempts (user_id, provider_booking_id, status, gift_card_cents)
    values ($1, null, 'booked', 5000)`, [MOI])
  const r = await mois(db)
  assert.deepStrictEqual([n(r.recu_cents), n(r.a_venir_cents)], [0, 12000])
})

test('la vue Annee fait le meme partage', async () => {
  const db = await base()
  await sejour(db, { ref: 'I' })
  await tentative(db, { ref: 'I', carte: 5000 })
  const { rows } = await db.query('select * from revenus_annee($1, $2, $3)', [MOI, 2027, AUJOURDHUI])
  assert.strictEqual(rows.length, 1)
  assert.deepStrictEqual([n(rows[0].annee), n(rows[0].mois)], [2027, 1])
  assert.deepStrictEqual([n(rows[0].recu_cents), n(rows[0].a_venir_cents), n(rows[0].total_cents)], [5000, 7000, 12000])
})

test('le controle rend 4 lignes ok a l application', async () => {
  const db = await base()
  const { rows } = await db.query(CONTROLE)
  assert.strictEqual(rows.length, 4)
  for (const l of rows) assert.strictEqual(l.ok, true, `${l.controle} : ${l.detail}`)
})

test('le controle est FAUX sans la migration (il ne prouve pas une absence)', async () => {
  const { PGlite } = await import('@electric-sql/pglite')
  const vide = new PGlite()
  await vide.exec(SCHEMA)
  const { rows } = await vide.query(CONTROLE)
  assert.strictEqual(rows.length, 4)
  assert.ok(rows.every(l => l.ok === false), JSON.stringify(rows))
})

test('les deux fonctions restent fermees au navigateur (anon, authenticated)', async () => {
  const db = await base()
  for (const role of ['anon', 'authenticated']) {
    const { rows } = await db.query(`select has_function_privilege($1,
      'public.revenus_du_mois(uuid, text, date, uuid[])', 'execute') as a,
      has_function_privilege($1, 'public.revenus_annee(uuid, integer, date, uuid[])', 'execute') as b`, [role])
    assert.deepStrictEqual([rows[0].a, rows[0].b], [false, false], role)
  }
})
