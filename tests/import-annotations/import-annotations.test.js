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
    expect(paras[1].content[0]).toEqual({ type: 'text', text: 'Nerf fémoral', marks: [{ type: 'bold' }] });
    expect(paras[2].content[0]).toEqual({ type: 'text', text: 'Ovale noir', marks: [{ type: 'bold' }] });
    expect(paras[2].content[1]).toEqual({ type: 'text', text: ', « N. crural ».' });
    // « \n » = nouveau paragraphe
    expect(b2.content.content.slice(1).map((p) => p.content[0].text)).toEqual(['Latérale à la veine.', 'Pouls palpable ici.']);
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
    expect(b1).toMatchObject({ etiquette: 'Ajout · ce qu\'a dit la prof', texte: [{ t: 'Ovale noir', gras: true }, { t: ', « N. crural ».' }] });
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
    expect(doc.boites[0].contenu).toEqual(liste); // liste : contenu brut gardé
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
