// tests/serrures-vue-dom.test.js — la fenêtre « Codes d'accès » de la fiche
// d'un logement (shared/serrures-vue.js ; Réglages V5, étape 3 ;
// spec-reglages-v5.md §15.2 ; décisions Q1, Q8 à Q11 de Thierry).
//
// Ce que ce fichier prouve, en MONTANT la vue dans un vrai DOM :
//   1. Aucun texte en dur : tout ce qui s'affiche est une clé `serrures.*` ou
//      une donnée du serveur — et chaque clé existe dans les trois langues.
//   2. Un appel à l'ouverture, qui ne désigne QUE le logement ; aucun geste
//      n'envoie un identifiant d'appareil.
//   3. Un code hors ligne n'a pas de « Supprimer » (il expire à sa date), et
//      la serrure dit pourquoi.
//   4. « Générer un code » : défaut maintenant → dans 7 jours, refus évidents
//      dits AVANT l'aller-retour, le code rendu se copie ; sans numéro, l'écran
//      dit qu'il se calcule.
//   5. Les pannes se disent, chacune avec sa phrase : clé absente (avec le
//      chemin vers Réglages › Connexions), droits, Seam, refus du serveur.
//   6. La fenêtre : voile, Échap et croix ferment, focus enfermé puis rendu,
//      « Actualiser » relit.

const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { JSDOM } = require('jsdom')

const racine = path.join(__dirname, '..')
const src = fs.readFileSync(path.join(racine, 'shared/serrures-vue.js'), 'utf8')

function chargerModule () {
  const noms = [...src.matchAll(/^export (?:async )?(?:function|const) ([A-Za-z_]+)/gm)].map(m => m[1])
  const code = src.replace(/^export (async function|function|const) /gm, '$1 ') + `\nmodule.exports = { ${noms.join(', ')} }`
  const m = { exports: {} }
  // eslint-disable-next-line no-new-func
  new Function('module', 'exports', code)(m, m.exports)
  return m.exports
}
const V = chargerModule()

const t = (k, v) => `[${k}${v ? ' ' + Object.values(v).join(' ') : ''}]`
const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
const date = (iso) => `D(${iso})`

const BIEN = 'aaaaaaaa-0000-4000-8000-000000000001'
const MAINTENANT = new Date(2026, 11, 9, 14, 37, 21)
const ETAT = () => ({
  serrures: [
    { id: 'lk-1', nom: 'Porte', marque: 'igloohome', role: 'entree',
      etat: { verrouillee: true, batterie: 60, hors_ligne: true },
      codes: [{ id: 'c-porte', nom: 'Marie', code: '1234', debut: '2026-12-10T15:00:00.000Z', fin: '2026-12-12T10:00:00.000Z', hors_ligne: true, statut: 'set' }],
      erreur: null },
    { id: 'lk-2', nom: 'Boîte', marque: 'nuki', role: 'boite',
      etat: { verrouillee: false, batterie: 80, hors_ligne: false },
      codes: [{ id: 'c-boite', nom: 'Paul', code: '9876', debut: '2026-12-10T15:00:00.000Z', fin: '2026-12-12T10:00:00.000Z', hors_ligne: false, statut: 'set' }],
      erreur: null }
  ]
})

function erreur (status, message) { const e = new Error(message); e.status = status; return e }

async function monter ({ etat = ETAT(), lire, generer, supprimer, confirmer = () => true, titulaire } = {}) {
  const dom = new JSDOM('<!doctype html><div id="r"></div>')
  const doc = dom.window.document
  const journal = { lectures: [], generes: [], supprimes: [], copies: [], confirmations: [] }
  const api = {
    lire: lire || (async (bien) => { journal.lectures.push(bien); return JSON.parse(JSON.stringify(etat)) }),
    generer: generer || (async (corps) => { journal.generes.push(corps); return { success: true, code: { id: 'n1', nom: corps.voyageur || 'Voyageur', code: '4821', debut: corps.debut, fin: corps.fin } } }),
    supprimer: supprimer || (async (corps) => { journal.supprimes.push(corps); return { success: true } })
  }
  global.document = doc
  const monte = V.monterFenetre({
    racine: doc.getElementById('r'), api, bien: BIEN, t, esc, date,
    maintenant: () => new Date(MAINTENANT.getTime()),
    confirmer: (x) => { journal.confirmations.push(x); return confirmer(x) },
    copier: async (x) => { journal.copies.push(x) },
    titulaire
  })
  await monte.pret
  return { doc, r: doc.getElementById('r'), journal, win: dom.window, monte }
}
const attendre = () => new Promise(r => setTimeout(r, 0))
const section = (r, id) => [...r.querySelectorAll('[data-serrure]')].find(x => x.dataset.serrure === id)

function textesVisibles (el) {
  const out = []
  const walk = (n) => {
    if (n.nodeType === 3) { const s = n.textContent.trim(); if (s) out.push(s) }
    else if (n.nodeType === 1 && !n.hidden) n.childNodes.forEach(walk)
  }
  walk(el)
  return out
}

test('LE TEST QUI COMPTE : aucun texte en dur — tout est une clé serrures.* ou une donnée du serveur', async () => {
  const { r } = await monter()
  const donnees = ['Porte', 'Boîte', 'igloohome', 'nuki', 'Marie', 'Paul', '1234', '9876']
  for (const s of textesVisibles(r)) {
    assert.ok(s.startsWith('[serrures.') || s.startsWith('[common.') || donnees.some(d => s.includes(d)), `texte en dur : « ${s} »`)
  }
})

test('chaque clé de la fenêtre existe en fr, en et es — y compris les refus construits par préfixe', () => {
  // Une clé construite par préfixe (`'serrures.refus_' + code`) n'est pas une clé : ses fins viennent de REFUS_CONNUS.
  const cles = new Set([...src.matchAll(/t\('((?:serrures|common)\.[a-z_]+)'/g)].map(m => m[1]).filter(k => !k.endsWith('_')))
  const refus = (src.match(/const REFUS_CONNUS = \[([^\]]+)\]/) || [])[1]
  assert.ok(refus, 'la liste des refus connus est lisible')
  for (const r of refus.match(/'([a-z_]+)'/g).map(x => x.slice(1, -1))) cles.add('serrures.refus_' + r)
  for (const r of ['dates_invalides', 'fin_avant_debut', 'fin_passee']) cles.add('serrures.refus_' + r)
  cles.add('fiche.codes')
  assert.ok(cles.size > 30)
  for (const langue of ['fr', 'en', 'es']) {
    const dico = JSON.parse(fs.readFileSync(path.join(racine, `shared/i18n/${langue}.json`), 'utf8'))
    for (const k of cles) assert.ok(typeof dico[k] === 'string' && dico[k].length, `${langue} : clé absente ${k}`)
  }
})

test('les refus du serveur et ceux du navigateur sont les MÊMES mots (lib/serrures/du-logement.js)', () => {
  const lib = fs.readFileSync(path.join(racine, 'lib/serrures/du-logement.js'), 'utf8')
  const duServeur = new Set([...lib.matchAll(/refus: '([a-z_]+)'/g)].map(m => m[1]))
  const refus = (src.match(/const REFUS_CONNUS = \[([^\]]+)\]/) || [])[1].match(/'([a-z_]+)'/g).map(x => x.slice(1, -1))
  for (const r of duServeur) assert.ok(refus.includes(r), `refus du serveur sans phrase à l'écran : ${r}`)
  assert.ok(refus.includes('hors_ligne'))
})

test('UN appel à l\'ouverture, qui ne désigne que le logement', async () => {
  const { journal } = await monter()
  assert.deepStrictEqual(journal.lectures, [BIEN])
})

test('serrure HORS LIGNE : pas de « Supprimer » sur ses codes, et l\'aide dit pourquoi ; la serrure en ligne garde le geste', async () => {
  const { r } = await monter()
  const porte = section(r, 'lk-1')
  const boite = section(r, 'lk-2')
  assert.equal(porte.querySelector('[data-action="supprimer"]'), null)
  assert.ok(porte.textContent.includes('[serrures.aide_hors_ligne]'))
  assert.ok(porte.textContent.includes('[serrures.hors_ligne]'))
  assert.ok(porte.textContent.includes('[serrures.batterie 60]'))
  assert.ok(boite.querySelector('[data-action="supprimer"][data-code="c-boite"]'))
  assert.ok(!boite.textContent.includes('[serrures.aide_hors_ligne]'))
})

test('un CODE hors ligne sur une serrure en ligne n\'a pas de « Supprimer » non plus', async () => {
  const etat = ETAT()
  etat.serrures[1].codes[0].hors_ligne = true
  const { r } = await monter({ etat })
  assert.equal(section(r, 'lk-2').querySelector('[data-action="supprimer"]'), null)
})

test('une serrure en panne chez Seam le dit, sans « Générer » ; l\'autre reste utilisable', async () => {
  const etat = ETAT()
  Object.assign(etat.serrures[0], { etat: null, codes: null, erreur: 'seam' })
  const { r } = await monter({ etat })
  assert.ok(section(r, 'lk-1').textContent.includes('[serrures.err_seam]'))
  assert.equal(section(r, 'lk-1').querySelector('[data-action="ouvrir-form"]'), null)
  assert.ok(section(r, 'lk-2').querySelector('[data-action="ouvrir-form"]'))
})

test('aucune serrure : la fenêtre le dit', async () => {
  const { r } = await monter({ etat: { serrures: [] } })
  assert.deepStrictEqual(textesVisibles(r), ['[serrures.aucune]'])
})

test('clé Seam absente, chez un MEMBRE : la phrase et « demandez au titulaire » — pas de lien vers des Réglages qui lui sont fermés', async () => {
  const { r } = await monter({ lire: async () => { throw erreur(400, 'Clé Seam non configurée') } })
  assert.deepStrictEqual(textesVisibles(r), ['[serrures.err_cle]', '[serrures.err_cle_membre]'])
  assert.equal(r.querySelector('a[href^="/settings"]'), null)
})

test('clé Seam absente, chez le TITULAIRE : la phrase ET le chemin vers Réglages › Connexions', async () => {
  const { r } = await monter({ titulaire: true, lire: async () => { throw erreur(400, 'Clé Seam non configurée') } })
  assert.ok(r.textContent.includes('[serrures.err_cle]'))
  const lien = r.querySelector('a[href="/settings?onglet=connexions"]')
  assert.ok(lien)
  assert.equal(lien.textContent, '[serrures.lien_connexions]')
})

test('403 : la phrase des droits, pas une panne', async () => {
  const { r } = await monter({ lire: async () => { throw erreur(403, 'Droits insuffisants') } })
  assert.deepStrictEqual(textesVisibles(r), ['[serrures.err_droits]'])
})

test('panne de lecture : la phrase de la lecture, jamais « aucune serrure »', async () => {
  const { r } = await monter({ lire: async () => { throw erreur(500, 'Erreur serveur') } })
  assert.deepStrictEqual(textesVisibles(r), ['[serrures.err_lecture]'])
})

test('« Générer un code » : défaut maintenant → dans 7 jours, à la minute, nom vide', async () => {
  const { r } = await monter()
  section(r, 'lk-2').querySelector('[data-action="ouvrir-form"]').click()
  const form = section(r, 'lk-2').querySelector('[data-form]')
  assert.equal(form.hidden, false)
  assert.equal(form.elements.debut.value, '2026-12-09T14:37')
  assert.equal(form.elements.fin.value, '2026-12-16T14:37')
  assert.equal(form.elements.voyageur.value, '')
  assert.equal(form.elements.voyageur.getAttribute('maxlength'), '60')
})

test('les refus évidents se disent AVANT l\'aller-retour', async () => {
  const { r, journal, win } = await monter()
  section(r, 'lk-2').querySelector('[data-action="ouvrir-form"]').click()
  const form = section(r, 'lk-2').querySelector('[data-form]')
  const cas = [
    ['', '2026-12-16T14:37', 'dates_invalides'],
    ['2026-12-12T10:00', '2026-12-11T10:00', 'fin_avant_debut'],
    ['2026-12-01T10:00', '2026-12-08T10:00', 'fin_passee']
  ]
  for (const [d, f, refus] of cas) {
    form.elements.debut.value = d
    form.elements.fin.value = f
    form.dispatchEvent(new win.Event('submit', { bubbles: true, cancelable: true }))
    await attendre()
    const err = form.querySelector('[data-erreur]')
    assert.equal(err.hidden, false, refus)
    assert.equal(err.textContent, `[serrures.refus_${refus}]`)
  }
  assert.deepStrictEqual(journal.generes, [])
})

test('générer : le logement, la serrure du CŒUR et les dates en ISO — jamais un appareil ; le code rendu se copie', async () => {
  const { r, journal, win } = await monter()
  section(r, 'lk-2').querySelector('[data-action="ouvrir-form"]').click()
  const form = section(r, 'lk-2').querySelector('[data-form]')
  form.elements.voyageur.value = '  Marie Dupont  '
  form.dispatchEvent(new win.Event('submit', { bubbles: true, cancelable: true }))
  await attendre(); await attendre()
  assert.equal(journal.generes.length, 1)
  const corps = journal.generes[0]
  assert.deepStrictEqual(Object.keys(corps).sort(), ['bien', 'debut', 'fin', 'serrure', 'voyageur'])
  assert.equal(corps.bien, BIEN)
  assert.equal(corps.serrure, 'lk-2')
  assert.equal(corps.voyageur, 'Marie Dupont')
  assert.equal(corps.debut, new Date(2026, 11, 9, 14, 37).toISOString())
  assert.equal(corps.fin, new Date(2026, 11, 16, 14, 37).toISOString())
  assert.equal(journal.lectures.length, 2, 'la liste est relue après le geste')
  const res = section(r, 'lk-2').querySelector('[data-resultat]')
  assert.equal(res.hidden, false)
  assert.ok(res.textContent.includes('4821'))
  res.querySelector('[data-action="copier"]').click()
  await attendre()
  assert.deepStrictEqual(journal.copies, ['4821'])
  assert.equal(res.querySelector('[data-action="copier"]').textContent, '[serrures.copie]')
})

test('générer sans numéro encore calculé : l\'écran dit qu\'il se calcule, sans inventer de chiffre', async () => {
  const { r, win } = await monter({ generer: async (c) => ({ success: true, code: { id: 'n1', nom: 'V', code: null, debut: c.debut, fin: c.fin } }) })
  section(r, 'lk-1').querySelector('[data-action="ouvrir-form"]').click()
  section(r, 'lk-1').querySelector('[data-form]').dispatchEvent(new win.Event('submit', { bubbles: true, cancelable: true }))
  await attendre(); await attendre()
  const res = section(r, 'lk-1').querySelector('[data-resultat]')
  assert.deepStrictEqual(textesVisibles(res), ['[serrures.code_attente]'])
  assert.equal(res.querySelector('[data-action="copier"]'), null)
})

test('générer : un refus du serveur se dit sous le formulaire, et le bouton revient', async () => {
  const { r, win } = await monter({ generer: async () => { throw erreur(400, 'trop_long') } })
  section(r, 'lk-2').querySelector('[data-action="ouvrir-form"]').click()
  const form = section(r, 'lk-2').querySelector('[data-form]')
  form.dispatchEvent(new win.Event('submit', { bubbles: true, cancelable: true }))
  await attendre(); await attendre()
  assert.equal(form.querySelector('[data-erreur]').textContent, '[serrures.refus_trop_long]')
  const b = form.querySelector('[data-action="generer"]')
  assert.equal(b.disabled, false)
  assert.equal(b.textContent, '[serrures.valider]')
})

test('générer : une panne quelconque a sa phrase, pas le message brut du serveur', async () => {
  const { r, win } = await monter({ generer: async () => { throw erreur(500, 'Erreur serveur') } })
  section(r, 'lk-2').querySelector('[data-action="ouvrir-form"]').click()
  const form = section(r, 'lk-2').querySelector('[data-form]')
  form.dispatchEvent(new win.Event('submit', { bubbles: true, cancelable: true }))
  await attendre(); await attendre()
  assert.equal(form.querySelector('[data-erreur]').textContent, '[serrures.err_generer]')
})

test('« Annuler » referme le formulaire et rend le bouton « Générer »', async () => {
  const { r } = await monter()
  const s = section(r, 'lk-2')
  s.querySelector('[data-action="ouvrir-form"]').click()
  s.querySelector('[data-action="annuler"]').click()
  assert.equal(s.querySelector('[data-form]').hidden, true)
  assert.equal(s.querySelector('[data-action="ouvrir-form"]').closest('.srr-gestes').hidden, false)
})

test('supprimer : la confirmation nomme le code ; refusée, rien ne part', async () => {
  const { r, journal } = await monter({ confirmer: () => false })
  section(r, 'lk-2').querySelector('[data-action="supprimer"]').click()
  await attendre()
  assert.deepStrictEqual(journal.confirmations, ['[serrures.confirmer_supprimer Paul]'])
  assert.deepStrictEqual(journal.supprimes, [])
})

test('supprimer : le logement, la serrure du cœur et le code — jamais un appareil — puis la liste est relue', async () => {
  const { r, journal } = await monter()
  section(r, 'lk-2').querySelector('[data-action="supprimer"]').click()
  await attendre(); await attendre()
  assert.deepStrictEqual(journal.supprimes, [{ bien: BIEN, serrure: 'lk-2', code: 'c-boite' }])
  assert.equal(journal.lectures.length, 2)
})

test('supprimer : un refus « hors_ligne » se dit sous le code, et le bouton revient', async () => {
  const { r } = await monter({ supprimer: async () => { throw erreur(409, 'hors_ligne') } })
  const b = section(r, 'lk-2').querySelector('[data-action="supprimer"]')
  b.click()
  await attendre(); await attendre()
  assert.equal(b.disabled, false)
  const p = b.closest('.srr-code').nextElementSibling
  assert.equal(p.textContent, '[serrures.refus_hors_ligne]')
})

test('la fenêtre : dialogue modal titré du logement, Échap ferme et rend le focus', async () => {
  const dom = new JSDOM('<!doctype html><html><head></head><body><button id="ouvrir">x</button></body></html>')
  const doc = dom.window.document
  global.document = doc
  const ouvrir = doc.getElementById('ouvrir')
  ouvrir.focus()
  let fermee = 0
  const f = V.ouvrirFenetre({
    doc, api: { lire: async () => ETAT(), generer: async () => ({}), supprimer: async () => ({}) },
    bien: BIEN, nomBien: 'La bulle', t, esc, date, surFermeture: () => { fermee++ }
  })
  await f.pret
  const boite = doc.querySelector('.srr-fenetre')
  assert.equal(boite.getAttribute('role'), 'dialog')
  assert.equal(boite.getAttribute('aria-modal'), 'true')
  assert.equal(doc.getElementById('srr-titre').textContent, '[serrures.titre] — La bulle')
  assert.ok(doc.getElementById('srr-styles'), 'les styles sont injectés une fois')
  doc.dispatchEvent(new dom.window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
  assert.equal(doc.querySelector('.srr-fenetre'), null)
  assert.equal(doc.querySelector('.srr-voile'), null)
  assert.equal(doc.activeElement, ouvrir)
  assert.equal(fermee, 1)
})

test('la fenêtre : le voile et la croix ferment ; « Actualiser » relit', async () => {
  const dom = new JSDOM('<!doctype html><html><head></head><body></body></html>')
  const doc = dom.window.document
  global.document = doc
  let lectures = 0
  const api = { lire: async () => { lectures++; return ETAT() }, generer: async () => ({}), supprimer: async () => ({}) }
  let f = V.ouvrirFenetre({ doc, api, bien: BIEN, t, esc, date })
  await f.pret
  doc.querySelector('[data-fenetre="actualiser"]').click()
  await attendre()
  assert.equal(lectures, 2)
  doc.querySelector('.srr-voile').click()
  assert.equal(doc.querySelector('.srr-fenetre'), null)
  f = V.ouvrirFenetre({ doc, api, bien: BIEN, t, esc, date })
  await f.pret
  doc.querySelector('[data-fenetre="fermer"]').click()
  assert.equal(doc.querySelector('.srr-fenetre'), null)
  assert.equal(doc.querySelectorAll('#srr-styles').length, 1)
})

test('la fenêtre : la tabulation reste enfermée (aria-modal n\'est pas un mensonge)', async () => {
  const dom = new JSDOM('<!doctype html><html><head></head><body></body></html>')
  const doc = dom.window.document
  global.document = doc
  const f = V.ouvrirFenetre({ doc, api: { lire: async () => ETAT(), generer: async () => ({}), supprimer: async () => ({}) }, bien: BIEN, t, esc, date })
  await f.pret
  const boite = doc.querySelector('.srr-fenetre')
  const focusables = [...boite.querySelectorAll('button:not([disabled]), input:not([disabled]), a[href]')].filter(el => !el.closest('[hidden]'))
  const dernier = focusables[focusables.length - 1]
  dernier.focus()
  doc.dispatchEvent(new dom.window.KeyboardEvent('keydown', { key: 'Tab', bubbles: true }))
  assert.equal(doc.activeElement, focusables[0])
  doc.dispatchEvent(new dom.window.KeyboardEvent('keydown', { key: 'Tab', shiftKey: true, bubbles: true }))
  assert.equal(doc.activeElement, dernier)
  f.fermer()
})

test('aucun hexa, aucun emoji, aucun cache : la vue relit à chaque ouverture et ne touche à aucun stockage', () => {
  assert.doesNotMatch(src, /#[0-9a-fA-F]{3,8}\b/)
  assert.doesNotMatch(src, /localStorage|sessionStorage|caches\./)
  // Les commentaires du dépôt portent des « ⚠ » : la règle vise ce qui s'AFFICHE.
  const sansCommentaires = src.split('\n').filter(l => !/^\s*\/\//.test(l)).join('\n')
  assert.doesNotMatch(sansCommentaires, /\p{Extended_Pictographic}/u)
  assert.doesNotMatch(src, /device_id|seam_device|appareil:/, 'la vue ne manipule aucun identifiant d\'appareil')
})

test('la page délègue au module, chargé AU CLIC, avec le client partagé — aucun import statique', () => {
  const page = fs.readFileSync(path.join(racine, 'pages/logement.html'), 'utf8')
  assert.match(page, /if \(ev\.target\.closest\('\[data-bind="codes"\]'\)\) \{ ouvrirCodes\(\); return \}/)
  assert.match(page, /await import\('\/shared\/serrures-vue\.js'\)/)
  assert.doesNotMatch(page, /^import .*serrures-vue/m)
  assert.match(page, /api: api\.serrures, bien:/)
})

test('le client partagé ne parle que de logement, de serrure du cœur et de code — trois appels, pas un de plus', () => {
  const client = fs.readFileSync(path.join(racine, 'shared/api-client.js'), 'utf8')
  const bloc = (client.match(/\n  serrures: \{([\s\S]*?)\n  \},/) || [])[1]
  assert.ok(bloc, 'le bloc `serrures` du client est lisible')
  assert.deepStrictEqual([...bloc.matchAll(/^\s{4}(\w+):/gm)].map(m => m[1]), ['lire', 'generer', 'supprimer'])
  assert.match(bloc, /serrures\?action=logement&bien=\$\{encodeURIComponent\(bien\)\}/)
  assert.doesNotMatch(bloc.replace(/^\s*\/\/.*$/gm, ''), /device|lock_id|appareil/)
})


// ─── Correctifs de la relecture 1 (constats 3, 5, 8, 9) ──────────────────

test('constat 3 : la relecture échoue après une génération — le NUMÉRO reste affiché, en tête de la fenêtre', async () => {
  let n = 0
  const { r, win } = await monter({ lire: async () => { if (n++ === 0) return ETAT(); throw erreur(500, 'Erreur serveur') } })
  section(r, 'lk-2').querySelector('[data-action="ouvrir-form"]').click()
  section(r, 'lk-2').querySelector('[data-form]').dispatchEvent(new win.Event('submit', { bubbles: true, cancelable: true }))
  await attendre(); await attendre()
  const res = r.querySelector('[data-resultat]')
  assert.ok(res, 'un bloc de résultat existe malgré la panne')
  assert.equal(res.getAttribute('role'), 'status')
  assert.ok(res.textContent.includes('4821'))
  assert.ok(res.querySelector('[data-action="copier"]'))
  assert.ok(r.textContent.includes('[serrures.err_lecture]'), 'la panne de relecture est dite aussi')
})

test('constat 9 : le résultat est annoncé (role=status), et après une suppression le focus revient sur la serrure', async () => {
  const { r, doc } = await monter()
  for (const res of r.querySelectorAll('[data-resultat]')) {
    assert.equal(res.getAttribute('role'), 'status')
    assert.equal(res.getAttribute('aria-live'), 'polite')
  }
  section(r, 'lk-2').querySelector('[data-action="supprimer"]').click()
  await attendre(); await attendre()
  assert.equal(doc.activeElement, section(r, 'lk-2').querySelector('[data-action="ouvrir-form"]'))
})

test('constat 8 : « Actualiser » pendant une génération est ignoré — le refus reste visible sous le formulaire', async () => {
  let refuser
  const { r, win, journal, monte } = await monter({ generer: () => new Promise((_, ko) => { refuser = ko }) })
  section(r, 'lk-2').querySelector('[data-action="ouvrir-form"]').click()
  const form = section(r, 'lk-2').querySelector('[data-form]')
  form.dispatchEvent(new win.Event('submit', { bubbles: true, cancelable: true }))
  await attendre()
  await monte.actualiser()
  assert.equal(journal.lectures.length, 1, 'aucune relecture sous un geste en vol')
  refuser(erreur(400, 'trop_long'))
  await attendre(); await attendre()
  assert.ok(form.isConnected, 'le formulaire est toujours dans la fenêtre')
  assert.equal(form.querySelector('[data-erreur]').textContent, '[serrures.refus_trop_long]')
})

test('constat 8 : deux lectures concurrentes — la PLUS RÉCENTE l\'emporte, même si l\'ancienne répond après', async () => {
  const attentes = []
  let premiere = true
  const { r, monte } = await monter({
    lire: () => {
      if (premiere) { premiere = false; return Promise.resolve(ETAT()) }
      return new Promise(ok => attentes.push(ok))
    }
  })
  const a = monte.actualiser()
  const b = monte.actualiser()
  attentes[1]({ serrures: [] })
  await b
  attentes[0](ETAT())
  await a
  assert.deepStrictEqual(textesVisibles(r), ['[serrures.aucune]'])
})

test('constat 5 : une panne de Seam à la suppression se dit comme une panne de serrure', async () => {
  const { r } = await monter({ supprimer: async () => { throw erreur(503, 'seam') } })
  const b = section(r, 'lk-2').querySelector('[data-action="supprimer"]')
  b.click()
  await attendre(); await attendre()
  assert.equal(b.closest('.srr-code').nextElementSibling.textContent, '[serrures.err_seam]')
})

test('constat 11 : le voile passe par le jeton du thème', () => {
  assert.match(src, /\.srr-voile \{[^}]*background: var\(--scrim\)/)
  assert.doesNotMatch(src, /rgba?\(/)
})

test('constat 2 : les refus que la fenêtre dit elle-même sont déclarés gérés — pas de barre globale en plus', () => {
  const client = fs.readFileSync(path.join(racine, 'shared/api-client.js'), 'utf8')
  const bloc = (client.match(/\n  serrures: \{([\s\S]*?)\n  \},/) || [])[1]
  for (const nom of ['lire', 'generer', 'supprimer']) {
    const ligne = (bloc.match(new RegExp(nom + ':[\\s\\S]*?\\)\\s*(?:,\\n|\\n|$)')) || [])[0] || ''
    for (const st of [400, 409, 500, 503]) assert.match(ligne, new RegExp('refusGeres: \\[[^\\]]*\\b' + st + '\\b'), `${nom} : ${st}`)
  }
})
