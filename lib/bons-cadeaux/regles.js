// lib/bons-cadeaux/regles.js
// DOC : docs/kb/bons-cadeaux.md (modif = MEME COMMIT)
// Spec : docs/specs/spec-bons-cadeaux.md §4.2 (D7, D16-D18), §5
//
// LES REGLES D'UN BON, SANS RESEAU NI BASE. Les pages, l'endpoint public, le
// webhook — et demain le moteur (lot B) et l'ecran de l'hote (lot A3) —
// appellent ces fonctions ; aucune regle n'est recopiee dans une page.

const LANGUES = ['fr', 'es', 'en']
const langueValide = l => (LANGUES.includes(String(l)) ? String(l) : 'fr')

// ─── Le jour, a Paris ────────────────────────────────────────────────────────
// ⚠ JAMAIS `toISOString().slice(0, 10)` : a 0 h 30 a Paris, c'est encore la
// veille en UTC, et un acheteur se verrait refuser « aujourd'hui » comme date
// de debut.
function aujourdhuiParis (maintenant = new Date()) {
  const p = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/Paris', year: 'numeric', month: '2-digit', day: '2-digit'
  }).formatToParts(maintenant)
  const v = t => p.find(x => x.type === t).value
  return `${v('year')}-${v('month')}-${v('day')}`
}

function dateValide (s) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(s || ''))) return false
  const d = new Date(`${s}T00:00:00Z`)
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s
}

function ajouterJours (s, n) {
  const d = new Date(`${s}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() + n)
  return d.toISOString().slice(0, 10)
}

// Meme calcul que la fonction SQL `bon_creer` (make_interval(months => n)) :
// le 31 janvier + 1 mois = le 28 (ou 29) fevrier. Sert a AFFICHER la date de fin
// avant l'achat ; la base reste la source de la date enregistree.
function ajouterMois (s, n) {
  const [a, m, j] = s.split('-').map(Number)
  const cible = new Date(Date.UTC(a, m - 1 + n, 1))
  const dernier = new Date(Date.UTC(cible.getUTCFullYear(), cible.getUTCMonth() + 1, 0)).getUTCDate()
  cible.setUTCDate(Math.min(j, dernier))
  return cible.toISOString().slice(0, 10)
}

// ─── Le montant (D7) ─────────────────────────────────────────────────────────
// En euros ENTIERS, dans [min, max] de l'offre. Rend des CENTIMES — l'unite de
// Stripe et de la base — ou une raison.
function montantDemande (euros, offre) {
  const n = Number(euros)
  if (!Number.isInteger(n)) return { ok: false, raison: 'montant_invalide' }
  const cents = n * 100
  if (cents < offre.min_cents) return { ok: false, raison: 'montant_trop_bas' }
  if (cents > offre.max_cents) return { ok: false, raison: 'montant_trop_haut' }
  return { ok: true, cents }
}

// ─── La date de debut (D16, D18) ─────────────────────────────────────────────
// Au plus tot aujourd'hui (Paris), au plus tard aujourd'hui + max_start_days.
function debutDemande (s, offre, maintenant = new Date()) {
  if (!dateValide(s)) return { ok: false, raison: 'debut_invalide' }
  const auj = aujourdhuiParis(maintenant)
  if (s < auj) return { ok: false, raison: 'debut_passe' }
  if (s > ajouterJours(auj, Number(offre.max_start_days) || 0)) return { ok: false, raison: 'debut_trop_loin' }
  return { ok: true, debut: s, fin: ajouterMois(s, Number(offre.validity_months) || 12) }
}

// ─── L'etat d'un bon, lu de ses dates (aucun cron) ───────────────────────────
// `expires_on` est INCLUSE : le bon vaut encore ce jour-la (D17).
function etatDuBon (bon, maintenant = new Date()) {
  if (!bon) return 'inconnu'
  if (bon.status === 'cancelled') return 'annule'
  if (bon.status === 'spent' || Number(bon.balance_cents) <= 0) return 'epuise'
  const auj = aujourdhuiParis(maintenant)
  if (auj < bon.starts_on) return 'pas_encore'
  if (auj > bon.expires_on) return 'expire'
  return 'actif'
}

// ─── Le re-credit a l'annulation (D6, D25 ; spec §3.6) ───────────────────────
// La politique FIGEE sur la tentative dit jusqu'a quand l'annulation est
// gratuite : `j14`, `j7`, `flexible_j2` = jusqu'a 14, 7 ou 2 jours avant
// l'arrivee, CE JOUR-LA COMPRIS (« jusqu'a ») ; `non_remboursable` : jamais.
// Une politique inconnue ne re-credite pas : dans le doute, la carte reste
// debitee et l'hote garde le geste manuel.
// `annuleeLe` : le jour de l'annulation, a Paris (AAAA-MM-JJ).
const DELAIS_ANNULATION = { j14: 14, j7: 7, flexible_j2: 2 }

function annulationDansLeDelai (politique, arrivee, annuleeLe) {
  const n = DELAIS_ANNULATION[politique]
  if (!n || !dateValide(arrivee) || !dateValide(annuleeLe)) return false
  return annuleeLe <= ajouterJours(arrivee, -n)
}

// ─── Les champs saisis par l'acheteur ────────────────────────────────────────
// Texte nettoye (caracteres de controle retires), borne. Les `metadata` Stripe
// acceptent 500 caracteres par valeur : le message est borne a 300.
const BORNES = { nom: 100, email: 200, beneficiaires: 150, de_la_part: 100, message: 300, source: 100 }

function texte (v, max) {
  return String(v == null ? '' : v)
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
    .replace(/\r\n?/g, '\n')
    .trim()
    .slice(0, max)
}

function emailValide (e) {
  const s = String(e || '').trim()
  return s.length <= BORNES.email && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s)
}

// ─── La base des URL publiques ───────────────────────────────────────────────
// ⚠ CONSTRUITE COTE SERVEUR, jamais reprise d'une requete (REVIEW.md regle 11).
// Meme normalisation que api/book-pay.js : un slash final de trop dans la
// variable produirait `//offrir/...`.
function base () {
  const b = process.env.APP_URL || process.env.PUBLIC_BASE_URL || 'https://hotesmart.vercel.app'
  return String(b).trim().replace(/\/+$/, '')
}

module.exports = {
  LANGUES, langueValide, BORNES,
  aujourdhuiParis, dateValide, ajouterJours, ajouterMois,
  montantDemande, debutDemande, etatDuBon, annulationDansLeDelai, DELAIS_ANNULATION,
  texte, emailValide, base
}
