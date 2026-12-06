# Compte rendu — Export par matière « pour Claude » (03→06/12/2026)

Bibliothèque › « … » d'une matière › **Exporter…** : on choisit des cours, l'app produit un .zip avec, pour chaque cours, ses
flashcards (PDF lisible + texte exact en .md + images PNG) et, en option, le diapo original et/ou annoté. Lecture seule.

## Ce qui a été fait
- **Fenêtre** `src/medrevise/components/ExportMatiere.jsx` (+ `src/styles/export-matiere.css`) : liste des cours de la matière en
  pastilles (rond coché teinte accent, pas de case native), nombre de cartes et icône diapo par cours, « Tout sélectionner »,
  interrupteur **Flashcards** (activé par défaut), segment **Diapo** aucun / original / annoté / les deux, bouton **Exporter** avec
  barre de progression (cours, étape, n / total) et **Annuler**, puis remise du .zip (feuille de partage sur iPhone / iPad, sinon
  téléchargement ; bouton « À nouveau » pour re-partager depuis un geste si iOS a refusé la feuille après le calcul).
  Infobulle (`title`) sur chaque bouton.
- **Module pur** `src/medrevise/lib/exportMatiere.js` : cartes d'un cours, dossiers, noms d'images, texte .md exact, LISEZ-MOI, découpage.
- **Rendu + archive** `src/medrevise/pdf/exportMatierePdf.js` (chargé à la demande).
- **Menu** : entrée « Exporter… » ajoutée dans le menu « … » de la matière (`pages/Bibliotheque.jsx`) ; « Exporter les flashcards (n)… » reste.

## Un seul code (réutilisé, pas de 2ᵉ système)
| Besoin | Code existant réutilisé |
|---|---|
| Archive .zip | `lib/zipSimple.js` `creerZipProgressif` (celle de l'export des flashcards) |
| Cartes exportables, type, libellés, date de création | `lib/exportFlashcards.js` (`estExportable`, `sorteExport`, `LIBELLES_EXPORT`, `dateCreation`) |
| diapo-annote.pdf | `pdf/exportAnnote.js` `exporterDepuisBlob` (= « Exporter en PDF annoté » du lecteur, base de l'Export spécial IA) |
| Découpage des diapos > 25 Mo | `pdf/exportAnnote.js` `extrairePages` |
| Remplacement des caractères sans glyphe | `EQUIVALENTS` de `exportAnnote.js` (désormais exporté) |
| Masques d'une image | `ZonesLayer` + `centroidOf` (`pages/ImportAnatomieVisuel.jsx`), le rendu de l'éditeur / révision / quiz, via `renderToStaticMarkup` |
| Molécule | `molecule/chimie.js` `svg` (dessin de la révision) |
| Trous, tableau, muscle | `lib/cloze.js` `parseCloze`, `lib/carteTableau.js` `masqueDe`, `lib/muscle.js` `LIGNES_MUSCLE` / `lignesDe` / images |
| Remise du fichier | `lib/backupExport.js` `deliverFile` ; fenêtre `Modal` / `Switch` / `.seg` de `components/ui.jsx`, barre `.efc-progres` |

Les composants React de révision servent à l'écran ; un PDF ne peut pas être fait d'un DOM sur iPad (le rendu `foreignObject` est
bloqué par Safari), donc ce sont leurs **fonctions de rendu** et leurs **modèles** qui sont réutilisés, pas leur JSX.

## Définition « flashcards associées à un cours »
Celle du modèle : les flashcards enregistrées (`type: 'flashcard'`, non éphémères — `estExportable`) dont **`ficheId` = le cours**.
Les cartes créées depuis les documents du cours (boîtes du PDF principal ou de la fiche jumelle, `lib/boiteVersCarte.js`) portent ce
même `ficheId` : elles sont donc incluses. Ordre : date de création (celle de `createdAt`, sinon lue dans l'id).

## Structure du ZIP
```
medrevise-<matiere>-AAAA-MM-JJ.zip
├── LISEZ-MOI.md                     ce que contient chaque fichier + une ligne par cours (cartes, images, « pas de diapo »)
├── 01-<cours>/
│   ├── flashcards.pdf               (ou flashcards-partie-1.pdf, -partie-2… au-delà de 25 Mo)
│   ├── flashcards.md                texte EXACT, même numérotation, noms des images
│   ├── images/carte-004.png         image d'origine
│   ├── images/carte-006.png         image d'une occlusion, sans masques
│   ├── images/carte-006-masques.png la même, masques en contour + numéro au coin haut-gauche
│   ├── images/carte-007-origine.png image d'une ligne Muscle (…-insertion.png, etc.)
│   ├── images/carte-009-molecule.png structure dessinée
│   ├── diapo-original.pdf           option original / les deux (blob tel quel)
│   └── diapo-annote.pdf             option annoté / les deux (annotations aplaties sur les pages)
└── 02-<cours>/ …
```
- **PDF** : vrai texte (police Liberation Sans embarquée en sous-ensemble — accents, grec, flèches ; une IA lit le texte), images
  intégrées à pleine définition (JPEG qualité 0,9 dans le PDF). Pied de page « cours — page n / N ».
- **PNG** : taille d'origine ; une image plus large que 1600 px est ramenée à **1600 px** (le plancher demandé).
- **Découpage** : flashcards.pdf réparti par poids estimé (< 22,5 Mo par partie) ; diapo > 25 Mo coupé en parties de pages égales.

## Rendu par type de carte (flashcards.pdf)
Chaque carte : bandeau « Carte n · Type », badge **À apprendre**, ligne Thème / Tags, puis :
| Type | Rendu |
|---|---|
| Texte | Recto, Verso (+ images au recto / verso selon `imagePlace` ; « deux » = une fois au recto) |
| Éléments à révéler | Recto, liste numérotée des éléments **avec leur réponse** (« toujours visible » marqué), Verso |
| Trous | Recto avec trous numérotés `[1 : ______]`, « Réponses des trous » 1., 2.…, Verso. Le .md garde aussi le recto brut `{{…}}` |
| Image / occlusion | Image composée (masques en contour translucide + pastille numérotée), liste « Réponses des masques », étiquettes visibles |
| Muscle | Recto (nom), les **6 lignes** (Origine, Trajet, Insertion, Action, Innervation, Topographie) + image de chaque ligne |
| Tableau | Tableau rendu, réponses dans les cases ; cases masquées en révision **grisées et marquées ●** (noms de colonnes aussi) + légende |
| Molécule | Structure dessinée, Nom, Formule brute, SMILES, Verso |
Indice et À retenir à la fin de chaque carte. Le LaTeX (`$…$`) et le balisage léger sont recopiés tels quels (texte exact).

Captures : fenêtre — `docs/img/export-matiere/fenetre-ordi.png`, `fenetre-tablette.png`, `fenetre-tel.png`, `fenetre-fini-*.png` ;
PDF — `pdf-p1-texte-trous-elements.png`, `pdf-p4-occlusion.png`, `pdf-p6-muscle-tableau.png`, `pdf-p7-molecule.png` ;
diapo annoté — `diapo-annote-p1.png`.

## Tests (données de test, Chrome headless et muet, aucun cloud)
Banc `scripts/tests-export-matiere/` (`tout.sh`) : Vite :5310 sans Supabase, ports 9345 ordinateur / 9347 iPad 820×1180 tactile / 9346 téléphone.
Jeu : matière avec Cours A (tous les types : texte À apprendre + tags, trous, éléments, image, image « deux », **occlusion à masques
importés par IA** via `lireMasquesIA` + `nouvelleZone` — le chemin de l'import —, Muscle 6 lignes + images, Tableau à masque choisi,
Molécule aspirine ; diapo 3 pages + boîte, surlignage, trait), Cours B sans diapo, Cours C sans carte ; matière « Gros export »
(40 cartes, images bruitées 2000×1500).
- **Ordinateur et iPad tactile** (parcours réel : Bibliothèque › « … » › Exporter…) : 3 cours et compteurs (9 / 2 / 0), Exporter
  désactivé sans choix, aucune case native, infobulles, Tout sélectionner, export A + B diapo « les deux » : LISEZ-MOI, fichiers par
  cours, B sans diapo, **9 et 2 cartes** dans les .md, cartes 1-9 dans le PDF, **texte exact** de chaque carte dans le .md (recto,
  verso, éléments, lignes Muscle, cases, SMILES), 15 textes témoins extraits du PDF, images nommées et à la bonne taille, chaque image
  citée dans le .md, « ANNOT-VISIBLE-A » dans diapo-annote.pdf et pas dans l'original, aucun PDF > 25 Mo ; cours sans carte ;
  non-régression export ZIP des flashcards (11 cartes, flashcards.json) et Export spécial IA (1 boîte repérée, 3 pages) ;
  lecture seule (empreinte des cartes, cours, annotations, surlignages identique) ; 0 erreur console. **Tout vert.**
- **Gros cours (ordinateur)** : flashcards.pdf découpé en 3 parties ≤ 25 Mo (22,2 / 22,3 / 8,0 Mo), 40 cartes retrouvées, 7 s.
- **Téléphone** : le shell mobile n'a **pas de Bibliothèque** (choix du 07/10, `mobile/MobileApp.jsx`) — l'entrée n'y existe donc pas
  et n'a pas été ajoutée (hors demande). La fenêtre, montée telle quelle avec les mêmes données, tient dans 390 px sans débordement,
  et l'export complet (canvas, pdf-lib, zip, remise) réussit dans le navigateur mobile (9 cartes, masques, diapo annoté). **Tout vert.**
- **Images ouvertes et vérifiées à l'œil** : pages du PDF, carte-006-masques.png (numéros lisibles, texte dessous visible), diapo annoté.
- **Test réel IA** : flashcards.pdf + flashcards.md du Cours A donnés à une IA indépendante (sous-agent, sans autre contexte). Elle a
  cité mot pour mot les cartes 3, 6, 8 (tirées au hasard) et décrit correctement les images des cartes 4, 6 (masque n° ↔ zone ↔
  réponse) et 9 (aspirine : cycle, ester acétylé, acide carboxylique). Seul écart relevé : le LaTeX reste en source (voulu : texte exact).
- **MealWeek** : build de 7e9e95f contre build du chantier, MealWeek ouverte : même texte sur les 3 appareils, capture identique au
  pixel sur ordinateur ; sur iPad / téléphone la capture varie aussi entre deux rendus du **même** build (bruit de l'émulation tactile)
  — aucun fichier de `src/mealweek/` ni `src/shared/` modifié.
- `npx vite build` vert ; `npx vitest run` : 2 échecs anciens inchangés (crayon, api emploi du temps).

## Limites / doutes
- Les surlignages du diapo annoté sont ceux enregistrés ; le lecteur les « réaligne » à l'écran sur les caractères (couche OCR) avant
  son propre export — ici, hors lecteur, ils sont dessinés à leurs rectangles enregistrés.
- Les masques posés sur les images des lignes Muscle ne sont pas dessinés (l'image de la ligne est exportée telle quelle).
- Poids : un PNG reste lourd pour une photo (le format est imposé) ; le pire cas testé (bruit pur) fait ~7 Mo par image.
- Non testé sur un vrai iPhone / iPad (émulation Chrome seulement) : la feuille de partage réelle d'iOS n'est pas vérifiée.

## Commits
- c151d39 `feat(medrevise): export par matière pour Claude (cours choisis, flashcards PDF + .md + images, diapo original / annoté)`
- 0b4e91f `test: banc export par matière (ordinateur, iPad, téléphone, MealWeek) + compte rendu`
