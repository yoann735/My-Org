<!-- PASSATION:DEBUT -->
# 🔁 Passation – MyOrg (MedRevise)
_Clôturée le 2026-12-11 à 11:34_

## 🎯 Objectif
Hub Vite/React (MealWeek + MedRevise), Vercel auto-deploy au push sur `main`. Session : import/export d'« annotations complètes » produites par Claude (format `medrevise-annotations` v1) dans les PDF de MedRevise.

## ✅ Fait (poussé sur main)
- 3526bf4 : Fichier › « Importer / Exporter des annotations complètes » (boîtes, groupes, flèches, surlignages, contours), aperçu, décalage de pages par empreintes, 1 entrée d'Annuler, « Retirer cet import » (volet Imports), groupes (Maj+clic › Grouper, Dégrouper), contours.
- 4f923e3 : couleurs hex (fond_hex opaque, bord/titre/étiquette/texte_hex, couleur_hex flèches), 9 familles × 3 tons dans le sélecteur de couleur des boîtes, insécables gardés, « » et traits d'union entre lettres → insécables, sans césure.
- 8cf3493 : géométrie EXACTE (plus de réarrangement), `entete` gauche/droite/haut + `largeur_entete`, champ `depart` des flèches (relatif à la boîte), flèches sous les boîtes + halo, puces « • » → liste à retrait, métriques figées documentées.
- 16467de : fond opaque aussi pour les boîtes importées avant (source « claude »), export PDF : flèches dessinées avant les boîtes.
- 1387113 : groupes sous les flèches (z-index 1) pour voir les flèches des sous-boîtes ; export PDF en 3 passes (groupes, flèches, boîtes).
- Vérifié sur banc (preview « medrevise-banc » :5302, base locale) : fichier réel `~/Downloads/trhrhrth.json` importé sur le PDF de référence `~/Downloads/ergerg.pdf` → pages 8 et 10 superposées : mêmes positions, mêmes tracés ; déplacement de groupe OK.

## 🚧 En cours / non vérifié
- Dernier correctif (1387113) : build + tests OK, PAS revu à l'écran ni chez Yoann.
- Chez Yoann, la capture montrait un ANCIEN import (groupes « haut », sans `depart`) : il doit recharger (Cmd+Maj+R), « Retirer cet import » puis réimporter `trhrhrth.json`. Pas encore confirmé.
- Demande interrompue (pas traitée) : corriger les 13 textes de boîtes du cours « 3 3 Muscles de la jambe » (`~/Downloads/annotations (13).json`, format textes d'annotations {id, ref, text} ; visuel `~/Downloads/3-3-Muscles-de-la-jambe-export-ia-p1-13.pdf`). Le transcript avait été collé dans le chat (très bruité) et n'est PAS sauvegardé : le redemander si besoin. Rendre le même JSON, seuls les "text" modifiés, sans rien inventer.

## ➡️ Prochaines étapes
1. Attendre le retour de Yoann sur la page 10 après réimport ; s'il redemande la correction des textes « Muscles de la jambe », la faire (voir ci-dessus).
2. Si une flèche passe encore sur un texte : vérifier z-index (`src/styles/pdfreader-v2.css`, fin de fichier) et `sommetsConnecteur` (`src/medrevise/pdf/flechesGeo.js`).

## 🧭 Décisions prises
- Positions du fichier = vérité ; boîte qui déborde : grandit à l'écran + signalée dans l'aperçu (jamais réécrite).
- Métriques figées (doc § Métriques) : Plus Jakarta Sans, taille N px1000, interligne 1,3, bord 1,5, marges 10/8, rayon 6, étiquette 0,8N, puces retrait 1em + 0,25em.
- Réimport d'un export MedRevise (bloc `rendu`) : jamais réagencé.

## 📁 Fichiers clés
- `src/medrevise/lib/annotationsCompletes.js` (module pur : lecture, aperçu, construction, export, agencerGroupe)
- `src/medrevise/pdf/AnnotationsCompletes.jsx` (panneau), `PdfReader.jsx` (analyserComplet, importerComplet, mesurerBoite, grouper), `PdfPage.jsx` (NoteBox, groupes, styleFondBoite), `exportAnnote.js`, `flechesGeo.js`, `lib/palette.js` (FAMILLES_BOITES)
- `docs/format-import-annotations.md`, `tests/import-annotations/` (exemple.json + 23 tests)

## 🛠️ Commandes utiles
- `npm run build` · `npx vitest run tests/import-annotations` · suite : `npx vitest run tests` (2 échecs anciens connus : crayon, emploi-du-temps api)
- Banc : preview « medrevise-banc » ; fichiers de test servis depuis `node_modules/.banc/` (ignoré par git, supprimé après usage)

## ⚠️ Pièges et préférences
- Yoann veut des réponses courtes, en français ; jamais toucher MealWeek ni `src/shared/` ; commits conventionnels + push autonome, jamais force push.
- Vitest plante si on importe pdfShared.js (pdf.js) : le simuler (vi.mock) comme dans le test d'import.
- Accès Vercel MCP refusé (403) : impossible de vérifier un déploiement.
<!-- PASSATION:FIN -->

## Historique des clôtures
- 2026-12-11 11:34 – /cloture : import/export d'annotations complètes (3526bf4→1387113), fidélité vérifiée sur la référence ; suite = retour de Yoann + correction textes « Muscles de la jambe ».
- 2026-12-10 18:24 – /cloture : retranscription (onglet À retranscrire, fix 1011 Deepgram 0d05643) + exports sans annotations (2df3ff8, 104b7b2) ; suite = retour de Yoann.
- 2026-12-06 – /goal export par matière « pour Claude » livré (Bibliothèque › … › Exporter…) : ZIP par cours (flashcards.pdf/.md, images, diapo original/annoté), bancs verts ordinateur / iPad / téléphone, test IA OK, MealWeek identique — docs/compte-rendu-export-matiere.md.
- 2026-12-03 20:47 – /cloture : transcription fiable livrée (cd0ee6f, 7e9e95f), vrai Deepgram 5 min OK ; suite = retour de Yoann sur un vrai cours.
- 2026-12-03 18:54 – /cloture : « Passer dans les J » depuis l'Apprentissage livré (b436fc2, 7ef1339), bancs verts 3 appareils ; suite = essai réel / prochain chantier de Yoann.
- 2026-12-01 – /cloture : suivi des diapos continu + défilement livrés et vérifiés (e2b68e5, 9558035) ; suite = essai réel par Yoann / prochain chantier.
- 2026-11-26 15:43 – /cloture : séances liées à l'agenda livrées (05645be, 405c0eb, poussés) ; suite = essais réels / prochain chantier de Yoann.
- 2026-11-26 – /goal séances liées à l'agenda : livré (05645be), bancs verts ordinateur / iPad / téléphone / 2 appareils, MealWeek identique ; « Transcrire le cours » → fenêtre non testé en navigateur (audio HS).
- 2026-11-26 00:05 – /cloture : dates de transcript livrées (6ce8107, 07ba376) ; suite = /goal séances liées à l'agenda.
- 2026-11-25 23:55 – /goal dates de transcript + heure/durée + filtre par date dans la Bibliothèque : livré, banc vert 3 appareils + 2 appareils + perf, MealWeek identique, commité (6ce8107).
- 2026-11-25 22:04 – section Exos livrée (00e35ac/71e9190) + glisser-déposer HTML/PDF dans la feuille (5c16650), bancs verts ; pas testé avec les vrais fichiers.
