// tests/messages-traduction.test.js — le writer unique des traductions de
// messages (lib/messages/traduction.js ; spec spec-messages-traduction.md §4).
//
// Ce qui est prouve ici : rien n'est ecrit sans etre valide, une traduction
// qui altere un chiffre est refusee, un echec n'efface jamais la derniere
// traduction reussie, et l'ecran ne recoit que la version de SA langue, a jour.
// Aucune horloge lue : les instants sont injectes.

const test = require('node:test')
const assert = require('node:assert/strict')
const crypto = require('node:crypto')
const fs = require('node:fs')
const path = require('node:path')
const T = require('../lib/messages/traduction')

const md5 = (s) => crypto.createHash('md5').update(s, 'utf8').digest('hex')
const msg = (i, body, extra = {}) => ({ id: 'id-' + i, user_id: 'u1', booking_id: 'b1', property_id: '169567',
  body, empreinte: md5(body), echecs: 0, created_at: `2026-12-09T21:${String(10 + i).padStart(2, '0')}:00Z`, ...extra })

// ─── L'empreinte ────────────────────────────────────────────────────────────

test('l\'empreinte est le md5 du body, null valant « » — la meme regle que message_empreinte (SQL)', () => {
  assert.equal(T.empreinte('Hola'), md5('Hola'))
  assert.equal(T.empreinte(null), md5(''))
  assert.equal(T.empreinte(undefined), md5(''))
  const sql = fs.readFileSync(path.join(__dirname, '..', 'migrations', '2026-12-10-messages-traductions.sql'), 'utf8')
  assert.match(sql, /select md5\(coalesce\(p_body, ''\)\);/)
})

// ─── Rien a traduire ────────────────────────────────────────────────────────

test('rien a traduire : moins de trois lettres (« ok », « Sí », un emoji, « 18h »)', () => {
  for (const s of ['', '   ', 'ok', 'Sí', '👍', '👍👍 !!', '18h', '06 66 52 44 24']) assert.equal(T.rienATraduire(s), true, s)
  for (const s of ['Merci', 'Hola María', 'ありがとう']) assert.equal(T.rienATraduire(s), false, s)
})

// ─── Les elements proteges ──────────────────────────────────────────────────

test('LE TEST QUI COMPTE : une heure convertie est un refus (« 18h » ne devient pas « 6 pm »)', () => {
  assert.equal(T.protegesIntacts('Les arrivées se font à partir de 18h', 'Check-in is from 6 pm'), false)
  assert.equal(T.protegesIntacts('Les arrivées se font à partir de 18h', 'Check-in is from 18h'), true)
})

test('les chiffres se comptent : « du 2 au 6 » exige un 2 ET un 6, pas seulement les memes chiffres', () => {
  assert.equal(T.protegesIntacts('del 2 al 6 de enero', 'du 2 au 6 janvier'), true)
  assert.equal(T.protegesIntacts('del 2 al 6 de enero', 'du 2 au 2 janvier'), false)
  assert.equal(T.protegesIntacts('2 adultes et 2 enfants', '2 adults and children'), false)
  // « 1 » n'est pas trouve dans « 18 » : on compare des suites entieres.
  assert.equal(T.protegesIntacts('appartement 1', 'flat 18'), false)
})

test('le telephone, l\'adresse e-mail et le lien sont recopies a l\'identique', () => {
  const src = 'Appelez le 0666524424 ou écrivez à hote@exemple.fr — infos : https://exemple.fr/a?b=2.'
  assert.equal(T.protegesIntacts(src, 'Call 0666524424 or write to hote@exemple.fr — info: https://exemple.fr/a?b=2'), true)
  assert.equal(T.protegesIntacts(src, 'Call 0666524424 or write to host@exemple.fr — info: https://exemple.fr/a?b=2'), false)
  assert.equal(T.protegesIntacts(src, 'Call 0666524424 or write to hote@exemple.fr — info: https://exemple.fr/a?b=3'), false)
  assert.equal(T.protegesIntacts(src, 'Call 066 652 4424 or write to hote@exemple.fr — info: https://exemple.fr/a?b=2'), false)
})

test('un texte sans chiffre ni lien n\'impose rien, et une traduction peut AJOUTER un chiffre', () => {
  assert.equal(T.protegesIntacts('Somos una familia', 'We are a family'), true)
  assert.equal(T.protegesIntacts('dos adultos', '2 adults'), true)
})

// ─── Les lots ───────────────────────────────────────────────────────────────

test('un fil se decoupe en lots de 10 messages ou 3 000 caracteres', () => {
  const douze = Array.from({ length: 12 }, (_, i) => msg(i, 'Hola ' + i))
  assert.deepEqual(T.lotsDuFil(douze).map(l => l.length), [10, 2])
  const longs = [msg(1, 'a'.repeat(1800)), msg(2, 'b'.repeat(1800)), msg(3, 'c'.repeat(10))]
  assert.deepEqual(T.lotsDuFil(longs).map(l => l.length), [1, 2])
  // Un message seul plus long que la borne fait un lot a lui.
  assert.deepEqual(T.lotsDuFil([msg(1, 'x'.repeat(5000)), msg(2, 'y')]).map(l => l.length), [1, 1])
})

test('le prompt porte des cles courtes (m1, m2…), jamais l\'identifiant du message', () => {
  const p = T.construirePrompt([msg(1, 'Hola'), msg(2, 'Gracias')])
  assert.match(p, /"m1":"Hola","m2":"Gracias"/)
  assert.ok(!p.includes('id-1'))
  assert.match(p, /« 18h » reste « 18h »/)
})

// ─── La reponse du modele ───────────────────────────────────────────────────

const lot2 = [msg(1, 'Hola, llegamos a las 18h'), msg(2, 'Merci beaucoup')]
const bonne = { m1: { source: 'es', fr: 'Bonjour, nous arrivons à 18h', en: 'Hi, we arrive at 18h' },
  m2: { source: 'fr', en: 'Thank you very much', es: 'Muchas gracias' } }

test('une reponse valide donne un verdict PAR message, sans la langue source', () => {
  const r = T.lireReponse(JSON.stringify(bonne), lot2)
  assert.equal(r.ok, true)
  assert.deepEqual(r.resultats[0], { ok: true, textes: bonne.m1 })
  assert.deepEqual(r.resultats[1], { ok: true, textes: bonne.m2 })
})

test('une langue hors fr/en/es exige les trois traductions', () => {
  const lot = [msg(1, 'Danke schön für alles')]
  assert.equal(T.lireReponse(JSON.stringify({ m1: { source: 'de', fr: 'Merci', en: 'Thanks' } }), lot).resultats[0].motif, 'traduction_vide')
  assert.equal(T.lireReponse(JSON.stringify({ m1: { source: 'de', fr: 'Merci', en: 'Thanks', es: 'Gracias' } }), lot).resultats[0].ok, true)
})

test('la reponse ENTIERE est refusee : JSON illisible, ou message invente', () => {
  assert.deepEqual(T.lireReponse('pas du json', lot2), { ok: false, motif: 'json_illisible' })
  assert.deepEqual(T.lireReponse('[]', lot2), { ok: false, motif: 'json_illisible' })
  assert.deepEqual(T.lireReponse(JSON.stringify({ ...bonne, m3: bonne.m1 }), lot2), { ok: false, motif: 'message_invente' })
  // Les balises de code autour du JSON sont tolerees.
  assert.equal(T.lireReponse('```json\n' + JSON.stringify(bonne) + '\n```', lot2).ok, true)
})

test('un message refuse ne fait pas tomber son voisin', () => {
  const cas = [
    [{ m2: bonne.m2 }, 'message_manquant'],
    [{ m1: { source: 'espagnol', fr: 'x', en: 'y' }, m2: bonne.m2 }, 'langue_illisible'],
    [{ m1: { ...bonne.m1, de: 'Hallo' }, m2: bonne.m2 }, 'langue_inventee'],
    [{ m1: { source: 'es', fr: '  ', en: 'Hi, we arrive at 18h' }, m2: bonne.m2 }, 'traduction_vide'],
    [{ m1: { source: 'es', fr: 'x'.repeat(1000), en: 'Hi, we arrive at 18h' }, m2: bonne.m2 }, 'traduction_trop_longue'],
    [{ m1: { source: 'es', fr: 'Bonjour, nous arrivons à 18h', en: 'Hi, we arrive at 6 pm' }, m2: bonne.m2 }, 'chiffres_alteres']
  ]
  for (const [rep, motif] of cas) {
    const r = T.lireReponse(JSON.stringify(rep), lot2)
    assert.equal(r.ok, true, motif)
    assert.deepEqual(r.resultats[0], { ok: false, motif }, motif)
    assert.equal(r.resultats[1].ok, true, motif)
  }
})

// ─── L'appel ────────────────────────────────────────────────────────────────

function fauxClient (reponse) {
  const demandes = []
  return {
    demandes,
    messages: { async create (corps, options) {
      demandes.push({ corps, options })
      if (reponse instanceof Error) throw reponse
      return reponse
    } }
  }
}

// ⚠ HAIKU 5.5 RAISONNE : le premier bloc peut etre la reflexion, vide. Lu par
// position, aucun message ne serait plus traduit dans le fil.
test('LE TEST QUI COMPTE : traduireLot lit la reponse APRES le bloc de raisonnement ; effort bas, marge de tokens', async () => {
  const client = fauxClient({ stop_reason: 'end_turn', content: [
    { type: 'thinking', thinking: '', signature: 's' }, { type: 'text', text: JSON.stringify(bonne) }] })
  const r = await T.traduireLot(lot2, { anthropic: client, timeoutMs: 20000 })
  assert.equal(r.ok, true)
  assert.deepEqual(client.demandes[0].corps.output_config, { effort: 'low' })
  assert.ok(client.demandes[0].corps.max_tokens >= T.maxTokensPour(lot2) + 3000)
})

test('traduireLot : un appel, borne dans le cron (delai, aucune relance), au modele Haiku', async () => {
  const client = fauxClient({ stop_reason: 'end_turn', content: [{ type: 'text', text: JSON.stringify(bonne) }] })
  const r = await T.traduireLot(lot2, { anthropic: client, timeoutMs: 20000 })
  assert.equal(r.ok, true)
  assert.equal(r.appels, 1)
  assert.equal(client.demandes.length, 1)
  assert.equal(client.demandes[0].corps.model, T.MODELE)
  assert.deepEqual(client.demandes[0].options, { timeout: 20000, maxRetries: 0 })
})

test('traduireLot : une reponse coupee ou une panne est un echec du lot, sans lever', async () => {
  const coupee = await T.traduireLot(lot2, { anthropic: fauxClient({ stop_reason: 'max_tokens', content: [{ type: 'text', text: '{"m1":' }] }) })
  assert.deepEqual(coupee, { ok: false, motif: 'reponse_tronquee', appels: 1 })
  const panne = await T.traduireLot(lot2, { anthropic: fauxClient(new Error('credit epuise')) })
  assert.equal(panne.ok, false)
  assert.equal(panne.motif, 'appel_en_echec')
  assert.equal(panne.appels, 1)
})

// ─── Les ecritures ──────────────────────────────────────────────────────────

function fauxEcrivain () {
  const upserts = []
  return { upserts, from (table) {
    assert.equal(table, 'messages_traductions')
    return { async upsert (lignes, opts) { upserts.push({ lignes, opts }); return { error: null } } }
  } }
}

test('⚠ un echec n\'ecrit NI empreinte NI textes : la derniere traduction reussie reste intacte', async () => {
  const sb = fauxEcrivain()
  const sortie = T.lireReponse(JSON.stringify({ m1: { source: 'es', fr: 'x', en: '6 pm' }, m2: bonne.m2 }), lot2)
  const b = await T.ecrireResultats(sb, lot2, sortie, { maintenant: Date.parse('2026-12-10T15:00:00Z') })
  assert.deepEqual([b.traduits, b.echecs], [1, 1])
  assert.equal(sb.upserts.length, 2, 'deux ecritures, jamais un melange')
  for (const u of sb.upserts) {
    assert.deepEqual(u.opts, { onConflict: 'message_id' })
    const cles = u.lignes.map(l => Object.keys(l).sort().join(','))
    assert.equal(new Set(cles).size, 1, 'les lignes d\'une ecriture ont les memes colonnes')
  }
  const [ok, ko] = sb.upserts.map(u => u.lignes[0])
  assert.deepEqual(ok, { message_id: 'id-2', user_id: 'u1', empreinte: md5('Merci beaucoup'), textes: bonne.m2,
    traduit_le: '2026-12-10T15:00:00.000Z', echec_le: null, echec_empreinte: null, echecs: 0 })
  assert.deepEqual(ko, { message_id: 'id-1', user_id: 'u1', echec_le: '2026-12-10T15:00:00.000Z',
    echec_empreinte: md5('Hola, llegamos a las 18h'), echecs: 1 })
})

test('un lot en echec complet ecrit une tentative par message, et le compteur monte', async () => {
  const sb = fauxEcrivain()
  const lot = [msg(1, 'Hola', { echecs: 2 }), msg(2, 'Gracias')]
  const b = await T.ecrireResultats(sb, lot, { ok: false, motif: 'json_illisible' }, { maintenant: 0 })
  assert.deepEqual([b.traduits, b.echecs], [0, 2])
  assert.equal(sb.upserts.length, 1)
  assert.deepEqual(sb.upserts[0].lignes.map(l => l.echecs), [3, 1])
})

test('« rien a traduire » est une reussite VIDE, ecrite avec son empreinte', async () => {
  const sb = fauxEcrivain()
  await T.ecrireVides(sb, [msg(1, 'ok')], { maintenant: 0 })
  assert.deepEqual(sb.upserts[0].lignes[0].textes, {})
  assert.equal(sb.upserts[0].lignes[0].empreinte, md5('ok'))
})

// ─── La lecture par l'ecran ─────────────────────────────────────────────────

test('l\'ecran ne recoit que la version de SA langue, et rien pour un message deja dans sa langue', () => {
  const m = { body: 'Hola, llegamos a las 18h' }
  const t = { empreinte: md5(m.body), textes: bonne.m1 }
  assert.deepEqual(T.traductionPour(m, t, 'fr'), { source: 'es', texte: bonne.m1.fr })
  assert.deepEqual(T.traductionPour(m, t, 'en'), { source: 'es', texte: bonne.m1.en })
  assert.equal(T.traductionPour(m, t, 'es'), null, 'deja en espagnol')
  assert.equal(T.traductionPour(m, t, 'de'), null, 'langue de lecture inconnue')
  // PostgREST peut rendre la ligne embarquee dans un tableau.
  assert.deepEqual(T.traductionPour(m, [t], 'fr'), { source: 'es', texte: bonne.m1.fr })
})

test('⚠ une traduction PERIMEE n\'est jamais servie, ni une reussite vide, ni une absence', () => {
  const m = { body: 'Hola, llegamos a las 19h' }
  assert.equal(T.traductionPour(m, { empreinte: md5('Hola, llegamos a las 18h'), textes: bonne.m1 }, 'fr'), null)
  assert.equal(T.traductionPour(m, { empreinte: md5(m.body), textes: {} }, 'fr'), null)
  assert.equal(T.traductionPour(m, null, 'fr'), null)
  assert.equal(T.traductionPour(m, [], 'fr'), null)
})

test('la langue de lecture demandee : fr, en ou es ; tout le reste vaut le francais', () => {
  assert.equal(T.langueDeLecture('en'), 'en')
  assert.equal(T.langueDeLecture('ES'), 'es')
  for (const v of [undefined, '', 'de', 'fr-FR', '<x>']) assert.equal(T.langueDeLecture(v), 'fr')
})

test('migration absente : nos tables et fonctions seulement, par leurs codes', () => {
  assert.equal(T.migrationAbsente({ code: 'PGRST200', message: "Could not find a relationship between 'messages' and 'messages_traductions'" }), true)
  assert.equal(T.migrationAbsente({ code: 'PGRST200', message: "Could not find a relationship between 'messages' and 'conversation_flags'" }), false)
  assert.equal(T.migrationAbsente({ code: 'PGRST202', message: 'Could not find the function public.messages_a_traduire(...)' }), true)
  assert.equal(T.migrationAbsente({ code: '42P01', message: 'relation "public.messages_traductions" does not exist' }), true)
  // ⚠ LE NOM EST EXIGE POUR TOUS LES CODES (review 2, constat 5) : une autre
  // table absente, ou « operator does not exist », ne coupe pas la traduction.
  assert.equal(T.migrationAbsente({ code: 'PGRST202', message: 'x' }), false)
  assert.equal(T.migrationAbsente({ code: '42P01', message: 'relation "public.autre_table" does not exist' }), false)
  assert.equal(T.migrationAbsente({ code: '42883', message: 'operator does not exist: text = uuid' }), false)
  assert.equal(T.migrationAbsente({ code: '23505', message: 'duplicate' }), false)
  assert.equal(T.migrationAbsente({ message: 'relation "public.messages_traductions" does not exist' }), true)
  assert.equal(T.migrationAbsente(null), false)
})

// ─── La migration ───────────────────────────────────────────────────────────

test('la migration se colle a la main : lignes de moins de 60 caracteres, droits au service seul', () => {
  const sql = fs.readFileSync(path.join(__dirname, '..', 'migrations', '2026-12-10-messages-traductions.sql'), 'utf8')
  const longues = sql.split('\n').map((l, i) => [i + 1, l.length]).filter(([, n]) => n >= 60)
  assert.deepEqual(longues, [])
  assert.match(sql, /alter table public\.messages_traductions\s+enable row level security/)
  assert.match(sql, /revoke all on table public\.messages_traductions\s+from public, anon, authenticated/)
  assert.match(sql, /references public\.messages \(id\)\s+on delete cascade/)
  // La signature des droits est celle de la fonction.
  assert.match(sql, /messages_a_traduire\(integer, timestamptz,\s+date, timestamptz, integer, integer\)\s+to service_role/)
})

test('⚠ un lien ou une adresse PROLONGES ne passent pas : comparaison exacte, pas « contient » (review 1, constat 3)', () => {
  const cas = [
    ['Voir https://bit.ly/abc', 'See https://bit.ly/abcd'],
    ['Voir https://x.fr/a?b=2', 'See https://x.fr/a?b=23'],
    ['Écrire à hote@exemple.fr', 'Write to jhote@exemple.fr'],
    ['Écrire à hote@exemple.fr', 'Write to hote@exemple.fr.com']
  ]
  for (const [src, tr] of cas) assert.equal(T.protegesIntacts(src, tr), false, `${src} → ${tr}`)
  // Les memes, recopies a l'identique, passent ; la ponctuation finale ne compte pas.
  assert.equal(T.protegesIntacts('Voir https://bit.ly/abc.', 'See https://bit.ly/abc'), true)
  assert.equal(T.protegesIntacts('Écrire à hote@exemple.fr !', 'Write to hote@exemple.fr'), true)
  // Deux fois le meme lien a la source : deux fois a la traduction.
  assert.equal(T.protegesIntacts('https://a.fr et https://a.fr', 'https://a.fr and that'), false)
})

test('la traduction REGLEE : a jour, avec ou sans quelque chose a montrer ; jamais perimee ni absente', () => {
  const m = { body: 'Merci' }
  assert.equal(T.traductionReglee(m, { empreinte: md5('Merci'), textes: { source: 'fr', en: 'Thanks', es: 'Gracias' } }), true)
  assert.equal(T.traductionReglee(m, { empreinte: md5('Merci'), textes: {} }), true, 'rien a traduire')
  assert.equal(T.traductionReglee(m, [{ empreinte: md5('Merci'), textes: {} }]), true)
  assert.equal(T.traductionReglee(m, { empreinte: md5('Merci bien'), textes: {} }), false, 'perimee')
  assert.equal(T.traductionReglee(m, null), false)
})

test('la ponctuation collee a un lien ou une adresse ne compte pas, guillemets compris (review 2, constat 2)', () => {
  assert.equal(T.protegesIntacts('Le livret : « https://x.fr/livret »', 'El libro: «https://x.fr/livret»'), true)
  assert.equal(T.protegesIntacts('The guide: “https://x.fr/livret”', 'Le guide : « https://x.fr/livret »'), true)
  assert.equal(T.protegesIntacts('Voir https://x.fr/livret…', 'See https://x.fr/livret'), true)
  assert.equal(T.protegesIntacts('Écrivez à hote@exemple.fr’', 'Write to hote@exemple.fr'), true)
})

test('⚠ une traduction qui AJOUTE un lien ou une adresse est refusee ; un chiffre de plus, non (review 2, constat 4)', () => {
  assert.equal(T.protegesIntacts('Voir https://x.fr/a', 'See https://x.fr/a and https://evil.example/login'), false)
  assert.equal(T.protegesIntacts('Écrivez-moi', 'Write to me at pirate@exemple.fr'), false)
  assert.equal(T.protegesIntacts('dos adultos', '2 adults'), true)
})

test('la migration ecarte les messages sans reservation, nulle ou vide (review 2, constat 7)', () => {
  const sql = fs.readFileSync(path.join(__dirname, '..', 'migrations', '2026-12-10-messages-traductions.sql'), 'utf8')
  assert.match(sql, /where m\.created_at >= p_depuis\s+and coalesce\(m\.booking_id, ''\) <> ''/)
})

test('⚠ le script de preuve ne compte comme refus QUE le code 42501 (review 2, constat 1)', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'scripts', 'verifier-migration-messages-traductions.js'), 'utf8')
  assert.match(src, /String\(r\.error\.code\) === '42501'/)
  // « 0 ligne » ne vaut plus refus : une table ouverte et vide rendrait la meme chose.
  assert.ok(!/length === 0\)\) ok\(/.test(src), 'une lecture vide est encore prise pour un refus')
  assert.match(src, /if \(base === 'INCONNUE'\) \{[\s\S]{0,160}process\.exit\(1\)/)
})

// ─── Les voyageurs d'abord (migration 2026-12-12, decision de Thierry du 11 decembre 2026) ───

const MIGRATION_VOYAGEURS = path.join(__dirname, '..', 'migrations', '2026-12-12-messages-a-traduire-voyageurs.sql')
const fonctionFile = (sql) => {
  const debut = sql.indexOf('create or replace function public.messages_a_traduire(')
  const fin = sql.indexOf('\n$$;', debut)
  assert.ok(debut >= 0 && fin > debut, 'definition de messages_a_traduire introuvable')
  return sql.slice(debut, fin)
}
const compact = (s) => s.replace(/\s+/g, ' ').trim()

test('LE TEST QUI COMPTE : la file trie les messages des voyageurs AVANT ceux de l\'hote, puis par date', () => {
  const sql = fs.readFileSync(MIGRATION_VOYAGEURS, 'utf8')
  assert.match(sql, /order by\s+case when e\.direction = 'inbound'\s+then 0 else 1 end,\s+e\.created_at desc, e\.id/)
  // ⚠ Pas un booleen en DESC : Postgres y met les NULL en TETE, donc un
  // message sans direction passerait devant les voyageurs.
  assert.ok(!/order by\s+\(?e\.direction = 'inbound'\)?\s+desc/.test(sql), 'tri booleen : les NULL passeraient en tete')
})

test('la nouvelle file est l\'ancienne a l\'identique, au tri pres (memes portes, memes gardes, meme retour)', () => {
  const avant = fonctionFile(fs.readFileSync(path.join(__dirname, '..', 'migrations', '2026-12-10-messages-traductions.sql'), 'utf8'))
  const apres = fonctionFile(fs.readFileSync(MIGRATION_VOYAGEURS, 'utf8'))
  const ramenee = apres
    .replace(/,\n\s+m\.direction/g, '')
    .replace(/order by\n\s+case when e\.direction = 'inbound'\n\s+then 0 else 1 end,\n\s+e\.created_at desc, e\.id/, 'order by e.created_at desc, e.id')
  assert.equal(compact(ramenee), compact(avant))
  // La direction n'est lue que pour trier : elle ne sort pas (meme type de
  // retour, donc CREATE OR REPLACE suffit, sans DROP).
  assert.equal((apres.match(/m\.direction/g) || []).length, 2)
})

test('la migration voyageurs se colle a la main : lignes de moins de 60 caracteres, droits au service seul', () => {
  const sql = fs.readFileSync(MIGRATION_VOYAGEURS, 'utf8')
  const longues = sql.split('\n').map((l, i) => [i + 1, l.length]).filter(([, n]) => n >= 60)
  assert.deepEqual(longues, [])
  assert.ok(!/drop function/i.test(sql), 'un DROP retirerait les droits et ouvrirait une fenetre sans fonction')
  // ⚠ « Au service SEUL » se prouve sur TOUT ce qui suit la fonction (review,
  // constat 4) : un `grant … to authenticated` ou un `security definer` ajoute
  // apres passait les recherches ponctuelles.
  const apres = sql.slice(sql.indexOf('\n$$;') + 4).replace(/--.*$/gm, '')
  assert.equal(compact(apres), compact(`
    revoke execute on function public.messages_a_traduire(integer, timestamptz, date, timestamptz, integer, integer) from public, anon, authenticated;
    grant execute on function public.messages_a_traduire(integer, timestamptz, date, timestamptz, integer, integer) to service_role;`))
  assert.ok(!/security definer/i.test(sql))
  assert.match(sql, /\nsecurity invoker\n/)
})

test('ordreDeLaFile : voyageurs d\'abord mesure sur la file rendue, avec sa preuve', () => {
  const m = (direction, hh) => ({ direction, created_at: `2026-12-11T${hh}:00:00Z` })
  // L'ancien tri par date rend le MEME ordre : pas de rupture, mais pas de preuve.
  assert.deepEqual(T.ordreDeLaFile([m('inbound', '10'), m('inbound', '09'), m('outbound', '08')]),
    { entrants: 2, autres: 1, absents: 0, rupture: -1, prouve: false })
  // La preuve : un voyageur DEVANT un message de l'hote plus recent que lui.
  assert.deepEqual(T.ordreDeLaFile([m('inbound', '09'), m('outbound', '10'), m('outbound', '08')]),
    { entrants: 1, autres: 2, absents: 0, rupture: -1, prouve: true })
  // Un voyageur APRES l'hote : la position (base 0) du premier en desordre.
  assert.deepEqual(T.ordreDeLaFile([m('outbound', '10'), m('inbound', '09'), m('inbound', '08')]),
    { entrants: 2, autres: 1, absents: 0, rupture: 1, prouve: false })
  // Une direction inconnue compte avec l'hote, comme le tri SQL.
  assert.equal(T.ordreDeLaFile([m('system', '10'), m('inbound', '09')]).rupture, 1)
  // ⚠ Un message introuvable a la relecture est HORS mesure (review, constat 3) :
  // il ne fabrique ni rupture ni preuve.
  assert.deepEqual(T.ordreDeLaFile([m('inbound', '10'), null, m('inbound', '09')]),
    { entrants: 2, autres: 0, absents: 1, rupture: -1, prouve: false })
  assert.deepEqual(T.ordreDeLaFile([]), { entrants: 0, autres: 0, absents: 0, rupture: -1, prouve: false })
  assert.deepEqual(T.ordreDeLaFile(null), { entrants: 0, autres: 0, absents: 0, rupture: -1, prouve: false })
})

test('le script de preuve mesure l\'ordre sur la base, et ne dit « ok » que sur PREUVE (review, constat 2)', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'scripts', 'verifier-migration-messages-traductions.js'), 'utf8')
  assert.match(src, /const \{ ordreDeLaFile \} = require\('\.\.\/lib\/messages\/traduction'\)/)
  assert.match(src, /from\('messages'\)\.select\('id, direction'\)\.in\('id', file\.map\(l => l\.id\)\)/)
  // La date vient de la file elle-meme ; un message introuvable passe en null.
  assert.match(src, /par\.has\(l\.id\) \? \{ direction: par\.get\(l\.id\), created_at: l\.created_at \} : null/)
  // Desordre = ECHEC ; « ok » seulement si prouve ; sinon « -- » et un bilan qui le redit.
  assert.match(src, /if \(o\.rupture >= 0\) ko\(/)
  assert.match(src, /else if \(o\.prouve\) \{ ordreProuve = true; ok\(/)
  assert.match(src, /if \(!ordreProuve\) console\.log\('Ordre « voyageurs d\\'abord » NON prouve/)
  // Toujours en lecture seule dans les tables du produit.
  // (`crypto…update(` est le hachage md5, pas une ecriture.)
  assert.ok(!/\.(insert|upsert|delete)\(|from\('[a-z_]+'\)\s*\.update\(/.test(src), 'le script ecrit dans une table')
})
