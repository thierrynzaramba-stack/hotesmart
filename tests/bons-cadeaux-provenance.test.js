// tests/bons-cadeaux-provenance.test.js
// Spec : docs/specs/spec-bons-cadeaux.md §19 — KB : docs/kb/bons-cadeaux.md §3.19
//
// LA PROVENANCE D'UNE VENTE DE CARTE CADEAU (décision de Thierry du 14 décembre
// 2026 : « provenance seule », sans cookie ni outil tiers). Ce qu'on prouve :
//   1. la page d'achat (pages/offrir.html, dans jsdom, script tel quel) envoie
//      le lien marqué (utm_source) d'abord, sinon le site d'où vient l'acheteur,
//      jamais HôteSmart ni Stripe, et ne STOCKE rien chez l'acheteur ;
//   2. un paiement annulé revient avec la provenance dans l'adresse (serveur) ;
//   3. l'e-mail « Carte cadeau vendue » la montre à l'hôte, échappée.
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

function chargerPage ({ url = `https://www.hotesmart.com/offrir/${JETON}`, referrer } = {}) {
  let envoye = null
  const vc = new VirtualConsole()
  vc.on('jsdomError', e => { if (!/navigation/i.test(e.message)) console.error(e) })
  const dom = new JSDOM(fs.readFileSync(path.join(__dirname, '..', 'pages', 'offrir.html'), 'utf8'), {
    url, referrer, runScripts: 'dangerously', pretendToBeVisual: true, virtualConsole: vc,
    beforeParse (w) {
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
    rienStocke: () => w.sessionStorage.length === 0 && w.localStorage.length === 0 && d.cookie === '',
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

test('LE TEST QUI COMPTE : le lien marqué part avec l\'achat, en minuscules', async () => {
  const p = chargerPage({ url: `https://www.hotesmart.com/offrir/${JETON}?utm_source=Instagram`, referrer: 'https://l.instagram.com/' })
  assert.equal(await p.acheter(), 'instagram', 'le marquage passe avant le site d origine')
})

test('LE TEST QUI COMPTE : sans marquage, le site qui a envoyé l\'acheteur, sans « www. »', async () => {
  const p = chargerPage({ referrer: 'https://www.coeurdevie65.com/room/appartement-jacuzzi' })
  assert.equal(await p.acheter(), 'coeurdevie65.com')
})

test('LE TEST QUI COMPTE : rien n\'est stocké chez l\'acheteur (ni stockage local, ni cookie)', async () => {
  const p = chargerPage({ url: `https://www.hotesmart.com/offrir/${JETON}?utm_source=instagram`, referrer: 'https://www.coeurdevie65.com/' })
  await p.acheter()
  assert.ok(p.rienStocke())
})

test('retour d\'un paiement annulé : la provenance revient par l\'adresse, le référent (Stripe) n\'est pas lu', async () => {
  const p = chargerPage({ url: `https://www.hotesmart.com/offrir/${JETON}?paiement=annule&utm_source=ofurofutari.fr`, referrer: 'https://checkout.stripe.com/c/pay/cs_x' })
  assert.equal(await p.acheter(), 'ofurofutari.fr')
})

test('retour d\'un paiement annulé SANS provenance : un domaine de paiement personnalisé ne devient pas une source', async () => {
  const p = chargerPage({ url: `https://www.hotesmart.com/offrir/${JETON}?paiement=annule`, referrer: 'https://paiement.coeurdevie65.com/c/pay/cs_x' })
  assert.equal(await p.acheter(), '')
})

test('HôteSmart, Stripe et la page elle-même ne sont jamais une provenance', async () => {
  for (const referrer of [
    `https://www.hotesmart.com/utiliser/${JETON}`, 'https://hotesmart.fr/', 'https://hotesmart.com/',
    'https://hotesmart.vercel.app/offrir/x', 'https://hotesmart-staging-abc.vercel.app/', 'https://checkout.stripe.com/c/pay/cs_x'
  ]) {
    const p = chargerPage({ referrer })
    assert.equal(await p.acheter(), '', referrer)
  }
})

test('sans marquage ni site d\'origine : provenance vide', async () => {
  const p = chargerPage({})
  assert.equal(await p.acheter(), '')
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
  assert.match(K.emailHote({ bon: { ...BON, source: 'instagram' }, offre: OFFRE }).html, /Provenance<\/td><td[^>]*>Instagram</)
  assert.match(K.emailHote({ bon: { ...BON, source: null }, offre: OFFRE }).html, /Provenance<\/td><td[^>]*>Direct \/ inconnu</)
  assert.match(K.emailHote({ bon: { ...BON }, offre: OFFRE }).html, /Direct \/ inconnu/)
  // Lot du 27 décembre 2026 : la provenance complète donne le libellé lisible.
  assert.match(K.emailHote({ bon: { ...BON, provenance: { utm_source: 'google', utm_medium: 'cpc', utm_campaign: 'c1' } }, offre: OFFRE }).html, /Provenance<\/td><td[^>]*>Google Ads \(c1\)</)
})

test('la provenance vient d\'une adresse tapée par n\'importe qui : elle est ÉCHAPPÉE dans l\'e-mail', () => {
  const html = K.emailHote({ bon: { ...BON, source: '<img src=x onerror=alert(1)>' }, offre: OFFRE }).html
  assert.ok(!html.includes('<img'), 'aucune balise injectée')
  // Lot du 27 décembre 2026 : une valeur hors liste blanche n'est plus affichée.
  assert.ok(!/onerror/.test(html), 'la valeur refusée ne passe pas, même échappée')
  assert.match(html, /Provenance<\/td><td[^>]*>Direct \/ inconnu</)
})
