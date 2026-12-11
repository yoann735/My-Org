// Arrêts silencieux (11/12/2026, docs/compte-rendu-arrets-silencieux.md) : décodage à la bonne fréquence, passages
// « aucune parole » de l'ancien décodage proposés de nouveau, confiance par segment, pastille du garde-fou.
import { describe, it, expect } from 'vitest';
import { reechantillonner } from '../../src/medrevise/transcription/audioLocal.js';
import { trousARetranscrire, fusionner, segmentsDuResultat, confianceDesMots, estMarqueVideAncienne } from '../../src/medrevise/transcription/passagesNonTranscrits.js';
import { calculerPastilles } from '../../src/medrevise/transcription/chaine.js';

const F = (t0, t1, text = 'texte') => ({ id: 'f' + t0, t0, t1, text, status: 'final', page: 1 });
const vide = (t0, t1, extra = {}) => ({ id: 'v' + t0, t0, t1, text: 'Passage retranscrit : aucune parole détectée', status: 'gap', retranscrit: true, ...extra });

describe('décodage : le décodeur Opus de Chrome rend du 48 kHz', () => {
  it('960 échantillons à 48 kHz (20 ms) → 320 à 16 kHz, moyenne de chaque triplet', () => {
    const f = new Float32Array(960).map((_, i) => (i % 3 === 0 ? 0.3 : 0));
    const o = reechantillonner(f, 48000);
    expect(o.length).toBe(320);
    expect(o[0]).toBeCloseTo(0.1, 6);
    expect(o[319]).toBeCloseTo(0.1, 6);
  });
  it('déjà à 16 kHz : inchangé ; 44,1 kHz : bonne durée', () => {
    const f = new Float32Array(320).fill(0.5);
    expect(reechantillonner(f, 16000)).toBe(f);
    expect(reechantillonner(new Float32Array(882), 44100).length).toBe(320);
  });
});

describe('passages « aucune parole » de l’ancien décodage', () => {
  const s = { endedAt: 'x', segments: [F(0, 852), vide(852, 1150), vide(1150, 1449)], retranscrit: [[852, 1150], [1150, 1449]] };
  it('sont de nouveau proposés (ils ne valent rien : son brouillé)', () => {
    expect(s.segments.filter(estMarqueVideAncienne).length).toBe(2);
    expect(trousARetranscrire(s, [{ t0: 0, t1: 1449 }])).toEqual([{ t0: 852, t1: 1449 }]);
  });
  it('une marque du décodage corrigé (decodage: 2) n’est plus proposée', () => {
    const s2 = { ...s, segments: [F(0, 852), vide(852, 1449, { decodage: 2 })], retranscrit: [[852, 1449]] };
    expect(trousARetranscrire(s2, [{ t0: 0, t1: 1449 }])).toEqual([]);
  });
  it('le texte retrouvé remplace la marque brouillée, rien d’autre ne bouge', () => {
    const r = fusionner(s, { t0: 852, t1: 1150 }, [{ t0: 860, t1: 865, text: 'amylose et amylopectine' }]);
    expect(r.segments.map((x) => [x.text, x.status, x.decodage || null])).toEqual([
      ['texte', 'final', null], ['amylose et amylopectine', 'final', 2], ['Passage retranscrit : aucune parole détectée', 'gap', null]]);
    expect(r.segments[0]).toBe(s.segments[0]); // le texte existant n'est pas touché
    expect(trousARetranscrire(r, [{ t0: 0, t1: 1449 }])).toEqual([{ t0: 1150, t1: 1449 }]);
  });
});

describe('confiance gardée par segment', () => {
  it('moyenne, minimum et mots sous 0,65', () => {
    const c = confianceDesMots([{ word: 'soléaire', punctuated_word: 'soléaire', confidence: 0.51 }, { word: 'muscle', confidence: 0.99 }]);
    expect(c).toEqual({ confiance: { moy: 0.75, min: 0.51 }, motsFaibles: [{ m: 'soléaire', c: 0.51 }] });
    expect(confianceDesMots([])).toEqual({});
  });
  it('les segments retranscrits la portent aussi', () => {
    const msg = { start: 1, duration: 2, channel: { alternatives: [{ transcript: 'le soléaire', words: [{ word: 'le', start: 1, end: 1.2, confidence: 0.9 }, { word: 'soléaire', start: 1.2, end: 2, confidence: 0.6 }] }] } };
    const [g] = segmentsDuResultat(msg, 100);
    expect(g.confiance).toEqual({ moy: 0.75, min: 0.6 });
    expect(g.motsFaibles).toEqual([{ m: 'soléaire', c: 0.6 }]);
  });
});

describe('pastille Service : garde-fou « voix sans mots »', () => {
  const m = (extra = {}) => ({
    phase: 'live', debut: 0, dernierBloc: 1e6, dernierSon: 1e6, niveau: 0.3, dernierAudioEnvoye: 1e6, dernierMessage: 1e6 - 1000,
    capture: { etat: 'ok' }, ws: { etat: 'open', depuis: 0, octetsEnAttente: 0 }, reconnexions: [], enLigne: true,
    service: { derniereErreur: null, jetonEchecs: 0, fatal: null, ...extra }, confiances: [], sauvegarde: { dernierOk: 1e6 }, audio: {}, rejeu: {},
  });
  it('rouge avec la raison pendant 2 min, puis vert', () => {
    const p = calculerPastilles(m({ silencieux: { t: 1e6 - 30000, raison: 'Aucun mot reçu malgré 20 s de voix : flux relancé, passage rattrapé' } }), 1e6);
    expect(p.service.couleur).toBe('rouge');
    expect(p.service.raison).toMatch(/Aucun mot reçu malgré 20 s de voix/);
    expect(calculerPastilles(m({ silencieux: { t: 1e6 - 200000, raison: 'x' } }), 1e6).service.couleur).toBe('vert');
  });
});
