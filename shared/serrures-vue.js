// shared/serrures-vue.js — la fenêtre « Codes d'accès » de la fiche d'un
// logement (Réglages V5, étape 3 ; spec-reglages-v5.md §15.2 ; décisions Q1 et
// Q8 à Q11 de Thierry ; docs/kb/codes-acces.md §Codes manuels).
//
// Ce qu'elle reprend de l'ancienne page `/apps/serrures`, serrure par serrure :
// le nom et la marque, l'état (verrouillée ou ouverte, batterie, mode hors
// ligne et ce qu'il implique), la liste des codes (nom, code, dates,
// « Supprimer » — refusé pour un code hors ligne), et « Générer un code »
// (voyageur, début, fin ; défaut : maintenant → dans 7 jours) avec « Copier ».
//
// ⚠ CHARGÉE AU CLIC, ET RIEN N'EST MIS EN CACHE (case performance, points 1 et
// 3) : la fiche n'en paie rien tant qu'on ne l'ouvre pas, et chaque ouverture
// relit Seam. Un code d'accès ouvre la porte : il ne s'affiche jamais depuis
// une copie.
//
// ⚠ LE CLIENT NE PARLE QUE DE LOGEMENT ET DE SERRURE DU CŒUR. Il n'envoie
// jamais un identifiant d'appareil Seam : c'est le serveur qui le déduit, et qui
// vérifie qu'un code appartient bien à cette serrure avant de le supprimer
// (lib/serrures/du-logement.js).
//
// Le module n'importe rien : la page lui fournit l'API, la traduction,
// l'échappement et la confirmation. C'est ce qui permet au test de l'exécuter
// tel quel dans un DOM (tests/serrures-vue.test.js).

export const STYLES = `
  .srr-voile { position: fixed; inset: 0; z-index: 68; background: var(--scrim); }
  .srr-fenetre { position: fixed; z-index: 69; inset-block-start: 50%; inset-inline-start: 50%;
    transform: translate(-50%, -50%); width: min(560px, calc(100vw - 24px)); max-height: min(92vh, 900px);
    display: flex; flex-direction: column; gap: var(--gap-m); padding: 20px; overflow: auto;
    background: var(--surface); border-radius: var(--radius-card); box-shadow: var(--shadow-hover); }
  .srr-tete { display: flex; align-items: flex-start; gap: var(--gap-s); }
  .srr-titre { flex: 1; min-width: 0; margin: 0; overflow-wrap: anywhere; }
  .srr-corps { display: flex; flex-direction: column; gap: var(--gap-m); }
  .srr-corps p { margin: 0; }
  .srr-serrure { display: flex; flex-direction: column; gap: var(--gap-s); padding-top: var(--gap-m); border-top: 1px solid var(--line); }
  .srr-serrure:first-child { padding-top: 0; border-top: 0; }
  .srr-nom { margin: 0; overflow-wrap: anywhere; }
  .srr-etat, .srr-aide { color: var(--muted); }
  .srr-codes { display: flex; flex-direction: column; gap: var(--gap-s); margin: 0; padding: 0; list-style: none; }
  .srr-code { display: flex; align-items: center; justify-content: space-between; gap: var(--gap-s); flex-wrap: wrap;
    padding: 10px 12px; border: 1px solid var(--line); border-radius: var(--radius-card); }
  .srr-code__infos { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
  .srr-code__nom { overflow-wrap: anywhere; }
  .srr-numero { font-variant-numeric: tabular-nums; font-weight: var(--fw-semibold); letter-spacing: 0.04em; }
  .srr-gestes { display: flex; gap: var(--gap-s); flex-wrap: wrap; }
  .srr-gestes .btn, .srr-code .btn { min-height: 44px; }
  .srr-form { display: flex; flex-direction: column; gap: var(--gap-s); }
  .srr-champ { display: flex; flex-direction: column; gap: 6px; }
  .srr-champ label { font-size: var(--fs-caption); font-weight: 600; color: var(--ink); }
  .srr-champ input { width: 100%; box-sizing: border-box; min-height: 44px; padding: 10px 12px;
    border: 1px solid var(--border); border-radius: var(--radius-card); background: var(--surface);
    color: var(--ink); font: inherit; font-size: var(--fs-body); }
  .srr-champ input:focus-visible { outline: 2px solid var(--ink); outline-offset: 1px; border-color: var(--ink); }
  .srr-resultat { display: flex; flex-direction: column; gap: var(--gap-s); padding: 12px; border: 1px solid var(--line); border-radius: var(--radius-card); }
  .srr-resultat .srr-numero { font-size: var(--fs-h2); }
  .srr-erreur { color: var(--danger); }
  .srr-ok { color: var(--ok); }
`

function injecterStyles (doc) {
  if (!doc || doc.getElementById('srr-styles')) return
  const s = doc.createElement('style')
  s.id = 'srr-styles'
  s.textContent = STYLES
  doc.head.appendChild(s)
}

// Un instant au format d'un champ `datetime-local` (heure LOCALE, à la minute).
export function versChampLocal (date) {
  const p = (n) => String(n).padStart(2, '0')
  return `${date.getFullYear()}-${p(date.getMonth() + 1)}-${p(date.getDate())}T${p(date.getHours())}:${p(date.getMinutes())}`
}

// Les valeurs par défaut de l'ancienne page : maintenant → dans 7 jours.
export function plageParDefaut (maintenant = new Date()) {
  const debut = new Date(maintenant.getTime())
  debut.setSeconds(0, 0)
  const fin = new Date(debut.getTime())
  fin.setDate(fin.getDate() + 7)
  return { debut: versChampLocal(debut), fin: versChampLocal(fin) }
}

// Les refus du serveur qui ont une phrase à eux ; le reste dit la panne.
const REFUS_CONNUS = ['dates_invalides', 'fin_avant_debut', 'fin_passee', 'trop_long', 'hors_ligne']

function phraseDuRefus (e, t, repli) {
  const code = e && (e.code || e.message)
  if (REFUS_CONNUS.includes(code)) return t('serrures.refus_' + code)
  if (code === 'seam') return t('serrures.err_seam')
  if (e && e.status === 403) return t('serrures.err_droits')
  return t(repli)
}

function etatHtml (s, t, esc) {
  if (!s.etat) return ''
  const morceaux = []
  if (s.etat.verrouillee != null) morceaux.push(t(s.etat.verrouillee ? 'serrures.verrouillee' : 'serrures.ouverte'))
  if (s.etat.batterie != null) morceaux.push(t('serrures.batterie', { n: s.etat.batterie }))
  morceaux.push(t(s.etat.hors_ligne ? 'serrures.hors_ligne' : 'serrures.connectee'))
  return `<p class="srr-etat caption">${esc(morceaux.join(' · '))}</p>`
    + (s.etat.hors_ligne ? `<p class="srr-aide caption">${esc(t('serrures.aide_hors_ligne'))}</p>` : '')
}

function codesHtml (s, { t, esc, date }) {
  if (s.erreur === 'seam') return `<p class="srr-erreur caption">${esc(t('serrures.err_seam'))}</p>`
  if (s.erreur === 'sans_appareil') return `<p class="srr-erreur caption">${esc(t('serrures.err_sans_appareil'))}</p>`
  const codes = Array.isArray(s.codes) ? s.codes : []
  if (!codes.length) return `<p class="caption muted">${esc(t('serrures.aucun_code'))}</p>`
  return `<ul class="srr-codes">${codes.map(c => {
    const dates = c.debut && c.fin ? t('serrures.du_au', { debut: date(c.debut), fin: date(c.fin) }) : ''
    // ⚠ UN CODE HORS LIGNE NE SE SUPPRIME PAS (Seam le refuse) : pas de bouton,
    // plutôt qu'un bouton qui échoue — l'aide de la serrure dit pourquoi.
    const supprimer = (c.hors_ligne || (s.etat && s.etat.hors_ligne)) ? ''
      : `<button type="button" class="btn btn--secondary" data-action="supprimer" data-code="${esc(c.id)}" data-nom="${esc(c.nom || '')}">${esc(t('serrures.supprimer'))}</button>`
    return `<li class="srr-code">
      <span class="srr-code__infos">
        <span class="srr-code__nom">${esc(c.nom || t('serrures.sans_nom'))}</span>
        <span class="srr-numero">${esc(c.code || t('serrures.code_en_calcul'))}</span>
        ${dates ? `<span class="caption muted">${esc(dates)}</span>` : ''}
      </span>${supprimer}</li>`
  }).join('')}</ul>`
}

function serrureHtml (s, o) {
  const { t, esc } = o
  const titre = s.marque ? `${s.nom || t('serrures.sans_nom')} · ${s.marque}` : (s.nom || t('serrures.sans_nom'))
  const peutGenerer = !s.erreur
  return `<section class="srr-serrure" data-serrure="${esc(s.id)}">
    <h3 class="h3 srr-nom">${esc(titre)}</h3>
    ${etatHtml(s, t, esc)}
    ${codesHtml(s, o)}
    ${peutGenerer ? `<div class="srr-gestes"><button type="button" class="btn btn--secondary" data-action="ouvrir-form">${esc(t('serrures.generer'))}</button></div>
    <form class="srr-form" data-form hidden novalidate>
      <div class="srr-champ"><label for="srr-v-${esc(s.id)}">${esc(t('serrures.voyageur'))}</label>
        <input id="srr-v-${esc(s.id)}" name="voyageur" maxlength="60" autocomplete="off" placeholder="${esc(t('serrures.voyageur_exemple'))}"></div>
      <div class="srr-champ"><label for="srr-d-${esc(s.id)}">${esc(t('serrures.debut'))}</label>
        <input id="srr-d-${esc(s.id)}" name="debut" type="datetime-local"></div>
      <div class="srr-champ"><label for="srr-f-${esc(s.id)}">${esc(t('serrures.fin'))}</label>
        <input id="srr-f-${esc(s.id)}" name="fin" type="datetime-local"></div>
      <p class="srr-erreur caption" data-erreur hidden></p>
      <div class="srr-gestes">
        <button type="submit" class="btn btn--primary" data-action="generer">${esc(t('serrures.valider'))}</button>
        <button type="button" class="btn btn--secondary" data-action="annuler">${esc(t('serrures.annuler'))}</button>
      </div>
    </form>
    <div class="srr-resultat" data-resultat role="status" aria-live="polite" hidden></div>` : ''}
  </section>`
}

/**
 * Monte le contenu de la fenêtre dans `racine` et le relit à la demande.
 * @param {object} o
 * @param {{ lire: Function, generer: Function, supprimer: Function }} o.api
 * @param {string} o.bien         l'UUID du logement de la fiche
 * @param {Function} o.t / o.esc  traduction et échappement
 * @param {Function} [o.date]     un instant ISO → texte court
 * @param {Function} [o.confirmer] (texte) → booléen
 * @param {Function} [o.copier]   (texte) → Promise
 * @param {Function} [o.maintenant]
 * @param {boolean} [o.titulaire] le lien vers Réglages › Connexions n'est
 *   montré qu'au titulaire : Réglages lui est réservé (constat 10).
 */
export function monterFenetre (o) {
  const { racine, api, bien, t, esc } = o
  const date = o.date || ((iso) => new Date(iso).toLocaleString(o.langue || 'fr', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }))
  const confirmer = o.confirmer || ((x) => window.confirm(x))
  const copier = o.copier || ((x) => navigator.clipboard.writeText(x))
  const maintenant = o.maintenant || (() => new Date())
  const ctx = { t, esc, date }
  let enVol = false
  // ⚠ UNE LECTURE À LA FOIS COMPTE (constat 8) : une réponse arrivée après une
  // lecture plus récente est ignorée, sinon la dernière qui répond l'emporte.
  let lecture = 0

  async function charger () {
    const moi = ++lecture
    racine.innerHTML = `<p class="caption muted">${esc(t('common.loading'))}</p>`
    let r
    try {
      r = await api.lire(bien)
    } catch (e) {
      if (moi !== lecture) return
      if (e && e.status === 400 && /Seam/.test(e.message || '')) {
        racine.innerHTML = `<p>${esc(t('serrures.err_cle'))}</p>` + (o.titulaire === true
          ? `<p><a class="btn btn--secondary" href="/settings?onglet=connexions">${esc(t('serrures.lien_connexions'))}</a></p>`
          : `<p class="caption muted">${esc(t('serrures.err_cle_membre'))}</p>`)
        return
      }
      racine.innerHTML = `<p class="srr-erreur">${esc(phraseDuRefus(e, t, 'serrures.err_lecture'))}</p>`
      return
    }
    if (moi !== lecture) return
    const serrures = (r && Array.isArray(r.serrures)) ? r.serrures : []
    if (!serrures.length) { racine.innerHTML = `<p class="caption muted">${esc(t('serrures.aucune'))}</p>`; return }
    racine.innerHTML = serrures.map(s => serrureHtml(s, ctx)).join('')
  }

  racine.addEventListener('click', async (ev) => {
    const bouton = ev.target.closest('[data-action]')
    if (!bouton || !racine.contains(bouton)) return
    const section = bouton.closest('[data-serrure]')
    const action = bouton.dataset.action
    if (action === 'ouvrir-form' && section) {
      const form = section.querySelector('[data-form]')
      const plage = plageParDefaut(maintenant())
      form.elements.debut.value = plage.debut
      form.elements.fin.value = plage.fin
      form.elements.voyageur.value = ''
      form.querySelector('[data-erreur]').hidden = true
      section.querySelector('[data-resultat]').hidden = true
      form.hidden = false
      bouton.closest('.srr-gestes').hidden = true
      form.elements.voyageur.focus()
      return
    }
    if (action === 'annuler' && section) {
      section.querySelector('[data-form]').hidden = true
      section.querySelector('[data-action="ouvrir-form"]').closest('.srr-gestes').hidden = false
      return
    }
    if (action === 'copier') {
      try { await copier(bouton.dataset.valeur); bouton.textContent = t('serrures.copie') } catch (e) { /* le code reste lisible à l'écran */ }
      return
    }
    if (action === 'supprimer' && section) {
      if (enVol) return
      if (!confirmer(t('serrures.confirmer_supprimer', { nom: bouton.dataset.nom || t('serrures.sans_nom') }))) return
      enVol = true
      bouton.disabled = true
      const serrure = section.dataset.serrure
      try {
        await api.supprimer({ bien, serrure, code: bouton.dataset.code })
        await charger()
        enVol = false
        // Le focus ne tombe pas sur la page (constat 9) : il revient à la
        // serrure dont on vient de retirer un code.
        const relue = [...racine.querySelectorAll('[data-serrure]')].find(x => x.dataset.serrure === serrure)
        const cible = relue && relue.querySelector('[data-action="ouvrir-form"]')
        if (cible) cible.focus()
      } catch (e) {
        enVol = false
        bouton.disabled = false
        const p = racine.ownerDocument.createElement('p')
        p.className = 'srr-erreur caption'
        p.textContent = phraseDuRefus(e, t, 'serrures.err_supprimer')
        bouton.closest('.srr-code').after(p)
      }
    }
  })

  racine.addEventListener('submit', async (ev) => {
    const form = ev.target.closest('[data-form]')
    if (!form) return
    ev.preventDefault()
    if (enVol) return
    const section = form.closest('[data-serrure]')
    const erreur = form.querySelector('[data-erreur]')
    const debut = new Date(form.elements.debut.value)
    const fin = new Date(form.elements.fin.value)
    // Les refus évidents se disent AVANT l'aller-retour ; le serveur refait le
    // contrôle (lib/serrures/du-logement.js, `champsDuCode`).
    let refus = null
    if (!form.elements.debut.value || !form.elements.fin.value || isNaN(debut.getTime()) || isNaN(fin.getTime())) refus = 'dates_invalides'
    else if (fin.getTime() <= debut.getTime()) refus = 'fin_avant_debut'
    else if (fin.getTime() <= maintenant().getTime()) refus = 'fin_passee'
    if (refus) { erreur.textContent = t('serrures.refus_' + refus); erreur.hidden = false; return }
    erreur.hidden = true
    const valider = form.querySelector('[data-action="generer"]')
    enVol = true
    valider.disabled = true
    valider.textContent = t('serrures.en_cours')
    try {
      const r = await api.generer({
        bien, serrure: section.dataset.serrure,
        voyageur: form.elements.voyageur.value.trim(), debut: debut.toISOString(), fin: fin.toISOString()
      })
      const c = (r && r.code) || {}
      await charger()
      enVol = false
      // La liste est repeinte : le résultat s'affiche dans la section relue —
      // ⚠ ET SI LA RELECTURE A ÉCHOUÉ, EN TÊTE DE LA FENÊTRE (constat 3) : un
      // code de porte existe chez Seam, son numéro ne se perd jamais.
      const relue = [...racine.querySelectorAll('[data-serrure]')].find(x => x.dataset.serrure === section.dataset.serrure)
      let res = relue && relue.querySelector('[data-resultat]')
      if (!res) {
        res = racine.ownerDocument.createElement('div')
        res.className = 'srr-resultat'
        res.setAttribute('role', 'status')
        res.setAttribute('aria-live', 'polite')
        res.dataset.resultat = ''
        racine.prepend(res)
      }
      res.innerHTML = c.code
        ? `<p class="srr-ok caption">${esc(t('serrures.code_genere'))}</p>
           <p class="srr-numero">${esc(c.code)}</p>
           <p class="caption muted">${esc(t('serrures.du_au', { debut: date(c.debut), fin: date(c.fin) }))}</p>
           <div class="srr-gestes"><button type="button" class="btn btn--secondary" data-action="copier" data-valeur="${esc(c.code)}">${esc(t('serrures.copier'))}</button></div>`
        : `<p class="caption">${esc(t('serrures.code_attente'))}</p>`
      res.hidden = false
    } catch (e) {
      enVol = false
      valider.disabled = false
      valider.textContent = t('serrures.valider')
      erreur.textContent = phraseDuRefus(e, t, 'serrures.err_generer')
      erreur.hidden = false
    }
  })

  // « Actualiser » ne repeint pas la fenêtre sous un geste en vol (constat 8) :
  // le résultat ou le refus de ce geste s'écrirait dans un formulaire détaché.
  const actualiser = () => (enVol ? Promise.resolve() : charger())

  return { charger, actualiser, pret: charger() }
}

/**
 * Ouvre la fenêtre par-dessus la fiche.
 * @returns {{ fermer: Function, pret: Promise<void>, recharger: Function }}
 */
export function ouvrirFenetre (o) {
  const d = o.doc || document
  injecterStyles(d)
  const { t, esc } = o
  const avant = d.activeElement
  const voile = d.createElement('div')
  voile.className = 'srr-voile'
  const boite = d.createElement('div')
  boite.className = 'srr-fenetre'
  boite.setAttribute('role', 'dialog')
  boite.setAttribute('aria-modal', 'true')
  boite.setAttribute('aria-labelledby', 'srr-titre')
  const titre = o.nomBien ? `${t('serrures.titre')} — ${o.nomBien}` : t('serrures.titre')
  boite.innerHTML = `
    <div class="srr-tete">
      <h2 class="h2 srr-titre" id="srr-titre">${esc(titre)}</h2>
      <button type="button" class="btn btn--secondary" data-fenetre="actualiser">${esc(t('serrures.actualiser'))}</button>
      <button type="button" class="btn btn--secondary btn--icon" data-fenetre="fermer" aria-label="${esc(t('serrures.fermer'))}">×</button>
    </div>
    <div class="srr-corps"></div>`
  let ferme = false
  const fermer = () => {
    if (ferme) return
    ferme = true
    d.removeEventListener('keydown', surTouche, true)
    voile.remove(); boite.remove()
    try {
      if (avant && avant.isConnected && typeof avant.focus === 'function') avant.focus()
      else if (typeof o.retourFocus === 'function') { const el = o.retourFocus(); if (el) el.focus() }
    } catch (e) {}
    if (typeof o.surFermeture === 'function') { try { o.surFermeture() } catch (e) {} }
  }
  // ⚠ `aria-modal` SANS PIÈGE DE FOCUS EST UN MENSONGE (même règle que la
  // fenêtre des entités juridiques) : la tabulation reste dans la fenêtre.
  const focusables = () => [...boite.querySelectorAll('button:not([disabled]), input:not([disabled]), a[href]')]
    .filter(el => !el.closest('[hidden]'))
  function surTouche (e) {
    if (e.key === 'Escape') { e.preventDefault(); fermer(); return }
    if (e.key !== 'Tab') return
    const liste = focusables()
    if (!liste.length) return
    const premier = liste[0]
    const dernier = liste[liste.length - 1]
    const actif = d.activeElement
    if (!boite.contains(actif)) { e.preventDefault(); premier.focus(); return }
    if (e.shiftKey && actif === premier) { e.preventDefault(); dernier.focus(); return }
    if (!e.shiftKey && actif === dernier) { e.preventDefault(); premier.focus() }
  }
  boite.querySelector('[data-fenetre="fermer"]').addEventListener('click', fermer)
  voile.addEventListener('click', fermer)
  d.addEventListener('keydown', surTouche, true)
  d.body.appendChild(voile)
  d.body.appendChild(boite)
  try { boite.querySelector('[data-fenetre="fermer"]').focus() } catch (e) {}
  const montee = monterFenetre({ ...o, racine: boite.querySelector('.srr-corps') })
  boite.querySelector('[data-fenetre="actualiser"]').addEventListener('click', () => { montee.actualiser() })
  return { fermer, pret: montee.pret, recharger: montee.actualiser }
}
