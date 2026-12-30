// lib/notifications/textes.js — CE QUE DIT UNE NOTIFICATION, DANS LA LANGUE DE LA PERSONNE.
// Spec : docs/specs/spec-pwa-lot2-notifications.md §7 et §16.2 · KB : docs/kb/pwa.md §10
//
// ⚠ LE BIEN ET LE PRÉNOM DU VOYAGEUR, JAMAIS LE TEXTE DE SON MESSAGE (spec §7) :
// la notification s'affiche sur un écran verrouillé, que n'importe qui peut lire.
// Aucune fonction d'ici ne reçoit de texte libre venu d'un voyageur.
//
// ⚠ TROIS LANGUES, et la même liste que le site (shared/i18n/langues.json). Une
// langue inconnue retombe sur le français ; un événement sans texte dans une
// langue retombe aussi sur le français — jamais sur un texte vide.
//
// Un texte rend { titre, corps } : le titre court (écran verrouillé), le corps
// d'une ou deux lignes. L'e-mail et le SMS sont construits À PARTIR de ces deux
// champs : une seule rédaction par événement et par langue.
const LANGUES = require('../../shared/i18n/langues.json').map(l => l.code)
const { adressePublique } = require('../adresse-publique')

function langueDe (langue) {
  return LANGUES.includes(langue) ? langue : 'fr'
}

// « 2026-12-24 » → « 24/12 » (fr, es) ou « 12/24 » (en). Un jour illisible est
// rendu tel quel : on préfère une date brute à une date fausse.
function jourCourt (jour, langue) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(jour || ''))
  if (!m) return String(jour || '')
  return langue === 'en' ? `${m[2]}/${m[3]}` : `${m[3]}/${m[2]}`
}

function listeDeJours (jours, langue, max = 4) {
  const l = (Array.isArray(jours) ? jours : []).map(j => jourCourt(j, langue))
  if (l.length <= max) return l.join(', ')
  const reste = l.length - max
  const suite = { fr: `et ${reste} autre(s)`, en: `and ${reste} more`, es: `y ${reste} más` }[langue]
  return `${l.slice(0, max).join(', ')} ${suite}`
}

// Le canal d'une réservation, tel que l'hôte le dit — par la règle du dépôt
// (lib/revenus/versement.js, `canalNormalise`), jamais par l'orthographe du
// partenaire (« BookingCom », « AirBNB », `abb`). `Offline` est le nom technique
// d'une réservation DIRECTE (saisie ou moteur) : jamais montré tel quel. Un canal
// que la règle ne connaît pas s'affiche tel quel, borné.
function canalLisible (source, langue) {
  const brut = String(source || '').trim()
  if (!brut) return ''
  const { canalNormalise } = require('../revenus/versement')
  const c = canalNormalise(brut)
  if (c === 'direct') return { fr: 'Direct', en: 'Direct', es: 'Directa' }[langue]
  if (c === 'airbnb') return 'Airbnb'
  if (c === 'booking') return 'Booking.com'
  return borne(brut, 30)
}

// Un texte saisi par un tiers (le prénom d'une réservation directe est tapé par
// un visiteur du moteur) : borné, pour qu'il ne prenne pas la notification ni le
// SMS en otage.
function borne (texte, max) {
  const t = String(texte == null ? '' : texte).replace(/\s+/g, ' ').trim()
  return t.length > max ? `${t.slice(0, max - 1)}…` : t
}

// Une période « du 12/03 au 15/03 » dans la langue.
function periode (arrivee, depart, langue) {
  const a = jourCourt(arrivee, langue)
  const d = jourCourt(depart, langue)
  if (!a) return ''
  if (!d) return { fr: `le ${a}`, en: `on ${a}`, es: `el ${a}` }[langue]
  return { fr: `du ${a} au ${d}`, en: `${a} to ${d}`, es: `del ${a} al ${d}` }[langue]
}

// La période d'un ÉVÉNEMENT À VENIR : l'année se dit dès que la période n'est
// pas dans l'année en cours (décision de Thierry, 10 décembre 2026). Vécu : le
// premier rappel réel disait « du 20/11 au 21/11 » pour novembre 2027 — un an
// plus tard, lu comme le mois qui venait. `aujourdhui` est le jour de Paris de
// l'appelant ; sans lui, l'horloge, lue en heure de Paris comme le reste.
function anneeDeParis () {
  try {
    return new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Paris', year: 'numeric' }).format(new Date())
  } catch (e) {
    return new Date().toISOString().slice(0, 4)
  }
}
function periodeDatee (debut, fin, langue, aujourdhui) {
  const annee = aujourdhui ? String(aujourdhui).slice(0, 4) : anneeDeParis()
  const date = (x) => /^\d{4}-\d{2}-\d{2}/.test(String(x || ''))
  if (![debut, fin].some(x => date(x) && String(x).slice(0, 4) !== annee)) return periode(debut, fin, langue)
  const jourLong = (x) => date(x) ? `${jourCourt(x, langue)}/${String(x).slice(0, 4)}` : jourCourt(x, langue)
  const a = jourLong(debut)
  // Une fin brute se dit brute, comme dans `periode` (« une date brute plutôt
  // qu'une date fausse ») ; absente, elle rend '' et la phrase dit « le … ».
  const d = jourLong(fin)
  if (!a) return ''
  if (!d) return { fr: `le ${a}`, en: `on ${a}`, es: `el ${a}` }[langue]
  return { fr: `du ${a} au ${d}`, en: `${a} to ${d}`, es: `del ${a} al ${d}` }[langue]
}

const VOYAGEUR = { fr: 'Un voyageur', en: 'A guest', es: 'Un huésped' }

// Le voyageur EN COURS DE PHRASE (« la conversation de Jean », « d’un
// voyageur ») : sans prénom, la forme indéfinie en minuscule ; en français,
// l'élision devant une voyelle (« d’Anne », jamais « de Anne »).
const UN_VOYAGEUR = { fr: 'un voyageur', en: 'a guest', es: 'un huésped' }
function tiers (d, langue) {
  return borne(d.prenom, 40) || UN_VOYAGEUR[langue]
}
function deTiers (d) {
  const t = tiers(d, 'fr')
  return /^[aeiouyàâäéèêëîïôöùûü]/i.test(t) ? `d’${t}` : `de ${t}`
}

// Une note DÉJÀ sur 5 (convertie par lib/avis/echelle.js, la conversion de
// l'écran), dite avec la virgule ou le point de la langue.
function noteLisible (sur5, langue) {
  const n = Math.round(Number(sur5) * 10) / 10
  if (!Number.isFinite(n)) return ''
  const t = Number.isInteger(n) ? String(n) : n.toFixed(1)
  return langue === 'en' ? t : t.replace('.', ',')
}

// « 4,7/5 · Airbnb. » — sans le voyageur (constat S1, lib/notifications/
// evenements-avis.js). Un avis masqué ne prévient pas (décision de Thierry).
const AVIS_SANS_NOTE = {
  fr: { canal: (c) => `Avis déposé sur ${c}.`, seul: 'Un voyageur a laissé un avis.' },
  en: { canal: (c) => `Review posted on ${c}.`, seul: 'A guest left a review.' },
  es: { canal: (c) => `Reseña publicada en ${c}.`, seul: 'Un huésped dejó una reseña.' }
}
const AVIS_REVELE_SANS_NOTE = {
  fr: 'L’avis est maintenant visible.',
  en: 'The review is now visible.',
  es: 'La reseña ya es visible.'
}
function corpsAvis (d, langue) {
  const canal = d.canal ? canalLisible(d.canal, langue) : null
  const note = d.note != null && Number.isFinite(Number(d.note)) ? `${noteLisible(d.note, langue)}/5` : null
  if (note) return `${[note, canal].filter(Boolean).join(' · ')}.`
  if (d.revele) return AVIS_REVELE_SANS_NOTE[langue]
  return canal ? AVIS_SANS_NOTE[langue].canal(canal) : AVIS_SANS_NOTE[langue].seul
}

const EVALUATION = {
  fr: {
    rempli: (p) => `${p || 'La prestataire'} a rempli l’état du logement : l’évaluation est prête à être complétée.`,
    derniere: 'Dernier jour pour évaluer le voyageur.',
    relance: 'L’évaluation du voyageur est en attente.',
    rappel: (j, h) => `Elle sera publiée automatiquement${j ? ` le ${j}` : ''}${h ? ` à ${h}` : ''}, sauf reprise d’ici là.`,
    echec: 'La publication automatique n’a pas abouti : l’évaluation reste à publier.',
    echecFerme: 'La publication automatique n’a pas abouti.',
    avant: (j) => ` À publier avant le ${j}.`
  },
  en: {
    rempli: (p) => `${p || 'The cleaner'} filled in the property check: the review is ready to be completed.`,
    derniere: 'Last day to review the guest.',
    relance: 'The guest review is pending.',
    rappel: (j, h) => `It will be published automatically${j ? ` on ${j}` : ''}${h ? ` at ${h}` : ''}, unless it is taken over before then.`,
    echec: 'The automatic publication did not go through: the review still has to be published.',
    echecFerme: 'The automatic publication did not go through.',
    avant: (j) => ` To be published before ${j}.`
  },
  es: {
    rempli: (p) => `${p || 'La persona de limpieza'} completó el estado del alojamiento: la evaluación está lista para completarse.`,
    derniere: 'Último día para evaluar al huésped.',
    relance: 'La evaluación del huésped está pendiente.',
    rappel: (j, h) => `Se publicará automáticamente${j ? ` el ${j}` : ''}${h ? ` a las ${h}` : ''}, salvo que se retome antes.`,
    echec: 'La publicación automática no se completó: la evaluación sigue pendiente de publicar.',
    echecFerme: 'La publicación automática no se completó.',
    avant: (j) => ` A publicar antes del ${j}.`
  }
}
function corpsEvaluation (d, langue) {
  const t = EVALUATION[langue]
  if (d.auto === 'rappel') {
    const h = d.publication_heure ? (langue === 'fr' ? String(d.publication_heure).replace(':', ' h ') : String(d.publication_heure)) : null
    return t.rappel(d.publication_jour ? jourCourt(d.publication_jour, langue) : null, h)
  }
  // ⚠ SANS ÉCHÉANCE À VENIR, L'ÉCHEC NE PROMET RIEN (constat 3 de la
  // re-review) : délai passé, ou plateforme qui n'a pas ouvert d'avis — dire
  // « reste à publier » annoncerait une publication devenue impossible.
  if (d.auto === 'echec' && !d.echeance) return t.echecFerme
  const base = d.auto === 'echec' ? t.echec
    : d.rempli ? t.rempli(borne(d.prestataire, 40)) : d.derniere ? t.derniere : t.relance
  return base + (d.echeance ? t.avant(jourCourt(d.echeance, langue)) : '')
}

// « Jean, du 12/12 au 15/12 » — et seulement ce qu'on sait : une annulation
// Channex arrive parfois sans dates ni voyageur (lib/booking-changes.js), et le
// texte ne doit jamais laisser un trou (« Un voyageur,  : … »).
function qui (d, langue, avecPeriode = true) {
  const p = avecPeriode ? periode(d.arrivee, d.depart, langue) : ''
  return [borne(d.prenom, 40) || VOYAGEUR[langue], p].filter(Boolean).join(', ')
}

// Ce qui a changé dans une réservation modifiée — les quatre champs du cœur
// (lib/booking-changes.js : arrivée, départ, adultes, enfants), jamais un montant
// ni un message.
function changements (c, langue) {
  const NOMS = {
    arrival: { fr: 'arrivée', en: 'arrival', es: 'llegada' },
    departure: { fr: 'départ', en: 'departure', es: 'salida' },
    numAdult: { fr: 'adultes', en: 'adults', es: 'adultos' },
    numChild: { fr: 'enfants', en: 'children', es: 'niños' }
  }
  const out = []
  for (const k of Object.keys(NOMS)) {
    const v = c && c[k]
    if (!v || typeof v !== 'object') continue
    const f = (x) => (k === 'arrival' || k === 'departure') ? jourCourt(x, langue) : String(x == null ? '—' : x)
    out.push(`${NOMS[k][langue]} ${f(v.before)} → ${f(v.after)}`)
  }
  return out.join(', ')
}

// ─── Les événements ─────────────────────────────────────────────────────────
// Le lot 2c-1 a rédigé la surréservation ; le lot 2c-2 rédige les autres, avec
// leur branchement. Les données de chaque texte sont dites au-dessus de lui.
const EVENEMENTS = {
  // donnees : { bien, prenom, arrivee, depart, canal }
  reservation: {
    fr: (d) => ({ titre: `Nouvelle réservation — ${d.bien}`, corps: `${qui(d, 'fr')}${d.canal ? ` · ${canalLisible(d.canal, 'fr')}` : ''}.` }),
    en: (d) => ({ titre: `New booking — ${d.bien}`, corps: `${qui(d, 'en')}${d.canal ? ` · ${canalLisible(d.canal, 'en')}` : ''}.` }),
    es: (d) => ({ titre: `Nueva reserva — ${d.bien}`, corps: `${qui(d, 'es')}${d.canal ? ` · ${canalLisible(d.canal, 'es')}` : ''}.` })
  },
  // donnees : { bien, prenom, arrivee, depart, annulation: bool, changements }
  annulation_modification: {
    fr: (d) => d.annulation
      ? { titre: `Annulation — ${d.bien}`, corps: `${qui(d, 'fr')} : réservation annulée.` }
      : { titre: `Réservation modifiée — ${d.bien}`, corps: `${changements(d.changements, 'fr') ? `${qui(d, 'fr', false)} : ${changements(d.changements, 'fr')}` : qui(d, 'fr')}.` },
    en: (d) => d.annulation
      ? { titre: `Cancellation — ${d.bien}`, corps: `${qui(d, 'en')}: booking cancelled.` }
      : { titre: `Booking changed — ${d.bien}`, corps: `${changements(d.changements, 'en') ? `${qui(d, 'en', false)}: ${changements(d.changements, 'en')}` : qui(d, 'en')}.` },
    es: (d) => d.annulation
      ? { titre: `Cancelación — ${d.bien}`, corps: `${qui(d, 'es')}: reserva cancelada.` }
      : { titre: `Reserva modificada — ${d.bien}`, corps: `${changements(d.changements, 'es') ? `${qui(d, 'es', false)}: ${changements(d.changements, 'es')}` : qui(d, 'es')}.` }
  },
  // donnees : { bien, prenom, arrivee }
  code_non_resolu: {
    fr: (d) => ({
      titre: `Code d’accès indisponible — ${d.bien}`,
      corps: `${qui(d, 'fr', false)}${d.arrivee ? `, arrivée le ${jourCourt(d.arrivee, 'fr')}` : ''} : le message d’arrivée est retenu. Transmettez le code vous-même, ou vérifiez la serrure.`
    }),
    en: (d) => ({
      titre: `Access code unavailable — ${d.bien}`,
      corps: `${qui(d, 'en', false)}${d.arrivee ? `, arriving ${jourCourt(d.arrivee, 'en')}` : ''}: the arrival message is on hold. Send the code yourself, or check the lock.`
    }),
    es: (d) => ({
      titre: `Código de acceso no disponible — ${d.bien}`,
      corps: `${qui(d, 'es', false)}${d.arrivee ? `, llegada el ${jourCourt(d.arrivee, 'es')}` : ''}: el mensaje de llegada está retenido. Envíe el código usted mismo o revise la cerradura.`
    })
  },
  // ─── Messages (lot 2c-2) ─────────────────────────────────────────────────
  // ⚠ LE BIEN ET LE PRÉNOM, JAMAIS LE TEXTE DU MESSAGE (spec §7, Q6) — ni celui
  // du voyageur, ni le résumé qu'en fait l'IA : l'écran verrouillé se lit par
  // dessus l'épaule.
  // donnees : { bien, prenom }
  urgence_ia: {
    fr: (d) => ({ titre: `Urgence — ${d.bien}`, corps: `${qui(d, 'fr', false)} : l’IA a détecté une urgence dans son message. Répondez-lui.` }),
    en: (d) => ({ titre: `Urgent — ${d.bien}`, corps: `${qui(d, 'en', false)}: the AI flagged an urgent message. Please reply.` }),
    es: (d) => ({ titre: `Urgencia — ${d.bien}`, corps: `${qui(d, 'es', false)}: la IA detectó un mensaje urgente. Respóndale.` })
  },
  // donnees : { bien, prenom, arret: bool } — `arret` : l'IA s'est arrêtée sur
  // ce fil (plafond d'appels), le voyageur attend une réponse à la main.
  info_manquante: {
    fr: (d) => ({ titre: `Information manquante — ${d.bien}`, corps: d.arret
      ? `L’IA s’est arrêtée sur la conversation ${deTiers(d)} : répondez-lui à la main.`
      : `${qui(d, 'fr', false)} pose une question à laquelle l’IA ne sait pas répondre.` }),
    en: (d) => ({ titre: `Missing information — ${d.bien}`, corps: d.arret
      ? `The AI stopped on the conversation with ${tiers(d, 'en')}: please reply manually.`
      : `${qui(d, 'en', false)} asked something the AI can’t answer.` }),
    es: (d) => ({ titre: `Falta información — ${d.bien}`, corps: d.arret
      ? `La IA se detuvo en la conversación con ${tiers(d, 'es')}: respóndale usted.`
      : `${qui(d, 'es', false)} hizo una pregunta que la IA no sabe responder.` })
  },
  // donnees : { bien, prenom, differe: bool, nonDelivree: bool }
  brouillon_ia: {
    fr: (d) => ({ titre: `Réponse à valider — ${d.bien}`, corps: d.nonDelivree
      ? `La réponse automatique à ${tiers(d, 'fr')} n’est pas partie : vérifiez-la et renvoyez-la.`
      : `L’IA a préparé une réponse pour ${tiers(d, 'fr')}.${d.differe ? ' Elle partira seule si vous ne faites rien.' : ''}` }),
    en: (d) => ({ titre: `Reply to approve — ${d.bien}`, corps: d.nonDelivree
      ? `The automatic reply to ${tiers(d, 'en')} was not delivered: check it and send it again.`
      : `The AI drafted a reply for ${tiers(d, 'en')}.${d.differe ? ' It will be sent automatically if you do nothing.' : ''}` }),
    es: (d) => ({ titre: `Respuesta por validar — ${d.bien}`, corps: d.nonDelivree
      ? `La respuesta automática a ${tiers(d, 'es')} no se envió: revísela y reenvíela.`
      : `La IA preparó una respuesta para ${tiers(d, 'es')}.${d.differe ? ' Se enviará sola si no hace nada.' : ''}` })
  },
  // donnees : { bien, prenom }
  message_voyageur: {
    fr: (d) => ({ titre: `Nouveau message ${deTiers(d)} — ${d.bien}`, corps: 'Ouvrez la conversation pour le lire et répondre.' }),
    en: (d) => ({ titre: `New message from ${tiers(d, 'en')} — ${d.bien}`, corps: 'Open the conversation to read it and reply.' }),
    es: (d) => ({ titre: `Nuevo mensaje de ${tiers(d, 'es')} — ${d.bien}`, corps: 'Abra la conversación para leerlo y responder.' })
  },
  // donnees : { bien }
  pause_automatique: {
    fr: (d) => ({ titre: `Réponses automatiques en pause — ${d.bien}`, corps: 'L’IA a envoyé trop de messages dans une même conversation : elle est en pause sur ce logement. Vérifiez la conversation, puis relancez-la.' }),
    en: (d) => ({ titre: `Automatic replies paused — ${d.bien}`, corps: 'The AI sent too many messages in one conversation, so it is paused for this property. Check the conversation, then turn it back on.' }),
    es: (d) => ({ titre: `Respuestas automáticas en pausa — ${d.bien}`, corps: 'La IA envió demasiados mensajes en una misma conversación: está en pausa en este alojamiento. Revise la conversación y vuelva a activarla.' })
  },
  // ─── Ménages (lot 2c-2) ──────────────────────────────────────────────────
  // `prestataire` : le prénom de la prestataire (borné) ; `jour` : la date du
  // ménage (YYYY-MM-DD).
  // donnees : { bien, jour, motif } — `motif: 'jours'` : des prestataires sont
  // liées, mais aucune n'a de jours réglés ; c'est un réglage à faire, pas un
  // manque de monde.
  menage_sans_personne: {
    fr: (d) => ({ titre: `Ménage sans personne — ${d.bien}`, corps: d.motif === 'jours'
      ? `Ménage du ${jourCourt(d.jour, 'fr')} : aucune de vos prestataires n’a de jours réglés pour ce logement. Réglez leurs jours, ou confiez-le à quelqu’un.`
      : `Ménage du ${jourCourt(d.jour, 'fr')} : personne n’est disponible pour le faire. Confiez-le à quelqu’un.` }),
    en: (d) => ({ titre: `Unassigned cleaning — ${d.bien}`, corps: d.motif === 'jours'
      ? `Cleaning on ${jourCourt(d.jour, 'en')}: none of your cleaners has working days set for this property. Set their days, or assign it to someone.`
      : `Cleaning on ${jourCourt(d.jour, 'en')}: nobody is available to do it. Assign it to someone.` }),
    es: (d) => ({ titre: `Limpieza sin asignar — ${d.bien}`, corps: d.motif === 'jours'
      ? `Limpieza del ${jourCourt(d.jour, 'es')}: ninguna de sus personas de limpieza tiene días configurados para este alojamiento. Configure sus días o asígnela a alguien.`
      : `Limpieza del ${jourCourt(d.jour, 'es')}: nadie está disponible para hacerla. Asígnela a alguien.` })
  },
  // donnees : { bien, jour, prestataire }
  menage_pas_vu: {
    fr: (d) => ({ titre: `Ménage pas encore vu — ${d.bien}`, corps: `${borne(d.prestataire, 40) || 'La prestataire'} n’a pas encore vu le ménage du ${jourCourt(d.jour, 'fr')}.` }),
    en: (d) => ({ titre: `Cleaning not seen yet — ${d.bien}`, corps: `${borne(d.prestataire, 40) || 'The cleaner'} hasn’t seen the cleaning on ${jourCourt(d.jour, 'en')} yet.` }),
    es: (d) => ({ titre: `Limpieza aún no vista — ${d.bien}`, corps: `${borne(d.prestataire, 40) || 'La persona de limpieza'} aún no ha visto la limpieza del ${jourCourt(d.jour, 'es')}.` })
  },
  // donnees : { bien, jour, prestataire }
  menage_refuse: {
    fr: (d) => ({ titre: `Ménage refusé — ${d.bien}`, corps: `${borne(d.prestataire, 40) || 'La prestataire'} ne peut pas faire le ménage du ${jourCourt(d.jour, 'fr')}. Confiez-le à quelqu’un d’autre.` }),
    en: (d) => ({ titre: `Cleaning declined — ${d.bien}`, corps: `${borne(d.prestataire, 40) || 'The cleaner'} can’t do the cleaning on ${jourCourt(d.jour, 'en')}. Assign it to someone else.` }),
    es: (d) => ({ titre: `Limpieza rechazada — ${d.bien}`, corps: `${borne(d.prestataire, 40) || 'La persona de limpieza'} no puede hacer la limpieza del ${jourCourt(d.jour, 'es')}. Asígnela a otra persona.` })
  },
  // donnees : { bien, jour, prestataire, pasFait } — le nombre de lignes
  // « Pas fait » seulement, jamais leur texte (spec fiches ménage §4.4).
  controle_fait: {
    fr: (d) => ({ titre: `Contrôle de fin de ménage — ${d.bien}`, corps: `${borne(d.prestataire, 40) || 'La prestataire'} a rendu le contrôle du ménage du ${jourCourt(d.jour, 'fr')}` +
      (d.pasFait ? ` : ${d.pasFait} ligne${d.pasFait > 1 ? 's' : ''} « Pas fait ».` : ', tout est fait.') }),
    en: (d) => ({ titre: `End-of-cleaning check — ${d.bien}`, corps: `${borne(d.prestataire, 40) || 'The cleaner'} completed the check for the cleaning on ${jourCourt(d.jour, 'en')}` +
      (d.pasFait ? `: ${d.pasFait} item${d.pasFait > 1 ? 's' : ''} “Not done”.` : ', everything is done.') }),
    es: (d) => ({ titre: `Control de fin de limpieza — ${d.bien}`, corps: `${borne(d.prestataire, 40) || 'La persona de limpieza'} ha completado el control de la limpieza del ${jourCourt(d.jour, 'es')}` +
      (d.pasFait ? `: ${d.pasFait} punto${d.pasFait > 1 ? 's' : ''} «No hecho».` : ', todo está hecho.') })
  },
  // donnees : { prestataire } — ses disponibilités valent pour tous ses biens.
  disponibilites_modifiees: {
    fr: (d) => ({ titre: `Disponibilités de ${borne(d.prestataire, 40) || 'votre prestataire'}`, corps: 'Elle a modifié ses disponibilités. Vérifiez votre planning de garde.' }),
    en: (d) => ({ titre: `${borne(d.prestataire, 40) || 'Your cleaner'}’s availability`, corps: 'They changed their availability. Check your cleaning schedule.' }),
    es: (d) => ({ titre: `Disponibilidad de ${borne(d.prestataire, 40) || 'su persona de limpieza'}`, corps: 'Ha modificado su disponibilidad. Revise su calendario de limpiezas.' })
  },
  // ─── Avis (lot 2c-2) ──────────────────────────────────────────────────────
  // donnees : { bien, note (DÉJÀ sur 5, ou null), canal, revele } —
  // jamais le texte de l'avis, jamais le voyageur : un membre qui n'a que le
  // domaine `avis` ne voit pas qui a séjourné (constat S1).
  avis: {
    fr: (d) => ({ titre: `${d.revele ? 'Avis révélé' : 'Nouvel avis'} — ${d.bien}`, corps: corpsAvis(d, 'fr') }),
    en: (d) => ({ titre: `${d.revele ? 'Review revealed' : 'New review'} — ${d.bien}`, corps: corpsAvis(d, 'en') }),
    es: (d) => ({ titre: `${d.revele ? 'Reseña revelada' : 'Nueva reseña'} — ${d.bien}`, corps: corpsAvis(d, 'es') })
  },
  // donnees : { bien, rempli: bool, prestataire, echeance (YYYY-MM-DD de Paris,
  // à venir, ou null), derniere: bool, auto: null|'rappel'|'echec',
  // publication_jour, publication_heure } — `rempli` : la prestataire a rempli
  // sa part ; `auto` : la publication automatique (prévue, ou qui n'a pas
  // abouti) ; sinon c'est une RELANCE (J-5, ou J-1 si `derniere`).
  // ⚠ FORMULATION NEUTRE : un membre en lecture seule la reçoit aussi, et ne
  // peut pas publier — le texte dit l'état, pas un ordre.
  evaluation_voyageur: {
    fr: (d) => ({ titre: `Évaluation du voyageur — ${d.bien}`, corps: corpsEvaluation(d, 'fr') }),
    en: (d) => ({ titre: `Guest review — ${d.bien}`, corps: corpsEvaluation(d, 'en') }),
    es: (d) => ({ titre: `Evaluación del huésped — ${d.bien}`, corps: corpsEvaluation(d, 'es') })
  },
  // ─── Prix (sous-lot 4d, étape 3) ──────────────────────────────────────────
  // donnees : { bien, nom, debut, fin } — le nom est celui que l'HÔTE a donné
  // à son événement (jamais un texte de voyageur), borné.
  // ⚠ FORMULATION NEUTRE, comme l'évaluation : elle dit l'état et ce qu'il
  // change, pas un ordre.
  dates_evenement: {
    fr: (d) => ({
      titre: `Dates à préciser — ${d.bien}`,
      corps: `« ${borne(d.nom, 60) || 'Votre événement'} » est réglé sur une période probable, ${periodeDatee(d.debut, d.fin, 'fr', d.aujourdhui)}. Une fois ses vraies dates resserrées, les prix des autres nuits redescendent.`
    }),
    en: (d) => ({
      titre: `Dates to confirm — ${d.bien}`,
      corps: `“${borne(d.nom, 60) || 'Your event'}” is set on a likely period, ${periodeDatee(d.debut, d.fin, 'en', d.aujourdhui)}. Once narrowed to its actual dates, the other nights’ prices come back down.`
    }),
    es: (d) => ({
      titre: `Fechas por precisar — ${d.bien}`,
      corps: `«${borne(d.nom, 60) || 'Su evento'}» está fijado en un periodo probable, ${periodeDatee(d.debut, d.fin, 'es', d.aujourdhui)}. Una vez ajustado a sus fechas reales, los precios de las demás noches vuelven a bajar.`
    })
  },
  // donnees : { bien, nuits: ['YYYY-MM-DD'], relance: bool }
  surreservation: {
    fr: (d) => ({
      titre: `${d.relance ? 'Relance — ' : ''}Surréservation — ${d.bien}`,
      corps: `${(d.nuits || []).length} nuit(s) en conflit : ${listeDeJours(d.nuits, 'fr')}. Ouvrez HôteSmart pour arrêter cette alerte.`
    }),
    en: (d) => ({
      titre: `${d.relance ? 'Reminder — ' : ''}Overbooking — ${d.bien}`,
      corps: `${(d.nuits || []).length} night(s) in conflict: ${listeDeJours(d.nuits, 'en')}. Open HôteSmart to stop this alert.`
    }),
    es: (d) => ({
      titre: `${d.relance ? 'Recordatorio — ' : ''}Sobreventa — ${d.bien}`,
      corps: `${(d.nuits || []).length} noche(s) en conflicto: ${listeDeJours(d.nuits, 'es')}. Abra HôteSmart para detener esta alerta.`
    })
  }
}

/**
 * Le texte d'un événement, dans une langue. Rend `null` pour un événement sans
 * rédaction : l'appelant n'envoie alors rien (et le dit), plutôt qu'un vide.
 */
function rediger (code, langue, donnees = {}) {
  const e = EVENEMENTS[code]
  if (!e) return null
  const l = langueDe(langue)
  const f = e[l] || e.fr
  // Un bien dont on n'a pas su lire le nom se dit « votre logement », jamais
  // « null » ni un identifiant technique.
  const d = donnees || {}
  const t = f(d.bien ? d : { ...d, bien: BIEN_INCONNU[l] })
  // Un essai se dit comme tel : la personne ne doit jamais croire à une vraie
  // surréservation en recevant son essai.
  return donnees && donnees.essai ? { ...t, titre: `${ESSAI[l]} — ${t.titre}` } : t
}

const ESSAI = { fr: 'Essai', en: 'Test', es: 'Prueba' }
const BIEN_INCONNU = { fr: 'votre logement', en: 'your property', es: 'su alojamiento' }

// Les événements qui ont un texte (lots 2c-1 et 2c-2).
function rediges () {
  return Object.keys(EVENEMENTS)
}

// Les données d'un ESSAI (POST /api/push, `essai_evenement`) : un logement
// fictif, jamais un vrai bien ni un vrai voyageur.
function exemple (code, maintenant = Date.now()) {
  const jour = (t) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Paris', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(t))
  const EXEMPLES = {
    surreservation: { bien: 'Logement d’essai', nuits: [jour(maintenant), jour(maintenant + 86400000)] },
    reservation: { bien: 'Logement d’essai', prenom: 'Camille', arrivee: jour(maintenant + 7 * 86400000), depart: jour(maintenant + 9 * 86400000), canal: 'Offline' },
    annulation_modification: { bien: 'Logement d’essai', prenom: 'Camille', arrivee: jour(maintenant + 7 * 86400000), depart: jour(maintenant + 9 * 86400000), annulation: true },
    code_non_resolu: { bien: 'Logement d’essai', prenom: 'Camille', arrivee: jour(maintenant) },
    urgence_ia: { bien: 'Logement d’essai', prenom: 'Camille' },
    info_manquante: { bien: 'Logement d’essai', prenom: 'Camille' },
    brouillon_ia: { bien: 'Logement d’essai', prenom: 'Camille', differe: true },
    message_voyageur: { bien: 'Logement d’essai', prenom: 'Camille' },
    pause_automatique: { bien: 'Logement d’essai' },
    menage_sans_personne: { bien: 'Logement d’essai', jour: jour(maintenant + 2 * 86400000) },
    menage_pas_vu: { bien: 'Logement d’essai', jour: jour(maintenant + 86400000), prestataire: 'Camille' },
    menage_refuse: { bien: 'Logement d’essai', jour: jour(maintenant + 3 * 86400000), prestataire: 'Camille' },
    disponibilites_modifiees: { prestataire: 'Camille' },
    controle_fait: { bien: 'Logement d’essai', jour: jour(maintenant), prestataire: 'Camille', pasFait: 1 },
    avis: { bien: 'Logement d’essai', note: 4.7, canal: 'airbnb' },
    evaluation_voyageur: { bien: 'Logement d’essai', rempli: true, prestataire: 'Camille', echeance: jour(maintenant + 10 * 86400000) },
    dates_evenement: { bien: 'Logement d’essai', nom: 'Festival d’essai', debut: jour(maintenant + 90 * 86400000), fin: jour(maintenant + 104 * 86400000), aujourdhui: jour(maintenant) }
  }
  return EXEMPLES[code] ? { ...EXEMPLES[code], essai: true } : null
}

// ─── Le regroupement de fin de plage ────────────────────────────────────────
const REGROUPEMENT = {
  fr: (n) => `${n} alerte(s) pendant vos heures calmes`,
  en: (n) => `${n} alert(s) during your quiet hours`,
  es: (n) => `${n} alerta(s) durante sus horas tranquilas`
}

// Un seul message pour plusieurs notifications : le titre compte, le corps
// liste les titres (cinq au plus, puis « et N autres »).
// ⚠ UN CONTACT LIBRE N'A PAS D'HEURES CALMES À LUI (review de l'étape 1 du
// 2c-3, constat 6) : ce sont celles du titulaire qui l'ont fait attendre.
const REGROUPEMENT_CONTACT = {
  fr: (n) => `${n} alerte(s) reçue(s) pendant les heures calmes de l’hôte`,
  en: (n) => `${n} alert(s) received during the host’s quiet hours`,
  es: (n) => `${n} alerta(s) recibida(s) durante las horas tranquilas del anfitrión`
}
function regrouper (langue, items, { contact = false } = {}) {
  const l = langueDe(langue)
  if (items.length === 1) return { titre: items[0].titre, corps: items[0].corps }
  const titres = items.map(i => i.titre)
  const max = 5
  const reste = titres.length - max
  const lignes = titres.slice(0, max)
  if (reste > 0) lignes.push({ fr: `et ${reste} autre(s)`, en: `and ${reste} more`, es: `y ${reste} más` }[l])
  return { titre: (contact ? REGROUPEMENT_CONTACT : REGROUPEMENT)[l](items.length), corps: lignes.join('\n') }
}

// ─── Le dernier appareil ────────────────────────────────────────────────────
// Décision Q13 : quand le dernier appareil abonné d'une personne disparaît
// (appli retirée, permission coupée), elle est prévenue par e-mail — sinon elle
// croit être prévenue alors qu'elle ne l'est plus.
const DERNIER_APPAREIL = {
  fr: {
    sujet: 'HôteSmart — vos notifications ne vous arrivent plus',
    texte: 'Aucun de vos appareils ne reçoit plus les notifications d’HôteSmart : l’application a été retirée ou l’autorisation coupée. Pour les retrouver, ouvrez HôteSmart, puis Réglages, Notifications, « Recevoir les notifications sur cet appareil ». En attendant, vos alertes vous arrivent par e-mail, et par SMS si vous l’avez coché.',
    lien: 'Ouvrir les réglages des notifications'
  },
  en: {
    sujet: 'HôteSmart — your notifications no longer reach you',
    texte: 'None of your devices receives HôteSmart notifications any more: the app was removed or the permission turned off. To get them back, open HôteSmart, then Settings, Notifications, “Receive notifications on this device”. Meanwhile, your alerts reach you by e-mail, and by text message if you ticked it.',
    lien: 'Open notification settings'
  },
  es: {
    sujet: 'HôteSmart — sus notificaciones ya no le llegan',
    texte: 'Ninguno de sus dispositivos recibe ya las notificaciones de HôteSmart: se quitó la aplicación o se desactivó el permiso. Para recuperarlas, abra HôteSmart, luego Ajustes, Notificaciones, «Recibir las notificaciones en este dispositivo». Mientras tanto, sus alertas le llegan por correo, y por SMS si lo marcó.',
    lien: 'Abrir los ajustes de notificaciones'
  }
}

const OUVRIR = { fr: 'Ouvrir HôteSmart', en: 'Open HôteSmart', es: 'Abrir HôteSmart' }

const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, c =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]))

// L'adresse du site, comme lib/stripe-hote.js et api/booking-links.js la lisent :
// staging porte la sienne dans APP_URL (docs/STAGING.md), la production retombe
// sur son domaine.
function siteParDefaut () {
  return adressePublique()
}

// Le lien d'un e-mail : l'adresse du site et un CHEMIN du site. Un chemin qui
// n'en est pas un ne fait pas de lien plutôt qu'un lien faux.
function lienDuSite (site, chemin) {
  if (!site || typeof chemin !== 'string' || !chemin.startsWith('/') || chemin.startsWith('//')) return null
  return String(site).replace(/\/+$/, '') + chemin
}

// L'e-mail d'une notification (ou d'un regroupement) : tout passe par `esc`.
function email ({ langue, titre, corps, chemin, site = siteParDefaut() }) {
  const l = langueDe(langue)
  const lien = lienDuSite(site, chemin)
  const paragraphes = String(corps || '').split('\n').map(p => `<p>${esc(p)}</p>`).join('')
  return {
    sujet: `HôteSmart — ${titre}`.replace(/[\r\n]+/g, ' ').slice(0, 160),
    html: `<h3>${esc(titre)}</h3>${paragraphes}${lien ? `<p><a href="${esc(lien)}">${esc(OUVRIR[l])}</a></p>` : ''}`
  }
}

// L'e-mail d'un CONTACT LIBRE (lot 2c-3) : il n'a pas de compte, donc pas de
// lien vers l'application — mais un lien pour ne plus rien recevoir (Q30).
// ⚠ LE LIEN OUVRE UNE PAGE QUI DEMANDE DE CONFIRMER, il ne désinscrit pas à lui
// seul : les messageries d'entreprise ouvrent les liens d'un e-mail pour les
// analyser, et un lien qui agirait sur un simple GET désinscrirait le contact
// sans qu'il l'ait voulu.
const DESINSCRIPTION = {
  fr: { texte: 'Vous recevez cette alerte parce que l’hôte de ce logement vous a ajouté à ses contacts.', lien: 'Ne plus recevoir ces alertes' },
  en: { texte: 'You receive this alert because the host of this property added you to their contacts.', lien: 'Stop receiving these alerts' },
  es: { texte: 'Recibe esta alerta porque el anfitrión de este alojamiento le añadió a sus contactos.', lien: 'Dejar de recibir estas alertas' }
}
const CHEMIN_DESINSCRIPTION = '/api/alertes-desinscription'
function lienDesinscription (jeton, site = siteParDefaut()) {
  return jeton ? lienDuSite(site, `${CHEMIN_DESINSCRIPTION}?jeton=${encodeURIComponent(String(jeton))}`) : null
}
function emailContact ({ langue, titre, corps, jeton, site = siteParDefaut() }) {
  const t = DESINSCRIPTION[langueDe(langue)]
  const lien = lienDesinscription(jeton, site)
  const paragraphes = String(corps || '').split('\n').map(p => `<p>${esc(p)}</p>`).join('')
  return {
    sujet: `HôteSmart — ${titre}`.replace(/[\r\n]+/g, ' ').slice(0, 160),
    html: `<h3>${esc(titre)}</h3>${paragraphes}<hr><p><small>${esc(t.texte)}`
      + `${lien ? ` <a href="${esc(lien)}">${esc(t.lien)}</a>` : ''}</small></p>`
  }
}

function emailDernierAppareil ({ langue, site = siteParDefaut() }) {
  const t = DERNIER_APPAREIL[langueDe(langue)]
  const lien = lienDuSite(site, '/settings?onglet=notifications')
  return {
    sujet: t.sujet,
    html: `<p>${esc(t.texte)}</p>${lien ? `<p><a href="${esc(lien)}">${esc(t.lien)}</a></p>` : ''}`
  }
}

// Le SMS : le titre et le corps, sur 300 caractères au plus.
function sms ({ titre, corps }) {
  return `HôteSmart — ${titre}\n${corps || ''}`.slice(0, 300)
}

// L'ESSAI D'UN CONTACT LIBRE (étape 3, Q32) : il dit ce qu'il est, et ce que la
// personne recevra ici. Dans la langue du titulaire (Q31).
const ESSAI_CONTACT = {
  fr: { titre: 'Essai', corps: 'Ceci est un essai. C’est à cette adresse que vous recevrez les alertes que l’hôte vous a confiées pour ses logements.' },
  en: { titre: 'Test', corps: 'This is a test. This is where you will receive the alerts the host has entrusted to you for their properties.' },
  es: { titre: 'Prueba', corps: 'Esto es una prueba. Aquí recibirá las alertas que el anfitrión le ha confiado para sus alojamientos.' }
}
function essaiContact (langue) {
  return ESSAI_CONTACT[langueDe(langue)]
}

// LA PAGE DE DÉSINSCRIPTION (publique, api/alertes-desinscription.js) : deux
// clics, parce qu'une messagerie d'entreprise ouvre les liens pour les inspecter.
const PAGE_DESINSCRIPTION = {
  fr: {
    titre: 'Alertes HôteSmart',
    inscrit: (adresse) => `Vous recevez à ${adresse} les alertes qu’un hôte vous a confiées.`,
    desinscrit: (adresse) => `Vous ne recevez plus à ${adresse} les alertes qu’un hôte vous avait confiées.`,
    biens: 'Logements concernés :',
    arreter: 'Ne plus recevoir ces alertes',
    reprendre: 'Recevoir à nouveau ces alertes',
    fait_arret: 'C’est fait : vous ne recevrez plus ces alertes. L’hôte le verra dans ses réglages.',
    fait_reprise: 'C’est fait : vous recevrez à nouveau ces alertes.',
    invalide: 'Ce lien n’est plus valable. L’hôte a peut-être retiré ce contact.',
    panne: 'Le service ne répond pas pour le moment. Réessayez dans quelques minutes.'
  },
  en: {
    titre: 'HôteSmart alerts',
    inscrit: (adresse) => `You receive at ${adresse} the alerts a host has entrusted to you.`,
    desinscrit: (adresse) => `You no longer receive at ${adresse} the alerts a host had entrusted to you.`,
    biens: 'Properties concerned:',
    arreter: 'Stop receiving these alerts',
    reprendre: 'Receive these alerts again',
    fait_arret: 'Done: you will no longer receive these alerts. The host will see it in their settings.',
    fait_reprise: 'Done: you will receive these alerts again.',
    invalide: 'This link is no longer valid. The host may have removed this contact.',
    panne: 'The service is not responding right now. Please try again in a few minutes.'
  },
  es: {
    titre: 'Alertas de HôteSmart',
    inscrit: (adresse) => `Recibe en ${adresse} las alertas que un anfitrión le ha confiado.`,
    desinscrit: (adresse) => `Ya no recibe en ${adresse} las alertas que un anfitrión le había confiado.`,
    biens: 'Alojamientos afectados:',
    arreter: 'Dejar de recibir estas alertas',
    reprendre: 'Volver a recibir estas alertas',
    fait_arret: 'Hecho: ya no recibirá estas alertas. El anfitrión lo verá en sus ajustes.',
    fait_reprise: 'Hecho: volverá a recibir estas alertas.',
    invalide: 'Este enlace ya no es válido. Puede que el anfitrión haya retirado este contacto.',
    panne: 'El servicio no responde en este momento. Inténtelo de nuevo en unos minutos.'
  }
}

// La page entière, sans script ni ressource extérieure. `etat` : 'inscrit',
// 'desinscrit', 'fait_arret', 'fait_reprise', 'invalide', 'panne'.
function pageDesinscription ({ langue, etat, adresse = '', biens = [], jeton = '' }) {
  const l = langueDe(langue)
  const t = PAGE_DESINSCRIPTION[l]
  let corps
  if (etat === 'inscrit' || etat === 'desinscrit') {
    const bouton = etat === 'inscrit' ? t.arreter : t.reprendre
    const action = etat === 'inscrit' ? 'arreter' : 'reprendre'
    corps = `<p>${esc(etat === 'inscrit' ? t.inscrit(adresse) : t.desinscrit(adresse))}</p>`
      + (biens.length ? `<p>${esc(t.biens)} ${biens.map(esc).join(', ')}</p>` : '')
      + `<form method="post" action="${CHEMIN_DESINSCRIPTION}"><input type="hidden" name="jeton" value="${esc(jeton)}">`
      + `<input type="hidden" name="action" value="${action}"><button type="submit">${esc(bouton)}</button></form>`
  } else {
    corps = `<p>${esc(t[etat] || t.invalide)}</p>`
  }
  return '<!DOCTYPE html>'
    + `<html lang="${l}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">`
    + `<meta name="robots" content="noindex, nofollow"><title>${esc(t.titre)}</title>`
    + '<style>body{font-family:system-ui,sans-serif;max-width:32rem;margin:3rem auto;padding:0 1rem;line-height:1.5;color:CanvasText;background:Canvas}'
    + 'button{font:inherit;padding:.6rem 1rem;border-radius:8px;border:1px solid currentColor;background:Canvas;color:CanvasText;cursor:pointer}</style>'
    + `</head><body><h1 style="font-size:1.25rem">${esc(t.titre)}</h1>${corps}</body></html>`
}

module.exports = { LANGUES, langueDe, jourCourt, rediger, rediges, exemple, regrouper, email, emailContact, lienDesinscription, CHEMIN_DESINSCRIPTION, emailDernierAppareil, sms, essaiContact, pageDesinscription }
