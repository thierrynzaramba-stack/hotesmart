// tests/aide-reperes.test.js — LA COHÉRENCE DES REPÈRES D'AIDE.
// Règle : CLAUDE.md « AIDE HÔTESMART » (décision de Thierry du 20 décembre
// 2026). Spec : docs/specs/spec-aide-hotesmart.md §10. Règles :
// lib/aide/reperes.js.
//
// ⚠ CE QUE CES TESTS GARDENT :
//  1. chaque repère d'un catalogue est posé sur un élément de son écran, et
//     chaque `data-aide` posé est au catalogue — le moteur ne surlignera jamais
//     un élément qu'il ne connaît pas, ni un libellé sans élément ;
//  2. `data-aide-cle` ne porte qu'une clé TECHNIQUE : jamais un nom, un
//     montant, un code d'accès ni une clé de connexion ;
//  3. l'espace `data-aide-*` est réservé : la collision du 20 décembre 2026
//     (le TEXTE des infobulles de pages/settings.html dans `data-aide`) ne peut
//     pas revenir ;
//  4. chaque section du guide dit de quels écrans elle parle (`data-ecrans`) :
//     c'est ce qui permet à l'aide de n'envoyer au modèle que les sections
//     utiles.

const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { verifier } = require('../lib/aide/reperes')
const { lireSections } = require('../lib/aide/guide')

const racine = path.join(__dirname, '..')
const DOSSIERS = ['pages', 'apps', 'shared', 'components', 'core']

function fichiers (dossier) {
  const out = []
  const abs = path.join(racine, dossier)
  if (!fs.existsSync(abs)) return out
  for (const e of fs.readdirSync(abs, { withFileTypes: true })) {
    const rel = path.join(dossier, e.name)
    if (e.isDirectory()) { if (e.name !== 'node_modules') out.push(...fichiers(rel)) } else out.push(rel)
  }
  return out
}

function depot () {
  const tous = DOSSIERS.flatMap(fichiers).concat('index.html')
  const sources = tous.filter(f => /\.(html|js)$/.test(f))
    .map(f => ({ fichier: f, texte: fs.readFileSync(path.join(racine, f), 'utf8') }))
  const catalogues = tous.filter(f => f.startsWith(path.join('shared', 'aide', 'reperes')) && f.endsWith('.json'))
    .map(f => ({ fichier: f, texte: fs.readFileSync(path.join(racine, f), 'utf8') }))
  const guide = fs.readFileSync(path.join(racine, 'pages/guide.html'), 'utf8')
  return { sources, catalogues, guide, sections: lireSections(guide) }
}

test('LE DÉPÔT : catalogues, repères posés et guide sont cohérents', () => {
  const d = depot()
  assert.ok(d.sources.length > 100, 'le balayage voit bien le front')
  assert.deepEqual(verifier(d), [])
})

test('le guide : chaque section porte data-ecrans (36 sections au 20 décembre 2026, au moins)', () => {
  const { sections } = depot()
  assert.ok(sections.length >= 36)
  for (const s of sections) assert.ok(s.ecrans.length, `${s.id} sans data-ecrans`)
})

test('la collision du 20 décembre 2026 est soldée : les infobulles de Réglages lisent data-infobulle', () => {
  const html = fs.readFileSync(path.join(racine, 'pages/settings.html'), 'utf8')
  assert.ok(/content:\s*attr\(data-infobulle\)/.test(html), 'la feuille lit data-infobulle')
  assert.equal((html.match(/data-infobulle="\$\{/g) || []).length, 2, 'les deux infobulles posent data-infobulle')
  assert.ok(!/data-aide/.test(html), 'plus aucun data-aide dans Réglages')
  // ⚠ SANS VALEUR seulement : la fiche porte depuis le 21 décembre 2026 un vrai
  // repère, `logement.relier` (spec-accueil-nouvel-hote.md).
  const fiche = fs.readFileSync(path.join(racine, 'shared/logement-fiche.js'), 'utf8')
  assert.ok(!/data-aide(?!(-cle)?=")/.test(fiche), 'le data-aide sans valeur de la fiche logement est retiré')
})

// ─── Les règles, une par une, sur des fixtures ──────────────────────────────

const CAT = (reperes, ecran = 'calendrier') => ({ fichier: `shared/aide/reperes/${ecran}.json`, texte: JSON.stringify({ ecran, reperes }) })
const SRC = (texte, fichier = 'pages/calendrier.html') => ({ fichier, texte })
const SECTION = { id: 'x', titre: 'X', ecrans: ['calendrier'], texte: '' }

test('règles : un repère cohérent passe', () => {
  const p = verifier({
    catalogues: [CAT([{ id: 'calendrier.case-jour', libelle: 'la case d’un jour', cle: 'bien|date' }])],
    sources: [SRC('<div class="c" data-aide="calendrier.case-jour" data-aide-cle="${b.ref}|${jour}">')],
    guide: '<li data-repere="calendrier.case-jour">Touchez la case</li>',
    sections: [SECTION]
  })
  assert.deepEqual(p, [])
})

test('règles : chaque défaut est nommé', () => {
  const cas = [
    [{ catalogues: [CAT([{ id: 'calendrier.a', libelle: 'a' }])], sources: [] }, /posé sur aucun élément/],
    [{ catalogues: [], sources: [SRC('<b data-aide="calendrier.a">')] }, /absent des catalogues/],
    [{ catalogues: [CAT([{ id: 'calendrier.a', libelle: 'a' }])], sources: [SRC('<b data-aide="${id}">'), SRC('<b data-aide="calendrier.a">')] }, /en toutes lettres/],
    [{ catalogues: [CAT([{ id: 'menages.a', libelle: 'a' }])], sources: [] }, /forme attendue "calendrier\.<element>"/],
    [{ catalogues: [CAT([{ id: 'calendrier.a', libelle: '' }])], sources: [SRC('<b data-aide="calendrier.a">')] }, /sans libellé/],
    [{ catalogues: [CAT([{ id: 'calendrier.a', libelle: 'a', cle: 'bien|voyageur' }])], sources: [SRC('<b data-aide="calendrier.a">')] }, /clé "bien\|voyageur"/],
    [{ catalogues: [CAT([{ id: 'calendrier.a', libelle: 'a' }])], sources: [SRC('<b data-aide="calendrier.a" data-aide-cle="${r.guestName}">')] }, /clé TECHNIQUE/],
    [{ catalogues: [CAT([{ id: 'calendrier.a', libelle: 'a' }])], sources: [SRC('<b data-aide="calendrier.a" data-aide-cle="${montant}">')] }, /clé TECHNIQUE/],
    [{ catalogues: [], sources: [SRC('<b data-aide-cle="209413">')] }, /sans data-aide sur la même balise/],
    // La collision du 20 décembre 2026, telle qu'elle était dans Réglages.
    [{ catalogues: [], sources: [SRC('<span class="info" title="${esc(aide)}" data-aide="${esc(aide)}">', 'pages/settings.html')] }, /en toutes lettres/],
    [{ catalogues: [], sources: [SRC('<p class="fic-aide caption" data-aide>', 'shared/logement-fiche.js')] }, /data-aide sans valeur/],
    [{ catalogues: [], sources: [SRC('<button data-aide-ouvrir>')] }, /réservé aux repères/],
    [{ catalogues: [{ fichier: 'shared/aide/reperes/calendrier.json', texte: '{"ecran":"menages","reperes":[]}' }] }, /doit valoir "calendrier"/],
    [{ catalogues: [CAT([], 'inconnu')] }, /inconnu de lib\/aide\/ecrans\.js/],
    [{ catalogues: [{ fichier: 'shared/aide/reperes/calendrier.json', texte: '{' }] }, /JSON illisible/],
    [{ guide: '<li data-repere="calendrier.zzz">' }, /data-repere="calendrier\.zzz" absent/],
    [{ sections: [{ id: 's', titre: 'S', ecrans: [], texte: '' }] }, /section "s"/],
    [{ sections: [{ id: 's', titre: 'S', ecrans: ['planete'], texte: '' }] }, /section "s"/]
  ]
  for (const [entree, attendu] of cas) {
    const p = verifier({ catalogues: [], sources: [], guide: '', sections: [], ...entree })
    assert.ok(p.some(x => attendu.test(x)), `${attendu} attendu dans ${JSON.stringify(p)}`)
  }
})

test('règles : un même repère déclaré dans deux catalogues est refusé', () => {
  const p = verifier({
    catalogues: [CAT([{ id: 'calendrier.a', libelle: 'a' }]), { fichier: 'shared/aide/reperes/calendrier.json', texte: JSON.stringify({ ecran: 'calendrier', reperes: [{ id: 'calendrier.a', libelle: 'b' }] }) }],
    sources: [SRC('<b data-aide="calendrier.a">')]
  })
  assert.ok(p.some(x => /déjà déclaré/.test(x)))
})

// ─── Mesuré le 20 décembre 2026 sur l'arbre fusionné avec staging 2eb6d22f ──
// Le catalogue Ménages (un autre fil) rougissait ce contrôle pour deux défauts
// du contrôle, pas du catalogue.

test('une fonction fléchée dans un attribut ne coupe plus la balise : le repère posé après est vu', () => {
  // La forme exacte de pages/menages.html (case d'un ménage).
  const source = '<button type="button" class="men-case" title="${esc(titres)}"\n' +
    '  data-fiche="${esc(ms.map(x => x.bookingId).join(\'~\'))}" data-fiche-bien="${esc(bien.id)}"\n' +
    '  data-aide="calendrier.a" data-aide-cle="${esc(bien.id)}|${esc(iso)}">'
  const p = verifier({ catalogues: [CAT([{ id: 'calendrier.a', libelle: 'a', cle: 'bien|date' }])], sources: [SRC(source)] })
  assert.deepEqual(p, [])
})

test('une fonction fléchée dans un attribut ne masque pas une clé interdite posée après elle', () => {
  const source = '<b data-x="${l.map(x => x.id)}" data-aide="calendrier.a" data-aide-cle="${r.guestName}">'
  const p = verifier({ catalogues: [CAT([{ id: 'calendrier.a', libelle: 'a' }])], sources: [SRC(source)] })
  assert.ok(p.some(x => /clé TECHNIQUE/.test(x)), JSON.stringify(p))
})

test('la clé du catalogue : tout identifiant technique passe, une donnée personnelle non', () => {
  const avec = cle => verifier({ catalogues: [CAT([{ id: 'calendrier.a', libelle: 'a', cle }])], sources: [SRC('<b data-aide="calendrier.a">')] })
  for (const cle of ['onglet', 'bien|jour', 'champ', 'periode', 'bien|date', 'prestataire', 'fiche-bien|date']) {
    assert.deepEqual(avec(cle), [], cle)
  }
  for (const cle of ['bien|voyageur', 'nom', 'telephone', 'montant', 'code', 'Bien', 'bien||date', 'bien date', 'guest-id']) {
    assert.ok(avec(cle).some(x => /clé "/.test(x)), cle)
  }
})

test('le HTML d\'un gabarit imbriqué dans une expression reste lu : ses repères sont vus', () => {
  // La forme exacte du bloc Facture de pages/calendrier.html.
  const source = '${p.boutons.envoyer ? `<button type="button" class="btn" data-fac-envoyer data-aide="calendrier.a">${esc(t(p.boutons.envoyer))}</button>` : \'\'}\n' +
    '${l.map(x => `<li data-aide="calendrier.b" data-aide-cle="${x.ref}">${x.n > 2 ? \'<b>\' : \'\'}</li>`).join(\'\')}'
  const p = verifier({ catalogues: [CAT([{ id: 'calendrier.a', libelle: 'a' }, { id: 'calendrier.b', libelle: 'b', cle: 'bien' }])], sources: [SRC(source)] })
  assert.deepEqual(p, [])
})

test('une clé qui lit un texte affiché ou une personne est refusée (label, titre, adresse, voyageur…)', () => {
  // Constat 7 de la revue du fil logements (20 décembre 2026) : `${p.label}`
  // portait le nom d'une prestataire et passait le contrôle.
  const avec = (expr) => verifier({ catalogues: [CAT([{ id: 'calendrier.a', libelle: 'a' }])], sources: [SRC(`<b data-aide="calendrier.a" data-aide-cle="${expr}">`)] })
  for (const expr of ['${p.label}', '${esc(p.label)}', '${echapper(p.label || t(\'prs.sans_nom\'))}', '${b.libelle}', '${r.titre}', '${o.title}', '${m.texte}', '${el.textContent}', '${l.adresse}', '${b.address}', '${p.city}', '${p.ville}', '${r.voyageur}', '${r.guestId}', '${c.client}', '${T.total_cents}', '${b.message}', '${b.description}', '${n.note}', '${a.commentaire}', '${m.body}']) {
    assert.ok(avec(expr).some(x => /clé TECHNIQUE/.test(x)), expr)
  }
  // TOUTES les formes posées sur main d6cb4148 et staging le 20 décembre 2026
  // restent permises (mesuré par git grep), et « context » n'est pas un texte.
  for (const expr of ['${ECHAPPER(a.id)}', '${cle}', '${ech(m.periode)}', '${esc(String(l.bienId))}|${esc(String(l.date))}', '${esc(b.id)}', '${esc(b.id)}|${j.n}', '${esc(bien.id)}|${esc(iso)}', '${esc(p.id)}', '${i + 1}', '${n.date}', '${o}', '${p.id}', '${ref}|${jour}', '${v}', '1', '3', '6', '12', '${l.context}']) {
    assert.deepEqual(avec(expr), [], expr)
  }
})
