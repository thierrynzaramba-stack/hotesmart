// tests/annulation-moteur-endpoint.test.js
// Spec : docs/specs/spec-annuler-rembourser.md §7 — KB : docs/kb/moteur-reservation.md §15
//
// L'endpoint `api/reservation-directe.js` sur une vente du moteur :
//   - la garde qui MANQUAIT : un DELETE sans montant ne l'annule plus ;
//   - elle tient meme quand la colonne `raw` manque (la tentative suffit) ;
//   - la saisie manuelle garde son chemin, inchange ;
//   - l'apercu au geste, et `private, no-store` avant le premier refus.
//
// Le test LIT L'HORLOGE (l'endpoint n'injecte pas le temps) : dates relatives.

const test = require('node:test')
const assert = require('node:assert')
const Module = require('node:module')

process.env.SUPABASE_URL = process.env.SUPABASE_URL || 'http://localhost'
process.env.SUPABASE_SERVICE_KEY = process.env.SUPABASE_SERVICE_KEY || 'test'

const COMPTE = '11111111-1111-4111-8111-111111111111'
const MEMBRE = '33333333-3333-4333-8333-333333333333'
const jour = n => { const d = new Date(); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10) }
const ARRIVEE = jour(30); const DEPART = jour(31)

const etat = {}
const remise = (o = {}) => {
  etat.garde = o.garde || { ok: true, userId: MEMBRE, accountUserId: COMPTE }
  etat.gardeOpts = null
  etat.crs = []; etat.stripe = []; etat.emails = []; etat.alarmes = []
  etat.tables = {
    properties: [{ user_id: COMPTE, provider_property_id: 'prop-1', name: 'La bulle', provider: 'channex',
      provider_room_type_id: 'rt', provider_rate_plan_id: 'rp', currency: 'EUR', base_price: 100, capacity: 2 }],
    bookings_snapshot: [{ user_id: COMPTE, property_id: 'prop-1', booking_id: 'bk-1',
      snapshot: { provider: 'channex', status: 'confirmed', source: 'Offline', arrival: ARRIVEE, departure: DEPART,
        amount: 120, currency: 'EUR', firstName: 'Thierry', lastName: 'N', numAdult: 2, numChild: 0, otaReservationCode: 'HSM-1' },
      raw: o.raw !== undefined ? o.raw : { meta: { source: 'hotesmart-engine' }, customer: { name: 'Thierry', surname: 'N', mail: 'v@exemple.fr' } } }],
    booking_attempts: o.sansTentative ? [] : [{ id: 'att-1', user_id: COMPTE, status: 'booked', arrival: ARRIVEE, departure: DEPART,
      amount_cents: 12000, gift_card_id: 'gc-1', gift_card_cents: 5000, currency: 'EUR', cancellation_policy: 'j7',
      payment_intent_id: 'pi_1', provider_booking_id: 'bk-1', guest_email: 'v@exemple.fr', lang: 'fr',
      cancelled_at: null, cancelled_by: null, refund_cents: null, refund_base_cents: null, refund_status: null, refund_error: null,
      refund_updated_at: null }]
  }
  etat.sansRaw = !!o.sansRaw
}

// ─── Faux Supabase : filtres eq / is, select, update ─────────────────────────
const client = {
  from (table) {
    const filtres = []
    let op = 'select'; let maj = null; let retour = false; let colonnes = null
    const exec = async () => {
      if (table === 'bookings_snapshot' && etat.sansRaw && /raw/.test(colonnes || '')) {
        return { data: null, error: { message: 'column bookings_snapshot.raw does not exist', code: '42703' } }
      }
      const cibles = (etat.tables[table] || []).filter(r => filtres.every(f => f(r)))
      if (op === 'update') {
        cibles.forEach(r => Object.assign(r, maj))
        return { data: retour ? cibles.map(r => ({ id: r.id })) : null, error: null }
      }
      return { data: cibles.map(r => (etat.sansRaw && table === 'bookings_snapshot' ? { snapshot: r.snapshot } : { ...r })), error: null }
    }
    const q = {
      select (c) { if (op === 'update') retour = true; else colonnes = c; return q },
      update (v) { op = 'update'; maj = v; return q },
      eq (k, v) { filtres.push(r => String(r[k]) === String(v)); return q },
      is (k, v) { filtres.push(r => (r[k] ?? null) === v); return q },
      maybeSingle: () => exec().then(({ data, error }) => ({ data: data ? data[0] || null : null, error })),
      then: (ok, ko) => exec().then(ok, ko)
    }
    return q
  },
  rpc (nom) { etat.rpc = (etat.rpc || []).concat(nom); return Promise.resolve({ data: null, error: null }) }
}

const canal = { getProvider: () => ({ cancelBooking: async (id, prop, resa) => { etat.crs.push({ id, prop, resa }); return { ok: true } } }) }
const origine = Module._load
// ⚠ L'interception RESTE posee : `lib/moteur-annulation` charge `./moteur-creation`
// paresseusement, au premier e-mail — apres le require du handler.
Module._load = function (d) {
  if (d === '@supabase/supabase-js') return { createClient: () => client }
  if (d === '../lib/require-permission') {
    return { requirePermission: async (req, res, opts) => {
      etat.gardeOpts = opts
      if (!etat.garde.ok) { res.status(403).json({ error: 'Accès refusé' }); return { ok: false } }
      return etat.garde
    } }
  }
  if (d === '../lib/channels' || d === './channels') return canal
  if (d === './stripe-hote') return { API_VERSION: 'test', cleDeLHote: async () => ({ ok: true, cle: 'rk_test', mode: 'test' }) }
  if (d === 'stripe') {
    return function () {
      return { refunds: {
        list: async () => ({ data: etat.stripe.map(x => ({ amount: x.p.amount, status: 'succeeded' })), has_more: false }),
        create: async (p, o) => { etat.stripe.push({ p, o }); return { id: 're_1' } }
      } }
    }
  }
  if (d === './moteur-creation') {
    return {
      prevenirVoyageur: async (sb, t, bien, sorte, ref, opts) => { etat.emails.push({ sorte, ref, ...opts.annulation }) },
      alerterReveil: async (t, b, cause) => { etat.alarmes.push(cause) }
    }
  }
  return origine.apply(this, arguments)
}
const handler = require('../api/reservation-directe')

function reponse () {
  const r = { code: null, corps: null, entetes: {} }
  r.setHeader = (k, v) => { r.entetes[k.toLowerCase()] = v; return r }
  r.status = (c) => { r.code = c; return r }
  r.json = (j) => { r.corps = j; return r }
  r.end = () => r
  return r
}
const appeler = async (req) => { const res = reponse(); await handler({ query: {}, headers: {}, ...req }, res); return res }
const del = (body) => appeler({ method: 'DELETE', body: { propertyId: 'prop-1', bookingId: 'bk-1', ...body } })

test('private, no-store AVANT le premier refus, 405 compris', async () => {
  remise()
  for (const req of [{ method: 'PATCH', body: { propertyId: 'prop-1' } }, { method: 'DELETE', body: {} }, { method: 'GET', query: {} }]) {
    const res = await appeler(req)
    assert.ok(res.code >= 400)
    assert.strictEqual(res.entetes['cache-control'], 'private, no-store')
  }
  remise({ garde: { ok: false } })
  const refus = await del({})
  assert.strictEqual(refus.code, 403)
  assert.strictEqual(refus.entetes['cache-control'], 'private, no-store')
})

test('garde : ecriture des reservations, compte delegue, bien EXIGE (decision : l\'equipe aussi)', async () => {
  remise()
  await del({ remboursementCents: 7000 })
  assert.deepStrictEqual(etat.gardeOpts, { domaine: 'reservations', niveau: 'write', compteDelegue: true, bien: 'prop-1', bienRequis: true })
})

test('LA GARDE QUI MANQUAIT : un DELETE sans montant n\'annule plus une vente du moteur', async () => {
  remise()
  const res = await del({})
  assert.strictEqual(res.code, 409)
  assert.strictEqual(res.corps.code, 'reservation_moteur')
  assert.match(res.corps.error, /Annuler et rembourser/)
  assert.deepStrictEqual(etat.crs, [])
})

test('la garde tient SANS la marque du cœur : une tentative rattachee suffit', async () => {
  remise({ raw: {} })
  const res = await del({})
  assert.strictEqual(res.code, 409)
  assert.strictEqual(res.corps.code, 'reservation_moteur')
  assert.deepStrictEqual(etat.crs, [])
})

test('la garde tient quand la colonne `raw` manque (lecture degradee)', async () => {
  remise({ sansRaw: true })
  const res = await del({})
  assert.strictEqual(res.code, 409)
  assert.strictEqual(res.corps.code, 'reservation_moteur')
  assert.deepStrictEqual(etat.crs, [])
})

test('vente du moteur avec montant : annulee puis remboursee, identite tracee', async () => {
  remise()
  const res = await del({ remboursementCents: 7000 })
  assert.strictEqual(res.code, 200)
  assert.deepStrictEqual([res.corps.annulee, res.corps.remboursement, res.corps.montant_cents], [true, 'fait', 7000])
  assert.strictEqual(etat.crs.length, 1)
  assert.strictEqual(etat.crs[0].resa.customer.mail, 'v@exemple.fr', 'le client complet part au canal')
  assert.deepStrictEqual(etat.crs[0].resa.meta, { source: 'hotesmart-engine' })
  assert.strictEqual(etat.stripe.length, 1)
  assert.strictEqual(etat.stripe[0].p.amount, 7000)
  const t = etat.tables.booking_attempts[0]
  assert.deepStrictEqual([t.refund_status, t.cancelled_by], ['fait', MEMBRE])
  assert.strictEqual(etat.emails[0].sorte, 'annulation')
  assert.deepStrictEqual(etat.rpc, undefined, 'aucun appel a la carte cadeau')
})

test('montant hors bornes : 400 avec les bornes, rien ne part', async () => {
  remise()
  const res = await del({ remboursementCents: 100 })
  assert.strictEqual(res.code, 400)
  assert.strictEqual(res.corps.code, 'montant_hors_bornes')
  assert.deepStrictEqual([res.corps.minimum_cents, res.corps.maximum_cents], [7000, 7000])
  assert.deepStrictEqual(etat.crs, [])
})

test('saisie manuelle : un montant est refuse, et sans montant le chemin d\'avant est intact', async () => {
  remise({ raw: { meta: { source: 'hotesmart-manual' } }, sansTentative: true })
  const refus = await del({ remboursementCents: 0 })
  assert.strictEqual(refus.code, 400)
  assert.strictEqual(refus.corps.code, 'rien_a_rembourser')
  assert.deepStrictEqual(etat.crs, [])

  const ok = await del({})
  assert.strictEqual(ok.code, 200)
  assert.strictEqual(etat.crs.length, 1)
  assert.deepStrictEqual(etat.crs[0].resa.customer, { name: 'Thierry', surname: 'N' }, 'payload d\'avant, a l\'identique')
  assert.strictEqual(etat.crs[0].resa.meta, undefined)
  assert.deepStrictEqual(etat.stripe, [])
})

test('apercu : bornes et parts d\'une vente du moteur ; 404 pour une saisie manuelle', async () => {
  remise()
  const res = await appeler({ method: 'GET', query: { propertyId: 'prop-1', bookingId: 'bk-1' } })
  assert.strictEqual(res.code, 200)
  assert.deepStrictEqual([res.corps.minimum_cents, res.corps.maximum_cents, res.corps.carte_cents, res.corps.carte_remonte],
    [7000, 7000, 5000, true])
  assert.strictEqual(res.entetes['cache-control'], 'private, no-store')
  assert.strictEqual(etat.gardeOpts.niveau, 'write')

  remise({ sansTentative: true, raw: { meta: { source: 'hotesmart-manual' } } })
  const manuelle = await appeler({ method: 'GET', query: { propertyId: 'prop-1', bookingId: 'bk-1' } })
  assert.strictEqual(manuelle.code, 404)
})
