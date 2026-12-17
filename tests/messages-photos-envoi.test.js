// tests/messages-photos-envoi.test.js — l'envoi de photos depuis Messages, cote
// page (spec docs/specs/spec-messages-photos.md §5) : les regles partagees, et
// la VRAIE page dans un vrai DOM (banc tests/outils/banc-messages.js).
//
// ⚠ CE QUE CES TESTS GARDENT, PAR ORDRE DE COUT D'UNE ERREUR :
//  1. UNE PHOTO NE PART QUE DANS SON FIL : choisie pour un voyageur, elle ne
//     part jamais chez un autre.
//  2. RIEN NE PART SANS « ENVOYER », et le texte part AVANT les photos, une
//     requete par photo, l'une apres l'autre.
//  3. RIEN N'EST PERDU : une photo non envoyee reste dans le fil avec
//     « Reessayer », qui renvoie la MEME photo.
//  4. Le bouton n'apparait que pour Airbnb, Booking.com, Expedia d'un logement
//     relie au partenaire de canal, et pour qui peut ecrire.

const test = require('node:test')
const assert = require('node:assert/strict')
const B = require('./outils/banc-messages')

let R
test.before(async () => { R = await import('../shared/messages-photos-envoi.js') })

const MIN = 60000
const il = (ms) => new Date(Date.now() - ms).toISOString()
const jour = (d) => new Date(Date.now() + d * 86400000).toLocaleDateString('fr-CA', { timeZone: 'Europe/Paris' })
const PROP = '5a1b2c3d-0000-4000-8000-00000000abcd'
const entrant = (body, sent_at) => ({ sender: 'guest', direction: 'inbound', body, sent_at, kind: 'message', origine: null })
const conv = (bookId, extra = {}) => ({
  bookId, propertyId: PROP, provider: 'channex', ota: 'Airbnb', platform: 'airbnb',
  guestName: 'Ana', firstNight: jour(1), lastNight: jour(4), status: 'confirmed',
  messages: [entrant('Bonjour', il(30 * MIN))], lastTime: il(30 * MIN), ...extra
})

// ─── 1. Les regles ──────────────────────────────────────────────────────────

test('photoPossible : Airbnb, Booking.com, Expedia d\'un logement relie au partenaire ; rien d\'autre', () => {
  assert.equal(R.photoPossible(conv('B1')), true)
  assert.equal(R.photoPossible(conv('B1', { platform: 'booking' })), true)
  assert.equal(R.photoPossible(conv('B1', { platform: 'expedia' })), true)
  assert.equal(R.photoPossible(conv('B1', { platform: 'direct' })), false, 'reservation directe : e-mail')
  assert.equal(R.photoPossible(conv('B1', { platform: 'vrbo' })), false)
  assert.equal(R.photoPossible(conv('B1', { platform: 'ota' })), false)
  assert.equal(R.photoPossible(conv('B1', { propertyId: '209413' })), false, 'logement Beds24')
  assert.equal(R.photoPossible(conv(null)), false, 'une demande sans reservation')
  assert.equal(R.photoPossible(null), false)
})

test('dimensionsReduites : 1 600 px au plus sur le grand cote, proportions gardees, jamais agrandie', () => {
  assert.deepEqual(R.dimensionsReduites(4032, 3024), { largeur: 1600, hauteur: 1200 })
  assert.deepEqual(R.dimensionsReduites(3024, 4032), { largeur: 1200, hauteur: 1600 })
  assert.deepEqual(R.dimensionsReduites(800, 600), { largeur: 800, hauteur: 600 })
  assert.deepEqual(R.dimensionsReduites(1600, 10), { largeur: 1600, hauteur: 10 })
  assert.deepEqual(R.dimensionsReduites(20000, 1), { largeur: 1600, hauteur: 1 })
  assert.deepEqual(R.dimensionsReduites(0, NaN), { largeur: 1, hauteur: 1 })
})

test('placeRestante : cinq photos au plus, et on dit combien n\'ont pas ete prises', () => {
  assert.deepEqual(R.placeRestante(0, [1, 2, 3]), { gardes: [1, 2, 3], refuses: 0 })
  assert.deepEqual(R.placeRestante(0, [1, 2, 3, 4, 5, 6, 7]), { gardes: [1, 2, 3, 4, 5], refuses: 2 })
  assert.deepEqual(R.placeRestante(4, [1, 2]), { gardes: [1], refuses: 1 })
  assert.deepEqual(R.placeRestante(5, [1]), { gardes: [], refuses: 1 })
})

test('reduirePhoto : dessine a la taille reduite, en JPEG, et libere l\'image decodee', async () => {
  const traces = {}
  const image = { width: 4032, height: 3024, close: () => { traces.fermee = true } }
  const r = await R.reduirePhoto('fichier', {
    decoder: async (f) => { traces.decode = f; return image },
    toile: (l, h) => {
      traces.toile = [l, h]
      return {
        getContext: () => ({ drawImage: (img, x, y, w, h2) => { traces.dessin = [img === image, x, y, w, h2] } }),
        toDataURL: (type, q) => { traces.format = [type, q]; return 'data:image/jpeg;base64,/9j/4AAQ' }
      }
    }
  })
  assert.deepEqual(r, { donnees: '/9j/4AAQ', apercu: 'data:image/jpeg;base64,/9j/4AAQ' })
  assert.deepEqual(traces.toile, [1600, 1200])
  assert.deepEqual(traces.dessin, [true, 0, 0, 1600, 1200])
  assert.deepEqual(traces.format, ['image/jpeg', 0.85])
  assert.equal(traces.fermee, true)
})

test('reduirePhoto : une photo trop lourde pour Booking.com (1 Mo) redescend en qualite, par paliers', async () => {
  const lourd = 'A'.repeat(Math.ceil(R.OCTETS_VISES * 4 / 3) + 400)
  const qualites = []
  const r = await R.reduirePhoto('f', {
    decoder: async () => ({ width: 10, height: 10 }),
    toile: () => ({ getContext: () => ({ drawImage () {} }),
      toDataURL: (type, q) => { qualites.push(q); return 'data:image/jpeg;base64,' + (q > 0.6 ? lourd : 'QUJD') } })
  })
  assert.deepEqual(qualites, [0.85, 0.7, 0.55])
  assert.equal(r.donnees, 'QUJD')
  // Une photo legere ne redescend pas.
  const une = []
  await R.reduirePhoto('f', { decoder: async () => ({ width: 10, height: 10 }),
    toile: () => ({ getContext: () => ({ drawImage () {} }), toDataURL: (t2, q) => { une.push(q); return 'data:image/jpeg;base64,QUJD' } }) })
  assert.deepEqual(une, [0.85])
  assert.equal(R.octetsDuBase64('QUJD'), 3)
  assert.equal(R.octetsDuBase64('QUI='), 2)
})

test('reduirePhoto : une toile qui ne rend pas du JPEG (navigateur qui l\'ignore) est une photo illisible', async () => {
  let fermee = false
  await assert.rejects(R.reduirePhoto('f', {
    decoder: async () => ({ width: 10, height: 10, close: () => { fermee = true } }),
    toile: () => ({ getContext: () => ({ drawImage () {} }), toDataURL: () => 'data:image/png;base64,iVBOR' })
  }), /photo_illisible/)
  assert.equal(fermee, true, 'l\'image decodee est liberee meme en echec')
  await assert.rejects(R.reduirePhoto('heic', { decoder: async () => { throw new Error('format') }, toile: () => null }))
})

// ─── 2. La page ─────────────────────────────────────────────────────────────

// Des outils de reduction doubles : chaque « fichier » donne une photo distincte.
const outils = {
  decoder: async (f) => { if (f === 'illisible') throw new Error('HEIC'); return { width: 3000, height: 2000, nom: f } },
  toile: () => {
    let nom = ''
    return {
      getContext: () => ({ drawImage: (img) => { nom = img.nom } }),
      toDataURL: () => 'data:image/jpeg;base64,' + Buffer.from('photo-' + nom).toString('base64').replace(/=+$/, '')
    }
  }
}
const donneesDe = (nom) => Buffer.from('photo-' + nom).toString('base64').replace(/=+$/, '')

async function monter ({ conversations = [conv('B1'), conv('B2', { guestName: 'Marie' })], ecriture = true,
  repondre = () => ({ success: true }) } = {}) {
  const appels = []
  const banc = B.monter({ ecriture, appel: async (chemin, corps) => {
    appels.push({ chemin, corps })
    if (chemin.startsWith('/api/messages?direct=1')) return { messages: [], taches: [], infos: [], dernier: null, complet: true }
    if (chemin === '/api/channel-message') return repondre(corps, appels)
    return {}
  } })
  Object.defineProperty(banc.doc, 'visibilityState', { configurable: true, get: () => 'visible' })
  await B.amorcer(banc)
  const { msg } = banc
  msg.etat.conversations = conversations
  msg.etat.ouverte = 'B1'
  msg.etat.luLe = il(20000)
  msg.renderListe(); msg.renderFil()
  const doc = banc.doc
  return {
    banc, msg, doc, appels,
    bouton: () => doc.querySelector('[data-bind="photo"]'),
    vignettes: () => [...doc.querySelectorAll('[data-bind="photos-choisies"] img')],
    zoneVignettes: () => doc.querySelector('[data-bind="photos-choisies"]'),
    envois: () => appels.filter(a => a.chemin === '/api/channel-message' || a.chemin === '/api/beds24').map(a => a.corps),
    enAttente: () => [...doc.querySelectorAll('[data-list="fil"] .bulle__photo--envoi img')],
    fermer: () => { try { banc.window.clearTimeout(msg.direct.minuteur) } catch {} banc.fermer() }
  }
}
const attendre = async (n = 10) => { for (let i = 0; i < n; i++) await new Promise(r => setImmediate(r)) }
// Attendre une CONDITION, jamais un delai fixe (review 1, D2 : 60 ms fixes
// echouaient 2 fois sur 10).
const jusqua = async (cond, max = 2000) => {
  const fin = Date.now() + max
  while (!cond()) { if (Date.now() > fin) throw new Error('condition jamais atteinte'); await new Promise(r => setTimeout(r, 2)) }
}
const taper = (v, texte) => { const z = v.doc.querySelector('[data-bind="texte"]'); z.value = texte }

test('le bouton Photo : visible pour une reservation Airbnb ; absent pour une directe, un logement Beds24, ou sans droit d\'ecriture', async () => {
  const v = await monter()
  assert.equal(v.bouton().hidden, false)
  v.msg.etat.conversations[0].platform = 'direct'; v.msg.renderFil()
  assert.equal(v.bouton().hidden, true, 'directe')
  v.msg.etat.conversations[0].platform = 'airbnb'; v.msg.etat.conversations[0].propertyId = '209413'; v.msg.renderFil()
  assert.equal(v.bouton().hidden, true, 'Beds24')
  v.fermer()
  const lecteur = await monter({ ecriture: false })
  assert.equal(lecteur.bouton().hidden, true, 'lecture seule')
  await lecteur.msg.ajouterPhotos(['a'], outils)
  assert.equal(lecteur.vignettes().length, 0, 'et la fonction refuse aussi')
  lecteur.fermer()
})

test('LE TEST QUI COMPTE : choisir des photos ne fait RIEN partir ; elles attendent en vignettes', async () => {
  const v = await monter()
  await v.msg.ajouterPhotos(['a', 'b'], outils)
  assert.equal(v.vignettes().length, 2)
  assert.equal(v.zoneVignettes().hidden, false)
  assert.equal(v.envois().length, 0)
  v.fermer()
})

test('cinq au plus : le surplus n\'est pas pris, et on le dit ; le bouton se grise a cinq', async () => {
  const v = await monter()
  await v.msg.ajouterPhotos(['a', 'b', 'c', 'd', 'e', 'f', 'g'], outils)
  assert.equal(v.vignettes().length, 5)
  assert.match(v.doc.body.textContent, /messages\.photo\.max|5 photos au plus/)
  assert.equal(v.bouton().disabled, true)
  v.fermer()
})

test('une photo illisible (HEIC dans Chrome) est ecartee, on le dit, les autres restent', async () => {
  const v = await monter()
  await v.msg.ajouterPhotos(['a', 'illisible', 'b'], outils)
  assert.equal(v.vignettes().length, 2)
  assert.match(v.doc.body.textContent, /messages\.photo\.illisible|n’a pas pu être lue/)
  v.fermer()
})

test('retirer une vignette : elle ne partira pas', async () => {
  const v = await monter()
  await v.msg.ajouterPhotos(['a', 'b'], outils)
  v.doc.querySelector('[data-photo-retirer="0"]').click()
  assert.equal(v.vignettes().length, 1)
  await v.msg.envoyer(); await attendre()
  assert.deepEqual(v.envois().map(e => e.photo), [donneesDe('b')])
  v.fermer()
})

test('LE TEST QUI COMPTE : « Envoyer » fait partir le TEXTE D\'ABORD, puis chaque photo dans SA requete, l\'une apres l\'autre', async () => {
  const ordre = []
  let enVol = 0, maxEnVol = 0
  const v = await monter({ repondre: async (corps) => {
    enVol++; maxEnVol = Math.max(maxEnVol, enVol)
    ordre.push(corps.photo ? 'photo:' + corps.photo : 'texte:' + corps.message)
    await new Promise(r => setTimeout(r, 5))
    enVol--
    return { success: true }
  } })
  await v.msg.ajouterPhotos(['a', 'b'], outils)
  taper(v, 'Voici le chemin')
  await v.msg.envoyer()
  await jusqua(() => ordre.length === 3 && enVol === 0 && v.enAttente().length === 0)
  assert.deepEqual(ordre, ['texte:Voici le chemin', 'photo:' + donneesDe('a'), 'photo:' + donneesDe('b')])
  assert.equal(maxEnVol, 1, 'une requete a la fois')
  const photos = v.envois().filter(e => e.photo)
  for (const e of photos) {
    assert.equal(e.message, undefined, 'une photo part SANS texte')
    assert.equal(e.bookingId, 'B1')
    assert.equal(e.propertyId, PROP)
    assert.equal(e.origine, 'hote')
  }
  assert.equal(v.vignettes().length, 0, 'les vignettes sont vidées')
  assert.equal(v.enAttente().length, 0, 'parties : plus rien en attente')
  v.fermer()
})

test('des photos sans texte partent aussi par « Envoyer »', async () => {
  const v = await monter()
  await v.msg.ajouterPhotos(['a'], outils)
  await v.msg.envoyer(); await attendre()
  assert.deepEqual(v.envois().map(e => e.photo), [donneesDe('a')])
  v.fermer()
})

test('LE TEST QUI COMPTE : une photo choisie pour Ana ne part JAMAIS chez Marie', async () => {
  const v = await monter()
  await v.msg.ajouterPhotos(['a'], outils)
  // L'hote change de fil et envoie un texte a Marie.
  v.msg.etat.ouverte = 'B2'; v.msg.renderFil()
  assert.equal(v.vignettes().length, 0, 'les vignettes d\'Ana ne s\'affichent pas chez Marie')
  taper(v, 'Bonjour Marie')
  await v.msg.envoyer(); await attendre()
  assert.deepEqual(v.envois().map(e => [e.bookingId, e.photo || null]), [['B2', null]])
  // De retour chez Ana, sa photo l'attend toujours.
  v.msg.etat.ouverte = 'B1'; v.msg.renderFil()
  assert.equal(v.vignettes().length, 1)
  v.fermer()
})

test('LE TEST QUI COMPTE : une photo non envoyee reste dans le fil avec « Reessayer », qui renvoie la MEME photo', async () => {
  let refuser = true
  const v = await monter({ repondre: () => refuser ? { __statut: 502, __corps: { success: false } } : { success: true } })
  await v.msg.ajouterPhotos(['a'], outils)
  await v.msg.envoyer(); await attendre()
  assert.equal(v.enAttente().length, 1, 'la photo reste visible')
  const meta = v.doc.querySelector('[data-list="fil"] [data-reessayer]')
  assert.ok(meta, 'Reessayer est offert')
  assert.match(v.doc.querySelector('[data-list="fil"]').textContent, /messages\.photo\.not_sent|Non envoyée/)
  refuser = false
  meta.click(); await attendre()
  const photos = v.envois().map(e => e.photo)
  assert.deepEqual(photos, [donneesDe('a'), donneesDe('a')])
  assert.equal(v.enAttente().length, 0)
  v.fermer()
})

test('LE TEST QUI COMPTE : le texte echoue, les photos NE PARTENT PAS avant lui ; tout reste a reessayer, dans l\'ordre', async () => {
  let refuserTexte = true
  const v = await monter({ repondre: (corps) => corps.message && refuserTexte ? { __statut: 502, __corps: {} } : { success: true } })
  await v.msg.ajouterPhotos(['a'], outils)
  taper(v, 'Bonjour')
  await v.msg.envoyer(); await attendre(20)
  assert.deepEqual(v.envois().map(e => e.photo || e.message), ['Bonjour'], 'la photo ne part pas sans sa legende')
  assert.equal(v.doc.querySelectorAll('[data-list="fil"] [data-reessayer]').length, 2, 'le texte ET la photo restent a reessayer')
  assert.equal(v.enAttente().length, 1, 'la photo reste visible')
  // L'hote renvoie le texte, puis la photo.
  refuserTexte = false
  v.doc.querySelector('[data-list="fil"] [data-reessayer="0"]').click(); await attendre(20)
  v.doc.querySelector('[data-list="fil"] [data-reessayer]').click(); await attendre(20)
  assert.deepEqual(v.envois().map(e => e.photo || e.message), ['Bonjour', 'Bonjour', donneesDe('a')])
  v.fermer()
})

test('LE TEST QUI COMPTE : une photo PEUT-ETRE partie (coupure, 504, reponse perdue) le dit, au lieu de « Non envoyee »', async () => {
  for (const reponse of [{ __statut: 502, __corps: { success: false, incertain: true } }, { __statut: 504, __corps: {} }]) {
    const v = await monter({ repondre: () => reponse })
    await v.msg.ajouterPhotos(['a'], outils)
    await v.msg.envoyer(); await attendre(20)
    const fil = v.doc.querySelector('[data-list="fil"]').textContent
    assert.match(fil, /messages\.photo\.incertaine|Peut-être envoyée/, String(reponse.__statut))
    assert.doesNotMatch(fil, /messages\.photo\.not_sent|Non envoyée/)
    v.fermer()
  }
  // Un refus sur (le serveur ne dit pas incertain) reste « Non envoyee ».
  const v = await monter({ repondre: () => ({ __statut: 422, __corps: { motif: 'photo_indisponible' } }) })
  await v.msg.ajouterPhotos(['a'], outils)
  await v.msg.envoyer(); await attendre(20)
  assert.match(v.doc.querySelector('[data-list="fil"]').textContent, /messages\.photo\.not_sent|Non envoyée/)
  v.fermer()
})

test('hors reseau, rien n\'est parti : « Non envoyee », pas « Peut-etre envoyee » (review 2, constat 5)', async () => {
  const v = await monter()
  await v.msg.ajouterPhotos(['a'], outils)
  Object.defineProperty(v.banc.window.navigator, 'onLine', { configurable: true, get: () => false })
  v.banc.window.fetch = async () => { throw new TypeError('Failed to fetch') }
  await v.msg.envoyer(); await attendre(20)
  const fil = v.doc.querySelector('[data-list="fil"]').textContent
  assert.match(fil, /messages\.photo\.not_sent|Non envoyée/)
  assert.doesNotMatch(fil, /messages\.photo\.incertaine|Peut-être envoyée/)
  v.fermer()
  // En ligne, une reponse perdue (aucun statut) reste incertaine.
  const w = await monter()
  await w.msg.ajouterPhotos(['a'], outils)
  Object.defineProperty(w.banc.window.navigator, 'onLine', { configurable: true, get: () => true })
  w.banc.window.fetch = async () => { throw new TypeError('Failed to fetch') }
  await w.msg.envoyer(); await attendre(20)
  assert.match(w.doc.querySelector('[data-list="fil"]').textContent, /messages\.photo\.incertaine|Peut-être envoyée/)
  w.fermer()
})

test('trop lourde pour le canal (413) : la page dit pourquoi (review 2, constat 4)', async () => {
  const v = await monter({ repondre: () => ({ __statut: 413, __corps: { motif: 'trop_lourde' } }) })
  await v.msg.ajouterPhotos(['a'], outils)
  await v.msg.envoyer(); await attendre(20)
  assert.match(v.doc.querySelector('[data-list="fil"]').textContent, /messages\.photo\.trop_lourde|trop lourde pour ce canal/)
  v.fermer()
})

test('une photo partie reste visible tout de suite (bulle locale), en attendant sa ligne du coeur', async () => {
  const v = await monter()
  await v.msg.ajouterPhotos(['a'], outils)
  await v.msg.envoyer(); await attendre(20)
  const locales = v.msg.etat.conversations[0].messages.filter(m => m._local)
  assert.equal(locales.length, 1)
  assert.equal(locales[0].body, '')
  assert.equal(v.enAttente().length, 0, 'plus en attente : partie')
  const imgs = [...v.doc.querySelectorAll('[data-list="fil"] .bulle__photo--partie img')]
  assert.equal(imgs.length, 1)
  assert.equal(imgs[0].getAttribute('src'), 'data:image/jpeg;base64,' + donneesDe('a'))
  v.fermer()
})

test('le bouton du fil ouvre le choix de l\'appareil, et un choix y arrive par le champ fichier', async () => {
  const v = await monter()
  const champ = v.doc.querySelector('[data-bind="photo-fichiers"]')
  let ouvert = 0
  champ.click = () => { ouvert++ }
  v.bouton().click()
  assert.equal(ouvert, 1)
  // Le vrai navigateur decode et dessine ; jsdom non : on lui prete ces outils.
  const w = v.banc.window
  w.createImageBitmap = async () => ({ width: 4000, height: 3000, nom: 'x', close () {} })
  w.HTMLCanvasElement.prototype.getContext = function () { return { drawImage () {} } }
  w.HTMLCanvasElement.prototype.toDataURL = function () { return 'data:image/jpeg;base64,/9j/AAAA' }
  Object.defineProperty(champ, 'files', { configurable: true, get: () => [new w.Blob(['x'], { type: 'image/jpeg' })] })
  champ.dispatchEvent(new w.Event('change'))
  await attendre(20)
  assert.equal(v.vignettes().length, 1)
  assert.equal(v.envois().length, 0)
  v.fermer()
})

test('l\'apercu d\'une vignette n\'est jamais une adresse etrangere', async () => {
  const v = await monter()
  v.msg.etat.photosChoisies.set('B1', [{ donnees: 'AAAA', apercu: 'https://ailleurs.exemple/x.jpg' }, { donnees: 'BBBB', apercu: 'javascript:alert(1)' }])
  v.msg.renderFil()
  for (const img of v.vignettes()) assert.equal(img.getAttribute('src'), '')
  v.fermer()
})
