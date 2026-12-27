// ⚠️ DOC : comportement documenté dans docs/kb/synchronisation.md — si tu modifies/ajoutes/supprimes une fonctionnalité ici, mets à jour ce kb (MÊME COMMIT).
// api/calendar.js
// Gestion du calendrier tarifaire (source de verite : Supabase ; miroir : channel manager)
// GET  ?property_ids=a,b,c&start=YYYY-MM-DD&end=YYYY-MM-DD
//        -> inventory (calendar_inventory) + reservations (bookings) pour la plage
// POST { action:'save', property_id, segments:[ { params..., date_from, date_to, days:[...] } ] }
//        -> upsert Supabase PUIS push channel manager (ARI). Synchrone.

const { lirePourReservation } = require('../lib/provenance')
const { createClient } = require('@supabase/supabase-js')
const { canPushRates, RATE_PUSH_BLOCKED, estRelieAuCanal, CHANNEL_NOT_CONNECTED } = require('../lib/rate-sync')
const { ecrireCalendrier, expandDays } = require('../lib/calendrier-writer')
const { fermeturesDesBiens, fermeturesDuBien, nuitsFermees, creerFermeture, modifierFermeture, supprimerFermeture } = require('../lib/fermetures')
const { pilotParYield, refusEcritureTarifaire, datesTarifees } = require('../lib/pilote-tarifaire')
const { poserPrixHote, annulerPose, retirerPrixHote } = require('../lib/prix-hote')

// ⚠ LA COLONNE DU LOT 4.5 NE DOIT PAS POUVOIR TUER LE CALENDRIER — releve en
// review. `pilote_tarifaire` est desormais dans les deux selects de biens. Si
// le code arrive sur Vercel AVANT que la migration soit appliquee, PostgREST
// fait echouer le SELECT ENTIER : plus de lecture, plus d'affichage, tout
// l'ecran tombe — et pas seulement l'ecriture qu'on voulait garder.
//
// L'ordre correct reste « migration d'abord, deploiement ensuite ». Mais un
// ordre est un geste humain, et un geste s'oublie : le repli relit sans la
// colonne. `piloteDuBien` rend alors 'calendrier' (son defaut), donc le
// calendrier fonctionne exactement comme avant le lot.
const COLS_BIEN = 'id, name, user_id, provider, capacity, base_price, prix_minimum, included_guests, extra_guest_fee, currency, provider_property_id, provider_room_type_id, provider_rate_plan_id, rate_sync_mode, pilote_tarifaire, inventory_units, orphan_autofix, orphan_price_enabled, orphan_price_mode, orphan_price_unit, orphan_price_value, last_fullsync_at'
const COLONNE_PILOTE = 'pilote_tarifaire, '
const sansPilote = cols => cols.replace(COLONNE_PILOTE, '')
const colonneAbsente = err =>
  !!err && /pilote_tarifaire/.test(String(err.message || ''))
function journaliserRepli (ou) {
  console.error(`[calendar] ${ou} : colonne pilote_tarifaire ABSENTE — `
    + 'migration 2026-09-18-pilote-tarifaire.sql non appliquee. '
    + 'Lecture repliee, le pilote est lu « calendrier » pour tous les biens.')
}

const { readStatus, colonneRawAbsente } = require('../lib/bookings-snapshot')
// Regles du prix et de la date de vente : LE module du moteur, jamais une
// seconde implementation (docs/kb/prix-voyageur.md — amount Airbnb est un
// net hote, la reconstruction passe par meta.amount_type).
const { prixVoyageur, dateDeVente } = require('../lib/yield/eclatement')
const { taxeSejourDe } = require('../lib/taxe-sejour/lecture')
// La facture du voyageur sur la fiche (etape 2b) : lecture et etat, UNE regle
// avec l'endpoint des gestes (api/factures-voyageur.js).
const FV = require('../lib/factures-voyageur')
const { lireTentativeCarte, carteDeLaFiche } = require('../lib/bons-cadeaux/fiche')

// Le detail par nuit TEL QUE LE CANAL LE SERT (Channex : rooms[].days en
// objet date -> montant, ou rooms[].meta.days_breakdown en tableau). Beds24
// ne le fournit pas — on rend null et la fiche LE DIT, plutot que d'inventer
// une repartition (l'uniforme est une regle du MOTEUR : eclatement-yield.md).
function prixParNuitDuRaw (raw) {
  const parDate = {}
  for (const ro of (raw && raw.rooms) || []) {
    if (!ro || !ro.days || typeof ro.days !== 'object' || Array.isArray(ro.days)) continue
    for (const [date, montant] of Object.entries(ro.days)) {
      const d = typeof date === 'string' ? date.slice(0, 10) : null
      const m = Number(montant)
      if (!d || !Number.isFinite(m)) continue
      parDate[d] = (parDate[d] || 0) + m
    }
  }
  const dates = Object.keys(parDate).sort()
  if (!dates.length) return null
  return dates.map(d => ({ date: d, montant: Math.round(parDate[d] * 100) / 100 }))
}
const { requirePermission, verifierSession, UUID_RE, REF_SURE_RE } = require('../lib/require-permission')
const { peutLire, peutEcrire } = require('../lib/permissions')

const { surveillerReponse } = require('../lib/reponse-partenaire')
const supabase = createClient(
  process.env.SUPABASE_URL,
  process.env.SUPABASE_SERVICE_KEY
)

const CHANNEL_API = process.env.CHANNEL_BASE_URL
const CHANNEL_KEY = process.env.CHANNEL_API_KEY

// Formatage YYYY-MM-DD en composantes LOCALES (jamais via toISOString/UTC).
// Evite le decalage d'un jour si le code tourne hors UTC (dev Mac/WSL GMT+2).
// `toLocalISO`, `expandDays`, la poussee ARI et le cœur d'ecriture vivent
// desormais dans lib/calendrier-writer.js : un writer, deux portes (lot 4.6.1).
async function channelCall(method, path, body, _attempt = 0) {
  const res = await fetch(`${CHANNEL_API}${path}`, {
    method,
    headers: { 'user-api-key': CHANNEL_KEY, 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined
  })
  if ((res.status === 429 || res.status >= 500) && _attempt < 4) {
    const retryAfter = parseInt(res.headers.get('retry-after') || '0', 10)
    const waitMs = retryAfter > 0 ? retryAfter * 1000 : Math.min(1000 * Math.pow(2, _attempt), 8000)
    await new Promise(r => setTimeout(r, waitMs))
    return channelCall(method, path, body, _attempt + 1)
  }
  const text = await res.text()
  let json
  try { json = JSON.parse(text) } catch { json = { raw: text } }
  // ⚠ OBSERVATION SEULE (etape 1 du chantier « 200 sans JSON »). Un 2xx
  // dont le corps n'est pas exploitable est NOTE et sonne, et c'est tout :
  // la valeur rendue ci-dessous ne change pas d'un caractere. Les chemins
  // qui en tirent une conclusion destructrice se corrigent ensuite, un par
  // un. docs/kb/reponse-200-sans-json.md.
  await surveillerReponse({ fichier: 'api/calendar.js', methode: method, chemin: path,
                            statut: res.status, texte: text })
  return { ok: res.ok, status: res.status, json }
}


// Plafond de la liste `property_ids`. Elle vient du client et n'en avait aucun :
// chaque identifiant coutait alors une verification de droits complete, et une
// liste forgee suffisait a faire expirer la fonction. La resolution se fait
// desormais en deux requetes quel qu'en soit le nombre — le plafond ne borne plus
// que la taille du `.in()`, d'ou une valeur large : aucun hote reel ne doit s'y
// heurter.
const MAX_BIENS = 200

module.exports = async function handler(req, res) {
  // ⚠ SESSION VERIFIEE ICI, INCONDITIONNELLEMENT. Se reposer sur la garde des
  // biens ne suffisait pas : quand aucun identifiant ne se resolvait, la garde
  // n'etait jamais atteinte et la requete repondait 200 avec un jeton invalide —
  // deux SELECT properties partaient en service key au passage, et la difference
  // entre 200 et 401 revelait l'existence d'un bien. Le userId est ensuite
  // repasse aux gardes, qui ne refont pas d'appel Auth.
  const userId = await verifierSession(req, res)
  if (!userId) return

  // Helper : charge les biens et verifie l'ownership.
  //
  // ⚠ CET ENDPOINT ECRIT DES PRIX ET DES DISPONIBILITES VERS LES OTA. Une erreur
  // de perimetre n'y coute pas une fuite de lecture mais des reservations : un
  // tarif ou une fermeture pousses sur le bien d'un autre compte.
  // Chaque bien demande passe donc par la garde, un par un — `property_ids` est
  // une LISTE fournie par le client, et il suffirait d'un identifiant etranger
  // glisse dans la liste pour que loadOwnedProperties le rejette silencieusement
  // (il filtre) sans que l'appelant soit refuse.
  async function loadOwnedProperties(uuids, compte) {
    const { data, error } = await supabase
      .from('properties')
      // ⚠ `user_id` EST OBLIGATOIRE, ET SON ABSENCE A COUTE TRES CHER.
      // `nuitsOccupees` l'exige (`provider_property_id` n'a pas d'unicite
      // globale) et LEVE sans lui. Comme l'appel est dans un `try`, l'exception
      // etait rattrapee par le repli « impossible de verifier les nuits deja
      // vendues » : TOUTES les ouvertures etaient retirees de la poussee, a
      // CHAQUE enregistrement du calendrier. Les tarifs partaient, les
      // disponibilites non.
      // C'est trait pour trait l'incident du 11 septembre 2026 — « 69 dates
      // tarifees mais invendables » — dont on avait ajoute les avertissements
      // sans jamais trouver la cause. Mesure du 12 septembre : HTTP 0 sur
      // availability, « 1 ouverture(s) non poussee(s) », sur un appel normal.
      .select(COLS_BIEN)
      .eq('user_id', compte)
      .in('id', uuids)
    if (error && colonneAbsente(error)) {
      journaliserRepli('loadOwnedProperties')
      const repli = await supabase.from('properties')
        .select(sansPilote(COLS_BIEN)).eq('user_id', compte).in('id', uuids)
      if (repli.error) throw new Error('Erreur lecture biens')
      return repli.data || []
    }
    if (error) throw new Error('Erreur lecture biens')
    return data || []
  }

  // Resout une LISTE d'identifiants (UUID ou provider_property_id) en DEUX
  // requetes au plus. Les inconnus sont ignores : un bien supprime encore
  // present dans la liste d'un client ne doit pas faire echouer le calendrier
  // entier — seul un bien EXISTANT mais etranger est un refus.
  async function resoudreListe(ids) {
    // ⚠ Un provider_property_id Channex EST un UUID. Une valeur au format UUID
    // doit donc etre cherchee dans LES DEUX colonnes, exactement comme le fait
    // resoudreBien : ne l'interroger que contre `id` rendait le calendrier blanc
    // (200, liste vide) pour un bien channel designe par sa reference canal,
    // alors que le POST sur le meme identifiant fonctionnait.
    const uuids = ids.filter(v => UUID_RE.test(v))
    const refs  = ids.filter(v => REF_SURE_RE.test(v))   // REF_SURE_RE accepte deja les UUID
    const COLS = 'id, name, user_id, provider, capacity, base_price, prix_minimum, included_guests, extra_guest_fee, currency, provider_property_id, provider_room_type_id, provider_rate_plan_id, rate_sync_mode, pilote_tarifaire, inventory_units, orphan_autofix, orphan_price_enabled, orphan_price_mode, orphan_price_unit, orphan_price_value, last_fullsync_at'
    const paquets = []
    if (uuids.length) paquets.push(supabase.from('properties').select(COLS).in('id', uuids))
    if (refs.length)  paquets.push(supabase.from('properties').select(COLS).in('provider_property_id', refs))
    let res2 = await Promise.all(paquets)
    if (res2.some(r => colonneAbsente(r.error))) {
      journaliserRepli('resoudreListe')
      const sans = []
      if (uuids.length) sans.push(supabase.from('properties').select(sansPilote(COLS)).in('id', uuids))
      if (refs.length)  sans.push(supabase.from('properties').select(sansPilote(COLS)).in('provider_property_id', refs))
      res2 = await Promise.all(sans)
    }
    const vus = new Set()
    const out = []
    for (const r of res2) {
      if (r.error) throw new Error('Erreur lecture biens')
      for (const b of (r.data || [])) { if (!vus.has(b.id)) { vus.add(b.id); out.push(b) } }
    }
    return out
  }

  // Verifie les droits sur CHAQUE bien demande et renvoie les biens RESOLUS.
  // Renvoie null si l'un d'eux est refuse — la garde a alors deja repondu.
  //
  // ⚠ UNE SEULE garde complete, puis evaluation en memoire. Une garde par
  // identifiant paraissait plus sure et etait en fait un deni de service : chaque
  // appel refait auth.getUser + properties + profiles + profile_permissions, et
  // `property_ids` est une liste client. Le contexte de droits, lui, est le meme
  // pour tous les biens d'un compte — il n'y a rien a regagner a le recharger.
  //
  // ⚠ Les identifiants resolus sont ensuite les SEULS utilises : la valeur
  // client ne doit jamais atteindre un `.eq('id', ...)`, `properties.id` etant
  // de type uuid (un propId Beds24 y fait echouer la requete entiere, pas
  // renvoyer zero ligne — c'est la regression SMS deja vecue).
  async function gardeSurBiens(ids, niveau) {
    if (ids.length > MAX_BIENS) {
      res.status(400).json({ error: `Trop de biens demandés (max ${MAX_BIENS})` })
      return null
    }
    const biens = await resoudreListe(ids)
    // Aucun identifiant connu : rien a renvoyer, donc rien a proteger. La session
    // est deja verifiee plus haut ; inutile de charger un profil pour repondre
    // une liste vide.
    if (!biens.length) return { biens: [], compte: null, titulaire: false }

    const g = await requirePermission(req, res, {
      domaine: 'reservations', niveau, bien: biens[0].id, bienRequis: true, userId
    })
    if (!g.ok) return null

    for (const b of biens.slice(1)) {
      // Une requete ne porte que sur UN compte : un melange signale une tentative
      // de faire passer le bien d'un autre compte dans la liste.
      const cible = { id: b.id, ref: b.provider_property_id }
      const ok = String(b.user_id) === String(g.accountUserId) &&
                 (niveau === 'write' ? peutEcrire(g.contexte, 'reservations', cible)
                                     : peutLire(g.contexte, 'reservations', cible))
      if (!ok) {
        console.log('[calendar] refus : bien hors du compte ou du perimetre dans property_ids')
        res.status(403).json({ error: 'Droits insuffisants' })
        return null
      }
    }
    // `contexte` : les droits de l'appelant, pour qu'un chemin évalue un AUTRE
    // domaine sur un bien précis sans recharger le profil (la facture de la
    // fiche, étape 2b : `reservations` et `messages` en écriture).
    return { biens, compte: g.accountUserId, titulaire: g.userId === g.accountUserId, contexte: g.contexte }
  }

  // ===== GET : inventory + reservations =====
  if (req.method === 'GET') {
    const idsRaw = req.query.property_ids || ''
    const ids = idsRaw.split(',').map(s => s.trim()).filter(Boolean)
    const start = req.query.start
    const end = req.query.end
    if (!ids.length || !start || !end) {
      return res.status(400).json({ error: 'property_ids, start et end requis' })
    }

    // Droits en LECTURE sur chacun des biens demandes.
    const gardeGet = await gardeSurBiens(ids, 'read')
    if (!gardeGet) return

    const owned = gardeGet.biens
    const ownedIds = owned.map(p => p.id)
    if (!ownedIds.length && !req.query.booking) return res.status(200).json({ properties: [], inventory: {}, bookings: {} })

    // ===== Detail d'UNE reservation (fiche) =====
    // Coordonnees, date de vente, prix par nuit et decomposition du total :
    // JAMAIS dans le listing (minimisation — « un booleen, pas l'adresse »,
    // cf. plus bas), seulement ici, pour UN booking_id, sous la meme garde.
    if (req.query.booking) {
      const provDe = {}
      owned.forEach(p => { if (p.provider_property_id != null) provDe[String(p.provider_property_id)] = p.provider })
      const provIdsB = Object.keys(provDe)
      if (!provIdsB.length) return res.status(404).json({ error: 'Reservation introuvable' })
      const t0Detail = Date.now()
      // ⚠ COMPTEUR PLANCHER : la session et les lectures de ce chemin ; la
      // resolution des biens et la garde des droits ne sont pas comptees.
      let requetesDetail = 1
      // La FACTURE du voyageur (etape 2b) : sa demande active et ses derniers
      // liens, lues EN PARALLELE de la reservation — aucun appel de plus ne
      // part du navigateur (spec-facture-voyageur §9.1). Bornee au compte que
      // la garde vient de designer et a la reservation ; la demande suit le
      // LOGEMENT DU SEJOUR (P2 septies) : les droits sont ceux du bien de la
      // reservation. Une panne ne fait pas tomber la fiche : elle rend
      // « indisponible », jamais « aucune demande ».
      requetesDetail++
      const factureLue = FV.lireDemandeDeLaFiche(gardeGet.compte, String(req.query.booking), { db: supabase })
        .catch(e => { console.error('[calendar] lecture facture', e.message); return { ok: false } })
      // La CARTE CADEAU d'une vente du moteur (dette 179, spec bons cadeaux
      // §17.6) : la tentative est lue EN PARALLELE, bornee au compte et aux
      // biens de la garde, et seulement si elle porte une carte. Ne leve pas.
      requetesDetail++
      const carteLue = lireTentativeCarte(supabase, { compte: gardeGet.compte, bookingId: String(req.query.booking), biens: ownedIds })
      // La PROVENANCE d'une vente du moteur (lot du 27 decembre 2026) : lue EN
      // PARALLELE, bornee au compte et aux biens de la garde. Ne leve pas ; une
      // panne rend « indisponible », jamais « Direct / inconnu ».
      requetesDetail++
      const provenanceLue = lirePourReservation(supabase, { compte: gardeGet.compte, bookingId: String(req.query.booking), biens: ownedIds })
      const lireDetail = (avecRaw) => supabase
        .from('bookings_snapshot')
        .select('booking_id, property_id, snapshot' + (avecRaw ? ', raw' : ''))
        .eq('user_id', gardeGet.compte)
        .eq('booking_id', String(req.query.booking))
        .in('property_id', provIdsB)
        .order('property_id', { ascending: true })
        .order('updated_at', { ascending: false })
        .limit(1)
      requetesDetail++
      let { data: rows, error: errD } = await lireDetail(true)
      // Meme repli que le listing : la colonne raw peut manquer (migration,
      // cache de schema) — la fiche rend alors ce que le snapshot porte.
      if (errD && colonneRawAbsente(errD)) { requetesDetail++; ({ data: rows, error: errD } = await lireDetail(false)) }
      if (errD) {
        console.error('[calendar] lecture detail reservation', errD.message)
        return res.status(500).json({ error: 'Erreur lecture reservation' })
      }
      const ligne = rows && rows[0]
      if (!ligne) return res.status(404).json({ error: 'Reservation introuvable' })
      const s = ligne.snapshot || {}
      const raw = ligne.raw || null
      const provider = provDe[String(ligne.property_id)] || null
      // prixVoyageur rend la valeur HORS taxe de sejour et la taxe qu'il en a
      // sortie : le total PAYE se recompose (valeur + taxe) — prixTaxeComprise
      // n'est pas exporte et lib/yield ne se modifie pas sans go.
      const pv = prixVoyageur(s, raw, provider)
      // La taxe de sejour TELLE QUE LE MODULE LA LIT (lib/taxe-sejour) : elle
      // peut etre incluse dans le prix, collectee EN SUS par la plateforme
      // (Airbnb la transmet dans le message brut), ou non transmise.
      const annulee = readStatus(s, provider) === 'cancelled'
      const ts = annulee ? null : taxeSejourDe(s, raw, provider)
      // Les « frais Airbnb » transmis par le canal = la retenue hote (Host
      // Fee), soit total recompose MOINS raw.amount — le MEME operande que
      // prixVoyageur (snapshot.amount peut porter une autre revision). Le
      // frais de SERVICE voyageur d'Airbnb n'est transmis par aucun canal —
      // on ne l'invente pas. Rien de tout ca sur une annulee.
      const canalFiche = String(s.source || (raw && raw.ota_name) || '').trim().toLowerCase()
      const netCanal = raw && Number(raw.amount) > 0 ? Number(raw.amount) : null
      const fraisCanal = (!annulee && canalFiche === 'airbnb' && pv.valeur != null && netCanal != null && pv.valeur > netCanal)
        ? Math.round((pv.valeur - netCanal) * 100) / 100 : null
      // Les droits sur le bien de CETTE reservation : un membre en lecture ne
      // recoit que l'etat (P2) — c'est etatPourLaFiche qui omet, pas l'ecran.
      const lue = await factureLue
      const bienFiche = owned.find(p => String(p.provider_property_id) === String(ligne.property_id)) || null
      const cibleFiche = bienFiche ? { id: bienFiche.id, ref: bienFiche.provider_property_id } : null
      const facture = !lue || !lue.ok || !cibleFiche
        ? { indisponible: true }
        : FV.etatPourLaFiche(lue.demande, {
          ecritureResa: peutEcrire(gardeGet.contexte, 'reservations', cibleFiche),
          ecritureMessages: peutEcrire(gardeGet.contexte, 'messages', cibleFiche),
          provider, snapshot: s, bookingId: ligne.booking_id
        })
      // La part carte, la part bancaire, la fin du code (titulaire seul) et
      // l'etat du recredit. Toute fiche paie la lecture de la tentative (plus
      // haut, en parallele) ; les lectures qui suivent ne partent que pour une
      // vente payee par carte.
      const carte = await carteDeLaFiche(supabase, {
        compte: gardeGet.compte, bookingId: ligne.booking_id, bienId: bienFiche ? bienFiche.id : null,
        propertyRef: ligne.property_id, annulee, titulaire: gardeGet.titulaire, lue: await carteLue, snapshot: s, raw
      })
      requetesDetail += carte.requetes
      res.setHeader('Server-Timing',
        `db;desc="${requetesDetail} req (plancher : biens et droits non comptes)";dur=${Date.now() - t0Detail}`)
      return res.status(200).json({
        booking_id: String(ligne.booking_id),
        guestEmail: gardeGet.titulaire ? (s.guestEmail || null) : null,
        guestPhone: gardeGet.titulaire ? (s.guestPhone || null) : null,
        vendueLe: dateDeVente(s, raw, provider),
        totalVoyageur: pv.valeur != null
          ? { valeur: Math.round((pv.valeur + (pv.taxe_sejour || 0)) * 100) / 100, source: pv.source }
          : { valeur: null, raison: pv.raison || null },
        taxeSejour: pv.taxe_sejour != null && pv.taxe_sejour > 0 ? pv.taxe_sejour : null,
        taxeSejourInfo: ts ? {
          montant: ts.montant_cents != null ? ts.montant_cents / 100 : null,
          collecteur: ts.collecteur || null,
          incluse: ts.inclus_dans_prix === true
        } : null,
        fraisCanal,
        prixParNuit: prixParNuitDuRaw(raw),
        factures: (() => {
          const l = (((raw && raw.invoiceItems) || [])
            .filter(i => i && i.type === 'charge')
            .map(i => ({ libelle: String(i.description || ''), montant: Number(i.lineTotal) || 0 }))
            .filter(f => f.libelle || f.montant)).slice(0, 50)
          return l.length ? l : null
        })(),
        currency: s.currency || null,
        facture,
        carteCadeau: carte.carteCadeau,
        provenance: await (async () => {
          const p = await provenanceLue
          if (!p.ok) return { etat: 'indisponible' }
          return p.trouvee ? { etat: 'connue', libelle: p.libelle } : null
        })()
      })
    }

    // inventory
    // ⚠ LECTURE PAGINEE. INCIDENT DU 7 SEPTEMBRE 2026, second foyer.
    // Cette lecture est bornee par les dates, mais ca ne suffit pas : l'ecran
    // propose une periode « 1 an » (360 jours) et la selection de plusieurs
    // biens. Trois biens sur un an font 1080 lignes, et PostgREST en rend 1000
    // SANS ERREUR — sans `order by`, un sous-ensemble ARBITRAIRE.
    //
    // La consequence est pire que sur les reservations : une date absente de
    // `inventory` est rendue par shared/calendar-core.js comme `avail: 'open'`,
    // `stopSell: 'open'` et `rate = base`. Une nuit que l'hote a explicitement
    // fermee s'affiche donc OUVERTE, au prix de base — exactement la
    // surreservation que la garde d'a cote dit exister pour empecher.
    let invRows = []
    {
      const PAGE = 1000
      for (let de = 0; ; de += PAGE) {
        const { data, error } = await supabase
          .from('calendar_inventory')
          .select('property_id, date, rate, avail, stop_sell, min_stay_arrival, min_stay_through, max_stay, cta, ctd')
          .in('property_id', ownedIds)
          .gte('date', start)
          .lte('date', end)
          // L'ordre rend la pagination DETERMINISTE : sans lui, deux pages
          // peuvent se recouvrir et en oublier une troisieme.
          .order('property_id', { ascending: true })
          .order('date', { ascending: true })
          .range(de, de + PAGE - 1)
        if (error) {
          console.error('[calendar] inventory select error', error.message)
          return res.status(500).json({ error: 'Erreur lecture inventory' })
        }
        invRows = invRows.concat(data || [])
        if (!data || data.length < PAGE) break
      }
    }
    // structure : { property_id: { 'YYYY-MM-DD': {rate,...} } }
    const inventory = {}
    ownedIds.forEach(id => { inventory[id] = {} })
    ;(invRows || []).forEach(r => {
      inventory[r.property_id][r.date] = {
        rate: r.rate, avail: r.avail, stop_sell: r.stop_sell,
        min_stay_arrival: r.min_stay_arrival, min_stay_through: r.min_stay_through,
        max_stay: r.max_stay, cta: r.cta, ctd: r.ctd
      }
    })

    // reservations (table bookings_snapshot ; donnees dans snapshot jsonb, property_id = provider_property_id text)
    const bookings = {}
    ownedIds.forEach(id => { bookings[id] = [] })
    // map provider_property_id (text) -> id Supabase (uuid)
    const provToId = {}
    // provider du bien : defaut de lecture du statut pour les lignes anterieures
    // a l'unification (statut brut, sans champ provider dans le snapshot).
    const provToProvider = {}
    owned.forEach(p => {
      if (p.provider_property_id == null) return
      provToId[String(p.provider_property_id)] = p.id
      provToProvider[String(p.provider_property_id)] = p.provider
    })
    const provIds = Object.keys(provToId)
    if (provIds.length) {
      try {
        // ⚠ LE FILTRE DE FENETRE EST DANS LA REQUETE. INCIDENT DU 7 SEPTEMBRE 2026.
        // Cette lecture ne filtrait que par compte et par bien, et la fenetre
        // etait appliquee en JavaScript plus bas (`checkout < start || checkin > end`).
        // PostgREST plafonne un rendu a 1000 lignes : au-dela il en rend 1000
        // SANS ERREUR. Mesure du jour sur le compte fondateur : 1418 lignes
        // correspondantes, 1000 rendues, et les PLUS RECENTES absentes.
        //
        // La garde `snapErr` juste en dessous protege contre une lecture qui
        // ECHOUE. Elle ne protege pas contre une lecture qui REUSSIT tronquee —
        // laquelle produit exactement ce que son commentaire redoute : des nuits
        // vendues affichees libres, donc une surreservation, et sans le moindre
        // signal.
        //
        // Condition de chevauchement, identique a celle appliquee plus bas :
        // le sejour touche la fenetre si depart >= start ET arrivee <= end.
        // Meme forme que lib/cron-overbooking.js.
        // `metaSource` : la SOUS-origine, extraite de `raw` par chemin JSON (et
        // non la colonne entiere — le payload provider integral sur toute une
        // fenetre serait un transfert inutile). Elle distingue une saisie de
        // l'hote (`hotesmart-manual`) d'une vente du moteur public
        // (`hotesmart-engine`), toutes deux `ota_name: "Offline"` : sans elle,
        // la fiche proposerait de modifier un sejour deja PAYE par un voyageur.
        const lireReservations = (avecMeta) => supabase
          .from('bookings_snapshot')
          .select('booking_id, property_id, snapshot' + (avecMeta ? ', metaSource:raw->meta->>source' : ''))
          .eq('user_id', gardeGet.compte)
          .in('property_id', provIds)
          .gte('snapshot->>departure', start)
          .lte('snapshot->>arrival', end)

        let { data: snapRows, error: snapErr } = await lireReservations(true)

        // ⚠ LA COLONNE `raw` PEUT MANQUER — migration pas encore appliquee, ou
        // cache de schema PostgREST pas encore recharge apres l'avoir ete
        // (`colonneRawAbsente`, cf. lib/bookings-snapshot.js, qui defend deja ce
        // cas a l'ecriture). Sans ce repli, un hoquet de cache de schema faisait
        // echouer TOUTE la lecture des reservations : calendrier a 500, alors
        // que seul un confort d'interface depend de cette colonne. On relit donc
        // sans elle — la fiche retombe sur la garde SERVEUR (409
        // `reservation_moteur`), qui est de toute facon la seule qui compte.
        if (snapErr && colonneRawAbsente(snapErr)) {
          console.error('[calendar] colonne raw absente, lecture sans sous-origine — migration a appliquer')
          ;({ data: snapRows, error: snapErr } = await lireReservations(false))
        }

        // ⚠ Une erreur ici ne peut PAS etre avalee : sans reservations, le
        // calendrier s'affiche entierement LIBRE, et une simple panne transitoire
        // devient une surreservation. On echoue bruyamment.
        if (snapErr) {
          console.error('[calendar] lecture bookings_snapshot', snapErr.message)
          return res.status(500).json({ error: 'Erreur lecture reservations' })
        }
        if (snapRows) {
          snapRows.forEach(row => {
            const id = provToId[String(row.property_id)]
            if (!id) return
            const s = row.snapshot || {}
            const checkin = s.arrival || s.checkin || s.from || null
            const checkout = s.departure || s.checkout || s.to || null
            if (!checkin || !checkout) return
            // ne garder que ce qui chevauche la plage demandee
            if (checkout < start || checkin > end) return
            const name = [s.firstName, s.lastName].filter(Boolean).join(' ') || s.guest_name || 'Reservation'
            // `booking_id` : sans lui, aucune fiche de consultation n'est
            // possible cote calendrier — c'est la cle de tout le reste (lecture
            // du detail, modification et annulation d'une reservation directe).
            // `amount`, `commission` et `numAdult/numChild` : la fiche les
            // affiche ; les relire ailleurs imposerait un second appel.
            bookings[id].push({
              booking_id: String(row.booking_id),
              guest_name: name,
              checkin, checkout,
              source: (s.source || s.channel || 'direct'),
              status: readStatus(s, provToProvider[String(row.property_id)]),
              amount: s.amount ?? null,
              currency: s.currency || null,
              commission: s.commission ?? null,
              numAdult: s.numAdult ?? null,
              numChild: s.numChild ?? null,
              otaReservationCode: s.otaReservationCode || null,
              arrivalHour: s.arrivalHour || null,
              metaSource: row.metaSource || null,
              // ⚠ UN BOOLEEN, PAS L'ADRESSE. La fiche a besoin de savoir si les
              // messages peuvent partir — c'est tout. Faire transiter l'adresse
              // de chaque voyageur de la fenetre pour afficher un badge
              // exposerait bien plus que le besoin, dans une reponse qui couvre
              // des mois et tous les biens du compte.
              aEmail: !!s.guestEmail
            })
          })
        }
      } catch (e) {
        // Meme raison : un calendrier ampute de ses reservations est pire qu'une
        // erreur visible.
        console.error('[calendar] bookings_snapshot read echec:', e.message)
        return res.status(500).json({ error: 'Erreur lecture reservations' })
      }
    }

    // ⚠ L'EXISTENCE D'UNE CONVERSATION N'EST PAS CALCULEE ICI, et c'est delibere.
    // Premiere version (attrapee en review) : un `.in('booking_id', tousLesIds)`
    // sur `messages` pour toute la fenetre. Deux defauts, tous deux silencieux :
    //   1. `messages` est un JOURNAL — une ligne par message, pas par sejour.
    //      PostgREST plafonne un rendu a 1000 lignes SANS erreur : sur une boite
    //      active, les sejours au-dela du plafond revenaient « sans conversation »
    //      et la fiche grisait un bouton vers un fil qui existe. Exactement la
    //      troncature muette documentee 60 lignes plus haut pour bookings_snapshot.
    //   2. Sur « 1 an » et plusieurs biens, la liste d'identifiants depasse la
    //      longueur d'URL admise par PostgREST en GET — le meme mur qui a fait
    //      reecrire `intentionsSurFenetre` (lib/reservation-directe.js).
    // La fiche interroge donc `api/messages?booking_id=…` a son ouverture : une
    // seule reservation, une lecture indexee, un resultat exact.

    // `user_id` sert au controle de perimetre, pas au front : il ne ressort pas.
    const proprietesPubliques = owned.map(({ user_id, ...reste }) => reste)
    // ⚠ LES FERMETURES DE L'HOTE (lot 4.6.2), par bien, sur la fenetre. L'ecran
    // les affiche avec leur raison et permet de les retirer ; il ne les lit
    // JAMAIS pour decider si une nuit est vendable — ca, c'est `inventory`.
    // Une lecture en echec ne fait pas tomber le calendrier : on rend un objet
    // vide et on le dit, l'inventaire reste la verite.
    let fermetures = {}
    try { fermetures = await fermeturesDesBiens(supabase, ownedIds, start, end) }
    catch (e) { console.error('[calendar] fermetures illisibles', e.message); for (const id of ownedIds) fermetures[id] = [] }
    return res.status(200).json({ properties: proprietesPubliques, inventory, bookings, fermetures })
  }

  // ===== POST : sauvegarde (Supabase puis push channel) =====
  if (req.method === 'POST') {
    const { action, property_id, segments } = req.body || {}

    // ⚠ TOUTES les actions POST de cet endpoint ecrivent : tarifs, sejour
    // minimum, disponibilites, et les poussent vers les OTA. Droit `reservations`
    // en ECRITURE sur le bien vise, avant toute chose.
    //
    // REGLE DE PARTAGE DES DOMAINES, pour ne pas la re-arbitrer a chaque lecture :
    // ce qui s'ecrit dans `calendar_inventory` et se pousse en ARI (tarif du jour,
    // dispo, sejour minimum, fullsync) releve de `reservations` — c'est le metier
    // du calendrier. Ce qui s'ecrit dans `properties` releve de `reglages` — c'est
    // la configuration du bien (prix par personne, autofix des nuits orphelines),
    // gardee ailleurs par ce meme domaine. Un membre peut donc tenir le calendrier
    // sans pouvoir reconfigurer le bien.
    const gardePost = await requirePermission(req, res, {
      domaine: 'reservations', niveau: 'write', bien: property_id, bienRequis: true, userId
    })
    if (!gardePost.ok) return
    const bienId = gardePost.bien.id
    const compte = gardePost.accountUserId

    // ===== FULL SYNC : pousse 500 jours d'inventaire en 2 appels (certif test 1) =====
    if (action === 'fullsync') {
      // ENQUEUE : le clic "Publier" met le bien en FILE. Le worker cron (*/5) execute
      // le push reel (runFullSync), 1 bien a la fois. Refus = 200 + { enqueued:false, reason }.
      if (!property_id) return res.status(400).json({ error: 'property_id requis' })
      const ownedFs = await loadOwnedProperties([bienId], compte)
      const bienFs = ownedFs[0]
      if (!bienFs) return res.status(403).json({ error: 'Bien non trouve' })
      if (!bienFs.provider_property_id || !bienFs.provider_rate_plan_id || !bienFs.provider_room_type_id) {
        return res.status(400).json({ error: 'Bien non connecte au canal (ids manquants)' })
      }
      // ⚠ LE PROVIDER D'ABORD. Un bien Beds24 en cours de migration porte les ids
      // de canal de sa propriete CIBLE mais garde sa cle Beds24 : les trois ids
      // sont presents et le full sync partirait vers Channex sur « 209413 ».
      if (!estRelieAuCanal(bienFs)) {
        return res.status(200).json({ enqueued: false, ...CHANNEL_NOT_CONNECTED })
      }
      // Garde 0 : le bien doit pouvoir pousser ses tarifs (mode 'managed'). En 'keep'
      // (defaut protecteur) on REFUSE la mise en file — aucun tarif ne part. Le bouton
      // "Publier" est deja masque en keep : ce garde couvre les appels hors UI (forge, rejeu).
      if (!canPushRates(bienFs)) {
        return res.status(200).json({ enqueued: false, ...RATE_PUSH_BLOCKED })
      }
      // Garde 1 : un full sync a-t-il deja ete EXECUTE il y a moins de 24h ?
      if (bienFs.last_fullsync_at) {
        const last = new Date(bienFs.last_fullsync_at).getTime()
        if (Date.now() - last < 24 * 3600 * 1000) {
          const nextAllowed = new Date(last + 24 * 3600 * 1000).toISOString()
          return res.status(200).json({ enqueued: false, reason: 'cooldown', message: 'Full sync deja effectue dans les dernieres 24h', next_allowed_at: nextAllowed })
        }
      }
      // Garde 2 : une entree active (pending/processing) existe-t-elle deja pour ce bien ?
      const { data: activeRows, error: activeErr } = await supabase
        .from('channel_sync_queue')
        .select('id, status')
        .eq('property_id', bienId)
        .in('status', ['pending', 'processing'])
        .limit(1)
      if (activeErr) { console.error('[calendar] queue read error', activeErr.message); return res.status(500).json({ error: 'Lecture file echouee' }) }
      if (activeRows && activeRows.length) {
        return res.status(200).json({ enqueued: false, reason: 'already_queued', message: 'Full sync deja en file pour ce bien', queue_status: activeRows[0].status })
      }
      // Insertion pending (l'index unique partiel garantit l'unicite cote base : anti-race)
      const { data: inserted, error: insErr } = await supabase
        .from('channel_sync_queue')
        .insert({ property_id: bienId })
        .select('id')
        .single()
      if (insErr) {
        if (insErr.code === '23505') {
          return res.status(200).json({ enqueued: false, reason: 'already_queued', message: 'Full sync deja en file pour ce bien' })
        }
        console.error('[calendar] enqueue error', insErr.message)
        return res.status(500).json({ error: 'Mise en file echouee' })
      }
      return res.status(200).json({ enqueued: true, queue_id: inserted.id })
    }

    // ===== FERMER UNE PERIODE : l'objet, PUIS la memoire (lot 4.6.2) =====
    // Une fermeture n'est pas une seconde source de verite : on pose l'objet
    // (debut, fin, raison), et on ECRIT `stop_sell` par le writer unique, comme
    // n'importe quel geste du calendrier. Si le writer refuse, l'objet est
    // retire : pas de fermeture qui existe sans que ses nuits soient fermees.
    if (action === 'fermer') {
      const { debut, fin, raison } = req.body || {}
      const owned = await loadOwnedProperties([bienId], compte)
      const bien = owned[0]
      if (!bien) return res.status(403).json({ error: 'Bien non autorise' })
      const cree = await creerFermeture(supabase, { userId: compte, propertyId: bienId, debut, fin, raison })
      if (!cree.ok) {
        const status = cree.raison === 'lecture_impossible' ? 503 : cree.raison === 'chevauchement' ? 409 : 400
        return res.status(status).json({ error: cree.message, code: cree.raison })
      }
      const r = await ecrireCalendrier({ supabase, bien, compte, dateSegments: cree.segments, origine: 'host', appel: channelCall })
      if (r.refus) {
        await supabase.from('fermetures').delete().eq('id', cree.fermeture.id).eq('user_id', compte)
        return res.status(r.refus.status).json(r.refus.body)
      }
      return res.status(200).json({ fermeture: cree.fermeture, saved: r.saved, pushed: r.pushed,
        local_only: r.localOnly, push_failed: r.pushFailed, warnings: r.warnings })
    }
    // ===== RETIRER UNE FERMETURE : rouvre TOUTE sa periode (assume, dit) =====
    if (action === 'rouvrir_fermeture') {
      const { id } = req.body || {}
      const owned = await loadOwnedProperties([bienId], compte)
      const bien = owned[0]
      if (!bien) return res.status(403).json({ error: 'Bien non autorise' })
      const sup = await supprimerFermeture(supabase, { userId: compte, propertyId: bienId, id })
      if (!sup.ok) return res.status(sup.raison === 'introuvable' ? 404 : 400).json({ error: sup.message, code: sup.raison })
      // Rouvrir releve aussi `avail` : sans lui la nuit reste invendable
      // (regle deja gravee pour le bouton « Rouvrir a la vente »).
      const segs = sup.segments.map(x => ({ ...x, avail: Math.max(1, Number(bien.inventory_units) || 1) }))
      // Aucune nuit a rouvrir (toutes couvertes par une autre fermeture, ou
      // relecture en echec) : l'objet est retire, le calendrier ne bouge pas,
      // et on le DIT.
      if (!segs.length) {
        return res.status(200).json({ retiree: sup.fermeture, saved: 0, pushed: false, local_only: false, push_failed: false,
          warnings: [sup.avertissement || 'Aucune nuit à rouvrir.'] })
      }
      const r = await ecrireCalendrier({ supabase, bien, compte, dateSegments: segs, origine: 'host', appel: channelCall })
      if (r.refus) return res.status(r.refus.status).json(r.refus.body)
      const warnings = [...(r.warnings || [])]
      if (sup.avertissement) warnings.push(sup.avertissement)
      return res.status(200).json({ retiree: sup.fermeture, saved: r.saved, pushed: r.pushed,
        local_only: r.localOnly, push_failed: r.pushFailed, warnings })
    }

    // ===== MODIFIER UNE FERMETURE : dates et raison, a la main, par l'hote =====
    // Le SEUL chemin par lequel une fermeture change. Les nuits ajoutees se
    // ferment, les nuits retirees rouvrent (avail releve), par le writer.
    if (action === 'modifier_fermeture') {
      const { id, debut, fin, raison } = req.body || {}
      const owned = await loadOwnedProperties([bienId], compte)
      const bien = owned[0]
      if (!bien) return res.status(403).json({ error: 'Bien non autorise' })
      const mod = await modifierFermeture(supabase, { userId: compte, propertyId: bienId, id, debut, fin, raison })
      if (!mod.ok) {
        const status = mod.raison === 'introuvable' ? 404 : mod.raison === 'chevauchement' ? 409 : mod.raison === 'lecture_impossible' ? 503 : 400
        return res.status(status).json({ error: mod.message, code: mod.raison })
      }
      const segs = mod.segments.map(x => x.stop_sell ? x : ({ ...x, avail: Math.max(1, Number(bien.inventory_units) || 1) }))
      const warnings = []
      if (mod.avertissement) warnings.push(mod.avertissement)
      if (!segs.length) {
        return res.status(200).json({ fermeture: mod.fermeture, saved: 0, pushed: false, local_only: false, push_failed: false, warnings })
      }
      const r = await ecrireCalendrier({ supabase, bien, compte, dateSegments: segs, origine: 'host', appel: channelCall })
      if (r.refus) {
        // ⚠ COMME `fermer` : si le writer refuse, l'objet REVIENT a son etat
        // d'avant. Sinon la fermeture dirait 12-25 alors que 21-25 restent
        // vendables — et la garde de `save` refuserait de rouvrir des nuits que
        // la memoire dit ouvertes.
        const a = mod.avant
        await supabase.from('fermetures').update({ date_debut: a.date_debut, date_fin: a.date_fin, raison: a.raison })
          .eq('id', id).eq('user_id', compte).eq('property_id', bienId)
        return res.status(r.refus.status).json(r.refus.body)
      }
      return res.status(200).json({ fermeture: mod.fermeture, saved: r.saved, pushed: r.pushed,
        local_only: r.localOnly, push_failed: r.pushFailed, warnings: [...(r.warnings || []), ...warnings] })
    }

    // ===== RETIRER LA MAIN DE L'HOTE : le moteur reprend ces nuits au passage suivant =====
    if (action === 'retirer_prix_hote') {
      const { dates } = req.body || {}
      const owned = await loadOwnedProperties([bienId], compte)
      if (!owned[0]) return res.status(403).json({ error: 'Bien non autorise' })
      const r = await retirerPrixHote(supabase, { userId: compte, propertyId: bienId, dates: Array.isArray(dates) ? dates : [dates] })
      if (!r.ok) return res.status(r.raison === 'nuit_invalide' ? 400 : 503).json({ error: r.message, code: r.raison })
      return res.status(200).json({ retirees: r.retirees, message: 'YieldFlow reprendra ces nuits à son prochain passage.' })
    }

    if (action !== 'save') return res.status(400).json({ error: 'Action inconnue' })
    if (!property_id || !Array.isArray(segments) || !segments.length) {
      return res.status(400).json({ error: 'property_id et segments requis' })
    }

    // ownership + recup ids channel
    const owned = await loadOwnedProperties([bienId], compte)
    const bien = owned[0]
    if (!bien) return res.status(403).json({ error: 'Bien non autorise' })

    // ---- 1) Upsert Supabase (source de verite) ----
    // On materialise chaque segment en lignes par date (en respectant le filtre days).
    // ⚠ L'ETAT AVANT, LA FUSION ET L'UPSERT VIVENT DANS LE WRITER
    // (lib/calendrier-writer.js) : cette porte trie, garde, puis appelle.
    // Segments speciaux (config sur properties, pas sur calendar_inventory)
    const propUpdates = {}
    const dateSegments = []
    for (const seg of segments) {
      if (seg.kind === 'perPerson') {
        if (seg.included != null) propUpdates.included_guests = seg.included
        if (seg.extra_guest_fee != null) propUpdates.extra_guest_fee = seg.extra_guest_fee
      } else if (seg.kind === 'orphanConfig') {
        if (seg.orphan_autofix != null) propUpdates.orphan_autofix = !!seg.orphan_autofix
        if (seg.orphan_price_enabled != null) propUpdates.orphan_price_enabled = !!seg.orphan_price_enabled
        if (seg.orphan_price_mode != null) propUpdates.orphan_price_mode = seg.orphan_price_mode
        if (seg.orphan_price_unit != null) propUpdates.orphan_price_unit = seg.orphan_price_unit
        if (seg.orphan_price_value != null && seg.orphan_price_value !== '') propUpdates.orphan_price_value = parseFloat(seg.orphan_price_value)
      } else {
        dateSegments.push(seg)
      }
    }
    // ⚠ SECOND DOMAINE. Les segments perPerson / orphanConfig ne touchent pas au
    // calendrier : ils modifient la CONFIGURATION du bien (prix par personne,
    // autofix des nuits orphelines). Partout ailleurs ces reglages relevent de
    // `reglages` — channel-rateplan garde la config tarifaire avec ce domaine.
    // Sans ce controle, `reservations: write` suffisait a les changer.
    // ⚠ Le front pousse un segment perPerson des que l'onglet « Prix par
    // personne » a ete AFFICHE, meme sans modification. Exiger `reglages` sur sa
    // seule presence faisait perdre au membre ses changements de tarifs — pourtant
    // autorises — parce que le handler s'arretait avant l'upsert.
    // On ne garde donc que ce qui change REELLEMENT, et la garde ne se declenche
    // que s'il reste quelque chose a ecrire.
    // ⚠ `null` n'est PAS `0`. Comparer par Number() faisait disparaitre une mise a
    // zero d'un champ jusque-la NULL (extra_guest_fee, included_guests,
    // orphan_price_value) : la cle etait retiree, rien n'etait ecrit, et l'hote
    // voyait « enregistre » sans que sa valeur change.
    const memeValeur = (avant, apres) => {
      if (avant == null || apres == null) return avant == null && apres == null
      if (typeof avant === 'number' || typeof apres === 'number') return Number(avant) === Number(apres)
      return String(avant) === String(apres)
    }
    for (const cle of Object.keys(propUpdates)) {
      if (memeValeur(bien[cle], propUpdates[cle])) delete propUpdates[cle]
    }
    if (Object.keys(propUpdates).length) {
      const gardeReglages = await requirePermission(req, res, {
        domaine: 'reglages', niveau: 'write', bien: bienId, bienRequis: true, userId
      })
      if (!gardeReglages.ok) return
    }
    // ─── PILOTE TARIFAIRE : LE CALENDRIER N'ECRIT PAS LE PRIX D'UN BIEN
    //     PILOTE PAR YIELDFLOW ────────────────────────────────────────────
    // Spec §2 bis, arbitrage A : LA GARDE EST SERVEUR, le bandeau n'est qu'une
    // explication. L'ecran passe en consultation tarifaire pour ce bien, mais
    // une restriction d'UI n'est pas une restriction : sans ce refus,
    // « jamais deux ecrivains de prix » resterait un vœu qu'un appel direct
    // suffirait a briser.
    //
    // ⚠ ET LE REFUS PORTE SUR LE SEUL `rate`. La disponibilite et le
    // `stop_sell` restent au calendrier DANS LES DEUX MODES (arbitrage B) : un
    // refus qui engloberait le segment entier empecherait l'hote de FERMER une
    // nuit, et c'est la regression du 7 septembre. Un segment qui ne porte pas
    // de tarif passe donc normalement, meme en mode yieldflow.
    //
    // ⚠ PLACE ICI, ET PAS PLUS BAS. Le bloc suivant ecrit `propUpdates` dans
    // `properties` : refuser apres lui laisserait passer une ecriture. On
    // refuse AVANT toute ecriture, comme le prix plancher, et rien ne bouge.
    let nuitsPrixHote = []
    if (pilotParYield(bien)) {
      const tarifees = datesTarifees(dateSegments, expandDays)
      if (tarifees.length && req.body.prix_hote !== true) {
        console.log(`[calendar] REFUS pilote yieldflow : ${tarifees.length} date(s) tarifees`)
        // Le message lisible va dans `error` : `shared/api-client.js` construit
        // son exception avec `data.error`, jamais avec `data.message`.
        return res.status(409).json({
          ...refusEcritureTarifaire(tarifees.length),
          dates: tarifees.slice(0, 20)
        })
      }
      // ⚠ ARBITRAGE A BIS (22 sept. 2026) : `prix_hote: true` = LA MAIN DE
      // L'HOTE, memorisee dans `prix_hote` avant le writer (le moteur ne
      // l'ecrase jamais), ecrite origine 'host'. Aucune porte de service :
      // rien de plus que ce que l'hote a deja sur un bien non pilote, sous ses
      // propres droits.
      if (tarifees.length) {
        for (const seg of dateSegments) {
          if (seg.rate == null) continue
          const cents = Math.round(Number(seg.rate) * 100)
          for (const d of expandDays(seg.date_from, seg.date_to, seg.days)) nuitsPrixHote.push({ date: d, cents })
        }
      }
    }

    // ─── UNE NUIT COUVERTE PAR UNE FERMETURE NE SE ROUVRE PAS ICI ──────────
    // Changement de dessin du 21 septembre 2026 (Thierry) : la fermeture est
    // un objet manipule comme une reservation, modifie A LA MAIN par l'hote
    // seul. L'arbitrage « une reouverture scinde la fermeture » est annule :
    // rouvrir une nuit couverte est REFUSE, et l'hote est renvoye vers la
    // modification de la fermeture (fiche). Le calendrier n'a pas le droit
    // de toucher l'objet — aucune app ne l'a.
    //
    // Une reouverture, c'est `stop_sell: false`, ou un stock releve sans
    // `stop_sell: true` explicite.
    const nuitsRouvertes = []
    for (const seg of dateSegments) {
      const rouvre = seg.stop_sell === false || (seg.stop_sell !== true && seg.avail != null && Number(seg.avail) > 0)
      if (rouvre) nuitsRouvertes.push(...expandDays(seg.date_from, seg.date_to, seg.days))
    }
    if (nuitsRouvertes.length) {
      const tri = [...new Set(nuitsRouvertes)].sort()
      // ⚠ Une lecture en echec REFUSE (503 nomme) : rouvrir sans savoir ce
      // qu'on rouvre ecrirait a l'aveugle. Une table absente, elle, rend vide.
      let couvrantes
      try { couvrantes = await fermeturesDuBien(supabase, bienId, tri[0], tri[tri.length - 1]) }
      catch (e) {
        console.error('[calendar] fermetures illisibles, reouverture refusee :', e.message)
        return res.status(503).json({ error: 'Les fermetures de ce logement sont illisibles : la réouverture est refusée pour ne pas rouvrir à l\'aveugle. Réessayez.', code: 'fermetures_illisibles' })
      }
      const couvertes = nuitsFermees(couvrantes, tri[0], tri[tri.length - 1])
      const bloquees = tri.filter(j => couvertes.has(j))
      if (bloquees.length) {
        const f = couvrantes.find(x => bloquees[0] >= x.date_debut && bloquees[0] <= x.date_fin) || couvrantes[0]
        return res.status(409).json({
          code: 'nuit_fermee_par_fermeture',
          error: `${bloquees.length > 1 ? bloquees.length + ' nuits sont couvertes' : 'Cette nuit est couverte'} par la fermeture du ${f.date_debut} au ${f.date_fin} (« ${f.raison} »). Modifiez ou supprimez cette fermeture pour rouvrir.`,
          fermeture: { id: f.id, date_debut: f.date_debut, date_fin: f.date_fin, raison: f.raison },
          dates: bloquees.slice(0, 20)
        })
      }
    }

    // ⚠ Un echec ici ne peut pas se solder par un 200 muet : l'hote lit
    // « enregistre » alors que la configuration du bien n'a pas bouge. Mais il ne
    // doit pas non plus faire perdre les TARIFS de la meme sauvegarde, qui sont
    // independants et deja autorises. On note l'echec, on continue, et on le
    // remonte dans les avertissements — sauf s'il n'y avait que de la config a
    // enregistrer, auquel cas il n'y a rien a sauver et c'est une vraie erreur.
    let echecConfig = null
    if (Object.keys(propUpdates).length) {
      const { error: pErr } = await supabase.from('properties').update(propUpdates).eq('id', bienId).eq('user_id', compte)
      if (pErr) {
        console.error('[calendar] properties update error', pErr.message)
        echecConfig = 'configuration du bien non enregistree'
        if (!dateSegments.length) {
          return res.status(500).json({ error: 'Enregistrement de la configuration echoue' })
        }
      }
    }

    // ─── LE CŒUR : UN WRITER, DEUX PORTES (lot 4.6.1) ─────────────────────
    // Plancher, relecture, fusion, upsert, poussee ARI, plafonnement du stock,
    // reaffirmation du stop_sell, journal des prix, verdict : tout vit dans
    // lib/calendrier-writer.js, et le canal interne du moteur appelle LA MEME
    // fonction. Cette porte n'a fait que ce qui lui revient : les droits, le
    // tri des segments, la garde du pilote tarifaire, la configuration du bien.
    // ⚠ LA MAIN SE POSE ICI, APRES TOUS LES REFUS (releve en review : posee
    // plus haut, un 409 « nuit couverte par une fermeture » la laissait
    // orpheline, et le moteur sautait la nuit pour toujours sans qu'un prix de
    // l'hote ait jamais ete ecrit). Et si le writer refuse ou leve, on la DEFAIT.
    // ⚠ DEFAIRE, PAS RETIRER (dette 22) : retirer supprimait aussi la marque
    // d'avant — un prix trop bas saisi sur une nuit deja « votre prix » (refus
    // du plancher) faisait perdre ce prix-la, que l'hote n'avait pas touche.
    let pose = null
    if (nuitsPrixHote.length) {
      // Le prix que YieldFlow affichait sur ces nuits, lu AVANT l'ecriture de
      // l'hote (lot 4.6.7) : c'est la recommandation au moment du geste. Une
      // lecture en echec n'empeche pas le geste — la trace sera vide.
      const { data: avantCal, error: eAv } = await supabase.from('calendar_inventory').select('date, rate')
        .eq('property_id', bienId).in('date', [...new Set(nuitsPrixHote.map(n => n.date))])
      if (eAv) console.error('[calendar] prix recommande illisible (trace vide)', eAv.message)
      const recommande = new Map((avantCal || []).map(l => [l.date, l.rate == null ? null : Math.round(Number(l.rate) * 100)]))
      for (const n of nuitsPrixHote) n.recommande_cents = recommande.get(n.date) ?? null
      pose = await poserPrixHote(supabase, { userId: compte, propertyId: bienId, nuits: nuitsPrixHote })
      if (!pose.ok) return res.status(pose.raison === 'nuit_invalide' ? 400 : 503).json({ error: pose.message, code: pose.raison })
      console.log(`[calendar] prix de l'hote sur ${nuitsPrixHote.length} nuit(s) d'un bien pilote`)
    }
    let r
    try {
      r = await ecrireCalendrier({
        supabase, bien, compte, dateSegments, origine: 'host', appel: channelCall
      })
    } catch (e) {
      // ⚠ UNE EXCEPTION NE DIT PAS SI LE PRIX EST DEJA ECRIT (releve en review :
      // le writer peut lever APRES l'upsert, a la poussee). Defaire ici laissait
      // un prix de l'hote au calendrier SANS marque, que le moteur ecrasait au
      // passage suivant. On GARDE la marque : une marque en trop se voit a
      // l'ecran (« ⚠ fixé à »), une marque perdue ne se voit pas.
      if (pose) console.error(`[calendar] exception du writer apres pose du prix de l hote (${nuitsPrixHote.length} nuit(s)) : marque conservee`, e.message)
      throw e
    }
    // Un REFUS, lui, tombe toujours avant toute ecriture (plancher, relecture,
    // upsert en echec) : la pose se defait.
    if (r.refus && pose) {
      const a = await annulerPose(supabase, { userId: compte, propertyId: bienId, nuits: nuitsPrixHote, avant: pose.avant })
      if (!a.ok) console.error('[calendar] ANNULATION INCOMPLETE du prix de l hote apres refus', bienId, (a.echecs || []).join(','))
    }
    if (r.refus) return res.status(r.refus.status).json(r.refus.body)
    const { saved: rowsSaved, pushed, localOnly, pushFailed: pousseeRefusee, warnings: pushWarnings, taskIds: taskIdsSave } = r

    if (echecConfig) pushWarnings.push(echecConfig)

    return res.status(200).json({
      saved: rowsSaved,
      pushed,
      local_only: localOnly,
      // Drapeau LISIBLE PAR LE CODE : un texte dans `warnings` ne suffit pas, les
      // vues n'en affichent que le nombre. Sans lui, l'hote lisait
      // « Enregistre (1 avertissement) » puis voyait sa valeur revenir en place.
      config_saved: !echecConfig,
      // ⚠ DRAPEAU LISIBLE PAR LE CODE, pour la meme raison que `config_saved`.
      // Le front joint bien TOUS les avertissements — ma premiere lecture etait
      // fausse — mais il les prefixe « Enregistre — », un cadrage de SUCCES.
      // Le 11 septembre 2026 une poussee refusee se lisait donc « Enregistre »
      // alors que 69 dates restaient invendables. Sans ce drapeau, le front ne
      // peut pas distinguer « enregistre avec une remarque » de « enregistre
      // mais RIEN n'est parti au canal ».
      push_failed: pousseeRefusee,
      warnings: pushWarnings,
      task_ids: taskIdsSave
    })
  }

  return res.status(405).json({ error: 'Methode non autorisee' })
}

// `pousserAri`, `verdictPoussee` et `signalerPousseeRefusee` vivent dans
// lib/calendrier-writer.js depuis le lot 4.6.1, et c'est la que les tests les
// tiennent. Aucun re-export ici : deux chemins d'import pour la meme fonction,
// dont l'un passe par un handler qui instancie un client Supabase au
// chargement, feraient croire qu'elle est encore definie dans cette porte.
