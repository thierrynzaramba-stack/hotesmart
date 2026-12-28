// tests/provenance-ventes.test.js
// Spec : docs/specs/spec-provenance-ventes.md — KB : docs/kb/provenance-ventes.md
//
// CE QUE CES TESTS DEFENDENT : d'ou vient une vente directe (reservation du
// moteur, carte cadeau). Le serveur ne garde QUE ce que sa liste blanche admet,
// jamais le code d'une carte, jamais une donnee personnelle ; le libelle dit la
// source en clair ; le bilan est reserve au titulaire et ne part que sur un geste.

const test = require('node:test')
const assert = require('node:assert')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')
const Module = require('node:module')

const P = require('../lib/provenance')
const RACINE = path.join(__dirname, '..')
const lire = (f) => fs.readFileSync(path.join(RACINE, f), 'utf8')

// ─── La liste blanche ────────────────────────────────────────────────────────
test('LE TEST QUI COMPTE : seules les huit cles connues passent, propres', () => {
  const p = P.nettoyer({
    utm_source: 'Google', utm_medium: 'CPC', utm_campaign: 'noel-2026', utm_content: 'texte_1', utm_term: 'nuit amoureux',
    ref: 'https://www.ofurofutari.fr/page', ref_page: '/nuit-en-amoureux-toulouse', referrer: 'www.chatgpt.com',
    bon: 'ABCD-1234', code: 'ABCD-1234', email: 'a@b.fr', nom: 'Dupont'
  })
  assert.deepStrictEqual(p, {
    utm_source: 'google', utm_medium: 'cpc', utm_campaign: 'noel-2026', utm_content: 'texte_1', utm_term: 'nuit amoureux',
    ref: 'ofurofutari.fr', ref_page: '/nuit-en-amoureux-toulouse', referrer: 'chatgpt.com'
  })
})

test('une valeur hors regle est IGNOREE sans erreur, les autres restent', () => {
  const p = P.nettoyer({
    utm_source: '<script>', utm_campaign: 'x'.repeat(101), utm_medium: 'email', utm_content: 'a&b=c',
    ref_page: '/bon?code=ABCD', referrer: 'pas un domaine'
  })
  assert.deepStrictEqual(p, { utm_medium: 'email' })
  assert.equal(P.nettoyer({}), null)
  assert.equal(P.nettoyer(null), null)
  assert.equal(P.nettoyer('utm_source=google'), null)
  assert.equal(P.nettoyer([{ utm_source: 'google' }]), null)
  assert.equal(P.nettoyer({ utm_source: { a: 1 } }), null)
})

test('LE TEST QUI COMPTE : le code d une carte ne peut entrer par aucun champ', () => {
  // Le lien « Reserver » d'une carte porte son code ; aucune cle lue ne le
  // porte, et les champs libres refusent ?, #, = et &.
  for (const v of ['/book/tok?bon=ABCD-EFGH', '/book/tok#ABCD', 'bon=ABCD']) {
    const p = P.nettoyer({ ref_page: v, ref: v, referrer: v })
    assert.equal(p, null, v)
  }
})

test('HoteSmart et Stripe ne sont jamais une provenance (serveur)', () => {
  for (const d of ['hotesmart.com', 'www.hotesmart.fr', 'hotesmart-staging.vercel.app', 'hotesmart.vercel.app', 'checkout.stripe.com']) {
    assert.equal(P.nettoyer({ referrer: d }), null, d)
    assert.equal(P.nettoyer({ ref: d }), null, d)
  }
})

// ─── Le libelle ──────────────────────────────────────────────────────────────
test('LE TEST QUI COMPTE : le libelle suit la convention UTM des campagnes (28 dec. 2026)', () => {
  const L = (o) => P.libelle(P.nettoyer(o))
  assert.equal(L({ utm_source: 'google', utm_medium: 'cpc', utm_campaign: 'c3' }), 'Google Ads (c3)')
  assert.equal(L({ utm_source: 'meta', utm_medium: 'paid_social', utm_campaign: 'c3' }), 'Meta Ads (c3)')
  assert.equal(L({ utm_source: 'instagram', utm_medium: 'social', utm_campaign: 'c3' }), 'Instagram')
  assert.equal(L({ utm_source: 'facebook', utm_medium: 'social', utm_campaign: 'c3' }), 'Facebook')
  assert.equal(L({ utm_source: 'email', utm_medium: 'email', utm_campaign: 'c3' }), 'E-mail')
  assert.equal(L({ utm_source: 'qr', utm_medium: 'print', utm_campaign: 'c6' }), 'QR code (logement)')
  // toute autre valeur : telle quelle
  assert.equal(L({ utm_source: 'partenaire-spa', utm_campaign: 'x' }), 'partenaire-spa')
  assert.equal(L({ utm_source: 'google', utm_medium: 'cpc' }), 'Google Ads')
  assert.equal(L({ utm_source: 'google' }), 'Google')
  assert.equal(L({ utm_source: 'ofurofutari.fr' }), 'Site ofurofutari.fr')
  assert.equal(L({ ref: 'ofurofutari.fr' }), 'Site ofurofutari.fr')
  assert.equal(L({ referrer: 'google.fr' }), 'Google (naturel)')
  assert.equal(L({ referrer: 'chatgpt.com' }), 'ChatGPT')
  assert.equal(L({ referrer: 'blog-voyage.fr' }), 'Site blog-voyage.fr')
  assert.equal(P.libelle(null), 'Direct / inconnu')
  assert.equal(L({ utm_source: 'instagram', ref: 'ofurofutari.fr' }), 'Instagram')
})

test('metadata Stripe : aller-retour, re-nettoyee a l arrivee', () => {
  const m = P.versMetadata({ utm_source: 'google', utm_campaign: 'c1', bon: 'X' })
  assert.deepStrictEqual(m, { prov_utm_source: 'google', prov_utm_campaign: 'c1' })
  for (const v of Object.values(m)) assert.ok(v.length <= 100)
  assert.deepStrictEqual(P.depuisMetadata(m), { utm_source: 'google', utm_campaign: 'c1' })
  assert.equal(P.depuisMetadata({ prov_utm_source: '<x>' }), null)
  assert.equal(P.depuisMetadata(null), null)
})

// ─── Le bilan ────────────────────────────────────────────────────────────────
test('regroupement : par canal puis campagne, reservations et cartes separees', () => {
  const l = P.regrouper([
    { type: 'resa', utm_source: 'google', utm_medium: 'cpc', utm_campaign: 'noel', ventes: 2, montant_cents: 30000, devise: 'EUR' },
    { type: 'carte', utm_source: 'google', utm_medium: 'cpc', utm_campaign: 'noel', ventes: 1, montant_cents: 10000, devise: 'EUR' },
    { type: 'carte', source_ancienne: 'ofurofutari.fr', ventes: 1, montant_cents: 5000, devise: 'EUR' },
    { type: 'resa', ventes: 1, montant_cents: 8000, devise: 'EUR' }
  ])
  assert.deepStrictEqual(l[0], { canal: 'Google Ads', campagne: 'noel', devise: 'EUR', reservations: 2, reservations_cents: 30000, cartes: 1, cartes_cents: 10000 })
  assert.deepStrictEqual(l.map(x => x.canal), ['Google Ads', 'Direct / inconnu', 'Site ofurofutari.fr'])
})

test('periode : bornee a 400 jours, dates valides, debut <= fin', () => {
  assert.deepStrictEqual(P.periodeValide('2026-01-01', '2026-12-31'), { debut: '2026-01-01', fin: '2026-12-31' })
  assert.equal(P.periodeValide('2026-12-31', '2026-01-01'), null)
  assert.equal(P.periodeValide('2024-01-01', '2026-01-01'), null)
  assert.equal(P.periodeValide('2026-13-01', '2026-12-31'), null)
  assert.equal(P.periodeValide('', ''), null)
})

// ─── La page : une copie identique dans les deux pages de vente ──────────────
test('LE TEST QUI COMPTE : le bloc de /book et /offrir est la copie exacte de shared/provenance-page.js', () => {
  const ref = lire('shared/provenance-page.js')
  for (const f of ['pages/book.html', 'pages/offrir.html']) {
    const h = lire(f)
    const a = h.indexOf('/* provenance-page:debut */\n')
    const b = h.indexOf('/* provenance-page:fin */')
    assert.ok(a > 0 && b > a, `${f} porte le bloc`)
    assert.equal(h.slice(a + '/* provenance-page:debut */\n'.length, b), ref, `${f} : copie divergente`)
  }
})

function lecteur () {
  const ctx = { URL, URLSearchParams, globalThis: {} }
  ctx.window = ctx
  vm.runInNewContext(lire('shared/provenance-page.js'), ctx)
  return ctx.HSProvenance
}

test('la page ne lit que les cles connues, et du referent seulement le nom d hote', () => {
  const H = lecteur()
  const p = H.lire({ search: '?utm_source=instagram&bon=ABCD-1234&code=X&ref_page=/x', hostname: 'www.hotesmart.com' },
    'https://www.ofurofutari.fr/nuit?code=SECRET#y')
  assert.deepStrictEqual(JSON.parse(JSON.stringify(p)), { utm_source: 'instagram', ref_page: '/x', referrer: 'ofurofutari.fr' })
})

test('au retour de Stripe, le referent n est pas lu ; la page elle-meme non plus', () => {
  const H = lecteur()
  assert.deepStrictEqual(JSON.parse(JSON.stringify(H.lire({ search: '?paiement=annule', hostname: 'h.test' }, 'https://checkout.stripe.com/x'))), {})
  assert.deepStrictEqual(JSON.parse(JSON.stringify(H.lire({ search: '', hostname: 'h.test' }, 'https://h.test/offrir/x'))), {})
})

test('la page de reservation envoie la provenance avec le paiement, et book-pay la re-valide', () => {
  assert.match(lire('pages/book.html'), /provenance: provenanceDeLaVente\(\)/)
  const bp = lire('api/book-pay.js')
  assert.match(bp, /const provenance = nettoyerProvenance\(body\.provenance\)/)
  assert.ok(!/champs\.provenance = body\.provenance/.test(bp), 'jamais la valeur brute')
})

// ─── L'e-mail « Nouvelle reservation » ───────────────────────────────────────
test('l e-mail a l hote porte la ligne Provenance quand elle est connue, et rien sinon', () => {
  process.env.SUPABASE_URL = process.env.SUPABASE_URL || 'http://localhost'
  process.env.SUPABASE_SERVICE_KEY = process.env.SUPABASE_SERVICE_KEY || 'test'
  const { corps } = require('../lib/notif-hote-resa')
  assert.match(corps({ bien: 'Le Nid', provenance: 'Google Ads (c1)' }), /Provenance<\/td>[\s\S]*?Google Ads \(c1\)/)
  assert.ok(!/Provenance/.test(corps({ bien: 'Le Nid', provenance: null })))
})

// ─── La lecture pour une reservation ─────────────────────────────────────────
function faux (lignes, erreur) {
  const q = { filtres: {} }
  const c = {
    select (s) { q.select = s; return c },
    eq (k, v) { q.filtres[k] = v; return c },
    in (k, v) { q.filtres[k + '@'] = v; return c },
    async limit () { return erreur ? { data: null, error: { message: erreur } } : { data: lignes, error: null } }
  }
  return { q, db: { from (t) { q.table = t; return c } } }
}

test('lecture : bornee au compte et aux biens ; absente = pas une vente du moteur ; panne = pas « inconnu »', async () => {
  let f = faux([{ provenance: { utm_source: 'instagram' } }])
  let r = await P.lirePourReservation(f.db, { compte: 'A', bookingId: 'b1', biens: ['p1'] })
  assert.deepStrictEqual([r.ok, r.trouvee, r.libelle], [true, true, 'Instagram'])
  assert.deepStrictEqual([f.q.table, f.q.filtres.user_id, f.q.filtres.provider_booking_id, f.q.filtres['property_id@']], ['booking_attempts', 'A', 'b1', ['p1']])
  f = faux([]); r = await P.lirePourReservation(f.db, { compte: 'A', bookingId: 'b1' })
  assert.deepStrictEqual([r.ok, r.trouvee], [true, false])
  f = faux([{ provenance: null }]); r = await P.lirePourReservation(f.db, { compte: 'A', bookingId: 'b1' })
  assert.equal(r.libelle, 'Direct / inconnu')
  f = faux(null, 'panne'); r = await P.lirePourReservation(f.db, { compte: 'A', bookingId: 'b1' })
  assert.equal(r.ok, false)
})

// ─── Le bilan : l'endpoint ───────────────────────────────────────────────────
const etat = { garde: 'uuid-hote', appelant: null, rpc: [] }
function endpoint () {
  process.env.SUPABASE_URL = 'http://localhost'
  process.env.SUPABASE_SERVICE_KEY = 'test'
  const origine = Module._load
  Module._load = function (d) {
    if (d === '@supabase/supabase-js') return { createClient: () => ({
      from: () => { throw new Error('aucune lecture de table attendue') },
      rpc: async (nom, args) => { etat.rpc.push({ nom, args }); return { data: [{ type: 'resa', utm_source: 'instagram', ventes: 1, montant_cents: 9000, devise: 'EUR' }], error: null } }
    }) }
    if (d === '../lib/require-permission') return {
      posterEnTetesPrives: (rs) => { if (rs && rs.setHeader) rs.setHeader('cache-control', 'private, no-store') },
      requirePermission: async (req, res, opts) => {
        etat.opts = opts
        return { ok: true, userId: etat.appelant || etat.garde, accountUserId: etat.garde, bien: null }
      }
    }
    return origine.apply(this, arguments)
  }
  delete require.cache[require.resolve('../api/booking-links')]
  const h = require('../api/booking-links')
  Module._load = origine
  return (query) => {
    const rep = { code: 0, corps: null, entetes: {} }
    const res = { status (c) { rep.code = c; return res }, json (o) { rep.corps = o; return res }, end () { return res }, setHeader (k, v) { rep.entetes[k.toLowerCase()] = v } }
    return h({ method: 'GET', query, body: {} }, res).then(() => rep)
  }
}

test('LE TEST QUI COMPTE : le bilan est reserve au titulaire, sur SON compte', async () => {
  const appeler = endpoint()
  etat.appelant = 'uuid-membre'; etat.rpc = []
  let r = await appeler({ vue: 'sources', debut: '2026-12-01', fin: '2026-12-27' })
  assert.equal(r.code, 403)
  assert.equal(etat.rpc.length, 0, 'aucune lecture pour un membre delegue')
  etat.appelant = null
  r = await appeler({ vue: 'sources', debut: '2026-12-01', fin: '2026-12-27' })
  assert.equal(r.code, 200)
  assert.deepStrictEqual(etat.rpc[0], { nom: 'ventes_par_source', args: { p_user: 'uuid-hote', p_debut: '2026-12-01', p_fin: '2026-12-27' } })
  assert.equal(r.corps.lignes[0].canal, 'Instagram')
  assert.equal(r.entetes['cache-control'], 'private, no-store')
  assert.equal(etat.opts.domaine, 'reservations')
})

test('le bilan refuse une periode invalide sans rien lire', async () => {
  const appeler = endpoint()
  etat.appelant = null; etat.rpc = []
  const r = await appeler({ vue: 'sources', debut: '2020-01-01', fin: '2026-12-27' })
  assert.equal(r.code, 400)
  assert.equal(etat.rpc.length, 0)
})

// ─── Le bilan : la vue ───────────────────────────────────────────────────────
test('la vue : periodes et tableau, montants au centime, rien d inject', async () => {
  const V = await import('../shared/reservation-directe-vue.js')
  const d = new Date(2026, 11, 27)
  assert.deepStrictEqual(V.periodeDe('30', d), { debut: '2026-11-28', fin: '2026-12-27' })
  assert.deepStrictEqual(V.periodeDe('annee', d), { debut: '2026-01-01', fin: '2026-12-27' })
  assert.deepStrictEqual(V.periodeDe('n importe', d), { debut: '2026-09-29', fin: '2026-12-27' })
  const esc = (s) => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]))
  const t = (k) => k
  const html = V.tableauSources([{ canal: '<b>x</b>', campagne: 'c1', devise: 'EUR', reservations: 1, reservations_cents: 12345, cartes: 0, cartes_cents: 0 }], { t, esc })
  assert.ok(!html.includes('<b>x</b>'))
  assert.match(html, /123[,.]45/)
  assert.match(V.tableauSources([], { t, esc }), /directe\.sources_vide/)
})

test('la page de l app ne lit pas le bilan au chargement (sur un geste seulement)', () => {
  const h = lire('apps/reservation-directe/index.html')
  assert.match(h, /data-sources-afficher/)
  assert.match(h, /sources: \(debut, fin\) =>/)
  const v = lire('shared/reservation-directe-vue.js')
  assert.ok(!/return \{ charger, pret: (charger\(\)|.*sources)/.test(v.replace('return { charger, pret: charger() }', '')))
})

// ─── La migration ────────────────────────────────────────────────────────────
test('la migration ferme l agregat au navigateur et borne la taille des colonnes', () => {
  const m = lire('migrations/2026-12-27-provenance-ventes.sql')
  assert.match(m, /revoke all on function public\.ventes_par_source\(uuid, date, date\)\s+from public, anon, authenticated/)
  assert.match(m, /grant execute on function public\.ventes_par_source\(uuid, date, date\)\s+to service_role/)
  assert.match(m, /length\(provenance::text\) <= 1200/)
  assert.match(m, /a\.status = 'booked' and a\.cancelled_at is null/)
  assert.match(m, /g\.livemode is true/)
})

test('migration : le group by de ventes_par_source ne regroupe jamais sur un agregat (vecu staging, 28 dec. 2026)', () => {
  const sql = require('fs').readFileSync(require('path').join(__dirname, '..', 'migrations', '2026-12-27-provenance-ventes.sql'), 'utf8')
  const branches = sql.slice(sql.indexOf('as $$'), sql.lastIndexOf('$$')).split('union all')
  assert.equal(branches.length, 2)
  for (const b of branches) {
    const cols = b.slice(b.indexOf('select') + 6, b.indexOf('from public.')).split(/,\s*\n/).join(',').split(/,(?![^(]*\))/)
    const groupe = b.match(/group by ([\d, ]+)/)[1].split(',').map(Number)
    assert.equal(cols.length, 10)
    assert.ok(groupe.includes(10), 'la devise est regroupee')
    cols.forEach((c, i) => {
      const agregat = /\b(count|sum)\(/.test(c)
      if (agregat) assert.ok(!groupe.includes(i + 1), `group by sur l'agregat ${i + 1} : ${c.trim()}`)
    })
  }
})
