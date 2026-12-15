// lib/bons-cadeaux/code.js
// DOC : docs/kb/bons-cadeaux.md (modif = MEME COMMIT)
// Spec : docs/specs/spec-bons-cadeaux.md §3.2 et §3.3
//
// LE CODE D'UN BON, ET LE JETON DE SA PAGE IMPRIMABLE.
//
// ⚠ UN CODE DE BON EST UN TITRE AU PORTEUR : qui le lit le depense. Il ne se
// stocke donc JAMAIS en clair :
//   - `code_hash`    HMAC-SHA256 du code normalise — pour le RETROUVER ;
//   - `code_chiffre` AES-256-GCM (lib/chiffrement.js) — pour refaire le bon ;
//   - `code_fin`     les 4 derniers signes — pour l'AFFICHER dans une liste.
//
// ⚠ HMAC ET PAS SHA-256 NU. 10 signes sur 32 = 50 bits : un SHA-256 nu se
// casse hors ligne en quelques jours de GPU. Avec une cle secrete, une copie de
// la table ne permet rien. La cle est DERIVEE de BOOKING_SECRET_ENCRYPTION_KEY
// (HKDF, usage propre) : aucune nouvelle variable a poser, et la cle de
// chiffrement n'est jamais employee telle quelle a deux usages.

const crypto = require('crypto')

// 32 signes, sans 0/O ni 1/I : un code se recopie a la main depuis un papier.
const ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ'
const LONGUEUR = 10

// ⚠ `crypto.randomInt`, JAMAIS `Math.random` : un code devinable est un bon
// volable. Et jamais un compteur : un code sequentiel donne les autres.
function tirerSignes (n) {
  let s = ''
  for (let i = 0; i < n; i++) s += ALPHABET[crypto.randomInt(ALPHABET.length)]
  return s
}

// `RQND-7KQ2M-X9HTA`
function genererCode (prefixe) {
  const p = String(prefixe || '').toUpperCase()
  if (!/^[A-Z]{2,6}$/.test(p)) throw new Error('prefixe de code invalide')
  const s = tirerSignes(LONGUEUR)
  return `${p}-${s.slice(0, 5)}-${s.slice(5)}`
}

// La saisie ignore la casse, les espaces et les tirets : « rqnd 7kq2m x9hta »
// est le meme code. Le prefixe fait partie du code.
function normaliser (saisie) {
  return String(saisie == null ? '' : saisie).toUpperCase().replace(/[^A-Z0-9]/g, '')
}

// Forme plausible APRES normalisation : prefixe de 2 a 6 lettres + 10 signes
// de l'alphabet. Refuser tot une saisie impossible evite une requete.
function formePlausible (saisie) {
  const n = normaliser(saisie)
  return new RegExp(`^[A-Z]{2,6}[${ALPHABET}]{${LONGUEUR}}$`).test(n)
}

function cleHmac () {
  const brut = process.env.BOOKING_SECRET_ENCRYPTION_KEY
  if (!brut) throw new Error('BOOKING_SECRET_ENCRYPTION_KEY absente')
  const maitre = Buffer.from(String(brut).trim(), 'base64')
  // ⚠ Meme controle que lib/chiffrement.js : un base64 invalide ne leve pas,
  // il rend un buffer plus court.
  if (maitre.length !== 32) throw new Error('BOOKING_SECRET_ENCRYPTION_KEY : taille invalide')
  return Buffer.from(crypto.hkdfSync('sha256', maitre, Buffer.alloc(0),
    Buffer.from('hotesmart:bons-cadeaux:code:v1'), 32))
}

function hacherCode (saisie) {
  const n = normaliser(saisie)
  if (!n) throw new Error('code vide')
  return crypto.createHmac('sha256', cleHmac()).update(n).digest('hex')
}

function finDuCode (code) {
  return normaliser(code).slice(-4)
}

// ─── L'adresse IP d'un essai de code (lot B1) ────────────────────────────────
// Elle ne sert qu'a COMPTER les codes faux (spec §16, D27). Hachee par HMAC
// avec une cle d'usage propre : une IPv4 se retrouve par enumeration depuis un
// SHA-256 nu, pas depuis un HMAC dont la cle ne quitte pas le serveur.
function hacherIp (ip) {
  const brut = process.env.BOOKING_SECRET_ENCRYPTION_KEY
  if (!brut) throw new Error('BOOKING_SECRET_ENCRYPTION_KEY absente')
  const maitre = Buffer.from(String(brut).trim(), 'base64')
  if (maitre.length !== 32) throw new Error('BOOKING_SECRET_ENCRYPTION_KEY : taille invalide')
  const cle = Buffer.from(crypto.hkdfSync('sha256', maitre, Buffer.alloc(0),
    Buffer.from('hotesmart:bons-cadeaux:ip:v1'), 32))
  return crypto.createHmac('sha256', cle).update(String(ip || 'inconnue')).digest('hex')
}

// ─── Le jeton de la page imprimable ──────────────────────────────────────────
// 32 octets = 43 caracteres base64url, STOCKE HACHE (sha256) : comme la
// facture voyageur. Il voyage dans le FRAGMENT (`/bon#<jeton>`), qui n'entre ni
// dans les journaux de Vercel ni dans l'en-tete Referer.
// Un SHA-256 nu suffit ici, contrairement au code : 256 bits ne se cassent pas.
const JETON_FORME = /^[A-Za-z0-9_-]{43}$/

function nouveauJeton () {
  return crypto.randomBytes(32).toString('base64url')
}

function hacherJeton (jeton) {
  return crypto.createHash('sha256').update(String(jeton)).digest('hex')
}

module.exports = {
  ALPHABET, LONGUEUR, JETON_FORME,
  genererCode, normaliser, formePlausible, hacherCode, finDuCode, hacherIp,
  nouveauJeton, hacherJeton
}
