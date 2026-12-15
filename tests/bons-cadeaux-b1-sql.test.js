// tests/bons-cadeaux-b1-sql.test.js
// Spec : docs/specs/spec-bons-cadeaux.md §5.4 a §5.6, §7.1, §16
//
// ⚠ LA MIGRATION B1 EST APPLIQUEE A UN VRAI POSTGRES (PGlite), PAR-DESSUS
// CELLE D'A1, et ses fonctions sont APPELEES : la carte n'est debitee que par
// elles, c'est donc ici que se prouve le calcul.
//
// Les dates des cartes sont RELATIVES a aujourd'hui (a Paris) : les fonctions
// lisent l'horloge du serveur (`bon_aujourdhui`), le test ne l'injecte pas.

const test = require('node:test')
const assert = require('node:assert')
const fs = require('node:fs')
const path = require('node:path')

const lire = f => fs.readFileSync(path.join(__dirname, '..', 'migrations', f), 'utf8')
const A1 = lire('2026-11-30-bons-cadeaux.sql')
const B1 = lire('2026-12-02-bons-cadeaux-b1.sql')
const CONTROLE = lire('2026-12-02-controle-bons-cadeaux-b1.sql')
const A = '11111111-1111-4111-8111-111111111111'
const B = '22222222-2222-4222-8222-222222222222'

const SOCLE = `
  create role anon; create role authenticated; create role service_role;
  alter default privileges in schema public grant all on tables to anon, authenticated;
  alter default privileges in schema public grant all on functions to anon, authenticated;
  create table public.properties (id uuid primary key default gen_random_uuid(), user_id uuid, name text);
  create table public.booking_links (id uuid primary key default gen_random_uuid(), property_id uuid references public.properties(id));
  create table public.booking_attempts (id uuid primary key default gen_random_uuid(), property_id uuid,
    user_id uuid, status text not null default 'pending', amount_cents integer not null,
    paid_at timestamptz, updated_at timestamptz default now(),
    constraint booking_attempts_montant check (amount_cents > 0));
`

let db, offre
let n = 0
const jour = d => { const x = new Date(Date.now() + d * 86400000); return x.toISOString().slice(0, 10) }
const leve = async (sql, params, motif) => {
  await assert.rejects(db.query(sql, params), e => { assert.match(e.message, motif); return true })
}
async function carte (cents = 15000, extra = {}) {
  n += 1
  const bon = {
    offer_id: offre, code_hash: 'h' + n, code_chiffre: 'v1:x', code_fin: 'ABCD', initial_cents: cents,
    starts_on: jour(-10), checkout_session_id: 'cs_' + n, payment_intent_id: 'pi_' + n,
    print_token_hash: 'p' + n, lang: 'fr', livemode: true, ...extra
  }
  return (await db.query('select bon_id from bon_creer($1, $2::jsonb)', [A, JSON.stringify(bon)])).rows[0].bon_id
}
async function tentative (cents, user = A, status = 'pending') {
  return (await db.query('insert into booking_attempts (user_id, amount_cents, status) values ($1, $2, $3) returning id',
    [user, cents, status])).rows[0].id
}
const dansUneHeure = () => new Date(Date.now() + 3600000).toISOString()
const tenir = async (bon, t, total, opts = {}) => (await db.query('select bon_tenir($1, $2, $3, $4, $5, $6) j',
  [opts.user || A, bon, t, total, opts.expire || dansUneHeure(), opts.live === undefined ? true : opts.live])).rows[0].j
const convertir = async t => (await db.query(`select bon_convertir_tenue($1, $2, 'test') j`, [A, t])).rows[0].j
const debiter = async (bon, t, total, live = true) => (await db.query('select bon_debiter_tentative($1, $2, $3, $4, $5) j',
  [A, bon, t, total, live])).rows[0].j
const recrediter = async (t, motif = 'echec_crs') => (await db.query(`select bon_recrediter($1, $2, $3, 'test') j`, [A, t, motif])).rows[0].j
const etat = async id => (await db.query('select balance_cents, status, expires_on::text fin from gift_cards where id = $1', [id])).rows[0]
const tenues = async t => (await db.query('select status, amount_cents from gift_card_holds where booking_attempt_id = $1 order by created_at', [t])).rows

test.before(async () => {
  const { PGlite } = await import('@electric-sql/pglite')
  db = new PGlite()
  await db.exec(SOCLE)
  await db.exec(A1)
  await db.exec(B1)
  await db.exec(B1)   // REJOUABLE
  offre = (await db.query(`insert into gift_card_offers (user_id, token, name, code_prefix) values ($1, $2, 'Rien que nous deux', 'RQND') returning id`, [A, 'a'.repeat(43)])).rows[0].id
})

test('le controle de la migration B1 rend 7 lignes ok', async () => {
  const r = await db.query(CONTROLE)
  assert.equal(r.rows.length, 7)
  for (const l of r.rows) assert.equal(l.ok, true, `${l.controle} : ${l.detail}`)
})

test('le controle est FAUX sur une base qui n a pas recu B1', async () => {
  const { PGlite } = await import('@electric-sql/pglite')
  const vide = new PGlite()
  await vide.exec(SOCLE)
  await vide.exec(A1)
  const r = (await vide.query(CONTROLE)).rows
  assert.equal(r.length, 7)
  for (const l of r) assert.equal(l.ok, false, `${l.controle} devrait etre faux`)
  await vide.close()
})

test('LE TEST QUI COMPTE : la tenue prend min(disponible, sejour), et une autre vente ne prend que le reste', async () => {
  const bon = await carte(15000)
  const t1 = await tentative(10000)
  const t2 = await tentative(20000)
  const t3 = await tentative(5000)
  assert.equal((await tenir(bon, t1, 10000)).montant, 10000, 'la carte couvre tout le sejour')
  const j2 = await tenir(bon, t2, 20000)
  assert.equal(j2.montant, 5000, 'il ne reste que 50 EUR pour la seconde vente')
  assert.equal(j2.disponible, 5000)
  // Review 1, constat 5 : une carte TENUE ailleurs n'est pas une carte epuisee.
  await leve('select bon_tenir($1, $2, $3, $4, $5, true)', [A, bon, t3, 5000, dansUneHeure()], /\bbon_tenu\b/)
  assert.deepEqual(await etat(bon), { balance_cents: 15000, status: 'active', fin: (await etat(bon)).fin }, 'une tenue ne debite RIEN')
})

test('reposer la tenue d une tentative leve l ancienne (une seule vivante)', async () => {
  const bon = await carte(15000)
  const t = await tentative(10000)
  await tenir(bon, t, 10000)
  await tenir(bon, t, 8000)
  assert.deepEqual((await tenues(t)).map(h => h.status), ['levee', 'active'])
  assert.equal((await tenir(bon, t, 10000)).disponible, 15000, 'sa propre tenue ne compte pas contre elle')
})

test('changer de carte leve la tenue posee sur l autre', async () => {
  const c1 = await carte(15000)
  const c2 = await carte(15000)
  const t = await tentative(10000)
  await tenir(c1, t, 10000)
  await tenir(c2, t, 10000)
  const r = (await db.query('select gift_card_id, status from gift_card_holds where booking_attempt_id = $1 order by created_at', [t])).rows
  assert.deepEqual(r.map(h => [h.gift_card_id, h.status]), [[c1, 'levee'], [c2, 'active']])
})

test('une tenue expiree depuis plus d une heure ne retient plus rien ; avant, si', async () => {
  const bon = await carte(10000)
  const t1 = await tentative(10000)
  const t2 = await tentative(10000)
  await tenir(bon, t1, 10000, { expire: new Date(Date.now() - 30 * 60000).toISOString() })
  await leve('select bon_tenir($1, $2, $3, $4, $5, true)', [A, bon, t2, 10000, dansUneHeure()], /\bbon_tenu\b/)
  await db.query(`update gift_card_holds set expires_at = now() - interval '61 minutes' where booking_attempt_id = $1`, [t1])
  assert.equal((await tenir(bon, t2, 10000)).montant, 10000)
})

test('refus : autre compte, pas encore valable, expiree, autre mode, inactive, tentative non en attente', async () => {
  const bon = await carte(10000)
  const t = await tentative(5000)
  await leve('select bon_tenir($1, $2, $3, 5000, now() + interval \'1 hour\', true)', [B, bon, t], /bon_introuvable/)
  const futur = await carte(10000, { starts_on: jour(5) })
  await leve('select bon_tenir($1, $2, $3, 5000, now() + interval \'1 hour\', true)', [A, futur, t], /bon_pas_encore/)
  const vieille = await carte(10000)
  await db.query('update gift_cards set expires_on = $1 where id = $2', [jour(-1), vieille])
  await leve('select bon_tenir($1, $2, $3, 5000, now() + interval \'1 hour\', true)', [A, vieille, t], /bon_expire/)
  await leve('select bon_tenir($1, $2, $3, 5000, now() + interval \'1 hour\', false)', [A, bon, t], /bon_autre_mode/)
  const essai = await carte(10000, { livemode: false })
  await leve('select bon_tenir($1, $2, $3, 5000, now() + interval \'1 hour\', true)', [A, essai, t], /bon_autre_mode/)
  const hote = await carte(10000, { livemode: null })
  assert.equal((await tenir(hote, t, 5000)).montant, 5000, 'une carte emise par l hote vaut dans les deux modes')
  await db.query(`update gift_cards set status = 'cancelled' where id = $1`, [bon])
  await leve('select bon_tenir($1, $2, $3, 5000, now() + interval \'1 hour\', true)', [A, bon, t], /bon_inactif/)
  const autre = await carte(10000)
  const payee = await tentative(5000, A, 'paid')
  await leve('select bon_tenir($1, $2, $3, 5000, now() + interval \'1 hour\', true)', [A, autre, payee], /bon_tentative_invalide/)
  const ailleurs = await tentative(5000, B)
  await leve('select bon_tenir($1, $2, $3, 5000, now() + interval \'1 hour\', true)', [A, autre, ailleurs], /bon_tentative_invalide/)
})

test('LE TEST QUI COMPTE : convertir debite la tenue une seule fois, et le journal la rattache', async () => {
  const bon = await carte(15000)
  const t = await tentative(20000)
  await tenir(bon, t, 20000)
  const j = await convertir(t)
  assert.deepEqual(j, { ok: true, deja: false, montant: 15000, solde: 0 })
  assert.equal((await etat(bon)).status, 'spent', 'une carte videe passe spent')
  assert.deepEqual(await convertir(t), { ok: true, deja: true, montant: 15000, solde: 0 }, 'le rejeu ne debite rien')
  const m = (await db.query(`select amount_cents, booking_attempt_id, hold_id is not null h from gift_card_movements where gift_card_id = $1 and kind = 'utilisation'`, [bon])).rows
  assert.deepEqual(m, [{ amount_cents: -15000, booking_attempt_id: t, h: true }])
  assert.deepEqual((await tenues(t)).map(h => h.status), ['convertie'])
})

test('convertir sans solde suffisant ne debite rien, leve la tenue et le dit', async () => {
  const bon = await carte(10000)
  const t1 = await tentative(10000)
  const t2 = await tentative(10000)
  await tenir(bon, t1, 10000, { expire: new Date(Date.now() - 2 * 3600000).toISOString() })
  await tenir(bon, t2, 10000)
  assert.equal((await convertir(t2)).ok, true)
  const j = await convertir(t1)
  assert.equal(j.ok, false)
  assert.equal(j.raison, 'bon_insuffisant')
  assert.equal((await etat(bon)).balance_cents, 0)
  assert.deepEqual((await tenues(t1)).map(h => h.status), ['levee'])
  assert.deepEqual(await convertir(await tentative(1000)), { ok: false, raison: 'tenue_introuvable' })
})

test('LE TEST QUI COMPTE : payer tout le sejour par la carte debite ET passe la tentative en paid, ensemble', async () => {
  const bon = await carte(15000)
  const t = await tentative(12000)
  await tenir(bon, t, 12000)
  assert.deepEqual(await debiter(bon, t, 12000), { ok: true, montant: 12000, solde: 3000 })
  const a = (await db.query('select status, gift_card_id, gift_card_cents, paid_at is not null p from booking_attempts where id = $1', [t])).rows[0]
  assert.deepEqual(a, { status: 'paid', gift_card_id: bon, gift_card_cents: 12000, p: true })
  assert.deepEqual((await tenues(t)).map(h => h.status), ['levee'], 'la tenue n a plus lieu d etre')
  await leve('select bon_debiter_tentative($1, $2, $3, 12000, true)', [A, bon, t], /bon_insuffisant|bon_tentative_invalide/)
})

test('payer tout par la carte : refus sans RIEN ecrire si le solde ou le montant ne collent pas', async () => {
  const bon = await carte(10000)
  const t = await tentative(12000)
  await leve('select bon_debiter_tentative($1, $2, $3, 12000, true)', [A, bon, t], /bon_insuffisant/)
  await leve('select bon_debiter_tentative($1, $2, $3, 8000, true)', [A, bon, t], /bon_tentative_invalide/)
  assert.equal((await etat(bon)).balance_cents, 10000, 'la transaction est annulee : rien n est debite')
  assert.equal((await db.query('select status from booking_attempts where id = $1', [t])).rows[0].status, 'pending')
  const n = (await db.query(`select count(*)::int n from gift_card_movements where gift_card_id = $1 and kind = 'utilisation'`, [bon])).rows[0].n
  assert.equal(n, 0)
})

test('une seule utilisation par tentative, quel que soit le chemin', async () => {
  const bon = await carte(30000)
  const t = await tentative(10000)
  await tenir(bon, t, 10000)
  await convertir(t)
  await leve(`insert into gift_card_movements (gift_card_id, user_id, kind, amount_cents, balance_after_cents, booking_attempt_id, actor)
    values ($1, $2, 'utilisation', -1, 1, $3, 'test')`, [bon, A, t], /duplicate|unique/)
})

test('LE TEST QUI COMPTE : re-crediter rend l utilisation une fois, reactive la carte et la prolonge (D12)', async () => {
  const bon = await carte(10000)
  await db.query('update gift_cards set expires_on = $1 where id = $2', [jour(20), bon])
  const t = await tentative(10000)
  await tenir(bon, t, 10000)
  await convertir(t)
  assert.equal((await etat(bon)).status, 'spent')
  const j = await recrediter(t, 'annulation_politique')
  assert.equal(j.applique, 10000)
  assert.equal(j.prolongee, true)
  const e = await etat(bon)
  assert.equal(e.balance_cents, 10000)
  assert.equal(e.status, 'active')
  assert.ok(e.fin > jour(80), `fin repoussee a aujourd hui + 3 mois (${e.fin})`)
  assert.deepEqual(await recrediter(t, 'echec_crs'), { applique: 0, deja: true }, 'unique par tentative')
  const r = (await db.query(`select corrige_movement_id is not null c, reason from gift_card_movements where booking_attempt_id = $1 and kind = 'recredit'`, [t])).rows
  assert.deepEqual(r, [{ c: true, reason: 'annulation_politique' }])
})

test('re-crediter : une fin lointaine ne bouge pas ; une carte annulee ne recoit rien et sonne', async () => {
  const bon = await carte(10000)
  const fin = (await etat(bon)).fin
  const t = await tentative(5000)
  await tenir(bon, t, 5000)
  await convertir(t)
  const j = await recrediter(t)
  assert.equal(j.prolongee, false)
  assert.equal((await etat(bon)).fin, fin)
  const annulee = await carte(10000)
  const t2 = await tentative(5000)
  await tenir(annulee, t2, 5000)
  await convertir(t2)
  await db.query(`update gift_cards set status = 'cancelled' where id = $1`, [annulee])
  assert.deepEqual(await recrediter(t2), { applique: 0, alarme: true, raison: 'bon_annule' })
  assert.deepEqual(await recrediter(await tentative(100)), { applique: 0, raison: 'aucune_utilisation' })
  await leve(`select bon_recrediter($1, $2, 'manuel', 'x')`, [A, t2], /bon_motif_invalide/)
})

test('lever la tenue : sans effet sur une tenue convertie, ni sur un autre compte', async () => {
  const bon = await carte(10000)
  const t = await tentative(5000)
  await tenir(bon, t, 5000)
  assert.equal((await db.query('select bon_lever_tenue($1, $2) n', [B, t])).rows[0].n, 0)
  assert.equal((await db.query('select bon_lever_tenue($1, $2) n', [A, t])).rows[0].n, 1)
  const t2 = await tentative(5000)
  await tenir(bon, t2, 5000)
  await convertir(t2)
  assert.equal((await db.query('select bon_lever_tenue($1, $2) n', [A, t2])).rows[0].n, 0)
})

test('le solde de chaque carte est la somme de son journal', async () => {
  const r = await db.query(`select g.id, g.balance_cents b,
    (select coalesce(sum(amount_cents), 0) from gift_card_movements m where m.gift_card_id = g.id)::int j from gift_cards g`)
  assert.ok(r.rows.length >= 10)
  for (const x of r.rows) assert.equal(x.b, x.j, `carte ${x.id}`)
})

test('anon et authenticated n ont ni les tables ni les fonctions de B1', async () => {
  const r = (await db.query(`select
    has_function_privilege('anon', 'bon_tenir(uuid, uuid, uuid, integer, timestamptz, boolean)', 'execute') a,
    has_function_privilege('authenticated', 'bon_debiter_tentative(uuid, uuid, uuid, integer, boolean)', 'execute') b,
    has_function_privilege('anon', 'bon_recrediter(uuid, uuid, text, text)', 'execute') c,
    has_table_privilege('anon', 'gift_card_holds', 'select') d,
    has_table_privilege('authenticated', 'gift_card_code_checks', 'insert') e`)).rows[0]
  assert.deepEqual(r, { a: false, b: false, c: false, d: false, e: false })
})

test('la part carte d une tentative est bornee par son montant', async () => {
  const bon = await carte(10000)
  const t = await tentative(5000)
  await leve('update booking_attempts set gift_card_id = $1, gift_card_cents = 6000 where id = $2', [bon, t], /booking_attempts_carte_cadeau/)
  await leve('update booking_attempts set gift_card_cents = 100 where id = $1', [t], /booking_attempts_carte_cadeau/)
})
