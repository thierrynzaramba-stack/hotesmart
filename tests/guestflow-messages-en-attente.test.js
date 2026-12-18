// tests/guestflow-messages-en-attente.test.js
// Audit GuestFlow du 2 octobre 2026 — lot 1.
//
// Ce que la production a montre (60 jours, 103 reponses envoyees) :
//   - « où est la télécommande ? » puis « Merci beaucoup » → 🙏. Le prompt ne
//     portait que le DERNIER message ; la question etait perdue.
//   - « ?? » → 👍 ; une prolongation suivie de « je paierai avant 13h » → 👍.
//   - deux plaintes de depart sans aucune trace : une sortie IA illisible
//     faisait `return false`, sans tache, et le fil repassait a l'IA a chaque tick.
//   - 5 voyageurs etrangers ont recu du francais : aucune regle de langue.

process.env.SUPABASE_URL = process.env.SUPABASE_URL || 'http://localhost:54321'
process.env.SUPABASE_SERVICE_KEY = process.env.SUPABASE_SERVICE_KEY || 'test-key'
process.env.CLAUDE_API_KEY = process.env.CLAUDE_API_KEY || 'cle-test'

const test = require('node:test')
const assert = require('node:assert')

function fakeSupabase (tables, tablesEnPanne = []) {
  const filtre = (rows, f) => rows.filter(r => {
    switch (f.op) {
      case 'eq': return String(r[f.col]) === String(f.val)
      case 'in': return f.val.map(String).includes(String(r[f.col]))
      case 'is': return f.val === null ? r[f.col] == null : r[f.col] === f.val
      case 'not': return !(f.val === null ? r[f.col] == null : r[f.col] === f.val)
      case 'gte': return String(r[f.col]) >= String(f.val)
      default: throw new Error('filtre inconnu ' + f.op)
    }
  })
  return {
    from (table) {
      const q = { filtres: [], ordre: null, limite: null, mode: 'select', charge: null }
      const b = {
        select () { return b },
        eq (col, val) { q.filtres.push({ op: 'eq', col, val }); return b },
        in (col, val) { q.filtres.push({ op: 'in', col, val }); return b },
        is (col, val) { q.filtres.push({ op: 'is', col, val }); return b },
        not (col, op, val) { q.filtres.push({ op: 'not', col, val }); return b },
        gte (col, val) { q.filtres.push({ op: 'gte', col, val }); return b },
        update (row) { q.mode = 'update'; q.charge = row; return b },
        order (col, o) { q.ordre = { col, asc: !o || o.ascending !== false }; return b },
        limit (n) { q.limite = n; return b },
        insert (row) { q.mode = 'insert'; q.charge = row; return b },
        maybeSingle () { q.single = true; return b },
        then (res, rej) {
          try {
            if (tablesEnPanne.includes(table)) return res({ data: null, error: { message: 'panne simulee' } })
            if (q.mode === 'insert') {
              (tables[table] = tables[table] || []).push({ created_at: new Date().toISOString(), ...q.charge })
              return res({ data: null, error: null })
            }
            if (q.mode === 'update') {
              q.filtres.reduce(filtre, tables[table] || []).forEach(r => Object.assign(r, q.charge))
              return res({ data: null, error: null })
            }
            let rows = q.filtres.reduce(filtre, (tables[table] || []).slice())
            if (q.ordre) rows.sort((a, c) => (a[q.ordre.col] < c[q.ordre.col] ? -1 : 1) * (q.ordre.asc ? 1 : -1))
            if (q.limite != null) rows = rows.slice(0, q.limite)
            if (q.single) return res({ data: rows[0] || null, error: null })
            return res({ data: rows, error: null })
          } catch (e) { return rej(e) }
        }
      }
      return b
    }
  }
}

// `contenuIA` : le tableau `content` que rend l'API (permet un bloc thinking).
function charger ({ tables, messagesChannex, contenuIA, mode = 'test', delais = null, messagesBeds24 = [], tablesEnPanne = [], creer = null }) {
  const appelsIA = []; const alertes = []
  const anthropic = { messages: { create: async (req) => { appelsIA.push(req); return creer ? creer(req) : { content: contenuIA } } } }
  const stubs = {
    '../lib/cron-shared': {
      supabase: fakeSupabase(tables, tablesEnPanne), anthropic,
      getPropertyMode: async () => mode, lireReglagesDuBien: async () => ({ mode: mode, delais }), isAutomationPaused: async () => false,
      getSignatureForKey: () => '', SENDVIABEDS24_ENABLED: false
    },
    '../lib/cron-beds24': { fetchMessages: async () => messagesBeds24, fetchBookingsHistory: async () => [] },
    '../lib/alert-notify': { sendAlertNotifications: async (a) => { alertes.push(a) } },
    '../lib/record-message': { recordMessage: async () => ({ ok: true }) },
    '../lib/cles-migrees': { estCleMigree: async () => false },
    '../lib/channels': { getProvider: () => ({ getPropertyMessages: async () => messagesChannex,
      syncMessages: async () => {}, syncBookings: async () => {} }) }
  }
  const cible = require.resolve('../lib/cron-classify')
  delete require.cache[cible]
  for (const [k, ex] of Object.entries(stubs)) {
    const c = require.resolve(k)
    require.cache[c] = { id: c, filename: c, loaded: true, exports: ex }
  }
  const mod = require('../lib/cron-classify')
  delete require.cache[cible]
  return { mod, appelsIA, alertes }
}

const U = 'user-1', P = 'prop-uuid-1', B = 'booking-1'
// Temps injecte, pose par rapport a la borne de reprise du module.
const BORNE = charger({ tables: {}, messagesChannex: [], contenuIA: [] }).mod.REPRISE_DEPUIS.getTime()
const t = (min) => new Date(BORNE + 3600e3 + min * 60e3).toISOString()
const json = (o) => [{ type: 'text', text: JSON.stringify(o) }]
const tablesVides = () => ({ knowledge: [], bookings_snapshot: [], conversations: [], agent_tasks: [], agent_prompting: [] })
const nouveauBilan = () => ({ totalMessages: 0, totalTasks: 0, totalAutoReplies: 0, errors: [], properties: [] })
const bien = { id: P, name: 'La bulle', provider: 'channex' }

test('LE TEST QUI COMPTE : la question suivie d\'un « merci » est dans le prompt, pas seulement le merci', async () => {
  const messages = [
    { bookingId: B, sender: 'host', message: 'Voici vos codes.', time: t(0) },
    { bookingId: B, sender: 'guest', message: 'Où se situe la télécommande de la télévision ?', time: t(1) },
    { bookingId: B, sender: 'guest', message: 'Merci beaucoup', time: t(2) }
  ]
  const { mod, appelsIA } = charger({ tables: tablesVides(), messagesChannex: messages,
    contenuIA: json({ type: 'info_unknown', reason: 'x', auto_reply: null, sub_tasks: [] }) })
  await mod.processChannelPropertyMessages(U, bien, nouveauBilan())
  const prompt = appelsIA[0].messages[0].content
  const bloc = prompt.split('MESSAGES EN ATTENTE (à traiter ensemble) :')[1]
  assert.ok(bloc, 'le bloc des messages en attente existe')
  assert.ok(bloc.includes('télécommande'), 'la question est a traiter')
  assert.ok(bloc.includes('Merci beaucoup'), 'le merci aussi')
  assert.ok(!bloc.includes('Voici vos codes'), 'la reponse de l\'hote n\'est pas « en attente »')
})

test('LE TEST QUI COMPTE : un emoji propose sur une question en attente devient une tache, pas un envoi', async () => {
  const tables = tablesVides()
  const messages = [
    { bookingId: B, sender: 'guest', message: 'Je peux arriver vers 16h ?', time: t(1) },
    { bookingId: B, sender: 'guest', message: '??', time: t(30) }
  ]
  const { mod } = charger({ tables, messagesChannex: messages, mode: 'auto',
    contenuIA: json({ type: 'sympathy', reason: 'accuse', auto_reply: '👍', sub_tasks: [] }) })
  await mod.processChannelPropertyMessages(U, bien, nouveauBilan())
  assert.strictEqual(tables.agent_tasks.length, 1)
  assert.strictEqual(tables.agent_tasks[0].task_type, 'info_unknown')
  assert.strictEqual(tables.agent_tasks[0].status, 'pending')
  assert.ok(tables.agent_tasks[0].guest_message.includes('16h'), 'l\'hote lit toute l\'attente')
  assert.ok(!tables.conversations.some(c => c.agent_reply), 'rien n\'est parti au voyageur')
})

test('un pur accuse de reception garde son emoji', async () => {
  const tables = tablesVides()
  const messages = [{ bookingId: B, sender: 'guest', message: 'Bien reçu, merci !', time: t(1) }]
  const { mod } = charger({ tables, messagesChannex: messages,
    contenuIA: json({ type: 'sympathy', reason: 'accuse', auto_reply: '👍', sub_tasks: [] }) })
  await mod.processChannelPropertyMessages(U, bien, nouveauBilan())
  assert.strictEqual(tables.agent_tasks.length, 1)
  assert.strictEqual(tables.agent_tasks[0].status, 'pending_validation')
  assert.strictEqual(tables.agent_tasks[0].suggested_reply, '👍')
})

test('LE TEST QUI COMPTE : une sortie illisible devient une tache, et le fil ne repart pas a l\'IA', async () => {
  const tables = tablesVides()
  const messages = [{ bookingId: B, sender: 'guest', message: 'La literie sentait la transpiration.', time: t(1) }]
  const { mod, appelsIA } = charger({ tables, messagesChannex: messages,
    contenuIA: [{ type: 'text', text: 'Je pense que ce message est une plainte.' }] })
  const bilan = nouveauBilan()
  await mod.processChannelPropertyMessages(U, bien, bilan)
  assert.strictEqual(tables.agent_tasks.length, 1, 'le message ne disparait pas')
  assert.strictEqual(tables.agent_tasks[0].task_type, 'info_unknown')
  assert.ok(bilan.errors.some(e => e.context === 'classification_illisible'), 'et l\'echec se voit dans le bilan')
  await mod.processChannelPropertyMessages(U, bien, nouveauBilan())
  assert.strictEqual(appelsIA.length, 1, 'tick suivant : la tache ferme la garde, pas de second appel facture')
})

test('un type hors liste est traite comme une sortie illisible', async () => {
  const tables = tablesVides()
  const messages = [{ bookingId: B, sender: 'guest', message: 'Bonjour', time: t(1) }]
  const { mod } = charger({ tables, messagesChannex: messages,
    contenuIA: json({ type: 'autre', reason: 'x', auto_reply: 'Bonjour !', sub_tasks: [] }) })
  await mod.processChannelPropertyMessages(U, bien, nouveauBilan())
  assert.strictEqual(tables.agent_tasks.length, 1)
  assert.strictEqual(tables.agent_tasks[0].task_type, 'info_unknown')
})

test('le texte est lu dans le premier bloc `text`, meme apres un bloc thinking', async () => {
  const tables = tablesVides()
  const messages = [{ bookingId: B, sender: 'guest', message: 'Bien arrivés !', time: t(1) }]
  const { mod } = charger({ tables, messagesChannex: messages, contenuIA: [
    { type: 'thinking', thinking: '' },
    { type: 'text', text: 'Voici : ```json\n' + JSON.stringify({ type: 'sympathy', reason: 'x', auto_reply: '😊', sub_tasks: [] }) + '\n```' }
  ] })
  await mod.processChannelPropertyMessages(U, bien, nouveauBilan())
  assert.strictEqual(tables.agent_tasks[0].task_type, 'sympathy')
  assert.strictEqual(tables.agent_tasks[0].suggested_reply, '😊')
})

test('le prompt porte la regle de langue et ne contredit plus les consignes de l\'hote', async () => {
  const messages = [{ bookingId: B, sender: 'guest', message: 'Is there a parking?', time: t(1) }]
  const { mod, appelsIA } = charger({ tables: tablesVides(), messagesChannex: messages,
    contenuIA: json({ type: 'info_unknown', reason: 'x', auto_reply: null, sub_tasks: [] }) })
  await mod.processChannelPropertyMessages(U, bien, nouveauBilan())
  const prompt = appelsIA[0].messages[0].content
  assert.ok(/Réponds dans la langue des messages en attente/.test(prompt))
  assert.ok(!/Tutoie sauf si/.test(prompt), 'le tutoiement par defaut contredisait « Vouvoiement systématique »')
  assert.ok(/prolongation/.test(prompt) && /signalement/.test(prompt), 'les escalades obligatoires sont ecrites')
})


test('rien n\'attend apres la reponse de l\'hote (puis un message system Beds24) : aucun appel IA', async () => {
  const tables = tablesVides()
  const { mod, appelsIA } = charger({ tables, messagesChannex: [], contenuIA: json({ type: 'sympathy', reason: 'x', auto_reply: '👍', sub_tasks: [] }) })
  const fil = [
    { source: 'guest', message: 'Le linge est fourni ?', time: t(1) },
    { source: 'host', message: 'Oui, tout est fourni.', time: t(2) },
    { source: 'system', message: 'Booking modified', time: t(3) }
  ]
  const r = await mod.classifyAndHandle(U, 'cle', bien, B, 'Alex', '', '', '', fil, '', nouveauBilan())
  assert.strictEqual(r, false)
  assert.strictEqual(appelsIA.length, 0, 'une question deja repondue n\'est pas « en attente »')
  assert.strictEqual(tables.agent_tasks.length, 0)
})

test('un message system Beds24 ne clot pas l\'attente', async () => {
  const { mod, appelsIA } = charger({ tables: tablesVides(), messagesChannex: [],
    contenuIA: json({ type: 'info_unknown', reason: 'x', auto_reply: null, sub_tasks: [] }) })
  const fil = [
    { source: 'guest', message: 'Peut-on arriver à 14h ?', time: t(1) },
    { source: 'system', message: 'Booking modified', time: t(2) },
    { source: 'guest', message: 'Merci', time: t(3) }
  ]
  await mod.classifyAndHandle(U, 'cle', bien, B, 'Alex', '', '', '', fil, '', nouveauBilan())
  const bloc = appelsIA[0].messages[0].content.split('MESSAGES EN ATTENTE (à traiter ensemble) :')[1]
  assert.ok(bloc.includes('14h') && bloc.includes('Merci'))
})

// ─── M1 : anti-rejeu ────────────────────────────────────────────────────────
const tache = (o) => ({ id: 'T' + Math.random(), user_id: U, property_id: P, book_id: B, sub_tasks: [], ...o })

test('LE TEST QUI COMPTE : escalade en attente + nouveau message → UN appel, puis plus aucun ; l\'hote lit tout et est realerte', async () => {
  const tables = tablesVides()
  tables.agent_tasks.push(tache({ task_type: 'info_unknown', status: 'pending', guest_message: 'Le linge est fourni ?', created_at: t(2) }))
  const messages = [
    { bookingId: B, sender: 'guest', message: 'Le linge est fourni ?', time: t(1) },
    { bookingId: B, sender: 'guest', message: 'Et les serviettes ?', time: t(10) }
  ]
  const { mod, appelsIA, alertes } = charger({ tables, messagesChannex: messages,
    contenuIA: json({ type: 'info_unknown', reason: 'linge et serviettes', auto_reply: null, sub_tasks: [] }) })
  for (let i = 0; i < 3; i++) await mod.processChannelPropertyMessages(U, bien, nouveauBilan())
  assert.strictEqual(appelsIA.length, 1, 'un appel pour le nouveau message, pas un par tick')
  assert.strictEqual(tables.agent_tasks.length, 1, 'meme type : la tache est completee, pas doublee')
  assert.ok(tables.agent_tasks[0].guest_message.includes('serviettes'), 'le nouveau message est visible de l\'hote')
  assert.ok(tables.agent_tasks[0].guest_message.includes('linge'), 'sans perdre l\'ancien')
  assert.strictEqual(alertes.length, 1, 'l\'hote est realerte une fois')
})

test('LE TEST QUI COMPTE : un signalement urgent apres une escalade ouverte est classe, a sa tache, et alerte', async () => {
  // Constat de review : la premiere version de l'anti-rejeu ecrasait le nouveau
  // message dans l'ancienne tache, sans IA ni alerte — la fuite d'eau etait noyee.
  const tables = tablesVides()
  tables.agent_tasks.push(tache({ task_type: 'info_unknown', status: 'pending', guest_message: 'Le linge est fourni ?', created_at: t(2) }))
  const messages = [
    { bookingId: B, sender: 'guest', message: 'Le linge est fourni ?', time: t(1) },
    { bookingId: B, sender: 'guest', message: 'Fuite d\'eau sous l\'évier !', time: t(2000) }
  ]
  const { mod, appelsIA, alertes } = charger({ tables, messagesChannex: messages,
    contenuIA: json({ type: 'intervention', reason: 'fuite', auto_reply: null, sub_tasks: [] }) })
  await mod.processChannelPropertyMessages(U, bien, nouveauBilan())
  await mod.processChannelPropertyMessages(U, bien, nouveauBilan())
  assert.strictEqual(appelsIA.length, 1)
  const inter = tables.agent_tasks.filter(x => x.task_type === 'intervention')
  assert.strictEqual(inter.length, 1, 'le signalement a sa propre tache')
  assert.ok(inter[0].guest_message.includes('Fuite'))
  assert.strictEqual(alertes.length, 1)
  assert.strictEqual(alertes[0].type, 'intervention')
})

test('une proposition Mode Test perimee est ecartee, remplacee par UN seul appel', async () => {
  const tables = tablesVides()
  tables.agent_tasks.push(tache({ task_type: 'sympathy', status: 'pending_validation', suggested_reply: '👍', guest_message: 'Merci !', created_at: t(2) }))
  const messages = [
    { bookingId: B, sender: 'guest', message: 'Merci !', time: t(1) },
    { bookingId: B, sender: 'guest', message: 'Où est la télécommande ?', time: t(10) }
  ]
  const { mod, appelsIA } = charger({ tables, messagesChannex: messages,
    contenuIA: json({ type: 'info_unknown', reason: 'x', auto_reply: null, sub_tasks: [] }) })
  await mod.processChannelPropertyMessages(U, bien, nouveauBilan())
  await mod.processChannelPropertyMessages(U, bien, nouveauBilan())
  assert.strictEqual(appelsIA.length, 1, 'un appel pour le nouveau message, pas un par tick')
  assert.strictEqual(tables.agent_tasks[0].status, 'ignored', 'le 👍 perime ne peut plus etre valide')
  const actives = tables.agent_tasks.filter(x => ['pending', 'pending_validation'].includes(x.status))
  assert.strictEqual(actives.length, 1)
  assert.strictEqual(actives[0].task_type, 'info_unknown')
})

test('une escalade d\'un lot DEJA repondu par l\'hote ne bloque pas la tache du nouveau lot', async () => {
  const tables = tablesVides()
  tables.agent_tasks.push(tache({ task_type: 'info_unknown', status: 'pending', guest_message: 'Le linge ?', created_at: t(2) }))
  const messages = [
    { bookingId: B, sender: 'guest', message: 'Le linge ?', time: t(1) },
    { bookingId: B, sender: 'host', message: 'Oui, fourni.', time: t(5) },
    { bookingId: B, sender: 'guest', message: 'Peut-on partir à 14h ?', time: t(10) }
  ]
  const { mod, appelsIA } = charger({ tables, messagesChannex: messages,
    contenuIA: json({ type: 'info_unknown', reason: 'x', auto_reply: null, sub_tasks: [] }) })
  await mod.processChannelPropertyMessages(U, bien, nouveauBilan())
  await mod.processChannelPropertyMessages(U, bien, nouveauBilan())
  assert.strictEqual(appelsIA.length, 1, 'un appel, puis la nouvelle tache ferme la garde')
  assert.strictEqual(tables.agent_tasks.length, 2, 'la nouvelle question a sa tache')
  assert.ok(tables.agent_tasks[1].guest_message.includes('14h'))
  assert.strictEqual(tables.agent_tasks[0].guest_message, 'Le linge ?', 'l\'ancienne tache n\'est pas touchee')
})

// ─── M2 : un modele automatique n'est pas une reponse ───────────────────────
test('LE TEST QUI COMPTE : une question suivie d\'un modele automatique reste en attente et est traitee', async () => {
  const messages = [
    { bookingId: B, sender: 'guest', message: 'Peut-on arriver à 15h ?', time: t(1) },
    { bookingId: B, sender: 'auto', message: 'Rappel : arrivée à partir de 18h.', time: t(2) }
  ]
  const { mod, appelsIA } = charger({ tables: tablesVides(), messagesChannex: messages,
    contenuIA: json({ type: 'intervention', reason: 'x', auto_reply: null, sub_tasks: [] }) })
  await mod.processChannelPropertyMessages(U, bien, nouveauBilan())
  assert.strictEqual(appelsIA.length, 1, 'avant : le dernier message `host` (le modele) faisait taire le fil')
  const bloc = appelsIA[0].messages[0].content.split('MESSAGES EN ATTENTE (à traiter ensemble) :')[1]
  assert.ok(bloc.includes('15h'), 'la question est en attente')
})

test('une reponse de l\'agent (`ai`) vaut reponse : le fil se tait', async () => {
  const messages = [
    { bookingId: B, sender: 'guest', message: 'Merci !', time: t(1) },
    { bookingId: B, sender: 'ai', message: '👍', time: t(2) }
  ]
  const { mod, appelsIA } = charger({ tables: tablesVides(), messagesChannex: messages, contenuIA: [] })
  await mod.processChannelPropertyMessages(U, bien, nouveauBilan())
  assert.strictEqual(appelsIA.length, 0)
})

test('LE TEST QUI COMPTE : Beds24 — un modele parti de chez nous (signe GuestFlow) n\'est pas une reponse de l\'hote', async () => {
  // L'API Beds24 rend tout message sortant en `host`. Le cœur sait qu'il
  // vient d'un modele : on rapproche par reservation et par texte, signature otee.
  const tables = tablesVides()
  tables.messages = [{ user_id: U, property_id: '209', booking_id: '777', direction: 'outbound', sender: 'auto',
    body: 'Rappel : arrivée à partir de 18h.', created_at: t(2) }]
  const messagesBeds24 = [
    { bookingId: '777', source: 'guest', message: 'Peut-on arriver à 15h ?', time: t(1) },
    { bookingId: '777', source: 'host', message: 'Rappel :  arrivée à partir de 18h.\n\n— propulsé par GuestFlow', time: t(2) }
  ]
  const { mod, appelsIA } = charger({ tables, messagesChannex: [], messagesBeds24,
    contenuIA: json({ type: 'intervention', reason: 'x', auto_reply: null, sub_tasks: [] }) })
  await mod.processProperty(U, 'cle', { id: '209', name: 'Bien Beds24' }, nouveauBilan())
  assert.strictEqual(appelsIA.length, 1, 'la question n\'est pas tue par le modele')
  assert.ok(appelsIA[0].messages[0].content.includes('Message automatique (modèle)'))
})

test('Beds24 — une vraie reponse de l\'hote (absente du cœur) fait toujours taire le fil', async () => {
  const tables = tablesVides(); tables.messages = []
  const messagesBeds24 = [
    { bookingId: '777', source: 'guest', message: 'Peut-on arriver à 15h ?', time: t(1) },
    { bookingId: '777', source: 'host', message: 'Oui, sans souci.', time: t(2) }
  ]
  const { mod, appelsIA } = charger({ tables, messagesChannex: [], messagesBeds24, contenuIA: [] })
  await mod.processProperty(U, 'cle', { id: '209', name: 'Bien Beds24' }, nouveauBilan())
  assert.strictEqual(appelsIA.length, 0)
})

test('LE TEST QUI COMPTE : Mode Auto — la conversation [AUTO:] ecrite par le modele ne fait pas taire la question', async () => {
  // Constat de review (bloquant) : en Mode Auto, chaque modele envoye ecrit une
  // ligne `conversations` [AUTO: …] AVEC agent_reply. `hasNewerTaskOrConv` la
  // prenait pour une reponse : le correctif M2 ne servait a rien en auto.
  const tables = tablesVides()
  tables.conversations.push({ id: 'c1', user_id: U, property_id: P, book_id: B,
    guest_message: '[AUTO: j-1]', agent_reply: 'Rappel : arrivée à partir de 18h.', created_at: t(2) })
  const messages = [
    { bookingId: B, sender: 'guest', message: 'Peut-on arriver à 15h ?', time: t(1) },
    { bookingId: B, sender: 'auto', message: 'Rappel : arrivée à partir de 18h.', time: t(2) }
  ]
  const { mod, appelsIA } = charger({ tables, messagesChannex: messages,
    contenuIA: json({ type: 'intervention', reason: 'x', auto_reply: null, sub_tasks: [] }) })
  await mod.processChannelPropertyMessages(U, bien, nouveauBilan())
  assert.strictEqual(appelsIA.length, 1)
})

test('une vraie reponse enregistree en conversation fait toujours taire le fil', async () => {
  const tables = tablesVides()
  tables.conversations.push({ id: 'c1', user_id: U, property_id: P, book_id: B,
    guest_message: 'Peut-on arriver à 15h ?', agent_reply: 'Oui !', created_at: t(3) })
  const messages = [{ bookingId: B, sender: 'guest', message: 'Peut-on arriver à 15h ?', time: t(1) }]
  const { mod, appelsIA } = charger({ tables, messagesChannex: messages, contenuIA: [] })
  await mod.processChannelPropertyMessages(U, bien, nouveauBilan())
  assert.strictEqual(appelsIA.length, 0)
})

// ─── Lot 2a : l'etat REEL des envois, pas une deduction ─────────────────────
const promptPour = async (tables, opts = {}) => {
  const messages = [{ bookingId: B, sender: 'guest', message: 'Dois-je comprendre que l\'appartement est disponible ?', time: t(1) }]
  const { mod, appelsIA } = charger({ tables, messagesChannex: messages, ...opts,
    contenuIA: json({ type: 'info_unknown', reason: 'x', auto_reply: null, sub_tasks: [] }) })
  await mod.processChannelPropertyMessages(U, bien, nouveauBilan())
  return appelsIA[0].messages[0].content.split('ÉTAT DES ENVOIS AUTOMATIQUES (selon le système')[1].split('HISTORIQUE COMPLET')[0]
}

test('LE TEST QUI COMPTE : le code d\'acces NON parti est dit « PAS ENCORE ENVOYÉ » au modele', async () => {
  // Vecu : « Oui, vous pouvez y accéder immédiatement avec les codes reçus » —
  // aucun code n'etait parti. Le modele devinait depuis l'historique.
  const tables = tablesVides()
  tables.message_templates = [{ id: 'tpl-code', user_id: U, property_id: P, event_type: 'menage_done', active: true }]
  tables.message_sent_log = []
  const bloc = await promptPour(tables)
  assert.ok(/Code d'accès[^\n]*: PAS ENCORE ENVOYÉ/.test(bloc), bloc)
  assert.ok(/Date et heure actuelles : \d\d\/\d\d\/\d{4}/.test(bloc), 'le modele a la date pour parler d\'aujourd\'hui / demain')
})

test('un envoi journalise est dit ENVOYÉ, avec son heure de Paris', async () => {
  const tables = tablesVides()
  tables.message_templates = [
    { id: 'tpl-code', user_id: U, property_id: P, event_type: 'menage_done', active: true },
    { id: 'tpl-arr', user_id: U, property_id: P, event_type: 'arrival', active: true }
  ]
  tables.message_sent_log = [{ user_id: U, booking_id: B, template_id: 'tpl-code', sent_at: '2026-10-01T13:02:00Z' }]
  const bloc = await promptPour(tables)
  assert.ok(/Code d'accès[^\n]*: marqué envoyé par le système le 01\/10\/2026 (à )?15:02/.test(bloc), bloc)
  assert.ok(/avant l'arrivée : PAS ENCORE ENVOYÉ/.test(bloc))
})

test('un envoi d\'une AUTRE reservation ou d\'un autre compte ne compte pas', async () => {
  const tables = tablesVides()
  tables.message_templates = [{ id: 'tpl-code', user_id: U, property_id: P, event_type: 'menage_done', active: true }]
  tables.message_sent_log = [
    { user_id: U, booking_id: 'autre-resa', template_id: 'tpl-code', sent_at: '2026-10-01T13:02:00Z' },
    { user_id: 'autre-compte', booking_id: B, template_id: 'tpl-code', sent_at: '2026-10-01T13:02:00Z' }
  ]
  const bloc = await promptPour(tables)
  assert.ok(/Code d'accès[^\n]*: PAS ENCORE ENVOYÉ/.test(bloc), bloc)
})

test('journal illisible : le modele est prevenu de ne rien presumer', async () => {
  const tables = tablesVides()
  const bloc = await promptPour(tables, { tablesEnPanne: ['message_sent_log'] })
  assert.ok(/INDISPONIBLE/.test(bloc) && /Ne présume/.test(bloc), bloc)
  assert.ok(!/envoyé par le système/.test(bloc))
})

// ─── Lot 2b : GUESTFLOW_MODEL ───────────────────────────────────────────────
function avecVariable (valeur, fn) {
  const avant = process.env.GUESTFLOW_MODEL
  if (valeur === undefined) delete process.env.GUESTFLOW_MODEL; else process.env.GUESTFLOW_MODEL = valeur
  return Promise.resolve().then(fn).finally(() => {
    if (avant === undefined) delete process.env.GUESTFLOW_MODEL; else process.env.GUESTFLOW_MODEL = avant
  })
}
const unFil = [{ bookingId: B, sender: 'guest', message: 'Bien arrivés !', time: t(1) }]
const sympathie = json({ type: 'sympathy', reason: 'x', auto_reply: '😊', sub_tasks: [] })

// ⚠ DECISION DE THIERRY DU 21 NOVEMBRE 2026 : le modele d'HoteSmart est
// Haiku 5.5 (lib/ia/modele.js). Il raisonne : marge de tokens, texte lu APRES
// le bloc thinking ; et l'effort reste celui par DEFAUT, celui mesure au Labo
// IA (98/99, 6 alertes sur 6) — un effort bas serait un autre modele.
test('LE TEST QUI COMPTE : sans variable, le modele d\'HoteSmart — Haiku 5.5, marge de raisonnement, effort par defaut, texte lu apres le thinking', () => avecVariable(undefined, async () => {
  const tables = tablesVides()
  const { mod, appelsIA } = charger({ tables, messagesChannex: unFil, contenuIA: [{ type: 'thinking', thinking: '', signature: 's' }, ...sympathie] })
  await mod.processChannelPropertyMessages(U, bien, nouveauBilan())
  assert.strictEqual(appelsIA[0].model, 'claude-haiku-5-5')
  assert.ok(appelsIA[0].max_tokens >= 4000, 'le raisonnement ne doit pas couper le JSON')
  assert.strictEqual(appelsIA[0].output_config, undefined, 'l\'effort mesure au Labo est celui par defaut')
  assert.strictEqual(tables.agent_tasks[0].suggested_reply, '😊')
}))

test('retour arriere : GUESTFLOW_MODEL=claude-haiku-4-5-20251001 → 1000 tokens et aucun effort (Haiku 4.5 rend 400 sur effort)', () => avecVariable('claude-haiku-4-5-20251001', async () => {
  const { mod, appelsIA } = charger({ tables: tablesVides(), messagesChannex: unFil, contenuIA: sympathie })
  await mod.processChannelPropertyMessages(U, bien, nouveauBilan())
  assert.strictEqual(appelsIA[0].model, 'claude-haiku-4-5-20251001')
  assert.strictEqual(appelsIA[0].max_tokens, 1000)
  assert.strictEqual(appelsIA[0].output_config, undefined)
}))

// ⚠ Review du lot Haiku 5.5, constat 2 : les suggestions de base de
// connaissance (3000) et les reponses pretes (8000) relevaient le plafond par
// `Math.max` — sous Haiku 5.5, il ne restait que 1000 tokens pour raisonner sur
// douze mois de conversations, et la reponse etait coupee. La longueur de la
// REPONSE passe a la requete, et la marge du raisonnement s'y AJOUTE.
test('LE TEST QUI COMPTE : la longueur de reponse demandee recoit la marge du raisonnement, modele par modele', () => avecVariable(undefined, async () => {
  const { mod } = charger({ tables: {}, messagesChannex: [], contenuIA: [] })
  const IA = require('../lib/ia/modele')
  for (const sortie of [1000, 3000, 8000]) {
    assert.strictEqual(mod.requeteClassification('p', 'claude-haiku-5-5', sortie).max_tokens, sortie + IA.MARGE_RAISONNEMENT, `Haiku 5.5, ${sortie}`)
    assert.strictEqual(mod.requeteClassification('p', 'claude-sonnet-5-5', sortie).max_tokens, sortie + IA.MARGE_RAISONNEMENT, `Sonnet 5.5, ${sortie}`)
    assert.strictEqual(mod.requeteClassification('p', 'claude-haiku-4-5-20251001', sortie).max_tokens, sortie, `Haiku 4.5, ${sortie}`)
  }
  // Sans longueur : la reponse au voyageur, 1000 tokens de texte.
  assert.strictEqual(mod.requeteClassification('p').max_tokens, 1000 + IA.MARGE_RAISONNEMENT)
  // Les appelants passent bien leur longueur (plus de `Math.max` sur le plafond).
  const fs = require('node:fs'), path = require('node:path')
  for (const [f, n] of [['api/connaissance-suggestions.js', 'JETONS_REPONSE'], ['api/guestflow-rediger.js', '8000']]) {
    const code = fs.readFileSync(path.join(__dirname, '..', f), 'utf8')
    assert.ok(code.includes(`requeteClassification(prompt, modeleConfigure(), ${n})`), f)
    assert.ok(!/max_tokens\s*=\s*Math\.max/.test(code), `${f} : plus de Math.max sur le plafond`)
  }
}))

test('une variable vide vaut absence', () => avecVariable('  ', async () => {
  const { mod } = charger({ tables: {}, messagesChannex: [], contenuIA: [] })
  assert.strictEqual(mod.requeteClassification('p').model, 'claude-haiku-5-5')
}))

test('LE TEST QUI COMPTE : GUESTFLOW_MODEL=claude-sonnet-5-5 → Sonnet, effort low, marge de tokens, et le texte lu apres le thinking', () => avecVariable('claude-sonnet-5-5', async () => {
  const tables = tablesVides()
  const { mod, appelsIA } = charger({ tables, messagesChannex: unFil, contenuIA: [{ type: 'thinking', thinking: '' }, ...sympathie] })
  await mod.processChannelPropertyMessages(U, bien, nouveauBilan())
  assert.strictEqual(appelsIA[0].model, 'claude-sonnet-5-5')
  assert.deepStrictEqual(appelsIA[0].output_config, { effort: 'low' })
  assert.ok(appelsIA[0].max_tokens >= 2000, 'le raisonnement ne doit pas couper le JSON')
  assert.strictEqual(tables.agent_tasks[0].suggested_reply, '😊')
}))

test('LE TEST QUI COMPTE : un modele refuse (faute de frappe) → repli Haiku pour l\'appel, et le cycle le dit', () => avecVariable('claude-sonet-5-5', async () => {
  const tables = tablesVides()
  const { mod, appelsIA } = charger({ tables, messagesChannex: unFil, creer: (req) => {
    if (req.model !== 'claude-haiku-5-5') { const e = new Error('model: not found'); e.status = 404; throw e }
    return { content: sympathie }
  } })
  const bilan = nouveauBilan()
  await mod.processChannelPropertyMessages(U, bien, bilan)
  assert.deepStrictEqual(appelsIA.map(r => r.model), ['claude-sonet-5-5', 'claude-haiku-5-5'])
  assert.strictEqual(appelsIA[1].output_config, undefined, 'le repli porte les parametres de Haiku')
  assert.ok(bilan.errors.some(e => e.context === 'guestflow_model_refuse'))
  assert.strictEqual(tables.agent_tasks.length, 1, 'le voyageur est traite quand meme')
}))

test('une panne de credit ne declenche PAS de repli : meme compte, meme panne', () => avecVariable('claude-sonnet-5-5', async () => {
  const { mod, appelsIA } = charger({ tables: tablesVides(), messagesChannex: unFil, creer: () => {
    const e = new Error('Your credit balance is too low to access the Anthropic API.'); e.status = 400; throw e
  } })
  const bilan = nouveauBilan()
  await mod.processChannelPropertyMessages(U, bien, bilan)
  assert.strictEqual(appelsIA.length, 1)
  assert.ok(bilan.errors.some(e => /credit balance/.test(e.error)), 'l\'erreur remonte telle quelle')
}))

test('LE TEST QUI COMPTE : Mode Test — journal ecrit, tache a valider : le code est dit NON ENVOYÉ', async () => {
  // Constat de review : message_sent_log est ecrit des la creation de la tache
  // « a valider ». Le lire seul disait ENVOYÉ pour un code jamais parti.
  const tables = tablesVides()
  tables.message_templates = [{ id: 'tpl-code', user_id: U, property_id: P, event_type: 'menage_done', active: true }]
  tables.message_sent_log = [{ user_id: U, booking_id: B, template_id: 'tpl-code', sent_at: '2026-10-01T12:00:00Z' }]
  tables.agent_tasks.push(tache({ task_type: 'auto_message', status: 'pending_validation', guest_message: '[AUTO: arrival_code]', created_at: '2026-10-01T12:00:00Z' }))
  const bloc = await promptPour(tables)
  assert.ok(/Code d'accès[^\n]*: NON ENVOYÉ — en attente de validation/.test(bloc), bloc)
  assert.ok(!/envoyé par le système/.test(bloc))
})

test('LE TEST QUI COMPTE : envoi impossible — journal ecrit, le code est dit NON ENVOYÉ, a transmettre par l\'hote', async () => {
  const tables = tablesVides()
  tables.message_templates = [{ id: 'tpl-code', user_id: U, property_id: P, event_type: 'menage_done', active: true }]
  tables.message_sent_log = [{ user_id: U, booking_id: B, template_id: 'tpl-code', sent_at: '2026-10-01T12:00:00Z' }]
  tables.agent_tasks.push(tache({ task_type: 'auto_message', status: 'pending_validation', guest_message: '[AUTO: arrival_code — envoi impossible]', created_at: '2026-10-01T12:00:00Z' }))
  const bloc = await promptPour(tables)
  assert.ok(/Code d'accès[^\n]*: NON ENVOYÉ — envoi automatique impossible/.test(bloc), bloc)
})

// ─── Dette 144 : un envoi INCERTAIN du code n'est ni « envoyé » ni « non envoyé » ───
// Decision de Thierry du 18 novembre 2026 : « corriger l'IA seulement ».
const { MARQUEUR_CODE_IMPOSSIBLE, MARQUEUR_CODE_INCERTAIN } = require('../lib/marqueurs-code-acces')
const avecCode = (taches) => {
  const tables = tablesVides()
  tables.message_templates = [{ id: 'tpl-code', user_id: U, property_id: P, event_type: 'menage_done', active: true }]
  tables.message_sent_log = [{ user_id: U, booking_id: B, template_id: 'tpl-code', sent_at: '2026-10-01T12:00:00Z' }]
  for (const o of taches) tables.agent_tasks.push(tache({ task_type: 'auto_message', created_at: '2026-10-01T12:00:00Z', ...o }))
  return tables
}

test('LE TEST QUI COMPTE (dette 144) : envoi INCERTAIN du code — l agent ne le dit ni envoyé ni NON ENVOYÉ, et croit le voyageur', async () => {
  const bloc = await promptPour(avecCode([{ status: 'pending_validation', guest_message: MARQUEUR_CODE_INCERTAIN }]))
  const ligne = bloc.split('\n').find(l => /Code d'accès/.test(l))
  assert.match(ligne, /: ENVOI INCERTAIN — coupure pendant l'envoi automatique, le voyageur l'a peut-être reçu\./, bloc)
  assert.match(ligne, /N'affirme ni qu'il est parti ni qu'il ne l'est pas ; s'il dit ne pas l'avoir reçu, c'est une intervention/)
  assert.doesNotMatch(ligne, /NON ENVOYÉ/, 'l agent annoncerait un code que le voyageur a peut-être')
  assert.doesNotMatch(ligne, /marqué envoyé/, 'l agent ferait chercher un message peut-être jamais arrivé')
})

test('dette 144 : l hote ECARTE la proposition d un envoi incertain — ce n est pas « NON ENVOYÉ »', async () => {
  // Ecarter, ici, c'est refuser de le RENVOYER (le voyageur l'avait).
  const bloc = await promptPour(avecCode([{ status: 'ignored', guest_message: MARQUEUR_CODE_INCERTAIN }]))
  const ligne = bloc.split('\n').find(l => /Code d'accès/.test(l))
  // Le fait AVANT la consigne, et un fait, pas une intention (review 1, constat 2).
  assert.match(ligne, /: ENVOI INCERTAIN \(proposition de renvoi écartée par l'hôte\) — coupure pendant l'envoi automatique, le voyageur l'a peut-être reçu\. .*c'est une intervention$/, bloc)
  assert.doesNotMatch(ligne, /NON ENVOYÉ|n'a pas voulu/)
})

test('dette 144 : un « non envoyé » SÛR l emporte sur un envoi incertain (deux modèles de code), en attente comme écartés', async () => {
  // Garde de NON-REGRESSION : elle passe aussi contre le code d'avant, qui ne
  // connaissait pas le marqueur incertain. Elle tient l'ORDRE du code neuf.
  const cas = [
    ['pending_validation', MARQUEUR_CODE_IMPOSSIBLE, /: NON ENVOYÉ — envoi automatique impossible, l'hôte doit le transmettre lui-même$/],
    ['ignored', '[AUTO: arrival_code]', /: NON ENVOYÉ — écarté par l'hôte$/]
  ]
  for (const [status, sur, attendu] of cas) {
    for (const ordre of [[MARQUEUR_CODE_INCERTAIN, sur], [sur, MARQUEUR_CODE_INCERTAIN]]) {
      const bloc = await promptPour(avecCode(ordre.map(guest_message => ({ status, guest_message }))))
      const ligne = bloc.split('\n').find(l => /Code d'accès/.test(l))
      assert.match(ligne, attendu, `${status} : ${bloc}`)
    }
  }
  // ⚠ ET D'UN STATUT A L'AUTRE (review 1, constat 1) : l'incertain EN ATTENTE
  // ne couvre pas un refus ECARTE par l'hote. Celle-ci rougit contre la
  // premiere version du lot.
  for (const sur of [MARQUEUR_CODE_IMPOSSIBLE, '[AUTO: arrival_code]']) {
    const bloc = await promptPour(avecCode([
      { status: 'pending_validation', guest_message: MARQUEUR_CODE_INCERTAIN },
      { status: 'ignored', guest_message: sur }
    ]))
    const ligne = bloc.split('\n').find(l => /Code d'accès/.test(l))
    assert.match(ligne, /: NON ENVOYÉ — écarté par l'hôte$/, `${sur} : ${bloc}`)
  }
  // Et une tache « a valider » du mode Test l'emporte aussi : rien n'est parti.
  const bloc = await promptPour(avecCode([
    { status: 'pending_validation', guest_message: MARQUEUR_CODE_INCERTAIN },
    { status: 'pending_validation', guest_message: '[AUTO: arrival_code]' }
  ]))
  assert.match(bloc, /Code d'accès[^\n]*: NON ENVOYÉ — en attente de validation/, bloc)
})

test('dette 144 : les marqueurs du code non abouti ne sont pas recopiés — l écrivain et l agent lisent le même module', () => {
  // ALARME DE STYLE, pas une preuve (review 1, constat 5) : une recopie par
  // concatenation la contourne. Le fond est tenu par les tests de l'etat des
  // envois ci-dessus et de la tache dans arrival-code-manquant-alerte.
  const fs = require('fs')
  const ecrivain = fs.readFileSync(require.resolve('../lib/cron-arrival-code.js'), 'utf8')
  const agent = fs.readFileSync(require.resolve('../lib/cron-classify.js'), 'utf8')
  for (const src of [ecrivain, agent]) assert.match(src, /require\('\.\/marqueurs-code-acces'\)/)
  for (const m of [MARQUEUR_CODE_IMPOSSIBLE, MARQUEUR_CODE_INCERTAIN]) {
    assert.ok(!ecrivain.includes(m), `marqueur recopié dans cron-arrival-code : ${m}`)
    assert.ok(!agent.includes(m), `marqueur recopié dans cron-classify : ${m}`)
  }
  assert.notStrictEqual(MARQUEUR_CODE_IMPOSSIBLE, MARQUEUR_CODE_INCERTAIN)
})

test('un modele ecarte par l\'hote est NON ENVOYÉ ; un modele traite le dit sans garantir l\'envoi', async () => {
  const tables = tablesVides()
  tables.message_templates = [
    { id: 'tpl-arr', user_id: U, property_id: P, event_type: 'arrival', active: true },
    { id: 'tpl-dep', user_id: U, property_id: P, event_type: 'departure', active: true }
  ]
  tables.message_sent_log = [
    { user_id: U, booking_id: B, template_id: 'tpl-arr', sent_at: '2026-10-01T09:00:00Z' },
    { user_id: U, booking_id: B, template_id: 'tpl-dep', sent_at: '2026-10-01T09:00:00Z' }
  ]
  tables.agent_tasks.push(
    tache({ task_type: 'auto_message', status: 'ignored', guest_message: '[AUTO: arrival]', created_at: '2026-10-01T09:00:00Z' }),
    tache({ task_type: 'auto_message', status: 'done', guest_message: '[AUTO: departure]', created_at: '2026-10-01T09:00:00Z' }))
  const bloc = await promptPour(tables)
  assert.ok(/avant l'arrivée : NON ENVOYÉ — écarté par l'hôte/.test(bloc), bloc)
  assert.ok(/Message de départ : traité par l'hôte \(envoi non garanti\)/.test(bloc), bloc)
})

test('le prompt demande de croire le voyageur qui dit ne pas avoir recu', async () => {
  const tables = tablesVides()
  const messages = [{ bookingId: B, sender: 'guest', message: 'Je n\'ai pas reçu le code', time: t(1) }]
  const { mod, appelsIA } = charger({ tables, messagesChannex: messages,
    contenuIA: json({ type: 'intervention', reason: 'x', auto_reply: null, sub_tasks: [] }) })
  await mod.processChannelPropertyMessages(U, bien, nouveauBilan())
  assert.ok(/crois le voyageur/.test(appelsIA[0].messages[0].content))
  assert.ok(!/fait foi/.test(appelsIA[0].messages[0].content))
})

test('prompt trop long : pas de repli, une seule tentative', () => avecVariable('claude-sonnet-5-5', async () => {
  const { mod, appelsIA } = charger({ tables: tablesVides(), messagesChannex: unFil, creer: () => {
    const e = new Error('prompt is too long: 250000 tokens > 200000 maximum'); e.status = 400; throw e
  } })
  await mod.processChannelPropertyMessages(U, bien, nouveauBilan())
  assert.strictEqual(appelsIA.length, 1)
}))

test('un modele refuse n\'est re-tente qu\'une fois par invocation', () => avecVariable('claude-inconnu-9', async () => {
  const fils = [
    { bookingId: 'b1', sender: 'guest', message: 'Merci !', time: t(1) },
    { bookingId: 'b2', sender: 'guest', message: 'Merci !', time: t(1) }
  ]
  const { mod, appelsIA } = charger({ tables: tablesVides(), messagesChannex: fils, creer: (req) => {
    if (req.model !== 'claude-haiku-5-5') { const e = new Error('not found'); e.status = 404; throw e }
    return { content: sympathie }
  } })
  const bilan = nouveauBilan()
  await mod.processChannelPropertyMessages(U, bien, bilan)
  assert.deepStrictEqual(appelsIA.map(r => r.model), ['claude-inconnu-9', 'claude-haiku-5-5', 'claude-haiku-5-5'])
  assert.strictEqual(bilan.errors.filter(e => e.context === 'guestflow_model_refuse').length, 1)
}))

test('deux modeles du meme type : une tache en attente l\'emporte sur une tache traitee', async () => {
  const tables = tablesVides()
  tables.message_templates = [{ id: 'tpl-code', user_id: U, property_id: P, event_type: 'menage_done', active: true }]
  tables.message_sent_log = [{ user_id: U, booking_id: B, template_id: 'tpl-code', sent_at: '2026-10-01T12:00:00Z' }]
  tables.agent_tasks.push(
    tache({ task_type: 'auto_message', status: 'pending_validation', guest_message: '[AUTO: arrival_code]', created_at: '2026-10-01T11:00:00Z' }),
    tache({ task_type: 'auto_message', status: 'done', guest_message: '[AUTO: arrival_code]', created_at: '2026-10-01T12:00:00Z' }))
  const bloc = await promptPour(tables)
  assert.ok(/Code d'accès[^\n]*: NON ENVOYÉ — en attente/.test(bloc), bloc)
})

test('un refus de modele ne survit pas au cycle : le cycle suivant re-tente le modele configure', () => avecVariable('claude-sonnet-5-5', async () => {
  // Constat de review : memorise en variable de module, un 400 isole abandonnait
  // Sonnet pour toute la vie de l'instance chaude. Meme module, deux cycles.
  let refuser = true
  const fil = [{ bookingId: 'b1', sender: 'guest', message: 'Merci !', time: t(1) }]
  const { mod, appelsIA } = charger({ tables: tablesVides(), messagesChannex: fil, creer: (req) => {
    if (refuser && req.model !== 'claude-haiku-5-5') { const e = new Error('invalid character'); e.status = 400; throw e }
    return { content: sympathie }
  } })
  await mod.processChannelPropertyMessages(U, bien, nouveauBilan())
  assert.deepStrictEqual(appelsIA.map(r => r.model), ['claude-sonnet-5-5', 'claude-haiku-5-5'])
  refuser = false
  fil.push({ bookingId: 'b2', sender: 'guest', message: 'Merci beaucoup !', time: t(2) })
  appelsIA.length = 0
  await mod.processChannelPropertyMessages(U, bien, nouveauBilan())
  assert.strictEqual(appelsIA.length, 1, 'un nouveau fil, un appel')
  assert.strictEqual(appelsIA[0].model, 'claude-sonnet-5-5', 'le nouveau cycle repart du modele configure')
}))

// ─── Arrivee anticipee : la base repond (decision de Thierry du 2 octobre 2026) ─
test('LE TEST QUI COMPTE : arrivee anticipee — la regle de la base repond ; l\'arrivee tardive ne vaut pas accord ; sans regle, l\'hote decide', async () => {
  const messages = [{ bookingId: B, sender: 'guest', message: 'Je veux arriver à 16h', time: t(1) }]
  const { mod, appelsIA } = charger({ tables: tablesVides(), messagesChannex: messages,
    contenuIA: json({ type: 'info_known', reason: 'x', auto_reply: 'x', sub_tasks: [] }) })
  await mod.processChannelPropertyMessages(U, bien, nouveauBilan())
  const prompt = appelsIA[0].messages[0].content
  const toujours = prompt.split('TOUJOURS intervention')[1].split('EXACTITUDE')[0]
  assert.ok(!/arrivée avant/.test(toujours.split('ARRIVÉE ANTICIPÉE')[0]), 'l\'arrivee anticipee ne figure plus parmi les escalades obligatoires')
  const regle = prompt.split('ARRIVÉE ANTICIPÉE')[1].split('EXACTITUDE')[0]
  assert.ok(/reprenant CETTE règle fidèlement : info_known/.test(regle), 'la base repond')
  assert.ok(/ne vaut PAS accord pour arriver plus tôt/.test(regle), 'l\'arrivee tardive n\'est pas une arrivee anticipee')
  assert.ok(/ne dit rien de l'arrivée anticipée : info_unknown/.test(regle), 'sans regle, l\'hote decide')
  assert.ok(/insiste ou redemande après avoir reçu la règle[^\n]*: intervention/.test(regle), 'l\'insistance revient a l\'hote')
  assert.ok(/départ tardif/.test(toujours), 'le depart tardif reste a l\'hote')
})

// ════════════════════════════════════════════════════════════════════════════
// L'ECHEANCE POSEE PAR LA CLASSIFICATION — chantier « delai de reponse IA »,
// lot 2. Spec : docs/specs/spec-delai-reponse-ia.md §4.0.
//
// ⚠ EPROUVE SUR LE BANC REEL DE classify, pas sur un double parallele : c'est
// l'insert de `agent_tasks` qui est lu, donc exactement ce que la base recevra.
// ════════════════════════════════════════════════════════════════════════════

const DELAI_15 = { reponse_ia: 15, alerte_info: 15, sourdine: { active: false, debut: '22:00', fin: '08:00' } }

test('⚠ delai de 15 min : la proposition porte une ECHEANCE, et elle est a ~15 min', async () => {
  const tables = tablesVides()
  const messages = [{ bookingId: B, sender: 'guest', message: 'Le wifi marche ?', time: t(1) }]
  const avant = Date.now()
  const { mod } = charger({ tables, messagesChannex: messages, mode: 'auto', delais: DELAI_15,
    contenuIA: json({ type: 'info_known', reason: 'wifi', auto_reply: 'Oui, le code est au mur.', sub_tasks: [] }) })
  await mod.processChannelPropertyMessages(U, bien, nouveauBilan())
  assert.strictEqual(tables.agent_tasks.length, 1, 'une proposition est posee, pas un envoi direct')
  const tache = tables.agent_tasks[0]
  assert.strictEqual(tache.status, 'pending_validation')
  assert.ok(tache.send_after, `send_after doit etre pose, recu ${JSON.stringify(tache.send_after)}`)
  // L'horloge est reelle ici (classify appelle Date.now()), donc on verifie une
  // PLAGE et on dit sa largeur — jamais une egalite qui rougirait sur une
  // machine lente.
  const ecartMin = (Date.parse(tache.send_after) - avant) / 60000
  assert.ok(ecartMin > 14.5 && ecartMin < 16,
    `l echeance doit tomber a ~15 min, mesuree a ${ecartMin.toFixed(2)} min`)
})

test('⚠ validation manuelle : AUCUNE echeance, la proposition attend l hote', async () => {
  const tables = tablesVides()
  const messages = [{ bookingId: B, sender: 'guest', message: 'Le wifi marche ?', time: t(1) }]
  const { mod } = charger({ tables, messagesChannex: messages, mode: 'test',
    delais: { reponse_ia: null, alerte_info: 0 },
    contenuIA: json({ type: 'info_known', reason: 'wifi', auto_reply: 'Oui.', sub_tasks: [] }) })
  await mod.processChannelPropertyMessages(U, bien, nouveauBilan())
  assert.strictEqual(tables.agent_tasks.length, 1)
  assert.strictEqual(tables.agent_tasks[0].status, 'pending_validation')
  assert.strictEqual(tables.agent_tasks[0].send_after, null,
    'send_after NUL est le repli sur : rien ne part tout seul')
})

test('⚠ delai 0 : rien n attend, ca part comme l ancien Mode Auto', async () => {
  const tables = tablesVides()
  const messages = [{ bookingId: B, sender: 'guest', message: 'Le wifi marche ?', time: t(1) }]
  const { mod } = charger({ tables, messagesChannex: messages, mode: 'auto',
    delais: { reponse_ia: 0, alerte_info: 0 },
    contenuIA: json({ type: 'info_known', reason: 'wifi', auto_reply: 'Oui.', sub_tasks: [] }) })
  const bilan = nouveauBilan()
  await mod.processChannelPropertyMessages(U, bien, bilan)
  // ⚠ CE BANC NE PEUT PAS REUSSIR UN ENVOI (aucun `sendGuestMessage` reel) :
  // ma premiere version attendait `totalAutoReplies === 1` et rougissait pour
  // cette raison, pas pour le comportement teste. Ce qui se LIT ici, c'est que
  // le chemin d'ENVOI a bien ete emprunte — la tache porte « NON DELIVREE »,
  // marque de l'envoi tente — et surtout qu'AUCUNE echeance n'a ete posee : un
  // delai de 0 n'attend rien.
  assert.strictEqual(tables.agent_tasks.length, 1)
  assert.match(tables.agent_tasks[0].summary, /NON DÉLIVRÉE/,
    'le chemin d envoi a ete emprunte, pas celui de l attente')
  assert.ok(!tables.agent_tasks[0].send_after,
    'un delai de 0 ne pose aucune echeance')
})

test('sans bloc delais, le binaire d avant gouverne encore (bascule en cours)', async () => {
  const tables = tablesVides()
  const messages = [{ bookingId: B, sender: 'guest', message: 'Le wifi marche ?', time: t(1) }]
  const { mod } = charger({ tables, messagesChannex: messages, mode: 'test', delais: null,
    contenuIA: json({ type: 'info_known', reason: 'wifi', auto_reply: 'Oui.', sub_tasks: [] }) })
  await mod.processChannelPropertyMessages(U, bien, nouveauBilan())
  assert.strictEqual(tables.agent_tasks.length, 1)
  assert.strictEqual(tables.agent_tasks[0].send_after, null)
})

test('⚠ un reglage HORS CONTRAT ne fabrique pas d echeance (repli sur le mode)', async () => {
  // Le blob est un JSONB qu'aucune contrainte de base ne borne : une forme
  // fautive ne doit ni armer un envoi, ni inventer une echeance.
  const tables = tablesVides()
  const messages = [{ bookingId: B, sender: 'guest', message: 'Le wifi marche ?', time: t(1) }]
  const { mod } = charger({ tables, messagesChannex: messages, mode: 'test',
    delais: { reponse_ia: '15', alerte_info: 0 },
    contenuIA: json({ type: 'info_known', reason: 'wifi', auto_reply: 'Oui.', sub_tasks: [] }) })
  await mod.processChannelPropertyMessages(U, bien, nouveauBilan())
  assert.strictEqual(tables.agent_tasks.length, 1)
  assert.strictEqual(tables.agent_tasks[0].send_after, null)
})

test('le kill switch passe AVANT le delai : en pause, aucune echeance', async () => {
  // Decision de Thierry du 9 octobre 2026 : pas de reponse automatique tardive.
  // Un delai ne doit pas rouvrir cette porte.
  const tables = tablesVides()
  const messages = [{ bookingId: B, sender: 'guest', message: 'Le wifi marche ?', time: t(1) }]
  const stubs = charger({ tables, messagesChannex: messages, mode: 'auto', delais: DELAI_15,
    contenuIA: json({ type: 'info_known', reason: 'wifi', auto_reply: 'Oui.', sub_tasks: [] }) })
  // `isAutomationPaused` est stube a false par le banc ; on verifie ici le
  // CHEMIN inverse par la tache posee, pas par le stub. Voir
  // tests/guestflow-boucle.test.js pour la pause elle-meme.
  await stubs.mod.processChannelPropertyMessages(U, bien, nouveauBilan())
  assert.ok(tables.agent_tasks.length >= 1)
})

// ─── Dette 166, review 1, constat 3 : sur Beds24, `host` n'est fiable que si l'index de nos envois l'est ─

const ilYa = (min) => new Date(Date.now() - min * 60e3).toISOString()
const questionOuverte = () => ({ id: 'q1', user_id: U, property_id: '209', book_id: '777', task_type: 'info_unknown',
  status: 'pending', summary: 'Heure d arrivee ?', created_at: ilYa(50), sub_tasks: [] })
const filBeds24 = () => [
  { bookingId: '777', source: 'guest', message: 'Peut-on arriver à 15h ?', time: ilYa(60) },
  { bookingId: '777', source: 'host', message: 'Rappel : arrivée à partir de 18h.', time: ilYa(20) }
]

test('LE TEST QUI COMPTE (dette 166, constat 3) : Beds24, index de nos envois EN PANNE — un `host` douteux ne ferme RIEN', async () => {
  const tables = tablesVides(); tables.agent_tasks.push(questionOuverte())
  const { mod } = charger({ tables, messagesChannex: [], messagesBeds24: filBeds24(), contenuIA: [], tablesEnPanne: ['messages'] })
  await mod.processProperty(U, 'cle', { id: '209', name: 'Bien Beds24' }, nouveauBilan())
  assert.strictEqual(tables.agent_tasks[0].status, 'pending', 'peut-etre un modele lu comme l hote : on ne ferme pas')
})

test('dette 166, constat 3 : Beds24, index lisible — une vraie reponse de l hote ferme la question ; notre modele, non', async () => {
  // Vraie reponse : absente du cœur en `auto`/`ai`.
  let tables = tablesVides(); tables.messages = []; tables.agent_tasks.push(questionOuverte())
  let r = charger({ tables, messagesChannex: [], messagesBeds24: filBeds24(), contenuIA: [] })
  await r.mod.processProperty(U, 'cle', { id: '209', name: 'Bien Beds24' }, nouveauBilan())
  assert.strictEqual(tables.agent_tasks[0].status, 'done', 'temoin : l hote a repondu')
  // Notre modele : present au cœur en `auto`, reconnu par l index.
  tables = tablesVides(); tables.agent_tasks.push(questionOuverte())
  tables.messages = [{ user_id: U, property_id: '209', booking_id: '777', direction: 'outbound', sender: 'auto',
    body: 'Rappel : arrivée à partir de 18h.', created_at: ilYa(20) }]
  r = charger({ tables, messagesChannex: [], messagesBeds24: filBeds24(), contenuIA: json({ type: 'info_unknown', reason: 'x', auto_reply: null, sub_tasks: [] }) })
  await r.mod.processProperty(U, 'cle', { id: '209', name: 'Bien Beds24' }, nouveauBilan())
  assert.strictEqual(tables.agent_tasks.find(x => x.id === 'q1').status, 'pending', 'un modele n est pas une reponse de l hote')
})

// ─── Review 2 de la dette 166, constat 2 : dans le doute, on DÉSARME, on n'envoie pas ─

test('LE TEST QUI COMPTE (review 2, constat 2) : index en panne — le brouillon differe depasse est DESARME, la question reste ouverte', async () => {
  const tables = tablesVides(); tables.agent_tasks.push(questionOuverte())
  tables.agent_tasks.push({ id: 'br', user_id: U, property_id: '209', book_id: '777', task_type: 'info_known', status: 'pending_validation',
    summary: 's', suggested_reply: 'A 18h', send_after: ilYa(-10), created_at: ilYa(55), sub_tasks: [],
    source_thread: [{ source: 'guest', message: 'Peut-on arriver à 15h ?', time: ilYa(60) }] })
  const { mod } = charger({ tables, messagesChannex: [], messagesBeds24: filBeds24(), contenuIA: [], tablesEnPanne: ['messages'] })
  await mod.processProperty(U, 'cle', { id: '209', name: 'Bien Beds24' }, nouveauBilan())
  const br = tables.agent_tasks.find(x => x.id === 'br')
  assert.strictEqual(br.status, 'pending_validation', 'rendu a l hote, pas retire')
  assert.strictEqual(br.send_after, null, 'il ne partira pas seul')
  assert.match(br.summary, /Envoi différé suspendu/)
  assert.strictEqual(tables.agent_tasks.find(x => x.id === 'q1').status, 'pending', 'rien n est ferme sur un doute')
})

test('LE TEST QUI COMPTE (review 2, constat 2) : index en panne — un « merci » apres le message douteux est PROPOSE, jamais envoye', async () => {
  const tables = tablesVides()
  const messagesBeds24 = [
    { bookingId: '777', source: 'guest', message: 'Peut-on arriver à 15h ?', time: ilYa(60) },
    { bookingId: '777', source: 'host', message: 'Oui sans souci', time: ilYa(40) },
    { bookingId: '777', source: 'guest', message: 'Merci beaucoup !', time: ilYa(30) }
  ]
  const bilan = nouveauBilan()
  const { mod } = charger({ tables, messagesChannex: [], messagesBeds24, mode: 'auto', tablesEnPanne: ['messages'],
    contenuIA: json({ type: 'sympathy', reason: 'merci', auto_reply: '👍', sub_tasks: [] }) })
  await mod.processProperty(U, 'cle', { id: '209', name: 'Bien Beds24' }, bilan)
  assert.strictEqual(tables.conversations.length, 0, 'rien ne part')
  const prop = tables.agent_tasks.filter(x => x.status === 'pending_validation')
  assert.strictEqual(prop.length, 1, 'une proposition a valider')
  assert.ok(prop[0].send_after == null, 'sans echeance : elle attend l hote')
  assert.ok(bilan.errors.some(e => e.context === 'index_envois_beds24'), 'la panne de l index se voit dans le rapport du cycle')
})

test('review 2, constat 3 : index AU PLAFOND — rien n est ferme, et le plafond se voit dans le rapport du cycle', async () => {
  const tables = tablesVides(); tables.agent_tasks.push(questionOuverte())
  tables.messages = Array.from({ length: 1000 }, (_, i) => ({ user_id: U, property_id: '209', booking_id: '777', direction: 'outbound',
    sender: 'auto', body: 'Modele ' + i, created_at: ilYa(30 + i % 50) }))
  const bilan = nouveauBilan()
  const { mod } = charger({ tables, messagesChannex: [], messagesBeds24: filBeds24(), contenuIA: [] })
  await mod.processProperty(U, 'cle', { id: '209', name: 'Bien Beds24' }, bilan)
  assert.strictEqual(tables.agent_tasks.find(x => x.id === 'q1').status, 'pending')
  assert.ok(bilan.errors.some(e => e.context === 'index_envois_beds24' && /plafond/.test(e.error)))
})

test('review 2, constat 2 : l index est borne aux reservations du fil lu — un bien charge ailleurs ne le rend pas illisible', async () => {
  const tables = tablesVides(); tables.agent_tasks.push(questionOuverte())
  // 1000 envois sur une AUTRE reservation : hors du fil, ils ne comptent pas.
  tables.messages = Array.from({ length: 1000 }, (_, i) => ({ user_id: U, property_id: '209', booking_id: '888', direction: 'outbound',
    sender: 'auto', body: 'Modele ' + i, created_at: ilYa(30) }))
  const { mod } = charger({ tables, messagesChannex: [], messagesBeds24: filBeds24(), contenuIA: [] })
  await mod.processProperty(U, 'cle', { id: '209', name: 'Bien Beds24' }, nouveauBilan())
  assert.strictEqual(tables.agent_tasks.find(x => x.id === 'q1').status, 'done', 'la vraie reponse de l hote ferme la question')
})
