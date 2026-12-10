// lib/bons-cadeaux/conditions-vente.js
// DOC : docs/kb/bons-cadeaux.md §3.18 (modif = MEME COMMIT)
// Spec : docs/specs/spec-bons-cadeaux.md §18
//
// LES CONDITIONS DE VENTE DES CARTES CADEAUX, telles que l'acheteur les lit et
// les accepte sur la page d'achat (`pages/offrir.html`). Texte de BASE, valide
// par Thierry le 10 decembre 2026 : « on met des conditions basiques et on
// ameliorera ». Deux points restent a confirmer par son avocat : la
// retractation et le mediateur de la consommation (spec §18).
//
// ⚠ UNE SEULE SOURCE, ET RIEN DE RECOPIE. Les montants et la duree de validite
// viennent de L'OFFRE (`min_cents`, `max_cents`, `validity_months`) : le texte
// ne peut pas dire « 12 mois » le jour ou l'offre en dit 6. Le vendeur vient du
// CONTENU de l'offre (`content.vendeur`) : chaque hote a les siennes (lot C).
// Sans vendeur complet, il n'y a pas de conditions — et le serveur ne les
// exige pas (une offre d'avant ce lot vend comme avant).
//
// ⚠ L'EMPREINTE EST LA PREUVE. Elle hache le texte EXACT rendu dans la langue
// de l'acheteur ; elle part dans les metadata de la Session Stripe avec la
// version. Une page ouverte avant un changement de texte est refusee
// (`conditions_changees`) : l'acheteur relit, il n'accepte pas un texte qu'il
// n'a pas vu.

const crypto = require('crypto')

// Date de la version du TEXTE. Toute modification d'une phrase change
// l'empreinte ; une modification de fond change aussi la version.
const VERSION = '2026-12-10'

const FORMES = {
  entrepreneur_individuel: { fr: 'entrepreneur individuel', en: 'sole trader (entrepreneur individuel)', es: 'empresario individual' }
}

const LOCALES = { fr: 'fr-FR', en: 'en-GB', es: 'es-ES' }

const TEXTES = {
  fr: {
    titre: 'Conditions de vente des cartes cadeaux',
    version: (d) => `Version du ${d}`,
    articles: (v) => [
      ['Vendeur', `${v.identite}. Contact : ${v.email}.`],
      ['La carte', `Carte cadeau de ${v.min} à ${v.max}, pour réserver un séjour dans les logements indiqués sur cette page, uniquement en ligne sur leurs sites. Prix ${v.euros ? 'en euros, ' : ''}toutes taxes comprises. Paiement par carte bancaire.`],
      ['Envoi', 'La carte est envoyée par e-mail à l’adresse indiquée dès la confirmation du paiement.'],
      ['Validité et utilisation', `Valable ${v.mois} mois à partir de la date de début choisie à l’achat. Utilisable en une ou plusieurs fois, selon les disponibilités, au tarif du jour de la réservation. Si le séjour coûte plus, le complément se paie en ligne. Le solde non utilisé à la date de fin est perdu.`],
      ['Rétractation', `Vous pouvez annuler l’achat dans les 14 jours, tant que la carte n’a pas servi : remboursement intégral sur demande à ${v.email}. Ensuite, la carte n’est ni remboursable ni échangeable contre de l’argent.`],
      ['Annulation d’un séjour', 'Si un séjour payé avec la carte est annulé dans le délai prévu par la politique d’annulation du logement, le montant payé par la carte y est recrédité. S’il reste moins de 3 mois de validité, la carte est prolongée jusqu’à 3 mois après le recrédit.'],
      ['Transmission et perte', `La carte peut être offerte ou transmise. Son code vaut paiement : gardez-le comme de l’argent. En cas de perte, l’acheteur peut demander un nouvel envoi à ${v.email}.`],
      ['Données personnelles', 'Le nom et l’e-mail servent uniquement à la vente, à l’envoi et à l’utilisation de la carte.'],
      ['Réclamations', `${v.email}.`]
    ],
    identite: (n, forme, siren, enseigne, adresse) =>
      [n, forme, siren ? `SIREN ${siren}` : '', enseigne ? `« ${enseigne} »` : '', adresse].filter(Boolean).join(', ')
  },
  en: {
    titre: 'Gift card terms of sale',
    version: (d) => `Version of ${d}`,
    articles: (v) => [
      ['Seller', `${v.identite}. Contact: ${v.email}.`],
      ['The gift card', `Gift card from ${v.min} to ${v.max}, to book a stay in the properties shown on this page, online only on their websites. ${v.euros ? 'Prices in euros, all taxes included.' : 'All prices include taxes.'} Payment by card.`],
      ['Delivery', 'The gift card is emailed to the address provided as soon as payment is confirmed.'],
      ['Validity and use', `Valid for ${v.mois} months from the start date chosen at purchase. Can be used for one or several stays, subject to availability, at the rate on the day of booking. If the stay costs more, the difference is paid online. Any balance left unused on the end date is lost.`],
      ['Right of withdrawal', `You may cancel the purchase within 14 days, as long as the gift card has not been used: full refund on request to ${v.email}. After that, the gift card is neither refundable nor exchangeable for cash.`],
      ['Cancellation of a stay', 'If a stay paid with the gift card is cancelled within the period allowed by the property’s cancellation policy, the amount paid with the gift card is credited back to it. If less than 3 months of validity remain, the gift card is extended to 3 months after the credit.'],
      ['Transfer and loss', `The gift card may be given or passed on. Its code is as good as cash: keep it safe. If it is lost, the buyer can ask for it to be resent by writing to ${v.email}.`],
      ['Personal data', 'The name and email are used only for the sale, delivery and use of the gift card.'],
      ['Complaints', `${v.email}.`]
    ],
    identite: (n, forme, siren, enseigne, adresse) =>
      [n, forme, siren ? `SIREN ${siren}` : '', enseigne ? `“${enseigne}”` : '', adresse].filter(Boolean).join(', ')
  },
  es: {
    titre: 'Condiciones de venta de las tarjetas regalo',
    version: (d) => `Versión del ${d}`,
    articles: (v) => [
      ['Vendedor', `${v.identite}. Contacto: ${v.email}.`],
      ['La tarjeta', `Tarjeta regalo de ${v.min} a ${v.max}, para reservar una estancia en los alojamientos indicados en esta página, únicamente en línea en sus sitios web. Precios ${v.euros ? 'en euros, ' : ''}con impuestos incluidos. Pago con tarjeta bancaria.`],
      ['Envío', 'La tarjeta se envía por correo electrónico a la dirección indicada en cuanto se confirma el pago.'],
      ['Validez y uso', `Válida ${v.mois} meses a partir de la fecha de inicio elegida en la compra. Utilizable en una o varias veces, según disponibilidad, a la tarifa del día de la reserva. Si la estancia cuesta más, la diferencia se paga en línea. El saldo no utilizado en la fecha de fin se pierde.`],
      ['Desistimiento', `Puede anular la compra en un plazo de 14 días, siempre que la tarjeta no se haya utilizado: reembolso íntegro previa solicitud a ${v.email}. Después, la tarjeta no es reembolsable ni canjeable por dinero.`],
      ['Cancelación de una estancia', 'Si una estancia pagada con la tarjeta se cancela dentro del plazo previsto por la política de cancelación del alojamiento, el importe pagado con la tarjeta se vuelve a abonar en ella. Si le quedan menos de 3 meses de validez, la tarjeta se prolonga hasta 3 meses después del abono.'],
      ['Transmisión y pérdida', `La tarjeta puede regalarse o transmitirse. Su código vale como pago: guárdelo como si fuera dinero. En caso de pérdida, el comprador puede solicitar un nuevo envío escribiendo a ${v.email}.`],
      ['Datos personales', 'El nombre y el correo electrónico solo se utilizan para la venta, el envío y el uso de la tarjeta.'],
      ['Reclamaciones', `${v.email}.`]
    ],
    identite: (n, forme, siren, enseigne, adresse) =>
      [n, forme, siren ? `SIREN ${siren}` : '', enseigne ? `«${enseigne}»` : '', adresse].filter(Boolean).join(', ')
  }
}

const LANGUES = Object.keys(TEXTES)

// Un texte du vendeur : une ligne, sans balise, borne. Le vendeur vient d'un
// SQL de Thierry aujourd'hui, de l'ecran des offres demain (lot C) : la page
// l'affiche en `textContent`, mais on ne garde de toute facon que du texte.
function ligne (s, max = 200) {
  if (typeof s !== 'string') return ''
  const t = s.replace(/[\u0000-\u001f\u007f<>]/g, ' ').replace(/\s+/g, ' ').trim()
  return t.length > max ? '' : t
}

const EMAIL = /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/

// Le vendeur de l'offre, ou null s'il est incomplet (nom, adresse, e-mail).
function vendeurDe (offre) {
  const v = offre && offre.content && offre.content.vendeur
  if (!v || typeof v !== 'object') return null
  const nom = ligne(v.nom)
  const adresse = ligne(v.adresse)
  const email = ligne(v.email, 120)
  if (!nom || !adresse || !EMAIL.test(email)) {
    // Un vendeur PRESENT mais incomplet coupe les conditions : on le dit, sinon
    // la case disparait et le serveur n'exige plus rien sans un mot (review du
    // lot, constat 5). L'ecran du lot C refusera a l'ecriture.
    console.error('[bons-cadeaux/conditions] vendeur incomplet, conditions coupees', offre.id || '', JSON.stringify({ nom: !!nom, adresse: !!adresse, email: EMAIL.test(email) }))
    return null
  }
  const chiffres = String(v.siren || '').replace(/\s+/g, '')
  return {
    nom,
    adresse,
    email,
    forme: FORMES[v.forme] ? v.forme : null,
    // 9 chiffres, rendus « 530 957 786 » ; tout autre format : omis.
    siren: /^\d{9}$/.test(chiffres) ? chiffres.replace(/(\d{3})(?=\d)/g, '$1 ') : '',
    enseigne: ligne(v.enseigne, 120)
  }
}

// Au centime si le montant n'est pas un nombre entier d'unites : un texte de
// vente n'arrondit pas un prix (review du lot, constat 9).
function montant (cents, devise, lang) {
  const entier = Number(cents) % 100 === 0
  return new Intl.NumberFormat(LOCALES[lang], { style: 'currency', currency: devise || 'EUR', minimumFractionDigits: entier ? 0 : 2, maximumFractionDigits: entier ? 0 : 2 }).format(cents / 100)
}

function dateDeVersion (lang) {
  return new Intl.DateTimeFormat(LOCALES[lang], { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' })
    .format(new Date(`${VERSION}T00:00:00Z`))
}

// Les conditions d'UNE langue : { version, empreinte, titre, sous_titre,
// articles: [{ titre, texte }] }, ou null sans vendeur complet.
function conditionsVente (offre, lang) {
  const l = TEXTES[lang] ? lang : 'fr'
  const v = vendeurDe(offre)
  if (!v) return null
  const T = TEXTES[l]
  const devise = String(offre.currency || 'EUR').toUpperCase()
  const valeurs = {
    identite: T.identite(v.nom, v.forme ? FORMES[v.forme][l] : '', v.siren, v.enseigne, v.adresse),
    email: v.email,
    min: montant(offre.min_cents, devise, l),
    max: montant(offre.max_cents, devise, l),
    euros: devise === 'EUR',
    mois: offre.validity_months
  }
  const corps = {
    version: VERSION,
    titre: T.titre,
    sous_titre: T.version(dateDeVersion(l)),
    articles: T.articles(valeurs).map(([titre, texte]) => ({ titre, texte }))
  }
  const empreinte = crypto.createHash('sha256').update(JSON.stringify([l, corps])).digest('hex').slice(0, 16)
  return { ...corps, empreinte }
}

// Les trois langues, pour la page d'achat (qui change de langue sans recharger).
function conditionsDesLangues (offre) {
  if (!vendeurDe(offre)) return null
  const out = {}
  for (const l of LANGUES) out[l] = conditionsVente(offre, l)
  return out
}

// Ce que l'acheteur a accepte, controle contre le texte COURANT de sa langue.
// Rend { ok: true, exigees: false } si l'offre n'a pas de conditions ;
// { ok: true, exigees: true, version, empreinte } si l'acceptation correspond ;
// { ok: false, raison: 'conditions_non_acceptees' | 'conditions_changees' }.
function acceptationValide (offre, lang, accepte) {
  const c = conditionsVente(offre, lang)
  if (!c) return { ok: true, exigees: false }
  if (!accepte || typeof accepte !== 'object' || accepte.acceptees !== true) return { ok: false, raison: 'conditions_non_acceptees' }
  if (accepte.version !== c.version || accepte.empreinte !== c.empreinte) return { ok: false, raison: 'conditions_changees' }
  return { ok: true, exigees: true, version: c.version, empreinte: c.empreinte }
}

module.exports = { VERSION, LANGUES, vendeurDe, conditionsVente, conditionsDesLangues, acceptationValide }
