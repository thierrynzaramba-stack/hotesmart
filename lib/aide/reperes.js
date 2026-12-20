// lib/aide/reperes.js — LA COHÉRENCE DES REPÈRES D'AIDE (CLAUDE.md « AIDE
// HÔTESMART », spec-aide-hotesmart.md §10).
//
// Chaque fil pose les repères de SES écrans : `data-aide="<ecran>.<element>"`
// sur l'élément, une ligne au catalogue `shared/aide/reperes/<ecran>.json`, et
// `data-repere="<id>"` sur l'étape du guide qui le désigne. Rien ne les relie
// que ce contrôle : tests/aide-reperes.test.js le lance sur le dépôt, et le
// moteur de surlignage (lot 4) ne lira que des repères qui y passent.
//
// Fonctions PURES : elles reçoivent des textes, rendent la liste des
// problèmes (vide = cohérent). La lecture des fichiers est dans le test.

const { estEcran } = require('./ecrans')
const { sectionsMalIndexees } = require('./guide')

// Ce qu'une expression de `data-aide-cle` ne doit jamais lire, même calculé.
// ⚠ AUSSI LES TEXTES AFFICHÉS, pas seulement les champs nommés « nom » :
// `${p.label}` portait le nom d'une prestataire et passait le contrôle
// (constat 7 de la revue du fil logements, 20 décembre 2026). Un libellé, un
// titre, un texte, une adresse ou une personne (voyageur, client) ne sont
// jamais une clé technique ; un montant en centimes (`total_cents`) non plus.
// `\btext` et non `text` : « context » est un nom de variable courant, pas un
// texte affiché (review du 20 décembre 2026).
const INTERDITS_CLE = /(nom|name|phone|t[eé]l[eé]phone|\btel\b|e-?mail|montant|amount|cents|prix|price|tarif|code|token|jeton|secret|password|mot.?de.?passe|cle_?api|api_?key|iban|label|libell|titre|title|\btext|message|description|note|comment|body|adresse|address|city|ville|voyageur|guest|client)/i
// Un morceau de la clé déclarée au catalogue (`"cle": "bien|date"`) : un mot
// en minuscules qui nomme un identifiant TECHNIQUE (bien, date, onglet,
// champ…). La règle de CLAUDE.md interdit les données personnelles, pas un
// vocabulaire : une liste fermée refusait à tort `onglet`, `champ`, `periode`
// et `jour` du catalogue Ménages (mesuré le 20 décembre 2026 sur staging
// 2eb6d22f). Le voyageur n'est jamais une clé, même par son identifiant
// (refusé par INTERDITS_CLE).
const MORCEAU_CLE = /^[a-z]+(?:-[a-z]+)*$/

const ID_REPERE = /^([a-z0-9]+(?:-[a-z0-9]+)*)\.([a-z0-9]+(?:-[a-z0-9]+)*)$/

/**
 * Les balises ouvrantes d'un source (HTML ou JS qui fabrique du HTML).
 *
 * ⚠ Dans un gabarit JS, une expression `${…}` peut contenir `<` ou `>` : une
 * fonction fléchée (`${ms.map(x => x.id)}`), une comparaison. Lus tels quels,
 * ils coupent la balise, et tout attribut posé APRÈS l'expression disparaît du
 * contrôle — c'est ainsi que `menages.case-menage`, bien posé dans
 * pages/menages.html, était déclaré « posé sur aucun élément » (20 décembre
 * 2026). On neutralise donc `<` et `>` dans le CODE des expressions, en
 * gardant tout le reste du texte (`data-aide-cle` est toujours lu en entier),
 * et en laissant intact le HTML d'un gabarit imbriqué dans une expression
 * (`${ok ? `<button data-aide="…">` : ''}`) : ce sont de vraies balises.
 */
function balises (source) {
  return neutraliserExpressions(String(source)).match(/<[a-zA-Z][^<>]*?>/g) || []
}

const NEUTRE = '\u2063'

function neutraliserExpressions (s) {
  // Pile : 'texte' (le fond du fichier), 'gabarit' (un `…` ouvert DANS une
  // expression), ou une expression { profondeur } d'accolades.
  const pile = ['texte']
  let out = ''
  for (let i = 0; i < s.length; i++) {
    const c = s[i]
    const haut = pile[pile.length - 1]
    if (typeof haut === 'string') {
      if (haut === 'gabarit' && c === '\\') { out += c + (s[i + 1] || ''); i++; continue }
      if (c === '$' && s[i + 1] === '{') { pile.push({ profondeur: 1 }); out += '${'; i++; continue }
      if (haut === 'gabarit' && c === '`') pile.pop()
      out += c
      continue
    }
    if (c === "'" || c === '"') {
      // Une chaîne du code de l'expression : lue d'un bloc, ses accolades ne
      // comptent pas.
      let j = i + 1
      while (j < s.length && s[j] !== c && s[j] !== '\n') j += s[j] === '\\' ? 2 : 1
      out += s.slice(i, j + 1).replace(/[<>]/g, NEUTRE)
      i = j
      continue
    }
    if (c === '`') { pile.push('gabarit'); out += c; continue }
    if (c === '{') haut.profondeur++
    else if (c === '}' && --haut.profondeur === 0) pile.pop()
    out += (c === '<' || c === '>') ? NEUTRE : c
  }
  return out
}

const valeurs = (balise, nom) => {
  const re = new RegExp(`\\s${nom}=(?:"([^"]*)"|'([^']*)')`, 'g')
  const out = []
  let m
  while ((m = re.exec(balise))) out.push(m[1] !== undefined ? m[1] : m[2])
  return out
}

/**
 * @param catalogues  [{ fichier, texte }]  shared/aide/reperes/*.json
 * @param sources     [{ fichier, texte }]  les fichiers du front
 * @param guide       le texte de pages/guide.html
 * @param sections    lireSections(guide) de lib/aide/guide.js
 * @returns [string]  les problèmes, un par ligne
 */
function verifier ({ catalogues = [], sources = [], guide = '', sections = [] }) {
  const problemes = []
  const ids = new Map() // id -> fichier du catalogue

  for (const c of catalogues) {
    let o
    try { o = JSON.parse(c.texte) } catch { problemes.push(`${c.fichier} : JSON illisible`); continue }
    const attendu = String(c.fichier).split('/').pop().replace(/\.json$/, '')
    if (!o || typeof o !== 'object' || o.ecran !== attendu) { problemes.push(`${c.fichier} : "ecran" doit valoir "${attendu}" (le nom du fichier)`); continue }
    if (!estEcran(o.ecran)) problemes.push(`${c.fichier} : l'écran "${o.ecran}" est inconnu de lib/aide/ecrans.js`)
    if (!Array.isArray(o.reperes)) { problemes.push(`${c.fichier} : "reperes" doit être une liste`); continue }
    for (const r of o.reperes) {
      const id = r && r.id
      const m = ID_REPERE.exec(String(id || ''))
      if (!m || m[1] !== o.ecran) { problemes.push(`${c.fichier} : repère "${id}" — forme attendue "${o.ecran}.<element>", minuscules et tirets`); continue }
      if (ids.has(id)) problemes.push(`${c.fichier} : repère "${id}" déjà déclaré dans ${ids.get(id)}`)
      ids.set(id, c.fichier)
      if (typeof r.libelle !== 'string' || !r.libelle.trim()) problemes.push(`${c.fichier} : repère "${id}" sans libellé (c'est ce que l'IA dira à l'hôte)`)
      if (r.cle !== undefined && r.cle !== null) {
        const morceaux = String(r.cle).split('|')
        const hors = morceaux.filter(x => !MORCEAU_CLE.test(x) || INTERDITS_CLE.test(x))
        if (hors.length) problemes.push(`${c.fichier} : repère "${id}", clé "${r.cle}" — des identifiants TECHNIQUES en minuscules, séparés par | (bien, date, onglet…), jamais un nom, un voyageur, un montant ni un code`)
      }
    }
  }

  const poses = new Set()
  for (const s of sources) {
    for (const b of balises(s.texte)) {
      const aides = valeurs(b, 'data-aide')
      const cles = valeurs(b, 'data-aide-cle')
      for (const v of aides) {
        if (/\$\{|\+\s*['"]|['"]\s*\+/.test(v)) { problemes.push(`${s.fichier} : data-aide="${v}" doit être écrit en toutes lettres (le catalogue se vérifie au texte)`); continue }
        if (!ids.has(v)) problemes.push(`${s.fichier} : data-aide="${v}" absent des catalogues shared/aide/reperes/`)
        poses.add(v)
      }
      for (const v of cles) {
        if (!aides.length) problemes.push(`${s.fichier} : data-aide-cle sans data-aide sur la même balise`)
        if (INTERDITS_CLE.test(v)) problemes.push(`${s.fichier} : data-aide-cle="${v}" — une clé TECHNIQUE seulement (réf du bien, date), jamais un nom, un texte affiché (libellé, titre), une adresse, un montant ou un code`)
      }
      // L'espace `data-aide-*` est RÉSERVÉ aux repères : un autre attribut
      // qui le partage serait lu par le moteur.
      for (const autre of b.match(/\sdata-aide-[a-z0-9-]+(?=[\s=>/])/g) || []) {
        if (autre.trim() !== 'data-aide-cle') problemes.push(`${s.fichier} : attribut ${autre.trim()} — l'espace data-aide-* est réservé aux repères`)
      }
      if (/\sdata-aide(?=[\s>/])/.test(b)) problemes.push(`${s.fichier} : data-aide sans valeur`)
    }
  }
  for (const [id, fichier] of ids) {
    if (!poses.has(id)) problemes.push(`${fichier} : repère "${id}" posé sur aucun élément (data-aide="${id}" introuvable)`)
  }

  for (const b of balises(guide)) {
    for (const v of valeurs(b, 'data-repere')) {
      if (!ids.has(v)) problemes.push(`pages/guide.html : data-repere="${v}" absent des catalogues`)
    }
  }
  for (const nom of sectionsMalIndexees(sections)) {
    problemes.push(`pages/guide.html : section "${nom}" — data-ecrans absent, ou écran inconnu de lib/aide/ecrans.js (« general » pour une section sans écran)`)
  }
  return problemes
}

module.exports = { verifier, INTERDITS_CLE, MORCEAU_CLE, ID_REPERE }
