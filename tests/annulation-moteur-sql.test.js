// tests/annulation-moteur-sql.test.js
// Spec : docs/specs/spec-annuler-rembourser.md §6
//
// La migration est appliquee a un VRAI Postgres (PGlite, embarque, aucun
// reseau), deux fois (rejouable), puis son controle est rejoue et sa contrainte
// eprouvee. Seul le minimum de `booking_attempts` est cree.

const test = require('node:test')
const assert = require('node:assert')
const fs = require('node:fs')
const path = require('node:path')

const lire = f => fs.readFileSync(path.join(__dirname, '..', 'migrations', f), 'utf8')
const MIGRATION = lire('2026-12-04-annulation-moteur.sql')
const CONTROLE = lire('2026-12-04-controle-annulation-moteur.sql')

let db
const leve = async (sql, params, motif) => {
  await assert.rejects(db.query(sql, params), e => { assert.match(e.message, motif); return true })
}

test.before(async () => {
  const { PGlite } = await import('@electric-sql/pglite')
  db = new PGlite()
  await db.exec(`create table public.booking_attempts (id uuid primary key default gen_random_uuid(), status text,
    amount_cents integer not null default 12000);`)
  await db.exec(MIGRATION)
  await db.exec(MIGRATION)   // REJOUABLE
})

test('le controle rend 3 lignes ok a l\'application', async () => {
  const r = await db.query(CONTROLE)
  assert.strictEqual(r.rows.length, 3)
  for (const l of r.rows) assert.strictEqual(l.ok, true, `${l.controle} : ${l.detail}`)
})

test('le controle est FAUX sans la migration (il ne prouve pas une absence)', async () => {
  const { PGlite } = await import('@electric-sql/pglite')
  const vide = new PGlite()
  await vide.exec('create table public.booking_attempts (id uuid primary key default gen_random_uuid());')
  // Une colonne absente fait ECHOUER la ligne 3 : le controle ne rend alors
  // aucun vert, ce qui est le but. Rendu, il doit dire faux.
  let r = null
  try { r = await vide.query(CONTROLE) } catch (e) { assert.match(e.message, /refund_status/) }
  if (r) assert.ok(r.rows.some(l => l.ok === false))
})

test('la contrainte : montant positif, statut connu, statut toujours date', async () => {
  const { rows: [{ id }] } = await db.query(`insert into booking_attempts (status) values ('booked') returning id`)
  await db.query(`update booking_attempts set cancelled_at = now(), refund_cents = 7000,
    refund_status = 'annulation_en_cours' where id = $1`, [id])
  for (const st of ['remboursement_en_cours', 'fait', 'echec', 'aucun']) {
    await db.query('update booking_attempts set refund_status = $2 where id = $1', [id, st])
  }
  await leve('update booking_attempts set refund_cents = -1 where id = $1', [id], /booking_attempts_annulation/)
  await leve('update booking_attempts set refund_base_cents = -1 where id = $1', [id], /booking_attempts_annulation/)
  await db.query('update booking_attempts set refund_base_cents = 2000, refund_updated_at = now() where id = $1', [id])
  await leve(`update booking_attempts set refund_status = 'rembourse' where id = $1`, [id], /booking_attempts_annulation/)
  await leve('update booking_attempts set cancelled_at = null where id = $1', [id], /booking_attempts_annulation/)
  // Le geste RENDU (canal en echec) : tout a null ensemble, c'est permis.
  await db.query(`update booking_attempts set cancelled_at = null, cancelled_by = null, refund_cents = null,
    refund_base_cents = null, refund_status = null, refund_error = null, refund_updated_at = null where id = $1`, [id])
})
