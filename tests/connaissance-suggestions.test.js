// tests/connaissance-suggestions.test.js — « Suggérer depuis mes conversations »
// (lot 3 du passage des pages en V5, docs/specs/spec-pages-v5-analyse.md).
//
// ⚠ CE QUE CES TESTS GARDENT, PAR ORDRE DE COÛT D'UNE ERREUR :
//  1. TITULAIRE SEUL, ET LE REFUS VIENT AVANT TOUTE LECTURE : la Base est non
//     délégable, et les conversations montrent les échanges avec les voyageurs.
//  2. RIEN N'EST ÉCRIT : l'ajout passe par le writer unique de la base.
//  3. LE NOM DU VOYAGEUR NE PART PAS AU MODÈLE, ni une info du logement, ni une
//     réponse « Hors IA », ni la base ou les messages d'un autre logement.
//  4. Ce qui revient du modèle est vérifié : un code, une info du logement ou un
//     nom ne sont pas écartés mais SIGNALÉS (décision de Thierry du 14 décembre
//     2026) ; une modification ne vise qu'une réponse MONTRÉE.
//  5. Le plafond : 3 analyses par logement sur 24 h ; aucun appel sans message.

process.env.SUPABASE_URL = process.env.SUPABASE_URL || 'http://localhost:54321'
process.env.SUPABASE_SERVICE_KEY = process.env.SUPABASE_SERVICE_KEY || 'test-key'

const test = require('node:test')
const assert = require('node:assert/strict')
const path = require('node:path')
const fs = require('node:fs')
const Module = require('node:module')

const TITULAIRE = '85e3a0ef-75bd-4c11-a3b7-e2811067dc36'
const MEMBRE = '11111111-2222-4333-8444-555555555555'
const REF = '209413'
const BIEN = { id: 'aa11bb22-cc33-4dd4-8ee5-ff6677889900', user_id: TITULAIRE, name: 'La bulle', address: '12 rue des Thermes', provider_property_id: REF, archive_le: null }
const BASE = [
  { id: 1, user_id: TITULAIRE, property_id: REF, type: 'faq', key: 'Animaux', value: 'Les animaux ne sont pas acceptés.', lisible_par_ia: true },
  { id: 2, user_id: TITULAIRE, property_id: REF, type: 'faq', key: 'Code wifi', value: 'REPONSE-HORS-IA', lisible_par_ia: false },
  { id: 3, user_id: TITULAIRE, property_id: REF, type: 'fixed', key: 'wifi_mdp', value: 'Bulle2026!' },
  { id: 5, user_id: TITULAIRE, property_id: REF, type: 'fixed', key: 'boite_cles', value: 'Boîte grise derrière le portail' },
  { id: 4, user_id: TITULAIRE, property_id: 'AUTRE', type: 'faq', key: 'Piscine', value: 'AUTRE-BIEN' }
]
const il_y_a = (jours) => new Date(Date.now() - jours * 86400000).toISOString()
// `sent_at` est la date de l'échange ; `created_at` celle de l'insertion — qui
// vaut le jour de l'import pour un historique importé (m7).
const msg = (id, jours, champs) => ({ id, user_id: TITULAIRE, property_id: REF, kind: 'message', sent_at: il_y_a(jours), created_at: il_y_a(jours), ...champs })
const MESSAGES = [
  msg('m1', 10, { sender: 'guest', booking_id: 'B1', body: 'Bonjour, je suis Anna Lefèvre. Peut-on venir avec un chien ?' }),
  msg('m2', 9, { sender: 'host', booking_id: 'B1', body: 'Bonjour Anna, oui les chiens sont acceptés. Le wifi : Bulle2026!' }),
  msg('m3', 8, { kind: 'auto', sender: 'auto', booking_id: 'B1', body: 'MESSAGE-PROGRAMME' }),
  msg('m4', 5, { property_id: 'AUTRE', sender: 'guest', booking_id: 'B9', body: 'MESSAGE-AUTRE-BIEN' }),
  msg('m5', 3, { sender: 'guest', booking_id: 'B2', body: 'Où se garer ?' }),
  msg('m6', 2, { sender: 'host', booking_id: 'B2', body: 'Le parking est gratuit devant l’immeuble, au 12 rue des Thermes. Boîte grise derrière le portail.' }),
  // Importé hier, échangé il y a plus de deux ans : hors des 12 mois.
  { ...msg('m7', 800, { sender: 'guest', booking_id: 'B1', body: 'MESSAGE-ANCIEN-IMPORTE' }), created_at: il_y_a(1) },
  // Une demande d'avant réservation : son voyageur n'a pas de nom connu.
  msg('m8', 4, { sender: 'guest', booking_id: null, body: 'Bonjour, Julien Moreau ici, DEMANDE-SANS-RESA' }),
  // Un séjour absent du cœur : pas de nom à retirer.
  msg('m9', 4, { sender: 'guest', booking_id: 'B3', body: 'Claire Petit, SEJOUR-SANS-NOM' })
]
const SNAPS = [
  { user_id: TITULAIRE, property_id: REF, booking_id: 'B1', prenom: 'Anna', nom: 'Lefèvre' },
  { user_id: TITULAIRE, property_id: REF, booking_id: 'B2', prenom: 'Paul', nom: 'Martin' }
]
const MODULES = ['../api/connaissance-suggestions', '../lib/require-permission', '../lib/cron-shared', '../lib/cron-classify', '../lib/connaissance-suggestions']

function doubler (chemin, exports) {
  const abs = require.resolve(chemin)
  const m = new Module(abs); m.exports = exports; m.loaded = true
  require.cache[abs] = m
}

const IA_DEFAUT = async () => ({ content: [{ type: 'text', text: JSON.stringify({
  sujets: [{ libelle: 'Animaux', nombre: 4 }, { libelle: 'Stationnement', nombre: 3 }],
  suggestions: [
    { action: 'modifier', ref: 1, texte: 'Les chiens sont acceptés ; les autres animaux, non.', frequence: 4 },
    { action: 'creer', sujet: 'Parking', texte: 'Le parking est gratuit devant l’immeuble.', frequence: 3 }
  ]
}) }] })

function preparer ({ appelant = TITULAIRE, messages = MESSAGES, base = BASE, appels = 0, bien = BIEN, ia = IA_DEFAUT, snapsEnPanne = false } = {}) {
  const etat = { lectures: [], ecritures: [], prompts: [], contextes: [], demandes: [], options: [] }
  const client = {
    from (nom) {
      const q = { table: nom, eq: {}, in: {}, gt: {}, gte: {}, not: {}, ordre: null, limite: null, plage: null, colonnes: null }
      const ecrire = (op) => () => { etat.ecritures.push({ table: nom, op }); return chain }
      const executer = () => {
        etat.lectures.push(q)
        if (nom === 'bookings_snapshot' && snapsEnPanne) return { data: null, error: { message: 'panne' } }
        let rows = nom === 'properties' ? (bien ? [bien] : [])
          : nom === 'knowledge' ? base
          : nom === 'messages' ? messages
          : nom === 'bookings_snapshot' ? SNAPS
          : nom === 'ia_appels' ? Array.from({ length: appels }, (_, i) => ({ id: 'a' + i, fonction: 'kb_suggestions', user_id: TITULAIRE, property_id: REF, created_at: il_y_a(0.1) }))
          : []
        rows = rows.filter(r => Object.entries(q.eq).every(([k, v]) => v === null ? r[k] == null : String(r[k]) === String(v)))
        rows = rows.filter(r => Object.entries(q.in).every(([k, v]) => v.map(String).includes(String(r[k]))))
        rows = rows.filter(r => Object.entries(q.gt).every(([k, v]) => r[k] > v))
        rows = rows.filter(r => Object.entries(q.gte).every(([k, v]) => r[k] >= v))
        rows = rows.filter(r => Object.entries(q.not).every(([k, [op, v]]) => op === 'is' && v === null ? r[k] != null : true))
        if (nom === 'messages' && q.ordre) rows = rows.slice().sort((a, b) => String(b[q.ordre]).localeCompare(String(a[q.ordre])))
        if (nom === 'knowledge') rows = rows.slice().sort((a, b) => a.id - b.id)
        if (q.plage) rows = rows.slice(q.plage[0], q.plage[1] + 1)
        if (q.limite != null) rows = rows.slice(0, q.limite)
        return { data: rows, error: null }
      }
      const chain = {
        select (c) { q.colonnes = c; return chain },
        eq (k, v) { q.eq[k] = v; return chain },
        is (k, v) { q.eq[k] = v; return chain },
        in (k, v) { q.in[k] = v; return chain },
        gt (k, v) { q.gt[k] = v; return chain },
        gte (k, v) { q.gte[k] = v; return chain },
        not (k, op, v) { q.not[k] = [op, v]; return chain },
        order (k) { if (!q.ordre) q.ordre = k; return chain },
        limit (n) { q.limite = n; return chain },
        range (a, b) { q.plage = [a, b]; return chain },
        insert: ecrire('insert'), update: ecrire('update'), upsert: ecrire('upsert'), delete: ecrire('delete'),
        then (ok, ko) { return Promise.resolve(executer()).then(ok, ko) }
      }
      return chain
    }
  }
  doubler(path.join(__dirname, '..', 'node_modules/@supabase/supabase-js'), { createClient: () => client })
  for (const mod of MODULES) { try { delete require.cache[require.resolve(mod)] } catch {} }
  // La garde d'écran : l'en-tête privé AVANT tout refus, comme la vraie.
  doubler('../lib/require-permission', {
    contexteDEcran: async (req, res) => {
      res.setHeader('Cache-Control', 'private, no-store')
      return { ok: true, userId: appelant, accountUserId: TITULAIRE, contexte: { userId: appelant, accountUserId: TITULAIRE } }
    }
  })
  const { contexteIA } = require('../lib/ia/journal')
  doubler('../lib/cron-shared', {
    anthropic: { messages: { create: async (demande, options) => {
      etat.prompts.push(demande.messages[0].content)
      etat.options.push(options)
      etat.demandes.push(demande)
      etat.contextes.push({ ...contexteIA() })
      return ia(demande)
    } } }
  })
  doubler('../lib/cron-classify', {
    modeleConfigure: () => 'claude-haiku',
    requeteClassification: (prompt, modele, sortie = 1000) => ({ model: modele, max_tokens: sortie, messages: [{ role: 'user', content: prompt }] })
  })
  return etat
}

function reponse () {
  const r = { code: null, body: null, entetes: {} }
  r.status = c => { r.code = c; return r }
  r.json = b => { r.body = b; return r }
  r.setHeader = (k, v) => { r.entetes[k.toLowerCase()] = v }
  return r
}
async function appeler (corps = { bien: REF }, methode = 'POST') {
  const res = reponse()
  await require('../api/connaissance-suggestions')({ method: methode, body: corps, query: {}, headers: {} }, res)
  return res
}
const lu = (etat, table) => etat.lectures.filter(q => q.table === table)

test('LE TEST QUI COMPTE : le titulaire reçoit sujets et suggestions vérifiés, et RIEN n est écrit', async () => {
  const etat = preparer()
  const res = await appeler()
  assert.equal(res.code, 200)
  assert.deepEqual(res.body, {
    ok: true,
    lus: { messages: 4, conversations: 2, mois: 12 },
    sujets: [{ libelle: 'Animaux', nombre: 4 }, { libelle: 'Stationnement', nombre: 3 }],
    suggestions: [
      { action: 'modifier', id: 1, sujet: 'Animaux', avant: 'Les animaux ne sont pas acceptés.', texte: 'Les chiens sont acceptés ; les autres animaux, non.', frequence: 4, alertes: [] },
      { action: 'creer', sujet: 'Parking', texte: 'Le parking est gratuit devant l’immeuble.', frequence: 3, alertes: [] }
    ]
  })
  assert.deepEqual(etat.ecritures, [], 'aucune écriture : seul le geste de l hôte écrit, au writer de la base')
  assert.equal(res.entetes['cache-control'], 'private, no-store')
  assert.match(res.entetes['server-timing'], /requêtes/)
  assert.equal(etat.contextes[0].fonction, 'kb_suggestions')
  assert.equal(etat.contextes[0].propertyId, REF)
  assert.ok(etat.demandes[0].max_tokens >= 3000, 'la réponse du modèle porte huit textes : 1000 jetons la couperaient')
  // ⚠ L'appel s'arrête avant la fonction (60 s), sans nouvelle tentative.
  assert.deepEqual(etat.options[0], { timeout: 45000, maxRetries: 0 })
})

test('seuls des messages de demandes ou de séjours sans nom : 200 à zéro, et AUCUN appel au modèle', async () => {
  const etat = preparer({ messages: MESSAGES.filter(m => ['m8', 'm9'].includes(m.id)) })
  const res = await appeler()
  assert.equal(res.code, 200)
  assert.deepEqual(res.body.lus, { messages: 0, conversations: 0, mois: 12 })
  assert.equal(etat.prompts.length, 0)
})

test('LE TEST QUI COMPTE : un MEMBRE délégué est refusé en 403 AVANT toute lecture, sans appel au modèle', async () => {
  const etat = preparer({ appelant: MEMBRE })
  const res = await appeler()
  assert.equal(res.code, 403)
  assert.equal(etat.lectures.length, 0, 'une lecture a précédé le refus')
  assert.equal(etat.prompts.length, 0)
  assert.equal(res.entetes['cache-control'], 'private, no-store')
})

test('LE TEST QUI COMPTE : le modèle ne reçoit ni le nom du voyageur, ni une info du logement, ni une réponse Hors IA, ni un autre logement, ni un message programmé', async () => {
  const etat = preparer()
  await appeler()
  const p = etat.prompts[0]
  for (const absent of ['Anna', 'Lefèvre', 'Bulle2026!', 'REPONSE-HORS-IA', 'AUTRE-BIEN', 'MESSAGE-AUTRE-BIEN', 'MESSAGE-PROGRAMME', '12 rue des Thermes', 'Boîte grise',
    'MESSAGE-ANCIEN-IMPORTE', 'Julien', 'Moreau', 'DEMANDE-SANS-RESA', 'Claire', 'SEJOUR-SANS-NOM']) {
    assert.ok(!p.includes(absent), `« ${absent} » est parti au modèle`)
  }
  // Les infos du logement sont remplacées dans les conversations, pas retirées.
  assert.match(p, /Le wifi : \{wifi_mdp\}/, 'le mot de passe wifi n est pas remplacé par sa balise')
  assert.match(p, /au \{adresse\}/, 'l adresse n est pas remplacée par sa balise')
  assert.match(p, /\[info du logement\] derrière|\[info du logement\]\./, 'une info sans balise n est pas masquée')
  assert.match(p, /\[voyageur\]/, 'le nom n a pas été remplacé')
  assert.match(p, /Peut-on venir avec un chien/)
  assert.match(p, /Le parking est gratuit/)
  assert.match(p, /\[1\] Sujet : Animaux/)
  assert.match(p, /\{wifi_mdp\}/, 'les balises ne sont pas données au modèle')
  // Les lectures sont cloisonnées au compte et au logement.
  for (const q of lu(etat, 'messages')) {
    assert.equal(q.eq.user_id, TITULAIRE); assert.equal(q.eq.property_id, REF); assert.equal(q.eq.kind, 'message')
    assert.deepEqual(q.in.sender, ['guest', 'host', 'ai'])
    assert.ok(q.gte.sent_at, 'les 12 mois ne se comptent pas sur la date de l échange')
    assert.ok(!q.gte.created_at, 'les 12 mois se comptent sur la date d insertion')
    assert.equal(q.ordre, 'sent_at', 'les plus récents ne sont pas les derniers échangés')
    assert.deepEqual(q.not.booking_id, ['is', null], 'les demandes sans réservation sont lues')
  }
  for (const q of lu(etat, 'knowledge')) { assert.equal(q.eq.user_id, TITULAIRE); assert.equal(q.eq.property_id, REF) }
})

test('un code, une info du logement ou un nom ne sont PAS écartés : ils sont SIGNALÉS', async () => {
  preparer({ ia: async () => ({ content: [{ type: 'text', text: JSON.stringify({ sujets: [], suggestions: [
    { action: 'creer', sujet: 'Wifi', texte: 'Le mot de passe est Bulle2026!', frequence: 2 },
    { action: 'creer', sujet: 'Arrivée', texte: 'La boîte à clés s’ouvre avec 4821.', frequence: 2 },
    { action: 'creer', sujet: 'Accueil', texte: 'Paul vous accueille à l’arrivée.', frequence: 1 },
    { action: 'creer', sujet: 'Ménage', texte: 'Le ménage est compris.', frequence: 1 }
  ] }) }] }) })
  const res = await appeler()
  assert.equal(res.code, 200)
  const parSujet = Object.fromEntries(res.body.suggestions.map(s => [s.sujet, s.alertes]))
  assert.ok(parSujet.Wifi.includes('info_logement'), `info du logement non signalée : ${parSujet.Wifi}`)
  assert.ok(parSujet['Arrivée'].includes('code'), `code non signalé : ${parSujet['Arrivée']}`)
  assert.ok(parSujet.Accueil.includes('prenom'), `nom non signalé : ${parSujet.Accueil}`)
  assert.deepEqual(parSujet['Ménage'], [])
})

test('une modification ne vise qu une réponse MONTRÉE ; une création sous un sujet réservé est écartée ; sur un sujet existant elle devient sa modification', async () => {
  preparer({ ia: async () => ({ content: [{ type: 'text', text: JSON.stringify({ sujets: [], suggestions: [
    { action: 'modifier', ref: 9, texte: 'Inventée', frequence: 1 },
    { action: 'creer', sujet: 'Code wifi', texte: 'Écrase une réponse Hors IA', frequence: 1 },
    { action: 'creer', sujet: 'animaux', texte: 'Les chats aussi.', frequence: 1 },
    { action: 'modifier', ref: 1, texte: 'Les animaux ne sont pas acceptés.', frequence: 1 }
  ] }) }] }) })
  const res = await appeler()
  assert.deepEqual(res.body.suggestions, [
    { action: 'modifier', id: 1, sujet: 'Animaux', avant: 'Les animaux ne sont pas acceptés.', texte: 'Les chats aussi.', frequence: 1, alertes: [] }
  ])
})

test('le plafond : 3 analyses du logement sur 24 h, et le modèle n est pas appelé', async () => {
  const etat = preparer({ appels: 3 })
  const res = await appeler()
  assert.equal(res.code, 429)
  assert.equal(res.body.error, 'plafond')
  assert.equal(etat.prompts.length, 0)
  const j = lu(etat, 'ia_appels')[0]
  assert.deepEqual(j.eq, { fonction: 'kb_suggestions', user_id: TITULAIRE, property_id: REF })
  assert.ok(j.gte.created_at)
  assert.equal(preparer({ appels: 2 }) && (await appeler()).code, 200)
})

test('aucun message sur 12 mois : 200 à zéro, et AUCUN appel au modèle', async () => {
  const etat = preparer({ messages: [] })
  const res = await appeler()
  assert.equal(res.code, 200)
  assert.deepEqual(res.body, { ok: true, lus: { messages: 0, conversations: 0, mois: 12 }, sujets: [], suggestions: [] })
  assert.equal(etat.prompts.length, 0)
})

test('logement hors du compte ou archivé : 403 sans appel ; logement non désigné : 400 ; autre méthode : 405 privé', async () => {
  let etat = preparer({ bien: null })
  assert.equal((await appeler()).code, 403)
  assert.equal(etat.prompts.length, 0)
  etat = preparer()
  await appeler()
  const p = lu(etat, 'properties')[0]
  assert.equal(p.eq.user_id, TITULAIRE); assert.equal(p.eq.provider_property_id, REF)
  assert.ok('archive_le' in p.eq && p.eq.archive_le === null, 'un logement archivé serait analysé')
  preparer()
  assert.equal((await appeler({})).code, 400)
  preparer()
  const r = await appeler({ bien: REF }, 'GET')
  assert.equal(r.code, 405)
  assert.equal(r.entetes['cache-control'], 'private, no-store')
})

test('les noms illisibles ARRÊTENT l analyse : un nom ne part pas au modèle par défaut de lecture', async () => {
  const etat = preparer({ snapsEnPanne: true })
  const res = await appeler()
  assert.equal(res.code, 500)
  assert.equal(etat.prompts.length, 0)
})

test('réponse illisible du modèle : 502 parlant', async () => {
  preparer({ ia: async () => ({ content: [{ type: 'text', text: 'pas de JSON' }] }) })
  const res = await appeler()
  assert.equal(res.code, 502)
  assert.equal(res.body.error, 'ia_indisponible')
})

test('les lectures sont bornées : messages par tranches de 200 jusqu à 600, base par curseur', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'api/connaissance-suggestions.js'), 'utf8')
  assert.match(src, /\.range\(debut, debut \+ PAGE - 1\)/)
  assert.match(src, /acc\.length < S\.MAX_MESSAGES/)
  assert.match(src, /\.gt\('id', apres\)/)
  assert.match(src, /contexteDEcran\(req, res\)/, 'la garde d écran (en-tête privé avant tout refus) n est plus là')
})

// ─── Le module pur ──────────────────────────────────────────────────────────
test('conversationsPourLeModele : chronologique dans chaque conversation, anonymisé, borné', () => {
  const S = require('../lib/connaissance-suggestions')
  const msgs = MESSAGES.filter(m => m.property_id === REF && m.kind === 'message' && m.sent_at > il_y_a(365)).sort((a, b) => b.sent_at.localeCompare(a.sent_at))
  const noms = new Map([['B1', ['Anna', 'Lefèvre']], ['B2', ['Paul', 'Martin']]])
  const { texte, lus } = S.conversationsPourLeModele(msgs, noms)
  assert.deepEqual(lus, { messages: 4, conversations: 2 })
  assert.ok(texte.indexOf('Où se garer') < texte.indexOf('Le parking est gratuit'), 'l ordre de la conversation est inversé')
  assert.ok(!/Anna|Lefèvre/.test(texte))
  // La borne en caractères : un message trop long est coupé, la somme tient.
  const longs = Array.from({ length: 200 }, (_, i) => ({ booking_id: 'B' + i, sender: 'guest', body: 'x'.repeat(2000) }))
  const r = S.conversationsPourLeModele(longs, new Map(longs.map(m => [m.booking_id, ['Xavier']])))
  assert.ok(r.texte.length <= S.MAX_CARACTERES + 200 * 40, `texte de ${r.texte.length} caractères`)
  assert.ok(r.lus.messages < 200)
})

// ─── Le câblage ─────────────────────────────────────────────────────────────
test('l ancienne page redirige vers la Base, et ne contient plus aucun code', () => {
  const vercel = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'vercel.json'), 'utf8'))
  const r = (vercel.redirects || []).find(x => x.source === '/apps/agent-ai/analyze')
  assert.ok(r, 'redirection /apps/agent-ai/analyze')
  assert.equal(r.destination, '/connaissance')
  assert.ok((vercel.functions || {})['api/connaissance-suggestions.js'], 'la fonction n a pas sa durée')
  const ancienne = fs.readFileSync(path.join(__dirname, '..', 'apps/agent-ai/analyze.html'), 'utf8')
  assert.match(ancienne, /location\.replace\('\/connaissance'\)/)
  const code = ancienne.replace(/<!--[\s\S]*?-->/g, '')
  assert.ok(!/from\('knowledge'\)|\/api\/beds24|\/api\/grok|supabase/.test(code), 'l ancienne page garde du code')
})

test('la page /connaissance fournit `suggerer`, le tiroir de Messages non', () => {
  const page = fs.readFileSync(path.join(__dirname, '..', 'pages/connaissance.html'), 'utf8')
  assert.match(page, /suggerer: \(corps\) => api\.connaissance\.suggerer\(corps\)/)
  const messages = fs.readFileSync(path.join(__dirname, '..', 'pages/messages.html'), 'utf8')
  assert.ok(!/suggerer/.test(messages), 'le tiroir de Messages monte le bouton')
  const client = fs.readFileSync(path.join(__dirname, '..', 'shared/api-client.js'), 'utf8')
  assert.match(client, /suggerer: \(corps\) => apiCall\('connaissance-suggestions', 'POST', corps/)
  // Chaque refus de l'analyse a sa phrase à l'écran : pas de barre rouge en plus.
  assert.match(client, /'connaissance-suggestions', 'POST', corps, \{ refusGeres: \[409, 429, 500, 502, 503\] \}/)
})

test('conversationsPourLeModele : une demande ou un séjour sans nom ne part pas ; les infos du logement sont masquées', () => {
  const S = require('../lib/connaissance-suggestions')
  const msgs = [
    { booking_id: 'B1', sender: 'host', body: 'Le wifi est Bulle2026! et la boîte au 12 rue des Thermes, Bagnères. Code PORTAIL-77.' },
    { booking_id: '', sender: 'guest', body: 'Julien ici' },
    { booking_id: null, sender: 'guest', body: 'Julien encore' },
    { booking_id: 'B2', sender: 'guest', body: 'Claire ici' },
    { booking_id: 'B3', sender: 'guest', body: 'Snapshot sans nom' }
  ]
  const noms = new Map([['B1', ['Anna']], ['B3', []]])
  const faits = [{ cle: 'wifi_mdp', valeur: 'Bulle2026!' }, { cle: 'adresse', valeur: '12 rue des Thermes, 65200 Bagnères' },
    { cle: 'portail', valeur: 'PORTAIL-77' }, { cle: 'wifi_nom', valeur: 'Bul' }]
  const { texte, lus } = S.conversationsPourLeModele(msgs, noms, faits)
  assert.deepEqual(lus, { messages: 1, conversations: 1 })
  assert.ok(!/Julien|Claire|Snapshot/.test(texte), texte)
  assert.match(texte, /Le wifi est \{wifi_mdp\} et la boîte au \{adresse\}, Bagnères\. Code \[info du logement\]\./)
})

test('suggestionsDe : une suggestion qui recopie [info du logement] est signalée', () => {
  const S = require('../lib/connaissance-suggestions')
  const { suggestions } = S.suggestionsDe({ suggestions: [
    { action: 'creer', sujet: 'Portail', texte: 'Le code du portail est [info du logement].', frequence: 1 },
    { action: 'creer', sujet: 'Wifi', texte: 'Le mot de passe est {wifi_mdp}.', frequence: 1 }
  ] }, { faits: [{ cle: 'wifi_mdp', valeur: 'Bulle2026!' }] })
  assert.deepEqual(suggestions.map(s => s.alertes), [['info_logement'], []])
})
