# Format « medrevise-annotations » v1 — import / export d'annotations complètes

_10/12/2026 — code : `src/medrevise/lib/annotationsCompletes.js` (module pur), `src/medrevise/pdf/AnnotationsCompletes.jsx`
(panneau), `src/medrevise/pdf/PdfReader.jsx` (branchement). Test : `tests/import-annotations/`._

Un fichier JSON qui décrit des annotations entières d'un PDF de MedRevise : boîtes, **boîtes groupe** et leurs
sous-boîtes, flèches (avec points de contrôle, vers un surlignage, un contour ou une boîte), surlignages, **contours**
et traits. Importées, elles deviennent des annotations ordinaires (déplaçables, modifiables, supprimables), avec les
mêmes champs que celles faites à la main, la même synchro et le même historique.

- **Importer** : Fichier › « Importer des annotations complètes… » → coller le JSON ou choisir un fichier → **Aperçu**
  (comptes par page, avertissements, contrôle des pages) → **Importer**. Tout l'import = une seule entrée d'Annuler.
- **Exporter** : Fichier › « Exporter les annotations complètes… » → toutes les pages ou une plage → fichier ou
  presse-papiers. Exporter puis réimporter redonne le même rendu (testé).
- **Retirer un import** : volet « Imports » du même panneau → « Retirer cet import » (confirmation ; annulable).
  Seules les annotations de cet import partent.

## Le fichier

```json
{
  "format": "medrevise-annotations",
  "version": 1,
  "document": "5.1 Ostéo_Arthro Colonne_vf",
  "repere": "fractions de page [0,1], origine en haut à gauche",
  "pages": [ { "page": 115, "empreinte": "quelques mots du texte de la page" } ],
  "surlignages": [ … ],
  "contours": [ … ],
  "traits": [ … ],
  "boites": [ … ]
}
```

| Champ | Sens |
|---|---|
| `format`, `version` | obligatoires : `"medrevise-annotations"`, `1` |
| `document` | nom du cours (information seulement) |
| `repere` | rappel : toutes les coordonnées sont des **fractions de la page**, de 0 à 1, origine en **haut à gauche** |
| `pages[]` | `{ page, empreinte }` — `page` = numéro de page du PDF dans MedRevise (1 = la première) ; `empreinte` = quelques mots du texte de cette page, pour le contrôle (ci-dessous) |

### Surlignages — `surlignages[]`

`{ "cle": "s1", "page": 115, "rects": [[x, y, largeur, hauteur], …], "couleur": "jaune-franc", "texte": "…" }`
— `texte` (le passage surligné) et `note` sont facultatifs.

### Contours — `contours[]`

Un trait **fermé** (polygone) avec un fond très léger, modifiable comme un trait (outil Sélection : déplacer,
redimensionner, couleur, épaisseur, supprimer).

`{ "cle": "c1", "page": 145, "points": [[x, y], …], "couleur": "#0e7c86", "pointille": true }`
— facultatifs : `fond` (opacité du fond, 0 à 1, défaut 0,06 ; `0` = sans fond), `epaisseur` (px d'une page de
1000 px de large, défaut 2).

`traits[]` : même forme, trait ouvert (sans fond). L'export y range les traits de crayon.

### Boîtes — `boites[]`

| Champ | Sens |
|---|---|
| `cle` | identifiant dans le fichier (pour `parent` et `vers_boite`) |
| `type` | `"boite"` (défaut) ou `"groupe"` |
| `parent` | pour une sous-boîte : la `cle` de son groupe |
| `page`, `x`, `y`, `largeur`, `hauteur` | position et taille (fractions de page) — la largeur est respectée telle quelle ; la boîte grandit vers le bas si le texte dépasse la hauteur |
| `couleur` | id de la palette (`jaune-franc`, `bleu`, `rouge`, `vert`…) ou hex `#rrggbb` |
| `fond` | `"teinte"` (défaut), `"transparent"` ou `"plein"` — sans `fond_hex`, une boîte teintée (et **toute** sous-boîte) reçoit un fond clair **opaque** tiré de `couleur` |
| `fond_hex` | fond **opaque** (passe avant `couleur` / `fond`) |
| `bord_hex` | couleur du bord |
| `titre_hex`, `etiquette_hex`, `texte_hex` | couleur du titre (en gras), de l'étiquette (en petit), du texte |
| `entete` | groupe seulement : où s'écrit son texte — `"haut"` (défaut), `"gauche"` ou `"droite"` |
| `largeur_entete` | groupe, `gauche` / `droite` : largeur de la colonne de texte, en fraction de la largeur du groupe (défaut 0,3) |
| `taille` | taille du texte en px d'une page de 1000 px (défaut 13) |
| `etiquette` | petit texte en italique gris en tête (« Ajout · ce qu'a dit la prof ») |
| `titre` | une ligne en gras |
| `texte` | liste de morceaux `{ "t": "…", "gras": true, "italique": true, "souligne": true, "barre": true, "couleur": "#hex" }` (tous facultatifs sauf `t`) ; un `\n` dans `t` ouvre un nouveau paragraphe |
| `fleche` / `fleches` | une flèche, ou une liste |
| `contenu`, `rendu` | écrits par l'export pour un aller-retour exact (texte riche brut, réglages de rendu) ; à ne pas produire à la main |

**Le texte d'un groupe n'est jamais recouvert par ses sous-boîtes.** `entete: "haut"` : étiquette, titre et texte en
haut, les sous-boîtes dessous ; `"gauche"` / `"droite"` : le texte dans une colonne de ce côté (`largeur_entete`), sur
toute la hauteur du groupe, les sous-boîtes dans le reste. À l'import, une sous-boîte qui chevauche la zone de texte
est décalée dans la zone libre, le groupe s'agrandit pour la contenir (et pour son texte), une boîte voisine qu'il
recouvrirait descend juste dessous — tout est signalé dans l'aperçu. La hauteur du texte est **mesurée** dans le
lecteur (vrai rendu), et chaque boîte importée prend au moins la hauteur réelle de son texte. À l'écran, la même règle
vaut en permanence (texte tapé dans le groupe, déplacement ou redimension à la main, « Grouper ») : une sous-boîte
n'est jamais affichée sur le texte de son groupe. L'export PDF annoté applique la même règle.

**Groupe** : une boîte qui contient d'autres boîtes. Déplacer le groupe déplace ses sous-boîtes (une seule entrée
d'Annuler) ; chaque sous-boîte garde sa flèche et reste modifiable seule ; le groupe a sa propre flèche. Le groupe est
toujours dessiné sous ses sous-boîtes. À la main : Maj+clic sur des boîtes (ou « … » › « Grouper avec d'autres
boîtes »), puis **Grouper** dans le bandeau ; sur un groupe, « … » › **Dégrouper**.

### Flèches

`{ "x": 0.6, "y": 0.32, "points": [[x, y], …], "vers_surlignage": "s1" }`

| Champ | Sens |
|---|---|
| `x`, `y` | bout de la flèche (là où est la pointe) ; le départ est toujours le bord de la boîte |
| `points` | points de contrôle, dans l'ordre (pour contourner du texte) — facultatif |
| `vers_surlignage` / `vers_contour` / `vers_boite` | la `cle` visée : la flèche y est **reliée** (comme une flèche posée à la main sur un surlignage). Sans `x`/`y`, le bout est calculé : bord du surlignage le plus proche de la boîte, point du contour le plus proche, centre de la boîte |
| `courbe` | `true` : courbe passant par les points (sinon segments droits) |
| `couleur_hex` | couleur de la flèche |
| `depart` | `[x, y]` : point de départ EXACT (sur le bord de la boîte). Tracé exact : `depart` → `points` dans l'ordre → bout (`x`, `y`), en segments droits, sans raccourci. Enregistré par rapport à la boîte : il la suit quand on la déplace. Sans `depart` : la flèche part du bord de la boîte le plus proche du premier point |

Une flèche reliée à un contour suit le contour quand on le déplace ou le redimensionne.

## Géométrie : exacte, sans réarrangement

Chaque boîte, groupe et sous-boîte est posé **exactement** à `x`, `y`, `largeur`, `hauteur` du fichier. Rien n'est
réarrangé, sauf une sous-boîte qui chevauche vraiment la zone de texte de son groupe (colonne `gauche` / `droite`, ou
texte du haut) : elle est décalée juste à côté / dessous (signalé dans l'aperçu). La hauteur est un minimum : une boîte
dont le texte ne tient pas grandit vers le bas — signalé dans l'aperçu (« son texte dépasse sa hauteur »), rien n'est
réécrit. `entete` et `largeur_entete` sont enregistrés sur le groupe : ils valent après tout déplacement,
redimensionnement, Annuler / Rétablir et rechargement par la synchro. Déplacer un groupe translate ses sous-boîtes et
les départs de toutes leurs flèches (positions relatives gardées).

**Flèches** : toutes les flèches sont dessinées **sous** les boîtes (les boîtes sont opaques), avec un fin halo blanc :
une flèche ne passe jamais sur un texte. Une flèche sélectionnée repasse au-dessus le temps de l'édition.

## Métriques d'une boîte importée (FIGÉES — à utiliser pour calculer les positions)

Unité : **px1000** = 1 px d'une page de 1000 px de large ; sur une page de largeur W (px, pt…), une valeur v vaut
`v × W / 1000`. Ces valeurs sont celles du rendu (mesurées dans le lecteur le 10/12) et ne changent plus.

| Élément | Valeur |
|---|---|
| Police | **Plus Jakarta Sans** (repli : system-ui, sans-serif) ; texte 400, gras 700 ; étiquette en italique |
| Taille du texte, `taille` = N | **N px1000** (N = 12 → 12 × W / 1000) |
| Interligne | **1,3 × N** par ligne (étiquette comprise : sa ligne fait aussi 1,3 × N) |
| Bord | **1,5 px1000** (arrondi au pixel d'écran à l'affichage) |
| Marges intérieures | texte à **10 px1000** du bord extérieur à gauche/droite, **8 px1000** en haut/bas (bord compris) |
| Rayon des coins | **6 px1000** ; pas d'ombre |
| Étiquette | **0,8 × N**, italique, `etiquette_hex` (défaut #6b7280) |
| Titre | **N**, gras, `titre_hex` |
| Espaces étiquette → titre → texte | **0** (paragraphes empilés, sans marge) |
| Puces | une ligne qui commence par « • » devient un élément de liste : puce à gauche, **retrait de 1 em (= N px1000)**, les lignes suivantes s'alignent sous le texte ; **0,25 em** entre deux puces |
| Coupure des lignes | uniquement aux espaces ordinaires ; jamais dans un mot, jamais à un insécable (U+00A0, U+2011) |
| Hauteur d'une boîte | `2 × 8 + nombre de lignes × 1,3 × N + (puces − 1) × 0,25 × N` px1000, au minimum `hauteur` |
| Colonne d'en-tête d'un groupe | largeur = `largeur_entete × (largeur − 2 × 1,5 px1000)`, mêmes marges (10 / 8) à l'intérieur |

## Typographie

- Les espaces insécables (U+00A0) et traits d'union insécables (U+2011) du fichier sont gardés tels quels.
- À l'import, une espace ordinaire juste après « ou juste avant » devient insécable (un guillemet ne reste jamais seul
  en fin de ligne), et un trait d'union entre deux lettres devient insécable (« ilio‑psoas » n'est jamais coupé).
- Les boîtes importées n'ont aucune césure ni coupure dans un mot (`sansCesure`) : une ligne ne se coupe qu'aux
  espaces ordinaires — à l'écran comme dans l'export PDF.

## Couleurs à la main : 9 familles × 3 tons

Le sélecteur de couleur d'une boîte (mini barre › Fond de la boîte) propose aussi « Familles » : bleu, rouge, violet,
vert, ambre, rose, cyan, magenta, ardoise, en foncé / moyen / clair. Une famille pose d'un coup un fond clair opaque,
le bord, un texte foncé et la couleur des nouvelles flèches (`couleur`). Une couleur simple, ou le bouton de fond,
retire la famille (rendu d'avant).

## Contrôle des pages (empreintes)

Pour chaque entrée de `pages[]`, l'aperçu compare les mots de `empreinte` au texte de la page du document (≥ 60 % des
mots retrouvés = OK). Si ça ne correspond pas — typiquement une fiche faite sur un extrait p. 115-138 —, MedRevise
cherche le **décalage de pages** qui fait correspondre toutes les empreintes et le **propose** (« la page 115 du
fichier = la page 3 du document ») ; il ne s'applique que sur « Appliquer ce décalage ». Sans décalage trouvé, le
bouton devient « Importer quand même ». Rien n'est importé sans un clic.

Autres avertissements de l'aperçu : page inconnue (élément pas importé), couleur inconnue (couleur par défaut),
groupe parent introuvable (boîte posée seule), cible de flèche introuvable.

## Ce qui est stocké

Rien de neuf côté stockage, seulement des champs facultatifs (absents = rendu d'avant, aucune migration) :

- boîte (`kind: 'libre'`) : `groupe: true` (groupe), `parentId` (sous-boîte), `entete` et `largeurEntete` (groupe),
  `fondHex`, `bordHex`, `couleurTexte` (couleurs hex, fond opaque), `sansCesure` ;
- flèche : `traitId` (reliée à un contour ou un trait, comme `surlignageId`) ;
- trait (`kind: 'trait'`) : `ferme: true` (contour), `pointille: true`, `fond` (opacité) ;
- toute annotation importée : `importId` + `source: "claude"`.

Les boîtes importées ont le gabarit « carte » des boîtes faites à la main, avec une largeur fixe (`largeurFixe`).

## Limites de la v1

- L'export ne contient que boîtes, groupes, flèches, surlignages, contours et traits : les textes libres, formes,
  images, « ? », blocs remplacés et annotations des pages ajoutées ne sont pas exportés (le panneau en donne le compte).
- Pas disponible pour un document créé dans l'app ni pour une fiche HTML (pages sans numéro de PDF).
- L'export PDF annoté dessine le texte des boîtes sans le gras ni l'étiquette en petit (comme pour toutes les boîtes).
- Déplacer un groupe ne bouge ni le bout ni les points de contrôle des flèches (ils visent la page) ; le départ suit.
- Export PDF : le gras / la couleur s'appliquent par paragraphe entier (un mot en gras au milieu d'une ligne y est
  en maigre) ; à l'écran, tout est fidèle.
- Un mot très long sans espace peut dépasser d'une boîte étroite (il n'est jamais coupé).

## Exemple complet

_(à jour du 10/12 soir : en-tête de groupe en colonne gauche, couleurs hex, flèches colorées, trait d'union insécable —
la version de référence est le fichier `tests/import-annotations/exemple.json`)_

Le fichier `tests/import-annotations/exemple.json` couvre tous les cas : groupe, sous-boîtes, flèche avec points,
flèche vers un surlignage (avec et sans `x`/`y`), flèche vers un contour, contour pointillé, gras, italique,
étiquette, plusieurs flèches dont une courbe.

```json
{
  "format": "medrevise-annotations",
  "version": 1,
  "document": "5.1 Ostéo_Arthro Colonne_vf",
  "repere": "fractions de page [0,1], origine en haut à gauche",
  "pages": [
    {
      "page": 2,
      "empreinte": "Colonne vertébrale cervicale atlas axis"
    },
    {
      "page": 3,
      "empreinte": "Région inguinale compartiment neuro-musculaire"
    }
  ],
  "surlignages": [
    {
      "cle": "s1",
      "page": 3,
      "rects": [[0.42, 0.31, 0.18, 0.025]],
      "couleur": "jaune-franc",
      "texte": "nerf fémoral"
    },
    {
      "cle": "s2",
      "page": 2,
      "rects": [[0.1, 0.2, 0.3, 0.03], [0.1, 0.235, 0.22, 0.03]],
      "couleur": "#7ec8ff"
    }
  ],
  "contours": [
    {
      "cle": "c1",
      "page": 3,
      "points": [[0.4, 0.45], [0.62, 0.44], [0.66, 0.6], [0.44, 0.64]],
      "couleur": "#0e7c86",
      "pointille": true,
      "fond": 0.08
    }
  ],
  "boites": [
    {
      "cle": "g1",
      "type": "groupe",
      "page": 3,
      "x": 0.55,
      "y": 0.08,
      "largeur": 0.42,
      "hauteur": 0.42,
      "entete": "gauche",
      "largeur_entete": 0.35,
      "couleur": "#0e7c86",
      "fond": "teinte",
      "fond_hex": "#e6f2f3",
      "bord_hex": "#0e7c86",
      "titre_hex": "#0b5560",
      "etiquette_hex": "#5f7f83",
      "etiquette": "Ajout · ce qu'a dit la prof",
      "titre": "Compartiment neuro-musculaire",
      "texte": [
        { "t": "En dehors (zone pointillée)." }
      ],
      "fleche": {
        "depart": [0.55, 0.15],
        "x": 0.66,
        "y": 0.52,
        "points": [[0.68, 0.48]],
        "vers_contour": "c1"
      }
    },
    {
      "cle": "b1",
      "type": "boite",
      "page": 3,
      "x": 0.715,
      "y": 0.17,
      "largeur": 0.24,
      "hauteur": 0.1,
      "couleur": "bleu",
      "fond": "teinte",
      "fond_hex": "#eef4fb",
      "bord_hex": "#2563eb",
      "titre_hex": "#1e3a8a",
      "etiquette_hex": "#64748b",
      "texte_hex": "#111827",
      "etiquette": "Ajout · ce qu'a dit la prof",
      "titre": "Nerf fémoral",
      "texte": [
        { "t": "Ovale noir", "gras": true },
        { "t": ", « N. crural »." }
      ],
      "fleche": {
        "x": 0.6,
        "y": 0.3225,
        "points": [[0.66, 0.26], [0.63, 0.3]],
        "vers_surlignage": "s1",
        "couleur_hex": "#2563eb"
      },
      "parent": "g1"
    },
    {
      "cle": "b2",
      "type": "boite",
      "page": 3,
      "x": 0.715,
      "y": 0.3,
      "largeur": 0.24,
      "hauteur": 0.08,
      "couleur": "rouge",
      "fond": "transparent",
      "titre": "Artère fémorale",
      "texte": [
        { "t": "Latérale à la veine.\nPouls palpable ici (ilio‑fémoral)." }
      ],
      "fleche": {
        "vers_surlignage": "s1"
      },
      "parent": "g1"
    },
    {
      "cle": "b3",
      "type": "boite",
      "page": 2,
      "x": 0.55,
      "y": 0.15,
      "largeur": 0.3,
      "hauteur": 0.07,
      "couleur": "jaune-franc",
      "texte": [
        { "t": "Atlas", "gras": true },
        { "t": " : pas de corps vertébral, " },
        { "t": "à retenir", "italique": true },
        { "t": "." }
      ],
      "fleches": [
        {
          "vers_surlignage": "s2",
          "couleur_hex": "#b45309"
        },
        {
          "x": 0.5,
          "y": 0.5,
          "courbe": true,
          "points": [[0.6, 0.35]]
        }
      ]
    }
  ]
}
```

## Vérification (10/12)

- `npx vitest run tests/import-annotations` : 12 tests (lecture, aperçu, avertissements, import, aller-retour export →
  import de l'exemple et d'annotations faites à la main, décalage de pages, groupes, flèches qui suivent un contour).
- Banc navigateur (Vite sans Supabase, base locale) sur un PDF de 4 pages : import de l'exemple décalé de +112 pages
  (décalage trouvé et proposé), rendu, déplacement du groupe (sous-boîtes suivent), Annuler / Rétablir de l'import
  entier, contour déplacé (la flèche suit), export → « Retirer cet import » → réimport : enregistrements identiques
  (aux id près) et même rendu, groupement Maj+clic puis Dégrouper, export PDF annoté (contour pointillé dessiné).
