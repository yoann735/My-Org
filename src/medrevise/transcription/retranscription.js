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
import { lireAudio, plagesAudio } from './audioLocal.js';
import { lireSession, ecrireSession, viderEcritures } from './sessions.js';
import { pousser } from './synchro.js';
import { trousARetranscrire, fusionner, segmentsDuResultat } from './passagesNonTranscrits.js';

export { trousARetranscrire, fusionner, pagePourTemps, segmentsDuResultat, QUEUE_MIN_S } from './passagesNonTranscrits.js';

const SR = 16000;
const TRANCHE_S = 30; // audio relu par tranches (mémoire bornée, même pour une heure de cours)
const ACCELERATION = 30; // au plus 30 s d'audio envoyées par seconde

export class RetranscriptionAnnulee extends Error { constructor() { super('Retranscription annulée'); this.name = 'RetranscriptionAnnulee'; } }
const attendre = (ms) => new Promise((r) => setTimeout(r, ms));

/** Envoie l'audio local d'UN passage à Deepgram ; rend les segments (sans page). */
async function transcrirePassage(session, trou, { onSecondes, onCouvert, signal }) {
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
  // KeepAlive toutes les 3 s jusqu'à la fin : Deepgram ferme (NET-0001) après 10 s sans audio ni message texte — or il
  // traite l'audio reçu en accéléré à SON rythme : après le dernier envoi, ses résultats peuvent mettre une minute à venir
  const ka = setInterval(() => { try { if (sock.readyState === WebSocket.OPEN) sock.send(JSON.stringify({ type: 'KeepAlive' })); } catch (e) { /* fermé */ } }, 3000);
  const fermer = () => { clearInterval(ka); try { sock.close(1000); } catch (e) { /* déjà fermé */ } };
  try {
    const debutEnvoi = Date.now();
    let envoye = 0;
    for (let a = trou.t0; a < trou.t1 - 1e-6; a += TRANCHE_S) {
      if (signal && signal.aborted) throw new RetranscriptionAnnulee();
      if (erreur || ferme) throw new Error(erreur || 'Connexion à Deepgram perdue.');
      const b = Math.min(trou.t1, a + TRANCHE_S);
      const blocs = await lireAudio(session.id, a, b);
      // un trou dans l'enregistrement : du silence, pour garder l'horloge (les instants de Deepgram restent alignés)
      const pcm = blocs.length ? blocs : [{ pcm: new Int16Array(Math.round((b - a) * SR)).buffer }];
      for (const x of pcm) sock.send(x.pcm);
      envoye += b - a;
      onSecondes && onSecondes(envoye);
      while (sock.bufferedAmount > 1 << 20 && !ferme) await attendre(100);
      const enAvance = envoye / ACCELERATION * 1000 - (Date.now() - debutEnvoi);
      if (enAvance > 0) await attendre(enAvance);
    }
    /* CloseStream (pas Finalize) : Deepgram rend TOUT l'audio reçu puis ferme lui-même la connexion (1000). Constaté sur le
       vrai Deepgram (08/12) : la réponse « from_finalize » arrive avant la fin du traitement — s'arrêter là perdait les
       dernières dizaines de secondes. Attente : la fermeture (au plus la durée du passage + 1 min, ou 45 s sans message). */
    sock.send(JSON.stringify({ type: 'CloseStream' }));
    const t0 = Date.now(), maxi = 60000 + (trou.t1 - trou.t0) * 1000;
    while (!erreur && !ferme && Date.now() - dernierMessage < 45000 && Date.now() - t0 < maxi) {
      if (signal && signal.aborted) throw new RetranscriptionAnnulee();
      await attendre(200);
    }
    if (erreur) throw new Error(erreur);
    // tout le passage doit avoir été traité (sinon rien n'est rangé : il reste proposé, on pourra réessayer)
    // (un silence final peut rester sans résultat : seul un manque net — > 15 s et > 10 % — est refusé)
    const manque = trou.t1 - trou.t0 - couvert;
    if (manque > 15 && manque > 0.1 * (trou.t1 - trou.t0)) throw new Error(`Deepgram n’a rendu que ${Math.round(couvert)} s sur ${Math.round(trou.t1 - trou.t0)} s : réessaie.`);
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
  let session = await lireSession(sessionId);
  if (!session) throw new Error('Session introuvable.');
  const trous = await passagesDeSession(session);
  const total = trous.reduce((s, x) => s + (x.t1 - x.t0), 0);
  let fait = 0;
  onProgres && onProgres({ fait, total });
  for (const trou of trous) {
    // progression : ce que Deepgram a déjà TRAITÉ (l'envoi est rapide ; le traitement va à peu près au rythme du cours / 1,5)
    const nouveaux = await transcrirePassage(session, trou, { signal, onCouvert: (s) => onProgres && onProgres({ fait: fait + Math.min(s, trou.t1 - trou.t0), total }) });
    session = fusionner((await lireSession(sessionId)) || session, trou, nouveaux);
    await ecrireSession(session);
    await viderEcritures();
    pousser(session.id).catch(() => {});
    fait += trou.t1 - trou.t0;
    onProgres && onProgres({ fait, total });
  }
  return (await lireSession(sessionId)) || session; // relue : son `updatedAt` est celui de l'écriture
}
