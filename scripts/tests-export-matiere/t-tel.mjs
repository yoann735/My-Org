// Téléphone (390×844 tactile) : le shell MOBILE de MedRevise n'a pas de Bibliothèque (mobile/MobileApp.jsx, choix du 07/10) —
// l'entrée « … › Exporter… » n'y existe donc pas. On vérifie ici que la FENÊTRE (montée telle quelle, mêmes données) tient sur un
// téléphone et que l'export complet (canvas, pdf-lib, zip, remise du fichier) marche dans un navigateur mobile.
import { appareil, dormir, COURS } from './commun.mjs';
const b = await appareil('tel');
await b.ouvrir();
const avant = await b.empreinte();
await b.ev(`(async () => {
  const R0 = await __imp('/node_modules/.vite/deps/react.js'); const R1 = await __imp('/node_modules/.vite/deps/react-dom_client.js'); const React = R0.createElement ? R0 : R0.default; const RDC = R1.createRoot ? R1 : R1.default;
  const S = await __imp('/src/medrevise/lib/storage.js'); const { ExportMatiere } = await __imp('/src/medrevise/components/ExportMatiere.jsx');
  const db = {}; for (const st of ['questions', 'fiches', 'matieres', 'sources']) db[st] = await S.getAll(st);
  const m = db.matieres.find((x) => x.id === 'emx-m');
  const el = document.createElement('div'); el.id = 'banc-export'; document.body.appendChild(el);
  RDC.createRoot(el).render(React.createElement(ExportMatiere, { ctx: { db }, matiere: m, libelle: m.nom, onFermer: () => {} }));
  return 1; })()`);
await b.attendre(`!!document.querySelector('[data-export-matiere]')`, 8000); await dormir(600);
const L = await b.ev(`(() => { const r = document.querySelector('[data-export-matiere]').closest('.day-pop, [role=dialog]') || document.querySelector('[data-export-matiere]'); const q = r.getBoundingClientRect();
  const bt = [...document.querySelectorAll('[data-export-matiere] .exm-cours, [data-export-matiere] .seg-btn, [data-export-matiere] .btn')].map((e) => e.getBoundingClientRect());
  return { gauche: q.left, droite: q.right, vw: innerWidth, debord: document.querySelector('[data-export-matiere]').scrollWidth > document.querySelector('[data-export-matiere]').clientWidth + 1, minH: Math.min(...bt.map((x) => x.height)), cours: document.querySelectorAll('[data-export-matiere] .exm-cours').length }; })()`);
b.v(L.gauche >= 0 && L.droite <= L.vw && !L.debord, 'fenêtre dans l’écran du téléphone, sans débordement horizontal', JSON.stringify(L));
b.v(L.minH >= 30 && L.cours === 3, 'cibles tactiles assez grandes, 3 cours listés', String(L.minH));
await b.choisir(COURS.A); await b.choisir(COURS.B); await b.diapo('deux');
await b.capture('fenetre');
const msg = await b.lancer();
b.v(/\.zip/.test(msg), 'export A + B (diapo les deux) terminé sur téléphone', msg.replace(/\s+/g, ' '));
await b.capture('fenetre-fini');
const r = await b.ev(`(async () => { const { lireZip } = await __imp('/src/medrevise/lib/zipLecture.js'); const z = await lireZip(window.__dernierExportMatiere.blob); const n = [...z.keys()];
  const md = await z.get('01-Cours-A-tous-les-types/flashcards.md').text(); return { n: n.length, a: n.filter((x) => x.startsWith('01-')).length, cartes: (md.match(/^## Carte /gm) || []).length, annote: n.includes('01-Cours-A-tous-les-types/diapo-annote.pdf'), masques: n.includes('01-Cours-A-tous-les-types/images/carte-006-masques.png') }; })()`);
b.v(r.cartes === 9 && r.annote && r.masques, 'ZIP complet (9 cartes, images à masques, diapo annoté)', JSON.stringify(r));
b.v(JSON.stringify(avant) === JSON.stringify(await b.empreinte()), 'lecture seule');
const errs = b.erreurs.filter((e) => !/validateDOMNesting/.test(e));
b.v(errs.length === 0, 'aucune erreur console', errs.join(' | ').slice(0, 300));
console.log(`[tel] ${b.echecs ? '❌ ' + b.echecs + ' échec(s)' : '✅ tout est vert'}`);
process.exit(0);
