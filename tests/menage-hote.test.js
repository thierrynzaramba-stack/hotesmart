// tests/menage-hote.test.js
// Le menage pose par l'hote, sans reservation — ce qui vit HORS des endpoints :
// le module qui le reconnait, le writer de « fait », le texte envoye a la
// prestataire, et le chemin « apres un changement de regles ».
// Spec : docs/specs/spec-menage-sans-reservation.md.

process.env.SUPABASE_URL = process.env.SUPABASE_URL || 'http://localhost:54321'
process.env.SUPABASE_SERVICE_KEY = process.env.SUPABASE_SERVICE_KEY || 'test-key'

const test = require('node:test')
const assert = require('node:assert')
const path = require('node:path')
const fs = require('node:fs')
const Module = require('node:module')

const H = require('../lib/cleaning/menage-hote')

// ─── LE MODULE ─────────────────────────────────────────────────────────────

test('un identifiant neuf porte le préfixe, et deux identifiants diffèrent', () => {
  const a = H.nouvelIdentifiant(), b = H.nouvelIdentifiant()
  assert.ok(a.startsWith('hote-') && b.startsWith('hote-'))
  assert.notStrictEqual(a, b)
  assert.ok(H.estMenageDeLHote(a))
})

test('reconnaît un ménage par sa ligne, par l’écran de l’hôte (`bookingId`) ou par l’identifiant nu', () => {
  assert.ok(H.estMenageDeLHote({ booking_id: 'hote-1' }))
  assert.ok(H.estMenageDeLHote({ bookingId: 'hote-1' }))
  assert.ok(H.estMenageDeLHote('hote-1'))
  // ⚠ JAMAIS PAR `id` (review 1, constat 9) : sur une ligne `menages`, c'est
  // l'UUID de la ligne. Une lecture qui oublierait `booking_id` dans son
  // `select` doit se voir, pas éteindre la garde en silence.
  assert.strictEqual(H.estMenageDeLHote({ id: 'hote-1' }), false)
  for (const v of [{ booking_id: '123456' }, { booking_id: 'a1b2c3d4-0000-4000-8000-000000000000' },
                   '123', null, undefined, {}, { booking_id: null }, 'HOTE-1', ' hote-1']) {
    assert.strictEqual(H.estMenageDeLHote(v), false, JSON.stringify(v))
  }
})

test('les types : exactement les trois décidés, dans l’ordre de l’écran', () => {
  assert.deepStrictEqual(H.TYPES, ['controle', 'supplementaire', 'controle_qualite'])
  for (const t of H.TYPES) {
    assert.ok(H.typeValide(t))
    const l = H.libelleDuType(t)
    assert.ok(l && l.sms && l.texte)
    // ⚠ GSM-7 : un caractère hors alphabet fait passer TOUT le SMS en UCS-2.
    assert.match(l.sms, /^[a-z ]+$/, `libellé SMS sans accent : ${l.sms}`)
  }
  assert.strictEqual(H.typeValide('grand_menage'), false)
  assert.strictEqual(H.libelleDuType('x'), null)
})

test('la migration tient la même vérité que le module : préfixe et types', () => {
  const sql = fs.readFileSync(path.join(__dirname, '..', 'migrations/2026-12-03-menages-sans-reservation.sql'), 'utf8')
  assert.ok(sql.includes(`like '${H.PREFIXE}%'`), 'le préfixe de la contrainte est celui du module')
  for (const t of H.TYPES) assert.ok(sql.includes(`'${t}'`), `type ${t} dans la contrainte`)
  // Collage manuel dans l'éditeur Supabase : lignes courtes.
  for (const l of sql.split('\n')) assert.ok(l.length < 60, `ligne trop longue : ${l}`)
})

// ─── « FAIT » : UN MÉNAGE DE L'HÔTE N'ÉCRIT JAMAIS `property_status` ────────
// Sans cette garde, un « supplémentaire » fait le jour d'un départ, avant le
// ménage de départ, écrivait `last_menage_at` après ce départ — et le CODE
// D'ARRIVÉE partait sans que le logement soit fait (spec §2 et §3.9).

function chargerFait () {
  const prets = []
  const abs = require.resolve(path.join(__dirname, '..', 'lib/cron-property-status.js'))
  const m = new Module(abs)
  m.exports = { markReady: async (u, p) => { prets.push([u, p]) } }
  m.loaded = true
  require.cache[abs] = m
  delete require.cache[require.resolve('../lib/cleaning/menage-fait')]
  return { mod: require('../lib/cleaning/menage-fait'), prets }
}

function sbDouble () {
  const etat = { upserts: [], deletes: [], statuts: [], lecturesDernier: [] }
  const sb = {
    from (table) {
      const a = { table, f: {}, not: null }
      const chain = {
        upsert (row) { etat.upserts.push(row); return { select: async () => ({ data: [{ id: 'd1' }], error: null }) } },
        delete () { etat.deletes.push(a); return chain },
        select () { return chain },
        eq (c, v) { a.f[c] = v; return chain },
        not (c, op, v) { a.not = [c, op, v]; return chain },
        order () { return chain }, limit () { return chain },
        maybeSingle: async () => { etat.lecturesDernier.push(a); return { data: { done_at: '2026-12-01T10:00:00Z' }, error: null } },
        update (row) { etat.statuts.push(row); return { eq: () => ({ eq: async () => ({ error: null }) }) } },
        then (ok, ko) { return Promise.resolve({ error: null }).then(ok, ko) }
      }
      return chain
    }
  }
  return { sb, etat }
}

test('« fait » sur un ménage de l’hôte : la ligne s’écrit, le logement n’est PAS déclaré prêt', async () => {
  const { mod, prets } = chargerFait()
  const { sb, etat } = sbDouble()
  const r = await mod.marquerFait(sb, { userId: 'u', propertyId: '209413', bookingId: 'hote-1',
    departureDate: '2026-12-05', parToken: 'tk', majStatut: true })
  assert.strictEqual(r.ok, true)
  assert.strictEqual(etat.upserts.length, 1, 'le « fait » est bien enregistré')
  assert.strictEqual(prets.length, 0, 'jamais `markReady` pour un ménage de l’hôte')
  assert.strictEqual(r.statutMaj, false)
})

test('TÉMOIN : « fait » sur un ménage de réservation déclare toujours le logement prêt', async () => {
  const { mod, prets } = chargerFait()
  const { sb } = sbDouble()
  await mod.marquerFait(sb, { userId: 'u', propertyId: '209413', bookingId: '123',
    departureDate: '2026-12-05', parToken: 'tk', majStatut: true })
  assert.deepStrictEqual(prets, [['u', '209413']])
})

test('défaire un ménage de l’hôte ne recale rien', async () => {
  const { mod } = chargerFait()
  const { sb, etat } = sbDouble()
  await mod.defaireFait(sb, { userId: 'u', propertyId: '209413', bookingId: 'hote-1', departureDate: '2026-12-05' })
  assert.strictEqual(etat.deletes.length, 1)
  assert.strictEqual(etat.lecturesDernier.length, 0)
  assert.strictEqual(etat.statuts.length, 0)
})

test('défaire un ménage de réservation recale `last_menage_at` SUR LES SEULS ménages de réservation', async () => {
  const { mod } = chargerFait()
  const { sb, etat } = sbDouble()
  await mod.defaireFait(sb, { userId: 'u', propertyId: '209413', bookingId: '123', departureDate: '2026-12-05' })
  assert.strictEqual(etat.lecturesDernier.length, 1)
  assert.deepStrictEqual(etat.lecturesDernier[0].not, ['booking_id', 'like', 'hote-%'],
    'un ménage de l’hôte fait après le dernier départ ne doit pas y revenir par ici')
  assert.strictEqual(etat.statuts.length, 1)
})

// ─── LE TEXTE ENVOYÉ À LA PRESTATAIRE ──────────────────────────────────────

test('le libellé du type est dans le SMS (sans accent) et dans la notification (accentuée)', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'lib/cleaning/notifier-prestataire.js'), 'utf8')
  const debut = src.indexOf('async function notifierAssignation')
  const corps = src.slice(debut, src.indexOf('\nasync function', debut + 10))
  assert.ok(corps.includes('nature.sms') && corps.includes('nature.texte'))
  assert.ok(corps.includes('deplaceDu'), 'un ménage déplacé dit ses deux jours')
  // Le texte par défaut (sans `nature`) ne change pas : les autres appelants
  // envoient exactement ce qu'ils envoyaient.
  assert.ok(corps.includes('`Nouveau menage${natSms} vous est attribue : ${quand}${ou}.`'))
})

// ─── « APRÈS UN CHANGEMENT DE RÈGLES » ─────────────────────────────────────

test('`menagesAReprendre` n’emporte jamais un ménage de l’hôte — exécuté, avec son témoin', async () => {
  // Review 1, constat 9 : la garde n'était vérifiée que par une recherche dans
  // le source. Le double rend les SEULES colonnes demandées, comme PostgREST :
  // retirer `booking_id` du `select` éteindrait la garde, et ferait rougir ici.
  const maintenant = new Date(Date.UTC(2026, 11, 7, 9))   // lundi 7 décembre 2026
  const lundi = '2026-12-14'                                // un lundi
  const lignes = [
    { id: 'mh', property_id: '209413', booking_id: 'hote-1', departure_date: lundi, status: 'unassigned',
      provider_id: null, offered_to: null, proposee_a: ['p-ana'], assigned_by: 'auto', type: 'controle' },
    { id: 'mr', property_id: '209413', booking_id: 'b1', departure_date: lundi, status: 'unassigned',
      provider_id: null, offered_to: null, proposee_a: ['p-ana'], assigned_by: 'auto' }
  ]
  const client = {
    from () {
      let cols = null
      const q = {
        select (c) { cols = c; return q }, eq () { return q }, contains () { return q },
        gte () { return q }, lte () { return q }, order () { return q },
        limit () {
          const garder = String(cols).split(',').map(c => c.trim())
          return Promise.resolve({ data: lignes.map(o => Object.fromEntries(Object.entries(o).filter(([k]) => garder.includes(k)))), error: null })
        }
      }
      return q
    }
  }
  const abs = require.resolve(path.join(__dirname, '..', 'node_modules/@supabase/supabase-js'))
  const m = new Module(abs); m.exports = { createClient: () => client }; m.loaded = true
  require.cache[abs] = m
  delete require.cache[require.resolve('../lib/cleaning/apres-changement-regles')]
  const { menagesAReprendre } = require('../lib/cleaning/apres-changement-regles')
  const r = await menagesAReprendre({ userId: 'u', providerId: 'p-ana', perdus: [1], maintenant })
  assert.strictEqual(r.erreur, false)
  assert.deepStrictEqual(r.menages.map(x => x.id), ['mr'], 'le témoin est repris, le ménage de l’hôte non')
})
