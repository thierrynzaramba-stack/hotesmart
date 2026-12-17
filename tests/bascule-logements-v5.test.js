// tests/bascule-logements-v5.test.js
// LA BASCULE VERS /logements — plus aucun chemin ne mène à l'ancien écran.
//
// Demande de Thierry du 21 octobre 2026, au commit de bascule de l'étape 3 :
// « un test vérifie qu'aucun lien du site ne mène plus à l'ancien écran ».
//
// ⚠ POURQUOI UN TEST ET PAS UNE RELECTURE. Le lot Calendrier a vécu le défaut
// exact que ce fichier ferme : l'écran V5 livré, et une entrée de menu qui
// pointait encore ailleurs — « deux onglets sur cinq au même endroit » pendant
// sept jours en production (commentaire de `shared/nav.js`). Un lien oublié ne
// se voit pas en relisant, il se voit en cherchant.

const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

const racine = path.join(__dirname, '..')

// Tout ce que le navigateur charge : les pages, et le code qu'elles importent.
function fichiersServis () {
  const out = []
  const explorer = (rel) => {
    let entrees
    try { entrees = fs.readdirSync(path.join(racine, rel), { withFileTypes: true }) }
    catch { return }
    for (const e of entrees) {
      const chemin = `${rel}/${e.name}`
      if (e.isDirectory()) explorer(chemin)
      else if (/\.(html|js)$/.test(e.name)) out.push(chemin)
    }
  }
  // ⚠ QUATRE RÉPERTOIRES MANQUAIENT (revue de l'étape 3) : `core`, `public` et
  // la racine sont servis eux aussi, et `lib` porte des gabarits d'e-mail. Le
  // balayage ne couvrait que la moitié de ce qui peut contenir un lien.
  for (const d of ['pages', 'apps', 'shared', 'components', 'core', 'public', 'lib']) explorer(d)
  for (const f of ['index.html']) {
    if (fs.existsSync(path.join(racine, f))) out.push(f)
  }
  return out
}

// ⚠ LES EXEMPTIONS SE COMPTENT, elles ne se décrivent pas (règle du dépôt, déjà
// portée par `bookings-snapshot-troncature`). Trois fichiers SONT l'ancien
// écran : ils gardent leurs propres liens jusqu'à leur retrait, à l'étape 4.
// Deux familles, deux comptes — elles ne se mélangent pas (revue de l'étape 3 :
// l'ancienne exemption rangeait un écran VIVANT avec deux écrans morts).
const MORTS = new Set([
  'pages/biens.html',          // l'ancienne liste, redirigée
  'pages/biens-detail.html',   // l'ancienne fiche (iframe dormante), redirigée
  // ⚠ MORT DEPUIS L'ÉTAPE 2 DES HEURES DU LOGEMENT (décision 8 de Thierry,
  // 2 décembre 2026) : `/pages/biens-nouveau` est redirigée vers
  // `/logements/nouveau` dans `vercel.json`. Elle créait un logement SANS ses
  // deux heures, devenues obligatoires : il ne reste qu'une page de création.
  'pages/biens-nouveau.html'
])
// Plus aucun écran vivant au style d'avant : l'écran de création V5
// (`pages/logement-nouveau.html`) n'est exempté de rien.
const VIVANTS_AU_STYLE_D_AVANT = new Set()
const EXEMPTS = MORTS

const sansCommentaires = (src) => src
  .replace(/<!--[\s\S]*?-->/g, ' ')
  .replace(/(^|[\s(,;={}[\]])\/\*[\s\S]*?\*\//g, (m, p1) => p1 + ' '.repeat(m.length - p1.length))
  .replace(/^\s*\/\/.*$/gm, '')

// Ce qui compte comme « mener à l'ancien écran » : une destination écrite dans
// le code. On cherche la DESTINATION, pas le mot « biens » — un texte, une
// classe CSS ou un commentaire ne mènent nulle part.
// ⚠ TROIS TROUS TROUVÉS À LA REVUE DE L'ÉTAPE 3, dont un lien VIVANT en
// production : `pages/aujourdhui.html` construisait `` `/biens/${id}` `` dans un
// gabarit, sans `href=` devant — et les motifs l'exigeaient. On cherche
// désormais la DESTINATION partout où elle est écrite, pas seulement derrière
// un attribut.
const MOTIFS = [
  // `/biens` ou `/biens/…` dans n'importe quelle chaîne ou gabarit.
  /["'`]\/biens(\/|["'`])/,
  // la page servie en direct, y compris `biens-nouveau` : la route canonique
  // est `/logements/nouveau`.
  /["'`]\/pages\/biens/
]

test('LE TEST QUI COMPTE : aucun lien du site ne mène plus à l ancien écran', () => {
  const fautifs = []
  for (const f of fichiersServis()) {
    if (EXEMPTS.has(f)) continue
    const src = sansCommentaires(fs.readFileSync(path.join(racine, f), 'utf8'))
    for (const motif of MOTIFS) {
      const m = src.match(motif)
      if (m) fautifs.push(`${f} : ${m[0].trim()}`)
    }
  }
  assert.deepEqual(fautifs, [], `des chemins mènent encore à l ancien écran :\n${fautifs.join('\n')}`)
})

test('les exemptions sont COMPTÉES, et elles ne mélangent pas les morts et les vivants', () => {
  // Une exemption qui grossit en silence est une règle qui s éteint.
  assert.equal(MORTS.size, 3)
  assert.equal(VIVANTS_AU_STYLE_D_AVANT.size, 0)
  for (const f of [...MORTS, ...VIVANTS_AU_STYLE_D_AVANT]) {
    assert.ok(fs.existsSync(path.join(racine, f)), `${f} : exemption pour un fichier disparu`)
  }
})

test('LE TEST QUI COMPTE : l écran de CRÉATION, lui, n est pas exempté de ses liens', () => {
  // Il est servi sous `/logements/nouveau` et fait partie du parcours V5 : ses
  // propres liens ne doivent plus repasser par l ancienne URL.
  assert.ok(!EXEMPTS.has('pages/logement-nouveau.html'), 'l écran V5 de création ne s exempte pas')
  for (const f of ['pages/logement-nouveau.html', ...VIVANTS_AU_STYLE_D_AVANT]) {
    const src = sansCommentaires(fs.readFileSync(path.join(racine, f), 'utf8'))
    for (const motif of MOTIFS) {
      assert.doesNotMatch(src, motif, `${f} mène encore à l ancien écran`)
    }
  }
})

test('LE TEST QUI COMPTE : l onglet du menu mène à la V5, sur ordinateur ET sur téléphone', () => {
  // ⚠ `hrefMobile` absent = la même destination. C est ce repli qui avait fait
  // vivre le défaut du lot Calendrier : le téléphone n avait jamais pointé sur
  // `/biens`, mais l ordinateur si, et personne ne l avait vu.
  const nav = fs.readFileSync(path.join(racine, 'shared', 'nav.js'), 'utf8')
  const ligne = nav.match(/\{ id: 'properties'[^}]*\}/)
  assert.ok(ligne, 'l entrée « Logements » doit exister')
  assert.match(ligne[0], /href: '\/logements'/)
  assert.doesNotMatch(ligne[0], /\/biens/)
  assert.doesNotMatch(ligne[0], /hrefMobile/,
    'pas de destination téléphone distincte : la même page s adapte')
})

test('LE TEST QUI COMPTE : la carte de la liste mène à la fiche', () => {
  // La bascule n a de sens que si l écran d arrivée conduit quelque part.
  const liste = fs.readFileSync(path.join(racine, 'shared', 'logements-liste.js'), 'utf8')
  assert.match(liste, /href="\/logements\/\$\{esc\(encodeURIComponent\(bien\.id\)\)\}"/)
})

test('LE TEST QUI COMPTE : les deux anciennes URL redirigent vers leur équivalent V5', () => {
  const vercel = JSON.parse(fs.readFileSync(path.join(racine, 'vercel.json'), 'utf8'))
  const red = (src) => (vercel.redirects || []).find(r => r.source === src)
  assert.equal(red('/biens').destination, '/logements')
  assert.equal(red('/biens/:id').destination, '/logements/:id')
  assert.equal(red('/biens/nouveau').destination, '/logements/nouveau')
  // ⚠ AUCUNE N EST PERMANENTE : une 308 se met en cache dans le navigateur de
  // l hôte et survivrait à un retour en arrière. Tant que le lot n est pas
  // clos, on garde la main.
  for (const s of ['/biens', '/biens/:id', '/biens/nouveau']) {
    assert.equal(red(s).permanent, false, `${s} ne doit pas être une redirection permanente`)
  }
})

// ═══════════════════════════════════════════════════════════════════════════
// LE REPLI PLEINE PAGE DE LA CONNEXION AIRBNB
// ═══════════════════════════════════════════════════════════════════════════
// ⚠ DEFAUT TROUVE EN PREPARANT L'ETAPE 4 (22 octobre 2026), et deja VIVANT :
// `pages/airbnb-retour.html` renvoyait vers `/logements?airbnb_return=1`, mais
// `bootstrapAirbnbReturn()` n'etait appele que depuis `pages/biens.html`, que
// cette URL ne sert plus depuis la bascule. Un hote dont le navigateur bloque
// les popups revenait donc sur la liste sans assistant et SANS MESSAGE : la
// connexion etait faite chez le partenaire, et perdue de ce cote-ci.
//
// C'est exactement ce que la bascule d'un ecran vers un autre casse en silence :
// un chemin de retour qui nommait l'ancienne page.

// ⚠ DEPUIS LES RÉGLAGES V5 (étape 2a, décision Q6 du 8 décembre 2026), la page
// qui reprend le retour est Réglages › Connexions, servie par une RÉÉCRITURE
// (`/settings` → `/pages/settings`) : le chemin de l'adresse ne désigne plus le
// fichier, on le résout donc par `vercel.json`, comme le fait Vercel.
function pageDuRetour () {
  const retour = fs.readFileSync(path.join(__dirname, '..', 'pages/airbnb-retour.html'), 'utf8')
  const m = retour.match(/location\.replace\('([^']*airbnb_return=1[^']*)'\)/)
  assert.ok(m, 'le repli pleine page doit renvoyer quelque part avec `airbnb_return=1`')
  const adresse = new URL(m[1], 'https://hotesmart.test')
  const { rewrites = [] } = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'vercel.json'), 'utf8'))
  const reecrite = rewrites.find(r => r.source === adresse.pathname)
  // `cleanUrls` : pas de `.html` dans l URL
  const cible = (reecrite ? reecrite.destination : adresse.pathname).replace(/^\//, '') + '.html'
  return { adresse, fichier: path.join(__dirname, '..', cible), cible }
}

test('LE TEST QUI COMPTE : le retour Airbnb aboutit sur la page qui le REPREND', async () => {
  // 1. Vers où le repli pleine page renvoie-t-il, et quel fichier cela sert-il ?
  const { adresse, fichier, cible } = pageDuRetour()
  assert.ok(fs.existsSync(fichier), `le retour renvoie vers ${cible}, qui n existe pas`)
  const page = fs.readFileSync(fichier, 'utf8')

  // 2. La page ouvre-t-elle la rubrique qui reprend le retour ?
  assert.equal(adresse.searchParams.get('onglet'), 'connexions', 'le retour doit ouvrir Réglages › Connexions')
  assert.match(page, /import \{[^}]*ouvrirAssistantDemande[^}]*\} from '\/shared\/reglages-connexions\.js'/)
  assert.match(page, /import \{[^}]*chargerAssistant[^}]*\} from '\/shared\/reglages-assistant\.js'/)
  assert.match(page, /await ouvrirAssistantDemande\(\{[\s\S]{0,200}charger: chargerAssistant/,
    `${cible} doit APPELER la reprise, avec le vrai assistant`)

  // 3. L'assistant chargé est-il le vrai ?
  const assistant = fs.readFileSync(path.join(__dirname, '..', 'shared/reglages-assistant.js'), 'utf8')
  assert.match(assistant, /import\('\/components\/airbnb-connect\.js'\)/)
  assert.match(assistant, /bootstrapAirbnbReturn: airbnb\.bootstrapAirbnbReturn/)

  // 4. Et la reprise APPELLE-t-elle bootstrapAirbnbReturn sur cette adresse ?
  // L'importer sans l'appeler ne reprendrait rien.
  const R = await import('../shared/reglages-connexions.js')
  const appels = []
  const res = await R.ouvrirAssistantDemande({
    params: adresse.searchParams,
    appeler: async (u) => { appels.push(u); return { ok: true, data: {} } },
    charger: async () => ({ openConnexions: () => appels.push('openConnexions'), bootstrapAirbnbReturn: () => appels.push('bootstrapAirbnbReturn') }),
    retour: () => {}, t: (k) => k
  })
  assert.equal(res, 'airbnb')
  assert.deepEqual(appels, ['bootstrapAirbnbReturn'], 'aucune autre lecture : l assistant résout le bien par le jeton')
})

test('la page qui reprend le retour est NON DELEGABLE', () => {
  // Rouvrir une connexion Airbnb est un geste `reglages`. Poser ce retour sur
  // la liste des logements — qui est deleguee — le mettrait a portee d un
  // membre.
  const { fichier, cible } = pageDuRetour()
  const page = fs.readFileSync(fichier, 'utf8')
  assert.match(page, /exigerCompteProprePage/,
    `${cible} doit porter la garde de page non delegable`)
})
