// lib/bons-cadeaux/contenu.js
// DOC : docs/kb/bons-cadeaux.md (modif = MEME COMMIT)
// Spec : docs/specs/spec-bons-cadeaux.md §6.1, §6.2 (maquette corrigee)
//
// LE TEXTE D'UN BON, UNE SEULE FOIS. La page imprimable, l'e-mail a l'acheteur
// et — au lot A2 — le PDF prennent leurs textes ICI. Seule la mise en page est
// propre a chaque rendu : un test compare les textes des rendus, pour qu'aucun
// ne dise autre chose que les autres.
//
// LES TEXTES DE L'HOTE vivent dans `gift_card_offers.content`, PAR LANGUE :
//   { fr: { marque, titre, sous_titre, signature, conditions,
//           biens: { <uuid du bien>: { etiquette, nom, description, site } } },
//     es: {...}, en: {...} }
// Une langue absente retombe sur le francais, puis sur les textes par defaut.
//
// ⚠ MAQUETTE CORRIGEE (decisions du 29 novembre 2026) : aucun « pour deux
// personnes au maximum » (D2), aucun contact pour reserver — un QR code et la
// reservation en ligne (D9, D19), « Valable du … au … » (D16, D17), aucun
// numero sequentiel (§3.2). D22 (1er decembre 2026) : un QR par logement,
// vers son site, et un petit QR « Infos et conditions ».

const P = require('../provenance')
// Une carte d'avant le lot du 27 decembre 2026 n'a que `source` (une chaine) :
// on la lit comme un utm_source, ou un nom de domaine comme un site.
function libelleProvenance (bon) {
  const p = P.nettoyer(bon && bon.provenance)
  if (p) return P.libelle(p)
  const src = String((bon && bon.source) || '').trim()
  if (!src) return P.INCONNU
  return P.libelle(P.nettoyer(src.includes('.') ? { ref: src } : { utm_source: src }) || {})
}
const { langueValide, base } = require('./regles')

const LOCALE = { fr: 'fr-FR', es: 'es-ES', en: 'en-GB' }

// Les libelles fixes, traduits. Les textes PROPRES A L'OFFRE n'y sont pas.
const T = {
  fr: {
    bon_cadeau: 'Carte cadeau',
    pour: 'Pour',
    de_la_part: 'De la part de',
    message: 'Message',
    valeur: 'Valeur',
    validite: 'Valable',
    du_au: (d, f) => `du ${d} au ${f}`,
    code: 'Votre code',
    scanner_bien: 'Découvrir ce logement',
    scanner_infos: 'Infos et conditions',
    ou_lien: 'ou ouvrez',
    conditions: (d, f) => `Carte valable du ${d} au ${f}, selon disponibilités. Sa valeur est déduite du prix du séjour au tarif du jour de la réservation ; si le séjour coûte plus, le complément se règle en ligne ; s'il coûte moins, le reste reste utilisable jusqu'à la date de fin. Réservation uniquement en ligne. Carte transmissible, non remboursable après 14 jours suivant l'achat et non échangeable contre de l'argent.`,
    imprimer: 'Imprimer / Enregistrer en PDF',
    annule: 'Cette carte a été annulée.',
    introuvable: 'Ce lien n’est plus valable. Demandez à l’acheteur de vous transférer son e-mail.',
    // E-mail a l'acheteur
    sujet: titre => `Votre carte cadeau « ${titre} »`,
    email_titre: 'Votre carte cadeau est prête',
    email_merci: (nom, titre) => `Merci ${nom} ! Voici votre carte « ${titre} ». Imprimez-la ou transférez cet e-mail à la personne qui la reçoit.`,
    email_voir: 'Voir et imprimer la carte',
    email_reserver_titre: 'Comment réserver',
    email_etapes: [
      'Scannez sur la carte le QR code du logement choisi, ou ouvrez le lien ci-dessous.',
      'Choisissez vos dates.',
      'Entrez votre code au moment de payer : sa valeur est déduite, le complément éventuel se règle en ligne.'
    ],
    email_reserver_lien: 'Infos et conditions',
    email_biens_titre: 'Où l’utiliser',
    // E-mail a l'hote
    hote_sujet: (montant, nom) => `Carte cadeau vendue — ${montant} — ${nom}`,
    hote_corps: 'Une carte cadeau vient d’être payée sur votre compte Stripe.',
    test: 'CARTE DE TEST — payée en mode test, elle n’a aucune valeur.'
  },
  es: {
    bon_cadeau: 'Tarjeta regalo',
    pour: 'Para',
    de_la_part: 'De parte de',
    message: 'Mensaje',
    valeur: 'Valor',
    validite: 'Válida',
    du_au: (d, f) => `del ${d} al ${f}`,
    code: 'Su código',
    scanner_bien: 'Descubrir este alojamiento',
    scanner_infos: 'Información y condiciones',
    ou_lien: 'o abra',
    conditions: (d, f) => `Tarjeta válida del ${d} al ${f}, según disponibilidad. Su valor se descuenta del precio de la estancia a la tarifa del día de la reserva; si la estancia cuesta más, la diferencia se paga en línea; si cuesta menos, el saldo sigue disponible hasta la fecha de fin. Reserva únicamente en línea. Tarjeta transferible, no reembolsable pasados 14 días desde la compra y no canjeable por dinero.`,
    imprimer: 'Imprimir / Guardar en PDF',
    test: 'TARJETA DE PRUEBA — pagada en modo de prueba, no tiene ningún valor.',
    annule: 'Esta tarjeta ha sido anulada.',
    introuvable: 'Este enlace ya no es válido. Pida al comprador que le reenvíe su correo.',
    sujet: titre => `Su tarjeta regalo «${titre}»`,
    email_titre: 'Su tarjeta regalo está lista',
    email_merci: (nom, titre) => `¡Gracias, ${nom}! Aquí tiene su tarjeta «${titre}». Imprímala o reenvíe este correo a la persona que la recibe.`,
    email_voir: 'Ver e imprimir la tarjeta',
    email_reserver_titre: 'Cómo reservar',
    email_etapes: [
      'Escanee en la tarjeta el código QR del alojamiento elegido o abra el enlace de abajo.',
      'Elija sus fechas.',
      'Introduzca su código al pagar: su valor se descuenta y la posible diferencia se paga en línea.'
    ],
    email_reserver_lien: 'Información y condiciones',
    email_biens_titre: 'Dónde usarla'
  },
  en: {
    bon_cadeau: 'Gift card',
    pour: 'For',
    de_la_part: 'From',
    message: 'Message',
    valeur: 'Value',
    validite: 'Valid',
    du_au: (d, f) => `from ${d} to ${f}`,
    code: 'Your code',
    scanner_bien: 'Discover this place',
    scanner_infos: 'Information and terms',
    ou_lien: 'or open',
    conditions: (d, f) => `Gift card valid from ${d} to ${f}, subject to availability. Its value is deducted from the price of the stay at the rate on the day of booking; if the stay costs more, the difference is paid online; if it costs less, the balance remains usable until the end date. Online booking only. Transferable, non-refundable after 14 days from purchase and not exchangeable for cash.`,
    imprimer: 'Print / Save as PDF',
    test: 'TEST GIFT CARD — paid in test mode, it has no value.',
    annule: 'This gift card has been cancelled.',
    introuvable: 'This link is no longer valid. Ask the buyer to forward you their email.',
    sujet: titre => `Your gift card “${titre}”`,
    email_titre: 'Your gift card is ready',
    email_merci: (nom, titre) => `Thank you, ${nom}! Here is your “${titre}” gift card. Print it or forward this email to the person receiving it.`,
    email_voir: 'View and print the gift card',
    email_reserver_titre: 'How to book',
    email_etapes: [
      'Scan the QR code of your chosen place on the gift card, or open the link below.',
      'Choose your dates.',
      'Enter your code at payment: its value is deducted and any difference is paid online.'
    ],
    email_reserver_lien: 'Information and terms',
    email_biens_titre: 'Where to use it'
  }
}

function libelles (lang) { return T[langueValide(lang)] }

// 150 € (pas 150,00 €) quand le montant est rond, comme la maquette.
function argent (cents, devise, lang) {
  const n = (Number(cents) || 0) / 100
  return new Intl.NumberFormat(LOCALE[langueValide(lang)], {
    style: 'currency', currency: String(devise || 'EUR').toUpperCase(),
    minimumFractionDigits: Number.isInteger(n) ? 0 : 2,
    maximumFractionDigits: 2
  }).format(n)
}

// « 29 novembre 2027 ». La date est un JOUR, sans heure : lue en UTC pour ne
// jamais glisser d'un jour selon le fuseau du serveur.
function dateLongue (s, lang) {
  return new Intl.DateTimeFormat(LOCALE[langueValide(lang)], {
    day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC'
  }).format(new Date(`${s}T00:00:00Z`))
}

// Les textes de l'offre dans une langue, avec repli sur le francais.
function texteOffre (offre, lang) {
  const c = (offre && offre.content) || {}
  const l = langueValide(lang)
  return { ...(c.fr || {}), ...(c[l] || {}), biens: { ...((c.fr || {}).biens || {}), ...((c[l] || {}).biens || {}) } }
}

// ─── L'URL du site d'un logement (lot A1-bis, spec §15) ──────────────────────
// `site` est un TEXTE de l'hote (« ofurofutari.fr », « coeurdevie65.com/la-bulle »).
// Il ne devient un lien que s'il designe une adresse web HTTPS sure, et c'est
// ICI, cote serveur, que l'URL se bâtit : les pages ne fabriquent jamais un
// `href` depuis `site`. ⚠ Le texte vient aujourd'hui d'un SQL de Thierry,
// demain de l'ecran des offres (lot C) : c'est ce futur ecran que la regle
// protege. Tout autre schema (`javascript:`, `data:`, `http:`, `//…`), un
// identifiant, un port, une espace ou un guillemet : pas de lien, le texte reste.
// ⚠ ASCII IMPRIMABLE SEULEMENT (review A1-bis, constat 1) : le parseur d'URL
// convertit l'Unicode du nom d'hote (IDNA) — « coeurdevie65.com∕la-bulle.fr »
// (U+2215) s'affiche comme une page de coeurdevie65.com et mene a un domaine
// tiers ; « ofurofutari.fr。evil.com » mene a ofurofutari.fr.evil.com. Le
// texte AFFICHE et la destination doivent etre les memes caracteres — l'ASCII
// ne suffit pas, voir plus bas le nom d'hote compare. Un domaine accentue n'a
// de lien que saisi en `xn--…`.
// (Nom distinct de `lienDuSite` de lib/notifications/textes.js : autre role.)
const SCHEMA = /^[a-z][a-z0-9+.-]*:/i
const HOTE_PUBLIC = /^([a-z0-9]([a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}$/i

function urlDuSite (site) {
  if (typeof site !== 'string') return ''
  const s = site.trim()
  if (!s || s.length > 200 || /[^\x21-\x7e]/.test(s) || /["'<>\\`]/.test(s) || s.startsWith('//')) return ''
  const brut = /^https:\/\//i.test(s) ? s : SCHEMA.test(s) ? null : `https://${s}`
  if (!brut) return ''
  let u
  try { u = new URL(brut) } catch { return '' }
  if (u.protocol !== 'https:' || u.username || u.password || u.port) return ''
  if (!HOTE_PUBLIC.test(u.hostname)) return ''
  // ⚠ LE NOM D'HOTE SAISI EST CELUI DE LA DESTINATION, caractere pour caractere
  // (review 2 du lot A1-bis, constat 1). Le parseur decode les `%XX` du nom
  // d'hote AVANT l'IDNA : « ofurofutari.fr%2Eevil.com », de l'ASCII imprimable,
  // menait a ofurofutari.fr.evil.com. On fait respecter la regle elle-meme
  // plutot que d'enumerer des caracteres ; seuls la casse et `:443` s'effacent.
  const hote = brut.slice(8).split(/[/?#]/)[0].toLowerCase().replace(/:443$/, '')
  if (hote !== u.hostname) return ''
  return u.href
}

// Les cartes des biens : texte de l'offre s'il existe, sinon le nom du bien.
// `biens` = [{ property_id, name }] — les biens de l'offre AUJOURD'HUI (D3).
function cartesDesBiens (offre, biens, lang) {
  const t = texteOffre(offre, lang)
  return (biens || []).map(b => {
    const x = t.biens[b.property_id] || {}
    return {
      etiquette: x.etiquette || '',
      nom: x.nom || b.name || '',
      description: x.description || '',
      site: typeof x.site === 'string' ? x.site : '',
      site_url: urlDuSite(x.site)
    }
  })
}

const urlUtiliser = (offre, code) =>
  `${base()}/utiliser/${encodeURIComponent(offre.token)}${code ? `#${encodeURIComponent(code)}` : ''}`

// ─── LE CONTENU D'UN BON — la source unique de la page imprimable et du PDF ──
// `code` est EN CLAIR : l'appelant l'a dechiffre pour ce rendu, et il ne
// sort jamais ailleurs que vers le porteur du bon.
function contenuDuBon ({ bon, offre, biens, code }) {
  const lang = langueValide(bon.lang)
  const t = libelles(lang)
  const o = texteOffre(offre, lang)
  const du = dateLongue(bon.starts_on, lang)
  const au = dateLongue(bon.expires_on, lang)
  return {
    lang,
    marque: o.marque || '',
    entete: [o.marque, t.bon_cadeau].filter(Boolean).join(' · '),
    titre: o.titre || offre.name,
    sous_titre: o.sous_titre || '',
    lignes: [
      { libelle: t.pour, valeur: bon.recipient_names || '' },
      { libelle: t.de_la_part, valeur: bon.from_name || '' },
      ...(bon.message ? [{ libelle: t.message, valeur: bon.message }] : [])
    ],
    valeur_libelle: t.valeur,
    valeur: argent(bon.initial_cents, bon.currency, lang),
    validite_libelle: t.validite,
    validite: t.du_au(du, au),
    code_libelle: t.code,
    code,
    biens: cartesDesBiens(offre, biens, lang),
    // D22 (Thierry, 1er decembre 2026) : un QR PAR LOGEMENT, vers son site
    // (`site_url`), et un petit QR vers « Utiliser mon bon », devenue la page
    // d'informations et de conditions. Les SVG sont dessines par l'API.
    scanner_bien: t.scanner_bien,
    scanner_infos: t.scanner_infos,
    ou_lien: t.ou_lien,
    url_utiliser: urlUtiliser(offre, code),
    conditions: o.conditions || t.conditions(du, au),
    imprimer: t.imprimer,
    // ⚠ UN BON PAYE EN MODE TEST LE DIT, partout ou il se montre (review 3 du
    // lot A1, constat 2). `false` seulement : un bon emis par l'hote (lot C)
    // n'a pas de mode, et n'est pas un bon de test.
    test: bon.livemode === false ? t.test : null
  }
}

// ─── L'e-mail a l'acheteur ───────────────────────────────────────────────────
function esc (v) {
  return String(v == null ? '' : v)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;')
}

function emailAcheteur ({ bon, offre, biens, code, urlBon }) {
  const c = contenuDuBon({ bon, offre, biens, code })
  const t = libelles(c.lang)
  const o = texteOffre(offre, c.lang)
  const prenom = String(bon.buyer_name || '').trim().split(/\s+/)[0] || ''
  const sujet = (c.test ? '[TEST] ' : '') + t.sujet(c.titre)
  const ligne = (l, v) => `<div style="margin:0 0 10px"><div style="font-size:12px;font-weight:600;letter-spacing:.1em;text-transform:uppercase;color:#F3D3DE">${esc(l)}</div>`
    + `<div style="font-size:16px;font-weight:500">${esc(v)}</div></div>`
  const html = `<!doctype html><html lang="${c.lang}"><body style="margin:0;background:#ffffff">`
    + `<div style="max-width:560px;margin:0 auto;padding:32px 24px;font-family:Inter,Helvetica,Arial,sans-serif;color:#1B2340">`
    + (c.marque ? `<div style="font-size:13px;font-weight:600;letter-spacing:.18em;text-transform:uppercase;color:#B23A64;margin-bottom:20px">${esc(c.marque)}</div>` : '')
    + (c.test ? `<p style="margin:0 0 16px;padding:10px 14px;border-radius:10px;background:#FDECEC;color:#9B1C1C;font-weight:600">${esc(c.test)}</p>` : '')
    + `<h1 style="margin:0 0 12px;font-size:28px;line-height:1.15">${esc(t.email_titre)}</h1>`
    + `<p style="margin:0 0 20px;font-size:16px;line-height:1.55;color:#4A5068">${esc(t.email_merci(prenom, c.titre))}</p>`
    + `<div style="background:#1B2340;color:#ffffff;border-radius:16px;padding:22px 24px;margin:0 0 20px">`
    + ligne(c.valeur_libelle, c.valeur) + ligne(c.code_libelle, c.code)
    + ligne(t.pour, bon.recipient_names || '') + ligne(c.validite_libelle, c.validite)
    + `</div>`
    + `<p style="margin:0 0 24px"><a href="${esc(urlBon)}" style="display:inline-block;background:#B23A64;color:#ffffff;text-decoration:none;font-weight:600;padding:12px 20px;border-radius:10px">${esc(t.email_voir)}</a></p>`
    + (c.biens.length ? `<h2 style="margin:0 0 10px;font-size:18px">${esc(t.email_biens_titre)}</h2>`
      + c.biens.map(b => `<div style="background:#FBEFF3;border-radius:12px;padding:14px 18px;margin:0 0 10px">`
        + (b.etiquette ? `<div style="font-size:12px;font-weight:600;letter-spacing:.1em;text-transform:uppercase;color:#B23A64">${esc(b.etiquette)}</div>` : '')
        + `<div style="font-size:16px;font-weight:600">${esc(b.nom)}</div>`
        + (b.description ? `<div style="font-size:14px;line-height:1.5;color:#4A5068">${esc(b.description)}</div>` : '')
        + `</div>`).join('') : '')
    + `<h2 style="margin:20px 0 10px;font-size:18px">${esc(t.email_reserver_titre)}</h2>`
    + `<ol style="margin:0 0 12px;padding-left:22px;font-size:15px;line-height:1.5">${t.email_etapes.map(e => `<li style="margin:0 0 6px">${esc(e)}</li>`).join('')}</ol>`
    + `<p style="margin:0 0 24px"><a href="${esc(c.url_utiliser)}" style="color:#B23A64;font-weight:600">${esc(t.email_reserver_lien)}</a></p>`
    + `<p style="margin:0 0 20px;font-size:12px;line-height:1.55;color:#4A5068">${esc(c.conditions)}</p>`
    + (o.signature ? `<div style="border-top:1px solid #C9CDDA;padding-top:14px;font-size:15px;line-height:1.5">${esc(o.signature).replace(/\n/g, '<br>')}</div>` : '')
    + `</div></body></html>`
  return { sujet, html, contenu: c }
}

// ─── L'e-mail a l'hote (en francais : c'est HoteSmart qui lui parle) ─────────
function emailHote ({ bon, offre }) {
  const t = T.fr
  const montant = argent(bon.initial_cents, bon.currency, 'fr')
  const nom = offre.name
  const ligne = (l, v) => `<tr><td style="padding:4px 12px 4px 0;color:#6f6b65">${esc(l)}</td><td style="padding:4px 0">${esc(v)}</td></tr>`
  const test = bon.livemode === false
  const html = `<div style="font-family:Helvetica,Arial,sans-serif;color:#1f1e1c;max-width:560px">`
    + (test ? `<p style="color:#9B1C1C;font-weight:600">${esc(t.test)} Aucun argent n’a été encaissé.</p>` : '')
    + `<p>${esc(t.hote_corps)}</p><table style="border-collapse:collapse;font-size:14px">`
    + ligne('Offre', nom) + ligne('Montant', montant)
    + ligne('Acheteur', `${bon.buyer_name || ''} <${bon.buyer_email || ''}>`)
    + ligne('Pour', bon.recipient_names || '')
    + ligne('Valable', t.du_au(dateLongue(bon.starts_on, 'fr'), dateLongue(bon.expires_on, 'fr')))
    + ligne('Code', `se terminant par ${bon.code_fin}`)
    // Provenance (décisions de Thierry du 14 et du 27 décembre 2026) : le libellé
    // lisible de la provenance complète (lib/provenance.js) ; une carte vendue
    // avant le lot n'a que `source`, gardée telle quelle.
    + ligne('Provenance', libelleProvenance(bon))
    + `</table></div>`
  return { sujet: (test ? '[TEST] ' : '') + t.hote_sujet(montant, nom), html }
}

module.exports = {
  libelleProvenance,
  T, LOCALE, libelles, argent, dateLongue, texteOffre, cartesDesBiens, urlDuSite,
  urlUtiliser, contenuDuBon, emailAcheteur, emailHote, esc
}
