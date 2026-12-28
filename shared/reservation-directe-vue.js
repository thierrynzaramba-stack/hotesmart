// shared/reservation-directe-vue.js — l'écran « Réservation directe » en V5
// (spec-pages-v5.md §3 ; lot 1 du passage des pages en V5, décisions de
// Thierry du 13 décembre 2026).
//
// Ce module porte TOUT ce que l'ancienne page faisait, sans en retirer une
// ligne (inventaire §3.2) : par logement, ses conditions d'annulation et ses
// liens de vente (créer, renommer, changer le coefficient, copier, aperçu,
// révoquer), et le motif en clair quand un logement ne peut pas vendre.
//
// ⚠ AUCUN TEXTE EN DUR : tout passe par `t` (shared/i18n). Le test DOM le
// tient (tests/reservation-directe-vue.test.js).
// ⚠ AUCUN CACHE : des liens de VENTE (spec §3.3, point 3). Un lien révoqué ne
// doit jamais réapparaître depuis une copie.
//
// Le module n'importe rien : la page lui fournit l'API, la traduction,
// l'échappement et les gestes du navigateur. C'est ce qui permet au test de
// l'exécuter tel quel dans un DOM.

// Les politiques d'annulation, dans l'ordre de l'ancien sélecteur. Leurs
// libellés : `directe.politique_<clé>`.
export const POLITIQUES = ['non_remboursable', 'j14', 'j7', 'flexible_j2']

// ⚠ LES CINQ MOTIFS DE `raisonNonVendable` (lib/moteur-reservation), chacun avec
// sa phrase : `directe.bloquant_<motif>`. « Non vendable » sans motif envoie
// l'hôte chercher au hasard, et un motif sans phrase lui montrerait la chaîne
// technique (constat de la revue de 3ab472d9, garde-fou dans
// tests/moteur-reservation.test.js).
export const BLOQUANTS = ['sans_lien_provider', 'multi_unites_non_supporte', 'sans_ecriture_crs', 'bien_inconnu', 'bien_archive']

// Les refus du serveur qui ont une phrase : `directe.erreur_<code>`.
export const ERREURS = ['coefficient_invalide', 'titulaire_uniquement', 'politique_invalide', 'lien_inconnu', 'bien_requis']

// Un texte traduit avec du **gras** : tout est ÉCHAPPÉ AVANT (même règle que
// `rendreRiche` de shared/reglages-connexions.js), une traduction ne peut pas
// injecter de balise.
export function riche (texte, esc) {
  return esc(texte).replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>')
}

export function phraseBloquant (motif, t) {
  return BLOQUANTS.includes(motif) ? t('directe.bloquant_' + motif) : t('directe.bloquant_autre')
}

export function phraseErreur (code, t) {
  return ERREURS.includes(code) ? t('directe.erreur_' + code) : t('directe.erreur_enregistrement')
}

// Une ligne de lien.
//
// `maxlength="120"` : la même borne que le serveur (api/booking-links.js tronque
// le libellé à 120). Une borne plus courte bloquerait la saisie sur un libellé
// déjà plus long, créé par le script de service (relecture 1, constat 4).
//
// ⚠ `archive` VIENT DU BIEN, PAS DU LIEN (retouche de recette de Thierry,
// 3 novembre 2026). Le lien d'un logement archivé est SUSPENDU : ni Copier ni
// Aperçu — l'adresse répondrait « ce logement n'est plus proposé à la
// réservation » —, mais Révoquer reste, pour fermer l'adresse sans réactiver
// d'abord. ⚠ ON NE RÉVOQUE PAS EN BASE (décision de Thierry) : le lien
// redevient actif à la réactivation du logement. Un lien déjà révoqué reste
// révoqué, archivé ou non.
export function ligneLien (l, archive, { t, esc }) {
  const suspendu = l.active && archive
  const etat = !l.active ? 'revoque' : (suspendu ? 'suspendu' : 'actif')
  const pastille = {
    actif: `<span class="rd-pastille rd-pastille--ok">${esc(t('directe.lien_actif'))}</span>`,
    suspendu: `<span class="rd-pastille">${esc(t('directe.lien_suspendu'))}</span>`,
    revoque: `<span class="rd-pastille">${esc(t('directe.lien_revoque'))}</span>`
  }[etat]
  const off = l.active ? '' : ' disabled'
  const gestes = !l.active ? '' : [
    suspendu ? '' : `<button type="button" class="btn btn--secondary" data-copier="${esc(l.url)}">${esc(t('directe.copier'))}</button>`,
    suspendu ? '' : `<button type="button" class="btn btn--secondary" data-voir="${esc(l.url)}">${esc(t('directe.apercu'))}</button>`,
    `<button type="button" class="btn btn--secondary" data-revoquer="${esc(l.id)}">${esc(t('directe.revoquer'))}</button>`
  ].join('')
  return `<li class="rd-lien rd-lien--${etat}" data-lien="${esc(l.id)}">
    <div class="rd-lien__etat">${pastille}</div>
    <label class="rd-champ"><span class="caption">${esc(t('directe.site'))}</span>
      <input class="rd-input" value="${esc(l.label)}" data-champ="label" data-id="${esc(l.id)}" maxlength="120"${off}></label>
    <label class="rd-champ rd-champ--coef"><span class="caption">${esc(t('directe.prix'))}</span>
      <span class="rd-coef"><input class="rd-input" type="number" inputmode="numeric" min="1" max="1000" value="${esc(l.coefficient)}" data-champ="coefficient" data-id="${esc(l.id)}"${off}><span>%</span></span></label>
    <div class="rd-lien__url"><span class="caption">${esc(t('directe.adresse'))}</span>
      <span class="rd-url">${l.active ? esc(l.url) : '—'}</span></div>
    <div class="rd-gestes">${gestes}</div>
  </li>`
}

function pastilleBien (b, actifs, { t, esc }) {
  if (b.bloquant) return `<span class="rd-pastille rd-pastille--danger">${esc(t('directe.ne_vend_pas'))}</span>`
  if (!actifs) return `<span class="rd-pastille">${esc(t('directe.aucun_lien_actif'))}</span>`
  return `<span class="rd-pastille rd-pastille--ok">${esc(t('directe.liens_actifs', { n: actifs }))}</span>`
}

export function carteBien (b, o) {
  const { t, esc } = o
  const actifs = b.liens.filter(l => l.active).length
  const archive = b.bloquant === 'bien_archive'
  const prix = b.prix_de_base
    ? t('directe.prix_nuit', { prix: b.prix_de_base, devise: b.devise })
    : t('directe.sans_prix')
  const politiques = POLITIQUES.map(k =>
    `<option value="${k}"${b.politique === k ? ' selected' : ''}>${esc(t('directe.politique_' + k))}</option>`).join('')
  const creer = b.bloquant
    ? `<p class="caption muted">${esc(t(archive ? 'directe.creer_archive' : 'directe.creer_bloque'))}</p>`
    : `<div class="rd-creer">
        <label class="rd-champ"><span class="caption">${esc(t('directe.site'))}</span>
          <input class="rd-input" data-neuf-label="${esc(b.id)}" maxlength="120" placeholder="${esc(t('directe.site_exemple'))}"></label>
        <label class="rd-champ rd-champ--coef"><span class="caption">${esc(t('directe.coefficient'))}</span>
          <span class="rd-coef"><input class="rd-input" type="number" inputmode="numeric" min="1" max="1000" value="100" data-neuf-coef="${esc(b.id)}"><span>%</span></span></label>
        <button type="button" class="btn btn--primary" data-creer="${esc(b.id)}">${esc(t('directe.creer'))}</button>
      </div>`
  return `<section class="card rd-bien" data-bien="${esc(b.id)}">
    <div class="rd-tete">
      <div class="rd-tete__nom">
        <h2 class="h2 rd-nom">${esc(b.nom)}</h2>
        <p class="caption muted">${esc(prix)} · ${esc(t('directe.capacite', { n: b.capacite == null ? '—' : b.capacite }))}</p>
      </div>
      ${pastilleBien(b, actifs, o)}
    </div>
    ${b.bloquant ? `<p class="rd-bloquant" role="note">${esc(phraseBloquant(b.bloquant, t))}</p>` : ''}
    <div class="rd-section">
      <h3 class="rd-titre">${esc(t('directe.conditions'))}</h3>
      <select class="rd-input rd-select" data-politique="${esc(b.id)}" aria-label="${esc(t('directe.conditions'))}">${politiques}</select>
      <p class="caption muted">${riche(t('directe.conditions_aide'), esc)}</p>
    </div>
    <div class="rd-section">
      <h3 class="rd-titre">${esc(t('directe.liens'))}</h3>
      ${b.liens.length
        ? `<ul class="rd-liens">${b.liens.map(l => ligneLien(l, archive, o)).join('')}</ul>`
        : `<p class="caption muted">${esc(t('directe.aucun_lien'))}</p>`}
      ${creer}
      <p class="caption muted">${riche(t('directe.coefficient_aide'), esc)}</p>
    </div>
  </section>`
}

/**
 * Monte l'écran dans `racine` et le relit à la demande.
 * @param {object} o
 * @param {{ lister: Function, envoyer: Function }} o.api
 *   `lister()` → { biens } ; `envoyer(methode, bien, corps)` → réponse JSON,
 *   LÈVE sur un refus avec `code` (le motif du serveur).
 * @param {Function} o.t / o.esc
 * @param {Function} [o.copier] (texte) → Promise
 * @param {Function} [o.ouvrir] (url)
 * @param {Function} [o.confirmer] (texte) → booléen
 */
export function monter (o) {
  const { racine, api, t, esc } = o
  const copier = o.copier || ((x) => navigator.clipboard.writeText(x))
  const ouvrir = o.ouvrir || ((u) => window.open(u, '_blank', 'noopener'))
  const confirmer = o.confirmer || ((x) => window.confirm(x))
  const zone = racine.querySelector('[data-bind="biens"]')
  const etat = racine.querySelector('[data-bind="etat"]')
  const msg = racine.querySelector('[data-bind="message"]')

  function message (texte, sorte = 'ok') {
    msg.textContent = texte
    msg.className = 'rd-message rd-message--' + sorte
    msg.hidden = false
  }

  function rendre (d) {
    const biens = (d && Array.isArray(d.biens)) ? d.biens : []
    // ⚠ UN COMPTE SANS LOGEMENT N'EST PAS UNE PAGE BLANCHE (constat de revue).
    if (!biens.length) {
      etat.textContent = t('directe.aucun_logement')
      etat.hidden = false
      zone.innerHTML = ''
      return
    }
    etat.hidden = true
    zone.innerHTML = biens.map(b => carteBien(b, { t, esc })).join('')
  }

  async function charger () {
    try {
      rendre(await api.lister())
    } catch (e) {
      // ⚠ L'ÉCHEC D'UNE RELECTURE SE VOIT : l'hôte ne lit jamais « enregistré »
      // au-dessus d'une liste périmée (constat de revue).
      etat.textContent = t('directe.erreur_lecture')
      etat.hidden = false
    }
  }

  const bienDe = (el) => el.closest('[data-bien]').dataset.bien

  async function envoyer (methode, bien, corps, succes, recharger = true) {
    let d
    try {
      d = await api.envoyer(methode, bien, corps)
    } catch (e) {
      // ⚠ L'ÉCRAN NE RESTE JAMAIS SUR UNE VALEUR REFUSÉE (constat de revue) : la
      // liste est relue, le sélecteur revient à ce que la base vend vraiment.
      message(phraseErreur(e && e.code, t), 'ko')
      await charger()
      return
    }
    // Un lien créé sur un logement qui ne vend pas : on le dit tout de suite,
    // plutôt que de laisser l'hôte coller une adresse morte.
    if (d && d.bloquant) {
      message(t(succes) + ' ' + t(d.bloquant === 'bien_archive' ? 'directe.attention_archive' : 'directe.attention_bloque'), 'ko')
    } else {
      message(t(succes))
    }
    if (recharger) await charger()
  }

  racine.addEventListener('click', async (ev) => {
    const b = ev.target.closest('button')
    if (!b || !racine.contains(b)) return
    if (b.dataset.copier) {
      try { await copier(b.dataset.copier); message(t('directe.copie')) } catch (e) { message(t('directe.copie_impossible'), 'ko') }
      return
    }
    if (b.dataset.voir) { ouvrir(b.dataset.voir); return }
    if (b.hasAttribute('data-sources-afficher')) { await afficherSources(); return }
    if (b.dataset.revoquer) {
      if (!confirmer(t('directe.confirmer_revoquer'))) return
      await envoyer('PATCH', bienDe(b), { id: b.dataset.revoquer, active: false }, 'directe.revoque')
      return
    }
    if (b.dataset.creer) {
      const id = b.dataset.creer
      const label = racine.querySelector(`[data-neuf-label="${CSS_ID(id)}"]`)
      const coef = racine.querySelector(`[data-neuf-coef="${CSS_ID(id)}"]`)
      await envoyer('POST', id, { label: label ? label.value : '', coefficient: coef ? coef.value : '100' }, 'directe.cree')
    }
  })

  // ─── Ventes par source (lot du 27 decembre 2026) ───────────────────────────
  // Sur un geste seulement. Les montants sont en centimes, affiches au centime
  // pres dans la devise de la ligne. Le libelle du canal vient du serveur.
  const zoneSources = racine.querySelector('[data-bind="sources-resultat"]')
  async function afficherSources () {
    if (!zoneSources || !api.sources) return
    const choix = (racine.querySelector('[data-sources-periode]') || {}).value || '90'
    const { debut, fin } = periodeDe(choix, new Date())
    zoneSources.textContent = t('common.loading')
    let d
    try { d = await api.sources(debut, fin) } catch (e) {
      zoneSources.textContent = t('directe.sources_erreur')
      return
    }
    zoneSources.innerHTML = tableauSources(d && d.lignes, { t, esc })
  }

  racine.addEventListener('change', async (ev) => {
    const el = ev.target
    if (el.dataset.politique) {
      await envoyer('POST', el.dataset.politique, { action: 'politique', politique: el.value }, 'directe.conditions_enregistrees')
      return
    }
    // ⚠ UNE MODIFICATION DE CHAMP NE REPEINT PAS LA PAGE (constat de revue) :
    // l'étiquette qu'on tapait sur un AUTRE logement disparaissait, et le
    // focus sautait en pleine frappe. La valeur affichée est déjà celle saisie.
    if (el.dataset.champ && el.dataset.id) {
      await envoyer('PATCH', bienDe(el), { id: el.dataset.id, [el.dataset.champ]: el.value }, 'directe.modifie', false)
    }
  })

  return { charger, pret: charger() }
}

// La periode choisie, en jours calendaires locaux, bornes incluses.
export function periodeDe (choix, maintenant) {
  const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
  const fin = new Date(maintenant.getFullYear(), maintenant.getMonth(), maintenant.getDate())
  let debut
  if (choix === 'annee') debut = new Date(fin.getFullYear(), 0, 1)
  else {
    const n = [30, 90, 365].includes(Number(choix)) ? Number(choix) : 90
    debut = new Date(fin); debut.setDate(debut.getDate() - (n - 1))
  }
  return { debut: iso(debut), fin: iso(fin) }
}

// Le tableau : canal (et campagne), reservations, cartes cadeaux, total.
export function tableauSources (lignes, { t, esc }) {
  const l = Array.isArray(lignes) ? lignes : []
  if (!l.length) return `<p class="muted">${esc(t('directe.sources_vide'))}</p>`
  const argent = (c, dev) => {
    try { return new Intl.NumberFormat(document.documentElement.lang || 'fr', { style: 'currency', currency: dev || 'EUR' }).format((Number(c) || 0) / 100) } catch { return ((Number(c) || 0) / 100).toFixed(2) + ' ' + (dev || 'EUR') }
  }
  const rangs = l.map(r => `<tr>
      <th scope="row">${esc(r.canal)}${r.campagne ? ` <span class="muted">(${esc(r.campagne)})</span>` : ''}</th>
      <td>${esc(String(r.reservations || 0))}</td><td>${esc(argent(r.reservations_cents, r.devise))}</td>
      <td>${esc(String(r.cartes || 0))}</td><td>${esc(argent(r.cartes_cents, r.devise))}</td>
      <td><strong>${esc(argent((r.reservations_cents || 0) + (r.cartes_cents || 0), r.devise))}</strong></td>
    </tr>`).join('')
  return `<div class="rd-sources__table"><table>
    <thead><tr><th scope="col">${esc(t('directe.sources_canal'))}</th>
      <th scope="col">${esc(t('directe.sources_resas'))}</th><th scope="col">${esc(t('directe.sources_montant'))}</th>
      <th scope="col">${esc(t('directe.sources_cartes'))}</th><th scope="col">${esc(t('directe.sources_montant'))}</th>
      <th scope="col">${esc(t('directe.sources_total'))}</th></tr></thead>
    <tbody>${rangs}</tbody></table></div>
    <p class="muted rd-sources__note">${esc(t('directe.sources_note'))}</p>`
}

// Les identifiants sont des UUID : rien à échapper dans un sélecteur
// d'attribut entre guillemets, sauf un guillemet qu'un UUID ne porte jamais.
function CSS_ID (id) { return String(id).replace(/["\\]/g, '') }
