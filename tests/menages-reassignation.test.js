// tests/menages-reassignation.test.js
// api/menages.js POST — réassignation manuelle d'un ménage (spec §11.6).
//
// ⚠ TROIS DONNÉES VIENNENT DU CLIENT : le bien, le ménage et le prestataire
// visé. Aucune ne dit à quel compte elle appartient (REVIEW.md règle 11 : « une
// donnée client qui désigne une ressource ne se valide pas, elle ne s'utilise
// pas »). Un UUID de profil accepté sans être confronté au compte rattacherait
// le ménage d'un hôte au prestataire d'un autre — et les remarques de propreté
// suivraient, puisque l'attribution des avis se fait par cette assignation.

process.env.SUPABASE_URL = process.env.SUPABASE_URL || 'http://localhost:54321'
process.env.SUPABASE_SERVICE_KEY = process.env.SUPABASE_SERVICE_KEY || 'test-key'

const test = require('node:test')
const assert = require('node:assert')
const path = require('node:path')
const Module = require('node:module')

const PROD = '11111111-1111-4111-8111-111111111111'
const MEMBRE = '22222222-2222-4222-8222-222222222222'
const REGINA = 'aaaa1111-1111-4111-8111-111111111111'
const NOUVELLE = 'bbbb2222-2222-4222-8222-222222222222'

function preparer ({ user = PROD, profil = null, permissions = null, compteAttendu = PROD,
                     dateAttendue = LOIN, notifJette = false,
                     prestataire = { id: REGINA, first_name: 'Régina', active: true },
                     menage = { id: 'm1', provider_id: null, status: 'unassigned' },
                     liaison = { rang: 1, requires_ack: false }, erreurProfil = null, erreurLiaison = null,
                     retraitJette = false,
                     // Spec menages-rang-et-vu : les liaisons du bien, lues en lot
                     // pour savoir si le ménage était caché à sa porteuse.
                     liaisons = [] } = {}) {
  const etat = { majs: [], journal: [], requetes: [], notifs: [], retraits: [], propositions: [] }
  const client = {
    auth: { getUser: async () => (user ? { data: { user: { id: user } }, error: null }
                                       : { data: null, error: { message: 'x' } }) },
    from (table) {
      const a = { table, f: {} }
      etat.requetes.push(a)
      const chain = {
        select () { return chain },
        eq (c, v) { a.f[c] = v; return chain },
        in () { return chain }, // ⚠ `is` COMPLETE CE DOUBLE depuis le filtre des biens archives :
        // `sansArchives` (lib/biens-vivants.js) LEVE sur une chaine qui n'a pas
        // `.is`, et c'est VOULU — un double incomplet doit echouer bruyamment
        // plutot que de valider du code qui ne peut pas tourner.
        //
        // ⚠ IL NE FAIT QUE CHAINER, et il ne mesure donc PAS que la garde est
        // posee : ces tests ne parlent pas d'archivage. C'est
        // tests/ecrans-sans-biens-archives.test.js qui le mesure, avec un
        // double qui APPLIQUE le filtre.
 is () { return chain },
 not () { return chain }, order () { return chain },
        neq () { return chain }, gte () { return chain }, lte () { return chain },
        limit () { return Promise.resolve({ data: [], error: null }) },
        range (from) {
          if (table === 'property_cleaning_providers' && from === 0) return Promise.resolve({ data: liaisons, error: null })
          return Promise.resolve({ data: [], error: null })
        },
        update (row) { a.row = row; return { eq: (c, v) => { etat.majs.push({ table, row, id: v }); return Promise.resolve({ error: null }) } } },
        insert (rows) { etat.journal.push(...[].concat(rows)); return Promise.resolve({ error: null }) },
        maybeSingle () {
          if (table === 'profiles') {
            // La garde de droits lit `profiles` par member_user_id ; la
            // vérification du prestataire, par id. Deux usages, deux réponses —
            // les confondre rendrait le test aveugle à ce qu'il vérifie.
            if (a.f.id) {
              // ⚠ Rend le profil DEMANDE. Rendre toujours le meme masquait le
              // fait que la reponse porte bien la personne visee.
              const p = prestataire && (prestataire.id === a.f.id || prestataire.force)
                ? prestataire
                : (prestataire ? { ...prestataire, id: a.f.id,
                                   first_name: a.f.id === NOUVELLE ? 'Marie' : prestataire.first_name } : null)
              return Promise.resolve({ data: p, error: erreurProfil })
            }
            return Promise.resolve({ data: profil, error: null })
          }
          if (table === 'profile_permissions') return Promise.resolve({ data: permissions, error: null })
          if (table === 'menages') {
            // ⚠ LES FILTRES SONT HONORES. Le double rendait le menage quels que
            // soient les `.eq`, si bien que `.eq('user_id', …)` — la SEULE garde
            // inter-comptes de ce chemin, `refsDuPerimetre` rendant null pour un
            // titulaire — n'etait couverte par aucune assertion. Le retirer
            // laissait les 18 tests verts.
            const bon = a.f.user_id === compteAttendu &&
                        String(a.f.property_id) === '209413' &&
                        String(a.f.booking_id) === 'b1' &&
                        // ⚠ Recale sur la date REELLEMENT demandee. Accepter
                        // n'importe quelle chaine relachait le double : changer
                        // la date de lecture dans l'endpoint ne cassait plus
                        // rien (REVIEW.md regle 8).
                        a.f.departure_date === dateAttendue
            // Spec menages-rang-et-vu : l'avis de fin de tour RELIT la ligne,
            // telle que l'écriture de ce geste l'a laissée.
            const apres = menage && etat.majs.filter(q => q.table === 'menages' && q.id === menage.id)
              .reduce((o, q) => ({ ...o, ...q.row }), menage)
            return Promise.resolve({ data: bon ? apres : null, error: null })
          }
          if (table === 'property_cleaning_providers') return Promise.resolve({ data: liaison, error: erreurLiaison })
          return Promise.resolve({ data: null, error: null })
        },
        then (ok, ko) { return Promise.resolve({ data: [], error: null }).then(ok, ko) }
      }
      return chain
    }
  }
  const abs = require.resolve(path.join(__dirname, '..', 'node_modules/@supabase/supabase-js'))
  const m = new Module(abs); m.exports = { createClient: () => client }; m.loaded = true
  require.cache[abs] = m
  // ⚠ Le cache est vide AVANT la pose du double : l'inverse annulerait le
  // remplacement, et `etat.notifs` resterait vide quoi qu'il arrive — le defaut
  // exact trouve hier sur le double d'alerte.
  for (const mod of ['../lib/require-permission', '../lib/permissions', '../api/menages',
                     '../lib/cleaning/notifier-prestataire']) {
    try { delete require.cache[require.resolve(mod)] } catch {}
  }
  const absNotif = require.resolve(path.join(__dirname, '..', 'lib/cleaning/notifier-prestataire.js'))
  const mnotif = new Module(absNotif)
  mnotif.exports = {
    notifierAssignation: async (opts) => {
      if (notifJette) throw new Error('brevo indisponible')
      etat.notifs.push(opts)
      return { sms: true, email: false }
    },
    // Q48 (19 novembre 2026) : la proposition de l'hôte est annoncée.
    notifierProposition: async (opts) => {
      etat.propositions.push({ ...opts, majsAvant: etat.majs.length })
      return { push: 1, sms: false, email: false }
    },
    // PWA lot 3 (Q45) : « ne vous est plus confié ». On note ce qui était ÉCRIT
    // au moment de l'appel, pour prouver qu'il part après l'écriture.
    notifierRetrait: async (opts) => {
      if (retraitJette) throw new Error('brevo indisponible')
      etat.retraits.push({ ...opts, majsAvant: etat.majs.length, journalAvant: etat.journal.length })
      return { push: 1, sms: false, email: false }
    }
  }
  mnotif.loaded = true
  require.cache[absNotif] = mnotif
  return { handler: require('../api/menages'), etat }
}

function reponse () {
  const r = { code: null, body: null }
  r.status = c => { r.code = c; return r }
  r.json = b => { r.body = b; return r }
  return r
}

const post = (body, entetes = {}) => ({
  method: 'POST', query: {}, body,
  headers: { authorization: 'Bearer jeton', ...entetes }
})
// Un départ lointain : les tests qui ne parlent pas d'échéance ne doivent pas
// tomber sur « trop tard pour proposer ».
const LOIN = new Date(Date.now() + 30 * 86400000).toISOString().slice(0, 10)
const CORPS = { property_id: '209413', booking_id: 'b1', departure_date: LOIN, provider_id: REGINA }

// ─── Les droits ────────────────────────────────────────────────────────────

test('sans session : 401', async () => {
  const { handler } = preparer({ user: null })
  const res = reponse()
  await handler(post(CORPS), res)
  assert.strictEqual(res.code, 401)
})

test('un membre `prestataires: none` ne peut PAS réassigner', async () => {
  // ⚠ Le droit est `prestataires`, pas `menages` : consulter le planning et
  // décider qui le fait ne sont pas la même chose.
  const { handler, etat } = preparer({
    user: MEMBRE,
    profil: { id: 'pr1', account_user_id: PROD, member_user_id: MEMBRE, active: true, accepted_at: '2026-01-01' },
    permissions: { prestataires: 'none', menages: 'write', property_scope: 'all' }
  })
  const res = reponse()
  await handler(post(CORPS, { 'x-compte': PROD }), res)
  assert.strictEqual(res.code, 403)
  assert.strictEqual(etat.majs.length, 0)
})

test('un membre `menages: write` seul ne suffit pas non plus', async () => {
  const { handler, etat } = preparer({
    user: MEMBRE,
    profil: { id: 'pr1', account_user_id: PROD, member_user_id: MEMBRE, active: true, accepted_at: '2026-01-01' },
    permissions: { prestataires: 'read', menages: 'write', property_scope: 'all' }
  })
  const res = reponse()
  await handler(post(CORPS, { 'x-compte': PROD }), res)
  assert.strictEqual(res.code, 403)
  assert.strictEqual(etat.majs.length, 0)
})

// ─── Le périmètre ──────────────────────────────────────────────────────────

test('un bien HORS PÉRIMÈTRE est refusé, pas silencieusement ignoré', async () => {
  // Sans ce contrôle, une référence passée dans le corps suffirait à réassigner
  // le ménage d'un bien que le membre n'a pas le droit de voir.
  const { handler, etat } = preparer({
    user: MEMBRE,
    profil: { id: 'pr1', account_user_id: PROD, member_user_id: MEMBRE, active: true, accepted_at: '2026-01-01' },
    permissions: { prestataires: 'write', property_scope: 'selected',
                   property_ids: ['uuid-a'], property_refs: ['999999'] }
  })
  const res = reponse()
  await handler(post(CORPS, { 'x-compte': PROD }), res)
  assert.strictEqual(res.code, 403)
  assert.strictEqual(etat.majs.length, 0)
})

// ─── Le prestataire visé ───────────────────────────────────────────────────

test('le prestataire est vérifié SUR LE COMPTE, pas cru sur parole', async () => {
  // ⚠ La faute que ce test empêche : accepter un UUID de profil sans le
  // confronter au compte rattacherait le ménage d'un hôte au prestataire d'un
  // autre, et les remarques de propreté suivraient.
  const { handler, etat } = preparer({ prestataire: null })
  const res = reponse()
  await handler(post(CORPS), res)
  assert.strictEqual(res.code, 400)
  assert.strictEqual(etat.majs.length, 0)
})

test('la vérification du prestataire filtre bien le compte ET le mode d\'accès', async () => {
  const { handler, etat } = preparer({})
  await handler(post(CORPS), reponse())
  const q = etat.requetes.find(r => r.table === 'profiles' && r.f.id)
  assert.strictEqual(q.f.account_user_id, PROD, 'le compte doit être filtré')
  assert.strictEqual(q.f.access_mode, 'lien', 'un membre du compte n\'est pas un prestataire')
})

test('un prestataire DÉSACTIVÉ est refusé', async () => {
  const { handler, etat } = preparer({ prestataire: { id: REGINA, first_name: 'Régina', active: false } })
  const res = reponse()
  await handler(post(CORPS), res)
  assert.strictEqual(res.code, 400)
  assert.strictEqual(etat.majs.length, 0)
})

test('PANNE de vérification : 503, jamais une assignation à l\'aveugle', async () => {
  const { handler, etat } = preparer({ erreurProfil: { message: 'timeout' } })
  const res = reponse()
  await handler(post(CORPS), res)
  assert.strictEqual(res.code, 503)
  assert.strictEqual(etat.majs.length, 0)
})

// ─── La règle d'engagement s'applique aussi à la main ──────────────────────

test('réassigner vers quelqu\'un D\'OFFICE l\'engage tout de suite', async () => {
  const { handler, etat } = preparer({ liaison: { rang: 1, requires_ack: false } })
  const res = reponse()
  await handler(post(CORPS), res)
  assert.strictEqual(res.body.status, 'accepted')
  assert.strictEqual(etat.majs[0].row.status, 'accepted')
  assert.ok(etat.majs[0].row.accepted_at)
})

test('proposer à un SUPPLÉANT ne retire RIEN à la porteuse', async () => {
  // ⚠ LA RÈGLE DU 4 SEPTEMBRE. Écraser `provider_id` faisait sortir le ménage du
  // planning de la référente pendant tout le temps de la réflexion : un logement
  // pouvait n'être couvert par personne sans que personne ne le sache.
  const { handler, etat } = preparer({
    liaison: { rang: 2, requires_ack: true },
    menage: { id: 'm1', provider_id: REGINA, status: 'accepted' }
  })
  const res = reponse()
  await handler(post({ ...CORPS, provider_id: NOUVELLE }), res)
  assert.deepStrictEqual(etat.majs[0].row.proposee_a, [NOUVELLE], 'la proposition est posée')
  assert.ok(etat.majs[0].row.offer_expires_at, 'avec son échéance')
  assert.strictEqual(etat.majs[0].row.provider_id, undefined, 'le porteur n\'est PAS touché')
  assert.strictEqual(etat.majs[0].row.status, undefined, 'ni le statut')
  assert.strictEqual(res.body.provider_id, REGINA, 'la réponse dit qui le porte toujours')
})

test('proposer À LA DERNIÈRE MINUTE reste possible', async () => {
  // ⚠ Décision du 4 septembre : on propose à tout moment. Le plancher de deux
  // heures avait été posé puis retiré — les changements de dernière minute font
  // partie du métier, et refuser la proposition obligeait l'hôte à engager
  // quelqu'un sans son accord alors qu'un simple oui aurait suffi.
  const demain = new Date(Date.now() + 86400000).toISOString().slice(0, 10)
  const { handler, etat } = preparer({ liaison: { rang: 2, requires_ack: true }, dateAttendue: demain })
  const res = reponse()
  await handler(post({ ...CORPS, provider_id: NOUVELLE, departure_date: demain }), res)
  assert.strictEqual(res.code, 200)
  assert.deepStrictEqual(etat.majs[0].row.proposee_a, [NOUVELLE])
  // L'échéance existe toujours : une proposition sans terme resterait en suspens.
  assert.ok(etat.majs[0].row.offer_expires_at)
  assert.ok(Date.parse(etat.majs[0].row.offer_expires_at) > Date.now())
})

test('un prestataire sans liaison sur ce bien reçoit une PROPOSITION', async () => {
  // Solliciter quelqu'un qui n'intervient pas d'habitude est légitime — mais ça
  // ne fait pas de lui le référent, et ça ne retire rien à la porteuse.
  const { handler, etat } = preparer({ liaison: null })
  const res = reponse()
  await handler(post(CORPS), res)
  assert.deepStrictEqual(etat.majs[0].row.proposee_a, [REGINA])
  assert.strictEqual(etat.majs[0].row.provider_id, undefined)
})

test('réassigner vers la PORTEUSE efface une proposition en cours', async () => {
  // L'hôte a tranché : la sollicitation n'a plus lieu d'être.
  const { handler, etat } = preparer({ liaison: { rang: 1, requires_ack: false } })
  await handler(post(CORPS), reponse())
  assert.strictEqual(etat.majs[0].row.proposee_a ?? null, null)
  assert.strictEqual(etat.majs[0].row.offer_expires_at, null)
})

test('l\'assignation manuelle VERROUILLE le ménage', async () => {
  const { handler, etat } = preparer({})
  await handler(post(CORPS), reponse())
  assert.strictEqual(etat.majs[0].row.assigned_by, 'manual')
})

test('désassigner est possible, ET le geste reste VERROUILLÉ', async () => {
  // ⚠ Remettre `assigned_by: null` rendait la décision invisible au writer,
  // dont la garde teste `assigned_by === 'manual'` : le cron rendait le ménage
  // à la référente dans les cinq minutes, avec au journal un motif faux
  // (« prestataire lié après la création »). Laisser un ménage sans personne
  // EST une décision de l'hôte, et elle se verrouille comme les autres.
  const { handler, etat } = preparer({})
  const res = reponse()
  await handler(post({ ...CORPS, provider_id: null }), res)
  assert.strictEqual(res.body.status, 'unassigned')
  assert.strictEqual(etat.majs[0].row.provider_id, null)
  assert.strictEqual(etat.majs[0].row.assigned_by, 'manual')
})

// ─── Le journal ────────────────────────────────────────────────────────────

test('chaque réassignation écrit UNE ligne de journal, avec l\'avant et l\'après', async () => {
  const { handler, etat } = preparer({ menage: { id: 'm1', provider_id: NOUVELLE, status: 'accepted' } })
  await handler(post(CORPS), reponse())
  assert.strictEqual(etat.journal.length, 1)
  assert.strictEqual(etat.journal[0].event, 'manual_assign')
  assert.strictEqual(etat.journal[0].from_provider_id, NOUVELLE)
  assert.strictEqual(etat.journal[0].to_provider_id, REGINA)
  assert.strictEqual(etat.journal[0].actor, 'host')
})

// ─── Les entrées mal formées ───────────────────────────────────────────────

test('champs manquants : 400, aucune écriture', async () => {
  for (const corps of [{}, { property_id: '209413' }, { property_id: '209413', booking_id: 'b1' }]) {
    const { handler, etat } = preparer({})
    const res = reponse()
    await handler(post(corps), res)
    assert.strictEqual(res.code, 400, JSON.stringify(corps))
    assert.strictEqual(etat.majs.length, 0)
  }
})

test('une date qui n\'est pas une date est refusée', async () => {
  const { handler, etat } = preparer({})
  const res = reponse()
  await handler(post({ ...CORPS, departure_date: '05/09/2026' }), res)
  assert.strictEqual(res.code, 400)
  assert.strictEqual(etat.majs.length, 0)
})

test('un ménage introuvable rend 404, pas une création implicite', async () => {
  // Le writer est le seul à créer des ménages : une réassignation ne doit pas
  // en fabriquer un que la couche sync ne connaît pas.
  const { handler, etat } = preparer({ menage: null })
  const res = reponse()
  await handler(post(CORPS), res)
  assert.strictEqual(res.code, 404)
  assert.strictEqual(etat.majs.length, 0)
})

test('le ménage est cherché SUR LE COMPTE de l\'appelant', async () => {
  // ⚠ `refsDuPerimetre` rend `null` pour un titulaire : le contrôle de périmètre
  // ne s'applique pas à lui, et `.eq('user_id', …)` est alors la SEULE garde
  // inter-comptes de cet endpoint. Le double honore désormais les filtres, si
  // bien que retirer cette ligne fait tomber ce test.
  const { handler, etat } = preparer({ compteAttendu: 'un-autre-compte' })
  const res = reponse()
  await handler(post(CORPS), res)
  assert.strictEqual(res.code, 404, 'un ménage d\'un autre compte doit rester introuvable')
  assert.strictEqual(etat.majs.length, 0)
})

test('un ménage ANNULÉ ne se réassigne pas', async () => {
  // Le prochain cycle du cron le ré-annulerait : l'hôte verrait son geste défait
  // sans un mot.
  const { handler, etat } = preparer({ menage: { id: 'm1', provider_id: null, status: 'cancelled' } })
  const res = reponse()
  await handler(post(CORPS), res)
  assert.strictEqual(res.code, 409)
  assert.strictEqual(etat.majs.length, 0)
})

test('PANNE de lecture de la liaison : 503, jamais une porteuse dégradée', async () => {
  // Ignorer cette erreur transformait silencieusement une personne d'office en
  // suppléante : elle recevait une offre à confirmer pour un ménage qui aurait
  // dû lui être attribué d'office.
  const { handler, etat } = preparer({ liaison: null, erreurLiaison: { message: 'timeout' } })
  const res = reponse()
  await handler(post(CORPS), res)
  assert.strictEqual(res.code, 503)
  assert.strictEqual(etat.majs.length, 0)
})

test('re-choisir la PORTEUSE retire la proposition, sans la déloger', async () => {
  // ⚠ LE GESTE QUI MANQUAIT. Aucune action ne permettait d'annuler une
  // proposition en gardant la porteuse : « — personne — » retirait AUSSI la
  // porteuse, l'inverse de l'intention. Et si elle n'était pas rang 1, la
  // resélectionner partait sur la branche « proposer » et écrivait
  // `proposee_a` contenant `provider_id` — ce que la base refuse (500).
  const { handler, etat } = preparer({
    menage: { id: 'm1', provider_id: REGINA, proposee_a: [NOUVELLE], status: 'accepted' }
  })
  const res = reponse()
  await handler(post(CORPS), res)   // CORPS vise REGINA, déjà porteuse
  assert.strictEqual(res.code, 200)
  assert.strictEqual(res.body.retiree, true)
  assert.strictEqual(etat.majs[0].row.proposee_a ?? null, null, 'la proposition tombe')
  assert.strictEqual(etat.majs[0].row.provider_id, undefined, 'la porteuse ne bouge pas')
  assert.strictEqual(etat.journal[0].event, 'offer_withdrawn')
})

// ─── Les deux gestes : proposer, ou assigner directement ───────────────────
// ⚠ L'ASSIGNATION DIRECTE EST LE GESTE D'URGENCE. Quelqu'un se décommande à
// deux heures du départ : il faut que le ménage soit fait, et attendre une
// confirmation n'est plus possible. Elle n'a donc AUCUNE limite de délai, et la
// personne est notifiée — sans quoi le geste serait muet.
// La proposition reste le geste par défaut : engager quelqu'un sans son accord
// doit rester un choix explicite.

test('mode `assigner` : transfert IMMÉDIAT, même vers une suppléante', async () => {
  const { handler, etat } = preparer({ liaison: { rang: 2, requires_ack: true } })
  const res = reponse()
  await handler(post({ ...CORPS, provider_id: NOUVELLE, mode: 'assigner' }), res)
  assert.strictEqual(res.body.status, 'accepted')
  assert.strictEqual(etat.majs[0].row.provider_id, NOUVELLE, 'elle porte le ménage tout de suite')
  assert.strictEqual(etat.majs[0].row.proposee_a ?? null, null, 'aucune proposition en attente')
  assert.ok(etat.majs[0].row.accepted_at)
})

test('mode `assigner` : AUCUNE limite de délai', async () => {
  // ⚠ C'est tout l'objet du geste. La proposition, elle, garde son échéance.
  const hier = new Date(Date.now() - 86400000).toISOString().slice(0, 10)
  const { handler, etat } = preparer({ liaison: { rang: 2, requires_ack: true }, dateAttendue: hier })
  const res = reponse()
  await handler(post({ ...CORPS, provider_id: NOUVELLE, departure_date: hier, mode: 'assigner' }), res)
  assert.strictEqual(res.code, 200)
  assert.strictEqual(etat.majs[0].row.provider_id, NOUVELLE)
})

test('le DÉFAUT reste `proposer` : on n\'engage personne par accident', async () => {
  // Un corps sans `mode` ne doit pas transférer : engager quelqu'un sans son
  // accord doit rester un choix explicite.
  const { handler, etat } = preparer({ liaison: { rang: 2, requires_ack: true } })
  await handler(post({ ...CORPS, provider_id: NOUVELLE }), reponse())
  assert.deepStrictEqual(etat.majs[0].row.proposee_a, [NOUVELLE])
  assert.strictEqual(etat.majs[0].row.provider_id, undefined, 'le porteur ne bouge pas')
})

test('un mode inconnu retombe sur `proposer`, jamais sur `assigner`', async () => {
  // Le repli sûr est celui qui n'engage personne.
  for (const mode of ['ASSIGNER', 'forcer', 42, null]) {
    const { handler, etat } = preparer({ liaison: { rang: 2, requires_ack: true } })
    await handler(post({ ...CORPS, provider_id: NOUVELLE, mode }), reponse())
    assert.deepStrictEqual(etat.majs[0].row.proposee_a, [NOUVELLE], String(mode))
  }
})

test('`requires_ack = false` est assignée d\'office même en mode `proposer`', async () => {
  // C'est le sens de `requires_ack = false` : on ne lui PROPOSE pas ce qui lui
  // revient d'office. Le rang, lui, ne sert plus qu'à départager et à remplacer.
  const { handler, etat } = preparer({ liaison: { rang: 1, requires_ack: false } })
  await handler(post({ ...CORPS, mode: 'proposer' }), reponse())
  assert.strictEqual(etat.majs[0].row.provider_id, REGINA)
  assert.strictEqual(etat.majs[0].row.proposee_a ?? null, null)
})

test('une assignation directe est NOTIFIÉE, et la réponse dit ce qui est parti', async () => {
  // ⚠ Le ménage apparaît aussitôt dans sa PWA — mais personne ne regarde sa PWA
  // toutes les cinq minutes. Sans notification, le geste d'urgence est muet, et
  // le logement n'est pas préparé alors que l'hôte croit l'avoir confié.
  // ⚠ Et on dit ce qui est RÉELLEMENT parti : promettre un SMS qui n'a pas pu
  // partir est pire que ne rien promettre.
  const { handler, etat } = preparer({ liaison: { rang: 2, requires_ack: true } })
  const res = reponse()
  await handler(post({ ...CORPS, provider_id: NOUVELLE, mode: 'assigner' }), res)
  assert.strictEqual(etat.notifs.length, 1, 'la personne assignée est prévenue')
  assert.strictEqual(etat.notifs[0].providerId, NOUVELLE)
  assert.ok(res.body.notifiee, 'la réponse porte ce qui est parti')
})

test('Q48 : une PROPOSITION de l\'hôte est annoncée — « à confirmer », avec son échéance, après l\'écriture', async () => {
  // Décision de Thierry du 19 novembre 2026 : elle ne l'était pas (« c'est la
  // PWA qui l'annonce »), du temps où chaque avis coûtait un SMS. Depuis les
  // notifications, et depuis l'avis « ne vous est plus confié » à l'ancienne
  // sollicitée, la nouvelle ne pouvait pas rester sans rien.
  const { handler, etat } = preparer({ liaison: { rang: 2, requires_ack: true } })
  const res = reponse()
  await handler(post({ ...CORPS, provider_id: NOUVELLE, mode: 'proposer' }), res)
  assert.strictEqual(etat.notifs.length, 0, 'pas d’« attribué » : elle n’est pas engagée')
  assert.strictEqual(etat.propositions.length, 1)
  const p = etat.propositions[0]
  assert.strictEqual(p.providerId, NOUVELLE)
  assert.strictEqual(p.expireLe, etat.majs[0].row.offer_expires_at, 'l’échéance écrite est celle annoncée')
  assert.ok(p.majsAvant >= 1, 'après l’écriture')
  assert.deepStrictEqual(res.body.notifiee, { push: 1, sms: false, email: false })
})

test('Q48 : ni « retirer la proposition », ni une attribution, ni un ménage passé n\'annoncent de proposition', async () => {
  const retrait = preparer({ menage: { id: 'm1', provider_id: REGINA, status: 'accepted', proposee_a: [NOUVELLE] } })
  await retrait.handler(post({ ...CORPS, provider_id: REGINA }), reponse())
  assert.deepStrictEqual(retrait.etat.propositions, [])
  const attribution = preparer({ liaison: { rang: 2, requires_ack: true } })
  await attribution.handler(post({ ...CORPS, provider_id: NOUVELLE, mode: 'assigner' }), reponse())
  assert.deepStrictEqual(attribution.etat.propositions, [])
  const HIER = new Date(Date.now() - 2 * 86400000).toISOString().slice(0, 10)
  const passe = preparer({ dateAttendue: HIER, liaison: { rang: 2, requires_ack: true } })
  await passe.handler(post({ ...CORPS, departure_date: HIER, provider_id: NOUVELLE, mode: 'proposer' }), reponse())
  assert.deepStrictEqual(passe.etat.propositions, [])
})

test('une notification qui ÉCHOUE ne défait pas l\'assignation', async () => {
  // ⚠ L'assignation est déjà écrite : un envoi raté ne doit ni la défaire, ni
  // faire échouer la requête. La vérité reste la base ; le SMS est un rappel.
  const { handler, etat } = preparer({ liaison: { rang: 2, requires_ack: true }, notifJette: true })
  const res = reponse()
  await handler(post({ ...CORPS, provider_id: NOUVELLE, mode: 'assigner' }), res)
  assert.strictEqual(res.code, 200)
  assert.strictEqual(etat.majs[0].row.provider_id, NOUVELLE)
})

// ─── PWA lot 3 (Q45) : celles qui PERDENT le ménage sont prévenues ─────────

const AUTRE = 'cccc3333-3333-4333-8333-333333333333'
const qui = (etat) => etat.retraits.map(r => r.providerId).sort()

test('LE TEST QUI COMPTE (Q45) : « Personne » prévient la porteuse ET celles à qui il était proposé — après l’écriture', async () => {
  const { handler, etat } = preparer({ menage: { id: 'm1', provider_id: REGINA, status: 'accepted', proposee_a: [NOUVELLE] } })
  const res = reponse()
  await handler(post({ ...CORPS, provider_id: null }), res)
  assert.strictEqual(res.code, 200)
  assert.deepStrictEqual(qui(etat), [NOUVELLE, REGINA].sort())
  for (const r of etat.retraits) {
    assert.ok(r.majsAvant >= 1, 'après l’écriture')
    assert.ok(r.journalAvant >= 1, 'et après le journal')
    assert.strictEqual(r.departureDate, LOIN)
    assert.strictEqual(r.propertyId, '209413')
  }
  assert.deepStrictEqual(res.body.retraits, { a_prevenir: 2, prevenues: 2 })
})

test('Q45 : « Retirer la proposition » prévient celle à qui elle est retirée — pas la porteuse, qui le garde', async () => {
  const { handler, etat } = preparer({ menage: { id: 'm1', provider_id: REGINA, status: 'accepted', proposee_a: [NOUVELLE] } })
  await handler(post({ ...CORPS, provider_id: REGINA }), reponse())
  assert.deepStrictEqual(qui(etat), [NOUVELLE])
})

test('Q45 : assigner à une autre prévient l’ancienne porteuse — JAMAIS celle qui le reçoit', async () => {
  const { handler, etat } = preparer({ liaison: { rang: 2, requires_ack: true },
                                       menage: { id: 'm1', provider_id: REGINA, status: 'accepted', proposee_a: [NOUVELLE] } })
  await handler(post({ ...CORPS, provider_id: NOUVELLE, mode: 'assigner' }), reponse())
  assert.deepStrictEqual(qui(etat), [REGINA])
  assert.deepStrictEqual(etat.notifs.map(n => n.providerId), [NOUVELLE], 'elle a son « attribué »')
})

test('Q45 : une nouvelle proposition prévient celles de l’ancienne — la porteuse garde, la nouvelle reçoit', async () => {
  const { handler, etat } = preparer({ liaison: { rang: 2, requires_ack: true },
                                       menage: { id: 'm1', provider_id: REGINA, status: 'accepted', proposee_a: [AUTRE] } })
  await handler(post({ ...CORPS, provider_id: NOUVELLE, mode: 'proposer' }), reponse())
  assert.deepStrictEqual(qui(etat), [AUTRE])
  assert.deepStrictEqual(etat.propositions.map(p => p.providerId), [NOUVELLE], 'la nouvelle a son « à confirmer » (Q48)')
  // Re-proposer à la même : personne ne perd rien.
  const meme = preparer({ liaison: { rang: 2, requires_ack: true },
                          menage: { id: 'm1', provider_id: REGINA, status: 'accepted', proposee_a: [NOUVELLE] } })
  await meme.handler(post({ ...CORPS, provider_id: NOUVELLE, mode: 'proposer' }), reponse())
  assert.deepStrictEqual(meme.etat.retraits, [])
})

test('Q45 : un ménage sans personne, ou PASSÉ, ne prévient personne', async () => {
  const vide = preparer({ menage: { id: 'm1', provider_id: null, status: 'unassigned' } })
  await vide.handler(post({ ...CORPS, provider_id: null }), reponse())
  assert.deepStrictEqual(vide.etat.retraits, [])
  const HIER = new Date(Date.now() - 2 * 86400000).toISOString().slice(0, 10)
  const passe = preparer({ dateAttendue: HIER, menage: { id: 'm1', provider_id: REGINA, status: 'accepted' } })
  const res = reponse()
  await passe.handler(post({ ...CORPS, departure_date: HIER, provider_id: null }), res)
  assert.strictEqual(res.code, 200)
  assert.deepStrictEqual(passe.etat.retraits, [])
  assert.deepStrictEqual(res.body.retraits, { a_prevenir: 0, prevenues: 0 })
})

test('Q45 : un avis de retrait qui ÉCHOUE ne défait pas le geste', async () => {
  const { handler, etat } = preparer({ retraitJette: true, menage: { id: 'm1', provider_id: REGINA, status: 'accepted' } })
  const res = reponse()
  await handler(post({ ...CORPS, provider_id: null }), res)
  assert.strictEqual(res.code, 200)
  assert.strictEqual(etat.majs[0].row.provider_id, null)
  assert.deepStrictEqual(res.body.retraits, { a_prevenir: 1, prevenues: 0 })
})

// ─── UN MÉNAGE PASSÉ NE SE PROPOSE PLUS (décision de Thierry, 30 novembre 2026) ──
// docs/specs/spec-menages-passes-et-annules.md §3.6. « Proposer » est le seul
// chemin qui propose sans passer par `deciderParGarde` : sa garde est ici.
// ⚠ Le jour se juge À PARIS, comme le serveur (`aVenir`).
const jourParis = (decalage) => {
  const auj = new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Paris' })
  const d = new Date(`${auj}T12:00:00Z`)
  d.setUTCDate(d.getUTCDate() + decalage)
  return d.toISOString().slice(0, 10)
}

test('PASSÉ : « Proposer » sur un ménage d’hier est refusé en 409 — rien d’écrit, rien annoncé, rien au journal', async () => {
  const hier = jourParis(-1)
  const { handler, etat } = preparer({ liaison: { rang: 2, requires_ack: true }, dateAttendue: hier })
  const res = reponse()
  await handler(post({ ...CORPS, provider_id: NOUVELLE, departure_date: hier }), res)
  assert.strictEqual(res.code, 409)
  assert.match(res.body.error, /Assigner/, 'le refus dit quoi faire à la place')
  assert.strictEqual(etat.majs.length, 0)
  assert.strictEqual(etat.propositions.length, 0)
  assert.strictEqual(etat.journal.length, 0)
})

test('PASSÉ : « Assigner » un ménage d’hier reste possible — c’est le geste que Thierry a choisi', async () => {
  const hier = jourParis(-1)
  const { handler, etat } = preparer({ liaison: { rang: 2, requires_ack: true }, dateAttendue: hier })
  const res = reponse()
  await handler(post({ ...CORPS, provider_id: NOUVELLE, departure_date: hier, mode: 'assigner' }), res)
  assert.strictEqual(res.code, 200)
  assert.strictEqual(etat.majs[0].row.status, 'accepted')
  assert.strictEqual(etat.majs[0].row.provider_id, NOUVELLE)
})

test('PASSÉ : une personne D’OFFICE reste assignée directement, même en mode « proposer »', async () => {
  // Ce n'est pas une proposition : elle n'a rien à valider.
  const hier = jourParis(-1)
  const { handler, etat } = preparer({ liaison: { rang: 1, requires_ack: false }, dateAttendue: hier })
  const res = reponse()
  await handler(post({ ...CORPS, departure_date: hier }), res)
  assert.strictEqual(res.code, 200)
  assert.strictEqual(etat.majs[0].row.status, 'accepted')
})

test('PASSÉ : le ménage DU JOUR se propose toujours', async () => {
  const auj = jourParis(0)
  const { handler, etat } = preparer({ liaison: { rang: 2, requires_ack: true }, dateAttendue: auj })
  const res = reponse()
  await handler(post({ ...CORPS, provider_id: NOUVELLE, departure_date: auj }), res)
  // Le seul 409 possible le jour même : après minuit à Paris entre la garde et
  // l'échéance — on ne l'éprouve pas ici, `echeanceOffre` est testée à part.
  assert.strictEqual(res.code, 200)
  assert.deepStrictEqual(etat.majs[0].row.proposee_a, [NOUVELLE])
  assert.ok(Date.parse(etat.majs[0].row.offer_expires_at) > Date.now())
})

// ─── La porteuse en réserve (spec menages-rang-et-vu, 17 décembre 2026) ────
//
// ⚠ CE QUI EST EN JEU. Régina porte d'office en rang 2 ; le ménage est proposé
// à Marie, rang 1, qui doit valider : il est CACHÉ à Régina. Deux gestes de
// l'hôte changent ce qu'elle doit apprendre :
//   - « Personne » : elle ne l'a jamais vu, « ne vous est plus confié » lui
//     parlerait d'un ménage qu'elle ne connaît pas ;
//   - « Retirer la proposition » : plus personne au-dessus d'elle ne peut le
//     prendre, elle le découvre — et l'apprend (R2).

const TJ = [0, 1, 2, 3, 4, 5, 6]
const LIEE = (provider, rang, ack) => ({ id: 'l-' + provider, user_id: PROD, property_id: '209413',
                                         provider_id: provider, rang, weekdays: TJ, requires_ack: ack, active: true })
const PROCHE = (() => { const d = new Date(); d.setHours(12, 0, 0, 0); d.setDate(d.getDate() + 3)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` })()
const CACHEE = { id: 'm1', provider_id: REGINA, proposee_a: [NOUVELLE], status: 'accepted', assigned_by: 'auto' }

test('« Personne » sur un ménage CACHÉ à sa porteuse : pas de « ne vous est plus confié » pour elle', async () => {
  const { handler, etat } = preparer({ menage: CACHEE, dateAttendue: PROCHE,
    liaisons: [LIEE(NOUVELLE, 1, true), LIEE(REGINA, 2, false)] })
  const res = reponse()
  await handler(post({ ...CORPS, departure_date: PROCHE, provider_id: null }), res)
  assert.strictEqual(res.code, 200)
  assert.ok(!etat.retraits.some(r => r.providerId === REGINA), 'elle ne l\'a jamais vu dans son app')
  assert.ok(etat.retraits.some(r => r.providerId === NOUVELLE), 'la sollicitée, elle, est prévenue comme avant')
})

test('« Personne » quand rien ne lui était caché : elle est prévenue comme avant (témoin)', async () => {
  const { handler, etat } = preparer({ menage: CACHEE, dateAttendue: PROCHE,
    liaisons: [LIEE(REGINA, 1, false), LIEE(NOUVELLE, 2, true)] })
  await handler(post({ ...CORPS, departure_date: PROCHE, provider_id: null }), reponse())
  assert.ok(etat.retraits.some(r => r.providerId === REGINA))
})

test('« Retirer la proposition » du dessus : la porteuse en réserve découvre le ménage, et l\'apprend', async () => {
  const { handler, etat } = preparer({ menage: CACHEE, dateAttendue: PROCHE,
    liaisons: [LIEE(NOUVELLE, 1, true), LIEE(REGINA, 2, false)] })
  const res = reponse()
  await handler(post({ ...CORPS, departure_date: PROCHE, provider_id: REGINA }), res)
  assert.strictEqual(res.body.retiree, true)
  assert.deepStrictEqual(etat.notifs.map(o => [o.providerId, o.departureDate]), [[REGINA, PROCHE]])
})

test('review 1, constat 9 : « Retirer la proposition » AVANT la fenêtre, le moteur reposera le tour du dessus à J-7 — rien ne part', async () => {
  const { handler, etat } = preparer({ menage: CACHEE,
    liaisons: [LIEE(NOUVELLE, 1, true), LIEE(REGINA, 2, false)] })
  const res = reponse()
  await handler(post({ ...CORPS, provider_id: REGINA }), res)
  assert.strictEqual(res.body.retiree, true)
  assert.deepStrictEqual(etat.notifs, [], 'encore caché : aucun « attribué »')
})
