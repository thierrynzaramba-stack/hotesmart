// tests/pwa-menage-hote-dom.test.js
// LE MÉNAGE DE L'HÔTE SUR LA PAGE DE LA PRESTATAIRE, DANS UN VRAI DOM
// (docs/specs/spec-menage-sans-reservation.md §3.8). Même harnais que
// tests/pwa-xss-fiche : le vrai script de la page, et la MÊME projection que
// `/api/menages-public` — un ménage de l'hôte y arrive sous la forme d'une
// réservation SANS donnée de séjour, avec `origine`, `type` et `libelle`.

const test = require('node:test')
const assert = require('node:assert')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')
const { JSDOM } = require('jsdom')

const FICHIER = path.join(__dirname, '..', 'apps', 'menages', 'public.html')

// ⚠ DATES RELATIVES, jamais figées : la page lit l'horloge (règle du dépôt).
const brut = new Date()
const AUJ = new Date(Date.UTC(brut.getFullYear(), brut.getMonth(), brut.getDate(), 12))
const iso = d => d.toISOString().slice(0, 10)
const dans = n => iso(new Date(AUJ.getTime() + n * 86400000))

// Les charges d'essai : un élément détectable (l'<img> suffit, pas besoin que
// `onerror` tire — jsdom ne charge pas les ressources, c'est la PRÉSENCE de
// l'élément qui prouve que le HTML a été interprété) et une balise <script>.
const NOM_PIEGE = '<img src=x onerror="window.__xss=1">Mallory'
// Multi-lignes : la consigne garde ses retours a la ligne (poses en <br>
// APRES l'echappement, dans la fiche comme dans le fil — revue de def72c0).
const CONSIGNE_PIEGEE = '<script>window.__xss2=1</script>clés sous le pot\npoubelles le mardi'

function monter ({ bookings = [], comments = [], events = [], menages = [], done = [] } = {}) {
  const html = fs.readFileSync(FICHIER, 'utf8')
  const m = /<script type="module">([\s\S]*?)<\/script>/.exec(html)
  assert.ok(m, 'le script de la page est introuvable')

  let src = m[1]
    .replace(/^\s*import .*$/gm, '')
    .replace(/^\s*initErrorHandler\(\)\s*$/gm, '')
  // Même accroche que tests/pwa-mes-jours-dom.test.js : on ATTEND le
  // chargement du démarrage au lieu de courir contre lui.
  const AVANT_BOOT = 'chargerDisponibilites().catch('
  assert.ok(src.includes(AVANT_BOOT), 'le chargement du calendrier au démarrage est introuvable')
  src = src.replace(AVANT_BOOT, 'globalThis.__pret = chargerDisponibilites().catch(')
  src += `
    globalThis.__p = {
      seed () { currentToken = 'jeton-test'; dispoCharge = false },
      charger: () => loadData('jeton-test', { silencieux: true }),
      // La fiche d'un ménage passé s'ouvre depuis la feuille du jour : on
      // l'ouvre ici par le MÊME objet que la page lui passerait.
      ouvrir (id) {
        const m = tousMesMenagesEnrichis().find(x => x.id === id)
        if (m) openModal(m)
        return !!m
      }
    }
  `

  const dom = new JSDOM(html, { url: 'https://hotesmart.vercel.app/apps/menages/public?token=jeton-test',
                                runScripts: 'outside-only' })
  const w = dom.window
  w.alert = () => {}
  // ⚠ LA RELECTURE TOUTES LES 5 MINUTES (spec-menages-relecture-auto.md) pose un
  // `setInterval` : celui de jsdom garde le processus vivant, et le fichier ne
  // finissait plus. Ce banc ne l'éprouve pas — `tests/pwa-presta-relecture-auto.test.js`
  // le fait — donc il n'arme rien.
  w.setInterval = () => 0
  w.matchMedia = q => ({ matches: /max-width/.test(q), media: q,
                         addEventListener () {}, removeEventListener () {},
                         addListener () {}, removeListener () {}, onchange: null })
  Object.defineProperty(w.navigator, 'onLine', { value: true, configurable: true })
  Object.defineProperty(w.document, 'visibilityState', { value: 'visible', configurable: true })

  // Le double du serveur : la MÊME projection que `/api/menages-public`,
  // réduite aux champs que ces tests consomment.
  w.fetch = async () => ({ ok: true, status: 200, json: async () => ({
    autorise: true, modifiable: true, prenom: 'Régina',
    regles: [], exceptions: [], conges: [],
    bookings, a_prendre: null, label: 'Regina', property_ids: [],
    visibility_days: 30, comments, events, done, menages }) })

  vm.runInContext(src, dom.getInternalVMContext())
  return { w, t: w.__p }
}

const attendreBoot = async w => {
  for (let i = 0; i < 20000 && !w.__pret; i++) await new Promise(r => setImmediate(r))
  assert.ok(w.__pret, 'la page n\'a pas lancé la lecture du calendrier au démarrage')
  await w.__pret
}


const HOTE_ID = 'hote-5d0b9c1e-0000-4000-8000-000000000042'
const HOTE = (j, o = {}) => ({ id: HOTE_ID, propId: 'p1', propName: 'La bulle', arrival: null, departure: j,
  firstName: '', lastName: '', numAdult: null, numChild: null, status: 'confirmed',
  origine: 'hote', type: 'controle_qualite', libelle: 'Contrôle qualité', ...o })

test('la fiche d\'un ménage de l\'hôte dit ce qu\'il est — ni voyageur, ni arrivée, ni occupation', async () => {
  const j = dans(0)
  const { w, t } = monter({
    bookings: [HOTE(j)],
    comments: [{ booking_id: HOTE_ID, departure_date: j, comment: 'Vérifier le jacuzzi' }],
    menages: [{ booking_id: HOTE_ID, property_id: 'p1', departure_date: j, status: 'accepted', role: 'porteur' }]
  })
  t.seed(); await attendreBoot(w); await t.charger()
  const item = w.document.querySelector('.agenda-item[data-mien]')
  assert.ok(item, 'le ménage de l\'hôte est rendu sur sa page')
  item.dispatchEvent(new w.Event('click', { bubbles: true }))
  const corps = w.document.getElementById('modal-body').textContent
  assert.ok(corps.includes('Contrôle qualité'), 'le type est dit')
  assert.ok(corps.includes('Ajouté par votre hôte'), 'l\'origine est dite')
  for (const absent of ['Voyageur', 'Adultes', 'Enfants', 'Arrivée']) {
    assert.ok(!corps.includes(absent), `« ${absent} » laisserait chercher une réservation qui n'existe pas`)
  }
  assert.ok(w.document.getElementById('modal-note').textContent.includes('Vérifier le jacuzzi'),
    'la consigne de l\'hôte est lue comme une note')
})

test('TÉMOIN : la fiche d\'un ménage de réservation garde le voyageur et l\'arrivée', async () => {
  const j = dans(0)
  const { w, t } = monter({
    bookings: [{ id: 'b1', propId: 'p1', propName: 'La bulle', departure: j, arrival: dans(-2),
                 firstName: 'Alice', numAdult: 2 }],
    menages: [{ booking_id: 'b1', property_id: 'p1', departure_date: j, status: 'accepted', role: 'porteur' }]
  })
  t.seed(); await attendreBoot(w); await t.charger()
  w.document.querySelector('.agenda-item[data-mien]').dispatchEvent(new w.Event('click', { bubbles: true }))
  const corps = w.document.getElementById('modal-body').textContent
  assert.ok(corps.includes('Voyageur') && corps.includes('Alice') && corps.includes('Arrivée'))
})

test('un ménage de l\'hôte FAIT plus tard ne rend pas « obsolète » le ménage de départ d\'avant', async () => {
  // Un contrôle ne dit pas que le ménage de départ a été fait : la fiche
  // annoncerait « Obsolète » et le ferait passer pour inutile.
  const avant = dans(0), apres = dans(1)
  const monte = (origine) => {
    const autre = origine === 'hote' ? HOTE_ID : 'b2'
    return monter({
      bookings: [{ id: 'b1', propId: 'p1', propName: 'La bulle', departure: avant, arrival: dans(-3), firstName: 'Alice' },
                 origine === 'hote' ? HOTE(apres)
                   : { id: 'b2', propId: 'p1', propName: 'La bulle', departure: apres, arrival: dans(5), firstName: 'Bob' }],
      menages: [{ booking_id: 'b1', property_id: 'p1', departure_date: avant, status: 'accepted', role: 'porteur' },
                { booking_id: autre, property_id: 'p1', departure_date: apres, status: 'accepted', role: 'porteur' }],
      done: [{ booking_id: autre, departure_date: apres }]
    })
  }
  const ficheObsolete = async (ctx) => {
    ctx.t.seed(); await attendreBoot(ctx.w); await ctx.t.charger()
    const item = ctx.w.document.querySelector(`.agenda-item[data-mien="b1-${avant}"]`)
    assert.ok(item, 'le ménage de départ est rendu')
    item.dispatchEvent(new ctx.w.Event('click', { bubbles: true }))
    return ctx.w.document.getElementById('modal').textContent.includes('Obsolète')
  }
  assert.strictEqual(await ficheObsolete(monte('hote')), false, 'un contrôle fait ne rend rien obsolète')
  assert.strictEqual(await ficheObsolete(monte('resa')), true,
    'TÉMOIN : un ménage de réservation fait plus tard rend toujours l\'ancien obsolète')
})

test('un CONTRÔLE QUALITÉ d\'hier, voyageur arrivé aujourd\'hui : « Marquer fait » reste possible', async () => {
  // Review 1 du lot, constat 1. La règle « un voyageur suivant est arrivé, le
  // ménage n'a plus d'objet » grisait le bouton du contrôle — dont le code
  // d'accès de ce voyageur, justement, attend le « fait ».
  const hier = dans(-1)
  const monte = (hote) => monter({
    bookings: [hote ? HOTE(hier) : { id: 'b0', propId: 'p1', propName: 'La bulle', departure: hier, arrival: dans(-4), firstName: 'Zoé' },
               { id: 'b2', propId: 'p1', propName: 'La bulle', departure: dans(3), arrival: dans(0), firstName: 'Bob' }],
    menages: [{ booking_id: hote ? HOTE_ID : 'b0', property_id: 'p1', departure_date: hier, status: 'accepted', role: 'porteur' },
              { booking_id: 'b2', property_id: 'p1', departure_date: dans(3), status: 'accepted', role: 'porteur' }]
  })
  const fiche = async (ctx, id) => {
    ctx.t.seed(); await attendreBoot(ctx.w); await ctx.t.charger()
    assert.ok(ctx.t.ouvrir(`${id}-${hier}`), 'le ménage d\'hier est connu de la page')
    return ctx.w.document.getElementById('modal').textContent
  }
  assert.ok(!(await fiche(monte(true), HOTE_ID)).includes('Obsolète'), 'le contrôle reste à faire')
  assert.ok((await fiche(monte(false), 'b0')).includes('Obsolète'),
    'TÉMOIN : un ménage de départ dont le voyageur suivant est arrivé reste « obsolète »')
})
