// ⚠️ DOC : comportement documenté dans docs/kb/menage.md — si tu modifies/ajoutes/supprimes une fonctionnalité ici, mets à jour ce kb (MÊME COMMIT).
// api/menages.js
// Planning ménage de l'HÔTE (apps/menages/index.html).
//
// GET ?from=YYYY-MM-DD&to=YYYY-MM-DD  (bornes optionnelles, sur la date de départ)
//   -> { properties: [{ id, name, provider }],
//        bookings:   [{ id, propId, propName, arrival, departure, firstName,
//                       lastName, numAdult, numChild }] }
//
// Provider-agnostique (ecart E1 de l'audit d'unification) : lit UNIQUEMENT des
// tables HoteSmart. La page appelait auparavant /api/beds24 en direct, donc un
// hote Channex voyait un planning VIDE.
//
// Cle universelle = properties.provider_property_id (TEXT), deja utilisee par
// menage_comments, menage_done, public_tokens et bookings_snapshot. Le front
// s'en sert tel quel pour ses filtres et ses ecritures.
//
// Securite : le token de session est verifie serveur (auth.getUser), puis chaque
// requete est filtree sur user_id. Le client service-key contourne la RLS, ce
// filtre est donc la seule defense.

const { createClient } = require('@supabase/supabase-js')
const { isActiveStatus } = require('../lib/bookings-snapshot')
const { archivesEpuisees } = require('../lib/biens-vivants')
const { requirePermission, verifierSession, posterEnTetesPrives, UUID_RE } = require('../lib/require-permission')
const { refsDuPerimetre, filtrePerimetreSql, peutLire, peutEcrire } = require('../lib/permissions')
const { marquerFait, defaireFait } = require('../lib/cleaning/menage-fait')
const { echeanceOffre, chargerLiaisons, chargerDisponibilites,
        deciderParGarde, lireTout } = require('../lib/cleaning/assign')
const { notifierAssignation, notifierProposition, notifierRetrait } = require('../lib/cleaning/notifier-prestataire')
const { aEtePrevenue } = require('../lib/cleaning/bilan-notification')
const { cachesEnBase, annoncerALaPorteuse } = require('../lib/cleaning/cache-a-la-porteuse')
const { perdants, aVenir } = require('../lib/cleaning/menage-perdants')
const menageHote = require('../lib/cleaning/menage-hote')
const { colonneAbsente } = require('../lib/colonne-absente')
const { ratioProprete } = require('../lib/stats-avis')
const abonnementsPrestataires = require('../lib/push/abonnements-prestataires')
const { adressePublique } = require('../lib/adresse-publique')
const fiche = require('../lib/cleaning/fiche')
const controle = require('../lib/cleaning/controle')
const periodiques = require('../lib/cleaning/periodiques')
const { prestataireDuBien: prestataireDuBienLib } = require('../lib/cleaning/prestataire-du-bien')

const supabase = createClient(
  process.env.SUPABASE_URL,
  process.env.SUPABASE_SERVICE_KEY
)

// Garde-fou explicite : au-dela, c'est que l'appelant n'a pas borne sa fenetre.
// Le planning en renvoie l'alerte plutot que de tronquer en silence.
const MAX_LIGNES = 5000

// Chrono par etape : loge une seule ligne en fin de requete. Permet d'identifier
// l'etape lente sans instrumenter a l'aveugle (une page a deja mis 41 s sans
// qu'aucune requete mesuree cote serveur ne depasse 300 ms).
function chrono() {
  const t0 = Date.now()
  let dernier = t0
  const etapes = []
  return {
    top(nom) { const n = Date.now(); etapes.push(`${nom}=${n - dernier}ms`); dernier = n },
    ligne(suffixe) { return `[menages] ${etapes.join(' ')} total=${Date.now() - t0}ms${suffixe || ''}` }
  }
}

module.exports = async function handler(req, res) {
  // ⚠ La REASSIGNATION est un POST, garde par `prestataires: write` et non par
  // `menages`. Consulter le planning et decider QUI le fait ne sont pas le meme
  // droit : un membre `menages: read` voit les menages sans pouvoir toucher aux
  // affectations. Meme separation que celle deja posee sur `public_tokens`.
  // ⚠ DONNEE DE COMPTE : `private, no-store`, pose AVANT le premier refus — le
  // 405 de methode compris (regle 4 du chargement rapide, dette 90). La MEME
  // fabrique que `verifierSession`, qui le pose deja pour tout ce qui passe
  // par elle : ici, c'est le 405 qu'elle ne voit pas.
  posterEnTetesPrives(res)
  if (req.method === 'POST') {
    const action = req.body && req.body.action
    if (action === 'creer_hote') return await creerMenageHote(req, res)
    if (action === 'modifier_hote') return await modifierMenageHote(req, res)
    if (action === 'supprimer_hote') return await supprimerMenageHote(req, res)
    if (action === 'liaisons') return await ecrireLiaisons(req, res)
    if (action === 'fait' || action === 'defaire') return await marquerDepuisLHote(req, res, action === 'fait')
    if (action === 'note') return await ecrireNote(req, res)
    if (action === 'reglages_lien') return await ecrireReglagesLien(req, res)
    if (ACTIONS_FICHE.includes(action)) return await ecrireFiche(req, res, action)
    if (ACTIONS_CONTROLE.includes(action)) return await ecrireControle(req, res, action)
    if (action === 'fiche_periodique') return await ecrirePeriodique(req, res)
    return await reassigner(req, res)
  }
  if (req.method !== 'GET') return res.status(405).json({ error: 'Méthode non autorisée' })
  // La fiche ménage d'UN logement (spec fiches ménage §3) : lue à l'ouverture
  // du volet « Fiches », jamais au chargement du planning.
  if (req.query && req.query.action === 'fiche') return await lireFicheHote(req, res)
  // Le contrôle RENDU d'un ménage (spec fiches ménage §4.4) : lu à l'ouverture
  // de sa fiche, jamais au chargement du planning (qui ne porte que la marque).
  if (req.query && req.query.action === 'controle_menage') return await lireControleMenage(req, res)
  const t = chrono()

  // ===== DROITS =====
  // Collection : aucun identifiant client ne designe le compte, c'est donc
  // l'en-tete X-Compte qui le fait — revalide par la garde. Le perimetre, qui ne
  // peut pas s'evaluer bien par bien sur une collection, se traduit en FILTRE.
  //
  // ⚠ ENDPOINT DELEGABLE (etape 5, lot 3). Ce qu'il expose est sensible : le
  // planning de menage porte les dates de sejour, les noms des voyageurs et le
  // nombre d'occupants. Deux barrieres, et les deux comptent :
  //   1. le filtre de perimetre ci-dessous, sur les BIENS ;
  //   2. les reservations bornees a ces biens (`.in(property_id, …)` plus bas).
  // La seconde n'est pas redondante : sans elle, une lecture directe de
  // bookings_snapshot renverrait tout le compte.
  //
  // Session d'abord — elle seule repond 401 — puis les droits. Deux etapes pour
  // que la trace chrono distingue la session invalide du refus de droits.
  const appelant = await verifierSession(req, res)
  t.top('auth')
  if (!appelant) { console.log(t.ligne(' -> 401')); return }

  const garde = await requirePermission(req, res, {
    domaine: 'menages', niveau: 'read', userId: appelant, compteDelegue: true })
  if (!garde.ok) { console.log(t.ligne(' -> 403')); return }
  const userId = garde.accountUserId
  const filtreRef = filtrePerimetreSql(refsDuPerimetre(garde.contexte), 'provider_property_id')

  // ⚠ L'EQUIPE SE LIT SEULE, AVANT LES LECTURES LOURDES. Le volet « Equipe
  // menage » n'a besoin ni des reservations, ni des menages, ni du planning :
  // les charger pour lui ferait payer un ecran qui ne les montre pas. Branche
  // posee ICI, apres les droits et avant la premiere requete de donnees.
  if (String(req.query.equipe || '') === '1') return await equipeMenage(req, res, garde, userId)

  // ⚠ LA FICHE D'UNE PERSONNE, EN UN APPEL, et pour la meme raison. La fenetre
  // de configuration a besoin de son identite, de ses liaisons, des biens et
  // des reglages de son lien — d'aucune reservation.
  if (req.query.presta) return await fichePrestataire(req, res, garde, userId, String(req.query.presta))

  if (filtreRef === '') return res.status(200).json({ properties: [], bookings: [] })

  try {
    // ===== BIENS (tous providers) =====
    // ⚠ UN BIEN ARCHIVE EST LU, ET SON SORT SE DECIDE EN AVAL. Point 4 du
    // constat de Thierry du 3 novembre 2026, AFFINE par sa decision du meme
    // jour : les menages des sejours DEJA VENDUS d'un bien archive restent
    // visibles jusqu'au dernier depart.
    //
    // ⚠ UN `sansArchives` ICI SERAIT FAUX, et c'etait ma premiere version : il
    // retirait du planning un menage prevu demain sur un sejour deja vendu. Or
    // l'archivage est autorise avec des sejours a venir — leurs codes d'acces
    // continuent de fonctionner, donc le voyageur arrive, donc il faut nettoyer
    // apres lui. La regle est dans `archivesEpuisees`, en un seul exemplaire.
    let qProps = (supabase
      .from('properties')
      // `id` (UUID) est indispensable a l'ecran Prestataires : `/api/membres`
      // attend `permissions.property_ids` en UUID, alors que tout le domaine
      // menage raisonne en `provider_property_id`. Les deux sont donc exposes,
      // sous deux noms distincts — les confondre est le piege n°1 du depot.
      .select('id, provider_property_id, name, provider, archive_le')
      .eq('user_id', userId)
      .not('provider_property_id', 'is', null))
    if (filtreRef) qProps = qProps.or(filtreRef)
    const { data: propRows, error: propErr } = await qProps
      .order('name', { ascending: true })
    t.top('properties')
    if (propErr) {
      console.error('[menages] lecture properties echec', propErr.message)
      console.log(t.ligne(' -> 500 properties'))
      return res.status(500).json({ error: 'Erreur lecture biens' })
    }

    const properties = (propRows || []).map(p => ({
      id:       String(p.provider_property_id),
      uuid:     p.id,
      name:     p.name || `Bien ${p.provider_property_id}`,
      provider: p.provider || null,
      // ⚠ PORTEE JUSQU'A L'ECRAN : c'est elle qui permet de marquer la ligne
      // « archive » pendant la periode ou le bien reste visible. Sans elle,
      // l'hote verrait un bien range sans savoir qu'il l'est.
      archive_le: p.archive_le || null
    }))
    if (!properties.length) {
      console.log(t.ligne(' -> aucun bien'))
      return res.status(200).json({ properties: [], bookings: [] })
    }

    const nomParId = {}
    const providerParId = {}
    properties.forEach(p => { nomParId[p.id] = p.name; providerParId[p.id] = p.provider })

    // ===== RESERVATIONS (bookings_snapshot, alimente par la couche sync) =====
    // Bornes optionnelles sur la date de depart (= date du menage).
    const from = typeof req.query.from === 'string' ? req.query.from : null
    const to   = typeof req.query.to   === 'string' ? req.query.to   : null
    // Les coordonnees des prestataires : sur demande, et sous le droit
    // `prestataires` comme le reste de l'annuaire (voir plus bas).
    const avecContacts = String(req.query.contacts || '') === '1'

    // ⚠ Filtre et tri portes cote SQL. Sans eux, PostgREST tronque a 1000 lignes
    // par defaut, dans un ordre non deterministe : des menages de la semaine en
    // cours pouvaient disparaitre du planning sans la moindre erreur. La date de
    // depart vit dans le jsonb -> operateur `snapshot->>departure`.
    let requete = supabase
      .from('bookings_snapshot')
      .select('booking_id, property_id, snapshot')
      .eq('user_id', userId)
      .in('property_id', properties.map(p => p.id))
    if (from) requete = requete.gte('snapshot->>departure', from)
    if (to)   requete = requete.lte('snapshot->>departure', to)

    const { data: snaps, error: snapErr } = await requete
      .order('snapshot->>departure', { ascending: true })
      .limit(MAX_LIGNES)
    t.top('snapshots')
    if (snapErr) {
      console.error('[menages] lecture bookings_snapshot echec', snapErr.message)
      console.log(t.ligne(' -> 500 snapshots'))
      return res.status(500).json({ error: 'Erreur lecture réservations' })
    }

    const bookings = (snaps || [])
      .map(r => {
        const s = r.snapshot || {}
        const propId = String(r.property_id)
        return {
          id:        String(r.booking_id),
          propId,
          propName:  nomParId[propId] || '',
          arrival:   s.arrival || null,
          departure: s.departure || null,
          firstName: s.firstName || '',
          lastName:  s.lastName || '',
          numAdult:  s.numAdult ?? null,
          numChild:  s.numChild ?? null,
          _snapshot: s
        }
      })
      // Seul un statut canonique 'confirmed' donne lieu a un menage : une
      // annulation, un blocage proprietaire Beds24 ('black') ou une demande non
      // confirmee ('request') ne doivent pas apparaitre au planning (audit E5).
      //
      // ⚠ Le provider du bien est OBLIGATOIRE en 2e argument : une ligne ecrite
      // AVANT l'unification porte le statut BRUT du provider et aucun champ
      // `provider`. Sans ce defaut, canonicalStatus('black', undefined) ne trouve
      // aucune table de correspondance et retombe sur 'confirmed' — le blocage
      // proprietaire redeviendrait un menage fantome.
      .filter(b => isActiveStatus(b._snapshot, providerParId[b.propId]))
      .filter(b => b.departure)
      // Filet : les bornes sont deja appliquees en SQL, on rejoue la comparaison
      // pour ne rien laisser passer si la colonne jsonb etait absente.
      .filter(b => (!from || b.departure >= from) && (!to || b.departure <= to))
      .map(({ _snapshot, ...b }) => b)

    const tronque = (snaps || []).length >= MAX_LIGNES
    if (tronque) console.warn(`[menages] lecture tronquee a ${MAX_LIGNES} lignes (user ${userId}) — fenetre trop large`)

    // ===== QUI FAIT QUOI (spec §11.6) =====
    // Les menages assignes de la fenetre, et les prestataires du compte pour
    // alimenter le selecteur de reassignation.
    //
    // ⚠ Une panne ici ne coupe PAS le planning : sans assignation, l'ecran
    // affiche les menages sans pastille — degrade, mais utilisable. C'est
    // l'inverse du choix fait cote PWA, ou une liste vide se lirait comme
    // « rien a faire » ; ici l'hote voit ses reservations, qui ne mentent pas.
    let menages = []
    let prestataires = []
    let liaisons = []
    let rapprochement = 'ok'
    const { data: mn, error: errMn } = await supabase.from('menages')
      // `assignment_reason` porte « Refuse par X. » : sans elle, un refus est
      // indiscernable d'un menage jamais assigne, et l'hote ne sait pas qu'il
      // doit agir.
      .select('booking_id, property_id, departure_date, provider_id, status, assigned_by, assignment_reason, offered_to, proposee_a, offer_expires_at')
      .eq('user_id', userId)
      .in('property_id', properties.map(p => p.id))
      .neq('status', 'cancelled')
      .gte('departure_date', from || '1900-01-01')
      .lte('departure_date', to || '2999-12-31')
      .limit(MAX_LIGNES)
    if (errMn) console.error('[menages] lecture assignations echec', errMn.message)
    else menages = mn || []

    // ⚠ LA LISTE DES PERSONNES RELEVE DU DOMAINE `prestataires`, PAS DE `menages`.
    // Ce commit pose lui-meme cette separation pour l'ecriture ; la lecture doit
    // la respecter, sinon un membre `menages: read` / `prestataires: none`
    // obtient l'annuaire des femmes de menage du compte — les identifiants avec.
    // Sans ce droit, l'ecran affiche les pastilles (les prenoms viennent de la
    // meme liste, donc rien ne s'affiche) mais pas le selecteur : c'est
    // exactement ce qu'on veut, il ne pourrait de toute facon pas reassigner.
    if (peutLire(garde.contexte, 'prestataires', null)) {
      const { data: pr, error: errPr } = await supabase.from('profiles')
        // ⚠ LES CANAUX VOYAGENT AVEC LES COORDONNEES, pas sans elles. « Prevenir
        // par SMS : oui » ne veut rien dire sans le numero a cote — l'ecran ne
        // saurait pas signaler le canal coche SANS coordonnee, qui est
        // justement ce qu'il doit montrer.
        // ⚠ `last_name` SORT AVEC LES COORDONNEES, pas avec le prenom.
        // La fiche en a besoin pour deux choses : pre-remplir le champ, et
        // signaler « nom manquant ». Le planning, lui, n'affiche qu'un prenom
        // et n'a pas a recevoir le nom de famille du personnel — meme regle
        // que le numero a cote.
        .select('id, first_name, active, pwa_token' +
                (avecContacts ? ', last_name, phone, email, notify_sms, notify_email' : ''))
        .eq('account_user_id', userId).eq('access_mode', 'lien')
        .order('first_name', { ascending: true })
      if (errPr) console.error('[menages] lecture prestataires echec', errPr.message)
      else {
        // ⚠ LE RAPPROCHEMENT LIEN <-> PROFIL SE FAIT ICI, PAR LE JETON.
        // L'ecran le faisait en comparant des PRENOMS : or `public_tokens.label`
        // vaut « Prenom Nom » quand un nom de famille existe, alors que cette
        // reponse n'expose que le prenom. Un accent, une casse, un renommage ou
        // un homonyme suffisaient a rompre le rapprochement — et l'ecran
        // affichait alors « lien seul, aucun menage assignable » sur une
        // prestataire parfaitement fonctionnelle, dont les rangs devenaient
        // definitivement non modifiables.
        // Le jeton lui-meme ne sort JAMAIS : on rend l'ID de sa ligne
        // `public_tokens`, que cet ecran connait deja.
        // Le droit « elle gère ses absences » (lot 3.5). ⚠ C'est un REGLAGE, pas
        // une coordonnee : il sort sous le meme droit `prestataires` que le reste
        // de l'annuaire, sans opt-in. Sans lui, la case de la fiche partirait
        // toujours cochee et retablirait au premier enregistrement un droit que
        // l'hote avait coupe.
        let dispoParProfil = new Map()
        let droitsLisibles = true
        if ((pr || []).length) {
          const { data: dr, error: errDr } = await supabase.from('profile_permissions')
            .select('profile_id, self_availability')
            .in('profile_id', (pr || []).map(x => x.id))
          // ⚠ UNE PANNE SE DIT, ELLE NE SE DEGUISE PAS EN 'none'. Ignoree, elle
          // rendait un droit indistinguable d'un droit coupe : l'ecran decochait
          // la case, et le premier enregistrement de la fiche REECRIVAIT
          // `self_availability: 'none'` — un timeout PostgREST revoquait
          // definitivement un droit que personne n'avait touche. Le drapeau
          // permet a l'ecran de griser la case au lieu de la mentir, exactement
          // comme `rapprochement` le fait pour les jetons.
          if (errDr) {
            console.error('[menages] lecture des droits prestataires echec', errDr.message)
            droitsLisibles = false
          } else {
            dispoParProfil = new Map((dr || []).map(d => [d.profile_id, d.self_availability]))
          }
        }

        const jetons = (pr || []).map(x => x.pwa_token).filter(Boolean)
        let parJeton = new Map()
        let rapprochementSur = true
        if (jetons.length) {
          const { data: pt, error: errPt } = await supabase.from('public_tokens')
            .select('id, token').eq('user_id', userId).in('token', jetons)
          // ⚠ L'ERREUR EST LUE. Ignoree, `parJeton` restait vide et TOUS les
          // `public_token_id` valaient null : l'ecran affichait « lien seul,
          // aucun menage assignable » sur chaque prestataire, leurs rangs
          // devenaient non modifiables, et surtout « retirer » retombait sur la
          // branche « supprimer le lien seul » — profil et liaisons laisses
          // actifs, donc des menages attribues d'office a quelqu'un qui ne les
          // verra jamais. Une panne de lecture ne doit pas degrader vers le
          // comportement dangereux en silence.
          if (errPt) {
            console.error('[menages] rapprochement des jetons echec', errPt.message)
            rapprochementSur = false
          }
          parJeton = new Map((pt || []).map(t => [t.token, t.id]))
        }
        prestataires = (pr || []).map(x => ({
          id: x.id, prenom: x.first_name, actif: x.active !== false,
          a_lien: !!x.pwa_token,
          // Les coordonnees ne sortent que si l'appelant les demande.
          // ⚠ CE N'EST PAS UNE GARDE DE DROIT — la garde, c'est
          // `peutLire(..., 'prestataires')` ci-dessus, et elle est inchangee :
          // qui l'a franchie obtient les coordonnees en ajoutant `contacts=1`.
          // C'est un opt-in qui evite une exposition INCIDENTE : le planning
          // (`apps/menages/index.html`) appelle le meme endpoint et ne lit que
          // `id`, `prenom` et `actif` ; sans cet opt-in, il recevait les numeros
          // personnels de tout le personnel de menage sans jamais les afficher.
          // Une donnee qu'un ecran n'utilise pas n'a pas a transiter par lui.
          ...(avecContacts ? {
            nom: x.last_name || null,
            telephone: x.phone || null, email: x.email || null,
            // ⚠ `!== false`, PAS `=== true` : meme regle que le notifieur. Une
            // ligne ecrite avant la migration, ou un champ absent d'une reponse
            // tronquee, doit se lire « oui » — sinon l'ecran decoche une case
            // que personne n'a touchee, et le premier enregistrement de la
            // fiche GRAVE ce `false`. C'est le defaut deja paye sur
            // `self_availability`.
            notif_sms: x.notify_sms !== false,
            notif_email: x.notify_email !== false
          } : {}),
          public_token_id: x.pwa_token ? (parJeton.get(x.pwa_token) || null) : null,
          permissions: droitsLisibles
            ? { self_availability: dispoParProfil.get(x.id) || 'none' }
            : null
        }))
        // L'ecran doit pouvoir distinguer « ce lien n'a pas de profil » d'« on
        // n'a pas pu le savoir ».
        rapprochement = rapprochementSur ? 'ok' : 'indisponible'
      }

      // Les liaisons bien <-> prestataire. ⚠ `requires_ack` EST EXPOSE : c'est
      // lui, et non le rang, qui dit si un menage nait porte d'office ou
      // seulement propose (§12.3). Sans lui, l'ecran continuait d'annoncer
      // « referente » a partir du rang — et promettait des menages assignes
      // d'office a quelqu'un qui devait confirmer.
      const { data: lia, error: errLia } = await supabase.from('property_cleaning_providers')
        .select('property_id, provider_id, rang, requires_ack, weekdays, active')
        .eq('user_id', userId).eq('active', true)
      if (errLia) console.error('[menages] lecture liaisons echec', errLia.message)
      else liaisons = lia || []
    }

    // ⚠ LES BIENS ARCHIVES SANS DEPART A VENIR SORTENT ICI, et pas avant : il
    // faut les reservations pour savoir s'il reste un depart. `bookings` est
    // deja filtre sur le statut canonique — seul un sejour non annule donne
    // lieu a un menage —, donc ses departs sont exactement ceux qui comptent.
    const departs = {}
    for (const b of bookings) {
      if (!b.departure) continue
      ;(departs[b.propId] = departs[b.propId] || []).push(String(b.departure))
    }
    const epuises = archivesEpuisees({
      biens: properties.map(p => ({ cle: p.id, archive_le: p.archive_le })),
      departs,
      aujourdhui: new Date().toISOString().slice(0, 10)
    })
    // ⚠ ON RETIRE LE BIEN **ET** CE QUI S'Y RATTACHE : une ligne de menage dont
    // le bien a disparu de la liste s'affiche sans nom, et le calendrier la
    // place sous un en-tete vide. Les quatre collections partent ensemble.
    const vivants = properties.filter(p => !epuises.has(p.id))
    const bookingsVivants = bookings.filter(b => !epuises.has(b.propId))
    const menagesVivants = menages.filter(m => !epuises.has(String(m.property_id)))
    const liaisonsVivantes = liaisons.filter(l => !epuises.has(String(l.property_id)))

    t.top('mapping')
    console.log(t.ligne(` biens=${vivants.length} resas=${bookingsVivants.length} menages=${menagesVivants.length}${tronque ? ' TRONQUE' : ''}${epuises.size ? ` archives_epuises=${epuises.size}` : ''}`))
    return res.status(200).json({
      properties: vivants, bookings: bookingsVivants, tronque,
      menages: menagesVivants, prestataires, liaisons: liaisonsVivantes, rapprochement
    })
  } catch (err) {
    // Une requete qui rame PUIS echoue est le cas le plus interessant a
    // diagnostiquer : il doit loguer son chrono comme les autres.
    console.error('[menages] erreur', err.message)
    console.log(t.ligne(' -> 500 exception'))
    return res.status(500).json({ error: err.message })
  }
}

// ─── Reassignation manuelle d'un menage (spec §11.6) ────────────────────────
//
// ⚠ `assigned_by='manual'` VERROUILLE le menage : le writer ne le reassignera
// jamais (verrou du §3). C'est le sens meme du geste — l'hote a tranche, un
// automate ne revient pas dessus.
//
// ⚠ Le menage est designe par son IDENTITE, pas par un id opaque venu du client
// (REVIEW.md regle 11) : on ne fait pas confiance a un identifiant pour dire a
// quel compte appartient la ressource. Le `user_id` du filtre vient de la garde.
// ===== L'EQUIPE MENAGE (volet du 13 octobre 2026) =====
//
// Rend les personnes de l'equipe, avec les biens qu'elles couvrent et le compte
// de retours voyageurs qui leur est rattache. Lecture seule.
//
// ⚠ TROIS DROITS, TROIS CHOSES (comme api/garde.js) : `menages: read` ouvre
// l'endpoint, `prestataires: read` donne les PERSONNES (sans lui, pas meme un
// identifiant), `avis: read` donne les RETOURS. Un membre qui voit la
// couverture ne voit pas forcement qui compose l'equipe, ni ce que les
// voyageurs ont dit d'elles.
//
// ⚠ LES DESACTIVEES SONT RENDUES (drapeau `actif`) : elles restent dans la
// liste, grisees — les effacer ferait disparaitre l'historique d'une personne
// qui a travaille pour l'hote.
async function equipeMenage (req, res, garde, userId) {
  if (!peutLire(garde.contexte, 'prestataires', null)) {
    // ⚠ `avec_personnes: false` DIT la différence : une équipe vide et une
    // équipe qu'on n'a pas le droit de voir ne se racontent pas pareil — sans
    // ce drapeau, l'écran affirmait « personne dans l'équipe » à un délégué.
    return res.status(200).json({ prestataires: [], avec_avis: false, avec_personnes: false })
  }
  const avecAvis = peutLire(garde.contexte, 'avis', null)

  const { data: profils, error: eProf } = await supabase.from('profiles')
    .select('id, first_name, last_name, active, pwa_token, phone')
    .eq('account_user_id', userId).eq('access_mode', 'lien')
    .order('first_name', { ascending: true })
  if (eProf) {
    console.error('[menages] equipe : lecture profils echec', eProf.message)
    return res.status(503).json({ error: 'Service temporairement indisponible' })
  }
  if (!profils || !profils.length) return res.status(200).json({ prestataires: [], avec_avis: avecAvis, avec_personnes: true })

  // Les biens couverts : liaisons ACTIVES, bornees au perimetre de l'appelant.
  const refs = refsDuPerimetre(garde.contexte)
  let qL = supabase.from('property_cleaning_providers')
    .select('provider_id, property_id, requires_ack, weekdays, rang')
    .eq('user_id', userId).eq('active', true)
  if (Array.isArray(refs)) {
    if (!refs.length) return res.status(200).json({ prestataires: [], avec_avis: avecAvis, avec_personnes: true })
    qL = qL.in('property_id', refs.map(String))
  }
  // ⚠ `lireTout`, PAS UN `limit` : PostgREST plafonne à `db-max-rows` (1000),
  // qu'aucune borne demandée ne lève — et sans `order`, les lignes retenues
  // changent d'un appel à l'autre, donc les biens et l'engrenage « jours à
  // régler » clignoteraient d'un rafraîchissement au suivant.
  let liaisons
  try {
    liaisons = await lireTout(() => qL, 'liaisons equipe', 'property_id')
  } catch (eL) {
    console.error('[menages] equipe : lecture liaisons echec', eL.message)
    return res.status(503).json({ error: 'Service temporairement indisponible' })
  }

  // ⚠ UNE PANNE ICI COUPE : sans les noms, chaque personne paraîtrait ne
  // couvrir AUCUN bien — un écran faux, et faux dans le sens rassurant.
  // Bornée au périmètre comme les liaisons, et ordonnée (sans `order`, les
  // lignes servies au-delà du plafond sont arbitraires).
  let qB = supabase.from('properties')
    .select('provider_property_id, name, photo_url')
    .eq('user_id', userId).not('provider_property_id', 'is', null)
  if (Array.isArray(refs)) qB = qB.in('provider_property_id', refs.map(String))
  let biens
  try {
    biens = await lireTout(() => qB, 'biens equipe', 'provider_property_id')
  } catch (eB) {
    console.error('[menages] equipe : lecture biens echec', eB.message)
    return res.status(503).json({ error: 'Service temporairement indisponible' })
  }
  const bienPar = new Map((biens || []).map(b => [String(b.provider_property_id),
    { id: String(b.provider_property_id), nom: b.name || '', photo: b.photo_url || null }]))

  // ⚠ LA MEME PERIODE QU'ELLE VOIT. Le ratio de son en-tete suit
  // `public_tokens.ratio_periode` : prendre une autre periode ici afficherait a
  // l'hote un chiffre different du sien, pour la meme realite.
  // ⚠ UNE PANNE NE SE DEGUISE PAS EN « toujours ». Retomber sur une période
  // plus large ferait lire à l'hôte 47 retours là où elle en voit 2 — un
  // élargissement silencieux, la faute que `api/menages-public.js` a déjà
  // fermée. Sans les périodes, on ne compte PAS : l'écran affiche « — ».
  // ⚠ Et la valeur est VALIDÉE, avec le même repli que la PWA (`toujours`,
  // jamais le `30j` par défaut de `periodeNormalisee`) : deux chiffres
  // contradictoires pour la même personne seraient pires que pas de chiffre.
  //
  // ⚠ LA LECTURE DES JETONS N'EST PLUS CONDITIONNEE AU DROIT `avis` : elle
  // porte aussi `pwa_vue_le`, la derniere ouverture de sa page, qui n'a rien a
  // voir avec les avis. On est deja sous `prestataires: read` — le droit des
  // PERSONNES — et la periode du ratio, elle, ne sert toujours que si `avis`
  // est accorde.
  const PERIODES_JETON = ['15j', '30j', '6mois', 'toujours']
  const periodes = new Map()
  const vues = new Map()
  let periodesLues = true
  //
  // ⚠ DEUX REQUETES, PAS UNE, ET C'EST VOLONTAIRE. Grouper `ratio_periode` et
  // `pwa_vue_le` ferait dependre les RETOURS VOYAGEURS — en production depuis
  // le 13 octobre — d'une colonne neuve : entre le deploiement et
  // l'application de la migration, la lecture entiere echouerait et le volet
  // afficherait « — » partout. Une nouveaute qui tombe ne doit emporter
  // qu'elle-meme.
  const jetons = profils.map(p => p.pwa_token).filter(Boolean)
  if (jetons.length) {
    const { data: pt, error: ePt } = await supabase.from('public_tokens')
      .select('token, ratio_periode').eq('user_id', userId).in('token', jetons)
    if (ePt) {
      console.error('[menages] equipe : lecture periodes echec', ePt.message)
      periodesLues = false
    } else {
      for (const x of (pt || [])) {
        periodes.set(String(x.token),
          PERIODES_JETON.includes(x.ratio_periode) ? x.ratio_periode : 'toujours')
      }
    }
    // La derniere ouverture de sa page. Best-effort : sans elle, l'en-tete de
    // la fiche ne dit rien de sa page — tout le reste de l'ecran tient.
    const { data: vu, error: eVu } = await supabase.from('public_tokens')
      .select('token, pwa_vue_le').eq('user_id', userId).in('token', jetons)
    if (eVu) console.error('[menages] equipe : lecture des vues echec', eVu.message)
    else {
      // ⚠ `null` (jamais ouverte) ET « pas de ligne » ne se disent pas pareil :
      // un jeton PRESENT a `pwa_vue_le = null` n'a jamais ete ouvert ; une
      // personne SANS ligne a perdu son lien, et l'ecran ne doit rien
      // affirmer de sa page.
      for (const x of (vu || [])) vues.set(String(x.token), x.pwa_vue_le || null)
    }
  }

  const sortie = []
  for (const p of profils) {
    const siennes = (liaisons || []).filter(l => String(l.provider_id) === String(p.id))
    sortie.push({
      id: p.id,
      prenom: p.first_name || null,
      nom: p.last_name || null,
      actif: p.active !== false,
      // ⚠ `aRegler` : la MEME regle que api/garde.js (§12.9c) — elle doit
      // confirmer, et aucun jour ne lui est confie sur ce bien, donc le moteur
      // ne lui proposera JAMAIS rien dessus.
      aRegler: siennes.some(l => l.requires_ack === true &&
                                 !(Array.isArray(l.weekdays) && l.weekdays.length)),
      biens: siennes.map(l => bienPar.get(String(l.property_id))).filter(Boolean),
      // ⚠ LE MODE ET LE RANG DE CHAQUE BIEN CONFIÉ (spec-menages-mode-et-rang,
      // 29 novembre 2026). La fiche d'une prestataire en a besoin pour dire,
      // sous un bien « avec validation », qu'elle n'y sera sollicitée que les
      // jours où la personne d'office classée avant elle est absente. Aucune
      // requête de plus : ce sont les liaisons déjà lues pour `biens`.
      // ⚠ ET SES JOURS : une personne d'office qui ne couvre pas tous les jours
      // de l'autre ne la tait que ces jours-là (`null` = tous les jours, comme
      // pour le moteur).
      confies: siennes.map(l => ({
        bien: String(l.property_id),
        office: l.requires_ack === false,
        rang: Number.isInteger(l.rang) ? l.rang : 1,
        jours: Array.isArray(l.weekdays) ? l.weekdays : null
      })),
      // ⚠ LE NUMERO SORT ICI, et nulle part ailleurs. `api/garde.js` le refuse
      // (« qui est de garde » n'est pas « comment la joindre ») ; cette branche
      // a les PERSONNES pour objet, et l'ecran propose de les appeler — un
      // bouton « Appeler » sans numero ne sert a rien. Sous `prestataires:
      // read`, comme tout le reste de cette reponse.
      tel: p.phone || null,
      // La derniere ouverture de SA page : `null` = jamais, ABSENT (undefined)
      // = on ne sait pas (lien supprime, ou lecture en panne).
      ...(p.pwa_token && vues.has(String(p.pwa_token)) ? { vueLe: vues.get(String(p.pwa_token)) } : {}),
      retours: null
    })
  }

  // Les retours, un appel par personne (la fonction compte en base, elle ne
  // rapatrie aucune ligne). ⚠ Une panne ne vide pas la liste : `retours` reste
  // `null` et l'ecran affiche « — », il n'invente pas un zero.
  // ⚠ CONCURRENCE BORNEE : chaque comptage fait une resolution d'attribution
  // plus quatre `count`. Quinze personnes d'un coup, c'est plus de cent
  // requetes simultanees sur une seule ouverture de volet.
  if (avecAvis && periodesLues) {
    const LOT = 4
    for (let i = 0; i < sortie.length; i += LOT) {
      await Promise.all(sortie.slice(i, i + LOT).map(async (s, j) => {
        const p = profils[i + j]
        try {
          const r = await ratioProprete(supabase, {
            userId, prestataireId: s.id,
            periode: periodes.get(String(p.pwa_token || '')) || 'toujours',
            refs: Array.isArray(refs) ? refs.map(String) : null
          })
          if (r && !r.erreur) s.retours = { positif: r.positif, remarque: r.remarque, total: r.total }
        } catch (e) {
          console.error('[menages] equipe : ratio echec', e.message)
        }
      }))
    }
  }

  return res.status(200).json({ prestataires: sortie, avec_avis: avecAvis, avec_personnes: true })
}

// ===== LES REGLAGES PORTES PAR SON LIEN (fenetre de configuration V5) =====
//
// `visibility_days` (jusqu'ou elle voit son planning) et `ratio_periode` (sur
// quelle periode son ratio de proprete est compte DANS SON APP).
//
// ⚠ PAR LE SERVEUR, PLUS PAR LE NAVIGATEUR. L'ancien ecran les ecrivait en
// direct dans `public_tokens` sous RLS. Meme mouvement que la note de l'etape
// 3 : un writer de moins cote client, une garde de plus cote serveur, et le
// jeton n'a plus besoin de transiter pour ecrire un reglage.
//
// ⚠ LES DEUX VALEURS SONT VALIDEES CONTRE LA LISTE, pas contre un intervalle.
// `ratio_periode` porte un CHECK en base : une valeur hors liste ferait echouer
// l'ecriture avec un message Postgres, que l'ecran afficherait tel quel.
async function ecrireReglagesLien (req, res) {
  const appelant = await verifierSession(req, res)
  if (!appelant) return
  const garde = await requirePermission(req, res, {
    domaine: 'prestataires', niveau: 'write', userId: appelant, compteDelegue: true })
  if (!garde.ok) return
  const userId = garde.accountUserId

  const b = req.body || {}
  if (!b.provider_id) return res.status(400).json({ error: 'Prestataire manquant' })

  // Le profil doit etre un `lien` DE CE COMPTE (REVIEW.md regle 11).
  const { data: prof, error: eProf } = await supabase.from('profiles')
    .select('id, pwa_token, active').eq('id', String(b.provider_id))
    .eq('account_user_id', userId).eq('access_mode', 'lien').maybeSingle()
  if (eProf) {
    console.error('[menages] reglages lien : lecture profil echec', eProf.message)
    return res.status(503).json({ error: 'Service temporairement indisponible' })
  }
  if (!prof) return res.status(404).json({ error: 'Profil introuvable' })
  // ⚠ Un profil desactive n'a plus de ligne `public_tokens` : l'update
  // toucherait zero ligne et l'ecran annoncerait un succes vide.
  if (!prof.pwa_token || prof.active === false) {
    return res.status(409).json({ error: 'Ce profil n’a pas de lien actif' })
  }

  const JOURS_VISIBLES = [7, 14, 30, 60, 90]
  const PERIODES = ['15j', '30j', '6mois', 'toujours']
  const maj = {}
  if (b.visibility_days !== undefined) {
    const v = Number(b.visibility_days)
    if (!JOURS_VISIBLES.includes(v)) return res.status(400).json({ error: 'Nombre de jours invalide' })
    maj.visibility_days = v
  }
  if (b.ratio_periode !== undefined) {
    if (!PERIODES.includes(String(b.ratio_periode))) {
      return res.status(400).json({ error: 'Période invalide' })
    }
    maj.ratio_periode = String(b.ratio_periode)
  }
  // ⚠ UN CORPS VIDE N'EST PAS UN SUCCES : il viendrait d'un ecran qui croit
  // avoir envoye un reglage, et le lui confirmer cacherait le defaut.
  if (!Object.keys(maj).length) return res.status(400).json({ error: 'Aucun réglage à enregistrer' })

  // ⚠ LE FILTRE PORTE SUR LE COMPTE **ET** SUR LE JETON : le jeton suffirait,
  // mais `user_id` est la seule defense de ce chemin servi par la cle de
  // service, et on ne depend pas d'une colonne unique pour cloisonner.
  const { error: eUp } = await supabase.from('public_tokens')
    .update(maj).eq('user_id', userId).eq('token', prof.pwa_token)
  if (eUp) {
    console.error('[menages] reglages lien : ecriture echec', eUp.message)
    return res.status(503).json({ error: 'Enregistrement impossible' })
  }
  return res.status(200).json({ ok: true, ...maj })
}

// ===== LA FICHE D'UNE PRESTATAIRE (fenetre de configuration V5) =====
//
// Rend tout ce que la fenetre affiche, SAUF trois choses qui ont deja leur
// porte et ne se dupliquent pas ici :
//   - le calendrier (regles, exceptions, conges, « ce qu'elle voit des
//     autres ») : `GET /api/disponibilites?provider_id=...`, writer unique ;
//   - les reglages d'evaluation : le bus `avis.reglages_prestataire` ;
//   - LE LIEN. Il ne sort QUE par `/api/membres action:'lien'`, au clic sur
//     « Envoyer le lien » ou « Ouvrir sa page ». Son jeton est son mot de
//     passe : le poser dans le DOM a chaque ouverture de fiche l'exposerait a
//     toute capture d'ecran et a tout historique de navigation, pour un geste
//     qui n'est fait qu'une fois.
//
// ⚠ LES LIAISONS INACTIVES SORTENT AUSSI (drapeau `active`). L'ecran montre un
// interrupteur par bien, y compris ceux qu'on ne lui confie pas : sans les
// lignes inactives, le rang et les jours d'un bien qu'on vient de retirer
// seraient perdus a la premiere reouverture.
async function fichePrestataire (req, res, garde, userId, profilId) {
  if (!peutLire(garde.contexte, 'prestataires', null)) {
    return res.status(403).json({ error: 'Droit insuffisant' })
  }
  const { data: p, error: eP } = await supabase.from('profiles')
    .select('id, first_name, last_name, active, pwa_token, phone, email, notify_sms, notify_email')
    .eq('account_user_id', userId).eq('id', profilId).eq('access_mode', 'lien').maybeSingle()
  if (eP) {
    console.error('[menages] fiche presta : lecture profil echec', eP.message)
    return res.status(503).json({ error: 'Service temporairement indisponible' })
  }
  // ⚠ 404, PAS 403 : un identifiant d'un autre compte ne doit pas apprendre
  // qu'il existe. Meme regle que `/api/membres`.
  if (!p) return res.status(404).json({ error: 'Profil introuvable' })

  // PWA lot 3, étape 5 : sur combien d'appareils elle reçoit les notifications,
  // et combien sont en échec (dernier envoi refusé sans être mort).
  // ⚠ LANCÉE MAINTENANT, ATTENDUE À LA FIN : en parallèle des lectures qui
  // suivent (spec §8.7 : une requête de plus, pas un aller-retour de plus).
  // ⚠ `null` = NON LU, jamais 0 : l'écran dirait « n'a pas activé les
  // notifications » sur une panne, et l'hôte la croirait sans moyen d'être
  // prévenue. Le profil est déjà prouvé sur le compte de l'appelant (requête
  // ci-dessus) : ses abonnements ne sortent pas de ce compte. Deux NOMBRES
  // sortent — ni adresse, ni clé, ni libellé d'appareil.
  const NON_LU = { appareils: null, appareils_en_echec: null }
  const appareilsP = (async () => {
    try {
      const r = await abonnementsPrestataires.compter({ profilId: p.id, db: supabase })
      if (!r.ok) {
        console.error('[menages] fiche presta : lecture des appareils echec', r.motif)
        return NON_LU
      }
      return { appareils: r.recoivent, appareils_en_echec: r.en_echec }
    } catch (e) {
      console.error('[menages] fiche presta : lecture des appareils echec', e.message)
      return NON_LU
    }
  })()

  const refs = refsDuPerimetre(garde.contexte)
  // Les biens que l'APPELANT peut voir : c'est son perimetre qui borne l'ecran,
  // pas celui de la prestataire.
  //
  // ⚠ UN PERIMETRE VIDE NE TRONQUE PAS LA REPONSE (constat de la revue de
  // ac28b1f). Elle rendait `{ personne: null, biens: [], liaisons: [] }`, sans
  // `droits` ni `lien` : l'ecran levait un TypeError dans chacun des trois
  // onglets et la fenetre restait figee sur « Chargement… », sans message et
  // sans fermeture. Et le cas n'est pas rare : `refsDuPerimetre` rend `[]`
  // pour TOUT etat degrade de delegation — invitation non acceptee, profil
  // desactive, comptes discordants — pas seulement pour un perimetre a zero
  // bien. On ne LIT rien de plus, on REPOND completement.
  // ⚠ ET ON NE CONSTRUIT MEME PAS LES REQUETES : un perimetre vide ne touche
  // pas la base, c'est la garde de depart de ce lot.
  const perimetreVide = Array.isArray(refs) && !refs.length
  const requeteBiens = () => {
    let q = supabase.from('properties')
      .select('provider_property_id, name, photo_url')
      .eq('user_id', userId).not('provider_property_id', 'is', null)
    if (Array.isArray(refs) && refs.length) q = q.in('provider_property_id', refs.map(String))
    return q
  }
  let biens = []
  if (!perimetreVide) {
    try {
      biens = await lireTout(requeteBiens, 'biens fiche presta', 'provider_property_id')
    } catch (eB) {
      console.error('[menages] fiche presta : lecture biens echec', eB.message)
      return res.status(503).json({ error: 'Service temporairement indisponible' })
    }
  }

  // ⚠ ACTIVES **ET** INACTIVES, bornees au perimetre de l'appelant.
  const requeteLiaisons = () => {
    let q = supabase.from('property_cleaning_providers')
      .select('property_id, rang, requires_ack, weekdays, active')
      .eq('user_id', userId).eq('provider_id', profilId)
    if (Array.isArray(refs) && refs.length) q = q.in('property_id', refs.map(String))
    return q
  }
  let liaisons = []
  if (!perimetreVide) {
    try {
      liaisons = await lireTout(requeteLiaisons, 'liaisons fiche presta', 'property_id')
    } catch (eL) {
      console.error('[menages] fiche presta : lecture liaisons echec', eL.message)
      return res.status(503).json({ error: 'Service temporairement indisponible' })
    }
  }

  // Les reglages portes par son LIEN (sa page), et sa derniere ouverture.
  // ⚠ Best-effort, et l'ecran le DIT : `lien: null` veut dire « non lu », pas
  // « valeurs par defaut ». Afficher 30 jours sur une panne ferait croire a
  // l'hote qu'il a regle ce qu'il n'a pas regle — et un enregistrement
  // ulterieur l'ecrirait pour de bon.
  //
  // ⚠ DEUX REQUETES, POUR LA MEME RAISON QU'AU VOLET EQUIPE (constat de la
  // revue de ac28b1f : ce chemin-ci les avait groupees). `pwa_vue_le` est une
  // colonne NEUVE, et sa migration s'applique APRES le deploiement : groupee,
  // elle faisait echouer le select entier, donc `lien: null`, donc
  // « Jours visibles » illisible et « Periode du ratio » DISPARUE — deux
  // reglages existants perdus a cause d'une nouveaute. Une nouveaute qui tombe
  // ne doit emporter qu'elle-meme.
  let lien = null
  let vueLe
  if (p.pwa_token) {
    const { data: pt, error: ePt } = await supabase.from('public_tokens')
      .select('visibility_days, ratio_periode')
      .eq('user_id', userId).eq('token', p.pwa_token).maybeSingle()
    if (ePt) console.error('[menages] fiche presta : lecture jeton echec', ePt.message)
    else if (pt) {
      lien = { visibility_days: pt.visibility_days || 30,
               ratio_periode: pt.ratio_periode || 'toujours' }
    }
    const { data: vu, error: eVu } = await supabase.from('public_tokens')
      .select('pwa_vue_le').eq('user_id', userId).eq('token', p.pwa_token).maybeSingle()
    if (eVu) console.error('[menages] fiche presta : lecture de la vue echec', eVu.message)
    else if (vu) vueLe = vu.pwa_vue_le || null
  }

  // Le droit « elle declare ses absences ». ⚠ `null` = NON LU : la case se
  // grise et rien n'est envoye a l'enregistrement. Un simple timeout revoquait
  // sinon definitivement un droit que personne n'avait touche.
  let selfDispo = null
  const { data: perm, error: ePerm } = await supabase.from('profile_permissions')
    .select('self_availability').eq('profile_id', profilId).maybeSingle()
  if (ePerm) console.error('[menages] fiche presta : lecture droits echec', ePerm.message)
  else selfDispo = perm ? (perm.self_availability || 'none') : 'none'

  // Les collegues, pour les puces « Pris par » de « ce qu'elle voit des
  // autres ». Les DESACTIVEES en font partie quand elles sont deja cochees —
  // l'ecran le dira — donc on les rend toutes, avec leur drapeau.
  const { data: autres, error: eA } = await supabase.from('profiles')
    .select('id, first_name, last_name, active')
    .eq('account_user_id', userId).eq('access_mode', 'lien').neq('id', profilId)
    .order('first_name', { ascending: true })
  if (eA) console.error('[menages] fiche presta : lecture collegues echec', eA.message)

  const { appareils, appareils_en_echec: appareilsEnEchec } = await appareilsP

  return res.status(200).json({
    personne: {
      id: p.id, prenom: p.first_name || null, nom: p.last_name || null,
      actif: p.active !== false,
      tel: p.phone || null, email: p.email || null,
      notify_sms: p.notify_sms !== false, notify_email: p.notify_email !== false,
      self_availability: selfDispo,
      // `null` = jamais ouverte ; absent = on ne sait pas (lien ou lecture).
      ...(vueLe !== undefined ? { vue_le: vueLe } : {}),
      // Un lien SANS personne derriere ne peut rien recevoir : l'ecran coupe
      // alors les champs plutot que de promettre un enregistrement.
      a_un_lien: !!p.pwa_token,
      // PWA lot 3 : appareils qui reçoivent, appareils en échec ; `null` = non lu.
      appareils,
      appareils_en_echec: appareilsEnEchec
    },
    biens: (biens || []).map(b => ({ id: String(b.provider_property_id),
                                     nom: b.name || '', photo: b.photo_url || null })),
    liaisons: (liaisons || []).map(l => ({
      property_id: String(l.property_id),
      rang: Number.isInteger(l.rang) ? l.rang : 1,
      requires_ack: l.requires_ack !== false,
      weekdays: Array.isArray(l.weekdays) ? l.weekdays : null,
      active: l.active !== false
    })),
    lien: lien ? { visibility_days: lien.visibility_days, ratio_periode: lien.ratio_periode } : null,
    collegues: (autres || []).map(x => ({ id: x.id, prenom: x.first_name || null,
                                          nom: x.last_name || null, actif: x.active !== false })),
    // ⚠ CE QUE L'APPELANT PEUT ECRIRE, dit par le serveur et non deduit par
    // l'ecran : `equipe` est NON DELEGABLE, donc l'identite, les contacts, les
    // canaux, le droit d'absences et le retrait sont reserves au titulaire.
    // Les boutons que ces droits ne couvrent pas sont ABSENTS du DOM.
    droits: {
      // ⚠ L'ECRAN DOIT SAVOIR S'IL VOIT TOUT. Son garde-fou « c'est son dernier
      // logement » compte les liaisons RENDUES, donc bornees : un delegue
      // limite au bien A se voyait refuser le retrait de A sur une prestataire
      // qui sert aussi B et C (constat de la revue de ac28b1f). Le refus n'a de
      // sens que pour qui voit l'ensemble.
      perimetre_complet: !Array.isArray(refs),
      prestataires: peutEcrire(garde.contexte, 'prestataires', null) ? 'write' : 'read',
      equipe: peutEcrire(garde.contexte, 'equipe', null) ? 'write' : 'none',
      avis: peutEcrire(garde.contexte, 'avis', null) ? 'write'
            : (peutLire(garde.contexte, 'avis', null) ? 'read' : 'none')
    }
  })
}

// ─── La fiche ménage d'un logement (spec docs/specs/spec-fiches-menage.md §3) ─
// Writer unique : lib/cleaning/fiche.js. Ici, les GARDES seulement :
//   - session, puis `menages` (lecture pour lire, écriture pour écrire), compte
//     délégué accepté — un membre limité à certains biens n'en voit pas d'autre ;
//   - le bien dans le PÉRIMÈTRE de l'appelant ;
//   - le bien EXISTANT dans le compte (une référence inventée ne crée rien).
// ⚠ Un refus de la fiche est un 4xx, une panne un 503 : jamais une fiche vide
// rendue à la place d'une lecture ratée.
// Le texte d'introduction d'un bloc, puis les ÉTAPES (décision D13 de Thierry,
// 23 décembre 2026 : texte de l'action, photo facultative).
const ACTIONS_FICHE = ['fiche_texte', 'fiche_etape_ajouter', 'fiche_etape_texte',
  'fiche_etape_photo', 'fiche_etape_photo_retirer', 'fiche_etape_retirer', 'fiche_etape_deplacer',
  'fiche_bloc_ajouter', 'fiche_bloc_renommer', 'fiche_bloc_deplacer', 'fiche_bloc_supprimer']
const STATUT_REFUS_FICHE = {
  rubrique: 400, texte_trop_long: 400, texte_vide: 400, type: 400, taille: 413,
  trop_d_etapes: 409, etape: 400, sens: 400, introuvable: 404, conflit: 409, bien: 404,
  titre_vide: 400, titre_trop_long: 400, trop_de_blocs: 409, bloc_introuvable: 404
}
const MESSAGE_REFUS_FICHE = {
  rubrique: 'Rubrique inconnue',
  texte_trop_long: 'Texte trop long',
  texte_vide: 'Une étape a besoin d’un texte',
  type: 'Seul le JPEG est accepté',
  taille: 'Image trop lourde (2 Mo max)',
  trop_d_etapes: `${fiche.ETAPES_MAX} étapes au plus par bloc`,
  etape: 'Étape invalide',
  sens: 'Sens invalide',
  introuvable: 'Étape introuvable',
  conflit: 'L’étape a changé entre-temps : rechargez la fiche',
  bien: 'Logement introuvable',
  titre_vide: 'Un bloc a besoin d’un titre',
  titre_trop_long: `Titre trop long (${fiche.TITRE_BLOC_MAX} caractères au plus)`,
  trop_de_blocs: `${fiche.BLOCS_MAX} blocs ajoutés au plus par logement`,
  bloc_introuvable: 'Ce bloc a été supprimé : rouvrez la fiche'
}
function repondreFiche (res, r, corps) {
  if (r.panne) return res.status(503).json({ error: 'Service temporairement indisponible' })
  if (r.refus) {
    return res.status(STATUT_REFUS_FICHE[r.refus] || 400)
      .json({ error: MESSAGE_REFUS_FICHE[r.refus] || 'Demande refusée', code: r.refus })
  }
  return res.status(200).json(corps)
}

async function gardeFiche (req, res, niveau, propertyId) {
  const appelant = await verifierSession(req, res)
  if (!appelant) return null
  const garde = await requirePermission(req, res, {
    domaine: 'menages', niveau, userId: appelant, compteDelegue: true })
  if (!garde.ok) return null
  const ref = String(propertyId || '').trim()
  if (!ref || ref.length > 64) { res.status(400).json({ error: 'Logement requis' }); return null }
  const refs = refsDuPerimetre(garde.contexte)
  if (Array.isArray(refs) && !refs.map(String).includes(ref)) {
    res.status(403).json({ error: 'Bien hors périmètre' }); return null
  }
  const userId = garde.accountUserId
  const b = await fiche.bienDuCompte(supabase, { userId, propertyId: ref })
  if (b.panne || b.refus) { repondreFiche(res, b); return null }
  return { appelant, userId, ref, contexte: garde.contexte }
}

async function lireFicheHote (req, res) {
  const g = await gardeFiche(req, res, 'read', req.query.bien)
  if (!g) return
  // Les réglages du CONTRÔLE (lot 2) se lisent avec la fiche, en parallèle :
  // un écran, un appel. ⚠ Leur panne ne fait pas tomber la fiche — elle rend
  // `controle: null`, et l'écran dit « contrôle indisponible » au lieu de
  // proposer des réglages vides qu'il écraserait.
  // Les blocs PÉRIODIQUES (lot 3b) aussi, en parallèle, et avec la même
  // règle : leur panne rend `periodiques: null` (« indisponible »), jamais une
  // liste vide que l'écran prendrait pour « aucun bloc périodique ».
  const [r, c, p] = await Promise.all([
    fiche.lireFiche(supabase, { userId: g.userId, propertyId: g.ref }),
    controle.lireControle(supabase, { userId: g.userId, propertyId: g.ref })
      .catch(() => ({ panne: true })),
    periodiques.lireReglages(supabase, { userId: g.userId, propertyId: g.ref })
      .catch(() => ({ panne: true }))
  ])
  return repondreFiche(res, r, { ok: true, bien: g.ref, rubriques: r.rubriques, blocs: r.blocs,
    controle: c.ok ? c.blocs : null, periodiques: p.ok ? p.reglages : null })
}

// La photo arrive comme la page l'envoie : une adresse `data:image/jpeg;base64,`
// (ou du base64 nu). Décodée APRÈS les gardes. Le writer juge le CONTENU (JPEG,
// 2 Mo) : le préfixe ne prouve rien.
function octetsDe (data) {
  const brut = typeof data === 'string' ? data : ''
  if (!brut) return null
  return Buffer.from(brut.replace(/^data:image\/jpeg;base64,/, ''), 'base64')
}

async function ecrireFiche (req, res, action) {
  const corps = req.body || {}
  const g = await gardeFiche(req, res, 'write', corps.property_id)
  if (!g) return
  const base = { userId: g.userId, propertyId: g.ref, par: g.appelant }
  const etapeId = corps.etape_id
  // ─── Les blocs ajoutés (lot 3a, spec §5.5) ───
  if (action === 'fiche_bloc_ajouter') {
    const r = await fiche.ajouterBloc(supabase, { ...base, titre: corps.titre })
    return repondreFiche(res, r, { ok: true, bloc: r.bloc })
  }
  if (action === 'fiche_bloc_renommer') {
    const r = await fiche.renommerBloc(supabase, { ...base, rubrique: corps.rubrique, titre: corps.titre })
    return repondreFiche(res, r, { ok: true, titre: r.titre })
  }
  if (action === 'fiche_bloc_deplacer') {
    const r = await fiche.deplacerBloc(supabase, { ...base, rubrique: corps.rubrique, sens: corps.sens })
    return repondreFiche(res, r, { ok: true, ordre: r.ordre })
  }
  if (action === 'fiche_bloc_supprimer') {
    // ⚠ UN BLOC « À PART » CONFIE DES MÉNAGES À QUELQU'UN (lot 3b ; review 1,
    // C1) : le supprimer annule son ménage « Périodique » et prévient la
    // prestataire. Comme décocher sa périodicité ou supprimer ce ménage, il
    // faut le droit de confier — refusé AVANT que le bloc soit marqué.
    const rp = await periodiques.reglageDuBloc(supabase, { userId: base.userId, propertyId: base.propertyId, rubrique: corps.rubrique })
    if (!rp.ok) return res.status(503).json({ error: 'Service temporairement indisponible' })
    if (rp.reglage && rp.reglage.actif && rp.reglage.mode === 'a_part' &&
        !peutEcrire(g.contexte, 'prestataires', { ref: g.ref })) {
      return res.status(403).json({ error: MESSAGE_REFUS_PERIODIQUE.droit, code: 'droit' })
    }
    // Le bloc est MARQUÉ d'abord (plus rien n'en est servi), son contrôle
    // ensuite. Un échec du second laisse des lignes que personne ne lit : il
    // est journalisé, le geste de l'hôte reste fait.
    const r = await fiche.supprimerBloc(supabase, { ...base, rubrique: corps.rubrique })
    if (r.ok) {
      const c = await controle.oublierBloc(supabase, { ...base, rubrique: corps.rubrique })
        .catch(e => ({ panne: true, e }))
      if (!c.ok) console.error('[menages] bloc supprimé : contrôle resté', corps.rubrique)
      // Sa périodicité s'éteint avec lui (lot 3b) : ce qui était prévu est
      // retiré, un ménage « Périodique » vide est annulé et sa personne
      // prévenue. Même règle d'échec que le contrôle.
      const p = await periodiques.oublierBloc(supabase, { userId: base.userId, propertyId: base.propertyId,
        rubrique: corps.rubrique, aujourdhui: todayEnParis(), notifier: notificateur() })
        .catch(e => ({ panne: true, e }))
      if (!p.ok) console.error('[menages] bloc supprimé : périodicité restée', corps.rubrique)
    }
    return repondreFiche(res, r, { ok: true })
  }
  if (action === 'fiche_texte') {
    const r = await fiche.ecrireTexte(supabase, { ...base, rubrique: corps.rubrique, texte: corps.texte })
    return repondreFiche(res, r, { ok: true, texte: r.texte, maj_le: r.maj_le })
  }
  if (action === 'fiche_etape_ajouter') {
    // Photo FACULTATIVE : absente, l'étape n'est qu'une consigne.
    const octets = corps.data == null || corps.data === '' ? null : octetsDe(corps.data)
    if (corps.data != null && corps.data !== '' && !octets) return res.status(400).json({ error: 'Photo illisible', code: 'type' })
    const r = await fiche.ajouterEtape(supabase, { ...base, rubrique: corps.rubrique, texte: corps.texte, octets })
    return repondreFiche(res, r, { ok: true, etape: r.etape })
  }
  if (action === 'fiche_etape_texte') {
    const r = await fiche.modifierEtape(supabase, { ...base, etapeId, texte: corps.texte })
    return repondreFiche(res, r, { ok: true, etape: r.etape })
  }
  if (action === 'fiche_etape_photo') {
    const octets = octetsDe(corps.data)
    if (!octets) return res.status(400).json({ error: 'Photo requise', code: 'type' })
    const r = await fiche.photoEtape(supabase, { ...base, etapeId, octets })
    return repondreFiche(res, r, { ok: true, photo: r.photo })
  }
  if (action === 'fiche_etape_photo_retirer') {
    const r = await fiche.retirerPhotoEtape(supabase, { ...base, etapeId })
    return repondreFiche(res, r, { ok: true })
  }
  if (action === 'fiche_etape_retirer') {
    const r = await fiche.supprimerEtape(supabase, { ...base, etapeId })
    return repondreFiche(res, r, { ok: true })
  }
  const r = await fiche.deplacerEtape(supabase, { ...base, etapeId, sens: corps.sens })
  return repondreFiche(res, r, { ok: true, ordre: r.ordre })
}

// ===== LE CONTRÔLE DE FIN DE MÉNAGE (lot 2 du chantier fiches ménage) =====
// Spec docs/specs/spec-fiches-menage.md §4, décisions D14 à D17 de Thierry.
// Les RÉGLAGES (fréquence d'un bloc, forme d'une étape, points ajoutés) suivent
// les gardes de la fiche : session, `menages: write` (compte délégué accepté),
// périmètre, bien existant. Les lignes viennent toujours de la base : une
// étape d'un autre logement ou d'un autre compte est introuvable.
const ACTIONS_CONTROLE = ['controle_frequence', 'controle_etape', 'controle_point_ajouter',
  'controle_point_modifier', 'controle_point_photo', 'controle_point_photo_retirer',
  'controle_point_retirer', 'controle_point_deplacer']
const STATUT_REFUS_CONTROLE = {
  rubrique: 400, frequence: 400, forme: 400, etape: 400, point: 400, libelle_vide: 400,
  libelle_trop_long: 400, modele: 400, type: 400, taille: 413, trop_de_points: 409,
  introuvable: 404, conflit: 409, sens: 400, menage: 400, bien: 404, bloc_introuvable: 404
}
const MESSAGE_REFUS_CONTROLE = {
  rubrique: 'Rubrique inconnue',
  frequence: 'Fréquence inconnue',
  forme: 'Forme de contrôle inconnue',
  etape: 'Étape invalide',
  point: 'Point invalide',
  libelle_vide: 'Un point de contrôle a besoin d’un texte',
  libelle_trop_long: 'Texte trop long',
  modele: 'Une photo modèle ne va qu’avec un point « Photo »',
  type: 'Seul le JPEG est accepté',
  taille: 'Image trop lourde (2 Mo max)',
  trop_de_points: `${controle.POINTS_MAX} points de contrôle au plus par bloc`,
  introuvable: 'Introuvable',
  conflit: 'Le point a changé entre-temps : rechargez la fiche',
  sens: 'Sens invalide',
  menage: 'Ménage invalide',
  bien: 'Logement introuvable',
  bloc_introuvable: 'Ce bloc a été supprimé : rouvrez la fiche'
}
function repondreControle (res, r, corps) {
  if (r.panne) return res.status(503).json({ error: 'Service temporairement indisponible' })
  if (r.refus) {
    return res.status(STATUT_REFUS_CONTROLE[r.refus] || 400)
      .json({ error: MESSAGE_REFUS_CONTROLE[r.refus] || 'Demande refusée', code: r.refus })
  }
  return res.status(200).json(corps)
}

async function ecrireControle (req, res, action) {
  const corps = req.body || {}
  const g = await gardeFiche(req, res, 'write', corps.property_id)
  if (!g) return
  const base = { userId: g.userId, propertyId: g.ref, par: g.appelant }
  const pointId = corps.point_id
  if (action === 'controle_frequence') {
    const r = await controle.ecrireFrequence(supabase, { ...base, rubrique: corps.rubrique, frequence: corps.frequence })
    return repondreControle(res, r, { ok: true, frequence: r.frequence })
  }
  if (action === 'controle_etape') {
    const r = await controle.formeEtape(supabase, { ...base, etapeId: corps.etape_id, forme: corps.forme })
    return repondreControle(res, r, { ok: true, forme: r.forme })
  }
  if (action === 'controle_point_ajouter') {
    // Photo modèle FACULTATIVE, et seulement pour un point « Photo ».
    const avec = corps.data != null && corps.data !== ''
    const octets = avec ? octetsDe(corps.data) : null
    if (avec && !octets) return res.status(400).json({ error: 'Photo illisible', code: 'type' })
    const r = await controle.ajouterPoint(supabase, { ...base, rubrique: corps.rubrique, libelle: corps.libelle, forme: corps.forme, octets })
    return repondreControle(res, r, { ok: true, point: r.point })
  }
  if (action === 'controle_point_modifier') {
    const r = await controle.modifierPoint(supabase, { ...base, pointId, libelle: corps.libelle, forme: corps.forme })
    return repondreControle(res, r, { ok: true, point: r.point })
  }
  if (action === 'controle_point_photo') {
    const octets = octetsDe(corps.data)
    if (!octets) return res.status(400).json({ error: 'Photo requise', code: 'type' })
    const r = await controle.photoPoint(supabase, { ...base, pointId, octets })
    return repondreControle(res, r, { ok: true, modele: r.modele })
  }
  if (action === 'controle_point_photo_retirer') {
    const r = await controle.retirerPhotoPoint(supabase, { ...base, pointId })
    return repondreControle(res, r, { ok: true })
  }
  if (action === 'controle_point_retirer') {
    const r = await controle.supprimerPoint(supabase, { ...base, pointId })
    return repondreControle(res, r, { ok: true })
  }
  const r = await controle.deplacerPoint(supabase, { ...base, pointId, sens: corps.sens })
  return repondreControle(res, r, { ok: true, ordre: r.ordre })
}

// ===== LES BLOCS PÉRIODIQUES (lot 3b, spec fiches ménage §5.7) =====
//
// Le réglage d'un bloc, puis son placement TOUT DE SUITE (le cron quotidien
// ne repasse que le lendemain). ⚠ LE MODE « À PART » CONFIE DES MÉNAGES À
// QUELQU'UN : il demande, en plus de `menages: write`, le droit de « Ajouter
// un ménage » (`prestataires: write`) — pour le poser, le changer ou le
// retirer. L'écran grise l'option sans ce droit ; la garde est ICI.
const STATUT_REFUS_PERIODIQUE = {
  rubrique: 400, bloc_introuvable: 404, unite: 400, intervalle: 400, mode: 400,
  personne: 400, personne_sans_acces: 400, jour: 400, droit: 403
}
const MESSAGE_REFUS_PERIODIQUE = {
  rubrique: 'Rubrique inconnue',
  bloc_introuvable: 'Ce bloc a été supprimé : rouvrez la fiche',
  unite: 'Unité inconnue',
  intervalle: 'Fréquence hors des bornes',
  mode: 'Mode inconnu',
  personne: 'Choisissez la personne',
  jour: 'Jour invalide',
  droit: 'Vous ne pouvez pas confier de ménage à une prestataire.'
}

// Les notifications de la prestataire, avec le lien de sa page.
function notificateur () {
  return {
    assignation: (o) => notifierAssignation({ ...o, lien: LIEN_PRESTATAIRE() }),
    retrait: (o) => notifierRetrait({ ...o, lien: LIEN_PRESTATAIRE() })
  }
}

async function ecrirePeriodique (req, res) {
  const corps = req.body || {}
  const g = await gardeFiche(req, res, 'write', corps.property_id)
  if (!g) return
  const aujourdhui = todayEnParis()
  const r = await periodiques.ecrireReglage(supabase, {
    userId: g.userId, propertyId: g.ref, rubrique: corps.rubrique, corps, par: g.appelant, aujourdhui,
    peutConfier: peutEcrire(g.contexte, 'prestataires', { ref: g.ref }), notifier: notificateur()
  })
  if (r.panne) return res.status(503).json({ error: 'Service temporairement indisponible' })
  if (r.refus) {
    return res.status(STATUT_REFUS_PERIODIQUE[r.refus] || 400)
      .json({ error: r.message || MESSAGE_REFUS_PERIODIQUE[r.refus] || 'Demande refusée', code: r.refus })
  }
  // Le réglage est écrit. Son placement immédiat peut échouer sans le
  // défaire : le cron le refera demain, et la réponse le DIT.
  // ⚠ REPLACÉ MÊME SANS CHANGEMENT (review 1, C3) : « Enregistrer » répare
  // alors ce qu'une passe en panne aurait laissé à moitié — le placement est
  // une réconciliation, le rejouer ne change rien quand tout est en ordre.
  const p = await periodiques.planifier(supabase, { userId: g.userId, propertyId: g.ref, aujourdhui, notifier: notificateur() })
    .catch(() => ({ panne: true }))
  const placement = p.ok && !p.bilan.pannes ? (r.change ? 'fait' : 'inchange') : 'differe'
  if (placement === 'differe') console.error('[menages] placement periodique differe', g.ref, corps.rubrique)
  const l = await periodiques.lireReglages(supabase, { userId: g.userId, propertyId: g.ref }).catch(() => ({ panne: true }))
  return res.status(200).json({ ok: true, placement, annules: (r.annules || []).length,
    periodiques: l.ok ? l.reglages : null })
}

// Le contrôle RENDU d'un ménage, pour sa fiche (§4.4). Le ménage est désigné
// par sa clé (bien, réservation, jour), relu dans le COMPTE : une clé d'un
// autre compte ne trouve rien.
async function lireControleMenage (req, res) {
  const q = req.query || {}
  const g = await gardeFiche(req, res, 'read', q.bien)
  if (!g) return
  const booking = String(q.booking || '').trim()
  const jour = String(q.jour || '').trim()
  if (!booking || booking.length > 128 || !/^\d{4}-\d{2}-\d{2}$/.test(jour)) {
    return res.status(400).json({ error: 'Ménage requis', code: 'menage' })
  }
  const { data: m, error } = await supabase.from('menages').select('id')
    .eq('user_id', g.userId).eq('property_id', g.ref).eq('booking_id', booking)
    .eq('departure_date', jour).maybeSingle()
  if (error) return res.status(503).json({ error: 'Service temporairement indisponible' })
  if (!m) return res.status(200).json({ ok: true, blocs: [], periodiques: [] })
  // Les blocs PÉRIODIQUES du ménage (lot 3b, spec §5.3), en parallèle : prévus,
  // faits, pas faits. Leur panne rend `periodiques: null`, pas une liste vide.
  const [r, p] = await Promise.all([
    controle.lireReponses(supabase, { userId: g.userId, menageId: m.id }),
    periodiques.suiviDesMenages(supabase, { userId: g.userId, menageIds: [m.id] }).catch(() => ({ panne: true }))
  ])
  return repondreControle(res, r, { ok: true, blocs: r.blocs,
    periodiques: p.ok ? (p.suivi.get(String(m.id)) || []) : null })
}

// ===== LA NOTE POUR LA PRESTATAIRE (fiche menage V5, etape 3) =====
//
// ⚠ LA FONCTION QUE LA V5 NE DEVAIT PAS PERDRE. L'ancien ecran l'ecrivait
// DEPUIS LE NAVIGATEUR (upsert `menage_comments` + INSERT `menage_events` en
// boucle, sous RLS) : deux writers de plus cote client, dont un JOURNAL de
// notifications. Ici, le serveur fait les deux, derriere ses gardes — et le
// contenu du fil vient du COEUR, jamais du corps de la requete : sans cela,
// un appel force ecrirait n'importe quel nom de voyageur dans l'ecran de la
// prestataire.
//
// ⚠ DEUX DROITS, DEUX EFFETS. `menages: write` enregistre la note. La
// TRANSMETTRE exige de lire `public_tokens`, qui est sous `prestataires:
// read` : un membre qui ne l'a pas enregistre bien sa note, mais elle ne
// part pas — et la reponse le DIT (`transmise: false`), sinon l'ecran
// afficherait un succes complet pour une note que personne ne lira.
async function ecrireNote (req, res) {
  const appelant = await verifierSession(req, res)
  if (!appelant) return
  const garde = await requirePermission(req, res, {
    domaine: 'menages', niveau: 'write', userId: appelant, compteDelegue: true })
  if (!garde.ok) return
  const userId = garde.accountUserId

  const { property_id, booking_id, departure_date } = req.body || {}
  const texte = String(req.body?.texte ?? '').trim()
  if (!property_id || !booking_id || !departure_date) {
    return res.status(400).json({ error: 'Champs requis manquants (property_id, booking_id, departure_date)' })
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(departure_date))) {
    return res.status(400).json({ error: 'Format departure_date invalide, attendu YYYY-MM-DD' })
  }
  // ⚠ BORNEE. Le texte part dans un SMS et dans un fil ; sans borne, un
  // copier-coller malheureux remplirait la base et l'ecran de la prestataire.
  if (texte.length > 2000) return res.status(400).json({ error: 'Note trop longue (2000 caractères)' })

  const refs = refsDuPerimetre(garde.contexte)
  if (Array.isArray(refs) && !refs.map(String).includes(String(property_id))) {
    return res.status(403).json({ error: 'Bien hors périmètre' })
  }
  // Le menage doit exister : une note sur un couple invente ne serait lue par
  // personne et ne pourrait plus etre effacee depuis l'ecran.
  const { data: men, error: eMen } = await supabase.from('menages')
    .select('status').eq('user_id', userId)
    .eq('property_id', String(property_id)).eq('booking_id', String(booking_id))
    .eq('departure_date', departure_date).maybeSingle()
  if (eMen) {
    console.error('[menages] note : lecture menage echec', eMen.message)
    return res.status(503).json({ error: 'Service temporairement indisponible' })
  }
  if (!men) return res.status(404).json({ error: 'Ménage introuvable' })
  // ⚠ LA MEME GARDE QUE `marquerDepuisLHote` : `api/garde.js` ecarte les
  // menages annules, donc une note posee sur l'un d'eux ne reviendrait dans
  // aucune fiche — indelebile depuis l'ecran — et partirait quand meme dans le
  // fil de la prestataire, pour un sejour qui n'existe plus.
  if (men.status === 'cancelled') return res.status(409).json({ error: 'Ce séjour est annulé' })

  const { error: eUp } = await supabase.from('menage_comments').upsert({
    user_id: userId,
    booking_id: String(booking_id),
    departure_date,
    property_id: String(property_id),
    comment: texte,
    updated_at: new Date().toISOString()
  }, { onConflict: 'user_id,booking_id,departure_date' })
  if (eUp) {
    console.error('[menages] note : ecriture echec', eUp.message)
    return res.status(500).json({ error: 'Enregistrement impossible' })
  }

  // ⚠ UNE NOTE VIDE EFFACE, elle ne notifie pas : annoncer « note de
  // l'hote » pour une consigne retiree serait un faux evenement.
  if (!texte) return res.status(200).json({ ok: true, transmise: true, vide: true })

  // La TRANSMISSION, sous `prestataires: read` seulement.
  if (!peutLire(garde.contexte, 'prestataires', null)) {
    return res.status(200).json({ ok: true, transmise: false })
  }
  const { data: jetons, error: eJ } = await supabase.from('public_tokens')
    .select('token, property_ids').eq('user_id', userId)
  if (eJ) {
    console.error('[menages] note : lecture jetons echec', eJ.message)
    return res.status(200).json({ ok: true, transmise: false })
  }
  // ⚠ `property_ids` VIDE = TOUS LES BIENS (convention de `public_tokens`,
  // l'inverse de `profile_permissions`) : la confondre priverait de la note
  // les prestataires qui couvrent tout le parc.
  const duBien = (jetons || []).filter(j =>
    !Array.isArray(j.property_ids) || !j.property_ids.length ||
    j.property_ids.map(String).includes(String(property_id)))

  // ⚠ LA NOTE NE PART QU'A QUI EST CONCERNE PAR CE MENAGE. L'ancien ecran
  // l'envoyait a TOUS les jetons du bien, et l'evenement `note` est exempte du
  // filtre d'appartenance cote PWA : une prestataire qui n'a pas ce menage
  // lisait le nom du voyageur et les deux bornes de son sejour. Repris tel
  // quel, ce serait la fuite que `api/menages-public.js` a fermee pour tous
  // les autres types d'evenement (revue de 6822e47).
  // Si PERSONNE n'est encore sur le menage, la note part a l'equipe du bien :
  // c'est le cas ou l'hote prepare une consigne avant d'avoir assigne.
  const { data: ligne } = await supabase.from('menages')
    .select('provider_id, proposee_a').eq('user_id', userId)
    .eq('property_id', String(property_id)).eq('booking_id', String(booking_id))
    .eq('departure_date', departure_date).maybeSingle()
  const concernees = new Set([
    ...(ligne && ligne.provider_id ? [String(ligne.provider_id)] : []),
    ...((ligne && Array.isArray(ligne.proposee_a)) ? ligne.proposee_a.map(String) : [])
  ])
  let vises = duBien
  if (concernees.size) {
    const { data: profs } = await supabase.from('profiles')
      .select('id, pwa_token').eq('account_user_id', userId).eq('access_mode', 'lien')
      .in('id', [...concernees])
    const leurs = new Set((profs || []).map(p => String(p.pwa_token)).filter(Boolean))
    // Un jeton introuvable (profil sans lien) ne doit pas elargir l'envoi :
    // on retombe sur l'equipe du bien seulement si AUCUN jeton n'est resolu.
    const filtres = duBien.filter(j => leurs.has(String(j.token)))
    if (filtres.length) vises = filtres
  }
  if (!vises.length) return res.status(200).json({ ok: true, transmise: false })

  // Le contenu du fil vient du COEUR : nom du bien et voyageur lus ici.
  const { data: bien } = await supabase.from('properties')
    .select('name').eq('user_id', userId)
    .eq('provider_property_id', String(property_id)).maybeSingle()
  const { data: resa } = await supabase.from('bookings_snapshot')
    .select('snapshot').eq('user_id', userId)
    .eq('booking_id', String(booking_id)).limit(1).maybeSingle()
  const s = (resa && resa.snapshot) || {}
  const voyageur = [s.firstName, s.lastName].filter(Boolean).join(' ').trim()

  const lignes = vises.map(j => ({
    user_id: userId,
    booking_id: String(booking_id),
    property_id: String(property_id),
    property_name: (bien && bien.name) || '',
    event_type: 'note',
    event_data: { guestName: voyageur, arrival: s.arrival || null,
                  departure: departure_date, comment: texte },
    token: j.token
  }))
  const { error: eEv } = await supabase.from('menage_events').insert(lignes)
  if (eEv) {
    console.error('[menages] note : fil echec', eEv.message)
    // La note EST enregistree : on ne ment pas sur ce point, on dit seulement
    // qu'elle n'est pas partie.
    return res.status(200).json({ ok: true, transmise: false })
  }
  return res.status(200).json({ ok: true, transmise: true })
}

// ===== MENAGE SANS RESERVATION (spec menage-sans-reservation) =====
//
// Controle, supplementaire, controle qualite : un menage que l'hote pose
// lui-meme, sans reservation derriere (decisions de Thierry des 30 novembre et
// 1er decembre 2026). Trois gestes, l'hote seul : creer, modifier, supprimer.
//
// ⚠ LA GARDE EST CELLE D'« ASSIGNER » (`prestataires: write`) : chacun de ces
// gestes decide QUI fait un menage. Un membre `menages: write` sans ce droit
// ecrit des notes, il ne distribue pas le travail.
//
// ⚠ LE MOTEUR N'Y TOUCHE JAMAIS (§3.5) : le menage nait `accepted` et
// `assigned_by = 'manual'`, l'etat exact qu'ecrit « Assigner », et chaque
// chemin du moteur l'ecarte par `lib/cleaning/menage-hote`.

const LIEN_PRESTATAIRE = () =>
  `${adressePublique()}/apps/menages/public`

// Celle a qui l'hote confie le menage. ⚠ SON LIEN DOIT COUVRIR LE BIEN : la
// page de la prestataire ne lit que les biens de son lien. Un menage confie a
// quelqu'un qui ne voit pas ce logement serait un menage que personne ne voit
// — l'hote croirait l'avoir donne, elle ne le saurait jamais.
// `property_ids` VIDE = TOUS LES BIENS (convention de `public_tokens`).
// La regle vit dans lib/cleaning/prestataire-du-bien (le placement des blocs
// periodiques « a part » la partage).
const prestataireDuBien = (userId, providerId, propertyId) =>
  prestataireDuBienLib(supabase, userId, providerId, propertyId)

// Le nom du bien, pour les notifications. Best-effort : sans lui, le message
// part sans nom de logement, il ne part pas moins.
async function nomDuBien (userId, propertyId) {
  const { data, error } = await supabase.from('properties')
    .select('name').eq('user_id', userId).eq('provider_property_id', String(propertyId)).maybeSingle()
  if (error) console.error('[menages] nom du bien illisible', error.message)
  return (data && data.name) || null
}

// Le debut commun aux trois gestes : session, garde, champs, perimetre.
// Rend `null` quand une reponse est deja partie.
async function ouvrirGesteHote (req, res, { avecMenage }) {
  const appelant = await verifierSession(req, res)
  if (!appelant) return null
  const garde = await requirePermission(req, res, {
    domaine: 'prestataires', niveau: 'write', userId: appelant, compteDelegue: true })
  if (!garde.ok) return null
  const corps = req.body || {}
  const { property_id, departure_date } = corps
  if (!property_id || !departure_date || (avecMenage && !corps.booking_id)) {
    res.status(400).json({ error: 'Champs requis manquants' })
    return null
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(departure_date))) {
    res.status(400).json({ error: 'Format departure_date invalide, attendu YYYY-MM-DD' })
    return null
  }
  const refs = refsDuPerimetre(garde.contexte)
  if (Array.isArray(refs) && !refs.map(String).includes(String(property_id))) {
    res.status(403).json({ error: 'Bien hors périmètre' })
    return null
  }
  // ⚠ CES GESTES NE TOUCHENT QU'UN MENAGE DE L'HOTE. Sans ce refus, « supprimer »
  // annulerait le menage d'une vraie reservation — que le writer ressusciterait
  // au cycle suivant, sans sa prestataire.
  if (avecMenage && !menageHote.estMenageDeLHote(corps.booking_id)) {
    res.status(400).json({ error: 'Ce ménage vient d\'une réservation : il ne se modifie pas ici.' })
    return null
  }
  return { userId: garde.accountUserId, corps, contexte: garde.contexte }
}

async function creerMenageHote (req, res) {
  const g = await ouvrirGesteHote(req, res, { avecMenage: false })
  if (!g) return
  const { userId, corps, contexte } = g
  const propertyId = String(corps.property_id)
  const jour = String(corps.departure_date)
  const type = String(corps.type || '')
  const consigne = String(corps.consigne ?? '').trim()
  if (!menageHote.typeValide(type)) return res.status(400).json({ error: 'Type de ménage inconnu' })
  // ⚠ LA PERSONNE EST OBLIGATOIRE (decision de Thierry du 1er decembre 2026) :
  // pas de « Personne ». Un menage de l'hote sans porteuse, aucun chemin ne le
  // donnerait a quelqu'un — le moteur n'y touche pas.
  if (!corps.provider_id) return res.status(400).json({ error: 'Choisissez la personne' })
  // Meme borne que la note de la fiche : elle part dans un SMS et un fil.
  if (consigne.length > 2000) return res.status(400).json({ error: 'Consigne trop longue (2000 caractères)' })
  // ⚠ LA CONSIGNE EST LA NOTE DU MENAGE, ET ELLE GARDE SON DROIT (review 1,
  // constat 11) : `ecrireNote` exige `menages: write`. Sans ce refus, un membre
  // `prestataires: write` / `menages: read` ecrirait a la creation une note
  // qu'il ne peut pas ecrire depuis la fiche. Refuser AVANT d'ecrire : un
  // menage cree sans la consigne qu'on a tapee serait un demi-geste.
  // ⚠ LE BIEN SE PASSE EN OBJET (review 2, constat 3) : une chaîne nue se lit
  // « aucun bien », et `peutEcrire` ne contrôlait alors plus le périmètre.
  if (consigne && !peutEcrire(contexte, 'menages', { ref: String(corps.property_id) })) {
    return res.status(403).json({ error: 'Vous ne pouvez pas écrire de consigne pour les ménages.' })
  }
  // ⚠ LA CLE D'IDEMPOTENCE (review 1, constat 10). Le formulaire la tire a son
  // ouverture et la renvoie a chaque essai : un second clic apres une reponse
  // perdue (la fonction a expire pendant la notification, le reseau a coupe)
  // retombe sur la MEME identite, et la contrainte `menages_identite` refuse
  // le doublon au lieu de creer un second menage et d'envoyer un second SMS.
  // Un UUID strict, sinon on en tire un : c'est l'identifiant d'une ligne.
  const cle = typeof corps.cle === 'string' && UUID_RE.test(corps.cle) ? corps.cle.toLowerCase() : null
  // ⚠ PAS DE MENAGE DANS LE PASSE, en heure de Paris : il naitrait « Non
  // terminé » dans la bulle, et personne ne le ferait.
  if (jour < todayEnParis()) return res.status(400).json({ error: 'Ce jour est passé' })

  // ⚠ UN BIEN ARCHIVE NE RECOIT PLUS DE MENAGE : il quitte le planning de
  // l'hote et celui de la prestataire des que ses departs sont epuises — le
  // menage y deviendrait invisible.
  const { data: bien, error: eBien } = await supabase.from('properties')
    .select('name, archive_le').eq('user_id', userId)
    .eq('provider_property_id', propertyId).maybeSingle()
  if (eBien) {
    console.error('[menages] menage de l hote : lecture du bien echec', eBien.message)
    return res.status(503).json({ error: 'Service temporairement indisponible' })
  }
  if (!bien) return res.status(404).json({ error: 'Logement introuvable' })
  if (bien.archive_le) return res.status(409).json({ error: 'Ce logement est archivé' })

  const qui = await prestataireDuBien(userId, corps.provider_id, propertyId)
  if (qui.erreur) return res.status(503).json({ error: 'Service temporairement indisponible' })
  if (qui.refus) return res.status(400).json({ error: qui.refus })
  const choisie = qui.prof

  const bookingId = cle ? menageHote.PREFIXE + cle : menageHote.nouvelIdentifiant()
  const libelle = menageHote.libelleDuType(type)
  const maintenant = new Date().toISOString()

  // ⚠ UNE CLÉ DÉJÀ VUE SE RELIT AVANT D'ÉCRIRE (review 2, constats 1 et 2).
  // `menages_identite` porte aussi le bien et le jour : un second essai après
  // une réponse perdue, mais sur un AUTRE bien ou un autre jour, aurait créé
  // un second ménage avec le MÊME `booking_id` — et la consigne, les « faits »
  // de la PWA et les notes, rangés sans le bien, se seraient mélangés entre
  // les deux. Une clé n'identifie qu'UN ménage dans le compte, quels que
  // soient le bien et le jour.
  if (cle) {
    const { data: vus, error: eVu } = await supabase.from('menages')
      .select('property_id, departure_date, provider_id, type, status')
      .eq('user_id', userId).eq('booking_id', bookingId).limit(2)
    if (eVu) {
      console.error('[menages] menage de l hote : relecture de la cle echec', eVu.message)
      return res.status(503).json({ error: 'Service temporairement indisponible' })
    }
    const deja = (vus || [])[0]
    if (deja) {
      if (String(deja.property_id) !== propertyId || String(deja.departure_date).slice(0, 10) !== jour) {
        return res.status(409).json({ error: 'Ce ménage a déjà été ajouté, pour un autre logement ou un autre jour. Rouvrez le formulaire.' })
      }
      return repondreDeja(res, { userId, propertyId, jour, bookingId, deja, consigne })
    }
  }
  const { data: cree, error: eIns } = await supabase.from('menages').insert({
    user_id: userId, property_id: propertyId, booking_id: bookingId, departure_date: jour,
    provider_id: choisie.id, status: 'accepted', assigned_by: 'manual', accepted_at: maintenant,
    type,
    assignment_reason: `Ménage ajouté par l'hôte (${libelle.texte}), confié à ${choisie.first_name}.`
  }).select('id').single()
  if (eIns) {
    // ⚠ LE MEME GESTE, REJOUE ENTRE LA RELECTURE ET L'ECRITURE (deux clics
    // simultanes) : la base a tranche. On relit la ligne retenue.
    if (cle && String(eIns.code) === '23505') {
      const { data: retenue } = await supabase.from('menages')
        .select('property_id, departure_date, provider_id, type, status')
        .eq('user_id', userId).eq('booking_id', bookingId).limit(1)
      if ((retenue || [])[0]) return repondreDeja(res, { userId, propertyId, jour, bookingId, deja: retenue[0], consigne })
      return res.status(409).json({ error: 'Ce ménage a déjà été ajouté. Rouvrez le formulaire.' })
    }
    // ⚠ LA COLONNE PEUT MANQUER : la migration se colle a la main apres le
    // push. On le dit, plutot qu'un 500 qui ferait reessayer en vain.
    // ⚠ UN INSERT REND `PGRST204` (« Could not find the 'type' column … in the
    // schema cache »), PAS 42703 — review 1, constat 5 ; meme constat que
    // lib/record-message.js. `colonneAbsente` ne connait que le second.
    if (colonneAbsente(eIns) || String(eIns.code) === 'PGRST204' || /schema cache/i.test(String(eIns.message || ''))) {
      console.warn('[menages] menages.type absente : migration 2026-12-03-menages-sans-reservation non appliquee')
      return res.status(503).json({ error: 'Fonction pas encore disponible' })
    }
    console.error('[menages] menage de l hote : creation echec', eIns.message)
    return res.status(500).json({ error: 'Création impossible' })
  }

  // La consigne : LA NOTE DU MENAGE (spec §3.4), meme table et meme forme que
  // `ecrireNote`. ⚠ LE MENAGE EST DEJA CREE : un echec ici ne le defait pas
  // (le recreer en ferait deux), il se DIT, pour que l'ecran propose de
  // l'ecrire depuis la fiche.
  let consigneEcrite = true
  if (consigne) {
    const { error: eNote } = await supabase.from('menage_comments').upsert({
      user_id: userId, booking_id: bookingId, departure_date: jour, property_id: propertyId,
      comment: consigne, updated_at: maintenant
    }, { onConflict: 'user_id,booking_id,departure_date' })
    if (eNote) {
      console.error('[menages] menage de l hote : consigne non enregistree', eNote.message)
      consigneEcrite = false
    }
  }

  await supabase.from('menage_assignment_log').insert({
    user_id: userId, menage_id: cree.id, event: 'manual_assign',
    from_provider_id: null, to_provider_id: choisie.id, actor: 'host',
    reason: `Menage ajoute par l'hote (${libelle.sms}), vers ${choisie.first_name}.`
  })

  // ⚠ NOTIFIER APRES AVOIR ECRIT, et ne rien defaire sur un echec d'envoi :
  // meme regle que « Assigner ». On dit a l'hote ce qui est REELLEMENT parti.
  let notification = { push: 0, sms: false, email: false }
  try {
    notification = await notifierAssignation({
      userId, providerId: choisie.id, propertyName: bien.name, propertyId,
      departureDate: jour, lien: LIEN_PRESTATAIRE(), nature: libelle
    })
  } catch (e) { console.error('[menages] notification menage de l hote echec', e.message) }

  return res.status(200).json({
    ok: true, booking_id: bookingId, property_id: propertyId, departure_date: jour,
    provider_id: choisie.id, prenom: choisie.first_name, type,
    consigne: consigneEcrite, notification
  })
}

// Le geste REJOUÉ : le ménage existe déjà sous cette clé, sur ce bien et ce
// jour. ⚠ ON DIT CE QUI EST EN BASE, pas ce que la requête demandait (review 2,
// constat 2) : la personne a pu changer entre les deux essais. La consigne se
// rejoue — l'upsert est idempotent — parce que le premier essai a pu mourir
// juste avant elle ; la notification, elle, ne se rejoue pas : on ne sait pas
// si elle est partie, et un second SMS vaut moins qu'un premier manqué que
// l'hôte peut rattraper. La réponse le dit (`notification: null`).
async function repondreDeja (res, { userId, propertyId, jour, bookingId, deja, consigne }) {
  let consigneEcrite = null
  if (consigne && deja.status !== 'cancelled') {
    const { error: eNote } = await supabase.from('menage_comments').upsert({
      user_id: userId, booking_id: bookingId, departure_date: jour, property_id: propertyId,
      comment: consigne, updated_at: new Date().toISOString()
    }, { onConflict: 'user_id,booking_id,departure_date' })
    if (eNote) console.error('[menages] menage de l hote : consigne non rejouee', eNote.message)
    consigneEcrite = !eNote
  }
  let prenom = null
  if (deja.provider_id) {
    const { data: p } = await supabase.from('profiles').select('first_name')
      .eq('id', String(deja.provider_id)).eq('account_user_id', userId).maybeSingle()
    prenom = (p && p.first_name) || null
  }
  return res.status(200).json({ ok: true, deja: true, booking_id: bookingId, property_id: propertyId,
    departure_date: jour, provider_id: deja.provider_id || null, prenom, type: deja.type || null,
    consigne: consigneEcrite, notification: null })
}

// Le menage de l'hote tel qu'il est en base, ou une reponse deja partie.
async function lireMenageHote (res, userId, corps) {
  const { data: m, error } = await supabase.from('menages')
    .select('id, provider_id, status, type')
    .eq('user_id', userId).eq('property_id', String(corps.property_id))
    .eq('booking_id', String(corps.booking_id)).eq('departure_date', String(corps.departure_date))
    .maybeSingle()
  if (error) {
    console.error('[menages] menage de l hote : lecture echec', error.message)
    res.status(503).json({ error: 'Service temporairement indisponible' })
    return null
  }
  if (!m) { res.status(404).json({ error: 'Ménage introuvable' }); return null }
  if (m.status === 'cancelled') { res.status(409).json({ error: 'Ce ménage a été supprimé' }); return null }
  return m
}

async function modifierMenageHote (req, res) {
  const g = await ouvrirGesteHote(req, res, { avecMenage: true })
  if (!g) return
  const { userId, corps } = g
  const propertyId = String(corps.property_id)
  const ancienJour = String(corps.departure_date)
  const nouveauJour = corps.nouveau_jour ? String(corps.nouveau_jour) : ancienJour
  if (!/^\d{4}-\d{2}-\d{2}$/.test(nouveauJour)) return res.status(400).json({ error: 'Format du nouveau jour invalide' })
  if (corps.type !== undefined && !menageHote.typeValide(corps.type)) {
    return res.status(400).json({ error: 'Type de ménage inconnu' })
  }

  const avant = await lireMenageHote(res, userId, corps)
  if (!avant) return
  // ⚠ UN MÉNAGE « PÉRIODIQUE » GARDE SON TYPE (lot 3b) : il porte un bloc
  // périodique ; changé en « supplémentaire », il le porterait sans le dire.
  // Le jour et la personne, eux, se changent comme pour les autres.
  if (avant.type === menageHote.TYPE_PERIODIQUE && corps.type !== undefined && corps.type !== avant.type) {
    return res.status(409).json({ error: 'Ce ménage est une tâche périodique : son type ne change pas.' })
  }
  const type = corps.type !== undefined ? String(corps.type) : avant.type
  const changeJour = nouveauJour !== ancienJour
  const changePersonne = !!corps.provider_id && String(corps.provider_id) !== String(avant.provider_id || '')

  // ⚠ PAS DE DEPLACEMENT VERS LE PASSE, en heure de Paris (meme regle qu'a la
  // creation). Changer la personne ou l'etiquette d'un menage passe reste
  // possible : quelqu'un d'autre l'a fait, l'hote le corrige.
  if (changeJour && nouveauJour < todayEnParis()) return res.status(400).json({ error: 'Ce jour est passé' })
  // ⚠ UN MENAGE FAIT NE CHANGE PAS DE JOUR : sa ligne `menage_done` porte
  // l'ancien jour. Le deplacer le ferait redevenir « a faire » au nouveau jour,
  // et laisserait un « fait » orphelin que plus aucun ecran ne montre.
  if (changeJour) {
    const { data: fait, error: eFait } = await supabase.from('menage_done')
      .select('id').eq('user_id', userId).eq('property_id', propertyId)
      .eq('booking_id', String(corps.booking_id)).eq('departure_date', ancienJour).limit(1)
    if (eFait) {
      console.error('[menages] menage de l hote : lecture du fait echec', eFait.message)
      return res.status(503).json({ error: 'Service temporairement indisponible' })
    }
    if ((fait || []).length) return res.status(409).json({ error: 'Ce ménage est déjà fait : il ne change plus de jour' })
  }

  let choisie = null
  if (changePersonne) {
    const qui = await prestataireDuBien(userId, corps.provider_id, propertyId)
    if (qui.erreur) return res.status(503).json({ error: 'Service temporairement indisponible' })
    if (qui.refus) return res.status(400).json({ error: qui.refus })
    choisie = qui.prof
  }
  if (!changeJour && !changePersonne && type === avant.type) return res.status(200).json({ ok: true, inchange: true })

  const libelle = menageHote.libelleDuType(type)
  const maj = { type, updated_at: new Date().toISOString() }
  if (changePersonne) {
    Object.assign(maj, { provider_id: choisie.id, status: 'accepted', accepted_at: maj.updated_at,
                         assignment_reason: `Ménage de l'hôte (${libelle.texte}) confié à ${choisie.first_name}.` })
  }
  // ⚠ « VU » TOMBE AVEC LE JOUR : elle a lu un autre jour. Un changement de
  // personne, lui, le fait tomber tout seul (une validation ne vaut que pour
  // qui l'a posee, `vu_par`).
  if (changeJour) Object.assign(maj, { departure_date: nouveauJour, vu_le: null, vu_par: null })
  // ⚠ LES RELANCES « VU » REPARTENT DE ZERO (review 1, constat 4). Pour un
  // menage de reservation, un depart deplace cree une ligne NEUVE ; ici le jour
  // change SUR PLACE, et `relance-validation` ne relance que ce qui n'a jamais
  // ete relance : deplace le 11 au 15, plus aucun rappel ni alerte le 14. Meme
  // chose pour une nouvelle personne, qui n'a jamais recu les siens.
  if (changeJour || changePersonne) Object.assign(maj, { relance_vu_j1_le: null, relance_vu_j0_le: null })
  const { error: eMaj } = await supabase.from('menages').update(maj)
    .eq('user_id', userId).eq('id', avant.id)
  if (eMaj) {
    console.error('[menages] menage de l hote : modification echec', eMaj.message)
    return res.status(500).json({ error: 'Modification impossible' })
  }
  // ⚠ LA CONSIGNE SUIT LE JOUR : `menage_comments` est cle sur le jour. Sans ce
  // deplacement, la consigne resterait accrochee a l'ancien jour et la fiche du
  // nouveau s'ouvrirait vide — le premier enregistrement l'effacerait.
  if (changeJour) {
    const { error: eNote } = await supabase.from('menage_comments')
      .update({ departure_date: nouveauJour, updated_at: maj.updated_at })
      .eq('user_id', userId).eq('booking_id', String(corps.booking_id)).eq('departure_date', ancienJour)
    if (eNote) console.error('[menages] menage de l hote : consigne non deplacee', eNote.message)
    // Les blocs périodiques prévus suivent le jour (lot 3b).
    if (avant.type === menageHote.TYPE_PERIODIQUE) {
      const s = await periodiques.suivreLeJour(supabase, { userId, menageId: avant.id, jour: nouveauJour })
      if (!s.ok) console.error('[menages] menage periodique : suivi non deplace', avant.id)
    }
  }

  await supabase.from('menage_assignment_log').insert({
    user_id: userId, menage_id: avant.id, event: 'manual_assign',
    from_provider_id: avant.provider_id, to_provider_id: changePersonne ? choisie.id : avant.provider_id,
    actor: 'host',
    reason: `Menage de l'hote modifie (${libelle.sms})` +
            (changeJour ? `, deplace du ${ancienJour} au ${nouveauJour}` : '') +
            (changePersonne ? `, vers ${choisie.first_name}` : '') + '.'
  })

  // Qui prevenir. Celle qui le PERD (personne changee), celle qui le RECOIT, et
  // la meme personne quand seul le jour change. Rien pour un changement
  // d'etiquette seul : sa page l'affiche, un SMS pour un mot serait du bruit.
  const notifications = {}
  const aVenirApres = aVenir(nouveauJour)
  if (changePersonne || changeJour) {
    const nom = await nomDuBien(userId, propertyId)
    try {
      if (changePersonne && avant.provider_id && aVenir(ancienJour)) {
        notifications.retrait = await notifierRetrait({
          userId, providerId: avant.provider_id, propertyName: nom, propertyId,
          departureDate: ancienJour, lien: LIEN_PRESTATAIRE() })
      }
      const porteuse = changePersonne ? choisie.id : avant.provider_id
      if (porteuse && aVenirApres) {
        notifications.assignation = await notifierAssignation({
          userId, providerId: porteuse, propertyName: nom, propertyId,
          departureDate: nouveauJour, lien: LIEN_PRESTATAIRE(), nature: libelle,
          // Elle le portait deja : on lui dit qu'il a BOUGE, pas qu'il est neuf.
          deplaceDu: (changeJour && !changePersonne) ? ancienJour : null })
      }
    } catch (e) { console.error('[menages] notification menage de l hote echec', e.message) }
  }
  return res.status(200).json({ ok: true, departure_date: nouveauJour, type,
    provider_id: changePersonne ? choisie.id : avant.provider_id,
    prenom: changePersonne ? choisie.first_name : null, notifications })
}

async function supprimerMenageHote (req, res) {
  const g = await ouvrirGesteHote(req, res, { avecMenage: true })
  if (!g) return
  const { userId, corps } = g
  const avant = await lireMenageHote(res, userId, corps)
  if (!avant) return
  const jour = String(corps.departure_date)
  // ⚠ ANNULE, PAS SUPPRIME : la ligne garde son journal, et un `menage_done`
  // eventuel garde son menage. C'est le statut que tous les ecrans ecartent deja.
  const { error } = await supabase.from('menages')
    .update({ status: 'cancelled', updated_at: new Date().toISOString(),
              assignment_reason: 'Ménage supprimé par l\'hôte.' })
    .eq('user_id', userId).eq('id', avant.id)
  if (error) {
    console.error('[menages] menage de l hote : suppression echec', error.message)
    return res.status(500).json({ error: 'Suppression impossible' })
  }
  await supabase.from('menage_assignment_log').insert({
    user_id: userId, menage_id: avant.id, event: 'cancelled',
    from_provider_id: avant.provider_id, to_provider_id: null, actor: 'host',
    reason: 'Menage de l\'hote supprime par l\'hote.'
  })
  let notification = null
  if (avant.provider_id && aVenir(jour)) {
    try {
      notification = await notifierRetrait({
        userId, providerId: avant.provider_id, propertyName: await nomDuBien(userId, corps.property_id),
        propertyId: String(corps.property_id), departureDate: jour, lien: LIEN_PRESTATAIRE() })
    } catch (e) { console.error('[menages] notification suppression echec', e.message) }
  }
  return res.status(200).json({ ok: true, notification })
}

// Le jour courant A PARIS : la meme regle que `api/garde.js` et la PWA — un
// menage se juge sur le calendrier de l'hote, pas sur UTC.
function todayEnParis () {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/Paris', year: 'numeric', month: '2-digit', day: '2-digit'
  }).format(new Date())
}

// ===== « FAIT » DEPUIS L'ECRAN DE L'HOTE (ecart D1 de l'inventaire) =====
//
// ⚠ L'ANCIEN ECRAN NE MARQUAIT QUE DANS LE NAVIGATEUR (`localStorage`) : le
// geste ne quittait pas la machine, la prestataire ne le voyait pas, et il
// disparaissait au changement d'appareil. Ici, l'hote ecrit dans la MEME
// table que la PWA, par le MEME writer (`lib/cleaning/menage-fait`), chacun
// derriere sa garde — `menages: write` pour lui, le jeton et ses gardes de
// porteuse pour elle.
//
// ⚠ `done_by_token` RESTE NULL quand c'est l'hote : c'est la seule trace qui
// distingue « marque par la personne qui l'a fait » de « marque par l'hote ».
async function marquerDepuisLHote (req, res, fait) {
  const appelant = await verifierSession(req, res)
  if (!appelant) return
  const garde = await requirePermission(req, res, {
    domaine: 'menages', niveau: 'write', userId: appelant, compteDelegue: true })
  if (!garde.ok) return
  const userId = garde.accountUserId

  const { property_id, booking_id, departure_date } = req.body || {}
  if (!property_id || !booking_id || !departure_date) {
    return res.status(400).json({ error: 'Champs requis manquants (property_id, booking_id, departure_date)' })
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(departure_date))) {
    return res.status(400).json({ error: 'Format departure_date invalide, attendu YYYY-MM-DD' })
  }
  // Le bien doit etre DANS LE PERIMETRE : une reference passee dans le corps
  // ne doit pas suffire a toucher le menage d'un bien qu'on ne voit pas.
  const refs = refsDuPerimetre(garde.contexte)
  if (Array.isArray(refs) && !refs.map(String).includes(String(property_id))) {
    return res.status(403).json({ error: 'Bien hors périmètre' })
  }
  // ⚠ LE MENAGE DOIT EXISTER, ET N'ETRE PAS ANNULE. Sans ce controle, un
  // couple (bien, reservation, date) invente creerait une ligne `menage_done`
  // qui ne correspond a aucun menage — invisible et indelebile par l'ecran.
  const { data: men, error: eMen } = await supabase.from('menages')
    .select('status').eq('user_id', userId)
    .eq('property_id', String(property_id)).eq('booking_id', String(booking_id))
    .eq('departure_date', departure_date).maybeSingle()
  if (eMen) {
    console.error('[menages] lecture menage echec', eMen.message)
    return res.status(503).json({ error: 'Service temporairement indisponible' })
  }
  if (!men) return res.status(404).json({ error: 'Ménage introuvable' })
  if (men.status === 'cancelled') return res.status(409).json({ error: 'Ce séjour est annulé' })

  // ⚠ UN MENAGE A VENIR NE PEUT PAS ETRE FAIT — la MEME garde que la PWA
  // (`api/menages-public.js`, markDone). Sans elle, un depart futur marque
  // produisait une ligne que l'ecran ne montre plus (le menage devient
  // « fait », donc il sort de la bulle et passe vert au planning), donc
  // indelebile hors du message de six secondes ; et le menage disparaissait
  // de la PWA de la prestataire sans avoir ete fait (revue de 7f79406).
  const aujourdhui = todayEnParis()
  if (fait && String(departure_date) > aujourdhui) {
    return res.status(400).json({ error: 'Ce ménage n\'a pas encore eu lieu' })
  }

  // ⚠ « PRET MAINTENANT » N'EST VRAI QUE POUR UN MENAGE DU JOUR (ou d'hier,
  // le temps que l'hote regularise au reveil). Regulariser un menage de la
  // semaine derniere ne dit RIEN de l'etat actuel du logement : passer le
  // bien `ready` y annoncerait « propre et libre » en plein sejour.
  const veille = new Date(aujourdhui + 'T12:00:00Z')
  veille.setUTCDate(veille.getUTCDate() - 1)
  const recent = String(departure_date) >= veille.toISOString().slice(0, 10)

  const r = fait
    ? await marquerFait(supabase, { userId, propertyId: property_id, bookingId: booking_id,
                                    departureDate: departure_date, parToken: null,
                                    majStatut: recent })
    : await defaireFait(supabase, { userId, propertyId: property_id, bookingId: booking_id,
                                    departureDate: departure_date })
  if (!r.ok) {
    console.error('[menages] menage_done echec', r.message)
    return res.status(500).json({ error: 'Enregistrement impossible' })
  }
  // `insere` dit si la ligne est NEE de ce geste : l'ecran n'offre « Annuler »
  // que dans ce cas — sinon il effacerait la ligne de la prestataire.
  return res.status(200).json({ ok: true, fait, insere: fait ? !!r.insere : true })
}

async function reassigner (req, res) {
  const appelant = await verifierSession(req, res)
  if (!appelant) return

  const garde = await requirePermission(req, res, {
    domaine: 'prestataires', niveau: 'write', userId: appelant, compteDelegue: true })
  if (!garde.ok) return
  const userId = garde.accountUserId

  // ⚠ DEUX GESTES DISTINCTS, et l'hote choisit lequel.
  //   `proposer` — elle confirme. Garde son plancher de deux heures.
  //   `assigner` — transfert IMMEDIAT, sans aucune limite de delai. C'est le
  //     geste d'urgence : quelqu'un se decommande a deux heures du depart, et il
  //     faut que le menage soit fait. Elle est notifiee, et le menage apparait
  //     aussitot dans sa PWA.
  // Le defaut reste `proposer` quand le temps le permet : engager quelqu'un sans
  // son accord doit rester un choix explicite, pas ce qui arrive par defaut.
  const { property_id, booking_id, departure_date, provider_id, mode } = req.body || {}
  const geste = mode === 'assigner' ? 'assigner' : 'proposer'
  if (!property_id || !booking_id || !departure_date) {
    return res.status(400).json({ error: 'Champs requis manquants (property_id, booking_id, departure_date)' })
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(departure_date))) {
    return res.status(400).json({ error: 'Format departure_date invalide, attendu YYYY-MM-DD' })
  }

  // Le bien doit etre DANS LE PERIMETRE de l'appelant. Sans ce controle, une
  // reference passee dans le corps de la requete suffirait a reassigner le
  // menage d'un bien qu'il n'a pas le droit de voir.
  const refs = refsDuPerimetre(garde.contexte)
  if (Array.isArray(refs) && !refs.map(String).includes(String(property_id))) {
    return res.status(403).json({ error: 'Bien hors périmètre' })
  }

  // ⚠ UN MENAGE DE L'HOTE NE PASSE PAS PAR LES GESTES D'ASSIGNATION (spec
  // menage-sans-reservation §3.7). « Proposer » lui poserait un tour que le
  // moteur reprendrait, « Personne » le laisserait sans porteuse alors que
  // l'hote a choisi la personne. La fiche ne montre pas ces gestes ; ce refus
  // est ce qui tient si elle les montrait. Il se modifie par `modifierMenageHote`.
  if (menageHote.estMenageDeLHote(booking_id)) {
    return res.status(409).json({ error: 'Ce ménage a été ajouté par vous : modifiez-le depuis sa fiche.' })
  }

  // Le prestataire vise doit etre un profil `lien` ACTIF DU MEME COMPTE. Un
  // UUID venu du client ne designe rien tant qu'il n'a pas ete confronte au
  // compte : sans cette verification, on rattacherait le menage d'un hote au
  // profil d'un autre — et les avis de propreté suivraient.
  let choisi = null
  if (provider_id) {
    const { data: prof, error: errProf } = await supabase.from('profiles')
      .select('id, first_name, active').eq('id', String(provider_id))
      .eq('account_user_id', userId).eq('access_mode', 'lien').maybeSingle()
    if (errProf) {
      console.error('[menages] verification profil echec', errProf.message)
      return res.status(503).json({ error: 'Service temporairement indisponible' })
    }
    if (!prof) return res.status(400).json({ error: 'Prestataire inconnu' })
    if (prof.active === false) return res.status(400).json({ error: 'Ce prestataire est désactivé' })
    choisi = prof
  }

  const { data: avant, error: errLire } = await supabase.from('menages')
    .select('id, provider_id, status, offered_to, proposee_a, offer_expires_at, assigned_by, assignment_mode')
    .eq('user_id', userId).eq('property_id', String(property_id))
    .eq('booking_id', String(booking_id)).eq('departure_date', departure_date)
    .maybeSingle()
  if (errLire) {
    console.error('[menages] lecture menage echec', errLire.message)
    return res.status(503).json({ error: 'Service temporairement indisponible' })
  }
  if (!avant) return res.status(404).json({ error: 'Ménage introuvable' })
  // ⚠ Un menage ANNULE ne se reassigne pas : le prochain cycle du cron le
  // re-annulerait aussitot, et l'hote verrait son geste defait sans un mot.
  // La reservation n'existe plus (ou a change de date) — c'est elle qu'il faut
  // regarder, pas l'affectation.
  if (avant.status === 'cancelled') {
    return res.status(409).json({ error: 'Ce ménage est annulé : sa réservation n\'existe plus' })
  }

  // ⚠ `requires_ack` DECIDE DE L'ENGAGEMENT, PAS LE RANG (spec §12.3, lot 3.3) :
  // reassigner vers quelqu'un qui n'a rien a confirmer l'engage d'office ; vers
  // quelqu'un qui doit confirmer, on propose. La reassignation manuelle emprunte
  // le meme chemin que l'automate, sinon deux regles d'engagement coexisteraient.
  // Lire le rang ici condamnait une attitree du week-end en rang 2 a confirmer
  // pour toujours, et interdisait a une seconde personne rodee d'etre assignee
  // d'office sans la promouvoir rang 1 devant la titulaire.
  // ⚠ REASSIGNER N'EST PAS PROPOSER (regle du 4 septembre 2026).
  //   - vers le REFERENT du bien : il PORTE le menage, tout de suite.
  //   - vers quelqu'un d'autre : on lui PROPOSE. Le menage reste chez son
  //     porteur actuel tant qu'elle n'a pas accepte — il ne quitte ni son
  //     planning ni sa responsabilite. Ecraser `provider_id` laissait un
  //     logement sans personne pendant tout le temps de la reflexion.
  let maj = { updated_at: new Date().toISOString() }
  let reponse = {}

  if (!choisi) {
    // Desassigner : plus de porteur, et la proposition en cours tombe avec.
    maj = { ...maj, provider_id: null, status: 'unassigned', assigned_by: 'manual',
            proposee_a: null, offered_to: null, offered_at: null, offer_expires_at: null,
            accepted_at: null,
            assignment_reason: 'Desassigne a la main par l\'hote.' }
    reponse = { status: 'unassigned', provider_id: null, prenom: null }
  } else if (choisi.id === avant.provider_id) {
    // ⚠ RE-CHOISIR LA PORTEUSE = RETIRER LA PROPOSITION.
    // C'etait le geste manquant : aucune action ne permettait d'annuler une
    // proposition en gardant la porteuse. « — personne — » retirait AUSSI la
    // porteuse, l'inverse de l'intention. Et si elle n'etait pas rang 1, la
    // resélectionner partait sur la branche « proposer » et ecrivait
    // `proposee_a` contenant `provider_id` — viole `menages_proposee_pas_a_soi`, donc 500.
    maj = { ...maj, proposee_a: null, offered_to: null, offered_at: null, offer_expires_at: null,
            assignment_reason: `Proposition retiree par l'hote : reste chez ${choisi.first_name}.` }
    reponse = { status: avant.status, provider_id: avant.provider_id,
                offered_to: null, prenom: choisi.first_name, retiree: true }
  } else {
    const { data: liaison, error: errLiaison } = await supabase.from('property_cleaning_providers')
      .select('rang, requires_ack').eq('user_id', userId).eq('property_id', String(property_id))
      .eq('provider_id', choisi.id).eq('active', true).maybeSingle()
    // ⚠ Ignoree, une panne transitoire degradait une personne assignee d'office
    // en simple sollicitee : elle recevait une proposition a confirmer pour un
    // menage qui aurait du lui revenir sans rien demander.
    if (errLiaison) {
      console.error('[menages] lecture de la liaison echec', errLiaison.message)
      return res.status(503).json({ error: 'Service temporairement indisponible' })
    }
    // ⚠ `requires_ack` ABSENT vaut « doit confirmer », jamais « d'office » —
    // meme defaut que la colonne et que `garde.js`. Engager quelqu'un parce
    // qu'une lecture a manque une colonne serait le pire des deux resultats.
    // Une personne SANS liaison sur ce bien (l'hote depanne avec quelqu'un d'un
    // autre bien) doit confirmer : rien ne dit qu'elle a accepte ce bien-la.
    const dOffice = !!liaison && liaison.requires_ack === false

    // Celle qui n'a rien a confirmer est TOUJOURS assignee directement : c'est
    // le sens de `requires_ack = false`. Pour les autres, c'est le geste demande
    // qui tranche.
    if (dOffice || geste === 'assigner') {
      maj = { ...maj, provider_id: choisi.id, status: 'accepted', assigned_by: 'manual',
              proposee_a: null, offered_to: null, offered_at: null, offer_expires_at: null,
              accepted_at: new Date().toISOString(),
              assignment_reason: dOffice
                ? `Assignee d'office sur ce bien, posee a la main par l'hote.`
                : `Assigne directement par l'hote (sans confirmation).` }
      reponse = { status: 'accepted', provider_id: choisi.id, prenom: choisi.first_name,
                  assignee: true }
    } else {
      // ⚠ L'ECHEANCE (`echeanceOffre`) : 48 h au plus, une heure au moins — sauf
      // dans la derniere heure du jour de depart, ou elle s'arrete a minuit et
      // peut ne durer que quelques minutes (decision de Thierry du 2 decembre
      // 2026 : proposer quand meme).
      // ⚠ UN MENAGE PASSE NE SE PROPOSE PLUS (decision de Thierry, 30 novembre
      // 2026 ; docs/specs/spec-menages-passes-et-annules.md) : l'hote l'attribue
      // lui-meme avec « Assigner ». C'est le seul chemin qui propose SANS passer
      // par `deciderParGarde`, donc sa garde est ici. La fiche n'offre plus le
      // bouton sur un menage passe ; ce refus est ce qui tient si elle l'offrait.
      // Une personne d'office, elle, est assignee plus haut : ce n'est pas une
      // proposition.
      const tropTard = 'Le départ est passé : attribuez ce ménage avec « Assigner ».'
      if (!aVenir(departure_date)) return res.status(409).json({ error: tropTard })
      // ⚠ `echeanceOffre` REND `null` QUAND LE JOUR DE DEPART EST FINI (minuit a
      // Paris) : une proposition ne court jamais au-dela. Entre la garde
      // ci-dessus et ce calcul, seul le passage de minuit peut le produire — le
      // meme refus, donc. La garde reste aussi cote base : une proposition sans
      // echeance viole `menages_offre_datee`.
      const echeance = echeanceOffre(departure_date)
      if (!echeance) return res.status(409).json({ error: tropTard })
      // ⚠ LA PROPOSITION DE L'HOTE RESTE A UNE PERSONNE (spec
      // proposition-par-rang) : elle s'ecrit dans le tour, comme une liste d'un.
      maj = { ...maj, proposee_a: [String(choisi.id)], offered_to: null, offered_at: new Date().toISOString(),
              offer_expires_at: echeance,
              assignment_reason: `Propose a ${choisi.first_name} par l'hote.` }
      reponse = { status: avant.status, provider_id: avant.provider_id,
                  offered_to: choisi.id, proposee_a: [String(choisi.id)], prenom: choisi.first_name, expire_le: echeance }
    }
  }

  // ⚠ LA PORTEUSE EN RESERVE (decisions de Thierry du 17 decembre 2026 ;
  // docs/specs/spec-menages-rang-et-vu.md §3). Le menage lui etait-il cache
  // AVANT le geste (celles classees au-dessus d'elle pouvaient encore le
  // prendre) ? Lu avant l'ecriture : apres, la ligne ne dit plus ce qu'elle
  // voyait. Une panne de lecture vaut « visible » — les avis d'avant ce lot.
  // Ce qu'elle voit APRES, c'est `annoncerALaPorteuse` qui le rejuge sur la
  // ligne relue (review 1, constat 1) : on ne previent que d'un menage visible.
  const etatAvant = { id: avant.id, user_id: userId, property_id: String(property_id),
                      booking_id: String(booking_id), departure_date,
                      provider_id: avant.provider_id, proposee_a: avant.proposee_a,
                      offered_to: avant.offered_to, offer_expires_at: avant.offer_expires_at,
                      assigned_by: avant.assigned_by, assignment_mode: avant.assignment_mode }
  const cacheAvant = avant.provider_id ? (await cachesEnBase(supabase, [etatAvant])).has(etatAvant) : false
  const porteuseApres = 'provider_id' in maj ? maj.provider_id : avant.provider_id

  const { error: errMaj } = await supabase.from('menages').update(maj).eq('id', avant.id)
  if (errMaj) {
    console.error('[menages] reassignation echec', errMaj.message)
    return res.status(500).json({ error: 'Réassignation impossible' })
  }

  await supabase.from('menage_assignment_log').insert({
    user_id: userId, menage_id: avant.id,
    event: reponse.retiree ? 'offer_withdrawn' : (maj.proposee_a ? 'offered' : 'manual_assign'),
    from_provider_id: avant.provider_id,
    to_provider_id: (maj.proposee_a && maj.proposee_a[0]) || maj.provider_id || null,
    actor: 'host',
    reason: reponse.retiree
      ? 'Proposition retiree : le menage reste chez son porteur.'
      : (maj.proposee_a
          ? `Propose a ${choisi.first_name} : le menage reste chez son porteur jusqu'a acceptation.`
          : (choisi ? `Vers ${choisi.first_name}.` : 'Menage laisse sans prestataire.'))
  })

  // ⚠ NOTIFIER, MAIS APRES AVOIR ECRIT. L'assignation est deja en base : un
  // envoi qui echoue ne doit ni la defaire, ni faire echouer la requete. On dit
  // a l'hote ce qui est REELLEMENT parti, plutot que de lui promettre un SMS.
  let notif = { push: 0, sms: false, email: false }

  // ⚠ CELLES QUI PERDENT LE MENAGE SONT PREVENUES (PWA lot 3, Q45) : « ne vous
  // est plus confie ». La porteuse qu'on remplace ou qu'on retire, et celles a
  // qui il etait propose quand la proposition tombe ou change de main — jamais
  // celle qui le recoit ou le garde (elle a son « attribue » ou son « a
  // confirmer »). Le calcul compare l'etat d'AVANT et l'etat ECRIT, champ par
  // champ : un champ que le geste n'ecrit pas garde sa valeur d'avant.
  // ⚠ SEULEMENT UN MENAGE A VENIR (depart aujourd'hui ou plus tard, a Paris).
  const apres = {
    provider_id: 'provider_id' in maj ? maj.provider_id : avant.provider_id,
    proposee_a: 'proposee_a' in maj ? maj.proposee_a : avant.proposee_a,
    offered_to: 'offered_to' in maj ? maj.offered_to : avant.offered_to
  }
  // ⚠ SAUF LA PORTEUSE A QUI LE MENAGE ETAIT CACHE (spec menages-rang-et-vu §3) :
  // elle ne l'a jamais vu dans son app, « ne vous est plus confie » lui
  // parlerait d'un menage qu'elle ne connait pas.
  const aPrevenir = (aVenir(departure_date) ? perdants(avant, apres) : [])
    .filter(qui => !(cacheAvant && String(qui) === String(avant.provider_id)))
  // ⚠ CELLE A QUI L'HOTE PROPOSE EST PREVENUE (Q48 de Thierry, 19 novembre
  // 2026) : « Menage a confirmer », avec son echeance. Ce silence datait d'avant
  // les notifications, quand chaque avis coutait un SMS ; il laissait aussi
  // l'ancienne sollicitee recevoir « ne vous est plus confie » pendant que la
  // nouvelle ne recevait rien. Menage a venir seulement.
  const aProposer = !!(choisi && Array.isArray(maj.proposee_a) && maj.proposee_a.length &&
                       !reponse.retiree && !reponse.assignee && aVenir(departure_date))

  // ⚠ ET ELLE APPREND QU'IL EST A ELLE QUAND LE GESTE LE LUI MONTRE : la
  // proposition du dessus vient d'etre retiree, et plus personne au-dessus
  // d'elle ne peut le prendre (R2). Meme avis qu'un « Assigner » — et
  // `annoncerALaPorteuse` se tait s'il lui est encore cache.
  const devoilee = cacheAvant && !!porteuseApres &&
                   String(porteuseApres) === String(avant.provider_id) && aVenir(departure_date)

  let bien = null
  if ((reponse.assignee && choisi) || aProposer || aPrevenir.length || devoilee) {
    // ⚠ L'erreur est LUE : `provider_property_id` n'a pas de contrainte d'unicite,
    // et `maybeSingle` rend une erreur sur deux lignes. Ignoree, le SMS partait
    // sans nom de bien, en silence.
    const { data, error: errBien } = await supabase.from('properties')
      .select('name').eq('user_id', userId).eq('provider_property_id', String(property_id)).maybeSingle()
    if (errBien) console.error('[menages] nom du bien illisible', errBien.message)
    bien = data || null
  }
  const base = adressePublique()
  if (reponse.assignee && choisi) {
    try {
      notif = await notifierAssignation({
        userId, providerId: choisi.id, propertyName: bien && bien.name,
        propertyId: String(property_id),
        departureDate: departure_date, lien: `${base}/apps/menages/public`
      })
    } catch (e) { console.error('[menages] notification assignation echec', e.message) }
  }
  if (aProposer) {
    try {
      notif = await notifierProposition({
        userId, providerId: choisi.id, propertyName: bien && bien.name,
        propertyId: String(property_id),
        departureDate: departure_date, expireLe: maj.offer_expires_at,
        lien: `${base}/apps/menages/public`
      })
    } catch (e) { console.error('[menages] notification proposition echec', e.message) }
  }
  if (devoilee) {
    await annoncerALaPorteuse(supabase, {
      userId, propertyId: property_id, bookingId: booking_id, departureDate: departure_date,
      providerId: avant.provider_id, propertyName: bien && bien.name,
      lien: `${base}/apps/menages/public`
    })
  }
  let retraitsPrevenus = 0
  for (const qui of aPrevenir) {
    try {
      const r = await notifierRetrait({
        userId, providerId: qui, propertyName: bien && bien.name,
        propertyId: String(property_id),
        departureDate: departure_date, lien: `${base}/apps/menages/public`
      })
      if (aEtePrevenue(r)) retraitsPrevenus++
    } catch (e) { console.error('[menages] avis de retrait echec', e.message) }
  }

  return res.status(200).json({ success: true, ...reponse, notifiee: notif,
                                retraits: { a_prevenir: aPrevenir.length, prevenues: retraitsPrevenus } })
}

// ─── Qui intervient sur quel bien, et a quel rang (spec §11.2) ──────────────
//
// ⚠ REMPLACE L'ENSEMBLE des liaisons de CE prestataire : les biens absents du
// corps sont DESACTIVES, pas supprimes. Une liaison supprimee emporterait avec
// elle la trace de qui intervenait sur ce bien — or les menages passes la
// referencent par leur `provider_id`, et l'historique de qualite s'appuie
// dessus.
//
// ⚠ LE RANG EST PAR BIEN. Le cas reel est mixte : suppleante ici, referente
// ailleurs. Un rang unique par personne aurait ete a refaire.
async function ecrireLiaisons (req, res) {
  const appelant = await verifierSession(req, res)
  if (!appelant) return

  const garde = await requirePermission(req, res, {
    domaine: 'prestataires', niveau: 'write', userId: appelant, compteDelegue: true })
  if (!garde.ok) return
  const userId = garde.accountUserId

  const { provider_id, liaisons } = req.body || {}
  if (!provider_id) return res.status(400).json({ error: 'Prestataire manquant' })
  if (!Array.isArray(liaisons)) return res.status(400).json({ error: 'Liaisons manquantes' })

  // Le prestataire doit etre un profil `lien` DE CE COMPTE (REVIEW.md regle 11).
  const { data: prof, error: errProf } = await supabase.from('profiles')
    // `pwa_token` sert a synchroniser le perimetre que sa page SERT avec les
    // biens qu'on lui confie (voir le bloc en fin de fonction). Il ne sort pas
    // de cette reponse.
    .select('id, first_name, active, pwa_token').eq('id', String(provider_id))
    .eq('account_user_id', userId).eq('access_mode', 'lien').maybeSingle()
  if (errProf) {
    console.error('[menages] verification profil echec', errProf.message)
    return res.status(503).json({ error: 'Service temporairement indisponible' })
  }
  if (!prof) return res.status(400).json({ error: 'Prestataire inconnu' })

  // Chaque bien doit etre dans le perimetre de l'appelant ET du compte.
  const refs = refsDuPerimetre(garde.contexte)
  const voulues = []
  const vues = new Set()
  for (const l of liaisons) {
    const ref = String(l && l.property_id || '')
    const rang = Number(l && l.rang)
    // ⚠ LES JOURS ATTITRES SONT UNE DONNEE CLIENT : ils decident QUI recoit un
    // menage, donc ils se valident comme une reference de bien, pas comme un
    // affichage. Un tableau vide et l'absence de champ ne veulent PAS dire la
    // meme chose :
    //   - `weekdays` ABSENT (undefined) = l'appelant ne se prononce pas, on garde
    //     ce qui est en base. C'est ce qui protege un reglage existant contre un
    //     ecran plus ancien qui n'enverrait pas ce champ ;
    //   - `weekdays: []` = « aucun jour attitre », un choix explicite de l'hote.
    //   - `weekdays: null` = ABSENT, et c'est la fiche V5 qui l'envoie : pour une
    //     liaison dont les jours ne sont pas regles, ou un bien qu'on lui confie
    //     a l'instant, elle recopie l'etat relu, qui est `null` (§12.1).
    //     ⚠ Vecu le 24 novembre 2026 : `null` etait refuse en 400 « Jours
    //     attitres invalides », donc TOUT geste de « Ce que vous lui confiez »
    //     (menu d'un bien, case d'un jour) echouait des qu'UN de ses biens
    //     n'avait pas de jours regles — confier La bulle a une prestataire
    //     etait impossible. Lu comme absent plutot qu'ecrit tel quel : une
    //     fiche ouverte avant qu'un autre ecran regle les jours ne les efface
    //     pas en enregistrant un autre bien. Consequence : aucun appel ne peut
    //     plus REMETTRE `null` sur une liaison existante — un futur geste
    //     « jours non regles » devra envoyer autre chose qu'un `null`.
    let jours
    if (l && l.weekdays !== undefined && l.weekdays !== null) {
      if (!Array.isArray(l.weekdays)) {
        return res.status(400).json({ error: 'Jours attitrés invalides' })
      }
      // ⚠ PAS DE `Number()` NU. `Number(null)` vaut 0, `Number('')` aussi, et
      // `Number([])` encore : un `[null]` envoye par erreur devenait « dimanche »,
      // et quelqu'un se retrouvait attitre un jour que personne n'avait coche.
      // On n'accepte qu'un entier, ou un chiffre ecrit — ce que rend un <input>.
      const lus = l.weekdays.map(v =>
        typeof v === 'number' ? v
          : (typeof v === 'string' && /^[0-6]$/.test(v.trim()) ? Number(v) : NaN))
      if (lus.some(j => !Number.isInteger(j) || j < 0 || j > 6)) {
        return res.status(400).json({ error: 'Jours attitrés invalides' })
      }
      jours = [...new Set(lus)]
      // Convention 0 = dimanche … 6 = samedi (§12.7), triee pour que deux
      // enregistrements identiques ne produisent pas deux valeurs differentes.
      jours.sort((x, y) => x - y)
    }
    // ⚠ L'ENGAGEMENT EST DESORMAIS EXPLICITE (lot 3.5). `requires_ack` absent =
    // on ne se prononce pas ; sa valeur, quand elle vient, est la SEULE source —
    // le rang ne la deduit plus (voir le retrait de la regle du 3.3 plus bas).
    if (l && l.requires_ack !== undefined && typeof l.requires_ack !== 'boolean') {
      return res.status(400).json({ error: 'Mode d\'engagement invalide' })
    }
    if (!ref) return res.status(400).json({ error: 'Bien manquant dans une liaison' })
    // ⚠ REF_SQL_SURE, comme partout ailleurs : cette reference finit interpolee
    // dans un filtre PostgREST plus bas. Aucun chemin d'ecriture connu ne place
    // un guillemet dans `provider_property_id`, mais le depot a un garde nomme
    // pour ce motif et il n'y a pas de raison de faire exception.
    if (!/^[A-Za-z0-9_-]{1,64}$/.test(ref)) {
      return res.status(400).json({ error: 'Référence de bien invalide' })
    }
    if (!Number.isInteger(rang) || rang < 1 || rang > 9) {
      return res.status(400).json({ error: 'Rang invalide' })
    }
    if (Array.isArray(refs) && !refs.map(String).includes(ref)) {
      return res.status(403).json({ error: 'Bien hors périmètre' })
    }
    // ⚠ Un bien repete produirait deux lignes de meme cle de conflit dans un
    // seul upsert : Postgres refuse (42P10), et l'endpoint rendrait 500 APRES
    // avoir desactive les liaisons — la prestataire perdrait ses biens sans en
    // recuperer aucun.
    if (vues.has(ref)) return res.status(400).json({ error: 'Bien en double dans la demande' })
    vues.add(ref)
    voulues.push({ ref, rang, jours,
                   requiresAck: l && l.requires_ack !== undefined ? l.requires_ack : undefined })
  }

  // ⚠ CELLE-CI N'EST **PAS** FILTREE, ET C'EST RAISONNE. Elle VALIDE les
  // references d'une ecriture — l'assignation des prestataires de menage —, et
  // un prestataire peut porter dans ses biens un logement archive depuis. La
  // filtrer ferait rejeter cette reference, donc refuser l'enregistrement
  // ENTIER : l'hote ne pourrait plus toucher a ses prestataires tant qu'il n'a
  // pas devine lequel de ses biens coince. Une liste d'ecran se filtre, une
  // garde d'appartenance jamais.
  const { data: biensDuCompte, error: errBiens } = await supabase.from('properties')
    // `archive_le` : voir « les liaisons d'un bien archive ne se desactivent
    // pas » plus bas.
    .select('provider_property_id, archive_le').eq('user_id', userId)
    .not('provider_property_id', 'is', null)
  if (errBiens) {
    console.error('[menages] lecture biens echec', errBiens.message)
    return res.status(503).json({ error: 'Service temporairement indisponible' })
  }
  const duCompte = new Set((biensDuCompte || []).map(b => String(b.provider_property_id)))
  for (const v of voulues) {
    if (!duCompte.has(v.ref)) return res.status(403).json({ error: 'Bien hors du compte' })
  }

  // 1. Desactiver ce qui n'est plus voulu.
  //
  // ⚠ BORNE AU PERIMETRE DE L'APPELANT. Les biens AJOUTES etaient confrontes au
  // perimetre, les biens RETIRES ne l'etaient pas : tout ce qui n'etait pas dans
  // la liste envoyee etait desactive, y compris hors perimetre. Un gestionnaire
  // limite au bien A retirait ainsi la referente des biens B et C — dont les
  // prochains menages naissaient non assignes, SANS alerte (un bien sans liaison
  // n'est pas considere en panne). Un corps `liaisons: []` coupait la prestataire
  // de tous les biens du compte depuis un perimetre d'un seul bien.
  // C'est REVIEW.md regle 11 dans l'autre sens : la donnee client agissait sur
  // des ressources qu'elle ne designe pas.
  const gardees = voulues.map(v => v.ref)
  // ⚠ LES LIAISONS D'UN BIEN ARCHIVE NE SE DESACTIVENT PAS ICI — constat 6 de
  // la revue du 7 novembre 2026. Apres son dernier depart, un bien archive
  // quitte l'ecran des prestataires : l'hote ne peut donc ni le voir ni le
  // decocher, et l'enregistrement (qui REMPLACE la liste) le retirait en
  // silence. Reactive un jour, le bien n'avait plus personne, et ses menages
  // naissaient non assignes, sans alerte (un bien sans liaison n'est pas en
  // panne). On ne retire pas a l'aveugle ce qu'on n'a pas montre.
  // ⚠ ET `public_tokens.property_ids` SUIT, puisqu'il se calcule sur les
  // liaisons REELLEMENT actives apres ecriture (`apres`, plus bas).
  // ⚠ SEULES LES REFERENCES SURES entrent dans le filtre, qui est interpole :
  // une reference archivee hors du format se comporte comme avant ce correctif.
  const REF_SURE = /^[A-Za-z0-9_-]{1,64}$/
  const archivesProteges = (biensDuCompte || [])
    .filter(b => b.archive_le && REF_SURE.test(String(b.provider_property_id)))
    .map(b => String(b.provider_property_id))
    .filter(r => !gardees.includes(r))
  const exclues = [...gardees, ...archivesProteges]
  let desactivation = supabase.from('property_cleaning_providers')
    .update({ active: false })
    .eq('user_id', userId).eq('provider_id', prof.id)
  if (Array.isArray(refs)) {
    // Perimetre restreint : on ne touche QUE ses biens. `refs` vide -> aucune
    // desactivation, ce qui est le comportement sur (il ne gere aucun bien).
    desactivation = desactivation.in('property_id', refs.map(String))
  }
  if (exclues.length) desactivation = desactivation.not('property_id', 'in', `(${exclues.map(r => `"${r}"`).join(',')})`)
  const { error: errDes } = await desactivation
  if (errDes) {
    console.error('[menages] desactivation liaisons echec', errDes.message)
    return res.status(500).json({ error: 'Enregistrement impossible' })
  }

  // 2. Poser ou remettre les voulues.
  //
  // ⚠ `requires_ack` DOIT ETRE POSE A LA CREATION. Il vaut `true` par defaut en
  // base : sans cette ligne, une prestataire que l'hote vient de designer comme
  // referente ne portait plus rien d'office — ses menages lui etaient seulement
  // PROPOSES, et restaient sans personne si elle ne repondait pas. Le formulaire
  // n'a pas encore de reglage dedie (lot 3.5) : il traduit son choix
  // referente/suppleante, exactement comme la reprise de la migration
  // (`requires_ack = false where rang = 1`).
  //
  // ⚠ `requires_ack` ET `weekdays` VIENNENT DE L'ECRAN, ET DE LUI SEUL (lot 3.5).
  //
  // La regle du lot 3.3 — « le rang qui bouge retranche `requires_ack` » — est
  // RETIREE ICI. Elle n'existait que parce qu'aucun ecran n'exposait le reglage :
  // le rang servait d'intention par defaut. Maintenant que la fiche le regle
  // explicitement, la garder ferait DEUX writers de la meme colonne, dont un
  // implicite — c'est la faute exacte du double writer de `public_tokens`
  // (CLAUDE.md) : le rang aurait defait en silence un mode d'engagement choisi.
  //
  // Ce qui reste, c'est le repli sur l'EXISTANT quand l'appelant ne se prononce
  // pas (champ absent) : un ecran plus ancien, ou un appel partiel, ne doit pas
  // remettre a zero un reglage. A la CREATION seulement, faute de tout reglage,
  // le rang donne encore le defaut — un rang 1 est « d'office », comme la reprise
  // de la migration du 3.1.
  const { data: connues, error: errConnues } = await supabase
    .from('property_cleaning_providers')
    .select('property_id, rang, requires_ack, weekdays')
    .eq('user_id', userId).eq('provider_id', prof.id)
  if (errConnues) {
    console.error('[menages] lecture liaisons connues echec', errConnues.message)
    return res.status(503).json({ error: 'Service temporairement indisponible' })
  }
  const connue = new Map((connues || []).map(l => [String(l.property_id), l]))

  // L'engagement effectif : ce que l'ecran dit ; sinon ce qui existe ; sinon le
  // defaut du rang, et seulement a la creation.
  const ackVoulu = v => {
    if (v.requiresAck !== undefined) return v.requiresAck
    const l = connue.get(v.ref)
    return l ? l.requires_ack : v.rang !== 1
  }
  // Les jours : ce que l'ecran dit ; sinon ce qui existe ; sinon rien (= tous les
  // jours au sens du §12.1, et donc jamais sollicitee tant que rien n'est regle,
  // §12.9c).
  const joursVoulus = v => {
    if (v.jours !== undefined) return v.jours
    const l = connue.get(v.ref)
    return l ? l.weekdays : null
  }

  if (voulues.length) {
    const { error: errUp } = await supabase.from('property_cleaning_providers')
      .upsert(voulues.map(v => ({
        user_id: userId, property_id: v.ref, provider_id: prof.id,
        rang: v.rang, active: true,
        requires_ack: ackVoulu(v), weekdays: joursVoulus(v)
      })), { onConflict: 'user_id,property_id,provider_id' })
    if (errUp) {
      console.error('[menages] upsert liaisons echec', errUp.message)
      return res.status(500).json({ error: 'Enregistrement impossible' })
    }
  }

  // ⚠ AVERTISSEMENT, PAS BLOCAGE. Un bien qui n'a plus PERSONNE D'OFFICE verra
  // ses prochains menages naitre en simple proposition — ou non assignes si
  // personne ne repond : l'hote doit le savoir, mais c'est sa decision — le lui
  // refuser le laisserait sans issue le jour ou une prestataire s'en va.
  //
  // ⚠ LE CRITERE EST `requires_ack`, PLUS LE RANG (§12.3). Un bien dont le rang 1
  // doit confirmer n'a pas de porteuse d'office, et l'ancien test le declarait
  // pourtant couvert. La cle de reponse garde son nom (`sans_referent`) : c'est
  // le contrat de `apps/menages/prestataires.html`.
  const { data: apres } = await supabase.from('property_cleaning_providers')
    // `provider_id` sert au rattrapage immediat plus bas : c'est l'etat APRES
    // cette ecriture qui decide, pas ce que l'appelant vient d'envoyer.
    .select('property_id, provider_id, rang, requires_ack, weekdays')
    .eq('user_id', userId).eq('active', true)
  const avecReferent = new Set((apres || [])
    .filter(l => l.requires_ack === false).map(l => String(l.property_id)))
  // ⚠ L'avertissement reste DANS le perimetre de l'appelant : sinon la reponse
  // lui rend les references des biens qu'il n'a pas le droit de voir.
  const visibles = Array.isArray(refs)
    ? [...duCompte].filter(ref => refs.map(String).includes(ref))
    : [...duCompte]
  const sansReferent = visibles.filter(ref =>
    (apres || []).some(l => String(l.property_id) === ref) && !avecReferent.has(ref))

  // ⚠ RATTRAPAGE IMMEDIAT DES MENAGES A VENIR SANS PERSONNE.
  //
  // Le cron le fait deja a chaque cycle — mais jusqu'a cinq minutes plus tard,
  // et rien a l'ecran n'explique ce vide. Le premier test humain reel est tombe
  // exactement dedans : une referente venait d'etre posee sur un bien, son
  // planning etait vide, et il fallait deviner qu'il suffisait d'attendre.
  //
  // ⚠ SEULEMENT LES MENAGES A VENIR, ET SEULEMENT `unassigned` :
  //   - jamais le PASSE : reecrire l'histoire attribuerait a quelqu'un un
  //     travail qu'il n'a pas fait, et l'attribution des avis suit cette meme
  //     assignation. Le cron, lui, couvre sa fenetre — c'est son role de
  //     reconcilier, pas celui d'un geste d'interface ;
  //   - jamais `orphaned` : quelqu'un a refuse, c'est une decision humaine ;
  //   - jamais `assigned_by='manual'` : l'hote a tranche ;
  //   - jamais un menage deja assigne : ce serait defaire une offre en cours.
  //
  // ⚠ CHAQUE MENAGE EST DECIDE PAR LA GARDE DE SON JOUR (§12.1, lot 3.3). La
  // version precedente ecrivait LE MEME prestataire sur tous les menages a venir
  // du bien — le rang 1 — quelle que soit leur date : une attitree du week-end
  // heritait des menages du mardi, et une personne en conge des menages de son
  // absence. Deux ecrans donnaient alors deux reponses differentes a la meme
  // question.
  const rattrapage = await rattraperMenagesSansPersonne(userId, voulues.map(v => v.ref))
  if (rattrapage.erreur) console.error('[menages] rattrapage echec', rattrapage.erreur)

  // ⚠ CE QUE SA PAGE SERT SUIT CE QU'ON LUI CONFIE. Trois representations
  // portent « ses biens » (inventaire H.1) : les liaisons disent ce que le
  // MOTEUR peut lui attribuer, `public_tokens.property_ids` dit ce que sa PWA
  // SERT, et `profile_permissions.property_ids` est son droit. Confier un bien
  // sans toucher la premiere laissait un menage attribue INVISIBLE dans sa
  // page : le bien n'etait pas servi, donc la reservation non plus, donc
  // l'ecran ne montrait rien — et rien ne le laissait deviner.
  //
  // ⚠ UN SEUL WRITER, ET C'EST L'APP MENAGE. Le vecu de /settings est grave en
  // CLAUDE.md : un second writer de `public_tokens.property_ids` a ecrase en
  // silence les biens regles ici. Cette synchronisation est donc faite par le
  // SERVEUR de l'app menage, au meme endroit que les liaisons — et l'ecran V5
  // n'y touche pas.
  //
  // ⚠ LA SOURCE EST L'ETAT APRES ECRITURE, PAS CE QUE L'ECRAN A ENVOYE
  // (constat de la revue de ac28b1f). `voulues` ne contient que les biens du
  // PERIMETRE de l'appelant : un delegue limite au bien A, reglant une
  // prestataire liee a A, B et C, aurait ecrit `property_ids = ['A']` — alors
  // que la desactivation des liaisons, elle, est bornee et laisse B et C
  // ACTIFS. Sa page cessait alors de servir B et C : ses menages y
  // disparaissaient et ses « fait » etaient refuses, pendant que le moteur
  // continuait de les lui attribuer. C'est exactement le dommage que la borne
  // de perimetre existe pour empecher, par l'autre representation de
  // « ses biens ». `apres` est lu sans borne de perimetre : il dit les
  // liaisons REELLEMENT actives de cette personne, tous perimetres confondus.
  //
  // ⚠ UNE LISTE VIDE N'EST JAMAIS ECRITE : la convention de `property_ids` est
  // inversee — vide = AUCUNE RESTRICTION, donc TOUS les biens du compte.
  // L'ecrire en retirant le dernier bien OUVRIRAIT son acces au lieu de le
  // fermer. On garde alors le perimetre d'avant : elle voit des biens sans
  // menage a elle (le filtrage de sa page est par PERSONNE depuis le lot 2.5),
  // ce qui est inoffensif — et le retrait d'une personne passe par
  // « Retirer de l'equipe », qui supprime la ligne entiere.
  const siennesApres = (apres || []).filter(l => String(l.provider_id) === String(provider_id))
  if (prof.pwa_token && siennesApres.length) {
    const servis = [...new Set(siennesApres.map(l => String(l.property_id)))].sort()
    const { error: eTok } = await supabase.from('public_tokens')
      .update({ property_ids: servis })
      .eq('user_id', userId).eq('token', prof.pwa_token)
    // Best-effort, et il se DIT : sans cela, un menage attribue serait
    // invisible chez elle et l'hote n'aurait aucun moyen de le savoir.
    if (eTok) {
      console.error('[menages] liaisons : synchro du perimetre PWA echec', eTok.message)
      return res.status(200).json({ success: true, sans_referent: sansReferent,
                                    rattrapes: rattrapage.rattrapes, perimetre_pwa: false })
    }
  }

  return res.status(200).json({ success: true, sans_referent: sansReferent,
                                rattrapes: rattrapage.rattrapes })
}

// ─── Rattrapage immediat des menages sans personne (lot 3.3) ────────────────
//
// L'hote vient de lier une prestataire a des biens. Le cron ferait le meme
// travail au cycle suivant, mais jusqu'a cinq minutes plus tard, et rien a
// l'ecran n'expliquerait ce vide : le premier test humain reel est tombe
// exactement dedans.
//
// ⚠ MEME MOTEUR QUE LE CRON — `deciderParGarde`, par JOUR. Recopier ici une
// regle d'assignation, c'etait garantir qu'elle diverge : c'est ce qui s'est
// produit (« rang 1 = accepted » ecrit sur tous les menages a venir, quel que
// soit le jour).
//
// ⚠ UNE PANNE NE FAIT PAS ECHOUER L'ENREGISTREMENT DES LIAISONS. Elles sont
// deja ecrites ; le rattrapage est un confort, le cron repassera.
async function rattraperMenagesSansPersonne (userId, refs) {
  const bilan = { rattrapes: 0, erreur: null }
  const biens = [...new Set((refs || []).map(String))].filter(Boolean)
  if (!biens.length) return bilan
  const maintenant = Date.now()
  const aujourdhui = new Date(maintenant).toISOString().slice(0, 10)

  try {
    // ⚠ `assigned_by` NULL DOIT PASSER. Un menage cree sans aucune liaison porte
    // `assigned_by = null` : `.neq('assigned_by','manual')` l'aurait ECARTE (en
    // SQL, `null <> 'manual'` ne vaut pas vrai), c'est-a-dire exclu du rattrapage
    // precisement le cas que ce rattrapage existe pour traiter.
    const { data: menagesLus, error: errLire } = await supabase.from('menages')
      .select('id, user_id, property_id, booking_id, departure_date')
      .eq('user_id', userId).in('property_id', biens)
      .eq('status', 'unassigned').is('provider_id', null).is('proposee_a', null)
      .or('assigned_by.is.null,assigned_by.neq.manual')
      .gte('departure_date', aujourdhui)
      .order('departure_date', { ascending: true })
      .limit(500)
    if (errLire) { bilan.erreur = errLire.message; return bilan }
    // ⚠ JAMAIS UN MENAGE DE L'HOTE (spec menage-sans-reservation §3.5) : le
    // rattraper, c'est le faire proposer par le moteur alors que l'hote a
    // choisi la personne. Aucun geste ne le laisse `unassigned` aujourd'hui ;
    // cette garde ne depend pas de ce fait.
    const menages = menageHote.sansMenagesDeLHote(menagesLus)
    if (!menages.length) return bilan

    const liaisonsParBien = await chargerLiaisons(supabase, menages.map(m => ({
      userId, propertyId: m.property_id
    })))
    const dispos = await chargerDisponibilites(supabase, [userId], {
      du: menages[0].departure_date, au: menages[menages.length - 1].departure_date
    })

    // Groupe par destination ET par echeance : deux departs de dates
    // differentes ne partagent pas la meme echeance de proposition.
    const groupes = new Map()
    for (const m of menages) {
      const bien = {
        userId, propertyId: String(m.property_id),
        liaisons: liaisonsParBien.get(`${userId}|${String(m.property_id)}`) || [],
        regles: dispos.regles, exceptions: dispos.exceptions, conges: dispos.conges
      }
      const choix = deciderParGarde(bien, m.departure_date, { maintenant })
      // ⚠ LE TOUR ENTIER (spec proposition-par-rang) : toutes les candidates du
      // plus petit rang, avec une echeance qui partage le temps restant entre
      // les rangs a venir.
      // ⚠ UNE ECHEANCE NULLE VEUT DIRE « PAS DE PROPOSITION » (jour de depart
      // fini, `echeanceOffre`) : le tour tombe, comme dans `colonnesAssignation`.
      // Garde l'invariant « tour non vide => echeance » (`menages_offre_datee`).
      const echeanceBrute = (choix.proposees || []).length
        ? echeanceOffre(m.departure_date, maintenant, choix.rangsRestants) : null
      const tour = echeanceBrute ? (choix.proposees || []) : []
      if (!choix.providerId && !tour.length) continue
      const echeance = tour.length ? echeanceBrute : null
      const k = `${choix.providerId}|${JSON.stringify(tour)}|${echeance}`
      // Le choix garde le tour EFFECTIF : c'est lui que l'ecriture et l'avis
      // relisent plus bas, jamais le tour brut du moteur.
      if (!groupes.has(k)) groupes.set(k, { choix: { ...choix, proposees: tour }, echeance, menages: [] })
      groupes.get(k).menages.push(m)
    }

    const journal = []
    const aNotifier = []
    for (const { choix, echeance, menages: lot } of groupes.values()) {
      const iso = new Date(maintenant).toISOString()
      const { data: maj, error: errRat } = await supabase.from('menages')
        .update({
          provider_id: choix.providerId,
          proposee_a: (choix.proposees || []).length ? choix.proposees : null,
          offered_to: null,
          offer_expires_at: (choix.proposees || []).length ? echeance : null,
          status: choix.providerId ? 'accepted' : ((choix.proposees || []).length ? 'offered' : 'unassigned'),
          assigned_by: 'auto',
          assignment_reason: choix.raison,
          assignment_mode: 'garde',
          accepted_at: choix.providerId ? iso : null,
          offered_at: (choix.proposees || []).length ? iso : null,
          updated_at: iso
        })
        // ⚠ Les memes conditions que la lecture, POSEES DANS L'UPDATE : entre les
        // deux, le cron a pu assigner ces menages. Zero ligne = il a ete plus
        // rapide, et c'est un resultat normal.
        .in('id', lot.map(m => m.id))
        .eq('status', 'unassigned').is('provider_id', null).is('proposee_a', null)
        // ⚠ `property_id` EST RELU. Le groupe est indexe par (destination,
        // echeance) et PAS par bien : deux biens differents tombent dans le meme
        // groupe des que la meme personne est retenue avec la meme echeance —
        // le cas nominal quand l'hote lie une prestataire a plusieurs biens d'un
        // coup. Notifier avec le bien du PREMIER menage du lot annoncait
        // « Appartement A » pour un menage de l'Appartement B, et comptait le SMS
        // sur le mauvais bien.
        .select('id, user_id, property_id, departure_date')
      if (errRat) { bilan.erreur = errRat.message; continue }
      bilan.rattrapes += (maj || []).length
      for (const m of (maj || [])) {
        const tour = choix.proposees || []
        for (const qui of (tour.length ? tour : [choix.providerId])) {
          journal.push({
            user_id: m.user_id, menage_id: m.id,
            event: tour.length ? 'offered' : 'assigned',
            to_provider_id: qui, actor: 'host',
            reason: 'Prestataire liee au bien : menages a venir rattrapes, garde du jour.'
          })
        }
        for (const qui of tour) {
          aNotifier.push({ providerId: qui, propertyId: m.property_id,
                           departureDate: m.departure_date, expireLe: echeance })
        }
      }
    }
    if (journal.length) await supabase.from('menage_assignment_log').insert(journal)

    // ⚠ UNE PROPOSITION MUETTE EXPIRE SANS QUE PERSONNE NE SACHE QU'ON LUI A
    // DEMANDE QUELQUE CHOSE. Le cron ne repassera pas dessus — l'offre y est
    // deja posee — donc c'est ici ou nulle part. Best-effort et PLAFONNE : la
    // fenetre de proposition borne deja la source, ce plafond protege la cle
    // Brevo de l'hote d'un geste qui toucherait beaucoup de biens d'un coup.
    const MAX_NOTIFS = 10
    for (const n of aNotifier.slice(0, MAX_NOTIFS)) {
      try {
        const { data: bien } = await supabase.from('properties')
          .select('name').eq('user_id', userId)
          .eq('provider_property_id', String(n.propertyId)).maybeSingle()
        const base = adressePublique()
        await notifierProposition({
          userId, providerId: n.providerId, propertyName: bien && bien.name,
          propertyId: String(n.propertyId), departureDate: n.departureDate,
          expireLe: n.expireLe, lien: `${base}/apps/menages/public`
        })
      } catch (e) { console.error('[menages] notification proposition echec', e.message) }
    }
  } catch (e) {
    bilan.erreur = e.message
  }
  return bilan
}
