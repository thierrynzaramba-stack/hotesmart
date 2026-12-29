// tests/accueil-nouvel-hote.test.js — L'ACCUEIL D'UN NOUVEL HÔTE (décisions de
// Thierry du 21 décembre 2026, docs/specs/spec-accueil-nouvel-hote.md).
//
// Juste après la validation de l'e-mail, à sa première connexion, l'hôte
// arrive sur « Nouveau logement » (`?bienvenue=1`), avec un mot de bienvenue
// et « Plus tard » — une fois par navigateur, tant qu'il n'a pas choisi
// (décision du 29 décembre 2026). Une fois le logement créé, sa fiche s'ouvre sur
// « Relier » (`?relier=1`). L'ancien assistant `pages/onboarding.html` est
// supprimé.
//
// Ce fichier tient :
//   1. la création, montée : le mot de bienvenue, la note de l'accueil au
//      CHOIX de l'hôte (`onboarding_state.current_step` à 1 sur « Plus tard »
//      ou à la création), la suite vers la fiche ;
//      et rien de tout cela sans `?bienvenue=1`, ni pour un membre ;
//   2. la destination après création (`suiteApresCreation`) ;
//   3. la fiche : l'invitation à relier, tant qu'aucun canal n'est relié ;
//   4. la garde : la redirection de première connexion vise le nouvel accueil,
//      et ne repart pas depuis cet accueil ;
//   5. le bandeau des anciennes pages ne renvoie plus vers l'assistant supprimé.
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { monterPage } = require('./outils/banc-page')

const racine = path.join(__dirname, '..')
const lire = f => fs.readFileSync(path.join(racine, f), 'utf8')
const DICO = Object.fromEntries(['fr', 'en', 'es'].map(l => [l, JSON.parse(lire(`shared/i18n/${l}.json`))]))

// ─── 1. La création, montée ─────────────────────────────────────────────────
async function monterCreation ({ url, titulaire = true, langue = 'fr', echecNote = false, noteEnSuspens = false, noteDelai = 0, biens = [], echecBiens = false, biensEnSuspens = false } = {}) {
  const cree = []
  const p = await monterPage('pages/logement-nouveau.html', {
    url, langue,
    // La DESTINATION des départs, pas seulement leur nombre (review 2, constat 5).
    suivreNavigations: true,
    // `noteEnSuspens` : une écriture qui ne répond jamais (réseau lent) — elle
    // ne doit jamais retenir l'hôte. `noteDelai` : une écriture qui répond
    // après ce délai — le départ doit l'attendre (review 3, constat 2a).
    // `biensEnSuspens` : une lecture des logements qui ne répond jamais — le
    // premier affichage ne doit pas l'attendre (review 3, constat 1).
    tables: {
      onboarding_state: noteEnSuspens
        ? () => new Promise(() => {})
        : noteDelai
          ? () => new Promise(resolve => setTimeout(() => resolve({ data: null, error: null }), noteDelai))
          : (echecNote ? { data: null, error: { message: 'refus' } } : { data: null, error: null }),
      properties: biensEnSuspens
        ? () => new Promise(() => {})
        : (echecBiens ? { data: null, error: { message: 'refus' } } : { data: biens, error: null })
    },
    injecter: (w, journal, supabase) => {
      // Le module finit par une liste `export { … }` : elle devient son retour.
      const src = lire('shared/logement-nouveau.js').replace(/^export \{([^}]*)\}\s*$/m, 'return {$1}')
      const saisie = w.Function(src)()
      return {
        exigerCompteProprePage: async () => {},
        requireAuth: async () => ({ user: { id: 'u-moi' } }),
        initErrorHandler: () => {},
        logger: { info () {}, warn () {}, error () {} },
        getUser: async () => ({ id: 'u-moi', email: 'hote@exemple.test' }),
        signOut: async () => {},
        supabase,
        chargerContexte: async () => {},
        estTitulaire: () => titulaire,
        peutLire: () => true,
        comptes: () => [],
        compteCourant: () => 'u-moi',
        basculerVers: async () => {},
        api: { channel: { createProperty: async (v) => { cree.push(v); return { property: { id: 'b-1' } } } } },
        valeursDuFormulaire: saisie.valeursDuFormulaire,
        refusDeSaisie: saisie.refusDeSaisie,
        suiteApresCreation: saisie.suiteApresCreation
      }
    }
  })
  return { p, cree }
}
const notes = p => p.journal.supabase.filter(r => r.table === 'onboarding_state' && r.mode === 'update')

async function remplirEtCreer (p) {
  for (const [id, v] of [['nom', 'Studio'], ['capacite', '2'], ['prix_base', '80'], ['checkin', '16:00'], ['checkout', '10:00']]) {
    p.$('#' + id).value = v
  }
  p.$('[data-bind="form"]').dispatchEvent(new p.w.Event('submit', { bubbles: true, cancelable: true }))
  await p.attendre()
  await new Promise(r => setTimeout(r, 1300))
}

async function plusTard (p, attente = 50, options = {}) {
  const ev = new p.w.MouseEvent('click', { bubbles: true, cancelable: true, ...options })
  p.$('[data-bind="plus-tard"]').dispatchEvent(ev)
  await new Promise(r => setTimeout(r, attente))
  return ev
}
const pause = ms => new Promise(r => setTimeout(r, ms))

test('LE TEST QUI COMPTE : `?bienvenue=1` montre le mot de bienvenue SANS le noter, puis la création le note et mène à la fiche ouverte sur « Relier »', async () => {
  const { p, cree } = await monterCreation({ url: 'https://hs.test/logements/nouveau?bienvenue=1' })
  assert.deepEqual(p.journal.erreurs, [], p.journal.erreurs.join('\n'))
  const bloc = p.$('[data-bind="bienvenue"]')
  assert.equal(bloc.hidden, false, 'le mot de bienvenue s affiche')
  assert.equal(p.texte('[data-bind="bienvenue"] h2'), DICO.fr['nouveau.bienvenue_titre'])
  assert.equal(p.texte('[data-bind="bienvenue"] p'), DICO.fr['nouveau.bienvenue_texte'])
  const plusTard = p.$('[data-bind="plus-tard"]')
  assert.equal(plusTard.getAttribute('href'), '/pages/aujourdhui')
  assert.equal(plusTard.textContent.trim(), DICO.fr['nouveau.plus_tard'])
  // ⚠ L'AFFICHAGE NE NOTE RIEN (décision de Thierry du 29 décembre 2026, en
  // recette) : montré dans le navigateur qui a ouvert l'e-mail, l'accueil se
  // perdait pour l'ordinateur de l'hôte. Il s'arrête à son CHOIX.
  assert.equal(notes(p).length, 0, 'l affichage seul ne note pas l accueil')
  assert.equal(p.journal.navigations.length, 0, 'un hôte sans logement reste sur l accueil')
  // La création, puis la fiche : le premier logement est un choix, il note.
  await remplirEtCreer(p)
  assert.equal(cree.length, 1)
  const n = notes(p)
  assert.equal(n.length, 1, 'la création note l accueil')
  // (Comparés en JSON : les objets viennent de la fenêtre du banc, un autre realm.)
  assert.equal(JSON.stringify(n[0].corps), JSON.stringify({ current_step: 1 }), '`completed` n est pas touché : le bandeau d abonnement ne s ouvre pas')
  // ⚠ Sur un parcours JAMAIS COMMENCÉ seulement (review, constat 3) : la note
  // ne fait jamais reculer un état plus avancé.
  assert.equal(JSON.stringify(n[0].filtres), JSON.stringify([['eq', 'user_id', 'u-moi'], ['eq', 'current_step', 0]]))
  assert.equal(p.texte('[data-bind="message"]'), DICO.fr['nouveau.cree_relier'])
  assert.equal(JSON.stringify(p.journal.destinations), JSON.stringify(['/logements/b-1?relier=1']), 'la page part vers la fiche ouverte sur « Relier »')
  p.fermer()
})

test('sans `?bienvenue=1` : ni bienvenue ni note à l affichage, retour à la liste — mais la création note l accueil (review 3, constat 5)', async () => {
  const { p } = await monterCreation({ url: 'https://hs.test/logements/nouveau' })
  assert.deepEqual(p.journal.erreurs, [], p.journal.erreurs.join('\n'))
  assert.equal(p.$('[data-bind="bienvenue"]').hidden, true)
  assert.equal(notes(p).length, 0, 'l affichage ne note rien')
  assert.equal(p.journal.supabase.filter(r => r.table === 'properties').length, 0, 'ni lecture des logements')
  await remplirEtCreer(p)
  assert.equal(p.texte('[data-bind="message"]'), DICO.fr['nouveau.cree'])
  assert.equal(JSON.stringify(p.journal.destinations), JSON.stringify(['/logements']), 'retour à la liste')
  // L'hôte qui a quitté l'accueil puis créé depuis la liste a choisi : sans la
  // note, l'accueil repasserait en éclair sur son navigateur suivant.
  const n = notes(p)
  assert.equal(n.length, 1, 'la création note l accueil, même sans `?bienvenue=1`')
  assert.equal(JSON.stringify(n[0].filtres), JSON.stringify([['eq', 'user_id', 'u-moi'], ['eq', 'current_step', 0]]), 'sans effet pour un compte déjà avancé')
  p.fermer()
})

test('LE TEST QUI COMPTE : « Plus tard » note l accueil — il ne revient plus — puis mène à l accueil du site', async () => {
  const { p, cree } = await monterCreation({ url: 'https://hs.test/logements/nouveau?bienvenue=1' })
  assert.deepEqual(p.journal.erreurs, [], p.journal.erreurs.join('\n'))
  assert.equal(notes(p).length, 0)
  await plusTard(p)
  const n = notes(p)
  assert.equal(n.length, 1, '« Plus tard » arrête le parcours pour de bon')
  assert.equal(JSON.stringify(n[0].corps), JSON.stringify({ current_step: 1 }))
  assert.equal(JSON.stringify(n[0].filtres), JSON.stringify([['eq', 'user_id', 'u-moi'], ['eq', 'current_step', 0]]))
  assert.equal(JSON.stringify(p.journal.destinations), JSON.stringify(['/pages/aujourdhui']), 'puis l accueil du site')
  assert.equal(cree.length, 0)
  p.fermer()
})

test('LE TEST QUI COMPTE : le départ ATTEND la note — une navigation immédiate couperait l écriture en vol (review 3, constat 2a)', async () => {
  // « Plus tard » : une note qui répond en 300 ms.
  const a = await monterCreation({ url: 'https://hs.test/logements/nouveau?bienvenue=1', noteDelai: 300 })
  await plusTard(a.p, 100)
  assert.equal(a.p.journal.destinations.length, 0, 'pas de départ avant la réponse de la note')
  await pause(400)
  assert.equal(JSON.stringify(a.p.journal.destinations), JSON.stringify(['/pages/aujourdhui']))
  a.p.fermer()
  // La création : couverte par le test suivant — la confirmation se lit 1,2 s,
  // et à 1,3 s une note sans réponse retient encore le départ (sans l'attente,
  // il serait parti à 1,2 s).
})

test('LE TEST QUI COMPTE : une note qui ne répond pas ne retient jamais l hôte — ni « Plus tard », ni la création', async () => {
  const a = await monterCreation({ url: 'https://hs.test/logements/nouveau?bienvenue=1', noteEnSuspens: true })
  await plusTard(a.p, 1000)
  assert.equal(a.p.journal.destinations.length, 0, 'à 1 s, on attend encore la note')
  await pause(800)
  assert.equal(JSON.stringify(a.p.journal.destinations), JSON.stringify(['/pages/aujourdhui']), '« Plus tard » part quand même, après le délai')
  a.p.fermer()
  const b = await monterCreation({ url: 'https://hs.test/logements/nouveau?bienvenue=1', noteEnSuspens: true })
  await remplirEtCreer(b.p)
  assert.equal(b.p.journal.destinations.length, 0, 'à 1,3 s, on attend encore la note')
  await pause(500)
  assert.equal(b.cree.length, 1)
  assert.equal(JSON.stringify(b.p.journal.destinations), JSON.stringify(['/logements/b-1?relier=1']), 'la création part quand même vers la fiche')
  b.p.fermer()
})

test('LE TEST QUI COMPTE : le premier affichage n attend pas la lecture des logements (review 3, constat 1)', async () => {
  // La lecture ne répond jamais : la page est pourtant utilisable, et
  // « Plus tard » part.
  const { p } = await monterCreation({ url: 'https://hs.test/logements/nouveau?bienvenue=1', biensEnSuspens: true })
  assert.deepEqual(p.journal.erreurs, [], p.journal.erreurs.join('\n'))
  assert.equal(p.$('[data-bind="chargement"]').hidden, true, '« Chargement… » ne reste pas affiché')
  assert.equal(p.$('[data-bind="form"]').hidden, false, 'le formulaire est là')
  assert.equal(p.$('[data-bind="bienvenue"]').hidden, false)
  await plusTard(p)
  assert.equal(JSON.stringify(p.journal.destinations), JSON.stringify(['/pages/aujourdhui']))
  p.fermer()
})

test('un clic qui ouvre un nouvel onglet note sans être détourné ; le clic du milieu note aussi (review 3, constat 3)', async () => {
  for (const options of [{ ctrlKey: true }, { metaKey: true }, { shiftKey: true }]) {
    const { p } = await monterCreation({ url: 'https://hs.test/logements/nouveau?bienvenue=1' })
    const ev = await plusTard(p, 50, options)
    assert.equal(ev.defaultPrevented, false, JSON.stringify(options) + ' : l ouverture n est pas détournée')
    assert.equal(p.journal.destinations.length, 0, 'la page ne part pas d elle-même')
    assert.equal(notes(p).length, 1, 'la note est tentée')
    p.fermer()
  }
  const { p } = await monterCreation({ url: 'https://hs.test/logements/nouveau?bienvenue=1' })
  p.$('[data-bind="plus-tard"]').dispatchEvent(new p.w.MouseEvent('auxclick', { bubbles: true, cancelable: true, button: 1 }))
  await pause(50)
  assert.equal(notes(p).length, 1, 'le clic du milieu note')
  assert.equal(p.journal.destinations.length, 0)
  p.fermer()
})

test('« Plus tard » pendant une création ne fait rien : la création va à la fiche (review 3, constat 4)', async () => {
  const { p, cree } = await monterCreation({ url: 'https://hs.test/logements/nouveau?bienvenue=1' })
  for (const [id, v] of [['nom', 'Studio'], ['capacite', '2'], ['prix_base', '80'], ['checkin', '16:00'], ['checkout', '10:00']]) {
    p.$('#' + id).value = v
  }
  p.$('[data-bind="form"]').dispatchEvent(new p.w.Event('submit', { bubbles: true, cancelable: true }))
  const ev = await plusTard(p, 1500)
  assert.equal(ev.defaultPrevented, true, 'le lien ne part pas')
  assert.equal(cree.length, 1)
  assert.equal(JSON.stringify(p.journal.destinations), JSON.stringify(['/logements/b-1?relier=1']), 'seule la fiche, pas l accueil du site')
  p.fermer()
})

test('un membre délégué ne reçoit jamais l accueil d un nouvel hôte, même avec `?bienvenue=1`', async () => {
  const { p } = await monterCreation({ url: 'https://hs.test/logements/nouveau?bienvenue=1', titulaire: false })
  assert.equal(p.$('[data-bind="bienvenue"]').hidden, true)
  // Ce qui le protège : le bloc reste masqué (donc pas de « Plus tard ») et le
  // formulaire est remplacé par le refus (donc pas de création). La page est
  // aussi réservée au compte propre côté serveur.
  assert.equal(p.$('[data-bind="refus"]').hidden, false, 'il garde le refus d avant')
  assert.equal(p.$('[data-bind="form"]').hidden, true, 'pas de formulaire, donc pas de création')
  assert.equal(p.journal.supabase.filter(r => r.table === 'properties').length, 0, 'aucune lecture pour lui')
  assert.equal(notes(p).length, 0)
  p.fermer()
})

test('une note qui échoue ne bloque pas l hôte : « Plus tard » part quand même', async () => {
  const { p } = await monterCreation({ url: 'https://hs.test/logements/nouveau?bienvenue=1', echecNote: true })
  assert.deepEqual(p.journal.erreurs, [], p.journal.erreurs.join('\n'))
  assert.equal(p.$('[data-bind="form"]').hidden, false)
  assert.equal(p.$('[data-bind="bienvenue"]').hidden, false)
  await plusTard(p)
  assert.equal(JSON.stringify(p.journal.destinations), JSON.stringify(['/pages/aujourdhui']))
  p.fermer()
})

test('LE TEST QUI COMPTE : un hôte qui a déjà un logement n est pas un nouvel hôte — accueil noté, renvoi à l accueil du site', async () => {
  // Review du lot, constat 4 : un compte d'avant le lot peut être resté à
  // l'étape 0 avec des logements. Il ne doit pas lire « Commencez par créer
  // votre logement ».
  const { p } = await monterCreation({ url: 'https://hs.test/logements/nouveau?bienvenue=1', biens: [{ id: 'b-ancien' }] })
  assert.deepEqual(p.journal.erreurs, [], p.journal.erreurs.join('\n'))
  const lecture = p.journal.supabase.filter(r => r.table === 'properties')
  assert.equal(lecture.length, 1)
  assert.equal(JSON.stringify(lecture[0].filtres), JSON.stringify([['eq', 'user_id', 'u-moi']]), 'ses logements à lui, pas ceux d un autre compte')
  assert.equal(notes(p).length, 1, 'l accueil est noté : il ne revient plus')
  assert.equal(JSON.stringify(p.journal.destinations), JSON.stringify(['/pages/aujourdhui']), 'il repart vers l accueil du site')
  p.fermer()
})

test('une lecture des logements en échec ne déplace pas l hôte : l accueil reste', async () => {
  const { p } = await monterCreation({ url: 'https://hs.test/logements/nouveau?bienvenue=1', echecBiens: true })
  assert.deepEqual(p.journal.erreurs, [], p.journal.erreurs.join('\n'))
  assert.equal(p.$('[data-bind="bienvenue"]').hidden, false)
  assert.equal(p.journal.navigations.length, 0)
  p.fermer()
})

test('`enVol` et `DELAI_NOTE` sont déclarés AVANT l appel d `accueillir()`, qui les lit (review 2, constat 4)', () => {
  // Juste aujourd'hui seulement parce qu'aucun `await` ne sépare l'appel de la
  // déclaration : le jour où il y en a un, la lecture tombe dans la zone morte
  // du `let` et l'hôte qui a déjà un logement n'est plus renvoyé.
  const page = lire('pages/logement-nouveau.html')
  const decl = page.indexOf('\nlet enVol = false')
  const appel = page.indexOf('\n  accueillir()')
  assert.ok(decl !== -1 && appel !== -1, 'déclaration et appel retrouvés')
  assert.ok(decl < appel, 'la déclaration précède l appel')
  const delai = page.indexOf('\nconst DELAI_NOTE')
  assert.ok(delai !== -1 && delai < appel, 'DELAI_NOTE aussi')
  assert.equal(page.split('let enVol').length - 1, 1, 'une seule déclaration')
})

test('l accueil se lit en anglais et en espagnol', async () => {
  for (const langue of ['en', 'es']) {
    const { p } = await monterCreation({ url: 'https://hs.test/logements/nouveau?bienvenue=1', langue })
    assert.equal(p.texte('[data-bind="bienvenue"] h2'), DICO[langue]['nouveau.bienvenue_titre'], langue)
    assert.equal(p.texte('[data-bind="plus-tard"]'), DICO[langue]['nouveau.plus_tard'], langue)
    p.fermer()
  }
})

// ─── 2. La destination après création ───────────────────────────────────────
test('après création : la fiche ouverte sur « Relier » pour un nouvel hôte, la liste sinon', async () => {
  const { suiteApresCreation } = await import('../shared/logement-nouveau.js')
  assert.equal(suiteApresCreation({ bienvenue: true, id: 'b-1' }), '/logements/b-1?relier=1')
  assert.equal(suiteApresCreation({ bienvenue: true, id: 'a/b?c' }), '/logements/a%2Fb%3Fc?relier=1', 'l identifiant est encodé')
  assert.equal(suiteApresCreation({ bienvenue: true, id: null }), '/logements', 'sans identifiant rendu, la liste')
  assert.equal(suiteApresCreation({ bienvenue: false, id: 'b-1' }), '/logements')
  assert.equal(suiteApresCreation(), '/logements')
})

// ─── 3. La fiche : l'invitation à relier ────────────────────────────────────
test('LE TEST QUI COMPTE : la fiche ouverte sur « Relier » le dit, tant qu aucun canal n est relié', async () => {
  const M = await import('../shared/logement-fiche.js')
  const outils = { t: (k) => DICO.fr[k] || k, esc: (x) => String(x == null ? '' : x).replace(/</g, '&lt;'), icone: () => '' }
  const fiche = { bien: { id: 'b-1' }, canaux: [] }
  const avec = M.connecterHtml(fiche, outils, { peutModifier: true, inviter: true })
  assert.ok(avec.includes(DICO.fr['fiche.relier_invite']), 'la phrase de l étape suivante')
  assert.match(avec, /class="btn btn--primary" data-bind="connecter"/, 'le lien passe en bouton principal')
  assert.match(avec, /data-aide="logement\.relier"/)
  const sans = M.connecterHtml(fiche, outils, { peutModifier: true })
  assert.ok(!sans.includes('relier-invite'))
  assert.match(sans, /class="btn btn--secondary" data-bind="connecter"/, 'sans invitation, rien ne change')
  // Un logement déjà relié n'a plus rien à inviter : pas de phrase, le lien
  // reste secondaire (« Gérer mes connexions »).
  const canaux = [{ ota: 'airbnb', titre: 'x', actif: true, mappe: true, listing_url: null }]
  assert.equal(M.canauxDeVente(canaux).length, 1, 'le canal de l essai est bien « en vente »')
  const relie = M.connecterHtml({ bien: { id: 'b-1' }, canaux }, outils, { peutModifier: true, inviter: true })
  assert.ok(!relie.includes('relier-invite'))
  assert.match(relie, /class="btn btn--secondary" data-bind="connecter"/)
  assert.equal(M.connecterHtml(fiche, outils, { peutModifier: false, inviter: true }), '', 'sans le droit, rien')
  // Des canaux NON LUS (review, constat 5) : pas d'invitation — elle se
  // poserait sous « canaux non lus », peut-être sur un bien déjà relié.
  for (const canaux of [null, undefined, {}]) {
    const nonLus = M.connecterHtml({ bien: { id: 'b-1' }, canaux }, outils, { peutModifier: true, inviter: true })
    assert.ok(!nonLus.includes('relier-invite'), 'canaux ' + JSON.stringify(canaux))
    assert.match(nonLus, /class="btn btn--secondary" data-bind="connecter"/, 'le lien reste là, secondaire')
  }
})

test('la fiche passe l invitation de `?relier=1` jusqu au bloc, et ne ramène l écran qu une fois', () => {
  const page = lire('pages/logement.html')
  assert.match(page, /const RELIER = new URLSearchParams\(location\.search\)\.get\('relier'\) === '1'/)
  assert.match(page, /inviterARelier: RELIER/)
  assert.match(page, /RELIER && !relierMontre/)
  assert.match(page, /relierMontre = true/)
  assert.match(lire('shared/logement-fiche.js'), /inviter: droits\.inviterARelier === true/)
})

// ─── 4. La garde ────────────────────────────────────────────────────────────
test('LE TEST QUI COMPTE : la première connexion vise le nouvel accueil, et ne repart pas depuis lui', () => {
  const garde = lire('components/auth-guard.js')
  assert.match(garde, /export const ACCUEIL_NOUVEL_HOTE = '\/logements\/nouveau\?bienvenue=1'/)
  assert.match(garde, /window\.location\.replace\(ACCUEIL_NOUVEL_HOTE\)/)
  assert.ok(!/replace\('\/pages\/onboarding\.html'\)/.test(garde), 'plus de renvoi vers l assistant supprimé')
  // Sur la page d'accueil elle-même, la garde ne renvoie pas : sinon elle
  // repartirait en boucle avant que la page ait noté l'accueil.
  assert.match(garde, /chemin\.indexOf\('logement-nouveau'\) !== -1 \|\| chemin\.indexOf\('\/logements\/nouveau'\) !== -1/)
})

// ─── 5. Le bandeau des anciennes pages ──────────────────────────────────────
test('le bandeau des anciennes pages ne renvoie plus vers l assistant supprimé', () => {
  const bandeau = lire('components/onboarding-banner.js').replace(/\/\/.*$/gm, '')
  assert.ok(!/onboarding\.html/.test(bandeau))
  assert.ok(!/Finalisez la configuration/.test(bandeau))
})
