// tests/aide-imports.test.js — CHAQUE IMPORT DE L'AIDE EXISTE VRAIMENT.
//
// ⚠ POURQUOI CE TEST. Recette du 20 décembre 2026 sur staging : le bouton
// « Aide » ne faisait rien. shared/aide/fenetre.js importait `apiCall` de
// shared/api-client.js, qui n'exporte que `api` : un navigateur refuse alors le
// module ENTIER (« does not provide an export named »), et la fenêtre ne
// s'ouvre jamais. Le banc DOM de la fenêtre (tests/aide-fenetre-dom.test.js)
// retire les `import` pour évaluer le module dans jsdom : il ne pouvait pas le
// voir, et la suite était verte.
//
// Ce test lit les imports des modules de l'aide et vérifie, pour chacun, que le
// fichier existe et qu'il EXPORTE chaque nom demandé ; puis que les méthodes de
// `api.aide` appelées par la fenêtre existent dans shared/api-client.js — le
// banc DOM, lui, les fournit à la main.

const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

const racine = path.join(__dirname, '..')
const lire = (rel) => fs.readFileSync(path.join(racine, rel), 'utf8')

// Les modules du lot aide qui importent quelque chose.
const MODULES = ['shared/aide/fenetre.js', 'shared/admin-aide-vue.js', 'pages/admin-rur5dlryc0.html']

/** Les imports statiques d'un source : [{ noms: [..] | null (import *), de }] */
function imports (source) {
  const out = []
  const re = /import\s+(?:\{([^}]*)\}|\*\s+as\s+\w+)\s+from\s+['"]([^'"]+)['"]/g
  let m
  while ((m = re.exec(source))) {
    const noms = m[1] === undefined ? null : m[1].split(',').map(s => s.trim().split(/\s+as\s+/)[0]).filter(Boolean)
    out.push({ noms, de: m[2] })
  }
  return out
}

/** Les noms qu'un module exporte. */
function exportes (source) {
  const noms = new Set()
  for (const m of source.matchAll(/export\s+(?:async\s+)?(?:function\*?|const|let|var|class)\s+([A-Za-z_$][\w$]*)/g)) noms.add(m[1])
  for (const m of source.matchAll(/export\s*\{([^}]*)\}/g)) {
    for (const part of m[1].split(',')) {
      const p = part.trim().split(/\s+as\s+/)
      if (p[0]) noms.add((p[1] || p[0]).trim())
    }
  }
  return noms
}

test('les modules de l’aide n’importent que des noms qui existent', () => {
  // Le lecteur lui-même : un import absent et un export manquant sont vus.
  assert.deepEqual(imports("import { a, b as c } from '/x.js'\nimport * as N from '/y.js'"), [{ noms: ['a', 'b'], de: '/x.js' }, { noms: null, de: '/y.js' }])
  const lu = exportes('export const api = {}\nexport async function f () {}\nexport { g, h as i }')
  assert.deepEqual([...lu].sort(), ['api', 'f', 'g', 'i'])

  // Le module que le bouton charge au clic existe.
  const nav = lire('shared/nav.js')
  const dyn = /import\('([^']+)'\)/.exec(nav.slice(nav.indexOf('LE BOUTON « AIDE »')))
  assert.ok(dyn && fs.existsSync(path.join(racine, dyn[1].slice(1))), 'shared/nav.js charge un module qui existe')

  let vus = 0
  for (const mod of MODULES) {
    for (const { noms, de } of imports(lire(mod))) {
      assert.ok(de.startsWith('/'), `${mod} : import relatif ${de}`)
      const cible = de.slice(1)
      assert.ok(fs.existsSync(path.join(racine, cible)), `${mod} importe ${de}, absent du dépôt`)
      if (!noms) continue
      const ex = exportes(lire(cible))
      for (const n of noms) {
        vus++
        assert.ok(ex.has(n), `${mod} importe « ${n} » de ${de}, qui ne l’exporte pas (exporte : ${[...ex].join(', ')})`)
      }
    }
  }
  assert.ok(vus >= 10, `le balayage voit bien les imports (${vus})`)
})

test('la fenêtre n’appelle que des méthodes de api.aide qui existent dans shared/api-client.js', () => {
  const client = lire('shared/api-client.js')
  const bloc = /\n {2}aide: \{([\s\S]*?)\n {2}\}/.exec(client)
  assert.ok(bloc, 'shared/api-client.js porte le groupe api.aide')
  const methodes = new Set([...bloc[1].matchAll(/^\s*(\w+)\s*:/gm)].map(m => m[1]))
  const appelees = new Set([...lire('shared/aide/fenetre.js').matchAll(/\bapi\.aide\.(\w+)\(/g)].map(m => m[1]))
  assert.ok(appelees.size >= 2, [...appelees].join(','))
  for (const m of appelees) assert.ok(methodes.has(m), `api.aide.${m} n’existe pas`)
  assert.ok(!/\bapiCall\b/.test(lire('shared/aide/fenetre.js').replace(/\/\/.*$/gm, '')), 'plus aucun appel à apiCall, que le client n’exporte pas')
})
