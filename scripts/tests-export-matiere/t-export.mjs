// Banc « Export par matière » sur un appareil : node t-export.mjs ordi|tablette|tel (après node seed.mjs <même appareil>).
// Vérifie : fenêtre (cours, compteurs, options), export de 2 cours (A tous types + B sans diapo) avec diapo « les deux », contenu du
// ZIP (nombre de cartes, .md = texte des cartes, images PNG lisibles, annotations dans diapo-annote.pdf), cours sans carte, gros cours
// découpé (> 25 Mo, ordinateur), non-régression (export ZIP des flashcards, Export spécial IA), lecture seule, console propre.
import fs from 'node:fs';
import { execSync } from 'node:child_process';
import { appareil, dormir, MATIERE, COURS, SORTIE } from './commun.mjs';
const type = process.argv[2] || 'ordi';
const b = await appareil(type);
await b.ouvrir();
const avant = await b.empreinte();

// analyse d'un zip DANS la page (mêmes modules que l'app : lireZip, pdf.js) ; rend la liste des fichiers et ce qu'il faut vérifier
const analyser = (rendre = []) => b.ev(`(async () => {
  const { lireZip } = await __imp('/src/medrevise/lib/zipLecture.js');
  const { openPdf } = await __imp('/src/medrevise/pdf/pdfjsSetup.js');
  const z = await lireZip(window.__dernierExportMatiere.blob);
  const out = { fichiers: {}, pdf: {}, md: {}, images: {}, rendus: {} };
  for (const [nom, bl] of z) out.fichiers[nom] = bl.size;
  for (const [nom, bl] of z) {
    if (nom.endsWith('.md')) out.md[nom] = await bl.text();
    if (nom.endsWith('.png')) { const im = await createImageBitmap(bl); out.images[nom] = [im.width, im.height]; im.close(); }
    if (nom.endsWith('.pdf')) {
      const doc = await openPdf(new Uint8Array(await bl.arrayBuffer()));
      let t = ''; for (let i = 1; i <= doc.numPages; i++) { const p = await doc.getPage(i); const c = await p.getTextContent(); t += c.items.map((x) => x.str + (x.hasEOL ? '\\n' : ' ')).join('') + '\\n'; }
      out.pdf[nom] = { pages: doc.numPages, texte: t };
      if (${JSON.stringify(rendre)}.some((r) => nom.endsWith(r))) {
        out.rendus[nom] = [];
        for (let i = 1; i <= Math.min(doc.numPages, 8); i++) { const p = await doc.getPage(i); const vp = p.getViewport({ scale: 1.6 }); const cv = document.createElement('canvas'); cv.width = vp.width; cv.height = vp.height; await p.render({ canvasContext: cv.getContext('2d'), viewport: vp }).promise; out.rendus[nom].push(cv.toDataURL('image/png')); }
      }
      doc.loadingTask && doc.loadingTask.destroy();
    }
  }
  return out;
})()`);
const ecrireRendus = (a, etiquette) => { for (const [nom, l] of Object.entries(a.rendus)) l.forEach((d, i) => fs.writeFileSync(`${SORTIE}/${etiquette}-${type}-${nom.replace(/\//g, '_')}-p${i + 1}.png`, Buffer.from(d.split(',')[1], 'base64'))); };

await b.bibliotheque();
b.v(await b.ouvrirExport(), 'menu « … » de la matière › « Exporter… » ouvre la fenêtre');
const liste = await b.ev(`[...document.querySelectorAll('[data-export-matiere] .exm-cours')].map((e) => [e.querySelector('.exm-nom').textContent, Number(e.querySelector('[data-n]').dataset.n)])`);
b.v(JSON.stringify(liste) === JSON.stringify([[COURS.A, 9], [COURS.B, 2], [COURS.C, 0]]), 'les 3 cours de la matière, avec leur nombre de cartes', JSON.stringify(liste));
b.v(await b.ev(`document.querySelector('[data-export-matiere] [data-act="exporter-matiere"]').disabled`), 'Exporter désactivé tant qu’aucun cours n’est choisi');
b.v(await b.ev(`!document.querySelector('[data-export-matiere] input[type=checkbox]')`), 'aucune case à cocher native');
const sansInfobulle = await b.ev(`[...document.querySelectorAll('[data-export-matiere] button')].filter((x) => !(x.title || x.getAttribute('aria-label') || x.dataset.infobulle)).length`);
b.v(sansInfobulle === 0, 'infobulle sur chaque bouton de la fenêtre', String(sansInfobulle));
await b.clic(`document.querySelector('[data-export-matiere] [data-act="tout"]')`, 300);
b.v(await b.ev(`document.querySelectorAll('[data-export-matiere] .exm-cours.on').length`) === 3, '« Tout sélectionner » choisit les 3 cours');
await b.clic(`document.querySelector('[data-export-matiere] [data-act="tout"]')`, 300);
await b.choisir(COURS.A); await b.choisir(COURS.B); await b.diapo('deux');
b.v(await b.ev(`document.querySelectorAll('[data-export-matiere] .exm-cours.on').length`) === 2, 'deux cours choisis aux pastilles');
await b.capture('fenetre');
const msg = await b.lancer();
b.v(/medrevise-.*\.zip/.test(msg), 'export A + B terminé, ZIP remis', msg.replace(/\s+/g, ' '));
await b.capture('fenetre-fini');
const z1 = await b.recuperer('ab');
execSync(`cd "${z1.dossier}" && unzip -q -o "${z1.chemin}"`);
const a = await analyser(type === 'ordi' ? ['01-Cours-A-tous-les-types/flashcards.pdf', 'diapo-annote.pdf'] : ['01-Cours-A-tous-les-types/flashcards.pdf']);
if (type === 'ordi' || type === 'tel') ecrireRendus(a, 'ab');
const F = Object.keys(a.fichiers);
const dA = '01-Cours-A-tous-les-types/', dB = '02-Cours-B-sans-diapo/';
b.v(F.includes('LISEZ-MOI.md'), 'LISEZ-MOI.md à la racine');
for (const f of ['flashcards.pdf', 'flashcards.md', 'diapo-original.pdf', 'diapo-annote.pdf']) b.v(F.includes(dA + f), `A : ${f}`);
b.v(F.includes(dB + 'flashcards.pdf') && F.includes(dB + 'flashcards.md') && !F.some((x) => x.startsWith(dB + 'diapo')), 'B : flashcards, pas de diapo (cours sans PDF)');
const cartes0 = await b.S(`return (await S.getAll('questions')).filter((q) => q.ficheId === 'emx-a')`);
const mdA = a.md[dA + 'flashcards.md'], txA = a.pdf[dA + 'flashcards.pdf'].texte;
b.v((mdA.match(/^## Carte \d+ — /gm) || []).length === 9 && (a.md[dB + 'flashcards.md'].match(/^## Carte \d+ — /gm) || []).length === 2, 'nombre de cartes exact dans les .md (9 et 2)');
b.v([1, 2, 3, 4, 5, 6, 7, 8, 9].every((n) => txA.includes('Carte ' + n)) && !txA.includes('Carte 10'), 'flashcards.pdf A : cartes 1 à 9 numérotées');
// texte EXACT : chaque recto / verso / ligne / case des cartes figure tel quel dans le .md
const cartes = await b.S(`return (await S.getAll('questions')).filter((q) => q.ficheId === 'emx-a' || q.ficheId === 'emx-b')`);
const manquants = [];
for (const q of cartes) {
  const md = a.md[(q.ficheId === 'emx-a' ? dA : dB) + 'flashcards.md'];
  const construite = !!(q.muscle || q.tableau); // verso CONSTRUIT (mise à plat des lignes / cases) : ses morceaux sont vérifiés un par un
  const morceaux = [q.recto, construite ? null : q.verso, q.indice, q.a_retenir, ...(q.items || []).map((x) => x.text), ...Object.values((q.muscle && q.muscle.lignes) || {}).flatMap((x) => String(x).split('\n')), ...((q.tableau && q.tableau.lignes) || []).flat(), q.molecule && q.molecule.smiles].filter((x) => x);
  for (const m of morceaux) if (!md.includes(m)) manquants.push(m);
}
b.v(manquants.length === 0, 'flashcards.md contient le texte EXACT de chaque carte (recto, verso, éléments, lignes Muscle, cases, SMILES)', manquants.slice(0, 4).join(' | '));
for (const t of ['Humérus', 'Radius', 'Tête humérale', 'Vue antérieure', 'Biceps brachial', 'Nerf musculo-cutané (C5–C6)', 'Grand trochanter', 'Aspirine', 'SMILES : ' + (cartes0.find((q) => q.molecule) || { molecule: {} }).molecule.smiles, 'Épuration des déchets azotés', 'À apprendre', 'Tags : os, bras', 'α-test → OK', '[1 : ______]', 'Topographie'])
  b.v(txA.includes(t), `flashcards.pdf A : texte « ${t} » présent (texte réel, extractible)`);
const ims = a.images;
const imA = Object.keys(ims).filter((x) => x.startsWith(dA));
b.v(['carte-004.png', 'carte-005.png', 'carte-006.png', 'carte-006-masques.png', 'carte-007.png', 'carte-007-origine.png', 'carte-007-insertion.png', 'carte-009-molecule.png'].every((n) => imA.includes(dA + 'images/' + n)), 'images/ : nommées par numéro de carte (occlusion + masques, Muscle par ligne, molécule)', imA.map((x) => x.split('/').pop()).join(', '));
b.v(ims[dA + 'images/carte-006.png'][0] === 1600 && ims[dA + 'images/carte-006-masques.png'][0] === 1600, 'image à masques 1800 px → PNG 1600 px de large (plafond)', JSON.stringify(ims[dA + 'images/carte-006-masques.png']));
b.v(imA.every((x) => mdA.includes(x.slice(dA.length))), 'chaque image est citée dans flashcards.md');
b.v(a.pdf[dA + 'diapo-annote.pdf'].texte.includes('ANNOT-VISIBLE-A'), 'diapo-annote.pdf : la boîte annotée est sur la page');
b.v(!a.pdf[dA + 'diapo-original.pdf'].texte.includes('ANNOT-VISIBLE-A') && a.pdf[dA + 'diapo-original.pdf'].pages === 3, 'diapo-original.pdf : 3 pages, sans annotation');
b.v(/01-Cours-A-tous-les-types\/\*\* — /.test(a.md['LISEZ-MOI.md']) && a.md['LISEZ-MOI.md'].includes('pas de diapo'), 'LISEZ-MOI.md : un paragraphe par cours, « pas de diapo » pour B');
b.v(Object.entries(a.fichiers).filter(([n]) => n.endsWith('.pdf')).every(([, s]) => s <= 25 * 1024 * 1024), 'aucun PDF > 25 Mo');
fs.writeFileSync(`${SORTIE}/ab-${type}-resume.json`, JSON.stringify({ fichiers: a.fichiers, images: a.images }, null, 1));

// cours sans carte
await b.choisir(COURS.A); await b.choisir(COURS.B); await b.choisir(COURS.C);
const m2 = await b.lancer();
b.v(/\.zip/.test(m2), 'export du cours sans carte (diapo les deux) terminé');
const c = await analyser();
const dC = '01-Cours-C-sans-carte/';
b.v(c.md[dC + 'flashcards.md'].includes('aucune flashcard') && c.pdf[dC + 'flashcards.pdf'].texte.includes('aucune flashcard'), 'cours sans carte : flashcards.md / .pdf le disent');
b.v(!!c.fichiers[dC + 'diapo-original.pdf'] && !!c.fichiers[dC + 'diapo-annote.pdf'], 'cours sans carte : ses deux diapos');
await b.fermer(); await dormir(500);

// non-régression : export ZIP des flashcards existant (même menu), Export spécial IA (module du lecteur)
await b.ev(`(() => { const m = [...document.querySelectorAll('.lt-mat')].find((e) => (e.querySelector('.lt-nom') || {}).textContent === ${JSON.stringify(MATIERE)}); m.querySelector('button[title="Actions sur la matière"]').click(); return 1; })()`); await dormir(500);
b.v(await b.clic(`[...document.querySelectorAll('button')].find((e) => /^Exporter les flashcards \\(11\\)…$/.test(e.textContent.trim()))`, 900), 'menu de la matière : « Exporter les flashcards (11)… » toujours là');
await b.ev(`window.__dernierExportFC = null; 1`);
await b.clic(`document.querySelector('[data-export-flashcards] [data-act="exporter-fc"]')`, 300);
await b.attendre(`!!window.__dernierExportFC`, 60000);
const fc = await b.ev(`(async () => { const { lireZip } = await __imp('/src/medrevise/lib/zipLecture.js'); const z = await lireZip(window.__dernierExportFC.blob); const j = JSON.parse(await z.get('flashcards.json').text()); return { n: j.items.length, fichiers: [...z.keys()].length, format: j.format }; })()`);
b.v(fc.n === 11 && fc.format === 'medrevise-flashcards', 'export ZIP des flashcards inchangé (11 cartes, flashcards.json)', JSON.stringify(fc));
await b.fermer(); await dormir(400);
const ia = await b.S(`const E = await __imp('/src/medrevise/pdf/exportIA.js'); const f = await S.getOne('fiches', 'emx-a');
  const ann = (await S.getAll('annotations')).filter((a) => a.ficheId === 'emx-a'); const hl = (await S.getAll('highlights')).filter((h) => h.ficheId === 'emx-a');
  const src = await E.preparerSourceIA({ titre: f.titre, pdfId: f.pdfId, highlights: hl, annotations: ann, ordrePages: [1, 2, 3], portee: 'cours' });
  const r = await E.pdfIA(src); return { nb: src.nb, pages: r.nbPages, octets: r.octets.length };`);
b.v(ia.nb === 1 && ia.pages === 3 && ia.octets > 10000, 'Export spécial IA inchangé (1 boîte repérée, PDF de 3 pages)', JSON.stringify(ia));

// gros cours : découpage > 25 Mo (ordinateur)
if (type === 'ordi' && process.argv[3] !== 'sansgros') {
  await b.ouvrirExport('Gros export');
  await b.clic(`document.querySelector('[data-export-matiere] [data-act="tout"]')`, 300);
  const t0 = Date.now();
  const m3 = await b.lancer(600000);
  const g = await b.ev(`(async () => { const { lireZip } = await __imp('/src/medrevise/lib/zipLecture.js'); const z = await lireZip(window.__dernierExportMatiere.blob); const o = {}; for (const [n, x] of z) if (n.endsWith('.pdf') || n.endsWith('.md')) o[n] = x.size; return o; })()`);
  const parts = Object.entries(g).filter(([n]) => /flashcards-partie-\d+\.pdf$/.test(n));
  b.v(parts.length >= 2 && parts.every(([, s]) => s <= 25 * 1024 * 1024), `gros cours : flashcards.pdf découpé en ${parts.length} parties ≤ 25 Mo (${((Date.now() - t0) / 1000).toFixed(0)} s)`, JSON.stringify(g) + ' ' + m3.replace(/\s+/g, ' '));
  const nbCartes = await b.ev(`(async () => { const { lireZip } = await __imp('/src/medrevise/lib/zipLecture.js'); const { openPdf } = await __imp('/src/medrevise/pdf/pdfjsSetup.js'); const z = await lireZip(window.__dernierExportMatiere.blob); let n = 0;
    for (const [nom, x] of z) if (/partie/.test(nom)) { const d = await openPdf(new Uint8Array(await x.arrayBuffer())); for (let i = 1; i <= d.numPages; i++) { const t = (await (await d.getPage(i)).getTextContent()).items.map((y) => y.str).join(' '); n += (t.match(/Carte géante \\d+/g) || []).length; } } return n; })()`);
  b.v(nbCartes === 40, 'gros cours : les 40 cartes réparties dans les parties', String(nbCartes));
  await b.fermer();
}
const apres = await b.empreinte();
b.v(JSON.stringify(avant) === JSON.stringify(apres), 'lecture seule : cartes, cours, annotations, surlignages inchangés', JSON.stringify(apres));
const errs = b.erreurs.filter((e) => !/validateDOMNesting/.test(e));
b.v(errs.length === 0, 'aucune erreur console', errs.join(' | ').slice(0, 300));
console.log(`[${type}] ${b.echecs ? '❌ ' + b.echecs + ' échec(s)' : '✅ tout est vert'}`);
process.exit(0);
