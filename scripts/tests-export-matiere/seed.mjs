// Jeu de test « Export par matière » (node seed.mjs ordi|tablette|tel). Matière « Anatomie export matière » :
//  - Cours A — tous les types (diapo 3 pages + annotations : boîte « ANNOT-VISIBLE-A », surlignage, trait) : texte (À apprendre,
//    tags), trous, éléments à révéler, image recto, image « deux », occlusion à masques IMPORTÉS PAR IA (lireMasquesIA + nouvelleZone,
//    le chemin de l'import), Muscle (6 lignes, image générale, image par ligne), Tableau (masque choisi), Molécule (aspirine).
//  - Cours B — sans diapo (2 cartes texte, pas de PDF) ; Cours C — sans carte (diapo seul).
// Matière « Gros export » › « Cours géant » : 40 cartes, chacune une image bruitée 2000×1500 (~1,3 Mo) → flashcards.pdf > 25 Mo.
import { appareil, MATIERE, COURS } from './commun.mjs';
const type = process.argv[2] || 'ordi';
const gros = process.argv[3] !== 'sansgros';
const b = await appareil(type);
await b.vider();
await b.ouvrir();
const r = await b.S(`
  const { PDFDocument, StandardFonts, rgb } = await import('/node_modules/.vite/deps/pdf-lib.js');
  const { carteMolecule } = await __imp('/src/medrevise/molecule/carte.js');
  const chimie = await __imp('/src/medrevise/molecule/chimie.js');
  const { carteMuscle } = await __imp('/src/medrevise/lib/muscle.js');
  const { carteTableau } = await __imp('/src/medrevise/lib/carteTableau.js');
  const { lireMasquesIA } = await __imp('/src/medrevise/lib/masquesIA.js');
  const { nouvelleZone } = await __imp('/src/medrevise/pages/ImportAnatomieVisuel.jsx');
  const sm2 = await __imp('/src/medrevise/lib/sm2.js');
  const today = sm2.todayISO();
  const diapo = async (titre, n) => { const d = await PDFDocument.create(); const f = await d.embedFont(StandardFonts.HelveticaBold);
    for (let i = 1; i <= n; i++) { const p = d.addPage([842, 595]); p.drawRectangle({ x: 0, y: 515, width: 842, height: 80, color: rgb(0.1, 0.3, 0.5) }); p.drawText(titre + ' — diapo ' + i, { x: 40, y: 545, size: 26, font: f, color: rgb(1, 1, 1) }); p.drawText('Contenu de la diapositive ' + i + ' : le membre supérieur', { x: 40, y: 400, size: 18, font: f }); }
    return S.putBlob(new Blob([await d.save()], { type: 'application/pdf' })); };
  const image = async (texte, teinte, { w = 900, h = 600, bruit = false, q = 0.92 } = {}) => {
    const c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d');
    g.fillStyle = 'hsl(' + teinte + ',55%,85%)'; g.fillRect(0, 0, w, h);
    g.fillStyle = 'hsl(' + teinte + ',60%,38%)'; g.beginPath(); g.ellipse(w * 0.3, h * 0.5, w * 0.16, h * 0.3, 0.3, 0, 7); g.fill();
    g.fillRect(w * 0.58, h * 0.2, w * 0.3, h * 0.16); g.fillRect(w * 0.58, h * 0.62, w * 0.24, h * 0.14);
    g.fillStyle = '#111'; g.font = 'bold ' + Math.round(h / 14) + 'px sans-serif';
    g.fillText('Humérus', w * 0.6, h * 0.31); g.fillText('Radius', w * 0.6, h * 0.71); g.fillText(texte, 20, h - 24);
    if (bruit) { const d = g.getImageData(0, 0, w, h); for (let i = 0; i < d.data.length; i += 4) { const v = (Math.random() * 90) | 0; d.data[i] = (d.data[i] + v) & 255; d.data[i + 1] = (d.data[i + 1] + v * 2) & 255; } g.putImageData(d, 0, 0); }
    return S.putBlob(await new Promise((ok) => c.toBlob(ok, bruit ? 'image/jpeg' : 'image/png', q)));
  };
  await S.putMany('sources', [{ id: 'emx-s', nom: 'Section export matière', rappelsJ: true }]);
  await S.putMany('matieres', [{ id: 'emx-m', sourceId: 'emx-s', nom: ${JSON.stringify(MATIERE)}, ordre: 0 }, { id: 'emx-g', sourceId: 'emx-s', nom: 'Gros export', ordre: 1 }]);
  const C = ${JSON.stringify(COURS)};
  await S.putMany('fiches', [
    { id: 'emx-a', matiereId: 'emx-m', titre: C.A, type: 'standard', ordre: 0, pdfId: await diapo(C.A, 3), pdfName: 'a.pdf' },
    { id: 'emx-b', matiereId: 'emx-m', titre: C.B, type: 'standard', ordre: 1 },
    { id: 'emx-c', matiereId: 'emx-m', titre: C.C, type: 'standard', ordre: 2, pdfId: await diapo(C.C, 2), pdfName: 'c.pdf' },
    { id: 'emx-gr', matiereId: 'emx-g', titre: C.G, type: 'standard', ordre: 0 },
  ]);
  // annotations du diapo A (le modèle du lecteur)
  const boite = S.newNoteBox({ ficheId: 'emx-a', page: 1, x: 0.55, y: 0.45, width: 0.35, height: 0.14, couleur: 'jaune-franc', fond: 'plein', content: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'ANNOT-VISIBLE-A : nerf radial !' }] }] } });
  const trait = S.newTrait({ ficheId: 'emx-a', page: 2, points: [[0.1, 0.8], [0.3, 0.85], [0.5, 0.8], [0.7, 0.9]], couleur: 'rouge', epaisseur: 0.008, aimant: false, mode: 'stylo', opacite: 1 });
  await S.putMany('annotations', [boite, trait]);
  await S.put('highlights', S.newHighlight({ ficheId: 'emx-a', page: 1, texte: 'le membre supérieur', couleur: 'jaune', rects: [{ x: 0.04, y: 0.3, width: 0.6, height: 0.05 }] }));
  const id = (k, s) => 'q' + (Date.UTC(2026, 10, 1, 9) + k * 60000).toString(36) + s;
  const neuve = { historique: [], nouvelle: true, intervalDays: 1, dueDate: today, j0Date: today, capped: false, termine: false, missed: 0 };
  const base = (k, s, o) => ({ id: id(k, s), type: 'flashcard', ficheId: 'emx-a', difficulte: 2, tags: [], concept: o.theme || '', indice: null, a_retenir: '', ...neuve, ...o });
  const [iScap, iOcc, iMus, iOri, iIns] = [await image('Scapula', 30), await image('Membre sup.', 200, { w: 1800, h: 1200 }), await image('Biceps', 350), await image('Origine', 120), await image('Insertion', 270)];
  // occlusion : masques produits « par une IA » (JSON collé) → lireMasquesIA → nouvelleZone (exactement le chemin de l'import)
  const ia = lireMasquesIA(JSON.stringify({ format: 'medrevise-masques', version: 1, masques: [{ label: 'Humérus', x: 0.59, y: 0.24, w: 0.2, h: 0.1 }, { label: 'Radius', x: 0.59, y: 0.64, w: 0.18, h: 0.1 }, { label: 'Tête humérale', x: 0.16, y: 0.25, w: 0.26, h: 0.2 }] }), { W: 1800, H: 1200 });
  const coches = ia.masques.map((m, i) => nouvelleZone({ shape: 'rect', rect: { x: m.x, y: m.y, w: m.w, h: m.h } }, { numero: i + 1, texte: m.label }));
  coches.push({ id: 'etq1', kind: 'point', ancre: { x: 0.2, y: 0.85 }, boite: { x: 0.2, y: 0.85 }, texte: 'Vue antérieure', couleur: '#1b1b2b' });
  const OCL = await chimie.chargerOCL();
  const asp = chimie.exporter(OCL, chimie.lire(OCL, { smiles: 'CC(=O)Oc1ccccc1C(=O)O' }));
  const muscle = carteMuscle({ nom: 'Biceps brachial', theme: 'Myologie', indice: 'Deux chefs', aRetenir: 'Supinateur puissant',
    lignes: { origine: 'Chef long : tubercule supra-glénoïdal\\nChef court : processus coracoïde', trajet: 'Loge antérieure du bras', insertion: 'Tubérosité radiale', action: 'Flexion du coude, supination', innervation: 'Nerf musculo-cutané (C5–C6)', topographie: 'Superficiel, loge antérieure' },
    images: { origine: { imageId: iOri }, insertion: { imageId: iIns } }, imageGenerale: { imageId: iMus, auRecto: true } });
  const tableau = carteTableau({ titre: 'Muscles de la fesse — insertions', theme: 'Myologie', colonnes: ['Muscle', 'Origine', 'Insertion'],
    lignes: [['Grand glutéal', 'Ilium, sacrum, coccyx', 'Tubérosité glutéale'], ['Moyen glutéal', 'Face glutéale de l’ilium', 'Grand trochanter'], ['Piriforme', 'Face pelvienne du sacrum', 'Grand trochanter']],
    masque: { cellules: [[false, true, true], [false, true, true], [false, false, true]], noms: [false, false, true] } });
  const mol = carteMolecule({ nom: 'Aspirine', smiles: asp.smiles, molfile: asp.molfile, formule: asp.formule, sens: 'nom-molecule', theme: 'Pharmacologie' });
  const cartes = [
    base(1, 'te', { theme: 'Ostéologie', recto: 'Quel os forme le squelette du bras ? (α-test → OK)', verso: 'L’humérus.\\nDeuxième ligne : $\\\\alpha$ = 30°', tags: ['os', 'bras'], aApprendre: true, indice: 'Un seul os', a_retenir: 'Bras = humérus' }),
    base(2, 'tr', { theme: 'Ostéologie', recto: 'Le {{radius}} est en dehors de l’{{ulna}}.', verso: 'Radius latéral, ulna médiale.', cloze: ['radius', 'ulna'] }),
    base(3, 'el', { theme: 'Rein', recto: 'Les 4 fonctions du rein ?', verso: 'Quatre fonctions :', items: [{ text: 'Épuration des déchets azotés', masked: true }, { text: 'Équilibre hydro-électrolytique', masked: true }, { text: 'Équilibre acido-basique', masked: false }, { text: 'Fonctions endocrines (EPO, rénine)', masked: true }] }),
    base(4, 'im', { theme: 'Ostéologie', recto: 'Quel os est montré ?', verso: 'La scapula.', imageId: iScap, imagePlace: 'recto' }),
    base(5, 'id', { theme: 'Ostéologie', recto: 'Même image des deux côtés', verso: 'Toujours la scapula.', imageId: iScap, imagePlace: 'deux' }),
    base(6, 'oc', { theme: 'Ostéologie', recto: 'Que cachent les masques ?', verso: 'Humérus · Radius · Tête humérale', versoAuto: true, occlusion: { imageId: iOcc, imageW: 1800, imageH: 1200, coches } }),
    { ...base(7, 'mu', {}), ...muscle, id: id(7, 'mu'), ficheId: 'emx-a' },
    { ...base(8, 'ta', {}), ...tableau, id: id(8, 'ta'), ficheId: 'emx-a' },
    { ...base(9, 'mo', {}), ...mol, id: id(9, 'mo'), ficheId: 'emx-a' },
    base(10, 'b1', { ficheId: 'emx-b', theme: 'Cœur', recto: 'Combien de cavités dans le cœur ?', verso: 'Quatre : 2 oreillettes, 2 ventricules.' }),
    base(11, 'b2', { ficheId: 'emx-b', theme: 'Cœur', recto: 'Valve entre OG et VG ?', verso: 'La valve mitrale.', tags: ['valves'] }),
  ];
  await S.putMany('questions', cartes);
  let ng = 0;
  if (${gros}) {
    const l = [];
    for (let k = 0; k < 40; k++) l.push(base(100 + k, 'g' + k, { ficheId: 'emx-gr', theme: 'Lot', recto: 'Carte géante ' + (k + 1), verso: 'Réponse ' + (k + 1), imageId: await image('Géante ' + (k + 1), (k * 37) % 360, { w: 2000, h: 1500, bruit: true, q: 0.95 }), imagePlace: 'recto' }));
    await S.putMany('questions', l); ng = l.length;
  }
  return { cartes: cartes.length, gros: ng, masquesIA: ia.masques.length, avert: ia.avertissements };
`);
console.log(`[${type}] seed`, JSON.stringify(r), b.erreurs.slice(0, 3));
process.exit(0);
