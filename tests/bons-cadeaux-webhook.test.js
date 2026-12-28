// tests/bons-cadeaux-webhook.test.js
// Spec : docs/specs/spec-bons-cadeaux.md §6.1 (points 4 a 8) — KB : docs/kb/bons-cadeaux.md
//
// LES EVENEMENTS STRIPE D'UN BON, sur une base double qui APPLIQUE ses filtres
// (REVIEW.md regle 22). Ce qu'on prouve :
//   - la valeur du bon vient de la Session SIGNEE, jamais des metadata ;
//   - une offre d'un AUTRE compte ne cree rien, et l'argent pris sonne ;
//   - l'e-mail part une fois, se replie, et ne se rejoue jamais apres une issue
//     incertaine ;
//   - un remboursement s'applique par son CUMUL, et sonne s'il depasse le reste.

const test = require('node:test')
const assert = require('node:assert')
const crypto = require('crypto')

process.env.SUPABASE_URL = process.env.SUPABASE_URL || 'http://localhost'
process.env.SUPABASE_SERVICE_KEY = process.env.SUPABASE_SERVICE_KEY || 'test'
process.env.BOOKING_SECRET_ENCRYPTION_KEY = crypto.randomBytes(32).toString('base64')
process.env.APP_URL = 'https://hote.test/'

const { baseEnregistreuse, filtre } = require('./outils/base-enregistreuse')
const { traiter } = require('../lib/bons-cadeaux/webhook')
const { chiffrer, dechiffrer } = require('../lib/chiffrement')

const A = '11111111-1111-4111-8111-111111111111'
const B = '22222222-2222-4222-8222-222222222222'
const OFFRE = { id: 'offre-1', user_id: A, token: 'o'.repeat(43), name: 'Rien que nous deux', code_prefix: 'RQND', validity_months: 12, currency: 'EUR', content: { fr: { marque: 'Cœur de vie' } } }

function session (extra = {}) {
  return {
    id: 'cs_1', object: 'checkout.session', payment_status: 'paid',
    amount_total: 15000, currency: 'eur', payment_intent: 'pi_1',
    customer_details: { email: 'marie@exemple.fr', name: 'Marie Dupont' },
    metadata: {
      source: 'hotesmart-bon', offer_id: 'offre-1', starts_on: '2027-01-05',
      buyer_name: 'Marie Dupont', recipient_names: 'Léa et Tom', from_name: 'Marie',
      message: 'Bon séjour', lang: 'fr', utm_source: 'ofurofutari',
      // ⚠ Un champ que personne ne doit lire : la valeur vient de amount_total.
      initial_cents: '1'
    },
    ...extra
  }
}
const evt = (type, objet) => ({ type, data: { object: objet } })
const projeter = (ligne, colonnes) => {
  if (!colonnes || colonnes.trim() === '*') return ligne
  const o = {}
  for (const c of colonnes.split(',').map(x => x.trim())) if (c in ligne) o[c] = ligne[c]
  return o
}

// Un monde : l'offre de A, un bon cree par la fonction SQL, et ses statuts.
function monde ({ offre = OFFRE, bonCree = true, statutEmail = null, statutHote = null, reserveVide = false, statut = 'active', emailA = null } = {}) {
  const bon = {
    id: 'bon-1', user_id: A, offer_id: offre && offre.id, code_chiffre: chiffrer('RQND-7KQ2M-X9HTA'), code_fin: '9HTA',
    initial_cents: 15000, balance_cents: 15000, currency: 'EUR', starts_on: '2027-01-05', expires_on: '2028-01-05',
    status: statut, buyer_email_at: emailA, buyer_name: 'Marie Dupont', buyer_email: 'marie@exemple.fr', recipient_names: 'Léa et Tom',
    from_name: 'Marie', message: 'Bon séjour', lang: 'fr', buyer_email_status: statutEmail, host_email_status: statutHote
  }
  const rpcs = []
  const { client, requetes } = baseEnregistreuse((r) => {
    if (r.table === 'gift_card_offers') return { data: offre }
    if (r.table === 'gift_card_offer_properties') return { data: [{ property_id: 'p1', user_id: A, properties: { name: 'Ofuro Futari' } }] }
    // ⚠ Le double ne rend QUE les colonnes demandees (review 2 du lot A1,
    // constat 1) : une colonne oubliee dans un select se lit `undefined`, comme
    // en production — rendre la ligne entiere avait cache un oubli.
    if (r.table === 'gift_cards' && r.op === 'select') return { data: projeter(bon, r.colonnes) }
    if (r.table === 'gift_cards' && r.op === 'update') {
      if (reserveVide && r.charge.buyer_email_status === 'en_cours') return { data: [] }
      // L'ecriture conditionnelle « en_cours -> incertain » ne passe que si le statut l'est encore.
      const cond = r.filtres.find(f => f[0] === 'eq' && f[1] === 'buyer_email_status')
      if (cond && bon.buyer_email_status !== cond[2]) return { data: [] }
      Object.assign(bon, r.charge)
      return { data: [{ id: bon.id }] }
    }
    return { data: null }
  }, {
    rpc: (nom, args) => {
      rpcs.push({ nom, args })
      if (nom === 'bon_creer') return { data: [{ bon_id: 'bon-1', cree: bonCree, fin_le: '2028-01-05' }], error: null }
      if (nom === 'bon_appliquer_remboursement') return { data: { applique: 3000, alarme: args.p_cumul > 15000, utilise: 0 }, error: null }
      return { data: null, error: null }
    }
  })
  const envois = { hote: [], plateforme: [], alertes: [] }
  const deps = {
    supabase: client,
    envoyerHtml: async (m) => { envois.hote.push(m); return { ok: true } },
    sendPlatformEmail: async (to, sujet, html) => { envois.plateforme.push({ to, sujet, html }); return { ok: true } },
    destinataireHote: async () => ({ ok: true, email: 'hote@exemple.fr' }),
    reportIncident: async (type, o) => { envois.alertes.push({ type, ...o }) },
    cleDeLHote: async () => ({ ok: true, cle: 'rk_test_x' }),
    stripeDe: () => ({ paymentIntents: { retrieve: async () => ({ latest_charge: { amount_refunded: 0 } }) } })
  }
  return { client, requetes, rpcs, bon, envois, deps }
}

const HOTE_A = { user_id: A }

test('LE TEST QUI COMPTE : la valeur du bon vient de amount_total signe, et le compte du jeton', async () => {
  const m = monde()
  await traiter(evt('checkout.session.completed', session()), HOTE_A, m.deps)
  const c = m.rpcs.find(r => r.nom === 'bon_creer')
  assert.ok(c, 'bon_creer appele')
  assert.equal(c.args.p_user, A, 'le compte est celui du jeton de webhook')
  assert.equal(c.args.p_bon.initial_cents, 15000, 'amount_total, jamais une metadata')
  assert.equal(c.args.p_bon.checkout_session_id, 'cs_1', 'l idempotence par Session')
  assert.equal(c.args.p_bon.starts_on, '2027-01-05')
  assert.equal(c.args.p_bon.currency, 'EUR')
  // Le code n'est jamais en clair dans ce qui part en base.
  assert.ok(!JSON.stringify(c.args).includes('RQND-'), 'aucun code en clair')
  assert.match(c.args.p_bon.code_hash, /^[0-9a-f]{64}$/)
  assert.match(dechiffrer(c.args.p_bon.code_chiffre), /^RQND-[2-9A-HJ-NP-Z]{5}-[2-9A-HJ-NP-Z]{5}$/)
  // L'offre est lue SUR CE COMPTE.
  const lu = m.requetes.find(r => r.table === 'gift_card_offers')
  assert.equal(filtre(lu, 'user_id'), A)
})

test('une offre INTROUVABLE ne cree rien, et l argent pris SONNE', async () => {
  const m = monde({ offre: null })
  const r = await traiter(evt('checkout.session.completed', session()), HOTE_A, m.deps)
  assert.equal(r.ignore, 'offre_inconnue')
  assert.equal(m.rpcs.length, 0, 'aucun bon cree')
  assert.equal(m.envois.alertes[0].type, 'bon_paiement_sans_bon')
  assert.equal(m.envois.alertes[0].cle, 'cs_1', 'une alerte par paiement, pas une par heure')
})

test('review 3.7 : une offre d un AUTRE compte (meme compte Stripe) ne cree rien et se TAIT', async () => {
  // Deux comptes HoteSmart sur un compte Stripe : la vente arrive aux deux
  // webhooks ; le compte proprietaire de l'offre cree le bon, l'autre se tait.
  const m = monde({ offre: { ...OFFRE, user_id: B } })
  const r = await traiter(evt('checkout.session.completed', session()), HOTE_A, m.deps)
  assert.equal(r.ignore, 'offre_autre_compte')
  assert.equal(m.rpcs.length, 0, 'aucun bon cree sur le compte A')
  assert.equal(m.envois.alertes.length, 0)
  const lus = m.requetes.filter(x => x.table === 'gift_card_offers')
  assert.equal(filtre(lus[0], 'user_id'), A, 'la creation ne lit que l offre du compte')
  assert.equal(lus[1].colonnes, 'id', 'la seconde lecture ne prend que l existence')
})

test('review 3.5 : un paiement dans une AUTRE devise que l offre ne cree rien et SONNE', async () => {
  const m = monde()
  const r = await traiter(evt('checkout.session.completed', session({ currency: 'usd' })), HOTE_A, m.deps)
  assert.equal(r.ignore, 'devise_differente')
  assert.equal(m.rpcs.length, 0)
  assert.equal(m.envois.alertes[0].type, 'bon_paiement_sans_bon')
  assert.equal(m.envois.alertes[0].cle, 'cs_1')
})

test('review 3.2 : le mode de l evenement signe est garde sur le bon', async () => {
  const live = monde()
  await traiter({ ...evt('checkout.session.completed', session()), livemode: true }, HOTE_A, live.deps)
  assert.equal(live.rpcs.find(r => r.nom === 'bon_creer').args.p_bon.livemode, true)
  const essai = monde()
  await traiter({ ...evt('checkout.session.completed', session()), livemode: false }, HOTE_A, essai.deps)
  assert.equal(essai.rpcs.find(r => r.nom === 'bon_creer').args.p_bon.livemode, false)
  const muet = monde()
  await traiter(evt('checkout.session.completed', session()), HOTE_A, muet.deps)
  assert.equal(muet.rpcs.find(r => r.nom === 'bon_creer').args.p_bon.livemode, false, 'sans mode dit, ce n est pas de l argent')
})

test('review 3.2 : un bon de TEST le dit, a l acheteur et a l hote', async () => {
  const m = monde()
  m.bon.livemode = false
  await traiter(evt('checkout.session.completed', session()), HOTE_A, m.deps)
  const [acheteur, hote] = m.envois.hote
  assert.match(acheteur.sujet, /^\[TEST\] /)
  assert.match(acheteur.html, /CARTE DE TEST/)
  assert.match(hote.sujet, /^\[TEST\] /)
  const vrai = monde()
  vrai.bon.livemode = true
  await traiter(evt('checkout.session.completed', session()), HOTE_A, vrai.deps)
  assert.doesNotMatch(vrai.envois.hote[0].sujet, /TEST/)
})

test('review 3.3 : une creation en echec est marquee « sonne » ; un remboursement trop tot, « attendu »', async () => {
  const m = monde()
  m.deps.chiffrer = () => { throw new Error('cle de chiffrement absente') }
  await assert.rejects(traiter(evt('checkout.session.completed', session()), HOTE_A, m.deps), e => e.sonne === true)
  const r = monde()
  r.client.from = ((orig) => (t) => t === 'gift_cards' ? { select: () => ({ eq: () => ({ eq: () => ({ maybeSingle: async () => ({ data: null, error: null }) }) }) }) } : orig(t))(r.client.from)
  r.deps.maintenant = () => new Date('2026-12-01T10:00:00Z')
  const recent = Date.parse('2026-12-01T09:30:00Z') / 1000
  await assert.rejects(traiter(evt('charge.refunded', { payment_intent: 'pi_1', created: recent, amount_refunded: 15000, currency: 'eur', metadata: { source: 'hotesmart-bon', offer_id: 'offre-1' } }), HOTE_A, r.deps), e => e.attendu === true)
})

test('review 3.10 : un repli COUPE est une issue incertaine, jamais « aucun e-mail parti »', async () => {
  const m = monde()
  m.deps.envoyerHtml = async () => ({ ok: false, raison: 'pas de cle Brevo' })
  m.deps.sendPlatformEmail = async () => ({ ok: false, incertain: true, error: 'socket hang up' })
  await traiter(evt('checkout.session.completed', session()), HOTE_A, m.deps)
  assert.equal(m.bon.buyer_email_status, 'incertain')
  assert.ok(m.envois.alertes.some(a => a.type === 'bon_email_incertain' && /NON CONFIRME/.test(a.detail)))
  assert.ok(!m.envois.alertes.some(a => a.type === 'bon_email_non_envoye'))
})

test('une Session terminee SANS paiement ne cree aucun bon', async () => {
  const m = monde()
  const r = await traiter(evt('checkout.session.completed', session({ payment_status: 'unpaid' })), HOTE_A, m.deps)
  assert.equal(r.ignore, 'non_paye')
  assert.equal(m.rpcs.length, 0)
})

test('l e-mail part par le canal de l hote, avec un lien imprimable dont SEULE l empreinte est en base', async () => {
  const m = monde()
  await traiter(evt('checkout.session.completed', session()), HOTE_A, m.deps)
  assert.equal(m.envois.hote.length, 2, 'acheteur puis hote')
  const a = m.envois.hote[0]
  assert.equal(a.destinataire, 'marie@exemple.fr')
  const lien = a.html.match(/https:\/\/hote\.test\/bon#([A-Za-z0-9_-]{43})/)
  assert.ok(lien, 'lien vers le bon imprimable, jeton dans le FRAGMENT')
  const empreinte = crypto.createHash('sha256').update(lien[1]).digest('hex')
  assert.equal(m.bon.print_token_hash, empreinte, 'la base garde l empreinte du jeton envoye')
  assert.ok(a.html.includes('https://hote.test/utiliser/' + OFFRE.token + '#RQND-7KQ2M-X9HTA'), 'lien « Utiliser mon bon » avec le code en fragment')
  assert.equal(m.bon.buyer_email_status, 'envoye')
  assert.equal(m.envois.hote[1].destinataire, 'hote@exemple.fr')
  assert.equal(m.bon.host_email_status, 'envoye')
  assert.equal(m.envois.plateforme.length, 0)
})

test('LE TEST QUI COMPTE : un envoi RESERVE ailleurs ne part pas une seconde fois', async () => {
  // Deux livraisons simultanees : la seconde ne trouve plus le statut vide.
  const m = monde({ reserveVide: true })
  await traiter(evt('checkout.session.completed', session()), HOTE_A, m.deps)
  assert.equal(m.envois.hote.filter(e => e.destinataire === 'marie@exemple.fr').length, 0)
  const reserve = m.requetes.find(r => r.table === 'gift_cards' && r.op === 'update' && r.charge.buyer_email_status === 'en_cours')
  assert.ok(reserve.filtres.some(f => f[0] === 'is' && f[1] === 'buyer_email_status' && f[2] === null),
    'la reservation est CONDITIONNELLE au statut vide')
})

test('un rejeu de Stripe sur un bon deja envoye n envoie rien', async () => {
  const m = monde({ bonCree: false, statutEmail: 'envoye', statutHote: 'envoye' })
  await traiter(evt('checkout.session.completed', session()), HOTE_A, m.deps)
  assert.equal(m.envois.hote.length + m.envois.plateforme.length, 0)
})

test('issue INCERTAINE : aucun repli, statut incertain, alarme', async () => {
  const m = monde()
  m.deps.envoyerHtml = async (x) => { m.envois.hote.push(x); return x.destinataire === 'marie@exemple.fr' ? { ok: false, incertain: true, raison: 'brevo_injoignable' } : { ok: true } }
  await traiter(evt('checkout.session.completed', session()), HOTE_A, m.deps)
  assert.equal(m.envois.plateforme.length, 0, 'jamais deux e-mails pour un paiement')
  assert.equal(m.bon.buyer_email_status, 'incertain')
  assert.ok(m.envois.alertes.some(a => a.type === 'bon_email_incertain'))
})

test('canal de l hote indisponible : repli plateforme, statut repli, incident sans SMS', async () => {
  const m = monde()
  m.deps.envoyerHtml = async (x) => { m.envois.hote.push(x); return { ok: false, permanent: true, raison: 'brevo_non_configure' } }
  await traiter(evt('checkout.session.completed', session()), HOTE_A, m.deps)
  assert.equal(m.envois.plateforme[0].to, 'marie@exemple.fr')
  assert.equal(m.bon.buyer_email_status, 'repli')
  assert.ok(m.envois.alertes.some(a => a.type === 'bon_email_repli'))
  assert.ok(require('../lib/founder-notify').SANS_SMS.has('bon_email_repli'))
})

test('les deux canaux muets : statut echec et alarme qui REVEILLE', async () => {
  const m = monde()
  m.deps.envoyerHtml = async () => ({ ok: false, raison: 'brevo_500' })
  m.deps.sendPlatformEmail = async () => ({ ok: false, error: 'ALERT_BREVO_API_KEY absente' })
  await traiter(evt('checkout.session.completed', session()), HOTE_A, m.deps)
  assert.equal(m.bon.buyer_email_status, 'echec')
  assert.ok(m.envois.alertes.some(a => a.type === 'bon_email_non_envoye'))
  assert.ok(!require('../lib/founder-notify').SANS_SMS.has('bon_email_non_envoye'))
})

test('un remboursement deja fait AVANT la creation est applique aussitot', async () => {
  const m = monde()
  m.deps.stripeDe = () => ({ paymentIntents: { retrieve: async (id) => { assert.equal(id, 'pi_1'); return { latest_charge: { amount_refunded: 3000 } } } } })
  await traiter(evt('checkout.session.completed', session()), HOTE_A, m.deps)
  const r = m.rpcs.find(x => x.nom === 'bon_appliquer_remboursement')
  assert.deepEqual(r && r.args, { p_user: A, p_bon: 'bon-1', p_cumul: 3000 })
})

test('charge.refunded : le CUMUL Stripe va a la fonction SQL, sur le bon de CE compte', async () => {
  const m = monde()
  await traiter(evt('charge.refunded', { payment_intent: 'pi_1', amount: 15000, amount_refunded: 3000, refunded: false }), HOTE_A, m.deps)
  const r = m.rpcs.find(x => x.nom === 'bon_appliquer_remboursement')
  assert.deepEqual(r.args, { p_user: A, p_bon: 'bon-1', p_cumul: 3000 }, 'un partiel N EST PAS ignore pour un bon')
  const lu = m.requetes.find(x => x.table === 'gift_cards' && x.op === 'select')
  assert.equal(filtre(lu, 'payment_intent_id'), 'pi_1')
  assert.equal(filtre(lu, 'user_id'), A)
  assert.equal(m.envois.alertes.length, 0)
})

test('l alarme rendue par la fonction SQL (rendu > reste) est RELAYEE', async () => {
  // ⚠ Ce test prouve le RELAIS : ici, l'alarme vient du double RPC. Le calcul
  // lui-meme est eprouve sur un vrai Postgres, tests/bons-cadeaux-sql.test.js.
  const m = monde()
  await traiter(evt('charge.refunded', { payment_intent: 'pi_1', amount: 20000, amount_refunded: 20000, refunded: true }), HOTE_A, m.deps)
  assert.ok(m.envois.alertes.some(a => a.type === 'bon_rembourse_apres_usage'))
  assert.ok(!require('../lib/founder-notify').SANS_SMS.has('bon_rembourse_apres_usage'))
})

test('chaque type d alerte des bons a un libelle lisible', () => {
  const { LABELS } = require('../lib/founder-notify')
  for (const t of ['bon_paiement_sans_bon', 'bon_email_non_envoye', 'bon_email_incertain', 'bon_email_repli',
    'bon_vente_non_annoncee', 'bon_rembourse_apres_usage', 'bon_module_indisponible', 'bon_relecture_impossible',
    'bon_remboursement_non_applique', 'bon_evenement_en_echec']) {
    assert.ok(LABELS[t], `${t} sans libelle : l e-mail fondateur afficherait le code brut`)
  }
})

// ─── Les constats de la review du lot A1 ─────────────────────────────────────

test('review 1 : une relecture du paiement en echec SONNE (sans SMS)', async () => {
  const m = monde()
  m.deps.stripeDe = () => ({ paymentIntents: { retrieve: async () => { throw new Error('403 permission') } } })
  await traiter(evt('checkout.session.completed', session()), HOTE_A, m.deps)
  assert.ok(m.envois.alertes.some(a => a.type === 'bon_relecture_impossible'))
  assert.ok(require('../lib/founder-notify').SANS_SMS.has('bon_relecture_impossible'))
  m.deps.cleDeLHote = async () => ({ ok: false, raison: 'non_connecte' })
  m.envois.alertes.length = 0
  await traiter(evt('checkout.session.completed', session()), HOTE_A, m.deps)
  assert.ok(m.envois.alertes.some(a => a.type === 'bon_relecture_impossible'), 'cle absente : sonne aussi')
})

test('review 1 : un remboursement d un bon PAS ENCORE CREE rend une erreur (Stripe rejouera)', async () => {
  const m = monde()
  m.client.from = ((orig) => (t) => t === 'gift_cards' ? { select: () => ({ eq: () => ({ eq: () => ({ maybeSingle: async () => ({ data: null, error: null }) }) }) }) } : orig(t))(m.client.from)
  m.deps.maintenant = () => new Date('2026-12-01T10:00:00Z')
  const recent = Date.parse('2026-12-01T09:30:00Z') / 1000
  await assert.rejects(traiter(evt('charge.refunded', { payment_intent: 'pi_1', created: recent, amount_refunded: 15000, currency: 'eur', metadata: { source: 'hotesmart-bon', offer_id: 'offre-1' } }), HOTE_A, m.deps), /Stripe rejouera/)
  const vieux = Date.parse('2026-11-29T09:30:00Z') / 1000
  const r = await traiter(evt('charge.refunded', { payment_intent: 'pi_1', created: vieux, amount_refunded: 15000, currency: 'eur', metadata: { source: 'hotesmart-bon', offer_id: 'offre-1' } }), HOTE_A, m.deps)
  assert.equal(r.ignore, 'aucun_bon')
  assert.ok(m.envois.alertes.some(a => a.type === 'bon_paiement_sans_bon'), 'au-dela d un jour : on cesse et on sonne')
})

test('review 2 : une creation qui LEVE sonne avant de rendre 500', async () => {
  const m = monde()
  m.deps.chiffrer = () => { throw new Error('BOOKING_SECRET_ENCRYPTION_KEY absente') }
  await assert.rejects(traiter(evt('checkout.session.completed', session()), HOTE_A, m.deps), /BOOKING_SECRET/)
  const a = m.envois.alertes.find(x => x.type === 'bon_paiement_sans_bon')
  assert.ok(a, 'argent pris sans bon : jamais silencieux')
  assert.equal(a.cle, 'cs_1')
})

test('review 3 : un envoi reste « en cours » plus de 5 minutes devient incertain et SONNE, sans renvoi', async () => {
  const m = monde({ bonCree: false, statutEmail: 'en_cours', statutHote: 'envoye', emailA: '2026-12-01T09:00:00Z' })
  m.deps.maintenant = () => new Date('2026-12-01T09:10:00Z')
  await traiter(evt('checkout.session.completed', session()), HOTE_A, m.deps)
  assert.equal(m.envois.hote.length + m.envois.plateforme.length, 0, 'aucun renvoi')
  assert.equal(m.bon.buyer_email_status, 'incertain')
  assert.ok(m.envois.alertes.some(a => a.type === 'bon_email_incertain'))
})

test('review 3 : un envoi « en cours » depuis une minute est laisse a son auteur, et Stripe REJOUERA', async () => {
  // Review 2, constat 1 : `buyer_email_at` n'etait pas lu, donc tout « en
  // cours » passait pour perime ; et repondre 200 arretait les rejeux.
  const m = monde({ bonCree: false, statutEmail: 'en_cours', statutHote: 'envoye', emailA: '2026-12-01T09:09:00Z' })
  m.deps.maintenant = () => new Date('2026-12-01T09:10:00Z')
  await assert.rejects(traiter(evt('checkout.session.completed', session()), HOTE_A, m.deps), /autre livraison/)
  assert.equal(m.bon.buyer_email_status, 'en_cours')
  assert.equal(m.envois.hote.length + m.envois.plateforme.length, 0)
  assert.equal(m.envois.alertes.length, 0, 'une livraison concurrente n est pas une panne')
  // Le rejeu, six minutes plus tard, trouve l'envoi perime : il sonne.
  m.deps.maintenant = () => new Date('2026-12-01T09:15:00Z')
  await traiter(evt('checkout.session.completed', session()), HOTE_A, m.deps)
  assert.equal(m.bon.buyer_email_status, 'incertain')
  assert.ok(m.envois.alertes.some(a => a.type === 'bon_email_incertain'))
})

test('review 3 : une exception APRES la reservation laisse « incertain » et sonne', async () => {
  const m = monde()
  m.deps.dechiffrer = () => 'RQND-7KQ2M-X9HTA'
  m.deps.envoyerHtml = async (x) => { if (x.destinataire === 'marie@exemple.fr') throw new Error('coupure'); return { ok: true } }
  await traiter(evt('checkout.session.completed', session()), HOTE_A, m.deps)
  assert.equal(m.envois.plateforme.filter(e => e.to === 'marie@exemple.fr').length, 0, 'pas de repli : on ne sait pas')
  assert.equal(m.bon.buyer_email_status, 'incertain')
  assert.ok(m.envois.alertes.some(a => a.type === 'bon_email_incertain'))
})

test('review 4 : un bon deja ANNULE a sa creation n annonce rien', async () => {
  const m = monde({ statut: 'cancelled' })
  await traiter(evt('checkout.session.completed', session()), HOTE_A, m.deps)
  assert.equal(m.envois.hote.length + m.envois.plateforme.length, 0)
})

test('review 6 : l annonce a l hote d issue incertaine ne se replie pas, et sonne', async () => {
  const m = monde()
  m.deps.envoyerHtml = async (x) => (x.destinataire === 'hote@exemple.fr' ? { ok: false, incertain: true, raison: 'coupure' } : { ok: true })
  await traiter(evt('checkout.session.completed', session()), HOTE_A, m.deps)
  assert.equal(m.envois.plateforme.length, 0)
  assert.ok(m.envois.alertes.some(a => a.type === 'bon_vente_non_annoncee'))
})

test('review 8 : un remboursement dans une AUTRE devise n est pas applique', async () => {
  const m = monde()
  m.client.from = ((orig) => (t) => t === 'gift_cards' ? { select: () => ({ eq: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { id: 'bon-1', currency: 'EUR' }, error: null }) }) }) }) } : orig(t))(m.client.from)
  await traiter(evt('charge.refunded', { payment_intent: 'pi_1', amount_refunded: 3000, currency: 'usd' }), HOTE_A, m.deps)
  assert.equal(m.rpcs.filter(r => r.nom === 'bon_appliquer_remboursement').length, 0)
  // Review 2, constat 3 : pas « reste gele » — la carte reste ACTIVE, l'alerte le dit (D23 : « carte », au feminin).
  assert.ok(m.envois.alertes.some(a => a.type === 'bon_remboursement_non_applique' && /la carte reste ACTIVE/.test(a.detail)))
  assert.ok(!require('../lib/founder-notify').SANS_SMS.has('bon_remboursement_non_applique'))
})

// ─── Les constats de la seconde review (diff des correctifs) ────────────────

test('review 2.2 : une exception ENTRE la creation et l envoi sonne, puis rend 500', async () => {
  const m = monde()
  const orig = m.client.from
  m.client.from = (t) => (t === 'gift_card_offer_properties'
    ? { select: () => ({ eq: () => ({ eq: async () => ({ data: null, error: { message: 'base en panne' } }) }) }) }
    : orig(t))
  await assert.rejects(traiter(evt('checkout.session.completed', session()), HOTE_A, m.deps), /base en panne/)
  const a = m.envois.alertes.find(x => x.type === 'bon_email_non_envoye')
  assert.ok(a, 'acheteur paye, bon cree, rien parti : jamais silencieux')
  assert.equal(a.cle, 'bon-1:rejeu')
})

test('review 2.7 : un rendu impossible est un ECHEC (rien n est parti), pas une issue incertaine', async () => {
  const m = monde()
  m.bon.starts_on = 'pas-une-date'
  await traiter(evt('checkout.session.completed', session()), HOTE_A, m.deps)
  assert.equal(m.envois.hote.filter(e => e.destinataire === 'marie@exemple.fr').length, 0)
  assert.equal(m.bon.buyer_email_status, 'echec')
  assert.ok(m.envois.alertes.some(a => a.type === 'bon_email_non_envoye' && /rendu impossible/.test(a.detail)))
  assert.ok(!m.envois.alertes.some(a => a.type === 'bon_email_incertain'))
})

test('review 2.8 : une annonce a l hote restee « en cours » sonne apres 5 minutes, sans renvoi', async () => {
  const m = monde({ bonCree: false, statutEmail: 'envoye', statutHote: 'en_cours' })
  m.bon.host_email_at = '2026-12-01T09:09:00Z'
  m.deps.maintenant = () => new Date('2026-12-01T09:10:00Z')
  await assert.rejects(traiter(evt('checkout.session.completed', session()), HOTE_A, m.deps), /autre livraison/)
  assert.equal(m.envois.alertes.length, 0)
  m.deps.maintenant = () => new Date('2026-12-01T09:15:00Z')
  await traiter(evt('checkout.session.completed', session()), HOTE_A, m.deps)
  assert.equal(m.envois.hote.length + m.envois.plateforme.length, 0, 'aucun renvoi')
  assert.equal(m.bon.host_email_status, 'echec')
  assert.ok(m.envois.alertes.some(a => a.type === 'bon_vente_non_annoncee'))
})

test('review 2.8 : la reservation de l annonce a l hote pose son horodatage', async () => {
  const m = monde()
  m.deps.maintenant = () => new Date('2026-12-01T09:10:00Z')
  await traiter(evt('checkout.session.completed', session()), HOTE_A, m.deps)
  const r = m.requetes.find(x => x.table === 'gift_cards' && x.op === 'update' && x.charge.host_email_status === 'en_cours')
  assert.equal(r.charge.host_email_at, '2026-12-01T09:10:00.000Z')
})

test('review 2.9 : le remboursement d un paiement SANS offre sur ce compte ne fait ni attendre ni sonner', async () => {
  const m = monde()
  m.client.from = ((orig) => (t) => t === 'gift_cards' ? { select: () => ({ eq: () => ({ eq: () => ({ maybeSingle: async () => ({ data: null, error: null }) }) }) }) } : orig(t))(m.client.from)
  m.deps.maintenant = () => new Date('2026-12-01T10:00:00Z')
  const recent = Date.parse('2026-12-01T09:30:00Z') / 1000
  const r = await traiter(evt('charge.refunded', { payment_intent: 'pi_1', created: recent, amount_refunded: 15000, currency: 'eur', metadata: { source: 'hotesmart-bon', offer_id: 'offre-de-B' } }), HOTE_A, m.deps)
  assert.equal(r.ignore, 'offre_inconnue')
  assert.equal(m.envois.alertes.length, 0, 'le paiement a deja sonne « rembourser » ; ce remboursement est le geste demande')
  const lu = m.requetes.find(x => x.table === 'gift_card_offers')
  assert.equal(filtre(lu, 'user_id'), A, 'l offre se cherche sur le compte du jeton')
})

test('provenance (14 décembre 2026) : l\'e-mail à l\'hôte dit d\'où vient la vente, relue en base', async () => {
  const m = monde()
  m.bon.source = 'coeurdevie65.com'
  await traiter(evt('checkout.session.completed', session()), HOTE_A, m.deps)
  const hote = m.envois.hote.find(e => e.destinataire === 'hote@exemple.fr')
  assert.ok(hote, 'annonce à l hôte envoyée')
  assert.match(hote.html, /Provenance<\/td><td[^>]*>Site coeurdevie65\.com</)
  // La colonne est DEMANDÉE à la relecture : le double ne rend que ce qu'on lit.
  const lu = m.requetes.find(x => x.table === 'gift_cards' && x.op === 'select')
  assert.ok(lu.colonnes.split(',').map(c => c.trim()).includes('source'))
  assert.ok(lu.colonnes.split(',').map(c => c.trim()).includes('provenance'))
  const sans = monde()
  await traiter(evt('checkout.session.completed', session()), HOTE_A, sans.deps)
  assert.match(sans.envois.hote.find(e => e.destinataire === 'hote@exemple.fr').html, /Provenance<\/td><td[^>]*>Direct \/ inconnu</)
})
