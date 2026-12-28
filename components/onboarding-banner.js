// components/onboarding-banner.js
// Bandeau persistant d'incitation, injecte en haut de chaque page (appele par
// renderSidebar) : l'abonnement, une fois l'onboarding fini.
// ⚠ PLUS DE BANDEAU « FINALISEZ LA CONFIGURATION » (21 decembre 2026) : il menait
// a l'ancien assistant `pages/onboarding.html`, supprime. L'accueil d'un nouvel
// hote se montre une fois et ne se reprend pas (decision de Thierry,
// spec-accueil-nouvel-hote.md).
// Auto-suffisant (styles inline) : ne depend pas de style.css.
import { supabase, getUser } from '/shared/supabase.js'
import { estAppAndroid } from '/shared/app-android.js'

const DISMISS_KEY = 'hs_ob_banner_dismissed'

export async function renderOnboardingBanner() {
  // ⚠ EN TOUTE PREMIÈRE LIGNE, avant les retours anticipés (review 1 du lot
  // « consultation seule », constat 5) : sur une page à barre latérale ouverte
  // en premier dans l'application Android, c'est ce qui note le fait pour la
  // session. Appelé seulement dans la branche « abonnement », il n'était pas
  // noté pour un compte beta ou un onboarding en cours.
  const enApplication = estAppAndroid()
  // Idempotent + ferme pour la session (sessionStorage -> revient a la prochaine visite)
  // + jamais sur les pages de finalisation elles-memes.
  if (document.getElementById('hs-ob-banner')) return
  try { if (sessionStorage.getItem(DISMISS_KEY) === '1') return } catch {}
  const here = (window.location.pathname || '').replace(/\.html$/, '')
  if (here.includes('/onboarding') || here.includes('/abonnement')) return

  let user
  try { user = await getUser() } catch { return }
  if (!user) return

  // ⚠ SUR UN COMPTE PARTAGE, AUCUN BANDEAU.
  // Onboarding, abonnement et flag beta sont des donnees d'IDENTITE
  // (docs/kb/audit-user-id-front.md #36-38) : elles decrivent la personne
  // connectee, pas le compte sur lequel elle travaille. Les afficher pendant
  // qu'elle agit sur le compte d'un hote serait au mieux hors sujet — « finalisez
  // votre configuration » alors qu'elle regarde les reservations de quelqu'un
  // d'autre — au pire trompeur.
  //
  // Et techniquement, un membre ne PEUT pas lire `accounts` ni `subscriptions`
  // du compte courant : la RLS les borne a `can_read(user_id, 'facturation')`,
  // domaine non delegable. Les lectures renverraient null, sans erreur, et le
  // bandeau se tromperait en silence.
  try {
    const { estTitulaire } = await import('/shared/compte-courant.js')
    if (!estTitulaire()) return
  } catch { /* module indisponible : on continue, comportement d'avant */ }

  let banner = null
  try {
    // 1) Le parcours d'accueil : seul un parcours TERMINE ouvre l'incitation.
    //    Depuis le lot « accueil nouvel hote », aucun nouveau compte ne le
    //    termine (docs/specs/spec-accueil-nouvel-hote.md §8).
    const { data: ob } = await supabase
      .from('onboarding_state')
      .select('completed')
      .eq('user_id', user.id)
      .maybeSingle()

    // Flag beta lu sur 'accounts' (non falsifiable client). Table possiblement absente.
    let isBeta = false
    try {
      const { data: acct } = await supabase
        .from('accounts')
        .select('is_beta')
        .eq('user_id', user.id)
        .maybeSingle()
      isBeta = acct?.is_beta === true
    } catch (e) { /* table absente : non-beta */ }

    if (ob && ob.completed && !isBeta && !enApplication) {
      // 2) Onboarding fini, hors beta, pas d'abonnement actif -> incitation abonnement.
      //    Beta : aucune incitation au paiement.
      //    ⚠ Application Android : aucune non plus (PWA lot 5, Q3). « Voir les
      //    offres » est un appel à acheter, et l'application ne vend rien
      //    (shared/app-android.js).
      const { data: gf } = await supabase
        .from('subscriptions')
        .select('status')
        .eq('user_id', user.id).eq('module', 'guestflow')
        .maybeSingle()
      const active = gf && (gf.status === 'trialing' || gf.status === 'active' || gf.status === 'past_due')
      if (!active) banner = {
        text: 'Activez votre abonnement pour débloquer toutes les fonctionnalités',
        // Réglages › Abonnement depuis la refonte V5, étape 2b.
        cta: 'Voir les offres', href: '/settings?onglet=abonnement'
      }
    }
  } catch (e) {
    console.error('[onboarding-banner] read failed:', e)
    return
  }

  if (!banner) return

  const bar = document.createElement('div')
  bar.id = 'hs-ob-banner'
  bar.style.cssText = 'position:sticky;top:0;z-index:200;display:flex;align-items:center;justify-content:center;gap:14px;flex-wrap:wrap;padding:10px 44px;font-size:14px;line-height:1.35;background:#1d1d1f;color:#fff;text-align:center;'
  const msg = document.createElement('span')
  msg.textContent = banner.text
  const link = document.createElement('a')
  link.href = banner.href
  link.textContent = banner.cta
  link.style.cssText = 'background:#007aff;color:#fff;text-decoration:none;padding:7px 14px;border-radius:8px;font-weight:600;white-space:nowrap;'
  const close = document.createElement('button')
  close.setAttribute('aria-label', 'Fermer')
  close.innerHTML = '&times;'
  close.style.cssText = 'position:absolute;right:10px;top:50%;transform:translateY(-50%);background:transparent;border:none;color:#fff;font-size:22px;line-height:1;cursor:pointer;opacity:0.7;padding:0 6px;'
  // ⚠ LE BANDEAU PUBLIE SA HAUTEUR, parce que quelqu'un se tient dessous.
  // Il est `position: sticky; top: 0`, donc il occupe le haut de l'ecran ; le
  // bouton ☰ de la barre laterale est `position: fixed; top: 14px` avec un
  // z-index superieur, et il lui passait DESSUS. Constate en recette le
  // 1er novembre 2026 sur telephone, capture a l'appui : le ☰ recouvrait
  // « Finalisez la configuration de votre compte ».
  //
  // ⚠ ET LA HAUTEUR SE MESURE, ELLE NE SE DEVINE PAS : le bandeau porte
  // `flex-wrap`, donc il passe sur deux ou trois lignes selon la largeur et la
  // longueur du message. Une valeur en dur aurait ete juste sur un telephone
  // et fausse sur le suivant.
  const publierHauteur = () => {
    const h = bar.isConnected ? Math.ceil(bar.getBoundingClientRect().height) : 0
    document.documentElement.style.setProperty('--bandeau-h', h + 'px')
  }

  let observateur = null
  close.addEventListener('click', () => {
    try { sessionStorage.setItem(DISMISS_KEY, '1') } catch {}
    // ⚠ ON DEBRANCHE AVANT DE RETIRER — releve en review. Sans
    // `disconnect()`, l'observateur garde une reference sur un nœud detache,
    // et la branche de repli garde un ecouteur `resize` qui fait vivre la
    // fermeture, et `bar` avec elle, aussi longtemps que la page. Un nœud par
    // chargement, pas un par interaction : ca ne grandissait pas, mais ca ne
    // coute qu'une ligne a fermer.
    if (observateur) { observateur.disconnect(); observateur = null }
    else window.removeEventListener('resize', publierHauteur)
    bar.remove()
    // Le bandeau parti, ce qui se decalait doit revenir en place.
    publierHauteur()
  })

  bar.appendChild(msg); bar.appendChild(link); bar.appendChild(close)
  document.body.insertBefore(bar, document.body.firstChild)

  // ⚠⚠ ON PUBLIE APRES L'INSERTION, ET PAS AVANT — releve en review, et mon
  // correctif ne corrigeait RIEN sans ca. La seule publication synchrone avait
  // lieu quand `bar` n'etait ni rempli ni insere : `isConnected` etait faux,
  // elle ecrivait donc `0px`. Le ☰ continuait de recouvrir « Finalisez la
  // configuration de votre compte » — exactement la recette du 1er novembre
  // 2026 que ce lot dit fermer.
  // Avec `ResizeObserver` la vraie hauteur finissait par partir au premier
  // declenchement ; sur la branche de repli, RIEN ne la publiait avant un
  // redimensionnement de fenetre. Deux chemins, un seul reparable : mesurer
  // quand il y a quelque chose a mesurer.
  publierHauteur()
  if (typeof ResizeObserver === 'function') {
    observateur = new ResizeObserver(publierHauteur)
    observateur.observe(bar)
  } else {
    window.addEventListener('resize', publierHauteur)
  }

  // ⚠ UN RETRAIT DU BANDEAU PAR UN AUTRE CHEMIN NE REPUBLIERAIT RIEN.
  // Aujourd'hui `bar.remove()` n'existe qu'au-dessus, dans le bouton de
  // fermeture : le cas n'existe pas. Le jour ou un re-rendu retirera ce nœud
  // autrement, `--bandeau-h` restera a sa derniere valeur et le ☰ flottera
  // dans le vide. Ce qui fermerait la classe : un `MutationObserver` sur le
  // parent, ou un ☰ qui relit `isConnected` plutot que de faire confiance a
  // une variable. Nomme ici plutot que corrige : on ne batit pas un garde-fou
  // pour un chemin qui n'existe pas encore.
}
