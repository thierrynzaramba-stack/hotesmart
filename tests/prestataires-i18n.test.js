// tests/prestataires-i18n.test.js — la page Prestataires dans la langue de
// l'hôte (pages V5, lot 2b, dette 202 ; spec-pages-v5-prestataires.md §9).
//
// Ce que ce fichier tient :
//   1. AUCUN TEXTE EN DUR. Rendue par un moteur qui affiche chaque clé
//      `[clé]`, la page ne montre — dans soixante-dix-huit états, `alert`,
//      `confirm` et bandeau compris — que des clés, des données, et ce que
//      `Intl` écrit lui-même (mois, lettres des jours, nombres).
//   2. EN ANGLAIS, PAS UN MOT FRANÇAIS : aucun caractère accentué hors des
//      données, aucune clé brute (une clé absente s'affiche telle quelle).
//   3. EN ESPAGNOL, AUCUNE PHRASE FRANÇAISE du dictionnaire.
//   4. Chaque clé que la page emploie existe dans les trois langues.
//   5. Le français garde ses accords : pluriels ICU, « n'aura » / « n'auront ».
//
// La parité du français avec la page d'AVANT, au caractère, a été mesurée une
// fois au lot 2b (spec §9.4) : elle ne peut pas vivre ici, la page d'avant
// n'est plus dans l'arbre.
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { scenarios, monter } = require('./outils/prestataires-scenarios')

const RACINE = path.join(__dirname, '..')
const SRC = fs.readFileSync(path.join(RACINE, 'apps/menages/prestataires.html'), 'utf8')
const DICO = Object.fromEntries(['fr', 'en', 'es'].map(l =>
  [l, JSON.parse(fs.readFileSync(path.join(RACINE, `shared/i18n/${l}.json`), 'utf8'))]))

// Les données des scénarios, et la marque de l'en-tête : du texte qui n'est
// pas un texte d'écran de la page.
const DONNEES = ['HôteSmart', 'Studio', 'Chalet', 'Loft', 'Regina', 'Martin', 'Bernard', 'Ana', 'Lopez',
  'Lola', 'Ancien', 'lien', 'Ski', 'Thierry', 'Marie', 'Dupont', 'Server says no', 'Rule refused', 'Panne',
  'Refus', 'update', 'Interdit', 'liaisons', 'bus', 'refus', 'maj', 'suppr', 'Vacances', 'https', 'hotesmart.vercel.app',
  'apps', 'menages', 'public', 'token', 'aaa', 'bbb', 'ccc', 'ddd', 'eee', 'fff', 'x']
// Ce qu'`Intl` écrit en anglais : noms des mois et des jours.
const INTL_EN = new Set([...Array(12).keys()].map(m => new Intl.DateTimeFormat('en', { month: 'long', timeZone: 'UTC' })
  .format(new Date(Date.UTC(2026, m, 15)))).concat([...Array(7).keys()].map(n => new Intl.DateTimeFormat('en', { weekday: 'long', timeZone: 'UTC' })
  .format(new Date(Date.UTC(2026, 0, 4 + n, 12))))))

// ⚠ LES MORCEAUX FIXES DES PHRASES FRANÇAISES, variables et gras ôtés, et les
// cas d'un pluriel ICU dépliés. Une traduction restée française — en tout ou
// en partie — en laisse au moins un dans le rendu. On ne filtre PAS les
// valeurs identiques entre langues : c'est précisément le cas à attraper (un
// premier jet les écartait, et une traduction recopiée du français passait).
const FRAGMENTS_FR = [...new Set(Object.entries(DICO.fr).filter(([k]) => k.startsWith('prs.')).flatMap(([, v]) => {
  const cas = /\{\w+,\s*plural,/.test(v) ? [...v.matchAll(/(?:=\d+|\w+)\s*\{([^{}]*)\}/g)].map(m => m[1]) : [v]
  return cas.flatMap(c => c.split(/\{[^}]*\}|\*\*|#/)).map(x => x.trim())
// Huit caractères au moins : en deçà, un mot peut s'écrire pareil dans deux
// langues. Un mot court resté français (« tous », « Voir ») échappe donc à ce
// contrôle-ci — c'est le test des crochets qui tient le texte en dur.
}).filter(x => x.length >= 8 && /\p{L}/u.test(x)))]

let rendus = null
async function rendu (langue) {
  rendus = rendus || {}
  rendus[langue] = rendus[langue] || await scenarios(undefined, langue)
  return rendus[langue]
}

test('LE TEST QUI COMPTE : aucun texte en dur — chaque mot affiché est une clé, une donnée, ou du Intl', async () => {
  const photos = await rendu('crochets')
  assert.ok(photos.length >= 70, `trop peu de scénarios : ${photos.length}`)
  const fautes = new Set()
  for (const p of photos) {
    const titre = p.split('\n')[0]
    let reste = p.split('\n').slice(1).join('\n')
      .replace(/\[[a-z][a-z0-9_]*\.[a-z0-9_.]+\]/g, ' ')     // les clés
      .replace(/^@[a-z-]+=/gm, ' ')                        // le nom de l'attribut
      .replace(/^(ALERT|CONFIRM|PASSAGE [a-z-]+) /gm, ' ')  // le journal
    for (const d of DONNEES) reste = reste.split(d).join(' ')
    for (const mot of reste.split(/[^\p{L}]+/u)) {
      // Les lettres des jours (Intl, « narrow ») et des semaines A/B se
      // touchent dans la grille du calendrier : « MTWTFSS », « MTWTFSSA ».
      if (!mot || INTL_EN.has(mot) || /^[MTWFSAB]+$/.test(mot)) continue
      fautes.add(`${mot}  (${titre})`)
    }
  }
  assert.deepEqual([...fautes], [], 'texte en dur')
})

test('LE TEST QUI COMPTE : en anglais, aucun mot français ni aucune clé brute', async () => {
  const photos = await rendu('en')
  const fautes = []
  for (const p of photos) {
    // La première ligne est le nom du scénario, en français : pas un texte d'écran.
    let reste = p.split('\n').slice(1).join('\n')
    for (const d of ['HôteSmart', 'Ana Lopez']) reste = reste.split(d).join(' ')
    const accents = reste.match(/[àâäçéèêëîïôöùûüÿœæÀÂÇÉÈÊËÎÏÔÙÛÜ]/g)
    if (accents) fautes.push(`${p.split('\n')[0]} : accents ${[...new Set(accents)].join('')} — ${reste.slice(Math.max(0, reste.search(/[àâäçéèêëîïôöùûüÿœæÀÂÇÉÈÊËÎÏÔÙÛÜ]/) - 40), reste.search(/[àâäçéèêëîïôöùûüÿœæÀÂÇÉÈÊËÎÏÔÙÛÜ]/) + 40)}`)
    const brutes = reste.match(/\b(?:prs|nav|common)\.[a-z0-9_]+/g)
    if (brutes) fautes.push(`${p.split('\n')[0]} : clés brutes ${brutes.join(', ')}`)
    // Et du français sans accent (« Semaine A : … ») : par ses morceaux fixes.
    const restes = FRAGMENTS_FR.filter(f => reste.includes(f))
    if (restes.length) fautes.push(`${p.split('\n')[0]} : français ${restes.map(f => `« ${f} »`).join(', ')}`)
  }
  assert.deepEqual(fautes, [])
})

test('LE TEST QUI COMPTE : en espagnol, aucune phrase française du dictionnaire', async () => {
  // Sans la première ligne de chaque photo : le nom du scénario, en français.
  const photos = (await rendu('es')).map(p => p.split('\n').slice(1).join('\n')).join('\n')
  assert.ok(FRAGMENTS_FR.length > 150, `trop peu de morceaux : ${FRAGMENTS_FR.length}`)
  const restees = FRAGMENTS_FR.filter(f => photos.includes(f))
  assert.deepEqual(restees, [])
})

test('chaque clé que la page emploie existe en fr, en et es — et chaque clé prs.* sert', () => {
  const sansCommentaires = SRC.replace(/<!--[\s\S]*?-->/g, '').replace(/\/\*[\s\S]*?\*\//g, '')
  const employees = new Set([
    ...[...sansCommentaires.matchAll(/data-i18n(?:-attr)?="(?:[a-z-]+:)?([a-z][a-z0-9_]*\.[a-z0-9_]+)"/g)].map(m => m[1]),
    ...[...sansCommentaires.matchAll(/'(prs\.[a-z0-9_]+)'/g)].map(m => m[1])
  ])
  // Construites par préfixe : `t('prs.ratio_' + v)` sur les quatre périodes.
  assert.match(sansCommentaires, /const PERIODES_RATIO = \['15j', '30j', '6mois', 'toujours'\]/)
  employees.delete('prs.ratio_')
  for (const v of ['15j', '30j', '6mois', 'toujours']) employees.add('prs.ratio_' + v)
  assert.ok(employees.size > 150, `trop peu de clés lues : ${employees.size}`)
  for (const l of ['fr', 'en', 'es']) {
    for (const k of employees) assert.ok(typeof DICO[l][k] === 'string' && DICO[l][k].length, `${l} : clé absente ${k}`)
  }
  const inutiles = Object.keys(DICO.fr).filter(k => k.startsWith('prs.') && !employees.has(k))
  assert.deepEqual(inutiles, [], 'clés prs.* que la page n emploie pas')
})

test('le français garde ses accords : un bien, deux biens ; n aura, n auront', async () => {
  const fr = (await rendu('fr')).join('\n')
  assert.match(fr, /d'office sur 1 bien\b/)
  assert.match(fr, /d'office sur 2 biens\b/)
  assert.match(fr, /⚠ Loft n'aura plus personne d'office/)
  // ⚠ L'ancienne page écrivait « n'auraont » (`n'aura${n > 1 ? 'ont' : ''}`) :
  // le seul écart de la parité, et il est voulu (spec §9.4).
  assert.match(fr, /⚠ Studio, Chalet, Loft n'auront plus personne d'office/)
  assert.doesNotMatch(fr, /auraont/)
})

test('la page suit la langue de l hôte : <html lang>, jours et mois par Intl', async () => {
  for (const [langue, lettres, mois] of [['fr', 'L M M J V S D', 'décembre'], ['en', 'M T W T F S S', 'December'], ['es', 'L M X J V S D', 'diciembre']]) {
    const b = await monter(undefined, langue)
    assert.equal(b.w.document.documentElement.lang, langue)
    b.p.poser({ properties: [{ id: '101', uuid: 'u-101', name: 'Studio' }], liaisons: [], prestataires: [], profils: [] })
    b.p.renderPropCheckboxes()
    const vues = [...b.w.document.querySelectorAll('.jour-case span')].map(s => s.textContent).join(' ')
    assert.equal(vues, lettres, `${langue} : lettres des jours`)
    const nom = new Intl.DateTimeFormat(langue, { month: 'long', timeZone: 'UTC' }).format(new Date(Date.UTC(2026, 11, 15)))
    assert.equal(nom, mois)
  }
})
