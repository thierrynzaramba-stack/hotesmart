// tests/moteur-annulation.test.js
// Spec : docs/specs/spec-annuler-rembourser.md — KB : docs/kb/moteur-reservation.md §15
//
// Annuler et rembourser une vente du moteur : les bornes du montant, l'ordre
// canal puis Stripe, le geste reserve, le rejeu, et l'absence de tout second
// ecrivain de la carte cadeau.
//
// Le temps est INJECTE (`deps.maintenant`) : les dates des fixtures sont figees.

const test = require('node:test')
const assert = require('node:assert')
const Module = require('node:module')

process.env.SUPABASE_URL = process.env.SUPABASE_URL || 'http://localhost'
process.env.SUPABASE_SERVICE_KEY = process.env.SUPABASE_SERVICE_KEY || 'test'
process.env.CHANNEL_BASE_URL = process.env.CHANNEL_BASE_URL || 'https://exemple.invalid/api/v1'
process.env.CHANNEL_API_KEY = process.env.CHANNEL_API_KEY || 'k'

// Stripe et la cle de l'hote : doubles, pour lire ce que `rembourserParDefaut`
// envoie vraiment (montant, cle d'idempotence).
const stripeAppels = []
// Les remboursements DEJA faits chez Stripe sur le paiement : un test les pose.
const stripeExistants = []
const stripeOptions = []
const origine = Module._load
Module._load = function (d) {
  if (d === 'stripe') {
    return function FauxStripe (cle, options) {
      stripeOptions.push(options)
      return { refunds: {
        list: async (params) => { stripeAppels.push({ cle, liste: params }); return { data: stripeExistants.slice(), has_more: false } },
        create: async (params, opts) => { stripeAppels.push({ cle, params, opts }); stripeExistants.push({ amount: params.amount, status: 'succeeded' }); return { id: 're_1' } }
      } }
    }
  }
  if (d === './stripe-hote') return { API_VERSION: 'test', cleDeLHote: async () => ({ ok: true, cle: 'rk_test_hote', mode: 'test' }) }
  return origine.apply(this, arguments)
}
const A = require('../lib/moteur-annulation')
Module._load = origine

const COMPTE = '11111111-1111-4111-8111-111111111111'
const MEMBRE = '33333333-3333-4333-8333-333333333333'
const BIEN = { name: 'La bulle', provider_property_id: 'prop-1', provider_room_type_id: 'rt', provider_rate_plan_id: 'rp', currency: 'EUR' }
const AUJ = new Date('2027-01-05T10:00:00Z')        // 5 janvier 2027, Paris

const tentative = (extra = {}) => ({
  id: 'att-1', user_id: COMPTE, property_id: 'uuid-bien', status: 'booked',
  arrival: '2027-01-19', departure: '2027-01-20', guests: 2,
  amount_cents: 12000, gift_card_id: 'gc-1', gift_card_cents: 5000, currency: 'EUR',
  cancellation_policy: 'j7', payment_intent_id: 'pi_1', provider_booking_id: 'bk-1',
  guest_first_name: 'Thierry', guest_email: 'v@exemple.fr', lang: 'fr', paid_at: '2026-12-04T10:00:00Z',
  cancelled_at: null, cancelled_by: null, refund_cents: null, refund_base_cents: null, refund_status: null, refund_error: null,
  refund_updated_at: null,
  ...extra
})
// Un geste deja commence : `refund_updated_at` porte son dernier etat.
const commence = (etat, il, extra = {}) => tentative({ cancelled_at: il, refund_updated_at: il, refund_cents: 7000,
  refund_base_cents: 0, refund_status: etat, ...extra })
const snapshot = (extra = {}) => ({
  provider: 'channex', status: 'confirmed', source: 'Offline',
  arrival: '2027-01-19', departure: '2027-01-20', amount: 120, currency: 'EUR',
  firstName: 'Thierry', lastName: 'N', numAdult: 2, numChild: 0, otaReservationCode: 'HSM-1', ...extra
})
const RAW = { meta: { source: 'hotesmart-engine', link_label: 'site' }, customer: { name: 'Thierry', surname: 'N', mail: 'v@exemple.fr', phone: '+33600000000', language: 'fr' } }

// ─── Un faux Supabase en memoire : filtres eq / is, update, select ───────────
function fauxSupabase (lignes) {
  const journal = []
  const panne = { si: null }
  return {
    journal,
    lignes,
    panne,
    from (table) {
      const filtres = []
      let op = 'select'; let maj = null; let retour = false
      const exec = async () => {
        journal.push({ table, op, maj })
        if (op === 'update' && panne.si && panne.si(maj)) return { data: null, error: { message: 'panne passagere' } }
        const cibles = (table === 'booking_attempts' ? lignes : []).filter(r => filtres.every(f => f(r)))
        if (op === 'update') {
          cibles.forEach(r => Object.assign(r, maj))
          return { data: retour ? cibles.map(r => ({ id: r.id })) : null, error: null }
        }
        return { data: cibles.map(r => ({ ...r })), error: null }
      }
      const q = {
        select () { if (op === 'update') retour = true; return q },
        update (v) { op = 'update'; maj = v; return q },
        eq (k, v) { filtres.push(r => String(r[k]) === String(v)); return q },
        is (k, v) { filtres.push(r => (r[k] ?? null) === v); return q },
        maybeSingle: () => exec().then(({ data, error }) => ({ data: data ? data[0] || null : null, error })),
        then: (ok, ko) => exec().then(ok, ko)
      }
      return q
    },
    rpc (nom) { journal.push({ rpc: nom }); return Promise.resolve({ data: null, error: null }) }
  }
}

function deps (o = {}) {
  const ordre = []
  const d = {
    ordre,
    emails: [], alarmes: [], crs: [], remb: [], lus: 0,
    annulerCRS: async (bien, id, resa) => { ordre.push('crs'); d.crs.push({ id, resa }); if (o.crsLeve) throw new Error('reseau'); return o.crs || { ok: true } },
    lireStripe: async () => { d.lus++; return o.lecture || { ok: true, rendu: o.rendu || 0 } },
    rembourser: async (sb, t, cents, opts) => { ordre.push('stripe'); d.remb.push({ t, cents, opts }); if (o.stripeLeve) throw new Error('lecture stripe_accounts'); return o.stripe || { ok: true } },
    prevenir: async (sb, t, bien, opts) => { ordre.push('email'); d.emails.push(opts.annulation); return o.mail || { ok: true } },
    alerter: async (t, bien, cause) => { d.alarmes.push(cause) },
    maintenant: () => o.maintenant || AUJ
  }
  return d
}
const annuler = (sb, d, extra = {}) => A.annuler(sb, {
  compte: COMPTE, identite: MEMBRE, bien: BIEN, snapshot: snapshot(), raw: RAW, bookingId: 'bk-1', montantCents: 7000, ...extra
}, d)

// ═══ 1. Les bornes ════════════════════════════════════════════════════════════

test('bornes : dans le delai, la part bancaire entiere est un MINIMUM', () => {
  const b = A.bornes(tentative(), '2027-01-05')
  assert.deepStrictEqual([b.total, b.carte, b.banque, b.minimum, b.maximum], [12000, 5000, 7000, 7000, 7000])
  assert.strictEqual(b.dansDelai, true)
  assert.strictEqual(b.carteRemonte, true)
})

test('bornes : la frontiere du delai est celle des cartes cadeaux (le jour J-7 compris)', () => {
  assert.strictEqual(A.bornes(tentative(), '2027-01-12').dansDelai, true, 'J-7 : encore dans le delai')
  const b = A.bornes(tentative(), '2027-01-13')
  assert.strictEqual(b.dansDelai, false, 'J-6 : hors delai')
  assert.deepStrictEqual([b.minimum, b.maximum, b.carteRemonte], [0, 7000, false])
})

test('bornes : non remboursable = minimum 0 ; tout par carte cadeau = rien a la banque', () => {
  const nr = A.bornes(tentative({ cancellation_policy: 'non_remboursable' }), '2027-01-05')
  assert.deepStrictEqual([nr.minimum, nr.maximum], [0, 7000])
  const toutCarte = A.bornes(tentative({ gift_card_cents: 12000, payment_intent_id: null }), '2027-01-05')
  assert.deepStrictEqual([toutCarte.banque, toutCarte.minimum, toutCarte.maximum, toutCarte.carteRemonte], [0, 0, 0, true])
})

test('bornes : une tentative deja remboursee chez Stripe n\'a plus rien a rendre', () => {
  const b = A.bornes(tentative({ status: 'refunded' }), '2027-01-05')
  assert.deepStrictEqual([b.banque, b.minimum, b.maximum, b.dejaRembourse], [0, 0, 0, true])
})

test('bornes : annulable jusqu\'au LENDEMAIN de l\'arrivee, pas au-dela', () => {
  assert.strictEqual(A.bornes(tentative(), '2027-01-19').annulable, true, 'le jour de l\'arrivee')
  assert.strictEqual(A.bornes(tentative(), '2027-01-20').annulable, true, 'J+1 (non-presentation)')
  assert.strictEqual(A.bornes(tentative(), '2027-01-21').annulable, false, 'J+2')
})

// ═══ 2. L'ordre et le geste ═══════════════════════════════════════════════════

test('le canal d\'ABORD, Stripe ensuite, l\'e-mail a la fin ; le geste est trace', async () => {
  const sb = fauxSupabase([tentative()]); const d = deps()
  const r = await annuler(sb, d)
  assert.strictEqual(r.ok, true)
  assert.strictEqual(r.remboursement, 'fait')
  assert.deepStrictEqual(d.ordre, ['crs', 'stripe', 'email'])
  assert.strictEqual(d.remb[0].cents, 7000)
  const t = sb.lignes[0]
  assert.strictEqual(t.refund_status, 'fait')
  assert.strictEqual(t.refund_cents, 7000)
  assert.strictEqual(t.cancelled_by, MEMBRE, 'l\'IDENTITE de qui a clique, pas le compte')
  assert.strictEqual(t.cancelled_at, AUJ.toISOString())
  assert.deepStrictEqual(d.emails[0], { rembourse: '70.00 EUR', carte_remonte: true, deja_rembourse: false, remboursement_en_attente: false })
})

test('canal qui REFUSE (4xx) : rien n\'est rembourse, et le geste est rendu', async () => {
  const sb = fauxSupabase([tentative()]); const d = deps({ crs: { ok: false, status: 422 } })
  const r = await annuler(sb, d)
  assert.strictEqual(r.ok, false)
  assert.strictEqual(r.code, 'echec_crs')
  assert.match(r.error, /Rien n'a été annulé ni remboursé/)
  assert.deepStrictEqual(d.remb, [])
  assert.deepStrictEqual(d.emails, [])
  const t = sb.lignes[0]
  assert.deepStrictEqual([t.cancelled_at, t.refund_status, t.refund_cents], [null, null, null])
})

test('REVIEW 1, CONSTAT 5 : canal sans reponse claire (coupure, 5xx) — le geste RESTE, l\'alarme sonne, rien n\'est rembourse', async () => {
  for (const o of [{ crsLeve: true }, { crs: { ok: false, status: 0 } }, { crs: { ok: false, status: 503 } }, { crs: { ok: false, status: 429 } }]) {
    const sb = fauxSupabase([tentative()]); const d = deps(o)
    const r = await annuler(sb, d)
    assert.strictEqual(r.code, 'annulation_incertaine', JSON.stringify(o))
    assert.deepStrictEqual(d.remb, [])
    assert.strictEqual(d.alarmes.length, 1)
    assert.match(d.alarmes[0], /SANS REPONSE CLAIRE.*70\.00 EUR restent a rembourser/)
    const t = sb.lignes[0]
    assert.deepStrictEqual([t.refund_status, t.refund_cents], ['annulation_en_cours', 7000], 'le geste n\'est PAS rendu')
  }
})

test('incertain puis rejeu (plus de 3 min) : reservation deja annulee chez le canal -> on rembourse sans re-annuler', async () => {
  const sb = fauxSupabase([commence('annulation_en_cours', '2027-01-05T09:00:00Z')]); const d = deps()
  const r = await annuler(sb, d, { snapshot: snapshot({ status: 'cancelled' }) })
  assert.strictEqual(r.remboursement, 'fait')
  assert.deepStrictEqual(d.ordre, ['stripe', 'email'])
  assert.strictEqual(d.emails.length, 1, 'premier vrai passage : le voyageur est prevenu')
})

test('au REJEU, un refus du canal ne rend jamais le geste (il a peut-etre deja annule)', async () => {
  const sb = fauxSupabase([commence('annulation_en_cours', '2027-01-05T09:00:00Z')]); const d = deps({ crs: { ok: false, status: 422 } })
  const r = await annuler(sb, d)
  assert.strictEqual(r.code, 'annulation_incertaine')
  assert.deepStrictEqual([sb.lignes[0].refund_status, sb.lignes[0].refund_cents], ['annulation_en_cours', 7000])
})

test('REVIEW 1, CONSTAT 2 : une exception APRES le canal ne fait pas dire « rien n\'a ete annule »', async () => {
  const sb = fauxSupabase([tentative()]); const d = deps({ stripeLeve: true })
  const r = await annuler(sb, d)
  assert.strictEqual(r.ok, true)
  assert.strictEqual(r.annulee, true)
  assert.strictEqual(r.remboursement, 'echec')
  assert.strictEqual(sb.lignes[0].refund_status, 'echec')
  assert.strictEqual(d.alarmes.length, 1)
  assert.strictEqual(d.emails.length, 1, 'le voyageur apprend l\'annulation')
})

test('Stripe en echec : annulee quand meme, alarme qui reveille, e-mail sans montant', async () => {
  const sb = fauxSupabase([tentative()]); const d = deps({ stripe: { ok: false, raison: 'charge_already_refunded' } })
  const r = await annuler(sb, d)
  assert.strictEqual(r.ok, true)
  assert.strictEqual(r.annulee, true)
  assert.strictEqual(r.remboursement, 'echec')
  assert.match(r.error, /70,00 EUR n'a pas pu partir/)
  assert.strictEqual(sb.lignes[0].refund_status, 'echec')
  assert.match(sb.lignes[0].refund_error, /charge_already_refunded/)
  assert.strictEqual(d.alarmes.length, 1)
  assert.match(d.alarmes[0], /ANNULEE.*70\.00 EUR.*REFUSE/)
  assert.deepStrictEqual(d.emails[0], { rembourse: null, carte_remonte: true, deja_rembourse: false, remboursement_en_attente: true })
})

test('rejeu apres echec : le MONTANT DU GESTE, pas celui de la page ; pas de second appel au canal', async () => {
  const sb = fauxSupabase([commence('echec', '2027-01-05T09:59:00Z')])
  const d = deps()
  const r = await annuler(sb, d, { montantCents: 1 })
  assert.strictEqual(r.remboursement, 'fait')
  assert.deepStrictEqual(d.crs, [], 'le canal a deja annule')
  assert.strictEqual(d.remb[0].cents, 7000)
  assert.deepStrictEqual(d.remb[0].opts.base, 0, 'la base du geste part avec l\'essai')
  assert.strictEqual(d.emails.length, 1, 'le voyageur apprend que l\'argent est parti')
  assert.strictEqual(d.emails[0].rembourse, '70.00 EUR')
})

test('rejeu qui echoue encore : aucun second e-mail au voyageur', async () => {
  const sb = fauxSupabase([commence('echec', '2027-01-05T09:00:00Z')])
  const d = deps({ stripe: { ok: false, raison: 'x' } })
  await annuler(sb, d)
  assert.deepStrictEqual(d.emails, [])
  assert.strictEqual(d.alarmes.length, 1)
})

test('double geste : le second clic ne lance ni canal ni remboursement', async () => {
  const sb = fauxSupabase([commence('annulation_en_cours', new Date(AUJ.getTime() - 30000).toISOString())])
  const d = deps()
  const r = await annuler(sb, d)
  assert.strictEqual(r.status, 409)
  assert.strictEqual(r.code, 'en_cours')
  assert.deepStrictEqual(d.ordre, [])
})

test('deux gestes simultanes : la reservation conditionnelle n\'en laisse passer qu\'un', async () => {
  const sb = fauxSupabase([tentative()])
  const d1 = deps(); const d2 = deps()
  // Le second lit la tentative AVANT que le premier ne la reserve : seul
  // l'update conditionnel (`cancelled_at is null`) peut les departager.
  const lecture = sb.from
  let lus = 0
  sb.from = (t) => {
    const q = lecture.call(sb, t)
    const ms = q.maybeSingle
    q.maybeSingle = async () => { const r = await ms(); lus++; return { ...r, data: r.data && { ...r.data, cancelled_at: null } } }
    return q
  }
  const [r1, r2] = await Promise.all([annuler(sb, d1), annuler(sb, d2)])
  const passes = [r1, r2].filter(r => r.ok)
  assert.strictEqual(passes.length, 1)
  assert.strictEqual(d1.remb.length + d2.remb.length, 1, 'un seul remboursement')
  assert.ok(lus >= 2)
})

test('annulation morte en route (plus de 3 min) : le rejeu refait le canal puis rembourse', async () => {
  const sb = fauxSupabase([commence('annulation_en_cours', '2027-01-05T09:00:00Z')])
  const d = deps()
  const r = await annuler(sb, d)
  assert.strictEqual(r.remboursement, 'fait')
  assert.deepStrictEqual(d.ordre, ['crs', 'stripe', 'email'])
})

test('deja annulee et remboursee : refus, rien ne repart', async () => {
  const sb = fauxSupabase([commence('fait', '2027-01-04T09:00:00Z')])
  const d = deps()
  const r = await annuler(sb, d)
  assert.strictEqual(r.code, 'deja_annulee')
  assert.deepStrictEqual(d.ordre, [])
})

// ═══ 3. Les refus avant tout geste ════════════════════════════════════════════

test('montant hors bornes : refuse AVANT de reserver le geste', async () => {
  for (const montant of [6999, 7001, -1, 70.5, '7000', null, undefined]) {
    const sb = fauxSupabase([tentative()]); const d = deps()
    const r = await annuler(sb, d, { montantCents: montant })
    assert.strictEqual(r.code, 'montant_hors_bornes', `montant ${montant}`)
    assert.deepStrictEqual([r.minimum_cents, r.maximum_cents], [7000, 7000])
    assert.strictEqual(sb.lignes[0].cancelled_at, null)
    assert.deepStrictEqual(d.ordre, [])
  }
})

test('hors delai : l\'hote peut rendre de 0 a la part bancaire (geste commercial)', async () => {
  for (const montant of [0, 3500, 7000]) {
    const sb = fauxSupabase([tentative()]); const d = deps({ maintenant: new Date('2027-01-15T10:00:00Z') })
    const r = await annuler(sb, d, { montantCents: montant })
    assert.strictEqual(r.ok, true, `montant ${montant}`)
  }
})

test('montant 0 : annulee, aucun appel a Stripe, statut « aucun »', async () => {
  const sb = fauxSupabase([tentative({ cancellation_policy: 'non_remboursable' })]); const d = deps()
  const r = await annuler(sb, d, { montantCents: 0 })
  assert.strictEqual(r.remboursement, 'aucun')
  assert.deepStrictEqual(d.ordre, ['crs', 'email'])
  assert.strictEqual(sb.lignes[0].refund_status, 'aucun')
  assert.deepStrictEqual(d.emails[0], { rembourse: null, carte_remonte: false, deja_rembourse: false, remboursement_en_attente: false })
})

test('tout par carte cadeau : rien a Stripe, la carte remontera seule', async () => {
  const sb = fauxSupabase([tentative({ gift_card_cents: 12000, payment_intent_id: null })]); const d = deps()
  const r = await annuler(sb, d, { montantCents: 0 })
  assert.strictEqual(r.remboursement, 'aucun')
  assert.deepStrictEqual(d.remb, [])
  assert.strictEqual(d.emails[0].carte_remonte, true)
})

test('trop tard (J+2), vente non confirmee, reservation deja annulee : refus sans geste', async () => {
  const cas = [
    [{ maintenant: new Date('2027-01-21T10:00:00Z') }, {}, {}, 'trop_tard'],
    [{}, { status: 'paid' }, {}, 'vente_non_annulable'],
    [{}, {}, { snapshot: snapshot({ status: 'cancelled' }) }, 'reservation_non_modifiable']
  ]
  for (const [o, t, extra, code] of cas) {
    const sb = fauxSupabase([tentative(t)]); const d = deps(o)
    const r = await annuler(sb, d, extra)
    assert.strictEqual(r.code, code)
    assert.deepStrictEqual(d.ordre, [])
    assert.strictEqual(sb.lignes[0].cancelled_at, null)
  }
})

test('aucune vente rattachee : refus, rien n\'est annule', async () => {
  const sb = fauxSupabase([]); const d = deps()
  const r = await annuler(sb, d)
  assert.strictEqual(r.code, 'vente_introuvable')
  assert.deepStrictEqual(d.ordre, [])
})

test('cloisonnement : la tentative d\'un AUTRE compte est introuvable', async () => {
  const sb = fauxSupabase([tentative({ user_id: '22222222-2222-4222-8222-222222222222' })]); const d = deps()
  const r = await annuler(sb, d)
  assert.strictEqual(r.code, 'vente_introuvable')
})

// ═══ 4. Aucun second ecrivain de la carte cadeau ══════════════════════════════

test('la carte cadeau n\'est JAMAIS touchee par ce chemin (consommateur 5 seul)', async () => {
  for (const o of [{}, { stripe: { ok: false, raison: 'x' } }]) {
    const sb = fauxSupabase([tentative()]); const d = deps(o)
    await annuler(sb, d)
    assert.deepStrictEqual(sb.journal.filter(j => j.rpc), [], 'aucun appel bon_*')
    assert.deepStrictEqual([...new Set(sb.journal.map(j => j.table))], ['booking_attempts'])
  }
})

// ═══ 5. Le payload d'annulation ═══════════════════════════════════════════════

test('payload : la somme des nuits vaut exactement le montant', () => {
  const p = A.payloadAnnulation(BIEN, snapshot({ arrival: '2027-01-19', departure: '2027-01-22', amount: 100 }), 'bk-1')
  const somme = Object.values(p.days).reduce((s, v) => s + Math.round(Number(v) * 100), 0)
  assert.strictEqual(somme, 10000)
  assert.deepStrictEqual(Object.values(p.days), ['33.33', '33.33', '33.34'])
})

test('payload sans raw (saisie manuelle) : le meme qu\'avant, nom et prenom seuls, sans meta', () => {
  const p = A.payloadAnnulation(BIEN, snapshot(), 'bk-1')
  assert.deepStrictEqual(p.customer, { name: 'Thierry', surname: 'N' })
  assert.strictEqual(p.meta, undefined)
  assert.strictEqual(p.otaReservationCode, 'HSM-1')
})

test('payload d\'une vente du moteur : client complet et marque `meta` conserves', () => {
  const p = A.payloadAnnulation(BIEN, snapshot(), 'bk-1', RAW)
  assert.strictEqual(p.customer.mail, 'v@exemple.fr')
  assert.strictEqual(p.customer.phone, '+33600000000')
  assert.deepStrictEqual(p.meta, RAW.meta)
})

// ═══ 6. Le remboursement Stripe par defaut ════════════════════════════════════

const parDefaut = (d) => ({ annulerCRS: d.annulerCRS, prevenir: d.prevenir, alerter: d.alerter, maintenant: d.maintenant })

test('Stripe : relu AVANT, puis le montant du geste, cle `bkan_` par essai, marque d\'origine', async () => {
  stripeAppels.length = 0; stripeExistants.length = 0
  const sb = fauxSupabase([tentative()])
  const r = await A.annuler(sb, { compte: COMPTE, identite: MEMBRE, bien: BIEN, snapshot: snapshot(), raw: RAW, bookingId: 'bk-1', montantCents: 7000 },
    parDefaut(deps()))
  assert.strictEqual(r.remboursement, 'fait')
  const creations = stripeAppels.filter(a => a.params)
  assert.strictEqual(creations.length, 1)
  assert.ok(stripeAppels.findIndex(a => a.liste) < stripeAppels.findIndex(a => a.params), 'Stripe est RELU avant de rendre')
  const a = creations[0]
  assert.strictEqual(a.cle, 'rk_test_hote')
  assert.deepStrictEqual(a.params, { payment_intent: 'pi_1', amount: 7000, reason: 'requested_by_customer',
    metadata: { source: 'hotesmart-annulation', tentative: 'att-1' } })
  assert.match(a.opts.idempotencyKey, /^bkan_att-1_\d+$/)
  assert.doesNotMatch(a.opts.idempotencyKey, /^bkrf_/)
})

test('REVIEW 1, CONSTAT 1 (SECURITE) : un remboursement fait A LA MAIN apres l\'alarme n\'est jamais rendu une seconde fois', async () => {
  stripeAppels.length = 0; stripeExistants.length = 0
  // Le geste a decide 7000 ; Stripe avait rendu 0 a ce moment. L'essai a
  // echoue, l'alarme est partie, Thierry a rendu 7000 a la main chez Stripe.
  stripeExistants.push({ amount: 7000, status: 'succeeded' })
  const sb = fauxSupabase([commence('echec', '2027-01-04T09:00:00Z')])
  const d = deps()
  const r = await A.annuler(sb, { compte: COMPTE, identite: MEMBRE, bien: BIEN, snapshot: snapshot({ status: 'cancelled' }), raw: RAW, bookingId: 'bk-1', montantCents: 7000 },
    parDefaut(d))
  assert.strictEqual(r.remboursement, 'fait')
  assert.strictEqual(stripeAppels.filter(a => a.params).length, 0, 'RIEN ne repart')
})

test('rendu a la main EN PARTIE : seul le reste part', async () => {
  stripeAppels.length = 0; stripeExistants.length = 0
  stripeExistants.push({ amount: 2000, status: 'succeeded' }, { amount: 9999, status: 'failed' })
  const sb = fauxSupabase([commence('echec', '2027-01-04T09:00:00Z')])
  await A.annuler(sb, { compte: COMPTE, identite: MEMBRE, bien: BIEN, snapshot: snapshot({ status: 'cancelled' }), raw: RAW, bookingId: 'bk-1', montantCents: 7000 },
    parDefaut(deps()))
  const c = stripeAppels.filter(a => a.params)
  assert.strictEqual(c.length, 1)
  assert.strictEqual(c[0].params.amount, 5000, 'un remboursement REFUSE ne compte pas comme rendu')
})

test('la base du geste : ce que Stripe avait DEJA rendu avant n\'est pas pris pour un rendu du geste', async () => {
  stripeAppels.length = 0; stripeExistants.length = 0
  stripeExistants.push({ amount: 2000, status: 'succeeded' })   // geste commercial d'avant l'annulation
  const sb = fauxSupabase([commence('echec', '2027-01-04T09:00:00Z', { refund_cents: 5000, refund_base_cents: 2000 })])
  await A.annuler(sb, { compte: COMPTE, identite: MEMBRE, bien: BIEN, snapshot: snapshot({ status: 'cancelled' }), raw: RAW, bookingId: 'bk-1', montantCents: 5000 },
    parDefaut(deps()))
  assert.strictEqual(stripeAppels.filter(a => a.params)[0].params.amount, 5000)
})

test('REVIEW 1, CONSTAT 3 : deux rejeux simultanes — un seul essai part', async () => {
  const sb = fauxSupabase([commence('echec', '2027-01-04T09:00:00Z')])
  const d1 = deps(); const d2 = deps()
  const [r1, r2] = await Promise.all([annuler(sb, d1), annuler(sb, d2)])
  assert.strictEqual(d1.remb.length + d2.remb.length, 1)
  assert.deepStrictEqual([r1, r2].map(r => r.code || r.remboursement).sort(), ['en_cours', 'fait'])
  assert.strictEqual(sb.lignes[0].refund_status, 'fait')
  assert.deepStrictEqual(d1.alarmes.concat(d2.alarmes), [], 'aucune fausse alarme')
})

test('REVIEW 1, CONSTAT 6 : un geste commercial deja rendu chez Stripe reduit le maximum', async () => {
  const sb = fauxSupabase([tentative()]); const d = deps({ rendu: 2000 })
  const trop = await annuler(sb, d, { montantCents: 7000 })
  assert.strictEqual(trop.code, 'montant_hors_bornes')
  assert.deepStrictEqual([trop.minimum_cents, trop.maximum_cents], [5000, 5000])
  const ok = await annuler(sb, deps({ rendu: 2000 }), { montantCents: 5000 })
  assert.strictEqual(ok.remboursement, 'fait')
  assert.strictEqual(sb.lignes[0].refund_base_cents, 2000)
})

test('Stripe illisible au geste : refus AVANT tout, rien n\'est annule', async () => {
  const sb = fauxSupabase([tentative()]); const d = deps({ lecture: { ok: false, raison: 'panne' } })
  const r = await annuler(sb, d)
  assert.strictEqual(r.code, 'stripe_illisible')
  assert.deepStrictEqual(d.ordre, [])
  assert.strictEqual(sb.lignes[0].cancelled_at, null)
})

test('un « en cours » se compte depuis son DERNIER etat, pas depuis le geste', async () => {
  const sb = fauxSupabase([commence('remboursement_en_cours', '2027-01-05T08:00:00Z',
    { refund_updated_at: new Date(AUJ.getTime() - 60000).toISOString() })])
  const d = deps()
  const r = await annuler(sb, d)
  assert.strictEqual(r.code, 'en_cours')
  assert.deepStrictEqual(d.ordre, [])
})

// ═══ 7. L'apercu ══════════════════════════════════════════════════════════════

test('apercu : bornes, parts et etat du geste', async () => {
  const sb = fauxSupabase([tentative()])
  const a = await A.apercu(sb, { compte: COMPTE, bookingId: 'bk-1' }, { maintenant: () => AUJ, lireStripe: async () => ({ ok: true, rendu: 0 }) })
  assert.strictEqual(a.ok, true)
  assert.deepStrictEqual(
    [a.total_cents, a.carte_cents, a.banque_cents, a.minimum_cents, a.maximum_cents, a.carte_remonte, a.politique, a.annulable, a.etat],
    [12000, 5000, 7000, 7000, 7000, true, 'j7', true, null])
  const vide = await A.apercu(fauxSupabase([]), { compte: COMPTE, bookingId: 'bk-1' }, { maintenant: () => AUJ })
  assert.strictEqual(vide.status, 404)
})

test('apercu d\'un geste commence : son etat et son montant, sans relire Stripe', async () => {
  let lus = 0
  const a = await A.apercu(fauxSupabase([commence('echec', '2027-01-05T09:00:00Z')]), { compte: COMPTE, bookingId: 'bk-1' },
    { maintenant: () => AUJ, lireStripe: async () => { lus++; return { ok: true, rendu: 0 } } })
  assert.deepStrictEqual([a.etat, a.rembourse_cents], ['echec', 7000])
  assert.strictEqual(lus, 0)
  const illisible = await A.apercu(fauxSupabase([tentative()]), { compte: COMPTE, bookingId: 'bk-1' },
    { maintenant: () => AUJ, lireStripe: async () => ({ ok: false }) })
  assert.strictEqual(illisible.code, 'stripe_illisible')
})

test('refusCertain : 4xx du canal, hors « reessayez »', () => {
  for (const s of [400, 403, 404, 409, 422]) assert.strictEqual(A.refusCertain(s), true, String(s))
  for (const s of [0, undefined, 408, 425, 429, 500, 502, 503]) assert.strictEqual(A.refusCertain(s), false, String(s))
})


// ═══ 8. Seconde review ════════════════════════════════════════════════════════

test('REVIEW 2, CONSTAT A (SECURITE) : la cle derive de l\'etat RELU, et l\'essai est borne sous le delai de 3 min', async () => {
  stripeAppels.length = 0; stripeExistants.length = 0; stripeOptions.length = 0
  stripeExistants.push({ amount: 1500, status: 'succeeded' })
  const sb = fauxSupabase([commence('echec', '2027-01-04T09:00:00Z', { refund_base_cents: 1500 })])
  await A.annuler(sb, { compte: COMPTE, identite: MEMBRE, bien: BIEN, snapshot: snapshot({ status: 'cancelled' }), raw: RAW, bookingId: 'bk-1', montantCents: 7000 },
    parDefaut(deps()))
  const c = stripeAppels.filter(a => a.params)
  assert.strictEqual(c[0].opts.idempotencyKey, 'bkan_att-1_1500', 'deux essais qui voient le meme etat envoient la meme cle')
  assert.ok(stripeOptions.every(o => o.timeout <= 20000 && o.maxNetworkRetries <= 1), 'un appel Stripe borne')
  const vercel = JSON.parse(require('node:fs').readFileSync(require('node:path').join(__dirname, '..', 'vercel.json'), 'utf8'))
  const duree = vercel.functions['api/reservation-directe.js'].maxDuration
  assert.ok(duree * 1000 < A.EN_COURS_TTL_MS, `la fonction (${duree} s) meurt avant qu'un rejeu ne puisse commencer`)
})

test('REVIEW 2, CONSTAT B : l\'etat ne s\'ecrit pas apres le canal — alarme, « annulee », aucun remboursement a l\'aveugle', async () => {
  const sb = fauxSupabase([tentative()]); const d = deps()
  sb.panne.si = (maj) => maj && maj.refund_status === 'remboursement_en_cours'
  const r = await annuler(sb, d)
  assert.strictEqual(r.ok, true)
  assert.deepStrictEqual([r.annulee, r.remboursement], [true, 'echec'])
  assert.deepStrictEqual(d.remb, [])
  assert.strictEqual(d.alarmes.length, 1)
  assert.match(d.alarmes[0], /l'etat n'a pas pu s'ecrire.*A REMBOURSER A LA MAIN/)
})

test('REVIEW 3, CONSTAT 1 : un rejeu qui trouve l\'argent deja rendu PREVIENT le voyageur (l\'essai mort n\'a peut-etre rien envoye)', async () => {
  // Premier essai : canal annule, Stripe rend 7000, puis la fonction meurt
  // avant `fait` et avant l'e-mail. Le rejeu trouve l'argent rendu.
  const sb = fauxSupabase([commence('remboursement_en_cours', '2027-01-05T09:00:00Z')])
  const d = deps({ stripe: { ok: true, rendu: 0, deja: 7000 } })
  const r = await annuler(sb, d)
  assert.strictEqual(r.remboursement, 'fait')
  assert.strictEqual(d.emails.length, 1, 'un e-mail en double vaut mieux qu\'un voyageur jamais prevenu')
  assert.strictEqual(d.emails[0].rembourse, '70.00 EUR')
})

test('un « en cours » fige qui echoue au rejeu : le voyageur recoit l\'annulation (« en cours de traitement »)', async () => {
  const sb = fauxSupabase([commence('remboursement_en_cours', '2027-01-05T09:00:00Z')])
  const d = deps({ stripe: { ok: false, raison: 'x' } })
  await annuler(sb, d)
  assert.strictEqual(d.emails.length, 1)
  assert.strictEqual(d.emails[0].remboursement_en_attente, true)
})

test('REVIEW 2, CONSTAT E : l\'alarme dit ce qui est arrive au voyageur', async () => {
  const sb1 = fauxSupabase([tentative()]); const d1 = deps({ stripe: { ok: false, raison: 'x' } })
  await annuler(sb1, d1)
  assert.match(d1.alarmes[0], /Le voyageur a ete prevenu que le remboursement est en cours/)
  assert.match(d1.alarmes[0], /REFUSE ou est SANS REPONSE.*VERIFIER chez Stripe/, 'review 3, constat 3 : verifier avant de rendre a la main')
  const sbI = fauxSupabase([tentative()]); const dI = deps({ stripe: { ok: false, raison: 'x' }, mail: { ok: false, incertain: true } })
  await annuler(sbI, dI)
  assert.match(dI.alarmes[0], /PEUT-ETRE parti/, 'review 3, constat 2')
  const sb2 = fauxSupabase([tentative()]); const d2 = deps({ stripe: { ok: false, raison: 'x' }, mail: { ok: false } })
  await annuler(sb2, d2)
  assert.match(d2.alarmes[0], /L'e-mail au voyageur N'EST PAS parti/)
  const sb3 = fauxSupabase([commence('echec', '2027-01-05T09:00:00Z')]); const d3 = deps({ stripe: { ok: false, raison: 'x' } })
  await annuler(sb3, d3)
  assert.match(d3.alarmes[0], /Aucun e-mail au voyageur pour ce rejeu/)
})

test('rejeu dont la reservation de l\'essai echoue : erreur dite, rien ne part', async () => {
  const sb = fauxSupabase([commence('echec', '2027-01-05T09:00:00Z')]); const d = deps()
  sb.panne.si = () => true
  const r = await annuler(sb, d)
  assert.strictEqual(r.code, 'etat_illisible')
  assert.deepStrictEqual(d.ordre, [])
})
