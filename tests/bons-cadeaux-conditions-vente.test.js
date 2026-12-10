// tests/bons-cadeaux-conditions-vente.test.js
// Spec : docs/specs/spec-bons-cadeaux.md §18 — KB : docs/kb/bons-cadeaux.md §3.18
//
// LES CONDITIONS DE VENTE DES CARTES CADEAUX (texte de base valide par Thierry
// le 10 decembre 2026). Trois etages, chacun execute pour de vrai :
//   1. le module (lib/bons-cadeaux/conditions-vente.js) : le texte valide, les
//      montants et la duree TIRES DE L'OFFRE, le vendeur de l'offre, l'empreinte ;
//   2. l'API (api/bon-public.js) : la page recoit les conditions ; l'achat est
//      REFUSE sans acceptation du texte courant ; la preuve part chez Stripe ;
//   3. la page (pages/offrir.html, dans jsdom, script tel quel) : la case, le
//      lien, la fenetre, et ce qui est envoye.

const test = require('node:test')
const assert = require('node:assert/strict')
const crypto = require('crypto')
const fs = require('node:fs')
const path = require('node:path')
const Module = require('node:module')
const { JSDOM, VirtualConsole } = require('jsdom')

process.env.SUPABASE_URL = 'http://localhost'
process.env.SUPABASE_SERVICE_KEY = 'test'
process.env.BOOKING_SECRET_ENCRYPTION_KEY = process.env.BOOKING_SECRET_ENCRYPTION_KEY || crypto.randomBytes(32).toString('base64')
process.env.APP_URL = 'https://hote.test/'

const CV = require('../lib/bons-cadeaux/conditions-vente')

const A = '11111111-1111-4111-8111-111111111111'
const JETON_OFFRE = 'o'.repeat(43)
const VENDEUR = {
  nom: 'Thierry Nzaramba', forme: 'entrepreneur_individuel', siren: '530957786', enseigne: 'Cœur de vie logements',
  adresse: '23 rue de l’Horloge, 65200 Bagnères-de-Bigorre', email: 'coeurdevie65@gmail.com'
}
const OFFRE = {
  id: 'offre-1', user_id: A, token: JETON_OFFRE, kind: 'montant', name: 'Rien que nous deux', code_prefix: 'RQND',
  min_cents: 5000, max_cents: 50000, suggested_cents: [5000, 10000, 15000], validity_months: 12,
  max_start_days: 365, currency: 'EUR', sale_active: true, redeem_opens_on: null,
  content: { fr: { marque: 'Cœur de vie', titre: 'Rien que nous deux' }, vendeur: VENDEUR }
}
const n = (s) => String(s).replace(/[  ]/g, ' ')

// ═══════════════════════════════════════════════════════════════════════════
// 1. LE MODULE
// ═══════════════════════════════════════════════════════════════════════════

test('LE TEST QUI COMPTE : le texte français est celui que Thierry a validé, mot pour mot', () => {
  const c = CV.conditionsVente(OFFRE, 'fr')
  assert.equal(c.version, '2026-12-10')
  assert.equal(c.titre, 'Conditions de vente des cartes cadeaux')
  assert.equal(c.sous_titre, 'Version du 10 décembre 2026')
  assert.deepEqual(c.articles.map(a => [a.titre, n(a.texte)]), [
    ['Vendeur', 'Thierry Nzaramba, entrepreneur individuel, SIREN 530 957 786, « Cœur de vie logements », 23 rue de l’Horloge, 65200 Bagnères-de-Bigorre. Contact : coeurdevie65@gmail.com.'],
    ['La carte', 'Carte cadeau de 50 € à 500 €, pour réserver un séjour dans les logements indiqués sur cette page, uniquement en ligne sur leurs sites. Prix en euros, toutes taxes comprises. Paiement par carte bancaire.'],
    ['Envoi', 'La carte est envoyée par e-mail à l’adresse indiquée dès la confirmation du paiement.'],
    ['Validité et utilisation', 'Valable 12 mois à partir de la date de début choisie à l’achat. Utilisable en une ou plusieurs fois, selon les disponibilités, au tarif du jour de la réservation. Si le séjour coûte plus, le complément se paie en ligne. Le solde non utilisé à la date de fin est perdu.'],
    ['Rétractation', 'Vous pouvez annuler l’achat dans les 14 jours, tant que la carte n’a pas servi : remboursement intégral sur demande à coeurdevie65@gmail.com. Ensuite, la carte n’est ni remboursable ni échangeable contre de l’argent.'],
    // Article 6 : la vraie règle du recrédit (D12, bon_recrediter : fin =
    // max(fin, recrédit + 3 mois)) — décision de Thierry du 10 décembre 2026,
    // après la review (constat 1 : l'ancienne phrase disait le contraire).
    ['Annulation d’un séjour', 'Si un séjour payé avec la carte est annulé dans le délai prévu par la politique d’annulation du logement, le montant payé par la carte y est recrédité. S’il reste moins de 3 mois de validité, la carte est prolongée jusqu’à 3 mois après le recrédit.'],
    ['Transmission et perte', 'La carte peut être offerte ou transmise. Son code vaut paiement : gardez-le comme de l’argent. En cas de perte, l’acheteur peut demander un nouvel envoi à coeurdevie65@gmail.com.'],
    ['Données personnelles', 'Le nom et l’e-mail servent uniquement à la vente, à l’envoi et à l’utilisation de la carte.'],
    ['Réclamations', 'coeurdevie65@gmail.com.']
  ])
})

test('LE TEST QUI COMPTE : les montants et la durée viennent de L\'OFFRE, jamais d\'un texte recopié', () => {
  const autre = { ...OFFRE, min_cents: 3000, max_cents: 20000, validity_months: 6 }
  const c = CV.conditionsVente(autre, 'fr')
  assert.match(n(c.articles[1].texte), /^Carte cadeau de 30 € à 200 €,/)
  assert.match(c.articles[3].texte, /^Valable 6 mois /)
  assert.notEqual(c.empreinte, CV.conditionsVente(OFFRE, 'fr').empreinte, 'un autre texte, une autre empreinte')
  assert.match(CV.conditionsVente({ ...OFFRE, validity_months: 6 }, 'en').articles[3].texte, /^Valid for 6 months /)
  assert.match(CV.conditionsVente({ ...OFFRE, validity_months: 6 }, 'es').articles[3].texte, /^Válida 6 meses /)
})

test('LE TEST QUI COMPTE : l\'article 6 dit la règle du recrédit qui est EN BASE (prolongation à 3 mois, D12)', () => {
  const sql = fs.readFileSync(path.join(__dirname, '..', 'migrations', '2026-12-02-bons-cadeaux-b1.sql'), 'utf8')
  assert.match(sql, /v_fin := greatest\(v\.expires_on,[\s\S]{0,80}interval '3 months'/, 'la règle de la base a changé : relire l\'article 6')
  for (const [l, re] of [['fr', /moins de 3 mois de validité, la carte est prolongée jusqu’à 3 mois après le recrédit/],
    ['en', /less than 3 months of validity remain, the gift card is extended to 3 months after the credit/],
    ['es', /menos de 3 meses de validez, la tarjeta se prolonga hasta 3 meses después del abono/]]) {
    assert.match(CV.conditionsVente(OFFRE, l).articles[5].texte, re, l)
    assert.ok(!/ne change pas|does not change|no cambia/.test(CV.conditionsVente(OFFRE, l).articles[5].texte), l)
  }
})

test('un montant non entier s\'écrit au centime, jamais arrondi', () => {
  const c = CV.conditionsVente({ ...OFFRE, min_cents: 2550, max_cents: 50050 }, 'fr')
  assert.match(n(c.articles[1].texte), /^Carte cadeau de 25,50 € à 500,50 €,/)
})

test('un vendeur présent mais incomplet coupe les conditions EN LE DISANT', () => {
  const avant = console.error
  const dits = []
  console.error = (...a) => dits.push(a.join(' '))
  try {
    assert.equal(CV.conditionsVente({ ...OFFRE, content: { ...OFFRE.content, vendeur: { ...VENDEUR, email: 'x@gmail' } } }, 'fr'), null)
    assert.equal(CV.conditionsVente({ ...OFFRE, content: { fr: {} } }, 'fr'), null)
  } finally { console.error = avant }
  assert.equal(dits.length, 1, 'un vendeur absent ne dit rien ; un vendeur incomplet, si')
  assert.match(dits[0], /vendeur incomplet/)
})

test('trois langues, neuf articles chacune, même vendeur et même e-mail', () => {
  const tout = CV.conditionsDesLangues(OFFRE)
  assert.deepEqual(Object.keys(tout).sort(), ['en', 'es', 'fr'])
  for (const l of ['fr', 'en', 'es']) {
    assert.equal(tout[l].articles.length, 9, l)
    assert.equal(tout[l].version, '2026-12-10')
    assert.match(tout[l].articles[0].texte, /Thierry Nzaramba/)
    assert.match(tout[l].articles[0].texte, /530 957 786/)
    assert.ok(tout[l].articles.every(a => a.titre && a.texte), l)
  }
  assert.equal(tout.en.sous_titre, 'Version of 10 December 2026')
  assert.equal(tout.es.sous_titre, 'Versión del 10 de diciembre de 2026')
  assert.equal(new Set(Object.values(tout).map(c => c.empreinte)).size, 3, 'une empreinte par langue')
})

test('l\'empreinte est stable et change à la moindre virgule', () => {
  assert.equal(CV.conditionsVente(OFFRE, 'fr').empreinte, CV.conditionsVente({ ...OFFRE }, 'fr').empreinte)
  assert.match(CV.conditionsVente(OFFRE, 'fr').empreinte, /^[0-9a-f]{16}$/)
  const v2 = { ...OFFRE, content: { ...OFFRE.content, vendeur: { ...VENDEUR, adresse: VENDEUR.adresse + '.' } } }
  assert.notEqual(CV.conditionsVente(v2, 'fr').empreinte, CV.conditionsVente(OFFRE, 'fr').empreinte)
})

test('sans vendeur complet, pas de conditions — et le serveur n\'en exige pas', () => {
  for (const vendeur of [undefined, null, 'texte', {}, { ...VENDEUR, nom: '' }, { ...VENDEUR, adresse: ' ' },
    { ...VENDEUR, email: 'pas-un-mail' }, { ...VENDEUR, nom: 'x'.repeat(201) }]) {
    const o = { ...OFFRE, content: { ...OFFRE.content, vendeur } }
    assert.equal(CV.conditionsVente(o, 'fr'), null, JSON.stringify(vendeur))
    assert.equal(CV.conditionsDesLangues(o), null)
    assert.deepEqual(CV.acceptationValide(o, 'fr', undefined), { ok: true, exigees: false })
  }
})

test('le vendeur n\'est que du texte : balises et sauts de ligne retirés, SIREN mal formé omis, forme inconnue omise', () => {
  const o = { ...OFFRE, content: { ...OFFRE.content, vendeur: { ...VENDEUR, nom: 'Thierry <b>N</b>\nzaramba', siren: '12345', forme: 'sa' } } }
  const t = CV.conditionsVente(o, 'fr').articles[0].texte
  assert.ok(!/[<>\n]/.test(t), t)
  assert.ok(!/SIREN/.test(t), 'SIREN de 5 chiffres : omis')
  assert.ok(!/entrepreneur/.test(t), 'forme inconnue : omise')
})

test('LE TEST QUI COMPTE : l\'acceptation se contrôle contre le texte COURANT de la langue', () => {
  const c = CV.conditionsVente(OFFRE, 'fr')
  assert.deepEqual(CV.acceptationValide(OFFRE, 'fr', { acceptees: true, version: c.version, empreinte: c.empreinte }),
    { ok: true, exigees: true, version: c.version, empreinte: c.empreinte })
  assert.deepEqual(CV.acceptationValide(OFFRE, 'fr', undefined), { ok: false, raison: 'conditions_non_acceptees' })
  assert.deepEqual(CV.acceptationValide(OFFRE, 'fr', { acceptees: false, version: c.version, empreinte: c.empreinte }), { ok: false, raison: 'conditions_non_acceptees' })
  assert.deepEqual(CV.acceptationValide(OFFRE, 'fr', { acceptees: 'true', version: c.version, empreinte: c.empreinte }), { ok: false, raison: 'conditions_non_acceptees' })
  assert.deepEqual(CV.acceptationValide(OFFRE, 'fr', { acceptees: true, version: '2020-01-01', empreinte: c.empreinte }), { ok: false, raison: 'conditions_changees' })
  assert.deepEqual(CV.acceptationValide(OFFRE, 'fr', { acceptees: true, version: c.version, empreinte: 'deadbeefdeadbeef' }), { ok: false, raison: 'conditions_changees' })
  // L'empreinte d'une AUTRE langue n'est pas celle du texte qu'on dit avoir lu.
  const en = CV.conditionsVente(OFFRE, 'en')
  assert.deepEqual(CV.acceptationValide(OFFRE, 'fr', { acceptees: true, version: en.version, empreinte: en.empreinte }), { ok: false, raison: 'conditions_changees' })
})

// ═══════════════════════════════════════════════════════════════════════════
// 2. L'API, SUR UNE BASE DOUBLE
// ═══════════════════════════════════════════════════════════════════════════

const { baseEnregistreuse } = require('./outils/base-enregistreuse')
const etat = { offre: null, sessions: [], compte: null }
const base = baseEnregistreuse((r) => {
  if (r.table === 'gift_card_offers') return { data: etat.offre }
  if (r.table === 'gift_card_offer_properties') return { data: [{ property_id: 'p1', user_id: A, properties: { name: 'La bulle' } }] }
  if (r.table === 'stripe_accounts') return { data: etat.compte }
  return { data: null }
})
class FauxStripe {
  constructor () { this.checkout = { sessions: { create: async (p, o) => { etat.sessions.push({ p, o }); return { id: 'cs_1', url: 'https://checkout.stripe.test/cs_1' } } } } }
}
// L'API charge `stripe` A L'ACHAT (require paresseux) : le double reste en
// cache pour tout le fichier (chaque fichier de test tourne dans son processus).
const idStripe = require.resolve('stripe')
require.cache[idStripe] = { id: idStripe, filename: idStripe, loaded: true, exports: FauxStripe }
const origine = Module._load
Module._load = function (d) {
  if (d === '@supabase/supabase-js') return { createClient: () => base.client }
  if (d === '../lib/stripe-hote') return { API_VERSION: 'test', cleDeLHote: async () => ({ ok: true, cle: 'rk_test_hote_A', mode: 'test' }) }
  return origine.apply(this, arguments)
}
delete require.cache[require.resolve('../api/bon-public')]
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
const remise = (offre = OFFRE) => {
  etat.offre = JSON.parse(JSON.stringify(offre)); etat.sessions = []
  etat.compte = { user_id: A, mode: 'test', webhook_endpoint_id: 'we_1', webhook_secret_cipher: 'v1:x' }
}
const achat = (extra = {}) => ({
  method: 'POST',
  body: { action: 'acheter', token: JETON_OFFRE, montant: 150, debut: require('../lib/bons-cadeaux/regles').aujourdhuiParis(),
    acheteur: { nom: 'Marie Dupont', email: 'marie@exemple.fr' }, beneficiaires: 'Léa et Tom', de_la_part: 'Marie',
    message: '', lang: 'fr', utm_source: '', ...extra }
})
const accord = (lang = 'fr', offre = OFFRE) => {
  const c = CV.conditionsVente(offre, lang)
  return { acceptees: true, version: c.version, empreinte: c.empreinte }
}

test('la page d\'achat reçoit les conditions dans les trois langues ; « Utiliser ma carte », non', async () => {
  remise()
  const res = await appeler({ method: 'GET', query: { offre: JETON_OFFRE, page: 'offrir' } })
  assert.equal(res.code, 200)
  assert.deepEqual(res.corps.vente.conditions, CV.conditionsDesLangues(OFFRE))
  assert.ok(!JSON.stringify(res.corps).includes(A), 'aucun compte dans la page publique')
  const util = await appeler({ method: 'GET', query: { offre: JETON_OFFRE, page: 'utiliser' } })
  assert.equal(util.code, 200)
  assert.ok(!('vente' in util.corps))
  // Une offre sans vendeur : `null`, la page ne propose pas de case.
  remise({ ...OFFRE, content: { fr: OFFRE.content.fr } })
  assert.equal((await appeler({ method: 'GET', query: { offre: JETON_OFFRE, page: 'offrir' } })).corps.vente.conditions, null)
})

test('LE TEST QUI COMPTE : sans acceptation, AUCUNE Session ne se crée (400)', async () => {
  for (const conditions of [undefined, null, {}, { acceptees: false, version: '2026-12-10', empreinte: accord().empreinte }]) {
    remise()
    const res = await appeler(achat({ conditions }))
    assert.equal(res.code, 400, JSON.stringify(conditions))
    assert.deepEqual(res.corps, { error: 'conditions_non_acceptees' })
    assert.equal(etat.sessions.length, 0)
  }
})

test('LE TEST QUI COMPTE : un texte changé depuis l\'ouverture de la page est refusé (409), aucune Session', async () => {
  remise()
  const ancien = accord()
  etat.offre.content.vendeur.adresse = 'Nouvelle adresse, 65200 Bagnères-de-Bigorre'
  const res = await appeler(achat({ conditions: ancien }))
  assert.equal(res.code, 409)
  assert.deepEqual(res.corps, { error: 'conditions_changees' })
  assert.equal(etat.sessions.length, 0)
  // L'empreinte de l'anglais pour un achat en français : refusée aussi.
  remise()
  assert.equal((await appeler(achat({ conditions: accord('en') }))).code, 409)
})

test('LE TEST QUI COMPTE : accepté, la PREUVE part avec le paiement — version et empreinte du texte de SA langue', async () => {
  remise()
  const res = await appeler(achat({ lang: 'es', conditions: accord('es') }))
  assert.equal(res.code, 200, JSON.stringify(res.corps))
  const { p } = etat.sessions[0]
  assert.equal(p.metadata.conditions_version, '2026-12-10')
  assert.equal(p.metadata.conditions_empreinte, CV.conditionsVente(OFFRE, 'es').empreinte)
  assert.equal(p.metadata.lang, 'es', 'la langue du texte accepté est dans les metadata')
  // Le texte n'est pas archivé : les paramètres de l'offre au moment de
  // l'achat partent avec la preuve (review, constat 2).
  assert.equal(p.metadata.conditions_offre, '5000/50000/12/EUR')
  // Les metadata de la Charge ne changent pas (le webhook des remboursements).
  assert.deepEqual(p.payment_intent_data.metadata, { source: 'hotesmart-bon', offer_id: 'offre-1' })
})

// NON-REGRESSION : vert contre le code d'avant PAR CONSTRUCTION (il dit que
// rien ne change pour une offre sans vendeur) ; c'est le seul de ce fichier.
test('une offre SANS vendeur vend comme avant : rien n\'est exigé, rien n\'est ajouté aux metadata', async () => {
  remise({ ...OFFRE, content: { fr: OFFRE.content.fr } })
  const res = await appeler(achat())
  assert.equal(res.code, 200, JSON.stringify(res.corps))
  assert.ok(!('conditions_version' in etat.sessions[0].p.metadata))
})

// ═══════════════════════════════════════════════════════════════════════════
// 3. LA PAGE, DANS JSDOM, SCRIPT TEL QUEL
// ═══════════════════════════════════════════════════════════════════════════

const attendre = () => new Promise(r => setTimeout(r, 30))
function chargerPage (url, repondre) {
  const appels = []
  const navigations = []
  const vc = new VirtualConsole()
  vc.on('jsdomError', e => { if (/navigation/i.test(e.message)) navigations.push(e.message); else console.error(e) })
  const dom = new JSDOM(fs.readFileSync(path.join(__dirname, '..', 'pages', 'offrir.html'), 'utf8'), {
    url, runScripts: 'dangerously', pretendToBeVisual: true, virtualConsole: vc,
    beforeParse (w) {
      w.fetch = async (u, o) => {
        appels.push({ u: String(u), o })
        const r = repondre(String(u), o) || { status: 500, corps: {} }
        return { ok: r.status < 400, status: r.status, json: async () => r.corps }
      }
      Object.defineProperty(w.navigator, 'language', { value: 'fr-FR' })
    }
  })
  return { w: dom.window, d: dom.window.document, appels, navigations }
}
const OFFRE_PAGE = (conditions) => ({
  nom: 'Rien que nous deux', devise: 'EUR',
  contenu: { fr: { marque: 'Cœur de vie', titre: 'Rien que nous deux', sous_titre: '', biens: [] }, es: { titre: 'Solo nosotros dos', biens: [] }, en: { titre: 'Just us', biens: [] } },
  vente: { min: 50, max: 500, suggeres: [50, 100, 150], validite_mois: 12, debut_min: '2026-12-01', debut_max: '2027-12-01',
    paiement: { actif: true, mode: 'live' }, conditions }
})
const remplir = (d) => {
  d.getElementById('beneficiaires').value = 'Léa et Tom'
  d.getElementById('nom').value = 'Marie Dupont'
  d.getElementById('email').value = 'marie@exemple.fr'
}
const soumettre = async (p) => { p.d.getElementById('formulaire').dispatchEvent(new p.w.Event('submit', { cancelable: true })); await attendre() }

test('LE TEST QUI COMPTE : la case n\'est pas cochée d\'avance, et sans elle la page n\'envoie RIEN', async () => {
  const p = chargerPage(`https://hote.test/offrir/${JETON_OFFRE}`, (u) => {
    if (u.startsWith('/api/bon-public?')) return { status: 200, corps: OFFRE_PAGE(CV.conditionsDesLangues(OFFRE)) }
  })
  await attendre()
  assert.equal(p.d.getElementById('bloc-accord').hidden, false)
  assert.equal(p.d.getElementById('accepte').checked, false)
  assert.equal(p.d.getElementById('l-accepte').textContent, 'J’ai lu et j’accepte les conditions de vente')
  remplir(p.d)
  await soumettre(p)
  assert.equal(p.appels.filter(a => a.o && a.o.method === 'POST').length, 0, 'aucun achat envoyé')
  assert.equal(p.d.getElementById('erreur').hidden, false)
  assert.equal(p.d.getElementById('erreur').textContent, 'Cochez la case pour accepter les conditions de vente.')
  assert.equal(p.d.activeElement, p.d.getElementById('accepte'))
})

test('LE TEST QUI COMPTE : cochée, la page envoie la version et l\'empreinte du texte de SA langue', async () => {
  let envoye = null
  const cv = CV.conditionsDesLangues(OFFRE)
  const p = chargerPage(`https://hote.test/offrir/${JETON_OFFRE}?lang=en`, (u, o) => {
    if (u.startsWith('/api/bon-public?')) return { status: 200, corps: OFFRE_PAGE(cv) }
    if (o && o.method === 'POST') { envoye = JSON.parse(o.body); return { status: 200, corps: { url: 'https://checkout.stripe.test/x' } } }
  })
  await attendre()
  remplir(p.d)
  p.d.getElementById('accepte').checked = true
  await soumettre(p)
  assert.deepEqual(envoye.conditions, { acceptees: true, version: '2026-12-10', empreinte: cv.en.empreinte })
  assert.equal(envoye.lang, 'en')
  assert.equal(p.navigations.length, 1, 'redirection vers le paiement')
})

test('la fenêtre affiche le texte du serveur, en TEXTE, dans la langue de la page ; Échap et « Fermer » la referment', async () => {
  const cv = CV.conditionsDesLangues(OFFRE)
  cv.fr.articles[8].texte = '<img src=x onerror="window.__pirate=1">'
  const p = chargerPage(`https://hote.test/offrir/${JETON_OFFRE}`, (u) => {
    if (u.startsWith('/api/bon-public?')) return { status: 200, corps: OFFRE_PAGE(cv) }
  })
  await attendre()
  const f = p.d.getElementById('fenetre')
  assert.equal(f.hidden, true)
  assert.equal(f.getAttribute('role'), 'dialog')
  assert.equal(f.getAttribute('aria-modal'), 'true')
  p.d.getElementById('ouvrir-conditions').click()
  assert.equal(f.hidden, false)
  assert.equal(p.d.getElementById('cv-titre').textContent, 'Conditions de vente des cartes cadeaux')
  assert.equal(p.d.getElementById('cv-version').textContent, 'Version du 10 décembre 2026')
  const titres = [...p.d.querySelectorAll('#cv-articles h3')].map(h => h.textContent)
  assert.equal(titres.length, 9)
  assert.equal(titres[0], '1. Vendeur')
  assert.equal(p.d.querySelector('#cv-articles img'), null, 'aucune balise injectée')
  assert.equal(p.d.querySelectorAll('#cv-articles p')[8].textContent, '<img src=x onerror="window.__pirate=1">', 'le texte tel quel')
  // Le focus va sur le TITRE, en haut du texte (review, constat 3), et le
  // fond ne défile plus.
  assert.equal(p.d.activeElement, p.d.getElementById('cv-titre'))
  assert.ok(p.d.body.classList.contains('fenetre-ouverte'))
  // La langue change pendant la lecture : le texte suit.
  ;[...p.d.querySelectorAll('#langues button')].find(b => b.textContent === 'ES').click()
  assert.equal(p.d.getElementById('cv-titre').textContent, 'Condiciones de venta de las tarjetas regalo')
  p.d.dispatchEvent(new p.w.KeyboardEvent('keydown', { key: 'Escape' }))
  assert.equal(f.hidden, true)
  // Le focus revient TOUJOURS sur le lien, même si le clic ne le lui avait pas
  // donné (Safari ; dans jsdom, `click()` ne le donne pas non plus) — constat 4.
  assert.equal(p.d.activeElement, p.d.getElementById('ouvrir-conditions'))
  assert.ok(!p.d.body.classList.contains('fenetre-ouverte'))
  p.d.getElementById('ouvrir-conditions').click()
  p.d.getElementById('fermer-conditions').click()
  assert.equal(f.hidden, true)
  // Un clic sur le voile ferme ; un clic DANS la boîte, non.
  p.d.getElementById('ouvrir-conditions').click()
  p.d.getElementById('cv-articles').click()
  assert.equal(f.hidden, false)
  f.dispatchEvent(new p.w.MouseEvent('click', { bubbles: true }))
  assert.equal(f.hidden, true)
  // Le focus ne s'échappe pas derrière le voile.
  p.d.getElementById('ouvrir-conditions').click()
  p.d.getElementById('nom').focus()
  assert.equal(p.d.activeElement, p.d.getElementById('cv-titre'))
  p.d.getElementById('fermer-conditions').click()
  // Ouvrir la fenêtre ne coche RIEN.
  assert.equal(p.d.getElementById('accepte').checked, false)
})

test('changer de langue DÉCOCHE la case : on accepte le texte qu\'on lit (review, constat 7)', async () => {
  const p = chargerPage(`https://hote.test/offrir/${JETON_OFFRE}`, (u) => {
    if (u.startsWith('/api/bon-public?')) return { status: 200, corps: OFFRE_PAGE(CV.conditionsDesLangues(OFFRE)) }
  })
  await attendre()
  p.d.getElementById('accepte').checked = true
  ;[...p.d.querySelectorAll('#langues button')].find(b => b.textContent === 'EN').click()
  assert.equal(p.d.getElementById('accepte').checked, false)
  assert.equal(p.d.getElementById('l-accepte').textContent, 'I have read and accept the terms of sale')
  // Recliquer la MÊME langue ne décoche pas.
  p.d.getElementById('accepte').checked = true
  ;[...p.d.querySelectorAll('#langues button')].find(b => b.textContent === 'EN').click()
  assert.equal(p.d.getElementById('accepte').checked, true)
})

test('un texte changé (409) : la page relit l\'offre, DÉCOCHE la case et le dit', async () => {
  let lectures = 0
  const cv = CV.conditionsDesLangues(OFFRE)
  const p = chargerPage(`https://hote.test/offrir/${JETON_OFFRE}`, (u, o) => {
    if (u.startsWith('/api/bon-public?')) { lectures++; return { status: 200, corps: OFFRE_PAGE(cv) } }
    if (o && o.method === 'POST') return { status: 409, corps: { error: 'conditions_changees' } }
  })
  await attendre()
  remplir(p.d)
  p.d.getElementById('accepte').checked = true
  await soumettre(p)
  assert.equal(lectures, 2, 'l\'offre est relue')
  assert.equal(p.d.getElementById('accepte').checked, false)
  assert.equal(p.d.getElementById('erreur').textContent, 'Les conditions de vente viennent d’être mises à jour : relisez-les, puis cochez la case.')
})

test('une offre sans conditions : ni case ni lien, et l\'achat part sans champ « conditions »', async () => {
  let envoye = null
  const p = chargerPage(`https://hote.test/offrir/${JETON_OFFRE}`, (u, o) => {
    if (u.startsWith('/api/bon-public?')) return { status: 200, corps: OFFRE_PAGE(null) }
    if (o && o.method === 'POST') { envoye = JSON.parse(o.body); return { status: 200, corps: { url: 'https://checkout.stripe.test/x' } } }
  })
  await attendre()
  assert.equal(p.d.getElementById('bloc-accord').hidden, true)
  remplir(p.d)
  await soumettre(p)
  assert.ok(envoye && !('conditions' in envoye))
})
