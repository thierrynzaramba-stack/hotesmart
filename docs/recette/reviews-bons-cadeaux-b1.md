# Reviews du code — cartes cadeaux, lot B1

Branche `bons-cadeaux-b1`, arbre `/home/claude/hotesmart-b1` (worktree de ce
lot ; aucun autre arbre lu). Trois reviews par sous-agent, en lecture seule :
le lot touche **l'argent et l'envoi au voyageur**, donc une review de plus,
limitée au diff des correctifs (exception de Thierry du 27 octobre 2026), et
c'est la dernière. Récapitulatif des constats et de leurs corrections : spec
`docs/specs/spec-bons-cadeaux.md` §16.10 bis.

| | review 1 — le lot | review 2 — correctifs de la 1 | review 3 — correctifs de la 2 (la dernière) |
|---|---|---|---|
| plage | `57c96d62876913b29c5b010f15cbb3bfd918d86e..99147e6f9ddc47a0af13aec1eda70deb9bcc0b87` | `99147e6f9ddc47a0af13aec1eda70deb9bcc0b87..ffc8298a4ea033cd7558eb6fbd114040ce7f20cb` | `ffc8298a4ea033cd7558eb6fbd114040ce7f20cb..cbd2dc5cf6838ba0e616c1abd460e4b9b8d7c60e` |
| rapport tel que rendu | §1.3, intégral | §2.3, intégral | §3.3, intégral |
| constats | 9, aucun de sécurité | 6, aucun de sécurité | 2, aucun de sécurité |
| correctifs | `ffc8298a4ea033cd7558eb6fbd114040ce7f20cb` | `cbd2dc5cf6838ba0e616c1abd460e4b9b8d7c60e` | `5283b63e6a520d86a898cd068778aa107743a29f` |

⚠ **Le commit des correctifs de la review 3 (`5283b63e6a520d86a898cd068778aa107743a29f`)
n'a pas été relu** : c'était la dernière review permise, et ses constats se
corrigent sans nouvelle review (CLAUDE.md, « UNE REVIEW PAR COMMIT »).

⚠ **Ce que « tel que rendu » veut dire ici.** Chaque relecteur avait pour
consigne d'écrire son rapport dans un fichier hors de l'arbre
(`/home/claude/reviews-hors-arbre/review-b1-<n>.md`) ET de le rendre en
réponse. Ce qui est recopié ci-dessous, **octet pour octet, sans retouche**, est
ce fichier : c'est le rapport complet. La réponse rendue dans la session en
était une version condensée, du même relecteur, aux mêmes constats ; elle n'est
pas recopiée. Aucun rapport n'est perdu.

Les numéros de ligne de chaque rapport visent la tête de SA plage.

## 1. Review 1 — le lot

### 1.1 Le brief, tel qu'envoyé

> Tu fais la REVIEW 1 d'un lot de code, en LECTURE SEULE. Tu ne modifies, ne commites et ne pousses RIEN. Réponds en français.
>
> ## L'arbre, la branche, la plage — et ne sors pas de cet arbre
> - Worktree (chemin absolu) : /home/claude/hotesmart-b1
> - Branche : bons-cadeaux-b1
> - Plage exacte : 57c96d62876913b29c5b010f15cbb3bfd918d86e..99147e6f9ddc47a0af13aec1eda70deb9bcc0b87
> - Toutes tes commandes : `git -C /home/claude/hotesmart-b1 ...` ou des chemins absolus sous /home/claude/hotesmart-b1. N'ouvre aucun autre clone ni worktree (/home/claude/hotesmart, /home/claude/hotesmart-merge, etc. sont D'AUTRES lots).
> - En tête de ton rapport : l'arbre et le SHA de tête que tu as lus (`git -C /home/claude/hotesmart-b1 rev-parse HEAD` doit rendre 99147e6f9ddc47a0af13aec1eda70deb9bcc0b87), et la liste `git diff --name-only` de la plage. Chaque fichier que tu cites doit être dans cette liste (tu peux LIRE d'autres fichiers pour le contexte, mais un constat porte sur le diff).
>
> ## Le lot
> HôteSmart (SaaS de location courte durée ; Vercel serverless CommonJS, Supabase avec clé service, Stripe Checkout avec la clé restreinte de l'hôte, Channex CRS). Lot B1 des « cartes cadeaux » (nom interne : bons) : un voyageur paie tout ou partie de son séjour avec le code d'une carte cadeau, sur la page de réservation directe. Spec : docs/specs/spec-bons-cadeaux.md §16 (et §5, §7.1) ; KB : docs/kb/bons-cadeaux.md §3.12-3.15.
>
> Ce qui a été codé :
> 1. migrations/2026-12-02-bons-cadeaux-b1.sql : tables gift_card_holds (tenues), gift_card_code_checks (essais faux par IP hachée), colonnes booking_attempts.gift_card_id/gift_card_cents, movements.booking_attempt_id/hold_id + unicités ; fonctions bon_tenir, bon_lever_tenue, bon_convertir_tenue, bon_debiter_tentative, bon_recrediter (avec for update, p_user, revoke anon/authenticated).
> 2. lib/bons-cadeaux/utilisation.js + api/bon-public.js action 'verifier' : vérifier un code (5 essais faux / 15 min / IP hachée, CORS limité aux origines des offres pour les sites vitrines — décision D27).
> 3. api/book-pay.js (tenue sous le verrou des nuits, part bancaire seule à Stripe, séjour payé entièrement par carte sans Stripe via bon_debiter_tentative puis création synchrone), lib/moteur-creation.js (conversion de la tenue avant le POST CRS, echecCertain qui rend la carte et ne rembourse que la part bancaire), api/book-webhook.js (tenue levée à l'expiration de la Session), lib/moteur-paiement.js (clé d'idempotence Stripe qui porte la carte).
> 4. pages/book.html (case « Carte cadeau », déduction, #code= dans le fragment), api/book-public.js, lib/email-voyageur.js (deux parts dans les e-mails), RESERVATION_PAR_BON_OUVERTE = true.
> 5. lib/booking-changes-dispatch.js consommateur 5 : bon_recrediter('annulation_politique') sur une vraie annulation dans le délai de la politique figée (j14/j7/flexible_j2, jour Paris de created_at de l'évènement, ce jour compris).
>
> ## Ce que je te demande de chercher, par priorité
> C'est de l'ARGENT et de l'ENVOI AU VOYAGEUR : cherche des défauts RÉELS, avec un scénario concret (entrées → mauvais résultat), pas du style.
> 1. Argent : double débit ou double crédit d'une carte ; part carte comptée deux fois ; voyageur qui paie à Stripe le total ET la carte ; carte débitée sans réservation et jamais rendue ; Session Stripe réutilisée avec une autre part ; course entre deux paiements sur la même carte ; course entre la tenue, l'expiration et le webhook ; montant que le navigateur pourrait imposer.
> 2. Sécurité : fuite entre comptes (une carte d'un hôte utilisée chez un autre), énumération de codes (compteur contournable, réponses distinguables, IP falsifiable), CORS trop large, fonctions SQL appelables par anon/authenticated, RLS.
> 3. Échecs : ce qui se passe quand une RPC échoue à mi-chemin ; alertes qui ne partent pas ; évènement du dispatcher qui perd une carte en silence.
> 4. E-mails au voyageur : un e-mail qui dirait faux (montants, « remboursé » alors que non).
> 5. Tests : un test qui passerait pour une mauvaise raison.
>
> ## Format du rapport
> Écris-le dans /home/claude/reviews-hors-arbre/review-b1-1.md (seul fichier que tu as le droit d'écrire) ET rends-le en réponse :
> - en tête : arbre, SHA lu, liste des fichiers de la plage ;
> - puis les constats numérotés, du plus grave au moins grave, chacun avec : fichier:ligne, gravité (SÉCURITÉ / ARGENT / CORRECTION / MINEUR), le scénario concret, et la correction proposée ;
> - dis explicitement si tu n'as trouvé AUCUN constat de sécurité.
> Ne propose pas de durcissement optionnel déguisé en défaut.

### 1.2 Fichiers cités, contre `git diff --name-only 57c96d62876913b29c5b010f15cbb3bfd918d86e..99147e6f9ddc47a0af13aec1eda70deb9bcc0b87` (28 fichiers)

| fichier cité | dans la plage |
|---|---|
| `api/bon-public.js` | oui |
| `api/book-pay.js` | oui |
| `api/book-public.js` | oui |
| `api/book-webhook.js` | oui |
| `docs/kb/bons-cadeaux.md` | oui |
| `docs/kb/booking-changes.md` | oui |
| `docs/kb/moteur-reservation.md` | oui |
| `docs/specs/spec-bons-cadeaux.md` | oui |
| `lib/bons-cadeaux/code.js` | oui |
| `lib/bons-cadeaux/regles.js` | oui |
| `lib/bons-cadeaux/utilisation.js` | oui |
| `lib/booking-changes-dispatch.js` | oui |
| `lib/email-voyageur.js` | oui |
| `lib/moteur-creation.js` | oui |
| `lib/moteur-paiement.js` | oui |
| `migrations/2026-12-02-bons-cadeaux-b1.sql` | oui |
| `migrations/2026-12-02-controle-bons-cadeaux-b1.sql` | oui |
| `pages/book.html` | oui |
| `tests/bons-cadeaux-aiguillage.test.js` | oui |
| `tests/bons-cadeaux-b1-sql.test.js` | oui |
| `tests/bons-cadeaux-public.test.js` | oui |
| `tests/bons-cadeaux-verifier.test.js` | oui |
| `tests/book-page-carte.test.js` | oui |
| `tests/book-pay-carte.test.js` | oui |
| `tests/cache-prive-endpoints.test.js` | oui |
| `tests/confirmation-hote.test.js` | oui |
| `tests/dispatch-carte-cadeau.test.js` | oui |
| `tests/moteur-creation.test.js` | oui |

Aucun fichier hors plage.

### 1.3 Le rapport, tel que rendu

> # Review 1 — lot B1 « cartes cadeaux » (lecture seule)
>
> - **Arbre lu** : `/home/claude/hotesmart-b1`
> - **Branche** : `bons-cadeaux-b1`
> - **SHA de tête lu** : `99147e6f9ddc47a0af13aec1eda70deb9bcc0b87` (`git rev-parse HEAD`)
> - **Plage** : `57c96d62876913b29c5b010f15cbb3bfd918d86e..99147e6f9ddc47a0af13aec1eda70deb9bcc0b87`
>
> `git diff --name-only` de la plage :
>
> ```
> api/bon-public.js
> api/book-pay.js
> api/book-public.js
> api/book-webhook.js
> docs/kb/bons-cadeaux.md
> docs/kb/booking-changes.md
> docs/kb/moteur-reservation.md
> docs/specs/spec-bons-cadeaux.md
> lib/bons-cadeaux/code.js
> lib/bons-cadeaux/regles.js
> lib/bons-cadeaux/utilisation.js
> lib/booking-changes-dispatch.js
> lib/email-voyageur.js
> lib/moteur-creation.js
> lib/moteur-paiement.js
> migrations/2026-12-02-bons-cadeaux-b1.sql
> migrations/2026-12-02-controle-bons-cadeaux-b1.sql
> pages/book.html
> tests/bons-cadeaux-aiguillage.test.js
> tests/bons-cadeaux-b1-sql.test.js
> tests/bons-cadeaux-public.test.js
> tests/bons-cadeaux-verifier.test.js
> tests/book-page-carte.test.js
> tests/book-pay-carte.test.js
> tests/cache-prive-endpoints.test.js
> tests/confirmation-hote.test.js
> tests/dispatch-carte-cadeau.test.js
> tests/moteur-creation.test.js
> ```
>
> Tous les constats ci-dessous portent sur des fichiers de cette liste. Aucun
> test n'a été lancé (lecture seule) ; les scénarios sont tirés du code.
>
> **AUCUN CONSTAT DE SÉCURITÉ** (détail en fin de rapport).
>
> ---
>
> ## 1. ARGENT — une Session non détachée reste rattachée à une tentative dont la part carte a été réécrite
>
> **`api/book-pay.js` l. 203-236, 313-334, 343-351, 394-405, 410-421, 514-530** (et `api/book-webhook.js` l. 219-224, 258-261)
>
> La Session existante n'est détachée que dans un seul cas : elle est relue
> `open` ET porte une autre carte (l. 220-234). Dans les deux autres cas —
> **la relecture Stripe échoue** (l. 207-209, `ouverte = null`, on « recrée »)
> ou **la Session n'est plus `open`** (`complete` avec webhook pas encore
> traité) — on continue SANS détacher. Or `champs` (l. 313-334) remet
> `gift_card_id = null, gift_card_cents = 0` sous verrou et ne touche pas
> `checkout_session_id`. L'ancienne Session reste donc rattachée jusqu'à la
> ligne 523, et pas du tout si on sort avant.
>
> Scénario A (l'hôte perd la part carte, en silence) :
> 1. Tentative T, Session S1 ouverte : carte X 80 €, S1 = 160 € par carte bancaire.
> 2. Le voyageur resoumet sans code ; `retrieve(S1)` échoue (réseau, 429 Stripe).
> 3. `champs` remet la part carte à 0, `leverTenueCarte` lève la tenue de X,
>    puis `checkout.sessions.create` échoue (502, l. 514-519) — ou n'importe
>    quelle sortie après `champs` (`carte_modifiee` l. 390-393, `bon_epuise`,
>    `poserIntentions`).
> 4. T porte toujours `checkout_session_id = S1`, sans carte. Le voyageur paie
>    S1 (160 €) dans son premier onglet → le webhook retrouve T par S1 → `paid`
>    → `creerDepuisTentative` : `t.gift_card_id` nul, aucune conversion → la
>    réservation de 240 € est créée, la carte X n'est jamais débitée. 80 €
>    perdus pour l'hôte, aucune alarme.
>
> Scénario B (le voyageur paie deux fois, en silence — chemin NEUF du lot) :
> 1. T, S1 ouverte avec carte X partielle. `retrieve` échoue.
> 2. Le voyageur resoumet avec une carte Y qui couvre tout : `bon_debiter_tentative`
>    → `paid` → réservation créée → `booked`. S1 n'est ni détachée ni expirée
>    (le chemin « tout par carte » n'écrit jamais `checkout_session_id`).
> 3. Il paie S1 dans l'autre onglet : le webhook retrouve T (`booked`),
>    `transitionPermise('booked','paid')` est faux → simple `console.log`
>    « transition ignorée ». Argent encaissé, aucune alarme. Avant B1, une
>    nouvelle Session écrasait toujours l'identifiant, donc l'ancienne sonnait
>    « paiement ORPHELIN ».
>
> Probabilité faible (il faut un `retrieve` en échec, ou une Session payée dont
> le webhook n'est pas encore passé), conséquence silencieuse et monétaire.
>
> Correction proposée :
> - dans `champs`, poser **`checkout_session_id: null`** : tout chemin qui ne
>   rend pas la Session existante la détache sous verrou, AVANT de toucher à la
>   part carte. Une Session payée malgré tout sonne alors en orphelin. Quand
>   `retrieve` a échoué, tenter aussi `expire` (sans bloquer).
> - défense en profondeur dans `api/book-webhook.js`, avant de passer en `paid` :
>   `objet.metadata.gift_card_cents === String(tentative.gift_card_cents || 0)`
>   et `objet.amount_total === amount_cents - gift_card_cents` ; sinon, alarme
>   de type orphelin et aucune création.
> - (Le même `checkout_session_id: null` ferme aussi une course qui existait
>   AVANT le lot : expiration naturelle de S1 dans la marge de 10 min, webhook
>   `expired` traité entre `champs` et la ligne 523, qui fait expirer T et lève
>   nuits et carte pendant que le voyageur paie S2.)
>
> ## 2. CORRECTION (argent bloqué) — une part bancaire sous le minimum Stripe rend le paiement impossible
>
> **`api/book-pay.js` l. 469, 475-481, 514-519**
>
> `partBanque = montant - partCarte` peut valoir de 1 à 49 centimes. Stripe
> refuse une Checkout Session sous 0,50 € (`amount_too_small`) → 502
> `paiement_indisponible`, à CHAQUE essai.
>
> Scénario : carte de 200 €, séjour à 200,30 € (coefficient de lien, prix non
> rond) → `bon_tenir` tient 200 €, reste 0,30 € → Stripe refuse. Le voyageur
> ne peut payer qu'en retirant sa carte. Et chaque essai laisse la tenue de
> la carte active (45 min + 1 h de grâce) et les nuits tenues.
>
> Correction proposée : si `0 < montant - dispo < minimum` (50 centimes pour
> EUR, à tenir par devise), tenir `montant - minimum` sur la carte (appeler
> `bon_tenir` avec `p_total = montant - minimum`, ou un paramètre
> `p_reste_min` dans la fonction). Ajouter le cas à `tests/book-pay-carte.test.js`.
>
> ## 3. ENVOI AU VOYAGEUR — l'e-mail et la page disent « carte recréditée » alors qu'elle ne l'est pas
>
> **`lib/moteur-creation.js` l. 506-511** (avec `lib/email-voyageur.js` l. 79, 100, 121, 179 ; `pages/book.html` l. 245, 306, 367, 537 ; `api/book-public.js` l. 114)
>
> Dans `echecCertain`, la branche `remb.ok && carteNonRendue` — re-crédit en
> panne, OU carte annulée entre-temps (`data.alarme`) — envoie quand même
> `prevenirVoyageur(..., 'remboursement')`. Comme `carte_cadeau` est non nul,
> l'e-mail prend `intro_remb_carte` : « Votre carte cadeau a été recréditée du
> montant utilisé ». C'est faux dans exactement ce cas. La page de retour dit
> de même (`conf_refunded_carte`, choisie dès que `gift_card_cents > 0`).
>
> Aggravant pour un séjour payé entièrement par carte : `remb` vaut
> `{ ok: true }` sans aucun remboursement, donc la tentative passe en
> `refunded` (l. 493), et l'alarme du fondateur dit « REMBOURSE par carte
> bancaire » (l. 509) alors que rien n'a été payé par carte bancaire.
>
> Scénario : séjour de 240 € payé entièrement par la carte. Channex refuse
> (422). `bon_recrediter` échoue (coupure base) → le voyageur reçoit « votre
> carte cadeau a été recréditée » alors que la carte reste à 0 €, et il n'existe
> aucun outil de re-crédit manuel (seulement du SQL).
>
> Correction proposée : dans cette branche, passer à `prevenirVoyageur` un
> drapeau `carte_rendue: false` et un texte qui ne promet rien sur la carte
> (« la part payée par carte cadeau va vous être rendue par <hôte> »), ou ne
> pas envoyer d'e-mail et laisser l'humain réveillé prévenir. Pour l'alarme,
> écrire « REMBOURSE par carte bancaire » seulement si `parts(t).banque > 0`.
> Côté page, ne prendre `conf_refunded_carte` que si un `recredit` existe
> (ou une marque posée par `echecCertain`).
>
> ## 4. ARGENT — dispatcher : une tentative illisible perd la carte sans alarme
>
> **`lib/booking-changes-dispatch.js` l. 464-469** (test : `tests/dispatch-carte-cadeau.test.js`, « une tentative illisible… »)
>
> Si la lecture de `booking_attempts` échoue, on lève AVANT d'avoir défini et
> appelé `sonner` (seuil 1). L'erreur ne remonte que dans `processing_errors`
> et dans l'incident générique `booking_change_dispatch` au **seuil 3**
> (l. ~652) : une seule panne est enregistrée sans notification. L'évènement
> est marqué traité, il n'est jamais rejoué : la carte n'est jamais re-créditée,
> et personne n'est prévenu. Le commentaire du consommateur affirme pourtant :
> « UN ECHEC SONNE (seuil 1) ».
>
> Le test « une tentative illisible remonte au dispatcher (jamais une carte
> perdue en silence) » vérifie seulement le `rejects`, aucun incident : il
> passe sans prouver ce que dit son titre.
>
> Correction proposée : définir `sonner` avant la lecture et l'appeler dans la
> branche `if (error)` (« annulation de <booking> : tentative illisible, carte
> non examinée »), puis lever. Le test doit vérifier
> `incidents[0].threshold === 1`.
>
> ## 5. CORRECTION (message faux au voyageur) — une carte tenue ailleurs est annoncée « entièrement utilisée »
>
> **`migrations/2026-12-02-bons-cadeaux-b1.sql` l. 290-295** ; **`api/book-pay.js` l. 77** ; `pages/book.html` l. 256 / 317 / 378
>
> `bon_tenir` lève `bon_epuise` dès que `solde - tenu_ailleurs <= 0`, y compris
> quand le solde est intact et que la carte est seulement tenue par un paiement
> en cours. `refusDeCarte` en fait `carte_epuise`, et la page affiche « Cette
> carte cadeau a déjà été entièrement utilisée », puis efface la carte. La spec
> §16.9 dit au contraire qu'une tenue d'un autre paiement se voit au paiement
> par un `carte_modifiee` avec la part réelle.
>
> Scénario courant, et c'est le voyageur lui-même : il saisit la carte de
> 80 € sur La bulle, part sur Stripe, revient (retour arrière) et choisit Cœur
> de vie 23 (même offre) ou d'autres dates sans recouvrement. C'est une
> nouvelle clé de vente, donc une nouvelle tentative, et la tenue de la
> première vit encore jusqu'à l'expiration de sa Session (≈ 35 min, plus si le
> webhook `expired` manque : 45 min + 1 h). Il lit alors que sa carte est
> consommée.
>
> Correction proposée : dans `bon_tenir`, lever un motif distinct quand
> `v.balance_cents > 0` (`bon_tenu`), le traduire en `carte_en_cours`
> (« Cette carte est utilisée par une réservation en cours ; réessayez dans
> quelques minutes »), ou en `carte_modifiee` avec `carte_cents: 0`.
>
> ## 6. CORRECTION (mineur) — remettre le même code fait rejouer par Stripe une Session déjà expirée
>
> **`lib/moteur-paiement.js` l. 128-132** ; **`api/book-pay.js` l. 225-234, 310-311, 513**
>
> `cleStripe(tentative, partBanque, tenue, carte)` ne change pas quand on
> détache puis expire une Session, parce que la tenue n'est pas renouvelée
> (elle ne l'est que si `sessionExpireDepuisTenue` rend `null`, ≈ 5 min après
> la pose). Séquence : code X → S1 (clé KX) ; code retiré → S1 expirée, S2
> (clé K0) ; code X remis → S2 expirée, même part → clé KX → Stripe rejoue la
> réponse mise en cache : S1, déjà expirée. Elle est rattachée et son `url`
> est rendue au voyageur, qui tombe sur « session expirée ». Chaque nouvel
> essai relit S1 « expired », recrée avec KX et retombe sur S1, jusqu'au
> renouvellement de la tenue.
>
> Correction proposée : après un détachement, renouveler la tenue
> (`tenue = tenueExpireA()`), ce qui change la clé et l'expiration, ou mettre
> dans la clé un élément qui change à chaque Session (le `hold_id` rendu par
> `bon_tenir`, un compteur). Le `FauxStripe` des tests crée une Session neuve à
> chaque appel quelle que soit la clé : il ne peut pas voir ce cas.
>
> ## 7. ARGENT (bas) — échec d'`expire` après détachement : une Session tout juste payée devient orpheline
>
> **`api/book-pay.js` l. 225-234**
>
> On détache S1, puis `expire(S1)` échoue — par exemple parce que le voyageur
> vient de la payer dans l'autre onglet (S1 `complete`) — et on renvoie 409.
> Le webhook `completed` de S1 ne retrouve plus la tentative : alarme
> « paiement ORPHELIN ». Le voyageur, lui, est sur la page « paiement=ok », et
> aucune réservation n'est créée. L'alarme sonne, mais un paiement régulier
> finit en traitement manuel.
>
> Correction proposée : en cas d'échec d'`expire`, relire S1 ; si elle est
> `complete`, la ré-attacher par une écriture conditionnelle
> (`checkout_session_id = S1 WHERE id = T AND checkout_session_id IS NULL`).
> La part carte n'a pas encore été touchée à ce stade, donc le webhook la
> traite normalement.
>
> ## 8. MINEUR — la réutilisation d'une Session ignore `carte_attendue_cents`
>
> **`api/book-pay.js` l. 211-219**
>
> Même carte, Session ouverte : on la rend sans comparer la part tenue
> (`tentative.gift_card_cents`) à `carte_attendue_cents`. Scénario : S1 créée
> avec une part de 50 € (30 € tenus ailleurs à ce moment-là) ; la tenue
> étrangère est levée ; le voyageur ré-applique le code, la page affiche une
> déduction de 80 € et « À payer 160 € », et Stripe demande 190 €. Pas de perte
> (la carte garde 30 €), mais c'est précisément le « montant que le voyageur
> n'a pas vu » que la ligne 386-388 dit refuser. Correction : si
> `carte_attendue_cents` est fourni et diffère, traiter comme un changement de
> carte (détacher, expirer, re-tenir).
>
> ## 9. MINEUR — la devise de la carte n'est jamais comparée à celle du logement
>
> **`lib/bons-cadeaux/utilisation.js` l. 94-118** ; **`api/book-pay.js` l. 375-379** ; `bon_tenir`
>
> `partCarte` et `bon_tenir` comparent des centimes sans devise. Une carte
> `EUR` sur un logement en `CHF` d'une même offre (rien ne l'interdit dans
> `gift_card_offer_properties`) déduit 100 CHF pour 100 €. Correction :
> `carte.currency !== bien.currency` → `code_invalide` à la vérification du
> moteur, et le même refus dans `bon_tenir` (passer la devise).
>
> ## 10. Tests
>
> - `tests/dispatch-carte-cadeau.test.js` : voir constat 4. Le titre promet
>   « jamais une carte perdue en silence », et le test ne vérifie aucune alarme.
> - `tests/moteur-creation.test.js` (« une carte qu'on n'a pas su
>   re-créditer… », « une carte annulée entre-temps… ») : aucun des deux ne
>   regarde l'e-mail envoyé au voyageur. C'est pour ça que le constat 3 passe
>   au vert.
> - `tests/bons-cadeaux-b1-sql.test.js` : la spec §16.4 annonce « deux tenues
>   concurrentes sur la même carte », mais PGlite n'a qu'une connexion et les
>   appels sont séquentiels. Le calcul est prouvé ; le `for update` n'est
>   exercé par rien. Il faut le dire comme ça dans la spec plutôt que
>   « concurrentes ».
> - `tests/book-pay-carte.test.js` : le `FauxStripe` ne fait jamais échouer
>   `retrieve` (constat 1) et ignore la clé d'idempotence (constat 6).
>
> ## Sécurité — ce qui a été vérifié, sans constat
>
> - **Cloisonnement entre comptes** : `verifier` côté moteur exige
>   `carte.user_id = bien.user_id` et le logement dans l'offre ; `bon_tenir`,
>   `bon_debiter_tentative`, `bon_convertir_tenue`, `bon_recrediter` filtrent
>   tous par `p_user` ; le dispatcher lit la tentative `user_id` + `provider_booking_id`.
> - **Fonctions SQL** : les 7 sont retirées à `public, anon, authenticated` ;
>   les tables neuves sont en RLS, avec politique `using (false)` et `revoke all`.
>   `bon_aujourdhui()` reste exécutable par tous, mais ne rend qu'une date.
> - **Énumération** : le compteur est contournable. Lecture puis insertion non
>   atomiques, donc N requêtes parallèles de la même IP passent toutes le
>   comptage ; une rotation d'IPv6 donne autant d'adresses qu'on veut. Mais un
>   code porte 32^10 ≈ 2^50 combinaisons : ce n'est pas exploitable, donc ce
>   n'est pas un défaut de sécurité. Les réponses à un code faux, à une carte
>   d'un autre compte, à un logement hors offre et à un autre mode sont
>   identiques (404 `code_invalide`).
> - **IP** : `x-vercel-forwarded-for` est écrit par Vercel.
> - **CORS** : toute origine déclarée dans n'importe quelle offre reçoit le CORS
>   sur `verifier`. Mais la réponse ne porte que sur le code fourni par
>   l'appelant, et l'endpoint reste appelable hors navigateur de toute façon :
>   aucune confidentialité perdue.
> - **Montant imposé par le navigateur** : aucun. `carte_attendue_cents` ne sert
>   qu'à comparer, la part est calculée par `bon_tenir` sous verrou, et le
>   total par `validerSejour`.
> - **Double débit / double crédit** : verrou de propriété, plus `for update`
>   sur la carte, plus les index uniques `utilisation` et `recredit` par
>   tentative, plus le claim `resa-crs:` : aucun chemin de double débit ou de
>   double crédit trouvé.

### 1.4 Sort des constats — commit `ffc8298a4ea033cd7558eb6fbd114040ce7f20cb`

Les 9 constats corrigés, chacun avec un test qui rougit contre le code d'avant (20 mutations, 20 tuées). Détail : spec §16.10 bis, premier tableau. Relus par la review 2.

## 2. Review 2 — le diff des correctifs de la review 1

### 2.1 Le brief, tel qu'envoyé

> Tu fais la REVIEW 2 d'un lot, en LECTURE SEULE, et elle est LIMITÉE AU DIFF DES CORRECTIFS de la review 1. Tu ne modifies, ne commites et ne pousses RIEN. Réponds en français.
>
> ## L'arbre, la branche, la plage — et ne sors pas de cet arbre
> - Worktree (chemin absolu) : /home/claude/hotesmart-b1
> - Branche : bons-cadeaux-b1
> - Plage exacte à relire : 99147e6f9ddc47a0af13aec1eda70deb9bcc0b87..ffc8298a4ea033cd7558eb6fbd114040ce7f20cb (un seul commit : les corrections)
> - Toutes tes commandes : `git -C /home/claude/hotesmart-b1 ...` ou des chemins absolus sous /home/claude/hotesmart-b1. N'ouvre aucun autre clone ni worktree (/home/claude/hotesmart, /home/claude/hotesmart-merge… sont d'AUTRES lots).
> - En tête de ton rapport : l'arbre, le SHA de tête lu (`git -C /home/claude/hotesmart-b1 rev-parse HEAD` doit rendre ffc8298a4ea033cd7558eb6fbd114040ce7f20cb) et la liste `git diff --name-only` de la plage. Chaque constat porte sur un fichier de cette liste (tu peux LIRE le reste pour le contexte).
>
> ## Contexte
> HôteSmart (Vercel serverless CommonJS, Supabase clé service, Stripe Checkout avec la clé de l'hôte, Channex CRS). Lot B1 des cartes cadeaux : payer tout ou partie d'un séjour avec le code d'une carte sur la page de réservation directe. La review 1 (rapport complet : /home/claude/reviews-hors-arbre/review-b1-1.md — lis-le d'abord) n'a trouvé aucun constat de sécurité et 9 défauts ; le commit relu les corrige. Le tableau des corrections est dans docs/specs/spec-bons-cadeaux.md §16.10 bis.
>
> ## Ce que je te demande
> 1. Pour chacun des 9 constats : la correction ferme-t-elle VRAIMENT le scénario décrit ? Rejoue chaque scénario contre le nouveau code.
> 2. Surtout : les correctifs ont-ils CRÉÉ un défaut ? (C'est ce que les reviews précédentes de ce dépôt ont trouvé le plus souvent.) Pistes à vérifier en priorité :
>    - api/book-pay.js : `checkout_session_id: null` dans l'écriture de la tentative, le nouveau bloc de la Session existante (illisible → 409 sans rien toucher ; `complete` → deja_paye ; ré-attache après échec d'expire ; renouvellement de la tenue `sessionAbandonnee`), le second `bon_tenir` pour le reste minimum de 0,50 : un chemin qui laisserait une Session payable rattachée à une tentative dont la part a changé, une tenue de nuits ou de carte qui ne serait plus levée, une page qui bloquerait le voyageur sans issue ;
>    - api/book-webhook.js : le refus `paiement_incoherent` peut-il bloquer un paiement LÉGITIME (Session créée avant le lot, devise, arrondis, `amount_total` d'une Session avec remise ou taxe) ?
>    - lib/email-voyageur.js, lib/moteur-creation.js, api/book-public.js, pages/book.html : un e-mail ou un écran qui dirait encore faux, dans une des trois langues ;
>    - lib/booking-changes-dispatch.js : la nouvelle alarme ;
>    - migrations/2026-12-02-bons-cadeaux-b1.sql : `bon_tenu`.
> 3. Les tests ajoutés passent-ils pour la bonne raison ?
>
> ## Format
> Écris le rapport dans /home/claude/reviews-hors-arbre/review-b1-2.md (seul fichier que tu peux écrire) ET rends-le en réponse : en tête arbre/SHA/fichiers ; puis constats numérotés du plus grave au moins grave, chacun avec fichier:ligne, gravité (SÉCURITÉ / ARGENT / CORRECTION / MINEUR), scénario concret, correction proposée ; dis explicitement s'il n'y a aucun constat de sécurité, et pour chacun des 9 constats de la review 1 : « fermé » ou « pas fermé, parce que… ». Pas de durcissement optionnel déguisé en défaut.

### 2.2 Fichiers cités, contre `git diff --name-only 99147e6f9ddc47a0af13aec1eda70deb9bcc0b87..ffc8298a4ea033cd7558eb6fbd114040ce7f20cb` (23 fichiers)

| fichier cité | dans la plage |
|---|---|
| `REVIEW.md` | **hors plage** — cité comme référence (règle 17), pas comme lieu d'un défaut |
| `api/bon-public.js` | oui |
| `api/book-pay.js` | oui |
| `api/book-public.js` | oui |
| `api/book-webhook.js` | oui |
| `docs/kb/bons-cadeaux.md` | oui |
| `docs/kb/moteur-reservation.md` | oui |
| `docs/specs/spec-bons-cadeaux.md` | oui |
| `lib/bons-cadeaux/utilisation.js` | oui |
| `lib/booking-changes-dispatch.js` | oui |
| `lib/email-voyageur.js` | oui |
| `lib/founder-notify.js` | oui |
| `lib/moteur-creation.js` | oui |
| `lib/notif-hote-resa.js` | **hors plage** — cité comme source de `estDirecte` pour la correction proposée, pas comme lieu d'un défaut |
| `migrations/2026-12-02-bons-cadeaux-b1.sql` | oui |
| `pages/book.html` | oui |
| `tests/bons-cadeaux-aiguillage.test.js` | oui |
| `tests/bons-cadeaux-b1-sql.test.js` | oui |
| `tests/bons-cadeaux-verifier.test.js` | oui |
| `tests/book-page-carte.test.js` | oui |
| `tests/book-pay-carte.test.js` | oui |
| `tests/book-public-endpoint.test.js` | oui |
| `tests/confirmation-hote.test.js` | oui |
| `tests/dispatch-carte-cadeau.test.js` | oui |
| `tests/moteur-creation.test.js` | oui |

Aucun constat ne porte sur un fichier hors plage.

### 2.3 Le rapport, tel que rendu

> # Review 2 — lot B1 « cartes cadeaux », diff des correctifs seulement (lecture seule)
>
> - **Arbre lu** : `/home/claude/hotesmart-b1`
> - **Branche** : `bons-cadeaux-b1`
> - **SHA de tête lu** : `ffc8298a4ea033cd7558eb6fbd114040ce7f20cb` (`git rev-parse HEAD`)
> - **Plage** : `99147e6f9ddc47a0af13aec1eda70deb9bcc0b87..ffc8298a4ea033cd7558eb6fbd114040ce7f20cb` (un commit)
> - Arbre propre avant et après (`git status --short` vide).
>
> `git diff --name-only` de la plage :
>
> ```
> api/bon-public.js
> api/book-pay.js
> api/book-public.js
> api/book-webhook.js
> docs/kb/bons-cadeaux.md
> docs/kb/moteur-reservation.md
> docs/specs/spec-bons-cadeaux.md
> lib/bons-cadeaux/utilisation.js
> lib/booking-changes-dispatch.js
> lib/email-voyageur.js
> lib/founder-notify.js
> lib/moteur-creation.js
> migrations/2026-12-02-bons-cadeaux-b1.sql
> pages/book.html
> tests/bons-cadeaux-aiguillage.test.js
> tests/bons-cadeaux-b1-sql.test.js
> tests/bons-cadeaux-verifier.test.js
> tests/book-page-carte.test.js
> tests/book-pay-carte.test.js
> tests/book-public-endpoint.test.js
> tests/confirmation-hote.test.js
> tests/dispatch-carte-cadeau.test.js
> tests/moteur-creation.test.js
> ```
>
> Tous les constats portent sur des fichiers de cette liste. Mesures : les 9
> fichiers de tests touchés rendent 176/176 ; la suite complète rend
> **9799 tests, 9799 verts, 0 rouge** sur `ffc8298a`.
>
> **AUCUN CONSTAT DE SÉCURITÉ.**
>
> ---
>
> ## 1. ARGENT (bas) — une Session peut encore être rattachée à une tentative déjà réservée par la carte, et son paiement est ignoré en silence
>
> **`api/book-pay.js` l. 272-274** (ré-attache neuve, constat 7) et **l. 593-596**
> (rattachement final, inchangé) ; conséquence dans **`api/book-webhook.js`
> l. 258-261**.
>
> Les deux écritures de `checkout_session_id` ne vérifient pas que la tentative
> est encore celle pour laquelle la Session a été faite :
> - la ré-attache du constat 7 ne filtre que sur `checkout_session_id IS NULL` ;
> - le rattachement final ne filtre que sur `id`.
>
> Si une soumission concurrente passe entre-temps par le chemin « tout par
> carte » (`bon_debiter_tentative` → `paid` → création → `booked`), la Session
> est posée sur une tentative `booked`. Payée, son webhook retrouve la
> tentative, `transitionPermise('booked','paid')` est faux, et on sort sur un
> `console.log`. Argent encaissé deux fois, aucune alarme.
>
> Scénario (variante créée par la correction du constat 7) :
> 1. Tentative T, Session S1 ouverte (carte X, 80 €). Onglet 1 : le voyageur
>    soumet avec une autre carte. S1 est détachée, mais `expire(S1)` échoue
>    (erreur passagère), et la relecture dit `open`.
> 2. Pendant ce temps, l'onglet 2 soumet avec une carte Y qui couvre tout. Il lit
>    T sans Session, débite Y, crée la réservation : T `booked`.
> 3. L'onglet 1 ré-attache S1 à T (`is null` est vrai) et rend 409.
> 4. S1 est toujours ouverte dans le premier onglet. Le voyageur la paie : le
>    webhook l'ignore.
>
> Avant la correction, S1 restait détachée et son paiement sonnait en orphelin.
> La même chose arrive par le rattachement final de la l. 594 (une soumission
> partielle dont l'appel Stripe est en vol pendant qu'une soumission « tout par
> carte » aboutit). Ce cas existait avant la review 1, mais il reste ouvert
> après.
>
> Probabilité très faible : il faut deux soumissions concurrentes sur la même
> clé de vente, avec deux cartes, dont une couvre tout le séjour. Mais la
> conséquence est muette et monétaire. C'est exactement le « scénario B » du
> constat 1, par un autre déclencheur.
>
> Correction proposée :
> - l. 272-274 : ajouter `.eq('status', ETAT.EN_ATTENTE)` à la ré-attache ;
> - l. 593-596 : rendre l'écriture conditionnelle sur l'état écrit par CETTE
>   requête (`.eq('status', ETAT.EN_ATTENTE).is('checkout_session_id', null)
>   .eq('updated_at', ligne.updated_at)` + `.select('id')`). Si aucune ligne
>   n'est touchée, expirer la Session neuve et rendre 409.
> - défense en profondeur dans le webhook : un `checkout.session.completed` sur
>   une tentative `booked` ou `refunded` dont le `payment_intent` diffère de
>   `tentative.payment_intent_id` est un second encaissement. Il doit sonner au
>   lieu d'être ignoré.
>
> ## 2. CORRECTION (écran faux au voyageur) — la page dit « carte pas encore rendue, nous nous en occupons » pour une carte qui n'a jamais été débitée, et contredit l'e-mail
>
> **`api/book-public.js` l. 111-117** (avec `pages/book.html` l. 545 ;
> `lib/moteur-creation.js` l. 275-278, 287-295, 523-537 ;
> `migrations/2026-12-02-bons-cadeaux-b1.sql` l. 559-568)
>
> `carte_rendue = false` dès qu'une tentative `refunded` porte une part carte
> et qu'aucun mouvement `recredit` n'existe. Or deux `echecCertain` du chemin
> partiel arrivent AVANT la conversion de la tenue, donc sans utilisation :
> - `bien_non_configure` (l. 275-278) ;
> - `carte_cadeau`, quand la conversion est refusée (l. 287-295).
>
> Dans ces deux cas, `bon_recrediter` rend `aucune_utilisation` sans rien écrire
> (SQL l. 564-568). `rendreLaCarte` rend `null`, et on passe par la branche
> `remb.ok` :
> - l'**e-mail** dit « Votre carte cadeau a été recréditée du montant utilisé » ;
> - la **page de retour** dit « Le montant payé par carte cadeau ne vous a pas
>   encore été rendu : nous nous en occupons et revenons vers vous ».
>
> C'est faux : rien n'a été pris sur la carte. Personne ne s'en occupe : aucune
> alarme « carte » n'est partie. Et l'écran contredit l'e-mail. Avant la
> correction, la page disait « recréditée », ce qui était vrai en substance (la
> carte a tout son solde).
>
> Scénario : séjour de 240 €, carte de 80 €, la part bancaire de 160 € est
> payée. La conversion échoue (par exemple parce que la carte a été annulée
> entre-temps, son achat ayant été remboursé). On a donc `echecCertain('carte_cadeau')`,
> les 160 € sont remboursés, et la page dit au voyageur qu'on lui doit encore
> 80 €.
>
> Même texte, sans alarme, pour une tentative `booked` que l'hôte rembourse
> dans Stripe (`booked → refunded` est permis) quand l'annulation n'ouvre pas
> de re-crédit (hors délai de la politique, ou réservation non annulée). La page
> promet « nous nous en occupons », alors que rien n'est prévu.
>
> Correction proposée : dans `book-public`, lire `kind in ('utilisation',
> 'recredit')`. Alors `carte_rendue = false` seulement s'il existe une
> `utilisation` sans `recredit`. Sans utilisation, la carte n'a rien payé :
> garder « recréditée » ou dire « votre carte cadeau n'a pas été débitée ».
> Plus robuste : poser la même marque que l'e-mail (par exemple dans
> `last_error`, depuis la branche `remb.ok && carteNonRendue` d'`echecCertain`),
> et ne dire « nous nous en occupons » que si elle existe. Il faut alors
> corriger le test qui fige le défaut (voir § Tests).
>
> ## 3. MINEUR (nature argent, probabilité négligeable) — l'alarme `paiement_incoherent` passe par l'anti-spam global
>
> **`api/book-webhook.js` l. 278-281**
>
> `alerter('paiement_incoherent', hote.user_id, null, detail)` est appelé sans
> `cle` et sans logement. `reportIncident` applique donc l'anti-spam sur
> (type, `property_id` nul) pour TOUS les comptes : une seconde incohérence
> dans la fenêtre d'une heure, éventuellement élargie, chez n'importe quel
> hôte, est enregistrée sans être envoyée. C'est pourtant « argent encaissé,
> AUCUNE réservation » : la catégorie pour laquelle ce même fichier impose
> `alerterReveil` (commentaire l. 372-376).
>
> La tentative reste `pending` : `rattraperBloquees` ne la verra jamais. La
> ligne d'incident est la seule trace.
>
> Correction : passer la Session en clé (`alerter(..., detail, \`incoherent:${objet.id}\`)`),
> ou utiliser `alerterReveil`. `paiement_orphelin`, plus haut, a le même
> défaut, mais il existait avant le lot.
>
> ## 4. MINEUR — dispatcher : toute annulation OTA sonne « CARTE CADEAU NON RENDUE » sur une panne de lecture
>
> **`lib/booking-changes-dispatch.js` l. 478-487** (libellé :
> `lib/founder-notify.js` l. 121)
>
> La lecture de `booking_attempts` est faite pour TOUTE annulation
> (`estAnnulationVoyageur`), Airbnb et Booking compris, qui n'ont jamais de
> tentative. Sur une erreur PostgREST, le fondateur reçoit donc un SMS intitulé
> « CARTE CADEAU NON RENDUE — réservation annulée dans le délai, carte à
> recréditer à la main » pour une réservation Airbnb. Le libellé affirme deux
> choses fausses, le délai et la carte. L'anti-spam (par type et par logement)
> le borne à un SMS par logement et par heure.
>
> Correction : `if (!estDirecte(snapshot)) return` (`lib/notif-hote-resa.js`
> l. 150, déjà utilisé par le dispatcher l. 187) avant la lecture. Cela
> économise aussi une requête par annulation OTA. Ou bien un type ou un libellé
> propre au cas « tentative illisible, carte non examinée ».
>
> ## 5. MINEUR — « paiement_illisible » s'affiche « une autre réservation est en cours sur ces dates »
>
> **`api/book-pay.js` l. 235** ; `pages/book.html` l. 982-984
>
> La page cherche `r_paiement_illisible`, qui n'existe pas, et retombe sur
> `r_reessayez` : « Une autre réservation est en cours sur ces dates. Réessayez
> dans un instant. » La consigne (réessayer) est juste, la cause annoncée est
> fausse, dans les trois langues. `session_precedente` et `statut_modifie` ont
> déjà ce défaut, mais `paiement_illisible` est neuf. Correction : une clé
> `r_paiement_illisible` (« Le paiement n'a pas pu être vérifié. Réessayez dans
> un instant. ») en fr, es et en.
>
> ## 6. MINEUR (doc) — la KB se contredit
>
> **`docs/kb/moteur-reservation.md` l. 780-784** : la puce neuve dit « un
> e-mail de remboursement ne dit « carte recréditée » que si elle l'a été » ;
> la puce juste en dessous, gardée, dit « le remboursement dit la carte
> recréditée ». Retirer la fin de la seconde.
>
> ---
>
> ## Les 9 constats de la review 1
>
> 1. **Fermé** pour les deux scénarios décrits :
>    - retrieve en panne : 409, rien n'est écrit (test 429) ;
>    - Session illisible en 404 : détachée par `champs` (sous verrou), et un
>      échec de création ne laisse rien de rattaché ;
>    - la course sur le webhook `expired` d'avant le lot est fermée aussi par
>      le détachement dans `champs`.
>
>    Le webhook refuse une Session incohérente (`paiement_incoherent`). Il ne
>    bloque **pas** un paiement légitime :
>    - aucune remise ni taxe automatique n'est demandée à la création
>      (pas d'`allow_promotion_codes`, pas d'`automatic_tax`) ;
>    - une Session d'avant le lot (sans `metadata.gift_card_cents`) sur une
>      tentative à `gift_card_cents = 0` (colonne `not null default 0`) passe,
>      et un test le prouve ;
>    - montants entiers, même unité des deux côtés ;
>    - Adaptive Pricing : pour les Sessions créées depuis le 30 mars 2025,
>      `currency` et `amount_total` restent dans la devise de l'intégration, et
>      la devise du client va dans `presentment_details`
>      ([changelog basil](https://docs.stripe.com/changelog/basil/2025-03-31/add_presentment_details),
>      [changelog clover](https://docs.stripe.com/changelog/clover/2025-09-30/remove-checkout-session-currency-conversion-field)).
>
>    **Reste ouvert** : la variante par course du constat 1 ci-dessus.
> 2. **Fermé.**
>    - `partPayable` est identique dans la page et dans le module (le test
>      compare les deux règles).
>    - Le second `bon_tenir` lève la première tenue de la même tentative avant
>      d'insérer, et l'index unique tient (SQL l. 285-288). La part rendue vaut
>      `payable`, puisque `payable < part ≤ disponible`, même avec une tenue
>      concurrente : l'autre tenue a été calculée alors que la nôtre était
>      posée.
>    - La métadonnée, `gift_card_cents` et `amount_total` restent cohérents
>      pour le webhook.
>    - Seul résidu : si le second appel échouait, la première tenue resterait
>      active jusqu'à son échéance + 1 h. Il faudrait que l'état de la carte
>      change entre deux appels distants de quelques millisecondes ; ce n'est
>      pas un constat.
> 3. **Fermé pour l'e-mail et l'alarme**, dans les trois langues, et pour la
>    page dans le cas décrit (re-crédit en panne, carte annulée). **Mais la
>    correction de la page crée le faux négatif du constat 2 ci-dessus.**
> 4. **Fermé.** `sonner` est définie avant la lecture et sonne au seuil 1 avant
>    de lever. Le test vérifie maintenant le seuil. Voir le constat 4
>    ci-dessus pour le libellé.
> 5. **Fermé.**
>    - `bon_tenu` n'est levé que si le solde est positif ; `\bbon_tenu\b` ne
>      capte pas `bon_tenu_ailleurs`.
>    - La page le dit en fr, es et en, et retire la carte.
>    - Le test SQL passe pour la bonne raison : la carte a 150 € de solde et
>      elle est tenue ailleurs.
> 6. **Fermé.** Une Session abandonnée renouvelle la tenue, donc la clé Stripe
>    change. Je l'ai vérifié sur la séquence X → aucun code → X : trois clés
>    distinctes. Le chemin « Session détachée, création en 502, puis nouveau
>    code » ne rejoue pas non plus une ancienne clé.
> 7. **Fermé pour le scénario décrit** : Session `complete` ré-attachée, et
>    « déjà payé ». Une fenêtre résiduelle existe, sans défaut créé : un webhook
>    `completed` arrivé entre le détachement et la ré-attache sonne encore en
>    orphelin. Mais la ré-attache sans condition de statut crée la variante
>    muette du constat 1 ci-dessus.
> 8. **Fermé.**
>    - La Session n'est rendue que pour la même carte et la même part.
>    - Pas de boucle : après `carte_modifiee`, la page adopte la part réelle
>      (`carte.solde_cents = carte_cents`), et `partPayable` de cette valeur
>      la rend telle quelle.
>    - Seul coût : un aller-retour de plus quand la page est rechargée pendant
>      qu'une tenue étrangère subsiste.
> 9. **Fermé.**
>    - `currency` est bien dans `CHAMPS_CARTE`.
>    - La devise est passée par `book-pay` et par `bon-public` (porte moteur).
>    - Refus `code_invalide`, sans oracle.
>    - `bon_tenir` ne compare pas la devise, mais il n'est appelé qu'après
>      `U.verifier` avec la devise.
>
> ## Autres pistes vérifiées, sans constat
>
> - **Une Session illisible ne bloque pas le voyageur sans issue.** La tenue
>   expire au plus tard en 35 min, puis le bloc est sauté. Une Session d'un
>   autre compte ou d'un autre mode rend 404 / `resource_missing`, et elle est
>   recréée.
> - **La boucle `session_precedente` (expire en échec, Session ouverte) n'est
>   pas sans fin.** Elle cesse à l'expiration naturelle de la Session, qui est
>   alors relue `expired`.
> - **Une Session payée (`complete`) n'est jamais recréée**, et aucune tenue
>   n'est touchée avant de rendre « déjà payé ».
> - **Le renouvellement de la tenue (`sessionAbandonnee`) n'ouvre pas de
>   capacité nouvelle d'accaparement.** Le renouvellement « tenue trop
>   entamée » existait déjà.
> - **Les e-mails sont justes dans les trois langues.**
>   - `introRembCarte` ne parle de carte bancaire que si elle a payé.
>   - `lignesMontant` omet la ligne bancaire d'un séjour payé tout par carte.
>   - Plus aucune référence à l'ancienne clé `intro_remb_carte`.
> - **Sécurité.**
>   - La lecture neuve du journal est faite sur une tentative déjà confrontée
>     au lien, et ne sort qu'un booléen.
>   - Le contrôle d'incohérence est placé après la garde de cloisonnement entre
>     comptes.
>   - `carte_en_cours` n'est rendu qu'à un porteur dont le code a passé
>     `verifier`.
>
> ## Tests
>
> - **`tests/book-public-endpoint.test.js` l. 377.** Le test « carte rendue
>   vient du JOURNAL » attend `carte_rendue: false` pour une tentative sans
>   aucun mouvement, donc sans `utilisation`. Il **fige le constat 2**
>   (REVIEW.md règle 17). Sa fixture doit porter une `utilisation`, et il faut
>   un cas « sans utilisation → pas dit non rendue ».
> - **`tests/moteur-creation.test.js`.** Aucun test ne fait passer
>   `echecCertain` AVANT la conversion avec une carte (`bien_non_configure`
>   partiel, conversion refusée). C'est le trou qui laisse passer le constat 2.
> - **`tests/book-pay-carte.test.js`.**
>   - Les tests des constats 1, 2, 6, 7 et 8 passent pour la bonne raison :
>     chacun rougit contre le code d'avant (je l'ai vérifié à la lecture des
>     assertions).
>   - Le `FauxStripe` ignore toujours la clé d'idempotence, mais le test du
>     constat 6 vérifie la bonne propriété : la clé change.
>   - Aucun test de concurrence, ce qui est attendu. Le constat 1 ne peut pas
>     se voir ici.
> - **`tests/bons-cadeaux-aiguillage.test.js`.** Bon : un cas positif prouve
>   qu'une Session cohérente, et une Session d'avant le lot, passent en `paid`.
> - **`tests/dispatch-carte-cadeau.test.js`.** Bon : seuil 1 et détail
>   vérifiés.
> - **`tests/confirmation-hote.test.js`.** Bon : rendu réel en fr, es et en,
>   avec `carte_rendue: false`.

### 2.4 Sort des constats — commit `cbd2dc5cf6838ba0e616c1abd460e4b9b8d7c60e`

Les 6 constats corrigés (10 mutations, 10 tuées). Détail : spec §16.10 bis, tableau « Review 2 ». Relus par la review 3.

## 3. Review 3 — le diff des correctifs de la review 2 (la dernière)

### 3.1 Le brief, tel qu'envoyé

> Tu fais la REVIEW 3 — la DERNIÈRE — d'un lot, en LECTURE SEULE, LIMITÉE AU DIFF DES CORRECTIFS de la review 2. Tu ne modifies, ne commites et ne pousses RIEN. Réponds en français.
>
> ## L'arbre, la branche, la plage — et ne sors pas de cet arbre
> - Worktree (chemin absolu) : /home/claude/hotesmart-b1
> - Branche : bons-cadeaux-b1
> - Plage exacte : ffc8298a4ea033cd7558eb6fbd114040ce7f20cb..cbd2dc5cf6838ba0e616c1abd460e4b9b8d7c60e (un seul commit : les corrections de la review 2)
> - Toutes tes commandes : `git -C /home/claude/hotesmart-b1 ...` ou des chemins absolus sous /home/claude/hotesmart-b1. N'ouvre aucun autre clone ni worktree.
> - En tête du rapport : arbre, SHA de tête lu (`git -C /home/claude/hotesmart-b1 rev-parse HEAD` doit rendre cbd2dc5cf6838ba0e616c1abd460e4b9b8d7c60e), et `git diff --name-only` de la plage. Chaque constat porte sur un fichier de cette liste.
>
> ## Contexte
> HôteSmart, lot B1 des cartes cadeaux (payer tout ou partie d'un séjour avec une carte cadeau sur la page de réservation directe ; Stripe Checkout sur le compte de l'hôte ; Supabase clé service). Rapports précédents : /home/claude/reviews-hors-arbre/review-b1-1.md et review-b1-2.md (lis le 2 d'abord). Tableau des corrections : docs/specs/spec-bons-cadeaux.md §16.10 bis.
>
> ## Ce que je te demande
> 1. Les six constats de la review 2 sont-ils fermés ? Rejoue chaque scénario contre le nouveau code.
> 2. Ces correctifs ont-ils créé un défaut ? En priorité :
>    - api/book-pay.js : le rattachement conditionnel de la Session neuve (filtres status/checkout_session_id/gift_card_cents/amount_cents, relecture, expiration de la Session neuve et 409) — peut-il refuser un paiement LÉGITIME (un seul onglet, cas normal ; carte ou sans carte ; Session rejouée par Stripe pour la même clé) ou laisser une Session payable sans tentative ? la ré-attache conditionnelle après un échec d'expiration ;
>    - api/book-webhook.js : l'alarme « second paiement » sur une transition interdite — peut-elle sonner à tort (rejeux Stripe, `checkout.session.async_payment_succeeded`, tentative `expired` puis payée, `charge.*`) ?
>    - api/book-public.js : la règle « utilisation sans re-crédit » ;
>    - lib/booking-changes-dispatch.js : le filtre « réservation directe » (require paresseux de lib/notif-hote-resa.js — peut-il casser le chargement du dispatcher ou de ses tests ?) ;
>    - pages/book.html : la nouvelle clé de traduction (syntaxe des trois blocs de langue).
> 3. Les tests ajoutés passent-ils pour la bonne raison ?
>
> ## Format
> Écris le rapport dans /home/claude/reviews-hors-arbre/review-b1-3.md (seul fichier que tu peux écrire) ET rends-le : en tête arbre/SHA/fichiers ; constats numérotés du plus grave au moins grave avec fichier:ligne, gravité (SÉCURITÉ / ARGENT / CORRECTION / MINEUR), scénario concret, correction proposée ; dis explicitement s'il n'y a aucun constat de sécurité ; pour chacun des 6 constats de la review 2 : « fermé » ou « pas fermé, parce que… ». Pas de durcissement optionnel déguisé en défaut.

### 3.2 Fichiers cités, contre `git diff --name-only ffc8298a4ea033cd7558eb6fbd114040ce7f20cb..cbd2dc5cf6838ba0e616c1abd460e4b9b8d7c60e` (12 fichiers)

| fichier cité | dans la plage |
|---|---|
| `REVIEW.md` | **hors plage** — cité comme référence (règles 17 et 19), pas comme lieu d'un défaut |
| `api/book-pay.js` | oui |
| `api/book-public.js` | oui |
| `api/book-webhook.js` | oui |
| `docs/kb/moteur-reservation.md` | oui |
| `docs/specs/spec-bons-cadeaux.md` | oui |
| `lib/booking-changes-dispatch.js` | oui |
| `pages/book.html` | oui |
| `scripts/i18n-check.js` | **hors plage** — cité comme mesure exécutée (« passe »), pas comme lieu d'un défaut |
| `tests/bons-cadeaux-aiguillage.test.js` | oui |
| `tests/book-page-carte.test.js` | oui |
| `tests/book-pay-carte.test.js` | oui |
| `tests/book-public-endpoint.test.js` | oui |
| `tests/dispatch-carte-cadeau.test.js` | oui |

Aucun constat ne porte sur un fichier hors plage.

### 3.3 Le rapport, tel que rendu

> # Review 3 (dernière) — lot B1 « cartes cadeaux », diff des correctifs de la review 2 (lecture seule)
>
> - **Arbre lu** : `/home/claude/hotesmart-b1`
> - **Branche** : `bons-cadeaux-b1`
> - **SHA de tête lu** : `cbd2dc5cf6838ba0e616c1abd460e4b9b8d7c60e` (`git rev-parse HEAD`)
> - **Plage** : `ffc8298a4ea033cd7558eb6fbd114040ce7f20cb..cbd2dc5cf6838ba0e616c1abd460e4b9b8d7c60e` (un commit)
> - Arbre propre avant et après (`git status --short` vide).
>
> `git diff --name-only` de la plage :
>
> ```
> api/book-pay.js
> api/book-public.js
> api/book-webhook.js
> docs/kb/moteur-reservation.md
> docs/specs/spec-bons-cadeaux.md
> lib/booking-changes-dispatch.js
> pages/book.html
> tests/bons-cadeaux-aiguillage.test.js
> tests/book-page-carte.test.js
> tests/book-pay-carte.test.js
> tests/book-public-endpoint.test.js
> tests/dispatch-carte-cadeau.test.js
> ```
>
> Chaque constat porte sur un fichier de cette liste.
>
> Mesures :
> - les 5 fichiers de tests touchés, plus les 5 autres fichiers qui chargent le
>   dispatcher, rendent **197/197** ;
> - la suite complète rend **9806 tests, 9806 verts, 0 rouge** ;
> - `scripts/i18n-check.js` passe (1785 clés × 3).
>
> Un journal de tests temporaire a été écrit dans `/tmp`, hors de l'arbre, puis
> supprimé aussitôt.
>
> **AUCUN CONSTAT DE SÉCURITÉ.**
>
> ---
>
> ## 1. ARGENT (défaut certain sur l'alarme ; double encaissement possible mais très improbable) — l'alarme « SECOND paiement » ne peut jamais sonner, et une fenêtre permet encore de rattacher une Session à une tentative que la carte va payer
>
> ### a) L'alarme est du code mort — `api/book-webhook.js` l. 265-267
>
> Pour un événement `checkout.session.*`, la tentative est retrouvée **par**
> `checkout_session_id = objet.id` (l. 219-220, `parColonne` : `.eq` strict). La
> tentative lue a donc toujours `checkout_session_id === objet.id`. La condition
> `&& objet.id !== tentative.checkout_session_id` est donc **toujours fausse**, et
> `autrePaiement` aussi.
>
> Je l'ai vérifié en exécutant le vrai `traiter`, avec un faux Supabase qui
> applique le filtre de lecture comme PostgREST (script passé par stdin, aucun
> fichier écrit) :
> - **scénario exact de la review 2** : tentative `booked` payée par la carte
>   seule (`payment_intent_id` nul) et Session `cs_A` rattachée, puis
>   `completed` de `cs_A` → `transition ignoree booked -> paid`, **aucune
>   alerte** ;
> - **fixture du test** (tentative sans Session, `completed` de `cs_B`) → la
>   tentative est introuvable, et c'est `paiement_orphelin` qui sonne, comme
>   avant le correctif.
>
> Le test (`tests/bons-cadeaux-aiguillage.test.js` l. 247) passe parce que son
> faux client rend `etat.tentative` pour **toute** lecture de
> `booking_attempts`, sans regarder le filtre (l. 25). Ses cas 2 (l. 256) et 3
> (l. 260) mettent une tentative sans Session en face d'un événement de Session :
> cette situation n'existe pas en production. REVIEW.md, règles 17 et 19 : le
> test rougit contre le code d'avant, mais sur une situation impossible.
>
> Ce qui en découle :
> - la KB (`docs/kb/moteur-reservation.md`, puce neuve) dit que ce `completed`
>   sonne : c'est faux ;
> - la spec (§16.10 bis, ligne 1 du tableau) le dit aussi : c'est faux.
>
> ### b) La fenêtre qui reste ouverte — `api/book-pay.js` l. 606-612 (et l. 276-280)
>
> Les filtres du rattachement (en attente, sans Session, même part carte, même
> total) se comparent à un état **transitoire**. Une soumission C qui va payer
> tout par la carte passe par trois écritures successives :
> 1. elle écrit `champs` (l. 400-401) : `gift_card_cents: 0`,
>    `checkout_session_id: null`, `pending` (l. 383, 388) ;
> 2. elle pose les nuits (l. 424) et tient la carte (l. 432) ;
> 3. elle écrit sa part (`avecCarte`, l. 471-473, filtré sur le statut seul),
>    puis débite (l. 487-497 : `bon_debiter_tentative` ne regarde pas
>    `checkout_session_id`).
>
> Entre 1 et 3, la ligne ressemble trait pour trait à celle d'une soumission
> **sans carte**.
>
> Scénario :
> 1. Onglet A, sans code : il écrit la tentative, libère le verrou, puis attend
>    Stripe pour la Session `S_A` (plein tarif).
> 2. Onglet C, même voyageur et même séjour (même clé de vente), avec une carte
>    qui couvre tout. Il prend le verrou et écrit `champs`.
> 3. Le rattachement de A arrive pendant la fenêtre 1→3 de C. Tous les filtres
>    passent : `pending`, Session nulle, part `0 = 0`, même total. `S_A` est
>    rattachée, et A renvoie l'URL.
> 4. C écrit sa part, débite la carte, crée la réservation. T est `booked`, avec
>    `checkout_session_id = S_A` et `payment_intent_id` nul.
> 5. Le voyageur paie `S_A` dans l'onglet A. Le webhook retrouve T, `booked →
>    paid` est refusé, et l'alarme a) ne peut pas sonner. **Le séjour est payé
>    deux fois, et rien ne le signale.**
>
> La même fenêtre est atteignable par la ré-attache des l. 276-280, quand
> l'ancienne Session ne portait pas de carte.
>
> Le cas est beaucoup plus étroit qu'avant la correction :
> - deux onglets sur la même clé ;
> - A sans carte, C avec une carte qui couvre tout ;
> - l'écriture de A doit tomber dans une fenêtre de quelques allers-retours en
>   base ;
> - le voyageur doit payer après la confirmation de C.
>
> Mais l'issue reste muette et monétaire, et le filet prévu pour ce cas est
> inerte.
>
> ### Correction proposée
> - **`api/book-webhook.js` l. 267** : retirer `&& objet.id !== tentative.checkout_session_id`.
>   Le PaymentIntent suffit à distinguer les deux cas :
>   - un rejeu porte celui que le webhook a écrit au passage en `paid`
>     (l. 307, seul écrivain de `payment_intent_id`) ;
>   - un `completed` sur une tentative payée par la carte seule porte un PI,
>     alors que la tentative n'en a pas.
>
>   Corriger aussi le test :
>   - son faux client doit appliquer le filtre de lecture ;
>   - le cas « payée par la carte seule » doit avoir la Session **rattachée**
>     (`checkout_session_id: 'cs_B'`, `payment_intent_id: null`) ;
>   - le cas 2 (tentative sans Session) est à retirer : il est impossible.
> - **`api/book-pay.js` l. 471-473** : ajouter `.is('checkout_session_id', null)`
>   à l'écriture de la part carte. Si une Session a été rattachée pendant la
>   fenêtre, l'écriture échoue : la tenue est levée et la soumission « tout par
>   carte » s'arrête. Ensuite, la part vaut `montant` jusqu'au débit, et aucune
>   Session (part < `montant`) ne peut plus passer le filtre. Cette correction
>   ferme aussi la ré-attache. Variante équivalente, mais hors de la plage : la
>   même condition dans `bon_debiter_tentative`.
>
> ## 2. MINEUR — deux soumissions identiques avec une carte partielle : l'une expire la Session que l'autre va rendre
>
> **`api/book-pay.js` l. 615-634**
>
> Deux soumissions identiques A et B (même code, même part) ont la même clé
> Stripe : `cleStripe(id, partBanque, tenue, carte)`, la tenue n'étant pas
> renouvelée. Elles reçoivent donc la **même** Session `S`.
>
> Scénario :
> 1. B écrit `champs` (part 0) pendant que A attend Stripe.
> 2. Le rattachement de A tombe avant que B ait réécrit sa part. Le filtre
>    `gift_card_cents = p` échoue, et la relecture montre une Session nulle,
>    différente de `S`. A **expire `S`** et rend 409.
> 3. B obtient `S` en rejeu : Stripe rend la réponse mémorisée, encore `open`.
>    Il la rattache et envoie le voyageur sur une page Checkout **expirée**.
>
> Rien n'est encaissé à tort. Au retour, la Session est relue `expired`, la
> tenue est renouvelée et une Session neuve part. Avant ce diff, les deux
> rattachaient la même `S` sans dégât : ce défaut est **créé par la correction**.
>
> Correction proposée : n'expirer la Session neuve que si la relecture montre une
> **autre** Session rattachée, ou une tentative sortie de `pending`.
> - Si la tentative est encore `pending` sans Session, rendre 409 **sans
>   expirer**.
> - Cette requête ne donne l'URL de sa Session à personne. Seul un jumeau de
>   même clé la détient, et c'est lui qui la rattachera.
> - Une Session ainsi laissée sans rattachement n'a d'URL chez personne, et
>   elle expire d'elle-même.
>
> ---
>
> ## Les 6 constats de la review 2
>
> 1. **Pas fermé entièrement.**
>    - Les deux écritures sont désormais conditionnelles, et les scénarios
>      décrits sont fermés :
>      - la ré-attache refuse une tentative `booked` (test l. 494, qui rougit
>        contre le code d'avant) ;
>      - le rattachement final refuse une tentative avancée (test l. 475, qui
>        rougit aussi).
>    - Mais une fenêtre transitoire reste ouverte, et l'alarme de défense en
>      profondeur est du code mort. Voir le constat 1.
> 2. **Fermé pour le scénario décrit** (carte jamais débitée, échec avant la
>    conversion) :
>    - `carte_rendue` vaut `null` sans `utilisation`, et la page dit alors
>      « recréditée », ce qui est vrai en substance ;
>    - il vaut `false` seulement pour une utilisation sans re-crédit ;
>    - les deux chemins de débit écrivent bien une `utilisation` rattachée à la
>      tentative (SQL l. 424-430 et 514-519), et les index uniques bornent la
>      lecture à deux lignes.
>
>    Reste, sans être créé par ce diff, le cas cité en marge : l'hôte rembourse
>    dans Stripe un séjour réservé, payé en partie par carte, hors délai. La page
>    promet « nous nous en occupons » sans alarme. C'est une décision produit.
> 3. **Fermé.** L'alarme porte `incoherent:<Session>`, et `reportIncident`
>    filtre sur `detail @> {cle}` : une alarme par Session.
> 4. **Fermé.**
>    - Seule une source `Offline` passe. C'est le cas des réservations du
>      moteur : `source = ota_name` à la synchronisation, et le moteur est
>      réservé à Channex.
>    - Le `require` paresseux ne touche pas au chargement du dispatcher. Le même
>      module est déjà chargé ainsi l. 181.
>    - Un snapshot nul sort avant toute lecture.
>    - Les 6 fichiers qui chargent le dispatcher sont verts.
> 5. **Fermé.**
>    - La clé `r_paiement_illisible` est présente dans les trois blocs, avec une
>      syntaxe valide : la page se charge sous jsdom.
>    - Elle est trouvée par la recherche `raison` puis `error` (l. 985).
> 6. **Fermé** pour la contradiction signalée. Mais la puce neuve de la même KB
>    affirme une alarme qui ne sonne pas : voir le constat 1.
>
> ## Réponses aux questions du brief
>
> - **`book-pay`, onglet seul, cas normal.** Jamais de refus :
>   - sans carte, `ligne` porte une part 0 et le filtre vaut 0 ;
>   - avec une carte partielle, `ligne = avecCarte[0]` et le filtre vaut
>     `partCarte` ;
>   - le total vient de `champs` ;
>   - une Session rejouée par Stripe après une réponse perdue (502) est
>     rattachée normalement.
>
>   Seul le cas de deux onglets en parallèle avec une carte peut mal tourner
>   (constat 2). Aucune Session payable sans tentative n'est créée par le diff :
>   la branche 409 ne donne l'URL à personne, et le cas `rattachee === null`
>   (panne d'écriture) existait déjà et sonne en orphelin.
> - **Webhook.** L'alarme ne peut sonner ni à tort ni à raison (constat 1 a).
>   - `async_payment_succeeded` et `charge.*` n'atteignent pas la branche : ils
>     ne sont pas dans `CIBLE`, ou n'ont pas `cible === paid`.
>   - Une tentative `expired` puis payée ne se rencontre pas : la Session expire
>     avant la tenue.
>   - Une fois la correction 1 a) faite, un rejeu porte le PI enregistré et ne
>     sonne pas.
> - **Hors périmètre** (existait avant le lot, hors de la plage, à noter en
>   dette) : `checkout.session.completed` est pris pour `paid` sans lire
>   `payment_status`. Si l'hôte active un moyen de paiement différé (prélèvement
>   SEPA), la réservation serait créée avant l'encaissement, et
>   `async_payment_failed` n'est pas traité.
>
> ## Tests
>
> - **`tests/bons-cadeaux-aiguillage.test.js` l. 247.** Passe pour une **mauvaise
>   raison** (constat 1 a).
>   - Le cas 1 (rejeu) passe aussi contre un code sans aucune alarme.
>   - Les cas 2 et 3 reposent sur un faux client qui ignore le filtre de lecture.
>   - **l. 269** (clé) : bonne raison.
> - **`tests/book-pay-carte.test.js`.**
>   - **l. 475** et **l. 494** : bonne raison. Ils rougissent contre le
>     rattachement et la ré-attache inconditionnels. Le faux client applique
>     bien les filtres de l'`update`, `.is(null)` compris.
>   - **l. 485** : c'est une garde de non-régression de la branche neuve. Elle
>     passe aussi contre le code d'avant, ce qui est attendu pour ce genre de
>     test, et une mutation de la relecture la tue.
>   - Aucun test de concurrence. C'est attendu : les constats 1 b) et 2 ne
>     peuvent pas se voir dans ce faux client.
> - **`tests/book-public-endpoint.test.js` l. 377.** Bonne raison. La fixture
>   porte maintenant une `utilisation`, et le cas « jamais débitée → `null` » est
>   couvert. La règle 17 de la review 2 est levée.
> - **`tests/dispatch-carte-cadeau.test.js` l. 178.** Bonne raison : il utilise
>   le **vrai** `estDirecte`, et rougit sans le filtre.
> - **`tests/book-page-carte.test.js` l. 234.** Bonne raison : sans la clé, le
>   texte retombe sur « autre réservation ».

### 3.4 Sort des constats — commit `5283b63e6a520d86a898cd068778aa107743a29f`

Les 2 constats corrigés **sans nouvelle review** (3 mutations, 3 tuées). Détail : spec §16.10 bis, tableau « Review 3 ». Le constat hors périmètre (le webhook ne lit pas `payment_status`, préexistant) est noté au KB moteur §14.
