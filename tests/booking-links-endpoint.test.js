// tests/booking-links-endpoint.test.js
// Spec : docs/specs/spec-moteur-reservation.md §3 ter (ajout 3) et §6 bis
//
// CE QUE CES TESTS DEFENDENT : l'app « Reservation directe ».
// C'est l'ecran qui decide QUI peut vendre, A QUEL PRIX et A QUELLES
// CONDITIONS. Le cloisonnement y compte autant que sur la page publique — sauf
// qu'ici la faute serait de laisser un compte toucher aux liens d'un autre.

const test = require('node:test')
const assert = require('node:assert')
const Module = require('node:module')

process.env.SUPABASE_URL = 'http://localhost'
process.env.SUPABASE_SERVICE_KEY = 'test'
process.env.APP_URL = 'https://exemple.test'

const etat = { garde: null, biens: [], liens: [], requetes: [], ecritures: [] }

function table (nom) {
  const q = { table: nom, filtres: {}, maj: null }
  etat.requetes.push(q)
  const chaine = {
    // ⚠ LES COLONNES SONT ENREGISTREES, et pas ignorees : c'est la seule facon
    // de prouver qu'une liste de `select` porte bien une colonne dont depend une
    // garde PURE. Le double rendait `chaine` sans rien retenir, donc les deux
    // lectures de `properties` de cet endpoint n'etaient couvertes par rien.
    select (champs) { q.champs = champs; return chaine },
    eq (c, v) { q.filtres[c] = v; return chaine },
    in (c, v) { q.filtres[c + '@'] = v; return chaine },
    order () { return chaine },
    // La borne est ENREGISTRÉE et APPLIQUÉE comme PostgREST : au-delà, des
    // lignes manquent sans erreur — c'est ce que la garde de borne doit voir.
    // ⚠ ET PLAFONNÉE À 1000 COMME LE VRAI (REVIEW.md règle 22 ; constat 1 de
    // la relecture du lot V5) : un double qui rendait `limit(5001)` lignes
    // validait une garde qui ne mordait jamais en production.
    limit (n) { q.limite = Math.min(n, 1000); return chaine },
    update (m) { q.maj = m; etat.ecritures.push({ table: nom, maj: m, filtres: q.filtres }); return chaine },
    insert (r) { q.insert = r; etat.ecritures.push({ table: nom, insert: r }); return chaine },
    async maybeSingle () {
      if (nom === 'properties') {
        const b = etat.biens.find(x => x.id === q.filtres.id)
        return { data: b || null, error: null }
      }
      if (nom === 'booking_links') {
        if (q.insert) { const l = { id: 'neuf', created_at: 'now', ...q.insert }; etat.liens.push(l); return { data: l, error: null } }
        const l = etat.liens.find(x => Object.entries(q.filtres).every(([c, v]) => String(x[c]) === String(v)))
        return { data: l ? { ...l, ...(q.maj || {}) } : null, error: null }
      }
      return { data: null, error: null }
    },
    then (res) {
      const coupe = (l) => q.limite ? l.slice(0, q.limite) : l
      if (nom === 'properties') return res({ data: coupe(etat.biens), error: null })
      if (nom === 'booking_links') {
        const sel = etat.liens.filter(x => Object.entries(q.filtres)
          .every(([c, v]) => c.endsWith('@') ? v.includes(x[c.slice(0, -1)]) : String(x[c]) === String(v)))
        return res({ data: coupe(sel), error: null })
      }
      return res({ data: [], error: null })
    }
  }
  return chaine
}

const origine = Module._load
Module._load = function (d) {
  if (d === '@supabase/supabase-js') return { createClient: () => ({ from: table }) }
  if (d === '../lib/require-permission') return {
    posterEnTetesPrives: (rs) => { if (rs && rs.setHeader) rs.setHeader('cache-control', 'private, no-store') },
    requirePermission: async (req, res, opts) => {
      etat.gardeDemandee = opts
      if (!etat.garde) { res.status(403).json({ error: 'refuse' }); return { ok: false } }
      // ⚠ Le bien est RESOLU PAR LA GARDE, jamais pris tel quel du client.
      if (opts.bienRequis) {
        const b = etat.biens.find(x => x.id === opts.bien)
        if (!b) { res.status(404).json({ error: 'bien_introuvable' }); return { ok: false } }
        // ⚠ AUSSI PAUVRE QUE LA VRAIE GARDE. `resoudreBien` ne selectionne que
        // ces cinq colonnes — un faux plus genereux avait laisse passer un bug
        // ou `raisonNonVendable` voyait toujours `sans_prix_de_base`.
        const pauvre = { id: b.id, user_id: b.user_id, name: b.name, provider: b.provider, provider_property_id: b.provider_property_id }
        return { ok: true, userId: etat.appelant || etat.garde, accountUserId: etat.garde, bien: pauvre }
      }
      return { ok: true, userId: etat.appelant || etat.garde, accountUserId: etat.garde, bien: null }
    }
  }
  return origine.apply(this, arguments)
}
const handler = require('../api/booking-links')
Module._load = origine

function appeler (methode, query, body) {
  const req = { method: methode, query: query || {}, body: body || {} }
  const rep = { code: 0, corps: null, entetes: {} }
  const res = {
    status (c) { rep.code = c; return res }, json (o) { rep.corps = o; return res }, end () { return res },
    setHeader (k, v) { rep.entetes[k.toLowerCase()] = v }
  }
  return handler(req, res).then(() => rep)
}

const BIEN = {
  id: 'uuid-bien', user_id: 'uuid-hote', name: 'Le Nid', base_price: 80, currency: 'EUR', capacity: 4,
  cancellation_policy: 'j7', provider: 'channex', provider_property_id: 'prop-1',
  provider_room_type_id: 'rt-1', provider_rate_plan_id: 'rp-1', inventory_units: 1
}

function reinit (surBien) {
  etat.garde = 'uuid-hote'
  etat.appelant = null            // par defaut : le titulaire lui-meme
  etat.biens = [{ ...BIEN, ...(surBien || {}) }]
  etat.liens = []
  etat.requetes = []; etat.ecritures = []
}

// ─── La garde ───────────────────────────────────────────────────────────────
test('sans droit, rien ne passe', async () => {
  reinit(); etat.garde = null
  assert.equal((await appeler('GET', {})).code, 403)
  assert.equal((await appeler('POST', { bien: 'uuid-bien' }, { bien: 'uuid-bien' })).code, 403)
})

test('le bien est RESOLU PAR LA GARDE, jamais pris tel quel', async () => {
  // Un identifiant de bien fourni par le client est toujours revalide serveur :
  // c'est ce qui empeche de designer le bien d'un autre compte.
  reinit()
  const r = await appeler('POST', { bien: 'bien-d-un-autre' }, { bien: 'bien-d-un-autre', label: 'x' })
  assert.equal(r.code, 404)
  assert.equal(etat.ecritures.length, 0, 'rien ne doit etre ecrit')
})

test('l ecriture exige `reglages` en ECRITURE, la lecture en LECTURE', async () => {
  // ⚠ Y COMPRIS PAR BIEN. Constat de review : lister les liens d'un bien passait
  // par `write`, donc un profil `reglages: read` recevait 403 sur un affichage.
  reinit()
  await appeler('GET', {})
  assert.deepEqual({ d: etat.gardeDemandee.domaine, n: etat.gardeDemandee.niveau }, { d: 'reglages', n: 'read' })
  await appeler('GET', { bien: 'uuid-bien' })
  assert.equal(etat.gardeDemandee.niveau, 'read', 'lire les liens d un bien ne demande pas d ecrire')
  await appeler('POST', { bien: 'uuid-bien' }, { bien: 'uuid-bien', label: 'x' })
  assert.deepEqual({ d: etat.gardeDemandee.domaine, n: etat.gardeDemandee.niveau }, { d: 'reglages', n: 'write' })
})

test('UN COLLABORATEUR NE VEND PAS : titulaire uniquement en ecriture', async () => {
  // ⚠ Le contresens que tests/pages-non-delegables.test.js documente : masquer
  // une entree de menu NE FERME PAS la page. `reglages` est delegable, donc un
  // collaborateur pouvait appeler cet endpoint en direct — creer un lien de
  // vente, fixer son coefficient a 1 %, ou revoquer tous les liens actifs.
  reinit()
  etat.appelant = 'uuid-collaborateur'
  for (const [m, b] of [['POST', { label: 'x' }], ['PATCH', { id: '11111111-1111-4111-8111-111111111111', active: false }]]) {
    const r = await appeler(m, { bien: 'uuid-bien' }, { bien: 'uuid-bien', ...b })
    assert.equal(r.code, 403, m)
    assert.equal(r.corps.error, 'titulaire_uniquement')
  }
  assert.equal(etat.ecritures.length, 0, 'rien ne doit etre ecrit')

  // Mais il peut LIRE : le masquage du menu n'est pas un secret.
  assert.equal((await appeler('GET', { bien: 'uuid-bien' })).code, 200)
})

test('une methode hors contrat est refusee', async () => {
  reinit()
  assert.equal((await appeler('DELETE', { bien: 'uuid-bien' })).code, 405)
})

// ─── Les liens ──────────────────────────────────────────────────────────────
test('creer un lien rend une URL complete et un jeton de 43 caracteres', async () => {
  reinit()
  const r = await appeler('POST', { bien: 'uuid-bien' }, { bien: 'uuid-bien', label: 'Site vitrine', coefficient: 110 })
  assert.equal(r.code, 200)
  assert.match(r.corps.lien.url, /^https:\/\/exemple\.test\/book\/[A-Za-z0-9_-]{43}$/)
  assert.equal(r.corps.lien.coefficient, 110)
  assert.equal(r.corps.lien.active, true)
})

test('le coefficient par defaut est 100 %', async () => {
  reinit()
  const r = await appeler('POST', { bien: 'uuid-bien' }, { bien: 'uuid-bien', label: 'x' })
  assert.equal(r.corps.lien.coefficient, 100)
})

test('un coefficient hors bornes est REFUSE, comme la contrainte SQL', async () => {
  // Un 0 vendrait les nuits gratuitement, un negatif rembourserait le voyageur,
  // et le plafond attrape la faute de frappe (10000 au lieu de 100).
  reinit()
  for (const mauvais of [0, -10, 1001, 'abc', NaN]) {
    const r = await appeler('POST', { bien: 'uuid-bien' }, { bien: 'uuid-bien', coefficient: mauvais })
    assert.equal(r.code, 400, `coefficient ${mauvais}`)
    assert.equal(r.corps.error, 'coefficient_invalide')
  }
  assert.equal(etat.ecritures.length, 0)
})

test('REVOQUER, C EST DESACTIVER — jamais supprimer', async () => {
  // La provenance des reservations deja creees par ce lien doit rester lisible,
  // et `booking_attempts.link_id` porte un `on delete restrict`.
  reinit()
  etat.liens.push({ id: '11111111-1111-4111-8111-111111111111', property_id: 'uuid-bien', token: 'z'.repeat(43), label: 'x', price_coefficient: 100, active: true })
  const r = await appeler('PATCH', { bien: 'uuid-bien' }, { bien: 'uuid-bien', id: '11111111-1111-4111-8111-111111111111', active: false })
  assert.equal(r.code, 200)
  const ecr = etat.ecritures.find(e => e.table === 'booking_links')
  assert.deepEqual(ecr.maj, { active: false }, 'un UPDATE, pas un DELETE')
})

test('un lien d un AUTRE bien ne se modifie pas', async () => {
  // Sans confrontation au bien deja valide, un identifiant de lien suffirait a
  // modifier le lien d'un autre compte.
  reinit()
  etat.liens.push({ id: '22222222-2222-4222-8222-222222222222', property_id: 'autre-bien', token: 'y'.repeat(43), active: true })
  const r = await appeler('PATCH', { bien: 'uuid-bien' }, { bien: 'uuid-bien', id: '22222222-2222-4222-8222-222222222222', active: false })
  assert.equal(r.code, 404)
  assert.equal(r.corps.error, 'lien_inconnu')
})

// ─── La politique d'annulation ──────────────────────────────────────────────
test('seules les quatre politiques du §2 sont acceptees', async () => {
  reinit()
  for (const p of ['non_remboursable', 'j14', 'j7', 'flexible_j2']) {
    assert.equal((await appeler('POST', { bien: 'uuid-bien' }, { bien: 'uuid-bien', action: 'politique', politique: p })).code, 200, p)
  }
  const r = await appeler('POST', { bien: 'uuid-bien' }, { bien: 'uuid-bien', action: 'politique', politique: 'gratuit_toujours' })
  assert.equal(r.code, 400)
  assert.deepEqual(r.corps.valides, ['non_remboursable', 'j14', 'j7', 'flexible_j2'])
})

// ─── Ce que la liste dit a l hote ───────────────────────────────────────────
test('un bien qui ne peut pas vendre dit POURQUOI', async () => {
  // « Non vendable » sans motif envoie l'hote chercher au hasard.
  // ⚠ `base_price: null` N'EST PLUS BLOQUANT depuis le 8 septembre 2026 : le
  // prix se juge nuit par nuit. Le motif de blocage se cherche donc ailleurs.
  reinit({ base_price: null })
  const r = await appeler('GET', {})
  assert.equal(r.corps.biens[0].bloquant, null, 'sans prix de base, le bien peut vendre ses nuits tarifees')

  reinit({ provider_property_id: null })
  assert.equal((await appeler('GET', {})).corps.biens[0].bloquant, 'sans_lien_provider')

  reinit()
  assert.equal((await appeler('GET', {})).corps.biens[0].bloquant, null)
})

test("LE TEST QUI COMPTE : les DEUX lectures du bien demandent archive_le", async () => {
  // ⚠ CE TEST EXISTE PARCE QUE `raisonNonVendable` EST PURE : elle juge l'objet
  // qu'on lui donne. Une liste de `select` qui perd `archive_le` lui fait voir
  // `undefined` sur un bien range, donc « ce bien peut vendre » — et le test de
  // comportement juste en dessous resterait VERT, puisque le banc injecte la
  // colonne a la main. Le depot a deja paye exactement cet oubli sur
  // `base_price` : chaque creation de lien annoncait un bloquant a tort.
  // Constat de la revue de 3ab472d9 : mon commentaire promettait ce test, il
  // n'existait pas, et les deux lectures d'ici n'etaient couvertes par rien.
  // On lit la requete REELLEMENT emise, jamais la source du module.
  reinit()
  await appeler('GET', {})
  const liste = etat.requetes.find(x => x.table === 'properties')
  assert.ok(liste && liste.champs, 'la liste GET ne lit pas properties')
  assert.match(String(liste.champs), /\barchive_le\b/,
    `la liste GET demande « ${liste.champs} » : archive_le n y est pas`)

  reinit()
  await appeler('POST', { bien: 'uuid-bien' }, { bien: 'uuid-bien', label: 'Site vitrine' })
  const apres = etat.requetes.filter(x => x.table === 'properties' && x.champs)
  assert.ok(apres.length >= 1, 'la creation ne relit pas le bien complet')
  for (const q of apres) {
    assert.match(String(q.champs), /\barchive_le\b/,
      `une lecture de la creation demande « ${q.champs} » : archive_le n y est pas`)
  }
})

test("LE TEST QUI COMPTE : un bien ARCHIVE est annonce bloquant a l hote", async () => {
  // L'ecran de reservation directe affiche `bloquant` tel quel si le motif ne
  // lui est pas connu — c'est le second constat de la revue de 3ab472d9, ou
  // l'hote lisait la chaine technique « bien_archive » dans l'encadre rouge.
  reinit({ archive_le: '2026-11-03T20:42:19.342Z' })
  assert.equal((await appeler('GET', {})).corps.biens[0].bloquant, 'bien_archive')

  // Et a la creation d'un lien : on n'interdit pas, on PREVIENT.
  reinit({ archive_le: '2026-11-03T20:42:19.342Z' })
  const r = await appeler('POST', { bien: 'uuid-bien' }, { bien: 'uuid-bien', label: 'Site vitrine' })
  assert.equal(r.code, 200, 'la creation d un lien est refusee alors qu elle doit seulement prevenir')
  assert.equal(r.corps.bloquant, 'bien_archive',
    `le lien est cree en annoncant « ${r.corps.bloquant} »`)
})

test('la liste ne sort QUE les biens du compte', async () => {
  reinit()
  await appeler('GET', {})
  const q = etat.requetes.find(x => x.table === 'properties')
  assert.equal(q.filtres.user_id, 'uuid-hote')
})

test('l activation du moteur EST le lien : aucun drapeau separe', async () => {
  // Un second interrupteur creerait deux verites sur la meme question.
  const src = require('node:fs').readFileSync(
    require('node:path').join(__dirname, '..', 'api/booking-links.js'), 'utf8')
  assert.ok(!/moteur_actif|engine_enabled|booking_enabled/.test(src))
  // Et le kill switch d'automatisation n'a rien a faire ici.
  assert.ok(!/paused_at|automation_paused/.test(src.replace(/\/\/.*$/gm, '')))
})


// ─── CONSTATS DE REVIEW ─────────────────────────────────────────────────────
test('creer un lien sur un bien qui ne peut pas vendre PREVIENT', async () => {
  // L'outil de service remplace avertissait avant d'ecrire ; ce garde-fou
  // s'etait perdu dans le passage a l'app. Sans lui, l'hote voit « actif »,
  // colle l'URL, et chaque visiteur lit « ce logement n'est pas ouvert ».
  reinit({ inventory_units: 4 })
  const r = await appeler('POST', { bien: 'uuid-bien' }, { bien: 'uuid-bien', label: 'x' })
  assert.equal(r.code, 200, 'on n interdit pas : preparer un lien avant est legitime')
  assert.equal(r.corps.bloquant, 'multi_unites_non_supporte', 'mais on le DIT')

  reinit()
  assert.equal((await appeler('POST', { bien: 'uuid-bien' }, { bien: 'uuid-bien' })).corps.bloquant, null)
})

test('une politique passee sous une autre forme ne part pas brute en base', async () => {
  // `String(['j7']) === 'j7'` passait la liste blanche, puis `['j7']` partait tel
  // quel dans l'update : 500 au lieu d'un 400 explicite.
  reinit()
  const r = await appeler('POST', { bien: 'uuid-bien' }, { bien: 'uuid-bien', action: 'politique', politique: ['j7'] })
  assert.equal(r.code, 200)
  const ecr = etat.ecritures.find(e => e.table === 'properties')
  assert.strictEqual(ecr.maj.cancellation_policy, 'j7', 'la valeur NORMALISEE, pas la brute')
})

test('un identifiant de lien mal forme rend 404, pas 500', async () => {
  // `.eq('id', …)` sur une colonne uuid avec une valeur qui n'en est pas fait
  // ECHOUER la requete — piege deja grave dans lib/require-permission.js.
  reinit()
  for (const mauvais of ['pas-un-uuid', '1', '', "' or 1=1--"]) {
    const r = await appeler('PATCH', { bien: 'uuid-bien' }, { bien: 'uuid-bien', id: mauvais, active: false })
    assert.equal(r.code, 404, `id « ${mauvais} »`)
    assert.equal(r.corps.error, 'lien_inconnu')
  }
})

// ─── Passage en V5 (spec-pages-v5.md §3.3) ──────────────────────────────────
test('PRIVE AVANT LE PREMIER REFUS : le 405 porte `private, no-store`', async () => {
  // ⚠ Dette 90 : le 405 de méthode partait SANS en-tête. Une réponse de compte
  // dit `private, no-store` quel que soit le chemin qui la produit.
  reinit()
  const r = await appeler('DELETE', {})
  assert.equal(r.code, 405)
  assert.equal(r.entetes['cache-control'], 'private, no-store')
})

test('la liste annonce son nombre de requetes dans Server-Timing', async () => {
  reinit()
  etat.liens = [{ id: 'l1', property_id: 'uuid-bien', token: 't', label: 'Site', price_coefficient: 100, active: true }]
  const r = await appeler('GET', {})
  assert.equal(r.code, 200)
  assert.match(r.entetes['server-timing'], /^total;dur=\d+;desc="\d+ requêtes"$/)
})

test('LE TEST QUI COMPTE : une borne atteinte REFUSE au lieu de tronquer', async () => {
  // PostgREST rend 1000 lignes sans erreur. Une liste coupée montrerait un
  // logement sans ses liens, et l'hôte en recréerait un pour une adresse qui
  // vend déjà. On lit une ligne de plus que la borne : si elle vient, 500.
  reinit()
  etat.liens = Array.from({ length: 1500 }, (_, i) =>
    ({ id: 'l' + i, property_id: 'uuid-bien', token: 't' + i, label: '', price_coefficient: 100, active: true }))
  const r = await appeler('GET', {})
  assert.equal(r.code, 500)
  assert.equal(r.corps.error, 'indisponible')
  const lect = etat.requetes.filter(q => q.table === 'booking_links')
  assert.ok(lect.length && lect.every(q => q.limite === 1000), 'chaque lecture des liens est bornee a la borne + 1, sous le plafond PostgREST')
  const props = etat.requetes.filter(q => q.table === 'properties')
  assert.ok(props.every(q => q.limite === 501), 'la lecture des logements aussi')
})

test('sous la borne, rien ne change : 999 liens passent', async () => {
  reinit()
  etat.liens = Array.from({ length: 999 }, (_, i) =>
    ({ id: 'l' + i, property_id: 'uuid-bien', token: 't' + i, label: '', price_coefficient: 100, active: true }))
  const r = await appeler('GET', {})
  assert.equal(r.code, 200)
  assert.equal(r.corps.biens[0].liens.length, 999)
})

test('la lecture des liens d UN bien est bornee aussi', async () => {
  reinit()
  etat.liens = Array.from({ length: 1000 }, (_, i) =>
    ({ id: 'l' + i, property_id: 'uuid-bien', token: 't' + i, label: '', price_coefficient: 100, active: true }))
  const r = await appeler('GET', { bien: 'uuid-bien' })
  assert.equal(r.code, 500)
  assert.equal(r.corps.error, 'indisponible')
})
