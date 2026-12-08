import { describe, it, expect } from 'vitest';
import { creerHistoriquePages } from '../../src/medrevise/transcription/historiquePages.js';

const P = (page, doc = 'original') => ({ page, pageCle: page, doc });

describe('historique des pages du lecteur', () => {
  it('texte rattrapé après une coupure : page du moment où il a été dit', () => {
    const h = creerHistoriquePages();
    for (let t = 0; t < 30; t += 0.1) h.noter(t, P(3));   // avant la coupure : page 3
    for (let t = 30; t < 90; t += 0.1) h.noter(t, P(4));  // pendant la coupure, je passe page 4
    for (let t = 90; t < 120; t += 0.1) h.noter(t, P(7)); // au retour du réseau : page 7
    expect(h.taille).toBe(3);
    expect(h.auTemps(10)).toEqual(P(3));
    expect(h.auTemps(45)).toEqual(P(4));
    expect(h.auTemps(100)).toEqual(P(7));
  });
  it('lecteur fermé = pas de page ; rien noté = null ; vider', () => {
    const h = creerHistoriquePages();
    h.noter(5, P(2)); h.noter(10, {}); h.noter(20, P(2, 'fiche'));
    expect(h.auTemps(1)).toBeNull();
    expect(h.auTemps(12)).toEqual({});
    expect(h.auTemps(25)).toEqual(P(2, 'fiche'));
    h.vider(); expect(h.auTemps(25)).toBeNull();
  });
  it('taille bornée', () => {
    const h = creerHistoriquePages(100);
    for (let i = 0; i < 1000; i++) h.noter(i, P(i % 2 + 1));
    expect(h.taille).toBeLessThanOrEqual(100);
    expect(h.auTemps(999)).toEqual(P(2));
  });
});
