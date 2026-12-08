// tests/book-pay-carte.test.js
// Spec : docs/specs/spec-bons-cadeaux.md §7.1 (points 1 a 6), §16
//
// LE PAIEMENT DU MOTEUR AVEC UNE CARTE CADEAU (api/book-pay.js), appele pour
// de vrai. Le calendrier, le verrou et la verification de la carte sont des
// doubles : ce qu'on prouve ici, c'est ce que le paiement FAIT de leur reponse.
//   - le code est re-verifie (jamais cru de la page), et ses refus se disent ;
//   - la part de la carte est TENUE sous verrou (`bon_tenir`), ecrite sur la
//     tentative, et la Session ne porte que le reste — cle Stripe comprise ;
//   - une deduction differente de celle que la page a montree est REFUSEE ;
//   - la carte qui paie tout : aucune Session, `bon_debiter_tentative`, puis la
//     creation, ici ;
//   - une Session ouverte n'est rendue que pour la MEME carte ; sinon elle est
//     detachee AVANT d'etre expiree ;
//   - retirer le code rend la part tenue.

const test = require('node:test')
const assert = require('node:assert')
const Module = require('node:module')

process.env.SUPABASE_URL = 'http://localhost'
process.env.SUPABASE_SERVICE_KEY = 'test'
process.env.BOOKING_ENGINE_PAYMENT = 'true'
process.env.APP_URL = 'https://hote.test'

const A = '11111111-1111-4111-8111-111111111111'
const LIEN = { id: 'lien-1', token: 'L'.repeat(43), label: 'Site', price_coefficient: 100, active: true }
const BIEN = { id: 'bien-1', user_id: A, name: 'Ofuro Futari', currency: 'EUR', provider: 'channex', provider_property_id: 'P1', cancellation_policy: 'j7' }
const CARTE = { id: 'carte-1', user_id: A, offer_id: 'o1', balance_cents: 8000, currency: 'EUR', status: 'active', livemode: false }

const etat = {}
function remise () {
  Object.assign(etat, {
    tentative: null,          // ce que la lecture par cle rend
    ecrites: [],              // inserts et updates de booking_attempts
    rpcs: [], rpc: {},        // fonctions SQL : appels et reponses
    verif: { ok: true, carte: CARTE },
    verifs: [],
    sessions: [], expirees: [], ouverte: null,
    creations: [], reveils: [],
    total: 240,
    lectures: 0, relue: null, retrievePanne: null, expirePanne: false, createPanne: false,
    pendantCreation: null, pendantExpire: null
  })
}
remise()

function client () {
  return {
    rpc: async (nom, args) => {
      etat.rpcs.push({ nom, args })
      const f = etat.rpc[nom]
      return f ? f(args) : { data: null, error: null }
    },
    from (table) {
      const r = { table, op: 'select', charge: null, filtres: [] }
      const fin = () => {
        if (table !== 'booking_attempts') return Promise.resolve({ data: [], error: null })
        if (r.op === 'select') {
          // La lecture par cle de la vente, ou le compte des tenues en cours.
          if (r.filtres.some(f => f[0] === 'idempotency_key')) return Promise.resolve({ data: etat.tentative, error: null })
          // La relecture d'une tentative par son identifiant (rattachement).
          if (r.filtres.some(f => f[0] === 'id')) return Promise.resolve({ data: etat.tentative, error: null })
          return Promise.resolve({ data: [], error: null })
        }
        etat.ecrites.push({ op: r.op, charge: r.charge, filtres: r.filtres })
        if (r.op === 'insert') {
          etat.tentative = { id: 'tent-1', ...r.charge }
          return Promise.resolve({ data: etat.tentative, error: null })
        }
        if (r.op === 'update') {
          const passe = r.filtres.every(([c, v]) => !etat.tentative || etat.tentative[c] === undefined || String(etat.tentative[c]) === String(v))
          if (!passe) return Promise.resolve({ data: [], error: null })
          etat.tentative = { ...etat.tentative, ...r.charge }
          return Promise.resolve({ data: [etat.tentative], error: null })
        }
        return Promise.resolve({ data: null, error: null })
      }
      const q = {
        select () { return q },
        insert (c) { r.op = 'insert'; r.charge = c; return q },
        update (c) { r.op = 'update'; r.charge = c; return q },
        eq (c, v) { r.filtres.push([c, v]); return q },
        is (c, v) { r.filtres.push([c, v]); return q },
        gt () { return q },
        maybeSingle () { return fin() },
        then (a, b) { return fin().then(a, b) }
      }
      return q
    }
  }
}

class FauxStripe {
  constructor () {
    this.checkout = { sessions: {
      create: async (p, o) => {
        if (etat.createPanne) throw new Error('stripe indisponible')
        if (etat.pendantCreation) etat.pendantCreation()
        etat.sessions.push({ p, cle: o && o.idempotencyKey }); return { id: `cs_${etat.sessions.length}`, url: `https://checkout.test/${etat.sessions.length}` }
      },
      retrieve: async (id) => {
        etat.lectures = (etat.lectures || 0) + 1
        // Review 1, constats 1 et 7 : une lecture qui echoue, ou une Session
        // qui change d'etat entre deux lectures.
        const panne = etat.retrievePanne && etat.retrievePanne(etat.lectures)
        if (panne) throw panne
        if (etat.relue && etat.lectures > 1) return { id, ...etat.relue }
        return etat.ouverte && etat.ouverte.id === id ? etat.ouverte : { id, status: 'expired' }
      },
      expire: async (id) => {
        etat.expirees.push({ id, attacheeA: etat.tentative && etat.tentative.checkout_session_id })
        if (etat.pendantExpire) etat.pendantExpire()
        if (etat.expirePanne) throw new Error('expire impossible')
        return { id, status: 'expired' }
      }
    } }
  }
}

const origine = Module._load
Module._load = function (d) {
  if (d === '@supabase/supabase-js') return { createClient: client }
  if (d === 'stripe') return FauxStripe
  if (d === '../lib/moteur-coeur') return { resoudreLien: async () => ({ lien: LIEN, bien: BIEN }), chargerCalendrier: async () => ({}) }
  if (d === '../lib/moteur-reservation') {
    return {
      raisonNonVendable: () => null,
      validerSejour: () => ({ ok: true, total: etat.total, nuits: ['2027-01-10', '2027-01-11', '2027-01-12'], detail: [] })
    }
  }
  if (d === '../lib/reservation-directe') {
    return {
      nuits: () => ['2027-01-10', '2027-01-11', '2027-01-12'],
      poserVerrou: async () => ({ ok: true, cle: 'v', jeton: 'j' }),
      libererVerrou: async () => {},
      poserIntentions: async () => ({ ok: true })
    }
  }
  if (d === '../lib/stripe-hote') return { API_VERSION: 'test', cleDeLHote: async () => ({ ok: true, cle: 'rk_test_x', mode: 'test' }) }
  if (d === '../lib/moteur-creation') {
    return {
      creerDepuisTentative: async (sb, id) => { etat.creations.push(id); return { ok: true } },
      alerterReveil: async (t, b, cause) => { etat.reveils.push(cause) }
    }
  }
  if (d === '../lib/bons-cadeaux/utilisation') {
    return {
      empreinteIp: () => 'ip-hachee',
      verifier: async (sb, o) => { etat.verifs.push(o); return etat.verif },
      // La VRAIE regle du reste minimum, pas une copie (lue a l'appel).
      partPayable: (...a) => require('../lib/bons-cadeaux/utilisation').partPayable(...a)
    }
  }
  return origine.apply(this, arguments)
}
const handler = require('../api/book-pay')
Module._load = origine

function reponse () {
  const r = { code: null, corps: null }
  r.setHeader = () => r
  r.status = c => { r.code = c; return r }
  r.json = j => { r.corps = j; return r }
  r.end = () => r
  return r
}
async function payer (extra = {}) {
  const res = reponse()
  await handler({
    method: 'POST', headers: {},
    body: {
      token: LIEN.token, arrivee: '2027-01-10', depart: '2027-01-13', personnes: 2, lang: 'fr',
      prenom: 'Léa', nom: 'Martin', email: 'lea@exemple.fr', tel: '0600000000', ...extra
    }
  }, res)
  return res
}
const appels = nom => etat.rpcs.filter(r => r.nom === nom)

test('sans code : rien ne change — aucune verification, aucune fonction de carte, la Session porte le total', async () => {
  remise()
  const res = await payer()
  assert.equal(res.code, 200)
  assert.equal(etat.verifs.length, 0)
  assert.equal(etat.rpcs.length, 0)
  assert.equal(etat.sessions[0].p.line_items[0].price_data.unit_amount, 24000)
  assert.equal(etat.sessions[0].cle, `bkcs_tent-1_24000_${Date.parse(etat.tentative.hold_expires_at)}`, 'la cle d avant le lot')
  assert.equal(res.corps.montant, 24000)
  assert.equal(res.corps.carte_cents, 0)
})

test('dette 187 : la Session du moteur ne propose QUE la carte (Apple Pay et Google Pay compris), avec ou sans carte cadeau', async () => {
  // Un moyen a confirmation differee (SEPA) terminerait la Session sans argent,
  // et le webhook creerait la reservation avant l'encaissement.
  remise()
  assert.equal((await payer()).code, 200)
  assert.deepEqual(etat.sessions[0].p.payment_method_types, ['card'], 'sans carte cadeau')
  assert.equal(etat.sessions[0].cle, `bkcs_tent-1_24000_${Date.parse(etat.tentative.hold_expires_at)}`,
    'la cle d idempotence ne change pas : une cle neuve creerait une seconde Session payable')
  remise()
  etat.rpc.bon_tenir = () => ({ data: { hold_id: 'h1', montant: 8000, disponible: 8000 }, error: null })
  assert.equal((await payer({ code: 'rqnd 7kq2m x9hta', carte_attendue_cents: 8000 })).code, 200)
  assert.deepEqual(etat.sessions[0].p.payment_method_types, ['card'], 'avec une part carte cadeau')
})

test('LE TEST QUI COMPTE : la part de la carte est TENUE sous verrou, ecrite sur la tentative, et la Session ne porte que le reste', async () => {
  remise()
  etat.rpc.bon_tenir = () => ({ data: { hold_id: 'h1', montant: 8000, disponible: 8000 }, error: null })
  const res = await payer({ code: 'rqnd 7kq2m x9hta', carte_attendue_cents: 8000 })
  assert.equal(res.code, 200)
  assert.deepEqual(etat.verifs[0].ici, { userId: A, propertyId: 'bien-1', livemode: false, devise: 'EUR' }, 'la carte doit valoir pour CE logement, ce compte, ce mode, cette devise')
  assert.equal(etat.verifs[0].saisie, 'rqnd 7kq2m x9hta')
  assert.equal(etat.verifs[0].scope, 'paiement')
  const tenir = appels('bon_tenir')[0].args
  assert.deepEqual({ ...tenir, p_expire: undefined }, { p_user: A, p_bon: 'carte-1', p_tentative: 'tent-1', p_total: 24000, p_expire: undefined, p_livemode: false })
  assert.equal(tenir.p_expire, etat.tentative.hold_expires_at, 'la meme echeance que les nuits')
  assert.equal(etat.tentative.gift_card_id, 'carte-1')
  assert.equal(etat.tentative.gift_card_cents, 8000)
  assert.equal(etat.tentative.amount_cents, 24000, 'le montant de la tentative reste le TOTAL du sejour')
  const s = etat.sessions[0]
  assert.equal(s.p.line_items[0].price_data.unit_amount, 16000)
  assert.match(s.p.line_items[0].price_data.product_data.description, /carte cadeau −80\.00 EUR/)
  assert.equal(s.p.metadata.gift_card_cents, '8000')
  assert.ok(s.cle.endsWith('_16000_' + Date.parse(etat.tentative.hold_expires_at) + '_carte-1'), `cle : ${s.cle}`)
  assert.deepEqual([res.corps.montant, res.corps.carte_cents], [16000, 8000])
  assert.equal(etat.creations.length, 0, 'la creation attend le paiement Stripe')
})

test('LE TEST QUI COMPTE : une deduction differente de celle montree est REFUSEE avant tout paiement', async () => {
  remise()
  etat.rpc.bon_tenir = () => ({ data: { hold_id: 'h1', montant: 5000, disponible: 5000 }, error: null })
  const res = await payer({ code: 'RQND-7KQ2M-X9HTA', carte_attendue_cents: 8000 })
  assert.equal(res.code, 409)
  assert.deepEqual(res.corps, { error: 'carte_modifiee', carte_cents: 5000, devise: 'EUR' })
  assert.equal(etat.sessions.length, 0)
  assert.deepEqual(appels('bon_lever_tenue').map(x => x.args), [{ p_user: A, p_tentative: 'tent-1' }], 'la part tenue est rendue')
})

test('LE TEST QUI COMPTE : la carte paie TOUT — aucune Session, debit et paid ensemble, puis la creation ici', async () => {
  remise()
  etat.total = 60
  etat.rpc.bon_tenir = () => ({ data: { hold_id: 'h1', montant: 6000, disponible: 8000 }, error: null })
  etat.rpc.bon_debiter_tentative = () => ({ data: { ok: true, montant: 6000, solde: 2000 }, error: null })
  const res = await payer({ code: 'RQND-7KQ2M-X9HTA', carte_attendue_cents: 6000 })
  assert.equal(res.code, 200)
  assert.equal(etat.sessions.length, 0, 'aucun paiement Stripe')
  assert.deepEqual(appels('bon_debiter_tentative').map(x => x.args), [{ p_user: A, p_bon: 'carte-1', p_tentative: 'tent-1', p_total: 6000, p_livemode: false }])
  assert.deepEqual(etat.creations, ['tent-1'], 'la creation s enchaine, comme le webhook')
  assert.equal(res.corps.url, `https://hote.test/book/${LIEN.token}?paiement=ok&t=tent-1`)
  assert.deepEqual([res.corps.montant, res.corps.carte_cents], [0, 6000])
})

test('la carte paie tout mais le debit est refuse : la tenue est rendue, et le voyageur le lit', async () => {
  remise()
  etat.total = 60
  etat.rpc.bon_tenir = () => ({ data: { hold_id: 'h1', montant: 6000 }, error: null })
  etat.rpc.bon_debiter_tentative = () => ({ data: null, error: { message: 'bon_insuffisant' } })
  const res = await payer({ code: 'RQND-7KQ2M-X9HTA' })
  assert.equal(res.code, 409)
  assert.equal(res.corps.error, 'carte_modifiee')
  assert.equal(appels('bon_lever_tenue').length, 1)
  assert.equal(etat.creations.length, 0)
})

test('une creation qui leve apres un paiement par carte SONNE, et le voyageur va a la page de retour', async () => {
  remise()
  etat.total = 60
  etat.rpc.bon_tenir = () => ({ data: { hold_id: 'h1', montant: 6000 }, error: null })
  etat.rpc.bon_debiter_tentative = () => ({ data: { ok: true }, error: null })
  // La creation (double) leve : `etat.creations.push` est remplace par une panne.
  const sauve = etat.creations
  etat.creations = { push: () => { throw new Error('panne') } }
  const res = await payer({ code: 'RQND-7KQ2M-X9HTA' })
  etat.creations = sauve
  assert.equal(res.code, 200)
  assert.equal(etat.reveils.length, 1)
  assert.match(etat.reveils[0], /ENTIEREMENT par carte cadeau/)
})

test('les refus de la carte se disent, et rien n est tenu', async () => {
  for (const [verif, code, attendu] of [
    [{ erreur: 'trop_d_essais' }, 429, 'trop_d_essais'],
    [{ erreur: 'code_invalide' }, 409, 'code_invalide'],
    [{ erreur: 'expire', carte: CARTE }, 409, 'carte_expire'],
    [{ erreur: 'epuise', carte: CARTE }, 409, 'carte_epuise'],
    [{ erreur: 'pas_encore', carte: CARTE }, 409, 'carte_pas_encore']
  ]) {
    remise()
    etat.verif = verif
    const res = await payer({ code: 'RQND-7KQ2M-X9HTA' })
    assert.equal(res.code, code)
    assert.equal(res.corps.error, attendu)
    assert.equal(etat.rpcs.length, 0)
    assert.equal(etat.ecrites.length, 0, 'aucune tentative ecrite')
  }
})

test('un refus de bon_tenir se dit ; une panne ne passe pas pour un refus', async () => {
  remise()
  etat.rpc.bon_tenir = () => ({ data: null, error: { message: 'bon_epuise' } })
  let res = await payer({ code: 'RQND-7KQ2M-X9HTA' })
  assert.deepEqual([res.code, res.corps.error], [409, 'carte_epuise'])
  assert.equal(etat.sessions.length, 0)
  remise()
  etat.rpc.bon_tenir = () => ({ data: null, error: { message: 'connexion perdue' } })
  res = await payer({ code: 'RQND-7KQ2M-X9HTA' })
  assert.deepEqual([res.code, res.corps.error], [500, 'indisponible'])
  assert.equal(etat.sessions.length, 0)
})

test('LE TEST QUI COMPTE : une Session ouverte n est rendue que pour la MEME carte', async () => {
  remise()
  const tenue = new Date(Date.now() + 40 * 60000).toISOString()
  etat.tentative = { id: 'tent-1', status: 'pending', arrival: '2027-01-10', departure: '2027-01-13', hold_expires_at: tenue, checkout_session_id: 'cs_old', gift_card_id: 'carte-1', gift_card_cents: 8000, amount_cents: 24000, currency: 'EUR' }
  etat.ouverte = { id: 'cs_old', status: 'open', url: 'https://checkout.test/old' }
  const res = await payer({ code: 'RQND-7KQ2M-X9HTA' })
  assert.equal(res.code, 200)
  assert.equal(res.corps.url, 'https://checkout.test/old')
  assert.deepEqual([res.corps.montant, res.corps.carte_cents], [16000, 8000])
  assert.equal(etat.sessions.length, 0)
  assert.equal(etat.expirees.length, 0)
})

test('LE TEST QUI COMPTE : changer de carte DETACHE puis expire l ancienne Session, et en cree une autre', async () => {
  remise()
  const tenue = new Date(Date.now() + 40 * 60000).toISOString()
  etat.tentative = { id: 'tent-1', status: 'pending', arrival: '2027-01-10', departure: '2027-01-13', hold_expires_at: tenue, checkout_session_id: 'cs_old', gift_card_id: null, gift_card_cents: 0, amount_cents: 24000, currency: 'EUR' }
  etat.ouverte = { id: 'cs_old', status: 'open', url: 'https://checkout.test/old' }
  etat.rpc.bon_tenir = () => ({ data: { hold_id: 'h1', montant: 8000 }, error: null })
  const res = await payer({ code: 'RQND-7KQ2M-X9HTA' })
  assert.equal(res.code, 200)
  assert.deepEqual(etat.expirees.map(e => e.id), ['cs_old'])
  assert.equal(etat.expirees[0].attacheeA, null, 'la Session etait DEJA detachee de la tentative quand elle a ete expiree')
  assert.equal(etat.sessions.length, 1)
  assert.equal(etat.sessions[0].p.line_items[0].price_data.unit_amount, 16000)
  assert.equal(etat.tentative.checkout_session_id, 'cs_1')
})

test('retirer le code rend la part tenue, et la Session reprend le total', async () => {
  remise()
  const tenue = new Date(Date.now() + 40 * 60000).toISOString()
  etat.tentative = { id: 'tent-1', status: 'pending', arrival: '2027-01-10', departure: '2027-01-13', hold_expires_at: tenue, checkout_session_id: null, gift_card_id: 'carte-1', gift_card_cents: 8000, amount_cents: 24000, currency: 'EUR' }
  const res = await payer()
  assert.equal(res.code, 200)
  assert.deepEqual(appels('bon_lever_tenue').map(x => x.args), [{ p_user: A, p_tentative: 'tent-1' }])
  assert.equal(etat.tentative.gift_card_id, null)
  assert.equal(etat.tentative.gift_card_cents, 0)
  assert.equal(etat.sessions[0].p.line_items[0].price_data.unit_amount, 24000)
})

test('la tenue de la carte prend l echeance de la tenue des nuits deja posee, pas une echeance neuve', async () => {
  remise()
  const tenue = new Date(Date.now() + 40 * 60000).toISOString()
  etat.tentative = { id: 'tent-1', status: 'pending', arrival: '2027-01-10', departure: '2027-01-13', hold_expires_at: tenue, checkout_session_id: null, gift_card_id: null, gift_card_cents: 0, amount_cents: 24000, currency: 'EUR' }
  etat.rpc.bon_tenir = () => ({ data: { hold_id: 'h1', montant: 8000 }, error: null })
  const res = await payer({ code: 'RQND-7KQ2M-X9HTA' })
  assert.equal(res.code, 200)
  assert.equal(appels('bon_tenir')[0].args.p_expire, tenue)
})

// ─── Review 1 du lot B1 ─────────────────────────────────────────────────────
const TENUE_40 = () => new Date(Date.now() + 40 * 60000).toISOString()
const avecSession = (o = {}) => ({ id: 'tent-1', status: 'pending', arrival: '2027-01-10', departure: '2027-01-13', hold_expires_at: TENUE_40(), checkout_session_id: 'cs_old', gift_card_id: 'carte-1', gift_card_cents: 8000, amount_cents: 24000, currency: 'EUR', ...o })

test('LE TEST QUI COMPTE (constat 1) : une Session qu on ne sait pas LIRE n est ni detachee ni remplacee — rien ne bouge', async () => {
  remise()
  etat.tentative = avecSession()
  etat.retrievePanne = () => Object.assign(new Error('rate limit'), { statusCode: 429 })
  const res = await payer()
  assert.deepEqual([res.code, res.corps.error, res.corps.raison], [409, 'reessayez', 'paiement_illisible'])
  assert.equal(etat.ecrites.length, 0, 'aucune ecriture : la part carte et la Session restent ce qu elles etaient')
  assert.equal(etat.rpcs.length, 0)
  assert.equal(etat.sessions.length, 0)
})

test('LE TEST QUI COMPTE (constat 1) : une Session deja PAYEE (webhook pas encore passe) : on ne recree rien', async () => {
  remise()
  etat.tentative = avecSession()
  etat.ouverte = { id: 'cs_old', status: 'complete' }
  const res = await payer({ code: 'AUTRE-CARTE' })
  assert.deepEqual(res.corps, { deja_paye: true, statut: 'paid' })
  assert.equal(etat.ecrites.length, 0)
  assert.equal(etat.rpcs.length, 0)
  assert.equal(etat.sessions.length, 0)
})

test('LE TEST QUI COMPTE (constat 1) : une Session qu on ne rend pas est DETACHEE avec l ecriture de la tentative', async () => {
  remise()
  // Inconnue de ce compte Stripe (l hote a change de cle) : on peut recreer.
  etat.tentative = avecSession()
  etat.retrievePanne = () => Object.assign(new Error('No such checkout session'), { statusCode: 404, code: 'resource_missing' })
  const res = await payer()
  assert.equal(res.code, 200)
  const ecriture = etat.ecrites.find(e => e.op === 'update' && 'gift_card_cents' in e.charge)
  assert.ok('checkout_session_id' in ecriture.charge, 'l ecriture de la tentative porte la Session')
  assert.strictEqual(ecriture.charge.checkout_session_id, null, 'detachee sous verrou, AVANT que la part carte ne change')
  assert.equal(etat.tentative.checkout_session_id, 'cs_1')
})

test('LE TEST QUI COMPTE (constat 1, scenario A) : la nouvelle Session echoue — l ancienne n est PLUS rattachee a une tentative sans carte', async () => {
  remise()
  etat.tentative = avecSession()
  etat.retrievePanne = () => Object.assign(new Error('No such checkout session'), { statusCode: 404 })
  etat.createPanne = true
  const res = await payer()   // code retire, puis Stripe en panne
  assert.equal(res.code, 502)
  assert.strictEqual(etat.tentative.checkout_session_id, null, 'payer cs_old ne creerait pas une reservation avec une carte jamais debitee')
  assert.equal(etat.tentative.gift_card_cents, 0)
})

test('LE TEST QUI COMPTE (constat 6) : une Session abandonnee renouvelle la tenue — la cle Stripe ne rejoue pas l ancienne', async () => {
  remise()
  const t = avecSession()
  etat.tentative = t
  etat.ouverte = { id: 'cs_old', status: 'open', url: 'https://checkout.test/old' }
  const res = await payer()   // code retire : detachee, expiree
  assert.equal(res.code, 200)
  assert.notEqual(etat.tentative.hold_expires_at, t.hold_expires_at, 'tenue neuve')
  assert.ok(etat.sessions[0].cle.endsWith('_24000_' + Date.parse(etat.tentative.hold_expires_at)))
})

test('LE TEST QUI COMPTE (constat 8) : meme carte, mais une autre part que celle montree : la Session n est PAS rendue', async () => {
  remise()
  etat.tentative = avecSession({ gift_card_cents: 5000 })
  etat.ouverte = { id: 'cs_old', status: 'open', url: 'https://checkout.test/old' }
  etat.rpc.bon_tenir = () => ({ data: { hold_id: 'h2', montant: 8000 }, error: null })
  const res = await payer({ code: 'RQND-7KQ2M-X9HTA', carte_attendue_cents: 8000 })
  assert.equal(res.code, 200)
  assert.deepEqual(etat.expirees.map(e => e.id), ['cs_old'])
  assert.equal(etat.sessions[0].p.line_items[0].price_data.unit_amount, 16000, 'Stripe demande ce que la page a montre')
})

test('LE TEST QUI COMPTE (constat 7) : l expiration echoue et la Session a ete PAYEE entre-temps : elle est RE-ATTACHEE', async () => {
  remise()
  etat.tentative = avecSession({ gift_card_id: null, gift_card_cents: 0 })
  etat.ouverte = { id: 'cs_old', status: 'open', url: 'https://checkout.test/old' }
  etat.expirePanne = true
  etat.relue = { status: 'complete' }
  const res = await payer({ code: 'RQND-7KQ2M-X9HTA' })
  assert.deepEqual(res.corps, { deja_paye: true, statut: 'paid' })
  assert.equal(etat.tentative.checkout_session_id, 'cs_old', 'son webhook retrouvera la tentative')
  assert.equal(etat.rpcs.length, 0)
  assert.equal(etat.sessions.length, 0)
})

test('constat 7 : l expiration echoue et on ne sait pas lire la Session : elle est re-attachee, le voyageur reessaie', async () => {
  remise()
  etat.tentative = avecSession({ gift_card_id: null, gift_card_cents: 0 })
  etat.ouverte = { id: 'cs_old', status: 'open', url: 'https://checkout.test/old' }
  etat.expirePanne = true
  etat.retrievePanne = n => n > 1 ? new Error('reseau') : null
  const res = await payer({ code: 'RQND-7KQ2M-X9HTA' })
  assert.deepEqual([res.code, res.corps.raison], [409, 'session_precedente'])
  assert.equal(etat.tentative.checkout_session_id, 'cs_old')
})

test('LE TEST QUI COMPTE (constat 2) : jamais un reste sous le minimum de Stripe — la carte laisse 0,50 a la carte bancaire', async () => {
  remise()
  etat.total = 240.3
  const tenus = []
  etat.rpc.bon_tenir = (a) => { tenus.push(a.p_total); return { data: { hold_id: 'h', montant: Math.min(24000, a.p_total) }, error: null } }
  const res = await payer({ code: 'RQND-7KQ2M-X9HTA', carte_attendue_cents: 23980 })
  assert.equal(res.code, 200)
  assert.deepEqual(tenus, [24030, 23980], 'tenue reprise a total - 50')
  assert.equal(etat.tentative.gift_card_cents, 23980)
  assert.equal(etat.sessions[0].p.line_items[0].price_data.unit_amount, 50)
})

test('la carte couvre tout : aucun reste, aucune Session (la regle du minimum ne s applique pas)', async () => {
  remise()
  etat.total = 60
  etat.rpc.bon_tenir = () => ({ data: { hold_id: 'h1', montant: 6000 }, error: null })
  etat.rpc.bon_debiter_tentative = () => ({ data: { ok: true }, error: null })
  const res = await payer({ code: 'RQND-7KQ2M-X9HTA', carte_attendue_cents: 6000 })
  assert.equal(res.code, 200)
  assert.equal(appels('bon_tenir').length, 1)
  assert.equal(etat.sessions.length, 0)
})

test('constat 5 : une carte TENUE par un autre paiement en cours se dit « en cours », pas « utilisee »', async () => {
  remise()
  etat.rpc.bon_tenir = () => ({ data: null, error: { message: 'bon_tenu' } })
  const res = await payer({ code: 'RQND-7KQ2M-X9HTA' })
  assert.deepEqual([res.code, res.corps.error], [409, 'carte_en_cours'])
})

// ─── Review 2 du lot B1 ─────────────────────────────────────────────────────
test('LE TEST QUI COMPTE (review 2, constat 1) : la tentative a avance pendant la creation de la Session — elle n est PAS rattachee, elle est expiree', async () => {
  remise()
  // L'autre onglet paie le sejour par la carte pendant que Stripe cree cette Session.
  etat.pendantCreation = () => { etat.tentative = { ...etat.tentative, status: 'booked' } }
  const res = await payer()
  assert.deepEqual([res.code, res.corps.error, res.corps.raison], [409, 'reessayez', 'statut_modifie'])
  assert.deepEqual(etat.expirees.map(e => e.id), ['cs_1'], 'la Session neuve est expiree')
  assert.strictEqual(etat.tentative.checkout_session_id, null, 'jamais rattachee a une tentative reservee')
})

test('review 2, constat 1 : la meme Session deja rattachee par une soumission identique n est pas expiree', async () => {
  remise()
  etat.pendantCreation = () => { etat.tentative = { ...etat.tentative, checkout_session_id: 'cs_1' } }
  const res = await payer()
  assert.equal(res.code, 200)
  assert.equal(res.corps.url, 'https://checkout.test/1')
  assert.equal(etat.expirees.length, 0)
})

test('LE TEST QUI COMPTE (review 2, constat 1) : la re-attache apres un echec d expiration exige une tentative toujours en attente', async () => {
  remise()
  etat.tentative = avecSession({ gift_card_id: null, gift_card_cents: 0 })
  etat.ouverte = { id: 'cs_old', status: 'open', url: 'https://checkout.test/old' }
  etat.pendantExpire = () => { etat.tentative = { ...etat.tentative, status: 'booked' } }
  etat.expirePanne = true
  etat.relue = { status: 'open' }
  await payer({ code: 'RQND-7KQ2M-X9HTA' })
  assert.strictEqual(etat.tentative.checkout_session_id, null, 'payee, elle sonnera en orphelin au lieu d etre ignoree')
})


// ─── Review 3 du lot B1 ─────────────────────────────────────────────────────
test('LE TEST QUI COMPTE (review 3, constat 1) : une Session rattachee entre-temps par un onglet sans carte — la part carte n est PAS posee', async () => {
  remise()
  etat.rpc.bon_tenir = () => {
    // L'autre onglet (sans carte) rattache sa Session pendant que celui-ci tient la carte.
    etat.tentative = { ...etat.tentative, checkout_session_id: 'cs_autre' }
    return { data: { hold_id: 'h1', montant: 8000 }, error: null }
  }
  const res = await payer({ code: 'RQND-7KQ2M-X9HTA', carte_attendue_cents: 8000 })
  assert.deepEqual([res.code, res.corps.error, res.corps.raison], [409, 'reessayez', 'statut_modifie'])
  assert.equal(etat.tentative.gift_card_cents, 0, 'la Session de l autre onglet encaisse le total : aucune part carte par-dessus')
  assert.deepEqual(appels('bon_lever_tenue').map(x => x.args), [{ p_user: A, p_tentative: 'tent-1' }], 'la carte est rendue')
  assert.equal(appels('bon_debiter_tentative').length, 0)
  assert.equal(etat.sessions.length, 0)
})

test('review 3, constat 2 : tentative en cours de reecriture par une soumission jumelle — la Session n est PAS expiree', async () => {
  remise()
  etat.pendantCreation = () => { etat.tentative = { ...etat.tentative, checkout_session_id: null, gift_card_cents: 999 } }
  const res = await payer()
  assert.deepEqual([res.code, res.corps.raison], [409, 'statut_modifie'])
  assert.equal(etat.expirees.length, 0, 'la jumelle, de meme cle, va la recevoir et la rattacher')
})
