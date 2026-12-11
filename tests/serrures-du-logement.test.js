// tests/serrures-du-logement.test.js — les codes d'accès d'UN logement
// (Réglages V5, étape 3 ; lib/serrures/du-logement.js ; spec-reglages-v5.md
// §15.2 et §15.5 ; décisions Q1 et Q11 de Thierry).
//
// Ce que ces tests tiennent, dans l'ordre où un défaut coûterait :
//   1. une serrure se cherche PARMI CELLES DU LOGEMENT — jamais un appareil
//      désigné par le client ;
//   2. un code ne se supprime que s'il est SUR l'appareil de cette serrure, et
//      jamais s'il est hors ligne (calculé : il expire à sa date) ;
//   3. les refus de dates se disent AVANT tout appel à Seam ;
//   4. une serrure illisible chez Seam ne prive pas les autres.

process.env.SUPABASE_URL = process.env.SUPABASE_URL || 'http://localhost:54321'
process.env.SUPABASE_SERVICE_KEY = process.env.SUPABASE_SERVICE_KEY || 'test-key'

const test = require('node:test')
const assert = require('node:assert')
const migrees = require('../lib/cles-migrees')
const lib = require('../lib/serrures/du-logement')

const COMPTE = 'compte-titulaire'
const BIEN = { id: '58001ed1-e194-498a-94b4-606eece8f33d', user_id: COMPTE, provider: 'channex',
               provider_property_id: 'chx-bulle', migration_target_property_id: null }

// Le cœur : `property_locks` (clé TEXT du partenaire) → `locks`.
const LIENS = [
  { id: 'pl1', user_id: COMPTE, property_id: 'chx-bulle', role: 'entree', locks: { id: 'lk-1', label: 'Porte', brand: 'igloohome', seam_device_id: 'dev-porte', user_id: COMPTE } },
  { id: 'pl2', user_id: COMPTE, property_id: 'chx-bulle', role: 'boite', locks: { id: 'lk-2', label: 'Boîte à clés', brand: 'nuki', seam_device_id: 'dev-boite', user_id: COMPTE } },
  { id: 'pl3', user_id: COMPTE, property_id: 'chx-autre', role: 'entree', locks: { id: 'lk-3', label: 'Autre logement', brand: 'nuki', seam_device_id: 'dev-autre', user_id: COMPTE } },
  { id: 'pl4', user_id: 'compte-tiers', property_id: 'chx-bulle', role: 'entree', locks: { id: 'lk-4', label: 'Tiers', brand: 'nuki', seam_device_id: 'dev-tiers', user_id: 'compte-tiers' } }
]

function sb ({ liens = LIENS, migreesLignes = [], panneLiens = false } = {}) {
  const lectures = []
  return {
    lectures,
    from (table) {
      const f = {}
      let dans = null
      const q = {
        select () { return q },
        eq (c, v) { f[c] = v; return q },
        in (c, v) { dans = { c, v }; return q },
        limit () { return q },
        then (ok, ko) {
          lectures.push(table)
          let r
          if (table === 'provider_keys_migrated') r = { data: migreesLignes, error: null }
          else if (table === 'property_locks') {
            r = panneLiens ? { data: null, error: { message: 'panne' } }
              : { data: liens
                .filter(l => f.user_id === undefined || l.user_id === f.user_id)
                .filter(l => !dans || (dans.c === 'lock_id' ? dans.v.includes(l.locks && l.locks.id) : dans.v.includes(l.property_id)))
                .map(l => ({ ...l, lock_id: l.locks && l.locks.id })), error: null }
          } else r = { data: [], error: null }
          return Promise.resolve(r).then(ok, ko)
        }
      }
      return q
    }
  }
}

// Le double de Seam : il journalise chaque appel et rend ce qu'on lui dit.
function seam ({ statuts = {}, codes = {}, codeLu = null, genere = null, panne = [] } = {}) {
  const appels = []
  return {
    appels,
    async getStatus ({ seamDeviceId }) {
      appels.push(['getStatus', seamDeviceId])
      if (panne.includes(seamDeviceId)) throw new Error('Seam 500')
      return statuts[seamDeviceId] || { is_locked: true, battery_level: 80, raw: { capabilities_supported: ['online_access_codes'] } }
    },
    async listCodes ({ seamDeviceId }) {
      appels.push(['listCodes', seamDeviceId])
      if (panne.includes(seamDeviceId)) throw new Error('Seam 500')
      return codes[seamDeviceId] || []
    },
    async getCode ({ seamCodeId }) {
      appels.push(['getCode', seamCodeId])
      return typeof codeLu === 'function' ? codeLu(seamCodeId) : codeLu
    },
    async generateCode (o) {
      appels.push(['generateCode', o.seamDeviceId, o.pollForPin])
      return genere || { seam_code_id: 'nouveau', code: '4821', starts_at: o.startsAt, ends_at: o.endsAt }
    },
    async deleteCode ({ seamCodeId }) { appels.push(['deleteCode', seamCodeId]); return true }
  }
}

test.beforeEach(() => { migrees._vider() })

const DEMAIN = () => new Date(Date.now() + 86400000).toISOString()
const DANS = (j) => new Date(Date.now() + j * 86400000).toISOString()

test('serruresDuLogement : seulement les serrures DE CE logement ET de ce compte, avec leur appareil', async () => {
  const s = await lib.serruresDuLogement(sb(), COMPTE, BIEN, { perimetre: null })
  assert.deepStrictEqual(s.map(x => x.id), ['lk-1', 'lk-2'])
  assert.deepStrictEqual(s[0], { id: 'lk-1', nom: 'Porte', marque: 'igloohome', role: 'entree', appareil: 'dev-porte' })
})

test('serruresDuLogement : un lien vers la serrure d\'un AUTRE compte, ou sans propriétaire, est ignoré (constat 1)', async () => {
  const liens = [
    ...LIENS,
    { id: 'pl5', user_id: COMPTE, property_id: 'chx-bulle', role: 'entree', locks: { id: 'lk-9', label: 'Volée', brand: 'nuki', seam_device_id: 'dev-vol', user_id: 'compte-tiers' } },
    { id: 'pl6', user_id: COMPTE, property_id: 'chx-bulle', role: 'entree', locks: { id: 'lk-8', label: 'Orpheline', brand: 'nuki', seam_device_id: 'dev-orph', user_id: null } }
  ]
  const s = await lib.serruresDuLogement(sb({ liens }), COMPTE, BIEN, { perimetre: null })
  assert.deepStrictEqual(s.map(x => x.id), ['lk-1', 'lk-2'])
})

test('serruresDuLogement : une clé abandonnée par la migration ne rouvre pas sa serrure', async () => {
  const enMigration = { ...BIEN, provider_property_id: 'chx-autre', migration_target_property_id: 'chx-bulle' }
  const s = await lib.serruresDuLogement(sb({ migreesLignes: [{ provider_property_id: 'chx-autre' }] }), COMPTE, enMigration, { perimetre: null })
  assert.deepStrictEqual(s.map(x => x.id), ['lk-1', 'lk-2'], 'la clé migrée (chx-autre) est écartée')
})

test('serruresDuLogement : une panne de lecture du cœur LÈVE — jamais « aucune serrure »', async () => {
  await assert.rejects(() => lib.serruresDuLogement(sb({ panneLiens: true }), COMPTE, BIEN, { perimetre: null }), /illisibles/)
})

test('lireLeLogement : état et codes lus EN PARALLÈLE, deux appels Seam par serrure, rien de plus', async () => {
  const f = seam({
    statuts: { 'dev-porte': { is_locked: false, battery_level: 54, raw: { capabilities_supported: [] } } },
    codes: { 'dev-porte': [{ access_code_id: 'c1', name: 'Marie', code: '1234', starts_at: '2026-12-10T15:00:00Z', ends_at: '2026-12-12T10:00:00Z', is_offline_access_code: true, status: 'set' }] }
  })
  const r = await lib.lireLeLogement({ perimetre: null, sb: sb(), compte: COMPTE, bien: BIEN, apiKey: 'k', fournisseur: f })
  assert.strictEqual(r.appelsSeam, 4)
  assert.strictEqual(f.appels.length, 4)
  const porte = r.serrures.find(s => s.id === 'lk-1')
  assert.deepStrictEqual(porte.etat, { verrouillee: false, batterie: 54, hors_ligne: true })
  assert.deepStrictEqual(porte.codes, [{ id: 'c1', nom: 'Marie', code: '1234', debut: '2026-12-10T15:00:00Z', fin: '2026-12-12T10:00:00Z', hors_ligne: true, statut: 'set' }])
  assert.strictEqual(porte.erreur, null)
  assert.ok(!('appareil' in porte), 'l\'identifiant d\'appareil Seam ne sort jamais vers l\'écran')
})

test('lireLeLogement : une serrure en panne chez Seam est DITE, et les autres restent lisibles', async () => {
  const f = seam({ panne: ['dev-porte'] })
  const r = await lib.lireLeLogement({ perimetre: null, sb: sb(), compte: COMPTE, bien: BIEN, apiKey: 'k', fournisseur: f })
  const porte = r.serrures.find(s => s.id === 'lk-1')
  const boite = r.serrures.find(s => s.id === 'lk-2')
  assert.strictEqual(porte.erreur, 'seam')
  assert.strictEqual(porte.codes, null, 'une panne ne s\'affiche pas comme « aucun code »')
  assert.strictEqual(boite.erreur, null)
})

test('lireLeLogement : une serrure sans appareil ne coûte aucun appel Seam, et le dit', async () => {
  const liens = [{ ...LIENS[0], locks: { ...LIENS[0].locks, seam_device_id: null } }]
  const f = seam()
  const r = await lib.lireLeLogement({ perimetre: null, sb: sb({ liens }), compte: COMPTE, bien: BIEN, apiKey: 'k', fournisseur: f })
  assert.strictEqual(r.serrures[0].erreur, 'sans_appareil')
  assert.deepStrictEqual(f.appels, [])
})

test('champsDuCode : les refus de dates, et le nom borné', () => {
  const m = Date.parse('2026-12-09T12:00:00Z')
  assert.deepStrictEqual(lib.champsDuCode({ debut: '', fin: '2026-12-10' }, m), { refus: 'dates_invalides' })
  assert.deepStrictEqual(lib.champsDuCode({ debut: 'x', fin: '2026-12-10' }, m), { refus: 'dates_invalides' })
  assert.deepStrictEqual(lib.champsDuCode({ debut: '2026-12-11', fin: '2026-12-10' }, m), { refus: 'fin_avant_debut' })
  assert.deepStrictEqual(lib.champsDuCode({ debut: '2026-12-01', fin: '2026-12-08' }, m), { refus: 'fin_passee' })
  assert.deepStrictEqual(lib.champsDuCode({ debut: '2026-12-10', fin: '2028-01-01' }, m), { refus: 'trop_long' })
  const ok = lib.champsDuCode({ voyageur: '  ' + 'A'.repeat(80), debut: '2026-12-10T15:00:00Z', fin: '2026-12-12T10:00:00Z' }, m)
  assert.strictEqual(ok.nom.length, 60)
  assert.strictEqual(lib.champsDuCode({ voyageur: '   ', debut: '2026-12-10', fin: '2026-12-12' }, m).nom, 'Voyageur')
})

test('genererCode : un refus de dates ne touche ni le cœur ni Seam', async () => {
  const base = sb()
  const f = seam()
  const r = await lib.genererCode({ perimetre: null, sb: base, compte: COMPTE, bien: BIEN, serrure: 'lk-1', debut: DANS(3), fin: DANS(2), apiKey: 'k', fournisseur: f })
  assert.deepStrictEqual(r, { refus: 400, error: 'fin_avant_debut' })
  assert.deepStrictEqual(f.appels, [])
  assert.deepStrictEqual(base.lectures, [])
})

test('genererCode : une serrure d\'un AUTRE logement — même du compte — est refusée en 404, sans appel Seam', async () => {
  for (const serrure of ['lk-3', 'lk-4', 'dev-porte', '']) {
    const f = seam()
    const r = await lib.genererCode({ perimetre: null, sb: sb(), compte: COMPTE, bien: BIEN, serrure, debut: DEMAIN(), fin: DANS(3), apiKey: 'k', fournisseur: f })
    assert.strictEqual(r.refus, 404, serrure)
    assert.deepStrictEqual(f.appels, [], serrure)
  }
})

test('genererCode : l\'appareil vient du CŒUR, sans attente si Seam rend le numéro', async () => {
  const f = seam()
  const pauses = []
  const r = await lib.genererCode({ perimetre: null, sb: sb(), compte: COMPTE, bien: BIEN, serrure: 'lk-2', voyageur: 'Marie', debut: DEMAIN(), fin: DANS(3), apiKey: 'k', fournisseur: f, pause: async (ms) => pauses.push(ms) })
  assert.deepStrictEqual(f.appels[0], ['generateCode', 'dev-boite', false])
  assert.strictEqual(r.code.code, '4821')
  assert.strictEqual(r.code.nom, 'Marie')
  assert.deepStrictEqual(pauses, [])
})

test('genererCode : un numéro en cours de calcul est relu deux fois au plus (2 s puis 3 s), puis rendu SANS numéro', async () => {
  const f = seam({ genere: { seam_code_id: 'calc', code: null }, codeLu: () => ({ code: null }) })
  const pauses = []
  const r = await lib.genererCode({ perimetre: null, sb: sb(), compte: COMPTE, bien: BIEN, serrure: 'lk-1', debut: DEMAIN(), fin: DANS(3), apiKey: 'k', fournisseur: f, pause: async (ms) => pauses.push(ms) })
  assert.deepStrictEqual(pauses, [2000, 3000])
  assert.strictEqual(f.appels.filter(a => a[0] === 'getCode').length, 2)
  assert.strictEqual(r.code.id, 'calc')
  assert.strictEqual(r.code.code, null)
})

test('genererCode : le numéro trouvé à la première relecture arrête l\'attente', async () => {
  const f = seam({ genere: { seam_code_id: 'calc', code: null }, codeLu: () => ({ code: '7777' }) })
  const pauses = []
  const r = await lib.genererCode({ perimetre: null, sb: sb(), compte: COMPTE, bien: BIEN, serrure: 'lk-1', debut: DEMAIN(), fin: DANS(3), apiKey: 'k', fournisseur: f, pause: async (ms) => pauses.push(ms) })
  assert.deepStrictEqual(pauses, [2000])
  assert.strictEqual(r.code.code, '7777')
})

test('supprimerCode : un code d\'un AUTRE appareil est refusé en 404, et rien n\'est supprimé', async () => {
  const f = seam({ codeLu: () => ({ access_code_id: 'c9', device_id: 'dev-autre', is_offline_access_code: false }) })
  const r = await lib.supprimerCode({ perimetre: null, sb: sb(), compte: COMPTE, bien: BIEN, serrure: 'lk-2', code: 'c9', apiKey: 'k', fournisseur: f })
  assert.strictEqual(r.refus, 404)
  assert.ok(!f.appels.some(a => a[0] === 'deleteCode'))
})

test('supprimerCode : un code introuvable chez Seam (404) est refusé en 404', async () => {
  const f = seam({ codeLu: () => { const e = new Error('not found'); e.status = 404; throw e } })
  const r = await lib.supprimerCode({ perimetre: null, sb: sb(), compte: COMPTE, bien: BIEN, serrure: 'lk-2', code: 'c9', apiKey: 'k', fournisseur: f })
  assert.strictEqual(r.refus, 404)
  assert.ok(!f.appels.some(a => a[0] === 'deleteCode'))
})

test('supprimerCode : une PANNE de Seam n\'est pas « ce code n\'est pas sur cette serrure » — 503, rien de supprimé', async () => {
  // « Je ne sais pas » n'est pas « non » (constat 5 de la relecture 1).
  for (const panne of [Object.assign(new Error('Seam 500'), { status: 500 }), new Error('délai dépassé')]) {
    const f = seam({ codeLu: () => { throw panne } })
    const r = await lib.supprimerCode({ perimetre: null, sb: sb(), compte: COMPTE, bien: BIEN, serrure: 'lk-2', code: 'c9', apiKey: 'k', fournisseur: f })
    assert.deepStrictEqual(r, { refus: 503, error: 'seam' }, panne.message)
    assert.ok(!f.appels.some(a => a[0] === 'deleteCode'))
  }
})

test('supprimerCode : un code HORS LIGNE est refusé en 409 — il expire à sa date', async () => {
  const f = seam({ codeLu: () => ({ access_code_id: 'c1', device_id: 'dev-porte', is_offline_access_code: true }) })
  const r = await lib.supprimerCode({ perimetre: null, sb: sb(), compte: COMPTE, bien: BIEN, serrure: 'lk-1', code: 'c1', apiKey: 'k', fournisseur: f })
  assert.deepStrictEqual(r, { refus: 409, error: 'hors_ligne' })
  assert.ok(!f.appels.some(a => a[0] === 'deleteCode'))
})

test('supprimerCode : un code de CETTE serrure, en ligne, est supprimé', async () => {
  const f = seam({ codeLu: () => ({ access_code_id: 'c2', device_id: 'dev-boite', is_offline_access_code: false }) })
  const r = await lib.supprimerCode({ perimetre: null, sb: sb(), compte: COMPTE, bien: BIEN, serrure: 'lk-2', code: 'c2', apiKey: 'k', fournisseur: f })
  assert.deepStrictEqual(r, { supprime: true })
  assert.deepStrictEqual(f.appels.at(-1), ['deleteCode', 'c2'])
})

test('supprimerCode : sans code désigné → 400, aucun appel', async () => {
  const f = seam()
  const r = await lib.supprimerCode({ perimetre: null, sb: sb(), compte: COMPTE, bien: BIEN, serrure: 'lk-2', code: '', apiKey: 'k', fournisseur: f })
  assert.strictEqual(r.refus, 400)
  assert.deepStrictEqual(f.appels, [])
})


// ─── Q12 (Thierry, 9 décembre 2026) : le périmètre du membre ──────────────

test('Q12 : une serrure rattachée AUSSI à un logement hors du périmètre est écartée — porte partagée ou rattachement forcé', async () => {
  // lk-2 est la serrure de « chx-autre » ; on la rattache aussi à chx-bulle
  // (le scénario du constat 1). lk-1 n'est rattachée qu'à chx-bulle.
  const liens = [
    LIENS[0],
    { ...LIENS[1], property_id: 'chx-bulle' },
    { id: 'pl7', user_id: COMPTE, property_id: 'chx-autre', role: 'entree', locks: LIENS[1].locks }
  ]
  const base = sb({ liens })
  const membre = await lib.serruresDuLogement(base, COMPTE, BIEN, { perimetre: ['chx-bulle', BIEN.id] })
  assert.deepStrictEqual(membre.map(x => x.id), ['lk-1'])
  const titulaire = await lib.serruresDuLogement(sb({ liens }), COMPTE, BIEN, { perimetre: null })
  assert.deepStrictEqual(titulaire.map(x => x.id), ['lk-1', 'lk-2'], 'le titulaire garde la porte partagée')
})

test('Q12 : générer sur la serrure partagée est refusé en 404 au membre limité, sans appel Seam', async () => {
  const liens = [LIENS[0], { ...LIENS[1], property_id: 'chx-bulle' },
    { id: 'pl7', user_id: COMPTE, property_id: 'chx-autre', role: 'entree', locks: LIENS[1].locks }]
  const f = seam()
  const r = await lib.genererCode({ perimetre: null, sb: sb({ liens }), compte: COMPTE, bien: BIEN, serrure: 'lk-2', debut: DEMAIN(), fin: DANS(3), apiKey: 'k', fournisseur: f, perimetre: ['chx-bulle'] })
  assert.strictEqual(r.refus, 404)
  assert.deepStrictEqual(f.appels, [])
  const s = await lib.supprimerCode({ perimetre: null, sb: sb({ liens }), compte: COMPTE, bien: BIEN, serrure: 'lk-2', code: 'c2', apiKey: 'k', fournisseur: f, perimetre: ['chx-bulle'] })
  assert.strictEqual(s.refus, 404)
  assert.deepStrictEqual(f.appels, [])
})

test('Q12 : un périmètre VIDE n\'ouvre rien, et une panne de lecture des rattachements LÈVE (échec fermé)', async () => {
  assert.deepStrictEqual(await lib.serruresDuLogement(sb(), COMPTE, BIEN, { perimetre: [] }), [])
  const base = sb()
  const from = base.from.bind(base)
  let appels = 0
  base.from = (t) => {
    const q = from(t)
    if (t !== 'property_locks') return q
    if (++appels === 1) return q
    const then = () => Promise.resolve({ data: null, error: { message: 'panne' } })
    return { ...q, select () { return this }, eq () { return this }, in () { return this }, limit () { return { then: (ok, ko) => then().then(ok, ko) } } }
  }
  await assert.rejects(() => lib.serruresDuLogement(base, COMPTE, BIEN, { perimetre: ['chx-bulle'] }), /illisibles/)
})


// ─── Relecture 2 (constats 2 à 5) ─────────────────────────────────────────

test('relecture 2, constat 5 : `perimetre` est OBLIGATOIRE — l\'oublier lève, au lieu de donner la vue du titulaire', async () => {
  await assert.rejects(() => lib.serruresDuLogement(sb(), COMPTE, BIEN), /perimetre/)
  await assert.rejects(() => lib.serruresDuLogement(sb(), COMPTE, BIEN, {}), /perimetre/)
})

test('relecture 2, constat 2 : un rattachement ANCIEN sans `user_id` (ou d\'un autre compte) compte quand même — la serrure reste écartée', async () => {
  for (const autre of [null, 'compte-tiers']) {
    const liens = [LIENS[0], { ...LIENS[1], property_id: 'chx-bulle' },
      { id: 'pl7', user_id: autre, property_id: 'chx-autre', role: 'entree', locks: LIENS[1].locks }]
    const s = await lib.serruresDuLogement(sb({ liens }), COMPTE, BIEN, { perimetre: ['chx-bulle'] })
    assert.deepStrictEqual(s.map(x => x.id), ['lk-1'], `user_id du rattachement : ${autre}`)
  }
})

test('relecture 2, constat 3 : une serrure rattachée sous la clé CIBLE de migration du logement reste au membre', async () => {
  const enMigration = { ...BIEN, provider_property_id: 'b24-bulle', migration_target_property_id: 'chx-bulle' }
  const s = await lib.serruresDuLogement(sb(), COMPTE, enMigration, { perimetre: ['b24-bulle', BIEN.id] })
  assert.deepStrictEqual(s.map(x => x.id), ['lk-1', 'lk-2'])
})

test('relecture 2, constat 4 : 500 rattachements ou plus — on refuse, on ne laisse pas passer ce qui est coupé', async () => {
  const beaucoup = Array.from({ length: 500 }, (_, i) => ({ id: 'px' + i, user_id: COMPTE, property_id: 'chx-bulle', role: 'entree', locks: LIENS[0].locks }))
  await assert.rejects(() => lib.serruresDuLogement(sb({ liens: [...LIENS, ...beaucoup] }), COMPTE, BIEN, { perimetre: ['chx-bulle'] }), /borne/)
})
