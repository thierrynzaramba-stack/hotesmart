// tests/yf-evenements-lien.test.js — la page « Ce qui fait bouger vos prix »
// RELIÉE au reste du site (décision de Thierry du 25 novembre 2026).
//
// Constat de Thierry : la page (lot 4, en production depuis 4a et 4b) n'était
// atteignable que par son adresse ; « Quand vos prix bougent » du calendrier
// et « Vos événements » du menu YieldFlow ouvraient encore l'ancienne pop-up.
// Ils ouvrent maintenant la page. L'ancienne pop-up reste en service jusqu'à
// l'étape 4 du sous-lot 4d (sa redirection, sur go de Thierry) : la Prédiction
// de prix garde son bouton.
// ⚠ DEPUIS L'ÉTAPE 1 DE 4d (2 décembre 2026, spec §19), « + Ajouter un
// événement » N'Y MÈNE PLUS : il ouvre le panneau « Nouvel événement » dans la
// page. Ses gestes sont gardés par tests/yf-evenements-gerer.test.js ; ce
// fichier garde ce qui reste du lien — qui voit le bouton, et quand.
// Spec : docs/specs/spec-yf-ecran-evenements.md §17 et §19.

process.env.SUPABASE_URL = process.env.SUPABASE_URL || 'http://localhost:54321'
process.env.SUPABASE_SERVICE_KEY = process.env.SUPABASE_SERVICE_KEY || 'test-key'

const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { reponseEcran, monter } = require('./outils/banc-evenements')

const lire = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8')
const AUTRE = '33333333-3333-4333-8333-333333333333'
const lienAjouter = (b) => b.$('[data-bind="ajouter"]')

test('LE TEST QUI COMPTE : « + Ajouter un événement » est un bouton de la page, plus un lien vers l’ancienne fenêtre (4d)', async () => {
  const d = await reponseEcran()
  const b = await monter({ ecran: async () => d })
  assert.equal(lienAjouter(b).hidden, false, 'le bouton paraît pour qui peut écrire')
  assert.equal(lienAjouter(b).tagName, 'BUTTON', 'un bouton, pas un lien')
  assert.equal(lienAjouter(b).getAttribute('href'), null, 'il ne mène nulle part ailleurs')
  assert.match(lienAjouter(b).textContent, /Ajouter un événement/)
  // La classe du bouton principal V5 (`ui.css`) : `btn-primary` n'existe que
  // dans l'ancienne feuille, que cette page ne charge pas (review du lien).
  assert.match(lienAjouter(b).className, /\bbtn--primary\b/)
  assert.doesNotMatch(lienAjouter(b).className, /\bbtn-primary\b/)
})

test('LE TEST QUI COMPTE : changer de logement — masqué pendant la lecture, puis il revient, panneau fermé et brouillon oublié', async () => {
  // Pendant la lecture du nouveau logement, la page ne se repeint pas : un
  // bouton resté visible ajouterait sur l'ANCIEN logement, sous un sélecteur
  // qui dit le nouveau (review du lien, constat 2 ; vaut toujours en 4d).
  const d = await reponseEcran()
  let liberer
  const attente = new Promise(r => { liberer = r })
  const b = await monter({ ecran: async (url) => {
    if (!/bien=/.test(url)) return d
    await attente
    return { ...d, bien: AUTRE }
  } })
  assert.equal(lienAjouter(b).hidden, false)
  // Un brouillon tapé sur le premier logement…
  await b.cliquer(lienAjouter(b))
  const nom = b.$('[data-nouvel-champ="nom"]')
  nom.value = 'Festival de jazz'
  nom.dispatchEvent(new b.w.Event('input', { bubbles: true }))
  await b.choisir(b.$('[data-bind="bien"]'), AUTRE)
  assert.equal(lienAjouter(b).hidden, true, 'masqué tant que le nouveau logement n est pas lu')
  assert.equal(b.$('[data-nouvel-champ="nom"]'), null, 'et le panneau avec lui')
  liberer()
  await b.attendre(6)
  assert.equal(lienAjouter(b).hidden, false)
  // … n'appartient qu'à ce logement-là.
  assert.equal(b.$('[data-nouvel-champ="nom"]'), null, 'le panneau ne se rouvre pas sur l autre logement')
  await b.cliquer(lienAjouter(b))
  assert.equal(b.$('[data-nouvel-champ="nom"]').value, '', 'le brouillon de l autre logement est oublié')
})

test('sans droit d’écriture, ou sans écran calculé, pas de bouton', async () => {
  const d = await reponseEcran()
  const lecteur = await monter({ ecran: async () => ({ ...d, droits_ecriture: false }) })
  assert.equal(lienAjouter(lecteur).hidden, true, 'un membre en lecture ne voit pas le bouton')
  const nonCalcule = await monter({ ecran: async () => ({ aujourdhui: '2026-11-09', biens: [{ id: 'a', nom: 'La bulle' }], bien: 'a', droits_ecriture: true, indisponible: 'bien_non_raccorde' }) })
  assert.equal(lienAjouter(nonCalcule).hidden, true, 'sans écran calculé, pas de bouton')
  // Le cache a peint l'écran (et le bouton), puis le serveur refuse : le
  // bouton s'en va avec le reste.
  const r = await import(path.join(__dirname, '..', 'shared/yield-evenements-rendu.js'))
  const refus = await monter({ cache: r.pourLeCache(d), ecran: async () => { throw Object.assign(new Error('Droit requis'), { status: 403 }) } })
  assert.equal(lienAjouter(refus).hidden, true, 'un refus du serveur ne laisse pas le bouton')
})

test('LE TEST QUI COMPTE : le calendrier et le menu YieldFlow ouvrent la PAGE, plus l’ancienne fenêtre', () => {
  const cal = lire('pages/calendrier.html')
  const ligne = cal.split('\n').find(l => l.includes("cle: 'cal.yf_events'"))
  assert.ok(ligne, 'l entree « Quand vos prix bougent » existe')
  assert.match(ligne, /page: 'evenements'/)
  assert.doesNotMatch(ligne, /evenements: '1'/, 'plus de détour par la Prédiction de prix')
  const menu = lire('components/sidebar.js')
  assert.match(menu, /href="\/apps\/yield\/evenements">/, '« Vos événements » ouvre la page')
  assert.doesNotMatch(menu, /prix\?evenements=1/)
})

// ⚠ CE TEST A CHANGÉ LE 9 DÉCEMBRE 2026 : c'est l'ÉTAPE 4 de 4d (spec §19.13).
// L'ancienne fenêtre était atteignable « jusqu'à l'étape 4 » ; elle REDIRIGE
// maintenant vers la page, qui porte tout son inventaire.
test('LE TEST QUI COMPTE : l’ancienne fenêtre redirige vers la page — le bouton y mène avec le logement, `?evenements=1` aussi', () => {
  const prix = lire('apps/yield/prix.html')
  assert.match(prix, /<a class="yp-btn-ev" id="yp-ouvrir-ev" href="\/apps\/yield\/evenements"/, 'le bouton « Quand vos prix bougent » est un lien vers la page')
  assert.doesNotMatch(prix, /id="ev-ajouter"|ouvrirPopup|yp-pop-ev/, 'la fenêtre est retirée, geste d’ajout compris')
  const page = lire('apps/yield/evenements.html')
  assert.doesNotMatch(page, /prix\?evenements=1/, 'la page n’y mène plus : elle ajoute chez elle (4d)')
  // Une adresse gardée en favori mène à la page, avec le logement s'il est
  // nommé — et un identifiant de logement valide seulement.
  assert.match(prix, /if \(q\.get\('evenements'\) === '1'\) \{\s*location\.replace\(adresseEvenements\(q\.get\('bien'\)\)\)/, '?evenements=1 redirige')
  assert.match(prix, /bien && UUID_BIEN\.test\(bien\) \? '\?' \+ new URLSearchParams\(\{ bien \}\)/, 'le logement passe, s’il est valide')
  // La page, elle, prend le logement demandé.
  assert.match(page, /const voulu = new URL\(location\.href\)\.searchParams\.get\('bien'\)/, '?bien= choisit le logement sur la page')
})

test('l’adresse de la page des événements : le logement passe s’il est un identifiant, sinon rien — jamais une adresse fabriquée', () => {
  // La fonction de la page, exécutée telle quelle (pas recopiée).
  const src = lire('apps/yield/prix.html')
  const corps = src.slice(src.indexOf('const UUID_BIEN'), src.indexOf('function lienEvenements'))
  const adresse = new Function(corps + '; return adresseEvenements')()
  const id = '22222222-2222-4222-8222-222222222222'
  assert.equal(adresse(id), '/apps/yield/evenements?bien=' + id)
  assert.equal(adresse(id.toUpperCase()), '/apps/yield/evenements?bien=' + id.toUpperCase(), 'la page des événements accepte les majuscules')
  for (const x of [null, undefined, '', 'abc', id + '&x=1', '//autre.site', 'javascript:alert(1)', ' ' + id]) {
    assert.equal(adresse(x), '/apps/yield/evenements', `« ${x} » ne doit rien ajouter à l’adresse`)
  }
})

// (La relecture au retour arrière de la Prédiction de prix reste, pour ses
// propres écritures ; l'ancienne fenêtre, elle, est retirée à l'étape 4.)
test('revenu par le bouton retour depuis la fenêtre, la page se relit (cache de pages du navigateur)', async () => {
  const d = await reponseEcran()
  const b = await monter({ ecran: async () => d })
  const avant = b.journal.fetch.length
  const ev = (persisted) => { const e = new b.w.Event('pageshow'); Object.defineProperty(e, 'persisted', { value: persisted }); return e }
  b.w.dispatchEvent(ev(false))
  await b.attendre()
  assert.equal(b.journal.fetch.length, avant, 'un affichage ordinaire ne relit pas deux fois')
  b.w.dispatchEvent(ev(true))
  await b.attendre()
  assert.equal(b.journal.fetch.length, avant + 1, 'une page restaurée se relit')
  assert.equal(b.journal.fetch.at(-1).url.split('?')[0], '/api/ecran/evenements')
})
