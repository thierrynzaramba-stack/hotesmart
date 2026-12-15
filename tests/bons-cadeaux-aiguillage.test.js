// tests/bons-cadeaux-aiguillage.test.js
// Spec : docs/specs/spec-bons-cadeaux.md §3.8, §3.11 — KB : docs/kb/bons-cadeaux.md
//
// L'AIGUILLAGE DU WEBHOOK DE PAIEMENT, eprouve en appelant `traiter` pour de
// vrai (pas en lisant la source). Ce qu'on prouve :
//   - un evenement du MOTEUR passe meme si le module des bons ne se charge pas ;
//   - une Session de bon va au module des bons, jamais aux tentatives ;
//   - un remboursement va au bon SEULEMENT si sa Charge porte la marque du bon ;
//   - un lien de paiement Stripe de l'hote n'est pas un « orphelin ».

const test = require('node:test')
const assert = require('node:assert')
const Module = require('node:module')

process.env.SUPABASE_URL = 'http://localhost'
process.env.SUPABASE_SERVICE_KEY = 'test'

const A = '11111111-1111-4111-8111-111111111111'
const etat = { tentative: null, requetes: [], alertes: [], rpcs: [] }

function constructeur (table) {
  const r = { table, op: 'select', filtres: [], charge: null }
  const fin = () => {
    etat.requetes.push(r)
    if (table === 'booking_attempts' && r.op === 'select') {
      // ⚠ LE FILTRE EST APPLIQUE (review 3 du lot B1, constat 1) : le webhook
      // retrouve la tentative PAR sa Session ou son PaymentIntent. Un double
      // qui la rendait quoi qu'on demande laissait passer une alarme inerte.
      const t = etat.tentative
      const trouve = t && r.filtres.every(([k, v]) => !['checkout_session_id', 'payment_intent_id'].includes(k) || t[k] === v)
      return Promise.resolve({ data: trouve ? t : null, error: null })
    }
    if (table === 'booking_attempts' && r.op === 'update') return Promise.resolve({ data: [{ id: 't1' }], error: null })
    if (table === 'properties') return Promise.resolve({ data: { name: 'La bulle', provider_property_id: 'P1' }, error: null })
    return Promise.resolve({ data: [], error: null })
  }
  const q = {
    select () { return q }, update (c) { r.op = 'update'; r.charge = c; return q }, delete () { r.op = 'delete'; return q },
    insert (c) { r.op = 'insert'; r.charge = c; return q },
    eq (k, v) { r.filtres.push([k, v]); return q }, in (k, v) { r.filtres.push([k, v]); return q },
    gt () { return q }, maybeSingle () { return fin() }, then (a, b) { return fin().then(a, b) }
  }
  return q
}

const origine = Module._load
Module._load = function (d) {
  if (d === '@supabase/supabase-js') return { createClient: () => ({ from: constructeur, rpc: async (nom, args) => { etat.rpcs.push({ nom, args }); return { data: 1, error: null } } }) }
  if (d === 'stripe') return class { }
  if (d === '../lib/founder-notify') {
    return { reportIncident: async (type, o) => { etat.alertes.push({ type, ...o }) } }
  }
  return origine.apply(this, arguments)
}
const webhook = require('../api/book-webhook')
Module._load = origine

const HOTE = { user_id: A }
const evt = (type, objet) => ({ type, data: { object: objet } })
function remise () { etat.tentative = null; etat.requetes = []; etat.alertes = []; etat.rpcs = [] }

test('LE TEST QUI COMPTE : le moteur passe quand le module des bons ne se CHARGE PAS', async () => {
  remise()
  const vrai = webhook._chargerModuleBon
  webhook._chargerModuleBon = () => { throw new Error('module casse') }
  try {
    etat.tentative = { id: 't1', user_id: A, status: 'pending', property_id: 'u1', arrival: '2027-01-10', departure: '2027-01-12', checkout_session_id: 'cs_moteur' }
    await webhook.traiter(evt('checkout.session.expired', { id: 'cs_moteur', metadata: { source: 'hotesmart-engine' } }), HOTE)
    const maj = etat.requetes.find(r => r.table === 'booking_attempts' && r.op === 'update')
    assert.equal(maj && maj.charge.status, 'expired', 'la tentative du moteur est traitee')
    const liberation = etat.requetes.find(r => r.table === 'write_locks' && r.op === 'delete')
    assert.ok(liberation, 'ses nuits sont rendues')
  } finally {
    webhook._chargerModuleBon = vrai
  }
})

test('une Session de BON va au module des bons, jamais aux tentatives', async () => {
  remise()
  const vrai = webhook._chargerModuleBon
  const recus = []
  webhook._chargerModuleBon = () => ({ traiter: async (e, h) => { recus.push([e.type, h.user_id]); return { bon: 'b1' } } })
  try {
    await webhook.traiter(evt('checkout.session.completed', { id: 'cs_bon', payment_status: 'paid', metadata: { source: 'hotesmart-bon' } }), HOTE)
    assert.deepEqual(recus, [['checkout.session.completed', A]])
    assert.equal(etat.requetes.filter(r => r.table === 'booking_attempts').length, 0, 'aucune lecture des tentatives')
    assert.equal(etat.alertes.length, 0, 'aucun « paiement orphelin »')
  } finally {
    webhook._chargerModuleBon = vrai
  }
})

test('module des bons casse : 500 (Stripe rejouera) ET alerte', async () => {
  remise()
  const vrai = webhook._chargerModuleBon
  webhook._chargerModuleBon = () => { throw new Error('module casse') }
  try {
    await assert.rejects(webhook.traiter(evt('checkout.session.completed', { id: 'cs_bon', metadata: { source: 'hotesmart-bon' } }), HOTE))
    assert.equal(etat.alertes[0].type, 'bon_module_indisponible')
  } finally {
    webhook._chargerModuleBon = vrai
  }
})

test('review 3.3 : une erreur du module que RIEN n a signalee sonne, puis 500', async () => {
  remise()
  const vrai = webhook._chargerModuleBon
  webhook._chargerModuleBon = () => ({ traiter: async () => { throw new Error('base en panne') } })
  try {
    await assert.rejects(webhook.traiter(evt('charge.refunded', { id: 'ch_9', payment_intent: 'pi_9', metadata: { source: 'hotesmart-bon' } }), HOTE), /base en panne/)
    assert.equal(etat.alertes.length, 1)
    assert.equal(etat.alertes[0].type, 'bon_evenement_en_echec')
    assert.equal(etat.alertes[0].cle, 'bon:ch_9', 'une alerte par evenement, pas une par heure')
    assert.ok(require('../lib/founder-notify.js').LABELS.bon_evenement_en_echec, 'libelle present')
  } finally {
    webhook._chargerModuleBon = vrai
  }
})

test('review 3.3 : une erreur DEJA signalee, ou un rejeu VOULU, ne sonne pas deux fois', async () => {
  const vrai = webhook._chargerModuleBon
  try {
    for (const drapeau of ['sonne', 'attendu', 'enCours']) {
      remise()
      webhook._chargerModuleBon = () => ({ traiter: async () => { const e = new Error('x'); e[drapeau] = true; throw e } })
      await assert.rejects(webhook.traiter(evt('checkout.session.completed', { id: 'cs_bon', metadata: { source: 'hotesmart-bon' } }), HOTE))
      assert.equal(etat.alertes.length, 0, drapeau)
    }
  } finally {
    webhook._chargerModuleBon = vrai
  }
})

test('charge.refunded d une TENTATIVE reste au moteur, meme partiel', async () => {
  remise()
  const vrai = webhook._chargerModuleBon
  let appele = false
  webhook._chargerModuleBon = () => ({ traiter: async () => { appele = true } })
  try {
    etat.tentative = { id: 't1', user_id: A, status: 'booked', property_id: 'u1', payment_intent_id: 'pi_moteur' }
    await webhook.traiter(evt('charge.refunded', { payment_intent: 'pi_moteur', amount: 24000, amount_refunded: 2000, refunded: false, metadata: { source: 'hotesmart-engine' } }), HOTE)
    assert.equal(appele, false, 'le module des bons n est pas appele')
    assert.equal(etat.requetes.filter(r => r.table === 'booking_attempts' && r.op === 'update').length, 0,
      'le remboursement PARTIEL d une tentative reste ignore, comme avant')
    // Integral : la tentative est cherchee PAR SON PaymentIntent, puis passe remboursee.
    remise()
    etat.tentative = { id: 't1', user_id: A, status: 'booked', property_id: 'u1', arrival: '2027-01-10', departure: '2027-01-12', payment_intent_id: 'pi_moteur' }
    await webhook.traiter(evt('charge.refunded', { payment_intent: 'pi_moteur', amount: 24000, amount_refunded: 24000, refunded: true, metadata: {} }), HOTE)
    const lu = etat.requetes.find(r => r.table === 'booking_attempts' && r.op === 'select')
    assert.deepEqual(lu.filtres, [['payment_intent_id', 'pi_moteur']], 'la recherche porte sur CE PaymentIntent')
    const maj = etat.requetes.find(r => r.table === 'booking_attempts' && r.op === 'update')
    assert.equal(maj && maj.charge.status, 'refunded')
    assert.equal(appele, false)
  } finally {
    webhook._chargerModuleBon = vrai
  }
})

test('LE TEST QUI COMPTE : un remboursement SANS tentative et sans marque de bon suit son chemin d avant', async () => {
  // Review A1, constat 5 : un remboursement du moteur dont le PaymentIntent
  // n'est pas encore ecrit, ou tout autre remboursement du compte de l'hote, ne
  // doit ni passer par le module des bons ni le faire sonner.
  remise()
  const vrai = webhook._chargerModuleBon
  webhook._chargerModuleBon = () => { throw new Error('module casse') }
  try {
    await webhook.traiter(evt('charge.refunded', { payment_intent: 'pi_autre', amount: 9000, amount_refunded: 9000, refunded: true, metadata: {} }), HOTE)
    assert.equal(etat.alertes.length, 0)
  } finally {
    webhook._chargerModuleBon = vrai
  }
})

test('charge.refunded MARQUE bon va au module des bons, sans chercher de tentative', async () => {
  remise()
  const vrai = webhook._chargerModuleBon
  const recus = []
  webhook._chargerModuleBon = () => ({ traiter: async (e) => { recus.push(e.data.object.payment_intent) } })
  try {
    await webhook.traiter(evt('charge.refunded', { payment_intent: 'pi_bon', amount: 15000, amount_refunded: 3000, refunded: false, metadata: { source: 'hotesmart-bon', offer_id: 'o1' } }), HOTE)
    assert.deepEqual(recus, ['pi_bon'], 'un remboursement PARTIEL de bon n est pas ignore')
    assert.equal(etat.requetes.filter(r => r.table === 'booking_attempts').length, 0)
  } finally {
    webhook._chargerModuleBon = vrai
  }
})

test('un lien de paiement Stripe de l hote n est pas un orphelin', async () => {
  remise()
  await webhook.traiter(evt('checkout.session.completed', { id: 'cs_lien', payment_link: 'plink_1', metadata: {} }), HOTE)
  assert.equal(etat.alertes.length, 0, 'aucune alarme : elle eteindrait une heure celle d un vrai orphelin')
})

test('un VRAI orphelin sonne toujours', async () => {
  remise()
  await webhook.traiter(evt('checkout.session.completed', { id: 'cs_x', metadata: {} }), HOTE)
  assert.equal(etat.alertes[0] && etat.alertes[0].type, 'paiement_orphelin')
})

// ─── Lot B1 : la carte cadeau d'un paiement abandonne (spec bons cadeaux §7.1 point 9) ─
test('B1 : une Session du moteur expiree rend la part tenue de la carte, en meme temps que les nuits', async () => {
  remise()
  etat.tentative = { id: 't1', user_id: A, status: 'pending', property_id: 'u1', arrival: '2027-01-10', departure: '2027-01-12', gift_card_id: 'g1', gift_card_cents: 8000, checkout_session_id: 'cs_moteur' }
  await webhook.traiter(evt('checkout.session.expired', { id: 'cs_moteur', metadata: { source: 'hotesmart-engine' } }), HOTE)
  assert.deepEqual(etat.rpcs, [{ nom: 'bon_lever_tenue', args: { p_user: A, p_tentative: 't1' } }])
  assert.ok(etat.requetes.find(r => r.table === 'write_locks' && r.op === 'delete'), 'les nuits aussi')
})

test('B1 : sans carte, une expiration n appelle aucune fonction des cartes', async () => {
  remise()
  etat.tentative = { id: 't1', user_id: A, status: 'pending', property_id: 'u1', arrival: '2027-01-10', departure: '2027-01-12', gift_card_id: null, checkout_session_id: 'cs_moteur' }
  await webhook.traiter(evt('checkout.session.expired', { id: 'cs_moteur', metadata: { source: 'hotesmart-engine' } }), HOTE)
  assert.deepEqual(etat.rpcs, [])
})

// ─── Lot B1, review 1, constat 1 : ce que la Session a encaisse ─────────────
const T_CARTE = () => ({ id: 't1', user_id: A, status: 'pending', property_id: 'u1', arrival: '2027-01-10', departure: '2027-01-12', amount_cents: 24000, gift_card_id: 'g1', gift_card_cents: 8000, checkout_session_id: 'cs_m' })
const paye = (objet) => evt('checkout.session.completed', { id: 'cs_m', payment_status: 'paid', payment_intent: 'pi_1', ...objet })

test('LE TEST QUI COMPTE (review 1, constat 1) : une Session dont la part carte n est plus celle de la tentative ne passe PAS en paid — elle SONNE', async () => {
  for (const objet of [
    { metadata: { source: 'hotesmart-engine', gift_card_cents: '0' }, amount_total: 24000 },      // ancienne Session, sans carte
    { metadata: { source: 'hotesmart-engine', gift_card_cents: '5000' }, amount_total: 19000 },   // ancienne part
    { metadata: { source: 'hotesmart-engine', gift_card_cents: '8000' }, amount_total: 24000 },   // montant encaisse faux
    { metadata: { source: 'hotesmart-engine', gift_card_cents: '0' } }                            // montant absent, part fausse
  ]) {
    remise()
    etat.tentative = T_CARTE()
    await webhook.traiter(paye(objet), HOTE)
    assert.ok(!etat.requetes.some(r => r.table === 'booking_attempts' && r.op === 'update'), JSON.stringify(objet))
    assert.equal(etat.alertes.length, 1)
    assert.equal(etat.alertes[0].type, 'paiement_incoherent')
    assert.equal(etat.alertes[0].threshold, 1)
    assert.match(etat.alertes[0].detail, /AUCUNE reservation creee/)
  }
})

test('B1 : une Session qui correspond a la tentative passe en paid, sans alarme d incoherence', async () => {
  for (const [t, objet] of [
    [T_CARTE(), { metadata: { source: 'hotesmart-engine', gift_card_cents: '8000' }, amount_total: 16000 }],
    // Avant le lot : ni carte sur la tentative, ni marque sur la Session.
    [{ ...T_CARTE(), gift_card_id: null, gift_card_cents: 0 }, { metadata: { source: 'hotesmart-engine' }, amount_total: 24000 }]
  ]) {
    remise()
    etat.tentative = t
    await webhook.traiter(paye(objet), HOTE)
    const maj = etat.requetes.find(r => r.table === 'booking_attempts' && r.op === 'update')
    assert.equal(maj && maj.charge.status, 'paid')
    assert.ok(!etat.alertes.some(a => a.type === 'paiement_incoherent'))
  }
})

// ─── Lot B1, review 2 ───────────────────────────────────────────────────────
test('LE TEST QUI COMPTE (reviews 2 et 3, constat 1) : une Session payee sur une tentative DEJA reservee par un autre paiement SONNE — un rejeu, non', async () => {
  // Un rejeu : la Session qui a paye la tentative, meme PaymentIntent.
  remise()
  etat.tentative = { ...T_CARTE(), status: 'booked', checkout_session_id: 'cs_A', payment_intent_id: 'pi_A' }
  await webhook.traiter(evt('checkout.session.completed', { id: 'cs_A', payment_intent: 'pi_A', metadata: { source: 'hotesmart-engine', gift_card_cents: '8000' }, amount_total: 16000 }), HOTE)
  assert.equal(etat.alertes.length, 0, 'un completed rejoue est un retard, pas un second paiement')
  // La course des deux onglets : la tentative a ete payee par la carte SEULE
  // (aucun PaymentIntent), mais une Session y est restee rattachee. Le webhook
  // la retrouve PAR cette Session — et c'est la que l'alarme doit sonner.
  remise()
  etat.tentative = { ...T_CARTE(), status: 'booked', gift_card_cents: 24000, checkout_session_id: 'cs_B', payment_intent_id: null }
  await webhook.traiter(evt('checkout.session.completed', { id: 'cs_B', payment_intent: 'pi_B', metadata: { source: 'hotesmart-engine' }, amount_total: 24000 }), HOTE)
  const lu = etat.requetes.find(r => r.table === 'booking_attempts' && r.op === 'select')
  assert.deepEqual(lu.filtres, [['checkout_session_id', 'cs_B']], 'retrouvee par SA Session')
  assert.equal(etat.alertes.length, 1)
  assert.equal(etat.alertes[0].type, 'paiement_incoherent')
  assert.equal(etat.alertes[0].cle, 'incoherent:cs_B', 'une alarme par Session')
  assert.match(etat.alertes[0].detail, /SECONDE fois/)
  assert.ok(!etat.requetes.some(r => r.table === 'booking_attempts' && r.op === 'update'))
  // Une Session DETACHEE payee : la tentative n'est pas retrouvee, c'est un orphelin.
  remise()
  etat.tentative = { ...T_CARTE(), status: 'booked', checkout_session_id: null, payment_intent_id: null }
  await webhook.traiter(evt('checkout.session.completed', { id: 'cs_C', payment_intent: 'pi_C', metadata: { source: 'hotesmart-engine' }, amount_total: 24000 }), HOTE)
  assert.equal(etat.alertes[0] && etat.alertes[0].type, 'paiement_orphelin')
})

test('review 2, constat 3 : l alarme d incoherence porte une cle par Session (l anti-spam ne la tait pas)', async () => {
  remise()
  etat.tentative = { ...T_CARTE(), checkout_session_id: 'cs_Z' }
  await webhook.traiter(paye({ id: 'cs_Z', metadata: { source: 'hotesmart-engine', gift_card_cents: '0' }, amount_total: 24000 }), HOTE)
  assert.equal(etat.alertes[0].cle, 'incoherent:cs_Z')
})

