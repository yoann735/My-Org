// (03/12) règles des 6 pastilles de la chaîne de transcription (chaine.js#calculerPastilles) — jamais de faux vert
import { describe, it, expect } from 'vitest';
import { calculerPastilles } from '../src/medrevise/transcription/chaine.js';

const NOW = 1_000_000_000;
const base = (x = {}) => ({
  phase: 'live', debut: NOW - 600000, dernierBloc: NOW - 100, dernierSon: NOW - 500, niveau: 0.4, dernierAudioEnvoye: NOW - 100, dernierMessage: NOW - 800, dernierKA: 0,
  capture: { etat: 'ok', libelle: 'Micro MacBook', raison: null, relanceeA: 0 }, ws: { etat: 'open', depuis: NOW - 300000, octetsEnAttente: 0 },
  reconnexions: [], enLigne: true, service: { derniereErreur: null, jetonEchecs: 0, fatal: null },
  confiances: [{ t: NOW - 5000, n: 20, conf: 0.94 }], sauvegarde: { dernierOk: NOW - 2000, enAttenteDepuis: 0, dernierEchec: null }, audio: { octets: 5e6, echec: null },
  rejeu: { enCours: false, secondes: 0 }, ...x,
});
const couleurs = (p) => Object.fromEntries(Object.entries(p).map(([k, v]) => [k, v.couleur]));

describe('pastilles de la chaîne', () => {
  it('tout va bien : 6 vertes', () => {
    expect(couleurs(calculerPastilles(base(), NOW))).toEqual({ son: 'vert', capture: 'vert', reseau: 'vert', service: 'vert', qualite: 'vert', sauvegarde: 'vert' });
  });
  it('hors session : tout gris (pas de faux vert)', () => {
    expect(Object.values(couleurs(calculerPastilles(base({ phase: 'idle' }), NOW)))).toEqual(Array(6).fill('gris'));
  });
  it('silence : orange à 12 s avec la durée, rouge après 1 min', () => {
    const p = calculerPastilles(base({ dernierSon: NOW - 12000 }), NOW);
    expect(p.son.couleur).toBe('orange'); expect(p.son.raison).toBe('Aucun son reçu depuis 12 s.');
    expect(calculerPastilles(base({ dernierSon: NOW - 65000 }), NOW).son.couleur).toBe('rouge');
  });
  it('capture : bloquée sans bloc depuis 3 s ; perdue → rouge avec la raison', () => {
    expect(calculerPastilles(base({ dernierBloc: NOW - 3000 }), NOW).capture.couleur).toBe('rouge');
    const p = calculerPastilles(base({ capture: { etat: 'perdue', raison: 'Le partage de l’onglet s’est arrêté : touche « Reprendre ».' } }), NOW);
    expect(p.capture).toEqual({ couleur: 'rouge', raison: 'Le partage de l’onglet s’est arrêté : touche « Reprendre ».' });
    expect(p.son.couleur).toBe('rouge');
  });
  it('réseau : reconnexion < 10 s orange, ≥ 10 s rouge, hors ligne rouge, 3 reconnexions en 5 min orange', () => {
    expect(calculerPastilles(base({ ws: { etat: 'reconnecting', depuis: NOW - 3000 } }), NOW).reseau.couleur).toBe('orange');
    expect(calculerPastilles(base({ ws: { etat: 'reconnecting', depuis: NOW - 25000 } }), NOW).reseau.raison).toBe('Pas de connexion depuis 25 s.');
    expect(calculerPastilles(base({ enLigne: false, horsLigneDepuis: NOW - 4000 }), NOW).reseau.couleur).toBe('rouge');
    const p = calculerPastilles(base({ reconnexions: [NOW - 200000, NOW - 100000, NOW - 10000] }), NOW);
    expect(p.reseau).toEqual({ couleur: 'orange', raison: 'Wi-Fi instable : 3 reconnexions en 5 min.' });
  });
  it('service : muet alors que l’audio part → rouge ; erreur récente → orange ; connexion coupée → gris', () => {
    expect(calculerPastilles(base({ dernierMessage: NOW - 12000 }), NOW).service.couleur).toBe('rouge');
    expect(calculerPastilles(base({ service: { derniereErreur: { t: NOW - 30000, texte: 'Erreur interne de Deepgram' }, jetonEchecs: 0 } }), NOW).service.couleur).toBe('orange');
    expect(calculerPastilles(base({ ws: { etat: 'reconnecting', depuis: NOW - 1000 } }), NOW).service.couleur).toBe('gris');
    expect(calculerPastilles(base({ service: { jetonEchecs: 2, jetonMessage: 'HTTP 503' } }), NOW).service.couleur).toBe('rouge');
  });
  it('qualité : confiance des 30 dernières secondes, gris sans parole', () => {
    expect(calculerPastilles(base({ confiances: [{ t: NOW - 5000, n: 20, conf: 0.72 }] }), NOW).qualite.couleur).toBe('orange');
    expect(calculerPastilles(base({ confiances: [{ t: NOW - 5000, n: 20, conf: 0.5 }] }), NOW).qualite.couleur).toBe('rouge');
    expect(calculerPastilles(base({ confiances: [{ t: NOW - 45000, n: 20, conf: 0.95 }] }), NOW).qualite.couleur).toBe('gris');
  });
  it('sauvegarde : échec récent → rouge ; attente → orange ; rien encore → gris', () => {
    expect(calculerPastilles(base({ sauvegarde: { dernierOk: NOW - 30000, enAttenteDepuis: 0, dernierEchec: { t: NOW - 5000, message: 'QuotaExceededError' } } }), NOW).sauvegarde.couleur).toBe('rouge');
    expect(calculerPastilles(base({ sauvegarde: { dernierOk: NOW - 30000, enAttenteDepuis: NOW - 8000, dernierEchec: null } }), NOW).sauvegarde.couleur).toBe('orange');
    expect(calculerPastilles(base({ sauvegarde: { dernierOk: 0, enAttenteDepuis: 0, dernierEchec: null } }), NOW).sauvegarde.couleur).toBe('gris');
  });
});
