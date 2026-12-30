// tests/menages-rang-et-vu.test.js
// Lot menages-rang-et-vu (docs/specs/spec-menages-rang-et-vu.md), décisions de
// Thierry du 17 décembre 2026 :
//   - « elle le voit quand il n'est pas pris par les personnes du rang
//     au-dessus d'elle » — la porteuse en réserve ne voit pas un ménage que
//     celles classées au-dessus peuvent encore prendre ;
//   - elle le voit, et reçoit sa notification, à la fin du tour sans preneuse ;
//   - sur le planning de l'hôte, « une petite encoche comme celle qui est
//     utilisée pour Vu, avec la légende au survol ».
//
// ⚠ LE CAS RÉEL : Ofuro Futari, départ du 18 décembre 2026. Sophia porte
// d'office (rang 2), Tiphaine et Lena (rang 1, avec validation) sont sollicitées.
// Les fixtures en reprennent la forme.

process.env.SUPABASE_URL = process.env.SUPABASE_URL || 'http://localhost:54321'
process.env.SUPABASE_SERVICE_KEY = process.env.SUPABASE_SERVICE_KEY || 'test-key'

const test = require('node:test')
const assert = require('node:assert')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')
const Module = require('node:module')
const { pathToFileURL } = require('node:url')

const regle = require('../lib/cleaning/cache-a-la-porteuse')

const U = 'compte-1', BIEN = 'ofuro'
const SOPHIA = 'p-sophia', TIPHAINE = 'p-tiphaine', LENA = 'p-lena', ANA = 'p-ana'
const TOUS_LES_JOURS = [0, 1, 2, 3, 4, 5, 6]
const LIAISON = (provider, rang, ack, o = {}) => ({
  id: 'l-' + provider, user_id: U, property_id: BIEN, provider_id: provider, rang,
  weekdays: TOUS_LES_JOURS, requires_ack: ack, active: true, ...o })
// Sophia d'office en rang 2, Tiphaine et Lena à valider en rang 1.
const LIAISONS = [LIAISON(TIPHAINE, 1, true), LIAISON(LENA, 1, true), LIAISON(SOPHIA, 2, false)]

// ⚠ LE TEMPS EST INJECTÉ, donc les dates sont FIGÉES (règle du dépôt).
const MAINTENANT = Date.parse('2026-12-17T14:00:00Z')        // 15 h à Paris
const DANS_LA_FENETRE = '2026-12-20'
const AVANT_LA_FENETRE = '2027-01-20'

const MENAGE = (o = {}) => ({ user_id: U, property_id: BIEN, booking_id: 'b1',
  departure_date: DANS_LA_FENETRE, provider_id: SOPHIA, proposee_a: null, offered_to: null,
  assigned_by: 'auto', status: 'accepted', ...o })
const bienDuMoteur = (liaisons = LIAISONS) => ({ userId: U, propertyId: BIEN, liaisons,
  regles: new Map(), exceptions: new Map(), conges: new Map() })

// ─── 1. La règle, cas par cas (spec §2) ─────────────────────────────────────

test('proposé à Tiphaine et Lena, classées au-dessus de Sophia, départ dans 3 jours → caché à Sophia', () => {
  assert.strictEqual(regle.cacheALaPorteuse(MENAGE({ proposee_a: [TIPHAINE, LENA] }),
    { liaisons: LIAISONS, maintenant: MAINTENANT }), true)
})

test('LE CAS RÉEL, à MOINS DE 48 H (départ demain) : jamais caché — décision de Thierry', () => {
  // « ok pour les ménages de moins de 48h » : une proposition peut courir
  // jusqu'à minuit le jour du départ ; cachée jusque-là, Sophia le
  // découvrirait trop tard pour le faire. Même borne que l'alerte « Pas vu » :
  // aujourd'hui, demain, après-demain.
  for (const depart of ['2026-12-17', '2026-12-18', '2026-12-19']) {
    assert.strictEqual(regle.cacheALaPorteuse(MENAGE({ departure_date: depart, proposee_a: [TIPHAINE, LENA] }),
      { liaisons: LIAISONS, maintenant: MAINTENANT }), false, depart)
  }
  assert.strictEqual(regle.departImminent('2026-12-20', MAINTENANT), false, 'J+3 n\'est plus imminent')
})

test('le tour vise une personne de MÊME rang, en dessous, ou sans liaison → visible', () => {
  const avecAna = (rang) => [...LIAISONS, LIAISON(ANA, rang, true)]
  for (const [quoi, liaisons, tour] of [
    ['même rang', avecAna(2), [ANA]],
    ['en dessous', avecAna(3), [ANA]],
    ['sans liaison', LIAISONS, ['p-inconnue']],
    ['un au-dessus et un en dessous', avecAna(3), [TIPHAINE, ANA]]
  ]) {
    assert.strictEqual(regle.cacheALaPorteuse(MENAGE({ proposee_a: tour }),
      { liaisons, maintenant: MAINTENANT }), false, quoi)
  }
})

test('sans liaisons lues (panne), rien n\'est caché : on retombe sur l\'affichage d\'avant', () => {
  assert.strictEqual(regle.cacheALaPorteuse(MENAGE({ proposee_a: [TIPHAINE] }),
    { liaisons: null, maintenant: MAINTENANT }), false)
})

test('un ménage de l\'hôte, ou sans porteuse, n\'est jamais caché', () => {
  assert.strictEqual(regle.cacheALaPorteuse(MENAGE({ booking_id: 'hote-x', proposee_a: [TIPHAINE] }),
    { liaisons: LIAISONS, maintenant: MAINTENANT }), false)
  assert.strictEqual(regle.cacheALaPorteuse(MENAGE({ provider_id: null, proposee_a: [TIPHAINE] }),
    { liaisons: LIAISONS, maintenant: MAINTENANT }), false)
})

const poserait = (liaisons = LIAISONS, exclus = null) =>
  regle.tourQuePoseraitLeMoteur(bienDuMoteur(liaisons), AVANT_LA_FENETRE, { exclus, maintenant: MAINTENANT })

test('AVANT LA FENÊTRE : le tour du dessus n\'est pas parti, le vrai moteur le poserait → caché', () => {
  // ⚠ C'est la lecture retenue pour R1 (spec §1) : il apparaît UNE fois, à la
  // fin du tour du dessus, au lieu d'apparaître, disparaître à J-7 et revenir.
  const m = MENAGE({ departure_date: AVANT_LA_FENETRE })
  const choix = poserait()
  assert.strictEqual(choix.providerId, SOPHIA, 'le moteur la désigne bien porteuse')
  assert.deepStrictEqual([...choix.proposees].sort(), [LENA, TIPHAINE], 'et poserait le tour du dessus')
  assert.strictEqual(regle.cacheALaPorteuse(m, { liaisons: LIAISONS, choix, maintenant: MAINTENANT }), true)
})

test('avant la fenêtre, personne au-dessus n\'a à valider → visible', () => {
  const liaisons = [LIAISON(TIPHAINE, 1, false), LIAISON(SOPHIA, 2, false)]
  const choix = poserait(liaisons)
  const m = MENAGE({ provider_id: choix.providerId, departure_date: AVANT_LA_FENETRE })
  assert.strictEqual(regle.cacheALaPorteuse(m, { liaisons, choix, maintenant: MAINTENANT }), false)
})

test('review 1, constat 6 : une personne au-dessus SANS jours réglés ne sera jamais sollicitée → visible', () => {
  const liaisons = [LIAISON(TIPHAINE, 1, true, { weekdays: null }), LIAISON(SOPHIA, 2, false)]
  const choix = poserait(liaisons)
  assert.strictEqual(regle.cacheALaPorteuse(MENAGE({ departure_date: AVANT_LA_FENETRE }),
    { liaisons, choix, maintenant: MAINTENANT }), false)
})

test('review 1, constat 1 : tout le dessus a déjà refusé (mémoire des refus) → visible', () => {
  const choix = poserait(LIAISONS, new Set([TIPHAINE, LENA]))
  assert.strictEqual(regle.cacheALaPorteuse(MENAGE({ departure_date: AVANT_LA_FENETRE }),
    { liaisons: LIAISONS, choix, maintenant: MAINTENANT }), false)
})

test('review 1, constat 5 : un tour ÉCHU ne cache plus, même si le cron ne l\'a pas encore effacé', () => {
  const echu = MENAGE({ proposee_a: [TIPHAINE, LENA], offer_expires_at: new Date(MAINTENANT - 60000).toISOString() })
  assert.strictEqual(regle.cacheALaPorteuse(echu, { liaisons: LIAISONS, maintenant: MAINTENANT }), false)
  const vivant = MENAGE({ proposee_a: [TIPHAINE, LENA], offer_expires_at: new Date(MAINTENANT + 60000).toISOString() })
  assert.strictEqual(regle.cacheALaPorteuse(vivant, { liaisons: LIAISONS, maintenant: MAINTENANT }), true)
})

test('avant la fenêtre : confié À LA MAIN, ou moteur qui désigne une autre porteuse → visible', () => {
  const choix = poserait()
  assert.strictEqual(regle.cacheALaPorteuse(
    MENAGE({ departure_date: AVANT_LA_FENETRE, assigned_by: 'manual' }),
    { liaisons: LIAISONS, choix, maintenant: MAINTENANT }), false, 'l\'hôte l\'a choisie')
  assert.strictEqual(regle.cacheALaPorteuse(
    MENAGE({ departure_date: AVANT_LA_FENETRE, provider_id: ANA }),
    { liaisons: LIAISONS, choix, maintenant: MAINTENANT }), false, 'le moteur parle d\'une autre')
  assert.strictEqual(regle.cacheALaPorteuse(
    MENAGE({ departure_date: AVANT_LA_FENETRE }),
    { liaisons: LIAISONS, choix: null, maintenant: MAINTENANT }), false, 'sans décision du moteur')
})

test('DANS la fenêtre sans tour en base : la base dit la vérité → visible', () => {
  const choix = regle.tourQuePoseraitLeMoteur(bienDuMoteur(), DANS_LA_FENETRE, { maintenant: MAINTENANT })
  assert.strictEqual(regle.cacheALaPorteuse(MENAGE(), { liaisons: LIAISONS, choix, maintenant: MAINTENANT }), false)
})

// ─── 2. La règle sur des lignes de la base : ce qu'elle lit ────────────────

function fauxClient ({ liaisons = LIAISONS, erreurLiaisons = null } = {}) {
  const lectures = []
  return {
    lectures,
    from (table) {
      lectures.push(table)
      const rep = () => {
        if (table === 'property_cleaning_providers') return { data: erreurLiaisons ? null : liaisons, error: erreurLiaisons }
        return { data: [], error: null }
      }
      const chain = {
        select () { return chain }, eq () { return chain }, in () { return chain },
        gte () { return chain }, lte () { return chain }, order () { return chain },
        range (from) { return Promise.resolve(from === 0 ? rep() : { data: [], error: null }) },
        then (ok, ko) { return Promise.resolve(rep()).then(ok, ko) }
      }
      return chain
    }
  }
}

test('lot : aucune porteuse → AUCUNE lecture (budget, spec §6.7)', async () => {
  const sb = fauxClient()
  const caches = await regle.cachesEnBase(sb, [MENAGE({ provider_id: null })], { maintenant: MAINTENANT })
  assert.strictEqual(caches.size, 0)
  assert.deepStrictEqual(sb.lectures, [])
})

test('lot : un tour en cours → UNE lecture (les liaisons), et le ménage caché est rendu', async () => {
  const sb = fauxClient()
  const m = MENAGE({ proposee_a: [TIPHAINE, LENA] })
  const caches = await regle.cachesEnBase(sb, [m, MENAGE({ booking_id: 'b2' })], { maintenant: MAINTENANT })
  assert.ok(caches.has(m))
  assert.strictEqual(caches.size, 1)
  assert.deepStrictEqual(sb.lectures, ['property_cleaning_providers'])
})

test('lot : avant la fenêtre avec quelqu\'un au-dessus à valider → disponibilités et refus sont lus, et il est caché', async () => {
  const sb = fauxClient()
  const m = MENAGE({ id: 'm1', departure_date: AVANT_LA_FENETRE })
  const caches = await regle.cachesEnBase(sb, [m], { maintenant: MAINTENANT })
  assert.ok(caches.has(m))
  assert.deepStrictEqual(sb.lectures, ['property_cleaning_providers', 'provider_availability_rules',
    'provider_availability_exceptions', 'conges_plages', 'menage_assignment_log'])
})

test('lot : avant la fenêtre SANS personne au-dessus à valider → pas de lecture des disponibilités', async () => {
  const sb = fauxClient({ liaisons: [LIAISON(TIPHAINE, 1, false), LIAISON(SOPHIA, 2, false)] })
  const caches = await regle.cachesEnBase(sb, [MENAGE({ departure_date: AVANT_LA_FENETRE })], { maintenant: MAINTENANT })
  assert.strictEqual(caches.size, 0)
  assert.deepStrictEqual(sb.lectures, ['property_cleaning_providers'])
})

test('lot : une panne de lecture des liaisons ne cache RIEN, et se dit', async () => {
  const sb = fauxClient({ erreurLiaisons: { message: 'panne' } })
  let dite = null
  const caches = await regle.cachesEnBase(sb, [MENAGE({ proposee_a: [TIPHAINE] })],
    { maintenant: MAINTENANT, onErreur: e => { dite = e } })
  assert.strictEqual(caches.size, 0)
  assert.ok(dite, 'l\'appelant apprend la panne')
})

// ─── 3. L'avis de fin de tour (R2) ─────────────────────────────────────────

// La ligne relue (`ligne`), les liaisons du bien, et rien d'autre.
function clientAnnonce ({ ligne, erreurLecture = null }) {
  return { from (table) {
    const rep = () => table === 'property_cleaning_providers' ? { data: LIAISONS, error: null } : { data: [], error: null }
    const chain = {
      select () { return chain }, eq () { return chain }, in () { return chain },
      gte () { return chain }, lte () { return chain }, order () { return chain },
      range (from) { return Promise.resolve(from === 0 ? rep() : { data: [], error: null }) },
      maybeSingle () { return Promise.resolve(erreurLecture ? { data: null, error: erreurLecture } : { data: ligne, error: null }) },
      then (ok, ko) { return Promise.resolve(rep()).then(ok, ko) }
    }
    return chain
  } }
}
const LIGNE = (o = {}) => ({ id: 'm1', provider_id: SOPHIA, status: 'accepted', proposee_a: null, offered_to: null,
  offer_expires_at: null, assigned_by: 'auto', assignment_mode: 'garde', vu_le: null, vu_par: null,
  relance_vu_j0_le: null, relance_vu_j1_le: null, ...o })
const annonce = async ({ depart, ligne = LIGNE(), erreurLecture = null, maintenant = MAINTENANT }) => {
  const envois = []
  const r = await regle.annoncerALaPorteuse(clientAnnonce({ ligne, erreurLecture }), {
    userId: U, propertyId: BIEN, bookingId: 'b1', departureDate: depart, providerId: SOPHIA,
    propertyName: 'Ofuro Futari', lien: 'https://x/apps/menages/public', maintenant
  }, { notifier: async (o) => { envois.push(o); return { sms: true } } })
  return { r, envois }
}

test('fin de tour, départ dans 3 jours : la porteuse reçoit « un ménage vous a été attribué »', async () => {
  const { r, envois } = await annonce({ depart: DANS_LA_FENETRE })
  assert.strictEqual(r.envoye, true)
  assert.deepStrictEqual(envois.map(o => [o.providerId, o.departureDate, o.propertyName]),
    [[SOPHIA, DANS_LA_FENETRE, 'Ofuro Futari']])
})

test('départ DEMAIN après 9 h, pas encore vu, relance pas encore partie : la relance du passage s\'en charge', async () => {
  const { r, envois } = await annonce({ depart: '2026-12-18' })
  assert.strictEqual(r.motif, 'relance')
  assert.deepStrictEqual(envois, [])
})

test('review 1, constat 4 : départ demain, mais la relance de la veille est DÉJÀ partie → l\'avis part', async () => {
  const { r, envois } = await annonce({ depart: '2026-12-18',
    ligne: LIGNE({ relance_vu_j1_le: '2026-12-17T08:05:00Z' }) })
  assert.strictEqual(r.envoye, true)
  assert.strictEqual(envois.length, 1)
})

test('LE CAS RÉEL : départ demain, mais déjà VU par elle avant d\'être caché → l\'avis part (la relance ne viendrait pas)', async () => {
  const { r, envois } = await annonce({ depart: '2026-12-18',
    ligne: LIGNE({ vu_le: '2026-12-17T11:07:35Z', vu_par: SOPHIA }) })
  assert.strictEqual(r.envoye, true)
  assert.strictEqual(envois.length, 1)
})

test('review 1, constat 1 : la ligne relue est ENCORE cachée → rien ne part', async () => {
  // Avant la fenêtre, Tiphaine et Lena seront sollicitées à J-7 ; ou un tour
  // au-dessus court encore.
  const avant = await annonce({ depart: AVANT_LA_FENETRE })
  assert.strictEqual(avant.r.motif, 'encore_cache')
  const tour = await annonce({ depart: DANS_LA_FENETRE, ligne: LIGNE({ proposee_a: [LENA],
    offer_expires_at: new Date(MAINTENANT + 3600000).toISOString() }) })
  assert.strictEqual(tour.r.motif, 'encore_cache')
  assert.deepStrictEqual([...avant.envois, ...tour.envois], [])
})

test('review 1, constat 7 : une relecture en panne ne prévient pas', async () => {
  const { r, envois } = await annonce({ depart: DANS_LA_FENETRE, erreurLecture: { message: 'panne' } })
  assert.strictEqual(r.motif, 'lecture')
  assert.deepStrictEqual(envois, [])
})

test('le ménage a changé de main, a été annulé, ou son départ est passé : rien ne part', async () => {
  const autre = await annonce({ depart: DANS_LA_FENETRE, ligne: LIGNE({ provider_id: TIPHAINE }) })
  assert.strictEqual(autre.r.motif, 'autre_porteuse')
  const annule = await annonce({ depart: DANS_LA_FENETRE, ligne: LIGNE({ status: 'cancelled' }) })
  assert.strictEqual(annule.r.motif, 'introuvable')
  const passe = await annonce({ depart: '2026-12-16' })
  assert.strictEqual(passe.r.motif, 'passe')
  assert.deepStrictEqual([...autre.envois, ...annule.envois, ...passe.envois], [])
})

// ─── 4. Sa liste (api/menages-public.js) ───────────────────────────────────

const TOKEN = 'sophia-x'
const jourRelatif = (n) => {
  const d = new Date(); d.setHours(12, 0, 0, 0); d.setDate(d.getDate() + n)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}
// ⚠ DATES RELATIVES ICI : l'endpoint lit l'horloge réelle (règle du dépôt).
const DEP_1 = jourRelatif(1), DEP_4 = jourRelatif(4), DEP_5 = jourRelatif(5), DEP_30 = jourRelatif(30)
const SNAPS = [
  { booking_id: 'b1', property_id: BIEN,
    snapshot: { status: 'confirmed', arrival: jourRelatif(2), departure: DEP_4, firstName: 'Marine', lastName: 'De Oliveira', provider: 'channex' } },
  { booking_id: 'b4', property_id: BIEN,
    snapshot: { status: 'confirmed', arrival: jourRelatif(0), departure: DEP_1, firstName: 'Nina', lastName: 'Roux', provider: 'channex' } },
  { booking_id: 'b2', property_id: BIEN,
    snapshot: { status: 'confirmed', arrival: jourRelatif(3), departure: DEP_5, firstName: 'Paul', lastName: 'Durand', provider: 'channex' } },
  { booking_id: 'b3', property_id: BIEN,
    snapshot: { status: 'confirmed', arrival: jourRelatif(28), departure: DEP_30, firstName: 'Léa', lastName: 'Morel', provider: 'channex' } }
]

function preparerListe ({ menages, liaisons = LIAISONS, erreurLiaisons = null, nomBien = 'Ofuro Futari' } = {}) {
  const lectures = []
  const client = {
    from (table) {
      const a = { table, f: {} }
      lectures.push(a)
      const rep = () => {
        if (table === 'properties') return { data: [{ provider_property_id: BIEN, name: nomBien, provider: 'channex' }], error: null }
        if (table === 'bookings_snapshot') return { data: SNAPS, error: null }
        if (table === 'property_cleaning_providers') return { data: erreurLiaisons ? null : liaisons, error: erreurLiaisons }
        if (table === 'menages') {
          // ⚠ Le `.or()` est HONORÉ : ce qu'elle porte, et ce qu'on lui propose.
          const termes = String(a.or || '').split(',').filter(Boolean)
          return { data: menages.filter(m => !termes.length || termes.some(t => {
            const [col, op, val] = t.split('.')
            if (op === 'cs') return Array.isArray(m[col]) && m[col].includes(val.replace(/[{}]/g, ''))
            return String(m[col] ?? '') === val
          })), error: null }
        }
        return { data: [], error: null }
      }
      const chain = {
        select (c) { a.colonnes = c; return chain }, update () { return chain },
        eq (c, v) { a.f[c] = v; return chain }, neq () { return chain }, is () { return chain },
        or (e) { a.or = e; return chain }, in () { return chain }, gte () { return chain },
        lte () { return chain }, not () { return chain }, order () { return chain },
        limit () { return Promise.resolve(rep()) },
        range (from) { return Promise.resolve(from === 0 ? rep() : { data: [], error: null }) },
        maybeSingle () {
          if (table === 'public_tokens') {
            return Promise.resolve({ data: a.f.token === TOKEN
              ? { user_id: U, label: 'Sophia', property_ids: [BIEN], visibility_days: 30, ratio_periode: 'toujours' }
              : null, error: null })
          }
          if (table === 'profiles') {
            return Promise.resolve({ data: { id: SOPHIA, first_name: 'Sophia', active: true, access_mode: 'lien' }, error: null })
          }
          const r = rep(); return Promise.resolve({ data: (r.data || [])[0] || null, error: r.error })
        },
        then (ok, ko) { return Promise.resolve(rep()).then(ok, ko) }
      }
      return chain
    }
  }
  const abs = require.resolve(path.join(__dirname, '..', 'node_modules/@supabase/supabase-js'))
  const m = new Module(abs); m.exports = { createClient: () => client }; m.loaded = true
  require.cache[abs] = m
  for (const mod of ['../api/menages-public', '../lib/cron-property-status', '../lib/bookings-snapshot',
                     '../lib/stats-avis', '../lib/attribution-prestataire']) {
    try { delete require.cache[require.resolve(mod)] } catch {}
  }
  return lectures
}
function reponse () {
  const r = { code: null, body: null }
  r.status = c => { r.code = c; return r }
  r.json = b => { r.body = b; return r }
  r.setHeader = () => {}
  r.end = () => r
  return r
}
const lireSaListe = async () => {
  const res = reponse()
  await require('../api/menages-public')({ method: 'GET', query: { token: TOKEN }, headers: {} }, res)
  assert.strictEqual(res.code, null, `la lecture a échoué : ${JSON.stringify(res.body)}`)
  return res.body.bookings.map(b => String(b.id)).sort()
}
const SIEN = (booking, depart, o = {}) => MENAGE({ id: 'id-' + booking, booking_id: booking, departure_date: depart, ...o })

test('SA LISTE : le ménage proposé à Tiphaine et Lena en sort, l\'autre reste', async () => {
  preparerListe({ menages: [SIEN('b1', DEP_4, { proposee_a: [TIPHAINE, LENA] }), SIEN('b2', DEP_5)] })
  assert.deepStrictEqual(await lireSaListe(), ['b2'])
})

test('sa liste, À MOINS DE 48 H : le ménage proposé au-dessus RESTE (décision de Thierry)', async () => {
  preparerListe({ menages: [SIEN('b4', DEP_1, { proposee_a: [TIPHAINE, LENA] }), SIEN('b2', DEP_5)] })
  assert.deepStrictEqual(await lireSaListe(), ['b2', 'b4'])
})

test('sa liste : une proposition à quelqu\'un de même rang garde le ménage chez elle', async () => {
  preparerListe({ menages: [SIEN('b1', DEP_4, { proposee_a: [ANA] }), SIEN('b2', DEP_5)],
                  liaisons: [...LIAISONS, LIAISON(ANA, 2, true)] })
  assert.deepStrictEqual(await lireSaListe(), ['b1', 'b2'])
})

test('sa liste : une panne des liaisons ne fait rien disparaître', async () => {
  preparerListe({ menages: [SIEN('b1', DEP_4, { proposee_a: [TIPHAINE, LENA] }), SIEN('b2', DEP_5)],
                  erreurLiaisons: { message: 'panne' } })
  assert.deepStrictEqual(await lireSaListe(), ['b1', 'b2'])
})

test('sa liste : ce qu\'on LUI propose reste (elle n\'en est pas porteuse) — et sans porteuse, pas de lecture des liaisons', async () => {
  const lectures = preparerListe({ menages: [MENAGE({ booking_id: 'b1', departure_date: DEP_4,
    provider_id: TIPHAINE, proposee_a: [SOPHIA] })] })
  assert.deepStrictEqual(await lireSaListe(), ['b1'])
  // ⚠ UNE LECTURE DES LIAISONS EXISTE DEPUIS LE LOT 1 DES FICHES MÉNAGE, et
  // elle n'est pas celle de la règle : `biensConfies` lit SES liaisons actives
  // (provider_id = elle) pour la carte « Fiches des logements », une fois par
  // planning. On l'isole par sa forme exacte, et la règle des rangs, elle, ne
  // doit toujours rien lire.
  const liaisons = lectures.filter(a => a.table === 'property_cleaning_providers')
  const deLaFiche = (a) => a.colonnes === 'property_id' && a.f.provider_id === SOPHIA && a.f.active === true && a.f.user_id === U
  assert.strictEqual(liaisons.filter(deLaFiche).length, 1, 'la lecture des fiches, une fois')
  assert.ok(!liaisons.some(a => !deLaFiche(a)), 'aucune lecture des liaisons de plus')
})

// ─── Le champ `fiches` du planning (M1 iii et M2 de la re-review des fiches ménage) ───
const lireLePlanning = async () => {
  const res = reponse()
  await require('../api/menages-public')({ method: 'GET', query: { token: TOKEN }, headers: {} }, res)
  assert.strictEqual(res.code, null, `la lecture a échoué : ${JSON.stringify(res.body)}`)
  return res.body
}

test('le planning sert `fiches` : les logements CONFIÉS, id et nom SEULEMENT', async () => {
  preparerListe({ menages: [SIEN('b2', DEP_5)] })
  const corps = await lireLePlanning()
  assert.strictEqual(JSON.stringify(corps.fiches), JSON.stringify([{ id: BIEN, nom: 'Ofuro Futari' }]))
})

test('`fiches` : un logement confié au NOM VIDE y reste (sinon la PWA oublierait sa fiche à chaque chargement)', async () => {
  preparerListe({ menages: [SIEN('b2', DEP_5)], nomBien: '' })
  const corps = await lireLePlanning()
  assert.strictEqual(JSON.stringify(corps.fiches), JSON.stringify([{ id: BIEN, nom: '' }]))
})

test('`fiches` : sans liaison ni ménage à elle, la liste est VIDE — pas `null`', async () => {
  preparerListe({ menages: [], liaisons: [] })
  const corps = await lireLePlanning()
  assert.strictEqual(JSON.stringify(corps.fiches), '[]')
})

test('`fiches` : une panne de lecture rend `null` (la PWA garde ce qu’elle a) et ne casse pas le planning', async () => {
  preparerListe({ menages: [SIEN('b2', DEP_5)], erreurLiaisons: { message: 'timeout' } })
  const corps = await lireLePlanning()
  assert.strictEqual(corps.fiches, null)
  assert.deepStrictEqual(corps.bookings.map(b => String(b.id)), ['b2'])
})

test('sa liste, AVANT la fenêtre : un ménage dont le moteur posera le tour du dessus à J-7 n\'y est pas encore', async () => {
  preparerListe({ menages: [SIEN('b3', DEP_30), SIEN('b2', DEP_5)] })
  assert.deepStrictEqual(await lireSaListe(), ['b2'])
})

test('review 1, constat 8 : la lecture de ses ménages demande ce dont la règle a besoin', async () => {
  const lectures = preparerListe({ menages: [SIEN('b2', DEP_5)] })
  await lireSaListe()
  const lu = lectures.find(a => a.table === 'menages' && /departure_date/.test(String(a.colonnes || '')))
  for (const c of ['id', 'assigned_by', 'assignment_mode', 'offer_expires_at', 'proposee_a']) {
    assert.ok(new RegExp(`\\b${c}\\b`).test(lu.colonnes), `${c} absente de : ${lu.colonnes}`)
  }
})

// ─── 5. L'hôte ne l'accuse pas de « Pas vu » (R3) ──────────────────────────

test('nonVuPar : une porteuse à qui le ménage est caché n\'est pas « Pas vu »', async () => {
  const { nonVuPar } = await import(pathToFileURL(path.join(__dirname, '..', 'shared', 'menages-a-traiter.js')).href)
  const m = { porteur: { id: SOPHIA }, proposeesA: [{ id: TIPHAINE }, { id: LENA }], vuLe: null }
  assert.strictEqual(nonVuPar(m, SOPHIA, undefined), true, 'sans le drapeau, l\'alerte tient (témoin)')
  assert.strictEqual(nonVuPar({ ...m, cacheALaPorteuse: true }, SOPHIA, undefined), false)
})

// ─── 6. La coche « Vu » du planning (R4) ───────────────────────────────────

const PAGE = fs.readFileSync(path.join(__dirname, '..', 'pages', 'menages.html'), 'utf8')
function extraire (nom) {
  const debut = PAGE.indexOf(`function ${nom} (`)
  assert.notStrictEqual(debut, -1, `${nom} introuvable dans pages/menages.html`)
  let i = PAGE.indexOf('(', debut), par = 0
  for (; i < PAGE.length; i++) {
    if (PAGE[i] === '(') par++
    else if (PAGE[i] === ')') { par--; if (par === 0) { i++; break } }
  }
  let p = 0
  for (let j = PAGE.indexOf('{', i); j < PAGE.length; j++) {
    if (PAGE[j] === '{') p++
    else if (PAGE[j] === '}') { p--; if (p === 0) return PAGE.slice(debut, j + 1) }
  }
  throw new Error(`accolades non refermées pour ${nom}`)
}
function planning () {
  const ctx = {
    t: (k, v) => v ? `${k}${JSON.stringify(v)}` : k,
    heureIntl: v => `H(${v})`,
    icone: n => `<svg data-i="${n}"></svg>`,
    esc: s => String(s).replace(/"/g, '&quot;'),
    // ⚠ L'HORLOGE DU TEST, PAS CELLE DU CONTEXTE NEUF : `vm` donne ses propres
    // objets globaux, que la contre-épreuve à horloge décalée ne décale pas.
    // Le jour de Paris de la page et les dates relatives du test divergeaient
    // alors (trouvé à J+4).
    Date
  }
  vm.createContext(ctx)
  for (const f of ['jourDeParisCourant', 'etatPastille', 'nomOu', 'questionDuVu', 'etatVu', 'coucheVu']) {
    vm.runInContext(extraire(f), ctx)
  }
  return ctx
}
const AFAIRE = (o = {}) => ({ date: jourRelatif(2), porteur: { id: SOPHIA, prenom: 'Sophia' },
  fait: false, vuLe: '2026-12-17T11:07:35Z', ...o })

test('PLANNING : un ménage à faire VU porte la coche, et sa légende au survol', () => {
  const p = planning()
  const html = p.coucheVu(AFAIRE())
  assert.ok(html.includes('class="men-mk__vu"'), html)
  assert.ok(html.includes('data-i="i-check"'), 'la même encoche que « Vu »')
  assert.ok(html.includes('menages.vu_par_le'), 'la légende est au survol (title)')
  assert.ok(html.includes('Sophia'))
})

test('planning : pas vu → pas de coche, et l\'infobulle le dit en mots', () => {
  const p = planning()
  assert.strictEqual(p.coucheVu(AFAIRE({ vuLe: null })), '')
  assert.ok(p.etatVu(AFAIRE({ vuLe: null })).startsWith('menages.vu_pas_encore'))
})

test('planning : caché à sa porteuse → pas de coche, et l\'infobulle dit pourquoi', () => {
  const p = planning()
  const m = AFAIRE({ vuLe: null, cacheALaPorteuse: true })
  assert.strictEqual(p.coucheVu(m), '')
  assert.ok(p.etatVu(m).startsWith('menages.vu_cache'))
})

test('planning : ni coche ni mention sur un ménage FAIT, PASSÉ, ou sans porteuse', () => {
  const p = planning()
  for (const [quoi, m] of [['fait', AFAIRE({ fait: true })],
                           ['passé', AFAIRE({ date: jourRelatif(-2) })],
                           ['sans porteuse', AFAIRE({ porteur: null })]]) {
    assert.strictEqual(p.coucheVu(m), '', quoi)
    assert.strictEqual(p.etatVu(m), '', quoi)
  }
})

test('planning : la colonne absente côté serveur (`vuLe` undefined) n\'invente pas un « pas vu »', () => {
  const p = planning()
  assert.strictEqual(p.etatVu(AFAIRE({ vuLe: undefined })), '')
})

test('planning : la coche est posée sur la pastille, et l\'infobulle de la case porte l\'état', () => {
  assert.ok(/<span class="men-mk \$\{CLASSE_MK\[e\]\}">\$\{icone\(ICONE_MK\[e\]\)\}\$\{retour\}\$\{vu\}/.test(PAGE),
    'la pastille doit recevoir la coche')
  assert.ok(/const vu = etatVu\(m\)/.test(extraire('infobulle')), 'l\'infobulle dit vu / pas vu')
  const css = fs.readFileSync(path.join(__dirname, '..', 'shared', 'ui.css'), 'utf8')
  assert.ok(/\.men-mk__vu \{/.test(css), 'la coche a son style')
  for (const l of ['fr', 'en', 'es']) {
    const d = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'shared', 'i18n', `${l}.json`), 'utf8'))
    for (const k of ['menages.vu_par_le', 'menages.vu_pas_encore', 'menages.vu_cache']) {
      assert.ok(k in d, `${l} : ${k} absente`)
      assert.ok(d[k].includes('{prenom}'), `${l} : ${k} nomme la personne`)
    }
  }
})
