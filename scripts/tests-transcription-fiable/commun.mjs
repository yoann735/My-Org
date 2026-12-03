// Banc « transcription fiable » (03/12/2026, docs/compte-rendu-transcription-fiable.md). DONNÉES DE TEST UNIQUEMENT.
//   Vite :5306 (config « medrevise-banc-fiable » : SANS cloud, faux Deepgram fidèle :54420) ;
//   faux Deepgram fidèle :54420 (« faux-deepgram-fidele ») — il RECONNAÎT la position dans le fichier de cours
//   (empreinte d'énergie) et rend les vrais mots du texte : un audio perdu = des mots perdus, mesurables.
//   Le fichier de cours (cours.wav, 2 h) est servi par le faux Deepgram (/cours.wav) et joué DANS LA PAGE comme source
//   (micro, onglet ou son du Mac) : un <audio> relié à une MediaStreamDestination, JAMAIS aux haut-parleurs
//   (Chrome lancé en plus avec --mute-audio : aucun son sur le Mac).
//   Chrome NON headless, fenêtré HORS de l'écran (jamais devant toi), profil neuf.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
export { cdp, dormir, ok } from '../tests-suivi-diapos/commun.mjs';
import { dormir } from '../tests-suivi-diapos/commun.mjs';

export const TRAVAIL = process.env.TRAVAIL_FIABLE || path.join(os.tmpdir(), 'banc-transcription-fiable');
export const CHROME = process.env.CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
export const BASE = process.env.BASE || 'http://localhost:5306';
export const DEEPGRAM = process.env.DEEPGRAM || 'http://localhost:54420';
export const DOSSIER_IMG = new URL('../../docs/img/transcription-fiable/', import.meta.url).pathname;
fs.mkdirSync(TRAVAIL, { recursive: true });

/** Chrome du banc : fenêtré hors écran, profil neuf, muet, micro factice (jamais le vrai micro) */
export async function lancerChrome({ port = 9410, profil = 'chrome-fiable', taille = '1440,900' } = {}) {
  const dir = path.join(TRAVAIL, profil + '-' + port);
  fs.rmSync(dir, { recursive: true, force: true });
  const p = spawn(CHROME, [
    `--remote-debugging-port=${port}`, `--user-data-dir=${dir}`, '--no-first-run', '--no-default-browser-check',
    '--window-position=-3000,0', `--window-size=${taille}`, '--auto-select-tab-capture-source-by-title=Source du banc',
    '--autoplay-policy=no-user-gesture-required', '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream',
    '--mute-audio', 'about:blank',
  ], { stdio: 'ignore' });
  for (let i = 0; i < 60; i++) { try { await fetch(`http://localhost:${port}/json/version`); break; } catch (e) { await dormir(250); } }
  return { process: p, port, arreter: () => { try { p.kill('SIGKILL'); } catch (e) { /* déjà arrêté */ } } };
}
