# Compte rendu — Apprentissage : passer une Nouvelle dans les J (01/12/2026)

## Ce qui est livré
- **Pendant une série** : sur la carte affichée (recto comme verso), un bouton discret (icône calendrier, infobulle « Passer dans les J (J0 aujourd’hui · revient demain) — touche J »), à droite, à côté de l’étoile. Visible seulement si la carte est une Nouvelle. Un toucher suffit, sans confirmation. Message « Passée dans les J · Annuler » pendant 5 s. La série continue normalement : la carte reste dans la file, avec une pastille « J ». La progression, la face affichée, Su / Pas su / Skip et l’ordre ne changent pas.
- **Raccourci clavier : J** (libre : Espace/Entrée retourner, ←/1 Pas su, →/2 Su, S Skip). Sur une carte déjà dans les J, la touche ne fait rien.
- **Menu Apprentissage** : sur chaque vignette Nouvelle, le même bouton, à côté de l’étoile « À apprendre » (même comportement : au survol sur ordinateur, toujours visible au doigt). Absent sur les cartes déjà dans les J.
- **Sélection** : dans la barre de sélection, « Passer dans les J (N) », où N = nombre de Nouvelles de la sélection. Le bouton n’apparaît que s’il y a au moins une Nouvelle. `putBackup` avant le lot. Message « 7 cartes passées dans les J · 3 déjà dans les J, inchangées · Annuler ». « Annuler » annule tout le lot (`putBackup` avant aussi). La sélection, les filtres et l’ordre ne changent pas.

## Fonction réutilisée (un seul code)
- Passage : `passerFlashcardEnRevision` (`src/medrevise/scheduler/repondre.js`), donc `passerEnRevision` (`scheduler/noter.js`) : c’est **exactement** ce qu’appelle le bouton « Passer en révision » d’une Nouvelle en séance (`session/SeanceFC.jsx`). L’enregistrement est le même que la séance : `put('questions', garderTagEnBase(c))`. Le journal reçoit le même événement « passage_revision » (sans note). Le planificateur n’est pas modifié.
- Annulation : le mécanisme de « revenir en arrière » de la séance (`lib/retourSeance.js` : `acteEcrit` → `restaurer` + `entreeAnnulation`). Seuls les champs modifiés par le passage reprennent leur valeur d’avant, et une entrée d’annulation est **ajoutée** au journal (aucune ligne n’est modifiée). Le compteur de vues et la reconstruction FSRS ignorent déjà les entrées annulées.
- Code : `src/medrevise/apprentissageLibre/passerDansLesJ.jsx` (`passerUneDansLesJ`, `passerLotDansLesJ`, `annulerPassages`, message, bouton) ; branchements dans `SessionApprentissage.jsx` et `EcranApprentissage.jsx` ; styles en fin de `src/styles/apprentissage-libre.css`.
- Aucune écriture Supabase destructive : uniquement des `put` (upsert LWW) et des ajouts au journal. Seules les cartes ciblées sont écrites. Le compteur de passages (×N), les notes et la sélection ne sont pas touchés.

## Choix d’ergonomie (trouvés par les tests)
- Le message est placé **en haut** : en bas, il couvrait Skip / Su et la barre de sélection. Sur téléphone, il est dans l’en-tête de la série et passe à la ligne si besoin.
- Le message **ne bloque aucun toucher** (`pointer-events: none`, sauf « Annuler »). Le bouton J est rangé à droite : sur tablette, il se trouvait sinon exactement sous « Annuler », et un second toucher annulait le passage. Un test vérifie maintenant que les deux ne se recouvrent jamais.

## Tests (Chrome headless et muet, données de test, jamais le vrai cloud)
Banc `scripts/tests-passer-dans-les-j/` (`tout.sh`) :
- ordinateur 1440×900 (souris, Vite :5300 + faux Supabase) ;
- iPad 820×1180 (tactile) et téléphone 390×844 (tactile) sur Vite :5310 sans cloud.

Horloge simulée au 01/12/2026 10 h. Jeu de test : 12 Nouvelles et 3 cartes déjà dans les J.

| Appareil | Vérifications | Résultat |
|---|---|---|
| Ordinateur | 54 | ✅ tout vert |
| iPad tactile | 48 | ✅ tout vert |
| Téléphone | 48 | ✅ tout vert |

Points vérifiés à l’écran (vrais clics, vrais touchers, vraie touche J) :
- **Série, recto** (nv-00) : passée en un toucher, sans fenêtre de confirmation. Carte identique, champ par champ (dueDate 2026-12-02, état FSRS), à `passerEnRevision` au même instant. Message exact, pastille « J », bouton retiré, progression et face inchangées. « Annuler » remet tous les champs exactement comme avant et ajoute une entrée d’annulation au journal.
- **Série, verso** (nv-01) : touche J sur ordinateur, toucher sur iPad et téléphone. Même résultat, le verso reste affiché. Ensuite Pas su et Skip se comportent comme avant (ordre de la file inchangé). Pas de bouton sur j-1 ; la touche J ne fait rien sur cette carte. Le message disparaît après ~5 s. Deux « Su » d’affilée donnent ×1 comme avant.
- **Comparaison avec une vraie séance** (ordinateur) : « Passer en révision » sur nv-02 dans Réviser donne les **mêmes** dueDate, j0Date, intervalle et état FSRS que nv-00 passée depuis l’Apprentissage, avec le même événement au journal. Compteur de vues : 0 (un passage n’est pas une vue, comme en séance).
- **Menu, une carte** : nv-02 passée, étiquette « Nouvelle » et bouton retirés ; « Annuler » la remet exactement comme avant.
- **Menu, 10 cartes dont 3 déjà dans les J** : bouton « Passer dans les J (7) » ; 7 passées, chacune identique à `passerEnRevision`. Les 3 cartes J et toutes les autres cartes sont inchangées. `putBackup` « pre-passer-dans-les-j-… » de 7 cartes ; 7 événements au journal. Message exact ; sélection (10) et ordre de la liste inchangés. « Annuler » remet les 7 cartes exactement (7 entrées d’annulation, `putBackup` avant).
- **Non-régression** : compteur de passages et badge ×1 inchangés, « Vider la sélection » fonctionne, aucune erreur console. Synchro (ordinateur) : les 15 cartes sont au faux cloud, sans aucune suppression, nv-03 y est bien remise en Nouvelle après l’annulation, et le journal est envoyé par le canal existant.
- **Vitest** : 388/390. Les 2 échecs sont préexistants et connus (crayon ; `api.test.js` emploi du temps, dépend de la date).
- **MealWeek** (`t-mealweek.mjs`, build d’avant 9558035 contre build d’après, même heure simulée) : texte identique sur les 3 formats ; capture identique au pixel près sur ordinateur et téléphone. Sur iPad, la capture **d’avant** varie elle-même d’une prise à l’autre (234 719 / 234 945 octets), et une prise identique au pixel a été obtenue. Aucun fichier de `src/mealweek` ni de `src/shared` n’est modifié (`git diff` vide).

## Captures (`docs/img/apprentissage-passer-dans-les-j/`, suffixes -ordi / -tablette / -tel)
- `01-serie-recto-bouton` — bouton sur la carte Nouvelle.
- `02-serie-pastille-message` — pastille « J » et message « Passée dans les J · Annuler ».
- `03-serie-verso-pastille` — passage au verso.
- `04-menu-une-carte` — vignette après passage.
- `05-menu-selection-barre` — « Passer dans les J (7) » dans la barre.
- `06-menu-lot-message` — message du lot.
- `mealweek-avant-*` / `mealweek-apres-*` — comparaison MealWeek.

## Commits
- `b436fc2` feat(medrevise): Apprentissage — passer une Nouvelle dans les J en un geste (code, banc, captures).
- docs: ce compte rendu.
