// tests/aide-reperes-fil-logements.test.js — LES REPÈRES D'AIDE DES ÉCRANS DU
// FIL LOGEMENTS : Prédiction de prix, Tarification dynamique, Le marché,
// Comparables, Prestataires (CLAUDE.md « AIDE HÔTESMART », décision de Thierry
// du 20 décembre 2026 ; spec docs/specs/spec-reperes-aide-fil-logements.md).
//
// ⚠ POURQUOI UN TEST ICI, ALORS QUE LE LOT AIDE EN APPORTE UN.
// `tests/aide-reperes.test.js` arrive avec le lot aide (branche
// `support-aide-lot1`), pas encore sur `main` ; d'ici là, « rien ne vérifie
// les repères » (CLAUDE.md). Et il garde PLUS que celui-là, mesuré à la revue
// du lot (constat 7) : chaque repère sur la page de SON écran, une clé
// seulement sur un élément répété, et une liste FERMÉE d'expressions de clé —
// le contrôle du lot aide accepte `data-aide-cle="${p.label}"` (le nom de la
// prestataire), celui-ci le refuse. Il reste donc après l'arrivée du lot aide.

const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

const racine = path.join(__dirname, '..')
const lire = rel => fs.readFileSync(path.join(racine, rel), 'utf8')

// Les pages de chaque écran. « Le marché » en a trois (`lib/aide/ecrans.js`,
// chemins) : le menu YieldFlow ouvre « Le marché global », pas
// `apps/yield/marche.html` (revue du lot, constat 6).
const ECRANS = {
  prix: ['apps/yield/prix.html'],
  yieldflow: ['apps/yield/index.html'],
  marche: ['apps/yield/marche.html', 'apps/yield/marche-global.html', 'apps/yield/marche-temperature.html'],
  comparables: ['apps/yield/comparables.html'],
  prestataires: ['apps/menages/prestataires.html']
}
// Les clés techniques que ces écrans posent, expression par expression : la
// date d'une nuit, le mois d'une tuile, le rang d'un niveau (1 à 5), et
// l'identifiant d'un logement, ou celui du lien d'un prestataire (la ligne de
// `public_tokens`, jamais son jeton). Rien d'autre.
const CLES_PERMISES = new Set(['${n.date}', '${ech(m.periode)}', '${i + 1}', '${p.id}'])
// `lien`, et non `prestataire` : sur Ménages, la clé `prestataire` porte
// l'identifiant du PROFIL (revue, constat 5) ; ici, c'est celui du lien.
const MORCEAUX_PERMIS = new Set(['date', 'mois', 'niveau', 'bien', 'lien'])

const catalogue = ecran => JSON.parse(lire(`shared/aide/reperes/${ecran}.json`))
// Le source sans ses commentaires HTML : un repère cité dans un commentaire
// n'est posé sur rien (revue, constat 7).
const sansCommentaires = source => source.replace(/<!--[\s\S]*?-->/g, '')
const poses = source => [...sansCommentaires(source).matchAll(/\sdata-aide="([^"]*)"/g)].map(m => m[1])

test('chaque repère du catalogue est posé, en toutes lettres, sur son écran — et chaque repère posé est au catalogue', () => {
  for (const [ecran, pages] of Object.entries(ECRANS)) {
    const c = catalogue(ecran)
    assert.equal(c.ecran, ecran)
    const ids = c.reperes.map(r => r.id)
    assert.equal(new Set(ids).size, ids.length, `${ecran} : un repère déclaré deux fois`)
    const surLEcran = new Set()
    for (const page of pages) {
      const surLaPage = poses(lire(page))
      for (const id of surLaPage) {
        assert.ok(ids.includes(id), `${page} : data-aide="${id}" absent du catalogue ${ecran}.json`)
        surLEcran.add(id)
      }
    }
    for (const id of ids) {
      assert.match(id, new RegExp(`^${ecran}\\.[a-z0-9]+(-[a-z0-9]+)*$`), `${id} : forme <ecran>.<element>`)
      assert.ok(surLEcran.has(id), `${id} n'est posé sur aucun élément de ${pages.join(', ')}`)
    }
  }
})

test('chaque repère a un libellé (ce que l\'aide dira à l\'hôte), et sa clé ne nomme que des identifiants techniques', () => {
  for (const ecran of Object.keys(ECRANS)) {
    for (const r of catalogue(ecran).reperes) {
      assert.ok(typeof r.libelle === 'string' && r.libelle.trim().length > 5, `${r.id} sans libellé`)
      if (r.cle !== undefined) for (const m of String(r.cle).split('|')) assert.ok(MORCEAUX_PERMIS.has(m), `${r.id} : clé « ${m} »`)
    }
  }
})

test('LE TEST QUI COMPTE : un élément répété porte une clé technique — date, mois, rang, identifiant — et rien d\'autre', () => {
  for (const [ecran, pages] of Object.entries(ECRANS)) for (const page of pages) {
    const source = sansCommentaires(lire(page))
    const parId = new Map(catalogue(ecran).reperes.map(r => [r.id, r]))
    // Chaque balise qui pose un repère : sa clé, si elle en a une.
    for (const m of source.matchAll(/data-aide="([^"]*)"(?:\s+data-aide-cle="([^"]*)")?/g)) {
      const [, id, cle] = m
      const r = parId.get(id)
      if (!r) continue // le premier test le dit
      if (r.cle) {
        assert.ok(cle !== undefined, `${page} : ${id} est répété (clé « ${r.cle} ») mais posé sans data-aide-cle`)
        assert.ok(CLES_PERMISES.has(cle), `${page} : ${id}, data-aide-cle="${cle}" — une clé technique seulement`)
      } else {
        assert.equal(cle, undefined, `${page} : ${id} n'est pas répété, il ne porte pas de clé`)
      }
    }
    // Aucune clé posée à l'écart de son repère.
    const cles = (source.match(/data-aide-cle=/g) || []).length
    const accolees = (source.match(/data-aide="[^"]*"\s+data-aide-cle=/g) || []).length
    assert.equal(cles, accolees, `${page} : une data-aide-cle n'est pas posée juste après son data-aide`)
  }
})

test('le guide ne renvoie qu\'à des repères qui existent', () => {
  const ids = new Set(Object.keys(ECRANS).flatMap(e => catalogue(e).reperes.map(r => r.id)))
  const renvois = [...lire('pages/guide.html').matchAll(/\sdata-repere="((?:prix|yieldflow|marche|comparables|prestataires)\.[^"]*)"/g)].map(m => m[1])
  assert.ok(renvois.length >= 5, 'les renvois du guide vers ces écrans')
  for (const r of renvois) assert.ok(ids.has(r), `pages/guide.html : data-repere="${r}" absent des catalogues`)
})
