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
function preparer ({ qui = { userId: TIT, accountUserId: TIT }, tables = {}, depenses = { jour_usd: 0.1, mois_usd: 3 }, ia = async () => REPONSE_IA(NORMALE), ecrituresEnPanne = false, ticketsOuverts = 0, ticketRegleEntreTemps = false, conflitTicket = false, horsRang = false } = {}) {
  const etat = { appels: [], gardes: 0, contextes: [], ordre: [] }
  let seq = 0
  let conflitPasse = false
  const base = baseEnregistreuse((r) => {
    etat.ordre.push(`${r.op} ${r.table}`)
    if (r.table === 'aide_tickets' && r.optionsSelect && r.optionsSelect.head) return { data: null, error: null, count: ticketsOuverts }
    // Le rang du ticket neuf parmi les plus anciens « à traiter » du compte.
    if (r.table === 'aide_tickets' && r.op === 'select' && r.ordre.some(o => o[0] === 'numero')) {
      return { data: horsRang ? Array.from({ length: R.TICKETS_OUVERTS_MAX }, (_, i) => ({ id: `ancien-${i}` })) : [{ id: etat.dernierTicket }], error: null }
    }
    if (r.op === 'delete') return { data: null, error: null }
    if (r.op === 'insert' && r.table === 'aide_tickets' && conflitTicket && !conflitPasse) {
      conflitPasse = true
      tables.aide_tickets = [{ id: 'concurrent', conversation_id: r.charge.conversation_id, numero: 9, type: 'question', urgence: 'normale', etat: 'a_traiter' }]
      return { data: null, error: { code: '23505', message: 'duplicate key' } }
    }
    if (r.op === 'insert') {
      if (ecrituresEnPanne) return { data: null, error: { message: 'panne' } }
      const lignes = (Array.isArray(r.charge) ? r.charge : [r.charge]).map(l => ({ id: `id-${++seq}`, numero: 142, cree_le: l.cree_le || new Date().toISOString(), ...l }))
      if (r.table === 'aide_tickets') etat.dernierTicket = lignes[0].id
      return { data: Array.isArray(r.charge) ? lignes : lignes[0], error: null }
    }
    if (r.op === 'update') {
      if (r.table === 'aide_tickets' && ticketRegleEntreTemps) return { data: [], error: null }
      if (r.table === 'aide_messages' && 'cout_usd' in (r.charge || {})) return { data: null, error: null }
      if (r.table === 'aide_messages') return { data: (tables.aide_messages || []).filter(m => r.filtres.every(([op, c, v]) => op !== 'eq' || String(m[c]) === String(v))).map(m => ({ id: m.id })), error: null }
      return { data: [{ id: 'maj', numero: 142, type: 'question', urgence: 'normale', etat: 'a_traiter', ...(r.charge || {}) }], error: null }
    }
    return { data: tables[r.table] || [], error: null }
  }, {
    rpc: (nom) => (etat.ordre.push(`rpc ${nom}`), nom === 'aide_depenses'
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
        { id: MSG_IA, conversation_id: CONV, role: 'ia', texte: 'R', etapes: NORMALE.etapes, classement: {}, utile: null, cout_usd: 0.01, cree_le: '2026-12-20T10:00:01Z' },
        { id: 'm1', conversation_id: CONV, role: 'hote', texte: 'Q', cree_le: '2026-12-20T10:00:00Z' }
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

test('GET « apres » : la conversation quittée n’est pas reprise, seules celles créées depuis comptent', async () => {
  const p = preparer({ tables: { aide_conversations: [{ id: CONV, auteur: TIT, compte: TIT, cree_le: '2026-12-20T10:00:00Z', maj_le: new Date().toISOString() }] } })
  const r = await appeler(p, { methode: 'GET', query: { apres: CONV, chemin: '/avis' } })
  assert.equal(r.corps.ecran_courant, 'avis')
  const [quittee, derniere] = p.base.requetes.filter(q => q.table === 'aide_conversations')
  assert.equal(filtre(quittee, 'id'), CONV)
  assert.equal(filtre(quittee, 'auteur'), TIT)
  assert.equal(filtre(quittee, 'compte'), TIT)
  assert.deepEqual(derniere.filtres.find(f => f[0] === 'gt'), ['gt', 'cree_le', '2026-12-20T10:00:00Z'])
  // Un identifiant qui n'est pas un UUID est ignoré : reprise ordinaire.
  const q = preparer({ tables: { aide_conversations: [] } })
  await appeler(q, { methode: 'GET', query: { apres: 'x;drop' } })
  assert.equal(q.base.requetes.filter(x => x.table === 'aide_conversations').length, 1)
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
  // La question est écrite AVEC sa réservation AVANT la lecture de la dépense,
  // puis la réservation est remplacée par le coût réel, puis vient la réponse.
  const ordre = p.etat.ordre.filter(x => /aide_messages|rpc/.test(x))
  assert.deepEqual(ordre, ['insert aide_messages', 'rpc aide_depenses', 'update aide_messages', 'insert aide_messages'])
  const [q, cout, rep] = p.base.requetes.filter(x => x.table === 'aide_messages')
  assert.equal(q.charge[0].role, 'hote')
  assert.ok(q.charge[0].cout_usd > 0, 'une réservation, pas zéro')
  assert.ok(cout.charge.cout_usd > 0 && cout.charge.cout_usd < q.charge[0].cout_usd, 'le coût réel remplace la réservation, plus haute')
  assert.equal(filtre(cout, 'id'), 'id-2')
  assert.equal(rep.charge[0].role, 'ia')
  assert.ok(rep.charge[0].cree_le > q.charge[0].cree_le)
  assert.equal(rep.charge[0].compte, TIT)
  assert.equal(rep.charge[0].niveau, 1)
  assert.equal(rep.charge[0].cout_usd, null, 'le coût vit sur la question')
  // Les paramètres de l'appel : le modèle du produit, un plafond de sortie, l'effort bas.
  assert.equal(d.model, require('../lib/ia/modele').MODELE)
  assert.equal(d.max_tokens, require('../lib/ia/modele').maxTokens(d.model, 1500))
  assert.deepEqual(d.output_config, { effort: 'low' })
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
      // Rendus comme la base les rend : du plus récent au plus ancien.
      aide_messages: [
        { id: 'm2', conversation_id: CONV, role: 'ia', texte: 'Première réponse', cree_le: '2026-12-20T10:00:01Z' },
        { id: 'm1', conversation_id: CONV, role: 'hote', texte: 'Première question', cree_le: '2026-12-20T10:00:00Z' }
      ]
    }
  })
  const r = await demander(p, { conversation: CONV, texte: 'Et ensuite ?' })
  assert.equal(r.code, 200)
  assert.equal(r.corps.conversation, CONV)
  assert.equal(ecritures(p.base, 'aide_conversations').filter(w => w.op === 'insert').length, 0)
  const m = p.etat.appels[0].messages
  assert.deepEqual(m.map(x => x.role), ['user', 'assistant', 'user'])
  assert.equal(m[0].content, 'Première question')
  // La réponse passée repart en JSON (review 1, D6) : le modèle n'imite pas de la prose.
  assert.equal(JSON.parse(m[1].content).reponse, 'Première réponse')
  assert.equal(m[2].content, 'Et ensuite ?')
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
    const [q, retrait] = ecritures(p.base, 'aide_messages')
    assert.equal(q.charge[0].role, 'hote')
    assert.ok(q.charge[0].cout_usd > 0, 'la réservation compte dans la lecture de la dépense')
    assert.deepEqual(retrait.charge, { cout_usd: null }, 'puis elle est retirée : l’appel n’a pas eu lieu')
    assert.deepEqual(p.etat.ordre.filter(x => /aide_messages|rpc/.test(x)), ['insert aide_messages', 'rpc aide_depenses', 'update aide_messages'])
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
  const [q, retrait] = ecritures(p.base, 'aide_messages')
  assert.equal(q.charge[0].role, 'hote')
  assert.deepEqual(retrait.charge, { cout_usd: null })
  assert.equal(ecritures(p.base, 'aide_messages').length, 2, 'aucune réponse écrite')
})

test('une réponse inutilisable : 502, mais son coût est compté', async () => {
  const p = preparer({ ia: async () => ({ model: 'claude-haiku-5-5', usage: { input_tokens: 9000, output_tokens: 3000 }, content: [{ type: 'text', text: 'pas du JSON' }] }) })
  const r = await demander(p)
  assert.equal(r.code, 502)
  const [q, cout] = ecritures(p.base, 'aide_messages')
  assert.ok(cout.charge.cout_usd > 0 && cout.charge.cout_usd !== q.charge[0].cout_usd, 'le coût RÉEL est posé')
  assert.equal(ecritures(p.base, 'aide_messages').length, 2, 'aucune réponse écrite')
})

test('sans `usage` lisible, la réservation reste : un coût illisible n’est pas nul', async () => {
  const p = preparer({ ia: async () => ({ model: 'claude-haiku-5-5', content: [{ type: 'text', text: JSON.stringify(NORMALE) }] }) })
  const r = await demander(p)
  assert.equal(r.code, 200)
  const [q, cout] = ecritures(p.base, 'aide_messages')
  assert.equal(cout.charge.cout_usd, q.charge[0].cout_usd)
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
        { id: 'r', conversation_id: CONV, role: 'ia', texte: 'Essayez…', classement: { type: 'depannage', theme: 'calendrier', urgence: 'urgente' } },
        { id: 'q', conversation_id: CONV, role: 'hote', texte: 'Le calendrier ne charge pas' }
      ]
    }
  })
  const r = await appeler(p, { corps: { action: 'transmettre', conversation: CONV, chemin: '/calendrier' } })
  assert.equal(r.code, 200)
  const t = ecritures(p.base, 'aide_tickets').find(w => w.op === 'insert')
  assert.deepEqual([t.charge.type, t.charge.theme, t.charge.urgence, t.charge.resume], ['depannage', 'calendrier', 'urgente', 'Le calendrier ne charge pas'])
  assert.equal(ecritures(p.base, 'aide_messages').length, 0, 'sans texte, aucun message ajouté')
})

test('« Ajouter à ma demande » : le résumé de la demande en attente CUMULE les questions (D16)', async () => {
  // Recette du 21 décembre 2026 : la file n'affichait plus que la dernière
  // question ; la première ne restait que dans la fiche.
  const p = preparer({
    tables: {
      aide_conversations: [{ id: CONV, auteur: TIT, compte: TIT }],
      aide_messages: [
        { id: 'r', conversation_id: CONV, role: 'ia', texte: 'Voici…', classement: { type: 'question', theme: 'calendrier', urgence: 'normale' } },
        { id: 'q', conversation_id: CONV, role: 'hote', texte: 'Comment je bloque une nuit ?' }
      ],
      aide_tickets: [{ id: 'tk', conversation_id: CONV, numero: 2, type: 'question', urgence: 'normale', etat: 'a_traiter', resume: 'Comment exporter mes réservations dans Excel ?' }]
    }
  })
  const r = await appeler(p, { corps: { action: 'transmettre', conversation: CONV, chemin: '/calendrier' } })
  assert.equal(r.code, 200)
  const maj = ecritures(p.base, 'aide_tickets').find(w => w.op === 'update')
  assert.equal(maj.charge.resume, 'Comment exporter mes réservations dans Excel ? · puis : Comment je bloque une nuit ?')
  const lu = p.base.requetes.find(q => q.table === 'aide_tickets' && /resume/.test(q.colonnes || q.select || ''))
  assert.ok(lu, 'le résumé existant est lu pour être complété')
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

// ─── Review 1 : le compte, les filtres que le double n'applique pas, la course ─

test('LE TEST QUI COMPTE : même auteur, AUTRE compte — rien n’est lu ni repris', async () => {
  // Un membre qui travaille sur deux comptes : sa conversation du compte TIT
  // n'existe pas quand il est sur le compte AUTRE.
  const tables = {
    aide_conversations: [{ id: CONV, auteur: MEMBRE, compte: TIT, maj_le: new Date().toISOString() }],
    aide_messages: [{ id: MSG_IA, conversation_id: CONV, role: 'ia', texte: 'R' }]
  }
  const qui = { userId: MEMBRE, accountUserId: AUTRE }
  let p = preparer({ qui, tables })
  let r = await appeler(p, { methode: 'GET', query: { conversation: CONV } })
  assert.equal(r.corps.conversation, null)
  assert.equal(filtre(p.base.requetes[0], 'compte'), AUTRE)
  p = preparer({ qui, tables })
  r = await appeler(p, { methode: 'GET', query: {} })
  assert.equal(r.corps.conversation, null)
  p = preparer({ qui, tables })
  r = await appeler(p, { corps: { action: 'avis', conversation: CONV, message: MSG_IA, utile: true } })
  assert.equal(r.code, 404)
  p = preparer({ qui, tables })
  r = await appeler(p, { corps: { action: 'transmettre', conversation: CONV, chemin: '/calendrier' } })
  assert.equal(r.code, 400, 'sans texte : rien à transmettre, et aucune conversation créée')
  assert.equal(ecritures(p.base, 'aide_conversations').length, 0)
  p = preparer({ qui, tables })
  r = await demander(p, { conversation: CONV })
  assert.equal(r.code, 200)
  assert.notEqual(r.corps.conversation, CONV, 'une conversation NEUVE, sur le compte AUTRE')
  assert.equal(ecritures(p.base, 'aide_conversations').find(w => w.op === 'insert').charge.compte, AUTRE)
})

test('les filtres que le double n’applique pas sont posés : fenêtre de 7 jours, tickets non réglés', async () => {
  const p = preparer({ tables: { aide_conversations: [], aide_tickets: [] }, ia: async () => REPONSE_IA({ ...NORMALE, sait_repondre: false }) })
  await appeler(p, { methode: 'GET', query: {} })
  const conv = p.base.requetes.find(q => q.table === 'aide_conversations')
  const borne = conv.filtres.find(f => f[0] === 'gte' && f[1] === 'maj_le')
  assert.ok(borne, 'la reprise est bornée à 7 jours')
  assert.ok(Math.abs(Date.now() - R.REPRISE_MS - new Date(borne[2]).getTime()) < 60000)
  await demander(p)
  const lu = p.base.requetes.find(q => q.table === 'aide_tickets' && q.op === 'select' && !(q.optionsSelect && q.optionsSelect.head))
  assert.deepEqual(lu.filtres.find(f => f[0] === 'neq'), ['neq', 'etat', 'regle'])
  const compte = p.base.requetes.find(q => q.table === 'aide_tickets' && q.optionsSelect && q.optionsSelect.head)
  assert.equal(filtre(compte, 'compte'), TIT)
  assert.equal(filtre(compte, 'etat'), 'a_traiter')
})

test('ticket : la mise à jour ne rouvre pas un ticket réglé entre-temps, ne l’efface pas, ne le fait pas descendre', async () => {
  const tables = {
    aide_conversations: [{ id: CONV, auteur: TIT, compte: TIT }],
    aide_messages: [{ id: 'q', conversation_id: CONV, role: 'hote', texte: 'Q' }],
    aide_tickets: [{ id: 'tk', conversation_id: CONV, numero: 7, type: 'evolution', urgence: 'normale', etat: 'a_traiter' }]
  }
  // Sans erreurs nouvelles, celles du ticket restent ; une évolution ne redevient pas une question.
  let p = preparer({ tables: JSON.parse(JSON.stringify(tables)) })
  await appeler(p, { corps: { action: 'transmettre', conversation: CONV, texte: 'encore', chemin: '/calendrier' } })
  const maj = ecritures(p.base, 'aide_tickets').find(w => w.op === 'update')
  assert.ok(!('erreurs' in maj.charge), 'les erreurs déjà relevées ne sont pas effacées')
  assert.equal(maj.charge.type, 'evolution')
  assert.deepEqual(maj.filtres.find(f => f[0] === 'neq'), ['neq', 'etat', 'regle'])
  // Réglé entre la lecture et l'écriture : un ticket NEUF, pas un 503.
  p = preparer({ tables: JSON.parse(JSON.stringify(tables)), ticketRegleEntreTemps: true })
  const r = await appeler(p, { corps: { action: 'transmettre', conversation: CONV, texte: 'encore', chemin: '/calendrier' } })
  assert.equal(r.code, 200)
  assert.deepEqual(ecritures(p.base, 'aide_tickets').map(w => w.op), ['update', 'insert'])
})

test('ticket : deux demandes au même instant — la seconde met à jour le ticket de la première (23505)', async () => {
  const p = preparer({ tables: { aide_conversations: [{ id: CONV, auteur: TIT, compte: TIT }], aide_messages: [{ id: 'q', conversation_id: CONV, role: 'hote', texte: 'Q' }], aide_tickets: [] }, conflitTicket: true })
  const r = await appeler(p, { corps: { action: 'transmettre', conversation: CONV, texte: 'x', chemin: '/calendrier' } })
  assert.equal(r.code, 200)
  const w = ecritures(p.base, 'aide_tickets')
  assert.deepEqual(w.map(x => x.op), ['insert', 'update'])
  assert.equal(filtre(w[1], 'id'), 'concurrent')
})

test('LE TEST QUI COMPTE : dix demandes « à traiter » sur le compte — « Écrire au fondateur » refuse, l’IA répond quand même', async () => {
  let p = preparer({ ticketsOuverts: R.TICKETS_OUVERTS_MAX })
  let r = await appeler(p, { corps: { action: 'transmettre', texte: 'Encore une', chemin: '/calendrier' } })
  assert.equal(r.code, 429)
  assert.equal(r.corps.error, 'trop_de_demandes')
  assert.equal(ecritures(p.base, 'aide_tickets').length, 0)
  p = preparer({ ticketsOuverts: R.TICKETS_OUVERTS_MAX, ia: async () => REPONSE_IA({ ...NORMALE, sait_repondre: false }) })
  r = await demander(p)
  assert.equal(r.code, 200)
  assert.equal(r.corps.ticket, null)
  assert.equal(ecritures(p.base, 'aide_tickets').length, 0)
  p = preparer({ ticketsOuverts: R.TICKETS_OUVERTS_MAX - 1 })
  r = await appeler(p, { corps: { action: 'transmettre', texte: 'La dixième', chemin: '/calendrier' } })
  assert.equal(r.code, 200)
})

test('une réponse faite d’étapes seules : le texte numéroté reste en base, l’écran ne le montre pas deux fois', async () => {
  const p = preparer({ ia: async () => REPONSE_IA({ ...NORMALE, reponse: '' }) })
  const r = await demander(p)
  assert.equal(r.corps.message.texte, '')
  const rep = ecritures(p.base, 'aide_messages').filter(w => w.op === 'insert')[1]
  assert.equal(rep.charge[0].texte, '1. Ouvrez le calendrier\n2. Ouvrez Ménages')
})

test('GET : les messages les PLUS RÉCENTS, remis dans l’ordre', async () => {
  const p = preparer({ tables: { aide_conversations: [{ id: CONV, auteur: TIT, compte: TIT }], aide_messages: [{ id: 'b', conversation_id: CONV, role: 'ia', texte: 'B' }, { id: 'a', conversation_id: CONV, role: 'hote', texte: 'A' }] } })
  const r = await appeler(p, { methode: 'GET', query: { conversation: CONV } })
  const lecture = p.base.requetes.find(q => q.table === 'aide_messages')
  assert.deepEqual(lecture.ordre, [['cree_le', false]])
  assert.deepEqual(r.corps.messages.map(m => m.id), ['a', 'b'])
})

test('dépense rendue en nombres ou en texte par PostgREST : lue pareil', async () => {
  for (const depenses of [{ jour_usd: 0, mois_usd: 0 }, { jour_usd: '0', mois_usd: '0' }]) {
    const r = await demander(preparer({ depenses }))
    assert.equal(r.code, 200)
  }
})

// ─── Review 2 ───────────────────────────────────────────────────────────────

test('LE TEST QUI COMPTE (review 2) : un ticket créé hors des dix plus anciens se retire — la rafale ne passe plus', async () => {
  const p = preparer({ horsRang: true })
  const r = await appeler(p, { corps: { action: 'transmettre', texte: 'Rafale', chemin: '/calendrier' } })
  assert.equal(r.code, 429)
  assert.equal(r.corps.error, 'trop_de_demandes')
  const w = ecritures(p.base, 'aide_tickets')
  assert.deepEqual(w.map(x => x.op), ['insert', 'delete'])
  assert.equal(filtre(w[1], 'id'), p.etat.dernierTicket)
  const rang = p.base.requetes.find(q => q.table === 'aide_tickets' && q.ordre.some(o => o[0] === 'numero'))
  assert.equal(filtre(rang, 'compte'), TIT)
  assert.equal(filtre(rang, 'etat'), 'a_traiter')
  assert.equal(rang.limite, R.TICKETS_OUVERTS_MAX)
  // Le message n'est pas écrit : refusé, il n'aurait été lu par personne.
  assert.equal(ecritures(p.base, 'aide_messages').length, 0)
})

test('« Écrire au fondateur » accepté : le ticket, PUIS le message', async () => {
  const p = preparer()
  const r = await appeler(p, { corps: { action: 'transmettre', texte: 'Aidez-moi', chemin: '/calendrier' } })
  assert.equal(r.code, 200)
  const ordre = p.etat.ordre.filter(x => /insert aide_(tickets|messages)/.test(x))
  assert.deepEqual(ordre, ['insert aide_tickets', 'insert aide_messages'])
})

test('demander : un ticket refusé pour trop de demandes se dit à l’hôte', async () => {
  const p = preparer({ ticketsOuverts: R.TICKETS_OUVERTS_MAX, ia: async () => REPONSE_IA({ ...NORMALE, type: 'evolution' }) })
  const r = await demander(p)
  assert.equal(r.code, 200)
  assert.equal(r.corps.ticket, null)
  assert.equal(r.corps.ticket_refuse, 'trop_de_demandes')
  const ok = await demander(preparer())
  assert.ok(!('ticket_refuse' in ok.corps))
})

test('a_transmis : la réponse qui a ouvert le ticket le dit, en direct comme à la relecture ; un refus ne transmet rien', async () => {
  // Choix de Thierry du 20 décembre 2026 : après « Non », la fenêtre ne
  // propose pas d'ajouter à la demande la question qui vient de l'ouvrir.
  const ouvre = await demander(preparer({ ia: async () => REPONSE_IA({ ...NORMALE, sait_repondre: false }) }))
  assert.equal(ouvre.corps.message.a_transmis, true)
  const repond = await demander(preparer())
  assert.equal(repond.corps.message.a_transmis, false)
  const refuse = await demander(preparer({ ticketsOuverts: R.TICKETS_OUVERTS_MAX, ia: async () => REPONSE_IA({ ...NORMALE, type: 'evolution' }) }))
  assert.equal(refuse.corps.message.a_transmis, false, 'refus « trop de demandes » : rien n’est transmis')
  const p = preparer({
    tables: {
      aide_conversations: [{ id: CONV, auteur: TIT, compte: TIT, ecran: 'calendrier', maj_le: new Date().toISOString() }],
      aide_messages: [
        { id: 'a', conversation_id: CONV, role: 'ia', texte: 'R1', etapes: [], classement: { type: 'evolution', sait_repondre: true }, utile: null, cree_le: '2026-12-20T10:00:01Z' },
        { id: 'b', conversation_id: CONV, role: 'ia', texte: 'R2', etapes: [], classement: { type: 'question', sait_repondre: true }, utile: null, cree_le: '2026-12-20T10:01:01Z' },
        { id: 'h', conversation_id: CONV, role: 'hote', texte: 'Q', cree_le: '2026-12-20T10:00:00Z' }
      ],
      aide_tickets: [{ conversation_id: CONV, numero: 1, type: 'evolution', urgence: 'normale', etat: 'a_traiter' }]
    }
  })
  const r = await appeler(p, { methode: 'GET', query: { chemin: '/calendrier' } })
  const par = Object.fromEntries(r.corps.messages.map(m => [m.id, m.a_transmis]))
  assert.deepEqual(par, { a: true, b: false, h: false })
})

test('le résumé de l’IA suit son classement en base (il est rejoué au modèle)', async () => {
  const p = preparer()
  await demander(p)
  const rep = ecritures(p.base, 'aide_messages').filter(w => w.op === 'insert')[1]
  assert.equal(rep.charge[0].classement.resume, 'Bloquer des dates')
})
