// tests/yield-moteur-i18n.test.js — CE QUE LE MOTEUR ÉCRIT, DANS LA LANGUE DE
// L'HÔTE (lot 3c, décisions de Thierry du 20 décembre 2026 : les motifs, les
// segments, les noms des périodes « avec les noms », et les raisons du prix de
// départ ; les noms alignés sur Événements, en français aussi).
//
// Ce fichier tient :
//   1. LE FRANÇAIS DES MODULES EST LA SOURCE : `fr.json` en porte la copie
//      exacte, au caractère (motifs, fériés, vacances, dates commerciales).
//   2. Chaque clé existe en anglais et en espagnol, non vide, avec les mêmes
//      variables.
//   3. Les tables couvrent ce que le moteur envoie : chaque férié de
//      lib/yield/jours-feries.js, chaque date commerciale de
//      lib/yield/dates-commerciales.js, chaque nom de vacances officiel.
//   4. Sans `t`, le rendu d'avant ; une clé absente retombe sur le français,
//      jamais sur la clé.
//   5. Les raisons du prix de départ : rendues en français par le dictionnaire,
//      elles sont AU CARACTÈRE les phrases d'avant.
//   6. `nomDuMoteur` : les noms posés par le moteur, dans les trois langues ;
//      un événement de l'hôte n'est jamais traduit.
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

const RACINE = path.join(__dirname, '..')
const lire = f => fs.readFileSync(path.join(RACINE, f), 'utf8')
const DICO = Object.fromEntries(['fr', 'en', 'es'].map(l => [l, JSON.parse(lire(`shared/i18n/${l}.json`))]))
// Un `t` comme celui des pages : la valeur du dictionnaire, ses variables
// remplacées ; une clé absente rend la clé.
const tDe = d => (k, v = {}) => (k in d ? d[k].replace(/\{(\w+)\}/g, (x, n) => (n in v ? String(v[n]) : x)) : k)
const T = { fr: tDe(DICO.fr), en: tDe(DICO.en), es: tDe(DICO.es) }

let M, F, N, D
test.before(async () => {
  M = await import(path.join(RACINE, 'shared/yield-motifs.js'))
  F = await import(path.join(RACINE, 'shared/yield-libelles-feries.js'))
  N = await import(path.join(RACINE, 'shared/yield-noms-moteur.js'))
  D = await import(path.join(RACINE, 'shared/prix-depart-jours.js'))
})
const textes = () => ({ ...M.textesFrancais(), ...F.textesFrancais(), ...N.textesFrancais() })

// ─── 1 et 2 ──────────────────────────────────────────────────────────────────
test('LE TEST QUI COMPTE : fr.json porte AU CARACTÈRE le français des modules du moteur', () => {
  const x = textes()
  assert.ok(Object.keys(x).length > 250, `${Object.keys(x).length} textes`)
  const ecarts = Object.entries(x).filter(([k, v]) => DICO.fr[k] !== v).map(([k]) => k)
  assert.deepEqual(ecarts, [], 'clés absentes de fr.json ou différentes du module')
})

test('chaque clé du moteur existe en anglais et en espagnol, non vide, avec les mêmes variables', () => {
  const vars = s => [...String(s).matchAll(/\{(\w+)\}/g)].map(m => m[1]).sort().join(',')
  const cles = [...Object.keys(textes()), ...Object.keys(DICO.fr).filter(k => /^yp\.(dr|dm)_/.test(k))]
  for (const k of cles) {
    for (const l of ['en', 'es']) {
      assert.ok(typeof DICO[l][k] === 'string' && DICO[l][k].trim(), `${k} absente ou vide en ${l}`)
      assert.equal(vars(DICO[l][k]), vars(DICO.fr[k]), `${k} (${l}) : variables`)
    }
  }
})

test('aucune clé du moteur en trop dans les dictionnaires : chacune vient d’un module', () => {
  const x = textes()
  const prefixes = /^(ym|ymt|ymq|ymnt|ymnq|ymr|yms|ymf|ymfa|ymv|ymvc|ymc)\./
  const orphelines = Object.keys(DICO.fr).filter(k => prefixes.test(k) && !(k in x))
  assert.deepEqual(orphelines, [])
})

// ─── 3. Les tables couvrent le moteur ───────────────────────────────────────
test('LE TEST QUI COMPTE : chaque férié du moteur a sa clé, et ses noms dans les trois langues', () => {
  const { joursFeriesDeLAnnee } = require('../lib/yield/jours-feries')
  const noms = new Set()
  for (const an of [2026, 2027, 2028]) for (const nom of joursFeriesDeLAnnee(an).values()) for (const n of String(nom).split(' et ')) noms.add(n)
  assert.equal(noms.size, 11, [...noms].join(', '))
  for (const nom of noms) {
    const cle = F.CLE_FERIE[nom]
    assert.ok(cle, `${nom} sans clé`)
    for (const l of ['en', 'es']) {
      assert.notEqual(F.titreFerie(nom, T[l]), F.titreFerie(nom), `${nom} : le nom n’est pas traduit en ${l}`)
      assert.notEqual(F.titrePont(nom, T[l]), F.titrePont(nom), `${nom} : le pont n’est pas traduit en ${l}`)
      assert.notEqual(F.titreWeekEnd(nom, T[l]), F.titreWeekEnd(nom), `${nom} : le week-end n’est pas traduit en ${l}`)
    }
  }
})

test('chaque date commerciale du moteur a son nom, le même en français', () => {
  // ⚠ LA LISTE DU MOTEUR ELLE-MÊME (revue du lot 3c, constat 4 : la première
  // version lisait le fichier par une expression régulière, et sa dernière
  // assertion appelait une fonction qui n'existe pas).
  const DC = require('../lib/yield/dates-commerciales')
  const cles = DC.DATES.map(d => [d.cle, d.nom])
  assert.ok(cles.length >= 3, `${cles.length} dates relevées`)
  assert.deepEqual(Object.keys(N.COMMERCIALES).sort(), cles.map(c => c[0]).sort())
  for (const [cle, nom] of cles) {
    assert.equal(N.COMMERCIALES[cle], nom)
    assert.equal(N.nomCommercial(`commercial:${cle}`, nom, T.fr), nom)
    for (const l of ['en', 'es']) assert.notEqual(N.nomCommercial(`commercial:${cle}`, nom, T[l]), nom, `${cle} en ${l}`)
  }
  // Le segment que le moteur pose sur une occurrence mène à la même clé.
  for (const d of DC.DATES) {
    const occ = DC.occurrences(d, '2026-01-01', '2027-12-31')
    assert.ok(occ.length >= 2, d.cle)
    for (const o of occ) assert.equal(N.nomCommercial(o.segment, o.nom, T.en), DICO.en[`ymc.${d.cle}`], o.segment)
  }
})

test('chaque nom de vacances officiel se reconnaît, et sa clé est celle du nom court du moteur', () => {
  // « Début des Vacances d'Été » : un marqueur d'un jour, présent en production
  // (dette 33 ; revue du lot 3c, constat 1).
  const officiels = ['Vacances de la Toussaint', 'Vacances de Noël', 'Vacances d\'Hiver', 'Vacances de Printemps', 'Vacances d\'Été', 'Pont de l\'Ascension', 'Début des Vacances d\'Été']
  for (const nom of officiels) {
    const cle = N.cleVacances(nom)
    assert.ok(N.VACANCES[cle], `${nom} → ${cle}`)
    assert.equal(N.VACANCES[cle].nom, nom)
    assert.equal(N.nomVacances(nom, T.fr), nom, 'le français ne bouge pas')
    for (const l of ['en', 'es']) assert.notEqual(N.nomVacances(nom, T[l]), nom, `${nom} en ${l}`)
  }
  // Le détail d'un segment de vacances (`nomCourt` du moteur) mène à la même clé.
  const nomCourt = s => String(s || '').replace(/^Vacances\s+(de\s+la\s+|de\s+|d'|du\s+)?/i, '').trim().toLowerCase().replace(/\s+/g, '_')
  assert.ok(lire('lib/yield/reference.js').includes(".replace(/^Vacances\\s+(de\\s+la\\s+|de\\s+|d'|du\\s+)?/i, '')"), 'le nom court du moteur est celui recopié ici')
  // Et le nom court s'écrit en français comme `nomSegment` l'écrivait avant.
  const avant = d => { const p = d.replace(/_/g, ' '); return p.charAt(0).toUpperCase() + p.slice(1) }
  for (const nom of officiels) {
    const detail = nomCourt(nom)
    assert.ok(N.VACANCES[M.cleCourte(detail)], nom)
    assert.equal(N.VACANCES[M.cleCourte(detail)].court, avant(detail), nom)
    assert.equal(M.nomSegment(`vacances_zone_du_bien:${detail}`, T.fr), M.nomSegment(`vacances_zone_du_bien:${detail}`), nom)
  }
  assert.equal(M.nomSegment('vacances_zone_du_bien:noël', T.en), 'School holidays in your zone — Christmas'.replace('School holidays in your zone', DICO.en['yms.vacances_zone_du_bien']))
})

test('un segment d’événement de l’hôte ou de date commerciale s’écrit par son nom seul (revue du lot 3c, constat 2)', () => {
  for (const l of ['fr', 'en', 'es']) {
    assert.equal(M.nomSegment('evenement:festival_jazz', T[l]), 'Festival jazz', l)
    assert.equal(M.nomSegment('commercial:saint_valentin', T[l]), DICO[l]['ymc.saint_valentin'], l)
  }
  assert.equal(M.nomSegment('evenement:festival_jazz'), 'Festival jazz')
  assert.doesNotMatch(M.nomSegment('commercial:saint_valentin'), /commercial/)
})

// ─── 4. Sans `t`, le rendu d'avant ──────────────────────────────────────────
test('sans `t`, chaque fonction rend le français des tables ; une clé absente retombe sur le français', () => {
  const vide = k => k
  for (const [code, m] of Object.entries(M.MOTIFS)) {
    assert.deepEqual(M.motif(code), { code, titre: m.titre, quoi: m.quoi })
    assert.deepEqual(M.motif(code, vide), M.motif(code))
  }
  assert.equal(M.refus('inconnu_x'), 'inconnu_x')
  assert.equal(M.refus(null, vide), M.refus(null))
  assert.equal(F.titreWeekEnd('Lundi de Pâques'), 'Week-end de Pâques')
  assert.equal(F.titreWeekEnd('Lundi de Pâques', vide), 'Week-end de Pâques')
  assert.equal(F.titrePont('Ascension et Victoire 1945'), 'Pont de l’Ascension et du 8 mai')
  assert.equal(F.titrePont('Ascension et Victoire 1945', T.fr), 'Pont de l’Ascension et du 8 mai')
  assert.equal(F.titrePont('Ascension et Victoire 1945', T.en), 'Ascension and May 8 bridge day')
  assert.equal(F.titrePont('Ascension et Victoire 1945', T.es), 'Puente de la Ascensión y del 8 de mayo')
  // Un motif inconnu : jamais vide, jamais la clé.
  for (const l of ['fr', 'en', 'es']) {
    const x = M.motif('code_jamais_vu', T[l])
    assert.ok(x.inconnu && x.quoi.includes('code_jamais_vu') && !/\bym\./.test(x.titre + x.quoi), l)
  }
})

// ─── 5. Les raisons du prix de départ ───────────────────────────────────────
// ⚠ `euros` PAR Intl, COMME LA PAGE (revue du lot 3c, constat 5) : en
// français, « 30 € » y porte une espace insécable là où la phrase d'avant
// portait une espace simple. Les comparaisons réduisent donc les blancs.
const LOCALE = { fr: 'fr-FR', en: 'en-US', es: 'es-ES' }
const blancs = s => String(s).replace(/[\s\u00a0\u202f]+/g, ' ')
function langue (l, t = T[l]) {
  const N1 = { Base: 1, Moyen: 2, Haut: 3, 'Très haut': 4, Exceptionnel: 5 }
  return {
    t,
    nomTranche: n => (N1[n] ? t(`yfe.niveau_${N1[n]}`) : n),
    euros: v => new Intl.NumberFormat(LOCALE[l], { style: 'currency', currency: 'EUR', maximumFractionDigits: 0 }).format(v),
    eurosSigne: v => `${v > 0 ? '+' : ''}${v} €`,
    pctSigne: v => `${v > 0 ? '+' : ''}${v} %`,
    nomEvenement: e => N.nomDuMoteur(e, t)
  }
}
// Trois jeux de cases, pour passer par toutes les formes de raison : un jour
// Exceptionnel majoré, majoré puis plafonné, non mesurable (pas de case Haut),
// et sans majoration (Haut et Très haut au même prix).
function joursDeDepart () {
  const c = (niveau, type, prix, haut = 300) => ({ niveau, type, statut: 'calcule', strategies: { juste: prix }, fourchette: { haut } })
  const festival = (d, f = d) => ({ debut: d, fin: f, nom: 'Festival', origine: 'declare', segment: 'evenement:festival' })
  const out = new Map(D.composerJours({ prix: jeuA(c), calendrier: calendrierA(festival), existants: new Map([['2027-02-12', 140]]) }))
  const jour = (date, type) => ({ date, type, niveau: 'modere', source: 'mesure' })
  // B : pas de case Haut le week-end → écart non mesurable.
  const casesB = [c('modere', 'weekend', 120), c('pic', 'weekend', 180), { niveau: 'favorable', type: 'weekend', statut: 'non_calcule' }]
  for (const [k, v] of D.composerJours({ prix: { statut: 'calcule', strategie: 'juste', jours: [jour('2027-08-07', 'weekend')], cases: casesB }, calendrier: [festival('2027-08-07')] })) out.set(k, v)
  // C : Haut et Très haut au même prix → aucune majoration.
  const casesC = [c('modere', 'semaine', 100), c('favorable', 'semaine', 160), c('pic', 'semaine', 160)]
  for (const [k, v] of D.composerJours({ prix: { statut: 'calcule', strategie: 'juste', jours: [jour('2027-08-09', 'semaine')], cases: casesC }, calendrier: [festival('2027-08-09')] })) out.set(k, v)
  return out
}
function jeuA (c) {
  return {
    statut: 'calcule', strategie: 'juste',
    jours: [
      { date: '2027-02-12', type: 'weekend', niveau: 'modere', source: 'mesure' },
      { date: '2027-05-06', type: 'semaine', niveau: 'pic', source: 'estime' },
      { date: '2027-05-07', type: 'semaine', niveau: 'favorable', source: 'marche' },
      { date: '2027-07-10', type: 'weekend', niveau: 'favorable', source: 'mesure' },
      { date: '2027-07-11', type: 'semaine', niveau: 'favorable', source: 'mesure' },
      { date: '2027-07-12', type: 'semaine', niveau: null, source: 'mesure' },
      { date: '2027-07-13', type: 'weekend', niveau: 'creux', source: 'mesure' }
    ],
    cases: [c('creux', 'semaine', 80), c('modere', 'semaine', 100), c('favorable', 'semaine', 130), c('pic', 'semaine', 160),
      c('modere', 'weekend', 120), c('favorable', 'weekend', 150), c('pic', 'weekend', 180, 190), { niveau: 'creux', type: 'weekend', statut: 'non_calcule' }]
  }
}
function calendrierA (festival) {
  return [
    { debut: '2027-02-12', fin: '2027-02-14', nom: 'Saint-Valentin', origine: 'calendrier', segment: 'commercial:saint_valentin' },
    { debut: '2027-02-06', fin: '2027-02-21', nom: 'Vacances d\'Hiver — votre zone', origine: 'officiel', segment: 'vacances_zone_du_bien' },
    { debut: '2027-05-06', fin: '2027-05-06', nom: 'Ascension', origine: 'officiel', segment: 'ferie' },
    { debut: '2027-05-07', fin: '2027-05-07', nom: 'pont Ascension', origine: 'officiel', segment: 'pont' },
    festival('2027-07-10', '2027-07-11')
  ]
}

test('LE TEST QUI COMPTE : rendues en français par le dictionnaire, les raisons sont celles d’avant — sauf les noms alignés sur Événements', () => {
  const jours = [...joursDeDepart().values()]
  assert.equal(jours.length, 9)
  const L = langue('fr')
  // Les noms changés par décision : les ponts, fériés et week-ends prolongés
  // écrits comme Événements. Tout le reste, au caractère.
  const aligne = s => s.replace(/\bpont Ascension\b/g, 'Pont de l’Ascension')
  let vus = 0
  for (const j of jours) {
    const avant = D.detailDepart({ ...j, raisons_l: undefined, motif_cle: undefined }, L)
    assert.equal(blancs(D.detailDepart(j, L)), blancs(aligne(avant)), j.date)
    if (j.statut === 'calcule') { assert.equal(j.raisons.length, j.raisons_l.length, j.date); vus += j.raisons.length }
  }
  assert.ok(vus >= 12, `${vus} raisons`)
  // Toutes les formes de raison sont passées par ce test.
  const formes = new Set(jours.flatMap(j => (j.raisons_l || []).map(r => r.k + (r.effet ? ':' + r.effet : '') + (r.plafonne ? ':plafonne' : ''))))
  for (const f of ['saison', 'week_end', 'evenement:plus_un', 'evenement:declare', 'evenement:au_plus_haut', 'majore', 'majore:plafonne', 'non_mesurable', 'aucune_majoration', 'evenement'])
    assert.ok(formes.has(f), `forme non vue : ${f} (${[...formes].join(', ')})`)
  // Un motif de jour non calculé : par sa clé, en français au caractère.
  const sans = jours.find(j => j.motif_cle === 'aucune_saison')
  assert.equal(D.detailDepart(sans, L), D.detailDepart({ ...sans, motif_cle: undefined }, L))
})

test('une clé de raison absente du dictionnaire retombe sur la phrase française, jamais sur la clé (revue du lot 3c, constat 3)', () => {
  const sansRaisons = Object.fromEntries(Object.entries(DICO.en).filter(([k]) => !/^yp\.(dr|dm)_/.test(k)))
  const L = langue('en', tDe(sansRaisons))
  for (const j of joursDeDepart().values()) {
    const x = D.detailDepart(j, L)
    assert.doesNotMatch(x, /yp\.d[rm]_/, `${j.date} : ${x}`)
    // La saison, première raison de tout jour calculé : sa phrase française.
    if (j.statut === 'calcule') assert.ok(x.includes(j.raisons[0]), `${j.date} : « ${j.raisons[0]} » dans ${x}`)
    else if (j.motif_cle) assert.ok(x.endsWith(j.motif), `${j.date} : ${x}`)
  }
})

test('en anglais et en espagnol, aucune raison du prix de départ ne garde un mot français', () => {
  const jours = [...joursDeDepart().values()]
  // Un morceau français que la traduction de SA clé reprend (« Ascension »,
  // nom propre) n'est pas un oubli.
  const fragments = Object.keys(DICO.fr).filter(k => /^yp\.(dr|dm)_|^ym/.test(k))
    .flatMap(k => DICO.fr[k].split(/\{[^}]*\}/).map(x => [x.trim(), k])).filter(([x]) => x.length >= 6 && /\p{L}{3}/u.test(x))
  for (const l of ['en', 'es']) {
    const L = langue(l)
    for (const j of jours) {
      const x = D.detailDepart(j, L)
      if (l === 'en') assert.doesNotMatch(x, /[àâçéèêëîïôûùüœ]/i, `${j.date} : ${x}`)
      const fr = fragments.find(([f, k]) => x.includes(f) && !DICO[l][k].includes(f))
      assert.equal(fr, undefined, `${l} ${j.date} : « ${fr && fr[0]} » dans ${x}`)
    }
  }
  const en = D.detailDepart(joursDeDepart().get('2027-05-07'), langue('en'))
  assert.match(en, /Ascension bridge day \(\+1 season tier\)/)
})

test('un motif venu du SERVEUR reste tel quel : il n’a pas de clé', () => {
  const pd = { statut: 'calcule', strategie: 'juste', jours: [{ date: '2027-01-04', type: 'semaine', niveau: 'creux', source: 'mesure' }],
    cases: [{ niveau: 'creux', type: 'semaine', statut: 'non_calcule', motif: 'motif écrit par le serveur' }] }
  const j = D.composerJours({ prix: pd, calendrier: [] }).get('2027-01-04')
  assert.equal(j.motif_cle, null)
  assert.match(D.detailDepart(j, langue('en')), /motif écrit par le serveur$/)
})

// ─── 6. Les noms du moteur ──────────────────────────────────────────────────
test('LE TEST QUI COMPTE : les noms que le moteur pose, dans les trois langues, en français comme Événements', () => {
  const cas = [
    [{ segment: 'pont', nom: 'pont Ascension' }, 'Pont de l’Ascension', 'Ascension bridge day', 'Puente de la Ascensión'],
    [{ segment: 'pont:pont_ascension', nom: 'pont Ascension et Victoire 1945' }, 'Pont de l’Ascension et du 8 mai', 'Ascension and May 8 bridge day', 'Puente de la Ascensión y del 8 de mayo'],
    [{ segment: 'week_end_prolonge', nom: 'week-end prolongé (Lundi de Pâques)' }, 'Week-end de Pâques', 'Easter weekend', 'Fin de semana de Pascua'],
    [{ segment: 'ferie', nom: 'Armistice 1918' }, '11 novembre', 'November 11', '11 de noviembre'],
    [{ segment: 'vacances_zone_du_bien:noel', nom: 'Vacances de Noël' }, 'Vacances de Noël', 'Christmas holidays', 'Vacaciones de Navidad'],
    [{ segment: 'vacances_autre_zone', nom: 'Vacances d\'Hiver — autre zone' }, 'Vacances d\'Hiver — autre zone', 'Winter holidays — another zone', 'Vacaciones de invierno — otra zona'],
    [{ segment: 'commercial:reveillon_nouvel_an', nom: 'Réveillon du Nouvel An' }, 'Réveillon du Nouvel An', 'New Year’s Eve', 'Nochevieja']
  ]
  for (const [e, fr, en, es] of cas) {
    assert.equal(N.nomDuMoteur(e, T.fr), fr, JSON.stringify(e))
    assert.equal(N.nomDuMoteur(e), fr, `${JSON.stringify(e)} sans dictionnaire`)
    assert.equal(N.nomDuMoteur(e, T.en), en)
    assert.equal(N.nomDuMoteur(e, T.es), es)
  }
})

test('un événement de l’hôte garde le nom qu’il a tapé ; un nom inconnu reste tel quel', () => {
  for (const l of ['fr', 'en', 'es']) {
    assert.equal(N.nomDuMoteur({ segment: 'evenement:noel_au_village', nom: 'Vacances de Noël' }, T[l]), 'Vacances de Noël')
    assert.equal(N.nomDuMoteur({ segment: 'pont', nom: 'pont Fête locale' }, T[l]), 'pont Fête locale')
    assert.equal(N.nomDuMoteur({ segment: 'vacances_zone_du_bien', nom: 'Vacances de Carnaval' }, T[l]), 'Vacances de Carnaval')
    assert.equal(N.nomDuMoteur({ segment: 'ferie', nom: null }, T[l]), null)
  }
})

// ─── 7. L'écran Événements, monté dans les trois langues ────────────────────
test('LE TEST QUI COMPTE : « Ce qui fait bouger vos prix » nomme ses périodes et dit ses motifs dans la langue de l’hôte', async () => {
  const { reponseEcran, monter } = require('./outils/banc-evenements')
  const base = await reponseEcran()
  // Les niveaux non calculables : la légende dit le motif du moteur.
  const sansNiveaux = { ...base, niveaux: null, niveaux_non_calculables: 'segment_sous_le_seuil' }
  const attendu = {
    fr: { noms: ['Vacances de Noël', '11 novembre'], absents: [] },
    en: { noms: ['Christmas holidays', 'November 11'], absents: ['Vacances de Noël', 'Vacances d’Hiver', 'Vacances d\'Hiver', '11 novembre'] },
    es: { noms: ['Vacaciones de Navidad', '11 de noviembre'], absents: ['Vacances de Noël', 'Vacances d\'Hiver', '11 novembre'] }
  }
  for (const langue of ['fr', 'en', 'es']) {
    const p = await monter({ langue, ecran: async () => base })
    const texte = p.$('main').textContent + ' ¦ ' + p.$$('[title], [aria-label]').map(e => (e.getAttribute('title') || '') + ' ' + (e.getAttribute('aria-label') || '')).join(' ¦ ')
    for (const x of attendu[langue].noms) assert.ok(texte.includes(x), `${langue} : « ${x} »`)
    for (const x of attendu[langue].absents) assert.ok(!texte.includes(x), `${langue} : « ${x} » reste en français`)
    const q = await monter({ langue, ecran: async () => sansNiveaux })
    const legende = q.$('[data-bind="legende"]').textContent
    assert.ok(legende.includes(DICO[langue]['ymq.segment_sous_le_seuil'].slice(0, 30)), `${langue} : ${legende}`)
  }
})
