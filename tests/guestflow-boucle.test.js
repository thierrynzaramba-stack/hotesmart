// tests/guestflow-boucle.test.js — incident du 8 octobre 2026 : l'agent
// GuestFlow reclassait 4 fils a CHAQUE cycle (48 appels IA par heure) jusqu'a
// epuiser le credit Anthropic, puis ecrivait un incident par appel en echec.
//   - une trace apres CHAQUE appel IA (pause, reponse vide, tache existante) :
//     pas de reclassement sans nouveau message du voyageur ;
//   - au plus PLAFOND_JOUR appels par fil sur 24 h (6 depuis la dette 146), avec un incident par fil et par jour ;
//   - un delai croissant apres un echec (jamais rejoue a chaque cycle) ;
//   - un seul incident api_credit par heure.
process.env.SUPABASE_URL = process.env.SUPABASE_URL || 'http://localhost:54321'
process.env.SUPABASE_SERVICE_KEY = process.env.SUPABASE_SERVICE_KEY || 'test-key'
process.env.CLAUDE_API_KEY = process.env.CLAUDE_API_KEY || 'cle-test'

const test = require('node:test')
const assert = require('node:assert')

function fakeSupabase (tables, tablesEnPanne = [], insertsMenteurs = [], { insertsRefuses = [], relecturesEnPanne = [], avantUpdate = null } = {}) {
  const refusRestants = new Set(insertsRefuses)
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
              // Un insert REFUSE une fois, sans ligne (review 2 du correctif 429, constat 2).
              if (refusRestants.has(table)) { refusRestants.delete(table); return res({ data: null, error: { message: 'insert refuse' } }) }
              // La cle primaire, quand l'appelant la pose : Postgres refuse le doublon.
              if (q.charge && q.charge.id && (tables[table] || []).some(r => r.id === q.charge.id)) {
                return res({ data: null, error: { code: '23505', message: 'duplicate key value violates unique constraint' } })
              }
              (tables[table] = tables[table] || []).push({ created_at: new Date().toISOString(), ...q.charge })
              // Un insert ENTRE en base dont la reponse se perd : la ligne est
              // la, l'appelant lit une erreur (review 1 du correctif 429, constat 5).
              if (insertsMenteurs.includes(table)) return res({ data: null, error: { message: 'reponse perdue' } })
              return res({ data: null, error: null })
            }
            if (q.mode === 'update') {
              // Le sol bouge ICI si un test le demande (un clic, le claim de la
              // passe differee), puis le filtre s'applique : comme Postgres sur
              // un update conditionnel (review 1 de la dette 166, constat 5).
              if (avantUpdate) avantUpdate(table, tables)
              q.filtres.reduce(filtre, tables[table] || []).forEach(r => Object.assign(r, q.charge))
              return res({ data: null, error: null })
            }
            // Une relecture par identifiant en panne (review 2, constat 1).
            if (relecturesEnPanne.includes(table) && q.filtres.some(f => f.col === 'id')) {
              return res({ data: null, error: { message: 'relecture en panne' } })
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

function charger ({ tables, messages, reponse, mode = 'test', pause = false, envoi = { ok: true, canal: 'ota' }, insertsMenteurs = [], refusOta = [], insertsRefuses = [], relecturesEnPanne = [], avantUpdate = null, relire = null }) {
  const appelsIA = []; const incidents = []; const alertes = []
  const anthropic = { messages: { create: async (req) => {
    appelsIA.push(req)
    if (reponse instanceof Error) throw reponse
    return { model: 'claude-sonnet-5-5', content: [{ type: 'text', text: JSON.stringify(reponse) }] }
  } } }
  const stubs = {
    '../lib/cron-shared': { supabase: fakeSupabase(tables, [], insertsMenteurs, { insertsRefuses, relecturesEnPanne, avantUpdate }), anthropic, getPropertyMode: async () => mode, lireReglagesDuBien: async () => ({ mode: mode, delais: null }),
      isAutomationPaused: async () => pause, getSignatureForKey: () => '', SENDVIABEDS24_ENABLED: false },
    '../lib/cron-beds24': { fetchMessages: async () => [], fetchBookingsHistory: async () => [] },
    '../lib/alert-notify': { sendAlertNotifications: async (a) => { alertes.push(a) } },
    '../lib/cron-messages': { sendGuestMessage: async () => envoi },
    '../lib/record-message': { recordMessage: async () => ({ ok: true }) },
    '../lib/cles-migrees': { estCleMigree: async () => false },
    '../lib/founder-notify': { reportIncident: async (type, o) => { incidents.push({ type, ...o }); (tables.automation_incidents = tables.automation_incidents || []).push({ type, 'detail->>booking_id': o.detail && o.detail.booking_id, created_at: new Date().toISOString() }) } },
    // Le fournisseur comme en production depuis la dette 129 : chaque message
    // porte son fil ; la relecture (dette 169) ne trouve rien de neuf, sauf si
    // un test la scenarise (`relire`) ; la lecture se filtre par reservation.
    '../lib/channels': { getProvider: () => {
      const lecteur = async (ctx) => (relire && relire.messages ? relire.messages() : messages)
        .map(m => ({ threadId: 'fil-' + m.bookingId, ...m }))
        .filter(m => !ctx || ctx.bookingId == null || String(m.bookingId) === String(ctx.bookingId))
      return {
        getPropertyMessages: lecteur,
        relireFil: async (ctx, o) => {
          if (relire) relire.appels.push({ ctx, ...o })
          if (relire && relire.reponse) return relire.reponse(ctx, o)
          return { ok: true, complet: true, lus: 0, ecrits: 0 }
        },
        syncMessages: async () => {}, syncBookings: async () => {}
      }
    } },
    // Le compteur des refus « trop de requetes » : capture, sans base.
    '../lib/envoi-ota': { noterRefusOta: async (o) => { refusOta.push(o) } },
  }
  for (const m of ['../lib/cron-classify', '../lib/guestflow-garde', '../lib/cron-messages']) delete require.cache[require.resolve(m)]
  for (const [k, ex] of Object.entries(stubs)) { const c = require.resolve(k); require.cache[c] = { id: c, filename: c, loaded: true, exports: ex } }
  const mod = require('../lib/cron-classify')
  return { mod, appelsIA, incidents, alertes }
}

const U = 'user-1', P = 'prop-1', B = 'booking-1'
const bien = { id: P, name: 'Ofuro Futari', provider: 'channex' }
const recent = (min) => new Date(Date.now() - min * 60e3).toISOString()
// Autant d'appels réussis que le plafond, dans les 24 h : 3 jusqu'à la dette
// 146, 6 depuis. Les tests SUIVENT la constante au lieu de la recopier — c'est
// la recopie (`[300, 200, 100]`) qui les a fait rougir au changement.
// Toujours dans le passé et dans les 24 h, quel que soit le plafond (review de
// la dette 146, constat 7 : `300 - k * 40` passait dans le futur dès 9).
const minutesAuPlafond = () => Array.from({ length: require('../lib/guestflow-garde').PLAFOND_JOUR }, (_, k) => 60 + k * 20)
const tables = () => ({ knowledge: [], bookings_snapshot: [], conversations: [], agent_tasks: [], agent_prompting: [], guestflow_appels_ia: [], automation_incidents: [] })
const bilan = () => ({ totalMessages: 0, totalTasks: 0, totalAutoReplies: 0, errors: [], properties: [] })
const fil = (min = 30) => [{ bookingId: B, sender: 'guest', message: 'Merci pour tout !', time: recent(min) }]
const deuxCycles = async (o) => {
  const t = o.tables || tables()
  const refusOta = []
  const a = charger({ ...o, tables: t, refusOta }); await a.mod.processChannelPropertyMessages(U, bien, bilan())
  const b = charger({ ...o, tables: t, refusOta }); await b.mod.processChannelPropertyMessages(U, bien, bilan())
  return { t, refusOta, premier: a.appelsIA.length, second: b.appelsIA.length, incidents: [...a.incidents, ...b.incidents] }
}

test('LE TEST QUI COMPTE (vecu, Ofuro Futari en pause) : un bien en pause — UN appel, une trace, et plus rien au cycle suivant', async () => {
  const r = await deuxCycles({ messages: fil(), mode: 'auto', pause: true, reponse: { type: 'sympathy', reason: 'merci', auto_reply: 'Avec plaisir !', sub_tasks: [] } })
  assert.deepStrictEqual([r.premier, r.second], [1, 0])
  // Decision de Thierry du 9 octobre : une tache VISIBLE « reçu pendant la
  // pause », jamais de reponse automatique (ni maintenant ni a la reprise).
  const visibles = r.t.agent_tasks.filter(x => x.status === 'pending')
  assert.strictEqual(visibles.length, 1)
  assert.match(visibles[0].summary, /^Reçu pendant la pause/)
  assert.strictEqual(visibles[0].sub_tasks[0].suggested_reply, 'Avec plaisir !', 'la reponse proposee jointe en note')
  assert.strictEqual(r.t.conversations.length, 0, 'rien n est parti')
})

test('LE TEST QUI COMPTE : une reponse automatique VIDE — une trace, pas de reclassement', async () => {
  const r = await deuxCycles({ messages: fil(), reponse: { type: 'sympathy', reason: 'rien a dire', auto_reply: null, sub_tasks: [] } })
  assert.deepStrictEqual([r.premier, r.second], [1, 0])
})

test('LE TEST QUI COMPTE : une proposition du meme type attend deja (Mode Test) — une trace, pas de reclassement', async () => {
  const t = tables()
  // « pending » (une proposition « pending_validation » serait remplacee avant l'appel : ce n'est pas le cas fautif).
  t.agent_tasks.push({ user_id: U, property_id: P, book_id: B, task_type: 'sympathy', status: 'pending', guest_message: 'autre lot', created_at: recent(120) })
  const r = await deuxCycles({ tables: t, messages: fil(), reponse: { type: 'sympathy', reason: 'merci', auto_reply: 'Avec plaisir !', sub_tasks: [] } })
  assert.deepStrictEqual([r.premier, r.second], [1, 0])
})

test('un NOUVEAU message du voyageur rouvre le fil : la trace ne fait pas taire l agent pour toujours', async () => {
  const t = tables()
  const r = await deuxCycles({ tables: t, messages: fil(30), mode: 'auto', pause: true, reponse: { type: 'sympathy', reason: 'merci', auto_reply: 'Ok', sub_tasks: [] } })
  assert.strictEqual(r.second, 0)
  const c = charger({ tables: t, messages: [...fil(30), { bookingId: B, sender: 'guest', message: 'Il y a une fuite sous l évier !', time: new Date(Date.now() + 60e3).toISOString() }],
    mode: 'auto', pause: true, reponse: { type: 'intervention', reason: 'fuite', auto_reply: null, sub_tasks: [] } })
  await c.mod.processChannelPropertyMessages(U, bien, bilan())
  assert.strictEqual(c.appelsIA.length, 1)
  assert.ok(t.agent_tasks.some(x => x.task_type === 'intervention' && x.status === 'pending'), 'en pause, l intervention arrive quand meme a l hote')
})

test('LE TEST QUI COMPTE : un ECHEC de l IA (credit coupe) n est pas rejoue au cycle suivant — delai croissant, journalise', async () => {
  const credit = Object.assign(new Error('400 Your credit balance is too low to access the Anthropic API.'), { status: 400 })
  const r = await deuxCycles({ messages: fil(), reponse: credit })
  assert.deepStrictEqual([r.premier, r.second], [1, 0], 'le second cycle attend')
  assert.deepStrictEqual(r.t.guestflow_appels_ia.map(x => x.ok), [false])
  // Le delai passe (5 min apres un echec), un essai repart.
  r.t.guestflow_appels_ia[0].created_at = recent(6)
  const c = charger({ tables: r.t, messages: fil(), reponse: credit })
  await c.mod.processChannelPropertyMessages(U, bien, bilan())
  assert.strictEqual(c.appelsIA.length, 1)
})

test('LE TEST QUI COMPTE : au plus PLAFOND_JOUR appels par fil sur 24 h — au-dela, aucun appel, et UN incident par fil et par jour', async () => {
  const t = tables()
  for (const m of minutesAuPlafond()) t.guestflow_appels_ia.push({ user_id: U, booking_id: B, ok: true, created_at: recent(m) })
  const r = await deuxCycles({ tables: t, messages: fil(5), reponse: { type: 'info_unknown', reason: 'x', auto_reply: null, sub_tasks: [] } })
  assert.deepStrictEqual([r.premier, r.second], [0, 0])
  assert.deepStrictEqual(r.incidents.map(i => i.type), ['guestflow_plafond'], 'un seul incident sur deux cycles')
  assert.strictEqual(r.incidents[0].detail.booking_id, B)
  // Revue de ecce019 (B2) : le message ne disparait pas — une tache VISIBLE, une seule.
  const visibles = r.t.agent_tasks.filter(x => x.status === 'pending')
  assert.strictEqual(visibles.length, 1)
  assert.match(visibles[0].summary, /L’agent IA s’est arrêté sur ce fil/)
})

test('LE TEST QUI COMPTE (vecu du 26 octobre, Ofuro Futari) : au plafond, un bien EN PAUSE n est pas signale — mais le plafond et la tache restent', async () => {
  // ⚠ L'ALERTE DISAIT A L'HOTE CE QU'IL FAIT DEJA. « Il s'arrete sur ce fil,
  // repondez au voyageur a la main » : en pause volontaire, le kill switch
  // coupe TOUT l'automatique sortant, donc l'hote repond a la main a chaque
  // message, par definition. L'incident ne lui apprenait rien et le reveillait
  // sur un bien qu'il avait fait taire exprès — Ofuro Futari, en pause depuis
  // le 6 octobre 2026.
  const t = tables()
  for (const m of minutesAuPlafond()) t.guestflow_appels_ia.push({ user_id: U, booking_id: B, ok: true, created_at: recent(m) })
  const r = await deuxCycles({ tables: t, messages: fil(5), mode: 'auto', pause: true,
    reponse: { type: 'info_unknown', reason: 'x', auto_reply: null, sub_tasks: [] } })
  // Ce qui NE change pas : le plafond mord (aucun appel de plus)…
  assert.deepStrictEqual([r.premier, r.second], [0, 0], 'le plafond s applique en pause comme ailleurs')
  // …et le message reste VISIBLE pour l'hote. Un message de voyageur ne
  // disparait jamais parce qu'un bien est en pause.
  const visibles = r.t.agent_tasks.filter(x => x.status === 'pending')
  assert.strictEqual(visibles.length, 1)
  assert.match(visibles[0].summary, /L’agent IA s’est arrêté sur ce fil/)
  // Ce qui change : plus de reveil.
  assert.deepStrictEqual(r.incidents.map(i => i.type), [],
    'un bien en pause volontaire ne doit plus declencher d incident de plafond')
})

test('LA LECTURE DE LA PAUSE EST PARESSEUSE : rien n est lu quand le plafond n est pas atteint', async () => {
  // ⚠ `isAutomationPaused` fait une lecture Supabase par appel, sans cache. La
  // consulter a chaque cycle pour chaque fil ajouterait une requete par fil
  // pour une information qui ne sert QU'AU moment de signaler. Le parametre est
  // donc une fonction, et ce test garde ce contrat — sinon la prochaine main
  // passera un booleen, et la requete reviendra sans que rien ne le dise.
  // ⚠ ET CE TEST A D'ABORD ETE UN FAUX VERT, garde ici parce que la forme se
  // rejouera : sa premiere version n'asserait que « 0 lecture sous le plafond »,
  // et elle passait contre le code d'AVANT — ou le parametre n'existait pas,
  // donc le compteur restait a zero pour une raison qui n'etait pas la sienne.
  // Un test de parcimonie doit prouver les DEUX moities : qu'on ne lit pas
  // quand il ne faut pas, ET qu'on lit quand il faut.
  const { peutAppeler } = require('../lib/guestflow-garde')
  const journal = (lignes) => ({ from: () => { const q = { select: () => q, eq: () => q, gte: () => q, order: () => q, limit: () => Promise.resolve({ data: lignes, error: null }) }; return q } })
  const plein = minutesAuPlafond().map(m => ({ ok: true, created_at: recent(m) }))

  // Moitie 1 — sous le plafond : aucune lecture.
  let sous = 0
  const a = await peutAppeler(journal([]), { userId: U, propertyId: P, bookingId: B,
    signaler: async () => {}, enPause: async () => { sous++; return true } })
  assert.strictEqual(a.ok, true, 'journal vide : l appel est permis')
  assert.strictEqual(sous, 0, 'la pause ne doit PAS etre lue quand le plafond n est pas atteint')

  // Moitie 2 — AU plafond : lue, et une seule fois. C'est elle qui rougit
  // contre le code d'avant.
  let au = 0
  const b = await peutAppeler(journal(plein), { userId: U, propertyId: P, bookingId: B,
    signaler: async () => { assert.fail('un bien en pause ne doit pas etre signale') },
    enPause: async () => { au++; return true } })
  assert.strictEqual(b.ok, false, 'au plafond, aucun appel')
  assert.strictEqual(b.motif, 'plafond')
  assert.strictEqual(au, 1, 'au plafond, la pause est lue — exactement une fois')
})

test('le journal dit le modele REELLEMENT utilise', async () => {
  const r = await deuxCycles({ messages: fil(), reponse: { type: 'info_unknown', reason: 'x', auto_reply: null, sub_tasks: [] } })
  assert.deepStrictEqual(r.t.guestflow_appels_ia.map(x => [x.ok, x.modele]), [[true, 'claude-sonnet-5-5']])
})

test('garde-fou pur : le delai double a chaque echec, plafonne a 6 h ; un succes remet a zero', () => {
  const G = require('../lib/guestflow-garde')
  assert.deepStrictEqual([1, 2, 3, 4].map(G.delaiApresEchecs).map(ms => ms / 60e3), [5, 10, 20, 40])
  assert.strictEqual(G.delaiApresEchecs(20), G.DELAI_MAX_MS)
  const now = Date.now()
  assert.strictEqual(G.decider([{ ok: false, created_at: new Date(now - 60e3).toISOString() }], now).motif, 'attente_echec')
  assert.deepStrictEqual(G.decider([{ ok: true, created_at: new Date(now - 60e3).toISOString() }, { ok: false, created_at: new Date(now - 120e3).toISOString() }], now), { ok: true })
})

test('garde-fou : journal ABSENT (migration en retard) — l agent tourne et le dit UNE fois ; autre panne — aucun appel ce cycle', async () => {
  const G = require('../lib/guestflow-garde')
  const absent = { from: () => ({ select () { return this }, eq () { return this }, gte () { return this }, order () { return this }, limit: async () => ({ data: null, error: { message: 'relation "public.guestflow_appels_ia" does not exist' } }) }) }
  const res = { errors: [] }
  assert.strictEqual((await G.peutAppeler(absent, { userId: U, propertyId: P, bookingId: B, results: res })).ok, true)
  await G.peutAppeler(absent, { userId: U, propertyId: P, bookingId: 'b2', results: res })
  assert.strictEqual(res.errors.filter(e => e.context === 'guestflow_journal_absent').length, 1)
  const panne = { from: () => ({ select () { return this }, eq () { return this }, gte () { return this }, order () { return this }, limit: async () => ({ data: null, error: { message: 'connexion perdue' } }) }) }
  assert.deepStrictEqual(await G.peutAppeler(panne, { userId: U, propertyId: P, bookingId: B, results: { errors: [] } }), { ok: false, motif: 'lecture' })
})

test('revue de ecce019 (B2) : au plafond, un message de plus (« une fuite ! ») devient une tache VISIBLE et l hote est ALERTE ; les echecs ne comptent pas', async () => {
  const t = tables()
  for (const m of minutesAuPlafond()) t.guestflow_appels_ia.push({ user_id: U, booking_id: B, ok: true, created_at: recent(m) })
  const c = charger({ tables: t, messages: [{ bookingId: B, sender: 'guest', message: 'Il y a une fuite d eau !', time: recent(2) }], reponse: { type: 'intervention', reason: 'x', auto_reply: null, sub_tasks: [] } })
  await c.mod.processChannelPropertyMessages(U, bien, bilan())
  assert.strictEqual(c.appelsIA.length, 0)
  assert.strictEqual(t.agent_tasks.filter(x => x.status === 'pending').length, 1)
  assert.strictEqual(c.alertes.length, 1, 'l hote est alerte')
  const G = require('../lib/guestflow-garde')
  const now = Date.now()
  const echecs = [1, 2, 3, 4].map(k => ({ ok: false, created_at: new Date(now - k * 3600e3).toISOString() }))
  assert.deepStrictEqual(G.decider(echecs, now), { ok: true }, '4 echecs vieux de plus de 6 h : pas de plafond, delai ecoule')
})

test('revue de ecce019 (B1) : un envoi en ECHEC en Mode Auto devient une proposition VISIBLE a renvoyer, et l incident part des le 1er echec', async () => {
  const r = await deuxCycles({ messages: fil(), mode: 'auto', envoi: { ok: false, error: 'HTTP 503' }, reponse: { type: 'sympathy', reason: 'merci', auto_reply: 'Avec plaisir !', sub_tasks: [] } })
  assert.deepStrictEqual([r.premier, r.second], [1, 0], 'pas de reclassement a chaque cycle')
  const p = r.t.agent_tasks.find(x => x.status === 'pending_validation')
  assert.ok(p, 'visible pour l hote')
  assert.strictEqual(p.suggested_reply, 'Avec plaisir !')
  assert.match(p.summary, /NON DÉLIVRÉE \(HTTP 503\)/)
  const inc = r.incidents.find(i => i.type === 'send_failure')
  assert.ok(inc && inc.threshold === 1)
})

test('revue de ecce019 (B3) : sous le plafond, une proposition en attente n est PAS ecartee (rien ne la remplacerait)', async () => {
  const t = tables()
  for (const m of minutesAuPlafond()) t.guestflow_appels_ia.push({ user_id: U, booking_id: B, ok: true, created_at: recent(m) })
  t.agent_tasks.push({ id: 'prop-1', user_id: U, property_id: P, book_id: B, task_type: 'sympathy', status: 'pending_validation', guest_message: 'ancien lot', created_at: recent(200) })
  const c = charger({ tables: t, messages: fil(5), reponse: { type: 'sympathy', reason: 'x', auto_reply: 'ok', sub_tasks: [] } })
  await c.mod.processChannelPropertyMessages(U, bien, bilan())
  assert.strictEqual(t.agent_tasks.find(x => x.id === 'prop-1').status, 'pending_validation')
})

test('revue de ecce019 : la trace est DATEE du dernier message du lot — un message ecrit pendant l appel IA rouvre le fil', async () => {
  const t = tables()
  const c = charger({ tables: t, messages: fil(30), reponse: { type: 'sympathy', reason: 'merci', auto_reply: null, sub_tasks: [] } })
  await c.mod.processChannelPropertyMessages(U, bien, bilan())
  const trace = t.agent_tasks.find(x => x.status === 'ignored')
  assert.ok(Math.abs(Date.parse(trace.created_at) - (Date.now() - 30 * 60e3)) < 5000, 'datee du dernier message du lot (il y a 30 min), pas de l insertion')
  // Un message ecrit 1 min APRES le lot (pendant l'appel) : le fil se rouvre.
  const d = charger({ tables: t, messages: [...fil(30), { bookingId: B, sender: 'guest', message: 'Et le parking ?', time: recent(29) }], reponse: { type: 'info_unknown', reason: 'x', auto_reply: null, sub_tasks: [] } })
  await d.mod.processChannelPropertyMessages(U, bien, bilan())
  assert.strictEqual(d.appelsIA.length, 1)
})

test('decision du 9 octobre : en pause, un 2e message met a jour LA tache « reçu pendant la pause » (une seule) ; sans reponse proposee aussi', async () => {
  const t = tables()
  const r = await deuxCycles({ tables: t, messages: fil(30), mode: 'auto', pause: true, reponse: { type: 'sympathy', reason: 'merci', auto_reply: null, sub_tasks: [] } })
  assert.deepStrictEqual([r.premier, r.second], [1, 0])
  assert.strictEqual(t.agent_tasks.filter(x => x.status === 'pending').length, 1, 'meme sans reponse proposee, visible')
  const c = charger({ tables: t, messages: [...fil(30), { bookingId: B, sender: 'guest', message: 'Encore merci !', time: recent(10) }], mode: 'auto', pause: true, reponse: { type: 'sympathy', reason: 'merci', auto_reply: 'Avec plaisir', sub_tasks: [] } })
  await c.mod.processChannelPropertyMessages(U, bien, bilan())
  const visibles = t.agent_tasks.filter(x => x.status === 'pending')
  assert.strictEqual(visibles.length, 1, 'une seule tache par lot')
  assert.match(visibles[0].guest_message, /Encore merci/)
  assert.strictEqual(visibles[0].task_type, 'info_unknown', 'affichee comme information, pas « Intervention requise »')
  assert.match(visibles[0].sub_tasks[0].question, /Encore merci/, 'la note suit le lot (revue de ad4a21b)')
  assert.strictEqual(visibles[0].sub_tasks[0].suggested_reply, 'Avec plaisir')
  // Revue de ad4a21b : au cycle SUIVANT, plus aucun appel IA.
  const d = charger({ tables: t, messages: [...fil(30), { bookingId: B, sender: 'guest', message: 'Encore merci !', time: recent(10) }], mode: 'auto', pause: true, reponse: { type: 'sympathy', reason: 'merci', auto_reply: 'Avec plaisir', sub_tasks: [] } })
  await d.mod.processChannelPropertyMessages(U, bien, bilan())
  assert.strictEqual(d.appelsIA.length, 0)
  // La tache de pause est DATEE du lot, pas de l'insertion.
  assert.ok(Date.parse(visibles[0].created_at) < Date.now() - 20 * 60e3)
})

test('LE TEST QUI COMPTE (revue de ad4a21b) : l hote repond entre deux messages recus en pause — une NOUVELLE tache, l ancienne intacte, et aucun appel au cycle suivant', async () => {
  const t = tables()
  const M1 = { bookingId: B, sender: 'guest', message: 'Merci pour l accueil', time: recent(60) }
  const H = { bookingId: B, sender: 'host', message: 'Avec plaisir !', time: recent(40) }
  const M2 = { bookingId: B, sender: 'guest', message: 'Ou est le seche-cheveux ?', time: recent(20) }
  const rep = { type: 'sympathy', reason: 'x', auto_reply: 'Ok', sub_tasks: [] }
  const a = charger({ tables: t, messages: [M1], mode: 'auto', pause: true, reponse: rep })
  await a.mod.processChannelPropertyMessages(U, bien, bilan())
  const b = charger({ tables: t, messages: [M1, H, M2], mode: 'auto', pause: true, reponse: rep })
  await b.mod.processChannelPropertyMessages(U, bien, bilan())
  const ancienne = t.agent_tasks.find(x => /accueil/.test(x.guest_message))
  assert.ok(ancienne, 'la tache du lot deja repondu n est pas reecrite')
  assert.strictEqual(ancienne.status, 'done', 'et la reponse de l hote l a fermee (decision du 9 octobre)')
  const ouvertes = t.agent_tasks.filter(x => x.status === 'pending')
  assert.strictEqual(ouvertes.length, 1, 'une tache pour le nouveau lot')
  assert.match(ouvertes[0].guest_message, /seche-cheveux/)
  const c = charger({ tables: t, messages: [M1, H, M2], mode: 'auto', pause: true, reponse: rep })
  await c.mod.processChannelPropertyMessages(U, bien, bilan())
  assert.strictEqual(c.appelsIA.length, 0, 'le lot est ferme')
})

test('decision du 9 octobre : a la REPRISE, l agent repond aux deux messages ensemble, et la tache « reçu pendant la pause » se FERME', async () => {
  const t = tables()
  const M1 = { bookingId: B, sender: 'guest', message: 'Merci !', time: recent(60) }
  const M2 = { bookingId: B, sender: 'guest', message: 'Et le wifi ?', time: recent(10) }
  const a = charger({ tables: t, messages: [M1], mode: 'auto', pause: true, reponse: { type: 'sympathy', reason: 'x', auto_reply: 'Avec plaisir', sub_tasks: [] } })
  await a.mod.processChannelPropertyMessages(U, bien, bilan())
  assert.strictEqual(t.agent_tasks.filter(x => x.status === 'pending').length, 1)
  const b = charger({ tables: t, messages: [M1, M2], mode: 'auto', pause: false, reponse: { type: 'info_known', reason: 'x', auto_reply: 'Avec plaisir ! Le wifi : Bulle-5G.', sub_tasks: [] } })
  await b.mod.processChannelPropertyMessages(U, bien, bilan())
  assert.strictEqual(b.appelsIA.length, 1)
  assert.match(b.appelsIA[0].messages[0].content, /Merci ![\s\S]*Et le wifi/, 'les deux messages ensemble')
  assert.strictEqual(t.conversations.length, 1, 'la reponse est partie')
  assert.strictEqual(t.agent_tasks.filter(x => x.status === 'pending').length, 0, 'la tache de pause est fermee')
  assert.strictEqual(t.agent_tasks.filter(x => x.status === 'done').length, 1)
})

test('decision du 9 octobre : l HOTE repond (app OTA ou messagerie) — la tache « reçu pendant la pause » se ferme au cycle suivant, sans appel IA', async () => {
  const t = tables()
  const M1 = { bookingId: B, sender: 'guest', message: 'Merci !', time: recent(60) }
  const a = charger({ tables: t, messages: [M1], mode: 'auto', pause: true, reponse: { type: 'sympathy', reason: 'x', auto_reply: 'Ok', sub_tasks: [] } })
  await a.mod.processChannelPropertyMessages(U, bien, bilan())
  const b = charger({ tables: t, messages: [M1, { bookingId: B, sender: 'host', message: 'Avec plaisir !', time: recent(5) }], mode: 'auto', pause: true, reponse: { type: 'sympathy', reason: 'x', auto_reply: 'Ok', sub_tasks: [] } })
  await b.mod.processChannelPropertyMessages(U, bien, bilan())
  assert.strictEqual(b.appelsIA.length, 0)
  assert.strictEqual(t.agent_tasks.filter(x => x.status === 'pending').length, 0)
  assert.strictEqual(t.agent_tasks.filter(x => x.status === 'done').length, 1)
})

test('LE TEST QUI COMPTE (dette 146, decision de Thierry « double ») : le plafond est 6 — 5 appels reussis laissent passer, le 6e arrete', () => {
  const G = require('../lib/guestflow-garde')
  assert.strictEqual(G.PLAFOND_JOUR, 6)
  const now = Date.now()
  const reussis = (n) => Array.from({ length: n }, (_, k) => ({ ok: true, created_at: new Date(now - (k + 1) * 3600e3).toISOString() }))
  assert.deepStrictEqual(G.decider(reussis(5), now), { ok: true }, 'a 5, l agent repond encore')
  assert.strictEqual(G.decider(reussis(6), now).motif, 'plafond', 'a 6, il s arrete')
})

test('LE TEST QUI COMPTE (dette 146) : une tache d arret posee AVANT, avec l ancien texte « 3 appels », est reconnue — pas de seconde tache', async () => {
  // Sans ca, chaque fil arrete avant le changement recevrait une SECONDE tache
  // « l'agent s'est arrete » au message suivant. (L'alerte repart dans les deux
  // cas : c'est voulu, revue de ecce019, B2.) Et la tache reconnue prend le
  // texte du jour, pour ne pas dire « 3 » quand l'alerte dit « 6 ».
  const { MOTIF_ARRET_AVANT_146 } = require('../lib/guestflow/rediger')
  const t = tables()
  for (const m of minutesAuPlafond()) t.guestflow_appels_ia.push({ user_id: U, booking_id: B, ok: true, created_at: recent(m) })
  t.agent_tasks.push({ id: 'arret-ancien', user_id: U, property_id: P, book_id: B, task_type: 'info_unknown', status: 'pending',
    summary: MOTIF_ARRET_AVANT_146, guest_message: 'ancien message', created_at: recent(50) })
  const c = charger({ tables: t, messages: [{ bookingId: B, sender: 'guest', message: 'Et le parking ?', time: recent(2) }], reponse: { type: 'info_unknown', reason: 'x', auto_reply: null, sub_tasks: [] } })
  await c.mod.processChannelPropertyMessages(U, bien, bilan())
  assert.strictEqual(c.appelsIA.length, 0, 'au plafond, aucun appel')
  const enAttente = t.agent_tasks.filter(x => x.status === 'pending')
  assert.deepStrictEqual(enAttente.map(x => x.id), ['arret-ancien'], 'une seconde tache d arret a ete posee')
  assert.strictEqual(enAttente[0].guest_message, 'Et le parking ?', 'la tache existante porte le nouveau message')
  assert.match(enAttente[0].summary, new RegExp(`\\(${require('../lib/guestflow-garde').PLAFOND_JOUR} appels en 24 h\\)`), 'la tache reconnue garde l ancien chiffre')
})

test('le panneau « Réponses de l IA » dit le VRAI plafond, dans les trois langues (dette 146)', () => {
  // Le texte disait « au plus 3 réponses » ; le chiffre vit dans le code
  // (PLAFOND_JOUR) et dans le dictionnaire. Ce test les tient ensemble.
  const fs = require('node:fs'), path = require('node:path')
  const n = require('../lib/guestflow-garde').PLAFOND_JOUR
  for (const lang of ['fr', 'en', 'es']) {
    const dico = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'shared', 'i18n', lang + '.json'), 'utf8'))
    const texte = dico['messages.breaker_desc']
    assert.ok(texte, lang)
    assert.deepStrictEqual((texte.match(/\d+/g) || []).map(Number).filter(x => x !== 24), [n], `${lang} : « ${texte} »`)
  }
})

// ─── Refus « trop de requetes » en envoi immediat (1er decembre 2026) ───────
// Decision de Thierry : renvoyer 5 minutes plus tard. La reponse devient un
// brouillon differe ; la passe `brouillons-dus` la renvoie et compte la suite.
test('LE TEST QUI COMPTE : envoi immediat refuse en 429 — un brouillon DU dans 5 minutes, sans alerte ni « NON DÉLIVRÉE »', async () => {
  const avant = Date.now()
  const r = await deuxCycles({ messages: fil(), mode: 'auto',
    envoi: { ok: false, canal: 'ota', status: 429, error: 'http_too_many_requests', retryAfter: '20' },
    reponse: { type: 'sympathy', reason: 'merci', auto_reply: 'Avec plaisir !', sub_tasks: [] } })
  assert.deepStrictEqual([r.premier, r.second], [1, 0], 'pas de reclassement : le brouillon ferme le lot')
  const p = r.t.agent_tasks.find(x => x.status === 'pending_validation')
  assert.ok(p, 'le brouillon existe')
  assert.strictEqual(p.suggested_reply, 'Avec plaisir !')
  assert.ok(!/NON DÉLIVRÉE/.test(p.summary), `pas d echec annonce : ${p.summary}`)
  const due = Date.parse(p.send_after)
  assert.ok(due >= avant + 4 * 60e3 - 1000 && due <= Date.now() + 4 * 60e3 + 1000,
    `du au passage suivant, une minute de marge comprise : ${p.send_after}`)
  assert.strictEqual(r.incidents.filter(i => i.type === 'send_failure').length, 0, 'personne n est reveille')
  // Review 1, constat 3 : le PREMIER refus compte, sous la cle que la passe
  // `brouillons-dus` lira, et il porte la mesure du Retry-After.
  assert.ok(p.id, 'le brouillon a son identifiant')
  assert.strictEqual(r.refusOta.length, 1)
  assert.strictEqual(r.refusOta[0].templateId, `reponse-ia:${p.id}`)
  assert.strictEqual(r.refusOta[0].bookingId, B)
  assert.match(r.refusOta[0].raison, /Retry-After 20 s/)
})

test('LE TEST QUI COMPTE (review 1, constat 5) : insert entre mais reponse perdue — UN brouillon, pas de « NON DÉLIVRÉE » en plus', async () => {
  const r = await deuxCycles({ messages: fil(), mode: 'auto', insertsMenteurs: ['agent_tasks'],
    envoi: { ok: false, canal: 'ota', status: 429, error: 'http_too_many_requests' },
    reponse: { type: 'sympathy', reason: 'merci', auto_reply: 'Avec plaisir !', sub_tasks: [] } })
  const enAttente = r.t.agent_tasks.filter(x => x.status === 'pending_validation')
  assert.strictEqual(enAttente.length, 1, `une seule tache : ${enAttente.map(x => x.summary).join(' | ')}`)
  assert.ok(enAttente[0].send_after, 'c est le brouillon arme')
  assert.ok(!r.t.agent_tasks.some(x => /NON DÉLIVRÉE/.test(x.summary || '')),
    'sinon le voyageur pouvait recevoir deux reponses')
})

test('un refus qui n est PAS une limite de debit garde le chemin d avant (B1) : NON DÉLIVRÉE, sans echeance', async () => {
  const r = await deuxCycles({ messages: fil(), mode: 'auto', envoi: { ok: false, status: 422, error: 'not_supported' },
    reponse: { type: 'sympathy', reason: 'merci', auto_reply: 'Avec plaisir !', sub_tasks: [] } })
  const p = r.t.agent_tasks.find(x => x.status === 'pending_validation')
  assert.match(p.summary, /NON DÉLIVRÉE/)
  assert.ok(!p.send_after, 'aucun nouvel essai automatique')
})

test('LE TEST QUI COMPTE (review 2, constat 2) : insert du brouillon VRAIMENT refuse, relecture vide — la « NON DÉLIVRÉE » est posee, et rien n est compte', async () => {
  const t = tables()
  const refusOta = []
  const a = charger({ tables: t, refusOta, messages: fil(), mode: 'auto', insertsRefuses: ['agent_tasks'],
    envoi: { ok: false, canal: 'ota', status: 429, error: 'http_too_many_requests' },
    reponse: { type: 'sympathy', reason: 'merci', auto_reply: 'Avec plaisir !', sub_tasks: [] } })
  await a.mod.processChannelPropertyMessages(U, bien, bilan())
  const taches = t.agent_tasks.filter(x => x.status === 'pending_validation')
  assert.strictEqual(taches.length, 1, 'la reponse ne disparait pas')
  assert.match(taches[0].summary, /NON DÉLIVRÉE/)
  assert.ok(!taches[0].send_after, 'pas de nouvel essai automatique : rien n est arme')
  assert.strictEqual(refusOta.length, 0, 'aucun refus compte pour un brouillon qui n existe pas')
  assert.ok(a.incidents.some(i => i.type === 'send_failure'), 'et le fondateur est prevenu, comme avant')
})

test('LE TEST QUI COMPTE (review 2, constat 1) : insert entre mais reponse perdue, PUIS relecture en panne — une seule tache, pas d alerte', async () => {
  const t = tables()
  const refusOta = []
  const a = charger({ tables: t, refusOta, messages: fil(), mode: 'auto',
    insertsMenteurs: ['agent_tasks'], relecturesEnPanne: ['agent_tasks'],
    envoi: { ok: false, canal: 'ota', status: 429, error: 'http_too_many_requests' },
    reponse: { type: 'sympathy', reason: 'merci', auto_reply: 'Avec plaisir !', sub_tasks: [] } })
  await a.mod.processChannelPropertyMessages(U, bien, bilan())
  assert.strictEqual(t.agent_tasks.length, 1, `une seule ligne : ${t.agent_tasks.map(x => x.summary).join(' | ')}`)
  assert.ok(t.agent_tasks[0].send_after, 'c est le brouillon arme, qui partira seul')
  assert.ok(!/NON DÉLIVRÉE/.test(t.agent_tasks[0].summary || ''))
  assert.ok(!a.incidents.some(i => i.type === 'send_failure'), 'personne n est reveille pour une reponse qui va partir')
})

// ─── Dette 166 : la réponse de l'HÔTE ferme tout (spec info-manquante-reponse-hote §2 A) ─

const tacheIA = (x) => ({ id: x.id, user_id: U, property_id: P, book_id: B, sub_tasks: [], ...x })

test('LE TEST QUI COMPTE (dette 166, A1) : l hote repond — la question ouverte avant sa reponse se FERME, sans appel IA', async () => {
  const t = tables()
  t.agent_tasks.push(tacheIA({ id: 'q-avant', task_type: 'info_unknown', status: 'pending', summary: 'Heure d arrivee ?', created_at: recent(50) }))
  t.agent_tasks.push(tacheIA({ id: 'q-apres', task_type: 'info_unknown', status: 'pending', summary: 'Parking ?', created_at: recent(5) }))
  t.agent_tasks.push(tacheIA({ id: 'interv', task_type: 'intervention', status: 'pending', summary: 'Fuite', created_at: recent(50) }))
  const messages = [
    { bookingId: B, sender: 'guest', message: 'Le logement sera pret quand ?', time: recent(60) },
    { bookingId: B, sender: 'host', message: 'Le menage est en cours, je vous dis.', time: recent(20) }
  ]
  const a = charger({ tables: t, messages, mode: 'test', reponse: { type: 'sympathy', reason: 'x', auto_reply: 'x', sub_tasks: [] } })
  await a.mod.processChannelPropertyMessages(U, bien, bilan())
  const par = (id) => t.agent_tasks.find(x => x.id === id)
  assert.strictEqual(par('q-avant').status, 'done', 'la question a laquelle l hote a repondu est fermee')
  assert.strictEqual(par('q-apres').status, 'pending', 'une question posee APRES la reponse reste ouverte')
  assert.strictEqual(par('interv').status, 'pending', 'une intervention, l hote la solde lui-meme')
  assert.strictEqual(a.appelsIA.length, 0)
})

test('dette 166, A1 : les taches SYSTEME (pause, arret de l agent) ne sont pas fermees par cette regle', async () => {
  const t = tables()
  const { MOTIF_ARRET } = require('../lib/guestflow/rediger')
  t.agent_tasks.push(tacheIA({ id: 'arret', task_type: 'info_unknown', status: 'pending', summary: MOTIF_ARRET, created_at: recent(50) }))
  const messages = [
    { bookingId: B, sender: 'guest', message: 'Bonjour ?', time: recent(60) },
    { bookingId: B, sender: 'host', message: 'Bonjour !', time: recent(20) }
  ]
  const a = charger({ tables: t, messages, mode: 'test', reponse: { type: 'sympathy', reason: 'x', auto_reply: 'x', sub_tasks: [] } })
  await a.mod.processChannelPropertyMessages(U, bien, bilan())
  assert.strictEqual(t.agent_tasks.find(x => x.id === 'arret').status, 'pending')
})

test('LE TEST QUI COMPTE (dette 166) : une reponse de l IA (« 👍 ») ne ferme PAS la question — seul l hote repond', async () => {
  const t = tables()
  t.agent_tasks.push(tacheIA({ id: 'q', task_type: 'info_unknown', status: 'pending', summary: 'Heure ?', created_at: recent(50) }))
  const messages = [
    { bookingId: B, sender: 'guest', message: 'Le logement sera pret quand ?', time: recent(60) },
    { bookingId: B, sender: 'ai', message: '👍', time: recent(20) }
  ]
  const a = charger({ tables: t, messages, mode: 'test', reponse: { type: 'sympathy', reason: 'x', auto_reply: 'x', sub_tasks: [] } })
  await a.mod.processChannelPropertyMessages(U, bien, bilan())
  assert.strictEqual(t.agent_tasks.find(x => x.id === 'q').status, 'pending')
})

test('LE TEST QUI COMPTE (dette 166, A2) : la reponse de l IA en attente est RETIREE (expired), pas rendue a valider', async () => {
  const t = tables()
  // Proposition Mode Test et brouillon differe, tous deux pour le message de -60 min.
  const filAvant = [{ source: 'guest', message: 'Le logement sera pret quand ?', time: recent(60) }]
  t.agent_tasks.push(tacheIA({ id: 'prop', task_type: 'info_known', status: 'pending_validation', summary: 's', suggested_reply: 'A 18h', source_thread: filAvant, created_at: recent(55) }))
  t.agent_tasks.push(tacheIA({ id: 'diff', task_type: 'sympathy', status: 'pending_validation', summary: 's', suggested_reply: '👍', source_thread: filAvant, created_at: recent(55), send_after: recent(-10) }))
  // Une proposition pour un message ECRIT APRES la reponse de l hote reste.
  const filApres = [...filAvant, { source: 'host', message: 'En cours', time: recent(20) }, { source: 'guest', message: 'Et le parking ?', time: recent(10) }]
  t.agent_tasks.push(tacheIA({ id: 'neuve', task_type: 'info_known', status: 'pending_validation', summary: 's', suggested_reply: 'Devant', guest_message: 'Et le parking ?', source_thread: filApres, created_at: recent(8) }))
  // Un modele a valider (Mode Test) n'est pas une reponse de l IA : intact.
  t.agent_tasks.push(tacheIA({ id: 'modele', task_type: 'auto_message', status: 'pending_validation', summary: 's', suggested_reply: 'Bienvenue', created_at: recent(55) }))
  // Le fil REEL : le message de -10 min y est (review 1, constat 8). L anti-rejeu
  // reconnait la proposition « neuve » (meme lot) : aucun appel, rien d ecrase.
  const messages = [
    { bookingId: B, sender: 'guest', message: 'Le logement sera pret quand ?', time: recent(60) },
    { bookingId: B, sender: 'host', message: 'En cours', time: recent(20) },
    { bookingId: B, sender: 'guest', message: 'Et le parking ?', time: recent(10) }
  ]
  const a = charger({ tables: t, messages, mode: 'test', reponse: { type: 'sympathy', reason: 'x', auto_reply: 'x', sub_tasks: [] } })
  await a.mod.processChannelPropertyMessages(U, bien, bilan())
  assert.strictEqual(a.appelsIA.length, 0, 'le lot du -10 min est deja traite par la proposition « neuve »')
  const par = (id) => t.agent_tasks.find(x => x.id === id)
  for (const id of ['prop', 'diff']) {
    assert.strictEqual(par(id).status, 'expired', `${id} : retiree`)
    assert.strictEqual(par(id).send_after, null, `${id} : plus d echeance`)
    assert.match(par(id).summary, /vous avez répondu/)
  }
  assert.strictEqual(par('neuve').status, 'pending_validation')
  assert.strictEqual(par('modele').status, 'pending_validation')
})

test('dette 166 : une reponse de l hote VIEILLE de plus de deux heures ne declenche plus rien (cout borne)', async () => {
  const t = tables()
  t.agent_tasks.push(tacheIA({ id: 'q', task_type: 'info_unknown', status: 'pending', summary: 'Heure ?', created_at: recent(200) }))
  const messages = [
    { bookingId: B, sender: 'guest', message: 'Le logement sera pret quand ?', time: recent(210) },
    { bookingId: B, sender: 'host', message: 'En cours', time: recent(130) }
  ]
  const a = charger({ tables: t, messages, mode: 'test', reponse: { type: 'sympathy', reason: 'x', auto_reply: 'x', sub_tasks: [] } })
  await a.mod.processChannelPropertyMessages(U, bien, bilan())
  assert.strictEqual(t.agent_tasks.find(x => x.id === 'q').status, 'pending', 'hors fenetre : le filet de l ecran prend le relais')
  assert.strictEqual(a.mod.FENETRE_REPONSE_HOTE_MS, 2 * 60 * 60 * 1000)
})

test('LE TEST QUI COMPTE (dette 166, A4, vecu du 23/11) : « d accord, merci » APRES la reponse de l hote — aucune reponse automatique, le lot est marque', async () => {
  const t = tables()
  const messages = [
    { bookingId: B, sender: 'guest', message: 'Le logement sera pret quand ?', time: recent(60) },
    { bookingId: B, sender: 'host', message: 'Le menage est en cours, je vous dis.', time: recent(40) },
    { bookingId: B, sender: 'guest', message: 'D accord nous attendons, merci beaucoup.', time: recent(30) }
  ]
  const a = charger({ tables: t, messages, mode: 'auto', reponse: { type: 'sympathy', reason: 'remerciement', auto_reply: '👍', sub_tasks: [] } })
  await a.mod.processChannelPropertyMessages(U, bien, bilan())
  assert.strictEqual(a.appelsIA.length, 1, 'le lot est classe : il pourrait contenir une question')
  assert.strictEqual(t.conversations.length, 0, 'aucun « 👍 » envoye sous la reponse de l hote')
  assert.strictEqual(t.agent_tasks.filter(x => x.status === 'pending_validation').length, 0, 'ni proposition a valider')
  const trace = t.agent_tasks.filter(x => x.status === 'ignored')
  assert.strictEqual(trace.length, 1, 'le lot est marque traite')
  assert.match(trace[0].summary, /Remerciement après votre réponse/)
  // Au passage suivant, rien n est reclasse.
  const b = charger({ tables: t, messages, mode: 'auto', reponse: { type: 'sympathy', reason: 'x', auto_reply: '👍', sub_tasks: [] } })
  await b.mod.processChannelPropertyMessages(U, bien, bilan())
  assert.strictEqual(b.appelsIA.length, 0)
})

test('dette 166, A4 : apres un message de l IA, rien ne change — le remerciement recoit sa reponse', async () => {
  const t = tables()
  const messages = [
    { bookingId: B, sender: 'guest', message: 'Le wifi ?', time: recent(60) },
    { bookingId: B, sender: 'ai', message: 'Le wifi : Bulle-5G.', time: recent(40) },
    { bookingId: B, sender: 'guest', message: 'Merci beaucoup !', time: recent(30) }
  ]
  const a = charger({ tables: t, messages, mode: 'auto', reponse: { type: 'sympathy', reason: 'merci', auto_reply: 'Avec plaisir !', sub_tasks: [] } })
  await a.mod.processChannelPropertyMessages(U, bien, bilan())
  assert.strictEqual(t.conversations.length, 1, 'la reponse est partie')
})

test('dette 166, A4 : une QUESTION apres la reponse de l hote est traitee normalement', async () => {
  const t = tables()
  const messages = [
    { bookingId: B, sender: 'guest', message: 'Bonjour', time: recent(60) },
    { bookingId: B, sender: 'host', message: 'Bonjour !', time: recent(40) },
    { bookingId: B, sender: 'guest', message: 'Le wifi ?', time: recent(30) }
  ]
  const a = charger({ tables: t, messages, mode: 'auto', reponse: { type: 'info_known', reason: 'wifi', auto_reply: 'Le wifi : Bulle-5G.', sub_tasks: [] } })
  await a.mod.processChannelPropertyMessages(U, bien, bilan())
  assert.strictEqual(t.conversations.length, 1)
})

test('LE TEST QUI COMPTE (review 1 de la dette 166, constat 5) : la fermeture ne touche ni un AUTRE compte ni un AUTRE bien sur la meme reservation', async () => {
  const t = tables()
  t.agent_tasks.push(tacheIA({ id: 'autre-compte', user_id: 'user-2', task_type: 'info_unknown', status: 'pending', summary: 'q', created_at: recent(50) }))
  t.agent_tasks.push(tacheIA({ id: 'autre-bien', property_id: 'prop-2', task_type: 'info_unknown', status: 'pending', summary: 'q', created_at: recent(50) }))
  t.agent_tasks.push(tacheIA({ id: 'autre-compte-prop', user_id: 'user-2', task_type: 'sympathy', status: 'pending_validation', summary: 'q',
    source_thread: [{ source: 'guest', message: 'x', time: recent(60) }], created_at: recent(55) }))
  t.agent_tasks.push(tacheIA({ id: 'la-mienne', task_type: 'info_unknown', status: 'pending', summary: 'q', created_at: recent(50) }))
  const messages = [
    { bookingId: B, sender: 'guest', message: 'Question ?', time: recent(60) },
    { bookingId: B, sender: 'host', message: 'Reponse', time: recent(20) }
  ]
  const a = charger({ tables: t, messages, mode: 'test', reponse: { type: 'sympathy', reason: 'x', auto_reply: 'x', sub_tasks: [] } })
  await a.mod.processChannelPropertyMessages(U, bien, bilan())
  const par = (id) => t.agent_tasks.find(x => x.id === id)
  assert.strictEqual(par('la-mienne').status, 'done', 'temoin : la regle a bien tourne')
  assert.strictEqual(par('autre-compte').status, 'pending')
  assert.strictEqual(par('autre-bien').status, 'pending')
  assert.strictEqual(par('autre-compte-prop').status, 'pending_validation')
})

test('LE TEST QUI COMPTE (review 1 de la dette 166, constat 5) : une tache qui change de statut entre la lecture et l ecriture n est PAS reecrite (claim de l envoi, clic de l hote)', async () => {
  const t = tables()
  const fil = [{ source: 'guest', message: 'Question ?', time: recent(60) }]
  t.agent_tasks.push(tacheIA({ id: 'brouillon', task_type: 'info_known', status: 'pending_validation', summary: 's', suggested_reply: 'r', source_thread: fil, created_at: recent(55), send_after: recent(1) }))
  t.agent_tasks.push(tacheIA({ id: 'question', task_type: 'info_unknown', status: 'pending', summary: 'q', created_at: recent(50) }))
  const messages = [
    { bookingId: B, sender: 'guest', message: 'Question ?', time: recent(60) },
    { bookingId: B, sender: 'host', message: 'Reponse', time: recent(20) }
  ]
  let bouge = false
  const a = charger({ tables: t, messages, mode: 'test', reponse: { type: 'sympathy', reason: 'x', auto_reply: 'x', sub_tasks: [] },
    avantUpdate: (table, tb) => {
      if (table !== 'agent_tasks' || bouge) return
      bouge = true
      tb.agent_tasks.find(x => x.id === 'brouillon').status = 'sending'   // la passe differee l a reclame
      tb.agent_tasks.find(x => x.id === 'question').status = 'ignored'    // l hote l a soldee a la main
    } })
  await a.mod.processChannelPropertyMessages(U, bien, bilan())
  const par = (id) => t.agent_tasks.find(x => x.id === id)
  assert.strictEqual(par('brouillon').status, 'sending', 'l envoi en cours n est pas ecrase par « expired »')
  assert.strictEqual(par('question').status, 'ignored', 'le geste de l hote garde son statut')
})

test('LE TEST QUI COMPTE (review 1 de la dette 166, constat 2) : un « merci » qui repond a un MODELE recoit sa reponse, meme si l hote a ecrit avant', async () => {
  const t = tables()
  const messages = [
    { bookingId: B, sender: 'host', message: 'Parfait, a bientot', time: recent(3 * 24 * 60) },
    { bookingId: B, sender: 'auto', message: 'Bienvenue ! Le code est dans le message suivant.', time: recent(60) },
    { bookingId: B, sender: 'guest', message: 'Merci beaucoup !', time: recent(30) }
  ]
  const a = charger({ tables: t, messages, mode: 'auto', reponse: { type: 'sympathy', reason: 'merci', auto_reply: 'Avec plaisir !', sub_tasks: [] } })
  await a.mod.processChannelPropertyMessages(U, bien, bilan())
  assert.strictEqual(t.conversations.length, 1, 'la reponse au merci est partie')
})

test('LE TEST QUI COMPTE (review 2 de la dette 166, constat 1) : un message SYSTEME entre la reponse de l hote et le « merci » ne relance pas l emoji', async () => {
  const t = tables()
  const messages = [
    { bookingId: B, sender: 'guest', message: 'Le logement sera pret quand ?', time: recent(60) },
    { bookingId: B, sender: 'host', message: 'Le menage est en cours, je vous dis.', time: recent(40) },
    { bookingId: B, sender: 'system', message: 'Booking modified', time: recent(35) },
    { bookingId: B, sender: 'guest', message: 'D accord, merci.', time: recent(30) }
  ]
  const a = charger({ tables: t, messages, mode: 'auto', reponse: { type: 'sympathy', reason: 'merci', auto_reply: '👍', sub_tasks: [] } })
  await a.mod.processChannelPropertyMessages(U, bien, bilan())
  assert.strictEqual(t.conversations.length, 0, 'aucun emoji sous la reponse de l hote')
  assert.match(t.agent_tasks.find(x => x.status === 'ignored').summary, /Remerciement après votre réponse/)
})

// ─── Dette 169 : relire le fil chez le partenaire avant de classer ─────────
// Spec docs/specs/spec-info-manquante-reponse-hote.md §2 B. Le double du
// fournisseur simule la relecture : `ecrire` pose dans le cœur (ici, la liste
// `messages`) ce que le partenaire porte et que l'import n'a pas encore amené.
const relecture = ({ ecrire = [], echec = null, incomplet = false } = {}) => {
  const r = { appels: [] }
  r.reponse = async () => {
    if (echec) return { ok: false, complet: false, lus: 0, ecrits: 0, erreur: echec }
    if (incomplet) return { ok: true, complet: false, lus: 1, ecrits: 0 }
    r.ecrits = ecrire
    return { ok: true, complet: true, lus: ecrire.length, ecrits: ecrire.length }
  }
  return r
}
const avecRelecture = (messages, r) => { r.messages = () => messages.concat(r.ecrits || []); return r }

test('LE TEST QUI COMPTE (dette 169, spec §2 B) : la reponse de l hote, absente du cœur et presente chez le partenaire — apres la relecture, le lot ne contient que le dernier message du voyageur', async () => {
  const t = tables()
  t.bookings_snapshot.push({ user_id: U, property_id: P, booking_id: B, snapshot: { source: 'airbnb', firstName: 'V' } })
  const messages = [
    { bookingId: B, sender: 'guest', message: 'Le logement sera pret a quelle heure ?', time: recent(20) },
    { bookingId: B, sender: 'guest', message: 'Et y a-t-il un parking ?', time: recent(3) }
  ]
  const r = avecRelecture(messages, relecture({ ecrire: [
    { bookingId: B, sender: 'host', message: 'Le menage est en cours, vers 15 h.', time: recent(10) }
  ] }))
  const a = charger({ tables: t, messages, mode: 'test', relire: r, reponse: { type: 'info_unknown', reason: 'parking', auto_reply: '', sub_tasks: [] } })
  await a.mod.processChannelPropertyMessages(U, bien, bilan())
  assert.strictEqual(r.appels.length, 1, 'UNE relecture')
  assert.strictEqual(r.appels[0].filId, 'fil-' + B, 'le fil du cœur est celui relu')
  assert.strictEqual(String(r.appels[0].bookingId), B)
  assert.strictEqual(r.appels[0].ota, 'airbnb', 'le canal de la reservation, pas une lecture par message')
  assert.ok(Date.parse(r.appels[0].depuis) < Date.parse(recent(20)), 'la relecture couvre tout le lot en attente')
  assert.ok(r.appels[0].echeance > Date.now(), 'une echeance bornee')
  assert.strictEqual(a.appelsIA.length, 1, 'UN appel au modele')
  const tache = t.agent_tasks.find(x => x.task_type === 'info_unknown')
  assert.ok(tache, 'le lot est classe')
  assert.strictEqual(tache.guest_message, 'Et y a-t-il un parking ?', 'le lot ne contient que le dernier message du voyageur')
  assert.match(a.appelsIA[0].messages[0].content, /Le menage est en cours/, 'le modele voit la reponse de l hote')
})

test('dette 169 : la relecture montre que l hote a repondu au DERNIER message — aucun appel au modele, la question ouverte se ferme', async () => {
  const t = tables()
  // Une question classee plus tot (tache ouverte), puis le voyageur relance ;
  // l'hote repond depuis l'app Airbnb, l'import n'est pas encore passe.
  t.agent_tasks.push(tacheIA({ id: 'q', task_type: 'info_unknown', status: 'pending', summary: 'Heure ?', guest_message: 'Le logement sera pret a quelle heure ?', created_at: recent(40) }))
  const messages = [
    { bookingId: B, sender: 'guest', message: 'Le logement sera pret a quelle heure ?', time: recent(45) },
    { bookingId: B, sender: 'guest', message: 'Nous arrivons bientot.', time: recent(3) }
  ]
  const r = avecRelecture(messages, relecture({ ecrire: [
    { bookingId: B, sender: 'host', message: 'Vers 15 h.', time: recent(1) }
  ] }))
  const a = charger({ tables: t, messages, mode: 'auto', relire: r, reponse: { type: 'info_known', reason: 'x', auto_reply: 'x', sub_tasks: [] } })
  await a.mod.processChannelPropertyMessages(U, bien, bilan())
  assert.strictEqual(r.appels.length, 1)
  assert.strictEqual(a.appelsIA.length, 0)
  assert.strictEqual(t.conversations.length, 0, 'rien n est envoye')
  assert.strictEqual(t.agent_tasks.length, 1, 'aucune tache neuve')
  assert.strictEqual(t.agent_tasks.find(x => x.id === 'q').status, 'done', 'effets de la dette 166 tout de suite')
})

test('dette 169 : le lot n a pas change — le classement continue, UN appel, sans second tour', async () => {
  const t = tables()
  const messages = [{ bookingId: B, sender: 'guest', message: 'Le wifi ?', time: recent(3) }]
  const r = avecRelecture(messages, relecture())
  const a = charger({ tables: t, messages, mode: 'auto', relire: r, reponse: { type: 'info_known', reason: 'wifi', auto_reply: 'Le wifi : Bulle-5G.', sub_tasks: [] } })
  await a.mod.processChannelPropertyMessages(U, bien, bilan())
  assert.strictEqual(r.appels.length, 1)
  assert.strictEqual(a.appelsIA.length, 1)
  assert.strictEqual(t.conversations.length, 1)
})

test('LE TEST QUI COMPTE (dette 169) : relecture IMPOSSIBLE moins de 10 minutes apres le dernier message — aucun appel, rien d ecrit, le motif est journalise', async () => {
  const t = tables()
  const messages = [{ bookingId: B, sender: 'guest', message: 'Le wifi ?', time: recent(3) }]
  const r = avecRelecture(messages, relecture({ echec: 'http_too_many_requests' }))
  const res = bilan()
  const a = charger({ tables: t, messages, mode: 'auto', relire: r, reponse: { type: 'info_known', reason: 'wifi', auto_reply: 'x', sub_tasks: [] } })
  await a.mod.processChannelPropertyMessages(U, bien, res)
  assert.strictEqual(a.appelsIA.length, 0)
  assert.strictEqual(t.conversations.length, 0)
  assert.strictEqual(t.agent_tasks.length, 0, 'aucune trace : le lot sera repris au passage suivant')
  const err = res.errors.find(e => e.context === 'relecture_fil')
  assert.ok(err)
  assert.strictEqual(err.suite, 'reporte')
  assert.strictEqual(err.error, 'http_too_many_requests')
})

test('dette 169 : un fil relu INCOMPLET compte comme une relecture impossible', async () => {
  const t = tables()
  const messages = [{ bookingId: B, sender: 'guest', message: 'Le wifi ?', time: recent(3) }]
  const r = avecRelecture(messages, relecture({ incomplet: true }))
  const a = charger({ tables: t, messages, mode: 'auto', relire: r, reponse: { type: 'info_known', reason: 'wifi', auto_reply: 'x', sub_tasks: [] } })
  await a.mod.processChannelPropertyMessages(U, bien, bilan())
  assert.strictEqual(a.appelsIA.length, 0)
})

test('LE TEST QUI COMPTE (dette 169) : relecture impossible PLUS de 10 minutes apres le dernier message — on classe quand meme (un partenaire en panne ne rend pas l agent muet)', async () => {
  const t = tables()
  const messages = [{ bookingId: B, sender: 'guest', message: 'Le wifi ?', time: recent(12) }]
  const r = avecRelecture(messages, relecture({ echec: 'panne' }))
  const res = bilan()
  const a = charger({ tables: t, messages, mode: 'auto', relire: r, reponse: { type: 'info_known', reason: 'wifi', auto_reply: 'Le wifi : Bulle-5G.', sub_tasks: [] } })
  await a.mod.processChannelPropertyMessages(U, bien, res)
  assert.strictEqual(a.appelsIA.length, 1)
  assert.strictEqual(t.conversations.length, 1)
  assert.strictEqual(res.errors.find(e => e.context === 'relecture_fil').suite, 'classe_quand_meme')
})

test('dette 169 : rien n attend (l hote a le dernier mot au cœur, ou un message systeme le suit) — aucune relecture', async () => {
  for (const apres of [[], [{ bookingId: B, sender: 'system', message: 'Reservation modifiee', time: recent(10) }]]) {
    const t = tables()
    const messages = [
      { bookingId: B, sender: 'guest', message: 'Le wifi ?', time: recent(30) },
      { bookingId: B, sender: 'host', message: 'Bulle-5G', time: recent(20) },
      ...apres
    ]
    const r = avecRelecture(messages, relecture())
    const a = charger({ tables: t, messages, mode: 'auto', relire: r, reponse: { type: 'info_known', reason: 'x', auto_reply: 'x', sub_tasks: [] } })
    await a.mod.processChannelPropertyMessages(U, bien, bilan())
    assert.strictEqual(r.appels.length, 0, apres.length ? 'message systeme en dernier' : 'hote en dernier')
    assert.strictEqual(a.appelsIA.length, 0)
  }
})

test('dette 169 : un lot DEJA traite (anti-rejeu) ne coute aucune relecture au passage suivant', async () => {
  const t = tables()
  const messages = [{ bookingId: B, sender: 'guest', message: 'Le wifi ?', time: recent(3) }]
  const r = avecRelecture(messages, relecture())
  const o = { tables: t, messages, mode: 'test', relire: r, reponse: { type: 'info_unknown', reason: 'x', auto_reply: '', sub_tasks: [] } }
  const a = charger(o); await a.mod.processChannelPropertyMessages(U, bien, bilan())
  const b = charger(o); await b.mod.processChannelPropertyMessages(U, bien, bilan())
  assert.strictEqual(a.appelsIA.length + b.appelsIA.length, 1)
  assert.strictEqual(r.appels.length, 1, 'une seule relecture sur les deux passages')
})

test('dette 169 : un fil RETENU par le garde-fou (delai apres un echec) ne relit pas chez le partenaire', async () => {
  const t = tables()
  t.guestflow_appels_ia.push({ user_id: U, property_id: P, booking_id: B, ok: false, erreur: 'credit', echecs_consecutifs: 1, created_at: recent(1) })
  const messages = [{ bookingId: B, sender: 'guest', message: 'Le wifi ?', time: recent(3) }]
  const r = avecRelecture(messages, relecture())
  const a = charger({ tables: t, messages, mode: 'auto', relire: r, reponse: { type: 'info_known', reason: 'x', auto_reply: 'x', sub_tasks: [] } })
  await a.mod.processChannelPropertyMessages(U, bien, bilan())
  assert.strictEqual(a.appelsIA.length, 0, 'retenu')
  assert.strictEqual(r.appels.length, 0, 'aucune relecture pendant le delai')
})

test('dette 169 : Beds24 n est pas concerne — la boucle Beds24 ne passe aucune relecture', () => {
  const src = require('node:fs').readFileSync(require.resolve('../lib/cron-classify.js'), 'utf8')
  const appels = src.match(/relecteurDuFil\(\{/g) || []
  assert.strictEqual(appels.length, 1, 'un seul site d appel')
  assert.strictEqual((src.match(/\{ relireFil: /g) || []).length, 1, 'une seule option passee')
  const beds = src.slice(src.indexOf('async function processProperty('), src.indexOf('async function processChannelPropertyMessages'))
  assert.ok(beds.length > 0)
  assert.doesNotMatch(beds, /relireFil|relecteurDuFil/)
})

test('LE TEST QUI COMPTE (dette 169, review 1, constat 2) : un fil SANS identifiant (resa directe par e-mail) ne se relit pas — classe tout de suite, comme avant', async () => {
  const t = tables()
  t.bookings_snapshot.push({ user_id: U, property_id: P, booking_id: B, snapshot: { source: 'Offline' } })
  const messages = [{ bookingId: B, sender: 'guest', message: 'Le wifi ?', time: recent(2), threadId: null }]
  const r = avecRelecture(messages, relecture({ echec: 'ne doit pas etre appele' }))
  const res = bilan()
  const a = charger({ tables: t, messages, mode: 'auto', relire: r, reponse: { type: 'info_known', reason: 'wifi', auto_reply: 'Le wifi : Bulle-5G.', sub_tasks: [] } })
  await a.mod.processChannelPropertyMessages(U, bien, res)
  assert.strictEqual(r.appels.length, 0)
  assert.strictEqual(a.appelsIA.length, 1, 'aucune attente de 10 minutes')
  assert.strictEqual(t.conversations.length, 1)
  assert.ok(!res.errors.some(e => e.context === 'relecture_fil'), 'aucune erreur a chaque passage')
  assert.strictEqual(res.relecturesSansFil, 1, 'mais compte')
})

const B2 = 'booking-2'
test('LE TEST QUI COMPTE (dette 169, review 1, constat 1) : le partenaire refuse (429) — le DISJONCTEUR coupe les relectures suivantes du cycle', async () => {
  const t = tables()
  const messages = [
    { bookingId: B, sender: 'guest', message: 'Le wifi ?', time: recent(3) },
    { bookingId: B2, sender: 'guest', message: 'Le parking ?', time: recent(2) }
  ]
  const r = avecRelecture(messages, relecture())
  r.reponse = async () => ({ ok: false, complet: false, lus: 0, ecrits: 0, erreur: 'http_too_many_requests', status: 429 })
  const res = bilan()
  const a = charger({ tables: t, messages, mode: 'auto', relire: r, reponse: { type: 'info_known', reason: 'x', auto_reply: 'x', sub_tasks: [] } })
  await a.mod.processChannelPropertyMessages(U, bien, res)
  assert.strictEqual(r.appels.length, 1, 'UN appel au partenaire pour tout le cycle')
  assert.strictEqual(a.appelsIA.length, 0, 'les deux lots ont moins de 10 minutes : reportes')
  const motifs = res.errors.filter(e => e.context === 'relecture_fil').map(e => e.error).sort()
  assert.deepStrictEqual(motifs, ['http_too_many_requests', 'partenaire_en_panne_ce_cycle'])
  assert.strictEqual(res.relecturePartenaireEnPanne, true)
})

test('dette 169 (review 1, constat 3) : une ecriture refusee au cœur reporte le lot, mais ne coupe pas les relectures suivantes', async () => {
  const t = tables()
  const messages = [
    { bookingId: B, sender: 'guest', message: 'Le wifi ?', time: recent(3) },
    { bookingId: B2, sender: 'guest', message: 'Le parking ?', time: recent(2) }
  ]
  const r = avecRelecture(messages, relecture())
  r.reponse = async (ctx, o) => String(o.bookingId) === B
    ? { ok: false, complet: false, lus: 1, ecrits: 0, erreur: 'ecriture_coeur' }
    : { ok: true, complet: true, lus: 1, ecrits: 0 }
  const res = bilan()
  const a = charger({ tables: t, messages, mode: 'auto', relire: r, reponse: { type: 'info_known', reason: 'x', auto_reply: 'x', sub_tasks: [] } })
  await a.mod.processChannelPropertyMessages(U, bien, res)
  assert.strictEqual(r.appels.length, 2)
  assert.strictEqual(a.appelsIA.length, 1, 'seul le second lot est classe')
  assert.ok(!res.relecturePartenaireEnPanne)
})

test('LE TEST QUI COMPTE (dette 169, review 1, constat 7) : reclassement apres relecture en mode Auto — UN appel, UN envoi', async () => {
  const t = tables()
  const messages = [
    { bookingId: B, sender: 'guest', message: 'Le logement sera pret quand ?', time: recent(20) },
    { bookingId: B, sender: 'guest', message: 'Et le wifi ?', time: recent(3) }
  ]
  const r = avecRelecture(messages, relecture({ ecrire: [
    { bookingId: B, sender: 'host', message: 'Vers 15 h.', time: recent(10) }
  ] }))
  const a = charger({ tables: t, messages, mode: 'auto', relire: r, reponse: { type: 'info_known', reason: 'wifi', auto_reply: 'Le wifi : Bulle-5G.', sub_tasks: [] } })
  await a.mod.processChannelPropertyMessages(U, bien, bilan())
  assert.strictEqual(r.appels.length, 1, 'pas de seconde relecture')
  assert.strictEqual(a.appelsIA.length, 1)
  assert.strictEqual(t.conversations.length, 1, 'un seul message part')
  assert.strictEqual(t.conversations[0].guest_message, 'Et le wifi ?')
})

test('dette 169 (review 1, constat 7) : le lot relu est DEJA traite — l anti-rejeu du second tour le reconnait, aucun appel', async () => {
  const t = tables()
  t.agent_tasks.push(tacheIA({ id: 'deja', task_type: 'info_unknown', status: 'pending', summary: 'wifi', guest_message: 'Et le wifi ?', created_at: recent(5) }))
  const messages = [
    { bookingId: B, sender: 'guest', message: 'Le logement sera pret quand ?', time: recent(20) },
    { bookingId: B, sender: 'guest', message: 'Et le wifi ?', time: recent(3) }
  ]
  const r = avecRelecture(messages, relecture({ ecrire: [
    { bookingId: B, sender: 'host', message: 'Vers 15 h.', time: recent(10) }
  ] }))
  const a = charger({ tables: t, messages, mode: 'auto', relire: r, reponse: { type: 'info_known', reason: 'x', auto_reply: 'x', sub_tasks: [] } })
  await a.mod.processChannelPropertyMessages(U, bien, bilan())
  assert.strictEqual(r.appels.length, 1)
  assert.strictEqual(a.appelsIA.length, 0)
  assert.strictEqual(t.conversations.length, 0)
})

test('LE TEST QUI COMPTE (dette 169, review 2, constat 5) : une resa OTA dont le message n a PAS de fil n est pas classee tout de suite — elle attend l import (10 minutes au plus)', async () => {
  const t = tables()
  t.bookings_snapshot.push({ user_id: U, property_id: P, booking_id: B, snapshot: { source: 'Airbnb' } })
  const messages = [{ bookingId: B, sender: 'guest', message: 'Le wifi ?', time: recent(2), threadId: null }]
  const r = avecRelecture(messages, relecture())
  const res = bilan()
  const a = charger({ tables: t, messages, mode: 'auto', relire: r, reponse: { type: 'info_known', reason: 'x', auto_reply: 'x', sub_tasks: [] } })
  await a.mod.processChannelPropertyMessages(U, bien, res)
  assert.strictEqual(r.appels.length, 0, 'pas de fil : rien a relire')
  assert.strictEqual(a.appelsIA.length, 0, 'reporte')
  const err = res.errors.find(e => e.context === 'relecture_fil')
  assert.strictEqual(err.error, 'fil_inconnu')
  assert.strictEqual(err.suite, 'reporte')
  assert.ok(!res.relecturesSansFil)
})

test('dette 169 (review 2, constat 6) : le compteur des fils directs compte les lots qui attendent vraiment — pas un fil retenu par le garde-fou', async () => {
  const t = tables()
  t.bookings_snapshot.push({ user_id: U, property_id: P, booking_id: B, snapshot: { source: 'Offline' } })
  t.guestflow_appels_ia.push({ user_id: U, property_id: P, booking_id: B, ok: false, erreur: 'credit', echecs_consecutifs: 1, created_at: recent(1) })
  const messages = [{ bookingId: B, sender: 'guest', message: 'Le wifi ?', time: recent(3), threadId: null }]
  const r = avecRelecture(messages, relecture())
  const res = bilan()
  const a = charger({ tables: t, messages, mode: 'auto', relire: r, reponse: { type: 'info_known', reason: 'x', auto_reply: 'x', sub_tasks: [] } })
  await a.mod.processChannelPropertyMessages(U, bien, res)
  assert.strictEqual(a.appelsIA.length, 0, 'retenu par le garde-fou')
  assert.ok(!res.relecturesSansFil, 'rien a compter : le lot n est pas arrive jusqu a la relecture')
})

test('LE TEST QUI COMPTE (dette 169, review 2, constat 1) : budget du cycle epuise — plus aucune relecture, les lots suivent la regle des 10 minutes', async () => {
  const t = tables()
  const messages = [{ bookingId: B, sender: 'guest', message: 'Le wifi ?', time: recent(3) }]
  const r = avecRelecture(messages, relecture())
  const res = bilan(); res.finRelectures = Date.now() - 1
  const a = charger({ tables: t, messages, mode: 'auto', relire: r, reponse: { type: 'info_known', reason: 'x', auto_reply: 'x', sub_tasks: [] } })
  await a.mod.processChannelPropertyMessages(U, bien, res)
  assert.strictEqual(r.appels.length, 0)
  assert.strictEqual(a.appelsIA.length, 0)
  assert.strictEqual(res.errors.find(e => e.context === 'relecture_fil').error, 'budget_relecture_epuise')
})

test('dette 169 (review 2, constat 1) : l echeance d une relecture ne depasse jamais la fin du budget du cycle', async () => {
  const t = tables()
  const messages = [{ bookingId: B, sender: 'guest', message: 'Le wifi ?', time: recent(3) }]
  const r = avecRelecture(messages, relecture())
  const res = bilan(); const fin = Date.now() + 1500; res.finRelectures = fin
  const a = charger({ tables: t, messages, mode: 'auto', relire: r, reponse: { type: 'info_known', reason: 'x', auto_reply: 'x', sub_tasks: [] } })
  await a.mod.processChannelPropertyMessages(U, bien, res)
  assert.strictEqual(r.appels.length, 1)
  assert.ok(r.appels[0].echeance <= fin, 'borne par le cycle, pas par les 5 s du lot')
})

for (const [nom, reponseRelecture] of [
  ['echeance depassee (timeout)', async () => ({ ok: false, complet: false, lus: 0, ecrits: 0, erreur: 'timeout', status: 0 })],
  ['5xx', async () => ({ ok: false, complet: false, lus: 0, ecrits: 0, erreur: 'service_unavailable', status: 503 })],
  ['fil interrompu', async () => ({ ok: true, complet: false, interrompu: true, lus: 1, ecrits: 0 })],
  ['exception', async () => { throw new Error('boum') }]
]) {
  test(`dette 169 (review 2, constat 2) : le disjoncteur coupe aussi sur ${nom} — UN appel pour deux lots`, async () => {
    const t = tables()
    const messages = [
      { bookingId: B, sender: 'guest', message: 'Le wifi ?', time: recent(3) },
      { bookingId: B2, sender: 'guest', message: 'Le parking ?', time: recent(2) }
    ]
    const r = avecRelecture(messages, relecture())
    r.reponse = reponseRelecture
    const res = bilan()
    const a = charger({ tables: t, messages, mode: 'auto', relire: r, reponse: { type: 'info_known', reason: 'x', auto_reply: 'x', sub_tasks: [] } })
    await a.mod.processChannelPropertyMessages(U, bien, res)
    assert.strictEqual(r.appels.length, 1)
    assert.strictEqual(a.appelsIA.length, 0)
    assert.strictEqual(res.relecturePartenaireEnPanne, true)
  })
}

// ─── Dette 176 : le pseudo-fil sans réservation n'est pas un fil ───────────
// Vécu le 6 décembre 2026 en production : une réponse de l'hôte à UNE demande
// avant réservation a fermé 9 tâches de trois conversations du même bien.

test('LE TEST QUI COMPTE (dette 176, A1 et A2) : sur le pseudo-fil SANS reservation, la reponse de l hote a un voyageur ne ferme ni ne retire rien', async () => {
  const t = tables()
  const sansResa = (x) => tacheIA({ book_id: 'unknown', ...x })
  const filAutre = [{ source: 'guest', message: 'Le parking est gratuit ?', time: recent(90) }]
  t.agent_tasks.push(sansResa({ id: 'q-autre', task_type: 'info_unknown', status: 'pending', summary: 'Parking ?', created_at: recent(85) }))
  t.agent_tasks.push(sansResa({ id: 'prop-autre', task_type: 'info_known', status: 'pending_validation', summary: 's', suggested_reply: 'Oui', source_thread: filAutre, created_at: recent(85) }))
  t.agent_tasks.push(sansResa({ id: 'diff-autre', task_type: 'sympathy', status: 'pending_validation', summary: 's', suggested_reply: '👍', source_thread: filAutre, created_at: recent(85), send_after: recent(-10) }))
  // Deux demandes avant reservation du meme bien, rangees ensemble : l hote
  // ne repond qu a la seconde.
  const messages = [
    { sender: 'guest', message: 'Le parking est gratuit ?', time: recent(90) },
    { sender: 'guest', message: 'Disponible le 12 ?', time: recent(40) },
    { sender: 'host', message: 'Oui, le 12 est libre.', time: recent(20) }
  ]
  const a = charger({ tables: t, messages, mode: 'test', reponse: { type: 'sympathy', reason: 'x', auto_reply: 'x', sub_tasks: [] } })
  await a.mod.processChannelPropertyMessages(U, bien, bilan())
  const par = (id) => t.agent_tasks.find(x => x.id === id)
  assert.strictEqual(par('q-autre').status, 'pending', 'la question d un AUTRE voyageur reste ouverte')
  assert.strictEqual(par('prop-autre').status, 'pending_validation', 'sa proposition n est pas retiree')
  assert.strictEqual(par('diff-autre').status, 'pending_validation', 'son brouillon differe non plus')
  assert.ok(par('diff-autre').send_after, 'et garde son echeance')
  assert.doesNotMatch(String(par('prop-autre').summary), /vous avez répondu/)
})

test('dette 176 : la meme scene SUR UNE RESERVATION ferme toujours — la regle de la dette 166 est intacte', async () => {
  const t = tables()
  t.agent_tasks.push(tacheIA({ id: 'q', task_type: 'info_unknown', status: 'pending', summary: 'Parking ?', created_at: recent(85) }))
  const messages = [
    { bookingId: B, sender: 'guest', message: 'Le parking est gratuit ?', time: recent(90) },
    { bookingId: B, sender: 'host', message: 'Oui.', time: recent(20) }
  ]
  const a = charger({ tables: t, messages, mode: 'test', reponse: { type: 'sympathy', reason: 'x', auto_reply: 'x', sub_tasks: [] } })
  await a.mod.processChannelPropertyMessages(U, bien, bilan())
  assert.strictEqual(t.agent_tasks.find(x => x.id === 'q').status, 'done')
})

test('LE TEST QUI COMPTE (dette 176, A4) : sur le pseudo-fil sans reservation, un « merci » apres une reponse de l hote n est pas ecarte par la regle du remerciement', async () => {
  const t = tables()
  const messages = [
    { sender: 'guest', message: 'Le logement est-il libre le 12 ?', time: recent(60) },
    { sender: 'host', message: 'Oui.', time: recent(40) },
    { sender: 'guest', message: 'Merci beaucoup !', time: recent(30) }
  ]
  const a = charger({ tables: t, messages, mode: 'test', reponse: { type: 'sympathy', reason: 'merci', auto_reply: 'Avec plaisir !', sub_tasks: [] } })
  await a.mod.processChannelPropertyMessages(U, bien, bilan())
  assert.strictEqual(a.appelsIA.length, 1)
  assert.strictEqual(t.agent_tasks.filter(x => /Remerciement après votre réponse/.test(String(x.summary))).length, 0,
    'aucune trace « remerciement apres votre reponse » : comportement d avant la dette 166')
  assert.strictEqual(t.agent_tasks.filter(x => x.status === 'pending_validation').length, 1, 'la proposition est posee, comme avant')
})

test('dette 176 : fermerApresReponseHote ne lit rien pour un fil sans reservation, quelle que soit sa forme (unknown, vide, absent)', async () => {
  for (const id of ['unknown', '', null, undefined]) {
    const t = tables()
    // Rangee sous la MEME cle que celle passee (review 1 de la dette 176,
    // constat B) : sans la garde, la lecture la trouverait et la fermerait.
    t.agent_tasks.push(tacheIA({ id: 'q', book_id: String(id), task_type: 'info_unknown', status: 'pending', summary: 'x', created_at: recent(85) }))
    const a = charger({ tables: t, messages: [], mode: 'test', reponse: { type: 'sympathy', reason: 'x', auto_reply: 'x', sub_tasks: [] } })
    await a.mod.fermerApresReponseHote(U, P, id, [
      { source: 'guest', message: 'x', time: recent(90) }, { source: 'host', message: 'y', time: recent(20) }
    ], bilan())
    assert.strictEqual(t.agent_tasks[0].status, 'pending', `fil ${JSON.stringify(id)}`)
  }
})
