// tests/pages-non-delegables.test.js
//
// ⚠ LE CONTRESENS QUE CES TESTS FERMENT, trouvé au test humain.
// Masquer une entrée de menu ne ferme pas la page. `/settings` et `/connexions`
// s'ouvraient par URL directe pendant qu'on travaillait sur un compte partagé,
// et affichaient les données de L'APPELANT sans le dire : on lisait
// « vous agissez sur un compte partagé » dans la barre, et sa propre équipe ou
// ses propres clés PMS dans la page.
//
// Ce n'est pas une fuite — chacun voit les siennes — mais c'est pire à l'usage :
// on croit modifier un compte et on en modifie un autre.
//
// Ces tests figent le RECENSEMENT. Une page ajoutée au dépôt sans être classée
// fait échouer le dernier test : c'est ce qui empêche l'oubli.

const test = require('node:test')
const assert = require('node:assert')
const fs = require('node:fs')
const path = require('node:path')

const racine = path.join(__dirname, '..')
const lire = p => fs.readFileSync(path.join(racine, p), 'utf8')

// Neutralise les commentaires SANS deplacer les offsets (le test des non
// delegables compare des positions).
function sansCommentaires (src) {
  return src
    // Commentaires HTML aussi : `<!-- exigerCompteProprePage -->` reproduisait
    // le faux positif a l'identique.
    .replace(/<!--[\s\S]*?-->/g, m => ' '.repeat(m.length))
    .replace(/\/\*[\s\S]*?\*\//g, m => ' '.repeat(m.length))
    .replace(/(^|[^:])\/\/[^\n]*/g, (m, p1) => p1 + ' '.repeat(m.length - p1.length))
}

// ─── Le recensement ─────────────────────────────────────────────────────────

// Pages qui montrent les données de la PERSONNE connectée, jamais celles du
// compte courant. Elles doivent refuser quand on est basculé.
const NON_DELEGABLES = [
  'pages/settings.html',            // équipe et droits du compte de l'appelant
  // `pages/onboarding.html` : supprimée le 21 décembre 2026 (l'accueil d'un
  // nouvel hôte est la création de son premier logement, juste en dessous).
  'pages/logement-nouveau.html',    // création d'un logement (V5, étape 4) :
                                    // geste de TITULAIRE, refusé en 403 à un
                                    // membre par api/channel-property.js
  'pages/biens-nouveau.html',       // ancienne création, REDIRIGÉE vers
                                    // /logements/nouveau depuis l'étape 2 des
                                    // heures (2 décembre 2026) ; le fichier
                                    // reste, sa garde aussi
  'pages/biens-detail.html',        // connexion des annonces — `reglages`
  'pages/connaissance.html',        // base de connaissance V5 (lot 3) : TITULAIRE seul,
                                    // comme la page qu'elle remplace — l'endpoint
                                    // /api/ecran/connaissance refuse un membre en 403
  'pages/charges.html',             // compte de charges (lot 3) : TITULAIRE seul,
                                    // lecture comprise (Q9) — /api/ecran/charges
                                    // et /api/charges refusent un membre en 403
  'pages/labo-ia.html',             // labo IA (20 novembre 2026) : FONDATEUR seul,
                                    // sur son compte propre — /api/labo-ia refuse
                                    // tout autre compte et un compte basculé en 403
  'pages/admin-rur5dlryc0.html',    // super admin V1 (14 décembre 2026) : FONDATEUR
                                    // seul, sous son identité — /api/admin-rur5dlryc0
                                    // rend 404 à tout autre appelant et à un compte
                                    // basculé. La page termine la lecture admin AVANT
                                    // le garde-fou (spec-super-admin.md §3)
  'apps/menages/prestataires.html', // public_tokens — réservé au titulaire
    'apps/reservation-directe/index.html'      // liens de réservation et
                                    // conditions d'annulation : réglage de la
                                    // VENTE, sur le compte propre.
  // ⚠ `apps/agent-ai/analyze.html` était ici. Depuis le lot 3 du passage des
  // pages en V5 (14 décembre 2026), c'est un RENVOI vers `/connaissance`, dont
  // la page porte la garde et que cette liste couvre ; l'analyse passe par
  // `api/connaissance-suggestions.js`, qui refuse un membre en 403.
  // ⚠ `pages/connexions.html`, `apps/reservation-directe/paiements.html` et,
  // depuis l'étape 3, `apps/sms/index.html` et `apps/serrures/index.html`
  // étaient ici. Depuis les Réglages V5 (étape 2a), ce sont des RENVOIS vers
  // `pages/settings.html`, qui porte la garde et que cette liste couvre : clés
  // PMS, Brevo, Seam, et la clé Stripe qui branche le compte qui reçoit
  // l'argent — rien de tout ça n'est devenu délégable.
]

// Pages qui fonctionnent RÉELLEMENT sur le compte courant : elles ne doivent
// surtout pas porter le garde-fou, sinon un membre n'a plus rien à consulter.
const DELEGABLES = [
  'pages/aujourdhui.html',          // accueil V5 : endpoints compteDelegue + tables sous RLS, compteCourant()
  'pages/biens.html',               // idem
  // ⚠ DÉLÉGABLE (lot Logements V5, étape 1, 20 octobre 2026). `GET /api/logement`
  // sans `id` porte `compteDelegue: true` ET le filtre de périmètre : un membre
  // invité sur un bien voit ce bien, et rien d'autre. Lui poser le garde-fou lui
  // retirerait le premier écran du produit.
  'pages/logements.html',
  // ⚠ DÉLÉGABLE AUSSI (étape 2, 21 octobre 2026). La FICHE est gardée par la
  // ressource : `GET /api/logement?id=` passe `bien: id, bienRequis: true`, et
  // c'est LE BIEN qui désigne le compte — `X-Compte` y est ignoré, donc un
  // membre ne peut pas lire la fiche d'un bien d'un autre compte en posant un
  // en-tête. Un membre invité sur ce bien doit pouvoir l'ouvrir : lui poser le
  // garde-fou de compte propre lui fermerait la fiche de son propre bien.
  'pages/logement.html',
  'pages/biens-calendrier.html',    // listProperties + calendrier par ressource
  'pages/calendrier-mobile.html',   // idem
  'apps/menages/index.html',        // délégué en vague 1
  'apps/menages/garde.html',        // api/garde honore X-Compte (compteDelegue), domaine `menages`
  // Ménages V5 (lot 4, étape 1) : LECTURE SEULE par api/garde (compteDelegue),
  // X-Compte posé par enteteCompte() sur chaque appel — même classement que
  // garde.html, qu'elle remplacera à l'étape 4.
  'pages/menages.html',
  // Messagerie V5 (lot 2, étape 1) : chaque fetch pose X-Compte (/api/messages,
  // compteDelegue) et les lectures directes (properties, agent_tasks) filtrent
  // sur compteCourant() sous RLS. Lecture seule à cette étape.
  'pages/messages.html',
  // Calendrier V5 (lot 3, etape 1) : api/calendar garde chaque bien
  // (gardeSurBiens), les ecritures passent par les writers gardes, et
  // api-client pose X-Compte — meme classement que les deux anciennes pages.
  'pages/calendrier.html',
  'pages/avis.html',                // api/avis honore X-Compte (compteDelegue), domaine `avis`
  // « Ce qui fait bouger vos prix » (lot 4, 4a, 9 novembre 2026) : ce n'est plus
  // une redirection, c'est l'écran. `/api/ecran/evenements` lit la liste des
  // logements du COMPTE COURANT (X-Compte, posé par enteteCompte()) et juge le
  // périmètre du membre bien par bien (`peutLire`) ; un bien hors périmètre
  // n'est ni listé ni servi. Lecture seule à cette étape.
  'apps/yield/evenements.html',
  // ⚠ DELEGABLE, comme le calendrier dont elle lit les memes chiffres.
  // `/api/yield` garde `reservations` en LECTURE. La delegation passe par le
  // BIEN, pas par `compteDelegue` : `property_id` designe le compte, donc la
  // garde bascule dessus d'elle-meme et l'en-tete X-Compte ne peut rien
  // detourner. Ne pas « corriger » en ajoutant `compteDelegue` — ce serait un
  // parametre inutile sur un endpoint dont la ressource tranche deja.
  // Ecrire un prix relevera de `reglages` (lot 4.6) et sera garde a part.
  'apps/yield/index.html',
  // Même garde que l'écran de synthèse : `/api/yield-prix` garde `reservations`
  // en lecture, et la délégation passe par le BIEN.
  'apps/yield/prix.html',
  // ⚠ `apps/yield/evenements.html` n'est plus un ecran (22 septembre 2026) :
  // une redirection vers la pop-up « Evenements » de prix.html, qui porte la
  // garde. La ressource designee reste le BIEN, `requirePermission` tranche.
  // ⚠ DELEGABLE (V2.3.4, 24 septembre 2026), comme prix.html : la page
  // « Le marche » lit le calendrier du marche relie au LOGEMENT choisi
  // (`/api/yield-marche?vue=calendrier&property_id=`) ; la garde
  // `reservations` en lecture porte sur ce BIEN, qui designe le compte.
  // ⚠ La premiere version gardait SANS bien : session seule, et les
  // communes de tous les clients lisibles (review de securite) — corrige.
  'apps/yield/marche.html',
  // ⚠ DELEGABLE (cadrage §14, 25 septembre 2026), comme marche.html : la
  // garde `reservations` en lecture porte sur le LOGEMENT choisi, qui designe
  // le compte (`/api/marche-global?property_id=`).
  'apps/yield/marche-global.html',
  // ⚠ DELEGABLE (spec §15, 4 octobre 2026), comme marche-global.html : la
  // garde du logement designe le compte (`/api/marche-temperature?property_id=`).
  'apps/yield/marche-temperature.html',
  // ⚠ DELEGABLE (spec §20, 5 octobre 2026) : « Choisir vos comparables ». La
  // garde porte sur le LOGEMENT choisi (`/api/marche-comparables?property_id=`) :
  // `reservations` en lecture, `reglages` en ecriture (et pour le paiement).
  'apps/yield/comparables.html',
]

// ─── Un test par page non délégable ─────────────────────────────────────────

for (const page of NON_DELEGABLES) {
  test(`${page} : refuse l'accès quand on est basculé`, () => {
    const html = sansCommentaires(lire(page))
    // ⚠ On verifie l'APPEL, pas seulement l'import. Ma premiere version testait
    // `includes('exigerCompteProprePage')` : retirer l'appel en laissant l'import
    // la laissait passer — le test ne voyait pas une page devenue ouverte.
    assert.ok(/await\s+exigerCompteProprePage\s*\(/.test(html),
      `${page} montre les données de l'appelant : elle doit APPELER le garde-fou`)
    assert.ok(/import\s*\{[^}]*exigerCompteProprePage[^}]*\}\s*from\s*'\/shared\/compte-courant\.js'/.test(html),
      `${page} appelle le garde-fou sans l'importer`)
    // ⚠ AVANT toute lecture de données : refuser après aurait déjà interrogé la
    // base et, pire, affiché brièvement le contenu.
    const iGarde = html.search(/await\s+exigerCompteProprePage\s*\(/)
    const iAuth  = html.indexOf('requireAuth()')
    if (iAuth > 0) {
      assert.ok(iGarde < iAuth,
        `${page} : le garde-fou doit précéder le chargement des données`)
    }
  })
}

// ─── Les pages déléguées ne doivent PAS le porter ───────────────────────────

for (const page of DELEGABLES) {
  test(`${page} : reste accessible sur un compte partagé`, () => {
    // ⚠ On cherche l'APPEL, hors commentaires. `includes()` sur le nom faisait
    // echouer une page saine dont un commentaire mentionnait le garde-fou —
    // exactement le faux positif que le test des `try` a deja produit ailleurs.
    const html = sansCommentaires(lire(page))
    assert.ok(!/(await\s+)?exigerCompteProprePage\s*\(/.test(html),
      `${page} fonctionne sur le compte courant : le garde-fou l'y rendrait inutilisable`)
    assert.ok(!/import\s*\{[^}]*exigerCompteProprePage/.test(html),
      `${page} importe le garde-fou : inutile, et trompeur pour la prochaine lecture`)
  })
}

// ─── Le filet : aucune page ne doit rester non classée ──────────────────────

test('RECENSEMENT : toute page authentifiée est classée', () => {
  // ⚠ C'est ce test qui empêche l'oubli. Une page ajoutée demain sans décision
  // sur sa délégabilité le fait échouer — on ne découvre pas le contresens en
  // production, comme cette fois-ci.
  const dossiers = [
    ...fs.readdirSync(path.join(racine, 'pages')).map(f => 'pages/' + f),
    ...fs.readdirSync(path.join(racine, 'apps')).flatMap(d => {
      const p = path.join(racine, 'apps', d)
      return fs.statSync(p).isDirectory()
        ? fs.readdirSync(p).map(f => `apps/${d}/${f}`) : []
    })
  ].filter(f => f.endsWith('.html'))

  // Pages publiques ou sans données de compte : hors du classement.
  const HORS_PERIMETRE = [
    'pages/login.html', 'pages/forgot-password.html', 'pages/reset-password.html',
    'pages/airbnb-retour.html', 'pages/guide.html', 'pages/invitation.html',
    'pages/diagnostic.html', 'pages/channels-test.html',
    'pages/index.html',          // simple redirection vers /pages/aujourdhui (refonte UI V5, lot 1)
    'pages/compte.html',         // simple redirection vers /settings?onglet=compte (Réglages V5,
                                 // étape 1) : « Mon compte » est une rubrique de
                                 // pages/settings.html, non délégable, qui porte la garde
    'pages/connexions.html',     // simple renvoi vers /settings?onglet=connexions
                                 // (Réglages V5, étape 2a) : la rubrique de
                                 // pages/settings.html, non délégable, porte la garde
    'pages/abonnement.html',     // simple renvoi vers /settings?onglet=abonnement
                                 // (Réglages V5, étape 2b) : la rubrique, non
                                 // délégable (`facturation`), porte la garde
    'apps/reservation-directe/paiements.html', // simple renvoi vers la carte Stripe
                                 // de la même rubrique (Q3) — même garde
    'apps/serrures/index.html',  // simple renvoi vers /logements (Réglages V5,
                                 // étape 3, Q8) : la clé Seam est dans Réglages ›
                                 // Connexions, les codes sur la fiche du logement
    'apps/sms/index.html',       // simple renvoi vers la carte Brevo de la même
                                 // rubrique (Réglages V5, étape 3) : l'envoi à la
                                 // main est retiré (Q2), l'historique y est (Q2 bis)
    'apps/menages/public.html',  // PWA prestataire : jeton, pas de session
    'apps/agent-ai/messagerie.html', // redirection vers /messages (lot 2 etape 4), aucune session
    'apps/agent-ai/config.html',     // redirection vers /messages (go de Thierry, 12 octobre, apres recette 2)
    'apps/agent-ai/messages.html',   // redirection vers /messages (idem)
    'apps/agent-ai/knowledge.html',  // redirection vers /messages?volet=connaissance (go de Thierry, 5 novembre, KB V5 lot 3)
    'apps/agent-ai/analyze.html',    // redirection vers /connaissance (pages V5, lot 3, décision de Thierry
                                     // du 14 décembre 2026) : la Base, non délégable, porte la garde
    'pages/book.html',           // moteur de reservation : page VOYAGEUR,
                                 // jeton dans l'URL, aucune session, aucune
                                 // donnee de compte. Marque blanche : elle ne
                                 // doit meme pas savoir que HoteSmart existe.
    'pages/facture.html',        // facture du voyageur (etape 2) : page
                                 // VOYAGEUR, jeton dans le fragment, aucune
                                 // session ; elle ne recoit que SA demande.
    // Bons cadeaux, lot A1 (30 novembre 2026) : trois pages ACHETEUR ou
    // BENEFICIAIRE, aucune session, marque blanche comme book.html.
    'pages/offrir.html',         // achat : jeton de l'offre dans l'URL
    'pages/bon.html',            // bon imprimable : jeton dans le fragment
    'pages/utiliser.html',       // « Utiliser mon bon » : jeton de l'offre,
                                 // code dans le fragment, aucun solde lu
    'pages/confidentialite.html' // politique de confidentialité (PWA lot 5,
                                 // 2 décembre 2026) : texte public, aucun
                                 // script, aucune session, aucune donnée
  ]

  const classees = new Set([...NON_DELEGABLES, ...DELEGABLES, ...HORS_PERIMETRE])
  const oubliees = dossiers.filter(f => !classees.has(f))
  assert.deepStrictEqual(oubliees, [],
    'pages non classées : décidez si elles sont délégables, puis ajoutez-les à la liste')
})

test('le garde-fou est UNIQUE et partagé', () => {
  // ⚠ Recopié page par page, il divergerait — et c'est exactement ainsi qu'une
  // page finit par être oubliée.
  const source = lire('shared/compte-courant.js')
  assert.ok(source.includes('export async function exigerCompteProprePage'),
    'le garde-fou vit dans shared/compte-courant.js')
  for (const page of NON_DELEGABLES) {
    // Hors commentaires, comme les deux boucles ci-dessus : un commentaire
    // citant `function exigerCompteProprePage` aurait reproduit exactement le
    // faux positif qu'on vient de corriger.
    const html = sansCommentaires(lire(page))
    assert.ok(!html.includes('function exigerCompteProprePage'),
      `${page} redéfinit le garde-fou au lieu de l'importer`)
  }
})

test('le refus dit quoi faire, pas seulement non', () => {
  const source = lire('shared/compte-courant.js')
  assert.ok(source.includes('concerne votre propre compte'), 'le motif doit être explicite')
  assert.ok(source.includes('Rebasculez'), 'la sortie doit être indiquée')
  assert.ok(source.includes('hs-rebasculer'), 'un bouton doit permettre de revenir')
})
