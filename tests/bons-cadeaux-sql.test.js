// tests/bons-cadeaux-sql.test.js
// Spec : docs/specs/spec-bons-cadeaux.md §5 — KB : docs/kb/bons-cadeaux.md
//
// ⚠ LA MIGRATION EST APPLIQUEE A UN VRAI POSTGRES (PGlite, embarque, aucun
// reseau), et ses fonctions sont APPELEES. Review A1, constat 11 : les tests du
// webhook prouvent le relais, pas le calcul — ici, c'est le calcul.
//
// Seul le minimum des tables existantes est cree (properties, booking_links,
// booking_attempts) : celles que la migration reference.

const test = require('node:test')
const assert = require('node:assert')
const fs = require('node:fs')
const path = require('node:path')

const MIGRATION = fs.readFileSync(path.join(__dirname, '..', 'migrations', '2026-11-30-bons-cadeaux.sql'), 'utf8')
const CONTROLE = fs.readFileSync(path.join(__dirname, '..', 'migrations', '2026-11-30-controle-bons-cadeaux.sql'), 'utf8')
const A = '11111111-1111-4111-8111-111111111111'
const B = '22222222-2222-4222-8222-222222222222'

// ⚠ LES PRIVILEGES PAR DEFAUT DE SUPABASE (review 3, constat 4) : tout objet
// cree dans `public` est ouvert a anon et authenticated. Sans ces deux lignes,
// le test des droits passait aussi contre une migration privee de ses
// `revoke` — il ne prouvait que l'absence de droits du socle.
const SOCLE = `
  create role anon; create role authenticated; create role service_role;
  alter default privileges in schema public grant all on tables to anon, authenticated;
  alter default privileges in schema public grant all on functions to anon, authenticated;
  create table public.properties (id uuid primary key default gen_random_uuid(), user_id uuid, name text);
  create table public.booking_links (id uuid primary key default gen_random_uuid(), property_id uuid references public.properties(id));
  create table public.booking_attempts (id uuid primary key default gen_random_uuid(), property_id uuid);
`

let db, offre, bienA, bienB, lienA, lienB
const leve = async (sql, params, motif) => {
  await assert.rejects(db.query(sql, params), e => { assert.match(e.message, motif); return true })
}
const bon = (s, extra = {}) => JSON.stringify({
  offer_id: offre, code_hash: 'h' + s, code_chiffre: 'v1:x', code_fin: 'ABCD', initial_cents: 15000,
  starts_on: '2027-01-31', checkout_session_id: 'cs_' + s, payment_intent_id: 'pi_' + s, print_token_hash: 'p' + s, lang: 'fr', ...extra
})
const creer = async (s, extra) => (await db.query('select * from bon_creer($1, $2::jsonb)', [A, bon(s, extra)])).rows[0]
const etat = async id => (await db.query('select balance_cents, refunded_cents, status from gift_cards where id = $1', [id])).rows[0]
const rembourser = async (id, cumul) => (await db.query('select bon_appliquer_remboursement($1, $2, $3) j', [A, id, cumul])).rows[0].j
const utiliser = async (id, cents, apres) => {
  await db.query(`insert into gift_card_movements (gift_card_id, user_id, kind, amount_cents, balance_after_cents, actor)
    values ($1, $2, 'utilisation', $3, $4, 'test')`, [id, A, -cents, apres])
  await db.query('update gift_cards set balance_cents = $1 where id = $2', [apres, id])
}

test.before(async () => {
  const { PGlite } = await import('@electric-sql/pglite')
  db = new PGlite()
  await db.exec(SOCLE)
  await db.exec(MIGRATION)
  await db.exec(MIGRATION)   // REJOUABLE : la seconde application ne casse rien
  bienA = (await db.query(`insert into properties (user_id, name) values ($1, 'La bulle') returning id`, [A])).rows[0].id
  bienB = (await db.query(`insert into properties (user_id, name) values ($1, 'Autre') returning id`, [B])).rows[0].id
  lienA = (await db.query('insert into booking_links (property_id) values ($1) returning id', [bienA])).rows[0].id
  lienB = (await db.query('insert into booking_links (property_id) values ($1) returning id', [bienB])).rows[0].id
  offre = (await db.query(`insert into gift_card_offers (user_id, token, name, code_prefix) values ($1, $2, 'Rien que nous deux', 'RQND') returning id`, [A, 'a'.repeat(43)])).rows[0].id
})

test('le controle de la migration rend 9 lignes ok', async () => {
  const r = await db.query(CONTROLE)
  assert.equal(r.rows.length, 9)
  for (const l of r.rows) assert.equal(l.ok, true, `${l.controle} : ${l.detail}`)
})

test('les biens de l offre : meme compte, lien du meme bien', async () => {
  await db.query('insert into gift_card_offer_properties (offer_id, property_id, booking_link_id, user_id) values ($1, $2, $3, $4)', [offre, bienA, lienA, A])
  await leve('insert into gift_card_offer_properties (offer_id, property_id, user_id) values ($1, $2, $3)', [offre, bienB, A], /bon_offre_compte_incoherent/)
  await leve('update gift_card_offer_properties set booking_link_id = $1 where offer_id = $2', [lienB, offre], /bon_offre_lien_autre_bien/)
})

test('LE TEST QUI COMPTE : bon_creer est idempotent par Session, et la fin vient de l offre', async () => {
  const r = await creer('1')
  assert.equal(r.cree, true)
  assert.equal(r.fin_le.toISOString().slice(0, 10), '2028-01-31')
  const r2 = await creer('1', { initial_cents: 99999 })
  assert.equal(r2.cree, false)
  assert.equal(r2.bon_id, r.bon_id, 'le rejeu rend le MEME bon, sans rien ecrire')
  const n = (await db.query('select count(*)::int n from gift_card_movements where gift_card_id = $1', [r.bon_id])).rows[0].n
  assert.equal(n, 1)
  assert.equal((await etat(r.bon_id)).balance_cents, 15000, 'le montant du rejeu est ignore')
})

test('une offre d un AUTRE compte est refusee ; un montant nul aussi', async () => {
  await leve('select * from bon_creer($1, $2::jsonb)', [B, bon('2')], /bon_offre_inconnue/)
  await leve('select * from bon_creer($1, $2::jsonb)', [A, bon('3', { initial_cents: 0 })], /bon_montant_invalide/)
})

test('le 31 janvier + 1 mois = le 28 fevrier, comme la regle JS', async () => {
  await db.query('update gift_card_offers set validity_months = 1 where id = $1', [offre])
  const r = await creer('fev')
  assert.equal(r.fin_le.toISOString().slice(0, 10), '2027-02-28')
  await db.query('update gift_card_offers set validity_months = 12 where id = $1', [offre])
  const { ajouterMois } = require('../lib/bons-cadeaux/regles')
  assert.equal(ajouterMois('2027-01-31', 1), '2027-02-28')
})

test('LE TEST QUI COMPTE : le journal est immuable, service key comprise', async () => {
  await leve('update gift_card_movements set amount_cents = 1', [], /immuable/)
  await leve('delete from gift_card_movements', [], /immuable/)
  await leve('truncate gift_card_movements', [], /immuable/)
})

test('remboursements : par CUMUL, un rejeu ne fait rien, un autre compte est refuse', async () => {
  const { bon_id: id } = await creer('r1')
  let j = await rembourser(id, 3000)
  assert.equal(j.applique, 3000)
  assert.deepEqual(await etat(id), { balance_cents: 12000, refunded_cents: 3000, status: 'active' })
  j = await rembourser(id, 3000)
  assert.equal(j.applique, 0, 'meme cumul : rien')
  j = await rembourser(id, 2000)
  assert.equal(j.applique, 0, 'un cumul plus bas (evenement en retard) : rien')
  j = await rembourser(id, 15000)
  assert.deepEqual(await etat(id), { balance_cents: 0, refunded_cents: 15000, status: 'cancelled' })
  assert.equal(j.alarme, false, 'bon jamais utilise et rembourse en entier : coherent')
  await leve('select bon_appliquer_remboursement($1, $2, 1)', [B, id], /bon_introuvable/)
})

test('LE TEST QUI COMPTE : rendre plus que le reste d un bon entame GELE le reste et SONNE', async () => {
  const { bon_id: id } = await creer('r2')
  await utiliser(id, 5000, 10000)
  const j = await rembourser(id, 15000)
  assert.equal(j.alarme, true)
  assert.equal(j.utilise, 5000)
  assert.deepEqual(await etat(id), { balance_cents: 0, refunded_cents: 15000, status: 'cancelled' })
})

test('rendre exactement le reste d un bon entame : annule, sans alarme', async () => {
  const { bon_id: id } = await creer('r3')
  await utiliser(id, 5000, 10000)
  const j = await rembourser(id, 10000)
  assert.equal(j.alarme, false)
  assert.equal((await etat(id)).status, 'cancelled')
})

test('un bon deja annule enregistre le cumul et ne bouge plus', async () => {
  const { bon_id: id } = await creer('r4')
  await db.query(`update gift_cards set status = 'cancelled' where id = $1`, [id])
  const j = await rembourser(id, 15000)
  assert.equal(j.applique, 0)
  assert.deepEqual(await etat(id), { balance_cents: 15000, refunded_cents: 15000, status: 'cancelled' })
})

test('le solde de chaque bon est la somme de son journal', async () => {
  const r = await db.query(`select g.id, g.balance_cents b,
    (select coalesce(sum(amount_cents), 0) from gift_card_movements m where m.gift_card_id = g.id)::int j from gift_cards g`)
  assert.ok(r.rows.length >= 5)
  for (const x of r.rows) assert.equal(x.b, x.j, `bon ${x.id}`)
})

test('anon et authenticated n ont ni les tables ni les fonctions', async () => {
  const r = (await db.query(`select
    has_function_privilege('anon', 'bon_creer(uuid, jsonb)', 'execute') a,
    has_function_privilege('authenticated', 'bon_appliquer_remboursement(uuid, uuid, integer)', 'execute') b,
    has_table_privilege('anon', 'gift_cards', 'select') c,
    has_table_privilege('authenticated', 'gift_card_movements', 'insert') d`)).rows[0]
  assert.deepEqual(r, { a: false, b: false, c: false, d: false })
})

test('review 3.2 : le mode du paiement est garde sur le bon (vrai, faux, inconnu)', async () => {
  const live = await creer('live', { livemode: true })
  const essai = await creer('essai', { livemode: false })
  const hote = await creer('sans', {})
  const mode = async id => (await db.query('select livemode from gift_cards where id = $1', [id])).rows[0].livemode
  assert.equal(await mode(live.bon_id), true)
  assert.equal(await mode(essai.bon_id), false)
  assert.equal(await mode(hote.bon_id), null)
})

test('review 3.2 : une base qui a recu la PREMIERE version recoit les colonnes neuves', async () => {
  // Staging a pu recevoir la version d'avant la review 3 : la rejouer par-dessus
  // doit ajouter les colonnes, et le controle doit le voir.
  const { PGlite } = await import('@electric-sql/pglite')
  const vieille = new PGlite()
  await vieille.exec(SOCLE)
  await vieille.exec(MIGRATION)
  await vieille.exec('alter table gift_cards drop column livemode; alter table gift_cards drop column host_email_at')
  const avant = (await vieille.query(CONTROLE)).rows.find(l => l.controle.startsWith('9'))
  assert.equal(avant.ok, false, 'le controle voit les colonnes manquantes')
  await vieille.exec(MIGRATION)
  for (const l of (await vieille.query(CONTROLE)).rows) assert.equal(l.ok, true, `${l.controle} : ${l.detail}`)
  await vieille.close()
})

test('la liaison des biens suit une bascule vers une fiche neuve', async () => {
  const t = (await db.query('select transfert_tables_uuid()::text t')).rows[0].t
  for (const x of ['calendar_inventory', 'booking_links', 'booking_attempts', 'ota_reviews', 'airbnb_connect_sessions', 'gift_card_offer_properties']) {
    assert.ok(t.includes(x), `${x} dans la liste`)
  }
})
