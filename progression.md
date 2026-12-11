<!-- PASSATION:DEBUT -->
# 🔁 Passation – MyOrg (MedRevise)
_Clôturée le 2026-12-11 à 12:05_

## 🎯 Objectif
Hub Vite/React (MealWeek + MedRevise), Vercel auto-deploy au push sur `main`.
Session : /goal ÉTAT DES LIEUX (lecture seule) du plan transcription / export / chrono + qualité réelle des transcriptions par matière.

## ✅ Fait (vérifié)
- `docs/etat-des-lieux-transcription-2026-12.md` rédigé (3 parties), commité seul (6fdce34) et poussé ; git status propre.
- Livré : export par matière, suivi auto des diapos + défilement, bug du texte qui disparaît (69192ca). Partiel : transcription fiable (tests longs non faits). Pas commencé : « 2a » (modèle par matière, mots prioritaires qui suivent la diapo, Mistral, `docs/banc-transcription.md`) et chrono travail/pause.
- Modèle actuel : `model=nova-3&language=fr` (`src/medrevise/transcription/engine.js:65`) pour tout ; ≤ 50 keyterms calculés au début sur tout le PDF (`keyterms.js#proposerTermesDetail`), fixes ensuite.
- Crédits (POST /api/deepgram-credits) : ≈ 145,95 $ / ≈ 507 h — estimation (200 $ − usage), pas le solde réel.
- Anatomie : erreurs de VOCABULAIRE (pas bruit ni débit) : soléaire→« solaire » ×44 même avec keyterm, patella→« patela » ×41 ; 30 mots listés dans le rapport.
- Nova-3 Medical gère le français seulement en `language=multi` (doc Deepgram).

## 🚧 En cours (point d'arrêt exact)
- Rien en cours. Modifications non commitées : aucune.
- Non vérifiable : MISTRAL_API_KEY sur Vercel (connecteur Vercel : projet `my-org` introuvable, 404 ; pas de CLI) ; confiance Deepgram (jamais stockée : segments sans confiance, journal `chaine.js` en mémoire seulement).
- Ancien point resté ouvert : retour de Yoann sur la page 10 après réimport de `~/Downloads/trhrhrth.json` (annotations complètes, 1387113 pas revu à l'écran) ; correction des 13 textes « 3 3 Muscles de la jambe » (`~/Downloads/annotations (13).json`, transcript à redemander) non faite.

## ➡️ Prochaines étapes (dans l'ordre)
1. Attendre le feu vert de Yoann sur le prochain chantier (modèle médical + rattrapage Mistral) — le rapport est la base.
2. Bug prioritaire constaté : 3 arrêts silencieux du direct (Biochimie 08/12 09:00, Tissus cartilagineux 08/12 13:48, TD bio 09/12 14:37) : audio de voix enregistré mais retranscription « aucune parole détectée » sur chaque morceau de 5 min (≈ 2 h 50 sans texte). À reproduire (audio local purgé après 30 j, vers le 07/01/2027).
3. Extraits banc (10 min) : anatomie 08/12 11:58 (Muscles du pied), chimie 09/12 11:37 (Biochimie 2 3), histologie 08/12 15:16 (Tissus osseux).

## 🧭 Décisions prises (ne pas rediscuter)
- Pas de rejeu payant de l'audio pour mesurer la confiance (~3 $) – état des lieux sans dépense ni écriture.

## 📁 Fichiers clés
- `docs/etat-des-lieux-transcription-2026-12.md` (rapport) ; `src/medrevise/transcription/` (engine.js, keyterms.js, chaine.js, audioLocal.js, retranscription.js) ; `api/deepgram-credits.js`.

## 🛠️ Commandes utiles
- `npm run build` · `npx vitest run tests` (2 échecs anciens connus : crayon, emploi-du-temps api)
- Lire les données sans l'app : copier `~/Library/Application Support/Aside/Default/IndexedDB/https_my-org-blue.vercel.app_0.indexeddb.{leveldb,blob}` hors du dépôt, lire avec `ccl_chromium_reader` (venv Python ; stubber le module `zstd`) ; dédoublonner par id (versions LevelDB). Audio : paquets Opus 16 kHz bruts → `libopus` (brew `opus`) + `opuslib`.

## ⚠️ Pièges et préférences
- Réponses courtes en français ; jamais toucher MealWeek ni `src/shared/` ; commits conventionnels + push autonome, jamais force push.
- Ne pas ouvrir l'app réelle (Aside / URL de prod) pour lire les données ; secrets : présence seulement. Aucun son pendant les tests.
- Vitest : simuler pdfShared.js (vi.mock). Vercel MCP : projet non visible.
<!-- PASSATION:FIN -->

## Historique des clôtures
- 2026-12-11 12:05 – /cloture : état des lieux transcription (6fdce34, lecture seule) ; suite = feu vert Yoann pour le chantier modèle médical + Mistral, bug des arrêts silencieux.
- 2026-12-11 11:34 – /cloture : import/export d'annotations complètes (3526bf4→1387113), fidélité vérifiée sur la référence ; suite = retour de Yoann + correction textes « Muscles de la jambe ».
- 2026-12-10 18:24 – /cloture : retranscription (onglet À retranscrire, fix 1011 Deepgram 0d05643) + exports sans annotations (2df3ff8, 104b7b2) ; suite = retour de Yoann.
- 2026-12-06 – /goal export par matière « pour Claude » livré (Bibliothèque › … › Exporter…) : ZIP par cours (flashcards.pdf/.md, images, diapo original/annoté), bancs verts ordinateur / iPad / téléphone, test IA OK, MealWeek identique — docs/compte-rendu-export-matiere.md.
- 2026-12-03 20:47 – /cloture : transcription fiable livrée (cd0ee6f, 7e9e95f), vrai Deepgram 5 min OK ; suite = retour de Yoann sur un vrai cours.
- 2026-12-03 18:54 – /cloture : « Passer dans les J » depuis l'Apprentissage livré (b436fc2, 7ef1339), bancs verts 3 appareils ; suite = essai réel / prochain chantier de Yoann.
- 2026-12-01 – /cloture : suivi des diapos continu + défilement livrés et vérifiés (e2b68e5, 9558035) ; suite = essai réel par Yoann / prochain chantier.
- 2026-11-26 15:43 – /cloture : séances liées à l'agenda livrées (05645be, 405c0eb, poussés) ; suite = essais réels / prochain chantier de Yoann.
- 2026-11-26 – /goal séances liées à l'agenda : livré (05645be), bancs verts ordinateur / iPad / téléphone / 2 appareils, MealWeek identique ; « Transcrire le cours » → fenêtre non testé en navigateur (audio HS).
- 2026-11-26 00:05 – /cloture : dates de transcript livrées (6ce8107, 07ba376) ; suite = /goal séances liées à l'agenda.
