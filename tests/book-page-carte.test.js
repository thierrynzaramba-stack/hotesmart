// tests/book-page-carte.test.js
// Spec : docs/specs/spec-bons-cadeaux.md §7.1 (points 1 et 3), §16 (D26)
//
// LA CASE « CARTE CADEAU » DE LA PAGE DE RESERVATION (pages/book.html), chargee
// dans jsdom avec son script TEL QUEL et un `fetch` double. Ce qu'on prouve :
//   - le code du fragment `#code=` est lu, verifie, puis RETIRE de l'adresse ;
//   - la verification passe par la porte commune, avec le lien de CE logement ;
//   - la deduction s'affiche (carte, puis « a payer »), et part avec le
//     paiement (`carte_attendue_cents`) ;
//   - une carte qui paie tout : le bouton dit « Reserver » ;
//   - un refus ou une part modifiee par le serveur se lisent ;
//   - modifier le code efface la deduction tant qu'il n'est pas re-verifie.

const test = require('node:test')
const assert = require('node:assert')
const fs = require('node:fs')
const path = require('node:path')
const { JSDOM, VirtualConsole } = require('jsdom')

const JETON = 'L'.repeat(43)
const PAGE = fs.readFileSync(path.join(__dirname, '..', 'pages', 'book.html'), 'utf8')
const attendre = (ms = 40) => new Promise(r => setTimeout(r, ms))

const NUITS = ['2027-01-10', '2027-01-11', '2027-01-12', '2027-01-13'].map(d => ({ date: d, prix: 80, disponible: true }))
const LIRE = { bien: { nom: 'Ofuro Futari', devise: 'EUR', capacite: 2 }, ouvert: true, paiement: { actif: true, mode: 'test' }, nuits: NUITS, depart_max: '2027-01-14' }
const DEVIS = { ok: true, total: 240, nuits: 3, detail: [{ date: '2027-01-10', prix: 80, supplement: 0, total: 80 }, { date: '2027-01-11', prix: 80, supplement: 0, total: 80 }, { date: '2027-01-12', prix: 80, supplement: 0, total: 80 }] }

function ouvrir (hash, repondre) {
  const appels = []
  const vc = new VirtualConsole()
  vc.on('jsdomError', e => { if (!/navigation/i.test(e.message)) console.error(e) })
  const dom = new JSDOM(PAGE, {
    url: `https://hote.test/book/${JETON}${hash || ''}`, runScripts: 'dangerously', pretendToBeVisual: true, virtualConsole: vc,
    beforeParse (w) {
      Object.defineProperty(w.navigator, 'languages', { value: ['fr-FR'] })
      w.fetch = async (u, o) => {
        const corps = o && o.body ? JSON.parse(o.body) : null
        appels.push({ u: String(u), corps })
        const r = repondre(String(u), corps) || { status: 500, corps: {} }
        return { ok: r.status < 400, status: r.status, json: async () => r.corps }
      }
    }
  })
  return { dom, w: dom.window, d: dom.window.document, appels }
}

const defaut = (verif) => (u, corps) => {
  if (u.startsWith('/api/book-public?') && u.includes('action=devis')) return { status: 200, corps: DEVIS }
  if (u.startsWith('/api/book-public?')) return { status: 200, corps: LIRE }
  if (u === '/api/bon-public' && corps.action === 'verifier') return verif(corps)
  if (u === '/api/book-pay') return { status: 200, corps: { url: 'https://checkout.test/1' } }
}
const CARTE_OK = () => ({ status: 200, corps: { etat: 'actif', solde_cents: 8000, devise: 'EUR', valable_du: '2026-12-01', valable_au: '2027-12-01', code: 'RQND-7KQ2M-X9HTA', logements: [] } })

async function choisirSejour (p) {
  await attendre()
  p.w.choisir('2027-01-10')
  p.w.choisir('2027-01-13')
  await attendre()
  for (const [id, v] of [['prenom', 'Léa'], ['nom', 'Martin'], ['email', 'lea@exemple.fr'], ['tel', '0600000000']]) {
    p.d.getElementById(id).value = v
    p.d.getElementById(id).dispatchEvent(new p.w.Event('input'))
  }
}
// Les montants portent des espaces insecables (fr-FR) et les cellules ne sont
// separees par rien : on ramene tout a « libelle montant ».
const plat = s => s.replace(/[\s\u00a0\u202f]+/g, '')
const recap = p => plat(p.d.getElementById('recap').textContent)

test('LE TEST QUI COMPTE : le code du fragment est lu, verifie pour CE logement, puis retire de l adresse', async () => {
  const p = ouvrir('#code=RQND-7KQ2M-X9HTA', defaut(CARTE_OK))
  await attendre()
  const v = p.appels.find(a => a.u === '/api/bon-public')
  assert.deepEqual(v.corps, { action: 'verifier', code: 'RQND-7KQ2M-X9HTA', lien: JETON, lang: 'fr' })
  assert.equal(p.w.location.hash, '', 'le code ne reste pas dans l adresse')
  assert.equal(p.d.getElementById('code-carte').value, 'RQND-7KQ2M-X9HTA')
  assert.match(p.d.getElementById('etat-carte').textContent, /Carte cadeau acceptée : 80,00/)
  assert.equal(p.d.getElementById('bloc-carte').hidden, false, 'la case est la (D26)')
})

test('LE TEST QUI COMPTE : la deduction s affiche, et part avec le paiement', async () => {
  const p = ouvrir('#code=RQND-7KQ2M-X9HTA', defaut(CARTE_OK))
  await choisirSejour(p)
  assert.match(recap(p), /Total240,00€/)
  assert.match(recap(p), /Cartecadeau−80,00€/)
  assert.match(recap(p), /Àpayer160,00€/)
  assert.equal(p.d.getElementById('valider').textContent, 'Payer et réserver')
  p.d.getElementById('valider').click()
  await attendre()
  const pay = p.appels.find(a => a.u === '/api/book-pay').corps
  assert.equal(pay.code, 'RQND-7KQ2M-X9HTA')
  assert.equal(pay.carte_attendue_cents, 8000)
})

test('une carte qui paie tout le sejour : le bouton dit « Reserver », et rien ne reste a payer', async () => {
  const p = ouvrir('#code=RQND-7KQ2M-X9HTA', defaut(() => ({ status: 200, corps: { etat: 'actif', solde_cents: 50000, devise: 'EUR' } })))
  await choisirSejour(p)
  assert.match(recap(p), /Cartecadeau−240,00€/)
  assert.match(recap(p), /Àpayer0,00€/)
  assert.equal(p.d.getElementById('valider').textContent, 'Réserver')
  p.d.getElementById('valider').click()
  await attendre()
  assert.equal(p.appels.find(a => a.u === '/api/book-pay').corps.carte_attendue_cents, 24000)
})

test('sans code, le paiement part sans carte et la page reste celle d avant', async () => {
  const p = ouvrir('', defaut(CARTE_OK))
  await choisirSejour(p)
  assert.equal(p.appels.filter(a => a.u === '/api/bon-public').length, 0, 'aucune verification au chargement')
  assert.ok(!/Cartecadeau−/.test(recap(p)))
  p.d.getElementById('valider').click()
  await attendre()
  const pay = p.appels.find(a => a.u === '/api/book-pay').corps
  assert.equal(pay.code, '')
  assert.ok(!('carte_attendue_cents' in pay))
})

test('les refus de la verification se lisent dans la case, sans deduction', async () => {
  for (const [rep, attendu] of [
    [{ status: 404, corps: { error: 'code_invalide' } }, /pas valable pour ce logement/],
    [{ status: 429, corps: { error: 'trop_d_essais' } }, /Réessayez dans 15 minutes/],
    [{ status: 200, corps: { etat: 'expire', solde_cents: 8000 } }, /a expiré/],
    [{ status: 200, corps: { etat: 'epuise', solde_cents: 0 } }, /entièrement utilisée/],
    [{ status: 500, corps: {} }, /momentanément indisponible/]
  ]) {
    const p = ouvrir('', defaut(() => rep))
    await choisirSejour(p)
    p.d.getElementById('code-carte').value = 'RQND-7KQ2M-X9HTA'
    p.d.getElementById('appliquer-carte').click()
    await attendre()
    assert.match(p.d.getElementById('etat-carte').textContent, attendu)
    assert.ok(!/Cartecadeau−/.test(recap(p)))
  }
})

test('modifier le code efface la deduction tant qu il n est pas re-verifie', async () => {
  const p = ouvrir('#code=RQND-7KQ2M-X9HTA', defaut(CARTE_OK))
  await choisirSejour(p)
  assert.match(recap(p), /Cartecadeau−80,00€/)
  p.d.getElementById('code-carte').value = 'RQND-7KQ2M-X9HTB'
  p.d.getElementById('code-carte').dispatchEvent(new p.w.Event('input'))
  assert.ok(!/Cartecadeau−/.test(recap(p)))
  assert.equal(p.d.getElementById('etat-carte').hidden, true)
})

test('LE TEST QUI COMPTE : une part modifiee par le serveur s affiche, et le paiement suivant porte la nouvelle', async () => {
  let paiements = 0
  const p = ouvrir('#code=RQND-7KQ2M-X9HTA', (u, corps) => {
    if (u === '/api/book-pay') {
      paiements++
      return paiements === 1 ? { status: 409, corps: { error: 'carte_modifiee', carte_cents: 5000, devise: 'EUR' } } : { status: 200, corps: { url: 'https://checkout.test/2' } }
    }
    return defaut(CARTE_OK)(u, corps)
  })
  await choisirSejour(p)
  p.d.getElementById('valider').click()
  await attendre()
  assert.match(p.d.getElementById('resultat').textContent, /vient de changer/)
  assert.match(recap(p), /Cartecadeau−50,00€/)
  assert.match(recap(p), /Àpayer190,00€/)
  p.d.getElementById('valider').click()
  await attendre()
  assert.equal(p.appels.filter(a => a.u === '/api/book-pay')[1].corps.carte_attendue_cents, 5000)
})

test('la confirmation dit la part carte cadeau, et un remboursement dit que la carte est recreditee', async () => {
  for (const [statut, attendu] of [['booked', /confirmée/], ['refunded', /carte cadeau a été recréditée/]]) {
    const p = ouvrir('', (u) => {
      if (u.includes('action=confirmation')) return { status: 200, corps: { statut, arrivee: '2027-01-10', depart: '2027-01-13', nuits: 3, voyageurs: 2, total: 240, carte_cadeau: 80, devise: 'EUR', politique_annulation: 'j7' } }
      return defaut(CARTE_OK)(u, {})
    })
    p.w.history.replaceState({}, '', `/book/${JETON}?paiement=ok&t=11111111-1111-4111-8111-111111111111`)
    p.w.chargerConfirmation('11111111-1111-4111-8111-111111111111')
    await attendre()
    const txt = p.d.getElementById('resultat').textContent
    assert.match(txt, attendu)
    assert.match(plat(txt), /Cartecadeau−80,00€/)
  }
})

// ─── Review 1 du lot B1 ─────────────────────────────────────────────────────
test('LE TEST QUI COMPTE (constat 2) : la page garde 0,50 a payer par carte bancaire, comme le serveur', async () => {
  const DEVIS_30 = { ...DEVIS, total: 240.3 }
  const p = ouvrir('#code=RQND-7KQ2M-X9HTA', (u, corps) => {
    if (u.startsWith('/api/book-public?') && u.includes('action=devis')) return { status: 200, corps: DEVIS_30 }
    return defaut(() => ({ status: 200, corps: { etat: 'actif', solde_cents: 24000, devise: 'EUR' } }))(u, corps)
  })
  await choisirSejour(p)
  assert.match(recap(p), /Cartecadeau−239,80€/)
  assert.match(recap(p), /Àpayer0,50€/)
  assert.equal(p.d.getElementById('valider').textContent, 'Payer et réserver')
  p.d.getElementById('valider').click()
  await attendre()
  assert.equal(p.appels.find(a => a.u === '/api/book-pay').corps.carte_attendue_cents, 23980)
})

test('la regle du reste minimum est la MEME dans la page et dans le module', () => {
  const U = require('../lib/bons-cadeaux/utilisation')
  const m = PAGE.match(/var RESTE_MINIMUM_CENTS = (\d+);/)
  assert.ok(m, 'la page porte la constante')
  assert.equal(Number(m[1]), U.RESTE_MINIMUM_CENTS)
  for (const [dispo, total, attendu] of [[24000, 24030, 23980], [24000, 24000, 24000], [30000, 24000, 24000], [8000, 24000, 8000], [23970, 24000, 23950]]) {
    assert.equal(U.partPayable(dispo, total), attendu, `${dispo}/${total}`)
  }
})

test('LE TEST QUI COMPTE (constat 3) : une carte NON rendue n est pas dite « recreditee » sur la page de retour', async () => {
  for (const [rendue, attendu, interdit] of [[true, /carte cadeau a été recréditée/, /pas encore été rendu/], [false, /pas encore été rendu/, /recréditée/]]) {
    const p = ouvrir('', (u) => {
      if (u.includes('action=confirmation')) return { status: 200, corps: { statut: 'refunded', arrivee: '2027-01-10', depart: '2027-01-13', nuits: 3, voyageurs: 2, total: 240, carte_cadeau: 80, carte_rendue: rendue, devise: 'EUR', politique_annulation: 'j7' } }
      return defaut(CARTE_OK)(u, {})
    })
    p.w.history.replaceState({}, '', `/book/${JETON}?paiement=ok&t=11111111-1111-4111-8111-111111111111`)
    p.w.chargerConfirmation('11111111-1111-4111-8111-111111111111')
    await attendre()
    const txt = p.d.getElementById('resultat').textContent
    assert.match(txt, attendu)
    assert.doesNotMatch(txt, interdit)
  }
})

test('constat 5 : une carte tenue par un autre paiement se dit « en cours », pas « utilisee »', async () => {
  const p = ouvrir('#code=RQND-7KQ2M-X9HTA', (u, corps) => {
    if (u === '/api/book-pay') return { status: 409, corps: { error: 'carte_en_cours' } }
    return defaut(CARTE_OK)(u, corps)
  })
  await choisirSejour(p)
  p.d.getElementById('valider').click()
  await attendre()
  assert.match(p.d.getElementById('resultat').textContent, /autre paiement en cours/)
  assert.doesNotMatch(p.d.getElementById('resultat').textContent, /entièrement utilisée/)
})

test('review 2, constat 5 : un paiement en cours illisible se dit tel quel, pas « une autre reservation »', async () => {
  const p = ouvrir('', (u, corps) => {
    if (u === '/api/book-pay') return { status: 409, corps: { error: 'reessayez', raison: 'paiement_illisible' } }
    return defaut(CARTE_OK)(u, corps)
  })
  await choisirSejour(p)
  p.d.getElementById('valider').click()
  await attendre()
  assert.match(p.d.getElementById('resultat').textContent, /pas pu vérifier votre paiement en cours/)
  assert.doesNotMatch(p.d.getElementById('resultat').textContent, /autre réservation/)
})

