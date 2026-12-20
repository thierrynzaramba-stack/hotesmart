// lib/aide/guide.js — LE GUIDE, LU PAR L'AIDE (niveau 1).
//
// La source est pages/guide.html, la page que les hôtes lisent : l'aide ne
// tient pas une seconde version du guide (deux copies divergent). Chaque
// `<section>` porte `data-ecrans="calendrier,messages"` — les écrans dont elle
// parle — ou `data-ecrans="general"` (tests/aide-reperes.test.js le tient).
//
// ⚠ ON N'ENVOIE PAS TOUT LE GUIDE AU MODÈLE (spec §3, N1 ; coût et
// pertinence) : les sections de l'écran où se trouve l'hôte d'abord, puis
// celles dont les mots rejoignent sa question, dans un budget de caractères.
// Le modèle reçoit aussi le titre de toutes les autres, pour savoir qu'elles
// existent sans en inventer le contenu.
//
// Le fichier est lu une fois par instance (`includeFiles` de api/aide.js dans
// vercel.json) : il ne change qu'à un déploiement.

const fs = require('fs')
const path = require('path')
const { estEcran, GENERAL } = require('./ecrans')

const FICHIER = path.join(__dirname, '..', '..', 'pages', 'guide.html')
// Environ 6 000 tokens de guide par question : la place de 4 à 8 sections.
const BUDGET = 24000

const ENTITES = { '&nbsp;': ' ', '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#39;': '\'', '&rsquo;': '’', '&laquo;': '«', '&raquo;': '»', '&hellip;': '…' }
const decoder = (t) => t.replace(/&[a-z#0-9]+;/gi, e => ENTITES[e.toLowerCase()] ?? e)

/** Le texte lisible d'un fragment HTML : listes en tirets, titres sur leur ligne. */
function texteDe (html) {
  return decoder(String(html)
    .replace(/<(script|style)[\s\S]*?<\/\1>/gi, '')
    .replace(/<li[^>]*>/gi, '\n- ')
    .replace(/<h3[^>]*>/gi, '\n\n')
    .replace(/<\/(p|h3|ul|ol|div|summary|details|tr)>/gi, '\n')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<[^>]+>/g, ''))
    .replace(/[ \t]+/g, ' ')
    .replace(/ *\n */g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

const attribut = (balise, nom) => {
  const m = new RegExp(`\\s${nom}="([^"]*)"`, 'i').exec(balise)
  return m ? m[1] : null
}

/**
 * Les sections du guide : [{ id, titre, ecrans: [...], texte }]. `id` vient de
 * la section, ou de son titre `<h2 id>` quand la section n'en porte pas.
 */
function lireSections (html) {
  const sections = []
  const re = /<section\b([^>]*)>([\s\S]*?)<\/section>/gi
  let m
  while ((m = re.exec(html))) {
    const ouverture = m[0].slice(0, m[0].indexOf('>') + 1)
    const corps = m[2]
    const h2 = /<h2\b([^>]*)>([\s\S]*?)<\/h2>/i.exec(corps)
    const id = attribut(ouverture, 'id') || (h2 && attribut(`<h2${h2[1]}>`, 'id')) || null
    const titre = h2 ? texteDe(h2[2]) : ''
    const ecrans = String(attribut(ouverture, 'data-ecrans') || '').split(',').map(s => s.trim()).filter(Boolean)
    const sansTitre = h2 ? corps.replace(h2[0], '') : corps
    sections.push({ id, titre, ecrans, texte: texteDe(sansTitre) })
  }
  return sections
}

let cache = null
/** Les sections du guide déployé, lues une fois par instance. */
function sectionsDuGuide () {
  if (!cache) cache = lireSections(fs.readFileSync(FICHIER, 'utf8')).filter(s => s.id && s.titre)
  return cache
}

// ─── Le choix des sections ──────────────────────────────────────────────────
const MOTS_VIDES = new Set(('avec dans pour quoi comment quand sont fait faire est-ce cette ceux celle elle elles leur leurs mais plus tout tous toute toutes votre vous vos nous notre mon mes ton tes son ses une des les aux par sur sous entre depuis avant apres peux peut puis-je veux voudrais besoin bonjour merci hotesmart '
  + 'what when where which with your have this that from does there they them their about how can could would should please hello thanks '
  + 'como cuando donde para porque esta este estos esas pero todo todos usted nuestro hola gracias').split(/\s+/))

const normaliser = (t) => String(t || '').toLowerCase().normalize('NFD').replace(/\p{Mn}/gu, '')
const mots = (t) => normaliser(t).split(/[^a-z0-9]+/).filter(w => w.length >= 4 && !MOTS_VIDES.has(w))
// Les mots d'une section, réduits à leurs cinq premières lettres : « réservation »,
// « réservations » et « réserver » se rejoignent sans dictionnaire.
const racine = (w) => w.slice(0, 5)

/**
 * Les sections à envoyer au modèle, dans l'ordre de pertinence.
 * @param sections   lireSections(...)
 * @param ecran      l'écran courant (id) ou null
 * @param question   le texte de l'hôte (et ses messages récents)
 */
function choisirSections ({ sections, ecran = null, question = '', budget = BUDGET }) {
  const demandes = [...new Set(mots(question).map(racine))]
  const notees = sections.map((s, rang) => {
    const titre = new Set(mots(s.titre).map(racine))
    const corps = new Set(mots(s.texte).map(racine))
    let score = 0
    for (const w of demandes) {
      if (titre.has(w)) score += 3
      if (corps.has(w)) score += 1
    }
    if (ecran && s.ecrans.includes(ecran)) score += 50
    return { s, score, rang }
  }).filter(n => n.score > 0)
  notees.sort((a, b) => b.score - a.score || a.rang - b.rang)
  const choisies = []
  let taille = 0
  for (const { s } of notees) {
    const t = s.titre.length + s.texte.length + 20
    if (taille + t > budget) continue
    choisies.push(s)
    taille += t
  }
  return choisies
}

/** Le sommaire : l'identifiant et le titre de chaque section. */
const sommaire = (sections) => sections.map(s => ({ id: s.id, titre: s.titre }))

/** Les sections dont `data-ecrans` est absent ou nomme un écran inconnu. */
function sectionsMalIndexees (sections) {
  return sections.filter(s => !s.ecrans.length || s.ecrans.some(e => e !== GENERAL && !estEcran(e)))
    .map(s => s.id || s.titre)
}

module.exports = { FICHIER, BUDGET, lireSections, sectionsDuGuide, choisirSections, sommaire, sectionsMalIndexees, texteDe, mots }
