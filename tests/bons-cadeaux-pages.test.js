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

function charger (nom, url, repondre, preparer) {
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
      if (preparer) preparer(w)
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
  vente: { min: 50, max: 500, suggeres: [50, 100, 150], validite_mois: 12, debut_min: '2026-12-01', debut_max: '2027-12-01', paiement: { actif: true, mode: 'live' } },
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
  assert.equal(p.d.getElementById('marque').textContent, 'Cœur de vie · Carte cadeau')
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

test('review 3.2 : en mode TEST, la page d achat le dit ; en live, non', async () => {
  const essai = { ...OFFRE, vente: { ...OFFRE.vente, paiement: { actif: true, mode: 'test' } } }
  const p = charger('offrir.html', `https://hote.test/offrir/${JETON}`, (u) => u.startsWith('/api/bon-public?') ? { status: 200, corps: essai } : null)
  await attendre()
  assert.equal(p.d.getElementById('mode-test').hidden, false)
  assert.match(p.d.getElementById('mode-test').textContent, /Mode test/)
  const live = charger('offrir.html', `https://hote.test/offrir/${JETON}`, (u) => u.startsWith('/api/bon-public?') ? { status: 200, corps: OFFRE } : null)
  await attendre()
  assert.equal(live.d.getElementById('mode-test').hidden, true)
})

test('review 3.1 : paiement NON configure, la page ne propose pas de payer et n envoie rien', async () => {
  const sans = { ...OFFRE, vente: { ...OFFRE.vente, paiement: { actif: false, mode: null } } }
  const p = charger('offrir.html', `https://hote.test/offrir/${JETON}`, (u) => u.startsWith('/api/bon-public?') ? { status: 200, corps: sans } : null)
  await attendre()
  assert.equal(p.d.getElementById('payer').disabled, true)
  assert.match(p.d.getElementById('erreur').textContent, /pas disponible/)
  p.d.getElementById('formulaire').dispatchEvent(new p.w.Event('submit', { cancelable: true }))
  await attendre()
  assert.equal(p.appels.filter(a => a.o && a.o.method === 'POST').length, 0, 'aucun achat tente')
})

test('review 3.6 : au retour de Stripe, le merci ne depend pas de l offre (vente arretee entre-temps)', async () => {
  const p = charger('offrir.html', `https://hote.test/offrir/${JETON}?paiement=ok`, () => ({ status: 404, corps: { error: 'introuvable' } }))
  await attendre()
  assert.match(p.d.getElementById('etat').textContent, /paiement a bien été reçu/)
  assert.equal(p.d.getElementById('etat').hidden, false)
  assert.equal(p.d.getElementById('contenu').hidden, true)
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
  lang: 'fr', marque: 'Cœur de vie', entete: 'Cœur de vie · Carte cadeau', titre: 'Rien que nous deux', sous_titre: '',
  lignes: [{ libelle: 'Pour', valeur: 'Léa <img src=x onerror=alert(1)>' }], valeur_libelle: 'Valeur', valeur: '150 €',
  validite_libelle: 'Valable', validite: 'du 5 janvier 2027 au 5 janvier 2028', code_libelle: 'Votre code', code: 'RQND-7KQ2M-X9HTA',
  biens: [{ etiquette: '', nom: 'Ofuro Futari', description: '', site: '' }], scanner_bien: 'Découvrir ce logement', scanner_infos: 'Infos et conditions',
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
  assert.ok(p.d.querySelector('#qr img[src^="data:image/svg+xml"]'))
  assert.equal(p.d.getElementById('vue').hidden, false)
  p.d.getElementById('imprimer').click()
  assert.ok(p.appels.some(a => a.u === 'print'))
})

test('review 3.2 : un bon paye en mode TEST le dit, imprime compris', async () => {
  const jeton = 'j'.repeat(43)
  const essai = charger('bon.html', `https://hote.test/bon#${jeton}`, () => ({ status: 200, corps: { bon: { ...BON, test: 'CARTE DE TEST — payée en mode test, elle n’a aucune valeur.' } } }))
  await attendre()
  assert.equal(essai.d.getElementById('test').hidden, false)
  assert.match(essai.d.getElementById('test').textContent, /CARTE DE TEST/)
  const vrai = charger('bon.html', `https://hote.test/bon#${jeton}`, () => ({ status: 200, corps: { bon: BON } }))
  await attendre()
  assert.equal(vrai.d.getElementById('test').hidden, true)
})

test('le bon imprimable : un fragment mal forme ne coute aucune requete', async () => {
  const p = charger('bon.html', 'https://hote.test/bon#abc', () => ({ status: 200, corps: { bon: BON } }))
  await attendre()
  assert.equal(p.appels.length, 0)
  assert.match(p.d.getElementById('etat').textContent, /n’est plus valable/)
})

// ─── Lot A1-bis (spec §15) : le site de chaque logement ──────────────────────
const SITES = [
  { etiquette: 'En centre-ville…', nom: 'Ofuro Futari', description: '', site: 'ofurofutari.fr', site_url: 'https://ofurofutari.fr/' },
  { etiquette: '… ou à la montagne', nom: 'La bulle', description: '', site: 'coeurdevie65.com/la-bulle', site_url: '' },
  // Un serveur d'avant le lot, ou un site douteux : la page ne fabrique JAMAIS
  // un href depuis le texte, ni depuis un site_url qui ne serait pas https.
  { etiquette: '', nom: 'Piège', description: '', site: 'javascript:alert(1)', site_url: 'javascript:alert(1)' }
]

function verifierSites (d, cartes) {
  const attendus = cartes.filter(b => /^https:\/\//.test(b.site_url))
  const a = [...d.querySelectorAll('#biens a.site')]
  assert.deepEqual(a.map(e => e.getAttribute('href')), attendus.map(b => b.site_url), 'un lien seulement depuis un site_url https')
  assert.deepEqual(a.map(e => e.textContent), attendus.map(b => b.site))
  for (const e of a) {
    assert.equal(e.getAttribute('target'), '_blank')
    assert.match(e.getAttribute('rel'), /noopener/)
    assert.match(e.getAttribute('rel'), /noreferrer/, 'review A1-bis, constat 3 : le site de l hote ne recoit pas l URL de la page')
  }
  assert.deepEqual([...d.querySelectorAll('#biens .site')].map(e => e.textContent), cartes.map(b => b.site), 'l adresse reste lisible, en texte')
  assert.ok(![...d.querySelectorAll('#biens [href]')].some(e => /^javascript:/i.test(e.getAttribute('href'))))
}

test('LE TEST QUI COMPTE : la page d achat montre le site de chaque logement, en lien https seulement', async () => {
  const offre = { ...OFFRE, contenu: { ...OFFRE.contenu, fr: { ...OFFRE.contenu.fr, biens: SITES } } }
  const p = charger('offrir.html', `https://hote.test/offrir/${JETON}`, (u) => u.startsWith('/api/bon-public?') ? { status: 200, corps: offre } : null)
  await attendre()
  verifierSites(p.d, SITES)
  assert.equal(p.d.querySelectorAll('#biens a.site').length, 1)
  assert.equal(p.appels.length, 1, 'aucun appel de plus pour afficher les sites')
})

test('LE TEST QUI COMPTE : le bon imprimable montre le site de chaque logement, en lien https seulement', async () => {
  // Le bon montre deux logements au plus (sa mise en page) : deux rendus.
  const jeton = 'j'.repeat(43)
  for (const cartes of [[SITES[0], SITES[2]], [SITES[1], SITES[0]]]) {
    const p = charger('bon.html', `https://hote.test/bon#${jeton}`, () => ({ status: 200, corps: { bon: { ...BON, biens: cartes } } }))
    await attendre()
    verifierSites(p.d, cartes)
    assert.equal(p.d.querySelectorAll('#biens a.site').length, 1)
    assert.equal(p.appels.length, 1)
  }
})

// ─── D22 (Thierry, 1er decembre 2026) : un QR par logement, vers son site ────
test('LE TEST QUI COMPTE : le bon porte un QR par logement, seulement vers un site https bati par le serveur', async () => {
  const SVG = '<svg xmlns="http://www.w3.org/2000/svg" data-qr="x"><path stroke="#1B2340" d="M0 0h1"/></svg>'
  const jeton = 'j'.repeat(43)
  const cas = [
    // [cartes, nombre de QR de logement attendus]
    [[{ ...SITES[0], qr_svg: SVG }, { ...SITES[1], site_url: 'https://coeurdevie65.com/la-bulle', qr_svg: SVG.replace('"x"', '"y"') }], 2],
    // un site douteux ou sans site_url : pas de QR, meme si un SVG arrivait
    [[{ ...SITES[2], qr_svg: SVG }, { ...SITES[1], qr_svg: SVG }], 0],
    // un site_url https sans SVG : pas de QR vide
    [[{ ...SITES[0], qr_svg: '' }, { ...SITES[0], qr_svg: '<img src=x onerror=alert(1)>' }], 0],
    // review D22, constat 2 : un SVG porteur de script n'est qu'une IMAGE, jamais du DOM
    [[{ ...SITES[0], qr_svg: '<svg onload="alert(1)"><script>alert(2)</script></svg>' }], 1]
  ]
  for (const [cartes, attendus] of cas) {
    const p = charger('bon.html', `https://hote.test/bon#${jeton}`, () => ({ status: 200, corps: { bon: { ...BON, biens: cartes } } }))
    await attendre()
    const qr = [...p.d.querySelectorAll('#biens .qr-bien')]
    assert.equal(qr.length, attendus)
    for (const q of qr) {
      const img = q.querySelector('[role=img] > img')
      assert.ok(img && img.getAttribute('src').startsWith('data:image/svg+xml'), 'le QR est une IMAGE du SVG du serveur')
      assert.match(q.querySelector('[role=img]').getAttribute('aria-label'), /^https:\/\//)
      assert.equal(q.querySelector('.phrase').textContent, 'Découvrir ce logement')
    }
    // review D22, constat 3 : chaque QR est dans la carte de SON logement, et porte SON site
    const dom = [...p.d.querySelectorAll('#biens .bien')]
    assert.equal(dom.length, cartes.length)
    dom.forEach((carte, i) => {
      const c = cartes[i]
      const attendu = /^https:\/\//.test(c.site_url) && /^<svg[\s>]/.test(c.qr_svg) ? 1 : 0
      assert.equal(carte.querySelectorAll('.qr-bien').length, attendu, `carte ${i} : son QR, et pas celui d une autre`)
      if (!attendu) return
      assert.equal(carte.querySelector('.qr-bien [role=img]').getAttribute('aria-label'), c.site_url)
      const src = carte.querySelector('.qr-bien img').getAttribute('src')
      // review 2 de D22, constat 2 : l'URL data: est ENCODEE — un `#` brut ouvrirait un fragment et casserait l'image
      assert.equal(src, 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(c.qr_svg), 'l image est le SVG de CE logement, bien encode')
      assert.ok(!src.includes('#'))
    })
    assert.equal(p.d.querySelectorAll('#biens svg, #biens script, #biens [onload], #biens [onerror]').length, 0, 'aucun SVG ni script dans le DOM')
    assert.equal(p.d.querySelectorAll('#biens img').length, attendus, 'une image par QR, rien d autre')
    assert.equal(p.d.getElementById('scanner').textContent, 'Infos et conditions', 'le petit QR : la page d informations et de conditions')
    assert.ok(p.d.querySelector('#qr img[src^="data:image/svg+xml"]'), 'le petit QR reste')
    assert.equal(p.d.querySelectorAll('#qr svg').length, 0)
  }
})

// ─── D24 (Thierry, 2 decembre 2026) : le petit QR en bas de la carte, au centre ─
test('D24 : le petit QR « Infos et conditions » est SOUS les conditions, hors de la rangee des logements', async () => {
  const p = charger('bon.html', `https://hote.test/bon#${'j'.repeat(43)}`, () => ({ status: 200, corps: { bon: { ...BON, biens: [{ ...SITES[0], qr_svg: '<svg></svg>' }] } } }))
  await attendre()
  const infos = p.d.getElementById('qr').closest('.qr')
  const conditions = p.d.getElementById('conditions')
  assert.equal(infos.parentElement, p.d.getElementById('bon'), 'le bloc est un enfant direct de la carte')
  assert.equal(infos.closest('.bas'), null, 'il n est plus dans la rangee des logements')
  assert.ok(conditions.compareDocumentPosition(infos) & p.w.Node.DOCUMENT_POSITION_FOLLOWING, 'il vient apres les conditions')
  assert.equal(infos.nextElementSibling, null, 'il est le dernier element de la carte')
  assert.equal(p.d.getElementById('scanner').textContent, 'Infos et conditions')
})

// jsdom ne calcule aucune mise en page : on lui donne celle du navigateur.
// `exces({ taille, serre, compacte, polices })` rend de combien de pixels le
// petit QR entrerait dans la marge du bas. Ce que le double lit, il le lit
// comme le navigateur l'appliquerait (review D24, constat 2) :
//   - `serre` : le `white-space` CALCULE du texte d'une ligne (jsdom resout la
//     cascade), pas la classe que le code a posee ;
//   - `compacte` : le `gap` CALCULE de la carte ;
//   - `taille` : la variable posee sur les lignes — jsdom ne resout pas var(),
//     d'ou l'assertion `cssDeLaTaille` qui exige que le texte l'utilise ;
//   - un element sous `[hidden]` n'a aucune boite (rectangle vide) ;
//   - `polices` : faux jusqu'a ce que `document.fonts.ready` se resolve.
function chargerMesure (exces, { polices } = {}) {
  const etat = { polices: !polices }
  return charger('bon.html', `https://hote.test/bon#${'j'.repeat(43)}`, () => ({ status: 200, corps: { bon: BON } }), (w) => {
    if (polices) {
      const ready = new Promise(r => setTimeout(() => { etat.polices = true; r() }, 5))
      Object.defineProperty(w.document, 'fonts', { value: { ready }, configurable: true })
    }
    const vide = { top: 0, bottom: 0, left: 0, right: 0, width: 0, height: 0 }
    w.Element.prototype.getBoundingClientRect = function () {
      if (this.closest('[hidden]')) return vide
      const d = this.ownerDocument
      const bon = d.getElementById('bon')
      if (this === bon) return { ...vide, top: 76, bottom: 870, height: 794 }
      if (this.classList.contains('qr') && this.parentElement === bon) {
        const lignes = d.getElementById('lignes')
        const v = lignes.querySelector('.ligne .v')
        const mesure = {
          taille: parseFloat(lignes.style.getPropertyValue('--taille-lignes')) || 18,
          serre: w.getComputedStyle(v).whiteSpace === 'normal',
          compacte: w.getComputedStyle(bon).gap === '10px',
          polices: etat.polices
        }
        const limite = 870 - (parseFloat(w.getComputedStyle(bon).paddingBottom) || 0)
        return { ...vide, top: limite - 92, bottom: limite + exces(mesure), height: 92 }
      }
      return vide
    }
  })
}
const tailleLue = p => p.d.getElementById('lignes').style.getPropertyValue('--taille-lignes')
const serre = p => p.w.getComputedStyle(p.d.querySelector('#lignes .ligne .v')).whiteSpace === 'normal'
const compacte = p => p.w.getComputedStyle(p.d.getElementById('bon')).gap === '10px'
function cssDeLaTaille (p) {
  // Le texte des lignes PREND sa taille de la variable que pose `ajuster` :
  // sans elle, la variable changerait et le texte, non.
  assert.match(p.w.getComputedStyle(p.d.querySelector('#lignes .ligne .v')).fontSize, /^var\(--taille-lignes\b/)
}

test('D24 : un message ordinaire garde ses 18 px', async () => {
  const p = chargerMesure(() => -10)
  await attendre()
  assert.equal(tailleLue(p), '18px')
  assert.equal(serre(p), false)
  assert.equal(compacte(p), false)
})

test('LE TEST QUI COMPTE (D24) : un long message reduit le texte des lignes jusqu a ce que le petit QR tienne', async () => {
  // 3 px par palier : un depassement de moins d'un palier doit suffire a reduire
  const p = chargerMesure(({ taille }) => (taille - 14) * 3)
  await attendre()
  cssDeLaTaille(p)
  assert.equal(tailleLue(p), '14px', 'la plus grande taille ou le QR tient')
  assert.equal(serre(p), false, 'les retours a la ligne restent')
  assert.equal(compacte(p), false)
})

test('D24 : un message en nombreuses lignes courtes est fondu en un paragraphe', async () => {
  const p = chargerMesure(({ taille, serre }) => serre ? (taille - 16) * 10 : 100)
  await attendre()
  assert.equal(serre(p), true, 'le texte est bien rendu en paragraphe')
  assert.equal(tailleLue(p), '16px', 'on recommence a 18 px une fois fondu')
  assert.equal(compacte(p), false)
})

test('D24 (review, constat 1) : dernier palier, les espacements de la carte se resserrent', async () => {
  const p = chargerMesure(({ taille, compacte }) => compacte ? (taille - 15) * 10 : 100)
  await attendre()
  assert.equal(compacte(p), true)
  assert.equal(serre(p), true)
  assert.equal(tailleLue(p), '15px', 'on recommence a 18 px une fois resserre')
})

test('D24 : jamais sous 12 px, meme si rien ne tient', async () => {
  const p = chargerMesure(() => 100)
  await attendre()
  assert.equal(tailleLue(p), '12px')
  assert.equal(compacte(p), true)
  assert.equal(p.d.getElementById('vue').hidden, false, 'la carte reste affichee')
})

test('D24 (review, constat 2) : la mesure est refaite quand les polices arrivent, et repart de zero', async () => {
  // Avant les polices, le texte demande le paragraphe ; avec elles, tout tient a 18 px.
  const a = chargerMesure(({ serre, polices }) => polices ? -10 : (serre ? -10 : 100), { polices: true })
  await attendre()
  assert.equal(tailleLue(a), '18px')
  assert.equal(serre(a), false, 'le paragraphe de la premiere passe est defait')
  // Avant les polices, tout tient ; avec elles, il faut 14 px.
  const b = chargerMesure(({ taille, polices }) => polices ? (taille - 14) * 10 : -10, { polices: true })
  await attendre()
  assert.equal(tailleLue(b), '14px', 'la seconde passe a eu lieu')
  // Avant les polices, il faut resserrer la carte ; avec elles, tout tient.
  const c = chargerMesure(({ compacte, polices }) => polices ? -10 : (compacte ? -10 : 100), { polices: true })
  await attendre()
  assert.equal(compacte(c), false, 'le resserrement de la premiere passe est defait')
  assert.equal(tailleLue(c), '18px')
})

test('D24 (review, constat 3) : une carte masquee ne se mesure pas', async () => {
  const p = chargerMesure(() => -10)
  await attendre()
  assert.equal(tailleLue(p), '18px')
  p.d.getElementById('vue').hidden = true
  p.w.ajuster()
  assert.equal(tailleLue(p), '18px', 'rien n est reduit sur des rectangles vides')
  assert.equal(serre(p), false)
  assert.equal(compacte(p), false)
})

test('D24 : les reglages de mise en page mesures en navigateur sont en place', async () => {
  // Mesures faites dans Chrome (spec §15 quater) : avec 40 px de marge en bas,
  // une carte ordinaire debordait ; le bandeau de test dans le flux faisait
  // sortir le petit QR ; sans `margin-top: auto`, il ne serait pas en bas.
  const p = charger('bon.html', `https://hote.test/bon#${'j'.repeat(43)}`, () => ({ status: 200, corps: { bon: { ...BON, test: 'CARTE DE TEST' } } }))
  await attendre()
  const cs = e => p.w.getComputedStyle(e)
  assert.equal(cs(p.d.getElementById('bon')).paddingBottom, '28px')
  assert.equal(cs(p.d.getElementById('qr').closest('.qr')).marginTop, 'auto')
  assert.equal(cs(p.d.getElementById('test')).position, 'absolute', 'le bandeau de test est hors du flux')
  assert.equal(cs(p.d.querySelector('#lignes .ligne .v')).overflowWrap, 'anywhere', 'review D24, constat 5 : un long mot revient a la ligne')
})
