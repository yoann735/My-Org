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
