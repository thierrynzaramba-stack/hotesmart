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

const page = fs.readFileSync(path.join(__dirname, '..', 'pages', 'onboarding.html'), 'utf8')

// L'étape est une fermeture dans un gros script : on en extrait la règle de
// validation et on l'EXÉCUTE, plutôt que de chercher des motifs dans le texte.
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

function chargerValidation () {
  const heure = page.match(/const HEURE_RE = (\/.+\/);/)
  assert.ok(heure, 'la forme d une heure doit être déclarée dans l étape')
  const src = [
    "const CURRENCIES = ['EUR', 'USD', 'GBP', 'CHF'];",
    `const HEURE_RE = ${heure[1]};`,
    extraire('function newBien()'),
    extraire('function validBien(b)'),
    'return { newBien, validBien };'
  ].join('\n')
  // eslint-disable-next-line no-new-func
  return new Function(src)()
}
const V = chargerValidation()

const complet = () => ({ ...V.newBien(), name: 'Studio', city: 'Toulouse', base_price: '80',
  checkin_time: '16:00', checkout_time: '11:00' })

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

test('l écran n est jamais plus permissif que le serveur', () => {
  const { normaliserHeure } = require('../lib/heures-logement')
  for (let h = 0; h < 24; h++) {
    for (const m of [0, 15, 59]) {
      const v = `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`
      if (V.validBien({ ...complet(), checkin_time: v })) {
        assert.equal(normaliserHeure(v), v, `${v} accepté ici doit l être, tel quel, au serveur`)
      }
    }
  }
})

test('les deux champs sont rendus en `type="time"`, obligatoires, liés à leur donnée', () => {
  for (const cls of ['b-in', 'b-out']) {
    assert.match(page, new RegExp(`<input type="time" class="${cls}"[^>]*required`), `${cls} : champ heure requis`)
    assert.match(page, new RegExp(`querySelectorAll\\('\\.${cls}'\\)`), `${cls} : la saisie doit être lue`)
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
