# État des lieux — transcription, export, chrono (11/12/2026)

Lecture seule : aucun code, aucune donnée, rien dans Supabase n'a été modifié. Les données ont été lues sur une **copie** du
dossier IndexedDB d'Aside (`Default/IndexedDB/https_my-org-blue.vercel.app_0.*`, copiée le 11/12 vers 11 h 35), hors du dépôt.
La copie contenait plusieurs versions de chaque session (journal LevelDB) : seule la dernière a été gardée (171 → 96 sessions).

## 0. En bref
- **Livré** : export par matière, suivi automatique des diapos + défilement, bug du texte qui disparaît.
- **Partiellement livré** : transcription fiable (code et banc livrés ; tests longs non faits ; **3 arrêts silencieux réels**, voir § 2).
- **Pas commencé** : précision « 2a » (modèle par matière, mots prioritaires qui suivent la diapo, rattrapage Mistral, banc) et
  chrono travail/pause.
- Modèle utilisé aujourd'hui : **`nova-3`** (général, `language=fr`), le même pour toutes les matières.
- Crédits Deepgram : **≈ 145,95 $** (≈ 507 h au tarif constaté), estimation de l'API (voir § 1.6).

## 1. Où en est le plan

| Chantier | Statut | Comptes-rendus | Commits |
|---|---|---|---|
| Transcription fiable (audio local, reconnexion avec rejeu, pastilles) | **Partiellement livré** | `compte-rendu-transcription-fiable.md`, `compte-rendu-retranscription.md` | 7aa025f, cd0ee6f, 7e9e95f ; retranscription 697f22f, 69192ca, 0d05643 |
| Export par matière pour Claude | **Livré** | `compte-rendu-export-matiere.md` | c151d39, 0b4e91f, 3106d61, 2df3ff8, 104b7b2 |
| Précision « 2a » | **Pas commencé** | — (`docs/banc-transcription.md` n'existe pas) | — |
| Chrono travail/pause | **Pas commencé** | — | — |
| Bug du texte qui disparaît dans le transcript | **Livré** | `compte-rendu-retranscription.md` (§ bug du transcript en direct) | 69192ca (107 images vides sur 120 → 0 au banc) |
| Suivi automatique des diapos et défilement | **Livré** | `compte-rendu-suivi-auto-diapos.md`, `compte-rendu-suivi-diapos-continu-et-defilement.md` | faed3c0, b9d0e5f, 1d0a3b1, e2b68e5, 9558035 (+ « sync auto » b3ab559…70f3835), fc6d241 |

### 1.1 Transcription fiable — ce qui reste ouvert
- Tests **non faits** (arrêtés à la demande, compte-rendu § « Non fait ») : onglet caché 20 min, session de 2 h, interface
  iPad/téléphone (`t-interface.mjs` prêt), non-régression diapos/synchro. **Silence de 60 s** : résultat non concluant
  (18 mots perdus avant / 3 après au 1er passage, ≈ 90 dans les deux versions au 2e, artefact probable du faux Deepgram, non prouvé).
- Retranscription : jamais validée contre le vrai Deepgram sur un passage > 1 h ni sur un vrai iPad.
- **Nouveau, vu dans les vraies données** (§ 2) : 3 sessions où le direct s'arrête sans aucune marque de coupure, l'audio
  continue d'être enregistré avec un niveau de voix normal, et la retranscription répond « aucune parole détectée » sur
  chaque morceau de 5 min : **≈ 2 h 50 de cours sans texte**.
- Le journal de la chaîne (bilans 10 s, reconnexions, erreurs) est **en mémoire seulement** (`chaine.js`, 30 000 événements) :
  il disparaît au rechargement. Aucune session passée n'a de journal lisible ; aucun « Exporter un diagnostic » n'a été trouvé.

### 1.2 Export par matière — ouvert
- Non testé sur un vrai iPhone/iPad (feuille de partage iOS réelle non vérifiée).
- Le téléphone n'a pas de Bibliothèque, donc pas d'entrée « Exporter… » (choix du 07/10).

### 1.3 Précision « 2a » — rien de livré, ce qui existe déjà
- **Modèle** : une seule constante, `src/medrevise/transcription/engine.js:65`
  `PARAMS_DEEPGRAM = 'model=nova-3&language=fr&interim_results=true&smart_format=true&punctuate=true'`, utilisée par le direct
  et la retranscription (`retranscription.js:67`). Pas de choix par matière.
- **Mots prioritaires** : oui, envoyés (`keyterm=` un par terme, `keyterms.js`). Origine : `proposerTermesDetail` calcule
  **au début de la session** jusqu'à **50 termes** à partir du texte de **tout le PDF du cours** (texte natif + OCR, maquette et
  en-têtes retirés, rareté × fréquence), modifiables à la main ; plafond 100 mots. Mesuré sur les sessions : 50 termes dans
  18 des 24 sessions d'anatomie (de 24 à 86 dans les autres). **Ils ne suivent pas la diapo** : la liste ne change que si on la
  modifie à la main (`changerMotsCles` → message `Configure`, la brique technique existe donc).
- **Mistral** : aucune ligne de code ni de doc ne mentionne Mistral. MISTRAL_API_KEY : **présence non vérifiable** — le
  connecteur Vercel ne voit pas le projet `my-org` (404 « Project not found », liste vide) et le CLI Vercel n'est pas installé.
  Même présente, elle ne serait utilisée nulle part.
- Bon à savoir pour la suite : d'après la documentation Deepgram, `nova-3-medical` gère le français **seulement en
  multilingue** (`model=nova-3-medical&language=multi`, 10 langues dont le français) ; le gain en français n'est pas
  publié séparément.

### 1.4 Chrono travail/pause
Aucun code (seul « chrono » présent : la durée de la transcription dans le panneau, `TranscriptPanel.jsx:1232`).

### 1.5 Suivi des diapos — ouvert
- PDF d'histologie réel non testé ; deux photos presque identiques peuvent garder la diapo actuelle (choix prudent).
- Défilement non vérifié au doigt sur un vrai iPad.

### 1.6 Crédits Deepgram (lecture de `POST /api/deepgram-credits`, 11/12 11:42)
`remainingUsd 145,95 $`, `spentUsd 54,06 $`, `hoursUsed 187,7 h`, `estimatedHoursLeft ≈ 507 h`, `source: usage-estimate`.
⚠ Ce n'est **pas** le solde réel : la clé n'a pas accès au solde, l'API calcule 200 $ (crédit initial par défaut) − heures × 0,0048 $/min.
(Pendant cette vérification, un appel à `/api/deepgram-token` est aussi parti par erreur : il ne délivre qu'un jeton temporaire,
rien n'a été transcrit ni facturé.)

## 2. Mes enregistrements (depuis l'enregistrement local, 03/12 20:38)

L'audio local existe pour 14 sessions (Opus 16 kHz, ≈ 12 h au total). « Reprises » = marques « reprise à … » ;
« Pertes réseau » = passages « Audio non transcrit (coupure réseau) ». Le **nombre de reconnexions n'est pas connu** : le
journal n'est pas conservé (§ 1.1). Les incidents visibles dans les données sont donc les pertes, les passages incertains et
les retranscriptions.

| Début (Paris) | Matière | Cours | Durée | Source | Audio local | Reprises | Pertes réseau | Passages incertains | Retranscrits « aucune parole » | Mots |
|---|---|---|---|---|---|---|---|---|---|---|
| 2026-12-04 08:38 | Raisonnement clinique | Cours 9 | 52 min | micro | non | 0 | 0 | 0 | 0 | 2087 |
| 2026-12-04 10:58 | Biologie | Axe 3 Communication cellulaire | 73 min | micro | oui (73 min) | 0 | 0 | 0 | 1 | 5556 |
| 2026-12-04 12:11 | Biologie | Axe 4 Trafic cellulaire et exportation A | 24 min | micro | oui (24 min) | 0 | 0 | 0 | 0 | 2230 |
| 2026-12-08 08:46 | Chimie biochimie | Biochimie(2 2)26 | 104 min | micro | oui (104 min) | 0 | 0 | 0 | 18 | 1520 |
| 2026-12-08 10:48 | Anatomie palpatoire | 3 4 Muscles du pied | 84 min | micro | oui (84 min) | 0 | 0 | 0 | 0 | 6308 |
| 2026-12-08 12:24 | Anatomie palpatoire | 6 1 Neuro Intro | 17 min | micro | oui (17 min) | 0 | 0 | 0 | 0 | 1641 |
| 2026-12-08 13:47 | Histologie | Les tissus cartilagineux | 49 min | micro | oui (49 min) | 0 | 0 | 0 | 10 | 123 |
| 2026-12-08 14:56 | Histologie | Les tissus osseux | 38 min | micro | oui (38 min) | 0 | 0 | 0 | 1 | 3401 |
| 2026-12-09 10:59 | Chimie biochimie | Biochimie(2 2)26 | 28 min | micro | oui (28 min) | 0 | 0 | 0 | 0 | 1894 |
| 2026-12-09 11:27 | Chimie biochimie | Biochimie (2 3) | 50 min | micro | oui (50 min) | 0 | 0 | 0 | 0 | 3273 |
| 2026-12-09 13:43 | Chimie biochimie | TD bio 9 dec | 87 min | micro | oui (87 min) | 0 | 0 | 0 | 7 | 2929 |
| 2026-12-11 08:51 | Biologie | Axe 4 Trafic cellulaire et exportation A | 72 min | micro | oui (72 min) | 0 | 0 | 0 | 0 | 4553 |
| 2026-12-11 10:55 | Anatomie palpatoire | 6 1 Neuro Intro | 37 min | onglet | oui (36 min) | 0 | 0 | 0 | 0 | 3761 |
| 2026-12-11 10:55 | Anatomie palpatoire | 6 1 Neuro Intro | 0 min | micro | oui (0 min) | 0 | 0 | 0 | 0 | 0 |
| 2026-12-11 11:32 | Anatomie palpatoire | 6 2 Plexus Lombaire | 0 min | onglet | oui (2 min) | 0 | 0 | 0 | 0 | 0 | (en cours lors de la copie)

Constats :
- Aucune coupure réseau ni passage incertain depuis le 04/12 (avant le 03/12, sur 81 sessions : 500 pertes réseau et 338 passages incertains).
- **Arrêts silencieux** (aucun mot validé après un instant, aucune marque de coupure, l'audio continue) :
  Biochimie 08/12 08:46 après 14 min (90 min sans texte), Tissus cartilagineux 08/12 13:47 après 1 min (48 min),
  TD bio 09/12 13:43 après 54 min (33 min). Sur ces passages, l'audio local garde un niveau de voix normal
  (90e centile −17 à −21 dBFS, écart voix/bruit 23-25 dB, identique aux passages transcrits), mais chaque morceau
  retranscrit (≈ 5 min) est marqué « aucune parole détectée ». Cause non établie (journal absent) ; à reproduire en priorité.
- Raisonnement clinique du 04/12 : pas d'audio sur cet appareil (probablement enregistré sur un autre appareil).
- 11/12 10:55 : la session « micro » de 0 min est un essai doublon de la session « onglet ».

## 3. Qualité réelle par matière

### 3.1 Ce qui est mesurable — et ce qui ne l'est pas
**La confiance Deepgram n'est enregistrée nulle part** : les segments ne gardent que `{t0, t1, text, status, page}` ; la
confiance par mot ne sert qu'à la pastille « Qualité » (30 dernières secondes, en mémoire) et aux bilans du journal (en mémoire).
Donc **confiance moyenne, part des mots < 0,65 et < 0,80 : non mesurables sur les données existantes.** Les obtenir
demanderait de rejouer l'audio local (≈ 12 h, de l'ordre de 3 $ au tarif Deepgram préenregistré) : non fait, car cela
dépense des crédits et la clé n'existe que côté serveur.

Indicateurs mesurés à la place, sur toutes les sessions (07/10 → 11/12, sessions de plus de 200 mots) :
- passages « incertains » (texte provisoire figé à une coupure) ;
- audio perdu sur coupure réseau ;
- débit = mots ÷ durée des segments validés ;
- bruit de fond / voix = 10e / 90e centile du niveau (dBFS, fenêtres de 20 ms) de l'audio local, micro seulement
  (l'audio « onglet » a des silences numériques à −112 dB : écart non significatif) ;
- erreurs de vocabulaire : formes entendues comparées aux mots-clés tirés des diapos du cours (§ 3.2).

| Matière | Sessions | Heures | Mots | Mots en passages incertains | Audio perdu (coupures) | Débit médian (mots/min de parole) | Micro : bruit de fond / voix / écart | Sources |
|---|---|---|---|---|---|---|---|---|
| Anatomie palpatoire | 21 | 19.3 | 96664 | 0.27 % | 21 min | 133 | -47.6 / -18.5 / 29.1 dB (2 s.) | 8 micro, 13 onglet |
| Chimie biochimie | 15 | 18.2 | 77842 | 1.11 % | 56 min | 124 | -45.8 / -20.2 / 25.5 dB (4 s.) | 13 micro, 2 onglet |
| Biologie | 10 | 11.6 | 62374 | 0.07 % | 4 min | 126 | -45.4 / -18.5 / 26.9 dB (3 s.) | 9 micro, 1 onglet |
| Histologie | 8 | 9.1 | 59237 | 0.00 % | 0 min | 134 | -43.0 / -19.3 / 23.7 dB (1 s.) | 2 micro, 6 onglet |
| Epistémiologie & logique | 6 | 9.0 | 45637 | 0.00 % | 0 min | 138 | — (pas d’audio local) | 2 micro, 4 onglet |
| Éthique & déontologie | 5 | 8.1 | 50589 | 0.02 % | 16 min | 159 | — (pas d’audio local) | 1 micro, 4 onglet |
| Communication Professionnelle | 4 | 7.7 | 49997 | 0.00 % | 27 min | 191 | — (pas d’audio local) | 1 micro, 3 onglet |
| Raisonnement clinique | 5 | 7.3 | 46855 | 0.08 % | 7 min | 199 | — (pas d’audio local) | 3 micro, 2 onglet |
| Epistémologie | 5 | 5.7 | 22014 | 1.07 % | 70 min | 131 | — (pas d’audio local) | 5 micro, 0 onglet |
| Psychologie | 4 | 5.7 | 40785 | 0.00 % | 0 min | 158 | — (pas d’audio local) | 1 micro, 3 onglet |
| Anthropologie | 3 | 4.7 | 28495 | 0.03 % | 0 min | 145 | — (pas d’audio local) | 1 micro, 2 onglet |
| Biologie TD | 2 | 3.1 | 10228 | 0.61 % | 25 min | 138 | — (pas d’audio local) | 2 micro, 0 onglet |
| UE | 1 | 0.8 | 2936 | 0.00 % | 0 min | 157 | — (pas d’audio local) | 1 micro, 0 onglet |

(Matières à 1-2 sessions omises. Débits de Communication Professionnelle et Raisonnement clinique gonflés par des segments
diarisés très courts.)

### 3.2 Anatomie : les 30 mots les plus souvent mal compris
Méthode : chaque forme transcrite (103 000 mots d'anatomie) comparée aux mots-clés tirés des diapos de chaque cours
(`keyterms` de la session), puis contrôle manuel du contexte ; les simples accords (latéral/latérale) sont exclus.
Les flashcards d'anatomie n'ont pas été utilisées (non nécessaires : les diapos suffisaient à trancher chaque cas).

| # | Entendu | Attendu | Fois | Juste ailleurs |
|---|---|---|---|---|
| 1 | solaire(s) | soléaire | 44 | 2 |
| 2 | patela | patella | 41 | 4 |
| 3 | concile, condile(s), condyls, condial | condyle | 27 | 32 |
| 4 | innovation(s), ineration | innervation | 13 | 22 |
| 5 | calcanus (+ 3 variantes) | calcanéus | 13 | 18 |
| 6 | filulaire, filaire | fibulaire | 12 | 84 |
| 7 | facial (« du facial de la cuisse ») | fascia | 11 | 36 |
| 8 | gastronomiens, gastroclemien… (8 formes) | gastrocnémien | 10 | 33 |
| 9 | retinaclub, retinaculomes… (9 formes) | rétinaculum | 10 | 31 |
| 10 | thalus, tabus | talus | 10 | 11 |
| 11 | ciliaque, ociliaque, sacro-linique | (sacro-)iliaque | 10 | 53 |
| 12 | médical(e), médiatique | médial(e) | 10 | 243 |
| 13 | tubérocité, tubulosité | tubérosité | 8 | 41 |
| 14 | sacro-m | sacrum | 7 | 16 |
| 15 | neter, nether | Netter (atlas) | 7 | 1 |
| 16 | pellicules | pédicules | 7 | 4 |
| 17 | métatarsen, métatarbien… (6 formes) | métatarsien / métatarso-phalangien | 7 | 25 |
| 18 | troclée, trocanthère… | trochlée / trochanter | 5 | 6 |
| 19 | popite | poplité | 4 | 12 |
| 20 | tricepsoral | triceps sural | 3 | 1 |
| 21 | coradducteur | court adducteur | 3 | — |
| 22 | sagittaire | sagittal | 3 | — |
| 23 | postal (« cutané postal ») | postérieur | 3 | — |
| 24 | oblite | oblique | 3 | — |
| 25 | ronflements (« … lombaires ») | renflements | 3 | 3 |
| 26 | fémorel(les) | fémoral(e) | 3 | 170 |
| 27 | gluten, glutheale | glutéal | 3 | 13 |
| 28 | corps cérébral | corps vertébral | 2 | — |
| 29 | talo-crumale, talo-curale | talo-crurale | 2 | 2 |
| 30 | plexus bancaire, brachiel | plexus brachial | 2 | — |

### 3.3 Anatomie : bruit, débit ou vocabulaire ? → **vocabulaire**
- **Pas le bruit** : au micro, l'anatomie a le meilleur écart voix/bruit (29,1 dB, contre 25,5 en chimie et 23,7 en
  histologie). Et les erreurs ci-dessus sont **plus fréquentes sur l'audio d'onglet**, propre et numérique (3,5 erreurs pour
  1 000 mots sur 13 sessions) **que sur le micro en amphi** (1,3 / 1 000 sur 8 sessions).
- **Pas le débit** : 133 mots/min, comme l'histologie (134) et la biologie (126) ; la chimie (124) a plus de passages
  incertains, mais à cause des coupures d'avant le 03/12.
- **Le vocabulaire** : les erreurs tombent sur des termes précis, de façon systématique (« soléaire » : 44 faux, 2 justes ;
  « patella » : 41 faux, 4 justes), y compris quand le terme **était** dans les mots-clés envoyés (« soléaire »,
  « calcanéus », « fibulaire », « gastrocnémien » dans « 3 3 Muscles de la jambe » ; « innervation » dans « Muscles de la
  cuisse »). « patella » et « talus » n'y figuraient pas : la liste de 50 termes pour tout le cours en laisse passer.

### 3.4 Trois extraits de 10 min pour le banc (audio local présent)
| Usage | Session | Début de l'extrait | Pourquoi |
|---|---|---|---|
| Amphi d'anatomie au micro | 3 4 Muscles du pied (08/12, micro) | **08/12 11:58** (≈ 70 min après le début) | fenêtre la plus chargée en erreurs de vocabulaire (12 sur 867 mots) ; bruit de fond −47 dBFS. L'anatomie au micro n'est pas vraiment « bruyante » : aucun extrait plus bruité n'existe |
| Chimie | Biochimie (2 3) (09/12, micro) | **09/12 11:37** | écart voix/bruit le plus faible des passages transcrits (21,2 dB), débit dense (946 mots) |
| Histologie | Les tissus osseux (08/12, micro) | **08/12 15:16** | passage le plus dense (1 177 mots), écart 23,9 dB |

En plus, pour reproduire l'arrêt silencieux : Biochimie(2 2) du 08/12 à partir de **09:00** (audio de voix sans texte).
L'audio est purgé automatiquement après 30 jours : ces extraits disparaissent à partir du 07-08/01/2027.

## 4. Méthode et limites
- Lecture : `ccl_chromium_reader` (IndexedDB) et `libopus` sur la copie ; scripts et résultats dans un dossier temporaire
  hors du dépôt ; aucun son n'a été joué.
- Correspondance session → matière par le cours (`fiches`). Durées = `durationS` de la session.
- Le contrôle des 30 erreurs repose sur le texte des diapos via les mots-clés, pas sur une écoute de l'audio.
