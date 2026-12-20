// lib/cron-reviews-classify.js
// Classification de la PROPRETE dans les avis voyageurs -> ota_reviews.ai_*.
//
// DEUX ETAGES, et c'est le coeur de la conception :
//
//   Etage 1 — REGLE DETERMINISTE, sans appel IA. Airbnb livre deja des tags de
//   proprete (squeaky_clean_bathroom, pristine_kitchen, spotless...) et une note
//   de categorie. Sur les 70 premiers avis reels, 19 etaient tranchables par les
//   seuls tags : payer un LLM pour redire ce qu'Airbnb dit en clair serait
//   absurde, et surtout moins auditable — une regle se relit, un verdict de LLM
//   se croit.
//
//   Etage 2 — HAIKU, uniquement sur ce que l'etage 1 ne tranche pas : pas de tag
//   exploitable mais du texte. 30 des 70 avis n'ont AUCUN tag (dont les avis
//   Booking, qui n'en fournit jamais), et 13 parlent de proprete dans leur texte
//   sans qu'aucun tag ne le signale. C'est exactement ce que l'IA seule voit.
//
// ⚠ DEPUIS LE 20 DECEMBRE 2026, une mention POSITIVE sur un avis Airbnb a 4 ou
// 5 etoiles de proprete n'evite plus l'etage 2 : un reproche ecrit l'emporte
// (spec-avis-proprete-etoiles.md, R4), et seule l'IA le lit.
//
// L'IA garde une mission que rien d'autre ne remplit : l'EXTRAIT cite mot pour
// mot. Sur la fiche prestataire, montrer la phrase du voyageur vaut mieux qu'un
// verdict — c'est verifiable, et ca ne se conteste pas.

const { supabase, anthropic } = require('./cron-shared')
const { avecContexteIA } = require('./ia/journal')
const { extraitVerifie } = require('./extrait-verifie')
const { etoilesProprete, combinerAvecEtoiles } = require('./avis/etoiles-proprete')

const MARQUEUR   = 'reviews_classify'
// ⚠ CADENCE HORAIRE, PAS QUOTIDIENNE, et le lot reste borne a 20.
// Le lot de 20 est un plafond de COUT par passage ; la cadence, elle, fixe le
// DEBIT. A 24 h, le debit maximal etait de 20 avis par jour POUR TOUTE LA
// PLATEFORME : un hote qui connecte un compte avec 200 avis d'historique
// monopolisait la file pendant dix jours, au detriment de tous les autres. Et
// comme le tri est received_at desc, les avis entrants passent devant
// l'historique — celui-ci n'aurait jamais ete servi des que le flux approche
// 20/jour. A l'heure, le debit monte a 480/jour au meme cout unitaire, la file
// etant persistante et le traitement idempotent.
const PERIODE_MS = 60 * 60 * 1000
const LOT_MAX    = 20        // avis par passage : rien ici n'est urgent
const BUDGET_MS  = 15000     // part du cycle de 60 s que cette etape s'autorise
// Le modele d'HoteSmart (lib/ia/modele.js). Il raisonne avant de repondre :
// texte lu par TYPE de bloc, plafond avec la marge du raisonnement, effort bas
// (l'etage 2 classe un avis, il ne l'analyse pas longuement).
const { MODELE, maxTokens, effortBas, texteDe } = require('./ia/modele')

const VERDICTS = new Set(['rien_signale', 'remarque', 'positif'])

// ─── Etage 1 : la regle ─────────────────────────────────────────────────────

// ⚠ LA POLARITE SE LIT DANS LE TAG, ELLE NE SE DEVINE PAS.
//
// Les tags Airbnb portent leur polarite en clair : `..._positive_...` ou
// `..._negative_...`. Une premiere version l'ignorait et deduisait la polarite
// de la racine lexicale — avec deux consequences fausses, verifiees :
//   - `..._positive_stainless_steel_appliances` contient "stain" -> classe
//     REMARQUE. Un tag elogieux devenait un reproche de proprete adresse au
//     prestataire, sans extrait pour le verifier (l'etage 1 n'en pose jamais).
//   - `..._negative_cleanliness_other` n'etait pas reconnu comme negatif ; sans
//     texte a analyser, l'avis finissait classe `rien_signale` alors que le
//     voyageur avait explicitement signale un probleme de proprete.
//
// On lit donc d'abord la polarite, ensuite le sujet.
const POLARITE_POSITIVE = /_positive_/i
const POLARITE_NEGATIVE = /_negative_/i

// Sujet "proprete". Racines ancrees par `_` des deux cotes pour ne pas attraper
// un mot qui les contient (stainless, smelling, moldings...).
const SUJET_PROPRETE = /(^|_)(squeaky_clean|pristine|spotless|free_of_clutter|clean|cleanliness|dirty|unclean|stain|stains|dust|dusty|grime|grimy|mold|smell|smells)(_|$)/i

// `cleanliness_other` sans polarite dit "proprete" sans dire quoi : il ne
// tranche RIEN et envoie a l'etage 2 pour que le texte decide.
const TAG_AMBIGU = /(^|_)cleanliness_other(_|$)/i

function estTagProprete (tag) { return SUJET_PROPRETE.test(tag) }

// ⚠ ASYMETRIE ASSUMEE, ET ELLE NE PORTE PAS SUR L'OTA MAIS SUR LE PROVIDER.
//
// Le seuil de note s'applique quand l'echelle est VERIFIEE coherente :
//   - Airbnb via Channex : oui, echelle sur 10 connue ;
//   - Booking via BEDS24 : oui. La sonde du 3 septembre 2026 sur 93 avis reels
//     montre `review_score` et les categories toutes sur 10, et la moyenne des
//     categories qui colle au score global (9 pour 9,2 ; 10 pour 10) ;
//   - Booking via CHANNEX : NON. La sonde du 2 septembre a montre des echelles
//     qui ne coincident pas — un overall_score de 1 avec toutes les categories a
//     2.5, un overall de 10 avec des categories a 7.5.
//
// Autrement dit : l'incoherence vient de CHANNEX, pas de Booking.com. Le meme
// avis Booking.com est coherent quand Beds24 le rend et incoherent quand Channex
// le rend. C'est pourquoi la condition regarde le provider et non la seule OTA —
// « harmoniser » sur l'OTA reintroduirait le pari qu'on refuse.
//
// On stocke brut dans tous les cas (docs/kb/avis-voyageurs.md) : ce seuil est une
// lecture, pas une conversion.
const SEUIL_NOTE = 6

// Vrai quand l'echelle du score de proprete est fiable pour ce couple.
function echelleFiable (avis) {
  if (avis?.provider === 'beds24') return true            // mesure sur 93 avis
  // ⚠ Ligne REDONDANTE aujourd'hui : le repli ci-dessous rend deja false pour
  // toute OTA autre qu'airbnb, et une mutation qui la supprime ne fait echouer
  // aucun test — c'est verifie, ce n'est pas une supposition. On la garde
  // comme garde-fou du jour ou le repli s'elargira (une OTA de plus jugee
  // fiable) : l'exclusion Channex/Booking disparaitrait alors en silence.
  if (avis?.provider === 'channex' && avis?.ota === 'booking') return false
  return avis?.ota === 'airbnb'
}

// Renvoie { verdict, raison } quand la regle tranche, sinon null.
function classerParRegle (avis) {
  const tags = Array.isArray(avis?.tags) ? avis.tags.map(String) : []
  const proprete = tags.filter(estTagProprete)

  // Un negatif l'emporte : un avis peut saluer la salle de bain et signaler une
  // literie sale. C'est la remarque qui interesse le prestataire.
  if (proprete.some(t => POLARITE_NEGATIVE.test(t))) {
    return { verdict: 'remarque', raison: 'tag_negatif' }
  }
  // Ambigu AVANT positif : `cleanliness_other` sans polarite ne dit pas si
  // c'est un compliment ou un reproche.
  if (proprete.some(t => TAG_AMBIGU.test(t) && !POLARITE_POSITIVE.test(t))) return null

  if (proprete.some(t => POLARITE_POSITIVE.test(t))) {
    return { verdict: 'positif', raison: 'tag_positif' }
  }
  // Tag de proprete sans polarite lisible : on ne devine pas, le texte tranchera.
  if (proprete.length) return null

  // ⚠ `> 0` : une note NULLE n'est pas une note basse. L'objet d'avis révélé
  // vide arrive à 0 ; le lire comme une note en ferait une remarque adressée à
  // la prestataire pour un avis que personne n'a écrit (même garde que
  // lib/avis/etoiles-proprete.js, revue du lot avis-proprete-etoiles).
  if (echelleFiable(avis) && avis.score_clean != null && Number(avis.score_clean) > 0 &&
      Number(avis.score_clean) <= SEUIL_NOTE) {
    return { verdict: 'remarque', raison: 'note_basse' }
  }

  return null
}

// Le texte du VOYAGEUR, seul objet de l'analyse. La reponse de l'hote n'en fait
// pas partie : elle ne change pas ce que le voyageur a dit de la proprete.
//
// ⚠ CHOIX ASSUME : le retour PRIVE (private_feedback Airbnb) est inclus. C'est
// la qu'un defaut de proprete se dit le plus souvent — l'unique remarque des 70
// premiers avis en venait, sur un avis public elogieux note 10/10. Consequence a
// connaitre : un extrait cite sur la fiche prestataire peut provenir d'un
// message que le voyageur croyait reserve a l'hote. Si cela devait changer, le
// filtre se pose ICI, pas dans le prompt.
function texteVoyageur (avis) {
  // Dedoublonne : `content_public` retombe sur `content` quand l'OTA ne fournit
  // pas de champ dedie, donc les deux portent souvent la MEME phrase. L'envoyer
  // deux fois gonfle le prompt et donne au modele une repetition qu'il peut lire
  // comme une insistance.
  const morceaux = [avis?.content_public, avis?.content_private, avis?.content]
    .filter(v => v && String(v).trim())
    .map(v => String(v).trim())
  return [...new Set(morceaux)].join('\n').trim()
}

// ─── Etage 2 : Haiku ────────────────────────────────────────────────────────

function construirePrompt (texte) {
  return `Tu analyses UN avis de voyageur sur un logement de location courte duree.
Question unique : le voyageur parle-t-il de la PROPRETE du logement ?

Reponds en JSON strict, sans texte autour :
{"verdict":"rien_signale"|"remarque"|"positif","extrait":"<citation exacte ou null>"}

- "positif"      : le voyageur salue la proprete du logement.
- "remarque"     : le voyageur signale un defaut de proprete, meme leger,
                   meme noye dans un avis globalement bon.
- "rien_signale" : la proprete n'est pas evoquee. C'est le cas le PLUS
                   FREQUENT et la bonne reponse par defaut.

Regles :
- "extrait" est une CITATION MOT POUR MOT tiree de l'avis, jamais reformulee.
  null si verdict = rien_signale.
- Ne juge QUE la proprete. Le bruit, l'emplacement, l'accueil, le rapport
  qualite-prix, l'equipement ne sont pas de la proprete.
- Un logement "parfait" ou "super" sans mention de proprete = rien_signale.
  N'infere jamais la proprete d'une appreciation generale.
- Le linge, la literie, la salle de bain et la cuisine comptent comme proprete.
  L'usure, la vetuste et un equipement manquant n'en sont pas.
- Le verdict s'applique QUELLE QUE SOIT LA LANGUE de l'avis. L'extrait est cite
  mot pour mot DANS LA LANGUE D'ORIGINE, jamais traduit.

Avis : """${texte}"""`
}

// Valide la reponse du modele. Un LLM peut renvoyer n'importe quoi : rien n'est
// ecrit en base sans passer par ici.
function lireReponse (brut, texte) {
  let json
  try {
    const propre = String(brut || '').replace(/```json|```/g, '').trim()
    json = JSON.parse(propre)
  } catch { return null }

  const verdict = String(json?.verdict || '').trim()
  if (!VERDICTS.has(verdict)) return null

  let extrait = extraitVerifie(texte, json?.extrait)

  // L'extrait doit etre une citation REELLE. Un modele qui reformule produirait
  // une phrase que le voyageur n'a jamais ecrite, affichee telle quelle au
  // prestataire. `extraitVerifie` rend la portion du TEXTE D'ORIGINE et ne
  // tolere que les ecarts d'ESPACES — ce qui ferme la dette notee au KB (un
  // avis contenant « tres propre » perdait sa citation pour un ecart de forme).
  // Pas de proprete evoquee : pas d'extrait, quoi qu'en dise le modele.
  if (verdict === 'rien_signale') extrait = null

  return { verdict, extrait }
}

async function classerParIA (texte, deps = {}) {
  const client = deps.anthropic || anthropic
  const reponse = await avecContexteIA({ fonction: 'avis_proprete' }, () => client.messages.create({
    model: MODELE,
    max_tokens: maxTokens(MODELE, 200),
    ...effortBas(MODELE),
    messages: [{ role: 'user', content: construirePrompt(texte) }]
  }))
  return lireReponse(texteDe(reponse), texte)
}

// ─── Classification d'UN avis, ecriture comprise ────────────────────────────
// Partagee par le passage du cron et par la saisie manuelle (api/avis.js), qui
// classe au fil de l'eau : l'hote qui vient de saisir un avis doit voir son
// verdict tout de suite, pas au prochain cycle.
//
// Renvoie le verdict ecrit, ou null si l'avis n'a pas pu etre classe — auquel
// cas ai_analyzed_at N'EST PAS pose et l'avis repassera par la file.
async function classerUnAvis (sb, avis, deps = {}) {
  const maintenant = deps.now || (() => Date.now())

  let resultat = null
  const regle = classerParRegle(avis)
  const etoiles = etoilesProprete(avis)

  // ⚠ UNE MENTION POSITIVE NE DISPENSE PLUS DE LIRE LE TEXTE quand les étoiles
  // décident (4 ou 5) : « le voyageur écrit un reproche → remarque », sans
  // exception (décision de Thierry du 20 décembre 2026, R4). C'est le cas exact
  // de la seule remarque des 70 premiers avis : un retour PRIVÉ sur un avis
  // élogieux noté 10/10. À 3 étoiles ou moins, la remarque est acquise : rien
  // à lire.
  const texteALire = regle && regle.raison === 'tag_positif' && etoiles !== null && etoiles >= 4
    ? texteVoyageur(avis) : ''

  if (regle && !texteALire) {
    resultat = { verdict: regle.verdict, extrait: null, voie: 'regle' }
  } else if (regle) {
    const ia = await avecContexteIA({ userId: avis.user_id, propertyId: avis.property_id_ref, bookingId: avis.booking_uid },
      () => classerParIA(texteALire, deps))
    // Un reproche lu l'emporte ; sinon la mention positive tient, avec la
    // citation si le texte saluait aussi la propreté. Les étoiles finissent le
    // travail plus bas (4 étoiles : neutre).
    if (ia) {
      resultat = ia.verdict === 'remarque'
        ? { ...ia, voie: 'ia' }
        : { verdict: 'positif', extrait: ia.verdict === 'positif' ? ia.extrait : null, voie: 'ia' }
    }
  } else {
    const texte = texteVoyageur(avis)
    if (!texte) {
      // Ni tag exploitable ni texte : il n'y a rien a analyser, et c'est une
      // reponse, pas un echec. Sans cela l'avis reviendrait dans la file a
      // chaque passage, indefiniment.
      resultat = { verdict: 'rien_signale', extrait: null, voie: 'sans_texte' }
    } else {
      const ia = await avecContexteIA({ userId: avis.user_id, propertyId: avis.property_id_ref, bookingId: avis.booking_uid },
        () => classerParIA(texte, deps))
      if (ia) resultat = { ...ia, voie: 'ia' }
    }
  }

  if (!resultat) return null

  // ⚠ LES ÉTOILES DE PROPRETÉ D'AIRBNB, APRÈS TOUT LE RESTE (décisions de
  // Thierry du 20 décembre 2026, docs/specs/spec-avis-proprete-etoiles.md) :
  // 5 étoiles positif, 4 neutre, 3 ou moins remarque — et un reproche, venu
  // d'une mention ou du texte, l'emporte. Appliquées EN DERNIER, elles laissent
  // l'IA lire le texte des avis à 4 et 5 étoiles : c'est elle qui voit le
  // reproche. Et c'est ce qui permet de reclasser l'historique sans IA : le
  // verdict déjà stocké est exactement `resultat` avant cette ligne.
  resultat = combinerAvecEtoiles(resultat, etoiles)

  // ⚠ Filtre sur user_id en plus de l'id : REVIEW.md regle 1 vaut aussi pour
  // les updates d'un traitement multi-comptes.
  // ⚠ `.neq('verdict_source','humain')` SUR L'ECRITURE, pas seulement sur la
  // lecture de la file. Entre les deux il y a un appel au modele, soit plusieurs
  // secondes : l'hote peut requalifier pendant ce temps. Sans cette condition,
  // le verdict automatique ecrasait la correction humaine — et la ligne restait
  // estampillee `humain`, donc gelee : exclue de la file, protegee par le
  // trigger, irrattrapable sans SQL. Ecriture conditionnelle, pas filtre de
  // lecture.
  const { error } = await sb.from('ota_reviews').update({
    ai_clean_verdict: resultat.verdict,
    ai_clean_excerpt: resultat.extrait,
    ai_analyzed_at:   new Date(maintenant()).toISOString()
  }).eq('id', avis.id).eq('user_id', avis.user_id).neq('verdict_source', 'humain')

  if (error) {
    console.error('[reviews-classify] update echec:', error.message)
    return null
  }
  return resultat
}

// ─── Passage ────────────────────────────────────────────────────────────────

async function classerAvis (results, deps = {}) {
  const sb = deps.supabase || supabase
  const maintenant = deps.now || (() => Date.now())

  if (!deps.forcer) {
    const { data: marker } = await sb
      .from('cron_logs').select('last_run').eq('id', MARQUEUR).maybeSingle()
    if (marker?.last_run && (maintenant() - new Date(marker.last_run).getTime()) < PERIODE_MS) {
      return { skipped: 'cadence' }
    }
  }

  // Marqueur pose AVANT le travail, meme raison que le poll : une invocation
  // tuee par le plafond de 60 s ne doit pas relancer cette etape a chaque tick
  // de 5 min. Le reliquat part au passage suivant, la file etant persistante
  // (ai_analyzed_at is null).
  const { error: errMarqueur } = await sb.from('cron_logs').upsert({
    id: MARQUEUR, last_run: new Date(maintenant()).toISOString(),
    total_messages: 0, total_replies: 0, errors: []
  }, { onConflict: 'id' })
  if (errMarqueur) {
    console.error('[reviews-classify] marqueur NON ecrit:', errMarqueur.message)
    results?.errors?.push({ context: 'reviews_classify', error: 'marqueur: ' + errMarqueur.message })
    return { skipped: 'marqueur_illisible' }
  }

  const echeance = maintenant() + BUDGET_MS
  const bilan = { lus: 0, regle: 0, ia: 0, sans_texte: 0, erreurs: 0,
                  positif: 0, remarque: 0, rien_signale: 0, par_etoiles: 0 }

  // File d'attente : l'index partiel ota_reviews_a_analyser_idx existe pour ca.
  const { data: file, error } = await sb
    .from('ota_reviews')
    // ⚠ `provider` EST indispensable : echelleFiable() en depend. Son absence a
    // fait passer trois avis Beds24 notes 2.5 et 5 en proprete pour
    // « rien_signale » — le seuil ne s'appliquait jamais, faute de savoir d'ou
    // venait la ligne. Defaut invisible en test, revele par le rattrapage reel.
    // `property_id_ref` et `booking_uid` : le journal des appels IA range
    // l'appel par bien et par sejour (revue de 3a9c75d).
    // `is_hidden` : un avis masque n'a pas d'etoiles (`etoilesProprete`), meme
    // si une note lui restait un jour.
    .select('id, user_id, provider, ota, tags, score_clean, is_hidden, content, content_public, content_private, verdict_source, property_id_ref, booking_uid')
    .is('ai_analyzed_at', null)
    // ⚠ Un verdict pose par un HUMAIN n'est jamais repris par le modele. Meme
    // logique que le DO NOTHING des detections : ce que le modele dirait d'une
    // seconde lecture n'a aucune valeur face a une correction deja faite.
    // Le trigger de reanalyse porte la meme garde cote base.
    .neq('verdict_source', 'humain')
    // nullsFirst: false — `received_at` est nullable, et PostgreSQL trie
    // DESC en NULLS FIRST par defaut : un avis sans date resterait en tete de
    // file a chaque passage. Combine a un echec permanent, il monopoliserait le
    // premier slot indefiniment ; vingt suffiraient a bloquer toute la file.
    .order('received_at', { ascending: false, nullsFirst: false })
    .limit(LOT_MAX)
  if (error) {
    console.error('[reviews-classify] lecture de la file echec:', error.message)
    results?.errors?.push({ context: 'reviews_classify', error: error.message })
    return { ...bilan, interrompu: 'db' }
  }
  if (!file || !file.length) return bilan

  for (const avis of file) {
    if (maintenant() > echeance) { bilan.interrompu = 'budget'; break }
    bilan.lus++

    let resultat = null
    try {
      resultat = await classerUnAvis(sb, avis, deps)
    } catch (e) {
      console.error('[reviews-classify] appel IA echec:', e.message)
    }

    if (!resultat) {
      // Non classe : ai_analyzed_at n'a pas ete pose, l'avis repassera. Le
      // poser sur un echec le sortirait de la file pour toujours.
      bilan.erreurs++
      continue
    }
    if (resultat.voie === 'regle')      bilan.regle++
    else if (resultat.voie === 'ia')    bilan.ia++
    else if (resultat.voie === 'sans_texte') bilan.sans_texte++
    if (resultat.par_etoiles) bilan.par_etoiles++
    bilan[resultat.verdict]++
  }

  if (bilan.erreurs > 0) {
    // Un avis en echec n'est pas marque, donc il repasse — c'est voulu. Mais un
    // echec PERMANENT (cle d'API expiree, texte que le modele refuse) serait
    // alors rejoue chaque jour, sans fin et sans que personne ne le voie : le
    // cycle afficherait un bilan sans erreur. On le fait remonter.
    console.error('[reviews-classify] avis non classes:', bilan.erreurs)
    results?.errors?.push({ context: 'reviews_classify',
                            error: bilan.erreurs + ' avis non classes (seront rejoues)' })
  }

  // Reste-t-il des avis en file ? Ce compte est le seul signal qui rendrait
  // visible une boucle de reanalyse : si le trigger remettait des avis en file
  // aussi vite qu'on les traite, le bilan afficherait un travail normal, mais ce
  // compte ne descendrait jamais. Une boucle se lit alors a l'oeil nu en
  // comparant deux cycles. Aucune alerte automatique : dette assumee, KB §7.
  const { count: enFile } = await sb
    .from('ota_reviews')
    .select('id', { count: 'exact', head: true })
    .is('ai_analyzed_at', null)
    // ⚠ Un verdict pose par un HUMAIN n'est jamais repris par le modele. Meme
    // logique que le DO NOTHING des detections : ce que le modele dirait d'une
    // seconde lecture n'a aucune valeur face a une correction deja faite.
    // Le trigger de reanalyse porte la meme garde cote base.
    .neq('verdict_source', 'humain')
  bilan.reste_en_file = enFile ?? null

  if (bilan.lus > 0) console.log('[reviews-classify] bilan', JSON.stringify(bilan))
  if (results) results.totalReviewsClassified = (results.totalReviewsClassified || 0) + bilan.ia + bilan.regle
  return bilan
}

module.exports = {
  classerAvis,
  classerUnAvis,
  // exportes pour les tests
  classerParRegle,
  echelleFiable,
  estTagProprete,
  texteVoyageur,
  lireReponse,
  construirePrompt
}
