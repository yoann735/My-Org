<!-- PASSATION:DEBUT -->
# 🔁 Passation – My Org (MedRevise)
_Clôturée le 2026-12-03 18:54_

## 🎯 Objectif
SPA Vite + React (hub + MealWeek + MedRevise), Vercel `my-org` au push sur `main`.
Dernier /goal (01/12) : Apprentissage — passer une Nouvelle dans les J en un geste. LIVRÉ, tous bancs verts, commité et poussé (b436fc2, 7ef1339). Aucun travail en cours.

## ✅ Fait (vérifié)
- (01/12) PASSER DANS LES J depuis l'Apprentissage : bouton calendrier (vignette Nouvelle à côté de l'étoile ; carte de série recto/verso, à droite), touche **J** en série, « Passer dans les J (N) » dans la barre de sélection (Nouvelles seulement, message « N cartes passées dans les J · M déjà dans les J, inchangées »), message 5 s « · Annuler » en haut, transparent aux touchers sauf « Annuler », pastille « J » en série. Code `src/medrevise/apprentissageLibre/passerDansLesJ.jsx` (+ SessionApprentissage.jsx, EcranApprentissage.jsx, fin de `src/styles/apprentissage-libre.css`). Fonction = `passerFlashcardEnRevision` (même que « Passer en révision » en séance) ; annulation = `lib/retourSeance.js` ; putBackup avant lot et annulation de lot. Banc ordi 54/54, iPad 48/48, téléphone 48/48 ; identique à une vraie séance ; MealWeek texte identique ×3 (pixel : iPad instable, l'« avant » varie seul). Compte rendu `docs/compte-rendu-apprentissage-passer-dans-les-j.md`.
- (26/11) Suivi des diapos continu + défilement (e2b68e5, 9558035). Séances liées à l'agenda (05645be). Dates de transcript (6ce8107). Exos (00e35ac/71e9190/5c16650).

## 🚧 En cours (point d'arrêt exact)
- Rien. Modifications non commitées : aucune (main = origin/main).

## ➡️ Prochaines étapes (dans l'ordre)
1. Attendre le retour de Yoann sur l'essai réel de « Passer dans les J » (Mac, iPad, iPhone) ; aucun /goal en attente → lui demander le prochain chantier.
2. Essais réels en attente : suivi continu des diapos (vrai Teams ; si souci « Exporter un diagnostic », journal `suiviDiapos`), séances liées (vrai agenda HELHa), dates de transcript, Exos.
3. Banc diapos avec le vrai PDF d'histologie (`PDF_HISTO=… node scripts/tests-suivi-diapos/t-suivi.mjs`) — attendre le PDF.
4. (En attente) masques IA iPad/Mac, PNG texte coloré iPhone, zoom molette SchemaEditor, CLI Vercel + migration 20261024.

## 🧭 Décisions prises (ne pas rediscuter)
- Passer dans les J : un seul code (pas de logique dupliquée, scheduler intact) ; l'Apprentissage reste indépendant des J sauf ce geste ; ×N, Su/Skip, ordre et sélection inchangés.
- Diapos : seuils SEUIL 0,50 · MARGE 0,03 · NON_RECONNU 0,50 ; STABLE_MS 1,5 s et OCR = méthode. Défilement : localStorage `medrevise.transcription.defilerDiapos` ('0' = coupée).
- Séances liées : lien porté par le tag Début ; Délier = `agenda: null`.

## 🛠️ Commandes utiles
- Build : `npm run build` · Vitest : `npx vitest run` (2 échecs préexistants : crayon ; api.test.js emploi du temps).
- Banc passer-J : `scripts/tests-passer-dans-les-j/tout.sh` (preview_start « faux-supabase » RELANCÉ avant chaque série, « medrevise-faux-cloud » :5300, « fa-local » :5310 ; MealWeek : « mealweek-avant-passer-j » :5339 — build de 9558035 dans un scratchpad, à recréer par git archive — et « mealweek-apres-passer-j » :5340).

## ⚠️ Pièges et préférences
- Bancs Chrome : headless et JAMAIS de son (--mute-audio) ; prévenir Yoann, grouper. Ne pas modifier src/ pendant un banc.
- Faux Supabase : garde les données d'une série → le relancer avant chaque série, sinon faux échecs.
- Bancs diapos : relancer « faux-deepgram-diapos » entre longues séries ; faux Teams = caméra animée par Worker.
- « sync auto » commite ET pousse tout seul. Lecteur HTML Exos : jamais allow-same-origin.
- Français, commits conventionnels, jamais de force push ; ne jamais toucher MealWeek ni src/shared.
<!-- PASSATION:FIN -->

## Historique des clôtures
- 2026-12-03 18:54 – /cloture : « Passer dans les J » depuis l'Apprentissage livré (b436fc2, 7ef1339), bancs verts 3 appareils ; suite = essai réel / prochain chantier de Yoann.
- 2026-12-01 – /cloture : suivi des diapos continu + défilement livrés et vérifiés (e2b68e5, 9558035) ; suite = essai réel par Yoann / prochain chantier.
- 2026-11-26 15:43 – /cloture : séances liées à l'agenda livrées (05645be, 405c0eb, poussés) ; suite = essais réels / prochain chantier de Yoann.
- 2026-11-26 – /goal séances liées à l'agenda : livré (05645be), bancs verts ordinateur / iPad / téléphone / 2 appareils, MealWeek identique ; « Transcrire le cours » → fenêtre non testé en navigateur (audio HS).
- 2026-11-26 00:05 – /cloture : dates de transcript livrées (6ce8107, 07ba376) ; suite = /goal séances liées à l'agenda.
- 2026-11-25 23:55 – /goal dates de transcript + heure/durée + filtre par date dans la Bibliothèque : livré, banc vert 3 appareils + 2 appareils + perf, MealWeek identique, commité (6ce8107).
- 2026-11-25 22:04 – section Exos livrée (00e35ac/71e9190) + glisser-déposer HTML/PDF dans la feuille (5c16650), bancs verts ; pas testé avec les vrais fichiers.
- 2026-11-25 – /goal suivi auto des diapos livré (100 % passages, 2,66 s), banc Chrome muet, poussé
- 2026-11-24 14:13 – /goal masques IA de flashcard image (prompt, collage/.json, recalage OCR, Valider/Annuler) + correctif libération moteur OCR ; tibia/fibula 40/40 ; bancs verts 3 appareils, MealWeek identique ; poussé (dd34607). Vrai iPhone/iPad non testé.
- 2026-11-22 – /goal PNG d'un dessin (×3, 3 fonds, partage iPhone, texte peint) + barre transcription → retour au cours ; correctif texte coloré iPhone (copie sans caméra) ; bancs verts Chrome + Safari ; poussé (7fdb0b6). Vrai iPhone non testé.
