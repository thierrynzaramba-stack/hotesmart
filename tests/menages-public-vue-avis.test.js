// tests/menages-public-vue-avis.test.js
// La vue « Avis » de la PWA prestataire, cote NAVIGATEUR.
//
// ⚠ POURQUOI CE TEST EXISTE. Le serveur est deja garde par
// tests/menages-public-avis.test.js — mais tout son travail se perd au dernier
// metre si l'affichage lit mal ce qu'il recoit. Deux pieges concrets :
//   1. `ratio.erreur` signale une PANNE. Un ecran qui l'ignore affiche
//      « 0 avis, 0 remarque » a une prestataire qui en a 98 ; elle en tire une
//      conclusion fausse sur son propre travail et la garde. C'est exactement ce
//      qui est arrive une fois sur pages/avis.html.
//   2. L'extrait est du texte ecrit par un voyageur. Non echappe, il s'execute.
//
// Le script de la page est inline. On en extrait le bloc « Vue Avis » et on
// l'evalue avec un DOM minimal : ce sont les VRAIES fonctions qui tournent ici,
// pas une copie qui pourrait deriver.

const test = require('node:test')
const assert = require('node:assert')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')

const HTML = fs.readFileSync(path.join(__dirname, '..', 'apps/menages/public.html'), 'utf8')

const DEBUT = '  // ─── Vue « Avis » ─'
const FIN   = '  // ─── Helpers dates ─'

function extraireBloc () {
  const i = HTML.indexOf(DEBUT)
  const j = HTML.indexOf(FIN)
  assert.ok(i > 0 && j > i, 'le bloc « Vue Avis » doit rester delimite par ses deux commentaires')
  return HTML.slice(i, j)
}

function elem (id, dataset = {}) {
  const e = {
    id, innerHTML: '', textContent: '', dataset,
    // `style.display` part de la valeur POSEE PAR LE HTML, pas de `undefined` :
    // sinon « masque » et « jamais touche » se confondent, et une mutation qui
    // supprime le masquage laisse les tests verts.
    style: { display: DEPART[id] === undefined ? '' : DEPART[id] },
    classes: new Set(),
    classList: {
      toggle (c, on) { if (on) e.classes.add(c); else e.classes.delete(c) },
      add (c) { e.classes.add(c) }, remove (c) { e.classes.delete(c) }
    },
    listeners: [],
    addEventListener (ev, fn) { e.listeners.push([ev, fn]) },
    click () { e.listeners.filter(l => l[0] === 'click').forEach(l => l[1]()) },
    querySelectorAll: () => []
  }
  return e
}

// L'etat de depart que le HTML pose reellement. Il est RELU du fichier : un
// `style="display:none"` supprime par megarde doit faire tomber un test, pas
// etre recopie ici a la main.
const DEPART = {}
for (const id of ['avis-vue', 'avis-ratio', 'entete-ratio', 'avis-periode-ligne', 'dispo-vue']) {
  const m = HTML.match(new RegExp('id="' + id + '"[^>]*'))
  DEPART[id] = (m && /style="display:none"/.test(m[0])) ? 'none' : ''
}

test('le HTML masque la vue Avis AU DEPART, et n\'a plus d\'onglets du tout', async () => {
  // La garantie centrale du commit — self_view_reviews coupe ⇒ aucun acces aux
  // avis — repose d'abord sur ces attributs : si le HTML les affiche, tout le
  // monde y accede avant meme qu'une ligne de script ne tourne.
  // ⚠ LA BARRE D'ONGLETS N'EXISTE PLUS (18 septembre 2026). Le calendrier est la
  // page ; la vue Avis se rejoint par la porte de l'en-tete. On verifie son
  // ABSENCE plutot que son masquage : un `#tabs` qui reviendrait un jour
  // rouvrirait un second chemin vers cet ecran, et deux chemins divergent.
  assert.ok(!/id="tabs"/.test(HTML), 'plus aucune barre d\'onglets dans le HTML')
  assert.strictEqual(DEPART['avis-vue'], 'none', '#avis-vue doit partir masque')
  assert.strictEqual(DEPART['avis-ratio'], 'none', '#avis-ratio doit partir masque')
  assert.strictEqual(DEPART['entete-ratio'], 'none', '#entete-ratio doit partir masque')
  assert.strictEqual(DEPART['avis-periode-ligne'], 'none', '#avis-periode-ligne doit partir masque')
  assert.strictEqual(DEPART['dispo-vue'], '', '#dispo-vue est LA page : elle ne part pas masquee')
})

// Un DOM juste assez reel pour que le bloc tourne, et qui garde ce qui a ete
// ecrit dans chaque conteneur.
function contexte ({ reponses = [], enLigne = true, reveils = [], stockage = {}, stockageRefuse = false } = {}) {
  const els = new Map()
  const get = id => { if (!els.has(id)) els.set(id, elem(id)); return els.get(id) }
  const appels = []
  // Les ecouteurs de clic poses sur le document (la bascule de traduction).
  const clics = []
  // ⚠ PLUS DE BOUTONS D'ONGLET : LA PORTE EST `#entete-ratio`. C'est elle que
  // `majPorteAvis` branche, et c'est le SEUL chemin vers la vue Avis depuis la
  // suppression de la barre. Sans element reel ici, le branchement de la porte
  // ne serait exerce par aucun test — exactement le trou que les faux boutons
  // d'onglet comblaient avant.
  const porte = get('entete-ratio')
  const ctx = {
    console,
    document: {
      getElementById: get,
      querySelector: sel => get(sel.replace(/^[.#]/, '')),
      querySelectorAll: () => [],
      // Le vrai listener de re-sonde est branche ici : on le retient pour
      // pouvoir le declencher, au lieu de faire semblant de le couvrir.
      addEventListener (ev, fn) { if (ev === 'visibilitychange') reveils.push(fn); if (ev === 'click') clics.push(fn) },
      visibilityState: 'visible'
    },
    navigator: { onLine: enLigne },
    // Le stockage local de la prestataire : sa periode de consultation y vit,
    // sur son appareil, et ne remonte a personne.
    localStorage: {
      getItem: k => Object.prototype.hasOwnProperty.call(stockage, k) ? stockage[k] : null,
      // ⚠ `setItem` PEUT JETER : navigation privée, quota plein, Safari réglé
      // sur « bloquer tous les cookies ». Un double qui ne jette jamais laisse
      // passer tout un chemin de code.
      setItem: (k, v) => { if (stockageRefuse) throw new Error('QuotaExceededError'); stockage[k] = String(v) },
      removeItem: k => { delete stockage[k] }
    },
    fetch: async (url) => {
      appels.push(url)
      const r = reponses.shift()
      if (!r) throw new Error('reseau')
      // ⚠ Une reponse peut arriver EN RETARD. Sans ce delai, deux chargements
      // concurrents se resolvaient toujours dans l'ordre d'appel et la course
      // que le jeton de requete empeche n'etait jamais exercee.
      if (r.retard) await new Promise(res => setTimeout(res, r.retard))
      if (r.jete) throw new Error('reseau')
      return { ok: r.status < 400, status: r.status, json: async () => r.body }
    },
    currentToken: 'tok-test',
    routeRender () {}
  }
  vm.createContext(ctx)
  vm.runInContext(extraireBloc(), ctx)
  // `let avisCharge` vit dans le scope lexical du script, pas sur l'objet
  // contexte : on le relit par une evaluation dans ce meme contexte.
  const lire = expr => vm.runInContext(expr, ctx)
  // Un reveil comme le navigateur en produit : l'onglet redevient visible.
  const reveiller = () => { reveils.forEach(fn => fn()) }
  return { ctx, els, get, appels, lire, porte, reveils, reveiller, stockage, clics }
}

const RATIO_OK = { total: 98, positif: 10, remarque: 15, rien_signale: 73, periode: 'toujours' }

// ─── Le contrat `ratio.erreur` ─────────────────────────────────────────────

test('PANNE de compteurs : jamais « 0 avis », un etat de panne explicite', async () => {
  const { ctx, get } = contexte()
  ctx.renderAvis({ autorise: true, ratio: { total: 0, positif: 0, remarque: 0, erreur: true }, avis: [] })
  const etat = get('avis-etat').innerHTML
  assert.ok(/indisponible/i.test(etat), 'l\'ecran doit dire que le service est indisponible')
  // ⚠ Assertion sur le CONTENU REEL du bloc de compteurs, pas sur une chaine
  // « 0 avis » que le gabarit n'emet jamais : la version precedente se lisait
  // comme le garde-fou du risque principal et ne testait rien.
  assert.strictEqual(get('avis-ratio').innerHTML, '', 'aucun compteur ne doit etre rendu')
  assert.strictEqual(get('avis-ratio').style.display, 'none', 'les compteurs restent caches')
  assert.strictEqual(get('avis-liste').innerHTML, '', 'et la liste aussi')
})

test('ratio ABSENT : traite comme une panne, pas comme un zero', async () => {
  // Une reponse tronquee ou un champ renomme cote serveur ne doit pas se lire
  // comme « aucun avis ».
  const { ctx, get } = contexte()
  ctx.renderAvis({ autorise: true, avis: [] })
  assert.ok(/indisponible/i.test(get('avis-etat').innerHTML))
})

test('la panne laisse la vue REESSAYABLE a la prochaine ouverture', async () => {
  const { ctx, lire } = contexte()
  ctx.renderAvis({ autorise: true, ratio: { erreur: true }, avis: [] })
  assert.strictEqual(lire('avisCharge'), false, 'rien n\'a ete affiche : il ne faut pas marquer la vue chargee')
})

// ─── Les deux etats vides, qui ne disent pas la meme chose ─────────────────

test('« aucun avis » REEL : total a zero', async () => {
  const { ctx, get } = contexte()
  ctx.renderAvis({ autorise: true, ratio: { total: 0, positif: 0, remarque: 0 }, avis: [] })
  assert.ok(/Aucun avis pour l/.test(get('avis-liste').innerHTML))
  assert.strictEqual(get('avis-ratio').style.display, '', 'le ratio s\'affiche : zero est ici un vrai resultat')
})

test('des avis, mais aucun qui parle de proprete : message DIFFERENT', async () => {
  const { ctx, get } = contexte()
  ctx.renderAvis({
    autorise: true, ratio: { total: 12, positif: 0, remarque: 0 },
    avis: [{ id: 'a', verdict: 'rien_signale', extrait: null, bien: 'COL', bienNom: 'Colomiers' }]
  })
  const html = get('avis-liste').innerHTML
  assert.ok(/Aucune mention/.test(html), 'ne pas dire « aucun avis » quand il y en a 12')
  assert.ok(!/Aucun avis pour l/.test(html))
})

// ─── La liste ──────────────────────────────────────────────────────────────

test('seuls les avis qui parlent de proprete sont listes', async () => {
  const { ctx, get } = contexte()
  ctx.renderAvis({
    autorise: true, ratio: RATIO_OK,
    avis: [
      { id: '1', verdict: 'remarque',     extrait: 'bouilloire sale',  bien: 'COL', bienNom: 'Colomiers' },
      { id: '2', verdict: 'positif',      extrait: 'impeccable',       bien: 'COL', bienNom: 'Colomiers' },
      { id: '3', verdict: 'rien_signale', extrait: null,               bien: 'COL', bienNom: 'Colomiers' }
    ]
  })
  const html = get('avis-liste').innerHTML
  assert.ok(html.includes('bouilloire sale') && html.includes('impeccable'))
  assert.strictEqual((html.match(/avis-card/g) || []).length, 2, 'l\'avis sans mention n\'a pas sa place dans la liste')
  // Le ratio garde le TOTAL reel : les deux chiffres ne disent pas la meme chose
  // et l'ecran doit porter les deux.
  assert.ok(get('avis-ratio').innerHTML.includes('98'))
})

// ─── Les etoiles de proprete (spec-avis-proprete-etoiles.md) ───────────────

test('un avis NEUTRE NOTE est liste : ses etoiles, sans pouce ni couleur', async () => {
  // 4 etoiles, c'est « un defaut releve » (decision de Thierry du 20 decembre
  // 2026) : elle doit le voir, mais un pouce vert sur ce neutre mentirait.
  const { ctx, get } = contexte()
  ctx.renderAvis({
    autorise: true, ratio: RATIO_OK,
    avis: [{ id: '1', verdict: 'rien_signale', etoiles: 4, extrait: null, bien: 'COL', bienNom: 'Colomiers' }]
  })
  const html = get('avis-liste').innerHTML
  assert.strictEqual((html.match(/avis-card/g) || []).length, 1, 'le neutre note est liste')
  assert.ok(html.includes('avis-card neutre'))
  assert.ok(html.includes('Propreté 4/5'))
  assert.ok(html.includes('Note de propreté seule.'))
  assert.ok(!html.includes('class="pos"') && !html.includes('class="neg"'), 'aucun pouce')
  assert.ok(!/Aucune mention/.test(html))
})

test('un avis NOTE mais PAS ENCORE CLASSE n\'est pas liste comme neutre', async () => {
  // Il attend le passage du cron : il peut devenir une remarque une heure plus
  // tard (revue du lot avis-proprete-etoiles, constat 2).
  const { ctx, get } = contexte()
  ctx.renderAvis({
    autorise: true, ratio: RATIO_OK,
    avis: [{ id: '1', verdict: null, etoiles: 5, extrait: null, bien: 'COL', bienNom: 'Colomiers' }]
  })
  assert.strictEqual((get('avis-liste').innerHTML.match(/avis-card/g) || []).length, 0)
})

test('un avis positif note : le pouce ET les etoiles', async () => {
  const { ctx, get } = contexte()
  ctx.renderAvis({
    autorise: true, ratio: RATIO_OK,
    avis: [{ id: '1', verdict: 'positif', etoiles: 5, extrait: null, bien: 'COL', bienNom: 'Colomiers' },
           { id: '2', verdict: 'remarque', etoiles: 2, extrait: 'tache', bien: 'COL', bienNom: 'Colomiers' }]
  })
  const html = get('avis-liste').innerHTML
  assert.ok(html.includes('avis-card pos') && html.includes('Propreté 5/5'))
  assert.ok(html.includes('avis-card neg') && html.includes('Propreté 2/5'))
})

test('des etoiles hors de 1 a 5, ou absentes, ne s\'affichent pas — et un neutre sans etoiles reste hors liste', async () => {
  const { ctx, get } = contexte()
  ctx.renderAvis({
    autorise: true, ratio: RATIO_OK,
    avis: [{ id: '1', verdict: 'positif', etoiles: 0, extrait: 'ok', bien: 'C', bienNom: 'C' },
           { id: '2', verdict: 'positif', etoiles: '4', extrait: 'ok', bien: 'C', bienNom: 'C' },
           { id: '3', verdict: 'positif', etoiles: 6, extrait: 'ok', bien: 'C', bienNom: 'C' },
           { id: '4', verdict: 'rien_signale', etoiles: null, extrait: null, bien: 'C', bienNom: 'C' }]
  })
  const html = get('avis-liste').innerHTML
  assert.strictEqual((html.match(/avis-card/g) || []).length, 3)
  assert.ok(!html.includes('Propreté '), html)
})

test('l\'etiquette « retour prive » n\'apparait que quand elle est posee', async () => {
  const { ctx, get } = contexte()
  ctx.renderAvis({
    autorise: true, ratio: RATIO_OK,
    avis: [
      { id: '1', verdict: 'remarque', extrait: 'un', bien: 'C', bienNom: 'C', prive: true },
      { id: '2', verdict: 'remarque', extrait: 'deux', bien: 'C', bienNom: 'C', prive: false }
    ]
  })
  assert.strictEqual((get('avis-liste').innerHTML.match(/retour privé/g) || []).length, 1)
})

test('un extrait hostile est ECHAPPE', async () => {
  // L'extrait vient d'un voyageur. Il finit dans un innerHTML.
  const { ctx, get } = contexte()
  ctx.renderAvis({
    autorise: true, ratio: RATIO_OK,
    avis: [{ id: '1', verdict: 'remarque', bien: 'C', bienNom: '<b>x</b>',
             extrait: '<img src=x onerror="alert(1)">' }]
  })
  const html = get('avis-liste').innerHTML
  assert.ok(!html.includes('<img'), 'la balise ne doit pas etre injectee')
  // `onerror=` subsiste comme TEXTE, et c'est inoffensif ; ce qui compte est
  // que le guillemet soit echappe, donc qu'aucun attribut ne se referme.
  assert.ok(!html.includes('onerror="'), 'l\'attribut ne doit pas pouvoir se former')
  assert.ok(!html.includes('<b>x</b>'), 'le nom du bien est echappe lui aussi')
  assert.ok(html.includes('&lt;img'))
})

test('l\'identifiant technique du bien ne s\'affiche pas quand le nom manque', async () => {
  const { ctx, get } = contexte()
  ctx.renderAvis({
    autorise: true, ratio: RATIO_OK,
    avis: [{ id: '1', verdict: 'remarque', extrait: 'x', bien: '287031', bienNom: null }]
  })
  assert.ok(!get('avis-liste').innerHTML.includes('287031'), '« 287031 » ne dit rien a une femme de menage')
})

// ─── La sonde de demarrage : qui voit la PORTE des avis ────────────────────
// ⚠ CES TESTS PARLAIENT DE L'ONGLET. La barre a disparu le 18 septembre 2026 :
// la porte est `#entete-ratio`, dans l'en-tete, et c'est le seul acces. Ce qui
// est garde n'a pas change — un droit coupe ne doit ouvrir AUCUN chemin.

test('self_view_reviews coupe : PAS de porte', async () => {
  const { ctx, get } = contexte({ reponses: [{ status: 200, body: { prenom: 'Régina', autorise: false, ratio: null, avis: [] } }] })
  await ctx.initAvis()
  assert.strictEqual(get('entete-ratio').style.display, 'none', 'la porte ne doit meme pas apparaitre')
})

test('profil desactive : PAS de porte', async () => {
  const { ctx, get } = contexte({ reponses: [{ status: 200, body: { actif: false, ratio: null, avis: [] } }] })
  await ctx.initAvis()
  assert.strictEqual(get('entete-ratio').style.display, 'none')
})

test('hors ligne : PAS de porte, et surtout aucune exception', async () => {
  const { ctx, get } = contexte({ reponses: [{ jete: true }] })
  await ctx.initAvis()
  assert.strictEqual(get('entete-ratio').style.display, 'none')
})

test('token refuse : PAS de porte', async () => {
  const { ctx, get } = contexte({ reponses: [{ status: 401, body: { error: 'Token invalide' } }] })
  await ctx.initAvis()
  assert.strictEqual(get('entete-ratio').style.display, 'none')
})

test('autorisee : la porte apparait', async () => {
  const { ctx, get } = contexte({ reponses: [{ status: 200, body: { prenom: 'Régina', autorise: true, ratio: RATIO_OK, avis: [] } }] })
  await ctx.initAvis()
  assert.strictEqual(get('entete-ratio').style.display, '')
})

test('503 a la sonde : la porte apparait, en etat de panne', async () => {
  // Masquer sur 503 ferait passer une panne pour un droit retire — et la
  // prestataire n'aurait aucun moyen de savoir qu'il faut reessayer.
  const { ctx, get } = contexte({ reponses: [{ status: 503, body: { error: 'Service temporairement indisponible' } }] })
  await ctx.initAvis()
  assert.strictEqual(get('entete-ratio').style.display, '')
})

test('la sonde ne demande PAS la liste : un seul aller-retour, sans detail', async () => {
  const { ctx, appels } = contexte({ reponses: [{ status: 200, body: { autorise: true, ratio: RATIO_OK, avis: [] } }] })
  await ctx.initAvis()
  assert.strictEqual(appels.length, 1)
  assert.ok(!appels[0].includes('detail=1'), 'la vue par defaut n\'a pas besoin de la liste')
})

// ─── Le chargement de la liste ─────────────────────────────────────────────

test('503 au chargement : « service indisponible », jamais une liste vide', async () => {
  const { ctx, get, lire } = contexte({ reponses: [{ status: 503, body: { error: 'x' } }] })
  await ctx.chargerAvis()
  assert.ok(/indisponible/i.test(get('avis-etat').innerHTML))
  assert.strictEqual(lire('avisCharge'), false)
})

test('panne reseau au chargement : etat de panne, pas « aucun avis »', async () => {
  const { ctx, get } = contexte({ reponses: [{ jete: true }] })
  await ctx.chargerAvis()
  assert.ok(/indisponible/i.test(get('avis-etat').innerHTML))
  assert.ok(!/Aucun avis/.test(get('avis-etat').innerHTML))
})

test('droit retire ENTRE la sonde et le clic : la porte se referme, et on revient au calendrier', async () => {
  // ⚠ ET ON REVIENT AU CALENDRIER. Fermer le seul acces sans rendre l'ecran
  // d'origine laissait la prestataire sur une vue Avis vide qu'aucun geste ne
  // quittait — la barre d'onglets etait son seul chemin de retour.
  // ⚠ IL FAUT Y ETRE POUR EN REVENIR. Une premiere version lisait `dispo-vue`
  // sans jamais l'avoir masque : l'assertion etait vraie par construction, et la
  // contre-epreuve — retirer le retour au calendrier — ne faisait rien rougir.
  // On la met donc VRAIMENT dans la vue Avis d'abord.
  const { ctx, get, lire } = contexte({ reponses: [{ status: 200, body: { prenom: 'R', autorise: false, ratio: null, avis: [] } }] })
  lire('avisCharge = true')          // deja chargee : `montrerAvis` ne refetch pas
  ctx.montrerAvis()
  assert.strictEqual(get('dispo-vue').style.display, 'none', 'elle est bien dans la vue Avis')

  await ctx.chargerAvis()            // le droit tombe pendant qu'elle y est
  assert.strictEqual(get('entete-ratio').style.display, 'none')
  assert.strictEqual(get('avis-liste').innerHTML, '', 'et rien n\'est affiche')
  assert.strictEqual(get('avis-vue').style.display, 'none', 'la vue Avis se referme')
  assert.strictEqual(get('dispo-vue').style.display, '', 'et le calendrier revient')
})

test('chargement reussi : la liste est demandee AVEC detail=1', async () => {
  const { ctx, appels } = contexte({ reponses: [{ status: 200, body: { autorise: true, ratio: RATIO_OK, avis: [] } }] })
  await ctx.chargerAvis()
  assert.ok(appels[0].includes('detail=1'))
  assert.ok(appels[0].includes('action=avis'))
})

// ─── Aller aux avis, et EN REVENIR ─────────────────────────────────────────
// Sept mutations du basculement survivaient aux tests tant qu'aucun element
// reel ne l'exercait. Depuis le 18 septembre, ce n'est plus un onglet : c'est
// une porte dans l'en-tete, et un bouton de retour.

test('passer sur Avis masque le CALENDRIER, qui est desormais la page', async () => {
  const { ctx, get } = contexte({ reponses: [{ status: 200, body: { autorise: true, ratio: RATIO_OK, avis: [] } }] })
  ctx.montrerAvis()
  assert.strictEqual(get('dispo-vue').style.display, 'none', 'le calendrier ne reste pas affiche sous la vue Avis')
  assert.strictEqual(get('avis-vue').style.display, '')
})

test('revenir au calendrier le REPEINT', async () => {
  // ⚠ Il n'est pas detruit quand on le masque, mais `bookings` peut avoir bouge
  // pendant qu'elle lisait ses avis. Revenir sur un ecran fige a l'etat d'il y a
  // dix minutes est le mensonge que le reste de cette page s'interdit.
  const { ctx, get } = contexte({ reponses: [{ status: 200, body: { autorise: true, ratio: RATIO_OK, avis: [] } }] })
  let rendus = 0
  ctx.routeRender = () => { rendus++ }
  ctx.montrerAvis()
  ctx.montrerCalendrier()
  assert.strictEqual(get('dispo-vue').style.display, '')
  assert.strictEqual(get('avis-vue').style.display, 'none')
  assert.ok(rendus >= 1, 'le calendrier doit etre repeint au retour')
})

test('le premier passage sur Avis DECLENCHE le chargement', async () => {
  // Sans cet appel, l'ecran reste sur « Chargement… » indefiniment.
  const { ctx, appels } = contexte({ reponses: [{ status: 200, body: { autorise: true, ratio: RATIO_OK, avis: [] } }] })
  ctx.montrerAvis()
  await new Promise(r => setImmediate(r))
  assert.strictEqual(appels.length, 1)
  assert.ok(appels[0].includes('detail=1'))
})

test('la PORTE de l\'en-tete est REELLEMENT branchee', async () => {
  // C'etait `dataset.tab` renomme d'un cote et pas de l'autre qui rendait les
  // onglets inertes sans qu'aucun test ne bronche ; c'est maintenant
  // `dataset.branche` de `majPorteAvis`. Meme piege, meme garde.
  const { ctx, get, porte } = contexte({ reponses: [{ status: 200, body: { autorise: true, ratio: RATIO_OK, avis: [] } }] })
  await ctx.initAvis()
  porte.click()
  assert.strictEqual(get('avis-vue').style.display, '', 'un clic sur la porte doit ouvrir la vue')
  assert.strictEqual(get('dispo-vue').style.display, 'none')
})

// ─── Un avis sans extrait ──────────────────────────────────────────────────

test('une remarque SANS extrait ne produit pas une carte muette', async () => {
  // L'etage 1 de la classification (regle sur les tags Airbnb) ne pose JAMAIS
  // d'extrait, et la requalification par l'hote l'efface. Une carte rouge vide
  // serait un reproche que la prestataire ne peut ni verifier ni situer.
  const { ctx, get } = contexte()
  ctx.renderAvis({
    autorise: true, ratio: RATIO_OK,
    avis: [{ id: '1', verdict: 'remarque', extrait: null, bien: 'C', bienNom: 'Colomiers' }]
  })
  const html = get('avis-liste').innerHTML
  assert.ok(html.includes('avis-card'), 'la carte reste listee : l\'information la concerne')
  assert.ok(/sans détail rapporté/.test(html), 'et elle dit qu\'aucun detail n\'a ete rapporte')
  assert.ok(!/<div class="avis-texte"><\/div>/.test(html), 'jamais un bloc de texte vide')
})

test('un avis positif sans extrait le dit aussi', async () => {
  const { ctx, get } = contexte()
  ctx.renderAvis({
    autorise: true, ratio: RATIO_OK,
    avis: [{ id: '1', verdict: 'positif', extrait: null, bien: 'C', bienNom: 'C' }]
  })
  assert.ok(/sans commentaire détaillé/.test(get('avis-liste').innerHTML))
})

// ─── Le comptage partiel ───────────────────────────────────────────────────

test('un comptage TRONQUE est annonce comme partiel', async () => {
  // Meme famille que la panne affichee en « 0 avis » : un chiffre partiel lu
  // comme un total est une conclusion fausse.
  const { ctx, get } = contexte()
  ctx.renderAvis({ autorise: true, ratio: { ...RATIO_OK, tronque: true }, avis: [] })
  assert.ok(/qu'une partie/.test(get('avis-ratio').innerHTML))
})

test('une LISTE tronquee est annoncee elle aussi', async () => {
  const { ctx, get } = contexte()
  ctx.renderAvis({ autorise: true, ratio: RATIO_OK, listeTronquee: true, avis: [] })
  assert.ok(/qu'une partie/.test(get('avis-ratio').innerHTML))
})

test('sans troncature, aucune mention parasite', async () => {
  const { ctx, get } = contexte()
  ctx.renderAvis({ autorise: true, ratio: RATIO_OK, avis: [] })
  assert.ok(!/qu'une partie/.test(get('avis-ratio').innerHTML))
})

// ─── Un ratio incomplet ────────────────────────────────────────────────────

test('un champ de compteur manquant est traite comme une panne', async () => {
  // `undefined avis pris en compte` vaudrait le « 0 avis » que tout ceci evite.
  const { ctx, get } = contexte()
  ctx.renderAvis({ autorise: true, ratio: { total: 98, positif: 10 }, avis: [] })
  assert.ok(/indisponible/i.test(get('avis-etat').innerHTML))
  assert.ok(!/undefined/.test(get('avis-ratio').innerHTML))
})

// ─── Le ratio permanent de l'en-tête ───────────────────────────────────────
// Il est visible sur tous les onglets, dès l'ouverture. C'est un rappel
// d'objectif quotidien : il doit être JUSTE ou absent, jamais approximatif.

test('la sonde remplit l\'en-tête dès l\'ouverture, sans ouvrir l\'onglet', async () => {
  const { ctx, get } = contexte({ reponses: [{ status: 200, body: { prenom: 'Régina', autorise: true, ratio: RATIO_OK, avis: [] } }] })
  await ctx.initAvis()
  const html = get('entete-ratio').innerHTML
  assert.strictEqual(get('entete-ratio').style.display, '')
  // Les deux chiffres sont lus dans LEUR bloc respectif : `/10/` passerait sur
  // n'importe quel « 10 » de la page, y compris celui d'un autre compteur.
  const pos = html.match(/ratio-item pos[^>]*>(.*?)<\/span>/s)
  const neg = html.match(/ratio-item neg[^>]*>(.*?)<\/span>/s)
  assert.ok(pos && /(^|>)10$/.test(pos[1].trim()), 'propretés saluées : ' + (pos && pos[1]))
  assert.ok(neg && /(^|>)15$/.test(neg[1].trim()), 'remarques : ' + (neg && neg[1]))
  assert.ok(/98 avis/.test(html), 'avec le total')
})

test('la période réglée par l\'hôte est ÉCRITE à côté du ratio', async () => {
  // « 10 / 11 » ne veut rien dire sans sa période : sur 15 jours ou depuis le
  // début, ce n'est pas le même résultat.
  for (const [cle, libelle] of [['15j', 'sur 15 jours'], ['30j', 'sur 30 jours'],
                                ['6mois', 'sur 6 mois'], ['toujours', 'depuis le début']]) {
    const { ctx, get } = contexte({ reponses: [{ status: 200, body: { autorise: true, ratio: { ...RATIO_OK, periode: cle }, avis: [] } }] })
    await ctx.initAvis()
    assert.ok(get('entete-ratio').innerHTML.includes(libelle), `${cle} doit s'afficher « ${libelle} »`)
  }
})

test('PANNE de compteurs : aucun chiffre — mais la PORTE reste', async () => {
  // ⚠ L'INVARIANT TIENT, SON MOYEN A CHANGÉ (refonte v2, lot 4). Jamais un faux
  // chiffre : ça, c'est intact. Mais depuis que les avis vivent DERRIÈRE ce
  // bouton — l'onglet a disparu —, masquer l'en-tête sur une panne de comptage
  // l'enfermerait dehors : elle n'aurait plus aucun moyen d'atteindre ses avis,
  // alors même que la vue sait expliquer la panne. Les chiffres se taisent, la
  // porte reste.
  const { ctx, get } = contexte({ reponses: [{ status: 200, body: { autorise: true, ratio: { total: 0, positif: 0, remarque: 0, erreur: true }, avis: [] } }] })
  await ctx.initAvis()
  assert.strictEqual(get('entete-ratio').style.display, '', 'la porte est là')
  const html = get('entete-ratio').innerHTML
  assert.ok(!/ratio-item/.test(html), 'et elle ne porte AUCUN chiffre')
  assert.match(html, /Mes avis/, 'elle dit seulement où elle mène')
})

test('comptage TRONQUÉ : pas de chiffre non plus, et la porte tient', async () => {
  // Un chiffre partiel affiché en permanence, sans place pour l'expliquer, se
  // lirait comme le total. La vue Avis, elle, le dit — encore faut-il pouvoir
  // l'atteindre.
  const { ctx, get } = contexte({ reponses: [{ status: 200, body: { autorise: true, ratio: { ...RATIO_OK, tronque: true }, avis: [] } }] })
  await ctx.initAvis()
  assert.strictEqual(get('entete-ratio').style.display, '')
  assert.ok(!/ratio-item/.test(get('entete-ratio').innerHTML), 'aucun chiffre partiel')
})

test('self_view_reviews coupé : ni porte NI ratio permanent', async () => {
  const { ctx, get } = contexte({ reponses: [{ status: 200, body: { prenom: 'R', autorise: false, ratio: null, avis: [] } }] })
  await ctx.initAvis()
  assert.strictEqual(get('entete-ratio').style.display, 'none')
  assert.strictEqual(get('entete-ratio').innerHTML, '')
})

test('droit retiré entre la sonde et le clic : l\'en-tête se vide aussi', async () => {
  const { ctx, get } = contexte({ reponses: [
    { status: 200, body: { autorise: true, ratio: RATIO_OK, avis: [] } },
    { status: 200, body: { autorise: false, ratio: null, avis: [] } }
  ] })
  await ctx.initAvis()
  assert.strictEqual(get('entete-ratio').style.display, '')
  await ctx.chargerAvis()
  assert.strictEqual(get('entete-ratio').style.display, 'none', 'un ratio survivant au retrait du droit serait une fuite')
})

// ─── Les dates : identifier LE ménage ──────────────────────────────────────

test('un séjour complet s\'affiche comme un séjour', async () => {
  const { ctx, get } = contexte()
  ctx.renderAvis({ autorise: true, ratio: RATIO_OK, avis: [
    { id: '1', verdict: 'remarque', extrait: 'x', bien: 'C', bienNom: 'C',
      sejourDebut: '2026-08-12', sejourFin: '2026-08-15', recuLe: '2026-09-03T10:00:00Z' }
  ] })
  const html = get('avis-liste').innerHTML
  assert.ok(/Séjour du 12 au 15 août 2026/.test(html), html)
  assert.ok(!/reçu/i.test(html), 'la date de réception n\'a rien à faire là quand le séjour est connu')
})

test('séjour à cheval sur deux mois : les deux mois sont écrits', async () => {
  const { ctx, get } = contexte()
  ctx.renderAvis({ autorise: true, ratio: RATIO_OK, avis: [
    { id: '1', verdict: 'remarque', extrait: 'x', bien: 'C', bienNom: 'C',
      sejourDebut: '2026-07-30', sejourFin: '2026-08-02', recuLe: null }
  ] })
  assert.ok(/Séjour du 30 juillet au 2 août 2026/.test(get('avis-liste').innerHTML))
})

test('sans séjour, la date de réception est ÉTIQUETÉE comme telle', async () => {
  // Jamais présentée comme un séjour : la prestataire irait chercher le mauvais
  // ménage. Rien d'inventé, jamais.
  const { ctx, get } = contexte()
  ctx.renderAvis({ autorise: true, ratio: RATIO_OK, avis: [
    { id: '1', verdict: 'remarque', extrait: 'x', bien: 'C', bienNom: 'C',
      sejourDebut: null, sejourFin: null, recuLe: '2026-09-03T10:00:00Z' }
  ] })
  const html = get('avis-liste').innerHTML
  assert.ok(/Avis reçu le 3 septembre 2026/.test(html), html)
  assert.ok(!/Séjour/.test(html), 'aucune mention de séjour quand il n\'est pas connu')
})

test('seule la fin de séjour connue : dit « terminé le »', async () => {
  const { ctx, get } = contexte()
  ctx.renderAvis({ autorise: true, ratio: RATIO_OK, avis: [
    { id: '1', verdict: 'remarque', extrait: 'x', bien: 'C', bienNom: 'C',
      sejourDebut: null, sejourFin: '2026-08-15', recuLe: '2026-09-03T10:00:00Z' }
  ] })
  assert.ok(/Séjour terminé le 15 août 2026/.test(get('avis-liste').innerHTML))
})

test('aucune date du tout : aucune date affichée, et pas de plantage', async () => {
  const { ctx, get } = contexte()
  ctx.renderAvis({ autorise: true, ratio: RATIO_OK, avis: [
    { id: '1', verdict: 'remarque', extrait: 'x', bien: 'C', bienNom: 'C',
      sejourDebut: null, sejourFin: null, recuLe: null }
  ] })
  const html = get('avis-liste').innerHTML
  assert.ok(html.includes('avis-card'))
  assert.ok(!/Séjour|reçu/i.test(html))
})

test('une date illisible ne devient pas « Invalid Date »', async () => {
  const { ctx, get } = contexte()
  ctx.renderAvis({ autorise: true, ratio: RATIO_OK, avis: [
    { id: '1', verdict: 'remarque', extrait: 'x', bien: 'C', bienNom: 'C',
      sejourDebut: 'pas-une-date', sejourFin: null, recuLe: '2026-09-03T10:00:00Z' }
  ] })
  const html = get('avis-liste').innerHTML
  assert.ok(!/Invalid/.test(html))
  assert.ok(/Avis reçu le/.test(html), 'on retombe sur la date de réception, étiquetée')
})

// ─── Le fuseau du téléphone ne doit pas décaler un séjour ──────────────────
// ⚠ `stay_start` / `stay_end` sont des colonnes `date` : PostgREST rend
// « 2026-08-15 », que `new Date` lit à MINUIT UTC. Formaté en heure locale, ce
// jour s'affiche « 14 août » à l'ouest de Greenwich. Une prestataire en
// Guadeloupe, Martinique ou Guyane — marchés francophones visés — lirait un
// séjour décalé d'un jour et chercherait le mauvais ménage.
//
// Ces tests FORCENT le fuseau : verts sur une machine à Paris, ils resteraient
// aveugles au défaut. C'est la règle 8 de REVIEW.md — tester le cas dangereux,
// pas sa version confortable.

function sousFuseau (tz, fn) {
  const avant = process.env.TZ
  process.env.TZ = tz
  try { return fn() } finally {
    if (avant === undefined) delete process.env.TZ; else process.env.TZ = avant
  }
}

for (const tz of ['America/Guadeloupe', 'America/New_York', 'Pacific/Honolulu']) {
  test(`séjour non décalé sous ${tz}`, async () => {
    sousFuseau(tz, () => {
      const { ctx, get } = contexte()
      ctx.renderAvis({ autorise: true, ratio: RATIO_OK, avis: [
        { id: '1', verdict: 'remarque', extrait: 'x', bien: 'C', bienNom: 'C',
          sejourDebut: '2026-08-12', sejourFin: '2026-08-15', recuLe: null }
      ] })
      assert.ok(/Séjour du 12 au 15 août 2026/.test(get('avis-liste').innerHTML),
        `décalage sous ${tz} : ` + get('avis-liste').innerHTML)
    })
  })
}

test('séjour à cheval sur deux mois : la forme ne change pas avec le fuseau', async () => {
  // Un séjour du 31 juillet au 2 août lu à l'ouest deviendrait « du 30 au 1er »,
  // donc une autre forme de phrase — et une autre date.
  for (const tz of ['Europe/Paris', 'America/Guadeloupe', 'Pacific/Auckland']) {
    sousFuseau(tz, () => {
      const { ctx, get } = contexte()
      ctx.renderAvis({ autorise: true, ratio: RATIO_OK, avis: [
        { id: '1', verdict: 'remarque', extrait: 'x', bien: 'C', bienNom: 'C',
          sejourDebut: '2026-07-31', sejourFin: '2026-08-02', recuLe: null }
      ] })
      assert.ok(/Séjour du 31 juillet au 2 août 2026/.test(get('avis-liste').innerHTML),
        `sous ${tz} : ` + get('avis-liste').innerHTML)
    })
  }
})

test('la sonde vide l\'en-tête quand le droit n\'est pas là', async () => {
  // Ne pas compter sur l'état initial du HTML : c'est une coïncidence qui
  // protège, pas le code.
  const { ctx, get } = contexte({ reponses: [{ status: 200, body: { autorise: false, ratio: null, avis: [] } }] })
  get('entete-ratio').innerHTML = '<span>ratio périmé</span>'
  get('entete-ratio').style.display = ''
  await ctx.initAvis()
  assert.strictEqual(get('entete-ratio').innerHTML, '')
  assert.strictEqual(get('entete-ratio').style.display, 'none')
})

// ─── Le re-sondage au retour au premier plan ───────────────────────────────

test('re-sonder n\'empile pas les écouteurs de la porte', async () => {
  // ⚠ UN SEUL TAP LANÇAIT AUTANT DE CHARGEMENTS QU'IL Y AVAIT EU DE RÉVEILS.
  // `montrerOnglets` posait une flèche anonyme par appel, et `avisCharge` ne
  // passe à true qu'après le premier `await` : aucun des appels concurrents ne
  // s'arrêtait. Mesuré avant correctif : 3 sondes = 3 fetchs pour un clic.
  // La barre a disparu ; `majPorteAvis` garde la porte par `dataset.branche`,
  // et c'est la MEME faute qui se rejouerait sans ce garde-fou.
  const ok = { status: 200, body: { autorise: true, ratio: RATIO_OK, avis: [] } }
  const { ctx, porte, appels } = contexte({ reponses: [ok, ok, ok, ok, ok, ok] })
  await ctx.initAvis()
  await ctx.initAvis()
  await ctx.initAvis()
  // Un clic et un clavier — jamais deux jeux, quel que soit le nombre de sondes.
  assert.strictEqual(porte.listeners.filter(l => l[0] === 'click').length, 1,
    'un seul écouteur de clic, quel que soit le nombre de sondes')
  const avant = appels.length
  porte.click()
  await new Promise(r => setImmediate(r))
  assert.strictEqual(appels.length - avant, 1, 'un clic = un chargement')
})

test('hors ligne, le retour au premier plan NE VIDE PAS la liste affichée', async () => {
  // La prestataire qui lit ses extraits en sous-sol, met l'appli en fond et
  // revient, gardait un écran illisible « Service indisponible » à la place de
  // ce qu'elle avait encore sous les yeux. Une PWA hors-ligne garde ce qu'elle a.
  const reveils = []
  const { ctx, get } = contexte({
    enLigne: false, reveils,
    reponses: [{ status: 200, body: { autorise: true, ratio: RATIO_OK, avis: [
      { id: '1', verdict: 'remarque', extrait: 'bouilloire sale', bien: 'C', bienNom: 'C',
        sejourDebut: '2026-08-12', sejourFin: '2026-08-15', recuLe: null }
    ] } }]
  })
  await ctx.chargerAvis()
  ctx.montrerAvis()
  const avant = get('avis-liste').innerHTML
  assert.ok(avant.includes('bouilloire sale'))
  await ctx.resonder()
  assert.strictEqual(get('avis-liste').innerHTML, avant, 'la liste doit survivre au retour au premier plan')
})

test('en ligne, le retour au premier plan RAFRAÎCHIT bien', async () => {
  // Contre-épreuve : ne rien rafraîchir passerait aussi le test précédent.
  const { ctx, get } = contexte({ reponses: [
    { status: 200, body: { autorise: true, ratio: RATIO_OK, avis: [
      { id: '1', verdict: 'remarque', extrait: 'ancien', bien: 'C', bienNom: 'C', recuLe: '2026-08-01T00:00:00Z' }] } },
    { status: 200, body: { autorise: true, ratio: RATIO_OK, avis: [] } },
    { status: 200, body: { autorise: true, ratio: RATIO_OK, avis: [
      { id: '2', verdict: 'remarque', extrait: 'nouveau', bien: 'C', bienNom: 'C', recuLe: '2026-09-01T00:00:00Z' }] } }
  ] })
  await ctx.chargerAvis()
  ctx.montrerAvis()
  assert.ok(get('avis-liste').innerHTML.includes('ancien'))
  await ctx.resonder()
  assert.ok(get('avis-liste').innerHTML.includes('nouveau'), get('avis-liste').innerHTML)
})

test('le réveil est branché sur visibilitychange, et respecte son délai', async () => {
  const reveils = []
  const ok = { status: 200, body: { autorise: true, ratio: RATIO_OK, avis: [] } }
  const { ctx, appels, reveiller } = contexte({ reveils, reponses: [ok, ok] })
  ctx.brancherResonde()
  assert.strictEqual(reveils.length, 1, 'un écouteur visibilitychange doit être posé')
  reveiller()
  await new Promise(r => setImmediate(r))
  assert.strictEqual(appels.length, 0, 'un réveil juste après le chargement ne resonde pas')
})

// ─── Les dates nues du PLANNING ────────────────────────────────────────────
// ⚠ Même famille que le décalage de la vue Avis, sur l'autre écran. `arrival` /
// `departure` sont des dates de calendrier ; `new Date('2026-08-15')` vaut
// minuit UTC, alors que tout le planning raisonne en heure locale. À l'ouest de
// Greenwich, un départ du 15 tombait dans la colonne du 14 — pendant que la vue
// Mois, qui compare la chaîne brute, affichait le bon jour. Deux vues du même
// écran qui se contredisent.

function extraireDateNueLocale () {
  const i = HTML.indexOf('  function dateNueLocale (s) {')
  assert.ok(i > 0, 'le helper doit rester repérable')
  const j = HTML.indexOf('\n  }', i) + 4
  const ctx = { }
  vm.createContext(ctx)
  vm.runInContext(HTML.slice(i, j) + '\n;globalThis.f = dateNueLocale', ctx)
  return ctx.f
}

for (const tz of ['Europe/Paris', 'America/Guadeloupe', 'America/New_York', 'Pacific/Auckland']) {
  test(`une date nue tombe le bon jour sous ${tz}`, async () => {
    sousFuseau(tz, () => {
      const d = extraireDateNueLocale()('2026-08-15')
      assert.strictEqual(d.getFullYear(), 2026)
      assert.strictEqual(d.getMonth(), 7, 'août')
      assert.strictEqual(d.getDate(), 15, `jour décalé sous ${tz}`)
      assert.strictEqual(d.getHours(), 0, 'minuit LOCAL, comme le reste du planning')
    })
  })
}

test('une date illisible ne produit pas une date fantôme', async () => {
  // `getMenages` saute l'entrée plutôt que de placer un ménage n'importe où.
  assert.strictEqual(extraireDateNueLocale()('pas-une-date'), null)
  assert.strictEqual(extraireDateNueLocale()(''), null)
})

// ─── Deux périodes, deux fonctions ─────────────────────────────────────────
// En haut, l'objectif fixé par l'hôte. Dans l'onglet, la consultation libre de
// la prestataire. Les deux peuvent différer à l'écran ; chacun porte sa période
// écrite, sinon l'un se lit à la place de l'autre.

const RATIO_VUE = { total: 12, positif: 3, remarque: 2, periode: '15j' }

test('l\'en-tête garde l\'objectif de l\'hôte, même quand le dossier montre autre chose', async () => {
  const { ctx, get } = contexte({ reponses: [{ status: 200, body: {
    autorise: true,
    ratio: { ...RATIO_OK, periode: '30j' },        // l'objectif
    ratioVue: RATIO_VUE, periodeVue: '15j',        // la consultation
    avis: []
  } }] })
  await ctx.chargerAvis()
  const entete = get('entete-ratio').innerHTML
  assert.ok(/sur 30 jours/.test(entete), 'la période de l\'hôte : ' + entete)
  assert.ok(/sur 98 avis/.test(entete), 'et son total')
  // ⚠ L'assertion porte sur la LIGNE de total, pas sur tout le bloc : les SVG
  // des pouces contiennent des coordonnées, donc à peu près n'importe quel
  // nombre. Un `/12/` sur le bloc entier échouerait pour une raison fausse.
  const ligne = entete.match(/entete-periode[^>]*>(.*?)<\/div>/s)
  assert.ok(ligne && !/12/.test(ligne[1]), 'le total du dossier n\'a rien à faire en en-tête : ' + (ligne && ligne[1]))
})

test('le compteur du dossier suit la période consultée, étiquetée', async () => {
  const { ctx, get } = contexte({ reponses: [{ status: 200, body: {
    autorise: true, ratio: { ...RATIO_OK, periode: '30j' },
    ratioVue: RATIO_VUE, periodeVue: '15j', avis: []
  } }] })
  await ctx.chargerAvis()
  const bloc = get('avis-ratio').innerHTML
  assert.ok(/12/.test(bloc), 'le total de la période consultée')
  assert.ok(/sur 15 jours/.test(bloc), 'avec sa période écrite : ' + bloc)
  assert.ok(!/98/.test(bloc), 'pas le total de l\'objectif')
})

test('sans ratioVue, le dossier retombe sur le ratio principal', async () => {
  // Compatibilité : une réponse sans compteur de consultation ne doit pas vider
  // l'écran.
  const { ctx, get } = contexte({ reponses: [{ status: 200, body: {
    autorise: true, ratio: { ...RATIO_OK, periode: 'toujours' }, avis: []
  } }] })
  await ctx.chargerAvis()
  assert.ok(/98/.test(get('avis-ratio').innerHTML))
})

test('la période consultée part de « depuis le début »', async () => {
  const { ctx, appels } = contexte({ reponses: [{ status: 200, body: { autorise: true, ratio: RATIO_OK, avis: [] } }] })
  await ctx.chargerAvis()
  assert.ok(appels[0].includes('periode=toujours'), appels[0])
})

test('la période choisie est mémorisée sur l\'appareil et renvoyée au serveur', async () => {
  const stockage = { 'menages-avis-periode-v1': '6mois' }
  const { ctx, appels } = contexte({ stockage, reponses: [{ status: 200, body: {
    autorise: true, ratio: RATIO_OK, ratioVue: RATIO_VUE, periodeVue: '6mois', avis: [] } }] })
  await ctx.chargerAvis()
  assert.ok(appels[0].includes('periode=6mois'), appels[0])
})

test('une valeur illisible en mémoire retombe sur « depuis le début »', async () => {
  // Un localStorage bricolé ou survivant d'une ancienne version ne doit pas
  // partir tel quel dans l'URL.
  const { ctx, appels } = contexte({ stockage: { 'menages-avis-periode-v1': 'trimestre' },
    reponses: [{ status: 200, body: { autorise: true, ratio: RATIO_OK, avis: [] } }] })
  await ctx.chargerAvis()
  assert.ok(appels[0].includes('periode=toujours'), appels[0])
})

test('changer de période recharge le dossier, et rien d\'autre', async () => {
  const stockage = {}
  const ok = p => ({ status: 200, body: { autorise: true, ratio: { ...RATIO_OK, periode: '30j' },
                                          ratioVue: { ...RATIO_VUE, periode: p }, periodeVue: p, avis: [] } })
  const { ctx, get, els, stockage: st } = contexte({ stockage, reponses: [ok('toujours'), ok('15j')] })
  await ctx.chargerAvis()
  const enteteAvant = get('entete-ratio').innerHTML
  const sel = els.get('avis-periode')
  sel.value = '15j'
  sel.listeners.filter(l => l[0] === 'change').forEach(l => l[1]())
  await new Promise(r => setImmediate(r))
  assert.strictEqual(st['menages-avis-periode-v1'], '15j', 'le choix est mémorisé')
  assert.ok(get('avis-ratio').innerHTML.includes('sur 15 jours'), 'le dossier a suivi')
  assert.strictEqual(get('entete-ratio').innerHTML, enteteAvant, 'l\'objectif de l\'en-tête ne bouge pas')
})

test('le sélecteur n\'apparaît pas sur une panne AU PREMIER chargement', async () => {
  // Offert d'emblée sur une panne, il inviterait à recharger ce qui n'a jamais
  // pu s'afficher.
  const { ctx, get } = contexte({ reponses: [{ status: 503, body: { error: 'x' } }] })
  await ctx.chargerAvis()
  assert.strictEqual(get('avis-periode-ligne').style.display, 'none')
})

test('une fois montré, le sélecteur RESTE même si un rechargement échoue', async () => {
  // C'est par lui qu'elle revient à la période précédente. Le masquer la
  // laisserait devant un écran de panne sans aucune action possible.
  const { ctx, get } = contexte({ reponses: [
    { status: 200, body: { autorise: true, ratio: RATIO_OK, ratioVue: RATIO_VUE, periodeVue: 'toujours', avis: [] } },
    { status: 503, body: { error: 'x' } }
  ] })
  await ctx.chargerAvis()
  assert.strictEqual(get('avis-periode-ligne').style.display, '')
  await ctx.chargerAvis('15j')
  assert.ok(/indisponible/i.test(get('avis-etat').innerHTML))
  assert.strictEqual(get('avis-periode-ligne').style.display, '', 'le sélecteur doit rester atteignable')
})

test('le sélecteur apparaît dès qu\'un dossier est chargé, même vide', async () => {
  const { ctx, get } = contexte({ reponses: [{ status: 200, body: {
    autorise: true, ratio: { total: 0, positif: 0, remarque: 0 }, avis: [] } }] })
  await ctx.chargerAvis()
  assert.strictEqual(get('avis-periode-ligne').style.display, '')
})

test('le sélecteur ne se rebranche pas à chaque chargement', async () => {
  // Même défaut que les onglets : un écouteur par chargement, donc autant de
  // rechargements pour un seul changement de période.
  const ok = { status: 200, body: { autorise: true, ratio: RATIO_OK, avis: [] } }
  const { ctx, els } = contexte({ reponses: [ok, ok, ok] })
  await ctx.chargerAvis()
  await ctx.chargerAvis()
  const sel = els.get('avis-periode')
  assert.strictEqual(sel.listeners.filter(l => l[0] === 'change').length, 1)
})

// ─── Le choix de période survit à ce qui peut mal tourner ──────────────────

function changerPeriode (els, valeur) {
  const sel = els.get('avis-periode')
  sel.value = valeur
  sel.listeners.filter(l => l[0] === 'change').forEach(l => l[1]())
  return sel
}

test('stockage local REFUSÉ : le choix vaut quand même pour cette session', async () => {
  // ⚠ Le handler mémorisait puis appelait `chargerAvis`, qui RELISAIT le
  // stockage : quand `setItem` jette, le choix était perdu en silence, la
  // requête partait sur l'ancienne période et le <select> y était remis en fin
  // de chargement. La prestataire voyait son choix disparaître sans un mot.
  const ok = p => ({ status: 200, body: { autorise: true, ratio: { ...RATIO_OK, periode: 'toujours' },
                                          ratioVue: { ...RATIO_VUE, periode: p }, periodeVue: p, avis: [] } })
  const { ctx, els, appels } = contexte({ stockageRefuse: true, reponses: [ok('toujours'), ok('15j')] })
  await ctx.chargerAvis()
  changerPeriode(els, '15j')
  await new Promise(r => setImmediate(r))
  assert.ok(appels[1] && appels[1].includes('periode=15j'), 'la requête doit porter le choix : ' + appels[1])
  assert.strictEqual(els.get('avis-periode').value, '15j', 'et le sélecteur ne doit pas revenir en arrière')
})

test('le sélecteur affiche la période que le SERVEUR dit avoir appliquée', async () => {
  // Pas celle qu'on croyait demander : c'est la première qui est sous ses yeux.
  const { ctx, els } = contexte({ reponses: [{ status: 200, body: {
    autorise: true, ratio: RATIO_OK, ratioVue: { ...RATIO_VUE, periode: '30j' }, periodeVue: '30j', avis: [] } }] })
  await ctx.chargerAvis('6mois')
  assert.strictEqual(els.get('avis-periode').value, '30j')
})

test('hors ligne, changer de période NE VIDE PAS l\'écran lisible', async () => {
  // Même garde que le réveil au premier plan, par une autre porte : le
  // chargement remplacerait la liste par « service indisponible ».
  const { ctx, get, els } = contexte({ enLigne: false, reponses: [{ status: 200, body: {
    autorise: true, ratio: RATIO_OK, ratioVue: RATIO_VUE, periodeVue: 'toujours', avis: [
      { id: '1', verdict: 'remarque', extrait: 'bouilloire sale', bien: 'C', bienNom: 'C', recuLe: '2026-08-01T00:00:00Z' }
    ] } }] })
  await ctx.chargerAvis()
  const avant = get('avis-liste').innerHTML
  const sel = changerPeriode(els, '15j')
  await new Promise(r => setImmediate(r))
  assert.strictEqual(get('avis-liste').innerHTML, avant, 'la liste doit rester lisible')
  assert.strictEqual(sel.value, 'toujours', 'et le sélecteur revenir sur ce qui est affiché')
})

test('deux changements rapprochés : la réponse en retard n\'écrase pas l\'écran', async () => {
  // Sans jeton de requête, la plus lente écrivait en dernier et le sélecteur
  // annonçait une période au-dessus d'un dossier calculé sur une autre.
  const lent = { status: 200, retard: 30, body: { autorise: true, ratio: RATIO_OK,
                                      ratioVue: { ...RATIO_VUE, periode: '15j' }, periodeVue: '15j', avis: [] } }
  const rapide = { status: 200, body: { autorise: true, ratio: RATIO_OK,
                                        ratioVue: { ...RATIO_VUE, periode: '6mois' }, periodeVue: '6mois', avis: [] } }
  const { ctx, get } = contexte({ reponses: [lent, rapide] })
  const p1 = ctx.chargerAvis('15j')
  const p2 = ctx.chargerAvis('6mois')
  await Promise.all([p1, p2])
  const bloc = get('avis-ratio').innerHTML
  assert.ok(/sur 6 mois/.test(bloc), 'seul le dernier chargement demandé écrit à l\'écran : ' + bloc)
  assert.ok(!/sur 15 jours/.test(bloc))
})

test('une période inconnue passée en argument retombe sur la mémoire locale', async () => {
  const { ctx, appels } = contexte({ stockage: { 'menages-avis-periode-v1': '30j' },
    reponses: [{ status: 200, body: { autorise: true, ratio: RATIO_OK, avis: [] } }] })
  await ctx.chargerAvis('trimestre')
  assert.ok(appels[0].includes('periode=30j'), appels[0])
})

// ─── L'extrait traduit (décision de Thierry du 11 novembre 2026) ────────────
// Spec : docs/specs/avis-v5/spec-traduction-avis.md §3.5.
test('LE TEST QUI COMPTE : l’extrait traduit s’affiche en français, l’original masqué, et la bascule les échange', async () => {
  const { JSDOM } = require('jsdom')
  const { ctx, get, clics } = contexte()
  ctx.renderAvis({ autorise: true, ratio: RATIO_OK, avis: [
    { id: '1', verdict: 'remarque', extrait: 'the kettle was dirty', extraitTraduit: 'la bouilloire était sale', extraitLangue: 'en', bien: 'C', bienNom: 'C' },
    { id: '2', verdict: 'positif', extrait: 'très propre', bien: 'C', bienNom: 'C' }
  ] })
  const dom = new JSDOM(`<!doctype html><body><div id="l">${get('avis-liste').innerHTML}</div></body>`)
  const d = dom.window.document
  const [traduite, francaise] = d.querySelectorAll('.avis-card')
  assert.strictEqual(traduite.querySelector('.avt-t').textContent, 'la bouilloire était sale')
  assert.strictEqual(traduite.querySelector('.avt-o').hidden, true)
  assert.strictEqual(traduite.querySelector('.avt-o').textContent, 'the kettle was dirty')
  assert.match(traduite.querySelector('.avis-trad').textContent, /^Traduit \(anglais\) · Voir l’original$/)
  assert.strictEqual(francaise.querySelector('.avis-trad'), null, 'rien de plus pour un extrait déjà en français')

  assert.ok(clics.length >= 1, 'la bascule est branchée sur le document')
  const bouton = traduite.querySelector('.avis-trad-bascule')
  const cliquer = () => clics.forEach(fn => fn({ target: bouton }))
  cliquer()
  assert.strictEqual(traduite.querySelector('.avt-t').hidden, true)
  assert.strictEqual(traduite.querySelector('.avt-o').hidden, false)
  assert.strictEqual(bouton.textContent, 'Voir la traduction')
  cliquer()
  assert.strictEqual(traduite.querySelector('.avt-t').hidden, false)
  assert.strictEqual(bouton.textContent, 'Voir l’original')
})

test('un extrait traduit hostile est ÉCHAPPÉ, comme l’original', async () => {
  const { ctx, get } = contexte()
  ctx.renderAvis({ autorise: true, ratio: RATIO_OK, avis: [
    { id: '1', verdict: 'remarque', extrait: 'x', extraitTraduit: '<img src=x onerror="alert(1)">', extraitLangue: '"><b>', bien: 'C', bienNom: 'C' }
  ] })
  const html = get('avis-liste').innerHTML
  assert.ok(!html.includes('<img'))
  assert.ok(!html.includes('<b>'))
  // La traduction EST rendue (echappee) : sans cela, le test passait contre le
  // code d'avant, qui ne la montrait pas du tout (revue du lot, constat 7).
  assert.ok(html.includes('&lt;img src=x onerror=&quot;alert(1)&quot;&gt;'))
})
