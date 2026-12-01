// tests/temperature-calendrier-dom.test.js — le calendrier de temperature
// AirROI, module COMMUN aux deux pages (spec §16.1, lot G2), dans un vrai DOM.
//
// CE QU'ILS EMPECHENT :
//   - deux calendriers dans la meme page qui se pilotent l'un l'autre (la page
//     marche global en porte un, a cote de son propre calendrier) ;
//   - un texte venu du serveur insere brut ;
//   - un niveau inconnu qui entrerait dans un style ;
//   - un prix affiche.
//
// ⚠ ON EXECUTE LE VRAI MODULE, pas une copie : seuls les mots `export` sont
// retires pour l'evaluer comme un script.

const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('fs')
const path = require('path')
const { JSDOM } = require('jsdom')

const SOURCE = fs.readFileSync(path.join(__dirname, '..', 'shared', 'temperature-calendrier.js'), 'utf8')

function monter () {
  const dom = new JSDOM('<!doctype html><html><head></head><body><div id="a"></div><div id="b"></div></body></html>', { runScripts: 'outside-only' })
  dom.window.eval(SOURCE.replace(/^export /gm, '') + '\nwindow.__tc = { monterCalendrierTemperature, monterAnneeTemperature, badge, niv }')
  return { dom, tc: dom.window.__tc, doc: dom.window.document }
}

// Deux mois, octobre et novembre 2026, aux niveaux qui tournent.
const NIV = ['creux', 'modere', 'favorable', 'pic']
function jours () {
  const out = []
  for (const [m, nb] of [['2026-10', 31], ['2026-11', 30]]) {
    for (let d = 1; d <= nb; d++) {
      out.push({ jour: `${m}-${String(d).padStart(2, '0')}`, niveau: NIV[d % 4], week_end: false, evenement: null,
        sens: { saison: 'haut', semaine: 'neutre', evenement: 'neutre', demande: 'bas' } })
    }
  }
  return out
}

test('LE TEST QUI COMPTE : deux calendriers dans la meme page restent independants', () => {
  const { tc, doc } = monter()
  tc.monterCalendrierTemperature(doc.getElementById('a'), jours())
  tc.monterCalendrierTemperature(doc.getElementById('b'), jours())
  const a = doc.getElementById('a'), b = doc.getElementById('b')
  a.querySelector('[data-tc="suiv"]').click()
  assert.match(a.querySelector('.tc-nav h3').textContent, /novembre 2026/)
  assert.match(b.querySelector('.tc-nav h3').textContent, /octobre 2026/, 'le second n a pas bouge')
  b.querySelector('[data-jour="2026-10-05"]').click()
  assert.match(b.querySelector('.tc-detail').textContent, /5 octobre 2026/)
  assert.match(a.querySelector('.tc-detail').textContent, /Touchez un jour/, 'le detail du premier n a pas bouge')
  assert.equal(doc.querySelectorAll('#tc-styles').length, 1, 'les styles ne sont injectes qu une fois')
})

test('navigation : bornes desactivees au premier et au dernier mois ; un jour choisi s efface au changement de mois', () => {
  const { tc, doc } = monter()
  const a = doc.getElementById('a')
  tc.monterCalendrierTemperature(a, jours())
  assert.equal(a.querySelector('[data-tc="prec"]').disabled, true)
  a.querySelector('[data-jour="2026-10-02"]').click()
  assert.equal(a.querySelector('[data-jour="2026-10-02"]').getAttribute('aria-pressed'), 'true')
  a.querySelector('[data-tc="suiv"]').click()
  assert.equal(a.querySelector('[data-tc="suiv"]').disabled, true)
  assert.match(a.querySelector('.tc-detail').textContent, /Touchez un jour/)
  // Novembre 2026 commence un dimanche : six cases vides avant le 1er.
  const grille = [...a.querySelector('.tc-grille').children].slice(7)
  assert.equal(grille.findIndex(x => x.dataset && x.dataset.jour === '2026-11-01'), 6)
})

test('SECURITE : un evenement venu du serveur est echappe ; un niveau inconnu n entre dans aucun style', () => {
  const { tc, doc } = monter()
  const a = doc.getElementById('a')
  const j = jours()
  j[0].evenement = '<img src=x onerror=alert(1)>'
  j[1].niveau = 'pic);background:url(//x'
  tc.monterCalendrierTemperature(a, j)
  assert.equal(a.querySelectorAll('img').length, 0)
  assert.equal(a.querySelector('[data-jour="2026-10-02"]'), null, 'le jour au niveau inconnu n est pas rendu en bouton')
  a.querySelector('[data-jour="2026-10-01"]').click()
  assert.match(a.querySelector('.tc-detail').textContent, /<img src=x/, 'montre en texte')
  assert.equal(a.querySelectorAll('img').length, 0)
  assert.equal(tc.badge('pic);x'), '<span class="non-calc">—</span>')
})

test('aucun prix : ni euro, ni base 100 dans le module', () => {
  assert.ok(!/€|prix_base100|\.prix\b|price/.test(SOURCE))
})

test('sans aucun jour : on le dit', () => {
  const { tc, doc } = monter()
  const a = doc.getElementById('a')
  tc.monterCalendrierTemperature(a, [])
  assert.match(a.textContent, /Aucun jour à afficher/)
})

test('pas de mode sombre : aucune variante sombre des couleurs de niveaux', () => {
  // ⚠⚠ CE TEST A ETE RETOURNE LE 2 NOVEMBRE 2026, SUR DOUBLE VALIDATION DE
  // THIERRY : « pas de mode sombre sur YieldFlow pour l'instant ».
  //
  // Il gardait l'EXISTENCE de la variante sombre. Elle a ete retiree parce
  // qu'elle etait un DEMI-mode sombre, et qu'un demi-mode sombre ment :
  // — l'echelle s'INVERSAIT, « Pic » devenant la case la plus CLAIRE
  //   (#a9c4ef) et « creux » la plus foncee, le contraire de ce que l'echelle
  //   veut dire ;
  // — et sur marche-global, quatre fonds de niveaux s'eclaircissaient pendant
  //   que `public/style.css`, qui n'a aucun bloc sombre, continuait de peindre
  //   le texte en #1a1a1a : contraste ~1,1:1, bloc illisible.
  // Constate en recette le 1er novembre 2026, captures a l'appui.
  //
  // Il garde donc maintenant l'ABSENCE, pour qu'une variante sombre ne
  // revienne pas par morceaux. Un vrai mode sombre sera un chantier a part.
  const regles = SOURCE.replace(/\/\*[\s\S]*?\*\//g, ' ')
  assert.doesNotMatch(regles, /prefers-color-scheme:\s*dark/,
    'le module ne doit plus porter de regle sous prefers-color-scheme')
  assert.doesNotMatch(regles, /:root\[data-theme="dark"\]/,
    'ni sous [data-theme="dark"]')
  // ⚠ ET L ECHELLE CLAIRE RESTE : c'est elle qui porte le sens. Elle n'est
  // plus bleue depuis le 3 novembre 2026 — recette de Thierry : « le
  // calendrier AirROI quitte le bleu, reserve au cliquable, et passe sur
  // l'echelle d'encre ». Les quatre paliers sont des RENVOIS a --niveau-*,
  // donc il n'y a plus d'hexa a epingler ici : ce qu'on garde, c'est que le
  // palier le plus haut est le plus FONCE, ce que la variante sombre
  // retiree inversait precisement.
  // ⚠ ET LE RENVOI PORTE UN REPLI : ce module vit dans shared/, il doit rendre
  // quelque chose meme si la feuille qui porte l echelle n est pas chargee.
  // (Le repli suit la valeur de la source : bleu acier depuis le 30 novembre
  // 2026. tests/palette-niveaux.test.js exige que TOUS les replis la suivent.)
  assert.match(SOURCE, /--tc-pic:\s*var\(--niveau-5,\s*#1C3A5A\)/,
    'l echelle claire reste : « Pic » est le plus fonce, et c est le sens')
})

test('REVIEW : jours dans le desordre et jour sans date — les mois sont tries, l illisible est ignore', () => {
  const { tc, doc } = monter()
  const a = doc.getElementById('a')
  tc.monterCalendrierTemperature(a, [...jours()].reverse().concat([{ niveau: 'pic' }, null]))
  assert.match(a.querySelector('.tc-nav h3').textContent, /octobre 2026/)
})

// ─── La vue « 12 mois d'un coup » et sa fenetre de detail (§17.1) ───────────
test('vue 12 mois : part du premier mois demande, en montre au plus nbMois, sans navigation', () => {
  const { tc, doc } = monter()
  const a = doc.getElementById('a')
  tc.monterAnneeTemperature(a, jours(), { premierMois: '2026-11', nbMois: 3 })
  assert.deepEqual([...a.querySelectorAll('.tc-mois h3')].map(h => h.textContent), ['novembre 2026', 'décembre 2026', 'janvier 2027'])
  assert.equal(a.querySelectorAll('.tc-mois')[1].querySelectorAll('.tc-case').length, 0, 'un mois hors capture n a aucune case')
  tc.monterAnneeTemperature(a, jours(), { premierMois: 'n-importe-quoi', nbMois: 1 })
  assert.deepEqual([...a.querySelectorAll('.tc-mois h3')].map(h => h.textContent), ['octobre 2026'], 'un mois illisible ne filtre rien')
  assert.equal(a.querySelectorAll('[data-tc]').length, 0)
})

test('SECURITE : la fenetre de detail echappe l evenement ; un niveau inconnu n est pas cliquable', () => {
  const { tc, doc } = monter()
  const a = doc.getElementById('a')
  const j = jours()
  j[0].evenement = '<img src=x onerror=alert(1)>'
  j[1].niveau = 'pic);background:url(//x'
  tc.monterAnneeTemperature(a, j)
  assert.equal(a.querySelector('.tc-case[data-jour="2026-10-02"]'), null)
  a.querySelector('.tc-case[data-jour="2026-10-01"]').click()
  assert.equal(doc.querySelectorAll('img').length, 0)
  assert.match(doc.querySelector('.tc-popup').textContent, /<img src=x/)
})

test('SECURITE : un guillemet dans un evenement ne sort pas des attributs title et aria-label', () => {
  const { tc, doc } = monter()
  const a = doc.getElementById('a')
  const j = jours()
  j[0].evenement = 'Fête" onmouseover="alert(1)'
  tc.monterAnneeTemperature(a, j)
  const c = a.querySelector('.tc-case[data-jour="2026-10-01"]')
  assert.equal(c.getAttribute('onmouseover'), null)
  assert.match(c.getAttribute('title'), /Fête" onmouseover/)
  assert.match(c.getAttribute('aria-label'), /Fête" onmouseover/)
})

test('telephone : deux mois par ligne, des cases de 32 px de haut', () => {
  const media = /@media \(max-width: 640px\) \{([\s\S]*?)\n  \}/.exec(SOURCE)
  assert.ok(media, 'une regle telephone existe')
  assert.match(media[1], /\.tc-annee \{ grid-template-columns: repeat\(2, minmax\(0, 1fr\)\)/, 'deux colonnes qui peuvent retrecir')
  assert.match(media[1], /\.tc-case, \.tc-vide \{[^}]*min-height: 32px/)
  // 12 px : la taille qui laisse tenir « 28 » dans une case de ~17 px a 320 px.
  assert.match(media[1], /\.tc-case, \.tc-vide \{[^}]*font-size: 12px/)
})

test('LE TEST QUI COMPTE : « Pic » porte un repère en plus de sa couleur, sur ses cinq consommateurs — et lui seul', () => {
  // Decision de Thierry du 30 novembre 2026, sur un constat de review : en bleu
  // acier, « favorable » et « pic » ne sont plus qu'a 1,71:1 l'un de l'autre,
  // et ces cases portent le numero du JOUR, pas celui du niveau. Pic recoit un
  // anneau CLAIR de 2 px (docs/specs/spec-palette-niveaux-bleue.md §4).
  assert.match(SOURCE, /--tc-pic-repere:\s*inset 0 0 0 2px var\(--niveau-1, #DCE5EE\)/)
  for (const p of ['creux', 'modere', 'favorable']) {
    assert.doesNotMatch(SOURCE, new RegExp(`--tc-${p}-repere:`), `« ${p} » ne doit pas porter de repère`)
  }
  // Les quatre classes appliquent le repere passe par la case.
  for (const sel of ['.tc-pastille', '.tc-badge', '.tc-jour', '.tc-case']) {
    const r = (SOURCE.match(new RegExp('\\' + sel + '\\s*\\{[^}]*\\}')) || [])[0] || ''
    assert.match(r, /box-shadow:\s*var\(--tc-repere, none\)/, `${sel} n’applique pas le repère`)
  }
  // Et chaque case rendue le transmet pour SON palier.
  const { tc, doc } = monter()
  const a = doc.getElementById('a')
  tc.monterCalendrierTemperature(a, jours())
  const pic = [...a.querySelectorAll('.tc-jour')].find(x => /pic/i.test(x.getAttribute('aria-label')))
  const fav = [...a.querySelectorAll('.tc-jour')].find(x => /favorable/i.test(x.getAttribute('aria-label')))
  assert.ok(pic && fav, 'des jours « pic » et « favorable » sont rendus')
  assert.match(pic.getAttribute('style'), /--tc-repere:var\(--tc-pic-repere, none\)/)
  assert.match(fav.getAttribute('style'), /--tc-repere:var\(--tc-favorable-repere, none\)/)
  // La legende montre le repere : c'est elle qui l'explique.
  assert.ok(a.querySelector('.tc-legende .tc-pastille[style*="--tc-repere:var(--tc-pic-repere"]'), 'la légende ne montre pas le repère de Pic')
  const b = doc.getElementById('b')
  tc.monterAnneeTemperature(b, jours())
  assert.ok([...b.querySelectorAll('.tc-case')].some(x => /--tc-repere:var\(--tc-pic-repere/.test(x.getAttribute('style'))), 'la vue 12 mois ne transmet pas le repère')
  assert.match(b.querySelector('.tc-legende-simple').innerHTML, /box-shadow:var\(--tc-pic-repere, none\)/)
  assert.match(tc.badge('pic'), /--tc-repere:var\(--tc-pic-repere, none\)/)
})
