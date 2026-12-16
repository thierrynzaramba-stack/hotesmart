// tests/reglages-connexions.test.js
// RÉGLAGES V5, ÉTAPE 2a — la rubrique « Connexions » (spec-reglages-v5.md §11).
//
// Sur le banc de la page (tests/outils/banc-reglages.js) : la VRAIE page, le
// VRAI module de la rubrique (shared/reglages-connexions.js) et les VRAIS
// dictionnaires. Seuls le réseau et l'assistant des plateformes sont doublés.
//
// Ce que ces tests tiennent, dans l'ordre de ce qui coûterait le plus cher :
//   - AUCUNE clé ne revient à l'écran, et une clé secrète Stripe (`sk_`) ne
//     part jamais ;
//   - un message de SMS ne peut pas injecter de balise ;
//   - une bascule refusée par le serveur ne fait pas croire qu'elle a basculé ;
//   - le budget : UN appel à l'ouverture, les expéditeurs ensuite et seulement
//     si Brevo est configuré ;
//   - les adresses d'avant (`/connexions`, `?bien=`, `?airbnb_return=1`,
//     `/apps/reservation-directe/paiements`) mènent toujours au bon endroit.

const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { monter } = require('./outils/banc-reglages')

const racine = path.join(__dirname, '..')
const lire = (p) => fs.readFileSync(path.join(racine, p), 'utf8')
const texte = (el) => (el ? el.textContent.replace(/\s+/g, ' ').trim() : '')
const copie = (x) => JSON.parse(JSON.stringify(x))

const ECRAN = () => ({
  beds24: { connected: true, hasRefresh: true },
  brevo: { configured: true, enabled: true, senderEmail: 'hote@x.fr', senderName: 'Hôte' },
  seam: { configured: true, enabled: true },
  stripe: { connecte: true, mode: 'test', last4: 'AB12', webhook: 'automatique' },
  sms: [
    { id: 1, to_number: '+33600000001', message: 'Bonjour', status: 'sent', context: 'arrivee', property_id: '169567', created_at: '2026-12-07T10:00:00Z' },
    { id: 2, to_number: '+33600000002', message: 'Code', status: 'error', context: null, property_id: null, error: 'Crédit épuisé', created_at: '2026-12-06T09:00:00Z' }
  ],
  logements: [{ ref: '169567', nom: 'Cœur de vie 23' }, { ref: '209413', nom: 'La bulle' }]
})

// Le réseau : `reponses[url]` (ou `reponses['METHODE url']`) rend { status, corps }.
function reseau (reponses = {}) {
  return async (u, opts = {}) => {
    const m = opts.method || 'GET'
    const r = reponses[`${m} ${u}`] || reponses[u]
    if (typeof r === 'function') return r(u, opts)
    if (r) return r
    if (u === '/api/ecran/connexions') return { status: 200, corps: ECRAN() }
    if (u === '/api/sms?action=senders') return { status: 200, corps: { configured: true, senders: [{ email: 'hote@x.fr', name: 'Hôte' }] } }
    return { status: 404, corps: {} }
  }
}

const ouvrir = (o = {}) => monter({ url: '/settings?onglet=connexions', ...o, fetch: reseau(o.reponses) })
const urls = (b) => b.journal.fetch.map(f => (f.methode === 'GET' ? '' : f.methode + ' ') + f.url)

// ─── Le budget (§11.2, point 7) ─────────────────────────────────────────────

test('LE TEST QUI COMPTE (budget) : UN appel à l\'ouverture, puis les expéditeurs SEULEMENT si Brevo est configuré', async () => {
  const avec = await ouvrir()
  assert.deepEqual(urls(avec), ['/api/ecran/connexions', '/api/sms?action=senders'])
  assert.equal(avec.journal.assistant.length, 0, 'l\'assistant n\'est même pas chargé sans `?bien=`')

  const sansBrevo = await ouvrir({ reponses: { '/api/ecran/connexions': { status: 200, corps: { ...ECRAN(), brevo: { configured: false, enabled: false } } } } })
  assert.deepEqual(urls(sansBrevo), ['/api/ecran/connexions'])
  assert.equal(sansBrevo.$('bloc-expediteur').hidden, true)
})

test('budget : la session part avec chaque appel, et AUCUN en-tête de compte (page non délégable)', async () => {
  const b = await ouvrir()
  for (const f of b.journal.fetch) {
    assert.equal(f.entetes.Authorization, 'Bearer jeton-a', f.url)
    assert.ok(!('X-Compte' in f.entetes), f.url)
  }
})

test('budget : une autre rubrique ne lit RIEN des connexions, et revenir dessus relit l\'état (un geste a pu changer ailleurs)', async () => {
  const b = await monter({ url: '/settings?onglet=equipe', fetch: reseau() })
  assert.ok(!urls(b).includes('/api/ecran/connexions'))
  await b.cliquer(b.q('[data-rubrique="connexions"]'))
  assert.deepEqual(urls(b), ['/api/ecran/connexions', '/api/sms?action=senders'])
})

test('au téléphone : la liste, puis la rubrique, et la même lecture', async () => {
  const b = await monter({ url: '/settings', etroit: true, fetch: reseau() })
  assert.deepEqual(urls(b), [])
  await b.cliquer(b.q('[data-rubrique="connexions"]'))
  assert.equal(b.q('.rgl').dataset.vue, 'rubrique')
  assert.equal(b.$('zone-connexions').hidden, false)
  assert.equal(b.$('volet-titre').textContent, 'Connexions')
  assert.deepEqual(urls(b), ['/api/ecran/connexions', '/api/sms?action=senders'])
})

test('LE TEST QUI COMPTE (sécurité) : tant que la garde n\'a pas rendu la main, la rubrique ne lit rien', async () => {
  const b = await monter({ url: '/settings?onglet=connexions', fetch: reseau(), garde: () => new Promise(() => {}) })
  await b.attendre()
  await b.cliquer(b.q('[data-rubrique="connexions"]'))
  assert.deepEqual(urls(b), [])
})

// ─── L'affichage de l'état ──────────────────────────────────────────────────

test('l\'état : un MOT par service, jamais une couleur seule', async () => {
  const b = await ouvrir()
  assert.equal(texte(b.$('st-beds24')), 'Connecté')
  assert.equal(texte(b.$('info-beds24')), 'Jeton de renouvellement disponible — renouvellement automatique actif.')
  assert.equal(texte(b.$('st-brevo')), 'Connecté')
  assert.equal(texte(b.$('st-seam')), 'Connecté')
  assert.equal(texte(b.$('st-stripe')), 'Connecté')
  assert.deepEqual(b.qq('#st-stripe-plus .rgl-pastille').map(texte), ['Mode test', 'clé ••••AB12'])
  assert.equal(b.$('stripe-guide').hidden, true, 'connecté : le guide se replie')
  assert.equal(b.$('stripe-connecte').hidden, false)

  const rien = await ouvrir({ reponses: { '/api/ecran/connexions': { status: 200, corps: {
    beds24: { connected: false }, brevo: { configured: false, enabled: false }, seam: { configured: false, enabled: true },
    stripe: { connecte: false }, sms: [], logements: []
  } } } })
  assert.equal(texte(rien.$('st-beds24')), 'Non connecté')
  assert.equal(rien.$('info-beds24').hidden, true)
  assert.equal(texte(rien.$('st-brevo')), 'Non configuré')
  assert.equal(texte(rien.$('st-seam')), 'Non connecté')
  assert.equal(texte(rien.$('st-stripe')), 'Non connecté')
  assert.equal(rien.$('stripe-guide').hidden, false)
  assert.equal(texte(rien.$('sms-liste')), 'Aucun SMS envoyé pour l’instant.')
})

test('LE TEST QUI COMPTE : aucune clé ne revient à l\'écran — une clé enregistrée s\'affiche masquée', async () => {
  const b = await ouvrir()
  assert.match(b.$('brevo-key').value, /^•+$/)
  assert.match(b.$('seam-key').value, /^•+$/)
  assert.equal(b.$('stripe-cle').value, '')
  assert.equal(b.$('invite-code').value, '')
  for (const id of ['brevo-key', 'seam-key', 'stripe-cle', 'whsec']) {
    assert.equal(b.$(id).type, 'password', `${id} : un champ de clé ne se lit pas par-dessus l'épaule`)
  }
})

test('l\'état illisible se DIT, service par service ; et une panne de l\'écran ne laisse aucun « Vérification… »', async () => {
  const partiel = await ouvrir({ reponses: { '/api/ecran/connexions': { status: 200, corps: { ...ECRAN(), seam: null, stripe: null, sms: null } } } })
  assert.equal(texte(partiel.$('st-seam')), 'État indisponible')
  assert.equal(texte(partiel.$('st-stripe')), 'État indisponible')
  assert.equal(texte(partiel.$('st-beds24')), 'Connecté', 'les autres restent lus')
  assert.equal(texte(partiel.$('sms-liste')), 'Erreur de chargement.')
  assert.equal(texte(partiel.$('sms-total')), '—')

  // Un refus ET un réseau coupé (relecture 1, constat 5 : le second laissait
  // les quatre pastilles sur « Vérification… »).
  for (const reponse of [{ status: 500, corps: {} }, () => { throw new Error('hors ligne') }]) {
    const panne = await ouvrir({ reponses: { '/api/ecran/connexions': reponse } })
    for (const id of ['beds24', 'brevo', 'seam', 'stripe']) assert.equal(texte(panne.$('st-' + id)), 'État indisponible')
    assert.equal(panne.$('msg').hidden, false)
    assert.equal(texte(panne.$('sms-liste')), 'Erreur de chargement.')
    assert.ok(!urls(panne).includes('/api/sms?action=senders'))
    assert.equal(panne.$('brevo-enabled').disabled, true, 'on ne bascule pas ce qu\'on ne connaît pas')
  }
})

test('Stripe : « Webhook manquant » ne s\'affiche QUE s\'il manque — pas quand il a été créé à la main (défaut de l\'ancienne page)', async () => {
  const etat = (webhook) => ({ '/api/ecran/connexions': { status: 200, corps: { ...ECRAN(), stripe: { connecte: true, mode: 'live', last4: 'ZZ99', webhook } } } })
  for (const [webhook, attendu] of [['automatique', false], ['manuel', false], ['manquant', true], [null, true]]) {
    const b = await ouvrir({ reponses: etat(webhook) })
    assert.equal(b.qq('#st-stripe-plus .rgl-pastille').map(texte).includes('Webhook manquant'), attendu, String(webhook))
    assert.equal(b.qq('#st-stripe-plus .rgl-pastille').map(texte)[0], 'Mode RÉEL')
  }
})

test('Stripe : le repli « webhook manuel » montre l\'adresse et les événements, rien d\'autre', async () => {
  const b = await ouvrir({ reponses: { '/api/ecran/connexions': { status: 200, corps: { ...ECRAN(), stripe: {
    connecte: true, mode: 'test', last4: 'AB12', webhook: 'manquant',
    webhook_manuel: { url: 'https://hotesmart.test/api/book-webhook/jeton', evenements: ['checkout.session.completed', 'charge.refunded'] }
  } } } } })
  assert.equal(b.$('stripe-repli').hidden, false)
  assert.equal(texte(b.$('repli-url')), 'https://hotesmart.test/api/book-webhook/jeton')
  assert.equal(texte(b.$('repli-events')), 'checkout.session.completed, charge.refunded')
  const sans = await ouvrir()
  assert.equal(sans.$('stripe-repli').hidden, true)
})

// ─── L'historique des SMS (Q2 bis), en lecture ──────────────────────────────

test('LE TEST QUI COMPTE (sécurité) : un message de SMS ne peut pas injecter de balise — l\'ancienne page l\'injectait tel quel', async () => {
  const piege = '<img src=x onerror="window.__pirate=1"><b>gras</b>'
  const b = await ouvrir({ reponses: { '/api/ecran/connexions': { status: 200, corps: { ...ECRAN(), sms: [
    { id: 9, to_number: '<i>+33</i>', message: piege, status: 'sent', context: '<u>ctx</u>', property_id: '1', error: '<s>e</s>', created_at: '2026-12-07T10:00:00Z' }
  ], logements: [{ ref: '1', nom: '<em>Bien</em>' }] } } } })
  const liste = b.$('sms-liste')
  assert.equal(liste.querySelectorAll('img, b, i, u, s, em').length, 0)
  assert.ok(texte(liste).includes(piege), 'le message est montré, en texte')
  assert.ok(texte(liste).includes('<em>Bien</em>'))
  assert.equal(b.w.__pirate, undefined)
})

test('historique : compteurs, statut en mot, contexte, nom du logement LU DU COMPTE, erreur', async () => {
  const b = await ouvrir()
  assert.deepEqual(['sms-total', 'sms-ok', 'sms-err'].map(id => texte(b.$(id))), ['2', '1', '1'])
  const [premier, second] = b.qq('#sms-liste .rgl-sms')
  assert.match(texte(premier), /\+33600000001/)
  assert.match(texte(premier), /Bonjour/)
  assert.match(texte(premier), /Envoyé/)
  assert.match(texte(premier), /arrivee/)
  assert.match(texte(premier), /Cœur de vie 23/)
  assert.match(texte(second), /Erreur/)
  assert.match(texte(second), /Crédit épuisé/)
  // Le filtre : « Tous » puis les logements du compte, pas deux noms codés en dur.
  assert.deepEqual(copie([...b.$('sms-filtre').options].map(o => [o.value, o.textContent])),
    [['', 'Tous les logements'], ['169567', 'Cœur de vie 23'], ['209413', 'La bulle']])
})

test('historique : le filtre relit les SMS du logement choisi, et garde la liste de ses logements', async () => {
  const b = await ouvrir({ reponses: {
    '/api/sms?action=logs&property_id=209413': { status: 200, corps: { logs: [{ id: 3, to_number: '+336', message: 'Bulle', status: 'sent', property_id: '209413', created_at: '2026-12-01T08:00:00Z' }] } }
  } })
  const f = b.$('sms-filtre')
  f.value = '209413'
  f.dispatchEvent(new b.w.Event('change'))
  await b.attendre()
  assert.equal(urls(b).at(-1), '/api/sms?action=logs&property_id=209413')
  assert.equal(texte(b.$('sms-total')), '1')
  assert.match(texte(b.$('sms-liste')), /Bulle.*La bulle/)
  assert.equal(f.options.length, 3)
})

// ─── Les gestes ─────────────────────────────────────────────────────────────

test('Beds24 : un code vide ne part pas ; un code part, le champ se vide, et l\'état est RELU', async () => {
  const b = await ouvrir({ reponses: {
    'POST /api/beds24-setup': (u, opts) => {
      const c = JSON.parse(opts.body)
      if (c.action === 'setup') return { status: 200, corps: { success: true } }
      return { status: 200, corps: { connected: true, hasRefresh: false } }
    }
  } })
  const avant = b.journal.fetch.length
  await b.cliquer(b.$('btn-connect-beds24'))
  assert.equal(b.journal.fetch.length, avant)
  assert.equal(texte(b.$('msg-beds24')), 'Collez d’abord votre invite code.')

  b.$('invite-code').value = '  CODE-UNIQUE  '
  await b.cliquer(b.$('btn-connect-beds24'))
  assert.deepEqual(b.journal.fetch.slice(avant).map(f => f.corps), [{ action: 'setup', inviteCode: 'CODE-UNIQUE' }, { action: 'status' }])
  assert.equal(b.$('invite-code').value, '')
  assert.equal(texte(b.$('msg-beds24')), 'Beds24 connecté.')
  assert.match(texte(b.$('info-beds24')), /^Pas de jeton de renouvellement/)
})

test('Beds24 : un refus du serveur se lit dans la carte, et le bouton revient', async () => {
  const b = await ouvrir({ reponses: { 'POST /api/beds24-setup': { status: 400, corps: { success: false, error: 'Invite code expiré' } } } })
  b.$('invite-code').value = 'X'
  await b.cliquer(b.$('btn-connect-beds24'))
  assert.equal(texte(b.$('msg-beds24')), 'Invite code expiré')
  assert.equal(b.$('btn-connect-beds24').disabled, false)
  assert.equal(texte(b.$('btn-connect-beds24')), 'Connecter')
})

test('LE TEST QUI COMPTE : Brevo — la clé masquée ne repart JAMAIS comme une clé ; une vraie clé part, puis se masque', async () => {
  const b = await ouvrir({ reponses: { 'POST /api/sms': { status: 200, corps: { success: true } } } })
  const avant = b.journal.fetch.length
  await b.cliquer(b.$('btn-save-brevo'))
  assert.equal(b.journal.fetch.length, avant, 'les points du masque ne sont pas une clé')
  assert.equal(texte(b.$('msg-brevo')), 'Saisissez une clé API valide.')

  b.$('brevo-key').value = ' xkeysib-nouvelle '
  await b.cliquer(b.$('btn-save-brevo'))
  assert.deepEqual(b.journal.fetch[avant].corps, { action: 'saveConfig', apiKey: 'xkeysib-nouvelle' })
  assert.match(b.$('brevo-key').value, /^•+$/)
  assert.ok(!b.d.body.innerHTML.includes('xkeysib-nouvelle'))
  assert.equal(urls(b).at(-1), '/api/sms?action=senders', 'la clé venant d\'arriver, les expéditeurs deviennent lisibles')
})

test('LE TEST QUI COMPTE : une bascule REFUSÉE par le serveur ne bascule pas (Seam et Brevo)', async () => {
  const b = await ouvrir({ reponses: {
    'POST /api/serrures': { status: 400, corps: { error: 'Aucune clé Seam' } },
    'POST /api/sms': { status: 500, corps: { success: false } }
  } })
  for (const [id, msg] of [['seam-enabled', 'msg-seam'], ['brevo-enabled', 'msg-brevo']]) {
    const sw = b.$(id)
    assert.equal(sw.getAttribute('aria-checked'), 'true')
    await b.cliquer(sw)
    assert.equal(sw.getAttribute('aria-checked'), 'true', `${id} : reste où il était`)
    assert.ok(sw.classList.contains('is-on'))
    assert.equal(b.$(msg).classList.contains('rgl-msg--err'), true)
    assert.equal(sw.disabled, false)
  }
  assert.equal(texte(b.$('msg-seam')), 'Aucune clé Seam')
})

test('Seam : la bascule acceptée change l\'état en mot ; une clé enregistrée se masque', async () => {
  const b = await ouvrir({ reponses: { 'POST /api/serrures': { status: 200, corps: { success: true } } } })
  await b.cliquer(b.$('seam-enabled'))
  assert.deepEqual(b.journal.fetch.at(-1).corps, { action: 'toggleConfig', enabled: false })
  assert.equal(texte(b.$('st-seam')), 'Clé enregistrée, serrures désactivées')
  assert.equal(texte(b.$('msg-seam')), 'Serrures désactivées.')
  b.$('seam-key').value = 'seam_neuve'
  await b.cliquer(b.$('btn-save-seam'))
  assert.deepEqual(b.journal.fetch.at(-1).corps, { action: 'saveConfig', apiKey: 'seam_neuve' })
  assert.match(b.$('seam-key').value, /^•+$/)
})

test('Brevo : enregistrer l\'expéditeur envoie l\'adresse CHOISIE dans la liste de Brevo', async () => {
  const b = await ouvrir({ reponses: {
    '/api/sms?action=senders': { status: 200, corps: { configured: true, senders: [{ email: 'hote@x.fr', name: 'Hôte' }, { email: 'autre@x.fr', name: 'Autre' }] } },
    'POST /api/sms': { status: 200, corps: { success: true } }
  } })
  assert.equal(b.$('brevo-sender').value, 'hote@x.fr', 'l\'adresse enregistrée est présélectionnée')
  assert.equal(texte(b.$('sender-aide')), '')
  b.$('brevo-sender').value = 'autre@x.fr'
  await b.cliquer(b.$('btn-save-sender'))
  assert.deepEqual(b.journal.fetch.at(-1).corps, { action: 'saveSender', email: 'autre@x.fr' })
  assert.equal(texte(b.$('msg-brevo')), 'Adresse d’expédition enregistrée.')
})

test('Brevo : les trois aides de l\'expéditeur — Brevo muet, aucun expéditeur, liste illisible', async () => {
  const muet = await ouvrir({ reponses: { '/api/sms?action=senders': { status: 200, corps: { configured: true, error: 'timeout' } } } })
  assert.equal(texte(muet.$('sender-aide')), 'Brevo n’a pas répondu (timeout). Réessayez dans un instant.')
  assert.equal(muet.$('brevo-sender').disabled, true)
  const aucun = await ouvrir({ reponses: { '/api/sms?action=senders': { status: 200, corps: { configured: true, senders: [] } } } })
  assert.match(texte(aucun.$('sender-aide')), /aucun expéditeur vérifié/)
  assert.equal(aucun.$('brevo-sender').disabled, true)
  const illisible = await ouvrir({ reponses: { '/api/sms?action=senders': () => { throw new Error('réseau') } } })
  assert.equal(illisible.$('bloc-expediteur').hidden, false)
  assert.equal(texte(illisible.$('sender-aide')), 'Impossible de lire vos expéditeurs : réseau')
})

test('LE TEST QUI COMPTE : Stripe — une clé secrète `sk_` est refusée AVANT l\'envoi, et l\'aide le dit dès la saisie', async () => {
  const b = await ouvrir({ reponses: { '/api/ecran/connexions': { status: 200, corps: { ...ECRAN(), stripe: { connecte: false } } } } })
  const champ = b.$('stripe-cle')
  champ.value = 'sk_live_xxx'
  champ.dispatchEvent(new b.w.Event('input'))
  assert.match(texte(b.$('stripe-aide')), /^Clé secrète refusée\. Créez une clé RESTREINTE \(rk_\)/)
  assert.ok(b.$('stripe-aide').classList.contains('rgl-erreur'))
  const avant = b.journal.fetch.length
  await b.cliquer(b.$('btn-stripe-connecter'))
  assert.equal(b.journal.fetch.length, avant, 'la clé secrète ne quitte pas le navigateur')
  assert.equal(texte(b.$('msg-stripe')), 'Clé secrète refusée : créez une clé restreinte (rk_).')
})

test('Stripe : une clé restreinte part, le champ se VIDE aussitôt, et l\'état vient de la réponse', async () => {
  const b = await ouvrir({ reponses: {
    '/api/ecran/connexions': { status: 200, corps: { ...ECRAN(), stripe: { connecte: false } } },
    'POST /api/stripe-hote': { status: 200, corps: { etat: { connecte: true, mode: 'test', last4: 'RK01', webhook: 'automatique' } } }
  } })
  b.$('stripe-cle').value = ' rk_test_abc '
  await b.cliquer(b.$('btn-stripe-connecter'))
  assert.deepEqual(b.journal.fetch.at(-1).corps, { cle: 'rk_test_abc' })
  assert.equal(b.$('stripe-cle').value, '')
  assert.equal(texte(b.$('st-stripe')), 'Connecté')
  assert.deepEqual(b.qq('#st-stripe-plus .rgl-pastille').map(texte), ['Mode test', 'clé ••••RK01'])
  assert.equal(texte(b.$('msg-stripe')), 'Compte Stripe connecté. Le webhook a été créé automatiquement.')
  assert.ok(!b.d.body.innerHTML.includes('rk_test_abc'))
})

test('Stripe : un refus garde le message du serveur, et la clé reste dans le champ pour être corrigée', async () => {
  const b = await ouvrir({ reponses: {
    '/api/ecran/connexions': { status: 200, corps: { ...ECRAN(), stripe: { connecte: false } } },
    'POST /api/stripe-hote': { status: 400, corps: { message: 'Droit manquant : Checkout Sessions' } }
  } })
  b.$('stripe-cle').value = 'rk_test_abc'
  await b.cliquer(b.$('btn-stripe-connecter'))
  assert.equal(texte(b.$('msg-stripe')), 'Droit manquant : Checkout Sessions')
  assert.equal(b.$('btn-stripe-connecter').disabled, false)
})

test('Stripe : Déconnecter DEMANDE confirmation ; un refus de confirmer n\'envoie rien', async () => {
  let accepte = false
  const b = await ouvrir({ confirmer: () => accepte, reponses: { 'DELETE /api/stripe-hote': { status: 200, corps: {} } } })
  const avant = b.journal.fetch.length
  await b.cliquer(b.$('btn-stripe-deconnecter'))
  assert.equal(b.journal.fetch.length, avant)
  assert.match(b.journal.confirmations[0], /^Déconnecter votre compte Stripe \?/)
  accepte = true
  await b.cliquer(b.$('btn-stripe-deconnecter'))
  assert.deepEqual(urls(b).slice(avant), ['DELETE /api/stripe-hote', '/api/stripe-hote'], 'puis l\'état est relu')
  assert.equal(texte(b.$('msg-stripe')), 'Compte Stripe déconnecté.')
})

test('Stripe : Remplacer rouvre le guide avec Annuler ; Annuler relit l\'état sans rien envoyer d\'autre', async () => {
  const b = await ouvrir({ reponses: { '/api/stripe-hote': { status: 200, corps: { connecte: true, mode: 'test', last4: 'AB12', webhook: 'automatique' } } } })
  await b.cliquer(b.$('btn-stripe-remplacer'))
  assert.equal(b.$('stripe-guide').hidden, false)
  assert.equal(b.$('btn-stripe-annuler').hidden, false)
  b.$('stripe-cle').value = 'rk_test_brouillon'
  const avant = b.journal.fetch.length
  await b.cliquer(b.$('btn-stripe-annuler'))
  assert.deepEqual(urls(b).slice(avant), ['/api/stripe-hote'])
  assert.equal(b.$('stripe-cle').value, '')
  assert.equal(b.$('stripe-guide').hidden, true)
})

test('Stripe : le secret du webhook manuel part, le champ se vide, et l\'état est RELU (le repli et « Webhook manquant » disparaissent)', async () => {
  // Relecture 1, constat 8 : partir d'un état où le webhook MANQUE, sinon
  // l'absence de la pastille ne prouve rien.
  const b = await ouvrir({ reponses: {
    '/api/ecran/connexions': { status: 200, corps: { ...ECRAN(), stripe: { connecte: true, mode: 'test', last4: 'AB12', webhook: 'manquant', webhook_manuel: { url: 'https://h.test/w', evenements: ['a'] } } } },
    'POST /api/stripe-hote': { status: 200, corps: {} },
    '/api/stripe-hote': { status: 200, corps: { connecte: true, mode: 'test', last4: 'AB12', webhook: 'manuel' } }
  } })
  assert.ok(b.qq('#st-stripe-plus .rgl-pastille').map(texte).includes('Webhook manquant'))
  assert.equal(b.$('stripe-repli').hidden, false)
  await b.cliquer(b.$('btn-whsec'))
  assert.equal(texte(b.$('msg-stripe')), 'Collez le secret de signature.')
  b.$('whsec').value = 'whsec_abc'
  const avant = b.journal.fetch.length
  await b.cliquer(b.$('btn-whsec'))
  assert.deepEqual(urls(b).slice(avant), ['POST /api/stripe-hote', '/api/stripe-hote'])
  assert.deepEqual(b.journal.fetch[avant].corps, { action: 'webhook_manuel', secret: 'whsec_abc' })
  assert.equal(b.$('whsec').value, '')
  assert.ok(!b.qq('#st-stripe-plus .rgl-pastille').map(texte).includes('Webhook manquant'))
  assert.equal(b.$('stripe-repli').hidden, true)
})

// ─── L'assistant des plateformes (Q6) et les adresses d'avant ───────────────

test('LE TEST QUI COMPTE (Q6) : `?bien=` ouvre l\'assistant sur CE logement, sans liste, une seule fois', async () => {
  const b = await monter({ url: '/settings?onglet=connexions&bien=b1', fetch: reseau({
    '/api/channel-property': { status: 200, corps: { properties: [{ id: 'b0', provider: 'channex' }, { id: 'b1', provider: 'beds24', migration_target_property_id: 'cx-1' }] } }
  }) })
  assert.deepEqual(urls(b), ['/api/ecran/connexions', '/api/sms?action=senders', '/api/channel-property'])
  assert.deepEqual(b.journal.assistant, [['charger'], ['openConnexions', 'b1']])
  // Revenir sur la rubrique ne le rouvre pas.
  await b.cliquer(b.q('[data-rubrique="equipe"]'))
  await b.cliquer(b.q('[data-rubrique="connexions"]'))
  assert.equal(b.journal.assistant.length, 2)
})

test('Q6 : un logement que l\'assistant ne sait pas traiter se DIT ; une liste illisible aussi', async () => {
  const inconnu = await monter({ url: '/settings?onglet=connexions&bien=b9', fetch: reseau({
    '/api/channel-property': { status: 200, corps: { properties: [{ id: 'b9', provider: 'beds24' }] } }
  }) })
  assert.equal(inconnu.$('msg-assistant').hidden, false)
  assert.equal(texte(inconnu.$('msg-assistant')), 'Ce logement n’est pas éligible à la connexion des plateformes.')
  assert.deepEqual(inconnu.journal.assistant, [['charger']])
  const panne = await monter({ url: '/settings?onglet=connexions&bien=b1', fetch: reseau({ '/api/channel-property': { status: 500, corps: {} } }) })
  assert.equal(texte(panne.$('msg-assistant')), 'Erreur de chargement des logements.')
})

test('Q6 : `?airbnb_return=1` reprend la connexion Airbnb, sans lire la liste des logements', async () => {
  const b = await monter({ url: '/settings?onglet=connexions&airbnb_return=1', fetch: reseau() })
  assert.deepEqual(b.journal.assistant, [['charger'], ['bootstrapAirbnbReturn']])
  assert.ok(!urls(b).includes('/api/channel-property'))
})

test('Q3 : `#stripe` amène à la carte Stripe', async () => {
  const b = await monter({ url: '/settings?onglet=connexions#stripe', fetch: reseau() })
  assert.deepEqual(b.journal.defilements, ['stripe'])
  const sans = await ouvrir()
  assert.deepEqual(sans.journal.defilements, [])
})

// Le script d'un renvoi, exécuté avec une adresse donnée. C'est celui qui
// appelle `location.replace(` : depuis la dette 197, un premier script note
// l'application Android (tenu par tests/app-android-renvois.test.js).
function renvoi (fichier, adresse) {
  const html = lire(fichier)
  const code = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m => m[1]).find(s => s.includes('location.replace('))
  const u = new URL(adresse, 'https://hotesmart.test')
  const vers = []
  const location = { search: u.search, hash: u.hash, replace: (x) => vers.push(x) }
  new Function('location', 'URLSearchParams', code)(location, URLSearchParams)
  return { vers, html }
}

test('LE TEST QUI COMPTE : l\'ancienne page `/connexions` renvoie à la rubrique, en gardant `bien` et `airbnb_return` — et rien d\'autre', () => {
  assert.deepEqual(renvoi('pages/connexions.html', '/pages/connexions').vers, ['/settings?onglet=connexions'])
  assert.deepEqual(renvoi('pages/connexions.html', '/pages/connexions?bien=a%20b%26c').vers, ['/settings?onglet=connexions&bien=a+b%26c'])
  assert.deepEqual(renvoi('pages/connexions.html', '/connexions?airbnb_return=1&x=<b>').vers, ['/settings?onglet=connexions&airbnb_return=1'])
  const { html } = renvoi('pages/connexions.html', '/connexions')
  assert.ok(!/\bimport\b|supabase|api_keys|fetch\(/.test(html), 'le renvoi ne porte plus aucune fonction')
  assert.match(html, /\[hidden\] \{ display: none !important; \}/)
  // `/connexions` est toujours servie par ce fichier.
  const { rewrites } = JSON.parse(lire('vercel.json'))
  assert.ok(rewrites.some(r => r.source === '/connexions' && r.destination === '/pages/connexions'))
})

test('LE TEST QUI COMPTE (Q3) : l\'ancienne page des paiements renvoie à la carte Stripe, et ne porte plus aucune fonction', () => {
  const { vers, html } = renvoi('apps/reservation-directe/paiements.html', '/apps/reservation-directe/paiements')
  assert.deepEqual(vers, ['/settings?onglet=connexions#stripe'])
  assert.match(html, /<meta http-equiv="refresh" content="0; url=\/settings\?onglet=connexions#stripe">/)
  assert.ok(!/\bimport\b|supabase|stripe-hote|fetch\(/.test(html))
})

test('les liens vers l\'assistant mènent à la rubrique : fiche du logement, retour Airbnb, Notifications', () => {
  assert.match(lire('shared/logement-fiche.js'), /href="\/settings\?onglet=connexions&amp;bien=\$\{esc\(id\)\}"/)
  assert.match(lire('pages/airbnb-retour.html'), /location\.replace\('\/settings\?onglet=connexions&airbnb_return=1'\)/)
  assert.match(lire('pages/settings.html'), /<a href="\/settings\?onglet=connexions#brevo">\$\{esc\(t\('reglages\.connecter_brevo'\)\)\}<\/a>/)
  // Plus aucun lien vers les anciennes pages, hors menu provisoire (étape 3).
  for (const f of ['shared/logement-fiche.js', 'pages/airbnb-retour.html', 'shared/logements-liste.js']) {
    assert.ok(!/["'(]\/pages\/connexions/.test(lire(f)), f)
  }
})

// ─── Le texte ───────────────────────────────────────────────────────────────

test('LE TEST QUI COMPTE : rendreRiche échappe TOUT, et l\'adresse d\'un lien vient de la page, jamais de la traduction', async () => {
  const R = await import('../shared/reglages-connexions.js')
  assert.equal(R.rendreRiche('<img src=x> **gras** `code` [ici](doc)', { doc: 'https://doc.test/?a=1&b="2"' }),
    '&lt;img src=x&gt; <b>gras</b> <code>code</code> <a href="https://doc.test/?a=1&amp;b=&quot;2&quot;" target="_blank" rel="noopener noreferrer">ici</a>')
  // Un nom de lien que la page ne fournit pas reste du texte ; une URL dans la
  // traduction n'est pas un nom.
  assert.equal(R.rendreRiche('[ici](autre) [là](javascript:alert(1))', { doc: 'x' }), 'ici [là](javascript:alert(1))')
  // Un lien interne s'ouvre sur place.
  assert.equal(R.rendreRiche('[a](i)', { i: '/settings' }), '<a href="/settings">a</a>')
  // Une valeur INTERPOLÉE dans une traduction riche (l'adresse Brevo) ne passe pas non plus.
  const b = await ouvrir({ reponses: { '/api/ecran/connexions': { status: 200, corps: { ...ECRAN(), brevo: { configured: true, enabled: true, senderEmail: '<b>x</b>@y.fr' } } } } })
  assert.equal(b.$('sender-aide').querySelectorAll('b').length, 1, 'seul le gras de la traduction')
  assert.match(texte(b.$('sender-aide')), /<b>x<\/b>@y\.fr/)
})

test('chaque texte riche trouve ses liens, dans les trois langues', () => {
  const html = lire('pages/settings.html')
  const dicos = Object.fromEntries(['fr', 'en', 'es'].map(l => [l, JSON.parse(lire(`shared/i18n/${l}.json`))]))
  const elements = [...html.matchAll(/<[a-z]+[^>]*\sdata-riche="([^"]+)"[^>]*>/g)]
  assert.ok(elements.length >= 30, 'les étapes des quatre cartes')
  for (const [balise, cle] of elements) {
    const fournis = new Set([...balise.matchAll(/data-lien-(\w+)="https:\/\/[^"]+"/g)].map(m => m[1]))
    for (const [l, d] of Object.entries(dicos)) {
      assert.ok(d[cle], `${l} : ${cle} manque`)
      const demandes = [...d[cle].matchAll(/\]\((\w+)\)/g)].map(m => m[1])
      for (const n of demandes) assert.ok(fournis.has(n), `${l} : ${cle} demande le lien « ${n} », que la page ne fournit pas`)
      assert.equal(new Set(demandes).size, fournis.size, `${l} : ${cle} n'utilise pas tous ses liens`)
      assert.equal((d[cle].match(/\*\*/g) || []).length % 2, 0, `${l} : ${cle} — gras non refermé`)
      assert.equal((d[cle].match(/`/g) || []).length % 2, 0, `${l} : ${cle} — code non refermé`)
    }
  }
})

test('chaque clé `reglages.cx_*` du module et du gabarit existe dans les trois langues, sans emoji ni ancien texte périmé', () => {
  const sources = lire('pages/settings.html') + lire('shared/reglages-connexions.js')
  const cles = [...new Set([...sources.matchAll(/reglages\.cx_[a-z0-9_]+/g)].map(m => m[0]))]
  assert.ok(cles.length > 100)
  for (const l of ['fr', 'en', 'es']) {
    const d = JSON.parse(lire(`shared/i18n/${l}.json`))
    for (const c of cles) assert.ok(typeof d[c] === 'string' && d[c].length, `${l} : ${c}`)
    for (const [c, v] of Object.entries(d)) {
      if (!c.startsWith('reglages.cx_')) continue
      assert.doesNotMatch(v, /\p{Extended_Pictographic}/u, `${l} : ${c} porte un emoji`)
    }
  }
  // L'ancienne aide disait que les réponses arrivaient dans la boîte mail :
  // c'est l'inverse depuis le circuit de retour (inbound-email).
  const fr = JSON.parse(lire('shared/i18n/fr.json'))
  assert.doesNotMatch(fr['reglages.cx_exp_aide'], /arriveront directement/)
})

test('la rubrique dans une autre langue : les textes viennent du dictionnaire (anglais)', async () => {
  const b = await monter({ url: '/settings?onglet=connexions', langue: 'en', fetch: reseau() })
  assert.equal(texte(b.$('st-beds24')), 'Connected')
  assert.equal(texte(b.q('#card-brevo .rgl-titre-carte')), 'Brevo — SMS and email')
  assert.match(b.q('[data-riche="reglages.cx_stripe_1"]').innerHTML, /<a href="https:\/\/dashboard\.stripe\.com\/apikeys"[^>]*>Open API keys<\/a>/)
})

test('un encadré qui est UN paragraphe riche reste un paragraphe (en flex, chaque mot en gras devenait une ligne)', () => {
  const css = lire('pages/settings.html').match(/<style>([\s\S]*?)<\/style>/)[1]
  const regle = css.match(/\.rgl-encadre\s*\{([^}]*)\}/)[1]
  assert.doesNotMatch(regle, /display:\s*(inline-)?flex|display:\s*grid/)
  // L'écart entre les paragraphes d'un encadré l'emporte sur `.rgl-encadre p { margin: 0 }`.
  assert.match(css, /\.rgl-encadre > :not\(:first-child\) \{ margin-top: 8px; \}/)
})

// ─── Relecture 1 de l'étape 2a ──────────────────────────────────────────────

test('relecture 1, constat 2 : recoller la clé Brevo GARDE l\'adresse d\'expédition enregistrée (l\'écran ne dit pas « Par défaut » quand le serveur garde l\'autre)', async () => {
  const b = await ouvrir({ reponses: {
    '/api/ecran/connexions': { status: 200, corps: { ...ECRAN(), brevo: { configured: true, enabled: true, senderEmail: 'b@x.fr', senderName: 'B' } } },
    '/api/sms?action=senders': { status: 200, corps: { configured: true, senders: [{ email: 'a@x.fr', name: 'A' }, { email: 'b@x.fr', name: 'B' }] } },
    'POST /api/sms': { status: 200, corps: { success: true } }
  } })
  assert.equal(b.$('brevo-sender').value, 'b@x.fr')
  b.$('brevo-key').value = 'xkeysib-nouvelle'
  await b.cliquer(b.$('btn-save-brevo'))
  assert.equal(urls(b).at(-1), '/api/sms?action=senders')
  assert.equal(b.$('brevo-sender').value, 'b@x.fr')
  assert.equal(texte(b.$('sender-aide')), '')
  // Et après un choix enregistré, c'est ce choix qui fait foi.
  b.$('brevo-sender').value = 'a@x.fr'
  await b.cliquer(b.$('btn-save-sender'))
  b.$('brevo-key').value = 'xkeysib-encore'
  await b.cliquer(b.$('btn-save-brevo'))
  assert.equal(b.$('brevo-sender').value, 'a@x.fr')
})

test('relecture 1, constat 3 : revenir sur la rubrique remet le filtre de l\'historique sur « Tous » — la liste relue est celle de tous les logements', async () => {
  const b = await ouvrir({ reponses: {
    '/api/sms?action=logs&property_id=209413': { status: 200, corps: { logs: [] } }
  } })
  const f = b.$('sms-filtre')
  f.value = '209413'
  f.dispatchEvent(new b.w.Event('change'))
  await b.attendre()
  assert.equal(texte(b.$('sms-total')), '0')
  await b.cliquer(b.q('[data-rubrique="equipe"]'))
  await b.cliquer(b.q('[data-rubrique="connexions"]'))
  assert.equal(f.value, '')
  assert.equal(texte(b.$('sms-total')), '2')
})

test('relecture 1, constat 3 : une réponse d\'historique arrivée APRÈS une demande plus récente ne l\'écrase pas', async () => {
  let lacher
  const lente = new Promise(r => { lacher = r })
  const b = await ouvrir({ reponses: {
    '/api/sms?action=logs&property_id=169567': async () => { await lente; return { status: 200, corps: { logs: [{ id: 7, to_number: '+33', message: 'VIEUX', status: 'sent', created_at: '2026-12-01T08:00:00Z' }] } } },
    '/api/sms?action=logs&property_id=209413': { status: 200, corps: { logs: [{ id: 8, to_number: '+33', message: 'RÉCENT', status: 'sent', created_at: '2026-12-02T08:00:00Z' }] } }
  } })
  const f = b.$('sms-filtre')
  f.value = '169567'
  f.dispatchEvent(new b.w.Event('change'))
  f.value = '209413'
  f.dispatchEvent(new b.w.Event('change'))
  await b.attendre()
  lacher()
  await b.attendre()
  assert.match(texte(b.$('sms-liste')), /RÉCENT/)
  assert.doesNotMatch(texte(b.$('sms-liste')), /VIEUX/)
})

test('relecture 1, constat 4 : sans clé Brevo, la bascule SMS est inerte ; elle s\'ouvre quand la clé arrive', async () => {
  const b = await ouvrir({ reponses: {
    '/api/ecran/connexions': { status: 200, corps: { ...ECRAN(), brevo: { configured: false, enabled: false } } },
    'POST /api/sms': { status: 200, corps: { success: true } }
  } })
  const sw = b.$('brevo-enabled')
  assert.equal(sw.disabled, true)
  const avant = b.journal.fetch.length
  sw.onclick()
  await b.attendre()
  assert.equal(b.journal.fetch.length, avant, 'aucun « SMS activé » sans clé')
  assert.equal(texte(b.$('st-brevo')), 'Non configuré')
  b.$('brevo-key').value = 'xkeysib-neuve'
  await b.cliquer(b.$('btn-save-brevo'))
  assert.equal(sw.disabled, false)
  assert.equal(sw.getAttribute('aria-checked'), 'true')
  // Après une bascule, elle reste utilisable.
  await b.cliquer(sw)
  assert.equal(sw.disabled, false)
  assert.equal(sw.getAttribute('aria-checked'), 'false')
})

test('relecture 1, constat 12 : « Actualiser » relit l\'historique du logement choisi ; Seam garde ses serrures supportées et son tarif', async () => {
  const b = await ouvrir({ reponses: {
    '/api/sms?action=logs': { status: 200, corps: { logs: [] } },
    '/api/sms?action=logs&property_id=169567': { status: 200, corps: { logs: [] } }
  } })
  await b.cliquer(b.$('btn-sms-actualiser'))
  assert.equal(urls(b).at(-1), '/api/sms?action=logs')
  b.$('sms-filtre').value = '169567'
  await b.cliquer(b.$('btn-sms-actualiser'))
  assert.equal(urls(b).at(-1), '/api/sms?action=logs&property_id=169567')
  assert.equal(texte(b.$('btn-sms-actualiser')), 'Actualiser')
  const seam = texte(b.$('card-seam'))
  assert.match(seam, /Igloo Home, Nuki, Yale, August, Schlage, Tedee/)
  assert.match(seam, /gratuit jusqu’à 1000 appels par mois/)
})

test('le lien « Connecter Brevo » des Notifications ouvre la rubrique Connexions SUR PLACE', async () => {
  const b = await monter({
    url: '/settings?onglet=notifications',
    fetch: reseau(),
    etatPush: { ok: true, pret: true, appareils: [], contacts: { brevo: false, biens: [], liste: [] } }
  })
  const lien = b.q('#n-brevo a')
  assert.ok(lien, 'le lien est affiché quand Brevo manque')
  assert.equal(lien.getAttribute('href'), '/settings?onglet=connexions#brevo')
  // ⚠ jsdom ne suit pas les liens : sans `defaultPrevented`, le test passerait
  // aussi pour un lien qui recharge toute la page.
  const clic = new b.w.MouseEvent('click', { bubbles: true, cancelable: true })
  lien.dispatchEvent(clic)
  await b.attendre()
  assert.equal(clic.defaultPrevented, true, 'la page ne se recharge pas')
  assert.equal(b.$('zone-connexions').hidden, false)
  assert.equal(b.$('volet-titre').textContent, 'Connexions')
  assert.ok(urls(b).includes('/api/ecran/connexions'))
  assert.equal(b.w.location.search, '?onglet=connexions')
})

test('recette du 9 décembre 2026 : « Connecter Brevo » ouvre Connexions SUR LA CARTE BREVO, après le haut de page — et une seule fois', async () => {
  // Avant : la rubrique gardait la hauteur des Notifications, et on arrivait
  // au milieu de la carte Brevo, titre caché.
  const b = await monter({
    url: '/settings?onglet=notifications',
    fetch: reseau(),
    etatPush: { ok: true, pret: true, appareils: [], contacts: { brevo: false, biens: [], liste: [] } }
  })
  const avant = b.journal.ordreDefilements.length
  b.q('#n-brevo a').dispatchEvent(new b.w.MouseEvent('click', { bubbles: true, cancelable: true }))
  await b.attendre()
  assert.deepEqual(b.journal.defilements, ['card-brevo'])
  // ⚠ L'ORDRE est le défaut de la recette : la carte puis le haut de page
  // ramènerait en haut de la rubrique (relecture des correctifs, T1).
  assert.deepEqual(b.journal.ordreDefilements.slice(avant), ['haut', 'card-brevo'], 'le haut de page d\'abord, puis la carte')
  // La demande est consommée : revenir à Connexions par le menu ne redescend pas.
  await b.cliquer(b.q('[data-rubrique="compte"]'))
  await b.cliquer(b.q('[data-rubrique="connexions"]'))
  assert.deepEqual(b.journal.defilements, ['card-brevo'])
})

test('recette du 9 décembre 2026 : `#brevo` dans l\'adresse (lien ouvert dans un onglet) amène à la carte Brevo, comme `#stripe` à la carte Stripe', async () => {
  const b = await monter({ url: '/settings?onglet=connexions#brevo', fetch: reseau() })
  assert.deepEqual(b.journal.defilements, ['card-brevo'])
  const c = await monter({ url: '/settings?onglet=connexions', fetch: reseau() })
  assert.deepEqual(c.journal.defilements, [], 'sans ancre, la rubrique reste en haut')
})

test('recette du 9 décembre 2026 : au téléphone, le menu des logements des derniers SMS ne dépasse jamais de sa carte', () => {
  // Il prend la largeur du nom de logement le plus long (`width: auto`).
  const regle = lire('pages/settings.html').match(/\.rgl select\.rgl-filtre \{([^}]*)\}/)
  assert.ok(regle, 'la règle du menu existe')
  assert.match(regle[1], /max-width:\s*100%/)
})

test('revérification du 9 décembre 2026 : la RANGÉE du menu peut descendre sous sa largeur de contenu — sinon max-width: 100 % ne borne rien', () => {
  // Mesuré à 390 px sur staging : menu de 314 px dans une carte de 294 px,
  // avec la règle ci-dessus en place. La rangée (`.rgl-gestes`, élément flex
  // de `.rgl-tete-carte`) gardait `min-width: auto`, donc la largeur du menu.
  const page = lire('pages/settings.html')
  const regle = page.match(/\.rgl-tete-carte > \.rgl-gestes \{([^}]*)\}/)
  assert.ok(regle, 'la règle de la rangée existe')
  assert.match(regle[1], /min-width:\s*0/)
  assert.match(regle[1], /max-width:\s*100%/)
  // Et le menu vit bien dans cette rangée, dans cet en-tête.
  assert.match(page, /<div class="rgl-tete-carte">[\s\S]{0,600}<div class="rgl-gestes">\s*<select class="f rgl-filtre" id="sms-filtre"/)
})

test('décision de Thierry (8 décembre 2026) : sur /logements vide, « Relier Airbnb ou Booking.com » mène à la CRÉATION d\'un logement, et l\'aide dit pourquoi', async () => {
  // La rubrique Connexions ne porte plus Airbnb ni Booking (Q5) : une
  // plateforme se relie depuis la fiche d'un logement, qui doit exister.
  const M = await import('../shared/logements-liste.js')
  const { JSDOM } = require('jsdom')
  const d = new JSDOM(`<div id="c">${M.etatHtml('vide', { peutAjouter: true })}</div>`).window.document
  const relier = d.querySelector('[data-i18n="logements.vide_connecter"]')
  assert.equal(relier.getAttribute('href'), '/logements/nouveau')
  const fr = JSON.parse(lire('shared/i18n/fr.json'))
  assert.equal(fr['logements.vide_aide'], 'Créez le logement, puis reliez-le à Airbnb ou Booking depuis sa fiche.')
  assert.equal(fr['logements.vide_connecter'], 'Relier Airbnb ou Booking.com')
})
