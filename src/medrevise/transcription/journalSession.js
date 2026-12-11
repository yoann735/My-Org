/* ============================================================
   MedRevise — JOURNAL DE LA CHAÎNE GARDÉ PAR SESSION (11/12/2026, docs/compte-rendu-arrets-silencieux.md)

   POURQUOI. Le journal de la chaîne (chaine.js : capture, WebSocket, KeepAlive, jeton, reconnexions, erreurs Deepgram,
   bilans de 10 s, garde-fou) ne vivait qu'en mémoire : il disparaissait au rechargement, et les 3 arrêts silencieux de
   décembre n'ont laissé AUCUNE trace. Il est désormais écrit, par session, dans la base audio locale (`medrevise-audio`,
   store `journaux`) : jamais synchronisé, jamais de jeton ni de clé.

   FORMAT. Une « part » toutes les 30 s (et à l'arrêt) : { id: `${sessionId}:${n}`, sessionId, n, t0, t1, evenements,
   octets, gz, data } — `data` = lignes JSON compressées en gzip (CompressionStream ; à défaut, texte brut, gz: false).
   PLAFOND : 2 Mo compressés par session (≈ 80 h de cours au débit mesuré) ; au-delà, les événements suivants sont comptés
   (`perdus`), pas écrits. Purgé avec l'audio de la session (30 jours, sauf audio protégé) — audioLocal.js#purgerAudio.
   Relu après rechargement (lireJournal) et inclus dans « Exporter un diagnostic » (lib/diagnosticExport.js).
   ============================================================ */
import { baseAudio } from './audioLocal.js';

export const PLAFOND_OCTETS = 2 * 1024 * 1024;
export const PART_MS = 30000;

const req = (r) => new Promise((ok, ko) => { r.onsuccess = () => ok(r.result); r.onerror = () => ko(r.error); });
const fin = (tx) => new Promise((ok, ko) => { tx.oncomplete = () => ok(); tx.onerror = () => ko(tx.error); tx.onabort = () => ko(tx.error || new Error('transaction annulée')); });

async function compresser(texte) {
  if (typeof CompressionStream === 'undefined') return { gz: false, data: texte, octets: new Blob([texte]).size };
  const flux = new Blob([texte]).stream().pipeThrough(new CompressionStream('gzip'));
  const data = await new Response(flux).arrayBuffer();
  return { gz: true, data, octets: data.byteLength };
}
async function decompresser(p) {
  if (!p.gz) return String(p.data || '');
  const flux = new Blob([p.data]).stream().pipeThrough(new DecompressionStream('gzip'));
  return new Response(flux).text();
}

let courant = null; // { sessionId, n, tampon[], octets, parts, perdus, ecriture }

/** Démarre (ou reprend, après un rechargement) le journal d'une session. Synchrone : les premiers événements sont gardés. */
export function ouvrirJournal(sessionId) {
  if (courant && courant.sessionId === sessionId) return;
  courant = { sessionId, n: null, tampon: [], octets: 0, parts: 0, perdus: 0, ecriture: Promise.resolve() };
}
/** un événement de la chaîne (déjà horodaté) */
export function noterJournal(evt) {
  if (courant) courant.tampon.push(evt);
}
export const etatJournal = () => (courant ? { sessionId: courant.sessionId, octets: courant.octets, parts: courant.parts, perdus: courant.perdus, enAttente: courant.tampon.length } : null);

/** écrit ce qui est en attente (une part) */
export function viderJournal() {
  const c = courant;
  if (!c) return Promise.resolve();
  c.ecriture = c.ecriture.then(async () => {
    if (!c.tampon.length) return;
    const evts = c.tampon; c.tampon = [];
    try {
      const d = await baseAudio();
      if (c.n == null) {
        const anciennes = await req(d.transaction('journaux').objectStore('journaux').index('session').getAll(IDBKeyRange.only(c.sessionId)));
        c.n = anciennes.reduce((m, p) => Math.max(m, (p.n || 0) + 1), 0);
        c.octets = anciennes.reduce((s, p) => s + (p.octets || 0), 0);
        c.parts = anciennes.length;
        c.perdus = anciennes.reduce((s, p) => s + (p.perdus || 0), 0);
      }
      if (c.octets >= PLAFOND_OCTETS) { c.perdus += evts.length; return; }
      const z = await compresser(evts.map((e) => JSON.stringify(e)).join('\n'));
      if (c.octets + z.octets > PLAFOND_OCTETS) { c.perdus += evts.length; return; }
      const tx = d.transaction('journaux', 'readwrite');
      tx.objectStore('journaux').put({ id: `${c.sessionId}:${c.n}`, sessionId: c.sessionId, n: c.n, t0: evts[0].t, t1: evts[evts.length - 1].t, evenements: evts.length, octets: z.octets, gz: z.gz, data: z.data, perdus: c.perdus, creeLe: Date.now() });
      await fin(tx);
      c.n++; c.parts++; c.octets += z.octets;
    } catch (e) { c.perdus += evts.length; }
  });
  return c.ecriture;
}
/** fin de session : dernière part, puis plus rien n'est gardé */
export async function fermerJournal() {
  const c = courant;
  if (!c) return;
  await viderJournal();
  if (courant === c) courant = null;
}

/** Tous les événements gardés d'une session, dans l'ordre (après rechargement aussi). */
export async function lireJournal(sessionId) {
  const d = await baseAudio();
  const parts = (await req(d.transaction('journaux').objectStore('journaux').index('session').getAll(IDBKeyRange.only(sessionId)))).sort((a, b) => a.n - b.n);
  const out = [];
  for (const p of parts) {
    try { for (const l of (await decompresser(p)).split('\n')) if (l) out.push(JSON.parse(l)); } catch (e) { out.push({ t: p.t0, k: 'journal-illisible', n: p.n }); }
  }
  return out;
}

/** Résumé des journaux gardés (taille mesurée) : [{ sessionId, parts, octets, evenements, perdus, debut, fin }] — plus récent d'abord */
export async function resumeJournaux() {
  const d = await baseAudio();
  const parts = await req(d.transaction('journaux').objectStore('journaux').getAll());
  const m = new Map();
  for (const p of parts) {
    const r = m.get(p.sessionId) || { sessionId: p.sessionId, parts: 0, octets: 0, evenements: 0, perdus: 0, debut: Infinity, fin: 0 };
    r.parts++; r.octets += p.octets || 0; r.evenements += p.evenements || 0; r.perdus = Math.max(r.perdus, p.perdus || 0);
    r.debut = Math.min(r.debut, p.t0 || Infinity); r.fin = Math.max(r.fin, p.t1 || 0);
    m.set(p.sessionId, r);
  }
  return [...m.values()].sort((a, b) => b.fin - a.fin);
}
