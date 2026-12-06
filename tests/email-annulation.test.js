// tests/email-annulation.test.js
// Spec : docs/specs/spec-annuler-rembourser.md §8
//
// L'e-mail d'annulation au voyageur : ce qui a ete rendu, et rien de plus.
//   - un remboursement s'annonce avec son montant ; un refus de Stripe ne
//     s'annonce pas (« en cours ») ;
//   - la carte cadeau se dit AU FUTUR (le dispatcher n'est pas encore passe) ;
//   - rien de rendu : on le dit, avec la politique ;
//   - meme canal que la confirmation (celui de l'hote), trois langues.

const test = require('node:test')
const assert = require('node:assert')
const Module = require('node:module')

process.env.SUPABASE_URL = process.env.SUPABASE_URL || 'http://localhost'
process.env.SUPABASE_SERVICE_KEY = process.env.SUPABASE_SERVICE_KEY || 'test'

const etat = { hote: null, plateforme: [], incidents: [], reponseHote: null }
const origine = Module._load
Module._load = function (d, ...reste) {
  if (d === './email-guestflow') return { envoyerHtml: async o => { etat.hote = o; return etat.reponseHote || { ok: true, id: 'm' } } }
  if (d === './platform-notify') return { sendPlatformEmail: async (to, sujet, html) => { etat.plateforme.push({ sujet }); return { ok: true } } }
  if (d === './founder-notify') return { reportIncident: async (type, o) => { etat.incidents.push({ type, ...o }) } }
  return origine.apply(this, [d, ...reste])
}
const { envoyerAnnulation, envoyerConfirmation, T } = require('../lib/email-voyageur')
test.after(() => { Module._load = origine })

const RESA = {
  userId: 'compte-A', propertyId: 'prop-1', bookingId: 'bk-1',
  email: 'v@exemple.test', prenom: 'Thierry', lang: 'fr', bien: 'La bulle',
  arrivee: '2099-01-19', depart: '2099-01-20', nuits: 1, voyageurs: 2,
  total: '120.00 EUR', carte_cadeau: '50.00 EUR', carte_bancaire: '70.00 EUR', politique: 'j7'
}
const texte = html => html.replace(/<[^>]+>/g, ' ').replace(/&#39;/g, '\'').replace(/\s+/g, ' ')

test('par le canal de l\'HOTE, sujet d\'annulation, reponse rattachee a la reservation', async () => {
  etat.hote = null
  const r = await envoyerAnnulation({ ...RESA, rembourse: '70.00 EUR', carte_remonte: true })
  assert.strictEqual(r.canal, 'hote')
  assert.strictEqual(etat.hote.sujet, 'Votre réservation à La bulle est annulée')
  assert.strictEqual(etat.hote.bookingId, 'bk-1')
  const t = texte(etat.hote.html)
  assert.match(t, /Votre séjour a été annulé\./)
  assert.match(t, /70\.00 EUR vous ont été remboursés sur votre carte bancaire/)
  assert.match(t, /Votre carte cadeau sera recréditée/, 'au FUTUR')
  assert.doesNotMatch(t, /a été recréditée/, 'jamais au passe : le dispatcher n\'est pas passe')
  assert.match(t, /Remboursé sur votre carte bancaire 70\.00 EUR/)
  assert.match(t, /Payé par carte cadeau 50\.00 EUR/, 'les libelles du lot B1, reutilises')
  assert.match(t, /Annulation gratuite jusqu’à 7 jours/)
  assert.doesNotMatch(etat.hote.html, /HôteSmart|HoteSmart/i, 'marque blanche')
})

test('remboursement refuse par Stripe : annonce « en cours », aucun montant rendu', async () => {
  await envoyerAnnulation({ ...RESA, rembourse: null, remboursement_en_attente: true, carte_remonte: false })
  const t = texte(etat.hote.html)
  assert.match(t, /en cours de traitement/)
  assert.doesNotMatch(t, /Remboursé sur votre carte bancaire/)
  assert.doesNotMatch(t, /vous ont été remboursés/)
})

test('rien de rendu : on le dit, et on ne parle pas de la carte', async () => {
  await envoyerAnnulation({ ...RESA, politique: 'non_remboursable', rembourse: null, carte_remonte: false })
  const t = texte(etat.hote.html)
  assert.match(t, /cette réservation n’est pas remboursée/)
  assert.doesNotMatch(t, /recréditée/)
})

test('deja rembourse chez Stripe : on le dit, sans pretendre « non remboursee »', async () => {
  await envoyerAnnulation({ ...RESA, rembourse: null, deja_rembourse: true })
  const t = texte(etat.hote.html)
  assert.match(t, /déjà été remboursé/)
  assert.doesNotMatch(t, /n’est pas remboursée/)
})

test('trois langues, toutes les cles de l\'annulation presentes', async () => {
  const cles = ['sujet_annul', 'titre_annul', 'intro_annul', 'annul_rembourse', 'annul_deja', 'annul_attente', 'annul_carte', 'annul_rien', 'rembourse']
  for (const l of ['fr', 'es', 'en']) for (const k of cles) assert.ok(T[l][k], `${l}.${k}`)
  await envoyerAnnulation({ ...RESA, lang: 'es', rembourse: '70.00 EUR' })
  assert.strictEqual(etat.hote.sujet, 'Su reserva en La bulle ha sido cancelada')
  await envoyerAnnulation({ ...RESA, lang: 'en', rembourse: '70.00 EUR' })
  assert.strictEqual(etat.hote.sujet, 'Your booking at La bulle has been cancelled')
})

test('la confirmation est inchangee (une sorte inconnue retombe sur elle, comme avant)', async () => {
  await envoyerConfirmation(RESA)
  assert.strictEqual(etat.hote.sujet, 'Votre réservation à La bulle est confirmée')
})

test('le relais de la creation : `prevenirVoyageur(..., \'annulation\')` porte ce qui a ete rendu', async () => {
  const { prevenirVoyageur } = require('../lib/moteur-creation')
  const sb = { from: () => { const q = { select: () => q, eq: () => q, maybeSingle: async () => ({ data: { value: '+33 6 00 00 00 00' } }) }; return q } }
  const t = { user_id: 'compte-A', arrival: '2099-01-19', departure: '2099-01-20', guests: 2, amount_cents: 12000,
    gift_card_cents: 5000, currency: 'EUR', cancellation_policy: 'j7', guest_email: 'v@exemple.test', guest_first_name: 'Thierry', lang: 'fr' }
  const r = await prevenirVoyageur(sb, t, { name: 'La bulle', provider_property_id: 'prop-1' }, 'annulation', 'bk-1',
    { annulation: { rembourse: '70.00 EUR', carte_remonte: true } })
  assert.strictEqual(r.ok, true)
  assert.strictEqual(etat.hote.sujet, 'Votre réservation à La bulle est annulée')
  assert.strictEqual(etat.hote.bookingId, 'bk-1')
  const corps = texte(etat.hote.html)
  assert.match(corps, /70\.00 EUR vous ont été remboursés/)
  assert.match(corps, /Payé par carte bancaire 70\.00 EUR/)
  assert.match(corps, /\+33 6 00 00 00 00/)
})

test('REVIEW 1, CONSTAT 9 : l\'alerte de repli NOMME l\'e-mail d\'annulation (et la confirmation garde ses mots)', async () => {
  etat.incidents = []; etat.reponseHote = { ok: false, raison: 'brevo_non_configure' }
  try {
    const r = await envoyerAnnulation({ ...RESA, rembourse: '70.00 EUR' })
    assert.strictEqual(r.canal, 'plateforme')
    assert.match(etat.incidents[0].detail, /^L'e-mail d'annulation est PARTI, mais sous l'identite HoteSmart/)
    assert.doesNotMatch(etat.incidents[0].detail, /confirmation/i)
    etat.incidents = []
    await envoyerConfirmation(RESA)
    assert.match(etat.incidents[0].detail, /^La confirmation est PARTIE/)
  } finally { etat.reponseHote = null }
})
