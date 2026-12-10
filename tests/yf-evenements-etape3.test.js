// tests/yf-evenements-etape3.test.js — sous-lot 4d, étape 3 : les DATES
// VARIABLES (docs/specs/spec-yf-ecran-evenements.md §19.11 ; décisions de
// Thierry du 2 et du 8 décembre 2026).
//
// Ce que ces tests gardent :
//   - les règles PURES : la période probable (place dans le mois, élargie,
//     rabotée), le rappel proposé, l'édition probable qui revient ;
//   - le writer (`lib/yield/evenements.js`) sur une base EN MÉMOIRE qui applique
//     ses filtres et l'index unique — création, resserrement, « les dates sont
//     les bonnes », changement du rappel, interrupteur, suppression ;
//   - la tâche du cron (`lib/yield/retour-evenements.js`) : le retour, puis les
//     rappels du jour — une fois, réservés avant l'envoi, rendus sur un échec ;
//   - l'endpoint (`POST` et `PATCH /api/yield-evenements`) de bout en bout ;
//   - le texte de la notification, l'écran, la PAGE (banc jsdom) et la carte
//     d'Aujourd'hui.

process.env.SUPABASE_URL = process.env.SUPABASE_URL || 'http://localhost:54321'
process.env.SUPABASE_SERVICE_KEY = process.env.SUPABASE_SERVICE_KEY || 'test-key'

const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')
const crypto = require('node:crypto')
const Module = require('node:module')

const E = require('../lib/yield/evenements')

const BIEN = '22222222-2222-4222-8222-222222222222'
const ARCHIVE = '44444444-4444-4444-8444-444444444444'
const COMPTE = '11111111-1111-4111-8111-111111111111'
const uuid = () => crypto.randomUUID()

// ─── Une base en mémoire (même fidélité que celle de l'étape 2) ──────────────
function base ({ evenements = [], biens = null, panne = null, crochet = null } = {}) {
  const tables = {
    yield_events: evenements.map(e => ({ id: uuid(), user_id: COMPTE, property_id: BIEN, recurrence: 'ponctuelle',
      parent_segment: null, reconduit_de: null, reconduit_auto: false, dates_probables: false, rappel_le: null,
      rappel_envoye_le: null, ...e })),
    properties: biens || [
      { id: BIEN, user_id: COMPTE, name: 'La bulle', zone_scolaire: 'C', provider_property_id: 'p-1', archive_le: null },
      { id: ARCHIVE, user_id: COMPTE, name: 'Colomiers', zone_scolaire: 'C', provider_property_id: 'p-9', archive_le: '2026-11-01T00:00:00Z' }
    ],
    cron_logs: []
  }
  const journal = []
  const passe = (l, [op, c, v]) => {
    if (op === 'eq') return String(l[c]) === String(v)
    if (op === 'in') return v.map(String).includes(String(l[c]))
    if (op === 'gt') return l[c] > v
    if (op === 'gte') return l[c] >= v
    if (op === 'lte') return l[c] != null && l[c] <= v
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
      if (panne && panne(st)) return { data: null, error: panne(st) }
      const rendu = executerSansCrochet()
      if (crochet) crochet(st, tables)
      return rendu
    }
    function executerSansCrochet () {
      if (st.op === 'select') {
        let r = choisies()
        if (st.ordre) r = [...r].sort((a, b) => String(a[st.ordre]).localeCompare(String(b[st.ordre])))
        if (st.limite != null) r = r.slice(0, st.limite)
        return { data: r.map(projeter), error: null }
      }
      if (st.op === 'insert') {
        const l = { id: uuid(), reconduit_auto: false, reconduit_de: null, parent_segment: null,
          dates_probables: false, rappel_le: null, rappel_envoye_le: null, ...st.charge }
        if (tables[table].some(x => x.property_id === l.property_id && x.nom === l.nom && x.date_debut === l.date_debut)) {
          return { data: null, error: { code: '23505', message: 'duplicate key' } }
        }
        // La contrainte CHECK de la migration : une période probable a son rappel.
        if (table === 'yield_events' && l.dates_probables && !l.rappel_le) {
          return { data: null, error: { code: '23514', message: 'yield_events_rappel_si_probable' } }
        }
        tables[table].push(l)
        return { data: [projeter(l)], error: null }
      }
      if (st.op === 'update') {
        const r = choisies()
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
      select (c) { st.colonnes = c; return q },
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
const de = (db, nom) => db.tables.yield_events.filter(l => l.nom === nom).sort((a, b) => a.date_debut.localeCompare(b.date_debut))

// ─── 1. Les règles pures ─────────────────────────────────────────────────────

test('LE TEST QUI COMPTE : la période probable part de la PLACE dans le mois, élargie d’une semaine de chaque côté', () => {
  // Le 11 juillet 2026 est le 2e samedi ; en 2027, le 2e samedi est le 10.
  const p = E.periodeProbable({ date_debut: '2026-07-11', date_fin: '2026-07-12' }, 2027)
  assert.deepEqual([p.debut, p.fin, p.marge, p.repli], ['2027-07-03', '2027-07-18', 7, false])
  assert.equal(E.MARGE_PROBABLE_JOURS, 7)
})

test('une place qui n’existe pas l’année visée (un 5e dimanche) retombe sur les mêmes jours, et le dit', () => {
  // 29 mars 2026 : 5e dimanche. Mars 2027 n'en a que quatre.
  const p = E.periodeProbable({ date_debut: '2026-03-29', date_fin: '2026-03-29' }, 2027)
  assert.deepEqual([p.debut, p.fin, p.repli], ['2027-03-22', '2027-04-05', true])
})

test('la marge se rabote plutôt que de produire une période que le writer refuserait (200 jours)', () => {
  const p = E.periodeProbable({ date_debut: '2026-01-01', date_fin: '2026-07-14' }, 2027)
  assert.equal(p.marge, 2)
  const jours = (Date.parse(`${p.fin}T00:00:00Z`) - Date.parse(`${p.debut}T00:00:00Z`)) / 864e5 + 1
  assert.ok(jours <= E.DUREE_MAX_JOURS, `${jours} jours`)
})

test('le rappel proposé : trois mois avant, ramené à la fin d’un mois plus court, jamais dans le passé', () => {
  assert.equal(E.RAPPEL_MOIS_AVANT, 3)
  assert.equal(E.rappelParDefaut('2027-07-03', '2026-12-08'), '2027-04-03')
  assert.equal(E.rappelParDefaut('2027-05-31', '2026-12-08'), '2027-02-28')
  assert.equal(E.rappelParDefaut('2027-01-15', '2026-12-08'), '2026-12-08', 'le 15 octobre est passé : aujourd’hui')
  assert.equal(E.rappelParDefaut('pas une date', '2026-12-08'), null)
})

test('LE TEST QUI COMPTE : l’édition probable revient dès que son début entre dans les 12 mois, jamais depuis une probable', () => {
  const festival = { id: 'f26', nom: 'Festival', date_debut: '2026-07-11', date_fin: '2026-07-12', recurrence: 'annuelle_ajustable' }
  assert.deepEqual((({ debut, fin, rappel }) => ({ debut, fin, rappel }))(E.prochaineEditionVariable([festival], '2026-08-01')),
    { debut: '2027-07-03', fin: '2027-07-18', rappel: '2027-04-03' })
  // La limite est le 1er juillet 2027 : la période commence le 3, elle attend.
  assert.equal(E.prochaineEditionVariable([festival], '2026-07-01'), null)
  // ⚠ UNE PÉRIODE PROBABLE PAS FINIE NE FAIT RIEN REVENIR PAR-DESSUS — le 10 juillet
  // 2027, la période 2028 (1er juillet) entre pourtant dans les 12 mois.
  const probable = { ...festival, id: 'f27', date_debut: '2027-07-03', date_fin: '2027-07-18', dates_probables: true }
  assert.equal(E.prochaineEditionVariable([festival, probable], '2027-07-10'), null)
  // ⚠ FINIE SANS AVOIR ÉTÉ RESSERRÉE, ELLE NE BLOQUE PLUS LA SÉRIE (constat B1 de
  // la review), et elle ne sert jamais de source : 2028 part des VRAIES dates de
  // 2026 (le 2e samedi, le 8 juillet 2028), pas de la période devinée.
  const p28 = E.prochaineEditionVariable([festival, probable], '2027-08-01')
  assert.deepEqual([p28.depuis.id, p28.debut, p28.fin], ['f26', '2028-07-01', '2028-07-16'])
  // Une date fixe ou ponctuelle n'est pas de son ressort.
  assert.equal(E.prochaineEditionVariable([{ ...festival, recurrence: 'annuelle_fixe' }], '2026-08-01'), null)
  assert.equal(E.prochaineEditionVariable([{ ...festival, recurrence: 'ponctuelle' }], '2026-08-01'), null)
})

test('les années révolues se sautent, et un événement de début janvier commence sa période en décembre', () => {
  // Le 13 juillet 2024 est le 2e samedi ; 2025 et 2026 sont passées au 1er août 2026.
  const vieux = { id: 'v', nom: 'Festival', date_debut: '2024-07-13', date_fin: '2024-07-14', recurrence: 'annuelle_ajustable' }
  const p = E.prochaineEditionVariable([vieux], '2026-08-01')
  assert.deepEqual([p.debut, p.fin], ['2027-07-03', '2027-07-18'])
  // Le 3 janvier 2026 est le 1er samedi ; en 2027, le 2 janvier.
  const nouvelAn = { id: 'n', nom: 'Foire', date_debut: '2026-01-03', date_fin: '2026-01-04', recurrence: 'annuelle_ajustable' }
  const q = E.prochaineEditionVariable([nouvelAn], '2026-12-08')
  assert.deepEqual([q.debut, q.fin, q.rappel], ['2026-12-26', '2027-01-10', '2026-12-08'])
})

// ─── 2. Le writer ─────────────────────────────────────────────────────────────

test('LE TEST QUI COMPTE : le retour d’une date variable crée une édition PROBABLE, marquée, avec son rappel', async () => {
  const db = base({ evenements: [{ nom: 'Festival', date_debut: '2026-07-11', date_fin: '2026-07-12', recurrence: 'annuelle_ajustable' }] })
  const serie = await E.toutesLesOccurrences(db, BIEN)
  const r = await E.faireRevenirLaSerie(db, { userId: COMPTE, propertyId: BIEN, serie, aujourdHui: '2026-08-01' })
  const [a, b] = de(db, 'Festival')
  assert.equal(r.creee.id, b.id)
  assert.deepEqual([b.date_debut, b.date_fin, b.recurrence, b.reconduit_auto, b.dates_probables, b.rappel_le, b.reconduit_de],
    ['2027-07-03', '2027-07-18', 'annuelle_ajustable', true, true, '2027-04-03', a.id])
  // Une seconde fois, la probable pas finie : rien n'est empilé (le 10 juillet
  // 2027, la période 2028 entrerait pourtant dans les 12 mois).
  const encore = await E.faireRevenirLaSerie(db, { userId: COMPTE, propertyId: BIEN, serie: await E.toutesLesOccurrences(db, BIEN), aujourdHui: '2027-07-10' })
  assert.equal(encore.creee, null)
  assert.equal(de(db, 'Festival').length, 2)
})

test('créer une période probable : date variable seulement, un rappel valide, et laissé vide il vaut le rappel proposé', async () => {
  const db = base()
  const creer = (o) => E.creerEvenement(db, { userId: COMPTE, propertyId: BIEN, nom: 'Festival', debut: '2027-07-03', fin: '2027-07-18',
    recurrence: 'annuelle_ajustable', aujourdHui: '2026-12-08', ...o })
  await assert.rejects(creer({ recurrence: 'ponctuelle', datesProbables: true }), /dates probables reservees aux dates variables/)
  await assert.rejects(creer({ recurrence: 'annuelle_fixe', datesProbables: true }), /dates probables reservees aux dates variables/)
  await assert.rejects(creer({ rappel: '2027-04-01' }), /rappel sans dates probables/)
  await assert.rejects(creer({ datesProbables: true, rappel: '2026-12-01' }), /rappel dans le passe/)
  await assert.rejects(creer({ datesProbables: true, rappel: '2027-07-19' }), /rappel apres la fin/)
  await assert.rejects(creer({ datesProbables: true, rappel: '2027-02-30' }), /rappel invalide/)
  assert.equal(db.tables.yield_events.length, 0, 'aucun refus n’écrit')
  const c = await creer({ datesProbables: true, rappel: '' })
  assert.deepEqual([c.dates_probables, c.rappel_le, c.reconduit_auto], [true, '2027-04-03', false])
  // Le jour même de la fin : encore permis.
  const d = await creer({ nom: 'Autre', datesProbables: true, rappel: '2027-07-18' })
  assert.equal(d.rappel_le, '2027-07-18')
  // Sans période probable, la ligne n'envoie pas les colonnes de l'étape 3.
  const insertions = db.journal.filter(s => s.table === 'yield_events' && s.op === 'insert')
  const sans = await creer({ nom: 'Simple' })
  assert.equal('dates_probables' in db.journal.filter(s => s.op === 'insert').at(-1).charge, false)
  assert.ok(insertions.length >= 2 && sans.id)
})

test('LE TEST QUI COMPTE : resserrer une édition probable éteint l’état probable — c’est le geste attendu', async () => {
  const db = base({ evenements: [{ nom: 'Festival', date_debut: '2027-07-03', date_fin: '2027-07-18', recurrence: 'annuelle_ajustable',
    reconduit_auto: true, dates_probables: true, rappel_le: '2027-04-03' }] })
  const [x] = de(db, 'Festival')
  await E.modifierDates(db, { propertyId: BIEN, id: x.id, debut: '2027-07-10', fin: '2027-07-11', aujourdHui: '2026-12-08' })
  assert.deepEqual([x.date_debut, x.date_fin, x.dates_probables, x.reconduit_auto], ['2027-07-10', '2027-07-11', false, false])
})

test('« les dates sont les bonnes » éteint l’état probable, une seule fois, et rend l’édition à l’hôte', async () => {
  const db = base({ evenements: [{ nom: 'Festival', date_debut: '2027-07-03', date_fin: '2027-07-18', recurrence: 'annuelle_ajustable',
    reconduit_auto: true, dates_probables: true, rappel_le: '2027-04-03' }] })
  const [x] = de(db, 'Festival')
  const r = await E.confirmerDates(db, { propertyId: BIEN, id: x.id })
  assert.equal(r.evenement.id, x.id)
  assert.deepEqual([x.dates_probables, x.reconduit_auto, x.date_debut], [false, false, '2027-07-03'], 'les dates ne bougent pas')
  await assert.rejects(E.confirmerDates(db, { propertyId: BIEN, id: x.id }), /dates deja connues/)
  // ⚠ LE BIEN FILTRE : un id d'un autre logement ne se touche pas.
  await assert.rejects(E.confirmerDates(db, { propertyId: ARCHIVE, id: x.id }), /evenement introuvable/)
})

test('LE TEST QUI COMPTE : changer la date de rappel remet le rappel à envoyer — une nouvelle date est un nouveau rappel', async () => {
  const db = base({ evenements: [{ nom: 'Festival', date_debut: '2027-07-03', date_fin: '2027-07-18', recurrence: 'annuelle_ajustable',
    dates_probables: true, rappel_le: '2027-04-03', rappel_envoye_le: '2027-04-03T06:00:00Z' }] })
  const [x] = de(db, 'Festival')
  const r = await E.changerRappel(db, { propertyId: BIEN, id: x.id, rappel: '2027-05-01', aujourdHui: '2027-04-10' })
  assert.equal(r.evenement.rappel_le, '2027-05-01')
  assert.deepEqual([x.rappel_le, x.rappel_envoye_le], ['2027-05-01', null])
  await assert.rejects(E.changerRappel(db, { propertyId: BIEN, id: x.id, rappel: '2027-04-09', aujourdHui: '2027-04-10' }), /rappel dans le passe/)
  await assert.rejects(E.changerRappel(db, { propertyId: BIEN, id: x.id, rappel: '2027-07-19', aujourdHui: '2027-04-10' }), /rappel apres la fin/)
  await assert.rejects(E.changerRappel(db, { propertyId: BIEN, id: x.id, rappel: '', aujourdHui: '2027-04-10' }), /rappel requis/)
  x.dates_probables = false
  await assert.rejects(E.changerRappel(db, { propertyId: BIEN, id: x.id, rappel: '2027-05-02', aujourdHui: '2027-04-10' }), /dates deja connues/)
})

test('couper l’interrupteur retire l’édition probable créée seule, après confirmation ; supprimer une édition variable arrête le retour', async () => {
  const db = base({ evenements: [
    { nom: 'Festival', date_debut: '2026-07-11', date_fin: '2026-07-12', recurrence: 'annuelle_ajustable' },
    { nom: 'Festival', date_debut: '2027-07-03', date_fin: '2027-07-18', recurrence: 'annuelle_ajustable', reconduit_auto: true, dates_probables: true, rappel_le: '2027-04-03' }
  ] })
  const [x, y] = de(db, 'Festival')
  // Rester en « date variable » ne retire rien : l'édition est de la bonne sorte.
  const meme = await E.changerRecurrence(db, { userId: COMPTE, propertyId: BIEN, id: x.id, recurrence: 'annuelle_ajustable', aujourdHui: '2026-12-08' })
  assert.deepEqual([meme.retirees, meme.creee], [[], null])
  const a = await E.changerRecurrence(db, { userId: COMPTE, propertyId: BIEN, id: x.id, recurrence: 'ponctuelle', aujourdHui: '2026-12-08' })
  assert.deepEqual(a, { a_confirmer: true, retirees: [{ id: y.id, debut: '2027-07-03', fin: '2027-07-18', probable: true }] })
  await E.changerRecurrence(db, { userId: COMPTE, propertyId: BIEN, id: x.id, recurrence: 'ponctuelle', aujourdHui: '2026-12-08', confirme: { retirees: 1 } })
  assert.equal(de(db, 'Festival').length, 1)

  // Décision 10, étendue : sans elle, le cron recréerait le lendemain l'édition supprimée.
  const db2 = base({ evenements: [{ nom: 'Foire', date_debut: '2027-03-06', date_fin: '2027-03-07', recurrence: 'annuelle_ajustable' }] })
  const [f] = de(db2, 'Foire')
  const s = await E.supprimerEvenement(db2, { propertyId: BIEN, id: f.id, aujourdHui: '2026-12-08' })
  assert.deepEqual(s, { supprimees: 1, retour_arrete: true })
})

// ─── 3. La tâche du cron : le retour, puis les rappels ───────────────────────

const R = { faire: (...a) => require('../lib/yield/retour-evenements').faireRevenirLesEvenements(...a) }
const midiParis = (jour) => Date.parse(`${jour}T11:00:00Z`)
// La forme du bilan de `notifier` : ce qui est PARTI se compte (push, emails, sms,
// en_attente) ; `sans_canal` compte les personnes qui ont tout décoché.
function prevenir (reponse = { ok: true, push: 1, emails: 1, sms: 0, en_attente: 0, sans_canal: 0, personne_joignable: true }) {
  const appels = []
  const f = async (o) => { appels.push(o); return typeof reponse === 'function' ? reponse(o) : reponse }
  f.appels = appels
  return f
}
const probableDu = (o) => ({ nom: 'Festival', date_debut: '2027-07-03', date_fin: '2027-07-18', recurrence: 'annuelle_ajustable',
  reconduit_auto: true, dates_probables: true, rappel_le: '2027-04-03', ...o })

test('LE TEST QUI COMPTE : le jour du rappel, notification et e-mail partent UNE fois, au compte du bien, vers l’édition', async () => {
  const db = base({ evenements: [
    probableDu({}),
    probableDu({ nom: 'Plus tard', rappel_le: '2027-05-01' }),
    probableDu({ nom: 'Archivé', property_id: ARCHIVE }),
    probableDu({ nom: 'Déjà parti', rappel_envoye_le: '2027-04-02T06:00:00Z', rappel_le: '2027-04-02' }),
    { nom: 'Connu', date_debut: '2027-07-03', date_fin: '2027-07-04', recurrence: 'annuelle_ajustable', rappel_le: '2027-04-01' }
  ] })
  const notifier = prevenir()
  const res = { errors: [] }
  const b = await R.faire(res, { supabase: db, now: () => midiParis('2027-04-03'), notifier })
  assert.deepEqual(b.rappels, { dus: 2, envoyes: 1, deja: 0, archives: 1, rendus: 0, perdus: 0, incomplets: 0, erreurs: 0 })
  assert.equal(notifier.appels.length, 1)
  const [x] = de(db, 'Festival')
  assert.deepEqual(notifier.appels[0], {
    compte: COMPTE,
    code: 'dates_evenement',
    bien: { id: BIEN, ref: 'p-1' },
    donnees: { bien: 'La bulle', nom: 'Festival', debut: '2027-07-03', fin: '2027-07-18', aujourdhui: '2027-04-03' },
    chemin: `/apps/yield/evenements?bien=${BIEN}&evenement=${x.id}`,
    sujet: `dates_evenement:${x.id}`
  })
  assert.ok(x.rappel_envoye_le, 'le rappel est marqué parti')
  // Chaque rappel du se trace, meme sans accroc : un e-mail accepte ou jamais
  // tente ne rend aucune erreur, seul le compte par canal le dit.
  const t = db.tables.cron_logs.find(l => l.id === 'rappels_evenements').errors
  assert.deepEqual(t.map(l => l.quoi).sort(), ['archive', 'bilan', 'parti'])
  assert.deepEqual(t[0], { quoi: 'bilan', dus: 2, envoyes: 1, deja: 0, archives: 1, rendus: 0, perdus: 0, incomplets: 0, erreurs: 0, budget_atteint: false, tronque: 0 })
  assert.deepEqual(t.find(l => l.quoi === 'parti'), { quoi: 'parti', evenement: x.id, bien: BIEN, destinataires: null,
    push: 1, emails: 1, sms: 0, en_attente: 0, sans_canal: 0, contacts: 0, erreurs: [] })
  assert.equal(de(db, 'Plus tard')[0].rappel_envoye_le, null)
  assert.deepEqual(res.errors, [])
  // Le lendemain (forcé ici) : rien ne repart.
  await R.faire(res, { supabase: db, now: () => midiParis('2027-04-04'), notifier, forcer: true })
  assert.equal(notifier.appels.length, 1)
})

test('un envoi entièrement raté rend la réservation, et le lendemain réessaie ; des canaux décochés, non', async () => {
  const db = base({ evenements: [probableDu({})] })
  const [x] = de(db, 'Festival')
  const res = { errors: [] }
  const rate = prevenir({ ok: false, erreurs: ['lecture_impossible'] })
  const b = await R.faire(res, { supabase: db, now: () => midiParis('2027-04-03'), notifier: rate })
  assert.equal(b.rappels.rendus, 1)
  assert.equal(x.rappel_envoye_le, null)
  assert.match(res.errors[0].error, /rappel non parti : lecture_impossible/)
  const ok = prevenir()
  await R.faire(res, { supabase: db, now: () => midiParis('2027-04-04'), notifier: ok, forcer: true })
  assert.equal(ok.appels.length, 1)
  assert.ok(x.rappel_envoye_le)
  // Personne de joint parce que tout est décoché : c'est un choix, pas un échec.
  const db2 = base({ evenements: [probableDu({})] })
  const coche = prevenir({ ok: true, personne_joignable: false, sans_canal: 1 })
  const b2 = await R.faire({ errors: [] }, { supabase: db2, now: () => midiParis('2027-04-03'), notifier: coche })
  assert.deepEqual([b2.rappels.envoyes, b2.rappels.rendus], [1, 0])
  assert.ok(de(db2, 'Festival')[0].rappel_envoye_le)
})

test('LE TEST QUI COMPTE : le rappel se RÉSERVE avant d’envoyer — un passage concurrent qui l’a pris ne le renvoie pas', async () => {
  const db = base({ evenements: [probableDu({})], crochet: (st, tables) => {
    // Entre la lecture des rappels et la réservation, un autre passage le prend.
    if (st.op === 'select' && st.table === 'yield_events' && String(st.colonnes).includes('rappel_le')) {
      for (const l of tables.yield_events) l.rappel_envoye_le = '2027-04-03T10:59:00Z'
    }
  } })
  const notifier = prevenir()
  const b = await R.faire({ errors: [] }, { supabase: db, now: () => midiParis('2027-04-03'), notifier })
  assert.deepEqual([b.rappels.deja, b.rappels.envoyes], [1, 0])
  assert.equal(notifier.appels.length, 0)
})

test('une édition probable créée ce matin avec un rappel au jour même est rappelée dans le même passage', async () => {
  // Le festival du 2e samedi de janvier, au 15 décembre : la période commence
  // fin décembre, le rappel proposé (trois mois avant) est passé — aujourd'hui.
  const db = base({ evenements: [{ nom: 'Foire', date_debut: '2026-01-10', date_fin: '2026-01-11', recurrence: 'annuelle_ajustable' }] })
  const notifier = prevenir()
  const b = await R.faire({ errors: [] }, { supabase: db, now: () => midiParis('2026-12-15'), notifier })
  assert.equal(b.creees, 1)
  const [, y] = de(db, 'Foire')
  assert.deepEqual([y.dates_probables, y.rappel_le], [true, '2026-12-15'])
  assert.equal(notifier.appels.length, 1)
})

test('sans les colonnes de l’étape 3, les rappels se taisent et la tâche ne tombe pas', async () => {
  const db = base({ evenements: [], panne: (st) => (st.table === 'yield_events' && st.op === 'select' && String(st.colonnes || '').includes('rappel_le')
    ? { code: '42703', message: 'column yield_events.rappel_le does not exist' } : null) })
  const res = { errors: [] }
  const b = await R.faire(res, { supabase: db, now: () => midiParis('2027-04-03'), notifier: prevenir() })
  assert.equal(b.rappels.skipped, 'colonnes_absentes')
  assert.deepEqual(res.errors, [])
})

// ─── 4. L'endpoint ────────────────────────────────────────────────────────────

// ⚠ L'ENDPOINT LIT L'HORLOGE : les dates sont RELATIVES à aujourd'hui (Paris).
const JOUR = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Paris' }).format(new Date())
const plus = (iso, n) => new Date(Date.parse(`${iso}T00:00:00Z`) + n * 864e5).toISOString().slice(0, 10)

function chargerApi (db, { refus = null } = {}) {
  const stubs = {
    '@supabase/supabase-js': { createClient: () => db },
    '/require-permission': {
      requirePermission: async (req, res, o) => {
        if (refus) { res.status(403).json({ error: 'Droit requis' }); return { ok: false } }
        assert.deepEqual([o.domaine, o.niveau], ['reglages', 'write'])
        return { ok: true, bien: { id: BIEN, name: 'La bulle' }, accountUserId: COMPTE }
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

test('LE TEST QUI COMPTE : POST d’une période probable — date variable seulement, le rappel vide vaut le rappel proposé', async () => {
  const debut = plus(JOUR, 200)
  const db = base()
  const api = chargerApi(db)
  const code = async (c) => { const r = await appeler(api, c, 'POST'); return [r.code, r.corps.error] }
  const corps = { nom: 'Festival', debut, fin: plus(debut, 10), recurrence: 'annuelle_ajustable' }
  assert.deepEqual(await code({ ...corps, recurrence: 'ponctuelle', dates_probables: true }), [400, 'dates_probables_reservees_aux_dates_variables'])
  assert.deepEqual(await code({ ...corps, dates_probables: 'oui' }), [400, 'dates_probables_invalide'])
  assert.deepEqual(await code({ ...corps, dates_probables: true, rappel: plus(JOUR, -1) }), [400, 'rappel_dans_le_passe'])
  assert.deepEqual(await code({ ...corps, dates_probables: true, rappel: plus(debut, 11) }), [400, 'rappel_apres_la_fin'])
  assert.deepEqual(await code({ ...corps, rappel: plus(JOUR, 3) }), [400, 'rappel_sans_dates_probables'])
  assert.equal(db.tables.yield_events.length, 0)
  const r = await appeler(api, { ...corps, dates_probables: true }, 'POST')
  assert.equal(r.code, 201)
  assert.deepEqual([r.corps.evenement.dates_probables, r.corps.evenement.rappel_le], [true, E.rappelParDefaut(debut, JOUR)])
})

test('PATCH { id, dates_confirmees } et { id, rappel } : un geste à la fois, les refus parlent, le bien de la GARDE', async () => {
  const debut = plus(JOUR, 120)
  const db = base({ evenements: [probableDu({ date_debut: debut, date_fin: plus(debut, 14), rappel_le: plus(JOUR, 30), rappel_envoye_le: null })] })
  const [x] = de(db, 'Festival')
  const api = chargerApi(db)
  const code = async (c) => { const r = await appeler(api, c); return [r.code, r.corps.error] }
  assert.deepEqual(await code({ id: x.id, dates_confirmees: true, rappel: plus(JOUR, 5) }), [400, 'un_geste_a_la_fois'])
  assert.deepEqual(await code({ id: x.id, dates_confirmees: true, debut, fin: plus(debut, 2) }), [400, 'un_geste_a_la_fois'])
  assert.deepEqual(await code({ id: x.id, dates_confirmees: false }), [400, 'dates_confirmees_invalide'])
  assert.deepEqual(await code({ id: x.id, rappel: plus(JOUR, -1) }), [400, 'rappel_dans_le_passe'])
  assert.deepEqual(await code({ id: x.id, rappel: plus(debut, 15) }), [400, 'rappel_apres_la_fin'])
  assert.deepEqual(await code({ id: x.id, rappel: 'demain' }), [400, 'rappel_invalide'])
  assert.deepEqual(await code({ id: uuid(), rappel: plus(JOUR, 5) }), [404, 'evenement_introuvable'])
  assert.equal(db.journal.filter(s => s.op === 'update').length, 0, 'aucun refus n’écrit')
  const r = await appeler(api, { id: x.id, rappel: plus(JOUR, 5) })
  assert.deepEqual([r.code, r.corps.evenement.rappel], [200, plus(JOUR, 5)])
  assert.equal(r.entetes['cache-control'], 'private, no-store')
  const c = await appeler(api, { id: x.id, dates_confirmees: true })
  assert.deepEqual([c.code, c.corps.evenement.id, x.dates_probables], [200, x.id, false])
  assert.equal(c.corps.evenement.user_id, undefined, 'la réponse ne porte pas le compte')
  assert.deepEqual(await code({ id: x.id, dates_confirmees: true }), [400, 'dates_deja_connues'])
})

test('sans droit d’écrire, les deux gestes sont refusés en 403 et rien n’est écrit (le masquage ne suffit jamais)', async () => {
  const db = base({ evenements: [probableDu({})] })
  const [x] = de(db, 'Festival')
  const api = chargerApi(db, { refus: true })
  assert.equal((await appeler(api, { id: x.id, dates_confirmees: true })).code, 403)
  assert.equal((await appeler(api, { id: x.id, rappel: plus(JOUR, 5) })).code, 403)
  assert.equal(db.journal.length, 0)
})

// ─── 5. La notification ──────────────────────────────────────────────────────

test('le texte du rappel dit le logement, l’événement et la période, dans les trois langues — jamais un ordre', () => {
  const textes = require('../lib/notifications/textes')
  const d = { bien: 'La bulle', nom: 'Festival de jazz', debut: '2027-07-03', fin: '2027-07-18' }
  const fr = textes.rediger('dates_evenement', 'fr', d)
  assert.equal(fr.titre, 'Dates à préciser — La bulle')
  assert.match(fr.corps, /« Festival de jazz » est réglé sur une période probable, du 03\/07(\/2027)? au 18\/07(\/2027)?\./)
  assert.match(textes.rediger('dates_evenement', 'en', { ...d, aujourdhui: '2027-01-01' }).corps, /07\/03 to 07\/18\./)
  assert.match(textes.rediger('dates_evenement', 'es', d).titre, /Fechas por precisar/)
  // ⚠ L'ANNEE SE DIT DES QUE LA PERIODE N'EST PAS CELLE-CI (decision de
  // Thierry, 10 decembre 2026). Vecu : le premier rappel reel disait « du
  // 20/11 au 21/11 » pour novembre 2027.
  const loin = { ...d, debut: '2027-11-20', fin: '2027-11-21', aujourdhui: '2026-12-10' }
  assert.match(textes.rediger('dates_evenement', 'fr', loin).corps, /du 20\/11\/2027 au 21\/11\/2027\./)
  assert.match(textes.rediger('dates_evenement', 'en', loin).corps, /11\/20\/2027 to 11\/21\/2027\./)
  assert.match(textes.rediger('dates_evenement', 'es', loin).corps, /del 20\/11\/2027 al 21\/11\/2027\./)
  // A cheval sur deux annees : les deux se disent.
  assert.match(textes.rediger('dates_evenement', 'fr', { ...d, debut: '2026-12-28', fin: '2027-01-03', aujourdhui: '2026-12-10' }).corps, /du 28\/12\/2026 au 03\/01\/2027\./)
  // Dans l'annee en cours, rien ne change.
  assert.match(textes.rediger('dates_evenement', 'fr', { ...d, aujourdhui: '2027-04-03' }).corps, /du 03\/07 au 18\/07\./)
  // A cheval, dans les trois langues ; fin absente hors annee.
  const cheval = { ...d, debut: '2026-12-28', fin: '2027-01-03', aujourdhui: '2026-12-10' }
  assert.match(textes.rediger('dates_evenement', 'en', cheval).corps, /12\/28\/2026 to 01\/03\/2027\./)
  assert.match(textes.rediger('dates_evenement', 'es', cheval).corps, /del 28\/12\/2026 al 03\/01\/2027\./)
  assert.match(textes.rediger('dates_evenement', 'fr', { ...loin, fin: null }).corps, /période probable, le 20\/11\/2027\./)
  // L'essai depuis les reglages porte le jour de PARIS : a 23 h 30 UTC le
  // 31 decembre, c'est deja le 1er janvier.
  assert.equal(textes.exemple('dates_evenement', Date.parse('2026-12-31T23:30:00Z')).aujourdhui, '2027-01-01')
  const cat = require('../lib/notifications/catalogue').evenement('dates_evenement')
  assert.deepEqual([cat.domaine, cat.ecriture, cat.urgent, cat.groupe], ['reglages', true, false, 'prix'])
  // Notification et e-mail par défaut (décision 5), SMS décoché.
  assert.deepEqual(require('../lib/notifications/catalogue').reglageParDefaut('dates_evenement'), { push: true, email: true, sms: false, urgent: false })
  // Il ne va à aucun contact libre : il n'est dans aucune des deux listes reprises.
  const contacts = fs.readFileSync(path.join(__dirname, '..', 'lib/notifications/contacts.js'), 'utf8')
  assert.doesNotMatch(contacts, /dates_evenement/)
})

// ─── 6. L'écran et la page ───────────────────────────────────────────────────

const { reponseEcran, monter } = require('./outils/banc-evenements')
const CLE = 'evenement:festival_de_jazz'
const FESTIVAL = { id: 'ev-jazz', nom: 'Festival de jazz', segment: CLE, date_debut: '2027-07-03', date_fin: '2027-07-18',
  recurrence: 'annuelle_ajustable', reconduit_auto: true, dates_probables: true, rappel_le: '2027-04-03' }

test('l’écran porte l’état probable et le rappel de SA ligne ; des dates connues rendent `rappel_le: null`', async () => {
  const d = await reponseEcran({ evenementsEnPlus: [FESTIVAL] })
  const e = d.evenements.find(x => x.cle === CLE)
  assert.deepEqual([e.dates_probables, e.rappel_le], [true, '2027-04-03'])
  const d2 = await reponseEcran({ evenementsEnPlus: [{ ...FESTIVAL, dates_probables: false }] })
  const e2 = d2.evenements.find(x => x.cle === CLE)
  assert.deepEqual([e2.dates_probables, e2.rappel_le], [false, null])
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

test('LE TEST QUI COMPTE : une édition probable le dit — badge pour tous, rappel et deux gestes au pied pour qui peut écrire', async () => {
  const d = await reponseEcran({ evenementsEnPlus: [FESTIVAL] })
  const b = await monter({ ecran: async () => d })
  assert.match(carte(b, CLE).textContent, /dates probables/)
  await b.cliquer(entete(b, CLE))
  assert.match(carte(b, CLE).textContent, /Dates probables : à resserrer quand vous connaîtrez les vraies\. Rappel le 3 avril 2027\./)
  assert.ok(b.$('[data-pied="dates_bonnes"]'))
  assert.ok(b.$('[data-pied="rappel"]'))
  assert.ok(b.$('[data-pied="dates"]'), '« Modifier les dates » reste')
  // Un lecteur voit le badge, pas les gestes.
  const b2 = await monter({ ecran: async () => ({ ...d, droits_ecriture: false }) })
  assert.match(carte(b2, CLE).textContent, /dates probables/)
  await b2.cliquer(entete(b2, CLE))
  assert.equal(b2.$('[data-pied="dates_bonnes"]'), null)
  assert.equal(b2.$('[data-pied="rappel"]'), null)
})

test('« Les dates sont les bonnes » envoie le geste seul, relit l’écran, et dit que l’alerte est éteinte', async () => {
  const d = await reponseEcran({ evenementsEnPlus: [FESTIVAL] })
  const apres = await reponseEcran({ evenementsEnPlus: [{ ...FESTIVAL, dates_probables: false, reconduit_auto: false }] })
  let lu = 0
  const b = await monter({ ecran: async () => (++lu === 1 ? d : apres),
    ecriture: async () => ({ status: 200, corps: { evenement: { id: 'ev-jazz', nom: 'Festival de jazz', debut: '2027-07-03', fin: '2027-07-18' } } }) })
  await b.cliquer(entete(b, CLE))
  await b.cliquer(b.$('[data-pied="dates_bonnes"]'))
  await b.attendre(6)
  assert.deepEqual(ecritures(b).map(e => [e.methode, e.corps]), [['PATCH', { bien: d.bien, id: 'ev-jazz', dates_confirmees: true }]])
  assert.equal(lectures(b).length, 2)
  assert.match(carte(b, CLE).textContent, /Les dates de « Festival de jazz » sont confirmées : l’alerte est éteinte\./)
  assert.doesNotMatch(carte(b, CLE).textContent, /dates probables/)
})

test('LE TEST QUI COMPTE : « Changer la date de rappel » part du rappel actuel ; un refus garde la date tapée, marque le champ', async () => {
  const d = await reponseEcran({ evenementsEnPlus: [FESTIVAL] })
  const corps = []
  const b = await monter({ ecran: async () => d, ecriture: async (m, c) => {
    corps.push(c)
    if (c.rappel === '2026-01-01') return { status: 400, corps: { error: 'rappel_dans_le_passe' } }
    return { status: 200, corps: { evenement: { id: 'ev-jazz', nom: 'Festival de jazz', rappel: c.rappel } } }
  } })
  await b.cliquer(entete(b, CLE))
  await b.cliquer(b.$('[data-pied="rappel"]'))
  assert.equal(b.$('[data-rappel-champ]').value, '2027-04-03')
  assert.equal(b.d.activeElement, b.$('[data-rappel-champ]'))
  taper(b, '[data-rappel-champ]', '2026-01-01')
  await b.cliquer(b.$('[data-rappel-enregistrer]'))
  await b.attendre(6)
  assert.match(b.$('[role="alert"]').textContent, /Cette date de rappel est passée/)
  assert.equal(b.$('[data-rappel-champ]').value, '2026-01-01')
  assert.equal(b.$('[data-rappel-champ]').getAttribute('aria-invalid'), 'true')
  taper(b, '[data-rappel-champ]', '2027-05-10')
  await b.cliquer(b.$('[data-rappel-enregistrer]'))
  await b.attendre(6)
  assert.deepEqual(corps.at(-1), { bien: d.bien, id: 'ev-jazz', rappel: '2027-05-10' })
  assert.equal(b.$('[data-rappel-champ]'), null, 'le formulaire se ferme')
  assert.match(carte(b, CLE).textContent, /Rappel le 10 mai 2027\./)
  // Annuler n'écrit rien.
  await b.cliquer(b.$('[data-pied="rappel"]'))
  await b.cliquer(b.$('[data-rappel-annuler]'))
  assert.equal(corps.length, 2)
  assert.equal(b.d.activeElement, b.$('[data-pied="rappel"]'))
})

test('resserrer une édition probable dit que l’alerte est éteinte', async () => {
  const d = await reponseEcran({ evenementsEnPlus: [FESTIVAL] })
  const apres = await reponseEcran({ evenementsEnPlus: [{ ...FESTIVAL, date_debut: '2027-07-10', date_fin: '2027-07-11', dates_probables: false, reconduit_auto: false }] })
  let lu = 0
  const b = await monter({ ecran: async () => (++lu === 1 ? d : apres),
    ecriture: async (m, c) => ({ status: 200, corps: { evenement: { id: 'ev-jazz', nom: 'Festival de jazz', date_debut: c.debut, date_fin: c.fin }, suivies: [], non_suivies: [] } }) })
  await b.cliquer(entete(b, CLE))
  await b.cliquer(b.$('[data-pied="dates"]'))
  taper(b, '[data-dates-champ="debut"]', '2027-07-10')
  taper(b, '[data-dates-champ="fin"]', '2027-07-11')
  await b.cliquer(b.$('[data-dates-enregistrer]'))
  await b.attendre(6)
  assert.match(carte(b, CLE).textContent, /Ses dates ne sont plus probables : l’alerte est éteinte\./)
})

test('LE TEST QUI COMPTE : l’adresse `?bien=…&evenement=…` (le lien du rappel) ouvre l’édition visée', async () => {
  const d = await reponseEcran({ evenementsEnPlus: [FESTIVAL] })
  const b = await monter({ ecran: async () => d, url: `https://hs.test/apps/yield/evenements?bien=${d.bien}&evenement=ev-jazz` })
  // L'identifiant du banc n'est pas un UUID : la page n'ouvre que sur un vrai.
  assert.equal(entete(b, CLE).getAttribute('aria-expanded'), 'false')
  const ID = '55555555-5555-4555-8555-555555555555'
  const d2 = await reponseEcran({ evenementsEnPlus: [{ ...FESTIVAL, id: ID }] })
  const b2 = await monter({ ecran: async () => d2, url: `https://hs.test/apps/yield/evenements?bien=${d2.bien}&evenement=${ID}` })
  assert.equal(entete(b2, CLE).getAttribute('aria-expanded'), 'true')
  assert.ok(b2.$('[data-pied="dates_bonnes"]'))
  // Une édition qui n'est plus là : l'annonce le dit.
  const b3 = await monter({ ecran: async () => d, url: `https://hs.test/apps/yield/evenements?bien=${d.bien}&evenement=${ID}` })
  assert.match(b3.$('[data-bind="annonce"]').textContent, /L’événement de ce lien n’est plus dans la liste/)
})

test('« Nouvel événement » : « je ne connais pas encore les dates » n’existe que pour une date variable, et part avec le rappel tapé seulement', async () => {
  const d = await reponseEcran()
  const corps = []
  const b = await monter({ ecran: async () => d, ecriture: async (m, c) => {
    corps.push(c)
    return { status: 201, corps: { evenement: { id: 'n1', nom: c.nom, date_debut: c.debut, date_fin: c.fin, dates_probables: !!c.dates_probables, rappel_le: c.rappel || '2027-04-03' } } }
  } })
  await b.cliquer(b.$('[data-bind="ajouter"]'))
  assert.equal(b.$('[data-nouvel-probable]').hidden, true)
  taper(b, '[data-nouvel-champ="nom"]', 'Festival')
  taper(b, '[data-nouvel-champ="debut"]', '2027-07-03')
  taper(b, '[data-nouvel-champ="fin"]', '2027-07-18')
  await basculer(b, '[data-nouvel-champ="recurrent"]')
  await basculer(b, '[data-nouvel-champ="sorte"]', 'fixe')
  assert.equal(b.$('[data-nouvel-probable]').hidden, true, 'pas pour une date fixe')
  await basculer(b, '[data-nouvel-champ="sorte"]', 'variable')
  assert.equal(b.$('[data-nouvel-probable]').hidden, false)
  assert.equal(b.$('[data-nouvel-rappel]').hidden, true)
  await basculer(b, '[data-nouvel-champ="probables"]')
  assert.equal(b.$('[data-nouvel-rappel]').hidden, false)
  await b.cliquer(b.$('[data-nouvel-creer]'))
  await b.attendre(6)
  assert.deepEqual(corps[0], { bien: d.bien, nom: 'Festival', debut: '2027-07-03', fin: '2027-07-18', recurrence: 'annuelle_ajustable', dates_probables: true })
  assert.match(b.$('[data-bind="annonce"]').textContent + (b.$('[role="status"]') || { textContent: '' }).textContent,
    /Ses dates sont une période probable : rappel le 3 avril 2027\./)
  // Le rappel tapé part ; sur une date fixe, rien de tout cela ne part.
  await b.cliquer(b.$('[data-bind="ajouter"]'))
  taper(b, '[data-nouvel-champ="nom"]', 'Foire')
  taper(b, '[data-nouvel-champ="debut"]', '2027-03-06')
  taper(b, '[data-nouvel-champ="fin"]', '2027-03-07')
  await basculer(b, '[data-nouvel-champ="recurrent"]')
  await basculer(b, '[data-nouvel-champ="sorte"]', 'variable')
  await basculer(b, '[data-nouvel-champ="probables"]')
  taper(b, '[data-nouvel-champ="rappel"]', '2027-02-01')
  await basculer(b, '[data-nouvel-champ="sorte"]', 'fixe')
  await b.cliquer(b.$('[data-nouvel-creer]'))
  await b.attendre(6)
  assert.deepEqual(corps[1], { bien: d.bien, nom: 'Foire', debut: '2027-03-06', fin: '2027-03-07', recurrence: 'annuelle_fixe' })
})

test('changer de sorte avec une édition probable à retirer ne dit pas « ne reviendra plus » — il revient, autrement', async () => {
  const d = await reponseEcran({ evenementsEnPlus: [FESTIVAL] })
  const b = await monter({ ecran: async () => d, ecriture: async () => ({ status: 409, corps: { error: 'a_confirmer', retirees: [{ id: 'ev-jazz', debut: '2027-07-03', fin: '2027-07-18', probable: true }] } }) })
  await b.cliquer(entete(b, CLE))
  await basculer(b, '[data-pied-rec="sorte"]', 'fixe')
  assert.match(carte(b, CLE).textContent, /change de sorte/)
  assert.doesNotMatch(carte(b, CLE).textContent, /ne reviendra plus/)
})

// ─── 7. Aujourd'hui : la carte de l'alerte ───────────────────────────────────
// Le rendu de la page est EXÉCUTÉ (même méthode que tests/bandeau-alarmes.test.js) :
// on lit ce que l'hôte lirait.
const { JSDOM } = require('jsdom')
function rendreAlertes ({ alarmes = [], dates = [], ecrire = true } = {}) {
  const src = fs.readFileSync(path.join(__dirname, '..', 'pages/aujourdhui.html'), 'utf8')
  const i = src.indexOf('const TYPES_ENVOI =')
  const ancre = src.indexOf("zone.querySelectorAll('[data-acquitter]')", i)
  const fin = src.indexOf('\n}', ancre)
  const code = src.slice(i, fin + 2)
  const dom = new JSDOM('<div data-list="alarms" hidden></div>')
  const ctx = {
    document: dom.window.document,
    URLSearchParams,
    $: (s) => dom.window.document.querySelector(s),
    esc: (s) => String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])),
    icone: (id, cls = 'icon') => `<svg class="${cls}" data-icone="${id}"></svg>`,
    t: (k, v = {}) => `[${k}]${Object.entries(v).map(([a, b]) => `${a}=${b}`).join(',')}`,
    I18n: { date: () => '29 octobre 11:00' },
    dateDuJour: (j) => `«${j}»`,
    peutEcrire: () => ecrire,
    nomDuBien: (id) => (id === BIEN ? 'La bulle' : null),
    etat: { alarmes, datesAPreciser: dates }
  }
  vm.createContext(ctx)
  vm.runInContext(code + '\nrenderAlarmes()', ctx)
  return dom.window.document.querySelector('[data-list="alarms"]')
}

test('LE TEST QUI COMPTE : une date à préciser s’affiche dans la zone des alertes, SANS acquittement, avec le lien vers l’édition', () => {
  const zone = rendreAlertes({ dates: [{ id: 'ev-1', property_id: BIEN, nom: 'Festival', debut: '2027-07-03', fin: '2027-07-18', rappel_le: '2027-04-03' }] })
  assert.equal(zone.hidden, false, 'une date à préciser seule ouvre la zone')
  const html = zone.innerHTML
  assert.match(html, /\[alarm\.dates_title\]name=La bulle/)
  assert.match(html, /\[alarm\.dates_body\]event=Festival,from=«2027-07-03»,to=«2027-07-18»/)
  assert.match(html, /\[alarm\.dates_since\]date=«2027-04-03»/)
  assert.doesNotMatch(html, /data-acquitter/, 'rien à acquitter : c’est l’état de l’événement qui l’éteint')
  const lien = zone.querySelector('a.btn')
  assert.equal(lien.getAttribute('href'), `/apps/yield/evenements?bien=${BIEN}&evenement=ev-1`)
  // Un bien que la personne ne voit pas (pas de nom) : le titre sans nom.
  assert.match(rendreAlertes({ dates: [{ id: 'e', property_id: 'x', nom: 'F', debut: '2027-01-01', fin: '2027-01-02', rappel_le: '2026-12-01' }] }).innerHTML, /\[alarm\.dates_title_anon\]/)
  // Ni alarme ni date : la zone reste fermée.
  assert.equal(rendreAlertes().hidden, true)
  // Un membre qui ne peut pas écrire VOIT l'événement, il ne le « précise » pas (constat M5).
  const lecteur = rendreAlertes({ ecrire: false, dates: [{ id: 'ev-1', property_id: BIEN, nom: 'F', debut: '2027-07-03', fin: '2027-07-18', rappel_le: '2027-04-03' }] })
  assert.match(lecteur.querySelector('a.btn').textContent, /\[alarm\.dates_voir\]/)
})

test('le cache d’Aujourd’hui ne garde jamais les dates à préciser (une alerte éteinte ne revient pas du cache)', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'shared/cache-ecran.js'), 'utf8')
  const liste = src.slice(src.indexOf('const JAMAIS_GARDES'), src.indexOf(']', src.indexOf('const JAMAIS_GARDES')))
  assert.match(liste, /'dates_a_preciser'/)
})

// ─── 8. Les constats de la review de l'étape 3 (8 décembre 2026) ─────────────

test('B1 : une période probable FINIE ne sonne plus — ni rappel, ni alerte —, et la série revient depuis ses vraies dates', async () => {
  const db = base({ evenements: [
    { nom: 'Festival', date_debut: '2026-07-11', date_fin: '2026-07-12', recurrence: 'annuelle_ajustable' },
    probableDu({ rappel_le: '2027-04-03' })
  ] })
  const notifier = prevenir()
  const b = await R.faire({ errors: [] }, { supabase: db, now: () => midiParis('2027-08-01'), notifier })
  assert.equal(b.rappels.dus, 0, 'un rappel pour un festival passé ne part pas')
  assert.equal(notifier.appels.length, 0)
  assert.equal(b.creees, 1, 'le rappel ignoré n’arrête plus le retour')
  assert.deepEqual(de(db, 'Festival').map(l => [l.date_debut, l.dates_probables]),
    [['2026-07-11', false], ['2027-07-03', true], ['2028-07-01', true]])
  const src = fs.readFileSync(path.join(__dirname, '..', 'api/ecran/aujourdhui.js'), 'utf8')
  const bloc = src.slice(src.indexOf('const lireDatesAPreciser'), src.indexOf('const lireAlarmes'))
  assert.match(bloc, /\.gte\('date_fin', jour\)/, 'l’alerte d’Aujourd’hui s’éteint avec la période')
})

test('LE TEST QUI COMPTE — B2 : le retour tourne au premier passage du jour, les rappels attendent 9 h (heure de Paris)', async () => {
  const db = base({ evenements: [probableDu({ date_debut: '2027-03-06', date_fin: '2027-03-21', rappel_le: '2026-12-20' })] })
  const notifier = prevenir()
  const res = { errors: [] }
  // 00 h 05 à Paris (heure d'hiver : UTC+1).
  const nuit = await R.faire(res, { supabase: db, now: () => Date.parse('2026-12-19T23:05:00Z'), notifier })
  assert.equal(nuit.rappels.skipped, 'avant_l_heure')
  assert.ok(!('skipped' in nuit), 'le retour, lui, a tourné')
  // 8 h 59 : toujours rien.
  const avant = await R.faire(res, { supabase: db, now: () => Date.parse('2026-12-20T07:59:00Z'), notifier })
  assert.deepEqual([avant.skipped, avant.rappels.skipped], ['deja_fait_aujourdhui', 'avant_l_heure'])
  assert.equal(notifier.appels.length, 0)
  // 9 h 00 : le rappel part, une fois ; le passage suivant ne le refait pas.
  const neuf = await R.faire(res, { supabase: db, now: () => Date.parse('2026-12-20T08:00:00Z'), notifier })
  assert.equal(neuf.rappels.envoyes, 1)
  const apres = await R.faire(res, { supabase: db, now: () => Date.parse('2026-12-20T08:05:00Z'), notifier })
  assert.equal(apres.rappels.skipped, 'deja_fait_aujourdhui')
  assert.equal(notifier.appels.length, 1)
  assert.ok(db.tables.cron_logs.some(l => l.id === 'rappels_evenements'), 'un marqueur à part')
})

test('M1 : l’ancienne fenêtre ne propose jamais une reconduction calculée sur une période probable', () => {
  const prop = E.reconductionsAProposer([
    { nom: 'Festival', date_debut: '2026-07-11', date_fin: '2026-07-12', recurrence: 'annuelle_ajustable' },
    { id: 'p', nom: 'Festival', date_debut: '2027-07-03', date_fin: '2027-07-18', recurrence: 'annuelle_ajustable', dates_probables: true }
  ], { aujourdHui: '2027-07-02' })
  assert.deepEqual(prop, [])
})

test('M2 : une période probable ne devient jamais une date fixe — ni par le retour, ni par l’interrupteur', async () => {
  const probable = { nom: 'Festival', date_debut: '2027-07-03', date_fin: '2027-07-18', recurrence: 'annuelle_fixe', dates_probables: true }
  assert.equal(E.prochaineEditionFixe([probable], '2027-08-01'), null)
  // Saisie par l'hôte (pas créée seule) : pas retirée, donc on demande de la préciser d'abord.
  const db = base({ evenements: [{ nom: 'Festival', date_debut: '2027-07-03', date_fin: '2027-07-18', recurrence: 'annuelle_ajustable',
    dates_probables: true, rappel_le: '2027-04-03' }] })
  const [x] = de(db, 'Festival')
  for (const rec of ['annuelle_fixe', 'ponctuelle']) {
    await assert.rejects(E.changerRecurrence(db, { userId: COMPTE, propertyId: BIEN, id: x.id, recurrence: rec, aujourdHui: '2027-01-10' }), /dates probables a preciser/)
  }
  assert.equal(x.recurrence, 'annuelle_ajustable', 'rien n’est écrit')
  // Créée seule et pas commencée : elle est retirée, donc rien ne bloque.
  x.reconduit_auto = true
  const r = await E.changerRecurrence(db, { userId: COMPTE, propertyId: BIEN, id: x.id, recurrence: 'ponctuelle', aujourdHui: '2027-01-10', confirme: { retirees: 1 } })
  assert.equal(r.retirees.length, 1)
  // Par l'endpoint, le refus parle.
  const debut = plus(JOUR, 60)
  const db2 = base({ evenements: [{ nom: 'Fête', date_debut: debut, date_fin: plus(debut, 5), recurrence: 'annuelle_ajustable', dates_probables: true, rappel_le: plus(JOUR, 10) }] })
  const [y] = de(db2, 'Fête')
  const rep = await appeler(chargerApi(db2), { id: y.id, recurrence: 'annuelle_fixe' })
  assert.deepEqual([rep.code, rep.corps.error], [400, 'dates_probables_a_preciser'])
})

test('LE TEST QUI COMPTE (vécu le 10 décembre 2026) : ce qui est parti par quel canal reste ÉCRIT sur le marqueur jusqu’au lendemain — passages suivants compris', async () => {
  // Le premier rappel reel : marque parti a 9 h, ni notification ni e-mail
  // recus, et aucune trace — le code ne retenait les erreurs d'un rappel parti
  // nulle part. Deux cas, deux formes de trace.
  const lire = (db) => db.tables.cron_logs.find(l => l.id === 'rappels_evenements').errors
  // 1. L'e-mail ECHOUE : « incomplet », et le code d'erreur.
  const db = base({ evenements: [probableDu({})] })
  const res = { errors: [] }
  const echoue = prevenir({ ok: true, destinataires: 1, push: 1, emails: 0, sms: 0, en_attente: 0, sans_canal: 0, contacts: 0,
    personne_joignable: true, erreurs: ['email_echec'] })
  const b = await R.faire(res, { supabase: db, now: () => midiParis('2027-04-03'), notifier: echoue })
  assert.deepEqual([b.rappels.envoyes, b.rappels.incomplets, b.rappels.rendus], [1, 1, 0])
  assert.ok(de(db, 'Festival')[0].rappel_envoye_le, 'ce qui est parti ne repart pas demain')
  assert.match(res.errors.at(-1).error, /rappel parti avec erreurs : email_echec/)
  const [x] = de(db, 'Festival')
  assert.deepEqual(lire(db).find(l => l.quoi === 'incomplet'), { quoi: 'incomplet', evenement: x.id, bien: BIEN, destinataires: 1,
    push: 1, emails: 0, sms: 0, en_attente: 0, sans_canal: 0, contacts: 0, erreurs: ['email_echec'] })
  assert.doesNotMatch(JSON.stringify(lire(db)), /Festival|La bulle/, 'aucun nom : des comptes et des codes')
  // Les passages suivants du MEME jour (9 h 05, 9 h 10…) ne l'effacent pas.
  await R.faire({ errors: [] }, { supabase: db, now: () => midiParis('2027-04-03') + 5 * 60000, notifier: prevenir() })
  assert.equal(lire(db).find(l => l.quoi === 'incomplet').evenement, x.id)
  // Le lendemain, elle repart a vide.
  await R.faire({ errors: [] }, { supabase: db, now: () => midiParis('2027-04-04'), notifier: prevenir() })
  assert.deepEqual(lire(db), [])
  // 2. L'e-mail n'est PAS TENTE (canal decoche, pas d'adresse) : aucune erreur,
  // et c'est le compte par canal qui le dit — le cas qui restait invisible.
  const db2 = base({ evenements: [probableDu({})] })
  const sansEmail = prevenir({ ok: true, destinataires: 1, push: 1, emails: 0, sms: 0, en_attente: 0, sans_canal: 0, contacts: 0,
    personne_joignable: true, erreurs: [] })
  await R.faire({ errors: [] }, { supabase: db2, now: () => midiParis('2027-04-03'), notifier: sansEmail })
  const p = lire(db2).find(l => l.quoi === 'parti')
  assert.deepEqual([p.push, p.emails, p.erreurs], [1, 0, []])
})

test('un rappel rendu, un rappel perdu, et un passage qui tombe en route se tracent aussi sur le marqueur', async () => {
  const lire = (db) => db.tables.cron_logs.find(l => l.id === 'rappels_evenements').errors
  const db = base({ evenements: [probableDu({})] })
  await R.faire({ errors: [] }, { supabase: db, now: () => midiParis('2027-04-03'), notifier: prevenir({ ok: false, erreurs: ['lecture_impossible'] }) })
  const rendu = lire(db).find(l => l.quoi === 'rendu')
  assert.deepEqual(rendu.erreurs, ['lecture_impossible'])
  assert.equal(lire(db)[0].rendus, 1)
  // Perdu : rien n'est parti, et la reddition echoue.
  const db2 = base({ evenements: [probableDu({})],
    panne: (st) => (st.op === 'update' && st.charge && st.charge.rappel_envoye_le === null ? { message: 'panne' } : null) })
  await R.faire({ errors: [] }, { supabase: db2, now: () => midiParis('2027-04-03'), notifier: prevenir({ ok: false, erreurs: ['lecture_impossible'] }) })
  assert.ok(lire(db2).some(l => l.quoi === 'perdu'))
  // Le passage tombe APRES avoir pris le jour : le marqueur le dit, sinon il
  // dirait « rien a signaler » alors que rien n'est parti.
  const db3 = base({ evenements: [probableDu({})],
    panne: (st) => (st.table === 'properties' && st.op === 'select' ? { message: 'panne biens' } : null) })
  const res3 = { errors: [] }
  const b3 = await R.faire(res3, { supabase: db3, now: () => midiParis('2027-04-03'), notifier: prevenir() })
  assert.match(b3.rappels.erreur, /lecture des biens/)
  assert.deepEqual(lire(db3), [{ quoi: 'echec', erreur: 'lecture des biens : panne biens' }])
})

test('au-delà de 50 rappels le même jour, la trace se coupe — et la coupe se compte', async () => {
  const db = base({ evenements: Array.from({ length: 52 }, (_, i) => probableDu({ nom: 'Fête ' + i })) })
  await R.faire({ errors: [] }, { supabase: db, now: () => midiParis('2027-04-03'), notifier: prevenir() })
  const t = db.tables.cron_logs.find(l => l.id === 'rappels_evenements').errors
  assert.equal(t[0].quoi, 'bilan')
  assert.deepEqual([t[0].dus, t[0].envoyes, t[0].tronque], [52, 52, 2])
  assert.equal(t.length, 51)
})

test('M3 : un envoi parti puis suivi d’une exception reste PARTI ; une reddition ratée se dit « perdu »', async () => {
  const db = base({ evenements: [probableDu({})] })
  const partiPuisLeve = prevenir({ ok: false, push: 1, emails: 1, erreurs: ['exception'] })
  const b = await R.faire({ errors: [] }, { supabase: db, now: () => midiParis('2027-04-03'), notifier: partiPuisLeve })
  assert.deepEqual([b.rappels.envoyes, b.rappels.rendus], [1, 0])
  assert.ok(de(db, 'Festival')[0].rappel_envoye_le, 'il ne repartira pas demain')
  // Rien n'est parti, et la reddition échoue : le rappel est perdu, et le bilan le dit.
  const db2 = base({ evenements: [probableDu({})],
    panne: (st) => (st.op === 'update' && st.charge && st.charge.rappel_envoye_le === null ? { message: 'panne' } : null) })
  const res = { errors: [] }
  const b2 = await R.faire(res, { supabase: db2, now: () => midiParis('2027-04-03'), notifier: prevenir({ ok: false, erreurs: ['lecture_impossible'] }) })
  assert.deepEqual([b2.rappels.rendus, b2.rappels.perdus], [0, 1])
  assert.match(res.errors.at(-1).error, /non parti et non rendu/)
})

test('T3 + M4 : sans la migration de l’étape 3, les dates FIXES reviennent toujours ; les variables attendent, et c’est dit une fois', async () => {
  const absente = { code: '42703', message: 'column yield_events.dates_probables does not exist' }
  const db = base({
    evenements: [
      { id: '00000000-0000-4000-8000-000000000001', nom: 'Festival', date_debut: '2026-07-11', date_fin: '2026-07-12', recurrence: 'annuelle_ajustable' },
      { id: '00000000-0000-4000-8000-000000000002', nom: 'Concert', date_debut: '2026-07-25', date_fin: '2026-07-26', recurrence: 'annuelle_ajustable' },
      { id: 'ffffffff-ffff-4fff-8fff-ffffffffffff', nom: 'Fête', date_debut: '2026-07-14', date_fin: '2026-07-16', recurrence: 'annuelle_fixe' }
    ],
    // Toute lecture ou écriture qui nomme une colonne de l'étape 3 échoue, comme sur une base sans la migration.
    panne: (st) => {
      if (st.table !== 'yield_events') return null
      if (st.op === 'select' && /dates_probables|rappel_le/.test(String(st.colonnes || ''))) return absente
      if (st.op === 'insert' && st.charge && 'dates_probables' in st.charge) return absente
      return null
    }
  })
  const res = { errors: [] }
  const b = await R.faire(res, { supabase: db, now: () => midiParis('2026-08-01'), notifier: prevenir() })
  assert.deepEqual(de(db, 'Fête').map(l => l.date_debut), ['2026-07-14', '2027-07-14'], 'la date fixe revient')
  assert.equal(de(db, 'Festival').length, 1)
  assert.equal(b.variables_en_attente, 2)
  assert.equal(res.errors.filter(e => /migration 2026-12-08/.test(e.error)).length, 1, 'dit une fois, pas une fois par série')
  assert.equal(b.rappels.skipped, 'colonnes_absentes')
})

test('M6 : une période déjà passée ne peut pas être probable — le refus porte sur les dates, pas sur un champ vide', async () => {
  const db = base()
  const r = await appeler(chargerApi(db), { nom: 'Festival', debut: plus(JOUR, -20), fin: plus(JOUR, -10), recurrence: 'annuelle_ajustable', dates_probables: true }, 'POST')
  assert.deepEqual([r.code, r.corps.error], [400, 'dates_probables_periode_passee'])
  assert.equal(db.tables.yield_events.length, 0)
})

test('LE TEST QUI COMPTE — T1 : le bien vient de la GARDE, jamais du corps — une édition d’un autre bien n’est pas touchée', async () => {
  // La garde du banc rend BIEN ; le corps désigne ARCHIVE, où vit l'édition.
  const db = base({ evenements: [probableDu({ property_id: ARCHIVE, date_debut: plus(JOUR, 60), date_fin: plus(JOUR, 70), rappel_le: plus(JOUR, 10) })] })
  const [x] = de(db, 'Festival')
  const api = chargerApi(db)
  for (const geste of [{ dates_confirmees: true }, { rappel: plus(JOUR, 5) }]) {
    const r = await appeler(api, { bien: ARCHIVE, id: x.id, ...geste })
    assert.deepEqual([r.code, r.corps.error], [404, 'evenement_introuvable'])
  }
  assert.deepEqual([x.dates_probables, x.rappel_le], [true, plus(JOUR, 10)])
  assert.equal(db.journal.filter(s => s.op === 'update').length, 0)
})

test('LE TEST QUI COMPTE — T2 : le VRAI point d’envoi — le titulaire et le membre qui peut ÉCRIRE les réglages, jamais celui qui ne fait que lire', async () => {
  const { notifier: vraiNotifier } = require('../lib/notifications/notifier')
  const MEMBRE = '55555555-5555-4555-8555-555555555555'
  const LECTEUR = '66666666-6666-4666-8666-666666666666'
  const profil = (id, member, o = {}) => ({ id, account_user_id: COMPTE, member_user_id: member, is_owner: member === COMPTE, active: true,
    accepted_at: '2026-01-01', access_mode: 'compte', email: `${id}@exemple.fr`, phone: null, ...o })
  const droit = (pid, reglages) => ({ profile_id: pid, account_user_id: COMPTE, property_scope: 'all', property_ids: [], property_refs: [],
    reservations: 'read', menages: 'none', prestataires: 'none', messages: 'none', avis: 'none', reglages, facturation: 'none', equipe: 'none' })
  const tablesNotif = {
    profiles: [profil('p-proprio', COMPTE), profil('p-membre', MEMBRE), profil('p-lecteur', LECTEUR)],
    profile_permissions: [droit('p-membre', 'write'), droit('p-lecteur', 'read')],
    notifications_reglages: [], notifications_file: [], notifications_contacts: []
  }
  const dbNotif = {
    from (table) {
      const q = { f: [], op: 'select' }
      const lignes = () => (tablesNotif[table] || []).filter(r => q.f.every(([op, c, v]) => (op === 'eq' ? r[c] === v : op === 'in' ? v.includes(r[c]) : true)))
      const ch = {
        select () { return ch }, eq (c, v) { q.f.push(['eq', c, v]); return ch }, in (c, v) { q.f.push(['in', c, v]); return ch },
        is () { return ch }, lte () { return ch }, order () { return ch }, limit () { return ch },
        delete () { q.op = 'delete'; return ch }, upsert () { q.op = 'upsert'; return ch }, insert () { q.op = 'insert'; return ch },
        maybeSingle () { return Promise.resolve({ data: lignes()[0] || null, error: null }) },
        then (ok, ko) { return Promise.resolve({ data: q.op === 'select' ? lignes() : [], error: null }).then(ok, ko) }
      }
      return ch
    }
  }
  const journal = []
  const deps = {
    cles: { publique: 'p' },
    envoyerPush: async (o) => { journal.push(['push', o.userId, o.message.notification.title]); return { ok: true, envoyes: 1, morts: 0, echecs: 0, aucun_appareil: false } },
    compterAppareils: async () => ({ ok: true, n: 1 }),
    envoyerEmail: async (to, sujet, html) => { journal.push(['email', to, sujet, html]); return { ok: true } },
    envoyerSms: async () => { journal.push(['sms']); return { success: true } }
  }
  const db = base({ evenements: [probableDu({})] })
  const notifier = (o) => vraiNotifier({ ...o, db: dbNotif, deps, maintenant: midiParis('2027-04-03') })
  const b = await R.faire({ errors: [] }, { supabase: db, now: () => midiParis('2027-04-03'), notifier })
  assert.equal(b.rappels.envoyes, 1)
  const destinataires = journal.filter(j => j[0] === 'push').map(j => j[1]).sort()
  assert.deepEqual(destinataires, [COMPTE, MEMBRE].sort(), 'titulaire et membre en écriture ; jamais le lecteur')
  assert.ok(journal.every(j => j[0] !== 'sms'), 'pas de SMS à qui a un appareil')
  const mail = journal.find(j => j[0] === 'email')
  assert.match(mail[2], /Dates à préciser — La bulle/)
  const [x] = de(db, 'Festival')
  assert.ok(mail[3].includes(`/apps/yield/evenements?bien=${BIEN}&amp;evenement=${x.id}`) || mail[3].includes(`/apps/yield/evenements?bien=${BIEN}&evenement=${x.id}`),
    'l’e-mail mène à l’édition')
})

