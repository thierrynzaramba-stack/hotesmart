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

test('LE TEST QUI COMPTE (dette 160) : une période coupée atténue son fond et son bord, jamais l’encre', () => {
  const regles = REGLES.filter(r => r.selecteurs.some(s => /\.qpb-l\.coupee\b/.test(s)))
  assert.ok(regles.length >= 1, 'aucune règle pour une période coupée : elle ne se distinguerait plus')
  const fautives = regles.filter(r => /\b(?:opacity|filter)\s*:/.test(r.corps))
  assert.deepEqual(fautives.map(r => `${r.selecteurs.join(', ')} { ${r.corps.trim()} }`), [],
    'une opacité ou un filtre sur la période coupée pâlit aussi le chiffre de sa pastille')
  // La ligne reste distincte : par son fond ou son bord.
  const ligne = regles.filter(r => r.selecteurs.includes('.qpb-l.coupee')).map(r => r.corps).join(';')
  assert.match(ligne, /background:|border-style:/, 'la période coupée doit rester reconnaissable à son fond ou à son bord')
  // Aucune regle de periode coupee ne touche la pastille.
  assert.ok(!regles.some(r => r.selecteurs.some(s => /\.qpb-niveau|\.qpb-pt/.test(s))),
    'la pastille d’une période coupée garde les couleurs de son niveau')
  // Le texte d'une periode coupee reste lisible (4,5:1 sur le fond de la ligne).
  // ⚠ TOUTE COULEUR posee par une regle de periode coupee, pas la derniere
  // lue : sur la ligne, elle passe a tout texte qui n'a pas la sienne ; sur
  // le nom, elle est celle du nom. Et une couleur que le test ne sait pas lire
  // ROUGIT au lieu d'etre sautee (review du 2 decembre 2026 : `#ddd`, ou un
  // `color` pose sur la ligne elle-meme, passaient sans un mot).
  const fond = resoudre((/background:\s*([^;]+)/.exec(ligne) || [])[1]) || jeton('bg')
  const illisibles = []
  for (const r of regles) {
    for (const m of r.corps.matchAll(/(?:^|[;\s])color:\s*([^;]+)/g)) {
      const brute = m[1].trim()
      const encre = resoudre(brute)
      if (!encre) illisibles.push(`${r.selecteurs.join(', ')} : « ${brute} » — écrire un hexa ou un jeton du thème`)
      else if (rapport(encre, fond) < 4.5) illisibles.push(`${r.selecteurs.join(', ')} : ${brute} à ${rapport(encre, fond).toFixed(2)}:1 de son fond`)
    }
  }
  assert.deepEqual(illisibles, [], 'texte d’une période coupée sous 4,5:1, ou couleur que le test ne sait pas mesurer :\n' + illisibles.join('\n'))
})
