// tests/book-page-deux-mois.test.js
// Spec : docs/specs/spec-moteur-reservation.md §9 — KB : docs/kb/moteur-reservation.md §16
//
// Decision de Thierry du 6 decembre 2026 : la page de reservation n'affiche plus
// les douze mois a la suite, mais le mois en cours et le suivant, avec « ‹ » et
// « › » pour se deplacer d'un mois.
//
// Ce que ces tests gardent, et pourquoi chacun :
// - deux mois rendus, pas un de plus : c'est la demande ;
// - les deux bouts bornes : une ancre hors liste afficherait un mois seul, ou
//   aucun, sans erreur — et le voyageur conclurait que tout est pris ;
// - l'affichage ne glisse pas apres un clic quand la liste des mois raccourcit
//   (constat 2 de la review du 6 decembre 2026) ;
// - les dates choisies survivent au changement de mois : un sejour qui commence
//   fin janvier et finit debut fevrier doit pouvoir se choisir ;
// - le mois de `depart_max`, qui n'apparait que pendant le choix du depart, est
//   atteignable — sinon la derniere nuit de la fenetre redevient inreservable.
//
// Meme methode que book-page-selection.test.js : le <script> de la page est
// evalue tel quel dans un contexte VM. Seul le DOM change : ici, le conteneur
// du calendrier est UN element stable, pour qu'on puisse lire ce qui y est rendu.

const test = require('node:test')
const assert = require('node:assert')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')

const html = fs.readFileSync(path.join(__dirname, '..', 'pages', 'book.html'), 'utf8')
const source = html.match(/<script>\n([\s\S]*?)<\/script>/)[1]

// ─── DOM minimal ────────────────────────────────────────────────────────────
function faireElement (tag) {
  const el = {
    tag, className: '', type: '', disabled: false, title: '',
    dataset: {}, hidden: false, textContent: '', enfants: [],
    attributs: {}, focusee: false,
    setAttribute (k, v) { this.attributs[k] = v },
    getAttribute (k) { return this.attributs[k] },
    appendChild (e) { this.enfants.push(e); return e },
    querySelectorAll () { return [] },
    focus () { this.focusee = true }
  }
  // `innerHTML = ''` vide le conteneur, comme dans un vrai navigateur.
  let interne = ''
  Object.defineProperty(el, 'innerHTML', {
    get () { return interne },
    set (v) { interne = v; if (v === '') el.enfants = [] }
  })
  return el
}

function contexte () {
  const parId = {}
  const ctx = {
    document: {
      createElement: faireElement,
      getElementById: (id) => (parId[id] = parId[id] || faireElement('div')),
      documentElement: {},
      addEventListener: () => {},
      querySelectorAll: () => []
    },
    navigator: { languages: ['fr-FR'], language: 'fr-FR' },
    location: { pathname: '/book/' + 'a'.repeat(43), search: '' },
    URLSearchParams,
    Intl,
    fetch: async () => ({ ok: false, status: 500 }),
    console
  }
  vm.createContext(ctx)
  vm.runInContext(source, ctx)
  ctx.calendrier = () => parId.calendrier
  return ctx
}

const jour = (debut, n) => {
  const d = new Date(debut + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n)
  return d.toISOString().slice(0, 10)
}

// Une fenetre de `nuits` nuits a partir de `debut`, comme la rend book-public.
function poser (ctx, { debut, nuits, fermees = [] }) {
  const parDate = {}
  for (let i = 0; i < nuits; i++) {
    const iso = jour(debut, i)
    parDate[iso] = { date: iso, prix: 80, disponible: !fermees.includes(iso) }
  }
  ctx.parDate = parDate
  ctx.nuits = Object.values(parDate)
  ctx.departMax = jour(debut, nuits)
  ctx.arrivee = null
  ctx.depart = null
  ctx.bien = { nom: 'Test', devise: 'EUR', capacite: 2 }
  ctx.premierMois = null
  ctx.rendreCalendrier()
}

// Ce que le voyageur voit : les titres des mois rendus, et la barre « ‹ › ».
const moisRendus = (ctx) => ctx.calendrier().enfants
  .filter(e => e.className === 'mois')
  .map(e => e.enfants[0].textContent)
const barre = (ctx) => ctx.calendrier().enfants.find(e => e.className === 'nav-mois') || null
const precedent = (ctx) => barre(ctx).enfants[0]
const suivant = (ctx) => barre(ctx).enfants[1]
// Avance jusqu'au dernier mois. BORNEE : si « › » ne se desactivait jamais, une
// boucle `while` ne finirait pas — le test doit rougir, pas pendre.
function jusquAuBout (ctx) {
  for (let i = 0; i < 30 && !suivant(ctx).disabled; i++) suivant(ctx).onclick()
}
// Les cases d'un mois rendu, par date ISO.
function caseRendue (ctx, iso) {
  const titre = ctx.t.mois[Number(iso.slice(5, 7)) - 1] + ' ' + iso.slice(0, 4)
  const bloc = ctx.calendrier().enfants.find(e => e.className === 'mois' && e.enfants[0].textContent === titre)
  if (!bloc) return null
  const cases = bloc.enfants[1].enfants.filter(c => c.className && c.className.indexOf('jour') === 0 && c.innerHTML)
  return cases.find(c => c.innerHTML.indexOf('>' + Number(iso.slice(8, 10)) + '<') !== -1) || null
}

// ─── Deux mois, pas douze ───────────────────────────────────────────────────
test('une fenetre de douze mois ne rend que les DEUX premiers', () => {
  const ctx = contexte()
  poser(ctx, { debut: '2026-12-03', nuits: 365 })
  assert.deepStrictEqual(moisRendus(ctx), ['décembre 2026', 'janvier 2027'])
})

test('au premier rendu, « ‹ » est inactif et « › » actif', () => {
  const ctx = contexte()
  poser(ctx, { debut: '2026-12-03', nuits: 365 })
  assert.strictEqual(precedent(ctx).disabled, true)
  assert.strictEqual(suivant(ctx).disabled, false)
  assert.strictEqual(precedent(ctx).textContent, '‹')
  assert.strictEqual(suivant(ctx).textContent, '›')
})

test('« › » avance d un mois, « ‹ » revient d un mois', () => {
  const ctx = contexte()
  poser(ctx, { debut: '2026-12-03', nuits: 365 })
  suivant(ctx).onclick()
  assert.deepStrictEqual(moisRendus(ctx), ['janvier 2027', 'février 2027'])
  assert.strictEqual(precedent(ctx).disabled, false)
  precedent(ctx).onclick()
  assert.deepStrictEqual(moisRendus(ctx), ['décembre 2026', 'janvier 2027'])
})

test('au dernier mois, « › » est inactif et le calendrier n est jamais vide', () => {
  const ctx = contexte()
  poser(ctx, { debut: '2026-12-03', nuits: 365 })
  // Douze mois de fenetre + le reliquat de decembre 2027 : treize mois rendus
  // au plus, donc onze pas au plus. On en tente vingt.
  for (let i = 0; i < 20; i++) if (!suivant(ctx).disabled) suivant(ctx).onclick()
  assert.strictEqual(suivant(ctx).disabled, true)
  assert.deepStrictEqual(moisRendus(ctx), ['novembre 2027', 'décembre 2027'])
})

test('une ancre posee au-dela de la fenetre est ramenee au dernier couple de mois', () => {
  const ctx = contexte()
  poser(ctx, { debut: '2026-12-03', nuits: 365 })
  ctx.premierMois = '2031-01'
  ctx.rendreCalendrier()
  assert.strictEqual(moisRendus(ctx).length, 2)
  assert.deepStrictEqual(moisRendus(ctx), ['novembre 2027', 'décembre 2027'])
})

test('deux mois ou moins : aucune barre de navigation', () => {
  const ctx = contexte()
  poser(ctx, { debut: '2026-12-03', nuits: 40 })
  assert.deepStrictEqual(moisRendus(ctx), ['décembre 2026', 'janvier 2027'])
  assert.strictEqual(barre(ctx), null)
})

// ─── Les dates choisies survivent au changement de mois ─────────────────────
test('une arrivee choisie reste choisie quand on change de mois', () => {
  const ctx = contexte()
  poser(ctx, { debut: '2026-12-03', nuits: 365 })
  ctx.choisir('2027-01-30')
  suivant(ctx).onclick()
  suivant(ctx).onclick()
  assert.strictEqual(ctx.arrivee, '2027-01-30')
  assert.strictEqual(ctx.depart, null)
  assert.deepStrictEqual(moisRendus(ctx), ['février 2027', 'mars 2027'])
})

test('un sejour se choisit a cheval sur deux pages de mois', () => {
  const ctx = contexte()
  poser(ctx, { debut: '2026-12-03', nuits: 365 })
  ctx.choisir('2027-01-30')
  suivant(ctx).onclick()
  suivant(ctx).onclick()   // fevrier et mars
  const cible = caseRendue(ctx, '2027-02-02')
  assert.ok(cible, 'le 2 fevrier doit etre rendu')
  assert.strictEqual(cible.disabled, false)
  cible.onclick()
  assert.strictEqual(ctx.arrivee, '2027-01-30')
  assert.strictEqual(ctx.depart, '2027-02-02')
  // Et le calendrier reste ou le voyageur l'a laisse.
  assert.deepStrictEqual(moisRendus(ctx), ['février 2027', 'mars 2027'])
})

// ─── Le mois de depart_max ──────────────────────────────────────────────────
test('le mois de depart_max est atteignable pendant le choix du depart', () => {
  const ctx = contexte()
  // Fenetre du 3 decembre au 31 mars : depart_max = 1er avril, mois sans nuit.
  poser(ctx, { debut: '2026-12-03', nuits: 119 })
  assert.strictEqual(ctx.departMax, '2027-04-01')
  ctx.choisir('2027-03-30')
  jusquAuBout(ctx)
  assert.deepStrictEqual(moisRendus(ctx), ['mars 2027', 'avril 2027'])
  const premierAvril = caseRendue(ctx, '2027-04-01')
  assert.ok(premierAvril && !premierAvril.disabled, 'le 1er avril doit etre un depart cliquable')
})

test('le mois de depart_max apparait et disparait SANS faire glisser l affichage', () => {
  const ctx = contexte()
  // Scenario de la review du 6 decembre 2026 : une fenetre chargee le 1er du
  // mois finit le dernier jour d'un mois, donc depart_max ouvre un mois de plus.
  // Le 25 novembre est ferme : une arrivee avant lui ne peut pas partir au-dela.
  poser(ctx, { debut: '2026-12-01', nuits: 365, fermees: ['2027-11-25'] })
  assert.strictEqual(ctx.departMax, '2027-12-01')
  jusquAuBout(ctx)
  assert.deepStrictEqual(moisRendus(ctx), ['octobre 2027', 'novembre 2027'])
  // Arrivee le 27 novembre : decembre s'ajoute a la liste ; l'affichage reste
  // en place, et « › » s'allume pour l'atteindre.
  caseRendue(ctx, '2027-11-27').onclick()
  assert.deepStrictEqual(moisRendus(ctx), ['octobre 2027', 'novembre 2027'])
  assert.strictEqual(suivant(ctx).disabled, false)
  suivant(ctx).onclick()
  assert.deepStrictEqual(moisRendus(ctx), ['novembre 2027', 'décembre 2027'])
  // Nouvelle arrivee le 20 novembre, dans le mois du HAUT : decembre sort de la
  // liste. Novembre reste en tete, seul — il ne redescend pas sous octobre.
  caseRendue(ctx, '2027-11-20').onclick()
  assert.strictEqual(ctx.arrivee, '2027-11-20')
  assert.strictEqual(ctx.limiteDepart, '2027-11-25')
  assert.deepStrictEqual(moisRendus(ctx), ['novembre 2027'])
  assert.strictEqual(suivant(ctx).disabled, true)
  assert.strictEqual(precedent(ctx).disabled, false)
  precedent(ctx).onclick()
  assert.deepStrictEqual(moisRendus(ctx), ['octobre 2027', 'novembre 2027'])
})

test('changer de mois ne relance AUCUN devis', async () => {
  const ctx = contexte()
  poser(ctx, { debut: '2026-12-03', nuits: 365 })
  let appels = 0
  ctx.fetch = async () => { appels++; return { ok: false, status: 500 } }
  ctx.jeton = 'a'.repeat(43)
  ctx.choisir('2026-12-20')
  ctx.choisir('2026-12-23')   // arrivee + depart : UN devis demande
  await new Promise(r => setImmediate(r))
  assert.strictEqual(appels, 1)
  suivant(ctx).onclick()
  suivant(ctx).onclick()
  precedent(ctx).onclick()
  await new Promise(r => setImmediate(r))
  assert.strictEqual(appels, 1, 'une fleche ne doit jamais interroger le serveur')
  assert.strictEqual(ctx.arrivee, '2026-12-20')
  assert.strictEqual(ctx.depart, '2026-12-23')
})

// ─── Accessibilite et langues ───────────────────────────────────────────────
test('les fleches portent un libelle accessible, dans les trois langues', () => {
  for (const code of ['fr', 'es', 'en']) {
    const ctx = contexte()
    poser(ctx, { debut: '2026-12-03', nuits: 365 })
    ctx.appliquerLangue(code)
    assert.ok(ctx.T[code].mois_precedent && ctx.T[code].mois_suivant, code)
    assert.strictEqual(precedent(ctx).getAttribute('aria-label'), ctx.T[code].mois_precedent)
    assert.strictEqual(suivant(ctx).getAttribute('aria-label'), ctx.T[code].mois_suivant)
    assert.strictEqual(suivant(ctx).type, 'button')
  }
})

test('changer de langue garde les mois affiches', () => {
  const ctx = contexte()
  poser(ctx, { debut: '2026-12-03', nuits: 365 })
  suivant(ctx).onclick()
  suivant(ctx).onclick()
  ctx.appliquerLangue('es')
  assert.deepStrictEqual(moisRendus(ctx), ['febrero 2027', 'marzo 2027'])
})

test('apres « › », la main revient au bouton « › » du nouveau rendu', () => {
  const ctx = contexte()
  poser(ctx, { debut: '2026-12-03', nuits: 365 })
  suivant(ctx).onclick()
  assert.strictEqual(suivant(ctx).focusee, true)
})


test('au bout, la main passe a l autre fleche au lieu de se perdre', () => {
  const ctx = contexte()
  poser(ctx, { debut: '2026-12-03', nuits: 365 })
  jusquAuBout(ctx)
  assert.strictEqual(suivant(ctx).disabled, true)
  assert.strictEqual(precedent(ctx).focusee, true)
})

test('apres une fleche, les mois affiches sont annonces au lecteur d ecran', () => {
  const ctx = contexte()
  poser(ctx, { debut: '2026-12-03', nuits: 365 })
  suivant(ctx).onclick()
  assert.strictEqual(ctx.document.getElementById('mois-annonce').textContent, 'janvier 2027 – février 2027')
})
