// tests/bons-cadeaux-provenance.test.js
// Spec : docs/specs/spec-bons-cadeaux.md §19 — KB : docs/kb/bons-cadeaux.md §3.19
//
// LA PROVENANCE D'UNE VENTE DE CARTE CADEAU (décision de Thierry du 14 décembre
// 2026 : « provenance seule », sans cookie ni outil tiers). Ce qu'on prouve :
//   1. la page d'achat (pages/offrir.html, dans jsdom, script tel quel) envoie
//      le lien marqué (utm_source) d'abord, sinon le site d'où vient l'acheteur,
//      jamais HôteSmart ni Stripe, et la garde pour l'onglet (retour de Stripe) ;
//   2. l'e-mail « Carte cadeau vendue » la montre à l'hôte, échappée.
// La relecture de la colonne par le webhook est prouvée dans
// tests/bons-cadeaux-webhook.test.js (le double n'y rend que les colonnes lues).

const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { JSDOM, VirtualConsole } = require('jsdom')

const K = require('../lib/bons-cadeaux/contenu')

const JETON = 'o'.repeat(43)
const attendre = () => new Promise(r => setTimeout(r, 30))

function chargerPage ({ url = `https://www.hotesmart.com/offrir/${JETON}`, referrer, gardee, stockageCasse = false } = {}) {
  let envoye = null
  const vc = new VirtualConsole()
  vc.on('jsdomError', e => { if (!/navigation/i.test(e.message)) console.error(e) })
  const dom = new JSDOM(fs.readFileSync(path.join(__dirname, '..', 'pages', 'offrir.html'), 'utf8'), {
    url, referrer, runScripts: 'dangerously', pretendToBeVisual: true, virtualConsole: vc,
    beforeParse (w) {
      if (gardee) w.sessionStorage.setItem(`bon-provenance:${JETON}`, gardee)
      if (stockageCasse) Object.defineProperty(w, 'sessionStorage', { get () { throw new Error('stockage refusé') } })
      w.fetch = async (u, o) => {
        if (String(u).startsWith('/api/bon-public?')) {
          return { ok: true, status: 200, json: async () => ({
            nom: 'Rien que nous deux', devise: 'EUR',
            contenu: { fr: { marque: 'Cœur de vie', titre: 'Rien que nous deux', sous_titre: '', biens: [] } },
            vente: { min: 50, max: 500, suggeres: [50, 100], validite_mois: 12, debut_min: '2026-12-01', debut_max: '2027-12-01',
              paiement: { actif: true, mode: 'live' }, conditions: null }
          }) }
        }
        if (o && o.method === 'POST') { envoye = JSON.parse(o.body); return { ok: true, status: 200, json: async () => ({ url: 'https://checkout.stripe.test/x' }) } }
        return { ok: false, status: 500, json: async () => ({}) }
      }
      Object.defineProperty(w.navigator, 'language', { value: 'fr-FR' })
    }
  })
  const w = dom.window
  const d = w.document
  return {
    w, d,
    gardee: () => { try { return w.sessionStorage.getItem(`bon-provenance:${JETON}`) } catch (e) { return 'ILLISIBLE' } },
    acheter: async () => {
      await attendre()
      d.getElementById('beneficiaires').value = 'Léa et Tom'
      d.getElementById('nom').value = 'Marie Dupont'
      d.getElementById('email').value = 'marie@exemple.fr'
      d.getElementById('formulaire').dispatchEvent(new w.Event('submit', { cancelable: true }))
      await attendre()
      assert.ok(envoye, 'l achat est parti')
      return envoye.utm_source
    }
  }
}

test('LE TEST QUI COMPTE : le lien marqué part avec l\'achat', async () => {
  const p = chargerPage({ url: `https://www.hotesmart.com/offrir/${JETON}?utm_source=instagram`, referrer: 'https://l.instagram.com/' })
  assert.equal(await p.acheter(), 'instagram', 'le marquage passe avant le site d origine')
  assert.equal(p.gardee(), 'instagram')
})

test('LE TEST QUI COMPTE : sans marquage, le site qui a envoyé l\'acheteur, sans « www. »', async () => {
  const p = chargerPage({ referrer: 'https://www.coeurdevie65.com/room/appartement-jacuzzi' })
  assert.equal(await p.acheter(), 'coeurdevie65.com')
})

test('retour de Stripe (« paiement annulé ») : la provenance gardée pour l\'onglet survit', async () => {
  const p = chargerPage({ url: `https://www.hotesmart.com/offrir/${JETON}?paiement=annule`, referrer: 'https://checkout.stripe.com/c/pay/cs_x', gardee: 'ofurofutari' })
  assert.equal(await p.acheter(), 'ofurofutari')
})

test('un lien marqué remplace ce qui était gardé, et devient la valeur gardée', async () => {
  const p = chargerPage({ url: `https://www.hotesmart.com/offrir/${JETON}?utm_source=newsletter`, gardee: 'ofurofutari' })
  assert.equal(await p.acheter(), 'newsletter')
  assert.equal(p.gardee(), 'newsletter')
})

test('HôteSmart, Stripe et la page elle-même ne sont jamais une provenance', async () => {
  for (const referrer of [
    `https://www.hotesmart.com/utiliser/${JETON}`, 'https://hotesmart.fr/', 'https://hotesmart.com/',
    'https://hotesmart.vercel.app/offrir/x', 'https://hotesmart-staging-abc.vercel.app/', 'https://checkout.stripe.com/c/pay/cs_x'
  ]) {
    const p = chargerPage({ referrer })
    assert.equal(await p.acheter(), '', referrer)
    assert.equal(p.gardee(), null, `rien de gardé pour ${referrer}`)
  }
})

test('sans marquage ni site d\'origine : provenance vide, rien de gardé', async () => {
  const p = chargerPage({})
  assert.equal(await p.acheter(), '')
  assert.equal(p.gardee(), null)
})

test('stockage refusé (navigation privée stricte) : l\'achat part quand même, avec sa provenance', async () => {
  const p = chargerPage({ url: `https://www.hotesmart.com/offrir/${JETON}?utm_source=instagram`, stockageCasse: true })
  assert.equal(await p.acheter(), 'instagram')
})

test('une provenance démesurée est coupée à 100 caractères avant de partir', async () => {
  const p = chargerPage({ url: `https://www.hotesmart.com/offrir/${JETON}?utm_source=${'x'.repeat(300)}` })
  assert.equal((await p.acheter()).length, 100)
})

// ─── L'e-mail à l'hôte ───────────────────────────────────────────────────────
const BON = {
  initial_cents: 5000, currency: 'EUR', buyer_name: 'Marie', buyer_email: 'm@x.fr', recipient_names: 'Léa et Tom',
  starts_on: '2027-01-05', expires_on: '2028-01-05', code_fin: 'X9HTA', livemode: true
}
const OFFRE = { name: 'Rien que nous deux' }

test('l\'e-mail « Carte cadeau vendue » dit la provenance, ou qu\'elle n\'est pas renseignée', () => {
  assert.match(K.emailHote({ bon: { ...BON, source: 'instagram' }, offre: OFFRE }).html, /Provenance<\/td><td[^>]*>instagram</)
  assert.match(K.emailHote({ bon: { ...BON, source: null }, offre: OFFRE }).html, /Provenance<\/td><td[^>]*>non renseignée</)
  assert.match(K.emailHote({ bon: { ...BON }, offre: OFFRE }).html, /non renseignée/)
})

test('la provenance vient d\'une adresse tapée par n\'importe qui : elle est ÉCHAPPÉE dans l\'e-mail', () => {
  const html = K.emailHote({ bon: { ...BON, source: '<img src=x onerror=alert(1)>' }, offre: OFFRE }).html
  assert.ok(!html.includes('<img'), 'aucune balise injectée')
  assert.match(html, /&lt;img src=x onerror=alert\(1\)&gt;/)
})
