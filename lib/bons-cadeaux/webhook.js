// lib/bons-cadeaux/webhook.js
// DOC : docs/kb/bons-cadeaux.md (modif = MEME COMMIT)
// Spec : docs/specs/spec-bons-cadeaux.md §3.11, §6.1 (points 4 a 8)
//
// LES EVENEMENTS STRIPE D'UN BON — appeles par api/book-webhook.js, qui a deja
// verifie la signature et resolu l'hote par le jeton d'URL.
//
// ⚠ CE MODULE EST CHARGE PARESSEUSEMENT, dans sa seule branche. Une erreur ici
// ne doit JAMAIS faire tomber les evenements du moteur de reservation : le
// webhook ne l'appelle que pour une Session ou une Charge marquee
// `metadata.source = 'hotesmart-bon'` (la Charge herite des metadata du
// PaymentIntent, que l'achat d'un bon pose).
//
// CE QUI FAIT FOI
//   - la VALEUR du bon = `amount_total` de la Session signee, jamais un chiffre
//     venu du navigateur ;
//   - le COMPTE = celui du jeton d'URL, et l'offre doit lui appartenir ;
//   - l'idempotence = `checkout_session_id` (la fonction SQL `bon_creer`).
//
// LES DEPENDANCES SONT INJECTABLES (tests). Par defaut, elles sont lues
// paresseusement, AU PREMIER USAGE (review 3, constat 3 : elles etaient lues
// d'un coup, avant tout `try`) : un `require` qui leve tombe dans le chemin qui
// l'utilise, et ce chemin sonne. Le webhook, lui, sonne pour tout le reste.

const { depuisMetadata } = require('../provenance')
const { genererCode, hacherCode, finDuCode, nouveauJeton, hacherJeton } = require('./code')
const { langueValide, dateValide, aujourdhuiParis, texte, BORNES, base } = require('./regles')
const { emailAcheteur, emailHote } = require('./contenu')

const SOURCE = 'hotesmart-bon'

function dependances (d = {}) {
  const D = { supabase: d.supabase, maintenant: d.maintenant || (() => new Date()) }
  const parDefaut = {
    stripeDe: () => {
      const Stripe = require('stripe')
      const { API_VERSION } = require('../stripe-hote')
      return cle => new Stripe(cle, { apiVersion: API_VERSION })
    },
    cleDeLHote: () => require('../stripe-hote').cleDeLHote,
    chiffrer: () => require('../chiffrement').chiffrer,
    dechiffrer: () => require('../chiffrement').dechiffrer,
    envoyerHtml: () => require('../email-guestflow').envoyerHtml,
    sendPlatformEmail: () => require('../platform-notify').sendPlatformEmail,
    destinataireHote: () => require('../notif-hote-resa').destinataire,
    reportIncident: () => require('../founder-notify').reportIncident
  }
  for (const [k, f] of Object.entries(parDefaut)) {
    if (d[k] !== undefined) { D[k] = d[k]; continue }
    let v
    Object.defineProperty(D, k, { enumerable: true, get () { if (v === undefined) v = f(); return v } })
  }
  return D
}

// Une erreur DEJA SONNEE, ou ATTENDUE (Stripe doit rejouer), le dit : le
// webhook ne la fait pas sonner une seconde fois (review 3, constat 3).
function marquee (e, drapeau) {
  if (e && typeof e === 'object') e[drapeau] = true
  return e
}

// Une alarme ne doit jamais faire echouer le traitement : Stripe rejouerait, et
// l'alarme partirait en boucle.
async function alerter (D, type, userId, detail, cle) {
  try {
    await D.reportIncident(type, { userId, threshold: 1, detail, cle })
  } catch (e) {
    console.error('[bons] alerte non partie', type, e.message)
  }
}

const estSessionDeBon = objet =>
  !!(objet && objet.metadata && objet.metadata.source === SOURCE)

// ─── L'aiguillage ────────────────────────────────────────────────────────────
async function traiter (evenement, hote, deps) {
  const D = dependances(deps)
  const objet = evenement && evenement.data && evenement.data.object
  if (!objet) return { ignore: 'sans_objet' }

  if (evenement.type === 'checkout.session.completed') return sessionPayee(objet, hote, D, evenement.livemode === true)
  if (evenement.type === 'charge.refunded') return remboursement(objet, hote, D)
  // `expired` : rien n'est tenu, rien n'est stocke avant le paiement (§3.1).
  return { ignore: evenement.type }
}

// ─── checkout.session.completed ──────────────────────────────────────────────
async function sessionPayee (session, hote, D, livemode) {
  const userId = hote.user_id
  // ⚠ CARTE SEULE et `paid` EXIGE (§3.9). Une Session terminee sans paiement
  // (moyen a confirmation differee) ne cree aucun bon.
  if (session.payment_status !== 'paid') {
    console.error('[bons] Session terminee SANS paiement, ignoree', session.id, session.payment_status)
    return { ignore: 'non_paye' }
  }

  const m = session.metadata || {}
  // ⚠ TOUT CE QUI PRECEDE LA CREATION DU BON EST SOUS ALARME (review A1,
  // constat 2). Une exception ici — cle de chiffrement absente, base en panne,
  // `bon_creer` en erreur — rend 500 et Stripe rejoue ; mais si elle persiste,
  // Stripe abandonne au bout de trois jours, et l'acheteur a paye sans bon.
  // Cet etat ne doit jamais etre silencieux. La cle (la Session) fait une
  // alerte par paiement, pas une par heure.
  let offre, cree, motif
  try {
    ({ offre, cree, motif } = await creerLeBon(session, m, userId, D, livemode))
  } catch (e) {
    await alerter(D, 'bon_paiement_sans_bon', userId,
      `Carte payee (${session.id}, ${session.amount_total} ${session.currency}) : creation en echec (${e.message}). `
      + 'Stripe rejoue l evenement ; si l alerte revient, rembourser ou creer la carte a la main.', session.id)
    throw marquee(e, 'sonne')
  }
  if (!cree) return { ignore: motif }

  await relirePaymentIntent(D, userId, cree, session)
  // ⚠ ENTRE LA CREATION ET L'ENVOI, UNE EXCEPTION SONNE AUSSI (review 2 du
  // lot A1, constat 2). Le bon existe, l'acheteur a paye, et rien n'est encore
  // parti : Stripe rejoue, mais une panne qui dure plus que ses rejeux laissait
  // un acheteur sans bon ni alarme. Un envoi tenu par une autre livraison
  // (`enCours`) n'est pas une panne : il ne sonne pas.
  try {
    await envoyerAuxDeux(D, userId, cree.bon_id, offre)
  } catch (e) {
    if (!e.enCours) {
      await alerter(D, 'bon_email_non_envoye', userId,
        `Carte ${cree.bon_id} (${session.id}) creee, e-mails PAS ENCORE partis (${e.message}). `
        + 'Stripe rejoue l evenement ; si l alerte revient, envoyer la carte a la main.', `${cree.bon_id}:rejeu`)
      marquee(e, 'sonne')
    }
    throw e
  }
  return { bon: cree.bon_id, cree: !!cree.cree }
}

async function creerLeBon (session, m, userId, D, livemode) {
  const offreId = String(m.offer_id || '')
  const { data: offre, error: eO } = await D.supabase.from('gift_card_offers')
    .select('id, user_id, token, name, code_prefix, validity_months, currency, content')
    .eq('id', offreId).eq('user_id', userId).maybeSingle()
  // Une panne de lecture : 500, Stripe rejouera. L'argent est pris, le bon pas
  // encore cree — c'est l'etat a faire durer le moins possible, pas a taire.
  if (eO) throw new Error(`lecture offre : ${eO.message}`)
  if (!offre) {
    // ⚠ DEUX COMPTES HOTESMART SUR LE MEME COMPTE STRIPE (review 3, constat 7) :
    // chaque vente arrive aux deux webhooks. Celui dont l'offre n'est PAS la
    // sienne se tait, comme le moteur pour la tentative d'un autre compte. On
    // ne lit que l'existence de l'offre, rien de son contenu.
    const { data: ailleurs, error: eA } = await D.supabase.from('gift_card_offers')
      .select('id').eq('id', offreId).maybeSingle()
    if (eA) throw new Error(`lecture offre (autre compte) : ${eA.message}`)
    if (ailleurs) {
      console.log('[bons] Session d une offre d un autre compte, ignoree', session.id)
      return { offre: null, cree: null, motif: 'offre_autre_compte' }
    }
    await alerter(D, 'bon_paiement_sans_bon', userId,
      `Carte payee (${session.id}, ${session.amount_total} ${session.currency}) mais offre introuvable sur ce compte. `
      + 'Argent encaisse, AUCUNE carte creee : rembourser ou creer la carte a la main.', session.id)
    return { offre: null, cree: null, motif: 'offre_inconnue' }
  }
  // ⚠ LA DEVISE DU PAIEMENT EST CELLE DE L'OFFRE, OU RIEN (review 3, constat 5) :
  // des centimes de dollars poses sur un bon en euros fausseraient sa valeur.
  const devise = String(session.currency || '').toUpperCase()
  if (devise && offre.currency && devise !== String(offre.currency).toUpperCase()) {
    await alerter(D, 'bon_paiement_sans_bon', userId,
      `Carte payee (${session.id}, ${session.amount_total} ${devise}) dans une autre devise que l offre (${offre.currency}). `
      + 'Argent encaisse, AUCUNE carte creee : rembourser ou creer la carte a la main.', session.id)
    return { offre, cree: null, motif: 'devise_differente' }
  }

  const lang = langueValide(m.lang)
  const debut = dateValide(m.starts_on) ? m.starts_on : aujourdhuiParis(D.maintenant())
  const montant = Number(session.amount_total)
  if (!Number.isInteger(montant) || montant <= 0) {
    await alerter(D, 'bon_paiement_sans_bon', userId,
      `Session ${session.id} : montant illisible (${session.amount_total}). Aucune carte creee.`, session.id)
    return { offre, cree: null, motif: 'montant_illisible' }
  }

  // ─── La creation, idempotente par Session ─────────────────────────────────
  let cree = null
  for (let essai = 0; essai < 3 && !cree; essai++) {
    const code = genererCode(offre.code_prefix)
    const { data, error } = await D.supabase.rpc('bon_creer', {
      p_user: userId,
      p_bon: {
        offer_id: offre.id,
        origin: 'stripe',
        code_hash: hacherCode(code),
        code_chiffre: D.chiffrer(code),
        code_fin: finDuCode(code),
        initial_cents: montant,
        currency: String(session.currency || offre.currency || 'eur').toUpperCase(),
        starts_on: debut,
        buyer_name: texte(m.buyer_name, BORNES.nom) || texte(session.customer_details && session.customer_details.name, BORNES.nom),
        buyer_email: texte((session.customer_details && session.customer_details.email) || session.customer_email, BORNES.email),
        recipient_names: texte(m.recipient_names, BORNES.beneficiaires),
        from_name: texte(m.from_name, BORNES.de_la_part),
        message: texte(m.message, BORNES.message),
        lang,
        source: texte(m.utm_source, BORNES.source),
        checkout_session_id: session.id,
        payment_intent_id: session.payment_intent ? String(session.payment_intent) : null,
        // ⚠ LE MODE DU PAIEMENT (review 3, constat 2) : un bon paye en mode TEST
        // ne vaut rien. Vrai seulement si l'evenement signe le dit.
        livemode: livemode === true,
        // Un jeton provisoire : le VRAI jeton du lien est tire a l'envoi de
        // l'e-mail (§ plus bas), et c'est son empreinte qui le remplace.
        print_token_hash: hacherJeton(nouveauJeton()),
        actor: 'webhook'
      }
    })
    if (error) {
      // Collision de code (1 chance sur 10^15) : on retire un autre code.
      if (error.code === '23505' && /code_hash/.test(error.message || '')) continue
      throw new Error(`bon_creer : ${error.message}`)
    }
    cree = Array.isArray(data) ? data[0] : data
  }
  if (!cree || !cree.bon_id) throw new Error('bon_creer : aucun bon rendu')
  // ─── La provenance complete (lot du 27 decembre 2026) ─────────────────────
  // Ecrite apres la creation, une seule fois (`provenance is null`), AVANT les
  // e-mails qui la relisent. Re-nettoyee depuis les metadata : rien de ce qui
  // vient du navigateur n'est cru. Un echec ne fait pas tomber la vente : la
  // carte existe, l'e-mail dira « Direct / inconnu » a partir de `source`.
  const provenance = depuisMetadata(m)
  if (provenance) {
    try {
      const { error: eP } = await D.supabase.from('gift_cards').update({ provenance })
        .eq('id', cree.bon_id).eq('user_id', userId).is('provenance', null)
      if (eP) console.error('[bons-webhook] provenance non ecrite', eP.message)
    } catch (e) { console.error('[bons-webhook] provenance non ecrite', e.message) }
  }
  return { offre, cree }
}

// ─── Un remboursement arrive AVANT le bon ? ──────────────────────────────────
// Premier filet : `charge.refunded` d'un bon sans bon rend 500, et Stripe le
// rejoue (§ remboursement). Second filet, ici : a la creation, on relit le
// PaymentIntent. Son echec n'est plus silencieux (review A1, constat 1) : une
// cle sans le droit de lecture des charges le ferait echouer a chaque vente.
async function relirePaymentIntent (D, userId, cree, session) {
  if (!cree.cree || !session.payment_intent) return
  try {
    const k = await D.cleDeLHote(D.supabase, userId)
    if (!k.ok) throw new Error(`cle de l hote : ${k.raison}`)
    const pi = await D.stripeDe(k.cle).paymentIntents.retrieve(String(session.payment_intent), { expand: ['latest_charge'] })
    const ch = (pi && pi.latest_charge) || {}
    const rendu = Number(ch.amount_refunded) || 0
    if (rendu > 0) await appliquerRemboursement(D, userId, cree.bon_id, rendu, ch.currency, session.currency)
  } catch (e) {
    await alerter(D, 'bon_relecture_impossible', userId,
      `Carte ${cree.bon_id} (${session.id}) : relecture du paiement impossible (${e.message}). `
      + 'Un remboursement fait avant la creation de la carte ne serait pas vu : verifier dans Stripe.', cree.bon_id)
  }
}

// ─── Les e-mails ─────────────────────────────────────────────────────────────
async function lireBon (D, userId, bonId) {
  const { data, error } = await D.supabase.from('gift_cards')
    .select('id, user_id, offer_id, code_chiffre, code_fin, initial_cents, balance_cents, currency, starts_on, expires_on, status, buyer_name, buyer_email, recipient_names, from_name, message, lang, livemode, source, provenance, buyer_email_status, buyer_email_at, host_email_status, host_email_at')
    .eq('id', bonId).eq('user_id', userId).maybeSingle()
  if (error) throw new Error(`lecture bon : ${error.message}`)
  return data
}

async function biensDeLOffre (D, userId, offreId) {
  const { data, error } = await D.supabase.from('gift_card_offer_properties')
    .select('property_id, properties(name)')
    .eq('offer_id', offreId).eq('user_id', userId)
  if (error) throw new Error(`lecture biens de l'offre : ${error.message}`)
  return (data || []).map(r => ({ property_id: r.property_id, name: (r.properties && r.properties.name) || '' }))
}

async function envoyerAuxDeux (D, userId, bonId, offre) {
  const bon = await lireBon(D, userId, bonId)
  if (!bon) throw new Error('bon introuvable apres creation')
  // ⚠ UN BON DEJA ANNULE (rembourse avant meme sa creation, vu par la
  // relecture) ne s'annonce pas : « votre bon est pret » avec un code qui ne
  // vaut plus rien serait faux, pour l'acheteur comme pour l'hote. Review A1,
  // constat 4.
  if (bon.status === 'cancelled') {
    console.log('[bons] bon annule avant tout envoi, rien n est envoye', bon.id)
    return
  }
  const biens = await biensDeLOffre(D, userId, offre.id)
  await envoyerAcheteur(D, bon, offre, biens)
  await prevenirHote(D, bon, offre)
}

async function marquerAcheteur (D, bon, statut, detail) {
  const { error } = await D.supabase.from('gift_cards')
    .update({ buyer_email_status: statut, buyer_email_detail: detail ? String(detail).slice(0, 500) : null, updated_at: new Date().toISOString() })
    .eq('id', bon.id).eq('user_id', bon.user_id)
  if (error) console.error('[bons] statut e-mail non ecrit', bon.id, statut, error.message)
}

// Un envoi « en cours » depuis plus longtemps que la duree maximale d'une
// fonction ne l'est plus : la fonction a ete tuee entre la reservation et le
// resultat. On ne sait pas si l'e-mail est parti.
const EN_COURS_PERIME_MS = 5 * 60 * 1000

// Un envoi « en cours » depuis MOINS longtemps est tenu par une autre
// livraison du meme evenement, peut-etre encore vivante. On rend une erreur
// (500) : Stripe rejouera, et le rejeu trouvera soit l'envoi fini, soit un
// envoi perime qui sonnera. Rendre 200 ici arretait les rejeux, et un envoi
// dont la fonction meurt ensuite restait « en cours » pour toujours, en
// silence (review 2 du lot A1, constat 1).
function enCoursAilleurs (quoi) {
  const e = new Error(`${quoi} en cours dans une autre livraison : Stripe rejouera`)
  e.enCours = true
  return e
}

// ⚠ MEME ARBITRAGE QUE LA CONFIRMATION DE RESERVATION (decision du
// 17 septembre 2026, lib/email-voyageur.js) : ce message est la PREUVE d'un
// paiement — un acheteur qui a paye et ne recoit rien est le pire etat. Donc :
// canal de l'hote, sinon repli plateforme avec incident ; jamais de second
// envoi apres une issue INCERTAINE.
async function envoyerAcheteur (D, bon, offre, biens) {
  const faits = `${bon.buyer_name || ''} <${bon.buyer_email || ''}> · ${bon.initial_cents / 100} ${bon.currency} · code …${bon.code_fin}`

  // ⚠ UN ENVOI RESTE « EN COURS » NE SE REJOUE PAS, IL SE SIGNALE (review A1,
  // constat 3). Sans ce chemin, un rejeu de Stripe sortait sans rien dire, et
  // l'e-mail etait perdu en silence.
  if (bon.buyer_email_status === 'en_cours') {
    const depuis = D.maintenant().getTime() - new Date(bon.buyer_email_at || 0).getTime()
    if (depuis < EN_COURS_PERIME_MS) throw enCoursAilleurs(`envoi a l'acheteur du bon ${bon.id}`)
    const { data: bascule } = await D.supabase.from('gift_cards')
      .update({ buyer_email_status: 'incertain', buyer_email_detail: 'envoi interrompu (fonction arretee)' })
      .eq('id', bon.id).eq('user_id', bon.user_id).eq('buyer_email_status', 'en_cours')
      .select('id')
    if (bascule && bascule.length) {
      await alerter(D, 'bon_email_incertain', bon.user_id,
        `${faits}. Envoi interrompu : on ne sait pas si l'acheteur a recu sa carte. NE PAS RENVOYER sans verifier aupres de lui.`, bon.id)
    }
    return { incertain: true }
  }
  if (bon.buyer_email_status) return { deja: bon.buyer_email_status }
  if (!bon.buyer_email) {
    await alerter(D, 'bon_email_non_envoye', bon.user_id,
      `Carte ${bon.code_fin} (${bon.initial_cents / 100} ${bon.currency}) : aucune adresse e-mail d'acheteur.`, bon.id)
    return { echec: 'sans_adresse' }
  }

  // ⚠ L'ENVOI EST RESERVE AVANT D'ETRE FAIT, par une ecriture conditionnelle.
  // Deux livraisons simultanees de `completed` passent toutes deux la lecture
  // ci-dessus ; une seule trouve encore le statut vide. Le jeton du lien est
  // tire ICI et son empreinte posee dans la meme ecriture : il n'existe que
  // pour l'e-mail qui le porte.
  const jeton = nouveauJeton()
  const { data: reserve, error } = await D.supabase.from('gift_cards')
    .update({ buyer_email_status: 'en_cours', buyer_email_at: D.maintenant().toISOString(), print_token_hash: hacherJeton(jeton) })
    .eq('id', bon.id).eq('user_id', bon.user_id).is('buyer_email_status', null)
    .select('id')
  if (error) throw new Error(`reservation de l'envoi : ${error.message}`)
  if (!reserve || !reserve.length) return { deja: 'reserve_ailleurs' }

  // ⚠ A PARTIR D'ICI, L'ENVOI EST RESERVE : toute exception doit laisser un
  // statut qui se lit, et une alarme. Sinon le bon reste « en cours ».
  //
  // Le RENDU passe d'abord, a part : une erreur ici survient AVANT tout appel
  // d'envoi, donc on SAIT que rien n'est parti — c'est un echec, pas une
  // issue incertaine (review 2 du lot A1, constat 7).
  let sujet, html
  try {
    let code
    try { code = D.dechiffrer(bon.code_chiffre) } catch (e) {
      await marquerAcheteur(D, bon, 'echec', 'code indechiffrable')
      await alerter(D, 'bon_email_non_envoye', bon.user_id, `${faits} : code indechiffrable, e-mail non envoye.`, bon.id)
      return { echec: 'code' }
    }
    ({ sujet, html } = emailAcheteur({ bon, offre, biens, code, urlBon: `${base()}/bon#${jeton}` }))
  } catch (e) {
    await marquerAcheteur(D, bon, 'echec', `rendu : ${e.message}`)
    await alerter(D, 'bon_email_non_envoye', bon.user_id,
      `${faits}. Carte PAYEE, AUCUN e-mail parti : rendu impossible (${e.message}).`, bon.id)
    return { echec: 'rendu' }
  }

  try {
    let hote
    try {
      hote = await D.envoyerHtml({ userId: bon.user_id, destinataire: bon.buyer_email, sujet, html })
    } catch (e) {
      // Une exception de `envoyerHtml` survient AVANT ou PENDANT l'appel a
      // Brevo : on ne sait pas. Meme regle qu'une coupure en cours d'appel.
      hote = { ok: false, incertain: true, raison: `exception: ${e.message}` }
    }
    if (hote && hote.ok) {
      await marquerAcheteur(D, bon, 'envoye', null)
      return { envoye: 'hote' }
    }
    if (hote && hote.incertain) {
      await marquerAcheteur(D, bon, 'incertain', hote.raison)
      await alerter(D, 'bon_email_incertain', bon.user_id,
        `${faits}. Issue de l'envoi inconnue (${hote.raison}) : NE PAS RENVOYER sans verifier aupres de l'acheteur.`, bon.id)
      return { incertain: true }
    }

    let repli
    try {
      repli = await D.sendPlatformEmail(bon.buyer_email, sujet, html)
    } catch (e) {
      repli = { ok: false, incertain: true, error: e.message }
    }
    // ⚠ UNE COUPURE PENDANT LE REPLI N'EST PAS UN REFUS (review 3, constat 10) :
    // Brevo a pu accepter l'e-mail avant la coupure. Dire « aucun e-mail
    // parti » ferait renvoyer le code a la main, en double.
    if (repli && repli.incertain) {
      await marquerAcheteur(D, bon, 'incertain', `${hote && hote.raison} ; repli coupe : ${repli.error}`)
      await alerter(D, 'bon_email_incertain', bon.user_id,
        `${faits}. Canal de l'hote indisponible (${hote && hote.raison}), puis repli INTERROMPU (${repli.error}) : `
        + 'e-mail NON CONFIRME. Verifier aupres de l acheteur avant tout renvoi.', bon.id)
      return { incertain: true }
    }
    if (repli && repli.ok !== false) {
      await marquerAcheteur(D, bon, 'repli', hote && hote.raison)
      await alerter(D, 'bon_email_repli', bon.user_id,
        `${faits}. Envoye sous l'identite HoteSmart : canal de l'hote indisponible (${hote && hote.raison}).`, bon.id)
      return { envoye: 'plateforme' }
    }
    await marquerAcheteur(D, bon, 'echec', `${hote && hote.raison} ; repli : ${(repli && repli.error) || 'echec'}`)
    await alerter(D, 'bon_email_non_envoye', bon.user_id,
      `${faits}. Carte PAYEE, AUCUN e-mail parti (hote : ${hote && hote.raison} ; plateforme : ${(repli && repli.error) || 'echec'}).`, bon.id)
    return { echec: 'deux_canaux' }
  } catch (e) {
    await marquerAcheteur(D, bon, 'incertain', `exception : ${e.message}`)
    await alerter(D, 'bon_email_incertain', bon.user_id,
      `${faits}. Envoi interrompu par une erreur (${e.message}) : verifier aupres de l'acheteur avant tout renvoi.`, bon.id)
    return { incertain: true }
  }
}

// L'annonce a l'hote : une seule fois, sans rejeu. Elle vaut pour l'instant ou
// elle arrive ; un manque se lit dans Stripe et, au lot A3, dans la page des
// bons. Meme destinataire que l'annonce d'une reservation directe. Tout manque
// SONNE, sans SMS (review A1, constat 6).
async function prevenirHote (D, bon, offre) {
  const manque = async (raison) => {
    await alerter(D, 'bon_vente_non_annoncee', bon.user_id,
      `Carte …${bon.code_fin} (${bon.initial_cents / 100} ${bon.currency}) vendue, l'hote n'a pas ete prevenu (${raison}).`, bon.id)
  }
  // ⚠ MEME REGLE QUE POUR L'ACHETEUR (review 2 du lot A1, constat 8) : une
  // annonce restee « en cours » se signale, elle ne se tait pas. Pas de
  // renvoi : on ne sait pas si elle est partie.
  if (bon.host_email_status === 'en_cours') {
    const depuis = D.maintenant().getTime() - new Date(bon.host_email_at || 0).getTime()
    if (depuis < EN_COURS_PERIME_MS) throw enCoursAilleurs(`annonce a l'hote du bon ${bon.id}`)
    const { data: bascule } = await D.supabase.from('gift_cards')
      .update({ host_email_status: 'echec' })
      .eq('id', bon.id).eq('user_id', bon.user_id).eq('host_email_status', 'en_cours')
      .select('id')
    if (bascule && bascule.length) await manque('annonce interrompue, fonction arretee ; issue inconnue')
    return { echec: 'interrompue' }
  }
  if (bon.host_email_status) return { deja: true }
  const { data: reserve, error } = await D.supabase.from('gift_cards')
    .update({ host_email_status: 'en_cours', host_email_at: D.maintenant().toISOString() })
    .eq('id', bon.id).eq('user_id', bon.user_id).is('host_email_status', null)
    .select('id')
  if (error) { await manque(`reservation : ${error.message}`); return { echec: true } }
  if (!reserve || !reserve.length) return { deja: true }

  const fin = async (statut) => {
    await D.supabase.from('gift_cards').update({ host_email_status: statut })
      .eq('id', bon.id).eq('user_id', bon.user_id)
  }
  try {
    const qui = await D.destinataireHote(bon.user_id)
    if (!qui.ok) {
      // Un REFUS de l'hote (notifications e-mail coupees) n'est pas une panne.
      await fin(qui.choix ? 'refuse' : 'echec')
      if (!qui.choix) await manque(qui.raison)
      return { ignore: qui.raison }
    }
    const { sujet, html } = emailHote({ bon, offre })
    let envoi
    try {
      envoi = await D.envoyerHtml({ userId: bon.user_id, destinataire: qui.email, sujet, html })
    } catch (e) {
      envoi = { ok: false, incertain: true, raison: `exception: ${e.message}` }
    }
    if (envoi && envoi.ok) { await fin('envoye'); return { envoye: 'hote' } }
    // ⚠ PAS DE REPLI APRES UNE ISSUE INCERTAINE : l'hote recevrait deux fois
    // la meme annonce.
    if (envoi && envoi.incertain) { await fin('echec'); await manque(`issue incertaine : ${envoi.raison}`); return { incertain: true } }
    const repli = await D.sendPlatformEmail(qui.email, sujet, html)
    if (repli && repli.ok !== false) { await fin('repli'); return { envoye: 'plateforme' } }
    await fin('echec')
    await manque(`${envoi && envoi.raison} ; repli : ${(repli && repli.error) || 'echec'}`)
    return { echec: true }
  } catch (e) {
    await fin('echec').catch(() => {})
    await manque(`exception : ${e.message}`)
    return { echec: e.message }
  }
}

// ─── charge.refunded ─────────────────────────────────────────────────────────
// api/book-webhook.js n'appelle ce chemin que pour une Charge marquee
// `hotesmart-bon` : Stripe copie sur la Charge les metadata du PaymentIntent,
// que l'achat d'un bon pose. Le bon se retrouve par son PaymentIntent.
// Un remboursement d'un bon PAS ENCORE CREE (le `completed` a echoue et sera
// rejoue) rend 500 : Stripe rejoue ce remboursement plus tard, quand le bon
// existera (review A1, constat 1). Au-dela d'un jour, on cesse et on sonne.
const ATTENTE_BON_MS = 24 * 3600 * 1000

async function remboursement (charge, hote, D) {
  const pi = charge.payment_intent ? String(charge.payment_intent) : null
  if (!pi) return { ignore: 'sans_payment_intent' }
  const { data: bon, error } = await D.supabase.from('gift_cards')
    .select('id, currency').eq('payment_intent_id', pi).eq('user_id', hote.user_id).maybeSingle()
  if (error) throw new Error(`lecture bon par PaymentIntent : ${error.message}`)
  if (!bon) {
    // Un paiement dont l'offre n'est pas sur ce compte ne donnera JAMAIS de
    // bon : il a deja sonne (`bon_paiement_sans_bon`, « rembourser »), et ce
    // remboursement est justement le geste demande. Ni attente, ni seconde
    // alarme (review 2 du lot A1, constat 9).
    const offreId = String((charge.metadata && charge.metadata.offer_id) || '')
    const { data: offre, error: eO } = await D.supabase.from('gift_card_offers')
      .select('id').eq('id', offreId).eq('user_id', hote.user_id).maybeSingle()
    if (eO) throw new Error(`lecture offre du remboursement : ${eO.message}`)
    if (!offre) {
      console.log('[bons] remboursement d un paiement de bon sans offre sur ce compte, rien a faire', pi)
      return { ignore: 'offre_inconnue' }
    }
    const age = D.maintenant().getTime() - (Number(charge.created) || 0) * 1000
    if (age < ATTENTE_BON_MS) throw marquee(new Error(`remboursement d un bon pas encore cree (${pi}) : Stripe rejouera`), 'attendu')
    await alerter(D, 'bon_paiement_sans_bon', hote.user_id,
      `Remboursement (${pi}, ${(Number(charge.amount_refunded) || 0) / 100} ${charge.currency}) d'un paiement de carte cadeau SANS carte creee.`, pi)
    return { ignore: 'aucun_bon' }
  }
  return appliquerRemboursement(D, hote.user_id, bon.id, Number(charge.amount_refunded) || 0, charge.currency, bon.currency)
}

async function appliquerRemboursement (D, userId, bonId, cumul, deviseCharge, deviseBon) {
  // ⚠ DES CENTIMES D'UNE AUTRE DEVISE ne se retirent pas d'un solde en euros
  // (review A1, constat 8 : tarification adaptative de Stripe). On sonne, on
  // n'applique rien.
  if (deviseCharge && deviseBon && String(deviseCharge).toUpperCase() !== String(deviseBon).toUpperCase()) {
    await alerter(D, 'bon_remboursement_non_applique', userId,
      `Carte ${bonId} : remboursement en ${deviseCharge} sur une carte en ${deviseBon}. RIEN n'est applique : la carte reste ACTIVE `
      + 'avec tout son solde alors que Stripe a rembourse. La desactiver a la main.', bonId)
    return { ignore: 'devise_differente' }
  }
  const { data, error } = await D.supabase.rpc('bon_appliquer_remboursement', {
    p_user: userId, p_bon: bonId, p_cumul: cumul
  })
  if (error) throw new Error(`bon_appliquer_remboursement : ${error.message}`)
  const r = data || {}
  if (r.alarme) {
    await alerter(D, 'bon_rembourse_apres_usage', userId,
      `Carte ${bonId} : ${cumul / 100} rendu par Stripe alors que ${(r.utilise || 0) / 100} avaient deja servi. `
      + 'Le reste est gele (carte annulee). Verifier les sejours payes avec cette carte.', bonId)
  }
  return { rembourse: r }
}

module.exports = { SOURCE, estSessionDeBon, traiter, _interne: { sessionPayee, remboursement, envoyerAcheteur, prevenirHote } }
