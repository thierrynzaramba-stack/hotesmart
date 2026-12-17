// tests/onboarding-heures.test.js
//
// Étape 2 des heures du logement, décision 9 de Thierry (2 décembre 2026) :
// l'étape « Vos biens » de l'inscription crée de VRAIS logements par le même
// `POST /api/channel-property` que /logements/nouveau. Le serveur exigeant
// désormais les deux heures, elle les demande aussi — vides, obligatoires —,
// sinon chaque inscription d'hôte sans Beds24 serait refusée en 400.
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

const racine = path.join(__dirname, '..')
const page = fs.readFileSync(path.join(racine, 'pages', 'onboarding.html'), 'utf8')
const moduleCreation = fs.readFileSync(path.join(racine, 'shared', 'logement-nouveau.js'), 'utf8')
const { normaliserHeure } = require('../lib/heures-logement')

// L'étape est une fermeture dans un gros script : on en extrait des morceaux et
// on les EXÉCUTE, plutôt que de chercher des motifs dans le texte.
function extraire (debut, apres = 0) {
  const i = page.indexOf(debut, apres)
  assert.ok(i !== -1, `introuvable : ${debut}`)
  let profondeur = 0
  for (let j = page.indexOf('{', i); j < page.length; j++) {
    if (page[j] === '{') profondeur++
    else if (page[j] === '}' && --profondeur === 0) return page.slice(i, j + 1)
  }
  throw new Error('accolade non refermée')
}

// La forme d'une heure vient du module de l'écran de création (constat 3 de la
// relecture du 2 décembre 2026 : une copie locale divergeait en silence).
function heureDuModulePartage () {
  const src = moduleCreation.replace(/^export \{[^}]*\}$/m, 'module.exports = { HEURE_RE }')
  const m = { exports: {} }
  // eslint-disable-next-line no-new-func
  new Function('module', 'exports', src)(m, m.exports)
  assert.ok(m.exports.HEURE_RE instanceof RegExp, 'le module partagé doit exporter HEURE_RE')
  return m.exports.HEURE_RE
}

function chargerValidation () {
  const src = [
    "const CURRENCIES = ['EUR', 'USD', 'GBP', 'CHF'];",
    extraire('function newBien()'),
    extraire('function validBien(b)'),
    'return { newBien, validBien };'
  ].join('\n')
  // eslint-disable-next-line no-new-func
  return new Function('HEURE_RE', src)(heureDuModulePartage())
}
const V = chargerValidation()

const complet = () => ({ ...V.newBien(), name: 'Studio', city: 'Toulouse', base_price: '80',
  checkin_time: '16:00', checkout_time: '11:00' })

test('la forme d une heure est IMPORTÉE du module de création, jamais recopiée', () => {
  assert.match(page, /import \{ HEURE_RE \} from '\/shared\/logement-nouveau\.js'/)
  assert.doesNotMatch(page, /const HEURE_RE\s*=/, 'aucune copie locale de la forme')
})

test('LE TEST QUI COMPTE : un bien neuf s ouvre SANS heure, et il ne peut pas partir ainsi', () => {
  const b = V.newBien()
  assert.equal(b.checkin_time, '', 'aucune heure proposée à l arrivée')
  assert.equal(b.checkout_time, '', 'aucune heure proposée au départ')
  assert.equal(V.validBien({ ...b, name: 'Studio', city: 'Toulouse', base_price: '80' }), false,
    'sans ses deux heures, le bouton reste désactivé')
})

test('les deux heures sont exigées, chacune, à la forme HH:MM', () => {
  assert.equal(V.validBien(complet()), true)
  for (const champ of ['checkin_time', 'checkout_time']) {
    for (const v of ['', '24:00', '16:60', '16h', '9:00']) {
      assert.equal(V.validBien({ ...complet(), [champ]: v }), false, `${champ}=${JSON.stringify(v)}`)
    }
  }
})

test('LE TEST QUI COMPTE : l écran n est jamais plus permissif que le serveur', () => {
  // Constat 2 de la relecture : le balayage ne contenait que des heures
  // valides, donc l'assertion était vraie par construction. Le jeu porte
  // désormais des formes que le serveur REFUSE ou RÉÉCRIT.
  const jeu = ['16:00', '00:00', '23:59', '24:00', '16:60', '9:00', '16:00:00', ' 16:00',
    '16:00 ', '16h', '16h30', '', '1600', 'midi', '-1:00', '16:0']
  let acceptes = 0
  for (const v of jeu) {
    for (const champ of ['checkin_time', 'checkout_time']) {
      if (V.validBien({ ...complet(), [champ]: v })) {
        acceptes++
        assert.equal(normaliserHeure(v), v, `${JSON.stringify(v)} accepté ici doit l être TEL QUEL au serveur`)
      }
    }
  }
  assert.ok(acceptes > 0, 'au moins une heure doit passer : sinon on ne mesure rien')
  assert.ok(acceptes < jeu.length * 2, 'et au moins une doit être refusée')
})

test('LE TEST QUI COMPTE : l arrivée va dans `checkin_time`, le départ dans `checkout_time`', () => {
  // Constat 1 de la relecture : inverser les deux associations ne rougissait
  // rien. On EXÉCUTE les gestionnaires de saisie de la page sur un double.
  const lignes = page.split('\n').filter(l => /querySelectorAll\('\.b-(in|out)'\)/.test(l))
  assert.equal(lignes.length, 2, 'un gestionnaire pour l arrivée, un pour le départ')
  const biens = [{ checkin_time: '', checkout_time: '' }]
  const champs = {}
  const c = {
    querySelectorAll (sel) {
      const el = { dataset: { idx: '0' }, value: '' }
      champs[sel] = el
      return [el]
    }
  }
  // eslint-disable-next-line no-new-func
  new Function('c', 'biens', 'refreshNext', lignes.join('\n'))(c, biens, () => {})
  champs['.b-in'].value = '16:00'; champs['.b-in'].oninput()
  champs['.b-out'].value = '11:00'; champs['.b-out'].oninput()
  assert.equal(biens[0].checkin_time, '16:00', 'la saisie d arrivée')
  assert.equal(biens[0].checkout_time, '11:00', 'la saisie de départ')

  // Et chaque champ porte bien son libellé et sa propre donnée au rendu.
  assert.match(page, /Heure d’arrivée<\/label>',\s*\n\s*'<input type="time" class="b-in"[^\n]*escAttr\(b\.checkin_time\)/)
  assert.match(page, /Heure de départ<\/label>',\s*\n\s*'<input type="time" class="b-out"[^\n]*escAttr\(b\.checkout_time\)/)
})

test('les deux champs sont rendus en `type="time"`, obligatoires', () => {
  for (const cls of ['b-in', 'b-out']) {
    assert.match(page, new RegExp(`<input type="time" class="${cls}"[^>]*required`), `${cls} : champ heure requis`)
  }
})

test('LE TEST QUI COMPTE : la création envoie les deux heures au serveur', () => {
  // Le POST de création, et pas un autre `JSON.stringify` de la page.
  const appel = page.search(/fetch\('\/api\/channel-property', \{\s*method: 'POST'/)
  assert.ok(appel !== -1, 'l appel de création est introuvable')
  const corps = extraire('body: JSON.stringify(', appel)
  assert.match(corps, /checkin_time: b\.checkin_time/)
  assert.match(corps, /checkout_time: b\.checkout_time/)
})
