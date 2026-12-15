// api/yield-evenements.js
// Les EVENEMENTS declares par l'hote — saison thermale, festival, salon.
// Spec : docs/specs/spec-yieldflow-v1.md §6 ter
// Writer : lib/yield/evenements.js — DOC : docs/kb/evenements-yield.md
//
// ⚠ DEUX DOMAINES DE DROITS, LE MEME ARBITRAGE QU'AUX EXCEPTIONS.
//
//   ECRITURE -> `reglages`. Un evenement cree un SEGMENT : declarer « saison
//   thermale, avril a juin » change le niveau auquel le moteur positionnera
//   toutes ces nuits. C'est le meme niveau de consequence qu'un prix, donc le
//   meme droit que le calendrier tarifaire.
//
//   LECTURE -> `reservations`. Les ecrans de statistiques doivent pouvoir
//   AFFICHER les segments de l'hote — sans quoi un niveau « Haut » en plein
//   mois de mai resterait inexplicable a qui le regarde.
//
// Aucun appel provider : ces periodes n'existent chez aucun canal.

const { requirePermission, UUID_RE } = require('../lib/require-permission')
const { peutEcrire } = require('../lib/permissions')
const { createClient } = require('@supabase/supabase-js')
const { estJourISO } = require('../lib/yield/capacite')
const {
  evenementsDuBien, toutesLesOccurrences, creerEvenement, supprimerEvenement,
  reconductionsAProposer, RECURRENCES, PARENTS_AUTORISES, NOM_MAX, DUREE_MAX_JOURS,
  modifierDates, changerRecurrence, faireRevenirLaSerie, confirmerDates, changerRappel
} = require('../lib/yield/evenements')
const { datesCommerciales, DATES, PREFIXE: PREFIXE_COMMERCIAL } = require('../lib/yield/dates-commerciales')
const { reglagesDuBien, poserReglage, NIVEAUX_VALIDES, CRANS_MAX } =
  require('../lib/yield/reglages-segment')
const { calendrier, ORIGINES } = require('../lib/yield/calendrier-pilotage')
const { lireVacances, etendueSource } = require('../lib/yield/vacances')
const R = require('../lib/yield/reference')
const { grilleDuBien } = require('../lib/yield/grille-du-bien')
// Lot 2 « Ce qui fait bouger vos prix » : le reglage par POSITION, nuit par nuit.
const { lignesDuBien, poserPosition, retirerPosition, validerPosition } = require('../lib/yield/reglages-position')
const { positionsDuContexte, NIVEAUX: NIVEAUX_POSES, CALCUL } = require('../lib/yield/positions')
const { simulerPositions, cleDePosition } = require('../lib/yield/simuler-positions')
const { pilotParYield } = require('../lib/pilote-tarifaire')
const { effacerMarqueur } = require('../lib/ouverture-marqueur')

const supabase = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_KEY)

// La meme fenetre d'historique que la page des prix : la grille est une
// propriete du BIEN, pas de l'ecran qui la regarde.
const ANS_GRILLE = 3
// Un geste de l'ecran du lot 4 couvre une selection de nuits : « tout
// l'evenement », un jour, quelques nuits. Une borne, pour qu'une requete ne
// puisse pas ecrire mille lignes d'un coup.
const POSITIONS_PAR_GESTE = 120
const ECRITURES_EN_PARALLELE = 6

// ⚠ LE JOUR A PARIS, PAS LE JOUR DU PROCESS. Aucun `TZ` n'est pose dans
// `vercel.json` : la fonction tourne en UTC. Meme correctif qu'aux exceptions.
function jourLocal (d) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Paris' }).format(d)
}
// ⚠ LES REFUS DE L'ETAPE 3, ANCRES SUR LES MESSAGES DU WRITER (meme raison
// que les autres : une alternative nue capturerait une panne de cablage
// serveur et la rendrait en 400, sans trace).
const RAPPEL_REFUS = /dates probables reservees aux dates variables|dates probables sur une periode passee|dates probables a preciser|rappel sans dates probables|rappel requis|rappel invalide|rappel dans le passe|rappel apres la fin|dates deja connues/
function codeRappel (message) {
  const m = String(message || '')
  if (/dates probables reservees aux dates variables/.test(m)) return 'dates_probables_reservees_aux_dates_variables'
  if (/dates probables sur une periode passee/.test(m)) return 'dates_probables_periode_passee'
  if (/dates probables a preciser/.test(m)) return 'dates_probables_a_preciser'
  if (/rappel sans dates probables/.test(m)) return 'rappel_sans_dates_probables'
  if (/rappel requis/.test(m)) return 'rappel_requis'
  if (/rappel invalide/.test(m)) return 'rappel_invalide'
  if (/rappel dans le passe/.test(m)) return 'rappel_dans_le_passe'
  if (/rappel apres la fin/.test(m)) return 'rappel_apres_la_fin'
  if (/dates deja connues/.test(m)) return 'dates_deja_connues'
  return null
}

function veilleDe (iso) {
  const d = new Date(`${iso}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() - 1)
  return d.toISOString().slice(0, 10)
}
function reculerAns (iso, n) {
  const [a, m, j] = iso.split('-')
  const c = `${Number(a) - n}-${m}-${j}`
  return estJourISO(c) ? c : `${Number(a) - n}-${m}-28`
}
function decalerAns (iso, n) {
  const [a, m, j] = iso.split('-')
  const c = `${Number(a) + n}-${m}-${j}`
  // Le 29 fevrier n'existe pas tous les ans : on recule au 28 plutot que de
  // laisser une date invalide traverser la fenetre.
  return estJourISO(c) ? c : `${Number(a) + n}-${m}-28`
}

module.exports = async (req, res) => {
  // ⚠ AVANT LE PREMIER REFUS, PAS AVANT LA GARDE (dette 90) — constat de la
  // review du 28 octobre 2026, et la spec du lot s'y etait engagee. Cette
  // reponse porte DOUZE MOIS de reglages tarifaires d'un compte en un seul
  // appel depuis que l'ecran lit la fenetre entiere : la laisser partir sur
  // le defaut de Vercel (`public, max-age=0, must-revalidate`) AUTORISE un
  // cache partage a la stocker. Un refus parle du compte appelant, lui aussi.
  res.setHeader('cache-control', 'private, no-store')
  res.setHeader('vary', 'authorization, x-compte')

  const body = req.body || {}
  const brut = (v) => (Array.isArray(v) ? v[0] : v)
  // ⚠ DEUX NOMS POUR LA MEME CHOSE — le defaut qui avait tue le lot 4.3 entier.
  // L'endpoint des exceptions attendait `bien`, l'ecran envoyait `property_id` :
  // chaque saisie repondait « aucun logement designe », AVANT meme la garde, et
  // `npm test` etait vert. On accepte les deux des le premier jour.
  const bienDemande = brut(req.query.bien) || body.bien ||
    brut(req.query.property_id) || body.property_id
  if (!bienDemande) return res.status(400).json({ error: 'bien_requis' })

  const ecriture = req.method !== 'GET'
  const garde = await requirePermission(req, res, {
    domaine: ecriture ? 'reglages' : 'reservations',
    niveau: ecriture ? 'write' : 'read',
    bien: bienDemande,
    bienRequis: true
  })
  if (!garde.ok) return

  // ⚠ LA FICHE COMPLETE, PAS CELLE DE LA GARDE — le defaut du 11 septembre,
  // et je viens de le reproduire ici. `resoudreBien` ne rend que six colonnes :
  // sans relecture, `zone_scolaire` vaut `undefined` et TOUTES les vacances
  // partent en « vacances d'une autre zone », le seul segment dont le KB dit
  // qu'il ne porte aucun signal de prix. Rien ne paraissait casse : la liste
  // affichait bien « Vacances de la Toussaint », puisque le libelle vient du
  // nom de la periode et non de la zone.
  const { data: bien, error: eBien } = await supabase
    .from('properties').select('*').eq('id', garde.bien.id).maybeSingle()
  if (eBien) {
    console.error('[yield-evenements] properties :', eBien.message)
    return res.status(503).json({ error: 'lecture_impossible' })
  }
  if (!bien) return res.status(404).json({ error: 'bien_introuvable' })
  // ⚠ LA COLONNE ABSENTE SE DIT, elle ne se subit pas. `undefined` serait lu
  // comme « aucune zone » et produirait exactement le silence ci-dessus.
  if (!Object.prototype.hasOwnProperty.call(bien, 'zone_scolaire')) {
    console.error('[yield-evenements] colonne zone_scolaire absente')
    return res.status(500).json({ error: 'configuration_incomplete', colonnes: ['zone_scolaire'] })
  }
  const compte = garde.accountUserId

  // ─── GET : lister, et PROPOSER les reconductions ─────────────────────────
  if (req.method === 'GET') {
    const debutBrut = brut(req.query.debut)
    const finBrut = brut(req.query.fin)
    // ⚠ UNE FENETRE FOURNIE DOIT ETRE CORRECTE. Une borne mal formee rendant
    // « aucun evenement » ferait disparaitre les segments de l'hote en silence,
    // et le moteur retomberait sur « hors vacances » sans un mot.
    if ((debutBrut && !estJourISO(debutBrut)) || (finBrut && !estJourISO(finBrut))) {
      return res.status(400).json({ error: 'periode_invalide' })
    }
    if (debutBrut && finBrut && finBrut < debutBrut) {
      return res.status(400).json({ error: 'periode_invalide' })
    }
    try {
      const auj = jourLocal(new Date())
      // ⚠ LA FENETRE PAR DEFAUT EST PROSPECTIVE : les douze prochains mois.
      // Meme cadrage que l'app (spec §7) — « au 20 decembre, l'annee en cours
      // n'interesse plus le pilotage ».
      const f1 = debutBrut || auj
      const f2 = finBrut || decalerAns(auj, 1)
      // ⚠ LE CONTEXTE COUVRE L'HISTORIQUE **ET** LA FENETRE AFFICHEE.
      // Releve en l'executant : bati sur les seuls douze prochains mois, il
      // rendait « hors_fenetre_du_contexte » sur toutes les nuits passees, donc
      // AUCUN positionnement — la colonne « niveau » etait vide partout sans
      // qu'aucune erreur ne sorte. C'est exactement ce que la garde `fenetre`
      // de `segmenterJour` existe pour rendre visible.
      const debutHistorique = reculerAns(auj, ANS_GRILLE)
      const [declares, toutes, vacances, etendue, reglages, lignesPosition] = await Promise.all([
        evenementsDuBien(supabase, bien.id, f1, f2),
        toutesLesOccurrences(supabase, bien.id),
        lireVacances(supabase, debutHistorique, f2),
        etendueSource(supabase),
        reglagesDuBien(supabase, bien.id),
        // ⚠ ISOLEE, COMME LA GRILLE : une panne de lecture des positions ne
        // fait pas tomber le calendrier, les reconductions et le formulaire.
        lignesDuBien(supabase, bien.id).catch(e => {
          console.error('[yield-evenements] positions :', e.message)
          return null
        })
      ])
      const coupees = new Set()
      for (const [cle, r] of reglages) if (r.actif === false) coupees.add(cle)
      // Les evenements et les dates commerciales couvrent eux aussi
      // l'historique : c'est lui qui donne leur positionnement.
      const declaresLarges = await evenementsDuBien(supabase, bien.id, debutHistorique, f2)
      const commerciales = datesCommerciales(debutHistorique, f2, { desactivees: coupees })
      const contexte = R.construireContexte({
        zoneBien: bien.zone_scolaire, vacances,
        evenements: [...declaresLarges, ...commerciales],
        debut: debutHistorique, fin: f2
      })
      // ⚠ LES DATES DESACTIVEES RESTENT MONTREES, mais hors du contexte : elles
      // doivent apparaitre a l'ecran pour etre reactivables. Les retirer de la
      // liste aurait rendu la desactivation irreversible depuis l'interface.
      const toutesCommerciales = datesCommerciales(f1, f2)
      // ⚠ LA GRILLE VIENT DU MEME MODULE QUE LA PAGE DES PRIX. Deux lectures
      // separees auraient fait deux chiffres pour la meme question — et c'est
      // ainsi qu'un ecran finit par contredire l'autre.
      let positions = null
      // ⚠ positions_jour VOYAGE DANS LA MEME REPONSE, et elle etait JETEE.
      // grilleDuBien la calcule dans le meme appel (lib/yield/suggestion.js) ;
      // api/yield-prix.js la sert deja. Sans elle, la pastille ne peut pas dire
      // quels jours se detachent, donc la regle « le mot week-end ne s ecrit que
      // s il est vrai » (spec §0 bis.1) ne serait pas tenable. Zero requete de
      // plus, zero appel de plus.
      let positionsJour = null
      try {
        const g = await grilleDuBien(supabase, bien, compte, {
          contexte, debut: debutHistorique, fin: veilleDe(auj)
        })
        positions = g.grille.positions
        positionsJour = g.grille.positions_jour
      } catch (e) {
        // ⚠ UNE GRILLE ABSENTE N'EMPECHE PAS DE REGLER SES EVENEMENTS. On perd
        // la colonne « niveau calcule », pas l'ecran : `position_non_calculable`
        // le dira, plutot que de rendre 503 sur une lecture annexe.
        console.error('[yield-evenements] grille indisponible :', e.message)
      }
      const liste = calendrier({
        contexte, debut: f1, fin: f2, reglages, positions, positions_jour: positionsJour,
        evenements: [...declaresLarges, ...commerciales]
      })
      // Les dates coupees, ajoutees a part puisqu'elles ne segmentent plus rien.
      // ⚠ UNE SEULE LIGNE PAR DATE COUPEE — releve en review. Une
      // Saint-Valentin desactivee en produisait DEUX (le 14 et le samedi
      // rattache), pointant la meme cle : deux boutons « reactiver » pour un
      // seul geste, dont l'un aurait paru sans effet.
      const dejaVues = new Set()
      for (const c of toutesCommerciales) {
        if (!coupees.has(c.segment) && !coupees.has(c.cle)) continue
        if (!c.principale) continue
        if (dejaVues.has(c.segment)) continue
        dejaVues.add(c.segment)
        if (liste.some(x => x.cle === c.segment && x.debut === c.date_debut)) continue
        liste.push({
          cle: c.segment, segment: c.segment, nom: c.nom, origine: ORIGINES.CALENDRIER,
          debut: c.date_debut, fin: c.date_fin, nuits: 1,
          droits: { supprimable: false, desactivable: true, ajustable: true },
          niveau_calcule: null, crans: null, crans_mesures: null,
          crans_ajustes: null, mediane: null, echantillon: 0,
          reference_empruntee: null, ferie_voisin: null,
          actif: false, cle_reglage: c.segment,
          influence_non_calculable: 'date_desactivee'
        })
      }
      liste.sort((a, b) => a.debut.localeCompare(b.debut))

      // ⚠ LES REGLAGES DE POSITION (lot 2) : les lignes, la nuit que chacune
      // prend dans la fenetre, et celles qui n'en prennent AUCUNE — avec leur
      // motif. Meme resolution que le moteur (`positionsDuContexte`), sur la
      // meme matiere que le calendrier ci-dessus.
      const resolu = lignesPosition && positionsDuContexte({ lignes: lignesPosition, reglages, zoneBien: bien.zone_scolaire,
        vacances, evenements: [...declaresLarges, ...commerciales], debut: f1, fin: f2 })
      const positionsReglees = !lignesPosition ? { indisponible: 'lecture_impossible' } : {
        lignes: lignesPosition.map(l => ({ id: l.id, evenement: l.evenement, zone: l.zone, rang: l.rang ?? null,
          jour: l.jour ?? null, nuit: l.nuit ?? null, niveau: l.niveau ?? null })),
        par_nuit: [...resolu.parNuit].map(([date, r]) => ({ date, niveau: r.niveau, cle: r.cle, zone: r.zone,
          ligne: r.ligne ? r.ligne.id : null, ...(r.hors_zone_affichee ? { hors_zone_affichee: true } : {}) })),
        sans_nuit: resolu.sansNuit.map(x => ({ ligne: x.ligne ? x.ligne.id : null, cle: x.cle,
          occurrence: x.occurrence, motif: x.motif })),
        // ⚠ LA ZONE NE BORNE AUCUN REGLAGE (decision de Thierry du 7 novembre
        // 2026) : un week-end regle au-dela de la zone affichee garde son
        // niveau. L'ecran doit le montrer — un prix regle hors de la vue.
        hors_zone: resolu.horsZone.map(x => ({ ligne: x.ligne ? x.ligne.id : null, cle: x.cle,
          occurrence: x.occurrence, largeur: x.largeur })),
        largeurs: [...reglages.values()]
          .filter(r => r && (r.weekends_avant != null || r.weekends_apres != null))
          .map(r => ({ cle: r.segment, avant: r.weekends_avant ?? null, apres: r.weekends_apres ?? null }))
      }

      // La zone du bien decide du seul segment de vacances qui porte un signal.
      const couvertureZone = (etendue || []).find(e => e.zone === bien.zone_scolaire) || null
      return res.status(200).json({
        bien: bien.id,
        aujourdhui: auj,
        fenetre: { debut: f1, fin: f2 },
        // ⚠ LE CALENDRIER COMPLET, UNE SEULE LISTE, TROIS ORIGINES.
        calendrier: liste,
        // ⚠ L'HORIZON DIT. Au-dela de la couverture du calendrier scolaire, les
        // segments deviennent incertains : l'ecran doit le DIRE plutot que de
        // presenter « hors vacances » comme une mesure.
        source_vacances: {
          nom: 'Ministère de l’Éducation nationale',
          url: 'https://data.education.gouv.fr',
          zone: bien.zone_scolaire || null,
          couverture_fin: couvertureZone ? couvertureZone.date_fin : null,
          couverture_debut: couvertureZone ? couvertureZone.date_debut : null,
          incertain_apres: couvertureZone && couvertureZone.date_fin < f2
            ? couvertureZone.date_fin : null
        },
        dates_commerciales: DATES.map(d => ({
          cle: d.cle, nom: d.nom, quoi: d.quoi,
          weekend_proche: d.weekend_proche,
          actif: !coupees.has(`commercial:${d.cle}`) && !coupees.has(d.cle)
        })),
        niveaux: NIVEAUX_VALIDES,
        // ⚠ L'ECRAN PARLE EN CRANS, comme le moteur. Un seul vocabulaire.
        crans_max: CRANS_MAX,
        positions: positionsReglees,
        // ⚠ L'ECRAN MASQUE, L'ENDPOINT REFUSE. Ce drapeau sert a ne pas
        // montrer un formulaire qui sera refuse — il ne remplace aucune garde.
        droits_ecriture: garde.contexte
          ? peutEcrire(garde.contexte, 'reglages',
            { id: bien.id, ref: bien.provider_property_id })
          : true,
        evenements: declares,
        // ⚠ DES PROPOSITIONS, PAS DES LIGNES. Elles ne sont ecrites que si
        // l'hote confirme : un evenement mal date fausse le segment, ce qui est
        // pire qu'un evenement absent.
        reconductions: reconductionsAProposer(toutes, { aujourdHui: auj }),
        // Ce que l'ecran doit savoir pour construire son formulaire, sans
        // recopier une liste que la base connait deja.
        recurrences: Object.values(RECURRENCES),
        parents: PARENTS_AUTORISES,
        limites: { nom_max: NOM_MAX, duree_max_jours: DUREE_MAX_JOURS }
      })
    } catch (e) {
      console.error('[yield-evenements] GET', e.message)
      return res.status(503).json({ error: 'lecture_impossible' })
    }
  }

  // ─── POST : declarer, ou confirmer une reconduction ──────────────────────
  if (req.method === 'POST') {
    const { nom, debut, fin, recurrence, parent_segment: parent, reconduit_de: source } = body
    // ⚠ LA PERIODE PROBABLE (etape 3, decision 4) : `dates_probables` ne vaut
    // que `true` ; toute autre valeur presente est un appel mal forme, pas un
    // « non » silencieux.
    if (Object.prototype.hasOwnProperty.call(body, 'dates_probables') && typeof body.dates_probables !== 'boolean') {
      return res.status(400).json({ error: 'dates_probables_invalide' })
    }
    const probables = body.dates_probables === true
    try {
      const cree = await creerEvenement(supabase, {
        // ⚠ NI LE BIEN NI LE COMPTE NE VIENNENT DU CORPS DE LA REQUETE.
        // La garde a deja tranche a qui appartient le bien ; les relire dans
        // `body` reviendrait a redonner a l'appelant ce qu'on vient de lui
        // verifier. Le writer revalide par-dessus, en seconde barriere.
        userId: compte,
        propertyId: bien.id,
        nom, debut, fin, recurrence,
        parent_segment: parent,
        reconduitDe: source,
        ...(probables ? { datesProbables: true } : {}),
        ...(Object.prototype.hasOwnProperty.call(body, 'rappel') ? { rappel: body.rappel } : {}),
        aujourdHui: jourLocal(new Date())
      })
      console.log(`[yield-evenements] ${bien.name} : « ${cree.nom} » ${cree.date_debut} -> ${cree.date_fin}`)
      // ⚠ UNE DATE FIXE REVIENT TOUT DE SUITE (decision 7, constat 4 de la
      // review du 7 decembre 2026) : si son edition suivante tombe deja dans
      // les 12 mois, elle est creee maintenant, pas au passage du cron du
      // lendemain. Un echec ici ne defait pas la creation : le cron la rattrape.
      let revenue = null
      // ⚠ ET UNE DATE VARIABLE AUSSI (etape 3) : sa periode probable revient
      // tout de suite si elle tombe dans les 12 mois — jamais depuis une
      // edition encore probable (`prochaineEditionVariable`).
      if (cree.recurrence === RECURRENCES.FIXE || cree.recurrence === RECURRENCES.AJUSTABLE) {
        try {
          const serie = (await toutesLesOccurrences(supabase, bien.id)).filter(e => e.segment === cree.segment)
          const r = await faireRevenirLaSerie(supabase, { userId: compte, propertyId: bien.id, serie, aujourdHui: jourLocal(new Date()) })
          if (r.creee) {
            revenue = { id: r.creee.id, debut: r.creee.date_debut, fin: r.creee.date_fin,
              ...(r.creee.dates_probables === true ? { dates_probables: true, rappel: r.creee.rappel_le } : {}) }
          }
        } catch (e) {
          console.error('[yield-evenements] retour immediat non cree', bien.id, e.message)
        }
      }
      return res.status(201).json({ evenement: cree, ...(revenue ? { revenue } : {}) })
    } catch (e) {
      // ⚠ UNE SAISIE INVALIDE EST UNE ERREUR D'APPELANT (400), PAS UNE PANNE.
      // La liste est ANCREE sur les messages reels du writer : une alternative
      // nue capturerait aussi « supabase requis », un defaut de cablage
      // SERVEUR qui sortirait en 400 sans `console.error`, donc invisible.
      const validation = new RegExp(`nom requis|nom trop long|periode invalide|periode trop longue|recurrence inconnue|parent inconnu|doublon|${RAPPEL_REFUS.source}`)
        .test(e.message)
      if (!validation) console.error('[yield-evenements] POST', e.message)
      if (!validation) return res.status(503).json({ error: 'ecriture_impossible' })
      const code = /doublon/.test(e.message) ? 'evenement_en_double'
        : /periode trop longue/.test(e.message) ? 'periode_trop_longue' : codeRappel(e.message)
      return res.status(400).json({
        error: code || e.message.replace('[yield-events] ', ''),
        ...(code ? { detail: e.message.replace('[yield-events] ', '') } : {})
      })
    }
  }

  // ─── PATCH { id } : modifier UNE OCCURRENCE (sous-lot 4d, etape 2) ───────
  // { id, debut, fin } : ses dates ; { id, recurrence, confirme? } :
  // l'interrupteur « Revient chaque annee ». Spec §19.9.
  // ⚠ DEUX RESSOURCES SOUS LE MEME VERBE, DONC LA CLE DU CORPS LES SEPARE, ET
  // ELLES NE SE MELENT JAMAIS : `id` vise une occurrence, `segment` un contexte
  // (bloc suivant). Les deux ensemble sont refuses, et un seul geste par appel :
  // c'est ce qui garde vraie la raison pour laquelle POST et PATCH etaient
  // separes. Pas un fichier de plus : le projet compte ses fonctions Vercel.
  if (req.method === 'PATCH' && Object.prototype.hasOwnProperty.call(body, 'id')) {
    const a = (k) => Object.prototype.hasOwnProperty.call(body, k)
    if (a('segment')) return res.status(400).json({ error: 'id_ou_segment' })
    const id = body.id
    if (!UUID_RE.test(String(id || ''))) return res.status(400).json({ error: 'id_invalide' })
    const surLesDates = a('debut') || a('fin')
    // ⚠ QUATRE GESTES DEPUIS L'ETAPE 3, UN SEUL PAR APPEL : les dates,
    // l'interrupteur, « les dates sont les bonnes », la date de rappel.
    const gestes = [surLesDates, a('recurrence'), a('dates_confirmees'), a('rappel')].filter(Boolean).length
    if (gestes > 1) return res.status(400).json({ error: 'un_geste_a_la_fois' })
    if (!gestes) return res.status(400).json({ error: 'geste_requis' })
    if (a('dates_confirmees') && body.dates_confirmees !== true) {
      return res.status(400).json({ error: 'dates_confirmees_invalide' })
    }
    try {
      if (a('dates_confirmees')) {
        const r = await confirmerDates(supabase, { propertyId: bien.id, id })
        console.log(`[yield-evenements] ${bien.name} : « ${r.evenement.nom} » dates confirmees ${r.evenement.date_debut}..${r.evenement.date_fin}`)
        return res.status(200).json({ evenement: { id: r.evenement.id, nom: r.evenement.nom, debut: r.evenement.date_debut, fin: r.evenement.date_fin } })
      }
      if (a('rappel')) {
        const r = await changerRappel(supabase, { propertyId: bien.id, id, rappel: body.rappel, aujourdHui: jourLocal(new Date()) })
        console.log(`[yield-evenements] ${bien.name} : « ${r.evenement.nom} » rappel le ${r.evenement.rappel_le}`)
        return res.status(200).json({ evenement: { id: r.evenement.id, nom: r.evenement.nom, rappel: r.evenement.rappel_le } })
      }
      if (surLesDates) {
        // ⚠ NI LE BIEN NI LE COMPTE NE VIENNENT DU CORPS. La garde a tranche,
        // et le writer filtre chaque ecriture sur ce bien.
        const r = await modifierDates(supabase, { userId: compte, propertyId: bien.id, id, debut: body.debut, fin: body.fin,
          aujourdHui: jourLocal(new Date()) })
        console.log(`[yield-evenements] ${bien.name} : « ${r.evenement.nom} » -> ${r.evenement.date_debut}..${r.evenement.date_fin}` +
          `, ${r.suivies.length} edition(s) suivent, ${r.non_suivies.length} non`)
        return res.status(200).json(r)
      }
      const r = await changerRecurrence(supabase, {
        userId: compte, propertyId: bien.id, id, recurrence: body.recurrence,
        aujourdHui: jourLocal(new Date()), confirme: body.confirme
      })
      // ⚠ UN RETRAIT SE CONFIRME (decision 8) : la liste revient, rien n'est ecrit.
      if (r.a_confirmer) return res.status(409).json({ error: 'a_confirmer', retirees: r.retirees })
      console.log(`[yield-evenements] ${bien.name} : recurrence ${r.recurrence} sur ${r.editions} edition(s),` +
        ` ${r.retirees.length} retiree(s)${r.creee ? `, ${r.creee.date_debut} creee` : ''}`)
      return res.status(200).json({
        recurrence: r.recurrence,
        editions: r.editions,
        retirees: r.retirees,
        // L'edition creee, sans ce que la ligne porte du compte.
        creee: r.creee ? { id: r.creee.id, nom: r.creee.nom, debut: r.creee.date_debut, fin: r.creee.date_fin,
          ...(r.creee.dates_probables === true ? { dates_probables: true, rappel: r.creee.rappel_le } : {}) } : null,
        ...(r.retour_differe ? { retour_differe: true } : {})
      })
    } catch (e) {
      if (/evenement introuvable/.test(e.message)) return res.status(404).json({ error: 'evenement_introuvable' })
      const validation = new RegExp(`periode invalide|periode trop longue|recurrence inconnue|doublon|chevauche une autre edition|${RAPPEL_REFUS.source}`)
        .test(e.message)
      if (!validation) console.error('[yield-evenements] PATCH id', e.message)
      if (!validation) return res.status(503).json({ error: 'ecriture_impossible' })
      const code = /doublon/.test(e.message) ? 'evenement_en_double'
        : /periode trop longue/.test(e.message) ? 'periode_trop_longue'
          : /chevauche une autre edition/.test(e.message) ? 'chevauche_une_autre_edition'
            : /recurrence inconnue/.test(e.message) ? 'recurrence_inconnue' : codeRappel(e.message)
      return res.status(400).json({
        error: code || e.message.replace('[yield-events] ', ''),
        ...(code ? { detail: e.message.replace('[yield-events] ', '') } : {})
      })
    }
  }

  // ─── PATCH : ajuster un positionnement, ou (des)activer un contexte ──────
  // ⚠ UN VERBE A PART, ET CE N'EST PAS DU STYLE. POST cree une occurrence ;
  // PATCH regle un SEGMENT — deux ressources differentes. Les fondre aurait
  // fait un endpoint dont le corps decide de la nature de l'ecriture, donc un
  // endroit de plus ou se tromper. (Le bloc ci-dessus, `id`, est l'exception
  // assumee de l'etape 2 du sous-lot 4d — voir son commentaire.)
  if (req.method === 'PATCH') {
    const { segment, crans, actif, weekends_avant: wAvant, weekends_apres: wApres } = body
    // ⚠ SEULE UNE DATE COMMERCIALE SE COUPE (`DROITS`, lib/yield/calendrier-pilotage.js :
    // l'origine « calendrier » est la seule `desactivable`). Les ecrans ne
    // proposent le geste que la ; le serveur le refuse ailleurs, pour que la
    // regle tienne aussi devant une requete faite a la main (review du sous-lot
    // 4d, 2 decembre 2026 : `{ segment: 'ferie:noel', actif: false }` passait).
    if (Object.prototype.hasOwnProperty.call(body, 'actif') &&
        !String(segment || '').startsWith(`${PREFIXE_COMMERCIAL}:`)) {
      return res.status(400).json({ error: 'actif_reserve_aux_dates_commerciales' })
    }
    try {
      const r = await poserReglage(supabase, {
        // ⚠ NI LE BIEN NI LE COMPTE NE VIENNENT DU CORPS. La garde a tranche.
        userId: compte,
        propertyId: bien.id,
        segment,
        // On ne transmet QUE les champs presents : `crans: null` veut dire
        // « retire mon ajustement », l'absence veut dire « n'y touche pas ».
        ...(Object.prototype.hasOwnProperty.call(body, 'crans') ? { crans } : {}),
        ...(Object.prototype.hasOwnProperty.call(body, 'actif') ? { actif } : {}),
        // La largeur de la zone d'influence (lot 2), meme convention.
        ...(Object.prototype.hasOwnProperty.call(body, 'weekends_avant') ? { weekends_avant: wAvant } : {}),
        ...(Object.prototype.hasOwnProperty.call(body, 'weekends_apres') ? { weekends_apres: wApres } : {})
      })
      console.log(`[yield-evenements] ${bien.name} : reglage « ${segment} » ->` +
        ` ${r.crans == null ? 'cran mesure' : (r.crans > 0 ? '+' : '') + r.crans + ' cran(s)'},` +
        ` actif ${r.actif !== false}`)
      return res.status(200).json({ reglage: r })
    } catch (e) {
      const validation = /segment requis|segment trop long|crans doit etre|crans hors bornes|actif doit etre|weekends_(avant|apres) hors bornes/
        .test(e.message)
      if (!validation) console.error('[yield-evenements] PATCH', e.message)
      if (!validation) return res.status(503).json({ error: 'ecriture_impossible' })
      return res.status(400).json({ error: e.message.replace('[yield-reglages] ', '') })
    }
  }

  // ─── PUT : regler une selection de nuits, par POSITION (lot 2) ───────────
  // { bien, positions: [{ evenement, zone, rang, jour, nuit, niveau }],
  //   simuler: true | confirme: { nuits } }
  // `niveau` : un des cinq, 'calcul' (rendue au calcul), ou null (retirer).
  // ⚠ UN VERBE A PART, comme PATCH : on regle des NUITS par leur position,
  // pas un segment, ni une occurrence.
  // ⚠ LA CONFIRMATION, COMME LA GRILLE (decision 4 de Thierry) : `simuler`
  // rend « N nuits vont changer de prix », compte par la regle du moteur ;
  // l'ecriture exige ce nombre, recalcule au moment du clic — s'il a change,
  // 409 et on redemande.
  // ⚠ CET ENDPOINT N'ECRIT AUCUN PRIX AU CALENDRIER : sur un bien pilote, le
  // repere du jour est efface, et le moteur pose les prix au prochain passage.
  if (req.method === 'PUT') {
    const demandees = Array.isArray(body.positions) ? body.positions : null
    if (!demandees || !demandees.length) return res.status(400).json({ error: 'positions_requises' })
    if (demandees.length > POSITIONS_PAR_GESTE) {
      return res.status(400).json({ error: 'trop_de_positions', max: POSITIONS_PAR_GESTE })
    }
    const operations = []
    for (const o of demandees) {
      // Un retrait (`niveau: null`) passe la regle du rang : une ligne sans
      // rang, venue de la base, doit pouvoir s'effacer.
      const v = validerPosition(o || {}, { retrait: !!o && o.niveau === null })
      if (!v.ok) return res.status(400).json({ error: v.raison, message: v.message })
      const niveau = o.niveau === null ? null : o.niveau
      if (niveau !== null && niveau !== CALCUL && !NIVEAUX_POSES.includes(niveau)) {
        return res.status(400).json({ error: 'niveau_inconnu', message: 'Niveau inconnu : Base, Moyen, Haut, Très haut ou Exceptionnel.' })
      }
      operations.push({ ...v.position, niveau })
    }
    // ⚠ DEUX FOIS LA MEME POSITION DANS UN GESTE : lequel gagnerait ? On refuse.
    if (new Set(operations.map(cleDePosition)).size !== operations.length) {
      return res.status(400).json({ error: 'positions_en_double' })
    }
    const auj = jourLocal(new Date())
    let sim
    try { sim = await simulerPositions(supabase, bien, operations, auj) } catch (e) {
      console.error('[yield-evenements] PUT simulation', bien.id, e.message)
      return res.status(503).json({ error: 'simulation_impossible', message: 'Le calcul a échoué : rien n’a changé. Réessayez.' })
    }
    const confirmation = { pilote: sim.pilote, nuits: sim.nuits, du: sim.du, au: sim.au, min: sim.min, max: sim.max,
      ...(sim.ouverture_inconnue ? { ouverture_inconnue: true } : {}) }
    const apercu = { confirmation, visees: Object.fromEntries(sim.visees), sans_nuit: sim.sans_nuit, hors_zone: sim.hors_zone || [] }
    if (body.simuler === true) return res.status(200).json({ simulation: true, ...apercu })
    const c = body.confirme && typeof body.confirme === 'object' ? body.confirme : {}
    if (Number(c.nuits) !== sim.nuits) {
      return res.status(409).json({ error: 'a_confirmer', message: 'Le nombre de nuits concernées a changé : confirmez à nouveau.', ...apercu })
    }
    // ⚠ EN PARALLELE, PAR PAQUETS : 120 positions a environ quatre requetes
    // chacune, en sequence, frolaient la duree d'une fonction (constat de
    // review du 2c). Deux positions du geste sont toujours deux lignes
    // distinctes (doublons refuses plus haut), donc aucune ne marche sur
    // l'autre. Au premier refus, on ne lance plus rien, et on attend celles
    // deja parties : ce qui est ecrit se dit.
    const ecrites = []
    let refus = null
    for (let i = 0; i < operations.length && !refus; i += ECRITURES_EN_PARALLELE) {
      const paquet = operations.slice(i, i + ECRITURES_EN_PARALLELE)
      const resultats = await Promise.all(paquet.map(async o => {
        const k = cleDePosition(o)
        // ⚠ NI LE BIEN NI LE COMPTE NE VIENNENT DU CORPS, et ils passent APRES
        // la position : rien de ce que le corps porte ne peut les recouvrir.
        const args = { ...o, userId: compte, propertyId: bien.id, recommandes: sim.recommandes.get(k) || null }
        try {
          return { k, r: o.niveau === null ? await retirerPosition(supabase, args) : await poserPosition(supabase, args) }
        } catch (e) {
          return { k, r: { ok: false, raison: 'ecriture_impossible', message: e.message } }
        }
      }))
      for (const { k, r } of resultats) {
        if (r.ok) ecrites.push({ position: k, geste: r.geste, avant: r.avant })
        else if (!refus) refus = r
      }
    }

    // ⚠ LE REPERE DU MOTEUR S'EFFACE DES QU'UNE LIGNE EST ECRITE, meme si le
    // geste s'est arrete au milieu : sinon une position deja en base ne part
    // chez le canal que le lendemain, alors que l'ecran la montre deja.
    let envoi = 'immediat'
    if (ecrites.length && pilotParYield(bien) && sim.nuits > 0) {
      const { error: eM } = await effacerMarqueur(supabase, bien.id)
      if (eM) { console.error('[yield-evenements] marqueur non efface', bien.id, eM.message); envoi = 'passage_quotidien' }
    }
    if (refus) {
      // ⚠ TOUTE POSITION A ETE VALIDEE PLUS HAUT, avec les regles du writer :
      // un refus ici n'est pas une erreur de l'appelant, sauf un geste
      // concurrent. Le reste est un defaut de cablage — 503, et il se journalise.
      const concurrent = ['geste_concurrent', 'conflit_compte'].includes(refus.raison)
      if (!concurrent) console.error('[yield-evenements] PUT ecriture', bien.id, refus.raison, refus.message)
      return res.status(concurrent ? 409 : 503).json({ error: concurrent ? refus.raison : 'ecriture_impossible',
        message: concurrent ? refus.message : 'L’enregistrement a échoué en cours de route : voyez ce qui est déjà écrit.',
        ecrites, envoi, ...apercu })
    }
    console.log(`[yield-evenements] ${bien.name} : ${ecrites.length} position(s) reglee(s), ${sim.nuits} nuit(s)`)
    return res.status(200).json({ ok: true, ecrites, envoi, ...apercu })
  }

  // ─── DELETE : corriger une saisie ────────────────────────────────────────
  if (req.method === 'DELETE') {
    const id = brut(req.query.id) || body.id
    if (!id) return res.status(400).json({ error: 'id_requis' })
    // ⚠ UN ID MAL FORME EST UNE ERREUR D'APPELANT, PAS UNE PANNE. `.eq('id',
    // 'abc')` sur une colonne `uuid` fait echouer la requete : sans ce test,
    // l'appelant recevait 503 et l'incident partait en panne d'infra.
    if (!UUID_RE.test(String(id))) return res.status(400).json({ error: 'id_invalide' })
    try {
      // Le jour a Paris : supprimer une edition a venir d'une date fixe arrete
      // son retour (decision 10, spec §19.9).
      const r = await supprimerEvenement(supabase, { propertyId: bien.id, id, aujourdHui: jourLocal(new Date()) })
      if (!r.supprimees) return res.status(404).json({ error: 'evenement_introuvable' })
      return res.status(200).json({ supprimees: r.supprimees, ...(r.retour_arrete ? { retour_arrete: true } : {}) })
    } catch (e) {
      console.error('[yield-evenements] DELETE', e.message)
      return res.status(503).json({ error: 'suppression_impossible' })
    }
  }

  return res.status(405).json({ error: 'methode_non_supportee' })
}
