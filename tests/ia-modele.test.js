// tests/ia-modele.test.js — le modèle Claude d'HôteSmart (lib/ia/modele.js)
// et l'inventaire de ses appels.
//
// ⚠ DÉCISION DE THIERRY DU 21 NOVEMBRE 2026 : tout HôteSmart passe sur
// Haiku 5.5, en appel direct chez Anthropic. Ce modèle RAISONNE avant de
// répondre : un bloc `thinking` peut précéder le texte, et le raisonnement se
// compte dans `max_tokens`. Une seule lecture par position (`content[0].text`)
// ou un seul plafond réglé pour Haiku 4.5 suffit à faire échouer un appel en
// silence — d'où l'inventaire ci-dessous, qui refuse le retour de l'un ou de
// l'autre dans n'importe quel fichier qui appelle le modèle.

const test = require('node:test')
const assert = require('node:assert')
const fs = require('node:fs')
const path = require('node:path')
const IA = require('../lib/ia/modele')

const RACINE = path.join(__dirname, '..')

test('le modèle d’HôteSmart est Haiku 5.5, identifiant fixe sans date', () => {
  assert.strictEqual(IA.MODELE, 'claude-haiku-5-5')
})

test('raisonne : Haiku 4.5 et les Claude 3 non ; Haiku 5.5, Sonnet, Opus oui', () => {
  for (const m of ['claude-haiku-4-5-20251001', 'claude-haiku-4-5', 'claude-3-5-haiku-20241022']) assert.strictEqual(IA.raisonne(m), false, m)
  for (const m of ['claude-haiku-5-5', 'claude-sonnet-5-5', 'claude-opus-5-5']) assert.strictEqual(IA.raisonne(m), true, m)
})

test('maxTokens ajoute la marge du raisonnement, et seulement à un modèle qui raisonne', () => {
  assert.strictEqual(IA.maxTokens('claude-haiku-5-5', 500), 500 + IA.MARGE_RAISONNEMENT)
  assert.strictEqual(IA.maxTokens('claude-haiku-4-5-20251001', 500), 500)
  assert.ok(IA.MARGE_RAISONNEMENT >= 2000)
})

test('effortBas : `low` sur un modèle qui raisonne, rien sur Haiku 4.5 (il rend 400 sur ce paramètre)', () => {
  assert.deepStrictEqual(IA.effortBas('claude-haiku-5-5'), { output_config: { effort: 'low' } })
  assert.deepStrictEqual(IA.effortBas('claude-haiku-4-5-20251001'), {})
})

test('LE TEST QUI COMPTE : texteDe lit les blocs `text`, jamais le raisonnement, quelle que soit leur place', () => {
  const r = { content: [
    { type: 'thinking', thinking: '', signature: 's' },
    { type: 'text', text: 'Bonjour ' },
    { type: 'redacted_thinking', data: 'x' },
    { type: 'text', text: 'Ana' }] }
  assert.strictEqual(IA.texteDe(r), 'Bonjour Ana')
  // Une réponse coupée APRÈS la réflexion, avant le texte : vide, pas le raisonnement.
  assert.strictEqual(IA.texteDe({ content: [{ type: 'thinking', thinking: 'je pense…', signature: 's' }], stop_reason: 'max_tokens' }), '')
  for (const vide of [null, undefined, {}, { content: null }, { content: 'texte' }]) assert.strictEqual(IA.texteDe(vide), '')
})

// ─── L'inventaire ───────────────────────────────────────────────────────────
// Tous les fichiers de production qui appellent le modèle. Le Labo IA passe par
// OpenRouter (autre API, autre format) : il n'est pas concerné.
function fichiersJs (dossier) {
  const out = []
  for (const e of fs.readdirSync(path.join(RACINE, dossier), { withFileTypes: true })) {
    const rel = path.join(dossier, e.name)
    if (e.isDirectory()) out.push(...fichiersJs(rel))
    else if (e.name.endsWith('.js')) out.push(rel)
  }
  return out
}
const APPELANTS = [...fichiersJs('api'), ...fichiersJs('lib')]
  .filter(f => /\.messages\.create\(/.test(fs.readFileSync(path.join(RACINE, f), 'utf8')))

test('l’inventaire trouve bien les appels au modèle (sinon le contrôle ci-dessous ne contrôle rien)', () => {
  for (const attendu of ['api/grok.js', 'api/extract-kb.js', 'lib/cron-classify.js', 'lib/cron-messages.js',
    'lib/charges/lecture.js', 'lib/avis/redaction.js', 'lib/avis/traduction.js', 'lib/messages/traduction.js',
    'lib/messages/langue-voyageur.js', 'lib/cron-messages-classify.js', 'lib/cron-reviews-classify.js']) {
    assert.ok(APPELANTS.includes(attendu), `${attendu} absent de l'inventaire : ${APPELANTS.join(', ')}`)
  }
})

test('LE TEST QUI COMPTE : aucun fichier qui appelle le modèle ne lit la réponse par position, ni ne nomme Haiku 4.5 en dur', () => {
  const fautes = []
  for (const f of APPELANTS) {
    // Les commentaires disent POURQUOI on ne lit pas `content[0]` : on ne juge que le code.
    const code = fs.readFileSync(path.join(RACINE, f), 'utf8').split('\n')
      .filter(l => !/^\s*(\/\/|\*)/.test(l)).join('\n')
    if (/content\s*(\?\.)?\s*\[\s*0\s*\]/.test(code)) fautes.push(`${f} : lecture de content[0]`)
    if (/['"`]claude-haiku-4-5/.test(code)) fautes.push(`${f} : identifiant Haiku 4.5 en dur`)
  }
  assert.deepStrictEqual(fautes, [])
})
