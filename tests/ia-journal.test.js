// tests/ia-journal.test.js — le journal unique des appels IA (lib/ia/journal.js,
// spec docs/specs/spec-journal-ia.md) : une ligne par appel, succes comme echec,
// avec le contexte pose par l'appelant ; le cout ; et le journal ne casse
// jamais l'appel.

const test = require('node:test')
const assert = require('node:assert/strict')
const { envelopper, avecContexteIA, ligneDAppel, coutUsd } = require('../lib/ia/journal')

const USAGE = { input_tokens: 1000, output_tokens: 200, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 }
const REPONSE = { model: 'claude-haiku-4-5-20251001', usage: USAGE, stop_reason: 'end_turn', content: [{ type: 'text', text: 'ok' }] }

function baseFactice ({ insertion = async () => ({ error: null }) } = {}) {
  const lignes = []
  return { lignes, from (t) { return { insert: async (l) => { lignes.push({ table: t, ...l }); return insertion(l) } } } }
}
const clientFactice = (create) => ({ messages: { create }, autre: 'garde' })

test('LE TEST QUI COMPTE : un appel reussi ecrit UNE ligne — fonction, compte, bien, sejour, modele servi, tokens, cout', async () => {
  const sb = baseFactice()
  let t = 1000
  const client = envelopper(clientFactice(async () => { t += 250; return REPONSE }), { sb, horloge: () => t })
  const r = await avecContexteIA({ userId: 'u1', propertyId: '209413' }, () =>
    avecContexteIA({ fonction: 'avis_proprete', bookingId: 'b9' }, () => client.messages.create({ model: 'claude-haiku-4-5', messages: [{ role: 'user', content: 'SECRET DU PROMPT' }] })))
  assert.equal(r, REPONSE, 'la reponse passe intacte')
  assert.equal(sb.lignes.length, 1)
  const l = sb.lignes[0]
  assert.equal(l.table, 'ia_appels')
  assert.deepEqual({ fonction: l.fonction, user_id: l.user_id, property_id: l.property_id, booking_id: l.booking_id, modele: l.modele },
    { fonction: 'avis_proprete', user_id: 'u1', property_id: '209413', booking_id: 'b9', modele: 'claude-haiku-4-5-20251001' })
  assert.deepEqual([l.input_tokens, l.output_tokens, l.cout_usd, l.duree_ms, l.ok, l.erreur], [1000, 200, 0.002, 250, true, null])
  assert.ok(!JSON.stringify(sb.lignes).includes('SECRET DU PROMPT'), 'jamais le texte envoye')
})

test('LE TEST QUI COMPTE : un echec ecrit sa ligne (ok=false), previent la facturation, et RELANCE l erreur telle quelle', async () => {
  const sb = baseFactice()
  const vus = []
  const erreur = Object.assign(new Error('Your credit balance is too low'), { status: 400 })
  const client = envelopper(clientFactice(async () => { throw erreur }), { sb, surErreur: async (e) => { vus.push(e) } })
  await assert.rejects(avecContexteIA({ fonction: 'guestflow', userId: 'u1' }, () => client.messages.create({ model: 'claude-sonnet-5-5' })), e => e === erreur)
  assert.deepEqual(vus, [erreur])
  const l = sb.lignes[0]
  assert.deepEqual([l.fonction, l.ok, l.modele, l.cout_usd, l.input_tokens], ['guestflow', false, 'claude-sonnet-5-5', null, null])
  assert.match(l.erreur, /credit balance/)
})

test('un appel SANS contexte est journalise quand meme, sous « inconnue »', async () => {
  const sb = baseFactice()
  await envelopper(clientFactice(async () => REPONSE), { sb }).messages.create({})
  assert.equal(sb.lignes[0].fonction, 'inconnue')
  assert.equal(sb.lignes[0].user_id, null)
})

test('le journal ne casse JAMAIS l appel : insertion en erreur, insertion qui leve, surErreur qui leve', async () => {
  const enErreur = envelopper(clientFactice(async () => REPONSE), { sb: baseFactice({ insertion: async () => ({ error: { message: 'relation "ia_appels" does not exist' } }) }) })
  assert.equal(await enErreur.messages.create({}), REPONSE)
  const quiLeve = envelopper(clientFactice(async () => REPONSE), { sb: baseFactice({ insertion: async () => { throw new Error('reseau') } }) })
  assert.equal(await quiLeve.messages.create({}), REPONSE)
  const erreur = new Error('panne')
  const surErreurLeve = envelopper(clientFactice(async () => { throw erreur }), { sb: baseFactice(), surErreur: async () => { throw new Error('brevo') } })
  await assert.rejects(surErreurLeve.messages.create({}), e => e === erreur, 'c est l erreur de l appel qui remonte')
})

test('l enveloppe ne touche que messages.create', async () => {
  const c = envelopper(clientFactice(async () => REPONSE), { sb: baseFactice() })
  assert.equal(c.autre, 'garde')
})

test('les contextes s emboitent : une valeur absente n efface pas celle du parent, et rien ne fuit hors du bloc', async () => {
  await avecContexteIA({ userId: 'u1', propertyId: 'p1' }, async () => {
    await avecContexteIA({ fonction: 'x', propertyId: null }, async () => {
      const l = ligneDAppel({ contexte: require('../lib/ia/journal').contexteIA() })
      assert.deepEqual([l.user_id, l.property_id, l.fonction], ['u1', 'p1', 'x'])
    })
  })
  assert.deepEqual(require('../lib/ia/journal').contexteIA(), {})
})

test('le cout : Haiku 4.5 et Sonnet 5.5 au tarif releve le 17 decembre 2026, cache compris ; un modele non tarife n a pas de cout (null, jamais 0)', () => {
  assert.equal(coutUsd('claude-haiku-4-5-20251001', { input_tokens: 1e6, output_tokens: 1e6 }), 6)
  // La lecture du cache de Sonnet 5.5 est a 0,05 x l'entree : 0,10 $, pas 0,20 $.
  assert.equal(coutUsd('claude-sonnet-5-5', { input_tokens: 1e6, output_tokens: 1e6, cache_read_input_tokens: 1e6, cache_creation_input_tokens: 1e6 }), 2 + 10 + 0.1 + 2.5)
  assert.equal(coutUsd('claude-opus-5-5', { input_tokens: 10 }), null)
  assert.equal(ligneDAppel({ reponse: { model: 'claude-opus-5-5', usage: { input_tokens: 10 } } }).cout_usd, null)
})

// ⚠ Haiku 5.5, le modele d'HoteSmart depuis le 21 novembre 2026 : absent de la
// grille, chaque appel aurait un cout `null` — tout le journal deviendrait muet.
// Et il a DEUX grilles : au-dela de 100 000 tokens de prompt (entree + cache),
// toute la requete passe au tarif long.
test('le cout : Haiku 5.5 a sa grille courte, et au-dela de 100 000 tokens de prompt toute la requete passe a la grille longue', () => {
  assert.equal(coutUsd('claude-haiku-5-5', { input_tokens: 1000, output_tokens: 1000 }), (1000 * 0.10 + 1000 * 0.50) / 1e6)
  assert.equal(coutUsd('claude-haiku-5-5', { input_tokens: 10000, output_tokens: 0, cache_read_input_tokens: 10000, cache_creation_input_tokens: 10000 }),
    Math.round((10000 * 0.10 + 10000 * 0.01 + 10000 * 0.125)) / 1e6)
  // 100 000 pile : encore la grille courte ; un de plus, la longue — cache lu compris.
  assert.equal(coutUsd('claude-haiku-5-5', { input_tokens: 100000, output_tokens: 1000 }), (100000 * 0.10 + 1000 * 0.50) / 1e6)
  assert.equal(coutUsd('claude-haiku-5-5', { input_tokens: 60000, cache_read_input_tokens: 40001, output_tokens: 1000 }),
    Math.round(60000 * 0.50 + 40001 * 0.05 + 1000 * 2.50) / 1e6)
  assert.equal(ligneDAppel({ reponse: { model: 'claude-haiku-5-5', usage: { input_tokens: 2000, output_tokens: 300 } } }).cout_usd, (2000 * 0.10 + 300 * 0.50) / 1e6)
})

test('une erreur est tronquee a 300 caracteres, et une cle n y passe jamais (revue de 3a9c75d)', () => {
  assert.equal(ligneDAppel({ erreur: new Error('x'.repeat(1000)) }).erreur.length, 300)
  const l = ligneDAppel({ erreur: new Error('invalid x-api-key sk-ant-api03-ABCDEFGHIJKLMNOP') })
  assert.doesNotMatch(l.erreur, /ABCDEFGHIJ/)
  assert.match(l.erreur, /<masque>/)
})

test('une ecriture LENTE ne fait pas pendre l appel : au-dela du delai, la reponse part (revue de 3a9c75d)', async () => {
  const { noterAppelIA } = require('../lib/ia/journal')
  const lente = { from: () => ({ insert: () => new Promise(() => {}) }) }
  const debut = Date.now()
  await noterAppelIA(lente, { fonction: 'x', ok: true }, { delaiMs: 30 })
  assert.ok(Date.now() - debut < 1000, 'rendu apres le delai, pas pendu')
})

test('l\'enveloppe transmet les OPTIONS de l\'appel (limite de duree, relances) — chantier traduction, review 2 constat 6', async () => {
  // Une reecriture en `valeur.call(m, args[0])` supprimerait en silence la
  // limite de 8 s des messages traduits (lib/messages/langue-voyageur.js).
  let vu = null
  const client = envelopper(clientFactice(async (params, opts) => { vu = opts; return REPONSE }), { sb: baseFactice() })
  await client.messages.create({ model: 'm' }, { timeout: 8000, maxRetries: 0 })
  assert.deepEqual(vu, { timeout: 8000, maxRetries: 0 })
})
