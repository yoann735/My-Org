<!-- PASSATION:DEBUT -->
# 🔁 Passation – My Org (MedRevise)
_Mise à jour le 2026-12-01 (/cloture)_

## 🎯 Objectif
SPA Vite + React (hub + MealWeek + MedRevise), Vercel `my-org` au push sur `main`.
Dernier /goal (26-27/11) : suivi des diapos continu (onglet caché / autre cours / fenêtre réduite) + option « Faire défiler jusqu'à la diapo détectée » — LIVRÉ, tous bancs verts, commité et poussé (e2b68e5, 9558035). Aucun travail en cours, arbre git propre.

## ✅ Fait (vérifié)
- (01/12) APPRENTISSAGE — PASSER UNE NOUVELLE DANS LES J : bouton (vignette, carte de série recto/verso, touche J), « Passer dans les J (N) » sur une sélection (Nouvelles seulement, message le dit), message 5 s « · Annuler ». Même fonction que « Passer en révision » en séance (passerFlashcardEnRevision) ; annulation = retourSeance.js ; putBackup avant un lot. Banc `scripts/tests-passer-dans-les-j/tout.sh` (relancer faux-supabase avant) : ordi 54/54, iPad 48/48, téléphone 48/48 ; MealWeek identique. Commit b436fc2. Compte rendu `docs/compte-rendu-apprentissage-passer-dans-les-j.md`.
- (26/11 soir) SUIVI DES DIAPOS CONTINU + DÉFILEMENT : cause = attente OCR sans limite → boucle bloquée en « analyse », indication fausse (preuve par panne injectée : avant 0/4, après 4/4). Correction : images lues dans le Worker (MediaStreamTrackProcessor), OCR borné 8 s, chien de garde 10 s, indication « Diapo N · auto · vérifiée il y a X s » / orange + raison, journal dans « Exporter un diagnostic ». Option « Faire défiler jusqu'à la diapo détectée » (défaut on, `transcription/diapos/defilement.js`, PdfReader `allerALaPage(n,{doux})`). 20 min : onglet 9/9, ailleurs 9/9, réduite 10/10, alterne 11/11 ; série de nuit (code final) : 38/39 délais ≤ 2,5 s, 1 à 3,6 s (lecture du texte, méthode) ; les délais > 3 s de la veille venaient de la fausse caméra du banc (setInterval ralenti onglet caché → horloge Worker dans faux-teams.html) ; tous les bancs rejoués verts (précision 29/29, non-régression, défilement ordi/tablette/téléphone, panne OCR, partage). Compte rendu `docs/compte-rendu-suivi-diapos-continu-et-defilement.md`.
- (26/11) SÉANCES LIÉES À L'AGENDA : lien = champ `agenda` AJOUTÉ au tag Début existant (`page_tag`, synchro existante, aucune migration) ; clé UID iCal + début, copie titre/date/heures/salle ; fenêtre « Lier à un cours de l'agenda » après un Début (menu ou Transcrire), créneau proposé (en cours même matière → plus proche même matière même jour → en cours), « Passer » ; menu du tag : Lier / Changer / Délier ; mention « 17 nov. · Histologie » ; agenda : « p. 157–192 · doc », copie « cours retiré de l'agenda », « horaire modifié » ; « Ouvrir le cours » → page de début (choix si plusieurs). Code `lib/seancesAgenda.js`, `components/LienAgenda.jsx`, `styles/seances-agenda.css`. Banc `scripts/tests-seances-agenda/tout.sh` (relancer faux-supabase avant) + 9 tests Vitest ; série finale 160/161 (seul écart : capture MealWeek téléphone instable, identique en relance ×2). Commit 05645be. Compte rendu `docs/compte-rendu-seances-liees-agenda.md`.
- (25/11 soir) Bibliothèque : bouton calendrier par matière (localStorage `medrevise.biblio.datesTranscript`), une ligne de pastilles « 17 nov. » par cours, « +N » déplier/replier, heure et durée (« 10h00 · 50 min ») sur la pastille filtrée et en mode déplié, filtre par jour (rappel « 17 nov. ✕ », combiné à la recherche). Calcul unique mémorisé `src/medrevise/lib/datesTranscript.js` (jour Europe/Brussels, reprises gérées), relecture par id (`storage.js` : ids dans l'événement d'écriture ; `synchroIsolee.js` : événement après réception). Bouton éteint = arbre identique à avant. Banc `scripts/tests-filtre-dates-transcript/tout.sh` vert (161 vérifications) + MealWeek identique. Compte rendu `docs/compte-rendu-filtre-dates-transcript.md` (règle, mesures, captures). Commit 6ce8107.
- Section Exos livrée (00e35ac/71e9190) + glisser-déposer HTML/PDF dans la feuille (5c16650), bancs verts.
- (24/11) suivi automatique des diapos livré (docs/compte-rendu-suivi-auto-diapos.md).

## ➡️ Prochaines étapes
- Essayer en vrai « Passer dans les J » depuis l’Apprentissage (Mac, iPad, iPhone) — attendre le retour de Yoann.
0. Essayer en vrai le suivi continu des diapos (vrai Teams dans Chrome, changer d'onglet/de cours, réduire la fenêtre, option de défilement) — attendre le retour de Yoann ; en cas de souci, lui demander « Exporter un diagnostic » (journal `suiviDiapos`).
1. Essayer en vrai les séances liées (Mac/iPad, vrai agenda HELHa) ; « Transcrire le cours » → fenêtre non testée en navigateur (audio du Chrome de test HS) — attendre le retour de Yoann.
2. Aucun /goal en attente : demander à Yoann le prochain chantier.
3. Essayer en vrai (Mac, iPad) les dates de transcript de la Bibliothèque sur les vraies matières ; attendre le retour de Yoann avant toute modification.
4. Essayer la section Exos en vrai (vrais fichiers d'exos HTML, glisser-déposer depuis le Finder) sur Mac, iPad, iPhone ; attendre le retour de Yoann.
5. Essai réel Teams + banc diapos avec le vrai PDF d'histologie (`PDF_HISTO=~/Downloads/… node scripts/tests-suivi-diapos/t-suivi.mjs`) — attendre le PDF.
6. (En attente) masques IA iPad/Mac, PNG texte coloré iPhone, zoom molette SchemaEditor, CLI Vercel + migration 20261024.

## 🧭 Décisions prises (ne pas rediscuter)
- Dates de transcript : jour = Europe/Brussels ; heure = 1er mot du jour ; durée = somme par session du 1er au dernier mot du jour ; heure+durée seulement sur la pastille filtrée / ligne dépliée / infobulle (la ligne repliée reste des dates) ; filtre non retenu au rechargement ; téléphone sans Bibliothèque = rien à faire.
- Exos : annotations d'un fichier dans l'espace `exo:<id du fichier>` ; fichier retiré/remplacé gardé dans `fichiersRetires` ; boîte → flashcard seulement si la notion a un cours.
- Séances liées : lien porté par le tag Début (une séance = un créneau, un créneau = plusieurs séances) ; Délier = `agenda: null` ; téléphone = affichage seul (pas de lecteur) ; fenêtre non ouverte si l'emploi du temps n'est pas configuré.
- Diapos : un seul moteur ; seuils SEUIL 0,50 · MARGE 0,03 · NON_RECONNU 0,50 ; STABLE_MS 1,5 s et OCR font partie de la méthode (ne pas toucher). Délai > 3 s seulement quand l'OCR départage (≈ 1,4 s). Défilement : option on par défaut, localStorage `medrevise.transcription.defilerDiapos` ('0' = coupée).

## ⚠️ Pièges et préférences
- Bancs diapos : relancer « faux-deepgram-diapos » entre deux longues séries (il ne garde que 20 000 mots) ; t-suivi.mjs coupe l'option de défilement (vérifie « comme avant ») ; faux Teams : caméra animée par un Worker (sinon figée onglet caché → faux délais).
- Bancs Chrome : ils ouvrent des fenêtres qui gênent Yoann pendant qu'il révise → bancs longs seulement s'il est prévenu, et les grouper.
- JAMAIS de son pendant un banc (Chrome --mute-audio). Ne pas modifier src/ pendant qu'un banc tourne.
- Configs de test « dates-avant » / « mealweek-avant-dates » : pointent vers une copie temporaire (scratchpad) du code d'avant le chantier — à recréer (`git archive`) pour rejouer la comparaison avant/après.
- Banc séances : RELANCER « faux-supabase » (preview_start) avant chaque `tout.sh` (horloge simulée 17 nov. 10 h 30 → sinon les écritures d'une série précédente gagnent la synchro) ; iPad/téléphone sur « medrevise-banc » :5302 ; MealWeek avant/après = configs « mealweek-avant-seances » (:5335, copie scratchpad de 07ba376, à recréer) / « mealweek-apres-seances » (:5336, dist).
- Vitest : 2 échecs préexistants (crayon ; api.test.js emploi du temps, dépend de la date).
- « sync auto » commite ET pousse tout seul.
- Le lecteur HTML des Exos est volontairement isolé : ne jamais ajouter allow-same-origin.
- Français, commits conventionnels, jamais de force push ; ne jamais toucher MealWeek ni src/shared.
<!-- PASSATION:FIN -->

## Historique des clôtures
- 2026-12-01 – /cloture : suivi des diapos continu + défilement livrés et vérifiés (e2b68e5, 9558035) ; suite = essai réel par Yoann / prochain chantier.
- 2026-11-26 15:43 – /cloture : séances liées à l'agenda livrées (05645be, 405c0eb, poussés) ; suite = essais réels / prochain chantier de Yoann.
- 2026-11-26 – /goal séances liées à l'agenda : livré (05645be), bancs verts ordinateur / iPad / téléphone / 2 appareils, MealWeek identique ; « Transcrire le cours » → fenêtre non testé en navigateur (audio HS).
- 2026-11-26 00:05 – /cloture : dates de transcript livrées (6ce8107, 07ba376) ; suite = /goal séances liées à l'agenda.
- 2026-11-25 23:55 – /goal dates de transcript + heure/durée + filtre par date dans la Bibliothèque : livré, banc vert 3 appareils + 2 appareils + perf, MealWeek identique, commité (6ce8107).
- 2026-11-25 22:04 – section Exos livrée (00e35ac/71e9190) + glisser-déposer HTML/PDF dans la feuille (5c16650), bancs verts ; pas testé avec les vrais fichiers.
- 2026-11-25 – /goal suivi auto des diapos livré (100 % passages, 2,66 s), banc Chrome muet, poussé
- 2026-11-24 14:13 – /goal masques IA de flashcard image (prompt, collage/.json, recalage OCR, Valider/Annuler) + correctif libération moteur OCR ; tibia/fibula 40/40 ; bancs verts 3 appareils, MealWeek identique ; poussé (dd34607). Vrai iPhone/iPad non testé.
- 2026-11-22 – /goal PNG d'un dessin (×3, 3 fonds, partage iPhone, texte peint) + barre transcription → retour au cours ; correctif texte coloré iPhone (copie sans caméra) ; bancs verts Chrome + Safari ; poussé (7fdb0b6). Vrai iPhone non testé.
- 2026-11-20 18:49 – /goal police + duplication + remplacement : causes du bug de police corrigées (taille en dur dans le texte, px de mise en page du document) ; ⌘C/⌘V/⌘D des objets ; « Remplacer par un PDF… » (Historique, restauration exacte) ; bancs verts ordi + iPad, MealWeek identique ; poussé (a9874e5). WebKit réel non testé.
