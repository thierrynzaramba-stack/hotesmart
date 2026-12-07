// lib/yield/retour-evenements.js — LE RETOUR SEUL DES EVENEMENTS A DATE FIXE.
// Sous-lot 4d, etape 2. Spec : docs/specs/spec-yf-ecran-evenements.md §19.9
// DOC : docs/kb/evenements-yield.md (modif = MEME COMMIT)
//
// Tache du cron, UNE FOIS PAR JOUR DE PARIS. Decisions de Thierry du 2 et du
// 7 decembre 2026 : un evenement a date fixe qui « revient chaque annee »
// revient seul, des que son edition suivante entre dans les 12 mois. Ce module
// ne decide de rien : il lit, regroupe par evenement, et confie chaque serie a
// `faireRevenirLaSerie` (lib/yield/evenements.js, seul writer de la table).
//
// ⚠ AVANT LE PILOTE YIELDFLOW DANS LE CRON : l'edition creee le matin est
// tarifee dans le meme passage, pas le lendemain.

const { TABLE, RECURRENCES, cleSegment, faireRevenirLaSerie, prochaineEditionFixe, toutesLesOccurrences } = require('./evenements')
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

async function lireToutes (sb) {
  const lignes = []
  let apres = null
  for (;;) {
    let q = sb.from(TABLE)
      .select('id, user_id, property_id, nom, date_debut, date_fin, recurrence, parent_segment')
      .order('id').limit(PAGE)
    if (apres) q = q.gt('id', apres)
    const { data, error } = await q
    if (error) throw new Error(`lecture des evenements : ${error.message}`)
    const page = data || []
    lignes.push(...page)
    if (page.length < PAGE) return lignes
    apres = page[page.length - 1].id
  }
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

  // ─── La cadence : une fois par jour de Paris ──────────────────────────────
  if (!deps.forcer) {
    const { data: m, error: eM } = await sb.from('cron_logs')
      .select('last_run').eq('id', MARQUEUR).maybeSingle()
    if (eM) return { skipped: 'marqueur_illisible' }
    if (m && m.last_run && jourDeParis(new Date(m.last_run)) === auj) return { skipped: 'deja_fait_aujourdhui' }
  }
  // ⚠ MARQUEUR POSE AVANT LE TRAVAIL (meme raison qu'au rattrapage des revenus) :
  // une invocation tuee en route ne doit pas faire repartir la tache a chaque
  // tick de 5 minutes. Au pire, le travail du jour attend le lendemain — et le
  // lendemain refait exactement le meme calcul.
  const { error: eMarq } = await sb.from('cron_logs').upsert({
    id: MARQUEUR, last_run: new Date(t0).toISOString(),
    total_messages: 0, total_replies: 0, errors: []
  }, { onConflict: 'id' })
  if (eMarq) {
    results?.errors?.push({ context: MARQUEUR, error: 'marqueur: ' + eMarq.message })
    return { skipped: 'marqueur_non_ecrit' }
  }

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
  const dues = [...series.values()].filter(s => s.lignes.some(l => l.recurrence === RECURRENCES.FIXE) &&
    prochaineEditionFixe(s.lignes, auj))
  const bilan = { series: series.size, dues: dues.length, creees: 0, deja: 0, archives: 0, erreurs: 0 }
  if (!dues.length) return bilan

  // ⚠ UN BIEN ARCHIVE NE RECOIT RIEN : ses evenements restent, mais rien ne
  // revient pour un logement qui ne se loue plus.
  const vivants = await biensVivants(sb, [...new Set(dues.map(s => s.propertyId))])
  for (const s of dues) {
    if (maintenant() - t0 > BUDGET_MS) { bilan.budget_atteint = true; break }
    if (!vivants.has(s.propertyId)) { bilan.archives++; continue }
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
      bilan.erreurs++
      results?.errors?.push({ context: MARQUEUR, bien: s.propertyId, error: e.message })
    }
  }
  return bilan
}

module.exports = { faireRevenirLesEvenements, MARQUEUR, jourDeParis }
