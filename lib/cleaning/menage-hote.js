// lib/cleaning/menage-hote.js — LE menage pose par l'hote, sans reservation.
//
// Spec : docs/specs/spec-menage-sans-reservation.md (decisions de Thierry des
// 30 novembre et 1er decembre 2026). Controle, supplementaire, controle
// qualite : un menage qui ne vient d'AUCUNE reservation. C'est une decision de
// l'hote, pas une donnee provider — seul l'hote le cree, le modifie ou le
// supprime, et le moteur n'y touche jamais.
//
// ⚠ UN SEUL SIGNAL, LE PREFIXE DU `booking_id`. Pas de colonne `origine` : une
// colonne neuve lue par le writer du cron le ferait tomber en 42703 entre le
// push et le collage de la migration (panne deja vecue avec `vu_le`), et deux
// signaux peuvent diverger. La base tient la coherence de l'autre cote
// (contrainte `menages_type_hote` : `type` existe si et seulement si le
// `booking_id` commence par `hote-`).
//
// ⚠ CE MODULE EST LE SEUL A CONNAITRE LE PREFIXE. Une garde qui le recopierait
// a la main divergerait au premier changement — c'est exactement la faute que
// la regle « une regle partagee vit dans un module commun » existe pour fermer.

const crypto = require('node:crypto')

const PREFIXE = 'hote-'

// L'ordre est celui de l'ecran (decision du 30 novembre : Controle ·
// Supplementaire · Controle qualite).
const TYPES = Object.freeze(['controle', 'supplementaire', 'controle_qualite'])

// ⚠ « PERIODIQUE » N'EST PAS DANS `TYPES` : c'est le menage « a part » d'un
// bloc periodique (spec fiches menage §5.7), cree par
// lib/cleaning/periodiques.js SEUL. L'hote ne le choisit pas a l'ajout
// (`typeValide` le refuse) et ne le change pas en autre chose ; il peut le
// deplacer, le reconfier ou le supprimer comme les autres.
const TYPE_PERIODIQUE = 'periodique'
const TYPES_TOUS = Object.freeze([...TYPES, TYPE_PERIODIQUE])

// Accepte une ligne `menages` (`{ booking_id }`), un menage de l'ecran de
// l'hote (`{ bookingId }`) ou un identifiant nu.
// ⚠ JAMAIS `id` (review 1, constat 9) : sur une ligne `menages`, c'est l'UUID
// de la LIGNE, qui ne commence jamais par le prefixe. S'y replier faisait
// d'une lecture qui oublierait `booking_id` dans son `select` une garde
// eteinte en silence — elle rendrait « pas de l'hote » pour tout.
// ⚠ NE LEVE JAMAIS : un garde-fou qui leverait sur une ligne mal formee ferait
// tomber le cycle entier du cron pour une seule ligne.
function estMenageDeLHote (m) {
  if (m === null || m === undefined) return false
  const id = typeof m === 'object' ? (m.booking_id ?? m.bookingId) : m
  return String(id ?? '').startsWith(PREFIXE)
}

// Les menages QUE LE MOTEUR PEUT TOUCHER : tous, sauf ceux de l'hote.
function sansMenagesDeLHote (liste) {
  return (liste || []).filter(m => !estMenageDeLHote(m))
}

// Le libelle d'un type, tel qu'on l'ecrit A LA PRESTATAIRE (notifications du
// serveur, en francais comme toutes les autres). Deux formes :
//   `sms`   — sans accent : un seul caractere hors GSM-7 fait basculer TOUT le
//             SMS en UCS-2, 67 caracteres par segment au lieu de 160 (meme
//             regle que le tiret simple de lib/cleaning/notifier-prestataire) ;
//   `texte` — la notification et l'e-mail, accentues ;
//   `titre` — la page de la prestataire, qui n'existe qu'en francais : le
//             libelle y remplace le nom du voyageur.
// L'ecran de l'hote, lui, traduit par ses propres cles i18n
// (`menages.nature_<type>`).
const LIBELLES = Object.freeze({
  controle:         Object.freeze({ sms: 'controle',         texte: 'contrôle',         titre: 'Contrôle' }),
  supplementaire:   Object.freeze({ sms: 'supplementaire',   texte: 'supplémentaire',   titre: 'Ménage supplémentaire' }),
  controle_qualite: Object.freeze({ sms: 'controle qualite', texte: 'contrôle qualité', titre: 'Contrôle qualité' }),
  periodique:       Object.freeze({ sms: 'periodique',       texte: 'périodique',       titre: 'Périodique' })
})

function libelleDuType (t) {
  return LIBELLES[String(t || '')] || null
}

function typeValide (t) {
  return TYPES.includes(String(t || ''))
}

// Un identifiant neuf. ⚠ Le UUID est aleatoire, pas derive du bien ni du jour :
// deux menages de l'hote le meme jour sur le meme bien sont un cas legitime
// (un controle le matin, un supplementaire l'apres-midi).
function nouvelIdentifiant () {
  return PREFIXE + crypto.randomUUID()
}

module.exports = { PREFIXE, TYPES, TYPE_PERIODIQUE, TYPES_TOUS, LIBELLES, estMenageDeLHote, sansMenagesDeLHote, typeValide,
                   libelleDuType, nouvelIdentifiant }
