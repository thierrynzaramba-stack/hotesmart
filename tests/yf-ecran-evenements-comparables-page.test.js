// tests/yf-ecran-evenements-comparables-page.test.js — 4c, étape 3 : la page.
// Sous les années passées de chaque nuit, la ligne « C » des comparables ; le
// survol et le détail qui la disent en mots ; la pastille « Mes comparables » ;
// l'alerte d'un relevé trop vieux ; le renvoi « Choisir vos comparables ».
// Spec : docs/specs/spec-yf-ecran-evenements.md §20.4 (et §20.5 pour la forme
// de la réponse que la page lit).
//
// ⚠ LES DONNÉES SONT CELLES DE LA VRAIE ASSEMBLÉE (tests/outils/banc-evenements.js) ;
// les champs du 4c sont posés dessus avec la forme exacte de l'endpoint
// (tests/ecran-evenements-comparables.test.js en garde le contrat).
// ⚠ DATES FIGÉES : l'assemblée reçoit `aujourdHui` (2026-11-09) ; la page ne
// lit pas l'horloge pour les comparables (l'âge du relevé se compte depuis
// `aujourdhui` de la réponse).

process.env.SUPABASE_URL = process.env.SUPABASE_URL || 'http://localhost:54321'
process.env.SUPABASE_SERVICE_KEY = process.env.SUPABASE_SERVICE_KEY || 'test-key'

const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { reponseEcran, monter, NOEL } = require('./outils/banc-evenements')

const RACINE = path.join(__dirname, '..')
const lire = (...p) => fs.readFileSync(path.join(RACINE, ...p), 'utf8')

const COMP = (o = {}) => ({ mediane: 128, min: 95, max: 160, mesures: 8, avec_prix: 7, indisponibles: 5, motif: null, ...o })

/**
 * La réponse de l'écran, avec les champs du 4c.
 * @param f (nuit) → l'objet `comparables` de la nuit, ou null
 */
async function reponse ({ f = () => COMP(), choisis = 8, releve = { releve_le: '2026-11-05', comparables: 8 }, indisponibles = false, sans = false, eclatements } = {}) {
  const d = await reponseEcran(eclatements ? { eclatements } : {})
  if (sans) return d
  if (indisponibles) {
    return { ...d, nuits: d.nuits.map(n => ({ ...n, comparables: null })), comparables_choisis: null, comparables_releve: null, comparables_indisponibles: 'lecture_impossible' }
  }
  return { ...d, nuits: d.nuits.map(n => ({ ...n, comparables: f(n) })), comparables_choisis: choisis, comparables_releve: releve }
}

// Des séjours sur trois années (même jeu que la page des séjours, 4b) : la
// pile porte alors cette année ET les années passées, et l'ordre s'éprouve.
const decaler = (iso, n) => new Date(Date.parse(`${iso}T00:00:00Z`) + n * 864e5).toISOString().slice(0, 10)
const ecl = (debut, n, o = {}) => ({
  compte: true,
  nuits: Array.from({ length: n }, (_, i) => ({ date: decaler(debut, i) })),
  prix_par_nuit: o.prix === undefined ? 150 : o.prix,
  canal: 'airbnb',
  date_vente: null,
  date_vente_fiable: false
})
const SEJOURS = [ecl('2026-12-22', 3), ecl('2025-12-23', 3), ecl('2024-06-01', 2, { prix: 90 })]

async function ouvrirNoel (b) {
  await b.cliquer(b.$$('.yfe-barre').find(x => x.dataset.ouvrir.startsWith(NOEL + '|')))
  return (date) => b.$$('.yfe-ev--ouvert [data-nuit]').find(j => j.dataset.nuit === date)
}
const ligneC = (cellule) => cellule.querySelector('.yfe-sejour--comp')
const nuitsCalculees = (d) => d.nuits.filter(n => typeof n.prix === 'number' && n.prix > 0)

test('LE TEST QUI COMPTE : chaque nuit porte sa ligne « C », toujours sous les années passées', async () => {
  const d = await reponse()
  const b = await monter({ ecran: async () => d })
  await ouvrirNoel(b)
  const cellules = b.$$('.yfe-ev--ouvert [data-nuit]').filter(c => c.querySelector('.yfe-pile'))
  assert.ok(cellules.length >= 14)
  for (const c of cellules) {
    const lignes = [...c.querySelectorAll('.yfe-pile > .yfe-sejour')]
    const i = lignes.findIndex(l => l.classList.contains('yfe-sejour--comp'))
    assert.equal(i, lignes.length - 1, `${c.dataset.nuit} : la ligne C n’est pas la dernière de la pile`)
  }
})

test('LE TEST QUI COMPTE : avec des séjours sur trois années, la ligne C vient APRÈS les années passées', async () => {
  // Review de l'étape 3, constat 3 : sans séjours, la pile ne portait que
  // cette année, et une ligne C posée AU-DESSUS des années passées passait.
  const d = await reponse({ eclatements: SEJOURS })
  const b = await monter({ ecran: async () => d })
  await ouvrirNoel(b)
  const cellules = b.$$('.yfe-ev--ouvert [data-nuit]').filter(c => c.querySelector('.yfe-pile'))
  assert.ok(cellules.length >= 14)
  for (const c of cellules) {
    const classes = [...c.querySelectorAll('.yfe-pile > .yfe-sejour')]
      .map(l => l.classList.contains('yfe-sejour--comp') ? 'C' : [...l.classList].find(x => /^yfe-sejour--a\d$/.test(x)))
    assert.deepEqual(classes, ['yfe-sejour--a0', 'yfe-sejour--a1', 'yfe-sejour--a2', 'C'], c.dataset.nuit)
  }
})

test('LE TEST QUI COMPTE : un jour hors période garde sa ligne C, vide et muette — les lignes de la semaine restent alignées', async () => {
  // Review de l'étape 3, constat 1 : sans elle, la pile du jour descendait
  // d'un cran (elle est posée au fond de la case), et une semaine qui
  // commence hors période perdait sa lettre « C ».
  const plein = await reponse({ eclatements: SEJOURS })
  const d = { ...plein, nuits: plein.nuits.filter(n => n.date >= '2026-12-23') }
  const b = await monter({ ecran: async () => d })
  const nuit = await ouvrirNoel(b)
  for (const date of ['2026-12-21', '2026-12-22']) {
    const c = nuit(date)
    assert.ok(c && c.classList.contains('yfe-jour--vide'), `${date} : la fixture, un jour hors période`)
    const l = ligneC(c)
    assert.ok(l, `${date} : pas de ligne C`)
    assert.ok(l.classList.contains('yfe-sejour--comp-hors'))
    assert.equal(l.getAttribute('title'), null, 'rien à dire au survol')
    assert.equal(l.querySelector('.yfe-sejour__prix'), null)
    assert.doesNotMatch(c.getAttribute('aria-label'), /comparables/)
  }
  assert.ok(ligneC(nuit('2026-12-21')).querySelector('.yfe-sejour__an'), 'le lundi hors période garde la lettre')
  const semaines = b.$$('.yfe-ev--ouvert .yfe-cal__semaine')
  assert.ok(semaines.length >= 2, 'la fixture : des semaines rendues')
  for (const semaine of semaines) {
    const hauteurs = [...semaine.querySelectorAll('[data-nuit]')].map(c => c.querySelectorAll('.yfe-pile > .yfe-sejour').length)
    assert.equal(new Set(hauteurs).size, 1, `une semaine aux piles inégales : ${hauteurs.join(',')}`)
  }
  // Couche éteinte : la ligne vide part aussi, partout.
  const b2 = await monter({ ecran: async () => ({ ...d, couches: { eteintes: ['comparables'], lisibles: true } }) })
  await ouvrirNoel(b2)
  assert.equal(b2.$$('.yfe-ev--ouvert .yfe-sejour--comp').length, 0)
})

test('LE TEST QUI COMPTE : dans la case, la médiane et la part indisponible ; au survol, la phrase entière', async () => {
  const d = await reponse()
  const b = await monter({ ecran: async () => d })
  const nuit = await ouvrirNoel(b)
  const n = nuitsCalculees(d).find(x => nuit(x.date))
  const l = ligneC(nuit(n.date))
  assert.ok(l, 'pas de ligne C')
  // 5 indisponibles sur 8 mesurés : 63 %.
  assert.equal(l.querySelector('.yfe-sejour__prix').textContent, '128 € · 63 %')
  const titre = l.getAttribute('title')
  assert.match(titre, /^Mes 8 comparables · prix médian affiché 128 € \(95 €–160 €\) · 63 % indisponibles \(réservées, fermées ou bloquées par un séjour minimum\)/)
  assert.match(titre, /relevé le 5 novembre$/)
})

test('LE TEST QUI COMPTE : le verdict à ±8 % du prix de la nuit — et pas de verdict sans prix', async () => {
  const d0 = await reponseEcran()
  const [a, bb, c] = nuitsCalculees(d0).filter(n => n.date >= '2026-12-19' && n.date <= '2027-01-03')
  assert.ok(a && bb && c, 'la fixture : trois nuits calculées dans Noël')
  // Médiane 20 % au-dessus du prix : moins cher ; 20 % en dessous : plus cher ;
  // 5 % au-dessus : dans le marché (sous le seuil de 8 %).
  const mediane = { [a.date]: Math.round(a.prix * 1.2), [bb.date]: Math.round(bb.prix * 0.8), [c.date]: Math.round(c.prix * 1.05) }
  const d = await reponse({ f: n => (mediane[n.date] ? COMP({ mediane: mediane[n.date], min: 50, max: 300 }) : COMP()) })
  const b = await monter({ ecran: async () => d })
  const nuit = await ouvrirNoel(b)
  assert.match(ligneC(nuit(a.date)).getAttribute('title'), /vous êtes moins cher/)
  assert.match(ligneC(nuit(bb.date)).getAttribute('title'), /vous êtes plus cher/)
  assert.match(ligneC(nuit(c.date)).getAttribute('title'), /vous êtes dans le marché/)
  // ⚠ LES BORNES (review de l'étape 3, constat 2) : l'écart se rapporte à la
  // MÉDIANE, et ±8 % pile reste « dans le marché ». 92 € contre 100 € fait
  // −8 % de la médiane (dans le marché) mais −8,7 % du prix (moins cher).
  const [p1, p2, p3, p4] = nuitsCalculees(d0).filter(n => n.date >= '2026-12-19' && n.date <= '2027-01-03' && ![a.date, bb.date, c.date].includes(n.date))
  assert.ok(p4, 'la fixture : quatre nuits de plus dans Noël')
  const bornes = { [p1.date]: 92, [p2.date]: 108, [p3.date]: 91, [p4.date]: 109 }
  const db = await reponse({ f: () => COMP({ mediane: 100, min: 50, max: 300 }) })
  const dBornes = { ...db, nuits: db.nuits.map(n => (bornes[n.date] ? { ...n, prix: bornes[n.date] } : n)) }
  const b3 = await monter({ ecran: async () => dBornes })
  const nuit3 = await ouvrirNoel(b3)
  assert.match(ligneC(nuit3(p1.date)).getAttribute('title'), /vous êtes dans le marché/, '−8 % pile')
  assert.match(ligneC(nuit3(p2.date)).getAttribute('title'), /vous êtes dans le marché/, '+8 % pile')
  assert.match(ligneC(nuit3(p3.date)).getAttribute('title'), /vous êtes moins cher/, '−9 %')
  assert.match(ligneC(nuit3(p4.date)).getAttribute('title'), /vous êtes plus cher/, '+9 %')
  // ⚠ PRIX DE LA NUIT INCONNU : pas de verdict, jamais deviné (C3).
  const sansPrix = { ...d, nuits: d.nuits.map(n => (n.date === a.date ? { ...n, prix: null } : n)) }
  const b2 = await monter({ ecran: async () => sansPrix })
  const nuit2 = await ouvrirNoel(b2)
  const t = ligneC(nuit2(a.date)).getAttribute('title')
  assert.doesNotMatch(t, /vous êtes/)
  assert.match(t, /^Mes 8 comparables · prix médian affiché/)
})

test('LE TEST QUI COMPTE : le verdict compare le PRIX EN VENTE — le ✎ s’il existe ; ✎ illisibles, pas de verdict', async () => {
  // Décision de Thierry du 17 décembre 2026 : moteur 140 €, ✎ 180 €, médiane
  // 175 € — le voyageur voit 180 €, la nuit est dans le marché.
  const d0 = await reponseEcran()
  const [a, bb] = nuitsCalculees(d0).filter(n => n.date >= '2026-12-19' && n.date <= '2027-01-03')
  assert.ok(a && bb, 'la fixture : deux nuits calculées dans Noël')
  const db = await reponse({ f: () => COMP({ mediane: 175, min: 100, max: 300 }) })
  const d = { ...db, nuits: db.nuits.map(n => (n.date === a.date ? { ...n, prix: 140, prix_hote: 180 } : n.date === bb.date ? { ...n, prix: 140 } : n)) }
  const b = await monter({ ecran: async () => d })
  const nuit = await ouvrirNoel(b)
  assert.match(ligneC(nuit(a.date)).getAttribute('title'), /vous êtes dans le marché/, 'le ✎ est le prix en vente')
  assert.match(ligneC(nuit(bb.date)).getAttribute('title'), /vous êtes moins cher/, 'sans ✎, le prix du moteur')
  const b2 = await monter({ ecran: async () => ({ ...d, prix_hote_illisibles: true }) })
  const nuit2 = await ouvrirNoel(b2)
  for (const x of [a, bb]) {
    const t = ligneC(nuit2(x.date)).getAttribute('title')
    assert.match(t, /^Mes 8 comparables · prix médian affiché/)
    assert.doesNotMatch(t, /vous êtes/, `${x.date} : un ✎ peut exister, le prix en vente est inconnu`)
  }
})

test('LE TEST QUI COMPTE : médiane absente — la part seule, et le survol dit pourquoi', async () => {
  const d = await reponse({ f: () => COMP({ mediane: null, min: null, max: null, avec_prix: 2, motif: 'moins_de_3_comparables' }) })
  const b = await monter({ ecran: async () => d })
  const nuit = await ouvrirNoel(b)
  const l = ligneC(nuit(nuitsCalculees(d).find(x => nuit(x.date)).date))
  assert.equal(l.querySelector('.yfe-sejour__prix').textContent, '63 %')
  assert.match(l.getAttribute('title'), /pas de prix médian : moins de 3 prix relevés/)
  assert.doesNotMatch(l.getAttribute('title'), /vous êtes/)
})

test('LE TEST QUI COMPTE : nuit non couverte (C4) — ligne vide, survol « pas encore relevée »', async () => {
  const d = await reponse({ f: n => (n.date === '2026-12-24' ? null : COMP()) })
  const b = await monter({ ecran: async () => d })
  const nuit = await ouvrirNoel(b)
  const l = ligneC(nuit('2026-12-24'))
  assert.ok(l, 'la ligne reste, vide, pour que les cases s’alignent')
  assert.equal(l.querySelector('.yfe-sejour__prix'), null)
  assert.equal(l.getAttribute('title'), 'Mes comparables : cette nuit n’est pas encore relevée')
  // Des comparables choisis mais encore aucun relevé : pareil sur toutes les nuits.
  const d2 = await reponse({ f: () => null, choisis: 5, releve: null })
  const b2 = await monter({ ecran: async () => d2 })
  const nuit2 = await ouvrirNoel(b2)
  assert.ok(b2.$$('.yfe-ev--ouvert .yfe-sejour--comp').every(x => x.classList.contains('yfe-sejour--comp-non_releve')))
  assert.ok(nuit2('2026-12-24'))
  assert.match(b2.$('.yfe-couche--comp').textContent, /Mes comparables \(5\) · pas encore relevé/)
})

test('LE TEST QUI COMPTE : aucun comparable choisi — pas de ligne, pas de pastille, le renvoi vers « Choisir vos comparables »', async () => {
  const d = await reponse({ f: () => COMP(), choisis: 0, releve: { releve_le: '2026-11-05', comparables: 8 } })
  const b = await monter({ ecran: async () => d })
  await ouvrirNoel(b)
  assert.equal(b.$$('.yfe-ev--ouvert .yfe-sejour--comp').length, 0, '0 choisi passe avant un relevé restant')
  assert.equal(b.$('.yfe-couche--comp'), null)
  const a = b.$$('.yfe-ev--ouvert .yfe-couches a').find(x => x.textContent === 'Choisir vos comparables')
  assert.ok(a, 'pas de renvoi')
  assert.equal(a.getAttribute('href'), '/apps/yield/comparables?bien=' + d.bien)
})

test('LE TEST QUI COMPTE : des champs ABSENTS ne valent pas 0 — rien, ni ligne ni renvoi', async () => {
  // Une réponse d'avant le lot, gardée en cache, ou un écran sans nuits.
  const d = await reponse({ sans: true })
  const b = await monter({ ecran: async () => d })
  await ouvrirNoel(b)
  assert.equal(b.$$('.yfe-ev--ouvert .yfe-sejour--comp').length, 0)
  assert.equal(b.$('.yfe-couche--comp'), null)
  assert.ok(!b.$$('.yfe-ev--ouvert a').some(x => x.textContent === 'Choisir vos comparables'),
    'un hôte qui a des comparables serait envoyé les choisir')
})

test('LE TEST QUI COMPTE : lecture en panne — pas de ligne, pas de pastille, et la page le dit', async () => {
  const d = await reponse({ indisponibles: true })
  const b = await monter({ ecran: async () => d })
  await ouvrirNoel(b)
  assert.equal(b.$$('.yfe-ev--ouvert .yfe-sejour--comp').length, 0)
  assert.equal(b.$('.yfe-couche--comp'), null)
  assert.match(b.$('.yfe-ev--ouvert .yfe-couches').textContent, /Vos comparables n’ont pas pu être lus/)
  assert.ok(!b.$$('.yfe-ev--ouvert a').some(x => x.textContent === 'Choisir vos comparables'))
})

test('LE TEST QUI COMPTE : la pastille « Mes comparables (8) · relevé le 5 nov. » éteint et rallume la ligne, et le choix part au serveur', async () => {
  const d = await reponse()
  const puts = []
  const b = await monter({ ecran: async () => d, couchesEcriture: async (corps) => { puts.push(corps); return { status: 200, corps: { couches: { eteintes: corps.couches.eteintes, lisibles: true } } } } })
  await ouvrirNoel(b)
  const p = b.$('.yfe-couche--comp')
  assert.ok(p)
  assert.equal(p.textContent, 'Mes comparables (8) · relevé le 5 nov.')
  assert.equal(p.getAttribute('aria-pressed'), 'true', 'allumée par défaut')
  const avant = b.$$('.yfe-ev--ouvert .yfe-sejour--comp').length
  assert.ok(avant > 0)
  await b.cliquer(p)
  assert.equal(b.$$('.yfe-ev--ouvert .yfe-sejour--comp').length, 0)
  assert.equal(b.$('.yfe-couche--comp').getAttribute('aria-pressed'), 'false')
  assert.deepEqual(puts.at(-1), { couches: { eteintes: ['comparables'] } })
  // Les années passées ne bougent pas.
  assert.ok(b.$$('.yfe-ev--ouvert .yfe-sejour--a1, .yfe-ev--ouvert .yfe-sejour--a0').length > 0)
  await b.cliquer(b.$('.yfe-couche--comp'))
  assert.equal(b.$$('.yfe-ev--ouvert .yfe-sejour--comp').length, avant)
})

test('LE TEST QUI COMPTE : un relevé de plus de 45 jours se signale avec sa date ; pas avant', async () => {
  // `aujourdhui` du banc : 2026-11-09.
  const vieux = await reponse({ releve: { releve_le: '2026-09-20', comparables: 8 } })   // 50 jours
  const b = await monter({ ecran: async () => vieux })
  await ouvrirNoel(b)
  assert.match(b.$('.yfe-ev--ouvert .yfe-couches').textContent, /relevés le 20 septembre, il y a plus de 45 jours/)
  const pile = await reponse({ releve: { releve_le: '2026-09-25', comparables: 8 } })     // 45 jours : pas encore
  const b2 = await monter({ ecran: async () => pile })
  await ouvrirNoel(b2)
  assert.doesNotMatch(b2.$('.yfe-ev--ouvert .yfe-couches').textContent, /plus de 45 jours/)
  const juste = await reponse({ releve: { releve_le: '2026-09-24', comparables: 8 } })    // 46 jours : la borne
  const b3 = await monter({ ecran: async () => juste })
  await ouvrirNoel(b3)
  assert.match(b3.$('.yfe-ev--ouvert .yfe-couches').textContent, /relevés le 24 septembre, il y a plus de 45 jours/)
})

test('LE TEST QUI COMPTE (téléphone) : la nuit touchée dit les comparables en mots — pas de survol au doigt', async () => {
  const d = await reponse()
  const b = await monter({ ecran: async () => d })
  const nuit = await ouvrirNoel(b)
  const n = nuitsCalculees(d).find(x => nuit(x.date))
  await b.cliquer(nuit(n.date))
  const detail = b.$('.yfe-ev--ouvert .yfe-detail')
  assert.ok(detail)
  assert.match(detail.textContent, /Mes 8 comparables · prix médian affiché 128 €/)
  // Et le lecteur d'écran l'entend dans le nom de la case.
  assert.match(nuit(n.date).getAttribute('aria-label'), /Mes 8 comparables/)
})

test('LE TEST QUI COMPTE : peint depuis le cache (sans séjours), la ligne C reste — ce n’est pas une réservation', async () => {
  const d = await reponse()
  const { pourLeCache } = await import(path.join(RACINE, 'shared/yield-evenements-rendu.js'))
  const cache = pourLeCache(d)
  assert.equal(cache.sejours, undefined)
  assert.ok(cache.nuits.some(n => n.comparables && n.comparables.mediane === 128), 'le cache garde les comparables')
  // On regarde l'écran AU MOMENT de l'appel réseau : seule la peinture depuis
  // le cache existe alors.
  let vu = null
  await monter({
    cache,
    ecran: async (url, w) => {
      const barre = [...w.document.querySelectorAll('.yfe-barre')].find(x => x.dataset.ouvrir.startsWith(NOEL + '|'))
      assert.ok(barre, 'le cache n’a pas été peint')
      barre.dispatchEvent(new w.MouseEvent('click', { bubbles: true }))
      for (let i = 0; i < 3; i++) await new Promise(r => setTimeout(r, 0))
      vu = [...w.document.querySelectorAll('.yfe-ev--ouvert .yfe-pile > .yfe-sejour')].map(l => [...l.classList])
      return d
    }
  })
  assert.ok(vu && vu.length > 0, 'aucune ligne peinte depuis le cache')
  assert.ok(vu.every(c => c.includes('yfe-sejour--comp')), 'sans séjours, la pile ne porte que la ligne C')
})

test('la ligne C est GRISE, jamais une couleur de niveau ; la lettre C seulement le lundi', async () => {
  const css = lire('shared/yield-evenements.css')
  const regle = css.match(/\.yfe-sejour--comp \{([^}]*)\}/)
  assert.ok(regle, 'pas de règle pour la ligne C')
  assert.match(regle[1], /background: var\(--surface-2\)/)
  assert.doesNotMatch(css.match(/\.yfe-sejour--comp[^{]*\{[^}]*\}/g).join(' '), /--niv|--sejour/, 'une couleur de niveau ou de séjour sur la ligne C')
  const d = await reponse()
  const b = await monter({ ecran: async () => d })
  await ouvrirNoel(b)
  for (const c of b.$$('.yfe-ev--ouvert [data-nuit]')) {
    const l = ligneC(c)
    if (!l) continue
    const lundi = new Date(`${c.dataset.nuit}T00:00:00Z`).getUTCDay() === 1
    assert.equal(!!l.querySelector('.yfe-sejour__an'), lundi, c.dataset.nuit)
  }
})
