// tests/fiches-menage-periodiques.test.js
// Lot 3b du chantier fiches ménage : LES BLOCS PÉRIODIQUES (spec
// docs/specs/spec-fiches-menage.md §5.1 à §5.4 et §5.7 ; décisions D6, D7,
// D11, D18, D19 de Thierry). Tout bloc peut revenir tous les X jours,
// semaines ou mois — inclus dans un ménage de départ, ou « à part ».
//
// Trois étages, chacun prouvé où il vit :
//   1. le module (lib/cleaning/periodiques.js), sur une base EN MÉMOIRE qui
//      applique ses requêtes : calendrier, réglage, placement, réponses au
//      « Fait », tirage du contrôle ;
//   2. la migration, APPLIQUÉE à un vrai Postgres (PGlite) après les lots 1,
//      2 et 3a ;
//   3. les endpoints : l'hôte (réglage, fiche, fiche d'un ménage, ménage
//      « Périodique » modifié) et la prestataire (planning, « Fait »).
//
// Les DATES : le module reçoit `aujourdhui` (aucune horloge lue) — dates
// figées. Les endpoints lisent l'horloge : leurs dates sont RELATIVES.

process.env.SUPABASE_URL = process.env.SUPABASE_URL || 'http://localhost:54321'
process.env.SUPABASE_SERVICE_KEY = process.env.SUPABASE_SERVICE_KEY || 'test-key'

const test = require('node:test')
const assert = require('node:assert')
const fs = require('node:fs')
const path = require('node:path')
const crypto = require('node:crypto')
const { baseMemoire } = require('./outils/base-memoire')

const RACINE = path.join(__dirname, '..')
const lire = (...p) => fs.readFileSync(path.join(RACINE, ...p), 'utf8')
const per = require('../lib/cleaning/periodiques')
const controle = require('../lib/cleaning/controle')

const U = '11111111-1111-4111-8111-111111111111'
const AUTRE = '99999999-9999-4999-8999-999999999999'
const BIEN = '209413'
const BIEN2 = '169567'
const ANNA = 'a1a1a1a1-a1a1-4a1a-8a1a-a1a1a1a1a1a1'
const LENA = 'a2a2a2a2-a2a2-4a2a-8a2a-a2a2a2a2a2a2'
const B_VITRES = 'b1b1b1b1-b1b1-4b1b-8b1b-b1b1b1b1b1b1'
const B_FOUR = 'b2b2b2b2-b2b2-4b2b-8b2b-b2b2b2b2b2b2'
const R = (id) => 'bloc-' + id
const AUJ = '2026-12-28'
const plus = (iso, n) => { const d = new Date(`${iso}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10) }
const J = (n) => plus(AUJ, n)

function base (tables = {}) {
  const b = baseMemoire({
    tables: {
      properties: [{ user_id: U, provider_property_id: BIEN, name: 'La bulle', archive_le: null },
        { user_id: U, provider_property_id: BIEN2, name: 'Cœur de vie 23', archive_le: null }],
      profiles: [
        { id: ANNA, account_user_id: U, access_mode: 'lien', active: true, first_name: 'Anna', pwa_token: 'tok-anna' },
        { id: LENA, account_user_id: U, access_mode: 'lien', active: true, first_name: 'Léna', pwa_token: 'tok-lena' }],
      public_tokens: [{ user_id: U, token: 'tok-anna', property_ids: [BIEN, BIEN2] }, { user_id: U, token: 'tok-lena', property_ids: [BIEN2] }],
      menage_fiche_blocs: [
        { id: B_VITRES, user_id: U, property_id: BIEN, titre: 'Vitres', ordre: 1, cree_le: '2026-12-20T10:00:00Z', supprime_le: null },
        { id: B_FOUR, user_id: U, property_id: BIEN, titre: 'Four', ordre: 2, cree_le: '2026-12-21T10:00:00Z', supprime_le: null }],
      menages: [], menage_done: [], bookings_snapshot: [], blocs_periodiques: [], blocs_periodiques_suivi: [],
      menage_comments: [], menage_assignment_log: [], cron_logs: [],
      ...tables
    },
    uniques: {
      blocs_periodiques: [['user_id', 'property_id', 'rubrique']],
      blocs_periodiques_suivi: [['menage_id', 'bloc_periodique_id']],
      menages: [['user_id', 'property_id', 'booking_id', 'departure_date']],
      menage_done: [['user_id', 'property_id', 'booking_id', 'departure_date']]
    },
    defauts: {
      blocs_periodiques: () => ({ id: crypto.randomUUID(), actif: true, pendant_sejour: false, provider_id: null,
        derniere_fois: null, dernier_passage: null, blocage: null }),
      blocs_periodiques_suivi: () => ({ id: crypto.randomUUID(), statut: 'prevu', par: null, le: null, titre: null }),
      menages: () => ({ id: crypto.randomUUID(), status: 'accepted', type: null, provider_id: null })
    },
    declencheurs: {
      // L'index unique PARTIEL de la migration : un seul « prévu » par bloc.
      blocs_periodiques_suivi: (l, { table }) => (l.statut === 'prevu' &&
        table('blocs_periodiques_suivi').some(x => x.bloc_periodique_id === l.bloc_periodique_id && x.statut === 'prevu'))
        ? { message: 'duplicate key value violates unique constraint "blocs_periodiques_suivi_un_prevu"', code: '23505' } : null
    }
  })
  b.envois = []
  b.notifier = {
    assignation: async (o) => { b.envois.push(['assignation', o]) },
    retrait: async (o) => { b.envois.push(['retrait', o]) }
  }
  return b
}
let nM = 0
const menage = (jour, extra = {}) => ({ id: crypto.randomUUID(), user_id: U, property_id: BIEN, booking_id: `resa-${++nM}`,
  departure_date: jour, status: 'accepted', type: null, provider_id: ANNA, ...extra })
const reglage = (extra = {}) => ({ id: crypto.randomUUID(), user_id: U, property_id: BIEN, rubrique: R(B_VITRES), actif: true,
  intervalle_n: 1, intervalle_unite: 'mois', mode: 'inclus', pendant_sejour: false, provider_id: null,
  depuis: '2026-11-20', derniere_fois: null, dernier_passage: null, blocage: null, ...extra })
const sejour = (arr, dep, extra = {}) => ({ user_id: U, property_id: BIEN, booking_id: `s-${arr}`,
  snapshot: { arrival: arr, departure: dep, status: 'confirmed', provider: 'channex', ...extra } })
const ctx = (b, extra = {}) => ({ userId: U, propertyId: BIEN, aujourdhui: AUJ, notifier: b.notifier, ...extra })
const prevus = (b) => b.lignes('blocs_periodiques_suivi').filter(s => s.statut === 'prevu')

// ─── 1. Le calendrier ───────────────────────────────────────────────────────
test('CALENDRIER · jours, semaines, mois ; un mois après le 31 janvier tombe le DERNIER jour de février (année bissextile comprise)', () => {
  assert.strictEqual(per.ajouterIntervalle('2026-12-28', 3, 'jour'), '2026-12-31')
  assert.strictEqual(per.ajouterIntervalle('2026-12-28', 1, 'semaine'), '2027-01-04')
  assert.strictEqual(per.ajouterIntervalle('2027-01-31', 1, 'mois'), '2027-02-28')
  assert.strictEqual(per.ajouterIntervalle('2028-01-31', 1, 'mois'), '2028-02-29')
  assert.strictEqual(per.ajouterIntervalle('2026-11-30', 3, 'mois'), '2027-02-28')
  assert.strictEqual(per.ajouterIntervalle('2026-12-15', 24, 'mois'), '2028-12-15')
})

test('CALENDRIER · l’échéance part du PLUS RÉCENT de « cochée le » et « dernière fois » ; le plancher ne revient jamais au jour d’un passage', () => {
  assert.strictEqual(per.echeanceDe(reglage({ depuis: '2026-12-01' })), '2027-01-01')
  assert.strictEqual(per.echeanceDe(reglage({ depuis: '2026-12-01', derniere_fois: '2026-12-10' })), '2027-01-10')
  assert.strictEqual(per.echeanceDe(reglage({ depuis: '2026-12-20', derniere_fois: '2026-10-10' })), '2027-01-20', 'recocher repart d’aujourd’hui')
  assert.strictEqual(per.plancherDe(reglage({ depuis: '2026-11-01', intervalle_n: 1, intervalle_unite: 'jour', dernier_passage: '2026-12-27' })), '2026-12-28')
})

test('CALENDRIER · un jour est libre sans séjour EN COURS : les jours d’arrivée et de départ comptent libres ; 60 jours au plus', () => {
  const s = [{ arrival: '2027-01-02', departure: '2027-01-06' }, { arrival: '2027-01-06', departure: '2027-01-09' }]
  assert.strictEqual(per.premierJourLibre('2027-01-01', s), '2027-01-01')
  assert.strictEqual(per.premierJourLibre('2027-01-02', s), '2027-01-02', 'jour d’arrivée')
  assert.strictEqual(per.premierJourLibre('2027-01-03', s), '2027-01-06', 'le jour de départ (et d’arrivée du suivant) est libre')
  assert.strictEqual(per.premierJourLibre('2027-01-07', s), '2027-01-09')
  assert.strictEqual(per.premierJourLibre('2027-01-03', [{ arrival: '2027-01-01', departure: '2027-04-01' }]), null)
})

test('RÉGLAGE · les bornes : 1 à 365 jours, 1 à 52 semaines, 1 à 24 mois ; mode connu ; « À part » exige une personne', () => {
  const ok = (c) => per.normaliserReglage({ actif: true, mode: 'inclus', ...c })
  assert.strictEqual(ok({ intervalle_n: 365, intervalle_unite: 'jour' }).intervalle_n, 365)
  assert.strictEqual(ok({ intervalle_n: 366, intervalle_unite: 'jour' }).refus, 'intervalle')
  assert.strictEqual(ok({ intervalle_n: 53, intervalle_unite: 'semaine' }).refus, 'intervalle')
  assert.strictEqual(ok({ intervalle_n: 25, intervalle_unite: 'mois' }).refus, 'intervalle')
  assert.strictEqual(ok({ intervalle_n: 0, intervalle_unite: 'mois' }).refus, 'intervalle')
  assert.strictEqual(ok({ intervalle_n: 1.5, intervalle_unite: 'mois' }).refus, 'intervalle')
  assert.strictEqual(ok({ intervalle_n: 1, intervalle_unite: 'an' }).refus, 'unite')
  assert.strictEqual(ok({ intervalle_n: 1, intervalle_unite: 'mois', mode: 'parfois' }).refus, 'mode')
  assert.strictEqual(ok({ intervalle_n: 1, intervalle_unite: 'mois', mode: 'a_part' }).refus, 'personne')
  const inclus = ok({ intervalle_n: 2, intervalle_unite: 'semaine', provider_id: ANNA, pendant_sejour: true })
  assert.deepStrictEqual([inclus.provider_id, inclus.pendant_sejour], [null, false], 'inclus : ni personne ni « pendant un séjour »')
  assert.deepStrictEqual(per.normaliserReglage({ actif: false, intervalle_n: 'n’importe quoi' }), { actif: false })
})

// ─── 2. Le réglage ──────────────────────────────────────────────────────────
const CORPS = (extra = {}) => ({ actif: true, intervalle_n: 1, intervalle_unite: 'mois', mode: 'inclus', ...extra })

test('RÉGLAGE · un bloc fixe ou ajouté se règle ; un bloc ajouté absent, supprimé ou d’un autre logement est refusé ; la ligne part d’aujourd’hui', async () => {
  const b = base({ menage_fiche_blocs: [
    { id: B_VITRES, user_id: U, property_id: BIEN, titre: 'Vitres', ordre: 1, supprime_le: null },
    { id: B_FOUR, user_id: U, property_id: BIEN, titre: 'Four', ordre: 2, supprime_le: '2026-12-27T10:00:00Z' }] })
  let r = await per.ecrireReglage(b.client, { ...ctx(b), rubrique: 'deroule', corps: CORPS(), par: U })
  assert.deepStrictEqual([r.ok, r.change, r.reglage.echeance], [true, true, '2027-01-28'])
  r = await per.ecrireReglage(b.client, { ...ctx(b), rubrique: R(B_VITRES), corps: CORPS({ intervalle_n: 2, intervalle_unite: 'semaine' }), par: U })
  assert.strictEqual(r.reglage.echeance, '2027-01-11')
  for (const rub of [R(B_FOUR), R(crypto.randomUUID())]) {
    assert.strictEqual((await per.ecrireReglage(b.client, { ...ctx(b), rubrique: rub, corps: CORPS() })).refus, 'bloc_introuvable', rub)
  }
  assert.strictEqual((await per.ecrireReglage(b.client, { ...ctx(b), propertyId: BIEN2, rubrique: R(B_VITRES), corps: CORPS() })).refus, 'bloc_introuvable')
  assert.strictEqual((await per.ecrireReglage(b.client, { ...ctx(b), rubrique: 'cuisine', corps: CORPS() })).refus, 'rubrique')
  const l = b.lignes('blocs_periodiques')
  assert.deepStrictEqual(l.map(x => [x.rubrique, x.depuis, x.user_id, x.maj_par]), [['deroule', AUJ, U, U], [R(B_VITRES), AUJ, U, U]])
})

test('RÉGLAGE · « À part » demande le droit de CONFIER (poser, changer, retirer) et une personne qui a accès au logement', async () => {
  const b = base()
  let r = await per.ecrireReglage(b.client, { ...ctx(b), rubrique: 'deroule', corps: CORPS({ mode: 'a_part', provider_id: ANNA }) })
  assert.strictEqual(r.refus, 'droit')
  assert.strictEqual(b.lignes('blocs_periodiques').length, 0)
  r = await per.ecrireReglage(b.client, { ...ctx(b), propertyId: BIEN, rubrique: 'deroule', peutConfier: true, corps: CORPS({ mode: 'a_part', provider_id: LENA }) })
  assert.deepStrictEqual([r.refus, r.message], ['personne_sans_acces', 'Léna n\'a pas accès à ce logement sur sa page.'])
  r = await per.ecrireReglage(b.client, { ...ctx(b), rubrique: 'deroule', peutConfier: true, corps: CORPS({ mode: 'a_part', provider_id: ANNA }) })
  assert.ok(r.ok)
  // Le même réglage renvoyé sans le droit ne change rien, et n'est pas refusé.
  r = await per.ecrireReglage(b.client, { ...ctx(b), rubrique: 'deroule', corps: CORPS({ mode: 'a_part', provider_id: ANNA }) })
  assert.deepStrictEqual([r.ok, r.change], [true, false])
  // Le passer en « inclus », ou le décocher, sans le droit : refusé.
  for (const c of [CORPS(), { actif: false }]) {
    assert.strictEqual((await per.ecrireReglage(b.client, { ...ctx(b), rubrique: 'deroule', corps: c })).refus, 'droit')
  }
})

test('RÉGLAGE · DÉCOCHER retire ce qui était prévu et pas fait ; un ménage « Périodique » vide est ANNULÉ et sa personne prévenue ; RECOCHER repart d’aujourd’hui', async () => {
  const g = reglage({ rubrique: 'deroule', mode: 'a_part', provider_id: ANNA, derniere_fois: '2026-10-01' })
  const mP = menage(J(3), { booking_id: 'hote-' + crypto.randomUUID(), type: 'periodique' })
  const mI = menage(J(5))
  const b = base({ blocs_periodiques: [g], menages: [mP, mI],
    blocs_periodiques_suivi: [{ id: crypto.randomUUID(), user_id: U, property_id: BIEN, bloc_periodique_id: g.id, menage_id: mP.id,
      rubrique: 'deroule', mode: 'a_part', jour: J(3), statut: 'prevu' }] })
  const r = await per.ecrireReglage(b.client, { ...ctx(b), rubrique: 'deroule', peutConfier: true, corps: { actif: false } })
  assert.deepStrictEqual([r.ok, r.change, r.annules.length], [true, true, 1])
  assert.strictEqual(prevus(b).length, 0)
  assert.strictEqual(b.lignes('menages').find(m => m.id === mP.id).status, 'cancelled')
  assert.strictEqual(b.lignes('menages').find(m => m.id === mI.id).status, 'accepted')
  assert.deepStrictEqual(b.envois.map(e => [e[0], e[1].providerId, e[1].departureDate]), [['retrait', ANNA, J(3)]])
  const r2 = await per.ecrireReglage(b.client, { ...ctx(b), rubrique: 'deroule', peutConfier: true, corps: CORPS({ mode: 'a_part', provider_id: ANNA }) })
  assert.strictEqual(r2.reglage.echeance, '2027-01-28', 'pas de vieille « dernière fois » qui le rendrait dû le jour même')
})

// ─── 3. Le placement, mode « inclus » ───────────────────────────────────────
test('INCLUS · le bloc va au PREMIER ménage de DÉPART à l’échéance ou après — pas un ménage de l’hôte, pas un annulé, pas un fait, pas un autre logement ; rejouer ne change rien', async () => {
  const g = reglage({ depuis: '2026-11-30' })                     // échéance : 2026-12-30
  const avant = menage(J(1))                                        // avant l'échéance
  const hote = menage(J(2), { booking_id: 'hote-' + crypto.randomUUID(), type: 'supplementaire' })
  const annule = menage(J(3), { status: 'cancelled' })
  const fait = menage(J(4))
  const ailleurs = menage(J(4), { property_id: BIEN2 })
  const bon = menage(J(6))
  const apres = menage(J(9))
  const b = base({ blocs_periodiques: [g], menages: [apres, bon, ailleurs, fait, annule, hote, avant],
    menage_done: [{ user_id: U, property_id: BIEN, booking_id: fait.booking_id, departure_date: fait.departure_date }] })
  const r = await per.planifier(b.client, ctx(b))
  assert.deepStrictEqual(r.bilan, { biens: 1, places: 1, crees: 0, retires: 0, pasFaits: 0, annules: 0, pannes: 0 })
  assert.deepStrictEqual(prevus(b).map(p => [p.menage_id, p.jour, p.mode, p.rubrique]), [[bon.id, J(6), 'inclus', R(B_VITRES)]])
  const r2 = await per.planifier(b.client, ctx(b))
  assert.strictEqual(r2.bilan.places, 0)
  assert.strictEqual(prevus(b).length, 1)
  assert.strictEqual(b.lignes('menages').length, 7, 'aucun ménage créé en mode inclus')
})

test('INCLUS · une réservation PLUS PROCHE qui arrive reprend le bloc ; un ménage du jour pas encore fait le GARDE', async () => {
  const g = reglage({ depuis: '2026-11-25' })                     // échéance : 2026-12-25 (passée)
  const loin = menage(J(10))
  const b = base({ blocs_periodiques: [g], menages: [loin] })
  await per.planifier(b.client, ctx(b))
  assert.strictEqual(prevus(b)[0].menage_id, loin.id)
  const proche = menage(J(2))
  b.lignes('menages').push(proche)
  await per.planifier(b.client, ctx(b))
  assert.deepStrictEqual(prevus(b).map(p => p.menage_id), [proche.id])
  // Le jour venu, il garde le bloc même si un autre ménage apparaît le même jour.
  await per.planifier(b.client, ctx(b, { aujourdhui: J(2) }))
  b.lignes('menages').push(menage(J(2)))
  await per.planifier(b.client, ctx(b, { aujourdhui: J(3) }))
  assert.deepStrictEqual(prevus(b).map(p => p.menage_id), [proche.id], 'un ménage passé pas encore marqué fait garde son bloc')
})

test('INCLUS · le ménage annulé (réservation annulée) rend le bloc, qui part au suivant', async () => {
  const g = reglage({ depuis: '2026-11-25' })
  const m1 = menage(J(1)); const m2 = menage(J(4))
  const b = base({ blocs_periodiques: [g], menages: [m1, m2] })
  await per.planifier(b.client, ctx(b))
  b.lignes('menages').find(m => m.id === m1.id).status = 'cancelled'
  const r = await per.planifier(b.client, ctx(b))
  assert.deepStrictEqual([r.bilan.retires, r.bilan.places], [1, 1])
  assert.deepStrictEqual(prevus(b).map(p => p.menage_id), [m2.id])
  assert.strictEqual(b.lignes('blocs_periodiques_suivi').length, 1, 'la ligne d’un ménage annulé n’est pas de l’histoire')
})

test('INCLUS · D11 : un ménage FAIT SANS RÉPONSE passe « pas fait » (sans auteur) ; le bloc revient au ménage SUIVANT, jamais le même jour', async () => {
  const g = reglage({ depuis: '2026-11-25' })
  const m1 = menage(J(0)); const meme = menage(J(0)); const m2 = menage(J(3))
  const b = base({ blocs_periodiques: [g], menages: [m1, meme, m2] })
  await per.planifier(b.client, ctx(b))
  const premier = prevus(b)[0].menage_id
  const m = b.lignes('menages').find(x => x.id === premier)
  b.lignes('menage_done').push({ user_id: U, property_id: BIEN, booking_id: m.booking_id, departure_date: m.departure_date })
  const r = await per.planifier(b.client, ctx(b))
  assert.strictEqual(r.bilan.pasFaits, 1)
  const ligne = b.lignes('blocs_periodiques_suivi').find(s => s.menage_id === premier)
  assert.deepStrictEqual([ligne.statut, ligne.par], ['pas_fait', null])
  assert.deepStrictEqual(prevus(b).map(p => p.menage_id), [m2.id])
  const gg = b.lignes('blocs_periodiques')[0]
  assert.deepStrictEqual([gg.dernier_passage, gg.derniere_fois], [J(0), null])
})

test('INCLUS · sans ménage connu à l’échéance, rien n’est prévu ; la liste dit l’échéance', async () => {
  const b = base({ blocs_periodiques: [reglage({ depuis: '2026-12-20' })], menages: [menage(J(5))] })
  await per.planifier(b.client, ctx(b))
  assert.strictEqual(prevus(b).length, 0)
  const l = await per.lireReglages(b.client, { userId: U, propertyId: BIEN })
  assert.deepStrictEqual(l.reglages.map(x => [x.rubrique, x.echeance, x.prevu_le, x.blocage]), [[R(B_VITRES), '2027-01-20', null, null]])
})

// ─── 4. Le placement, mode « À part » ───────────────────────────────────────
const aPart = (extra = {}) => reglage({ mode: 'a_part', provider_id: ANNA, ...extra })

test('À PART · le ménage « Périodique » naît 7 JOURS avant son jour : confié à la personne, consigne, journal, notification', async () => {
  const b = base({ blocs_periodiques: [aPart({ depuis: plus(J(8), -30), intervalle_n: 30, intervalle_unite: 'jour', pendant_sejour: true })] })
  await per.planifier(b.client, ctx(b))
  assert.strictEqual(b.lignes('menages').length, 0, 'échéance dans 8 jours : pas encore')
  await per.planifier(b.client, ctx(b, { aujourdhui: J(1) }))
  const [m] = b.lignes('menages')
  assert.ok(m)
  assert.match(m.booking_id, /^hote-[0-9a-f-]{36}$/)
  assert.deepStrictEqual([m.user_id, m.property_id, m.departure_date, m.type, m.provider_id, m.status],
    [U, BIEN, J(8), 'periodique', ANNA, 'accepted'])
  assert.deepStrictEqual(prevus(b).map(p => [p.menage_id, p.mode, p.jour]), [[m.id, 'a_part', J(8)]])
  const note = b.lignes('menage_comments')[0]
  assert.deepStrictEqual([note.booking_id, note.departure_date], [m.booking_id, J(8)])
  assert.match(note.comment, /Vitres/)
  assert.strictEqual(b.lignes('menage_assignment_log')[0].to_provider_id, ANNA)
  assert.deepStrictEqual(b.envois.map(e => [e[0], e[1].providerId, e[1].departureDate, e[1].nature.sms]), [['assignation', ANNA, J(8), 'periodique']])
  await per.planifier(b.client, ctx(b, { aujourdhui: J(2) }))
  assert.strictEqual(b.lignes('menages').length, 1, 'rejouer ne recrée rien')
  assert.strictEqual(b.envois.length, 1)
})

test('À PART · sans « Aussi pendant un séjour », le jour est le premier où aucun séjour n’est EN COURS (le jour de départ compte libre) ; une annulation ne compte pas', async () => {
  const b = base({ blocs_periodiques: [aPart({ depuis: '2026-11-29' })],   // échéance : 2026-12-29
    bookings_snapshot: [sejour(J(0), J(3)), sejour(J(3), J(5)), sejour(J(1), J(9), { status: 'cancelled' })] })
  await per.planifier(b.client, ctx(b))
  assert.deepStrictEqual(b.lignes('menages').map(m => m.departure_date), [J(3)])
})

test('À PART · aucun jour libre sur 60 jours : BLOCAGE dit, rien créé ; la personne sans accès : BLOCAGE dit, rien créé ; levés quand ça repart', async () => {
  const b = base({ blocs_periodiques: [aPart({ depuis: '2026-11-29' })], bookings_snapshot: [sejour(J(-2), J(90))] })
  await per.planifier(b.client, ctx(b))
  assert.strictEqual(b.lignes('blocs_periodiques')[0].blocage, 'aucun_jour')
  b.lignes('bookings_snapshot').length = 0
  b.lignes('public_tokens')[0].property_ids = [BIEN2]
  await per.planifier(b.client, ctx(b))
  assert.strictEqual(b.lignes('blocs_periodiques')[0].blocage, 'personne')
  assert.strictEqual(b.lignes('menages').length, 0)
  assert.strictEqual(b.envois.length, 0)
  b.lignes('public_tokens')[0].property_ids = [BIEN]
  await per.planifier(b.client, ctx(b))
  assert.strictEqual(b.lignes('blocs_periodiques')[0].blocage, null)
  assert.strictEqual(b.lignes('menages').length, 1)
})

test('À PART · deux blocs le même jour pour la même personne PARTAGENT un ménage ; une autre personne a le sien', async () => {
  const g1 = aPart({ depuis: '2026-11-29', pendant_sejour: true })
  const g2 = aPart({ rubrique: R(B_FOUR), depuis: '2026-11-29', pendant_sejour: true })
  const b = base({ blocs_periodiques: [g1, g2] })
  await per.planifier(b.client, ctx(b))
  assert.strictEqual(b.lignes('menages').length, 1)
  assert.deepStrictEqual(prevus(b).map(p => p.menage_id).sort(), [b.lignes('menages')[0].id, b.lignes('menages')[0].id])
  assert.strictEqual(b.envois.length, 1, 'une seule notification')
})

test('À PART · supprimé par l’hôte, il est REPORTÉ au premier jour libre suivant ; déplacé par l’hôte, il RESTE où il est', async () => {
  const b = base({ blocs_periodiques: [aPart({ depuis: '2026-11-29', pendant_sejour: true })] })
  await per.planifier(b.client, ctx(b))
  const m1 = b.lignes('menages')[0]
  assert.strictEqual(m1.departure_date, J(1))
  m1.status = 'cancelled'
  await per.planifier(b.client, ctx(b))
  const ligne1 = b.lignes('blocs_periodiques_suivi').find(s => s.menage_id === m1.id)
  assert.strictEqual(ligne1.statut, 'annule')
  const m2 = b.lignes('menages').find(m => m.status !== 'cancelled')
  assert.strictEqual(m2.departure_date, J(2), 'reporté au lendemain du jour supprimé')
  m2.departure_date = J(5)                                           // l'hôte le déplace
  await per.planifier(b.client, ctx(b))
  assert.deepStrictEqual(b.lignes('menages').filter(m => m.status !== 'cancelled').map(m => m.departure_date), [J(5)])
})

test('À PART · un placement SIMULTANÉ qui gagne : notre ménage est annulé AVANT toute notification', async () => {
  const b = base({ blocs_periodiques: [aPart({ depuis: '2026-11-29', pendant_sejour: true })] })
  let fait = false
  b.crochet((r) => {
    // Juste avant notre ligne « prévu », un autre placement pose la sienne.
    if (!fait && r.table === 'blocs_periodiques_suivi' && r.op === 'insert') {
      fait = true
      const g = b.lignes('blocs_periodiques')[0]
      b.lignes('blocs_periodiques_suivi').push({ id: crypto.randomUUID(), user_id: U, property_id: BIEN, bloc_periodique_id: g.id,
        menage_id: crypto.randomUUID(), rubrique: g.rubrique, mode: 'a_part', jour: J(1), statut: 'prevu' })
    }
  })
  await per.planifier(b.client, ctx(b))
  assert.deepStrictEqual(b.lignes('menages').map(m => m.status), ['cancelled'])
  assert.strictEqual(b.envois.length, 0)
  assert.strictEqual(b.lignes('menage_comments').length, 0)
})

test('À PART · un logement ARCHIVÉ ne reçoit plus de ménage', async () => {
  const b = base({ blocs_periodiques: [aPart({ depuis: '2026-11-29', pendant_sejour: true })] })
  b.lignes('properties')[0].archive_le = '2026-12-01T00:00:00Z'
  await per.planifier(b.client, ctx(b))
  assert.strictEqual(b.lignes('menages').length, 0)
})

test('PLACEMENT · CLOISONNÉ : le réglage d’un autre compte ne lit ni n’écrit rien de ce compte ; un logement en panne n’arrête pas les autres', async () => {
  const b = base({ blocs_periodiques: [reglage({ depuis: '2026-11-25' }), reglage({ user_id: AUTRE, depuis: '2026-11-25' })],
    menages: [menage(J(2)), menage(J(2), { user_id: AUTRE })] })
  await per.planifier(b.client, ctx(b, { userId: null, propertyId: null }))
  const p = prevus(b)
  assert.strictEqual(p.length, 2)
  for (const x of p) {
    const m = b.lignes('menages').find(y => y.id === x.menage_id)
    assert.strictEqual(m.user_id, x.user_id)
  }
  for (const r of b.requetes.filter(q => ['menages', 'menage_done', 'blocs_periodiques_suivi', 'properties', 'bookings_snapshot'].includes(q.table))) {
    if (r.op === 'insert') assert.ok([U, AUTRE].includes(r.charge.user_id), `${r.table}:insert sans user_id`)
    else assert.ok(r.filtres.some(f => f[0] === 'eq' && f[1] === 'user_id'), `${r.table}:${r.op} sans user_id`)
  }
  const b2 = base({ blocs_periodiques: [reglage({ depuis: '2026-11-25' }), reglage({ property_id: BIEN2, depuis: '2026-11-25' })],
    menages: [menage(J(2)), menage(J(2), { property_id: BIEN2 })] })
  b2.crochet((r) => { if (r.table === 'properties' && String((r.filtres.find(f => f[1] === 'provider_property_id') || [])[2]) === BIEN) b2.panne('menage_done:select') })
  b2.crochet((r) => { if (r.table === 'properties' && String((r.filtres.find(f => f[1] === 'provider_property_id') || [])[2]) === BIEN2) b2.reparer() })
  const r2 = await per.planifier(b2.client, ctx(b2, { propertyId: null }))
  assert.deepStrictEqual([r2.ok, r2.bilan.pannes, r2.bilan.places], [true, 1, 1])
})

// ─── 5. Au « Fait » (D11) ───────────────────────────────────────────────────
async function prevuSur (extra = {}) {
  const g = reglage({ depuis: '2026-11-25', derniere_fois: '2026-11-20', ...extra })
  const m = menage(J(0))
  const b = base({ blocs_periodiques: [g], menages: [m] })
  await per.planifier(b.client, ctx(b))
  return { b, g, m }
}

test('FAIT · coché = fait (auteur, heure, titre COPIÉ) et la dernière fois avance au jour du ménage ; décoché = pas fait ; absent de la liste = reste prévu', async () => {
  const { b, m } = await prevuSur()
  const g2 = reglage({ rubrique: 'deroule', depuis: '2026-11-25' })
  const g3 = reglage({ rubrique: 'acces', depuis: '2026-11-25' })
  b.lignes('blocs_periodiques').push(g2, g3)
  await per.planifier(b.client, ctx(b))
  assert.strictEqual(prevus(b).length, 3)
  const r = await per.rendreAuFait(b.client, { userId: U, menage: m, providerId: ANNA, maintenant: '2026-12-28T11:00:00Z',
    reponses: [{ rubrique: R(B_VITRES), fait: true }, { rubrique: 'deroule', fait: false }, { rubrique: 'cuisine', fait: true }] })
  assert.deepStrictEqual([r.ok, r.faits, r.pasFaits], [true, 1, 1])
  const s = (rub) => b.lignes('blocs_periodiques_suivi').find(x => x.rubrique === rub)
  assert.deepStrictEqual([s(R(B_VITRES)).statut, s(R(B_VITRES)).par, s(R(B_VITRES)).titre, s(R(B_VITRES)).le], ['fait', ANNA, 'Vitres', '2026-12-28T11:00:00Z'])
  assert.deepStrictEqual([s('deroule').statut, s('deroule').titre], ['pas_fait', null])
  assert.strictEqual(s('acces').statut, 'prevu')
  const g = (rub) => b.lignes('blocs_periodiques').find(x => x.rubrique === rub)
  assert.deepStrictEqual([g(R(B_VITRES)).derniere_fois, g(R(B_VITRES)).dernier_passage], [J(0), J(0)])
  assert.deepStrictEqual([g('deroule').derniere_fois, g('deroule').dernier_passage], [null, J(0)])
})

test('FAIT · REJOUÉ ne change rien ; une réponse remplace un « pas fait » SANS auteur (file hors ligne arrivée après l’hôte), jamais une réponse', async () => {
  const { b, m } = await prevuSur()
  b.lignes('menage_done').push({ user_id: U, property_id: BIEN, booking_id: m.booking_id, departure_date: m.departure_date })
  await per.planifier(b.client, ctx(b))
  const s = () => b.lignes('blocs_periodiques_suivi').find(x => x.menage_id === m.id)
  assert.deepStrictEqual([s().statut, s().par], ['pas_fait', null])
  await per.rendreAuFait(b.client, { userId: U, menage: m, providerId: ANNA, reponses: [{ rubrique: R(B_VITRES), fait: true }] })
  assert.deepStrictEqual([s().statut, s().par], ['fait', ANNA])
  const r = await per.rendreAuFait(b.client, { userId: U, menage: m, providerId: LENA, reponses: [{ rubrique: R(B_VITRES), fait: false }] })
  assert.deepStrictEqual([r.faits, r.pasFaits, s().statut, s().par], [0, 0, 'fait', ANNA])
})

test('FAIT · la dernière fois ne RECULE jamais ; sans liste (ancienne app) rien ne s’écrit ; une panne se dit', async () => {
  const { b, m } = await prevuSur()
  b.lignes('blocs_periodiques')[0].derniere_fois = J(5)
  await per.rendreAuFait(b.client, { userId: U, menage: m, providerId: ANNA, reponses: [{ rubrique: R(B_VITRES), fait: true }] })
  assert.strictEqual(b.lignes('blocs_periodiques')[0].derniere_fois, J(5))
  const { b: b2, m: m2 } = await prevuSur()
  for (const rep of [undefined, null, 'oui', {}]) {
    const r = await per.rendreAuFait(b2.client, { userId: U, menage: m2, providerId: ANNA, reponses: rep })
    assert.deepStrictEqual([r.ok, r.faits, r.pasFaits], [true, 0, 0])
  }
  assert.strictEqual(prevus(b2).length, 1)
  b2.panne('blocs_periodiques_suivi:update')
  assert.ok((await per.rendreAuFait(b2.client, { userId: U, menage: m2, providerId: ANNA, reponses: [{ rubrique: R(B_VITRES), fait: true }] })).panne)
})

test('FAIT · le titre d’un bloc pas encore rendu suit le titre COURANT ; celui d’un bloc rendu reste celui du jour du rendu (C9)', async () => {
  const { b, m } = await prevuSur()
  b.lignes('menage_fiche_blocs')[0].titre = 'Vitres et miroirs'
  let s = await per.suiviDesMenages(b.client, { userId: U, menageIds: [m.id] })
  assert.strictEqual(s.suivi.get(m.id)[0].titre, 'Vitres et miroirs')
  await per.rendreAuFait(b.client, { userId: U, menage: m, providerId: ANNA, reponses: [{ rubrique: R(B_VITRES), fait: true }] })
  b.lignes('menage_fiche_blocs')[0].titre = 'Baies'
  s = await per.suiviDesMenages(b.client, { userId: U, menageIds: [m.id] })
  assert.deepStrictEqual(s.suivi.get(m.id).map(x => [x.statut, x.titre]), [['fait', 'Vitres et miroirs']])
  s = await per.suiviDesMenages(b.client, { userId: U, menageIds: [m.id], statuts: ['prevu'] })
  assert.strictEqual(s.suivi.size, 0)
})

// ─── 6. Le tirage du contrôle (spec §5.2) ───────────────────────────────────
test('TIRAGE · un bloc périodique ne se tire QUE sur les ménages où il est prévu ; un ménage « Périodique » ne tire QUE ses blocs', async () => {
  const g = reglage({ depuis: '2026-11-25' })
  const gp = aPart({ rubrique: 'deroule', depuis: '2026-11-25', pendant_sejour: true })
  const mPrevu = menage(J(0)); const mAutre = menage(J(0))
  const b = base({ blocs_periodiques: [g, gp], menages: [mPrevu, mAutre],
    controle_reglages: ['acces', 'deroule', R(B_VITRES)].map(rub => ({ user_id: U, property_id: BIEN, rubrique: rub, frequence: 'chaque' })),
    controle_lignes: ['acces', 'deroule', R(B_VITRES)].map(rub => ({ id: crypto.randomUUID(), user_id: U, property_id: BIEN, rubrique: rub })),
    controle_tirages: [] })
  await per.planifier(b.client, ctx(b))
  // Le bloc inclus est sur l'un des deux ménages du jour ; on fixe lequel.
  const ligne = prevus(b).find(p => p.rubrique === R(B_VITRES))
  ligne.menage_id = mPrevu.id
  const mPer = b.lignes('menages').find(m => m.type === 'periodique')
  const t = await controle.tirerControles(b.client, { userId: U, menages: [mPrevu, mAutre, mPer].map(m => ({ ...m })), aujourdhui: J(0), aleatoire: () => 0 })
  assert.ok(t.ok)
  const demandes = (id) => Object.entries(t.tirages.get(id) || {}).filter(([, v]) => v.demande).map(([r]) => r).sort()
  assert.deepStrictEqual(demandes(mPrevu.id), ['acces', R(B_VITRES)].sort(), '« deroule » est périodique et n’est pas prévu ici')
  assert.deepStrictEqual(demandes(mAutre.id), ['acces'])
  assert.deepStrictEqual(demandes(mPer.id), ['deroule'], 'le ménage « Périodique » ne tire que son bloc')
})

test('TIRAGE · sans la migration (table absente), le contrôle tire comme avant — jamais en panne pour ça ; une VRAIE panne coupe', async () => {
  const m = menage(J(0))
  const b = base({ menages: [m], controle_reglages: [{ user_id: U, property_id: BIEN, rubrique: 'acces', frequence: 'chaque' }],
    controle_lignes: [{ id: crypto.randomUUID(), user_id: U, property_id: BIEN, rubrique: 'acces' }], controle_tirages: [] })
  const absente = { message: 'Could not find the table \'public.blocs_periodiques\' in the schema cache', code: 'PGRST205' }
  const orig = b.client.from
  b.client.from = (t) => t.startsWith('blocs_periodiques')
    ? { select () { return this }, eq () { return this }, in () { return this }, neq () { return this }, order () { return this },
        range () { return Promise.resolve({ data: null, error: absente }) } }
    : orig(t)
  const t = await controle.tirerControles(b.client, { userId: U, menages: [m], aujourdhui: J(0) })
  assert.ok(t.ok)
  assert.strictEqual(t.tirages.get(m.id).acces.demande, true)
  const b2 = base({ menages: [m] })
  b2.panne('blocs_periodiques:select')
  assert.ok((await controle.tirerControles(b2.client, { userId: U, menages: [m], aujourdhui: J(0) })).panne)
})

// ─── 7. Le passage quotidien ────────────────────────────────────────────────
test('CRON · rien avant 8 h de Paris ; une fois par jour de Paris ; le marqueur est posé APRÈS, et pas sur une panne', async () => {
  const b = base({ blocs_periodiques: [reglage({ depuis: '2026-11-25' })], menages: [menage(J(2))] })
  const avant = await per.planifierSiDu(b.client, { maintenant: new Date('2026-12-28T06:30:00Z'), notifier: b.notifier })  // 7 h 30
  assert.strictEqual(avant.saute, 'heure')
  assert.strictEqual(b.lignes('cron_logs').length, 0)
  const r = await per.planifierSiDu(b.client, { maintenant: new Date('2026-12-28T07:05:00Z'), notifier: b.notifier })    // 8 h 05
  assert.strictEqual(r.bilan.places, 1)
  assert.strictEqual(b.lignes('cron_logs')[0].id, 'blocs-periodiques')
  const ensuite = await per.planifierSiDu(b.client, { maintenant: new Date('2026-12-28T21:00:00Z'), notifier: b.notifier })
  assert.strictEqual(ensuite.saute, 'fait')
  const b2 = base({ blocs_periodiques: [reglage({ depuis: '2026-11-25' })] })
  b2.panne('menages:select')
  const r2 = await per.planifierSiDu(b2.client, { maintenant: new Date('2026-12-28T10:00:00Z'), notifier: b2.notifier })
  assert.deepStrictEqual([r2.reste, b2.lignes('cron_logs').length], [true, 0])
})

test('BLOC SUPPRIMÉ · sa périodicité s’éteint : réglage inactif, prévu retiré, ménage « Périodique » vide annulé', async () => {
  const b = base({ blocs_periodiques: [aPart({ depuis: '2026-11-29', pendant_sejour: true })] })
  await per.planifier(b.client, ctx(b))
  const r = await per.oublierBloc(b.client, { ...ctx(b), rubrique: R(B_VITRES) })
  assert.deepStrictEqual([r.ok, r.annules.length], [true, 1])
  assert.strictEqual(b.lignes('blocs_periodiques')[0].actif, false)
  assert.strictEqual(prevus(b).length, 0)
  assert.strictEqual(b.lignes('menages')[0].status, 'cancelled')
  assert.ok((await per.oublierBloc(b.client, { ...ctx(b), rubrique: 'acces' })).ok, 'un bloc jamais périodique : rien à faire')
})
