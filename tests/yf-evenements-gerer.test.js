// tests/yf-evenements-gerer.test.js — sous-lot 4d, étape 1 : gérer les
// événements DANS la page « Ce qui fait bouger vos prix »
// (docs/specs/spec-yf-ecran-evenements.md §19).
//
// Ajouter (panneau « Nouvel événement »), ne plus appliquer / appliquer à
// nouveau une date commerciale, supprimer un événement déclaré. Le serveur
// existe déjà (`POST`, `PATCH { segment, actif }`, `DELETE` de
// `/api/yield-evenements`, gardés en `reglages: write`) : ce fichier garde ce
// que la PAGE en fait — le corps envoyé, le logement, la confirmation, le
// brouillon qui survit à un refus, et la relecture après chaque écriture.

process.env.SUPABASE_URL = process.env.SUPABASE_URL || 'http://localhost:54321'
process.env.SUPABASE_SERVICE_KEY = process.env.SUPABASE_SERVICE_KEY || 'test-key'

const test = require('node:test')
const assert = require('node:assert/strict')
const path = require('node:path')
const { reponseEcran, monter } = require('./outils/banc-evenements')

const rendu = () => import(path.join(__dirname, '..', 'shared/yield-evenements-rendu.js'))

// Les gestes sur la page, comme les ferait l'hôte.
const ajouter = (b) => b.$('[data-bind="ajouter"]')
const champ = (b, nom) => b.$(`[data-nouvel-champ="${nom}"]`)
function taper (b, nom, valeur) {
  const el = champ(b, nom)
  el.value = valeur
  el.dispatchEvent(new b.w.Event('input', { bubbles: true }))
}
function cocher (b, nom, valeur = null) {
  const el = valeur == null ? champ(b, nom) : b.$$(`[data-nouvel-champ="${nom}"]`).find(x => x.value === valeur)
  el.checked = true
  el.dispatchEvent(new b.w.Event('change', { bubbles: true }))
}
const entete = (b, cle) => b.$$('[data-ouvrir]').find(x => x.dataset.ouvrir.startsWith(cle + '|') && !x.closest('[data-bind="frise"]'))
const carte = (b, cle) => b.$$('[data-ev]').find(x => x.dataset.ev.startsWith(cle + '|'))
const pied = (b, quoi) => b.$(`[data-pied="${quoi}"]`)
const ecritures = (b) => b.journal.fetch.filter(f => f.url.split('?')[0] === '/api/yield-evenements')
const lectures = (b) => b.journal.fetch.filter(f => f.url.startsWith('/api/ecran/evenements') && f.methode === 'GET')

// Une réponse d'écran avec un événement de plus, déclaré par l'hôte.
function avecEvenement (d, e) {
  return { ...d, evenements: [...d.evenements, e].sort((a, x) => a.debut.localeCompare(x.debut) || a.cle.localeCompare(x.cle)) }
}
const JAZZ = {
  cle: 'evenement:festival_de_jazz', type: 'evenement', famille: 'mien', nom: 'Festival de jazz',
  origine: 'declare', droits: { supprimable: true, desactivable: false, ajustable: true }, id: 'ev-jazz', actif: true,
  debut: '2027-07-02', fin: '2027-07-04', nuits: ['2027-07-02', '2027-07-03', '2027-07-04'], date_fixe: false,
  complete: true, largeur: { avant: null, apres: null }, reglage_d_avant: null, positions: [], week_ends: [], annee: 2027, annees: []
}

test('LE TEST QUI COMPTE : ajouter un événement — le corps envoyé, le logement affiché, puis l’écran relu et l’événement ouvert', async () => {
  const d = await reponseEcran()
  let lu = 0
  const b = await monter({
    ecran: async () => (++lu === 1 ? d : avecEvenement(d, JAZZ)),
    ecriture: async (methode, corps) => {
      assert.equal(methode, 'POST')
      return { status: 201, corps: { evenement: { id: 'ev-jazz', nom: corps.nom, date_debut: corps.debut, date_fin: corps.fin } } }
    }
  })
  assert.equal(champ(b, 'nom'), null, 'le panneau est fermé au départ')
  await b.cliquer(ajouter(b))
  assert.equal(ajouter(b).getAttribute('aria-expanded'), 'true')
  assert.equal(b.d.activeElement, champ(b, 'nom'), 'le focus va au nom')
  taper(b, 'nom', '  Festival de jazz  ')
  taper(b, 'debut', '2027-07-02')
  taper(b, 'fin', '2027-07-04')
  assert.equal(b.$('[data-nouvel-sorte]').hidden, true, 'la sorte de dates ne paraît que si l’événement revient')
  cocher(b, 'recurrent')
  assert.equal(b.$('[data-nouvel-sorte]').hidden, false)
  cocher(b, 'sorte', 'variable')
  await b.cliquer(b.$('[data-nouvel-creer]'))
  await b.attendre(6)

  const e = ecritures(b)
  assert.equal(e.length, 1, 'un seul envoi')
  assert.deepEqual(e[0].corps, { bien: d.bien, nom: 'Festival de jazz', debut: '2027-07-02', fin: '2027-07-04', recurrence: 'annuelle_ajustable' },
    'le logement AFFICHÉ, le nom sans espaces autour, la récurrence du writer — ni compte, ni « ressemble à » (décision 6)')
  assert.equal(lectures(b).length, 2, 'l’écran est relu au serveur après l’écriture')
  assert.equal(champ(b, 'nom'), null, 'le panneau se ferme après un ajout réussi')
  assert.equal(entete(b, JAZZ.cle).getAttribute('aria-expanded'), 'true', 'l’événement créé s’ouvre')
  assert.match(carte(b, JAZZ.cle).textContent, /« Festival de jazz » est ajouté\./)
})

test('l’interrupteur et la sorte de dates donnent les trois récurrences du writer (décision 3)', async () => {
  const r = await rendu()
  assert.equal(r.recurrenceDuBrouillon({ recurrent: false, sorte: 'variable' }), 'ponctuelle', 'désactivé : une seule fois, quelle que soit la sorte')
  assert.equal(r.recurrenceDuBrouillon({ recurrent: true, sorte: 'fixe' }), 'annuelle_fixe')
  assert.equal(r.recurrenceDuBrouillon({ recurrent: true, sorte: 'variable' }), 'annuelle_ajustable')
  // Et ce sont bien les valeurs que le writer accepte (contrainte CHECK).
  const { RECURRENCES } = require('../lib/yield/evenements')
  for (const b of [{ recurrent: false }, { recurrent: true, sorte: 'fixe' }, { recurrent: true, sorte: 'variable' }]) {
    assert.ok(Object.values(RECURRENCES).includes(r.recurrenceDuBrouillon(b)))
  }
})

test('LE TEST QUI COMPTE : un refus du serveur garde tout ce que l’hôte a tapé', async () => {
  const d = await reponseEcran()
  const b = await monter({
    ecran: async () => d,
    ecriture: async () => ({ status: 400, corps: { error: 'evenement_en_double', detail: 'doublon' } })
  })
  await b.cliquer(ajouter(b))
  taper(b, 'nom', 'Salon du chocolat')
  taper(b, 'debut', '2027-03-19')
  taper(b, 'fin', '2027-03-21')
  cocher(b, 'recurrent')
  await b.cliquer(b.$('[data-nouvel-creer]'))
  await b.attendre(4)
  assert.match(b.$('[role="alert"]').textContent, /Cet événement existe déjà à ces dates\./)
  assert.equal(champ(b, 'nom').value, 'Salon du chocolat', 'le nom est toujours là')
  assert.equal(champ(b, 'debut').value, '2027-03-19')
  assert.equal(champ(b, 'fin').value, '2027-03-21')
  assert.equal(champ(b, 'recurrent').checked, true, 'l’interrupteur aussi')
  assert.equal(lectures(b).length, 1, 'rien d’écrit, rien à relire')
})

test('sans nom ou sans dates, rien ne part ; un 403 se dit sans rien perdre', async () => {
  const d = await reponseEcran()
  const b = await monter({ ecran: async () => d, ecriture: async () => ({ status: 403, corps: { error: 'Droit requis' } }) })
  await b.cliquer(ajouter(b))
  await b.cliquer(b.$('[data-nouvel-creer]'))
  assert.match(b.$('[role="alert"]').textContent, /Donnez un nom à l’événement\./)
  taper(b, 'nom', 'Festival')
  await b.cliquer(b.$('[data-nouvel-creer]'))
  assert.match(b.$('[role="alert"]').textContent, /Choisissez la première et la dernière nuit\./)
  taper(b, 'debut', '2027-07-04')
  taper(b, 'fin', '2027-07-02')
  await b.cliquer(b.$('[data-nouvel-creer]'))
  assert.match(b.$('[role="alert"]').textContent, /La dernière nuit est avant la première\./)
  assert.equal(ecritures(b).length, 0, 'aucun envoi tant que la saisie est incomplète')
  taper(b, 'fin', '2027-07-05')
  await b.cliquer(b.$('[data-nouvel-creer]'))
  await b.attendre(4)
  assert.equal(ecritures(b).length, 1)
  assert.match(b.$('[role="alert"]').textContent, /pas le droit/)
  assert.equal(champ(b, 'nom').value, 'Festival')
})

test('un double clic sur « Créer » n’envoie qu’une fois', async () => {
  const d = await reponseEcran()
  let liberer
  const attente = new Promise(r => { liberer = r })
  const b = await monter({
    ecran: async () => d,
    ecriture: async () => { await attente; return { status: 201, corps: { evenement: { id: 'ev-x' } } } }
  })
  await b.cliquer(ajouter(b))
  taper(b, 'nom', 'Festival')
  taper(b, 'debut', '2027-07-02')
  taper(b, 'fin', '2027-07-04')
  const creer = b.$('[data-nouvel-creer]')
  await b.cliquer(creer)
  await b.cliquer(b.$('[data-nouvel-creer]') || creer)
  liberer()
  await b.attendre(6)
  assert.equal(ecritures(b).length, 1)
})

test('« Annuler » ferme le panneau et oublie le brouillon ; la longueur du nom vient du serveur', async () => {
  const d = await reponseEcran()
  const b = await monter({ ecran: async () => ({ ...d, limites: { nom_max: 42, duree_max_jours: 200 } }) })
  await b.cliquer(ajouter(b))
  assert.equal(champ(b, 'nom').getAttribute('maxlength'), '42', 'la limite du writer, rendue par l’écran')
  taper(b, 'nom', 'Brouillon')
  await b.cliquer(b.$('[data-nouvel-annuler]'))
  assert.equal(champ(b, 'nom'), null)
  assert.equal(b.d.activeElement, ajouter(b), 'le focus revient au bouton')
  await b.cliquer(ajouter(b))
  assert.equal(champ(b, 'nom').value, '', 'un brouillon annulé ne revient pas')
})

test('LE TEST QUI COMPTE : une date commerciale se coupe après confirmation — le segment, le logement, puis l’écran relu', async () => {
  const d = await reponseEcran()
  const CLE = 'commercial:saint_valentin'
  let lu = 0
  const b = await monter({
    ecran: async () => (++lu === 1 ? d : { ...d, evenements: d.evenements.map(e => (e.cle === CLE ? { ...e, actif: false } : e)) }),
    ecriture: async () => ({ status: 200, corps: { reglage: { actif: false } } })
  })
  await b.cliquer(entete(b, CLE))
  assert.ok(pied(b, 'couper'), '« Ne pas appliquer à ce logement » paraît')
  assert.equal(pied(b, 'supprimer'), null, 'une date commerciale ne se supprime pas (DROITS)')
  await b.cliquer(pied(b, 'couper'))
  assert.equal(ecritures(b).length, 0, 'rien ne part avant la confirmation')
  assert.match(carte(b, CLE).textContent, /ne s’appliquera plus à ce logement/)
  assert.equal(b.d.activeElement, b.$('[data-pied-confirmer]'))
  await b.cliquer(b.$('[data-pied-confirmer]'))
  await b.attendre(6)
  const e = ecritures(b)
  assert.equal(e.length, 1)
  assert.equal(e[0].methode, 'PATCH')
  assert.deepEqual(e[0].corps, { bien: d.bien, segment: CLE, actif: false })
  assert.equal(lectures(b).length, 2, 'relu au serveur')
  assert.match(carte(b, CLE).textContent, /« Saint-Valentin » ne s’applique plus à ce logement\./)
  assert.ok(pied(b, 'reprendre'), 'et elle se reprend au même endroit')
})

test('une date coupée se reprend sans confirmation (rien n’est retiré)', async () => {
  const d0 = await reponseEcran()
  const CLE = 'commercial:saint_valentin'
  const d = { ...d0, evenements: d0.evenements.map(e => (e.cle === CLE ? { ...e, actif: false } : e)) }
  const b = await monter({ ecran: async () => d, ecriture: async () => ({ status: 200, corps: {} }) })
  await b.cliquer(entete(b, CLE))
  assert.equal(pied(b, 'couper'), null)
  await b.cliquer(pied(b, 'reprendre'))
  await b.attendre(4)
  const e = ecritures(b)
  assert.equal(e.length, 1)
  assert.deepEqual(e[0].corps, { bien: d.bien, segment: CLE, actif: true })
})

test('LE TEST QUI COMPTE : un événement déclaré se supprime après confirmation — l’identifiant, le logement, puis l’annonce', async () => {
  const d = await reponseEcran()
  const CLE = 'evenement:salon_du_chocolat'
  let lu = 0
  const b = await monter({
    ecran: async () => (++lu === 1 ? d : { ...d, evenements: d.evenements.filter(e => e.cle !== CLE) }),
    ecriture: async () => ({ status: 200, corps: { supprimees: 1 } })
  })
  await b.cliquer(entete(b, CLE))
  assert.ok(pied(b, 'supprimer'))
  assert.equal(pied(b, 'couper'), null, 'un événement déclaré se supprime, il ne se coupe pas (DROITS)')
  await b.cliquer(pied(b, 'supprimer'))
  assert.match(carte(b, CLE).textContent, /Supprimer « Salon du chocolat » \?/)
  assert.equal(ecritures(b).length, 0)
  await b.cliquer(b.$('[data-pied-confirmer]'))
  await b.attendre(6)
  const e = ecritures(b)
  assert.equal(e.length, 1)
  assert.equal(e[0].methode, 'DELETE')
  const u = new URL(e[0].url, 'https://hs.test')
  assert.equal(u.searchParams.get('id'), 'ev-salon')
  assert.equal(u.searchParams.get('bien'), d.bien)
  assert.deepEqual(e[0].corps, { bien: d.bien, id: 'ev-salon' })
  assert.equal(lectures(b).length, 2)
  assert.equal(carte(b, CLE), undefined, 'il sort de la liste')
  assert.equal(b.$('[data-bind="annonce"]').hidden, false)
  assert.match(b.$('[data-bind="annonce"]').textContent, /« Salon du chocolat » est supprimé\./)
})

test('annuler une confirmation n’écrit rien ; un refus de suppression se dit dans la carte, qui reste ouverte', async () => {
  const d = await reponseEcran()
  const CLE = 'evenement:salon_du_chocolat'
  const b = await monter({ ecran: async () => d, ecriture: async () => ({ status: 403, corps: { error: 'Droit requis' } }) })
  await b.cliquer(entete(b, CLE))
  await b.cliquer(pied(b, 'supprimer'))
  await b.cliquer(b.$('[data-pied-annuler]'))
  assert.equal(ecritures(b).length, 0)
  assert.equal(b.d.activeElement, pied(b, 'supprimer'), 'le focus revient au geste')
  await b.cliquer(pied(b, 'supprimer'))
  await b.cliquer(b.$('[data-pied-confirmer]'))
  await b.attendre(4)
  assert.equal(ecritures(b).length, 1)
  assert.equal(entete(b, CLE).getAttribute('aria-expanded'), 'true')
  assert.match(carte(b, CLE).textContent, /pas le droit/)
  assert.equal(lectures(b).length, 1, 'rien n’a changé, rien à relire')
})

test('un événement officiel n’a aucun geste au pied ; sans droit d’écriture, ni bouton ni gestes', async () => {
  const d = await reponseEcran()
  const b = await monter({ ecran: async () => d })
  await b.cliquer(entete(b, 'ferie:noel'))
  assert.equal(b.$('[data-pied]'), null, 'ni coupé, ni supprimé (DROITS)')
  const lecteur = await monter({ ecran: async () => ({ ...d, droits_ecriture: false }) })
  assert.equal(ajouter(lecteur).hidden, true)
  await lecteur.cliquer(entete(lecteur, 'commercial:saint_valentin'))
  await lecteur.cliquer(entete(lecteur, 'evenement:salon_du_chocolat'))
  assert.equal(lecteur.$('[data-pied]'), null, 'masqué — et le serveur refuse de toute façon (403)')
})

test('un écran peint depuis le cache n’offre aucun geste tant que le serveur n’a pas répondu', async () => {
  const d = await reponseEcran()
  const r = await rendu()
  // On regarde l'écran AU MOMENT de l'appel au serveur : il est alors peint
  // depuis le cache (la frise et la liste y sont), sans réponse fraîche.
  let vu = null
  const b = await monter({
    cache: r.pourLeCache(d),
    ecran: async (url, w) => {
      vu = { bouton: w.document.querySelector('[data-bind="ajouter"]').hidden, liste: !!w.document.querySelector('[data-ouvrir]') }
      return d
    }
  })
  assert.equal(vu.liste, true, 'le cache a bien peint la liste')
  assert.equal(vu.bouton, true, 'mais pas le bouton : rien ne s’ajoute sur un écran du cache')
  assert.equal(ajouter(b).hidden, false, 'il paraît avec la réponse du serveur')
})

test('l’écran rend les limites de saisie du writer, sans les recopier', async () => {
  const d = await reponseEcran()
  const { NOM_MAX, DUREE_MAX_JOURS } = require('../lib/yield/evenements')
  assert.deepEqual(d.limites, { nom_max: NOM_MAX, duree_max_jours: DUREE_MAX_JOURS })
})
