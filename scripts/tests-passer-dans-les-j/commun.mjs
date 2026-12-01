// Banc « Apprentissage : passer une Nouvelle dans les J » (01/12/2026, docs/compte-rendu-apprentissage-passer-dans-les-j.md).
// DONNÉES DE TEST UNIQUEMENT, jamais le vrai cloud :
//   - ordinateur : Vite :5300 + faux Supabase :54399 (configs « medrevise-faux-cloud » / « faux-supabase ») — synchro vérifiée ;
//   - iPad (820×1180 tactile) et téléphone (390×844 tactile) : Vite :5310 sans cloud (config « fa-local ») ;
//   - Chrome HEADLESS et MUET (--mute-audio), profils neufs dans $TMPDIR/banc-passer-j : 9345 ordinateur, 9346 téléphone,
//     9347 iPad. Outils CDP et horloge simulée repris de scripts/tests-file-attente/commun.mjs.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { appareil as appareilFA, ajouterJours, dormir } from '../tests-file-attente/commun.mjs';

export { ajouterJours, dormir };
export const DOSSIER_IMG = fileURLToPath(new URL('../../docs/img/apprentissage-passer-dans-les-j/', import.meta.url));
fs.mkdirSync(DOSSIER_IMG, { recursive: true });
const CHROME = process.env.CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const TRAVAIL = path.join(os.tmpdir(), 'banc-passer-j');
const PORTS = { ordi: 9345, tel: 9346, tablette: 9347 };
const TAILLES = { ordi: [1440, 900], tel: [390, 844], tablette: [820, 1180] };
export const BASES = { ordi: 'http://localhost:5300', tablette: 'http://localhost:5310', tel: 'http://localhost:5310' };

async function lancerChrome(type) {
  const port = PORTS[type];
  try { await fetch(`http://localhost:${port}/json/version`); return; } catch (e) { /* pas encore lancé */ }
  const dir = path.join(TRAVAIL, 'chrome-' + type); fs.rmSync(dir, { recursive: true, force: true });
  const p = spawn(CHROME, [`--remote-debugging-port=${port}`, `--user-data-dir=${dir}`, '--headless=new', '--mute-audio', '--no-first-run',
    '--no-default-browser-check', '--disable-background-timer-throttling', `--window-size=${TAILLES[type][0]},${TAILLES[type][1]}`, 'about:blank'], { stdio: 'ignore', detached: true });
  p.unref();
  for (let i = 0; i < 40; i++) { try { await fetch(`http://localhost:${port}/json/version`); return; } catch (e) { await dormir(250); } }
}

export async function appareil(type, base = BASES[type]) {
  await lancerChrome(type);
  const b = await appareilFA(type, base);
  b.capture = async (nom) => { const s = await b.send('Page.captureScreenshot', { format: 'png' }); fs.writeFileSync(DOSSIER_IMG + nom + '-' + type + '.png', Buffer.from(s.result.data, 'base64')); };
  b.touche = async (key, code = key, vk = 0) => {
    for (const t of ['keyDown', 'keyUp']) await b.send('Input.dispatchKeyEvent', { type: t, key, code, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk });
    await dormir(600);
  };
  b.carte = (id) => b.S(`return await S.getOne('questions', ${JSON.stringify(id)})`);
  b.S = (code) => b.ev(`(async () => { const S = await __imp('/src/medrevise/lib/storage.js'); ${code} })()`);
  b.journal = () => b.ev(`(async () => { const J = await __imp('/src/medrevise/journal/journal.js'); return (await J.toutLeJournal()).sort((a, c) => (a.reviewed_at + a.id < c.reviewed_at + c.id ? -1 : 1)); })()`);
  b.toutes = () => b.S(`const q = {}; for (const c of await S.getAll('questions')) q[c.id] = c; return q;`);
  b.toast = () => b.ev(`(document.querySelector('[data-toast="passer-j"]') || {}).innerText || ''`);
  b.apprentissage = async () => {
    await b.ev(`['filtres','vue','selection','tri'].forEach((k) => localStorage.removeItem('medrevise.apprentissage.' + k)); 1`);
    const ok = await b.ev(`(() => { const x = document.querySelector('.sb-item[data-onglet="apprlibre"]'); if (!x) return false; x.click(); return true; })()`);
    if (!ok) await b.clic(`document.querySelector('.alib-entree')`, 600);
    await b.attendre(`!!document.querySelector('.alib2')`, 15000); await dormir(800);
    await b.ev(`(() => { let n = 0; for (const t of document.querySelectorAll('.alib2-stete[aria-expanded="false"], .alib2-mtete[aria-expanded="false"], .alib2-ctete[aria-expanded="false"]')) { t.click(); n++; } return n; })()`);
    await dormir(400);
  };
  b.cocher = (id) => b.clic(`document.querySelector('.alib2-carte[data-carte="${id}"] .alib2-case input')`, 250);
  b.ordreListe = () => b.ev(`[...document.querySelectorAll('.alib2-carte')].map((c) => c.dataset.carte)`);
  b.courante = () => b.ev(`(document.querySelector('.alib-session .sfc-carte[data-carte]') || { dataset: {} }).dataset.carte || null`);
  return b;
}

/** jeu de test : 12 Nouvelles (nv-00…nv-11, cours 1), 3 cartes déjà dans les J (j-1…j-3, cours 2), dates relatives à J */
export function jeu(J) {
  const H = [{ date: ajouterJours(J, -9), qualite: 5 }];
  const nouvelle = (i) => ({ id: `nv-${String(i).padStart(2, '0')}`, type: 'flashcard', ficheId: 'fa-f1', theme: 'Test', recto: `Nouvelle ${i + 1} ?`, verso: `Réponse ${i + 1}`,
    historique: [], nouvelle: true, intervalDays: 1, dueDate: ajouterJours(J, -1), j0Date: ajouterJours(J, -1) });
  const dansJ = (k) => ({ id: `j-${k}`, type: 'flashcard', ficheId: 'fa-f2', theme: 'Test', recto: `Carte J ${k} ?`, verso: `Réponse J ${k}`,
    intervalDays: 4, dueDate: ajouterJours(J, k), j0Date: ajouterJours(J, -20), nouvelle: false, historique: H, missed: 0, capped: false, termine: false });
  return [...Array.from({ length: 12 }, (_, i) => nouvelle(i)), dansJ(1), dansJ(2), dansJ(3)];
}

export const sans = (c, ...k) => { if (!c) return c; const o = { ...c }; for (const x of k) delete o[x]; return o; };
export const egal = (a, c) => JSON.stringify(a) === JSON.stringify(c);
/** clés triées (comparaison indépendante de l'ordre des champs) */
export const norm = (v) => (Array.isArray(v) ? v.map(norm) : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, norm(v[k])])) : v);
export const memes = (a, c) => egal(norm(a), norm(c));
