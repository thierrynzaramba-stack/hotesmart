// tests/bons-cadeaux-verifier.test.js
// Spec : docs/specs/spec-bons-cadeaux.md §7.1 (points 1 et 2), §16 (D26, D27)
//
// LA VERIFICATION D'UNE CARTE (`POST /api/bon-public { action: 'verifier' }`),
// appelee pour de vrai sur une base double qui applique ses filtres. Ce qu'on
// prouve :
//   - un code reel rend son solde, ses dates, son etat et ses logements, sans
//     rien du compte ni de la carte en base ;
//   - un code faux, une carte d'un autre compte, d'un autre mode ou hors de
//     l'offre du logement se ressemblent TOUS, et chacun compte un essai faux,
//     par IP HACHEE ;
//   - 5 essais faux en 15 minutes ferment la porte, AVANT toute lecture de
//     carte ;
//   - CORS : seulement les sites declares dans une offre, et seulement pour
//     `verifier`.

const test = require('node:test')
const assert = require('node:assert')
const crypto = require('crypto')
const Module = require('node:module')

process.env.SUPABASE_URL = 'http://localhost'
process.env.SUPABASE_SERVICE_KEY = 'test'
process.env.BOOKING_SECRET_ENCRYPTION_KEY = crypto.randomBytes(32).toString('base64')
process.env.APP_URL = 'https://hote.test/'

const { baseEnregistreuse, filtre } = require('./outils/base-enregistreuse')
const { hacherCode, hacherIp } = require('../lib/bons-cadeaux/code')
const R = require('../lib/bons-cadeaux/regles')

const A = '11111111-1111-4111-8111-111111111111'
const B = '22222222-2222-4222-8222-222222222222'
const CODE = 'RQND-7KQ2M-X9HTA'
const LIEN = 'L'.repeat(43)
const IP = '203.0.113.7'
const jour = d => R.ajouterJours(R.aujourdhuiParis(), d)

const OFFRE = {
  id: 'offre-1', user_id: A, token: 'o'.repeat(43), kind: 'montant', name: 'Rien que nous deux', code_prefix: 'RQND',
  min_cents: 5000, max_cents: 50000, suggested_cents: [], validity_months: 12, max_start_days: 365, currency: 'EUR',
  sale_active: true, redeem_opens_on: null,
  content: { fr: { titre: 'Rien que nous deux', biens: { p1: { nom: 'Ofuro Futari', site: 'ofurofutari.fr' }, p2: { nom: 'La bulle', site: 'coeurdevie65.com/la-bulle' } } } }
}
const etat = {}
const remise = () => {
  Object.assign(etat, {
    carte: { id: 'g1', user_id: A, offer_id: 'offre-1', balance_cents: 12000, currency: 'EUR', starts_on: jour(-5), expires_on: jour(300), status: 'active', livemode: false, code_fin: '9HTA', code_hash: hacherCode(CODE) },
    essais: 0,
    biens: [{ offer_id: 'offre-1', property_id: 'p1', user_id: A, properties: { name: 'Ofuro' }, booking_links: { token: LIEN, active: true } },
      { offer_id: 'offre-1', property_id: 'p2', user_id: A, properties: { name: 'La bulle' }, booking_links: null }],
    compte: { user_id: A, mode: 'test' },
    lien: { id: 'l1', token: LIEN, property_id: 'p1', active: true },
    bien: { id: 'p1', user_id: A, name: 'Ofuro' }
  })
  base.requetes.length = 0
}

const base = baseEnregistreuse((r) => {
  if (r.table === 'gift_card_code_checks') return r.op === 'select' ? { data: null, count: etat.essais } : { data: null }
  if (r.table === 'gift_cards') return { data: etat.carte }
  if (r.table === 'gift_card_offers') return r.plage ? { data: [OFFRE] } : { data: OFFRE }
  if (r.table === 'gift_card_offer_properties') return { data: etat.biens }
  if (r.table === 'stripe_accounts') return { data: etat.compte }
  if (r.table === 'booking_links') return { data: etat.lien }
  if (r.table === 'properties') return { data: etat.bien }
  return { data: null }
})

const origine = Module._load
Module._load = function (d) {
  if (d === '@supabase/supabase-js') return { createClient: () => base.client }
  return origine.apply(this, arguments)
}
const handler = require('../api/bon-public')
Module._load = origine

function reponse () {
  const r = { code: null, corps: null, entetes: {} }
  r.setHeader = (k, v) => { r.entetes[k.toLowerCase()] = v; return r }
  r.status = (c) => { r.code = c; return r }
  r.json = (j) => { r.corps = j; return r }
  r.end = () => r
  return r
}
const appeler = async (req) => {
  const res = reponse()
  await handler({ query: {}, ...req, headers: { 'x-vercel-forwarded-for': IP, ...(req.headers || {}) } }, res)
  return res
}
const verifier = (body, headers) => appeler({ method: 'POST', body: { action: 'verifier', lang: 'fr', ...body }, headers })
const essaisNotes = () => base.requetes.filter(r => r.table === 'gift_card_code_checks' && r.op === 'insert').map(r => r.charge)
const cartesLues = () => base.requetes.filter(r => r.table === 'gift_cards').length

test('LE TEST QUI COMPTE : un code reel rend solde, dates, etat et logements — rien du compte ni de la carte en base', async () => {
  remise()
  const res = await verifier({ code: 'rqnd 7kq2m x9hta' })
  assert.equal(res.code, 200)
  assert.equal(res.entetes['cache-control'], 'private, no-store')
  assert.deepEqual({ ...res.corps, logements: undefined }, {
    etat: 'actif', solde_cents: 12000, devise: 'EUR', valable_du: jour(-5), valable_au: jour(300),
    code: CODE, titre: 'Rien que nous deux', logements: undefined
  })
  assert.deepEqual(res.corps.logements.map(l => [l.nom, l.site, l.site_url]), [
    ['Ofuro Futari', 'ofurofutari.fr', 'https://ofurofutari.fr/'],
    ['La bulle', 'coeurdevie65.com/la-bulle', 'https://coeurdevie65.com/la-bulle']
  ])
  const tout = JSON.stringify(res.corps)
  for (const interdit of [A, 'g1', 'offre-1', 'p1', 'user_id', hacherCode(CODE), 'livemode']) assert.ok(!tout.includes(interdit), `fuite : ${interdit}`)
  assert.equal(essaisNotes().length, 0, 'un code reel ne compte pas comme un essai faux')
  const lu = base.requetes.find(r => r.table === 'gift_cards')
  assert.equal(filtre(lu, 'code_hash'), hacherCode(CODE), 'la carte est retrouvee par l EMPREINTE du code')
  assert.ok(!/code_chiffre|code_hash|buyer/.test(lu.colonnes), 'ni le code ni l acheteur ne sont lus')
})

test('LE TEST QUI COMPTE : le lien de reservation porte le code dans le FRAGMENT, et seulement pour un lien actif', async () => {
  remise()
  const res = await verifier({ code: 'rqnd 7kq2m x9hta' })
  assert.equal(handler.RESERVATION_PAR_BON_OUVERTE, true)
  assert.deepEqual(res.corps.logements.map(l => l.reservation_url), [
    `https://hote.test/book/${LIEN}#code=${encodeURIComponent(CODE)}`,
    null
  ])
  assert.ok(!res.corps.logements[0].reservation_url.includes('?'), 'jamais en parametre : il partirait aux serveurs')
})

test('LE TEST QUI COMPTE : un code faux compte un essai, par IP HACHEE, et ne dit rien de plus', async () => {
  remise()
  etat.carte = null
  const res = await verifier({ code: 'RQND-22222-22222' })
  assert.equal(res.code, 404)
  assert.deepEqual(res.corps, { error: 'code_invalide' })
  const n = essaisNotes()
  assert.equal(n.length, 1)
  assert.equal(n[0].ip_hash, hacherIp(IP))
  assert.ok(!JSON.stringify(n).includes(IP), 'l adresse IP n est jamais stockee en clair')
  assert.equal(n[0].scope, 'site')
})

test('une saisie impossible compte aussi, sans lire de carte', async () => {
  remise()
  assert.equal((await verifier({ code: 'bonjour' })).code, 404)
  assert.equal(essaisNotes().length, 1)
  assert.equal(cartesLues(), 0)
})

test('LE TEST QUI COMPTE : 5 essais faux en 15 minutes ferment la porte, avant toute lecture de carte', async () => {
  remise()
  etat.essais = 5
  const res = await verifier({ code: CODE })
  assert.equal(res.code, 429)
  assert.deepEqual(res.corps, { error: 'trop_d_essais' })
  assert.equal(cartesLues(), 0)
  const compte = base.requetes.find(r => r.table === 'gift_card_code_checks' && r.op === 'select')
  assert.equal(filtre(compte, 'ip_hash'), hacherIp(IP))
  const depuis = compte.filtres.find(f => f[0] === 'gte' && f[1] === 'created_at')[2]
  const ecart = Date.now() - Date.parse(depuis)
  assert.ok(ecart >= 15 * 60000 - 2000 && ecart <= 15 * 60000 + 2000, 'la fenetre est de 15 minutes')
  etat.essais = 4
  assert.equal((await verifier({ code: CODE })).code, 200, 'a 4, on passe encore')
})

test('la page de reservation : une carte d un autre compte, hors de l offre du logement ou d un autre mode se ressemblent', async () => {
  for (const piege of [
    () => { etat.carte.user_id = B },
    () => { etat.biens = etat.biens.filter(b => b.property_id !== 'p1') },
    () => { etat.carte.livemode = true },
    // Review 1, constat 9 : une carte en EUR sur un logement en CHF.
    () => { etat.bien.currency = 'CHF' }
  ]) {
    remise()
    piege()
    const res = await verifier({ code: CODE, lien: LIEN })
    assert.equal(res.code, 404)
    assert.deepEqual(res.corps, { error: 'code_invalide' })
    assert.equal(essaisNotes().length, 1)
    assert.equal(essaisNotes()[0].scope, 'moteur')
  }
  remise()
  assert.equal((await verifier({ code: CODE, lien: LIEN })).code, 200, 'la carte vaut pour ce logement')
})

test('un site vitrine : le mode est celui de l hote de la carte', async () => {
  remise()
  etat.compte.mode = 'live'
  assert.equal((await verifier({ code: CODE })).code, 404, 'carte de test, hote en reel')
  remise()
  etat.carte.livemode = null
  etat.compte.mode = 'live'
  assert.equal((await verifier({ code: CODE })).code, 200, 'une carte emise par l hote vaut partout')
})

test('un code reel pas encore valable, expire, epuise ou annule le dit, et ne compte pas', async () => {
  for (const [piege, attendu] of [
    [() => { etat.carte.starts_on = jour(3) }, 'pas_encore'],
    [() => { etat.carte.expires_on = jour(-1) }, 'expire'],
    [() => { etat.carte.balance_cents = 0; etat.carte.status = 'spent' }, 'epuise'],
    [() => { etat.carte.status = 'cancelled' }, 'annule']
  ]) {
    remise()
    piege()
    const res = await verifier({ code: CODE })
    assert.equal(res.code, 200)
    assert.equal(res.corps.etat, attendu)
    assert.equal(essaisNotes().length, 0)
  }
})

test('un lien de reservation inconnu est refuse sans rien lire de la carte ni compter', async () => {
  remise()
  etat.lien = null
  const res = await verifier({ code: CODE, lien: LIEN })
  assert.equal(res.code, 404)
  assert.deepEqual(res.corps, { error: 'lien_inconnu' })
  assert.equal(cartesLues(), 0)
  assert.equal(essaisNotes().length, 0)
})

test('LE TEST QUI COMPTE : CORS seulement pour les sites declares, et seulement pour verifier', async () => {
  remise()
  for (const o of ['https://ofurofutari.fr', 'https://www.ofurofutari.fr', 'https://coeurdevie65.com', 'https://www.coeurdevie65.com']) {
    const pre = await appeler({ method: 'OPTIONS', headers: { origin: o } })
    assert.equal(pre.code, 204)
    assert.equal(pre.entetes['access-control-allow-origin'], o, o)
    assert.equal((await verifier({ code: CODE }, { origin: o })).entetes['access-control-allow-origin'], o)
  }
  for (const o of ['https://pirate.test', 'http://ofurofutari.fr', 'https://ofurofutari.fr.pirate.test', 'https://ofurofutari.fr:8443', 'null']) {
    assert.equal((await appeler({ method: 'OPTIONS', headers: { origin: o } })).entetes['access-control-allow-origin'], undefined, o)
    assert.equal((await verifier({ code: CODE }, { origin: o })).entetes['access-control-allow-origin'], undefined, o)
  }
  const lire = await appeler({ method: 'POST', body: { action: 'lire', jeton: 'x' }, headers: { origin: 'https://ofurofutari.fr' } })
  assert.equal(lire.entetes['access-control-allow-origin'], undefined, 'le bon imprimable reste au meme domaine')
})
