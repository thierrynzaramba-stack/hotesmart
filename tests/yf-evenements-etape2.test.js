// tests/yf-evenements-etape2.test.js — sous-lot 4d, étape 2 : modifier les
// dates d'un événement déclaré, l'interrupteur « Revient chaque année », et le
// RETOUR SEUL des événements à date fixe (docs/specs/spec-yf-ecran-evenements.md
// §19.9 ; décisions de Thierry du 2 et du 7 décembre 2026).
//
// Ce que ces tests gardent :
//   - le writer (`lib/yield/evenements.js`) sur une base EN MÉMOIRE qui applique
//     ses filtres et l'index unique (bien, nom, début) — pas un double qui dit
//     oui à tout ;
//   - l'endpoint (`PATCH /api/yield-evenements { id }`) de bout en bout sur
//     cette même base, garde comprise ;
//   - la tâche du cron (`lib/yield/retour-evenements.js`) ;
//   - l'écran (champs de l'événement déclaré) et la PAGE (banc jsdom).

process.env.SUPABASE_URL = process.env.SUPABASE_URL || 'http://localhost:54321'
process.env.SUPABASE_SERVICE_KEY = process.env.SUPABASE_SERVICE_KEY || 'test-key'

const test = require('node:test')
const assert = require('node:assert/strict')
const path = require('node:path')
const crypto = require('node:crypto')
const Module = require('node:module')

const E = require('../lib/yield/evenements')

const BIEN = '22222222-2222-4222-8222-222222222222'
const AUTRE_BIEN = '33333333-3333-4333-8333-333333333333'
const COMPTE = '11111111-1111-4111-8111-111111111111'
const uuid = () => crypto.randomUUID()

// ─── Une base en mémoire, assez fidèle pour ces écritures ────────────────────
// Elle APPLIQUE ses filtres (eq, in, gt, gte, lte, is), son ordre, sa borne, et
// l'index unique de la table (bien, nom, début) : une écriture qui oublierait le
// bien, ou un doublon, s'y voit.
function base ({ evenements = [], biens = null, sansColonne = false, panneInsert = null, crochet = null } = {}) {
  const tables = {
    yield_events: evenements.map(e => ({ id: uuid(), user_id: COMPTE, property_id: BIEN, recurrence: 'ponctuelle',
      parent_segment: null, reconduit_de: null, reconduit_auto: false, ...e })),
    properties: biens || [
      { id: BIEN, user_id: COMPTE, name: 'La bulle', zone_scolaire: 'C', provider_property_id: 'p-1', archive_le: null },
      { id: AUTRE_BIEN, user_id: COMPTE, name: 'Cœur de vie 23', zone_scolaire: 'C', provider_property_id: 'p-2', archive_le: null }
    ],
    cron_logs: []
  }
  const journal = []
  const passe = (l, [op, c, v]) => {
    if (op === 'eq') return String(l[c]) === String(v)
    if (op === 'in') return v.map(String).includes(String(l[c]))
    if (op === 'gt') return l[c] > v
    if (op === 'gte') return l[c] >= v
    if (op === 'lte') return l[c] <= v
    if (op === 'is') return v === null ? l[c] == null : l[c] === v
    return true
  }
  function from (table) {
    const st = { table, op: 'select', colonnes: null, charge: null, filtres: [], ordre: null, limite: null, options: null }
    const choisies = () => (tables[table] || []).filter(l => st.filtres.every(f => passe(l, f)))
    const projeter = (l) => {
      if (!st.colonnes || st.colonnes === '*') return { ...l }
      const o = {}
      for (const c of st.colonnes.split(',').map(x => x.trim())) o[c] = l[c]
      return o
    }
    function executer () {
      journal.push(st)
      const rendu = executerSansCrochet()
      if (crochet) crochet(st, tables)
      return rendu
    }
    function executerSansCrochet () {
      const veutColonne = (st.colonnes || '').includes('reconduit_auto') ||
        (st.charge && !Array.isArray(st.charge) && 'reconduit_auto' in st.charge)
      if (table === 'yield_events' && sansColonne && veutColonne) {
        return { data: null, error: { code: '42703', message: 'column yield_events.reconduit_auto does not exist' } }
      }
      if (st.op === 'select') {
        let r = choisies()
        if (st.ordre) r = [...r].sort((a, b) => String(a[st.ordre]).localeCompare(String(b[st.ordre])))
        if (st.limite != null) r = r.slice(0, st.limite)
        return { data: r.map(projeter), error: null }
      }
      if (st.op === 'insert') {
        if (panneInsert) return { data: null, error: panneInsert }
        const l = { id: uuid(), reconduit_auto: false, reconduit_de: null, parent_segment: null, ...st.charge }
        if (tables[table].some(x => x.property_id === l.property_id && x.nom === l.nom && x.date_debut === l.date_debut)) {
          return { data: null, error: { code: '23505', message: 'duplicate key' } }
        }
        tables[table].push(l)
        return { data: [projeter(l)], error: null }
      }
      if (st.op === 'update') {
        const r = choisies()
        for (const l of r) {
          const futur = { ...l, ...st.charge }
          if (table === 'yield_events' && tables[table].some(x => x !== l && x.property_id === futur.property_id &&
            x.nom === futur.nom && x.date_debut === futur.date_debut)) {
            return { data: null, error: { code: '23505', message: 'duplicate key' } }
          }
        }
        for (const l of r) Object.assign(l, st.charge)
        return { data: r.map(projeter), error: null }
      }
      if (st.op === 'delete') {
        const r = choisies()
        tables[table] = tables[table].filter(l => !r.includes(l))
        return { data: r.map(projeter), error: null }
      }
      if (st.op === 'upsert') {
        const k = (st.options && st.options.onConflict) || 'id'
        const i = tables[table].findIndex(l => String(l[k]) === String(st.charge[k]))
        if (i >= 0) tables[table][i] = { ...tables[table][i], ...st.charge }
        else tables[table].push({ ...st.charge })
        return { data: null, error: null }
      }
      return { data: null, error: null }
    }
    const q = {
      select (c) { if (st.op === 'select') st.colonnes = c; else st.retour = c; if (st.op !== 'select') st.colonnes = c; return q },
      insert (x) { st.op = 'insert'; st.charge = x; return q },
      update (x) { st.op = 'update'; st.charge = x; return q },
      delete () { st.op = 'delete'; return q },
      upsert (x, o) { st.op = 'upsert'; st.charge = x; st.options = o; return q },
      eq (c, v) { st.filtres.push(['eq', c, v]); return q },
      in (c, v) { st.filtres.push(['in', c, v]); return q },
      gt (c, v) { st.filtres.push(['gt', c, v]); return q },
      gte (c, v) { st.filtres.push(['gte', c, v]); return q },
      lte (c, v) { st.filtres.push(['lte', c, v]); return q },
      is (c, v) { st.filtres.push(['is', c, v]); return q },
      order (c) { st.ordre = c; return q },
      limit (n) { st.limite = n; return q },
      maybeSingle () { const r = executer(); return Promise.resolve({ data: r.error ? null : (Array.isArray(r.data) ? (r.data[0] || null) : r.data), error: r.error }) },
      single () { return q.maybeSingle() },
      then (ok, ko) { return Promise.resolve(executer()).then(ok, ko) }
    }
    return q
  }
  return { from, tables, journal }
}
const lignes = (db) => db.tables.yield_events
const de = (db, nom) => lignes(db).filter(l => l.nom === nom).sort((a, b) => a.date_debut.localeCompare(b.date_debut))

// ─── 1. prochaineEditionFixe : pure ──────────────────────────────────────────

const ed = (debut, fin, recurrence = 'annuelle_fixe', plus = {}) => ({ id: uuid(), nom: 'Fête', date_debut: debut, date_fin: fin, recurrence, ...plus })

test('LE TEST QUI COMPTE : une date fixe revient aux mêmes jours, dès qu’elle entre dans les 12 mois (décision 7)', () => {
  const s = [ed('2026-07-14', '2026-07-16')]
  assert.deepEqual(pick(E.prochaineEditionFixe(s, '2026-08-01')), { debut: '2027-07-14', fin: '2027-07-16' })
  assert.equal(E.prochaineEditionFixe(s, '2026-07-13'), null, 'au-delà de 365 jours : pas encore')
  assert.deepEqual(pick(E.prochaineEditionFixe(s, '2026-07-14')), { debut: '2027-07-14', fin: '2027-07-16' }, 'la borne est incluse')
  // Douze mois de CALENDRIER : en année bissextile, le même jour un an plus tard
  // entre encore (365 jours l'aurait laissé dehors).
  assert.deepEqual(pick(E.prochaineEditionFixe([ed('2027-07-10', '2027-07-12')], '2027-07-10')), { debut: '2028-07-10', fin: '2028-07-12' })
  assert.equal(E.unAnPlusTard('2027-02-28'), '2028-02-28')
  assert.equal(E.unAnPlusTard('2028-02-29'), '2029-02-28')
})
function pick (p) { return p && { debut: p.debut, fin: p.fin } }

test('la DERNIÈRE édition décide : « une seule fois » ou « date variable » ne fait rien revenir', () => {
  assert.equal(E.prochaineEditionFixe([ed('2026-07-14', '2026-07-16', 'ponctuelle')], '2026-08-01'), null)
  assert.equal(E.prochaineEditionFixe([ed('2026-07-14', '2026-07-16', 'annuelle_ajustable')], '2026-08-01'), null)
  assert.equal(E.prochaineEditionFixe([ed('2025-07-14', '2025-07-16'), ed('2026-07-14', '2026-07-16', 'ponctuelle')], '2026-08-01'), null)
  // Une édition fixée par l'hôte pour l'an prochain est la dernière : on vise l'année d'après.
  const s = [ed('2026-07-14', '2026-07-16'), ed('2027-07-10', '2027-07-12')]
  assert.equal(E.prochaineEditionFixe(s, '2026-08-01'), null)
  assert.deepEqual(pick(E.prochaineEditionFixe(s, '2027-07-10')), { debut: '2028-07-10', fin: '2028-07-12' })
})

test('les années révolues se sautent ; une édition EN COURS revient encore ; la durée se garde à cheval sur l’an', () => {
  assert.deepEqual(pick(E.prochaineEditionFixe([ed('2023-03-10', '2023-03-12')], '2026-12-07')), { debut: '2027-03-10', fin: '2027-03-12' })
  assert.deepEqual(pick(E.prochaineEditionFixe([ed('2025-12-01', '2025-12-20')], '2026-12-07')), { debut: '2026-12-01', fin: '2026-12-20' },
    'ses nuits à venir comptent encore')
  assert.deepEqual(pick(E.prochaineEditionFixe([ed('2025-12-28', '2026-01-03')], '2026-02-01')), { debut: '2026-12-28', fin: '2027-01-03' })
})

test('un 29 février attend l’année qui en a un — jamais un 1er mars inventé', () => {
  const s = [ed('2024-02-29', '2024-03-01')]
  assert.equal(E.prochaineEditionFixe(s, '2026-06-01'), null, '2027 n’a pas de 29 février')
  assert.deepEqual(pick(E.prochaineEditionFixe(s, '2027-06-01')), { debut: '2028-02-29', fin: '2028-03-01' })
})

// ─── 2. Le retour : créé par le writer, marqué ───────────────────────────────

test('LE TEST QUI COMPTE : l’édition qui revient est créée MARQUÉE, rattachée à la dernière, avec ses contrôles', async () => {
  const db = base({ evenements: [{ nom: 'Fête', date_debut: '2026-07-14', date_fin: '2026-07-16', recurrence: 'annuelle_fixe', parent_segment: 'ferie' }] })
  const serie = await E.toutesLesOccurrences(db, BIEN)
  const r = await E.faireRevenirLaSerie(db, { userId: COMPTE, propertyId: BIEN, serie, aujourdHui: '2026-08-01' })
  assert.ok(r.creee)
  const [a, b] = de(db, 'Fête')
  assert.deepEqual([b.date_debut, b.date_fin, b.recurrence, b.reconduit_auto, b.reconduit_de, b.parent_segment, b.user_id, b.property_id],
    ['2027-07-14', '2027-07-16', 'annuelle_fixe', true, a.id, 'ferie', COMPTE, BIEN])
  // Rejoué : rien de plus (la dernière est maintenant 2027, et 2028 est trop loin).
  const r2 = await E.faireRevenirLaSerie(db, { userId: COMPTE, propertyId: BIEN, serie: await E.toutesLesOccurrences(db, BIEN), aujourdHui: '2026-08-01' })
  assert.equal(r2.creee, null)
  assert.equal(de(db, 'Fête').length, 2)
  // Un doublon (passage concurrent) n'est pas une panne.
  const r3 = await E.faireRevenirLaSerie(db, { userId: COMPTE, propertyId: BIEN, serie: [a], aujourdHui: '2026-08-01' })
  assert.deepEqual(r3, { creee: null, deja: true })
})

test('une création de l’hôte n’envoie pas la colonne de l’étape 2 (elle passe sur une base sans la migration)', async () => {
  const db = base({ sansColonne: true })
  const c = await E.creerEvenement(db, { userId: COMPTE, propertyId: BIEN, nom: 'Salon', debut: '2027-03-01', fin: '2027-03-02' })
  assert.equal(c.nom, 'Salon')
  const ins = db.journal.find(s => s.op === 'insert')
  assert.equal('reconduit_auto' in ins.charge, false)
})

test('LE TEST QUI COMPTE : sans la colonne, les lectures du moteur ne tombent pas (repli, dit une fois)', async () => {
  const db = base({ sansColonne: true, evenements: [{ nom: 'Fête', date_debut: '2027-07-14', date_fin: '2027-07-16' }] })
  const r = await E.evenementsDuBien(db, BIEN, '2027-01-01', '2027-12-31')
  assert.equal(r.length, 1)
  assert.equal(r[0].segment, 'evenement:fete')
  assert.equal((await E.toutesLesOccurrences(db, BIEN)).length, 1)
})

// ─── 3. Modifier les dates ───────────────────────────────────────────────────

test('LE TEST QUI COMPTE : modifier les dates garde l’identifiant et le nom ; l’édition revenue seule SUIT (décision 9)', async () => {
  const db = base({ evenements: [
    { nom: 'Fête', date_debut: '2026-07-14', date_fin: '2026-07-16', recurrence: 'annuelle_fixe' },
    { nom: 'Fête', date_debut: '2027-07-14', date_fin: '2027-07-16', recurrence: 'annuelle_fixe', reconduit_auto: true }
  ] })
  const [x, y] = de(db, 'Fête')
  const r = await E.modifierDates(db, { userId: COMPTE, propertyId: BIEN, id: x.id, debut: '2026-07-20', fin: '2026-07-23', aujourdHui: '2026-07-01' })
  assert.equal(r.evenement.id, x.id)
  assert.equal(r.evenement.segment, 'evenement:fete', 'la clé de segment — donc les réglages par position — reste')
  assert.deepEqual([x.date_debut, x.date_fin, x.reconduit_auto], ['2026-07-20', '2026-07-23', false])
  assert.deepEqual([y.date_debut, y.date_fin, y.reconduit_auto], ['2027-07-20', '2027-07-23', true], 'mêmes jours l’année d’après, toujours revenue seule')
  assert.deepEqual(r.suivies, [{ id: y.id, debut: '2027-07-20', fin: '2027-07-23' }])
  assert.deepEqual(r.non_suivies, [])
  // ⚠ Chaque écriture est bornée au bien de la garde.
  for (const s of db.journal.filter(s => s.op === 'update')) assert.ok(s.filtres.some(f => f[0] === 'eq' && f[1] === 'property_id' && f[2] === BIEN))
})

test('une édition fixée par l’hôte ne suit pas ; celle qu’on modifie devient fixée par l’hôte', async () => {
  const db = base({ evenements: [
    { nom: 'Fête', date_debut: '2026-07-14', date_fin: '2026-07-16', recurrence: 'annuelle_fixe', reconduit_auto: true },
    { nom: 'Fête', date_debut: '2027-07-10', date_fin: '2027-07-12', recurrence: 'annuelle_fixe', reconduit_auto: false }
  ] })
  const [x, y] = de(db, 'Fête')
  const r = await E.modifierDates(db, { userId: COMPTE, propertyId: BIEN, id: x.id, debut: '2026-07-15', fin: '2026-07-17' })
  assert.equal(x.reconduit_auto, false, 'retouchée par l’hôte')
  assert.deepEqual([y.date_debut, y.date_fin], ['2027-07-10', '2027-07-12'])
  assert.deepEqual(r.suivies, [])
})

test('sur une date VARIABLE rien ne suit ; une suiveuse sans date l’année visée (29 février) ne bouge pas, et c’est dit', async () => {
  const dbV = base({ evenements: [
    { nom: 'Festival', date_debut: '2026-07-14', date_fin: '2026-07-16', recurrence: 'annuelle_ajustable' },
    { nom: 'Festival', date_debut: '2027-07-14', date_fin: '2027-07-16', recurrence: 'annuelle_ajustable', reconduit_auto: true }
  ] })
  const [xv, yv] = de(dbV, 'Festival')
  await E.modifierDates(dbV, { userId: COMPTE, propertyId: BIEN, id: xv.id, debut: '2026-07-20', fin: '2026-07-21' })
  assert.equal(yv.date_debut, '2027-07-14')

  const db = base({ evenements: [
    { nom: 'Bissextile', date_debut: '2027-02-27', date_fin: '2027-02-28', recurrence: 'annuelle_fixe' },
    { nom: 'Bissextile', date_debut: '2029-02-27', date_fin: '2029-02-28', recurrence: 'annuelle_fixe', reconduit_auto: true }
  ] })
  const [x, y] = de(db, 'Bissextile')
  const r = await E.modifierDates(db, { userId: COMPTE, propertyId: BIEN, id: x.id, debut: '2028-02-29', fin: '2028-03-01' })
  assert.equal(y.date_debut, '2029-02-27')
  assert.deepEqual(r.non_suivies.map(n => n.motif), ['date_absente_cette_annee'])
})

test('des dates qui chevauchent une autre édition sont refusées ; une période invalide aussi ; rien n’est écrit', async () => {
  const db = base({ evenements: [
    { nom: 'Fête', date_debut: '2026-07-14', date_fin: '2026-07-16', recurrence: 'annuelle_fixe' },
    { nom: 'FÊTE', date_debut: '2027-07-14', date_fin: '2027-07-16', recurrence: 'annuelle_fixe' }
  ] })
  const [x] = de(db, 'Fête')
  await assert.rejects(E.modifierDates(db, { userId: COMPTE, propertyId: BIEN, id: x.id, debut: '2027-07-10', fin: '2027-07-15' }), /chevauche une autre edition/)
  await assert.rejects(E.modifierDates(db, { userId: COMPTE, propertyId: BIEN, id: x.id, debut: '2026-07-16', fin: '2026-07-14' }), /periode invalide/)
  await assert.rejects(E.modifierDates(db, { userId: COMPTE, propertyId: BIEN, id: x.id, debut: '2026-01-01', fin: '2026-12-31' }), /periode trop longue/)
  assert.equal(db.journal.filter(s => s.op === 'update').length, 0)
  assert.equal(x.date_debut, '2026-07-14')
})

test('LE TEST QUI COMPTE : l’édition d’un AUTRE bien est introuvable — un id deviné ne touche rien', async () => {
  const db = base({ evenements: [{ nom: 'Fête', date_debut: '2026-07-14', date_fin: '2026-07-16', property_id: AUTRE_BIEN }] })
  const [x] = de(db, 'Fête')
  await assert.rejects(E.modifierDates(db, { userId: COMPTE, propertyId: BIEN, id: x.id, debut: '2026-07-20', fin: '2026-07-21' }), /evenement introuvable/)
  await assert.rejects(E.changerRecurrence(db, { userId: COMPTE, propertyId: BIEN, id: x.id, recurrence: 'ponctuelle', aujourdHui: '2026-08-01' }), /evenement introuvable/)
  assert.equal(x.date_debut, '2026-07-14')
})

// ─── 4. L'interrupteur ───────────────────────────────────────────────────────

test('LE TEST QUI COMPTE : couper retire, APRÈS CONFIRMATION, l’édition revenue seule et pas commencée (décision 8)', async () => {
  const db = base({ evenements: [
    { nom: 'Fête', date_debut: '2025-07-14', date_fin: '2025-07-16', recurrence: 'annuelle_fixe' },
    { nom: 'Fête', date_debut: '2026-07-14', date_fin: '2026-07-16', recurrence: 'annuelle_fixe', reconduit_auto: true },
    { nom: 'Fête', date_debut: '2027-07-14', date_fin: '2027-07-16', recurrence: 'annuelle_fixe', reconduit_auto: true }
  ] })
  const [a, b, c] = de(db, 'Fête')
  const sans = await E.changerRecurrence(db, { userId: COMPTE, propertyId: BIEN, id: b.id, recurrence: 'ponctuelle', aujourdHui: '2026-08-01' })
  assert.deepEqual(sans, { a_confirmer: true, retirees: [{ id: c.id, debut: '2027-07-14', fin: '2027-07-16' }] })
  assert.equal(db.journal.filter(s => s.op !== 'select').length, 0, 'rien n’est écrit sans confirmation')
  const faux = await E.changerRecurrence(db, { userId: COMPTE, propertyId: BIEN, id: b.id, recurrence: 'ponctuelle', aujourdHui: '2026-08-01', confirme: { retirees: 2 } })
  assert.equal(faux.a_confirmer, true, 'un nombre qui ne correspond pas redemande')
  const r = await E.changerRecurrence(db, { userId: COMPTE, propertyId: BIEN, id: b.id, recurrence: 'ponctuelle', aujourdHui: '2026-08-01', confirme: { retirees: 1 } })
  assert.deepEqual(r.retirees.map(x => x.id), [c.id])
  assert.deepEqual(de(db, 'Fête').map(l => [l.date_debut, l.recurrence]), [['2025-07-14', 'ponctuelle'], ['2026-07-14', 'ponctuelle']],
    'les éditions passées restent, et toutes disent la même récurrence')
  assert.equal(a.recurrence, 'ponctuelle')
})

test('une édition revenue seule DÉJÀ COMMENCÉE n’est jamais retirée ; une édition saisie par l’hôte non plus', async () => {
  const db = base({ evenements: [
    { nom: 'Fête', date_debut: '2025-07-14', date_fin: '2025-07-16', recurrence: 'annuelle_fixe' },
    { nom: 'Fête', date_debut: '2026-07-30', date_fin: '2026-08-05', recurrence: 'annuelle_fixe', reconduit_auto: true },
    { nom: 'Fête', date_debut: '2027-08-01', date_fin: '2027-08-03', recurrence: 'annuelle_fixe', reconduit_auto: false }
  ] })
  const [a] = de(db, 'Fête')
  const r = await E.changerRecurrence(db, { userId: COMPTE, propertyId: BIEN, id: a.id, recurrence: 'ponctuelle', aujourdHui: '2026-08-01' })
  assert.equal(r.a_confirmer, undefined)
  assert.deepEqual(r.retirees, [])
  assert.equal(de(db, 'Fête').length, 3)
})

// ⚠ CE TEST A CHANGÉ À L'ÉTAPE 3, ET C'EST UNE DÉCISION (11, 8 décembre 2026 ;
// spec §19.11.1) : une date variable revient seule elle aussi, sur une période
// probable. Passer à « date variable » retire donc l'édition EXACTE créée seule,
// et crée tout de suite la période probable ; revenir à « date fixe » retire la
// probable (après confirmation) et recrée l'exacte.
test('changer de sorte retire l’édition créée seule de l’AUTRE sorte, et crée la sienne tout de suite', async () => {
  const db = base({ evenements: [
    { nom: 'Fête', date_debut: '2026-07-14', date_fin: '2026-07-16', recurrence: 'annuelle_fixe' },
    { nom: 'Fête', date_debut: '2027-07-14', date_fin: '2027-07-16', recurrence: 'annuelle_fixe', reconduit_auto: true }
  ] })
  const [x] = de(db, 'Fête')
  const v = await E.changerRecurrence(db, { userId: COMPTE, propertyId: BIEN, id: x.id, recurrence: 'annuelle_ajustable', aujourdHui: '2026-08-01', confirme: { retirees: 1 } })
  assert.equal(v.retirees.length, 1)
  // Le 14 juillet 2026 est le 2e mardi : en 2027, le 13, élargi d'une semaine.
  assert.deepEqual([v.creee.date_debut, v.creee.date_fin, v.creee.dates_probables, v.creee.reconduit_auto], ['2027-07-06', '2027-07-22', true, true])
  assert.deepEqual(de(db, 'Fête').map(l => l.date_debut), ['2026-07-14', '2027-07-06'])
  const aConfirmer = await E.changerRecurrence(db, { userId: COMPTE, propertyId: BIEN, id: x.id, recurrence: 'annuelle_fixe', aujourdHui: '2026-08-01' })
  assert.deepEqual(aConfirmer.retirees.map(r => [r.debut, r.probable]), [['2027-07-06', true]])
  const f = await E.changerRecurrence(db, { userId: COMPTE, propertyId: BIEN, id: x.id, recurrence: 'annuelle_fixe', aujourdHui: '2026-08-01', confirme: { retirees: 1 } })
  assert.deepEqual([f.creee.date_debut, f.creee.reconduit_auto], ['2027-07-14', true])
  assert.deepEqual(de(db, 'Fête').map(l => [l.recurrence, l.dates_probables === true]), [['annuelle_fixe', false], ['annuelle_fixe', false]])
})

test('une récurrence inconnue est refusée ; un id mal formé aussi', async () => {
  const db = base({ evenements: [{ nom: 'Fête', date_debut: '2026-07-14', date_fin: '2026-07-16' }] })
  const [x] = de(db, 'Fête')
  await assert.rejects(E.changerRecurrence(db, { userId: COMPTE, propertyId: BIEN, id: x.id, recurrence: 'mensuelle', aujourdHui: '2026-08-01' }), /recurrence inconnue/)
  await assert.rejects(E.modifierDates(db, { userId: COMPTE, propertyId: BIEN, id: 'abc', debut: '2026-07-14', fin: '2026-07-15' }), /id invalide/)
})

// ─── 5. L'endpoint, de bout en bout sur la base en mémoire ───────────────────

// ⚠ L'ENDPOINT LIT L'HORLOGE (`jourLocal(new Date())`) : ses tests datent leurs
// éditions RELATIVEMENT à aujourd'hui (constat 5 de la review du 7 décembre
// 2026 : des dates figées en 2027 rougissaient le 14 juillet 2027).
const JOUR = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Paris' }).format(new Date())
const plus = (iso, n) => new Date(Date.parse(`${iso}T00:00:00Z`) + n * 864e5).toISOString().slice(0, 10)
const anSuivant = (iso) => E.unAnPlusTard(iso)

function chargerApi (db, { refus = null } = {}) {
  const stubs = {
    '@supabase/supabase-js': { createClient: () => db },
    '/require-permission': {
      requirePermission: async (req, res, o) => {
        if (refus) { res.status(403).json({ error: 'Droit requis' }); return { ok: false } }
        assert.deepEqual([o.domaine, o.niveau], ['reglages', 'write'])
        return { ok: true, bien: { id: BIEN }, accountUserId: COMPTE }
      },
      UUID_RE: /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
    }
  }
  const avant = Module._load
  Module._load = function (d, ...reste) {
    for (const [k, v] of Object.entries(stubs)) if (d === k || d.endsWith(k)) return v
    return avant.apply(this, [d, ...reste])
  }
  delete require.cache[require.resolve('../api/yield-evenements')]
  try { return require('../api/yield-evenements') } finally {
    Module._load = avant
    delete require.cache[require.resolve('../api/yield-evenements')]
  }
}
async function appeler (api, corps, methode = 'PATCH') {
  const rep = { code: null, corps: null, entetes: {} }
  const res = {
    setHeader (k, v) { rep.entetes[k.toLowerCase()] = v },
    status (c) { rep.code = c; return res },
    json (o) { rep.corps = o; return res }
  }
  await api({ method: methode, query: {}, body: { bien: BIEN, ...corps } }, res)
  return rep
}

test('LE TEST QUI COMPTE : PATCH { id, debut, fin } modifie l’édition du bien de la GARDE, et dit ce qui suit', async () => {
  const d0 = plus(JOUR, 10)
  const db = base({ evenements: [
    { nom: 'Fête', date_debut: d0, date_fin: plus(d0, 2), recurrence: 'annuelle_fixe' },
    { nom: 'Fête', date_debut: anSuivant(d0), date_fin: plus(anSuivant(d0), 2), recurrence: 'annuelle_fixe', reconduit_auto: true }
  ] })
  const [x] = de(db, 'Fête')
  const api = chargerApi(db)
  const r = await appeler(api, { id: x.id, debut: plus(d0, 5), fin: plus(d0, 7), property_id: AUTRE_BIEN })
  assert.equal(r.code, 200)
  assert.equal(r.entetes['cache-control'], 'private, no-store')
  assert.equal(r.corps.evenement.date_debut, plus(d0, 5))
  assert.equal(r.corps.suivies.length, 1)
  assert.equal(r.corps.evenement.user_id, undefined, 'la réponse ne porte pas le compte')
})

test('PATCH { id } : un geste à la fois, jamais avec `segment`, un id valide ; les refus parlent', async () => {
  const db = base({ evenements: [
    { nom: 'Fête', date_debut: '2026-07-14', date_fin: '2026-07-16', recurrence: 'annuelle_fixe' },
    { nom: 'Fête', date_debut: '2027-07-14', date_fin: '2027-07-16', recurrence: 'annuelle_fixe' }
  ] })
  const [x] = de(db, 'Fête')
  const api = chargerApi(db)
  const code = async (c) => { const r = await appeler(api, c); return [r.code, r.corps.error] }
  assert.deepEqual(await code({ id: x.id, segment: 'evenement:fete', actif: false }), [400, 'id_ou_segment'])
  assert.deepEqual(await code({ id: 'abc', debut: '2026-07-20', fin: '2026-07-21' }), [400, 'id_invalide'])
  assert.deepEqual(await code({ id: x.id, debut: '2026-07-20', fin: '2026-07-21', recurrence: 'ponctuelle' }), [400, 'un_geste_a_la_fois'])
  assert.deepEqual(await code({ id: x.id }), [400, 'geste_requis'])
  assert.deepEqual(await code({ id: x.id, debut: '2027-07-13', fin: '2027-07-15' }), [400, 'chevauche_une_autre_edition'])
  assert.deepEqual(await code({ id: x.id, debut: '2026-01-01', fin: '2026-12-31' }), [400, 'periode_trop_longue'])
  assert.deepEqual(await code({ id: x.id, recurrence: 'mensuelle' }), [400, 'recurrence_inconnue'])
  assert.deepEqual(await code({ id: uuid(), debut: '2026-07-20', fin: '2026-07-21' }), [404, 'evenement_introuvable'])
  assert.equal(db.journal.filter(s => s.op === 'update' || s.op === 'delete').length, 0)
})

test('LE TEST QUI COMPTE : PATCH { id, recurrence } — 409 avec la liste, puis la confirmation retire', async () => {
  const d0 = plus(JOUR, -20)
  const db = base({ evenements: [
    { nom: 'Fête', date_debut: d0, date_fin: plus(d0, 2), recurrence: 'annuelle_fixe' },
    { nom: 'Fête', date_debut: anSuivant(d0), date_fin: plus(anSuivant(d0), 2), recurrence: 'annuelle_fixe', reconduit_auto: true }
  ] })
  const [x, y] = de(db, 'Fête')
  const api = chargerApi(db)
  const a = await appeler(api, { id: x.id, recurrence: 'ponctuelle', confirme: { retirees: 0 } })
  assert.equal(a.code, 409)
  assert.deepEqual(a.corps, { error: 'a_confirmer', retirees: [{ id: y.id, debut: y.date_debut, fin: y.date_fin }] })
  const b = await appeler(api, { id: x.id, recurrence: 'ponctuelle', confirme: { retirees: 1 } })
  assert.equal(b.code, 200)
  assert.deepEqual([b.corps.recurrence, b.corps.retirees.length, b.corps.creee], ['ponctuelle', 1, null])
  assert.equal(de(db, 'Fête').length, 1)
})

test('sans droit d’écrire, le serveur refuse en 403 et n’écrit rien (le masquage ne suffit jamais)', async () => {
  const db = base({ evenements: [{ nom: 'Fête', date_debut: '2026-07-14', date_fin: '2026-07-16' }] })
  const [x] = de(db, 'Fête')
  const r = await appeler(chargerApi(db, { refus: true }), { id: x.id, debut: '2026-07-20', fin: '2026-07-21' })
  assert.equal(r.code, 403)
  assert.equal(x.date_debut, '2026-07-14')
})

// ─── 6. La tâche du cron ─────────────────────────────────────────────────────

// Chargé à l'usage : la contre-épreuve sur `main` (où le module n'existe pas)
// doit rougir test par test, pas tomber au chargement du fichier.
const R = { faireRevenirLesEvenements: (...a) => require('../lib/yield/retour-evenements').faireRevenirLesEvenements(...a) }
const midiParis = (jour) => Date.parse(`${jour}T11:00:00Z`)

// ⚠ « Festival » REVIENT DEPUIS L'ÉTAPE 3 (décision 11) : sur une période
// probable, que tests/yf-evenements-etape3.test.js détaille. Ici, on garde ce
// que l'étape 2 garantit — la date fixe aux mêmes jours, le ponctuel jamais.
test('LE TEST QUI COMPTE : le cron fait revenir les dates fixes, une fois par jour de Paris', async () => {
  const db = base({ evenements: [
    { nom: 'Fête', date_debut: '2026-07-14', date_fin: '2026-07-16', recurrence: 'annuelle_fixe' },
    { nom: 'Festival', date_debut: '2026-07-20', date_fin: '2026-07-22', recurrence: 'annuelle_ajustable' },
    { nom: 'Salon', date_debut: '2026-07-25', date_fin: '2026-07-26', recurrence: 'ponctuelle' }
  ] })
  const res = { errors: [] }
  const b = await R.faireRevenirLesEvenements(res, { supabase: db, now: () => midiParis('2026-08-01'), notifier: async () => ({ ok: true, personne_joignable: true }) })
  assert.deepEqual([b.creees, b.erreurs], [2, 0])
  assert.deepEqual(de(db, 'Fête').map(l => [l.date_debut, l.reconduit_auto]), [['2026-07-14', false], ['2027-07-14', true]])
  assert.deepEqual(de(db, 'Festival').map(l => l.dates_probables === true), [false, true], 'une date variable revient sur une période probable')
  assert.equal(de(db, 'Salon').length, 1)
  const encore = await R.faireRevenirLesEvenements(res, { supabase: db, now: () => midiParis('2026-08-01') + 3600e3 })
  // Les rappels (étape 3) ont leur propre marqueur : déjà passés eux aussi.
  assert.deepEqual(encore, { skipped: 'deja_fait_aujourdhui', rappels: { skipped: 'deja_fait_aujourdhui' } })
  assert.deepEqual(res.errors, [])
})

test('le cron écarte les biens archivés, et la colonne absente l’arrête sans une erreur par série', async () => {
  const biens = [{ id: BIEN, user_id: COMPTE, archive_le: '2026-10-31T00:00:00Z' }]
  const db = base({ biens, evenements: [{ nom: 'Fête', date_debut: '2026-07-14', date_fin: '2026-07-16', recurrence: 'annuelle_fixe' }] })
  const b = await R.faireRevenirLesEvenements({ errors: [] }, { supabase: db, now: () => midiParis('2026-08-01') })
  assert.deepEqual([b.creees, b.archives], [0, 1])

  const db2 = base({ panneInsert: { code: '42703', message: 'column "reconduit_auto" of relation "yield_events" does not exist' },
    evenements: [{ nom: 'Fête', date_debut: '2026-07-14', date_fin: '2026-07-16', recurrence: 'annuelle_fixe' },
      { nom: 'Autre', date_debut: '2026-07-20', date_fin: '2026-07-21', recurrence: 'annuelle_fixe' }] })
  const res = { errors: [] }
  const b2 = await R.faireRevenirLesEvenements(res, { supabase: db2, now: () => midiParis('2026-08-01') })
  assert.equal(b2.skipped, 'colonne_absente')
  assert.equal(res.errors.length, 1)
})

test('LE TEST QUI COMPTE : le cron lit la table PAR CURSEUR — une série au-delà de la 1000e ligne revient, une autre garde sa vraie dernière édition', async () => {
  // 1100 éditions « une seule fois » d'autres événements, puis une série dont
  // la dernière édition est fixée par l'hôte pour l'an prochain. Coupée à 1000
  // lignes, la lecture verrait l'édition 2026 comme la dernière et recréerait 2027.
  const bruit = Array.from({ length: 1100 }, (_, i) => ({ nom: `Ev ${i}`, date_debut: '2026-01-01', date_fin: '2026-01-01' }))
  const db = base({ evenements: [...bruit,
    { nom: 'Fête', date_debut: '2026-07-14', date_fin: '2026-07-16', recurrence: 'annuelle_fixe' },
    { nom: 'Fête', date_debut: '2027-07-10', date_fin: '2027-07-12', recurrence: 'annuelle_fixe' },
    { nom: 'Salon', date_debut: '2026-07-20', date_fin: '2026-07-21', recurrence: 'annuelle_fixe' }] })
  // ⚠ 2026 EN PREMIÈRE PAGE, 2027 EN SECONDE (constat 6 de la review du
  // 7 décembre 2026) : une lecture coupée à 1000 lignes ne verrait que 2026,
  // la croirait dernière, et recréerait 2027. Avant, les deux étaient en
  // seconde page : une lecture coupée n'en voyait aucune, et rendait 0 aussi.
  const [f26, f27] = de(db, 'Fête')
  f26.id = '00000000-0000-4000-8000-000000000001'
  f27.id = 'ffffffff-ffff-4fff-8fff-ffffffffffff'
  // Et une série TOUT ENTIÈRE en seconde page : une lecture coupée ne la
  // verrait jamais, donc elle ne reviendrait jamais.
  de(db, 'Salon')[0].id = 'ffffffff-ffff-4fff-8fff-fffffffffffe'
  const b = await R.faireRevenirLesEvenements({ errors: [] }, { supabase: db, now: () => midiParis('2026-08-01') })
  assert.equal(b.creees, 1)
  assert.deepEqual(de(db, 'Salon').map(l => l.date_debut), ['2026-07-20', '2027-07-20'])
  assert.equal(de(db, 'Fête').length, 2, 'la dernière édition, fixée par l’hôte, est bien vue')
  assert.ok(db.journal.filter(s => s.table === 'yield_events' && s.op === 'select').length >= 2, 'au moins deux pages')
})

// ─── 7. L'écran et la page ───────────────────────────────────────────────────

const { reponseEcran, monter } = require('./outils/banc-evenements')
const CLE = 'evenement:fete_de_la_ville'
const FETE = { id: 'ev-fete', nom: 'Fête de la ville', segment: CLE, date_debut: '2027-06-11', date_fin: '2027-06-13', recurrence: 'annuelle_fixe', reconduit_auto: true }

test('l’écran porte la récurrence, la marque et les dates de SA ligne pour un événement déclaré — rien pour les autres', async () => {
  const d = await reponseEcran({ evenementsEnPlus: [FETE] })
  const e = d.evenements.find(x => x.cle === CLE)
  assert.deepEqual([e.id, e.recurrence, e.reconduit_auto, e.ligne], ['ev-fete', 'annuelle_fixe', true, { debut: '2027-06-11', fin: '2027-06-13' }])
  const c = d.evenements.find(x => x.famille !== 'mien')
  assert.equal('recurrence' in c, false)
})

const entete = (b, cle) => b.$$('[data-ouvrir]').find(x => x.dataset.ouvrir.startsWith(cle + '|') && !x.closest('[data-bind="frise"]'))
const carte = (b, cle) => b.$$('[data-ev]').find(x => x.dataset.ev.startsWith(cle + '|'))
const ecritures = (b) => b.journal.fetch.filter(f => f.url.split('?')[0] === '/api/yield-evenements')
const lectures = (b) => b.journal.fetch.filter(f => f.url.startsWith('/api/ecran/evenements') && f.methode === 'GET')
function taper (b, sel, valeur) {
  const el = b.$(sel)
  el.value = valeur
  el.dispatchEvent(new b.w.Event('input', { bubbles: true }))
}
async function basculer (b, sel, valeur = null) {
  const el = valeur == null ? b.$(sel) : b.$$(sel).find(x => x.value === valeur)
  if (el.type === 'checkbox') el.checked = !el.checked; else el.checked = true
  el.dispatchEvent(new b.w.Event('change', { bubbles: true }))
  await b.attendre(6)
}
// La réponse d'écran après un geste : les mêmes, avec l'événement modifié.
const avec = (d, modif) => ({ ...d, evenements: d.evenements.map(e => (e.cle === CLE ? { ...e, ...modif } : e)) })

test('LE TEST QUI COMPTE : « Modifier les dates » part des dates de la LIGNE, envoie l’identifiant, puis rouvre l’événement à ses nouvelles dates', async () => {
  const d = await reponseEcran({ evenementsEnPlus: [FETE] })
  const apres = await reponseEcran({ evenementsEnPlus: [{ ...FETE, date_debut: '2027-06-18', date_fin: '2027-06-20', reconduit_auto: false }] })
  let lu = 0
  const b = await monter({
    ecran: async () => (++lu === 1 ? d : apres),
    ecriture: async (methode, corps) => ({ status: 200, corps: { evenement: { id: 'ev-fete', nom: 'Fête de la ville', date_debut: corps.debut, date_fin: corps.fin },
      suivies: [{ id: 'ev-fete-2028', debut: '2028-06-18', fin: '2028-06-20' }], non_suivies: [] } })
  })
  await b.cliquer(entete(b, CLE))
  assert.match(carte(b, CLE).textContent, /revenu tout seul/)
  await b.cliquer(b.$('[data-pied="dates"]'))
  assert.equal(b.$('[data-dates-champ="debut"]').value, '2027-06-11')
  assert.equal(b.$('[data-dates-champ="fin"]').value, '2027-06-13')
  assert.equal(b.d.activeElement, b.$('[data-dates-champ="debut"]'))
  taper(b, '[data-dates-champ="debut"]', '2027-06-18')
  taper(b, '[data-dates-champ="fin"]', '2027-06-20')
  await b.cliquer(b.$('[data-dates-enregistrer]'))
  await b.attendre(6)
  const e = ecritures(b)
  assert.equal(e.length, 1)
  assert.equal(e[0].methode, 'PATCH')
  assert.deepEqual(e[0].corps, { bien: d.bien, id: 'ev-fete', debut: '2027-06-18', fin: '2027-06-20' })
  assert.equal(lectures(b).length, 2, 'l’écran est relu')
  const h = entete(b, CLE)
  assert.ok(h.dataset.ouvrir.endsWith('|2027-06-18'), 'rouvert par l’identifiant de sa ligne, à ses nouvelles dates')
  assert.equal(h.getAttribute('aria-expanded'), 'true')
  assert.match(carte(b, CLE).textContent, /Les dates de « Fête de la ville » sont modifiées\./)
  assert.match(carte(b, CLE).textContent, /L’édition revenue toute seule suit/)
  assert.doesNotMatch(carte(b, CLE).textContent, /revenu tout seul/, 'retouchée par l’hôte, elle ne le dit plus')
})

test('un refus garde les dates tapées et marque le champ ; sans dates valides rien ne part', async () => {
  const d = await reponseEcran({ evenementsEnPlus: [FETE] })
  const b = await monter({ ecran: async () => d, ecriture: async () => ({ status: 400, corps: { error: 'chevauche_une_autre_edition' } }) })
  await b.cliquer(entete(b, CLE))
  await b.cliquer(b.$('[data-pied="dates"]'))
  taper(b, '[data-dates-champ="fin"]', '2027-06-01')
  await b.cliquer(b.$('[data-dates-enregistrer]'))
  assert.match(b.$('[role="alert"]').textContent, /La dernière nuit est avant la première\./)
  assert.equal(ecritures(b).length, 0)
  taper(b, '[data-dates-champ="fin"]', '2027-06-14')
  await b.cliquer(b.$('[data-dates-enregistrer]'))
  await b.attendre(4)
  assert.equal(ecritures(b).length, 1)
  assert.match(b.$('[role="alert"]').textContent, /chevauchent une autre édition/)
  assert.equal(b.$('[data-dates-champ="fin"]').value, '2027-06-14')
  assert.equal(b.$('[data-dates-champ="debut"]').getAttribute('aria-invalid'), 'true')
  await b.cliquer(b.$('[data-dates-annuler]'))
  assert.equal(b.$('[data-dates-champ="debut"]'), null)
  assert.equal(b.d.activeElement, b.$('[data-pied="dates"]'))
})

test('LE TEST QUI COMPTE : couper l’interrupteur — 409, la confirmation NOMME l’édition retirée, puis la confirmation renvoie son nombre', async () => {
  const d = await reponseEcran({ evenementsEnPlus: [FETE] })
  const apres = { ...d, evenements: d.evenements.filter(e => e.cle !== CLE) }
  let lu = 0
  const corps = []
  const b = await monter({
    ecran: async () => (++lu === 1 ? d : apres),
    ecriture: async (methode, c) => {
      corps.push(c)
      // Ce que le vrai writer rend : l'édition ouverte, revenue seule et pas
      // commencée, est elle-même retirée (décision 8).
      if (!c.confirme || c.confirme.retirees !== 1) return { status: 409, corps: { error: 'a_confirmer', retirees: [{ id: 'ev-fete', debut: '2027-06-11', fin: '2027-06-13' }] } }
      return { status: 200, corps: { recurrence: 'ponctuelle', editions: 2, retirees: [{ id: 'ev-fete', debut: '2027-06-11', fin: '2027-06-13' }], creee: null } }
    }
  })
  await b.cliquer(entete(b, CLE))
  const caseRec = b.$('[data-pied-rec="recurrent"]')
  assert.equal(caseRec.checked, true)
  assert.equal(b.$$('[data-pied-rec="sorte"]').find(x => x.checked).value, 'fixe')
  await basculer(b, '[data-pied-rec="recurrent"]')
  assert.deepEqual(corps[0], { bien: d.bien, id: 'ev-fete', recurrence: 'ponctuelle', confirme: { retirees: 0 } })
  assert.match(carte(b, CLE).textContent, /ne reviendra plus tout seul/)
  assert.match(carte(b, CLE).textContent, /11 juin 2027/)
  assert.equal(b.d.activeElement, b.$('[data-pied-confirmer]'))
  assert.equal(lectures(b).length, 1, 'rien n’est relu : rien n’est écrit')
  await b.cliquer(b.$('[data-pied-confirmer]'))
  await b.attendre(6)
  assert.deepEqual(corps[1], { bien: d.bien, id: 'ev-fete', recurrence: 'ponctuelle', confirme: { retirees: 1 } })
  assert.equal(lectures(b).length, 2)
  assert.equal(carte(b, CLE), undefined, 'retirée, elle sort de la liste')
  assert.match(b.$('[data-bind="annonce"]').textContent, /« Fête de la ville » ne vaut plus qu’une fois\. Retirée\(s\) : 11 juin 2027/)
})

test('annuler la confirmation de retrait n’écrit rien et remet l’interrupteur à l’état du serveur', async () => {
  const d = await reponseEcran({ evenementsEnPlus: [FETE] })
  const b = await monter({ ecran: async () => d, ecriture: async () => ({ status: 409, corps: { error: 'a_confirmer', retirees: [{ id: 'x', debut: '2028-06-11', fin: '2028-06-13' }] } }) })
  await b.cliquer(entete(b, CLE))
  await basculer(b, '[data-pied-rec="recurrent"]')
  await b.cliquer(b.$('[data-pied-annuler]'))
  assert.equal(ecritures(b).length, 1, 'seul l’essai sans confirmation est parti')
  assert.equal(b.$('[data-pied-rec="recurrent"]').checked, true)
  assert.equal(b.d.activeElement, b.$('[data-pied-rec="recurrent"]'))
})

test('passer à « date variable » envoie la récurrence du writer ; la date fixe annonce l’édition créée', async () => {
  const d = await reponseEcran({ evenementsEnPlus: [{ ...FETE, recurrence: 'ponctuelle', reconduit_auto: false }] })
  const corps = []
  const b = await monter({
    ecran: async () => d,
    ecriture: async (m, c) => { corps.push(c); return { status: 200, corps: { recurrence: c.recurrence, editions: 1, retirees: [], creee: c.recurrence === 'annuelle_fixe' ? { id: 'n', nom: 'Fête de la ville', debut: '2028-06-11', fin: '2028-06-13' } : null } } }
  })
  await b.cliquer(entete(b, CLE))
  assert.equal(b.$('[data-pied-rec-sorte]').hidden, true)
  // ⚠ ALLUMER DEMANDE D'ABORD LA SORTE (constat 10) : rien ne part encore.
  await basculer(b, '[data-pied-rec="recurrent"]')
  assert.equal(corps.length, 0, 'rien n’est envoyé avant le choix de la sorte')
  assert.equal(b.$('[data-pied-rec-sorte]').hidden, false)
  assert.equal(b.$$('[data-pied-rec="sorte"]').some(x => x.checked), false, 'aucune sorte n’est choisie d’office')
  assert.equal(b.d.activeElement, b.$('[data-pied-rec="sorte"]'))
  // Décocher avant de choisir : rien n'est parti, rien ne part.
  await basculer(b, '[data-pied-rec="recurrent"]')
  assert.equal(corps.length, 0)
  assert.equal(b.$('[data-pied-rec-sorte]').hidden, true)
  await basculer(b, '[data-pied-rec="recurrent"]')
  await basculer(b, '[data-pied-rec="sorte"]', 'fixe')
  assert.equal(corps[0].recurrence, 'annuelle_fixe')
  assert.match(carte(b, CLE).textContent, /revient chaque année, aux mêmes dates : l’édition .*2028.* est créée/)
  // La sorte, sur un événement dont l'interrupteur est allumé.
  const d2 = avec(d, { recurrence: 'annuelle_fixe' })
  const corps2 = []
  const b2 = await monter({ ecran: async () => d2, ecriture: async (m, c) => { corps2.push(c); return { status: 200, corps: { recurrence: c.recurrence, editions: 1, retirees: [], creee: null } } } })
  await b2.cliquer(entete(b2, CLE))
  await basculer(b2, '[data-pied-rec="sorte"]', 'variable')
  assert.deepEqual(corps2.map(c => c.recurrence), ['annuelle_ajustable'])
  assert.match(carte(b2, CLE).textContent, /revient chaque année, à des dates qui changent\./)
})

test('une date commerciale ou un officiel n’ont ni dates à modifier ni interrupteur ; sans droit d’écrire, rien', async () => {
  const d = await reponseEcran({ evenementsEnPlus: [FETE] })
  const b = await monter({ ecran: async () => d })
  await b.cliquer(entete(b, 'commercial:saint_valentin'))
  assert.equal(b.$('[data-pied="dates"]'), null)
  assert.equal(b.$('[data-pied-rec]'), null)
  const b2 = await monter({ ecran: async () => ({ ...d, droits_ecriture: false }) })
  await b2.cliquer(entete(b2, CLE))
  assert.equal(b2.$('[data-pied="dates"]'), null)
  assert.equal(b2.$('[data-pied-rec]'), null)
})

test('un écran sans récurrence (serveur d’avant l’étape 2) ne montre pas d’interrupteur qui mentirait', async () => {
  const d = await reponseEcran()
  const b = await monter({ ecran: async () => d })
  await b.cliquer(entete(b, 'evenement:salon_du_chocolat'))
  assert.ok(b.$('[data-pied="dates"]'))
  assert.equal(b.$('[data-pied-rec]'), null)
})

// ─── 8. Les correctifs de la review du 7 décembre 2026 ───────────────────────

test('LE TEST QUI COMPTE (review 1) : couper DEPUIS l’édition revenue seule la retire elle-même — le cas le plus courant', async () => {
  // L'écran ne montre que les 12 prochains mois : l'édition saisie par l'hôte
  // est passée, la seule visible est celle revenue seule.
  const db = base({ evenements: [
    { nom: 'Fête', date_debut: '2026-07-14', date_fin: '2026-07-16', recurrence: 'annuelle_fixe' },
    { nom: 'Fête', date_debut: '2027-07-14', date_fin: '2027-07-16', recurrence: 'annuelle_fixe', reconduit_auto: true }
  ] })
  const [, y] = de(db, 'Fête')
  const a = await E.changerRecurrence(db, { userId: COMPTE, propertyId: BIEN, id: y.id, recurrence: 'ponctuelle', aujourdHui: '2026-12-07' })
  assert.deepEqual(a, { a_confirmer: true, retirees: [{ id: y.id, debut: '2027-07-14', fin: '2027-07-16' }] })
  const r = await E.changerRecurrence(db, { userId: COMPTE, propertyId: BIEN, id: y.id, recurrence: 'ponctuelle', aujourdHui: '2026-12-07', confirme: { retirees: 1 } })
  assert.equal(r.retirees.length, 1)
  assert.deepEqual(de(db, 'Fête').map(l => [l.date_debut, l.recurrence]), [['2026-07-14', 'ponctuelle']])
  // Et le cron du lendemain ne la recrée pas.
  const b = await R.faireRevenirLesEvenements({ errors: [] }, { supabase: db, now: () => midiParis('2026-12-08') })
  assert.equal(b.creees, 0)
})

test('LE TEST QUI COMPTE (review 3) : la chaîne qui suit s’arrête à la première édition de l’hôte, et une édition commencée ne bouge pas', async () => {
  const db = base({ evenements: [
    { nom: 'Fête', date_debut: '2025-07-14', date_fin: '2025-07-16', recurrence: 'annuelle_fixe' },
    { nom: 'Fête', date_debut: '2026-07-14', date_fin: '2026-07-16', recurrence: 'annuelle_fixe' },
    { nom: 'Fête', date_debut: '2027-07-14', date_fin: '2027-07-16', recurrence: 'annuelle_fixe', reconduit_auto: true }
  ] })
  const [a, b, c] = de(db, 'Fête')
  await E.modifierDates(db, { userId: COMPTE, propertyId: BIEN, id: a.id, debut: '2025-07-20', fin: '2025-07-22', aujourdHui: '2026-12-07' })
  assert.deepEqual([b.date_debut, c.date_debut], ['2026-07-14', '2027-07-14'], '2027 descend de 2026, fixée par l’hôte : elle ne suit pas 2025')

  const db2 = base({ evenements: [
    { nom: 'Fête', date_debut: '2025-12-01', date_fin: '2025-12-20', recurrence: 'annuelle_fixe' },
    { nom: 'Fête', date_debut: '2026-12-01', date_fin: '2026-12-20', recurrence: 'annuelle_fixe', reconduit_auto: true }
  ] })
  const [x, y] = de(db2, 'Fête')
  const r = await E.modifierDates(db2, { userId: COMPTE, propertyId: BIEN, id: x.id, debut: '2025-12-02', fin: '2025-12-21', aujourdHui: '2026-12-07' })
  assert.equal(y.date_debut, '2026-12-01', 'en cours : ses prix vivent déjà')
  assert.deepEqual(r.non_suivies.map(n => n.motif), ['deja_commencee'])
})

test('LE TEST QUI COMPTE (décision 10) : supprimer une édition À VENIR d’une date fixe arrête son retour — le cron ne la recrée pas', async () => {
  const db = base({ evenements: [
    { nom: 'Fête', date_debut: '2026-07-14', date_fin: '2026-07-16', recurrence: 'annuelle_fixe' },
    { nom: 'Fête', date_debut: '2027-07-14', date_fin: '2027-07-16', recurrence: 'annuelle_fixe', reconduit_auto: true }
  ] })
  const [x, y] = de(db, 'Fête')
  const r = await E.supprimerEvenement(db, { propertyId: BIEN, id: y.id, aujourdHui: '2026-12-07' })
  assert.deepEqual(r, { supprimees: 1, retour_arrete: true })
  assert.equal(x.recurrence, 'ponctuelle')
  const ordre = db.journal.filter(s2 => s2.op === 'update' || s2.op === 'delete').map(s2 => s2.op)
  assert.deepEqual(ordre, ['update', 'delete'], 'la récurrence d’abord : un échec entre les deux ne laisse rien revenir')
  const b = await R.faireRevenirLesEvenements({ errors: [] }, { supabase: db, now: () => midiParis('2026-12-08') })
  assert.equal(b.creees, 0)
  assert.equal(de(db, 'Fête').length, 1)
})

test('supprimer une édition FINIE (correction de l’historique) ne touche pas au retour ; sans jour, la suppression d’avant', async () => {
  const db = base({ evenements: [
    { nom: 'Fête', date_debut: '2025-07-14', date_fin: '2025-07-16', recurrence: 'annuelle_fixe' },
    { nom: 'Fête', date_debut: '2026-07-14', date_fin: '2026-07-16', recurrence: 'annuelle_fixe' }
  ] })
  const [a, b] = de(db, 'Fête')
  const r = await E.supprimerEvenement(db, { propertyId: BIEN, id: a.id, aujourdHui: '2026-12-07' })
  assert.deepEqual(r, { supprimees: 1 })
  assert.equal(b.recurrence, 'annuelle_fixe')
  const db2 = base({ evenements: [{ nom: 'Fête', date_debut: '2027-07-14', date_fin: '2027-07-16', recurrence: 'annuelle_fixe' }] })
  assert.deepEqual(await E.supprimerEvenement(db2, { propertyId: BIEN, id: de(db2, 'Fête')[0].id }), { supprimees: 1 })
})

test('LE TEST QUI COMPTE (review 4) : créer un événement à date fixe fait revenir l’édition suivante TOUT DE SUITE si elle tombe dans les 12 mois', async () => {
  const db = base()
  const api = chargerApi(db)
  const d0 = plus(JOUR, -5)
  const r = await appeler(api, { nom: 'Fête', debut: d0, fin: plus(d0, 2), recurrence: 'annuelle_fixe' }, 'POST')
  assert.equal(r.code, 201)
  assert.deepEqual(r.corps.revenue && [r.corps.revenue.debut, r.corps.revenue.fin], [anSuivant(d0), plus(anSuivant(d0), 2)])
  assert.deepEqual(de(db, 'Fête').map(l => l.reconduit_auto), [false, true])
  const p = await appeler(api, { nom: 'Salon', debut: d0, fin: plus(d0, 1), recurrence: 'ponctuelle' }, 'POST')
  assert.equal(p.corps.revenue, undefined)
  assert.equal(de(db, 'Salon').length, 1)
})

test('l’endpoint DELETE dit quand le retour est arrêté', async () => {
  const d0 = plus(JOUR, 30)
  const db = base({ evenements: [{ nom: 'Fête', date_debut: d0, date_fin: plus(d0, 2), recurrence: 'annuelle_fixe' }] })
  const [x] = de(db, 'Fête')
  const api = chargerApi(db)
  const rep = { code: null, corps: null, entetes: {} }
  const res = { setHeader (k, v) { rep.entetes[k] = v }, status (c) { rep.code = c; return res }, json (o) { rep.corps = o; return res } }
  await api({ method: 'DELETE', query: { bien: BIEN, id: x.id }, body: {} }, res)
  assert.deepEqual([rep.code, rep.corps], [200, { supprimees: 1, retour_arrete: true }])
})

test('LE TEST QUI COMPTE (review 8) : le cron relit la série avant d’écrire — un geste de l’hôte entre-temps n’est pas défait', async () => {
  let fait = false
  const db = base({
    evenements: [{ nom: 'Fête', date_debut: '2026-07-14', date_fin: '2026-07-16', recurrence: 'annuelle_fixe' }],
    // Juste après la lecture de TOUTE la table (ordonnée par id), l'hôte coupe.
    crochet: (st, tables) => {
      if (!fait && st.table === 'yield_events' && st.op === 'select' && st.ordre === 'id') {
        fait = true
        for (const l of tables.yield_events) l.recurrence = 'ponctuelle'
      }
    }
  })
  const b = await R.faireRevenirLesEvenements({ errors: [] }, { supabase: db, now: () => midiParis('2026-08-01') })
  assert.equal(fait, true)
  assert.equal(b.creees, 0)
  assert.equal(de(db, 'Fête').length, 1)
})

test('page : supprimer un événement à date fixe prévient qu’il ne reviendra plus, et l’annonce le confirme', async () => {
  const d = await reponseEcran({ evenementsEnPlus: [FETE] })
  let lu = 0
  const b = await monter({
    ecran: async () => (++lu === 1 ? d : { ...d, evenements: d.evenements.filter(e => e.cle !== CLE) }),
    ecriture: async () => ({ status: 200, corps: { supprimees: 1, retour_arrete: true } })
  })
  await b.cliquer(entete(b, CLE))
  await b.cliquer(b.$('[data-pied="supprimer"]'))
  assert.match(carte(b, CLE).textContent, /Il ne reviendra plus tout seul chaque année/)
  await b.cliquer(b.$('[data-pied-confirmer]'))
  await b.attendre(6)
  assert.match(b.$('[data-bind="annonce"]').textContent, /« Fête de la ville » est supprimé, et ne reviendra plus tout seul chaque année\./)
})

test('page : un ajout à date fixe dit l’édition déjà revenue', async () => {
  const d = await reponseEcran()
  const JAZZ = { cle: 'evenement:festival_de_jazz', type: 'evenement', famille: 'mien', nom: 'Festival de jazz', origine: 'declare',
    droits: { supprimable: true, desactivable: false, ajustable: true }, id: 'ev-jazz', actif: true, debut: '2027-07-02', fin: '2027-07-04',
    nuits: ['2027-07-02', '2027-07-03', '2027-07-04'], date_fixe: false, complete: true, largeur: { avant: null, apres: null },
    reglage_d_avant: null, positions: [], week_ends: [], annee: 2027, annees: [] }
  let lu = 0
  const b = await monter({
    ecran: async () => (++lu === 1 ? d : { ...d, evenements: [...d.evenements, JAZZ].sort((a, x) => a.debut.localeCompare(x.debut)) }),
    ecriture: async () => ({ status: 201, corps: { evenement: { id: 'ev-jazz' }, revenue: { id: 'r', debut: '2028-07-02', fin: '2028-07-04' } } })
  })
  await b.cliquer(b.$('[data-bind="ajouter"]'))
  for (const [k, v] of [['nom', 'Festival de jazz'], ['debut', '2027-07-02'], ['fin', '2027-07-04']]) {
    const el = b.$(`[data-nouvel-champ="${k}"]`); el.value = v; el.dispatchEvent(new b.w.Event('input', { bubbles: true }))
  }
  await b.cliquer(b.$('[data-nouvel-creer]'))
  await b.attendre(6)
  assert.match(carte(b, 'evenement:festival_de_jazz').textContent, /est ajouté\. Il revient chaque année : l’édition .*2028.* est déjà créée\./)
})

test('LE TEST QUI COMPTE (review 9) : une panne sur l’interrupteur relit l’écran — il montre ce que le serveur a vraiment', async () => {
  const d = await reponseEcran({ evenementsEnPlus: [FETE] })
  let lu = 0
  const b = await monter({
    ecran: async () => (++lu === 1 ? d : avec(d, { recurrence: 'ponctuelle' })),
    ecriture: async () => ({ status: 503, corps: { error: 'ecriture_impossible' } })
  })
  await b.cliquer(entete(b, CLE))
  await basculer(b, '[data-pied-rec="recurrent"]')
  await b.attendre(6)
  assert.equal(lectures(b).length, 2, 'relu après la panne')
  assert.equal(b.$('[data-pied-rec="recurrent"]').checked, false, 'la récurrence avait été écrite : l’écran le montre')
  assert.match(carte(b, CLE).textContent, /panne : l’écran est relu/)
})

test('la migration est rejouable et son contrôle est vert ; sans elle, il ne l’est pas', async () => {
  const fs = require('node:fs')
  const lire = f => fs.readFileSync(path.join(__dirname, '..', 'migrations', f), 'utf8')
  const { PGlite } = await import('@electric-sql/pglite')
  const db = new PGlite()
  await db.exec(`create table public.yield_events (id uuid primary key default gen_random_uuid(), user_id uuid not null,
    property_id uuid not null, nom text not null, date_debut date not null, date_fin date not null,
    recurrence text not null default 'ponctuelle');`)
  const CONTROLE = lire('2026-12-07-controle-yield-evenements-retour-auto.sql')
  const avant = (await db.query(CONTROLE).catch(() => ({ rows: [{ ok: false }] }))).rows
  assert.ok(avant.some(l => l.ok === false))
  await db.exec(lire('2026-12-07-yield-evenements-retour-auto.sql'))
  await db.exec(lire('2026-12-07-yield-evenements-retour-auto.sql'))
  const r = await db.query(CONTROLE)
  assert.equal(r.rows.length, 3)
  for (const l of r.rows) assert.equal(l.ok, true, `${l.controle} : ${l.detail}`)
  await db.query(`insert into yield_events (user_id, property_id, nom, date_debut, date_fin) values (gen_random_uuid(), gen_random_uuid(), 'X', '2027-01-01', '2027-01-02')`)
  assert.equal((await db.query('select reconduit_auto from yield_events')).rows[0].reconduit_auto, false, 'par défaut : saisie par l’hôte')
})
