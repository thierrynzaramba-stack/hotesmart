// lib/yield/evenements.js — LES EVENEMENTS DECLARES PAR L'HOTE.
// Etape 4 de YieldFlow. Spec : docs/specs/spec-yieldflow-v1.md §6 ter.
// DOC : docs/kb/evenements-yield.md (modif = MEME COMMIT)
// SEUL WRITER AUTORISE de la table `yield_events`.
//
// A QUOI CA SERT. Le moteur connait les vacances scolaires et les jours
// feries — deux calendriers publics, les memes pour tout le monde. Il ignore
// tout de ce qui remplit CE logement-la : une saison thermale, un festival, un
// salon, une course cycliste. L'hote, lui, le sait depuis des annees.
//
// ⚠ UN EVENEMENT HOTE EST UN SEGMENT A PART ENTIERE, pas une etiquette.
// Il a sa propre reference des qu'il a l'historique, et il EMPRUNTE a son
// parent designe sinon — exactement la regle des ponts (spec §6 bis).
//
// ⚠ LA RECONDUCTION : SEULE, ET DEUX SORTES.
// Arbitrage de Thierry du 13 septembre 2026 : « aucune reconduction
// silencieuse » — un evenement mal date fausse le segment, et un segment faux
// est pire qu'un segment absent. Decisions du 2 et du 7 decembre 2026
// (spec-yf-ecran-evenements.md §19.1 et §19.9) : un evenement a DATE FIXE qui
// « revient chaque annee » revient SEUL — la date est connue, rien n'est
// devine. Decisions du 8 decembre 2026 (§19.11) : une DATE VARIABLE (un
// festival) revient seule aussi, mais sur une PERIODE PROBABLE plus large,
// MARQUEE comme telle (`dates_probables`) et munie d'un RAPPEL — ce qui est
// devine se dit, et l'hote est prevenu le jour ou il saura. L'edition suivante
// est creee des qu'elle entre dans les 12 mois, marquee `reconduit_auto`.

const { estJourISO } = require('./capacite')
const { jourDeSemaine } = require('./reference')

const TABLE = 'yield_events'
const NOM_MAX = 80
// Decision 7 de Thierry (7 decembre 2026) : l'edition suivante d'une date fixe
// apparait des qu'elle entre dans les 12 mois — la fenetre de la page et de la
// Prediction de prix (`decalerAns(auj, 1)`, api/yield-evenements.js).
// ⚠ DOUZE MOIS DE CALENDRIER, PAS 365 JOURS : une annee bissextile decalait le
// retour d'un jour — l'edition du 10 juillet 2028 n'entrait pas le 10 juillet
// 2027 (mesure par le test, pas devinee).
function unAnPlusTard (iso) {
  const c = `${Number(iso.slice(0, 4)) + 1}${iso.slice(4)}`
  return estJourISO(c) ? c : `${Number(iso.slice(0, 4)) + 1}-02-28`
}

// ⚠ LA COLONNE DE L'ETAPE 2 PEUT MANQUER, ET LE MOTEUR NE DOIT PAS TOMBER POUR
// ELLE. `evenementsDuBien` est lue par le pilote YieldFlow a chaque passage :
// si le code part avant la migration (ou sur une base qui ne l'a pas), une
// colonne inconnue ferait echouer la lecture, donc le prix de TOUS les biens.
// On relit sans elle, et on le dit une fois.
const COLONNES = 'id, nom, date_debut, date_fin, recurrence, parent_segment, reconduit_de'
const COLONNES_ETAPE2 = `${COLONNES}, reconduit_auto`
// Etape 3 (spec §19.11) : la periode probable et son rappel. Meme repli, un
// cran plus bas : une base qui n'a que la migration de l'etape 2 lit encore.
const COLONNES_ETAPE3 = `${COLONNES_ETAPE2}, dates_probables, rappel_le, rappel_envoye_le`
const NOUVELLES_COLONNES = /reconduit_auto|dates_probables|rappel_le|rappel_envoye_le/
const colonneAbsente = (e) => !!e && (String(e.code) === '42703' ||
  (NOUVELLES_COLONNES.test(e.message || '') && /does not exist|schema cache|PGRST204/i.test(e.message || '')))
const absencesDites = new Set()
function direAbsence (quoi, migration) {
  if (absencesDites.has(quoi)) return
  absencesDites.add(quoi)
  console.error(`[yield-events] ${quoi} absente(s) : migration ${migration} a appliquer`)
}
async function lireAvecRepli (construire) {
  let r = await construire(COLONNES_ETAPE3)
  if (colonneAbsente(r.error)) {
    direAbsence('colonnes dates_probables / rappel', '2026-12-08')
    r = await construire(COLONNES_ETAPE2)
  }
  if (colonneAbsente(r.error)) {
    direAbsence('colonne reconduit_auto', '2026-12-07')
    r = await construire(COLONNES)
  }
  return r
}

// Les memes valeurs que la contrainte CHECK de la table : la regle vit aux
// deux endroits, pour qu'elle tienne meme si un jour un autre chemin ecrit.
const RECURRENCES = {
  FIXE: 'annuelle_fixe',
  AJUSTABLE: 'annuelle_ajustable',
  PONCTUELLE: 'ponctuelle'
}
const PARENTS_AUTORISES = ['ferie', 'pont', 'vacances_zone_du_bien',
  'vacances_autre_zone', 'hors_vacances']

// ⚠ UN EVENEMENT NE DURE PAS UN AN. Sans plafond, une saisie erronee
// (2026 → 2036) ferait de dix ans un seul segment, et toute la reference du
// bien basculerait dedans sans qu'aucun chiffre ne paraisse faux.
const DUREE_MAX_JOURS = 200

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

function decaler (iso, n) {
  const d = new Date(`${iso}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() + n)
  return d.toISOString().slice(0, 10)
}

function ecartJours (a, b) {
  return Math.round(
    (Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86400000)
}

/**
 * La cle de segment d'un evenement : stable d'une annee sur l'autre.
 *
 * ⚠ C'EST LE NOM QUI FAIT LE SEGMENT, PAS LA LIGNE. « Saison thermale 2025 »
 * et « Saison thermale 2026 » doivent alimenter LE MEME echantillon, sinon
 * chaque occurrence repartirait de zero et aucune n'atteindrait jamais le
 * seuil. On normalise donc le nom, et deux occurrences du meme evenement
 * partagent leur reference.
 */
function cleSegment (nom) {
  const propre = String(nom || '').trim().toLowerCase()
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '')
  return propre ? `evenement:${propre}` : null
}

// ─── Validation, la meme des deux cotes ──────────────────────────────────────
function valider (e) {
  const nom = String(e?.nom ?? '').trim()
  if (!nom) throw new Error('[yield-events] nom requis')
  if (nom.length > NOM_MAX) {
    throw new Error(`[yield-events] nom trop long (${NOM_MAX} caracteres maximum)`)
  }
  if (!estJourISO(e?.debut) || !estJourISO(e?.fin) || e.fin < e.debut) {
    throw new Error(`[yield-events] periode invalide : ${e?.debut} -> ${e?.fin}`)
  }
  const duree = ecartJours(e.debut, e.fin) + 1
  if (duree > DUREE_MAX_JOURS) {
    throw new Error(`[yield-events] periode trop longue : ${duree} jours` +
      ` (${DUREE_MAX_JOURS} au maximum — un evenement n'est pas une saison entiere)`)
  }
  const rec = String(e?.recurrence ?? RECURRENCES.PONCTUELLE)
  if (!Object.values(RECURRENCES).includes(rec)) {
    throw new Error(`[yield-events] recurrence inconnue : ${rec}`)
  }
  const parent = e?.parent_segment ? String(e.parent_segment) : null
  if (parent && !PARENTS_AUTORISES.includes(parent)) {
    throw new Error(`[yield-events] parent inconnu : ${parent}`)
  }
  return { nom, debut: e.debut, fin: e.fin, recurrence: rec, parent }
}

/**
 * Le jour du rappel d'une periode probable (etape 3, spec §19.11).
 * ⚠ PAS APRES LA FIN : un rappel qui sonnerait une fois l'evenement passe ne
 * servirait a rien. Et pas dans le passe quand c'est l'hote qui le choisit
 * (`aujourdHui` fourni) ; le retour automatique, lui, le borne deja a
 * aujourd'hui (`rappelParDefaut`).
 */
function validerRappel (rappel, fin, aujourdHui) {
  if (rappel == null || rappel === '') throw new Error('[yield-events] rappel requis')
  if (!estJourISO(rappel)) throw new Error(`[yield-events] rappel invalide : ${rappel}`)
  if (estJourISO(aujourdHui) && rappel < aujourdHui) throw new Error('[yield-events] rappel dans le passe')
  if (estJourISO(fin) && rappel > fin) throw new Error('[yield-events] rappel apres la fin')
  return rappel
}

// ─── Lecture : les evenements qui CROISENT une periode ───────────────────────
// ⚠ CROISEMENT, PAS INCLUSION — meme raison qu'aux exceptions. Un evenement de
// juin doit ressortir quand le moteur interroge la seule semaine du 15 au 21.
async function evenementsDuBien (supabase, propertyId, debut, fin) {
  if (!supabase || !propertyId) {
    throw new Error('[yield-events] supabase et propertyId requis')
  }
  // ⚠ UNE FENETRE INVALIDE LEVE, ELLE NE REND PAS UNE LISTE VIDE.
  // Rendre `[]` sur une borne mal formee ferait disparaitre les segments de
  // l'hote en silence : le moteur retomberait sur « hors vacances » et
  // suggererait des prix de basse saison en pleine saison thermale.
  if (!estJourISO(debut) || !estJourISO(fin) || fin < debut) {
    throw new Error(`[yield-events] periode invalide : ${debut} -> ${fin}`)
  }
  const { data, error } = await lireAvecRepli(colonnes => supabase
    .from(TABLE)
    .select(colonnes)
    .eq('property_id', propertyId)
    .lte('date_debut', fin)
    .gte('date_fin', debut)
    .order('date_debut'))
  if (error) throw new Error(`[yield-events] lecture : ${error.message}`)
  return (data || []).map(l => ({ ...l, segment: cleSegment(l.nom) }))
}

/** TOUTES les occurrences d'un bien — pour proposer les reconductions. */
async function toutesLesOccurrences (supabase, propertyId) {
  if (!supabase || !propertyId) {
    throw new Error('[yield-events] supabase et propertyId requis')
  }
  const { data, error } = await lireAvecRepli(colonnes => supabase
    .from(TABLE)
    .select(colonnes)
    .eq('property_id', propertyId)
    .order('date_debut'))
  if (error) throw new Error(`[yield-events] lecture : ${error.message}`)
  return (data || []).map(l => ({ ...l, segment: cleSegment(l.nom) }))
}

// ─── Ecriture ────────────────────────────────────────────────────────────────
/**
 * ⚠ LE WRITER VERIFIE QUE LE BIEN APPARTIENT AU COMPTE — releve en review,
 * 13 septembre 2026, avant meme qu'un appelant existe.
 *
 * Le defaut n'etait pas theorique : `user_id` et `property_id` etaient ecrits
 * tels quels, et RIEN dans la base ne les relie — ni cle etrangere, ni
 * contrainte. Or les deux chemins de lecture ne se cadrent pas sur la meme
 * colonne : la policy RLS cadre le CLIENT sur `user_id`, tandis que le moteur
 * lit en service key en cadrant sur `property_id` seul. Une ligne dont les deux
 * divergent serait donc INVISIBLE du proprietaire legitime et pourtant utilisee
 * pour calculer ses prix. C'est exactement le genre d'incoherence qu'on ne
 * remarque jamais parce qu'aucun ecran ne la montre.
 *
 * ⚠ ET L'APPELANT NE CHOISIT NI L'UN NI L'AUTRE. L'endpoint devra prendre
 * `propertyId` dans `garde.bien.id` et `userId` dans `garde.accountUserId`,
 * jamais dans `req.body` — la garde a deja tranche a qui appartient le bien.
 * Cette verification-ci est la seconde barriere, pas la premiere.
 */
async function creerEvenement (supabase, options = {}) {
  const { userId, propertyId } = options
  if (!supabase) throw new Error('[yield-events] supabase requis')
  if (!userId || !propertyId) {
    throw new Error('[yield-events] userId et propertyId requis')
  }
  if (!UUID_RE.test(String(propertyId))) {
    throw new Error('[yield-events] propertyId invalide')
  }
  const { data: bien, error: eBien } = await supabase
    .from('properties').select('id, user_id').eq('id', propertyId).maybeSingle()
  if (eBien) throw new Error(`[yield-events] lecture du bien : ${eBien.message}`)
  if (!bien) throw new Error('[yield-events] bien introuvable')
  if (String(bien.user_id) !== String(userId)) {
    // Ni le message ni le code ne disent A QUI appartient le bien : ce serait
    // renseigner un appelant qui n'a rien a y faire.
    throw new Error('[yield-events] bien hors du compte')
  }
  const v = valider(options)
  // ⚠ LA PERIODE PROBABLE (etape 3, decision 4) : seulement pour une date
  // variable, et toujours avec son rappel — une periode probable sans rappel ne
  // serait jamais resserree (la contrainte CHECK de la table dit la meme chose).
  const probables = options.datesProbables === true
  if (probables && v.recurrence !== RECURRENCES.AJUSTABLE) {
    throw new Error('[yield-events] dates probables reservees aux dates variables')
  }
  // ⚠ UNE PERIODE DEJA FINIE N'EST PAS PROBABLE (constat M6) : son rappel ne
  // pourrait tomber nulle part, et le refus arrivait sur un champ laisse vide.
  if (probables && estJourISO(options.aujourdHui) && v.fin < options.aujourdHui) {
    throw new Error('[yield-events] dates probables sur une periode passee')
  }
  if (!probables && options.rappel != null && options.rappel !== '') {
    throw new Error('[yield-events] rappel sans dates probables')
  }
  // Un rappel laisse vide par l'hote vaut le rappel propose (decision 13) :
  // c'est ICI qu'il se calcule, la page ne recopie pas la regle.
  const rappel = probables && (options.rappel == null || options.rappel === '')
    ? rappelParDefaut(v.debut, options.aujourdHui) : options.rappel
  if (probables) validerRappel(rappel, v.fin, options.aujourdHui)
  const ligne = {
    user_id: userId,
    property_id: propertyId,
    nom: v.nom,
    date_debut: v.debut,
    date_fin: v.fin,
    recurrence: v.recurrence,
    parent_segment: v.parent,
    reconduit_de: options.reconduitDe && UUID_RE.test(String(options.reconduitDe))
      ? options.reconduitDe : null,
    // ⚠ POSEE SEULEMENT PAR LE RETOUR AUTOMATIQUE : une creation de l'hote
    // n'envoie pas la colonne, et continue de passer sur une base sans elle.
    ...(options.automatique === true ? { reconduit_auto: true } : {}),
    // Meme prudence : une creation sans periode probable n'envoie pas les
    // colonnes de l'etape 3, et passe sur une base qui ne les a pas.
    ...(probables ? { dates_probables: true, rappel_le: rappel } : {})
  }
  const { data, error } = await supabase.from(TABLE).insert(ligne).select().single()
  if (error) {
    // ⚠ LE DOUBLON EST UNE ERREUR D'APPELANT, PAS UNE PANNE. Deux
    // confirmations de la meme reconduction sont un geste plausible : l'hote
    // doit lire « cet evenement existe deja », pas « service indisponible ».
    if (String(error.code) === '23505') {
      throw new Error(`[yield-events] doublon : « ${v.nom} » commence deja le ${v.debut}`)
    }
    throw new Error(`[yield-events] ecriture : ${error.message}`)
  }
  return { ...data, segment: cleSegment(data.nom) }
}

async function supprimerEvenement (supabase, { propertyId, id, aujourdHui }) {
  if (!supabase || !propertyId || !id) {
    throw new Error('[yield-events] supabase, propertyId et id requis')
  }
  // ⚠ SUPPRIMER UNE EDITION A VENIR D'UN EVENEMENT A DATE FIXE ARRETE SON
  // RETOUR (decision 10 de Thierry, 7 decembre 2026 ; spec §19.9). Sans cela, le
  // cron la recreait des le lendemain : l'hote supprimait, et rien ne
  // disparaissait. La recurrence passe a « une seule fois » sur toute la serie,
  // AVANT la suppression : dans l'autre ordre, un echec entre les deux laisserait
  // le cron recreer l'edition. Une edition deja finie (une correction de
  // l'historique) ne touche pas au retour.
  // `aujourdHui` absent (appelant d'avant l'etape 2) : la suppression d'avant.
  // ⚠ ET UNE DATE VARIABLE AUSSI DEPUIS L'ETAPE 3 (spec §19.11.1) : elle revient
  // seule sur sa periode probable, donc supprimer son edition a venir sans
  // arreter le retour la ferait renaitre le lendemain, exactement comme la date
  // fixe avant la decision 10.
  let retourArrete = false
  if (estJourISO(aujourdHui)) {
    const toutes = await toutesLesOccurrences(supabase, propertyId)
    const x = toutes.find(e => String(e.id) === String(id))
    const revient = x && (x.recurrence === RECURRENCES.FIXE || x.recurrence === RECURRENCES.AJUSTABLE)
    if (revient && x.date_fin >= aujourdHui) {
      const ids = toutes.filter(e => e.segment === x.segment).map(e => e.id)
      const { error: eU } = await supabase.from(TABLE).update({ recurrence: RECURRENCES.PONCTUELLE })
        .eq('property_id', propertyId).in('id', ids)
      if (eU) throw new Error(`[yield-events] suppression : ${eU.message}`)
      retourArrete = true
    }
  }
  // ⚠ LA SUPPRESSION EST BORNEE AU BIEN DE LA GARDE. Sans `property_id`, un id
  // devine suffirait a effacer l'evenement d'un autre compte : la garde de
  // l'endpoint verifie le BIEN, c'est donc lui qui doit filtrer.
  const { data, error } = await supabase
    .from(TABLE).delete().eq('property_id', propertyId).eq('id', id).select('id')
  if (error) throw new Error(`[yield-events] suppression : ${error.message}`)
  return { supprimees: (data || []).length, ...(retourArrete ? { retour_arrete: true } : {}) }
}

// ─── LA RECONDUCTION : PROPOSEE, JAMAIS ECRITE ───────────────────────────────

/**
 * Le n-ieme <jour de semaine> du mois d'une date — sa POSITION, pas sa date.
 * C'est ce qui se conserve pour un evenement « annuelle_ajustable » : un
 * festival du deuxieme week-end de juillet reste le deuxieme week-end.
 */
function positionDansLeMois (iso) {
  const jour = jourDeSemaine(iso)
  const premier = `${iso.slice(0, 7)}-01`
  let rang = 0
  for (let j = premier; j <= iso; j = decaler(j, 1)) {
    if (jourDeSemaine(j) === jour) rang++
  }
  return { jour, rang, mois: Number(iso.slice(5, 7)) }
}

/** La date de meme position l'annee suivante, ou null si elle n'existe pas. */
function memePositionAnneeSuivante (iso) {
  return memePositionEnAnnee(iso, Number(iso.slice(0, 4)) + 1)
}

/** La date de meme position l'annee `an`, ou null si elle n'existe pas. */
function memePositionEnAnnee (iso, an) {
  const { jour, rang, mois } = positionDansLeMois(iso)
  const debut = `${an}-${String(mois).padStart(2, '0')}-01`
  const fin = new Date(Date.UTC(an, mois, 0)).toISOString().slice(0, 10)
  let vus = 0
  for (let j = debut; j <= fin; j = decaler(j, 1)) {
    if (jourDeSemaine(j) !== jour) continue
    vus++
    if (vus === rang) return j
  }
  // ⚠ LE RANG PEUT NE PAS EXISTER : un mois a quatre ou cinq occurrences d'un
  // meme jour. On ne rabat pas en silence sur la quatrieme — on rend `null` et
  // l'ecran demande a l'hote de trancher.
  return null
}

/**
 * LES RECONDUCTIONS A PROPOSER, jamais a ecrire.
 *
 * @param {Array}  occurrences  toutes les occurrences du bien
 * @param {Object} options      { aujourdHui, horizonJours }
 * @returns {Array} propositions { nom, recurrence, depuis, debut, fin, ... }
 */
function reconductionsAProposer (occurrences, options = {}) {
  const { aujourdHui, horizonJours = 365 } = options
  if (!estJourISO(aujourdHui)) return []
  const limite = decaler(aujourdHui, horizonJours)
  const parSegment = new Map()
  for (const e of occurrences || []) {
    const cle = cleSegment(e.nom)
    if (!cle) continue
    if (!parSegment.has(cle)) parSegment.set(cle, [])
    parSegment.get(cle).push(e)
  }

  const out = []
  for (const [cle, liste] of parSegment) {
    const triees = [...liste].sort((a, b) => a.date_debut.localeCompare(b.date_debut))
    const derniere = triees[triees.length - 1]
    if (derniere.recurrence === RECURRENCES.PONCTUELLE) continue
    // ⚠ JAMAIS DEPUIS UNE PERIODE PROBABLE (constat M1 de la review de l'etape
    // 3) : ses dates sont devinees, et la proposition les recopierait en dates
    // exactes, sans rappel. Le retour seul (etape 3) couvre ces series.
    if (derniere.dates_probables === true) continue
    // ⚠ ON PART DE LA DERNIERE OCCURRENCE, DONC ON NE PEUT PAS EN REPROPOSER
    // UNE QUI EXISTE. C'est la propriete qui evite le doublon, et elle suffit :
    // si l'edition 2027 est deja saisie, c'est ELLE la derniere, et la
    // proposition vise 2028.
    //
    // ⚠ UNE GARDE EXPLICITE VIVAIT ICI ET NE POUVAIT JAMAIS SE DECLENCHER —
    // trouvee par contre-epreuve, pas en relisant : je l'ai desarmee, et aucun
    // test n'est tombe. Elle testait « existe-t-il une occurrence posterieure a
    // la derniere ? », ce qui est faux par construction. Du code mort qui
    // rassure est pire que pas de code : on croit la regle tenue par lui.
    const anneeSuivante = Number(derniere.date_debut.slice(0, 4)) + 1

    let debut = null
    let fin = null
    let position = null
    if (derniere.recurrence === RECURRENCES.FIXE) {
      debut = `${anneeSuivante}-${derniere.date_debut.slice(5)}`
      // ⚠ LA FIN SE CALCULE PAR LA DUREE, PAS EN SUBSTITUANT L'ANNEE — releve
      // en review. Un evenement a cheval sur le 31 decembre (marche de Noel,
      // reveillon : le cas le plus plausible d'un recurrent) rendait
      // « 2026-12-28 → 2026-01-03 » : des dates INVERSEES, presentees comme
      // valides, pre-remplies dans le formulaire, et refusees en 400 au moment
      // de confirmer. L'hote n'avait aucun moyen de comprendre.
      fin = estJourISO(debut)
        ? decaler(debut, ecartJours(derniere.date_debut, derniere.date_fin)) : null
      // Le 29 fevrier n'existe pas tous les ans : on rend `null` plutot qu'un
      // 1er mars invente.
      if (!estJourISO(debut) || !estJourISO(fin)) { debut = null; fin = null }
    } else {
      debut = memePositionAnneeSuivante(derniere.date_debut)
      // La duree se conserve : c'est elle que l'hote a choisie.
      if (debut) {
        fin = decaler(debut, ecartJours(derniere.date_debut, derniere.date_fin))
        position = positionDansLeMois(derniere.date_debut)
      }
    }
    // Trop loin dans l'avenir : on ne saoule pas l'hote onze mois a l'avance.
    if (debut && debut > limite) continue
    // ⚠ ET JAMAIS DANS LE PASSE — releve en review. Seule la borne HAUTE etait
    // testee : un evenement de 2024 jamais reconduit faisait proposer son
    // edition 2025, sous le titre « leur prochaine edition approche ».
    // Confirmer aurait ecrit une occurrence revolue, qui repollue la reference
    // du bien — et `creerEvenement` n'interdit pas les dates passees, parce
    // qu'une occurrence PASSEE est precisement ce qui donne son historique a
    // un evenement. C'est donc ici que ça se tranche.
    if (debut && debut < aujourdHui) continue

    out.push({
      segment: cle,
      nom: derniere.nom,
      recurrence: derniere.recurrence,
      parent_segment: derniere.parent_segment || null,
      depuis: { id: derniere.id, debut: derniere.date_debut, fin: derniere.date_fin },
      debut,
      fin,
      position,
      // ⚠ « JE NE SAIS PAS PROPOSER » EST UNE REPONSE. Le 29 fevrier, ou un
      // cinquieme samedi qui n'existe pas l'annee suivante : on le DIT, et
      // l'hote saisit les dates lui-meme.
      non_calculable: debut ? null : (derniere.recurrence === RECURRENCES.FIXE
        ? 'date_absente_l_annee_suivante'
        : 'position_absente_l_annee_suivante')
    })
  }
  return out.sort((a, b) => String(a.debut || '9999').localeCompare(String(b.debut || '9999')))
}

// ─── ETAPE 2 DU SOUS-LOT 4d : LE RETOUR SEUL, LES DATES, L'INTERRUPTEUR ──────
// Spec : docs/specs/spec-yf-ecran-evenements.md §19.9 (decisions 7, 8 et 9).

const annee = (iso) => Number(String(iso).slice(0, 4))
const croise = (e, debut, fin) => e.date_debut <= fin && e.date_fin >= debut

/**
 * PUR. L'edition qui doit revenir seule, ou null.
 *
 * ⚠ LA DERNIERE EDITION DECIDE, comme a la reconduction proposee : si l'hote a
 * fixe lui-meme l'edition de l'an prochain, c'est elle la derniere, et l'on vise
 * l'annee d'apres. Une derniere edition « une seule fois » ne fait rien
 * revenir ; une « date variable » revient par `prochaineEditionVariable`.
 *
 * ⚠ LES ANNEES REVOLUES SE SAUTENT. Une serie dont la derniere edition date de
 * 2024 ne fait pas creer 2025 : seule compte l'edition dont une nuit au moins
 * est a venir. Et un 29 fevrier attend l'annee qui en a un — jamais un 1er mars
 * invente, meme regle qu'a la reconduction proposee.
 *
 * @param serie        les editions d'UN evenement (meme cle de segment)
 * @param aujourdHui   'YYYY-MM-DD', le jour a Paris
 * @returns { depuis, debut, fin } | null
 */
function prochaineEditionFixe (serie, aujourdHui) {
  if (!estJourISO(aujourdHui)) return null
  const triees = (serie || [])
    .filter(e => e && estJourISO(e.date_debut) && estJourISO(e.date_fin))
    .sort((a, b) => a.date_debut.localeCompare(b.date_debut))
  const derniere = triees[triees.length - 1]
  if (!derniere || derniere.recurrence !== RECURRENCES.FIXE) return null
  // ⚠ UNE PERIODE PROBABLE N'EST PAS UNE DATE (constat M2 de la review de
  // l'etape 3) : la recopier ferait des dates devinees des dates exactes.
  if (derniere.dates_probables === true) return null
  const duree = ecartJours(derniere.date_debut, derniere.date_fin)
  const limite = unAnPlusTard(aujourdHui)
  const jourDuMois = derniere.date_debut.slice(5)
  // Bornee par l'annee de la limite : pas de boucle sans fin sur une donnee
  // aberrante.
  for (let an = annee(derniere.date_debut) + 1; an <= annee(limite); an++) {
    const debut = `${an}-${jourDuMois}`
    if (!estJourISO(debut)) continue
    if (debut > limite) return null
    const fin = decaler(debut, duree)
    if (fin < aujourdHui) continue
    return { depuis: derniere, debut, fin }
  }
  return null
}

// ─── ETAPE 3 DU SOUS-LOT 4d : LA DATE VARIABLE, SA PERIODE PROBABLE ──────────
// Spec : docs/specs/spec-yf-ecran-evenements.md §19.11 (decisions 11 a 14).
// Mot de Thierry (8 decembre 2026) : « on va mettre le tarif haut sur plusieurs
// dates en attendant d'avoir la date precise et de descendre les prix ».
// L'edition revient donc SEULE, sur une periode plus large que l'evenement :
// toutes ses nuits sont des nuits de l'evenement pour le moteur. Le jour du
// rappel, l'hote resserre (« Modifier les dates ») et les nuits qui sortent
// redeviennent ordinaires.

// Decision 12 (hypothese annoncee) : une semaine de chaque cote.
const MARGE_PROBABLE_JOURS = 7
// Decision 13 (hypothese annoncee) : trois mois avant le debut.
const RAPPEL_MOIS_AVANT = 3

/**
 * PUR. La periode probable de l'edition de l'annee `an`, d'apres l'edition
 * precedente (ses VRAIES dates : `prochaineEditionVariable` ne part jamais
 * d'une edition encore probable).
 *
 * ⚠ LE CENTRE EST LA PLACE DANS LE MOIS, pas le meme jour : un festival du
 * 2e samedi de juillet reste le 2e samedi (regle de la reconduction proposee
 * depuis le 13 septembre 2026). Si cette place n'existe pas l'annee visee (un
 * 5e samedi), on prend les memes jours du calendrier — la periode est de toute
 * facon elargie, et l'hote la resserrera.
 * ⚠ LA MARGE EST RABOTEE plutot que de produire une periode que `valider`
 * refuserait (200 jours au plus) : un evenement de 195 jours garde 2 jours de
 * chaque cote.
 */
function periodeProbable (derniere, an) {
  if (!derniere || !estJourISO(derniere.date_debut) || !estJourISO(derniere.date_fin)) return null
  const duree = ecartJours(derniere.date_debut, derniere.date_fin)
  if (duree < 0) return null
  let centre = memePositionEnAnnee(derniere.date_debut, an)
  let repli = false
  if (!centre) {
    centre = `${an}${derniere.date_debut.slice(4)}`
    if (!estJourISO(centre)) centre = `${an}-02-28`
    repli = true
  }
  const place = DUREE_MAX_JOURS - (duree + 1)
  const marge = Math.max(0, Math.min(MARGE_PROBABLE_JOURS, Math.floor(place / 2)))
  return { debut: decaler(centre, -marge), fin: decaler(centre, duree + marge), marge, repli }
}

/** `iso` moins `n` mois, le jour ramene au dernier d'un mois plus court. */
function moisAvant (iso, n) {
  let an = Number(iso.slice(0, 4))
  let mois = Number(iso.slice(5, 7)) - n
  while (mois < 1) { mois += 12; an-- }
  const dernier = new Date(Date.UTC(an, mois, 0)).getUTCDate()
  const jour = Math.min(Number(iso.slice(8, 10)), dernier)
  return `${an}-${String(mois).padStart(2, '0')}-${String(jour).padStart(2, '0')}`
}

/** PUR. Le rappel propose : 3 mois avant `debut`, au plus tot aujourd'hui. */
function rappelParDefaut (debut, aujourdHui) {
  if (!estJourISO(debut)) return null
  const r = moisAvant(debut, RAPPEL_MOIS_AVANT)
  return estJourISO(aujourdHui) && r < aujourdHui ? aujourdHui : r
}

/**
 * PUR. L'edition probable qui doit revenir seule, ou null. Le pendant de
 * `prochaineEditionFixe`, memes regles : la derniere edition decide, les annees
 * revolues se sautent, et l'edition revient des que son DEBUT (celui de la
 * periode probable, qui est tarifee) entre dans les 12 mois.
 *
 * ⚠ UNE DERNIERE EDITION ENCORE PROBABLE NE FAIT RIEN REVENIR : on n'empile pas
 * une periode probable sur une periode probable — chaque annee elargirait de
 * deux semaines une date que personne n'a jamais vue.
 *
 * @returns { depuis, debut, fin, rappel } | null
 */
function prochaineEditionVariable (serie, aujourdHui) {
  if (!estJourISO(aujourdHui)) return null
  const triees = (serie || [])
    .filter(e => e && estJourISO(e.date_debut) && estJourISO(e.date_fin))
    .sort((a, b) => a.date_debut.localeCompare(b.date_debut))
  const derniere = triees[triees.length - 1]
  if (!derniere || derniere.recurrence !== RECURRENCES.AJUSTABLE) return null
  // Une periode probable PAS FINIE attend l'hote : rien ne revient par-dessus.
  if (triees.some(e => e.dates_probables === true && e.date_fin >= aujourdHui)) return null
  // ⚠ LA SOURCE EST LA DERNIERE EDITION AUX VRAIES DATES (constat B1 de la
  // review de l'etape 3). Une periode probable que l'hote n'a jamais resserree
  // ne sert jamais de source — ses dates sont devinees — et, une fois finie,
  // elle ne BLOQUE plus la serie : sans cela, un rappel ignore arretait le
  // retour pour toujours.
  const reelles = triees.filter(e => e.dates_probables !== true)
  const source = reelles[reelles.length - 1]
  if (!source) return null
  const limite = unAnPlusTard(aujourdHui)
  // `+ 1` : la marge peut faire commencer la periode l'annee d'avant (un
  // evenement du 3 janvier a une periode probable des le 27 decembre).
  for (let an = annee(source.date_debut) + 1; an <= annee(limite) + 1; an++) {
    const p = periodeProbable(source, an)
    if (!p) return null
    if (p.debut > limite) return null
    if (p.fin < aujourdHui) continue
    // ⚠ JAMAIS SUR UNE EDITION QUI EXISTE (la source d'un evenement de presque
    // un an, ou la periode probable passee de cette annee-la) : elles
    // fusionneraient a l'ecran.
    if (triees.some(e => croise(e, p.debut, p.fin))) continue
    return { depuis: source, debut: p.debut, fin: p.fin, rappel: rappelParDefaut(p.debut, aujourdHui) }
  }
  return null
}

/**
 * Cree l'edition qui doit revenir seule, s'il y en a une — a date fixe
 * (etape 2), ou sur une periode probable avec son rappel (etape 3). Passe par
 * `creerEvenement`, donc par ses controles (bien du compte, nom, duree).
 * ⚠ UN DOUBLON N'EST PAS UNE PANNE : deux passages concurrents visent la meme
 * edition, l'index unique (bien, nom, debut) en laisse passer une — elle est la.
 */
async function faireRevenirLaSerie (supabase, { userId, propertyId, serie, aujourdHui }) {
  const fixe = prochaineEditionFixe(serie, aujourdHui)
  const variable = fixe ? null : prochaineEditionVariable(serie, aujourdHui)
  const p = fixe || variable
  if (!p) return { creee: null }
  try {
    const creee = await creerEvenement(supabase, {
      userId: userId || p.depuis.user_id,
      propertyId,
      nom: p.depuis.nom,
      debut: p.debut,
      fin: p.fin,
      recurrence: fixe ? RECURRENCES.FIXE : RECURRENCES.AJUSTABLE,
      parent_segment: p.depuis.parent_segment || null,
      reconduitDe: p.depuis.id,
      automatique: true,
      ...(variable ? { datesProbables: true, rappel: variable.rappel } : {})
    })
    return { creee }
  } catch (e) {
    if (/doublon/.test(e.message)) return { creee: null, deja: true }
    throw e
  }
}

function controlerAppel (supabase, propertyId, id) {
  if (!supabase) throw new Error('[yield-events] supabase requis')
  if (!propertyId || !UUID_RE.test(String(propertyId))) throw new Error('[yield-events] propertyId invalide')
  if (!id || !UUID_RE.test(String(id))) throw new Error('[yield-events] id invalide')
}

/** L'edition visee et toute sa serie, lues sur le bien de la garde. */
async function editionEtSerie (supabase, propertyId, id) {
  const toutes = await toutesLesOccurrences(supabase, propertyId)
  const x = toutes.find(e => String(e.id) === String(id))
  if (!x) throw new Error('[yield-events] evenement introuvable')
  return { x, serie: toutes.filter(e => e.segment === x.segment) }
}

/**
 * MODIFIER LES DATES d'une edition. L'identifiant et le nom restent : la cle de
 * segment, donc les reglages par position, suivent.
 *
 * ⚠ DECISION 9 (Thierry, 7 decembre 2026) : sur un evenement a date fixe, la
 * chaine des editions creees seules qui SUIT celle-ci reprend les nouveaux jours,
 * au meme ecart d'annees — jusqu'a la premiere edition de l'hote, et sans
 * toucher une edition deja commencee. Celle qu'on modifie ici devient fixee par
 * l'hote (`reconduit_auto` a false).
 *
 * ⚠ LE BIEN FILTRE TOUT, comme a la suppression : la garde de l'endpoint a
 * verifie le BIEN, un id devine ne touche rien d'un autre compte.
 *
 * @returns { evenement, suivies: [{ id, debut, fin }], non_suivies: [{ id, debut, fin, motif }] }
 */
async function modifierDates (supabase, options = {}) {
  const { propertyId, id, aujourdHui } = options
  controlerAppel(supabase, propertyId, id)
  const { x, serie } = await editionEtSerie(supabase, propertyId, id)
  const v = valider({ nom: x.nom, debut: options.debut, fin: options.fin,
    recurrence: x.recurrence, parent_segment: x.parent_segment })
  // ⚠ DEUX EDITIONS D'UN MEME EVENEMENT NE SE CHEVAUCHENT PAS : a l'ecran elles
  // fusionneraient en une, et l'une des deux deviendrait insaisissable.
  if (serie.some(e => e.id !== x.id && croise(e, v.debut, v.fin))) {
    throw new Error('[yield-events] chevauche une autre edition')
  }

  const plan = []
  const nonSuivies = []
  if (x.recurrence === RECURRENCES.FIXE) {
    const duree = ecartJours(v.debut, v.fin)
    // ⚠ SEULE LA CHAINE QUI SUIT x (constat 3 de la review du 7 decembre 2026) :
    // les editions revenues seules qui viennent APRES x, jusqu'a la premiere
    // edition de l'hote. Au-dela, une edition revenue seule descend de cette
    // edition-la, pas de x : la deplacer contredirait ce que l'hote a fixe.
    // ⚠ ET UNE EDITION DEJA COMMENCEE NE SUIT PAS : ses prix vivent deja (meme
    // regle qu'au retrait, decision 8). La chaine s'arrete la.
    const suiveuses = []
    const apres = serie.filter(y => y.id !== x.id && y.date_debut > x.date_debut)
      .sort((a, b) => a.date_debut.localeCompare(b.date_debut))
    for (const y of apres) {
      if (y.reconduit_auto !== true) break
      if (estJourISO(aujourdHui) && y.date_debut <= aujourdHui) {
        nonSuivies.push({ id: y.id, debut: y.date_debut, fin: y.date_fin, motif: 'deja_commencee' })
        break
      }
      suiveuses.push(y)
    }
    for (const y of suiveuses) {
      const debut = `${annee(v.debut) + annee(y.date_debut) - annee(x.date_debut)}-${v.debut.slice(5)}`
      if (!estJourISO(debut)) {
        nonSuivies.push({ id: y.id, debut: y.date_debut, fin: y.date_fin, motif: 'date_absente_cette_annee' })
        continue
      }
      plan.push({ y, debut, fin: decaler(debut, duree) })
    }
    // ⚠ LA PLACE SE VERIFIE SUR L'ETAT FINAL : l'edition modifiee a ses
    // nouvelles dates, les suiveuses les leurs, les autres restent.
    for (const p of [...plan]) {
      const finales = serie.filter(e => e.id !== p.y.id).map(e => {
        if (e.id === x.id) return { date_debut: v.debut, date_fin: v.fin }
        const q = plan.find(z => z.y.id === e.id)
        return q ? { date_debut: q.debut, date_fin: q.fin } : e
      })
      if (finales.some(e => croise(e, p.debut, p.fin))) {
        plan.splice(plan.indexOf(p), 1)
        nonSuivies.push({ id: p.y.id, debut: p.y.date_debut, fin: p.y.date_fin, motif: 'chevaucherait' })
      }
    }
  }

  const patch = { date_debut: v.debut, date_fin: v.fin }
  // N'envoyer la colonne que si elle existe (ligne lue avec elle) : sur une
  // base sans la migration, la correction de dates passe quand meme.
  if (x.reconduit_auto === true) patch.reconduit_auto = false
  // ⚠ RESSERRER EST LE GESTE ATTENDU PAR LE RAPPEL (decision 14) : les dates
  // ne sont plus probables, l'alerte d'Aujourd'hui s'eteint.
  if (x.dates_probables === true) patch.dates_probables = false
  const { data, error } = await supabase.from(TABLE).update(patch)
    .eq('property_id', propertyId).eq('id', x.id).select('id, nom, date_debut, date_fin, recurrence').maybeSingle()
  if (error) {
    if (String(error.code) === '23505') {
      throw new Error(`[yield-events] doublon : « ${x.nom} » commence deja le ${v.debut}`)
    }
    throw new Error(`[yield-events] ecriture : ${error.message}`)
  }
  if (!data) throw new Error('[yield-events] evenement introuvable')

  const suivies = []
  for (const p of plan) {
    // ⚠ `reconduit_auto = true` EST RE-EXIGE A L'ECRITURE : si l'hote a fixe
    // cette edition entre-temps (autre onglet), elle ne bouge plus.
    const { data: d2, error: e2 } = await supabase.from(TABLE)
      .update({ date_debut: p.debut, date_fin: p.fin })
      .eq('property_id', propertyId).eq('id', p.y.id).eq('reconduit_auto', true)
      .select('id').maybeSingle()
    if (e2 || !d2) {
      if (e2) console.error('[yield-events] edition suiveuse non deplacee', p.y.id, e2.message)
      nonSuivies.push({ id: p.y.id, debut: p.y.date_debut, fin: p.y.date_fin,
        motif: e2 ? 'ecriture_impossible' : 'fixee_entre_temps' })
    } else {
      suivies.push({ id: p.y.id, debut: p.debut, fin: p.fin })
    }
  }
  return { evenement: { ...data, segment: cleSegment(data.nom) }, suivies, non_suivies: nonSuivies }
}

/**
 * L'INTERRUPTEUR « Revient chaque annee », et la sorte de dates.
 *
 * ⚠ IL VAUT POUR L'EVENEMENT, PAS POUR UNE EDITION : la recurrence est posee
 * sur TOUTES les editions de la serie. Sinon la derniere — celle qui decide du
 * retour — pourrait dire l'inverse de ce que l'hote vient de regler.
 *
 * ⚠ DECISION 8 (Thierry, 7 decembre 2026) : en coupant, les editions creees
 * SEULES et PAS ENCORE COMMENCEES sont retirees, celle qu'on regle comprise ;
 * en changeant de sorte (etape 3), celles de l'autre sorte. Une edition en
 * cours ne l'est jamais : ses prix vivent deja. Ce retrait se
 * CONFIRME : sans `confirme.retirees` egal au nombre calcule maintenant, rien
 * n'est ecrit et la liste revient (`a_confirmer`).
 *
 * En rallumant (l'une ou l'autre sorte), l'edition suivante est creee tout de
 * suite si elle tombe dans les 12 mois — sans attendre le passage du cron.
 */
async function changerRecurrence (supabase, options = {}) {
  const { propertyId, id, aujourdHui, confirme } = options
  controlerAppel(supabase, propertyId, id)
  const rec = String(options.recurrence ?? '')
  if (!Object.values(RECURRENCES).includes(rec)) {
    throw new Error(`[yield-events] recurrence inconnue : ${rec}`)
  }
  if (!estJourISO(aujourdHui)) throw new Error('[yield-events] aujourdHui invalide')
  const { x, serie } = await editionEtSerie(supabase, propertyId, id)
  // ⚠ TOUTE LA SERIE, Y COMPRIS L'EDITION QU'ON REGLE (constat 1 de la review
  // du 7 decembre 2026). L'ecran ne montre que les 12 prochains mois : des que
  // l'edition saisie par l'hote est passee, la seule visible est celle revenue
  // seule — c'est donc depuis ELLE que l'hote coupe. La restreindre aux editions
  // posterieures laissait le cas le plus courant sans effet.
  // ⚠ LE RETRAIT SUIT LA SORTE DEPUIS L'ETAPE 3 (spec §19.11.1) : une date
  // variable revient seule elle aussi, sur une periode probable. Couper retire
  // les deux ; passer a « date fixe » retire les editions PROBABLES creees
  // seules ; passer a « date variable » retire celles a dates exactes. Une
  // edition creee seule qui a deja la bonne sorte reste.
  const deLaMauvaiseSorte = (y) => rec === RECURRENCES.PONCTUELLE ||
    (rec === RECURRENCES.FIXE ? y.dates_probables === true : y.dates_probables !== true)
  const retirees = serie
    .filter(y => y.reconduit_auto === true && y.date_debut > aujourdHui && deLaMauvaiseSorte(y))
    .sort((a, b) => a.date_debut.localeCompare(b.date_debut))
    .map(y => ({ id: y.id, debut: y.date_debut, fin: y.date_fin, ...(y.dates_probables === true ? { probable: true } : {}) }))
  // ⚠ UNE PERIODE PROBABLE QUI RESTERAIT SOUS UNE AUTRE SORTE (constat M2) :
  // creee par l'hote, ou deja commencee, elle n'est pas retiree — et elle
  // deviendrait une date « fixe » ou « une seule fois » aux dates devinees.
  // On demande d'abord de la resserrer ou de la confirmer.
  if (rec !== RECURRENCES.AJUSTABLE) {
    const ids = new Set(retirees.map(r => String(r.id)))
    const restent = serie.filter(y => y.dates_probables === true && y.date_fin >= aujourdHui && !ids.has(String(y.id)))
    if (restent.length) throw new Error('[yield-events] dates probables a preciser')
  }
  // Rien a retirer : rien a confirmer, meme si l'ecran avait annonce un retrait
  // (l'edition a disparu entre-temps — un geste moins destructeur que prevu).
  const annonce = confirme && typeof confirme === 'object' ? Number(confirme.retirees) : 0
  if (retirees.length && annonce !== retirees.length) {
    return { a_confirmer: true, retirees }
  }

  const ids = serie.map(e => e.id)
  const { error: eU } = await supabase.from(TABLE).update({ recurrence: rec })
    .eq('property_id', propertyId).in('id', ids)
  if (eU) throw new Error(`[yield-events] ecriture : ${eU.message}`)

  // ⚠ LA RECURRENCE D'ABORD, LE RETRAIT ENSUITE. Dans l'autre ordre, un echec
  // entre les deux laisserait une serie « date fixe » sans son edition future :
  // le cron la recreerait des le lendemain, et le geste de l'hote serait defait
  // en silence. Ainsi, au pire, une edition reste visible — et la reponse le dit.
  let retireesFaites = []
  if (retirees.length) {
    const { data, error } = await supabase.from(TABLE).delete()
      .eq('property_id', propertyId).eq('reconduit_auto', true).in('id', retirees.map(r => r.id))
      .select('id')
    if (error) throw new Error(`[yield-events] retrait : ${error.message}`)
    const faits = new Set((data || []).map(r => String(r.id)))
    retireesFaites = retirees.filter(r => faits.has(String(r.id)))
  }

  let creee = null
  let retourDiffere = false
  if (rec !== RECURRENCES.PONCTUELLE) {
    // ⚠ SANS LES EDITIONS RETIREES : la derniere edition decide du retour, et
    // ce ne peut pas etre une edition qui vient de disparaitre.
    const retireesIds = new Set(retireesFaites.map(r => String(r.id)))
    const apres = serie.filter(e => !retireesIds.has(String(e.id))).map(e => ({ ...e, recurrence: rec }))
    // ⚠ LE REGLAGE EST FAIT, QUOI QU'IL ARRIVE A LA CREATION : un echec ici ne
    // le defait pas, et le cron creera l'edition a son prochain passage.
    try {
      creee = (await faireRevenirLaSerie(supabase, { userId: options.userId, propertyId, serie: apres, aujourdHui })).creee
    } catch (e) {
      console.error('[yield-events] retour immediat non cree', propertyId, e.message)
      retourDiffere = true
    }
  }
  return { recurrence: rec, editions: ids.length, retirees: retireesFaites, creee,
    ...(retourDiffere ? { retour_differe: true } : {}) }
}

/** L'edition visee, qui doit etre encore probable. */
async function editionProbable (supabase, propertyId, id) {
  const { x } = await editionEtSerie(supabase, propertyId, id)
  if (x.dates_probables !== true) throw new Error('[yield-events] dates deja connues')
  return x
}

/**
 * « LES DATES SONT LES BONNES » (decision 14). L'etat probable s'eteint, et
 * l'edition devient celle de l'hote, comme apres « Modifier les dates » : elle
 * ne sera plus retiree par l'interrupteur.
 * ⚠ `dates_probables = true` EST RE-EXIGE A L'ECRITURE : deux clics, ou un
 * autre onglet qui a resserre entre-temps, ne rendent pas « fait » deux fois.
 */
async function confirmerDates (supabase, options = {}) {
  const { propertyId, id } = options
  controlerAppel(supabase, propertyId, id)
  const x = await editionProbable(supabase, propertyId, id)
  const { data, error } = await supabase.from(TABLE)
    .update({ dates_probables: false, reconduit_auto: false })
    .eq('property_id', propertyId).eq('id', x.id).eq('dates_probables', true)
    .select('id, nom, date_debut, date_fin').maybeSingle()
  if (error) throw new Error(`[yield-events] ecriture : ${error.message}`)
  if (!data) throw new Error('[yield-events] dates deja connues')
  return { evenement: { ...data, segment: cleSegment(data.nom) } }
}

/**
 * CHANGER LA DATE DE RAPPEL d'une edition probable. Pas dans le passe, pas
 * apres la fin. ⚠ UNE NOUVELLE DATE EST UN NOUVEAU RAPPEL : `rappel_envoye_le`
 * repasse a vide, sinon un rappel deja parti ne repartirait jamais.
 */
async function changerRappel (supabase, options = {}) {
  const { propertyId, id, aujourdHui } = options
  controlerAppel(supabase, propertyId, id)
  if (!estJourISO(aujourdHui)) throw new Error('[yield-events] aujourdHui invalide')
  const x = await editionProbable(supabase, propertyId, id)
  const rappel = validerRappel(options.rappel, x.date_fin, aujourdHui)
  const { data, error } = await supabase.from(TABLE)
    .update({ rappel_le: rappel, rappel_envoye_le: null })
    .eq('property_id', propertyId).eq('id', x.id).eq('dates_probables', true)
    .select('id, nom, date_debut, date_fin, rappel_le').maybeSingle()
  if (error) throw new Error(`[yield-events] ecriture : ${error.message}`)
  if (!data) throw new Error('[yield-events] dates deja connues')
  return { evenement: { ...data, segment: cleSegment(data.nom) } }
}

module.exports = {
  TABLE,
  NOM_MAX,
  DUREE_MAX_JOURS,
  RECURRENCES,
  PARENTS_AUTORISES,
  cleSegment,
  valider,
  evenementsDuBien,
  toutesLesOccurrences,
  creerEvenement,
  supprimerEvenement,
  positionDansLeMois,
  memePositionAnneeSuivante,
  reconductionsAProposer,
  unAnPlusTard,
  prochaineEditionFixe,
  faireRevenirLaSerie,
  modifierDates,
  changerRecurrence,
  MARGE_PROBABLE_JOURS,
  RAPPEL_MOIS_AVANT,
  memePositionEnAnnee,
  periodeProbable,
  rappelParDefaut,
  prochaineEditionVariable,
  validerRappel,
  confirmerDates,
  changerRappel
}
