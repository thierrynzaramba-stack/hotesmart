// ═══════════════════════════════════════════════════════════════════════════
// GET /api/logement — la liste V5 (sans `id`) et la fiche d'un bien (avec `id`)
// ═══════════════════════════════════════════════════════════════════════════
//
// Etape 0 du lot « Logements V5 » (docs/specs/logements-v5/). Un endpoint de
// LECTURE SEULE : aucune ecriture, aucun appel au partenaire, aucun identifiant
// du partenaire dans la reponse. Les actions passent par les endpoints
// existants (PATCH, photo, automation, DELETE…), inchanges.
//
// ⚠ POURQUOI UN FICHIER NEUF, ET PAS UN PARAMETRE DE PLUS SUR
// api/channel-property.js. Ce fichier porte deja GET (la liste), POST (creation
// ET releve des canaux), PATCH et DELETE sur 1 100 lignes, avec quatre gardes
// differentes — et c'est celui ou un patch mecanique a casse l'iframe de
// connexion le 19 octobre 2026. Une lecture, une garde, un fichier : ca se
// relit.
//
// ⚠ ET channel-property GET RESTE INCHANGE (decision de Thierry, 19 octobre
// 2026). Le « fait date » est une lecture de bookings_snapshot : la poser dans
// l'ancien GET l'aurait fait porter a TOUS ses appelants — dont les ecrans qui
// n'affichent aucun fait date. Ici, aucun appelant existant ne change, donc le
// lot n'emporte aucun risque de regression sur les ecrans d'aujourd'hui.

const { createClient } = require('@supabase/supabase-js')
const { requirePermission } = require('../lib/require-permission')
const { refsDuPerimetre, peutLire, peutEcrire, estTitulaireDuCompte } = require('../lib/permissions')
const { lireFiche, lireListe, compterPourSuppression } = require('../lib/logement/lecture')
const { compterAvantArchivage } = require('../lib/logement/archive')
const { entiteDuBien } = require('../lib/entites-juridiques')
const { serruresDuLogement } = require('../lib/serrures/du-logement')

const supabase = createClient(
  process.env.SUPABASE_URL,
  process.env.SUPABASE_SERVICE_KEY
)

// ⚠ LES DROITS PAR DOMAINE, AU-DELA DE LA GARDE D'ENTREE. Constat de SECURITE de
// la revue du 20 octobre 2026. `reservations: read` ouvre l'endpoint, mais trois
// blocs appartiennent a d'autres domaines, et leurs policies RLS le disent :
// `property_cleaning_providers` -> 'prestataires', `ota_reviews` -> 'avis',
// `taxes_sejour` -> table de service (`revoke all from authenticated`).
// L'endpoint tourne en service key, qui contourne la RLS par conception : c'est
// pour ca qu'il doit verifier lui-meme. Sans ces trois lignes, un co-hote invite
// avec `prestataires: none` recevait le nom de la prestataire de menage, son rang
// et ses jours de travail — ce que api/menages.js lui refuse.
//
// Le precedent est explicite (api/menages.js, equipe du 13 octobre) : « TROIS
// DROITS, TROIS CHOSES ».
//
// ⚠ `reglages_write` N'OUVRE RIEN ICI : il ne sert qu'a ne pas PROMETTRE a un
// profil en lecture une suppression que le serveur lui refusera en 403.
function droitsDesBlocs (contexte, cible) {
  return {
    prestataires: peutLire(contexte, 'prestataires', cible),
    avis: peutLire(contexte, 'avis', cible),
    // ⚠ `reglages` COUVRE DEUX BLOCS : les serrures (`property_locks_select` et
    // `locks_select` font tous deux `can_read(user_id, 'reglages', …)`, et
    // api/serrures.js declare `locks: ['reglages', 'read']`) et le BAREME de la
    // taxe de sejour — decision de Thierry du 20 octobre 2026 : la fiche ne
    // montre que le bareme, les montants collectes restent sous `facturation`
    // et hors de cette fiche.
    reglages: peutLire(contexte, 'reglages', cible),
    reglages_write: peutEcrire(contexte, 'reglages', cible),
    // ⚠ `reservations_write` N'OUVRE RIEN NON PLUS, et il ne garde pas les
    // memes actions : le serveur garde le full sync des prix par ce domaine
    // (api/calendar.js, action `fullsync`), pas par `reglages`. Un membre peut
    // tenir le calendrier sans reconfigurer le bien, et l'inverse. Il descend
    // pour que l'ecran ne propose pas « Publier mes prix » a qui recevra 403.
    reservations_write: peutEcrire(contexte, 'reservations', cible),
    // ⚠ LE BLOC « ACCUEIL DU VOYAGEUR » EST AU TITULAIRE SEUL (mot de passe
    // wifi, telephone de l'hote) — la meme garde que la base de connaissance,
    // d'ou ces infos viennent. Ici `accountUserId` vient de la RESSOURCE (le
    // bien designe le compte) : la fonction ne retombe pas sur l'appelant.
    titulaire: estTitulaireDuCompte(contexte)
  }
}

module.exports = async function handler (req, res) {
  // ⚠ Le navigateur ne doit pas servir une fiche en cache : les canaux, le fait
  // date et le drapeau de suppression changent sans que l'URL change. Et la
  // reponse est PROPRE A UN COMPTE : `private, no-store` dit ce qu'on veut dire,
  // la ou `must-revalidate` autorise encore un cache partage a la detenir
  // (constat L1 de la revue).
  res.setHeader('cache-control', 'private, no-store')
  res.setHeader('vary', 'authorization, x-compte')

  if (req.method !== 'GET') {
    res.setHeader('allow', 'GET')
    return res.status(405).json({ error: 'Méthode non autorisée' })
  }

  const id = req.query && req.query.id != null ? String(req.query.id).trim() : ''

  // ─── La fiche d'un bien ───
  if (id) {
    // ─── Ce que la suppression effacerait ───
    //
    // ⚠ GARDÉ COMME LA SUPPRESSION ELLE-MÊME, pas comme la fiche. Ces nombres
    // n'existent que pour la confirmation d'un DELETE, que le serveur garde par
    // `reglages:write` sur ce bien : les servir à un profil en lecture lui
    // montrerait le détail d'une action qu'on ne lui propose pas, et la règle du
    // lot est « on ne montre jamais ce qui mène à un refus ».
    //
    // ⚠ ET ÇA RESTE UNE LECTURE : aucun appel au partenaire, aucune écriture,
    // aucun identifiant du partenaire en sortie — seulement des nombres.
    if (String((req.query && req.query.compter) || '') === 'suppression') {
      const gardeEcr = await requirePermission(req, res, {
        domaine: 'reglages', niveau: 'write', bien: id, bienRequis: true
      })
      if (!gardeEcr.ok) return
      const { data: bien, error } = await supabase
        .from('properties')
        .select('id, name, provider_property_id')
        .eq('id', gardeEcr.bien ? gardeEcr.bien.id : id)
        .eq('user_id', gardeEcr.accountUserId)
        .maybeSingle()
      if (error) {
        console.error('[logement] bien illisible pour le comptage :', error.message)
        return res.status(503).json({ error: 'Impossible de vérifier ce logement pour l\'instant. Réessayez dans un instant.' })
      }
      if (!bien) return res.status(404).json({ error: 'Bien introuvable' })
      const compte = await compterPourSuppression(supabase, { compte: gardeEcr.accountUserId, bien })
      return res.status(200).json({ suppression: compte })
    }

    // ─── Ce que l'ARCHIVAGE va faire ───
    //
    // ⚠ GARDE COMME L'ARCHIVAGE LUI-MEME (`reglages: write`), pour la meme
    // raison que le comptage de suppression : servir ces nombres a un profil en
    // lecture lui montrerait le detail d'une action qu'on ne lui propose pas.
    //
    // ⚠ DECISION DE THIERRY DU 1er NOVEMBRE 2026, OPTION 2 : l'archivage est
    // autorise avec des sejours a venir, et il l'ANNONCE. C'est ce bloc qui
    // fournit la phrase de la confirmation — « N sejours a venir : leurs codes
    // d'acces continueront de fonctionner ».
    if (String((req.query && req.query.compter) || '') === 'archivage') {
      const gardeArch = await requirePermission(req, res, {
        domaine: 'reglages', niveau: 'write', bien: id, bienRequis: true
      })
      if (!gardeArch.ok) return
      const avant = await compterAvantArchivage(supabase, {
        bienId: gardeArch.bien ? gardeArch.bien.id : id,
        compte: gardeArch.accountUserId
      })
      return res.status(200).json({ archivage: avant })
    }


    // ⚠ LE BIEN DESIGNE LE COMPTE. C'est la regle du depot : `X-Compte` est
    // ignore ici, puisque la ressource fait foi — un membre ne peut donc pas
    // lire la fiche d'un bien d'un autre compte en passant un en-tete.
    // `bienRequis` rend 404 sur un bien inconnu, sans distinguer « n'existe
    // pas » de « ne vous appartient pas », et sans renvoyer une donnee.
    const garde = await requirePermission(req, res, {
      domaine: 'reservations', niveau: 'read', bien: id, bienRequis: true
    })
    if (!garde.ok) return

    // ⚠ On lit par l'UUID RESOLU PAR LA GARDE, pas par le parametre brut : le
    // client peut legitimement passer une reference partenaire (c'est ce que
    // `resoudreBien` accepte), et `.eq('id', <ref texte>)` echouerait en 22P02
    // — le troisieme passage du piege UUID.
    const bienId = garde.bien ? garde.bien.id : id

    const cible = garde.bien ? { id: garde.bien.id, ref: garde.bien.provider_property_id } : null

    // ─── Le bloc « Facturation » : l'entité juridique de ce logement ───
    // Facture voyageur, étape 1b (D2 bis, Thierry, 9 nov. 2026) : l'entité se
    // choisit sur la fiche. Ici on la LIT seulement, en parallèle de la fiche ;
    // les gestes passent par api/entites-juridiques.js, gardé sur
    // `facturation` (PAS `reglages` : un membre `reglages: write` ne change pas
    // l'émetteur des factures).
    // ⚠ UN TROISIÈME DOMAINE, SA PROPRE VÉRIFICATION, comme `prestataires` et
    // `avis` ci-dessus : sans `facturation` en lecture, le bloc est REFUSÉ —
    // ni le nom de l'entité ni son absence ne descendent.
    // ⚠ `.catch` : la lecture part AVANT `lireFiche` ; si la fiche lève, on
    // sort par le 503 sans l'attendre, et une promesse rejetée non attendue
    // ferait tomber la fonction.
    const lectureFacturation = peutLire(garde.contexte, 'facturation', cible)
      ? entiteDuBien(garde.accountUserId, bienId, { db: supabase }).catch(() => ({ ok: false, motif: 'panne' }))
      : null
    // ─── Le bouton « Codes d'accès » (Réglages V5, étape 3) ───
    // Décision de Thierry du 9 décembre 2026 (Q13) : il suit le droit
    // `reservations` EN ÉCRITURE SEUL — le même qu'api/serrures.js — et pas le
    // bloc des serrures, gardé par `reglages`. La fiche descend donc un booléen
    // à part : ce logement a-t-il une serrure dont CE profil peut gérer les
    // codes (même règle de périmètre que la fenêtre, Q12). Une panne vaut
    // `null` : on ne propose pas un geste qu'on n'a pas pu vérifier.
    // ⚠ `.catch`, et lancé AVANT `lireFiche` : même raison que la facturation.
    const lectureCodes = (garde.bien && peutEcrire(garde.contexte, 'reservations', cible))
      ? serruresDuLogement(supabase, garde.accountUserId, garde.bien, { perimetre: refsDuPerimetre(garde.contexte) })
        .then(s => s.length > 0).catch((e) => { console.error('[logement] serrures des codes :', e.message); return null })
      : null
    try {
      const fiche = await lireFiche(supabase, {
        compte: garde.accountUserId, bienId,
        droits: droitsDesBlocs(garde.contexte, cible)
      })
      // La garde a deja rendu 404 pour un bien inconnu ; ici, c'est un bien
      // connu mais absent du compte proprietaire — on ne renseigne pas plus.
      if (!fiche) return res.status(404).json({ error: 'Bien introuvable' })
      fiche.codes_acces = lectureCodes === null ? false : await lectureCodes
      // Le bloc « Facturation » (voir plus haut) : refusé, illisible, ou lu.
      if (lectureFacturation === null) {
        fiche.refuses = [...(fiche.refuses || []), 'facturation']
      } else {
        const lu = await lectureFacturation
        if (!lu.ok) {
          // ⚠ UNE PANNE DE CE BLOC NE FAIT PAS TOMBER LA FICHE : il se dit
          // illisible, comme les canaux ou les avis.
          fiche.facturation = null
          fiche.indisponibles = [...(fiche.indisponibles || []), 'facturation']
        } else {
          fiche.facturation = {
            // Le nom seul, et l'archivage : l'adresse, le SIRET et le régime
            // de TVA restent dans la fenêtre, gardée par son endpoint.
            entite: lu.entite ? { id: lu.entite.id, nom: lu.entite.nom, archivee: !!lu.entite.archivee_le } : null,
            // Le bouton ne s'affiche que si le serveur l'accepte : `facturation`
            // en écriture, donc le titulaire du compte du bien, seul.
            modifier: peutEcrire(garde.contexte, 'facturation', cible)
          }
        }
      }
      return res.status(200).json(fiche)
    } catch (e) {
      // ⚠ UNE PANNE SE DIT 503, ELLE NE SE DEGUISE PAS EN FICHE VIDE. Un 200
      // ampute laisserait l'ecran afficher un bien sans nom ni prix, et l'hote
      // croirait a une perte de donnees.
      console.error('[logement] fiche illisible :', e.message)
      return res.status(503).json({ error: 'La fiche de ce logement est momentanément indisponible. Réessayez dans un instant.' })
    }
  }

  // ─── La liste ───
  //
  // ⚠ `compteDelegue: true` : c'est la liste des biens, donc le premier ecran
  // d'un membre delegue. Sans elle, il ne verrait aucun bien. La garde revalide
  // l'en-tete X-Compte — etre membre actif de ce compte, ou rien.
  const garde = await requirePermission(req, res, {
    domaine: 'reservations', niveau: 'read', compteDelegue: true
  })
  if (!garde.ok) return

  // ⚠ FILTRE DE PERIMETRE, OBLIGATOIRE SUR UNE COLLECTION. `requirePermission`
  // ne verifie rien bien par bien quand aucun bien n'est designe : sans ce
  // filtre, un membre invite sur UN bien recevrait le portefeuille COMPLET du
  // titulaire — noms, adresses, prix de base, annonces.
  const refsPerimetre = refsDuPerimetre(garde.contexte)

  try {
    // ⚠ LES DROITS DE DOMAINE PASSENT AUSSI SUR LA LISTE, DEPUIS LE 20 OCTOBRE
    // 2026. Elle ne lisait que `properties`, `canaux_*`, `bookings_snapshot` et
    // `fermetures` — tout le domaine `reservations`, deja verifie par la garde.
    // Elle lit desormais `ota_reviews` (la note et le nombre d'avis sur chaque
    // carte, demande de Thierry), dont la policy RLS est
    // `can_read(user_id, 'avis', …)`. Cet endpoint tourne en service key, qui
    // contourne la RLS par conception : la garde doit donc etre ici.
    //
    // ⚠ `cible` EST `null`, ET C'EST VOULU : sur une collection, le perimetre ne
    // se verifie pas bien par bien — c'est `refsPerimetre` qui le filtre, plus
    // haut. Ce qu'on verifie ici est le droit de DOMAINE.
    const liste = await lireListe(supabase, {
      compte: garde.accountUserId, refsPerimetre,
      droits: droitsDesBlocs(garde.contexte, null)
    })
    return res.status(200).json(liste)
  } catch (e) {
    console.error('[logement] liste illisible :', e.message)
    return res.status(503).json({ error: 'La liste de vos logements est momentanément indisponible. Réessayez dans un instant.' })
  }
}
