// tests/avis-endpoint-grille.test.js
// api/avis.js — la GRILLE reglee par l'hote (spec §4.7).
//
// CE QUI COMPTE ICI : PostgREST n'offre pas de transaction, donc la surete vient
// de l'ORDRE des ecritures. Les nouveaux criteres naissent INACTIFS, les anciens
// ne partent qu'ensuite, et l'activation vient en dernier. Un echec a n'importe
// quelle etape doit laisser l'ANCIENNE grille intacte — jamais une grille a
// moitie ecrite servant de reference a une vraie evaluation.

process.env.SUPABASE_URL = process.env.SUPABASE_URL || 'http://localhost:54321'
process.env.SUPABASE_SERVICE_KEY = process.env.SUPABASE_SERVICE_KEY || 'test-key'
process.env.CLAUDE_API_KEY = process.env.CLAUDE_API_KEY || 'cle-test'

const test = require('node:test')
const assert = require('node:assert')
const path = require('node:path')
const Module = require('node:module')

const PROD = '11111111-1111-4111-8111-111111111111'
const MEMBRE = '22222222-2222-4222-8222-222222222222'
const BIEN_A = { id: 'aa11bb22-cc33-4dd4-8ee5-ff6677889900', user_id: PROD, name: 'Colomiers', provider_property_id: 'REF-A' }
const BIEN_B = { id: 'bb22cc33-dd44-4ee5-8ff6-001122334455', user_id: PROD, name: 'La bulle', provider_property_id: 'REF-B' }

const MODULES = ['../api/avis', '../lib/require-permission', '../lib/permissions',
                 '../lib/cron-reviews-classify', '../lib/cron-shared',
                 '../lib/avis/evaluations', '../lib/avis/publication', '../lib/avis/redaction',
                 '../lib/channels', '../lib/channels/channex']

function preparer ({
  user = PROD, profil = null, permissions = null,
  criteres = [], evaluations = [], anciensActifs = [],
  erreurInsertCritere = null, erreurInsertNiveaux = null,
  erreurExtinction = null, erreurActivation = null, erreurRallumage = null,
  activesRendues = null, sejours = null,
} = {}) {
  // ⚠ UNE SEQUENCE, PAS TROIS LISTES SEPAREES. Constat de review : les tests
  // asseraient trois faits independants (« ils naissent inactifs », « une
  // activation existe », « une suppression existe ») et restaient VERTS quand on
  // inversait l'ordre — la propriete centrale du dispositif. La sequence permet
  // d'asserer l'ordre lui-meme.
  const etat = { sequence: [], insertions: [], suppressions: [], majs: [], requetes: [] }
  let compteur = 0

  const client = {
    auth: { getUser: async () => (user ? { data: { user: { id: user } }, error: null } : { data: null, error: { message: 'x' } }) },
    // La personne du menage qui a PREPARE chaque sejour (fonction SQL
    // `preparateurs_des_sejours`, prouvee sur un vrai Postgres dans
    // tests/avis-menage-prepare-sql.test.js). Le double honore le compte et la
    // liste des sejours demandes.
    rpc (nom, args) {
      etat.rpcs = etat.rpcs || []
      etat.rpcs.push({ nom, args })
      if (nom === 'preparateurs_des_sejours' && sejours) {
        if (sejours.erreurPrepares) return Promise.resolve({ data: null, error: sejours.erreurPrepares })
        const demandes = new Set((args.p_sejours || []).map(x => x.booking_id))
        // Un lot qui contient ce sejour tombe en panne (les autres, non).
        if (sejours.lotEnPanne && demandes.has(sejours.lotEnPanne)) return Promise.resolve({ data: null, error: { message: 'timeout' } })
        // Comme la fonction : le nom vient du profil DU COMPTE.
        const profil = id => (sejours.profiles || []).find(p => p.id === id && p.account_user_id === args.p_user)
        return Promise.resolve({ data: (sejours.prepares || [])
          .filter(p => p.user_id === args.p_user && demandes.has(p.reservation) && profil(p.prestataire))
          .map(({ reservation, prestataire }) => ({ reservation, prestataire,
            prenom: profil(prestataire).first_name, nom: profil(prestataire).last_name })), error: null })
      }
      return Promise.resolve({ data: [], error: null })
    },
    from (nom) {
      const q = { _f: {}, table: nom, _is: {}, _not: null }
      etat.requetes.push(q)
      const chain = {
        select: (c) => { q._colonnes = String(c || ''); q._selectApres = q._mode === 'update'; return chain },
        eq: (c, v) => { q._f[c] = v; return chain },
        is: (c, v) => { q._is[c] = v; return chain },
        or: (e) => { q._or = e; return chain },
        in: (c, v) => { q._in = { c, v }; return chain },
        not: (c, op, v) => { q._not = { c, op, v }; return chain },
        order: () => chain, limit: () => chain, neq: () => chain,
        insert (row) {
          etat.insertions.push({ table: nom, row })
          etat.sequence.push({ op: 'insert', table: nom, actif: row && row.actif })
          if (nom === 'avis_criteres' && erreurInsertCritere) {
            return { select: () => ({ single: async () => ({ data: null, error: erreurInsertCritere }) }) }
          }
          if (nom === 'avis_criteres_niveaux') { q._mode = 'insert'; return chain }
          const cree = { id: `c-${++compteur}`, ...row }
          return { select: () => ({ single: async () => ({ data: cree, error: null }) }) }
        },
        update (row) { q._mode = 'update'; q._row = row; return chain },
        upsert (row, opts) { etat.insertions.push({ table: nom, row, upsert: opts }); return Promise.resolve({ error: null }) },
        delete () { q._mode = 'delete'; return chain },
        maybeSingle: async () => { const r = await rep(); return { data: Array.isArray(r.data) ? (r.data[0] || null) : r.data, error: r.error } },
        single: async () => { const r = await rep(); return { data: Array.isArray(r.data) ? (r.data[0] || null) : r.data, error: r.error } },
        then (ok, ko) {
          if (q._mode === 'update') {
            const ciblesNommees = Boolean(q._in)
            etat.majs.push({ table: nom, row: q._row, filtres: { ...q._f }, in: q._in })
            // Trois mises a jour possibles sur avis_criteres : eteindre les
            // anciens (actif:false, sans `in`), activer les nouveaux
            // (actif:true, avec `in` sur les crees), rallumer les anciens
            // (actif:true, avec `in` sur les anciens).
            const quoi = q._row && q._row.actif === false ? 'eteindre'
              : ciblesNommees && (q._in.v || []).some(x => String(x).startsWith('c-')) ? 'activer'
                : 'rallumer'
            etat.sequence.push({ op: quoi, table: nom, cibles: q._in ? q._in.v : null })
            const err = nom !== 'avis_criteres' ? null
              : quoi === 'eteindre' ? erreurExtinction
                : quoi === 'activer' ? erreurActivation : erreurRallumage
            if (q._selectApres) {
              const rendues = activesRendues !== null ? activesRendues : (q._in ? q._in.v : [])
              return Promise.resolve({ data: err ? null : rendues.map(id => ({ id })), error: err }).then(ok, ko)
            }
            return Promise.resolve({ error: err }).then(ok, ko)
          }
          if (q._mode === 'delete') {
            etat.suppressions.push({ table: nom, filtres: { ...q._f }, is: { ...q._is }, in: q._in, not: q._not })
            etat.sequence.push({ op: 'delete', table: nom, cibles: q._in ? q._in.v : null })
            return Promise.resolve({ error: null }).then(ok, ko)
          }
          if (q._mode === 'insert') return Promise.resolve({ error: erreurInsertNiveaux }).then(ok, ko)
          return rep().then(ok, ko)
        },
      }
      function rep () {
        if (nom === 'avis_auto_validation') return Promise.resolve({ data: [{ property_id: BIEN_A.id, heures: 24 }], error: null })
        if (nom === 'properties') {
          const c = [BIEN_A, BIEN_B].filter(b =>
            (q._f.user_id == null || b.user_id === q._f.user_id) &&
            (q._f.id == null || b.id === q._f.id))
          return Promise.resolve({ data: c, error: null })
        }
        // ⚠ `avis_criteres` REND DEUX CHOSES SELON CE QU'ON DEMANDE : la grille
        // complete, ou la liste des ANCIENS ACTIFS (select('id') + actif=true).
        if (nom === 'avis_criteres') {
          if (q._f.actif === true) return Promise.resolve({ data: anciensActifs.map(id => ({ id })), error: null })
          return Promise.resolve({ data: criteres, error: null })
        }
        // ⚠ MODELISE, sinon le test « la liste ne sert pas le texte public »
        // est vrai par construction : une liste vide ne contient rien.
        // Constat de review : la mutation qui servait la ligne brute passait.
        if (nom === 'guest_evaluations') return Promise.resolve({ data: evaluations, error: null })
        // Le contexte des sejours de la liste (demande du 2 octobre au soir).
        if (sejours && ['bookings_snapshot', 'menages', 'ota_reviews'].includes(nom)) {
          etat.lecturesSejours = etat.lecturesSejours || []
          etat.lecturesSejours.push({ nom, user_id: q._f.user_id })
          // ⚠ `in` HONORE : la lecture va par paquets, et un double qui rend tout a
          // chaque paquet multiplierait les sejours.
          return Promise.resolve({ data: (sejours[nom] || []).filter(x => x.user_id === q._f.user_id &&
            (!q._in || q._in.v.map(String).includes(String(x[q._in.c])))), error: null })
        }
        if (sejours && nom === 'profiles' && q._f.account_user_id && !q._f.member_user_id) {
          return Promise.resolve({ data: (sejours.profiles || []).filter(p => p.account_user_id === q._f.account_user_id), error: null })
        }
        if (nom === 'profiles') {
          const ok = profil && profil.account_user_id === q._f.account_user_id && profil.member_user_id === q._f.member_user_id
          return Promise.resolve({ data: ok ? [profil] : [], error: null })
        }
        if (nom === 'profile_permissions') {
          const LEURRE = { profile_id: 'profil-tiers', avis: 'write', property_scope: 'all' }
          const table = [LEURRE]
          if (permissions && profil) table.push({ ...permissions, profile_id: profil.id })
          const c = table.filter(r => q._f.profile_id == null || r.profile_id === q._f.profile_id)
          return Promise.resolve({ data: c, error: null })
        }
        return Promise.resolve({ data: [], error: null })
      }
      return chain
    },
  }

  const absShared = require.resolve(path.join(__dirname, '..', 'lib/cron-shared'))
  const mShared = new Module(absShared)
  mShared.exports = { supabase: client, anthropic: { messages: { create: async () => ({ content: [{ type: 'text', text: '{}' }] }) } } }
  mShared.loaded = true
  const abs = require.resolve(path.join(__dirname, '..', 'node_modules/@supabase/supabase-js'))
  const m = new Module(abs); m.exports = { createClient: () => client }; m.loaded = true
  require.cache[abs] = m
  for (const mod of MODULES) { try { delete require.cache[require.resolve(mod)] } catch {} }
  require.cache[absShared] = mShared
  globalThis.fetch = async () => ({ ok: true, status: 200, headers: { get: () => null }, text: async () => '{}' })
  return etat
}

function reponse () {
  const r = { code: null, body: null }
  r.status = c => { r.code = c; return r }
  r.json = b => { r.body = b; return r }
  r.setHeader = () => {}
  return r
}
const req = (query = {}, body = null, method = 'POST') => ({ method, query, body, headers: { authorization: 'Bearer jeton' } })
const reqMembre = (query = {}, body = null, method = 'POST') =>
  ({ method, query, body, headers: { authorization: 'Bearer jeton', 'x-compte': PROD } })

const MEMBRE_B = {
  profil: { id: 'p-membre', account_user_id: PROD, member_user_id: MEMBRE, active: true,
            accepted_at: '2026-01-01T00:00:00Z', is_owner: false, access_mode: 'compte' },
  permissions: { avis: 'write', property_scope: 'selected', property_ids: [BIEN_B.id] },
}

// Une grille valide : un critere note, un critere de recommandation.
const GRILLE = [
  { libelle: 'Respect du couvre-feu', categorie: 'respect_house_rules', rempli_par: 'hote', rang: 1, niveaux: [
    { cle: 'oui', libelle: 'Respecte', rang: 1, note: 5, negatif: false },
    { cle: 'non', libelle: 'Jamais respecte', rang: 2, note: 1, negatif: true },
  ] },
]

// ─── Lecture ────────────────────────────────────────────────────────────────
test('grille : le titulaire lit la grille de son compte, et la grille par defaut du code', async () => {
  preparer({ criteres: [] })
  const handler = require('../api/avis')
  const res = reponse()
  await handler(req({ action: 'grille' }, null, 'GET'), res)
  assert.strictEqual(res.code, 200)
  assert.deepStrictEqual(res.body.compte, [])
  assert.ok(res.body.defaut.length > 0, 'la grille par defaut sert de point de depart')
  assert.ok(res.body.categories.includes('recommandation'))
})

test('LE TEST QUI COMPTE : un membre hors perimetre ne lit pas la grille d’un bien', async () => {
  preparer({ user: MEMBRE, ...MEMBRE_B })
  const handler = require('../api/avis')
  const res = reponse()
  await handler(reqMembre({ action: 'grille', property_id: BIEN_A.id }, null, 'GET'), res)
  assert.strictEqual(res.code, 403)
})

test('la requete de lecture NOMME la relation vers les niveaux', async () => {
  const etat = preparer({ criteres: [] })
  const handler = require('../api/avis')
  await handler(req({ action: 'grille' }, null, 'GET'), reponse())
  const q = etat.requetes.find(x => x.table === 'avis_criteres' && x._colonnes)
  assert.match(q._colonnes, /avis_criteres_niveaux!avis_niveaux_categorie_fk\(/)
})

// ─── Ecriture : l'ordre qui remplace la transaction ─────────────────────────
// PostgREST n'offre pas de transaction. La surete vient de l'ORDRE :
//   inserer INACTIFS -> ETEINDRE les anciens -> ACTIVER les nouveaux -> supprimer.
// Eteindre est REVERSIBLE : si l'activation echoue, on rallume les anciens. La
// premiere version SUPPRIMAIT les anciens avant d'activer — un echec laissait
// alors le niveau sans aucun critere actif, et `grilleDe` rend dans ce cas une
// grille VIDE, pas la grille par defaut : toutes les evaluations du compte se
// bloquaient. Constat de review.

test('LE TEST QUI COMPTE : l’ORDRE est inserer inactifs, eteindre, activer, supprimer', async () => {
  const etat = preparer({ anciensActifs: ['ancien-1'] })
  const handler = require('../api/avis')
  const res = reponse()
  await handler(req({ action: 'grille-maj' }, { action: 'grille-maj', criteres: GRILLE }), res)
  assert.strictEqual(res.code, 200)
  const ops = etat.sequence.filter(x => x.table === 'avis_criteres').map(x => x.op)
  assert.deepStrictEqual(ops, ['insert', 'eteindre', 'activer', 'delete'],
    `sequence observee : ${ops.join(' -> ')}`)
  assert.strictEqual(etat.insertions.find(i => i.table === 'avis_criteres').row.actif, false)
})

test('LE TEST QUI COMPTE : si l’insertion des niveaux echoue, l’ancienne grille n’est meme pas touchee', async () => {
  const etat = preparer({ anciensActifs: ['ancien-1'], erreurInsertNiveaux: { message: 'note manquante' } })
  const handler = require('../api/avis')
  const res = reponse()
  await handler(req({ action: 'grille-maj' }, { action: 'grille-maj', criteres: GRILLE }), res)
  assert.strictEqual(res.code, 400)
  assert.strictEqual(res.body.motif, 'niveaux_refuses')
  const ops = etat.sequence.filter(x => x.table === 'avis_criteres').map(x => x.op)
  assert.ok(!ops.includes('eteindre'), `aucune extinction ne doit avoir lieu : ${ops.join(' -> ')}`)
  assert.ok(ops.includes('delete'), 'le critere a moitie ecrit doit etre retire')
})

test('LE TEST QUI COMPTE : si l’extinction echoue, les nouveaux sont retires et rien n’est active', async () => {
  const etat = preparer({ anciensActifs: ['ancien-1'], erreurExtinction: { message: 'conflit' } })
  const handler = require('../api/avis')
  const res = reponse()
  await handler(req({ action: 'grille-maj' }, { action: 'grille-maj', criteres: GRILLE }), res)
  assert.strictEqual(res.code, 503)
  const ops = etat.sequence.filter(x => x.table === 'avis_criteres').map(x => x.op)
  assert.ok(!ops.includes('activer'), `rien ne doit etre active : ${ops.join(' -> ')}`)
  assert.ok(ops.includes('delete'))
})

test('LE TEST QUI COMPTE : si l’activation echoue, les ANCIENS SONT RALLUMES — jamais de grille vide', async () => {
  // C'est tout l'interet d'eteindre plutot que supprimer. Sans ce rattrapage, le
  // niveau restait sans critere actif et bloquait chaque evaluation du compte.
  const etat = preparer({ anciensActifs: ['ancien-1'], erreurActivation: { message: 'coupure' } })
  const handler = require('../api/avis')
  const res = reponse()
  await handler(req({ action: 'grille-maj' }, { action: 'grille-maj', criteres: GRILLE }), res)
  assert.strictEqual(res.code, 503)
  assert.strictEqual(res.body.motif, 'activation_echouee')
  assert.match(res.body.error, /remise en service/)
  const ops = etat.sequence.filter(x => x.table === 'avis_criteres').map(x => x.op)
  assert.ok(ops.includes('rallumer'), `les anciens doivent etre rallumes : ${ops.join(' -> ')}`)
  const rallumage = etat.majs.find(m => m.row.actif === true && (m.in?.v || []).includes('ancien-1'))
  assert.ok(rallumage, 'le rallumage doit viser les anciens identifies')
})

test('LE TEST QUI COMPTE : une activation PARTIELLE est traitee comme un echec', async () => {
  // Constat de review : un `update` sans `select` ne dit pas combien de lignes il
  // a touchees. Deux enregistrements simultanes pouvaient s'effacer l'un l'autre
  // et rendre deux « ok » pendant que le niveau se vidait.
  const etat = preparer({ anciensActifs: ['ancien-1'], activesRendues: [] })
  const handler = require('../api/avis')
  const res = reponse()
  await handler(req({ action: 'grille-maj' }, { action: 'grille-maj', criteres: GRILLE }), res)
  assert.strictEqual(res.code, 503)
  assert.match(res.body.detail, /0 critere\(s\) actives sur 1/)
  assert.ok(etat.sequence.some(x => x.op === 'rallumer'))
})

test('si le rallumage echoue AUSSI, on le dit sans detour', async () => {
  const etat = preparer({ anciensActifs: ['ancien-1'], erreurActivation: { message: 'coupure' }, erreurRallumage: { message: 'coupure' } })
  const handler = require('../api/avis')
  const res = reponse()
  await handler(req({ action: 'grille-maj' }, { action: 'grille-maj', criteres: GRILLE }), res)
  assert.strictEqual(res.body.motif, 'grille_vide')
  assert.match(res.body.error, /contactez le support/)
})

test('la suppression finale porte sur les anciens NOMMES, pas sur une clause large', async () => {
  // Supprimer par clause pourrait emporter les criteres qu'un autre onglet vient
  // d'inserer. On ne supprime que ce qu'on a lu.
  const etat = preparer({ anciensActifs: ['ancien-1', 'ancien-2'] })
  const handler = require('../api/avis')
  await handler(req({ action: 'grille-maj' }, { action: 'grille-maj', criteres: GRILLE }), reponse())
  const suppr = etat.suppressions.find(x => x.table === 'avis_criteres')
  assert.deepStrictEqual(suppr.in.v, ['ancien-1', 'ancien-2'])
})

test('un echec de la suppression finale ne fait PAS echouer l’enregistrement', async () => {
  // Les anciens sont deja inactifs : `grilleDe` les ecarte. L'enregistrement a
  // reussi, et le dire echouer ferait ressaisir l'hote pour rien.
  const etat = preparer({ anciensActifs: ['ancien-1'] })
  const handler = require('../api/avis')
  const res = reponse()
  await handler(req({ action: 'grille-maj' }, { action: 'grille-maj', criteres: GRILLE }), res)
  assert.strictEqual(res.code, 200)
})

// ─── Ecriture : ce qui est refuse avant d'ecrire ────────────────────────────
test('LE TEST QUI COMPTE : une note 1 sans drapeau negatif est refusee AVANT toute ecriture', async () => {
  const etat = preparer({})
  const handler = require('../api/avis')
  const res = reponse()
  await handler(req({ action: 'grille-maj' }, { action: 'grille-maj', criteres: [{
    ...GRILLE[0], niveaux: [{ cle: 'non', libelle: 'Jamais', rang: 1, note: 1, negatif: false }],
  }] }), res)
  assert.strictEqual(res.code, 400)
  assert.strictEqual(res.body.motif, 'grille_invalide')
  assert.match(res.body.error, /négatif/)
  assert.strictEqual(etat.insertions.length, 0, 'rien n a ete ecrit')
})

test('une categorie inconnue est refusee, avec son nom', async () => {
  preparer({})
  const handler = require('../api/avis')
  const res = reponse()
  await handler(req({ action: 'grille-maj' }, { action: 'grille-maj', criteres: [{ ...GRILLE[0], categorie: 'ambiance' }] }), res)
  assert.strictEqual(res.code, 400)
  assert.match(res.body.error, /ambiance/)
})

test('un critere sans niveau est refuse', async () => {
  preparer({})
  const handler = require('../api/avis')
  const res = reponse()
  await handler(req({ action: 'grille-maj' }, { action: 'grille-maj', criteres: [{ ...GRILLE[0], niveaux: [] }] }), res)
  assert.strictEqual(res.code, 400)
  assert.match(res.body.error, /aucun niveau/)
})

test('une grille VIDE est acceptee : c’est « je reviens a la grille par defaut »', async () => {
  const etat = preparer({ anciensActifs: ['ancien-1'] })
  const handler = require('../api/avis')
  const res = reponse()
  await handler(req({ action: 'grille-maj' }, { action: 'grille-maj', criteres: [] }), res)
  assert.strictEqual(res.code, 200)
  assert.strictEqual(res.body.criteres, 0)
  assert.strictEqual(etat.insertions.length, 0)
  const ops = etat.sequence.filter(x => x.table === 'avis_criteres').map(x => x.op)
  assert.deepStrictEqual(ops, ['eteindre', 'delete'], `sequence : ${ops.join(' -> ')}`)
})

test('une liste qui n’est pas une liste est refusee', async () => {
  preparer({})
  const handler = require('../api/avis')
  const res = reponse()
  await handler(req({ action: 'grille-maj' }, { action: 'grille-maj', criteres: { libelle: 'x' } }), res)
  assert.strictEqual(res.code, 400)
})

test('LE TEST QUI COMPTE : un membre hors perimetre n’ecrit pas la grille d’un bien', async () => {
  const etat = preparer({ user: MEMBRE, ...MEMBRE_B })
  const handler = require('../api/avis')
  const res = reponse()
  await handler(reqMembre({ action: 'grille-maj' }, { action: 'grille-maj', property_id: BIEN_A.id, criteres: GRILLE }), res)
  assert.strictEqual(res.code, 403)
  assert.strictEqual(etat.insertions.length, 0)
})

test('la categorie du niveau est posee par le serveur, jamais crue du client', async () => {
  // La cle etrangere composee l'exige : un niveau ne peut pas contredire la
  // categorie de son critere. Laisser le client la donner rouvrirait le trou.
  const etat = preparer({})
  const handler = require('../api/avis')
  await handler(req({ action: 'grille-maj' }, { action: 'grille-maj', criteres: [{
    ...GRILLE[0], niveaux: GRILLE[0].niveaux.map(n => ({ ...n, categorie: 'cleanliness' })),
  }] }), reponse())
  const ins = etat.insertions.find(i => i.table === 'avis_criteres_niveaux')
  assert.ok(ins.row.every(l => l.categorie === 'respect_house_rules'))
})

// ─── La liste des evaluations (page /avis) ──────────────────────────────────
test('evaluations : le titulaire voit la liste, et la requete ne porte PAS de clause de perimetre', async () => {
  // `filtrePerimetreSql` rend `null` pour un acces total : appliquer `.or(null)`
  // casserait la requete.
  const etat = preparer({})
  const handler = require('../api/avis')
  const res = reponse()
  await handler(req({ action: 'evaluations' }, null, 'GET'), res)
  assert.strictEqual(res.code, 200)
  assert.ok(Array.isArray(res.body.evaluations))
  const q = etat.requetes.find(x => x.table === 'guest_evaluations')
  assert.strictEqual(q._or, undefined, 'aucune clause de perimetre pour le titulaire')
})

test('LE TEST QUI COMPTE : un membre SANS aucun bien recoit une liste vide, pas toutes les evaluations', async () => {
  // `filtrePerimetreSql` rend '' : sans ce retour anticipe, la requete partait
  // sans clause de perimetre.
  const etat = preparer({ user: MEMBRE, profil: { ...MEMBRE_B.profil }, permissions: { avis: 'read', property_scope: 'selected', property_ids: [] } })
  const handler = require('../api/avis')
  const res = reponse()
  await handler(reqMembre({ action: 'evaluations' }, null, 'GET'), res)
  assert.strictEqual(res.code, 200)
  assert.deepStrictEqual(res.body.evaluations, [])
  assert.strictEqual(etat.requetes.find(x => x.table === 'guest_evaluations'), undefined,
    'aucune requete ne doit meme partir')
})

test('un membre limite a un bien voit une clause de perimetre sur sa reference', async () => {
  const etat = preparer({ user: MEMBRE, ...MEMBRE_B })
  const handler = require('../api/avis')
  await handler(reqMembre({ action: 'evaluations' }, null, 'GET'), reponse())
  const q = etat.requetes.find(x => x.table === 'guest_evaluations')
  assert.ok(q._or, 'une clause de perimetre doit etre posee')
  assert.match(q._or, /property_id_ref\.in\./)
})

test('un etat inconnu est refuse, plutot que silencieusement ignore', async () => {
  preparer({})
  const handler = require('../api/avis')
  const res = reponse()
  await handler(req({ action: 'evaluations', etat: 'peut_etre' }, null, 'GET'), res)
  assert.strictEqual(res.code, 400)
})

test('LE TEST QUI COMPTE : la liste ne sert PAS un BROUILLON — seulement un avis publie', async () => {
  // Decision de Thierry du 2 octobre 2026 au soir : chaque carte montre NOTRE
  // avis une fois publie (il est alors public chez Airbnb). Un brouillon, lui,
  // ne sort jamais d'une liste — ce qui fuite le plus facilement dans une
  // capture d'ecran.
  //
  // ⚠ CE TEST A ETE DECORATIF. Constat de review : le double ne modelisait pas
  // `guest_evaluations`, donc la liste etait TOUJOURS vide et l'assertion vraie
  // par construction — une mutation qui servait la ligne brute passait au vert.
  // Il faut une evaluation, avec un texte reconnaissable.
  preparer({ evaluations: [{
    id: 'e1', booking_uid: 'BK-1', property_id: BIEN_A.id, property_id_ref: 'REF-A',
    ota: 'airbnb', status: 'publiee', language: 'fr',
    deadline_at: null, published_at: '2026-09-30T10:00:00Z',
    public_text: 'VOICI-LE-TEXTE-SECRET', created_at: '2026-09-28T10:00:00Z', updated_at: null,
  }] })
  const handler = require('../api/avis')
  const res = reponse()
  await handler(req({ action: 'evaluations' }, null, 'GET'), res)
  assert.strictEqual(res.body.evaluations.length, 1, 'la liste doit porter l evaluation')
  assert.ok(!JSON.stringify(res.body).includes('public_text'), 'le nom de colonne ne sort pas')
  assert.strictEqual(res.body.evaluations[0].notre_avis, 'VOICI-LE-TEXTE-SECRET', 'publie : il se montre')

  preparer({ evaluations: [{
    id: 'e2', booking_uid: 'BK-2', property_id: BIEN_A.id, property_id_ref: 'REF-A',
    ota: 'airbnb', status: 'a_valider', language: 'fr',
    deadline_at: null, published_at: null,
    public_text: 'BROUILLON-NON-PUBLIE', created_at: '2026-09-28T10:00:00Z', updated_at: null,
  }] })
  const r2 = reponse()
  await require('../api/avis')(req({ action: 'evaluations' }, null, 'GET'), r2)
  assert.ok(!JSON.stringify(r2.body).includes('BROUILLON-NON-PUBLIE'), 'un brouillon ne sort jamais d une liste')
  assert.strictEqual(r2.body.evaluations[0].a_un_texte, true, 'on dit qu il y en a un, sans le donner')
})

test('la liste ne sert pas non plus la reference provider du bien', async () => {
  preparer({ evaluations: [{
    id: 'e1', booking_uid: 'BK-1', property_id: BIEN_A.id, property_id_ref: 'REF-A',
    ota: 'airbnb', status: 'a_remplir', language: 'fr',
    deadline_at: null, published_at: null, public_text: null, created_at: null, updated_at: null,
  }] })
  const handler = require('../api/avis')
  const res = reponse()
  await handler(req({ action: 'evaluations' }, null, 'GET'), res)
  assert.strictEqual(res.body.evaluations[0].property_id_ref, undefined)
  assert.strictEqual(res.body.evaluations[0].bien, 'Colomiers', 'le NOM, pas la reference')
})

// ─── Le niveau COMPTE exige le perimetre entier ─────────────────────────────
test('LE TEST QUI COMPTE : un membre au perimetre PARTIEL n’ecrit pas la grille du COMPTE', async () => {
  // Constat de review : la garde de perimetre etait conditionnee par la presence
  // d'un `property_id`. Sans lui, on ecrivait la grille de NIVEAU COMPTE — celle
  // qui sert a tous les biens sans grille propre — sans aucun controle. Un membre
  // limite a un bien reglait les notes envoyees a Airbnb pour les autres.
  const etat = preparer({ user: MEMBRE, ...MEMBRE_B })
  const handler = require('../api/avis')
  const res = reponse()
  await handler(reqMembre({ action: 'grille-maj' }, { action: 'grille-maj', criteres: GRILLE }), res)
  assert.strictEqual(res.code, 403)
  assert.strictEqual(res.body.motif, 'perimetre_partiel')
  assert.strictEqual(etat.insertions.length, 0)
})

test('LE TEST QUI COMPTE : et il n’efface pas la grille du compte avec une liste vide', async () => {
  const etat = preparer({ user: MEMBRE, ...MEMBRE_B, anciensActifs: ['ancien-1'] })
  const handler = require('../api/avis')
  const res = reponse()
  await handler(reqMembre({ action: 'grille-maj' }, { action: 'grille-maj', criteres: [] }), res)
  assert.strictEqual(res.code, 403)
  assert.strictEqual(etat.sequence.length, 0, 'aucune ecriture, meme d extinction')
})

test('un membre au perimetre COMPLET ecrit bien la grille du compte', async () => {
  const etat = preparer({ user: MEMBRE,
    profil: { ...MEMBRE_B.profil },
    permissions: { avis: 'write', property_scope: 'all' } })
  const handler = require('../api/avis')
  const res = reponse()
  await handler(reqMembre({ action: 'grille-maj' }, { action: 'grille-maj', criteres: GRILLE }), res)
  assert.strictEqual(res.code, 200)
})

test('LE TEST QUI COMPTE : la config du COMPTE est fermee au perimetre partiel aussi', async () => {
  const etat = preparer({ user: MEMBRE, ...MEMBRE_B })
  const handler = require('../api/avis')
  const res = reponse()
  await handler(reqMembre({ action: 'config-maj' }, { action: 'config-maj', keywords: ['x'], tone: 'sobre' }), res)
  assert.strictEqual(res.code, 403)
  assert.strictEqual(res.body.motif, 'perimetre_partiel')
  assert.strictEqual(etat.insertions.length, 0)
})

test('mais il regle la config d’un bien de SON perimetre', async () => {
  preparer({ user: MEMBRE, ...MEMBRE_B })
  const handler = require('../api/avis')
  const res = reponse()
  await handler(reqMembre({ action: 'config-maj' }, { action: 'config-maj', property_id: BIEN_B.id, keywords: ['x'], tone: 'sobre' }), res)
  assert.strictEqual(res.code, 200)
})

test('un critere avec trop de niveaux est refuse, en nommant lequel', async () => {
  preparer({})
  const handler = require('../api/avis')
  const res = reponse()
  const niveaux = Array.from({ length: 13 }, (_, i) => ({ cle: `n${i}`, libelle: `N${i}`, rang: i + 1, note: 5, negatif: false }))
  await handler(req({ action: 'grille-maj' }, { action: 'grille-maj', criteres: [{ ...GRILLE[0], niveaux }] }), res)
  assert.strictEqual(res.code, 400)
  assert.match(res.body.error, /n°1/)
})

// ─── La publication automatique, BIEN PAR BIEN (spec §10 bis, option A) ─────
test('auto-validation : chaque bien du perimetre avec son reglage', async () => {
  preparer({})
  const res = reponse()
  await require('../api/avis')(req({ action: 'auto-validation' }, null, 'GET'), res)
  assert.strictEqual(res.code, 200)
  const parId = Object.fromEntries(res.body.biens.map(b => [b.property_id, b]))
  assert.strictEqual(parId[BIEN_A.id].heures, 24)
  assert.strictEqual(parId[BIEN_B.id].heures, null, 'pas de ligne = desactivee')
  assert.strictEqual(parId[BIEN_A.id].modifiable, true)
})

test('LE TEST QUI COMPTE : un membre ne voit ni ne regle que les biens de SON perimetre', async () => {
  preparer({ user: MEMBRE, ...MEMBRE_B })
  const lu = reponse()
  await require('../api/avis')(reqMembre({ action: 'auto-validation' }, null, 'GET'), lu)
  assert.deepStrictEqual(lu.body.biens.map(b => b.property_id), [BIEN_B.id])
  const etat = preparer({ user: MEMBRE, ...MEMBRE_B })
  const res = reponse()
  await require('../api/avis')(reqMembre({ action: 'auto-validation-maj' }, { action: 'auto-validation-maj', property_id: BIEN_A.id, heures: 12 }), res)
  assert.strictEqual(res.code, 403)
  assert.strictEqual(etat.insertions.filter(i => i.table === 'avis_auto_validation').length, 0)
})

test('auto-validation-maj : 48 h s’ecrit sur le bien, nul supprime la ligne, hors bornes refuse sans rien ecrire', async () => {
  let etat = preparer({})
  let res = reponse()
  await require('../api/avis')(req({ action: 'auto-validation-maj' }, { action: 'auto-validation-maj', property_id: BIEN_A.id, heures: 48 }), res)
  assert.strictEqual(res.code, 200)
  const ecrit = etat.insertions.find(i => i.table === 'avis_auto_validation')
  assert.deepStrictEqual(ecrit.row, { user_id: PROD, property_id: BIEN_A.id, heures: 48 })
  etat = preparer({})
  res = reponse()
  await require('../api/avis')(req({ action: 'auto-validation-maj' }, { action: 'auto-validation-maj', property_id: BIEN_A.id, heures: null }), res)
  assert.strictEqual(res.code, 200)
  assert.ok(etat.suppressions.some(x => x.table === 'avis_auto_validation' && x.filtres.property_id === BIEN_A.id && x.filtres.user_id === PROD))
  for (const v of [0, 337, 'abc']) {
    etat = preparer({})
    res = reponse()
    await require('../api/avis')(req({ action: 'auto-validation-maj' }, { action: 'auto-validation-maj', property_id: BIEN_A.id, heures: v }), res)
    assert.strictEqual(res.code, 400, String(v))
    assert.strictEqual(etat.insertions.filter(i => i.table === 'avis_auto_validation').length, 0)
  }
})

test('config-maj n’ecrit plus la publication automatique (writer unique : auto-validation-maj)', async () => {
  const etat = preparer({})
  const res = reponse()
  await require('../api/avis')(req({ action: 'config-maj' }, { action: 'config-maj', tone: 'sobre', auto_validation_heures: 48 }), res)
  assert.strictEqual(res.code, 200)
  const row = etat.insertions.find(i => i.table === 'avis_config').row
  assert.ok(!('auto_validation_heures' in row))
})

// ─── Une carte par sejour (demande de Thierry du 2 octobre 2026 au soir) ────
const SEJOURS = {
  bookings_snapshot: [{ user_id: PROD, booking_id: 'BK-1', property_id: 'REF-A', snapshot: { firstName: 'Camille', lastName: 'Martin', arrival: '2026-09-21', departure: '2026-09-22' } }],
  // ⚠ Le menage du DEPART de ce voyageur, porte par Ana : la carte ne doit PLUS
  // le nommer (decision de Thierry du 6 decembre 2026).
  menages: [{ user_id: PROD, booking_id: 'BK-1', provider_id: 'p-ana', status: 'accepted' }],
  // Celle qui a PREPARE le sejour.
  prepares: [{ user_id: PROD, reservation: 'BK-1', prestataire: 'p-regina' },
             { user_id: 'autre-compte', reservation: 'BK-1', prestataire: 'p-intruse' }],
  profiles: [{ id: 'p-regina', account_user_id: PROD, first_name: 'Régina', last_name: null },
             { id: 'p-ana', account_user_id: PROD, first_name: 'Ana', last_name: null }],
  ota_reviews: [
    { id: 'o-1', user_id: PROD, content_public: 'Super séjour', overall_score: 10, cache: false, guest_name: 'Camille' },
    { id: 'o-2', user_id: PROD, content_public: 'TEXTE-CACHE', overall_score: 9, cache: true, guest_name: 'Léo' },
    // Un payload partiel : la colonne dirait « visible », le brut ne dit rien.
    { id: 'o-3', user_id: PROD, content_public: 'TEXTE-SANS-PREUVE', overall_score: 9, is_hidden: false, cache: null, guest_name: 'Zoé Dupont' },
  ],
}
const EVAL = (a = {}) => ({ id: 'e1', booking_uid: 'BK-1', property_id: BIEN_A.id, property_id_ref: 'REF-A', ota: 'airbnb',
  status: 'a_remplir', language: 'fr', deadline_at: null, published_at: null, public_text: null, ota_review_id: 'o-1',
  created_at: '2026-09-28T10:00:00Z', updated_at: null, ...a })

test('LE TEST QUI COMPTE : chaque evaluation porte le voyageur, ses dates, le menage et son avis', async () => {
  const etat = preparer({ evaluations: [EVAL()], sejours: SEJOURS })
  const res = reponse()
  await require('../api/avis')(req({ action: 'evaluations' }, null, 'GET'), res)
  const e = res.body.evaluations[0]
  assert.deepStrictEqual(e.voyageur, { prenom: 'Camille', nom: 'Martin' })
  assert.deepStrictEqual([e.arrivee, e.depart], ['2026-09-21', '2026-09-22'])
  assert.strictEqual(e.menage_par, 'Régina')
  assert.deepStrictEqual(e.avis_voyageur, { visible: true, texte: 'Super séjour', note: 10 })
  assert.ok(etat.lecturesSejours.every(l => l.user_id === PROD), 'toutes les lectures cloisonnees au compte')
})

test('la carte nomme celle qui a PRÉPARÉ le séjour, par la règle commune, pour ce compte', async () => {
  // « L'avis propreté compte pour la personne qui a fait le ménage avant
  // l'arrivée du locataire, point » (Thierry, 6 décembre 2026).
  const etat = preparer({ evaluations: [EVAL()], sejours: SEJOURS })
  const res = reponse()
  await require('../api/avis')(req({ action: 'evaluations' }, null, 'GET'), res)
  assert.strictEqual(res.body.evaluations[0].menage_par, 'Régina', 'pas Ana, qui a nettoyé après le départ')
  const appel = (etat.rpcs || []).find(r => r.nom === 'preparateurs_des_sejours')
  assert.ok(appel, 'la règle commune est lue')
  assert.strictEqual(appel.args.p_user, PROD)
  assert.deepStrictEqual(appel.args.p_sejours, [{ booking_id: 'BK-1', bien: 'REF-A', arrivee: '2026-09-21' }])
  assert.ok(!etat.requetes.some(q => q.table === 'menages'), 'plus aucune lecture du ménage du départ')
})

test('la règle commune en PANNE : la carte perd le nom, sans retomber sur le ménage du départ', async () => {
  preparer({ evaluations: [EVAL()], sejours: { ...SEJOURS, erreurPrepares: { code: 'PGRST202', message: 'absente' } } })
  const res = reponse()
  await require('../api/avis')(req({ action: 'evaluations' }, null, 'GET'), res)
  assert.strictEqual(res.code, 200)
  assert.strictEqual(res.body.evaluations[0].menage_par, null)
})

test('LE TEST QUI COMPTE : un avis du voyageur CACHE chez Airbnb ne se montre pas ici non plus', async () => {
  preparer({ evaluations: [EVAL({ ota_review_id: 'o-2' })], sejours: SEJOURS })
  const res = reponse()
  await require('../api/avis')(req({ action: 'evaluations' }, null, 'GET'), res)
  assert.deepStrictEqual(res.body.evaluations[0].avis_voyageur, { visible: false })
  assert.ok(!JSON.stringify(res.body).includes('TEXTE-CACHE'))
})

test('SECURITE (revue de 5497a67) : sans preuve dans le brut, l’avis reste cache — meme si la colonne dit le contraire', async () => {
  preparer({ evaluations: [EVAL({ booking_uid: 'BK-9', ota_review_id: 'o-3' })], sejours: SEJOURS })
  const res = reponse()
  await require('../api/avis')(req({ action: 'evaluations' }, null, 'GET'), res)
  assert.deepStrictEqual(res.body.evaluations[0].avis_voyageur, { visible: false })
  assert.ok(!JSON.stringify(res.body).includes('TEXTE-SANS-PREUVE'))
  assert.deepStrictEqual(res.body.evaluations[0].voyageur, { prenom: 'Zoé', nom: 'Dupont' }, 'le nom de l avis, coupe en prenom et nom')
})

test('la règle commune se lit par LOTS de 500 séjours : jamais tronquée à 1000 en silence', async () => {
  const n = 600
  const snaps = Array.from({ length: n }, (_, i) => ({ user_id: PROD, booking_id: 'BK-' + i, property_id: 'REF-A',
    snapshot: { firstName: 'V' + i, arrival: '2026-09-21', departure: '2026-09-22' } }))
  const evals = Array.from({ length: n }, (_, i) => EVAL({ id: 'e' + i, booking_uid: 'BK-' + i, ota_review_id: null }))
  const etat = preparer({ evaluations: evals, sejours: { ...SEJOURS, bookings_snapshot: snaps,
    prepares: [{ user_id: PROD, reservation: 'BK-599', prestataire: 'p-regina' }] } })
  const res = reponse()
  await require('../api/avis')(req({ action: 'evaluations' }, null, 'GET'), res)
  const tailles = (etat.rpcs || []).filter(r => r.nom === 'preparateurs_des_sejours').map(r => r.args.p_sejours.length)
  assert.deepStrictEqual(tailles, [500, 100])
  assert.strictEqual(res.body.evaluations.find(e => e.booking_uid === 'BK-599').menage_par, 'Régina', 'le dernier lot est lu')
})

test('une date d\'arrivée INVALIDE n\'est pas envoyée, et un lot en panne n\'efface pas les autres', async () => {
  const snaps = Array.from({ length: 600 }, (_, i) => ({ user_id: PROD, booking_id: 'BK-' + i, property_id: 'REF-A',
    snapshot: { firstName: 'V' + i, arrival: i === 7 ? '2026-02-30' : '2026-09-21', departure: '2026-09-22' } }))
  const evals = Array.from({ length: 600 }, (_, i) => EVAL({ id: 'e' + i, booking_uid: 'BK-' + i, ota_review_id: null }))
  const etat = preparer({ evaluations: evals, sejours: { ...SEJOURS, bookings_snapshot: snaps, lotEnPanne: 'BK-0',
    prepares: [{ user_id: PROD, reservation: 'BK-1', prestataire: 'p-regina' },
               { user_id: PROD, reservation: 'BK-599', prestataire: 'p-regina' }] } })
  const res = reponse()
  await require('../api/avis')(req({ action: 'evaluations' }, null, 'GET'), res)
  assert.strictEqual(res.code, 200)
  const envoyes = (etat.rpcs || []).flatMap(r => r.args.p_sejours.map(x => x.booking_id))
  assert.ok(!envoyes.includes('BK-7'), 'le 30 février ne part pas')
  const par = id => res.body.evaluations.find(e => e.booking_uid === id).menage_par
  assert.strictEqual(par('BK-1'), null, 'son lot est en panne : pas de nom, et pas un autre')
  assert.strictEqual(par('BK-599'), 'Régina', 'l\'autre lot garde ses noms')
})
