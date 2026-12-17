// tests/menages-valider.test.js
// « Vu » : la prestataire valide un ménage qui est déjà le sien, et les deux
// relances qui la poursuivent tant qu'elle ne l'a pas fait (14 octobre 2026).
//
// ⚠ CE QUI EST EN JEU. Un ménage ATTRIBUÉ D'OFFICE naît `accepted` : elle n'a
// rien à confirmer, personne ne lui demande rien, et rien ne garantit qu'elle
// l'a lu — alors que l'hôte le croit confié. Trois fautes possibles :
//   1. valider le ménage de QUELQU'UN D'AUTRE : l'alerte de l'hôte s'éteint et
//      les deux relances se taisent sur une personne qui n'a rien lu ;
//   2. déplacer la date à chaque tape : l'hôte lirait « vu à 9 h 02 » sur un
//      ménage vu à 7 h 40, et la relance de 9 h aurait l'air déclenchée pour
//      rien ;
//   3. relancer deux fois le même jour : une prestataire qui reçoit deux fois
//      le même SMS cesse de les lire — et c'est tout ce que ce lot achète.

process.env.SUPABASE_URL = process.env.SUPABASE_URL || 'http://localhost:54321'
process.env.SUPABASE_SERVICE_KEY = process.env.SUPABASE_SERVICE_KEY || 'test-key'

const test = require('node:test')
const assert = require('node:assert')
const path = require('node:path')
const Module = require('node:module')

const U = 'compte-1', TOKEN = 'regina-x', REGINA = 'p-regina', LENA = 'p-lena'
const BIEN = '209413', BOOK = 'b1', DEPART = '2026-10-15'

// ─────────────────────────────────────────────────────────────────────────────
// L'ENDPOINT
// ─────────────────────────────────────────────────────────────────────────────

function preparerEndpoint ({ profil = { id: REGINA, first_name: 'Régina', active: true },
                             menage = { id: 'm1', provider_id: REGINA, vu_le: null, vu_par: null },
                             erreurMaj = null, erreurRelecture = null } = {}) {
  const etat = { majs: [] }
  const client = {
    from (table) {
      const a = { table, f: {} }
      const chain = {
        select () { return chain },
        eq (c, v) { a.f[c] = v; return chain },
        is (c, v) { a.f[`is:${c}`] = v; return chain },
        maybeSingle () {
          if (table === 'public_tokens') {
            return Promise.resolve({ data: a.f.token === TOKEN ? { user_id: U } : null, error: null })
          }
          // ⚠ LES FILTRES SONT HONORÉS. Un double qui rend la ligne quels que
          // soient les `.eq()` rend indétectable la garde de cloisonnement :
          // retirer `.eq('pwa_token')` laisserait toute la suite au vert.
          if (table === 'profiles') {
            const bon = a.f.account_user_id === U && a.f.pwa_token === TOKEN
            return Promise.resolve({ data: bon ? profil : null, error: null })
          }
          if (table === 'menages') {
            if (erreurRelecture) return Promise.resolve({ data: null, error: erreurRelecture })
            // La relecture d'après zéro ligne : la ligne telle qu'elle est.
            const bon = a.f.user_id === U && String(a.f.property_id) === BIEN &&
                        String(a.f.booking_id) === BOOK && a.f.departure_date === DEPART &&
                        a.f.provider_id === profil.id
            return Promise.resolve({ data: bon ? menage : null, error: null })
          }
          return Promise.resolve({ data: null, error: null })
        },
        update (row) {
          const q = { row, f: {}, ou: null }
          const c2 = {
            eq (c, v) { q.f[c] = v; return c2 },
            or (expr) { q.ou = expr; return c2 },
            select () {
              etat.majs.push({ table, ...q })
              // ⚠ LE DOUBLE APPLIQUE LES CONDITIONS, comme PostgREST : c'est
              // la seule façon qu'un retrait de `.eq('provider_id')` ou de la
              // condition d'auteur fasse rougir quelque chose.
              const sienne = q.f.provider_id === profil.id &&
                             q.f.user_id === U &&
                             String(q.f.property_id) === BIEN &&
                             String(q.f.booking_id) === BOOK &&
                             q.f.departure_date === DEPART
              const bonMenage = menage && menage.provider_id === profil.id
              // `vu_le.is.null,vu_par.neq.<moi>` : écrire si personne n'a
              // validé, OU si la validation est celle de quelqu'un d'autre.
              let libre = true
              if (q.ou && menage) {
                const dautrui = menage.vu_par && String(menage.vu_par) !== String(profil.id)
                libre = !menage.vu_le || !!dautrui
              }
              const ok = sienne && bonMenage && libre
              return Promise.resolve({
                data: ok ? [{ id: 'm1', vu_le: row.vu_le, vu_par: row.vu_par }] : [],
                error: erreurMaj })
            }
          }
          return c2
        },
        then (ok) { return Promise.resolve({ data: [], error: null }).then(ok) }
      }
      return chain
    }
  }
  const abs = require.resolve(path.join(__dirname, '..', 'node_modules/@supabase/supabase-js'))
  const m = new Module(abs); m.exports = { createClient: () => client }; m.loaded = true
  require.cache[abs] = m
  for (const mod of ['../api/menages-public', '../lib/stats-avis', '../lib/attribution-prestataire',
                     '../lib/cron-property-status', '../lib/founder-notify',
                     '../lib/cleaning/assign']) {
    try { delete require.cache[require.resolve(mod)] } catch {}
  }
  return etat
}

function reponse () {
  const r = { code: 200, corps: null, entetes: {} }
  r.setHeader = (k, v) => { r.entetes[k] = v }
  r.status = (c) => { r.code = c; return r }
  r.json = (b) => { r.corps = b; return r }
  r.end = () => r
  return r
}

const appelerValider = async (corps = {}) => {
  const handler = require('../api/menages-public')
  const res = reponse()
  await handler({
    method: 'POST', query: { token: TOKEN },
    body: { action: 'validerMenage', property_id: BIEN, booking_id: BOOK,
            departure_date: DEPART, ...corps }
  }, res)
  return res
}

test('« Vu » pose la date sur SON ménage, et le dit', async () => {
  const etat = preparerEndpoint()
  const res = await appelerValider()
  assert.equal(res.code, 200)
  assert.equal(res.corps.success, true)
  assert.ok(res.corps.vu_le, 'la date est rendue : l\'écran la garde plutôt que l\'instant du clic')
  assert.equal(etat.majs.length, 1)
  assert.ok(etat.majs[0].row.vu_le, 'et elle est écrite')
})

test('elle ne peut PAS valider le ménage d\'une collègue', async () => {
  // ⚠ LA FAUTE LA PLUS GRAVE DE CE LOT. Éteindre l'alerte de l'hôte et les
  // deux relances sur quelqu'un qui n'a rien lu, c'est exactement le contraire
  // de ce que ce bouton existe pour dire.
  const etat = preparerEndpoint({ menage: { id: 'm1', provider_id: LENA, vu_le: null } })
  const res = await appelerValider()
  assert.equal(res.code, 404)
  // La condition est DANS l'update : elle a bien été posée.
  assert.equal(etat.majs[0].f.provider_id, REGINA)
})

test('deux tapes ne déplacent pas la date : le geste est idempotent', async () => {
  // ⚠ LA GARDE D'AUTEUR DANS L'UPDATE. Sans elle, un second envoi (réseau
  // lent, double tape) réécrirait la date : l'hôte lirait « vu à 9 h 02 » sur
  // un ménage vu à 7 h 40, et la relance de 9 h aurait l'air déclenchée pour
  // rien.
  const dejaVu = '2026-10-14T07:40:00.000Z'
  const etat = preparerEndpoint({
    menage: { id: 'm1', provider_id: REGINA, vu_le: dejaVu, vu_par: REGINA } })
  const res = await appelerValider()
  assert.equal(res.code, 200, 'et ce n\'est pas une erreur : son écran doit finir coché')
  assert.equal(res.corps.vu_le, dejaVu, 'la PREMIÈRE date, pas la seconde')
  assert.ok(/vu_le\.is\.null/.test(etat.majs[0].ou), 'la garde est bien posée en base')
})

test('une validation de la porteuse PRÉCÉDENTE ne vaut pas pour elle', async () => {
  // ⚠ LE CONSTAT MAJEUR DE LA REVUE DE 20fb83d. Lena validait, l'hôte
  // réassignait à Régina, et le `vu_le` de Lena restait collé au ménage :
  // Régina n'avait ni bouton ni relance, et l'hôte lisait « À jour » sur
  // quelqu'un qui n'avait jamais rien lu. Le geste doit donc pouvoir écrire
  // PAR-DESSUS une validation qui n'est pas la sienne.
  const etat = preparerEndpoint({
    menage: { id: 'm1', provider_id: REGINA, vu_le: '2026-10-13T06:00:00Z', vu_par: LENA } })
  const res = await appelerValider()
  assert.equal(res.code, 200)
  assert.notEqual(res.corps.vu_le, '2026-10-13T06:00:00Z', 'c\'est SA date, pas celle de Lena')
  assert.equal(etat.majs[0].row.vu_par, REGINA, 'et la validation porte son nom')
})

test('« Vu » écrit TOUJOURS son auteur avec sa date', async () => {
  // Une date sans auteur survivrait au prochain changement de porteuse et
  // éteindrait l'alerte chez la suivante.
  const etat = preparerEndpoint()
  await appelerValider()
  assert.ok(etat.majs[0].row.vu_le)
  assert.equal(etat.majs[0].row.vu_par, REGINA)
})

test('une PANNE de relecture rend 503, pas « ménage introuvable »', async () => {
  // ⚠ RÈGLE DE CE FICHIER : la panne coupe en 503, elle ne se fait pas passer
  // pour un lien invalide. Un 404 annoncerait « ce ménage n'est pas le vôtre »
  // à quelqu'un qui vient de le valider, pour un hoquet de la base.
  const etat = preparerEndpoint({
    menage: { id: 'm1', provider_id: LENA, vu_le: null, vu_par: null },
    erreurRelecture: { message: 'timeout' } })
  const res = await appelerValider()
  assert.equal(res.code, 503)
  assert.equal(etat.majs.length, 1, 'l\'écriture a bien été tentée avant')
})

test('un jeton sans profil actif ne valide rien', async () => {
  const etat = preparerEndpoint({ profil: { id: REGINA, first_name: 'Régina', active: false } })
  const res = await appelerValider()
  assert.equal(res.code, 401)
  assert.equal(etat.majs.length, 0, 'aucune écriture tentée')
})

test('une date mal formée est refusée AVANT toute lecture', async () => {
  // ⚠ LE MÊME DÉFAUT QUE `prendreMenage` : « 2026-9-7 » retrouve la ligne en
  // Postgres tout en passant à côté d'une comparaison de chaînes.
  const etat = preparerEndpoint()
  const res = await appelerValider({ departure_date: '2026-9-7' })
  assert.equal(res.code, 400)
  assert.equal(etat.majs.length, 0)
})

// ─────────────────────────────────────────────────────────────────────────────
// LES DEUX RELANCES
// ─────────────────────────────────────────────────────────────────────────────

function preparerRelance ({ menages = [], faits = [], erreurLecture = null,
                            erreurMarqueur = null,
                            // Le lien de la prestataire : son jeton, et ce que sa PAGE montre.
                            // `null` = aucun lien ; `[]` = tous les biens.
                            jeton = 'tok-regina', perimetre = [], relanceLeve = false,
                            // Ce que l'envoi rend (PWA lot 3 : `push` à côté de sms/email).
                            bilanEnvoi = { sms: true, email: false },
                            // Spec menages-rang-et-vu : les liaisons du bien, lues
                            // pour savoir si le ménage est caché à sa porteuse.
                            liaisons = [] } = {}) {
  const etat = { notifs: [], marqueurs: [], lectures: [], hote: [] }
  const client = {
    from (table) {
      const a = { table, f: {}, in: {}, is: {}, not: {}, limite: null, colonnes: null }
      const chain = {
        select (c) { a.colonnes = c; return chain },
        eq (c, v) { a.f[c] = v; return chain },
        in (c, v) { a.in[c] = v; return chain },
        is (c, v) { a.is[c] = v; return chain },
        not (c, op, v) { a.not[c] = [op, v]; return chain },
        order () { return chain },
        range (from) {
          if (table === 'property_cleaning_providers' && from === 0) return Promise.resolve({ data: liaisons, error: null })
          return Promise.resolve({ data: [], error: null })
        },
        limit (n) {
          a.limite = n
          if (table === 'menages') {
            etat.lectures.push(a)
            if (erreurLecture) return Promise.resolve({ data: null, error: erreurLecture })
            // ⚠ LE DOUBLE APPLIQUE LES FILTRES. Sans cela, retirer
            // `.eq('status','accepted')` ou le filtre du MARQUEUR du module ne
            // casserait rien — et c'est lui qui empêche de relancer deux fois
            // le même jour.
            return Promise.resolve({
              data: menages.filter(m =>
                m.departure_date === a.f.departure_date &&
                (a.f.status === undefined || m.status === a.f.status) &&
                (!a.not.provider_id || m.provider_id !== null) &&
                Object.keys(a.is).every(c => (m[c] || null) === null)),
              error: null })
          }
          if (table === 'menage_done') {
            return Promise.resolve({ data: faits, error: null })
          }
          return Promise.resolve({ data: [], error: null })
        },
        update (row) {
          const q = { row, f: {}, is: {} }
          const c2 = {
            eq (c, v) { q.f[c] = v; return c2 },
            // ⚠ L'UPDATE SE TERMINE PAR `.is(champ, null)` : la garde qui
            // empêche deux marquages concurrents du même jour.
            is (c, v) {
              q.is[c] = v
              etat.marqueurs.push({ id: q.f.id, row, is: q.is })
              return Promise.resolve({ error: erreurMarqueur })
            }
          }
          return c2
        },
        then (ok) {
          if (table === 'properties') {
            return Promise.resolve({
              data: [{ id: BIEN, user_id: U, name: 'La bulle' }], error: null }).then(ok)
          }
          if (table === 'profiles') {
            return Promise.resolve({
              data: (a.in.id || []).map(id => ({ id, pwa_token: jeton, first_name: 'Régina' })), error: null }).then(ok)
          }
          if (table === 'public_tokens') {
            const jetons = a.in.token || []
            return Promise.resolve({
              data: jetons.map(t => ({ token: t, property_ids: perimetre })), error: null }).then(ok)
          }
          return Promise.resolve({ data: [], error: null }).then(ok)
        }
      }
      return chain
    }
  }
  const abs = require.resolve(path.join(__dirname, '..', 'node_modules/@supabase/supabase-js'))
  const m = new Module(abs); m.exports = { createClient: () => client }; m.loaded = true
  require.cache[abs] = m
  // ⚠ Sans ce double, le module enverrait un VRAI SMS depuis les tests.
  const absPresta = require.resolve(path.join(__dirname, '..', 'lib/cleaning/notifier-prestataire.js'))
  const mp = new Module(absPresta)
  mp.exports = {
    notifierValidationAttendue: async (o) => {
      if (relanceLeve) throw new Error('Brevo en panne')
      etat.notifs.push(o); return bilanEnvoi
    }
  }
  mp.loaded = true
  require.cache[absPresta] = mp
  // PWA lot 2c-2 : ce que l'HÔTE apprend (« Ménage pas encore vu »), observé.
  const absHote = require.resolve(path.join(__dirname, '..', 'lib/notifications/evenements-menages.js'))
  const mh = new Module(absHote)
  mh.exports = { notifierMenagePasVu: async (o) => { etat.hote.push(o); return { ok: true } } }
  mh.loaded = true
  require.cache[absHote] = mh
  try { delete require.cache[require.resolve('../lib/cleaning/relance-validation')] } catch {}
  return etat
}

const DOFFICE = (o = {}) => ({
  id: 'm1', user_id: U, property_id: BIEN, booking_id: BOOK, provider_id: REGINA,
  departure_date: DEPART, status: 'accepted', vu_le: null, vu_par: null,
  relance_vu_j1_le: null, relance_vu_j0_le: null, ...o
})

// ⚠ LE TEMPS EST INJECTÉ, donc les dates sont FIGÉES : règle du dépôt.
const A_NEUF_HEURES = new Date('2026-10-14T09:05:00+02:00')   // J−1 du 15
const A_SEPT_HEURES = new Date('2026-10-14T07:05:00+02:00')

test('relance : avant 9 h de Paris, rien ne part et rien n\'est marqué', async () => {
  // ⚠ ET RIEN N'EST MARQUÉ NON PLUS : marquer ici ferait sauter la relance de
  // 9 h pour toujours. Le cycle de 5 minutes repasse.
  const etat = preparerRelance({ menages: [DOFFICE()] })
  const { relancerValidations } = require('../lib/cleaning/relance-validation')
  const bilan = await relancerValidations({}, { maintenant: A_SEPT_HEURES })
  assert.equal(bilan.differe, true)
  assert.equal(etat.notifs.length, 0)
  assert.equal(etat.marqueurs.length, 0)
})

test('relance (PWA lot 3) : prévenue par NOTIFICATION seule, elle est relancée — pas « muette »', async () => {
  // Depuis le lot 3, le SMS ne part plus quand un téléphone a reçu la
  // notification : un bilan { push: 1, sms: false, email: false } est un succès.
  for (const [bilanEnvoi, relances, muettes] of [
    [{ push: 1, sms: false, email: false }, 1, 0],
    [{ push: 0, sms: false, email: false }, 0, 1]
  ]) {
    preparerRelance({ menages: [DOFFICE()], bilanEnvoi })
    const { relancerValidations } = require('../lib/cleaning/relance-validation')
    const bilan = await relancerValidations({}, { maintenant: A_NEUF_HEURES })
    assert.equal(bilan.relances, relances, JSON.stringify(bilanEnvoi))
    assert.equal(bilan.muettes, muettes, JSON.stringify(bilanEnvoi))
  }
})

test('relance : la veille à 9 h, un ménage d\'office non validé est relancé une fois', async () => {
  const etat = preparerRelance({ menages: [DOFFICE()] })
  const { relancerValidations } = require('../lib/cleaning/relance-validation')
  const bilan = await relancerValidations({}, { maintenant: A_NEUF_HEURES })
  assert.equal(bilan.relances, 1)
  assert.equal(etat.notifs.length, 1)
  assert.equal(etat.notifs[0].providerId, REGINA)
  assert.equal(etat.notifs[0].leJour, false, 'c\'est le message de la VEILLE')
  assert.equal(etat.notifs[0].propertyName, 'La bulle', 'et il nomme le logement')
  assert.equal(etat.marqueurs.length, 1)
  assert.ok(etat.marqueurs[0].row.relance_vu_j1_le, 'le marqueur de la veille, pas celui du jour')
})

test('relance : le jour même, c\'est l\'autre message et l\'autre marqueur', async () => {
  const etat = preparerRelance({ menages: [DOFFICE({ departure_date: '2026-10-14' })] })
  const { relancerValidations } = require('../lib/cleaning/relance-validation')
  await relancerValidations({}, { maintenant: A_NEUF_HEURES })
  assert.equal(etat.notifs.length, 1)
  assert.equal(etat.notifs[0].leJour, true)
  assert.ok(etat.marqueurs[0].row.relance_vu_j0_le)
})

test('relance : DEUX FOIS LE MÊME JOUR, JAMAIS — le marqueur tient', async () => {
  // Une prestataire qui reçoit deux fois le même SMS cesse de les lire.
  const etat = preparerRelance({
    menages: [DOFFICE({ relance_vu_j1_le: '2026-10-14T07:00:00Z' })] })
  const { relancerValidations } = require('../lib/cleaning/relance-validation')
  const bilan = await relancerValidations({}, { maintenant: A_NEUF_HEURES })
  assert.equal(bilan.examines, 0)
  assert.equal(etat.notifs.length, 0)
})

test('relance : la veille marquée ne bloque pas celle du jour même', async () => {
  // Deux marqueurs séparés, et c'est pour cela : un seul aurait fait sauter le
  // dernier rappel, celui qui précède le départ du voyageur.
  const etat = preparerRelance({
    menages: [DOFFICE({ departure_date: '2026-10-14', relance_vu_j1_le: '2026-10-13T07:00:00Z' })] })
  const { relancerValidations } = require('../lib/cleaning/relance-validation')
  await relancerValidations({}, { maintenant: A_NEUF_HEURES })
  assert.equal(etat.notifs.length, 1)
  assert.equal(etat.notifs[0].leJour, true)
})

test('relance : un ménage DÉJÀ VALIDÉ n\'est pas relancé', async () => {
  const etat = preparerRelance({
    menages: [DOFFICE({ vu_le: '2026-10-13T18:00:00Z', vu_par: REGINA })] })
  const { relancerValidations } = require('../lib/cleaning/relance-validation')
  await relancerValidations({}, { maintenant: A_NEUF_HEURES })
  assert.equal(etat.notifs.length, 0)
})

test('relance : une validation de la porteuse PRÉCÉDENTE ne compte pas', async () => {
  // ⚠ LE CONSTAT MAJEUR DE LA REVUE DE 20fb83d. Lena valide, l'hôte réassigne
  // à Régina : la validation de Lena ne doit ni éteindre l'alerte, ni faire
  // sauter la relance de Régina, qui n'a rien lu.
  const etat = preparerRelance({
    menages: [DOFFICE({ vu_le: '2026-10-13T18:00:00Z', vu_par: LENA })] })
  const { relancerValidations } = require('../lib/cleaning/relance-validation')
  await relancerValidations({}, { maintenant: A_NEUF_HEURES })
  assert.equal(etat.notifs.length, 1, 'la nouvelle porteuse est bien relancée')
  assert.equal(etat.notifs[0].providerId, REGINA)
})

test('relance : un ménage DÉJÀ FAIT ne reçoit rien', async () => {
  // ⚠ Le « fait » vit dans `menage_done`, pas dans `menages.status`. Sans cette
  // lecture, elle finissait son ménage à 8 h et recevait à 9 h « touchez Vu »
  // sur une page où le bouton n'existe plus — un SMS auquel on ne PEUT pas
  // obéir, et le plus sûr moyen de lui apprendre à ne plus les lire.
  const etat = preparerRelance({
    menages: [DOFFICE({ departure_date: '2026-10-14' })],
    faits: [{ property_id: BIEN, booking_id: BOOK, departure_date: '2026-10-14' }] })
  const { relancerValidations } = require('../lib/cleaning/relance-validation')
  const bilan = await relancerValidations({}, { maintenant: A_NEUF_HEURES })
  assert.equal(etat.notifs.length, 0)
  assert.equal(etat.marqueurs.length, 0, 'et rien n\'est marqué : il n\'y avait rien à envoyer')
  assert.equal(bilan.faits, 1)
})

test('relance : un ménage ABSENT de sa page ne reçoit rien', async () => {
  // ⚠ Une liaison suffit à lui attribuer le ménage, mais c'est
  // `public_tokens.property_ids` qui décide de ce que sa PAGE affiche — et les
  // deux ont divergé dans ce dépôt. Elle recevrait « touchez Vu », ouvrirait sa
  // page, et n'y trouverait rien.
  const etat = preparerRelance({ menages: [DOFFICE()], perimetre: ['999'] })
  const { relancerValidations } = require('../lib/cleaning/relance-validation')
  const bilan = await relancerValidations({}, { maintenant: A_NEUF_HEURES })
  assert.equal(etat.notifs.length, 0)
  assert.equal(bilan.horsPage, 1)
})

test('relance : un périmètre VIDE veut dire TOUS les biens', async () => {
  // La convention de tout ce dépôt : une liste vide n'est pas « aucun bien ».
  const etat = preparerRelance({ menages: [DOFFICE()], perimetre: [] })
  const { relancerValidations } = require('../lib/cleaning/relance-validation')
  await relancerValidations({}, { maintenant: A_NEUF_HEURES })
  assert.equal(etat.notifs.length, 1)
})

test('relance : une prestataire SANS LIEN ne reçoit rien', async () => {
  // Pas de jeton, pas de page : il n'y a rien à quoi l'envoyer, et le SMS lui
  // demanderait d'ouvrir quelque chose qui n'existe pas.
  const etat = preparerRelance({ menages: [DOFFICE()], jeton: null })
  const { relancerValidations } = require('../lib/cleaning/relance-validation')
  const bilan = await relancerValidations({}, { maintenant: A_NEUF_HEURES })
  assert.equal(etat.notifs.length, 0)
  assert.equal(bilan.horsPage, 1)
})

test('relance : une PROPOSITION n\'est pas relancée — elle a sa propre boucle', async () => {
  // Lui dire « validez » quand on attend « acceptez » la ferait répondre à
  // côté, et l'offre expirerait quand même.
  const etat = preparerRelance({ menages: [DOFFICE({ status: 'offered' })] })
  const { relancerValidations } = require('../lib/cleaning/relance-validation')
  await relancerValidations({}, { maintenant: A_NEUF_HEURES })
  assert.equal(etat.notifs.length, 0)
})

test('relance : un ménage que PERSONNE ne porte n\'est relancé chez personne', async () => {
  const etat = preparerRelance({ menages: [DOFFICE({ provider_id: null })] })
  const { relancerValidations } = require('../lib/cleaning/relance-validation')
  await relancerValidations({}, { maintenant: A_NEUF_HEURES })
  assert.equal(etat.notifs.length, 0)
})

test('relance : DEUX JOURS SEULEMENT — la garde d\'envoi de masse', async () => {
  // ⚠ REVIEW.md RÈGLE 2. Sans cette borne, la première activation d'un compte
  // Channex enverrait un SMS par réservation future de l'historique.
  const etat = preparerRelance({ menages: [DOFFICE({ departure_date: '2026-11-20' })] })
  const { relancerValidations } = require('../lib/cleaning/relance-validation')
  await relancerValidations({}, { maintenant: A_NEUF_HEURES })
  assert.equal(etat.notifs.length, 0)
  assert.deepEqual(etat.lectures.map(l => l.f.departure_date), ['2026-10-14', '2026-10-15'],
    'les requêtes elles-mêmes ne demandent que deux jours')
})

test('relance : UNE REQUÊTE PAR JOUR, chacune filtrée sur SON marqueur', async () => {
  // ⚠ LE CONSTAT DE LA REVUE DE 20fb83d. Le filtre des marqueurs se faisait en
  // JS, APRÈS la limite : sur un gros compte, les lignes du jour déjà relancées
  // mangeaient toutes les places et les ménages de DEMAIN n'étaient jamais lus
  // — en silence, avec un bilan qui ressemblait à un cycle calme.
  const etat = preparerRelance({ menages: [DOFFICE()] })
  const { relancerValidations } = require('../lib/cleaning/relance-validation')
  await relancerValidations({}, { maintenant: A_NEUF_HEURES })
  assert.equal(etat.lectures.length, 2)
  assert.deepEqual(etat.lectures.map(l => Object.keys(l.is)[0]),
    ['relance_vu_j0_le', 'relance_vu_j1_le'], 'chaque jour filtre SON marqueur, en base')
})

test('relance : une panne de lecture est RAPPORTÉE, pas avalée', async () => {
  // Un cron à 200 qui n'a rien fait est le pire des deux mondes : on diagnostique
  // en lisant `results.errors`, pas le code HTTP.
  const results = { errors: [] }
  preparerRelance({ menages: [DOFFICE()], erreurLecture: { message: 'timeout' } })
  const { relancerValidations } = require('../lib/cleaning/relance-validation')
  const bilan = await relancerValidations(results, { maintenant: A_NEUF_HEURES })
  assert.equal(bilan.erreurs, 1)
  assert.equal(results.errors.length, 1)
  assert.equal(results.errors[0].context, 'relance_validation')
})

test('relance : UN MARQUEUR QUI NE SE POSE PAS ANNULE L\'ENVOI', async () => {
  // ⚠ LE CONSTAT DE LA REVUE DE 20fb83d, ET C'EST UNE QUESTION D'ORDRE. Le
  // marqueur était posé APRÈS l'envoi : un échec durable de l'UPDATE laissait
  // la ligne éligible au cycle suivant, et le MÊME SMS repartait toutes les
  // cinq minutes — jusqu'à 288 par jour et par ménage, chez quelqu'un qui
  // travaille, sur la clé Brevo de l'hôte, sans que rien ne sonne.
  // Ce que l'ordre inverse coûte : ce rappel-là est perdu. Il en reste un
  // second, et l'alerte « Non validé » de l'hôte ne dépend pas de l'envoi.
  const etat = preparerRelance({ menages: [DOFFICE()], erreurMarqueur: { message: 'ko' } })
  const { relancerValidations } = require('../lib/cleaning/relance-validation')
  const bilan = await relancerValidations({}, { maintenant: A_NEUF_HEURES })
  assert.equal(etat.notifs.length, 0, 'AUCUN SMS : on n\'envoie pas ce qu\'on ne sait pas marquer')
  assert.equal(bilan.erreurs, 1)
  assert.equal(bilan.relances, 0)
})


// ─── PWA lot 2c-2 : « Ménage pas encore vu » à l'hôte (docs/kb/pwa.md §11.3) ──

test('LE TEST QUI COMPTE (2c-2) : à la relance de la veille, l\'hôte apprend que le ménage n\'est pas vu — une fois', async () => {
  const etat = preparerRelance({ menages: [DOFFICE()] })
  const { relancerValidations } = require('../lib/cleaning/relance-validation')
  await relancerValidations({}, { maintenant: A_NEUF_HEURES })
  assert.deepEqual(etat.hote.map(o => [o.compte, o.propertyId, o.jour, o.prestataire]), [[U, BIEN, DEPART, 'Régina']])
  // Le marqueur posé, le cycle suivant ne relance plus — ni elle, ni l'hôte.
  const etat2 = preparerRelance({ menages: [DOFFICE({ relance_vu_j1_le: '2026-10-14T07:05:00Z' })] })
  await require('../lib/cleaning/relance-validation').relancerValidations({}, { maintenant: A_NEUF_HEURES })
  assert.deepEqual(etat2.hote, [])
})

test('(2c-2) le jour même, l\'hôte n\'est prévenu que si la veille n\'a pas eu lieu', async () => {
  // Relancée la veille : le matin, elle reçoit son second rappel, l'hôte rien de plus.
  const deja = preparerRelance({ menages: [DOFFICE({ departure_date: '2026-10-14', relance_vu_j1_le: '2026-10-13T07:05:00Z' })] })
  await require('../lib/cleaning/relance-validation').relancerValidations({}, { maintenant: A_NEUF_HEURES })
  assert.equal(deja.notifs.length, 1)
  assert.deepEqual(deja.hote, [])
  // Attribuée le jour même (pas de veille) : l'hôte l'apprend maintenant.
  const tard = preparerRelance({ menages: [DOFFICE({ departure_date: '2026-10-14' })] })
  await require('../lib/cleaning/relance-validation').relancerValidations({}, { maintenant: A_NEUF_HEURES })
  assert.deepEqual(tard.hote.map(o => o.jour), ['2026-10-14'])
})

test('(2c-2) un ménage validé par sa porteuse ne prévient pas l\'hôte', async () => {
  const etat = preparerRelance({ menages: [DOFFICE({ vu_le: '2026-10-13T18:00:00Z', vu_par: REGINA })] })
  await require('../lib/cleaning/relance-validation').relancerValidations({}, { maintenant: A_NEUF_HEURES })
  assert.deepEqual(etat.hote, [])
})

test('(2c-2) la lecture des ménages porte le marqueur de la veille — sans lui, l\'hôte serait prévenu deux fois', async () => {
  const etat = preparerRelance({ menages: [DOFFICE()] })
  await require('../lib/cleaning/relance-validation').relancerValidations({}, { maintenant: A_NEUF_HEURES })
  for (const l of etat.lectures) assert.match(String(l.colonnes), /\brelance_vu_j1_le\b/)
})

test('LE TEST QUI COMPTE (2c-2) : une relance qui lève n\'emporte pas l\'information de l\'hôte (le marqueur, posé, empêche de la rejouer)', async () => {
  const etat = preparerRelance({ menages: [DOFFICE()], relanceLeve: true })
  await require('../lib/cleaning/relance-validation').relancerValidations({}, { maintenant: A_NEUF_HEURES })
  assert.strictEqual(etat.marqueurs.length, 1)
  assert.deepStrictEqual(etat.hote.map(o => o.jour), [DEPART])
})

// ─── La porteuse en réserve (spec menages-rang-et-vu, 17 décembre 2026) ────
//
// ⚠ CE QUI EST EN JEU (R3). Un ménage que celles classées au-dessus d'elle
// peuvent encore prendre n'est PAS dans son app : « touchez Vu » serait un SMS
// auquel elle ne peut pas obéir, et « Pas vu » chez l'hôte accuserait quelqu'un
// qui n'a rien à voir. Et rien n'est MARQUÉ : la relance doit partir au cycle
// qui suit la fin du tour du dessus, s'il reste à elle.

const AU_DESSUS = [
  { id: 'l1', user_id: U, property_id: BIEN, provider_id: 'p-tiphaine', rang: 1, weekdays: [0, 1, 2, 3, 4, 5, 6], requires_ack: true, active: true },
  { id: 'l2', user_id: U, property_id: BIEN, provider_id: REGINA, rang: 2, weekdays: [0, 1, 2, 3, 4, 5, 6], requires_ack: false, active: true }
]

test('relance : un ménage CACHÉ à sa porteuse ne part pas, ni chez elle ni chez l\'hôte, et n\'est pas marqué', async () => {
  const etat = preparerRelance({ menages: [DOFFICE({ proposee_a: ['p-tiphaine'], assigned_by: 'auto' })],
                                 liaisons: AU_DESSUS })
  const { relancerValidations } = require('../lib/cleaning/relance-validation')
  const bilan = await relancerValidations({}, { maintenant: A_NEUF_HEURES })
  assert.deepStrictEqual(etat.notifs, [], 'aucun SMS « touchez Vu »')
  assert.deepStrictEqual(etat.hote, [], 'aucune alerte « Pas vu » chez l\'hôte')
  assert.deepStrictEqual(etat.marqueurs, [], 'rien de marqué : la relance repartira à la fin du tour')
  assert.strictEqual(bilan.caches, 1)
})

test('relance : la même proposition faite à quelqu\'un classé APRÈS elle ne cache rien (témoin)', async () => {
  const etat = preparerRelance({ menages: [DOFFICE({ proposee_a: ['p-tiphaine'], assigned_by: 'auto' })],
                                 liaisons: [{ ...AU_DESSUS[0], rang: 3 }, AU_DESSUS[1]] })
  const { relancerValidations } = require('../lib/cleaning/relance-validation')
  await relancerValidations({}, { maintenant: A_NEUF_HEURES })
  assert.strictEqual(etat.notifs.length, 1, 'la relance part comme avant')
})

test('review 1, constat 8 : la lecture de la relance demande ce dont la règle a besoin', async () => {
  const etat = preparerRelance({ menages: [DOFFICE()] })
  const { relancerValidations } = require('../lib/cleaning/relance-validation')
  await relancerValidations({}, { maintenant: A_NEUF_HEURES })
  const lu = etat.lectures[0]
  for (const c of ['proposee_a', 'offered_to', 'offer_expires_at', 'assigned_by']) {
    assert.ok(new RegExp(`\\b${c}\\b`).test(lu.colonnes), `${c} absente de : ${lu.colonnes}`)
  }
})

test('review 1, constat 5 : un tour du dessus ÉCHU ne retient plus la relance', async () => {
  const etat = preparerRelance({ menages: [DOFFICE({ proposee_a: ['p-tiphaine'], assigned_by: 'auto',
                                                     offer_expires_at: '2026-10-14T06:00:00Z' })],
                                 liaisons: AU_DESSUS })
  const { relancerValidations } = require('../lib/cleaning/relance-validation')
  await relancerValidations({}, { maintenant: A_NEUF_HEURES })
  assert.strictEqual(etat.notifs.length, 1)
})
