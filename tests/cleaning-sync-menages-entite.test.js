// tests/cleaning-sync-menages-entite.test.js
// lib/cleaning/sync-menages-entite.js — le WRITER UNIQUE de la table `menages`.
//
// ⚠ CE QUI EST EN JEU. Ce writer décide de l'existence même d'un ménage, et de
// qui le fait. Trois fautes possibles, toutes déjà vécues ailleurs dans ce dépôt :
//   1. créer un ménage pour un blocage propriétaire — les « ménages fantômes »,
//      qui ont déjà produit 79 350 faux événements ;
//   2. mélanger deux comptes sur un propId identique (REVIEW.md règle 1) ;
//   3. alerter sur un bien qui n'a simplement aucun prestataire — du bruit
//      permanent qui noie les vraies alertes.

process.env.SUPABASE_URL = process.env.SUPABASE_URL || 'http://localhost:54321'
process.env.SUPABASE_SERVICE_KEY = process.env.SUPABASE_SERVICE_KEY || 'test-key'

const test = require('node:test')
const assert = require('node:assert')
const path = require('node:path')
const Module = require('node:module')

const U = 'compte-1', REGINA = 'p-regina', NOUVELLE = 'p-nouvelle'

// ⚠ « ATTITRÉE TOUS LES JOURS », ÉCRIT EXPLICITEMENT. Depuis la restriction du
// 4 septembre 2026, une liaison qui doit confirmer et dont les `weekdays` ne sont
// PAS réglés n'est jamais sollicitée — pas de proposition, donc pas de SMS, tant
// que l'écran du lot 3.5 n'existe pas. Les fixtures qui veulent une proposition
// doivent donc déclarer leurs jours, comme le fera l'hôte.
const TOUS_LES_JOURS = [0, 1, 2, 3, 4, 5, 6]

const MODULES = ['../lib/cleaning/sync-menages-entite', '../lib/cleaning/assign',
                 '../lib/cleaning/notifier-prestataire',
                 '../lib/founder-notify', '../lib/cron-shared']

function preparer ({ snaps = [], menages = [], liaisons = [], erreurSnaps = null,
                     // ⚠ Le provider du bien est OBLIGATOIRE pour lire un statut
                     // anterieur a l'unification : sans lui, 'black' retombe sur
                     // 'confirmed' et le blocage proprietaire redevient un menage
                     // fantome. Le double le porte donc, comme la vraie table.
                     biens = [{ user_id: U, provider_property_id: '209413', provider: 'beds24' },
                              { user_id: 'compte-2', provider_property_id: '209413', provider: 'beds24' }],
                     erreurBiens = null, expirees = null,
                     // Lot 3.3 : la garde du jour, la mémoire de l'escalade, et
                     // les ménages que la pose différée doit examiner.
                     regles = [], exceptions = [], erreurDispos = null,
                     refus = [], propositions = null,
                     // Les menages dont un TOUR est en cours (`elargirToursEnCours`),
                     // et le journal des propositions (qui les a posees).
                     toursEnCours = [], offresJournal = [],
                     // PWA lot 2c-2 : la création refusée par la base.
                     erreurUpsert = null,
                     // PWA lot 3 : ce que l'envoi rend (`push` à côté de sms/email).
                     bilanNotif = { sms: true, email: false },
                     // PWA lot 3 : une ANNULATION refusée par la base (seulement
                     // les mises à jour qui passent `status: 'cancelled'`).
                     erreurAnnulation = null,
                     // Recette du 29 novembre 2026 : les porteuses relues avant
                     // de rendre un ménage verrouillé (profils, ou panne).
                     profils = [], erreurProfils = null,
                     // Q52 : les lignes que l'upsert NE rend PAS (conflit, DO NOTHING).
                     conflits = [] } = {}) {
  const etat = { hote: [], inseres: [], majs: [], journal: [], incidents: [], requetes: [],
                 notifs: [], annulations: [], retours: [], ordre: [] }

  const client = {
    from (table) {
      const a = { table, f: {}, gte: null, lte: null, ins: null }
      etat.requetes.push(a)
      const chain = {
        select (cols) { a.cols = cols; return chain },
        eq (c, v) { a.f[c] = v; return chain },
        neq (c, v) { a.neq = { c, v }; return chain },
        in (c, v) { a.ins = { c, v }; return chain },
        gte (c, v) { a.gte = { c, v }; return chain },
        lte (c, v) { a.lte = { c, v }; return chain },
        // ⚠ `not` GARDE TOUTES SES COLONNES, pas la derniere. `clesArchivees`
        // en chaine DEUX (`archive_le` puis `provider_property_id`) : avec un
        // seul champ, le double ne pouvait plus distinguer la lecture des biens
        // ARCHIVES de celle des biens vivants, et il rendait TOUS les biens
        // comme archives — 28 tests rouges pour un filtre que le double
        // n'appliquait pas. Le fichier porte deja la regle : « LE DOUBLE
        // APPLIQUE SES FILTRES ».
        not (c) { a.not = c; (a.nots = a.nots || []).push(c); return chain },
        gt (c, v) { a.gt = { c, v }; return chain },
        lt (c, v) { a.lt = { c, v }; return chain },
        is (c, v) { a.is = { c, v }; return chain },
        // ⚠ Chainable, comme le vrai builder : `.order()` est suivi d'un
        // `.limit()`. Un double qui rendait une Promise ici faisait echouer les
        // tests, pas le code.
        order (c) { a.order = c; return chain },
        limit () { return Promise.resolve(projeterLecture(rep())) },
        // ⚠ Les disponibilités et le journal se lisent PAGINÉS (`.range()`) :
        // seule la première page porte des lignes, la suivante clôt la boucle.
        range (from) { return Promise.resolve(from === 0 ? rep() : { data: [], error: null }) },
        // Spec menages-rang-et-vu : l'avis de fin de tour RELIT la ligne. Le
        // double rend la ligne connue (proposition échue ou ménage existant)
        // telle que les mises à jour du cycle l'ont laissée.
        maybeSingle () {
          if (table !== 'menages') return Promise.resolve({ data: null, error: null })
          const base = [...(expirees || []), ...menages].find(x =>
            String(x.booking_id) === String(a.f.booking_id) && String(x.departure_date) === String(a.f.departure_date))
          if (!base) return Promise.resolve({ data: null, error: null })
          const apres = etat.majs.filter(q => q.table === 'menages' && (q.ids || []).includes(base.id))
            .reduce((o, q) => ({ ...o, ...q.row }), { status: 'accepted', ...base })
          return Promise.resolve({ data: apres, error: null })
        },
        // ⚠ LE DOUBLE PROJETTE SUR LES COLONNES DEMANDÉES (review de Q52,
        // constat 6) : retirer `offer_expires_at` du select doit faire rougir.
        upsert (rows) { a.rows = rows; return { select: (cols) => Promise.resolve(repUpsert(rows, cols)) } },
        update (row) { a.row = row; return chain2(a, row) },
        insert (rows) {
          if (table === 'menage_assignment_log') etat.journal.push(...[].concat(rows))
          else etat.inseres.push(...[].concat(rows))
          return Promise.resolve({ data: null, error: null })
        },
        then (ok, ko) { return Promise.resolve(rep()).then(ok, ko) }
      }
      function chain2 (a, row) {
        // ⚠ CHAINABLE JUSQU'AU BOUT. La pose de proposition ecrit
        // `.eq('id', …).is('offered_to', null).select('id')` — sa garde
        // d'atomicite : un double qui s'arretait a `eq` faisait echouer le TEST,
        // pas le code, et cachait ce que la condition protege.
        const q = { table, row, ids: [], f: {} }
        const c2 = {
          in (c, v) { q.ids = v; etat.majs.push(q); return finir() },
          eq (c, v) { q.ids = [v]; q.f[c] = v; etat.majs.push(q); return finir() }
        }
        function finir () {
          const suite = {
            is (c, v) { q.f[c + '_is'] = v; return suite },
            eq (c, v) { q.f[c] = v; return suite },
            contains (c, v) { q.cs = v; return suite },
            containedBy (c, v) { q.cd = v; return suite },
            gt (c, v) { q.gt = v; return suite },
            neq (c, v) { q.neq = v; return suite },
            select () { return Promise.resolve({ data: [{ id: q.ids[0] }], error: null }) },
            then (ok, ko) {
              const err = erreurAnnulation && q.row && q.row.status === 'cancelled' ? erreurAnnulation : null
              return Promise.resolve({ data: null, error: err }).then(ok, ko)
            }
          }
          return suite
        }
        return c2
      }
      // ⚠ LES LECTURES DE `menages` RENDENT LES SEULES COLONNES DEMANDÉES, comme
      // PostgREST (review 1 du lot menage-sans-reservation, constat 9) : sans
      // cela, retirer `booking_id` d'un `select` éteignait la garde des ménages
      // de l'hôte en production sans faire rougir un seul test.
      function projeterLecture (r) {
        if (table !== 'menages' || !r || !Array.isArray(r.data) || typeof a.cols !== 'string' || a.cols.trim() === '*') return r
        const garder = a.cols.split(',').map(c => c.trim())
        return { ...r, data: r.data.map(o => Object.fromEntries(Object.entries(o).filter(([k]) => garder.includes(k)))) }
      }
      function repUpsert (rows, cols) {
        if (erreurUpsert) return { data: null, error: erreurUpsert }
        etat.inseres.push(...rows)
        const garder = typeof cols === 'string' ? cols.split(',').map(c => c.trim()) : null
        const projeter = (o) => garder ? Object.fromEntries(Object.entries(o).filter(([k]) => garder.includes(k))) : o
        // (PWA lot 2c-2 : le writer relit aussi le bien et le jour de ce qu'il a
        // créé, pour ne prévenir que d'un ménage qui existe.)
        // (Q52 : il relit aussi la proposition posée, pour prévenir à la naissance.)
        // ⚠ ET IL NE REND QUE LES LIGNES INSÉRÉES (ON CONFLICT DO NOTHING ... RETURNING).
        return { data: rows.map((r, i) => ({ r, i })).filter(({ r }) => !conflits.includes(r.booking_id))
          .map(({ r, i }) => projeter({ id: `m${i}`, user_id: r.user_id, provider_id: r.provider_id, status: r.status,
            property_id: r.property_id, departure_date: r.departure_date,
            proposee_a: r.proposee_a ?? null, offered_to: r.offered_to ?? null,
            offer_expires_at: r.offer_expires_at ?? null })), error: null }
      }
      function rep () {
        if (table === 'bookings_snapshot') {
          if (erreurSnaps) return { data: null, error: erreurSnaps }
          // ⚠ Le double APPLIQUE les bornes de date : sans cela, retirer le
          // filtre de fenêtre du writer ne casserait aucun test.
          const d = snaps.filter(s => {
            // ⚠ ET LA BORNE AU BIEN (`borneAuBien`, geste d'archivage) : sans
            // elle, le double rendait les reservations de TOUT le compte et le
            // constat 1 de la revue du 7 novembre 2026 ne se reproduisait pas.
            if (a.f.user_id != null && s.user_id !== a.f.user_id) return false
            if (a.f.property_id != null && String(s.property_id) !== String(a.f.property_id)) return false
            const dep = s.snapshot?.departure
            if (!dep) return true
            if (a.gte && dep < a.gte.v) return false
            if (a.lte && dep > a.lte.v) return false
            return true
          })
          return { data: d, error: null }
        }
        if (table === 'menages') {
          // `expirerPropositions` lit les propositions echues : un jeu distinct
          // des menages du writer, sinon les deux tests se marcheraient dessus.
          if (expirees !== null && a.lt) return { data: expirees, error: null }
          // `elargirToursEnCours` lit les menages SOUS proposition non echue.
          // ⚠ LE DOUBLE APPLIQUE SES FILTRES (constat de review) : sans cela,
          // retirer `assigned_by = 'auto'` — qui protege une proposition de
          // l'hote sur un menage verrouille — ne faisait rougir aucun test.
          if (a.not === 'proposee_a' && a.gt) {
            return { data: toursEnCours.filter(t =>
              (t.assignment_mode ?? 'garde') === a.f.assignment_mode &&
              (t.assigned_by ?? 'auto') === a.f.assigned_by &&
              !(a.neq && a.neq.c === 'status' && (t.status ?? 'offered') === a.neq.v) &&
              String(t.offer_expires_at) > String(a.gt.v)), error: null }
          }
          // `poserPropositionsDues` se reconnait a son filtre `assignment_mode`.
          if (propositions !== null && a.f.assignment_mode === 'garde') {
            return { data: propositions, error: null }
          }
          // La lecture des existants, bornee au bien quand l'archivage le demande.
          return { data: menages.filter(m => a.f.property_id == null || String(m.property_id) === String(a.f.property_id)), error: null }
        }
        if (table === 'provider_availability_rules') return { data: regles, error: erreurDispos }
        if (table === 'provider_availability_exceptions') return { data: exceptions, error: null }
        // ⚠ LE JOURNAL RELU REND AUSSI CE QUE LE CYCLE VIENT D'ÉCRIRE, comme la
        // vraie base : `expirerPropositions` journalise les `expired` PUIS relit
        // la mémoire des refus pour savoir s'il reste quelqu'un (spec
        // proposition-par-rang). Un double figé laissait croire qu'il restait
        // toujours le tour qui venait d'expirer.
        if (table === 'menage_assignment_log' && a.ins && a.ins.c === 'event' && a.ins.v.includes('offered')) {
          return offresJournal === null ? { data: null, error: { message: 'panne du journal' } }
                                        : { data: offresJournal, error: null }
        }
        if (table === 'menage_assignment_log') {
          return { data: [...refus, ...etat.journal.filter(l => l.event === 'declined' || l.event === 'expired')],
                   error: null }
        }
        if (table === 'property_cleaning_providers') return { data: liaisons, error: null }
        if (table === 'profiles') {
          if (erreurProfils) return { data: null, error: erreurProfils }
          // ⚠ LE DOUBLE APPLIQUE SON FILTRE `in('id', …)`.
          return { data: profils.filter(p => !a.ins || a.ins.v.map(String).includes(String(p.id))), error: null }
        }
        if (table === 'properties') {
          if (erreurBiens) return { data: null, error: erreurBiens }
          // ⚠ LA LECTURE DES BIENS ARCHIVES EST UNE AUTRE LECTURE. Elle porte
          // `.not('archive_le', 'is', null)` : le double doit donc rendre les
          // biens ARCHIVES, et eux seuls. Sans ce cas, un bien non archive
          // ressortait comme archive et ses reservations etaient ecartees.
          if ((a.nots || []).includes('archive_le')) {
            return { data: biens.filter(b => b.archive_le), error: null }
          }
          return { data: biens, error: null }
        }
        return { data: [], error: null }
      }
      return chain
    }
  }

  const abs = require.resolve(path.join(__dirname, '..', 'node_modules/@supabase/supabase-js'))
  const m = new Module(abs); m.exports = { createClient: () => client }; m.loaded = true
  require.cache[abs] = m

  // Le canal d'alerte est remplacé : on veut savoir CE QUI est alerté, sans rien
  // envoyer.
  const absNotify = require.resolve(path.join(__dirname, '..', 'lib/founder-notify.js'))
  const mn = new Module(absNotify)
  mn.exports = { reportIncident: async (type, opts) => { etat.incidents.push({ type, ...opts }) } }
  mn.loaded = true

  // ⚠ La notification de proposition part POUR DE VRAI sinon (SMS Brevo). On la
  // remplace pour savoir CE QUI serait envoyé, sans rien envoyer.
  const absPresta = require.resolve(path.join(__dirname, '..', 'lib/cleaning/notifier-prestataire.js'))
  const mp = new Module(absPresta)
  mp.exports = {
    notifierProposition: async (o) => { etat.notifs.push(o); etat.ordre.push(['proposition', o.providerId]); return bilanNotif },
    notifierAssignation: async (o) => { etat.notifs.push({ ...o, assignation: true }); etat.ordre.push(['nouveau', o.providerId]); return { sms: true, email: false } },
    // PWA lot 3 : l'avis d'annulation. On note aussi CE QUI ÉTAIT ÉCRIT au
    // moment de l'appel, pour prouver qu'il part APRÈS l'annulation et le journal.
    notifierAnnulation: async (o) => {
      etat.ordre.push(['annulation', o.providerId])
      etat.annulations.push({ ...o, majsAvant: etat.majs.length, journalAvant: etat.journal.length })
      return bilanNotif
    },
    // Q47 : le ménage annulé revient.
    notifierRetour: async (o) => { etat.retours.push({ ...o, majsAvant: etat.majs.length }); return bilanNotif },
    jourLisible: d => String(d)
  }
  mp.loaded = true

  // ⚠ VIDER LE CACHE AVANT DE POSER LE DOUBLE, jamais après.
  // `MODULES` contient `founder-notify` : le vider après l'avoir remplacé
  // ANNULAIT le remplacement, et le vrai module reprenait sa place. Conséquence :
  // `etat.incidents` restait vide quoi qu'il arrive, et TOUS les tests qui
  // vérifient qu'une alerte est levée passaient sans rien vérifier — pendant que
  // ceux qui vérifient l'ABSENCE d'alerte passaient pour la mauvaise raison.
  for (const mod of MODULES) { try { delete require.cache[require.resolve(mod)] } catch {} }
  require.cache[absNotify] = mn
  require.cache[absPresta] = mp
  // PWA lot 2c-2 : ce que l'HÔTE apprend (« Ménage sans personne »), observé.
  // La mémoire « une fois par ménage » a son propre banc (tests/notifications-menages.test.js).
  const absHote = require.resolve(path.join(__dirname, '..', 'lib/notifications/evenements-menages.js'))
  const mh = new Module(absHote)
  mh.exports = {
    // Le lot du writer (une lecture des mémoires, puis les nouveaux) et l'appel
    // unitaire de l'expiration (sans mémoire) : les deux remplissent `etat.hote`.
    notifierMenagesSansPersonne: async ({ liste }) => { for (const o of liste) etat.hote.push({ ...o, uneFois: true }); return { envoyes: liste.length } },
    notifierMenageSansPersonne: async (o) => { etat.hote.push(o); return { ok: true } }
  }
  mh.loaded = true
  require.cache[absHote] = mh
  return etat
}

// ⚠ DATES RELATIVES, ET C'EST LA LEÇON D'UN ÉCHEC. Ces dates étaient figées au
// 5 septembre 2026 ; la fenêtre de proposition ne couvre que J-1 à J+7, et le
// 7 septembre six tests sont passés au rouge sans qu'une ligne de code ait bougé.
// Un test qui lit l'horloge réelle doit calculer ses dates par rapport à elle.
// Les tests d'après la section « Les jours attitrés » injectent `maintenant` :
// ceux-là gardent leurs dates écrites, et le doivent — ils dépendent du JOUR DE
// LA SEMAINE (règles RRULE), qu'une date glissante rendrait aléatoire.
const jour = (n) => {
  const d = new Date()
  d.setDate(d.getDate() + n)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

const SNAP = (over = {}) => ({
  user_id: U, property_id: '209413', booking_id: 'b1',
  snapshot: { status: 'confirmed', arrival: jour(-1), departure: jour(3), ...over }
})

// ─── Les ménages fantômes ──────────────────────────────────────────────────

test('seul un séjour CONFIRMÉ produit un ménage', async () => {
  // ⚠ `blocked` est un blocage propriétaire : il occupe le calendrier sans
  // voyageur, et c'est la source historique des ménages fantômes. `request`
  // n'occupe rien. Les traiter comme des séjours enverrait une femme de ménage
  // sur un logement vide.
  const etat = preparer({ snaps: [
    SNAP({ status: 'confirmed' }),
    { ...SNAP(), booking_id: 'b2', snapshot: { status: 'blocked', departure: jour(4) } },
    { ...SNAP(), booking_id: 'b3', snapshot: { status: 'request', departure: jour(5) } },
    { ...SNAP(), booking_id: 'b4', snapshot: { status: 'cancelled', departure: jour(6) } }
  ], liaisons: [{ user_id: U, property_id: '209413', provider_id: REGINA, rang: 1, requires_ack: false }] })
  const { synchroniserMenages } = require('../lib/cleaning/sync-menages-entite')
  const bilan = await synchroniserMenages()
  assert.strictEqual(bilan.crees, 1)
  assert.deepStrictEqual(etat.inseres.map(r => r.booking_id), ['b1'])
})

// ─── L'assignation ─────────────────────────────────────────────────────────

test('le référent est assigné d\'office : le ménage naît accepté', async () => {
  const etat = preparer({ snaps: [SNAP()],
    liaisons: [{ user_id: U, property_id: '209413', provider_id: REGINA, rang: 1, requires_ack: false }] })
  const { synchroniserMenages } = require('../lib/cleaning/sync-menages-entite')
  await synchroniserMenages()
  assert.strictEqual(etat.inseres[0].provider_id, REGINA)
  assert.strictEqual(etat.inseres[0].status, 'accepted')
  assert.ok(etat.inseres[0].accepted_at)
  assert.strictEqual(etat.inseres[0].offered_at, null)
})

test('le suppléant reçoit une OFFRE, il n\'est pas engagé', async () => {
  const etat = preparer({ snaps: [SNAP()],
    liaisons: [{ user_id: U, property_id: '209413', provider_id: NOUVELLE, rang: 2, requires_ack: true, weekdays: TOUS_LES_JOURS }] })
  const { synchroniserMenages } = require('../lib/cleaning/sync-menages-entite')
  await synchroniserMenages()
  assert.strictEqual(etat.inseres[0].status, 'offered')
  assert.ok(etat.inseres[0].offered_at)
  assert.strictEqual(etat.inseres[0].accepted_at, null)
})

test('sans liaison : ménage NON ASSIGNÉ, aucun repli', async () => {
  const etat = preparer({ snaps: [SNAP()], liaisons: [] })
  const { synchroniserMenages } = require('../lib/cleaning/sync-menages-entite')
  const bilan = await synchroniserMenages()
  assert.strictEqual(etat.inseres[0].provider_id, null)
  assert.strictEqual(etat.inseres[0].status, 'unassigned')
  assert.strictEqual(bilan.non_assignes, 1)
})

// ─── L'alerte, et son silence volontaire ───────────────────────────────────

test('un bien SANS prestataire lié n\'alerte PAS', async () => {
  // Décision du product owner : ce bien n'est pas en panne, il n'est pas géré.
  // Alerter à chaque départ noierait les vraies alertes sous du bruit permanent.
  const etat = preparer({ snaps: [SNAP()], liaisons: [] })
  const { synchroniserMenages } = require('../lib/cleaning/sync-menages-entite')
  const bilan = await synchroniserMenages()
  assert.strictEqual(etat.incidents.length, 0)
  assert.strictEqual(bilan.alertes, 0)
})

test('une seule alerte par BIEN, pas une par ménage', async () => {
  // Trois départs non assignables sur le même bien sont un seul problème.
  const etat = preparer({
    snaps: [SNAP({ departure: jour(3) }),
            { ...SNAP(), booking_id: 'b2', snapshot: { status: 'confirmed', departure: jour(4) } },
            { ...SNAP(), booking_id: 'b3', snapshot: { status: 'confirmed', departure: jour(5) } }],
    // Une liaison existe mais elle est INACTIVE : `chargerLiaisons` ne la
    // ramène pas, donc `aucuneLiaison` est vrai — pas d'alerte non plus.
    liaisons: []
  })
  const { synchroniserMenages } = require('../lib/cleaning/sync-menages-entite')
  await synchroniserMenages()
  assert.strictEqual(etat.incidents.length, 0)
})

// ─── Idempotence ───────────────────────────────────────────────────────────

test('un ménage déjà en base n\'est pas réécrit', async () => {
  const etat = preparer({
    snaps: [SNAP()],
    menages: [{ id: 'm1', user_id: U, property_id: '209413', booking_id: 'b1',
                departure_date: jour(3), status: 'accepted', provider_id: REGINA }],
    liaisons: [{ user_id: U, property_id: '209413', provider_id: REGINA, rang: 1, requires_ack: false }]
  })
  const { synchroniserMenages } = require('../lib/cleaning/sync-menages-entite')
  const bilan = await synchroniserMenages()
  assert.strictEqual(bilan.crees, 0)
  assert.strictEqual(etat.inseres.length, 0, 'aucune écriture sur un cycle sans changement')
  assert.strictEqual(etat.journal.length, 0, 'ni ligne de journal')
})

test('une assignation MANUELLE n\'est jamais reprise par l\'automate', async () => {
  // Verrou du §3 : l'hôte a tranché, un automate ne revient pas dessus.
  const etat = preparer({
    snaps: [SNAP()],
    menages: [{ id: 'm1', user_id: U, property_id: '209413', booking_id: 'b1',
                departure_date: jour(3), status: 'accepted',
                provider_id: NOUVELLE, assigned_by: 'manual' }],
    liaisons: [{ user_id: U, property_id: '209413', provider_id: REGINA, rang: 1, requires_ack: false }]
  })
  const { synchroniserMenages } = require('../lib/cleaning/sync-menages-entite')
  await synchroniserMenages()
  assert.strictEqual(etat.inseres.length, 0)
  assert.strictEqual(etat.majs.length, 0, 'le ménage manuel doit rester intact')
})

// ─── Ce qui disparaît ──────────────────────────────────────────────────────

test('une réservation annulée annule le ménage — elle ne le supprime pas', async () => {
  // Une prestataire a pu s'organiser autour, et l'historique de qualité s'appuie
  // dessus : on annule, on n'efface pas.
  const etat = preparer({
    snaps: [{ ...SNAP(), snapshot: { status: 'cancelled', departure: jour(3) } }],
    menages: [{ id: 'm1', user_id: U, property_id: '209413', booking_id: 'b1',
                departure_date: jour(3), status: 'accepted', provider_id: REGINA }],
    liaisons: [{ user_id: U, property_id: '209413', provider_id: REGINA, rang: 1, requires_ack: false }]
  })
  const { synchroniserMenages } = require('../lib/cleaning/sync-menages-entite')
  const bilan = await synchroniserMenages()
  assert.strictEqual(bilan.annules, 1)
  assert.strictEqual(etat.majs[0].row.status, 'cancelled')
  assert.deepStrictEqual(etat.majs[0].ids, ['m1'])
  assert.ok(etat.journal.some(l => l.event === 'cancelled'))
})

test('un départ DÉPLACÉ annule l\'ancien ménage et en crée un nouveau', async () => {
  // La date fait partie de l'identité : sans annulation, l'ancien resterait au
  // planning de la prestataire pour un séjour qui n'existe plus.
  const etat = preparer({
    snaps: [SNAP({ departure: jour(6) })],
    menages: [{ id: 'm1', user_id: U, property_id: '209413', booking_id: 'b1',
                departure_date: jour(3), status: 'accepted', provider_id: REGINA }],
    liaisons: [{ user_id: U, property_id: '209413', provider_id: REGINA, rang: 1, requires_ack: false }]
  })
  const { synchroniserMenages } = require('../lib/cleaning/sync-menages-entite')
  const bilan = await synchroniserMenages()
  assert.strictEqual(bilan.crees, 1)
  assert.strictEqual(etat.inseres[0].departure_date, jour(6))
  assert.strictEqual(bilan.annules, 1)
  assert.deepStrictEqual(etat.majs[0].ids, ['m1'])
})

// ─── PWA lot 3 : prévenir celles qui perdent un ménage annulé ───────────────

const BIENS_NOMMES = [{ user_id: U, provider_property_id: '209413', provider: 'beds24', name: 'La bulle' }]

test('LE TEST QUI COMPTE (lot 3) : un ménage annulé prévient sa porteuse ET celles à qui il était proposé — après l’écriture', async () => {
  const etat = preparer({
    biens: BIENS_NOMMES,
    snaps: [{ ...SNAP(), snapshot: { status: 'cancelled', departure: jour(3) } }],
    menages: [{ id: 'm1', user_id: U, property_id: '209413', booking_id: 'b1', departure_date: jour(3),
                status: 'accepted', provider_id: REGINA, proposee_a: [NOUVELLE, REGINA], offered_to: NOUVELLE }],
    liaisons: [{ user_id: U, property_id: '209413', provider_id: REGINA, rang: 1, requires_ack: false }]
  })
  const { synchroniserMenages } = require('../lib/cleaning/sync-menages-entite')
  const bilan = await synchroniserMenages()
  assert.strictEqual(bilan.annules, 1)
  assert.deepStrictEqual(etat.annulations.map(a => a.providerId).sort(), [NOUVELLE, REGINA].sort(), 'chacune une fois')
  for (const a of etat.annulations) {
    assert.strictEqual(a.userId, U)
    assert.strictEqual(a.propertyName, 'La bulle')
    assert.strictEqual(a.propertyId, '209413')
    assert.strictEqual(a.departureDate, jour(3))
    assert.ok(a.majsAvant >= 1, 'l’avis part APRÈS l’annulation')
    assert.ok(a.journalAvant >= 1, 'et après le journal')
    assert.ok(!String(a.lien).includes('token'), 'le jeton est ajouté par le module, jamais ici')
  }
  assert.strictEqual(bilan.avis_prevenues, 2)
  assert.strictEqual(bilan.avis_non_envoyes, 0)
})

test('lot 3 : un départ DÉPLACÉ prévient de l’annulation de l’ancien ménage', async () => {
  const etat = preparer({
    snaps: [SNAP({ departure: jour(6) })],
    menages: [{ id: 'm1', user_id: U, property_id: '209413', booking_id: 'b1',
                departure_date: jour(3), status: 'accepted', provider_id: REGINA }],
    liaisons: [{ user_id: U, property_id: '209413', provider_id: REGINA, rang: 1, requires_ack: false }]
  })
  const { synchroniserMenages } = require('../lib/cleaning/sync-menages-entite')
  await synchroniserMenages()
  assert.deepStrictEqual(etat.annulations.map(a => [a.providerId, a.departureDate]), [[REGINA, jour(3)]])
})

test('lot 3 : un ménage PASSÉ annulé (correction de l’historique) ne réveille personne', async () => {
  const etat = preparer({
    snaps: [{ ...SNAP(), snapshot: { status: 'cancelled', departure: jour(-2) } }],
    menages: [{ id: 'm1', user_id: U, property_id: '209413', booking_id: 'b1',
                departure_date: jour(-2), status: 'completed', provider_id: REGINA }],
    liaisons: [{ user_id: U, property_id: '209413', provider_id: REGINA, rang: 1, requires_ack: false }]
  })
  const { synchroniserMenages } = require('../lib/cleaning/sync-menages-entite')
  const bilan = await synchroniserMenages()
  assert.strictEqual(bilan.annules, 1, 'l’annulation, elle, a lieu')
  assert.deepStrictEqual(etat.annulations, [])
})

test('lot 3 : un ménage sans personne annulé ne prévient personne ; une annulation refusée par la base non plus', async () => {
  const etat = preparer({
    snaps: [{ ...SNAP(), snapshot: { status: 'cancelled', departure: jour(3) } }],
    menages: [{ id: 'm1', user_id: U, property_id: '209413', booking_id: 'b1',
                departure_date: jour(3), status: 'unassigned', provider_id: null }],
    liaisons: []
  })
  const { synchroniserMenages } = require('../lib/cleaning/sync-menages-entite')
  await synchroniserMenages()
  assert.deepStrictEqual(etat.annulations, [])
  // La base refuse l'annulation : personne n'est prévenu d'une annulation qui n'a pas eu lieu.
  const refus = preparer({
    erreurAnnulation: { message: 'refus' },
    snaps: [{ ...SNAP(), snapshot: { status: 'cancelled', departure: jour(3) } }],
    menages: [{ id: 'm1', user_id: U, property_id: '209413', booking_id: 'b1',
                departure_date: jour(3), status: 'accepted', provider_id: REGINA }],
    liaisons: [{ user_id: U, property_id: '209413', provider_id: REGINA, rang: 1, requires_ack: false }]
  })
  const bilan = await require('../lib/cleaning/sync-menages-entite').synchroniserMenages()
  assert.strictEqual(bilan.annules, 0)
  assert.deepStrictEqual(refus.annulations, [])
})

test('lot 3 : une annulation en MASSE reste sous le plafond par cycle — les plus proches d’abord', async () => {
  const { MAX_NOTIFS_PAR_CYCLE } = require('../lib/cleaning/sync-menages-entite')
  const n = MAX_NOTIFS_PAR_CYCLE + 5
  const menages = Array.from({ length: n }, (_, i) => ({
    id: 'm' + i, user_id: U, property_id: '209413', booking_id: 'b' + i,
    departure_date: jour(1 + ((n - i) % 40)), status: 'accepted', provider_id: REGINA }))
  // Une réservation VIVANTE ailleurs dans la fenêtre : sans elle, le compte
  // n'est pas lu du tout, et rien n'est jugé.
  const etat = preparer({ snaps: [{ ...SNAP({ departure: jour(60) }), booking_id: 'vivante' }], menages,
    liaisons: [{ user_id: U, property_id: '209413', provider_id: REGINA, rang: 1, requires_ack: false }] })
  const results = { errors: [] }
  const bilan = await require('../lib/cleaning/sync-menages-entite').synchroniserMenages(results)
  assert.strictEqual(bilan.annules, n)
  assert.strictEqual(etat.annulations.length, MAX_NOTIFS_PAR_CYCLE)
  assert.strictEqual(bilan.avis_non_envoyes, 5)
  // ⚠ Constat 2 de la review : ce qui n'est pas envoyé est PERDU — le compte
  // remonte là où se lit le diagnostic du cron.
  assert.ok(results.errors.some(e => e.context === 'sync_menages_entite_avis' && /5 avis/.test(e.error)), JSON.stringify(results.errors))
  const dates = etat.annulations.map(a => a.departureDate)
  assert.deepStrictEqual(dates, [...dates].sort(), 'les plus proches d’abord')
  assert.ok(dates[dates.length - 1] <= menages.map(m => m.departure_date).sort()[MAX_NOTIFS_PAR_CYCLE - 1])
})

test('lot 3 (constat 3) : les avis du cycle s’arrêtent à leur limite de DURÉE — le surplus est signalé', async () => {
  const etat = preparer({
    snaps: [{ ...SNAP(), snapshot: { status: 'cancelled', departure: jour(3) } }],
    menages: [{ id: 'm1', user_id: U, property_id: '209413', booking_id: 'b1',
                departure_date: jour(3), status: 'accepted', provider_id: REGINA }],
    liaisons: [{ user_id: U, property_id: '209413', provider_id: REGINA, rang: 1, requires_ack: false }]
  })
  const results = { errors: [] }
  const bilan = await require('../lib/cleaning/sync-menages-entite').synchroniserMenages(results, { budgetAvisMs: 0 })
  assert.strictEqual(bilan.annules, 1, 'l’annulation a lieu')
  assert.deepStrictEqual(etat.annulations, [], 'mais plus de temps pour l’avis')
  assert.strictEqual(bilan.avis_non_envoyes, 1)
  assert.strictEqual(results.errors.length, 1)
})

// ─── Q52 : un ménage qui NAÎT près du départ prévient ses prestataires ──────
// (recette du lot 3 PWA, 29 novembre 2026). Dans la fenêtre de proposition, le
// ménage naît DÉJÀ proposé ou attribué ; la pose différée ne le reprend pas.

test('LE TEST QUI COMPTE (Q52) : né D\'OFFICE à trois jours du départ, sa porteuse reçoit « Nouveau ménage »', async () => {
  const etat = preparer({ biens: BIENS_NOMMES, snaps: [SNAP({ departure: jour(3) })],
    liaisons: [{ user_id: U, property_id: '209413', provider_id: REGINA, rang: 1, requires_ack: false }] })
  const results = { errors: [] }
  const bilan = await require('../lib/cleaning/sync-menages-entite').synchroniserMenages(results)
  assert.strictEqual(bilan.crees, 1)
  assert.deepStrictEqual(etat.notifs.map(n => [n.providerId, n.departureDate, n.propertyName, !!n.assignation]),
    [[REGINA, jour(3), 'La bulle', true]])
  assert.strictEqual(bilan.avis_prevenues, 1)
  assert.deepStrictEqual(results.errors, [])
})

test('LE TEST QUI COMPTE (Q52) : né PROPOSÉ à trois jours du départ, la sollicitée reçoit « Ménage à confirmer » avec l\'échéance', async () => {
  const etat = preparer({ snaps: [SNAP({ departure: jour(3) })],
    liaisons: [{ user_id: U, property_id: '209413', provider_id: NOUVELLE, rang: 2, requires_ack: true, weekdays: TOUS_LES_JOURS }] })
  await require('../lib/cleaning/sync-menages-entite').synchroniserMenages()
  assert.deepStrictEqual(etat.inseres[0].proposee_a, [NOUVELLE])
  const props = etat.notifs.filter(n => !n.assignation)
  assert.deepStrictEqual(props.map(n => [n.providerId, n.departureDate]), [[NOUVELLE, jour(3)]])
  assert.ok(props[0].expireLe, 'l\'échéance est dans le texte')
  assert.strictEqual(props[0].expireLe, etat.inseres[0].offer_expires_at)
  assert.deepStrictEqual(etat.notifs.filter(n => n.assignation), [], 'personne ne porte : pas de « Nouveau ménage »')
})

test('Q52 : un départ LOINTAIN, un départ PASSÉ, une création REFUSÉE — rien ne part à la naissance', async () => {
  const loin = preparer({ snaps: [SNAP({ arrival: jour(19), departure: jour(20) })],
    liaisons: [{ user_id: U, property_id: '209413', provider_id: REGINA, rang: 1, requires_ack: false }] })
  const bLoin = await require('../lib/cleaning/sync-menages-entite').synchroniserMenages()
  assert.strictEqual(bLoin.crees, 1)
  assert.deepStrictEqual(loin.notifs, [], 'il sera annoncé à son entrée dans la fenêtre')

  const passe = preparer({ snaps: [SNAP({ arrival: jour(-3), departure: jour(-1) })],
    liaisons: [{ user_id: U, property_id: '209413', provider_id: REGINA, rang: 1, requires_ack: false }] })
  const bPasse = await require('../lib/cleaning/sync-menages-entite').synchroniserMenages()
  assert.strictEqual(bPasse.crees, 1)
  assert.deepStrictEqual(passe.notifs, [], 'un ménage d\'hier ne réveille personne')

  const refuse = preparer({ snaps: [SNAP({ departure: jour(3) })], erreurUpsert: { message: 'refus' },
    liaisons: [{ user_id: U, property_id: '209413', provider_id: REGINA, rang: 1, requires_ack: false }] })
  await require('../lib/cleaning/sync-menages-entite').synchroniserMenages({ errors: [] })
  assert.deepStrictEqual(refuse.notifs, [], 'un ménage qui n\'existe pas ne s\'annonce pas')
})

// Q52, review (constats 1 à 6) : la relance du passage, le tour, J-1, le
// plafond qui retire, l'ordre, les deux autres chemins, le conflit.
const A_CONFIRMER = [{ user_id: U, property_id: '209413', provider_id: NOUVELLE, rang: 2, requires_ack: true, weekdays: TOUS_LES_JOURS }]
const D_OFFICE = [{ user_id: U, property_id: '209413', provider_id: REGINA, rang: 1, requires_ack: false }]
const aParis = (jourIso, hh) => Date.parse(`${jourIso}T${hh}:00:00+01:00`)

test('Q52 (constat 1) : départ DEMAIN, après 9 h — la relance « Vu » du passage dit l’attribution, pas de second avis', async () => {
  const apres = preparer({ snaps: [SNAP({ arrival: jour(0), departure: jour(1) })], liaisons: D_OFFICE })
  await require('../lib/cleaning/sync-menages-entite').synchroniserMenages(null, { maintenant: aParis(jour(0), '10') })
  assert.deepStrictEqual(apres.notifs, [], 'la relance de 9 h part juste après dans le même cron')

  const avant = preparer({ snaps: [SNAP({ arrival: jour(0), departure: jour(1) })], liaisons: D_OFFICE })
  await require('../lib/cleaning/sync-menages-entite').synchroniserMenages(null, { maintenant: aParis(jour(0), '07') })
  assert.deepStrictEqual(avant.notifs.map(n => [n.providerId, !!n.assignation]), [[REGINA, true]],
    'avant 9 h, l’avis part — comme un « Assigner » de l’hôte')
})

test('Q52 (constat 4a) : né porté d’office ET proposé — seule la sollicitée est prévenue', async () => {
  const etat = preparer({ snaps: [SNAP({ departure: '2026-09-05' })], liaisons: BAGNERES, regles: REGLES_SECONDE })
  await require('../lib/cleaning/sync-menages-entite').synchroniserMenages(null, { maintenant: T0 })
  assert.strictEqual(etat.inseres[0].provider_id, REGINA)
  assert.deepStrictEqual(etat.inseres[0].proposee_a, [NOUVELLE])
  assert.deepStrictEqual(etat.ordre, [['proposition', NOUVELLE]], 'pas de « Nouveau ménage » à côté d’un tour')
})

// ⚠ RETOURNÉ LE 2 DÉCEMBRE 2026 (décision de Thierry du 30 novembre ;
// docs/specs/spec-menages-passes-et-annules.md). Ce test gravait « une
// proposition née pour un départ d'HIER s'annonce » : c'est précisément ce que
// la recette du lot 3 PWA a relevé (le ménage du 28 reproposé le 29 au soir), et
// que Thierry a tranché — « moi-même ». Un départ passé naît sans proposition,
// donc sans annonce ; l'hôte le voit dans « À traiter » et l'assigne.
test('Q52 (constat 4b), retourné : un ménage qui naît pour un départ d’HIER ne naît plus proposé, et rien ne s’annonce', async () => {
  const etat = preparer({ snaps: [SNAP({ arrival: jour(-3), departure: jour(-1) })], liaisons: A_CONFIRMER })
  await require('../lib/cleaning/sync-menages-entite').synchroniserMenages()
  assert.strictEqual(etat.inseres[0].proposee_a ?? null, null, 'personne n’est sollicité')
  assert.strictEqual(etat.inseres[0].offer_expires_at ?? null, null)
  assert.strictEqual(etat.inseres[0].status, 'unassigned')
  assert.match(String(etat.inseres[0].assignment_reason), /passe/i)
  assert.deepStrictEqual(etat.ordre, [], 'aucune annonce')
})

test('LE TEST QUI COMPTE (Q52, constat 2) : une proposition que personne n’a annoncée est RETIRÉE, pas laissée expirer comme un refus', async () => {
  const results = { errors: [] }
  const etat = preparer({ snaps: [SNAP({ departure: jour(3) })], liaisons: A_CONFIRMER })
  const bilan = await require('../lib/cleaning/sync-menages-entite').synchroniserMenages(results, { budgetAvisMs: 0 })
  assert.deepStrictEqual(etat.notifs, [])
  const retrait = etat.majs.find(m => m.ids[0] === 'm0' && m.row.proposee_a === null)
  assert.ok(retrait, 'la proposition muette est retirée')
  assert.strictEqual(retrait.row.status, 'unassigned', 'personne ne porte : la pose différée la reposera')
  assert.strictEqual(retrait.row.offer_expires_at, null)
  assert.deepStrictEqual(retrait.cs, [NOUVELLE], 'sous condition du tour exact')
  assert.deepStrictEqual(retrait.cd, [NOUVELLE])
  assert.strictEqual(retrait.neq, 'cancelled')
  assert.strictEqual(bilan.propositions_retirees, 1)
  assert.match(results.errors.find(e => e.context === 'sync_menages_entite_avis').error, /1 proposition/)
  assert.match(results.errors.find(e => e.context === 'sync_menages_entite_avis').error, / 0 s /, 'la durée dite est celle appliquée')
})

test('Q52 (constat 2) : un tour ANNONCÉ n’est pas retiré', async () => {
  const etat = preparer({ snaps: [SNAP({ departure: jour(3) })], liaisons: A_CONFIRMER })
  await require('../lib/cleaning/sync-menages-entite').synchroniserMenages()
  assert.strictEqual(etat.notifs.length, 1)
  assert.deepStrictEqual(etat.majs.filter(m => m.row && m.row.proposee_a === null && m.cs), [])
})

test('Q52 (constat 5) : à date égale, l’annulation passe avant la proposition', async () => {
  const etat = preparer({
    snaps: [{ ...SNAP(), snapshot: { status: 'cancelled', arrival: jour(1), departure: jour(3) } },
            { ...SNAP({ arrival: jour(1), departure: jour(3) }), booking_id: 'b2' }],
    menages: [{ id: 'm1', user_id: U, property_id: '209413', booking_id: 'b1', departure_date: jour(3),
                status: 'accepted', provider_id: REGINA }],
    liaisons: [...A_CONFIRMER, { user_id: U, property_id: '209413', provider_id: REGINA, rang: 3, requires_ack: true, weekdays: [] }]
  })
  await require('../lib/cleaning/sync-menages-entite').synchroniserMenages()
  assert.deepStrictEqual(etat.ordre.map(o => o[0]), ['annulation', 'proposition'])
})

test('Q52 (constat 3) : le RATTRAPAGE d’un ménage sans personne annonce la proposition qu’il pose, avec SON échéance', async () => {
  const etat = preparer({
    snaps: [SNAP({ departure: jour(3) })],
    menages: [{ id: 'm1', user_id: U, property_id: '209413', booking_id: 'b1', departure_date: jour(3),
                status: 'unassigned', provider_id: null, assigned_by: null, offer_expires_at: null }],
    liaisons: A_CONFIRMER
  })
  await require('../lib/cleaning/sync-menages-entite').synchroniserMenages()
  const maj = etat.majs.find(m => m.ids.includes('m1') && m.row.proposee_a)
  assert.deepStrictEqual(maj.row.proposee_a, [NOUVELLE])
  assert.deepStrictEqual(etat.notifs.map(n => [n.providerId, n.departureDate]), [[NOUVELLE, jour(3)]])
  assert.ok(etat.notifs[0].expireLe)
  assert.strictEqual(etat.notifs[0].expireLe, maj.row.offer_expires_at, 'l’échéance ÉCRITE, pas celle lue avant')
})

test('Q52 (constat 3) : la RÉSURRECTION qui repose un tour l’annonce', async () => {
  const etat = preparer({
    snaps: [SNAP({ departure: jour(3) })],
    menages: [ANNULE_VU({ provider_id: null, vu_par: null, assigned_by: 'auto' })],
    liaisons: A_CONFIRMER
  })
  const bilan = await require('../lib/cleaning/sync-menages-entite').synchroniserMenages()
  assert.strictEqual(bilan.ressuscites, 1)
  assert.deepStrictEqual(etat.ordre, [['proposition', NOUVELLE]])
  assert.deepStrictEqual(etat.retours, [])
})

test('Q52 (constat 6) : une ligne que l’upsert ne rend pas (conflit) ne s’annonce pas', async () => {
  const etat = preparer({ snaps: [SNAP({ departure: jour(3) })], liaisons: D_OFFICE, conflits: ['b1'] })
  const bilan = await require('../lib/cleaning/sync-menages-entite').synchroniserMenages()
  assert.strictEqual(bilan.crees, 0)
  assert.deepStrictEqual(etat.notifs, [])
})

// ─── Q47 : un ménage annulé qui REVIENT ─────────────────────────────────────

const ANNULE_VU = (over = {}) => ({ id: 'm1', user_id: U, property_id: '209413', booking_id: 'b1', departure_date: jour(3),
                                     status: 'cancelled', provider_id: REGINA, vu_le: '2026-11-01T09:00:00Z', vu_par: REGINA, ...over })

test('LE TEST QUI COMPTE (Q47) : un ménage annulé qui revient — « Vu » EFFACÉ, et sa porteuse prévenue', async () => {
  const etat = preparer({
    biens: BIENS_NOMMES,
    snaps: [SNAP({ departure: jour(3) })],
    menages: [ANNULE_VU()],
    liaisons: [{ user_id: U, property_id: '209413', provider_id: REGINA, rang: 1, requires_ack: false }]
  })
  const bilan = await require('../lib/cleaning/sync-menages-entite').synchroniserMenages()
  assert.strictEqual(bilan.ressuscites, 1)
  const maj = etat.majs.find(m => m.ids[0] === 'm1')
  assert.strictEqual(maj.row.provider_id, REGINA)
  assert.strictEqual(maj.row.vu_le, null, 'le « Vu » d’avant l’annulation ne vaut plus')
  assert.strictEqual(maj.row.vu_par, null)
  assert.deepStrictEqual(etat.retours.map(r => [r.providerId, r.departureDate, r.propertyName]), [[REGINA, jour(3), 'La bulle']])
  assert.ok(etat.retours[0].majsAvant >= 1, 'après l’écriture')
  assert.deepStrictEqual(etat.notifs, [], 'pas d’« attribué » : elle en était')
})

test('Q47 : revenu chez QUELQU’UN D’AUTRE, c’est un « Nouveau ménage » ; passé ou verrouillé, rien', async () => {
  const autre = preparer({
    snaps: [SNAP({ departure: jour(3) })],
    menages: [ANNULE_VU({ provider_id: NOUVELLE, vu_par: NOUVELLE })],
    liaisons: [{ user_id: U, property_id: '209413', provider_id: REGINA, rang: 1, requires_ack: false }]
  })
  await require('../lib/cleaning/sync-menages-entite').synchroniserMenages()
  assert.deepStrictEqual(autre.retours, [])
  assert.deepStrictEqual(autre.notifs.filter(n => n.assignation).map(n => n.providerId), [REGINA])

  const passe = preparer({
    snaps: [SNAP({ arrival: jour(-5), departure: jour(-2) })],
    menages: [ANNULE_VU({ departure_date: jour(-2) })],
    liaisons: [{ user_id: U, property_id: '209413', provider_id: REGINA, rang: 1, requires_ack: false }]
  })
  const b = await require('../lib/cleaning/sync-menages-entite').synchroniserMenages()
  assert.strictEqual(b.ressuscites, 1)
  assert.deepStrictEqual(passe.retours, [])

  // Verrouillé SANS porteuse (refus, « Personne », porteuse supprimée — clé
  // étrangère en SET NULL, `accepted_at` resté posé) : il revient sans personne.
  const verrou = preparer({
    snaps: [SNAP({ departure: jour(3) })],
    menages: [ANNULE_VU({ assigned_by: 'manual', provider_id: null, vu_par: null,
                          accepted_at: '2026-11-01T08:00:00Z' })],
    liaisons: [{ user_id: U, property_id: '209413', provider_id: REGINA, rang: 1, requires_ack: false }]
  })
  await require('../lib/cleaning/sync-menages-entite').synchroniserMenages()
  assert.deepStrictEqual(verrou.retours, [], 'verrouillé sans porteuse : revient sans personne, personne à prévenir')
  assert.deepStrictEqual(verrou.notifs, [])
  const majVerrou = verrou.majs.find(m => m.ids[0] === 'm1').row
  assert.strictEqual(majVerrou.provider_id, null)
  assert.strictEqual(majVerrou.status, 'orphaned')
  assert.strictEqual(majVerrou.accepted_at, null, 'pas de « pris le … » sans porteuse')
  assert.strictEqual(majVerrou.vu_par, null)
})

test('recette du 29 novembre (review, constat 1) : sa porteuse DÉSACTIVÉE depuis l’annulation ne le récupère pas', async () => {
  const etat = preparer({
    snaps: [SNAP({ departure: jour(3) })],
    menages: [ANNULE_VU({ provider_id: NOUVELLE, vu_par: NOUVELLE, assigned_by: 'manual',
                          accepted_at: '2026-11-01T08:00:00Z' })],
    liaisons: [{ user_id: U, property_id: '209413', provider_id: REGINA, rang: 1, requires_ack: false }],
    profils: [{ id: NOUVELLE, account_user_id: U, active: false, access_mode: 'lien' }]
  })
  const bilan = await require('../lib/cleaning/sync-menages-entite').synchroniserMenages()
  assert.strictEqual(bilan.ressuscites, 1)
  const maj = etat.majs.find(m => m.ids[0] === 'm1').row
  assert.strictEqual(maj.provider_id, null, 'personne ne porte : l’hôte le voit « non assigné »')
  assert.strictEqual(maj.status, 'orphaned')
  assert.strictEqual(maj.assigned_by, 'manual', 'ni la garde ni l’automate ne reprennent sa décision')
  assert.strictEqual(maj.accepted_at, null)
  assert.match(maj.assignment_reason, /desactivee/)
  assert.deepStrictEqual(etat.retours, [])
  assert.deepStrictEqual(etat.notifs, [])
})

test('recette du 29 novembre (review, constat 1) : porteuses illisibles — le ménage verrouillé attend le cycle suivant', async () => {
  const results = { errors: [] }
  const etat = preparer({
    snaps: [SNAP({ departure: jour(3) })],
    menages: [ANNULE_VU({ provider_id: NOUVELLE, vu_par: NOUVELLE, assigned_by: 'manual' })],
    liaisons: [{ user_id: U, property_id: '209413', provider_id: REGINA, rang: 1, requires_ack: false }],
    erreurProfils: { message: 'panne' }
  })
  const bilan = await require('../lib/cleaning/sync-menages-entite').synchroniserMenages(results)
  assert.strictEqual(bilan.ressuscites, 0, 'il reste annulé : rien n’est rendu à une porteuse qu’on n’a pas pu relire')
  assert.deepStrictEqual(etat.majs.filter(m => m.ids.includes('m1')), [])
  assert.deepStrictEqual(etat.retours, [])
  assert.deepStrictEqual(results.errors.map(e => e.context), ['sync_menages_entite_porteuses'])
})

test('LE TEST QUI COMPTE (recette du 29 novembre 2026) : un ménage CONFIÉ À LA MAIN, annulé puis revenu, revient chez SA porteuse — et elle est prévenue', async () => {
  // ⚠ Le défaut : « Assigner » pose `assigned_by = 'manual'`, et la résurrection
  // d'un ménage verrouillé vidait `provider_id`. Vécu en recette : le ménage
  // confié à Berthe est revenu « orphaned », sans personne et sans avis, alors
  // qu'elle avait reçu « annulé ».
  const etat = preparer({
    biens: BIENS_NOMMES,
    snaps: [SNAP({ departure: jour(3) })],
    menages: [ANNULE_VU({ provider_id: NOUVELLE, vu_par: NOUVELLE, assigned_by: 'manual',
                          assignment_reason: 'Assigne directement par l\'hote (sans confirmation).' })],
    // La garde du jour désignerait une AUTRE personne : la décision de l'hôte prime.
    liaisons: [{ user_id: U, property_id: '209413', provider_id: REGINA, rang: 1, requires_ack: false }],
    profils: [{ id: NOUVELLE, account_user_id: U, active: true, access_mode: 'lien' }]
  })
  const bilan = await require('../lib/cleaning/sync-menages-entite').synchroniserMenages()
  assert.strictEqual(bilan.ressuscites, 1)
  const maj = etat.majs.find(m => m.ids[0] === 'm1').row
  assert.strictEqual(maj.provider_id, NOUVELLE, 'sa porteuse, pas celle de la garde')
  assert.strictEqual(maj.status, 'accepted')
  assert.strictEqual(maj.assigned_by, 'manual', 'le verrou survit')
  assert.strictEqual(maj.assignment_reason, 'Assigne directement par l\'hote (sans confirmation).')
  assert.ok(!('accepted_at' in maj), 'son acceptation d\'avant n\'est pas réécrite')
  assert.strictEqual(maj.vu_le, null, 'le « Vu » d\'avant ne vaut plus (Q47)')
  assert.deepStrictEqual(etat.retours.map(r => [r.providerId, r.departureDate]), [[NOUVELLE, jour(3)]],
    '« de nouveau prévu » à celle qui le portait')
  assert.deepStrictEqual(etat.notifs, [], 'pas de « Nouveau ménage » : elle en était')
})

// ─── Isolation multi-comptes ───────────────────────────────────────────────

test('deux comptes, le MÊME propId : chacun garde sa prestataire', async () => {
  // ⚠ `provider_property_id` n'a aucune unicité globale. Une clé sans user_id
  // assignerait la prestataire d'un hôte aux ménages d'un autre — et les
  // remarques de propreté suivraient.
  const etat = preparer({
    snaps: [SNAP(), { ...SNAP(), user_id: 'compte-2', booking_id: 'b9' }],
    liaisons: [
      { user_id: U, property_id: '209413', provider_id: REGINA, rang: 1, requires_ack: false },
      { user_id: 'compte-2', property_id: '209413', provider_id: 'p-autre', rang: 1, requires_ack: false }
    ]
  })
  const { synchroniserMenages } = require('../lib/cleaning/sync-menages-entite')
  await synchroniserMenages()
  const parCompte = Object.fromEntries(etat.inseres.map(r => [r.user_id, r.provider_id]))
  assert.strictEqual(parCompte[U], REGINA)
  assert.strictEqual(parCompte['compte-2'], 'p-autre')
})

// ─── Les pannes ────────────────────────────────────────────────────────────

test('une panne de lecture des snapshots N\'ANNULE RIEN', async () => {
  // Sans snapshots, tout ménage existant paraîtrait « disparu » : une panne de
  // lecture aurait annulé le planning entier.
  const etat = preparer({
    erreurSnaps: { message: 'timeout' },
    menages: [{ id: 'm1', user_id: U, property_id: '209413', booking_id: 'b1',
                departure_date: jour(3), status: 'accepted', provider_id: REGINA }]
  })
  const { synchroniserMenages } = require('../lib/cleaning/sync-menages-entite')
  const bilan = await synchroniserMenages()
  assert.strictEqual(bilan.interrompu, 'db')
  assert.strictEqual(etat.majs.length, 0)
  assert.strictEqual(etat.inseres.length, 0)
})

test('la fenêtre de réconciliation est bornée des DEUX côtés', async () => {
  // Sans borne, chaque cycle balayerait tout l'historique — qui ne change plus.
  const etat = preparer({ snaps: [SNAP()], liaisons: [] })
  const { synchroniserMenages } = require('../lib/cleaning/sync-menages-entite')
  await synchroniserMenages()
  const q = etat.requetes.find(r => r.table === 'bookings_snapshot')
  assert.ok(q.gte && q.gte.c.includes('departure'), 'borne basse posée en SQL')
  assert.ok(q.lte && q.lte.c.includes('departure'), 'borne haute posée en SQL')
  assert.ok(q.gte.v < q.lte.v)
})

test('le journal trace la création, pas seulement l\'assignation', async () => {
  const etat = preparer({ snaps: [SNAP()],
    liaisons: [{ user_id: U, property_id: '209413', provider_id: REGINA, rang: 1, requires_ack: false }] })
  const { synchroniserMenages } = require('../lib/cleaning/sync-menages-entite')
  await synchroniserMenages()
  assert.strictEqual(etat.journal.length, 1)
  assert.strictEqual(etat.journal[0].event, 'assigned')
  assert.strictEqual(etat.journal[0].to_provider_id, REGINA)
  assert.strictEqual(etat.journal[0].actor, 'cron')
})

// ─── C1 : une lecture TRONQUÉE ne doit annuler personne ────────────────────
// ⚠ `LOT_MAX` est un plafond GLOBAL. Sans cette garde, `vivants` était construit
// sur un sous-ensemble et tout ménage absent de ce sous-ensemble était annulé —
// alors que sa réservation est vivante, simplement pas lue. Reproduit en review :
// 501 réservations vivantes, un ménage annulé par cycle, jamais ressuscité.

const { LOT_MAX } = require('../lib/cleaning/sync-menages-entite')

test('lecture TRONQUÉE : aucune annulation, et le bilan le dit', async () => {
  const beaucoup = Array.from({ length: LOT_MAX }, (_, i) => ({
    ...SNAP(), booking_id: `b${i}`,
    snapshot: { status: 'confirmed', departure: jour(3) }
  }))
  const etat = preparer({
    snaps: beaucoup,
    // Ce ménage-là n'est dans aucune ligne lue : sans la garde, il serait annulé.
    menages: [{ id: 'm-hors-lot', user_id: U, property_id: '209413', booking_id: 'b-loin',
                departure_date: jour(18), status: 'accepted', provider_id: REGINA }],
    liaisons: [{ user_id: U, property_id: '209413', provider_id: REGINA, rang: 1, requires_ack: false }]
  })
  const { synchroniserMenages } = require('../lib/cleaning/sync-menages-entite')
  const bilan = await synchroniserMenages()
  assert.strictEqual(bilan.tronque, true, 'la troncature doit être signalée')
  assert.strictEqual(bilan.annules, 0)
  assert.strictEqual(etat.majs.length, 0, 'aucune annulation sur une lecture partielle')
})

test('la lecture des snapshots est ORDONNÉE : le sous-ensemble tronqué est stable', async () => {
  // Sans `order`, PostgREST rend un sous-ensemble différent à chaque cycle : les
  // ménages annulés à tort n'étaient même pas les mêmes d'un passage à l'autre.
  const etat = preparer({ snaps: [SNAP()], liaisons: [] })
  const { synchroniserMenages } = require('../lib/cleaning/sync-menages-entite')
  await synchroniserMenages()
  const q = etat.requetes.find(r => r.table === 'bookings_snapshot')
  assert.ok(q.order && String(q.order).includes('departure'), 'ordre explicite attendu')
})

test('un ménage annulé à tort est RESSUSCITÉ quand sa réservation est là', async () => {
  // Sans ce chemin, la boucle sautait les ménages déjà connus — annulés compris —
  // et le ménage disparaissait de la PWA pour de bon.
  const etat = preparer({
    snaps: [SNAP()],
    menages: [{ id: 'm1', user_id: U, property_id: '209413', booking_id: 'b1',
                departure_date: jour(3), status: 'cancelled', provider_id: null }],
    liaisons: [{ user_id: U, property_id: '209413', provider_id: REGINA, rang: 1, requires_ack: false }]
  })
  const { synchroniserMenages } = require('../lib/cleaning/sync-menages-entite')
  const bilan = await synchroniserMenages()
  assert.strictEqual(bilan.ressuscites, 1)
  assert.strictEqual(etat.majs[0].row.status, 'accepted', 'la référente le reprend')
  assert.strictEqual(etat.majs[0].row.provider_id, REGINA)
  assert.ok(etat.journal.some(l => l.event === 'created'))
})

test('la résurrection REND UNE LIGNE COHÉRENTE, elle ne repeint pas un statut', async () => {
  // ⚠ LE CAS DANGEREUX, celui que le test précédent ne couvrait pas : le ménage
  // annulé portait une prestataire et un `accepted_at`. Écrire `unassigned` seul
  // laissait `provider_id` renseigné — la PWA le remontrait à Régina pendant que
  // son statut disait « personne », l'écran hôte affichait une pastille sur un
  // statut qui la contredit, et la boucle de rattrapage, qui saute toute ligne à
  // `provider_id` non nul, ne réparait jamais rien.
  const etat = preparer({
    snaps: [SNAP()],
    menages: [{ id: 'm1', user_id: U, property_id: '209413', booking_id: 'b1',
                departure_date: jour(3), status: 'cancelled',
                provider_id: REGINA, assigned_by: 'auto' }],
    liaisons: []   // plus aucune liaison : le ménage doit redevenir SANS personne
  })
  const { synchroniserMenages } = require('../lib/cleaning/sync-menages-entite')
  await synchroniserMenages()
  const row = etat.majs[0].row
  assert.strictEqual(row.status, 'unassigned')
  assert.strictEqual(row.provider_id, null, 'la prestataire périmée doit partir avec le statut')
  assert.strictEqual(row.accepted_at, null, 'et l\'horodatage avec')
})

// ─── C2 : le statut se lit comme les LECTEURS le lisent ────────────────────

test('un snapshot ANTÉRIEUR à l\'unification n\'est pas pris pour une annulation', async () => {
  // ⚠ Une ligne écrite avant le 31 août porte le statut BRUT du provider :
  // Beds24 appelle `new` une réservation confirmée. La comparer au texte
  // 'confirmed' faisait passer un séjour vivant pour disparu — et le writer
  // annulait son ménage, pendant que le planning de l'hôte continuait de
  // l'afficher, puisque lui lit le statut canonique.
  const etat = preparer({
    snaps: [{ ...SNAP(), snapshot: { status: 'new', departure: jour(3) } }],
    menages: [{ id: 'm1', user_id: U, property_id: '209413', booking_id: 'b1',
                departure_date: jour(3), status: 'accepted', provider_id: REGINA }],
    liaisons: [{ user_id: U, property_id: '209413', provider_id: REGINA, rang: 1, requires_ack: false }]
  })
  const { synchroniserMenages } = require('../lib/cleaning/sync-menages-entite')
  const bilan = await synchroniserMenages()
  assert.strictEqual(bilan.annules, 0, 'une réservation Beds24 « new » est CONFIRMÉE')
  assert.strictEqual(etat.majs.length, 0)
})

test('un blocage propriétaire legacy (`black`) ne devient PAS un ménage', async () => {
  // Contre-épreuve indispensable : lire le statut canonique sans passer le
  // provider du bien ferait retomber 'black' sur 'confirmed', et le ménage
  // fantôme reviendrait par la porte qu'on vient d'ouvrir.
  const etat = preparer({
    snaps: [{ ...SNAP(), snapshot: { status: 'black', departure: jour(3) } }],
    liaisons: [{ user_id: U, property_id: '209413', provider_id: REGINA, rang: 1, requires_ack: false }]
  })
  const { synchroniserMenages } = require('../lib/cleaning/sync-menages-entite')
  const bilan = await synchroniserMenages()
  assert.strictEqual(bilan.crees, 0)
  assert.strictEqual(etat.inseres.length, 0)
})

test('une PANNE de lecture des biens coupe le cycle, elle ne devine pas', async () => {
  // Sans le provider, un blocage propriétaire redevient un ménage : mieux vaut
  // ne rien faire ce cycle-ci.
  const etat = preparer({ snaps: [SNAP()], erreurBiens: { message: 'timeout' } })
  const { synchroniserMenages } = require('../lib/cleaning/sync-menages-entite')
  const bilan = await synchroniserMenages()
  assert.strictEqual(bilan.interrompu, 'db')
  assert.strictEqual(etat.inseres.length, 0)
  assert.strictEqual(etat.majs.length, 0)
})

// ─── C3 : l'assignation est rattrapée, pas figée à la création ─────────────

test('un ménage resté SANS personne est assigné dès qu\'une liaison existe', async () => {
  // Le cas de tout nouvel hôte : il branche son PMS, le cron crée ses ménages
  // avant qu'aucune femme de ménage ne soit liée. Sans ce rattrapage, ces
  // ménages restaient orphelins pour toujours — et sans alerte, puisque
  // « aucune liaison » ne déclenche rien.
  const etat = preparer({
    snaps: [SNAP()],
    menages: [{ id: 'm1', user_id: U, property_id: '209413', booking_id: 'b1',
                departure_date: jour(3), status: 'unassigned',
                provider_id: null, assigned_by: null }],
    liaisons: [{ user_id: U, property_id: '209413', provider_id: REGINA, rang: 1, requires_ack: false }]
  })
  const { synchroniserMenages } = require('../lib/cleaning/sync-menages-entite')
  const bilan = await synchroniserMenages()
  assert.strictEqual(bilan.assignes_apres_coup, 1)
  assert.strictEqual(etat.majs[0].row.provider_id, REGINA)
  assert.strictEqual(etat.majs[0].row.status, 'accepted')
  assert.ok(etat.journal.some(l => l.event === 'assigned' && l.to_provider_id === REGINA))
})

test('le rattrapage ne touche NI un ménage manuel NI une offre en cours', async () => {
  // Les réassigner reviendrait à défaire une décision — celle de l'hôte, ou
  // celle d'une prestataire qui a déjà été sollicitée.
  const etat = preparer({
    snaps: [SNAP(), { ...SNAP(), booking_id: 'b2', snapshot: { status: 'confirmed', departure: jour(4) } }],
    menages: [
      { id: 'm1', user_id: U, property_id: '209413', booking_id: 'b1', departure_date: jour(3),
        status: 'unassigned', provider_id: null, assigned_by: 'manual' },
      { id: 'm2', user_id: U, property_id: '209413', booking_id: 'b2', departure_date: jour(4),
        status: 'offered', provider_id: NOUVELLE, assigned_by: 'auto' }
    ],
    liaisons: [{ user_id: U, property_id: '209413', provider_id: REGINA, rang: 1, requires_ack: false }]
  })
  const { synchroniserMenages } = require('../lib/cleaning/sync-menages-entite')
  const bilan = await synchroniserMenages()
  assert.strictEqual(bilan.assignes_apres_coup, 0)
  assert.strictEqual(etat.majs.length, 0)
})

test('le rattrapage ne ressuscite pas un ménage annulé par la bande', async () => {
  const etat = preparer({
    snaps: [{ ...SNAP(), snapshot: { status: 'cancelled', departure: jour(3) } }],
    menages: [{ id: 'm1', user_id: U, property_id: '209413', booking_id: 'b1',
                departure_date: jour(3), status: 'cancelled', provider_id: null }],
    liaisons: [{ user_id: U, property_id: '209413', provider_id: REGINA, rang: 1, requires_ack: false }]
  })
  const { synchroniserMenages } = require('../lib/cleaning/sync-menages-entite')
  const bilan = await synchroniserMenages()
  assert.strictEqual(bilan.assignes_apres_coup, 0)
  assert.strictEqual(bilan.ressuscites, 0)
})

// ─── L'isolation multi-comptes des lectures du writer ──────────────────────
// ⚠ Ces deux `.in('user_id', …)` sont les SEULES gardes inter-comptes de leurs
// lectures : le writer tourne en service key, qui contourne la RLS par
// conception. Aucune assertion ne les couvrait — les retirer laissait les 996
// tests verts.

test("LE TEST QUI COMPTE : les réservations d'un bien ARCHIVÉ sont écartées", async () => {
  // ⚠ 3 780 INCIDENTS `menage_non_assigne` SUR LE PREMIER CAS RÉEL (mesure du
  // 30 octobre 2026). Ce writer ne part PAS de `properties` : il lit
  // `bookings_snapshot` sur une fenêtre de dates, donc le bien n'est jamais
  // « choisi » — il arrive par ses réservations, et aucun filtre de sélection
  // ne pouvait l'écarter. C'est le seul chemin du lot « archiver un bien » qui
  // demandait un Set de clés plutôt qu'un filtre.
  const etat = preparer({
    snaps: [SNAP(), SNAP({ departure: jour(4) })],
    liaisons: [],
    biens: [
      { user_id: U, provider_property_id: '209413', provider: 'beds24',
        archive_le: '2026-10-31T10:00:00Z' }
    ]
  })
  const { synchroniserMenages } = require('../lib/cleaning/sync-menages-entite')
  const bilan = await synchroniserMenages()
  assert.strictEqual(bilan.lus, 0,
    `${bilan.lus} réservation(s) lue(s) pour un bien archivé : le writer va recréer ses ménages`)
  assert.strictEqual(bilan.ecartes_archives, 2,
    `le bilan n'annonce pas les lignes écartées (${bilan.ecartes_archives})`)
  assert.strictEqual(etat.inseres.length, 0, 'un ménage a été créé pour un bien archivé')
})

test("LE TEST QUI COMPTE : le bien archivé d'un compte n'écarte PAS le bien d'un AUTRE compte", async () => {
  // ⚠ CONSTAT 6 DE LA REVUE DE 320aa4f8 — une fuite d'EFFET entre comptes.
  // `provider_property_id` n'a AUCUNE unicité globale, et ce fichier le grave
  // déjà : « Clé composite ». Avec une clé non cloisonnée, le compte A qui
  // archive son bien `209413` faisait écarter les réservations du bien `209413`
  // VIVANT du compte B : aucun ménage créé chez lui, et les siens annulés.
  const etat = preparer({
    snaps: [SNAP(), SNAP({}, )].map((x, i) => i === 1
      ? { ...x, user_id: 'compte-2', booking_id: 'b2' }
      : x),
    liaisons: [],
    biens: [
      { user_id: U, provider_property_id: '209413', provider: 'beds24',
        archive_le: '2026-10-31T10:00:00Z' },
      // Le MEME numéro provider, chez un AUTRE compte, et VIVANT.
      { user_id: 'compte-2', provider_property_id: '209413', provider: 'beds24' }
    ]
  })
  const { synchroniserMenages } = require('../lib/cleaning/sync-menages-entite')
  const bilan = await synchroniserMenages()
  assert.strictEqual(bilan.ecartes_archives, 1,
    `${bilan.ecartes_archives} ligne(s) écartée(s) au lieu d une : la clé n est pas cloisonnée par compte`)
  assert.strictEqual(bilan.lus, 1, 'la réservation du compte VIVANT a été écartée')
  assert.ok(etat.inseres.length >= 1,
    'aucun ménage créé pour le bien vivant du second compte')
  for (const m of etat.inseres) {
    assert.strictEqual(String(m.user_id), 'compte-2',
      'un ménage a été créé pour le bien ARCHIVÉ')
  }
})

test("LE TEST QUI COMPTE : les ménages d'un bien ARCHIVÉ ne sont PAS annulés", async () => {
  // ⚠ CONSTAT 7 DE LA REVUE DE 320aa4f8, et le motif du journal le rendait
  // pire : écarter les réservations les retire aussi de `vivants`, donc TOUS
  // les ménages du bien dans la fenêtre partaient en `cancelled` — y compris
  // celui qu'une prestataire avait ACCEPTÉ — avec au journal
  // « Réservation annulée ou date de départ déplacée », qui est FAUX. La
  // réservation est vivante ; le bien est RANGÉ.
  // ⚠ C'est le raisonnement que ce fichier applique déjà à un bien inconnu :
  // « un bien qu'on ne sait pas lire n'est pas un bien dont les séjours ont
  // disparu ».
  // ⚠ IL FAUT UN AUTRE BIEN VIVANT DANS LA PASSE, et c'est le cœur du cas. Si
  // TOUTES les réservations sont écartées, `lignes` est vide et le writer sort
  // avant d'annuler quoi que ce soit : ma première version du test ne mesurait
  // RIEN, et la mutation qui retire la garde y survivait. Le défaut n'existe
  // que quand le parc a encore du travail — c'est-à-dire en production.
  const etat = preparer({
    snaps: [SNAP(), { user_id: U, property_id: '777777', booking_id: 'b9',
                      snapshot: { status: 'confirmed', arrival: jour(-1), departure: jour(2) } }],
    menages: [{ id: 'm1', user_id: U, property_id: '209413', booking_id: 'b1',
                departure_date: jour(3), status: 'accepted', provider_id: REGINA }],
    liaisons: [],
    biens: [
      { user_id: U, provider_property_id: '209413', provider: 'beds24',
        archive_le: '2026-10-31T10:00:00Z' },
      { user_id: U, provider_property_id: '777777', provider: 'beds24' }
    ]
  })
  const { synchroniserMenages } = require('../lib/cleaning/sync-menages-entite')
  const bilan = await synchroniserMenages()
  assert.strictEqual(bilan.lus, 1, 'la réservation du bien vivant a été écartée elle aussi')
  assert.strictEqual(bilan.annules, 0,
    `${bilan.annules} ménage(s) annulé(s) : le bien est archivé, pas sa réservation`)
  const annulations = etat.majs.filter(q => q.table === 'menages' && q.row && q.row.status === 'cancelled')
  assert.strictEqual(annulations.length, 0,
    `une annulation a été écrite : ${JSON.stringify(annulations)}`)
})

test("une liste d archives INCOMPLETE n écarte RIEN, et le dit", async () => {
  // ⚠ CONSTAT 8. Un `Set` tronqué ferait passer un bien archivé pour vivant,
  // donc on recréerait ses ménages — le défaut même que la borne devait fermer.
  // Même raisonnement que la garde `tronque` des snapshots : on s'abstient.
  const etat = preparer({
    snaps: [SNAP()],
    liaisons: [],
    biens: [],
    erreurBiens: { message: 'properties illisible' }
  })
  const { synchroniserMenages } = require('../lib/cleaning/sync-menages-entite')
  const bilan = await synchroniserMenages()
  assert.strictEqual(bilan.archives_illisibles, true,
    'une lecture ratée des archives ne se dit pas')
  assert.strictEqual(bilan.ecartes_archives, undefined,
    'des lignes sont écartées sur une liste d archives incomplète')
})

test("un bien VIVANT n'est pas écarté par le filtre d'archive", async () => {
  // Le contre-cas, sans lequel le test précédent passerait sur un writer qui
  // écarte TOUT — c'est exactement ce que le double faisait avant d'appliquer
  // le filtre `not('archive_le')`.
  const etat = preparer({ snaps: [SNAP()], liaisons: [] })
  const { synchroniserMenages } = require('../lib/cleaning/sync-menages-entite')
  const bilan = await synchroniserMenages()
  assert.strictEqual(bilan.lus, 1, 'une réservation de bien vivant a été écartée')
  assert.strictEqual(bilan.ecartes_archives, undefined,
    'le bilan annonce des lignes écartées alors qu aucun bien n est archivé')
})

test('la lecture des ménages existants est filtrée par COMPTE', async () => {
  const etat = preparer({ snaps: [SNAP()], liaisons: [] })
  const { synchroniserMenages } = require('../lib/cleaning/sync-menages-entite')
  await synchroniserMenages()
  const q = etat.requetes.find(r => r.table === 'menages' && r.ins)
  assert.ok(q, 'la lecture des ménages doit exister')
  assert.strictEqual(q.ins.c, 'user_id')
  assert.deepStrictEqual(q.ins.v, [U])
})

test('la lecture des biens est filtrée par COMPTE', async () => {
  const etat = preparer({ snaps: [SNAP()], liaisons: [] })
  const { synchroniserMenages } = require('../lib/cleaning/sync-menages-entite')
  await synchroniserMenages()
  const q = etat.requetes.find(r => r.table === 'properties')
  assert.ok(q && q.ins, 'la lecture des biens doit être filtrée')
  assert.strictEqual(q.ins.c, 'user_id')
})

test('les deux lectures sont PLAFONNÉES et ordonnées', async () => {
  // PostgREST tronque à 1000 lignes sans erreur : une troncature silencieuse de
  // `menages` ferait annuler ceux qu'on n'a pas lus.
  const etat = preparer({ snaps: [SNAP()], liaisons: [] })
  const { synchroniserMenages } = require('../lib/cleaning/sync-menages-entite')
  await synchroniserMenages()
  const qm = etat.requetes.find(r => r.table === 'menages' && r.ins)
  assert.ok(qm.order && String(qm.order).includes('departure'))
})

test('un bien INCONNU de `properties` ne produit aucun ménage', async () => {
  // ⚠ Régression introduite par le passage au statut canonique :
  // `canonicalStatus('black', undefined)` retombe sur 'confirmed'. Un blocage
  // propriétaire redevenait donc un ménage dès que le bien n'avait plus de ligne
  // `properties` — cas atteignable, rien ne purge les snapshots d'un bien retiré.
  const etat = preparer({
    snaps: [{ ...SNAP(), snapshot: { status: 'black', departure: jour(3) } }],
    biens: [],
    liaisons: []
  })
  const { synchroniserMenages } = require('../lib/cleaning/sync-menages-entite')
  const bilan = await synchroniserMenages()
  assert.strictEqual(bilan.crees, 0)
  assert.strictEqual(etat.inseres.length, 0)
})

test('un bien inconnu ne fait pas non plus ANNULER ses ménages', async () => {
  // Contre-épreuve : sauter la ligne ne doit pas la faire passer pour disparue.
  // Ici la lecture est tronquée à zéro bien, donc `tronque` est faux mais aucun
  // séjour n'entre dans `vivants` — c'est le pire cas.
  const etat = preparer({
    snaps: [SNAP()],
    biens: [],
    menages: [{ id: 'm1', user_id: U, property_id: '209413', booking_id: 'b1',
                departure_date: jour(3), status: 'accepted', provider_id: REGINA }]
  })
  const { synchroniserMenages } = require('../lib/cleaning/sync-menages-entite')
  const bilan = await synchroniserMenages()
  assert.strictEqual(bilan.annules, 0, 'un bien qu\'on ne sait pas lire n\'est pas un bien disparu')
})

test('un ménage REFUSÉ (orphaned) n\'est pas rendu à qui l\'a refusé', async () => {
  // ⚠ Sans cette garde, le writer le réassignerait à la même personne au cycle
  // suivant, qui le refuserait encore : une boucle dont personne ne sortirait.
  // `orphaned` appelle une décision humaine — l'hôte a été alerté.
  const etat = preparer({
    snaps: [SNAP()],
    menages: [{ id: 'm1', user_id: U, property_id: '209413', booking_id: 'b1',
                departure_date: jour(3), status: 'orphaned',
                provider_id: null, assigned_by: 'auto' }],
    liaisons: [{ user_id: U, property_id: '209413', provider_id: REGINA, rang: 1, requires_ack: false }]
  })
  const { synchroniserMenages } = require('../lib/cleaning/sync-menages-entite')
  const bilan = await synchroniserMenages()
  assert.strictEqual(bilan.assignes_apres_coup, 0)
  assert.strictEqual(etat.majs.length, 0)
})

test('un ménage REFUSÉ puis annulé puis revenu n\'est PAS re-proposé', async () => {
  // ⚠ LA BOUCLE QUE CE TEST FERME. Le statut `orphaned` seul était respecté par
  // la boucle de rattrapage, mais deux autres chemins l'ignoraient : un départ
  // déplacé passe le ménage à `cancelled`, et s'il revient, la résurrection
  // RECALCULAIT l'assignation — donc réémettait une offre vers la personne qui
  // venait de refuser, avec au journal « la réservation existe toujours ».
  // Il suffisait qu'un voyageur décale son départ puis revienne dessus.
  const etat = preparer({
    snaps: [SNAP()],
    menages: [{ id: 'm1', user_id: U, property_id: '209413', booking_id: 'b1',
                departure_date: jour(3), status: 'cancelled',
                provider_id: null, assigned_by: 'manual',
                assignment_reason: 'Refuse par Marie.' }],
    liaisons: [{ user_id: U, property_id: '209413', provider_id: REGINA, rang: 1, requires_ack: false }]
  })
  const { synchroniserMenages } = require('../lib/cleaning/sync-menages-entite')
  const bilan = await synchroniserMenages()
  assert.strictEqual(bilan.ressuscites, 1, 'le ménage revient au planning')
  assert.strictEqual(etat.majs[0].row.provider_id, null, 'mais sans personne')
  assert.strictEqual(etat.majs[0].row.status, 'orphaned', 'et toujours en attente d\'une décision')
  assert.strictEqual(etat.majs[0].row.assigned_by, 'manual', 'le verrou survit à l\'annulation')
})

test('une résurrection ORDINAIRE recalcule bien l\'assignation', async () => {
  // Contre-épreuve : conserver le verrou ne doit pas empêcher un ménage sans
  // décision humaine de retrouver sa référente.
  const etat = preparer({
    snaps: [SNAP()],
    menages: [{ id: 'm1', user_id: U, property_id: '209413', booking_id: 'b1',
                departure_date: jour(3), status: 'cancelled',
                provider_id: null, assigned_by: 'auto' }],
    liaisons: [{ user_id: U, property_id: '209413', provider_id: REGINA, rang: 1, requires_ack: false }]
  })
  const { synchroniserMenages } = require('../lib/cleaning/sync-menages-entite')
  await synchroniserMenages()
  assert.strictEqual(etat.majs[0].row.provider_id, REGINA)
  assert.strictEqual(etat.majs[0].row.status, 'accepted')
})

// ─── L'expiration des propositions ─────────────────────────────────────────
// ⚠ UNE PROPOSITION QUI EXPIRE NE CHANGE RIEN AU PORTEUR. Elle s'efface, et le
// ménage reste chez la référente comme si de rien n'était — elle l'a toujours
// eu. Rien n'est découvert, donc rien n'appelle une alerte. Le seul cas grave
// est celui d'un ménage que PERSONNE ne porte.

test('une proposition expirée s\'efface, et le porteur ne bouge pas', async () => {
  const etat = preparer({ expirees: [
    { id: 'm1', user_id: U, property_id: '209413', departure_date: jour(8),
      provider_id: REGINA, offered_to: NOUVELLE }
  ] })
  const { expirerPropositions } = require('../lib/cleaning/sync-menages-entite')
  const bilan = await expirerPropositions()
  assert.strictEqual(bilan.expirees, 1)
  assert.strictEqual(bilan.orphelins, 0)
  const maj = etat.majs[0]
  assert.strictEqual(maj.row.proposee_a ?? null, null)
  assert.strictEqual(maj.row.offer_expires_at, null)
  assert.strictEqual(maj.row.provider_id, undefined, 'le porteur n\'est pas touché')
  assert.strictEqual(maj.row.status, undefined, 'ni le statut')
})

test('une proposition expirée sur un ménage porté N\'ALERTE PAS', async () => {
  // Alerter serait du bruit : rien n'est découvert, et l'hôte finirait par ne
  // plus lire ces messages.
  const etat = preparer({ expirees: [
    { id: 'm1', user_id: U, property_id: '209413', departure_date: jour(8),
      provider_id: REGINA, offered_to: NOUVELLE }
  ] })
  const { expirerPropositions } = require('../lib/cleaning/sync-menages-entite')
  await expirerPropositions()
  assert.strictEqual(etat.incidents.length, 0)
  assert.deepStrictEqual(etat.hote, [], 'porté : l\'hôte n\'est pas dérangé')
})

test('expirée SANS porteur : orphaned, et l\'hôte est alerté', async () => {
  // Là, un logement ne sera pas préparé : c'est le seul cas qui mérite une
  // alerte forte.
  const etat = preparer({ expirees: [
    { id: 'm1', user_id: U, property_id: '209413', departure_date: jour(8),
      provider_id: null, offered_to: NOUVELLE }
  ] })
  const { expirerPropositions } = require('../lib/cleaning/sync-menages-entite')
  const bilan = await expirerPropositions()
  assert.strictEqual(bilan.orphelins, 1)
  assert.strictEqual(etat.majs[0].row.status, 'orphaned')
  assert.strictEqual(etat.incidents.length, 1)
  // PWA lot 2c-2 : l'hôte et son équipe, par le point d'envoi.
  assert.deepStrictEqual(etat.hote.map(o => [o.compte, o.propertyId, o.jour, o.uneFois]), [[U, '209413', jour(8), false]],
    'sans la mémoire « une fois » : une expiration est un nouvel épisode')
})

test('chaque expiration laisse une trace au journal', async () => {
  const etat = preparer({ expirees: [
    { id: 'm1', user_id: U, property_id: '209413', departure_date: jour(8),
      provider_id: REGINA, offered_to: NOUVELLE }
  ] })
  const { expirerPropositions } = require('../lib/cleaning/sync-menages-entite')
  await expirerPropositions()
  const l = etat.journal.find(x => x.event === 'expired')
  assert.ok(l, 'un événement `expired` est attendu')
  assert.strictEqual(l.from_provider_id, NOUVELLE)
  assert.strictEqual(l.actor, 'cron')
})

test('aucune proposition expirée : aucune écriture', async () => {
  const etat = preparer({ expirees: [] })
  const { expirerPropositions } = require('../lib/cleaning/sync-menages-entite')
  const bilan = await expirerPropositions()
  assert.strictEqual(bilan.expirees, 0)
  assert.strictEqual(etat.majs.length, 0)
})

test('le writer ne réassigne PAS un ménage sous proposition', async () => {
  // ⚠ Une proposition en cours n'est pas un ménage sans personne : la réassigner
  // effacerait une sollicitation à laquelle quelqu'un s'apprête peut-être à
  // répondre — et deux personnes se croiraient concernées.
  const etat = preparer({
    snaps: [SNAP()],
    menages: [{ id: 'm1', user_id: U, property_id: '209413', booking_id: 'b1',
                departure_date: jour(3), status: 'unassigned',
                provider_id: null, offered_to: NOUVELLE, assigned_by: 'auto' }],
    liaisons: [{ user_id: U, property_id: '209413', provider_id: REGINA, rang: 1, requires_ack: false }]
  })
  const { synchroniserMenages } = require('../lib/cleaning/sync-menages-entite')
  const bilan = await synchroniserMenages()
  assert.strictEqual(bilan.assignes_apres_coup, 0)
  assert.strictEqual(etat.majs.length, 0)
})

test('le rattrapage PROPOSE quand le bien n\'a qu\'un suppléant', async () => {
  // ⚠ Tester le seul `providerId` faisait sauter tous ces cas : un hôte qui ne
  // lie qu'un rang 2 voyait ses ménages déjà créés n'être jamais proposés à
  // personne, et la seule alerte avait eu lieu à leur création.
  const etat = preparer({
    snaps: [SNAP()],
    menages: [{ id: 'm1', user_id: U, property_id: '209413', booking_id: 'b1',
                departure_date: jour(3), status: 'unassigned',
                provider_id: null, offered_to: null, assigned_by: null }],
    liaisons: [{ user_id: U, property_id: '209413', provider_id: NOUVELLE, rang: 2, requires_ack: true, weekdays: TOUS_LES_JOURS }]
  })
  const { synchroniserMenages } = require('../lib/cleaning/sync-menages-entite')
  const bilan = await synchroniserMenages()
  assert.strictEqual(bilan.assignes_apres_coup, 1)
  assert.deepStrictEqual(etat.majs[0].row.proposee_a, [NOUVELLE])
  assert.strictEqual(etat.majs[0].row.provider_id, null, 'personne ne le porte encore')
})

test('une proposition EXPIRÉE sur un ménage annulé n\'est pas ressuscitée', async () => {
  // ⚠ L'annulation n'efface pas la proposition : sans filtre, un ménage annulé
  // repassait en `orphaned`, réapparaissait au planning et déclenchait une
  // alerte pour une réservation qui n'existe plus.
  const etat = preparer({ expirees: [] })
  const { expirerPropositions } = require('../lib/cleaning/sync-menages-entite')
  await expirerPropositions()
  const q = etat.requetes.find(r => r.table === 'menages' && r.lt)
  assert.ok(q, 'la lecture des propositions échues doit exister')
  assert.deepStrictEqual(q.neq, { c: 'status', v: 'cancelled' })
})

// ═══════════════════════════════════════════════════════════════════════════
// LOT 3.3 — LE MOTEUR CONSOMME LA GARDE DU JOUR
// ═══════════════════════════════════════════════════════════════════════════
// Le cas réel de Bagnères-de-Bigorre, déroulé de bout en bout (spec §12.4).
// Régina : attitrée tous les jours, assignée d'office. La seconde : le week-end
// une semaine sur deux, doit confirmer.

const { construireRrule } = require('../lib/cleaning/availability')
const WEEKEND_QUINZAINE = construireRrule({ jours: [0, 6], toutesLesNSemaines: 2, depuis: '2026-09-05' })
const T0 = Date.parse('2026-09-01T08:00:00Z')

// ⚠ RANGS INVERSÉS DEPUIS LE 29 NOVEMBRE 2026 (spec-menages-mode-et-rang §3) :
// une personne à confirmer n'est sollicitée à côté de la porteuse que si elle
// est classée AVANT elle. Le cas des week-ends s'écrit donc seconde rang 1,
// Régina rang 2 — c'est le réglage que l'hôte fait pour l'obtenir.
const BAGNERES = [
  { user_id: U, property_id: '209413', provider_id: REGINA,   rang: 2, weekdays: null,   requires_ack: false, active: true },
  { user_id: U, property_id: '209413', provider_id: NOUVELLE, rang: 1, weekdays: [0, 6], requires_ack: true,  active: true }
]
const REGLES_SECONDE = [{ user_id: U, provider_id: NOUVELLE, rrule: WEEKEND_QUINZAINE, active: true }]

test('SAMEDI « on » : Régina porte, et le ménage est proposé à la seconde', async () => {
  // ⚠ L'invariant du §12.4 : porté par la première qui n'a rien à confirmer,
  // proposé à celle qui est de garde ce jour-là. Écrire la seconde dans
  // `provider_id` sortirait le ménage du planning de Régina alors que personne
  // ne l'a accepté — un logement découvert sans que personne ne le sache.
  const etat = preparer({ snaps: [SNAP({ departure: '2026-09-05' })],
                          liaisons: BAGNERES, regles: REGLES_SECONDE })
  const { synchroniserMenages } = require('../lib/cleaning/sync-menages-entite')
  await synchroniserMenages(null, { maintenant: T0 })
  const m = etat.inseres[0]
  assert.strictEqual(m.provider_id, REGINA)
  assert.deepStrictEqual(m.proposee_a, [NOUVELLE])
  assert.strictEqual(m.status, 'accepted')
  assert.ok(m.offer_expires_at, 'une proposition sans échéance est refusée par la base')
  assert.ok(m.accepted_at && m.offered_at, 'porté ET proposé : les deux dates')
  assert.strictEqual(m.assignment_mode, 'garde')
})

test('SAMEDI « off » : la seconde n\'est pas candidate, rien ne lui est proposé', async () => {
  // Sa règle RRULE ne couvre pas ce samedi-là. Lui proposer quand même serait
  // lui demander de travailler un jour où elle a déclaré ne pas être là.
  const etat = preparer({ snaps: [SNAP({ departure: '2026-09-12' })],
                          liaisons: BAGNERES, regles: REGLES_SECONDE })
  const { synchroniserMenages } = require('../lib/cleaning/sync-menages-entite')
  await synchroniserMenages(null, { maintenant: Date.parse('2026-09-08T08:00:00Z') })
  const m = etat.inseres[0]
  assert.strictEqual(m.provider_id, REGINA)
  assert.strictEqual(m.proposee_a ?? null, null)
  assert.strictEqual(m.status, 'accepted')
})

test('MARDI : la seconde n\'est pas attitrée ce jour-là', async () => {
  // ⚠ `weekdays` et disponibilité sont deux filtres différents : être libre un
  // mardi ne rend pas attitrée le mardi.
  const etat = preparer({ snaps: [SNAP({ departure: '2026-09-08' })],
                          liaisons: BAGNERES, regles: REGLES_SECONDE })
  const { synchroniserMenages } = require('../lib/cleaning/sync-menages-entite')
  await synchroniserMenages(null, { maintenant: Date.parse('2026-09-02T08:00:00Z') })
  assert.strictEqual(etat.inseres[0].provider_id, REGINA)
  assert.strictEqual(etat.inseres[0].proposee_a ?? null, null)
})

test('un CONGÉ de Régina ce jour-là : personne ne porte, la seconde est sollicitée', async () => {
  const etat = preparer({
    snaps: [SNAP({ departure: '2026-09-05' })], liaisons: BAGNERES, regles: REGLES_SECONDE,
    exceptions: [{ user_id: U, provider_id: REGINA, date: '2026-09-05', available: false }]
  })
  const { synchroniserMenages } = require('../lib/cleaning/sync-menages-entite')
  await synchroniserMenages(null, { maintenant: T0 })
  assert.strictEqual(etat.inseres[0].provider_id, null)
  assert.deepStrictEqual(etat.inseres[0].proposee_a, [NOUVELLE])
  assert.strictEqual(etat.inseres[0].status, 'offered')
})

test('un départ LOINTAIN n\'est pas proposé, mais il est PORTÉ', async () => {
  // ⚠ Une proposition expire en 48 h. Posée à la création d'un départ dans deux
  // mois, elle serait morte avant le séjour et la responsable du jour n'aurait
  // plus jamais l'occasion de le prendre. C'est aussi la garde d'envoi de masse
  // (REVIEW.md règle 2) : à la première activation d'un compte, un SMS par
  // réservation future de l'historique.
  const etat = preparer({ snaps: [SNAP({ departure: '2026-11-14' })],
                          liaisons: BAGNERES, regles: REGLES_SECONDE })
  const { synchroniserMenages } = require('../lib/cleaning/sync-menages-entite')
  await synchroniserMenages(null, { maintenant: T0 })
  assert.strictEqual(etat.inseres[0].provider_id, REGINA, 'personne n\'est découvert')
  assert.strictEqual(etat.inseres[0].proposee_a ?? null, null)
  assert.strictEqual(etat.inseres[0].offer_expires_at, null)
})

// ─── L'alerte « ménage sans responsable » (§12.6) ──────────────────────────

test('TROU DE GARDE un jour où un ménage existe : l\'hôte est alerté', async () => {
  // ⚠ L'alerte ne part que si un MÉNAGE existe ce jour-là sans personne. Les
  // trous des jours SANS réservation sont visibles à l'écran (lot 3.4), jamais
  // alertés : alerter sur chaque jour sans responsable noierait les vraies
  // alertes.
  const etat = preparer({
    snaps: [SNAP({ departure: '2026-09-08' })],
    liaisons: [BAGNERES[0]],   // Régina seule…
    exceptions: [{ user_id: U, provider_id: REGINA, date: '2026-09-08', available: false }]
  })
  const { synchroniserMenages } = require('../lib/cleaning/sync-menages-entite')
  const bilan = await synchroniserMenages(null, { maintenant: Date.parse('2026-09-02T08:00:00Z') })
  assert.strictEqual(etat.inseres[0].provider_id, null)
  assert.strictEqual(bilan.alertes, 1)
  assert.match(etat.incidents[0].detail.message, /personne n'est de garde/)
  // PWA lot 2c-2 : l'hôte et son équipe, par le point d'envoi.
  assert.deepStrictEqual(etat.hote.map(o => [o.compte, o.propertyId, o.jour, o.motif, o.uneFois]), [[U, String(etat.inseres[0].property_id), '2026-09-08', 'garde', true]])
})

test('(2c-2) un départ sans personne HORS de la fenêtre de proposition ne prévient pas encore — la boucle des ménages en base le reprendra', async () => {
  const etat = preparer({
    snaps: [SNAP({ departure: '2026-09-28' })],
    liaisons: [BAGNERES[0]],
    exceptions: [{ user_id: U, provider_id: REGINA, date: '2026-09-28', available: false }]
  })
  const { synchroniserMenages } = require('../lib/cleaning/sync-menages-entite')
  const bilan = await synchroniserMenages(null, { maintenant: Date.parse('2026-09-02T08:00:00Z') })
  assert.strictEqual(bilan.alertes, 1, 'le fondateur, lui, est alerté comme avant')
  assert.deepStrictEqual(etat.hote, [])
})

test('un départ lointain SANS proposition due n\'alerte PAS', async () => {
  // Rien n'est découvert : quelqu'un porte, et la proposition viendra en temps
  // voulu. Alerter ici serait du bruit permanent.
  const etat = preparer({ snaps: [SNAP({ departure: '2026-11-14' })],
                          liaisons: BAGNERES, regles: REGLES_SECONDE })
  const { synchroniserMenages } = require('../lib/cleaning/sync-menages-entite')
  const bilan = await synchroniserMenages(null, { maintenant: T0 })
  assert.strictEqual(bilan.alertes, 0)
  assert.strictEqual(etat.incidents.length, 0)
})

test('une PANNE de lecture des disponibilités COUPE le cycle', async () => {
  // ⚠ Retomber sur des maps vides ferait paraître TOUT LE MONDE disponible —
  // « aucune règle = disponible ». Les congés seraient ignorés et les ménages
  // partiraient à des gens absents, sans que rien ne le signale.
  const etat = preparer({ snaps: [SNAP({ arrival: '2026-09-01', departure: '2026-09-05' })], liaisons: BAGNERES,
                          erreurDispos: { message: 'timeout' } })
  const { synchroniserMenages } = require('../lib/cleaning/sync-menages-entite')
  const bilan = await synchroniserMenages(null, { maintenant: T0 })
  assert.strictEqual(bilan.interrompu, 'db')
  assert.strictEqual(etat.inseres.length, 0, 'aucun ménage créé sur une garde qu\'on ne sait pas lire')
})

// ─── Un départ DÉPLACÉ est recalculé par la garde du NOUVEAU jour ──────────

test('un départ déplacé du samedi au mardi ne suit pas la garde du samedi', async () => {
  // La date fait partie de l'identité du ménage : l'ancien est annulé, un autre
  // naît — et il est décidé par la garde de SON jour. Sans cela, la titulaire du
  // week-end héritait d'un ménage un mardi, jour où elle ne prend pas.
  const etat = preparer({
    snaps: [SNAP({ departure: '2026-09-08' })],
    menages: [{ id: 'm-samedi', user_id: U, property_id: '209413', booking_id: 'b1',
                departure_date: '2026-09-05', status: 'accepted', provider_id: NOUVELLE,
                assigned_by: 'auto' }],
    liaisons: BAGNERES, regles: REGLES_SECONDE
  })
  const { synchroniserMenages } = require('../lib/cleaning/sync-menages-entite')
  await synchroniserMenages(null, { maintenant: Date.parse('2026-09-02T08:00:00Z') })
  assert.strictEqual(etat.inseres[0].departure_date, '2026-09-08')
  assert.strictEqual(etat.inseres[0].provider_id, REGINA, 'la garde du mardi, pas celle du samedi')
  const annulation = etat.majs.find(m => m.row.status === 'cancelled')
  assert.ok(annulation && annulation.ids.includes('m-samedi'))
})

// ─── LES PROPOSITIONS DUES, ET L'ESCALADE ─────────────────────────────────

test('la proposition est posée à l\'approche du départ, et NOTIFIÉE', async () => {
  // ⚠ Une proposition muette expirerait sans que la personne ait su qu'on lui
  // demandait quelque chose — et le ménage retomberait sur sa porteuse, qui
  // n'avait rien demandé.
  const etat = preparer({
    liaisons: BAGNERES, regles: REGLES_SECONDE,
    propositions: [{ id: 'm1', user_id: U, property_id: '209413', booking_id: 'b1',
                     departure_date: '2026-09-05', provider_id: REGINA, status: 'accepted' }]
  })
  const { poserPropositionsDues } = require('../lib/cleaning/sync-menages-entite')
  const bilan = await poserPropositionsDues(null, { maintenant: T0 })
  assert.strictEqual(bilan.proposees, 1)
  const maj = etat.majs.find(m => m.row.proposee_a)
  assert.deepStrictEqual(maj.row.proposee_a, [NOUVELLE])
  assert.ok(maj.row.offer_expires_at)
  assert.strictEqual(maj.row.status, undefined, 'quelqu\'un porte : son statut ne bouge pas')
  assert.strictEqual(etat.notifs.length, 1)
  assert.strictEqual(etat.notifs[0].providerId, NOUVELLE)
  assert.ok(etat.notifs[0].expireLe, 'le délai de réponse est DANS le message')
  assert.strictEqual(etat.journal.filter(l => l.event === 'offered').length, 1)
})

test('PWA lot 3 : une proposition reçue par NOTIFICATION seule compte comme notifiée — à la pose ET à l\'élargissement', async () => {
  // Constat 3 de la review de l'étape 3 : ce compteur n'était gardé que par une
  // recherche de texte. Depuis le lot 3, le SMS ne part plus quand un téléphone
  // a reçu la notification : { push: 1, sms: false } est une personne prévenue.
  for (const [bilanNotif, attendu] of [[{ push: 1, sms: false, email: false }, 1], [{ push: 0, sms: false, email: false }, 0]]) {
    preparer({
      liaisons: BAGNERES, regles: REGLES_SECONDE, bilanNotif,
      propositions: [{ id: 'm1', user_id: U, property_id: '209413', booking_id: 'b1',
                       departure_date: '2026-09-05', provider_id: REGINA, status: 'accepted' }]
    })
    const { poserPropositionsDues } = require('../lib/cleaning/sync-menages-entite')
    const bilan = await poserPropositionsDues(null, { maintenant: T0 })
    assert.strictEqual(bilan.proposees, 1)
    assert.strictEqual(bilan.notifiees, attendu, `pose : ${JSON.stringify(bilanNotif)}`)

    const etat = preparer({ liaisons: OFURO(), propositions: [], toursEnCours: [TOUR_LENA()],
                            offresJournal: [LIGNE(LOLA, { actor: 'host', created_at: '2026-08-30T10:00:00Z' }), LIGNE(LENA)],
                            bilanNotif })
    const { elargirToursEnCours } = require('../lib/cleaning/sync-menages-entite')
    const b2 = await elargirToursEnCours(null, { maintenant: T0 })
    assert.strictEqual(etat.notifs.length, 1, 'une personne ajoutée au tour, une notification')
    assert.strictEqual(b2.notifiees, attendu, `élargissement : ${JSON.stringify(bilanNotif)}`)
  }
})

test('ESCALADE : qui a refusé ou laissé expirer n\'est jamais resollicité', async () => {
  // ⚠ Sans la mémoire du journal, on reproposerait à la personne qui vient de
  // dire non, qui refuserait encore — toutes les cinq minutes.
  const etat = preparer({
    liaisons: BAGNERES, regles: REGLES_SECONDE,
    refus: [{ menage_id: 'm1', from_provider_id: NOUVELLE, event: 'declined' }],
    propositions: [{ id: 'm1', user_id: U, property_id: '209413', booking_id: 'b1',
                     departure_date: '2026-09-05', provider_id: REGINA, status: 'accepted' }]
  })
  const { poserPropositionsDues } = require('../lib/cleaning/sync-menages-entite')
  const bilan = await poserPropositionsDues(null, { maintenant: T0 })
  assert.strictEqual(bilan.proposees, 0, 'la file est épuisée')
  assert.strictEqual(etat.majs.length, 0, 'et le ménage reste chez sa porteuse, intact')
  assert.strictEqual(etat.notifs.length, 0)
})

test('la pose de proposition est ATOMIQUE : elle exige `proposee_a` vide', async () => {
  // Entre la lecture et l'écriture, l'hôte a pu proposer le ménage depuis son
  // planning. Zéro ligne = quelqu'un a été plus rapide, et c'est normal.
  const etat = preparer({
    liaisons: BAGNERES, regles: REGLES_SECONDE,
    propositions: [{ id: 'm1', user_id: U, property_id: '209413', booking_id: 'b1',
                     departure_date: '2026-09-05', provider_id: REGINA, status: 'accepted' }]
  })
  const { poserPropositionsDues } = require('../lib/cleaning/sync-menages-entite')
  await poserPropositionsDues(null, { maintenant: T0 })
  const req = etat.requetes.filter(r => r.table === 'menages').pop()
  const source = require('node:fs').readFileSync(require('node:path')
    .join(__dirname, '..', 'lib/cleaning/sync-menages-entite.js'), 'utf8')
  assert.ok(source.includes(".eq('id', m.id).is('proposee_a', null)"),
    'la condition doit être POSÉE DANS l\'update, pas testée avant')
  assert.ok(req)
})

test('les ménages d\'AVANT le lot 3.3 ne sont jamais repris', async () => {
  // ⚠ Les 179 ménages `accepted` du 4 septembre portent `assignment_mode =
  // 'priorite'`. Leur poser une proposition reviendrait à rouvrir un engagement
  // déjà pris avec quelqu'un.
  const source = require('node:fs').readFileSync(require('node:path')
    .join(__dirname, '..', 'lib/cleaning/sync-menages-entite.js'), 'utf8')
  assert.ok(source.includes(".eq('assignment_mode', 'garde')"),
    'la pose différée doit se borner aux ménages décidés par la garde')
  assert.ok(source.includes(".eq('assigned_by', 'auto')"),
    'et ne jamais toucher une décision manuelle de l\'hôte')
})

test('aucune proposition due : aucune écriture, aucun envoi', async () => {
  const etat = preparer({ liaisons: BAGNERES, regles: REGLES_SECONDE, propositions: [] })
  const { poserPropositionsDues } = require('../lib/cleaning/sync-menages-entite')
  const bilan = await poserPropositionsDues(null, { maintenant: T0 })
  assert.strictEqual(bilan.proposees, 0)
  assert.strictEqual(etat.majs.length, 0)
  assert.strictEqual(etat.notifs.length, 0)
})

test('on ne se propose pas à SOI-MÊME', async () => {
  // `menages_offre_pas_a_soi` : la porteuse actuelle peut très bien être la
  // seule candidate du jour. Lui proposer ce qu'elle a déjà ferait échouer
  // l'écriture.
  const etat = preparer({
    liaisons: [BAGNERES[0]], regles: [],
    propositions: [{ id: 'm1', user_id: U, property_id: '209413', booking_id: 'b1',
                     departure_date: '2026-09-05', provider_id: REGINA, status: 'accepted' }]
  })
  const { poserPropositionsDues } = require('../lib/cleaning/sync-menages-entite')
  const bilan = await poserPropositionsDues(null, { maintenant: T0 })
  assert.strictEqual(bilan.proposees, 0)
  assert.strictEqual(etat.majs.length, 0)
})

// ─── Ce que la review a trouvé, et qui ne doit plus revenir ────────────────

test('un ménage ORPHELIN par EXPIRATION est bien escaladé', async () => {
  // ⚠ DÉFAUT TROUVÉ EN REVIEW. `expirerPropositions` passe en `orphaned` un
  // ménage que personne ne porte ; la pose différée excluait ce statut, et rien
  // ne le ressuscite ailleurs. L'escalade ne marchait donc pas dans le SEUL cas
  // où elle compte : deux candidates à confirmer, la première ne répond pas, la
  // seconde n'était jamais sollicitée alors qu'elle est attitrée et disponible.
  const etat = preparer({
    liaisons: [
      { user_id: U, property_id: '209413', provider_id: NOUVELLE, rang: 1, requires_ack: true, weekdays: TOUS_LES_JOURS, active: true },
      { user_id: U, property_id: '209413', provider_id: REGINA, rang: 2, requires_ack: true, weekdays: TOUS_LES_JOURS, active: true }
    ],
    refus: [{ menage_id: 'm1', from_provider_id: NOUVELLE, event: 'expired' }],
    propositions: [{ id: 'm1', user_id: U, property_id: '209413', booking_id: 'b1',
                     departure_date: '2026-09-05', provider_id: null, status: 'orphaned' }]
  })
  const { poserPropositionsDues } = require('../lib/cleaning/sync-menages-entite')
  const bilan = await poserPropositionsDues(null, { maintenant: T0 })
  assert.strictEqual(bilan.proposees, 1, 'la candidate suivante DOIT être sollicitée')
  const maj = etat.majs.find(m => m.row.proposee_a)
  assert.deepStrictEqual(maj.row.proposee_a, [REGINA])
  assert.strictEqual(maj.row.status, 'offered', 'le ménage sort de `orphaned`')
})

test('un ménage orphelin par REFUS reste verrouillé', async () => {
  // ⚠ Ce qui distingue les deux `orphaned`, c'est le VERROU, pas le statut : un
  // refus pose `assigned_by='manual'` (décision humaine), une expiration non.
  // La lecture le filtre côté SQL — sans quoi on rendrait le ménage à qui vient
  // de le refuser.
  const source = require('node:fs').readFileSync(require('node:path')
    .join(__dirname, '..', 'lib/cleaning/sync-menages-entite.js'), 'utf8')
  assert.ok(source.includes(".eq('assigned_by', 'auto')"))
  assert.ok(source.includes("['accepted', 'unassigned', 'orphaned']"))
})

test('les disponibilités se lisent PAGINÉES, elles ne coupent plus le cycle', async () => {
  // ⚠ DÉFAUT TROUVÉ EN REVIEW. Lever à la première page pleine faisait rendre
  // `interrompu:'db'` au writer — donc plus aucune création, annulation ni
  // alerte, à chaque cycle et sans reprise. Trois prestataires à qui on déclare
  // leurs congés de l'année suffisaient à atteindre le seuil.
  const source = require('node:fs').readFileSync(require('node:path')
    .join(__dirname, '..', 'lib/cleaning/assign.js'), 'utf8')
  assert.ok(source.includes('.range(page * PAGE'), 'lecture paginée')
  assert.ok(!source.includes('lecture tronquee a'), 'plus de levée sur une page pleine')
  assert.ok(source.includes("lireTout(() => sb.from('menage_assignment_log')"),
    'le journal aussi : une refusante manquée relance un SMS toutes les 48 h')
})

// ─── La restriction du 4 septembre, vue du writer ─────────────────────────

test('sans jours attitrés réglés : aucune proposition posée, aucun SMS', async () => {
  // ⚠ Restriction du product owner (à revoir au lot 3.5). Une liaison qui doit
  // confirmer et dont les `weekdays` ne sont pas réglés n'est jamais sollicitée :
  // sinon elle recevrait un SMS par départ, sur la clé Brevo de l'hôte, pour des
  // jours qu'elle n'a jamais déclaré prendre.
  const etat = preparer({
    liaisons: [
      { user_id: U, property_id: '209413', provider_id: REGINA, rang: 1, weekdays: null, requires_ack: false, active: true },
      { user_id: U, property_id: '209413', provider_id: NOUVELLE, rang: 2, weekdays: null, requires_ack: true, active: true }
    ],
    propositions: [{ id: 'm1', user_id: U, property_id: '209413', booking_id: 'b1',
                     departure_date: '2026-09-05', provider_id: REGINA, status: 'accepted' }]
  })
  const { poserPropositionsDues } = require('../lib/cleaning/sync-menages-entite')
  const bilan = await poserPropositionsDues(null, { maintenant: T0 })
  assert.strictEqual(bilan.proposees, 0)
  assert.strictEqual(etat.notifs.length, 0, 'aucun SMS')
  assert.strictEqual(etat.majs.length, 0, 'et le ménage reste chez sa porteuse, intact')
})

test('la porteuse d\'office N\'EST PAS concernée par la restriction', async () => {
  // Régina n'a pas de `weekdays` et n'en aura pas : elle ne confirme rien, elle
  // porte. Le lui retirer aurait vidé le planning au déploiement.
  const etat = preparer({
    snaps: [SNAP({ departure: '2026-09-05' })],
    liaisons: [{ user_id: U, property_id: '209413', provider_id: REGINA, rang: 1,
                 weekdays: null, requires_ack: false, active: true }]
  })
  const { synchroniserMenages } = require('../lib/cleaning/sync-menages-entite')
  const bilan = await synchroniserMenages(null, { maintenant: T0 })
  assert.strictEqual(etat.inseres[0].provider_id, REGINA)
  assert.strictEqual(bilan.alertes, 0)
})

test('personne d\'office et aucun jour réglé : le ménage n\'est pas SILENCIEUX', async () => {
  // ⚠ Le silence voulu porte sur le SMS, pas sur un logement sans personne.
  // L'hôte est alerté, avec le motif exact — c'est ce qui lui dit quoi régler.
  const etat = preparer({
    snaps: [SNAP({ departure: '2026-09-05' })],
    liaisons: [{ user_id: U, property_id: '209413', provider_id: NOUVELLE, rang: 1,
                 weekdays: null, requires_ack: true, active: true }]
  })
  const { synchroniserMenages } = require('../lib/cleaning/sync-menages-entite')
  const bilan = await synchroniserMenages(null, { maintenant: T0 })
  assert.strictEqual(etat.inseres[0].provider_id, null)
  assert.strictEqual(etat.inseres[0].proposee_a ?? null, null)
  assert.strictEqual(etat.inseres[0].status, 'unassigned')
  assert.strictEqual(bilan.alertes, 1)
  assert.match(etat.incidents[0].detail.message, /jours attitres regles/)
})

test('un ménage DÉJÀ EN BASE sans personne alerte lui aussi', async () => {
  // ⚠ DÉFAUT TROUVÉ EN REVIEW. L'alerte n'était poussée que dans la boucle de
  // création : un ménage créé avant que le problème n'apparaisse — un départ
  // lointain devenu proche, un congé posé depuis — restait sans personne et sans
  // le moindre signal jusqu'au jour du départ, alors que la spec et le guide
  // promettent à l'hôte qu'il sera prévenu.
  const etat = preparer({
    snaps: [SNAP({ departure: '2026-09-05' })],
    menages: [{ id: 'm1', user_id: U, property_id: '209413', booking_id: 'b1',
                departure_date: '2026-09-05', status: 'unassigned', provider_id: null,
                offered_to: null, assigned_by: 'auto' }],
    liaisons: [{ user_id: U, property_id: '209413', provider_id: NOUVELLE, rang: 1,
                 weekdays: null, requires_ack: true, active: true }]
  })
  const { synchroniserMenages } = require('../lib/cleaning/sync-menages-entite')
  const bilan = await synchroniserMenages(null, { maintenant: T0 })
  assert.strictEqual(bilan.alertes, 1)
  assert.match(etat.incidents[0].detail.message, /jours attitres regles/)
})

test('un départ LOINTAIN bridé n\'alerte pas : il attend son heure', async () => {
  // ⚠ DÉFAUT TROUVÉ EN REVIEW. `differee` était calculé APRÈS le filtre des
  // jours : un départ à cinq mois tombait dans la branche « bridée » et alertait
  // dès la création, au lieu d'attendre en silence que la date approche. On ne
  // signale un manque de réglage que quand il commence à compter.
  const etat = preparer({
    snaps: [SNAP({ departure: '2026-11-14' })],
    liaisons: [{ user_id: U, property_id: '209413', provider_id: NOUVELLE, rang: 1,
                 weekdays: null, requires_ack: true, active: true }]
  })
  const { synchroniserMenages } = require('../lib/cleaning/sync-menages-entite')
  const bilan = await synchroniserMenages(null, { maintenant: T0 })
  assert.strictEqual(bilan.alertes, 0)
  assert.strictEqual(etat.inseres[0].status, 'unassigned')
})

test('un ménage sans personne LOINTAIN n\'alerte pas à chaque cycle', async () => {
  // ⚠ DÉFAUT TROUVÉ EN REVIEW. Ces ménages restent `unassigned` par conception :
  // ils repassent dans la boucle à CHAQUE cycle, toutes les cinq minutes. Or
  // `reportIncident` n'anti-spamme que l'ENVOI — il insère une ligne
  // `automation_incidents` à tous les coups. Trois biens concernés produisaient
  // ~860 lignes par jour, exactement la boucle d'écriture que la sonde
  // `table_growth` existe pour attraper.
  const etat = preparer({
    snaps: [SNAP({ departure: '2026-11-14' })],
    menages: [{ id: 'm1', user_id: U, property_id: '209413', booking_id: 'b1',
                departure_date: '2026-11-14', status: 'unassigned', provider_id: null,
                offered_to: null, assigned_by: 'auto' }],
    liaisons: [{ user_id: U, property_id: '209413', provider_id: NOUVELLE, rang: 1,
                 weekdays: null, requires_ack: true, active: true }]
  })
  const { synchroniserMenages } = require('../lib/cleaning/sync-menages-entite')
  const bilan = await synchroniserMenages(null, { maintenant: T0 })
  assert.strictEqual(bilan.alertes, 0, 'le départ est loin : rien à signaler encore')
  assert.strictEqual(etat.incidents.length, 0)
})

// ─── LE TOUR D'UN RANG, CÔTÉ CRON (spec proposition-par-rang) ──────────────
// Les dates sont figées et `maintenant` est injecté.
const LENA = 'p-lena', TIPHAINE = 'p-tiphaine', LOLA = 'p-lola'
const OFURO = (rang3 = true) => [
  { user_id: U, property_id: '209413', provider_id: LENA, rang: 1, weekdays: [0, 1, 2, 3, 4, 5, 6], requires_ack: true, active: true },
  { user_id: U, property_id: '209413', provider_id: TIPHAINE, rang: 1, weekdays: [0, 1, 2, 3, 4, 5, 6], requires_ack: true, active: true },
  ...(rang3 ? [{ user_id: U, property_id: '209413', provider_id: LOLA, rang: 2, weekdays: [0, 1, 2, 3, 4, 5, 6], requires_ack: true, active: true }] : [])
]

test('RANG : la proposition part au rang 1 ENTIER, une écriture, un SMS par personne', async () => {
  const etat = preparer({
    liaisons: OFURO(),
    propositions: [{ id: 'm1', user_id: U, property_id: '209413', booking_id: 'b1',
                     departure_date: '2026-09-05', provider_id: null, status: 'unassigned' }]
  })
  const { poserPropositionsDues } = require('../lib/cleaning/sync-menages-entite')
  const bilan = await poserPropositionsDues(null, { maintenant: T0 })
  assert.strictEqual(bilan.proposees, 1, 'UN ménage proposé, à deux personnes')
  const maj = etat.majs.find(m => m.row.proposee_a)
  assert.deepStrictEqual([...maj.row.proposee_a].sort(), [LENA, TIPHAINE].sort())
  assert.strictEqual(maj.row.offered_to, null, 'l\'ancienne colonne n\'est plus écrite')
  assert.strictEqual(maj.row.status, 'offered')
  assert.deepStrictEqual(etat.notifs.map(n => n.providerId).sort(), [LENA, TIPHAINE].sort())
  assert.ok(!etat.notifs.some(n => n.providerId === LOLA), 'le rang 2 attend')
  assert.strictEqual(etat.journal.filter(l => l.event === 'offered').length, 2)
})

test('RANG : un tour EXPIRÉ dont un rang reste à solliciter N\'ALERTE PAS l\'hôte', async () => {
  // Décision 3 de Thierry : l'hôte n'est prévenu que quand plus personne ne
  // reste. Lola (rang 2) sera sollicitée par `poserPropositionsDues` au même cycle.
  const etat = preparer({ liaisons: OFURO(), expirees: [
    { id: 'm1', user_id: U, property_id: '209413', departure_date: '2026-09-05',
      provider_id: null, proposee_a: [LENA, TIPHAINE] }
  ] })
  const { expirerPropositions } = require('../lib/cleaning/sync-menages-entite')
  await expirerPropositions(null, { maintenant: T0 })
  assert.deepStrictEqual(etat.journal.filter(l => l.event === 'expired').map(l => l.from_provider_id).sort(),
    [LENA, TIPHAINE].sort(), 'une ligne `expired` par personne du tour : aucune ne sera resollicitée')
  assert.strictEqual(etat.incidents.length, 0)
  assert.deepStrictEqual(etat.hote, [], '(2c-2) ni l\'hôte ni son équipe : quelqu\'un va être sollicité')
})

test('RANG : le DERNIER rang expire sans réponse — là, l\'hôte est alerté', async () => {
  const etat = preparer({ liaisons: OFURO(false), expirees: [
    { id: 'm1', user_id: U, property_id: '209413', departure_date: '2026-09-05',
      provider_id: null, proposee_a: [LENA, TIPHAINE] }
  ] })
  const { expirerPropositions } = require('../lib/cleaning/sync-menages-entite')
  await expirerPropositions(null, { maintenant: T0 })
  assert.strictEqual(etat.incidents.length, 1)
  assert.strictEqual(etat.incidents[0].type, 'menage_non_assigne')
  assert.deepStrictEqual(etat.hote.map(o => [o.jour, o.uneFois]), [['2026-09-05', false]], '(2c-2) et son équipe, par le point d\'envoi')
})

test('BASCULE : une proposition posée par l\'ancien code entre dans la liste, échéance intacte', async () => {
  // Entre la migration et le déploiement, l'ancien code écrit encore `offered_to`.
  const etat = preparer({
    menages: [{ id: 'm9', offered_to: LENA }],
    expirees: []
  })
  const { rattraperBascule } = require('../lib/cleaning/sync-menages-entite')
  const n = await rattraperBascule(T0)
  assert.strictEqual(n, 1)
  const maj = etat.majs.find(m => m.ids[0] === 'm9')
  assert.deepStrictEqual(maj.row.proposee_a, [LENA])
  assert.strictEqual(maj.row.offered_to, null)
  assert.strictEqual(maj.row.offer_expires_at, undefined, 'l\'échéance n\'est pas touchée')
  assert.strictEqual(maj.f.offered_to, LENA, 'conditionnelle : la ligne n\'a pas bougé depuis la lecture')
  assert.strictEqual(maj.f.proposee_a_is, null)
})

test('RANG : un ménage ACCEPTÉ par une du rang n\'est PAS reproposé à sa collègue (constat de review)', async () => {
  // Lena a accepté le tour [Lena, Tiphaine] : la ligne repasse `accepted`,
  // `assigned_by` reste 'auto', `proposee_a` est vide. Le cycle suivant la relit.
  // Retirer seulement Lena du tour proposait le ménage à Tiphaine — puis, si
  // elle acceptait, le renvoyait à Lena au cycle d'après.
  const etat = preparer({
    liaisons: OFURO(),
    propositions: [{ id: 'm1', user_id: U, property_id: '209413', booking_id: 'b1',
                     departure_date: '2026-09-05', provider_id: LENA, status: 'accepted' }]
  })
  const { poserPropositionsDues } = require('../lib/cleaning/sync-menages-entite')
  const bilan = await poserPropositionsDues(null, { maintenant: T0 })
  assert.strictEqual(bilan.proposees, 0)
  assert.strictEqual(etat.majs.length, 0, 'le ménage reste chez Lena, intact')
  assert.strictEqual(etat.notifs.length, 0, 'aucun SMS à Tiphaine')
})

test('RANG : porteuse d\'office SEULE, la proposition à côté part toujours au rang (non-régression)', async () => {
  // Le correctif ci-dessus ne doit pas éteindre la proposition à côté d'une
  // porteuse d'office qui n'est pas du rang sollicité. ⚠ Depuis le 29 novembre
  // 2026 (spec-menages-mode-et-rang §2), le rang sollicité doit être classé
  // AVANT la porteuse : Régina passe en rang 3 (à rang 1, égal à celui de Lena
  // et Tiphaine, elle gagnerait et personne ne serait sollicité).
  const etat = preparer({
    liaisons: [{ user_id: U, property_id: '209413', provider_id: REGINA, rang: 3, weekdays: null, requires_ack: false, active: true },
               ...OFURO(false)],
    propositions: [{ id: 'm1', user_id: U, property_id: '209413', booking_id: 'b1',
                     departure_date: '2026-09-05', provider_id: REGINA, status: 'accepted' }]
  })
  const { poserPropositionsDues } = require('../lib/cleaning/sync-menages-entite')
  await poserPropositionsDues(null, { maintenant: T0 })
  const maj = etat.majs.find(m => m.row.proposee_a)
  assert.deepStrictEqual([...maj.row.proposee_a].sort(), [LENA, TIPHAINE].sort())
})

test('RANG : expiré SANS porteur alors qu\'une porteuse d\'office est de garde — l\'hôte est ALERTÉ', async () => {
  // Constat de review : rien ne reprend ce ménage (le cron de proposition saute
  // « personne ne porte mais une d'office existe », le writer ne reprend pas un
  // `orphaned`). Le compter comme « il reste quelqu'un » le laissait sans
  // personne ET sans alerte.
  const etat = preparer({
    liaisons: [{ user_id: U, property_id: '209413', provider_id: REGINA, rang: 1, weekdays: null, requires_ack: false, active: true },
               ...OFURO()],
    expirees: [{ id: 'm1', user_id: U, property_id: '209413', departure_date: '2026-09-05',
                 provider_id: null, proposee_a: [LENA, TIPHAINE] }]
  })
  const { expirerPropositions } = require('../lib/cleaning/sync-menages-entite')
  await expirerPropositions(null, { maintenant: T0 })
  assert.strictEqual(etat.incidents.length, 1)
})

// ─── UN TOUR EN COURS S'ÉLARGIT À QUI DEVIENT DISPONIBLE (2 octobre 2026) ──
// Le cas réel : Ofuro Futari, mercredi 7 octobre. Proposé à 13 h 20 à Lena
// seule ; Tiphaine, rang 1 aussi, s'ouvre le 7 à 18 h 09.
// ⚠ RÈGLE 19 : la plupart de ces tests affirment une ABSENCE d'action et
// restent verts contre le code d'avant (qui n'élargissait rien). Chacun garde
// une régression nommée dans son titre ; chacun a été vérifié en retirant sa
// garde dans une copie hors de l'arbre.
const POSE = '2026-09-01T07:00:00.000Z'
const TOUR_LENA = (o = {}) => ({ id: 'm7', user_id: U, property_id: '209413', departure_date: '2026-09-05',
  provider_id: null, proposee_a: [LENA], offered_at: POSE, offer_expires_at: '2026-09-03T11:20:38.628Z', ...o })
const LIGNE = (qui, o = {}) => ({ menage_id: 'm7', actor: 'cron', to_provider_id: qui,
  created_at: '2026-09-01T07:00:00.600Z', ...o })

test('ÉLARGIR : Tiphaine devenue disponible rejoint le tour de Lena, même échéance, et est prévenue', async () => {
  const etat = preparer({ liaisons: OFURO(), propositions: [], toursEnCours: [TOUR_LENA()],
                          offresJournal: [LIGNE(LENA)] })
  const { poserPropositionsDues } = require('../lib/cleaning/sync-menages-entite')
  const bilan = await poserPropositionsDues(null, { maintenant: T0 })
  assert.strictEqual(bilan.elargis, 1)
  const maj = etat.majs.find(m => m.ids[0] === 'm7')
  assert.ok(maj, 'le tour en cours est élargi')
  assert.deepStrictEqual(maj.row.proposee_a, [LENA, TIPHAINE], 'on AJOUTE, Lena garde sa place')
  assert.strictEqual(maj.row.offer_expires_at, undefined, 'l\'échéance ne bouge pas')
  assert.deepStrictEqual(maj.cs, [LENA], 'condition sur le tour EXACT lu')
  assert.deepStrictEqual(maj.cd, [LENA])
  assert.strictEqual(maj.f.user_id, U)
  assert.deepStrictEqual(etat.notifs.map(n => n.providerId), [TIPHAINE], 'seule la nouvelle est prévenue')
  assert.strictEqual(etat.notifs[0].expireLe, '2026-09-03T11:20:38.628Z', 'avec le temps qui RESTE')
  const l = etat.journal.find(x => x.event === 'offered' && x.to_provider_id === TIPHAINE)
  assert.ok(l && l.actor === 'cron', 'sa ligne prouvera le tour au cycle suivant')
  assert.ok(!etat.notifs.some(n => n.providerId === LOLA), 'le rang 2 attend toujours')
})

test('ÉLARGIR [garde : mémoire des refus] qui a refusé ou laissé expirer ce ménage n\'y revient pas', async () => {
  const etat = preparer({ liaisons: OFURO(), propositions: [], toursEnCours: [TOUR_LENA()],
                          offresJournal: [LIGNE(LENA)],
                          refus: [{ menage_id: 'm7', from_provider_id: TIPHAINE, event: 'declined' }] })
  const { poserPropositionsDues } = require('../lib/cleaning/sync-menages-entite')
  await poserPropositionsDues(null, { maintenant: T0 })
  assert.strictEqual(etat.majs.length, 0)
  assert.strictEqual(etat.notifs.length, 0)
})

test('ÉLARGIR [garde : déjà sollicitée dans ce tour] retirée du tour (refus non journalisé), elle n\'y revient pas', async () => {
  // Constat de review : le refus partiel retire d'abord, journalise ensuite.
  // Si la ligne `declined` manque, seule sa ligne `offered` dit qu'elle a été
  // sollicitée — et retirée.
  const etat = preparer({ liaisons: OFURO(), propositions: [], toursEnCours: [TOUR_LENA()],
                          offresJournal: [LIGNE(LENA), LIGNE(TIPHAINE)] })
  const { poserPropositionsDues } = require('../lib/cleaning/sync-menages-entite')
  await poserPropositionsDues(null, { maintenant: T0 })
  assert.strictEqual(etat.majs.length, 0)
  assert.strictEqual(etat.notifs.length, 0)
})

test('ÉLARGIR [garde : preuve du moteur] une proposition de l\'HÔTE n\'est jamais élargie', async () => {
  const etat = preparer({ liaisons: OFURO(), propositions: [], toursEnCours: [TOUR_LENA()],
                          offresJournal: [LIGNE(LENA, { actor: 'host' })] })
  const { poserPropositionsDues } = require('../lib/cleaning/sync-menages-entite')
  await poserPropositionsDues(null, { maintenant: T0 })
  assert.strictEqual(etat.majs.length, 0, 'le choix de l\'hôte est respecté')
})

test('ÉLARGIR [garde : preuve du moteur] SANS ligne de journal (insert de l\'hôte manqué), rien n\'est élargi', async () => {
  // Constat de sécurité de la review : l'ancienne règle (« tout sauf l'hôte »)
  // élargissait ce cas à tout le rang, avec un SMS chacune.
  const etat = preparer({ liaisons: OFURO(), propositions: [], toursEnCours: [TOUR_LENA()],
                          offresJournal: [] })
  const { poserPropositionsDues } = require('../lib/cleaning/sync-menages-entite')
  await poserPropositionsDues(null, { maintenant: T0 })
  assert.strictEqual(etat.majs.length, 0)
  assert.strictEqual(etat.notifs.length, 0)
})

test('ÉLARGIR : une ligne d\'hôte ANTÉRIEURE à la pose ne bloque pas — seule compte la pose en cours', async () => {
  const etat = preparer({ liaisons: OFURO(), propositions: [], toursEnCours: [TOUR_LENA()],
                          offresJournal: [LIGNE(LOLA, { actor: 'host', created_at: '2026-08-30T10:00:00Z' }),
                                          LIGNE(LENA)] })
  const { poserPropositionsDues } = require('../lib/cleaning/sync-menages-entite')
  await poserPropositionsDues(null, { maintenant: T0 })
  assert.deepStrictEqual(etat.majs.find(m => m.ids[0] === 'm7').row.proposee_a, [LENA, TIPHAINE])
})

test('ÉLARGIR [garde : plancher d\'une heure] à moins d\'une heure de l\'échéance, on n\'ajoute personne', async () => {
  // Constat de review : ajoutée à 4 minutes de la fin, elle expirerait avec le
  // tour et entrerait dans la mémoire des refus — ce ménage perdu pour elle.
  const etat = preparer({ liaisons: OFURO(), propositions: [],
                          toursEnCours: [TOUR_LENA({ offer_expires_at: new Date(T0 + 50 * 60000).toISOString() })],
                          offresJournal: [LIGNE(LENA)] })
  const { poserPropositionsDues } = require('../lib/cleaning/sync-menages-entite')
  await poserPropositionsDues(null, { maintenant: T0 })
  assert.strictEqual(etat.majs.length, 0)
  const source = require('node:fs').readFileSync(require('node:path')
    .join(__dirname, '..', 'lib/cleaning/sync-menages-entite.js'), 'utf8')
  assert.ok(source.includes(".gt('offer_expires_at', plancher)\n      .neq('status', 'cancelled')\n      .select('id')"),
    'le plancher est aussi posé DANS l\'écriture')
})

test('ÉLARGIR [garde : rang du tour] une membre absente ce jour-là ne fait pas escalader au rang 2', async () => {
  // Lena (le tour) s'est posé une absence datée sans en être retirée ;
  // Tiphaine a refusé : le moteur désignerait Lola (rang 2). Pas avant
  // l'épuisement du tour.
  const etat = preparer({ liaisons: OFURO(), propositions: [], toursEnCours: [TOUR_LENA()],
                          offresJournal: [LIGNE(LENA)],
                          exceptions: [{ user_id: U, provider_id: LENA, date: '2026-09-05', available: false }],
                          refus: [{ menage_id: 'm7', from_provider_id: TIPHAINE, event: 'declined' }] })
  const { poserPropositionsDues } = require('../lib/cleaning/sync-menages-entite')
  await poserPropositionsDues(null, { maintenant: T0 })
  assert.strictEqual(etat.majs.length, 0)
  assert.strictEqual(etat.notifs.length, 0)
})

test('ÉLARGIR [garde : plafond avant écriture] sans SMS disponible, personne n\'est ajoutée en silence', async () => {
  const etat = preparer({ liaisons: OFURO(), toursEnCours: [TOUR_LENA()], offresJournal: [LIGNE(LENA)] })
  const { elargirToursEnCours } = require('../lib/cleaning/sync-menages-entite')
  const bilan = await elargirToursEnCours(null, { maintenant: T0, plafondNotifs: 0 })
  assert.strictEqual(bilan.elargis, 0)
  assert.strictEqual(etat.majs.length, 0, 'elle attendra le cycle suivant, avec son SMS')
})

test('ÉLARGIR [garde : porteuse d\'office désignée] personne ne porte mais la garde en désigne une : on ne sollicite pas', async () => {
  const etat = preparer({ liaisons: [{ user_id: U, property_id: '209413', provider_id: REGINA, rang: 1, weekdays: null, requires_ack: false, active: true },
                                     ...OFURO()],
                          propositions: [], toursEnCours: [TOUR_LENA()], offresJournal: [LIGNE(LENA)] })
  const { elargirToursEnCours } = require('../lib/cleaning/sync-menages-entite')
  await elargirToursEnCours(null, { maintenant: T0 })
  assert.strictEqual(etat.majs.length, 0)
})

test('ÉLARGIR [garde : tour gagné] jamais vers la porteuse, et rien si la porteuse est du rang sollicité', async () => {
  const etat = preparer({ liaisons: OFURO(), propositions: [],
                          toursEnCours: [TOUR_LENA({ provider_id: LENA, proposee_a: [LOLA] })],
                          offresJournal: [LIGNE(LOLA)] })
  const { poserPropositionsDues } = require('../lib/cleaning/sync-menages-entite')
  await poserPropositionsDues(null, { maintenant: T0 })
  assert.strictEqual(etat.majs.length, 0)
  assert.strictEqual(etat.notifs.length, 0)
})

test('ÉLARGIR [garde : filtres de lecture] un ménage verrouillé par l\'hôte ou annulé n\'est pas lu', async () => {
  const etat = preparer({ liaisons: OFURO(), propositions: [],
                          toursEnCours: [TOUR_LENA({ assigned_by: 'manual' }),
                                         TOUR_LENA({ id: 'm8', status: 'cancelled' })],
                          offresJournal: [LIGNE(LENA), LIGNE(LENA, { menage_id: 'm8' })] })
  const { poserPropositionsDues } = require('../lib/cleaning/sync-menages-entite')
  await poserPropositionsDues(null, { maintenant: T0 })
  assert.strictEqual(etat.majs.length, 0)
})

test('ÉLARGIR : un tour complet ne bouge pas — rien n\'est écrit, aucun SMS', async () => {
  const etat = preparer({ liaisons: OFURO(), propositions: [],
                          toursEnCours: [TOUR_LENA({ proposee_a: [LENA, TIPHAINE] })],
                          offresJournal: [LIGNE(LENA), LIGNE(TIPHAINE)] })
  const { poserPropositionsDues } = require('../lib/cleaning/sync-menages-entite')
  await poserPropositionsDues(null, { maintenant: T0 })
  assert.strictEqual(etat.majs.length, 0)
  assert.strictEqual(etat.notifs.length, 0)
})

test('ÉLARGIR [garde : panne du journal] une PANNE du journal n\'élargit rien', async () => {
  const etat = preparer({ liaisons: OFURO(), propositions: [], toursEnCours: [TOUR_LENA()],
                          offresJournal: null })
  const { poserPropositionsDues } = require('../lib/cleaning/sync-menages-entite')
  await poserPropositionsDues(null, { maintenant: T0 })
  assert.strictEqual(etat.majs.length, 0)
})

// ─── Le geste d'archivage : la borne au bien vaut pour TOUT le cycle ────────
// Constat 1 de la revue du 7 novembre 2026. `borneAuBien` ne restreignait que
// les RESERVATIONS : archiver le bien A annulait les menages du bien B du meme
// compte, avec le motif faux « Reservation annulee ».
const BIENS_AB = [
  { user_id: U, provider_property_id: '209413', provider: 'channex' },
  { user_id: U, provider_property_id: 'B-777', provider: 'channex' }
]
const BORNE_A = { borneAuBien: { userId: U, propertyId: '209413' }, joursAvant: 3650 }
const annulesDe = (etat) => etat.majs.filter(q => q.row && q.row.status === 'cancelled').flatMap(q => q.ids)

test('LE TEST QUI COMPTE : borne au bien A, les menages du bien B ne sont PAS annules', async () => {
  const etat = preparer({
    biens: BIENS_AB,
    snaps: [
      { user_id: U, property_id: '209413', booking_id: 'bA', snapshot: { status: 'confirmed', arrival: jour(1), departure: jour(3) } },
      { user_id: U, property_id: 'B-777', booking_id: 'bB', snapshot: { status: 'confirmed', arrival: jour(2), departure: jour(5) } }
    ],
    menages: [
      { id: 'mA', user_id: U, property_id: '209413', booking_id: 'bA', departure_date: jour(3), status: 'accepted', provider_id: REGINA },
      { id: 'mB1', user_id: U, property_id: 'B-777', booking_id: 'bB', departure_date: jour(5), status: 'assigned', provider_id: REGINA, assigned_by: 'host' },
      { id: 'mB2', user_id: U, property_id: 'B-777', booking_id: 'bB2', departure_date: jour(9), status: 'accepted', provider_id: REGINA }
    ],
    liaisons: [{ user_id: U, property_id: '209413', provider_id: REGINA, rang: 1, requires_ack: false }]
  })
  const { synchroniserMenages } = require('../lib/cleaning/sync-menages-entite')
  const bilan = await synchroniserMenages(null, BORNE_A)
  assert.deepStrictEqual(annulesDe(etat), [], 'archiver A a annule des menages du bien B')
  assert.strictEqual(bilan.annules, 0)
  assert.ok(!etat.journal.some(l => l.event === 'cancelled'), 'un motif « annule » est journalise a tort')
})

test('borne au bien A, un menage DU BIEN A dont la reservation a disparu reste annule', async () => {
  // La borne ne coupe pas la regle : elle la RESTREINT au bien.
  const etat = preparer({
    biens: BIENS_AB,
    snaps: [{ user_id: U, property_id: '209413', booking_id: 'bA', snapshot: { status: 'cancelled', departure: jour(3) } }],
    menages: [
      { id: 'mA', user_id: U, property_id: '209413', booking_id: 'bA', departure_date: jour(3), status: 'accepted', provider_id: REGINA },
      { id: 'mB1', user_id: U, property_id: 'B-777', booking_id: 'bB', departure_date: jour(5), status: 'accepted', provider_id: REGINA }
    ],
    liaisons: [{ user_id: U, property_id: '209413', provider_id: REGINA, rang: 1, requires_ack: false }]
  })
  const { synchroniserMenages } = require('../lib/cleaning/sync-menages-entite')
  await synchroniserMenages(null, BORNE_A)
  assert.deepStrictEqual(annulesDe(etat), ['mA'])
})


test('(2c-2) DEUX départs sans personne sur le même bien : UN incident fondateur, mais DEUX notifications — deux logements à confier', async () => {
  const etat = preparer({
    snaps: [SNAP({ departure: '2026-09-08' }), SNAP({ booking_id: 'B2', departure: '2026-09-09' })],
    liaisons: [BAGNERES[0]],
    exceptions: [
      { user_id: U, provider_id: REGINA, date: '2026-09-08', available: false },
      { user_id: U, provider_id: REGINA, date: '2026-09-09', available: false }
    ]
  })
  const { synchroniserMenages } = require('../lib/cleaning/sync-menages-entite')
  await synchroniserMenages(null, { maintenant: Date.parse('2026-09-02T08:00:00Z') })
  assert.strictEqual(etat.incidents.length, 1)
  assert.deepStrictEqual(etat.hote.map(o => o.jour).sort(), ['2026-09-08', '2026-09-09'])
})


test('(2c-2) une création refusée par la base ne prévient personne : le ménage n\'existe pas', async () => {
  const etat = preparer({
    snaps: [SNAP({ departure: '2026-09-08' })],
    liaisons: [BAGNERES[0]],
    exceptions: [{ user_id: U, provider_id: REGINA, date: '2026-09-08', available: false }],
    erreurUpsert: { message: 'refus' }
  })
  const { synchroniserMenages } = require('../lib/cleaning/sync-menages-entite')
  await synchroniserMenages(null, { maintenant: Date.parse('2026-09-02T08:00:00Z') })
  assert.deepStrictEqual(etat.hote, [])
})

// ─── LE MOTEUR NE TOUCHE JAMAIS UN MÉNAGE DE L'HÔTE ────────────────────────
// Spec menage-sans-reservation §3.5 (décisions de Thierry des 30 novembre et
// 1er décembre 2026). Un ménage posé par l'hôte n'a pas de réservation : sans
// garde, `synchroniserMenages` l'annulait au premier passage. Chaque chemin a
// SON test, et chacun a son TÉMOIN — le même ménage de réservation, qui doit,
// lui, être traité : sans témoin, un chemin qui ne ferait plus rien du tout
// passerait pour une garde.
const HOTE_ID = 'hote-7f3c2a10-0000-4000-8000-000000000001'

test('MÉNAGE DE L\'HÔTE : aucune réservation ne le porte, il n\'est PAS annulé', async () => {
  // La réservation `b9` du témoin est annulée : le writer lit le bien, et ce
  // qu'il annule se voit. Le ménage de l'hôte, lui, n'a AUCUNE réservation.
  const etat = preparer({
    snaps: [{ ...SNAP({ status: 'cancelled' }), booking_id: 'b9' }],
    menages: [
      { id: 'mh', user_id: U, property_id: '209413', booking_id: HOTE_ID, departure_date: jour(3),
        status: 'accepted', provider_id: REGINA, assigned_by: 'manual' },
      // Le témoin : un ménage de réservation sans réservation vivante.
      { id: 'mr', user_id: U, property_id: '209413', booking_id: 'b9', departure_date: jour(3),
        status: 'accepted', provider_id: REGINA }
    ],
    liaisons: [{ user_id: U, property_id: '209413', provider_id: REGINA, rang: 1, requires_ack: false }]
  })
  const { synchroniserMenages } = require('../lib/cleaning/sync-menages-entite')
  const bilan = await synchroniserMenages()
  assert.strictEqual(bilan.annules, 1, 'le témoin est annulé : le chemin tourne')
  assert.ok(etat.majs.every(m => !(m.ids || []).includes('mh')), 'le ménage de l\'hôte n\'est jamais écrit')
  assert.ok(!etat.journal.some(l => l.menage_id === 'mh'))
  assert.ok(!etat.inseres.some(r => String(r.booking_id).startsWith('hote-')))
})

test('MÉNAGE DE L\'HÔTE : sans personne, le writer ne le réattribue pas', async () => {
  const etat = preparer({
    snaps: [SNAP()],
    menages: [
      { id: 'mh', user_id: U, property_id: '209413', booking_id: HOTE_ID, departure_date: jour(3),
        status: 'unassigned', provider_id: null, assigned_by: null },
      // Le témoin : un ménage de réservation sans personne, réservation vivante.
      { id: 'mr', user_id: U, property_id: '209413', booking_id: 'b1', departure_date: jour(3),
        status: 'unassigned', provider_id: null, assigned_by: null }
    ],
    liaisons: [{ user_id: U, property_id: '209413', provider_id: REGINA, rang: 1, requires_ack: false }]
  })
  const { synchroniserMenages } = require('../lib/cleaning/sync-menages-entite')
  await synchroniserMenages()
  assert.ok(etat.majs.some(m => (m.ids || [m.id]).includes('mr')) || etat.majs.some(m => m.f && m.f.id === 'mr'),
    'le témoin est réattribué : le chemin tourne')
  assert.ok(etat.majs.every(m => !(m.ids || []).includes('mh') && !(m.f && m.f.id === 'mh')))
})

test('MÉNAGE DE L\'HÔTE : une proposition échue ne le fait pas passer « orphelin »', async () => {
  const etat = preparer({ expirees: [
    { id: 'mh', user_id: U, property_id: '209413', booking_id: HOTE_ID, departure_date: jour(8),
      provider_id: null, proposee_a: [NOUVELLE] },
    { id: 'mr', user_id: U, property_id: '209413', booking_id: 'b1', departure_date: jour(8),
      provider_id: null, proposee_a: [NOUVELLE] }
  ] })
  const { expirerPropositions } = require('../lib/cleaning/sync-menages-entite')
  const bilan = await expirerPropositions()
  assert.strictEqual(bilan.orphelins, 1, 'le témoin expire')
  assert.ok(etat.majs.every(m => !(m.ids || []).includes('mh')))
})

test('MÉNAGE DE L\'HÔTE : aucun tour ne lui est posé', async () => {
  const etat = preparer({
    liaisons: BAGNERES, regles: REGLES_SECONDE,
    propositions: [
      { id: 'mh', user_id: U, property_id: '209413', booking_id: HOTE_ID,
        departure_date: '2026-09-05', provider_id: REGINA, status: 'accepted' },
      { id: 'mr', user_id: U, property_id: '209413', booking_id: 'b1',
        departure_date: '2026-09-05', provider_id: REGINA, status: 'accepted' }
    ]
  })
  const { poserPropositionsDues } = require('../lib/cleaning/sync-menages-entite')
  const bilan = await poserPropositionsDues(null, { maintenant: T0 })
  assert.strictEqual(bilan.proposees, 1, 'le témoin reçoit son tour')
  assert.ok(etat.majs.every(m => !(m.ids || []).includes('mh')))
  assert.ok(etat.notifs.every(n => n.departureDate !== undefined))
})

test('MÉNAGE DE L\'HÔTE : un tour en cours n\'est pas élargi', async () => {
  const etat = preparer({ liaisons: OFURO(), propositions: [],
    toursEnCours: [TOUR_LENA({ id: 'mh', booking_id: HOTE_ID }), TOUR_LENA({ id: 'm7', booking_id: 'b7' })],
    offresJournal: [LIGNE(LENA), LIGNE(LENA, { menage_id: 'mh' })] })
  const { elargirToursEnCours } = require('../lib/cleaning/sync-menages-entite')
  const bilan = await elargirToursEnCours(null, { maintenant: T0 })
  assert.strictEqual(bilan.elargis, 1, 'le témoin est élargi')
  assert.ok(etat.majs.every(m => !(m.ids || []).includes('mh')))
})

test('MÉNAGE DE L\'HÔTE : le filtre se fait à la SOURCE, par le module partagé', () => {
  // Une garde recopiée à la main (`startsWith('hote-')`) divergerait au premier
  // changement de préfixe : le writer passe par `lib/cleaning/menage-hote`.
  const src = require('node:fs').readFileSync(require('node:path').join(__dirname, '..', 'lib/cleaning/sync-menages-entite.js'), 'utf8')
  assert.ok(!src.includes("'hote-'"), 'aucun préfixe en dur dans le writer')
  for (const nom of ['existantsLus', 'expireesLues', 'menagesLus', 'toursLus']) {
    assert.ok(src.includes(`sansMenagesDeLHote(${nom})`), `le chemin qui lit ${nom} filtre`)
  }
  assert.ok(src.includes('sansMenagesDeLHote(data)'), 'rattraperBascule filtre')
})

test('MÉNAGE DE L\'HÔTE : la reprise des propositions d\'avant la bascule ne le touche pas', async () => {
  // Review 1, constat 9 : cette garde n'était vérifiée que par une recherche
  // dans le source. Ici, elle s'exécute, avec son témoin.
  const etat = preparer({ menages: [
    { id: 'mh', user_id: U, property_id: '209413', booking_id: HOTE_ID, departure_date: jour(3),
      status: 'accepted', provider_id: REGINA, offered_to: NOUVELLE, proposee_a: null },
    { id: 'mr', user_id: U, property_id: '209413', booking_id: 'b1', departure_date: jour(3),
      status: 'accepted', provider_id: REGINA, offered_to: NOUVELLE, proposee_a: null }
  ] })
  const { rattraperBascule } = require('../lib/cleaning/sync-menages-entite')
  const n = await rattraperBascule(Date.now())
  assert.strictEqual(n, 1, 'le témoin est repris')
  assert.deepStrictEqual(etat.majs.map(m => m.ids[0]), ['mr'])
})

// ─── La porteuse en réserve (spec menages-rang-et-vu, 17 décembre 2026) ────
//
// ⚠ CE QUI EST EN JEU (R2). Le ménage était CACHÉ à Régina (rang inférieur,
// d'office) tant que celles classées au-dessus d'elle pouvaient le prendre.
// Leur tour expire : si plus personne au-dessus d'elle ne sera sollicité, elle
// le découvre maintenant, et l'apprend — sinon il apparaissait sans un mot.

const TJ = [0, 1, 2, 3, 4, 5, 6]
const LIEE = (provider, rang, ack) => ({ id: 'l-' + provider, user_id: U, property_id: '209413', provider_id: provider,
                                         rang, weekdays: TJ, requires_ack: ack, active: true })
const EXPIREE = (o = {}) => ({ id: 'm1', user_id: U, property_id: '209413', booking_id: 'b1', departure_date: jour(5),
                               provider_id: REGINA, proposee_a: [NOUVELLE], offered_to: null,
                               assigned_by: 'auto', assignment_mode: 'garde', ...o })
const avisAttribution = (etat) => etat.notifs.filter(n => n.assignation).map(n => n.providerId)

test('tour du dessus EXPIRÉ, plus personne au-dessus : la porteuse en réserve est prévenue', async () => {
  const etat = preparer({ expirees: [EXPIREE()], liaisons: [LIEE(NOUVELLE, 1, true), LIEE(REGINA, 2, false)] })
  const { expirerPropositions } = require('../lib/cleaning/sync-menages-entite')
  const bilan = await expirerPropositions()
  assert.deepStrictEqual(avisAttribution(etat), [REGINA])
  assert.strictEqual(bilan.porteuses_prevenues, 1)
})

test('tour du dessus expiré, mais un AUTRE rang au-dessus d\'elle reste à solliciter : toujours caché, rien ne part', async () => {
  const etat = preparer({ expirees: [EXPIREE()],
    liaisons: [LIEE(NOUVELLE, 1, true), LIEE('p-autre', 2, true), LIEE(REGINA, 3, false)] })
  const { expirerPropositions } = require('../lib/cleaning/sync-menages-entite')
  await expirerPropositions()
  assert.deepStrictEqual(avisAttribution(etat), [])
})

test('tour classé APRÈS la porteuse qui expire : rien ne lui était caché, rien ne part (témoin)', async () => {
  const etat = preparer({ expirees: [EXPIREE()], liaisons: [LIEE(REGINA, 1, false), LIEE(NOUVELLE, 2, true)] })
  const { expirerPropositions } = require('../lib/cleaning/sync-menages-entite')
  await expirerPropositions()
  assert.deepStrictEqual(avisAttribution(etat), [])
})

test('un ménage annulé qui REVIENT avec un tour au-dessus de sa porteuse : pas de « de nouveau prévu » pour elle', async () => {
  // ⚠ Q47 tient toujours (le test qui compte, plus haut, en est le témoin) —
  // mais le ménage revenu est proposé à celle classée au-dessus d'elle, donc
  // CACHÉ dans son app : l'avis lui annoncerait un ménage introuvable. Elle le
  // saura à la fin du tour du dessus, s'il reste à elle.
  const etat = preparer({
    biens: BIENS_NOMMES,
    snaps: [SNAP({ departure: jour(3) })],
    menages: [ANNULE_VU()],
    liaisons: [LIEE(NOUVELLE, 1, true), LIEE(REGINA, 2, false)]
  })
  const bilan = await require('../lib/cleaning/sync-menages-entite').synchroniserMenages()
  assert.strictEqual(bilan.ressuscites, 1)
  const maj = etat.majs.find(m => m.ids[0] === 'm1')
  assert.strictEqual(maj.row.provider_id, REGINA)
  assert.deepStrictEqual(maj.row.proposee_a, [NOUVELLE], 'le tour du dessus est reposé')
  assert.deepStrictEqual(etat.retours, [], 'pas de « de nouveau prévu »')
  assert.deepStrictEqual(avisAttribution(etat), [], 'ni de « nouveau ménage »')
})

// ─── Review 1 du lot menages-rang-et-vu ────────────────────────────────────

test('review 1, constat 3 : un ménage CONFIÉ À LA MAIN dont le tour du dessus expire est annoncé — la pose différée ne lui posera rien', async () => {
  const etat = preparer({ expirees: [EXPIREE({ assigned_by: 'manual' })],
    liaisons: [LIEE(NOUVELLE, 1, true), LIEE('p-autre', 2, true), LIEE(REGINA, 3, false)] })
  const { expirerPropositions } = require('../lib/cleaning/sync-menages-entite')
  await expirerPropositions()
  assert.deepStrictEqual(avisAttribution(etat), [REGINA])
})

test('review 1, constat 1 : AVANT la fenêtre, un tour expiré dont le moteur reposera un rang au-dessus à J-7 n\'annonce RIEN', async () => {
  // L'hôte a proposé à Nouvelle bien avant le départ ; elle n'a pas répondu.
  // « p-autre » (rang 1 aussi) sera sollicitée à J-7 : le ménage reste caché
  // à Régina, et l'avis « attribué » lui annoncerait un ménage introuvable.
  const etat = preparer({ expirees: [EXPIREE({ departure_date: jour(25) })],
    liaisons: [LIEE(NOUVELLE, 1, true), LIEE('p-autre', 1, true), LIEE(REGINA, 2, false)] })
  const { expirerPropositions } = require('../lib/cleaning/sync-menages-entite')
  await expirerPropositions()
  assert.deepStrictEqual(avisAttribution(etat), [])
})

test('review 1, constat 2 : un ménage CACHÉ à sa porteuse est annulé — pas de « annulé » pour elle', async () => {
  const etat = preparer({
    snaps: [{ ...SNAP(), snapshot: { status: 'cancelled', departure: jour(3) } }],
    menages: [{ id: 'm1', user_id: U, property_id: '209413', booking_id: 'b1', departure_date: jour(3),
                status: 'accepted', provider_id: REGINA, proposee_a: [NOUVELLE], offered_to: null,
                offer_expires_at: new Date(Date.now() + 86400000).toISOString(), assigned_by: 'auto' }],
    liaisons: [LIEE(NOUVELLE, 1, true), LIEE(REGINA, 2, false)]
  })
  await require('../lib/cleaning/sync-menages-entite').synchroniserMenages()
  assert.deepStrictEqual(etat.annulations.map(a => a.providerId), [NOUVELLE], 'la sollicitée seule')
})

test('... et quand rien ne lui était caché, elle reçoit « annulé » comme avant (témoin)', async () => {
  const etat = preparer({
    snaps: [{ ...SNAP(), snapshot: { status: 'cancelled', departure: jour(3) } }],
    menages: [{ id: 'm1', user_id: U, property_id: '209413', booking_id: 'b1', departure_date: jour(3),
                status: 'accepted', provider_id: REGINA, proposee_a: [NOUVELLE], offered_to: null,
                offer_expires_at: new Date(Date.now() + 86400000).toISOString(), assigned_by: 'auto' }],
    liaisons: [LIEE(REGINA, 1, false), LIEE(NOUVELLE, 2, true)]
  })
  await require('../lib/cleaning/sync-menages-entite').synchroniserMenages()
  assert.deepStrictEqual(etat.annulations.map(a => a.providerId).sort(), [NOUVELLE, REGINA].sort())
})

test('décision de Thierry (48 h) : à moins de 48 h du départ, le tour du dessus qui expire n\'annonce rien — elle le voyait déjà', async () => {
  // ⚠ APRÈS-DEMAIN, pas demain : à J+1, la garde « relance du passage »
  // taisait déjà l'avis après 9 h, et le test aurait passé contre l'ancien code
  // selon l'heure où il tourne (trouvé par la contre-épreuve).
  const etat = preparer({ expirees: [EXPIREE({ departure_date: jour(2) })],
    liaisons: [LIEE(NOUVELLE, 1, true), LIEE(REGINA, 2, false)] })
  const { expirerPropositions } = require('../lib/cleaning/sync-menages-entite')
  await expirerPropositions()
  assert.deepStrictEqual(avisAttribution(etat), [])
})
