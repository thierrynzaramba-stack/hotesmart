// tests/cron-traduction-messages.test.js — QUAND et COMBIEN la tache
// `traduction_messages` traduit (lib/cron-traduction-messages.js ; spec
// spec-messages-traduction.md §4.2, plafonds valides par Thierry le
// 10 decembre 2026).
//
// ⚠ LA TRADUCTION EST INJECTEE (`deps.traduire`) : le writer a ses tests
// (tests/messages-traduction.test.js). Ici on prouve le COUT — combien
// d'appels, quand on s'arrete, et ZERO appel quand rien n'est a traduire. Le
// temps est injecte, donc les dates sont figees (regle du depot).

const test = require('node:test')
const assert = require('node:assert/strict')
const C = require('../lib/cron-traduction-messages')

const T0 = Date.parse('2026-12-10T22:30:00Z')            // 23:30 a Paris
const HIER = '2026-12-09T20:00:00Z'

function fauxBase ({ marqueur = null, file = [], pannes = {} } = {}) {
  const journal = { lectures: 0, rpc: [], ecrits: [], marqueurs: [], upserts: 0 }
  return {
    journal,
    from (table) {
      if (table === 'cron_logs') {
        return {
          select () { return this },
          eq () { return this },
          async maybeSingle () { journal.lectures++; return pannes.marqueur ? { data: null, error: pannes.marqueur } : { data: marqueur, error: null } },
          async upsert (payload) { journal.marqueurs.push(payload); return { error: pannes.ecritureMarqueur || null } }
        }
      }
      if (table === 'messages_traductions') {
        return { async upsert (lignes) {
          journal.upserts++
          if (pannes.tentative && lignes.every(l => 'echec_le' in l && !('textes' in l))) return { error: pannes.tentative }
          journal.ecrits.push(...lignes); return { error: null } } }
      }
      throw new Error('faux : table inattendue ' + table)
    },
    async rpc (nom, args) {
      journal.rpc.push({ nom, args })
      if (pannes.rpc) return { data: null, error: pannes.rpc }
      return { data: file.slice(0, args.p_limite), error: null }
    }
  }
}

// n fils de k messages chacun, en espagnol.
const fichier = (n, k = 1) => {
  const out = []
  for (let f = 1; f <= n; f++) {
    for (let i = 1; i <= k; i++) {
      out.push({ id: `m${f}-${i}`, user_id: 'u1', booking_id: 'b' + f, property_id: '169567',
        body: `Hola, mensaje ${i} del hilo ${f}`, empreinte: `E${f}-${i}`, echecs: 0, created_at: `2026-12-10T2${i % 2}:0${i}:00Z` })
    }
  }
  return out
}

function traducteur ({ ok = true, leve = false } = {}) {
  const lots = []
  const fn = async (lot) => {
    lots.push(lot.map(l => l.id))
    if (leve) throw new Error('panne')
    return ok ? { ok: true, resultats: lot.map(() => ({ ok: true, textes: { source: 'es', fr: 'Bonjour', en: 'Hello' } })), appels: 1 }
      : { ok: false, motif: 'json_illisible', appels: 1 }
  }
  fn.lots = lots
  return fn
}

const horloge = (debut = T0) => { let t = debut; const f = () => t; f.avancer = (ms) => { t += ms }; return f }

test('⚠ RIEN A TRADUIRE : ZERO APPEL a l\'IA, et rien n\'est ecrit (une lecture + la file)', async () => {
  const sb = fauxBase({ file: [] })
  const traduire = traducteur()
  const results = { errors: [] }
  const b = await C.traduireMessagesDus(results, { supabase: sb, now: horloge(), traduire })
  assert.equal(traduire.lots.length, 0)
  assert.equal(b.appels, 0)
  assert.equal(sb.journal.lectures, 1)
  assert.equal(sb.journal.rpc.length, 1)
  assert.equal(sb.journal.marqueurs.length, 0)
  assert.equal(sb.journal.upserts, 0)
  assert.deepEqual(results.errors, [])
})

test('la file est lue avec les bons seuils : 100 messages, neufs de 48 h, sejours des aujourd\'hui (Paris), echec attendu 1 h, 5 echecs, 3 000 caracteres', async () => {
  const sb = fauxBase({ file: [] })
  await C.traduireMessagesDus({ errors: [] }, { supabase: sb, now: horloge(), traduire: traducteur() })
  assert.deepEqual(sb.journal.rpc[0], { nom: 'messages_a_traduire', args: {
    p_limite: 100,
    p_depuis: '2026-12-08T22:30:00.000Z',
    p_aujourdhui: '2026-12-10',
    p_echec_avant: '2026-12-10T21:30:00.000Z',
    p_echecs_max: 5,
    p_longueur_max: 3000
  } })
  // 00:30 a Paris le 11 = encore le 10 en UTC : le jour est celui de Paris.
  const sb2 = fauxBase({ file: [] })
  await C.traduireMessagesDus({ errors: [] }, { supabase: sb2, now: horloge(Date.parse('2026-12-10T23:30:00Z')), traduire: traducteur() })
  assert.equal(sb2.journal.rpc[0].args.p_aujourdhui, '2026-12-11')
})

test('LE TEST QUI COMPTE : UN appel par fil, et 10 appels au plus par passage', async () => {
  const sb = fauxBase({ file: fichier(25, 3) })
  const traduire = traducteur()
  const b = await C.traduireMessagesDus({ errors: [] }, { supabase: sb, now: horloge(), traduire })
  assert.equal(traduire.lots.length, 10)
  assert.ok(traduire.lots.every(l => l.length === 3 && new Set(l.map(id => id.split('-')[0])).size === 1), 'un lot = un fil')
  assert.equal(b.appels, 10)
  assert.equal(b.traduits, 30)
  assert.deepEqual(sb.journal.marqueurs.map(m => m.total_messages), [10], 'reserve une fois, rien a rendre')
})

test('le plafond du jour : 200 appels, toute la plateforme ; le lendemain repart de zero', async () => {
  const plein = fauxBase({ marqueur: { last_run: '2026-12-10T08:00:00Z', total_messages: 200 }, file: fichier(3) })
  const t1 = traducteur()
  const b1 = await C.traduireMessagesDus({ errors: [] }, { supabase: plein, now: horloge(), traduire: t1 })
  assert.equal(b1.skipped, 'plafond_jour')
  assert.equal(plein.journal.rpc.length, 0, 'au plafond, la file n\'est meme pas lue')
  assert.equal(t1.lots.length, 0)

  const presque = fauxBase({ marqueur: { last_run: '2026-12-10T08:00:00Z', total_messages: 197 }, file: fichier(8) })
  const t2 = traducteur()
  await C.traduireMessagesDus({ errors: [] }, { supabase: presque, now: horloge(), traduire: t2 })
  assert.equal(t2.lots.length, 3)
  assert.deepEqual(presque.journal.marqueurs.map(m => m.total_messages), [200])

  const hier = fauxBase({ marqueur: { last_run: HIER, total_messages: 200 }, file: fichier(2) })
  const t3 = traducteur()
  await C.traduireMessagesDus({ errors: [] }, { supabase: hier, now: horloge(), traduire: t3 })
  assert.equal(t3.lots.length, 2)
  assert.deepEqual(hier.journal.marqueurs.map(m => m.total_messages), [2])
})

test('« rien a traduire » s\'ecrit sans appel, et ne compte pas dans le plafond', async () => {
  const file = [
    { id: 'v1', user_id: 'u1', booking_id: 'b1', property_id: 'p', body: 'ok', empreinte: 'Ev1', echecs: 0, created_at: '2026-12-10T20:00:00Z' },
    { id: 'v2', user_id: 'u1', booking_id: 'b2', property_id: 'p', body: '👍', empreinte: 'Ev2', echecs: 0, created_at: '2026-12-10T20:01:00Z' }
  ]
  const sb = fauxBase({ file })
  const traduire = traducteur()
  const b = await C.traduireMessagesDus({ errors: [] }, { supabase: sb, now: horloge(), traduire })
  assert.equal(traduire.lots.length, 0)
  assert.equal(b.vides, 2)
  assert.equal(b.appels, 0)
  assert.deepEqual(sb.journal.ecrits.map(l => [l.message_id, JSON.stringify(l.textes)]), [['v1', '{}'], ['v2', '{}']])
  assert.equal(sb.journal.marqueurs.length, 0)
})

test('⚠ la tentative est notee AVANT l\'appel, et un echec compte l\'appel', async () => {
  const sb = fauxBase({ file: fichier(2, 2) })
  const ordre = []
  const traduire = async (lot) => {
    ordre.push('appel:' + lot[0].booking_id)
    assert.ok(sb.journal.ecrits.some(l => l.message_id === lot[0].id && 'echec_le' in l), 'tentative ecrite avant')
    return { ok: false, motif: 'json_illisible', appels: 1 }
  }
  const b = await C.traduireMessagesDus({ errors: [] }, { supabase: sb, now: horloge(), traduire })
  assert.equal(ordre.length, 2)
  assert.equal(b.appels, 2)
  assert.equal(b.echecs, 4)
  assert.equal(b.traduits, 0)
  assert.ok(sb.journal.ecrits.every(l => !('textes' in l)), 'un echec n\'ecrit aucun texte')
})

test('une panne qui leve dans la traduction est un echec, pas une exception du cron', async () => {
  const sb = fauxBase({ file: fichier(1) })
  const b = await C.traduireMessagesDus({ errors: [] }, { supabase: sb, now: horloge(), traduire: traducteur({ leve: true }) })
  assert.equal(b.appels, 1)
  assert.equal(b.echecs, 1)
})

test('le budget du passage : un lot ne part pas trop tard, et la reserve non partie est rendue', async () => {
  const sb = fauxBase({ file: fichier(5) })
  const h = horloge()
  const traduire = async (lot) => { h.avancer(7000); return { ok: true, resultats: lot.map(() => ({ ok: true, textes: { source: 'es', fr: 'x', en: 'y' } })), appels: 1 } }
  const b = await C.traduireMessagesDus({ errors: [] }, { supabase: sb, now: h, traduire })
  assert.equal(b.appels, 2, 'le troisieme lot partirait apres 12 s')
  assert.equal(b.interrompu, 'budget')
  assert.deepEqual(sb.journal.marqueurs.map(m => m.total_messages), [5, 2])
})

test('le reste du cycle : sans 45 s devant lui, le passage ne lit meme pas la file', async () => {
  const sb = fauxBase({ file: fichier(3) })
  const b = await C.traduireMessagesDus({ errors: [] }, { supabase: sb, now: horloge(), resteMs: () => 44000, traduire: traducteur() })
  assert.equal(b.skipped, 'temps')
  assert.equal(sb.journal.rpc.length, 0)
})

test('la migration absente n\'est pas une panne : le passage le dit et s\'arrete', async () => {
  const sb = fauxBase({ pannes: { rpc: { code: 'PGRST202', message: 'Could not find the function public.messages_a_traduire' } } })
  const results = { errors: [] }
  const b = await C.traduireMessagesDus(results, { supabase: sb, now: horloge(), traduire: traducteur() })
  assert.equal(b.skipped, 'migration_absente')
  assert.equal(results.traductionMessagesEnAttente, 'migration_absente')
  assert.deepEqual(results.errors, [])
  // Une autre panne de la file, elle, alerte.
  const sb2 = fauxBase({ pannes: { rpc: { code: '57014', message: 'statement timeout' } } })
  const r2 = { errors: [] }
  await C.traduireMessagesDus(r2, { supabase: sb2, now: horloge(), traduire: traducteur() })
  assert.equal(r2.errors.length, 1)
})

test('lotsDeLaFile : par fil, dans l\'ordre de la conversation, le fil le plus recent d\'abord', () => {
  const lignes = [
    { id: 'a2', user_id: 'u1', booking_id: 'A', body: 'x', created_at: '2026-12-10T10:02:00Z' },
    { id: 'b1', user_id: 'u1', booking_id: 'B', body: 'x', created_at: '2026-12-10T10:01:30Z' },
    { id: 'a1', user_id: 'u1', booking_id: 'A', body: 'x', created_at: '2026-12-10T10:01:00Z' },
    { id: 'c1', user_id: 'u2', booking_id: 'A', body: 'x', created_at: '2026-12-10T09:00:00Z' }
  ]
  assert.deepEqual(C.lotsDeLaFile(lignes).map(l => l.map(m => m.id)), [['a1', 'a2'], ['b1'], ['c1']])
})

test('LE TEST QUI COMPTE : le lot qui part d\'abord contient le message du voyageur, pas les plus anciens de l\'hote (review voyageurs d\'abord, constat 1)', () => {
  // La file telle que la rend la migration 2026-12-12 : voyageurs d'abord,
  // puis l'hote, chaque groupe du plus recent au plus ancien. Le fil A est
  // long : ses messages d'hote, plus anciens, remplissent deux lots a eux seuls.
  const x = (n) => 'x'.repeat(n)
  const file = [
    { id: 'A-in', user_id: 'u1', booking_id: 'A', body: x(200), created_at: '2026-12-11T09:30:00Z' },
    { id: 'B-in', user_id: 'u1', booking_id: 'B', body: x(150), created_at: '2026-12-11T09:00:00Z' },
    { id: 'A-code', user_id: 'u1', booking_id: 'A', body: x(400), created_at: '2026-12-11T08:20:00Z' },
    { id: 'A-instr', user_id: 'u1', booking_id: 'A', body: x(1500), created_at: '2026-12-11T08:10:00Z' },
    { id: 'A-conf', user_id: 'u1', booking_id: 'A', body: x(800), created_at: '2026-12-11T08:00:00Z' }
  ]
  const lots = C.lotsDeLaFile(file).map(l => l.map(m => m.id))
  // Un appel par passage en production : le premier lot est celui qui compte.
  assert.deepEqual(lots[0], ['A-in'])
  assert.deepEqual(lots, [['A-in'], ['B-in'], ['A-instr', 'A-code'], ['A-conf']])
})
