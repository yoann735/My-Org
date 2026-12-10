// Annotations complètes — format « medrevise-annotations » v1 (10/12, src/medrevise/lib/annotationsCompletes.js).
// Aller-retour : exporter puis réimporter redonne les mêmes annotations (mêmes champs de rendu), à l'id près.
import { describe, it, expect, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

// connecteurs.js lit l'épaisseur par défaut d'une flèche dans pdfShared.js, qui charge pdf.js (navigateur) : simulé
vi.mock('../../src/medrevise/pdf/pdfShared.js', () => ({ lireTaille: () => 2.5 }));
const { connecteursDe } = await import('../../src/medrevise/pdf/connecteurs.js');
const { newNoteBox, newHighlight, newTrait } = await import('../../src/medrevise/lib/storage.js');
const A = await import('../../src/medrevise/lib/annotationsCompletes.js');

const fab = { newNoteBox, newHighlight, newTrait };
const brut = readFileSync(fileURLToPath(new URL('./exemple.json', import.meta.url)), 'utf8');
const couleurValide = (c) => /^#[0-9a-f]{6}$/i.test(c) || ['jaune-franc', 'bleu', 'rouge', 'jaune', 'noir'].includes(c);
const OPTS = { ficheId: 'f1', nbPages: 10, couleurValide, importId: 'imp1' };

/** un enregistrement sans ce qui change d'un import à l'autre (ids, dates, import) ; les ids cités deviennent des rangs */
function sansIds(recs) {
  const rang = new Map(recs.map((r, i) => [r.id, '#' + i]));
  const net = (v) => (typeof v === 'string' && rang.has(v) ? rang.get(v) : v);
  const nettoyer = (o) => {
    if (Array.isArray(o)) return o.map(nettoyer);
    if (!o || typeof o !== 'object') return net(o);
    const r = {};
    for (const [k, v] of Object.entries(o)) {
      if (['id', 'createdAt', 'updatedAt', 'importId'].includes(k) && typeof v === 'string' && k !== 'id') continue;
      if (k === 'id') { if (rang.has(v)) r.id = net(v); continue; } // id d'une flèche : propre à chaque import
      r[k] = nettoyer(v);
    }
    return r;
  };
  return recs.map((r) => nettoyer(r)).map(({ id, ...reste }) => reste); // eslint-disable-line no-unused-vars
}
let n = 0; const genId = () => 'flx' + (++n);

describe('lecture et aperçu', () => {
  it('lit l’exemple, compte par page, sans avertissement', () => {
    const { doc, erreur } = A.lireAnnotations(brut);
    expect(erreur).toBeUndefined();
    const ap = A.apercuImport(doc, { nbPages: 10, couleurValide });
    expect(ap.avertissements).toEqual([]);
    expect(ap.parPage).toEqual([
      { page: 2, boites: 1, groupes: 0, fleches: 2, surlignages: 1, contours: 0, traits: 0 },
      { page: 3, boites: 2, groupes: 1, fleches: 3, surlignages: 1, contours: 1, traits: 0 },
    ]);
    expect(A.resumeTotal(ap.total)).toBe('3 boîtes, 1 groupe, 5 flèches, 2 surlignages, 1 contour');
  });
  it('refuse un mauvais format ; avertit page inconnue, couleur inconnue, parent manquant', () => {
    expect(A.lireAnnotations('{"format":"x","version":1}').erreur).toMatch(/Format inconnu/);
    expect(A.lireAnnotations('pas du json').erreur).toMatch(/JSON valide/);
    const { doc } = A.lireAnnotations(JSON.stringify({ format: 'medrevise-annotations', version: 1,
      boites: [{ cle: 'b', page: 99, x: 0, y: 0, largeur: 0.1, hauteur: 0.1 }, { cle: 'c', page: 1, parent: 'zz', couleur: 'fuchsia', x: 0, y: 0, largeur: 0.1, hauteur: 0.1 }] }));
    const av = A.apercuImport(doc, { nbPages: 5, couleurValide }).avertissements.join('\n');
    expect(av).toMatch(/page 99 inconnue/);
    expect(av).toMatch(/couleur inconnue « fuchsia »/);
    expect(av).toMatch(/groupe parent « zz » introuvable/);
  });
});

describe('import : des annotations ordinaires', () => {
  const { doc } = A.lireAnnotations(brut);
  const { highlights, annotations } = A.construireImport(doc, fab, { ...OPTS, genId });
  const boite = (titre) => annotations.find((a) => a.kind === 'libre' && JSON.stringify(a.content).includes(titre));
  it('groupe, sous-boîtes, flèches reliées, contour pointillé, gras', () => {
    expect(highlights).toHaveLength(2);
    const contour = annotations.find((a) => a.kind === 'trait');
    expect(contour).toMatchObject({ ferme: true, pointille: true, type: 'trait', mode: 'dessin', rendu: 'droit', couleur: '#0e7c86', source: 'claude', importId: 'imp1' });
    const g = boite('Compartiment');
    expect(g).toMatchObject({ kind: 'libre', type: 'boite', groupe: true, page: 3, largeurFixe: true, gabarit: 'carte', fond: 'teinte' });
    expect(g.fleches[0]).toMatchObject({ traitId: contour.id, x: 0.66, y: 0.52, points: [{ x: 0.68, y: 0.48 }] });
    const b1 = boite('Nerf fémoral'), b2 = boite('Artère');
    expect(b1.parentId).toBe(g.id);
    expect(b2.parentId).toBe(g.id);
    const s1 = highlights.find((h) => h.page === 3);
    expect(b1.fleches[0]).toMatchObject({ surlignageId: s1.id, points: [{ x: 0.66, y: 0.26 }, { x: 0.63, y: 0.3 }] });
    // flèche sans x, y : arrivée calculée sur le bord du surlignage le plus proche de la boîte (à droite, mi-hauteur)
    expect(b2.fleches[0]).toMatchObject({ surlignageId: s1.id, x: 0.6, y: 0.3225 });
    // gras → marque TipTap ; étiquette en petit italique gris ; titre en gras
    const paras = b1.content.content;
    expect(paras[0].content[0].marks.map((m) => m.type).sort()).toEqual(['italic', 'textStyle']);
    expect(paras[1].content[0]).toEqual({ type: 'text', text: 'Nerf fémoral', marks: [{ type: 'bold' }, { type: 'textStyle', attrs: { color: '#1e3a8a' } }] });
    expect(paras[0].content[0].marks).toContainEqual({ type: 'textStyle', attrs: expect.objectContaining({ color: '#64748b' }) });
    expect(b1).toMatchObject({ fondHex: '#eef4fb', bordHex: '#2563eb', couleurTexte: '#111827' });
    expect(b1.fleches[0].couleur).toBe('#2563eb');
    expect(g).toMatchObject({ entete: 'gauche', largeurEntete: 0.35, fondHex: '#e6f2f3' });
    expect(contour.fond).toBe(0.08);
    expect(paras[2].content[0]).toEqual({ type: 'text', text: 'Ovale noir', marks: [{ type: 'bold' }] });
    expect(paras[2].content[1]).toEqual({ type: 'text', text: ', «\u00a0N. crural\u00a0».' });
    // « \n » = nouveau paragraphe
    expect(b2.content.content.slice(1).map((p) => p.content[0].text)).toEqual(['Latérale à la veine.', 'Pouls palpable ici (ilio\u2011fémoral).']);
    const b3 = boite('Atlas');
    expect(b3.fleches).toHaveLength(2);
    expect(b3.fleches[1]).toMatchObject({ type: 'souple', x: 0.5, y: 0.5 });
    expect(annotations.every((a) => a.source === 'claude' && a.importId === 'imp1')).toBe(true);
  });
  it('les imports présents (pour « Retirer cet import »)', () => {
    expect(A.importsPresents(highlights, annotations)).toEqual([{ importId: 'imp1', n: 7, date: expect.any(String) }]);
  });
});

describe('aller-retour export → import', () => {
  const exporter = (hs, ans) => A.construireExport({ document: 'Cours', pages: [1, 2, 3], textes: new Map([[2, 'Colonne vertébrale cervicale atlas axis et suite'], [3, 'Région inguinale']]),
    highlights: hs, annotations: ans, connecteursDe }).doc;
  const reimporter = (doc) => A.construireImport(A.lireAnnotations(JSON.stringify(doc)).doc, fab, { ...OPTS, importId: 'imp2', genId });

  it('l’exemple : exporter puis réimporter redonne les mêmes annotations', () => {
    const un = A.construireImport(A.lireAnnotations(brut).doc, fab, { ...OPTS, genId });
    const doc = exporter(un.highlights, un.annotations);
    expect(doc.pages).toEqual([{ page: 2, empreinte: 'Colonne vertébrale cervicale atlas axis et suite' }, { page: 3, empreinte: 'Région inguinale' }]);
    // lisible : le texte exporté est celui du fichier (étiquette, titre, morceaux en gras)
    const b1 = doc.boites.find((b) => b.titre === 'Nerf fémoral');
    expect(b1).toMatchObject({ etiquette: 'Ajout · ce qu\'a dit la prof', texte: [{ t: 'Ovale noir', gras: true }, { t: ', «\u00a0N. crural\u00a0».' }] });
    expect(b1.contenu).toBeUndefined(); // texte simple : pas besoin du contenu brut
    const deux = reimporter(doc);
    expect(sansIds([...deux.highlights, ...deux.annotations])).toEqual(sansIds([...un.highlights, ...un.annotations]));
    // et un second export est identique au premier, aux clés près
    const doc2 = exporter(deux.highlights, deux.annotations);
    const sansCles = (d) => JSON.parse(JSON.stringify(d).replace(/"(an|h)[a-z0-9]+"/gi, '"id"'));
    expect(sansCles(doc2)).toEqual(sansCles(doc));
  });

  it('des annotations faites à la main (anciens champs, flèche principale, liste) reviennent à l’identique', () => {
    const liste = { type: 'doc', content: [{ type: 'bulletList', content: [{ type: 'listItem', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'un' }] }] }] }] };
    const main = { ...newNoteBox({ ficheId: 'f1', page: 2, x: 0.1, y: 0.1, width: 0.2, height: 0.05, couleur: 'bleu', content: liste }),
      fleche: true, ancre: { x: 0.4, y: 0.4, texte: 'atlas' } }; // boîte d'avant : sans fond, sans taille, flèche principale sans style
    const trait = { ...newTrait({ ficheId: 'f1', page: 2, points: [[0.1, 0.1], [0.2, 0.3], [0.3, 0.2]], couleur: 'rouge' }), rendu: 'cr', ep1000: 3 };
    const hl = newHighlight({ ficheId: 'f1', page: 2, texte: 'atlas', couleur: 'jaune', rects: [{ x: 0.1, y: 0.1, width: 0.1, height: 0.02 }] });
    const doc = exporter([hl], [main, trait]);
    expect(doc.boites[0].texte).toEqual([{ t: '• un' }]); // (10/12 soir) une liste à puces simple s'écrit « • … » (et revient en liste)
    const r = reimporter(doc);
    const b = r.annotations.find((a) => a.kind === 'libre');
    for (const k of ['x', 'y', 'width', 'height', 'couleur', 'content', 'page']) expect(b[k]).toEqual(main[k]);
    for (const k of ['fond', 'gabarit', 'largeurFixe', 'taille1000', 'bord1000', 'pad1000']) expect(b[k]).toBeUndefined();
    // la flèche principale devient une flèche de la liste, au même endroit, sans style ajouté
    expect(connecteursDe(b)).toEqual([expect.objectContaining({ x: 0.4, y: 0.4, texte: 'atlas' })]);
    expect(b.fleches[0].geo).toBeUndefined();
    expect(b.fleches[0].ep1000).toBeUndefined();
    const t = r.annotations.find((a) => a.kind === 'trait');
    for (const k of ['points', 'couleur', 'rendu', 'ep1000', 'mode', 'epaisseur']) expect(t[k]).toEqual(trait[k]);
    expect(t.ferme).toBeUndefined();
    expect(r.highlights[0]).toMatchObject({ rects: hl.rects, couleur: 'jaune', texte: 'atlas' });
  });
});

describe('empreintes et décalage de pages', () => {
  const { doc } = A.lireAnnotations(JSON.stringify({ format: 'medrevise-annotations', version: 1,
    pages: [{ page: 115, empreinte: 'Le nerf fémoral innerve le quadriceps' }, { page: 116, empreinte: 'Artère fémorale trigone de Scarpa' }] }));
  const textes = new Map([[1, 'Sommaire du cours'], [2, 'Rappels'], [3, 'Le nerf fémoral innerve le quadriceps fémoral'], [4, 'L’artère fémorale dans le trigone de Scarpa'], [5, 'Fin']]);
  it('contrôle : sans décalage, les empreintes ne correspondent pas', () => {
    expect(A.controlerEmpreintes(doc, textes, 0).every((e) => !e.ok)).toBe(true);
  });
  it('trouve le décalage (page 115 du fichier = page 3 du document)', () => {
    expect(A.chercherDecalage(doc, textes, 5)).toEqual({ decalage: -112, score: 1 });
    expect(A.controlerEmpreintes(doc, textes, -112).every((e) => e.ok)).toBe(true);
  });
  it('aucun décalage proposé si rien ne correspond', () => {
    expect(A.chercherDecalage(doc, new Map([[1, 'rien'], [2, 'autre']]), 2)).toBeNull();
  });
});

describe('groupes', () => {
  it('déplacer un groupe déplace ses sous-boîtes, pas les autres', () => {
    const g = { id: 'g', kind: 'libre', groupe: true, x: 0.5, y: 0.1, width: 0.3, height: 0.4 };
    const s = { id: 's', kind: 'libre', parentId: 'g', x: 0.52, y: 0.2, width: 0.2, height: 0.1 };
    const autre = { id: 'o', kind: 'libre', x: 0.1, y: 0.1, width: 0.1, height: 0.1 };
    const r = A.suiveursDuGroupe(g, { ...g, x: 0.4, y: 0.15 }, [g, s, autre]);
    expect(r).toHaveLength(1);
    expect(r[0].apres).toMatchObject({ id: 's', x: 0.42, y: 0.25 });
  });
  it('cadre d’un groupe créé à la main autour des boîtes choisies', () => {
    const c = A.cadreGroupe([{ x: 0.2, y: 0.3, width: 0.1, height: 0.1 }, { x: 0.4, y: 0.5, width: 0.1, height: 0.05 }], 0.01, 0.03);
    expect(c).toEqual({ x: 0.19, y: 0.26, width: 0.32, height: 0.30 });
  });
  it('les flèches vers un contour suivent son déplacement', () => {
    const t = { id: 't', kind: 'trait', points: [[0.1, 0.1], [0.3, 0.1], [0.3, 0.3]] };
    const b = { id: 'b', kind: 'libre', fleches: [{ id: 'f', traitId: 't', x: 0.3, y: 0.2 }, { id: 'f2', x: 0.9, y: 0.9 }] };
    const r = A.flechesSuivantTrait(t, [[0.2, 0.2], [0.4, 0.2], [0.4, 0.4]], [b]);
    expect(r[0].apres.fleches).toEqual([{ id: 'f', traitId: 't', x: 0.4, y: 0.3 }, { id: 'f2', x: 0.9, y: 0.9 }]);
  });
});

describe('groupes : le texte du groupe n’est jamais recouvert (10/12 soir)', () => {
  const doc = (entete, extra = {}) => A.lireAnnotations(JSON.stringify({ format: 'medrevise-annotations', version: 1, boites: [
    { cle: 'g', type: 'groupe', page: 1, x: 0.1, y: 0.5, largeur: 0.4, hauteur: 0.1, couleur: '#0e7c86', titre: 'Compartiment neuro-musculaire', texte: [{ t: 'En dehors (zone pointillée).' }], ...(entete ? { entete } : {}), ...extra },
    { cle: 'a', type: 'boite', parent: 'g', page: 1, x: 0.12, y: 0.505, largeur: 0.12, hauteur: 0.08, couleur: '#5b9bcb', titre: 'Muscle ilio‑psoas' },
    { cle: 'b', type: 'boite', parent: 'g', page: 1, x: 0.3, y: 0.505, largeur: 0.12, hauteur: 0.08, couleur: '#5b9bcb', titre: 'Nerf fémoral' },
  ] })).doc;
  const construire = (d) => A.construireImport(d, fab, { ...OPTS, genId, ratioPage: () => 0.75 });
  const parts = (r) => { const g = r.annotations.find((a) => a.groupe); return { g, e: r.annotations.filter((a) => a.parentId === g.id) }; };
  const hTexte = (g, l) => A.estimerHauteurTexte(g.content, l, { taille: g.taille1000, ratio: 0.75 });
  it('« haut » (défaut) : sous-boîtes sous le texte, groupe agrandi, signalé', () => {
    const r = construire(doc(null));
    const { g, e } = parts(r);
    expect(g.entete).toBe('haut');
    const bas = g.y + hTexte(g, g.width);
    for (const x of e) { expect(x.y).toBeGreaterThanOrEqual(bas); expect(x.y + x.height).toBeLessThanOrEqual(g.y + g.height + 1e-9); }
    expect(r.notes.join(' ')).toMatch(/2 sous-boîtes décalées hors du texte du groupe \(dessous\)/);
  });
  it('« gauche » : colonne de texte à gauche, sous-boîtes à côté', () => {
    const { g, e } = parts(construire(doc('gauche', { largeur_entete: 0.3 })));
    expect(g).toMatchObject({ entete: 'gauche', largeurEntete: 0.3 });
    const z = A.zoneEntete(g, hTexte(g, g.width * 0.3));
    for (const x of e) expect(x.x).toBeGreaterThanOrEqual(z.x + z.w);
    expect(g.height).toBeGreaterThanOrEqual(z.h - 1e-9);
  });
  it('« droite » : colonne à droite, sous-boîtes à gauche de la colonne', () => {
    const { g, e } = parts(construire(doc('droite', { largeur_entete: 0.35 })));
    const z = A.zoneEntete(g, hTexte(g, g.width * 0.35));
    for (const x of e) expect(x.x + x.width).toBeLessThanOrEqual(z.x + 1e-9);
  });
  it('sans chevauchement : rien ne bouge, rien n’est signalé', () => {
    const r = A.agencerGroupe({ x: 0.1, y: 0.1, width: 0.5, height: 0.3, entete: 'haut' }, [{ id: 'a', x: 0.12, y: 0.25, width: 0.1, height: 0.05 }], () => 0.05);
    expect(r.decales).toEqual([]);
    expect(r.enfants.get('a')).toEqual({ x: 0.12, y: 0.25 });
  });
});

describe('couleurs du fichier et typographie (10/12 soir)', () => {
  const d = A.lireAnnotations(JSON.stringify({ format: 'medrevise-annotations', version: 1, boites: [
    { cle: 'b', page: 1, x: 0.1, y: 0.1, largeur: 0.3, hauteur: 0.1, couleur: 'bleu', fond: 'transparent', fond_hex: '#eef4fb', bord_hex: '#2563eb', titre_hex: '#1e3a8a', etiquette_hex: '#64748b', texte_hex: '#111827',
      etiquette: 'Ajout', titre: 'Muscle ilio‑psoas', texte: [{ t: 'Ovale noir, « N. crural ».' }], fleche: { x: 0.5, y: 0.5, couleur_hex: '#dc2626' } },
    { cle: 'c', page: 1, x: 0.5, y: 0.1, largeur: 0.3, hauteur: 0.1, couleur: '#5b9bcb' },
  ] })).doc;
  const r = A.construireImport(d, fab, { ...OPTS, genId });
  const [b, c] = r.annotations;
  it('fond opaque, bord, texte, titre, étiquette, flèche : les hex du fichier', () => {
    expect(b).toMatchObject({ fondHex: '#eef4fb', bordHex: '#2563eb', couleurTexte: '#111827', sansCesure: true });
    expect(b.content.content[0].content[0].marks).toContainEqual({ type: 'textStyle', attrs: expect.objectContaining({ color: '#64748b' }) });
    expect(b.content.content[1].content[0].marks).toEqual([{ type: 'bold' }, { type: 'textStyle', attrs: { color: '#1e3a8a' } }]);
    expect(b.fleches[0].couleur).toBe('#dc2626');
  });
  it('sans fond_hex : un fond clair OPAQUE de la couleur (plus de transparence)', () => {
    expect(c.fondHex).toBe(A.eclaircir('#5b9bcb'));
    expect(c.fondHex).toMatch(/^#[0-9a-f]{6}$/);
  });
  it('insécables gardés (U+00A0, U+2011), guillemets collés par des insécables', () => {
    expect(b.content.content[1].content[0].text).toBe('Muscle ilio‑psoas');
    expect(b.content.content[2].content[0].text).toBe('Ovale noir, « N. crural ».');
  });
  it('export → import : couleurs et en-tête revenus à l’identique', () => {
    const exp = A.construireExport({ pages: [1], highlights: [], annotations: r.annotations, connecteursDe }).doc;
    expect(exp.boites[0]).toMatchObject({ fond_hex: '#eef4fb', bord_hex: '#2563eb', texte_hex: '#111827', titre_hex: '#1e3a8a', etiquette_hex: '#64748b', fleche: expect.objectContaining({ couleur_hex: '#dc2626' }) });
    const deux = A.construireImport(A.lireAnnotations(JSON.stringify(exp)).doc, fab, { ...OPTS, genId });
    expect(sansIds(deux.annotations)).toEqual(sansIds(r.annotations));
  });
});

describe('géométrie exacte et départ des flèches (10/12 soir)', () => {
  const d = A.lireAnnotations(JSON.stringify({ format: 'medrevise-annotations', version: 1, boites: [
    { cle: 'g', type: 'groupe', page: 1, x: 0.133, y: 0.4915, largeur: 0.3628, hauteur: 0.1014, entete: 'gauche', largeur_entete: 0.347, titre: 'Compartiment', fleche: { depart: [0.133, 0.5256], x: 0.32, y: 0.27, points: [[0.1149, 0.5256], [0.1149, 0.27]] } },
    { cle: 'a', type: 'boite', parent: 'g', page: 1, x: 0.2745, y: 0.4974, largeur: 0.0983, hauteur: 0.0894, titre: 'Muscle', fleche: { depart: [0.3482, 0.4915], x: 0.399, y: 0.2821 } },
  ] })).doc;
  const r = A.construireImport(d, fab, { ...OPTS, genId, ratioPage: () => 0.75 });
  const [g, a] = r.annotations;
  it('positions du fichier gardées telles quelles (la sous-boîte ne touche pas la colonne de texte)', () => {
    expect(g).toMatchObject({ x: 0.133, y: 0.4915, width: 0.3628 });
    expect(a).toMatchObject({ x: 0.2745, y: 0.4974, width: 0.0983, height: 0.0894 });
  });
  it('départ enregistré par rapport à la boîte ; tracé exact départ → points → bout', async () => {
    expect(g.fleches[0].depart).toEqual({ dx: 0, dy: 0.0341 });
    expect(a.fleches[0].depart).toEqual({ dx: 0.0737, dy: -0.0059 });
    const { sommetsConnecteur } = await import('../../src/medrevise/pdf/flechesGeo.js');
    const pts = sommetsConnecteur({ x: 133, y: 491.5, w: 362.8, h: 100 }, g.fleches[0], 1000, 1000);
    expect(pts.map((p) => [+p.x.toFixed(1), +p.y.toFixed(1)])).toEqual([[133, 525.6], [114.9, 525.6], [114.9, 270], [320, 270]]);
  });
  it('export : le départ revient en absolu, à l’identique', () => {
    const exp = A.construireExport({ pages: [1], highlights: [], annotations: r.annotations, connecteursDe }).doc;
    expect(exp.boites.find((b) => b.type === 'groupe').fleche.depart).toEqual([0.133, 0.5256]);
    expect(exp.boites.find((b) => b.type === 'groupe')).toMatchObject({ entete: 'gauche', largeur_entete: 0.347 });
  });
});
