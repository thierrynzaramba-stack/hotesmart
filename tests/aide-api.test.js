// tests/aide-api.test.js — `GET|POST /api/aide` (aide HôteSmart, lot 1).
// Spec : docs/specs/spec-aide-hotesmart.md.
//
// ⚠ CE QUE CES TESTS GARDENT, PAR ORDRE DE COÛT D'UNE ERREUR :
//  1. CHACUN NE LIT QUE SES CONVERSATIONS : toute lecture porte l'auteur ET le
//     compte (le double applique ses filtres `eq` — REVIEW.md règle 22) ;
//  2. LES PLAFONDS ARRÊTENT LE MODÈLE AVANT L'APPEL (D12, D13), et une dépense
//     illisible n'est pas une dépense nulle ;
//  3. le modèle ne reçoit aucune donnée du compte : il n'y a, dans ce lot,
//     aucune lecture d'une table du cœur (réservations, messages, biens…) ;
//  4. la question de l'hôte n'est jamais perdue : gardée même quand l'IA ne
//     répond pas, pour « Écrire au fondateur » ;
//  5. le coût d'une réponse inutilisable compte quand même dans les plafonds.

process.env.SUPABASE_URL = process.env.SUPABASE_URL || 'http://localhost:54321'
process.env.SUPABASE_SERVICE_KEY = process.env.SUPABASE_SERVICE_KEY || 'test-key'

const test = require('node:test')
const assert = require('node:assert/strict')
const path = require('node:path')
const Module = require('node:module')
const { baseEnregistreuse, filtre } = require('./outils/base-enregistreuse')
const { contexteIA } = require('../lib/ia/journal')
const R = require('../lib/aide/regles')

const TIT = '11111111-1111-4111-8111-111111111111'
const MEMBRE = '22222222-2222-4222-8222-222222222222'
const AUTRE = '33333333-3333-4333-8333-333333333333'
const CONV = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
const MSG_IA = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'

// Les tables que le lot a le droit de toucher. Toute autre lecture serait une
// donnée du compte partie au modèle (constat 3 de l'en-tête).
const TABLES_AIDE = ['aide_conversations', 'aide_messages', 'aide_tickets']

function doubler (chemin, exports) {
  const abs = require.resolve(chemin)
  const m = new Module(abs); m.exports = exports; m.loaded = true
  require.cache[abs] = m
}

const REPONSE_IA = (o) => ({
  model: 'claude-haiku-5-5',
  usage: { input_tokens: 10000, output_tokens: 500 },
  content: [{ type: 'thinking', thinking: '…' }, { type: 'text', text: JSON.stringify(o) }]
})
const NORMALE = {
  reponse: 'Voici comment faire.', type: 'question', theme: 'calendrier', urgence: 'normale', sait_repondre: true,
  etapes: [{ texte: 'Ouvrez le calendrier', ecran: 'calendrier' }, { texte: 'Ouvrez Ménages', ecran: 'menages' }],
  resume: 'Bloquer des dates'
}

/**
 * @param qui        { userId, accountUserId, contexte } ou null (refus de la garde)
 * @param tables     lignes par table
 * @param depenses   { jour_usd, mois_usd } | { error } rendu par aide_depenses
 * @param ia         async (demande) => réponse du modèle (ou lève)
 */
function preparer ({ qui = { userId: TIT, accountUserId: TIT }, tables = {}, depenses = { jour_usd: '0.10', mois_usd: '3.00' }, ia = async () => REPONSE_IA(NORMALE), ecrituresEnPanne = false } = {}) {
  const etat = { appels: [], gardes: 0, contextes: [] }
  let seq = 0
  const base = baseEnregistreuse((r) => {
    if (r.op === 'insert') {
      if (ecrituresEnPanne) return { data: null, error: { message: 'panne' } }
      const lignes = (Array.isArray(r.charge) ? r.charge : [r.charge]).map(l => ({ id: `id-${++seq}`, numero: 142, cree_le: l.cree_le || new Date().toISOString(), ...l }))
      return { data: Array.isArray(r.charge) ? lignes : lignes[0], error: null }
    }
    if (r.op === 'update') {
      if (r.table === 'aide_messages') return { data: (tables.aide_messages || []).filter(m => r.filtres.every(([op, c, v]) => op !== 'eq' || String(m[c]) === String(v))).map(m => ({ id: m.id })), error: null }
      return { data: [{ id: 'maj', numero: 142, type: 'question', urgence: 'normale', etat: 'a_traiter', ...(r.charge || {}) }], error: null }
    }
    return { data: tables[r.table] || [], error: null }
  }, {
    rpc: (nom) => (nom === 'aide_depenses'
      ? (depenses && depenses.error ? { data: null, error: depenses.error } : { data: depenses ? [depenses] : [], error: null })
      : { data: null, error: { message: 'rpc inconnue' } })
  })
  doubler(path.join(__dirname, '..', 'node_modules/@supabase/supabase-js'), { createClient: () => base.client })
  doubler('../lib/require-permission', {
    contexteDEcran: async (req, res) => {
      etat.gardes++
      res.setHeader('Cache-Control', 'private, no-store')
      if (!qui) { res.status(401).json({ error: 'Non autorisé' }); return { ok: false } }
      return { ok: true, userId: qui.userId, accountUserId: qui.accountUserId, contexte: qui.contexte || { userId: qui.userId, accountUserId: qui.accountUserId, profil: null, permissions: null } }
    }
  })
  doubler('../lib/cron-shared', {
    anthropic: { messages: { create: async (demande) => { etat.appels.push(demande); etat.contextes.push(contexteIA()); return ia(demande) } } }
  })
  delete require.cache[require.resolve('../api/aide')]
  const handler = require('../api/aide')
  return { handler, base, etat }
}

function reponse () {
  const r = { code: null, corps: null, entetes: {} }
  r.setHeader = (k, v) => { r.entetes[String(k).toLowerCase()] = v; return r }
  r.status = (c) => { r.code = c; return r }
  r.json = (b) => { r.corps = b; r.headersSent = true; return r }
  return r
}
const appeler = async (p, { methode = 'POST', corps = {}, query = {} } = {}) => {
  const res = reponse()
  await p.handler({ method: methode, body: corps, query, headers: {} }, res)
  return res
}
const demander = (p, extra = {}) => appeler(p, { corps: { action: 'demander', texte: 'Comment bloquer des dates ?', chemin: '/calendrier', appareil: 'ordinateur', langue: 'fr', ...extra } })
const ecritures = (b, table) => b.requetes.filter(r => r.table === table && r.op !== 'select')

// ─── En-têtes et refus ──────────────────────────────────────────────────────

test('405 avec private, no-store, avant toute garde', async () => {
  const p = preparer()
  const r = await appeler(p, { methode: 'DELETE' })
  assert.equal(r.code, 405)
  assert.equal(r.entetes['cache-control'], 'private, no-store')
  assert.equal(p.etat.gardes, 0)
})

test('action inconnue : 400, rien lu ni écrit', async () => {
  const p = preparer()
  const r = await appeler(p, { corps: { action: 'supprimer' } })
  assert.equal(r.code, 400)
  assert.equal(r.entetes['cache-control'], 'private, no-store')
  assert.equal(p.base.requetes.length, 0)
})

test('sans session : la garde répond, rien n’est lu', async () => {
  const p = preparer({ qui: null })
  const r = await demander(p)
  assert.equal(r.code, 401)
  assert.equal(p.base.requetes.length, 0)
  assert.equal(p.etat.appels.length, 0)
})

// ─── Lecture ────────────────────────────────────────────────────────────────

test('GET : la dernière conversation de CET auteur sur CE compte, et l’écran courant', async () => {
  const p = preparer({
    qui: { userId: MEMBRE, accountUserId: TIT },
    tables: {
      aide_conversations: [{ id: CONV, auteur: MEMBRE, compte: TIT, ecran: 'calendrier', maj_le: new Date().toISOString() }],
      aide_messages: [
        { id: 'm1', conversation_id: CONV, role: 'hote', texte: 'Q', cree_le: '2026-12-20T10:00:00Z' },
        { id: MSG_IA, conversation_id: CONV, role: 'ia', texte: 'R', etapes: NORMALE.etapes, classement: {}, utile: null, cout_usd: 0.01, cree_le: '2026-12-20T10:00:01Z' }
      ],
      aide_tickets: [{ conversation_id: CONV, numero: 142, type: 'depannage', urgence: 'urgente', etat: 'a_traiter' }]
    }
  })
  const r = await appeler(p, { methode: 'GET', query: { chemin: '/messages' } })
  assert.equal(r.code, 200)
  assert.equal(r.corps.ecran_courant, 'messages')
  assert.equal(r.corps.conversation.id, CONV)
  const conv = p.base.requetes.find(q => q.table === 'aide_conversations')
  assert.equal(filtre(conv, 'auteur'), MEMBRE)
  assert.equal(filtre(conv, 'compte'), TIT)
  assert.deepEqual(r.corps.ticket, { numero: 142, libelle: 'D-0142', type: 'depannage', urgence: 'urgente', etat: 'a_traiter' })
  const ia = r.corps.messages.find(m => m.role === 'ia')
  assert.ok(!('cout_usd' in ia) && !('classement' in ia), 'rien d’interne ne part à l’écran')
  // Un membre sans droit (profil absent) : aucun lien vers un écran gardé.
  assert.deepEqual(ia.etapes.map(e => e.lien), [null, null])
})

test('GET : la conversation d’un AUTRE auteur n’est pas rendue', async () => {
  const p = preparer({
    qui: { userId: MEMBRE, accountUserId: TIT },
    tables: { aide_conversations: [{ id: CONV, auteur: TIT, compte: TIT, maj_le: new Date().toISOString() }] }
  })
  const r = await appeler(p, { methode: 'GET', query: { conversation: CONV } })
  assert.equal(r.code, 200)
  assert.equal(r.corps.conversation, null)
  assert.equal(p.base.requetes.filter(q => q.table === 'aide_messages').length, 0)
})

test('GET « nouvelle » : aucune reprise de la dernière conversation', async () => {
  const p = preparer({ tables: { aide_conversations: [{ id: CONV, auteur: TIT, compte: TIT, maj_le: new Date().toISOString() }] } })
  const r = await appeler(p, { methode: 'GET', query: { nouvelle: '1', chemin: '/avis' } })
  assert.equal(r.corps.conversation, null)
  assert.equal(r.corps.ecran_courant, 'avis')
  assert.equal(p.base.requetes.length, 0)
})

// ─── Demander ───────────────────────────────────────────────────────────────

test('demander : conversation neuve, plafonds lus AVANT l’appel, réponse et coût écrits dans l’ordre', async () => {
  const p = preparer()
  const r = await demander(p)
  assert.equal(r.code, 200)
  assert.equal(r.corps.ok, true)
  // La conversation est ouverte au nom du compte ET de l'auteur.
  const conv = ecritures(p.base, 'aide_conversations').find(w => w.op === 'insert')
  assert.equal(conv.charge.compte, TIT)
  assert.equal(conv.charge.auteur, TIT)
  assert.equal(conv.charge.ecran, 'calendrier')
  // Les plafonds, pour CE compte, aux bornes de Paris.
  assert.equal(p.base.rpcs.length, 1)
  const b = R.bornesDepenses(new Date())
  assert.deepEqual(p.base.rpcs[0], { nom: 'aide_depenses', args: { p_compte: TIT, p_jour: b.jour, p_mois: b.mois } })
  // L'appel au modèle : guide de l'écran, droits, et étiquette du journal.
  assert.equal(p.etat.appels.length, 1)
  const d = p.etat.appels[0]
  assert.match(d.system, /ÉCRAN OÙ SE TROUVE L’UTILISATEUR : calendrier/)
  assert.match(d.system, /\[reservation-manuelle\]/, 'la section du guide qui parle de bloquer des dates')
  assert.equal(p.etat.contextes[0].fonction, 'aide_n1')
  assert.equal(p.etat.contextes[0].userId, TIT)
  // Les deux messages, en une écriture, la question AVANT la réponse.
  const msgs = ecritures(p.base, 'aide_messages')
  assert.equal(msgs.length, 1)
  const [q, ia] = msgs[0].charge
  assert.equal(q.role, 'hote')
  assert.equal(ia.role, 'ia')
  assert.ok(ia.cree_le > q.cree_le)
  assert.equal(ia.compte, TIT)
  assert.equal(ia.niveau, 1)
  assert.ok(ia.cout_usd > 0, 'le coût de la réponse compte dans les plafonds')
  // Pas de ticket : l'IA a su répondre.
  assert.equal(ecritures(p.base, 'aide_tickets').length, 0)
  assert.equal(r.corps.ticket, null)
  assert.deepEqual(r.corps.message.etapes.map(e => e.lien), ['/calendrier', '/menages'])
})

test('LE TEST QUI COMPTE : aucune table du cœur n’est lue (l’IA ne voit aucune donnée du compte)', async () => {
  const p = preparer({ tables: { aide_conversations: [{ id: CONV, auteur: TIT, compte: TIT }], aide_messages: [{ id: 'm', conversation_id: CONV, role: 'hote', texte: 'avant' }] } })
  await demander(p, { conversation: CONV })
  await appeler(p, { corps: { action: 'transmettre', conversation: CONV, texte: 'Aidez-moi', chemin: '/calendrier' } })
  await appeler(p, { methode: 'GET', query: {} })
  const touchees = [...new Set(p.base.requetes.map(q => q.table))]
  assert.deepEqual(touchees.filter(t => !TABLES_AIDE.includes(t)), [])
})

test('demander : une conversation reprise porte son historique au modèle', async () => {
  const p = preparer({
    tables: {
      aide_conversations: [{ id: CONV, auteur: TIT, compte: TIT }],
      aide_messages: [
        { id: 'm1', conversation_id: CONV, role: 'hote', texte: 'Première question', cree_le: '2026-12-20T10:00:00Z' },
        { id: 'm2', conversation_id: CONV, role: 'ia', texte: 'Première réponse', cree_le: '2026-12-20T10:00:01Z' }
      ]
    }
  })
  const r = await demander(p, { conversation: CONV, texte: 'Et ensuite ?' })
  assert.equal(r.code, 200)
  assert.equal(r.corps.conversation, CONV)
  assert.equal(ecritures(p.base, 'aide_conversations').filter(w => w.op === 'insert').length, 0)
  assert.deepEqual(p.etat.appels[0].messages.map(m => [m.role, m.content]), [
    ['user', 'Première question'], ['assistant', 'Première réponse'], ['user', 'Et ensuite ?']
  ])
})

test('demander : un membre sans droit Ménages n’a ni l’écran au prompt, ni le lien', async () => {
  const contexte = {
    userId: MEMBRE, accountUserId: TIT,
    profil: { active: true, accepted_at: '2026-01-01', member_user_id: MEMBRE, account_user_id: TIT },
    permissions: { reservations: 'read', menages: 'none', messages: 'write' }
  }
  const p = preparer({ qui: { userId: MEMBRE, accountUserId: TIT, contexte } })
  const r = await demander(p)
  assert.equal(r.code, 200)
  const ecrans = p.etat.appels[0].system.split('\nÉCRANS QU’IL PEUT OUVRIR\n')[1].split('GUIDE HÔTESMART')[0]
  assert.match(ecrans, /- calendrier/)
  assert.ok(!/- menages/.test(ecrans))
  assert.match(p.etat.appels[0].system, /menages : aucun accès/)
  assert.deepEqual(r.corps.message.etapes.map(e => e.lien), ['/calendrier', null])
  // Le compte reste celui du titulaire, l'auteur celui du membre.
  const conv = ecritures(p.base, 'aide_conversations').find(w => w.op === 'insert')
  assert.deepEqual([conv.charge.compte, conv.charge.auteur], [TIT, MEMBRE])
})

test('demander : l’IA ne sait pas répondre → ticket ouvert par l’IA, avec les erreurs nettoyées', async () => {
  const p = preparer({ ia: async () => REPONSE_IA({ ...NORMALE, sait_repondre: false, type: 'depannage', urgence: 'urgente', resume: 'Le calendrier ne charge pas' }) })
  const r = await demander(p, { erreurs: [{ source: 'API', message: 'Erreur', endpoint: 'calendar', status: 500, data: { x: 'secret' } }] })
  assert.equal(r.code, 200)
  const t = ecritures(p.base, 'aide_tickets').find(w => w.op === 'insert')
  assert.equal(t.charge.origine, 'ia')
  assert.equal(t.charge.type, 'depannage')
  assert.equal(t.charge.urgence, 'urgente')
  assert.equal(t.charge.resume, 'Le calendrier ne charge pas')
  assert.deepEqual(t.charge.erreurs, [{ source: 'API', message: 'Erreur', endpoint: 'calendar', status: 500 }])
  assert.equal(r.corps.ticket.libelle, 'D-0142')
})

test('demander : une évolution ouvre un ticket, même quand l’IA a répondu', async () => {
  const p = preparer({ ia: async () => REPONSE_IA({ ...NORMALE, type: 'evolution', etapes: [] }) })
  const r = await demander(p, { texte: 'Je voudrais un export Excel' })
  assert.equal(r.corps.ticket.libelle, 'E-0142')
  assert.equal(ecritures(p.base, 'aide_tickets').find(w => w.op === 'insert').charge.type, 'evolution')
})

for (const [portee, dep] of [['jour', { jour_usd: String(R.eurEnUsd(1)), mois_usd: '5' }], ['mois', { jour_usd: '0', mois_usd: String(R.eurEnUsd(150)) }]]) {
  test(`LE TEST QUI COMPTE : plafond du ${portee} → 429, le modèle n’est PAS appelé, la question est gardée`, async () => {
    const p = preparer({ depenses: dep })
    const r = await demander(p)
    assert.equal(r.code, 429)
    assert.equal(r.corps.error, `plafond_${portee}`)
    assert.equal(p.etat.appels.length, 0)
    const m = ecritures(p.base, 'aide_messages')
    assert.equal(m.length, 1)
    assert.equal(m[0].charge[0].role, 'hote')
    assert.equal(m[0].charge[0].cout_usd, null)
  })
}

for (const [nom, depenses] of [['en erreur', { error: { message: 'rpc' } }], ['sans ligne', null]]) {
  test(`dépense ${nom} : 503, le modèle n’est pas appelé (illisible n’est pas nul)`, async () => {
    const p = preparer({ depenses })
    const r = await demander(p)
    assert.equal(r.code, 503)
    assert.equal(p.etat.appels.length, 0)
  })
}

test('le modèle en panne : 502, la question est gardée sans coût', async () => {
  const p = preparer({ ia: async () => { throw new Error('overloaded') } })
  const r = await demander(p)
  assert.equal(r.code, 502)
  assert.equal(r.corps.error, 'ia_indisponible')
  const m = ecritures(p.base, 'aide_messages')
  assert.deepEqual(m.map(w => w.charge.map(l => [l.role, l.cout_usd])), [[['hote', null]]])
})

test('une réponse inutilisable : 502, mais son coût est compté', async () => {
  const p = preparer({ ia: async () => ({ model: 'claude-haiku-5-5', usage: { input_tokens: 9000, output_tokens: 3000 }, content: [{ type: 'text', text: 'pas du JSON' }] }) })
  const r = await demander(p)
  assert.equal(r.code, 502)
  const [hote] = ecritures(p.base, 'aide_messages')[0].charge
  assert.ok(hote.cout_usd > 0)
})

test('conversation pleine : 429 sans appel au modèle', async () => {
  const pleins = Array.from({ length: R.MESSAGES_HOTE_MAX }, (_, i) => ({ id: `q${i}`, conversation_id: CONV, role: 'hote', texte: 'q' }))
  const p = preparer({ tables: { aide_conversations: [{ id: CONV, auteur: TIT, compte: TIT }], aide_messages: pleins } })
  const r = await demander(p, { conversation: CONV })
  assert.equal(r.code, 429)
  assert.equal(r.corps.error, 'conversation_pleine')
  assert.equal(p.etat.appels.length, 0)
})

test('texte vide ou trop long : 400, rien écrit', async () => {
  for (const texte of ['', 'x'.repeat(R.TEXTE_MAX + 1)]) {
    const p = preparer()
    const r = await demander(p, { texte })
    assert.equal(r.code, 400)
    assert.equal(p.base.requetes.filter(q => q.op !== 'select').length, 0)
  }
})

// ─── Avis ───────────────────────────────────────────────────────────────────

test('avis : seulement sur une réponse de l’IA de SA conversation', async () => {
  const tables = {
    aide_conversations: [{ id: CONV, auteur: TIT, compte: TIT }],
    aide_messages: [{ id: MSG_IA, conversation_id: CONV, role: 'ia' }]
  }
  const p = preparer({ tables })
  const r = await appeler(p, { corps: { action: 'avis', conversation: CONV, message: MSG_IA, utile: false } })
  assert.equal(r.code, 200)
  const u = ecritures(p.base, 'aide_messages')[0]
  assert.deepEqual(u.charge, { utile: false })
  assert.equal(filtre(u, 'conversation_id'), CONV)
  assert.equal(filtre(u, 'role'), 'ia')
  // La conversation d'un autre : 404, rien écrit.
  const q = preparer({ qui: { userId: AUTRE, accountUserId: AUTRE }, tables })
  const r2 = await appeler(q, { corps: { action: 'avis', conversation: CONV, message: MSG_IA, utile: true } })
  assert.equal(r2.code, 404)
  assert.equal(ecritures(q.base, 'aide_messages').length, 0)
  // Mauvaise forme : 400.
  const r3 = await appeler(preparer({ tables }), { corps: { action: 'avis', conversation: CONV, message: MSG_IA, utile: 'oui' } })
  assert.equal(r3.code, 400)
})

// ─── Écrire au fondateur ────────────────────────────────────────────────────

test('transmettre : rien à transmettre → 400', async () => {
  const p = preparer()
  const r = await appeler(p, { corps: { action: 'transmettre', chemin: '/calendrier' } })
  assert.equal(r.code, 400)
  assert.equal(r.corps.error, 'texte_requis')
  assert.equal(ecritures(p.base, 'aide_tickets').length, 0)
})

test('transmettre : le texte entre dans la conversation, le ticket est ouvert par l’hôte', async () => {
  const p = preparer()
  const r = await appeler(p, { corps: { action: 'transmettre', texte: 'Mon prix ne part pas chez Airbnb', chemin: '/calendrier', appareil: 'telephone' } })
  assert.equal(r.code, 200)
  const t = ecritures(p.base, 'aide_tickets').find(w => w.op === 'insert')
  assert.equal(t.charge.origine, 'hote')
  assert.equal(t.charge.type, 'question')
  assert.equal(t.charge.resume, 'Mon prix ne part pas chez Airbnb')
  assert.equal(t.charge.appareil, 'telephone')
  assert.equal(t.charge.auteur, TIT)
  assert.equal(ecritures(p.base, 'aide_messages')[0].charge[0].role, 'hote')
  assert.equal(p.etat.appels.length, 0, 'transmettre n’appelle pas le modèle')
})

test('transmettre après une réponse : le classement de l’IA est repris, la question sert de résumé', async () => {
  const p = preparer({
    tables: {
      aide_conversations: [{ id: CONV, auteur: TIT, compte: TIT }],
      aide_messages: [
        { id: 'q', conversation_id: CONV, role: 'hote', texte: 'Le calendrier ne charge pas' },
        { id: 'r', conversation_id: CONV, role: 'ia', texte: 'Essayez…', classement: { type: 'depannage', theme: 'calendrier', urgence: 'urgente' } }
      ]
    }
  })
  const r = await appeler(p, { corps: { action: 'transmettre', conversation: CONV, chemin: '/calendrier' } })
  assert.equal(r.code, 200)
  const t = ecritures(p.base, 'aide_tickets').find(w => w.op === 'insert')
  assert.deepEqual([t.charge.type, t.charge.theme, t.charge.urgence, t.charge.resume], ['depannage', 'calendrier', 'urgente', 'Le calendrier ne charge pas'])
  assert.equal(ecritures(p.base, 'aide_messages').length, 0, 'sans texte, aucun message ajouté')
})

test('un ticket déjà ouvert sur la conversation est mis à jour, pas doublé', async () => {
  const p = preparer({
    tables: {
      aide_conversations: [{ id: CONV, auteur: TIT, compte: TIT }],
      aide_messages: [{ id: 'q', conversation_id: CONV, role: 'hote', texte: 'Q' }],
      aide_tickets: [{ id: 'tk', conversation_id: CONV, numero: 7, type: 'depannage', urgence: 'urgente', etat: 'repondu' }]
    }
  })
  const r = await appeler(p, { corps: { action: 'transmettre', conversation: CONV, texte: 'Toujours pas', chemin: '/calendrier' } })
  assert.equal(r.code, 200)
  const w = ecritures(p.base, 'aide_tickets')
  assert.deepEqual(w.map(x => x.op), ['update'])
  assert.equal(w[0].charge.etat, 'a_traiter', 'une relance remet le ticket dans la file')
  assert.equal(w[0].charge.type, 'depannage', 'un dépannage ne redevient pas une question')
  assert.equal(w[0].charge.urgence, 'urgente')
})
