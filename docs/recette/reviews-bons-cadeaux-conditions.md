# Review — conditions de vente des cartes cadeaux

Décision de Thierry du 10 décembre 2026 (« on met des conditions basiques et on
améliorera »), texte validé le même jour. Spec : `docs/specs/spec-bons-cadeaux.md`
§18. KB : `docs/kb/bons-cadeaux.md` §3.18. Branche partie de `main`
`5f58bf365696da16a422dc0f16af6f83a0f3a2d8`.

## Review 1 (10 décembre 2026) — aucun constat de sécurité

- **Arbre lu** : `/home/claude/hotesmart-conditions`, branche `bons-cadeaux-conditions-vente`.
- **Plage** : `5f58bf365696da16a422dc0f16af6f83a0f3a2d8..1c746170862b9a2121f530701a4a6d1a5aaeff10`
  (un commit : `api/bon-public.js`, `lib/bons-cadeaux/conditions-vente.js`,
  `pages/offrir.html`, `tests/bons-cadeaux-conditions-vente.test.js`,
  `docs/kb/bons-cadeaux.md`, `docs/specs/spec-bons-cadeaux.md`,
  `docs/recette/recette-bons-cadeaux-conditions.md`).
- **Contrôle d'arbre** : la review a confirmé `HEAD` = `1c746170…` ; tous les
  fichiers cités sont dans la plage. Lus en contexte seulement, déclarés tels :
  `migrations/2026-12-02-bons-cadeaux-b1.sql` (`bon_recrediter`),
  `lib/bons-cadeaux/{regles,contenu,webhook}.js`, les tests voisins.
- **Vérifié sans défaut** : aucun achat sans acceptation ; une empreinte d'une
  autre langue refusée (409) ; aucune fuite (seule l'identité légale du vendeur,
  voulue) ; aucun XSS (`textContent` et `ligne()`) ; clé d'idempotence Stripe
  saine ; webhook inchangé ; régressions vérifiées (offre sans vendeur, retour
  `paiement=ok`, mode test, paiement non configuré, changement de langue, 409).

| # | constat | gravité | suite donnée |
|---|---|---|---|
| 1 | Article 6 : « La date de fin de la carte ne change pas », alors que `bon_recrediter` prolonge à 3 mois (D12) | bloquant pour le texte | **décision de Thierry, « dire la vraie règle »** : « S'il reste moins de 3 mois de validité, la carte est prolongée jusqu'à 3 mois après le recrédit » (fr, en, es) ; un test relit la règle dans la migration B1 |
| 2 | La « preuve » ne se vérifie pas après coup : le texte n'est pas archivé et dépend de champs modifiables | mineur | `conditions_offre` (min/max/mois/devise) ajouté aux metadata ; la spec et la KB ne disent plus « c'est la preuve » sans réserve ; archivage du texte : **dette 195** (numéro donné par le chef de file) |
| 3 | Sur téléphone, la fenêtre s'ouvre à la fin du texte (focus sur « Fermer ») ; pas de piège à focus ; fond qui défile | mineur | focus sur le titre (`tabindex="-1"`), boîte remise en haut, fond bloqué, focus ramené dans la fenêtre s'il en sort ; testé |
| 4 | Focus non rendu au lien sur Safari | mineur | focus TOUJOURS rendu au lien ; testé |
| 5 | Un vendeur présent mais incomplet coupe les conditions sans bruit | mineur | `console.error` quand un vendeur présent est rejeté ; testé. Le refus à l'écriture viendra avec l'écran du lot C |
| 6 | Anglais « resent at {email} » ambigu (espagnol aussi) | mineur | « by writing to », « escribiendo a » |
| 7 | La case reste cochée au changement de langue | détail | changer de langue décoche ; testé |
| 8 | Passage de version : une page ouverte avant le déploiement voit « réessayer » en boucle si le vendeur est posé entre-temps | détail | ordre de mise en place écrit dans la recette : une heure entre le déploiement et le SQL du vendeur |
| 9 | Lien sous 44 px ; montant non entier arrondi ; anglais hors euros bancal | détail | lien à 44 px ; montants au centime si non entiers (testé) ; phrases hors euros reprises |
| 10 | Tests : `__pirate` ne peut pas rougir dans jsdom ; focus et clic sur le voile non testés | mineur, test | assertion remplacée par le texte rendu tel quel ; focus, voile, piège et décochage testés |

Correctifs sans nouvelle review (règle « une review par commit » : aucun constat
de sécurité). Contre-épreuve : le fichier de tests corrigé rend 7 rouges contre
le commit relu (`1c746170`), chacun pour sa raison.

Signalé à Thierry, sans rouvrir le fond : l'offre couvre aussi Ofuro Futari,
détenu avec son épouse, et le vendeur écrit est son entreprise individuelle.
