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
  create table public.profiles (
    id uuid primary key, account_user_id uuid, first_name text, last_name text);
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
  await db.query(`insert into profiles values ($1, $2, 'Lena', 'Lou'), ($3, $2, 'Tiphaine', null)`, [LENA, A, TIPH])
})

test('le controle ECHOUE sur une base qui n a pas recu la migration', async () => {
  await assert.rejects(db.query(CONTROLE))
})

test('la migration s applique, se REJOUE, et son controle rend 7 lignes ok', async () => {
  await db.exec(MIGRATION)
  await db.exec(MIGRATION)
  const r = await db.query(CONTROLE)
  assert.equal(r.rows.length, 7)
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

test('un lien juste est STABLE : un second passage ne le touche pas', async () => {
  const m = await menage('2027-01-01', { bien: 'FIXE' })
  const a = await avis('2027-01-10', { bien: 'FIXE' })
  await rattacher()
  assert.equal(await menageDe(a), m)
  assert.equal(await rattacher(), 0)
  assert.equal(await menageDe(a), m)
})

test('un menage ANNULE apres coup : le lien est defait et repris sur le bon (constat 1 de la revue)', async () => {
  // Le depart du voyageur precedent avance : la sync annule M1 et cree M2 plus tot.
  const m1 = await menage('2027-05-10', { bien: 'BOUGE', provider: LENA })
  const a = await avis('2027-05-10', { bien: 'BOUGE' })
  await rattacher()
  assert.equal(await menageDe(a), m1)
  await db.query("update menages set status = 'cancelled' where id = $1", [m1])
  const m2 = await menage('2027-05-08', { bien: 'BOUGE', provider: TIPH })
  assert.equal(await rattacher(), 1)
  assert.equal(await menageDe(a), m2)
})

test('un menage PLUS PROCHE de l arrivee apparu apres coup : le lien le suit', async () => {
  const ancien = await menage('2027-06-01', { bien: 'PROCHE' })
  const a = await avis('2027-06-10', { bien: 'PROCHE' })
  await rattacher()
  assert.equal(await menageDe(a), ancien)
  const proche = await menage('2027-06-05', { bien: 'PROCHE' })
  await rattacher()
  assert.equal(await menageDe(a), proche)
})

test('un second menage valide LE MEME JOUR : le lien est defait, l avis redevient non rattache', async () => {
  const m = await menage('2027-07-01', { bien: 'DOUBLE' })
  const a = await avis('2027-07-02', { bien: 'DOUBLE' })
  await rattacher()
  assert.equal(await menageDe(a), m)
  await menage('2027-07-01', { bien: 'DOUBLE' })
  await rattacher()
  assert.equal(await menageDe(a), null)
})

test('un lien pose A LA MAIN vers un autre compte ou un autre menage est repris', async () => {
  const bon = await menage('2027-08-01', { bien: 'MAIN' })
  const ailleurs = await menage('2027-08-01', { user: B, bien: 'MAIN' })
  const vieux = await menage('2027-07-20', { bien: 'MAIN' })
  const a = await avis('2027-08-03', { bien: 'MAIN' })
  const b = await avis('2027-08-04', { bien: 'MAIN' })
  await db.query('update ota_reviews set menage_id = $1 where id = $2', [ailleurs, a])
  await db.query('update ota_reviews set menage_id = $1 where id = $2', [vieux, b])
  await rattacher()
  assert.equal(await menageDe(a), bon)
  assert.equal(await menageDe(b), bon)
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

// ─── La carte de la page Avis : la MÊME règle, une lecture par page ─────────
// ⚠ Décision de Thierry du 6 décembre 2026 : « l'avis propreté compte pour la
// personne qui a fait le ménage avant l'arrivée du locataire, point. » La carte
// nomme donc la personne du ménage PRÉPARÉ, par la même fonction que le writer.
const preparateurs = async (user, sejours) =>
  (await db.query('select reservation, prestataire, prenom, nom from public.preparateurs_des_sejours($1, $2::jsonb) order by reservation',
    [user, JSON.stringify(sejours)])).rows

test('la carte nomme la personne du menage qui a PREPARE le sejour, pas celle du depart', async () => {
  await menage('2027-09-01', { bien: 'CARTE', provider: LENA })          // prepare l'arrivee du 3
  await menage('2027-09-06', { bien: 'CARTE', provider: TIPH })          // le depart de ce voyageur
  assert.deepStrictEqual(await preparateurs(A, [{ booking_id: 'BK', bien: 'CARTE', arrivee: '2027-09-03' }]),
    [{ reservation: 'BK', prestataire: LENA, prenom: 'Lena', nom: 'Lou' }])
})

test('la carte : rien pour un sejour sans arrivee, ambigu, sans personne, ou d un autre compte', async () => {
  await menage('2027-10-01', { bien: 'VIDE', provider: null })
  await menage('2027-10-05', { bien: 'AMBI', provider: LENA })
  await menage('2027-10-05', { bien: 'AMBI', provider: TIPH })
  await menage('2027-10-01', { bien: 'AUTRUI', provider: LENA })
  const r = await preparateurs(B, [{ booking_id: 'X1', bien: 'AUTRUI', arrivee: '2027-10-02' }])
  assert.deepStrictEqual(r, [], 'p_user d un autre compte : rien du mien')
  assert.deepStrictEqual(await preparateurs(A, [
    { booking_id: 'S1', bien: 'VIDE', arrivee: '2027-10-02' },
    { booking_id: 'S2', bien: 'AMBI', arrivee: '2027-10-06' },
    { booking_id: 'S3', bien: 'AUTRUI', arrivee: null },
    { booking_id: 'S4', bien: 'AUTRUI', arrivee: '2027-10-02' }
  ]), [{ reservation: 'S4', prestataire: LENA, prenom: 'Lena', nom: 'Lou' }])
})

test('la carte et le compteur disent la MEME personne : le lien pose egale la lecture', async () => {
  await menage('2027-11-01', { bien: 'PAREIL', provider: LENA })
  const a = await avis('2027-11-02', { bien: 'PAREIL' })
  await rattacher()
  const lien = (await db.query('select m.provider_id from ota_reviews r join menages m on m.id = r.menage_id where r.id = $1', [a])).rows[0].provider_id
  const carte = (await preparateurs(A, [{ booking_id: 'P', bien: 'PAREIL', arrivee: '2027-11-02' }]))[0].prestataire
  assert.equal(lien, carte)
})

test('la carte : le profil d un AUTRE compte ne donne pas de nom', async () => {
  const INTRUS = '55555555-5555-4555-8555-555555555555'
  await db.query(`insert into profiles values ($1, $2, 'Intruse', null)`, [INTRUS, B])
  await menage('2028-01-01', { bien: 'PROFIL', provider: INTRUS })
  assert.deepStrictEqual(await preparateurs(A, [{ booking_id: 'Z', bien: 'PROFIL', arrivee: '2028-01-02' }]), [])
})

test('une date d arrivee INVALIDE fait lever la lecture entiere : le serveur doit la filtrer avant', async () => {
  // Constat 5 de la seconde revue, mesure ici : c'est pour cela que api/avis.js
  // ecarte toute date qui ne fait pas l'aller-retour.
  await assert.rejects(preparateurs(A, [{ booking_id: 'M', bien: 'CARTE', arrivee: '2026-13-01' }]))
})
