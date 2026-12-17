// shared/calendrier-resa.js — LES RESERVATIONS DU CALENDRIER, UNE SEULE REGLE
// POUR LES DEUX ECRANS (ordinateur : pages/biens-calendrier.html ; telephone :
// pages/calendrier-mobile.html). Chantier « calendrier mobile », 30 septembre
// 2026.
//
// ⚠ POURQUOI CE MODULE EXISTE. La couleur des reservations etait tiree au sort
// (`SRC[idx % 3]`) sur les DEUX pages ; l'ordinateur l'avait corrige, le
// telephone jamais — une reservation Booking s'y affichait en rouge Airbnb.
// Deux copies d'une regle finissent toujours par diverger : la famille de
// source, la transformation des reservations et la regle « modifiable » vivent
// ICI, et nulle part ailleurs.
//
// ⚠ CE MODULE NE PARLE A AUCUNE API ET N'ECRIT RIEN : des fonctions pures. Les
// appels (reservation directe, fermetures, conversation) restent dans chaque
// page, par `shared/api-client.js`.

export const COULEURS_SOURCE = { airbnb: 'red', booking: 'blue', direct: 'green' }
export const LIBELLE_CANAL = { airbnb: 'Airbnb', booking: 'Booking.com', direct: 'Direct' }

export function familleSource (src) {
  const v = String(src || '').toLowerCase()
  if (v.includes('airbnb') || v.includes('abb')) return 'airbnb'
  if (v.includes('booking') || v.includes('bdc')) return 'booking'
  // « Offline » = reservation directe creee par nous (spec reservation
  // manuelle). Elle partage la couleur du direct : c'en est une.
  if (v === 'offline' || v.includes('direct')) return 'direct'
  return 'direct'
}
export function estOffline (src) { return String(src || '').toLowerCase() === 'offline' }

// ⚠ `demapped` EST MASQUE COMME `cancelled` : un sejour neutralise par un
// demappage n'occupe plus rien cote coeur (ses nuits repartent en vente).
export function mapResa (list) {
  return (list || []).filter(b => { const st = String(b.status || '').toLowerCase(); return st !== 'cancelled' && st !== 'demapped' }).map(b => {
    const ci = new Date(b.checkin + 'T00:00:00'), co = new Date(b.checkout + 'T00:00:00')
    const span = Math.max(1, Math.round((co - ci) / 86400000))
    const src = familleSource(b.source)
    return {
      id: b.booking_id || null,
      startISO: b.checkin, checkout: b.checkout, span,
      name: b.guest_name || 'Reservation',
      source: src, sourceBrute: b.source || null, offline: estOffline(b.source),
      color: COULEURS_SOURCE[src] || 'green',
      amount: b.amount ?? null, currency: b.currency || null,
      commission: b.commission ?? null,
      numAdult: b.numAdult ?? null, numChild: b.numChild ?? null,
      otaCode: b.otaReservationCode || null, arrivalHour: b.arrivalHour || null,
      statut: b.status || null,
      // Sous-origine : distingue une saisie de l'hote d'une vente du moteur
      // public, toutes deux `ota_name: "Offline"`.
      metaSource: b.metaSource || null,
      aEmail: b.aEmail === true
    }
  })
}

// Le statut du provider, dit en francais. Un statut inconnu s'affiche tel quel
// plutot que d'etre maquille.
const STATUTS = { new: 'Confirmée', confirmed: 'Confirmée', booked: 'Confirmée', modified: 'Modifiée', request: 'En attente', inquiry: 'En attente', cancelled: 'Annulée' }
export function libelleStatut (statut) {
  const v = String(statut || '').trim().toLowerCase()
  return v ? (STATUTS[v] || statut) : null
}

export function nuitsEntre (arriveeISO, departISO) {
  return Math.round((new Date(departISO + 'T00:00:00') - new Date(arriveeISO + 'T00:00:00')) / 86400000)
}

export function libelleCanal (resa) {
  // `sourceBrute` est la verite du provider ; le libelle n'est qu'un habillage.
  return resa.offline ? 'Direct (saisie HôteSmart)' : (LIBELLE_CANAL[resa.source] || resa.sourceBrute || resa.source)
}

/**
 * MODIFIABLE = les memes quatre conditions que l'annulation : reservation
 * directe (« Offline »), bien relie au canal, pas une vente du moteur public
 * (payee en ligne : la deplacer ne rembourserait rien), droit d'ecriture.
 * Une reservation OTA reste en consultation : Airbnb et Booking sont maitres
 * de leurs reservations. `note` dit pourquoi il n'y a pas de bouton.
 * @param ecriture  peutEcrire('reservations') && !lectureSeule
 */
export function droitsResa (bien, resa, ecriture, aujourdhui = jourLocal()) {
  const channex = bien.provider === 'channex' || bien.provider === 'channel'
  const venteEnLigne = resa.metaSource === 'hotesmart-engine'
  const modifiable = !!(resa.offline && channex && !venteEnLigne && ecriture)
  // ANNULER ET REMBOURSER (spec annuler-rembourser §9) : une vente du moteur,
  // payee en ligne, s'annule avec son remboursement — jusqu'au LENDEMAIN de
  // l'arrivee (decision de Thierry : le voyageur qui ne s'est pas presente).
  // Le serveur refait chacun de ces tests : ce drapeau n'est qu'un confort.
  const tropTard = !!(resa.startISO && aujourdhui > jourSuivant(resa.startISO))
  const annulableEnLigne = !!(venteEnLigne && channex && resa.offline && ecriture && !tropTard)
  const canal = libelleCanal(resa)
  let note
  if (modifiable) note = 'Réservation directe : modifiable depuis HôteSmart.'
  else if (annulableEnLigne) note = 'Vendue par votre moteur de réservation et payée en ligne : elle s\'annule avec son remboursement. Ses dates et son prix ne se modifient pas.'
  else if (venteEnLigne && channex && ecriture && tropTard) note = 'Vendue par votre moteur de réservation et payée en ligne : elle ne s\'annule plus après le lendemain de l\'arrivée.'
  else if (venteEnLigne && channex) note = 'Vendue par votre moteur de réservation et payée en ligne : toute modification passe par un remboursement ou un complément.'
  else if (resa.offline && channex) note = 'Réservation directe — vous n\'avez pas le droit de la modifier.'
  else note = channex ? 'Réservation venue de ' + canal + ' : modifiable uniquement chez ' + canal + '.' : 'Bien synchronisé hors HôteSmart : consultation seule.'
  return { channex, venteEnLigne, modifiable, annulableEnLigne, note }
}

function jourLocal () {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}
function jourSuivant (iso) {
  const d = new Date(`${String(iso).slice(0, 10)}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() + 1)
  return d.toISOString().slice(0, 10)
}

/**
 * Un montant saisi par l'hote (« 70 », « 70,5 », « 70.50 ») en CENTIMES
 * entiers ; `null` s'il n'est pas lisible ou a plus de deux decimales. Le
 * serveur reverifie les bornes : ceci ne sert qu'a envoyer un entier.
 */
export function centimesSaisis (texte) {
  const s = String(texte == null ? '' : texte).trim().replace(/\s/g, '').replace(',', '.')
  if (!/^\d+(\.\d{1,2})?$/.test(s)) return null
  const [ent, dec = ''] = s.split('.')
  return Number(ent) * 100 + Number((dec + '00').slice(0, 2))
}

// Une reservation sans messagerie OTA (directe) ne recoit rien sans e-mail.
export function sansMessagerieOta (resa) {
  if (resa.offline) return true
  const src = String(resa.sourceBrute || resa.source || '').trim().toLowerCase()
  return src === '' || src === 'direct'
}
export const TEXTE_SANS_EMAIL = 'Cette réservation directe n\'a pas d\'adresse : ni confirmation, ni consignes d\'arrivée, ni code d\'accès ne peuvent partir. Transmettez-les vous-même, ou saisissez l\'adresse à la création pour les prochaines.'
export function badgeSansEmailVisible (resa) { return sansMessagerieOta(resa) && !resa.aEmail }

// La messagerie V5 s'ouvre sur `?conv=` seul (etape 4 du lot Messages :
// l'ancienne page est une redirection, et /messages n'a pas de filtre par
// bien qui masquerait le fil).
export function urlConversation (bien, resa) {
  return '/messages?conv=' + encodeURIComponent(resa.id)
}

// Voyageurs plafonnes a la capacite (en PERSONNES), dit AVANT la validation.
export function messageCapacite (adultes, enfants, capacite) {
  if (!(adultes >= 1)) return 'Il faut au moins un adulte.'
  const total = adultes + (enfants || 0)
  return total > capacite
    ? 'Ce bien accueille ' + capacite + ' personne' + (capacite > 1 ? 's' : '') + ' au maximum — vous en avez saisi ' + total + '.'
    : null
}

// ─── La carte cadeau, sur la fiche (dette 179, spec bons cadeaux §17.6) ─────
// UNE règle pour l'ordinateur et le téléphone. Le SERVEUR a tout décidé
// (lib/bons-cadeaux/fiche.js) : les deux parts, la fin du code — au titulaire
// seul —, l'état du recrédit. Ce module rend des LIGNES faites de clés de
// texte et de valeurs brutes (centimes, jour) ; la page les formate.
// `null` ou absent : la vente n'a pas été payée par carte, aucune ligne.
const CLES_RECREDIT = {
  recreditee: 'cal.gc_recreditee', en_cours: 'cal.gc_en_cours', hors_delai: 'cal.gc_hors_delai',
  a_verifier: 'cal.gc_a_verifier', indisponible: 'cal.gc_indisponible'
}
export function presentationCarteCadeau (cc) {
  if (!cc || typeof cc !== 'object') return []
  // Une panne n'est pas une absence : on DIT que le détail manque.
  if (cc.indisponible) return [{ libelle: 'cal.gc_libelle', texte: 'cal.gc_indisponible' }]
  const lignes = [
    { libelle: 'cal.gc_paye_carte', centimes: Number(cc.carte_cents) || 0, codeFin: cc.code_fin || null, codeIndisponible: !!cc.code_indisponible },
    { libelle: 'cal.gc_paye_banque', centimes: Number(cc.banque_cents) || 0 }
  ]
  const r = cc.recredit
  if (r && r.etat) {
    const recreditee = r.etat === 'recreditee'
    const jour = recreditee ? jourLocalDe(r.le) : null
    lignes.push({
      libelle: 'cal.gc_libelle',
      // Sans instant lisible, la phrase ne finit pas sur « le » suivi de rien.
      texte: recreditee ? (jour ? 'cal.gc_recreditee' : 'cal.gc_recreditee_sans_date') : (CLES_RECREDIT[r.etat] || 'cal.gc_indisponible'),
      centimes: recreditee ? Number(r.montant_cents) || 0 : null,
      jour
    })
  }
  return lignes
}
// Un montant en CENTIMES, au centime près : c'est de l'argent rendu ou payé,
// pas un prix arrondi à l'euro comme `prixIntl`.
export function centimesIntl (centimes, devise, langue) {
  if (centimes == null) return ''
  const v = Number(centimes)
  if (!Number.isFinite(v)) return ''
  try {
    return new Intl.NumberFormat(langue || 'fr', { style: 'currency', currency: devise || 'EUR', minimumFractionDigits: 2 }).format(v / 100)
  } catch {
    return new Intl.NumberFormat(langue || 'fr', { minimumFractionDigits: 2 }).format(v / 100) + ' ' + (devise || 'EUR')
  }
}
// Le JOUR LOCAL d'un instant ISO (AAAA-MM-JJ) — jamais `slice(0, 10)`, qui
// rend le jour en UTC (recette de la facture, 17 novembre 2026).
export function jourLocalDe (iso) {
  const d = iso ? new Date(iso) : null
  if (!d || Number.isNaN(d.getTime())) return null
  const p = (n) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`
}

// ─── La facture du voyageur, sur la fiche (étape 2b du lot facture) ─────────
// UNE règle pour l'ordinateur et le téléphone : ce que dit l'état, et quels
// boutons montrer. Le SERVEUR a déjà décidé des droits (`facture.gestes`,
// lib/factures-voyageur.js `etatPourLaFiche`) ; ce module ne fait que les
// traduire en CLÉS de texte (shared/i18n), jamais en phrases.
// ⚠ UN BOUTON ABSENT ICI RESTE REFUSÉ PAR LE SERVEUR (api/factures-voyageur.js) :
// le masquage est un confort, la garde est ailleurs.
const CLES_STATUT_FACTURE = {
  lien_envoye: 'cal.fac_statut_attente', formulaire_rempli: 'cal.fac_statut_rempli',
  a_confirmer: 'cal.fac_statut_a_confirmer', emise: 'cal.fac_statut_emise'
}
// L'issue du DERNIER message qui a porté un lien (lib/envoi-ota.js).
const CLES_ENVOI_FACTURE = {
  livre: 'cal.fac_envoi_livre', differe: 'cal.fac_envoi_differe', incertain: 'cal.fac_envoi_incertain',
  refus: 'cal.fac_envoi_refus', permanent: 'cal.fac_envoi_refus', sans_canal: 'cal.fac_envoi_sans_canal'
}
export function presentationFacture (f) {
  if (!f || typeof f !== 'object') return null
  const aucun = { envoyer: null, copier: false, saisir: null }
  if (f.indisponible) return { statut: 'cal.fac_indisponible', envoi: null, note: null, destinataire: null, saisiPar: null, boutons: aucun }
  const statut = f.statut == null ? 'cal.fac_statut_aucune' : (CLES_STATUT_FACTURE[f.statut] || 'cal.fac_statut_inconnu')
  // Le dernier MESSAGE d'abord ; sinon le dernier lien créé sans message
  // (« Copier un lien », P2 quinquies).
  let envoi = null
  if (f.dernierMessage) envoi = { cle: CLES_ENVOI_FACTURE[f.dernierMessage.issue] || 'cal.fac_envoi_incertain', le: f.dernierMessage.le || null }
  else if (f.dernierLien) envoi = { cle: 'cal.fac_lien_cree', le: f.dernierLien }
  let note = null
  if (f.bloquee === 'reservation_annulee') note = 'cal.fac_note_annulee'
  else if (f.bloquee) note = 'cal.fac_note_non_confirmee'
  else if (f.sansEnvoi === 'beds24') note = 'cal.fac_note_beds24'
  else if (f.sansEnvoi === 'pas_d_email') note = 'cal.fac_note_sans_email'
  const g = f.gestes || {}
  return {
    statut, envoi, note,
    destinataire: f.destinataire || null,
    saisiPar: f.saisiPar || null,
    boutons: {
      envoyer: g.envoyer ? (f.dernierMessage ? 'cal.fac_renvoyer' : 'cal.fac_envoyer') : null,
      copier: !!g.copier,
      saisir: g.saisir ? (f.destinataire ? 'cal.fac_modifier' : 'cal.fac_saisir') : null
    }
  }
}
// Ce que l'hôte lit APRÈS « Envoyer le lien », selon l'issue rendue.
export function cleRetourEnvoiFacture (issue) {
  return ({ livre: 'cal.fac_ret_livre', differe: 'cal.fac_ret_differe', incertain: 'cal.fac_ret_incertain',
    refus: 'cal.fac_ret_refus', permanent: 'cal.fac_ret_refus', sans_canal: 'cal.fac_ret_sans_canal' })[issue] || 'cal.fac_ret_incertain'
}
// Un refus de l'endpoint, dit à l'hôte. `code` = le motif rendu par
// api/factures-voyageur.js ; `statut` = le code HTTP.
export function cleRefusFacture (code, statut) {
  const k = ({
    trop_rapproche: 'cal.fac_err_trop_rapproche', verrouillee: 'cal.fac_err_verrouillee',
    bien_archive: 'cal.fac_err_archive', reservation_non_confirmee: 'cal.fac_note_non_confirmee',
    reservation_annulee: 'cal.fac_note_annulee', droits_messages: 'cal.fac_err_droits',
    panne: 'cal.fac_err_panne', entree_invalide: 'cal.fac_err_champ'
  })[code]
  if (k) return k
  return statut === 403 ? 'cal.fac_err_droits' : 'cal.save_error'
}

// ⚠ LES PICTOGRAMMES VIENNENT DU SPRITE, JAMAIS D'UN EMOJI (règle V5, rappel de
// Thierry du 20 octobre 2026). Ces deux blocs affichaient « ⭐ » et « ✓ » : un
// emoji ne suit ni la couleur du thème ni le mode sombre, il change de dessin
// selon le système d'exploitation, et un lecteur d'écran l'annonce (« étoile
// blanche moyenne ») avant un libellé qui se suffit à lui-même.
//
// Dimensions et `fill` EN LIGNE : ce module est chargé par des pages qui ne
// chargent pas toutes `shared/ui.css`, où vivent `.icon` et `.icon--fill`.
// `aria-hidden` parce que le texte à côté dit déjà la même chose.
const picto = (id) =>
  `<svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" style="flex:none"><use href="/shared/icons.svg#${id}"/></svg>`

// ─── L'évaluation du voyageur, sur la fiche (lot 5 du chantier avis) ────────
// UNE fonction pour l'ordinateur et le téléphone (la règle « le mobile suit
// l'ordinateur ») : après le départ, le cœur dit où en est l'évaluation du
// séjour — PAR LE BUS, jamais par ses tables ni son endpoint.
//   - publiée          → « Évaluation publiée », avec l'icône du sprite ;
//   - à faire + droit  → un bouton « Évaluer ce voyageur » qui ouvre la
//                        fenêtre du cœur (`avis.evaluer`) ;
//   - rien à dire      → la zone reste vide (Booking, réservation directe,
//                        pas encore d'évaluation, droit absent, bus absent).
// ⚠ LE BUS SE CHARGE À LA DEMANDE : un import statique qui échouerait ferait
// tomber le calendrier entier. ⚠ `encoreAffichee` : une réponse tardive ne
// peint pas la fiche suivante.
function aujourdhuiLocal () {
  const d = new Date()
  const p = (n) => String(n).padStart(2, '0')
  return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate())
}

// La SEULE regle du « quand » : l'evaluation se propose DES LE JOUR du
// depart (checkout <= aujourd'hui). Partagee entre la fiche resa et le fil
// de /messages — deux copies divergeaient d'un jour (revue de 658d758).
export function departEvaluable (depart, aujourdhui) {
  const d = String(depart || '').slice(0, 10)
  return !!d && d <= String(aujourdhui)
}

export async function brancherEvaluation ({ resa, cible, encoreAffichee = () => true, bus = undefined, aujourdhui = aujourdhuiLocal() } = {}) {
  if (!resa || !cible) return 'rien'
  cible.innerHTML = ''
  // Une réservation sans identifiant n'a pas d'évaluation : pas d'appel inutile.
  if (resa.id == null || resa.id === '') return 'rien'
  if (!departEvaluable(resa.checkout, aujourdhui)) return 'avant_depart'
  let b = bus
  if (b === undefined) {
    try { b = (await import('./hs-bus.js')).hsBus } catch { b = null }
  }
  if (!b) return 'sans_bus'
  const bookingUid = String(resa.id)
  const r = await b.demander('avis.statut', { booking_uid: bookingUid })
  if (!encoreAffichee() || !r || !r.ok || !r.data) return 'rien'
  const peindrePubliee = () => {
    cible.innerHTML = `<div style="display:flex;align-items:center;gap:6px;margin:0 0 12px;padding:8px 12px;border-radius:8px;background:var(--ok-soft, #eef8f0);color:var(--ok, #1E7B34);font-size:13px">${picto('i-review')}<span>Évaluation publiée</span>${picto('i-check')}</div>`
  }
  if (r.data.etat === 'publiee') { peindrePubliee(); return 'publiee' }
  if (!r.data.evaluable) return 'rien'
  if (!(await b.disponible('avis.evaluer')) || !encoreAffichee()) return 'sans_droit'
  // 44 px de haut au moins : la cible tactile d'un doigt, dans la feuille du téléphone.
  cible.innerHTML = `<button type="button" style="display:flex;align-items:center;justify-content:center;gap:8px;width:100%;min-height:44px;margin:0 0 12px;padding:12px;border:0;border-radius:8px;background:var(--warn-soft, #fff8e6);color:var(--warn, #7a5200);font-weight:600;font-size:14px;cursor:pointer;font-family:inherit">${picto('i-review')}<span>Évaluer ce voyageur</span></button>`
  cible.querySelector('button').addEventListener('click', () => b.ouvrir('avis.evaluer', { booking_uid: bookingUid }))
  // ⚠ PUBLIÉE PENDANT QUE LA FICHE EST OUVERTE : elle le dit tout de suite,
  // au lieu de garder un bouton qui mènerait à « déjà publiée ».
  if (typeof b.ecouter === 'function') {
    const stop = b.ecouter('avis.evaluation_publiee', (d) => {
      if (!d || String(d.booking_uid) !== bookingUid) return
      if (encoreAffichee()) peindrePubliee()
      if (typeof stop === 'function') stop()
    })
  }
  return 'bouton'
}
