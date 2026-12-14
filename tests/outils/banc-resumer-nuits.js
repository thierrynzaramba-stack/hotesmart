// Banc du script `scripts/resumer-comparables-nuits.js`, PRECHARGE par
// `node --require` dans un processus enfant (tests/comparables-nuits.test.js).
//
// ⚠ IL MESURE LE COMPORTEMENT, PAS LE TEXTE (review du 14 decembre, constat 8 :
// un motif sur le source ne voit pas un chemin payant atteint par un autre
// module). Trois portes fermees, et chacune laisse une trace :
//  - `fetch` leve : aucun octet ne sort, ni vers AirROI ni ailleurs ;
//  - `creerClient` d'AirROI leve : aucun client payant n'est construit ;
//  - Supabase est un double qui repond depuis BANC_DONNEES et consigne ses
//    gestes dans BANC_SORTIE.
//
// ⚠ LES DATES SE FABRIQUENT ICI, SUR L'HORLOGE DE L'ENFANT. Le decalage
// d'horloge des contre-epreuves ne traverse pas `spawnSync` : des dates
// calculees par le test parent vivraient dans un autre temps que le script
// (meme lecon que tests/airroi-client.test.js). Le test donne des ECARTS en
// jours ; le banc les pose sur l'horloge que le script lit, et rend le jour de
// capture attendu dans son premier geste.
const fs = require('fs')
const Module = require('module')
const path = require('path')
const { cleCanonique } = require(path.join(__dirname, '..', '..', 'lib', 'airroi', 'client.js'))

const brut = JSON.parse(fs.readFileSync(process.env.BANC_DONNEES, 'utf8'))
const sortie = process.env.BANC_SORTIE
const gestes = []
const consigner = (g) => { gestes.push(g); fs.writeFileSync(sortie, JSON.stringify(gestes)) }

const ilYA = (j) => new Date(Date.now() - j * 86400000)
const jourDans = (j) => new Date(Date.now() + j * 86400000).toISOString().slice(0, 10)
const jourParis = (d) => new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Europe/Paris', year: 'numeric', month: '2-digit', day: '2-digit'
}).format(d)
const donnees = {
  retenus: brut.retenus,
  cache: (brut.cache || []).map(c => ({
    cle: cleCanonique('GET /listings/live/calendar', { listing_id: c.listingId, currency: 'native' }),
    reponse: JSON.stringify({ results: [1, 2, 3].map(j => ({ date: jourDans(j), available: true, rate: c.prix })) }),
    recupere_le: ilYA(c.captureIlYA).toISOString()
  })),
  enPlace: (brut.enPlace || []).map(l => ({ releve_le: jourParis(new Date(Date.now() + l.releveDans * 86400000)), comparables_total: l.total }))
}
consigner({ geste: 'debut', capturesIlYA: Object.fromEntries((brut.cache || []).map(c => [c.listingId, jourParis(ilYA(c.captureIlYA))])) })

globalThis.fetch = async (url) => { consigner({ geste: 'fetch', url: String(url) }); throw new Error('BANC : reseau interdit') }

function double () {
  return {
    from (table) {
      const f = []
      const q = {
        select (cols) { f.push(['select', cols]); return q },
        eq (c, v) { f.push(['eq', c, v]); return q },
        neq (c, v) { f.push(['neq', c, v]); consigner({ geste: 'delete', table, filtres: f }); return Promise.resolve({ data: null, error: null }) },
        gt (c, v) { f.push(['gt', c, v]); return q },
        order () { return q },
        delete () { return q },
        filter () { return Promise.resolve({ data: donnees.cache, error: null }) },
        limit (n) {
          if (table === 'comparables_retenus') {
            const apres = (f.find(x => x[0] === 'gt') || [])[2] || 0
            return Promise.resolve({ data: donnees.retenus.filter(r => r.id > apres).slice(0, n), error: null })
          }
          if (table === 'comparables_nuits') return Promise.resolve({ data: donnees.enPlace || [], error: null })
          return Promise.resolve({ data: [], error: null })
        },
        upsert (lignes, opts) {
          consigner({ geste: 'upsert', table, n: lignes.length, opts, releve_le: lignes[0] && lignes[0].releve_le, total: lignes[0] && lignes[0].comparables_total })
          return { select: () => Promise.resolve({ data: lignes.map(l => ({ nuit: l.nuit })), error: null }) }
        }
      }
      return q
    }
  }
}

const charger = Module._load
Module._load = function (demande, parent, estPrincipal) {
  if (demande === '@supabase/supabase-js') return { createClient: () => double() }
  const mod = charger.apply(this, arguments)
  const resolu = (() => { try { return Module._resolveFilename(demande, parent) } catch (e) { return '' } })()
  if (resolu === path.join(__dirname, '..', '..', 'lib', 'airroi', 'client.js')) {
    return { ...mod, creerClient: () => { consigner({ geste: 'creerClient' }); throw new Error('BANC : client AirROI interdit') } }
  }
  return mod
}
