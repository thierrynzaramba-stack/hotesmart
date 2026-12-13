// tests/reservation-directe-vue.test.js
// Spec : docs/specs/spec-pages-v5.md §3 (lot 1 du passage des pages en V5)
//
// CE QUE CES TESTS DEFENDENT : la page « Réservation directe » passée en V5
// garde TOUT ce que l'ancienne faisait (inventaire §3.2), et ses refus se
// voient. Le module est RENDU dans un DOM et ses gestes sont CLIQUÉS : une
// lecture de source dirait la forme d'un appel, pas son effet.

const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { JSDOM } = require('jsdom')

const racine = path.join(__dirname, '..')
const lire = (p) => fs.readFileSync(path.join(racine, p), 'utf8')
const FR = JSON.parse(lire('shared/i18n/fr.json'))
// ⚠ LE PLURIEL EST EXÉCUTÉ, pas laissé brut (relecture 1, constat 5) : la
// même règle que shared/i18n/i18n.modele.js. Sans lui, la pastille rendait le
// MODÈLE `{n, plural, …}`, et une assertion sur « lien actif » trouvait son
// texte dans le modèle lui-même, quel que soit le compte passé.
function pluriel (str, vars) {
  return str.replace(/\{(\w+),\s*plural,\s*((?:[^{}]|\{[^{}]*\})*)\}/g, (_, cle, corps) => {
    const n = Number(vars[cle] ?? 0)
    const cas = {}
    corps.replace(/(=\d+|\w+)\s*\{([^{}]*)\}/g, (__, k, v) => { cas[k] = v })
    const choisi = cas[`=${n}`] ?? cas[new Intl.PluralRules('fr').select(n)] ?? cas.other ?? ''
    return choisi.replace(/#/g, String(n))
  })
}
const t = (k, v = {}) => {
  const s = FR[k]
  if (s == null) return k
  return pluriel(s, v).replace(/\{(\w+)\}/g, (_, x) => (v[x] ?? `{${x}}`))
}
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, c =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]))

const LIEN = { id: 'l1', label: 'Site vitrine', coefficient: 110, url: 'https://x.test/book/abc', active: true }
const LISTE = () => ({
  biens: [
    { id: 'b1', nom: 'Le Nid', devise: 'EUR', prix_de_base: 80, capacite: 4, politique: 'j7', bloquant: null, liens: [{ ...LIEN }] },
    { id: 'b2', nom: 'La Cabane', devise: 'EUR', prix_de_base: null, capacite: 2, politique: 'non_remboursable', bloquant: 'bien_archive', liens: [{ ...LIEN, id: 'l2' }] }
  ],
  politiques: ['non_remboursable', 'j14', 'j7', 'flexible_j2']
})

// Le squelette de la page, LU DANS LA PAGE : si la page perd un point
// d'accroche, le module ne se monte plus et ces tests le disent.
function squelette () {
  const page = lire('apps/reservation-directe/index.html')
  const main = page.match(/<main[\s\S]*?<\/main>/)
  assert.ok(main, 'la page n a plus de <main>')
  return new JSDOM(`<!doctype html><body>${main[0]}</body>`)
}

async function monterVue (opts = {}) {
  const dom = squelette()
  const { window } = dom
  global.window = window; global.document = window.document; global.CustomEvent = window.CustomEvent
  const V = await import('../shared/reservation-directe-vue.js')
  const appels = []
  const journal = { copies: [], ouverts: [], confirmations: [] }
  let liste = opts.liste || LISTE()
  const api = {
    lister: async () => {
      appels.push(['GET'])
      if (opts.listerEchoue) throw Object.assign(new Error('x'), { status: 500, code: 'indisponible' })
      return liste
    },
    envoyer: async (methode, bien, corps) => {
      appels.push([methode, bien, corps])
      if (opts.refus) throw Object.assign(new Error(opts.refus), { status: 400, code: opts.refus })
      return opts.reponse || { ok: true }
    }
  }
  const racineEl = window.document.querySelector('[data-bind="racine"]')
  const vue = V.monter({
    racine: racineEl, api, t, esc,
    copier: async (x) => { if (opts.copieEchoue) throw new Error('refus'); journal.copies.push(x) },
    ouvrir: (u) => journal.ouverts.push(u),
    confirmer: (x) => { journal.confirmations.push(x); return opts.confirmer !== false }
  })
  await vue.pret
  const $ = (s) => racineEl.querySelector(s)
  const message = () => { const m = $('[data-bind="message"]'); return m.hidden ? null : { texte: m.textContent, ko: m.className.includes('--ko') } }
  const attendre = () => new Promise(r => setTimeout(r, 0))
  return { window, V, appels, journal, $, racineEl, message, attendre, changerListe: (l) => { liste = l } }
}

// ─── Le rendu : tout l'inventaire de l'ancienne page ────────────────────────
test('le rendu porte chaque information de l ancienne page', async () => {
  const { $, racineEl } = await monterVue()
  const texte = racineEl.textContent.replace(/\s+/g, ' ')
  assert.ok($('[data-bind="etat"]').hidden, 'le « Chargement… » reste affiché')
  assert.equal(racineEl.querySelectorAll('[data-bien]').length, 2)
  assert.match(texte, /Le Nid/)
  assert.match(texte, /80 EUR par nuit · 4 voyageurs/)
  assert.match(texte, /aucun prix de base · 2 voyageurs/, 'un logement sans prix le dit')
  assert.equal($('[data-bien="b1"] .rd-tete .rd-pastille').textContent, '1 lien actif', 'la pastille des liens actifs a disparu')
  assert.match(texte, /ne peut pas vendre/)
  assert.match(texte, /Ce logement est archivé/, 'le motif du blocage n est pas dit en clair')
  // Les quatre conditions, celle du logement choisie.
  const sel = $('[data-politique="b1"]')
  assert.deepEqual([...sel.options].map(o => o.value), ['non_remboursable', 'j14', 'j7', 'flexible_j2'])
  assert.equal(sel.value, 'j7')
  assert.match(texte, /figée sur chaque réservation/, 'l aide des conditions a disparu')
  assert.match(racineEl.innerHTML, /<b>avant<\/b>/, 'le gras de l aide n est plus rendu')
  // La ligne du lien : site, prix, adresse, gestes.
  const l1 = $('[data-lien="l1"]')
  assert.equal(l1.querySelector('[data-champ="label"]').value, 'Site vitrine')
  assert.equal(l1.querySelector('[data-champ="coefficient"]').value, '110')
  assert.match(l1.textContent, /https:\/\/x\.test\/book\/abc/)
  assert.ok(l1.querySelector('[data-copier]') && l1.querySelector('[data-voir]') && l1.querySelector('[data-revoquer]'))
  // La création : sur le logement qui vend, pas sur l'archivé.
  assert.ok($('[data-creer="b1"]'), 'le bouton de création a disparu')
  assert.ok(!$('[data-creer="b2"]'), 'un logement archivé propose encore la création')
  assert.match($('[data-bien="b2"]').textContent, /Réactivez d’abord ce logement/)
  assert.match(texte, /Le coefficient majore ou minore le prix/, 'l aide du coefficient a disparu')
})

test('la pastille compte les liens ACTIFS seulement', async () => {
  // Deux actifs et un révoqué : « 2 liens actifs ». Une mutation qui compterait
  // le révoqué, ou oublierait de passer `n`, rougit ici.
  const l = LISTE()
  l.biens[0].liens = [{ ...LIEN }, { ...LIEN, id: 'l3' }, { ...LIEN, id: 'l4', active: false }]
  const v = await monterVue({ liste: l })
  assert.equal(v.$('[data-bien="b1"] .rd-tete .rd-pastille').textContent, '2 liens actifs')
  l.biens[0].liens = [{ ...LIEN, active: false }]
  const w = await monterVue({ liste: l })
  assert.equal(w.$('[data-bien="b1"] .rd-tete .rd-pastille').textContent, FR['directe.aucun_lien_actif'])
})

test('AUCUN TEXTE EN DUR : sans traductions, il ne reste que les donnees', async () => {
  // ⚠ RÈGLE V5 : tout texte passe par `t`. On rend avec un `t` qui ne rend
  // RIEN : ce qui reste à l'écran doit être la donnée du serveur, et rien
  // d'autre. Une phrase écrite dans le module survivrait ici.
  const dom = squelette()
  global.window = dom.window; global.document = dom.window.document
  const V = await import('../shared/reservation-directe-vue.js')
  const vide = () => ''
  const html = LISTE().biens.map(b => V.carteBien(b, { t: vide, esc })).join('')
  const div = dom.window.document.createElement('div')
  div.innerHTML = html
  let reste = div.textContent
  for (const donnee of ['Le Nid', 'La Cabane', 'https://x.test/book/abc']) reste = reste.split(donnee).join('')
  assert.match(reste, /^[\s%·—]*$/, `du texte en dur reste à l écran : « ${reste.replace(/\s+/g, ' ').trim()} »`)
  // Et pas une seule option, un seul attribut lisible, en dur.
  for (const nom of ['placeholder', 'aria-label', 'title']) {
    for (const el of div.querySelectorAll(`[${nom}]`)) {
      assert.equal(el.getAttribute(nom), '', `un attribut ${nom} est écrit en dur`)
    }
  }
})

test('un compte sans logement n est pas une page blanche', async () => {
  const { $ } = await monterVue({ liste: { biens: [] } })
  const etat = $('[data-bind="etat"]')
  assert.ok(!etat.hidden)
  assert.equal(etat.textContent, FR['directe.aucun_logement'])
})

test('un echec de lecture se voit', async () => {
  const { $ } = await monterVue({ listerEchoue: true })
  const etat = $('[data-bind="etat"]')
  assert.ok(!etat.hidden)
  assert.equal(etat.textContent, FR['directe.erreur_lecture'])
})

// ─── Les gestes ─────────────────────────────────────────────────────────────
test('Copier copie l adresse et le dit ; un refus du navigateur aussi', async () => {
  let v = await monterVue()
  v.$('[data-lien="l1"] [data-copier]').click(); await v.attendre()
  assert.deepEqual(v.journal.copies, ['https://x.test/book/abc'])
  assert.deepEqual(v.message(), { texte: FR['directe.copie'], ko: false })
  v = await monterVue({ copieEchoue: true })
  v.$('[data-lien="l1"] [data-copier]').click(); await v.attendre()
  assert.deepEqual(v.message(), { texte: FR['directe.copie_impossible'], ko: true })
})

test('Apercu ouvre l adresse', async () => {
  const v = await monterVue()
  v.$('[data-lien="l1"] [data-voir]').click(); await v.attendre()
  assert.deepEqual(v.journal.ouverts, ['https://x.test/book/abc'])
})

test('Revoquer demande confirmation ; sans elle, rien ne part', async () => {
  let v = await monterVue({ confirmer: false })
  v.$('[data-lien="l1"] [data-revoquer]').click(); await v.attendre()
  assert.equal(v.journal.confirmations[0], FR['directe.confirmer_revoquer'])
  assert.equal(v.appels.filter(a => a[0] !== 'GET').length, 0, 'une révocation est partie sans confirmation')

  v = await monterVue()
  v.$('[data-lien="l1"] [data-revoquer]').click(); await v.attendre(); await v.attendre()
  assert.deepEqual(v.appels[1], ['PATCH', 'b1', { id: 'l1', active: false }])
  assert.equal(v.appels.filter(a => a[0] === 'GET').length, 2, 'la liste n est pas relue après la révocation')
  assert.deepEqual(v.message(), { texte: FR['directe.revoque'], ko: false })
})

test('Creer un lien envoie le site et le coefficient saisis, puis relit', async () => {
  const v = await monterVue()
  v.$('[data-neuf-label="b1"]').value = 'Mon site'
  v.$('[data-neuf-coef="b1"]').value = '90'
  v.$('[data-creer="b1"]').click(); await v.attendre(); await v.attendre()
  assert.deepEqual(v.appels[1], ['POST', 'b1', { label: 'Mon site', coefficient: '90' }])
  assert.equal(v.appels.filter(a => a[0] === 'GET').length, 2)
  assert.deepEqual(v.message(), { texte: FR['directe.cree'], ko: false })
})

test('un lien cree sur un logement qui ne vend pas : on le dit tout de suite', async () => {
  let v = await monterVue({ reponse: { ok: true, bloquant: 'sans_ecriture_crs' } })
  v.$('[data-creer="b1"]').click(); await v.attendre(); await v.attendre()
  assert.deepEqual(v.message(), { texte: FR['directe.cree'] + ' ' + FR['directe.attention_bloque'], ko: true })
  v = await monterVue({ reponse: { ok: true, bloquant: 'bien_archive' } })
  v.$('[data-creer="b1"]').click(); await v.attendre(); await v.attendre()
  assert.deepEqual(v.message(), { texte: FR['directe.cree'] + ' ' + FR['directe.attention_archive'], ko: true })
})

test('changer les conditions les enregistre', async () => {
  const v = await monterVue()
  const sel = v.$('[data-politique="b1"]')
  sel.value = 'flexible_j2'
  sel.dispatchEvent(new v.window.Event('change', { bubbles: true })); await v.attendre(); await v.attendre()
  assert.deepEqual(v.appels[1], ['POST', 'b1', { action: 'politique', politique: 'flexible_j2' }])
  assert.deepEqual(v.message(), { texte: FR['directe.conditions_enregistrees'], ko: false })
})

test('UN REFUS NE LAISSE PAS L ECRAN SUR LA VALEUR REFUSEE : message traduit, liste relue', async () => {
  // ⚠ Constat de revue de l'ancienne page : un échec laissait le sélecteur sur
  // le choix rejeté — l'hôte lisait « Flexible » pendant que la base vendait
  // en non remboursable.
  const v = await monterVue({ refus: 'titulaire_uniquement' })
  const sel = v.$('[data-politique="b1"]')
  sel.value = 'flexible_j2'
  sel.dispatchEvent(new v.window.Event('change', { bubbles: true })); await v.attendre(); await v.attendre()
  assert.deepEqual(v.message(), { texte: FR['directe.erreur_titulaire_uniquement'], ko: true })
  assert.equal(v.appels.filter(a => a[0] === 'GET').length, 2, 'la liste n est pas relue après un refus')
  assert.equal(v.$('[data-politique="b1"]').value, 'j7', 'le sélecteur reste sur la valeur refusée')
})

test('un refus sans phrase connue dit « enregistrement impossible », jamais le code', async () => {
  const v = await monterVue({ refus: 'rien_a_modifier' })
  v.$('[data-creer="b1"]').click(); await v.attendre(); await v.attendre()
  assert.deepEqual(v.message(), { texte: FR['directe.erreur_enregistrement'], ko: true })
})

test('UNE MODIFICATION DE CHAMP NE REPEINT PAS LA PAGE', async () => {
  // ⚠ Constat de revue de l'ancienne page : chaque `change` rechargeait tout —
  // l'étiquette qu'on tapait sur un AUTRE logement disparaissait.
  const v = await monterVue()
  v.$('[data-neuf-label="b1"]').value = 'en cours de frappe'
  const champ = v.$('[data-lien="l1"] [data-champ="coefficient"]')
  champ.value = '120'
  champ.dispatchEvent(new v.window.Event('change', { bubbles: true })); await v.attendre(); await v.attendre()
  assert.deepEqual(v.appels[1], ['PATCH', 'b1', { id: 'l1', coefficient: '120' }])
  assert.equal(v.appels.filter(a => a[0] === 'GET').length, 1, 'la page a été relue après un changement de champ')
  assert.equal(v.$('[data-neuf-label="b1"]').value, 'en cours de frappe', 'la saisie en cours a été effacée')
  assert.deepEqual(v.message(), { texte: FR['directe.modifie'], ko: false })
})

test('un lien revoque n a plus de gestes et ses champs sont grises', async () => {
  const l = LISTE()
  l.biens[0].liens = [{ ...LIEN, active: false }]
  const v = await monterVue({ liste: l })
  const ligne = v.$('[data-lien="l1"]')
  assert.match(ligne.textContent, /révoqué/)
  assert.equal(ligne.querySelectorAll('button').length, 0)
  assert.ok(ligne.querySelector('[data-champ="label"]').disabled && ligne.querySelector('[data-champ="coefficient"]').disabled)
})

// ─── La page V5 ─────────────────────────────────────────────────────────────
test('la page est en V5 : socle V5, menu ≡, plus d ancien menu ni de vieille feuille', () => {
  const page = lire('apps/reservation-directe/index.html')
  assert.match(page, /\/shared\/theme\.css/)
  assert.match(page, /\/shared\/ui\.css/)
  assert.match(page, /\/shared\/nav\.js/)
  assert.match(page, /HSNav\.renderMenu\(/)
  assert.match(page, /HSNav\.render\(\{ peutLire \}\)/)
  assert.match(page, /from '\/shared\/reservation-directe-vue\.js'/)
  assert.ok(!/\/public\/style\.css/.test(page), 'la page charge encore l ancienne feuille')
  assert.ok(!/renderSidebar|components\/sidebar/.test(page), 'la page charge encore l ancien menu latéral')
  // ⚠ ELLE RESTE NON DÉLÉGABLE (tests/pages-non-delegables.test.js le garde
  // aussi) : le refus part AVANT la session, donc avant toute lecture.
  assert.ok(page.indexOf('exigerCompteProprePage({') < page.indexOf('requireAuth()'))
  // Aucun hexa, aucun emoji (l'ancien titre portait un pictogramme de lien).
  // `Emoji_Presentation` et non `Extended_Pictographic` : le ⚠ des commentaires
  // du dépôt est un caractère texte, pas un emoji affiché.
  assert.ok(!/#[0-9a-f]{3,6}\b/i.test(page.replace(/href="[^"]*"/g, '')), 'un hexa dans la page')
  assert.ok(!/\p{Emoji_Presentation}/u.test(page), 'un emoji dans la page')
})

test('le module ne lit et n ecrit aucun stockage du navigateur', () => {
  // ⚠ Des liens de VENTE (case performance, point 3) : un lien révoqué ne doit
  // jamais réapparaître depuis une copie.
  const src = lire('shared/reservation-directe-vue.js') + lire('apps/reservation-directe/index.html')
  assert.ok(!/localStorage|sessionStorage|caches\.open|indexedDB/.test(src))
})
