// tests/ecran-evenements.test.js — l'appel d'ecran de « Ce qui fait bouger vos
// prix » (api/ecran/evenements.js) et son assemblee (lib/yield/ecran-evenements.js).
// Spec : docs/specs/spec-yf-ecran-evenements.md §3, §4, §5 et §8.
//
// ⚠ DEUX BANCS, ET C'EST VOULU.
//   - L'ASSEMBLEE se teste avec un contexte construit par les VRAIS modules
//     purs (contexte, resolveur, moteur) : seule la lecture de la base est
//     remplacee. C'est la regle de position et le niveau du moteur qu'on veut
//     voir, pas ceux d'un double.
//   - L'ENDPOINT se teste avec la VRAIE garde (`contexteDEcran`,
//     `lib/permissions`) et une base doublee : c'est l'ordre des refus, le
//     perimetre d'un membre et l'en-tete prive qu'on veut voir.

process.env.SUPABASE_URL = process.env.SUPABASE_URL || 'http://localhost:54321'
process.env.SUPABASE_SERVICE_KEY = process.env.SUPABASE_SERVICE_KEY || 'test-key'

const test = require('node:test')
const assert = require('node:assert/strict')
const path = require('node:path')
const Module = require('node:module')

const R = require('../lib/yield/reference')
const P = require('../lib/yield/positions')
const S = require('../lib/yield/suggestion')
const DC = require('../lib/yield/dates-commerciales')
const { validerPosition } = require('../lib/yield/reglages-position')

// ─── LE BANC DE L'ASSEMBLEE ─────────────────────────────────────────────────
// ⚠ DATES FIGEES, ET LE TEMPS EST INJECTE : l'assemblee recoit `aujourdHui`,
// elle ne lit pas l'horloge (regle du depot : dates figees si le test injecte
// le temps).
const AUJ = '2026-11-09'
const VACANCES = [
  { zone: 'C', nom: 'Vacances de Noël', date_debut: '2026-12-19', date_fin: '2027-01-03' },
  { zone: 'A', nom: 'Vacances de Noël', date_debut: '2026-12-19', date_fin: '2027-01-03' },
  { zone: 'C', nom: "Vacances d'Hiver", date_debut: '2027-02-20', date_fin: '2027-03-07' },
  { zone: 'A', nom: "Vacances d'Hiver", date_debut: '2027-02-06', date_fin: '2027-02-21' }
]
const SALON = { id: 'ev-salon', nom: 'Salon du chocolat', segment: 'evenement:salon_du_chocolat', date_debut: '2027-03-19', date_fin: '2027-03-21' }
// La cle que le resolveur donne aux vacances (`nomCourt` garde les accents).
const NOEL = `${R.SEGMENTS.VACANCES_ZONE}:${R.nomCourt('Vacances de Noël')}`
const REVEILLON = 'commercial:reveillon_noel'
const NIV = [115, 125, 140, 155, 165]

function grille () {
  const niveaux = S.NIVEAUX.map((x, i) => ({ ...x, prix: NIV[i], prix_mesure: NIV[i], etire: false }))
  const pos = i => ({ fiable: true, indice: i, niveau: niveaux[i].nom, crans: 0, echantillon: 40, reservations: 20, mediane: NIV[i] })
  return {
    base: { fiable: true, echantillon: 854, reservations: 400, niveaux, min: 35, max: 295, plafond: 295 },
    positions: new Map([['hors_vacances', pos(1)]]),
    positions_jour: new Map([['hors_vacances|samedi', pos(3)], ['hors_vacances|vendredi', pos(2)]])
  }
}
const jourSuivant = j => new Date(Date.parse(`${j}T00:00:00Z`) + 864e5).toISOString().slice(0, 10)

/**
 * Charge l'assemblee avec un `preparerContexte` qui rend un contexte BATI PAR
 * LES VRAIS MODULES sur la fixture. Options :
 *   lignes, reglages, vendues, sansLigneAuCalendrier (Set de dates),
 *   ouvertureConnue, pilote (bien pilote par YieldFlow), prixHote (Map date ->
 *   centimes, ou une Error pour une lecture en panne).
 */
function charger (o = {}) {
  const reglages = o.reglages || new Map()
  const lignes = o.lignes || []
  const coupees = new Set()
  for (const [cle, r] of reglages) if (r && r.actif === false) coupees.add(cle)
  const declares = [SALON, ...(o.declaresEnPlus || [])]
  const evenements = [...DC.datesCommerciales('2023-01-01', '2027-12-31', { desactivees: coupees }), ...declares]
  const appels = []
  const preparer = async (s, bien, compte, opt) => {
    appels.push(opt)
    const materiauxPositions = { reglages, zoneBien: 'C', vacances: VACANCES, evenements, debut: '2026-11-01', fin: opt.fin }
    const parDate = new Map()
    const ouverts = new Set()
    for (let j = opt.debut; j <= opt.fin; j = jourSuivant(j)) {
      if (o.sansLigneAuCalendrier && o.sansLigneAuCalendrier.has(j)) continue
      parDate.set(j, { date: j, rate: 100 })
      ouverts.add(j)
    }
    return {
      auj: opt.aujourdHui, bien, grille: grille(),
      contexte: R.construireContexte({ zoneBien: 'C', vacances: VACANCES, evenements, debut: '2023-11-09', fin: opt.fin }),
      evenements, reglages, lignesPosition: lignes, materiauxPositions,
      positions: P.positionsDuContexte({ ...materiauxPositions, lignes }),
      pressionParMois: new Map(), vendues: o.vendues || {}, parDate, ouverts,
      ouvertureConnue: o.ouvertureConnue !== false
    }
  }
  const avant = Module._load
  Module._load = function (d, ...reste) {
    if (d === './contexte-du-bien') {
      const vrai = avant.apply(this, [d, ...reste])
      // Dette 138 : la liste sans le calcul lit les MEMES materiaux, par la
      // meme fonction que `preparerContexte` — doublee ici sur la fixture.
      // ⚠ COMME LA BASE : une lecture rend ce qui CHEVAUCHE sa plage (review
      // de l'etape 4, constat 1). Un double qui rendait toute la fixture ne
      // pouvait pas voir une plage trop courte.
      const chevauche = (x, de, a) => x.date_debut <= a && x.date_fin >= de
      const lire = async (s, b, de, a) => {
        appels.push({ lecture: [de, a] })
        if (o.lectureEnPanne) throw o.lectureEnPanne
        return { vacances: VACANCES.filter(x => chevauche(x, de, a)), declares: declares.filter(x => chevauche(x, de, a)),
          reglages, lignesPosition: lignes, evenements: evenements.filter(x => chevauche(x, de, a)) }
      }
      return { ...vrai, preparerContexte: preparer, lireLesEvenementsDuBien: lire }
    }
    if (d === './vacances') {
      const vrai = avant.apply(this, [d, ...reste])
      return { ...vrai, etendueSource: async () => { if (o.couvertureEnPanne) throw new Error('vacances : panne'); return [{ zone: 'C', date_debut: '2025-09-01', date_fin: '2027-07-03' }] } }
    }
    if (d === '../prix-hote') {
      return { prixHoteDuBien: async (s, id, de, a) => {
        appels.push({ prixHote: [id, de, a] })
        if (o.prixHote instanceof Error) throw o.prixHote
        return o.prixHote || new Map()
      } }
    }
    return avant.apply(this, [d, ...reste])
  }
  const chemin = require.resolve('../lib/yield/ecran-evenements')
  let E
  // ⚠ LE CHARGEUR EST RETABLI MEME SI LE `require` LEVE : un double qui
  // survit a son test fausserait tous les suivants.
  try {
    delete require.cache[chemin]
    E = require('../lib/yield/ecran-evenements')
  } finally {
    Module._load = avant
    delete require.cache[chemin]
  }
  const bien = { id: 'bien-1', zone_scolaire: 'C', prix_minimum: 1, inventory_units: 1, ...(o.pilote ? { pilote_tarifaire: 'yieldflow' } : {}) }
  const assembler = () => E.assemblerEcranEvenements(null, bien, 'compte-1', { aujourdHui: AUJ })
  assembler.sansCalcul = () => E.assemblerSansCalcul(null, bien, { aujourdHui: AUJ })
  assembler.appels = appels
  assembler.materiaux = { reglages, zoneBien: 'C', vacances: VACANCES, evenements, debut: '2026-11-01', fin: '2027-11-09' }
  return assembler
}
const evenementDe = (ecran, cle, debut) => ecran.evenements.find(e => e.cle === cle && (!debut || e.debut === debut))
// La ligne que la page ecrirait pour une position recue : la position TELLE
// QUELLE, plus un niveau (spec §4 : aucune regle n'est recopiee dans la page).
const ligneDe = (cle, p, niveau, id) => ({ id, evenement: cle, zone: p.zone, rang: p.rang ?? null, jour: p.jour ?? null, nuit: p.nuit ?? null, niveau })

test('LE TEST QUI COMPTE (§4) : une position rendue pour une nuit, renvoyée telle quelle, règle CETTE nuit et aucune autre', async () => {
  // ⚠ C'EST TOUTE LA PROMESSE DE LA SPEC : la page ne recalcule rien, elle
  // renvoie ce qu'elle a recu. Si la traduction date → position etait fausse
  // (un jour perdu, un rang compte autrement que le resolveur), la ligne
  // ecrite tomberait sur une AUTRE nuit — ou sur plusieurs — sans un mot.
  const ecran = await charger()()
  const noel = evenementDe(ecran, NOEL)
  assert.ok(noel, 'les vacances de Noël doivent être un événement de l écran')
  const zones = new Set(noel.positions.map(p => p.zone))
  assert.deepEqual([...zones].sort(), ['apres', 'avant', 'evenement'], 'le rayonnement doit être rendu des deux côtés')
  const m = charger().materiaux
  // ⚠ TOUS LES EVENEMENTS DE L'ANNEE, pas un seul (constat de review) : ferie,
  // pont, week-end prolonge, vacances des deux zones, date commerciale, les
  // miens. Chaque position passe d'abord la garde de l'ECRIVAIN
  // (`validerPosition`, celle du `PUT`), puis l'aller-retour. Le resolveur
  // tourne sur l'occurrence et ses marges : une ligne vaut chaque annee, et la
  // Toussaint 2026 ne doit pas compter comme « une autre nuit » de la 2027.
  let eprouvees = 0
  const typesEprouves = new Set()
  for (const e of ecran.evenements.filter(x => x.actif)) {
    const fenetre = { debut: new Date(Date.parse(`${e.debut}T00:00:00Z`) - 36 * 864e5).toISOString().slice(0, 10),
      fin: new Date(Date.parse(`${e.fin}T00:00:00Z`) + 36 * 864e5).toISOString().slice(0, 10) }
    for (const p of e.positions) {
      const l = ligneDe(e.cle, p, 'Haut', 'l-1')
      const v = validerPosition(l)
      assert.ok(v.ok, `${e.cle} ${p.date} : l’écrivain refuse la position rendue (${v.raison})`)
      const r = P.positionsDuContexte({ ...m, ...fenetre, lignes: [l] })
      assert.deepEqual([...r.parNuit.keys()], [p.date], `${e.cle} : la position de ${p.date} (${JSON.stringify(p)}) ne règle pas exactement cette nuit`)
      eprouvees++
    }
    // « Tout le rayonnement » : une ligne PAR WEEK-END, ses nuits et elles seules.
    for (const w of e.week_ends) {
      const l = { id: 'w-1', evenement: e.cle, zone: w.zone, rang: w.rang, jour: null, nuit: null, niveau: 'Haut' }
      assert.ok(validerPosition(l).ok, `${e.cle} : l’écrivain refuse le week-end ${w.zone} ${w.rang}`)
      const r = P.positionsDuContexte({ ...m, ...fenetre, lignes: [l] })
      assert.deepEqual([...r.parNuit.keys()].sort(), [...w.nuits].sort(), `${e.cle} : le week-end ${w.zone} ${w.rang}`)
    }
    typesEprouves.add(e.type)
  }
  assert.ok(eprouvees > 300, `${eprouvees} positions éprouvées : le banc doit couvrir l’année`)
  assert.deepEqual([...typesEprouves].sort(), ['commercial', 'evenement', 'ferie', 'pont', 'vacances_autre', 'vacances_zone', 'week_end_prolonge'])
  // Les vacances commencent un SAMEDI : le 1er week-end avant n'a que son vendredi.
  assert.deepEqual(noel.week_ends.map(w => [w.zone, w.rang, w.nuits.length]),
    [['avant', 1, 1], ['avant', 2, 2], ['avant', 3, 2], ['avant', 4, 2], ['apres', 1, 2], ['apres', 2, 2], ['apres', 3, 2], ['apres', 4, 2]])
  // Et une date fixe : la nuit du réveillon se désigne par sa nuit, jamais par un jour de semaine.
  const rev = evenementDe(ecran, REVEILLON, '2026-12-24')
  assert.deepEqual(rev.positions.find(p => p.date === '2026-12-24'), { date: '2026-12-24', zone: 'evenement', nuit: 'date' })
})

test('LE TEST QUI COMPTE (Q2, B) : « tout l’événement » = une ligne par nuit — et une nuit absente cette année reste au calcul', async () => {
  const ecran = await charger()()
  const noel = evenementDe(ecran, NOEL)
  const lignes = noel.positions.filter(p => p.zone === 'evenement').map((p, i) => ligneDe(NOEL, p, 'Haut', `l-${i}`))
  assert.equal(lignes.length, noel.nuits.length, 'une ligne par nuit de l’événement, ni plus ni moins')
  assert.ok(lignes.every(l => l.rang != null && l.jour != null), 'aucun joker : chaque ligne nomme son rang et son jour')
  const avecLignes = await charger({ lignes })()
  for (const date of noel.nuits) {
    const n = avecLignes.nuits.find(x => x.date === date)
    assert.equal(n.regle && n.regle.cle, NOEL, `la nuit ${date} n'est pas réglée par les vacances de Noël`)
  }
  // L'an prochain, une nuit de plus (vacances du 18 décembre 2027 au 3 janvier
  // 2028, un samedi de plus en tête) : les lignes retrouvent leurs nuits, la
  // nuit nouvelle n'en a aucune.
  const m = charger().materiaux
  const plus = [...VACANCES, { zone: 'C', nom: 'Vacances de Noël', date_debut: '2027-12-18', date_fin: '2028-01-03' }]
  const r = P.positionsDuContexte({ ...m, vacances: plus, debut: '2027-12-01', fin: '2028-01-10', lignes })
  assert.ok(r.parNuit.has('2027-12-18'), 'le 1er samedi existe aussi en 2027')
  assert.equal(r.parNuit.has('2028-01-03'), false, 'le 3e lundi n’existait pas en 2026 : il reste au calcul')
})

test('LE TEST QUI COMPTE : un événement est une OCCURRENCE — le réveillon reste une nuit des vacances de Noël, et la nuit dit quel réglage la gouverne', async () => {
  // ⚠ L'ANCIEN ECRAN COUPAIT les vacances de Noel au reveillon (segmentation
  // du moteur). Compter « le 2e samedi » sur une periode coupee donnerait un
  // autre samedi que le resolveur.
  const ecran = await charger()()
  const noel = evenementDe(ecran, NOEL)
  assert.equal(noel.debut, '2026-12-19')
  assert.equal(noel.fin, '2027-01-03')
  assert.ok(noel.nuits.includes('2026-12-24') && noel.nuits.includes('2026-12-25'), 'le réveillon et Noël restent des nuits des vacances')
  // Le réveillon réglé à part l'emporte sur les vacances (priorité du moteur).
  const tout = noel.positions.filter(p => p.zone === 'evenement').map((p, i) => ligneDe(NOEL, p, 'Haut', `n-${i}`))
  const rev = evenementDe(ecran, REVEILLON, '2026-12-24').positions.find(p => p.zone === 'evenement')
  const avec = await charger({ lignes: [...tout, ligneDe(REVEILLON, rev, 'Exceptionnel', 'r-1')] })()
  const n24 = avec.nuits.find(x => x.date === '2026-12-24')
  const n26 = avec.nuits.find(x => x.date === '2026-12-26')
  assert.deepEqual([n24.regle.cle, n24.regle.niveau, n24.regle.ligne], [REVEILLON, 'Exceptionnel', 'r-1'])
  assert.deepEqual([n26.regle.cle, n26.regle.niveau], [NOEL, 'Haut'])
})

test('LE TEST QUI COMPTE (§5) : chaque nuit a un niveau et un prix, vendue ou sans ligne au calendrier — et son état voyage à côté', async () => {
  const ecran = await charger({ vendues: { '2026-12-19': [{ id: 'resa' }] }, sansLigneAuCalendrier: new Set(['2026-12-20']) })()
  assert.equal(ecran.nuits.length, 366, 'douze mois de nuits, le 13e mois partiel compris')
  assert.deepEqual([ecran.nuits[0].date, ecran.nuits[ecran.nuits.length - 1].date], ['2026-11-09', '2027-11-09'])
  const vendue = ecran.nuits.find(n => n.date === '2026-12-19')
  assert.equal(vendue.vendue, true)
  assert.ok(vendue.niveau && vendue.prix > 0, 'une nuit vendue garde le niveau que l’hôte règle pour sa position')
  const sansLigne = ecran.nuits.find(n => n.date === '2026-12-20')
  assert.equal(sansLigne.ouverte, null, '« je ne sais pas » n’est pas « fermée »')
  assert.ok(sansLigne.niveau && sansLigne.prix > 0)
  assert.equal(ecran.nuits.find(n => n.date === '2026-12-21').ouverte, true)
  // La capacité inconnue : aucune nuit n'est dite ouverte ni fermée.
  const inconnue = await charger({ ouvertureConnue: false })()
  assert.ok(inconnue.nuits.every(n => n.ouverte === null))
})

test('LE TEST QUI COMPTE (§5) : « le calcul disait » est NOMMÉ — la même nuit tarifée sans la ligne, niveau final et prix', async () => {
  const ecran = await charger()()
  const noel = evenementDe(ecran, NOEL)
  const p = noel.positions.find(x => x.date === '2026-12-22')
  const libre = ecran.nuits.find(n => n.date === '2026-12-22')
  assert.notEqual(libre.niveau, 'Exceptionnel', 'la fixture doit distinguer le niveau posé du calcul')
  const avec = await charger({ lignes: [ligneDe(NOEL, p, 'Exceptionnel', 'l-22')] })()
  const n = avec.nuits.find(x => x.date === '2026-12-22')
  assert.deepEqual([n.niveau, n.regle.niveau], ['Exceptionnel', 'Exceptionnel'])
  assert.deepEqual(n.sans_reglage, { niveau: libre.niveau, prix: libre.prix })
  // ⚠ SANS AUCUN RÉGLAGE, pas « sans cette ligne » : le 24 réglé à la fois par
  // le réveillon et par les vacances de Noël — « le calcul disait » est le
  // calcul, pas le niveau des vacances (comme le journal du lot 2).
  const libre24 = ecran.nuits.find(x => x.date === '2026-12-24')
  const p24 = noel.positions.find(x => x.date === '2026-12-24')
  const rev = evenementDe(ecran, REVEILLON, '2026-12-24').positions.find(x => x.zone === 'evenement')
  const deux = await charger({ lignes: [ligneDe(NOEL, p24, 'Haut', 'n-24'), ligneDe(REVEILLON, rev, 'Exceptionnel', 'r-24')] })()
  const n24 = deux.nuits.find(x => x.date === '2026-12-24')
  assert.equal(n24.regle.cle, REVEILLON)
  assert.notEqual(libre24.niveau, 'Haut', 'la fixture doit distinguer le calcul du niveau des vacances')
  assert.deepEqual(n24.sans_reglage, { niveau: libre24.niveau, prix: libre24.prix })
  // Une nuit sans réglage n'a rien à comparer ; « au calcul » non plus.
  assert.equal(libre.sans_reglage, undefined)
  const calcul = await charger({ lignes: [ligneDe(NOEL, p, P.CALCUL, 'l-c')] })()
  assert.equal(calcul.nuits.find(x => x.date === '2026-12-22').sans_reglage, undefined)
})

test('LE TEST QUI COMPTE : chaque événement de l’année a un NOM retrouvé à sa source — férié, pont, week-end prolongé, vacances, date commerciale, les miens', async () => {
  // ⚠ LE NOM VIENT D'UNE CLE INVERSEE. Si le resolveur nommait un pont
  // autrement, le nom tomberait sur `null` et la page afficherait la cle brute.
  const ecran = await charger()()
  const sansNom = ecran.evenements.filter(e => !e.nom)
  assert.deepEqual(sansNom.map(e => e.cle), [], 'événements sans nom')
  const types = new Set(ecran.evenements.map(e => e.type))
  for (const t of ['ferie', 'pont', 'week_end_prolonge', 'vacances_zone', 'vacances_autre', 'commercial', 'evenement']) {
    assert.ok(types.has(t), `la fixture doit couvrir le type ${t}`)
  }
  assert.equal(evenementDe(ecran, 'pont:pont_ascension').nom, 'Ascension')
  const salon = evenementDe(ecran, SALON.segment)
  assert.deepEqual([salon.nom, salon.famille, salon.id, salon.droits.supprimable], ['Salon du chocolat', 'mien', 'ev-salon', true])
  const ferie = ecran.evenements.find(e => e.type === 'ferie')
  assert.deepEqual([ferie.famille, ferie.droits.supprimable, ferie.droits.desactivable], ['officiel', false, false])
  assert.equal(evenementDe(ecran, REVEILLON, '2026-12-24').droits.desactivable, true)
})

test('LE TEST QUI COMPTE (Q6) : les crans posés par les anciennes flèches sont MONTRÉS — partagés quand la clé est large, et une largeur seule n’en est pas un', async () => {
  const reglages = new Map([
    ['week_end_prolonge', { segment: 'week_end_prolonge', crans: 1, actif: true }],
    [NOEL, { segment: NOEL, crans: -1, actif: true, weekends_avant: 2 }],
    ['ferie:noel', { segment: 'ferie:noel', crans: null, actif: true, weekends_apres: 1 }]
  ])
  const ecran = await charger({ reglages })()
  const wep = ecran.evenements.find(e => e.type === 'week_end_prolonge')
  assert.deepEqual(wep.reglage_d_avant, { crans: 1, cle: 'week_end_prolonge', partage: true })
  const noel = evenementDe(ecran, NOEL)
  assert.deepEqual(noel.reglage_d_avant, { crans: -1, cle: NOEL, partage: false })
  assert.deepEqual(noel.largeur, { avant: 2, apres: null })
  const ferieNoel = evenementDe(ecran, 'ferie:noel')
  assert.equal(ferieNoel.reglage_d_avant, null, 'une ligne qui ne porte qu’une largeur n’est pas un réglage')
  assert.deepEqual(ferieNoel.largeur, { avant: null, apres: 1 })
  assert.equal(evenementDe(ecran, 'ferie:jour_de_l_an').reglage_d_avant, null)
  // ⚠ LES CLES QUE LE MOTEUR NE LIT PAS NE SE MONTRENT PAS (constat de review) :
  // `evenement` (large) pour un événement de l'hôte, la clé fine d'un week-end
  // prolongé ; et un crans sur le segment large `ferie` vaut pour chaque férié.
  const autres = new Map([
    ['evenement', { segment: 'evenement', crans: 2, actif: true }],
    ['week_end_prolonge:noel', { segment: 'week_end_prolonge:noel', crans: 1, actif: true }],
    ['ferie', { segment: 'ferie', crans: 1, actif: true }]
  ])
  const e2 = await charger({ reglages: autres })()
  assert.equal(evenementDe(e2, SALON.segment).reglage_d_avant, null)
  assert.ok(e2.evenements.filter(e => e.type === 'week_end_prolonge').every(e => e.reglage_d_avant === null))
  assert.deepEqual(evenementDe(e2, 'ferie:noel').reglage_d_avant, { crans: 1, cle: 'ferie', partage: true })
  assert.equal(evenementDe(e2, 'pont:pont_ascension').reglage_d_avant, null, 'un crans sur « ferie » ne vaut pas pour un pont')
})

test('LE TEST QUI COMPTE : une nuit à prix posé à la main (✎) le DIT, sur un bien piloté — le moteur ne la touchera pas', async () => {
  const marques = new Map([['2026-12-22', 18900]])
  const pilote = await charger({ pilote: true, prixHote: marques })()
  assert.equal(pilote.nuits.find(n => n.date === '2026-12-22').prix_hote, 189)
  assert.equal(pilote.nuits.find(n => n.date === '2026-12-23').prix_hote, undefined)
  assert.equal(pilote.prix_hote_illisibles, undefined)
  // Non piloté : les marques sont inertes (dette 22), on ne les lit même pas.
  const libre = charger({ prixHote: marques })
  const e = await libre()
  assert.ok(e.nuits.every(n => n.prix_hote === undefined))
  assert.equal(libre.appels.some(a => a.prixHote), false)
  // Lecture en panne : l'écran reste, et il dit qu'il ne sait plus.
  const panne = await charger({ pilote: true, prixHote: new Error('prix_hote : panne') })()
  assert.equal(panne.prix_hote_illisibles, true)
  assert.equal(panne.nuits.length, 366)
})

test('LE TEST QUI COMPTE : une date commerciale COUPÉE reste montrée, une fois, inactive et sans position', async () => {
  const reglages = new Map([['commercial:saint_valentin', { segment: 'commercial:saint_valentin', actif: false, crans: null }]])
  const ecran = await charger({ reglages })()
  const sv = ecran.evenements.filter(e => e.cle === 'commercial:saint_valentin')
  assert.equal(sv.length, 1, 'la Saint-Valentin coupée apparaît une fois (pas aussi son samedi)')
  assert.deepEqual([sv[0].actif, sv[0].positions.length, sv[0].debut], [false, 0, '2027-02-14'])
  assert.ok(ecran.evenements.filter(e => e.cle !== 'commercial:saint_valentin').every(e => e.actif === true))
  // ⚠ 2028 : le 14 février est un lundi, la date a son SAMEDI RATTACHÉ (le 12),
  // porté par le même segment. Une date coupée reste UNE ligne — son samedi
  // n'est pas une seconde chose à reprendre. (Le 14 février 2027 est un
  // dimanche : la fenêtre du banc n'a pas de samedi rattaché.)
  const { commercialesCoupees } = require('../lib/yield/ecran-evenements')
  const en2028 = commercialesCoupees({ reglages, debut: '2027-12-01', fin: '2028-03-01' })
  assert.deepEqual(en2028.map(e => [e.cle, e.debut]), [['commercial:saint_valentin', '2028-02-14']])
})

test('la légende porte les cinq niveaux et leur prix ; l’horizon du calendrier scolaire est dit', async () => {
  const ecran = await charger()()
  assert.deepEqual(ecran.niveaux.map(n => [n.nom, n.prix]), S.NIVEAUX.map((n, i) => [n.nom, NIV[i]]))
  assert.equal(ecran.niveaux_non_calculables, null)
  assert.equal(ecran.vacances_incertaines_apres, '2027-07-03')
  assert.equal(ecran.rayonnement_max, P.RAYONNEMENT_MAX)
  assert.deepEqual(ecran.fenetre, { debut: AUJ, fin: '2027-11-09' })
})

test('LE TEST QUI COMPTE — dette 138 : sans le calcul, la MÊME liste d’événements, les réglages de l’hôte, et aucun chiffre', async () => {
  // La liste ne depend pas du calcul : elle vient des vacances, des
  // evenements declares, des dates commerciales et des reglages. Le calcul en
  // panne ne doit donc rien en retirer — ni en ajouter.
  const avecCalcul = await charger()()
  const noel = evenementDe(avecCalcul, NOEL)
  const p = noel.positions.find(x => x.zone === 'evenement')
  const lignes = [ligneDe(NOEL, p, 'Haut', 'l-noel')]
  const reglages = new Map([['commercial:saint_valentin', { segment: 'commercial:saint_valentin', actif: false, crans: null }]])
  const a = charger({ lignes, reglages })
  const complet = await a()
  const degrade = await a.sansCalcul()
  const sansAnnees = l => l.map(e => ({ ...e, annees: undefined }))
  assert.deepEqual(sansAnnees(degrade.evenements), sansAnnees(complet.evenements), 'la liste dégradée est celle du calcul')
  assert.ok(degrade.evenements.some(e => e.cle === 'commercial:saint_valentin' && e.actif === false), 'une date coupée reste montrée')
  assert.ok(degrade.evenements.some(e => e.nom === 'Salon du chocolat'), 'un événement déclaré reste montré')
  assert.ok(degrade.evenements.every(e => Array.isArray(e.annees) && e.annees.length === 0), 'les années passées se taisent : elles lisent les réservations')
  assert.deepEqual(degrade.reglages_position, complet.reglages_position, 'les réglages de l’hôte sont des faits, pas des calculs')
  // Aucun chiffre : ni grille, ni prix, ni niveau calculé — et le motif est dit.
  assert.equal(degrade.niveaux, null)
  assert.equal(degrade.niveaux_non_calculables, 'calcul_impossible')
  assert.equal(degrade.calcul_indisponible, 'calcul_impossible')
  assert.deepEqual(degrade.fenetre, complet.fenetre)
  // L'horizon du calendrier scolaire reste dit (review de l'étape 4, constat 3).
  assert.equal(degrade.vacances_incertaines_apres, '2027-07-03')
  assert.equal(degrade.vacances_incertaines_apres, complet.vacances_incertaines_apres)
  assert.equal(degrade.nuits.length, complet.nuits.length)
  assert.ok(degrade.nuits.every(n => n.prix === null && n.niveau === null && n.vendue === null && n.ouverte === null
    && n.non_calculable.length === 1 && n.non_calculable[0] === 'calcul_impossible'), 'aucune nuit ne porte un chiffre')
  // La nuit reglee par l'hote le dit, comme avec le calcul.
  const reglee = degrade.nuits.find(n => n.date === p.date)
  assert.equal(reglee.regle && reglee.regle.niveau, 'Haut')
  assert.equal(reglee.regle.ligne, 'l-noel')
  assert.deepEqual(reglee.regle, complet.nuits.find(n => n.date === p.date).regle)
  // UNE lecture, sur la plage du MOTEUR (constat 1 de la review) — celle que
  // `preparerContexte` lit, calculee par la meme fonction.
  const lectures = a.appels.filter(x => x.lecture)
  assert.equal(lectures.length, 1)
  const { bornesDuContexte } = require('../lib/yield/contexte-du-bien')
  const b = bornesDuContexte({ aujourdHui: AUJ, debut: AUJ, fin: complet.fenetre.fin, finContexte: complet.fenetre.fin })
  assert.deepEqual(lectures[0].lecture, [b.debutContexte, b.finContexte])
})

test('LE TEST QUI COMPTE (review de l’étape 4, constat 1) : sans le calcul, un événement FINI avant le 1er du mois règle encore les nuits où il rayonne', async () => {
  // La Foire finit le 20 octobre ; la fenetre commence le 9 novembre. Son
  // 4e week-end apres (14-15 novembre) est dans la fenetre, et l'hote l'a mis
  // a Haut. Lu depuis le 1er du mois, l'evenement manquait : les nuits
  // perdaient leur reglage, et la ligne se disait « ne s'applique nulle
  // part », avec un bouton Retirer — sur un reglage actif.
  const FOIRE = { id: 'ev-foire', nom: 'Foire d’octobre', segment: 'evenement:foire_d_octobre', date_debut: '2026-10-10', date_fin: '2026-10-20' }
  const ligne = { id: 'l-foire', evenement: FOIRE.segment, zone: 'apres', rang: 4, jour: null, nuit: null, niveau: 'Haut' }
  assert.ok(validerPosition(ligne).ok, 'la ligne est une ligne que l’écrivain accepte')
  const a = charger({ declaresEnPlus: [FOIRE], lignes: [ligne] })
  const complet = await a()
  const degrade = await a.sansCalcul()
  const regleesPar = e => e.nuits.filter(n => n.regle && n.regle.cle === FOIRE.segment).map(n => [n.date, n.regle.niveau])
  assert.ok(regleesPar(complet).length > 0, 'le scénario est réel : avec le calcul, la Foire règle des nuits de la fenêtre')
  assert.deepEqual(regleesPar(degrade), regleesPar(complet), 'sans le calcul, les mêmes nuits gardent leur réglage')
  assert.deepEqual(degrade.reglages_position, complet.reglages_position)
  assert.ok(!degrade.reglages_position.sans_nuit.some(x => x.ligne === 'l-foire' || x.cle === FOIRE.segment), 'la ligne n’est pas dite « nulle part »')
})

test('LE TEST QUI COMPTE (garde-fou de l’ancienne pop-up, transposé) : aucune période ne se perd aux DEUX bouts de la fenêtre — avec ou sans calcul', async () => {
  // Une periode commencee avant aujourd'hui, une autre qui finit apres le
  // dernier jour de la fenetre : toutes deux se montrent, a leurs vraies dates.
  const avant = { id: 'ev-avant', nom: 'Foire d’automne', segment: 'evenement:foire_d_automne', date_debut: '2026-11-06', date_fin: '2026-11-11' }
  const apres = { id: 'ev-apres', nom: 'Marché de la Saint-Martin', segment: 'evenement:marche_de_la_saint_martin', date_debut: '2027-11-07', date_fin: '2027-11-12' }
  const a = charger({ declaresEnPlus: [avant, apres] })
  for (const ecran of [await a(), await a.sansCalcul()]) {
    assert.ok(ecran.fenetre.debut > avant.date_debut && ecran.fenetre.fin < apres.date_fin, 'les deux périodes sont bien à cheval')
    for (const ev of [avant, apres]) {
      const e = ecran.evenements.find(x => x.cle === ev.segment)
      assert.ok(e, `${ev.nom} est perdu ${ecran.calcul_indisponible ? '(sans calcul)' : ''}`)
      assert.deepEqual([e.debut, e.fin], [ev.date_debut, ev.date_fin], `${ev.nom} garde ses vraies dates`)
    }
  }
})

test('dette 138 : sans la couverture du calendrier scolaire, la liste sans calcul reste — seule l’alerte se perd', async () => {
  const degrade = await charger({ couvertureEnPanne: true }).sansCalcul()
  assert.equal(degrade.vacances_incertaines_apres, null)
  assert.ok(degrade.evenements.length > 0)
})

test('dette 138 : si la lecture des événements tombe aussi, l’assemblée dégradée lève — l’endpoint dit alors le motif seul', async () => {
  await assert.rejects(charger({ lectureEnPanne: new Error('yield_events : panne') }).sansCalcul(), /panne/)
})

// ─── LE BANC DE L'ENDPOINT ─────────────────────────────────────────────────
const TITULAIRE = '11111111-1111-4111-8111-111111111111'
const MEMBRE = '22222222-2222-4222-8222-222222222222'
const BIEN_A = { id: 'aa11bb22-cc33-4dd4-8ee5-ff6677889900', user_id: TITULAIRE, name: 'Colomiers', provider: 'channex', provider_property_id: 'ref-a', zone_scolaire: 'C', archive_le: null }
const BIEN_B = { id: 'bb22cc33-dd44-4ee5-8ff6-001122334455', user_id: TITULAIRE, name: 'La bulle', provider: 'channex', provider_property_id: 'ref-b', zone_scolaire: 'C', archive_le: null }
const BIEN_NU = { id: 'cc33dd44-ee55-4ff6-8007-112233445566', user_id: TITULAIRE, name: 'Anglet', provider: 'channex', provider_property_id: null, zone_scolaire: 'B', archive_le: null }
const RANGE = { id: 'dd44ee55-ff66-4007-8118-223344556677', user_id: TITULAIRE, name: 'Rangé', provider: 'channex', provider_property_id: 'ref-r', zone_scolaire: 'C', archive_le: '2026-11-03T20:42:19.342Z' }
const PROFIL = { id: 'profil-1', account_user_id: TITULAIRE, member_user_id: MEMBRE, active: true, accepted_at: '2026-01-01' }

const MODULES = ['../api/ecran/evenements', '../lib/require-permission', '../lib/permissions', '../lib/compte-requetes']

function preparerEndpoint ({ user = TITULAIRE, profil = null, permissions = null, biens = [BIEN_A, BIEN_B, BIEN_NU, RANGE], assembler = null, sansCalcul = null, panneListe = false } = {}) {
  const etat = { tables: [], fetchs: 0, assemblees: [], sansCalcul: [] }
  // ⚠ CHAQUE LECTURE DU DOUBLE PASSE PAR `fetch`, comme supabase-js : sinon le
  // compteur de `Server-Timing` ne serait jamais traverse.
  globalThis.fetch = async () => { etat.fetchs++; return { ok: true } }
  const viaFetch = chemin => globalThis.fetch(process.env.SUPABASE_URL + chemin)
  const client = {
    auth: { getUser: async () => { await viaFetch('/auth/v1/user'); return user ? { data: { user: { id: user } }, error: null } : { data: null, error: { message: 'x' } } } },
    from (nom) {
      etat.tables.push(nom)
      const q = { f: {} }
      const chaine = {
        select () { return chaine },
        eq (c, v) { q.f[c] = v; return chaine },
        is (c, v) { q.f[c] = v; return chaine },
        in () { return chaine }, or () { return chaine }, order () { return chaine }, limit () { return chaine },
        // 4c, etape 2 : la lecture des comparables (`gte`, compte en `head`).
        // Sans elle, chaque test de ce fichier passait par sa PANNE (review).
        gte () { return chaine },
        maybeSingle: async () => { const r = await lire(); return { data: (r.data || [])[0] || null, error: r.error } },
        then (ok, ko) { return lire().then(ok, ko) }
      }
      async function lire () {
        await viaFetch('/rest/v1/' + nom)
        if (nom === 'properties') {
          if (panneListe && !q.f.id) return { data: null, error: { message: 'relation properties : panne 10.0.0.12' } }
          let c = biens.filter(b => q.f.user_id == null || b.user_id === q.f.user_id)
          if ('archive_le' in q.f) c = c.filter(b => b.archive_le === q.f.archive_le)
          if (q.f.id) c = c.filter(b => b.id === q.f.id)
          return { data: c, error: null }
        }
        if (nom === 'profiles') {
          const ok = profil && profil.account_user_id === q.f.account_user_id && profil.member_user_id === q.f.member_user_id
          return { data: ok ? [profil] : [], error: null }
        }
        if (nom === 'profile_permissions') return { data: permissions && profil ? [{ ...permissions, profile_id: profil.id }] : [], error: null }
        if (nom === 'comparables_retenus') return { count: 0, error: null }
        return { data: [], error: null }
      }
      return chaine
    }
  }
  const abs = require.resolve(path.join(__dirname, '..', 'node_modules/@supabase/supabase-js'))
  const m = new Module(abs); m.exports = { createClient: () => client }; m.loaded = true
  require.cache[abs] = m
  // L'assemblee est doublee ici : son contenu a son propre banc, plus haut.
  const absE = require.resolve('../lib/yield/ecran-evenements')
  const e = new Module(absE)
  e.exports = { assemblerEcranEvenements: async (s, bien, compte, opt) => {
    etat.assemblees.push({ bien: bien.id, compte, opt })
    if (assembler) return assembler(bien)
    return { fenetre: { debut: opt.aujourdHui, fin: opt.aujourdHui }, niveaux: null, evenements: [], nuits: [], reglages_position: { lignes: [], sans_nuit: [], hors_zone: [] } }
  },
  // Dette 138 (4d, etape 4) : la liste sans le calcul, appelee SEULEMENT quand
  // l'assemblee complete est tombee. Sans double fourni, elle tombe aussi.
  assemblerSansCalcul: async (s, bien, opt) => {
    etat.sansCalcul.push({ bien: bien.id, opt })
    if (sansCalcul) return sansCalcul(bien, opt)
    throw new Error('liste : panne 10.0.0.13')
  } }
  e.loaded = true
  require.cache[absE] = e
  for (const mod of MODULES) { try { delete require.cache[require.resolve(mod)] } catch {} }
  return etat
}
function reponse () {
  const r = { code: null, body: null, entetes: {} }
  r.status = c => { r.code = c; return r }
  r.json = b => { r.body = b; return r }
  r.setHeader = (k, v) => { r.entetes[String(k).toLowerCase()] = v; return r }
  return r
}
const req = (query = {}, method = 'GET', compte = null) => ({ method, query, body: null, headers: { authorization: 'Bearer jeton', ...(compte ? { 'x-compte': compte } : {}) } })
const MEMBRE_SUR_A = (perm = {}) => ({ user: MEMBRE, profil: PROFIL,
  permissions: { reservations: 'read', reglages: 'none', property_scope: 'some', property_ids: [BIEN_A.id], property_refs: ['ref-a'], ...perm } })
async function appeler (opts, query, method, compte) {
  const etat = preparerEndpoint(opts)
  const handler = require('../api/ecran/evenements')
  const res = reponse()
  await handler(req(query, method, compte), res)
  return { res, etat }
}

test('LE TEST QUI COMPTE : un membre limité à un logement ne voit que lui — l’autre n’est ni listé, ni servi', async () => {
  const { res } = await appeler(MEMBRE_SUR_A(), {}, 'GET', TITULAIRE)
  assert.equal(res.code, 200)
  assert.deepEqual(res.body.biens, [{ id: BIEN_A.id, nom: 'Colomiers' }])
  assert.equal(res.body.bien, BIEN_A.id)
  const { res: autre, etat } = await appeler(MEMBRE_SUR_A(), { bien: BIEN_B.id }, 'GET', TITULAIRE)
  assert.equal(autre.code, 404)
  assert.equal(etat.assemblees.length, 0, 'aucun calcul pour un bien hors du périmètre')
  assert.ok(!JSON.stringify(autre.body).includes('La bulle'))
})

test('LE TEST QUI COMPTE : sans le droit « réservations », refus 403 AVANT toute lecture des logements', async () => {
  const { res, etat } = await appeler(MEMBRE_SUR_A({ reservations: 'none' }), {}, 'GET', TITULAIRE)
  assert.equal(res.code, 403)
  assert.equal(etat.tables.includes('properties'), false, 'la liste des logements a été lue avant le refus')
})

test('LE TEST QUI COMPTE : l’en-tête privé est posé avant le premier refus, 405 compris (dette 90)', async () => {
  const { res } = await appeler({}, {}, 'POST')
  assert.equal(res.code, 405)
  assert.equal(res.entetes['cache-control'], 'private, no-store')
  // 4b : le PUT des couches (spec §16.5), sur le meme endpoint.
  assert.equal(res.entetes.allow, 'GET, PUT')
  const sansSession = await appeler({ user: null }, {}, 'GET')
  assert.equal(sansSession.res.code, 401)
  assert.equal(sansSession.res.entetes['cache-control'], 'private, no-store')
})

test('les droits d’écriture suivent « réglages » sur le bien : le titulaire écrit, le membre en lecture non', async () => {
  const titulaire = await appeler({}, { bien: BIEN_B.id })
  assert.equal(titulaire.res.body.droits_ecriture, true)
  const membre = await appeler(MEMBRE_SUR_A(), {}, 'GET', TITULAIRE)
  assert.equal(membre.res.body.droits_ecriture, false)
  const ecrit = await appeler(MEMBRE_SUR_A({ reglages: 'write' }), {}, 'GET', TITULAIRE)
  assert.equal(ecrit.res.body.droits_ecriture, true)
})

test('LE TEST QUI COMPTE : le sélecteur survit — bien non raccordé, calcul en panne : 200, la liste, et le motif', async () => {
  const nu = await appeler({}, { bien: BIEN_NU.id })
  assert.equal(nu.res.code, 200)
  assert.equal(nu.res.body.indisponible, 'bien_non_raccorde')
  assert.equal(nu.etat.assemblees.length, 0)
  assert.equal(nu.res.body.biens.length, 3)
  // Le calcul ET la liste sans calcul en panne : le motif, et le selecteur.
  const panne = await appeler({ assembler: () => { throw new Error('calendar_inventory : panne 10.0.0.12') } }, { bien: BIEN_A.id })
  assert.equal(panne.res.code, 200)
  assert.equal(panne.res.body.indisponible, 'calcul_impossible')
  assert.ok(!/10\.0\.0\.1[23]/.test(JSON.stringify(panne.res.body)), 'le message brut de la base ne sort pas')
  assert.equal(panne.res.body.biens.length, 3)
  assert.equal(panne.etat.sansCalcul.length, 1, 'la liste sans calcul a été tentée')
})

test('LE TEST QUI COMPTE — dette 138 : le calcul en panne ne fait plus perdre la LISTE des événements', async () => {
  const liste = { fenetre: { debut: '2026-12-09', fin: '2027-12-09' }, niveaux: null, niveaux_non_calculables: 'calcul_impossible',
    evenements: [{ cle: 'evenement:festival', nom: 'Festival', debut: '2027-07-03', fin: '2027-07-18', actif: true }],
    nuits: [], reglages_position: { lignes: [], sans_nuit: [], hors_zone: [] }, calcul_indisponible: 'calcul_impossible' }
  const r = await appeler({ assembler: () => { throw new Error('bookings_snapshot : panne 10.0.0.12') }, sansCalcul: () => liste }, { bien: BIEN_A.id })
  assert.equal(r.res.code, 200)
  assert.equal(r.res.body.indisponible, undefined, 'l’écran n’est pas « indisponible » : sa liste est là')
  assert.deepEqual(r.res.body.evenements.map(e => e.nom), ['Festival'])
  assert.equal(r.res.body.calcul_indisponible, 'calcul_impossible')
  assert.equal(r.res.body.calcule_a, undefined, 'rien n’a été calculé : pas d’heure de calcul')
  assert.equal(r.res.body.droits_ecriture, true, 'les gestes qui ne demandent pas de prix restent')
  assert.equal(r.res.body.biens.length, 3)
  assert.ok(!JSON.stringify(r.res.body).includes('10.0.0.12'))
  assert.equal(r.res.entetes['cache-control'], 'private, no-store')
  // Un calcul qui marche n'appelle jamais la liste de repli.
  const ok = await appeler({}, { bien: BIEN_A.id })
  assert.equal(ok.etat.sansCalcul.length, 0)
})

test('un identifiant en majuscules est le même logement ; par défaut, le premier logement RACCORDÉ', async () => {
  const maj = await appeler({}, { bien: BIEN_B.id.toUpperCase() })
  assert.deepEqual([maj.res.code, maj.res.body.bien], [200, BIEN_B.id])
  const defaut = await appeler({ biens: [BIEN_NU, BIEN_A, BIEN_B] }, {})
  assert.equal(defaut.res.body.bien, BIEN_A.id, 'la page ne s’ouvre pas sur un logement sans canal')
})

test('colonne absente ou liste illisible : le motif est dit, jamais un message de la base', async () => {
  const { zone_scolaire: _z, ...sansZone } = BIEN_A
  const cfg = await appeler({ biens: [sansZone] }, {})
  assert.deepEqual([cfg.res.code, cfg.res.body.indisponible], [200, 'configuration_incomplete'])
  assert.equal(cfg.etat.assemblees.length, 0)
  const panne = await appeler({ panneListe: true }, {})
  assert.deepEqual([panne.res.code, panne.res.body], [503, { error: 'lecture_impossible' }])
})

test('un logement archivé n’est ni listé ni servi ; un identifiant mal formé est refusé', async () => {
  const { res } = await appeler({}, {})
  assert.deepEqual(res.body.biens.map(b => b.nom), ['Colomiers', 'La bulle', 'Anglet'])
  const range = await appeler({}, { bien: RANGE.id })
  assert.equal(range.res.code, 404)
  const mal = await appeler({}, { bien: 'pas-un-uuid' })
  assert.equal(mal.res.code, 400)
})

test('LE TEST QUI COMPTE (§8) : `Server-Timing` porte le nombre de requêtes, garde comprise, et `calcule_a` l’heure du calcul', async () => {
  const { res, etat } = await appeler({}, { bien: BIEN_A.id })
  assert.equal(res.code, 200)
  const st = res.entetes['server-timing']
  assert.match(st, /^total;dur=\d+;desc="\d+ requêtes"$/)
  assert.equal(Number(st.match(/"(\d+) requêtes"/)[1]), etat.fetchs, 'le compte doit être celui des lectures réellement faites')
  assert.ok(etat.fetchs >= 3, 'session, liste des logements, fiche du bien')
  assert.ok(!Number.isNaN(Date.parse(res.body.calcule_a)))
  assert.deepEqual(etat.assemblees.map(a => [a.bien, a.compte]), [[BIEN_A.id, TITULAIRE]])
  assert.match(etat.assemblees[0].opt.aujourdHui, /^\d{4}-\d{2}-\d{2}$/)
})
