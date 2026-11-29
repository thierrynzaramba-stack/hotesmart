// lib/bons-cadeaux/webhook.js
// DOC : docs/kb/bons-cadeaux.md (modif = MEME COMMIT)
// Spec : docs/specs/spec-bons-cadeaux.md §3.11, §6.1 (points 4 a 8)
//
// LES EVENEMENTS STRIPE D'UN BON — appeles par api/book-webhook.js, qui a deja
// verifie la signature et resolu l'hote par le jeton d'URL.
//
// ⚠ CE MODULE EST CHARGE PARESSEUSEMENT, dans sa seule branche. Une erreur ici
// ne doit JAMAIS faire tomber les evenements du moteur de reservation : le
// webhook ne l'appelle que pour une Session `metadata.source = 'hotesmart-bon'`
// ou un remboursement qu'aucune tentative du moteur ne reclame.
//
// CE QUI FAIT FOI
//   - la VALEUR du bon = `amount_total` de la Session signee, jamais un chiffre
//     venu du navigateur ;
//   - le COMPTE = celui du jeton d'URL, et l'offre doit lui appartenir ;
//   - l'idempotence = `checkout_session_id` (la fonction SQL `bon_creer`).
//
// LES DEPENDANCES SONT INJECTABLES (tests). Par defaut, elles sont lues
// paresseusement : un `require` de plus n'est paye que par un evenement de bon.

const { genererCode, hacherCode, finDuCode, nouveauJeton, hacherJeton } = require('./code')
const { langueValide, dateValide, aujourdhuiParis, texte, BORNES, base } = require('./regles')
const { emailAcheteur, emailHote } = require('./contenu')

const SOURCE = 'hotesmart-bon'

function dependances (d = {}) {
  const lazy = (k, f) => (d[k] !== undefined ? d[k] : f())
  return {
    supabase: d.supabase,
    stripeDe: lazy('stripeDe', () => {
      const Stripe = require('stripe')
      const { API_VERSION } = require('../stripe-hote')
      return cle => new Stripe(cle, { apiVersion: API_VERSION })
    }),
    cleDeLHote: lazy('cleDeLHote', () => require('../stripe-hote').cleDeLHote),
    chiffrer: lazy('chiffrer', () => require('../chiffrement').chiffrer),
    dechiffrer: lazy('dechiffrer', () => require('../chiffrement').dechiffrer),
    envoyerHtml: lazy('envoyerHtml', () => require('../email-guestflow').envoyerHtml),
    sendPlatformEmail: lazy('sendPlatformEmail', () => require('../platform-notify').sendPlatformEmail),
    destinataireHote: lazy('destinataireHote', () => require('../notif-hote-resa').destinataire),
    reportIncident: lazy('reportIncident', () => require('../founder-notify').reportIncident),
    maintenant: d.maintenant || (() => new Date())
  }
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

  if (evenement.type === 'checkout.session.completed') return sessionPayee(objet, hote, D)
  if (evenement.type === 'charge.refunded') return remboursement(objet, hote, D)
  // `expired` : rien n'est tenu, rien n'est stocke avant le paiement (§3.1).
  return { ignore: evenement.type }
}

// ─── checkout.session.completed ──────────────────────────────────────────────
async function sessionPayee (session, hote, D) {
  const userId = hote.user_id
  // ⚠ CARTE SEULE et `paid` EXIGE (§3.9). Une Session terminee sans paiement
  // (moyen a confirmation differee) ne cree aucun bon.
  if (session.payment_status !== 'paid') {
    console.error('[bons] Session terminee SANS paiement, ignoree', session.id, session.payment_status)
    return { ignore: 'non_paye' }
  }

  const m = session.metadata || {}
  const { data: offre, error: eO } = await D.supabase.from('gift_card_offers')
    .select('id, user_id, token, name, code_prefix, validity_months, currency, content')
    .eq('id', String(m.offer_id || '')).eq('user_id', userId).maybeSingle()
  // Une panne de lecture : 500, Stripe rejouera. L'argent est pris, le bon pas
  // encore cree — c'est l'etat a faire durer le moins possible, pas a taire.
  if (eO) throw new Error(`lecture offre : ${eO.message}`)
  if (!offre) {
    await alerter(D, 'bon_paiement_sans_bon', userId,
      `Bon paye (${session.id}, ${session.amount_total} ${session.currency}) mais offre introuvable sur ce compte. `
      + 'Argent encaisse, AUCUN bon cree : rembourser ou creer le bon a la main.', session.id)
    return { ignore: 'offre_inconnue' }
  }

  const lang = langueValide(m.lang)
  const debut = dateValide(m.starts_on) ? m.starts_on : aujourdhuiParis(D.maintenant())
  const montant = Number(session.amount_total)
  if (!Number.isInteger(montant) || montant <= 0) {
    await alerter(D, 'bon_paiement_sans_bon', userId,
      `Session ${session.id} : montant illisible (${session.amount_total}). Aucun bon cree.`, session.id)
    return { ignore: 'montant_illisible' }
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

  // ─── Un remboursement arrive AVANT nous ? ──────────────────────────────────
  // Si `completed` a echoue puis ete rejoue, un `charge.refunded` a pu passer
  // entre-temps sans trouver de bon. On relit donc le PaymentIntent a la
  // creation. Echec de lecture : trace seulement — le bon existe, et un
  // remboursement ulterieur passera par son propre evenement.
  if (cree.cree && session.payment_intent) {
    try {
      const k = await D.cleDeLHote(D.supabase, userId)
      if (k.ok) {
        const pi = await D.stripeDe(k.cle).paymentIntents.retrieve(String(session.payment_intent), { expand: ['latest_charge'] })
        const rendu = Number(pi && pi.latest_charge && pi.latest_charge.amount_refunded) || 0
        if (rendu > 0) await appliquerRemboursement(D, userId, cree.bon_id, rendu)
      }
    } catch (e) {
      console.error('[bons] relecture du PaymentIntent impossible', session.id, e.message)
    }
  }

  await envoyerAuxDeux(D, userId, cree.bon_id, offre)
  return { bon: cree.bon_id, cree: !!cree.cree }
}

// ─── Les e-mails ─────────────────────────────────────────────────────────────
async function lireBon (D, userId, bonId) {
  const { data, error } = await D.supabase.from('gift_cards')
    .select('id, user_id, offer_id, code_chiffre, code_fin, initial_cents, balance_cents, currency, starts_on, expires_on, status, buyer_name, buyer_email, recipient_names, from_name, message, lang, buyer_email_status, host_email_status')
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

// ⚠ MEME ARBITRAGE QUE LA CONFIRMATION DE RESERVATION (decision du
// 17 septembre 2026, lib/email-voyageur.js) : ce message est la PREUVE d'un
// paiement — un acheteur qui a paye et ne recoit rien est le pire etat. Donc :
// canal de l'hote, sinon repli plateforme avec incident ; jamais de second
// envoi apres une issue INCERTAINE.
async function envoyerAcheteur (D, bon, offre, biens) {
  if (bon.buyer_email_status) return { deja: bon.buyer_email_status }
  if (!bon.buyer_email) {
    await alerter(D, 'bon_email_non_envoye', bon.user_id,
      `Bon ${bon.code_fin} (${bon.initial_cents / 100} ${bon.currency}) : aucune adresse e-mail d'acheteur.`, bon.id)
    return { echec: 'sans_adresse' }
  }

  // ⚠ L'ENVOI EST RESERVE AVANT D'ETRE FAIT, par une ecriture conditionnelle.
  // Deux livraisons simultanees de `completed` passent toutes deux la lecture
  // ci-dessus ; une seule trouve encore le statut vide. Le jeton du lien est
  // tire ICI et son empreinte posee dans la meme ecriture : il n'existe que
  // pour l'e-mail qui le porte.
  const jeton = nouveauJeton()
  const { data: reserve, error } = await D.supabase.from('gift_cards')
    .update({ buyer_email_status: 'en_cours', buyer_email_at: new Date().toISOString(), print_token_hash: hacherJeton(jeton) })
    .eq('id', bon.id).eq('user_id', bon.user_id).is('buyer_email_status', null)
    .select('id')
  if (error) throw new Error(`reservation de l'envoi : ${error.message}`)
  if (!reserve || !reserve.length) return { deja: 'reserve_ailleurs' }

  let code
  try { code = D.dechiffrer(bon.code_chiffre) } catch (e) {
    await marquerAcheteur(D, bon, 'echec', 'code indechiffrable')
    await alerter(D, 'bon_email_non_envoye', bon.user_id, `Bon ${bon.code_fin} : code indechiffrable, e-mail non envoye.`, bon.id)
    return { echec: 'code' }
  }

  const { sujet, html } = emailAcheteur({ bon, offre, biens, code, urlBon: `${base()}/bon#${jeton}` })
  const faits = `${bon.buyer_name || ''} <${bon.buyer_email}> · ${bon.initial_cents / 100} ${bon.currency} · code …${bon.code_fin}`

  let hote
  try {
    hote = await D.envoyerHtml({ userId: bon.user_id, destinataire: bon.buyer_email, sujet, html })
  } catch (e) {
    hote = { ok: false, raison: `exception: ${e.message}` }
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
    repli = { ok: false, error: e.message }
  }
  if (repli && repli.ok !== false) {
    await marquerAcheteur(D, bon, 'repli', hote && hote.raison)
    await alerter(D, 'bon_email_repli', bon.user_id,
      `${faits}. Envoye sous l'identite HoteSmart : canal de l'hote indisponible (${hote && hote.raison}).`, bon.id)
    return { envoye: 'plateforme' }
  }
  await marquerAcheteur(D, bon, 'echec', `${hote && hote.raison} ; repli : ${(repli && repli.error) || 'echec'}`)
  await alerter(D, 'bon_email_non_envoye', bon.user_id,
    `${faits}. Bon PAYE, AUCUN e-mail parti (hote : ${hote && hote.raison} ; plateforme : ${(repli && repli.error) || 'echec'}).`, bon.id)
  return { echec: 'deux_canaux' }
}

// L'annonce a l'hote : une seule fois, sans rejeu. Elle vaut pour l'instant ou
// elle arrive ; un manque se lit dans Stripe et, au lot A3, dans la page des
// bons. Meme destinataire que l'annonce d'une reservation directe.
async function prevenirHote (D, bon, offre) {
  if (bon.host_email_status) return { deja: true }
  const { data: reserve, error } = await D.supabase.from('gift_cards')
    .update({ host_email_status: 'en_cours' })
    .eq('id', bon.id).eq('user_id', bon.user_id).is('host_email_status', null)
    .select('id')
  if (error || !reserve || !reserve.length) return { deja: true }

  const fin = async (statut) => {
    await D.supabase.from('gift_cards').update({ host_email_status: statut })
      .eq('id', bon.id).eq('user_id', bon.user_id)
  }
  try {
    const qui = await D.destinataireHote(bon.user_id)
    if (!qui.ok) { await fin(qui.choix ? 'refuse' : 'echec'); return { ignore: qui.raison } }
    const { sujet, html } = emailHote({ bon, offre })
    const envoi = await D.envoyerHtml({ userId: bon.user_id, destinataire: qui.email, sujet, html })
    if (envoi && envoi.ok) { await fin('envoye'); return { envoye: 'hote' } }
    const repli = await D.sendPlatformEmail(qui.email, sujet, html)
    if (repli && repli.ok !== false) { await fin('repli'); return { envoye: 'plateforme' } }
    await fin('echec')
    await alerter(D, 'bon_vente_non_annoncee', bon.user_id, `Bon …${bon.code_fin} vendu, l'hote n'a pas ete prevenu.`, bon.id)
    return { echec: true }
  } catch (e) {
    await fin('echec').catch(() => {})
    console.error('[bons] annonce a l hote', bon.id, e.message)
    return { echec: e.message }
  }
}

// ─── charge.refunded ─────────────────────────────────────────────────────────
// ⚠ ROUTE PAR LE PAYMENTINTENT : les `metadata` de la Session ne sont pas
// recopiees sur la Charge. api/book-webhook.js n'appelle ce chemin que si
// aucune tentative du moteur ne porte ce PaymentIntent.
async function remboursement (charge, hote, D) {
  const pi = charge.payment_intent ? String(charge.payment_intent) : null
  if (!pi) return { ignore: 'sans_payment_intent' }
  const { data: bon, error } = await D.supabase.from('gift_cards')
    .select('id').eq('payment_intent_id', pi).eq('user_id', hote.user_id).maybeSingle()
  if (error) throw new Error(`lecture bon par PaymentIntent : ${error.message}`)
  // Pas de bon : ni une tentative ni un bon. Si `completed` n'a pas encore
  // abouti, la creation relira le PaymentIntent (§ plus haut).
  if (!bon) return { ignore: 'aucun_bon' }
  return appliquerRemboursement(D, hote.user_id, bon.id, Number(charge.amount_refunded) || 0)
}

async function appliquerRemboursement (D, userId, bonId, cumul) {
  const { data, error } = await D.supabase.rpc('bon_appliquer_remboursement', {
    p_user: userId, p_bon: bonId, p_cumul: cumul
  })
  if (error) throw new Error(`bon_appliquer_remboursement : ${error.message}`)
  const r = data || {}
  if (r.alarme) {
    await alerter(D, 'bon_rembourse_apres_usage', userId,
      `Bon ${bonId} : ${cumul / 100} rendu par Stripe alors que ${(r.utilise || 0) / 100} avaient deja servi. `
      + 'Le reste est gele (bon annule). Verifier les sejours payes avec ce bon.', bonId)
  }
  return { rembourse: r }
}

module.exports = { SOURCE, estSessionDeBon, traiter, _interne: { sessionPayee, remboursement, envoyerAcheteur, prevenirHote } }
