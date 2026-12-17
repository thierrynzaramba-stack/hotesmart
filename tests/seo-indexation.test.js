'use strict'
// SEO lot 1 — qui Google peut indexer (decision de Thierry du 17 decembre 2026).
// Seules / et /guide sont indexables, et seulement sur www.hotesmart.com.
// Tout le reste (appli, /book, /offrir, /bon, /utiliser) reste VISITABLE
// (robots.txt ne bloque que /api/) mais porte X-Robots-Tag: noindex, sinon
// Google ne verrait jamais le noindex. Staging et previews : noindex partout,
// la RACINE comprise.
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

const RACINE = path.join(__dirname, '..')
const vercel = JSON.parse(fs.readFileSync(path.join(RACINE, 'vercel.json'), 'utf8'))

// Traduction des formes de `source` utilisees ici. Toute autre forme fait
// rougir : le test ne devine pas.
// ⚠ `/:nom*` NE COUVRE PAS la racine chez Vercel. MESURE sur staging le
// 17 decembre 2026 : « / » rendu SANS X-Robots-Tag alors que seule une regle
// `/:chemin*` + missing host devait le couvrir. La premiere version de ce test
// traduisait `/:nom*` par « zero segment ou plus » et passait au vert sur ce
// defaut (REVIEW.md regle 17). La racine exige une regle `source: "/"` a elle.
function versRegExp (source) {
  if (source === '/') return /^\/$/
  let m = source.match(/^\/:[a-z]+\((.+)\)$/i)
  if (m) return new RegExp('^/(' + m[1] + ')/?$', 'i')
  m = source.match(/^\/:[a-z]+\*$/i)
  if (m) return /^\/.+$/
  throw new Error('forme de source non traduite : ' + source)
}

const reglesNoindex = (vercel.headers || []).filter(r =>
  (r.headers || []).some(h => h.key === 'X-Robots-Tag' && /noindex/i.test(h.value)))

function noindex (chemin, hote) {
  return reglesNoindex.some(r => {
    if (!versRegExp(r.source).test(chemin)) return false
    for (const c of r.has || []) if (c.type === 'host' && c.value !== hote) return false
    for (const c of r.missing || []) if (c.type === 'host' && c.value === hote) return false
    return true
  })
}

const WWW = 'www.hotesmart.com'
const AUTRES = ['hotesmart-staging.vercel.app', 'hotesmart-git-seo-lot1-equipe.vercel.app', 'hotesmart.vercel.app']

test('LE TEST QUI COMPTE : la racine et /guide sont indexables sur www', () => {
  assert.equal(noindex('/', WWW), false)
  assert.equal(noindex('/guide', WWW), false)
})

test('LE TEST QUI COMPTE : une regle `source: "/"` + missing www existe (la racine)', () => {
  const r = reglesNoindex.filter(x => x.source === '/' &&
    (x.missing || []).some(c => c.type === 'host' && c.value === WWW))
  assert.equal(r.length, 1)
})

test('LE TEST QUI COMPTE : la racine est noindex sur staging et les previews', () => {
  for (const h of AUTRES) {
    assert.equal(noindex('/', h), true, h)
    assert.equal(noindex('/guide', h), true, h)
  }
})

test("l'appli et les pages de reservation portent noindex sur www", () => {
  for (const p of ['/login', '/calendrier', '/dashboard', '/messages', '/settings',
    '/book/jeton', '/offrir/jeton', '/bon', '/utiliser/jeton', '/pages/guide', '/index.html']) {
    assert.equal(noindex(p, WWW), true, p)
  }
})

test("la valeur d'hote est le texte brut, sans lien Markdown", () => {
  const hotes = reglesNoindex.flatMap(r => [...(r.has || []), ...(r.missing || [])])
    .filter(c => c.type === 'host').map(c => c.value)
  assert.deepEqual([...new Set(hotes)], [WWW])
})

test('robots.txt ne bloque que /api/ et annonce le sitemap', () => {
  const txt = fs.readFileSync(path.join(RACINE, 'robots.txt'), 'utf8')
  const interdits = txt.split('\n').filter(l => /^disallow:/i.test(l)).map(l => l.split(':')[1].trim())
  assert.deepEqual(interdits, ['/api/'])
  assert.match(txt, /^Sitemap: https:\/\/www\.hotesmart\.com\/sitemap\.xml$/m)
})

test('sitemap.xml ne liste que / et /guide', () => {
  const xml = fs.readFileSync(path.join(RACINE, 'sitemap.xml'), 'utf8')
  const urls = [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map(m => m[1])
  assert.deepEqual(urls, ['https://www.hotesmart.com/', 'https://www.hotesmart.com/guide'])
})
