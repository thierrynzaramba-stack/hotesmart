// tests/prix-hote.test.js — LA MAIN DE L'HOTE sur un bien pilote (arbitrage A bis).
// Spec : docs/specs/spec-yieldflow-v1.md §2 ter, arbitrage A bis (22 sept. 2026).
//
// CE QUE CES TESTS DEFENDENT :
//   1. le cloisonnement est dans le WHERE (compte ET bien) ;
//   2. une table absente vaut « aucune main » ; une panne LEVE (un vide par
//      erreur ferait ecraser le prix de l'hote par le moteur) ;
//   3. l'ecran : la couleur du niveau sur toute la ligne, le prix de l'hote a
//      cote du conseil YieldFlow, la pop-up des evenements.

const test = require('node:test')
const assert = require('node:assert')
const fs = require('node:fs')
const path = require('node:path')
const { prixHoteDuBien, poserPrixHote, retirerPrixHote, purgerPrixHotePasses } = require('../lib/prix-hote')

const COMPTE = '11111111-1111-4111-8111-111111111111'
const BIEN = '22222222-2222-4222-8222-222222222222'
const lire = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8')

function fausseBase (lignes = [], { erreur = null } = {}) {
  const journal = []
  return { journal, from (table) {
    assert.ok(['prix_hote', 'prix_hote_journal'].includes(table), 'ce module ne touche que ses tables')
    const q = { op: 'select', f: [], ligne: null }
    q.select = () => q; q.eq = (c, v) => { q.f.push([c, v]); return q }
    q.gte = () => q; q.lte = () => q; q.lt = (c, v) => { q.lt_ = v; return q }
    q.in = (c, v) => { q.in_ = [c, v]; return q }
    q.upsert = (rows, o) => { q.op = 'upsert'; q.ligne = rows; q.opts = o; return q }
    q.delete = () => { q.op = 'delete'; return q }
    q.insert = rows => { q.op = 'insert'; q.ligne = rows; return q }
    q.then = (res, rej) => {
      journal.push({ op: q.op, f: q.f, ligne: q.ligne, opts: q.opts, in_: q.in_, lt_: q.lt_ })
      if (erreur) return Promise.resolve({ data: null, error: erreur }).then(res, rej)
      if (q.op === 'delete') return Promise.resolve({ data: lignes.filter(l => !q.in_ || q.in_[1].includes(l.stay_date)), error: null }).then(res, rej)
      return Promise.resolve({ data: q.op === 'select' ? lignes : null, error: null }).then(res, rej)
    }
    return q
  } }
}

test('LE TEST QUI COMPTE : poser et retirer portent le compte ET le bien, les prix sont en centimes entiers', async () => {
  const sb = fausseBase()
  const r = await poserPrixHote(sb, { userId: COMPTE, propertyId: BIEN, nuits: [{ date: '2026-10-15', cents: 13000 }, { date: '2026-10-16', cents: 13000.4 }] })
  assert.equal(r.ok, true); assert.equal(r.posees, 2)
  const up = sb.journal.find(j => j.op === 'upsert')
  assert.deepEqual(up.ligne.map(l => [l.user_id, l.property_id, l.stay_date, l.rate_cents]), [[COMPTE, BIEN, '2026-10-15', 13000], [COMPTE, BIEN, '2026-10-16', 13000]])
  assert.equal(up.opts.onConflict, 'property_id,stay_date', 'une nuit, un seul prix de l hote')
  const sb2 = fausseBase([{ stay_date: '2026-10-15' }])
  const x = await retirerPrixHote(sb2, { userId: COMPTE, propertyId: BIEN, dates: ['2026-10-15', 'n importe quoi'] })
  assert.equal(x.ok, true); assert.deepEqual(x.retirees, ['2026-10-15'])
  const del = sb2.journal.find(j => j.op === 'delete')
  assert.ok(del.f.some(([c, v]) => c === 'user_id' && v === COMPTE) && del.f.some(([c, v]) => c === 'property_id' && v === BIEN), 'cloisonne dans le WHERE')
  assert.deepEqual(del.in_, ['stay_date', ['2026-10-15']], 'une date invalide n est pas envoyee')
})

test('une nuit invalide ou un prix nul est refuse sans ecriture', async () => {
  const sb = fausseBase()
  assert.equal((await poserPrixHote(sb, { userId: COMPTE, propertyId: BIEN, nuits: [{ date: '2026-02-30', cents: 100 }] })).raison, 'nuit_invalide')
  assert.equal((await poserPrixHote(sb, { userId: COMPTE, propertyId: BIEN, nuits: [{ date: '2026-10-15', cents: 0 }] })).raison, 'nuit_invalide')
  assert.equal((await poserPrixHote(sb, { userId: 'x', propertyId: BIEN, nuits: [] })).raison, 'parametres_invalides')
  assert.equal(sb.journal.length, 0)
})

test('LE TEST QUI COMPTE : la table ABSENTE vaut « aucune main » ; une PANNE leve — un vide par erreur ferait ecraser le prix de l hote', async () => {
  const absente = fausseBase([], { erreur: { code: 'PGRST205', message: "Could not find the table 'public.prix_hote'" } })
  assert.deepEqual(await prixHoteDuBien(absente, BIEN, '2026-10-01', '2026-10-31'), new Map())
  const panne = fausseBase([], { erreur: { code: '57014', message: 'statement timeout' } })
  await assert.rejects(() => prixHoteDuBien(panne, BIEN, '2026-10-01', '2026-10-31'), /lecture : statement timeout/)
  const ok = fausseBase([{ stay_date: '2026-10-15', rate_cents: 13000 }])
  assert.deepEqual([...await prixHoteDuBien(ok, BIEN, '2026-10-01', '2026-10-31')], [['2026-10-15', 13000]])
  await assert.rejects(() => prixHoteDuBien(ok, 'pas-un-uuid', '2026-10-01', '2026-10-31'), /uuid/)
})

test('la purge ne touche que le PASSE du bien', async () => {
  const sb = fausseBase()
  await purgerPrixHotePasses(sb, BIEN, '2026-10-01')
  const del = sb.journal.find(j => j.op === 'delete')
  assert.equal(del.lt_, '2026-10-01'); assert.ok(del.f.some(([c, v]) => c === 'property_id' && v === BIEN))
})

// ─── L'ECRAN ────────────────────────────────────────────────────────────────
const PAGE = lire('apps/yield/prix.html').replace(/\/\*[\s\S]*?\*\//g, '').split('\n').filter(l => !/^\s*\/\//.test(l)).join('\n')
const FEUILLE = lire('public/style.css')

test('LE TEST QUI COMPTE : la couleur du niveau est une BULLE sur le badge, jamais sur toute la ligne', () => {
  // Premier retour : « comme la maquette Excel » (toute la ligne). Second
  // retour, le meme jour : « toute la ligne coloree n est pas agreable — une
  // bulle seulement au niveau de la grille ecrite ». La ligne garde son ETAT.
  const ligne = PAGE.slice(PAGE.indexOf('function ligne (n, barA, barN1)'), PAGE.indexOf('function pourquoi (n)'))
  assert.ok(!/\$\{niveau\}/.test(ligne), 'plus de classe de niveau sur le tr')
  assert.match(ligne, /<tr class="\$\{we \? 'we' : ''\} \$\{etat\} /, 'la ligne porte son etat')
  assert.match(ligne, /class="yp-niveau yp-niv-badge \$\{CLASSES\[n\.niveau\] \|\| ''\}/, 'la bulle est sur le mot du niveau')
  // ⚠ LA REGLE A CHANGE DE SELECTEUR, PAS D'INTENTION. Jusqu'au 3 novembre
  // 2026 le fond venait de `.yp-niv-badge.n-*` ; l'echelle d'encre le pose
  // sur la classe NUE `.n-*`, qui porte aussi l'encre et le lisere. Ce que
  // ce test garde reste le meme : la couleur est sur la BULLE, jamais sur
  // la ligne — et la premiere assertion de ce test, elle, n'a pas bouge.
  for (const c of ['n-base', 'n-moyen', 'n-haut', 'n-tres-haut', 'n-exceptionnel']) {
    // ⚠ LE FOND PASSE PAR --niveau-fond, et ce n'est pas un detail d'ecriture :
    // pose en direct, il perdait contre `.yp-niv { background: var(--bg) }`,
    // declare plus bas a specificite egale — les cinq cartes rendaient BLANC
    // (mesure navigateur du 3 novembre 2026, niveau 5 en blanc sur blanc).
    // ⚠ ET ELLES SONT DANS public/style.css, PAS DANS LA PAGE, depuis le
    // 3 novembre 2026 : deux ecrans les emploient — celui-ci et le marche —
    // donc les ecrire dans chaque page refaisait la copie que le chantier de
    // la source unique venait de fermer.
    assert.match(FEUILLE, new RegExp(`\\.${c}\\s*\\{[^}]*--niveau-fond: var\\(--niveau-[1-5]\\)`), `la pastille ${c} a son fond`)
  }
})

test('LE TEST QUI COMPTE : sur un bien pilote, le prix se modifie sur la ligne, le conseil YieldFlow reste a cote, et la main part avec `prix_hote: true`', () => {
  const editer = PAGE.slice(PAGE.indexOf('function editerPrix (date, bouton)'), PAGE.indexOf('async function retirerPrix'))
  assert.ok(editer.includes('YieldFlow : ${conseil}'), 'le conseil reste affiche a cote de la saisie')
  assert.ok(editer.includes("apiClient.calendar.save(bien, [{ date_from: date, date_to: date, rate: v }], { prix_hote: true })"), 'la porte du calendrier, avec le drapeau explicite')
  const ligne = PAGE.slice(PAGE.indexOf('function ligne (n, barA, barN1)'), PAGE.indexOf('function pourquoi (n)'))
  assert.ok(ligne.includes("pilote && n.ouverte === true ? `<button class=\"yp-editer\" data-editer="), 'le bouton n existe que sur un bien pilote, nuit ouverte')
  assert.ok(ligne.includes('votre prix') && ligne.includes('YieldFlow : ${euros(n.suggestion)}'), 'votre prix, et ce que YieldFlow proposait')
  assert.ok(ligne.includes('data-retirer='), 'et un geste pour revenir au prix YieldFlow')
  assert.match(PAGE, /retirerPrixHote: \(propertyId, dates\)/.test(lire('shared/api-client.js')) ? /apiClient\.calendar\.retirerPrixHote/ : /jamais/, 'le retrait passe par le client API')
})

test('LE TEST QUI COMPTE : l ecran « Quand vos prix bougent » — ce qui RESTE de la pop-up Evenements', () => {
  // ⚠ CE TEST A CHANGE LE 28 OCTOBRE 2026, ET IL DIT CE QU'IL A PERDU.
  // Il gardait le calendrier du MOIS de la pop-up : un tableau, la teinte du
  // niveau sur chaque case, un contour unifie par evenement. Ce calendrier a
  // ete RETIRE, sur demande de Thierry (« la page evenement est inbuvable
  // […] incomprehensible »).
  //
  // ⚠ ET CE N'EST PAS UNE PERTE DE FOND, c'est la fin d'un doublon : la page
  // qui ouvre cette fenetre porte DEJA le tableau du mois, nuit par nuit,
  // avec les prix, les niveaux, le « ~ » des projections et le « ✎ » des prix
  // de l'hote. La grille de 54 px en etait une seconde verite, plus pauvre —
  // cinq informations par case et DEUX codes couleur superposes.
  // Inventaire complet : docs/specs/spec-yf-ecran-periodes.md §2.
  //
  // Ce qui suit est ce qui SURVIT, et qui doit survivre.
  assert.match(PAGE, /id="yp-ouvrir-ev"/); assert.match(PAGE, /id="yp-ov-ev" role="dialog"/)
  const pop = PAGE.slice(PAGE.indexOf('async function rendrePopup'), PAGE.indexOf('function ligneHtml'))

  // FOND CONSERVE 1 : les periodes viennent du calendrier de PILOTAGE
  // (segments), jamais des couches « jour de semaine ». La semaine et le
  // week-end sont des couches, pas des periodes — s'ils entraient dans cette
  // liste, l'hote croirait pouvoir les regler ici.
  assert.ok(pop.includes('(ev.calendrier || [])'), 'les periodes viennent du calendrier de pilotage')
  assert.ok(!/weekend/i.test(pop.slice(0, pop.indexOf('const entrees'))),
    'aucune couche jour-de-semaine avant les entrees : ce n est pas une periode')

  // FOND CONSERVE 2 : on peut toujours ajouter une periode.
  assert.ok(pop.includes("id=\"ev-ajouter\"") && PAGE.includes('+ Ajouter une période'),
    'le geste d ajout existe toujours — derriere un bouton desormais')

  // FOND CONSERVE 3 : les portes d'entree. ⚠ DEPUIS LE 25 NOVEMBRE 2026
  // (decision de Thierry), le menu « Vos evenements » ouvre la PAGE du lot 4,
  // et la pop-up reste en service jusqu'a 4d par deux portes : le bouton de la
  // Prediction de prix, et « + Ajouter un evenement » de la page
  // (tests/yf-evenements-lien.test.js).
  assert.match(lire('components/sidebar.js'), /href="\/apps\/yield\/evenements"/)
  assert.ok(PAGE.includes('id="yp-ouvrir-ev"'), 'la Prediction de prix garde sa porte vers la pop-up')
  // ⚠ DEPUIS LE SOUS-LOT 4d (2 decembre 2026, spec §19), « + Ajouter un
  // evenement » de la page ouvre le geste d'ajout DANS la page : elle ne mene
  // plus a la pop-up, qui reste atteignable par la Prediction de prix jusqu'a
  // l'etape 4 (tests/yf-evenements-gerer.test.js).
  assert.match(lire('apps/yield/evenements.html'), /<button type="button" class="btn btn--primary yfe-ajouter" data-bind="ajouter" data-ajouter/,
    'la page ajoute chez elle')
  assert.doesNotMatch(lire('apps/yield/evenements.html'), /prix\?evenements=1/, 'et ne mene plus a la pop-up')
  assert.match(lire('apps/yield/evenements.html'), /const ECRAN = '\/api\/ecran\/evenements'/,
    'l adresse /apps/yield/evenements porte le nouvel ecran (lot 4)')

  // FOND RETIRE, ET IL NE DOIT PAS REVENIR PAR INADVERTANCE : deux codes
  // couleur dans la meme case etaient le defaut principal de l'ancien ecran.
  assert.ok(!PAGE.includes('yp-cal'), 'le calendrier du mois de la pop-up ne doit pas revenir')
  assert.ok(!PAGE.includes('EV_COULEUR'), 'ni le second code couleur, par origine')
})

test('correctifs de review : prix REEL affiche et ecart marque, clavier sans propagation, et les DOUZE mois', () => {
  const ligne = PAGE.slice(PAGE.indexOf('function ligne (n, barA, barN1)'), PAGE.indexOf('function pourquoi (n)'))
  assert.ok(ligne.includes('const ecart = n.prix_actuel != null && Math.round(n.prix_actuel * 100) !== Math.round(n.prix_hote * 100)'), 'l ecart memoire / calendrier se voit')
  assert.ok(ligne.includes('euros(n.prix_actuel != null ? n.prix_actuel : n.prix_hote)'), 'le prix affiche est celui du calendrier')
  const editer = PAGE.slice(PAGE.indexOf('function editerPrix (date, bouton)'), PAGE.indexOf('async function retirerPrix'))
  assert.ok(editer.includes("input.addEventListener('keydown', e => { e.stopPropagation();"), 'Entree ne deplie pas la ligne')
  const pop = PAGE.slice(PAGE.indexOf('async function lireEvenements'), PAGE.indexOf('function ligneHtml'))

  // ⚠ CETTE LIGNE A ETE INVERSEE LE 28 OCTOBRE 2026, SUR DECISION DE THIERRY,
  // et c'est une decision de PRODUIT, pas une regression.
  // Elle exigeait « la fenetre du mois affiche, PAS les 12 mois a venir ».
  // La demande est maintenant l'inverse : « l'ecran montre d'abord QUAND les
  // prix montent ou baissent sur 12 mois ». La fenetre par defaut du serveur
  // etait DEJA prospective sur douze mois ; c'est l'ecran qui la bridait, et
  // qui rechargeait donc a chaque fleche — douze mois coutaient vingt-quatre
  // appels (un par mois pour les evenements, un par mois pour les prix).
  assert.ok(pop.includes("apiEv('GET')"), 'les DOUZE mois, en un seul appel')
  assert.ok(!/debut: `\$\{mois\}-01`/.test(pop), 'plus aucune borne au mois affiche')

  // ⚠ « PLUSIEURS EVENEMENTS PAR JOUR » ETAIT UN CORRECTIF DE REVIEW, ET SON
  // DEFAUT N'EXISTE PLUS. Il repondait a : « un Salon dans les vacances de
  // Toussaint ECRASAIT la Toussaint » — parce qu'une case de calendrier ne
  // peut montrer qu'un contour. Dans une liste, deux periodes qui se
  // chevauchent sont DEUX LIGNES : le probleme disparait avec la forme qui le
  // causait. On garde donc l'INVARIANT, pas son ancien moyen — aucune periode
  // ne doit etre perdue a l'affichage.
  assert.ok(pop.includes('const entrees = (ev.calendrier || []).slice()'),
    'toutes les periodes de la fenetre sont rendues, sans filtre ni dedoublonnage')
  assert.ok(!pop.includes('parJour'), 'le regroupement par jour n a plus lieu d etre')

  assert.ok(pop.includes('sv.incertain_apres'), 'l horizon du calendrier scolaire se dit toujours')
  assert.match(lire('scripts/piloter-yieldflow.js'), /prixHote = await prixHoteDuBien\(sb, bien\.id, auj, fin\)/, 'le dry-run voit la main')
})

test('une nuit NON OUVERTE montre les memes informations qu une nuit ouverte : la projection (prix, niveau, quand)', () => {
  const src = lire('api/yield-prix.js')
  // ⚠ CE TEST A CHANGE LE 23 SEPTEMBRE 2026 (regle 17) : il exigeait « jamais
  // fermee ». Demande de Thierry : une nuit FERMEE montre aussi sa projection,
  // sinon un bien ferme a la vente ne montre aucun prix a verifier.
  // La decision vit dans lib/yield/projection.js (table de verite :
  // tests/projection-ecran.test.js) ; l'endpoint l'appelle.
  assert.match(src, /const projection = estProjection\(\{ vendue, delai, ouverte, horsFenetre: horsFenetre\.has\(date\),/, 'la regle de projection, par sa fonction')
  assert.match(src, /n\.prix_actuel != null && !n\.projection\)/, 'et le radar ne compte jamais une projection « a monter »')
  assert.match(src, /ouverte: projection \? true : ouverte/, 'la suggestion est calculee comme si la nuit etait ouverte')
  assert.match(src, /\n\s+projection,\n/, 'et le drapeau voyage')
  const ligne = PAGE.slice(PAGE.indexOf('function ligne (n, barA, barN1)'), PAGE.indexOf('function pourquoi (n)'))
  assert.ok(ligne.includes('} else if (!passe && n.projection && n.suggestion != null) {'), 'la ligne montre la projection')
  assert.ok(ligne.includes('s’ouvrira') && ligne.includes('TEXTES_PROJECTION[n.projection_motif]'), 'et dit quand, ou a quelle condition (table des textes)')
  assert.ok(PAGE.includes("ligne: 'fermée · si vous l’ouvrez'") && PAGE.includes("ligne: 'indisponible · si vous la libérez'"), 'fermee et indisponible disent chacune leur condition')
  assert.ok(ligne.includes("${n.ouverte === false ? '<span class=\"yp-attente\""), 'une nuit fermee qui porte votre prix le dit')
  // La projection se DIT partout ou elle s'affiche : la ligne et le depliant.
  assert.ok(PAGE.includes("const proj = n.projection && n.ouverte !== true"), 'le depliant « pourquoi » la dit')
  // ⚠ LA TROISIEME PLACE A DISPARU LE 28 OCTOBRE 2026, ET LE FOND NE SE PERD
  // PAS. Ces deux lignes gardaient la CASE du calendrier de la pop-up, qui
  // montrait le prix prevu d'une nuit. Ce calendrier est retire : la fenetre
  // ne parle plus de NUITS, elle parle de PERIODES. Une projection n'a donc
  // plus d'endroit ou se dire la — et elle continue de se dire aux deux
  // endroits ou les nuits vivent, la ligne et le depliant, tous deux
  // affirmes juste au-dessus.
  assert.ok(!PAGE.includes('const projete = !!(n && n.projection'),
    'la case de la pop-up n existe plus : sa garde non plus')
})

test('le bandeau du mois porte le CA vendu a ce jour et le N-1 au meme delai, lus dans le pied — sans requete de plus', () => {
  assert.ok(PAGE.includes('<span id="yp-ca"></span>'), 'la place dans le bandeau')
  assert.ok(PAGE.includes("el('yp-ca').innerHTML = bandeauCa(data)"), 'rempli a chaque mois charge')
  assert.ok(PAGE.includes("el('yp-ca').innerHTML = ''"), 'et vide pendant la lecture (jamais le CA du mois precedent)')
  const fn = PAGE.slice(PAGE.indexOf('function bandeauCa (d)'), PAGE.indexOf('function vue (d)'))
  assert.ok(fn.includes('const ad = p.a_date') && fn.includes("if (!ad || ad.ca == null) return ''"), 'le CA du mois vient du pied ; sans chiffre, rien')
  assert.ok(fn.includes('p.a_date_n1 && p.a_date_n1.ca != null && !(cmp && cmp.non_calculable)'), 'le N-1 seulement s il existe et n est pas disqualifie')
  assert.ok(!/fetch\(/.test(fn), 'aucune requete de plus')
})

test('chaque tuile du radar porte le CA vendu a ce jour et le N-1 au meme delai (mois passe : mois entier contre mois entier), venus de pickup', () => {
  const src = lire('api/yield-prix.js')
  // Lot V2.0.1 (dette 17) : la pression — et son CA a date — se calcule dans
  // l'assemblee unique du moteur ; l'ecran la lit dans `ctx.pressionParMois`.
  const matiere = lire('lib/yield/contexte-du-bien.js')
  assert.match(matiere, /ca_a_date: pk\.a_date && pk\.a_date\.ca != null \? pk\.a_date\.ca : null/, 'le CA a ce jour, meme sans N-1')
  assert.match(matiere, /ca_a_date_n1: pk\.a_date_n1 && pk\.a_date_n1\.ca != null \? pk\.a_date_n1\.ca : null/)
  const tuile = src.slice(src.indexOf('const radar = moisRadar.map'), src.indexOf('alertes: {'))
  assert.ok(tuile.includes("ca: prM && prM.ca_a_date != null"), 'la tuile porte `ca`, null sans chiffre — jamais 0')
  assert.ok(tuile.includes('non_calculable: prM.ca_non_calculable'), 'et la disqualification du N-1 voyage avec')
  // (Borne : la fonction qui suit le radar. C'etait `legende`, supprimee le
  // 2 decembre 2026 — decision de Thierry, docs/specs/spec-dettes-159-160.md §8.)
  assert.ok(PAGE.indexOf('function tendanceDuMois (d)') > PAGE.indexOf('function radar (d)'), 'la borne de la tranche existe')
  const rad = PAGE.slice(PAGE.indexOf('function radar (d)'), PAGE.indexOf('function tendanceDuMois (d)'))
  assert.ok(rad.includes('const caN1 = ca && ca.n1 != null && !ca.non_calculable ? ca.n1 : null'), 'un N-1 disqualifie ne s affiche pas')
  assert.ok(rad.includes('<span class="ca"><b>${euros(ca.a_date)}</b>'), 'le montant sur la tuile')
  assert.ok(rad.includes('CA du mois') && rad.includes('CA vendu à ce jour'), 'mois passe / mois a venir se disent differemment')
  assert.ok(/\.yp-rm \.ca \{/.test(PAGE), 'et la classe a un style')
  assert.ok(rad.includes("ca && ca.fiable === false ? ' — sur les ventes datées seulement"), 'un CA sous-compte le dit au survol')
})

test('l ecran s appelle « Prédiction de prix », l etat est un bouton activé / désactivé a cote du logement, et changer d etat se confirme dans les deux sens', () => {
  const brut = lire('apps/yield/prix.html')
  assert.ok(brut.includes('<h1>Prédiction de prix</h1>') && brut.includes('<title>HôteSmart — Prédiction de prix</title>'))
  assert.ok(!brut.includes('Ce qu’il y a à changer aujourd’hui'), 'le sous-titre est parti')
  assert.ok(brut.includes('<button id="yp-etat" class="yp-etat" hidden></button>'), 'le bouton d etat, dans la barre')
  assert.ok(!/name="yp-pilote-choix"/.test(brut), 'les deux cartes radio n existent plus')
  assert.ok(PAGE.includes("etat.textContent = yf ? 'activé' : 'désactivé'"), 'le mot vient de l etat serveur')
  assert.ok(PAGE.includes("etat.onclick = () => confirmerBascule(yf ? 'calendrier' : 'yieldflow')"), 'le clic ouvre une confirmation, jamais la bascule')
  assert.ok(PAGE.includes("L’IA de prédiction des prix va modifier vos tarifs.") && PAGE.includes('avant d’enclencher'), 'activer : l avertissement demande')
  assert.ok(PAGE.includes('Désactiver la prédiction de prix ?') && PAGE.includes("el('yp-des-valider').addEventListener('click', () => basculerPilote('calendrier'))"), 'desactiver : confirme aussi')
  assert.ok(PAGE.includes("etat.disabled = bloque"), 'un logement qui ne peut pas activer a un bouton inerte, et la raison au survol')
  assert.ok(lire('components/sidebar.js').includes('Prédiction de prix'), 'la sidebar suit')
  // Le refus du serveur se lit dans le panneau, qui reste en place (relecture :
  // le bloc est cache en mode calendrier, une raison ajoutee apres etait invisible).
  assert.ok(PAGE.includes("const zone = el('yp-act-etat') || el('yp-des-etat')") && PAGE.includes('zone.textContent = message'), 'le refus s affiche la ou l hote regarde')
  assert.ok(PAGE.includes('<span class="etat" id="yp-des-etat"></span>'), 'la desactivation a sa zone de message')
  // La confirmation s'ouvre SOUS LE BOUTON (#yp-confirm, sous la barre) ; la
  // fenetre d'ouverture, elle, est en bas de page (#yp-pilote apres #yp-contenu).
  assert.ok(brut.indexOf('id="yp-confirm"') < brut.indexOf('id="yp-contenu"') && brut.indexOf('id="yp-contenu"') < brut.indexOf('id="yp-pilote"'), 'confirmation en haut, fenetre en bas')
  const conf = PAGE.slice(PAGE.indexOf('function confirmerBascule'), PAGE.indexOf('const libelleFenetre'))
  assert.ok(conf.includes("const bloc = el('yp-confirm')"), 'la desactivation se confirme sous la barre')
  const dem = PAGE.slice(PAGE.indexOf('function demanderFenetre'), PAGE.indexOf('async function basculerPilote'))
  assert.ok(dem.includes("const bloc = el('yp-confirm')"), 'l activation aussi')
})

test('le bloc des compteurs du mois a disparu ; seule la tendance du mois reste, quand elle agit', () => {
  assert.ok(!PAGE.includes('function action (d)'), 'plus de fonction action')
  assert.ok(!PAGE.includes("'si tout appliqué',") && !PAGE.includes('Ouvrez-les au calendrier'), 'ni ses libelles')
  assert.ok(PAGE.includes('return radar(d) + tendanceDuMois(d) + grilleDuBien(d)'), 'la vue enchaine radar puis tendance')
  const t = PAGE.slice(PAGE.indexOf('function tendanceDuMois (d)'), PAGE.indexOf('function tableau (d)'))
  assert.ok(t.includes("if (!p || p.ecart == null) return ''") && t.includes("if (!exemple) return ''"), 'la tendance se tait quand elle n agit pas')
  assert.ok(!/\.yp-chiffres \{/.test(PAGE), 'le CSS des compteurs est parti avec')
})
