// shared/reglages-abonnement.js — LA RUBRIQUE « ABONNEMENT » DES RÉGLAGES V5
// (étape 2b ; spec docs/specs/spec-reglages-v5.md §13).
//
// ⚠ REPRISE À L'IDENTIQUE DE `/abonnement` (décision Q7 de Thierry, 8 décembre
// 2026 : « reprends tel quel, nous verrons à la fin la facturation »). Les
// quatre modules, leurs prix, leurs états et leurs gestes sont ceux de
// l'ancienne page ; seuls les textes passent par les dictionnaires. ⚠ Ces
// cartes ne disent PAS le modèle que le serveur applique déjà
// (`lib/billing.js` : un abonnement par logement) — l'écart est renvoyé au
// chantier facturation, et ce module n'y touche pas.
//
// ⚠ AUCUN GESTE NE PASSE PAR ICI SANS `/api/stripe` : démarrer un essai,
// annuler, ouvrir le portail sont les MÊMES appels que l'ancienne page, avec la
// garde `facturation: write` et le refus des comptes en beta du serveur.
//
// Le module n'importe rien : la page lui fournit `$`, `t`, `appeler` (la
// session), `dateCourte`, `confirmer` et `aller` (la navigation vers Stripe,
// `allerVers` ci-dessous). C'est ce qui permet au banc de test de l'exécuter
// tel quel, et d'observer la navigation au lieu de la subir.

// Les quatre modules, dans l'ordre de l'ancienne page. `unite` nomme ce que
// la quantité compte ; `aide` choisit le texte de la fenêtre « Combien de… ».
export const MODULES = [
  { id: 'guestflow', requis: true, unite: 'biens', aide: 'guestflow' },
  { id: 'menage', unite: 'biens' },
  { id: 'serrure', unite: 'serrures', aide: 'serrure' },
  { id: 'caution', unite: 'biens', bientot: true }
]

const ETATS_CONNUS = ['trialing', 'active', 'past_due', 'canceled', 'incomplete', 'incomplete_expired', 'unpaid']

export const esc = (s) => String(s == null ? '' : s)
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;').replace(/'/g, '&#39;')

// La quantité demandée, bornée comme le serveur la borne (`api/stripe.js`).
// Quitter la page pour Stripe (Checkout ou portail).
export function allerVers (url) { window.location.href = url }

export const quantiteBornee = (v) => Math.max(1, Math.min(50, Math.trunc(Number(v)) || 1))

// ⚠ UN REFUS DU SERVEUR SE DIT, UNE PANNE NON (décision de Thierry, recette
// du 9 décembre 2026). Un 4xx d'`/api/stripe` porte une phrase écrite pour
// l'hôte (« Vous avez déjà une souscription active pour ce module. ») ; un 5xx
// porte le message BRUT de Stripe, en anglais technique (« You must provide
// one of `price` or `price_data`… »). L'ancienne page l'affichait tel quel.
// L'hôte lit désormais la phrase traduite ; le détail reste au journal du
// serveur (`console.error('[stripe] …')` d'`api/stripe.js`).
export function messageDeRefus (r, cleDeRepli, t) {
  const phrase = r && r.data && typeof r.data.error === 'string' ? r.data.error : ''
  return r && r.status >= 400 && r.status < 500 && phrase ? phrase : t(cleDeRepli)
}

// L'adresse de retour de Stripe (`?success=true&module=…` ou `?canceled=true`),
// en un bandeau. `module` n'est nommé que s'il est l'un des quatre.
export function bandeauRetour (params, t) {
  if (params.get('success') === 'true') {
    const m = MODULES.find(x => x.id === params.get('module'))
    return { texte: m ? t('reglages.abo_essai_demarre_pour', { module: t('reglages.abo_' + m.id + '_titre') }) : t('reglages.abo_essai_demarre'), type: 'ok' }
  }
  // En orange, comme le bandeau de l'ancienne page (relecture 1, constat 7).
  if (params.get('canceled') === 'true') return { texte: t('reglages.abo_paiement_abandonne'), type: 'warn' }
  return null
}

export function monterAbonnement (o) {
  const { $, t } = o
  // ⚠ CONSULTATION SEULE DANS L'APPLICATION ANDROID (PWA lot 5, décision Q3 de
  // Thierry ; docs/specs/spec-pwa-lot5-play-store.md §4 point 2). Le Play Store
  // impose son propre paiement à toute application qui vend un abonnement, y
  // compris par un bouton qui mène ailleurs : l'application ne vend donc rien,
  // et la rubrique dit seulement, SANS LIEN, où l'abonnement se gère. Rien des
  // offres, des prix ni des gestes Stripe n'est lu ni dessiné. La page décide
  // (`shared/app-android.js`) ; ce module n'importe toujours rien.
  const consultationSeule = o.consultationSeule === true
  let module = null   // le module de la fenêtre « Combien de… » ouverte
  // ⚠ UN ESSAI NE PART QU'UNE FOIS (relecture 1, constat 1). Tant que la
  // demande à Stripe est en vol, puis tant que la page part vers Stripe, la
  // fenêtre ne se ferme pas, ne se rouvre pas, et son bouton reste bloqué sur
  // « Redirection vers Stripe… » — comme l'ancienne page. Sinon un second clic
  // envoyait un second `create_checkout`, et chacun peut créer un client
  // Stripe tant que le compte n'a aucun abonnement.
  let enCours = false

  const retour = (texte, type = 'ok') => {
    const m = $('msg-abonnement')
    m.textContent = texte || ''
    m.className = 'rgl-msg rgl-msg--' + type
    m.hidden = !texte
  }

  function carte (m, sub) {
    const statut = sub ? sub.status : 'none'
    const libelle = !sub ? t('reglages.abo_statut_none')
      : ETATS_CONNUS.includes(statut) ? t('reglages.abo_statut_' + statut) : String(statut)
    const tag = m.requis ? `<span class="abo-tag">${esc(t('reglages.abo_requis'))}</span>`
      : m.bientot ? `<span class="abo-tag abo-tag--bientot">${esc(t('reglages.abo_bientot'))}</span>` : ''

    const meta = []
    if (sub) {
      if (statut === 'trialing' && sub.trial_ends_at) {
        meta.push(t('reglages.abo_essai_jusqu', { date: o.dateCourte(sub.trial_ends_at) }))
      } else if (statut === 'active' && sub.current_period_end) {
        meta.push(t(sub.cancel_at_period_end ? 'reglages.abo_se_termine' : 'reglages.abo_renouvellement', { date: o.dateCourte(sub.current_period_end) }))
      } else if (statut === 'past_due') {
        meta.push(t('reglages.abo_maj_moyen'))
      }
      if (sub.quantity) meta.push(t('reglages.abo_quantite', { n: sub.quantity, unite: t('reglages.abo_unite_' + m.unite) }))
    }

    let gestes
    const bouton = (geste, classe, cle) => `<button type="button" class="btn ${classe}" data-geste="${geste}" data-module="${m.id}">${esc(t(cle))}</button>`
    if (m.bientot) {
      gestes = `<button type="button" class="btn btn--secondary" disabled>${esc(t('reglages.abo_bientot_dispo'))}</button>`
    } else if (!sub || statut === 'canceled' || statut === 'incomplete_expired') {
      gestes = bouton('demarrer', 'btn--primary', 'reglages.abo_demarrer')
    } else if (statut === 'trialing' || statut === 'active') {
      gestes = bouton('portail', 'btn--secondary', 'reglages.abo_gerer')
      if (!sub.cancel_at_period_end) gestes += bouton('annuler', 'btn--secondary rgl-danger', 'reglages.abo_annuler')
    } else if (statut === 'past_due' || statut === 'unpaid') {
      gestes = bouton('portail', 'btn--primary', 'reglages.abo_maj_cb')
    } else {
      gestes = bouton('portail', 'btn--secondary', 'reglages.abo_gerer')
    }

    return `<article class="card abo-carte${m.requis ? ' abo-carte--requis' : ''}" data-module="${m.id}">
      <div class="abo-tete"><h3 class="abo-titre">${esc(t('reglages.abo_' + m.id + '_titre'))}</h3>${tag}</div>
      <span class="rgl-pastille abo-etat abo-etat--${esc(ETATS_CONNUS.includes(statut) ? statut : 'autre')}">${esc(libelle)}</span>
      <div class="abo-prix">${esc(t('reglages.abo_' + m.id + '_prix'))} <small>${esc(t('reglages.abo_' + m.id + '_detail'))}</small></div>
      <p class="abo-desc">${esc(t('reglages.abo_' + m.id + '_desc'))}</p>
      ${meta.map(x => `<div class="abo-meta">${esc(x)}</div>`).join('')}
      <div class="rgl-gestes">${gestes}</div>
    </article>`
  }

  function rendre (lu) {
    const cartes = $('abo-cartes')
    $('abo-beta').hidden = true
    $('abo-erreur').hidden = true
    // Une lecture ratée — l'écran, le compte (`beta: null`) ou les abonnements —
    // ne propose AUCUNE offre : elle le dit.
    if (!lu || lu.beta === null || lu.beta === undefined) {
      cartes.innerHTML = ''
      $('abo-erreur').hidden = false
      return
    }
    if (lu.beta === true) {
      cartes.innerHTML = ''
      $('abo-beta').hidden = false
      return
    }
    if (!Array.isArray(lu.abonnements)) {
      cartes.innerHTML = ''
      $('abo-erreur').hidden = false
      return
    }
    const parModule = {}
    for (const s of lu.abonnements) parModule[s.module] = s
    cartes.innerHTML = MODULES.map(m => carte(m, parModule[m.id])).join('')
  }

  async function charger () {
    if (consultationSeule) {
      $('abo-chargement').hidden = true
      $('abo-beta').hidden = true
      $('abo-erreur').hidden = true
      $('abo-sous-titre').hidden = true
      $('abo-cartes').innerHTML = ''
      $('abo-application').hidden = false
      return
    }
    $('abo-sous-titre').hidden = false
    $('abo-chargement').hidden = false
    let r
    try { r = await o.appeler('/api/ecran/abonnement') } catch (e) { r = { ok: false } }
    $('abo-chargement').hidden = true
    rendre(r.ok ? r.data : null)
  }

  // ── Les gestes, sur les cartes (délégation : elles sont redessinées) ──────
  $('abo-cartes').addEventListener('click', (ev) => {
    if (consultationSeule) return
    const b = ev.target.closest('[data-geste]')
    if (!b || b.disabled) return
    const m = MODULES.find(x => x.id === b.dataset.module)
    if (!m) return
    if (b.dataset.geste === 'demarrer') ouvrirFenetre(m)
    else if (b.dataset.geste === 'annuler') annuler(m, b)
    else if (b.dataset.geste === 'portail') portail(b)
  })

  // ── « Combien de … ? » ────────────────────────────────────────────────────
  function ouvrirFenetre (m) {
    if (enCours) return
    module = m
    const unite = t('reglages.abo_unite_' + m.unite)
    $('abo-q-titre').textContent = t('reglages.abo_combien', { unite })
    $('abo-q-desc').textContent = m.aide ? t('reglages.abo_aide_' + m.aide) : t('reglages.abo_aide_defaut', { unite })
    $('abo-q-nombre').value = '1'
    $('abo-q-confirmer').disabled = false
    $('abo-q-confirmer').textContent = t('reglages.abo_q_confirmer')
    $('abo-fenetre').classList.add('open')
    $('abo-q-nombre').focus()
  }
  function fermerFenetre () {
    if (enCours) return false
    $('abo-fenetre').classList.remove('open')
    module = null
    return true
  }
  // Revenir de Stripe par le bouton « précédent » peut rendre la page telle
  // qu'elle était partie (cache de navigation) : la fenêtre redevient libre.
  window.addEventListener('pageshow', (e) => {
    if (!e.persisted) return
    enCours = false
    $('abo-q-confirmer').disabled = false
    $('abo-q-confirmer').textContent = t('reglages.abo_q_confirmer')
    fermerFenetre()
  })
  $('abo-q-annuler').onclick = fermerFenetre
  $('abo-fenetre').addEventListener('click', (e) => { if (e.target === $('abo-fenetre')) fermerFenetre() })
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && $('abo-fenetre').classList.contains('open')) fermerFenetre()
  })

  $('abo-q-confirmer').onclick = async () => {
    if (!module || enCours) return
    const m = module
    const quantity = quantiteBornee($('abo-q-nombre').value)
    const btn = $('abo-q-confirmer')
    enCours = true
    btn.disabled = true
    btn.textContent = t('reglages.abo_redirection')
    let erreur = null
    try {
      const r = await o.appeler('/api/stripe?action=create_checkout', { method: 'POST', corps: { action: 'create_checkout', module: m.id, quantity } })
      if (r.ok && r.data && r.data.url) {
        // Le bouton RESTE bloqué : la page part vers Stripe.
        o.aller(r.data.url)
        return
      }
      erreur = messageDeRefus(r, 'reglages.abo_err_paiement', t)
    } catch (e) {
      erreur = t('reglages.abo_err_reseau')
    }
    // Seul un échec rend la main.
    enCours = false
    btn.disabled = false
    btn.textContent = t('reglages.abo_q_confirmer')
    retour(erreur, 'err')
    fermerFenetre()
  }

  async function annuler (m, b) {
    if (!o.confirmer(t('reglages.abo_confirm_annuler'))) return
    b.disabled = true
    try {
      const r = await o.appeler('/api/stripe?action=cancel_subscription', { method: 'POST', corps: { action: 'cancel_subscription', module: m.id } })
      if (!r.ok) { retour(messageDeRefus(r, 'reglages.abo_erreur', t), 'err'); return }
      retour(t('reglages.abo_annule_ok'))
      await charger()
    } catch (e) {
      retour(t('reglages.abo_err_reseau'), 'err')
    } finally { b.disabled = false }
  }

  async function portail (b) {
    b.disabled = true
    try {
      const r = await o.appeler('/api/stripe?action=portal', { method: 'POST', corps: { action: 'portal' } })
      if (!r.ok || !r.data || !r.data.url) { retour(messageDeRefus(r, 'reglages.abo_err_portail', t), 'err'); return }
      o.aller(r.data.url)
    } catch (e) {
      retour(t('reglages.abo_err_reseau'), 'err')
    } finally { b.disabled = false }
  }

  // `fermerFenetre` pour la page (le retour du téléphone vers la liste) : elle
  // ne ferme pas une fenêtre dont la demande est en vol.
  return { charger, retour, fermerFenetre }
}
