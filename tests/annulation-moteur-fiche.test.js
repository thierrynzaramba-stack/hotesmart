// tests/annulation-moteur-fiche.test.js
// Spec : docs/specs/spec-annuler-rembourser.md §9, §10 — KB : docs/kb/moteur-reservation.md §15
//
// « Annuler et rembourser » dans la fiche du calendrier, par le banc qui
// execute le VRAI module de pages/calendrier.html (ordinateur et telephone) :
//   - le bouton n'existe que pour une vente du moteur annulable ;
//   - ouvrir la fiche ne coute AUCUN appel de plus — l'apercu se lit au clic ;
//   - le panneau dit la politique, les deux parts, la carte cadeau, les bornes ;
//   - le montant part en CENTIMES ENTIERS, et le bouton le dit ;
//   - un remboursement refuse laisse la fiche ouverte, avec « Reessayer ».
//
// Le test LIT L'HORLOGE (la fiche juge « trop tard » sur la date du jour) :
// dates relatives.

const test = require('node:test')
const assert = require('node:assert/strict')

process.env.SUPABASE_URL = process.env.SUPABASE_URL || 'http://localhost'
process.env.SUPABASE_SERVICE_KEY = process.env.SUPABASE_SERVICE_KEY || 'test'

const fs = require('node:fs')
const path = require('node:path')
const B = require('./outils/banc-calendrier.js')
// Le module partage, importe tel quel (meme methode que calendrier-mobile-parite).
const moduleResa = () => import('data:text/javascript,' + encodeURIComponent(
  fs.readFileSync(path.join(__dirname, '..', 'shared', 'calendrier-resa.js'), 'utf8')))

const BIEN_PAGE = { id: 'B1', name: 'La bulle', provider: 'channex', capacity: 2, currency: 'EUR', pilote_tarifaire: 'calendrier',
  provider_property_id: 'P1', base_price: null, included_guests: 2, extra_guest_fee: 0 }
const APERCU = (o = {}) => ({ ok: true, politique: 'j7', dans_delai: true, annulable: true, total_cents: 12000, carte_cents: 5000,
  banque_cents: 7000, deja_rembourse: false, minimum_cents: 7000, maximum_cents: 7000, carte_remonte: true, devise: 'EUR',
  etat: null, rembourse_cents: null, ...o })
const attendre = () => new Promise(r => setTimeout(r, 0))
// Intl separe montant et devise par une espace INSECABLE (fine) : on la lit
// comme une espace, pour comparer a la phrase que l'hote lit.
const n = (s) => String(s).replace(/[\u202f\u00a0]/g, ' ').replace(/\s+/g, ' ')
const vider = async (n = 8) => { for (let i = 0; i < n; i++) await attendre() }

function banc ({ large = true, apercu = APERCU(), suppressions = [] } = {}) {
  const b = B.monter({ large, appel: async (chemin, corps) => {
    if (chemin.startsWith('/api/calendar?')) return { booking_id: 'R1', currency: 'EUR' }
    if (chemin.startsWith('/api/messages')) return { has_conversation: false }
    if (chemin.startsWith('/api/reservation-directe?')) return typeof apercu === 'function' ? apercu() : apercu
    if (chemin === '/api/reservation-directe') return suppressions.shift() || { ok: true, annulee: true, remboursement: 'fait', montant_cents: corps.remboursementCents }
    return {}
  } })
  b.window.confirm = () => { throw new Error('aucune confirm() du navigateur dans ce geste') }
  return b
}

async function ouvrirFiche (b, { large = true, source = 'Offline', metaSource = 'hotesmart-engine', arrivee = null } = {}) {
  const d = new Date(); d.setDate(1); d.setMonth(d.getMonth() + 1)
  const mois = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
  const jours = B.peupler(b, large ? { biens: [BIEN_PAGE], jours: 1 } : { biens: [BIEN_PAGE], jours: 3, mois })
  const debut = arrivee || (large ? jours[3] : `${mois}-10`)
  const fin = large ? jours[5] : `${mois}-12`
  b.cal.etat.bookings = { B1: [{ booking_id: 'R1', checkin: debut, checkout: fin, guest_name: 'Thierry', source, metaSource,
    status: 'confirmed', amount: 120, currency: 'EUR' }] }
  b.cal.construireEtats(jours[0], jours[jours.length - 1])
  b.cal.renderTout()
  const barre = b.doc.querySelector('[data-resa="R1"]')
  assert.ok(barre, 'la barre de la reservation est rendue')
  barre.dispatchEvent(new b.window.MouseEvent('click', { bubbles: true }))
  await vider(5)
  return b.doc.querySelector('[data-bind="feuille-corps"]')
}
const apis = (b) => b.envois.filter(e => /^\/api\//.test(e.chemin)).map(e => `${e.methode} ${e.chemin.split('?')[0]}`)

for (const large of [true, false]) {
  const ecran = large ? 'ordinateur' : 'telephone'

  test(`${ecran} — LE TEST QUI COMPTE : ouvrir la fiche ne coute AUCUN appel de plus ; l'apercu se lit au clic`, async () => {
    const b = banc({ large })
    try {
      const corps = await ouvrirFiche(b, { large })
      assert.deepEqual(apis(b).sort(), ['GET /api/calendar', 'GET /api/messages'], 'les deux appels d\'avant, et eux seuls')
      const bouton = corps.querySelector('[data-annul-ouvrir]')
      assert.equal(bouton.textContent, 'Annuler et rembourser')
      assert.match(corps.textContent, /elle s'annule avec son remboursement/)
      assert.equal(corps.querySelector('[data-f-annuler-resa]'), null, 'pas le bouton d\'annulation SANS remboursement')
      bouton.click()
      await vider()
      assert.deepEqual(apis(b).filter(x => x.includes('reservation-directe')), ['GET /api/reservation-directe'])
      const panneau = corps.querySelector('[data-annul-panneau]')
      assert.equal(panneau.hidden, false)
      assert.equal(bouton.hidden, true)
      assert.equal(bouton.getAttribute('aria-expanded'), 'true')
      const t = n(panneau.textContent)
      assert.match(t, /Annulation gratuite jusqu’à 7 jours avant l’arrivée — dans le délai/)
      assert.match(t, /Payé : 120,00 €.*carte cadeau 50,00 €, carte bancaire 70,00 €/)
      assert.match(t, /Carte cadeau : 50,00 € recrédités automatiquement\./)
      assert.match(t, /de 70,00 € à 70,00 €/)
      const champ = panneau.querySelector('[data-annul-montant]')
      assert.equal(champ.value, '70,00')
      assert.equal(b.doc.activeElement, champ, 'le focus va au montant')
      assert.equal(n(panneau.querySelector('[data-annul-confirmer]').textContent), 'Annuler la réservation et rembourser 70,00 €')
    } finally { b.fermer() }
  })

  test(`${ecran} — le geste : un ENTIER de centimes part, la fiche se ferme, le toast dit le montant`, async () => {
    const b = banc({ large, apercu: APERCU({ dans_delai: false, minimum_cents: 0, carte_remonte: false }) })
    try {
      const corps = await ouvrirFiche(b, { large })
      corps.querySelector('[data-annul-ouvrir]').click(); await vider()
      const champ = corps.querySelector('[data-annul-montant]')
      assert.equal(champ.value, '0,00', 'hors delai, le minimum propose est 0')
      assert.match(n(corps.textContent), /Carte cadeau : non recréditée \(hors délai\)\./)
      champ.value = '35,5'; champ.dispatchEvent(new b.window.Event('input', { bubbles: true }))
      const confirmer = corps.querySelector('[data-annul-confirmer]')
      assert.equal(n(confirmer.textContent), 'Annuler la réservation et rembourser 35,50 €')
      confirmer.click(); await vider()
      const del = b.envois.filter(e => e.methode === 'DELETE')
      assert.equal(del.length, 1)
      assert.deepEqual(del[0].corps, { propertyId: 'P1', bookingId: 'R1', remboursementCents: 3550 })
      assert.equal(del[0].entetes['x-hs-compte'], 'U1', 'le geste part sur le compte courant')
      assert.equal(b.doc.querySelector('[data-bind="feuille"]').hidden, true)
      assert.match(n(b.lireToasts().join(' ')), /Réservation annulée, 35,50 € remboursés\. Le voyageur est prévenu par e-mail\./)
    } finally { b.fermer() }
  })

  test(`${ecran} — montant hors bornes : rien ne part, le champ est marque et le message dit les bornes`, async () => {
    const b = banc({ large })
    try {
      const corps = await ouvrirFiche(b, { large })
      corps.querySelector('[data-annul-ouvrir]').click(); await vider()
      const champ = corps.querySelector('[data-annul-montant]')
      for (const v of ['60', '80', 'abc', '70,123']) {
        champ.value = v; champ.dispatchEvent(new b.window.Event('input', { bubbles: true }))
        corps.querySelector('[data-annul-confirmer]').click(); await vider()
        assert.equal(champ.getAttribute('aria-invalid'), 'true', v)
        assert.match(n(corps.querySelector('[data-annul-etat]').textContent), /Saisissez un montant entre 70,00 € et 70,00 €\./)
      }
      assert.equal(b.envois.filter(e => e.methode === 'DELETE').length, 0)
    } finally { b.fermer() }
  })

  test(`${ecran} — remboursement refuse : la fiche RESTE ouverte, « Reessayer » rejoue le meme montant`, async () => {
    const b = banc({ large, suppressions: [
      { ok: true, annulee: true, remboursement: 'echec', montant_cents: 7000, devise: 'EUR' },
      { ok: true, annulee: true, remboursement: 'fait', montant_cents: 7000, devise: 'EUR' }
    ] })
    try {
      const corps = await ouvrirFiche(b, { large })
      corps.querySelector('[data-annul-ouvrir]').click(); await vider()
      corps.querySelector('[data-annul-confirmer]').click(); await vider()
      assert.equal(b.doc.querySelector('[data-bind="feuille"]').hidden, false)
      assert.match(n(corps.textContent), /Réservation annulée\. Le remboursement de 70,00 € n’a pas pu partir\./)
      const reessayer = corps.querySelector('[data-annul-reessayer]')
      assert.equal(b.doc.activeElement, reessayer)
      reessayer.click(); await vider()
      const del = b.envois.filter(e => e.methode === 'DELETE')
      assert.equal(del.length, 2)
      assert.equal(del[1].corps.remboursementCents, 7000)
      assert.equal(b.doc.querySelector('[data-bind="feuille"]').hidden, true)
    } finally { b.fermer() }
  })

  test(`${ecran} — un refus du serveur s'affiche, le geste reste possible`, async () => {
    const b = banc({ large, suppressions: [{ __statut: 502, __corps: { error: 'L\'annulation n\'a pas pu être transmise. Rien n\'a été remboursé.', code: 'echec_crs' } }] })
    try {
      const corps = await ouvrirFiche(b, { large })
      corps.querySelector('[data-annul-ouvrir]').click(); await vider()
      const confirmer = corps.querySelector('[data-annul-confirmer]')
      confirmer.click(); await vider()
      assert.match(corps.querySelector('[data-annul-etat]').textContent, /Rien n'a été remboursé/)
      assert.equal(confirmer.disabled, false)
      assert.equal(b.doc.querySelector('[data-bind="feuille"]').hidden, false)
    } finally { b.fermer() }
  })
}

test('« Retour » referme le panneau et rend le focus au bouton', async () => {
  const b = banc()
  try {
    const corps = await ouvrirFiche(b)
    const bouton = corps.querySelector('[data-annul-ouvrir]')
    bouton.click(); await vider()
    corps.querySelector('[data-annul-retour]').click(); await vider()
    assert.equal(corps.querySelector('[data-annul-panneau]').hidden, true)
    assert.equal(bouton.hidden, false)
    assert.equal(bouton.getAttribute('aria-expanded'), 'false')
    assert.equal(b.doc.activeElement, bouton)
  } finally { b.fermer() }
})

test('tout par carte cadeau : pas de champ, « sans remboursement », 0 centime envoye', async () => {
  const b = banc({ apercu: APERCU({ carte_cents: 12000, banque_cents: 0, minimum_cents: 0, maximum_cents: 0 }) })
  try {
    const corps = await ouvrirFiche(b)
    corps.querySelector('[data-annul-ouvrir]').click(); await vider()
    assert.equal(corps.querySelector('[data-annul-montant]'), null)
    assert.match(corps.textContent, /Rien à rembourser par carte bancaire\./)
    const confirmer = corps.querySelector('[data-annul-confirmer]')
    assert.equal(confirmer.textContent, 'Annuler la réservation sans remboursement')
    confirmer.click(); await vider()
    assert.equal(b.envois.find(e => e.methode === 'DELETE').corps.remboursementCents, 0)
  } finally { b.fermer() }
})

test('une saisie manuelle garde son annulation d\'avant ; une OTA n\'a rien', async () => {
  const b = banc()
  try {
    const manuelle = await ouvrirFiche(b, { metaSource: 'hotesmart-manual' })
    assert.ok(manuelle.querySelector('[data-f-annuler-resa]'))
    assert.equal(manuelle.querySelector('[data-annul-ouvrir]'), null)
  } finally { b.fermer() }
  const b2 = banc()
  try {
    const ota = await ouvrirFiche(b2, { source: 'Booking.com', metaSource: null })
    assert.equal(ota.querySelector('[data-annul-ouvrir]'), null)
    assert.equal(ota.querySelector('[data-f-annuler-resa]'), null)
  } finally { b2.fermer() }
})

test('la regle du module : annulable jusqu\'au LENDEMAIN de l\'arrivee, avec le droit d\'ecriture', async () => {
  const R = await moduleResa()
  const channex = { provider: 'channex' }
  const vente = { offline: true, metaSource: 'hotesmart-engine', startISO: '2027-01-19' }
  assert.equal(R.droitsResa(channex, vente, true, '2027-01-19').annulableEnLigne, true)
  assert.equal(R.droitsResa(channex, vente, true, '2027-01-20').annulableEnLigne, true, 'J+1')
  const tard = R.droitsResa(channex, vente, true, '2027-01-21')
  assert.equal(tard.annulableEnLigne, false, 'J+2')
  assert.match(tard.note, /ne s'annule plus après le lendemain de l'arrivée/)
  assert.equal(R.droitsResa(channex, vente, false, '2027-01-19').annulableEnLigne, false, 'sans droit d\'ecriture')
  assert.equal(R.droitsResa({ provider: 'beds24' }, vente, true, '2027-01-19').annulableEnLigne, false)
  assert.equal(R.droitsResa(channex, { ...vente, metaSource: 'hotesmart-manual' }, true, '2027-01-19').annulableEnLigne, false)
  assert.equal(R.droitsResa(channex, vente, true, '2027-01-19').modifiable, false, 'une vente du moteur ne se modifie toujours pas')
})

test('centimesSaisis : entier de centimes ou rien', async () => {
  const R = await moduleResa()
  const cas = { '70': 7000, '70,5': 7050, '70.50': 7050, ' 1 070,00 ': 107000, '0': 0, '0,01': 1 }
  for (const [e, s] of Object.entries(cas)) assert.equal(R.centimesSaisis(e), s, e)
  for (const e of ['', 'abc', '70,123', '-5', '7e3', null]) assert.equal(R.centimesSaisis(e), null, String(e))
})

test('REVIEW 1, CONSTAT 7 : un geste en ECHEC se reprend au montant ENREGISTRE, sans nouveau champ', async () => {
  const b = banc({ apercu: APERCU({ etat: 'echec', rembourse_cents: 4200 }) })
  try {
    const corps = await ouvrirFiche(b)
    corps.querySelector('[data-annul-ouvrir]').click(); await vider()
    assert.equal(corps.querySelector('[data-annul-montant]'), null, 'aucun second montant propose')
    assert.match(n(corps.textContent), /Le remboursement de 42,00 € n’a pas pu partir\./)
    corps.querySelector('[data-annul-reessayer]').click(); await vider()
    assert.equal(b.envois.find(e => e.methode === 'DELETE').corps.remboursementCents, 4200)
  } finally { b.fermer() }
})

test('un geste EN COURS se reprend (« Reprendre l’annulation »), au montant enregistre', async () => {
  const b = banc({ apercu: APERCU({ etat: 'annulation_en_cours', rembourse_cents: 7000 }) })
  try {
    const corps = await ouvrirFiche(b)
    corps.querySelector('[data-annul-ouvrir]').click(); await vider()
    assert.match(n(corps.textContent), /Une annulation est déjà en cours pour cette réservation \(remboursement décidé : 70,00 €\)\./)
    const reprendre = corps.querySelector('[data-annul-reprendre]')
    assert.equal(b.doc.activeElement, reprendre)
    reprendre.click(); await vider()
    assert.equal(b.envois.find(e => e.methode === 'DELETE').corps.remboursementCents, 7000)
  } finally { b.fermer() }
})

test('un geste deja conclu : la fiche le dit, sans panneau', async () => {
  const b = banc({ apercu: APERCU({ etat: 'fait', rembourse_cents: 7000 }) })
  try {
    const corps = await ouvrirFiche(b)
    corps.querySelector('[data-annul-ouvrir]').click(); await vider()
    assert.equal(corps.querySelector('[data-annul-panneau]').hidden, true)
    assert.match(corps.querySelector('[data-annul-etat]').textContent, /déjà annulée/)
  } finally { b.fermer() }
})

test('REVIEW 1, CONSTAT 6 : ce que Stripe a deja rendu est dit, et borne le montant', async () => {
  const b = banc({ apercu: APERCU({ deja_rendu_cents: 2000, minimum_cents: 5000, maximum_cents: 5000 }) })
  try {
    const corps = await ouvrirFiche(b)
    corps.querySelector('[data-annul-ouvrir]').click(); await vider()
    const t = n(corps.textContent)
    assert.match(t, /Déjà remboursé chez Stripe : 20,00 €\./)
    assert.match(t, /de 50,00 € à 50,00 €/)
  } finally { b.fermer() }
})
