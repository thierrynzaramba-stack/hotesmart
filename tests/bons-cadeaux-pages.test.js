// tests/bons-cadeaux-pages.test.js
// Spec : docs/specs/spec-bons-cadeaux.md §3.3, §4.4, §6.1 — KB : docs/kb/bons-cadeaux.md
//
// Les trois pages publiques, chargees dans jsdom avec leur script TEL QUEL et
// un `fetch` double. Ce qu'on prouve :
//   - la page d'achat envoie ce que l'acheteur a saisi, sans prix invente ;
//   - le bon imprimable lit son jeton dans le FRAGMENT et ne parle a personne
//     d'autre qu'a l'API ;
//   - « Utiliser mon bon » ne montre AUCUN lien de reservation tant que le
//     moteur n'accepte pas le code.

const test = require('node:test')
const assert = require('node:assert')
const fs = require('node:fs')
const path = require('node:path')
const { JSDOM, VirtualConsole } = require('jsdom')

const JETON = 'o'.repeat(43)
const page = nom => fs.readFileSync(path.join(__dirname, '..', 'pages', nom), 'utf8')
const attendre = () => new Promise(r => setTimeout(r, 30))

function charger (nom, url, repondre) {
  const appels = []
  // jsdom ne navigue pas : une redirection se lit dans ses erreurs « Not
  // implemented: navigation », qu'on recueille au lieu de les afficher.
  const navigations = []
  const vc = new VirtualConsole()
  vc.on('jsdomError', e => { if (/navigation/i.test(e.message)) navigations.push(e.message); else console.error(e) })
  const dom = new JSDOM(page(nom), {
    url, runScripts: 'dangerously', pretendToBeVisual: true, virtualConsole: vc,
    beforeParse (w) {
      w.fetch = async (u, o) => {
        appels.push({ u: String(u), o })
        const r = repondre(String(u), o) || { status: 500, corps: {} }
        return { ok: r.status < 400, status: r.status, json: async () => r.corps }
      }
      Object.defineProperty(w.navigator, 'language', { value: 'fr-FR' })
      w.print = () => { appels.push({ u: 'print' }) }
    }
  })
  return { dom, w: dom.window, d: dom.window.document, appels, navigations }
}

const OFFRE = {
  nom: 'Rien que nous deux', devise: 'EUR',
  contenu: {
    fr: { marque: 'Cœur de vie', titre: 'Rien que nous deux', sous_titre: '', biens: [{ etiquette: 'En ville', nom: 'Ofuro Futari', description: '', site: '', lien: 'L'.repeat(43) }] },
    es: { marque: '', titre: 'Solo nosotros dos', sous_titre: '', biens: [] },
    en: { marque: '', titre: 'Just us', sous_titre: '', biens: [] }
  },
  vente: { min: 50, max: 500, suggeres: [50, 100, 150], validite_mois: 12, debut_min: '2026-12-01', debut_max: '2027-12-01' },
  reservation: { ouverte: false, ouvre_le: '2026-12-18' }
}

test('page d achat : elle affiche l offre et ENVOIE la saisie, rien de calcule', async () => {
  let envoye = null
  const p = charger('offrir.html', `https://hote.test/offrir/${JETON}?utm_source=ofurofutari`, (u, o) => {
    if (u.startsWith('/api/bon-public?page=offrir&offre=' + JETON)) return { status: 200, corps: OFFRE }
    if (u === '/api/bon-public' && o.method === 'POST') { envoye = JSON.parse(o.body); return { status: 200, corps: { url: 'https://checkout.stripe.test/x' } } }
  })
  await attendre()
  assert.equal(p.d.getElementById('titre').textContent, 'Rien que nous deux')
  assert.equal(p.d.getElementById('marque').textContent, 'Cœur de vie · Bon cadeau')
  assert.equal(p.d.querySelectorAll('#montants button').length, 3)
  assert.match(p.d.getElementById('aide-debut').textContent, /1 décembre 2027/)
  p.d.getElementById('montant-libre').value = '120'
  p.d.getElementById('beneficiaires').value = 'Léa et Tom'
  p.d.getElementById('nom').value = 'Marie Dupont'
  p.d.getElementById('email').value = 'marie@exemple.fr'
  p.d.getElementById('formulaire').dispatchEvent(new p.w.Event('submit', { cancelable: true }))
  await attendre()
  assert.deepEqual({ action: envoye.action, token: envoye.token, montant: envoye.montant, debut: envoye.debut, utm: envoye.utm_source },
    { action: 'acheter', token: JETON, montant: 120, debut: '2026-12-01', utm: 'ofurofutari' })
  assert.equal(envoye.acheteur.email, 'marie@exemple.fr')
  assert.ok(!('total' in envoye) && !('prix' in envoye), 'la page ne propose aucun prix au serveur')
  assert.equal(p.navigations.length, 1, 'redirection vers la page de paiement de l hote')
})

test('page d achat : un refus du serveur s affiche dans la langue de la page', async () => {
  const p = charger('offrir.html', `https://hote.test/offrir/${JETON}?lang=es`, (u, o) => {
    if (u.startsWith('/api/bon-public?')) return { status: 200, corps: OFFRE }
    if (o && o.method === 'POST') return { status: 400, corps: { error: 'montant_trop_haut' } }
  })
  await attendre()
  p.d.getElementById('formulaire').dispatchEvent(new p.w.Event('submit', { cancelable: true }))
  await attendre()
  assert.equal(p.d.getElementById('erreur').textContent, 'El importe máximo es de 500 €.')
  assert.equal(p.d.getElementById('erreur').hidden, false)
})

test('LE TEST QUI COMPTE : « Utiliser mon bon » ne montre aucun lien tant que la reservation est fermee', async () => {
  const p = charger('utiliser.html', `https://hote.test/utiliser/${JETON}#RQND-7KQ2M-X9HTA`, (u) => {
    if (u === `/api/bon-public?page=utiliser&offre=${JETON}`) return { status: 200, corps: OFFRE }
  })
  await attendre()
  assert.equal(p.d.getElementById('code').textContent, 'RQND-7KQ2M-X9HTA')
  assert.equal(p.d.querySelectorAll('#biens a').length, 0, 'le beneficiaire paierait le plein prix')
  assert.match(p.d.getElementById('attente').textContent, /18 décembre 2026/)
  assert.ok(!p.appels.some(a => a.u.includes('RQND')), 'le code ne part vers aucun serveur')
})

test('« Utiliser mon bon » : la reservation ouverte (lot B1) mene au moteur, code dans le fragment', async () => {
  const ouverte = { ...OFFRE, reservation: { ouverte: true, ouvre_le: null } }
  const p = charger('utiliser.html', `https://hote.test/utiliser/${JETON}#RQND-7KQ2M-X9HTA`, (u) => {
    if (u.startsWith('/api/bon-public?')) return { status: 200, corps: ouverte }
  })
  await attendre()
  const a = p.d.querySelectorAll('#biens a')
  assert.equal(a.length, 1)
  assert.equal(a[0].getAttribute('href'), `/book/${'L'.repeat(43)}#code=RQND-7KQ2M-X9HTA`)
  assert.equal(p.d.getElementById('attente').hidden, true)
})

const BON = {
  lang: 'fr', marque: 'Cœur de vie', entete: 'Cœur de vie · Bon cadeau', titre: 'Rien que nous deux', sous_titre: '',
  lignes: [{ libelle: 'Pour', valeur: 'Léa <img src=x onerror=alert(1)>' }], valeur_libelle: 'Valeur', valeur: '150 €',
  validite_libelle: 'Valable', validite: 'du 5 janvier 2027 au 5 janvier 2028', code_libelle: 'Votre code', code: 'RQND-7KQ2M-X9HTA',
  biens: [{ etiquette: '', nom: 'Ofuro Futari', description: '', site: '' }], scanner: 'Scannez pour réserver en ligne avec votre code',
  url_utiliser: 'https://hote.test/utiliser/x#RQND', conditions: 'Conditions.', imprimer: 'Imprimer / Enregistrer en PDF', qr_svg: '<svg xmlns="http://www.w3.org/2000/svg"></svg>'
}

test('LE TEST QUI COMPTE : le bon imprimable lit son jeton dans le FRAGMENT et le POSTE', async () => {
  const jeton = 'j'.repeat(43)
  const p = charger('bon.html', `https://hote.test/bon#${jeton}`, (u, o) => {
    if (u === '/api/bon-public' && o.method === 'POST') return { status: 200, corps: { bon: BON } }
  })
  await attendre()
  assert.equal(p.appels.length, 1)
  assert.deepEqual(JSON.parse(p.appels[0].o.body), { action: 'lire', jeton })
  assert.ok(!p.appels[0].u.includes(jeton), 'jamais dans l URL')
  assert.equal(p.d.getElementById('code').textContent, 'RQND-7KQ2M-X9HTA')
  assert.equal(p.d.getElementById('validite').textContent, 'du 5 janvier 2027 au 5 janvier 2028')
  assert.equal(p.d.querySelector('#lignes img'), null, 'ce que l acheteur a tape reste du TEXTE')
  assert.ok(p.d.querySelector('#qr svg'))
  assert.equal(p.d.getElementById('vue').hidden, false)
  p.d.getElementById('imprimer').click()
  assert.ok(p.appels.some(a => a.u === 'print'))
})

test('le bon imprimable : un fragment mal forme ne coute aucune requete', async () => {
  const p = charger('bon.html', 'https://hote.test/bon#abc', () => ({ status: 200, corps: { bon: BON } }))
  await attendre()
  assert.equal(p.appels.length, 0)
  assert.match(p.d.getElementById('etat').textContent, /n’est plus valable/)
})
