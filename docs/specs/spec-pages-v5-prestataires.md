# Pages V5 — lot 2a : Prestataires, habillage V5

Chantier « passage des pages en V5 » (spec du lot 1 : `docs/specs/spec-pages-v5.md`,
branche `pages-v5-petites`). Page : `apps/menages/prestataires.html`.
KB : `docs/kb/menage.md` (en-tête de la page : même commit).

## 1. Décisions de Thierry (14 décembre 2026)

- **Prestataires : portée telle quelle** — mêmes fonctions, même adresse,
  habillage et menu V5.
- **Découpage : l'habillage d'abord.** Lot 2a : menu, en-tête et couleurs V5,
  textes français inchangés, logique intacte. La traduction des ~200 textes en
  fr/en/es est un **lot 2b à part**, notée en dette d'ici là. Motif : la page
  porte 70 fonctions délicates (frontière des writers `/api/membres` et
  `/api/menages`, rang, disponibilités A/B) ; mêler l'habillage et l'extraction
  des textes doublerait ce qu'une relecture doit couvrir.
- **Analyse historique** (`apps/agent-ai/analyze.html`) : **déplacée dans la Base
  de connaissance**, en lisant le cœur (lot 3, spec à venir).

## 2. Ce qui change dans le lot 2a

| | avant | après |
|---|---|---|
| Feuilles | `/public/style.css` | police Plus Jakarta Sans, `/shared/theme.css`, `/shared/ui.css` |
| Menu | ancien menu latéral (`renderSidebar('menages-prestataires')`) | barre V5 et menu ≡ (`shared/nav.js`), barre du bas au téléphone ; aucun onglet actif (l'adresse n'est pas `/menages`) |
| Retour | par l'ancien menu latéral | un lien « Ménages » en tête de page vers `/menages`, libellé par la clé existante `nav.cleaning` (aucun texte neuf) |
| Couleurs | variables de l'ancienne feuille (`--bg`, `--text2`, `--green`…) et 28 hexas (21 dans le style, 7 dans le script) | une **correspondance à portée de page** traduit chaque ancienne variable en jeton V5 ; les 28 hexas deviennent des jetons |
| Pictogrammes | 🧹 👁 ✏️ 📅 📋 👤 ⚠️ dans les cartes et les messages | retirés ; le bouton 📋 (icône seule, « Copier le lien » au survol) devient un bouton texte « Copier ». Les signes texte ✓ ✕ ✎ ⚠, déjà employés par les pages V5, restent |
| Textes | français en dur | **inchangés** (lot 2b) |
| Script | — | **aucune fonction modifiée**, hors le démarrage (menu V5 au lieu de l'ancien) et les couleurs ou pictogrammes dans les gabarits |

La correspondance des variables vit **dans la page**, sur son `<main>` et son
bandeau de confirmation — pas dans `shared/ui.css` : elle ne vaut que pour une
page qui parle encore l'ancien vocabulaire, et disparaîtra au lot 2b.

## 3. Inventaire (la forme ne supprime jamais le fond)

Tout est **conservé**, à l'identique :
- la liste des prestataires (nom, « nom manquant », lien à copier, aperçu,
  modifier, supprimer, biens assignés avec rang, jours visibles, contacts,
  « lien seul — aucun ménage assignable ») ;
- le réglage de compte « Retrait d'un ménage » (délai, état) ;
- le formulaire création / modification : prénom et nom requis, téléphone,
  e-mail, cases SMS / e-mail et leur avertissement, biens accessibles avec rang
  et engagement, jours confiés par bien, avertissement de rang ;
- en modification : ses jours de travail (récurrence A/B, calendrier cliquable
  et à glisser, horizon, légende), ses congés (poser, retirer), ce qu'elle voit
  des autres, « elle peut déclarer ses absences », l'évaluation des voyageurs
  (participation, pouvoir) ;
- visibilité du calendrier, période du ratio d'avis ;
- l'ouverture directe `?presta=<id>` et `?nouveau=1` depuis `/menages` ;
- la garde « page non délégable » (`exigerCompteProprePage`) ;
- le bandeau de confirmation (« Lien copié ! », « Prestataire créé ! »…).

**Déplacé** : la navigation de l'ancien menu latéral → barre V5 et menu ≡.
**Retiré** : rien.

## 4. Case performance (8 points)

1. **Un endpoint d'écran** : sans objet pour un habillage. La page garde ses
   lectures (`/api/menages?contacts=1`, liaisons, disponibilités, bus du cœur) ;
   les regrouper serait toucher la logique, hors du lot 2a.
2. **Donnée non urgente** : aucune ; tout ce que la page montre est de la
   configuration vivante.
3. **Cache navigateur** : aucun, inchangé.
4. **`private, no-store`** : endpoints inchangés.
5. **Statiques versionnés** : comme les autres pages V5.
6. **Lectures bornées** : endpoints inchangés.
7. **Budget** : le test de budget compte les sites d'appel de la page ; l'ancien
   menu latéral en ajoutait au chargement, que la page ne voit pas.
8. **Mesure AVANT / APRÈS** : à prendre en production avant le go, et sur
   staging en recette (appels, octets, fin du dernier appel).

## 5. Mobile

La page n'avait de règle mobile que pour la carte « ce qu'elle voit des
autres » et le rang (44 px). Le lot 2a apporte la barre du bas V5 ; la mise en
page du formulaire au téléphone se vérifie en recette, sans promesse au-delà de
ce que la page faisait.
