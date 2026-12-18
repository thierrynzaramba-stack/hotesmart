// shared/temperature-calendrier.js — LE CALENDRIER DE TEMPERATURE AirROI, JOUR
// PAR JOUR. Module commun a la page « La temperature du marche »
// (apps/yield/marche-temperature.html) et au bloc AirROI de « Le marche
// global » (apps/yield/marche-global.html), spec §16.1 de
// docs/kb/chantier-nouveau-bien.md : une regle partagee vit dans un module
// commun, jamais recopiee dans chaque page.
//
// ⚠ PIPELINE AirROI SEUL : il rend les `jours` de /api/marche-temperature
// (niveau, sens des composantes, evenement) et rien d'autre. AUCUN prix, ni
// en euros ni en base 100. Sa palette : celle des niveaux, par renvois (voir
// STYLES plus bas), une seule pour ce calendrier, ou qu'il s'affiche.
// ⚠ Tout texte venu du serveur passe par ech().

const JOURS_COURTS = ['L', 'M', 'M', 'J', 'V', 'S', 'D']
const MOIS_LONGS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre']
const JOURS_SEM = ['lun', 'mar', 'mer', 'jeu', 'ven', 'sam', 'dim']
export const NIVEAUX = { creux: 'Creux', modere: 'Modéré', favorable: 'Favorable', pic: 'Pic' }
export const DESCRIPTION = { creux: 'marché faible', modere: 'marché normal', favorable: 'bon moment', pic: 'très forte demande' }
const SENS = { haut: 'tire vers le haut', neutre: 'neutre', bas: 'tire vers le bas' }

export const ech = s => String(s ?? '').replace(/[&<>"']/g, c =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]))
export const moisFr = m => `${MOIS_LONGS[Number(m.slice(5, 7)) - 1]} ${m.slice(0, 4)}`
export const jourFr = iso => /^\d{4}-\d{2}-\d{2}$/.test(String(iso || '')) ? `${Number(iso.slice(8, 10))} ${MOIS_LONGS[Number(iso.slice(5, 7)) - 1]} ${iso.slice(0, 4)}` : '—'
// ⚠ UN NIVEAU INCONNU N'ENTRE JAMAIS DANS UN STYLE (revue de 675ed3b) : seuls
// les quatre niveaux connus sont interpoles.
export const niv = n => (Object.prototype.hasOwnProperty.call(NIVEAUX, n) ? n : null)

// ─── LA LANGUE DE L'HÔTE (intégration V5, lot 2 — 15 novembre 2026) ─────────
// Les deux écrans qui chargent ce module passent au socle V5 et parlent la
// langue de l'hôte : ils appellent `parlerLangue(I18n)` une fois les
// dictionnaires chargés, et le calendrier prend ses mots dans les clés `tc.*`
// et ses dates dans `Intl`. SANS cet appel, il parle le français d'avant, au
// caractère (les constantes ci-dessus) : un appelant qui ne connaît pas I18n
// n'est pas cassé, et ses tests non plus.
let langue = null
export function parlerLangue (I18n) { langue = I18n && typeof I18n.t === 'function' ? I18n : null }
const tr = (cle, francais, vars) => (langue ? langue.t(cle, vars) : francais)
const nomNiveau = n => tr(`tc.niv_${n}`, NIVEAUX[n])
const descNiveau = n => tr(`tc.desc_${n}`, DESCRIPTION[n])
const dateIntl = (d, o) => { try { return langue.date(d, { ...o, timeZone: 'UTC' }) } catch { return '' } }
const moisL = m => (langue ? dateIntl(new Date(Date.UTC(Number(m.slice(0, 4)), Number(m.slice(5, 7)) - 1, 15, 12)), { month: 'long', year: 'numeric' }) || moisFr(m) : moisFr(m))
// ⚠ UN TITRE DE MOIS PREND UNE SEULE MAJUSCULE, EN TÊTE (dette 207) : le CSS
// `capitalize` en mettait une à chaque mot, et l'espagnol écrit « diciembre de
// 2026 ». Un mois écrit un jour au milieu d'une phrase passera par `moisL`.
const titreMois = m => { const s = moisL(m); return s.charAt(0).toLocaleUpperCase((langue && langue.lang) || 'fr') + s.slice(1) }
const jourL = iso => (langue && /^\d{4}-\d{2}-\d{2}$/.test(String(iso || '')) ? dateIntl(new Date(`${iso}T12:00:00Z`), { day: 'numeric', month: 'long', year: 'numeric' }) || jourFr(iso) : jourFr(iso))
// Les jours de la semaine, du lundi au dimanche (le 5 janvier 2026 est un lundi).
const lundiPlus = k => new Date(Date.UTC(2026, 0, 5 + k, 12))
const joursCourts = () => (langue ? JOURS_COURTS.map((j, k) => dateIntl(lundiPlus(k), { weekday: 'narrow' }) || j) : JOURS_COURTS)
// « 5 octobre 2026 : Pic » — la ponctuation est celle de la langue (« : » en
// français, «: » en anglais), donc dans le dictionnaire (constat 6 de la review).
const ariaJour = (cle, n) => tr('tc.aria_jour', `${jourL(cle)} : ${nomNiveau(n)}`, { jour: jourL(cle), niveau: nomNiveau(n) })
const joursSem = () => (langue ? JOURS_SEM.map((j, k) => (dateIntl(lundiPlus(k), { weekday: 'short' }) || j).replace(/\.$/, '')) : JOURS_SEM)

export const badge = n => niv(n) ? `<span class="tc-badge" style="background:var(--tc-${niv(n)});color:var(--tc-${niv(n)}-txt);--tc-bord:var(--tc-${niv(n)}-bord);--tc-repere:var(--tc-${niv(n)}-repere, none)">${ech(nomNiveau(niv(n)))}</span>` : '<span class="non-calc">—</span>'
const sens = v => (Object.prototype.hasOwnProperty.call(SENS, v) ? ech(tr(`tc.sens_${v}`, SENS[v])) : '—')
const joursValides = jours => (jours || []).filter(x => x && /^\d{4}-\d{2}-\d{2}$/.test(String(x.jour)))

// Le detail d'un jour : ce qui fait son niveau, en sens, jamais en chiffres.
function listeDuJour (x) {
  const sn = x.sens || {}
  return `<dl><dt>${ech(tr('tc.saison', 'Saison'))}</dt><dd>${sens(sn.saison)}</dd>`
    + `<dt>${ech(tr('tc.jour_semaine', 'Jour de semaine'))}</dt><dd>${sens(sn.semaine)}${x.week_end ? ` ${ech(tr('tc.nuit_week_end', '(nuit de week-end)'))}` : ''}</dd>`
    + `<dt>${ech(tr('tc.ferie', 'Férié ou événement'))}</dt><dd>${x.evenement ? `${ech(x.evenement)} — ${sens(sn.evenement)}` : ech(tr('tc.aucun', 'aucun'))}</dd>`
    + `<dt>${ech(tr('tc.demande', 'Demande du marché'))}</dt><dd>${sens(sn.demande)} <span class="non-calc">${ech(tr('tc.demande_note', '(non comptée dans le niveau : elle date du calcul)'))}</span></dd></dl>`
}

// Quatre paliers, et ils prennent L'ECHELLE DES NIVEAUX (Creux = niveau 1 …
// Pic = niveau 5, decision du 3 novembre 2026). Injecte une fois par page.
//
// ⚠ DEPUIS LE 30 NOVEMBRE 2026, CETTE ECHELLE EST EN BLEU ACIER (decision de
// Thierry, docs/specs/spec-palette-niveaux-bleue.md) : le calendrier du marche
// la suit par ses jetons. Le bleu des paliers n'est PAS le bleu vif des
// actions (saturation 35-53 % contre 83 %) — a regarder en recette, puisque
// l'historique ci-dessous dit pourquoi il etait parti.
//
// ⚠ LE BLEU EST PARTI, ET C'ETAIT LA DEMANDE — recette de Thierry sur staging :
// « le calendrier AirROI quitte le bleu (reserve au cliquable) et passe sur
// l'echelle d'encre ». Les quatre paliers tenaient 216-217°, en plein dans la
// bande du bleu, sur des cases qui sont des BOUTONS : la couleur reservee au
// cliquable servait de couleur de donnee sur un element cliquable.
//
// ⚠ QUATRE PALIERS POUR CINQ NIVEAUX, et le saut est VOULU : « Pic » couvre
// Tres haut ET Exceptionnel, exactement comme la legende de marche-global le
// dit depuis toujours (« Pic correspond a Tres haut ou Exceptionnel »). Les
// renvois, mesures le 3 novembre 2026 : creux=1, modere=3, favorable=4, pic=5
// — pas de palier sur le 2 (voir STYLES).
//
// ⚠ AUCUN HEXA ICI : les quatre valeurs sont des renvois. Les deux ecrans qui
// chargent ce module — marche-temperature et marche-global — chargent aussi
// public/style.css, ou l'echelle est declaree une fois.
//
// ⚠ LE TEXTE, MESURE : 13,66 / 6,99 / 6,82 / 11,65:1 en bleu acier (30
// novembre), contre 16,25 / 11,97 / 5,18 / 15,91:1 sur l'echelle d'encre.
const STYLES = `
  :root {
    /* ⚠ QUATRE PALIERS, ET LE SAUT EST SUR LE 2, PAS SUR LE 4. Thierry a pose
       les deux bornes — « Creux = niveau 1 … Pic = niveau 5 » — et laisse le
       milieu. Mesure du 3 novembre 2026 : avec 1-2-3-5, les trois paliers bas
       sont a 1,11:1 et 1,22:1 l'un de l'autre, c'est-a-dire INDISTINGUABLES.
       Une carte de chaleur a quatre paliers dont trois se confondent n'en
       restitue plus que deux. Avec 1-3-4-5 : 1,36 / 2,31 / 4,73:1 en gris (en bleu
       acier, 30 novembre : 1,95 / 2,74 / 1,71:1 — le haut se resserre) — mieux que
       la rampe bleue remplacee, qui tenait 1,40 / 1,83 / 3,50. Releve en
       review ; le saut sur le 2 ne coute rien, le saut sur le 4 coutait la
       lisibilite de la moitie basse. */
    /* ⚠ LES PALIERS SUIVENT LEURS NIVEAUX, Y COMPRIS EN COULEUR : depuis le
       30 novembre 2026 les niveaux sont en BLEU ACIER (decision de Thierry,
       docs/specs/spec-palette-niveaux-bleue.md), donc le calendrier du marche
       redevient bleu par ses jetons. Les replis suivent les valeurs. Le
       palier « favorable » (niveau 4) prend l'encre CLAIRE : le noir sur
       #335E85 tomberait a 2,55:1, le blanc y est a 6,82:1. */
    --tc-creux: var(--niveau-1, #DCE5EE); --tc-modere: var(--niveau-3, #7DA9CE);
    --tc-favorable: var(--niveau-4, #335E85); --tc-pic: var(--niveau-5, #1C3A5A);
    --tc-creux-txt: var(--text, #1a1a1a); --tc-modere-txt: var(--text, #1a1a1a);
    --tc-favorable-txt: var(--bg, #ffffff); --tc-pic-txt: var(--bg, #ffffff);
    /* Le lisere, meme mecanique que les pastilles : sans lui, un palier pale
       est a 1,07:1 du fond blanc de la page et la case n'a plus de forme. Il
       sert a VOIR la case, pas a distinguer les paliers entre eux — c'est le
       fond qui s'en charge. Les paliers FONCES prennent un lisere CLAIR :
       en bleu, le --niveau-5 sur le --niveau-4 n'est qu'a 1,71:1 ; le
       --niveau-1 y est a 5,35:1 (30 novembre 2026). */
    --tc-creux-bord: var(--niveau-4, #335E85); --tc-modere-bord: var(--niveau-5, #1C3A5A);
    --tc-favorable-bord: var(--niveau-1, #DCE5EE); --tc-pic-bord: var(--niveau-3, #7DA9CE);
    /* ⚠ « PIC » PORTE UN REPERE EN PLUS DE SA COULEUR — decision de Thierry du
       30 novembre 2026, sur un constat de review. En bleu acier, « favorable »
       et « pic » ne sont plus qu'a 1,71:1 l'un de l'autre (4,73:1 en gris), et
       ces cases portent le numero du JOUR, pas celui du niveau : rien d'autre
       ne les separait. Pic recoit donc un anneau CLAIR de 2 px a l'interieur,
       sur ses cinq consommateurs (case, petite case, badge, deux legendes). */
    --tc-pic-repere: inset 0 0 0 2px var(--niveau-1, #DCE5EE);
  }
  /* ⚠ VARIANTE SOMBRE RETIREE — double validation de Thierry du 2 novembre
     2026 : « pas de mode sombre sur YieldFlow pour l'instant ».
     ELLE INVERSAIT L'ECHELLE, et c'est ce qui l'a condamnee : en preference
     systeme sombre, « Pic » devenait la case la PLUS CLAIRE (#a9c4ef) et
     « creux » la plus foncee — le contraire de ce que l'echelle veut dire.
     Constate en recette le 1er novembre 2026, sur le calendrier du marche.
     Ce module n'est charge que par apps/yield/marche-temperature.html et
     apps/yield/marche-global.html : le retrait ne touche que YieldFlow. */
  .tc-legende { display: flex; flex-wrap: wrap; gap: 8px; margin: 4px 0 12px; }
  .tc-niv { display: inline-flex; align-items: center; gap: 6px; font-size: 12.5px; padding: 3px 10px 3px 3px;
            border: 0.5px solid var(--border); border-radius: 999px; }
  .tc-pastille { width: 18px; height: 18px; border-radius: 50%; display: inline-block;
                 border: 1px solid var(--tc-bord, transparent); box-shadow: var(--tc-repere, none); }
  /* ⚠ LE BADGE A UNE BORDURE DEPUIS LE 3 NOVEMBRE 2026, et son absence etait
     un constat de review : badge() emettait --tc-bord, mais .tc-badge n'avait
     aucune declaration border — le jeton etait MORT. Sur une carte blanche,
     « Creux » restait une pastille a 1,07:1, sans forme. C'etait le seul des
     quatre consommateurs a ne pas l'avoir, et le plus repete. */
  .tc-badge { display: inline-block; font-size: 12px; font-weight: 600; padding: 2px 9px; border-radius: 999px; white-space: nowrap;
              border: 1px solid var(--tc-bord, transparent); box-shadow: var(--tc-repere, none); }
  .tc-nav { display: flex; align-items: center; justify-content: space-between; gap: 10px; margin-bottom: 10px; max-width: 560px; }
  .tc-nav button { font: inherit; border: 0.5px solid var(--border2); background: var(--bg); color: var(--text);
                   border-radius: 8px; padding: 6px 12px; cursor: pointer; min-width: 44px; min-height: 44px; }
  .tc-nav button:disabled { opacity: .4; cursor: default; }
  .tc-nav h3 { margin: 0; font-size: 16px; }
  .tc-grille { display: grid; grid-template-columns: repeat(7, 1fr); gap: 4px; max-width: 560px; }
  .tc-jsem { font-size: 11px; color: var(--text2); text-align: center; padding-bottom: 2px; }
  .tc-jour { aspect-ratio: 1; border: 1px solid var(--tc-bord, transparent); box-shadow: var(--tc-repere, none); border-radius: 8px; font: inherit; font-size: 13px; cursor: pointer;
             display: flex; align-items: center; justify-content: center; position: relative; padding: 0; }
  .tc-jour.evt::after { content: ''; position: absolute; top: 5px; right: 5px; width: 6px; height: 6px; border-radius: 50%; background: currentColor; }
  .tc-jour[aria-pressed="true"] { outline: 2px solid var(--text); outline-offset: 1px; }
  .tc-jour:focus-visible { outline: 2px solid var(--text); outline-offset: 2px; }
  .tc-detail { margin-top: 12px; border-top: 0.5px solid var(--border); padding-top: 10px; font-size: 13.5px; line-height: 1.6; }
  .tc-detail dl { display: grid; grid-template-columns: max-content 1fr; gap: 2px 14px; margin: 6px 0 0; }
  .tc-detail dt { color: var(--text2); }
  .tc-detail dd { margin: 0; }
  /* La vue « 12 mois d'un coup » (§17.1) : la grille et les petites cases de
     l'ancien calendrier de l'historique. */
  .tc-legende-simple { display: flex; flex-wrap: wrap; gap: 14px; font-size: 12px; color: var(--text2); margin: 8px 0 2px; }
  .tc-legende-simple i { display: inline-block; width: 18px; height: 10px; vertical-align: -1px; margin-right: 6px; border-radius: 2px; border: 0.5px solid var(--border); }
  .tc-annee { display: grid; grid-template-columns: repeat(auto-fill, minmax(200px, 1fr)); gap: 14px 18px; margin-top: 10px; }
  .tc-mois h3 { font-size: 13px; font-weight: 600; margin: 0 0 6px; }
  .tc-mini { display: grid; grid-template-columns: repeat(7, 1fr); gap: 2px; }
  .tc-mjsem { font-size: 10.5px; color: var(--text2); text-align: center; }
  .tc-case { font: inherit; font-size: 11px; line-height: normal; text-align: center; padding: 4px 0; border: 1px solid var(--tc-bord, transparent); box-shadow: var(--tc-repere, none); border-radius: 3px; cursor: pointer; }
  .tc-case:focus-visible { outline: 2px solid var(--text); outline-offset: 1px; }
  .tc-vide { font-size: 11px; text-align: center; padding: 4px 0; color: var(--text2); }
  /* Telephone (demandes de Thierry, 4 octobre 2026) : deux mois par ligne,
     pour ne pas defiler trois metres ; chaque case reste plus haute qu'au
     bureau (32 px) pour le doigt. Une case fait ~21 x 32 px a 375 px, ~17 x 32
     a 320 px : sous les 44 px recommandes, compromis assume (moins de
     defilement). Les chiffres en 12 px tiennent encore a 320 px. */
  @media (max-width: 640px) {
    .tc-annee { grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 14px 10px; }
    .tc-mois h3 { font-size: 12.5px; margin-bottom: 4px; }
    .tc-mini { gap: 2px; }
    .tc-mjsem { font-size: 10px; }
    .tc-case, .tc-vide { min-height: 32px; font-size: 12px; display: flex; align-items: center; justify-content: center; padding: 0; }
    .tc-case { border-radius: 4px; }
  }
  /* La fenetre de detail d'un jour. */
  .tc-fond { position: fixed; inset: 0; background: rgba(0, 0, 0, .4); display: flex; align-items: center; justify-content: center; padding: 16px; z-index: 1000; }
  .tc-popup { background: var(--bg); color: var(--text); border: 0.5px solid var(--border2); border-radius: 12px; width: 100%; max-width: 380px;
              padding: 14px 16px; box-shadow: 0 8px 30px rgba(0, 0, 0, .25); font-size: 13.5px; line-height: 1.6; }
  .tc-popup-tete { display: flex; align-items: center; justify-content: space-between; gap: 10px; }
  .tc-popup h3 { margin: 0; font-size: 15px; }
  .tc-popup .tc-fermer { font: inherit; font-size: 20px; border: 0; background: transparent; color: var(--text); cursor: pointer; min-width: 44px; min-height: 44px; }
  .tc-popup dl { display: grid; grid-template-columns: max-content 1fr; gap: 2px 14px; margin: 8px 0 0; }
  .tc-popup dt { color: var(--text2); }
  .tc-popup dd { margin: 0; }
`

export function injecterStyles () {
  if (document.getElementById('tc-styles')) return
  const s = document.createElement('style')
  s.id = 'tc-styles'
  s.textContent = STYLES
  document.head.appendChild(s)
}

// Monte le calendrier dans `conteneur` (un element vide). Son etat (mois
// affiche, jour choisi) et ses ecouteurs restent DANS le conteneur : deux
// calendriers peuvent coexister sans se voir.
export function monterCalendrierTemperature (conteneur, jours) {
  injecterStyles()
  // Un jour sans date lisible est ignore ; les mois sont tries, quel que soit
  // l'ordre recu (review de 98a49da).
  const valides = joursValides(jours)
  const parJour = new Map(valides.map(x => [x.jour, x]))
  const mois = [...new Set(valides.map(x => x.jour.slice(0, 7)))].sort()
  let moisCourant = 0
  let jourChoisi = null
  if (!mois.length) { conteneur.innerHTML = `<p class="non-calc">${ech(tr('tc.aucun_jour', 'Aucun jour à afficher pour ce marché.'))}</p>`; return }

  function detail () {
    if (!jourChoisi) return `<span class="non-calc">${ech(tr('tc.touchez', 'Touchez un jour pour voir son détail.'))}</span>`
    const x = parJour.get(jourChoisi)
    if (!x) return ''
    return `<b>${ech(jourL(x.jour))}</b> · ${badge(x.niveau)} <span class="non-calc">${niv(x.niveau) ? ech(descNiveau(niv(x.niveau))) : ''}</span>` + listeDuJour(x)
  }

  function peindre () {
    const m = mois[moisCourant]
    const [a, mm] = m.split('-').map(Number)
    const decalage = (new Date(Date.UTC(a, mm - 1, 1)).getUTCDay() + 6) % 7
    const nb = new Date(Date.UTC(a, mm, 0)).getUTCDate()
    let cases = joursSem().map(x => `<div class="tc-jsem">${ech(x)}</div>`).join('') + '<div></div>'.repeat(decalage)
    for (let d = 1; d <= nb; d++) {
      const cle = `${m}-${String(d).padStart(2, '0')}`
      const x = parJour.get(cle)
      const n = x && niv(x.niveau)
      cases += n
        ? `<button type="button" class="tc-jour${x.evenement ? ' evt' : ''}" data-jour="${cle}" aria-pressed="${cle === jourChoisi}" style="background:var(--tc-${n});color:var(--tc-${n}-txt);--tc-bord:var(--tc-${n}-bord);--tc-repere:var(--tc-${n}-repere, none)" aria-label="${ech(ariaJour(cle, n))}${x.evenement ? ', ' + ech(x.evenement) : ''}">${d}</button>`
        : '<div></div>'
    }
    const legende = Object.keys(NIVEAUX).map(n => `<span class="tc-niv"><span class="tc-pastille" style="background:var(--tc-${n});--tc-bord:var(--tc-${n}-bord);--tc-repere:var(--tc-${n}-repere, none)"></span><b>${ech(nomNiveau(n))}</b> ${ech(descNiveau(n))}</span>`).join('')
    conteneur.innerHTML = `<div class="tc-legende">${legende}</div>`
      + `<div class="tc-nav"><button type="button" data-tc="prec" aria-label="${ech(tr('tc.mois_prec', 'Mois précédent'))}"${moisCourant === 0 ? ' disabled' : ''}>‹</button>`
      + `<h3>${ech(titreMois(m))}</h3>`
      + `<button type="button" data-tc="suiv" aria-label="${ech(tr('tc.mois_suiv', 'Mois suivant'))}"${moisCourant === mois.length - 1 ? ' disabled' : ''}>›</button></div>`
      + `<div class="tc-grille">${cases}</div>`
      + `<div class="tc-detail" aria-live="polite">${detail()}</div>`
    conteneur.querySelector('[data-tc="prec"]').addEventListener('click', () => { if (moisCourant > 0) { moisCourant--; jourChoisi = null; peindre() } })
    conteneur.querySelector('[data-tc="suiv"]').addEventListener('click', () => { if (moisCourant < mois.length - 1) { moisCourant++; jourChoisi = null; peindre() } })
    conteneur.querySelectorAll('.tc-jour').forEach(b => b.addEventListener('click', () => {
      jourChoisi = b.dataset.jour
      conteneur.querySelectorAll('.tc-jour').forEach(x => x.setAttribute('aria-pressed', String(x.dataset.jour === jourChoisi)))
      conteneur.querySelector('.tc-detail').innerHTML = detail()
    }))
  }
  peindre()
}

// ─── La fenetre de detail d'un jour (§17.1) ─────────────────────────────────
// Se ferme par son bouton, la touche Echap ou un clic a cote ; le focus
// revient au jour clique.
export function ouvrirDetailDuJour (x, retour) {
  fermerDetail()
  const fond = document.createElement('div')
  fond.className = 'tc-fond'
  fond.innerHTML = `<div class="tc-popup" role="dialog" aria-modal="true" aria-labelledby="tc-popup-titre">`
    + `<div class="tc-popup-tete"><h3 id="tc-popup-titre">${ech(jourL(x.jour))}</h3>`
    + `<button type="button" class="tc-fermer" aria-label="${ech(tr('tc.fermer', 'Fermer'))}">×</button></div>`
    + `<div>${badge(x.niveau)} <span class="non-calc">${niv(x.niveau) ? ech(descNiveau(niv(x.niveau))) : ''}</span></div>`
    + listeDuJour(x) + `</div>`
  // Echap ferme ; Tab reste dans la fenetre (son seul bouton) — review de 39d9d81.
  const touche = e => {
    if (e.key === 'Escape') fermer()
    else if (e.key === 'Tab') { e.preventDefault(); fond.querySelector('.tc-fermer').focus() }
  }
  function fermer () {
    document.removeEventListener('keydown', touche)
    fond.remove()
    // Le jour clique peut avoir quitte la page (calendrier re-rendu) : rien a viser.
    if (retour && typeof retour.focus === 'function' && retour.isConnected) retour.focus()
  }
  fond._fermer = fermer
  fond.addEventListener('click', e => { if (e.target === fond) fermer() })
  fond.querySelector('.tc-fermer').addEventListener('click', fermer)
  document.addEventListener('keydown', touche)
  document.body.appendChild(fond)
  fond.querySelector('.tc-fermer').focus()
}

export function fermerDetail () {
  const ouvert = document.querySelector('.tc-fond')
  if (ouvert && ouvert._fermer) ouvert._fermer()
}

// ─── La vue « 12 mois d'un coup » (§17.1) ───────────────────────────────────
// Tous les mois visibles ensemble, sans navigation, a partir de `premierMois`
// (AAAA-MM). Un clic sur un jour ouvre sa fenetre de detail.
export function monterAnneeTemperature (conteneur, jours, { premierMois = null, nbMois = 12 } = {}) {
  injecterStyles()
  // Un calendrier re-rendu ferme la fenetre de detail de l'ancien (review de 39d9d81).
  fermerDetail()
  const valides = joursValides(jours)
  const parJour = new Map(valides.map(x => [x.jour, x]))
  const presents = new Set(valides.map(x => x.jour.slice(0, 7)))
  if (!presents.size) { conteneur.innerHTML = `<p class="non-calc">${ech(tr('tc.aucun_jour', 'Aucun jour à afficher pour ce marché.'))}</p>`; return }
  // nbMois mois CALENDAIRES a partir de premierMois (a defaut, le premier mois
  // de la capture) : un mois absent de la capture se dit, il ne decale pas la
  // fenetre (review de 39d9d81).
  const debut = /^\d{4}-(0[1-9]|1[0-2])$/.test(String(premierMois || '')) ? premierMois : [...presents].sort()[0]
  const mois = Array.from({ length: nbMois }, (_, i) => {
    const [a0, m0] = debut.split('-').map(Number)
    const d = new Date(Date.UTC(a0, m0 - 1 + i, 1))
    return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`
  })
  const legende = `<div class="tc-legende-simple">${Object.keys(NIVEAUX).map(n => `<span><i style="background:var(--tc-${n});border:1px solid var(--tc-${n}-bord);box-shadow:var(--tc-${n}-repere, none)"></i>${ech(nomNiveau(n))} (${ech(descNiveau(n))})</span>`).join('')}</div>`
  const entete = joursCourts().map(j => `<span class="tc-mjsem">${ech(j)}</span>`).join('')
  const blocs = mois.map(m => {
    const [a, mm] = m.split('-').map(Number)
    const decalage = (new Date(Date.UTC(a, mm - 1, 1)).getUTCDay() + 6) % 7
    const nb = new Date(Date.UTC(a, mm, 0)).getUTCDate()
    let cases = '<span></span>'.repeat(decalage)
    for (let d = 1; d <= nb; d++) {
      const cle = `${m}-${String(d).padStart(2, '0')}`
      const x = parJour.get(cle)
      const n = x && niv(x.niveau)
      cases += n
        ? `<button type="button" class="tc-case" data-jour="${cle}" style="background:var(--tc-${n});color:var(--tc-${n}-txt);--tc-bord:var(--tc-${n}-bord);--tc-repere:var(--tc-${n}-repere, none)" aria-label="${ech(ariaJour(cle, n))}${x.evenement ? ', ' + ech(x.evenement) : ''}" title="${ech(jourL(cle))} · ${ech(nomNiveau(n))}${x.evenement ? ' · ' + ech(x.evenement) : ''}">${d}</button>`
        : `<span class="tc-vide">${d}</span>`
    }
    const absent = presents.has(m) ? '' : `<p class="non-calc" style="font-size:11.5px;margin:4px 0 0">${ech(tr('tc.non_couvert', 'Non couvert par le modèle AirROI.'))}</p>`
    return `<div class="tc-mois"><h3>${ech(titreMois(m))}</h3><div class="tc-mini">${entete}${cases}</div>${absent}</div>`
  }).join('')
  conteneur.innerHTML = `${legende}<div class="tc-annee">${blocs}</div>`
  conteneur.querySelectorAll('.tc-case').forEach(b => b.addEventListener('click', () => {
    const x = parJour.get(b.dataset.jour)
    if (x) ouvrirDetailDuJour(x, b)
  }))
}
