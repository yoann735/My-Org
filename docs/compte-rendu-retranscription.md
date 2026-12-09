# Compte rendu — Retranscrire un passage non transcrit (08/12/2026)

**Cas réel** : la connexion tombe pendant le cours et ne revient pas avant « Arrêter ». Le texte s'arrête, mais l'audio est
enregistré sur l'appareil (30 jours). Avant : passage perdu (« Audio non transcrit (hors ligne à l'arrêt) », et la marque ne
couvrait que les 2 dernières minutes).

## Ce qui change
- **Bandeau dans la session (ouverte en lecture)** : « Passage non transcrit (00:38 · 2 min) — l'audio est sur cet appareil. [Retranscrire] ».
  Un clic renvoie l'audio local à Deepgram ; le texte revient à sa place, la marque du trou disparaît. Progression + Annuler.
  Repérage (`passagesNonTranscrits.js`, pur) : trou marqué étendu jusqu'au dernier texte validé, textes « incertains », > 90 s
  sans texte avant une reprise ou en fin de session ; seulement là où l'audio est sur cet appareil ; jamais deux fois (`session.retranscrit`).
- **Bonne page** : le moteur note la page affichée à chaque instant (`historiquePages.js`), rangée dans la session
  (`pagesLecteur`). Le texte rattrapé (après une coupure, ou retranscrit) va sur la page affichée quand il a été DIT.
- Échange Deepgram (`retranscription.js`) : même jeton/réglages que le direct, KeepAlive toutes les 3 s, **CloseStream** puis
  attente de la fermeture ; si Deepgram n'a pas tout rendu, rien n'est rangé (on peut réessayer).

## Tests
- Unitaires : `tests/retranscription` (8), `tests/historique-pages` (3) — verts. Suite complète : 2 échecs anciens inchangés.
- Banc de bout en bout `scripts/tests-transcription-fiable/t-retranscription.mjs` (cours joué comme micro, coupure 2 min 30,
  Arrêter hors ligne, Retranscrire) avec le faux Deepgram : **347 mots perdus → 5 à 16**, lignes rangées pages 1 puis 3, plus
  rien de proposé ensuite. Les pertes restantes tombent toujours aux mêmes endroits du fichier : le faux Deepgram reconnaît
  par l'énergie du son et se trompe sur l'audio compressé (le même passage envoyé brut : 0 perdu).
- **Vrai Deepgram** (passage de 2 min 30 envoyé comme l'app) : 3 mots manqués sur 347 (erreurs de reconnaissance).
  Les deux bugs trouvés ainsi sont corrigés : fermeture NET-0001 pendant l'attente (KeepAlive) et fin rendue trop tôt
  avec Finalize (CloseStream).
- Non fait : parcours complet dans l'app contre le vrai Deepgram (la source audio du banc ne captait plus en mode réel).

## Suite (08/12 soir) — Accueil › « À retranscrire » + défilement du transcript
- **Onglet « À retranscrire »** à côté de « Mes J · École » (`transcription/ARetranscrire.jsx`) : tous les cours de CET appareil
  dont un passage n'a pas été transcrit, durée, état ; **« Tout retranscrire (n) »** en un clic, ou un par un.
- **File en arrière-plan** (`transcription/fileRetranscription.js`) : un cours après l'autre, hors des écrans ; on utilise l'app
  pendant ce temps, une pastille en bas à gauche montre la progression (Annuler). Le bandeau d'une session passe par la même file.
  Elle s'arrête si la page est rechargée ; relancer reprend ce qui reste. Liste rapide : clés de l'audio seulement (`plagesAudio`).
- Contrôle de couverture assoupli : refus seulement s'il manque > 15 s et > 10 % (un silence final reste sans résultat).
- **Bug du transcript en direct** (texte qui disparaît en remontant) : la fenêtre de lignes rendues ne suivait le défilement
  qu'au prochain `requestAnimationFrame` (retardé par le navigateur, au doigt notamment) → zones vides. Elle suit maintenant
  dès l'événement scroll et lit la position réelle à chaque rendu ; rendu complet jusqu'à 400 lignes, ± 2400 px au-delà.
  Mesure (liste seule, 900 lignes + texte en direct, images retardées) : 107 images vides sur 120 avant → **0**.
- Banc `t-file-accueil.mjs` (2 cours coupés hors ligne, « Tout retranscrire », départ immédiat vers la Bibliothèque) :
  **tout vert, 0 mot perdu sur 296 et 237**, pastille visible ailleurs, onglet vide ensuite. Le faux Deepgram cherche désormais
  sa position dans tout le fichier pour une nouvelle connexion (il ne cherchait qu'autour du dernier mot : cause des 5-16
  « pertes » du premier banc). Captures : `docs/img/retranscription/`.
- Non vérifié sur un vrai iPad (défilement au doigt réel).

## 09/12/2026 — coupures Deepgram sur les longs passages (1011 « No audio received recently »)

**Constat.** Sur un vrai cours (47 min à retranscrire), Deepgram coupait. Reproduit sur le vrai Deepgram avec 10 min de
banc envoyées en accéléré (30×) : coupure (1006) au bout de 37 s, 51 mots rendus sur 1 372. Le flux en direct de Deepgram
ne digère pas un envoi beaucoup plus rapide que son traitement. Autre facteur : en arrière-plan, les minuteurs de l'onglet
sont ralentis (jusqu'à 1 / min), ce qui privait Deepgram de KeepAlive plus de 10 s.

**Correction** (`retranscription.js`) :
- envoi asservi au traitement : jamais plus de 20 s d'audio en avance sur ce que Deepgram a rendu. Vrai Deepgram :
  10 min passent en 7 min 45, sans coupure ni perte ;
- long passage découpé en morceaux de 5 min (`decouper`), 3 traités en parallèle, chacun rangé dès qu'il est fini
  (`fusionner` rogne le trou marqué : le reste reste proposé) ;
- un morceau coupé est relancé automatiquement (3 essais) ;
- horloge dans un Worker (KeepAlive et attentes) : pas ralentie quand l'onglet est en arrière-plan.

**Durée.** Environ 1,3 fois plus rapide que le temps réel par connexion, 3 connexions en parallèle : 1 h 30 de cours
prend environ 25 min.

**Vérifié.** Tests unitaires (découpage, rangement par morceaux) ; banc `t-file-accueil` vert ; vrai Deepgram sur 10 min
(script isolé). **Non vérifié :** un passage de plus d'une heure contre le vrai Deepgram, et un iPad réel.
