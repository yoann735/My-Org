// Banc « Export par matière » (03/12, docs/compte-rendu-export-matiere.md). DONNÉES DE TEST UNIQUEMENT :
// Vite :5310 SANS Supabase (config « fa-local »), Chrome HEADLESS et MUET (ports 9345 ordinateur / 9346 téléphone /
// 9347 iPad tactile, scripts/tests-passer-dans-les-j/commun.mjs). Aucune écriture cloud possible.
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { appareil as appareilPJ, dormir } from '../tests-passer-dans-les-j/commun.mjs';
export { dormir };
export const BASE = 'http://localhost:5310';
export const SORTIE = process.env.SORTIE || '/private/tmp/claude-501/s/526357019148/scratchpad/export-matiere';
export const DOSSIER_IMG = fileURLToPath(new URL('../../docs/img/export-matiere/', import.meta.url));
fs.mkdirSync(DOSSIER_IMG, { recursive: true });
fs.mkdirSync(SORTIE, { recursive: true });
export const MATIERE = 'Anatomie export matière';
export const COURS = { A: 'Cours A — tous les types', B: 'Cours B — sans diapo', C: 'Cours C — sans carte', G: 'Cours géant' };
export async function appareil(type) {
  const b = await appareilPJ(type, BASE);
  b.capture = async (nom) => { const s = await b.send('Page.captureScreenshot', { format: 'png' }); fs.writeFileSync(DOSSIER_IMG + nom + '-' + type + '.png', Buffer.from(s.result.data, 'base64')); };
  b.v = (c, m, d = '') => b.ok(c, m, d);
  b.bibliotheque = async () => {
    await b.clic(`[...document.querySelectorAll('.sb-item, .tab-item, .bb-item, nav button')].find((e) => /Biblio/.test((e.title || '') + ' ' + (e.getAttribute('aria-label') || '') + ' ' + e.innerText) && e.getBoundingClientRect().width > 0 && getComputedStyle(e).visibility !== 'hidden')`, 900);
    await dormir(800);
    // iPad : le panneau de l'arbre peut être replié → « Afficher le panneau »
    if (await b.ev(`!!document.querySelector('.lib-master.collapsed')`)) await b.clic(`document.querySelector('.lib-master.collapsed .split-handle')`, 800);
    await b.attendre(`!!document.querySelector('.lt-mat')`, 15000); await dormir(500);
  };
  // ouvre le menu « … » de la matière puis « Exporter… »
  b.ouvrirExport = async (matiere = MATIERE) => {
    const ok = await b.ev(`(() => { const m = [...document.querySelectorAll('.lt-mat')].find((e) => (e.querySelector('.lt-nom') || {}).textContent === ${JSON.stringify(matiere)});
      if (!m) return false; m.scrollIntoView({ block: 'center' }); m.querySelector('button[title="Actions sur la matière"]').click(); return true; })()`);
    await dormir(500);
    const ok2 = await b.clic(`[...document.querySelectorAll('button, [role=menuitem]')].find((e) => e.textContent.trim() === 'Exporter…')`, 900);
    return ok && ok2 && b.attendre(`!!document.querySelector('[data-export-matiere]')`, 5000);
  };
  b.choisir = async (titre) => b.clic(`[...document.querySelectorAll('[data-export-matiere] .exm-cours')].find((e) => e.innerText.includes(${JSON.stringify(titre)}))`, 250);
  b.diapo = (opt) => b.clic(`document.querySelector('[data-export-matiere] [data-diapo="${opt}"]')`, 250);
  b.lancer = async (ms = 240000) => {
    await b.ev(`window.__dernierExportMatiere = null; 1`);
    await b.clic(`document.querySelector('[data-export-matiere] [data-act="exporter-matiere"]')`, 300);
    await b.attendre(`!!window.__dernierExportMatiere || !!document.querySelector('[data-export-matiere] .fj-erreur')`, ms, 300);
    await dormir(800);
    return b.ev(`(document.querySelector('[data-export-matiere] [data-fait]') || {}).innerText || (document.querySelector('[data-export-matiere] .fj-erreur') || {}).innerText || ''`);
  };
  // écrit le zip sur le disque et le décompresse ; rend { chemin, dossier, nom, octets }
  b.recuperer = async (etiquette) => {
    const r = await b.ev(`(async () => { const e = window.__dernierExportMatiere; if (!e) return null; const a = new Uint8Array(await e.blob.arrayBuffer()); let s = ''; for (let i = 0; i < a.length; i += 0x8000) s += String.fromCharCode.apply(null, a.subarray(i, i + 0x8000)); return { nom: e.nom, octets: e.octets, b64: btoa(s) }; })()`);
    if (!r) return null;
    const dossier = `${SORTIE}/${etiquette}-${type}`;
    fs.rmSync(dossier, { recursive: true, force: true }); fs.mkdirSync(dossier, { recursive: true });
    const chemin = `${dossier}.zip`;
    fs.writeFileSync(chemin, Buffer.from(r.b64, 'base64'));
    return { chemin, dossier, nom: r.nom, octets: r.octets };
  };
  b.fermer = () => b.ev(`(() => { const x = document.querySelector('.day-pop-head button[aria-label="Fermer"], .day-pop-head button'); x && x.click(); return 1; })()`);
  b.empreinte = () => b.S(`const out = {}; for (const st of ['questions', 'fiches', 'annotations', 'highlights']) { const l = (await S.getAll(st)).sort((a, c) => (a.id < c.id ? -1 : 1)); const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(l))); out[st] = l.length + ':' + [...new Uint8Array(d)].slice(0, 6).map((v) => v.toString(16).padStart(2, '0')).join(''); } return out;`);
  return b;
}
