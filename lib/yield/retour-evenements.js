// lib/yield/retour-evenements.js — LE RETOUR SEUL DES EVENEMENTS, ET LEURS RAPPELS.
// Sous-lot 4d, etapes 2 et 3. Spec : docs/specs/spec-yf-ecran-evenements.md §19.9 et §19.11
// DOC : docs/kb/evenements-yield.md (modif = MEME COMMIT)
//
// Tache du cron, UNE FOIS PAR JOUR DE PARIS. Decisions de Thierry du 2, du 7 et
// du 8 decembre 2026 : un evenement qui « revient chaque annee » revient seul,
// des que son edition suivante entre dans les 12 mois — aux memes dates s'il est
// a date fixe, sur une PERIODE PROBABLE avec un rappel s'il est a date variable.
// Ce module ne decide de rien : il lit, regroupe par evenement, et confie chaque
// serie a `faireRevenirLaSerie` (lib/yield/evenements.js, seul writer de la
// table). Puis il ENVOIE LES RAPPELS DU JOUR (etape 3) : notification et
// e-mail par le point d'envoi unique (`notifier`), une fois par edition.
//
// ⚠ AVANT LE PILOTE YIELDFLOW DANS LE CRON : l'edition creee le matin est
// tarifee dans le meme passage, pas le lendemain.

const { TABLE, RECURRENCES, cleSegment, faireRevenirLaSerie, prochaineEditionFixe, prochaineEditionVariable,
  toutesLesOccurrences } = require('./evenements')
const { sansArchives } = require('../biens-vivants')

const MARQUEUR = 'retour_evenements'
// ⚠ PAGINE PAR CURSEUR (regle 6 du chargement rapide) : PostgREST rend 1000
// lignes SANS erreur, et une serie coupee a la 1000e verrait sa « derniere
// edition » mal designee — donc une edition recreee alors qu'elle existe.
const PAGE = 1000
const BIENS_PAR_LECTURE = 100
// Le cycle entier est plafonne a 60 s ; cette tache, rare et courte, rend la
// main bien avant.
const BUDGET_MS = 10000

function jourDeParis (instant) {
  try {
    return new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Paris' }).format(instant)
  } catch (e) {
    return null
  }
}

const COLONNES_LECTURE = 'id, user_id, property_id, nom, date_debut, date_fin, recurrence, parent_segment'
const colonneAbsente = (e) => !!e && (String(e.code) === '42703' ||
  /dates_probables|rappel_le|rappel_envoye_le/.test(e.message || ''))

// Toutes les lignes, par curseur. `colonnes` : la liste a lire ; `filtrer` :
// les filtres de la lecture (les rappels n'en lisent qu'une petite partie).
async function lireParCurseur (sb, colonnes, filtrer = (q) => q) {
  const lignes = []
  let apres = null
  for (;;) {
    let q = filtrer(sb.from(TABLE).select(colonnes)).order('id').limit(PAGE)
    if (apres) q = q.gt('id', apres)
    const { data, error } = await q
    if (error) return { error }
    const page = data || []
    lignes.push(...page)
    if (page.length < PAGE) return { lignes }
    apres = page[page.length - 1].id
  }
}

async function lireToutes (sb) {
  // ⚠ `dates_probables` SI ELLE EXISTE : sans elle, une serie dont la derniere
  // edition est probable passerait pour « due » — la relecture fraiche, plus
  // bas, la remettrait d'aplomb, mais au prix d'une lecture par serie et par
  // jour. Sans la migration, on lit comme a l'etape 2.
  let r = await lireParCurseur(sb, `${COLONNES_LECTURE}, dates_probables`)
  if (colonneAbsente(r.error)) r = await lireParCurseur(sb, COLONNES_LECTURE)
  if (r.error) throw new Error(`lecture des evenements : ${r.error.message}`)
  return r.lignes
}

async function biensVivants (sb, ids) {
  const vivants = new Set()
  for (let i = 0; i < ids.length; i += BIENS_PAR_LECTURE) {
    const { data, error } = await sansArchives(sb.from('properties').select('id')
      .in('id', ids.slice(i, i + BIENS_PAR_LECTURE)))
    if (error) throw new Error(`lecture des biens : ${error.message}`)
    for (const b of data || []) vivants.add(String(b.id))
  }
  return vivants
}

/**
 * @param results  le bilan du cron (`errors` y recoit les echecs)
 * @param deps     { supabase, now?, forcer? }
 */
async function faireRevenirLesEvenements (results, deps = {}) {
  const sb = deps.supabase
  if (!sb) return { skipped: 'pas_de_client' }
  const maintenant = deps.now || (() => Date.now())
  const t0 = maintenant()
  const auj = jourDeParis(new Date(t0))
  if (!auj) return { skipped: 'fuseau_illisible' }

  const bilan = await leRetour(results, { sb, auj, t0, maintenant, forcer: deps.forcer })
  // ─── Les rappels du jour (etape 3), A LEUR PROPRE CADENCE ─────────────────
  // ⚠ PAS AVEC LE RETOUR, QUI TOURNE VERS MINUIT (constat B2 de la review de
  // l'etape 3) : par defaut personne n'a d'heures calmes, et la notification
  // sonnait au milieu de la nuit. Le retour reste au premier passage du jour
  // (l'edition creee est tarifee avant le pilote) ; les rappels attendent 9 h,
  // l'heure des relances menage.
  try {
    bilan.rappels = await lesRappels(results, { sb, auj, t0, maintenant, forcer: deps.forcer, notifier: deps.notifier })
  } catch (e) {
    bilan.rappels = { erreur: e.message }
    results?.errors?.push({ context: MARQUEUR_RAPPELS, error: e.message })
  }
  return bilan
}

// Le marqueur du jour : `null` si la tache doit tourner, sinon la raison de ne
// pas tourner. ⚠ POSE AVANT LE TRAVAIL (meme raison qu'au rattrapage des
// revenus) : une invocation tuee en route ne doit pas faire repartir la tache
// a chaque tick de 5 minutes.
async function prendreLeJour (results, sb, marqueur, auj, t0, forcer) {
  if (!forcer) {
    const { data: m, error: eM } = await sb.from('cron_logs')
      .select('last_run').eq('id', marqueur).maybeSingle()
    if (eM) return 'marqueur_illisible'
    if (m && m.last_run && jourDeParis(new Date(m.last_run)) === auj) return 'deja_fait_aujourdhui'
  }
  const { error: eMarq } = await sb.from('cron_logs').upsert({
    id: marqueur, last_run: new Date(t0).toISOString(),
    total_messages: 0, total_replies: 0, errors: []
  }, { onConflict: 'id' })
  if (eMarq) {
    results?.errors?.push({ context: marqueur, error: 'marqueur: ' + eMarq.message })
    return 'marqueur_non_ecrit'
  }
  return null
}

async function leRetour (results, { sb, auj, t0, maintenant, forcer }) {
  // ─── La cadence : une fois par jour de Paris ──────────────────────────────
  // Au pire, le travail du jour attend le lendemain — et le lendemain refait
  // exactement le meme calcul.
  const raison = await prendreLeJour(results, sb, MARQUEUR, auj, t0, forcer)
  if (raison) return { skipped: raison }

  const lignes = await lireToutes(sb)
  // Regroupees par bien, puis par evenement (la cle de segment : deux
  // orthographes du meme nom forment la meme serie, comme partout ailleurs).
  const series = new Map()
  for (const l of lignes) {
    const cle = cleSegment(l.nom)
    if (!cle || !l.property_id) continue
    const k = `${l.property_id}|${cle}`
    if (!series.has(k)) series.set(k, { propertyId: String(l.property_id), lignes: [] })
    series.get(k).lignes.push(l)
  }
  // Seules les series dont une edition doit revenir comptent : le reste ne
  // coute pas une lecture de plus.
  const revient = (l) => l.recurrence === RECURRENCES.FIXE || l.recurrence === RECURRENCES.AJUSTABLE
  const dues = [...series.values()].filter(s => s.lignes.some(revient) &&
    (prochaineEditionFixe(s.lignes, auj) || prochaineEditionVariable(s.lignes, auj)))
  const bilan = { series: series.size, dues: dues.length, creees: 0, deja: 0, archives: 0, erreurs: 0 }
  const arret = await faireRevenirLesDues(results, { sb, dues, auj, t0, maintenant, bilan })
  return arret || bilan
}

async function faireRevenirLesDues (results, { sb, dues, auj, t0, maintenant, bilan }) {
  if (!dues.length) return null
  // ⚠ UN BIEN ARCHIVE NE RECOIT RIEN : ses evenements restent, mais rien ne
  // revient pour un logement qui ne se loue plus.
  const vivants = await biensVivants(sb, [...new Set(dues.map(s => s.propertyId))])
  let sansEtape3 = false
  for (const s of dues) {
    if (maintenant() - t0 > BUDGET_MS) { bilan.budget_atteint = true; break }
    if (!vivants.has(s.propertyId)) { bilan.archives++; continue }
    // Sans les colonnes de l'etape 3, les dates variables attendent ; les
    // dates FIXES, elles, reviennent toujours (constat M4).
    const variable = s.lignes.some(l => l.recurrence === RECURRENCES.AJUSTABLE)
    if (sansEtape3 && variable) { bilan.variables_en_attente = (bilan.variables_en_attente || 0) + 1; continue }
    try {
      // ⚠ LA SERIE SE RELIT JUSTE AVANT D'ECRIRE (constat 8 de la review du
      // 7 decembre 2026). La lecture de toute la table est un instantane : si
      // l'hote a coupe l'interrupteur ou deplace la derniere edition depuis, on
      // recreerait d'apres une serie perimee — et l'index unique ne l'arreterait
      // pas (autre date, ou ligne supprimee). Une lecture par serie DUE : rare.
      const cle = cleSegment(s.lignes[0].nom)
      const fraiche = (await toutesLesOccurrences(sb, s.propertyId)).filter(e => e.segment === cle)
      const userId = s.lignes[0].user_id
      const r = await faireRevenirLaSerie(sb, { userId, propertyId: s.propertyId, serie: fraiche, aujourdHui: auj })
      if (r.creee) {
        bilan.creees++
        console.log(`[retour-evenements] ${s.propertyId} : « ${r.creee.nom} » ${r.creee.date_debut} -> ${r.creee.date_fin}`)
      } else if (r.deja) bilan.deja++
    } catch (e) {
      // ⚠ LA COLONNE ABSENTE ARRETE LA TACHE, SANS UNE ERREUR PAR SERIE : la
      // migration n'est pas passee, chaque essai echouerait pareil.
      if (/reconduit_auto/.test(e.message)) {
        results?.errors?.push({ context: MARQUEUR, error: 'colonne reconduit_auto absente : migration 2026-12-07' })
        return { ...bilan, skipped: 'colonne_absente' }
      }
      // ⚠ CELLES DE L'ETAPE 3 N'ARRETENT QUE LES DATES VARIABLES (constat M4 de
      // la review) : un `return` ici empechait aussi les dates fixes suivantes
      // de revenir. Dit une fois, puis les series variables sont sautees.
      if (/dates_probables|rappel_le/.test(e.message)) {
        if (!sansEtape3) results?.errors?.push({ context: MARQUEUR, error: 'colonnes dates_probables / rappel_le absentes : migration 2026-12-08' })
        sansEtape3 = true
        bilan.variables_en_attente = (bilan.variables_en_attente || 0) + 1
        continue
      }
      bilan.erreurs++
      results?.errors?.push({ context: MARQUEUR, bien: s.propertyId, error: e.message })
    }
  }
  return null
}

// ─── LES RAPPELS (etape 3, decision 5 de Thierry du 2 decembre 2026) ─────────
const CODE_RAPPEL = 'dates_evenement'
const MARQUEUR_RAPPELS = 'rappels_evenements'
// L'heure des relances menage : un rappel non urgent ne reveille personne.
const HEURE_RAPPELS = 9

function heureDeParis (instant) {
  try {
    return Number(new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Paris', hour: '2-digit', hourCycle: 'h23' }).format(instant))
  } catch (e) {
    return null
  }
}

async function lesRappels (results, { sb, auj, t0, maintenant, forcer, notifier }) {
  if (!forcer) {
    const h = heureDeParis(new Date(t0))
    if (h == null || h < HEURE_RAPPELS) return { skipped: 'avant_l_heure' }
  }
  const raison = await prendreLeJour(results, sb, MARQUEUR_RAPPELS, auj, t0, forcer)
  if (raison) return { skipped: raison }
  // ⚠ LA TRACE DU JOUR VIT SUR LE MARQUEUR. Vecu le 10 decembre 2026,
  // premier rappel reel : marque parti a 9 h, l'hote n'a recu ni notification
  // ni e-mail, et rien ne permettait de savoir pourquoi — le code ne retenait
  // les erreurs d'un rappel parti NULLE PART, et `results.errors` (la ligne
  // `agent-ai` de cron_logs) n'aurait de toute facon pas survecu au passage
  // suivant. Le marqueur `rappels_evenements`, lui, n'est reecrit que le
  // lendemain (prendreLeJour le remet a vide).
  // ⚠ ET CHAQUE RAPPEL DU, PAS SEULEMENT LES ACCROCS (review, constat 1) : un
  // e-mail accepte par Brevo, ou jamais tente (canal decoche, pas d'adresse),
  // ne rend AUCUNE erreur. Seul le compte par canal le dit : `emails: 0` sans
  // erreur = pas tente ; `emails: 1` = accepte, chercher en aval. Une ecriture
  // les jours ou un rappel etait du — un par edition probable et par an.
  let bilan
  try {
    bilan = await envoyerLesRappels(results, { sb, auj, t0, maintenant, notifier })
  } catch (e) {
    // Le jour est pris : sans trace, le marqueur dirait « rien a signaler »
    // alors que rien n'est parti (constat 3).
    await ecrireLaTrace(results, sb, [{ quoi: 'echec', erreur: String(e.message).slice(0, 120) }])
    throw e
  }
  if (bilan.dus > 0) {
    const { trace, tronque } = bilan.trace
    await ecrireLaTrace(results, sb, [{ quoi: 'bilan', ...bilan, budget_atteint: !!bilan.budget_atteint, tronque }, ...trace])
  }
  return bilan
}

// ⚠ LA DERNIERE ECRITURE GAGNE (constat 4, accepte) : deux passages
// simultanes — une invocation manuelle, une double livraison du cron — se
// partagent les rappels sans en envoyer deux fois, mais chacun ecrit SA trace.
async function ecrireLaTrace (results, sb, trace) {
  const { error } = await sb.from('cron_logs').update({ errors: trace }).eq('id', MARQUEUR_RAPPELS)
  if (error) results?.errors?.push({ context: MARQUEUR_RAPPELS, error: 'trace : ' + error.message })
}

// Ce que la trace garde d'un envoi : des COMPTES et des CODES d'erreur, jamais
// une adresse ni un texte. Assez pour savoir quel canal a manque.
const TRACE_MAX = 50
function resumeDeLEnvoi (b) {
  if (!b) return {}
  return {
    destinataires: Number.isFinite(b.destinataires) ? b.destinataires : null,
    push: b.push || 0, emails: b.emails || 0, sms: b.sms || 0,
    en_attente: b.en_attente || 0, sans_canal: b.sans_canal || 0, contacts: b.contacts || 0,
    erreurs: (Array.isArray(b.erreurs) ? b.erreurs : []).slice(0, 10).map(x => String(x).slice(0, 120))
  }
}

/**
 * Le jour du rappel d'une edition probable : notification et e-mail, UNE fois.
 * L'alerte d'Aujourd'hui, elle, n'est pas envoyee : elle se LIT dans l'etat de
 * l'evenement, et s'eteint quand l'hote agit.
 *
 * ⚠ RESERVE AVANT D'ENVOYER : `rappel_envoye_le` est pose si et seulement s'il
 * etait vide. Deux passages concurrents ne previennent pas deux fois — le
 * second ne trouve plus rien a reserver.
 * ⚠ UN ENVOI ENTIEREMENT RATE REND LA RESERVATION : personne n'a ete joint et
 * ce n'est pas un choix de la personne (canaux decoches) — le lendemain
 * reessaie. Un envoi joint ou mis en file pour la fin des heures calmes, lui,
 * est fait.
 */
async function envoyerLesRappels (results, { sb, auj, t0, maintenant, notifier }) {
  const bilan = { dus: 0, envoyes: 0, deja: 0, archives: 0, rendus: 0, perdus: 0, incomplets: 0, erreurs: 0 }
  // La trace du jour (voir lesRappels) : hors du bilan enumerable, qui se
  // compare tel quel. Coupee a TRACE_MAX lignes, et la coupe se compte.
  const trace = []
  const suivi = { trace, tronque: 0 }
  Object.defineProperty(bilan, 'trace', { value: suivi, enumerable: false })
  const noter = (quoi, e, bien, b, extra = {}) => {
    if (trace.length >= TRACE_MAX) { suivi.tronque++; return }
    trace.push({ quoi, evenement: e.id, bien: bien ? bien.id : String(e.property_id), ...resumeDeLEnvoi(b), ...extra })
  }
  // ⚠ PAS UNE PERIODE FINIE (constat B1) : un rappel rendu, ou un bien
  // desarchive, ne repart pas pour un evenement deja passe.
  const r = await lireParCurseur(sb,
    'id, user_id, property_id, nom, date_debut, date_fin, rappel_le',
    q => q.eq('dates_probables', true).lte('rappel_le', auj).gte('date_fin', auj).is('rappel_envoye_le', null))
  if (colonneAbsente(r.error)) return { ...bilan, skipped: 'colonnes_absentes' }
  if (r.error) throw new Error(`lecture des rappels : ${r.error.message}`)
  const dus = r.lignes
  bilan.dus = dus.length
  if (!dus.length) return bilan

  const ids = [...new Set(dus.map(e => String(e.property_id)))]
  const biens = new Map()
  for (let i = 0; i < ids.length; i += BIENS_PAR_LECTURE) {
    const { data, error } = await sansArchives(sb.from('properties').select('id, user_id, name, provider_property_id')
      .in('id', ids.slice(i, i + BIENS_PAR_LECTURE)))
    if (error) throw new Error(`lecture des biens : ${error.message}`)
    for (const b of data || []) biens.set(String(b.id), b)
  }
  const prevenir = notifier || require('../notifications/notifier').notifier

  for (const e of dus) {
    if (maintenant() - t0 > BUDGET_MS) { bilan.budget_atteint = true; break }
    const bien = biens.get(String(e.property_id))
    if (!bien) { bilan.archives++; noter('archive', e, null, null); continue }
    const instant = new Date(maintenant()).toISOString()
    const { data: pris, error: eP } = await sb.from(TABLE).update({ rappel_envoye_le: instant })
      .eq('id', e.id).eq('property_id', bien.id).eq('dates_probables', true).is('rappel_envoye_le', null)
      .select('id').maybeSingle()
    if (eP) {
      bilan.erreurs++
      results?.errors?.push({ context: MARQUEUR_RAPPELS, bien: bien.id, error: eP.message })
      noter('reservation_impossible', e, bien, null, { erreur: String(eP.message).slice(0, 120) })
      continue
    }
    if (!pris) { bilan.deja++; continue }
    let b = null
    try {
      b = await prevenir({
        // ⚠ LE COMPTE EST CELUI DU BIEN, relu ici — jamais une colonne qu'une
        // ligne d'evenement porterait seule (le writer les garde egaux).
        compte: bien.user_id,
        code: CODE_RAPPEL,
        bien: { id: bien.id, ref: bien.provider_property_id || null },
        // `aujourdhui` : l'annee se dit des que la periode n'est pas celle-ci.
        donnees: { bien: bien.name, nom: e.nom, debut: e.date_debut, fin: e.date_fin, aujourdhui: auj },
        chemin: `/apps/yield/evenements?bien=${encodeURIComponent(bien.id)}&evenement=${encodeURIComponent(e.id)}`,
        // Un rappel remplace le precedent du meme evenement, jamais celui d'un autre.
        sujet: `${CODE_RAPPEL}:${e.id}`
      })
    } catch (err) {
      b = { ok: false, erreurs: [err.message] }
    }
    // ⚠ PARTI = QUELQUE CHOSE EST PARTI, OU MIS EN FILE, OU DECOCHE PAR CHOIX
    // (constat M3 de la review) : `ok: false` ne veut pas dire « rien n'est
    // parti » — le point d'envoi le pose aussi sur une exception APRES un envoi
    // reussi, et le rappel serait reparti le lendemain.
    const parti = !!(b && (b.push || b.emails || b.sms || b.en_attente || b.sans_canal))
    if (!parti) {
      // ⚠ RENDUE SEULEMENT SI C'EST ENCORE LA NOTRE : l'hote a pu changer la
      // date de rappel entre-temps (qui remet la colonne a vide).
      const { error: eR } = await sb.from(TABLE).update({ rappel_envoye_le: null }).eq('id', e.id).eq('rappel_envoye_le', instant)
      const pourquoi = ((b && b.erreurs) || []).join(',') || 'personne_joignable'
      // ⚠ UNE REDDITION RATEE SE DIT : le rappel est alors perdu, pas « rendu ».
      if (eR) {
        bilan.perdus++
        results?.errors?.push({ context: MARQUEUR_RAPPELS, bien: bien.id, error: `rappel non parti et non rendu : ${pourquoi} ; ${eR.message}` })
        noter('perdu', e, bien, b)
      } else {
        bilan.rendus++
        results?.errors?.push({ context: MARQUEUR_RAPPELS, bien: bien.id, error: `rappel non parti : ${pourquoi}` })
        noter('rendu', e, bien, b)
      }
      continue
    }
    bilan.envoyes++
    // ⚠ PARTI N'EST PAS « PARTI EN ENTIER » : la notification a pu partir et
    // l'e-mail echouer. Le rappel reste fait — il ne repart pas demain, ce qui
    // est parti ne doit pas sonner deux fois —, mais le canal manquant se dit.
    if ((b && Array.isArray(b.erreurs) && b.erreurs.length) || (b && b.ok === false)) {
      bilan.incomplets++
      results?.errors?.push({ context: MARQUEUR_RAPPELS, bien: bien.id, error: `rappel parti avec erreurs : ${((b && b.erreurs) || []).join(',') || 'ok_false'}` })
      noter('incomplet', e, bien, b)
    } else noter('parti', e, bien, b)
    console.log(`[retour-evenements] rappel ${bien.id} : « ${e.nom} » ${e.date_debut} -> ${e.date_fin}`)
  }
  return bilan
}

module.exports = { faireRevenirLesEvenements, envoyerLesRappels, MARQUEUR, MARQUEUR_RAPPELS, HEURE_RAPPELS, CODE_RAPPEL, jourDeParis, heureDeParis }
