// tests/messages-pieces-page.test.js — les photos dans le fil de Messages
// (spec docs/specs/spec-messages-photos.md §4.3).
//
// Deux bancs : les regles de shared/messages-pieces.js, sans navigateur ; et
// la VRAIE page (tests/outils/banc-messages.js), dont on regarde ce que
// l'hote voit et ce qui part sur le reseau.

const test = require('node:test')
const assert = require('node:assert/strict')
const B = require('./outils/banc-messages')

let R
test.before(async () => { R = await import('../shared/messages-pieces.js') })

const MIN = 60000
const il = (ms) => new Date(Date.now() - ms).toISOString()
const jour = (d) => new Date(Date.now() + d * 86400000).toLocaleDateString('fr-CA', { timeZone: 'Europe/Paris' })
const URL_SIGNEE = 'https://projet.supabase.co/storage/v1/object/sign/messages-photos/u/m/p.jpg?token=T'
const URL_NEUVE = 'https://projet.supabase.co/storage/v1/object/sign/messages-photos/u/m/p.jpg?token=NEUF'
const entrant = (body, sent_at, extra = {}) => ({ sender: 'guest', direction: 'inbound', body, sent_at, kind: 'message', origine: null, ...extra })
const conv = (messages, extra = {}) => ({
  bookId: 'B1', propertyId: '209413', provider: 'channex', ota: 'Airbnb', platform: 'airbnb',
  guestName: 'Ana', firstNight: jour(1), lastNight: jour(4), status: 'confirmed',
  messages, lastTime: messages[messages.length - 1].sent_at, ...extra
})
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
const t = (k) => k

// ─── 1. Les regles ──────────────────────────────────────────────────────────

test('le HTML d\'une bulle : une vignette par photo prete, un etat sinon, sur UNE ligne', () => {
  const h = R.htmlDesPieces([{ etat: 'prete', url: URL_SIGNEE }, { etat: 'en_cours' }, { etat: 'indisponible' }], { esc, t })
  assert.doesNotMatch(h, /\n/, 'la bulle est en pre-wrap : aucun retour a la ligne')
  assert.equal((h.match(/<img /g) || []).length, 1)
  assert.match(h, /loading="lazy"/, 'chargee en differe : aucune image ne bloque le premier affichage')
  assert.match(h, /messages\.photo\.en_cours/)
  assert.match(h, /messages\.photo\.indisponible/)
  assert.equal(R.htmlDesPieces([], { esc, t }), '')
  assert.equal(R.htmlDesPieces(undefined, { esc, t }), '')
})

test('LE TEST QUI COMPTE : une adresse qui n\'est pas https ne devient JAMAIS une image', () => {
  for (const url of ['javascript:alert(1)', 'http://exemple.com/a.jpg', 'data:image/png;base64,AAAA', '" onerror="alert(1)', null]) {
    const h = R.htmlDesPieces([{ etat: 'prete', url }], { esc, t })
    assert.doesNotMatch(h, /<img|data-photo=/, String(url))
    assert.match(h, /indisponible/)
  }
  // Une adresse https est ECHAPPEE dans ses attributs.
  const h = R.htmlDesPieces([{ etat: 'prete', url: 'https://x.test/a.jpg?a=1&b="2"' }], { esc, t })
  assert.match(h, /src="https:\/\/x\.test\/a\.jpg\?a=1&amp;b=&quot;2&quot;"/)
})

test('LE TEST QUI COMPTE : les photos du fil sont redemandees tant qu\'une copie est en cours, au plus une fois par minute', () => {
  const maintenant = Date.now()
  const enCours = { messages: [entrant('', il(MIN), { pieces: [{ etat: 'en_cours' }] })], _piecesLuesLe: maintenant }
  assert.equal(R.piecesARelire(enCours, { maintenant }), true)
  assert.equal(R.piecesARelire(enCours, { maintenant, demandeesLe: maintenant - 30000 }), false, 'moins d\'une minute')
  assert.equal(R.piecesARelire(enCours, { maintenant, demandeesLe: maintenant - 61000 }), true)
  assert.equal(R.piecesARelire(enCours, { maintenant, demandeesLe: maintenant + 3600000 }), true, 'une heure qui recule ne bloque pas')
  // Pretes et fraiches : rien a demander. Pretes depuis 45 minutes : on renouvelle.
  const pretes = (luesIlYa) => ({ messages: [entrant('', il(MIN), { pieces: [{ etat: 'prete', url: URL_SIGNEE }] })], _piecesLuesLe: maintenant - luesIlYa })
  assert.equal(R.piecesARelire(pretes(10 * MIN), { maintenant }), false)
  assert.equal(R.piecesARelire(pretes(46 * MIN), { maintenant }), true)
  // Sans photo, ou seulement indisponibles : jamais.
  assert.equal(R.piecesARelire({ messages: [entrant('Bonjour', il(MIN))] }, { maintenant }), false)
  assert.equal(R.piecesARelire({ messages: [entrant('', il(MIN), { pieces: [{ etat: 'indisponible' }] })], _piecesLuesLe: 0 }, { maintenant }), false)
})

test('poserPieces : reconnait le message par son sens, son instant et son texte ; ne compte que ce qui change', () => {
  const T = il(5 * MIN)
  const messages = [entrant('', T, { pieces: [{ etat: 'en_cours' }] }), entrant('', il(4 * MIN))]
  assert.equal(R.poserPieces(messages, [{ direction: 'inbound', sent_at: T, body: '', pieces: [{ etat: 'prete', url: URL_SIGNEE }] }]), 1)
  assert.deepEqual(messages[0].pieces, [{ etat: 'prete', url: URL_SIGNEE }])
  assert.equal(R.poserPieces(messages, [{ direction: 'inbound', sent_at: T, body: '', pieces: [{ etat: 'prete', url: URL_SIGNEE }] }]), 0, 'identique : rien a repeindre')
  assert.equal(R.poserPieces(messages, [{ direction: 'outbound', sent_at: T, body: '', pieces: [{ etat: 'prete', url: URL_NEUVE }] }]), 0, 'un autre sens n\'est pas ce message')
})

// ─── 2. La vraie page ───────────────────────────────────────────────────────

async function monter ({ messages, repondre = () => ({}), piecesLuesLe = Date.now() }) {
  const appels = []
  const banc = B.monter({ appel: async (chemin, corps) => { appels.push({ chemin, corps }); return repondre(chemin, corps) } })
  Object.defineProperty(banc.doc, 'visibilityState', { configurable: true, get: () => 'visible' })
  await B.amorcer(banc)
  const { msg } = banc
  msg.etat.conversations = [conv(messages, { _piecesLuesLe: piecesLuesLe })]
  msg.etat.ouverte = 'B1'
  msg.etat.luLe = il(20000)
  msg.renderListe(); msg.renderFil()
  return { banc, msg, doc: banc.doc, appels,
    directs: () => appels.filter(a => a.chemin.startsWith('/api/messages?direct=1')).map(a => new URL(a.chemin, 'https://x.test').searchParams),
    fermer: () => { try { banc.window.clearTimeout(msg.direct.minuteur) } catch {} banc.fermer() } }
}
const bulles = (doc) => [...doc.querySelectorAll('[data-list="fil"] .bulle')]

test('LE TEST QUI COMPTE : une photo du voyageur s\'affiche dans sa bulle ; un message sans texte n\'affiche que sa photo', async () => {
  const v = await monter({ messages: [entrant('', il(10 * MIN), { pieces: [{ etat: 'prete', url: URL_SIGNEE }] }), entrant('Et voici le code', il(9 * MIN), { pieces: [{ etat: 'en_cours' }] })] })
  try {
    const [photo, avecTexte] = bulles(v.doc)
    const img = photo.querySelector('img[data-photo-img]')
    assert.ok(img, 'la vignette est la')
    assert.equal(img.getAttribute('src'), URL_SIGNEE)
    assert.equal(img.getAttribute('loading'), 'lazy')
    assert.equal(photo.textContent.trim(), '', 'aucun texte parasite autour d\'une photo seule')
    assert.match(avecTexte.textContent, /Photo en cours de récupération/)
    assert.match(avecTexte.textContent, /Et voici le code$/, 'le texte suit la photo')
  } finally { v.fermer() }
})

test('la photo s\'ouvre en grand au clic, se ferme au clic et a Echap', async () => {
  const v = await monter({ messages: [entrant('', il(10 * MIN), { pieces: [{ etat: 'prete', url: URL_SIGNEE }] })] })
  try {
    const calque = v.doc.querySelector('[data-bind="photo-plein"]')
    assert.equal(calque.hidden, true)
    v.doc.querySelector('[data-photo]').click()
    assert.equal(calque.hidden, false)
    assert.equal(calque.querySelector('img').getAttribute('src'), URL_SIGNEE)
    calque.click()
    assert.equal(calque.hidden, true)
    assert.equal(calque.querySelector('img').hasAttribute('src'), false)
    v.doc.querySelector('[data-photo]').click()
    v.doc.dispatchEvent(new v.banc.window.KeyboardEvent('keydown', { key: 'Escape' }))
    assert.equal(calque.hidden, true)
  } finally { v.fermer() }
})

test('LE TEST QUI COMPTE : la copie arrivee APRES le message se pose dans le fil ouvert, sans pastille ni rechargement', async () => {
  const T = il(2 * MIN)
  const v = await monter({
    messages: [entrant('', T, { pieces: [{ etat: 'en_cours' }] })],
    repondre: (chemin) => chemin.startsWith('/api/messages?direct=1')
      ? { messages: [], taches: [], dernier: null, complet: true, curseur: 'C1',
          pieces: [{ direction: 'inbound', sent_at: T, body: '', pieces: [{ etat: 'prete', url: URL_SIGNEE }] }] }
      : {}
  })
  try {
    assert.equal(v.doc.querySelector('[data-list="fil"] img'), null)
    await v.msg.relireDirect()
    assert.equal(v.directs()[0].get('pieces'), '1', 'une copie en cours : la page demande les photos du fil')
    assert.equal(v.doc.querySelector('[data-list="fil"] img').getAttribute('src'), URL_SIGNEE)
    assert.equal(v.doc.querySelector('[data-bind="fil-nouveau"]').hidden, true, 'rien n\'est arrive : pas de pastille')
    // La minute suivante seulement : pas de nouvelle demande dans la foulee.
    await v.msg.relireDirect()
    assert.equal(v.directs()[1].get('pieces'), null)
  } finally { v.fermer() }
})

test('les adresses de plus de 45 minutes sont renouvelees ; un fil sans photo ne demande jamais rien', async () => {
  const T = il(60 * MIN)
  const v = await monter({
    messages: [entrant('', T, { pieces: [{ etat: 'prete', url: URL_SIGNEE }] })],
    piecesLuesLe: Date.now() - 46 * MIN,
    repondre: (chemin) => chemin.startsWith('/api/messages?direct=1')
      ? { messages: [], taches: [], dernier: null, complet: true, curseur: 'C1',
          pieces: [{ direction: 'inbound', sent_at: T, body: '', pieces: [{ etat: 'prete', url: URL_NEUVE }] }] }
      : {}
  })
  try {
    await v.msg.relireDirect()
    assert.equal(v.directs()[0].get('pieces'), '1')
    assert.equal(v.doc.querySelector('[data-list="fil"] img').getAttribute('src'), URL_NEUVE)
  } finally { v.fermer() }
  const w = await monter({ messages: [entrant('Bonjour', il(2 * MIN))] })
  try {
    await w.msg.relireDirect()
    assert.equal(w.directs()[0].get('pieces'), null)
  } finally { w.fermer() }
})

test('un fil tenu en main n\'est pas repeint : la photo attend que l\'hote le lache, sans pastille', async () => {
  const T = il(2 * MIN)
  const v = await monter({ messages: [entrant('', T, { pieces: [{ etat: 'en_cours' }] })] })
  try {
    const fil = v.doc.querySelector('[data-list="fil"]')
    const bouton = v.doc.createElement('button'); fil.appendChild(bouton); bouton.focus()
    v.msg.appliquerPieces(v.msg.etat.conversations[0], [{ direction: 'inbound', sent_at: T, body: '', pieces: [{ etat: 'prete', url: URL_SIGNEE }] }])
    assert.equal(fil.querySelector('img'), null, 'pas de repeint sous la main de l\'hote')
    assert.equal(v.msg.direct.piecesDifferees, true)
    assert.equal(v.doc.querySelector('[data-bind="fil-nouveau"]').hidden, true)
    bouton.blur(); bouton.remove()
    v.msg.renderFil()
    assert.equal(fil.querySelector('img').getAttribute('src'), URL_SIGNEE)
  } finally { v.fermer() }
})

test('une image qui ne se charge plus fait redemander les photos — seulement si ses adresses ont pu expirer (review 1, constat 2)', async () => {
  // Adresses de dix minutes : l'echec peut venir d'une expiration.
  const v = await monter({ messages: [entrant('', il(5 * MIN), { pieces: [{ etat: 'prete', url: URL_SIGNEE }] })], piecesLuesLe: Date.now() - 10 * MIN })
  try {
    const c = v.msg.etat.conversations[0]
    v.doc.querySelector('[data-list="fil"] img').dispatchEvent(new v.banc.window.Event('error'))
    assert.equal(c._piecesLuesLe, 0)
  } finally { v.fermer() }
  // Adresses toutes fraiches : l'image echouerait encore, on ne boucle pas.
  const w = await monter({ messages: [entrant('', il(5 * MIN), { pieces: [{ etat: 'prete', url: URL_SIGNEE }] })] })
  try {
    const c = w.msg.etat.conversations[0]
    const avant = c._piecesLuesLe
    w.doc.querySelector('[data-list="fil"] img').dispatchEvent(new w.banc.window.Event('error'))
    assert.equal(c._piecesLuesLe, avant)
  } finally { w.fermer() }
})

test('LE TEST QUI COMPTE : un message SANS texte et sans photo, recent, fait demander les photos du fil (review 1, constat 1)', async () => {
  // Arrive par le webhook sans ses pieces ; l'import les pose ensuite sur la
  // MEME ligne : seule la lecture des photos du fil peut les rapporter.
  const T = il(3 * MIN)
  const v = await monter({
    messages: [entrant('', T)],
    repondre: (chemin) => chemin.startsWith('/api/messages?direct=1')
      ? { messages: [], taches: [], dernier: null, complet: true, curseur: 'C1',
          pieces: [{ direction: 'inbound', sent_at: T, body: '', pieces: [{ etat: 'en_cours' }] }] }
      : {}
  })
  try {
    await v.msg.relireDirect()
    assert.equal(v.directs()[0].get('pieces'), '1')
    assert.match(bulles(v.doc)[0].textContent, /Photo en cours de récupération/)
  } finally { v.fermer() }
  // Un message vide ANCIEN ne fait rien demander.
  const maintenant = Date.now()
  assert.equal(R.piecesARelire({ messages: [entrant('', il(40 * MIN))] }, { maintenant }), false)
  assert.equal(R.piecesARelire({ messages: [entrant('', il(10 * MIN), { _local: true })] }, { maintenant }), false, 'une bulle locale n\'est pas un message recu')
})

test('une photo HEIC s\'affiche en lien a ouvrir, pas en image cassee', async () => {
  const URL_HEIC = 'https://projet.supabase.co/storage/v1/object/sign/messages-photos/u/m/p.heic?token=T'
  const v = await monter({ messages: [entrant('', il(10 * MIN), { pieces: [{ etat: 'prete', url: URL_HEIC, format: 'heic' }] })] })
  try {
    const b = bulles(v.doc)[0]
    assert.equal(b.querySelector('img'), null)
    const a = b.querySelector('a.bulle__photo')
    assert.equal(a.getAttribute('href'), URL_HEIC)
    assert.equal(a.getAttribute('rel'), 'noopener noreferrer')
    assert.match(a.textContent, /HEIC/)
  } finally { v.fermer() }
})

test('changer de fil remet a zero l\'attente des photos (review 1, constat 8)', async () => {
  const v = await monter({ messages: [entrant('Bonjour', il(10 * MIN))] })
  try {
    v.msg.direct.piecesDemandeesLe = Date.now()
    v.msg.direct.piecesDifferees = true
    v.msg.changerDeFilDirect()
    assert.equal(v.msg.direct.piecesDemandeesLe, 0)
    assert.equal(v.msg.direct.piecesDifferees, false)
  } finally { v.fermer() }
})
