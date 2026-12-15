// lib/cron-traduction-messages.js — la tache `traduction_messages` du cron.
// Spec : docs/specs/spec-messages-traduction.md §4.2.
//
// Vide la file `messages_a_traduire` (migrations/2026-12-10-messages-
// traductions.sql) par lots d'un fil, en appelant le writer unique
// (lib/messages/traduction.js). Calque sur lib/cron-traduction-avis.js.
//
// ⚠ LE COUT EST UNE DECISION DE THIERRY (10 decembre 2026, 15:42) :
//   - 10 appels a l'IA au plus par passage ;
//   - 200 appels au plus par jour (jour de Paris), toute la plateforme ;
//   - ZERO appel quand la file est vide : on la lit d'abord.
// Le compte du jour vit dans `cron_logs` (`traduction_messages_jour`) :
// `last_run` dit le jour, `total_messages` le nombre d'appels. Au plafond, la
// tache s'arrete jusqu'au lendemain et le dit dans son bilan — sans alerte :
// une traduction qui attend n'est pas une panne.
//
// ⚠ LA REPRISE (Q4 : sejours en cours et a venir) N'A PAS DE SCRIPT : la file
// porte ces messages, et le cron les traduit sous les memes plafonds. La file
// rend les messages des VOYAGEURS d'abord, puis les plus recents (migration
// 2026-12-12, decision de Thierry du 11 decembre 2026), et `lotsDeLaFile`
// garde cet ordre jusqu'au lot qui part.
//
// ⚠ UN APPEL QUI ECHOUE COMPTE QUAND MEME : c'est l'appel qui coute, pas son
// resultat. Un message en echec ne repasse qu'apres une heure (meme
// empreinte), et sort de la file apres cinq echecs.

const traduction = require('./messages/traduction')

const MARQUEUR_JOUR = 'traduction_messages_jour'
const PAR_PASSAGE = 10
const PAR_JOUR = 200
// La file lue a chaque passage : de quoi remplir dix lots.
const FILE_MAX = 100
// Les messages neufs (Q3) : ceux de moins de 48 h, quel que soit le sejour.
const FENETRE_NEUFS_MS = 48 * 3600 * 1000
// Budget mur propre, et le reste du cycle : le dispatch passe apres, et une
// traduction peut attendre cinq minutes, un message de bienvenue non.
const BUDGET_MS = 12000
const RESTE_MIN_MS = 25000
// Un appel dure au plus 20 s dans le cron, et il ne part que si ses 20 s
// tiennent entierement dans le reste du cycle.
const TIMEOUT_APPEL_MS = 20000
// Un message plus long ne tient pas dans un appel de cron : il garde son
// original.
const LONGUEUR_MAX = 3000
const ATTENTE_ECHEC_MS = 3600 * 1000
const ECHECS_MAX = 5

const jourDeParis = (ms) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Paris' }).format(new Date(ms))

/**
 * Les lots d'appel de la file : les messages groupes par fil (compte +
 * reservation), chaque fil decoupe en lots de 10 messages ou 2 000 caracteres
 * dans l'ordre de la conversation. Pure.
 *
 * ⚠ C'EST L'ORDRE DE LA FILE QUI DECIDE QUEL LOT PART D'ABORD (review du
 * correctif « voyageurs d'abord », constat 1). Un lot passe au rang du message
 * le mieux place qu'il contient. Sans ce tri, un fil long partait par ses
 * messages les plus ANCIENS, souvent ceux de l'hote, et le message du voyageur
 * qui avait fait passer ce fil en tete attendait deux ou trois passages — en
 * bloquant les voyageurs des autres fils. Un appel par passage au plus en
 * production : le premier lot est le seul qui compte.
 */
function lotsDeLaFile (lignes) {
  const rangDans = new Map()
  const fils = new Map()
  lignes.forEach((l, i) => {
    rangDans.set(l, i)
    const k = `${l.user_id}|${l.booking_id}`
    if (!fils.has(k)) fils.set(k, [])
    fils.get(k).push(l)
  })
  const lots = []
  for (const messages of fils.values()) {
    // Dans le fil, l'ordre de la conversation : le modele lit un echange.
    const tries = [...messages].sort((a, b) => String(a.created_at || '').localeCompare(String(b.created_at || '')))
    lots.push(...traduction.lotsDuFil(tries))
  }
  const rang = (lot) => Math.min(...lot.map(l => rangDans.get(l)))
  return lots
    .map((lot, i) => ({ lot, r: rang(lot), i }))
    .sort((a, b) => (a.r - b.r) || (a.i - b.i))
    .map(x => x.lot)
}

/**
 * Un passage. Rend un bilan, ne leve jamais.
 *
 * @param results le bilan du cycle de cron (`errors` alerte le fondateur)
 * @param deps    { supabase, now, resteMs, traduire, anthropic } — injectables
 */
async function traduireMessagesDus (results, deps = {}) {
  const sb = deps.supabase || require('./cron-shared').supabase
  const maintenant = deps.now || (() => Date.now())
  const resteMs = deps.resteMs || (() => Infinity)
  const traduire = deps.traduire || traduction.traduireLot
  const erreur = (msg) => results?.errors?.push({ context: 'traduction_messages', error: msg })

  const bilan = { lus: 0, lots: 0, traduits: 0, vides: 0, echecs: 0, appels: 0, appels_jour: 0 }

  // 1. Le compte du jour.
  const { data: marqueur, error: errMarqueur } = await sb.from('cron_logs')
    .select('last_run, total_messages').eq('id', MARQUEUR_JOUR).maybeSingle()
  if (errMarqueur) {
    erreur('marqueur du jour illisible : ' + errMarqueur.message)
    return { ...bilan, skipped: 'marqueur_illisible' }
  }
  const t0 = maintenant()
  const aujourdhui = jourDeParis(t0)
  const memeJour = marqueur && marqueur.last_run && jourDeParis(Date.parse(marqueur.last_run)) === aujourdhui
  const dejaFaits = memeJour && Number.isFinite(marqueur.total_messages) ? Math.max(0, marqueur.total_messages) : 0
  bilan.appels_jour = dejaFaits
  if (dejaFaits >= PAR_JOUR) return { ...bilan, skipped: 'plafond_jour' }
  // Un passage qui n'a pas de quoi lancer un appel complet ne lit meme pas la file.
  if (resteMs() < RESTE_MIN_MS + TIMEOUT_APPEL_MS) return { ...bilan, skipped: 'temps' }

  // 2. La file. Vide : zero appel.
  const { data: file, error: errFile } = await sb.rpc('messages_a_traduire', {
    p_limite: FILE_MAX,
    p_depuis: new Date(t0 - FENETRE_NEUFS_MS).toISOString(),
    p_aujourdhui: aujourdhui,
    p_echec_avant: new Date(t0 - ATTENTE_ECHEC_MS).toISOString(),
    p_echecs_max: ECHECS_MAX,
    p_longueur_max: LONGUEUR_MAX
  })
  if (errFile) {
    if (traduction.migrationAbsente(errFile)) {
      if (results) results.traductionMessagesEnAttente = 'migration_absente'
      return { ...bilan, skipped: 'migration_absente' }
    }
    erreur('file illisible : ' + errFile.message)
    return { ...bilan, skipped: 'file_illisible' }
  }
  const lues = Array.isArray(file) ? file.slice(0, FILE_MAX) : []
  bilan.lus = lues.length
  if (!lues.length) return bilan

  // 3. Rien a traduire (« ok », un emoji) : une reussite vide, sans appel.
  const vides = lues.filter(l => traduction.rienATraduire(l.body))
  if (vides.length) {
    const errVides = await traduction.ecrireVides(sb, vides, { maintenant: maintenant() })
    if (errVides) erreur('reussites vides : ' + errVides.message)
    else bilan.vides = vides.length
  }
  const aTraduire = lues.filter(l => !traduction.rienATraduire(l.body))
  const lots = lotsDeLaFile(aTraduire).slice(0, Math.min(PAR_PASSAGE, PAR_JOUR - dejaFaits))
  bilan.lots = lots.length
  if (!lots.length) return bilan

  // 4. ⚠ LE COMPTE DU JOUR EST RESERVE AVANT LE PREMIER APPEL : un passage
  // coupe par la plateforme pendant un appel n'ecrit plus rien apres. On
  // reserve tous les lots, et on rend ce qui n'est pas parti a la fin.
  const ecrireCompte = async (total) => {
    const { error } = await sb.from('cron_logs').upsert({
      id: MARQUEUR_JOUR, last_run: new Date(maintenant()).toISOString(),
      total_messages: total, total_replies: 0, errors: []
    }, { onConflict: 'id' })
    return error || null
  }
  const reserve = dejaFaits + lots.length
  const errReserve = await ecrireCompte(reserve)
  if (errReserve) {
    erreur('compte du jour NON ecrit : ' + errReserve.message)
    return { ...bilan, skipped: 'compte_non_ecrit' }
  }

  // 5. Les traductions, dans le budget du passage.
  const echeance = t0 + BUDGET_MS
  try {
    for (const lot of lots) {
      // Un lot ne part que si son appel tient, avec sa duree pleine, dans le
      // reste du cycle moins le plancher laisse au dispatch.
      if (maintenant() > echeance || resteMs() - RESTE_MIN_MS < TIMEOUT_APPEL_MS) { bilan.interrompu = 'budget'; break }
      // ⚠ LA TENTATIVE EST NOTEE AVANT L'APPEL.
      const errTentative = await traduction.noterTentatives(sb, lot, { maintenant: maintenant() })
      if (errTentative) { erreur('tentative : ' + errTentative.message); bilan.interrompu = 'ecriture'; break }
      let r
      try { r = await traduire(lot, { ...deps, timeoutMs: TIMEOUT_APPEL_MS }) } catch (err) {
        r = { ok: false, motif: 'appel_en_echec', detail: String(err && err.message || err), appels: 1 }
      }
      bilan.appels += Number.isInteger(r.appels) ? r.appels : 1
      if (!r.ok) {
        // L'echec est deja ecrit : c'est la tentative.
        bilan.echecs += lot.length
        console.warn('[traduction-messages] echec du lot', lot[0] && lot[0].booking_id, r.motif)
        continue
      }
      const ecrit = await traduction.ecrireResultats(sb, lot, r, { maintenant: maintenant() })
      if (ecrit.erreur) erreur('ecriture : ' + ecrit.erreur.message)
      bilan.traduits += ecrit.traduits
      bilan.echecs += ecrit.echecs
      for (const [i, x] of r.resultats.entries()) {
        if (!x.ok) console.warn('[traduction-messages] refus', lot[i] && lot[i].id, x.motif)
      }
    }
  } finally {
    // Ce qui a ete reserve et n'est pas parti est rendu. Un appel parti reste
    // compte, meme si la boucle a leve.
    if (dejaFaits + bilan.appels !== reserve) {
      const err = await ecrireCompte(dejaFaits + bilan.appels)
      if (err) erreur('compte du jour NON corrige : ' + err.message)
    }
  }
  bilan.appels_jour = dejaFaits + bilan.appels
  return bilan
}

module.exports = {
  traduireMessagesDus, lotsDeLaFile, jourDeParis,
  MARQUEUR_JOUR, PAR_PASSAGE, PAR_JOUR, FILE_MAX, FENETRE_NEUFS_MS, BUDGET_MS,
  RESTE_MIN_MS, TIMEOUT_APPEL_MS, LONGUEUR_MAX, ATTENTE_ECHEC_MS, ECHECS_MAX
}
