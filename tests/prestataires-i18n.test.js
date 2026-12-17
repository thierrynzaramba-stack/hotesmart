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
//   6. Jours et mois peints par la page dans la langue de l'hôte.
//   7. Mêmes variables et même gras dans les trois langues.
//   8. Une donnée piégée ne devient jamais un élément du document.
//   9. Sans traductions, le gabarit garde son français — celui du dictionnaire.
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

// Les données des scénarios, et la marque de l'en-tête : des MOTS ENTIERS qui
// ne sont pas un texte d'écran de la page. ⚠ Par mot, plus par sous-chaîne
// (relecture 1 du lot 2b, constat 2) : retirer « lien » ou « refus » partout
// masquait un « lien » écrit en dur. Les messages du serveur des scénarios
// sont des mots d'aucune langue (« Qerr1 »), et les adresses des liens sont
// ôtées avant le découpage.
const DONNEES = new Set(['HôteSmart', 'Studio', 'Chalet', 'Loft', 'Regina', 'Martin', 'Bernard', 'Ana', 'Lopez',
  'Lola', 'Zorglub', 'Quux', 'Ski', 'Thierry', 'Marie', 'Dupont'])
// Ce qu'`Intl` écrit en anglais : noms des mois et des jours, et les mots
// d'une date avec son heure (« December 1, 2026 at 1:30 AM »), relevés sur
// `Intl` lui-même plutôt que recopiés.
const INTL_EN = new Set([...Array(12).keys()].map(m => new Intl.DateTimeFormat('en', { month: 'long', timeZone: 'UTC' })
  .format(new Date(Date.UTC(2026, m, 15)))).concat([...Array(7).keys()].map(n => new Intl.DateTimeFormat('en', { weekday: 'long', timeZone: 'UTC' })
  .format(new Date(Date.UTC(2026, 0, 4 + n, 12))))).concat(['01:30', '13:30'].flatMap(h => new Date(`2026-12-01T${h}:00Z`)
  .toLocaleString('en', { day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'UTC' })
  .split(/[^\p{L}]+/u).filter(Boolean))))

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
    const reste = p.split('\n').slice(1).join('\n')
      .replace(/\[[a-z][a-z0-9_]*\.[a-z0-9_.]+\]/g, ' ')     // les clés
      .replace(/https?:\/\/\S+/g, ' ')                       // les liens des prestataires
      .replace(/\bQerr\d+\b/g, ' ')                           // les messages du serveur
      .replace(/^@[a-z-]+=/gm, ' ')                        // le nom de l'attribut
      .replace(/^(ALERT|CONFIRM|PASSAGE [a-z-]+) /gm, ' ')  // le journal
    for (const mot of reste.split(/[^\p{L}]+/u)) {
      // Une lettre seule : les jours (Intl, « narrow ») et les semaines A / B
      // du calendrier, chacune dans sa case — donc un mot à elle seule.
      if (!mot || DONNEES.has(mot) || INTL_EN.has(mot) || /^[A-Z]$/.test(mot)) continue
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

test('le français garde ses accords : un bien, deux biens ; n aura, n auront ; le mois en lettres', async () => {
  const fr = (await rendu('fr')).join('\n')
  assert.match(fr, /d'office sur 1 bien\b/)
  assert.match(fr, /d'office sur 2 biens\b/)
  assert.match(fr, /⚠ Loft n'aura plus personne d'office/)
  // ⚠ L'ancienne page écrivait « n'auraont » (`n'aura${n > 1 ? 'ont' : ''}`) :
  // le seul écart de la parité, et il est voulu (spec §9.4).
  assert.match(fr, /⚠ Studio, Chalet, Loft n'auront plus personne d'office/)
  assert.doesNotMatch(fr, /auraont/)
  // ⚠ ET LA DATE DU RÉGLAGE DE VISIBILITÉ A SON MOIS EN LETTRES (décision de
  // Thierry du 17 décembre 2026) : le second écart voulu de la parité.
  assert.match(fr, /Réglé le 20 novembre 2026 par Thierry\./)
  assert.doesNotMatch(fr, /Réglé le \d+\/\d+\/\d+/)
  const en = (await rendu('en')).join('\n')
  assert.match(en, /Set on November 20, 2026 by Thierry\./)
})

// ⚠ CE QUE LA PAGE ÉCRIT ELLE-MÊME (relecture 1 du lot 2b, constat 5) : le
// premier jet vérifiait `<html lang>` — posé par le banc, pas par la page — et
// comparait `Intl` de Node à une constante. On lit ici ce que la PAGE peint :
// les lettres de la ligne des jours confiés, et le titre des mois de son
// calendrier. Que la page ne force plus le français sur <html> est tenu par
// tests/prestataires-v5.test.js.
test('la page peint les jours et les mois dans la langue de l hôte', async () => {
  const fixe = ['fr', 'en', 'es'].map(l => [l, new Intl.DateTimeFormat(l, { month: 'long', timeZone: 'UTC' })])
  for (const [langue, lettres] of [['fr', 'L M M J V S D'], ['en', 'M T W T F S S'], ['es', 'L M X J V S D']]) {
    const b = await monter(undefined, langue)
    b.p.poser({ properties: [{ id: '101', uuid: 'u-101', name: 'Studio' }], liaisons: [], prestataires: [{ id: 't1', token: 'a', label: 'X', property_ids: [] }],
      profils: [{ id: 'p1', prenom: 'Regina', nom: 'Martin', actif: true, public_token_id: 't1', permissions: { self_availability: 'write' } }] })
    b.p.renderPropCheckboxes()
    const vues = [...b.w.document.querySelectorAll('.jour-case span')].map(s => s.textContent).join(' ')
    assert.equal(vues, lettres, `${langue} : lettres des jours`)
    b.conf.api['/api/disponibilites#GET'] = { ok: true, body: { regles: [], exceptions: [], conges: [], visibilite: null } }
    b.p.editPrestataire('t1')
    for (let i = 0; i < 6; i++) await new Promise(r => setImmediate(r))
    // Le titre porte une majuscule en tête (test suivant) : on compare le MOT
    // entier, en minuscules. Une sous-chaîne ne suffit pas : « mayo » contient
    // « may » (relecture du correctif de recette, constat 1 : rouge tout mai).
    const titre = b.w.document.getElementById('dispo-titre').textContent
    const mots = new Set(titre.toLocaleLowerCase(langue).split(/[^\p{L}]+/u))
    const maintenant = new Date()
    const attendu = new Intl.DateTimeFormat(langue, { month: 'long', timeZone: 'UTC' })
      .format(new Date(Date.UTC(maintenant.getUTCFullYear(), maintenant.getUTCMonth(), 15)))
    assert.ok(mots.has(attendu.toLocaleLowerCase(langue)), `${langue} : le titre des mois « ${titre} » ne dit pas « ${attendu} »`)
    for (const [autre, f] of fixe) {
      if (autre === langue) continue
      const etranger = f.format(new Date(Date.UTC(maintenant.getUTCFullYear(), maintenant.getUTCMonth(), 15)))
      if (etranger !== attendu) assert.ok(!mots.has(etranger.toLocaleLowerCase(langue)), `${langue} : mois écrit en ${autre}`)
    }
  }
})

// ⚠ UNE MAJUSCULE PAR TITRE, PAS UNE PAR MOT (recette du lot 2b sur staging,
// 17 décembre 2026). Le titre des mois était capitalisé par le CSS
// `text-transform: capitalize`, qui met une majuscule à CHAQUE mot : l'espagnol
// écrit « diciembre de 2026 », et l'écran affichait « Diciembre De 2026 ». jsdom
// n'applique pas le CSS, donc la suite ne pouvait pas le voir : on vérifie ici
// le texte que la page écrit ET l'absence de la règle qui le déformait.
test('un titre de mois porte une seule majuscule, en tête — « Diciembre de 2026 », jamais « Diciembre De 2026 »', async () => {
  const style = [...SRC.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)].map(m => m[1]).join('\n')
  assert.ok(!/text-transform\s*:\s*capitalize/.test(style),
    'la page ne doit pas capitaliser par le CSS : capitalize met une majuscule à chaque mot (« Diciembre De 2026 »)')
  // Et les feuilles partagées que la page charge (relecture du correctif,
  // constat 2) : aucune ne capitalise un élément du calendrier de la page.
  const feuilles = [...SRC.matchAll(/<link[^>]*rel="stylesheet"[^>]*href="(\/[^"?]+)/g)].map(m => m[1])
  assert.ok(feuilles.includes('/shared/ui.css'), 'la page charge shared/ui.css : la lecture des feuilles doit le voir')
  for (const f of feuilles) {
    const css = fs.readFileSync(path.join(RACINE, f), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')
    for (const [, selecteur, corps] of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
      if (/text-transform\s*:\s*capitalize/.test(corps)) {
        assert.ok(!/dispo-/.test(selecteur), `${f} capitalise « ${selecteur.trim()} » : une majuscule à chaque mot`)
      }
    }
  }
  for (const langue of ['fr', 'en', 'es']) {
    const b = await monter(undefined, langue)
    b.p.poser({ properties: [{ id: '101', uuid: 'u-101', name: 'Studio' }], liaisons: [], prestataires: [{ id: 't1', token: 'a', label: 'X', property_ids: [] }],
      profils: [{ id: 'p1', prenom: 'Regina', nom: 'Martin', actif: true, public_token_id: 't1', permissions: { self_availability: 'write' } }] })
    b.p.renderPropCheckboxes()
    b.conf.api['/api/disponibilites#GET'] = { ok: true, body: { regles: [], exceptions: [], conges: [], visibilite: null } }
    b.p.editPrestataire('t1')
    for (let i = 0; i < 6; i++) await new Promise(r => setImmediate(r))
    const m = new Date()
    const attendus = [0, 1].map(k => {
      const s = new Date(Date.UTC(m.getUTCFullYear(), m.getUTCMonth() + k, 1, 12))
        .toLocaleDateString(langue, { month: 'long', year: 'numeric', timeZone: 'UTC' })
      return s.charAt(0).toLocaleUpperCase(langue) + s.slice(1)
    })
    const d = b.w.document
    assert.equal(d.getElementById('dispo-titre').textContent, attendus.join(' — '), `${langue} : titre du calendrier`)
    assert.deepEqual([...d.querySelectorAll('.dispo-mois h6')].map(h => h.textContent), attendus, `${langue} : titres des deux mois`)
    if (langue === 'es') {
      for (const titre of attendus) assert.match(titre, /^\p{Lu}\p{Ll}+ de \d{4}$/u, `es : « ${titre} »`)
    }
  }
})

// ⚠ LES VARIABLES ET LE GRAS SONT LES MÊMES DANS LES TROIS LANGUES (relecture
// 1 du lot 2b, constat 3) : une traduction qui perd `{raison}` jette le motif
// du serveur, une variable en trop s'affiche « {extra} » telle quelle, un `**`
// non refermé laisse des astérisques à l'écran.
test('chaque clé prs.* a les mêmes variables et le même gras dans les trois langues', () => {
  const vars = v => [...new Set([...v.matchAll(/\{(\w+)(?=[},])/g)].map(m => m[1]))].sort().join(',')
  const gras = v => (v.match(/\*\*/g) || []).length
  const ecarts = []
  for (const k of Object.keys(DICO.fr).filter(x => x.startsWith('prs.'))) {
    if (gras(DICO.fr[k]) % 2) ecarts.push(`fr ${k} : ** non refermé`)
    for (const l of ['en', 'es']) {
      if (vars(DICO[l][k]) !== vars(DICO.fr[k])) ecarts.push(`${l} ${k} : variables ${vars(DICO[l][k])} ≠ ${vars(DICO.fr[k])}`)
      if (gras(DICO[l][k]) !== gras(DICO.fr[k])) ecarts.push(`${l} ${k} : ${gras(DICO[l][k])} ** ≠ ${gras(DICO.fr[k])}`)
    }
  }
  assert.deepEqual(ecarts, [])
})

// ⚠ UNE DONNÉE NE DEVIENT JAMAIS DU HTML (relecture 1 du lot 2b, constat 4).
// Les textes traduits finissent souvent dans un `innerHTML` ; chaque nom,
// libellé, motif, auteur, message du serveur — et un congé dont les dates ne
// sont pas des dates, seul chemin vers le gras de `riche()` — porte ici une
// balise, du gras et une variable. Contre-épreuves : la page d'avant (dates
// de congé non échappées), `riche` sans `echapper`, l'avertissement
// « plus personne d'office » sans `echapper` — toutes rougissent.
test('LE TEST QUI COMPTE : des données piégées ne deviennent jamais des éléments', async () => {
  const photos = await scenarios(undefined, 'fr', { piege: true })
  assert.ok(photos.filter(p => p.includes('data-pwn')).length > 40, 'les pièges n atteignent pas l écran : le test ne prouverait rien')
  const injectes = photos.filter(p => /^INJECTION /m.test(p)).map(p => p.split('\n')[0])
  assert.deepEqual(injectes, [])
})

// ⚠ LE GABARIT GARDE SON FRANÇAIS, ET C'EST CELUI DU DICTIONNAIRE (relecture 1
// du lot 2b, constat 1). Sans traductions, la page était faite de boutons et
// de listes VIDES ; le texte de repli les remplit — mais deux copies d'une
// même phrase divergent, d'où l'égalité exigée ici, au caractère.
test('le texte de repli du gabarit est, au caractère, la valeur française de sa clé', async () => {
  const b = await monter(undefined, null)   // aucune traduction : ce que voit l'hôte en cas de panne
  const d = b.w.document
  const elements = [...d.querySelectorAll('[data-i18n^="prs."]')]
  assert.ok(elements.length >= 50, `trop peu d éléments traduits : ${elements.length}`)
  for (const e of elements) {
    const vars = e.dataset.i18nVars ? JSON.parse(e.dataset.i18nVars) : {}
    let attendu = DICO.fr[e.dataset.i18n]
    for (const [k, v] of Object.entries(vars)) attendu = attendu.replace(`{${k}}`, v)
    assert.equal(e.textContent, attendu, `repli de ${e.dataset.i18n}`)
  }
  for (const e of d.querySelectorAll('[data-i18n-attr*="prs."]')) {
    for (const [attr, cle] of e.dataset.i18nAttr.split(';').map(x => x.split(':').map(y => y.trim()))) {
      if (cle.startsWith('prs.')) assert.equal(e.getAttribute(attr), DICO.fr[cle], `repli de ${attr} ${cle}`)
    }
  }
  // Et ce qui manquait : des boutons et des choix lisibles.
  assert.equal(d.getElementById('btn-show-form').textContent, '+ Nouveau prestataire')
  assert.deepEqual([...d.querySelectorAll('#retrait-delai option')].map(o => o.textContent),
    ["Jusqu'au dernier moment", '12 h avant', '24 h avant', '48 h avant', '72 h avant'])
  assert.equal(d.getElementById('presta-prenom').getAttribute('placeholder'), 'Prénom * (ex: Marie)')
})
