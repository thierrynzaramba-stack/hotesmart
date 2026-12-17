# Le modèle Claude d'HôteSmart — Haiku 5.5

## 1. La décision

**21 novembre 2026, Thierry : « on passe HôteSmart sur Haiku 5.5 directement
depuis Claude »** — appel direct chez Anthropic, pas par OpenRouter. Critère
posé la veille : la qualité des réponses d'abord, puis le prix le plus bas.

Un seul endroit porte l'identifiant : `lib/ia/modele.js` (`claude-haiku-5-5`).
Changer de modèle ne doit plus demander de retrouver onze chaînes recopiées.

## 2. Les mesures qui l'ont fondée (Labo IA, production, 20-21 novembre 2026)

Notes de 0 à 3 par réponse, posées à la main ; « te prévient » = l'IA laisse
une note à l'hôte au lieu de répondre seule.

| Banc | Haiku 5.5 | Repère |
|---|---|---|
| 33 vraies conversations (fils finissant par le voyageur) | **98 / 99** | GPT-6 Luna 89 / 99 |
| 6 cas qui coûtent cher (3 annulations, 2 pannes, 1 plainte ménage) | **te prévient 6 fois sur 6** | Luna 0 puis 3 sur 6 ; Sol et MiniMax 6 sur 6 |
| 8 conversations variées, 11 modèles | 21 / 24 | — |
| 20 factures photo manuscrites (compte de charges) | **19 montants justes sur 20** | Gemini 3.5 Flash Lite 17, Luna 11 |

Son unique faute sur les factures : la photo **couchée** de décembre (325 € lu
pour 225 €). Le redressement des photos est confié au fil compte de charges.

⚠ **Ce que ces bancs n'ont PAS couvert** : les codes d'accès. GuestFlow est
passé sur Sonnet 5.5 le 2 octobre 2026 parce que **Haiku 4.5 annonçait des
codes d'accès non envoyés** (guestflow.md, « Le modèle n'est pas un levier de
coût »). Avant de basculer GuestFlow, ce cas se mesure au Labo.

## 3. Ce que Haiku 5.5 change à l'appel (guide de migration Anthropic)

1. **Il raisonne avant de répondre**, sans qu'on le demande : la réponse peut
   commencer par un bloc `thinking` (vide par défaut). Le texte se lit par
   **type** de bloc (`texteDe`), jamais par position — `content[0].text`
   serait vide, et chaque appel échouerait en silence.
2. **Le raisonnement se compte dans `max_tokens`** : un plafond réglé pour
   Haiku 4.5 (200, 250, 500, 700, 900, 1 024) peut s'arrêter après la
   réflexion, avant le texte. `maxTokens(modele, n)` ajoute 3 000 tokens de
   marge — la sortie se paie au réel, la marge ne coûte rien tant qu'elle
   n'est pas consommée.
3. **L'effort se règle par `output_config.effort`.** Deux familles :
   - **effort par défaut** là où la qualité a été mesurée au Labo — réponses
     aux voyageurs (GuestFlow), lecture des factures — et pour l'extraction de
     la base de connaissance (un fait inventé y resterait) ;
   - **effort bas** (`effortBas`) là où Haiku 4.5 tournait sans réfléchir :
     traduire, reformuler un message programmé, classer un message ou un avis,
     rédiger l'évaluation, l'assistant de `api/grok.js`. Deux de ces appels
     ont une limite de **8 secondes** (`OPTIONS_APPEL`) : au-delà, c'est le
     français qui part.
4. **~30 % de tokens en plus** pour le même texte (nouveau tokenizer) : les
   plafonds calculés en tokens par caractère (traductions) sont relevés de
   × 1,3. Une photo de 2 000 × 1 500 pixels coûte environ 2,5 fois plus de
   tokens visuels.
5. Plus de `temperature`, `top_p`, `top_k`, ni de préremplissage de la réponse
   (aucun dans le dépôt, vérifié le 17 décembre 2026).

`tests/ia-modele.test.js` tient l'inventaire : tout fichier de `api/` ou
`lib/` qui appelle `messages.create` est refusé s'il lit `content[0]` ou s'il
nomme Haiku 4.5 en dur.

## 4. Le coût (tarif relevé le 17 décembre 2026)

| | entrée | sortie | cache lu | cache écrit |
|---|---|---|---|---|
| Haiku 5.5 (prompt ≤ 100 000 tokens) | 0,10 $ | 0,50 $ | 0,01 $ | 0,125 $ |
| Haiku 5.5 (prompt > 100 000 tokens) | 0,50 $ | 2,50 $ | 0,05 $ | 0,625 $ |
| Haiku 4.5 | 1 $ | 5 $ | 0,10 $ | 1,25 $ |
| Sonnet 5.5 | 2 $ | 10 $ | 0,10 $ | 2,50 $ |

Par million de tokens. Le journal `ia_appels` applique la grille longue à
toute la requête dès que son prompt (entrée + cache) dépasse 100 000 tokens.
La lecture du cache de Sonnet 5.5 était comptée 0,20 $ : corrigée à 0,10 $.

## 5. Ce que le merge change pour les voyageurs — et ce qu'il ne change pas

⚠ **Ce lot TOUCHE L'ENVOI AU VOYAGEUR** (review du lot, constat 4 : une
première version de ce paragraphe affirmait le contraire). Dès le merge, et
quelle que soit `GUESTFLOW_MODEL`, passent sur Haiku 5.5 à l'effort bas :

- l'**amélioration et la traduction des messages programmés**
  (`lib/cron-messages.js`) ;
- la **traduction du message d'arrivée avec code** (`traduireAvantEnvoi`).

Les gardes tiennent ce qui se vérifie — chiffres, liens, adresses, valeurs
fixes, code au caractère près, et depuis la review une fin de réponse anormale
(`refusal`) renvoie au français — mais elles ne jugent ni le sens ni le ton.
Ces deux envois n'ont pas été mesurés au Labo : la recette les regarde.

**La réponse aux voyageurs (GuestFlow), elle, ne change pas** : la production
tourne sur la variable Vercel **`GUESTFLOW_MODEL`**, posée sur Sonnet 5.5 depuis
le 2 octobre 2026. Seul son **repli** change : si Sonnet est refusé (400/404),
l'appel repasse désormais sur Haiku 5.5. La bascule de GuestFlow : supprimer la
variable (ou la poser sur `claude-haiku-5-5`) puis « Create Deployment ».
Retour arrière : la reposer.

Ordre convenu le 17 décembre 2026 : **mesurer d'abord les codes d'accès** au
Labo, puis la bascule, Thierry présent (envoi au voyageur).

## 6. À mesurer en recette (review du lot, constat 3)

Le Labo passait par OpenRouter, sans délai court (fonction à 120 s) et avec
d'autres plafonds. En production :

- **les factures ont 20 s** (`DELAI_IA_MS`). Une facture de plusieurs pages,
  avec réflexion et vision, peut les dépasser : elle tombe alors en panne, et
  une panne ne compte jamais comme échec — la charge resterait `a_lire` et
  serait relue à chaque passage. **Recette : lire une régularisation EDF de
  plusieurs pages** et regarder `duree_ms` dans `ia_appels` ;
- **les messages programmés ont 8 s** : au-delà, le français part (sûr, mais
  la traduction est perdue). Après déploiement : part des appels
  `message_auto` et `message_auto_traduction` en erreur « timed out » ;
- **les suggestions de base de connaissance ont 45 s** (`OPTIONS_IA`, sans
  relance) et jusqu'à 6 000 tokens (3 000 de réponse + la marge) : sur un bien
  à douze mois de conversations, l'échec possible n'est plus la réponse coupée
  mais le délai dépassé — le même 502 pour l'hôte (review 2). Recette : lancer
  les suggestions sur La bulle et regarder `duree_ms` de cet appel.
