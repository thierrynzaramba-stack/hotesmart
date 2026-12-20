/* ============================================================
   HôteSmart — nav.js
   Construit la barre du haut et la barre du bas depuis UNE liste.
   Ajouter une rubrique = une ligne ici (mais la navigation est
   définitive : 5 entrées, voir spec §3).

   ⚠ UNE ENTRÉE MÈNE À SON ÉCRAN V5 DÈS QU'IL EXISTE. Les CINQ y sont depuis
   le 21 octobre 2026 : « Logements » a basculé de `/biens` vers `/logements`
   avec l'étape 3 du lot, celle qui donne à la fiche ses actions. Avant elle,
   la V5 montrait MOINS que l'ancien écran — et on ne ferme un écran que
   lorsque son remplaçant fait au moins autant. `hrefMobile` : l'écran
   téléphone quand il en existe un distinct ; « Logements » n'en a pas, la
   même page s'adapte.

   ⚠ CE QUE LE MÉCANISME `liens` A COÛTÉ, ET POURQUOI IL N'EST PLUS LÀ.
   Au lot 1 (257b59d, 10 octobre 2026), l'écran calendrier V5 n'existait
   pas : l'entrée retombait sur `/biens`, et chaque page pouvait fournir
   le lien exact (`liens`) — le calendrier du premier bien. UNE SEULE le
   faisait, « Aujourd'hui ». Le lot 3 a livré `/calendrier` (c8e7dff,
   12 octobre) sans revenir ici.
   Le défaut a donc vécu EN PRODUCTION du 12 au 19 octobre : depuis
   Messages (livrée le 11) et Calendrier, puis depuis Ménages (livrée le
   13), « Calendrier » et « Mes biens » menaient AU MÊME ÉCRAN — deux
   onglets sur cinq au même endroit, et aucun vers le calendrier.
   Le téléphone n'a jamais pointé sur `/biens`, mais il n'était pas juste
   pour autant : `/m/calendrier` a mené à l'ANCIEN calendrier téléphone
   jusqu'à 6f3d6af (13 octobre), qui a fait des anciennes pages des
   redirections vers `/calendrier`.
   La leçon n'est pas « il fallait y penser » : un repli que UNE SEULE
   page corrige est un piège qui attend. L'entrée porte maintenant sa
   vraie destination, la même pour toutes les pages, et
   `tests/nav-v5-destinations.test.js` le tient.
   ============================================================ */
(() => {
  const NAV = [
    { id: 'today',      href: '/pages/aujourdhui',          key: 'nav.today',      icon: 'i-today' },
    { id: 'calendar',   href: '/calendrier',                key: 'nav.calendar',   icon: 'i-calendar', hrefMobile: '/m/calendrier', domaine: 'reservations' },
    { id: 'messages',   href: '/pages/messages',            key: 'nav.messages',   icon: 'i-message', badge: 'pendingMessages', domaine: 'messages' },
    { id: 'cleaning',   href: '/menages',                   key: 'nav.cleaning',   icon: 'i-cleaning', badge: 'menagesATraiter', domaine: 'menages' },
    { id: 'properties', href: '/logements',                 key: 'nav.properties', icon: 'i-home', domaine: 'reservations' },
  ];

  const icon = (id, cls = 'icon') => `<svg class="${cls}" aria-hidden="true"><use href="/shared/icons.svg#${id}"/></svg>`;
  const esc = (v) => String(v == null ? '' : v).replace(/[&<>"']/g, c =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const isCurrent = (href) => location.pathname.replace(/\/$/, '').endsWith(href.replace(/\/$/, ''));

  // options.badges : { pendingMessages: n, menagesATraiter: n }
  // options.peutLire(domaine) : masque une entrée sans droit (jamais une
  //   entrée qui mène à une page vide ou à un refus).
  function render(options = {}) {
    const badges = options.badges || {};
    const peutLire = options.peutLire || (() => true);
    const top = document.querySelector('.topbar__nav');
    const bottom = document.querySelector('.bottombar');
    const items = NAV.filter(n => !n.domaine || peutLire(n.domaine)).map(n => {
      const href = n.href;
      // ⚠ L'ONGLET COURANT SE MARQUE SUR TOUTES LES ENTRÉES (constat de la
      // revue de 5de081b). La restriction à « Aujourd'hui » n'était pas un
      // choix de design : elle existait PARCE QUE `calendar` et `properties`
      // menaient tous deux à `/biens` — la lever alors aurait marqué DEUX
      // onglets courants. Le repli parti, la cause l'est aussi, et l'hôte
      // retrouve sur Calendrier, Messages et Ménages la pastille que
      // `shared/ui.css` dessine depuis le socle et que personne ne voyait.
      const cur = isCurrent(n.href) ? ' aria-current="page"' : '';
      const count = n.badge ? badges[n.badge] : 0;
      const badge = count ? `<span class="badge badge--amber">${esc(count)}</span>` : '';
      return { n, href, hrefMobile: n.hrefMobile || href, cur, badge };
    });
    if (top) top.innerHTML = items.map(({ n, href, cur, badge }) =>
      `<a class="tab" href="${esc(href)}"${cur}><span data-i18n="${n.key}"></span>${badge}</a>`).join('');
    if (bottom) bottom.innerHTML = items.map(({ n, hrefMobile, cur, badge }) =>
      `<a href="${esc(hrefMobile)}"${cur}>${icon(n.icon)}<span data-i18n="${n.key}"></span>${badge}</a>`).join('');
    window.I18n?.apply(top?.parentElement || document);
    window.I18n?.apply(bottom || document);
  }

  // Sélecteur de langue construit depuis langues.json (jamais codé en dur)
  function renderLangSelector(container) {
    if (!container || !window.I18n) return;
    const sel = document.createElement('select');
    sel.className = 'btn btn--secondary';
    sel.setAttribute('data-i18n-attr', 'aria-label:nav.language');
    sel.innerHTML = I18n.langues.map(l => `<option value="${esc(l.code)}"${l.code === I18n.lang ? ' selected' : ''}>${esc(l.nom)}</option>`).join('');
    sel.addEventListener('change', e => {
      const code = e.target.value;
      // PWA lot 2b : la langue de la PERSONNE, pour ses notifications. Chargé
      // à la demande et seulement sur ce geste — jamais au chargement d'une page.
      // ⚠ ENREGISTRÉE AVANT LE CHANGEMENT DE LANGUE DE LA PAGE (recette du
      // 7 novembre 2026) : plusieurs écrans se RECHARGENT sur `i18n:changed`, et
      // le rechargement coupait l'enregistrement — l'appareil était passé en
      // français, le serveur avait gardé l'anglais. On attend donc
      // l'enregistrement, au plus 1,5 s : une panne réseau ne bloque jamais
      // le changement de langue.
      const enregistrement = import('/shared/langue-personne.js')
        .then(m => m.enregistrer(code)).catch(() => {});
      Promise.race([enregistrement, new Promise(r => setTimeout(r, 1500))])
        .then(() => I18n.set(code));
    });
    container.appendChild(sel);
    I18n.apply(container);
  }

  // Menu ≡ (spec §3) : compte, Réglages, Avis, Aide, langue, Déconnexion.
  // options.comptes        : [{ user_id, nom, titulaire }] — sélecteur affiché
  //                          seulement s'il y a un choix (non-régression : un
  //                          hôte seul ne voit rien de nouveau)
  // options.compteActif    : user_id du compte consulté
  // options.onCompte(id)   : bascule (la page se recharge)
  // options.onDeconnexion()
  // options.reglages / options.avis : afficher ces entrées (droits)
  // options.directe : l'entrée « Réservation directe » (titulaire seul, comme
  //   l'app) ; par défaut `options.reglages`, comme `options.charges`.
  // ⚠ PLUS DE SECTION « OUTILS » (Réglages V5, étape 3 ; spec-reglages-v5.md
  //   §15.1). Elle était PROVISOIRE depuis le 10 octobre 2026 : YieldFlow est
  //   un lien de la page Calendrier (D2), Serrures, SMS, Connexions et
  //   Abonnement sont des rubriques de Réglages (D3), et Réservation directe
  //   garde une entrée à elle (Q4).
  function renderMenu(options = {}) {
    const bouton = document.querySelector('[data-menu-toggle]');
    const panneau = document.querySelector('[data-menu]');
    if (!bouton || !panneau) return;
    const comptes = options.comptes || [];
    const parts = [];
    if (comptes.length > 1) {
      const actif = comptes.find(c => String(c.user_id) === String(options.compteActif)) || comptes[0];
      parts.push(`<span class="menu__label caption muted" data-i18n="nav.account"></span>
        <select class="btn btn--secondary btn--block" data-menu-compte data-i18n-attr="aria-label:nav.account">${comptes.map(c => {
          const vars = esc(JSON.stringify({ name: c.nom || '' }));
          const mien = c.titulaire ? ` data-i18n="nav.account_mine" data-i18n-vars="${vars}"` : '';
          const sel = String(c.user_id) === String(actif.user_id) ? ' selected' : '';
          return `<option value="${esc(c.user_id)}"${sel}${mien}>${esc(c.nom)}</option>`;
        }).join('')}</select>
        ${actif && !actif.titulaire ? '<span class="caption muted" data-i18n="nav.account_shared"></span>' : ''}`);
    }
    if (options.reglages) parts.push(`<a class="menu__item" href="/settings">${icon('i-settings')}<span data-i18n="nav.settings"></span></a>`);
    if (options.avis) parts.push(`<a class="menu__item" href="/avis">${icon('i-review')}<span data-i18n="nav.reviews"></span></a>`);
    // Le compte de charges : titulaire seul (Q9). `options.charges` vaut par
    // défaut `options.reglages`, les deux droits étant « titulaire seul » ; le
    // jour où un domaine `charges` délégable existera, les pages le passeront
    // elles-mêmes. ⚠ Le masquage ne protège rien : /api/ecran/charges et
    // /api/charges refusent un membre en 403 (spec du compte de charges §13.4).
    if (options.charges ?? options.reglages) parts.push(`<a class="menu__item" href="/charges">${icon('i-euro')}<span data-i18n="nav.charges"></span></a>`);
    // ⚠ Le masquage ne protège rien ici non plus : l'app Réservation directe
    // et ses endpoints refusent un membre (domaine `facturation`, non
    // délégable).
    if (options.directe ?? options.reglages) parts.push(`<a class="menu__item" href="/apps/reservation-directe">${icon('i-calendar')}<span data-i18n="nav.direct"></span></a>`);
    parts.push(`<a class="menu__item" href="/guide">${icon('i-help')}<span data-i18n="nav.help"></span></a>`);
    parts.push(`<div class="menu__item">${icon('i-globe')}<span data-menu-langue></span></div>`);
    parts.push(`<button type="button" class="menu__item" data-menu-sortie>${icon('i-logout')}<span data-i18n="nav.logout"></span></button>`);
    panneau.innerHTML = parts.join('');
    renderLangSelector(panneau.querySelector('[data-menu-langue]'));
    panneau.querySelector('[data-menu-compte]')?.addEventListener('change', e => options.onCompte?.(e.target.value));
    panneau.querySelector('[data-menu-sortie]')?.addEventListener('click', () => options.onDeconnexion?.());
    window.I18n?.apply(panneau);

    const fermer = () => { panneau.hidden = true; bouton.setAttribute('aria-expanded', 'false'); };
    bouton.addEventListener('click', (e) => {
      e.stopPropagation();
      const ouvrir = panneau.hidden;
      panneau.hidden = !ouvrir;
      bouton.setAttribute('aria-expanded', String(ouvrir));
    });
    panneau.addEventListener('click', e => e.stopPropagation());
    document.addEventListener('click', fermer);
    document.addEventListener('keydown', e => { if (e.key === 'Escape') fermer(); });
  }

  window.HSNav = { render, renderLangSelector, renderMenu };
})();

/* ============================================================
   LE BOUTON « AIDE » (aide HôteSmart, lot 1 — spec-aide-hotesmart.md)

   ⚠ POURQUOI ICI. nav.js est l'en-tête commun de fait des écrans de l'hôte
   (voir le bloc PWA plus bas) : le bouton est donc posé UNE fois, sur toutes
   les pages qui le chargent, à gauche du menu ≡.

   ⚠ LA FENÊTRE SE CHARGE AU CLIC (shared/aide/fenetre.js et sa feuille) :
   une page où l'hôte n'ouvre pas l'aide ne paie ni script ni requête. Seule
   exception, et elle est voulue (D1, « une fenêtre qui reste ouverte quand on
   change de page ») : l'aide était ouverte, ou en guidage, sur la page
   d'avant — le stockage de session le dit, sans aucun contenu.
   ============================================================ */
(() => {
  const CLE = 'hs.aide';
  let chargement = null;
  const charger = () => chargement || (chargement = import('/shared/aide/fenetre.js'));
  const enCours = () => {
    try {
      const e = JSON.parse(sessionStorage.getItem(CLE) || 'null');
      return !!(e && (e.mode === 'ouverte' || e.mode === 'guidage'));
    } catch (_) { return false; }
  };
  function monter() {
    const actions = document.querySelector('.topbar__actions');
    if (!actions || actions.querySelector('[data-aid-ouvrir]')) return;
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'btn btn--secondary topbar__aide';
    b.setAttribute('data-aid-ouvrir', '');
    b.setAttribute('data-i18n-attr', 'aria-label:aide.bouton');
    b.innerHTML = '<svg class="icon" aria-hidden="true"><use href="/shared/icons.svg#i-help"/></svg><span data-i18n="aide.bouton"></span>';
    actions.insertBefore(b, actions.firstChild);
    // ⚠ TRADUIT SEULEMENT SI LES DICTIONNAIRES SONT LÀ. Le bouton se monte au
    // DOMContentLoaded, souvent AVANT `I18n.init()` : traduit à ce moment, il
    // affichait la clé brute « aide.bouton » (et deux avertissements « clé
    // manquante ») jusqu'à ce que l'init retraduise la page (recette du
    // 20 décembre 2026). Avant l'init, la liste des langues est vide, et c'est
    // l'init elle-même qui traduira le bouton, déjà dans la page.
    if (window.I18n && I18n.langues && I18n.langues.length) I18n.apply(b);
    b.addEventListener('click', () => {
      charger().then(m => m.ouvrir()).catch(err => console.warn('Aide : fenêtre indisponible', err));
    });
    if (enCours()) charger().then(m => m.reprendre()).catch(() => {});
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', monter, { once: true });
  else monter();
})();

/* ============================================================
   L'APPLICATION ANDROID SE RECONNAÎT AU DÉMARRAGE (PWA lot 5, « consultation
   seule ») — règle et raisons : shared/app-android.js.

   ⚠ POURQUOI ICI, ET EN SCRIPT CLASSIQUE. Le Play Store ouvre l'accueil
   (`/dashboard`), et c'est le SEUL document dont le référent dit
   `android-app://com.hotesmart.app`. Sans session, son module renvoie vers la
   connexion avant d'avoir rien noté, et le référent est perdu pour toute la
   session de l'application. nav.js s'exécute AVANT les modules de la page : il
   note le fait à temps. La règle est la même que `vientDeLApplication`, et
   tests/app-android.test.js le vérifie en exécutant les deux.
   ============================================================ */
(() => {
  try {
    const r = String(document.referrer || '');
    const app = 'android-app://com.hotesmart.app';
    if (r === app || r.startsWith(app + '/')) sessionStorage.setItem('hs_app_android', '1');
  } catch (e) { /* stockage refusé : la page relira le référent elle-même */ }
})();

/* ============================================================
   HÔTESMART INSTALLABLE SUR TÉLÉPHONE (PWA lot 1) — KB : docs/kb/pwa.md

   ⚠ POURQUOI ICI. Il n'existe pas d'en-tête HTML commun : chaque page porte
   le sien, et pages/ ne bouge pas pendant la refonte V5. nav.js est l'en-tête
   commun DE FAIT — les sept écrans V5 le chargent, et lui seul. Il pose donc,
   une fois, dans <head> : le manifeste, theme-color, les balises
   apple-mobile-web-app-* et l'icône iPhone ; puis il enregistre le service
   worker. Une balise déjà présente n'est jamais doublée.
   Chrome et Safari lisent ces balises au moment de « Ajouter à l'écran
   d'accueil », donc après ce script : les poser en JavaScript suffit. La
   recette sur téléphone le vérifie (docs/kb/pwa.md §Recette).

   ⚠ theme-color se LIT dans la charte (jeton --surface de shared/theme.css),
   au chargement : aucun hexa ici. Aucun écran hôte ne change de thème en
   cours de page aujourd'hui ; le jour où un sélecteur de thème existera, il
   devra mettre cette balise à jour.

   ⚠ L'ENREGISTREMENT ATTEND la fin du chargement : le service worker ne
   dispute pas le réseau à la page qui s'affiche.
   ============================================================ */
(() => {
  const head = document.head;
  if (!head) return;
  const poser = (selecteur, creer) => { if (!head.querySelector(selecteur)) head.appendChild(creer()); };
  const lien = (rel, href, attrs = {}) => () => {
    const l = document.createElement('link');
    l.rel = rel;
    l.href = href;
    for (const [k, v] of Object.entries(attrs)) l.setAttribute(k, v);
    return l;
  };
  const meta = (name, content) => () => {
    const m = document.createElement('meta');
    m.name = name;
    m.content = content;
    return m;
  };

  // `use-credentials` : le manifeste se récupère aussi derrière une protection
  // d'accès Vercel (le navigateur l'envoie sans cookie sinon).
  poser('link[rel="manifest"]', lien('manifest', '/manifest.webmanifest', { crossorigin: 'use-credentials' }));
  poser('link[rel="apple-touch-icon"]', lien('apple-touch-icon', '/apple-touch-icon.png'));
  poser('meta[name="mobile-web-app-capable"]', meta('mobile-web-app-capable', 'yes'));
  poser('meta[name="apple-mobile-web-app-capable"]', meta('apple-mobile-web-app-capable', 'yes'));
  poser('meta[name="apple-mobile-web-app-status-bar-style"]', meta('apple-mobile-web-app-status-bar-style', 'default'));
  poser('meta[name="apple-mobile-web-app-title"]', meta('apple-mobile-web-app-title', 'HôteSmart'));
  const surface = getComputedStyle(document.documentElement).getPropertyValue('--surface').trim();
  if (surface) poser('meta[name="theme-color"]', meta('theme-color', surface));

  function enregistrer() {
    if (!('serviceWorker' in navigator) || window.top !== window) return;
    navigator.serviceWorker.register('/sw.js', { scope: '/', updateViaCache: 'none' })
      .catch(err => console.warn('PWA : service worker non enregistré', err));
  }
  if (document.readyState === 'complete') enregistrer();
  else window.addEventListener('load', enregistrer, { once: true });
})();
