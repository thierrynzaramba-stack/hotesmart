// tests/pwa-assetlinks.test.js
//
// PWA lot 5 (application du Play Store) : /.well-known/assetlinks.json, le
// fichier Digital Asset Links qui prouve à Chrome que l'application Android
// et le site ont le même propriétaire. Sans lui, l'application s'ouvre avec
// une barre d'adresse, comme un simple onglet. KB : docs/kb/pwa.md §14.
//
// Ce que ce fichier tient :
//   - la réponse : 200, `application/json`, cache public, et le JSON attendu
//     par Chrome (relation handle_all_urls, cible android_app) ;
//   - le paquet est le MÊME que celui de shared/app-android.js (deux copies,
//     un module ES et un module CommonJS : la divergence est un rouge) ;
//   - les empreintes ont la forme SHA-256 attendue, sans doublon, et
//     contiennent celle que la Play Console met dans son propre extrait ;
//   - la route : réécrite vers la fonction, sans fichier statique qui la
//     masquerait, et sans redirection (Chrome refuse un fichier redirigé).

const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const handler = require('../api/pwa')
const { assetLinks, PAQUET_ANDROID, EMPREINTES_ANDROID } = require('../lib/pwa')

const RACINE = path.join(__dirname, '..')
const SHA256 = /^([0-9A-F]{2}:){31}[0-9A-F]{2}$/
// L'empreinte de l'extrait « Fichier JSON Digital Asset Links » de la Play
// Console (page Signature d'application, relevée le 16 décembre 2026).
const EMPREINTE_EXTRAIT_PLAY = 'B0:D2:6E:3F:5B:27:51:F5:99:AA:A3:ED:46:95:39:CD:1C:AD:F4:8E:F7:81:85:33:02:20:7B:F2:79:6F:17:B2'

function fausseReponse () {
  const r = { entetes: {}, code: null, corps: undefined }
  r.setHeader = (k, v) => { r.entetes[String(k).toLowerCase()] = v; return r }
  r.status = (c) => { r.code = c; return r }
  r.send = (b) => { r.corps = b; return r }
  r.json = (b) => { r.corps = JSON.stringify(b); return r }
  r.end = () => r
  return r
}

test('LE TEST QUI COMPTE : /api/pwa?f=assetlinks rend le JSON Digital Asset Links, en application/json', async () => {
  for (const method of ['GET', 'HEAD']) {
    const r = fausseReponse()
    await handler({ method, query: { f: 'assetlinks' } }, r)
    assert.equal(r.code, 200, method)
    assert.equal(r.entetes['content-type'], 'application/json; charset=utf-8', method)
    assert.equal(r.entetes['cache-control'], 'public, max-age=0, must-revalidate, s-maxage=3600', method)
    const corps = JSON.parse(r.corps)
    assert.deepEqual(corps, [{
      relation: ['delegate_permission/common.handle_all_urls'],
      target: {
        namespace: 'android_app',
        package_name: 'com.hotesmart.app',
        sha256_cert_fingerprints: EMPREINTES_ANDROID
      }
    }], method)
  }
})

test('le paquet est le même que celui que shared/app-android.js reconnaît', () => {
  const src = fs.readFileSync(path.join(RACINE, 'shared/app-android.js'), 'utf8')
  const m = src.match(/^export const PAQUET = '([^']+)'$/m)
  assert.ok(m, 'PAQUET introuvable dans shared/app-android.js')
  assert.equal(PAQUET_ANDROID, m[1])
  assert.equal(assetLinks()[0].target.package_name, m[1])
})

test('les empreintes : forme SHA-256, sans doublon, dont celle de l\'extrait de la Play Console', () => {
  assert.ok(EMPREINTES_ANDROID.length >= 1)
  for (const e of EMPREINTES_ANDROID) assert.match(e, SHA256)
  assert.equal(new Set(EMPREINTES_ANDROID).size, EMPREINTES_ANDROID.length)
  assert.ok(EMPREINTES_ANDROID.includes(EMPREINTE_EXTRAIT_PLAY))
  // Une copie : modifier le résultat ne modifie pas la liste du module.
  assetLinks()[0].target.sha256_cert_fingerprints.push('X')
  assert.ok(!EMPREINTES_ANDROID.includes('X'))
})

test('la route : réécrite vers la fonction, sans fichier statique qui la masque, sans redirection', () => {
  const v = JSON.parse(fs.readFileSync(path.join(RACINE, 'vercel.json'), 'utf8'))
  const r = v.rewrites.find(x => x.source === '/.well-known/assetlinks.json')
  assert.ok(r, 'rewrite /.well-known/assetlinks.json absent')
  assert.equal(r.destination, '/api/pwa?f=assetlinks')
  assert.ok(!fs.existsSync(path.join(RACINE, '.well-known', 'assetlinks.json')),
    'un fichier statique est servi AVANT la réécriture')
  // Les seules redirections qui peuvent toucher ce chemin sont celles qui ne
  // valent que pour un AUTRE hôte (hotesmart.vercel.app → www) : Chrome lit
  // le fichier sur l'hôte de l'application, www.hotesmart.com. La valeur
  // `has` d'un hôte est une expression régulière (le point y est un joker) :
  // on la TESTE contre www.hotesmart.com au lieu de la comparer au texte.
  const pourUnAutreHote = (regle) => (regle.has || []).some(h => {
    if (h.type !== 'host') return false
    try { return !new RegExp('^(?:' + h.value + ')$', 'i').test('www.hotesmart.com') } catch (e) { return false }
  })
  for (const red of v.redirects || []) {
    if (pourUnAutreHote(red)) continue
    assert.ok(!peutAttraper(red.source), 'redirection qui peut attraper /.well-known/assetlinks.json : ' + red.source)
  }
  // Une réécriture placée AVANT celle-ci et capable d'attraper le chemin la
  // masquerait : Vercel applique la première qui correspond.
  const rang = v.rewrites.indexOf(r)
  for (const avant of v.rewrites.slice(0, rang)) {
    if (pourUnAutreHote(avant)) continue
    assert.ok(!peutAttraper(avant.source), 'réécriture placée avant, qui peut attraper le chemin : ' + avant.source)
  }
})

// Une source peut-elle attraper /.well-known/assetlinks.json ? Comparaison
// SEGMENT PAR SEGMENT (review 2, constat 1) : un segment littéral doit être
// identique, un `:nom` nu accepte n'importe quel segment, et toute autre
// forme (`*`, `+`, `?`, groupe, joker) compte comme « peut attraper ».
const CIBLE = ['.well-known', 'assetlinks.json']
function peutAttraper (source) {
  const segs = String(source).replace(/^\//, '').split('/')
  for (let i = 0; i < segs.length; i++) {
    const s = segs[i]
    if (/^:\w+$/.test(s)) { if (i >= CIBLE.length) return false; continue }
    if (/[*+?()[\]{}\\|^$]/.test(s) || /^:/.test(s)) return true
    if (i >= CIBLE.length || s !== CIBLE[i]) return false
  }
  return segs.length === CIBLE.length
}

test('peutAttraper reconnaît les attrape-tout que les reviews ont essayés', () => {
  for (const s of ['/:chemin*', '/:chemin+', '/(.*)', '/:chemin((?!api).*)', '/.well-known/:f',
    '/:a/:b', '/:a/(.*)', '/:a/:b*', '/.well-known/assetlinks.json']) assert.ok(peutAttraper(s), s)
  for (const s of ['/manifest.webmanifest', '/biens/:id', '/book/:token', '/:id/calendrier', '/:a',
    '/biens/:id/calendrier', '/.well-known/apple-app-site-association']) assert.ok(!peutAttraper(s), s)
})

test('la clé d\'importation reste HORS de la liste (review 1, constat 2 ; KB pwa.md §14)', () => {
  const CLE_IMPORTATION = '29:5A:03:9D:B5:DD:00:82:DA:1B:2C:3F:27:44:A5:49:06:83:D9:2A:11:B0:55:FB:ED:DF:15:C9:7B:8E:1C:20'
  assert.ok(!EMPREINTES_ANDROID.includes(CLE_IMPORTATION),
    'empreinte de la clé d\'importation déclarée : elle ferait reconnaître tout APK signé par elle si elle fuyait (docs/kb/pwa.md §14)')
})
