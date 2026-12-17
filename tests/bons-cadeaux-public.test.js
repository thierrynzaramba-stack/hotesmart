// tests/bons-cadeaux-public.test.js
// Spec : docs/specs/spec-bons-cadeaux.md §3.1, §3.3, §4.4, §6.1 — KB : docs/kb/bons-cadeaux.md
//
// L'ENDPOINT PUBLIC DES BONS (api/bon-public.js), appele pour de vrai sur une
// base double qui applique ses filtres. Ce qu'on prouve :
//   - `private, no-store` AVANT le premier refus, 405 compris ;
//   - la page publique ne voit ni compte, ni prefixe, ni lien de reservation ;
//   - la Session se cree avec la cle du PROPRIETAIRE de l'offre, carte seule,
//     des URL batties ICI, le montant controle, les metadata qui suivent sur
//     la Charge ;
//   - le bon imprimable s'ouvre par l'EMPREINTE du jeton, et un jeton mal forme
//     ne coute aucune requete.

const test = require('node:test')
const assert = require('node:assert')
const crypto = require('crypto')
const Module = require('node:module')

process.env.SUPABASE_URL = 'http://localhost'
process.env.SUPABASE_SERVICE_KEY = 'test'
process.env.BOOKING_SECRET_ENCRYPTION_KEY = crypto.randomBytes(32).toString('base64')
process.env.APP_URL = 'https://hote.test/'

const { baseEnregistreuse, filtre } = require('./outils/base-enregistreuse')
const { chiffrer } = require('../lib/chiffrement')

const A = '11111111-1111-4111-8111-111111111111'
const JETON_OFFRE = 'o'.repeat(43)
const etat = { offre: null, bon: null, sessions: [], cles: [], compte: null, biens: null }

const OFFRE = {
  id: 'offre-1', user_id: A, token: JETON_OFFRE, kind: 'montant', name: 'Rien que nous deux', code_prefix: 'RQND',
  min_cents: 5000, max_cents: 50000, suggested_cents: [5000, 10000, 15000, 99900], validity_months: 12,
  max_start_days: 365, currency: 'EUR', sale_active: true, redeem_opens_on: '2026-12-18',
  content: { fr: { marque: 'Cœur de vie', titre: 'Rien que nous deux' } }
}

const base = baseEnregistreuse((r) => {
  if (r.table === 'gift_card_offers') return { data: etat.offre }
  if (r.table === 'gift_card_offer_properties') return { data: etat.biens || [{ property_id: 'p1', user_id: A, properties: { name: 'La bulle' } }] }
  if (r.table === 'gift_cards') return { data: etat.bon }
  if (r.table === 'stripe_accounts') return { data: etat.compte }
  return { data: null }
})

class FauxStripe {
  constructor (cle) { etat.cles.push(cle); this.checkout = { sessions: { create: async (p, o) => { etat.sessions.push({ p, o }); return { id: 'cs_1', url: 'https://checkout.stripe.test/cs_1' } } } } }
}
const idStripe = require.resolve('stripe')
require.cache[idStripe] = { id: idStripe, filename: idStripe, loaded: true, exports: FauxStripe }

const origine = Module._load
Module._load = function (d) {
  if (d === '@supabase/supabase-js') return { createClient: () => base.client }
  if (d === '../lib/stripe-hote') {
    return { API_VERSION: 'test', cleDeLHote: async (sb, userId) => (userId === A ? { ok: true, cle: 'rk_test_hote_A', mode: 'test' } : { ok: false, raison: 'non_connecte' }) }
  }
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
const appeler = async (req) => { const res = reponse(); await handler({ query: {}, headers: {}, ...req }, res); return res }
const remise = () => { etat.offre = { ...OFFRE }; etat.bon = null; etat.biens = null; etat.sessions = []; etat.cles = []; etat.compte = { user_id: A, mode: 'test', webhook_endpoint_id: 'we_1', webhook_secret_cipher: 'v1:x' }; base.requetes.length = 0 }

const achat = (extra = {}) => ({
  method: 'POST',
  body: { action: 'acheter', token: JETON_OFFRE, montant: 150, debut: require('../lib/bons-cadeaux/regles').aujourdhuiParis(),
    acheteur: { nom: 'Marie Dupont', email: 'marie@exemple.fr' }, beneficiaires: 'Léa et Tom', de_la_part: 'Marie',
    message: 'Bon séjour', lang: 'fr', utm_source: 'ofurofutari', ...extra }
})

test('private, no-store AVANT le premier refus, 405 compris', async () => {
  remise()
  for (const req of [{ method: 'PUT' }, { method: 'GET', query: { offre: 'court' } }, { method: 'POST', body: { action: 'lire', jeton: 'x' } }]) {
    const res = await appeler(req)
    assert.ok(res.code >= 400)
    assert.equal(res.entetes['cache-control'], 'private, no-store')
  }
})

test('LE TEST QUI COMPTE : la page publique ne voit ni compte ni prefixe ; le lien de reservation, seulement sur « Utiliser ma carte » (B1)', async () => {
  remise()
  const L = 'L'.repeat(43)
  etat.biens = [{ property_id: 'p1', user_id: A, properties: { name: 'La bulle' }, booking_links: { token: L, active: true } },
    { property_id: 'p2', user_id: A, properties: { name: 'Lien coupe' }, booking_links: { token: 'M'.repeat(43), active: false } }]
  const res = await appeler({ method: 'GET', query: { offre: JETON_OFFRE, page: 'utiliser' } })
  assert.equal(res.code, 200)
  const tout = JSON.stringify(res.corps)
  for (const interdit of [A, 'RQND', 'offre-1', 'p1', 'p2', 'user_id', 'M'.repeat(43)]) assert.ok(!tout.includes(interdit), `fuite : ${interdit}`)
  assert.equal(res.corps.reservation.ouverte, true, 'le moteur accepte le code (lot B1)')
  assert.deepEqual(res.corps.contenu.fr.biens.map(b => b.lien || null), [L, null], 'un lien desactive n est pas rendu')
  const achat = await appeler({ method: 'GET', query: { offre: JETON_OFFRE, page: 'offrir' } })
  assert.ok(achat.corps.contenu.fr.biens.every(b => !('lien' in b)), 'la page d achat ne porte aucun lien de reservation')
})

test('ARRETER DE VENDRE ferme la page d achat, pas celle des bons vendus', async () => {
  remise()
  etat.offre.sale_active = false
  assert.equal((await appeler({ method: 'GET', query: { offre: JETON_OFFRE, page: 'offrir' } })).code, 404)
  assert.equal((await appeler({ method: 'GET', query: { offre: JETON_OFFRE, page: 'utiliser' } })).code, 200)
  assert.equal((await appeler(achat())).code, 404)
})

test('la page d achat recoit les montants dans les bornes seulement', async () => {
  remise()
  const res = await appeler({ method: 'GET', query: { offre: JETON_OFFRE, page: 'offrir' } })
  assert.deepEqual(res.corps.vente.suggeres, [50, 100, 150], '999 € depasse le maximum : non propose')
  assert.equal(res.corps.vente.min, 50)
  assert.equal(res.corps.vente.max, 500)
})

test('LE TEST QUI COMPTE : la Session nait chez le PROPRIETAIRE, carte seule, URL batties ici', async () => {
  remise()
  const res = await appeler(achat({ success_url: 'https://pirate.test', retour: 'https://pirate.test' }))
  assert.equal(res.code, 200)
  assert.equal(res.corps.url, 'https://checkout.stripe.test/cs_1')
  assert.deepEqual(etat.cles, ['rk_test_hote_A'], 'la cle du compte de l offre')
  const { p, o } = etat.sessions[0]
  assert.deepEqual(p.payment_method_types, ['card'])
  assert.equal(p.line_items[0].price_data.unit_amount, 15000)
  assert.equal(p.success_url, `https://hote.test/offrir/${JETON_OFFRE}?paiement=ok`)
  // La provenance revient avec un paiement annulé (spec §19) : rien n'est stocké chez l'acheteur.
  assert.equal(p.cancel_url, `https://hote.test/offrir/${JETON_OFFRE}?paiement=annule&utm_source=ofurofutari`)
  assert.equal(p.customer_email, 'marie@exemple.fr')
  assert.equal(p.metadata.source, 'hotesmart-bon')
  assert.equal(p.metadata.offer_id, 'offre-1')
  assert.equal(p.metadata.utm_source, 'ofurofutari')
  assert.deepEqual(p.payment_intent_data.metadata, { source: 'hotesmart-bon', offer_id: 'offre-1' },
    'sans elles, un remboursement fait dans Stripe ne dirait pas qu il concerne un bon')
  assert.ok(!/Hôte|HoteSmart/i.test(p.line_items[0].price_data.product_data.name), 'marque blanche')
  // D23 (review, constat 4) : le nom lu sur la page de paiement Stripe dit « Carte cadeau »
  assert.match(p.line_items[0].price_data.product_data.name, /^Carte cadeau « .+ »$/)
  assert.match(o.idempotencyKey, /^bon_[0-9a-f]{48}$/)
  for (const v of Object.values(p.metadata)) assert.ok(String(v).length <= 500, 'limite Stripe des metadata')
})

test('review 2.6 : la cle d idempotence couvre l e-mail TEL QU ENVOYE a Stripe', async () => {
  // Une majuscule corrigee dans la minute change `customer_email` : la cle
  // doit changer aussi, sinon Stripe refuse la cle rejouee avec d'autres
  // parametres et l'acheteur lit « paiement indisponible ».
  remise()
  await appeler(achat())
  await appeler(achat({ acheteur: { nom: 'Marie Dupont', email: 'Marie@exemple.fr' } }))
  const [a, b] = etat.sessions
  assert.notEqual(a.p.customer_email, b.p.customer_email)
  assert.notEqual(a.o.idempotencyKey, b.o.idempotencyKey)
})

test('review 3.1 : SANS webhook, l achat est refuse AVANT Stripe, et la page le sait', async () => {
  // Une cle restreinte sans le droit Webhook : le paiement aboutirait chez
  // Stripe sans que rien ne le sache — ni bon, ni e-mail, ni alarme.
  remise()
  etat.compte = { user_id: A, mode: 'live', webhook_endpoint_id: null, webhook_secret_cipher: null }
  const r = await appeler(achat())
  assert.equal(r.code, 409)
  assert.equal(r.corps.error, 'paiement_non_configure')
  assert.equal(etat.sessions.length, 0, 'aucune Session')
  const lu = base.requetes.find(q => q.table === 'stripe_accounts')
  assert.equal(filtre(lu, 'user_id'), A, 'le compte de l offre, pas un autre')
  const g = await appeler({ method: 'GET', query: { page: 'offrir', offre: JETON_OFFRE } })
  assert.deepEqual(g.corps.vente.paiement, { actif: false, mode: 'live' })
  assert.doesNotMatch(JSON.stringify(g.corps), /we_1|webhook|cipher/, 'rien du compte Stripe ne sort')
})

test('review 3.2 : la page d achat connait le MODE du paiement', async () => {
  remise()
  const g = await appeler({ method: 'GET', query: { page: 'offrir', offre: JETON_OFFRE } })
  assert.deepEqual(g.corps.vente.paiement, { actif: true, mode: 'test' })
  const u = await appeler({ method: 'GET', query: { page: 'utiliser', offre: JETON_OFFRE } })
  assert.equal(u.corps.vente, undefined)
  assert.equal(base.requetes.filter(q => q.table === 'stripe_accounts').length, 1, 'la page Utiliser ne lit pas le compte Stripe')
})

test('montant, date et champs sont controles AVANT Stripe', async () => {
  for (const [extra, code] of [
    [{ montant: 49 }, 'montant_trop_bas'], [{ montant: 501 }, 'montant_trop_haut'], [{ montant: 75.5 }, 'montant_invalide'],
    [{ debut: '2020-01-01' }, 'debut_passe'], [{ acheteur: { nom: 'M', email: 'faux' } }, 'email_invalide'],
    [{ acheteur: { nom: '', email: 'a@b.fr' } }, 'nom_manquant'], [{ beneficiaires: ' ' }, 'beneficiaire_manquant']
  ]) {
    remise()
    const res = await appeler(achat(extra))
    assert.equal(res.code, 400, JSON.stringify(extra))
    assert.equal(res.corps.error, code)
    assert.equal(etat.sessions.length, 0, 'aucune Session')
  }
})

test('le message est borne pour tenir dans les metadata Stripe', async () => {
  remise()
  await appeler(achat({ message: 'x'.repeat(2000) }))
  assert.equal(etat.sessions[0].p.metadata.message.length, 300)
})

test('LE TEST QUI COMPTE : le bon imprimable s ouvre par l EMPREINTE du jeton', async () => {
  remise()
  const jeton = 'j'.repeat(43)
  etat.bon = { id: 'b1', user_id: A, offer_id: 'offre-1', code_chiffre: chiffrer('RQND-7KQ2M-X9HTA'), initial_cents: 15000, currency: 'EUR',
    starts_on: '2027-01-05', expires_on: '2028-01-05', status: 'active', recipient_names: 'Léa', from_name: 'Marie', message: '', lang: 'fr',
    print_token_hash: crypto.createHash('sha256').update(jeton).digest('hex') }
  const res = await appeler({ method: 'POST', body: { action: 'lire', jeton } })
  assert.equal(res.code, 200)
  assert.equal(res.corps.bon.code, 'RQND-7KQ2M-X9HTA')
  assert.match(res.corps.bon.qr_svg, /^<svg /)
  const lu = base.requetes.find(r => r.table === 'gift_cards')
  assert.equal(filtre(lu, 'print_token_hash'), etat.bon.print_token_hash, 'jamais le jeton en clair en base')
  const offre = base.requetes.find(r => r.table === 'gift_card_offers')
  assert.equal(filtre(offre, 'user_id'), A, 'l offre lue sur le compte du bon')
})

test('un jeton mal forme est refuse SANS requete ; un bon annule le dit', async () => {
  remise()
  const res = await appeler({ method: 'POST', body: { action: 'lire', jeton: 'trop-court' } })
  assert.equal(res.code, 404)
  assert.equal(base.requetes.length, 0)
  etat.bon = { id: 'b1', user_id: A, status: 'cancelled', lang: 'es' }
  const r2 = await appeler({ method: 'POST', body: { action: 'lire', jeton: 'k'.repeat(43) } })
  assert.equal(r2.corps.annule, true)
  assert.ok(!('bon' in r2.corps), 'aucun code pour un bon annule')
})

// ─── D22 (Thierry, 1er decembre 2026) : un QR par logement, vers son site ────
test('LE TEST QUI COMPTE : la lecture du bon dessine un QR par logement depuis site_url, et le petit QR des informations', async () => {
  remise()
  const qrcode = require('qrcode')
  const O = { type: 'svg', margin: 0, errorCorrectionLevel: 'M', color: { dark: '#1B2340', light: '#0000' } }
  etat.offre = { ...OFFRE, content: { fr: { titre: 'Rien que nous deux', biens: {
    p1: { nom: 'La bulle', site: 'coeurdevie65.com/la-bulle' },
    p2: { nom: 'Ofuro', site: 'javascript:alert(1)' },
    p3: { nom: 'Troisième', site: 'ofurofutari.fr' },
    p4: { nom: 'Sans site' }
  } } } }
  etat.biens = ['p1', 'p2', 'p3', 'p4'].map(id => ({ property_id: id, user_id: A, properties: { name: id } }))
  const jeton = 'k'.repeat(43)
  etat.bon = { id: 'b2', user_id: A, offer_id: 'offre-1', code_chiffre: chiffrer('RQND-7KQ2M-X9HTA'), initial_cents: 5000, currency: 'EUR',
    starts_on: '2027-01-05', expires_on: '2028-01-05', status: 'active', recipient_names: 'Léa', from_name: 'Marie', message: '', lang: 'fr',
    print_token_hash: crypto.createHash('sha256').update(jeton).digest('hex') }
  const res = await appeler({ method: 'POST', body: { action: 'lire', jeton } })
  assert.equal(res.code, 200)
  const b = res.corps.bon
  assert.equal(b.biens[0].qr_svg, await qrcode.toString('https://coeurdevie65.com/la-bulle', O), 'le QR du logement mene a SON site')
  assert.equal(b.biens[1].qr_svg, '', 'un site douteux n a pas de QR')
  assert.equal(b.biens[2].qr_svg, '', 'review D22, constat 4 : le bon en montre deux, on n en dessine pas plus')
  assert.equal(b.biens[3].qr_svg, '', 'un logement sans site n a pas de QR')
  assert.equal(b.qr_svg, await qrcode.toString(b.url_utiliser, O), 'le petit QR mene a la page d informations et de conditions')
  assert.equal(b.scanner_bien, 'Découvrir ce logement')
  assert.equal(b.scanner_infos, 'Infos et conditions')
})

test('review 2 de D22, constat 1 : un QR de logement en echec laisse le bon lisible, et l echec se journalise', async () => {
  remise()
  const qrcode = require('qrcode')
  const vrai = qrcode.toString
  const erreurs = []
  const err = console.error
  qrcode.toString = (texte, o) => texte.includes('ofurofutari') ? Promise.reject(new Error('Data too long')) : vrai.call(qrcode, texte, o)
  console.error = (...a) => erreurs.push(a.join(' '))
  try {
    etat.offre = { ...OFFRE, content: { fr: { titre: 'Rien que nous deux', biens: {
      p1: { nom: 'Ofuro', site: 'ofurofutari.fr' },
      p2: { nom: 'La bulle', site: 'coeurdevie65.com/la-bulle' }
    } } } }
    etat.biens = ['p1', 'p2'].map(id => ({ property_id: id, user_id: A, properties: { name: id } }))
    const jeton = 'q'.repeat(43)
    etat.bon = { id: 'b3', user_id: A, offer_id: 'offre-1', code_chiffre: chiffrer('RQND-7KQ2M-X9HTA'), initial_cents: 5000, currency: 'EUR',
      starts_on: '2027-01-05', expires_on: '2028-01-05', status: 'active', recipient_names: 'Léa', from_name: 'Marie', message: '', lang: 'fr',
      print_token_hash: crypto.createHash('sha256').update(jeton).digest('hex') }
    const res = await appeler({ method: 'POST', body: { action: 'lire', jeton } })
    assert.equal(res.code, 200, 'le bon reste lisible')
    assert.equal(res.corps.bon.biens[0].qr_svg, '', 'le logement en echec s affiche sans QR')
    assert.match(res.corps.bon.biens[1].qr_svg, /^<svg /, 'l autre logement garde le sien')
    assert.ok(erreurs.some(e => /\[bon-public\] QR du logement 0 Data too long/.test(e)), 'l echec est journalise')
  } finally {
    qrcode.toString = vrai
    console.error = err
  }
})

test('provenance (spec §19) : encodée dans l\'adresse de retour d\'un paiement annulé, absente si vide', async () => {
  remise()
  await appeler(achat({ utm_source: 'a&b=c#d e' }))
  const u = new URL(etat.sessions[0].p.cancel_url)
  assert.equal(u.searchParams.get('paiement'), 'annule')
  assert.equal(u.searchParams.get('utm_source'), 'a&b=c#d e', 'la valeur entière, sans paramètre ni fragment injecté')
  assert.equal(u.hash, '')
  assert.equal([...u.searchParams.keys()].join(','), 'paiement,utm_source')
  assert.ok(!etat.sessions[0].p.success_url.includes('utm_source'), 'le retour payé n en a pas besoin')
  remise()
  await appeler(achat({ utm_source: '' }))
  assert.equal(etat.sessions[0].p.cancel_url, `https://hote.test/offrir/${JETON_OFFRE}?paiement=annule`)
})
