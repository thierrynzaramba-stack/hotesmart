// tests/messages-pieces.test.js — le writer des photos des messages
// (lib/messages/pieces.js ; spec docs/specs/spec-messages-photos.md §3-§4).
//
// ⚠ ON EPROUVE LES CHEMINS REELS : la copie passe par un vrai `fetch` double
// (corps en flux, en-tetes, redirection), un vrai double de la table qui
// APPLIQUE ses filtres, et un double de l'espace qui garde ce qu'on y depose.

const test = require('node:test')
const assert = require('node:assert/strict')
const P = require('../lib/messages/pieces')

const COMPTE = '85e3a0ef-75bd-4c11-a3b7-e2811067dc36'
const AUTRE = '11111111-2222-3333-4444-555555555555'
const MSG = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee'
const URL_OK = 'https://app.channex.io/api/v1/attachments/1955828e/abc/photo.jpeg'
const APRES = '2026-12-20T10:00:00Z'
const AVANT = '2026-12-14T10:00:00Z'

// Des octets d'image reels, dans leur en-tete.
const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(200, 7)])
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(50, 1)])
const WEBP = Buffer.concat([Buffer.from('RIFF'), Buffer.alloc(4), Buffer.from('WEBP'), Buffer.alloc(20)])
const HEIC = Buffer.concat([Buffer.alloc(4), Buffer.from('ftypheic'), Buffer.alloc(20)])

// ─── 1. Les adresses acceptees ──────────────────────────────────────────────

test('LE TEST QUI COMPTE : seule une adresse de piece Channex est acceptee — rien d\'autre ne sera telecharge', () => {
  assert.equal(P.adresseAcceptee(URL_OK), URL_OK)
  assert.equal(P.adresseAcceptee({ url: URL_OK }), URL_OK, 'la forme objet { url } aussi')
  for (const refusee of [
    'http://app.channex.io/api/v1/attachments/a/b.jpeg',          // du clair
    'https://app.channex.io.evil.com/api/v1/attachments/a.jpeg',  // l'hote prolonge
    'https://evil.com/api/v1/attachments/a.jpeg',
    'https://staging.channex.io/api/v1/attachments/a.jpeg',
    'https://user:pass@app.channex.io/api/v1/attachments/a.jpeg', // identifiants
    'https://app.channex.io:8443/api/v1/attachments/a.jpeg',      // un port
    'https://app.channex.io/api/v1/bookings/a',                   // un autre chemin
    'https://169.254.169.254/latest/meta-data',
    'file:///etc/passwd',
    'https://app.channex.io/api/v1/attachments/' + 'x'.repeat(2100),
    '', null, 42, {}, { url: 7 }
  ]) assert.equal(P.adresseAcceptee(refusee), null, String(refusee).slice(0, 60))
})

test('LE TEST QUI COMPTE : les photos d\'AVANT la mise en service ne sont pas notees (decision du 14 decembre)', () => {
  assert.deepEqual(P.piecesANoter([URL_OK], { sentAt: AVANT }), [])
  assert.deepEqual(P.piecesANoter([URL_OK], { sentAt: APRES }), [{ source_url: URL_OK, ordre: 0 }])
  // Un instant Channex SANS fuseau est de l'UTC, comme partout au coeur.
  assert.deepEqual(P.piecesANoter([URL_OK], { sentAt: '2026-12-14T23:59:59' }), [])
  assert.equal(P.piecesANoter([URL_OK], { sentAt: '2026-12-15T00:00:01' }).length, 1)
  // Sans instant : le message arrive maintenant.
  assert.equal(P.piecesANoter([URL_OK], { sentAt: null, maintenant: Date.parse(APRES) }).length, 1)
  assert.equal(P.piecesANoter([URL_OK], { sentAt: null, maintenant: Date.parse(AVANT) }).length, 0)
})

test('les pieces notees : dedoublonnees, dans leur ordre, bornees a 10, sans ce qui n\'est pas Channex', () => {
  const u = (i) => `https://app.channex.io/api/v1/attachments/f/${i}.jpeg`
  const r = P.piecesANoter([u(1), 'https://evil.com/x.jpeg', u(1), { url: u(2) }, u(3)], { sentAt: APRES })
  assert.deepEqual(r, [{ source_url: u(1), ordre: 0 }, { source_url: u(2), ordre: 1 }, { source_url: u(3), ordre: 2 }])
  assert.equal(P.piecesANoter(Array.from({ length: 15 }, (_, i) => u(i)), { sentAt: APRES }).length, 10)
  assert.deepEqual(P.piecesANoter(null, { sentAt: APRES }), [])
  assert.deepEqual(P.piecesANoter('pas une liste', { sentAt: APRES }), [])
})

// ─── 2. Noter ───────────────────────────────────────────────────────────────

function tableDouble ({ erreurUpsert = null } = {}) {
  const journal = { upserts: [] }
  return {
    journal,
    from (t) {
      return {
        upsert (lignes, opts) { journal.upserts.push({ table: t, lignes, opts }); return Promise.resolve({ error: erreurUpsert }) }
      }
    }
  }
}

test('LE TEST QUI COMPTE : noter est idempotent — une relecture ne remet pas une piece copiee a copier', async () => {
  const db = tableDouble()
  const r = await P.noterPieces(db, { userId: COMPTE, messageId: MSG, pieces: [{ source_url: URL_OK, ordre: 0 }] })
  assert.deepEqual(r, { ok: true, notees: 1 })
  const u = db.journal.upserts[0]
  assert.equal(u.table, 'messages_pieces')
  assert.deepEqual(u.opts, { onConflict: 'message_id,source_url', ignoreDuplicates: true },
    'un conflit ne reecrit RIEN (ignoreDuplicates) : le statut copiee survit a la relecture')
  assert.deepEqual(u.lignes, [{ message_id: MSG, user_id: COMPTE, source_url: URL_OK, ordre: 0 }],
    'ni statut ni chemin poses ici : la ligne nait a_copier par defaut')
})

test('noter sans piece, sans message ou sans compte n\'ecrit rien ; une table absente se dit, ne leve pas', async () => {
  const db = tableDouble()
  assert.deepEqual(await P.noterPieces(db, { userId: COMPTE, messageId: MSG, pieces: [] }), { ok: true, notees: 0 })
  assert.deepEqual(await P.noterPieces(db, { userId: COMPTE, messageId: null, pieces: [{ source_url: URL_OK, ordre: 0 }] }), { ok: true, notees: 0 })
  assert.deepEqual(await P.noterPieces(db, { userId: null, messageId: MSG, pieces: [{ source_url: URL_OK, ordre: 0 }] }), { ok: true, notees: 0 })
  assert.equal(db.journal.upserts.length, 0)
  const absente = tableDouble({ erreurUpsert: { code: 'PGRST205', message: "Could not find the table 'public.messages_pieces' in the schema cache" } })
  const r = await P.noterPieces(absente, { userId: COMPTE, messageId: MSG, pieces: [{ source_url: URL_OK, ordre: 0 }] })
  assert.equal(r.ok, false)
  assert.equal(r.motif, 'migration_absente')
})

test('migrationAbsente : le nom de la table est exige — une autre table absente ne coupe pas les photos', () => {
  assert.equal(P.migrationAbsente({ code: 'PGRST200', message: "Could not find a relationship between 'messages' and 'messages_pieces' in the schema cache" }), true)
  assert.equal(P.migrationAbsente({ code: '42P01', message: 'relation "public.messages_pieces" does not exist' }), true)
  assert.equal(P.migrationAbsente({ code: '42P01', message: 'relation "public.autre" does not exist' }), false)
  assert.equal(P.migrationAbsente({ code: '23505', message: 'duplicate key messages_pieces' }), false)
  assert.equal(P.migrationAbsente(null), false)
})

// ─── 3. Le type, lu dans les octets ─────────────────────────────────────────

test('le type d\'une image se lit dans SES octets, jamais dans l\'en-tete du partenaire', () => {
  assert.deepEqual(P.typeDeLImage(JPEG), { mime: 'image/jpeg', ext: 'jpg' })
  assert.deepEqual(P.typeDeLImage(PNG), { mime: 'image/png', ext: 'png' })
  assert.deepEqual(P.typeDeLImage(WEBP), { mime: 'image/webp', ext: 'webp' })
  assert.deepEqual(P.typeDeLImage(HEIC), { mime: 'image/heic', ext: 'heic' })
  assert.equal(P.typeDeLImage(Buffer.from('<html><script>alert(1)</script></html>')), null)
  assert.equal(P.typeDeLImage(Buffer.from('%PDF-1.7 ......')), null)
  assert.equal(P.typeDeLImage(Buffer.alloc(3)), null)
})

// ─── 4. La copie ────────────────────────────────────────────────────────────

const ID = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const piece = (n, over = {}) => ({ id: ID(n), user_id: COMPTE, message_id: MSG, source_url: URL_OK, echecs: 0, statut: 'a_copier', cree_le: `2026-12-20T10:00:${String(n).padStart(2, '0')}Z`, ...over })

// Un double qui APPLIQUE les filtres de la file et des mises a jour, et un
// espace qui garde ce qu'on y depose.
function base (lignes, { erreurLecture = null, erreurDepot = null, depotSansFin = false } = {}) {
  const journal = { lectures: [], updates: [], depots: [] }
  const db = {
    journal, lignes,
    from (t) {
      const etat = { filtres: [], ordre: null, limite: null }
      const lire = () => {
        journal.lectures.push({ table: t, ...etat })
        if (erreurLecture) return { data: null, error: erreurLecture }
        let l = lignes.filter(x => etat.filtres.every(([c, v]) => String(x[c]) === String(v)))
        if (etat.ordre) l = [...l].sort((a, b) => (a[etat.ordre[0]] < b[etat.ordre[0]] ? 1 : -1) * (etat.ordre[1] ? -1 : 1))
        if (etat.limite != null) l = l.slice(0, etat.limite)
        return { data: l.map(x => ({ ...x })), error: null }
      }
      const q = {
        select () { return q },
        eq (c, v) { etat.filtres.push([c, v]); return q },
        order (c, o) { etat.ordre = [c, !(o && o.ascending === false)]; return q },
        limit (n) { etat.limite = n; return q },
        then (ok, ko) { return Promise.resolve(lire()).then(ok, ko) },
        update (patch) {
          const filtres = []
          const u = {
            eq (c, v) { filtres.push([c, v]); return u },
            then (ok, ko) {
              const touchees = lignes.filter(x => filtres.every(([c, v]) => String(x[c]) === String(v)))
              journal.updates.push({ patch, filtres, touchees: touchees.map(x => x.id) })
              for (const x of touchees) Object.assign(x, patch)
              return Promise.resolve({ error: null }).then(ok, ko)
            }
          }
          return u
        }
      }
      return q
    },
    storage: {
      from (bucket) {
        return {
          upload (chemin, octets, opts) {
            journal.depots.push({ bucket, chemin, octets, opts })
            if (depotSansFin) return new Promise(() => {})
            return Promise.resolve(erreurDepot ? { data: null, error: erreurDepot } : { data: { path: chemin }, error: null })
          }
        }
      }
    }
  }
  return db
}

// Un `fetch` double qui rend un VRAI corps en flux (ReadableStream) : la
// taille se compte a la lecture, comme en production.
function reponseImage (octets, { status = 200, entetes = {}, url = URL_OK } = {}) {
  const corps = new ReadableStream({ start (c) { c.enqueue(new Uint8Array(octets)); c.close() } })
  const r = new Response(corps, { status, headers: { 'content-type': 'image/jpeg', ...entetes } })
  // L'adresse FINALE, apres redirections, comme `fetch` la rend.
  Object.defineProperty(r, 'url', { value: url })
  return r
}

test('LE TEST QUI COMPTE : une piece a copier est telechargee, deposee dans l\'espace prive, et passe copiee', async () => {
  const lignes = [piece(1)]
  const db = base(lignes)
  const appels = []
  const r = await P.copierPieces(db, { echeance: Date.now() + 30000, fetchImpl: async (u, o) => { appels.push({ u, o }); return reponseImage(JPEG) } })
  assert.deepEqual(r, { lues: 1, copiees: 1, echecs: 0, abandonnees: 0 })
  assert.equal(appels.length, 1)
  assert.equal(appels[0].u, URL_OK)
  assert.ok(appels[0].o.signal, 'le telechargement a son propre delai')
  // Recette staging du 15 decembre 2026 : Channex rend 406 a `Accept: image/*`.
  assert.equal(appels[0].o.headers.accept, '*/*', 'Channex refuse image/* (406)')
  const d = db.journal.depots[0]
  assert.equal(d.bucket, 'messages-photos', 'l\'espace PRIVE')
  assert.equal(d.chemin, `${COMPTE}/${MSG}/${ID(1)}.jpg`, 'compte / message / piece')
  assert.equal(d.opts.contentType, 'image/jpeg', 'le type LU dans les octets')
  assert.equal(Buffer.compare(d.octets, JPEG), 0, 'les octets telecharges, intacts')
  assert.equal(lignes[0].statut, 'copiee')
  assert.equal(lignes[0].chemin, d.chemin)
  assert.equal(lignes[0].type_mime, 'image/jpeg')
  assert.equal(lignes[0].octets, JPEG.length)
  assert.ok(lignes[0].copiee_le)
  const maj = db.journal.updates[0]
  assert.deepEqual(maj.filtres, [['id', ID(1)], ['statut', 'a_copier']], 'la mise a jour ne touche qu\'une piece encore a copier')
  // La file : statut a_copier, les plus recentes d'abord, bornee a 20.
  const lecture = db.journal.lectures[0]
  assert.deepEqual(lecture.filtres, [['statut', 'a_copier']])
  assert.deepEqual(lecture.ordre, ['cree_le', false])
  assert.equal(lecture.limite, 20)
})

test('un echec se reessaie ; au cinquieme, la piece reste en echec (et la page le dira)', async () => {
  const lignes = [piece(1, { echecs: 3 })]
  const db = base(lignes)
  const ko = async () => reponseImage(JPEG, { status: 500 })
  let r = await P.copierPieces(db, { echeance: Date.now() + 30000, fetchImpl: ko })
  assert.deepEqual(r, { lues: 1, copiees: 0, echecs: 1, abandonnees: 0 })
  assert.equal(lignes[0].statut, 'a_copier')
  assert.equal(lignes[0].echecs, 4)
  assert.equal(lignes[0].motif, 'http_500')
  r = await P.copierPieces(db, { echeance: Date.now() + 30000, fetchImpl: ko })
  assert.deepEqual(r, { lues: 1, copiees: 0, echecs: 0, abandonnees: 1 })
  assert.equal(lignes[0].statut, 'echec')
  assert.equal(lignes[0].echecs, 5)
  // Elle ne revient plus dans la file.
  r = await P.copierPieces(db, { echeance: Date.now() + 30000, fetchImpl: ko })
  assert.equal(r.lues, 0)
})

test('LE TEST QUI COMPTE : ce qui n\'est pas une image n\'entre pas dans l\'espace — abandonne aussitot', async () => {
  const lignes = [piece(1)]
  const db = base(lignes)
  const r = await P.copierPieces(db, { echeance: Date.now() + 30000,
    fetchImpl: async () => reponseImage(Buffer.from('<html><script>alert(1)</script></html>'.padEnd(64, ' '))) })
  assert.equal(r.abandonnees, 1)
  assert.equal(db.journal.depots.length, 0, 'rien n\'est depose')
  assert.equal(lignes[0].statut, 'echec')
  assert.equal(lignes[0].motif, 'pas_une_image')
})

test('trop lourde : refusee sur l\'annonce, ET sur ce qui est lu quand l\'annonce manque ou ment', async () => {
  const lourde = Buffer.concat([JPEG, Buffer.alloc(P.MAX_OCTETS)])
  for (const entetes of [{ 'content-length': String(lourde.length) }, {}, { 'content-length': '100' }]) {
    const lignes = [piece(1)]
    const db = base(lignes)
    const r = await P.copierPieces(db, { echeance: Date.now() + 30000, fetchImpl: async () => reponseImage(lourde, { entetes }) })
    assert.equal(r.abandonnees, 1, JSON.stringify(entetes))
    assert.equal(lignes[0].motif, 'trop_lourde')
    assert.equal(db.journal.depots.length, 0)
  }
})

// La forme mesuree a la recette staging du 15 decembre 2026 : Channex rend
// 302 vers son espace de stockage, adresse presignee.
const STOCKAGE = 'https://production-log-storage.fra1.digitaloceanspaces.com/channex-channel-attachments/fil/a/1.jpeg?X-Amz-Signature=abc'
const redirige = (location, status = 302) => {
  const r = new Response(null, { status, headers: location ? { location } : {} })
  Object.defineProperty(r, 'url', { value: URL_OK })
  return r
}

test('LE TEST QUI COMPTE : la redirection de Channex vers SON stockage est suivie, une fois, apres controle', async () => {
  const lignes = [piece(1)]
  const db = base(lignes)
  const appels = []
  const r = await P.copierPieces(db, { echeance: Date.now() + 30000, fetchImpl: async (u, o) => {
    appels.push({ u, o })
    return appels.length === 1 ? redirige(STOCKAGE) : reponseImage(JPEG, { url: STOCKAGE })
  } })
  assert.equal(r.copiees, 1)
  assert.equal(lignes[0].statut, 'copiee')
  assert.deepEqual(appels.map(a => a.u), [URL_OK, STOCKAGE], 'Channex, puis son stockage')
  assert.ok(appels.every(a => a.o.redirect === 'manual'), 'jamais suivie par fetch : la cible est controlee AVANT la requete')
  assert.ok(appels[0].o.signal)
  assert.equal(appels[1].o.signal, appels[0].o.signal, 'le MEME delai couvre les deux requetes')
  // L'adresse presignee ne va nulle part : ni en base, ni dans le bilan.
  assert.doesNotMatch(JSON.stringify(db.journal.updates) + JSON.stringify(r), /Signature|digitaloceanspaces/)
})

test('LE TEST QUI COMPTE : toute autre redirection est refusee SANS etre demandee', async () => {
  for (const location of [
    'http://169.254.169.254/latest/meta-data',                                                  // interne, en clair
    'https://169.254.169.254/channex-channel-attachments/x',                                    // une IP
    'https://evil.com/channex-channel-attachments/x.jpeg',                                      // un autre hote
    'https://autre-espace.fra1.digitaloceanspaces.com/channex-channel-attachments/x.jpeg',      // un autre espace
    'https://production-log-storage.fra1.digitaloceanspaces.com.evil.com/channex-channel-attachments/x',
    'https://production-log-storage.fra1.digitaloceanspaces.com/autre-dossier/x.jpeg',          // un autre dossier
    'https://production-log-storage.fra1.digitaloceanspaces.com:8443/channex-channel-attachments/x',
    'http://production-log-storage.fra1.digitaloceanspaces.com/channex-channel-attachments/x',  // en clair
    'https://x-production-log-storage.fra1.digitaloceanspaces.com/channex-channel-attachments/x', // un espace au nom prolonge
    'https://production-log-storage.nyc3.digitaloceanspaces.com/channex-channel-attachments/x', // une autre region
    'https://u:p@production-log-storage.fra1.digitaloceanspaces.com/channex-channel-attachments/x', // des identifiants
    'https://production-log-storage.fra1.digitaloceanspaces.com/channex-channel-attachments/' + 'x'.repeat(4100), // geante
    '/channex-channel-attachments/x',                                                           // relative : retombe sur Channex
    null                                                                                        // sans destination
  ]) {
    const lignes = [piece(1)]
    const db = base(lignes)
    const appels = []
    await P.copierPieces(db, { echeance: Date.now() + 30000, fetchImpl: async (u) => { appels.push(u); return redirige(location) } })
    assert.equal(appels.length, 1, `jamais demandee : ${String(location).slice(0, 90)}`)
    assert.equal(lignes[0].motif, 'redirection_refusee_302', String(location).slice(0, 90))
    assert.equal(db.journal.depots.length, 0)
  }
})

test('le motif d\'une redirection refusee porte son code, jamais l\'adresse', async () => {
  const lignes = [piece(1)]
  const db = base(lignes)
  await P.copierPieces(db, { echeance: Date.now() + 30000, fetchImpl: async () => redirige('https://evil.com/x', 307) })
  assert.equal(lignes[0].motif, 'redirection_refusee_307')
})

test('une seconde redirection est refusee, meme vers le stockage', async () => {
  const lignes = [piece(1)]
  const db = base(lignes)
  const appels = []
  await P.copierPieces(db, { echeance: Date.now() + 30000, fetchImpl: async (u) => { appels.push(u); return redirige(STOCKAGE) } })
  assert.equal(appels.length, 2)
  assert.equal(lignes[0].motif, 'redirection_refusee_302')
  assert.equal(db.journal.depots.length, 0)
})

test('une adresse que fetch normalise (espace, fragment) n\'est pas prise pour une redirection (constat 1)', async () => {
  const brute = 'https://app.channex.io/api/v1/attachments/fil/a b/1.jpeg#x'
  const lignes = [piece(1, { source_url: brute })]
  const db = base(lignes)
  const demandees = []
  const r = await P.copierPieces(db, { echeance: Date.now() + 30000, fetchImpl: async (u) => {
    demandees.push(u)
    // Comme undici : `res.url` porte la forme normalisee, sans fragment.
    return reponseImage(JPEG, { url: 'https://app.channex.io/api/v1/attachments/fil/a%20b/1.jpeg' })
  } })
  assert.equal(r.copiees, 1, JSON.stringify(lignes[0]))
  assert.deepEqual(demandees, ['https://app.channex.io/api/v1/attachments/fil/a%20b/1.jpeg'])
  // Et la redirection rend une cible sans fragment.
  assert.equal(P.redirectionAcceptee(STOCKAGE + '#f', URL_OK), STOCKAGE)
})

test('second filet : une reponse venue d\'ailleurs que l\'adresse demandee est refusee', async () => {
  const lignes = [piece(2)]
  const db = base(lignes)
  await P.copierPieces(db, { echeance: Date.now() + 30000, fetchImpl: async () => reponseImage(JPEG, { url: 'https://exemple.com/x.jpeg' }) })
  assert.equal(lignes[0].motif, 'redirection')
  assert.equal(db.journal.depots.length, 0)
})

test('LE TEST QUI COMPTE : une ligne dont l\'adresse n\'est pas Channex n\'est JAMAIS telechargee', async () => {
  const lignes = [piece(1, { source_url: 'https://169.254.169.254/latest/meta-data' })]
  const db = base(lignes)
  let appele = 0
  const r = await P.copierPieces(db, { echeance: Date.now() + 30000, fetchImpl: async () => { appele++; return reponseImage(JPEG) } })
  assert.equal(appele, 0)
  assert.equal(r.abandonnees, 1)
  assert.equal(lignes[0].statut, 'echec')
  assert.equal(lignes[0].motif, 'adresse_refusee')
})

test('bornee par le temps : rien ne commence sans reliquat, et un depot qui pend ne bloque pas le passage', async () => {
  const lignes = [piece(1), piece(2)]
  let db = base(lignes)
  let r = await P.copierPieces(db, { echeance: Date.now() + 1000, fetchImpl: async () => reponseImage(JPEG) })
  assert.equal(r.motif, 'sans_temps')
  assert.equal(db.journal.lectures.length, 0, 'pas meme la lecture de la file')
  // Un depot qui ne repond jamais, avec son delai PLEIN : la piece est notee
  // en echec a reessayer, et la copie rend la main avant l'echeance.
  db = base([piece(3)], { depotSansFin: true })
  const t0 = Date.now()
  r = await P.copierPieces(db, { echeance: t0 + 30000, delaiPieceMs: 900, fetchImpl: async () => reponseImage(JPEG) })
  assert.ok(Date.now() - t0 < 2500, `rendu en ${Date.now() - t0} ms`)
  assert.equal(r.echecs, 1)
  assert.equal(db.lignes[0].motif, 'depot_delai')
  assert.equal(db.lignes[0].echecs, 1)
})

test('LE TEST QUI COMPTE : une coupure par NOTRE budget n\'use pas un essai de la piece (review 1, constat 4)', async () => {
  // Commencee en fin de passage : moins que son delai plein.
  const lignes = [piece(1, { echecs: 4 })]
  const db = base(lignes)
  const t0 = Date.now()
  const r = await P.copierPieces(db, { echeance: t0 + 3300,
    fetchImpl: (u, o) => new Promise((resolve, reject) => o.signal.addEventListener('abort', () => reject(o.signal.reason))) })
  assert.ok(Date.now() - t0 < 4500)
  assert.equal(r.echecs, 1, 'comptee dans le bilan')
  assert.equal(lignes[0].echecs, 4, 'mais pas sur la piece : elle n\'est pas abandonnee')
  assert.equal(lignes[0].statut, 'a_copier')
  // Le depot coupe par le budget, pareil.
  const l2 = [piece(2, { echecs: 4 })]
  const db2 = base(l2, { depotSansFin: true })
  await P.copierPieces(db2, { echeance: Date.now() + 3200, fetchImpl: async () => reponseImage(JPEG) })
  assert.equal(l2[0].echecs, 4)
  assert.equal(l2[0].statut, 'a_copier')
})

test('un telechargement qui pend est coupe par son propre delai, et l\'essai compte', async () => {
  const lignes = [piece(1)]
  const db = base(lignes)
  const t0 = Date.now()
  const r = await P.copierPieces(db, { echeance: t0 + 30000, delaiPieceMs: 900,
    fetchImpl: (u, o) => new Promise((resolve, reject) => o.signal.addEventListener('abort', () => reject(o.signal.reason))) })
  assert.ok(Date.now() - t0 < 2500)
  assert.equal(r.echecs, 1)
  assert.equal(lignes[0].motif, 'delai')
  assert.equal(lignes[0].echecs, 1)
})

test('la file illisible ou absente ne leve pas', async () => {
  let r = await P.copierPieces(base([], { erreurLecture: { code: 'PGRST205', message: "Could not find the table 'public.messages_pieces'" } }), { echeance: Date.now() + 30000 })
  assert.equal(r.motif, 'migration_absente')
  r = await P.copierPieces(base([], { erreurLecture: { code: '57014', message: 'timeout' } }), { echeance: Date.now() + 30000 })
  assert.equal(r.motif, 'lecture')
})

// ─── 5. Ce que la page recoit ───────────────────────────────────────────────

test('LE TEST QUI COMPTE : la page ne recoit ni l\'adresse Channex ni le chemin — une adresse signee, ou un etat', async () => {
  const appels = []
  const db = { storage: { from: (b) => ({ createSignedUrls: async (chemins, duree) => {
    appels.push({ b, chemins, duree })
    // ⚠ DANS UN AUTRE ORDRE : le rapprochement se fait par le chemin.
    return { data: [...chemins].reverse().map(p => ({ path: p, signedUrl: `https://projet.supabase.co/storage/v1/object/sign/${b}/${p}?token=T` })), error: null }
  } }) } }
  const brutes = [
    { ordre: 1, statut: 'copiee', chemin: `${COMPTE}/${MSG}/b.png` },
    { ordre: 0, statut: 'copiee', chemin: `${COMPTE}/${MSG}/a.jpg` },
    { ordre: 2, statut: 'a_copier', chemin: null },
    { ordre: 3, statut: 'echec', chemin: null }
  ]
  const urls = await P.signerPieces(db, brutes)
  assert.equal(appels.length, 1, 'UN appel de signature')
  assert.equal(appels[0].b, 'messages-photos')
  assert.equal(appels[0].duree, 3600, 'une heure')
  assert.deepEqual(appels[0].chemins.sort(), [`${COMPTE}/${MSG}/a.jpg`, `${COMPTE}/${MSG}/b.png`], 'seules les copiees')
  const vues = P.piecesAffichees(brutes, urls)
  assert.deepEqual(vues.map(v => v.etat), ['prete', 'prete', 'en_cours', 'indisponible'], 'dans leur ordre')
  assert.equal('format' in vues[0], false)
  assert.match(vues[0].url, /a\.jpg\?token=T$/, 'la photo 0 recoit SON adresse')
  assert.match(vues[1].url, /b\.png\?token=T$/)
  const texte = JSON.stringify(vues)
  assert.doesNotMatch(texte, /channex/i)
  assert.doesNotMatch(texte, /"chemin"|"source_url"/)
})

test('une signature ratee rend la photo « en cours » — relue ensuite — pas indisponible pour toujours (review 1, constat 5)', async () => {
  const db = { storage: { from: () => ({ createSignedUrls: async () => ({ data: null, error: { message: 'panne' } }) }) } }
  const brutes = [{ ordre: 0, statut: 'copiee', chemin: 'x/y/z.jpg' }]
  const urls = await P.signerPieces(db, brutes)
  assert.deepEqual(P.piecesAffichees(brutes, urls), [{ etat: 'en_cours' }])
  const rien = { storage: { from: () => ({ createSignedUrls: async () => { throw new Error('ne doit pas etre appele') } }) } }
  assert.equal((await P.signerPieces(rien, [{ statut: 'a_copier' }])).size, 0, 'rien a signer : aucun appel')
})

test('une photo HEIC est rendue avec son format : la page en fait un lien, pas une image cassee (review 1, constat 2)', () => {
  const urls = new Map([['u/m/p.heic', 'https://projet.supabase.co/x/p.heic?token=T'], ['u/m/q.HEIF', 'https://projet.supabase.co/x/q.HEIF?token=T']])
  assert.deepEqual(P.pieceAffichee({ statut: 'copiee', chemin: 'u/m/p.heic' }, urls), { etat: 'prete', url: 'https://projet.supabase.co/x/p.heic?token=T', format: 'heic' })
  assert.equal(P.pieceAffichee({ statut: 'copiee', chemin: 'u/m/q.HEIF' }, urls).format, 'heic')
})
