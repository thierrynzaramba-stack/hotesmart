// tests/messages-traduction-dom.test.js — un message traduit, dans la VRAIE
// page Messages (spec-messages-traduction.md §4.3 et §4.4).
//
// Banc : tests/outils/banc-messages.js — le vrai module de pages/messages.html
// et le vrai rendu partage des avis (shared/avis-traduction.js) dans un vrai
// DOM. Le reseau est double au niveau de l'appel : on affirme ce que l'hote
// voit, et ce qui part.

const test = require('node:test')
const assert = require('node:assert/strict')
const B = require('./outils/banc-messages')

const MIN = 60000
const il = (ms) => new Date(Date.now() - ms).toISOString()
const jour = (d) => new Date(Date.now() + d * 86400000).toLocaleDateString('fr-CA', { timeZone: 'Europe/Paris' })

const ES = 'Hola, llegamos a las 18h'
const TRADUIT = 'Bonjour, nous arrivons à 18h'
const entrant = (body, sent_at, extra = {}) => ({ sender: 'guest', direction: 'inbound', body, sent_at, kind: 'message', origine: null, ...extra })
const conv = (messages) => ({
  bookId: 'B1', propertyId: '169567', provider: 'channex', ota: 'BookingCom', platform: 'booking',
  guestName: 'Maria', firstNight: jour(5), lastNight: jour(9), status: 'confirmed',
  messages, lastTime: messages[messages.length - 1].sent_at
})

async function monterTraduction ({ messages, repondre = () => ({}) }) {
  const appels = []
  const banc = B.monter({ appel: async (chemin, corps) => { appels.push({ chemin, corps }); return repondre(chemin, corps) } })
  // L'onglet affiche (jsdom ne l'est pas) : la relecture en direct ne part qu'alors.
  Object.defineProperty(banc.doc, 'visibilityState', { configurable: true, get: () => 'visible' })
  // La VRAIE init : c'est elle qui branche la bascule « Voir l'original ».
  await B.amorcer(banc)
  const { msg } = banc
  msg.etat.conversations = [conv(messages)]
  msg.etat.ouverte = 'B1'
  msg.etat.luLe = il(20000)
  msg.renderListe(); msg.renderFil()
  return { banc, msg, doc: banc.doc, appels, fermer: () => { try { banc.window.clearTimeout(msg.direct.minuteur) } catch {} banc.fermer() } }
}
const bulle = (doc) => doc.querySelector('[data-list="fil"] .bulle--voyageur')
const visible = (el) => el && !el.hidden

test('LE TEST QUI COMPTE : un message traduit s\'affiche TRADUIT, l\'original a un clic', async () => {
  const v = await monterTraduction({ messages: [entrant(ES, il(60 * MIN), { traduction: { source: 'es', texte: TRADUIT } })] })
  try {
    const b = bulle(v.doc)
    const t = b.querySelector('.avt-t'), o = b.querySelector('.avt-o')
    assert.equal(t.textContent, TRADUIT)
    assert.equal(o.textContent, ES)
    assert.ok(visible(t) && !visible(o), 'la traduction se lit, l\'original attend')
    const mention = b.querySelector('.avt-mention')
    assert.match(mention.textContent, /^Traduit \(espagnol\) · Voir l’original$/)
    // La bascule est branchee par init(), sur le fil : un clic montre l'original…
    b.querySelector('[data-trad-bascule]').click()
    assert.ok(!visible(t) && visible(o))
    assert.equal(b.querySelector('[data-trad-bascule]').textContent, 'Voir la traduction')
    // …un second revient a la traduction.
    b.querySelector('[data-trad-bascule]').click()
    assert.ok(visible(t) && !visible(o))
  } finally { v.fermer() }
})

test('un message sans traduction reste tel quel, sans mention ni zone', async () => {
  const v = await monterTraduction({ messages: [entrant('Bonjour <b>', il(60 * MIN))] })
  try {
    const b = bulle(v.doc)
    assert.equal(b.textContent, 'Bonjour <b>', 'le texte reste echappe')
    assert.equal(b.querySelector('.avt-mention'), null)
    assert.equal(b.querySelector('[data-trad-zone]'), null)
  } finally { v.fermer() }
})

test('la page envoie sa langue de lecture sur chaque lecture de messages', async () => {
  const v = await monterTraduction({ messages: [entrant(ES, il(60 * MIN))] })
  try {
    await v.msg.relireListe()
    await v.msg.relireDirect()
    const lectures = v.appels.filter(a => /^\/api\/messages\?/.test(a.chemin))
    assert.ok(lectures.length >= 3, JSON.stringify(lectures.map(a => a.chemin)))
    for (const a of lectures) {
      assert.equal(new URL(a.chemin, 'https://x.test').searchParams.get('langue'), 'fr', a.chemin)
    }
  } finally { v.fermer() }
})

test('LE TEST QUI COMPTE : la traduction arrivee APRES le message se pose dans le fil ouvert, sans pastille ni saut', async () => {
  const recent = entrant(ES, il(2 * MIN))
  const v = await monterTraduction({
    messages: [recent],
    repondre: (chemin) => chemin.startsWith('/api/messages?direct=1')
      ? { messages: [], taches: [], dernier: null, complet: true, curseur: 'C1',
          traductions: [{ direction: 'inbound', sent_at: recent.sent_at, body: ES, traduction: { source: 'es', texte: TRADUIT } }] }
      : {}
  })
  try {
    assert.equal(bulle(v.doc).querySelector('.avt-t'), null, 'pas encore traduit')
    await v.msg.relireDirect()
    const directs = v.appels.filter(a => a.chemin.startsWith('/api/messages?direct=1'))
    assert.equal(new URL(directs[0].chemin, 'https://x.test').searchParams.get('traductions'), '1',
      'un message recent sans traduction : la page demande les traductions')
    assert.equal(bulle(v.doc).querySelector('.avt-t').textContent, TRADUIT)
    assert.equal(v.doc.querySelector('[data-bind="fil-nouveau"]').hidden, true, 'rien n\'est arrive : pas de pastille')
  } finally { v.fermer() }
})

test('les traductions ne sont demandees que pour un message recent qui n\'en a pas', async () => {
  const v = await monterTraduction({ messages: [entrant(ES, il(60 * MIN))] })
  try {
    const f = v.msg.traductionsEnAttente
    const maintenant = Date.now()
    assert.equal(f({ messages: [entrant(ES, il(2 * MIN))] }, maintenant), true)
    assert.equal(f({ messages: [entrant(ES, il(20 * MIN))] }, maintenant), false, 'plus de 15 minutes : le cron l\'aurait traduit')
    assert.equal(f({ messages: [entrant(ES, il(2 * MIN), { traduction: { source: 'es', texte: TRADUIT } })] }, maintenant), false)
    assert.equal(f({ messages: [entrant('   ', il(2 * MIN))] }, maintenant), false, 'rien a traduire')
    assert.equal(f({ messages: [entrant(ES, il(2 * MIN), { _local: true })] }, maintenant), false, 'une bulle locale n\'est pas encore un message')
  } finally { v.fermer() }
})

test('un fil tenu en main n\'est pas repeint : la traduction attend le rendu suivant', async () => {
  const recent = entrant(ES, il(2 * MIN))
  const v = await monterTraduction({ messages: [recent] })
  try {
    // L'hote a le focus dans le fil (un bouton de la bulle).
    const fil = v.doc.querySelector('[data-list="fil"]')
    const bouton = v.doc.createElement('button'); fil.appendChild(bouton); bouton.focus()
    v.msg.appliquerTraductions(v.msg.etat.conversations[0], [{ direction: 'inbound', sent_at: recent.sent_at, body: ES, traduction: { source: 'es', texte: TRADUIT } }])
    assert.equal(bulle(v.doc).querySelector('.avt-t'), null, 'pas de repeint sous la main de l\'hote')
    assert.deepEqual(v.msg.etat.conversations[0].messages[0].traduction, { source: 'es', texte: TRADUIT }, 'la traduction est gardee')
    bouton.blur(); bouton.remove()
    v.msg.renderFil()
    assert.equal(bulle(v.doc).querySelector('.avt-t').textContent, TRADUIT)
  } finally { v.fermer() }
})

// ─── Review 1 ───────────────────────────────────────────────────────────────

const FR = 'Merci, à demain'
const sortant = (body, sent_at, extra = {}) => ({ sender: 'host', direction: 'outbound', body, sent_at, kind: 'message', origine: 'hote', ...extra })

test('⚠ un message francais lu en francais n\'est plus redemande une fois REGLE (review 1, constat 1)', async () => {
  const recent = sortant(FR, il(2 * MIN))
  const v = await monterTraduction({
    messages: [recent],
    repondre: (chemin) => chemin.startsWith('/api/messages?direct=1')
      ? { messages: [], taches: [], dernier: null, complet: true, curseur: 'C1',
          traductions: [{ direction: 'outbound', sent_at: recent.sent_at, body: FR, reglee: true }] }
      : {}
  })
  try {
    const c = v.msg.etat.conversations[0]
    assert.equal(v.msg.traductionsEnAttente(c), true, 'avant : pas encore reglee')
    await v.msg.relireDirect()
    assert.equal(v.msg.traductionsEnAttente(c), false, 'reglee : plus rien a demander')
    v.msg.direct.traductionsDemandeesLe = 0
    await v.msg.relireDirect()
    const directs = v.appels.filter(a => a.chemin.startsWith('/api/messages?direct=1'))
    assert.equal(new URL(directs[1].chemin, 'https://x.test').searchParams.get('traductions'), null)
    assert.equal(bulle2(v.doc).textContent, FR, 'rien n\'a change a l\'ecran')
  } finally { v.fermer() }
})
const bulle2 = (doc) => doc.querySelector('[data-list="fil"] .bulle--hote')

test('les traductions recentes se demandent au plus UNE fois par minute', async () => {
  const v = await monterTraduction({ messages: [entrant(ES, il(2 * MIN))] })
  try {
    const c = v.msg.etat.conversations[0]
    const t0 = Date.now()
    v.msg.direct.traductionsDemandeesLe = 0
    assert.equal(v.msg.demanderTraductions(c, t0), true)
    assert.equal(v.msg.demanderTraductions(c, t0 + 5000), false, '5 s plus tard : non')
    assert.equal(v.msg.demanderTraductions(c, t0 + 59000), false)
    assert.equal(v.msg.demanderTraductions(c, t0 + 61000), true, 'une minute plus tard : oui')
  } finally { v.fermer() }
})

test('⚠ le menu ⋯ ouvert dans l\'en-tete n\'est pas referme par une traduction ; elle se peint quand il l\'est (review 1, constat 2)', async () => {
  const recent = entrant(ES, il(2 * MIN))
  const v = await monterTraduction({
    messages: [recent],
    repondre: (chemin) => chemin.startsWith('/api/messages?direct=1')
      ? { messages: [], taches: [], dernier: null, complet: true, curseur: 'C1' } : {}
  })
  try {
    const menu = v.doc.querySelector('[data-bind="fil-entete"] details')
    assert.ok(menu, 'le menu ⋯ du fil existe')
    menu.open = true
    v.msg.appliquerTraductions(v.msg.etat.conversations[0], [{ direction: 'inbound', sent_at: recent.sent_at, body: ES, traduction: { source: 'es', texte: TRADUIT } }])
    assert.equal(v.doc.querySelector('[data-bind="fil-entete"] details'), menu, 'le menu n\'a pas ete remplace')
    assert.equal(menu.open, true, 'le menu reste ouvert')
    assert.equal(bulle(v.doc).querySelector('.avt-t'), null)
    // L'hote referme le menu : la relecture suivante peint la traduction, sans pastille.
    menu.open = false
    await v.msg.relireDirect()
    assert.equal(bulle(v.doc).querySelector('.avt-t').textContent, TRADUIT)
    assert.equal(v.doc.querySelector('[data-bind="fil-nouveau"]').hidden, true)
  } finally { v.fermer() }
})

test('« Voir l\'original » reste ouvert apres un repeint du fil (review 1, constat 9)', async () => {
  const v = await monterTraduction({ messages: [entrant(ES, il(60 * MIN), { traduction: { source: 'es', texte: TRADUIT } })] })
  try {
    bulle(v.doc).querySelector('[data-trad-bascule]').click()
    assert.ok(visible(bulle(v.doc).querySelector('.avt-o')))
    v.msg.renderFil()
    const b = bulle(v.doc)
    assert.ok(visible(b.querySelector('.avt-o')) && !visible(b.querySelector('.avt-t')), 'l\'original est toujours affiche')
    assert.equal(b.querySelector('[data-trad-bascule]').textContent, 'Voir la traduction')
    // Et revenir a la traduction est retenu aussi.
    b.querySelector('[data-trad-bascule]').click()
    v.msg.renderFil()
    assert.ok(visible(bulle(v.doc).querySelector('.avt-t')))
  } finally { v.fermer() }
})

test('changer de fil remet la demande a zero ; une heure qui recule ne bloque pas (review 2, constat 6)', async () => {
  const v = await monterTraduction({ messages: [entrant(ES, il(2 * MIN))] })
  try {
    const c = v.msg.etat.conversations[0]
    const t0 = Date.now()
    v.msg.direct.traductionsDemandeesLe = 0
    assert.equal(v.msg.demanderTraductions(c, t0), true)
    assert.equal(v.msg.demanderTraductions(c, t0 + 1000), false)
    // L'heure du poste recule (sortie de veille) : on redemande.
    assert.equal(v.msg.demanderTraductions(c, t0 - 30000), true)
    v.msg.direct.traductionsDifferees = true
    v.msg.changerDeFilDirect()
    assert.equal(v.msg.direct.traductionsDemandeesLe, 0)
    assert.equal(v.msg.direct.traductionsDifferees, false)
  } finally { v.fermer() }
})

test('les originaux sont rouverts AVANT la descente au dernier message, qui reste le dernier geste (review 2, constat 3)', () => {
  const html = require('node:fs').readFileSync(require('node:path').join(__dirname, '..', 'pages', 'messages.html'), 'utf8')
  const debut = html.indexOf('function renderFil ()')
  const suite = html.slice(debut + 1).search(/\n(async )?function /)
  const corps = html.slice(debut, debut + 1 + suite)
  const rouvre = corps.indexOf('reappliquerOriginaux(deroule)')
  const descend = corps.lastIndexOf('deroule.scrollTop = deroule.scrollHeight')
  assert.ok(rouvre > 0 && descend > rouvre, 'la descente doit suivre la reouverture des originaux')
})
