// tests/prix-i18n.test.js — « Prédiction de prix » dans la langue de l'hôte
// (pages V5, lot 3b ; docs/specs/spec-pages-v5-prix.md §10).
//
// Ce que ce fichier tient, sur la page MONTÉE dans ~150 états
// (tests/outils/prix-scenarios.js) :
//   1. AUCUN TEXTE EN DUR. Rendue par un moteur qui affiche chaque clé
//      `[clé]` avec ses variables, la page ne montre que des clés, des
//      données et ce qu'`Intl` écrit lui-même. Ce que le MOTEUR écrit (motifs,
//      segments, noms des périodes, raisons du prix de départ) passe par le
//      dictionnaire depuis le lot 3c (décision de Thierry du 20 décembre
//      2026) : il est jugé comme le reste.
//   2. EN ANGLAIS, PAS UN MOT FRANÇAIS de la page : aucun caractère accentué
//      hors des données, aucune clé brute — détail du prix de départ compris.
//   3. EN ESPAGNOL, AUCUNE PHRASE FRANÇAISE du dictionnaire.
//   4. Chaque clé employée existe dans les trois langues, et chaque clé yp.*
//      sert.
//   5. Mêmes variables, même gras, mêmes pluriels dans les trois langues.
//   6. Une donnée piégée ne devient jamais un élément du document.
//   7. Sans traductions, le gabarit garde son français — celui du dictionnaire.
//   8. Les accords du français, les dates en lettres, le titre du mois.
//
// La parité du français avec la page d'AVANT, au caractère, a été mesurée une
// fois (spec §10.6, tests/outils/prix-parite.js) : la page d'avant n'est plus
// dans l'arbre.
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { JSDOM } = require('jsdom')
const { scenarios, monter, pilote } = require('./outils/prix-scenarios')
const { evaluerModule } = require('./outils/banc-page')

const RACINE = path.join(__dirname, '..')
const lire = f => fs.readFileSync(path.join(RACINE, f), 'utf8')
const SRC = lire('apps/yield/prix.html')
const MODULE_DEPART = lire('shared/prix-depart-jours.js')
const DICO = Object.fromEntries(['fr', 'en', 'es'].map(l => [l, JSON.parse(lire(`shared/i18n/${l}.json`))]))
const CLES_YP = Object.keys(DICO.fr).filter(k => k.startsWith('yp.'))

// ─── Ce que le MOTEUR écrit ──────────────────────────────────────────────────
// ⚠ IL N'EST NI ÔTÉ NI MARQUÉ (lot 3c) : il passe par le dictionnaire, donc le
// moteur des crochets l'écrit en clés comme le reste. Un « Pas de comparable »
// écrit EN DUR dans la page reste donc visible (revue du lot 3b, constat 2).
//
// Les données des scénarios : des mots d'aucune langue, relevés UN PAR UN dans
// le fichier des scénarios (« Qresume1 », « Qpreuve2 »…) — et non plus « tout
// mot qui commence par Q », qui laissait passer « Quotidien » écrit en dur.
// Puis les noms des logements, et les marques.
// (Les noms des logements sans frontière de mot : les options du sélecteur se
// suivent sans blanc, « LoftChalet ».)
// (Sans frontière de mot non plus : deux éléments voisins collent leurs
// textes, « Qdetail2Qcouche ». Les plus longs d'abord.)
const JETONS = [...new Set([...lire('tests/outils/prix-scenarios.js').matchAll(/'(Q[A-Za-z0-9]+)'/g)].map(m => m[1]))]
  .sort((a, b) => b.length - a.length)
const JETON = new RegExp(`${JETONS.join('|')}|Loft|Chalet`, 'g')
// Les marques, que les traductions écrivent elles-mêmes (« YieldFlow va… »).
// ⚠ Le test des crochets ne les ôte PAS : sous crochets, aucune traduction ne
// les écrit, donc une marque visible y serait écrite en dur.
const MARQUES = /\bYieldFlow\b|\bHôteSmart\b|\bRevPAR\b|\bAirbnb\b|\bBooking\b/g
const sansJetons = s => String(s).replace(JETON, ' ')
const sansDonnees = s => sansJetons(s).replace(MARQUES, ' ')
// Toute la photo, sauf le détail du prix de départ (jugé à part) ; sans les
// étiquettes que l'outil pose devant un attribut (« title= ») ou une alerte
// (« alert: »).
// ⚠ ET LE DÉTAIL DU PRIX DE DÉPART AVEC (lot 3c) : ses raisons sont traduites.
const tout = p => [p.texte, ...p.attributs.map(a => a.replace(/^(title|aria-label|placeholder)=/, '')),
  ...p.messages.filter(m => !m.startsWith('ERREUR')).map(m => m.replace(/^alert:/, '')), ...(p.depart || [])].join(' ¦ ')
// Le premier morceau du détail du prix de départ : le libellé de la page —
// avant les raisons (« · ») et avant le motif du calcul (« : »).
const tetesDepart = p => (p.depart || []).map(d => d.split(' · ')[0].split(':')[0])

let rendus = {}
async function rendu (langue, o = {}) {
  const cle = langue + (o.dictionnaires ? '-crochets' : '')
  rendus[cle] = rendus[cle] || await scenarios({ langue, ...o })
  return rendus[cle]
}

// ─── 1. Aucun texte en dur ───────────────────────────────────────────────────
// ⚠ LA CLÉ GARDE SES VARIABLES : `[yp.ca] {montant}`. Un texte en dur glissé
// dans une variable (« contre » écrit dans le JS) reste donc visible.
function crochets () {
  const fr = DICO.fr
  return Object.fromEntries(Object.entries(fr).map(([k, v]) => {
    const vars = [...new Set([...v.matchAll(/\{(\w+)(?=[},])/g)].map(m => m[1]))]
    return [k, [`[${k}]`, ...vars.map(x => `{${x}}`)].join(' ')]
  }))
}
// Ce qu'`Intl` écrit en anglais : mois et jours (longs et courts), et les mots
// d'une date avec son heure. Relevé sur Intl lui-même.
const INTL_EN = new Set()
for (let m = 0; m < 12; m++) for (const f of ['long', 'short']) {
  INTL_EN.add(new Intl.DateTimeFormat('en', { month: f, timeZone: 'UTC' }).format(new Date(Date.UTC(2026, m, 15))).replace(/\.$/, ''))
}
for (let j = 0; j < 7; j++) for (const f of ['long', 'short']) {
  INTL_EN.add(new Intl.DateTimeFormat('en', { weekday: f, timeZone: 'UTC' }).format(new Date(Date.UTC(2026, 0, 4 + j, 12))))
}
for (const mot of new Intl.DateTimeFormat('en', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit', timeZone: 'UTC' })
  .format(new Date('2026-12-01T13:05:00Z')).split(/[^\p{L}]+/u).filter(Boolean)) INTL_EN.add(mot)
INTL_EN.add('AM'); INTL_EN.add('PM')
// « A and B » : la liste, écrite par Intl.ListFormat.
for (const mot of new Intl.ListFormat('en', { style: 'long', type: 'conjunction' }).format(['x', 'y']).split(/[^\p{L}]+/u).filter(m => m.length > 1)) INTL_EN.add(mot)

test('LE TEST QUI COMPTE : aucun texte en dur — chaque mot affiché est une clé, une donnée ou Intl, moteur compris', async () => {
  const D = crochets()
  const photos = await rendu('en', { dictionnaires: { fr: D, en: D, es: D } })
  assert.ok(photos.length >= 140, `${photos.length} photos`)
  const durs = new Map()
  for (const p of photos) {
    // Une erreur de la page invaliderait tout le reste : elle est un rouge.
    assert.deepEqual(p.messages.filter(m => m.startsWith('ERREUR')), [], p.nom)
    const reste = sansJetons(tout(p)).replace(/\[[a-z]+\.[a-z0-9_]+\]/g, ' ')
    for (const mot of reste.split(/[^\p{L}]+/u).filter(Boolean)) {
      if (INTL_EN.has(mot)) continue
      if (!durs.has(mot)) durs.set(mot, p.nom)
    }
    // Le libellé du détail du prix de départ, lui aussi.
    for (const t of tetesDepart(p)) assert.match(t, /^\[yp\.depart_[a-z_]+\]/, `${p.nom} : ${t}`)
  }
  assert.deepEqual([...durs].map(([m, n]) => `${m} (${n})`), [], 'mots écrits en dur')
})

// ─── 2 et 3. L'anglais et l'espagnol ────────────────────────────────────────
const CLE_BRUTE = /\b(yp|yfe|yfm|yfnav|nav|ym|ymt|ymq|ymnt|ymnq|ymr|yms|ymf|ymfa|ymv|ymvc|ymc)\.[a-z0-9_]+\b/

test('LE TEST QUI COMPTE : en anglais, aucun mot français ni aucune clé brute', async () => {
  const photos = await rendu('en')
  for (const p of photos) {
    assert.deepEqual(p.messages.filter(m => m.startsWith('ERREUR')), [], p.nom)
    const x = sansDonnees(tout(p))
    assert.doesNotMatch(x, CLE_BRUTE, p.nom)
    const accent = /[àâçéèêëîïôûùüœ][\p{L}]*|[\p{L}]*[àâçéèêëîïôûùüœ]/iu.exec(x)
    assert.equal(accent, null, `${p.nom} : « ${accent && x.slice(Math.max(0, accent.index - 50), accent.index + 30)} »`)
    for (const t of tetesDepart(p)) assert.doesNotMatch(t, /[àâçéèêëîïôûùüœ]/i, `${p.nom} : ${t}`)
  }
})

// ⚠ LES MORCEAUX FIXES DES PHRASES FRANÇAISES, variables et gras ôtés, et les
// cas d'un pluriel dépliés. Huit caractères au moins : en deçà, un mot peut
// s'écrire pareil dans deux langues (le test des crochets tient le reste).
// ⚠ ET CEUX DU MOTEUR (lot 3c) : motifs, segments, noms des périodes.
const CLES_MOTEUR = Object.keys(DICO.fr).filter(k => /^(ym|ymt|ymq|ymnt|ymnq|ymr|yms|ymf|ymfa|ymv|ymvc|ymc)\./.test(k))
const FRAGMENTS_FR = [...new Set([...CLES_YP, ...CLES_MOTEUR].flatMap(k => {
  const v = DICO.fr[k]
  const cas = /\{\w+,\s*plural,/.test(v) ? [...v.matchAll(/(?:=\d+|\w+)\s*\{([^{}]*)\}/g)].map(m => m[1]).concat(v.replace(/\{\w+,\s*plural,(?:[^{}]|\{[^{}]*\})*\}/g, '|')) : [v]
  return cas.flatMap(c => c.split(/\{[^}]*\}|\*\*|#|\|/)).map(x => x.trim())
// Un mot seul s'écrit parfois pareil dans deux langues (« comparable ») : un
// fragment compte s'il a deux mots, ou douze caractères.
}).filter(x => (x.includes(' ') ? x.length >= 8 : x.length >= 12) && /\p{L}/u.test(x)))]

test('LE TEST QUI COMPTE : en espagnol, aucune phrase française du dictionnaire, aucune clé brute', async () => {
  assert.ok(FRAGMENTS_FR.length > 150, `${FRAGMENTS_FR.length} fragments`)
  const photos = await rendu('es')
  for (const p of photos) {
    assert.deepEqual(p.messages.filter(m => m.startsWith('ERREUR')), [], p.nom)
    const x = sansDonnees(tout(p))
    assert.doesNotMatch(x, CLE_BRUTE, p.nom)
    const fr = FRAGMENTS_FR.find(f => x.includes(f))
    assert.equal(fr, undefined, `${p.nom} : « ${fr} »`)
    for (const t of tetesDepart(p)) assert.ok(!FRAGMENTS_FR.some(f => t.includes(f)), `${p.nom} : ${t}`)
  }
})

// ─── 4. Les clés ─────────────────────────────────────────────────────────────
test('chaque clé employée existe dans les trois langues, et chaque clé yp.* sert', () => {
  const sources = SRC + MODULE_DEPART
  // Entre guillemets dans le script, ou après « : » dans un `data-i18n-attr`.
  const employees = new Set([...sources.matchAll(/['"`:]((?:yp|yfe|yfm|yfnav)\.[a-z0-9_]+)(?=['"`;])/g)].map(m => m[1]))
  // Les familles composées par la page : leurs membres, un à un.
  for (let i = 1; i <= 5; i++) employees.add(`yfe.niveau_${i}`)
  for (let j = 0; j < 7; j++) employees.add(`yp.jours_pl_${j}`)
  for (const c of ['one', 'two', 'few', 'other']) employees.add(`yp.ordinal_${c}`)
  assert.ok(sources.includes('t(`yfe.niveau_${NUMERO[niveau]}`)') && sources.includes('t(`yp.jours_pl_${j}`)')
    && sources.includes("t(`yp.ordinal_${['one', 'two', 'few'].includes(cat) ? cat : 'other'}`)"), 'les familles composées le sont bien ainsi')
  for (const k of employees) for (const l of ['fr', 'en', 'es']) assert.ok(k in DICO[l], `${k} absente de ${l}.json`)
  const inutiles = CLES_YP.filter(k => !employees.has(k))
  assert.deepEqual(inutiles, [], 'clés yp.* que la page n’emploie pas')
})

// ─── 5. Mêmes variables, même gras ──────────────────────────────────────────
test('chaque clé yp.* a les mêmes variables, le même gras et les mêmes pluriels dans les trois langues', () => {
  const forme = v => ({
    vars: [...new Set([...v.matchAll(/\{(\w+)(?=[},])/g)].map(m => m[1]))].sort().join(','),
    gras: (v.match(/\*\*/g) || []).length > 0,
    pluriels: [...v.matchAll(/\{(\w+),\s*plural,/g)].map(m => m[1]).sort().join(',')
  })
  for (const k of CLES_YP) {
    const fr = forme(DICO.fr[k])
    for (const l of ['en', 'es']) {
      const x = forme(DICO[l][k])
      assert.equal(x.vars, fr.vars, `${k} (${l}) : variables`)
      assert.equal(x.gras, fr.gras, `${k} (${l}) : gras`)
      // Un pluriel français peut ne pas en être un ailleurs (« {n} closed ») :
      // ce qui compte, c'est que chaque variable du français soit passée.
      if (x.pluriels) assert.ok(fr.vars.split(',').includes(x.pluriels.split(',')[0]), `${k} (${l}) : pluriel sur une variable inconnue`)
    }
  }
})

// ─── 6. Données piégées ──────────────────────────────────────────────────────
test('LE TEST QUI COMPTE : une donnée piégée ne devient jamais un élément', async () => {
  const P = '<i class="piege">x</i>'
  const p = await monter({
    pilote: () => ({ status: 200, body: { pilote: 'calendrier', peut_basculer: false, raison: P } }),
    modePilote: 'yieldflow',
    marche: 'lisible',
    transformer: d => ({
      ...d,
      // Chaque nuit porte un libellé piégé : l'en-tête de chaque groupe le montre.
      nuits: d.nuits.map(n => ({ ...n, libelle: P, jour_semaine: n.jour_semaine && P,
        etiquette: n.etiquette_corrigee ? `Haut · ${P}` : n.etiquette,
        couches: (n.couches || []).map(c => ({ ...c, resume: P, detail: P })),
        prime_exceptionnel: n.prime_exceptionnel && { ...n.prime_exceptionnel, resume: P, preuve_autre_jour: n.prime_exceptionnel.preuve_autre_jour && { ...n.prime_exceptionnel.preuve_autre_jour, jour_preuve: P } },
        releve_n1: n.releve_n1 && { ...n.releve_n1, resume: P } })),
      grille: { ...d.grille,
        base: { ...d.grille.base, ordre_rompu: [P], niveaux: d.grille.base.niveaux.map(x => ({ ...x, confondu_avec: x.confondu_avec && P })) },
        positions: { ...d.grille.positions, vacances_zone_du_bien: { ...d.grille.positions.vacances_zone_du_bien, reference_empruntee: P } },
        positions_jour: { ...d.grille.positions_jour, [`hors_vacances|${P}`]: { fiable: true, niveau: 'Haut', indice: 3 } } },
      sejours: { annee: d.sejours.annee.map(s => s && { ...s, canal: P, statut: P }), n1: d.sejours.n1 }
    })
  })
  try {
    for (const tr of p.$$('tr.cliquable')) { const x = p.$(`#d-${tr.dataset.jour}`); if (x) x.hidden = false }
    const m = p.$('#yp-marche'); m.open = true; m.dispatchEvent(new p.w.Event('toggle')); await p.attendre()
    assert.equal(p.$$('.piege').length, 0, 'aucun élément injecté')
    assert.ok(p.d.querySelector('main').textContent.includes('<i class="piege">'), 'la donnée s’affiche en texte')
    assert.ok(p.$('#yp-etat').title.includes('<i class="piege">'), 'la raison du serveur aussi, en texte')
  } finally { p.fermer() }
})

// ─── 7. Le gabarit garde son français ───────────────────────────────────────
test('le texte de repli du gabarit est, au caractère, la valeur française de sa clé', () => {
  const dom = new JSDOM(SRC)
  const d = dom.window.document
  const vus = []
  for (const el of d.querySelectorAll('main [data-i18n]')) {
    vus.push(el.dataset.i18n)
    assert.equal(el.textContent, DICO.fr[el.dataset.i18n], el.dataset.i18n)
  }
  for (const el of d.querySelectorAll('main [data-i18n-attr]')) {
    for (const paire of el.dataset.i18nAttr.split(';')) {
      const [attr, cle] = paire.split(':').map(s => s.trim())
      vus.push(cle)
      // L'onglet YieldFlow est rempli par le JS : il n'a pas de repli.
      if (el.hasAttribute(attr)) assert.equal(el.getAttribute(attr), DICO.fr[cle], cle)
    }
  }
  assert.ok(vus.includes('yfnav.prediction') && vus.includes('yp.ev_lien') && vus.includes('yp.mois_prec'), vus.join(', '))
  dom.window.close()
})

test('sans dictionnaires, le gabarit garde son français et l’écran travaille', async () => {
  const p = await monter({ panneI18n: true })
  try {
    assert.equal(p.texte('h1'), 'Prédiction de prix')
    assert.equal(p.texte('#yp-ouvrir-ev'), 'Quand vos prix bougent')
    assert.ok(p.$('#yp-contenu .yp-table'), 'le mois est peint')
  } finally { p.fermer() }
})

// ⚠ SANS TEXTES, AUCUNE ÉCRITURE (décision de Thierry, 20 décembre 2026 ;
// revue du lot 3b, constat 1). Les avertissements s'afficheraient en clés
// brutes : l'hôte confirmerait sans lire. Chaque geste qui écrit un prix est
// essayé ici, par l'interface : aucun panneau ne s'ouvre, aucune confirmation
// n'est demandée, et rien ne part au serveur — pas même la lecture qui prépare
// une écriture.
test('LE TEST QUI COMPTE : sans dictionnaires, aucun prix ne peut être modifié — bandeau en français, consultation entière', async () => {
  const appels = []
  const calendrier = { save: async (...a) => { appels.push(['save', ...a]) }, retirerPrixHote: async (...a) => { appels.push(['retirer', ...a]) } }
  // La grille n'est lue que par un geste ; le pilote, au chargement — sauf la
  // lecture qui prépare une écriture (`fenetre_type=`).
  const versLeServeur = p => p.journal.fetch.filter(f => /\/api\/yield-grille/.test(f.url)
    || (/\/api\/yield-pilote/.test(f.url) && (f.methode !== 'GET' || /fenetre_type=/.test(f.url))))
  // La panne des dictionnaires est journalisée par la page ; rien d'autre.
  const autresErreurs = p => p.journal.erreurs.map(String).filter(e => !e.startsWith('[yield-prix] i18n'))
  const bandeau = p => {
    const b = p.$('#yp-sans-textes')
    assert.ok(b && !b.hidden, 'le bandeau est visible')
    assert.equal(b.textContent, DICO.fr['yp.sans_textes'])
  }
  // Sous YieldFlow : désactiver, la fenêtre, la grille (fixer et remettre au
  // calcul), le ✎ et son retrait.
  let p = await monter({ panneI18n: true, calendrier })
  try {
    bandeau(p)
    assert.ok(p.$('#yp-contenu .yp-table'), 'le mois est peint')
    await p.cliquer(p.$('#yp-etat'))
    assert.ok(!p.$('#yp-des-valider'), 'pas de confirmation de désactivation')
    await p.changer(p.$('#yp-fen-valeur'), '60'); await p.cliquer(p.$('#yp-fen-enregistrer'))
    assert.ok(!p.$('#yp-retrait-valider'))
    await p.cliquer(p.$('.yp-niv-edit')); assert.ok(!p.$('#yp-geste-prix'), 'pas de saisie dans la grille')
    await p.cliquer(p.$('.yp-niv-x')); assert.ok(!p.$('#yp-geste-appliquer'), 'pas de remise au calcul')
    await p.cliquer(p.$('[data-editer]')); assert.ok(!p.$('.yp-saisie'), 'pas de ✎')
    await p.cliquer(p.$('[data-retirer]'))
    assert.deepEqual(p.journal.confirmations, [], 'aucune confirmation demandée')
    assert.deepEqual(versLeServeur(p), [])
    assert.deepEqual(appels, [])
    assert.deepEqual(autresErreurs(p), [])
  } finally { p.fermer() }
  // Sous le calendrier : activer, au clic — et par le lien du calendrier
  // (`?activer=1`), qui ouvre la confirmation tout seul.
  for (const url of [undefined, 'https://hs.test/apps/yield/prix?bien=B1&activer=1']) {
    p = await monter({ panneI18n: true, calendrier, url, modePilote: 'calendrier', pilote: () => ({ status: 200, body: pilote('calendrier') }) })
    try {
      bandeau(p)
      if (!url) await p.cliquer(p.$('#yp-etat'))
      assert.ok(!p.$('#yp-act-valider'), `pas de confirmation d'activation (${url || 'clic'})`)
      assert.deepEqual(versLeServeur(p), [])
      assert.deepEqual(autresErreurs(p), [])
    } finally { p.fermer() }
  }
})

// ─── 8. Les accords, les dates, le mois ─────────────────────────────────────
test('le français garde ses accords : une nuit, deux nuits ; elle, elles ; le 1er', async () => {
  const photos = await rendu('fr')
  const t = photos.map(tout).join(' ¦ ')
  for (const attendu of [
    '30 nuits', '1 nuit fermée à la vente — aucun prix ne s’y vend.', '2 nuits fermées à la vente',
    '1 nuit au-delà de la fenêtre de vente pilotée par YieldFlow. Ce n’est pas une fermeture : la fenêtre glisse chaque jour et elle s’ouvrira seule, le 1er',
    'et elles s’ouvriront seules, la première le 1er', '1 nuit non renseignée : votre calendrier ne va pas jusque-là, personne n’a encore dit si elle était ouverte.',
    '1 mois glissant', '120 jours glissants', '3 nuits en vente sortent de la fenêtre', '1 nuit en vente sort de la fenêtre',
    'Elle sera retirée de la vente', '1 nuit retirée de la vente ; YieldFlow la rouvrira', '1 nuit va changer de prix', 'YieldFlow l’enverra aux plateformes',
    'sauf les samedis et vendredis', '3 jours avant le début du mois'
  ]) assert.ok(t.includes(attendu), `« ${attendu} »`)
  assert.doesNotMatch(t, /\(s\)/, 'plus aucun pluriel fait à la main')
  assert.doesNotMatch(t, /\b\d{2}\/\d{2}\/\d{4}\b/, 'plus aucune date en chiffres seuls')
})

test('la page écrit ses dates, ses jours et ses ordinaux dans la langue de l’hôte', async () => {
  const fr = (await rendu('fr')).map(tout).join(' ¦ ')
  const en = (await rendu('en')).map(tout).join(' ¦ ')
  const es = (await rendu('es')).map(tout).join(' ¦ ')
  assert.match(fr, /prouvé le vendredi \d+ [a-zéû]+\.? \d{4}/)
  assert.match(en, /proven on Friday [A-Z][a-z]{2} \d+, \d{4}/)
  assert.match(es, /probado el viernes \d+ [a-z]{3,4}\.? \d{4}/)
  assert.match(fr, /— 3e \(et non 2e\) de sa période/)
  assert.match(en, /— 3rd \(not 2nd\) of its period/)
  assert.match(es, /— 3ª \(y no 2ª\) de su periodo/)
  assert.ok(en.includes('Saturdays') && es.includes('sábados'), 'les jours au pluriel')
  assert.ok(en.includes('High · Saturday') && es.includes('Alto · sábado'), 'l étiquette du moteur, traduite par ses deux noms')
})

test('un titre de mois porte une seule majuscule, en tête — « Diciembre de 2026 », jamais « Diciembre De 2026 »', async () => {
  assert.doesNotMatch(SRC.replace(/\/\*[\s\S]*?\*\//g, ''), /#yp-mois \{[^}]*capitalize/)
  const p = await monter({ langue: 'es' })
  try {
    const titre = p.texte('#yp-mois')
    assert.match(titre, /^[A-ZÁÉÍÓÚ][a-záéíóúñ]+ de \d{4}$/, titre)
  } finally { p.fermer() }
})
