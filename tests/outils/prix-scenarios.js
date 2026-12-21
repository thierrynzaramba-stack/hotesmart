// tests/outils/prix-scenarios.js — la page « Prédiction de prix » montée en
// entier (banc des pages V5 : vrai moteur i18n, vrai nav.js, vrais modules
// partagés), et rendue dans une suite de scénarios qui la font parler partout.
//
// ⚠ POURQUOI UN OUTIL (pages V5, lot 3b — même méthode qu'au lot 2b,
// tests/outils/prestataires-scenarios.js). Le lot sort ~300 textes de la page
// vers les dictionnaires. Deux preuves en dépendent, et elles doivent voir la
// page dans les MÊMES états :
//   - la parité du français entre la page d'avant et celle d'après (faite une
//     fois, spec §10.6 ; la page d'avant n'est plus dans l'arbre) ;
//   - tests/prix-i18n.test.js : aucun texte en dur, et l'anglais ou
//     l'espagnol sans phrase française.
// Chaque « photo » porte le texte visible du contenu (`main`, blancs
// réduits), les attributs lus par l'hôte (`title`, `aria-label`,
// `placeholder`) et le journal des `confirm` / `alert`.
//
// ⚠ LES DONNÉES DU MOTEUR NE SONT DES MOTS D'AUCUNE LANGUE (« Qresume1 »,
// « Qpreuve »…), sauf ce que le moteur nomme lui-même et que la page traduit
// à l'affichage (niveaux, jours de la semaine) ou garde en français par
// décision (codes des motifs, segments). Le test sait reconnaître ces
// derniers : il les relit dans shared/yield-motifs.js.
const fs = require('fs')
const path = require('path')
const { monterPage, evaluerModule, modulesDuMoteur } = require('./banc-page')

const RACINE = path.join(__dirname, '..', '..')
const PAGE = 'apps/yield/prix.html'

const SESSION = { access_token: 'jeton-session', user: { id: 'u-moi', email: 'thierry@exemple.test', user_metadata: {} } }
const BIENS = { data: [{ id: 'B1', name: 'Loft' }, { id: 'B2', name: 'Chalet' }], error: null }

// Le mois courant, à Paris (la page compare `periode` à ce mois-là).
const moisParis = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Paris' }).format(new Date()).slice(0, 7)
const decaler = (c, n) => new Date(Date.UTC(Number(c.slice(0, 4)), Number(c.slice(5)) - 1 + n, 1)).toISOString().slice(0, 7)
const jour = (mois, j) => `${mois}-${String(j).padStart(2, '0')}`

// ─── Les données d'un mois ───────────────────────────────────────────────────
function donneesDuMois (mois, { pilote = 'yieldflow' } = {}) {
  const courant = moisParis()
  const futur = mois >= courant
  const n1 = (o = {}) => ({ date: jour(decaler(mois, -12), 6), prix_vendu: 130, vendue_a_ce_delai: true, rang: 2, rang_n1: 2,
    etage: 'a', alignement: 'meme_date_ferie_fixe', meme_segment: true, ...o })
  const N = (j, o) => ({ date: jour(mois, j), segment: 'hors_vacances', niveau: 'Moyen', etiquette: 'Moyen', delai_jours: futur ? j : -j,
    couches: [], non_calculable: [], n1: n1(), ...o })
  const nuits = [
    N(1, { delai_jours: -5, vendue: true, prix_vendu: 120, ouverte: true, n1: n1({ rang: 1, rang_n1: 1 }) }),
    N(2, { delai_jours: -4, vendue: true, prix_vendu: null, prix_actuel: null }),
    N(3, { delai_jours: -3, prix_actuel: 90, ouverte: true }),
    N(4, { ouverte: true, suggestion: 150, prix_actuel: 140, niveau: 'Haut', etiquette: 'Haut · samedi', etiquette_corrigee: true,
      jour_semaine: 'samedi', cumul: true,
      prime_exceptionnel: { prix: 170, resume: 'Qpreuve1', preuve_date: jour(decaler(mois, -12), 4), preuve_autre_jour: { jour_preuve: 'vendredi', prudent: true },
        reference_amincie: true, amincie_systematique: false, plafonne: true },
      n1: n1({ vendue_a_ce_delai: true, rang: 2, rang_n1: 3, etage: 'b', ecart_jours: 2, meme_segment: false, segment: 'ferie' }),
      couches: [{ nom: 'jour_de_semaine', agit: true, resume: 'Qresume1', detail: 'Qdetail1' }, { nom: 'pression', agit: true, resume: 'Qpression', detail: 'Qdetail2' },
        { nom: 'Qcouche', agit: false, detail: 'Qdetail3' }] }),
    N(5, { ouverte: true, suggestion: 100, prix_actuel: 120, niveau: 'Base', etiquette: 'Base',
      releve_n1: { prix: null, motif_sans_prime: 'prime_retiree_par_la_pression', ecart_pression: -0.25, resume: 'Qpreuve2' },
      n1: n1({ vendue_a_ce_delai: false, prix_vendu: 95, rang: 1, rang_n1: 1, etage: 'c' }),
      couches: [{ nom: 'pression', agit: true, resume: 'Qpression', detail: 'Qdetail4' }] }),
    N(6, { ouverte: true, suggestion: 110, prix_actuel: 110, etiquette: 'Moyen',
      releve_n1: { prix: null, motif_sans_prime: 'releve_retire_par_le_delai', resume: 'Qpreuve3' },
      n1: { date: null, raison: 'pas_de_comparable', alignement: 'pas_de_comparable' } }),
    // Les noms que le moteur pose, tels quels (lot 3c) : l'écran les écrit dans
    // la langue de l'hôte, en français comme Événements.
    N(7, { segment: 'pont', libelle: 'pont Ascension', ouverte: true, suggestion: 130, niveau: 'Très haut', etiquette: 'Très haut',
      prime_exceptionnel: { prix: null, motif_sans_prime: 'releve_non_repris_reglage_de_l_hote', resume: 'Qpreuve4' },
      n1: n1({ prix_vendu: null, etage: 'a-bis' }) }),
    N(8, { segment: 'vacances_zone_du_bien', libelle: 'Vacances de Noël', hors_fenetre: true, projection: true, projection_motif: 'fenetre', ouverte: null,
      ouverture_prevue: jour(decaler(mois, 3), 1), suggestion: 140, niveau: 'Haut', etiquette: 'Haut' }),
    N(9, { segment: 'vacances_zone_du_bien', ouverte: false, projection: true, projection_motif: 'fermee', suggestion: 175, niveau: 'Exceptionnel',
      etiquette: 'Exceptionnel', fourchette_exceptionnel: { bas: 170, plafond: 260 },
      prime_exceptionnel: { prix: 175, resume: 'Qpreuve5', preuve_date: jour(decaler(mois, -12), 1), plafonne: false } }),
    N(10, { segment: 'vacances_zone_du_bien', ouverte: false, projection: true, projection_motif: 'fermeture', suggestion: 120 }),
    N(11, { segment: 'vacances_zone_du_bien', ouverte: false, projection: true, projection_motif: 'fermee_inconnu', suggestion: 120 }),
    N(12, { segment: 'vacances_zone_du_bien', ouverte: null, projection: true, projection_motif: 'non_renseignee', suggestion: 120 }),
    N(13, { segment: 'vacances_zone_du_bien', hors_fenetre: true, ouverte: null, ouverture_prevue: jour(decaler(mois, 4), 1) }),
    N(14, { segment: 'vacances_zone_du_bien', hors_fenetre: true, ouverte: null }),
    N(15, { segment: 'vacances_zone_du_bien', ouverte: false, prix_hote: 160, prix_actuel: 150, suggestion: 140 }),
    N(16, { segment: 'vacances_zone_du_bien', ouverte: true, suggestion: null, prix_actuel: 100, non_calculable: ['echantillon_sous_le_seuil'] }),
    N(17, { segment: 'vacances_zone_du_bien', ouverte: true, prix_hote: 150, prix_actuel: 150, suggestion: 145 }),
    N(18, { segment: 'vacances_zone_du_bien', ouverte: true, suggestion: 130, prix_actuel: null, niveau: 'Qniveau', etiquette: 'Qniveau' })
  ]
  const seg = (o = {}) => ({ nuits: 3, arrivee: jour(mois, 1), depart: jour(mois, 4), canal: 'Qcanal', prix_total: 450, confirme: true,
    plein: true, debut: true, fin: false, ...o })
  const sejours = {
    annee: nuits.map((_, i) => i === 0 ? seg({ confirme: false, statut: 'Qstatut', chevauchement: true }) : (i === 1 ? seg({ confirme: false, statut: null, nuits: 1 }) : null)),
    n1: nuits.map((_, i) => i === 0 ? seg({ vendu_a_ce_delai: true }) : (i === 1 ? seg({ vendu_a_ce_delai: false }) : (i === 2 ? seg({ vendu_a_ce_delai: null, plein: false }) : null)))
  }
  const tuile = (n, o) => ({ periode: decaler(courant, n), nuits: 30, a_monter: 0, a_baisser: 0, gain: 0, vendues: 0, alertes: {}, affiche: decaler(courant, n) === mois, passe: n < 0, ...o })
  const radar = [
    tuile(-1, { alertes: { fermees: 2 }, ca: { a_date: 900, n1: 800, variation: 0.125 } }),
    tuile(0, { a_monter: 3, a_baisser: 1, gain: 45, vendues: 2, alertes: { en_retard: 2 }, ca: { a_date: 1200, n1: 1000, variation: 0.2, fiable: false } }),
    tuile(1, { vendues: 1, alertes: { segments_incertains: 3 } }),
    tuile(2, { alertes: { pas_encore_ouvertes: 5, premiere_ouverture: jour(decaler(courant, 3), 1) } }),
    tuile(3, { alertes: { pas_encore_ouvertes: 1, premiere_ouverture: jour(decaler(courant, 4), 1) } }),
    tuile(4, { alertes: { pas_encore_ouvertes: 2 } }),
    tuile(5, { alertes: { non_renseignees: 4 } }),
    tuile(6, { alertes: {} }),
    tuile(7, { alertes: { en_retard: 1 } }),
    tuile(8, { a_monter: 1, gain: -10, alertes: { fermees: 1 }, ca: { a_date: 300, n1: 400, variation: -0.25, non_calculable: false } }),
    tuile(9, { a_baisser: 2, gain: 0, alertes: { non_renseignees: 1 } }),
    tuile(10, { a_monter: 1, gain: 1234, alertes: { segments_incertains: 1, en_retard: 0 } }),
    tuile(11, { alertes: { fermees: 1 } }),
    tuile(12, { alertes: { segments_incertains: 1 } }),
    tuile(13, { alertes: { non_renseignees: 1 } })
  ]
  const niveaux = [
    { nom: 'Base', prix: 90, prix_mesure: 88.5 },
    { nom: 'Moyen', prix: 110, prix_mesure: 104, etire: true },
    { nom: 'Haut', prix: 130, prix_calcule: 128, fixe_par_hote: true },
    { nom: 'Très haut', prix: 150, prix_calcule: 145, ajuste_pour_ordre: true },
    { nom: 'Exceptionnel', prix: 170, prix_mesure: 170, confondu_avec: 'Très haut' }
  ]
  return {
    nuits,
    sejours,
    radar,
    pression: { [mois]: { ecart: 0.1 } },
    bien: { pilote, inventory_units: 1 },
    grille: {
      base: { fiable: true, echantillon: 40, reservations: 12, min: 80, max: 260, plafond: 260, niveaux, ordre_rompu: ['Haut', 'Très haut'] },
      positions: {
        hors_vacances: { fiable: true, niveau: 'Moyen', indice: 2 },
        vacances_zone_du_bien: { fiable: true, niveau: 'Haut', indice: 3, reference_empruntee: 'Qref', echantillon_propre: 1 }
      },
      positions_jour: {
        'hors_vacances|samedi': { fiable: true, niveau: 'Haut', indice: 3 },
        'hors_vacances|vendredi': { fiable: true, niveau: 'Haut', indice: 3 },
        'hors_vacances|dimanche': { fiable: true, niveau: 'Base', indice: 1 },
        'vacances_zone_du_bien|samedi': { fiable: true, niveau: 'Exceptionnel', indice: 5 }
      }
    },
    pied: {
      periode: mois,
      delai_jours: mois > courant ? 12 : (mois === courant ? 3 : -40),
      a_date: { ca: 1200, revpar: 55.5, nuitees: 18 },
      a_date_n1: { ca: 1000, nuitees: 16 },
      vs_n1: { ca: { variation: 0.2, n1: 1000 }, revpar: { estimee: true, variation: -0.05, n1: 58 } },
      jours_ouverts: null,
      capacite_non_calculable: 'capacite_non_calculable',
      projection: { nuitees_min: 20.4, nuitees_max: 24.6 }
    }
  }
}

// Un pied de mois sans chiffres : les « non calculable » et les tirets.
function piedVide (mois) {
  return { periode: mois, delai_jours: null, a_date: null, a_date_n1: null,
    vs_n1: { ca: { non_calculable: 'n1_non_calculable' }, revpar: null }, jours_ouverts: 20,
    projection: { non_calculable: ['aucune_courbe_fiable'] } }
}

// Le prix de départ calculé (shared/prix-depart-jours.js) sur trois jours.
function prixDepart (mois) {
  const c = (niveau, type, prix) => ({ niveau, type, statut: 'calcule', strategies: { juste: prix }, fourchette: { haut: 300 } })
  return {
    etat: 'calcule',
    prix: {
      statut: 'calcule', strategie: 'juste',
      jours: [{ date: jour(mois, 4), type: 'weekend', niveau: 'modere', source: 'mesure' }, { date: jour(mois, 5), type: 'semaine', niveau: 'favorable', source: 'estime' },
        { date: jour(mois, 6), type: 'semaine', niveau: null, source: 'marche' }],
      cases: [c('creux', 'semaine', 80), c('modere', 'semaine', 100), c('favorable', 'semaine', 130), c('pic', 'semaine', 160),
        c('modere', 'weekend', 120), c('favorable', 'weekend', 150), c('pic', 'weekend', 180), { niveau: 'creux', type: 'weekend', statut: 'non_calcule', motif: 'Qcase' }]
    }
  }
}

const MARCHE = {
  lisible: {
    etat: 'releve', releve_le: '2026-11-03T10:00:00Z', statut: 'reference_amincie', nb_comparables: 1, fraicheur_marche: '2026-10-28', lisible: true,
    niveaux_marche: [{ nom: 'Base', prix: 85 }, { nom: 'Moyen', prix: 100 }, { nom: 'Qniveau', prix: 120 }],
    ecarts: [{ nom: 'Base', ecart_eur: 5.5, ecart_pct: 6.25, ecart_airbnb_eur: null }, { nom: 'Moyen', ecart_eur: -10, ecart_pct: -9.1, ecart_airbnb_eur: 0, ecart_airbnb_pct: 0 }],
    niveaux_mesure_12m: [{ prix: 90 }, null, null], niveaux_mesure_12m_airbnb: [null, { prix: 95 }, null], niveaux_mesure_3ans: [{ prix: 88 }, { prix: 99 }, null],
    avertissements: [{ phrase: 'Qavert' }]
  },
  illisible: { etat: 'releve', releve_le: '2026-11-03T10:00:00Z', statut: 'Qstatut', nb_comparables: 3, fraicheur_marche: null, lisible: false },
  absent: { etat: 'aucun' }
}

// ─── Les réponses des endpoints, réglables par scénario ──────────────────────
function api (o = {}) {
  const r = (body, status = 200) => ({ status, body })
  return (u, e) => {
    const q = new URL(u, 'https://hs.test')
    const p = q.pathname
    if (p === '/api/yield-pilote' && e.methode === 'POST') return o.postPilote ? o.postPilote(e) : r({})
    if (p === '/api/yield-pilote' && q.searchParams.has('fenetre_type')) return o.lireFenetre ? o.lireFenetre(q, e) : r({ retrait: { nuits: 0 } })
    if (p === '/api/yield-pilote') return o.pilote ? o.pilote(q) : r(pilote('yieldflow'))
    if (p === '/api/yield-prix') {
      if (o.prixEnPanne) return r({ error: 'Qerreur' }, 500)
      const mois = q.searchParams.get('mois')
      const d = donneesDuMois(mois, { pilote: o.modePilote || 'yieldflow' })
      return r(o.transformer ? o.transformer(d, mois) : d)
    }
    if (p === '/api/marche-comparables') return o.depart === 'panne' ? r({}, 500) : r({ prix_depart: o.depart === 'calcule' ? prixDepart(moisParis()) : (o.depart || null) })
    if (p === '/api/yield-evenements') return r({ calendrier: o.evenements || [] })
    if (p === '/api/yield-marche') return o.marche === 'panne' ? r({ error: 'Qerreur' }, 500) : r(MARCHE[o.marche || 'lisible'])
    if (p === '/api/yield-grille' && e.methode === 'POST') return o.postGrille ? o.postGrille(e) : r({})
    if (p === '/api/yield-grille') return o.grille ? o.grille(q) : r({ valide: true, confirmation: { pilote: true, nuits: 3, du: jour(moisParis(), 10), au: jour(moisParis(), 20), min: 120, max: 140 } })
    return null
  }
}
function pilote (mode, o = {}) {
  const yf = mode === 'yieldflow'
  return {
    pilote: mode, peut_basculer: true, prix_hote: { nuits: 3 },
    ...(yf ? {
      fenetre: { type: 'jours', valeur: 120 },
      ouverture: { derniere: '2026-12-01T08:05:00Z', bilan: { ouvertes: 3, prix: { changees: 2, comptes: { non_calculables: 1 } }, comptes: { sans_prix: 2, sous_plancher: 1 } } }
    } : {}),
    ...o
  }
}

// ⚠ PLUS DE MOTEUR MARQUÉ (lot 3c). Au lot 3b, ce que le moteur écrit restait
// en français, et le test « aucun texte en dur » ne l'ôtait que là où le moteur
// l'écrivait, par une marque. Depuis la décision de Thierry du 20 décembre 2026,
// le moteur parle la langue de l'hôte par le dictionnaire : ses textes sont des
// clés comme les autres, et le test des crochets les juge comme les autres.

function injecteur ({ calendrier, panneI18n, dictionnaires } = {}) {
  return (w, journal, supabase) => {
    // Les dictionnaires servis : ceux du dépôt, ou ceux du scénario (crochets).
    if (dictionnaires) {
      const f = w.fetch
      w.fetch = async (u, opts) => {
        const m = /\/shared\/i18n\/([a-z]+)\.json/.exec(String(u))
        if (m && m[1] !== 'langues' && dictionnaires[m[1]]) {
          journal.fetch.push({ url: String(u), methode: 'GET', entetes: {} })
          const texte = JSON.stringify(dictionnaires[m[1]])
          return { ok: true, status: 200, json: async () => JSON.parse(texte), text: async () => texte }
        }
        return f(u, opts)
      }
    }
    if (panneI18n) {
      const f = w.fetch
      w.fetch = async (u, opts) => String(u).includes('/shared/i18n/') ? Promise.reject(new TypeError('Failed to fetch')) : f(u, opts)
    }
    const mod = (rel) => { const m = evaluerModule(w, rel, {}); delete m.default; return m }
    return {
      ...mod('shared/page-outil.js'),
      ...mod('shared/yieldflow-onglets.js'),
      ...mod('shared/biens-vivants.js'),
      ...modulesDuMoteur(w),
      ...mod('shared/prix-depart-jours.js'),
      supabase,
      requireAuth: async () => SESSION,
      compteCourant: () => null,
      enteteCompte: () => ({}),
      peutLire: () => true,
      estTitulaire: () => true,
      comptes: () => [],
      basculerVers: () => {},
      signOut: async () => {},
      initErrorHandler: () => {},
      apiClient: { calendar: calendrier || { save: async () => {}, retirerPrixHote: async () => {} } }
    }
  }
}

async function monter (o = {}) {
  const fichier = o.fichier || PAGE
  const rel = path.isAbsolute(fichier) ? path.relative(RACINE, fichier) : fichier
  return monterPage(rel, {
    url: o.url || 'https://hs.test/apps/yield/prix',
    session: SESSION, tables: { properties: o.biens || BIENS }, langue: o.langue || 'fr', confirmer: o.confirmer,
    injecter: injecteur(o), api: api(o)
  })
}

// ─── La photo d'un état ──────────────────────────────────────────────────────
const blancs = s => String(s || '').replace(/\s+/g, ' ').trim()
// ⚠ LE DÉTAIL DU PRIX DE DÉPART EST MIS À PART (`depart`) : ses RAISONS sont
// écrites par le calcul (shared/prix-depart-jours.js, `composerJours`) et
// restent en français par décision ; seul son premier morceau — le libellé
// que la page traduit — se juge dans la langue de l'hôte. Le reste de la photo
// ne le contient pas.
function photo (p, nom) {
  const main = p.d.querySelector('main') || p.d.body
  const depart = []
  for (const el of main.querySelectorAll('td.yp-depart[title]')) depart.push(blancs(el.getAttribute('title')))
  for (const el of main.querySelectorAll('.yp-depart-detail')) depart.push(blancs(el.textContent))
  const clone = main.cloneNode(true)
  for (const x of clone.querySelectorAll('script, style, .yp-depart-detail')) x.remove()
  const attributs = []
  for (const el of main.querySelectorAll('[title], [aria-label], [placeholder]')) {
    if (el.matches('td.yp-depart')) continue
    for (const a of ['title', 'aria-label', 'placeholder']) if (el.hasAttribute(a) && el.getAttribute(a).trim()) attributs.push(`${a}=${blancs(el.getAttribute(a))}`)
  }
  return { nom, texte: blancs(clone.textContent), attributs, depart, messages: [...p.journal.confirmations], titre: p.d.title }
}

// ─── Les scénarios ───────────────────────────────────────────────────────────
// Chacun monte la page, la fait parler, et rend ses photos. `o` (langue,
// fichier, dictionnaires) est passé tel quel au montage.
async function scenarios (o = {}) {
  const out = []
  const avec = async (nom, opts, gestes = async () => {}) => {
    const p = await monter({ ...o, ...opts })
    try {
      out.push(photo(p, nom))
      await gestes(p, (n) => out.push(photo(p, `${nom} — ${n}`)))
      out.push({ nom: `${nom} — erreurs`, texte: '', attributs: [], messages: p.journal.erreurs.map(e => 'ERREUR ' + String(e).split('\n')[0]), titre: '' })
    } finally { p.fermer() }
  }
  const ouvrirMarche = async (p) => { const m = p.$('#yp-marche'); m.open = true; m.dispatchEvent(new p.w.Event('toggle')); await p.attendre() }
  const deplierTout = async (p) => { for (const tr of p.$$('tr.cliquable')) { const d = p.$(`#d-${tr.dataset.jour}`); if (d) d.hidden = false } }

  // 1. Piloté : tout le mois, le marché lisible, chaque détail déplié.
  // Les événements du prix de départ : leurs noms sont ceux du moteur (lot 3c).
  const m0 = moisParis()
  const evenements = [
    { debut: jour(m0, 4), fin: jour(m0, 5), nom: 'Vacances de Noël — votre zone', origine: 'officiel', segment: 'vacances_zone_du_bien' },
    { debut: jour(m0, 5), fin: jour(m0, 5), nom: 'pont Ascension', origine: 'officiel', segment: 'pont' },
    { debut: jour(m0, 4), fin: jour(m0, 4), nom: 'Saint-Valentin', origine: 'calendrier', segment: 'commercial:saint_valentin' },
    // Un événement DÉCLARÉ : le jour passe Exceptionnel, et la raison « majoré
    // de … » entre dans les photos (revue du lot 3c, constat 5).
    { debut: jour(m0, 4), fin: jour(m0, 4), nom: 'Qfestival', origine: 'declare', segment: 'evenement:qfestival' }
  ]
  await avec('piloté', { depart: 'calcule', evenements }, async (p, cliche) => {
    await deplierTout(p)
    for (const det of p.$$('details.yp-audit')) det.open = true
    cliche('détails')
    await ouvrirMarche(p); cliche('marché lisible')
    // Mois précédent (terminé) puis suivant (à venir).
    await p.cliquer(p.$('#yp-prec')); cliche('mois précédent')
    await p.cliquer(p.$('#yp-suiv')); await p.cliquer(p.$('#yp-suiv')); cliche('mois suivant')
  })
  // 2. Le marché dans ses autres états.
  for (const m of ['illisible', 'absent', 'panne']) {
    await avec(`marché ${m}`, { marche: m }, async (p, cliche) => { await ouvrirMarche(p); cliche('ouvert') })
  }
  // 3. Désactivé : la projection sans « votre prix », l'activation et ses comptes.
  for (const [nom, compte] of [['5 nuits', { prix_calendrier: { nuits: 5 } }], ['1 nuit', { prix_calendrier: { nuits: 1 } }],
    ['aucune', { prix_calendrier: { nuits: 0 } }], ['illisible', {}], ['fenêtre invalide', null]]) {
    await avec(`activation, ${nom}`, {
      modePilote: 'calendrier',
      pilote: () => ({ status: 200, body: pilote('calendrier', nom === '1 nuit' ? { prix_hote: { nuits: 1 } } : {}) }),
      lireFenetre: () => compte === null ? { status: 400, body: { error: 'Qfenetre' } } : { status: 200, body: compte },
      postPilote: () => ({ status: 400, body: { error: 'Qrefus' } })
    }, async (p, cliche) => {
      await p.cliquer(p.$('#yp-etat')); cliche('confirmation')
      await p.cliquer(p.$('#yp-act-valider')); cliche('refusée')
    })
  }
  await avec('activation, refus sans message', {
    modePilote: 'calendrier', pilote: () => ({ status: 200, body: pilote('calendrier', { prix_hote: null }) }),
    lireFenetre: () => ({ status: 200, body: { prix_calendrier: { nuits: 2 } } }), postPilote: () => ({ status: 400, body: {} })
  }, async (p, cliche) => { await p.cliquer(p.$('#yp-etat')); await p.cliquer(p.$('#yp-act-valider')); cliche('refusée') })
  // 4. La désactivation, avec 3 puis 1 nuit qui gardent le prix de l'hôte.
  for (const n of [3, 1]) {
    await avec(`désactivation, ${n}`, { pilote: () => ({ status: 200, body: pilote('yieldflow', { prix_hote: { nuits: n } }) }), postPilote: () => ({ status: 400, body: {} }) },
      async (p, cliche) => { await p.cliquer(p.$('#yp-etat')); cliche('confirmation'); await p.cliquer(p.$('#yp-des-valider')); cliche('refusée') })
  }
  // 5. La fenêtre : le retrait annoncé, confirmé, et chaque bilan.
  const retrait = (nuits, vendues) => ({ status: 200, body: { retrait: { nuits, du: '2027-05-01', au: '2027-05-30', vendues } } })
  for (const [nom, lire, poser] of [
    ['3 nuits, 1 vendue', retrait(3, 1), { status: 200, body: { retirees: 3 } }],
    ['1 nuit, 2 vendues', retrait(1, 2), { status: 200, body: { retirees: 1, retrait_local: true } }],
    ['3 nuits, local', retrait(3, 0), { status: 200, body: { retirees: 3, retrait_local: true } }],
    ['1 nuit, rouverte', retrait(1, 0), { status: 200, body: { retirees: 1 } }]
  ]) {
    await avec(`fenêtre, ${nom}`, { lireFenetre: () => lire, postPilote: () => poser }, async (p, cliche) => {
      await p.changer(p.$('#yp-fen-valeur'), '60'); await p.cliquer(p.$('#yp-fen-enregistrer')); cliche('retrait annoncé')
      await p.cliquer(p.$('#yp-retrait-valider')); cliche('bilan')
    })
  }
  await avec('fenêtre, lecture illisible', { lireFenetre: () => ({ status: 200, body: { retrait: null } }) },
    async (p, cliche) => { await p.cliquer(p.$('#yp-fen-enregistrer')); cliche('illisible') })
  await avec('fenêtre, refusée', { lireFenetre: () => ({ status: 400, body: {} }) },
    async (p, cliche) => { await p.cliquer(p.$('#yp-fen-enregistrer')); cliche('refusée') })
  await avec('fenêtre, pose refusée', { postPilote: () => ({ status: 400, body: {} }) },
    async (p, cliche) => { await p.cliquer(p.$('#yp-fen-enregistrer')); cliche('refusée') })
  await avec('fenêtre, jamais ouverte', { pilote: () => ({ status: 200, body: { ...pilote('yieldflow'), ouverture: null, fenetre: { type: 'mois', valeur: 1 } } }) })
  await avec('fenêtre, non réglée', { pilote: () => ({ status: 200, body: { ...pilote('yieldflow'), fenetre: null, ouverture: { derniere: '2026-12-01T08:05:00Z', bilan: { ouvertes: 1 } } } }) })
  // 6. La grille : chaque confirmation, chaque refus.
  const geste = (conf) => ({ status: 200, body: { valide: true, confirmation: conf } })
  for (const [nom, rep] of [
    ['3 nuits, deux prix', geste({ pilote: true, nuits: 3, du: '2027-01-02', au: '2027-01-09', min: 120, max: 140 })],
    ['3 nuits, un prix', geste({ pilote: true, nuits: 3, du: '2027-01-02', au: '2027-01-09', min: 130, max: 130 })],
    ['1 nuit', geste({ pilote: true, nuits: 1, du: '2027-01-02', au: '2027-01-02', min: 130, max: 130 })],
    ['aucune', geste({ pilote: true, nuits: 0 })],
    ['non piloté', geste({ pilote: false })],
    ['ouverture inconnue', geste({ pilote: true, ouverture_inconnue: true })],
    ['refusée', { status: 200, body: { valide: false, message: 'Qmessage' } }],
    ['refusée sans message', { status: 200, body: { valide: false } }],
    ['calcul impossible', { status: 400, body: {} }]
  ]) {
    await avec(`grille, ${nom}`, { grille: () => rep, postGrille: () => ({ status: 200, body: { envoi: 'passage_quotidien' } }) }, async (p, cliche) => {
      await p.cliquer(p.$('.yp-niv-edit')); cliche('saisie')
      p.$('#yp-geste-prix').value = '135'
      await p.cliquer(p.$('#yp-geste-verifier')); cliche('confirmation')
      const app = p.$('#yp-geste-appliquer'); if (app) { await p.cliquer(app); cliche('appliquée') }
    })
  }
  await avec('grille, remise au calcul et montant invalide', { postGrille: () => ({ status: 400, body: {} }) }, async (p, cliche) => {
    await p.cliquer(p.$('.yp-niv-x')); cliche('remise au calcul'); await p.cliquer(p.$('#yp-geste-appliquer')); cliche('refusée')
    await p.cliquer(p.$('.yp-niv-edit')); p.$('#yp-geste-prix').value = ''; await p.cliquer(p.$('#yp-geste-verifier')); cliche('montant invalide')
  })
  // 7. La main de l'hôte : saisir, échouer, retirer.
  await avec('main de l hôte', {
    calendrier: { save: async () => { throw new Error('') }, retirerPrixHote: async () => { throw new Error('') } }
  }, async (p, cliche) => {
    await p.cliquer(p.$('[data-editer]')); cliche('saisie')
    await p.cliquer(p.$('[data-valider]')); cliche('refusée')
    await p.cliquer(p.$('[data-retirer]')); cliche('retrait refusé')
  })
  // 8. Les pannes et les refus du chargement.
  await avec('pilote illisible', { pilote: () => ({ status: 503, body: {} }) })
  await avec('activation impossible', { modePilote: 'calendrier', pilote: () => ({ status: 200, body: { pilote: 'calendrier', peut_basculer: false } }) })
  await avec('activation impossible, raison du serveur', { modePilote: 'calendrier', pilote: () => ({ status: 200, body: { pilote: 'calendrier', peut_basculer: false, raison: 'Qraison' } }) })
  await avec('mois illisible', { prixEnPanne: true })
  await avec('prix de départ en panne', { depart: 'panne' })
  await avec('prix de départ, comparables à choisir', { depart: { etat: 'Qetat' } })
  await avec('prix de départ, message du serveur', { depart: { etat: 'Qetat', message: 'Qmessage' } })
  await avec('prix de départ, données insuffisantes', { depart: { etat: 'calcule', prix: { statut: 'non_calculable' } } })
  await avec('aucun logement', { biens: { data: [], error: null } })
  await avec('logements illisibles', { biens: { data: null, error: { message: 'x' } } })
  // 9. Une grille absente, un mois sans chiffres.
  await avec('grille absente', { transformer: (d, mois) => ({ ...d, radar: [], pression: {}, grille: { base: { fiable: false, echantillon: 1 }, positions: {} }, pied: piedVide(mois) }) })
  await avec('grille absente, aucune nuit', { transformer: (d, mois) => ({ ...d, grille: { base: null, positions: {} }, pied: piedVide(mois) }) })
  await avec('grille sans plafond', { transformer: d => ({ ...d, bien: { ...d.bien, inventory_units: 3 }, grille: { ...d.grille, base: { ...d.grille.base, plafond: null, ordre_rompu: [], niveaux: d.grille.base.niveaux.map(n => ({ ...n, etire: false })) } } }) })
  return out
}

module.exports = { scenarios, monter, donneesDuMois, moisParis, pilote, PAGE }
