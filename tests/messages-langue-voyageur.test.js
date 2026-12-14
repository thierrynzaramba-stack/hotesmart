// tests/messages-langue-voyageur.test.js — chantier « Messages — traduire dans
// la langue de chacun », ETAPE 2 (spec docs/specs/spec-messages-traduction.md
// §5 et §5.1). Les messages programmes partent dans la langue du voyageur,
// quelle qu'elle soit (Thierry, 10 decembre 2026) ; inconnue ou francaise :
// rien ne change. Un message n'est JAMAIS bloque pour une traduction : toute
// panne rend le texte francais, deja substitue et verifie.
process.env.SUPABASE_URL = process.env.SUPABASE_URL || 'http://localhost:54321'
process.env.SUPABASE_SERVICE_KEY = process.env.SUPABASE_SERVICE_KEY || 'test-key'
process.env.CLAUDE_API_KEY = process.env.CLAUDE_API_KEY || 'cle-test'
const test = require('node:test')
const assert = require('node:assert')
const fs = require('node:fs')
const path = require('node:path')

const L = require('../lib/messages/langue-voyageur')

// ─── La langue, lue sur la reservation ─────────────────────────────────────

test('langueDuVoyageur : le payload brut d\'abord, puis le snapshot, puis le lang de Beds24', () => {
  // Channex : la revision porte ses attributs.
  assert.equal(L.langueDuVoyageur({ raw: { attributes: { customer: { language: 'es' } } } }), 'es')
  assert.equal(L.langueDuVoyageur({ raw: { customer: { language: 'de-DE' } } }), 'de')
  assert.equal(L.langueDuVoyageur({ raw: { customer: { locale: 'pt_BR' } } }), 'pt')
  // L'ordre : le brut passe devant le snapshot.
  assert.equal(L.langueDuVoyageur({ booking: { language: 'en' }, raw: { customer: { language: 'it' } } }), 'it')
  assert.equal(L.langueDuVoyageur({ booking: { language: 'en' } }), 'en')
  // Beds24 : `lang` sur le brut, ou sur la reservation vue en direct.
  assert.equal(L.langueDuVoyageur({ raw: { lang: 'ro' } }), 'ro')
  assert.equal(L.langueDuVoyageur({ booking: { lang: 'nl' } }), 'nl')
  // Un nom en toutes lettres, un code de trois lettres, du vide : illisible.
  assert.equal(L.langueDuVoyageur({ raw: { customer: { language: 'Spanish' } } }), null)
  assert.equal(L.langueDuVoyageur({ raw: { customer: { language: 'spa' } } }), null)
  assert.equal(L.langueDuVoyageur({}), null)
  assert.equal(L.langueDuVoyageur(), null)
  // Un illisible ne cache pas le suivant.
  assert.equal(L.langueDuVoyageur({ booking: { language: 'es' }, raw: { customer: { language: 'Spanish' } } }), 'es')
})

test('langueAEcrire : le francais et l\'inconnu ne changent rien, toute autre langue s\'ecrit', () => {
  assert.equal(L.langueAEcrire('fr'), null)
  assert.equal(L.langueAEcrire(null), null)
  assert.equal(L.langueAEcrire('es'), 'es')
  // Quelle qu'elle soit (Q1) : pas de repli sur l'anglais, contrairement a la facture.
  assert.equal(L.langueAEcrire('ja'), 'ja')
})

function baseDouble ({ raw = null, erreur = null, jette = false } = {}) {
  const vus = []
  const q = {
    select (c) { vus.push(['select', c]); return q },
    eq (k, v) { vus.push(['eq', k, v]); return q },
    limit (n) {
      vus.push(['limit', n])
      if (jette) return Promise.reject(new Error('coupure reseau'))
      return Promise.resolve(erreur ? { data: null, error: { message: erreur } } : { data: raw === undefined ? [] : [{ raw }], error: null })
    }
  }
  return { db: { from (t) { vus.push(['from', t]); return q } }, vus }
}

test('langueDuMessage : lit le brut de CETTE reservation, du compte, sur une ligne', async () => {
  const { db, vus } = baseDouble({ raw: { attributes: { customer: { language: 'es' } } } })
  assert.equal(await L.langueDuMessage({ userId: 'u1', booking: { id: 42 }, db }), 'es')
  assert.deepEqual(vus, [['from', 'bookings_snapshot'], ['select', 'raw'], ['eq', 'user_id', 'u1'], ['eq', 'booking_id', '42'], ['limit', 1]])
})

test('langueDuMessage : une reservation qui porte deja sa langue ne lit pas la base', async () => {
  const { db, vus } = baseDouble({ raw: { customer: { language: 'it' } } })
  assert.equal(await L.langueDuMessage({ userId: 'u1', booking: { id: 'B', lang: 'de' }, db }), 'de')
  assert.equal(vus.length, 0)
  // Francaise : null, et toujours sans lecture.
  assert.equal(await L.langueDuMessage({ userId: 'u1', booking: { id: 'B', lang: 'fr' }, db }), null)
  assert.equal(vus.length, 0)
})

test('LE TEST QUI COMPTE : une panne de lecture de la langue n\'arrete jamais le message — il part en francais', async () => {
  for (const cas of [{ erreur: 'statement timeout' }, { jette: true }, { raw: undefined }, { raw: null }, { raw: { customer: { language: 'fr' } } }]) {
    const { db } = baseDouble(cas)
    assert.equal(await L.langueDuMessage({ userId: 'u1', booking: { id: 'B' }, db }), null, JSON.stringify(cas))
  }
  // Sans compte ni reservation : rien a lire.
  assert.equal(await L.langueDuMessage({ userId: null, booking: { id: 'B' }, db: baseDouble().db }), null)
  assert.equal(await L.langueDuMessage({ userId: 'u1', booking: null, db: baseDouble().db }), null)
})

// ─── La sortie du modele ───────────────────────────────────────────────────

const rep = (text, stop = 'end_turn') => ({ content: [{ text }], stop_reason: stop })

test('sortieValable : vide, coupee, ou un chiffre / une adresse / un lien perdu — refusee', () => {
  const src = 'Arrivée à 16h. Wifi : 06 12 34 56 78. Plan : https://ex.fr/plan. Écrivez à a@b.fr.'
  assert.deepEqual(L.sortieValable(src, rep('  ')), { ok: false, motif: 'vide' })
  assert.deepEqual(L.sortieValable(src, { content: [] }), { ok: false, motif: 'vide' })
  assert.deepEqual(L.sortieValable(src, null), { ok: false, motif: 'vide' })
  assert.deepEqual(L.sortieValable(src, rep('Llegada a las 16h. Wifi: 06 12 34 56 78. Plano: https://ex.fr/plan. Escriba a a@b.fr.', 'max_tokens')), { ok: false, motif: 'coupee' })
  // L'heure convertie (16h → 4 pm) : un chiffre perdu.
  assert.equal(L.sortieValable(src, rep('Arrival from 4 pm. Wifi: 06 12 34 56 78. Map: https://ex.fr/plan. Write to a@b.fr.')).motif, 'elements_proteges')
  assert.equal(L.sortieValable(src, rep('Llegada a las 16h. Wifi: 06 12 34 56 78. Plano: https://ex.fr/plano. Escriba a a@b.fr.')).motif, 'elements_proteges')
  assert.equal(L.sortieValable(src, rep('Llegada a las 16h. Wifi: 06 12 34 56 78. Plano: https://ex.fr/plan. Escriba a b@a.fr.')).motif, 'elements_proteges')
  assert.deepEqual(L.sortieValable(src, rep('  Llegada a las 16h. Wifi: 06 12 34 56 78. Plano: https://ex.fr/plan. Escriba a a@b.fr.\n')),
    { ok: true, texte: 'Llegada a las 16h. Wifi: 06 12 34 56 78. Plano: https://ex.fr/plan. Escriba a a@b.fr.' })
})

// ─── traduireAvantEnvoi (le message d'arrivee avec code) ───────────────────

function ia (reponse) {
  const appels = []
  const anthropic = { messages: { create: async (args) => { appels.push(args); if (reponse instanceof Error) throw reponse; return reponse } } }
  const contextes = []
  const avecContexteIA = (ctx, fn) => { contextes.push(ctx); return fn() }
  return { deps: { anthropic, avecContexteIA }, appels, contextes }
}

test('traduireAvantEnvoi : sans langue a ecrire, AUCUN appel', async () => {
  const { deps, appels } = ia(rep('jamais'))
  assert.equal(await L.traduireAvantEnvoi('Code : 123456', null, {}, deps), 'Code : 123456')
  assert.equal(appels.length, 0)
})

test('LE TEST QUI COMPTE : le code ressort a l\'identique, ou c\'est le francais qui part', async () => {
  const fr = 'Bonjour Ana, votre code est 123456. Bon séjour !'
  // Juste : la traduction part.
  let x = ia(rep('Hola Ana, su código es 123456. ¡Buena estancia!'))
  assert.equal(await L.traduireAvantEnvoi(fr, 'es', { userId: 'u1', propertyId: 'p1', bookingId: 'B1', fonction: 'code_arrivee_traduction' }, x.deps),
    'Hola Ana, su código es 123456. ¡Buena estancia!')
  assert.deepEqual(x.contextes, [{ fonction: 'code_arrivee_traduction', userId: 'u1', propertyId: 'p1', bookingId: 'B1' }])
  assert.match(x.appels[0].messages[0].content, /espagnol \(code es\)/)
  assert.match(x.appels[0].messages[0].content, /Garde STRICTEMENT à l'identique les chiffres/)
  // Code altere, reponse coupee, vide, panne : le francais.
  for (const r of [rep('Hola Ana, su código es 123465.'), rep('Hola Ana, su código es 123456.', 'max_tokens'), rep(''), new Error('credit epuise')]) {
    x = ia(r)
    assert.equal(await L.traduireAvantEnvoi(fr, 'es', {}, x.deps), fr, String(r && (r.message || r.stop_reason)))
  }
})

// ─── generateAutoMessage : le meme appel ameliore ET traduit ───────────────

function charger (reponse) {
  const appels = []
  const stub = (m, exports) => { const c = require.resolve(m); require.cache[c] = { id: c, filename: c, loaded: true, exports } }
  stub('../lib/cron-shared', {
    supabase: { from: () => ({}) },
    anthropic: { messages: { create: async (args) => { appels.push(args); if (reponse instanceof Error) throw reponse; return reponse } } },
    getPropertyMode: async () => 'auto', lireReglagesDuBien: async () => ({ mode: 'auto', delais: null }), isAutomationPaused: async () => false,
    formatDate: d => String(d || '')
  })
  stub('../lib/founder-notify', { reportIncident: async () => {} })
  delete require.cache[require.resolve('../lib/cron-messages')]
  return { mod: require('../lib/cron-messages'), appels }
}
const bien = { id: 'p1', name: 'La bulle' }
const resa = { id: 'B1', firstName: 'Ana', arrival: '2026-12-20', departure: '2026-12-22' }
const MODELE = { event_type: 'arrival', template_text: 'Bonjour {prenom}, arrivée dès 16h, appelez le 06 12 34 56 78.' }
const SUBSTITUE = 'Bonjour Ana, arrivée dès 16h, appelez le 06 12 34 56 78.'

test('LE TEST QUI COMPTE : un voyageur espagnol recoit son message EN ESPAGNOL, en un seul appel', async () => {
  const { mod, appels } = charger(rep('¡Hola Ana! Puede llegar desde las 16h; llame al 06 12 34 56 78.'))
  const m = await mod.generateAutoMessage(MODELE, resa, bien, 'Ana', {}, 'u1', 'es')
  assert.equal(m, '¡Hola Ana! Puede llegar desde las 16h; llame al 06 12 34 56 78.')
  assert.equal(appels.length, 1, 'aucun appel de plus que l\'amelioration d\'avant')
  assert.match(appels[0].messages[0].content, /écris-le en espagnol \(code es\)/)
  assert.match(appels[0].messages[0].content, /Garde STRICTEMENT à l'identique/)
  assert.equal(appels[0].max_tokens, 1000)
})

test('sans langue a ecrire, la consigne et la marge d\'avant (francais) ne bougent pas', async () => {
  const { mod, appels } = charger(rep('Bonjour Ana ! Arrivée dès 16h, appelez le 06 12 34 56 78.'))
  await mod.generateAutoMessage(MODELE, resa, bien, 'Ana', {}, 'u1', null)
  assert.equal(appels[0].max_tokens, 500)
  assert.ok(appels[0].messages[0].content.startsWith('Tu es un assistant de conciergerie LCD. Améliore légèrement ce message sans changer son contenu ni ajouter d\'informations. Rends-le naturel et chaleureux.'))
  assert.ok(!/écris-le en/.test(appels[0].messages[0].content))
})

test('LE TEST QUI COMPTE : une traduction qui perd un chiffre, coupee, vide ou en panne — le FRANCAIS substitue part', async () => {
  for (const r of [
    rep('Hola Ana, llegada desde las 4 pm, llame al 06 12 34 56 78.'),
    rep('¡Hola Ana! Puede llegar desde las 16h; llame al 06 12 34 56 78.', 'max_tokens'),
    rep(''),
    Object.assign(new Error('400 Your credit balance is too low'), { status: 400 })
  ]) {
    const { mod } = charger(r)
    assert.equal(await mod.generateAutoMessage(MODELE, resa, bien, 'Ana', {}, 'u1', 'es'), SUBSTITUE, String(r.message || r.stop_reason || 'vide'))
  }
})

test('la garde vaut aussi pour le FRANCAIS ameliore : un telephone modifie par l\'IA ne part pas (spec §5.1)', async () => {
  const { mod } = charger(rep('Bonjour Ana ! Arrivée dès 16h, appelez le 06 12 34 56 87.'))
  assert.equal(await mod.generateAutoMessage(MODELE, resa, bien, 'Ana', {}, 'u1'), SUBSTITUE)
})

test('une traduction qui efface le marqueur du code renvoie au francais (garde existante, toujours en place)', async () => {
  const { mod } = charger(rep('Hola Ana, su código: [CÓDIGO]. Llegada desde las 16h, 06 12 34 56 78.'))
  const m = await mod.generateAutoMessage({ event_type: 'arrival', template_text: 'Bonjour {prenom}, code : {code_acces}. Arrivée dès 16h, 06 12 34 56 78.' },
    resa, bien, 'Ana', {}, 'u1', 'es')
  assert.ok(m.startsWith('Bonjour Ana, code : '), m)
})

// ─── Les trois chemins d'envoi passent la langue ───────────────────────────

const src = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8')

test('les deux moteurs de messages programmes lisent la langue AVANT de generer, et la passent', () => {
  const m = src('lib/cron-messages.js')
  // checkAndSendTemplate
  assert.match(m, /const langue {4}= await langueDuMessage\(\{ userId, booking \}\)\n {2}const message {3}= await generateAutoMessage\(template, booking, property, guestName, k, userId, langue\)/)
  // triggerTemplates : une lecture pour l'evenement, au premier message prepare.
  assert.match(m, /if \(langueT === undefined\) langueT = await langueDuMessage\(\{ userId, booking \}\)\n {4}const message = await generateAutoMessage\(template, booking, property, guestName, k, userId, langueT\)/)
})

test('le message d\'arrivee est traduit APRES la garde du code non resolu et AVANT la fourche Auto / Test', () => {
  const a = src('lib/cron-arrival-code.js')
  const garde = a.indexOf('if (hasUnresolvedCode(message)) {')
  const langue = a.indexOf('const langueCode = await langueDuMessage({ userId, booking: todayArrival })')
  const mode = a.indexOf('const propMode = await getPropertyMode(userId, String(property.id))', garde)
  assert.ok(garde > 0 && langue > garde && mode > langue, `${garde} < ${langue} < ${mode}`)
  // Une balise reintroduite ou un marqueur de code : le francais reste.
  assert.match(a, /if \(!VARIABLE\.test\(traduit\) && !hasUnresolvedCode\(traduit\)\) message = traduit/)
})
