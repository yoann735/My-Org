<!-- PASSATION:DEBUT -->
# 🔁 Passation – MyOrg (MedRevise)
_Clôturée le 2026-12-10 à 18:24_

## 🎯 Objectif
MyOrg = hub Vite/React (MealWeek + MedRevise), déployé sur Vercel au push sur `main`.
Session close : transcription (rattrapage hors ligne, retranscription en arrière-plan), puis exports PDF sans annotations.

## ✅ Fait (poussé sur main)
- 85290d4 : texte rattrapé après coupure rangé sur la page affichée quand il a été dit.
- 697f22f : « Retranscrire » un passage non transcrit depuis l'audio local (`transcription/retranscription.js`, `passagesNonTranscrits.js`).
- 69192ca : Accueil › onglet « À retranscrire » + file en arrière-plan (`fileRetranscription.js`, `ARetranscrire.jsx`, pastille) ; fix du texte qui disparaissait en remontant le transcript en direct (`TranscriptPanel.jsx` ListeTranscript).
- 0d05643 : fix coupure Deepgram 1011 sur longs passages — envoi asservi au traitement (≤ 20 s d'avance), morceaux de 5 min (`decouper`), 3 en parallèle, 3 essais auto, horloge Worker. Vrai Deepgram 10 min OK (script isolé), banc t-file-accueil vert.
- 2df3ff8 : menu Fichier › « Exporter la diapo / la fiche sans annotations » (`PdfReader.jsx` exporterVierge, `MenuFichier.jsx`).
- 104b7b2 : Bibliothèque › Exporter (par matière) : ligne « Fiche » Aucun/Original/Annoté/Les deux (`ExportMatiere.jsx`, `exportMatierePdf.js`, `lib/exportMatiere.js`).

## 🚧 En cours
- Rien en cours. Modifications non commitées : aucune.
- NON vérifiés en vrai : retranscription d'un passage > 1 h contre le vrai Deepgram (le cours « Biochimie » 1 h 29 de Yoann sera le test) ; les 2 exports (2df3ff8, 104b7b2) pas cliqués dans l'app ; rien sur vrai iPad.

## ➡️ Prochaines étapes
1. Attendre le retour de Yoann (retranscription des 3 cours, exports fiche).
2. Si un export fiche échoue : vérifier `rec.nsAnnot` (calque de la fiche, store `companion_pdf`) dans `exportMatierePdf.js`.
3. Si Deepgram coupe encore : regarder `AVANCE_S` / `EN_PARALLELE` dans `retranscription.js`.

## 🧭 Décisions prises
- Retranscription au rythme de Deepgram (≈ 1,3× temps réel par connexion) : l'envoi accéléré 30× le fait couper (reproduit : 51 mots / 1 372).
- Export « sans annotations » = blob PDF d'origine ; les pages ajoutées dans l'app (annotations) n'y sont pas.

## 📁 Fichiers clés
- `src/medrevise/transcription/` (engine.js, retranscription.js, passagesNonTranscrits.js, fileRetranscription.js, ARetranscrire.jsx, audioLocal.js)
- `docs/compte-rendu-retranscription.md` · `scripts/tests-transcription-fiable/` (bancs)

## 🛠️ Commandes utiles
- Build : `npm run build` · Tests : `npx vitest run tests` (2 échecs anciens connus : crayon, emploi-du-temps api)
- Banc : `node scripts/tests-transcription-fiable/faux-deepgram-fidele.mjs` + preview « medrevise-banc-fiable » :5306 + `node t-file-accueil.mjs`
- Vrai Deepgram : `relais-jeton.mjs` (:54426) puis script isolé avec REEL=1

## ⚠️ Pièges et préférences
- Yoann veut des réponses courtes, du rapide ; bancs muets (Chrome --mute-audio), pas de fenêtres Chrome en boucle.
- Vitest plante si on importe engine.js (DOMMatrix) : garder le code pur dans passagesNonTranscrits.js.
- Français, commits conventionnels, push autonome, jamais de force push ; ne jamais toucher MealWeek ni src/shared.
<!-- PASSATION:FIN -->

## Historique des clôtures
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
