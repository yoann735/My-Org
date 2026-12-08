/* ============================================================
   MedRevise — FILE DE RETRANSCRIPTION en arrière-plan (08/12/2026, docs/compte-rendu-retranscription.md).

   Les sessions à retranscrire passent UNE par une (retranscription.js#retranscrireSession) dans une file qui vit hors
   des écrans : on lance « Tout retranscrire » depuis l'Accueil, puis on fait ce qu'on veut dans l'app — la file continue
   (une pastille en bas à gauche la montre). Elle s'arrête si la page est rechargée ou fermée : relancer reprend ce qui
   reste (un passage fait est enregistré aussitôt, jamais refait).
   ============================================================ */
import { useSyncExternalStore } from 'react';
import { retranscrireSession, passagesDeSession } from './retranscription.js';
import { lireSession } from './sessions.js';
import { getAll } from '../lib/storage.js';
import { sessionsAvecAudio } from './audioLocal.js';

let etat = { attente: [], enCours: null, progres: null, faits: [], erreurs: {}, version: 0 };
const abonnes = new Set();
function publier(maj) { etat = { ...etat, ...maj, version: etat.version + 1 }; abonnes.forEach((f) => f()); }
const abonner = (f) => { abonnes.add(f); return () => abonnes.delete(f); };
export const lireFile = () => etat;
export function useFileRetranscription() { return useSyncExternalStore(abonner, lireFile, lireFile); }

let ctrl = null;
let boucleActive = false;

/** ajoute des sessions à la file (les déjà présentes sont ignorées) et la démarre */
export function ajouterALaFile(ids) {
  const deja = new Set([...etat.attente, etat.enCours].filter(Boolean));
  const nouveaux = ids.filter((id) => id && !deja.has(id));
  if (!nouveaux.length) return;
  const erreurs = { ...etat.erreurs }; nouveaux.forEach((id) => delete erreurs[id]);
  publier({ attente: [...etat.attente, ...nouveaux], faits: etat.faits.filter((id) => !nouveaux.includes(id)), erreurs });
  boucle();
}

/** vide la file et arrête la session en cours (ses passages déjà faits restent enregistrés) */
export function annulerFile() {
  publier({ attente: [] });
  if (ctrl) ctrl.abort();
}

async function boucle() {
  if (boucleActive) return;
  boucleActive = true;
  try {
    while (etat.attente.length) {
      const [id, ...reste] = etat.attente;
      ctrl = new AbortController();
      publier({ attente: reste, enCours: id, progres: { fait: 0, total: 0 } });
      try {
        await retranscrireSession(id, { signal: ctrl.signal, onProgres: (p) => publier({ progres: p }) });
        publier({ faits: [...etat.faits, id] });
      } catch (e) {
        if (!(e && e.name === 'RetranscriptionAnnulee')) publier({ erreurs: { ...etat.erreurs, [id]: (e && e.message) || String(e) } });
      }
    }
  } finally {
    ctrl = null; boucleActive = false;
    publier({ enCours: null, progres: null });
  }
}

/** Les sessions terminées de CET appareil qui ont des passages à retranscrire, toutes matières confondues :
 *  [{ session, trous, secondes }] — la plus récente d'abord. */
export async function sessionsARetranscrire() {
  const avecAudio = await sessionsAvecAudio();
  if (!avecAudio.size) return [];
  const toutes = ((await getAll('transcript_session')) || []).filter((s) => s && s.kind === 'session' && s.endedAt && avecAudio.has(s.id));
  const r = [];
  for (const s of toutes) {
    const trous = await passagesDeSession(s);
    if (trous.length) r.push({ session: s, trous, secondes: trous.reduce((k, x) => k + (x.t1 - x.t0), 0) });
  }
  return r.sort((a, b) => (b.session.startedAt || '').localeCompare(a.session.startedAt || ''));
}

if (typeof window !== 'undefined') window.__fileRetranscription = { lireFile }; // diagnostic / bancs

/** une session venant d'être traitée, relue (pour l'écran qui l'affiche) */
export const relireSession = (id) => lireSession(id);
