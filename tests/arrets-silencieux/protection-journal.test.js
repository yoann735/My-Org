// Audio protégé (jamais purgé) et journal de la chaîne gardé par session (11/12/2026, docs/compte-rendu-arrets-silencieux.md).
import 'fake-indexeddb/auto';
import { describe, it, expect } from 'vitest';
import { protegerAudio, sessionsProtegees, purgerAudio, baseAudio, espaceAudio } from '../../src/medrevise/transcription/audioLocal.js';
import { ouvrirJournal, noterJournal, viderJournal, fermerJournal, lireJournal, resumeJournaux, PLAFOND_OCTETS } from '../../src/medrevise/transcription/journalSession.js';

const req = (r) => new Promise((ok, ko) => { r.onsuccess = () => ok(r.result); r.onerror = () => ko(r.error); });
async function semer(sessionId, ageJours) {
  const d = await baseAudio(); const cree = Date.now() - ageJours * 86400000;
  const tx = d.transaction(['morceaux', 'sessions'], 'readwrite');
  tx.objectStore('morceaux').put({ id: sessionId + ':0.00', sessionId, t0: 0, t1: 10, codec: 'opus', paquets: [], octets: 100, creeLe: cree });
  tx.objectStore('sessions').put({ sessionId, codec: 'opus', octets: 100, secondes: 10, creeLe: cree, majLe: cree });
  await new Promise((ok) => { tx.oncomplete = ok; });
}
const compter = async (sessionId) => (await req((await baseAudio()).transaction('morceaux').objectStore('morceaux').index('session_t0').getAll(IDBKeyRange.bound([sessionId, -Infinity], [sessionId, Infinity])))).length;

describe('audio protégé', () => {
  it('les 6 sessions de décembre sont protégées dès le premier lancement ; une session protégée n’est jamais purgée', async () => {
    await semer('tsmxeebdxmv50f', 40); // Biochimie 2 2 (protection initiale)
    await semer('vieille', 40); await semer('vieille-a-trou', 40); await semer('recente', 2);
    await protegerAudio('vieille-a-trou', true, 'Trou ou arrêt détecté');
    const p = await sessionsProtegees();
    expect([...p.keys()].sort()).toEqual(['tsmxeebdxmv50f', 'vieille-a-trou']);
    expect(await purgerAudio()).toBe(1);
    expect(await compter('vieille')).toBe(0);
    expect(await compter('vieille-a-trou')).toBe(1);
    expect(await compter('tsmxeebdxmv50f')).toBe(1);
    expect(await compter('recente')).toBe(1);
    const e = await espaceAudio();
    expect(e.liste.find((x) => x.sessionId === 'vieille-a-trou')).toMatchObject({ protege: true, raison: 'Trou ou arrêt détecté' });
  });
  it('retirée à la main : la protection automatique ne revient pas dessus', async () => {
    await protegerAudio('recente', true, 'auto');
    await protegerAudio('recente', false, null, { manuel: true });
    expect(await protegerAudio('recente', true, 'auto')).toBe(false);
    expect((await sessionsProtegees()).has('recente')).toBe(false);
  });
});

describe('journal gardé par session', () => {
  it('écrit en parts compressées, relu après « rechargement », taille mesurée et plafonnée', async () => {
    ouvrirJournal('s1');
    for (let i = 0; i < 500; i++) noterJournal({ t: 1000 + i, k: 'bilan', blocs: 100, envoyes: 100, rmsMoy: 0.05 });
    await viderJournal();
    noterJournal({ t: 2000, k: 'garde-fou', voixS: 20 });
    await fermerJournal();
    // « rechargement » : on relit depuis la base
    const l = await lireJournal('s1');
    expect(l.length).toBe(501);
    expect(l[500]).toEqual({ t: 2000, k: 'garde-fou', voixS: 20 });
    const [r] = await resumeJournaux();
    expect(r).toMatchObject({ sessionId: 's1', parts: 2, evenements: 501 });
    expect(r.octets).toBeGreaterThan(0);
    expect(r.octets).toBeLessThan(JSON.stringify(l).length / 5); // compressé
    expect(PLAFOND_OCTETS).toBe(2 * 1024 * 1024);
  });
  it('une session reprise après rechargement continue son journal (parts suivantes)', async () => {
    ouvrirJournal('s1'); noterJournal({ t: 3000, k: 'session-demarrage', reprise: true }); await fermerJournal();
    expect((await lireJournal('s1')).length).toBe(502);
  });
});
