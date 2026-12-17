// tests/prestataires-calendrier-dom.test.js
// LE CALENDRIER DES JOURS DE TRAVAIL, DANS UN VRAI DOM (lot 2b).
//
// ⚠ POURQUOI UN TEST DOM ET PAS UN TEST DE TEXTE. Le 15 septembre au matin, un
// sélecteur écrit en avril ramassait sept cases de trop et écrivait les jours de
// la semaine dans la liste des biens d'une prestataire. Aucun des 1400 tests ne
// pouvait le voir : ils lisaient le HTML comme du TEXTE. Ce calendrier est bien
// plus interactif que ce formulaire — clic, glissé, verrouillage, deux lignes
// A/B — et le juger sur son source serait répéter la même erreur en plus grand.
//
// ⚠ ON EXÉCUTE LE VRAI SCRIPT DE LA PAGE, pas une copie. Le recopier produirait
// un double qui reste vert pendant que la page est fausse.

const test = require('node:test')
const assert = require('node:assert')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')
const { JSDOM } = require('jsdom')
const { installerI18n } = require('./outils/i18n-banc')

const FICHIER = path.join(__dirname, '..', 'apps', 'menages', 'prestataires.html')
const PROFIL = 'p-regina'

// ⚠ UNE DATE FIGÉE SERAIT UNE DETTE DE PLUS (règle du dépôt : dates relatives si
// le test lit l'horloge). Le calendrier lit `new Date()` : on calcule donc tout
// par rapport à aujourd'hui, et ce fichier ne rougira pas tout seul dans un mois.
const auj = new Date()
const AUJ = new Date(Date.UTC(auj.getUTCFullYear(), auj.getUTCMonth(), auj.getUTCDate(), 12))
const iso = d => d.toISOString().slice(0, 10)
const dans = n => iso(new Date(AUJ.getTime() + n * 86400000))

function monterPage ({ regles = [], exceptions = [], conges = [], visibilite = null, profils = [],
                      refusVisibilite = null } = {}) {
  const html = fs.readFileSync(FICHIER, 'utf8')
  const m = /<script type="module">([\s\S]*?)<\/script>/.exec(html)
  assert.ok(m, 'le script module de la page est introuvable')

  let src = m[1]
    .replace(/^\s*import .*$/gm, '')
    .replace(/^\s*await exigerCompteProprePage\(.*$/gm, '')
    .replace(/^\s*initErrorHandler\(\)\s*$/gm, '')
    .replace(/^\s*init\(\)\s*$/gm, '')

  const appels = []
  const etat = { regles, exceptions, conges, visibilite }

  src += `
    globalThis.__c = {
      appels,
      seed () { currentSession = { access_token: 'jwt', user: { id: 'compte-1' } } },
      chargerDisponibilites, rechargerDispo, estLibre, congeDe, peindreMois,
      poserProfils (l) { prestatairesProfils = l },
      poserBiens (props, liens) { properties = props; liaisons = liens },
      etatDispo: () => dispo
    }
  `

  const dom = new JSDOM(html, { url: 'https://hotesmart.vercel.app/apps/menages/prestataires',
                                runScripts: 'outside-only' })
  const w = dom.window
  // La page compose ses textes par le moteur de traduction depuis le lot 2b
  // (dette 202) : le vrai moteur, en français, et le gabarit traduit.
  installerI18n(w, 'fr')
  w.I18n.apply(w.document)
  w.alert = () => {}
  w.appels = appels
  // ⚠ LE DOUBLE REJOUE LE CONTRAT DU SERVEUR, y compris ses EFFETS. Un stub qui
  // répondrait « ok » sans changer l'état rendrait tous les gestes indétectables :
  // on repeindrait toujours la même chose, et le test passerait sur du vide.
  w.fetch = async (url, opts) => {
    const corps = opts && opts.body ? JSON.parse(opts.body) : null
    appels.push({ url: String(url), corps })
    if (String(url).startsWith('/api/disponibilites')) {
      if (corps && corps.action === 'poserException') {
        etat.exceptions = etat.exceptions.filter(e => e.date !== corps.date)
          .concat([{ id: 'e' + appels.length, date: corps.date, available: corps.available, source: 'hote' }])
      }
      if (corps && corps.action === 'retirerException') {
        etat.exceptions = etat.exceptions.filter(e => e.id !== corps.id)
      }
      if (corps && corps.action === 'poserConge') {
        etat.conges = etat.conges.concat([{ id: 'c' + appels.length, debut: corps.debut,
                                            fin: corps.fin, motif: corps.motif, source: 'hote' }])
      }
      if (corps && corps.action === 'retirerConge') {
        etat.conges = etat.conges.filter(c => c.id !== corps.id)
      }
      if (corps && corps.action === 'retirerRegle') {
        etat.regles = etat.regles.filter(r => r.id !== corps.id)
      }
      if (corps && corps.action === 'poserRegle') {
        etat.regles = etat.regles.concat([{ id: 'r' + appels.length, label: 'règle', active: true,
          jours: corps.jours, cadence: corps.toutes_les_n_semaines, ancre: corps.depuis }])
      }
      if (corps && corps.action === 'reglerVisibilite') {
        if (refusVisibilite) {
          return { ok: false, status: refusVisibilite.status, json: async () => ({ error: refusVisibilite.error }) }
        }
        etat.visibilite = { par_bien: corps.par_bien, profils_vus: corps.profils_vus, regle_le: '2026-10-02T03:00:00Z',
                            regle_par: 'Thierry Nzaramba' }
        return { ok: true, status: 200, json: async () => ({ success: true, visibilite: etat.visibilite }) }
      }
      return { ok: true, status: 200, json: async () => ({
        regles: etat.regles, exceptions: etat.exceptions, conges: etat.conges,
        ...(etat.visibilite ? { visibilite: etat.visibilite } : {}),
        success: true }) }
    }
    return { ok: true, status: 200, json: async () => ({ properties: [], liaisons: [], prestataires: [] }) }
  }
  w.supabase = { from () { const c = { select: () => c, eq: () => c, update: () => c,
    order: () => Promise.resolve({ data: [], error: null }) }; return c } }

  vm.runInContext(src, dom.getInternalVMContext())
  return { w, t: w.__c, etat }
}

const cases = w => [...w.document.querySelectorAll('#dispo-months .dispo-case')]
  .filter(el => el.dataset.jour)
const caseDu = (w, j) => w.document.querySelector(`#dispo-months .dispo-case[data-jour="${j}"]`)

// ⚠ jsdom 26 N'IMPLÉMENTE PAS `PointerEvent`. La page écoute `pointerdown` /
// `pointerover` / `pointerup` — des types d'événements parfaitement supportés
// par les navigateurs, mais que le double DOM ne sait construire que sous forme
// d'`Event` générique. On dispatche donc l'événement par son TYPE, ce que la
// page écoute réellement ; elle ne lit de `PointerEvent` que `pointerId`, et
// seulement derrière une garde `if (el.setPointerCapture)`.
const pointe = (w, el, type) => el.dispatchEvent(new w.Event(type, { bubbles: true }))
const relacher = w => w.dispatchEvent(new w.Event('pointerup'))
const souffler = (ms = 40) => new Promise(r => setTimeout(r, ms))

// ─── Le calendrier existe, et il couvre un an ──────────────────────────────

test('deux mois affichés, et la navigation atteint un an devant', async () => {
  const { w, t } = monterPage()
  t.seed()
  await t.chargerDisponibilites(PROFIL)

  assert.ok(cases(w).length > 50, 'deux mois de jours sont peints')
  assert.strictEqual(w.document.getElementById('dispo-prec').disabled, true,
    'on ne remonte pas avant le mois courant')
  // On avance jusqu'au bout : la borne doit être atteignable, et s'arrêter.
  const suiv = w.document.getElementById('dispo-suiv')
  let pas = 0
  while (!suiv.disabled && pas < 40) { suiv.click(); pas++ }
  assert.strictEqual(pas, 11, 'onze pas pour couvrir douze mois, puis la borne')
  assert.match(w.document.getElementById('dispo-horizon').textContent, /jusqu/,
    'l\'horizon est annoncé, pas deviné')
})

test('sans aucune règle, tous les jours sont verts — et l\'écran DIT le piège', async () => {
  // ⚠ « Aucune règle = disponible » est la règle du moteur depuis le lot 3.1.
  // Tout décocher ne rend pas absente : ça rend disponible PARTOUT, l'inverse du
  // geste attendu. C'est l'avertissement le plus important de cet écran.
  const { w, t } = monterPage({ regles: [] })
  t.seed()
  await t.chargerDisponibilites(PROFIL)
  assert.strictEqual(cases(w).filter(c => c.classList.contains('off')).length, 0)
  assert.match(w.document.getElementById('dispo-hint').textContent, /TOUS les jours/)
})

// ─── Les congés VERROUILLENT — c'est ce que ce lot rend vrai ───────────────

test('un congé barre ses jours, les rend non cliquables, et le dit', async () => {
  const debut = dans(3), fin = dans(6)
  const { w, t } = monterPage({ conges: [{ id: 'c1', debut, fin, motif: 'Vacances', source: 'hote' }] })
  t.seed()
  await t.chargerDisponibilites(PROFIL)

  const dedans = caseDu(w, dans(4))
  assert.ok(dedans.classList.contains('conge'), 'le jour porte la marque du congé')
  assert.strictEqual(dedans.getAttribute('tabindex'), '-1', 'il sort du parcours clavier')
  assert.match(dedans.getAttribute('title'), /Vacances/, 'le motif est dit')
  assert.match(dedans.getAttribute('title'), /supprimez le congé/,
    'et le geste pour le libérer aussi — sans ça, l\'hôte cherche un bouton qui n\'existe pas')

  const dehors = caseDu(w, dans(8))
  assert.ok(!dehors.classList.contains('conge'))
})

test('cliquer un jour VERROUILLÉ n\'écrit rien', async () => {
  // ⚠ LE CAS DANGEREUX. Gratter un jour au milieu d'un congé laisserait une
  // plage qui dit une chose et un calendrier qui en montre une autre.
  const { w, t } = monterPage({ conges: [{ id: 'c1', debut: dans(3), fin: dans(6), source: 'hote' }] })
  t.seed()
  await t.chargerDisponibilites(PROFIL)
  const avant = t.appels.length
  const el = caseDu(w, dans(4))
  pointe(w, el, 'pointerdown')
  relacher(w)
  await souffler(10)
  assert.strictEqual(t.appels.length, avant, 'aucune requête n\'est partie')
})

test('la liste des congés distingue qui l\'a posé, et permet de le retirer', async () => {
  const { w, t } = monterPage({
    conges: [{ id: 'c1', debut: dans(3), fin: dans(6), motif: 'Vacances', source: 'prestataire' }] })
  t.seed()
  await t.chargerDisponibilites(PROFIL)
  const zone = w.document.getElementById('dispo-conges')
  assert.match(zone.textContent, /déclaré par elle/)
  const bouton = zone.querySelector('[data-conge]')
  assert.ok(bouton, 'un bouton de retrait existe')

  bouton.click()
  await souffler(20)
  const retrait = t.appels.find(a => a.corps && a.corps.action === 'retirerConge')
  assert.ok(retrait, 'le retrait part')
  assert.strictEqual(retrait.corps.id, 'c1')
  assert.ok(!caseDu(w, dans(4)).classList.contains('conge'), 'et le jour se libère')
})

// ─── Le clic et le glissé ──────────────────────────────────────────────────

test('cliquer un jour vert le passe en rouge, et pose une exception', async () => {
  const { w, t } = monterPage()
  t.seed()
  await t.chargerDisponibilites(PROFIL)
  const j = dans(2)
  assert.ok(!caseDu(w, j).classList.contains('off'), 'vert au départ')

  pointe(w, caseDu(w, j), 'pointerdown')
  relacher(w)
  await souffler(30)

  const pose = t.appels.find(a => a.corps && a.corps.action === 'poserException')
  assert.ok(pose, 'une exception est posée')
  assert.strictEqual(pose.corps.date, j)
  assert.strictEqual(pose.corps.available, false)
  assert.ok(caseDu(w, j).classList.contains('off'), 'et le jour devient rouge')
  assert.ok(caseDu(w, j).classList.contains('manuel'),
    'le point dit qu\'il est réglé à la main — sans lui, retirer la récurrence laisserait ' +
    'des jours inexplicables')
})

test('recliquer un jour réglé à la main le REND À LA RÉCURRENCE', async () => {
  // ⚠ Il ne bascule pas une troisième fois : l'exception est RETIRÉE, et le jour
  // reprend ce que la règle en dit. Sans ça, on empilerait des exceptions
  // redondantes que plus rien n'expliquerait.
  const j = dans(2)
  const { w, t } = monterPage({ exceptions: [{ id: 'e1', date: j, available: false, source: 'hote' }] })
  t.seed()
  await t.chargerDisponibilites(PROFIL)
  assert.ok(caseDu(w, j).classList.contains('off'))

  pointe(w, caseDu(w, j), 'pointerdown')
  relacher(w)
  await souffler(30)

  const retrait = t.appels.find(a => a.corps && a.corps.action === 'retirerException')
  assert.ok(retrait, 'l\'exception est retirée, pas inversée une seconde fois')
  assert.strictEqual(retrait.corps.id, 'e1')
  assert.ok(!caseDu(w, j).classList.contains('manuel'), 'le point disparaît avec elle')
})

test('un glissé bascule toute la plage dans le MÊME sens', async () => {
  // ⚠ Le sens est celui du PREMIER jour touché. Basculer chaque jour selon son
  // propre état donnerait un damier — l'inverse du geste « je pose trois jours
  // d'absence ».
  const { w, t } = monterPage({ exceptions: [{ id: 'e1', date: dans(3), available: false, source: 'hote' }] })
  t.seed()
  await t.chargerDisponibilites(PROFIL)

  pointe(w, caseDu(w, dans(2)), 'pointerdown')
  pointe(w, caseDu(w, dans(3)), 'pointerover')
  pointe(w, caseDu(w, dans(4)), 'pointerover')
  relacher(w)
  await souffler(60)

  for (const j of [dans(2), dans(3), dans(4)]) {
    assert.ok(caseDu(w, j).classList.contains('off'), `${j} doit être absent`)
  }
})

test('le passé ne se modifie pas', async () => {
  const { w, t } = monterPage()
  t.seed()
  await t.chargerDisponibilites(PROFIL)
  const hier = caseDu(w, dans(-1))
  if (!hier) return                       // le 1er du mois, hier n'est pas affiché
  assert.ok(hier.classList.contains('passe'))
  const avant = t.appels.length
  pointe(w, hier, 'pointerdown')
  relacher(w)
  await souffler(10)
  assert.strictEqual(t.appels.length, avant)
})

// ─── Semaine A / Semaine B ─────────────────────────────────────────────────

test('deux règles en quinzaine affichent DEUX lignes et les lettres A/B', async () => {
  const lundi = (() => { const d = new Date(AUJ); return iso(new Date(d.getTime() -
    ((d.getUTCDay() + 6) % 7) * 86400000)) })()
  const lundiB = iso(new Date(new Date(lundi + 'T12:00:00Z').getTime() + 7 * 86400000))
  const { w, t } = monterPage({ regles: [
    { id: 'rA', label: 'A', active: true, jours: [6, 0], cadence: 2, ancre: lundi },
    { id: 'rB', label: 'B', active: true, jours: [1, 2], cadence: 2, ancre: lundiB }
  ] })
  t.seed()
  await t.chargerDisponibilites(PROFIL)

  const tags = [...w.document.querySelectorAll('#dispo-recur .dispo-tag')].map(e => e.textContent.trim())
  assert.deepStrictEqual(tags, ['Semaine A', 'Semaine B'])
  assert.match(w.document.getElementById('dispo-recur').textContent, /Cette semaine est une/,
    'l\'ancrage est ÉCRIT — sans lui, « une semaine sur deux » ne désigne rien')

  const lettres = [...w.document.querySelectorAll('#dispo-months .dispo-sem')]
    .map(e => e.textContent.trim()).filter(Boolean)
  assert.ok(lettres.includes('A') && lettres.includes('B'),
    'la lettre est rappelée à gauche de chaque semaine, pas seulement dans le réglage')
})

test('« Une semaine sur deux… » dédouble la ligne et garde les jours', async () => {
  const { w, t } = monterPage({ regles: [
    { id: 'r1', label: 'simple', active: true, jours: [1, 3], cadence: 1, ancre: dans(0) } ] })
  t.seed()
  await t.chargerDisponibilites(PROFIL)
  assert.strictEqual(w.document.querySelectorAll('#dispo-recur .dispo-ligne-jours').length, 1)

  w.document.getElementById('btn-alt').click()
  await souffler(40)

  assert.strictEqual(w.document.querySelectorAll('#dispo-recur .dispo-ligne-jours').length, 2,
    'deux lignes après la bascule')
  const pose = t.appels.filter(a => a.corps && a.corps.action === 'poserRegle')
  assert.ok(pose.length >= 1)
  assert.strictEqual(pose[pose.length - 1].corps.toutes_les_n_semaines, 2)
  assert.deepStrictEqual(pose[pose.length - 1].corps.jours, [1, 3],
    'les jours de la semaine A sont conservés, pas réinventés')
})

test('AUCUNE chaîne RRULE ne transite par l\'écran, dans aucun sens', async () => {
  // ⚠ Décision gravée au §2 de la spec. L'écran envoie des jours et une cadence ;
  // le serveur produit le standard. Une RRULE acceptée depuis le client serait
  // une expression exécutée sur les données d'un autre compte.
  const { w, t } = monterPage({ regles: [
    { id: 'r1', label: 'simple', active: true, jours: [1], cadence: 1, ancre: dans(0) } ] })
  t.seed()
  await t.chargerDisponibilites(PROFIL)
  w.document.getElementById('btn-alt').click()
  await souffler(40)
  for (const a of t.appels) {
    assert.ok(!JSON.stringify(a.corps || {}).includes('RRULE'),
      'aucun corps ne doit porter de RRULE')
    assert.ok(!JSON.stringify(a.corps || {}).includes('DTSTART'))
  }
  assert.ok(!w.document.getElementById('dispo-recur').textContent.includes('FREQ='),
    'et rien n\'en affiche')
})

// ─── Les huit constats de la review, chacun avec son test ─────────────────

test('AUCUNE capture de pointeur — elle casserait le glissé dans un vrai navigateur', async () => {
  // ⚠ LE FAUX VERT QUE CE FICHIER DISAIT VOULOIR FERMER, ET QU'IL PORTAIT.
  // `setPointerCapture` retargette TOUS les événements suivants vers l'élément
  // capturant, `pointerover` compris : `e.target.closest()` rendrait toujours la
  // case de départ, et un glissé sur trois jours n'en basculerait qu'un. Le test
  // passait parce que jsdom n'implémente pas cette méthode. On l'interdit donc
  // par le source — c'est le seul endroit où un DOM ne peut pas nous aider.
  const src = fs.readFileSync(FICHIER, 'utf8')
  const vivants = src.split('\n').filter(l => l.includes('setPointerCapture') && !l.trim().startsWith('//'))
  assert.deepStrictEqual(vivants, [],
    'aucun appel vivant à setPointerCapture : il casserait le glissé en production')
})

test('le sens du glissé vient de l\'ANCRE, même en glissant vers le PASSÉ', async () => {
  // ⚠ LE CAS QUI RENVERSAIT LE GESTE. Mercredi déjà rouge, jeudi et vendredi
  // verts. L'hôte glisse de VENDREDI vers MERCREDI pour poser trois absences.
  // En prenant le sens sur la plus petite date — mercredi, rouge — les trois
  // jours passaient VERTS et l'absence du mercredi était effacée.
  const mer = dans(2), jeu = dans(3), ven = dans(4)
  const { w, t } = monterPage({ exceptions: [{ id: 'e1', date: mer, available: false, source: 'hote' }] })
  t.seed()
  await t.chargerDisponibilites(PROFIL)
  assert.ok(caseDu(w, mer).classList.contains('off'), 'mercredi part rouge')

  pointe(w, caseDu(w, ven), 'pointerdown')      // l'ancre est VENDREDI, qui est vert
  pointe(w, caseDu(w, jeu), 'pointerover')
  pointe(w, caseDu(w, mer), 'pointerover')
  relacher(w)
  await souffler(80)

  for (const j of [mer, jeu, ven]) {
    assert.ok(caseDu(w, j).classList.contains('off'),
      `${j} doit être absent : le geste partait d'un jour vert, il pose des absences`)
  }
})

test('le survol ne retient ni le passé ni un jour de congé', async () => {
  // Sans ces gardes, `cibleSel` étirait la sélection sur des jours que la boucle
  // ignore : l'hôte voyait un contour bien plus large que ce qui allait changer.
  const { w, t } = monterPage({ conges: [{ id: 'c1', debut: dans(5), fin: dans(7), source: 'hote' }] })
  t.seed()
  await t.chargerDisponibilites(PROFIL)
  pointe(w, caseDu(w, dans(2)), 'pointerdown')
  pointe(w, caseDu(w, dans(6)), 'pointerover')   // en plein congé
  const selectionnes = [...w.document.querySelectorAll('#dispo-months .dispo-case.sel')]
  assert.ok(!selectionnes.some(e => e.dataset.jour === dans(6)),
    'un jour de congé n\'entre pas dans la sélection')
  relacher(w)
  await souffler(40)
})

test('DEUX règles héritées fusionnent — aucun jour ne disparaît au premier clic', async () => {
  // ⚠ L'ancien écran posait autant de règles qu'on cliquait sur « Ajouter ».
  // N'en montrer qu'une faisait un écran qui se contredit — les cases disaient
  // lundi, le calendrier peignait aussi les samedis — puis le premier changement
  // retirait tout et ne reposait que la ligne affichée.
  const { w, t } = monterPage({ regles: [
    { id: 'r1', label: 'lundis', active: true, jours: [1], cadence: 1, ancre: dans(0) },
    { id: 'r2', label: 'samedis', active: true, jours: [6], cadence: 1, ancre: dans(0) }
  ] })
  t.seed()
  await t.chargerDisponibilites(PROFIL)
  const coches = [...w.document.querySelectorAll('#dispo-recur input[data-lot="A"]:checked')]
    .map(c => Number(c.value)).sort()
  assert.deepStrictEqual(coches, [1, 6],
    'les cases montrent l\'union — sinon elles contredisent le calendrier')
})

test('une règle qu\'on ne sait pas relire est DITE, et retirée au remplacement', async () => {
  // ⚠ Elle compte pour le moteur mais n'apparaît dans aucune case. Sans message,
  // l'écran affirmerait « aucune règle » sur quelqu'un qui en a une ; et sans
  // retrait, le « remplacement » serait une addition définitive.
  const { w, t } = monterPage({ regles: [
    { id: 'opaque', label: 'tous les jours', active: true, jours: null, cadence: null, ancre: null }
  ] })
  t.seed()
  await t.chargerDisponibilites(PROFIL)
  assert.match(w.document.getElementById('dispo-hint').textContent, /ne sait pas afficher/,
    'l\'écran dit qu\'une règle lui échappe')

  const c = w.document.querySelector('#dispo-recur input[data-lot="A"]')
  c.checked = true
  c.dispatchEvent(new w.Event('change', { bubbles: true }))
  await souffler(60)
  const retraits = t.appels.filter(a => a.corps && a.corps.action === 'retirerRegle')
  assert.ok(retraits.some(r => r.corps.id === 'opaque'),
    'la règle opaque est retirée comme les autres : un remplacement remplace')
})

test('« Une semaine sur deux… » fonctionne SANS aucun jour coché', async () => {
  // ⚠ C'est le parcours d'une prestataire qu'on vient de créer : aucune règle.
  // Le bouton ne posait rien, donc le mode n'était pas déduit, donc l'écran
  // repeignait une ligne simple — il paraissait mort.
  const { w, t } = monterPage({ regles: [] })
  t.seed()
  await t.chargerDisponibilites(PROFIL)
  w.document.getElementById('btn-alt').click()
  await souffler(60)
  assert.strictEqual(w.document.querySelectorAll('#dispo-recur .dispo-ligne-jours').length, 2,
    'les deux lignes apparaissent même sans règle préalable')
})

test('« Cette semaine est une semaine A » est vrai PAR CONSTRUCTION', async () => {
  // ⚠ La première version désignait A par l'ordre des ancrages : vider la ligne A
  // faisait remonter B, et la phrase changeait de lettre sans que personne ne
  // l'ait demandé. A est désormais, par définition, le lot qui couvre la semaine
  // en cours — la phrase devient une tautologie, donc toujours juste.
  const lundiProchain = (() => { const d = new Date(AUJ)
    const l = new Date(d.getTime() - ((d.getUTCDay() + 6) % 7) * 86400000)
    return iso(new Date(l.getTime() + 7 * 86400000)) })()
  // Une seule règle, ancrée sur la semaine SUIVANTE : elle ne couvre pas celle-ci.
  const { w, t } = monterPage({ regles: [
    { id: 'rB', label: 'B', active: true, jours: [1], cadence: 2, ancre: lundiProchain }
  ] })
  t.seed()
  await t.chargerDisponibilites(PROFIL)
  const txt = w.document.getElementById('dispo-recur').textContent
  assert.match(txt, /Cette semaine est une\s+semaine A/,
    'la phrase dit toujours A — c\'est la définition, pas une supposition')
  const coches = [...w.document.querySelectorAll('#dispo-recur input[data-lot="B"]:checked')]
  assert.strictEqual(coches.length, 1,
    'et la règle qui ne couvre pas cette semaine est bien sur la ligne B')
})

test('un échec du serveur PENDANT un glissé est dit, il n\'est pas avalé', async () => {
  const { w, t } = monterPage()
  t.seed()
  await t.chargerDisponibilites(PROFIL)
  let dits = []
  w.alert = m => dits.push(String(m))
  // Le serveur refuse la deuxième écriture.
  let n = 0
  const vrai = w.fetch
  w.fetch = async (url, opts) => {
    const corps = opts && opts.body ? JSON.parse(opts.body) : null
    if (corps && corps.action === 'poserException' && ++n === 2) {
      return { ok: false, status: 503, json: async () => ({ error: 'Service temporairement indisponible' }) }
    }
    return vrai(url, opts)
  }
  pointe(w, caseDu(w, dans(2)), 'pointerdown')
  pointe(w, caseDu(w, dans(3)), 'pointerover')
  pointe(w, caseDu(w, dans(4)), 'pointerover')
  relacher(w)
  await souffler(80)
  assert.ok(dits.length, 'l\'hôte est prévenu que la plage n\'est pas passée en entier')
})

// ─── Les sept constats de la passe de vérification ────────────────────────

test('une règle HEBDOMADAIRE survit au passage en A/B — elle vaut les deux semaines', async () => {
  // ⚠ LE CAS QUI PERDAIT DES JOURS. « Tous les lundis » (cadence 1, héritée) +
  // « samedi une semaine sur deux ». Ne garder que les cadences ≥ 2 affichait
  // deux lignes sans les lundis, pendant que le calendrier les peignait — puis
  // le premier clic retirait tout et ne reposait que les lots affichés.
  const lundi = (() => { const d = new Date(AUJ)
    return iso(new Date(d.getTime() - ((d.getUTCDay() + 6) % 7) * 86400000)) })()
  const { w, t } = monterPage({ regles: [
    { id: 'hebdo', label: 'lundis', active: true, jours: [1], cadence: 1, ancre: lundi },
    { id: 'quinz', label: 'samedis', active: true, jours: [6], cadence: 2, ancre: lundi }
  ] })
  t.seed()
  await t.chargerDisponibilites(PROFIL)

  const lot = k => [...w.document.querySelectorAll(`#dispo-recur input[data-lot="${k}"]:checked`)]
    .map(c => Number(c.value)).sort()
  assert.deepStrictEqual(lot('A'), [1, 6], 'la semaine A porte le lundi ET le samedi')
  assert.deepStrictEqual(lot('B'), [1], 'la semaine B garde le lundi — une règle hebdo vaut les deux')
})

test('une règle OPAQUE seule ne peint pas le calendrier en vert', async () => {
  // ⚠ « Une panne coupe, elle n'ouvre pas ». Si la seule règle active est d'un
  // format que l'écran ne sait pas relire, la traiter comme absente peignait
  // TOUT en vert — alors que le moteur ne la fait couvrir qu'un jour par mois :
  // elle est indisponible presque partout, et l'hôte lui confiait des ménages.
  const { w, t } = monterPage({ regles: [
    { id: 'opaque', label: 'mensuelle', active: true, jours: null, cadence: null, ancre: null }
  ] })
  t.seed()
  await t.chargerDisponibilites(PROFIL)
  const vertes = cases(w).filter(c => !c.classList.contains('off') && !c.classList.contains('conge'))
  assert.strictEqual(vertes.length, 0,
    'aucun jour n\'est annoncé disponible quand l\'écran ne sait pas lire la seule règle')
  assert.match(w.document.getElementById('dispo-hint').textContent, /ne sait pas afficher/)
})

test('ouvrir une AUTRE fiche annule la réponse de la précédente', async () => {
  // ⚠ `editPrestataire` n'attend pas le chargement. Ouvrir la fiche A puis vite
  // la fiche B faisait revenir la réponse de A APRÈS celle de B, et elle
  // s'écrivait dans l'objet de B : le calendrier de B montrait les congés de A,
  // et le clic suivant écrivait sur B un état calculé à partir de A.
  const { w, t } = monterPage({ conges: [{ id: 'cA', debut: dans(3), fin: dans(5), source: 'hote' }] })
  t.seed()
  const lente = t.chargerDisponibilites('profil-A')     // pas attendu, comme dans l'écran
  await t.chargerDisponibilites('profil-B')
  await lente
  await souffler(30)
  assert.strictEqual(t.etatDispo().profilId, 'profil-B',
    'la fiche affichée reste celle qu\'on a ouverte en dernier')
})

test('une cadence 3 n\'est pas peinte comme une quinzaine', async () => {
  // `poserRegle` accepte jusqu'à 4. Coder `% 2` en dur faisait montrer un rythme
  // que le moteur ne suit pas.
  const lundi = (() => { const d = new Date(AUJ)
    return iso(new Date(d.getTime() - ((d.getUTCDay() + 6) % 7) * 86400000)) })()
  const { w, t } = monterPage({ regles: [
    { id: 'r3', label: '3 sem', active: true, jours: [1], cadence: 3, ancre: lundi } ] })
  t.seed()
  await t.chargerDisponibilites(PROFIL)
  // Le lundi de cette semaine est couvert ; celui d'après deux semaines non.
  const lundiPlus14 = iso(new Date(new Date(lundi + 'T12:00:00Z').getTime() + 14 * 86400000))
  const c = caseDu(w, lundiPlus14)
  if (c) assert.ok(c.classList.contains('off'),
    'à cadence 3, la semaine +2 n\'est pas travaillée — une quinzaine dirait l\'inverse')
})

test('les jours répondent au CLAVIER, puisqu\'ils sont focalisables', async () => {
  // ⚠ Ils portaient `tabindex="0"` sans aucun gestionnaire : soixante cellules
  // traversables qui ne faisaient rien.
  const { w, t } = monterPage()
  t.seed()
  await t.chargerDisponibilites(PROFIL)
  const j = dans(2)
  const el = caseDu(w, j)
  assert.strictEqual(el.getAttribute('tabindex'), '0')
  el.dispatchEvent(new w.KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
  await souffler(40)
  assert.ok(t.appels.some(a => a.corps && a.corps.action === 'poserException' && a.corps.date === j),
    'Entrée bascule le jour, comme le clic')
})

test('les dates du congé se vident après la pose', async () => {
  // Les laisser en place avec un bouton actif invite au second clic — et la
  // table n'a volontairement aucune contrainte d'unicité.
  const { w, t } = monterPage()
  t.seed()
  await t.chargerDisponibilites(PROFIL)
  w.document.getElementById('conge-du').value = dans(3)
  w.document.getElementById('conge-au').value = dans(6)
  w.document.getElementById('btn-conge').click()
  await souffler(60)
  assert.strictEqual(w.document.getElementById('conge-du').value, '')
  assert.strictEqual(w.document.getElementById('conge-au').value, '')
})

// ─── CE QU'ELLE VOIT DES AUTRES (spec visibilité, 2 octobre 2026) ──────────

const PROFILS_COMPTE = [
  { id: PROFIL, prenom: 'Régina', actif: true },
  { id: 'p-lola', prenom: 'Lola', actif: true },
  { id: 'p-marc', prenom: 'Marc', actif: false },
  { id: 'p-zoe', prenom: 'Zoé', actif: true }
]
async function ficheVisibilite (opts = {}) {
  const { w, t, etat } = monterPage({ profils: PROFILS_COMPTE, ...opts })
  t.seed()
  t.poserProfils(PROFILS_COMPTE)
  await t.chargerDisponibilites(PROFIL)
  await souffler()
  return { w, t, etat }
}
const casesVis = w => [...w.document.querySelectorAll('#vis-profils input[data-vis]')]

test('par défaut, RIEN : tout est décoché, et l\'écran le dit en clair', async () => {
  const { w } = await ficheVisibilite()
  assert.strictEqual(w.document.getElementById('vis-par-bien').checked, false)
  assert.ok(casesVis(w).every(c => !c.checked))
  assert.match(w.document.getElementById('vis-etat').textContent, /ne voit que ses propres ménages/)
})

test('la liste propose les AUTRES prestataires actives — pas elle-même, pas une désactivée non cochée', async () => {
  const { w } = await ficheVisibilite()
  assert.deepStrictEqual(casesVis(w).map(c => c.dataset.vis), ['p-lola', 'p-zoe'])
})

test('une désactivée DÉJÀ désignée reste visible, pour pouvoir la décocher', async () => {
  const { w } = await ficheVisibilite({ visibilite: { par_bien: false, profils_vus: ['p-marc'], regle_le: null } })
  const marc = casesVis(w).find(c => c.dataset.vis === 'p-marc')
  assert.ok(marc && marc.checked)
  assert.match(w.document.getElementById('vis-profils').textContent, /désactivée/)
})

test('cocher écrit TOUT DE SUITE le réglage complet (les deux portées), puis le dit', async () => {
  const { w, t } = await ficheVisibilite()
  const lola = casesVis(w).find(c => c.dataset.vis === 'p-lola')
  lola.checked = true
  lola.dispatchEvent(new w.Event('change', { bubbles: true }))
  await souffler(60)
  const par = w.document.getElementById('vis-par-bien')
  par.checked = true
  par.dispatchEvent(new w.Event('change', { bubbles: true }))
  await souffler(60)
  const envois = t.appels.filter(a => a.corps && a.corps.action === 'reglerVisibilite')
  assert.strictEqual(envois.length, 2)
  assert.deepStrictEqual(envois[1].corps, { provider_id: PROFIL, action: 'reglerVisibilite',
                                            par_bien: true, profils_vus: ['p-lola'] })
  assert.match(w.document.getElementById('vis-etat').textContent, /les ménages de ses biens, et ceux de Lola/)
  assert.match(w.document.getElementById('vis-etat').textContent, /Réglé le/)
})

test('un REFUS du serveur remet les cases dans l\'état connu — elles ne mentent pas', async () => {
  const { w } = await ficheVisibilite({ refusVisibilite: { status: 403, error: 'Droits insuffisants' } })
  const par = w.document.getElementById('vis-par-bien')
  par.checked = true
  par.dispatchEvent(new w.Event('change', { bubbles: true }))
  await souffler(60)
  assert.strictEqual(par.checked, false, 'la case revient à ce que le serveur sait')
})

test('MOBILE : la carte a ses règles à 600 px (44 px par ligne, prestataires en colonne)', () => {
  const html = fs.readFileSync(FICHIER, 'utf8')
  const media = html.slice(html.indexOf('@media (max-width: 600px)'))
  assert.ok(html.includes('@media (max-width: 600px)'), 'un bloc mobile existe')
  assert.match(media.slice(0, 400), /\.vis-ligne \{ min-height: 44px/)
  assert.match(media.slice(0, 400), /\.vis-profils \{ flex-direction: column/)
})

test('sous « par bien », les biens dont elle reçoit les propositions sont rappelés', async () => {
  const { w, t } = monterPage({ profils: PROFILS_COMPTE })
  t.seed()
  t.poserProfils(PROFILS_COMPTE)
  t.poserBiens([{ id: '204cef81', name: 'Ofuro Futari' }, { id: '209413', name: 'La bulle' }],
               [{ property_id: '204cef81', provider_id: PROFIL, active: true },
                { property_id: '209413', provider_id: PROFIL, active: false }])
  await t.chargerDisponibilites(PROFIL)
  await souffler()
  const txt = w.document.getElementById('vis-biens').textContent
  assert.match(txt, /Ofuro Futari/)
  assert.doesNotMatch(txt, /La bulle/, 'une liaison inactive n\'est pas un bien dont elle reçoit les propositions')
})

test('« Réglé le … par [nom] » s\'affiche sur la fiche', async () => {
  const { w } = await ficheVisibilite({ visibilite: { par_bien: true, profils_vus: [], regle_le: '2026-10-02T03:00:00Z',
                                                      regle_par: 'Thierry Nzaramba' } })
  assert.match(w.document.getElementById('vis-etat').textContent, /Réglé le .* par Thierry Nzaramba\./)
})

test('deux prestataires au MÊME prénom se distinguent par l\'initiale du nom — les autres gardent leur prénom', async () => {
  const profils = [{ id: PROFIL, prenom: 'Régina', nom: 'X', actif: true },
                   { id: 'p-marie-1', prenom: 'Marie', nom: 'Durand', actif: true },
                   { id: 'p-marie-2', prenom: 'Marie', nom: 'Petit', actif: true },
                   { id: 'p-lola', prenom: 'Lola', nom: 'Dupont', actif: true }]
  const { w, t } = monterPage({ profils })
  t.seed()
  t.poserProfils(profils)
  await t.chargerDisponibilites(PROFIL)
  await souffler()
  const libelles = [...w.document.querySelectorAll('#vis-profils .vis-ligne span')].map(e => e.textContent.trim())
  assert.deepStrictEqual(libelles, ['Marie D.', 'Marie P.', 'Lola'])
})
