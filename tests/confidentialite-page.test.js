// tests/confidentialite-page.test.js — la politique de confidentialité
// (pages/confidentialite.html, servie sur /confidentialite).
//
// Spec : docs/specs/spec-pwa-lot5-play-store.md (Q8). KB :
// docs/kb/confidentialite.md. Le Play Store exige une page publique, sur une
// adresse active, qui décrit les données collectées, utilisées et partagées,
// avec qui, leur protection, leur durée de conservation et leur suppression,
// et qui s'intitule clairement « politique de confidentialité ».
//
// ⚠ LES TESTS QUI COMPTENT sont les trois derniers : la page doit nommer CHAQUE
// prestataire que le code appelle. Une page de confidentialité qui oublie un
// destinataire ne se voit pas à l'écran ; elle se voit le jour où quelqu'un
// compare. Ici, un hôte externe, une dépendance ou une ressource chargée par
// le navigateur, ajoutés au code sans être CLASSÉS, font rougir la suite.
//
// ⚠ LA LIMITE, dite pour ne pas croire plus que ce que le test garde : une
// adresse CONSTRUITE à l'exécution (`https://${hote}`, une concaténation, une
// variable d'environnement) n'est pas vue. La classification des dépendances
// de package.json la rattrape pour les SDK ; pour un `fetch` vers une adresse
// construite, la review reste le filet (KB §1).

const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('fs')
const path = require('path')

const RACINE = path.join(__dirname, '..')
const PAGE = fs.readFileSync(path.join(RACINE, 'pages/confidentialite.html'), 'utf8')
// Le texte lu par un humain : sans les commentaires HTML, sans les balises.
const SANS_COMMENTAIRES = PAGE.replace(/<!--[\s\S]*?-->/g, '')
const TEXTE = SANS_COMMENTAIRES.replace(/<style[\s\S]*?<\/style>/g, '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ')

function fichiers (dossier, ext) {
  const abs = path.join(RACINE, dossier)
  if (!fs.existsSync(abs)) return []
  const res = []
  for (const nom of fs.readdirSync(abs, { withFileTypes: true })) {
    const rel = path.join(dossier, nom.name)
    if (nom.isDirectory()) { if (nom.name !== 'node_modules') res.push(...fichiers(rel, ext)) } else if (ext.some(e => nom.name.endsWith(e))) res.push(rel)
  }
  return res
}
const lire = f => fs.readFileSync(path.join(RACINE, f), 'utf8')

test('la page est servie sur /confidentialite', () => {
  const vercel = JSON.parse(lire('vercel.json'))
  const regle = (vercel.rewrites || []).find(r => r.source === '/confidentialite')
  assert.ok(regle, 'aucune réécriture /confidentialite dans vercel.json')
  // cleanUrls : la destination ne porte pas « .html », sinon 404.
  assert.equal(regle.destination, '/pages/confidentialite')
})

test('elle s’intitule « Politique de confidentialité » et nomme l’application', () => {
  assert.match(PAGE, /<title>Politique de confidentialité/)
  assert.match(PAGE, /<h1>Politique de confidentialité<\/h1>/)
  assert.match(TEXTE, /HôteSmart/)
  assert.match(TEXTE, /com\.hotesmart\.app/, 'l’identifiant de l’application Android (spec Q5)')
})

test('elle nomme l’éditeur, avec sa forme et son SIREN (décision de Thierry, 6 décembre 2026)', () => {
  // Une entreprise individuelle porte « entrepreneur individuel » ou « EI »
  // sur ses documents. Le SIREN a 9 chiffres ; sa clé de Luhn est vérifiée
  // pour qu'une faute de frappe rougisse.
  const m = TEXTE.match(/Éditeur et responsable du traitement : ([^.]+), SIREN ([\d ]{9,11})\./)
  assert.ok(m, 'éditeur absent, ou sans SIREN')
  assert.match(m[1], /entrepreneur individuel \(EI\)/)
  const siren = m[2].replace(/ /g, '')
  assert.equal(siren.length, 9)
  const somme = [...siren].reverse().reduce((s, c, i) => {
    let d = Number(c) * (i % 2 ? 2 : 1)
    if (d > 9) d -= 9
    return s + d
  }, 0)
  assert.equal(somme % 10, 0, `SIREN ${siren} : clé de contrôle fausse`)
})

test('elle porte les rubriques que le Play Store exige', () => {
  for (const id of ['qui', 'donnees', 'finalites', 'destinataires', 'duree', 'suppression', 'droits', 'securite']) {
    assert.match(SANS_COMMENTAIRES, new RegExp(`<h2 id="${id}">`), `rubrique #${id} absente`)
  }
  // La suppression du compte doit avoir un chemin dans l'application ET un
  // chemin sans accès au compte (exigence du Play Store pour les applications
  // qui créent des comptes).
  assert.match(TEXTE, /Supprimer mon compte/)
  assert.match(TEXTE, /si vous n'avez plus accès à votre compte/)
})

test('elle ne promet pas ce que le code ne fait pas (review du 2 décembre 2026)', () => {
  // Constat 3 : retirer une prestataire la désactive, sans rien effacer.
  assert.doesNotMatch(TEXTE, /demandez à votre hôte de vous retirer de son équipe, ou écrivez-nous/)
  assert.match(TEXTE, /n'efface pas vos coordonnées/)
  // Constat 4 : les clés des services de l'hôte sont lues par son navigateur.
  assert.doesNotMatch(TEXTE, /ne sont jamais envoyées à votre navigateur/)
  // Constat 6 : aucune caution n'est encaissée par Stripe.
  assert.doesNotMatch(TEXTE, /cautions/)
  // Constat 2 : aucune durée légale n'est appliquée par le code.
  assert.doesNotMatch(TEXTE, /conservées pendant la durée imposée par la loi/)
})

test('l’hôte conserve lui-même ses pièces comptables, et la page dit comment (décision de Thierry, 3 décembre 2026)', () => {
  assert.match(TEXTE, /Vos pièces comptables restent sous votre responsabilité/)
  // Le bouton nommé par la page existe, sous ce libellé, sur la page Charges.
  const fr = JSON.parse(lire('shared/i18n/fr.json'))
  assert.equal(fr['charges.exporter'], 'Télécharger l\'exercice',
    'le libellé du bouton d\'export a changé : mettez à jour la rubrique 6 de la page')
  assert.equal(fr['nav.charges'], 'Charges')
  assert.ok(TEXTE.includes(`« ${fr['charges.exporter']} » de la page ${fr['nav.charges']}`))
  assert.ok(fs.existsSync(path.join(RACINE, 'shared/charges-export.js')), 'l’export des charges a disparu')
  // La phrase « supprimé avec votre compte » tient tant que les factures
  // fournisseurs partent en cascade avec l'utilisateur. Une migration qui
  // romprait ce lien (pour les garder après la suppression) fait rougir.
  const migration = lire('migrations/2026-11-09-compte-de-charges.sql')
  assert.match(migration, /create table if not exists public\.charges \([\s\S]*?user_id uuid not null\s+references auth\.users \(id\) on delete cascade/)
  const suivantes = fichiers('migrations', ['.sql']).filter(f => f > 'migrations/2026-11-09-compte-de-charges.sql')
  for (const f of suivantes) {
    // Seul le lien du compte compte : les contraintes CHECK de la table
    // (charges_type_ck, charges_periode_ck…) se remplacent sans le toucher.
    assert.doesNotMatch(lire(f), /alter table\s+(public\.)?charges\b[^;]*(drop constraint[^;]*user_id|alter column\s+user_id|user_id[^;]*on delete\s+(set null|restrict|no action))/i,
      `${f} change le lien entre les factures et le compte : mettez à jour la rubrique 6 de la page`)
  }
})

test('elle dit ce que la suppression du compte laisse, tant que le code le laisse (dette 171)', () => {
  // Constat 1, option 2 de Thierry (2 décembre 2026) : la page dit ce qui
  // reste, et l'effacement se fait sur demande écrite.
  assert.doesNotMatch(TEXTE, /votre compte et les données qui lui sont rattachées sont supprimés/,
    'la page ne promet pas une suppression totale')
  assert.match(TEXTE, /pas encore supprimés automatiquement/)
  for (const reste of ['demandes de facture de vos voyageurs', 'offres de cartes cadeaux',
    'journal technique des appels d\'intelligence artificielle', 'photos et factures que vous avez envoyées',
    'copies gardées par nos prestataires (Channex, Stripe, Brevo)', 'Pour les faire effacer, écrivez-nous']) {
    assert.ok(TEXTE.includes(reste), `la page ne dit plus : « ${reste} »`)
  }
  // La phrase est vraie tant que la fonction de suppression ne purge que
  // `messages`. Le jour où la dette 171 est soldée, ce test rougit : c'est le
  // signal de mettre la page à jour dans le même lot.
  const fonction = lire('supabase/functions/delete-account/index.ts')
  assert.match(fonction, /const ORPHAN_TABLES = \['messages'\]/,
    'la suppression du compte a changé : mettez à jour la rubrique 6 de la page, puis ce test')
})

// Charge une page de l'application dans jsdom, SANS exécuter ses scripts,
// avec ses feuilles locales (<link rel="stylesheet" href="/…">) injectées pour
// que getComputedStyle voie les mêmes règles que le navigateur.
function domDe (f) {
  const { JSDOM } = require('jsdom')
  let html = lire(f)
  html = html.replace(/<link[^>]+rel="stylesheet"[^>]+href="(\/[^"?]+)[^"]*"[^>]*>/g, (tout, href) => {
    const local = path.join(RACINE, href)
    return fs.existsSync(local) ? `<style>${fs.readFileSync(local, 'utf8')}</style>` : tout
  })
  return new JSDOM(html).window
}
// TOUS les éléments masqués de la chaîne, de l'élément à la racine (review du
// 17 décembre 2026, constat 6 : s'arrêter au premier laissait passer un
// masquage posé AU-DESSUS d'un ancêtre admis).
function masquages (win, el) {
  const out = []
  for (let n = el; n && n.nodeType === 1; n = n.parentElement) {
    if (n.hasAttribute('hidden') || win.getComputedStyle(n).display === 'none') {
      out.push(n.id ? `#${n.id}` : `<${n.tagName.toLowerCase()} class="${n.className}">`)
    }
  }
  return out
}

test('l’application mène à la page : écran de connexion et Réglages › Mon compte (règle « User Data » du Play Store)', () => {
  // Google exige un lien vers la politique DANS l'application, en plus du
  // champ de la Play Console (vérifié dans la doc le 4 décembre 2026, KB §4).
  // Les zones qu'un geste de l'utilisateur masque ou montre : le lien ne doit
  // vivre dans AUCUNE d'elles, sinon il disparaît d'un onglet ou d'un état.
  // « Mon compte » est une rubrique des Réglages depuis la V5 : pages/compte.html
  // n'est plus qu'un renvoi vers /settings?onglet=compte, et la page Réglages
  // ne montre #zone-compte que sur cet onglet — le seul masquage admis.
  const CAS = {
    'pages/login.html': { zones: ['form-login', 'form-register'] },
    // `#supp-sous` et `#del-confirm-label` sont RÉÉCRITS par le script de la
    // page (rendreCompte) : un lien posé dedans disparaîtrait à l'écran, et
    // jsdom n'exécute pas les scripts (review du 17 décembre 2026, constat 7).
    'pages/settings.html': { zones: ['del-step1', 'del-step2', 'supp-sous', 'del-confirm-label'], rubrique: 'zone-compte' }
  }
  const FR = JSON.parse(lire('shared/i18n/fr.json'))
  for (const [f, { zones, rubrique }] of Object.entries(CAS)) {
    const win = domDe(f)
    const liens = [...win.document.querySelectorAll('a[href="/confidentialite"]')]
    assert.equal(liens.length, 1, `${f} : un lien vers /confidentialite, et un seul`)
    const lien = liens[0]
    // Les pages V5 n'écrivent aucun texte en dur : le libellé vient du français.
    const libelle = lien.dataset.i18n ? FR[lien.dataset.i18n] : lien.textContent.trim()
    assert.equal(libelle, 'Politique de confidentialité', `${f} : libellé du lien`)
    const masques = masquages(win, lien).filter(m => m !== `#${rubrique}`)
    assert.deepEqual(masques, [], `${f} : le lien est masqué par ${masques.join(', ')}`)
    if (rubrique) assert.ok(lien.closest(`#${rubrique}`), `${f} : le lien est hors de #${rubrique}`)
    for (const id of zones) {
      assert.equal(lien.closest(`#${id}`), null, `${f} : le lien est dans #${id}, qui se masque selon l'onglet ou l'état`)
    }
  }
})

test('elle donne une adresse de contact sur hotesmart.fr, la même partout (décision de Thierry, 6 décembre 2026)', () => {
  const adresses = [...SANS_COMMENTAIRES.matchAll(/<a href="mailto:([^"]+)">([^<]+)<\/a>/g)]
  assert.equal(adresses.length, 3, 'contact, suppression sans accès au compte, exercice des droits')
  for (const [, cible, texte] of adresses) {
    assert.equal(cible, 'contact@hotesmart.fr')
    assert.equal(texte, cible, 'le texte affiché est l’adresse elle-même')
  }
  // ⚠ Jamais une adresse sur reply.hotesmart.fr : ce sous-domaine est lu par
  // /api/inbound-email (réponses des voyageurs), personne n'y lirait la demande.
  assert.doesNotMatch(SANS_COMMENTAIRES, /@reply\.hotesmart\.fr/)
  assert.doesNotMatch(TEXTE, /\[À COMPLÉTER : adresse e-mail\]/)
})

test('elle dit, pour chaque prestataire serveur, où vont les données et sur quelle garantie (KB §7)', () => {
  // Chaque prestataire appelé par le serveur figure dans UNE rubrique de la
  // liste des transferts — ou dans la marque « À COMPLÉTER » tant que sa
  // garantie n'est pas vérifiée. Un prestataire ajouté au tableau sans être
  // rangé ici fait rougir le test.
  const bloc = SANS_COMMENTAIRES.slice(SANS_COMMENTAIRES.indexOf('Où vont les données'), SANS_COMMENTAIRES.indexOf('<h2 id="duree">'))
  assert.ok(bloc.length > 100, 'liste des transferts introuvable')
  const tableau = SANS_COMMENTAIRES.slice(SANS_COMMENTAIRES.indexOf('<h2 id="destinataires">'), SANS_COMMENTAIRES.indexOf('Où vont les données'))
  const serveur = [...tableau.matchAll(/<tr><td>([^<(]+?)\s*(?:\(|<)/g)].map(m => m[1].trim())
    // Contactés par le NAVIGATEUR, pas par le serveur : couverts par la phrase
    // qui suit la liste (adresse IP, politique propre à chaque service).
    .filter(n => !/^Services de notification|^jsDelivr|^Google Fonts/.test(n))
  assert.ok(serveur.length >= 10, `tableau des prestataires mal lu : ${serveur}`)
  for (const nom of serveur) assert.ok(bloc.includes(nom), `${nom} : garantie de transfert non indiquée`)
  // Les garanties citées existent : Royaume-Uni (décision d'adéquation
  // renouvelée en décembre 2025), cadre UE–États-Unis, clauses types.
  assert.match(bloc, /protection adéquate : Channex/)
  assert.match(bloc, /contactés directement par votre navigateur : ils reçoivent l'adresse IP/)
  assert.match(bloc, /cadre de protection des données UE–États-Unis[^<]*: Vercel, Stripe/)
})

test('elle est lisible sans connexion et ne charge rien d’extérieur', () => {
  assert.doesNotMatch(SANS_COMMENTAIRES, /<script/i, 'aucun script : rien à exécuter pour lire une politique')
  // Ressources : seules les polices hébergées chez nous. Un lien Google Fonts
  // transmettrait l'adresse IP du lecteur à Google, sur la page même qui dit à
  // qui nous transmettons des données. `//hote` sans protocole compte aussi.
  assert.doesNotMatch(SANS_COMMENTAIRES, /<link[^>]+href=["'](https?:)?\/\//i)
  assert.doesNotMatch(SANS_COMMENTAIRES, /<(img|iframe|source|video|audio)[^>]+src=["'](https?:)?\/\//i)
  assert.doesNotMatch(SANS_COMMENTAIRES, /url\(\s*["']?(https?:)?\/\//i)
  assert.doesNotMatch(SANS_COMMENTAIRES, /@import/i)
  // La règle qui fait que [hidden] masque (CLAUDE.md, masquage par droit).
  assert.match(PAGE, /\[hidden\]\s*\{\s*display:\s*none\s*!important;?\s*\}/)
})

test('aucun numéro de carte n’est conservé pour les paiements faits par HôteSmart, et Stripe est nommé', () => {
  assert.match(TEXTE, /ne voit ni ne conserve les numéros de carte bancaire/)
  assert.match(TEXTE, /Stripe/)
})

// ── Les destinataires réels ───────────────────────────────────────────────

// 1. Les DÉPENDANCES livrées (package.json « dependencies ») : chacune est
//    classée. Un SDK de prestataire nommé à côté de son nom sur la page ; une
//    bibliothèque locale à `null`, avec la raison. Une dépendance ajoutée sans
//    être classée fait rougir le test (constat 15 de la review : une liste de
//    SDK connus ne rejetait jamais un SDK inconnu).
const DEPENDANCES = {
  '@anthropic-ai/sdk': 'Anthropic',
  '@supabase/supabase-js': 'Supabase',
  stripe: 'Stripe',
  'web-push': 'Services de notification des navigateurs',
  dotenv: null, // lit un fichier local de configuration
  'heic-decode': null, // décode une photo HEIC sur le serveur
  'jpeg-js': null, // encode une image JPEG sur le serveur
  qrcode: null, // dessine un QR code sur le serveur
  rrule: null, // calcule des récurrences de dates
  unpdf: null // lit le texte d'un PDF sur le serveur
}

// 2. Les HÔTES écrits dans le code serveur (api/, lib/, supabase/functions/).
const HOTES_SERVEUR = [
  [/(^|\.)beds24\.com$/, 'Beds24'],
  [/(^|\.)brevo\.com$/, 'Brevo'],
  [/(^|\.)getseam\.com$/, 'Seam'],
  [/(^|\.)channex\.io$/, 'Channex'],
  [/(^|\.)supabase\.co$/, 'Supabase'],
  [/(^|\.)openrouter\.ai$/, 'OpenRouter'],
  [/(^|\.)airroi\.com$/, 'AirROI'],
  [/^api-adresse\.data\.gouv\.fr$/, 'Base Adresse Nationale'],
  // lib/messages/pieces.js : le STOCKAGE de Channex, où son API redirige pour
  // une pièce jointe de message (adresse présignée). On y lit la pièce, on
  // n'y écrit rien : c'est Channex, déjà nommé par la page.
  [/^production-log-storage\.fra1\.digitaloceanspaces\.com$/, 'Channex']
]
// Hôtes cités sans recevoir de données : nous-mêmes, les leurres des tests de
// garde, et les LIENS AFFICHÉS à l'utilisateur (une adresse qu'on lui montre
// n'est pas un destinataire).
const LEURRES = [
  /(^|\.)hotesmart\.vercel\.app$/,
  // Nos propres domaines (lib/adresse-publique.js, dette 193).
  /(^|\.)hotesmart\.(com|fr)$/,
  /(^|\.)example(\.com)?$/,
  /\.invalid$/,
  /\.test$/
]
// Exemples d'adresses écrits dans les COMMENTAIRES d'un fichier précis : exemptés
// pour ce fichier seulement (review du 17 décembre 2026, constat 8). bit.ly est
// un vrai service : un appel réel ailleurs dans le code doit rester rouge.
const EXEMPLES_PAR_FICHIER = {
  'lib/messages/traduction.js': [/^x\.fr$/, /^bit\.ly$/]
}
const LIENS_AFFICHES = [
  // api/yield-evenements.js : lien vers la source du calendrier scolaire,
  // montré à l'hôte. L'import lui-même vit dans scripts/, hors du service.
  /^data\.education\.gouv\.fr$/
]
// Hôtes d'où vient du CODE, pas où partent des données : la fonction Supabase
// importe son SDK depuis esm.sh, et l'import est résolu au déploiement.
const IMPORTS_DE_CODE = [
  /^esm\.sh$/
]
const SDK_PAR_VARIABLE = [
  // L'adresse de Channex vient d'une variable d'environnement, pas du code.
  [/process\.env\.CHANNEL_BASE_URL/, 'Channex']
]

// 3. Les services de notification acceptés par lib/push/abonnements.js : la
//    page nomme chaque société dont le service est accepté (constat 8).
const SERVICES_PUSH = [
  [/fcm\.googleapis\.com/, 'Google'],
  [/push\.services\.mozilla\.com/, 'Mozilla'],
  [/push\.apple\.com/, 'Apple'],
  [/notify\.windows\.com/, 'Microsoft']
]

// 4. Les ressources chargées par le NAVIGATEUR : elles transmettent l'adresse
//    IP du visiteur.
const HOTES_NAVIGATEUR = [
  [/^fonts\.(googleapis|gstatic)\.com$/, 'Google Fonts'],
  [/^cdn\.jsdelivr\.net$/, 'jsDelivr'],
  [/^cdnjs\.cloudflare\.com$/, 'cdnjs'],
  [/(^|\.)openstreetmap\.org$/, 'OpenStreetMap']
]
// Les formes d'un CHARGEMENT (un lien <a href> n'en est pas un).
const CHARGEMENTS = [
  /<script[^>]+src=["'](?:https?:)?\/\/([^/"'\s]+)/gi,
  /<link[^>]+href=["'](?:https?:)?\/\/([^/"'\s]+)/gi,
  /<(?:img|iframe|source|video|audio|embed)[^>]+src=["'](?:https?:)?\/\/([^/"'\s]+)/gi,
  /\bfrom\s+['"](?:https?:)?\/\/([^/'"\s]+)/g,
  /\bimport\(\s*['"`](?:https?:)?\/\/([^/'"`\s]+)/g,
  /\bfetch\(\s*['"`](?:https?:)?\/\/([^/'"`\s$]+)/g,
  /@import\s+(?:url\()?\s*['"]?(?:https?:)?\/\/([^/'"\s)]+)/gi,
  /url\(\s*['"]?(?:https?:)?\/\/([^/'"\s)]+)/gi,
  /\.src\s*=\s*['"`](?:https?:)?\/\/([^/'"`\s]+)/g,
  /tileLayer\(\s*['"`](?:https?:)?\/\/([^/'"`\s]+)/g
]

test('LE TEST QUI COMPTE : chaque dépendance livrée est classée, et ses prestataires sont nommés', () => {
  const pkg = JSON.parse(lire('package.json'))
  const nonClassees = Object.keys(pkg.dependencies || {}).filter(d => !(d in DEPENDANCES))
  assert.deepEqual(nonClassees, [],
    'dépendance non classée : prestataire → nommez-le sur la page et dans DEPENDANCES ; bibliothèque locale → DEPENDANCES à null, avec la raison')
  for (const d of Object.keys(pkg.dependencies || {})) {
    const nom = DEPENDANCES[d]
    if (nom) assert.ok(TEXTE.includes(nom), `la page ne nomme pas ${nom} (${d})`)
  }
})

test('LE TEST QUI COMPTE : chaque prestataire écrit dans le code serveur est nommé par la page', () => {
  const sources = [
    ...fichiers('api', ['.js']), ...fichiers('lib', ['.js']),
    ...fichiers('supabase/functions', ['.ts', '.js'])
  ]
  assert.ok(sources.length > 50, 'balayage vide')
  const inconnus = new Set()
  const attendus = new Set()
  for (const f of sources) {
    const code = lire(f)
    for (const [, hote] of code.matchAll(/https?:\/\/([a-z0-9.-]+\.[a-z]{2,})/gi)) {
      const h = hote.toLowerCase()
      if ([...LEURRES, ...LIENS_AFFICHES, ...IMPORTS_DE_CODE, ...(EXEMPLES_PAR_FICHIER[f] || [])].some(re => re.test(h))) continue
      const connu = HOTES_SERVEUR.find(([re]) => re.test(h))
      if (connu) attendus.add(connu[1]); else inconnus.add(`${h} (${f})`)
    }
    for (const [re, nom] of SDK_PAR_VARIABLE) if (re.test(code)) attendus.add(nom)
    // Le SDK Supabase importé par une fonction Deno (constat 17 : Supabase ne
    // doit pas être détecté grâce à des commentaires).
    if (/@supabase\/supabase-js/.test(code)) attendus.add('Supabase')
  }
  assert.deepEqual([...inconnus], [],
    'hôte externe non classé : prestataire → nommez-le sur la page et dans HOTES_SERVEUR ; lien seulement montré → LIENS_AFFICHES ; leurre de test → LEURRES')
  // Garde contre un balayage qui ne verrait plus rien.
  for (const nom of ['Brevo', 'Channex', 'Beds24']) assert.ok(attendus.has(nom), `${nom} non détecté dans le code`)
  for (const nom of attendus) assert.ok(TEXTE.includes(nom), `la page ne nomme pas ${nom}`)

  // Les services de notification acceptés : chaque société est nommée.
  const push = lire('lib/push/abonnements.js')
  let vus = 0
  for (const [re, nom] of SERVICES_PUSH) {
    if (!re.test(push)) continue
    vus++
    assert.ok(TEXTE.includes(nom), `la page ne nomme pas ${nom} parmi les services de notification`)
  }
  assert.ok(vus >= 3, 'liste des services de notification introuvable dans lib/push/abonnements.js')
})

test('LE TEST QUI COMPTE : chaque ressource externe chargée par le navigateur est nommée par la page', () => {
  const sources = [
    ...fichiers('pages', ['.html', '.js', '.css']), ...fichiers('apps', ['.html', '.js', '.css']),
    ...fichiers('shared', ['.html', '.js', '.css']), ...fichiers('components', ['.html', '.js', '.css']),
    ...fichiers('core', ['.html', '.js', '.css']), ...fichiers('public', ['.html', '.js', '.css'])
  ]
  if (fs.existsSync(path.join(RACINE, 'index.html'))) sources.push('index.html')
  assert.ok(sources.length > 50, 'balayage vide')
  const attendus = new Set()
  const inconnus = new Set()
  for (const f of sources) {
    const code = lire(f).replace(/<!--[\s\S]*?-->/g, '')
    for (const re of CHARGEMENTS) {
      for (const [, hote] of code.matchAll(re)) {
        const h = hote.toLowerCase()
        if (LEURRES.some(r => r.test(h))) continue
        const connu = HOTES_NAVIGATEUR.find(([r]) => r.test(h))
        if (connu) attendus.add(connu[1]); else inconnus.add(`${h} (${f})`)
      }
    }
  }
  assert.deepEqual([...inconnus], [],
    'ressource externe chargée sans être classée : nommez-la sur la page et dans HOTES_NAVIGATEUR')
  // Les quatre chargements connus aujourd'hui sont bien vus.
  for (const nom of ['Google Fonts', 'jsDelivr', 'cdnjs', 'OpenStreetMap']) assert.ok(attendus.has(nom), `${nom} non détecté`)
  for (const nom of attendus) assert.ok(TEXTE.includes(nom), `la page ne nomme pas ${nom}`)
})
