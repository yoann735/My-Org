/* ============================================================
   MedRevise — RETRANSCRIRE UN PASSAGE NON TRANSCRIT (08/12/2026, docs/compte-rendu-retranscription.md).

   POURQUOI. Une coupure réseau qui dure jusqu'à « Arrêter » laisse un passage sans texte (« Audio non transcrit (hors
   ligne à l'arrêt) »), alors que l'audio, lui, est enregistré sur l'appareil (audioLocal.js, 30 jours). Ici, sur une
   session TERMINÉE ouverte en lecture : on repère ces passages, on relit leur audio local et on l'envoie à Deepgram
   (même service, mêmes réglages, même jeton que le direct) ; le texte revient à sa place dans la session, chaque ligne
   sur la page affichée quand elle a été dite.

   PASSAGES (trousARetranscrire, pur) — seulement là où de l'audio est enregistré sur cet appareil :
   - un trou marqué (`status: 'gap'`, hors marque de reprise), étendu en arrière jusqu'à la fin du dernier texte validé
     (le tampon mémoire ne marque que ses 2 dernières minutes : le début de la coupure n'a pas de marque) ;
   - un texte « incertain » (provisoire jamais validé) ;
   - avant une marque de reprise, ou en fin de session : plus de 90 s d’audio sans aucun texte validé (onglet fermé ou
     appli plantée hors ligne : rien n'a pu marquer le trou) ;
   - jamais deux fois : un passage déjà retranscrit est rangé dans `session.retranscrit` [[t0, t1], …].
   ============================================================ */
import { PARAMS_DEEPGRAM, obtenirJeton } from './engine.js';
import { parametresKeyterms } from './keyterms.js';
import { lireAudio, plagesAudio, protegerAudio } from './audioLocal.js';
import { lireSession, ecrireSession, viderEcritures } from './sessions.js';
import { putBackup, lireDocument } from '../lib/storage.js';
import { garderVersion } from '../lib/historiqueDoc.js';
import { pousser } from './synchro.js';
import { trousARetranscrire, fusionner, segmentsDuResultat, decouper } from './passagesNonTranscrits.js';

export { trousARetranscrire, fusionner, pagePourTemps, segmentsDuResultat, decouper, QUEUE_MIN_S } from './passagesNonTranscrits.js';

const SR = 16000;
const AVANCE_S = 20; // jamais plus de 20 s d'audio envoyées en avance sur ce que Deepgram a traité
const EN_PARALLELE = 3; // morceaux traités en même temps (une connexion chacun)
const ESSAIS = 3; // un morceau coupé est relancé automatiquement

/* POURQUOI L'ENVOI AU RYTHME DE DEEPGRAM (09/12/2026) : envoyé « en accéléré » (30×), le vrai Deepgram coupe au bout
   d'une trentaine de secondes sur un long passage (1006 / 1011 « No audio received recently ») et ne rend presque rien
   (constaté : 51 mots sur 1 372 pour 10 min). Envoyé au rythme de ce qu'il a déjà traité (≤ 20 s d'avance), 10 min
   passent en ~7 min 45 sans perte. D'où : envoi asservi aux résultats, plusieurs morceaux en parallèle pour aller plus
   vite, et une horloge dans un Worker — les minuteurs d'un onglet en arrière-plan sont ralentis (jusqu'à 1 / min), ce
   qui laissait Deepgram 10 s sans rien et le faisait couper. */

export class RetranscriptionAnnulee extends Error { constructor() { super('Retranscription annulée'); this.name = 'RetranscriptionAnnulee'; } }

/** Horloge non ralentie en arrière-plan : un Worker envoie un tic toutes les 100 ms (repli : setInterval). */
export function creerHorloge() {
  const attentes = new Set(), surTic = new Set();
  const tic = () => {
    const n = Date.now();
    for (const a of [...attentes]) if (n >= a.fin) { attentes.delete(a); a.ok(); }
    for (const f of [...surTic]) { try { f(n); } catch (e) { /* rien */ } }
  };
  let w = null, url = null, secours = null;
  try {
    url = URL.createObjectURL(new Blob(['setInterval(function(){postMessage(0)},100)'], { type: 'text/javascript' }));
    w = new Worker(url);
    w.onmessage = tic;
  } catch (e) { w = null; }
  secours = setInterval(tic, w ? 1000 : 100); // filet si le Worker est refusé
  return {
    attendre: (ms) => new Promise((ok) => attentes.add({ fin: Date.now() + ms, ok })),
    chaque: (f) => { surTic.add(f); return () => surTic.delete(f); },
    arreter() { try { w && w.terminate(); } catch (e) { /* rien */ } if (url) URL.revokeObjectURL(url); clearInterval(secours); for (const a of attentes) a.ok(); attentes.clear(); surTic.clear(); },
  };
}

/** Envoie l'audio local d'UN morceau à Deepgram, au rythme de son traitement ; rend les segments (sans page). */
export async function transcrirePassage(session, trou, { onCouvert = null, signal = null, horloge }) {
  const jeton = await obtenirJeton();
  if (!jeton.ok) throw new Error(jeton.message || 'Jeton Deepgram indisponible.');
  const url = (jeton.listen_url || 'wss://api.deepgram.com/v1/listen') + '?' + PARAMS_DEEPGRAM
    + ((session.keyterms || []).length ? '&' + parametresKeyterms(session.keyterms) : '')
    + (session.diarize ? '&diarize=true' : '');
  const sock = new WebSocket(url, ['bearer', jeton.access_token]);
  sock.binaryType = 'arraybuffer';
  const segments = [];
  let dernierMessage = Date.now(), erreur = null, ferme = false, couvert = 0;
  sock.onmessage = (ev) => {
    dernierMessage = Date.now();
    let msg; try { msg = JSON.parse(ev.data); } catch (e) { return; }
    if (msg.type === 'Error' || msg.err_code) { erreur = 'Erreur Deepgram : ' + String(msg.description || msg.err_msg || msg.err_code || 'inconnue').slice(0, 120); return; }
    if (msg.type !== 'Results') return;
    couvert = Math.max(couvert, (msg.start || 0) + (msg.duration || 0));
    onCouvert && onCouvert(couvert);
    if (msg.is_final) segments.push(...segmentsDuResultat(msg, trou.t0, { diarize: !!session.diarize }));
  };
  sock.onclose = (ev) => { ferme = true; if (!erreur && ev.code !== 1000) erreur = `Connexion à Deepgram perdue (${ev.code}${ev.reason ? ' ' + ev.reason : ''}).`; };
  await new Promise((ok, ko) => {
    const t = setTimeout(() => ko(new Error('Deepgram injoignable (hors ligne ?).')), 12000);
    sock.onopen = () => { clearTimeout(t); ok(); };
    sock.onerror = () => { clearTimeout(t); ko(new Error('Deepgram injoignable (hors ligne ?).')); };
  });
  // KeepAlive toutes les 3 s (Deepgram ferme après 10 s sans rien), cadencé par l'horloge non ralentie
  let dernierKa = Date.now();
  const stopKa = horloge.chaque((n) => {
    if (n - dernierKa < 3000) return;
    dernierKa = n;
    try { if (sock.readyState === WebSocket.OPEN) sock.send(JSON.stringify({ type: 'KeepAlive' })); } catch (e) { /* fermé */ }
  });
  const fermer = () => { stopKa(); try { sock.close(1000); } catch (e) { /* déjà fermé */ } };
  const duree = trou.t1 - trou.t0;
  try {
    let envoye = 0;
    for (let a = trou.t0; a < trou.t1 - 1e-6; a += 30) {
      const b = Math.min(trou.t1, a + 30);
      const blocs = await lireAudio(session.id, a, b);
      // un trou dans l'enregistrement : du silence, pour garder l'horloge (les instants de Deepgram restent alignés)
      const pcm = blocs.length ? blocs.map((x) => new Int16Array(x.pcm)) : [new Int16Array(Math.round((b - a) * SR))];
      for (const p of pcm) {
        for (let o = 0; o < p.length; o += SR) { // par secondes, jamais plus de AVANCE_S en avance sur le traitement
          for (;;) {
            if (signal && signal.aborted) throw new RetranscriptionAnnulee();
            if (erreur || ferme) throw new Error(erreur || 'Connexion à Deepgram perdue.');
            if (envoye - couvert <= AVANCE_S && sock.bufferedAmount < 1 << 18) break;
            if (Date.now() - dernierMessage > 45000) throw new Error('Deepgram ne répond plus.');
            await horloge.attendre(100);
          }
          const tr = p.subarray(o, Math.min(p.length, o + SR));
          sock.send(tr);
          envoye += tr.length / SR;
          dernierKa = Date.now(); // l'audio tient lui-même la connexion ouverte
        }
      }
    }
    // CloseStream : Deepgram rend tout l'audio reçu puis ferme lui-même (1000) — attente de cette fermeture
    sock.send(JSON.stringify({ type: 'CloseStream' }));
    const t0 = Date.now();
    while (!erreur && !ferme && Date.now() - dernierMessage < 45000 && Date.now() - t0 < 120000) {
      if (signal && signal.aborted) throw new RetranscriptionAnnulee();
      await horloge.attendre(200);
    }
    if (erreur) throw new Error(erreur);
    // tout le morceau doit avoir été traité (un silence final peut rester sans résultat : seul un manque net est refusé)
    const manque = duree - couvert;
    if (manque > 15 && manque > 0.1 * duree) throw new Error(`Deepgram n’a rendu que ${Math.round(couvert)} s sur ${Math.round(duree)} s.`);
  } finally { fermer(); }
  return segments;
}

/** Les passages à retranscrire d'une session (lecture de l'audio de cet appareil). */
export async function passagesDeSession(session) {
  if (!session || !session.endedAt) return [];
  // la fin du dernier morceau est estimée (+ 10 s) : bornée à la durée de la session
  const fin = Number.isFinite(session.durationS) && session.durationS > 0 ? session.durationS : Infinity;
  const plages = (await plagesAudio(session.id)).map((p) => ({ t0: p.t0, t1: Math.min(p.t1, fin) })).filter((p) => p.t1 > p.t0);
  return trousARetranscrire(session, plages);
}

/**
 * Retranscrit les passages d'une session terminée et l'enregistre. `onProgres({ fait, total })` en secondes d'audio.
 * Un passage réussi est enregistré aussitôt (une erreur sur le suivant ne le perd pas).
 * @returns {Promise<object>} la session à jour
 */
export async function retranscrireSession(sessionId, { onProgres = null, signal = null } = {}) {
  const session0 = await lireSession(sessionId);
  if (!session0) throw new Error('Session introuvable.');
  const morceaux = (await passagesDeSession(session0)).flatMap((t) => decouper(t));
  const total = morceaux.reduce((s, x) => s + (x.t1 - x.t0), 0);
  const couverts = morceaux.map(() => 0);
  const signaler = () => onProgres && onProgres({ fait: couverts.reduce((s, x) => s + x, 0), total });
  signaler();
  if (morceaux.length) protegerAudio(sessionId, true, 'Passage non transcrit (retranscription)').catch(() => {});
  const horloge = creerHorloge();
  let rangement = Promise.resolve(), suivant = 0, premiereErreur = null, sauvegardee = false;
  // rangement un par un (les morceaux finissent dans le désordre) : chaque morceau réussi est enregistré aussitôt
  const ranger = (m, nouveaux) => (rangement = rangement.then(async () => {
    const avant = (await lireSession(sessionId)) || session0;
    if (!sauvegardee) {
      /* (11/12) AVANT la première écriture : copie de la session (putBackup) et version « Avant « Retranscrire » » dans
         l'Historique du document (restaurable), comme « Relier aux diapos automatiquement » */
      sauvegardee = true;
      await putBackup(`pre-retranscription-${sessionId}-${Date.now()}`, avant);
      try { await garderVersion(avant.courseId, 'Avant « Retranscrire les passages non transcrits »', { force: true, contenu: { ...(await lireDocument(avant.courseId)), transcript: avant } }); } catch (e) { /* document absent : la copie putBackup suffit */ }
    }
    const s = fusionner(avant, m, nouveaux);
    await ecrireSession(s);
    await viderEcritures();
    pousser(s.id).catch(() => {});
  }));
  const ouvrier = async () => {
    while (!premiereErreur && suivant < morceaux.length) {
      const i = suivant++, m = morceaux[i], d = m.t1 - m.t0;
      for (let essai = 1; ; essai++) {
        try {
          couverts[i] = 0; signaler();
          const nouveaux = await transcrirePassage(session0, m, { signal, horloge, onCouvert: (c) => { couverts[i] = Math.min(c, d); signaler(); } });
          await ranger(m, nouveaux);
          couverts[i] = d; signaler();
          break;
        } catch (e) {
          if (e instanceof RetranscriptionAnnulee || (signal && signal.aborted)) { premiereErreur = premiereErreur || new RetranscriptionAnnulee(); return; }
          if (essai >= ESSAIS) { premiereErreur = premiereErreur || e; return; }
          await horloge.attendre(3000 * essai); // coupure : on relance ce morceau
        }
      }
    }
  };
  try {
    await Promise.all(Array.from({ length: Math.min(EN_PARALLELE, morceaux.length) }, ouvrier));
    await rangement;
  } finally { horloge.arreter(); }
  if (premiereErreur) throw premiereErreur;
  return (await lireSession(sessionId)) || session0; // relue : son `updatedAt` est celui de l'écriture
}
