// tests/dettes-159-160.test.js — LA LEGENDE ET LA PERIODE COUPEE DE LA PREDICTION DE PRIX
// (docs/kb/dettes-v1.md, dettes 159 et 160 ; docs/specs/spec-dettes-159-160.md).
//
// Dette 159 : trois carres de legende presque blancs (« a vendre » #F5F5F3,
// « non renseignee » #FFFFFF, « passee, restee vide » #FAFAFA), a 1,04-1,09:1
// les uns des autres. Une premiere reponse — chaque etat dessine comme sa
// ligne — a ete recettee le 2 decembre 2026, et Thierry a tranche autrement :
// « supprime la legende ». La dette est soldee par la SUPPRESSION de la
// legende entiere (spec §8).
//
// Dette 160 : `.qpb-l.coupee { opacity: .55 }` palissait la pastille du
// niveau (2,45:1 pour le niveau 3). La regle du depot : on attenue le fond et
// le bord, jamais l'encre.

const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

const RACINE = path.join(__dirname, '..')
const sansCommentaires = (t) => t.replace(/\/\*[\s\S]*?\*\//g, '').replace(/<!--[\s\S]*?-->/g, '')
const SOURCE = fs.readFileSync(path.join(RACINE, 'apps/yield/prix.html'), 'utf8')
const PRIX = sansCommentaires(SOURCE).replace(/^\s*\/\/.*$/gm, '')
const STYLE = fs.readFileSync(path.join(RACINE, 'public/style.css'), 'utf8')

// Les jetons du theme, lus dans la feuille et non recopies.
const jeton = (nom) => {
  const m = new RegExp(`--${nom}:\\s*(#[0-9A-Fa-f]{6})`).exec(STYLE)
  assert.ok(m, `jeton --${nom} introuvable dans public/style.css`)
  return m[1].toUpperCase()
}
const resoudre = (v) => {
  if (!v) return null
  const t = v.trim()
  const m = /^var\(--([a-z0-9-]+)\)$/.exec(t)
  if (m) return jeton(m[1])
  if (/^#[0-9A-Fa-f]{6}$/.test(t)) return t.toUpperCase()
  if (/^#[0-9A-Fa-f]{3}$/.test(t)) return ('#' + [...t.slice(1)].map(c => c + c).join('')).toUpperCase()
  return null
}
const lum = (h) => {
  const c = [1, 3, 5].map(i => parseInt(h.substr(i, 2), 16) / 255)
    .map(v => (v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4)))
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]
}
const rapport = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05) }

// Toutes les regles de la feuille de la page : [selecteurs], corps.
const REGLES = [...PRIX.matchAll(/([^{}]+)\{([^{}]*)\}/g)]
  .map(m => ({ selecteurs: m[1].split(',').map(s => s.trim().replace(/\s+/g, ' ')), corps: m[2] }))

test('LE TEST QUI COMPTE (dette 159) : la Prédiction de prix n’a plus de légende — décision de Thierry du 2 décembre 2026', () => {
  // Ni la fonction, ni son appel, ni son bloc, ni ses styles. Le code
  // (commentaires retires) ne doit plus en porter aucune trace vivante.
  assert.ok(!/function legende\s*\(/.test(PRIX), 'la fonction legende existe encore')
  assert.ok(!/\blegende\(d\)/.test(PRIX), 'la légende est encore appelée dans le rendu')
  assert.ok(!/yp-legende/.test(PRIX), 'le bloc .yp-legende existe encore (balisage ou style)')
  assert.ok(!/\.yp-lg\b|class="yp-lg/.test(PRIX), 'une entrée de légende .yp-lg existe encore (balisage ou style)')
  // Et la raison est ecrite la ou on la chercherait : un futur lot qui
  // voudrait la remettre doit trouver la decision avant de coder.
  assert.match(SOURCE, /supprime la légende/, 'la décision n’est pas écrite dans la page')
})

test('dette 159 : les lignes du tableau gardent chacune leur marque', () => {
  // Retirer la legende ne retire pas les couleurs des lignes : chaque etat
  // garde sa regle, et aucun selecteur de legende ne la partage plus. (Un
  // regroupement avec un autre selecteur reste permis : seule la legende est
  // refusee — review du 2 decembre 2026.)
  for (const sel of ['.yp-table tr.e-vendue', '.yp-table tr.e-fermee', '.yp-table tr.e-inconnue', '.yp-table tr.e-attente', '.yp-table tr.passe.e-vide']) {
    const r = REGLES.filter(x => x.selecteurs.includes(sel))
    assert.ok(r.length >= 1, `${sel} n’a plus de style`)
    const legende = r.filter(x => x.selecteurs.some(s => /\.yp-lg\b|\.yp-legende\b/.test(s)))
    assert.deepEqual(legende.map(x => x.selecteurs.join(', ')), [], `${sel} partage encore sa règle avec la légende`)
    assert.match(r.map(x => x.corps).join(';'), /background:|box-shadow:/, `${sel} n’a plus de fond ni de trait`)
  }
})

// ⚠ RETARGETE LE 9 DECEMBRE 2026 (sous-lot 4d, etape 4, spec
// spec-yf-ecran-evenements.md §19.13) : la pop-up « Quand vos prix bougent »,
// ou vivait `.qpb-l.coupee`, est retiree — elle mene a la page des evenements.
// La promesse de la dette 160 se tient desormais LA : une periode coupee se
// DIT (un badge), et rien n'en palit l'encre — aucune opacite, aucun filtre,
// hors des controles desactives.
test('LE TEST QUI COMPTE (dette 160) : une période coupée se dit par un badge, jamais en pâlissant l’encre', () => {
  const rendu = fs.readFileSync(path.join(RACINE, 'shared/yield-evenements-rendu.js'), 'utf8')
  assert.match(rendu, /if \(!e\.actif\) badges\.push\(`<span class="yfe-badge">\$\{esc\(fmt\.t\('yfe\.coupe'\)\)\}<\/span>`\)/,
    'une période coupée doit se reconnaître à son badge')
  const css = fs.readFileSync(path.join(RACINE, 'shared/yield-evenements.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, ' ')
  const fautives = [...css.matchAll(/([^{}]+)\{([^}]*)\}/g)]
    .filter(m => /\b(?:opacity|filter)\s*:/.test(m[2]))
    .map(m => m[1].trim())
    .filter(sel => !sel.split(',').every(x => /:disabled\b/.test(x)))
  assert.deepEqual(fautives, [], 'une opacité ou un filtre pâlirait le chiffre d’une période coupée')
  assert.doesNotMatch(SOURCE, /qpb-l\.coupee/, 'la pop-up est retirée : sa règle ne doit pas survivre seule')
})
