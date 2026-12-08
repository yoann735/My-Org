// Retranscrire un passage non transcrit (08/12/2026) : repérage des passages, page de chaque ligne, rangement.
import { describe, it, expect } from 'vitest';
import { trousARetranscrire, fusionner, pagePourTemps, segmentsDuResultat } from '../../src/medrevise/transcription/passagesNonTranscrits.js';

const F = (t0, t1, page, text = 'texte') => ({ id: 'f' + t0, t0, t1, text, status: 'final', page, pageCle: page, doc: 'original' });
const audio = (t0, t1) => [{ t0, t1 }];

describe('passages à retranscrire', () => {
  it('coupure jusqu’à « Arrêter » : du dernier texte validé à la fin de l’audio (la marque ne couvre que 2 min)', () => {
    const s = { endedAt: 'x', segments: [F(0, 10, 1), F(10, 600, 2), { id: 'g', t0: 3480, t1: 3600, text: 'Audio non transcrit (hors ligne à l’arrêt)', status: 'gap' }] };
    expect(trousARetranscrire(s, audio(0, 3600))).toEqual([{ t0: 600, t1: 3600 }]);
  });
  it('seulement là où l’audio est sur cet appareil', () => {
    const s = { segments: [F(0, 600, 1), { id: 'g', t0: 3480, t1: 3600, text: 'x', status: 'gap' }] };
    expect(trousARetranscrire(s, [])).toEqual([]);
    expect(trousARetranscrire(s, [{ t0: 0, t1: 1200 }, { t0: 2000, t1: 3600 }])).toEqual([{ t0: 600, t1: 1200 }, { t0: 2000, t1: 3600 }]);
  });
  it('onglet fermé hors ligne (aucune marque) : fin de session sans texte > 90 s ; un silence court ne compte pas', () => {
    expect(trousARetranscrire({ segments: [F(0, 600, 1)] }, audio(0, 2000))).toEqual([{ t0: 600, t1: 2000 }]);
    expect(trousARetranscrire({ segments: [F(0, 600, 1)] }, audio(0, 660))).toEqual([]);
  });
  it('avant une reprise, incertains, jamais par-dessus du texte, jamais deux fois', () => {
    const s = { segments: [F(0, 100, 1), { id: 'r', t0: 900, t1: 900, text: 'reprise à 10:00', status: 'gap', reprise: true }, F(900, 950, 1),
      { id: 'u', t0: 950, t1: 960, text: 'provisoire', status: 'uncertain' }, F(960, 1000, 1)] };
    expect(trousARetranscrire(s, audio(0, 1000))).toEqual([{ t0: 100, t1: 900 }, { t0: 950, t1: 960 }]);
    expect(trousARetranscrire({ ...s, retranscrit: [[100, 900]] }, audio(0, 1000))).toEqual([{ t0: 950, t1: 960 }]);
  });
});

describe('rangement du texte retranscrit', () => {
  it('à sa place, sur la page du lecteur à cet instant ; la marque du trou disparaît', () => {
    const s = { segments: [F(0, 600, 2), { id: 'g', t0: 3480, t1: 3600, text: 'Audio non transcrit', status: 'gap' }],
      pagesLecteur: [{ t: 0, page: 2, pageCle: 2, doc: 'original' }, { t: 1500, page: 5, pageCle: 5, doc: 'original' }] };
    const r = fusionner(s, { t0: 600, t1: 3600 }, [{ t0: 700, t1: 710, text: 'avant' }, { t0: 2000, t1: 2010, text: 'après' }]);
    expect(r.segments.map((x) => [x.text, x.status, x.page])).toEqual([['texte', 'final', 2], ['avant', 'final', 2], ['après', 'final', 5]]);
    expect(r.retranscrit).toEqual([[600, 3600]]);
    expect(trousARetranscrire(r, audio(0, 3600))).toEqual([]);
  });
  it('rien d’entendu : une marque « aucune parole », plus proposé', () => {
    const r = fusionner({ segments: [F(0, 600, 1)] }, { t0: 600, t1: 2000 }, []);
    expect(r.segments[1]).toMatchObject({ status: 'gap', retranscrit: true });
    expect(trousARetranscrire(r, audio(0, 2000))).toEqual([]);
  });
  it('page : diapo reconnue › lecteur › dernière ligne', () => {
    expect(pagePourTemps({ diapos: [{ t: 0, page: 3, pageCle: 3 }], pagesLecteur: [{ t: 0, page: 9 }] }, 50)).toMatchObject({ page: 3 });
    expect(pagePourTemps({ segments: [F(0, 10, 7)] }, 50)).toMatchObject({ page: 7 });
    expect(pagePourTemps({ pagesLecteur: [{ t: 0, page: 4 }, { t: 40 }] }, 50)).toEqual({});
  });
  it('résultat Deepgram → instants de cours', () => {
    const msg = { type: 'Results', is_final: true, start: 5, duration: 2, channel: { alternatives: [{ transcript: 'Le fémur.', words: [{ word: 'le', punctuated_word: 'Le', start: 5.1, end: 5.3 }, { word: 'fémur', punctuated_word: 'fémur.', start: 5.4, end: 6.8 }] }] } };
    expect(segmentsDuResultat(msg, 600)).toEqual([{ t0: 605.1, t1: 607, text: 'Le fémur.' }]);
  });
});
