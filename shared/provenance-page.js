// shared/provenance-page.js
// DOC : docs/kb/provenance-ventes.md (modif = MEME COMMIT)
//
// LA PROVENANCE PROPOSEE PAR LA PAGE (/book/<jeton>, /offrir/<jeton>).
// Lue dans l'adresse (utm_*, ref, ref_page) et, a defaut, dans le referent
// (le NOM D'HOTE seul). Le serveur re-valide tout (lib/provenance.js) : ce
// script ne fait que proposer.
//
// ⚠ RIEN N'EST STOCKE CHEZ LE VISITEUR : ni cookie, ni stockage local. Un retour
// de Stripe (?paiement=…) ne lit pas le referent (ce serait Stripe).
// ⚠ JAMAIS LE CODE D'UNE CARTE : seules les cles ci-dessous sont lues ; le
// referent est reduit a son nom d'hote, sans chemin ni parametres.
(function (racine) {
  var CLES = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term', 'ref', 'ref_page'];
  function nu (h) { return String(h || '').toLowerCase().replace(/^www\./, ''); }
  function neutre (h, ici) {
    // La page elle-meme et Stripe. Les autres domaines du produit sont ecartes
    // par le serveur (lib/provenance.js, NEUTRES) : les nommer ici ferait
    // prononcer la marque sur une page en marque blanche.
    return !h || h === nu(ici) || /(^|\.)stripe\.com$/.test(h);
  }
  function lire (loc, referrer) {
    var p = new URLSearchParams((loc && loc.search) || '');
    var out = {};
    for (var i = 0; i < CLES.length; i++) {
      var v = (p.get(CLES[i]) || '').trim();
      if (v) out[CLES[i]] = v.slice(0, 100);
    }
    if (!p.get('paiement') && referrer) {
      var h = '';
      try { h = nu(new URL(referrer).hostname); } catch (e) { h = ''; }
      if (!neutre(h, loc && loc.hostname)) out.referrer = h.slice(0, 100);
    }
    return out;
  }
  racine.HSProvenance = { lire: lire, CLES: CLES };
})(typeof window !== 'undefined' ? window : globalThis);
