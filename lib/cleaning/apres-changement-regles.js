// lib/cleaning/apres-changement-regles.js
// CE QUI SE PASSE QUAND ELLE CHANGE SES JOURS DEPUIS SA PWA.
// DOC : docs/kb/menage.md (modif = MEME COMMIT)
//
// ⚠ LE PENDANT OBLIGATOIRE DE LA DECISION DU 15 SEPTEMBRE 2026. Ce jour-la, la
// prestataire a recu la main sur ses jours habituels. La garde d'avant — « les
// regles restent a l'hote » — n'etait pas un verrou de code, c'etait cette
// decision. En la levant, on a ouvert deux trous, et ce module les ferme :
//   1. l'hote ne l'apprenait pas ;
//   2. les menages DEJA PROPOSES sur les jours retires restaient proposes a
//      quelqu'un qui venait de dire qu'elle ne travaillait plus ce jour-la.
//
// ⚠ ON NE TOUCHE JAMAIS UN MENAGE ACCEPTE. Un engagement ne se defait que par un
// humain : elle a dit oui, quelqu'un compte dessus, et l'alerte de refus existe
// deja pour ce cas. On ne reprend que ce qui n'engage personne — une PROPOSITION
// en attente.
//
// ⚠ BEST-EFFORT, ET C'EST VOULU. L'ecriture des regles est deja faite quand on
// arrive ici : un echec de notification ne doit ni la defaire, ni faire echouer
// la requete. La verite reste la base.

const { createClient } = require('@supabase/supabase-js')
const { resumerChangement } = require('./changement-regles')
const { estMenageDeLHote } = require('./menage-hote')
const { alertReglesModifiees } = require('../alert-notify')

const supabase = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_KEY)

// ⚠ UNE FENETRE, PAS TOUT L'AVENIR. Un an devant, comme le calendrier : au-dela,
// aucun menage n'existe encore, et une lecture sans borne se ferait tronquer en
// silence — donc des menages laisses proposes sans que rien ne le dise.
const HORIZON_JOURS = 400
const LOT_MENAGES = 500
// ⚠ COMBIEN DE REPRISES PAR REQUETE. Cette fonction est attendue avant la
// reponse a la prestataire : 500 UPDATE sequentiels y tiennent mal, et une
// fonction coupee laisse la reprise a moitie faite. Au-dela, les menages
// restent proposes et repassent par l'expiration de l'offre, qui est le chemin
// prevu pour ca.
const MAX_REPRISES = 40

const jourIso = d => d.toISOString().slice(0, 10)

// Les menages PROPOSES a cette personne, dans la fenetre, sur les jours perdus.
//
// ⚠ ON FILTRE LE JOUR DE SEMAINE EN JS, PAS EN SQL. PostgREST n'expose pas
// `extract(dow from ...)` : le faire en base demanderait une vue ou une fonction,
// pour une liste deja bornee a quelques dizaines de lignes.
async function menagesAReprendre ({ userId, providerId, perdus, maintenant }) {
  const debut = jourIso(maintenant)
  const fin = jourIso(new Date(maintenant.getTime() + HORIZON_JOURS * 86400000))
  const { data, error } = await supabase.from('menages')
    .select('id, property_id, booking_id, departure_date, status, provider_id, offered_to, proposee_a, assigned_by')
    .eq('user_id', userId)
    // ⚠ ELLE EST DANS LE TOUR (spec proposition-par-rang) : `proposee_a` est une
    // liste, on cherche celles qui la contiennent.
    .contains('proposee_a', [String(providerId)])
    .gte('departure_date', debut).lte('departure_date', fin)
    // ⚠ UN ORDRE AVANT LA BORNE. Sans lui, la troncature est arbitraire et
    // muette : on reprendrait 500 menages au hasard et on en laisserait
    // d'autres. Les departs les plus PROCHES d'abord — ce sont eux qui ne
    // peuvent plus attendre.
    .order('departure_date', { ascending: true })
    .limit(LOT_MENAGES)
  if (error) {
    console.error('[apres-changement-regles] lecture menages echec:', error.message)
    return { erreur: true, menages: [] }
  }
  const vises = (data || []).filter(m => {
    // ⚠ TROIS GARDES, ET CHACUNE A SA RAISON.
    // - `provider_id` : quelqu'un PORTE deja ce menage. La proposition vit a
    //   cote ; la retirer ne libere rien et effacerait une sollicitation.
    // - `assigned_by === 'manual'` : le verrou de l'hote (§3). Une decision
    //   humaine ne se defait pas par un calcul.
    // - statut clos : rien a reprendre.
    if (m.provider_id) return false
    if (m.assigned_by === 'manual') return false
    if (m.status === 'cancelled' || m.status === 'orphaned') return false
    // ⚠ ET JAMAIS UN MENAGE DE L'HOTE (spec menage-sans-reservation §3.5) :
    // le rendre au moteur, c'est le faire reattribuer par un calcul alors que
    // l'hote a choisi la personne. Le verrou `manual` l'ecarte deja ; cette
    // garde ne depend pas de lui.
    if (estMenageDeLHote(m)) return false
    const d = new Date(m.departure_date + 'T12:00:00Z')
    return perdus.includes(d.getUTCDay())
  })
  return { erreur: false, menages: vises }
}

// Rend la proposition au moteur : il repassera au cycle suivant.
//
// ⚠ ON NE RECALCULE PAS ICI, ON REND LA MAIN. `sync-menages-entite` reevalue a
// chaque cycle tout menage sans porteur, sans offre et sans verrou : remettre
// ces deux champs a zero suffit a le lui confier, avec sa garde d'engagement,
// son escalade et sa memoire des refus. Recopier `deciderParGarde` ici aurait
// fait un second moteur — et c'est la faute que ce depot a deja payee.
// ⚠ ET LA RAISON DIT QUI A RETIRÉ LE JOUR (constat de la revue de 70f805d).
// Depuis que l'hôte remplace lui aussi tous les jours en une fois, ce chemin
// sert les deux sens : « elle ne travaille plus ce jour-là » serait faux quand
// c'est l'hôte qui vient de retirer le samedi depuis la fiche.
async function rendreAuMoteur (menages, prenom, userId, providerId, raison) {
  const repris = []
  for (const m of menages) {
    // ⚠ ON NE RETIRE QU'ELLE DU TOUR (spec proposition-par-rang, 2 octobre 2026).
    // Les autres personnes du rang gardent la proposition ; ce n'est que si elle
    // etait la DERNIERE que le menage revient au moteur, comme avant.
    const liste = (Array.isArray(m.proposee_a) ? m.proposee_a : []).map(String)
    const reste = liste.filter(id => id !== String(providerId))
    const maj = reste.length
      ? { proposee_a: reste, offered_to: null, updated_at: new Date().toISOString() }
      : { proposee_a: null, offered_to: null, offered_at: null, offer_expires_at: null,
          status: 'unassigned',
          assignment_reason: raison ||
            `${prenom || 'La prestataire'} ne travaille plus ce jour-la : ` +
            'proposition reprise, a reattribuer.',
          updated_at: new Date().toISOString() }
    // ⚠ `.select('id')` N'EST PAS DECORATIF : c'est lui qui dit si la ligne a
    // REELLEMENT bouge. Sans lui, la garde conditionnelle ci-dessous protegeait
    // bien la base — elle a pu accepter entre-temps — mais on comptait quand
    // meme la reprise, et l'hote lisait « 1 menage repris, a reattribuer » sur
    // un menage qu'elle venait d'accepter. Il le confiait a quelqu'un d'autre :
    // deux personnes sur le meme depart. La garde protegeait la base, et le
    // message la contredisait.
    const { data, error } = await supabase.from('menages')
      .update(maj)
      // ⚠ LA LISTE EXACTE DANS L'UPDATE (egalite d'ensembles : contient ET est
      // contenue), pas seulement dans la lecture. Entre les deux, elle — ou une
      // collegue du rang — a pu accepter ou refuser : sans cette condition, on
      // effacerait une reponse qui vient d'arriver.
      // ⚠ `user_id` EXPLICITE : l'identifiant vient d'une lecture cloisonnee,
      // mais REVIEW.md regle 1 veut le filtre a chaque ecriture, pas la
      // confiance dans l'etape d'avant.
      .eq('id', m.id).eq('user_id', userId)
      .contains('proposee_a', liste).containedBy('proposee_a', liste)
      .is('provider_id', null)
      .select('id')
    if (error) { console.error('[apres-changement-regles] reprise echec:', error.message); continue }
    if (data && data.length) repris.push(m)
  }
  return repris
}

// Le point d'entree. Ne leve jamais.
// ⚠ DEUX OPTIONS, ET ELLES EXISTENT POUR LE CHEMIN DE L'HÔTE (constat de la
// revue de 70f805d). La fiche remplace maintenant tous les jours habituels en
// une fois, comme la PWA : la REPRISE des propositions vaut dans les deux
// sens — un ménage proposé un samedi que l'hôte vient de retirer est tout
// aussi faux. L'ANNONCE, elle, ne vaut que dans un sens : dire à l'hôte
// « elle ne travaille plus le samedi » juste après qu'il l'a décidé lui-même
// est un message qu'on apprend à ne plus lire, et il est faux en plus.
async function apresChangementDeRegles ({ userId, providerId, prenom, avant, apres,
                                          maintenant = new Date(),
                                          annoncer = true, raison = null }) {
  const bilan = { annonce: false, repris: 0, menages: [] }
  try {
    const resume = resumerChangement({
      avant, apres, prenom,
      aPartirDe: new Date(maintenant).toLocaleDateString('fr-FR',
        { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Europe/Paris' })
    })
    // ⚠ SE TAIRE QUAND RIEN N'A CHANGE. L'ecran renvoie tout le reglage a chaque
    // geste : rouvrir l'onglet et recocher le meme jour produit une ecriture
    // sans changement reel. Alerter dessus apprendrait a l'hote a ignorer ces
    // messages — et c'est celui-la qu'il ne faut pas apprendre a ignorer.
    if (!resume) return bilan

    let candidats = []
    if (resume.perdus.length) {
      const r = await menagesAReprendre({ userId, providerId, perdus: resume.perdus, maintenant })
      if (!r.erreur) candidats = r.menages
    }

    // ⚠ LE BIEN SERT AU ROUTAGE, PAS AU SENS. `sendAlertNotifications` lit la
    // configuration d'alerte PAR BIEN : sans identifiant de bien, le message ne
    // partirait a personne. On prend donc celui d'un menage concerne — celui ou
    // l'hote a quelque chose a faire — et a defaut n'importe lequel des siens.
    const bien = !annoncer ? null
      : candidats.length ? String(candidats[0].property_id)
                         : await unBienDElle(userId, providerId)

    // ⚠ ON INFORME AVANT DE REPRENDRE, ET L'ORDRE EST UN CHOIX.
    // Cette fonction est attendue avant la reponse, dans une fonction
    // serverless qui peut etre coupee. Si la coupure tombe au milieu, mieux
    // vaut que l'information soit partie et la reprise a moitie faite, que
    // l'inverse : une reprise sans annonce laisse l'hote devant des menages
    // rendus au moteur sans savoir pourquoi, et son geste suivant — retaper la
    // meme chose — ne dira plus rien puisque `avant === apres`. Le silence
    // serait alors DEFINITIF.
    if (annoncer) {
      bilan.annonce = await alertReglesModifiees({
        userId, providerId, propertyId: bien, prenom,
        texte: resume.texte,
        menagesRepris: candidats.map(m => ({ propertyId: String(m.property_id),
                                             depart: m.departure_date }))
      })
    }

    if (candidats.length) {
      // ⚠ BORNEE PAR REQUETE. Chaque reprise est un UPDATE : en enchainer 500
      // dans une fonction qui doit encore repondre a la prestataire, c'est
      // s'exposer a etre coupe au milieu. Au-dela, le cron reprendra — ces
      // menages restent dans `proposee_a` et repasseront a l'expiration de l'offre.
      const repris = await rendreAuMoteur(candidats.slice(0, MAX_REPRISES), prenom,
                                          userId, providerId, raison)
      bilan.repris = repris.length
      bilan.menages = repris.map(m => ({ propertyId: String(m.property_id),
                                         depart: m.departure_date }))
    }
  } catch (e) {
    console.error('[apres-changement-regles] echec:', e.message)
  }
  return bilan
}

// Le bien qui ROUTE l'envoi d'une alerte la concernant (la configuration
// d'alerte est par bien). ⚠ ORDONNE : sans `order`, le bien rendu dependait de
// l'ordre de la base, et un hote qui n'a configure ses alertes que sur l'un de
// ses biens recevait le message ou non au hasard (constat de review).
async function unBienDElle (userId, providerId) {
  const { data, error } = await supabase.from('property_cleaning_providers')
    .select('property_id').eq('user_id', userId).eq('provider_id', providerId)
    .eq('active', true).order('property_id', { ascending: true }).limit(1)
  if (error || !data || !data.length) return null
  return String(data[0].property_id)
}

module.exports = { apresChangementDeRegles, menagesAReprendre, unBienDElle, HORIZON_JOURS, MAX_REPRISES }
