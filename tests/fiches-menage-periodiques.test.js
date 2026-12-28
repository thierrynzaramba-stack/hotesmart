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
  assert.deepStrictEqual(r.bilan, { biens: 1, places: 1, crees: 0, retires: 0, pasFaits: 0, annules: 0, pannes: 0, enPanne: [] })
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
  const b = base({ blocs_periodiques: [reglage({ depuis: '2026-11-25' }), reglage({ user_id: AUTRE, rubrique: 'deroule', depuis: '2026-11-25' })],
    menages: [menage(J(2)), menage(J(2), { user_id: AUTRE })] })
  await per.planifier(b.client, ctx(b, { userId: null, propertyId: null }))
  const p = prevus(b)
  assert.strictEqual(p.length, 2)
  for (const x of p) {
    const m = b.lignes('menages').find(y => y.id === x.menage_id)
    assert.strictEqual(m.user_id, x.user_id)
  }
  for (const r of b.requetes.filter(q => ['menages', 'menage_done', 'blocs_periodiques_suivi', 'properties', 'bookings_snapshot'].includes(q.table))) {
    // Le balayage du cron (les lignes « prévu » de TOUS les comptes, pour
    // libérer celles des réglages décochés — C3) lit sans compte, par
    // construction : chaque libération qui suit est cloisonnée.
    if (r.table === 'blocs_periodiques_suivi' && r.op === 'select' && r.filtres.length === 1 && r.filtres[0][1] === 'statut') continue
    if (r.op === 'insert') assert.ok([U, AUTRE].includes(r.charge.user_id), `${r.table}:insert sans user_id`)
    else assert.ok(r.filtres.some(f => f[0] === 'eq' && f[1] === 'user_id'), `${r.table}:${r.op} sans user_id`)
  }
  const b2 = base({ blocs_periodiques: [reglage({ depuis: '2026-11-25' }), reglage({ property_id: BIEN2, rubrique: 'deroule', depuis: '2026-11-25' })],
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
  const ensuite = await per.planifierSiDu(b.client, { maintenant: new Date('2026-12-28T15:00:00Z'), notifier: b.notifier })
  assert.strictEqual(ensuite.saute, 'fait')
  // Review 1, C8 : rien à partir de 21 h — aucune notification la nuit.
  const b3 = base({ blocs_periodiques: [reglage({ depuis: '2026-11-25' })], menages: [menage(J(2))] })
  assert.strictEqual((await per.planifierSiDu(b3.client, { maintenant: new Date('2026-12-28T20:05:00Z'), notifier: b3.notifier })).saute, 'heure')
  assert.strictEqual(b3.lignes('blocs_periodiques_suivi').length, 0)
  // Une panne GÉNÉRALE (les réglages illisibles) ne pose pas le marqueur.
  const b2 = base({ blocs_periodiques: [reglage({ depuis: '2026-11-25' })] })
  b2.panne('blocs_periodiques:select')
  const r2 = await per.planifierSiDu(b2.client, { maintenant: new Date('2026-12-28T10:00:00Z'), notifier: b2.notifier })
  assert.deepStrictEqual([!!r2.panne, b2.lignes('cron_logs').length], [true, 0])
})

test('CRON · review 1, C8 : un logement en panne est NOTÉ au marqueur, et seuls les logements en panne sont rejoués ensuite', async () => {
  const b = base({ blocs_periodiques: [reglage({ depuis: '2026-11-25' }), reglage({ property_id: BIEN2, rubrique: 'deroule', depuis: '2026-11-25' })],
    menages: [menage(J(2)), menage(J(2), { property_id: BIEN2 })] })
  let enPanne = true
  b.crochet((r) => { if (enPanne && r.table === 'menages' && r.op === 'select' && r.filtres.some(f => f[1] === 'property_id' && f[2] === BIEN2)) b.panne('menages:select') })
  b.crochet((r) => { if (r.table === 'menages' && r.op === 'select' && r.filtres.some(f => f[1] === 'property_id' && f[2] === BIEN)) b.reparer() })
  const r = await per.planifierSiDu(b.client, { maintenant: new Date('2026-12-28T09:00:00Z'), notifier: b.notifier })
  assert.deepStrictEqual([r.reste, r.bilan.places, r.bilan.enPanne], [true, 1, [`${U}|${BIEN2}`]])
  assert.deepStrictEqual(b.lignes('cron_logs')[0].errors, [`${U}|${BIEN2}`])
  enPanne = false
  b.reparer()
  const avant = b.requetes.length
  const r2 = await per.planifierSiDu(b.client, { maintenant: new Date('2026-12-28T09:05:00Z'), notifier: b.notifier })
  assert.deepStrictEqual([r2.bilan.biens, r2.bilan.places, r2.bilan.enPanne], [1, 1, []])
  assert.ok(!b.requetes.slice(avant).some(q => q.table === 'menages' && q.filtres.some(f => f[1] === 'property_id' && f[2] === BIEN)),
    'le logement déjà placé n’est pas rejoué')
  assert.deepStrictEqual(b.lignes('cron_logs')[0].errors, [])
  assert.strictEqual((await per.planifierSiDu(b.client, { maintenant: new Date('2026-12-28T09:10:00Z'), notifier: b.notifier })).saute, 'fait')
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

// ─── 8. La migration, sur un vrai Postgres ──────────────────────────────────
const SOCLE = `
  create role anon; create role authenticated;
  alter default privileges in schema public grant all on tables to anon, authenticated;
  create schema auth; create table auth.users (id uuid primary key);
  create schema storage;
  create table storage.buckets (id text primary key, name text, public boolean,
    file_size_limit bigint, allowed_mime_types text[]);
  create table public.profiles (id uuid primary key);
  create table public.menages (id uuid primary key, booking_id text, type text);
  alter table public.menages add constraint menages_type_valide
    check (type is null or type in ('controle', 'supplementaire', 'controle_qualite'));
`
const LOTS = () => ['2026-12-22-menage-fiches.sql', '2026-12-27-menage-controles.sql', '2026-12-28-menage-fiche-blocs.sql']
  .map(f => lire('migrations', f))
const LOT3B = () => lire('migrations', '2026-12-29-blocs-periodiques.sql')
const CTRL = () => lire('migrations', '2026-12-29-controle-blocs-periodiques.sql')
async function pg () {
  const { PGlite } = await import('@electric-sql/pglite')
  const db = new PGlite()
  await db.exec(SOCLE)
  await db.query('insert into auth.users values ($1), ($2)', [U, AUTRE])
  await db.query('insert into public.profiles values ($1)', [ANNA])
  for (const l of LOTS()) await db.exec(l)
  return db
}

test('MIGRATION · lignes de moins de 60 caractères (collage manuel), pour la migration et son contrôle', () => {
  for (const f of ['2026-12-29-blocs-periodiques.sql', '2026-12-29-controle-blocs-periodiques.sql']) {
    const longues = lire('migrations', f).split('\n').filter(l => l.length >= 60)
    assert.deepStrictEqual(longues, [], f)
  }
})

test('MIGRATION · le contrôle ÉCHOUE avant elle, puis rend 8 « ok » ; elle se rejoue', async () => {
  const db = await pg()
  const avant = (await db.query(CTRL())).rows
  assert.strictEqual(avant.length, 8)
  assert.deepStrictEqual(avant.filter(l => l.etat !== 'ok').map(l => l.point).sort(),
    ['RLS sur les deux tables', 'heure du reglage sur le suivi', 'table blocs_periodiques', 'table du suivi',
      'type periodique des menages', 'un seul menage prevu par bloc'].sort())
  await db.exec(LOT3B())
  await db.exec(LOT3B())
  assert.deepStrictEqual((await db.query(CTRL())).rows.map(l => l.etat), Array(8).fill('ok'))
})

test('MIGRATION · CONTRE-ÉPREUVE : sans ses `revoke`, « DROIT CLIENT » ; sans RLS, « RLS COUPEE »', async () => {
  const db = await pg()
  await db.exec(LOT3B().replace(/revoke all on public\.blocs_periodiques_suivi\s+from anon, authenticated;/, ''))
  assert.strictEqual((await db.query(CTRL())).rows.find(l => l.point === 'aucun droit client').etat, 'DROIT CLIENT')
  await db.exec('alter table public.blocs_periodiques disable row level security')
  assert.strictEqual((await db.query(CTRL())).rows.find(l => l.point === 'RLS sur les deux tables').etat, 'RLS COUPEE')
})

test('MIGRATION · les bornes du réglage, un réglage par bloc et logement ; UN SEUL « prévu » par bloc ; un ménage « periodique » accepté', async () => {
  const db = await pg()
  await db.exec(LOT3B())
  const regler = (rub, n, unite, bien = BIEN, mode = 'inclus') => db.query(`insert into blocs_periodiques
    (user_id, property_id, rubrique, intervalle_n, intervalle_unite, mode, depuis) values ($1, $2, $3, $4, $5, $6, '2026-12-28') returning id`,
  [U, bien, rub, n, unite, mode])
  const g = (await regler('acces', 365, 'jour')).rows[0].id
  await regler(R(B_VITRES), 52, 'semaine')
  await regler('deroule', 24, 'mois')
  await assert.rejects(regler('equipements', 366, 'jour', '1'), /blocs_periodiques_intervalle/)
  await assert.rejects(regler('equipements', 53, 'semaine', '2'), /blocs_periodiques_intervalle/)
  await assert.rejects(regler('equipements', 25, 'mois', '3'), /blocs_periodiques_intervalle/)
  await assert.rejects(regler('equipements', 0, 'mois', '4'), /blocs_periodiques_intervalle/)
  await assert.rejects(regler('equipements', 1, 'an', '5'), /intervalle_unite_check|blocs_periodiques_intervalle/)
  await assert.rejects(regler('equipements', 1, 'mois', '6', 'parfois'), /mode_check/)
  await assert.rejects(regler('cuisine', 1, 'mois', '7'), /rubrique_check/)
  await assert.rejects(regler('acces', 2, 'mois'), /blocs_periodiques_un_par_bloc/)
  const m1 = crypto.randomUUID(); const m2 = crypto.randomUUID()
  await db.query(`insert into public.menages values ($1, 'resa-1', null), ($2, 'hote-x', 'periodique')`, [m1, m2])
  const suivre = (m, statut = 'prevu') => db.query(`insert into blocs_periodiques_suivi
    (user_id, property_id, bloc_periodique_id, menage_id, rubrique, mode, jour, statut) values ($1, $2, $3, $4, 'acces', 'inclus', '2026-12-30', $5)`,
  [U, BIEN, g, m, statut])
  await suivre(m1)
  await assert.rejects(suivre(m2), /blocs_periodiques_suivi_un_prevu/)
  await db.query(`update blocs_periodiques_suivi set statut = 'fait' where menage_id = $1`, [m1])
  await suivre(m2)
  await assert.rejects(suivre(m1, 'pas_fait'), /blocs_periodiques_suivi_un/)
  await assert.rejects(db.query(`update blocs_periodiques_suivi set statut = 'oublie' where menage_id = $1`, [m2]), /statut_check/)
  await assert.rejects(db.query(`insert into public.menages values ($1, 'hote-y', 'autre')`, [crypto.randomUUID()]), /menages_type_valide/)
})

test('MIGRATION · supprimer le compte emporte réglages et suivi ; supprimer un réglage emporte son suivi', async () => {
  const db = await pg()
  await db.exec(LOT3B())
  const g = (await db.query(`insert into blocs_periodiques (user_id, property_id, rubrique, intervalle_n, intervalle_unite, mode, depuis)
    values ($1, $2, 'acces', 1, 'mois', 'inclus', '2026-12-28') returning id`, [AUTRE, BIEN])).rows[0].id
  const m = crypto.randomUUID()
  await db.query(`insert into public.menages values ($1, 'resa-1', null)`, [m])
  await db.query(`insert into blocs_periodiques_suivi (user_id, property_id, bloc_periodique_id, menage_id, rubrique, mode, jour)
    values ($1, $2, $3, $4, 'acces', 'inclus', '2026-12-30')`, [AUTRE, BIEN, g, m])
  await db.query('delete from auth.users where id = $1', [AUTRE])
  assert.strictEqual((await db.query('select count(*)::int n from blocs_periodiques')).rows[0].n, 0)
  assert.strictEqual((await db.query('select count(*)::int n from blocs_periodiques_suivi')).rows[0].n, 0)
})

// ─── 9. Les endpoints ───────────────────────────────────────────────────────
// Ils lisent l'horloge : dates RELATIVES, au jour de Paris.
const Module = require('node:module')
const jourParis = (n = 0) => {
  const auj = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Paris' }).format(new Date())
  return plus(auj, n)
}
const MEMBRE = '22222222-2222-4222-8222-222222222222'
const TOKEN = 'tok-anna'
function remplacer (rel, exports) {
  const abs = require.resolve(path.join(RACINE, rel))
  const m = new Module(abs); m.exports = exports; m.loaded = true
  require.cache[abs] = m
}
function monter (b, api, { user = U } = {}) {
  b.client.auth = { getUser: async () => (user ? { data: { user: { id: user } }, error: null } : { data: null, error: { message: 'x' } }) }
  remplacer('node_modules/@supabase/supabase-js', { createClient: () => b.client })
  remplacer('lib/cron-property-status.js', { markReady: async () => {} })
  b.notifs = []
  remplacer('lib/cleaning/notifier-prestataire.js', new Proxy({}, {
    get: (o, nom) => async (x) => { b.notifs.push([nom, x]); return { push: 0, sms: false, email: false } }
  }))
  remplacer('lib/notifications/evenements-menages.js', new Proxy({}, { get: () => async () => {} }))
  for (const mod of [api, '../lib/require-permission', '../lib/permissions', '../lib/stats-avis', '../lib/attribution-prestataire']) {
    try { delete require.cache[require.resolve(mod)] } catch {}
  }
  return require(api)
}
function reponse () {
  const r = { code: 200, body: null }
  r.status = c => { r.code = c; return r }
  r.json = x => { r.body = x; return r }
  r.setHeader = () => {}
  r.end = () => r
  return r
}
const postH = (body, entetes = {}) => ({ method: 'POST', query: {}, body, headers: { authorization: 'Bearer jeton', ...entetes } })
const getH = (q, entetes = {}) => ({ method: 'GET', query: q, headers: { authorization: 'Bearer jeton', ...entetes } })
function membre (b, droits) {
  b.lignes('profiles').push({ id: 'pr-membre', account_user_id: U, member_user_id: MEMBRE, active: true, accepted_at: '2026-01-01' })
  b.lignes('profile_permissions').push({ profile_id: 'pr-membre', property_scope: 'all', property_ids: [], ...droits })
}
const PERIO = (extra = {}) => ({ action: 'fiche_periodique', property_id: BIEN, rubrique: R(B_VITRES), actif: true,
  intervalle_n: 2, intervalle_unite: 'jour', mode: 'inclus', ...extra })

test('HÔTE · enregistrer place TOUT DE SUITE et rend la liste : prévu sur le premier ménage de départ à l’échéance', async () => {
  const b = base({ menages: [menage(jourParis(1)), menage(jourParis(3)), menage(jourParis(6))] })
  const handler = monter(b, '../api/menages')
  const res = reponse()
  await handler(postH(PERIO()), res)
  assert.strictEqual(res.code, 200)
  assert.strictEqual(res.body.placement, 'fait')
  const r = res.body.periodiques.find(x => x.rubrique === R(B_VITRES))
  assert.deepStrictEqual([r.echeance, r.prevu_le, r.mode], [jourParis(2), jourParis(3), 'inclus'])
  assert.strictEqual(b.lignes('blocs_periodiques')[0].maj_par, U)
})

test('HÔTE · « À part » sans le droit de confier : 403 et RIEN d’écrit ; avec, 200 et le ménage « Périodique » est créé et sa personne prévenue', async () => {
  let b = base()
  membre(b, { menages: 'write', prestataires: 'read' })
  let handler = monter(b, '../api/menages', { user: MEMBRE })
  let res = reponse()
  await handler(postH(PERIO({ mode: 'a_part', provider_id: ANNA, pendant_sejour: true }), { 'x-compte': U }), res)
  assert.deepStrictEqual([res.code, res.body.code], [403, 'droit'])
  assert.strictEqual(b.lignes('blocs_periodiques').length, 0)
  res = reponse()
  await handler(postH(PERIO(), { 'x-compte': U }), res)
  assert.strictEqual(res.code, 200, 'le mode « inclus » ne confie rien à personne')
  b = base()
  membre(b, { menages: 'write', prestataires: 'write' })
  handler = monter(b, '../api/menages', { user: MEMBRE })
  res = reponse()
  await handler(postH(PERIO({ mode: 'a_part', provider_id: ANNA, pendant_sejour: true }), { 'x-compte': U }), res)
  assert.strictEqual(res.code, 200)
  const m = b.lignes('menages')[0]
  assert.deepStrictEqual([m.type, m.provider_id, m.departure_date, m.user_id], ['periodique', ANNA, jourParis(2), U])
  assert.deepStrictEqual(b.notifs.map(n => [n[0], n[1].providerId]), [['notifierAssignation', ANNA]])
  assert.match(b.notifs[0][1].lien, /\/apps\/menages\/public$/)
})

test('HÔTE · un membre `menages: read` : 403 avant toute écriture ; un logement hors du compte : 404', async () => {
  const b = base()
  membre(b, { menages: 'read', prestataires: 'write' })
  let handler = monter(b, '../api/menages', { user: MEMBRE })
  let res = reponse()
  await handler(postH(PERIO(), { 'x-compte': U }), res)
  assert.strictEqual(res.code, 403)
  handler = monter(b, '../api/menages')
  res = reponse()
  await handler(postH(PERIO({ property_id: '000000' })), res)
  assert.strictEqual(res.code, 404)
  assert.ok(!b.requetes.some(r => r.table === 'blocs_periodiques' && r.op !== 'select'))
})

test('HÔTE · la FICHE porte les réglages ; leur panne rend `periodiques: null`, la fiche reste lisible', async () => {
  const b = base({ blocs_periodiques: [reglage({ depuis: jourParis(-10) })] })
  const handler = monter(b, '../api/menages')
  let res = reponse()
  await handler(getH({ action: 'fiche', bien: BIEN }), res)
  assert.strictEqual(res.code, 200)
  assert.deepStrictEqual(res.body.periodiques.map(x => [x.rubrique, x.actif]), [[R(B_VITRES), true]])
  b.panne('blocs_periodiques:select')
  res = reponse()
  await handler(getH({ action: 'fiche', bien: BIEN }), res)
  assert.deepStrictEqual([res.code, res.body.periodiques], [200, null])
})

test('HÔTE · un ménage « Périodique » GARDE son type (409) ; déplacé, son suivi suit le jour ; sa fiche dit ses blocs', async () => {
  const b = base({ blocs_periodiques: [reglage({ mode: 'a_part', provider_id: ANNA, depuis: jourParis(-31), pendant_sejour: true })] })
  await per.planifier(b.client, { userId: U, propertyId: BIEN, aujourdhui: jourParis(0), notifier: b.notifier })
  const m = b.lignes('menages')[0]
  const handler = monter(b, '../api/menages')
  const corps = { property_id: BIEN, booking_id: m.booking_id, departure_date: m.departure_date }
  let res = reponse()
  await handler(postH({ action: 'modifier_hote', ...corps, type: 'supplementaire' }), res)
  assert.strictEqual(res.code, 409)
  res = reponse()
  await handler(postH({ action: 'modifier_hote', ...corps, nouveau_jour: jourParis(4) }), res)
  assert.strictEqual(res.code, 200)
  assert.strictEqual(prevus(b)[0].jour, jourParis(4))
  res = reponse()
  await handler(getH({ action: 'controle_menage', bien: BIEN, booking: m.booking_id, jour: jourParis(4) }), res)
  assert.deepStrictEqual(res.body.periodiques.map(x => [x.rubrique, x.statut, x.titre]), [[R(B_VITRES), 'prevu', 'Vitres']])
})

test('HÔTE · SUPPRIMER un bloc ajouté éteint sa périodicité : réglage inactif, ménage « Périodique » annulé, personne prévenue', async () => {
  const b = base({ blocs_periodiques: [reglage({ mode: 'a_part', provider_id: ANNA, depuis: jourParis(-31), pendant_sejour: true })] })
  await per.planifier(b.client, { userId: U, propertyId: BIEN, aujourdhui: jourParis(0), notifier: b.notifier })
  const handler = monter(b, '../api/menages')
  const res = reponse()
  await handler(postH({ action: 'fiche_bloc_supprimer', property_id: BIEN, rubrique: R(B_VITRES) }), res)
  assert.strictEqual(res.code, 200)
  assert.strictEqual(b.lignes('blocs_periodiques')[0].actif, false)
  assert.strictEqual(b.lignes('menages')[0].status, 'cancelled')
  assert.deepStrictEqual(b.notifs.map(n => n[0]), ['notifierRetrait'])
})

// La prestataire : son lien, son profil, un ménage d'il y a deux jours.
function prestataire (b) {
  const m = menage(jourParis(-2), { booking_id: 'b1' })
  b.lignes('menages').push(m)
  const g = reglage({ depuis: jourParis(-40) })
  b.lignes('blocs_periodiques').push(g)
  b.lignes('blocs_periodiques_suivi').push({ id: crypto.randomUUID(), user_id: U, property_id: BIEN, bloc_periodique_id: g.id,
    menage_id: m.id, rubrique: R(B_VITRES), mode: 'inclus', jour: m.departure_date, statut: 'prevu', par: null, le: null, titre: null })
  return { m, g, handler: monter(b, '../api/menages-public') }
}
const postP = (m, action, extra = {}) => ({ method: 'POST', query: { token: TOKEN }, headers: {},
  body: { action, booking_id: m.booking_id, property_id: BIEN, departure_date: m.departure_date, ...extra } })

test('PRESTATAIRE · « Fait » avec ses blocs cochés : le bloc est FAIT (par elle), puis le ménage ; sans la liste, il reste prévu', async () => {
  let b = base()
  let { m, handler } = prestataire(b)
  let res = reponse()
  await handler(postP(m, 'markDone', { periodiques: [{ rubrique: R(B_VITRES), fait: true }] }), res)
  assert.strictEqual(res.code, 200)
  const s = b.lignes('blocs_periodiques_suivi')[0]
  assert.deepStrictEqual([s.statut, s.par, s.titre], ['fait', ANNA, 'Vitres'])
  assert.strictEqual(b.lignes('blocs_periodiques')[0].derniere_fois, m.departure_date)
  assert.strictEqual(b.lignes('menage_done').length, 1)
  b = base()
  ;({ m, handler } = prestataire(b))
  res = reponse()
  await handler(postP(m, 'markDone'), res)
  assert.strictEqual(res.code, 200)
  assert.strictEqual(b.lignes('blocs_periodiques_suivi')[0].statut, 'prevu', 'une ancienne app ne répond rien : le placement dira « pas fait »')
})

test('PRESTATAIRE · une PANNE en écrivant ses réponses : 503 et le ménage n’est PAS marqué (la file hors ligne rejouera)', async () => {
  const b = base()
  const { m, handler } = prestataire(b)
  b.panne('blocs_periodiques_suivi:update')
  const res = reponse()
  await handler(postP(m, 'markDone', { periodiques: [{ rubrique: R(B_VITRES), fait: true }] }), res)
  assert.strictEqual(res.code, 503)
  assert.strictEqual(b.lignes('menage_done').length, 0)
})

test('PRESTATAIRE · la validation du CONTRÔLE porte aussi ses blocs ; un « Fait » refusé pour contrôle GARDE ses réponses (C7)', async () => {
  const b = base({ controle_reglages: [{ user_id: U, property_id: BIEN, rubrique: 'acces', frequence: 'chaque' }],
    controle_lignes: [{ id: crypto.randomUUID(), user_id: U, property_id: BIEN, rubrique: 'acces', source: 'point', libelle: 'Clés rangées', forme: 'case', ordre: 1 }],
    controle_tirages: [], controle_reponses: [] })
  const { m, handler } = prestataire(b)
  let res = reponse()
  await handler(postP(m, 'markDone', { periodiques: [{ rubrique: R(B_VITRES), fait: true }] }), res)
  assert.strictEqual(res.code, 409, 'un contrôle est dû : le ménage n’est pas marqué')
  assert.strictEqual(b.lignes('menage_done').length, 0)
  // Review 1, C7 : ses réponses sont GARDÉES malgré le refus (la file hors
  // ligne retire l'action refusée) ; une seconde réponse ne les remplace pas.
  assert.deepStrictEqual([b.lignes('blocs_periodiques_suivi')[0].statut, b.lignes('blocs_periodiques_suivi')[0].par], ['fait', ANNA])
  const ligne = b.lignes('controle_lignes')[0]
  res = reponse()
  await handler(postP(m, 'controleValider', { reponses: [{ ligne_id: ligne.id, reponse: 'fait' }],
    periodiques: [{ rubrique: R(B_VITRES), fait: false }] }), res)
  assert.strictEqual(res.code, 200, JSON.stringify(res.body))
  assert.strictEqual(b.lignes('blocs_periodiques_suivi')[0].statut, 'fait')
  assert.strictEqual(b.lignes('menage_done').length, 1)
})

test('PRESTATAIRE · la fiche du logement porte l’étiquette de chaque bloc périodique', async () => {
  const b = base()
  const { handler } = prestataire(b)
  const res = reponse()
  await handler({ method: 'GET', query: { token: TOKEN, action: 'fiche', bien: BIEN }, headers: {} }, res)
  assert.strictEqual(res.code, 200)
  assert.deepStrictEqual(res.body.periodiques, { [R(B_VITRES)]: { intervalle_n: 1, intervalle_unite: 'mois', mode: 'inclus' } })
})

test('PLANNING · chaque ménage servi porte ses blocs PRÉVUS (titres compris) ; un ménage « Périodique » pendant un séjour dit « Voyageurs présents » — un jour d’arrivée, non', async () => {
  const b = base()
  const m1 = menage(J(1), { booking_id: 'r1' }); const m2 = menage(J(2), { booking_id: 'r2' })
  const mp = menage(J(5), { booking_id: 'hote-p', type: 'periodique' })
  const mq = menage(J(8), { booking_id: 'hote-q', type: 'periodique' })
  b.lignes('menages').push(m1, m2, mp, mq)
  const g = reglage(); const gf = reglage({ rubrique: 'deroule' })
  b.lignes('blocs_periodiques').push(g, gf)
  const suivi = (gg, mm, statut = 'prevu') => b.lignes('blocs_periodiques_suivi').push({ id: crypto.randomUUID(), user_id: U, property_id: BIEN,
    bloc_periodique_id: gg.id, menage_id: mm.id, rubrique: gg.rubrique, mode: 'inclus', jour: mm.departure_date, statut, par: null, le: null, titre: null })
  suivi(g, m1); suivi(gf, m1); suivi(gf, m2, 'fait')
  const bookings = [
    { id: 'r1', propId: BIEN, departure: J(1) }, { id: 'r2', propId: BIEN, departure: J(2) },
    { id: 'hote-p', propId: BIEN, departure: J(5), origine: 'hote', type: 'periodique' },
    { id: 'hote-q', propId: BIEN, departure: J(8), origine: 'hote', type: 'periodique' }]
  const sejours = [{ id: 's1', propId: BIEN, arrival: J(3), departure: J(7) }, { id: 's2', propId: BIEN, arrival: J(8), departure: J(9) }]
  const r = await per.enrichirPlanning(b.client, { userId: U, menages: [m1, m2, mp, mq], bookings, sejours })
  assert.ok(r.ok)
  assert.deepStrictEqual(bookings[0].periodiques, [{ rubrique: 'deroule', titre: 'Déroulé du ménage' }, { rubrique: R(B_VITRES), titre: 'Vitres' }])
  assert.strictEqual(bookings[1].periodiques, undefined, 'un bloc déjà fait ne s’annonce plus')
  assert.deepStrictEqual([bookings[2].voyageurs_presents, bookings[3].voyageurs_presents], [true, undefined])
  assert.strictEqual(bookings[0].voyageurs_presents, undefined, 'seul un ménage « Périodique » porte le drapeau')
  // Le planning appelle bien ce module, sur ses lignes servies.
  const src = lire('api', 'menages-public.js')
  assert.match(src, /periodiques\.enrichirPlanning\(supabase, \{ userId, menages: menagesAssignes,\s+bookings: allBookings, sejours: sejoursDesBiens \}\)/)
})

// ─── Correctifs de la review 1 (docs/recette/reviews-menages-fiches-lot3b.md) ─

test('C1 · SUPPRIMER un bloc « À part » sans le droit de confier : 403, et le bloc n’est PAS supprimé ; un bloc « inclus » se supprime', async () => {
  const b = base({ blocs_periodiques: [reglage({ mode: 'a_part', provider_id: ANNA, depuis: jourParis(-31), pendant_sejour: true })] })
  await per.planifier(b.client, { userId: U, propertyId: BIEN, aujourdhui: jourParis(0), notifier: b.notifier })
  membre(b, { menages: 'write', prestataires: 'read' })
  const handler = monter(b, '../api/menages', { user: MEMBRE })
  let res = reponse()
  await handler(postH({ action: 'fiche_bloc_supprimer', property_id: BIEN, rubrique: R(B_VITRES) }, { 'x-compte': U }), res)
  assert.deepStrictEqual([res.code, res.body.code], [403, 'droit'])
  assert.strictEqual(b.lignes('menage_fiche_blocs').find(x => x.id === B_VITRES).supprime_le, null)
  assert.strictEqual(b.lignes('menages')[0].status, 'accepted')
  assert.strictEqual(b.notifs.length, 0)
  b.lignes('blocs_periodiques').push(reglage({ rubrique: R(B_FOUR), depuis: jourParis(-31) }))
  res = reponse()
  await handler(postH({ action: 'fiche_bloc_supprimer', property_id: BIEN, rubrique: R(B_FOUR) }, { 'x-compte': U }), res)
  assert.strictEqual(res.code, 200, 'un bloc « inclus » ne confie rien à personne')
})

test('C2 · un bloc ajouté SUPPRIMÉ dont le réglage est resté actif : le placement l’éteint et annule son ménage ; le décocher reste possible', async () => {
  const b = base({ blocs_periodiques: [aPart({ depuis: '2026-11-29', pendant_sejour: true })] })
  await per.planifier(b.client, ctx(b))
  assert.strictEqual(b.lignes('menages')[0].status, 'accepted')
  b.lignes('menage_fiche_blocs').find(x => x.id === B_VITRES).supprime_le = '2026-12-28T12:00:00Z'
  const r = await per.planifier(b.client, ctx(b))
  assert.strictEqual(r.bilan.annules, 1)
  assert.strictEqual(b.lignes('blocs_periodiques')[0].actif, false)
  assert.strictEqual(b.lignes('menages')[0].status, 'cancelled')
  await per.planifier(b.client, ctx(b))
  assert.strictEqual(b.lignes('menages').length, 1, 'plus aucun ménage créé')
  const b2 = base({ blocs_periodiques: [reglage()] })
  b2.lignes('menage_fiche_blocs').find(x => x.id === B_VITRES).supprime_le = '2026-12-28T12:00:00Z'
  const d = await per.ecrireReglage(b2.client, { ...ctx(b2), rubrique: R(B_VITRES), corps: { actif: false } })
  assert.deepStrictEqual([d.ok, d.change], [true, true])
  assert.strictEqual((await per.ecrireReglage(b2.client, { ...ctx(b2), rubrique: R(B_VITRES), corps: CORPS() })).refus, 'bloc_introuvable', 'le recocher, non')
})

test('C3 / R2 · la libération EN PANNE : le réglage neuf est écrit, et le placement suivant retire le ménage de l’ancienne personne puis crée celui de la nouvelle ; un réglage décoché garde-t-il un « prévu » ? le placement le libère', async () => {
  const b = base({ blocs_periodiques: [aPart({ depuis: '2026-11-29', pendant_sejour: true, maj_le: '2026-12-20T10:00:00Z' })] })
  await per.planifier(b.client, ctx(b))
  b.lignes('public_tokens')[1].property_ids = [BIEN, BIEN2]
  b.panne('blocs_periodiques_suivi:delete')
  const r = await per.ecrireReglage(b.client, { ...ctx(b), rubrique: R(B_VITRES), peutConfier: true,
    corps: CORPS({ mode: 'a_part', provider_id: LENA, pendant_sejour: true }) })
  assert.ok(r.panne)
  assert.strictEqual(b.lignes('blocs_periodiques')[0].provider_id, LENA, 'le réglage est écrit')
  b.reparer()
  await per.planifier(b.client, ctx(b))
  const actifs = b.lignes('menages').filter(m => m.status !== 'cancelled')
  assert.deepStrictEqual(actifs.map(m => m.provider_id), [LENA])
  assert.deepStrictEqual(b.envois.slice(-2).map(e => [e[0], e[1].providerId]), [['retrait', ANNA], ['assignation', LENA]])
  // Le ménage annulé par nous n'est pas un report de l'hôte.
  assert.deepStrictEqual(b.lignes('blocs_periodiques_suivi').filter(l => l.statut === 'annule'), [])
  assert.strictEqual(b.lignes('blocs_periodiques')[0].dernier_passage || null, null)
  // Un placement qui a lu le réglage juste avant qu'il soit décoché.
  const b3 = base({ blocs_periodiques: [aPart({ depuis: '2026-11-29', pendant_sejour: true })] })
  await per.planifier(b3.client, ctx(b3))
  b3.lignes('blocs_periodiques')[0].actif = false
  const r3 = await per.planifier(b3.client, ctx(b3, { userId: null, propertyId: null }))
  assert.strictEqual(r3.bilan.annules, 1)
  assert.strictEqual(prevus(b3).length, 0)
  assert.strictEqual(b3.lignes('menages')[0].status, 'cancelled')
  // Un ménage fait SANS réponse, puis le réglage décoché : « pas fait », pas « prévu » à jamais.
  const { b: b4, m } = await prevuSur()
  b4.lignes('menage_done').push({ user_id: U, property_id: BIEN, booking_id: m.booking_id, departure_date: m.departure_date })
  await per.ecrireReglage(b4.client, { ...ctx(b4), rubrique: R(B_VITRES), corps: { actif: false } })
  assert.deepStrictEqual(b4.lignes('blocs_periodiques_suivi').map(x => [x.statut, x.par]), [['pas_fait', null]])
})

test('C4 · un ménage « Périodique » AVANCÉ par l’hôte reste où il est : ni retrait, ni nouvelle assignation', async () => {
  const b = base({ blocs_periodiques: [aPart({ depuis: plus(J(4), -30), intervalle_n: 30, intervalle_unite: 'jour', pendant_sejour: true })] })
  await per.planifier(b.client, ctx(b))
  const m = b.lignes('menages')[0]
  assert.strictEqual(m.departure_date, J(4))
  m.departure_date = J(2)
  b.envois.length = 0
  await per.planifier(b.client, ctx(b))
  assert.deepStrictEqual(b.lignes('menages').map(x => [x.departure_date, x.status]), [[J(2), 'accepted']])
  assert.strictEqual(b.envois.length, 0)
})

test('C5 · deux passes qui libèrent le même ménage « Périodique » : UN seul retrait ; C6 · le retrait porte le NOM du logement', async () => {
  const b = base({ blocs_periodiques: [aPart({ depuis: '2026-11-29', pendant_sejour: true })] })
  await per.planifier(b.client, ctx(b))
  b.envois.length = 0
  const g = b.lignes('blocs_periodiques')[0]
  await Promise.all([
    per.liberer(b.client, { userId: U, propertyId: BIEN, reglageId: g.id, aujourdhui: AUJ, notifier: b.notifier }),
    per.liberer(b.client, { userId: U, propertyId: BIEN, reglageId: g.id, aujourdhui: AUJ, notifier: b.notifier })
  ])
  assert.deepStrictEqual(b.envois.map(e => [e[0], e[1].propertyName]), [['retrait', 'La bulle']])
  assert.strictEqual(b.lignes('menage_assignment_log').filter(x => x.event === 'cancelled').length, 1)
})

// ─── Review 2 : R1, R2, R3 ──────────────────────────────────────────────────
// Une panne qui ne frappe qu'UNE requête, la première qui correspond.
function panneUneFois (b, t, op, si = () => true) {
  let fait = false; let active = false
  b.crochet((r) => {
    if (active) { b.reparer(`${t}:${op}`); active = false }
    if (!fait && r.table === t && r.op === op && si(r)) { fait = true; active = true; b.panne(`${t}:${op}`) }
  })
}
const T1 = '2026-12-20T10:00:00.000Z'
const MAINTENANT = Date.parse('2026-12-28T15:00:00Z')
const periodique = (jour, extra = {}) => menage(jour, { booking_id: `hote-${crypto.randomUUID()}`, type: 'periodique',
  created_at: '2026-12-28T13:00:00Z', ...extra })

test('R1 · l’ANNULATION en panne pendant un changement de personne : la ligne reste, et le réessai retire le ménage d’Anna — jamais deux ménages', async () => {
  const b = base({ blocs_periodiques: [aPart({ depuis: '2026-11-29', pendant_sejour: true, maj_le: T1 })] })
  await per.planifier(b.client, ctx(b))
  b.lignes('public_tokens')[1].property_ids = [BIEN, BIEN2]
  panneUneFois(b, 'menages', 'update', r => r.charge && r.charge.status === 'cancelled')
  const corps = CORPS({ mode: 'a_part', provider_id: LENA, pendant_sejour: true })
  const r = await per.ecrireReglage(b.client, { ...ctx(b), rubrique: R(B_VITRES), peutConfier: true, corps })
  assert.ok(r.panne)
  assert.strictEqual(prevus(b).length, 1, 'la ligne d’Anna n’est pas retirée tant que son ménage ne l’est pas')
  const r2 = await per.ecrireReglage(b.client, { ...ctx(b), rubrique: R(B_VITRES), peutConfier: true, corps })
  assert.ok(r2.ok)
  await per.planifier(b.client, ctx(b))
  const actifs = b.lignes('menages').filter(m => m.status !== 'cancelled')
  assert.deepStrictEqual(actifs.map(m => m.provider_id), [LENA])
  assert.deepStrictEqual(b.envois.filter(e => e[0] === 'retrait').map(e => e[1].providerId), [ANNA])
})

test('R1 · un ménage « Périodique » à venir resté SANS AUCUNE ligne « prévu » est annulé au placement, sa personne prévenue — pas s’il a moins de 5 minutes, pas s’il est passé, pas s’il porte un bloc', async () => {
  const vide = periodique(J(3))
  const frais = periodique(J(4), { created_at: '2026-12-28T14:58:00Z' })
  const passe = periodique(J(-2))
  const porte = periodique(J(5))
  const g = aPart({ depuis: AUJ, maj_le: T1 })   // échéance dans un mois : rien à placer
  const autre = aPart({ rubrique: R(B_FOUR), depuis: '2026-11-29', pendant_sejour: true, maj_le: T1 })
  const b = base({ blocs_periodiques: [g, autre], menages: [vide, frais, passe, porte],
    blocs_periodiques_suivi: [{ id: crypto.randomUUID(), user_id: U, property_id: BIEN, bloc_periodique_id: autre.id,
      menage_id: porte.id, rubrique: autre.rubrique, mode: 'a_part', jour: J(5), statut: 'prevu', reglage_le: T1 }] })
  const out = await per.planifier(b.client, ctx(b, { maintenant: MAINTENANT }))
  assert.ok(out.ok)
  const statut = (m) => b.lignes('menages').find(x => x.id === m.id).status
  assert.deepStrictEqual([statut(vide), statut(frais), statut(passe), statut(porte)], ['cancelled', 'accepted', 'accepted', 'accepted'])
  assert.deepStrictEqual(b.envois.map(e => [e[0], e[1].providerId, e[1].departureDate]), [['retrait', ANNA, J(3)]])
})

test('R2 · une ligne posée sous un RÉGLAGE ANTÉRIEUR se libère : le ménage de l’ancienne personne est retiré, la nouvelle a le sien ; le même réglage ne bouge rien', async () => {
  const b = base({ blocs_periodiques: [aPart({ depuis: '2026-11-29', pendant_sejour: true, maj_le: T1 })] })
  await per.planifier(b.client, ctx(b))
  assert.strictEqual(prevus(b)[0].reglage_le, T1, 'la ligne porte l’heure de son réglage')
  b.envois.length = 0
  await per.planifier(b.client, ctx(b))
  assert.strictEqual(b.envois.length, 0)
  // Le réglage a changé pendant qu'une passe lisait l'ancien : la ligne d'Anna a survécu.
  b.lignes('public_tokens')[1].property_ids = [BIEN, BIEN2]
  Object.assign(b.lignes('blocs_periodiques')[0], { provider_id: LENA, maj_le: '2026-12-28T09:00:00.000Z' })
  await per.planifier(b.client, ctx(b))
  const actifs = b.lignes('menages').filter(m => m.status !== 'cancelled')
  assert.deepStrictEqual(actifs.map(m => m.provider_id), [LENA])
  assert.deepStrictEqual(b.envois.map(e => [e[0], e[1].providerId]), [['retrait', ANNA], ['assignation', LENA]])
  assert.deepStrictEqual(prevus(b).map(p => p.reglage_le), ['2026-12-28T09:00:00.000Z'])
})

test('R2 · l’ÉCRITURE du réglage en panne : rien n’est libéré, Anna n’est pas prévenue, le réglage reste le sien', async () => {
  const b = base({ blocs_periodiques: [aPart({ depuis: '2026-11-29', pendant_sejour: true, maj_le: T1 })] })
  await per.planifier(b.client, ctx(b))
  b.lignes('public_tokens')[1].property_ids = [BIEN, BIEN2]
  b.envois.length = 0
  b.panne('blocs_periodiques:update')
  const r = await per.ecrireReglage(b.client, { ...ctx(b), rubrique: R(B_VITRES), peutConfier: true,
    corps: CORPS({ mode: 'a_part', provider_id: LENA, pendant_sejour: true }) })
  assert.ok(r.panne)
  assert.strictEqual(b.envois.length, 0)
  assert.deepStrictEqual(b.lignes('menages').map(m => [m.provider_id, m.status]), [[ANNA, 'accepted']])
  assert.strictEqual(b.lignes('blocs_periodiques')[0].provider_id, ANNA)
})

test('R3 · une ligne posée par une autre passe ENTRE deux lectures du balayage n’est pas prise pour une orpheline', async () => {
  const b = base()
  let fait = false
  b.crochet((r) => {
    if (fait || r.table !== 'blocs_periodiques_suivi' || r.op !== 'select') return
    fait = true
    // Une autre passe coche le bloc, crée et confie son ménage.
    const g = aPart({ depuis: '2026-11-29', pendant_sejour: true, maj_le: T1 })
    const m = periodique(J(1))
    b.lignes('blocs_periodiques').push(g)
    b.lignes('menages').push(m)
    b.lignes('blocs_periodiques_suivi').push({ id: crypto.randomUUID(), user_id: U, property_id: BIEN, bloc_periodique_id: g.id,
      menage_id: m.id, rubrique: g.rubrique, mode: 'a_part', jour: J(1), statut: 'prevu', reglage_le: T1, par: null, le: null, titre: null })
  })
  await per.planifier(b.client, ctx(b, { maintenant: MAINTENANT }))
  assert.deepStrictEqual(b.lignes('menages').map(m => m.status), ['accepted'])
  assert.strictEqual(prevus(b).length, 1)
  assert.strictEqual(b.envois.length, 0)
})

test('R3 · l’état du réglage est RELU juste avant de libérer : décoché puis recoché pendant la passe, il garde son ménage', async () => {
  const b = base({ blocs_periodiques: [aPart({ depuis: '2026-11-29', pendant_sejour: true, maj_le: T1 })] })
  await per.planifier(b.client, ctx(b))
  b.envois.length = 0
  const g = b.lignes('blocs_periodiques')[0]
  b.crochet((r) => {
    if (r.table !== 'blocs_periodiques' || r.op !== 'select') return
    const parId = r.filtres.some(f => f[1] === 'id')
    g.actif = parId
  })
  await per.planifier(b.client, ctx(b, { maintenant: MAINTENANT }))
  assert.deepStrictEqual(b.lignes('menages').map(m => m.status), ['accepted'])
  assert.strictEqual(prevus(b).length, 1)
  assert.strictEqual(b.envois.length, 0)
})
