// tests/reponse-hote.test.js — les règles pures de la dette 166 (« la réponse
// de l'hôte ferme tout », spec info-manquante-reponse-hote §2 A).
// Dates figées : le module ne lit jamais l'horloge.

const test = require('node:test')
const assert = require('node:assert/strict')
const R = require('../lib/guestflow/reponse-hote')

const T = (min) => new Date(Date.parse('2026-11-23T16:00:00Z') + min * 60000).toISOString()

test('derniereReponseHote : seul « host » compte, dans les deux formes du depot', () => {
  // Le fil du cron : { source, time }.
  assert.equal(R.derniereReponseHote([
    { source: 'guest', time: T(0) }, { source: 'host', time: T(5) }, { source: 'ai', time: T(9) }, { source: 'auto', time: T(10) }
  ]), Date.parse(T(5)))
  // Les lignes de `messages` : { sender, direction, sent_at }.
  assert.equal(R.derniereReponseHote([
    { sender: 'host', direction: 'outbound', sent_at: T(3) },
    { sender: 'host', direction: 'outbound', sent_at: T(7) },
    { sender: 'host', direction: 'inbound', sent_at: T(9) }
  ]), Date.parse(T(7)))
  assert.equal(R.derniereReponseHote([{ source: 'ai', time: T(1) }]), null)
  assert.equal(R.derniereReponseHote(null), null)
  assert.equal(R.derniereReponseHote([{ source: 'host', time: 'pas une date' }]), null)
})

test('dernierMessageVoyageur : le plus recent message « guest » du fil d origine, sinon la date de la tache', () => {
  assert.equal(R.dernierMessageVoyageur({ source_thread: [
    { source: 'guest', time: T(0) }, { source: 'host', time: T(5) }, { source: 'guest', time: T(8) }
  ], created_at: T(20) }), Date.parse(T(8)))
  assert.equal(R.dernierMessageVoyageur({ source_thread: [], created_at: T(20) }), Date.parse(T(20)))
  assert.equal(R.dernierMessageVoyageur({ created_at: T(20) }), Date.parse(T(20)))
  assert.equal(R.dernierMessageVoyageur({}), null)
})

test('propositionDepassee : seulement si l hote a repondu APRES le dernier message du voyageur', () => {
  const t = { source_thread: [{ source: 'guest', time: T(10) }], created_at: T(12) }
  assert.equal(R.propositionDepassee(t, Date.parse(T(11))), true)
  assert.equal(R.propositionDepassee(t, Date.parse(T(10))), false, 'au meme instant : pas apres')
  assert.equal(R.propositionDepassee(t, Date.parse(T(9))), false)
  assert.equal(R.propositionDepassee(t, null), false)
  assert.equal(R.propositionDepassee(t, undefined), false)
})

test('questionRepondue : une tache creee AVANT la reponse de l hote (spec A1 : `created_at`)', () => {
  assert.equal(R.questionRepondue({ created_at: T(0) }, Date.parse(T(5))), true)
  assert.equal(R.questionRepondue({ created_at: T(5) }, Date.parse(T(5))), false)
  assert.equal(R.questionRepondue({ created_at: T(6) }, Date.parse(T(5))), false)
  assert.equal(R.questionRepondue({}, Date.parse(T(5))), false)
  assert.equal(R.questionRepondue({ created_at: T(0) }, null), false)
})

test('LE TEST QUI COMPTE (review 1, constat 1) : l hote repond AVANT que le cron cree la tache — la question est close quand meme', () => {
  // Question du voyageur 16:47, reponse dans l appli 16:49 (importee plus tard),
  // tache creee par le cron 16:50 sans la voir.
  const t = { created_at: T(50), source_thread: [{ source: 'guest', time: T(47) }] }
  assert.equal(R.questionRepondue(t, Date.parse(T(49))), true)
})

test('LE TEST QUI COMPTE (review 1, constat 1) : le cas du §0 — un « d accord » plie dans la tache APRES la reponse ne la garde pas ouverte', () => {
  // Tache creee 16:50, reponse 16:57, « d accord » 16:57:34 plie dedans a 17:00.
  const t = { created_at: T(50), source_thread: [{ source: 'guest', time: T(47) }, { source: 'guest', time: T(57.5) }] }
  assert.equal(R.questionRepondue(t, Date.parse(T(57))), true)
})

test('questionRepondue : une question posee APRES la reponse, dans une tache creee apres elle, reste ouverte', () => {
  const t = { created_at: T(70), source_thread: [{ source: 'guest', time: T(65) }] }
  assert.equal(R.questionRepondue(t, Date.parse(T(60))), false)
})

test('dette 176 : filSansReservation reconnait le pseudo-fil sous toutes ses formes, et rien d autre', () => {
  const { filSansReservation, FIL_SANS_RESERVATION } = require('../lib/guestflow/reponse-hote')
  assert.equal(FIL_SANS_RESERVATION, 'unknown', 'la cle que le cron donne aux messages sans reservation')
  for (const id of ['unknown', '', null, undefined]) assert.equal(filSansReservation(id), true, JSON.stringify(id))
  for (const id of ['BK1', 'STG-RECETTE-GARDE-1', 0, 'Unknown-1', 'unknownX']) assert.equal(filSansReservation(id), false, JSON.stringify(id))
})

test('dette 176 : la cle du pseudo-fil du cron est bien celle de la regle (pas de seconde copie qui divergerait)', () => {
  const src = require('node:fs').readFileSync(require.resolve('../lib/cron-classify.js'), 'utf8')
  assert.match(src, /const bid = m\.bookingId \|\| 'unknown'/, 'le cron range les messages sans reservation sous « unknown »')
})
