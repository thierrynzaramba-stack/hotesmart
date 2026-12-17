// tests/ecran-aujourdhui-isolation.test.js
//
// L'ISOLATION ENTRE COMPTES DE `/api/ecran/aujourdhui` — lot (b) du chantier
// performance. DOC : docs/specs/spec-performance-pages.md
//
// ⚠ POURQUOI UN FICHIER ENTIER POUR UN SEUL ENDPOINT. Celui-ci regroupe DIX
// lectures qui etaient dans cinq endpoints distincts, chacun avec sa garde.
// Les dix fuites du chantier profils et droits sont toutes nees de cette
// famille : une lecture qui oublie son perimetre, dans un fichier ou les neuf
// autres l'appliquent. Un oubli y est invisible a la lecture — le bloc
// ressemble a ses voisins — et invisible a l'ecran : l'hote ne voit pas qu'un
// compteur porte les biens d'un autre.
//
// ⚠ ET LA CLE DE SERVICE CONTOURNE LA RLS. C'est le fait qui rend ce fichier
// necessaire : en base, `properties` et ses enfants sont proteges par 28
// policies, mais cet endpoint lit avec `SUPABASE_SERVICE_KEY`, donc AUCUNE ne
// s'applique. Le seul cloisonnement est celui qu'on ecrit ici, en JavaScript.
//
// Ce que ce fichier eprouve, et dans cet ordre :
//   1. le titulaire : aucun filtre de perimetre, et le compte est celui de la
//      garde — jamais celui que la requete demande ;
//   2. le membre restreint : TOUTE lecture bornee, aucune exception ;
//   3. le perimetre VIDE (`[]`) : un ecran vide, jamais l'ecran complet ;
//   4. un droit refuse : la table n'est pas meme interrogee ;
//   5. la reponse : zero reference hors perimetre, passee au tamis.

process.env.SUPABASE_URL = process.env.SUPABASE_URL || 'http://localhost:54321'
process.env.SUPABASE_SERVICE_KEY = process.env.SUPABASE_SERVICE_KEY || 'test-key'

const test = require('node:test')
const assert = require('node:assert')

// ⚠ LE JOUR DE PARIS, PAS LE JOUR UTC — ET C'EST UN ROUGE MESURE, PAS UNE
// PRECAUTION. Les fixtures de ce fichier posaient leur arrivee a
// `new Date().toISOString().slice(0, 10)`, c'est-a-dire le jour UTC, alors que
// l'endpoint borne sa fenetre sur `jourParis(0)` / `jourParis(1)`. Les deux
// coincident la journee et DIVERGENT chaque nuit entre 22 h UTC et minuit (23 h
// en heure d'hiver) : l'arrivee tombe hors fenetre, la preuve de transmission
// n'est plus lue, et trois tests rougissent.
//
// Mesure du 23 octobre 2026 a 22 h 45 UTC (Paris +2, heure d'ete) : jour UTC
// 2026-10-23, jour Paris 2026-10-24 — `ℹ fail 3`. Le MEME arbre, au MEME blob,
// rendait `fail 0` a 14 h 50 UTC le meme jour. Ce n'est donc pas une regression :
// c'est une fenetre d'HEURES.
//
// ⚠ ET L'OUTIL DE CONTRE-EPREUVE DU DEPOT NE PEUT PAS LE VOIR.
// `tests/outils/horloge-decalee.js` decale des JOURS : la fixture et le code
// glissent ensemble, donc `JOURS=-1`, `0` et `1` rendent tous les trois le meme
// rouge. Une bascule de FUSEAU lui est invisible par construction. La regle du
// depot — « dates relatives si le test lit l'horloge » — a donc une seconde
// moitie : **et dans le meme fuseau que le code mesure**.
//
// ⚠ PAS UNE QUATRIEME COPIE DE LA REGLE. Trois copies de `jourParis` existent
// deja (api/ecran/aujourdhui.js, api/messages.js, shared/aujourdhui.js) et un
// test de ce fichier les tient d'accord ; en ajouter une ici serait exactement
// ce que ce test surveille. On charge la copie PARTAGEE, la seule importable
// depuis un test, et c'est elle qui repond.
const SHARED_AUJOURDHUI = (() => {
  const fs = require('node:fs')
  const path = require('node:path')
  const src = fs.readFileSync(path.join(__dirname, '..', 'shared/aujourdhui.js'), 'utf8')
  const mod = { exports: {} }
  new Function('module', src.replace(/^export (function|const)/gm, '$1')
    + '\n;module.exports = { jourParis, ajouterJours }')(mod)
  return mod.exports
})()
const jourDeParis = (decalage = 0) => SHARED_AUJOURDHUI.jourParis(Date.now(), decalage)

const TITULAIRE = '85e3a0ef-75bd-4c11-a3b7-e2811067dc36'
const MEMBRE    = '18920ead-f936-4e26-b62e-9a5f52b5e657'
// La bulle : le bien du membre restreint, sous ses DEUX formes de cle.
// ⚠ LA REF EST NUMERIQUE EXPRES — C'EST LA FORME BEDS24, et c'est elle qui
// fait tomber une borne posee sur une colonne `uuid`. Les cinq biens de
// production sont Channex aujourd'hui, donc leur cle provider est elle-meme un
// UUID et le defaut y est inerte : un banc qui ne prendrait que des UUID ne
// verrait jamais rien. Le dual-provider Beds24 est PERMANENT (CLAUDE.md).
const BULLE_UUID = '091d9abf-ff86-45ce-8123-3425e6f3900f'
const BULLE_REF  = '209413'
// Et le bien d'a cote, celui qu'il ne doit jamais voir, sous ses deux formes.
const AUTRE_UUID = 'cccccccc-1111-4222-8333-444444444444'
const AUTRE_REF  = '11111'

const TOUS_DOMAINES = ['reservations', 'menages', 'messages', 'avis', 'reglages']

// ⚠ ET LE BANC CONNAIT LE TYPE DES COLONNES, PARCE QUE SON ABSENCE A LAISSE
// PASSER UN DEFAUT BLOQUANT. Ma premiere version implementait `.in` par une
// comparaison de CHAINES, sans typage : elle ne pouvait donc pas voir qu'une
// colonne `uuid` ne compare pas une valeur mal formee — elle la REFUSE, et
// fait echouer la requete ENTIERE en `22P02`. Le code poussait l'union des
// deux formes de cle du perimetre dans `.in('id', …)` sur `properties.id`, et
// ce fichier ASSERTAIT ce comportement comme un contrat (`deepEqual(valeurs,
// refs.map(String))`) : le test figeait le bug. La review l'a mesure contre la
// production, et le banc le reproduit maintenant.
//
// Colonnes `uuid` mesurees le 23 octobre 2026 (`.in(col, ['209413'])` rend
// 22P02) ; toutes les autres colonnes de bien de ces tables sont `text`.
// `yield_events.property_id` (sous-lot 4d, etape 3 : les dates a preciser) est
// `uuid` par sa migration (2026-09-13-yield-evenements.sql).
const COLONNES_UUID = new Set(['properties.id', 'price_display_log.property_id', 'yield_events.property_id'])
const EST_UUID = /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/

// ⚠ LE BANC APPLIQUE LES FILTRES, ET C'EST LE POINT DE TOUT CE FICHIER.
// Un double qui rend ses lignes sans regarder les filtres ne peut prouver
// qu'une chose : que le filtre a ete ECRIT. Il ne dit pas qu'il est EFFECTIF —
// une borne sur la mauvaise colonne, une valeur en UUID la ou la colonne est en
// TEXT, un `.in` sur une liste vide traitee comme « tous » : tout cela passe
// une lecture de code et passe un test de presence. Ici la base fausse se
// comporte comme la vraie, donc une borne absente ou fausse se lit dans la
// REPONSE, la ou l'hote la verrait.
// Le `user_id` manquant d'une ligne de fixture vaut celui du titulaire : les
// fixtures decrivent le contenu du compte, et c'est le cas courant.
const valeur = (ligne, colonne) => {
  const m = String(colonne).match(/^([a-z_]+)->>([a-z_]+)$/)
  if (m) return (ligne[m[1]] || {})[m[2]]
  return ligne[colonne]
}
function tient (ligne, f) {
  const [op, colonne] = f
  const v = valeur(ligne, colonne)
  if (op === 'eq')  return String(v) === f[2]
  if (op === 'neq') return String(v) !== f[2]
  if (op === 'in')  return f[2].includes(String(v))
  if (op === 'is')  return f[2] === null ? (v === null || v === undefined) : v === f[2]
  if (op === 'not') return f[2] === 'is' && f[3] === null ? (v !== null && v !== undefined) : true
  if (op === 'gt')  return String(v) > f[2]
  if (op === 'gte') return String(v) >= f[2]
  if (op === 'lte') return String(v) <= f[2]
  return true
}

// ─── Le banc ──────────────────────────────────────────────────────────────────
//
// Il remplace TROIS choses, et pas une de plus :
//   · `createClient` du SDK, pour enregistrer chaque requete et ses filtres ;
//   · `contexteDEcran`, la garde — ce fichier ne teste pas la garde (c'est
//     `tests/contexte-ecran.test.js` qui le fait), il teste ce que l'endpoint
//     fait du contexte qu'elle rend ;
//   · `notesDuPerimetre` et `etatMenage`, deux lectures d'autres modules, pour
//     observer les REFS qu'elles recoivent.
//
// ⚠ ET LE BANC NE DOUBLE PAS `lib/ecran/etat-du-code`. C'est lui qui lit
// `access_codes`, la table dont les lignes sont souvent SANS compte (bloquant
// (d) de CLAUDE.md : 50 des 65 codes de La bulle n'ont pas de `user_id`) : son
// cloisonnement passe donc par le couple `property_id` + `booking_id`, et c'est
// precisement ce qu'on veut voir partir en requete.
// ─── LES TABLES QUI NE SE CLOISONNENT PAS PAR COMPTE, ET POURQUOI ───────────
//
// ⚠ DEUX, ET EXACTEMENT DEUX. Une exemption se COMPTE, elle ne se decrit pas
// (discipline du depot : `ATTENDU` de bookings-snapshot-troncature, exemptions
// de cache-prive-endpoints). Elle etait ecrite en ligne — `r.table !==
// 'access_codes'` repete trois fois — donc invisible et non chiffree : la
// troisieme occurrence pouvait deriver des deux autres sans que rien ne le
// dise, et une table ajoutee demain s'y glissait d'un caractere.
//
// · `access_codes` : ses lignes sont souvent SANS compte (bloquant (d) de
//   CLAUDE.md : 50 des 65 codes de La bulle n'ont pas de `user_id`). Son
//   cloisonnement passe par le couple `property_id` + `booking_id`, et ses
//   reservations viennent deja d'une lecture bornee.
// · `delais_versement` : table de REFERENCE, ajoutee a l'etape 4 du lot
//   « Aujourd'hui V5 ». Elle porte les delais de versement des plateformes —
//   `canal`, `base`, `jours`, `libelle`, `maj_le` — et AUCUNE colonne de
//   compte : verifie dans `migrations/2026-10-25-delais-versement.sql`. Sa
//   policy est `for select to authenticated using (true)`, parce que « ces
//   valeurs ne sont la donnee de personne » : tous les hotes lisent les memes
//   trois lignes. La borner par `user_id` ne protegerait rien et rendrait zero
//   ligne, donc tous les sejours en « delai absent » — un bloc de revenus a
//   zero euro qui aurait l'air d'un mois sans revenu.
//
// ⚠ ET CE TEST A EU RAISON DE CRIER. Il a attrape cette lecture le jour meme
// ou elle a ete ecrite, avant tout merge : c'est l'exemption qui est nouvelle,
// pas la regle. Toute table qui arrive ici doit arriver avec sa raison.
const TABLES_SANS_COMPTE = new Set(['access_codes', 'delais_versement'])

// ⚠ CE QUE LES TROIS AGREGATS RENDENT PAR DEFAUT, et pourquoi ce bloc existe.
// Depuis que le bloc des revenus lit des FONCTIONS SQL (27 octobre 2026), le
// double ne connaissait plus la methode qu'il appelle : `supabase.rpc` etait
// `undefined`, donc `lireRevenus` LEVAIT, et l'enveloppe `sur()` nommait le
// bloc « indisponible ». Resultat : les tests de ce fichier passaient tous en
// n'exercant PLUS DU TOUT le bloc des revenus — son cloisonnement n'etait
// garde que par des expressions regulieres dans un autre fichier.
//
// C'est exactement le piege que ce fichier documente deja pour `or` : « un
// double qui ignore une methode ne rend pas `undefined` : il LEVE, et
// l'exception remonte au bloc appelant, qui la nomme indisponible ». La lecon
// s'applique aux `rpc` comme aux `from`.
//
// Les defauts rendent donc un calcul COMPLET et un mois vide : l'etat normal,
// celui ou le bloc s'affiche. Chaque test qui veut autre chose le dit.
const DEFAUTS_RPC = {
  revenus_du_mois: [],
  revenus_hors_mois: [{ sans_date: 0, hors_biens: 0, hors_biens_cents: 0 }],
  revenus_calcul_incomplet: [{ incomplet: false, non_derives: 0 }]
}

function banc ({ refs = null, domaines = TOUS_DOMAINES, titulaire = false,
                 methode = 'GET', lignes = {}, pannes = [], erreurs = {},
                 instant = null, pages = null, notesLevent = false } = {}) {
  const requetes = []
  const notesVues = []
  const client = {
    // ⚠ LES APPELS DE FONCTION SQL SONT ENREGISTRES COMME LES LECTURES, avec
    // leurs PARAMETRES. C'est la seule facon de verifier le cloisonnement d'un
    // agregat : il ne porte pas de `.eq('user_id', ...)` mais un `p_user_id`,
    // et une fonction appelee avec le mauvais compte rendrait les revenus d'un
    // autre hote sans qu'aucun filtre ne manque.
    rpc (nom, params) {
      const r = { rpc: nom, params: params || {}, table: `rpc:${nom}`, filtres: [] }
      requetes.push(r)
      const reponse = () => {
        const cle = `rpc:${nom}`
        if (erreurs[cle]) return { data: null, error: erreurs[cle] }
        if (pannes.includes(cle)) return { data: null, error: { message: `panne ${nom}` } }
        if (lignes[cle] !== undefined) return { data: lignes[cle], error: null }
        return { data: DEFAUTS_RPC[nom] === undefined ? [] : DEFAUTS_RPC[nom], error: null }
      }
      return { then: (ok, ko) => Promise.resolve(reponse()).then(ok, ko) }
    },
    from (table) {
      const r = { table, filtres: [], select: null, options: null }
      requetes.push(r)
      const q = {
        select (cols, opts) { r.select = cols; r.options = opts || null; return q },
        eq (c, v)  { r.filtres.push(['eq', c, String(v)]); return q },
        neq (c, v) { r.filtres.push(['neq', c, String(v)]); return q },
        in (c, v)  { r.filtres.push(['in', c, (v || []).map(String)]); return q },
        is (c, v)  { r.filtres.push(['is', c, v]); return q },
        // ⚠ `or` MANQUAIT, ET SON ABSENCE NE SE LISAIT PAS COMME UNE ABSENCE.
        // Un double qui ignore une methode ne rend pas `undefined` : il LEVE,
        // et l'exception remonte au bloc appelant, qui la nomme « indisponible ».
        // Mesure du 24 octobre 2026 : la lecture des derniers avis s'arretait
        // sur ce TypeError AVANT son `.in(...)`, et ce test a conclu « ota_reviews
        // part SANS borne de bien » — un diagnostic juste sur une cause fausse.
        // Il est enregistre comme les autres : une condition de texte n'est pas
        // une borne de perimetre, mais une lecture qui la perdrait changerait de
        // population sans que rien ne rougisse.
        or (expr)  { r.filtres.push(['or', expr]); return q },
        not (c, o, v) { r.filtres.push(['not', c, o, v]); return q },
        gt (c, v)  { r.filtres.push(['gt', c, String(v)]); return q },
        gte (c, v) { r.filtres.push(['gte', c, String(v)]); return q },
        lte (c, v) { r.filtres.push(['lte', c, String(v)]); return q },
        // ⚠ L'ORDRE EST ENREGISTRE, ET IL NE L'ETAIT PAS. `order () { return q }`
        // n'ecrivait rien : la contre-epreuve a montre qu'on pouvait retirer
        // `.order('id')` de la pagination ET retourner la preuve de
        // transmission de DESC en ASC sans faire rougir un seul test. Le
        // second est le pire : avec plus de 1000 messages sortants sur les
        // reservations proches, ASC garde les PLUS ANCIENS, donc le message
        // qui porte le code n'est jamais lu et « transmis » devient « cree » —
        // l'hote renvoie un code deja envoye.
        order (colonne, opts) { (r.ordres = r.ordres || []).push([colonne, !!(opts && opts.ascending)]); return q },
        range (a, b) { r.plage = [a, b]; return q },
        limit (n) { r.limite = n; return q },
        then (ok, ko) {
          // La colonne typee `uuid` REFUSE, elle ne compare pas.
          for (const f of r.filtres) {
            const col = `${table}.${f[1]}`
            if (!COLONNES_UUID.has(col)) continue
            const vals = f[0] === 'in' ? f[2] : [f[2]]
            const mauvaise = vals.find(v => v != null && !EST_UUID.test(String(v)))
            if (mauvaise !== undefined) {
              return Promise.resolve({ data: null, count: null, error: {
                code: '22P02',
                message: `invalid input syntax for type uuid: "${mauvaise}"`
              } }).then(ok, ko)
            }
          }
          if (erreurs[table]) {
            return Promise.resolve({ data: null, count: null, error: erreurs[table] }).then(ok, ko)
          }
          if (pannes.includes(table)) {
            return Promise.resolve({ data: null, count: null, error: { message: `panne ${table}` } })
              .then(ok, ko)
          }
          // Une base qui rend des PAGES PLEINES : de quoi eprouver la
          // pagination sans fabriquer mille lignes a la main.
          // ⚠ LES PAGES SE SERVENT PAR CURSEUR, comme le code les demande
          // maintenant : une lecture paginee est celle qui ordonne par `id` et
          // porte une `limit`, et sa page suivante se reconnait a son
          // `.gt('id', <dernier>)`. Un banc qui servirait encore des decalages
          // laisserait passer un retour a `.range`.
          const estPaginee = pages && pages[table] && r.limite === 1000
            && (r.ordres || []).some(o => o[0] === 'id')
          if (estPaginee) {
            const curseur = (r.filtres.find(f => f[0] === 'gt' && f[1] === 'id') || [])[2]
            const page = curseur ? Number(String(curseur).split('-')[0]) + 1 : 0
            const plein = page < pages[table]
            const lot = Array.from({ length: plein ? 1000 : 3 },
              (_, i) => ({ id: `${page}-${String(i).padStart(4, '0')}`,
                           booking_id: `B${page}-${i}`,
                           property_id: String(BULLE_REF), user_id: TITULAIRE }))
            return Promise.resolve({ data: lot, count: lot.length, error: null }).then(ok, ko)
          }
          const gardees = (lignes[table] || [])
            .map(l => (l.user_id === undefined ? { ...l, user_id: TITULAIRE } : l))
            .filter(l => r.filtres.every(f => tient(l, f)))
          return Promise.resolve({ data: gardees, count: gardees.length, error: null })
            .then(ok, ko)
        }
      }
      return q
    }
  }

  const absSdk = require.resolve('@supabase/supabase-js')
  require('@supabase/supabase-js')
  const vraiCreate = require.cache[absSdk].exports.createClient
  require.cache[absSdk].exports.createClient = () => client

  // ⚠ LA GARDE EST DOUBLEE EN ENTIER, SINON LE CONTEXTE SERAIT CELUI DU VRAI
  // MODULE. Et elle rend la MEME forme que la vraie : `{ ok, accountUserId,
  // contexte }` — verifiee contre `lib/require-permission.js`.
  // ⚠ ON CHARGE AVANT DE CAPTURER, ET J'AVAIS FAIT L'INVERSE. Je lisais
  // `require.cache[...]` AVANT le `require`, donc au premier appel le cache
  // etait vide, `vraieGarde` valait `null`, et le double ne portait QUE
  // `contexteDEcran` : `UUID_RE` — que l'endpoint importe du meme module —
  // devenait `undefined`, et chaque bloc levait `Cannot read properties of
  // undefined (reading 'test')`. Un double PARTIEL qui perd un export est le
  // piege que CLAUDE.md decrit, et je venais de le reproduire dans le banc
  // cense prouver l'isolation.
  const absGarde = require.resolve('../lib/require-permission')
  require('../lib/require-permission')
  const vraieGarde = require.cache[absGarde].exports
  const permissions = refs === null && !titulaire
    ? { property_scope: 'all', property_ids: [], property_refs: [] }
    : { property_scope: 'selected',
        property_ids: (refs || []).filter(x => x.includes('-')),
        property_refs: (refs || []).filter(x => !x.includes('-')) }
  for (const d of TOUS_DOMAINES) permissions[d] = domaines.includes(d) ? 'read' : 'none'
  const contexte = titulaire
    ? { userId: TITULAIRE, accountUserId: TITULAIRE, profil: null, permissions: null }
    : { userId: MEMBRE,
        accountUserId: TITULAIRE,
        profil: { active: true, accepted_at: '2026-01-01', member_user_id: MEMBRE,
                  account_user_id: TITULAIRE },
        permissions }
  require.cache[absGarde].exports = Object.assign({}, vraieGarde, {
    contexteDEcran: async () => ({
      ok: true, userId: contexte.userId, accountUserId: TITULAIRE, contexte
    })
  })

  const absNotes = require.resolve('../lib/stats-avis')
  require('../lib/stats-avis')
  const vraiNotes = require.cache[absNotes].exports
  require.cache[absNotes].exports = Object.assign({}, vraiNotes, {
    notesDuPerimetre: async (sb, opts) => {
      notesVues.push(opts)
      // ⚠ IL LEVE PAR CONCEPTION (`lib/stats-avis.js` : « `<option>` n'est pas
      // honore »), et c'est l'option qui eprouve l'enveloppe des blocs.
      if (notesLevent) throw new TypeError('q.in is not a function')
      return { global: { note_sur_5: 4.7, notes: 42 }, par_bien: {}, periode: '30j' }
    }
  })

  const absMenage = require.resolve('../lib/cron-arrival-code')
  require('../lib/cron-arrival-code')
  const vraiMenage = require.cache[absMenage].exports
  require.cache[absMenage].exports = Object.assign({}, vraiMenage,
    { etatMenage: async () => 'fait' })

  delete require.cache[require.resolve('../api/ecran/aujourdhui')]
  const handler = require('../api/ecran/aujourdhui')

  const res = { codes: [], corps: null, entetes: {},
    setHeader (k, v) { this.entetes[String(k).toLowerCase()] = v },
    status (c) { this.codes.push(c); return this },
    json (o) { this.corps = o; return this } }

  // ⚠ L'HORLOGE EST FIGEE PAR UNE SOUS-CLASSE DE `Date`, pas par `Date.now`
  // seul : `jourParis` lit `new Date()`, et stubber l'un sans l'autre fabrique
  // des echecs qui n'ont rien a voir (lecon de `tests/outils/horloge-decalee.js`).
  const VraiDate = Date
  const figer = () => {
    if (!instant) return
    const t = new VraiDate(instant).getTime()
    class DateFigee extends VraiDate {
      constructor (...a) { super(...(a.length ? a : [t])) }
      static now () { return t }
    }
    globalThis.Date = DateFigee
  }

  const rendre = async () => {
    figer()
    try {
      await handler({ method: methode, headers: {}, query: {} }, res)
    } finally {
      globalThis.Date = VraiDate
      require.cache[absSdk].exports.createClient = vraiCreate
      if (vraieGarde) require.cache[absGarde].exports = vraieGarde
      require.cache[absNotes].exports = vraiNotes
      require.cache[absMenage].exports = vraiMenage
      delete require.cache[require.resolve('../api/ecran/aujourdhui')]
    }
    return { res, requetes, notesVues, corps: res.corps }
  }
  return rendre
}

// Les filtres `.in` qui bornent un bien, par requete.
// `provider_property_id` : la cle provider d'un bien dans `properties`, une
// colonne TEXTE (ajoutee le 17 decembre 2026, lecture des biens des taches).
const bornes = (r) => r.filtres.filter(f => f[0] === 'in'
  && ['id', 'property_id', 'property_id_ref', 'provider_property_id'].includes(f[1]))

// Ce que la borne d'une colonne DOIT contenir : les UUID seuls sur une colonne
// `uuid`, les deux formes sur une colonne `text`.
const borneAttendue = (table, colonne, refs) =>
  (COLONNES_UUID.has(`${table}.${colonne}`)
    ? refs.map(String).filter(r => EST_UUID.test(r))
    : refs.map(String))

// ─── 1. LE TITULAIRE ──────────────────────────────────────────────────────────

// ⚠ UN AGREGAT NE PORTE PAS DE FILTRE, IL PORTE DES PARAMETRES. Les controles
// de cloisonnement de ce fichier cherchaient `.eq('user_id', ...)` ; un
// `rpc('revenus_du_mois', { p_user_id })` n'en a pas, donc ils le voyaient
// comme une lecture SANS compte — et ils ont rouge des que le double a connu
// `rpc`, ce qui etait le bon reflexe.
//
// Le cloisonnement d'une fonction SQL est le MEME enjeu, et il est plus serre :
// la cle de service contourne la RLS, la fonction est `security invoker`, donc
// `p_user_id` est sa SEULE borne. Une fonction appelee avec le mauvais compte
// rend les revenus d'un autre hote sans qu'un seul filtre ne manque.
const comptesDesRpc = (requetes) => requetes
  .filter(r => r.rpc)
  .map(r => ({ nom: r.rpc, compte: r.params.p_user_id }))

const rpcSansCompte = (requetes) =>
  comptesDesRpc(requetes).filter(x => !x.compte).map(x => x.nom)

const rpcAutreCompte = (requetes, attendu) =>
  comptesDesRpc(requetes).filter(x => x.compte && x.compte !== attendu).map(x => x.nom)

// ⚠ ET IL FAUT QU'IL Y EN AIT EU. Sans ce controle, les deux ci-dessus sont
// vraies sur une liste VIDE — c'est-a-dire sur le cas ou le bloc des revenus
// n'a pas tourne du tout, qui est precisement l'etat ou ce fichier ne mesurait
// plus rien pendant que tous ses tests etaient verts.
// ⚠ LE MOIS EST UN PARAMETRE DE CLOISONNEMENT TEMPOREL, et son absence ne
// ressemble pas a une erreur : la fonction repond, avec les chiffres d'une
// AUTRE periode. Deux des trois agregats en ont besoin — le troisieme, la
// sonde, est hors du temps (« ai-je fini de compter ? »).
const MOIS_ATTENDU = /^\d{4}-(0[1-9]|1[0-2])$/
const exigerLeMois = (requetes) => {
  for (const r of requetes.filter(x => ['revenus_du_mois', 'revenus_hors_mois'].includes(x.rpc))) {
    assert.match(String(r.params.p_mois || ''), MOIS_ATTENDU,
      `${r.rpc} part avec p_mois = ${JSON.stringify(r.params.p_mois)} : ses chiffres `
      + 'porteraient sur une autre periode que le bandeau')
  }
  const sonde = requetes.find(x => x.rpc === 'revenus_calcul_incomplet')
  if (sonde) {
    assert.strictEqual(sonde.params.p_mois, undefined,
      'la sonde recoit un mois : elle repond « ai-je fini de compter », une question hors du temps')
  }
}

const exigerLesTroisAgregats = (requetes) => {
  const vus = comptesDesRpc(requetes).map(x => x.nom)
  for (const attendu of ['revenus_du_mois', 'revenus_hors_mois', 'revenus_calcul_incomplet']) {
    assert.ok(vus.includes(attendu),
      `${attendu} n'a pas ete appele : le bloc des revenus n'a pas tourne, `
      + `donc les controles de cloisonnement portent sur une liste vide (vus : ${vus.join(', ') || 'aucun'})`)
  }
}

test('LE TEST QUI COMPTE : le compte lu est celui de la GARDE, jamais celui de la requete', async () => {
  // Une fuite d'une ligne : `req.query.compte` au lieu de `garde.accountUserId`.
  // C'est la forme exacte de plusieurs des dix fuites du chantier droits.
  const { requetes } = await banc({ titulaire: true })()
  const sansCompte = requetes.filter(r =>
    !r.rpc && !TABLES_SANS_COMPTE.has(r.table) &&
    !r.filtres.some(f => f[0] === 'eq' && f[1] === 'user_id'))
  assert.deepEqual(sansCompte.map(r => r.table), [],
    'une lecture part SANS `user_id` : avec la cle de service, elle lit toute la base')
  const mauvais = requetes.filter(r =>
    r.filtres.some(f => f[0] === 'eq' && f[1] === 'user_id' && f[2] !== TITULAIRE))
  assert.deepEqual(mauvais.map(r => r.table), [], 'une lecture porte un autre compte')
  // Les agregats, par leurs parametres.
  exigerLesTroisAgregats(requetes)
  exigerLeMois(requetes)
  assert.deepEqual(rpcSansCompte(requetes), [],
    'un agregat part SANS `p_user_id` : c est sa SEULE borne, la cle de service contourne la RLS')
  assert.deepEqual(rpcAutreCompte(requetes, TITULAIRE), [],
    'un agregat porte un autre compte que celui de la garde')
})

test("LE TEST QUI COMPTE : le nom du voyageur exige `reservations`, et la colonne n'est pas meme demandee", async () => {
  // ⚠ LA REGLE EST CELLE DE `api/avis.js`, DEJA TRANCHEE POUR LES DATES DE
  // SEJOUR : « le CONTENU de l'avis reste sous `avis` ; le SEJOUR qu'il designe
  // suit `reservations` ». Un nom de voyageur dit QUI occupait le logement.
  // ⚠ ET LA COLONNE N'EST PAS SELECTIONNEE : une donnee qu'on ne demande pas a
  // la base ne peut pas fuiter plus tard par un oubli d'affichage. C'est le
  // CABLAGE de cette garde qu'on mesure ici — la revue du 25 octobre 2026 a
  // montre que forcer `avecNom: true` dans l'endpoint laissait les 6284 tests
  // au vert, alors que c'est le seul point ou la garde est posee.
  // ⚠ `statut` ET `is_hidden` SONT DANS LA FIXTURE, et ce n'est pas du
  // remplissage : `avisQuiComptent` les pose en `eq`, et le double compare par
  // egalite stricte — une ligne qui ne les porte pas est ECARTEE, donc le test
  // passerait sur une liste vide sans rien mesurer.
  const lignes = { ota_reviews: [{ id: 'r1', property_id_ref: BULLE_REF, ota: 'airbnb',
    statut: 'confirme', is_hidden: false,
    content_public: 'Sejour parfait', overall_score: 9.6, received_at: jourDeParis() + 'T10:00:00Z',
    guest_name: 'Claire Bernard' }] }

  const sans = await banc({ refs: [BULLE_UUID, BULLE_REF], lignes,
    domaines: TOUS_DOMAINES.filter(d => d !== 'reservations') })()
  const qSans = sans.requetes.find(r => r.table === 'ota_reviews')
  assert.ok(qSans, 'les avis ne sont pas lus')
  // ⚠ UN TEST QUI MESURE UNE LISTE VIDE NE MESURE RIEN : si la fixture ne
  // traverse pas le double, toutes les assertions qui suivent passent pour de
  // mauvaises raisons.
  assert.strictEqual((sans.corps.derniers_avis || []).length, 1,
    'la fixture ne traverse pas le double : le reste du test ne prouve rien')
  assert.ok(!/guest_name/.test(qSans.select || ''),
    'la colonne `guest_name` est demandee sans le droit `reservations`')
  assert.strictEqual((sans.corps.derniers_avis[0] || {}).voyageur, null,
    'le nom du voyageur descend sans le droit `reservations`')
  assert.ok(!JSON.stringify(sans.corps).includes('Bernard'),
    'le nom COMPLET traverse la reponse')

  const avec = await banc({ refs: [BULLE_UUID, BULLE_REF], lignes })()
  const qAvec = avec.requetes.find(r => r.table === 'ota_reviews')
  assert.match(qAvec.select || '', /guest_name/)
  assert.strictEqual(avec.corps.derniers_avis[0].voyageur, 'Claire B.',
    'le serveur doit descendre « Claire B. », jamais le nom complet')
  assert.ok(!JSON.stringify(avec.corps).includes('Bernard'),
    'le nom COMPLET traverse la reponse meme avec le droit')
})

test("LE TEST QUI COMPTE : une lecture d'avis EN ECHEC rend `null`, jamais une liste vide", async () => {
  // ⚠ CONSTAT DE LA REVUE DU 25 OCTOBRE 2026 : le contrat de la VUE etait
  // garde (elle distingue `null` de `[]`), celui de l'ENDPOINT ne l'etait pas.
  // Remplacer `return null` par `return []` passait les 6284 tests, et l'hote
  // lisait « Pas encore d'avis sur 30 jours » la ou la lecture avait plante —
  // la phrase que le module cite lui-meme comme le defaut a eviter.
  // ⚠ Et `indisponibles` n'est PAS lu par la page : `derniers_avis: null` est
  // le seul signal qui lui reste.
  const { corps } = await banc({ titulaire: true, pannes: ['ota_reviews'] })()
  assert.strictEqual(corps.derniers_avis, null,
    'une panne de lecture est rendue comme « aucun avis »')
  assert.ok(corps.indisponibles.includes('derniers_avis'),
    'la panne n est pas annoncee')
})

test('LE TEST QUI COMPTE : sur un compte DELEGUE aussi, le compte lu est celui de la garde', async () => {
  // ⚠ CE TEST MANQUAIT, ET SON ABSENCE RENDAIT LE PRECEDENT AVEUGLE (constat
  // GRAVE de la revue de l'etape 2, 25 octobre 2026). Celui du dessus tourne
  // avec `titulaire: true` : l'appelant EST le compte lu, donc
  // `contexte.userId` et le compte consulte valent la meme chose, et toute
  // confusion des deux reste invisible. Mesure de la revue : remplacer
  // `userId: compte` par `userId: contexte.userId` dans la lecture des avis
  // laissait les 6284 tests au vert, et la requete partait avec le `user_id`
  // du MEMBRE — donc la reponse portait les avis d'un autre compte.
  //
  // Ici les deux valeurs different par construction, et l'assertion porte sur
  // TOUTES les tables : le bloc ajoute demain est couvert sans qu'on pense a
  // le nommer.
  const { requetes } = await banc({ refs: [BULLE_UUID, BULLE_REF] })()
  const sansCompte = requetes.filter(r =>
    !r.rpc && !TABLES_SANS_COMPTE.has(r.table) &&
    !r.filtres.some(f => f[0] === 'eq' && f[1] === 'user_id'))
  assert.deepEqual(sansCompte.map(r => r.table), [],
    'une lecture part SANS `user_id` : avec la cle de service, elle lit toute la base')
  const mauvais = requetes.filter(r =>
    r.filtres.some(f => f[0] === 'eq' && f[1] === 'user_id' && f[2] !== TITULAIRE))
  assert.deepEqual(mauvais.map(r => r.table), [],
    'une lecture porte le compte de l APPELANT au lieu du compte CONSULTE')
  // Les agregats, par leurs parametres.
  exigerLesTroisAgregats(requetes)
  exigerLeMois(requetes)
  assert.deepEqual(rpcSansCompte(requetes), [],
    'un agregat part SANS `p_user_id` : c est sa SEULE borne, la cle de service contourne la RLS')
  assert.deepEqual(rpcAutreCompte(requetes, TITULAIRE), [],
    'un agregat porte un autre compte que celui de la garde')
})

test("LE TEST QUI COMPTE : les biens ARCHIVES quittent l accueil", async () => {
  // ⚠ AVANT CE FILTRE, AUCUN ENDPOINT D ECRAN NE JUGEAIT D UN ETAT D ACTIVITE
  // (mesure du 30 octobre 2026) : un bien que le provider avait supprime
  // restait dans la liste, dans les tuiles et dans le selecteur, et l'hote
  // n'avait aucun moyen de l'en retirer. Lot « archiver un bien », etape 3.
  // ⚠ ON ASSERTE LE FILTRE, PAS LE RESULTAT. Le double rend ses lignes sans
  // regarder `archive_le` — comme la plupart des doubles de ce fichier —, donc
  // seule la QUESTION posee a la base prouve la coupure. Un test qui lirait la
  // liste rendue resterait vert sans le filtre.
  const { requetes } = await banc({ titulaire: true })()
  const lectures = requetes.filter(r => r.table === 'properties')
  assert.ok(lectures.length, `aucune lecture de properties : ${requetes.map(r => r.table).join(', ')}`)
  // ⚠ DEUX LECTURES, ET ELLES DISENT L'INVERSE L'UNE DE L'AUTRE. Celle des
  // biens VIVANTS ecarte les archives ; celle des ARCHIVES les demande — elle
  // existe pour que le tableau des revenus garde leur ligne (constat 1 de la
  // revue de 26339835 : sans elle, le bandeau du mois annoncait plus que la
  // somme de ses lignes). Exiger le meme filtre partout ferait rougir la
  // seconde, qui est le correctif.
  const vivants = lectures.filter(r => r.filtres.some(f => f[0] === 'is' && f[1] === 'archive_le' && f[2] === null))
  const archives = lectures.filter(r => r.filtres.some(f => f[0] === 'not' && f[1] === 'archive_le'))
  assert.strictEqual(vivants.length + archives.length, lectures.length,
    'une lecture des biens de l accueil ne se prononce PAS sur l archive : '
    + `${JSON.stringify(lectures.map(r => r.filtres))}`)
  assert.ok(vivants.length >= 1, 'aucune lecture n ecarte les biens archives')
  assert.strictEqual(archives.length, 1,
    `${archives.length} lecture(s) des biens archives au lieu d une seule`)
  // Et les deux restent bornees au compte.
  for (const r of lectures) {
    assert.ok(r.filtres.some(f => f[0] === 'eq' && f[1] === 'user_id'),
      `une lecture des biens n est pas bornee au compte : ${JSON.stringify(r.filtres)}`)
  }
})

// ─── Sous-lot 4d, etape 3 : les dates d'evenement a preciser ─────────────────
test('LE TEST QUI COMPTE : les dates a preciser — probables, rappel arrive, periode PAS FINIE, bien VIVANT, du compte de la garde', async () => {
  // ⚠ DATES RELATIVES (constat T4 de la review) : le code borne sur le jour de
  // Paris, une fixture figee aurait vieilli avec lui.
  const jour = jourDeParis(0)
  const demain = jourDeParis(1)
  const debut = jourDeParis(40)
  const fin = jourDeParis(55)
  const ev = (o) => ({ id: `ev-${Math.random()}`, property_id: BULLE_UUID, nom: 'Festival', date_debut: debut,
    date_fin: fin, dates_probables: true, rappel_le: jour, ...o })
  const lignes = {
    properties: [
      { id: BULLE_UUID, name: 'La bulle', archive_le: null },
      { id: AUTRE_UUID, name: 'Colomiers', archive_le: '2026-11-01T00:00:00Z' }
    ],
    yield_events: [
      ev({ id: 'due' }),
      ev({ id: 'demain', rappel_le: demain }),
      ev({ id: 'connue', dates_probables: false }),
      ev({ id: 'archive', property_id: AUTRE_UUID }),
      ev({ id: 'autre-compte', user_id: MEMBRE }),
      // Une periode finie sans avoir ete resserree ne sonne plus (constat B1).
      ev({ id: 'finie', date_debut: jourDeParis(-20), date_fin: jourDeParis(-1), rappel_le: jourDeParis(-60) })
    ]
  }
  const { corps, requetes } = await banc({ titulaire: true, lignes })()
  assert.deepEqual(corps.dates_a_preciser, [{ id: 'due', property_id: BULLE_UUID, nom: 'Festival',
    debut, fin, rappel_le: jour }])
  const lecture = requetes.find(r => r.table === 'yield_events')
  assert.ok(lecture.filtres.some(f => f[0] === 'eq' && f[1] === 'user_id' && f[2] === TITULAIRE), 'bornee au compte de la garde')
  assert.ok(lecture.limite > 0, 'une lecture plafonnee')
  // ⚠ LE BIEN VIVANT SE VERIFIE PAR UNE QUESTION A LA BASE, pas par la liste rendue.
  const vivants = requetes.filter(r => r.table === 'properties' &&
    r.filtres.some(f => f[0] === 'in' && f[1] === 'id' && f[2].includes(AUTRE_UUID)))
  assert.ok(vivants.some(r => r.filtres.some(f => f[0] === 'is' && f[1] === 'archive_le' && f[2] === null)),
    'les biens archives ne sont pas ecartes des dates a preciser')
  // Rien a preciser : une seule lecture, pas celle des biens.
  const vide = await banc({ titulaire: true, lignes: { ...lignes, yield_events: [] } })()
  assert.deepEqual(vide.corps.dates_a_preciser, [])
  assert.equal(vide.requetes.filter(r => r.table === 'yield_events').length, 1)
})

test('LE TEST QUI COMPTE : une lecture des dates a preciser en ECHEC rend `null` et se nomme', async () => {
  const { corps } = await banc({ titulaire: true, pannes: ['yield_events'] })()
  assert.strictEqual(corps.dates_a_preciser, null)
  assert.ok(corps.indisponibles.includes('dates_a_preciser'))
})

test("LE TEST QUI COMPTE : l accueil REND la liste des biens archives", async () => {
  // ⚠ CONSTAT 1 DE LA REVUE DE 26339835, ET C'ETAIT UN DEFAUT D'ARGENT. La RPC
  // `revenus_du_mois` n'a AUCUN filtre d'archive : les euros d'un bien archive
  // restent dans le total du bandeau. Ecarte de `biens` sans etre rendu
  // ailleurs, il n'avait ni ligne pour les porter ni reserve pour les
  // expliquer — `revenus_hors_mois` ne compte que les sejours rattaches a AUCUN
  // bien, et un bien archive en est un. Le bandeau annoncait donc plus que la
  // somme de ses lignes, en silence.
  // ⚠ ET LA LISTE EST SEPAREE : la descendre dans `biens` ramenerait le bien
  // dans les tuiles, le selecteur et les indicateurs, que l'etape 3 nettoie.
  const { corps, requetes } = await banc({ titulaire: true })()
  assert.ok('biens_archives' in corps,
    `l accueil ne rend pas la liste des biens archives : ${Object.keys(corps).join(', ')}`)
  // ⚠ UN TABLEAU, PAS `null`. C'est la difference entre « lu, et il n'y en a
  // aucun » et « jamais demande » : la premiere forme fait rendre sa ligne au
  // bien archive, la seconde laisse le bandeau annoncer plus que ses lignes.
  // Une assertion qui accepterait `null` passerait sur une lecture supprimee.
  assert.ok(Array.isArray(corps.biens_archives),
    `la liste des archives vaut ${JSON.stringify(corps.biens_archives)} : la lecture n a pas eu lieu`)
  // Et la lecture existe vraiment, avec le filtre qui la distingue.
  const lectureArchives = requetes.filter(r => r.table === 'properties'
    && r.filtres.some(f => f[0] === 'not' && f[1] === 'archive_le'))
  assert.strictEqual(lectureArchives.length, 1,
    `${lectureArchives.length} lecture(s) des biens archives au lieu d une`)
})

test('le titulaire n est borne par aucun perimetre, et les notes le savent', async () => {
  const { requetes, notesVues } = await banc({ titulaire: true })()
  for (const r of requetes) {
    assert.deepEqual(bornes(r), [],
      `${r.table} est borne alors que le titulaire voit tout son compte`)
  }
  assert.strictEqual(notesVues.length, 1)
  assert.strictEqual(notesVues[0].refs, null, 'les notes du titulaire sont bornees a tort')
})

// ─── 2. LE MEMBRE RESTREINT ───────────────────────────────────────────────────

test('LE TEST QUI COMPTE : CHAQUE lecture du membre restreint est bornee a ses biens', async () => {
  // ⚠ L'ASSERTION EST « TOUTES », PAS « CELLES QUE J'AI PENSE A CITER ».
  // Une liste nominative de tables vieillit mal : le bloc ajoute demain n'y
  // serait pas, et le test resterait vert en laissant fuiter la nouvelle
  // lecture. On exige donc que toute requete sur une table a bien porte sa
  // borne, et on ne nomme que les EXCEPTIONS, avec leur raison.
  const refs = [BULLE_UUID, BULLE_REF]
  const { requetes, notesVues } = await banc({ refs })()
  // ⚠ ET LES NOTES AUSSI, QUI PARTENT PAR UN AUTRE MODULE. `notesDuPerimetre`
  // porte sa propre requete : la borne ne passe pas par `bornerRef`, elle
  // passe par son argument `refs`. Un `refs: null` ici donnerait au membre la
  // note moyenne de TOUS les biens du compte — un chiffre, pas une liste, donc
  // rien a l'ecran ne trahirait la fuite.
  assert.strictEqual(notesVues.length, 1, 'les notes ne sont pas lues')
  assert.deepEqual(notesVues[0].refs, refs.map(String),
    'les notes du membre ne sont pas bornees a ses biens')
  assert.strictEqual(notesVues[0].userId, TITULAIRE, 'les notes sont lues sur un autre compte')
  // `access_codes` est borne par le couple bien + reservation, pas par le
  // perimetre : ses reservations viennent deja d'une lecture bornee.
  // ⚠ LES AGREGATS SE CONTROLENT A PART, PAR LEUR PARAMETRE `p_refs`. La borne
  // d'une fonction SQL n'est pas un `.in(colonne, ...)` : c'est un tableau
  // d'UUID passe en argument, et la fonction fait le `= any(p_refs)` en base.
  // Le chercher par `bornes()` rendait « part SANS borne de bien » sur les
  // trois agregats — un rouge juste sur une cause fausse, exactement ce que ce
  // fichier raconte deja pour la lecture des avis.
  //
  // ⚠ ET C'EST DU TEXTE CONTRE DE L'UUID QU'IL FAUT SE GARDER ICI. Le
  // perimetre existe sous deux formes — `refsUuid` et `refsTexte` — et les
  // fonctions comparent des `uuid`. Passer les cles PROVIDER ne rendrait pas
  // une erreur : `property_uuid = any('{...texte...}')` ne correspondrait a
  // AUCUNE ligne, donc un ecran a zero euro pour le membre delegue SEULEMENT.
  // Invisible en recette sur un compte titulaire.
  exigerLesTroisAgregats(requetes)
  const UUID_SEUL = refs.filter(x => EST_UUID.test(String(x))).map(String)
  for (const r of requetes.filter(x => x.rpc)) {
    const passe = r.params.p_refs
    assert.ok(Array.isArray(passe),
      `${r.rpc} part avec p_refs = ${JSON.stringify(passe)} : le membre y verrait tout le compte`)
    assert.deepEqual(passe.map(String), UUID_SEUL,
      `${r.rpc} est borne sur une autre liste que le perimetre du membre, en UUID`)
  }

  const aExaminer = requetes.filter(r => !r.rpc && !TABLES_SANS_COMPTE.has(r.table))
  assert.ok(aExaminer.length >= 8, `seulement ${aExaminer.length} lectures observees`)
  for (const r of aExaminer) {
    const b = bornes(r)
    assert.ok(b.length >= 1,
      `${r.table} part SANS borne de bien : le membre y verrait tout le compte`)
    for (const [, colonne, valeurs] of b) {
      // ⚠ LA FORME ATTENDUE DEPEND DE LA COLONNE, et l'exiger identique
      // partout etait la version qui figeait le bug : sur `properties.id`, une
      // ref provider numerique ne restreint pas la requete, elle la DETRUIT.
      assert.deepEqual(valeurs, borneAttendue(r.table, colonne, refs),
        `${r.table}.${colonne} est bornee sur une autre liste que le perimetre du membre`)
    }
  }
})

test('les messages des arrivees proches sont bornes aux reservations en main', async () => {
  // Ce bloc ne porte pas de `property_id` : il est borne par `booking_id`, et
  // ces identifiants viennent de `bookings_snapshot`, deja borne. La garantie
  // est donc qu'il ne part JAMAIS sans l'une des deux bornes.
  const refs = [BULLE_UUID, BULLE_REF]
  const { requetes } = await banc({ refs, lignes: {
    bookings_snapshot: [{ booking_id: 'B1', property_id: BULLE_REF,
      snapshot: { arrival: jourDeParis(), status: 'confirmed' } }]
  } })()
  const msgs = requetes.filter(r => r.table === 'messages')
  assert.ok(msgs.length >= 1, 'aucune lecture de messages')
  for (const r of msgs) {
    assert.ok(bornes(r).length,
      'une lecture de messages part sans borne de BIEN : le membre y verrait tout le compte')
  }
  // ⚠ LA PREUVE DE TRANSMISSION EXIGE LES DEUX BORNES, ET MA PREMIERE VERSION
  // ACCEPTAIT L'UNE OU L'AUTRE (`parBien.length || parResa.length`) : retirer
  // la borne de bien de cette lecture ne faisait donc rougir personne — la
  // contre-epreuve par mutation l'a montre, et c'etait exactement le constat
  // de la review.
  // Un identifiant de reservation Beds24 est numerique et n'est unique QUE par
  // bien : reutilise sur un autre logement du meme compte, il melangeait les
  // messages sortants de cet autre logement dans le sac de celui-ci. Si l'un
  // d'eux contenait les chiffres du code bornes par des non-chiffres (un prix,
  // un autre code de porte), `verdictDuCode` rendait « transmis » pour une
  // arrivee dont le code n'a jamais ete envoye : l'hote ne fait pas l'envoi
  // manuel, et le voyageur arrive devant une porte fermee.
  const preuve = msgs.filter(r => r.filtres.some(f => f[0] === 'in' && f[1] === 'booking_id'))
  assert.strictEqual(preuve.length, 1, 'la preuve de transmission ne se lit plus')
  assert.ok(bornes(preuve[0]).length,
    'la preuve de transmission part sans borne de BIEN')
  assert.ok(preuve[0].filtres.some(f => f[0] === 'eq' && f[1] === 'direction' && f[2] === 'outbound'),
    'la preuve de transmission ne se limite plus aux messages SORTANTS')
  const codes = requetes.filter(r => r.table === 'access_codes')
  assert.ok(codes.length >= 1, 'les codes ne sont plus lus')
  for (const r of codes) {
    assert.ok(r.filtres.some(f => f[0] === 'in' && f[1] === 'booking_id'),
      'les codes partent sans borne de reservation')
    // ⚠ ET LE BIEN AUSSI, AJOUTE AU LOT (b). Les identifiants Beds24 sont
    // numeriques et sans unicite globale, et cette table n'a pas de `user_id`
    // renseigne : sans le bien, la ligne d'un autre compte portant le meme
    // numero traversait le reseau avant d'etre ecartee en memoire.
    assert.ok(r.filtres.some(f => f[0] === 'in' && f[1] === 'property_id'),
      'les codes partent sans borne de BIEN : un identifiant partage fuiterait')
  }
})

// ─── 3. LE PERIMETRE VIDE ─────────────────────────────────────────────────────

test('LE TEST QUI COMPTE : un perimetre VIDE rend un ecran vide, jamais l ecran complet', async () => {
  // ⚠ C'EST LE PIEGE QUI A COUTE LE PLUS CHER A CE DEPOT. `[]` n'est pas
  // `null` : le premier veut dire « aucun bien », le second « tous ». Un
  // `if (refs) borner()` laisse le perimetre vide SANS filtre — donc tout le
  // compte visible, au membre qui a le moins de droits.
  const { requetes, corps } = await banc({ refs: [] })()
  assert.strictEqual(corps.perimetre_vide, true, 'l ecran ne dit pas que le perimetre est vide')
  const tables = requetes.map(r => r.table)
  assert.deepEqual(tables, [],
    'un perimetre vide interroge quand meme la base : ' + tables.join(', '))
  assert.deepEqual(corps.biens, [])
  assert.deepEqual(corps.taches, [])
  assert.deepEqual(corps.alarmes, [])
  // ⚠ `arrivees` NE PART PLUS DANS LA REPONSE : elle emportait le snapshot
  // INTEGRAL du voyageur (courriel, telephone, nom, montant) pour 200
  // reservations, vers un navigateur qui ne la lisait nulle part. On garde son
  // COMPTE, et il doit valoir zero.
  assert.strictEqual(corps.arrivees_nombre, 0)
  assert.deepEqual(corps.conversations, [])
  // Les compteurs valent ZERO — un fait vrai : il n'a aucun bien. Pas `null`,
  // qui dirait « indisponible », et surtout pas le compte du titulaire.
  assert.deepEqual(corps.fait_pour_vous.menages, 0)
  assert.deepEqual(corps.fait_pour_vous.surreservation, 0)
})

// ─── 4. UN DROIT REFUSE ───────────────────────────────────────────────────────

test('LE TEST QUI COMPTE : un domaine refuse n interroge meme pas sa table', async () => {
  // Le masquage par droit ne suffit jamais (regle absolue de CLAUDE.md) : la
  // garde SERVEUR est ici, et elle se mesure a ce qui ne part pas en requete.
  const refs = [BULLE_UUID, BULLE_REF]
  // ⚠ L'ALARME DE SURRESERVATION EST SOUS `reservations`, PAS `reglages` —
  // ET CE TEST DISAIT L'INVERSE, PARCE QUE L'ENDPOINT LE DISAIT. Le droit de
  // lecture doit etre celui de l'endpoint qui l'ACQUITTE
  // (`api/incidents-acquitter.js` : « une surreservation est un conflit de
  // reservations »), sinon il bouge dans les deux sens : un profil
  // `proprietaire` (`reservations: read`, `reglages: none`) perdait ses
  // alarmes alors que la page lui montre le bouton d'acquittement, et un
  // membre `reglages: read` / `reservations: none` recevait le detail de
  // l'incident — nom du bien, nuits en conflit, identifiants des reservations.
  // ⚠ `ota_reviews` A ETE AJOUTEE LE 25 OCTOBRE 2026 (constat GRAVE de la revue
  // de l'etape 2 du lot Aujourd'hui V5). Le bloc « Derniers avis » lit cette
  // table DIRECTEMENT, et la liste ci-dessous ne la nommait pas : retirer la
  // garde `if (!droits.avis) return null` de l'endpoint laissait les 6284 tests
  // au vert, pendant qu'un membre SANS le droit `avis` recevait les
  // commentaires ET le prenom du voyageur. Seul le masquage restait — la
  // classe de defaut que CLAUDE.md enregistre trois fois.
  const cas = [
    ['messages', ['agent_tasks', 'messages']],
    // `yield_events` aussi : la carte des dates a preciser mene a la page des
    // evenements, qui exige `reservations` (constat M5 de la review de 4d-3).
    ['reservations', ['automation_incidents', 'yield_events']],
    ['avis', ['ota_reviews']],
    // Sous-lot 4d, etape 3 : les dates d'evenement a preciser sont sous
    // `reglages`, le droit de l'ecran des evenements.
    ['reglages', ['yield_events']]
  ]
  for (const [domaine, interdites] of cas) {
    const garde = TOUS_DOMAINES.filter(d => d !== domaine)
    const { requetes, corps, notesVues } = await banc({ refs, domaines: garde })()
    assert.ok(corps.refuses.includes(domaine), `${domaine} n est pas annonce comme refuse`)
    for (const t of interdites) {
      assert.ok(!requetes.some(r => r.table === t),
        `${domaine} refuse, et ${t} est pourtant interrogee`)
    }
    if (domaine === 'avis') {
      assert.strictEqual(notesVues.length, 0, 'les notes sont lues sans le droit `avis`')
      assert.strictEqual(corps.notes, null, 'les notes refusees ne valent pas zero')
      // ⚠ `null`, PAS `[]`. Une liste vide dirait « cet hote n'a pas d'avis »
      // a qui n'a pas le droit de le savoir — et l'ecran afficherait « Pas
      // encore d'avis sur 30 jours » au lieu de ne rien montrer.
      assert.strictEqual(corps.derniers_avis, null,
        'les derniers avis refuses ne valent pas une liste vide')
    }
    if (domaine === 'reservations') {
      assert.strictEqual(corps.alarmes, null, 'les alarmes refusees valent une liste vide')
      assert.strictEqual(corps.fait_pour_vous.surreservation, null,
        'le compteur de surreservation se lit sans le droit `reservations`')
    }
    if (domaine === 'reglages') {
      assert.strictEqual(corps.dates_a_preciser, null, 'des dates a preciser refusees ne valent pas « aucune »')
    }
    if (domaine === 'messages') {
      assert.strictEqual(corps.taches, null, 'les taches refusees valent une liste vide')
      assert.strictEqual(corps.conversations, null)
      assert.strictEqual(corps.etats_arrivee, null)
      assert.strictEqual(corps.fait_pour_vous.messages_ia, null)
    }
  }
})

test('LE TEST QUI COMPTE : `price_display_log` ne se lit que pour le TITULAIRE', async () => {
  // Sa RLS est `user_id = auth.uid()` : elle ne connait pas la delegation. La
  // cle de service la contourne, donc le droit se verifie ici — et un membre,
  // meme avec tous les domaines en lecture, n'y a pas acces.
  const { requetes, corps } = await banc({ refs: [BULLE_UUID, BULLE_REF] })()
  assert.ok(!requetes.some(r => r.table === 'price_display_log'),
    'un membre delegue lit `price_display_log`, dont la RLS ne connait que le titulaire')
  assert.strictEqual(corps.fait_pour_vous.prix, null, 'le compteur prix vaut un nombre pour un membre')
  const t = await banc({ titulaire: true })()
  assert.ok(t.requetes.some(r => r.table === 'price_display_log'),
    'le titulaire ne lit plus son propre journal de prix')
})

// ─── 5. LA REPONSE, AU TAMIS ──────────────────────────────────────────────────

test('LE TEST QUI COMPTE : aucune reference hors perimetre dans la reponse', async () => {
  // ⚠ LE TAMIS PORTE SUR LE JSON RENDU, PAS SUR LES REQUETES. Les deux se
  // trompent differemment : une requete peut etre bornee et la reponse porter
  // quand meme une donnee d'un autre bien (un assemblage en memoire, une
  // jointure a la main). On relit donc la sortie.
  const refs = [BULLE_UUID, BULLE_REF]
  const jour = jourDeParis()
  const { corps } = await banc({ refs, lignes: {
    // La base rend EXPRES des lignes des deux biens — comme si une borne
    // manquait : si l'endpoint les recopie, le tamis le dira.
    properties: [{ id: BULLE_UUID, name: 'La bulle' }, { id: AUTRE_UUID, name: 'Interdit' }],
    agent_tasks: [{ id: 1, property_id: BULLE_REF, status: 'pending', guest_name: 'Chez moi' },
      { id: 2, property_id: AUTRE_REF, status: 'pending', guest_name: 'Interdit' }],
    bookings_snapshot: [
      { booking_id: 'B1', property_id: BULLE_REF, snapshot: { arrival: jour } },
      { booking_id: 'B2', property_id: AUTRE_REF, snapshot: { arrival: jour } }
    ]
  } })()
  const json = JSON.stringify(corps)
  assert.ok(!json.includes(AUTRE_UUID), 'l UUID d un bien hors perimetre est dans la reponse')
  assert.ok(!json.includes('Interdit'), 'le nom d un bien hors perimetre est dans la reponse')
})

// ─── La forme de l endpoint ───────────────────────────────────────────────────

test('seul GET est accepte, et l en-tete prive est pose AVANT le refus', async () => {
  // L'en-tete prive vient de la garde, donc avant tout : un 405 ne doit pas
  // sortir sans lui — c'est un cache partage qui le retiendrait sinon.
  const { res } = await banc({ titulaire: true, methode: 'POST' })()
  assert.deepEqual(res.codes, [405])
  assert.strictEqual(res.entetes.allow, 'GET')
})

test('le cout s annonce : `Server-Timing` et le bloc `cout`', async () => {
  const { res, corps } = await banc({ titulaire: true })()
  // ⚠ `db;dur` ET `calc;dur`, exigees par la spec §7.2 : c'est la coupe qui
  // attribue une reponse lente a la base ou au JavaScript. Et `desc` annonce
  // son compte comme un PLANCHER, parce que deux appels ne se comptent pas
  // exactement (`etatMenage` a son propre client, `notesDuPerimetre` pagine).
  const st = res.entetes['server-timing'] || ''
  assert.match(st, /db;dur=\d+/, 'la part BASE manque')
  assert.match(st, /calc;dur=\d+/, 'la part CALCUL manque')
  assert.match(st, /total;dur=\d+/)
  // ⚠ « ORDRE DE GRANDEUR », PAS « PLANCHER » — ET J'AVAIS ECRIT « plancher ».
  // Le mot etait faux dans l'autre sens : `LECTURES_ETAT_MENAGE = 4` est un
  // MAJORANT (la fonction a trois sorties anticipees), donc le compte peut
  // aussi SURESTIMER. Un instrument pose pour designer la cause ne doit pas
  // mentir sur son propre sens d'erreur.
  assert.match(st, /desc="\d+ req \(ordre de grandeur\)"/,
    'le compte de requetes doit annoncer son incertitude')
  assert.ok(Number.isInteger(corps.cout.requetes) && corps.cout.requetes > 0)
  assert.ok(typeof corps.calcule_le === 'string' && corps.calcule_le.endsWith('Z'),
    'l heure du calcul est exigee par la regle d architecture')
})

test('une panne de lecture se NOMME, elle ne devient pas une liste vide', async () => {
  // Regle de restitution du depot : un `null` s'affiche « non calculable » avec
  // son motif. Une liste vide dirait « rien a traiter », un FAIT.
  const { corps } = await banc({ titulaire: true, pannes: ['agent_tasks', 'automation_incidents'] })()
  assert.strictEqual(corps.taches, null)
  assert.strictEqual(corps.alarmes, null)
  assert.ok(corps.indisponibles.includes('taches'))
  assert.ok(corps.indisponibles.includes('alarmes'))
})

test('une liste PLAFONNEE le dit, pour que l ecran puisse afficher « 200+ »', async () => {
  // Mesure du 23 octobre 2026 : le compte de Thierry porte 222 taches ouvertes
  // pour un plafond de 200. La liste est donc deja tronquee aujourd'hui.
  const taches = Array.from({ length: 200 },
    (_, i) => ({ id: i, property_id: BULLE_REF, status: 'pending' }))
  const { corps } = await banc({ titulaire: true, lignes: { agent_tasks: taches } })()
  assert.ok(corps.tronquees.includes('taches'),
    'une liste au plafond passe pour complete : l ecran affiche un compte faux avec aplomb')
})

// ─── Les correctifs de la review max, chacun avec sa mesure ───────────────────

test("LE TEST QUI COMPTE : le jour et le lendemain ne se confondent JAMAIS, meme au changement d'heure", async () => {
  // ⚠ CE DEFAUT SE DECLENCHAIT DEUX JOURS APRES LE COMMIT DU LOT.
  // `jourParis` ajoutait `n * 86400000` ms, alors que son propre commentaire
  // promettait « jamais un pas de 24 h ». Le 24 octobre 2026 a 22 h 30 UTC
  // (Paris 25 octobre 00 h 30, jour de 25 heures), `jour` et `demain` valaient
  // tous deux « 2026-10-25 » : la fenetre des arrivees devenait UN seul jour,
  // et aucune arrivee du 26 n'avait d'etat de code — donc aucune invite
  // « Envoyer le code » pour le voyageur du lendemain.
  // Au printemps, le miroir : le 27 mars 2027, `demain` sautait au 29.
  for (const [instant, jour, demain] of [
    ['2026-10-24T22:30:00Z', '2026-10-25', '2026-10-26'],   // recul de l'heure
    // ⚠ A 22 h 30 UTC le 27 mars 2027, Paris est encore a UTC+1 : la date
    // civile est le 27, et le lendemain le 28. L'ancien code rendait 27 et
    // **29** — il SAUTAIT le 28, le jour de 23 heures.
    ['2027-03-27T22:30:00Z', '2027-03-27', '2027-03-28'],   // avance de l'heure
    ['2026-12-31T23:30:00Z', '2027-01-01', '2027-01-02']    // passage d'annee
  ]) {
    const { corps, requetes } = await banc({ titulaire: true, instant })()
    assert.strictEqual(corps.jour, jour, `jour faux a ${instant}`)
    const arr = requetes.find(r => r.table === 'bookings_snapshot')
    const bornes = arr.filtres.filter(f => f[1] === 'snapshot->>arrival')
    assert.deepEqual(bornes.map(f => f[2]).sort(), [demain, jour].sort(),
      `la fenetre des arrivees n est pas [${jour}, ${demain}] a ${instant}`)
  }
})

test('LE TEST QUI COMPTE : les fils se lisent en PAGES, parce que PostgREST coupe a 1000', async () => {
  // ⚠ MESURE DU 23 OCTOBRE 2026 : 1843 lignes `messages` reelles, et
  // `.limit(5000)` en rendait 1000. `db-max-rows` coupe SANS erreur, donc mon
  // drapeau `length >= 5000` ne pouvait jamais se lever : la liste etait deja
  // tronquee ce jour-la, en silence. Consequence a l'ecran : une arrivee dont
  // les messages tombaient hors des 1000 lus renvoyait vers la fiche du bien
  // au lieu de sa conversation, differemment a chaque rechargement.
  // Apres correctif, le titulaire de production passe de 137 a 221 fils.
  const { requetes, corps } = await banc({ titulaire: true, pages: { messages: 2 } })()
  const lectures = requetes.filter(r => r.table === 'messages' && r.limite === 1000)
  assert.strictEqual(lectures.length, 3,
    `${lectures.length} lecture(s) paginees de fils : la pagination ne tourne pas`)
  // ⚠ PAR CURSEUR, PAS PAR DECALAGE. `messages.id` est un `gen_random_uuid()`
  // et `.range` se traduit en `offset` : un message insere entre deux pages
  // prend une cle aleatoire qui peut tomber DANS la page deja lue, toutes les
  // lignes suivantes glissent d'un rang, et celle de l'index 1000 n'est jamais
  // rendue. Son fil manque alors de `conversations`, donc l'arrivee renvoie
  // vers la fiche du bien au lieu de la conversation — differemment a chaque
  // rechargement. Un ordre stable est NECESSAIRE mais pas suffisant.
  for (const r of lectures) {
    assert.ok((r.ordres || []).some(o => o[0] === 'id' && o[1] === true),
      'une page de fils n est pas ordonnee par `id` croissant : deux pages peuvent se recouvrir')
    assert.strictEqual(r.plage, undefined,
      'la pagination est repassee a `.range()` (decalage) : une ligne peut etre sautee')
  }
  assert.deepEqual(lectures.slice(1).map(r => !!r.filtres.find(f => f[0] === 'gt' && f[1] === 'id')),
    [true, true], 'les pages suivantes ne portent pas de curseur `.gt(id, dernier)`')
  assert.ok(Array.isArray(corps.conversations) && corps.conversations.length > 1000,
    `${(corps.conversations || []).length} fils : la deuxieme page n a pas ete lue`)
  assert.deepEqual(corps.tronquees, [], 'la troncature est annoncee a tort')

  // Et au-dela du nombre de pages, la troncature SE DIT.
  const bcp = await banc({ titulaire: true, pages: { messages: 99 } })()
  assert.ok(bcp.corps.tronquees.includes('conversations'),
    'au plafond de pages, la liste des fils passe pour complete')
})

test("LE TEST QUI COMPTE : une colonne absente masque la tuile SANS la dire en panne", async () => {
  // Dette 66. `42703` = la migration n'est pas encore collee : la tuile se
  // masque, sans bruit. Toute AUTRE erreur est une panne, et doit se nommer.
  const a = await banc({ titulaire: true,
    erreurs: { messages: { code: '42703', message: 'column origine does not exist' } } })()
  assert.strictEqual(a.corps.fait_pour_vous.messages_ia, null, 'un faux zero est affiche')
  assert.ok(!a.corps.indisponibles.includes('messages_ia'),
    'une colonne pas encore creee est annoncee comme une panne')

  const b = await banc({ titulaire: true,
    erreurs: { messages: { code: '57014', message: 'canceling statement: origine' } } })()
  assert.strictEqual(b.corps.fait_pour_vous.messages_ia, null)
  assert.ok(b.corps.indisponibles.includes('messages_ia'),
    'un timeout dont le message cite « origine » passe pour une colonne absente')
})

test("LE TEST QUI COMPTE : un bloc qui LEVE n'emporte pas les neuf autres", async () => {
  // Dix blocs dans un `Promise.all` : une seule exception rejetait le handler,
  // Vercel rendait 500, et la page degradait TOUT d'un coup — y compris
  // l'alarme de surreservation, qui disparaissait avec le reste. `lireNotes`
  // appelle un module qui leve PAR CONCEPTION, et il etait le seul appel
  // etranger non garde du fichier.
  const { res, corps } = await banc({ titulaire: true, notesLevent: true })()
  assert.deepEqual(res.codes, [200], 'l ecran entier part en 500 pour un bloc')
  assert.strictEqual(corps.notes, null)
  assert.ok(corps.indisponibles.includes('notes'), 'le bloc en echec ne se nomme pas')
  // Et les autres blocs ont bien repondu : c'est toute la conception
  // d'`indisponibles` — un bloc absent n'est pas un ecran absent.
  assert.ok(Array.isArray(corps.biens))
  assert.strictEqual(corps.fait_pour_vous.jours, 7)
  assert.ok(Array.isArray(corps.alarmes), 'l alarme de surreservation est partie avec les notes')
})

test("LE TEST QUI COMPTE : le statut d'une arrivee passe par le LECTEUR CANONIQUE", () => {
  // ⚠ TROISIEME VALEUR POUR CE CHAMP, ET LES DEUX PREMIERES ETAIENT FAUSSES.
  // J'avais ecrit `|| 'confirmed'`, la premiere review a demande `|| null`
  // pour s'aligner sur `api/messages.js`, et la seconde a montre que
  // `api/messages.js` avait TORT :
  //   `lib/bookings-snapshot-status.js` dit « valeur vide/absente -> confirmed
  //   (comportement historique des 5 writers) », et `api/menages.js` filtre par
  //   `isActiveStatus`. Une reservation sans statut EST donc affichee comme
  //   arrivee du jour — mais `arriveesProches` exige `arr && st && …`, donc
  //   `null` la faisait sortir : le voyageur arrive, et l'hote n'a ni etat de
  //   code ni invite « Envoyer le code ».
  // La regle ne se recopie pas, elle s'APPELLE : les deux appelants de
  // `arriveesProches` passent par `readStatus`, qui traduit en plus le
  // vocabulaire brut des providers (`inquiry`, `black` sont des mots Beds24).
  const fs = require('node:fs')
  const path = require('node:path')
  const lu = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8')
  for (const f of ['api/ecran/aujourdhui.js', 'api/messages.js']) {
    const src = lu(f)
    assert.match(src, /require\('[^']*bookings-snapshot-status'\)/,
      `${f} ne charge pas le lecteur canonique du statut`)
    assert.match(src, /status:\s*readStatus\(/,
      `${f} recopie la regle du statut au lieu de l appeler`)
    assert.ok(!/status:[^\n]*\|\|\s*(null|'confirmed')/.test(src),
      `${f} porte encore un defaut de statut en dur`)
  }
  // Et la primitive dit bien ce qu'on attend d'elle.
  const { canonicalStatus } = require('../lib/bookings-snapshot-status')
  assert.strictEqual(canonicalStatus(undefined), 'confirmed',
    'un statut absent doit valoir `confirmed`, sinon l arrivee sort du filtre')
  assert.strictEqual(canonicalStatus(''), 'confirmed')
})

// ─── Les garanties que la contre-epreuve a trouvees SANS AUCUN TEST ──────────

test("LE TEST QUI COMPTE : la preuve « transmis » est cle sur le COUPLE bien + reservation", async () => {
  // ⚠ CETTE GARANTIE N'AVAIT AUCUN TEST, et la contre-epreuve l'a montre :
  // revenir a une cle `booking_id` seule laissait la suite ENTIERE au vert.
  // Un identifiant de reservation Beds24 est numerique et n'est unique QUE par
  // bien : reutilise sur un autre logement du meme compte, il melangeait les
  // messages sortants de cet autre logement dans le sac de celui-ci. Si l'un
  // d'eux contient les chiffres du code bornes par des non-chiffres (un prix,
  // un autre code de porte), le verdict passe a « transmis » pour une arrivee
  // dont le code n'a jamais ete envoye.
  const fs = require('node:fs')
  const path = require('node:path')
  const src = fs.readFileSync(path.join(__dirname, '..', 'api/ecran/aujourdhui.js'), 'utf8')
  const bloc = (src.match(/const parBooking = Object\.create\(null\)[\s\S]*?\n      \}/) || [''])[0]
  assert.ok(bloc, 'le sac des messages sortants a disparu')
  assert.match(bloc, /\$\{String\(m\.property_id\)\}\|\$\{String\(m\.booking_id\)\}/,
    'le sac est cle sur la reservation seule : deux biens partageant un numero se melangent')
  assert.match(src, /parBooking\[`\$\{a\.propertyId\}\|\$\{a\.bookId\}`\]/,
    'la lecture du sac n utilise pas le couple')
  // Et la lecture est ordonnee du PLUS RECENT au plus ancien : avec plus de
  // 1000 sortants sur ces reservations, l'ordre croissant garderait les plus
  // ANCIENS, donc jamais celui qui porte le code.
  const { requetes } = await banc({ titulaire: true, lignes: {
    bookings_snapshot: [{ booking_id: 'B1', property_id: BULLE_REF,
      snapshot: { arrival: jourDeParis(), status: 'confirmed' } }]
  } })()
  const preuve = requetes.find(r => r.table === 'messages'
    && r.filtres.some(f => f[0] === 'in' && f[1] === 'booking_id'))
  assert.ok(preuve, 'la preuve de transmission ne se lit plus')
  assert.deepEqual((preuve.ordres || [])[0], ['sent_at', false],
    'la preuve de transmission n est plus ordonnee du plus RECENT au plus ancien')
})

test("LE TEST QUI COMPTE : une lecture de codes en echec ne rend AUCUN verdict", async () => {
  // ⚠ `indisponibles` ETAIT POUSSE, ET LE CODE CONTINUAIT. `codesParReservation([])`
  // rend `{}`, donc `verdictDuCode(undefined, …)` rendait « aucun » — un
  // verdict DEFINITIF — pour chaque arrivee du jour. La page ne traduit que
  // « cree » en invite « Envoyer le code » : la pastille et l'invite
  // disparaissaient en silence alors qu'un code existe.
  const jour = jourDeParis()
  const arrivee = { bookings_snapshot: [{ booking_id: 'R1', property_id: BULLE_REF,
    snapshot: { arrival: jour, status: 'confirmed' } }] }
  for (const table of ['access_codes', 'messages']) {
    const { corps } = await banc({ titulaire: true, lignes: arrivee, pannes: [table] })()
    assert.strictEqual(corps.etats_arrivee, null,
      `${table} illisible, et un verdict est quand meme rendu : ` + JSON.stringify(corps.etats_arrivee))
    assert.ok(corps.indisponibles.includes('etats_arrivee'),
      `${table} illisible n est pas annonce`)
  }
})

test("LE TEST QUI COMPTE : un perimetre sans cle UUID se DIT, il ne rend pas un ecran vide", async () => {
  // ⚠ LE CORRECTIF DU 22P02 POUVAIT ECHANGER UNE PANNE BRUYANTE CONTRE UN FAUX
  // FAIT SILENCIEUX. `property_ids` et `property_refs` sont deux colonnes
  // distinctes, tenues d'accord par un TRIGGER : si le perimetre ne porte que
  // des cles provider, `refsUuid` vaut `[]` alors que `perimetreVide` est faux.
  // `.in('id', [])` rend alors zero ligne SANS erreur — « vous n'avez aucun
  // logement », affirme, pendant que tous les blocs a cle TEXTE sont remplis.
  const { corps } = await banc({ refs: [BULLE_REF] })()
  assert.strictEqual(corps.biens, null, 'un ecran vide est rendu comme un fait')
  assert.ok(corps.indisponibles.includes('biens'),
    'le perimetre sans cle UUID ne laisse aucune trace')
  assert.strictEqual(corps.perimetre_vide, false, 'le perimetre n est pas vide, il est illisible')
})

test("LE TEST QUI COMPTE : les taches portent les colonnes que la regle de repli LIT", async () => {
  // `shared/aujourdhui.js` garde une tache par `t.departure >= aujourd'hui`
  // quand les sejours ne sont pas lus. Sans la colonne au select, ce repli
  // valait TOUJOURS faux, et « A valider » affichait « aucune tache » — un
  // fait — sur un compte qui en porte 222. Les deux cas du repli laissent
  // justement les sejours vides : un profil `messages: read` / `menages: none`,
  // et tout hote dont `/api/menages` echoue.
  const { requetes } = await banc({ titulaire: true })()
  const r = requetes.find(x => x.table === 'agent_tasks')
  assert.ok(r, 'les taches ne sont plus lues')
  for (const col of ['arrival', 'departure', 'book_id', 'status']) {
    assert.ok(String(r.select).includes(col), `la colonne \`${col}\` manque au select des taches`)
  }
})

test("LE TEST QUI COMPTE : `biens` en echec vaut `null`, jamais une liste vide", async () => {
  const { corps } = await banc({ titulaire: true, pannes: ['properties'] })()
  assert.strictEqual(corps.biens, null,
    'une lecture de biens en echec rend `[]` : l ecran dit « aucun logement », un fait')
  assert.ok(corps.indisponibles.includes('biens'))
})

test("LE TEST QUI COMPTE : les fixtures de ce fichier datent en PARIS, comme le code qu'elles mesurent", () => {
  // ⚠ TROIS ROUGES, MESURES LE 23 OCTOBRE 2026 A 22 H 45 UTC, SUR UN ARBRE
  // DONT LE MEME BLOB RENDAIT `fail 0` A 14 H 50 LE MEME JOUR. Les fixtures
  // posaient leur arrivee sur le jour UTC, l'endpoint borne sa fenetre sur le
  // jour PARIS : les deux coincident la journee et divergent chaque nuit entre
  // 22 h UTC et minuit. Le test ne disait rien du code — il disait l'heure.
  //
  // CE TEST GARDE L'INVARIANT, pas la ligne : a un instant ou les deux jours
  // DIVERGENT, c'est le jour de Paris que la fixture doit rendre.
  const nuit = Date.UTC(2026, 9, 23, 22, 45) // 23 oct. 22 h 45 UTC = 24 oct. 00 h 45 a Paris
  assert.strictEqual(new Date(nuit).toISOString().slice(0, 10), '2026-10-23',
    'temoin : a cet instant, le jour UTC est bien le 23')
  assert.strictEqual(SHARED_AUJOURDHUI.jourParis(nuit, 0), '2026-10-24',
    'et le jour de Paris est le 24 : c est CET ecart qui faisait rougir trois tests')
  assert.strictEqual(SHARED_AUJOURDHUI.jourParis(nuit, 1), '2026-10-25')
  // Et le 25 octobre 2026, jour de 25 heures : la fenetre rouge se resserre a
  // 23 h — minuit, parce que Paris repasse a +1. Les deux instants le disent.
  assert.strictEqual(SHARED_AUJOURDHUI.jourParis(Date.UTC(2026, 9, 25, 22, 45), 0), '2026-10-25',
    'a 22 h 45 UTC le 25, Paris est encore le 25 : plus d ecart')
  assert.strictEqual(SHARED_AUJOURDHUI.jourParis(Date.UTC(2026, 9, 25, 23, 45), 0), '2026-10-26',
    'a 23 h 45 UTC le 25, Paris est le 26 : l ecart est revenu, une heure plus tard qu en ete')

  // ⚠ ET LE MOTIF TEXTUEL, EN DERNIER RECOURS ET ASSUME (regle 20). Aucun
  // appel ne peut voir qu'une fixture FUTURE aura ete ecrite en UTC : le defaut
  // est dans la frappe, pas dans un comportement. C'est la seule garde qui
  // attrape la recopie du geste d'origine — et c'est exactement par recopie que
  // les quatre fixtures de ce fichier avaient le meme defaut.
  const fs = require('node:fs')
  const path = require('node:path')
  const moi = fs.readFileSync(path.join(__dirname, 'ecran-aujourdhui-isolation.test.js'), 'utf8')
  const dansLeCode = moi.split('\n')
    .filter(l => !l.trim().startsWith('//'))
    .filter(l => /new Date\(\)\.toISOString\(\)\.slice\(0, 10\)/.test(l))
  assert.deepEqual(dansLeCode, [],
    'une fixture date en jour UTC : utilisez `jourDeParis()`, sinon elle rougira entre 22 h et minuit UTC')
})

test("LE TEST QUI COMPTE : les TROIS copies de `jourParis` comptent en jours calendaires", async () => {
  // ⚠ LE PREMIER CORRECTIF N'EN AVAIT TOUCHE QU'UNE. `api/messages.js` est
  // l'AUTRE injecteur du meme `arriveesProches` — tout l'interet de
  // `lib/ecran/etat-du-code.js` est qu'une seule regle serve les deux ecrans, et
  // `jourParis` est justement la piece restee injectee. Ces nuits-la,
  // `/messages` et `/aujourdhui` auraient designe des arrivees « proches »
  // differentes pour la meme reservation le meme jour : la divergence exacte
  // que l'extraction a ete ecrite pour empecher.
  // Et `shared/aujourdhui.js` portait la sienne DEUX LIGNES au-dessus
  // d'`ajouterJours`, qui porte deja l'avertissement.
  const fs = require('node:fs')
  const path = require('node:path')
  for (const f of ['api/ecran/aujourdhui.js', 'api/messages.js', 'shared/aujourdhui.js']) {
    const src = fs.readFileSync(path.join(__dirname, '..', f), 'utf8')
    const bloc = (src.match(/(?:const|export function) jourParis[\s\S]*?\n\}/) || [''])[0]
    assert.ok(bloc, `${f} : jourParis introuvable`)
    assert.ok(!/\*\s*86400000/.test(bloc) && !/86400000\s*\*/.test(bloc),
      `${f} avance encore par pas de 24 h : il glisse d un jour au changement d heure`)
    assert.ok(/Date\.UTC|ajouterJours/.test(bloc),
      `${f} ne fait pas d arithmetique calendaire`)
  }

  // Et la mesure, sur la copie qui est importable depuis un test — celle que
  // les fixtures de ce fichier utilisent desormais pour poser leurs arrivees.
  const mod = { exports: SHARED_AUJOURDHUI }
  for (const [instant, jour, demain] of [
    ['2026-10-24T22:30:00Z', '2026-10-25', '2026-10-26'],
    ['2027-03-27T22:30:00Z', '2027-03-27', '2027-03-28'],
    ['2026-12-31T23:30:00Z', '2027-01-01', '2027-01-02']
  ]) {
    const t = new Date(instant).getTime()
    assert.strictEqual(mod.exports.jourParis(t, 0), jour, `jour faux a ${instant}`)
    assert.strictEqual(mod.exports.jourParis(t, 1), demain, `lendemain faux a ${instant}`)
  }
})

test("LE TEST QUI COMPTE : la fenetre des arrivees ne se recalcule pas APRES la lecture", () => {
  // ⚠ LE CORRECTIF DE `jourParis` LAISSAIT UN DECALAGE D'UN JOUR A L'INTERIEUR
  // DE LUI-MEME. `arriveesProches(arrivees, (d) => jourParis(d))` reconstruit
  // la date a l'appel : une requete commencee a 23 h 59 min 59 s interroge
  // `bookings_snapshot` pour [J, J+1], puis — la phase de lecture ayant pris
  // quelques centaines de millisecondes — filtre ses lignes sur [J+1, J+2].
  // Les lignes de J+1 survivent, celles de J+2 n'ont JAMAIS ete lues, et la
  // reponse annonce `jour: J`. Le voyageur du lendemain perd son etat de code.
  // Les deux jours sont deja calcules en tete du handler : on les PASSE.
  const fs = require('node:fs')
  const path = require('node:path')
  const src = fs.readFileSync(path.join(__dirname, '..', 'api/ecran/aujourdhui.js'), 'utf8')
  assert.match(src, /arriveesProches\(arrivees, \(d\) => \(d === 0 \? jour : demain\)\)/,
    'la fenetre des arrivees est recalculee sur l horloge apres la phase de lecture')
  // Et `jourParis` n'est appele qu'au DEBUT, pour poser `jour` et `demain`.
  // ⚠ HORS COMMENTAIRES : trois des six occurrences sont dans l'explication du
  // defaut, et c'est la TROISIEME fois que je compte des mentions pour des
  // appels. D'ou `tests/outils/source.js`.
  const { compterDansLeCode } = require('./outils/source')
  const appels = compterDansLeCode(src, /jourParis\(/)
  // Deux, et deux seulement : `jour` et `demain`. La definition est une
  // flechee (`const jourParis = (decalage = 0) => {`), donc elle ne compte pas.
  assert.strictEqual(appels, 2,
    `${appels} appels a jourParis dans le CODE : seules les deux bornes du `
    + 'handler doivent en faire un — tout appel plus loin relit l horloge')
})

test("LE TEST QUI COMPTE : `db;dur` couvre la GARDE, qui fait jusqu'a trois lectures", () => {
  // `contexteDEcran` lit la session, le compte demande et — pour un membre
  // delegue — son profil et ses droits : un a trois allers-retours reseau.
  // Mesures en dehors de `db;dur`, ils tombaient dans `calc;dur` : la requete
  // la plus lente du produit, celle d'un membre delegue, se lisait
  // « JavaScript lent ». C'est l'inverse de ce que la coupe sert a dire.
  const fs = require('node:fs')
  const path = require('node:path')
  const src = fs.readFileSync(path.join(__dirname, '..', 'api/ecran/aujourdhui.js'), 'utf8')
  assert.match(src, /const msDb = tFinLectures - t0/,
    'la part BASE exclut la garde, dont les lectures sont les plus lentes du chemin')
  assert.ok(!/const msDb = tFinLectures - tDebutLectures/.test(src))
})

// ─── 6. LE CALCUL QUI N'EST PAS FINI ──────────────────────────────────────────
//
// ⚠ POURQUOI CES TESTS EXISTENT, et c'est le constat GRAVE 1 de la review du
// lot Revenus. Les deux agregats filtrent sur `statut_canonique = 'confirmed'`,
// une colonne NEUVE qui vaut NULL tant que le remplissage n'a pas passe. Or
// `NULL = 'confirmed'` rend NULL : la ligne sort des DEUX agregats. Au collage
// de la migration en production — le deroule prevu — l'ecran affichait donc
// « 0,00 € · Recu 0,00 € · A venir 0,00 € » AVEC L'APLOMB D'UN FAIT sur un
// mois vendu, sans reserve ni « non calculable ».
//
// C'est la regle du depot, mot pour mot : un `null` ne s'affiche jamais 0
// (docs/kb/restitution-yield.md). Un resume qui ecrit 0 la ou le calcul n'a pas
// eu lieu transforme une absence en fait.

test('LE TEST QUI COMPTE : un calcul NON FINI ne rend aucun chiffre', async () => {
  const { corps } = await banc({
    titulaire: true,
    lignes: { 'rpc:revenus_calcul_incomplet': [{ incomplet: true, non_derives: 1436 }] }
  })()
  // ⚠ PAS DE BLOC, ET SURTOUT PAS UN BLOC A ZERO. Un `revenus: null` se lit
  // « non calculable » a l'ecran ; un `revenus: { total_cents: 0 }` se lit
  // « ce mois n'a rien rapporte ».
  assert.strictEqual(corps.revenus, null,
    'un calcul non fini rend quand meme un objet : l ecran y lira des zeros comme des faits')
  assert.ok((corps.indisponibles || []).includes('revenus_calcul_en_cours'),
    `l ecran n est pas prevenu que le calcul tourne (indisponibles : ${JSON.stringify(corps.indisponibles)})`)
})

test('LE TEST QUI COMPTE : la sonde ABSENTE refuse, elle ne suppose pas que tout va bien', async () => {
  // La migration de la sonde se colle A LA MAIN, comme les autres. Entre le
  // deploiement de cet endpoint et ce collage, on ne peut PAS savoir si le
  // remplissage est fini — afficher le total serait reprendre exactement le
  // pari qu'on vient de perdre. L'ordre de collage est donc contraint, et c'est
  // ce test qui le rend vrai.
  const { corps } = await banc({
    titulaire: true,
    erreurs: { 'rpc:revenus_calcul_incomplet': { code: 'PGRST202', message: 'Could not find the function' } }
  })()
  assert.strictEqual(corps.revenus, null, 'sans la sonde, l ecran affiche quand meme des chiffres')
  assert.ok((corps.indisponibles || []).includes('revenus'),
    'une sonde absente ne se signale pas')
})

test('LE TEST QUI COMPTE : une sonde MALFORMEE refuse (seul un `false` explicite autorise)', async () => {
  // ⚠ `!== false` ET NON `=== true`. Trois formes de reponse degradee, et
  // chacune doit refuser : une liste vide, un champ absent, un `null`.
  // Autoriser sauf si `true` ferait d'une reponse malformee un feu vert — et
  // c'est la forme que prend une fonction SQL dont la signature a change.
  for (const sonde of [[], [{}], [{ incomplet: null }], null]) {
    const { corps } = await banc({
      titulaire: true,
      lignes: { 'rpc:revenus_calcul_incomplet': sonde }
    })()
    assert.strictEqual(corps.revenus, null,
      `sonde ${JSON.stringify(sonde)} : l ecran affiche des chiffres sur une reponse malformee`)
  }
})

test('un calcul FINI laisse passer les chiffres : la sonde ne bloque pas tout', async () => {
  // ⚠ LA CONTRE-EPREUVE INDISPENSABLE. Une sonde qui refuserait TOUJOURS
  // passerait les trois tests ci-dessus, et le bloc des revenus n'existerait
  // plus jamais. C'est le seul test qui distingue « la sonde marche » de « la
  // sonde est fermee ».
  const { corps } = await banc({
    titulaire: true,
    lignes: {
      'rpc:revenus_calcul_incomplet': [{ incomplet: false, non_derives: 0 }],
      'rpc:revenus_du_mois': [{ property_uuid: BULLE_UUID, sejours: 2, recu_cents: 40000,
        a_venir_cents: 30000, total_cents: 70000, bruts: 0, sans_montant: 0 }]
    }
  })()
  assert.ok(corps.revenus, 'le bloc des revenus est absent alors que le calcul est fini')
  assert.strictEqual(corps.revenus.total.total_cents, 70000,
    'le total ne vient pas de l agregat')
  assert.ok(!(corps.indisponibles || []).includes('revenus_calcul_en_cours'),
    'un calcul fini se signale encore comme en cours')
})

test('LE TEST QUI COMPTE : une erreur de DROITS sur un agregat n est pas prise pour une migration en attente', async () => {
  // ⚠ CONSTAT DE LA REVIEW DU LOT. La detection « fonction absente » testait
  // `texte.includes('revenus_du_mois')`, qui attrape TOUT message nommant la
  // fonction — donc aussi « 42501 permission denied for function
  // revenus_du_mois ». Un `grant` oublie, ou des privileges non reportes par
  // `create or replace`, auraient vide le bloc pour TOUS les hotes sans une
  // seule ligne dans les journaux de Vercel.
  //
  // Les deux cas rendent le meme ecran — « non calculable », ce qui est juste
  // dans les deux cas — mais pas la meme TRACE. C'est la trace qu'on mesure.
  const vraiErreur = console.error
  const dits = []
  console.error = (...a) => { dits.push(a.map(String).join(' ')) }
  try {
    const { corps } = await banc({
      titulaire: true,
      erreurs: { 'rpc:revenus_du_mois': { code: '42501', message: 'permission denied for function revenus_du_mois' } }
    })()
    assert.strictEqual(corps.revenus, null)
    assert.ok(dits.some(d => d.includes('permission denied')),
      `un refus de DROITS est passe sous silence (journal : ${JSON.stringify(dits)})`)
  } finally {
    console.error = vraiErreur
  }
})

test('une MIGRATION EN ATTENTE, elle, ne crie pas au loup', async () => {
  // L'autre moitie du test precedent : `PGRST202` est l'etat normal entre le
  // push et le collage, et il ne doit pas remplir les journaux.
  const vraiErreur = console.error
  const dits = []
  console.error = (...a) => { dits.push(a.map(String).join(' ')) }
  try {
    await banc({
      titulaire: true,
      erreurs: { 'rpc:revenus_du_mois': { code: 'PGRST202', message: 'Could not find the function public.revenus_du_mois' } }
    })()
    assert.ok(!dits.some(d => d.includes('revenus_du_mois echec')),
      `une migration en attente a ete journalisee comme une panne : ${JSON.stringify(dits)}`)
  } finally {
    console.error = vraiErreur
  }
})

test('LE TEST QUI COMPTE : un perimetre SANS cle UUID ne rend pas zero euro', async () => {
  // ⚠ CONSTAT DE LA REVIEW DU LOT. `uuidIntrouvable` est le cas d'un membre
  // dont la delegation n'est exprimee qu'en cles PROVIDER : `refsUuid` vaut
  // `[]` alors que le perimetre n'est pas vide. `lireBiens` le consultait deja
  // et poussait `indisponibles` ; le bloc des revenus ne le faisait pas, donc
  // il passait `p_refs: []` — et `property_uuid = any('{}')` est FAUX POUR
  // TOUT LE MONDE.
  //
  // Zero ligne, total a zero, `revenus` absent de `indisponibles`, et cet
  // objet partait dans le `localStorage` du membre pour douze heures comme un
  // resultat valide. L'ecran etait sauve par coincidence — `lireBiens` rendant
  // `null`, la section se masquait — donc la coherence tenait a un AUTRE bloc.
  const { corps, requetes } = await banc({ refs: [BULLE_REF] })()
  assert.strictEqual(corps.revenus, null,
    'un perimetre sans cle UUID rend un bloc de revenus : ses chiffres seraient des zeros')
  assert.ok((corps.indisponibles || []).includes('revenus'),
    `le bloc n est pas signale indisponible (indisponibles : ${JSON.stringify(corps.indisponibles)})`)
  // ⚠ ET AUCUN AGREGAT NE PART : un appel avec `p_refs: []` est une depense
  // pour une reponse qu'on sait fausse.
  assert.deepEqual(requetes.filter(r => r.rpc).map(r => r.rpc), [],
    'un agregat part avec un perimetre vide de cles UUID')
})

test('LE TEST QUI COMPTE : des RESERVES illisibles refusent le bloc, elles ne le laissent pas muet', async () => {
  // ⚠ CONSTAT BLOQUANT DE LA REVIEW DU 26 OCTOBRE 2026, et mon commentaire
  // affirmait le contraire : « l'ecran affiche des totaux justes et DIT qu'il ne
  // sait pas compter ce qui en sort ». IL NE LE DISAIT PAS.
  //
  // L'endpoint poussait `revenus_reserves` dans `indisponibles` — un motif que
  // PERSONNE ne lisait : une seule occurrence dans tout le depot, la ligne qui
  // l'ecrivait. Ni la page, ni un test. Les trois compteurs tombaient a zero,
  // les trois `if (… > 0)` de la page ne poussaient rien, et la reserve restait
  // masquee. Le bandeau affichait son total, aucune ligne ne portait l'argent
  // orphelin, et rien ne l'expliquait : c'est mot pour mot l'ecart MUET que ce
  // lot declare referme.
  //
  // Un total qu'on ne peut pas EXPLIQUER ne s'affiche pas.
  const { corps } = await banc({
    titulaire: true,
    erreurs: { 'rpc:revenus_hors_mois': { code: '42501', message: 'permission denied for function revenus_hors_mois' } },
    lignes: { 'rpc:revenus_du_mois': [{ property_uuid: BULLE_UUID, sejours: 2, recu_cents: 40000,
      a_venir_cents: 30000, total_cents: 70000, bruts: 0, sans_montant: 0 }] }
  })()
  assert.strictEqual(corps.revenus, null,
    'le bloc affiche un total alors que ses reserves sont illisibles : l ecart redevient muet')
  assert.ok((corps.indisponibles || []).includes('revenus'),
    `le bloc n est pas signale indisponible (indisponibles : ${JSON.stringify(corps.indisponibles)})`)
  // ⚠ ET LE MOTIF MORT N'EST PLUS POUSSE : s'il revenait, il faudrait que la
  // page le lise. Un motif que personne ne lit est un silence avec un nom.
  assert.ok(!(corps.indisponibles || []).includes('revenus_reserves'),
    'le motif `revenus_reserves` est de retour : verifiez que la PAGE le lit avant de le garder')
})

test('LE TEST QUI COMPTE : les trois compteurs de reserve traversent l endpoint sans se perdre', async () => {
  // ⚠ LE CINQUIEME FAUX VERT DU LOT, mesure par la review : trois mutations
  // restaient VERTES sur la suite entiere — supprimer le motif des reserves,
  // figer `hors_biens` a zero, figer `hors_mois` a zero. Les tests existants
  // injectaient ces compteurs DIRECTEMENT dans le peintre, et testaient
  // l'oracle de leur cote : le segment « ce que l'agregat rend -> ce que le
  // payload porte » n'etait couvert par rien.
  //
  // Et c'est precisement ce segment qui porte la correction G2 : sans lui,
  // elle n'avait AUCUNE verification executee — ni test, ni script (l'etage 2
  // du verificateur de parite ne tourne pas tant que les migrations ne sont
  // pas collees).
  const { corps } = await banc({
    titulaire: true,
    lignes: {
      'rpc:revenus_du_mois': [{ property_uuid: BULLE_UUID, sejours: 3, recu_cents: 50000,
        a_venir_cents: 0, total_cents: 50000, bruts: 1, sans_montant: 1 }],
      'rpc:revenus_hors_mois': [{ sans_date: 4, hors_biens: 2, hors_biens_cents: 150000 }]
    }
  })()
  assert.ok(corps.revenus, 'le bloc est absent')
  // Les deux compteurs d'orphelins, et leur montant.
  assert.strictEqual(corps.revenus.hors_biens.sejours, 2,
    'le compte des sejours rattaches a aucun bien ne traverse pas l endpoint')
  assert.strictEqual(corps.revenus.hors_biens.total_cents, 150000,
    'le MONTANT de l argent orphelin ne traverse pas l endpoint : l ecart redevient muet')
  // Et les sejours sans date, qui sont tous mois confondus.
  assert.strictEqual(corps.revenus.hors_mois.sejours, 4,
    'le compte des sejours sans date de versement ne traverse pas l endpoint')
  assert.strictEqual(corps.revenus.hors_mois.refuses.date, 4,
    'le motif des sejours sans date est perdu')
  // ⚠ ET LE BRUT ET LE NON CALCULABLE AUSSI, qui viennent de l autre agregat.
  assert.strictEqual(corps.revenus.total.bruts, 1, 'le compte des montants BRUTS est perdu')
  assert.strictEqual(corps.revenus.total.refuses.montant, 1,
    'le compte des montants non calculables est perdu : la reserve ne s afficherait pas')
})

// ─── Le depart des taches pour un membre SANS `menages` (17 decembre 2026) ────
//
// Decision de Thierry : un membre `messages: read` / `menages: none` voit
// exactement les memes taches « A valider » que le titulaire. Sa page ne lit
// pas les sejours, donc `tachesOuvertes` ne garde une tache que par sa propre
// colonne `departure` — que plusieurs writers laissent vide, et qu'aucun ne
// remet a jour quand le sejour bouge. L'endpoint la complete depuis le coeur,
// pour ce membre seul, avec la population exacte de `api/menages.js`.
const TACHES_OUVERTES = (() => {
  const fs = require('node:fs')
  const path = require('node:path')
  const src = fs.readFileSync(path.join(__dirname, '..', 'shared/aujourdhui.js'), 'utf8')
  const mod = { exports: {} }
  new Function('module', src.replace(/^export (function|const)/gm, '$1')
    + '\n;module.exports = tachesOuvertes')(mod)
  return mod.exports
})()
const { isActiveStatus: SEJOUR_ACTIF } = require('../lib/bookings-snapshot-status')

const AUTRE_COMPTE = 'eeeeeeee-5555-4666-8777-888888888888'
const CLE_MORTE = '169567'

function fixturesDeparts () {
  const jour = jourDeParis(0)
  const dans = (n) => SHARED_AUJOURDHUI.ajouterJours(jour, n)
  const sejour = (booking, bien, depart, status = 'confirmed', extra = {}) => ({
    booking_id: booking, property_id: bien,
    snapshot: { arrival: dans(-1), departure: depart, status, provider: 'channex', ...extra }
  })
  const tache = (id, book, bien, extra = {}) =>
    ({ id, book_id: book, property_id: bien, status: 'pending', departure: null, arrival: null, ...extra })
  return {
    jour,
    dans,
    lignes: {
      agent_tasks: [
        tache('A', 'R1', BULLE_REF),                       // sejour en cours
        tache('B', 'R2', BULLE_REF),                       // sejour ANNULE
        tache('C', 'R3', BULLE_REF),                       // sejour PASSE
        // D : son depart a venir est deja porte — le coeur dit autre chose
        // (R4 part le 12), et la tache n'est pas meme candidate.
        tache('D', 'R4', BULLE_REF, { status: 'pending_validation', departure: dans(9), arrival: dans(7) }),
        tache('E', 'R1', BULLE_UUID),                      // cle UUID du bien
        tache('F', 'R5', BULLE_REF),                       // au-dela de +400 j
        tache('G', 'R6', BULLE_REF),                       // blocage Beds24, ligne sans provider
        // S : depart PERIME, le sejour a ete deplace sans que la tache le sache.
        tache('S', 'R8', BULLE_REF, { departure: dans(-5), arrival: dans(-7) }),
        tache('J0', 'R10', BULLE_REF), tache('J400', 'R11', BULLE_REF), tache('J401', 'R12', BULLE_REF),
        tache('X', 'R13', BULLE_UUID),                     // reservation lue sur l'AUTRE bien seulement
        tache('Y', 'R14', BULLE_REF),                      // reservation d'un AUTRE compte, meme cle
        tache('V', 'R15', BULLE_REF, { arrival: dans(20) }), // arrivee sans depart
        tache('O', 'R9', CLE_MORTE)                        // sejour sous une cle sans bien (dette 117)
      ],
      bookings_snapshot: [
        sejour('R1', BULLE_REF, dans(3)),
        sejour('R1', AUTRE_REF, dans(30)),
        sejour('R2', BULLE_REF, dans(5), 'cancelled'),
        sejour('R3', BULLE_REF, dans(-2)),
        sejour('R4', BULLE_REF, dans(12)),
        sejour('R5', BULLE_REF, dans(500)),
        { booking_id: 'R6', property_id: BULLE_REF, snapshot: { arrival: dans(-1), departure: dans(4), status: 'black' } },
        sejour('R8', BULLE_REF, dans(6)),
        sejour('R10', BULLE_REF, dans(0)),
        sejour('R11', BULLE_REF, dans(400)),
        sejour('R12', BULLE_REF, dans(401)),
        sejour('R13', AUTRE_REF, dans(8)),
        { ...sejour('R14', BULLE_REF, dans(8)), user_id: AUTRE_COMPTE },
        sejour('R15', BULLE_REF, dans(10), 'confirmed', { arrival: dans(2) }),
        { booking_id: 'R9', property_id: CLE_MORTE, snapshot: { arrival: dans(-1), departure: dans(4), status: 'black' } }
      ],
      properties: [
        { id: BULLE_UUID, provider_property_id: BULLE_REF, provider: 'beds24', name: 'La bulle' },
        { id: AUTRE_UUID, provider_property_id: AUTRE_REF, provider: 'channex', name: 'Autre bien' }
      ]
    }
  }
}

const parId = (taches) => Object.fromEntries((taches || []).map(t => [t.id, t]))
const lecturesSejoursTaches = (requetes) => requetes.filter(r => r.table === 'bookings_snapshot'
  && r.filtres.some(f => f[0] === 'in' && f[1] === 'booking_id'))

test('LE TEST QUI COMPTE : sans `menages`, le depart des taches vient du coeur — population de /api/menages, perimetre tenu', async () => {
  const refs = [BULLE_UUID, BULLE_REF]
  const { jour, dans, lignes } = fixturesDeparts()
  const { corps, requetes } = await banc({ refs, domaines: ['messages'], lignes })()
  const t = parId(corps.taches)
  const departs = Object.fromEntries(Object.entries(t).map(([id, x]) => [id, x.departure]))
  assert.deepEqual(departs, {
    A: dans(3), B: null, C: null, D: dans(9), E: dans(3), F: null, G: null, S: dans(6),
    J0: dans(0), J400: dans(400), J401: null, X: null, Y: null, V: dans(10)
  })
  // Le coeur fait foi pour l'arrivee aussi, quand il donne le depart.
  assert.strictEqual(t.S.arrival, dans(-1), 'l arrivee perimee survit au nouveau depart')
  assert.strictEqual(t.V.arrival, dans(2), 'l arrivee de la tache n a pas ete remplacee par celle du coeur')
  assert.strictEqual(t.D.arrival, dans(7), 'une tache non candidate a ete touchee')
  // Ce que la page en fait, sans les sejours.
  const ouvertes = TACHES_OUVERTES(corps.taches, { bookings: [], aujourdHui: jour }).map(x => x.id).sort()
  assert.deepEqual(ouvertes, ['A', 'D', 'E', 'J0', 'J400', 'S', 'V'])
  // Les lectures ajoutees : plafonnees, ordonnees, et bornees comme TOUTES les
  // autres (le filet generique, rejoue ici pour un membre sans `menages`).
  const sejours = lecturesSejoursTaches(requetes)
  assert.strictEqual(sejours.length, 1)
  assert.strictEqual(sejours[0].limite, 1000, 'la lecture des sejours n est plus plafonnee')
  assert.ok((sejours[0].ordres || []).some(o => o[0] === 'property_id'), 'la lecture des sejours n est plus ordonnee')
  const aExaminer = requetes.filter(r => !r.rpc && !TABLES_SANS_COMPTE.has(r.table))
  for (const r of aExaminer) {
    assert.ok(r.filtres.some(f => f[0] === 'eq' && f[1] === 'user_id' && f[2] === TITULAIRE),
      `${r.table} part sans le compte de la garde`)
    const b = bornes(r)
    assert.ok(b.length >= 1, `${r.table} part SANS borne de bien`)
    for (const [, colonne, valeurs] of b) {
      assert.deepEqual(valeurs, borneAttendue(r.table, colonne, refs), `${r.table}.${colonne} mal bornee`)
    }
  }
})

test('LE TEST QUI COMPTE : le membre sans `menages` voit EXACTEMENT les taches du titulaire', async () => {
  // L'oracle du titulaire suit `api/menages.js` : les biens du compte qui ont
  // une cle provider, leurs sejours ACTIFS (lecteur canonique, provider du
  // bien), depart dans [jour, +400 j]. Le statut n'est pas recopie : c'est le
  // module du depot qui repond.
  const { jour, lignes } = fixturesDeparts()
  const fin = SHARED_AUJOURDHUI.ajouterJours(jour, 400)
  const providerDe = new Map(lignes.properties.map(b => [b.provider_property_id, b.provider]))
  const actifs = lignes.bookings_snapshot
    .filter(r => (r.user_id || TITULAIRE) === TITULAIRE && providerDe.has(r.property_id))
    .filter(r => SEJOUR_ACTIF(r.snapshot, providerDe.get(r.property_id)))
    .filter(r => r.snapshot.departure >= jour && r.snapshot.departure <= fin)
    .map(r => ({ id: r.booking_id, propId: r.property_id, departure: r.snapshot.departure }))
  const titulaire = await banc({ titulaire: true, lignes })()
  const vuTitulaire = TACHES_OUVERTES(titulaire.corps.taches, { bookings: actifs, aujourdHui: jour }).map(x => x.id).sort()
  const membre = await banc({ domaines: ['messages'], lignes })()
  const vuMembre = TACHES_OUVERTES(membre.corps.taches, { bookings: [], aujourdHui: jour }).map(x => x.id).sort()
  assert.deepEqual(vuMembre, vuTitulaire)
  // Et les cas qui ont fait ecrire ce test sont bien dedans.
  for (const id of ['S', 'X']) assert.ok(vuMembre.includes(id), `${id} manque`)
  for (const id of ['O', 'G']) assert.ok(!vuMembre.includes(id), `${id} apparait`)
})

test('LE TEST QUI COMPTE : un perimetre sans cle UUID garde le provider des biens (blocage Beds24)', async () => {
  const { dans, lignes } = fixturesDeparts()
  const { corps } = await banc({ refs: [BULLE_REF], domaines: ['messages'], lignes })()
  const t = parId(corps.taches)
  assert.strictEqual(t.G.departure, null, 'un blocage Beds24 sans provider est lu comme un sejour')
  assert.strictEqual(t.A.departure, dans(3))
  assert.ok(!corps.indisponibles.includes('taches_sejours'))
})

test('LE TEST QUI COMPTE : la reservation SEULE ne passe qu apres le couple bien + reservation', async () => {
  const { dans, lignes } = fixturesDeparts()
  const SECOND_UUID = 'dddddddd-2222-4333-8444-555555555555'
  const SECOND_REF = '22222'
  lignes.properties.push({ id: SECOND_UUID, provider_property_id: SECOND_REF, provider: 'channex', name: 'Second' })
  lignes.agent_tasks.push({ id: 'H', book_id: 'R7', property_id: SECOND_REF, status: 'pending', departure: null, arrival: null })
  lignes.bookings_snapshot.push(
    { booking_id: 'R7', property_id: BULLE_REF, snapshot: { arrival: dans(1), departure: dans(6), status: 'confirmed', provider: 'channex' } },
    { booking_id: 'R7', property_id: SECOND_REF, snapshot: { arrival: dans(2), departure: dans(8), status: 'confirmed', provider: 'channex' } })
  // ⚠ L'AUTRE BIEN EN PREMIER : le banc rend ses lignes dans l'ordre des
  // fixtures, et un repli par reservation seule prendrait alors la sienne.
  const i = lignes.bookings_snapshot.findIndex(r => r.booking_id === 'R1' && r.property_id === AUTRE_REF)
  lignes.bookings_snapshot.unshift(...lignes.bookings_snapshot.splice(i, 1))
  const { corps } = await banc({ domaines: ['messages'], lignes })()
  assert.strictEqual(parId(corps.taches).H.departure, dans(8), 'la tache a pris le sejour d un autre bien')
  // Une tache cle en UUID retrouve SON bien avant la reservation seule : R1
  // existe aussi sur l'autre bien (depart +30), lu en premier par l'ordre.
  assert.strictEqual(parId(corps.taches).E.departure, dans(3), 'la cle UUID n est pas ramenee a la cle provider')
})

test('LE TEST QUI COMPTE : une EXCEPTION pendant la completion n emporte pas la liste', async () => {
  const { lignes } = fixturesDeparts()
  const piege = { id: BULLE_UUID, provider_property_id: BULLE_REF, name: 'La bulle' }
  Object.defineProperty(piege, 'provider', { enumerable: true, get () { throw new Error('ligne illisible') } })
  lignes.properties = [piege]
  const { corps } = await banc({ domaines: ['messages'], lignes })()
  assert.ok(Array.isArray(corps.taches), 'une exception de la completion a emporte toutes les taches')
  assert.ok(corps.indisponibles.includes('taches_sejours'), 'l exception est muette')
})

test('non-regression : le titulaire et le membre AVEC `menages` ne paient aucune lecture de plus', async () => {
  // ⚠ CE TEST ETAIT VERT CONTRE LE CODE D'AVANT, et c'est voulu (REVIEW.md
  // regle 19 §2) : il garde le cout. Il rougit si la garde `!droits.menages`
  // disparait.
  const { lignes } = fixturesDeparts()
  for (const options of [{ titulaire: true }, { domaines: TOUS_DOMAINES }]) {
    const { requetes, corps } = await banc({ ...options, lignes })()
    assert.strictEqual(lecturesSejoursTaches(requetes).length, 0,
      `${JSON.stringify(options)} : les sejours des taches sont lus alors que la page les lit deja`)
    assert.strictEqual(parId(corps.taches).A.departure, null, 'la reponse du titulaire a change')
  }
})

test('LE TEST QUI COMPTE : une lecture en echec se NOMME, et ne fabrique aucun depart', async () => {
  for (const table of ['bookings_snapshot', 'properties']) {
    const { lignes } = fixturesDeparts()
    const { corps } = await banc({ domaines: ['messages'], lignes, pannes: [table] })()
    assert.ok(corps.indisponibles.includes('taches_sejours'), `${table} en panne : la panne est muette`)
    assert.ok(Array.isArray(corps.taches), `${table} en panne emporte les taches`)
    assert.strictEqual(parId(corps.taches).A.departure, null, `${table} en panne : un depart a ete fabrique`)
  }
})

test('LE TEST QUI COMPTE : une lecture de sejours PLAFONNEE le dit', async () => {
  const { dans, lignes } = fixturesDeparts()
  for (let i = 0; i < 1000; i++) lignes.bookings_snapshot.push({ booking_id: 'R1', property_id: BULLE_REF,
    snapshot: { arrival: dans(-1), departure: dans(3), status: 'confirmed', provider: 'channex' } })
  const { corps } = await banc({ domaines: ['messages'], lignes })()
  assert.ok(corps.tronquees.includes('taches_sejours'), 'une lecture au plafond passe pour complete')
})

test('LE TEST QUI COMPTE : les reservations partent par paquets de 100 (le mur de l URL)', async () => {
  const { dans, lignes } = fixturesDeparts()
  lignes.agent_tasks = Array.from({ length: 200 }, (_, i) => ({ id: `T${i}`, book_id: `Q${i}`,
    property_id: BULLE_REF, status: 'pending', departure: null, arrival: null }))
  lignes.bookings_snapshot = Array.from({ length: 200 }, (_, i) => ({ booking_id: `Q${i}`, property_id: BULLE_REF,
    snapshot: { arrival: dans(-1), departure: dans(5), status: 'confirmed', provider: 'channex' } }))
  const { corps, requetes } = await banc({ domaines: ['messages'], lignes })()
  const lots = lecturesSejoursTaches(requetes)
    .map(r => r.filtres.find(f => f[0] === 'in' && f[1] === 'booking_id')[2].length)
  assert.deepEqual(lots, [100, 100], 'les reservations ne partent pas par paquets de 100')
  assert.ok(corps.taches.every(x => x.departure === dans(5)), 'un paquet a ete perdu')
})
