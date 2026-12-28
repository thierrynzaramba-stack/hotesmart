// tests/cron-taches.test.js
// LA LISTE DES TACHES DU CYCLE, ET SON ORDRE.
//
// ⚠ POURQUOI CE TEST EXISTE. `api/cron.js` est le fichier le plus dangereux du
// depot : il orchestre tout, et la regle du depot veut qu'il soit TOUJOURS
// regenere en entier, jamais rapiece. Une regeneration peut perdre une tache
// sans que rien ne rougisse — le cycle continue de repondre 200, et ce qui a
// disparu ne se voit qu'a l'absence de ses effets, des jours plus tard.
//
// Ce test fige donc la liste ATTENDUE, ecrite a la main. Un ajout volontaire
// se declare ici, en une ligne ; un retrait accidentel rougit.

// `lib/channels/channex.js` construit un client au chargement : on lui donne de
// quoi se construire, jamais de quoi atteindre une base reelle.
process.env.SUPABASE_URL = process.env.SUPABASE_URL || 'http://localhost:54321'
process.env.SUPABASE_SERVICE_KEY = process.env.SUPABASE_SERVICE_KEY || 'cle-de-test'
process.env.CHANNEL_BASE_URL = process.env.CHANNEL_BASE_URL || 'http://localhost:1/api/v1'
process.env.CHANNEL_API_KEY = process.env.CHANNEL_API_KEY || 'cle-de-test'

const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('fs')
const path = require('path')

const source = fs.readFileSync(path.join(__dirname, '..', 'api', 'cron.js'), 'utf8')

// ⚠ ECRITE A LA MAIN, JAMAIS DERIVEE DU FICHIER. Un attendu calcule depuis le
// code teste dirait toujours oui.
const TACHES = [
  'refresh_tokens', 'biens_channel', 'file_sync_ari', 'backfill_messages',
  'poll_channel_feed', 'sonde_batteries', 'sonde_volume_messages',
  'sonde_evenements', 'sonde_croissance', 'sonde_surreservation',
  'poll_avis_channel',
  // ⚠ AJOUTEE LE 27 OCTOBRE 2026 : le rattrapage des colonnes derivees des
  // revenus, a 04:00 heure de PARIS. Placee la pour la meme raison que ses
  // voisines — apres les sondes, avant le dispatch — et avec les memes
  // garde-fous : marqueur pose AVANT le travail, budget mur, plafond de lignes
  // par passage. L'ORDRE compte dans ce tableau : il est compare a la sequence
  // reelle des appels, pas a un ensemble.
  'revenus_derives',
  'poll_avis_beds24', 'classification_avis',
  'detection_messages', 'rattacher_menages', 'sync_menages', 'expirer_offres',
  'propositions_dues', 'relance_validation', 'tentatives_bloquees',
  'purge_tentatives',
  // ⚠ AJOUTEE LE 27 DECEMBRE 2026 (lot 2 du chantier fiches menage) : les
  // photos de controle de fin de menage de plus de six mois (decision D8). Une
  // fois par jour, marqueur `purge-controles` pose apres le travail. Juste
  // apres l'autre purge quotidienne : meme nature, meme cadence.
  'purge_controles',
  // ⚠ AJOUTEE LE 28 DECEMBRE 2026 (lot 3b du chantier fiches menage) : le
  // placement des blocs periodiques, une fois par jour de Paris a partir de
  // 8 h (il peut creer un menage « Periodique » et prevenir sa prestataire :
  // jamais la nuit). Juste apres les purges quotidiennes, AVANT le dispatch.
  'blocs_periodiques',
  // ⚠ AJOUTEE LE 7 DECEMBRE 2026 (sous-lot 4d, etape 2) : le retour seul des
  // evenements a date fixe, une fois par jour de Paris. JUSTE AVANT le pilote,
  // et c'est voulu : l'edition creee le matin est tarifee dans le meme passage.
  'retour_evenements',
  'pilote_yieldflow',
  // 28 octobre 2026 — le releve mensuel des comparables
  // (spec-revenus-comparables). Place APRES le pilote, comme lui une tache
  // a cadence lente qui ne traite qu'UN bien par passage.
  'comparables_releves',
  'naissances_avis', 'relances_avis',
  'auto_validation_avis',
  // ⚠ AJOUTEE LE 27 OCTOBRE 2026 (chantier « delai de reponse IA », lot 2) :
  // les brouillons de reponse IA echus partent. Placee ICI, juste avant le
  // dispatch, pour la raison qui gouverne tout ce tableau — elle ENVOIE (un
  // appel provider par brouillon), et le dispatch est le poste le plus couteux
  // du cycle. Elle porte son propre budget mur de 20 s et un plafond de 30 par
  // cycle : le reliquat part au cycle suivant, avec son echeance intacte.
  'brouillons_dus',
  // ⚠ AJOUTEE LE 8 NOVEMBRE 2026 (PWA lot 2c-1) : les notifications qui
  // attendaient la fin des heures calmes partent, regroupees par personne.
  // Juste apres les brouillons et avant le dispatch : elle ENVOIE aussi.
  'notifications_file',
  // ⚠ AJOUTEE LE 10 NOVEMBRE 2026 (lot Avis V5, etape 2) : les trois chiffres
  // de la page Avis, calcules a 06:00 et 18:00 heure de Paris et pour le
  // logement neuf. APRES les classifications (un verdict frais compte), AVANT
  // le dispatch, avec un budget mur de 10 s et un plancher de 25 s laisse au
  // reste du cycle.
  'resume_avis',
  // ⚠ AJOUTEE LE 11 NOVEMBRE 2026 (spec avis-v5 spec-traduction-avis.md) : les
  // traductions des avis. APRES les classifications (l'extrait est traduit
  // dans le meme appel), AVANT le dispatch, budget mur de 12 s, plancher de
  // 25 s, et le plafond de cout decide par Thierry (10 par passage, 100 par
  // jour, zero si la file est vide).
  'traduction_avis',
  // ⚠ AJOUTEE LE 10 DECEMBRE 2026 (spec-messages-traduction.md §4.2) : les
  // traductions des messages, reprise des sejours en cours et a venir
  // comprise. Juste apres les avis, AVANT le dispatch, budget mur de 12 s,
  // plancher de 25 s, et le plafond de cout decide par Thierry (10 par
  // passage, 200 par jour, zero si la file est vide).
  'traduction_messages',
  'dispatch_changements',
  // Dette 59, 19 octobre 2026 — la seule entree neuve de ce lot.
  'releve_canaux'
]

const mesurees = [...source.matchAll(/chrono\.mesure\('([a-z_0-9]+)'/g)].map(m => m[1])

test('LE TEST QUI COMPTE : la liste des taches du cycle est exactement celle attendue', () => {
  assert.deepEqual(mesurees, TACHES)
})

test('aucune tache en double : une mesure par poste', () => {
  assert.equal(new Set(mesurees).size, mesurees.length)
})

// ⚠ L'ORDRE EST UNE DECISION, PAS UN HASARD. Les sondes anti-boucle doivent
// tourner AVANT le dispatch, qui est le poste le plus couteux ; et le releve
// des canaux passe en DERNIER, parce qu'il est le moins urgent et qu'il prend
// ce qui reste du budget de 60 s.
test('le releve des canaux est le dernier poste du cycle', () => {
  assert.equal(mesurees[mesurees.length - 1], 'releve_canaux')
})

test('les sondes anti-boucle tournent avant le dispatch', () => {
  for (const sonde of ['sonde_croissance', 'sonde_volume_messages', 'sonde_evenements']) {
    assert.ok(mesurees.indexOf(sonde) < mesurees.indexOf('dispatch_changements'),
      `${sonde} passe apres le dispatch`)
  }
})

// ⚠ CHAQUE POSTE EST ATTRAPE. Un poste qui leve hors d'un `try` tue le cycle
// entier : les taches suivantes ne tournent pas, et le heartbeat n'est jamais
// ecrit. C'est la lecon « erreur avalee, cron a 200 », prise par l'autre bout.
test('LE TEST QUI COMPTE : le releve des canaux ne peut pas faire echouer le cycle', () => {
  const bloc = source.slice(source.indexOf("chrono.mesure('releve_canaux'"))
  const avant = source.slice(0, source.indexOf("chrono.mesure('releve_canaux'"))
  // Le `try {` qui le precede immediatement, et le `catch` qui le suit.
  assert.match(avant.slice(-400), /try \{[\s\S]*$/,
    'le releve des canaux n est pas dans un try')
  assert.match(bloc.slice(0, 900), /catch \(err\)[\s\S]*results\.errors\.push/,
    'son erreur n est pas attrapee ni journalisee dans results.errors')
})

test('le releve des canaux est borne en temps et en nombre', () => {
  const mod = fs.readFileSync(path.join(__dirname, '..', 'lib', 'canaux-du-bien.js'), 'utf8')
  assert.match(mod, /const BUDGET_MS = \d+/, 'aucun budget de temps')
  assert.match(mod, /const COMPTES_MAX = \d+/, 'aucune borne de comptes')
  const { BUDGET_MS, COMPTES_MAX } = require('../lib/canaux-du-bien')
  assert.ok(BUDGET_MS > 0 && BUDGET_MS <= 15000,
    `budget de ${BUDGET_MS} ms : le cycle entier est plafonne a 60 s`)
  assert.ok(COMPTES_MAX > 0 && COMPTES_MAX <= 25)
})

test('le cycle journalise son bilan de canaux dans results', () => {
  assert.match(source, /results\.canaux = /)
})

// PWA lot 2c-1 (seconde review) : la passe de la file reçoit le budget du cycle.
// Sans lui, elle enverrait jusqu'à son plafond même quand le cycle n'a plus le
// temps — et un groupe pris serait perdu au moment où la fonction est tuée.
test('la passe de la file des notifications reçoit le budget du cycle', () => {
  const bloc = source.slice(source.indexOf("chrono.mesure('notifications_file'"))
  assert.match(bloc.slice(0, 400), /viderFileNotifications\(\{\s*resteMs:\s*\(\)\s*=>\s*55000 - chrono\.total\(\)\s*\}\)/)
})
