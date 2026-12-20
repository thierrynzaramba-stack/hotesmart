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

// Les seuls morceaux permis dans une clé d'élément répété : des identifiants
// TECHNIQUES. Jamais un nom, un téléphone, un montant, un code d'accès, une clé.
const CLES_PERMISES = ['bien', 'date', 'mois', 'reservation', 'menage', 'prestataire', 'avis', 'logement', 'nuit']
// Ce qu'une expression de `data-aide-cle` ne doit jamais lire, même calculé.
const INTERDITS_CLE = /(nom|name|phone|t[eé]l[eé]phone|\btel\b|e-?mail|montant|amount|prix|price|tarif|code|token|jeton|secret|password|mot.?de.?passe|cle_?api|api_?key|iban)/i

const ID_REPERE = /^([a-z0-9]+(?:-[a-z0-9]+)*)\.([a-z0-9]+(?:-[a-z0-9]+)*)$/

/** Les balises ouvrantes d'un source (HTML ou JS qui fabrique du HTML). */
function balises (source) {
  return String(source).match(/<[a-zA-Z][^<>]*?>/g) || []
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
        const hors = morceaux.filter(x => !CLES_PERMISES.includes(x))
        if (!morceaux.length || hors.length) problemes.push(`${c.fichier} : repère "${id}", clé "${r.cle}" — seulement ${CLES_PERMISES.join(', ')}, séparés par |`)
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
        if (INTERDITS_CLE.test(v)) problemes.push(`${s.fichier} : data-aide-cle="${v}" — une clé TECHNIQUE seulement (réf du bien, date), jamais un nom, un montant ou un code`)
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

module.exports = { verifier, CLES_PERMISES, INTERDITS_CLE, ID_REPERE }
