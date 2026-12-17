# Reviews du lot « la porteuse en réserve ne voit pas le ménage ; coche « Vu » au planning »

Spec : `docs/specs/spec-menages-rang-et-vu.md`.

## Review 1 — 17 décembre 2026

- Arbre : `/home/claude/hotesmart-rangvu` ; branche `menages-rang-et-vu` ;
  plage : `abba77c8a5da6880993da67cd479172b043ea000..31e66e0ee44a7a726cfc769005bb1cf80e10db64`
  (21 fichiers).
- Contrôle de l'arbre : la review a donné l'arbre, le SHA et la liste des
  21 fichiers ; chaque fichier cité comme lieu d'un défaut est dans la plage.
  Contre-épreuves faites dans une copie (`git archive`), worktree intact.
- **Aucun constat de sécurité** : ses constats se corrigent sans nouvelle
  review (règle « une review par commit »).

### Constats, et ce qui a été fait

1. **Bloquant — un avis « nouveau ménage » partait alors que le ménage restait
   caché.** Exemple : l'hôte propose à Tiphaine avant J-7, la proposition
   expire ou est refusée. La règle 5 était jugée sans mémoire des refus
   (`differee`), et l'avis ne rejugeait rien.
   **Corrigé** : `annoncerALaPorteuse` relit la ligne et rejuge la règle (motif
   `encore_cache`) ; la règle 5 devient « le tour que le moteur poserait »
   (`tourQuePoseraitLeMoteur` : sans fenêtre, avec la mémoire des refus).
   Tests : échéance avant la fenêtre (sync), refus avant la fenêtre (offre),
   « Retirer la proposition » avant la fenêtre (réassignation), ligne relue
   encore cachée (rang-et-vu).
2. **Bloquant — un ménage caché qui est annulé envoyait « annulé » à sa
   porteuse.** **Corrigé** : `sync-menages-entite.js` juge la règle sur l'état
   d'avant l'annulation et retire la porteuse cachée des destinataires. Test,
   avec son témoin.
3. **Mineur — un ménage confié à la main réapparaissait sans avis après
   l'échéance.** **Corrigé** : un tour suivant n'est attendu que pour un ménage
   `auto` en mode `garde`. Test.
4. **Mineur — `relanceDuPassage` ignorait le marqueur de relance du jour.**
   **Corrigé** : relance attendue seulement si le marqueur du jour concerné est
   nul. Test.
5. **Mineur — un tour échu cachait encore tant que le cron ne l'avait pas
   effacé.** **Corrigé** : un tour dont l'échéance est passée ne cache plus.
   Test (règle). La question produit « ne jamais cacher le jour même du
   départ ? » posée à Thierry : **« ok pour les ménages de moins de 48h »**
   (R5) — un ménage à moins de 48 heures du départ n'est jamais caché. Les
   changements de la relance (J0 et J-1, donc toujours à moins de 48 h) sont
   devenus sans objet et ont été retirés.
6. **Mineur — la règle 5 cachait à cause de personnes jamais sollicitées
   (jours non réglés).** **Corrigé** par le 1 (le tour que poserait le moteur
   passe par `joursAttitresRegles`). Tests (règle, `/api/garde`).
7. **Petits points.** Relecture en panne : l'avis se tait désormais (motif
   `lecture`). `cacheApres` supprimé de `reassigner` : c'est l'avis qui
   rejuge. Coût des gestes corrigé dans la spec (§6.7). La course
   refus/échéance simultanés existait avant le lot ; non traitée.
8. **Mineur (tests) — les doubles ignoraient les colonnes lues.** **Corrigé** :
   la liste asserte ses colonnes (la relance n'est plus touchée, voir 5).
9. **Mineur (tests) — chemins non couverts.** **Corrigé** : règle 5 au niveau
   de `/api/garde` et de la liste, escalade au rang au-dessus après refus,
   geste qui laisse le ménage caché.
10. **Le reste.** CSS : `.men-mk__vu` et `.men-mk__retour` partagent leur règle.
    Guide : mentionne le rappel « Vu » de la veille et du jour même.

### Vérifié et juste, selon la review

Le cœur de la règle (rang strictement plus petit ; même rang, en dessous ou
sans liaison = visible ; panne = visible ; ménage de l'hôte ou sans porteuse
= visible ; `manual` visible avant la fenêtre ; même porteuse exigée). La liste,
`/api/garde` et `nonVuPar` rendent la même chose pour les mêmes entrées. Le
filtre de la liste est posé avant la jointure. La relance ne marque rien et ne
dit pas « Pas vu ». L'ordre du cron (sync → expirer → poser → relance). Les fins
de tour nominales dans la fenêtre. Les filtres de « Personne », « Assigner » et
de la réactivation. Mutations qui mordaient déjà : expiration sans mémoire des
refus, réactivation sans garde, filtre des destinataires de retrait, `<`
remplacé par `<=`, `relanceDuPassage` toujours faux, expiration sans filtre.
