// ═══════════════════════════════════════════════════════════════════════════
// HôteSmart — LE remplaceur de balises, et il n'y en a qu'un
//
// Chantier « Base de connaissance V5 », lot 1.
// Spec : docs/specs/spec-base-connaissance-v5.md
//
// ⚠ POURQUOI CE FICHIER EXISTE. Le remplacement vivait en DEUX copies :
// `lib/message-builder.js` (codes d'acces, app menage) et
// `lib/cron-messages.js` (messages programmes). Elles avaient DEJA diverge, et
// l'ecart mordait sur un envoi au voyageur :
//
//   · `cron-messages` ne lisait JAMAIS la base pour `{wifi_nom}` et
//     `{wifi_mdp}` — il posait le marqueur en toutes circonstances, et comme
//     ces deux balises n'entraient pas dans les « manquants », le message
//     partait au voyageur avec « [WIFI NOM] » en clair. Latent aujourd'hui
//     (aucun des onze modeles de production ne les utilise), reel demain.
//   · `{logement}` venait de `booking.propName` d'un cote, de `property.name`
//     de l'autre ; `{adresse}` et `{telephone_hote}` avaient un repli provider
//     d'un cote seulement.
//
// La V5 ajoute un TROISIEME usage — les reponses pretes, cote hote et cote IA.
// Une troisieme copie aurait diverge a son tour : c'est pour ca que le lot 1
// vient AVANT l'ecran.
//
// ⚠ CE MODULE NE DECIDE PAS DE BLOQUER. Il REND ce qu'il a constate
// (`manquants`, `inconnues`, `codeNonResolu`) et chaque appelant garde sa
// politique, parce qu'elles sont legitimement differentes : les messages
// programmes refusent d'envoyer et alertent l'hote, le chemin de la serrure a
// sa propre garde (`hasUnresolvedCode`), et l'ecran affichera une etiquette
// rouge. ⚠ C'est ce partage qui a ete mal applique une fois : la premiere
// version du lot 1b a fait entrer le code dans `manquants`, donc le module
// decidait de bloquer — et il bloquait la GENERATION, pas l'envoi.
// ═══════════════════════════════════════════════════════════════════════════

const { normaliserHeure } = require('./heures-logement')

// Sentinelle posee quand le code de la serrure est indisponible (PIN null).
const UNRESOLVED_CODE = '[CODE À INSÉRER]'

// ⚠ UNE BALISE RESTEE DANS LE TEXTE est une variable que personne ne connait :
// le modele la porte, la substitution ne l'a pas vue. Meme motif qu'avant le
// lot (lib/cron-messages.js), garde a l'identique.
const VARIABLE = /\{[\p{L}\p{N}_ ]{1,40}\}/u
const VARIABLES = /\{[\p{L}\p{N}_ ]{1,40}\}/gu

// ⚠ « OU LE REMPLIR » NOMME L'ECRAN V5, ET L'ECRAN EXISTE DESORMAIS (lot 3) :
// Messages, bouton « Base de connaissance », bloc « Infos du logement », puis
// l'information sous SON etiquette — celle que l'ecran affiche, pas le libelle
// de l'ancienne page (« Heure de check-in »), qui redirige vers le nouvel ecran.
// L'alerte « info manquante » envoyee a l'hote lit ce chemin : il doit mener a
// un endroit qu'il trouve.
// ⚠ ET L'ECRAN A CHANGE LE 8 NOVEMBRE 2026 (lot « Accueil du voyageur »,
// decision de Thierry du 6 novembre) : ces infos vivent dans la FICHE DU
// LOGEMENT, bloc « Accueil du voyageur » ; l'adresse, elle, dans le bloc « Le
// logement » — c'est la seule adresse. Le nom du logement s'insere entre les
// deux quand l'alerte le connait (`ouRemplir`), sinon le chemin dit « <nom du
// logement> ».
const OU_ECRAN = 'Logements → <nom du logement> → Accueil du voyageur'
const OU_ADRESSE = 'Logements → <nom du logement> → Le logement → Adresse'

// ⚠ LA LISTE FAIT FOI, ET ELLE PORTE L'ORIGINE DE CHAQUE VALEUR.
// `etiquette` est ce que l'ecran V5 montre a la place de `{…}` (direction du
// 3 novembre 2026 : jamais d'accolades sous les yeux de l'hote).
// `ou` dit OU la remplir, et c'est ce que lit l'alerte « info manquante ».
const BALISES = {
  prenom:   { origine: 'reservation', etiquette: 'Prénom' },
  nom:      { origine: 'reservation', etiquette: 'Nom' },
  arrivee:  { origine: 'reservation', etiquette: "Date d'arrivée" },
  depart:   { origine: 'reservation', etiquette: 'Date de départ' },
  logement: { origine: 'reservation', etiquette: 'Logement' },

  // ⚠ CES DEUX-LA ONT UN DEFAUT RAISONNABLE, donc ni marqueur ni alerte : un
  // bien sans horaire regle garde l'horaire usuel, et c'est un fait, pas un
  // trou. La convention « marqueur plutot que blanc » ne vaut que pour ce qui
  // n'a aucun defaut acceptable.
  // ⚠ ET ELLES VIVENT DANS LA FICHE, PAS DANS LA BASE (decision de Thierry du
  // 22 novembre 2026, spec heures-logement) : `fiche: true`, comme l'adresse.
  // Le remplaceur ne lit plus jamais une ligne `checkin` / `checkout` de la
  // base, meme s'il en reste une — sinon une heure tapee jadis dans la base
  // passerait devant celle que l'hote corrige dans sa fiche, et l'alerte du
  // menage, qui lit la fiche, ne dirait pas la meme heure que le message.
  checkin:  { origine: 'base', fiche: true, etiquette: "Heure d'arrivée", defaut: '18:00',
              ou: `${OU_ECRAN} → Heure d'arrivée` },
  checkout: { origine: 'base', fiche: true, etiquette: 'Heure de départ', defaut: '10:00',
              ou: `${OU_ECRAN} → Heure de départ` },

  // ⚠ UNE SEULE ADRESSE, CELLE DE LA FICHE (decision de Thierry du 8 novembre
  // 2026). `fiche: true` : le remplaceur ne lit plus jamais une ligne
  // `adresse` de la base, meme s'il en reste une — sinon une ancienne adresse
  // tapee dans la base passerait devant celle que l'hote corrige dans sa fiche.
  adresse:        { origine: 'base', fiche: true, etiquette: 'Adresse', marqueur: '[ADRESSE]',
                    ou: OU_ADRESSE },
  telephone_hote: { origine: 'base', etiquette: 'Téléphone', marqueur: '[TÉLÉPHONE HÔTE]',
                    ou: `${OU_ECRAN} → Téléphone` },
  wifi_nom:       { origine: 'base', etiquette: 'Nom wifi', marqueur: '[WIFI NOM]',
                    ou: `${OU_ECRAN} → Nom wifi` },
  wifi_mdp:       { origine: 'base', etiquette: 'Mot de passe wifi', marqueur: '[WIFI MOT DE PASSE]',
                    ou: `${OU_ECRAN} → Mot de passe wifi` },

  // ⚠ LE CODE N'ENTRE PAS DANS `manquants` — il a son propre drapeau,
  // `codeNonResolu`, et la raison est dans le corps de `remplacerBalises` : un
  // manque fait refuser la GENERATION, et refuser de generer ferme aussi la
  // proposition que l'hote complete a la main. Pour le code, c'est la seule
  // issue qui existe.
  //
  // ⚠ LA GARDE COUVRE DESORMAIS TOUS LES CHEMINS D'ENVOI AUTOMATIQUE — et
  // « automatique » n'est pas un detail : un hote qui clique Envoyer sur la
  // proposition sans la lire envoie encore le marqueur. C'est le lot 4 qui
  // fermera cette porte-la (bouton gris tant que le marqueur est dans le
  // texte). Un « tous les chemins » ecrit a la main se lirait comme une mesure.
  // (decision de Thierry du
  // 3 novembre 2026, lot 1b), mais elle refuse l'ENVOI, pas la preparation.
  // Avant, elle n'existait qu'a un endroit du depot
  // (`lib/cron-arrival-code.js:560`) : un modele d'arrivee portant
  // `{code_acces}` envoyait « [CODE À INSÉRER] » en clair au voyageur, apres
  // etre passe par Haiku. Mesure du 3 novembre : aucun modele de production de
  // type `arrival`, `departure` ou `booking_confirmed` ne le porte — les deux
  // qui le portent sont `menage_done`, envoyes par le chemin serrure, qui
  // FOURNIT le code. Rien ne change donc aujourd'hui.
  // ⚠ PAS DE `ou` ICI, ET C'EST MESURE : `prevenirManque` l'insere dans
  // « A renseigner dans ${ou}. Le message repartira au prochain cycle une fois
  // l'information saisie. » — une phrase agrammaticale et FAUSSE pour un code,
  // puisque rien ne se saisit nulle part et qu'un `booking_confirmed` est
  // one-shot : le message n'est pas en attente, il est perdu. Le code ne passe
  // donc pas par ce gabarit.
  code_acces:     { origine: 'serrure', etiquette: "Code d'accès", marqueur: UNRESOLVED_CODE }
}

// ⚠ « OU LE REMPLIR » DOIT ETRE VRAI AUJOURD'HUI, PAS APRES LE LOT 3, ET LES
// LIBELLES SONT CEUX QUE L'ECRAN PORTE — mesures dans
// `apps/agent-ai/knowledge.html`, qui dit « Heure de check-in » et « Heure de
// check-out », pas « Heure d'arrivee ». Deux fois de suite j'ai ecrit un chemin
// plausible au lieu d'aller le lire : la premiere pointait une section du lot 3,
// la seconde un libelle qui n'existe nulle part. Mon
// premier jet pointait « Base de connaissance → Infos du logement », la forme
// de l'ecran V5 — qui n'existe pas encore. Un hote lisant cette alerte serait
// parti chercher une section introuvable. Ces chemins suivront l'ecran quand
// l'ecran existera, dans le lot 3, et le test de parite de ce fichier le
// rappellera en rougissant.
// ⚠ C'EST FAIT (lot 3, 5 novembre 2026) : `OU_ECRAN` ci-dessus nomme l'ecran
// V5, et chaque chemin finit par l'ETIQUETTE de la balise — un test exige
// qu'elle soit celle de `etiquetteDe`, pour que l'alerte et l'ecran disent le
// meme mot.
const DE_LA_BASE = Object.keys(BALISES).filter(c => BALISES[c].origine === 'base')

// Les valeurs qui partent MOT POUR MOT, quelle que soit la langue du message
// (chantier traduction, etape 2) : un nom propre, une adresse postale, un
// telephone, les identifiants du wifi. Le code d'acces s'y ajoute quand il est
// pose. Les dates et les heures, elles, se traduisent : leurs chiffres sont
// gardes par ailleurs (`lib/messages/langue-voyageur.js`).
// ⚠ LE PRENOM DU VOYAGEUR AUSSI (recette du 14 decembre 2026) : « Maria »
// est ressorti « María » de la traduction espagnole. On ecrit le prenom tel
// que la reservation le porte, jamais tel que le modele le corrige.
const VERBATIM = new Set(['prenom', 'logement', 'adresse', 'telephone_hote', 'wifi_nom', 'wifi_mdp'])

// ⚠ UN SEUL FORMAT DE DATE, SUR TOUS LES CHEMINS — decision de Thierry du
// 3 novembre 2026 (lot 1b), confirmee dans sa fenetre parce qu'elle CHANGE le
// texte recu par le voyageur : les messages programmes rendaient
// « 02 novembre 2026 » (`formatDate` de lib/cron-shared.js), ils rendront
// « lundi 2 novembre » comme le code d'acces.
//
// ⚠ ET L'INJECTION A ETE RETIREE, PAS SEULEMENT INUTILISEE. Le lot 1 avait
// rendu le format injectable pour ne rien changer ; laisser le point
// d'injection en place aurait permis a un appelant futur de redivergier en une
// ligne, sans conflit et sans test rouge. Un seul format veut dire qu'il n'y a
// plus d'endroit ou en choisir un autre.
// ⚠ TOUT SE LIT EN HEURE DE PARIS, ET C'EST UN CONSTAT DE REVIEW MESURE.
// Une date ecrite « 2026-12-31 » est minuit UTC ; les getters de `Date` sont
// LOCAUX, et les fonctions Vercel tournent en UTC. Mesure du 3 novembre 2026,
// `TZ=UTC`, a l'instant 2026-12-31T23:30:00Z — il est le 1er janvier 2027 a
// Paris :
//   sejour 2026-12-31 -> « jeudi 31 décembre »      (l'annee aurait du se dire)
//   sejour 2027-01-05 -> « mardi 5 janvier 2027 »   (elle n'aurait pas du)
// Une heure par an, douze cycles de cron, dans le message qui CONFIRME une
// reservation. Et sous un fuseau a decalage negatif, le JOUR lui-meme etait
// faux. Meme convention que le reste du depot (`lib/moteur-prix.js`,
// `lib/logement/lecture.js`) : `Intl`, fuseau nomme.
const FUSEAU = 'Europe/Paris'
const FORMAT_PARIS = new Intl.DateTimeFormat('fr-FR',
  { timeZone: FUSEAU, weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })
const partiesParis = (d) => Object.fromEntries(
  FORMAT_PARIS.formatToParts(d).map(x => [x.type, x.value]))

// ⚠ L'ANNEE N'APPARAIT QUE SI LE SEJOUR N'EST PAS DANS L'ANNEE EN COURS —
// decision de Thierry du 3 novembre 2026. Le format long n'en portait aucune :
// une confirmation envoyee aujourd'hui pour novembre 2027 disait « pour le
// mardi 2 novembre » sans dire laquelle, dans le message qui CONFIRME une
// reservation. La porter toujours aurait alourdi l'immense majorite des
// messages, qui parlent du mois qui vient.
//
// ⚠ ET `maintenant` EST INJECTABLE, PARCE QUE CETTE FONCTION LIT L'HORLOGE.
// C'est la regle du depot : un test qui lit l'horloge prend des dates
// RELATIVES, un test qui injecte le temps peut figer ses dates. Sans ce
// parametre, tout test de cette fonction deviendrait faux le 1er janvier.
function formatDate (dateStr, maintenant) {
  if (!dateStr) return ''
  const d = new Date(dateStr)
  if (isNaN(d)) return dateStr

  // ⚠ UN INSTANT DE REFERENCE INUTILISABLE RETOMBE SUR L'HORLOGE — constat de
  // review. `maintenant == null` etait la seule garde : un horodatage en
  // SECONDES (le JSDoc disait « number » sans preciser), `''`, `NaN` ou une
  // chaine quelconque faisaient dire l'annee sur TOUTES les dates, en silence,
  // dans du texte qui part au voyageur.
  // ⚠ ET `isNaN` NE SUFFIT PAS : un horodatage en SECONDES est une date
  // VALIDE — `new Date(1762000000)` tombe en janvier 1970 — donc l'annee se
  // disait sur toutes les dates, en silence. Un instant de reference plausible
  // est forcement au-dela de 1973 en millisecondes (1e11) ; en dessous, c'est
  // un appelant qui s'est trompe d'unite, et on retombe sur l'horloge.
  const brut = maintenant == null ? Date.now() : maintenant
  const douteux = typeof brut === 'number' && brut < 1e11
  const essai = douteux ? new Date(NaN) : new Date(brut)
  const ref = isNaN(essai) ? new Date() : essai

  const p = partiesParis(d)
  const annee = p.year === partiesParis(ref).year ? '' : ` ${p.year}`
  // ⚠ « 1er », PAS « 1 » — constat de review, et c'etait un defaut anterieur au
  // lot que mon test allait FIGER : « le 1 janvier » n'est pas du francais, et
  // c'est une confirmation de reservation qui l'affiche en clair.
  const jour = p.day === '1' ? '1er' : p.day
  return `${p.weekday} ${jour} ${p.month}${annee}`
}


// ⚠ UN PRENOM MANQUANT NE PART JAMAIS EN CLAIR NI EN « Voyageur » (decision de
// Thierry, 8 octobre 2026). Avec prenom : remplace. Sans : « Bonjour {prenom}, »
// donne « Bonjour, » ; « {prenom}, bienvenue » en tete de ligne donne
// « Bienvenue ».
// ⚠ PAR FONCTION ICI AUSSI, ET C'EST UN CONSTAT DE LA SECONDE REVIEW : mon
// premier correctif avait converti TOUT le reste et oublie `{prenom}` — le
// champ le plus souvent substitue du produit, et du texte libre venu de l'OTA.
// Mesure : « C$`D » donnait « Bonjour CBonjour D » (le texte d'avant recopie),
// « Jo$$ie » donnait « Jo$ie », et « A$&B » laissait `{prenom}` dans le texte,
// donc l'hote etait accuse d'une « variable inconnue » qu'il n'avait pas ecrite.
function prenomNeutre (text, firstName) {
  const prenom = String(firstName || '').trim()
  if (prenom) return text.replace(/{prenom}/g, () => prenom)
  return text
    .replace(/^([ \t]*){prenom}[ \t]*,?[ \t]*(\S)/gm, (m, debut, c) => debut + c.toUpperCase())
    .replace(/[ \t]*{prenom}/g, '')
}

/**
 * Remplace les balises d'un texte. NE BLOQUE RIEN : rend ce qu'il a constate.
 *
 * @param {string} texte
 * @param {object} ctx
 *   @param {object} ctx.reservation  { prenom, nom, arrivee, depart, logement }
 *   @param {object} ctx.connaissance valeurs de la base (prioritaires)
 *   @param {object} ctx.replis       repli par balise quand la base est muette
 *                                    (valeurs du provider), facultatif
 *   @param {string} ctx.codeAcces    code de la serrure, ou null
 *   @param {number|Date} ctx.maintenant instant de reference pour decider si
 *                                    l'annee se dit ; l'horloge par defaut
 * @returns {{texte: string, manquants: string[], inconnues: string[], codeNonResolu: boolean, fixes: {cle: string, valeur: string}[]}}
 *   `manquants` : balises UTILISEES par le texte, sans valeur et sans defaut.
 *   `inconnues` : accolades restees dans le texte apres substitution.
 *   `codeNonResolu` : `{code_acces}` demande, et aucun code fourni.
 *   `fixes` : les valeurs posees qui doivent sortir MOT POUR MOT d'une
 *   traduction (le code, le wifi, l'adresse, le telephone, le logement).
 */
function remplacerBalises (texte, ctx = {}) {
  const src = String(texte == null ? '' : texte)
  const r = ctx.reservation || {}
  const k = ctx.connaissance || {}
  const replis = ctx.replis || {}
  const manquants = []

  // ⚠ ON NE SIGNALE QUE CE QUE LE TEXTE DEMANDE. Constat de review d'un lot
  // precedent : evaluer les quatre valeurs inconditionnellement poussait
  // `adresse` et `telephone_hote` dans les manquants d'un modele qui ne les
  // utilise pas — un avertissement par message, par bien, toutes les 5 minutes.
  const utilise = (cle) => src.includes(`{${cle}}`)
  const propre = (v) => (v != null && String(v).trim() ? String(v).trim() : null)
  // ⚠ UN REPLI PEUT ETRE UNE CHAINE DE REPLIS, et c'est un constat de review :
  // `property.checkInStart || property.checkin_time` ecrase le second des que le
  // premier est une chaine d'ESPACES — truthy, puis annulee par `propre`, donc
  // l'horaire reel du bien etait perdu au profit du defaut. On essaie chaque
  // repli dans l'ordre, et on saute ceux qui sont blancs.
  // ⚠ `0` ET `false` SE SAUTENT, comme le faisait `||` — constat de la seconde
  // review : `propre(0)` rend « 0 », donc un provider qui pose `checkInStart: 0`
  // pour « non regle » aurait affiche « 0 » comme heure d'arrivee, la ou le code
  // d'avant prenait l'horaire reel du bien au repli suivant.
  const utilisable = (v) => (v === 0 || v === false ? null : propre(v))
  const premierPropre = (v) => (Array.isArray(v) ? v.map(utilisable).find(Boolean) || null : utilisable(v))

  // ⚠ LES VALEURS QUI DOIVENT PARTIR MOT POUR MOT (chantier traduction, etape
  // 2, review 1 constat 2). Une traduction ou une « amelioration » par l'IA ne
  // doit jamais toucher a un mot de passe wifi, une adresse, un nom de
  // logement : `soleil-couchant65` traduit en `sol-poniente65` passait la
  // garde des chiffres. Le remplaceur, qui les pose, est le seul a les
  // connaitre : il les rend, et l'appelant exige de les retrouver intacts.
  const fixes = []
  const fixe = (cle, v) => { if (v && VERBATIM.has(cle) && utilise(cle)) fixes.push({ cle, valeur: v }) }

  const valeurDeLaBase = (cle) => {
    const def = BALISES[cle]
    const trouve = (def.fiche ? null : propre(k[cle])) || premierPropre(replis[cle])
    if (trouve) { fixe(cle, trouve); return trouve }
    if (def.defaut) return def.defaut
    if (utilise(cle)) manquants.push(cle)
    return def.marqueur
  }

  // ⚠ LE REMPLACEMENT SE FAIT PAR FONCTION, JAMAIS PAR CHAINE, ET C'EST UN
  // CONSTAT DE REVIEW MESURE. Dans une chaine de remplacement, `$$`, `$&`,
  // ``$` `` et `$'` sont des MOTIFS. Mesure du 3 novembre 2026 :
  //   mot de passe « pa$$w0rd » -> « pa$w0rd »   (le voyageur recoit un faux)
  //   mot de passe « ab$&cd »   -> « ab{wifi_mdp}cd »
  //   mot de passe « x$`y »     -> « xwifi: y »  (le texte d'avant recopie)
  // Aucun de ces cas ne leve, aucun n'entre dans `manquants` ni dans
  // `inconnues` : il n'existe AUCUNE garde en aval. Et c'est le champ le plus
  // susceptible de porter un `$` qui arrive par ce lot — le mot de passe wifi.
  const pose = (texte, motif, valeur) => texte.replace(motif, () => valeur)

  let out = prenomNeutre(src, r.prenom)
  fixe('prenom', propre(r.prenom))
  out = pose(out, /{nom}/g,      r.nom || '')
  out = pose(out, /{arrivee}/g,  formatDate(r.arrivee, ctx.maintenant))
  out = pose(out, /{depart}/g,   formatDate(r.depart, ctx.maintenant))
  out = pose(out, /{logement}/g, r.logement || '')
  fixe('logement', propre(r.logement))

  for (const cle of DE_LA_BASE) {
    out = pose(out, new RegExp(`\\{${cle}\\}`, 'g'), valeurDeLaBase(cle))
  }
  // ⚠ LE CODE SE SIGNALE, IL N'ENTRE PAS DANS `manquants`, ET LA DIFFERENCE
  // EST TOUT — constat de review, et ma premiere version du lot 1b avait tort.
  // `manquants` fait RETOURNER `null` a `generateAutoMessage`, et ce `null`
  // tombe AVANT la fourche auto/Test : en mode Test, la proposition
  // `agent_tasks` que l'hote relit et COMPLETE A LA MAIN disparaissait aussi.
  // Or pour un code il n'existe aucune autre issue — la base de connaissance ne
  // porte pas `code_acces`, et le moteur programme ne fournit jamais le code.
  // Fermer la generation, c'etait donc fermer le seul chemin qui restait.
  //
  // La decision de Thierry dit « refuser d'ENVOYER », pas « refuser de
  // preparer ». On SIGNALE ici ; l'appelant refuse l'envoi et garde la
  // proposition.
  // ⚠ SUR `out`, PAS SUR `src` — constat de review. `utilise()` lit le texte
  // d'ORIGINE, alors que la boucle ci-dessus a deja injecte les valeurs de la
  // base : une valeur de la base contenant `{code_acces}` posait donc le
  // marqueur SANS lever le drapeau. Si l'IA effacait ensuite le marqueur, plus
  // rien ne retenait le message — il partait sans son code ET sans sa marque.
  // Peu probable aujourd'hui, mais c'est exactement le contrat que la V5
  // etend aux « reponses pretes ».
  const code = propre(ctx.codeAcces)
  const codeNonResolu = !code && out.includes('{code_acces}')
  if (code && out.includes('{code_acces}')) fixes.push({ cle: 'code_acces', valeur: code })
  out = pose(out, /{code_acces}/g, code || UNRESOLVED_CODE)

  const inconnues = [...new Set(out.match(VARIABLES) || [])]
  // Une meme valeur posee deux fois n'est exigee qu'une fois.
  const vus = new Set()
  const uniques = fixes.filter(f => (vus.has(f.cle + '\u0000' + f.valeur) ? false : vus.add(f.cle + '\u0000' + f.valeur)))
  return { texte: out, manquants, inconnues, codeNonResolu, fixes: uniques }
}

// Un message ne doit JAMAIS partir au voyageur avec un code non resolu. Couvre
// les deux formes : le placeholder brut `{code_acces}` (modele non rendu) et la
// sentinelle posee quand le PIN de la serrure est null.
function hasUnresolvedCode (message) {
  if (!message) return false
  return message.includes(UNRESOLVED_CODE) || /\{code_acces\}/.test(message)
}

// Ou l'hote remplit une information manquante — lu par l'alerte « info
// manquante ». Derive de BALISES, jamais recopie : une table ecrite a la main
// se desynchronise de la liste qu'elle decrit.
const OU_REMPLIR = Object.fromEntries(
  Object.entries(BALISES).filter(([, d]) => d.ou).map(([cle, d]) => [cle, d.ou]))

// L'etiquette lisible d'une balise, pour l'ecran V5 (lot 3) : jamais `{…}`.
const etiquetteDe = (cle) => (BALISES[cle] && BALISES[cle].etiquette) || cle

// ⚠ LES REPLIS DU BIEN, UNE SEULE FOIS. Ce que le voyageur recoit quand la base
// se tait vient de la fiche du logement — `properties` (adresse, horaires) — ou
// de l'objet du provider sur le chemin Beds24 (`phone`, `checkInStart`). Les
// messages programmes, l'apercu de la base, la fiche et l'IA doivent lire la
// MEME chose (spec Accueil du voyageur, S1) : quatre copies de ce petit objet
// auraient diverge comme le remplaceur avait diverge avant le lot 1.
// ⚠ L'ADRESSE DE LA FICHE, ENTIERE (recette du 9 novembre 2026). La fiche la
// range en TROIS champs — Adresse (la rue), Code postal, Ville (bloc « Le
// logement », `properties.address`, `zip_code`, `city`). La rue seule n'est pas
// une adresse pour un voyageur : avant le lot, la ligne de la base portait
// « 23 rue de l'Horloge, Bagnères de Bigorre, 65200 » ; la fiche seule aurait
// envoyé « 23 rue de l'horloge ». Une rue qui contient déjà le code postal ou
// la ville (saisie à l'ancienne) ne les reçoit pas une seconde fois. Sans rue,
// pas d'adresse : un code postal et une ville ne guident personne.
// `postcode` : le nom du champ sur l'objet de l'API Beds24, quand il n'est pas
// décoré par la fiche (lib/cron-beds24-props.js).
const sansAccent = (v) => String(v).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
function adresseDeLaFiche (bien) {
  const b = bien || {}
  const propre = (v) => (v != null && String(v).trim() ? String(v).trim() : '')
  const rue = propre(b.address)
  if (!rue) return ''
  const cp = propre(b.zip_code != null ? b.zip_code : b.postcode)
  const ville = propre(b.city)
  // Le code postal dans la rue : l'adresse a été saisie entière, on n'ajoute
  // rien. La ville seule ne suffit pas à le dire (« 12 avenue de Toulouse »,
  // à Toulouse) : elle n'est « déjà là » qu'après une virgule.
  if (cp && rue.includes(cp)) return rue
  const villeDejaLa = ville && sansAccent(rue).includes(', ' + sansAccent(ville))
  const suite = [cp, villeDejaLa ? '' : ville].filter(Boolean).join(' ')
  return suite ? `${rue}, ${suite}` : rue
}

function replisDuBien (bien) {
  const b = bien || {}
  return {
    // ⚠ LA FICHE, ET ELLE SEULE QUAND ON L'A LUE. `adresseFiche` n'existe que
    // sur l'objet Beds24, pose par `lib/cron-beds24-props.js` depuis
    // `properties.address` ; sur les autres chemins, `address` EST deja celle
    // de la fiche (`properties`). Pas de chaine [fiche, provider] : une fiche
    // VIDEE par l'hote retomberait sur l'adresse Beds24, et le voyageur
    // recevrait une adresse que l'apercu dit manquante (S1).
    adresse: b.adresseFiche !== undefined ? b.adresseFiche : adresseDeLaFiche(b),
    telephone_hote: b.phone,
    // ⚠ L'HEURE DE LA FICHE, ET ELLE SEULE (spec heures-logement, S1 et S4).
    // `checkinFiche` / `checkoutFiche` n'existent que sur l'objet Beds24, poses
    // par `lib/cron-beds24-props.js` depuis `properties` ; sur les autres
    // chemins, `checkin_time` EST deja celle de la fiche. Plus de chaine
    // [partenaire, fiche] : `checkInStart` passait DEVANT la fiche, donc l'heure
    // Beds24 l'emportait sur celle que l'hote avait saisie — l'inverse de la
    // decision du 22 novembre 2026 (« l'heure saisie dans HoteSmart
    // l'emporte »). Une fiche vide retombe sur le defaut du remplaceur.
    checkin: heureDeLaFiche(b, 'checkin'),
    checkout: heureDeLaFiche(b, 'checkout')
  }
}

// L'heure de la fiche d'un bien, telle que l'envoi la lit. Exportee : le code
// d'acces et sa fenetre (`lib/cron-arrival-code.js`, `lib/cron-access.js`) et
// le message au changement de reservation lisent la MEME heure, par la MEME
// fonction — sinon le message annoncerait un depart que le code ne suit pas
// (spec heures-logement, S3).
// ⚠ ET TOUJOURS AU FORMAT « HH:MM », JAMAIS LA VALEUR BRUTE (constat 2 de la
// relecture 1) : la fenetre du code decoupe l'heure sur « : ». Une fiche a
// « 11h » donnait un message « depart 11h » et un code mort a 01:00 le jour
// du depart. Une heure illisible rend `null` — donc le DEFAUT, des deux cotes :
// le message et la fenetre disent la meme chose.
function heureDeLaFiche (bien, quoi) {
  const b = bien || {}
  const v = quoi === 'checkin'
    ? (b.checkinFiche !== undefined ? b.checkinFiche : b.checkin_time)
    : (b.checkoutFiche !== undefined ? b.checkoutFiche : b.checkout_time)
  return normaliserHeure(v)
}

/**
 * La valeur que le voyageur recevrait pour une balise de la base, ou `null`.
 * MEME regle que `remplacerBalises` (base, puis fiche, puis defaut ; l'adresse,
 * fiche seule) — c'est ce que l'IA lit desormais (spec Accueil du voyageur, S3).
 */
function valeurEffective (cle, connaissance = {}, replis = {}) {
  const def = BALISES[cle]
  if (!def || def.origine !== 'base') return null
  const r = remplacerBalises(`{${cle}}`, { connaissance, replis })
  return r.manquants.length ? null : r.texte
}

module.exports = {
  BALISES, DE_LA_BASE, OU_REMPLIR, UNRESOLVED_CODE, VARIABLE, VARIABLES, VERBATIM,
  remplacerBalises, prenomNeutre, formatDate, hasUnresolvedCode, etiquetteDe,
  replisDuBien, valeurEffective, adresseDeLaFiche, heureDeLaFiche
}
