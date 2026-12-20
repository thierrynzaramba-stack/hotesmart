// tests/outils/prix-parite.js — LA PARITÉ DU FRANÇAIS de « Prédiction de
// prix », entre la page d'AVANT le lot 3b (pages V5) et celle d'après : les
// mêmes scénarios (tests/outils/prix-scenarios.js), photo par photo.
//
//   node tests/outils/prix-parite.js <chemin de la page d'avant>
//
// La page d'avant s'extrait HORS de l'arbre de travail, par `git archive`
// (REVIEW.md règle 19), par exemple :
//   git archive <sha> apps/yield/prix.html | tar -x -C /tmp/avant
//   node tests/outils/prix-parite.js /tmp/avant/apps/yield/prix.html
//
// Il rend la liste des écarts, chacun avec son contexte, et leur nombre. Les
// blancs sont réduits (espace, insécable, fine insécable : un seul espace) —
// ce qu'`Intl` écrit autour de « € » et de « % » n'est pas un écart de texte.
// Chaque écart restant se NOMME dans la spec du lot (§10.6) : un écart voulu
// (décision de Thierry du 20 décembre 2026) ou un défaut.
const { scenarios } = require('./prix-scenarios')

const norm = s => String(s || '').replace(/[\s\u00a0\u202f]+/g, ' ').trim()

// Les écarts entre deux textes, mot à mot (plus longue sous-suite commune) :
// chaque groupe de mots qui diffère, avec trois mots de contexte.
function ecartsDeTexte (x, y) {
  const a = x.split(' '), b = y.split(' ')
  const n = a.length, m = b.length
  const L = Array.from({ length: n + 1 }, () => new Uint16Array(m + 1))
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) L[i][j] = a[i] === b[j] ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1])
  const out = []
  let i = 0, j = 0
  while (i < n || j < m) {
    if (i < n && j < m && a[i] === b[j]) { i++; j++; continue }
    const i0 = i, j0 = j
    while ((i < n || j < m) && !(i < n && j < m && a[i] === b[j])) {
      if (j >= m || (i < n && L[i + 1][j] >= L[i][j + 1])) i++; else j++
    }
    const ctx = Math.max(0, i0 - 3)
    out.push({ avant: a.slice(ctx, i + 3).join(' '), apres: b.slice(Math.max(0, j0 - 3), j + 3).join(' ') })
  }
  return out
}

async function comparer (fichierAvant) {
  const avant = await scenarios({ fichier: fichierAvant, langue: 'fr' })
  const apres = await scenarios({ langue: 'fr' })
  const ecarts = []
  if (avant.length !== apres.length) ecarts.push({ nom: 'NOMBRE DE PHOTOS', avant: String(avant.length), apres: String(apres.length) })
  let octets = 0
  for (let i = 0; i < Math.min(avant.length, apres.length); i++) {
    const a = avant[i], b = apres[i]
    if (a.nom !== b.nom) ecarts.push({ nom: 'PHOTOS DÉCALÉES', avant: a.nom, apres: b.nom })
    for (const [champ, x, y] of [
      ['texte', norm(a.texte), norm(b.texte)],
      ['titre', norm(a.titre), norm(b.titre)],
      ['attributs', a.attributs.map(norm).join(' ¦ '), b.attributs.map(norm).join(' ¦ ')],
      ['prix de départ', (a.depart || []).map(norm).join(' ¦ '), (b.depart || []).map(norm).join(' ¦ ')],
      ['messages', a.messages.map(norm).join(' ¦ '), b.messages.map(norm).join(' ¦ ')]
    ]) {
      octets += x.length
      if (x !== y) for (const e of ecartsDeTexte(x, y)) ecarts.push({ nom: `${a.nom} [${champ}]`, ...e })
    }
  }
  return { photos: avant.length, octets, ecarts }
}

if (require.main === module) {
  const f = process.argv[2]
  if (!f) { console.error('usage : node tests/outils/prix-parite.js <page d avant>'); process.exit(2) }
  comparer(f).then(r => {
    for (const e of r.ecarts) console.log(`— ${e.nom}\n  avant : ${e.avant}\n  après : ${e.apres}`)
    console.log(`\n${r.photos} photos, ${r.octets} caractères comparés, ${r.ecarts.length} écart(s).`)
  })
}

module.exports = { comparer }
