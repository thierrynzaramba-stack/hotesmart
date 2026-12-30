// tests/aide-reperes-menages.test.js
// Les repères de l'aide HôteSmart sur les écrans du fil ménages (CLAUDE.md,
// « AIDE HÔTESMART » ; spec-avis-proprete-etoiles.md §10). Le test général
// (tests/aide-reperes.test.js) arrive avec le lot aide : d'ici là, celui-ci
// tient la cohérence des deux catalogues que ce fil a posés.

const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

const lire = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8')
const catalogue = ecran => JSON.parse(lire(`shared/aide/reperes/${ecran}.json`))
const GUIDE = lire('pages/guide.html')

// L'écran et le ou les fichiers qui le rendent.
const ECRANS = {
  menages: ['pages/menages.html'],
  avis: ['core/avis/cartes.js']
}

for (const [ecran, sources] of Object.entries(ECRANS)) {
  const src = sources.map(lire).join('\n')
  const cat = catalogue(ecran)

  test(`${ecran} : le catalogue est bien formé, sans doublon, à l'espace de son écran`, () => {
    assert.strictEqual(cat.ecran, ecran)
    const ids = cat.reperes.map(r => r.id)
    assert.strictEqual(new Set(ids).size, ids.length, 'doublon')
    for (const r of cat.reperes) {
      assert.match(r.id, new RegExp(`^${ecran}\\.[a-z0-9]+(-[a-z0-9]+)*$`), r.id)
      assert.ok(typeof r.libelle === 'string' && r.libelle.trim().length > 5, `${r.id} : libellé`)
    }
  })

  test(`${ecran} : chaque repère du catalogue est posé dans le source, et chaque data-aide du source est au catalogue`, () => {
    const poses = new Set([...src.matchAll(/data-aide="([a-z0-9.-]+)"/g)].map(m => m[1]))
    const ids = new Set(cat.reperes.map(r => r.id))
    for (const id of ids) assert.ok(poses.has(id), `${id} absent du source`)
    for (const id of poses) assert.ok(ids.has(id), `${id} posé mais absent du catalogue`)
  })

  test(`${ecran} : les étapes du guide ne citent que des repères du catalogue`, () => {
    const ids = new Set(cat.reperes.map(r => r.id))
    const cites = [...GUIDE.matchAll(new RegExp(`data-repere="(${ecran}\\.[a-z0-9-]+)"`, 'g'))].map(m => m[1])
    assert.ok(cites.length > 0, 'le guide cite ses repères')
    for (const c of cites) assert.ok(ids.has(c), `guide : ${c} hors catalogue`)
  })
}

test('menages : chaque repère est cité par au moins une étape du guide', () => {
  const cites = new Set([...GUIDE.matchAll(/data-repere="(menages\.[a-z0-9-]+)"/g)].map(m => m[1]))
  for (const r of catalogue('menages').reperes) assert.ok(cites.has(r.id), `${r.id} sans étape du guide`)
})

test('une clé de repère est TECHNIQUE : jamais un nom, un téléphone, un montant ni un code', () => {
  // Les expressions posées en `data-aide-cle` : chacune doit lire un champ
  // technique (bien, date, identifiant, jour, onglet, champ, période, mois).
  const AUTORISEES = new Set([
    '${esc(bien.id)}|${esc(iso)}', '${esc(p.id)}', '${esc(b.id)}', '${esc(b.id)}|${j.n}',
    '${o}', '${cle}', '${v}', '${ECHAPPER(a.id)}', '1', '3', '6', '12',
    '${esc(String(l.bienId))}|${esc(String(l.date))}',
    // Le bloc d'une fiche ménage : une valeur de la liste FIXE
    // RUBRIQUES_FICHE (acces, deroule, equipements, mise_en_place).
    '${rub}'
  ])
  for (const f of ['pages/menages.html', 'core/avis/cartes.js']) {
    for (const m of lire(f).matchAll(/data-aide-cle="([^"]*)"/g)) {
      assert.ok(AUTORISEES.has(m[1]), `${f} : clé « ${m[1]} »`)
    }
  }
  // La liste « À traiter » passe par `cleAide` : bien et jour, rien d'autre.
  const corps = lire('pages/menages.html').match(/function cleAide \(l\) \{([\s\S]*?)\n\}/)[1]
  assert.match(corps, /data-aide-cle="\$\{esc\(String\(l\.bienId\)\)\}\|\$\{esc\(String\(l\.date\)\)\}"/)
  for (const interdit of ['tel', 'nom', 'prenom', 'montant', 'code', 'email']) {
    assert.ok(!new RegExp(`l\\.${interdit}\\b`).test(corps), interdit)
  }
})

test('l\'app de la prestataire ne porte aucun repère : l\'aide sert l\'hôte', () => {
  assert.ok(!/data-aide=/.test(lire('apps/menages/public.html')))
})
