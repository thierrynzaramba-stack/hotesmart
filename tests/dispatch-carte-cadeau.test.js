// tests/dispatch-carte-cadeau.test.js
// Lot B1, decisions D6 et D25 (spec bons cadeaux §3.6, §16.5) : le consommateur 5
// du dispatcher rend la carte cadeau d'une reservation du moteur annulee DANS le
// delai de la politique figee sur la tentative — et seulement alors.

const test = require('node:test')
const assert = require('node:assert')
const path = require('node:path')
const Module = require('node:module')

function stub (relPath, exports) {
  const abs = require.resolve(path.join(__dirname, '..', relPath))
  const m = new Module(abs)
  m.exports = exports
  m.loaded = true
  require.cache[abs] = m
}

const etat = {}
function remise (o = {}) {
  etat.tentative = 'tentative' in o ? o.tentative : {
    id: 't-1', user_id: 'u1', arrival: '2099-07-20', cancellation_policy: 'j7',
    gift_card_id: 'bon-1', gift_card_cents: 8000
  }
  etat.lectureErreur = o.lectureErreur || null
  etat.rpcRetour = o.rpcRetour || { applique: 8000, solde: 8000 }
  etat.rpcErreur = o.rpcErreur || null
  etat.lectures = []
  etat.rpcs = []
  etat.incidents = []
}

stub('lib/cron-shared.js', {
  supabase: {
    from (nom) {
      const filtres = []
      const q = {
        select () { return q },
        eq (c, v) { filtres.push([c, v]); return q },
        maybeSingle: async () => {
          etat.lectures.push({ nom, filtres })
          return { data: etat.lectureErreur ? null : etat.tentative, error: etat.lectureErreur }
        }
      }
      return q
    },
    rpc: async (nom, args) => {
      etat.rpcs.push({ nom, args })
      return { data: etat.rpcErreur ? null : etat.rpcRetour, error: etat.rpcErreur }
    }
  }
})
stub('lib/founder-notify.js', { reportIncident: async (type, o) => { etat.incidents.push({ type, ...o }) } })
const cle = (u, p) => `${u}|${String(p)}`
stub('lib/cleaning/sync-menages.js', { cle, syncMenageEvent: async () => ({}), loadContext: async () => ({}) })
stub('lib/cron-access.js', { cancelAccessCode: async () => {}, refreshAccessCode: async () => {} })
stub('lib/cron-messages.js', { triggerTemplates: async () => {} })
stub('lib/price-log.js', { cloturerVente: async () => ({}), rouvrirApresAnnulation: async () => ({}) })
// La VRAIE regle « reservation directe », lue sans charger ses dependances
// d'envoi (meme procede que tests/booking-changes-dispatch.test.js).
const VRAI_ESTDIRECTE = (() => {
  const env = { url: process.env.SUPABASE_URL, cle: process.env.SUPABASE_SERVICE_KEY }
  process.env.SUPABASE_URL = env.url || 'http://localhost:54321'
  process.env.SUPABASE_SERVICE_KEY = env.cle || 'test-key'
  const avant = new Set(Object.keys(require.cache))
  const f = require('../lib/notif-hote-resa').estDirecte
  for (const k of Object.keys(require.cache)) if (!avant.has(k)) delete require.cache[k]
  if (env.url === undefined) delete process.env.SUPABASE_URL
  if (env.cle === undefined) delete process.env.SUPABASE_SERVICE_KEY
  return f
})()
stub('lib/notif-hote-resa.js', { estDirecte: VRAI_ESTDIRECTE })

delete require.cache[require.resolve('../lib/booking-changes-dispatch')]
const { consommateurCarteCadeau } = require('../lib/booking-changes-dispatch')

const CTX = { propsByKey: { [cle('u1', 'p-ref')]: { id: 'uuid-1', name: 'La bulle' } } }
const ANNULEE = { status: 'cancelled', provider: 'channex', source: 'Offline' }
// `created_at` a 22:30 UTC le 12 juillet = 13 juillet a Paris (heure d'ete).
const ev = (o = {}) => ({
  id: 'e-1', type: 'cancelled', user_id: 'u1', property_id: 'p-ref', provider: 'channex',
  booking_id: 'bk-42', created_at: '2099-07-12T22:30:00Z', ...o
})

test('LE TEST QUI COMPTE : annulee le dernier jour du delai (J-7, a Paris), la carte est re-creditee une fois', async () => {
  remise()
  await consommateurCarteCadeau(ev(), CTX, ANNULEE)
  assert.deepEqual(etat.lectures[0].filtres, [['user_id', 'u1'], ['provider_booking_id', 'bk-42']],
    'la tentative est retrouvee sur le compte, par la reference provider')
  assert.equal(etat.rpcs.length, 1)
  assert.deepEqual(etat.rpcs[0], {
    nom: 'bon_recrediter',
    args: { p_user: 'u1', p_tentative: 't-1', p_reason: 'annulation_politique', p_actor: 'dispatcher' }
  })
  assert.equal(etat.incidents.length, 0)
})

test('LE TEST QUI COMPTE : annulee un jour trop tard (J-6 a Paris), rien n est re-credite', async () => {
  remise()
  // 22:30 UTC le 13 = 14 juillet a Paris : J-6.
  await consommateurCarteCadeau(ev({ created_at: '2099-07-13T22:30:00Z' }), CTX, ANNULEE)
  assert.equal(etat.rpcs.length, 0)
})

test('le delai suit la politique FIGEE : j14, flexible_j2, et non_remboursable jamais', async () => {
  const cas = [
    ['j14', '2099-07-06T10:00:00Z', 1], ['j14', '2099-07-07T10:00:00Z', 0],
    ['flexible_j2', '2099-07-18T10:00:00Z', 1], ['flexible_j2', '2099-07-19T10:00:00Z', 0],
    ['non_remboursable', '2099-01-01T10:00:00Z', 0], ['inconnue', '2099-01-01T10:00:00Z', 0], [null, '2099-01-01T10:00:00Z', 0]
  ]
  for (const [politique, le, attendu] of cas) {
    remise({ tentative: { id: 't-1', user_id: 'u1', arrival: '2099-07-20', cancellation_policy: politique, gift_card_id: 'bon-1', gift_card_cents: 8000 } })
    await consommateurCarteCadeau(ev({ created_at: le }), CTX, ANNULEE)
    assert.equal(etat.rpcs.length, attendu, `${politique} annulee le ${le}`)
  }
})

test('rien a rendre : pas une annulation, pas une vraie annulation, pas du moteur, pas de carte', async () => {
  for (const [e, snap, tentative] of [
    [ev({ type: 'new' }), { status: 'confirmed', provider: 'channex' }, undefined],
    [ev({ type: 'modified' }), { status: 'confirmed', provider: 'channex' }, undefined],
    [ev(), { status: 'blocked', provider: 'channex' }, undefined],
    [ev(), ANNULEE, null],
    [ev(), ANNULEE, { id: 't-1', arrival: '2099-07-20', cancellation_policy: 'j7', gift_card_id: null, gift_card_cents: 0 }],
    [ev(), ANNULEE, { id: 't-1', arrival: '2099-07-20', cancellation_policy: 'j7', gift_card_id: 'bon-1', gift_card_cents: 0 }],
    // Une MODIFICATION traitee alors que le coeur dit deja « annulee » : sa date
    // n'est pas celle de l'annulation, elle ne decide rien (l'evenement
    // `cancelled` suit, avec la sienne).
    [ev({ type: 'modified' }), ANNULEE, undefined]
  ]) {
    remise(tentative === undefined ? {} : { tentative })
    await consommateurCarteCadeau(e, CTX, snap)
    assert.equal(etat.rpcs.length, 0, JSON.stringify([e.type, snap.status, tentative]))
  }
})

test('LE TEST QUI COMPTE : un echec de la base SONNE (seuil 1) et remonte au dispatcher', async () => {
  remise({ rpcErreur: { message: 'connexion perdue' } })
  await assert.rejects(consommateurCarteCadeau(ev(), CTX, ANNULEE), /carte cadeau : connexion perdue/)
  assert.equal(etat.incidents.length, 1)
  assert.equal(etat.incidents[0].type, 'carte_cadeau_non_recreditee')
  assert.equal(etat.incidents[0].threshold, 1)
  assert.match(etat.incidents[0].detail, /80\.00 EUR.*A TRAITER A LA MAIN/)
  assert.equal(etat.incidents[0].propertyName, 'La bulle')
})

test('LE TEST QUI COMPTE (review 1, constat 4) : une tentative illisible SONNE au seuil 1, puis remonte au dispatcher', async () => {
  remise({ lectureErreur: { message: 'timeout' } })
  await assert.rejects(consommateurCarteCadeau(ev(), CTX, ANNULEE), /tentative de la reservation : timeout/)
  assert.equal(etat.rpcs.length, 0)
  assert.equal(etat.incidents.length, 1, 'jamais une carte perdue en silence')
  assert.equal(etat.incidents[0].type, 'carte_cadeau_non_recreditee')
  assert.equal(etat.incidents[0].threshold, 1)
  assert.match(etat.incidents[0].detail, /bk-42.*ILLISIBLE.*A VERIFIER A LA MAIN/)
})

test('une carte annulee entre-temps : rien n est rendu, et l hote est prevenu', async () => {
  remise({ rpcRetour: { applique: 0, alarme: true, raison: 'bon_annule' } })
  await consommateurCarteCadeau(ev(), CTX, ANNULEE)
  assert.equal(etat.incidents.length, 1)
  assert.match(etat.incidents[0].detail, /carte cadeau a ete annulee entre-temps/)
})

test('deja rendue (l echec du CRS l a fait, ou un second evenement) : ni erreur, ni alarme', async () => {
  remise({ rpcRetour: { applique: 0, deja: true } })
  await consommateurCarteCadeau(ev(), CTX, ANNULEE)
  assert.equal(etat.rpcs.length, 1)
  assert.equal(etat.incidents.length, 0)
})

test('les deux alarmes du lot B1 ont un libelle (sinon l objet porterait la cle brute)', () => {
  delete require.cache[require.resolve('../lib/founder-notify')]
  const vrai = require('../lib/founder-notify')
  assert.ok(vrai.LABELS.carte_cadeau_non_recreditee)
  assert.ok(vrai.LABELS.paiement_incoherent)
})

test('LE TEST QUI COMPTE (review 2, constat 4) : une annulation Airbnb ou Booking ne lit rien et ne sonne jamais', async () => {
  for (const source of ['Airbnb', 'BookingCom', null]) {
    remise({ lectureErreur: { message: 'timeout' } })
    await consommateurCarteCadeau(ev(), CTX, { ...ANNULEE, source })
    assert.equal(etat.lectures.length, 0, `${source} : aucune lecture`)
    assert.equal(etat.incidents.length, 0, `${source} : aucune alarme`)
  }
})


// ─── La parité avec la fiche de réservation (dette 179) ─────────────────────
// La fiche (lib/bons-cadeaux/fiche.js `etatDuRecredit`) ne relit pas de
// decision : quand aucun recredit n'est ecrit, elle REJOUE celle de ce
// consommateur. Si l'un change sa regle de delai ou sa base de date (le jour
// de l'evenement, a Paris), ce test rougit — sans lui, « si l'une change,
// l'autre suit » n'etait qu'une phrase (review de la dette 179, constat 8).
test('LE TEST QUI COMPTE : PARITÉ — le dispatcher rend la carte exactement quand la fiche, sans recrédit écrit, dirait « à vérifier »', async () => {
  const FC = require('../lib/bons-cadeaux/fiche')
  const heures = ['T08:00:00Z', 'T21:30:00Z', 'T22:30:00Z', 'T23:30:00Z']
  let rendus = 0; let gardes = 0
  // Été (Paris = UTC+2) et hiver (Paris = UTC+1) : les bascules de jour diffèrent.
  for (const arrival of ['2099-07-20', '2099-01-20']) {
    for (const politique of ['j14', 'j7', 'flexible_j2', 'non_remboursable', null]) {
      for (let j = -16; j <= 0; j++) {
        const d = new Date(`${arrival}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + j)
        for (const h of heures) {
          const created_at = d.toISOString().slice(0, 10) + h
          const tentative = { id: 't-1', user_id: 'u1', arrival, cancellation_policy: politique, gift_card_id: 'bon-1', gift_card_cents: 8000 }
          remise({ tentative })
          await consommateurCarteCadeau(ev({ created_at }), CTX, ANNULEE)
          const rendu = etat.rpcs.length === 1
          const fiche = FC.etatDuRecredit({ tentative, recredit: null, annulee: true,
            evenements: [{ type: 'cancelled', created_at, processed_at: '2099-12-31T00:00:00Z' }] })
          assert.equal(fiche.etat, rendu ? 'a_verifier' : 'hors_delai', `${politique}, arrivée ${arrival}, annulée ${created_at}`)
          if (rendu) rendus++; else gardes++
        }
      }
    }
  }
  assert.ok(rendus > 50 && gardes > 50, `les deux issues sont éprouvées (${rendus} / ${gardes})`)
})
