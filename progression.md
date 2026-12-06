<!-- PASSATION:DEBUT -->
# 🔁 Passation – My Org (MedRevise)
_Clôturée le 2026-12-03 à 20:47_

## 🎯 Objectif
Hub MyOrg (MealWeek + MedRevise), SPA Vite/React déployée sur Vercel au push sur main.
Session : /goal « transcription en direct fiable à 100 % » (aucun mot perdu, plus de relance manuelle, 6 pastilles d'état).

## ✅ Fait (vérifié)
- Livré et poussé : cd0ee6f (feat) + 7e9e95f (banc + compte rendu). Build vert, vitest 396/398 (2 échecs anciens : crayon, api emploi du temps).
- Moteur `src/medrevise/transcription/engine.js` : horloge Worker `pouls.js` (KeepAlive 4 s, chiens de garde, reconnexion 0-1-2-4-8-10 s + nouveau jeton), rejeu de l'audio du trou depuis l'enregistrement local, provisoires remplacés par le définitif, reprise micro auto / bouton « Reprendre » si partage arrêté.
- Audio local `audioLocal.js` (IndexedDB `medrevise-audio`, Opus 24 kb/s ≈ 11 Mo/h, purge 30 j), carte Réglages « Audio des transcriptions » (`EspaceAudio.jsx`).
- 6 pastilles (`chaine.js` calculerPastilles, `TranscriptPanel.jsx` EtatChaine), journal de chaîne dans « Exporter un diagnostic ».
- Banc Chrome (faux Deepgram fidèle) : coupures 5 s/30 s/2 min, jeton, erreur, micro, partage → 0 mot perdu ; avant : micro/partage = session en erreur. Vrai Deepgram 5 min + coupure 15 s : OK.
- Compte rendu : `docs/compte-rendu-transcription-fiable.md`.

## 🚧 En cours (point d'arrêt exact)
- Tests longs arrêtés à la demande de Yoann (« arrête avec tes tests de 3 h »).
- Modifications non commitées : aucune.

## ➡️ Prochaines étapes (dans l'ordre)
1. Attendre le retour de Yoann sur un vrai cours (pastilles, coupures, « Reprendre ») ; ne PAS relancer de bancs longs sans demande.
2. Si demandé : onglet caché 20 min, 2 h, interface tablette/téléphone (`scripts/tests-transcription-fiable/t-interface.mjs` prêt, jamais lancé).
3. Doute : silence 60 s donnait ≈ 90 mots « perdus » au 2e passage dans avant ET après → probablement le faux Deepgram, non prouvé.

## 🧭 Décisions prises (ne pas rediscuter)
- Rejeu par renvoi au flux WebSocket (pas de transcription serveur) – plus simple, même chemin pour les 3 sources.
- Seuils Qualité : vert ≥ 0,80, rouge < 0,65 (vrai Deepgram sur audio propre : 0,97-0,99).

## 📁 Fichiers clés
- `src/medrevise/transcription/{engine,audio,audioLocal,pouls,chaine}.js`, `TranscriptPanel.jsx`, `EspaceAudio.jsx`
- `scripts/tests-transcription-fiable/` (gen-audio, faux-deepgram-fidele, t-scenarios, t-interface, rapport, relais-jeton)

## 🛠️ Commandes utiles
- Build : `npx vite build` · Tests : `npx vitest run`
- Banc : preview `faux-deepgram-fidele` + `medrevise-banc-fiable`, puis `SCENARIOS=coupure30 node scripts/tests-transcription-fiable/t-scenarios.mjs` (audio de test dans $TMPDIR/banc-transcription-fiable, régénérable par gen-audio.mjs 120, ~40 min).
- Vrai Deepgram : preview `relais-jeton-deepgram` + `medrevise-banc-reel` (5308), BASE=http://localhost:5308 SCENARIOS=reel5 (coûte des crédits Deepgram).

## ⚠️ Pièges et préférences
- Yoann veut des réponses courtes et directes, pas de bancs de plusieurs heures.
- Ne pas éditer src/ pendant un banc (Vite recharge la page). Max 5 serveurs preview.
- `say` peut se bloquer pendant gen-audio : tuer, supprimer le wav, relancer.
- Français, commits conventionnels, jamais de force push ; ne jamais toucher MealWeek ni src/shared.
<!-- PASSATION:FIN -->

## Historique des clôtures
- 2026-12-06 – /goal export par matière « pour Claude » livré (Bibliothèque › … › Exporter…) : ZIP par cours (flashcards.pdf/.md, images, diapo original/annoté), bancs verts ordinateur / iPad / téléphone, test IA OK, MealWeek identique — docs/compte-rendu-export-matiere.md.
- 2026-12-03 20:47 – /cloture : transcription fiable livrée (cd0ee6f, 7e9e95f), vrai Deepgram 5 min OK ; suite = retour de Yoann sur un vrai cours.
- 2026-12-03 18:54 – /cloture : « Passer dans les J » depuis l'Apprentissage livré (b436fc2, 7ef1339), bancs verts 3 appareils ; suite = essai réel / prochain chantier de Yoann.
- 2026-12-01 – /cloture : suivi des diapos continu + défilement livrés et vérifiés (e2b68e5, 9558035) ; suite = essai réel par Yoann / prochain chantier.
- 2026-11-26 15:43 – /cloture : séances liées à l'agenda livrées (05645be, 405c0eb, poussés) ; suite = essais réels / prochain chantier de Yoann.
- 2026-11-26 – /goal séances liées à l'agenda : livré (05645be), bancs verts ordinateur / iPad / téléphone / 2 appareils, MealWeek identique ; « Transcrire le cours » → fenêtre non testé en navigateur (audio HS).
- 2026-11-26 00:05 – /cloture : dates de transcript livrées (6ce8107, 07ba376) ; suite = /goal séances liées à l'agenda.
- 2026-11-25 23:55 – /goal dates de transcript + heure/durée + filtre par date dans la Bibliothèque : livré, banc vert 3 appareils + 2 appareils + perf, MealWeek identique, commité (6ce8107).
- 2026-11-25 22:04 – section Exos livrée (00e35ac/71e9190) + glisser-déposer HTML/PDF dans la feuille (5c16650), bancs verts ; pas testé avec les vrais fichiers.
- 2026-11-25 – /goal suivi auto des diapos livré (100 % passages, 2,66 s), banc Chrome muet, poussé
- 2026-11-24 14:13 – /goal masques IA de flashcard image (prompt, collage/.json, recalage OCR, Valider/Annuler) + correctif libération moteur OCR ; tibia/fibula 40/40 ; bancs verts 3 appareils, MealWeek identique ; poussé (dd34607). Vrai iPhone/iPad non testé.
