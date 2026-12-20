// tests/budget-ecran.test.js
//
// LE BUDGET D'APPELS PAR ECRAN — spec §7.1 du chantier performance.
// DOC : docs/specs/spec-performance-pages.md
//
// ⚠ CE TEST MANQUAIT, ET LA REVIEW DU LOT (b) L'A RELEVE : sans lui, le
// « 13 appels -> 3 » du lot etait de la PROSE. Un appel remis dans une page ne
// casse rien, ne ralentit rien de visible en recette, et ne se voit pas a la
// lecture d'un diff — il se voit sur le telephone d'un hote en 4G, six mois
// plus tard.
//
// ⚠ IL COMPTE LE CODE, PAS UN NAVIGATEUR (la spec le demande ainsi). Donc il
// compte des SITES D'APPEL, pas des requetes a l'execution : un appel dans une
// boucle compte pour un. Ce qu'il garde est l'INVENTAIRE — quels endpoints une
// page s'autorise a joindre — et c'est exactement ce qui derive.
//
// ⚠ REGLE 19 DE REVIEW.md : CE FICHIER EST UN TEST DE NON-REGRESSION, PAS LE
// GARDE-FOU D'UN CORRECTIF — et il faut le dire, parce qu'il est VERT contre le
// commit precedent (mesure : 3 tests, 3 verts sur `bf811b3`). Il ne pouvait pas
// rougir contre « le code d'avant » : la version fautive qu'il garde n'est pas
// un etat passe du depot, c'est tout etat FUTUR ou un appel serait remis. Sa
// contre-epreuve se fait donc par mutation, et elle est faite : ajouter un
// repli `|| await appel('/api/avis?action=notes')` dans `chargerNotes` le fait
// rougir en nommant l'endpoint fautif.
//
// ⚠ ET L'ATTENDU EST CHIFFRE, PAS BORNE. « <= 4 » laisse passer la quatrieme
// sans rien dire. Une de plus OU une de moins, et le test parle : c'est la
// discipline du depot (`ATTENDU` de bookings-snapshot-troncature, exemptions
// de cache-prive-endpoints).

const test = require('node:test')
const assert = require('node:assert')
const fs = require('node:fs')
const path = require('node:path')

const racine = path.join(__dirname, '..')
const lire = (f) => fs.readFileSync(path.join(racine, f), 'utf8')

// Les endpoints qu'une page joint, par leur chemin.
//
// ⚠ ON NE DEPOUILLE PAS LES COMMENTAIRES PAR REGEX SUR UNE PAGE HTML, ET C'EST
// MESURE. Les deux passes habituelles du depot — `/\*…\*/` puis `//…` — font
// disparaitre PRESQUE TOUT le script de `pages/aujourdhui.html` : il reste
// 1 endpoint sur 6 apres la premiere, zero apres la seconde. Un `/*` de CSS,
// une apostrophe, un `*/` dans une chaine, et le depouilleur avale le fichier.
// Un test de budget qui compte zero appel serait vert pour toujours.
//
// On prend donc le bloc `<script type="module">`, et on ecarte les lignes
// ENTIEREMENT commentees — la forme de loin la plus courante ici, et la seule
// qui cite des endpoints (les commentaires de ce depot nomment beaucoup
// `/api/messages` et `/api/avis` pour expliquer ce qu'on NE fait plus).
function endpointsDe (fichier) {
  const brut = lire(fichier)
  const scripts = [...brut.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi)].map(m => m[1])
  assert.ok(scripts.length, `${fichier} n'a aucun bloc <script>`)
  const utile = scripts.join('\n').split('\n')
    .filter(l => !/^\s*(\/\/|\*|\/\*)/.test(l))
    .join('\n')
  const vus = new Map()
  for (const m of utile.matchAll(/['"`](\/api\/[a-z0-9\-/]+)/gi)) {
    const chemin = m[1].replace(/\/$/, '')
    vus.set(chemin, (vus.get(chemin) || 0) + 1)
  }
  return vus
}

// ⚠ L'ATTENDU EST MESURE, PAS SUPPOSE — 23 octobre 2026, apres le lot (b).
// Il porte les SITES D'APPEL par endpoint, et chaque ligne dit a quoi elle
// sert. Un endpoint qui apparait ici deux fois est une LECTURE et une ACTION
// (un POST de l'hote), ou deux usages distincts : la distinction compte, parce
// qu'une action ne pese pas sur le premier affichage.
const ATTENDU = {
  'pages/aujourdhui.html': {
    // Le premier affichage : trois endpoints, c'est le contrat du lot (b).
    '/api/ecran/aujourdhui': 1,          // l'ecran en un appel
    '/api/menages': 1,                   // la fenetre de 400 jours — lot (d)
    // ⚠ `/api/yield` A DISPARU DE CET INVENTAIRE A L'ETAPE 4, ET C'EST LE PLUS
    // GROS GAIN DE LA REFONTE. Il etait appele DEUX FOIS PAR BIEN, apres le
    // premier affichage : mesure du 22 octobre 2026 en production, compte reel a
    // 4 logements, 72 requetes Supabase et 586 Ko — a lui seul 72 % des requetes
    // de la page, pour du CA et du TO sur 30 jours, c'est-a-dire exactement de
    // la donnee NON URGENTE.
    //
    // Ses trois consommateurs ont trouve leur place : le CA 30 j par bien est
    // remplace par le bloc « Revenus nets » (en mois de VERSEMENT, decision Q3,
    // inventaire I29), les min/max mensuels partent dans la fiche du logement
    // (Q4, I30, dette 96), et le repli « non raccorde » vit deja sur /logements.
    //
    // ⚠ SA LIGNE EST RETIREE, PAS COMMENTEE, parce que le message de ce test le
    // demande : « UN DE MOINS : il a ete replie, retirez sa ligne pour que le
    // gain soit garde. » Le jour ou un appel par bien revient sur cet ecran, ce
    // test rougira — et c'est tout l'objet.
    // Et une ACTION, qui ne part que sur un clic de l'hote.
    '/api/incidents-acquitter': 1,
    // ⚠ LA VUE ANNEE, ET ELLE NE PART QUE SUR UN CLIC (27 octobre 2026).
    // Ce test demande de nommer a quoi sert un appel de plus et pourquoi il ne
    // pouvait pas entrer dans l'appel d'ecran. Les deux raisons :
    //   · ce qu'il sert — douze mois de DEUX annees, par logement, pour la
    //     courbe de la vue Annee ;
    //   · pourquoi il n'entre pas dans l'appel d'ouverture — parce qu'il serait
    //     alors paye par CHAQUE hote a CHAQUE visite, pour un ecran que
    //     beaucoup n'ouvriront jamais. Le budget du PREMIER AFFICHAGE reste
    //     donc a deux appels : celui-ci n'y figure pas, il arrive au clic.
    //
    // ⚠ ET IL NE CROIT PAS AVEC LE NOMBRE DE LOGEMENTS : un seul appel rend
    // les douze mois des deux annees pour TOUS les biens. C'est ce que le test
    // « l'accueil n'a PLUS AUCUN appel par bien » garde juste en dessous.
    //
    // ⚠ DEUX SITES D'APPEL DEPUIS LE 28 OCTOBRE 2026, et le second se justifie
    // ici parce que ce test l'exige avant de l'inscrire :
    //   1. `chargerAnnee` — les douze mois des deux annees, au clic sur
    //      « Annee ».
    //   2. `chargerComparables` — la BANDE DES COMPARABLES d'UN logement, au
    //      clic sur SA PASTILLE.
    // Pourquoi le second ne pouvait pas entrer dans le premier : au moment du
    // clic sur « Annee », AUCUN logement n'est choisi — la pastille est un
    // geste humain qui vient apres. Charger d'avance les bandes de tous les
    // biens multiplierait la lecture par leur nombre, pour une donnee que
    // personne n'a demandee, et ferait exactement ce que ce test interdit :
    // un cout qui croit avec le parc.
    // ⚠ ET IL NE S'APPELLE QU'UNE FOIS PAR BIEN : `etat.comparablesParBien`
    // garde la reponse, cle posee AVANT l'appel pour que deux clics rapides
    // n'en lancent pas deux. Revenir sur une pastille deja vue ne coute rien.
    // ⚠ NI L'UN NI L'AUTRE N'EST DANS LE BUDGET DU PREMIER AFFICHAGE : il
    // reste a DEUX appels, et c'est ce que le test du chargement garde.
    // ⚠ UN TROISIEME SITE LE 25 NOVEMBRE 2026, et voici les deux reponses que
    // ce test exige avant de l'inscrire (spec-revenus-comparables §7) :
    //   A QUOI IL SERT : `chargerDetailComparables` — le DETAIL de chaque
    //   comparable d'UN logement (decisions D1-D3 de Thierry : un tableau,
    //   une ligne par comparable, les 12 derniers mois et les 3 prochains),
    //   au clic sur « Afficher » dans la legende.
    //   POURQUOI IL N'ENTRE PAS DANS LA BANDE : la bande part au clic sur la
    //   pastille, et la plupart des regards s'arretent a elle. Y joindre le
    //   detail ferait payer a chaque pastille quinze mois par comparable que
    //   personne n'a demandes. Et il ne depend pas de l'annee affichee (il
    //   glisse avec le jour) : une fois par logement et par session.
    // ⚠ IL N'EST PAS NON PLUS DANS LE PREMIER AFFICHAGE : deux appels.
    '/api/ecran/revenus-annee': 3,
    // ⚠ UN DE PLUS, LE 29 OCTOBRE 2026, ET VOICI LES DEUX REPONSES QUE CE TEST
    // EXIGE AVANT DE L'INSCRIRE.
    //   A QUOI IL SERT : la SUITE du bloc « Derniers avis », trois par trois,
    //   au DEFILEMENT. Decision de Thierry du 29 octobre (option 3) : « 30
    //   jours, puis un lien vers /avis ».
    //   POURQUOI IL NE POUVAIT PAS ENTRER DANS L'APPEL D'ECRAN : parce qu'il
    //   depend d'un GESTE et d'un CURSEUR. Les trois premiers avis arrivent
    //   bien avec l'appel d'ecran, comme avant ; la suite se demande a partir
    //   de la derniere carte AFFICHEE, que le serveur ne connait pas au
    //   chargement. Tout descendre d'avance ferait payer a chaque hote, a
    //   chaque visite, un historique que personne n'a demande — mesure en
    //   production le 29 octobre : 16 avis avec texte sur 30 jours, et 645 au
    //   total.
    // ⚠ ET IL N'EST PAS DANS LE BUDGET DU PREMIER AFFICHAGE : celui-ci reste a
    // DEUX appels, et c'est le test du chargement qui le garde. Un hote qui ne
    // defile pas ne paie jamais cette ligne.
    '/api/ecran/avis-recents': 1
  },
  // ⚠ LE CALENDRIER ENTRE DANS CE TEST LE 28 OCTOBRE 2026, avec le lot
  // « acces YieldFlow ». Il n'y etait pas : son inventaire d'appels pouvait
  // donc grossir sans que rien ne parle, et le lot y ajoutait justement un
  // endpoint. Mesure du jour, sur l'arbre du lot.
  //
  // ⚠ CET ECRAN N'EST PAS ENCORE UN « UN ECRAN = UN ENDPOINT » : il lit le
  // coeur par `/api/calendar`, et `/api/yield-pilote` part UNE FOIS PAR BIEN
  // PILOTE au chargement (la fenetre du 4e etat, dette 20). C'est un 1 + N
  // ANTERIEUR a ce lot, et il est nomme ici pour qu'il cesse d'etre invisible
  // — il se replie au lot (d), quand le calendrier aura son endpoint d'ecran.
  'pages/calendrier.html': {
    '/api/calendar': 3,              // GET l'ecran, POST save, POST fermetures
    '/api/messages': 1,              // la fiche d'une resa : le fil du sejour
    // creer, modifier, annuler — des ACTIONS ; puis, depuis le 4 decembre 2026
    // (spec annuler-rembourser §10), l'APERCU et l'annulation remboursee d'une
    // vente du moteur. Les deux partent AU CLIC, jamais a l'ouverture de la
    // fiche : des montants payes se relisent au geste, ils n'entrent pas dans
    // l'appel d'ecran (interdit de cache, point 3). Un test d'execution le
    // garde : tests/annulation-moteur-fiche.test.js (« aucun appel de plus »).
    '/api/reservation-directe': 5,
    '/api/yield-pilote': 1,          // la fenetre du pilote, par bien pilote
    // ⚠ ET CELUI-CI NE PART QUE SUR UN GESTE. C'est toute la condition de
    // l'exception datee du 28 octobre 2026 (spec-yf-bouton-calendrier §6 bis) :
    // le menu YieldFlow compte au CLIC, pour un seul bien. Le jour ou il
    // partirait avec la page, ce serait le defaut mesure le 22 octobre sur
    // l'accueil — un appel par bien, 72 requetes, 586 Ko. Un test d'execution
    // le garde en plus de celui-ci : tests/yf-bouton-calendrier.test.js.
    '/api/yield-menu': 1,
    // ⚠ LA FACTURE DU VOYAGEUR, ET ELLE NE PART QU'AU CLIC (11 novembre 2026,
    // etape 2b du lot facture). Les deux reponses que ce test exige :
    //   A QUOI IL SERT : les GESTES de l'hote sur la facture, depuis la fiche
    //   d'une reservation — envoyer le lien, copier un lien, remplir a la place
    //   du voyageur. UN site d'appel (`posterFacture`) pour les trois.
    //   POURQUOI IL N'ENTRE PAS DANS L'APPEL D'ECRAN : ce sont des ECRITURES,
    //   declenchees par un geste. L'ETAT de la facture, lui, arrive dans la
    //   reponse que la fiche lit deja (`/api/calendar?booking=`) : aucun appel
    //   de plus a l'ouverture de la fiche (mesure AVANT/APRES dans
    //   docs/specs/spec-facture-voyageur.md §9).
    '/api/factures-voyageur': 1
  },
  // ⚠ LA PAGE AVIS ENTRE DANS CE TEST LE 8 NOVEMBRE 2026, avec sa refonte V5
  // (docs/specs/avis-v5). Mesure AVANT en production le meme jour : 3 appels
  // `/api` au chargement (`membres`, `avis?action=auto-validation`,
  // `avis?action=cartes`), derriere dix lectures Supabase du vieux socle, ecran
  // complet a 4,8 s. Apres : UN appel d'ecran.
  // ⚠ LES DEUX SITES SONT DES CONSTANTES, posees une fois en tete du module :
  // c'est l'INVENTAIRE que ce test garde. Ce qui part a l'execution (un seul
  // appel au chargement, le meme a 1 et a 12 logements) est mesure en cliquant,
  // dans tests/avis-v5.test.js.
  'pages/avis.html': {
    '/api/ecran/avis': 1,   // l'ecran en un appel (et ses relectures : filtre, geste)
    '/api/avis': 1          // les GESTES seulement : corriger, confirmer, saisir, sejours de la saisie
  },
  // ⚠ « CE QUI FAIT BOUGER VOS PRIX » ENTRE DANS CE TEST LE 9 NOVEMBRE 2026,
  // avec sa page (lot 4, 4a). Mesure AVANT en production le meme jour, sur
  // l'ancienne pop-up : 5 appels `/api` (dont `/api/yield-evenements` DEUX
  // fois) et 10 appels Supabase directs. Apres : UN appel d'ecran, aussi pour
  // changer de logement. Les gestes (etape 3, meme jour) passent par
  // `/api/yield-evenements` — jamais au chargement.
  'apps/yield/evenements.html': {
    '/api/ecran/evenements': 1,   // l'ecran en un appel (et sa relecture apres un geste)
    '/api/yield-evenements': 1    // les GESTES seulement : PUT (simuler, confirmer), PATCH (zone, crans d'avant)
  },
  // ⚠ LA PAGE CHARGES NAIT DANS CE TEST LE 10 NOVEMBRE 2026 (compte de charges,
  // lot 3, spec §13.7). Ecran neuf : pas de mesure AVANT. UN appel d'ecran
  // peint la page entiere — file, totaux, liste, entites, logements — et la
  // page suivante de la liste passe par LE MEME endpoint, avec un curseur.
  // ⚠ L'ENVOI DU FICHIER NE FIGURE PAS ICI, ET C'EST VOULU : il part a l'URL
  // signee du stockage que `envoi` rend, pas vers une fonction `/api`. Un
  // geste, jamais au chargement. Ce qui part a l'execution est mesure en
  // cliquant, dans tests/charges-page.test.js.
  'pages/charges.html': {
    '/api/ecran/charges': 1, // l'ecran en un appel (et « Afficher plus », et les relectures apres un geste)
    '/api/charges': 1        // les GESTES seulement : envoi, confirmer, valider, trancher, supprimer, consulter
  },
  // ⚠ LA PAGE RÉSERVATION DIRECTE ENTRE DANS CE TEST LE 13 DÉCEMBRE 2026, avec
  // son passage en V5 (spec-pages-v5.md §3.3). Mesure AVANT en production le
  // même jour : 9 appels au chargement (`membres`, `booking-links`, et
  // 7 lectures Supabase de l'ancien menu). APRÈS : UN site d'appel, une
  // constante `API` qui sert la liste au chargement ET les gestes (créer,
  // renommer, coefficient, révoquer, conditions) — eux ne partent qu'au clic.
  // ⚠ RÈGLE 19 : CETTE LIGNE EST VERTE CONTRE L'ANCIENNE PAGE (mesuré sur
  // `44d6a75a`), parce que son script n'avait déjà qu'un site d'appel : ses
  // huit autres appels venaient de `components/sidebar.js`, que ce test ne lit
  // pas. C'est une garde de NON-RÉGRESSION ; le gain se mesure en recette
  // (Resource Timing, spec §3.3 point 8), pas ici.
  'apps/reservation-directe/index.html': {
    '/api/booking-links': 1
  },
  // ⚠ LES ÉCRANS DU MARCHÉ (YieldFlow) INTÉGRÉS AU SOCLE V5 (15 novembre 2026,
  // docs/specs/spec-integration-v5-lot-2.md, sous-lot 2a). Lecture seule, des
  // résumés calculés par le cron. Sites d'appel IDENTIQUES à ceux d'avant
  // l'intégration (mesuré sur fb93b24e) ; pas d'endpoint d'écran (il
  // demanderait un fichier api/, hors du lot — spec §6, point 1).
  'apps/yield/marche-temperature.html': {
    '/api/marche-temperature': 1 // le modèle AirROI du logement, au chargement et au changement de logement
  },
  'apps/yield/marche.html': {
    '/api/yield-marche': 1   // l'étude du marché (vue calendrier), au chargement et au changement de logement
  },
  'apps/yield/marche-global.html': {
    '/api/marche-global': 1,      // l'historique du marché (sections 1 à 3)
    '/api/marche-temperature': 1  // le modèle AirROI (section 4 et « En résumé ») — deux pipelines étanches
  },
  // Sous-lot 2b (même date, spec §11) : un seul site d'appel, la fonction
  // `appeler` — le GET au chargement, puis les POST des GESTES (profil,
  // chercher, plus, retenir, stratégie, relever), jamais au chargement.
  'apps/yield/comparables.html': {
    '/api/marche-comparables': 1
  },
  // Sous-lot 2c (spec §12) : la synthèse « Tarification dynamique ». Une
  // lecture (/api/yield) au chargement, au changement de vue ou d'année, au
  // changement de logement en Pilotage et en Bilan (décision de Thierry du
  // 15 décembre 2026, spec §12.4 point 7), et sur « Afficher » en
  // Exploration — un seul site d'appel pour tous ; le seul chemin
  // d'écriture, /api/yield-exceptions (POST, DELETE), sur geste.
  'apps/yield/index.html': {
    '/api/yield': 1,
    '/api/yield-exceptions': 2
  },
  // Pages V5, lot 3a (docs/specs/spec-pages-v5-prix.md §5 point 7) : la
  // « Prédiction de prix », avec ses sites d'appel d'avant le lot, mesurés et
  // inchangés. Au chargement : l'état du pilote, le mois, et le prix de départ
  // (comparables + événements, une fois par logement). Sur geste : la fenêtre
  // (lecture du retrait, réglage), la bascule et son comptage, la grille
  // (vérification, application), le marché à l'ouverture de son bloc.
  'apps/yield/prix.html': {
    '/api/yield-pilote': 5,
    '/api/yield-prix': 1,
    '/api/yield-grille': 2,
    '/api/yield-marche': 1,
    '/api/marche-comparables': 1,
    '/api/yield-evenements': 1
  }
}

for (const [page, attendu] of Object.entries(ATTENDU)) {
  test(`LE TEST QUI COMPTE : le budget d'appels de ${page}`, () => {
    const vus = endpointsDe(page)
    const reel = Object.fromEntries([...vus.entries()].sort())
    assert.deepEqual(reel, Object.fromEntries(Object.entries(attendu).sort()),
      `l'inventaire des appels de ${page} a change.\n`
      + 'UN DE PLUS : nommez a quoi il sert et pourquoi il ne pouvait pas entrer dans\n'
      + "l'appel d'ecran, avant de l'ajouter ici. UN DE MOINS : il a ete replie, retirez\n"
      + 'sa ligne pour que le gain soit garde.')
  })
}

test("LE TEST QUI COMPTE : l'accueil n'appelle pas l'endpoint d'un AUTRE ecran", () => {
  // ⚠ INTERDIT DE LA SPEC : un ecran qui appelle l'endpoint d'un autre ecran
  // paie son assemblage ENTIER. Mesure du 22 octobre 2026 : l'accueil
  // appelait `/api/messages` pour UN champ — l'etat du code d'acces d'une
  // arrivee — et payait 18 requetes et 437 212 octets, soit 42 % du poids de
  // la page. `/api/menages` est l'exception assumee jusqu'au lot (d), nommee
  // dans l'ATTENDU ci-dessus.
  const vus = endpointsDe('pages/aujourdhui.html')
  for (const interdit of ['/api/messages', '/api/avis', '/api/calendar', '/api/logement']) {
    assert.ok(!vus.has(interdit),
      `l'accueil appelle ${interdit}, l'endpoint d'un autre ecran : il paie son assemblage entier`)
  }
})

test("LE TEST QUI COMPTE : l'accueil n'a PLUS AUCUN appel par bien", () => {
  // ⚠ CE TEST A CHANGE DE SENS A L'ETAPE 4, ET C'EST UNE VICTOIRE, PAS UNE
  // PERTE. Il comptait les deux appels `/api/yield` par bien pour que le cout
  // reste VISIBLE — « un appel par bien de plus multiplie par le nombre de
  // logements ». Mesure du 22 octobre 2026 : 72 requetes et 586 Ko a 4 biens.
  // Ces appels sont retires ; il garde donc maintenant leur ABSENCE.
  //
  // C'est le seul cout de l'accueil qui croissait avec le nombre de logements.
  // Les revenus arrivent desormais AVEC la reponse d'ecran, dans la meme
  // requete que tout le reste — l'endpoint fait deux lectures Supabase (les
  // delais, puis les sejours, paginee), quel que soit le nombre de biens.
  const src = lire('pages/aujourdhui.html')
  const code = src.split('\n').filter(l => !l.trim().startsWith('//') && !l.trim().startsWith('<!--')).join('\n')

  // Aucune boucle sur les biens qui part en reseau.
  assert.doesNotMatch(code, /chargerChiffresBien/,
    'la fonction qui appelait /api/yield par bien est revenue')
  assert.doesNotMatch(code, /\/api\/yield/,
    "l'accueil joint /api/yield : c'est le cout qui croit avec le nombre de logements")

  // ⚠ ET LE CONTROLE QUI COMPTE VRAIMENT : aucun `await appel(` dans une
  // iteration sur `etat.biens`. Un endpoint different appele par bien couterait
  // exactement la meme chose — ce test ne doit pas garder un NOM d'endpoint,
  // mais la FORME du 1 + N.
  //
  // ⚠ MA PREMIERE VERSION NE MORDAIT PAS, ET LA REVIEW L'A PROUVE PAR MUTATION.
  // Elle cherchait `etat\.biens\s*\.map\(`, et la page ecrit
  // `(etat.biens || []).map(b => {` — la parenthese de garde suffisait a lui
  // echapper. Mesure : un vrai 1 + N plante dans la boucle REELLE laissait la
  // suite a `fail 0`. Donc seuls les deux `doesNotMatch` ci-dessus mordaient,
  // c'est-a-dire des NOMS — exactement ce que ce commentaire dit vouloir
  // eviter.
  //
  // Le motif ne presume plus de la forme : il cherche `etat.biens` suivi d'un
  // iterateur OU un `for..of` dessus, puis un appel reseau dans la portee qui
  // suit. Les quatre formes sont couvertes, y compris celle de la page.
  const FORMES = [
    /etat\.biens[^\n]{0,30}\.(map|forEach|flatMap|reduce)\s*\([\s\S]{0,400}?await appel\(/,
    /for\s*\([^)]{0,60}\bof\b[^)]{0,60}etat\.biens[\s\S]{0,400}?await appel\(/,
    /etat\.biens[^\n]{0,30}\.(map|forEach|flatMap)\s*\([\s\S]{0,400}?fetch\s*\(/
  ]
  for (const f of FORMES) {
    const m = code.match(f)
    assert.strictEqual(m, null,
      `un appel reseau part dans une boucle sur les biens : ${m && m[0].slice(0, 120)}`)
  }

  // ⚠ ET LE MOTIF SE PROUVE SUR DES FORMES FABRIQUEES, parce qu'un motif qui ne
  // reconnait rien passe au vert sans rien mesurer — c'est le faux vert que je
  // viens de payer. Quatre formes doivent etre VUES, et le code reel ne doit
  // pas l'etre.
  const DOIVENT_MORDRE = [
    'etat.biens.map(b => { await appel("/api/x") })',
    '(etat.biens || []).map(b => { await appel("/api/x") })',
    'for (const b of etat.biens) { await appel("/api/x") }',
    'for (const b of (etat.biens || [])) { await appel("/api/x") }'
  ]
  for (const faux of DOIVENT_MORDRE) {
    assert.ok(FORMES.some(f => f.test(faux)),
      `la garde ne reconnait pas cette forme de 1 + N : ${faux}`)
  }
  assert.ok(!FORMES.some(f => f.test('etat.biens.map(b => b.name).join(", ")')),
    'la garde crie sur une boucle qui ne part pas en reseau')
})
