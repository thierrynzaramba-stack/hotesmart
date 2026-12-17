// tests/connaissance-suggestions-dom.test.js — « Suggérer depuis mes
// conversations » dans la VUE de la Base (lot 3 du passage des pages en V5,
// docs/specs/spec-pages-v5-analyse.md), montée dans un vrai DOM et CLIQUÉE.
//
// ⚠ ON MESURE DES GESTES : ce qui part au serveur, et ce que l'hôte voit. Même
// banc que tests/connaissance-vue-dom.test.js (le vrai module, imports
// retirés), avec la vraie règle de pluriel des traductions.

const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { JSDOM } = require('jsdom')

const RACINE = path.join(__dirname, '..')
const lire = (...p) => fs.readFileSync(path.join(RACINE, ...p), 'utf8')
const FR = JSON.parse(lire('shared', 'i18n', 'fr.json'))
const sansModule = (src) => src
  .replace(/^import[\s\S]*?from\s*'[^']*'\s*$/gm, '')
  .replace(/^export default /gm, 'const __defaut_' + Math.random().toString(36).slice(2) + ' = ')
  .replace(/^export /gm, '')

function ecran (ref = 'P1') {
  return {
    migration: true,
    biens: [{ ref: 'P1', nom: 'La bulle', photo: null }, { ref: 'P2', nom: 'Cœur', photo: null }],
    bien: { ref, id: ref === 'P2' ? 'u-2' : 'u-1', nom: ref === 'P2' ? 'Cœur' : 'La bulle', photo: null, adresse: true },
    faits: [],
    reponses: [{ id: 'r1', sujet: 'Animaux', brut: 'Les animaux ne sont pas acceptés.', segments: [{ texte: 'Les animaux ne sont pas acceptés.' }],
      verifieLe: null, jours: null, aRevoir: false, horsIa: false, apercu: 'Les animaux ne sont pas acceptés.' }],
    balises: [{ cle: 'prenom', libelle: 'Prénom', origine: 'reservation', marqueur: null }],
    voyageur: null
  }
}

const SUGGESTIONS = {
  ok: true,
  lus: { messages: 42, conversations: 9, mois: 12 },
  sujets: [{ libelle: 'Animaux', nombre: 4 }, { libelle: 'Parking', nombre: 3 }],
  suggestions: [
    { action: 'modifier', id: 'r1', sujet: 'Animaux', avant: 'Les animaux ne sont pas acceptés.', texte: 'Les chiens sont acceptés.', frequence: 4, alertes: [] },
    { action: 'creer', sujet: 'Parking', texte: 'Parking gratuit devant <b>l’immeuble</b>.', frequence: 3, alertes: [] },
    { action: 'creer', sujet: 'Wifi', texte: 'Le mot de passe est Bulle2026!', frequence: 2, alertes: ['info_logement', 'code'] }
  ]
}

// La règle de pluriel des traductions (shared/i18n/i18n.modele.js).
function pluriel (str, vars) {
  return str.replace(/\{(\w+),\s*plural,\s*((?:[^{}]|\{[^{}]*\})*)\}/g, (_, cle, corps) => {
    const n = Number(vars[cle] ?? 0)
    const cas = {}
    corps.replace(/(=\d+|\w+)\s*\{([^{}]*)\}/g, (__, k, v) => { cas[k] = v })
    const choisi = cas[`=${n}`] ?? cas[new Intl.PluralRules('fr').select(n)] ?? cas.other ?? ''
    return choisi.replace(/#/g, String(n))
  })
}
const t = (k, v = {}) => {
  const s = Object.prototype.hasOwnProperty.call(FR, k) ? FR[k] : k
  return pluriel(s, v).replace(/\{(\w+)\}/g, (_, c) => (v[c] ?? '{' + c + '}'))
}
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]))

async function monter ({ suggerer = async () => SUGGESTIONS, avecSuggerer = true, repondre = null, selecteur = true, lireEcran = ecran } = {}) {
  const dom = new JSDOM('<!doctype html><html><body><div id="r"></div></body></html>',
    { runScripts: 'outside-only', url: 'https://exemple.test/connaissance' })
  const w = dom.window
  w.I18n = { date: (d) => d.toISOString().slice(0, 10) }
  w.eval(sansModule(lire('shared', 'confirmer.js')) + '\n' + sansModule(lire('shared', 'accueil-voyageur.js')) + '\n' + sansModule(lire('shared', 'connaissance-vue.js'))
    + '\nwindow.__kb = { monterConnaissance }')
  const envois = []
  const demandes = []
  let refActuelle = 'P1'
  const appel = async (chemin, corps) => {
    envois.push({ chemin, corps: corps ? JSON.parse(JSON.stringify(corps)) : null })
    const r = repondre ? await repondre(chemin, corps) : null
    if (r && r.__statut) { const e = new Error('refus'); e.status = r.__statut; e.code = r.__code || null; throw e }
    if (!corps) {
      const m = /bien=(\w+)/.exec(chemin)
      refActuelle = m ? m[1] : 'P1'
      return lireEcran(refActuelle)
    }
    return r || { ok: true }
  }
  const sug = async (corps) => {
    demandes.push(JSON.parse(JSON.stringify(corps)))
    return suggerer(corps)
  }
  const racine = w.document.getElementById('r')
  const vue = w.__kb.monterConnaissance({ racine, appel, t, esc, bien: 'P1', selecteur, suggerer: avecSuggerer ? sug : null, doc: w.document })
  await vue.pret
  return { w, d: w.document, racine, vue, envois, demandes, fermer: () => { vue.detruire(); w.close() } }
}
const clic = (b, el) => {
  if (!el) throw new Error('clic sur un élément absent')
  el.dispatchEvent(new b.w.MouseEvent('click', { bubbles: true, cancelable: true, view: b.w }))
}
const attendre = () => new Promise(r => setTimeout(r, 0))
const $ = (b, s) => b.racine.querySelector(s)
const ecritures = (b) => b.envois.filter(e => e.corps && e.corps.action === 'enregistrer')

test('le bouton n existe que si la page fournit `suggerer` (le tiroir de Messages ne le fournit pas)', async () => {
  const sans = await monter({ avecSuggerer: false })
  assert.equal($(sans, '[data-kb-suggerer]'), null)
  sans.fermer()
  const avec = await monter()
  assert.equal($(avec, '[data-kb-suggerer]').textContent.trim(), FR['kb.suggest.button'])
  // Au-dessus des réponses prêtes.
  const html = avec.racine.innerHTML
  assert.ok(html.indexOf('data-kb-suggerer') < html.indexOf('kb-cartes'))
  avec.fermer()
})

test('LE TEST QUI COMPTE : le clic demande les suggestions DU logement affiché, et rien n est écrit avant le geste « Ajouter »', async () => {
  const b = await monter()
  clic(b, $(b, '[data-kb-suggerer]'))
  await attendre(); await attendre()
  assert.deepEqual(b.demandes, [{ bien: 'P1' }])
  assert.equal(ecritures(b).length, 0)
  assert.equal($(b, '[data-kb-sug-lus]').textContent, '42 messages lus dans 9 conversations, sur 12 mois')
  assert.deepEqual([...b.racine.querySelectorAll('[data-kb-sug-sujets] li')].map(li => li.textContent.replace(/\s+/g, ' ').trim()),
    ['Animaux× 4', 'Parking× 3'])
  assert.equal(b.racine.querySelectorAll('[data-kb-sug-item]').length, 3)
  b.fermer()
})

test('une suggestion SIGNALÉE arrive DÉCOCHÉE, avec son avertissement ; les autres cochées', async () => {
  const b = await monter()
  clic(b, $(b, '[data-kb-suggerer]')); await attendre(); await attendre()
  const coches = [...b.racine.querySelectorAll('[data-kb-sug-coche]')].map(x => x.checked)
  assert.deepEqual(coches, [true, true, false])
  const alertes = [...b.racine.querySelectorAll('[data-kb-sug-item="2"] [data-kb-sug-alerte]')].map(x => x.dataset.kbSugAlerte)
  assert.deepEqual(alertes, ['info_logement', 'code'])
  assert.match($(b, '[data-kb-sug-item="2"]').textContent, /information du logement/)
  b.fermer()
})

test('LE TEST QUI COMPTE : « Ajouter » passe par le writer de la base, lisible par l IA, avec les corrections de l hôte, une suggestion à la fois', async () => {
  const b = await monter()
  clic(b, $(b, '[data-kb-suggerer]')); await attendre(); await attendre()
  // L'hôte corrige le texte de la deuxième, et décoche la première.
  const zone = $(b, '[data-kb-sug-texte="1"]')
  zone.value = 'Parking gratuit dans la rue.'
  zone.dispatchEvent(new b.w.Event('input', { bubbles: true }))
  const coche0 = $(b, '[data-kb-sug-coche="0"]')
  coche0.checked = false
  coche0.dispatchEvent(new b.w.Event('change', { bubbles: true }))
  clic(b, $(b, '[data-kb-sug-ajouter]'))
  for (let i = 0; i < 6; i++) await attendre()
  assert.deepEqual(ecritures(b).map(e => e.corps), [
    { action: 'enregistrer', bien: 'P1', type: 'faq', key: 'Parking', value: 'Parking gratuit dans la rue.', lisible_par_ia: true }
  ])
  assert.equal($(b, '[data-kb-sug-item="1"] [data-kb-sug-sort]').textContent, FR['kb.suggest.added'])
  assert.equal($(b, '[data-kb-sug-note]').textContent, '1 réponse ajoutée')
  // La liste des réponses prêtes s'est relue, et le bloc reste ouvert.
  assert.ok(b.envois.filter(e => !e.corps).length >= 2)
  assert.ok($(b, '[data-kb-sug]'))
  b.fermer()
})

test('une MODIFICATION part avec l identifiant de la réponse visée et son sujet', async () => {
  const b = await monter()
  clic(b, $(b, '[data-kb-suggerer]')); await attendre(); await attendre()
  for (const i of ['1']) { const c = $(b, `[data-kb-sug-coche="${i}"]`); c.checked = false; c.dispatchEvent(new b.w.Event('change', { bubbles: true })) }
  clic(b, $(b, '[data-kb-sug-ajouter]'))
  for (let i = 0; i < 6; i++) await attendre()
  assert.deepEqual(ecritures(b).map(e => e.corps), [
    // ⚠ Pas de `lisible_par_ia` : une modification garde le réglage de la
    // réponse (relecture 1, constat 4).
    { action: 'enregistrer', bien: 'P1', type: 'faq', id: 'r1', key: 'Animaux', value: 'Les chiens sont acceptés.' }
  ])
  // Le texte actuel est montré à côté de la proposition.
  b.fermer()
})

test('un refus du writer est dit sur la suggestion, les autres partent quand même', async () => {
  const b = await monter({ repondre: async (chemin, corps) => (corps && corps.key === 'Animaux' ? { __statut: 409 } : null) })
  clic(b, $(b, '[data-kb-suggerer]')); await attendre(); await attendre()
  clic(b, $(b, '[data-kb-sug-ajouter]'))
  for (let i = 0; i < 8; i++) await attendre()
  assert.equal(ecritures(b).length, 2)
  assert.equal($(b, '[data-kb-sug-item="0"] [data-kb-sug-sort]').textContent, 'Non ajoutée : ' + FR['kb.subject_exists'])
  assert.equal($(b, '[data-kb-sug-item="1"] [data-kb-sug-sort]').textContent, FR['kb.suggest.added'])
  b.fermer()
})

test('rien de coché : aucune écriture, et l hôte le lit', async () => {
  const b = await monter()
  clic(b, $(b, '[data-kb-suggerer]')); await attendre(); await attendre()
  for (const i of ['0', '1']) { const c = $(b, `[data-kb-sug-coche="${i}"]`); c.checked = false; c.dispatchEvent(new b.w.Event('change', { bubbles: true })) }
  clic(b, $(b, '[data-kb-sug-ajouter]'))
  await attendre()
  assert.equal(ecritures(b).length, 0)
  assert.equal($(b, '[data-kb-sug-note]').textContent, FR['kb.suggest.none_checked'])
  b.fermer()
})

test('LE TEST QUI COMPTE : changer de logement efface les suggestions de l autre', async () => {
  const b = await monter()
  clic(b, $(b, '[data-kb-suggerer]')); await attendre(); await attendre()
  assert.ok($(b, '[data-kb-sug]'))
  const sel = $(b, '[data-kb-bien]')
  sel.value = 'P2'
  sel.dispatchEvent(new b.w.Event('change', { bubbles: true }))
  for (let i = 0; i < 4; i++) await attendre()
  assert.equal($(b, '[data-kb-sug]'), null, 'les suggestions de La bulle sont restées sous Cœur')
  b.fermer()
})

test('une réponse arrivée APRÈS un changement de logement ne peint rien', async () => {
  let lacher
  const b = await monter({ suggerer: () => new Promise(r => { lacher = () => r(SUGGESTIONS) }) })
  clic(b, $(b, '[data-kb-suggerer]')); await attendre()
  assert.equal($(b, '[data-kb-suggerer]').textContent.trim(), FR['kb.suggest.working'])
  assert.ok($(b, '[data-kb-suggerer]').disabled)
  const sel = $(b, '[data-kb-bien]')
  sel.value = 'P2'
  sel.dispatchEvent(new b.w.Event('change', { bubbles: true }))
  for (let i = 0; i < 4; i++) await attendre()
  lacher()
  for (let i = 0; i < 4; i++) await attendre()
  assert.equal($(b, '[data-kb-sug]'), null)
  b.fermer()
})

test('les refus de l analyse sont dits en clair : plafond, base trop grande, panne', async () => {
  for (const [statut, cle] of [[429, 'kb.suggest.cap'], [409, 'kb.suggest.too_big'], [502, 'kb.suggest.error']]) {
    const b = await monter({ suggerer: async () => { const e = new Error('x'); e.status = statut; throw e } })
    clic(b, $(b, '[data-kb-suggerer]')); await attendre(); await attendre()
    assert.equal($(b, '[data-kb-sug-erreur]').textContent, FR[cle])
    b.fermer()
  }
})

test('aucun message sur 12 mois : la phrase, sans liste', async () => {
  const b = await monter({ suggerer: async () => ({ ok: true, lus: { messages: 0, conversations: 0, mois: 12 }, sujets: [], suggestions: [] }) })
  clic(b, $(b, '[data-kb-suggerer]')); await attendre(); await attendre()
  assert.equal($(b, '[data-kb-sug-vide]').textContent, FR['kb.suggest.none_read'])
  assert.equal($(b, '[data-kb-sug-ajouter]'), null)
  b.fermer()
})

test('LE TEST QUI COMPTE : le texte du modèle est ÉCHAPPÉ, jamais interprété', async () => {
  const b = await monter()
  clic(b, $(b, '[data-kb-suggerer]')); await attendre(); await attendre()
  assert.equal(b.racine.querySelectorAll('.kb-sug b').length, 0, 'une balise venue du modèle a été interprétée')
  assert.equal($(b, '[data-kb-sug-texte="1"]').value, 'Parking gratuit devant <b>l’immeuble</b>.')
  b.fermer()
})

test('« Fermer » retire le bloc', async () => {
  const b = await monter()
  clic(b, $(b, '[data-kb-suggerer]')); await attendre(); await attendre()
  clic(b, $(b, '[data-kb-sug-fermer]'))
  assert.equal($(b, '[data-kb-sug]'), null)
  assert.ok($(b, '[data-kb-suggerer]'))
  b.fermer()
})

test('LE TEST QUI COMPTE : une analyse qui répond pendant une saisie n efface pas ce que l hôte tape', async () => {
  for (const issue of ['reponse', 'refus']) {
    let lacher, rejeter
    const b = await monter({ suggerer: () => new Promise((ok, ko) => { lacher = ok; rejeter = ko }) })
    clic(b, $(b, '[data-kb-suggerer]')); await attendre()
    // Pendant l'analyse, l'hôte ouvre l'éditeur et tape un sujet.
    clic(b, $(b, '[data-kb-ajouter]')); await attendre()
    const sujet = $(b, '[data-kb-sujet]')
    sujet.value = 'Parking'
    sujet.dispatchEvent(new b.w.Event('input', { bubbles: true }))
    if (issue === 'reponse') lacher(SUGGESTIONS)
    else { const e = new Error('x'); e.status = 502; rejeter(e) }
    for (let i = 0; i < 4; i++) await attendre()
    assert.equal($(b, '[data-kb-sujet]'), sujet, `${issue} : l éditeur a été repeint`)
    assert.equal(sujet.value, 'Parking', `${issue} : la saisie est perdue`)
    assert.ok(b.vue.enEdition(), `${issue} : l éditeur n est plus en saisie`)
    // De retour à la liste, le résultat de l'analyse est là.
    clic(b, $(b, '[data-kb-annuler]')); await attendre()
    if (issue === 'reponse') assert.equal(b.racine.querySelectorAll('[data-kb-sug-item]').length, 3)
    else assert.equal($(b, '[data-kb-sug-erreur]').textContent, FR['kb.suggest.error'])
    b.fermer()
  }
})

test('LE TEST QUI COMPTE : une modification PÉRIMÉE n écrase pas la réponse (réécrite, renommée, passée Hors IA ou supprimée)', async () => {
  const variantes = {
    reecrite: (r) => ({ ...r, brut: 'Petits chiens seulement, sur demande.' }),
    renommee: (r) => ({ ...r, sujet: 'Animaux de compagnie' }),
    hors_ia: (r) => ({ ...r, horsIa: true }),
    supprimee: () => null
  }
  for (const [nom, changer] of Object.entries(variantes)) {
    let change = false
    const lireEcran = (ref) => {
      const e = ecran(ref)
      if (change) e.reponses = e.reponses.map(changer).filter(Boolean)
      return e
    }
    const b = await monter({ lireEcran })
    clic(b, $(b, '[data-kb-suggerer]')); await attendre(); await attendre()
    // Entre l'analyse et le clic, la réponse a changé (relue par la vue).
    change = true
    await b.vue.recharger()
    const c = $(b, '[data-kb-sug-coche="1"]'); c.checked = false; c.dispatchEvent(new b.w.Event('change', { bubbles: true }))
    clic(b, $(b, '[data-kb-sug-ajouter]'))
    for (let i = 0; i < 6; i++) await attendre()
    assert.equal(ecritures(b).length, 0, `${nom} : la modification est partie`)
    assert.equal($(b, '[data-kb-sug-item="0"] [data-kb-sug-sort]').textContent, 'Non ajoutée : ' + FR['kb.suggest.changed'], nom)
    b.fermer()
  }
})
