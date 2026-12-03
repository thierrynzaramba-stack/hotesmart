// tests/menage-valide.test.js
// isMenageValidated : trouver le depart PRECEDENT d'un bien.
// Le code d'acces du voyageur suivant n'est envoye qu'apres validation du menage :
// rater ce depart precedent = envoyer le code sans attendre le menage.

// Plusieurs modules de la chaine creent un client Supabase AU CHARGEMENT
// (lib/record-message.js, lib/providers/seam.js). Des valeurs factices suffisent :
// toutes les lectures passent par le double de lib/cron-shared.js.
process.env.SUPABASE_URL = process.env.SUPABASE_URL || 'http://localhost:54321'
process.env.SUPABASE_SERVICE_KEY = process.env.SUPABASE_SERVICE_KEY || 'test-key'
process.env.SUPABASE_ANON_KEY = process.env.SUPABASE_ANON_KEY || 'test-key'

const test = require('node:test')
const assert = require('node:assert')
const path = require('node:path')
const Module = require('node:module')

// ⚠ `profils` PORTE LA VRAIE COLONNE : `pwa_token`. Depuis le 14 septembre, un
// jeton ne « couvre » un bien que si un profil ACTIF, en `access_mode = 'lien'`,
// porte ce jeton — sans quoi personne ne peut plus valider le menage et le code
// d'arrivee resterait bloque pour toujours. Un double qui ignorerait cette
// seconde lecture rendrait la garde indetectable : on pourrait la retirer sans
// qu'un test bronche.
// ⚠ `controles` / `faits` : les menages « controle qualite » de l'hote et les
// lignes `menage_done` (spec menage-sans-reservation §3.9). La lecture des
// controles est capturee dans `req.controles` : un test qui ne regarderait que
// le verdict passerait aussi avec une requete sans borne ni filtre de type.
function charger({ snapshots = [], tokens = [], profils = null, statut = null,
                   erreurProfils = null, erreurTokens = null, erreurStatut = null,
                   controles = [], faits = [], erreurControles = null, erreurFaits = null,
                   erreurSnapshots = null }) {
  const req = { order: null, lte: null, limit: null, controles: null, faits: null }
  // Par defaut, chaque jeton a un profil actif derriere lui : c'est l'etat
  // normal, et les tests ecrits AVANT cette garde doivent continuer de decrire
  // ce qu'ils decrivaient.
  const vivants = profils !== null ? profils
    : (tokens || []).map(t => ({ pwa_token: t.token })).filter(x => x.pwa_token)
  const table = (nom) => {
    const f = { eq: [], like: null, neq: null, gte: null, lte: null, in: null }
    if (nom === 'menages') req.controles = f
    if (nom === 'menage_done') req.faits = f
    const q = {
      select() { return q }, eq(c, v) { f.eq.push([c, v]); return q },
      like(c, v) { f.like = [c, v]; return q },
      neq(c, v) { f.neq = [c, v]; return q },
      gte(c, v) { f.gte = [c, v]; return q },
      in(c, v) { f.in = [c, v]; return q }, // ⚠ `is` COMPLETE CE DOUBLE depuis le filtre des biens archives :
        // `sansArchives` (lib/biens-vivants.js) LEVE sur une chaine qui n'a pas
        // `.is`, et c'est VOULU — un double incomplet doit echouer bruyamment
        // plutot que de valider du code qui ne peut pas tourner.
        //
        // ⚠ IL NE FAIT QUE CHAINER, et il ne mesure donc PAS que la garde est
        // posee : ces tests ne parlent pas d'archivage. C'est
        // tests/ecrans-sans-biens-archives.test.js qui le mesure, avec un
        // double qui APPLIQUE le filtre.
 is () { return q },
 not() { return q },
      lte(col, val) {
        if (nom === 'bookings_snapshot') req.lte = { col, val }
        f.lte = [col, val]; return q
      },
      order(col, opts) { req.order = { col, ...opts }; return q },
      limit(n) {
        if (nom === 'menages') {
          f.limit = n
          return Promise.resolve(erreurControles ? { data: null, error: erreurControles } : { data: controles, error: null })
        }
        req.limit = n
        return Promise.resolve(erreurSnapshots ? { data: null, error: erreurSnapshots } : { data: snapshots, error: null })
      },
      maybeSingle: async () => (nom === 'property_status' && erreurStatut)
        ? { data: null, error: erreurStatut }
        : { data: nom === 'property_status' ? statut : null, error: null },
      then(res, rej) {
        if (nom === 'profiles' && erreurProfils) {
          return Promise.resolve({ data: null, error: erreurProfils }).then(res, rej)
        }
        if (nom === 'public_tokens' && erreurTokens) {
          return Promise.resolve({ data: null, error: erreurTokens }).then(res, rej)
        }
        if (nom === 'menage_done' && erreurFaits) {
          return Promise.resolve({ data: null, error: erreurFaits }).then(res, rej)
        }
        const data = nom === 'public_tokens' ? tokens
                   : nom === 'profiles' ? vivants
                   : nom === 'menage_done' ? faits : []
        return Promise.resolve({ data, error: null }).then(res, rej)
      }
    }
    return q
  }
  const abs = require.resolve(path.join(__dirname, '..', 'lib/cron-shared.js'))
  const m = new Module(abs)
  m.exports = { supabase: { from: table }, getPropertyMode: async () => 'auto', lireReglagesDuBien: async () => ({ mode: 'auto', delais: null }), isAutomationPaused: async () => false }
  m.loaded = true
  require.cache[abs] = m

  delete require.cache[require.resolve('../lib/cron-arrival-code')]
  return { mod: require('../lib/cron-arrival-code'), req }
}

const snap = (departure, o = {}) => ({ snapshot: { provider: 'beds24', status: 'confirmed', departure, ...o } })

test('la requete trie par DATE DE DEPART, pas par updated_at', async () => {
  const { mod, req } = charger({ snapshots: [] })
  await mod.isMenageValidated('u1', '12345', { arrival: '2026-09-10', id: '77' }, 'beds24')
  assert.strictEqual(req.order.col, 'snapshot->>departure',
    'trier par updated_at ne marchait que tant que le cron reecrivait toutes les lignes')
  assert.strictEqual(req.order.ascending, false)
  assert.strictEqual(req.order.nullsFirst, false, 'les lignes sans depart ne doivent pas occuper le lot')
})

test('la requete borne les departs a la date d\'arrivee', async () => {
  const { mod, req } = charger({ snapshots: [] })
  await mod.isMenageValidated('u1', '12345', { arrival: '2026-09-10', id: '77' }, 'beds24')
  assert.deepStrictEqual(req.lte, { col: 'snapshot->>departure', val: '2026-09-10' })
})

test('aucun depart precedent -> premier voyageur, pas de menage requis', async () => {
  const { mod } = charger({ snapshots: [] })
  assert.strictEqual(await mod.isMenageValidated('u1', '12345', { arrival: '2026-09-10', id: '77' }, 'beds24'), true)
})

test('LE CAS PROTEGE : un depart precedent ancien bloque bien le code d\'acces', async () => {
  // Coeur de la correction. La resa terminee n'est plus reecrite par le cron ;
  // elle reste trouvee parce qu'on trie desormais sur sa DATE DE DEPART.
  // Un prestataire couvre le bien et aucun menage n'a ete valide -> on bloque.
  const { mod } = charger({
    snapshots: [snap('2026-09-08'), snap('2026-09-01'), snap('2026-08-15')],
    tokens: [{ token: 'tk-1', property_ids: [] }],   // token « tous les biens »
    statut: { last_menage_at: null }
  })
  const r = await mod.isMenageValidated('u1', '12345', { arrival: '2026-09-10', id: '77' }, 'beds24')
  assert.strictEqual(r, false, 'depart precedent trouve + menage non valide -> code retenu')
})

test('sans depart precedent trouve, le code partirait sans attendre le menage', async () => {
  // Ce que produisait le tri par updated_at une fois les reecritures supprimees :
  // les resas terminees sortent du lot, plus de depart precedent, envoi immediat.
  const { mod } = charger({
    snapshots: [],                       // aucun depart precedent remonte
    tokens: [{ token: 'tk-1', property_ids: [] }],
    statut: { last_menage_at: null }
  })
  assert.strictEqual(await mod.isMenageValidated('u1', '12345', { arrival: '2026-09-10', id: '77' }, 'beds24'), true)
})

test('menage valide APRES le depart precedent -> code libere', async () => {
  const { mod } = charger({
    snapshots: [snap('2026-09-08')],
    tokens: [{ token: 'tk-1', property_ids: ['12345'] }],
    statut: { last_menage_at: '2026-09-09T10:00:00Z' }
  })
  assert.strictEqual(await mod.isMenageValidated('u1', '12345', { arrival: '2026-09-10', id: '77' }, 'beds24'), true)
})

test('menage valide AVANT le depart precedent -> code retenu', async () => {
  const { mod } = charger({
    snapshots: [snap('2026-09-08')],
    tokens: [{ token: 'tk-1', property_ids: ['12345'] }],
    statut: { last_menage_at: '2026-09-05T10:00:00Z' }
  })
  assert.strictEqual(await mod.isMenageValidated('u1', '12345', { arrival: '2026-09-10', id: '77' }, 'beds24'), false)
})

test('aucun suivi menage sur le bien -> le code n\'est pas bloque', async () => {
  const { mod } = charger({
    snapshots: [snap('2026-09-08')],
    tokens: [],                          // aucun prestataire affecte
    statut: null
  })
  assert.strictEqual(await mod.isMenageValidated('u1', '12345', { arrival: '2026-09-10', id: '77' }, 'beds24'), true)
})

test('un jeton SANS profil actif ne couvre rien — sinon le code reste bloque pour toujours', async () => {
  // ⚠ LE CAS DANGEREUX, ET IL EST SILENCIEUX (REVIEW.md regle 8).
  // Depuis la fermeture du pont de convergence (14 septembre),
  // `api/menages-public.js` rend 401 a un lien sans profil actif : son porteur ne
  // peut plus appeler `markDone`, donc plus rien n'ecrit
  // `property_status.last_menage_at` — `markReady` en est le SEUL writer, et le
  // « marquer fait » de l'ecran hote ne vit que dans le localStorage.
  // Compter ce jeton comme « prestataire affecte » exigerait donc un menage que
  // PERSONNE ne peut plus valider : aucun code d'arrivee ne partirait plus sur ce
  // bien, pour tous les sejours suivants, et aucun ecran ne permettrait de
  // debloquer. On ne bloque pas au nom de quelqu'un qui n'existe pas.
  const { mod } = charger({
    snapshots: [snap('2026-09-08')],
    tokens: [{ token: 'orphelin', property_ids: ['12345'] }],
    profils: [],                         // aucun profil actif ne porte ce jeton
    statut: null
  })
  assert.strictEqual(
    await mod.isMenageValidated('u1', '12345', { arrival: '2026-09-10', id: '77' }, 'beds24'), true,
    'un lien orphelin ne doit pas retenir le code d\'arrivee du voyageur')
})

test('CONTRE-EPREUVE : le MEME jeton, avec un profil actif, bloque bien', async () => {
  // Sans ce test, le precedent passerait aussi si la couverture avait disparu
  // pour une tout autre raison. Meme fixture, une seule difference : quelqu'un
  // existe derriere le jeton.
  const { mod } = charger({
    snapshots: [snap('2026-09-08')],
    tokens: [{ token: 'vivant', property_ids: ['12345'] }],
    profils: [{ pwa_token: 'vivant' }],
    statut: null
  })
  assert.strictEqual(
    await mod.isMenageValidated('u1', '12345', { arrival: '2026-09-10', id: '77' }, 'beds24'), false,
    'une prestataire reelle est affectee : le menage est exige')
})

test('PANNE de lecture des profils : le code ATTEND, il ne part pas', async () => {
  // ⚠ CONSTAT DE REVIEW, SUR UNE LECTURE QUE CE CHANTIER VENAIT D'AJOUTER.
  // Erreur avalee -> `profils` null -> aucun porteur actif -> `prestataireCouvre`
  // faux -> « ni prestataire ni menage valide, on ne bloque pas » -> le CODE
  // D'ARRIVEE part sans attendre le menage. Une garde qui s'ouvre sur une panne
  // n'est pas une garde. Le cas est ici un bien AVEC une prestataire reelle et
  // SANS `last_menage_at` : c'est celui qui tombe du mauvais cote.
  const { mod } = charger({
    snapshots: [snap('2026-09-08')],
    tokens: [{ token: 'vivant', property_ids: ['12345'] }],
    profils: [{ pwa_token: 'vivant' }],
    erreurProfils: { message: 'timeout' },
    statut: null
  })
  assert.strictEqual(
    await mod.isMenageValidated('u1', '12345', { arrival: '2026-09-10', id: '77' }, 'beds24'), false,
    'sur une panne, on attend le menage — on n\'ouvre pas le logement')
})

test('PANNE de lecture des LIENS : le code attend aussi', async () => {
  // ⚠ CONSTAT DE REVIEW : le commit precedent avait pose la garde sur la lecture
  // qu'il AJOUTAIT (`profiles`) en laissant sa VOISINE ouverte, trois lignes plus
  // haut. Elles se composent — `tokens` null donne exactement le meme resultat
  // que `profils` null. Une garde vaut ce que vaut sa lecture la plus faible.
  const { mod } = charger({
    snapshots: [snap('2026-09-08')],
    tokens: [{ token: 'vivant', property_ids: ['12345'] }],
    profils: [{ pwa_token: 'vivant' }],
    erreurTokens: { message: 'timeout' },
    statut: null
  })
  assert.strictEqual(
    await mod.isMenageValidated('u1', '12345', { arrival: '2026-09-10', id: '77' }, 'beds24'), false)
})

test('PANNE de lecture du STATUT du bien : le code attend aussi', async () => {
  // Troisieme lecture de la meme garde : `propStatus` null se lit « aucun menage
  // jamais valide », ce qui OUVRE la porte quand aucun prestataire ne couvre le
  // bien. Une panne ne doit pas se lire comme un fait.
  const { mod } = charger({
    snapshots: [snap('2026-09-08')],
    tokens: [],
    erreurStatut: { message: 'timeout' }
  })
  assert.strictEqual(
    await mod.isMenageValidated('u1', '12345', { arrival: '2026-09-10', id: '77' }, 'beds24'), false,
    'sans cette garde, un bien sans prestataire laissait passer le code sur une panne')
})

test('les sejours non actifs sont ignores dans la recherche', async () => {
  const { mod } = charger({
    snapshots: [snap('2026-09-08', { status: 'cancelled' }), snap('2026-09-07', { status: 'blocked' })]
  })
  assert.strictEqual(await mod.isMenageValidated('u1', '12345', { arrival: '2026-09-10', id: '77' }, 'beds24'), true,
    'une annulation ou un blocage ne compte pas comme sejour precedent')
})

test('lignes anterieures a l\'unification : le provider par defaut s\'applique', async () => {
  const { mod } = charger({
    snapshots: [{ snapshot: { status: 'black', departure: '2026-09-08' } }]   // legacy, sans provider
  })
  assert.strictEqual(await mod.isMenageValidated('u1', '12345', { arrival: '2026-09-10', id: '77' }, 'beds24'), true,
    'un blocage proprietaire legacy ne doit pas compter comme sejour precedent')
})

test('la reservation en cours ne se compte pas elle-meme', async () => {
  const { mod } = charger({ snapshots: [{ snapshot: { provider: 'beds24', status: 'confirmed', departure: '2026-09-10', id: '77' } }] })
  assert.strictEqual(await mod.isMenageValidated('u1', '12345', { arrival: '2026-09-10', id: '77' }, 'beds24'), true)
})


// ─── CONTROLE QUALITE DE L'HOTE (spec menage-sans-reservation §3.9) ─────────
// Decision de Thierry du 1er decembre 2026 : un controle qualite prevu entre le
// depart precedent et l'arrivee retient le code jusqu'a ce que LES DEUX soient
// faits. « Controle » et « Supplementaire » ne retiennent rien (la lecture ne
// cherche que `controle_qualite`).

const ARR = { arrival: '2026-09-10', id: '77' }
const DEPART_FAIT = {
  snapshots: [snap('2026-09-08')],
  tokens: [{ token: 'tk-1', property_ids: ['12345'] }],
  statut: { last_menage_at: '2026-09-09T10:00:00Z' }
}
const QC = { booking_id: 'hote-0a1b', departure_date: '2026-09-09' }

test('controle qualite prevu, PAS fait, depart fait -> le code ATTEND', async () => {
  const { mod } = charger({ ...DEPART_FAIT, controles: [QC], faits: [] })
  assert.strictEqual(await mod.etatMenage('u1', '12345', ARR, 'beds24'), 'controle_a_faire')
  assert.strictEqual(await mod.isMenageValidated('u1', '12345', ARR, 'beds24'), false,
    'le depart seul ne suffit plus quand l hote a prevu un controle qualite')
})

test('controle qualite FAIT et depart fait -> le code part', async () => {
  const { mod } = charger({ ...DEPART_FAIT, controles: [QC],
    faits: [{ booking_id: 'hote-0a1b', departure_date: '2026-09-09' }] })
  assert.strictEqual(await mod.etatMenage('u1', '12345', ARR, 'beds24'), 'fait')
  assert.strictEqual(await mod.isMenageValidated('u1', '12345', ARR, 'beds24'), true)
})

test('le « fait » se lit PAR IDENTITE : un autre jour du meme controle ne compte pas', async () => {
  const { mod } = charger({ ...DEPART_FAIT, controles: [QC],
    faits: [{ booking_id: 'hote-0a1b', departure_date: '2026-09-02' }] })
  assert.strictEqual(await mod.etatMenage('u1', '12345', ARR, 'beds24'), 'controle_a_faire')
})

test('deux controles dans la fenetre : TOUS doivent etre faits', async () => {
  const autre = { booking_id: 'hote-9z9z', departure_date: '2026-09-10' }
  const { mod } = charger({ ...DEPART_FAIT, controles: [QC, autre],
    faits: [{ booking_id: 'hote-0a1b', departure_date: '2026-09-09' }] })
  assert.strictEqual(await mod.etatMenage('u1', '12345', ARR, 'beds24'), 'controle_a_faire')
})

test('le menage de DEPART manque : c est lui qu on nomme, sans lire les controles', async () => {
  const { mod, req } = charger({ ...DEPART_FAIT, statut: { last_menage_at: '2026-09-05T10:00:00Z' },
    controles: [QC] })
  assert.strictEqual(await mod.etatMenage('u1', '12345', ARR, 'beds24'), 'a_faire')
  assert.strictEqual(req.controles, null, 'aucune lecture de plus quand le depart suffit a retenir le code')
})

test('un controle qualite retient le code MEME sur un bien sans suivi menage', async () => {
  const { mod } = charger({ snapshots: [snap('2026-09-08')], tokens: [], statut: null,
    controles: [QC] })
  assert.strictEqual(await mod.etatMenage('u1', '12345', ARR, 'beds24'), 'controle_a_faire')
})

test('premier sejour : pas de fenetre, pas de lecture des controles', async () => {
  const { mod, req } = charger({ snapshots: [], controles: [QC] })
  assert.strictEqual(await mod.etatMenage('u1', '12345', ARR, 'beds24'), 'premier_sejour')
  assert.strictEqual(req.controles, null)
})

test('la lecture des controles : bien, menages de l hote, type, non annules, fenetre bornes comprises', async () => {
  const { mod, req } = charger({ ...DEPART_FAIT, controles: [] })
  await mod.etatMenage('u1', '12345', ARR, 'beds24')
  const f = req.controles
  assert.ok(f, 'les controles doivent etre lus')
  assert.ok(f.eq.some(([c, v]) => c === 'property_id' && v === '12345'))
  assert.ok(f.eq.some(([c, v]) => c === 'type' && v === 'controle_qualite'),
    '« Controle » et « Supplementaire » ne retiennent rien')
  assert.deepStrictEqual(f.like, ['booking_id', 'hote-%'])
  assert.deepStrictEqual(f.neq, ['status', 'cancelled'])
  assert.deepStrictEqual(f.gte, ['departure_date', '2026-09-08'], 'borne basse = le depart precedent')
  assert.deepStrictEqual(f.lte, ['departure_date', '2026-09-10'], 'borne haute = l arrivee')
})

test('PANNE de lecture des controles : le code ATTEND', async () => {
  const { mod } = charger({ ...DEPART_FAIT, erreurControles: { message: 'timeout' } })
  assert.strictEqual(await mod.etatMenage('u1', '12345', ARR, 'beds24'), 'inconnu')
  assert.strictEqual(await mod.isMenageValidated('u1', '12345', ARR, 'beds24'), false)
})

test('PANNE de lecture des faits : le code ATTEND', async () => {
  const { mod } = charger({ ...DEPART_FAIT, controles: [QC], erreurFaits: { message: 'timeout' } })
  assert.strictEqual(await mod.etatMenage('u1', '12345', ARR, 'beds24'), 'inconnu')
})

test('colonne `type` ABSENTE (migration pas collee) : rien ne change, le code part', async () => {
  // Sans la colonne, aucun menage de l'hote n'a pu naitre. Lire « inconnu »
  // retiendrait tous les codes de tous les biens entre le push et le collage.
  const { mod } = charger({ ...DEPART_FAIT,
    erreurControles: { code: '42703', message: 'column menages.type does not exist' } })
  assert.strictEqual(await mod.etatMenage('u1', '12345', ARR, 'beds24'), 'fait')
})

test('un lot de controles PLEIN est un doute : le code attend', async () => {
  const plein = Array.from({ length: 50 }, (_, i) => ({ booking_id: `hote-${i}`, departure_date: '2026-09-09' }))
  const { mod } = charger({ ...DEPART_FAIT, controles: plein,
    faits: plein.map(c => ({ ...c })) })
  assert.strictEqual(await mod.etatMenage('u1', '12345', ARR, 'beds24'), 'inconnu')
})

test('PANNE de lecture des séjours précédents : ce n\'est PAS un premier séjour, le code ATTEND', async () => {
  // Review 1 du lot menage-sans-reservation, constat 3 (défaut antérieur au
  // lot) : l'erreur était avalée, la panne se lisait « premier voyageur », et le
  // code partait sans ménage de départ ni contrôle qualité.
  const { mod, req } = charger({ ...DEPART_FAIT, controles: [QC], erreurSnapshots: { message: 'timeout' } })
  assert.strictEqual(await mod.etatMenage('u1', '12345', ARR, 'beds24'), 'inconnu')
  assert.strictEqual(await mod.isMenageValidated('u1', '12345', ARR, 'beds24'), false)
  assert.strictEqual(req.controles, null, 'rien d\'autre n\'est lu sur une panne')
})
