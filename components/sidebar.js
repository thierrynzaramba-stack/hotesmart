import { getUser, signOut, supabase } from '../shared/supabase.js'
import CONFIG from '../shared/config.js'
import { sansArchives } from '../shared/biens-vivants.js'
import { renderOnboardingBanner } from '/components/onboarding-banner.js'
import { compteCourant, peutLire, doitAfficherSelecteur, comptes, basculerVers, estTitulaire }
  from '/shared/compte-courant.js'

export async function renderSidebar(activePage = '') {
  const user = await getUser()
  const sidebar = document.getElementById('sidebar')
  // ⚠ UN POINT DE MONTAGE ABSENT EST UN DEFAUT, PAS UN CAS NORMAL.
  // Ce `return` etait MUET. Les trois pages YieldFlow portaient
  // `id="sidebar-root"` : `renderSidebar` sortait sans un mot, le menu n'etait
  // jamais rendu, et l'app devenait un cul-de-sac — on y entrait, on n'en
  // sortait plus. Aucune erreur en console, donc rien a chercher.
  // Une page qui APPELLE cette fonction veut un menu : ne pas pouvoir le poser
  // doit se voir. Mesure du 14 septembre 2026.
  if (!sidebar) {
    console.error('[sidebar] point de montage #sidebar ABSENT — le menu ne sera pas rendu. '
      + 'La page doit contenir `<div class="layout"><div class="sidebar" id="sidebar"></div>'
      + '<div class="main">…</div></div>`.')
    return
  }

  const apiStatus = await getApiStatus(user)

  // Lien Calendrier : pointe vers le calendrier du premier bien ;
  // sans bien, mène à la liste pour en créer un.
  // ⚠ LA DESTINATION DIRECTE, pas l'ancienne URL qui y rebondit (bascule du
  // 22 octobre 2026) : `/biens/:id/calendrier` redirige vers `/calendrier?bien=`,
  // et une redirection de moins, c'est un aller-retour de moins.
  const calendrierHref = apiStatus.firstPropertyId
    ? `/calendrier?bien=${encodeURIComponent(apiStatus.firstPropertyId)}`
    : '/logements'

  // ⚠ MASQUAGE PAR DROIT. Un membre ne doit jamais voir une entree qui le
  // menerait a une page vide ou a un refus. `peutLire` renvoie toujours vrai
  // pour un titulaire : un hote seul voit exactement ce qu'il voyait avant.
  const siLire = (domaine, html) => peutLire(domaine) ? html : ''

  // ⚠ SUR UN COMPTE PARTAGE, ON NE MONTRE QUE CE QUI EST REELLEMENT CABLE.
  // Un seul endpoint honore aujourd'hui l'en-tete X-Compte (channel-property
  // GET) : partout ailleurs, le serveur travaille sur le compte de l'APPELANT.
  // Laisser les Apps et « Ajouter un bien » visibles pendant que l'interface
  // annonce « vous agissez sur un compte partagé » etait un piege silencieux —
  // le membre creait un bien sur SON compte, provisionne chez le channel manager,
  // qui disparaissait aussitot de la liste qu'il regardait.
  // Ces entrees reviendront lot par lot, a mesure que les endpoints deviennent
  // delegables (docs/kb/audit-user-id-front.md).

  sidebar.innerHTML = `
    <div class="nav">

      ${renderSelecteurCompte()}

      <a class="nav-item ${activePage === 'accueil' ? 'active' : ''}" href="/">
        <span class="nav-icon">⌂</span>
        <span class="nav-label">Accueil</span>
      </a>

      ${siLire('reservations', `
      <a class="nav-item ${activePage === 'biens' || activePage === 'biens-detail' || activePage === 'biens-nouveau' ? 'active' : ''}" href="/logements">
        <span class="nav-icon">🏠</span>
        <span class="nav-label">Mes biens</span>
      </a>`)}

      ${siLire('messages', `
      <a class="nav-item ${activePage === 'agent-ai-messagerie' ? 'active' : ''}" href="/pages/messages">
        <span class="nav-icon">💬</span>
        <span class="nav-label">Messages</span>
      </a>`)}

      ${siLire('reservations', `
      <a class="nav-item ${activePage === 'biens-calendrier' ? 'active' : ''}" href="${calendrierHref}">
        <span class="nav-icon">📅</span>
        <span class="nav-label">Calendrier</span>
      </a>`)}

      ${siLire('avis', `
      <a class="nav-item ${activePage === 'avis' ? 'active' : ''}" href="/avis">
        <span class="nav-icon">⭐</span>
        <span class="nav-label">Avis</span>
      </a>`)}

      ${renderApps(activePage)}

      ${estTitulaire() ? `
      <!-- ⚠ CHAQUE ENTRÉE MÈNE À SA RUBRIQUE DES RÉGLAGES (décision Q10 de
           Thierry, 9 décembre 2026 ; spec-reglages-v5.md §15.6). Les pages
           d'avant (/connexions, /apps/serrures, /apps/sms, /pages/compte,
           /abonnement, /apps/reservation-directe/paiements) ne sont plus que
           des renvois. « Booking & Airbnb » est retirée : la rubrique
           Connexions n'en porte plus (Q5), une plateforme se relie depuis la
           fiche du logement. -->
      <div class="nav-section-label">Configuration</div>
      <a class="nav-item ${activePage === 'api' ? 'active' : ''}" href="/settings?onglet=connexions">
        <span class="nav-icon">⚡</span>
        <span class="nav-label">Connexions</span>
      </a>
      ${renderApiItem('Beds24',           apiStatus.beds24, '/settings?onglet=connexions')}
      ${renderApiItem('Seam Serrures',    apiStatus.seam,   '/settings?onglet=connexions')}
      ${renderApiItem('Brevo SMS',        apiStatus.brevo,  '/settings?onglet=connexions#brevo')}` : ''}

      <div class="nav-section-label">Compte</div>
      ${estTitulaire() ? `
      <a class="nav-item ${activePage === 'settings' ? 'active' : ''}" href="/settings">
        <span class="nav-icon">⚙</span>
        <span class="nav-label">Réglages</span>
      </a>` : ''}
      <a class="nav-item ${activePage === 'compte' ? 'active' : ''}" href="/settings?onglet=compte">
        <span class="nav-icon">👤</span>
        <span class="nav-label">Mon compte</span>
      </a>
      <!-- « Mon compte » et « Abonnement » sont des donnees d'IDENTITE : ils
           restent visibles quel que soit le compte courant, et montrent ceux de
           la personne connectee (docs/kb/audit-user-id-front.md #9, #10). -->
      <a class="nav-item ${activePage === 'abonnement' ? 'active' : ''}" href="/settings?onglet=abonnement">
        <span class="nav-icon">◈</span>
        <span class="nav-label">Abonnement</span>
      </a>
      <a class="nav-item ${activePage === 'guide' ? 'active' : ''}" href="/guide">
        <span class="nav-icon">📖</span>
        <span class="nav-label">Guide</span>
      </a>
      <div class="nav-item" onclick="handleSignOut()" style="cursor:pointer">
        <span class="nav-icon">↩</span>
        <span class="nav-label">Déconnexion</span>
      </div>

    </div>

    <div class="user-block">
      <div class="avatar">${getInitials(user?.email)}</div>
      <div class="user-info">
        <div class="user-name">${user?.user_metadata?.full_name || user?.email || ''}</div>
        <div class="user-plan">${apiStatus.plan || ''}</div>
      </div>
    </div>
  `

  initMobileSidebar(sidebar)

  // Bandeau d'incitation (onboarding puis abonnement). Non bloquant.
  renderOnboardingBanner().catch(() => {})
}

function initMobileSidebar(sidebar) {
  if (document.getElementById('sidebar-toggle')) return

  // ⚠ LE ☰ SE PLACE SOUS LE BANDEAU D'ONBOARDING, PAS DESSUS.
  // `components/onboarding-banner.js` publie sa hauteur MESUREE dans
  // `--bandeau-h` ; sans bandeau la variable vaut 0 et rien ne bouge.
  // Avant ce repli, le ☰ (fixed, z-index 1000) passait par-dessus le
  // bandeau (sticky, z-index 200) et recouvrait « Finalisez la configuration
  // de votre compte » — recette du 1er novembre 2026, sur telephone,
  // capture a l'appui.
  const toggle = document.createElement('button')
  toggle.id = 'sidebar-toggle'
  toggle.innerHTML = '☰'
  toggle.style.cssText = `
    display: none;
    position: fixed;
    top: calc(14px + var(--bandeau-h, 0px));
    left: 14px;
    z-index: 1000;
    background: var(--bg);
    border: 0.5px solid var(--border);
    border-radius: var(--radius);
    padding: 8px 12px;
    font-size: 18px;
    cursor: pointer;
    box-shadow: 0 2px 8px rgba(0,0,0,0.1);
  `
  document.body.appendChild(toggle)

  const overlay = document.createElement('div')
  overlay.id = 'sidebar-overlay'
  overlay.style.cssText = `
    display: none;
    position: fixed;
    inset: 0;
    background: rgba(0,0,0,0.3);
    z-index: 99;
  `
  document.body.appendChild(overlay)

  const style = document.createElement('style')
  style.textContent = `
    @media (max-width: 768px) {
      #sidebar-toggle { display: block !important; }
      .sidebar {
        position: fixed !important;
        left: -260px !important;
        top: 0 !important;
        height: 100vh !important;
        z-index: 100 !important;
        transition: left 0.25s ease !important;
        box-shadow: none !important;
      }
      .sidebar.open {
        left: 0 !important;
        box-shadow: 4px 0 20px rgba(0,0,0,0.15) !important;
      }
      .sidebar:hover { left: -260px !important; }
      .sidebar.open:hover { left: 0 !important; }
      #sidebar-overlay.open { display: block !important; }
      .main { margin-left: 0 !important; }
      .layout { grid-template-columns: 1fr !important; }
      /* ⚠ LE BOUTON ☰ EST POSE EN FIXE en haut a gauche (14px + ~44px) : la
         barre de titre lui laisse sa place, sinon il recouvre le titre (recette
         de Thierry du 7 octobre 2026, page Avis). Regle commune : toutes les
         pages a .topbar en profitent. */
      .topbar { padding-left: 68px !important; }
    }
  `
  document.head.appendChild(style)

  toggle.addEventListener('click', () => {
    const isOpen = sidebar.classList.contains('open')
    sidebar.classList.toggle('open', !isOpen)
    overlay.classList.toggle('open', !isOpen)
    toggle.innerHTML = isOpen ? '☰' : '✕'
  })

  overlay.addEventListener('click', () => {
    sidebar.classList.remove('open')
    overlay.classList.remove('open')
    toggle.innerHTML = '☰'
  })

  sidebar.querySelectorAll('a').forEach(link => {
    link.addEventListener('click', () => {
      if (window.innerWidth <= 768) {
        sidebar.classList.remove('open')
        overlay.classList.remove('open')
        toggle.innerHTML = '☰'
      }
    })
  })
}

// ⚠ NE S'AFFICHE QUE S'IL Y A UN CHOIX. Un hote sans invitation acceptee ne voit
// rien de nouveau — c'est la non-regression absolue de cette etape.
// Quand il s'affiche, le compte actif est LISIBLE en permanence : on ne doit
// jamais avoir a deviner sur quel compte on travaille.
function renderSelecteurCompte() {
  if (!doitAfficherSelecteur()) return ''
  const liste = comptes()
  const actif = liste.find(c => String(c.user_id) === String(compteCourant())) || liste[0]
  const options = liste.map(c => `
    <option value="${escapeAttr(c.user_id)}" ${String(c.user_id) === String(compteCourant()) ? 'selected' : ''}>
      ${escapeHtml(c.nom)}${c.titulaire ? ' (mon compte)' : ''}
    </option>`).join('')
  return `
    <div class="nav-compte">
      <div class="nav-compte-label">Compte</div>
      <select class="nav-compte-select" onchange="handleBasculeCompte(this.value)">${options}</select>
      ${actif && !actif.titulaire
        ? '<div class="nav-compte-hint">Vous agissez sur un compte partagé</div>' : ''}
    </div>`
}

function escapeHtml(v) {
  return String(v == null ? '' : v).replace(/[&<>"']/g, c =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]))
}
const escapeAttr = escapeHtml

// ⚠ APP PAR APP, PAS EN BLOC. Masquer toutes les Apps hors titulaire etait le
// bon reflexe tant qu'aucune n'etait delegable ; ce serait maintenant priver un
// membre de ce a quoi il a droit.
//
// La regle reste la meme : une entree n'apparait que si son endpoint honore
// X-Compte ET applique son perimetre. `/api/menages` le fait depuis ce lot ; les
// autres apps (Serrures, GuestFlow AI) travaillent encore sur le compte de
// l'appelant, donc restent masquees — un ecran qui annonce un compte et en montre
// un autre est pire qu'une entree absente.
// ⚠ CE QUI REND UNE APP VISIBLE A UN MEMBRE DELEGUE, et rien d'autre.
// `yield` suit le domaine `reservations` : c'est celui que garde `/api/yield`
// (le realise, le portefeuille et les prix vendus sont de la donnee de
// reservation). Les deux doivent rester d'accord — une app visible dont
// l'endpoint refuse est un ecran d'erreur, l'inverse est une fuite.
const APPS_DELEGABLES = { menages: 'menages', yield: 'reservations' }

function renderApps(activePage) {
  const titulaire = estTitulaire()
  const apps = CONFIG.apps.map(app => {
    const isActive    = app.active !== false
    const isActiveApp = activePage === app.id || activePage.startsWith(app.id + '-')

    // Apps non disponibles : masquées (réactivables via shared/config.js à leur sortie)
    if (!isActive) return ''

    if (!titulaire) {
      const domaine = APPS_DELEGABLES[app.id]
      if (!domaine || !peutLire(domaine)) return ''
    }

    let subMenu = ''

    if (app.id === 'agent-ai') {
      // La Messagerie est dans le menu principal ("Messages"). La to-do (ex
      // "Signature Humaine") et le Simulateur sont désormais intégrés DANS la
      // page Messages — ils ne figurent plus dans ce sous-menu.
      // Envoi programme et Configuration vivent dans /messages depuis le
      // 12 octobre 2026 (panneau GuestFlow) : seule la Base de connaissance
      // reste une page a part, jusqu'au lot Logements.
      subMenu = `
        <a class="nav-sub ${activePage === 'agent-ai-knowledge' ? 'connected' : ''}" href="/apps/agent-ai/knowledge">
          <div class="sub-dot ${activePage === 'agent-ai-knowledge' ? 'green' : 'gray'}"></div>Base de connaissance
        </a>`
    } else if (app.id === 'yield') {
      // ⚠ DEUX ECRANS, DEUX QUESTIONS. La synthese repond a « ou j'en suis »,
      // les prix jour par jour a « que dois-je changer aujourd'hui ». Les
      // fondre en un seul ecran forcerait a faire defiler douze mois de
      // contexte pour atteindre la seule ligne sur laquelle on agit.
      subMenu = `
        <a class="nav-sub ${activePage === 'yield-prix' ? 'connected' : ''}" href="/apps/yield/prix">
          <div class="sub-dot ${activePage === 'yield-prix' ? 'green' : 'gray'}"></div>Prédiction de prix
        </a>
        <a class="nav-sub ${activePage === 'yield-evenements' ? 'connected' : ''}" href="/apps/yield/evenements">
          <div class="sub-dot ${activePage === 'yield-evenements' ? 'green' : 'gray'}"></div>Vos événements
        </a>
        <a class="nav-sub ${activePage === 'yield-marche-global' ? 'connected' : ''}" href="/apps/yield/marche-global">
          <div class="sub-dot ${activePage === 'yield-marche-global' ? 'green' : 'gray'}"></div>Le marché global
        </a>
        <a class="nav-sub ${activePage === 'yield-comparables' ? 'connected' : ''}" href="/apps/yield/comparables">
          <div class="sub-dot ${activePage === 'yield-comparables' ? 'green' : 'gray'}"></div>Choisir vos comparables
        </a>`
    } else if (app.id === 'menages') {
      // ⚠ NOMMAGE TRANCHE LE 5 SEPTEMBRE 2026. « Planning » designait l'ecran
      // d'AFFECTATION, et le calendrier de garde s'appelait « Garde » — deux
      // plannings dont aucun ne portait le mot au bon endroit. Desormais :
      //   « Menages »  = ce qu'on fait (affecter, noter, marquer fait),
      //   « Planning » = le calendrier de garde.
      // ⚠ Les URL et les cles activePage NE BOUGENT PAS : un lien envoye par SMS
      // ou mis en favori doit continuer d'ouvrir la meme page. Un renommage
      // d'etiquette ne casse pas d'adresse.
      //
      // ⚠ CE COMMENTAIRE EST EN JS, PAS EN HTML DANS LE TEMPLATE. La version
      // precedente etait un <!-- --> A L'INTERIEUR du template literal, et il
      // contenait des accents graves autour d'un nom de variable : le premier
      // FERMAIT la chaine, et le fichier ne parsait plus — « Unexpected
      // identifier 'activePage' », navigation cassee sur TOUTES les pages de
      // l'app. Un commentaire n'a rien a faire dans une chaine qui part au
      // navigateur, et surtout pas avec des accents graves dedans.
      subMenu = `
        <a class="nav-sub ${activePage === 'menages' ? 'connected' : ''}" href="/menages">
          <div class="sub-dot ${activePage === 'menages' ? 'green' : 'gray'}"></div>Ménages
        </a>
        ${titulaire ? `
        <a class="nav-sub ${activePage === 'menages-prestataires' ? 'connected' : ''}" href="/apps/menages/prestataires">
          <div class="sub-dot ${activePage === 'menages-prestataires' ? 'green' : 'gray'}"></div>Prestataires
        </a>` : ''}`
    } else if (app.id === 'reservation-directe') {
      // Ecran des cles Stripe : `facturation`, domaine NON DELEGABLE. Un
      // collaborateur ne branche pas le compte qui recoit l'argent — l'entree
      // ne s'affiche donc que pour le titulaire.
      subMenu = titulaire ? `
        <a class="nav-sub ${activePage === 'reservation-directe' ? 'connected' : ''}" href="/apps/reservation-directe">
          <div class="sub-dot ${activePage === 'reservation-directe' ? 'green' : 'gray'}"></div>Liens
        </a>
        <a class="nav-sub ${activePage === 'reservation-directe-paiements' ? 'connected' : ''}" href="/settings?onglet=connexions#stripe">
          <div class="sub-dot ${activePage === 'reservation-directe-paiements' ? 'green' : 'gray'}"></div>Paiements
        </a>` : ''
    }

    return `
      <a class="nav-item ${isActiveApp ? 'active' : ''}" href="/apps/${app.id}">
        <span class="nav-icon" style="font-size:14px">${app.icon}</span>
        <span class="nav-label">${app.name}</span>
      </a>
      ${subMenu}`
  }).join('')

  // Pas de libelle « Apps » au-dessus du vide : un membre sans app deleguee ne
  // doit pas voir une section orpheline.
  return apps.trim() ? `<div class="nav-section-label">Apps</div>${apps}` : ''
}

function renderApiItem(label, active, href) {
  if (active) {
    const tag = href ? 'a' : 'div'
    const hrefAttr = href ? `href="${href}"` : ''
    return `
      <${tag} class="nav-sub connected" ${hrefAttr} style="text-decoration:none;color:inherit">
        <div class="sub-dot green"></div>${label}
        <span class="sub-check">✓</span>
      </${tag}>`
  }
  if (href) {
    return `
      <a class="nav-sub" href="${href}" style="opacity:0.55;text-decoration:none;color:inherit">
        <div class="sub-dot gray"></div>${label}
        <span class="sub-soon">à connecter</span>
      </a>`
  }
  return `
    <div class="nav-sub" style="opacity:0.4">
      <div class="sub-dot gray"></div>${label}
      <span class="sub-soon">inactif</span>
    </div>`
}

async function getApiStatus(user) {
  if (!user) return { beds24: false, ota: false, seam: false, brevo: false, stripe: false, plan: null, firstPropertyId: null }
  try {
    // ⚠ IDENTITE, pas compte courant (docs/kb/audit-user-id-front.md #33).
    // La RLS d'api_keys est `auth.uid()` STRICTE : un membre y lit toujours vide,
    // et c'est voulu — une cle PMS engage le compte, elle ne se delegue pas. Les
    // pastilles de connexion affichent donc l'etat du compte DE LA PERSONNE.
    const { data } = await supabase
      .from('api_keys')
      .select('api_key, seam_api_key, seam_enabled, brevo_api_key, brevo_enabled')
      .eq('user_id', user.id)
      .maybeSingle()

    // Biens géré par le channel manager : statut OTA + premier bien (lien Calendrier)
    let otaActive = false
    let firstPropertyId = null
    try {
      // ⚠ UN BIEN ARCHIVE NE DOIT PAS FAIRE NAITRE UN LIEN OTA dans le menu :
      // cette lecture cherche le PREMIER bien Channex du compte pour decider
      // d'afficher l'entree de connexion, et un logement range la declenchait
      // encore. Lecture CLIENT, donc la regle vient de `shared/biens-vivants`.
      // Thierry ne l'avait pas listee : trouvee en cherchant le point 7.
      const { data: chProps } = await sansArchives(supabase
        .from('properties')
        .select('id')
        .eq('user_id', compteCourant()))
        .in('provider', ['channex', 'channel'])
        .order('created_at', { ascending: true })
        .limit(1)
      if (chProps && chProps.length) {
        otaActive = true
        firstPropertyId = chProps[0].id
      }
    } catch { /* no-op */ }

    let stripeActive = false
    let plan = null
    try {
      // ⚠ IDENTITE (#35) : `facturation` n'est pas delegable, un membre lit son
      // propre abonnement. Sur le compte d'autrui la RLS renvoie null — d'ou le
      // `plan = null` en repli, qui doit s'afficher proprement.
      const { data: gf } = await supabase
        .from('subscriptions')
        .select('status')
        .eq('user_id', user.id)
        .eq('module', 'guestflow')
        .maybeSingle()
      if (gf) {
        if (gf.status === 'trialing') { stripeActive = true; plan = 'Essai gratuit' }
        else if (gf.status === 'active') { stripeActive = true; plan = 'Abonné' }
        else if (gf.status === 'past_due') { stripeActive = true; plan = 'Paiement en attente' }
        else { plan = 'Aucun abonnement' }
      } else {
        plan = 'Aucun abonnement'
      }
    } catch { plan = null }

    return {
      beds24: !!data?.api_key,
      ota:    otaActive,
      seam:   !!(data?.seam_api_key && data?.seam_enabled !== false),
      brevo:  !!(data?.brevo_api_key && data?.brevo_enabled === true),
      stripe: stripeActive,
      plan:   plan,
      firstPropertyId
    }
  } catch {
    return { beds24: false, ota: false, seam: false, brevo: false, stripe: false, plan: null, firstPropertyId: null }
  }
}

function getInitials(email = '') {
  return email.substring(0, 2).toUpperCase()
}

// Bascule de compte : la page se recharge, voir shared/compte-courant.js.
window.handleBasculeCompte = function (userId) {
  basculerVers(userId)
}

window.handleSignOut = async function() {
  await signOut()
}
