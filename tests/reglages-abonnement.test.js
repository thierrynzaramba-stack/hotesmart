// tests/reglages-abonnement.test.js
// RÉGLAGES V5, ÉTAPE 2b — la rubrique « Abonnement » (spec-reglages-v5.md §13).
//
// ⚠ REPRISE À L'IDENTIQUE DE `/abonnement` (décision Q7 de Thierry, 8 décembre
// 2026). Ces tests tiennent donc d'abord la PARITÉ avec l'ancienne page —
// mêmes états, mêmes gestes pour chaque état, mêmes appels à `/api/stripe` —,
// puis ce que la rubrique ajoute : un seul appel à l'ouverture, rien avant la
// garde, aucune injection, et les adresses de retour de Stripe qui mènent
// toujours au bon endroit.
//
// Sur le banc de la page (tests/outils/banc-reglages.js) : la VRAIE page, le
// VRAI module (shared/reglages-abonnement.js), les VRAIS dictionnaires. Seuls
// le réseau et la navigation vers Stripe sont doublés.

const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { monter } = require('./outils/banc-reglages')

const racine = path.join(__dirname, '..')
const lire = (p) => fs.readFileSync(path.join(racine, p), 'utf8')
const texte = (el) => (el ? el.textContent.replace(/\s+/g, ' ').trim() : '')

const ECRAN = (abonnements = [], beta = false) => ({ status: 200, corps: { beta, abonnements } })

function reseau (reponses = {}) {
  return async (u, opts = {}) => {
    const m = opts.method || 'GET'
    const r = reponses[`${m} ${u}`] || reponses[u]
    if (typeof r === 'function') return r(u, opts)
    if (r) return r
    if (u === '/api/ecran/abonnement') return ECRAN()
    return { status: 404, corps: {} }
  }
}
const ouvrir = (o = {}) => monter({ url: o.url || '/settings?onglet=abonnement', ...o, fetch: reseau(o.reponses) })
const urls = (b) => b.journal.fetch.map(f => (f.methode === 'GET' ? '' : f.methode + ' ') + f.url)
const carte = (b, id) => b.q(`.abo-carte[data-module="${id}"]`)
const gestes = (b, id) => [...carte(b, id).querySelectorAll('.rgl-gestes button')].map(x => [texte(x), x.dataset.geste || null, x.disabled])

// ─── Le budget et la garde ──────────────────────────────────────────────────

test('LE TEST QUI COMPTE (budget) : UN appel à l\'ouverture — l\'ancienne page lisait `accounts` et `subscriptions` depuis le navigateur', async () => {
  const b = await ouvrir()
  assert.deepEqual(urls(b), ['/api/ecran/abonnement'])
  for (const f of b.journal.fetch) {
    assert.equal(f.entetes.Authorization, 'Bearer jeton-a')
    assert.ok(!('X-Compte' in f.entetes), 'page non délégable : aucun en-tête de compte')
  }
  // Une autre rubrique ne lit rien de l'abonnement.
  const autre = await monter({ url: '/settings?onglet=compte', fetch: reseau() })
  assert.ok(!urls(autre).includes('/api/ecran/abonnement'))
})

test('LE TEST QUI COMPTE (sécurité) : tant que la garde n\'a pas rendu la main, la rubrique ne lit rien', async () => {
  const b = await monter({ url: '/settings?onglet=abonnement', fetch: reseau(), garde: () => new Promise(() => {}) })
  await b.attendre()
  await b.cliquer(b.q('[data-rubrique="abonnement"]'))
  assert.deepEqual(urls(b), [])
})

test('la rubrique s\'ouvre depuis la liste, à l\'ordinateur comme au téléphone', async () => {
  const b = await monter({ url: '/settings?onglet=compte', fetch: reseau() })
  await b.cliquer(b.q('[data-rubrique="abonnement"]'))
  assert.equal(b.$('zone-abonnement').hidden, false)
  assert.equal(b.$('volet-titre').textContent, 'Abonnement')
  assert.equal(b.w.location.search, '?onglet=abonnement')
  const tel = await monter({ url: '/settings', etroit: true, fetch: reseau() })
  assert.deepEqual(urls(tel), [])
  await tel.cliquer(tel.q('[data-rubrique="abonnement"]'))
  assert.equal(tel.q('.rgl').dataset.vue, 'rubrique')
  assert.deepEqual(urls(tel), ['/api/ecran/abonnement'])
})

// ─── La parité avec l'ancienne page ─────────────────────────────────────────

test('LE TEST QUI COMPTE (parité) : les quatre modules, dans l\'ordre, avec leurs prix, étiquettes et descriptions d\'avant', async () => {
  const b = await ouvrir()
  assert.equal(texte(b.q('#zone-abonnement > p.muted')), 'Activez les modules dont vous avez besoin. Essai gratuit de 15 jours sur tous les modules.')
  const cartes = b.qq('.abo-carte').map(c => c.dataset.module)
  assert.deepEqual(cartes, ['guestflow', 'menage', 'serrure', 'caution'])
  const attendu = {
    guestflow: ['GuestFlow AI', 'Requis', '19,99 € /mois (1er bien) + 9,90 €/mois par bien supplémentaire'],
    menage: ['Ménages', null, '6,90 € /mois par bien'],
    serrure: ['Serrures connectées', null, '9,99 € /mois jusqu’à 5 serrures (+2,99 €/mois au-delà)'],
    caution: ['Caution CB voyageur', 'Bientôt', '9,99 € /mois par bien']
  }
  for (const [id, [titre, tag, prix]] of Object.entries(attendu)) {
    const c = carte(b, id)
    assert.equal(texte(c.querySelector('.abo-titre')), titre)
    assert.equal(texte(c.querySelector('.abo-tag')) || null, tag)
    assert.equal(texte(c.querySelector('.abo-prix')), prix)
    assert.equal(texte(c.querySelector('.abo-etat')), 'Non activé')
  }
  assert.ok(carte(b, 'guestflow').classList.contains('abo-carte--requis'))
  assert.match(texte(carte(b, 'guestflow').querySelector('.abo-desc')), /^Agent IA qui répond automatiquement aux voyageurs/)
})

test('LE TEST QUI COMPTE (parité) : pour CHAQUE état, les mêmes gestes que l\'ancienne page', async () => {
  // La table de `renderCard` d'avant (pages/abonnement.html, b07ba4bd), état par état.
  const cas = [
    [null, false, [['Démarrer mon essai gratuit', 'demarrer', false]]],
    ['canceled', false, [['Démarrer mon essai gratuit', 'demarrer', false]]],
    ['incomplete_expired', false, [['Démarrer mon essai gratuit', 'demarrer', false]]],
    ['trialing', false, [['Gérer le paiement', 'portail', false], ['Annuler', 'annuler', false]]],
    ['active', false, [['Gérer le paiement', 'portail', false], ['Annuler', 'annuler', false]]],
    ['active', true, [['Gérer le paiement', 'portail', false]]],
    ['past_due', false, [['Mettre à jour la CB', 'portail', false]]],
    ['unpaid', false, [['Mettre à jour la CB', 'portail', false]]],
    ['incomplete', false, [['Gérer le paiement', 'portail', false]]]
  ]
  for (const [status, finPeriode, attendus] of cas) {
    const lignes = status ? [{ module: 'menage', status, cancel_at_period_end: finPeriode }] : []
    const b = await ouvrir({ reponses: { '/api/ecran/abonnement': ECRAN(lignes) } })
    assert.deepEqual(gestes(b, 'menage'), attendus, `${status} / fin de période ${finPeriode}`)
  }
  // La Caution n'a qu'un bouton inerte, quel que soit son état.
  const b = await ouvrir({ reponses: { '/api/ecran/abonnement': ECRAN([{ module: 'caution', status: 'active' }]) } })
  assert.deepEqual(gestes(b, 'caution'), [['Bientôt disponible', null, true]])
})

test('parité : l\'état en mot et l\'échéance, comme avant (dates dans la langue de l\'écran)', async () => {
  const b = await ouvrir({ reponses: { '/api/ecran/abonnement': ECRAN([
    { module: 'guestflow', status: 'trialing', trial_ends_at: '2026-12-20T10:00:00Z', quantity: 3 },
    { module: 'menage', status: 'active', current_period_end: '2027-01-05T10:00:00Z', cancel_at_period_end: false, quantity: 2 },
    { module: 'serrure', status: 'active', current_period_end: '2027-01-05T10:00:00Z', cancel_at_period_end: true, quantity: 7 }
  ]) } })
  const meta = (id) => [...carte(b, id).querySelectorAll('.abo-meta')].map(texte)
  assert.equal(texte(carte(b, 'guestflow').querySelector('.abo-etat')), 'Essai gratuit')
  assert.deepEqual(meta('guestflow'), ['Essai jusqu’au 20/12/2026', 'Quantité : 3 biens'])
  assert.equal(texte(carte(b, 'menage').querySelector('.abo-etat')), 'Actif')
  assert.deepEqual(meta('menage'), ['Prochain renouvellement le 05/01/2027', 'Quantité : 2 biens'])
  assert.deepEqual(meta('serrure'), ['Se termine le 05/01/2027', 'Quantité : 7 serrures'])

  const echec = await ouvrir({ reponses: { '/api/ecran/abonnement': ECRAN([{ module: 'menage', status: 'past_due' }]) } })
  assert.equal(texte(carte(echec, 'menage').querySelector('.abo-etat')), 'Paiement en échec')
  assert.deepEqual([...carte(echec, 'menage').querySelectorAll('.abo-meta')].map(texte), ['Mettez à jour votre moyen de paiement pour réactiver le service.'])
})

test('un compte en beta ne voit AUCUNE offre, et une lecture en panne le DIT (jamais « Démarrer mon essai » à un hôte peut-être abonné)', async () => {
  const beta = await ouvrir({ reponses: { '/api/ecran/abonnement': ECRAN([], true) } })
  assert.equal(beta.$('abo-beta').hidden, false)
  assert.equal(texte(beta.$('abo-beta')), 'Votre compte est en beta : aucun paiement requis. Toutes les fonctionnalités sont accessibles sans abonnement.')
  assert.equal(beta.qq('.abo-carte').length, 0)
  for (const reponse of [{ status: 200, corps: { beta: false, abonnements: null } }, { status: 200, corps: { beta: null, abonnements: [] } }, { status: 500, corps: {} }, () => { throw new Error('hors ligne') }]) {
    const b = await ouvrir({ reponses: { '/api/ecran/abonnement': reponse } })
    assert.equal(b.$('abo-erreur').hidden, false)
    assert.equal(texte(b.$('abo-erreur')), 'Erreur de chargement.')
    assert.equal(b.qq('.abo-carte').length, 0, 'aucune offre sur une lecture ratée')
    assert.equal(b.$('abo-chargement').hidden, true)
  }
})

// ─── Les gestes, les mêmes appels qu'avant ──────────────────────────────────

test('LE TEST QUI COMPTE : « Démarrer » demande la quantité, l\'envoie BORNÉE comme le serveur, puis part chez Stripe', async () => {
  const b = await ouvrir({ reponses: { 'POST /api/stripe?action=create_checkout': { status: 200, corps: { url: 'https://checkout.stripe.test/s/1' } } } })
  await b.cliquer(carte(b, 'serrure').querySelector('[data-geste="demarrer"]'))
  assert.ok(b.$('abo-fenetre').classList.contains('open'))
  assert.equal(texte(b.$('abo-q-titre')), 'Combien de serrures ?')
  assert.equal(texte(b.$('abo-q-desc')), 'Forfait 9,99 € pour les 5 premières serrures, 2,99 € par serrure au-delà. Essai 15 jours.')
  assert.equal(b.$('abo-q-nombre').value, '1')
  b.$('abo-q-nombre').value = '80'
  await b.cliquer(b.$('abo-q-confirmer'))
  const envoi = b.journal.fetch.at(-1)
  assert.equal(envoi.url, '/api/stripe?action=create_checkout')
  assert.deepEqual(envoi.corps, { action: 'create_checkout', module: 'serrure', quantity: 50 })
  assert.deepEqual(b.journal.navigations, ['https://checkout.stripe.test/s/1'])
  // Les deux autres aides, et la quantité par défaut si le champ est vide.
  const g = await ouvrir()
  await g.cliquer(carte(g, 'guestflow').querySelector('[data-geste="demarrer"]'))
  assert.equal(texte(g.$('abo-q-desc')), '19,99 € pour le 1er bien, 9,90 € par bien supplémentaire. Essai gratuit 15 jours.')
  await g.cliquer(g.$('abo-q-annuler'))
  await g.cliquer(carte(g, 'menage').querySelector('[data-geste="demarrer"]'))
  assert.equal(texte(g.$('abo-q-titre')), 'Combien de biens ?')
  assert.equal(texte(g.$('abo-q-desc')), 'Indiquez le nombre de biens. Essai gratuit 15 jours.')
})

test('« Démarrer » : un refus du serveur se lit (échappé), la fenêtre se ferme, rien ne part chez Stripe ; un réseau coupé aussi', async () => {
  const b = await ouvrir({ reponses: { 'POST /api/stripe?action=create_checkout': { status: 400, corps: { error: '<b>Vous avez déjà une souscription active pour ce module.</b>' } } } })
  await b.cliquer(carte(b, 'menage').querySelector('[data-geste="demarrer"]'))
  b.$('abo-q-nombre').value = '0'
  await b.cliquer(b.$('abo-q-confirmer'))
  assert.deepEqual(b.journal.fetch.at(-1).corps, { action: 'create_checkout', module: 'menage', quantity: 1 })
  assert.equal(texte(b.$('msg-abonnement')), '<b>Vous avez déjà une souscription active pour ce module.</b>')
  assert.equal(b.$('msg-abonnement').querySelectorAll('b').length, 0)
  assert.ok(!b.$('abo-fenetre').classList.contains('open'))
  assert.deepEqual(b.journal.navigations, [])
  assert.equal(b.$('abo-q-confirmer').disabled, false)
  assert.equal(texte(b.$('abo-q-confirmer')), 'Démarrer mon essai')

  const coupe = await ouvrir({ reponses: { 'POST /api/stripe?action=create_checkout': () => { throw new Error('hors ligne') } } })
  await coupe.cliquer(carte(coupe, 'menage').querySelector('[data-geste="demarrer"]'))
  await coupe.cliquer(coupe.$('abo-q-confirmer'))
  assert.equal(texte(coupe.$('msg-abonnement')), 'Erreur réseau. Réessayez.')
  assert.deepEqual(coupe.journal.navigations, [])
})

test('la fenêtre se ferme par Annuler, par Échap et par un clic à côté, sans rien envoyer', async () => {
  const b = await ouvrir()
  const avant = b.journal.fetch.length
  const ouvrirLa = () => b.cliquer(carte(b, 'menage').querySelector('[data-geste="demarrer"]'))
  await ouvrirLa(); await b.cliquer(b.$('abo-q-annuler'))
  assert.ok(!b.$('abo-fenetre').classList.contains('open'))
  await ouvrirLa(); b.d.dispatchEvent(new b.w.KeyboardEvent('keydown', { key: 'Escape' }))
  assert.ok(!b.$('abo-fenetre').classList.contains('open'))
  await ouvrirLa(); await b.cliquer(b.$('abo-fenetre'))
  assert.ok(!b.$('abo-fenetre').classList.contains('open'))
  assert.equal(b.journal.fetch.length, avant)
})

test('LE TEST QUI COMPTE : « Annuler » DEMANDE confirmation ; un refus n\'envoie rien ; une annulation acceptée relit l\'état', async () => {
  let accepte = false
  const etat = [{ module: 'guestflow', status: 'active', current_period_end: '2027-01-05T10:00:00Z', cancel_at_period_end: false }]
  const b = await ouvrir({
    confirmer: () => accepte,
    reponses: {
      '/api/ecran/abonnement': () => ECRAN(etat),
      'POST /api/stripe?action=cancel_subscription': () => { etat[0].cancel_at_period_end = true; return { status: 200, corps: { success: true } } }
    }
  })
  const avant = b.journal.fetch.length
  await b.cliquer(carte(b, 'guestflow').querySelector('[data-geste="annuler"]'))
  assert.equal(b.journal.fetch.length, avant)
  assert.equal(b.journal.confirmations[0], 'Êtes-vous sûr de vouloir annuler cet abonnement ? Vous conserverez l’accès jusqu’à la fin de la période en cours.')
  accepte = true
  await b.cliquer(carte(b, 'guestflow').querySelector('[data-geste="annuler"]'))
  assert.deepEqual(urls(b).slice(avant), ['POST /api/stripe?action=cancel_subscription', '/api/ecran/abonnement'])
  assert.deepEqual(b.journal.fetch[avant].corps, { action: 'cancel_subscription', module: 'guestflow' })
  assert.equal(texte(b.$('msg-abonnement')), 'Annulation enregistrée. Vous conservez l’accès jusqu’à la fin de la période.')
  assert.deepEqual(gestes(b, 'guestflow'), [['Gérer le paiement', 'portail', false]])
  assert.deepEqual([...carte(b, 'guestflow').querySelectorAll('.abo-meta')].map(texte), ['Se termine le 05/01/2027'])
})

test('« Annuler » refusé par le serveur : son message, et le bouton revient', async () => {
  const b = await ouvrir({ reponses: {
    '/api/ecran/abonnement': ECRAN([{ module: 'menage', status: 'trialing' }]),
    'POST /api/stripe?action=cancel_subscription': { status: 404, corps: { error: 'Aucune souscription active' } }
  } })
  const bouton = carte(b, 'menage').querySelector('[data-geste="annuler"]')
  await b.cliquer(bouton)
  assert.equal(texte(b.$('msg-abonnement')), 'Aucune souscription active')
  assert.equal(bouton.disabled, false)
})

test('« Gérer le paiement » et « Mettre à jour la CB » ouvrent le portail Stripe ; un refus se lit', async () => {
  const b = await ouvrir({ reponses: {
    '/api/ecran/abonnement': ECRAN([{ module: 'guestflow', status: 'trialing' }, { module: 'menage', status: 'past_due' }]),
    'POST /api/stripe?action=portal': { status: 200, corps: { url: 'https://billing.stripe.test/p/1' } }
  } })
  await b.cliquer(carte(b, 'menage').querySelector('[data-geste="portail"]'))
  assert.deepEqual(b.journal.fetch.at(-1).corps, { action: 'portal' })
  assert.deepEqual(b.journal.navigations, ['https://billing.stripe.test/p/1'])
  const ko = await ouvrir({ reponses: {
    '/api/ecran/abonnement': ECRAN([{ module: 'guestflow', status: 'trialing' }]),
    'POST /api/stripe?action=portal': { status: 404, corps: { error: 'Aucun compte de facturation trouvé' } }
  } })
  await ko.cliquer(carte(ko, 'guestflow').querySelector('[data-geste="portail"]'))
  assert.equal(texte(ko.$('msg-abonnement')), 'Aucun compte de facturation trouvé')
  assert.deepEqual(ko.journal.navigations, [])
  const vide = await ouvrir({ reponses: {
    '/api/ecran/abonnement': ECRAN([{ module: 'guestflow', status: 'trialing' }]),
    'POST /api/stripe?action=portal': { status: 500, corps: {} }
  } })
  await vide.cliquer(carte(vide, 'guestflow').querySelector('[data-geste="portail"]'))
  assert.equal(texte(vide.$('msg-abonnement')), 'Le portail de paiement n’a pas pu s’ouvrir.')
})

test('recette du 9 décembre 2026 (décision de Thierry) : une PANNE de Stripe (5xx) ne montre jamais son message brut — l\'hôte lit la phrase traduite, sur les trois gestes', async () => {
  // Vu sur staging : « You must provide one of `price` or `price_data` for
  // each line item when using prices. », affiché tel quel sous les cartes.
  const BRUT = 'You must provide one of `price` or `price_data` for each line item when using prices.'
  const essai = await ouvrir({ reponses: { 'POST /api/stripe?action=create_checkout': { status: 500, corps: { error: BRUT } } } })
  await essai.cliquer(carte(essai, 'guestflow').querySelector('[data-geste="demarrer"]'))
  await essai.cliquer(essai.$('abo-q-confirmer'))
  assert.equal(texte(essai.$('msg-abonnement')), 'Impossible d’ouvrir le paiement pour le moment.')
  assert.deepEqual(essai.journal.navigations, [])

  const ann = await ouvrir({ reponses: {
    '/api/ecran/abonnement': ECRAN([{ module: 'guestflow', status: 'trialing' }]),
    'POST /api/stripe?action=cancel_subscription': { status: 500, corps: { error: BRUT } }
  } })
  await ann.cliquer(carte(ann, 'guestflow').querySelector('[data-geste="annuler"]'))
  assert.equal(texte(ann.$('msg-abonnement')), 'Une erreur est survenue.')

  const port = await ouvrir({ reponses: {
    '/api/ecran/abonnement': ECRAN([{ module: 'guestflow', status: 'trialing' }]),
    'POST /api/stripe?action=portal': { status: 502, corps: { error: BRUT } }
  } })
  await port.cliquer(carte(port, 'guestflow').querySelector('[data-geste="portail"]'))
  assert.equal(texte(port.$('msg-abonnement')), 'Le portail de paiement n’a pas pu s’ouvrir.')

  // En anglais aussi : la phrase vient du dictionnaire, pas du serveur.
  const en = await ouvrir({ langue: 'en', reponses: { 'POST /api/stripe?action=create_checkout': { status: 500, corps: { error: BRUT } } } })
  await en.cliquer(carte(en, 'guestflow').querySelector('[data-geste="demarrer"]'))
  await en.cliquer(en.$('abo-q-confirmer'))
  assert.equal(texte(en.$('msg-abonnement')), 'The payment cannot be opened right now.')
})

test('LE TEST QUI COMPTE (sécurité) : un état inconnu ou une quantité venue du serveur ne peuvent pas injecter de balise', async () => {
  const b = await ouvrir({ reponses: { '/api/ecran/abonnement': ECRAN([{ module: 'menage', status: '<img src=x onerror="window.__pirate=1">', quantity: '<b>3</b>' }]) } })
  const c = carte(b, 'menage')
  assert.equal(c.querySelectorAll('img, b').length, 0)
  assert.equal(texte(c.querySelector('.abo-etat')), '<img src=x onerror="window.__pirate=1">')
  assert.match(texte(c), /Quantité : <b>3<\/b> biens/)
  assert.equal(b.w.__pirate, undefined)
})

// ─── Le retour de Stripe ────────────────────────────────────────────────────

test('LE TEST QUI COMPTE : au retour de Stripe, le bandeau se dit une fois, avec le NOM du module, puis l\'adresse est nettoyée', async () => {
  const b = await ouvrir({ url: '/settings?onglet=abonnement&success=true&module=menage' })
  assert.equal(texte(b.$('msg-abonnement')), 'Votre essai gratuit a démarré pour Ménages. Vous pouvez gérer vos abonnements ci-dessous.')
  assert.ok(b.$('msg-abonnement').classList.contains('rgl-msg--ok'))
  assert.equal(b.w.location.search, '?onglet=abonnement')
  // Revenir sur la rubrique ne le redit pas, et ne le laisse pas affiché
  // (relecture 1, constat 4 : ce test le masquait à la main).
  await b.cliquer(b.q('[data-rubrique="compte"]'))
  await b.cliquer(b.q('[data-rubrique="abonnement"]'))
  assert.equal(b.$('msg-abonnement').hidden, true)

  const inconnu = await ouvrir({ url: '/settings?onglet=abonnement&success=true&module=<b>x</b>' })
  assert.equal(texte(inconnu.$('msg-abonnement')), 'Votre essai gratuit a démarré. Vous pouvez gérer vos abonnements ci-dessous.')
  const abandon = await ouvrir({ url: '/settings?onglet=abonnement&canceled=true&module=guestflow' })
  assert.equal(texte(abandon.$('msg-abonnement')), 'Vous avez annulé le processus de paiement. Vous pouvez réessayer à tout moment.')
  assert.ok(abandon.$('msg-abonnement').classList.contains('rgl-msg--warn'), 'en orange, comme avant')
  const rien = await ouvrir()
  assert.equal(rien.$('msg-abonnement').hidden, true)
})

function renvoi (fichier, adresse) {
  const html = lire(fichier)
  const code = html.match(/<script>([\s\S]*?)<\/script>/)[1]
  const u = new URL(adresse, 'https://hotesmart.test')
  const vers = []
  const location = { search: u.search, hash: u.hash, replace: (x) => vers.push(x) }
  new Function('location', 'URLSearchParams', code)(location, URLSearchParams)
  return { vers, html }
}

test('LE TEST QUI COMPTE : `/pages/abonnement.html` — où Stripe revient — renvoie à la rubrique avec `success`, `canceled` et un module CONNU, et rien d\'autre', () => {
  const f = 'pages/abonnement.html'
  assert.deepEqual(renvoi(f, '/pages/abonnement.html').vers, ['/settings?onglet=abonnement'])
  assert.deepEqual(renvoi(f, '/pages/abonnement.html?success=true&module=guestflow').vers, ['/settings?onglet=abonnement&success=true&module=guestflow'])
  assert.deepEqual(renvoi(f, '/pages/abonnement.html?canceled=true&module=menage&x=1').vers, ['/settings?onglet=abonnement&canceled=true&module=menage'])
  assert.deepEqual(renvoi(f, '/abonnement?success=true&module=<script>').vers, ['/settings?onglet=abonnement&success=true'])
  const { html } = renvoi(f, '/abonnement')
  assert.ok(!/\bimport\b|supabase|\/api\/stripe|fetch\(/.test(html), 'le renvoi ne porte plus aucune fonction')
  assert.match(html, /\[hidden\] \{ display: none !important; \}/)
  // `/abonnement` est toujours servie par ce fichier, et Stripe y revient toujours.
  const { rewrites } = JSON.parse(lire('vercel.json'))
  assert.ok(rewrites.some(r => r.source === '/abonnement' && r.destination === '/pages/abonnement'))
  const stripe = lire('api/stripe.js')
  assert.match(stripe, /success_url: APP_URL \+ '\/pages\/abonnement\.html\?success=true&module=' \+ mod/)
  assert.match(stripe, /cancel_url: APP_URL \+ '\/pages\/abonnement\.html\?canceled=true&module=' \+ mod/)
  assert.match(stripe, /return_url: APP_URL \+ '\/pages\/abonnement\.html'/)
})

test('les liens vers l\'abonnement mènent à la rubrique : la liste des Réglages et le bandeau d\'incitation', () => {
  assert.match(lire('pages/settings.html'), /<a class="rgl-rubrique" href="\/settings\?onglet=abonnement" data-rubrique="abonnement">/)
  assert.match(lire('components/onboarding-banner.js'), /cta: 'Voir les offres', href: '\/settings\?onglet=abonnement'/)
})

// ─── Le texte ───────────────────────────────────────────────────────────────

test('chaque clé `reglages.abo_*` — familles construites comprises — existe dans les trois langues, sans emoji', async () => {
  const R = await import('../shared/reglages-abonnement.js')
  const cles = new Set([...(lire('pages/settings.html') + lire('shared/reglages-abonnement.js')).matchAll(/reglages\.abo_[a-z0-9_]+/g)].map(m => m[0]).filter(k => !k.endsWith('_')))
  for (const m of R.MODULES) for (const s of ['titre', 'prix', 'detail', 'desc']) cles.add(`reglages.abo_${m.id}_${s}`)
  for (const m of R.MODULES) { cles.add('reglages.abo_unite_' + m.unite); if (m.aide) cles.add('reglages.abo_aide_' + m.aide) }
  for (const s of ['none', 'trialing', 'active', 'past_due', 'canceled', 'incomplete', 'incomplete_expired', 'unpaid']) cles.add('reglages.abo_statut_' + s)
  for (const l of ['fr', 'en', 'es']) {
    const d = JSON.parse(lire(`shared/i18n/${l}.json`))
    for (const c of cles) assert.ok(typeof d[c] === 'string' && d[c].length, `${l} : ${c}`)
    for (const [c, v] of Object.entries(d)) {
      if (c.startsWith('reglages.abo_')) assert.doesNotMatch(v, /\p{Extended_Pictographic}|[✓→]/u, `${l} : ${c}`)
    }
  }
})

test('la rubrique dans une autre langue : les textes viennent du dictionnaire (anglais)', async () => {
  const b = await monter({ url: '/settings?onglet=abonnement', langue: 'en', fetch: reseau() })
  assert.equal(texte(carte(b, 'menage').querySelector('.abo-titre')), 'Cleaning')
  assert.equal(texte(carte(b, 'menage').querySelector('.abo-prix')), '€6.90 /month per property')
  assert.deepEqual(gestes(b, 'menage'), [['Start my free trial', 'demarrer', false]])
})

test('la quantité bornée : 1 à 50, entière, comme `api/stripe.js`', async () => {
  const R = await import('../shared/reglages-abonnement.js')
  assert.deepEqual(['', '0', '-3', '2.7', '50', '51', 'abc', '12'].map(R.quantiteBornee), [1, 1, 1, 2, 50, 50, 1, 12])
})

// ─── Relecture 1 de l'étape 2b ──────────────────────────────────────────────

test('relecture 1, constat 1 (ARGENT) : un essai ne part qu\'UNE fois — le bouton reste bloqué pendant la redirection, la fenêtre ne se ferme ni ne se rouvre pendant l\'appel', async () => {
  let lacher
  const enVol = new Promise(r => { lacher = r })
  let appels = 0
  const b = await ouvrir({ reponses: { 'POST /api/stripe?action=create_checkout': async () => { appels++; await enVol; return { status: 200, corps: { url: 'https://checkout.stripe.test/s/1' } } } } })
  await b.cliquer(carte(b, 'menage').querySelector('[data-geste="demarrer"]'))
  const btn = b.$('abo-q-confirmer')
  btn.click()
  await b.attendre()
  assert.equal(btn.disabled, true)
  assert.equal(texte(btn), 'Redirection vers Stripe…')
  // Pendant l'appel : Échap, Annuler et un clic à côté ne ferment rien ;
  // « Démarrer » d'un autre module ne rouvre rien ; un second clic ne part pas.
  b.d.dispatchEvent(new b.w.KeyboardEvent('keydown', { key: 'Escape' }))
  await b.cliquer(b.$('abo-q-annuler'))
  await b.cliquer(b.$('abo-fenetre'))
  assert.ok(b.$('abo-fenetre').classList.contains('open'))
  await b.cliquer(carte(b, 'serrure').querySelector('[data-geste="demarrer"]'))
  assert.equal(texte(b.$('abo-q-titre')), 'Combien de biens ?', 'la fenêtre garde son module')
  btn.onclick()
  // Le retour du téléphone vers la liste ne la ferme pas non plus.
  await b.cliquer(b.q('[data-rubrique="compte"]'))
  assert.ok(b.$('abo-fenetre').classList.contains('open'))
  lacher()
  await b.attendre()
  assert.equal(appels, 1)
  assert.deepEqual(b.journal.navigations, ['https://checkout.stripe.test/s/1'])
  // La page part vers Stripe : le bouton RESTE bloqué (comme l'ancienne page).
  assert.equal(btn.disabled, true)
  assert.equal(texte(btn), 'Redirection vers Stripe…')
  btn.click()
  await b.attendre()
  assert.equal(appels, 1)
  // Revenir de Stripe par « précédent » (cache de navigation) rend la main.
  const retour = new b.w.Event('pageshow')
  retour.persisted = true
  b.w.dispatchEvent(retour)
  assert.equal(btn.disabled, false)
  assert.equal(texte(btn), 'Démarrer mon essai')
  assert.ok(!b.$('abo-fenetre').classList.contains('open'))
})

test('relecture 1, constat 3 : au téléphone, le retour vers la liste ferme « Combien de … ? »', async () => {
  const b = await monter({ url: '/settings', etroit: true, minuteurs: true, fetch: reseau() })
  await b.cliquer(b.q('[data-rubrique="abonnement"]'))
  await b.cliquer(carte(b, 'menage').querySelector('[data-geste="demarrer"]'))
  assert.ok(b.$('abo-fenetre').classList.contains('open'))
  await b.cliquer(b.$('btn-retour'))
  await new Promise(r => setTimeout(r, 50))
  await b.attendre()
  assert.equal(b.q('.rgl').dataset.vue, 'liste')
  assert.ok(!b.$('abo-fenetre').classList.contains('open'))
})

test('relecture 1, constat 4 : une erreur du portail ne survit pas à un aller-retour entre rubriques', async () => {
  const b = await ouvrir({ reponses: {
    '/api/ecran/abonnement': ECRAN([{ module: 'guestflow', status: 'trialing' }]),
    'POST /api/stripe?action=portal': { status: 404, corps: { error: 'Aucun compte de facturation trouvé' } }
  } })
  await b.cliquer(carte(b, 'guestflow').querySelector('[data-geste="portail"]'))
  assert.equal(b.$('msg-abonnement').hidden, false)
  await b.cliquer(b.q('[data-rubrique="compte"]'))
  await b.cliquer(b.q('[data-rubrique="abonnement"]'))
  assert.equal(b.$('msg-abonnement').hidden, true)
})

test('relecture 1, constat 8 : l\'espagnol accorde la question de la fenêtre', async () => {
  const b = await monter({ url: '/settings?onglet=abonnement', langue: 'es', fetch: reseau() })
  await b.cliquer(carte(b, 'serrure').querySelector('[data-geste="demarrer"]'))
  assert.equal(texte(b.$('abo-q-titre')), '¿Qué cantidad de cerraduras?')
})
