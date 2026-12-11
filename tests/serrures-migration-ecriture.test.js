// tests/serrures-migration-ecriture.test.js — la migration qui réserve
// l'écriture des serrures au titulaire (Q14, Thierry, 10 décembre 2026 ;
// spec-reglages-v5.md §15.9 ; relecture 2 de l'étape 3, constat 1).
//
// Ce que ce fichier tient (la PREUVE en base est le contrôle, exécuté sur
// staging puis en production : il n'y aura pas de troisième relecture) :
//   1. la politique `locks_write` ne lit plus que `auth.uid() = user_id`,
//      en lecture comme en vérification ;
//   2. la migration ne touche QUE cette politique — la lecture reste ;
//   3. le contrôle essaie vraiment une écriture (un autre : 0, le titulaire :
//      1), dans une transaction annulée ;
//   4. aucun code navigateur n'écrit `locks` : le coût fonctionnel est nul.

const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

const racine = path.join(__dirname, '..')
const lire = (f) => fs.readFileSync(path.join(racine, f), 'utf8')
const MIGRATION = 'migrations/2026-12-10-serrures-ecriture-titulaire.sql'
const CONTROLE = 'migrations/2026-12-10-controle-serrures-ecriture-titulaire.sql'
const sansCommentaires = (sql) => sql.split('\n').filter(l => !/^\s*--/.test(l)).join('\n')

test('la politique `locks_write` ne laisse écrire que le titulaire, en lecture ET en vérification', () => {
  const sql = sansCommentaires(lire(MIGRATION)).replace(/\s+/g, ' ')
  assert.match(sql, /drop policy if exists locks_write on public\.locks;/)
  assert.match(sql, /create policy locks_write on public\.locks for all to authenticated using \(auth\.uid\(\) = user_id\) with check \(auth\.uid\(\) = user_id\);/)
  assert.doesNotMatch(sql, /can_write/, 'plus aucun droit délégué sur l\'écriture d\'une serrure')
})

test('la migration ne touche QUE `locks_write` : la lecture et les autres tables restent', () => {
  const sql = sansCommentaires(lire(MIGRATION))
  const politiques = [...sql.matchAll(/(?:create|drop) policy(?: if exists)? (\w+) on ([\w.]+)/g)].map(m => `${m[1]}@${m[2]}`)
  assert.deepEqual([...new Set(politiques)], ['locks_write@public.locks'])
  assert.doesNotMatch(sql, /locks_select|property_locks|lock_alert_config|alter table (?!public\.locks enable row level security)/)
})

test('le contrôle ESSAIE une écriture sous le rôle des navigateurs, et finit par une exception qui ANNULE tout', () => {
  // L'éditeur SQL de Supabase n'affiche que le résultat de la dernière
  // instruction : un `rollback` final ne montrait rien (constaté le
  // 10 décembre 2026 au moment de l'appliquer sur staging). Le bloc `do`
  // finit donc par `raise exception`, qui annule ET affiche le résultat.
  const actif = sansCommentaires(lire(CONTROLE))
  assert.match(actif, /^do \$\$/m)
  assert.match(actif, /raise exception using message = format\(/)
  assert.doesNotMatch(actif, /\bcommit;/)
  assert.match(actif, /perform set_config\('role',\s*'authenticated', true\);/)
  assert.equal((actif.match(/update public\.locks\s+set label = label\s+where id = v_serrure;/g) || []).length, 2, 'deux essais : un autre, puis le titulaire')
  assert.equal((actif.match(/get diagnostics n_(autre|tit) = row_count;/g) || []).length, 2)
  // Chaque point est FAUX si son objet manque (REVIEW.md règle 16).
  assert.match(actif, /ok1 := coalesce\(/)
  assert.match(actif, /ok3 := v_serrure is not null\s+and n_autre = 0;/)
  assert.match(actif, /ok4 := v_serrure is not null\s+and n_tit = 1;/)
  assert.match(actif, /'absente'/)
  assert.match(actif, /'aucune serrure'/)
  assert.match(actif, /sur 4\./)  // La serrure d'essai est CRÉÉE par le bloc (staging n'en a aucune à un
  // compte) — et l'exception finale l'efface avec le reste.
  assert.match(actif, /insert into public\.locks\s+\(label, brand, seam_device_id, user_id\)/)
  assert.ok(actif.lastIndexOf('raise exception') > actif.indexOf('insert into public.locks'))
})

test('SQL collé à la main dans l\'éditeur : lignes de moins de 60 caractères (règle du dépôt)', () => {
  for (const f of [MIGRATION, CONTROLE]) {
    const longues = lire(f).split('\n').filter(l => l.length >= 60 && !/^\s*--/.test(l))
    assert.deepEqual(longues, [], f)
  }
})

test('aucun code navigateur n\'écrit `locks` — réserver l\'écriture au titulaire ne retire aucun geste', () => {
  const dossiers = ['pages', 'apps', 'shared', 'components', 'public']
  const fautifs = []
  const parcourir = (d) => {
    if (!fs.existsSync(path.join(racine, d))) return
    for (const e of fs.readdirSync(path.join(racine, d), { withFileTypes: true })) {
      const rel = path.join(d, e.name)
      if (e.isDirectory()) { if (e.name !== 'node_modules') parcourir(rel); continue }
      if (!/\.(html|js|mjs)$/.test(e.name)) continue
      const src = lire(rel)
      if (/from\(\s*['"]locks['"]\s*\)\s*\.\s*(insert|update|upsert|delete)\b/.test(src)) fautifs.push(rel)
    }
  }
  dossiers.forEach(parcourir)
  assert.deepEqual(fautifs, [])
})
