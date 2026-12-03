# Compte rendu — transcription en direct fiable (03/12/2026)

## Causes trouvées (journal de la chaîne, `Exporter un diagnostic` → `transcriptionChaine.journal`)
| Symptôme | Cause exacte dans l'ancien code |
|---|---|
| Arrêt complet, il fallait relancer le partage | La fin de piste (partage arrêté, micro débranché) appelait `echec()` : session en erreur. Journal : `capture-fin … source: micro` puis état `error (Le micro s’est arrêté (débranché ?).)`. |
| Arrêt qui ne repart qu'en rafraîchissant | KeepAlive et chiens de garde cadencés par les blocs audio : si l'AudioContext se suspend, plus rien ne part → NET-0001 en boucle, aucune relance. Aucun délai max pour une WebSocket bloquée en ouverture. |
| « trop incertain » | À chaque coupure, le texte provisoire était figé en segment `uncertain` et `couvertJusqua` avancé : l'audio correspondant n'était jamais renvoyé. |
| Trous « Audio non transcrit » | Tampon mémoire limité à 120 s : au-delà, l'audio de la coupure était perdu. |
| Texte mal sauvé sans alerte | `ecrireSession(...).catch(() => {})` avalait les erreurs. |

## Ce qui change
- Une horloge Web Worker (`pouls.js`, 500 ms, non bridée onglet caché) pilote KeepAlive (toutes les 4 s de silence), chiens de garde, reconnexion (0, 1, 2, 4, 8, 10 s max, nouveau jeton à chaque fois) et pastilles.
- Tout l'audio est enregistré localement (`audioLocal.js`, IndexedDB `medrevise-audio`, Opus 24 kb/s, morceaux de 10 s horodatés liés à la session) : **≈ 11 Mo par heure** (mesuré : 76 Ko pour 25 s). Purge auto de l'audio seul après 30 jours. Espace affiché dans Réglages → « Audio des transcriptions ».
- À la reconnexion, l'audio du trou est relu depuis l'enregistrement local et renvoyé au flux : le texte retombe à sa place ; les provisoires sont remplacés par le texte définitif.
- Partage arrêté / micro débranché : bandeau + bouton « Reprendre » ; micro rebranché ou changé : reprise automatique ; marque « reprise à HH:MM ».
- 6 pastilles (Son · Capture · Réseau · Service · Qualité · Sauvegarde) dans l'en-tête du transcript, infobulle + toucher = raison en une phrase. Qualité = confiance moyenne 30 s (vert ≥ 0,80, rouge < 0,65).

## Résultats (Chrome non headless, audio de cours de 2 h au texte connu, faux Deepgram fidèle qui rend le vrai texte de l'audio reçu)
| Scénario | Avant : mots perdus | Après : mots perdus |
|---|---|---|
| Témoin sans incident | 0 / 228 | 0 / 227 |
| Coupure 5 s | 0 / 221 (1 incertain) | 0 / 221 |
| Coupure 30 s | 10 / 286 | 0 / 286 |
| Coupure 2 min | 1 / 475 + 1 trou | 1 / 475, aucun trou |
| Jeton expiré / erreur Deepgram / jeton en panne 20 s | repart | repart seule, 0 perdu |
| Micro débranché puis rebranché | **session arrêtée en erreur** | reprise automatique, 0 perdu |
| Partage arrêté puis repris | **session arrêtée en erreur** | « Reprendre », 0 perdu |
| Confiance basse simulée (0,72 puis 0,5) | — | Qualité orange puis rouge, puis vert au retour |

**Vrai Deepgram, 5 min avec coupure réseau de 15 s** : reconnexion dès le retour du réseau (nouveau jeton en 0,4 s), rejeu de 22 s d'audio, rattrapage en 15 s, aucun trou ni incertain ; confiance 0,97-0,99. Les 18 écarts sur 599 mots sont des erreurs de reconnaissance (« cœur », « His »…), pas des pertes.

## Non fait / doutes
- Silence 60 s : premier passage 18 perdus avant / 3 après ; second passage ≈ 90 dans les deux versions, très probablement un artefact du faux Deepgram (non prouvé).
- Non testés à la demande de Yoann (tests longs arrêtés) : onglet caché 20 min, session de 2 h, interface tablette/téléphone (`t-interface.mjs` prêt), non-régression diapos/synchro au banc. Build vert, tests unitaires 396/398 (2 échecs anciens connus).

Banc : `scripts/tests-transcription-fiable/` (gen-audio, faux-deepgram-fidele, t-scenarios, t-interface, rapport, relais-jeton).
