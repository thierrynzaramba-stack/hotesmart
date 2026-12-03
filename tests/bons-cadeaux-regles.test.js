// tests/bons-cadeaux-regles.test.js
// Spec : docs/specs/spec-bons-cadeaux.md §3.2, §4.2, §6.2 — KB : docs/kb/bons-cadeaux.md
//
// Le code, les regles de montant et de dates, et le contenu du bon.

const test = require('node:test')
const assert = require('node:assert')
const crypto = require('crypto')

process.env.BOOKING_SECRET_ENCRYPTION_KEY = crypto.randomBytes(32).toString('base64')
process.env.APP_URL = 'https://hote.test'

const C = require('../lib/bons-cadeaux/code')
const R = require('../lib/bons-cadeaux/regles')
const K = require('../lib/bons-cadeaux/contenu')

// ─── Le code ─────────────────────────────────────────────────────────────────
test('un code : prefixe + 10 signes sans 0/O ni 1/I, jamais deux fois le meme', () => {
  const vus = new Set()
  for (let i = 0; i < 2000; i++) {
    const c = C.genererCode('RQND')
    assert.match(c, /^RQND-[2-9A-HJ-NP-Z]{5}-[2-9A-HJ-NP-Z]{5}$/)
    assert.ok(!/[01OI]/.test(c.slice(5)))
    vus.add(c)
  }
  assert.equal(vus.size, 2000)
  assert.match(C.genererCode('rqnd'), /^RQND-/, 'le prefixe se lit en majuscules, comme la contrainte SQL')
  assert.throws(() => C.genererCode('R'), /prefixe/)
  assert.throws(() => C.genererCode('R1'), /prefixe/)
})

test('la saisie ignore casse, espaces et tirets ; le HMAC est stable', () => {
  const c = C.genererCode('RQND')
  const h = C.hacherCode(c)
  assert.equal(C.hacherCode(c.toLowerCase().replace(/-/g, ' ')), h)
  assert.equal(C.finDuCode(c), c.replace(/-/g, '').slice(-4))
  assert.ok(C.formePlausible(c.toLowerCase()))
  assert.ok(!C.formePlausible('RQND-1234'))
})

test('LE TEST QUI COMPTE : le HMAC depend de la cle — une copie de la table ne suffit pas', () => {
  const c = 'RQND-7KQ2M-X9HTA'
  const h1 = C.hacherCode(c)
  assert.notEqual(h1, crypto.createHash('sha256').update('RQND7KQ2MX9HTA').digest('hex'), 'pas un SHA-256 nu')
  const avant = process.env.BOOKING_SECRET_ENCRYPTION_KEY
  process.env.BOOKING_SECRET_ENCRYPTION_KEY = crypto.randomBytes(32).toString('base64')
  try { assert.notEqual(C.hacherCode(c), h1) } finally { process.env.BOOKING_SECRET_ENCRYPTION_KEY = avant }
  process.env.BOOKING_SECRET_ENCRYPTION_KEY = Buffer.alloc(16).toString('base64')
  try { assert.throws(() => C.hacherCode(c), /taille/) } finally { process.env.BOOKING_SECRET_ENCRYPTION_KEY = avant }
})

test('le jeton imprimable : 43 caracteres, stocke par son SHA-256', () => {
  const j = C.nouveauJeton()
  assert.match(j, C.JETON_FORME)
  assert.equal(C.hacherJeton(j), crypto.createHash('sha256').update(j).digest('hex'))
})

// ─── Les dates (D16, D17, D18) ───────────────────────────────────────────────
test('LE TEST QUI COMPTE : « aujourd hui » se lit a PARIS, pas en UTC', () => {
  // 23 h 30 UTC le 30 novembre = 0 h 30 le 1er decembre a Paris.
  assert.equal(R.aujourdhuiParis(new Date('2026-11-30T23:30:00Z')), '2026-12-01')
  assert.equal(R.aujourdhuiParis(new Date('2026-07-31T22:30:00Z')), '2026-08-01', 'heure d ete : UTC+2')
})

test('date de debut : au plus tot aujourd hui, au plus tard + max_start_days', () => {
  const offre = { max_start_days: 30, validity_months: 12 }
  const now = new Date('2026-12-01T10:00:00Z')
  assert.deepEqual(R.debutDemande('2026-12-01', offre, now), { ok: true, debut: '2026-12-01', fin: '2027-12-01' })
  assert.equal(R.debutDemande('2026-11-30', offre, now).raison, 'debut_passe')
  assert.equal(R.debutDemande('2026-12-31', offre, now).ok, true)
  assert.equal(R.debutDemande('2027-01-01', offre, now).raison, 'debut_trop_loin')
  assert.equal(R.debutDemande('2026-02-30', offre, now).raison, 'debut_invalide')
  assert.equal(R.debutDemande('', offre, now).raison, 'debut_invalide')
})

test('fin = debut + 12 mois, comme make_interval de Postgres', () => {
  assert.equal(R.ajouterMois('2027-01-31', 1), '2027-02-28')
  assert.equal(R.ajouterMois('2028-02-29', 12), '2029-02-28')
  assert.equal(R.ajouterMois('2026-11-30', 12), '2027-11-30')
})

test('montant : euros entiers dans [min, max], rendu en centimes', () => {
  const offre = { min_cents: 5000, max_cents: 50000 }
  assert.deepEqual(R.montantDemande(150, offre), { ok: true, cents: 15000 })
  assert.equal(R.montantDemande(49, offre).raison, 'montant_trop_bas')
  assert.equal(R.montantDemande(501, offre).raison, 'montant_trop_haut')
  assert.equal(R.montantDemande(50.5, offre).raison, 'montant_invalide')
  assert.equal(R.montantDemande('abc', offre).raison, 'montant_invalide')
})

test('etat d un bon : lu de ses dates, la date de fin est INCLUSE', () => {
  const bon = { status: 'active', balance_cents: 100, starts_on: '2027-01-05', expires_on: '2028-01-05' }
  const a = iso => new Date(`${iso}T11:00:00Z`)
  assert.equal(R.etatDuBon(bon, a('2027-01-04')), 'pas_encore')
  assert.equal(R.etatDuBon(bon, a('2027-01-05')), 'actif')
  assert.equal(R.etatDuBon(bon, a('2028-01-05')), 'actif', 'le dernier jour vaut encore')
  assert.equal(R.etatDuBon(bon, a('2028-01-06')), 'expire')
  assert.equal(R.etatDuBon({ ...bon, balance_cents: 0 }, a('2027-06-01')), 'epuise')
  assert.equal(R.etatDuBon({ ...bon, status: 'cancelled' }, a('2027-06-01')), 'annule')
})

test('les champs saisis sont nettoyes et bornes', () => {
  assert.equal(R.texte('  a\u0000b\u0007c  ', 10), 'abc')
  assert.equal(R.texte('x'.repeat(400), R.BORNES.message).length, 300)
  assert.ok(R.emailValide('a@b.fr'))
  assert.ok(!R.emailValide('a@b'))
  assert.equal(R.base(), 'https://hote.test')
})

// ─── Le contenu (maquette corrigee, decisions du 29 novembre) ────────────────
const OFFRE = {
  token: 'o'.repeat(43), name: 'Rien que nous deux',
  content: {
    fr: { marque: 'Cœur de vie', titre: 'Rien que nous deux', sous_titre: 'Une nuit à deux.', signature: 'Thierry',
      biens: { p1: { etiquette: 'La bulle en ville', nom: 'Ofuro Futari · Toulouse' } } },
    en: { titre: 'Just the two of us' }
  }
}
const BON = { lang: 'fr', initial_cents: 15000, currency: 'EUR', starts_on: '2027-01-05', expires_on: '2028-01-05',
  recipient_names: 'Léa <b>et</b> Tom', from_name: 'Marie', message: '', buyer_name: 'Marie Dupont', code_fin: '9HTA' }
const BIENS = [{ property_id: 'p1', name: 'Ofuro' }, { property_id: 'p2', name: 'La bulle' }]

test('LE TEST QUI COMPTE : le bon ne dit ni « deux personnes » ni « écrivez à », et dit « du … au … »', () => {
  const c = K.contenuDuBon({ bon: BON, offre: OFFRE, biens: BIENS, code: 'RQND-7KQ2M-X9HTA' })
  const tout = JSON.stringify(c)
  assert.ok(!/deux personnes|écrivez|appelez|Bon n°/i.test(tout), tout)
  assert.equal(c.validite, 'du 5 janvier 2027 au 5 janvier 2028')
  // Intl pose une espace insecable fine avant l'euro.
  assert.equal(c.valeur.replace(/\s/gu, ' '), '150 €')
  assert.equal(c.url_utiliser, `https://hote.test/utiliser/${OFFRE.token}#RQND-7KQ2M-X9HTA`)
  assert.ok(/uniquement en ligne/.test(c.conditions))
  assert.deepEqual(c.biens.map(b => b.nom), ['Ofuro Futari · Toulouse', 'La bulle'], 'texte de l offre, sinon le nom du bien')
  assert.ok(!c.lignes.some(l => l.libelle === 'Message'), 'pas de ligne Message vide')
})

test('une langue absente retombe sur le francais, champ par champ', () => {
  const c = K.contenuDuBon({ bon: { ...BON, lang: 'en' }, offre: OFFRE, biens: BIENS, code: 'X' })
  assert.equal(c.titre, 'Just the two of us')
  assert.equal(c.marque, 'Cœur de vie')
  assert.equal(c.validite, 'from 5 January 2027 to 5 January 2028')
  assert.equal(K.contenuDuBon({ bon: { ...BON, lang: 'de' }, offre: OFFRE, biens: BIENS, code: 'X' }).lang, 'fr')
})

test('l e-mail echappe ce que l acheteur a tape, et reprend les textes du bon', () => {
  const { html, sujet, contenu } = K.emailAcheteur({ bon: BON, offre: OFFRE, biens: BIENS, code: 'RQND-7KQ2M-X9HTA', urlBon: 'https://hote.test/bon#j' })
  assert.ok(!html.includes('<b>et</b>'), 'aucune balise de l acheteur ne passe')
  assert.ok(html.includes('Léa &lt;b&gt;et&lt;/b&gt; Tom'))
  assert.equal(sujet, 'Votre carte cadeau « Rien que nous deux »')
  // Les memes textes que le bon imprimable : une seule source.
  for (const v of [contenu.valeur, contenu.validite, contenu.code, K.esc(contenu.conditions)]) {
    assert.ok(html.includes(v), `l e-mail doit reprendre « ${v} »`)
  }
  assert.ok(!/deux personnes|écrivez à|appelez/i.test(html))
})

// ─── Lot A1-bis (spec §15) : le lien vers le site d'un logement ──────────────
test('LE TEST QUI COMPTE : un lien de site n existe que pour une adresse https sure, batie par le serveur', () => {
  assert.equal(K.urlDuSite('ofurofutari.fr'), 'https://ofurofutari.fr/')
  assert.equal(K.urlDuSite('coeurdevie65.com/la-bulle'), 'https://coeurdevie65.com/la-bulle')
  assert.equal(K.urlDuSite('  https://ofurofutari.fr/le-rituel  '), 'https://ofurofutari.fr/le-rituel')
  assert.equal(K.urlDuSite('HTTPS://Ofurofutari.fr'), 'https://ofurofutari.fr/')
  // Le port par defaut s'efface : seule la garde `u.port` refuse un autre port.
  assert.equal(K.urlDuSite('https://ofurofutari.fr:443/x'), 'https://ofurofutari.fr/x')
  // Un `%` dans le CHEMIN, `?` et `#` gardent leur lien : seul le nom d'hote est compare.
  assert.equal(K.urlDuSite('ofurofutari.fr/la%20bulle?x=1#y'), 'https://ofurofutari.fr/la%20bulle?x=1#y')
  for (const v of [
    'javascript:alert(1)', 'JavaScript:alert(1)', ' javascript:alert(1)', 'data:text/html,x',
    'vbscript:x', 'http://ofurofutari.fr', '//evil.fr', 'https://user:pw@evil.fr', 'https://evil.fr@ofurofutari.fr',
    'ofurofutari.fr:8080', 'localhost', 'https://127.0.0.1/', '10.0.0.1', 'a b.fr', 'x"onmouseover=1.fr',
    "o'f.fr", 'ofuro<futari.fr', 'https://\\evil.fr', 'mailto:a@b.fr', 'x'.repeat(201) + '.fr', '', null, undefined, 42,
    // review A1-bis, constat 2 : chaque garde a son cas, que seule elle refuse
    'https://ofurofutari.fr:8080', 'evil.fr:443', ['ofurofutari.fr'],
    // review A1-bis, constat 1 : l'Unicode que l'IDNA convertit en point, en
    // barre ou en lettre — le texte lu et la destination divergeraient
    'coeurdevie65.com\u2215la-bulle.fr', 'ofurofutari.fr\u3002evil.com', 'ofurofutari.fr\uff0eevil.com',
    '\u24d4\u24e5\u24d8\u24db.com', 'ofurofutari.fr\u200b', 'café.fr',
    // review 2 du lot A1-bis, constat 1 : le meme Unicode, encode en `%XX`
    // dans le nom d'hote — de l'ASCII imprimable que le parseur decode
    'ofurofutari.fr%2Eevil.com', 'ofurofutari.fr%E3%80%82evil.com', 'coeurdevie65.com%E2%88%95la-bulle.fr',
    '%E2%93%94%E2%93%A5%E2%93%98%E2%93%9B.com', 'ofurofutari%2efr', '%6Ffurofutari.fr', 'https://ofurofutari.fr%2Eevil.com/x'
  ]) {
    assert.equal(K.urlDuSite(v), '', `aucun lien pour ${JSON.stringify(v)}`)
  }
})

test('les cartes des biens portent le texte du site ET son lien, rien de plus pour un site douteux', () => {
  const offre = {
    token: 'o'.repeat(43), name: 'Rien que nous deux',
    content: { fr: { biens: {
      p1: { nom: 'Ofuro Futari · Toulouse', site: 'ofurofutari.fr' },
      p2: { nom: 'La bulle', site: 'javascript:alert(1)' },
      // review 2 du lot A1-bis, constat 2 : une valeur qui n'est pas du texte
      // n'est ni un lien, ni un texte affiche (« [object Object] »)
      p3: { nom: 'Autre', site: ['ofurofutari.fr'] }
    } } }
  }
  const c = K.cartesDesBiens(offre, [...BIENS, { property_id: 'p3', name: 'Autre' }], 'fr')
  assert.deepEqual(c.map(b => [b.site, b.site_url]), [
    ['ofurofutari.fr', 'https://ofurofutari.fr/'],
    ['javascript:alert(1)', ''],
    ['', '']
  ])
  const bon = K.contenuDuBon({ bon: BON, offre, biens: BIENS, code: 'X' })
  assert.equal(bon.biens[0].site_url, 'https://ofurofutari.fr/', 'le bon imprimable recoit le meme lien')
  assert.deepEqual(K.cartesDesBiens(OFFRE, BIENS, 'fr').map(b => b.site_url), ['', ''], 'sans site, aucun lien')
})

test('D22 : les libelles des QR et la premiere etape de l e-mail, dans les trois langues', () => {
  const attendus = {
    // « Decouvrir », pas « Reserver » : vrai avant comme apres B1 (decision de Thierry, 1er dec.)
    fr: ['Découvrir ce logement', 'Infos et conditions', 'Scannez sur la carte le QR code du logement choisi, ou ouvrez le lien ci-dessous.', 'Choisissez vos dates.'],
    es: ['Descubrir este alojamiento', 'Información y condiciones', 'Escanee en la tarjeta el código QR del alojamiento elegido o abra el enlace de abajo.', 'Elija sus fechas.'],
    en: ['Discover this place', 'Information and terms', 'Scan the QR code of your chosen place on the gift card, or open the link below.', 'Choose your dates.']
  }
  for (const [lang, [bien, infos, etape, etape2]] of Object.entries(attendus)) {
    const c = K.contenuDuBon({ bon: { ...BON, lang }, offre: OFFRE, biens: BIENS, code: 'X' })
    assert.equal(c.scanner_bien, bien)
    assert.equal(c.scanner_infos, infos)
    assert.ok(!('scanner' in c), 'l ancien libelle du QR unique a disparu')
    const { html } = K.emailAcheteur({ bon: { ...BON, lang }, offre: OFFRE, biens: BIENS, code: 'X', urlBon: 'https://hote.test/bon#x' })
    assert.ok(html.includes(K.libelles(lang).email_etapes[0]), 'l e-mail porte la premiere etape')
    assert.equal(K.libelles(lang).email_etapes[0], etape)
    assert.equal(K.libelles(lang).email_etapes[1], etape2)
    // le lien de l'e-mail porte le meme nom que le petit QR du bon : la meme page
    assert.equal(K.libelles(lang).email_reserver_lien, infos)
    assert.ok(html.includes(`>${infos}</a>`))
  }
})

// ─── « Carte cadeau », plus jamais « bon cadeau » (Thierry, 1er decembre 2026) ─
// Tout texte FRANCAIS montre a l'acheteur, au beneficiaire, a l'hote ou au
// fondateur (alertes). Les adresses (/bon, /utiliser), les noms du code et de
// la base ne changent pas. ⚠ Le mot est interdit AUSSI comme adjectif
// (« Bon sejour ! » rougirait) : voulu, pour qu'aucun « bon » ne se relise
// comme l'ancien nom de l'objet.
test('LE TEST QUI COMPTE : aucun texte francais visible ne dit « bon », il dit « carte »', () => {
  const fs = require('fs')
  const path = require('path')
  const MOT_BON = /(?<![\w.$-])bons?(?![\w.(:])/i
  const textes = []
  const parSource = {}
  const lire = (source, quoi, t) => { textes.push([`${source} ${quoi}`, t]); parSource[source] = (parSource[source] || 0) + 1 }
  for (const [cle, v] of Object.entries(K.libelles('fr'))) {
    const vals = typeof v === 'function' ? [v('X', 'Y')] : Array.isArray(v) ? v : [v]
    for (const x of vals) lire('contenu', cle, String(x))
  }
  // les deux e-mails tels qu'envoyes (balises retirees ; les textes de la fixture ne disent pas « bon »)
  const sansBalises = h => h.replace(/<[^>]+>/g, ' ')
  const acheteur = K.emailAcheteur({ bon: BON, offre: OFFRE, biens: BIENS, code: 'X', urlBon: 'https://hote.test/bon#x' })
  lire('email', 'acheteur sujet', acheteur.sujet); lire('email', 'acheteur corps', sansBalises(acheteur.html))
  const hote = K.emailHote({ bon: { ...BON, code_fin: 'X9HTA', buyer_name: 'Marie', buyer_email: 'm@x.fr' }, offre: OFFRE })
  lire('email', 'hote sujet', hote.sujet); lire('email', 'hote corps', sansBalises(hote.html))
  // les dictionnaires FR des trois pages publiques, et leur titre d'onglet
  for (const page of ['offrir.html', 'bon.html', 'utiliser.html']) {
    const src = fs.readFileSync(path.join(__dirname, '..', 'pages', page), 'utf8')
    lire(page, '<title>', src.match(/<title>([^<]*)<\/title>/)[1])
    const fr = src.match(/\bfr: \{[\s\S]*?\n\s*\}/)[0]
    for (const m of fr.matchAll(/'([^'\\]*(?:\\.[^'\\]*)*)'/g)) lire(page, 'fr', m[1])
  }
  // les alertes du module : leurs titres (founder-notify) et leurs details (les
  // appels a `alerter(`), lus dans le source — le module charge un client a l'import
  const titres = fs.readFileSync(path.join(__dirname, '..', 'lib', 'founder-notify.js'), 'utf8')
  for (const [, cle, v] of titres.matchAll(/^\s*(bon_[a-z_]+):\s*'((?:[^'\\]|\\.)*)'/gm)) lire('alertes', cle, v)
  for (const f of ['lib/bons-cadeaux/webhook.js', 'api/book-webhook.js']) {
    const src = fs.readFileSync(path.join(__dirname, '..', f), 'utf8')
    let i = 0
    while ((i = src.indexOf('alerter(', i)) !== -1) {
      let j = i + 8; let prof = 1
      while (prof && j < src.length) { if (src[j] === '(') prof++; else if (src[j] === ')') prof--; j++ }
      const appel = src.slice(i, j)
      if (!/function|=>/.test(appel.slice(0, 40))) {
        for (const m of appel.matchAll(/`(?:[^`\\]|\\.)*`|'(?:[^'\\\n]|\\.)*'/g)) {
          const t = m[0].slice(1, -1).replace(/\$\{[^}]*\}/g, '')
          if (!/^bon_[a-z_]+$/.test(t)) lire('details', f, t)
        }
      }
      i = j
    }
  }
  const fautifs = textes.filter(([, t]) => MOT_BON.test(t))
  assert.deepEqual(fautifs, [], 'un texte visible dit encore « bon »')
  // (review D23, constat 5) un minimum PAR source : une page sortie du balayage rougit
  const minimum = { contenu: 25, email: 4, 'offrir.html': 30, 'bon.html': 2, 'utiliser.html': 8, alertes: 10, details: 15 }
  for (const [src, n] of Object.entries(minimum)) assert.ok((parSource[src] || 0) >= n, `${src} : ${parSource[src] || 0} textes lus, ${n} attendus`)
  assert.equal(K.libelles('fr').bon_cadeau, 'Carte cadeau')
  assert.equal(K.libelles('fr').annule, 'Cette carte a été annulée.')
})
