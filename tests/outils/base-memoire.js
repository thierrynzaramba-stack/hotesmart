// tests/outils/base-memoire.js — un double de supabase-js qui TIENT des lignes
// en mémoire et APPLIQUE ses requêtes : filtres (`eq`, `neq`, `in`, `is`,
// `not … is null`, `lt`, `lte`, `gt`, `gte`, aussi sur `colonne->>cle`), tri, bornes, projection des
// colonnes, `insert` / `update` / `delete` / `upsert` (avec `onConflict` et
// `ignoreDuplicates`), contraintes d'unicité et déclencheurs déclarés par le
// test. Et un stockage par bucket.
//
// ⚠ POURQUOI UN SECOND DOUBLE, à côté de `base-enregistreuse.js`. Celui-là
// répond ce que le test lui dicte, requête par requête : il prouve QUELLES
// requêtes partent. Celui-ci prouve ce qu'elles FONT, enchaînées — un tirage
// relu après une course, une validation qui suit un tirage, une photo
// remplacée dont l'ancien fichier part. Les deux se complètent ; aucun ne
// remplace la migration appliquée à un vrai Postgres (PGlite).
//
// Comme PostgREST, une lecture rend 1000 lignes au plus, sans erreur.
//
// Ce qu'il ne fait pas, et qu'un test ne doit donc pas lui demander : `or`
// (refusé, pour que l'oubli se voie), les jointures, la RLS.

const crypto = require('node:crypto')

const MAX_LIGNES = 1000
const copie = (x) => (x && typeof x === 'object') ? JSON.parse(JSON.stringify(x)) : x

function baseMemoire ({ tables = {}, uniques = {}, defauts = {}, declencheurs = {} } = {}) {
  const lignes = new Map(Object.entries(tables).map(([t, rows]) => [t, rows.map(copie)]))
  const requetes = []
  const pannes = new Set()          // `${table}:${op}` ou `${table}:*`
  const crochets = []               // (requête) => void, appelés avant l'exécution
  const fichiers = new Map()        // bucket → Map(chemin → octets)
  const gestes = []
  let stockageEnPanne = false

  const table = (t) => { if (!lignes.has(t)) lignes.set(t, []); return lignes.get(t) }
  const bucket = (b) => { if (!fichiers.has(b)) fichiers.set(b, new Map()); return fichiers.get(b) }

  // `colonne->>cle` : une clé d'une colonne JSON, lue en texte, comme
  // PostgREST (filtres et tri sur `snapshot->>departure`, par exemple).
  function valeur (l, c) {
    const i = String(c).indexOf('->>')
    if (i < 0) return l[c]
    const o = l[c.slice(0, i)]
    const v = o && typeof o === 'object' ? o[c.slice(i + 3)] : undefined
    return v === undefined || v === null ? v : String(v)
  }
  function passe (l, f) {
    const [op, c, v, w] = f
    const x = valeur(l, c)
    switch (op) {
      case 'eq': return x !== undefined && x !== null && String(x) === String(v)
      case 'neq': return x === undefined || x === null || String(x) !== String(v)
      case 'in': return (v || []).map(String).includes(String(x))
      case 'is': return v === null ? (x === null || x === undefined) : x === v
      case 'not':
        if (v === 'is' && w === null) return x !== null && x !== undefined
        throw new Error(`base-memoire : not(${c}, ${v}) non pris en charge`)
      case 'lt': return x !== null && x !== undefined && String(x) < String(v)
      case 'lte': return x !== null && x !== undefined && String(x) <= String(v)
      case 'gt': return x !== null && x !== undefined && String(x) > String(v)
      case 'gte': return x !== null && x !== undefined && String(x) >= String(v)
      default: throw new Error(`base-memoire : filtre ${op} non pris en charge`)
    }
  }
  function projeter (l, colonnes) {
    if (!colonnes || colonnes.trim() === '*' || /[(:]/.test(colonnes)) return copie(l)
    const o = {}
    for (const c of colonnes.split(',').map(s => s.trim()).filter(Boolean)) o[c] = l[c] === undefined ? null : copie(l[c])
    return o
  }
  function violation (t, l, sauf) {
    for (const cols of uniques[t] || []) {
      if (cols.some(c => l[c] === null || l[c] === undefined)) continue
      const autre = table(t).find(x => x !== sauf && cols.every(c => String(x[c]) === String(l[c])))
      if (autre) return { message: `duplicate key value violates unique constraint "${t}_${cols.join('_')}_key"`, code: '23505' }
    }
    return null
  }

  function from (t) {
    const r = { table: t, op: 'select', colonnes: null, retour: null, charge: null, options: null, filtres: [], ordre: [], limite: null, plage: null, unique: false }
    const choisies = () => table(t).filter(l => r.filtres.every(f => passe(l, f)))
    function executer () {
      requetes.push(r)
      for (const c of crochets) c(r)
      if (pannes.has(`${t}:${r.op}`) || pannes.has(`${t}:*`)) return { data: null, error: { message: 'panne simulée' } }
      if (r.op === 'select') {
        let res = choisies()
        for (const [c, asc] of [...r.ordre].reverse()) {
          res = res.slice().sort((a, b) => {
            const va = valeur(a, c), vb = valeur(b, c)
            const x = va === null || va === undefined ? '' : String(va)
            const y = vb === null || vb === undefined ? '' : String(vb)
            return (x < y ? -1 : x > y ? 1 : 0) * (asc === false ? -1 : 1)
          })
        }
        if (r.plage) res = res.slice(r.plage[0], r.plage[1] + 1)
        if (r.limite !== null) res = res.slice(0, r.limite)
        // ⚠ COMME POSTGREST : 1000 lignes au plus, SANS ERREUR (CLAUDE.md,
        // chargement rapide point 6). Sans cette coupe, un test d'une lecture
        // non paginée passerait contre le code qui tronque.
        res = res.slice(0, MAX_LIGNES)
        return { data: res.map(l => projeter(l, r.colonnes)), error: null }
      }
      if (r.op === 'insert' || r.op === 'upsert') {
        const entree = Array.isArray(r.charge) ? r.charge : [r.charge]
        const conflit = r.op === 'upsert' ? String((r.options || {}).onConflict || '').split(',').map(s => s.trim()).filter(Boolean) : []
        const faites = []
        for (const brut of entree) {
          const l = { ...(defauts[t] ? defauts[t]() : {}), ...copie(brut) }
          if (conflit.length) {
            const existante = table(t).find(x => conflit.every(c => String(x[c]) === String(l[c])))
            if (existante) {
              if ((r.options || {}).ignoreDuplicates) continue
              const fusion = { ...existante, ...copie(brut) }
              const e = violation(t, fusion, existante)
              if (e) return { data: null, error: e }
              Object.assign(existante, fusion)
              faites.push(existante)
              continue
            }
          }
          const e = violation(t, l, null) || (declencheurs[t] ? declencheurs[t](l, { table }) : null)
          if (e) return { data: null, error: e }
          table(t).push(l)
          faites.push(l)
        }
        return { data: r.retour !== null ? faites.map(l => projeter(l, r.retour)) : null, error: null }
      }
      if (r.op === 'update') {
        const vis = choisies()
        for (const l of vis) {
          const e = violation(t, { ...l, ...r.charge }, l)
          if (e) return { data: null, error: e }
        }
        for (const l of vis) Object.assign(l, copie(r.charge))
        return { data: r.retour !== null ? vis.map(l => projeter(l, r.retour)) : null, error: null }
      }
      if (r.op === 'delete') {
        const vis = choisies()
        lignes.set(t, table(t).filter(l => !vis.includes(l)))
        return { data: r.retour !== null ? vis.map(l => projeter(l, r.retour)) : null, error: null }
      }
      throw new Error(`base-memoire : opération ${r.op}`)
    }
    const fin = () => {
      const rep = executer()
      if (r.unique) {
        if (rep.error) return Promise.resolve({ data: null, error: rep.error })
        const d = rep.data || []
        if (d.length > 1) return Promise.resolve({ data: null, error: { message: 'plusieurs lignes pour un maybeSingle' } })
        return Promise.resolve({ data: d[0] || null, error: null })
      }
      return Promise.resolve(rep)
    }
    const q = {
      select (c) { if (r.op === 'select') r.colonnes = c || '*'; else r.retour = c || '*'; return q },
      insert (x) { r.op = 'insert'; r.charge = x; return q },
      update (x) { r.op = 'update'; r.charge = x; return q },
      upsert (x, o) { r.op = 'upsert'; r.charge = x; r.options = o || {}; return q },
      delete () { r.op = 'delete'; return q },
      eq (c, v) { r.filtres.push(['eq', c, v]); return q },
      neq (c, v) { r.filtres.push(['neq', c, v]); return q },
      in (c, v) { r.filtres.push(['in', c, v]); return q },
      is (c, v) { r.filtres.push(['is', c, v]); return q },
      not (c, o, v) { r.filtres.push(['not', c, o, v]); return q },
      lt (c, v) { r.filtres.push(['lt', c, v]); return q },
      lte (c, v) { r.filtres.push(['lte', c, v]); return q },
      gt (c, v) { r.filtres.push(['gt', c, v]); return q },
      gte (c, v) { r.filtres.push(['gte', c, v]); return q },
      or () { throw new Error('base-memoire : `or` non pris en charge') },
      order (c, o) { r.ordre.push([c, (o || {}).ascending]); return q },
      limit (n) { r.limite = n; return q },
      range (de, a) { r.plage = [de, a]; return q },
      maybeSingle () { r.unique = true; return fin() },
      single () { r.unique = true; return fin() },
      then (ok, ko) { return fin().then(ok, ko) }
    }
    return q
  }

  const storage = {
    from (b) {
      const geste = (nom, args, faire) => {
        gestes.push({ bucket: b, nom, args })
        if (stockageEnPanne) return Promise.resolve({ data: null, error: { message: 'stockage en panne' } })
        return Promise.resolve(faire())
      }
      return {
        upload: (chemin, octets, o = {}) => geste('upload', [chemin, o], () => {
          if (bucket(b).has(chemin) && !o.upsert) return { data: null, error: { message: 'The resource already exists' } }
          bucket(b).set(chemin, octets)
          return { data: { path: chemin }, error: null }
        }),
        remove: (chemins) => geste('remove', [chemins], () => {
          for (const c of chemins) bucket(b).delete(c)
          return { data: chemins.map(name => ({ name })), error: null }
        }),
        createSignedUrl: (chemin, s) => geste('createSignedUrl', [chemin, s], () => (
          { data: { signedUrl: `https://stockage.test/${b}/${chemin}?s=${s}` }, error: null })),
        createSignedUrls: (chemins, s) => geste('createSignedUrls', [chemins, s], () => ({
          data: chemins.map(p => bucket(b).has(p)
            ? { path: p, signedUrl: `https://stockage.test/${b}/${p}?s=${s}`, error: null }
            : { path: p, signedUrl: null, error: 'Object not found' }),
          error: null
        }))
      }
    }
  }

  return {
    client: { from, storage },
    lignes: (t) => table(t),
    fichiers: (b) => bucket(b),
    requetes,
    gestes,
    panne: (cle) => { pannes.add(cle) },
    reparer: (cle) => { if (cle) pannes.delete(cle); else pannes.clear() },
    crochet: (f) => { crochets.push(f) },
    stockage: (enPanne) => { stockageEnPanne = !!enPanne },
    uuid: () => crypto.randomUUID()
  }
}

module.exports = { baseMemoire }
