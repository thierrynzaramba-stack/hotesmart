// tests/reglages-v5.test.js — la page Réglages V5, étape 1 (coquille, Mon
// compte, Équipe et droits, Notifications).
// Spec : docs/specs/spec-reglages-v5.md (D1 à D3, inventaire §3, case
// performance §4).
//
// ⚠ LES GESTES SE MESURENT EN CLIQUANT (tests/outils/banc-reglages.js) : le
// vrai module de la page tourne dans un vrai DOM, avec le vrai module de
// traduction et les vrais dictionnaires ; chaque appel réseau est compté. Les
// règles de forme (hexa, emoji, clés de texte) restent lues dans la source.
//
// Les gestes des Notifications ont leurs propres tests, inchangés dans leurs
// vérifications : tests/notifications-ecran.test.js et
// tests/notifications-contacts-ecran.test.js (passés par ce banc).

const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { monter } = require('./outils/banc-reglages')

const racine = path.join(__dirname, '..')
const lire = (p) => fs.readFileSync(path.join(racine, p), 'utf8')
const sansCommentaires = (src) => src
  .replace(/<!--[\s\S]*?-->/g, '')
  .replace(/\/\*[\s\S]*?\*\//g, '')
  .replace(/^\s*\/\/.*$/gm, '')
  .replace(/\s\/\/ .*$/gm, '')
const texte = (el) => (el ? el.textContent.replace(/\s+/g, ' ').trim() : '')

// ─── Le budget : une rubrique = un appel, et seulement la rubrique ouverte ──

test('LE TEST QUI COMPTE (budget, §4.1 point 7) : chaque rubrique coûte UN appel au plus, et seulement la sienne', async () => {
  // L'ancienne page appelait `membres.list` À CHAQUE ouverture, même pour
  // montrer les Notifications : deux appels là où un suffit.
  const attendu = {
    // L'utilisateur relu au serveur, comme l'ancienne page /pages/compte.html.
    '/settings?onglet=compte': ['auth.getUser'],
    '/settings?onglet=equipe': ['membres.list'],
    '/settings?onglet=notifications': ['push.etatServeur'],
    // Étape 2a : l'écran des connexions (les expéditeurs Brevo ne viennent
    // qu'APRÈS, et seulement si Brevo est configuré : tests/reglages-connexions.test.js).
    '/settings?onglet=connexions': ['fetch /api/ecran/connexions'],
    // Étape 2b : l'écran de l'abonnement, et rien d'autre.
    '/settings?onglet=abonnement': ['fetch /api/ecran/abonnement']
  }
  for (const [url, appels] of Object.entries(attendu)) {
    const b = await monter({ url })
    assert.deepEqual(b.appelsMetier(), appels, `${url} : appels au chargement`)
    assert.equal(b.journal.gardes, 1, `${url} : la garde de compte propre est passée`)
    b.fermer()
  }
})

test('budget : à l\'ordinateur, sans rubrique demandée, Équipe s\'ouvre (comme avant) ; au téléphone, la LISTE, sans aucun appel', async () => {
  const bureau = await monter()
  assert.equal(bureau.q('.rgl').dataset.vue, 'rubrique')
  assert.equal(bureau.$('volet-titre').textContent, 'Équipe et droits')
  assert.deepEqual(bureau.appelsMetier(), ['membres.list'])
  const tel = await monter({ etroit: true })
  assert.equal(tel.q('.rgl').dataset.vue, 'liste')
  assert.deepEqual(tel.appelsMetier(), [], 'la liste des rubriques ne lit rien')
})

test('budget : revenir sur Équipe ne relit pas la liste ; revenir sur Notifications la relit (comme avant)', async () => {
  const b = await monter({ url: '/settings?onglet=equipe' })
  await b.cliquer(b.q('[data-rubrique="compte"]'))
  await b.cliquer(b.q('[data-rubrique="equipe"]'))
  assert.deepEqual(b.journal.membres.map(m => m[0]), ['list'])
  await b.cliquer(b.q('[data-rubrique="notifications"]'))
  await b.cliquer(b.q('[data-rubrique="compte"]'))
  await b.cliquer(b.q('[data-rubrique="notifications"]'))
  assert.deepEqual(b.journal.push.map(p => p[0]), ['etatServeur', 'etatServeur'])
  assert.deepEqual(b.journal.fetch, [], 'aucun fetch direct de la page')
})

// ─── La navigation : ordinateur et téléphone (D1) ──────────────────────────

test('ordinateur : une rubrique s\'ouvre à droite sans quitter la page, et s\'écrit dans l\'adresse (sans empiler l\'historique)', async () => {
  const b = await monter()
  const avant = b.w.history.length
  await b.cliquer(b.q('[data-rubrique="compte"]'))
  assert.equal(b.w.location.search, '?onglet=compte')
  assert.equal(b.w.history.length, avant, 'à l\'ordinateur, l\'adresse est remplacée')
  assert.equal(b.q('[data-rubrique="compte"]').getAttribute('aria-current'), 'page')
  assert.equal(b.q('[data-rubrique="equipe"]').getAttribute('aria-current'), null)
  assert.equal(b.$('zone-compte').hidden, false)
  assert.equal(b.$('zone-equipe').hidden, true)
  assert.equal(b.$('volet-titre').textContent, 'Mon compte')
})

test('LE TEST QUI COMPTE (D1) : au téléphone, la liste, puis la rubrique en plein écran, et le retour ramène à la liste', async () => {
  // ⚠ LES VRAIS MINUTEURS : jsdom parcourt l'historique sur un minuteur de la
  // fenêtre, et le retour passe par `history.back()` — celui du téléphone.
  const b = await monter({ etroit: true, minuteurs: true })
  await b.cliquer(b.q('[data-rubrique="notifications"]'))
  assert.equal(b.q('.rgl').dataset.vue, 'rubrique')
  assert.equal(b.w.location.search, '?onglet=notifications')
  assert.equal(b.$('zone-notifications').hidden, false)
  assert.equal(b.w.history.state.rgl, 'rubrique', 'au téléphone, l\'adresse est POUSSÉE : le retour du téléphone ramène à la liste')
  b.$('btn-retour').click()
  await new Promise(r => setTimeout(r, 50))
  await b.attendre()
  assert.equal(b.q('.rgl').dataset.vue, 'liste')
  assert.equal(b.w.location.search, '')
  // Rouvrir la même rubrique depuis la liste relit son état.
  await b.cliquer(b.q('[data-rubrique="notifications"]'))
  assert.equal(b.q('.rgl').dataset.vue, 'rubrique')
  assert.deepEqual(b.journal.push.map(p => p[0]), ['etatServeur', 'etatServeur'])
  b.fermer()
})

test('relecture 1, constat 2 : au téléphone, le retour referme la fenêtre d\'un profil', async () => {
  const b = await monter({ etroit: true, minuteurs: true, membres: { async list () { return { profils: PROFILS, biens: [] } } } })
  await b.cliquer(b.q('[data-rubrique="equipe"]'))
  await b.cliquer(b.q('[data-ouvrir="p1"]'))
  assert.ok(b.$('overlay').classList.contains('open'))
  b.w.history.back()
  await new Promise(r => setTimeout(r, 50))
  await b.attendre()
  assert.equal(b.q('.rgl').dataset.vue, 'liste')
  assert.equal(b.$('overlay').classList.contains('open'), false)
  b.fermer()
})

test('relecture 1, constat 3 : un téléphone qui devient large (tablette qu\'on tourne) ne laisse pas un volet vide', async () => {
  const b = await monter({ etroit: true })
  assert.equal(b.q('.rgl').dataset.vue, 'liste')
  await b.elargir()
  assert.equal(b.q('.rgl').dataset.vue, 'rubrique')
  assert.equal(b.$('volet-titre').textContent, 'Équipe et droits')
  assert.deepEqual(b.appelsMetier(), ['membres.list'])
})

test('relecture 1, constat 4 : le message se voit dans les deux vues (hors du volet que la liste cache)', async () => {
  const b = await monter({ etroit: true })
  const msg = b.$('msg')
  assert.equal(msg.closest('.rgl-volet'), null, 'le message n\'est pas dans le volet')
  assert.equal(msg.closest('.rgl-corps'), null)
  assert.ok(msg.closest('main.rgl'))
})

test('relecture 1, constat 6 : Ctrl ou Cmd + clic sur une rubrique laisse le lien ouvrir un onglet', async () => {
  const b = await monter()
  const lien = b.q('[data-rubrique="compte"]')
  for (const touche of ['ctrlKey', 'metaKey', 'shiftKey']) {
    const ev = new b.w.MouseEvent('click', { bubbles: true, cancelable: true, [touche]: true })
    lien.dispatchEvent(ev)
    assert.equal(ev.defaultPrevented, false, touche)
  }
  assert.equal(b.$('volet-titre').textContent, 'Équipe et droits', 'la rubrique n\'a pas changé sur place')
})

test('au téléphone, une rubrique ouverte par son adresse (lien de notification) a un retour vers la liste', async () => {
  const b = await monter({ etroit: true, url: '/settings?onglet=notifications' })
  assert.equal(b.q('.rgl').dataset.vue, 'rubrique')
  b.$('btn-retour').click()
  await b.attendre()
  assert.equal(b.q('.rgl').dataset.vue, 'liste')
  assert.equal(b.w.location.search, '')
})

test('les cinq rubriques s\'ouvrent dans la page : Connexions depuis l\'étape 2a, Abonnement depuis l\'étape 2b', async () => {
  const b = await monter()
  const hrefs = b.qq('.rgl-rubrique').map(a => a.getAttribute('href'))
  assert.deepEqual(hrefs, ['/settings?onglet=compte', '/settings?onglet=equipe', '/settings?onglet=notifications', '/settings?onglet=connexions', '/settings?onglet=abonnement'])
  assert.deepEqual(b.qq('.rgl-rubrique[data-rubrique]').map(a => a.dataset.rubrique), ['compte', 'equipe', 'notifications', 'connexions', 'abonnement'])
  assert.deepEqual(b.qq('.rgl-rubrique').map(texte), ['Mon compte', 'Équipe et droits', 'Notifications', 'Connexions', 'Abonnement'])
})

test('le menu ≡ garde ses outils provisoires jusqu\'à l\'étape 3 (mêmes droits que les autres pages)', async () => {
  const b = await monter()
  const menu = b.journal.menus[0]
  assert.equal(menu.reglages, true)
  assert.deepEqual(JSON.parse(JSON.stringify(menu.outils.map(o => o.href))), ['/apps/yield', '/apps/serrures', '/apps/sms', '/apps/reservation-directe', '/connexions', '/abonnement'])
})

test('recette du 9 décembre 2026 : chaque rubrique ouverte remonte en HAUT de page — à l\'ordinateur comme au téléphone', async () => {
  // Avant : la page gardait la hauteur de la rubrique d'avant, et on arrivait
  // au milieu de la nouvelle (le menu de gauche reste visible quand on descend).
  const b = await monter({ url: '/settings?onglet=equipe' })
  const avant = b.journal.hauts.length
  await b.cliquer(b.q('[data-rubrique="notifications"]'))
  assert.deepEqual(b.journal.hauts.slice(avant), [[0, 0]])
  await b.cliquer(b.q('[data-rubrique="compte"]'))
  assert.deepEqual(b.journal.hauts.slice(avant), [[0, 0], [0, 0]])
  const tel = await monter({ etroit: true })
  const avantTel = tel.journal.hauts.length
  await tel.cliquer(tel.q('[data-rubrique="notifications"]'))
  assert.deepEqual(tel.journal.hauts.slice(avantTel), [[0, 0]])
})

// ─── Mon compte (ancienne page /pages/compte.html) ──────────────────────────

test('recette du 9 décembre 2026 : « Nouvel e-mail » n\'est JAMAIS pré-rempli — le gestionnaire de mots de passe a son propre identifiant, caché, à l\'adresse actuelle', async () => {
  // Avant : Chrome prenait « Nouvel e-mail » pour l'identifiant du mot de
  // passe enregistré et y mettait l'adresse ACTUELLE.
  const b = await monter({ url: '/settings?onglet=compte', utilisateur: { id: 'moi', email: 'nouvelle@exemple.test', created_at: '2026-04-15T10:00:00Z' } })
  const nouvel = b.$('email-new')
  assert.equal(nouvel.getAttribute('autocomplete'), 'off')
  assert.equal(nouvel.value, '')
  const ident = b.$('email-identifiant')
  assert.equal(ident.getAttribute('autocomplete'), 'username')
  assert.equal(ident.hidden, true)
  assert.equal(ident.getAttribute('tabindex'), '-1')
  assert.equal(ident.value, 'nouvelle@exemple.test', 'l\'adresse RELUE au serveur, pas celle de la session')
  // L'identifiant précède le PREMIER mot de passe de la page : c'est à lui
  // que le gestionnaire rattache le mot de passe enregistré.
  const champs = b.qq('input')
  const premierMdp = champs.findIndex(i => i.type === 'password')
  assert.equal(champs.indexOf(ident), premierMdp - 1)
  // Un seul champ de la page porte un rôle d'identifiant.
  assert.deepEqual(champs.filter(i => /username|email/.test(i.getAttribute('autocomplete') || '')).map(i => i.id), ['email-identifiant'])
})

test('Mon compte : l\'identité est RELUE au serveur — une adresse changée et confirmée sert à vérifier le mot de passe', async () => {
  // La session porte encore l'ancienne adresse ; le serveur, la nouvelle.
  const b = await monter({ url: '/settings?onglet=compte', utilisateur: { id: 'moi', email: 'nouvelle@exemple.test', created_at: '2026-04-15T10:00:00Z' } })
  assert.equal(b.$('info-email').textContent, 'nouvelle@exemple.test')
  assert.equal(b.$('info-created').textContent, '15 avril 2026')
  assert.deepEqual(b.appelsMetier(), ['auth.getUser'])
  b.$('pwd-current').value = 'actuel'
  b.$('pwd-new').value = 'nouveau-mdp'
  b.$('pwd-confirm').value = 'nouveau-mdp'
  await b.cliquer(b.$('btn-pwd'))
  assert.equal(b.journal.auth[0][1].email, 'nouvelle@exemple.test')
})

test('Mon compte : le mot de passe — refus lisibles AVANT tout appel, puis le mot de passe actuel est vérifié avant le changement', async () => {
  const b = await monter({ url: '/settings?onglet=compte' })
  b.$('pwd-current').value = 'ancien'
  b.$('pwd-new').value = 'court'
  b.$('pwd-confirm').value = 'court'
  await b.cliquer(b.$('btn-pwd'))
  assert.equal(b.$('pwd-error').textContent, 'Le mot de passe doit contenir au moins 8 caractères.')
  assert.equal(b.$('pwd-error').hidden, false)
  b.$('pwd-new').value = 'nouveau-mdp'
  b.$('pwd-confirm').value = 'autre-mdp'
  await b.cliquer(b.$('btn-pwd'))
  assert.equal(b.$('pwd-error').textContent, 'Les mots de passe ne correspondent pas.')
  assert.deepEqual(b.journal.auth, [], 'aucun appel tant que le formulaire est faux')
  b.$('pwd-confirm').value = 'nouveau-mdp'
  await b.cliquer(b.$('btn-pwd'))
  assert.deepEqual(JSON.parse(JSON.stringify(b.journal.auth)), [
    ['signInWithPassword', { email: 'thierry@exemple.test', password: 'ancien' }],
    ['updateUser', { password: 'nouveau-mdp' }]
  ])
  assert.equal(b.$('pwd-success').hidden, false)
  assert.equal(b.$('pwd-error').hidden, true)
  assert.equal(b.$('pwd-new').value, '', 'les champs sont vidés')
  assert.equal(b.$('btn-pwd').textContent, 'Enregistrer')
})

test('Mon compte : un mot de passe actuel faux ne change rien', async () => {
  const b = await monter({
    url: '/settings?onglet=compte',
    supabase: { async signInWithPassword () { return { error: { message: 'Invalid login' } } }, async updateUser () { throw new Error('ne doit pas être appelé') } }
  })
  b.$('email-current-pwd').value = 'faux'
  b.$('email-new').value = 'nouvelle@exemple.test'
  await b.cliquer(b.$('btn-email'))
  assert.equal(b.$('email-error').textContent, 'Mot de passe actuel incorrect.')
  assert.equal(b.$('email-success').hidden, true)
  assert.equal(b.$('btn-email').disabled, false)
})

test('LE TEST QUI COMPTE : supprimer le compte — le mot de confirmation, puis la purge PARTAGÉE avant la sortie', async () => {
  const ordre = []
  const b = await monter({
    url: '/settings?onglet=compte',
    fetch: async (url, opts) => { ordre.push(['fetch', url, opts.headers.Authorization, JSON.parse(opts.body)]); return { status: 200, corps: { ok: true } } },
    supabase: { async signOut () { ordre.push(['signOut']) } }
  })
  const purge = b.w.purgerCachesLocaux
  b.w.purgerCachesLocaux = async () => { ordre.push(['purge']); return purge() }
  await b.cliquer(b.$('btn-show-delete'))
  assert.equal(b.$('del-step2').hidden, false)
  assert.equal(texte(b.q('label[for="del-confirm"]')), 'Tapez SUPPRIMER en majuscules pour confirmer')
  assert.equal(b.q('label[for="del-confirm"] strong').textContent, 'SUPPRIMER', 'le mot est mis en valeur, comme avant')
  assert.equal(texte(b.$('supp-sous')), 'Cette action est définitive. Toutes vos données (réservations, messages, configurations, ménages) seront supprimées. Aucune récupération possible.')
  assert.deepEqual(b.qq('#supp-sous strong').map(texte), ['définitive'], 'seul « définitive » est en gras, comme avant')
  b.$('del-password').value = 'mdp'
  b.$('del-confirm').value = 'supprimer'
  await b.cliquer(b.$('btn-delete-final'))
  assert.equal(b.$('del-error').textContent, 'Tapez SUPPRIMER en majuscules pour confirmer.')
  assert.deepEqual(ordre, [], 'rien ne part sur un mot mal tapé')
  b.$('del-confirm').value = 'SUPPRIMER'
  await b.cliquer(b.$('btn-delete-final'))
  assert.deepEqual(ordre, [
    ['fetch', 'https://sb.test/functions/v1/delete-account', 'Bearer jeton-a', { password: 'mdp' }],
    ['purge'],
    ['signOut']
  ])
})

test('supprimer le compte en anglais : le mot à taper est celui de la langue de l\'écran', async () => {
  const b = await monter({ url: '/settings?onglet=compte', langue: 'en', fetch: async () => ({ status: 200, corps: {} }) })
  await b.cliquer(b.$('btn-show-delete'))
  assert.equal(texte(b.q('label[for="del-confirm"]')), 'Type DELETE in capitals to confirm')
  b.$('del-password').value = 'mdp'
  b.$('del-confirm').value = 'SUPPRIMER'
  await b.cliquer(b.$('btn-delete-final'))
  assert.deepEqual(b.journal.fetch, [])
  b.$('del-confirm').value = 'DELETE'
  await b.cliquer(b.$('btn-delete-final'))
  assert.equal(b.journal.fetch.length, 1)
})

test('supprimer le compte : un refus du serveur est dit, et le bouton revient', async () => {
  const b = await monter({ url: '/settings?onglet=compte', fetch: async () => ({ status: 500, corps: {} }) })
  await b.cliquer(b.$('btn-show-delete'))
  b.$('del-password').value = 'mdp'
  b.$('del-confirm').value = 'SUPPRIMER'
  await b.cliquer(b.$('btn-delete-final'))
  assert.equal(b.$('del-error').textContent, 'Erreur serveur 500')
  assert.equal(b.$('btn-delete-final').disabled, false)
  assert.equal(b.journal.purges, 0, 'rien n\'est purgé si le compte existe encore')
})

test('l\'ancienne adresse /pages/compte mène à la rubrique, et le fichier ne porte plus aucun geste', () => {
  const vercel = JSON.parse(lire('vercel.json'))
  assert.ok(vercel.redirects.some(r => r.source === '/pages/compte' && r.destination === '/settings?onglet=compte'))
  const ancien = lire('pages/compte.html')
  assert.match(ancien, /location\.replace\('\/settings\?onglet=compte'\)/)
  for (const mort of ['delete-account', 'updateUser', 'signInWithPassword', 'btn-delete-final']) {
    assert.ok(!ancien.includes(mort), `pages/compte.html porte encore ${mort}`)
  }
})

// ─── Équipe et droits ───────────────────────────────────────────────────────

const PROFILS = [
  { id: 'p0', first_name: 'Thierry', last_name: '', is_owner: true, statut: 'actif', access_mode: 'compte', email: 'thierry@exemple.test' },
  { id: 'p1', first_name: 'Marie', last_name: '', is_owner: false, statut: 'invitation_en_attente', access_mode: 'compte', email: 'marie@exemple.test', active: true,
    permissions: { property_scope: 'selected', property_ids: ['b1', 'b2'], reservations: 'read', messages: 'write' } },
  { id: 'p2', first_name: 'Régina', last_name: 'Presta', is_owner: false, statut: 'actif', access_mode: 'lien' }
]

test('Équipe : la liste — titulaire non modifiable, statut, droits résumés, nom manquant, prestataires absents', async () => {
  const b = await monter({ membres: { async list () { return { profils: PROFILS, biens: [{ id: 'b1', name: 'La bulle' }] } } } })
  const lignes = b.qq('#liste .rgl-ligne')
  assert.equal(lignes.length, 2, 'le profil `lien` (prestataire) ne s\'affiche pas ici')
  assert.match(texte(lignes[0]), /Thierry Titulaire Actif/)
  assert.match(texte(lignes[0]), /Tous les droits — non modifiable/)
  assert.equal(lignes[0].querySelector('[data-ouvrir]'), null, 'le titulaire n\'a pas de « Modifier »')
  assert.match(texte(lignes[1]), /Marie Invitation en attente Nom manquant/)
  assert.match(texte(lignes[1]), /2 biens · Réservations voir, Messagerie modifier/)
  assert.ok(lignes[1].querySelector('[data-ouvrir="p1"]'))
})

test('Équipe : la fenêtre d\'un profil — quatre blocs, trois choix, Facturation et Équipe jamais en « Modifier », et l\'enregistrement envoie le brouillon', async () => {
  const b = await monter({ membres: { async list () { return { profils: PROFILS, biens: [{ id: 'b1', name: 'La bulle' }, { id: 'b2', name: 'Cœur de vie 23' }] } } } })
  await b.cliquer(b.q('[data-ouvrir="p1"]'))
  assert.ok(b.$('overlay').classList.contains('open'))
  assert.deepEqual(b.qq('.panel .bloc-titre').map(texte), ['Identité', 'Biens', 'Droits', 'Accès'])
  assert.equal(b.$('aide-f-nom').textContent, 'Nom manquant sur ce profil. Il continue de fonctionner, mais son nom de famille est demandé pour l’enregistrer.')
  const lignes = b.qq('#f-domaines .dom')
  assert.equal(lignes.length, 8)
  for (const l of lignes) {
    assert.deepEqual([...l.querySelectorAll('.seg__btn')].map(texte), ['Rien', 'Voir', 'Modifier'])
    const info = l.querySelector('.info')
    assert.ok(info.getAttribute('title') && info.getAttribute('title') === info.getAttribute('data-aide'), 'l\'aide est au doigt (title) et au survol')
  }
  const ecriture = (nom) => lignes.find(l => texte(l.querySelector('.dom-name')) === nom).querySelectorAll('.seg__btn')[2]
  assert.equal(ecriture('Facturation').disabled, true)
  assert.equal(ecriture('Équipe').disabled, true)
  assert.equal(ecriture('Avis').disabled, false)
  // Le nom manquant est refusé AVANT l'aller-retour.
  await b.cliquer(b.$('btn-enregistrer'))
  assert.equal(b.$('msg').textContent, 'Le nom de famille est requis.')
  assert.equal(b.journal.membres.filter(m => m[0] === 'modifier').length, 0)
  // « Avis : Modifier », puis le nom, puis Enregistrer.
  await b.cliquer(ecriture('Avis'))
  b.$('f-nom').value = 'Martin'
  await b.cliquer(b.$('btn-enregistrer'))
  const envoi = b.journal.membres.find(m => m[0] === 'modifier')[1]
  assert.equal(envoi.profile_id, 'p1')
  assert.equal(envoi.last_name, 'Martin')
  assert.equal(envoi.permissions.avis, 'write')
  assert.equal(envoi.permissions.messages, 'write')
  assert.deepEqual(envoi.permissions.property_ids, ['b1', 'b2'])
  assert.equal(b.$('overlay').classList.contains('open'), false)
  assert.equal(b.$('msg').textContent, 'Droits enregistrés.')
})

test('relecture 1, constat 8b : aucune balise injectée par un profil, un bien ou un appareil', async () => {
  const piege = '<img src=x onerror="window.__pirate=1">'
  const b = await monter({
    membres: { async list () {
      return {
        profils: [{ id: 'p"><img src=x>', first_name: piege, last_name: piege, email: piege, is_owner: false, statut: 'actif', access_mode: 'compte', active: true,
          permissions: { property_scope: 'selected', property_ids: ['b1', piege] } }],
        biens: [{ id: 'b1', name: piege }]
      }
    } }
  })
  assert.equal(b.qq('#liste img').length, 0, 'liste d\'équipe')
  await b.cliquer(b.q('#liste [data-ouvrir]'))
  assert.equal(b.qq('.panel img').length, 0, 'fenêtre d\'un profil')
  assert.equal(b.$('p-titre').querySelector('img'), null)
  const n = await monter({ url: '/settings?onglet=notifications', etatPush: { ok: true, pret: true, appareils: [{ id: 'a"><img src=x>', appareil: piege, cree_le: '2026-11-08T10:00:00Z', empreinte: 'e' }] } })
  assert.equal(n.qq('#n-appareils img').length, 0, 'appareils')
  assert.equal(n.qq('#n-appareils .appareil').length, 1)
  // ⚠ Ce qui mord ici, c'est le COMPTE des <img> : jsdom ne charge pas les
  // images, donc un `onerror` ne s'y déclencherait jamais (relecture 2).
})

test('Équipe : un membre sans droit `equipe` lit le refus, sans message d\'erreur rouge', async () => {
  const b = await monter({ membres: { async list () { throw new Error('Droits insuffisants') } } })
  assert.equal(b.$('zone-refus').hidden, false)
  assert.equal(b.$('zone-equipe').hidden, true)
  assert.equal(b.$('refus-titre').textContent, 'Réservé au titulaire du compte')
  assert.equal(b.$('msg').hidden, true)
})

test('Équipe : un échec de chargement se dit, et ne laisse pas la rubrique vide', async () => {
  const b = await monter({ membres: { async list () { throw new Error('Erreur réseau') } } })
  assert.equal(b.$('zone-refus').hidden, false)
  assert.equal(b.$('refus-titre').textContent, 'Chargement impossible')
  assert.equal(b.$('msg').textContent, 'Erreur réseau')
  // Un aller-retour par une autre rubrique remontre le même état.
  await b.cliquer(b.q('[data-rubrique="compte"]'))
  await b.cliquer(b.q('[data-rubrique="equipe"]'))
  assert.equal(b.$('zone-refus').hidden, false)
  assert.equal(b.$('zone-equipe-chargement').hidden, true)
})

// ─── Règles V5, lues dans la source ─────────────────────────────────────────

test('relecture 1, constat 8e : au téléphone, chaque vue cache exactement l\'autre zone, et rien d\'autre ne les cache', () => {
  // Le banc n'évalue pas la feuille : ce sont ces deux règles qui tiennent la
  // vue, et `data-vue` ne prend que ces deux valeurs.
  const src = lire('pages/settings.html')
  const tel = src.slice(src.indexOf('@media (max-width: 899px)'))
  assert.match(tel, /\.rgl\[data-vue="liste"\] \.rgl-volet \{ display: none; \}/)
  assert.match(tel, /\.rgl\[data-vue="rubrique"\] \.rgl-rubriques, \.rgl\[data-vue="rubrique"\] \.rgl-tete \{ display: none; \}/)
  assert.match(tel, /\.rgl-retour \{ display: inline-flex; \}/, 'le retour existe au téléphone')
  const valeurs = new Set([...src.matchAll(/dataset\.vue = '([a-z]+)'/g)].map(m => m[1]))
  assert.deepEqual([...valeurs].sort(), ['liste', 'rubrique'])
  // Et AUCUNE AUTRE règle ne cache la liste ou le volet (relecture 2,
  // constat 5) : chaque sélecteur qui les met en `display: none` porte la vue
  // qui les remplace.
  const feuille = src.slice(src.indexOf('<style>'), src.indexOf('</style>'))
  for (const [, selecteurs, corps] of feuille.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    if (!/display:\s*none/.test(corps)) continue
    for (const sel of selecteurs.split(',').map(x => x.trim())) {
      if (/\.rgl-rubriques\b/.test(sel)) assert.match(sel, /\[data-vue="rubrique"\]/, `la liste est cachée hors de la vue rubrique : ${sel}`)
      if (/\.rgl-volet\b/.test(sel)) assert.match(sel, /\[data-vue="liste"\]/, `le volet est caché hors de la vue liste : ${sel}`)
    }
  }
})

test('Réglages : aucun hexa, aucun emoji, aucune icône dessinée', () => {
  const src = sansCommentaires(lire('pages/settings.html'))
  assert.ok(!/#[0-9A-Fa-f]{6}\b|#[0-9A-Fa-f]{3}\b(?![\w-])/.test(src.replace(/&#\d+;/g, '')), 'couleur en dur')
  assert.ok(!/\p{Extended_Pictographic}/u.test(src), 'emoji')
  assert.ok(!/<(path|circle|rect|polyline|line|polygon)\b/.test(src), 'forme SVG dessinée')
  for (const m of src.matchAll(/icons\.svg#(i-[a-z-]+)/g)) {
    assert.ok(lire('shared/icons.svg').includes(`id="${m[1]}"`), `icône absente du sprite : ${m[1]}`)
  }
})

test('Réglages : chaque clé de texte de la page existe dans les trois langues — familles construites comprises, lues dans le code', () => {
  const page = lire('pages/settings.html')
  const tableau = (nom) => {
    const m = page.match(new RegExp(`const ${nom} = \\[([\\s\\S]*?)\\n?\\]`))
    assert.ok(m, `table ${nom} introuvable`)
    return [...m[1].matchAll(/'([a-z_]+)'/g)].map(x => x[1])
  }
  const statuts = [...page.match(/const STATUTS = \{([^}]*)\}/)[1].matchAll(/(\w+):/g)].map(x => x[1])
  const cles = new Set([
    ...[...page.matchAll(/data-i18n="([\w.]+)"/g)].map(m => m[1]),
    ...[...page.matchAll(/data-i18n-attr="([^"]+)"/g)].flatMap(m => m[1].split(';').map(p => p.split(':')[1]).filter(Boolean)),
    ...[...page.matchAll(/\bt\('([\w.]*[a-z0-9])'\s*[,)]/g)].map(m => m[1]),
    // Les clés écrites dans les tables et les ternaires ; un préfixe de famille
    // (« reglages.r_ ») finit par « _ » et se complète plus bas.
    ...[...page.matchAll(/'(reglages\.[a-z_]*[a-z])'/g)].map(m => m[1]),
    ...tableau('RUBRIQUES').map(r => 'reglages.r_' + r),
    ...tableau('DOMAINES').flatMap(d => ['reglages.dom_' + d, 'reglages.dom_' + d + '_aide']),
    ...tableau('MOTIFS').map(m => 'reglages.motif_' + m),
    ...tableau('ALERTES_ECRAN').flatMap(a => ['reglages.alerte_' + a, 'reglages.alerte_' + a + '_aide']),
    ...tableau('CANAUX_ECRAN').map(c => 'reglages.canal_' + c),
    ...statuts.map(s => 'reglages.statut_' + s),
    ...[1, 2, 3, 4, 5, 6, 7].flatMap(j => [`reglages.jour_${j}`, `reglages.jour_${j}_court`])
  ])
  // Les familles construites sont bien celles que la page assemble.
  assert.ok(page.includes("t('reglages.dom_' + cle)") && page.includes("t('reglages.statut_' + p.statut)") &&
    page.includes("t('reglages.motif_' + code)") && page.includes("t('reglages.canal_' + c)"),
    'une famille construite a changé : mettre ce test à jour')
  assert.ok(cles.size > 200, `extraction vide (${cles.size})`)
  for (const l of ['fr', 'en', 'es']) {
    const d = JSON.parse(lire(`shared/i18n/${l}.json`))
    for (const k of cles) assert.ok(typeof d[k] === 'string' && d[k].trim(), `${l} : clé « ${k} » absente ou vide`)
  }
})

test('Réglages : aucun texte français en dur dans le gabarit (tout passe par data-i18n ou t())', () => {
  // Le corps HTML, sans commentaires ni scripts : chaque nœud texte non vide
  // est un texte en dur. Seule exception : la marque.
  const html = lire('pages/settings.html')
  const corps = sansCommentaires(html.slice(html.indexOf('<body>'), html.indexOf('<script src="/shared/i18n/i18n.js">')))
    .replace(/<script[\s\S]*?<\/script>/g, '')
  const textes = [...corps.matchAll(/>([^<]+)</g)].map(m => m[1].trim()).filter(Boolean)
  assert.deepEqual(textes, ['HôteSmart'])
})

test('LE TEST QUI COMPTE (relecture 1, constat 1) : tant que la garde n\'a pas rendu la main, AUCUN geste ne lit rien', async () => {
  // La garde charge le contexte d'un compte basculé : pendant ce temps, un
  // clic sur une rubrique lisait l'équipe avec `X-Compte` = le compte partagé.
  for (const etroit of [false, true]) {
    const b = await monter({ etroit, garde: () => new Promise(() => {}) })
    assert.equal(b.journal.gardes, 1)
    // Relecture 2, constat 4 : le toucher n'est pas avalé — le lien recharge la
    // page sur la rubrique, et la garde passe d'abord.
    const ev = new b.w.MouseEvent('click', { bubbles: true, cancelable: true })
    b.q('[data-rubrique="compte"]').dispatchEvent(ev)
    assert.equal(ev.defaultPrevented, false, 'avant la garde, le lien fait son travail de lien')
    for (const r of ['equipe', 'notifications', 'compte']) await b.cliquer(b.q(`[data-rubrique="${r}"]`))
    b.$('btn-retour').click()
    b.w.dispatchEvent(new b.w.PopStateEvent('popstate'))
    await b.attendre()
    assert.deepEqual(b.appelsMetier(), [], `aucune lecture avant la garde (${etroit ? 'téléphone' : 'ordinateur'})`)
    b.fermer()
  }
})

test('relecture 1, constat 1 : des dictionnaires en panne n\'empêchent pas la garde', async () => {
  const b = await monter({ i18nEnPanne: true })
  assert.equal(b.journal.gardes, 1, 'la garde passe même sans traductions')
  // Relecture 2, constat 3 : son titre par défaut, pas la clé brute.
  assert.deepEqual(b.journal.titresGarde, [undefined])
  const sans = await monter({ sansI18n: true })
  assert.equal(sans.journal.gardes, 1, 'la garde passe même sans le script des traductions')
  assert.deepEqual(sans.journal.titresGarde, [undefined])
  const normal = await monter()
  assert.deepEqual(normal.journal.titresGarde, ['Réglages'])
})

test('relecture 2, constat 5 : sans session, aucune rubrique ne s\'ouvre (le drapeau passe APRÈS requireAuth)', async () => {
  const b = await monter({ sansSession: true })
  for (const r of ['equipe', 'notifications', 'compte']) await b.cliquer(b.q(`[data-rubrique="${r}"]`))
  assert.deepEqual(b.appelsMetier(), [])
})

test('relecture 2, constat 1 : « Désactiver », puis la fenêtre fermée avant la réponse — le message juste, et la liste relue', async () => {
  let repondre
  let lectures = 0
  const b = await monter({ membres: {
    async list () { lectures++; return { profils: PROFILS, biens: [] } },
    desactiver: (id) => new Promise(r => { repondre = () => r({}) })
  } })
  await b.cliquer(b.q('[data-ouvrir="p1"]'))
  await b.cliquer(b.$('btn-activite'))
  await b.cliquer(b.$('btn-annuler'))
  repondre()
  await b.attendre()
  assert.equal(b.$('msg').textContent, 'Profil désactivé.')
  assert.equal(lectures, 2, 'la liste est relue')
})

test('relecture 2, constat 2 : un retour à la liste pendant une création ne rouvre pas la fenêtre par-dessus', async () => {
  let repondre
  const b = await monter({ etroit: true, minuteurs: true, membres: {
    async list () { return { profils: [...PROFILS, { id: 'nouveau', first_name: 'Paul', last_name: 'Neuf', is_owner: false, statut: 'invitation_en_attente', access_mode: 'compte', active: true, permissions: {} }], biens: [] } },
    creer: () => new Promise(r => { repondre = () => r({ profil: { id: 'nouveau' }, lien: 'https://lien.test/n' }) })
  } })
  await b.cliquer(b.q('[data-rubrique="equipe"]'))
  await b.cliquer(b.$('btn-ajouter'))
  b.$('f-prenom').value = 'Paul'
  b.$('f-nom').value = 'Neuf'
  await b.cliquer(b.$('btn-enregistrer'))
  b.w.history.back()
  await new Promise(r => setTimeout(r, 50))
  await b.attendre()
  assert.equal(b.q('.rgl').dataset.vue, 'liste')
  repondre()
  await b.attendre()
  assert.equal(b.$('overlay').classList.contains('open'), false)
  b.fermer()
})

test('Réglages : la page reste NON délégable — la garde passe avant toute lecture (lu dans la source)', () => {
  const src = sansCommentaires(lire('pages/settings.html'))
  const iGarde = src.search(/await\s+exigerCompteProprePage\s*\(/)
  assert.ok(iGarde > 0)
  assert.ok(iGarde < src.indexOf('requireAuth()'))
  assert.ok(iGarde < src.indexOf('ouvrirRubrique(demandee)'))
})
