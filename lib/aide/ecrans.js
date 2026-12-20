// lib/aide/ecrans.js — LES ÉCRANS QUE L'AIDE CONNAÎT (spec-aide-hotesmart.md).
//
// Une seule liste, pour trois usages :
//   1. reconnaître l'écran où se trouve l'hôte, depuis le chemin de la page
//      (`ecranDuChemin`) — le navigateur n'envoie QUE `location.pathname`, et
//      c'est le serveur qui décide de quel écran il s'agit ;
//   2. dire à l'IA quels écrans existent et lesquels l'utilisateur peut ouvrir
//      (`domaine` : le droit qu'il faut pour lire l'écran) ;
//   3. transformer une étape de l'IA en lien vers le bon écran (`lien`) — une
//      étape ne porte jamais d'adresse écrite par le modèle, seulement un
//      identifiant d'écran pris dans cette liste.
//
// ⚠ LES IDENTIFIANTS SONT CEUX DES REPÈRES (`data-aide="<ecran>.<element>"`,
// CLAUDE.md « AIDE HÔTESMART ») et de `data-ecrans` dans pages/guide.html.
// tests/aide-reperes.test.js refuse un catalogue ou une section du guide qui
// nomme un écran absent d'ici.
//
// `domaine` : un domaine de lib/permissions.js, 'titulaire' (titulaire seul),
// ou null (tout utilisateur du compte). ⚠ UNE PAGE QUI REFUSE UN MEMBRE
// (`exigerCompteProprePage`) EST 'titulaire', quel que soit son domaine
// métier : sinon l'IA propose à un membre un lien vers une page de refus
// (review 1 du lot, constat D1 : Base de connaissance, Prestataires, Réglages,
// Réservation directe). tests/aide-regles.test.js le tient, page par page.
// `page` : le fichier source de l'écran (ce test le lit).

const ECRANS = [
  { id: 'aujourdhui', page: 'pages/aujourdhui.html', nom: 'Aujourd’hui', lien: '/pages/aujourdhui', domaine: null,
    chemins: ['/', '/index', '/dashboard', '/pages/aujourdhui'] },
  { id: 'calendrier', page: 'pages/calendrier.html', nom: 'Calendrier', lien: '/calendrier', domaine: 'reservations',
    chemins: ['/calendrier', '/pages/calendrier'] },
  { id: 'messages', page: 'pages/messages.html', nom: 'Messages', lien: '/messages', domaine: 'messages',
    chemins: ['/messages', '/pages/messages', '/apps/agent-ai'] },
  { id: 'connaissance', page: 'pages/connaissance.html', nom: 'Base de connaissance', lien: '/connaissance', domaine: 'titulaire',
    chemins: ['/connaissance', '/pages/connaissance'] },
  { id: 'menages', page: 'pages/menages.html', nom: 'Ménages', lien: '/menages', domaine: 'menages',
    chemins: ['/menages', '/pages/menages'] },
  { id: 'prestataires', page: 'apps/menages/prestataires.html', nom: 'Prestataires de ménage', lien: '/apps/menages/prestataires', domaine: 'titulaire',
    chemins: ['/apps/menages/prestataires'] },
  { id: 'logements', page: 'pages/logements.html', nom: 'Logements', lien: '/logements', domaine: 'reservations',
    chemins: ['/logements', '/pages/logements'] },
  { id: 'logement-nouveau', page: 'pages/logement-nouveau.html', nom: 'Ajouter un logement', lien: '/logements/nouveau', domaine: 'titulaire',
    chemins: ['/logements/nouveau', '/pages/logement-nouveau'] },
  // La fiche d'UN logement : son adresse porte l'identifiant du bien, l'IA ne
  // l'invente pas — le lien mène à la liste, d'où l'hôte ouvre la fiche.
  { id: 'logement', page: 'pages/logement.html', nom: 'Fiche du logement', lien: '/logements', domaine: 'reservations',
    chemins: ['/pages/logement'], motif: /^\/logements\/[^/]+$/ },
  { id: 'avis', page: 'pages/avis.html', nom: 'Avis', lien: '/avis', domaine: 'avis',
    chemins: ['/avis', '/pages/avis'] },
  { id: 'reglages', page: 'pages/settings.html', nom: 'Réglages', lien: '/settings', domaine: 'titulaire',
    chemins: ['/settings', '/pages/settings'] },
  { id: 'abonnement', page: 'pages/abonnement.html', nom: 'Abonnement', lien: '/abonnement', domaine: 'titulaire',
    chemins: ['/abonnement', '/pages/abonnement'] },
  { id: 'charges', page: 'pages/charges.html', nom: 'Compte de charges', lien: '/charges', domaine: 'titulaire',
    chemins: ['/charges', '/pages/charges'] },
  { id: 'yieldflow', page: 'apps/yield/index.html', nom: 'YieldFlow', lien: '/apps/yield', domaine: 'reservations',
    chemins: ['/apps/yield', '/apps/yield/index'] },
  { id: 'prix', page: 'apps/yield/prix.html', nom: 'Prédiction de prix', lien: '/apps/yield/prix', domaine: 'reservations',
    chemins: ['/apps/yield/prix'] },
  { id: 'evenements', page: 'apps/yield/evenements.html', nom: 'Ce qui fait bouger vos prix', lien: '/apps/yield/evenements', domaine: 'reservations',
    chemins: ['/apps/yield/evenements'] },
  { id: 'comparables', page: 'apps/yield/comparables.html', nom: 'Choisir vos comparables', lien: '/apps/yield/comparables', domaine: 'reservations',
    chemins: ['/apps/yield/comparables'] },
  { id: 'marche', page: 'apps/yield/marche.html', nom: 'Le marché', lien: '/apps/yield/marche', domaine: 'reservations',
    chemins: ['/apps/yield/marche', '/apps/yield/marche-global', '/apps/yield/marche-temperature'] },
  { id: 'reservation-directe', page: 'apps/reservation-directe/index.html', nom: 'Réservation directe', lien: '/apps/reservation-directe', domaine: 'titulaire',
    chemins: ['/apps/reservation-directe', '/apps/reservation-directe/index'] }
]

// Une section du guide qui ne parle d'aucun écran en particulier (démarrer,
// installer l'appli…) : elle n'est choisie que par ses mots.
const GENERAL = 'general'

const PAR_ID = new Map(ECRANS.map(e => [e.id, e]))

const estEcran = (id) => PAR_ID.has(String(id || ''))

/** Le chemin d'une page, nettoyé : sans `.html`, sans barre finale, minuscules. */
function normaliserChemin (chemin) {
  let c = String(chemin || '').split(/[?#]/)[0].trim().toLowerCase()
  if (!c.startsWith('/') || c.length > 200) return null
  c = c.replace(/\.html$/, '').replace(/\/+$/, '')
  return c || '/'
}

/** L'écran d'un chemin de page, ou null si l'aide ne le connaît pas. */
function ecranDuChemin (chemin) {
  const c = normaliserChemin(chemin)
  if (!c) return null
  // Une adresse exacte passe avant un motif : `/logements/nouveau` est l'écran
  // d'ajout, pas la fiche d'un logement nommé « nouveau ».
  for (const e of ECRANS) if (e.chemins.includes(c)) return e.id
  for (const e of ECRANS) if (e.motif && e.motif.test(c)) return e.id
  return null
}

const ecran = (id) => PAR_ID.get(String(id || '')) || null

module.exports = { ECRANS, GENERAL, estEcran, ecran, ecranDuChemin, normaliserChemin }
