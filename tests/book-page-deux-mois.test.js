// tests/book-page-deux-mois.test.js
// Spec : docs/specs/spec-moteur-reservation.md §9 — KB : docs/kb/moteur-reservation.md §15
//
// Decision de Thierry du 6 decembre 2026 : la page de reservation n'affiche plus
// les douze mois a la suite, mais le mois en cours et le suivant, avec « ‹ » et
// « › » pour se deplacer d'un mois.
//
// Ce que ces tests gardent, et pourquoi chacun :
// - deux mois rendus, pas un de plus : c'est la demande ;
// - les deux bouts bornes : un rang hors liste afficherait un calendrier VIDE,
//   sans erreur, et le voyageur conclurait que tout est pris ;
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
  ctx.premierMois = 0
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

test('un rang laisse trop loin est ramene au dernier couple de mois', () => {
  const ctx = contexte()
  poser(ctx, { debut: '2026-12-03', nuits: 365 })
  ctx.premierMois = 40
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

test('quand le mois de depart_max se referme, le calendrier ne reste pas vide', () => {
  const ctx = contexte()
  // Une nuit fermee le 15 janvier : une arrivee AVANT elle ne peut pas partir
  // au-dela, donc le mois d'avril (depart_max) n'a plus lieu d'etre rendu.
  poser(ctx, { debut: '2026-12-03', nuits: 119, fermees: ['2027-01-15'] })
  ctx.choisir('2027-03-30')
  jusquAuBout(ctx)
  assert.deepStrictEqual(moisRendus(ctx), ['mars 2027', 'avril 2027'])
  // Nouvelle arrivee avant la nuit fermee : avril disparait de la liste, et le
  // rang qui le montrait est ramene au dernier couple de mois qui existe.
  ctx.choisir('2026-12-10')
  assert.strictEqual(ctx.limiteDepart, '2027-01-15')
  assert.deepStrictEqual(moisRendus(ctx), ['février 2027', 'mars 2027'])
})

// ─── Accessibilite et langues ───────────────────────────────────────────────
test('les fleches portent un libelle accessible, dans les trois langues', () => {
  for (const code of ['fr', 'es', 'en']) {
    const ctx = contexte()
    poser(ctx, { debut: '2026-12-03', nuits: 365 })
    ctx.t = ctx.T[code]
    ctx.rendreCalendrier()
    assert.ok(ctx.T[code].mois_precedent && ctx.T[code].mois_suivant, code)
    assert.strictEqual(precedent(ctx).getAttribute('aria-label'), ctx.T[code].mois_precedent)
    assert.strictEqual(suivant(ctx).getAttribute('aria-label'), ctx.T[code].mois_suivant)
    assert.strictEqual(suivant(ctx).type, 'button')
  }
})

test('apres « › », la main revient au bouton « › » du nouveau rendu', () => {
  const ctx = contexte()
  poser(ctx, { debut: '2026-12-03', nuits: 365 })
  suivant(ctx).onclick()
  assert.strictEqual(suivant(ctx).focusee, true)
})
