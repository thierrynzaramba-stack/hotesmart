// shared/reglages-connexions.js — LA RUBRIQUE « CONNEXIONS » DES RÉGLAGES V5.
// Spec : docs/specs/spec-reglages-v5.md §11 (étape 2a).
//
// Elle reprend, sans en rien perdre, ce que faisaient cinq écrans : la carte
// Beds24 et la carte Brevo de `/connexions`, la clé Seam d'`/apps/serrures`,
// l'historique d'`/apps/sms` (en lecture, Q2 bis) et la connexion Stripe
// d'`/apps/reservation-directe/paiements` (Q3). Le gabarit vit dans
// `pages/settings.html` ; ce module en tient les gestes.
//
// ⚠ AUCUN IMPORT : tout ce qu'il utilise lui est passé (`monterConnexions`).
// Le banc de la page (tests/outils/banc-reglages.js) l'exécute pour de vrai.
//
// ⚠ UN SEUL APPEL À L'OUVERTURE (spec §11.2) : `/api/ecran/connexions`. La
// liste des expéditeurs Brevo vient APRÈS, et seulement si Brevo est
// configuré — c'est un appel à Brevo lui-même, lent.
//
// ⚠ AUCUNE CLÉ NE REVIENT À L'ÉCRAN. Les champs de clé sont vidés dès que le
// serveur l'a acceptée, et une clé enregistrée s'affiche masquée.

const ECHAPPER = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }
export const esc = (v) => String(v == null ? '' : v).replace(/[&<>"']/g, c => ECHAPPER[c])

// ─── Le texte riche d'une explication ───────────────────────────────────────
// Une traduction peut porter trois marques, et RIEN d'autre :
//   **gras**        → <b>
//   `code`          → <code>
//   [libellé](nom)  → un lien vers l'adresse `liens[nom]`, fournie par la PAGE.
// ⚠ L'ADRESSE N'EST JAMAIS DANS LA TRADUCTION : le traducteur traduit le
// libellé, la page porte l'URL. Une marque dont le nom n'est pas fourni reste
// du texte. Et tout est ÉCHAPPÉ AVANT : une traduction — ou une valeur venue du
// serveur et interpolée dedans — ne peut pas injecter de balise.
// (Même règle que `rendreRiche` de la branche `integration-v5-lot-1`, jamais
// mergée : à réunir si elle l'est un jour.)
export function rendreRiche (texte, liens = {}) {
  let h = esc(texte)
  h = h.replace(/\[([^\]]+)\]\((\w+)\)/g, (m, libelle, nom) => {
    const url = liens[nom]
    if (!url) return libelle
    const interne = url.startsWith('/')
    return `<a href="${esc(url)}"${interne ? '' : ' target="_blank" rel="noopener noreferrer"'}>${libelle}</a>`
  })
  h = h.replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>')
  h = h.replace(/`([^`]+)`/g, '<code>$1</code>')
  return h
}

// Les éléments `[data-riche="clé"]` de `racine` ; leurs liens sont posés sur
// l'élément : `data-lien-<nom>="https://…"`.
export function appliquerRiches (racine, t) {
  for (const el of racine.querySelectorAll('[data-riche]')) {
    const liens = {}
    for (const a of el.attributes) {
      if (a.name.startsWith('data-lien-')) liens[a.name.slice('data-lien-'.length)] = a.value
    }
    el.innerHTML = rendreRiche(t(el.getAttribute('data-riche')), liens)
  }
}

const MASQUE = '••••••••••••••••••••'

/**
 * @param o.$         (id) → élément
 * @param o.t         la traduction
 * @param o.appeler   (chemin, { method, corps }) → { ok, status, data } — avec la session
 * @param o.confirmer (texte) → booléen
 * @param o.dateHeure (iso) → texte de date et d'heure dans la langue de l'écran
 * @param o.message   (texte, type) → le message de la page (lecture impossible)
 */
export function monterConnexions (o) {
  const { $, t, appeler, confirmer, dateHeure } = o
  let lu = null              // la dernière réponse de l'écran
  // L'adresse d'expédition ENREGISTRÉE, telle que le serveur la connaît : la
  // liste des expéditeurs la présélectionne. Relue à l'ouverture, mise à jour
  // après « Enregistrer » (relecture 1, constat 2).
  let expediteurEnregistre = null
  let brevoConfigure = false
  // Le numéro de la dernière demande d'historique : une réponse plus ancienne,
  // arrivée après, ne l'écrase pas (relecture 1, constat 3).
  let demandeHistorique = 0

  // ── L'état d'un service : TOUJOURS un mot, la couleur n'est qu'un renfort ──
  function etat (id, type, texte) {
    const el = $('st-' + id)
    el.textContent = texte
    el.className = 'rgl-pastille' + (type ? ' rgl-pastille--' + type : '')
  }

  // ── Le retour d'un geste, dans sa carte ──
  function retour (id, texte, type = 'ok') {
    const el = $('msg-' + id)
    el.textContent = texte || ''
    el.className = 'rgl-msg rgl-msg--' + (type === 'ok' ? 'ok' : type === 'info' ? 'info' : 'err')
    el.hidden = !texte
  }

  function occupe (bouton, cle) {
    const avant = bouton.textContent
    bouton.disabled = true
    if (cle) bouton.textContent = t(cle)
    return () => { bouton.disabled = false; bouton.textContent = avant }
  }

  // ── Le chargement : UN appel ──
  async function charger () {
    for (const id of ['beds24', 'brevo', 'seam', 'stripe']) etat(id, null, t('reglages.cx_verification'))
    // ⚠ UN RÉSEAU COUPÉ SUIT LE MÊME CHEMIN QU'UN REFUS : sans ça, les quatre
    // pastilles restaient sur « Vérification… » (relecture 1, constat 5).
    let r
    try { r = await appeler('/api/ecran/connexions') } catch (e) { r = { ok: false } }
    demandeHistorique++
    // Une lecture impossible rend chaque carte « État indisponible » — jamais
    // « Non configuré », qui serait un fait faux.
    if (!r.ok) o.message(t('reglages.err_lecture'))
    lu = (r.ok && r.data) || { beds24: null, brevo: null, seam: null, stripe: null, sms: null, logements: null }
    // L'écran relu rend l'historique de TOUS les logements : le filtre revient
    // donc à « Tous », sinon il afficherait un logement que la liste ne suit
    // plus (relecture 1, constat 3).
    $('sms-filtre').value = ''
    rendreBeds24(lu.beds24)
    rendreBrevo(lu.brevo)
    rendreSeam(lu.seam)
    rendreStripe(lu.stripe)
    rendreHistorique(lu.sms, lu.logements)
    // Après le premier affichage, et seulement si une clé Brevo existe.
    expediteurEnregistre = (lu.brevo && lu.brevo.senderEmail) || null
    if (lu.brevo && lu.brevo.configured) chargerExpediteurs()
    else $('bloc-expediteur').hidden = true
  }

  // ═══ Beds24 ═══
  function rendreBeds24 (b) {
    const info = $('info-beds24')
    if (!b) { etat('beds24', 'off', t('reglages.cx_indisponible')); info.hidden = true; return }
    etat('beds24', b.connected ? 'ok' : 'off', t(b.connected ? 'reglages.cx_connecte' : 'reglages.cx_non_connecte'))
    info.hidden = !b.connected
    if (b.connected) info.textContent = t(b.hasRefresh ? 'reglages.cx_beds24_refresh' : 'reglages.cx_beds24_sans_refresh')
  }

  async function relireBeds24 () {
    const r = await appeler('/api/beds24-setup', { method: 'POST', corps: { action: 'status' } })
    if (r.ok) rendreBeds24(r.data)
  }

  $('btn-connect-beds24').onclick = async () => {
    const code = $('invite-code').value.trim()
    if (!code) return retour('beds24', t('reglages.cx_beds24_vide'), 'err')
    const rendre = occupe($('btn-connect-beds24'), 'reglages.cx_connexion')
    try {
      const r = await appeler('/api/beds24-setup', { method: 'POST', corps: { action: 'setup', inviteCode: code } })
      if (r.data && r.data.success) {
        $('invite-code').value = ''
        retour('beds24', t('reglages.cx_beds24_ok'))
        await relireBeds24()
      } else retour('beds24', (r.data && r.data.error) || t('reglages.cx_err_generique'), 'err')
    } catch (e) { retour('beds24', e.message, 'err') } finally { rendre() }
  }

  $('btn-refresh-beds24').onclick = async () => {
    const rendre = occupe($('btn-refresh-beds24'), 'reglages.cx_renouvellement')
    try {
      const r = await appeler('/api/beds24-setup', { method: 'POST', corps: { action: 'refresh' } })
      if (r.data && r.data.success) {
        retour('beds24', t('reglages.cx_beds24_renouvele', { h: Math.round((r.data.expiresIn || 0) / 3600) }))
        await relireBeds24()
      } else retour('beds24', (r.data && r.data.error) || t('reglages.cx_err_generique'), 'err')
    } catch (e) { retour('beds24', e.message, 'err') } finally { rendre() }
  }

  // ═══ Brevo ═══
  // ⚠ SANS CLÉ, PAS DE BASCULE : le serveur accepte d'« activer » l'envoi SMS
  // sans clé, et l'écran affichait alors « Connecté » et « SMS activé »
  // (relecture 1, constat 4 ; défaut de l'ancienne page). Même chose quand
  // l'état est illisible : on ne bascule pas ce qu'on ne connaît pas.
  function basculeBrevo () { $('brevo-enabled').disabled = !brevoConfigure }

  function rendreBrevo (b) {
    brevoConfigure = !!(b && b.configured)
    basculeBrevo()
    if (!b) { etat('brevo', 'off', t('reglages.cx_indisponible')); $('bloc-expediteur').hidden = true; return }
    $('brevo-enabled').classList.toggle('is-on', !!b.enabled)
    $('brevo-enabled').setAttribute('aria-checked', b.enabled ? 'true' : 'false')
    if (b.configured) {
      $('brevo-key').value = MASQUE
      etat('brevo', b.enabled ? 'ok' : 'off', t(b.enabled ? 'reglages.cx_connecte' : 'reglages.cx_brevo_sans_sms'))
    } else {
      $('brevo-key').value = ''
      etat('brevo', 'off', t('reglages.cx_non_configure'))
    }
  }

  $('btn-save-brevo').onclick = async () => {
    const cle = $('brevo-key').value.trim()
    if (!cle || cle.startsWith('•')) return retour('brevo', t('reglages.cx_cle_invalide'), 'err')
    const rendre = occupe($('btn-save-brevo'), 'reglages.enregistrement')
    try {
      const r = await appeler('/api/sms', { method: 'POST', corps: { action: 'saveConfig', apiKey: cle } })
      if (r.data && r.data.success) {
        $('brevo-key').value = MASQUE
        brevoConfigure = true
        basculeBrevo()
        $('brevo-enabled').classList.add('is-on')
        $('brevo-enabled').setAttribute('aria-checked', 'true')
        etat('brevo', 'ok', t('reglages.cx_connecte'))
        retour('brevo', t('reglages.cx_brevo_ok'))
        // La clé venant d'arriver, les expéditeurs deviennent lisibles. ⚠ Avec
        // l'adresse ENREGISTRÉE : `saveConfig` n'y touche pas, et présélectionner
        // la première ligne ferait dire « Par défaut » à l'écran pendant que le
        // serveur garde l'autre (relecture 1, constat 2).
        await chargerExpediteurs()
      } else retour('brevo', (r.data && r.data.error) || t('reglages.cx_err_generique'), 'err')
    } catch (e) { retour('brevo', e.message, 'err') } finally { rendre() }
  }

  // ⚠ LA RÉPONSE EST LUE : un refus remet la bascule où elle était.
  $('brevo-enabled').onclick = async () => {
    const bouton = $('brevo-enabled')
    if (!brevoConfigure) return
    const active = !bouton.classList.contains('is-on')
    bouton.disabled = true
    try {
      const r = await appeler('/api/sms', { method: 'POST', corps: { action: 'toggleConfig', enabled: active } })
      if (!(r.data && r.data.success)) throw new Error((r.data && r.data.error) || t('reglages.cx_err_generique'))
      bouton.classList.toggle('is-on', active)
      bouton.setAttribute('aria-checked', active ? 'true' : 'false')
      etat('brevo', active ? 'ok' : 'off', t(active ? 'reglages.cx_connecte' : 'reglages.cx_brevo_envoi_off'))
      retour('brevo', t(active ? 'reglages.cx_sms_on' : 'reglages.cx_sms_off'))
    } catch (e) { retour('brevo', e.message, 'err') } finally { basculeBrevo() }
  }

  // ── L'expéditeur des e-mails voyageur ──
  // La liste vient de Brevo, jamais d'une saisie. Le serveur la revérifie avant
  // d'enregistrer : se fier au menu affiché reviendrait à accepter n'importe
  // quelle adresse postée à la main.
  function aideExpediteur (texte, riche) {
    const aide = $('sender-aide')
    if (riche) aide.innerHTML = rendreRiche(texte)
    else aide.textContent = texte
  }

  async function chargerExpediteurs () {
    const choisi = expediteurEnregistre
    const sel = $('brevo-sender')
    const bloc = $('bloc-expediteur')
    try {
      const r = await appeler('/api/sms?action=senders')
      const d = r.data || {}
      if (!d.configured) { bloc.hidden = true; return }
      bloc.hidden = false
      const option = (valeur, texte) => { const x = document.createElement('option'); x.value = valeur; x.textContent = texte; return x }
      if (d.error) {
        sel.replaceChildren(option('', '—'))
        sel.disabled = true
        aideExpediteur(t('reglages.cx_exp_erreur_brevo', { erreur: d.error }))
        return
      }
      const liste = Array.isArray(d.senders) ? d.senders : []
      if (!liste.length) {
        sel.replaceChildren(option('', t('reglages.cx_exp_aucun_option')))
        sel.disabled = true
        aideExpediteur(t('reglages.cx_exp_aucun'))
        return
      }
      sel.disabled = false
      sel.replaceChildren(...liste.map(x => option(x.email, t('reglages.cx_exp_option', { nom: x.name, email: x.email }))))
      if (choisi && liste.some(x => x.email === choisi)) {
        sel.value = choisi
        aideExpediteur('')
      } else if (choisi) {
        // ⚠ L'ÉCRAN NE DOIT PAS AFFIRMER LE CONTRAIRE DU SERVEUR : l'adresse
        // enregistrée n'est plus vérifiée chez Brevo, et le serveur continue de
        // l'utiliser telle quelle — PLUS AUCUN e-mail ne part.
        aideExpediteur(t('reglages.cx_exp_plus_verifie', { email: choisi }), true)
      } else {
        // Rien de choisi : on annonce le défaut au lieu de laisser croire à une
        // sélection. C'est bien cette adresse-là qui partira.
        aideExpediteur(t('reglages.cx_exp_defaut', { nom: liste[0].name, email: liste[0].email }))
      }
    } catch (e) {
      bloc.hidden = false
      aideExpediteur(t('reglages.cx_exp_illisible', { erreur: e.message }))
    }
  }

  $('btn-save-sender').onclick = async () => {
    const email = $('brevo-sender').value
    if (!email) return retour('brevo', t('reglages.cx_exp_choisir'), 'err')
    const rendre = occupe($('btn-save-sender'), 'reglages.enregistrement')
    try {
      const r = await appeler('/api/sms', { method: 'POST', corps: { action: 'saveSender', email } })
      if (r.data && r.data.success) {
        expediteurEnregistre = email
        aideExpediteur('')
        retour('brevo', t('reglages.cx_exp_ok'))
      } else retour('brevo', (r.data && r.data.error) || t('reglages.cx_err_generique'), 'err')
    } catch (e) { retour('brevo', e.message, 'err') } finally { rendre() }
  }

  // ── Derniers SMS envoyés (Q2 bis), en lecture ──
  // ⚠ TOUT EST ÉCHAPPÉ : l'ancienne page injectait le message tel quel.
  function nomLogement (ref, logements) {
    const l = (logements || []).find(x => String(x.ref) === String(ref))
    return l ? l.nom : ''
  }

  function rendreHistorique (sms, logements) {
    const filtre = $('sms-filtre')
    if (logements && !filtre.dataset.rempli) {
      const tous = document.createElement('option')
      tous.value = ''
      tous.textContent = t('reglages.cx_hist_tous')
      filtre.replaceChildren(tous, ...logements.map(l => {
        const x = document.createElement('option'); x.value = l.ref; x.textContent = l.nom || l.ref; return x
      }))
      filtre.dataset.rempli = '1'
    }
    const liste = $('sms-liste')
    if (!Array.isArray(sms)) {
      $('sms-total').textContent = '—'; $('sms-ok').textContent = '—'; $('sms-err').textContent = '—'
      liste.innerHTML = `<p class="rgl-sous">${esc(t('reglages.cx_hist_erreur'))}</p>`
      return
    }
    const erreurs = sms.filter(l => l.status === 'error').length
    $('sms-total').textContent = String(sms.length)
    $('sms-ok').textContent = String(sms.length - erreurs)
    $('sms-err').textContent = String(erreurs)
    if (!sms.length) { liste.innerHTML = `<p class="rgl-sous">${esc(t('reglages.cx_hist_aucun'))}</p>`; return }
    liste.innerHTML = sms.map(l => {
      const enErreur = l.status === 'error'
      const nom = l.property_id ? nomLogement(l.property_id, logements) : ''
      return `<div class="rgl-sms">
        <div class="rgl-sms__tete"><span class="rgl-sms__num">${esc(l.to_number)}</span><span class="rgl-sous">${esc(l.created_at ? dateHeure(l.created_at) : '')}</span></div>
        <div class="rgl-sms__texte">${esc(l.message)}</div>
        <div class="rgl-sms__pied"><span class="rgl-pastille rgl-pastille--${enErreur ? 'off' : 'ok'}">${esc(t(enErreur ? 'reglages.cx_hist_statut_err' : 'reglages.cx_hist_statut_ok'))}</span>${l.context ? `<span class="rgl-pastille">${esc(l.context)}</span>` : ''}${nom ? `<span class="rgl-pastille">${esc(nom)}</span>` : ''}${l.error ? `<span class="rgl-erreur">${esc(l.error)}</span>` : ''}</div>
      </div>`
    }).join('')
  }

  // Le filtre et « Actualiser » relisent l'historique du logement choisi.
  async function relireHistorique () {
    const ref = $('sms-filtre').value
    const n = ++demandeHistorique
    let r
    try { r = await appeler('/api/sms?action=logs' + (ref ? '&property_id=' + encodeURIComponent(ref) : '')) } catch (e) { r = { ok: false } }
    if (n !== demandeHistorique) return
    rendreHistorique(r.ok ? (r.data && r.data.logs) || [] : null, lu && lu.logements)
  }
  $('sms-filtre').onchange = relireHistorique
  $('btn-sms-actualiser').onclick = relireHistorique

  // ═══ Seam ═══
  function rendreSeam (s) {
    if (!s) { etat('seam', 'off', t('reglages.cx_indisponible')); return }
    $('seam-enabled').classList.toggle('is-on', s.configured && s.enabled)
    $('seam-enabled').setAttribute('aria-checked', s.configured && s.enabled ? 'true' : 'false')
    $('seam-key').value = s.configured ? MASQUE : ''
    if (!s.configured) etat('seam', 'off', t('reglages.cx_non_connecte'))
    else etat('seam', s.enabled ? 'ok' : 'off', t(s.enabled ? 'reglages.cx_connecte' : 'reglages.cx_seam_off'))
  }

  $('btn-save-seam').onclick = async () => {
    const cle = $('seam-key').value.trim()
    if (!cle || cle.startsWith('•')) return retour('seam', t('reglages.cx_cle_invalide'), 'err')
    const rendre = occupe($('btn-save-seam'), 'reglages.enregistrement')
    try {
      const r = await appeler('/api/serrures', { method: 'POST', corps: { action: 'saveConfig', apiKey: cle } })
      if (r.data && r.data.success) {
        rendreSeam({ configured: true, enabled: true })
        retour('seam', t('reglages.cx_seam_ok'))
      } else retour('seam', (r.data && r.data.error) || t('reglages.cx_err_generique'), 'err')
    } catch (e) { retour('seam', e.message, 'err') } finally { rendre() }
  }

  // ⚠ LA RÉPONSE EST LUE : sans clé, le serveur refuse la bascule, et l'ancienne
  // page affichait quand même « Serrures activées ».
  $('seam-enabled').onclick = async () => {
    const bouton = $('seam-enabled')
    const active = !bouton.classList.contains('is-on')
    bouton.disabled = true
    try {
      const r = await appeler('/api/serrures', { method: 'POST', corps: { action: 'toggleConfig', enabled: active } })
      if (!r.ok) throw new Error((r.data && r.data.error) || t('reglages.cx_seam_bascule_err'))
      bouton.classList.toggle('is-on', active)
      bouton.setAttribute('aria-checked', active ? 'true' : 'false')
      etat('seam', active ? 'ok' : 'off', t(active ? 'reglages.cx_connecte' : 'reglages.cx_seam_off'))
      retour('seam', t(active ? 'reglages.cx_seam_on_ok' : 'reglages.cx_seam_off_ok'))
    } catch (e) { retour('seam', e.message, 'err') } finally { bouton.disabled = false }
  }

  // ═══ Stripe des réservations directes ═══
  // ⚠ CET ÉCRAN NE RÉAFFICHE JAMAIS UNE CLÉ : l'endpoint ne la rend pas, et il
  // n'existe aucun bouton « afficher ». Seules les clés RESTREINTES (`rk_`)
  // sont acceptées ; le champ refuse une `sk_` avant même l'envoi.
  function pastillesStripe (s) {
    const el = $('st-stripe-plus')
    el.replaceChildren()
    if (!s || !s.connecte) return
    const p = (texte, type) => { const x = document.createElement('span'); x.className = 'rgl-pastille' + (type ? ' rgl-pastille--' + type : ''); x.textContent = texte; return x }
    el.append(p(t(s.mode === 'live' ? 'reglages.cx_stripe_mode_reel' : 'reglages.cx_stripe_mode_test'), s.mode === 'live' ? 'wait' : null))
    if (s.webhook !== 'automatique' && s.webhook !== 'manuel') el.append(p(t('reglages.cx_stripe_webhook_manquant'), 'off'))
    // 4 derniers caractères seulement : la clé ne se réaffiche jamais.
    el.append(p(t('reglages.cx_stripe_cle_fin', { fin: s.last4 || '????' })))
  }

  function rendreStripe (s) {
    if (!s) { etat('stripe', 'off', t('reglages.cx_indisponible')); pastillesStripe(null); return }
    etat('stripe', s.connecte ? 'ok' : 'off', t(s.connecte ? 'reglages.cx_connecte' : 'reglages.cx_non_connecte'))
    pastillesStripe(s)
    $('stripe-connecte').hidden = !s.connecte
    $('stripe-guide').hidden = !!s.connecte
    $('btn-stripe-annuler').hidden = true
    const manuel = s.webhook_manuel
    $('stripe-repli').hidden = !manuel
    if (manuel) {
      $('repli-url').textContent = manuel.url
      $('repli-events').textContent = (manuel.evenements || []).join(', ')
    }
  }

  async function relireStripe () {
    let r
    try { r = await appeler('/api/stripe-hote') } catch (e) { r = { ok: false } }
    if (r.ok) rendreStripe(r.data)
    else { etat('stripe', 'off', t('reglages.cx_indisponible')); pastillesStripe(null) }
  }

  // Validation locale AVANT l'envoi : elle évite d'envoyer une clé qu'on sait
  // refusée. Le serveur refait la vérification — c'est lui qui fait foi.
  $('stripe-cle').oninput = () => {
    const mauvaise = $('stripe-cle').value.trim().startsWith('sk_')
    const aide = $('stripe-aide')
    aide.innerHTML = rendreRiche(t(mauvaise ? 'reglages.cx_stripe_aide_sk' : 'reglages.cx_stripe_aide'))
    aide.classList.toggle('rgl-erreur', mauvaise)
  }

  $('btn-stripe-connecter').onclick = async () => {
    const cle = $('stripe-cle').value.trim()
    if (!cle) return retour('stripe', t('reglages.cx_stripe_vide'), 'err')
    if (cle.startsWith('sk_')) return retour('stripe', t('reglages.cx_stripe_sk'), 'err')
    const bouton = $('btn-stripe-connecter')
    bouton.disabled = true
    retour('stripe', t('reglages.cx_stripe_verification'), 'info')
    try {
      const r = await appeler('/api/stripe-hote', { method: 'POST', corps: { cle } })
      const d = r.data || {}
      if (!r.ok) { retour('stripe', d.message || t('reglages.cx_stripe_refusee'), 'err'); return }
      // ⚠ Le champ est vidé immédiatement : la clé ne reste pas dans le DOM.
      $('stripe-cle').value = ''
      rendreStripe({ ...(d.etat || {}), webhook_manuel: d.webhook_manuel })
      retour('stripe', t(d.webhook_manuel ? 'reglages.cx_stripe_ok_manuel' : 'reglages.cx_stripe_ok_auto'), d.webhook_manuel ? 'info' : 'ok')
    } catch (e) {
      retour('stripe', t('reglages.cx_stripe_impossible'), 'err')
    } finally { bouton.disabled = false }
  }

  $('btn-stripe-remplacer').onclick = () => {
    $('stripe-guide').hidden = false
    $('stripe-connecte').hidden = true
    $('btn-stripe-annuler').hidden = false
    $('stripe-cle').focus()
    retour('stripe', t('reglages.cx_stripe_remplacer_info'), 'info')
  }

  $('btn-stripe-annuler').onclick = async () => {
    $('stripe-cle').value = ''
    retour('stripe', '')
    await relireStripe()
  }

  $('btn-stripe-deconnecter').onclick = async () => {
    if (!confirmer(t('reglages.cx_stripe_confirm_deconnecter'))) return
    try {
      const r = await appeler('/api/stripe-hote', { method: 'DELETE' })
      if (!r.ok) throw new Error()
      retour('stripe', t('reglages.cx_stripe_deconnecte'))
      await relireStripe()
    } catch (e) { retour('stripe', t('reglages.cx_stripe_deconnexion_err'), 'err') }
  }

  $('btn-whsec').onclick = async () => {
    const secret = $('whsec').value.trim()
    if (!secret) return retour('stripe', t('reglages.cx_whsec_vide'), 'err')
    try {
      const r = await appeler('/api/stripe-hote', { method: 'POST', corps: { action: 'webhook_manuel', secret } })
      const d = r.data || {}
      if (!r.ok) { retour('stripe', d.message || t('reglages.cx_whsec_refuse'), 'err'); return }
      $('whsec').value = ''
      retour('stripe', t('reglages.cx_whsec_ok'))
      await relireStripe()
    } catch (e) { retour('stripe', t('reglages.cx_whsec_err'), 'err') }
  }

  return { charger }
}

// ═══ L'assistant de connexion des plateformes (Q6) ═══
// La fiche d'un logement mène ici avec `?bien=<id>`, et la connexion Airbnb y
// revient avec `?airbnb_return=1` quand sa fenêtre a été bloquée. On ouvre
// l'assistant directement, SANS la liste des logements (Q5). Il ne s'ouvre
// qu'avec la liste des biens éligibles, qui seule sait les résoudre.
// ⚠ LE CRITÈRE D'ÉLIGIBILITÉ EST CELUI DE L'ANCIENNE PAGE : la PROPRIÉTÉ CIBLE
// (un bien chez le canal, ou en cours de migration avec sa propriété Channex).
export function eligible (p) {
  return p.provider === 'channex' || p.provider === 'channel' || !!p.migration_target_property_id
}

/**
 * @param o.params     URLSearchParams de l'adresse
 * @param o.appeler    comme pour monterConnexions
 * @param o.charger    () → { openConnexions, bootstrapAirbnbReturn } (chargé à la demande)
 * @param o.retour     (texte) → un message dans la rubrique
 * @param o.t          la traduction
 */
export async function ouvrirAssistantDemande (o) {
  const bien = o.params.get('bien')
  const airbnb = o.params.get('airbnb_return') === '1'
  if (!bien && !airbnb) return 'rien'
  const assistant = await o.charger()
  if (airbnb) {
    // L'assistant résout lui-même le bien PAR LE JETON du retour.
    assistant.bootstrapAirbnbReturn()
    return 'airbnb'
  }
  const r = await o.appeler('/api/channel-property')
  if (!r.ok) { o.retour(o.t('reglages.cx_bien_erreur')); return 'erreur' }
  const props = ((r.data && r.data.properties) || []).filter(eligible)
  const cible = props.find(x => String(x.id) === String(bien))
  // ⚠ UN IDENTIFIANT INCONNU SE DIT : un bien Beds24 sans propriété cible, ou le
  // bien d'un autre compte. Ne rien faire laisserait l'hôte sans un mot.
  if (!cible) { o.retour(o.t('reglages.cx_bien_inconnu')); return 'inconnu' }
  assistant.openConnexions(cible, null)
  return 'ouvert'
}
