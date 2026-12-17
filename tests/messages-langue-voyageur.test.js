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
const IA = require('../lib/ia/modele')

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

const rep = (text, stop = 'end_turn') => ({ content: [{ type: 'text', text }], stop_reason: stop })

// ⚠ HAIKU 5.5 RAISONNE : sa reponse peut commencer par un bloc `thinking`,
// vide. Lu par position (`content[0].text`), chaque traduction serait « vide »
// et TOUS les messages partiraient en francais, sans autre signe qu'un log.
test('LE TEST QUI COMPTE : sortieValable lit le texte APRES le bloc de raisonnement', () => {
  const src = 'Arrivée à 16h. Wifi : 06 12 34 56 78.'
  const r = { content: [{ type: 'thinking', thinking: '', signature: 's' }, { type: 'text', text: 'Llegada a las 16h. Wifi: 06 12 34 56 78.' }], stop_reason: 'end_turn' }
  assert.deepEqual(L.sortieValable(src, r), { ok: true, texte: 'Llegada a las 16h. Wifi: 06 12 34 56 78.' })
})

// ⚠ Review du lot Haiku 5.5, constat 1 : un REFUS du modele arrive apres un
// debut de texte. Sans chiffre ni lien dans la source, aucune garde ne le
// voyait, et le message coupe partait au voyageur.
test('LE TEST QUI COMPTE : sortieValable refuse un texte arrete par un refus du modele (ou toute fin anormale)', () => {
  const src = 'Bonjour Ana, merci pour votre réservation, nous avons hâte de vous accueillir !'
  assert.deepEqual(L.sortieValable(src, rep('Hola Ana, gracias por tu', 'refusal')), { ok: false, motif: 'refus' })
  assert.deepEqual(L.sortieValable(src, rep('Hola Ana, gracias por tu', 'pause_turn')), { ok: false, motif: 'refus' })
  // Les fins normales passent, et un double sans `stop_reason` aussi.
  assert.equal(L.sortieValable(src, rep('¡Hola Ana! Gracias por tu reserva, ¡tenemos ganas de recibirte!')).ok, true)
  assert.equal(L.sortieValable(src, rep('¡Hola Ana! Gracias por tu reserva.', 'stop_sequence')).ok, true)
  assert.equal(L.sortieValable(src, { content: [{ type: 'text', text: '¡Hola Ana! Gracias por tu reserva.' }] }).ok, true)
})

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
  // La marge d'avant (une traduction est plus longue : 1000 contre 500), plus
  // celle du raisonnement de Haiku 5.5 ; effort bas, la limite est de 8 s.
  assert.equal(appels[0].max_tokens, IA.maxTokens(IA.MODELE, 1000))
  assert.equal(appels[0].model, IA.MODELE)
  assert.deepEqual(appels[0].output_config, { effort: 'low' })
})

test('sans langue a ecrire, la consigne et la marge d\'avant (francais) ne bougent pas', async () => {
  const { mod, appels } = charger(rep('Bonjour Ana ! Arrivée dès 16h, appelez le 06 12 34 56 78.'))
  await mod.generateAutoMessage(MODELE, resa, bien, 'Ana', {}, 'u1', null)
  assert.equal(appels[0].max_tokens, IA.maxTokens(IA.MODELE, 500))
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
// (Les deux moteurs sont traverses pour de vrai dans
// tests/messages-langue-voyageur-moteurs.test.js ; ici, l'ORDRE dans le source.)

const src = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8')

test('les deux moteurs passent une LECTURE de la langue, que la generation n\'appelle qu\'apres ses gardes', () => {
  const m = src('lib/cron-messages.js')
  assert.match(m, /const langue {4}= \(\) => langueDuMessage\(\{ userId, booking \}\)\n {2}const message {3}= await generateAutoMessage\(template, booking, property, guestName, k, userId, langue\)/)
  assert.match(m, /const langueT = \(\) => \(langueLue = langueLue \|\| langueDuMessage\(\{ userId, booking \}\)\)/)
  assert.match(m, /const message = await generateAutoMessage\(template, booking, property, guestName, k, userId, langueT\)/)
  // Dans la generation : la lecture vient APRES les deux gardes qui rendent null.
  const gen = m.slice(m.indexOf('async function generateAutoMessage'))
  const manque = gen.indexOf('if (manquants.length) {')
  const inconnues = gen.indexOf('if (inconnues.length) {')
  const lecture = gen.indexOf("lg = typeof langue === 'function' ? await langue() : langue")
  assert.ok(manque > 0 && inconnues > manque && lecture > inconnues, `${manque} < ${inconnues} < ${lecture}`)
})

test('le message d\'arrivee est traduit APRES la garde du code non resolu et AVANT la fourche Auto / Test', () => {
  const a = src('lib/cron-arrival-code.js')
  const garde = a.indexOf('if (hasUnresolvedCode(message)) {')
  const langue = a.indexOf('const langueCode = VARIABLE.test(message) ? null : await langueDuMessage({ userId, booking: todayArrival })')
  const mode = a.indexOf('const propMode = await getPropertyMode(userId, String(property.id))', garde)
  assert.ok(garde > 0 && langue > garde && mode > langue, `${garde} < ${langue} < ${mode}`)
  assert.match(a, /fonction: 'code_arrivee_traduction', fixes: bati\.fixes \|\| \[\] \}\)/)
  // Une balise reintroduite ou un marqueur de code : le francais reste.
  assert.match(a, /if \(!VARIABLE\.test\(traduit\) && !hasUnresolvedCode\(traduit\)\) message = traduit/)
})

// ─── Review 1 : les valeurs qui partent mot pour mot ───────────────────────

const { remplacerBalises } = require('../lib/balises')

test('LE TEST QUI COMPTE (review 1, constat 2) : la substitution rend les valeurs a garder MOT POUR MOT', () => {
  const r = remplacerBalises('Bienvenue à {logement}, {adresse}. Wifi {wifi_nom} / {wifi_mdp}. Tel {telephone_hote}. Code {code_acces}. Arrivée {arrivee} à {checkin}.', {
    reservation: { prenom: 'Ana', logement: 'Cœur de vie 23', arrivee: '2026-12-20' },
    connaissance: { wifi_nom: 'Box-23', wifi_mdp: 'soleil-couchant65', telephone_hote: '06 12 34 56 78' },
    replis: { adresse: '23 rue de l\'Horloge, 65200 Bagnères', checkin: '16:00' },
    codeAcces: '123456'
  })
  const parCle = Object.fromEntries(r.fixes.map(f => [f.cle, f.valeur]))
  assert.deepEqual(parCle, { logement: 'Cœur de vie 23', adresse: '23 rue de l\'Horloge, 65200 Bagnères', telephone_hote: '06 12 34 56 78',
    wifi_nom: 'Box-23', wifi_mdp: 'soleil-couchant65', code_acces: '123456' })
  assert.equal(r.fixes.length, 6, 'le texte n\'utilise pas {prenom} : il n\'est pas exige')
  // Ce que le modele n'utilise pas n'est pas exige ; les dates et heures se
  // traduisent. Le prenom, lui, est exige tel que la reservation le porte
  // (recette du 14 decembre 2026 : « Maria » est ressorti « María »).
  assert.deepEqual(remplacerBalises('Bonjour {prenom}, arrivée {arrivee} à {checkin}.', {
    reservation: { prenom: 'Ana', logement: 'La bulle', arrivee: '2026-12-20' }, connaissance: { wifi_mdp: 'x' }, replis: { checkin: '16:00' }
  }).fixes, [{ cle: 'prenom', valeur: 'Ana' }])
  // Sans prenom, la formule neutre : rien a exiger.
  assert.deepEqual(remplacerBalises('Bonjour {prenom},', { reservation: {} }).fixes, [])
  // Un marqueur (valeur absente) n'est pas une valeur : le message ne partira pas, de toute facon.
  assert.deepEqual(remplacerBalises('Wifi {wifi_mdp}', { connaissance: {} }).fixes, [])
})

test('sortieValable : un chiffre EN PLUS est refuse (« 123456 o 654321 »), et une valeur fixe traduite aussi', () => {
  const fr = 'Votre code est 123456. Wifi : soleil-couchant65.'
  assert.equal(L.sortieValable(fr, rep('Su código es 123456 o 654321. Wifi: soleil-couchant65.')).motif, 'elements_proteges')
  const WIFI = { cle: 'wifi_mdp', valeur: 'soleil-couchant65' }
  assert.equal(L.sortieValable(fr, rep('Su código es 123456. Wifi: sol-poniente65.'), { fixes: [WIFI] }).motif, 'valeur_fixe')
  assert.deepEqual(L.sortieValable(fr, rep('Su código es 123456. Wifi: soleil-couchant65.'), { fixes: [{ cle: 'code_acces', valeur: '123456' }, WIFI] }),
    { ok: true, texte: 'Su código es 123456. Wifi: soleil-couchant65.' })
})

test('traduireAvantEnvoi : limite de duree sans relance, et les valeurs fixes nommees dans la consigne', async () => {
  let opts = null
  const deps = { avecContexteIA: (c, fn) => fn(),
    anthropic: { messages: { create: async (a, o) => { opts = o; deps.consigne = a.messages[0].content; return rep('Wifi: soleil-couchant65.') } } } }
  assert.equal(await L.traduireAvantEnvoi('Wifi : soleil-couchant65.', 'es', { fixes: [{ cle: 'wifi_mdp', valeur: 'soleil-couchant65' }] }, deps), 'Wifi: soleil-couchant65.')
  assert.deepEqual(opts, { timeout: 8000, maxRetries: 0 })
  assert.match(deps.consigne, /caractère pour caractère : « soleil-couchant65 »/)
})

// ─── Review 2 ──────────────────────────────────────────────────────────────

test('review 2, constat 2 : l\'adresse et le nom du logement tolerent la typographie ; le wifi et le code, non', () => {
  const fr = 'Adresse : 23 rue de l\'Horloge. Wifi : l\'été-65. Code 1234.'
  const fixes = [{ cle: 'adresse', valeur: '23 rue de l\'Horloge' }, { cle: 'wifi_mdp', valeur: 'l\'été-65' }, { cle: 'code_acces', valeur: '1234' }]
  // Apostrophe courbe et espace insecable dans l'adresse : accepte.
  assert.equal(L.sortieValable(fr, rep('Dirección: 23\u00a0rue de l’Horloge. Wifi: l\'été-65. Código 1234.'), { fixes }).ok, true)
  // La meme apostrophe courbe dans le mot de passe : refuse.
  assert.equal(L.sortieValable(fr, rep('Dirección: 23 rue de l\'Horloge. Wifi: l’été-65. Código 1234.'), { fixes }).motif, 'valeur_fixe')
  // Un tiret long dans le nom du logement : accepte.
  assert.equal(L.sortieValable('Bienvenue à Cœur de vie - 23.', rep('Bienvenida a Cœur de vie – 23.'), { fixes: [{ cle: 'logement', valeur: 'Cœur de vie - 23' }] }).ok, true)
})

test('LIMITE ASSUMEE (review 2, constat 1) : une date traduite en japonais ajoute un nombre — le message part en francais', () => {
  // « lundi 2 novembre à 16:00 » → « 11月2日（月）16:00 » : le mois devient un
  // nombre. Aucun voyageur japonais ou chinois dans les mesures du §3 ; si la
  // garde doit l'accepter un jour, ce test le dira.
  const v = L.sortieValable('Arrivée lundi 2 novembre à 16:00.', rep('11月2日（月）16:00に到着。'))
  assert.equal(v.motif, 'elements_proteges')
})

test('LE TEST QUI COMPTE (recette du 14 decembre 2026) : un prenom « corrige » par le modele renvoie au FRANCAIS', async () => {
  const { mod } = charger(rep('¡Hola María! Puede llegar desde las 16h; llame al 06 12 34 56 78.'))
  const m = await mod.generateAutoMessage(MODELE, { ...resa, firstName: 'Maria' }, bien, 'Maria', {}, 'u1', 'es')
  assert.equal(m, 'Bonjour Maria, arrivée dès 16h, appelez le 06 12 34 56 78.')
})
