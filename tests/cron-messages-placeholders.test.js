// tests/cron-messages-placeholders.test.js
//
// ⚠ LE DEFAUT : `{telephone_hote}` PARTAIT VIDE AU VOYAGEUR.
//
// `lib/cron-messages.js` lisait `property.phone`. Ce champ existe sur le chemin
// BEDS24 — l'API le rend, avec l'adresse et les horaires — mais PAS sur le
// chemin CHANNEX, ou l'objet est construit a la main dans
// lib/cron-channel-props.js. Les biens Channex envoyaient donc des messages
// d'arrivee sans numero de telephone, et avec 18:00/10:00 en dur quels que
// soient les horaires reellement regles.
//
// Le telephone n'a AUCUNE colonne sur `properties` : il vit dans `knowledge`,
// la ou l'hote le regle (apps/agent-ai/knowledge.html), et ou
// lib/message-builder.js le lisait deja. Ce chemin-ci ne le lisait pas.

const test = require('node:test')
const assert = require('node:assert')
const fs = require('node:fs')
const path = require('node:path')

const racine = path.join(__dirname, '..')
const lire = f => fs.readFileSync(path.join(racine, f), 'utf8')
const messages = lire('lib/cron-messages.js')
const channexProps = lire('lib/cron-channel-props.js')

test('les placeholders lisent la base de connaissance AVANT le provider', () => {
  // ⚠ L'EFFET EST MESURE AILLEURS DEPUIS LE LOT 1 : la priorite « base avant
  // provider » vit dans `lib/balises.js` et se prouve en APPELANT la fonction
  // (`tests/balises.test.js`, « la base de connaissance passe AVANT le repli »).
  // Ce qui reste ici est le CABLAGE de ce chemin : qu'il transmette bien la
  // connaissance de l'hote ET les replis du provider.
  assert.match(messages, /connaissance: k,/)
  // Les replis viennent du module commun depuis le lot « Accueil du voyageur »
  // (S1) : la fiche, l'aperçu, l'IA et ce chemin lisent la même chose.
  assert.match(messages, /replis: replisDuBien\(property\)/)
  const balises = lire('lib/balises.js')
  assert.match(balises, /telephone_hote: b\.phone,/)
  // L'adresse de la FICHE d'abord : `adresseFiche` sur l'objet Beds24 (posée
  // par lib/cron-beds24-props.js), sinon `address`, qui EST la fiche ailleurs.
  // Ailleurs, l'adresse ASSEMBLÉE de la fiche (rue, code postal, ville).
  assert.match(balises, /adresse: b\.adresseFiche !== undefined \? b\.adresseFiche : adresseDeLaFiche\(b\),/)
})

test('plus aucune lecture nue de `property.phone`', () => {
  // C'est cette lecture-la qui rendait une chaine vide sur Channex.
  const net = messages.replace(/^\s*\/\/.*$/gm, '')
  assert.ok(!/\{telephone_hote\}\/g,\s*property\.phone/.test(net),
    'le telephone ne doit plus etre lu directement sur l objet provider')
})

test('les horaires du bien voyagent avec lui sur le chemin Channex', () => {
  // Sans eux, `{checkin}`/`{checkout}` retombaient sur 18:00/10:00 en dur.
  assert.match(channexProps, /checkin_time: p\.checkin_time/)
  assert.match(channexProps, /checkout_time: p\.checkout_time/)
  // ⚠ LE SELECT EST CONCATENE SUR PLUSIEURS LIGNES depuis que la surveillance
  // des prix y a ajoute ses colonnes. On recolle les morceaux avant de juger,
  // sinon le test rougit pour une mise en forme et pas pour le fond.
  const selectRecolle = channexProps
    .replace(/'\s*\+\s*'/g, '')            // '…' + '…'  ->  '……'
  assert.match(selectRecolle, /select\('[^']*checkin_time[^']*checkout_time[^']*'\)/,
    'les horaires doivent etre SELECTIONNES, pas seulement recopies')
})

test('les horaires : la fiche, puis le defaut — jamais l heure du partenaire devant la fiche', () => {
  // Le CABLAGE ici, l'EFFET dans `tests/heures-logement.test.js`.
  // ⚠ RETOURNE PAR LA SPEC HEURES-LOGEMENT (22 novembre 2026) : ce test
  // exigeait la chaine [checkInStart, checkin_time], qui faisait passer l'heure
  // Beds24 devant celle de la fiche. L'heure saisie par l'hote l'emporte.
  const balises = lire('lib/balises.js')
  assert.match(balises, /checkin: heureDeLaFiche\(b, 'checkin'\)/)
  assert.match(balises, /checkout: heureDeLaFiche\(b, 'checkout'\)/)
  assert.doesNotMatch(balises, /checkin: \[b\.checkInStart/)
  assert.match(balises, /defaut: '18:00'/)
  assert.match(balises, /defaut: '10:00'/)
})

test('un placeholder non resolu laisse un MARQUEUR, jamais un blanc', () => {
  // ⚠ « Appelez-moi au . » est un message casse que personne ne remarque ;
  // « [TÉLÉPHONE HÔTE] » se remarque tout de suite. Convention deja posee dans
  // lib/message-builder.js.
  // ⚠ LES MARQUEURS ONT DEMENAGE dans `lib/balises.js` (lot 1), et ils y sont
  // mesures PAR L'EFFET (`tests/balises.test.js`, « une valeur absente laisse
  // un MARQUEUR, jamais un blanc »). Ici on garde la seule chose que ce
  // fichier-ci peut encore dire : qu'aucun marqueur n'est reintroduit en dur.
  const balises = lire('lib/balises.js')
  assert.match(balises, /marqueur: '\[TÉLÉPHONE HÔTE\]'/)
  assert.match(balises, /marqueur: '\[ADRESSE\]'/)
  const net = messages.replace(/^\s*\/\/.*$/gm, '')
  assert.ok(!/'\[TÉLÉPHONE HÔTE\]'/.test(net) && !/'\[ADRESSE\]'/.test(net),
    'un marqueur recopie ici serait une seconde source')
})

test('le manque est JOURNALISE, et il ARRETE l envoi', () => {
  // ⚠ Le message ne part plus « troue » : il ne part pas du tout. Le journal
  // dit lequel manque, pour que ce soit reparable sans lire un message envoye.
  assert.match(messages, /manque\(nt\) dans la base de connaissance/)
  // ⚠ L'ASSERTION D'ORDRE A ETE RETIREE, et c'est un constat de review :
  // `remplacerBalises(` est la PREMIERE instruction de la fonction, donc
  // « il vient avant ENVOI ANNULE » est vrai dans tout code qui s'execute —
  // un vert gratuit. Ce que mesurait la version d'avant (`manquants.push`
  // avant le signalement) vit maintenant dans `lib/balises.js`, et c'est
  // `tests/balises.test.js` qui le prouve en APPELANT la fonction.
  assert.match(messages, /await prevenirManque\(userId, property, template, booking, manquants\)/,
    'le manque collecte doit etre celui que l alerte transmet')
})

test('la knowledge est lue par identifiant PROVIDER, et cloisonnee par hote', () => {
  // ⚠ `knowledge.property_id` porte l'identifiant provider, comme partout. Le
  // filtre `user_id` est obligatoire : `provider_property_id` n'a aucune
  // unicite globale.
  const bloc = messages.slice(messages.indexOf('async function chargerKnowledge'))
  assert.match(bloc.slice(0, 600), /\.eq\('user_id', userId\)/)
  assert.match(bloc.slice(0, 600), /\.eq\('property_id', String\(propertyId\)\)/)
  assert.match(bloc.slice(0, 600), /\.eq\('type', 'fixed'\)/)
})

test('une knowledge ILLISIBLE arrete l envoi, elle ne le laisse pas partir marque', () => {
  // ⚠ supabase-js NE LEVE PAS : l'erreur se lit dans `error`. Avalee, une panne
  // rendait `{}`, tous les messages du cycle partaient marques
  // « [TÉLÉPHONE HÔTE] », et le seul journal accusait la config de l'hote au
  // lieu de la panne.
  const bloc = messages.slice(messages.indexOf('async function chargerKnowledge'))
  assert.match(bloc.slice(0, 600), /if \(error\) throw new Error/)
  assert.match(messages, /envoi suspendu/)
})

test('un message MARQUE ne part pas au voyageur', () => {
  // Regle deja posee pour le code d'acces (cron-arrival-code refuse l'envoi).
  // « Appelez-moi au [TÉLÉPHONE HÔTE] » est pire que pas de message — le texte
  // passe en plus par Haiku, qui peut le reformuler ou l'inventer.
  assert.match(messages, /ENVOI ANNULE/)
  const bloc = messages.slice(messages.indexOf('async function generateAutoMessage'))
  assert.ok(bloc.indexOf('ENVOI ANNULE') < bloc.indexOf('anthropic.messages.create'),
    'le refus doit preceder l appel au modele')
})

test('on ne signale QUE les placeholders que le template utilise', () => {
  // Sinon : un avertissement par message, par bien, toutes les 5 minutes — le
  // signal diagnostique devient du bruit permanent.
  // L'EFFET est mesure dans `tests/balises.test.js` (« on ne signale QUE les
  // balises que le texte utilise ») ; la regle elle-meme vit desormais la-bas.
  const balises = lire('lib/balises.js')
  assert.match(balises, /const utilise = \(cle\) => src\.includes/)
  assert.match(balises, /if \(utilise\(cle\)\) manquants\.push\(cle\)/)
})

test('la knowledge est chargee UNE FOIS par bien, pas par message', () => {
  // La donnee est constante pour un couple (hote, bien) ; la lire par
  // (template x reservation) multipliait les requetes dans un cron plafonne.
  assert.match(messages, /const _knowledge = new Map\(\)/)
  assert.match(messages, /async function knowledgeDuBien/)
  const bloc = messages.slice(messages.indexOf('async function generateAutoMessage'))
  assert.ok(!/chargerKnowledge\(/.test(bloc), 'plus de lecture depuis la generation du message')
})

test('la knowledge est transmise aux deux appels de generateAutoMessage', () => {
  // Chargee en amont, une fois par bien : la generation ne lit plus la base.
  // ⚠ `await` en tete : sans lui, la DEFINITION de la fonction etait comptee
  // comme un appel, et le test annoncait trois appels pour deux.
  const appels = messages.match(/await generateAutoMessage\([^)]*\)/g) || []
  assert.equal(appels.length, 2, appels.join(' | '))
  // Depuis l'etape 2 du chantier traduction, la langue du voyageur suit la
  // knowledge : les DEUX sites la passent (un oubli enverrait en francais).
  appels.forEach(a => assert.match(a, /guestName, k, userId, langueT?\)$/, a))
})


// ─── EXIGENCE THIERRY : un blocage ne doit JAMAIS etre silencieux ───────────
test('un ENVOI ANNULE previent l hote', () => {
  // « Un voyageur prive de messages sans que l'hote le sache, c'est le bug de
  // Regina en pire. » Le blocage protege le voyageur d'un message troue ; il ne
  // doit pas priver l'hote de l'information qui le repare.
  assert.match(messages, /await prevenirManque\(userId, property, template, booking, manquants\)/)
  const bloc = messages.slice(messages.indexOf('async function prevenirManque'))
  assert.match(bloc.slice(0, 900), /reportIncident\('message_non_envoye'/)
})

test('l alerte dit QUOI, OU, et OU LE CORRIGER', () => {
  const bloc = messages.slice(messages.indexOf('async function prevenirManque'))
  const t = bloc.slice(0, 1200)
  assert.match(t, /template\.event_type/, 'quel message')
  assert.match(t, /booking\.arrival/, 'quel sejour')
  assert.match(t, /propertyName/, 'quel bien')
  // ⚠ L'HOTE LIT LE NOM DE L'INFORMATION, PAS SA CLE — constat de la seconde
  // review : la phrase disait « Manque : wifi_mdp ». `etiquetteDe` la traduit.
  assert.match(t, /manquants\.map\(etiquetteDe\)\.join/, 'quelle information, en clair')
  assert.match(t, /OU_RENSEIGNER\[m\]/, 'ou le renseigner')
  // ⚠ LA TABLE A DEMENAGE dans `lib/balises.js` (une seule source), et le
  // LIBELLE nomme l'ecran qui existe aujourd'hui : depuis le lot 3 de la base
  // de connaissance V5, c'est l'ecran V5 (l'ancienne page redirige vers lui).
  // ⚠ ET L'ECRAN A CHANGE LE 8 NOVEMBRE 2026 : la fiche du logement, bloc
  // « Accueil du voyageur ». Le chemin nomme LE logement de l'alerte.
  const { OU_REMPLIR } = require('../lib/balises')
  assert.equal(OU_REMPLIR.telephone_hote, 'Logements → <nom du logement> → Accueil du voyageur → Téléphone')
  // Par FONCTION (review 1 du lot) : un nom porteur de `$&` ne doit pas
  // devenir un motif de remplacement.
  assert.match(t, /replace\('<nom du logement>', \(\) => nom\)/, 'le gabarit est rempli par le nom du bien')
})

test('l alerte ne fait jamais echouer le cycle', () => {
  // Une notification ratee ne doit pas empecher les autres messages de partir.
  const bloc = messages.slice(messages.indexOf('async function prevenirManque'))
  assert.match(bloc.slice(0, 1400), /catch[\s\S]*?console\.error/)
})

test('« message non envoye » a un libelle, et il REVEILLE', () => {
  process.env.SUPABASE_URL = 'http://localhost'
  process.env.SUPABASE_SERVICE_KEY = 'test'
  const { LABELS, SANS_SMS } = require('../lib/founder-notify')
  assert.ok(LABELS.message_non_envoye, 'sinon l alerte afficherait le code brut')
  // ⚠ Contrairement au remboursement automatique : un voyageur qui arrive et ne
  // recoit rien est urgent. L'anti-spam (1/h par bien) borne le bruit.
  assert.ok(!SANS_SMS.has('message_non_envoye'))
})

test('l adresse du chemin Channex voyage avec son code postal et sa ville', () => {
  // Recette du 9 novembre 2026 : la fiche range l'adresse en trois champs.
  // Sans eux, le voyageur Channex aurait reçu la rue seule.
  assert.match(channexProps, /zip_code: p\.zip_code/)
  assert.match(channexProps, /city: p\.city/)
  const selectRecolle = channexProps.replace(/'\s*\+\s*'/g, '')
  assert.match(selectRecolle, /select\('[^']*address, zip_code, city[^']*'\)/,
    'le code postal et la ville doivent etre SELECTIONNES, pas seulement recopies')
})
