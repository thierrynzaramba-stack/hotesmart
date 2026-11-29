// tests/yf-frise-lisible.test.js — LA FRISE LISIBLE (spec-yf-ecran-evenements.md §18).
//
// Constat mesuré en production le 29 novembre 2026 (La bulle, 1 066 px) :
// 27 barres sur 34 faisaient 13 px et n'écrivaient qu'une ou deux lettres de
// leur nom, mai empilait cinq couloirs (férié, pont et week-end en trois
// barres), et « nov. 2026 » s'écrivait sur « déc. ». Décision de Thierry du
// même jour : « regrouper + pastilles ».
//
// ⚠ LES DONNÉES SONT CELLES DE LA VRAIE ASSEMBLÉE (tests/outils/banc-evenements.js),
// dont la fenêtre porte les mêmes fériés que la production.
// ⚠ DATES FIGÉES : la fenêtre est celle que l'assemblée reçoit, et le rendu ne
// lit pas l'horloge.

process.env.SUPABASE_URL = process.env.SUPABASE_URL || 'http://localhost:54321'
process.env.SUPABASE_SERVICE_KEY = process.env.SUPABASE_SERVICE_KEY || 'test-key'

const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { reponseEcran, monter } = require('./outils/banc-evenements')

const RACINE = path.join(__dirname, '..')
const RENDU = path.join(RACINE, 'shared/yield-evenements-rendu.js')
const t = (k, v = {}) => `${k}${Object.keys(v).length ? JSON.stringify(v) : ''}`
const fmt = { t, money: n => `${n} €`, date: (d, o) => new Date(d).toLocaleDateString('fr-FR', o), francais: true }

// Les barres d'un HTML de frise : texte, classes, position, largeur (en %).
function barresDuHtml (html) {
  return [...html.matchAll(/<button type="button" class="([^"]*yfe-barre[^"]*)" data-ouvrir="([^"]*)" aria-expanded="(true|false)" style="inset-inline-start:([\d.]+)%;width:([\d.]+)%;top:(\d+)px" title="([^"]*)" aria-label="[^"]*">([^<]*)<\/button>/g)]
    .map(([, classes, id, ouverte, gauche, largeur, top, titre, texte]) => ({ classes, id, ouverte: ouverte === 'true', gauche: +gauche, largeur: +largeur, top: +top, titre, texte }))
}
const moisDuHtml = html => [...html.matchAll(/<span class="yfe-frise__mois" style="inset-inline-start:([\d.]+)%">([^<]*)<\/span>/g)]
  .map(([, gauche, texte]) => ({ gauche: +gauche, texte }))

test('LE TEST QUI COMPTE (§18.1, point 2) : aucune barre n’écrit un nom qui ne tient pas — le nom entier, ou le chiffre du niveau', async () => {
  const r = await import(RENDU)
  const banc = await reponseEcran()
  // Les vacances d'été (deux mois) : la production les porte, le banc non. À
  // 320 px elles font une cinquantaine de pixels, et « Été » y tient — ce
  // n'est donc pas « tout devient pastille » (review du 29 novembre 2026).
  const ete = { cle: "vacances_zone_du_bien:été", type: 'vacances_zone', famille: 'officiel', nom: "Vacances d'Été", actif: true, debut: '2027-07-03', fin: '2027-08-31', nuits: [] }
  for (let j = ete.debut; j <= ete.fin; j = new Date(Date.parse(j + 'T00:00:00Z') + 864e5).toISOString().slice(0, 10)) ete.nuits.push(j)
  const d = { ...banc, evenements: [...banc.evenements, ete] }
  const idx = r.indexerNuits(d.nuits)
  for (const L of [1066, 760, 320]) {
    const barres = barresDuHtml(r.rendreFrise(d, idx, null, fmt, { largeur: L }))
    assert.ok(barres.length > 10, `${barres.length} barres à ${L} px`)
    let noms = 0
    for (const b of barres) {
      const px = b.largeur / 100 * L
      if (/^[1-5]$/.test(b.texte)) {
        assert.match(b.classes, /yfe-barre--chiffre/, `à ${L} px, « ${b.texte} » sans la classe du chiffre`)
        assert.match(b.classes, new RegExp(`yfe-niv--${b.texte}\\b`), `à ${L} px, le chiffre ${b.texte} n’est pas celui de la couleur`)
        assert.ok(b.titre.includes(`${b.texte} · yfe.niveau_${b.texte}`), `à ${L} px, l’infobulle ne dit pas le niveau ${b.texte}`)
        continue
      }
      noms++
      assert.doesNotMatch(b.classes, /yfe-barre--chiffre/)
      assert.ok(r.estimerLargeur(b.texte) + 12 <= px + 1e-9, `à ${L} px, « ${b.texte} » ne tient pas dans ${px.toFixed(1)} px`)
    }
    if (L === 1066) {
      // Mesuré en production : deux semaines de vacances font 47 px, et un nom
      // court y tient. C'est la maquette : « Noël », « Hiver ».
      const ecrits = barres.filter(b => !/^[1-5]$/.test(b.texte)).map(b => b.texte)
      assert.ok(ecrits.includes('Noël') && ecrits.includes('Hiver'), `noms écrits à 1 066 px : ${ecrits.join(', ')}`)
    }
    if (L === 320) {
      assert.ok(barres.some(b => b.texte === 'Été'), 'deux mois de vacances écrivent leur nom, même au téléphone')
      assert.ok(!barres.some(b => b.texte === 'Noël'), 'deux semaines n’y tiennent plus : chiffre')
    }
  }
})

test('LE TEST QUI COMPTE (§18.1, point 1) : le férié, son pont et son week-end prolongé font UNE barre ; la couleur est le plus haut niveau ; le clic ouvre le férié', async () => {
  const r = await import(RENDU)
  const d = await reponseEcran()
  const idx = r.indexerNuits(d.nuits)
  const { barres } = r.barresDeLaFrise(d.evenements, idx, d.fenetre, { largeur: 1066 })
  const de = cle => barres.filter(b => b.membres.some(m => m.cle === cle))
  const cles = b => b.membres.map(m => m.cle).sort()
  for (const [ferie, attendus] of [
    ['ferie:victoire_1945', ['ferie:victoire_1945', 'week_end_prolonge:victoire_1945']],
    ['ferie:ascension', ['ferie:ascension', 'pont:pont_ascension']],
    ['ferie:lundi_de_paques', ['ferie:lundi_de_paques', 'week_end_prolonge:lundi_de_paques']],
    ['ferie:fete_nationale', ['ferie:fete_nationale', 'pont:pont_fete_nationale', 'week_end_prolonge:fete_nationale']],
    ['ferie:armistice_1918', ['ferie:armistice_1918', 'pont:pont_armistice_1918', 'week_end_prolonge:armistice_1918']]
  ]) {
    const b = de(ferie)
    assert.equal(b.length, 1, `${ferie} : ${b.length} barres`)
    assert.deepEqual(cles(b[0]), attendus.sort())
    assert.equal(b[0].e.cle, ferie, `${ferie} : le clic doit ouvrir le férié, pas ${b[0].e.cle}`)
    let max = null
    for (const m of b[0].membres) {
      const n = r.resumeEvenement(m, idx).max
      if (n && (max === null || r.rangNiveau(n) > r.rangNiveau(max))) max = n
    }
    assert.equal(b[0].niveau, max, `${ferie} : couleur = le plus haut niveau de l’occasion`)
  }
  // Rien d'autre n'est regroupé : vacances, dates commerciales, dates de l'hôte.
  for (const b of barres) {
    if (b.membres.length > 1) assert.ok(b.membres.every(m => ['ferie', 'pont', 'week_end_prolonge'].includes(m.type)), cles(b).join(', '))
  }
  // Une date et une seule par barre : chaque événement pris en compte est couvert.
  const couverts = barres.flatMap(b => b.membres)
  assert.equal(couverts.length, d.evenements.filter(e => e.actif).length)
  assert.equal(new Set(couverts).size, couverts.length)
})

test('une occasion ne traverse pas l’année : le même férié un an plus tard fait sa propre barre ; le « pont » du calendrier scolaire garde la sienne', async () => {
  const r = await import(RENDU)
  const ev = (cle, type, debut, fin, nom) => ({ cle, type, debut, fin, nom, actif: true, nuits: [debut] })
  const evenements = [
    ev('ferie:armistice_1918', 'ferie', '2026-11-11', '2026-11-11', 'Armistice 1918'),
    ev('pont:pont_armistice_1918', 'pont', '2026-11-12', '2026-11-12', 'Armistice 1918'),
    ev('ferie:armistice_1918', 'ferie', '2027-11-11', '2027-11-11', 'Armistice 1918'),
    ev('week_end_prolonge:armistice_1918', 'week_end_prolonge', '2027-11-13', '2027-11-14', 'Armistice 1918'),
    ev('ferie:ascension', 'ferie', '2027-05-06', '2027-05-06', 'Ascension'),
    ev('pont:pont_ascension', 'pont', '2027-05-07', '2027-05-07', 'Ascension'),
    ev("vacances_zone_du_bien:pont_de_l'ascension", 'vacances_zone', '2027-05-07', '2027-05-07', "Pont de l'Ascension")
  ]
  const occ = r.occasionsDeLaFrise(evenements)
  assert.deepEqual(occ.map(o => o.membres.map(m => `${m.cle}@${m.debut}`)), [
    ['ferie:armistice_1918@2026-11-11', 'pont:pont_armistice_1918@2026-11-12'],
    ['ferie:ascension@2027-05-06', 'pont:pont_ascension@2027-05-07'],
    ["vacances_zone_du_bien:pont_de_l'ascension@2027-05-07"],
    ['ferie:armistice_1918@2027-11-11', 'week_end_prolonge:armistice_1918@2027-11-13']
  ])
  // Une date coupée (« ne plus en tenir compte ») ne rejoint aucune barre, et
  // la barre s'ancre sur ce qui reste.
  const sansFerie = r.occasionsDeLaFrise(evenements.map(e => (e.cle === 'ferie:ascension' ? { ...e, actif: false } : e)))
  const asc = sansFerie.find(o => o.membres.some(m => m.cle === 'pont:pont_ascension'))
  assert.deepEqual(asc.membres.map(m => m.cle), ['pont:pont_ascension'])
  assert.equal(asc.ancre.cle, 'pont:pont_ascension')
})

test('LE TEST QUI COMPTE : la barre d’une occasion dit TOUS ses membres ; elle se dit ouverte pour son férié, et se marque pour un autre membre', async () => {
  const r = await import(RENDU)
  const d = await reponseEcran()
  const idx = r.indexerNuits(d.nuits)
  const ferie = d.evenements.find(e => e.cle === 'ferie:victoire_1945')
  const wep = d.evenements.find(e => e.cle === 'week_end_prolonge:victoire_1945')
  const trouver = html => barresDuHtml(html).filter(b => b.id === r.idEvenement(ferie))
  const fermee = trouver(r.rendreFrise(d, idx, null, fmt, { largeur: 1066 }))
  assert.equal(fermee.length, 1)
  assert.ok(fermee[0].titre.startsWith('8 mai, Week-end du 8 mai · '), fermee[0].titre)
  assert.equal(fermee[0].ouverte, false)
  assert.doesNotMatch(fermee[0].classes, /yfe-barre--membre-ouvert/)
  // Ouvert depuis SA carte de la liste, le week-end MARQUE la barre de son
  // férié — mais `aria-expanded` ne dit que ce que le bouton ouvre, le férié :
  // l'activer pour « replier » ouvrirait le férié (review du 29 novembre 2026).
  const parWep = trouver(r.rendreFrise(d, idx, r.idEvenement(wep), fmt, { largeur: 1066 }))[0]
  assert.equal(parWep.ouverte, false)
  assert.match(parWep.classes, /yfe-barre--membre-ouvert/)
  const parFerie = trouver(r.rendreFrise(d, idx, r.idEvenement(ferie), fmt, { largeur: 1066 }))[0]
  assert.equal(parFerie.ouverte, true)
  assert.doesNotMatch(parFerie.classes, /yfe-barre--membre-ouvert/)
  // La liste, elle, garde une carte par date (§12).
  const liste = r.rendreListe(d, idx, { filtre: 'tous', ouvert: null }, fmt, x => x)
  for (const e of [ferie, wep]) assert.ok(liste.includes(`data-ev="${r.idEvenement(e)}"`), `${e.cle} doit garder sa carte`)
})

test('LE TEST QUI COMPTE (§18.1, point 4) : les couloirs se tiennent en PIXELS — une pastille occupe sa largeur dessinée, et mai tient sur trois couloirs', async () => {
  const r = await import(RENDU)
  const d = await reponseEcran()
  const idx = r.indexerNuits(d.nuits)
  for (const L of [1066, 320]) {
    const { barres, couloirs } = r.barresDeLaFrise(d.evenements, idx, d.fenetre, { largeur: L })
    const parCouloir = new Map()
    for (const b of barres) {
      assert.ok(b.largeurPx >= r.PASTILLE_PX - 1e-9, `${b.e.cle} : ${b.largeurPx} px à ${L} px`)
      const l = parCouloir.get(b.couloir) || []
      const g = b.gauche / 100 * L
      // Rien ne sort de la frise, pas même la dernière pastille (la Toussaint).
      assert.ok(g >= -1e-9 && g + b.largeurPx <= L + 1e-6, `à ${L} px, ${b.e.cle} sort de la frise (${g.toFixed(1)} + ${b.largeurPx.toFixed(1)})`)
      for (const x of l) {
        const gx = x.gauche / 100 * L
        assert.ok(g >= gx + x.largeurPx + 2 - 1e-6 || gx >= g + b.largeurPx + 2 - 1e-6, `à ${L} px, ${b.e.cle} touche ${x.e.cle}`)
      }
      l.push(b); parCouloir.set(b.couloir, l)
    }
    if (L === 1066) assert.ok(couloirs <= 3, `${couloirs} couloirs à 1 066 px (5 en production avant ce lot)`)
    // Mai, la saison des ponts : trois couloirs au plus, à toutes les largeurs
    // d'ordinateur (décembre, plus dense, est mesuré dans la spec §18.3).
    if (L === 1066) {
      const mai = barres.filter(b => b.membres.some(m => m.debut.startsWith('2027-05')))
      assert.ok(Math.max(...mai.map(b => b.couloir)) <= 2, `mai : ${mai.map(b => b.couloir).join(', ')}`)
    }
  }
})

test('LE TEST QUI COMPTE (§18.1, point 5) : les noms des mois ne se chevauchent jamais ; un mois partiel trop court se tait ; l’année est écrite', async () => {
  const r = await import(RENDU)
  // La fenêtre de la production le 29 novembre 2026 : le premier mois fait
  // deux jours, et « nov. 2026 » s'écrivait sur « déc. ».
  const d = { fenetre: { debut: '2026-11-29', fin: '2027-11-29' }, evenements: [] }
  for (const L of [1066, 320]) {
    const mois = moisDuHtml(r.rendreFrise(d, new Map(), null, fmt, { largeur: L }))
    assert.ok(mois.length >= (L === 320 ? 4 : 12), `${mois.length} mois écrits à ${L} px`)
    assert.ok(!mois.some(m => /^nov\. 2026$/.test(m.texte)), `à ${L} px, le mois de deux jours s’écrit encore`)
    assert.match(mois[0].texte, /2026$/, 'le premier mois écrit porte l’année')
    // Le 13e mois porte le même nom que le premier : écrit, il porte l'année.
    if (/^nov\./.test(mois[mois.length - 1].texte)) assert.match(mois[mois.length - 1].texte, /2027$/, 'le 13e mois porte l’année')
    for (let i = 1; i < mois.length; i++) {
      const finPrecedente = mois[i - 1].gauche / 100 * L + 6 + r.estimerLargeur(mois[i - 1].texte, 'mois')
      assert.ok(mois[i].gauche / 100 * L >= finPrecedente + 8 - 1e-6, `à ${L} px, « ${mois[i].texte} » chevauche « ${mois[i - 1].texte} »`)
    }
    // Le premier mois écrit de 2027 porte son année.
    const premier2027 = mois.find(m => /janv|févr|mars|avr/.test(m.texte))
    assert.match(premier2027.texte, /2027$/)
  }
  assert.equal(moisDuHtml(r.rendreFrise(d, new Map(), null, fmt, { largeur: 1066 }))[0].texte, 'déc. 2026')
  // ⚠ UN MOIS PARTIEL QUI TIENT NE FAIT PAS TAIRE LE SUIVANT (review du
  // 29 novembre 2026) : un premier mois de 21 à 26 nuits écrivait son nom et
  // décembre disparaissait — trois jours par mois, la fenêtre glissant.
  for (const [debut, fin, attendu] of [['2026-11-05', '2027-11-05', 'déc.'], ['2027-03-08', '2028-03-08', 'avr.']]) {
    for (const L of [1066, 760]) {
      const ecrits = moisDuHtml(r.rendreFrise({ fenetre: { debut, fin }, evenements: [] }, new Map(), null, fmt, { largeur: L })).map(m => m.texte)
      assert.ok(ecrits.some(x => x.startsWith(attendu)), `fenêtre du ${debut} à ${L} px : ${ecrits.join(' | ')}`)
    }
  }
})

test('la feuille : plus de « un mois sur deux », le chiffre se centre, et la police d’une barre est écrite UNE fois pour elle et sa sonde', () => {
  const css = fs.readFileSync(path.join(RACINE, 'shared/yield-evenements.css'), 'utf8')
  assert.doesNotMatch(css, /\.yfe-frise__mois:nth-child/, 'la règle de place remplace le « un mois sur deux »')
  assert.match(css, /\.yfe-barre--chiffre\s*\{[^}]*justify-content:\s*center/, 'la barre est un conteneur flex (`.yfe-niv`) : seul justify-content centre')
  // La barre ouverte se voit : les barres portent `aria-expanded`, pas `aria-pressed`.
  assert.match(css, /\.yfe-barre\[aria-expanded="true"\],\s*\.yfe-barre--membre-ouvert\s*\{[^}]*outline/)
  assert.doesNotMatch(css, /\.yfe-barre\[aria-pressed/)
  assert.match(css, /\.yfe-barre,\s*\.yfe-frise__sonde--barre\s*\{[^}]*font-size/)
  assert.match(css, /\.yfe-frise__mois,\s*\.yfe-frise__sonde--mois\s*\{[^}]*font-size/)
  const barre = css.match(/\n\.yfe-barre\s*\{([^}]*)\}/)[1]
  assert.doesNotMatch(barre, /font-size/, 'une seconde police de la barre finirait par différer de celle de la sonde')
  // ⚠ La sonde n'est pas une barre : les tests (et les gestes) comptent `.yfe-barre`.
  const page = fs.readFileSync(path.join(RACINE, 'apps/yield/evenements.html'), 'utf8')
  assert.match(page, /className = `yfe-frise__sonde yfe-frise__sonde--\$\{g\}`/)
})

test('LE TEST QUI COMPTE (page) : la frise se dessine à sa largeur ; un changement de largeur repeint la FRISE SEULE, sans appel', async () => {
  const d = await reponseEcran()
  let largeur = 1066
  const b = await monter({
    ecran: async () => d,
    // Le DOM de test ne mesure rien : la frise reçoit la largeur qu'on lui donne.
    url: 'https://hs.test/apps/yield/evenements'
  })
  const w = b.w
  const vraie = w.HTMLElement.prototype.getBoundingClientRect
  w.HTMLElement.prototype.getBoundingClientRect = function () {
    const r = vraie.call(this)
    return this.matches('[data-bind="frise"]') ? { ...r, width: largeur, x: 0, left: 0, right: largeur } : r
  }
  w.dispatchEvent(new w.Event('resize'))
  await new Promise(res => setTimeout(res, 200))
  const lire = () => barresDuHtml(b.$('[data-bind="frise"]').innerHTML)
  assert.ok(lire().some(x => x.texte === 'Noël'), 'à 1 066 px, « Noël » s’écrit')
  // La sonde se vide après chaque mesure : elle n'élargit pas la page.
  assert.ok(b.$$('.yfe-frise__sonde').length >= 1)
  assert.ok(b.$$('.yfe-frise__sonde').every(x => x.textContent === ''), 'la sonde garde un nom')
  // Le focus clavier reste sur sa barre quand la frise se repeint.
  const noel = b.$$('[data-bind="frise"] [data-ouvrir]').find(x => x.textContent === 'Noël')
  noel.focus()
  const appels = b.journal.fetch.length
  const carte = b.$('[data-ev]')
  assert.ok(carte, 'la liste est peinte')
  largeur = 320
  w.dispatchEvent(new w.Event('resize'))
  w.dispatchEvent(new w.Event('resize'))
  await new Promise(res => setTimeout(res, 200))
  const etroites = lire()
  assert.ok(etroites.length > 10)
  const r = await import(RENDU)
  for (const x of etroites) {
    if (!/^[1-5]?$/.test(x.texte)) assert.ok(r.estimerLargeur(x.texte) + 12 <= x.largeur / 100 * 320 + 1e-9, `à 320 px, « ${x.texte} » ne tient pas`)
  }
  assert.ok(!etroites.some(x => x.texte === 'Noël'), 'à 320 px, deux semaines portent le chiffre')
  assert.equal(b.d.activeElement && b.d.activeElement.dataset.ouvrir, noel.dataset.ouvrir, 'le focus est resté sur la barre de Noël')
  assert.equal(b.journal.fetch.length, appels, 'un changement de largeur ne rappelle pas le serveur')
  assert.equal(carte.isConnected, true, 'la liste n’est pas repeinte pour une largeur')
})

test('LE TEST QUI COMPTE (page) : toucher la barre du 8 mai ouvre la carte du férié ; le week-end du 8 mai reste fermé, dans la liste', async () => {
  const d = await reponseEcran()
  const ferie = d.evenements.find(e => e.cle === 'ferie:victoire_1945')
  const wep = d.evenements.find(e => e.cle === 'week_end_prolonge:victoire_1945')
  const b = await monter({ ecran: async () => d })
  const idF = `${ferie.cle}|${ferie.debut}`
  const idW = `${wep.cle}|${wep.debut}`
  const barres = b.$$('[data-bind="frise"] [data-ouvrir]')
  assert.equal(barres.filter(x => x.dataset.ouvrir === idW).length, 0, 'le week-end n’a plus de barre à lui')
  await b.cliquer(barres.find(x => x.dataset.ouvrir === idF))
  assert.equal(b.$('.yfe-ev--ouvert').dataset.ev, idF)
  assert.ok(b.$$('[data-ev]').some(x => x.dataset.ev === idW), 'le week-end garde sa carte')
  assert.equal(b.$$('[data-bind="frise"] [data-ouvrir]').find(x => x.dataset.ouvrir === idF).getAttribute('aria-expanded'), 'true')
  // Ouvert depuis sa carte, le week-end MARQUE la barre de son férié, sans
  // la dire « développée » : la toucher ouvre le férié.
  await b.cliquer(b.$$('[data-ouvrir]').find(x => x.dataset.ouvrir === idW && !x.closest('[data-bind="frise"]')))
  assert.equal(b.$('.yfe-ev--ouvert').dataset.ev, idW)
  const barre = () => b.$$('[data-bind="frise"] [data-ouvrir]').find(x => x.dataset.ouvrir === idF)
  assert.equal(barre().getAttribute('aria-expanded'), 'false')
  assert.ok(barre().classList.contains('yfe-barre--membre-ouvert'))
  await b.cliquer(barre())
  assert.equal(b.$('.yfe-ev--ouvert').dataset.ev, idF, 'la barre ouvre ce qu’elle annonce : le férié')
})

test('LE TEST QUI COMPTE (page) : la page MESURE les noms avec sa sonde — une police plus large fait passer « Noël » au chiffre', async () => {
  const d = await reponseEcran()
  const b = await monter({ ecran: async () => d })
  const w = b.w
  const vraie = w.HTMLElement.prototype.getBoundingClientRect
  w.HTMLElement.prototype.getBoundingClientRect = function () {
    const r = vraie.call(this)
    if (this.matches('[data-bind="frise"]')) return { ...r, width: 1066 }
    // Une police imaginaire, trois fois plus large que l'estimation.
    if (this.matches('.yfe-frise__sonde')) return { ...r, width: this.textContent.length * 20 }
    return r
  }
  w.dispatchEvent(new w.Event('resize'))
  await new Promise(res => setTimeout(res, 200))
  const textes = barresDuHtml(b.$('[data-bind="frise"]').innerHTML).map(x => x.texte)
  assert.ok(textes.length > 10)
  assert.ok(!textes.includes('Noël'), `la mesure de la sonde n’est pas lue : ${textes.join(' ')}`)
})

test('le nom écrit dans une barre figure dans son nom accessible (WCAG 2.5.3) — « Hiver — autre zone » compris', async () => {
  const r = await import(RENDU)
  const fr = JSON.parse(fs.readFileSync(path.join(RACINE, 'shared/i18n/fr.json'), 'utf8'))
  const tFr = (k, v = {}) => String(fr[k] == null ? k : fr[k]).replace(/\{(\w+)\}/g, (m, x) => (v[x] == null ? m : v[x]))
  const fmtFr = { ...fmt, t: tFr }
  const banc = await reponseEcran()
  const autre = { cle: 'vacances_autre_zone:hiver', type: 'vacances_autre', famille: 'officiel', nom: "Vacances d'Hiver", actif: true, debut: '2027-02-06', fin: '2027-02-19', nuits: ['2027-02-06'] }
  const d = { ...banc, evenements: [...banc.evenements, autre] }
  // Assez large pour que les noms s'écrivent : c'est leur texte qu'on éprouve.
  const barres = barresDuHtml(r.rendreFrise(d, r.indexerNuits(d.nuits), null, fmtFr, { largeur: 6000 }))
  const ecrits = barres.filter(b => !/^[1-5]?$/.test(b.texte))
  assert.ok(ecrits.some(b => b.texte === 'Hiver — autre zone'), ecrits.map(b => b.texte).join(' | '))
  for (const b of ecrits) assert.ok(b.titre.includes(b.texte), `« ${b.texte} » absent de « ${b.titre} »`)
})
