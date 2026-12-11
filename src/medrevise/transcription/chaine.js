/* ============================================================
   MedRevise — TRANSCRIPTION EN DIRECT : JOURNAL ET ÉTAT DE LA CHAÎNE
   (03/12/2026, docs/compte-rendu-transcription-fiable.md)

   La chaîne : Son → Capture → Réseau → Service (Deepgram) → Qualité → Sauvegarde.

   1) JOURNAL HORODATÉ de toute la chaîne (en mémoire, 30 000 derniers événements ≈ 8 h de cours) :
      capture (ouverture, fin de piste, relance), WebSocket (ouverture, fermeture + code, coupure),
      KeepAlive, jeton (demande, renouvellement, échec), reconnexions, erreurs Deepgram (dont
      NET-0001), sauvegarde du texte et de l'audio, et un BILAN toutes les 10 s (niveau audio
      reçu, blocs reçus/envoyés, cadence des résultats, confiance moyenne, octets en attente).
      Jamais de jeton ni de clé. Inclus dans « Exporter un diagnostic » (lib/diagnosticExport.js).

   2) LES 6 PASTILLES : `calculerPastilles(m, now)` est une fonction PURE des mesures relevées par
      le moteur (engine.js#mesuresChaine). Chaque pastille dit vert / orange / rouge — ou gris
      quand il n'y a RIEN à mesurer (jamais de faux vert : un vert exige une mesure récente).
   ============================================================ */

const MAX = 30000;
export const journalChaine = [];
/** Note un événement : `k` (genre), puis des champs simples. Jamais de jeton. */
let ecouteurJournal = null; // (11/12) journal gardé par session (journalSession.js), posé par le moteur
export function definirEcouteurJournal(fn) { ecouteurJournal = fn; }
export function noterChaine(k, champs = {}) {
  const e = { t: Date.now(), k, ...champs };
  journalChaine.push(e);
  if (journalChaine.length > MAX) journalChaine.splice(0, journalChaine.length - MAX);
  if (ecouteurJournal) { try { ecouteurJournal(e); } catch (x) { /* journal seulement */ } }
}
export function viderJournalChaine() { journalChaine.length = 0; }

/* ---------------- seuils (réglés sur les bancs, voir le compte rendu § 5) ---------------- */
export const SEUILS = {
  sonOrangeMs: 8000, // aucun son au-dessus du bruit depuis 8 s → orange
  sonRougeMs: 60000, // … depuis 1 min → rouge
  blocRougeMs: 2000, // aucun bloc audio de la capture depuis 2 s → capture bloquée
  relanceRecenteMs: 60000, // une relance de capture reste signalée (orange) 1 min
  recoRougeMs: 10000, // sans connexion depuis 10 s → rouge
  recoFenetreMs: 5 * 60000, // reconnexions comptées sur 5 min…
  recoInstable: 2, // …à partir de 2 : « Wi-Fi instable »
  attenteOrangeS: 3, // plus de 3 s d'audio coincées dans le socket → orange
  muetServiceMs: 10000, // de l'audio part, rien ne revient depuis 10 s → service rouge
  erreurRecenteMs: 2 * 60000, // une erreur / fermeture inattendue reste signalée 2 min
  silencieuxRougeMs: 2 * 60000, // (11/12) garde-fou « voix sans mots » : Service reste rouge 2 min après l'incident
  qualiteFenetreMs: 30000, // confiance moyenne des 30 dernières secondes
  qualiteMotsMin: 8, // en dessous : pas assez de parole pour juger (gris)
  qualiteOk: 0.8, // ≥ 0,80 vert
  qualiteBas: 0.65, // 0,65–0,80 orange, < 0,65 rouge
  sauvegardeAttenteMs: 5000, // écriture en attente depuis 5 s → orange
  sauvegardeEchecMs: 60000, // un échec d'écriture reste rouge 1 min (si rien n'a réussi depuis)
};

const fr = (x, n = 2) => x.toFixed(n).replace('.', ',');
export function duree(ms) {
  const s = Math.max(0, Math.round(ms / 1000));
  if (s < 60) return `${s} s`;
  const m = Math.floor(s / 60), r = s % 60;
  return r ? `${m} min ${String(r).padStart(2, '0')}` : `${m} min`;
}
export function octetsLisibles(o) {
  if (!Number.isFinite(o) || o <= 0) return '0 o';
  if (o < 1024) return `${o} o`;
  if (o < 1024 * 1024) return `${fr(o / 1024, 0)} Ko`;
  if (o < 1024 * 1024 * 1024) return `${fr(o / 1024 / 1024, 1)} Mo`;
  return `${fr(o / 1024 / 1024 / 1024, 2)} Go`;
}

export const PASTILLES = [
  { cle: 'son', nom: 'Son' },
  { cle: 'capture', nom: 'Capture' },
  { cle: 'reseau', nom: 'Réseau' },
  { cle: 'service', nom: 'Service' },
  { cle: 'qualite', nom: 'Qualité' },
  { cle: 'sauvegarde', nom: 'Sauvegarde' },
];

const P = (couleur, raison) => ({ couleur, raison });

/**
 * @param {object} m mesures (engine.js#mesuresChaine) — toutes les dates en ms (Date.now())
 * @param {number} now
 * @returns {{ son, capture, reseau, service, qualite, sauvegarde }} chacune { couleur: 'vert'|'orange'|'rouge'|'gris', raison }
 */
export function calculerPastilles(m, now = Date.now()) {
  const actif = m.phase === 'live' || m.phase === 'paused';
  const out = {};
  if (!actif) {
    for (const { cle } of PASTILLES) out[cle] = P('gris', m.phase === 'starting' ? 'Démarrage…' : 'Aucune session en cours.');
    return out;
  }
  const perdue = m.capture.etat === 'perdue';

  /* SON */
  if (m.phase === 'paused') out.son = P('gris', 'En pause : le son n’est pas envoyé.');
  else if (perdue) out.son = P('rouge', 'Aucun son : la capture est arrêtée.');
  else {
    const sil = now - (m.dernierSon || m.debut || now);
    if (sil >= SEUILS.sonRougeMs) out.son = P('rouge', `Aucun son reçu depuis ${duree(sil)} : micro coupé, ou cours en pause ?`);
    else if (sil >= SEUILS.sonOrangeMs) out.son = P('orange', `Aucun son reçu depuis ${duree(sil)}.`);
    else out.son = P('vert', `Son reçu (niveau ${Math.round(Math.min(1, (m.niveau || 0)) * 100)} %).`);
  }

  /* CAPTURE */
  const sansBloc = now - (m.dernierBloc || m.debut || now);
  if (perdue) out.capture = P('rouge', m.capture.raison || 'La capture du son est arrêtée.');
  else if (m.capture.etat === 'relance') out.capture = P('orange', m.capture.raison || 'Capture en cours de relance…');
  else if (sansBloc >= SEUILS.blocRougeMs) out.capture = P('rouge', `Aucun bloc audio depuis ${duree(sansBloc)} : capture bloquée.`);
  else if (m.capture.relanceeA && now - m.capture.relanceeA < SEUILS.relanceRecenteMs) out.capture = P('orange', `Capture relancée il y a ${duree(now - m.capture.relanceeA)}${m.capture.raisonRelance ? ' (' + m.capture.raisonRelance + ')' : ''}.`);
  else out.capture = P('vert', `Capture active : ${m.capture.libelle || 'source audio'}.`);

  /* RÉSEAU */
  const recos = (m.reconnexions || []).filter((t) => now - t < SEUILS.recoFenetreMs).length;
  const attenteS = (m.ws.octetsEnAttente || 0) / 32000;
  if (m.enLigne === false) out.reseau = P('rouge', `Hors ligne depuis ${duree(now - (m.horsLigneDepuis || now))}.`);
  else if (m.ws.etat !== 'open') {
    const d = now - (m.ws.depuis || now);
    out.reseau = d >= SEUILS.recoRougeMs ? P('rouge', `Pas de connexion depuis ${duree(d)}.`) : P('orange', `Reconnexion en cours (${duree(d)}).`);
  } else if (attenteS > SEUILS.attenteOrangeS) out.reseau = P('orange', `Envoi en retard : ${fr(attenteS, 0)} s d’audio en attente.`);
  else if (recos >= SEUILS.recoInstable) out.reseau = P('orange', `Wi-Fi instable : ${recos} reconnexions en 5 min.`);
  else out.reseau = P('vert', recos ? `Connexion rétablie (1 reconnexion en 5 min).` : 'Connexion stable.');

  /* SERVICE (Deepgram) */
  const err = m.service.derniereErreur;
  const errRecente = err && now - err.t < SEUILS.erreurRecenteMs;
  const sil = m.service.silencieux;
  if (m.service.fatal) out.service = P('rouge', m.service.fatal);
  else if (sil && now - sil.t < SEUILS.silencieuxRougeMs) out.service = P('rouge', `${sil.raison} (il y a ${duree(now - sil.t)}).`);
  else if ((m.service.jetonEchecs || 0) >= 2) out.service = P('rouge', `Jeton refusé (${m.service.jetonEchecs} échecs de suite)${m.service.jetonMessage ? ' : ' + m.service.jetonMessage.replace(/[.\s]+$/, '') : ''}.`);
  else if (m.ws.etat !== 'open') out.service = errRecente ? P('orange', `${err.texte} (il y a ${duree(now - err.t)}).`) : P('gris', 'Inconnu tant que la connexion est coupée.');
  else if (m.phase === 'live' && !perdue && now - (m.dernierAudioEnvoye || 0) < 2000 && now - Math.max(m.dernierMessage || 0, m.ws.depuis || 0) >= SEUILS.muetServiceMs) {
    out.service = P('rouge', `Deepgram ne répond plus depuis ${duree(now - Math.max(m.dernierMessage || 0, m.ws.depuis || 0))}.`);
  } else if (errRecente) out.service = P('orange', `${err.texte} (il y a ${duree(now - err.t)}).`);
  else if (m.rejeu && m.rejeu.enCours) out.service = P('orange', `Rattrapage de ${duree(m.rejeu.secondes * 1000)} d’audio en cours.`);
  else if (m.dernierMessage && now - m.dernierMessage < 15000) out.service = P('vert', `Deepgram répond (dernier message il y a ${duree(now - m.dernierMessage)}).`);
  else if (m.phase === 'paused') out.service = P('vert', 'Connexion gardée ouverte pendant la pause (KeepAlive).');
  else out.service = P('gris', 'Pas encore de réponse de Deepgram.');

  /* QUALITÉ — confiance moyenne des 30 dernières secondes (pondérée par les mots) */
  const fen = (m.confiances || []).filter((c) => now - c.t < SEUILS.qualiteFenetreMs);
  const nMots = fen.reduce((s, c) => s + c.n, 0);
  if (nMots < SEUILS.qualiteMotsMin) out.qualite = P('gris', 'Pas assez de parole sur 30 s pour juger.');
  else {
    const moy = fen.reduce((s, c) => s + c.conf * c.n, 0) / nMots;
    if (moy >= SEUILS.qualiteOk) out.qualite = P('vert', `Confiance moyenne ${fr(moy)} sur 30 s.`);
    else if (moy >= SEUILS.qualiteBas) out.qualite = P('orange', `Confiance moyenne basse (${fr(moy)}) : salle bruyante ?`);
    else out.qualite = P('rouge', `Confiance très basse (${fr(moy)}) : son inaudible ou trop faible ?`);
  }

  /* SAUVEGARDE — texte (IndexedDB) et audio local */
  const s = m.sauvegarde;
  if (s.dernierEchec && (!s.dernierOk || s.dernierOk < s.dernierEchec.t) && now - s.dernierEchec.t < SEUILS.sauvegardeEchecMs) out.sauvegarde = P('rouge', `Échec d’écriture du texte : ${s.dernierEchec.message}.`);
  else if (s.enAttenteDepuis && now - s.enAttenteDepuis >= SEUILS.sauvegardeAttenteMs) out.sauvegarde = P('orange', `Écriture du texte en attente depuis ${duree(now - s.enAttenteDepuis)}.`);
  else if (m.audio && m.audio.echec && now - m.audio.echec.t < SEUILS.sauvegardeEchecMs) out.sauvegarde = P('orange', `Audio local non enregistré (${m.audio.echec.message}) : le texte, lui, est sauvé.`);
  else if (!s.dernierOk) out.sauvegarde = P('gris', 'Rien à sauver pour l’instant.');
  else out.sauvegarde = P('vert', `Texte sauvé il y a ${duree(now - s.dernierOk)}${m.audio && m.audio.octets ? ` · audio local ${octetsLisibles(m.audio.octets)}` : ''}.`);
  return out;
}
