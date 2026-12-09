/* ============================================================
   MedRevise — EXPORT PAR MATIÈRE : rendu et archive (03/12, docs/compte-rendu-export-matiere.md).
   Le module pur est lib/exportMatiere.js. Ici, ce qui touche au navigateur :
   - les images en PNG lisibles (taille d'origine, ramenée à 1600 px de large au plus) ;
   - l'image à masques COMPOSÉE : l'image + les zones dessinées par `ZonesLayer` (le MÊME rendu que l'éditeur, la révision
     et le quiz, pages/ImportAnatomieVisuel.jsx) + un numéro par masque ; la molécule dessinée par `svg` (molecule/chimie.js,
     le dessin de la révision) ;
   - flashcards.pdf (pdf-lib, comme l'export annoté) : du VRAI texte (police Liberation Sans embarquée : accents, grec,
     flèches ; une IA lit le texte exact) et les images intégrées à pleine définition ; découpé au-delà de 25 Mo ;
   - diapo-original.pdf (le blob tel quel) / diapo-annote.pdf (exporterDepuisBlob : le MÊME export que « Exporter en PDF
     annoté » du lecteur, annotations aplaties sur les pages) ; découpés au-delà de 25 Mo (extrairePages) ;
   - l'archive : la MÊME que l'export des flashcards (lib/zipSimple.js, creerZipProgressif).
   LECTURE SEULE : les blobs sont lus (copies), rien n'est écrit.
   ============================================================ */
import { createElement } from 'react';
import { PDFDocument, rgb } from 'pdf-lib';
import fontkit from '@pdf-lib/fontkit';
import urlRegulier from '../assets/polices/LiberationSans-Regular.ttf?url';
import urlGras from '../assets/polices/LiberationSans-Bold.ttf?url';
import { exporterDepuisBlob, extrairePages, EQUIVALENTS } from './exportAnnote.js';
import { creerZipProgressif } from '../lib/zipSimple.js';
import { sorteExport, LIBELLES_EXPORT } from '../lib/exportFlashcards.js';
import { estMuscle, LIGNES_MUSCLE, lignesDe } from '../lib/muscle.js';
import { estTableau } from '../lib/carteTableau.js';
import { estMolecule } from '../molecule/carte.js';
import {
  cartesDuCours, dossiersCours, imagesNommees, nomMasques, nomMolecule, masquesOcclusion, trousDe, casesMasquees,
  mdCarte, mdCours, lisezMoi, decouperParPoids, nomsParties, MAX_OCTETS_PDF, slug,
} from '../lib/exportMatiere.js';

export const LARGEUR_MAX_IMAGE = 1600; // px : une image plus large est ramenée à 1600 px (lisible, poids maîtrisé)
export const QUALITE_JPEG_PDF = 0.9;

const pause = () => new Promise((r) => setTimeout(r, 0));
export class ExportAnnule extends Error { constructor() { super('Export annulé.'); this.name = 'ExportAnnule'; } }
const verifier = (signal) => { if (signal && signal.aborted) throw new ExportAnnule(); };

/* ---------------------------------------------------------------- images */
function chargerImage(blob) {
  return new Promise((ok, ko) => {
    const url = URL.createObjectURL(blob);
    const im = new Image();
    im.onload = () => { ok({ im, liberer: () => URL.revokeObjectURL(url) }); };
    im.onerror = () => { URL.revokeObjectURL(url); ko(new Error('Image illisible')); };
    im.src = url;
  });
}
const versBlob = (cv, type, q) => new Promise((ok) => cv.toBlob(ok, type, q));
const octetsDe = async (b) => new Uint8Array(await b.arrayBuffer());

/** canvas de l'image à sa taille d'origine (≤ LARGEUR_MAX_IMAGE), fond blanc si `fond` */
function canvasDe(im, { fond = false, largeurMax = LARGEUR_MAX_IMAGE } = {}) {
  const w0 = im.naturalWidth || im.width || 800, h0 = im.naturalHeight || im.height || 600;
  const k = w0 > largeurMax ? largeurMax / w0 : 1;
  const cv = document.createElement('canvas');
  cv.width = Math.max(1, Math.round(w0 * k)); cv.height = Math.max(1, Math.round(h0 * k));
  const ctx = cv.getContext('2d');
  if (fond) { ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, cv.width, cv.height); }
  ctx.drawImage(im, 0, 0, cv.width, cv.height);
  return cv;
}

/** une image prête : PNG (dossier images/) + JPEG fond blanc (dans le PDF : plus léger, aussi net) */
async function preparerCanvas(cv) {
  const png = await octetsDe(await versBlob(cv, 'image/png'));
  const blanc = document.createElement('canvas');
  blanc.width = cv.width; blanc.height = cv.height;
  const c2 = blanc.getContext('2d');
  c2.fillStyle = '#ffffff'; c2.fillRect(0, 0, blanc.width, blanc.height); c2.drawImage(cv, 0, 0);
  const jpeg = await octetsDe(await versBlob(blanc, 'image/jpeg', QUALITE_JPEG_PDF));
  blanc.width = blanc.height = 0;
  return { png, jpeg, w: cv.width, h: cv.height };
}

/* ZonesLayer (React) → SVG autonome aux dimensions de l'image */
let rendu = null;
async function outilsZones() {
  if (!rendu) rendu = Promise.all([import('react-dom/server'), import('../pages/ImportAnatomieVisuel.jsx')])
    .then(([srv, anat]) => ({ renderToStaticMarkup: srv.renderToStaticMarkup, ZonesLayer: anat.ZonesLayer, centroidOf: anat.centroidOf }));
  return rendu;
}

/** l'image d'une occlusion avec ses masques en contour (on voit dessous) et un numéro par masque */
async function occlusionComposee(im, occ) {
  const cv = canvasDe(im);
  const W = cv.width, H = cv.height;
  const ctx = cv.getContext('2d');
  const { renderToStaticMarkup, ZonesLayer, centroidOf } = await outilsZones();
  const { masques, etiquettes } = masquesOcclusion(occ);
  const ep = Math.max(2.5, W / 380);
  const zones = masques.map(({ coche: c }) => ({ ...c, zone: { ...c.zone, fill: c.couleur || '#8B6FE8', fillOpacity: 0.16, stroke: c.couleur || '#8B6FE8', strokeOpacity: 1, strokeWidth: ep } }));
  if (zones.length) {
    let svg = renderToStaticMarkup(createElement(ZonesLayer, { coches: zones }));
    svg = svg.replace(/^<svg /, `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" `);
    const b = new Blob([svg], { type: 'image/svg+xml' });
    const { im: z, liberer } = await chargerImage(b);
    ctx.drawImage(z, 0, 0, W, H);
    liberer();
  }
  // étiquettes visibles (texte posé sur l'image), comme à l'écran
  const tp = Math.max(13, Math.round(W / 70));
  ctx.font = `600 ${tp}px -apple-system, "Segoe UI", Helvetica, Arial, sans-serif`;
  ctx.textBaseline = 'middle'; ctx.textAlign = 'center';
  for (const c of (occ.coches || []).filter((x) => x.kind !== 'zone' && String(x.texte || '').trim())) {
    const p = c.boite || c.ancre || { x: 0.5, y: 0.5 };
    if (c.boite && c.ancre) { ctx.strokeStyle = c.couleur || '#1b1b2b'; ctx.lineWidth = Math.max(1.5, ep * 0.6); ctx.beginPath(); ctx.moveTo(c.ancre.x * W, c.ancre.y * H); ctx.lineTo(p.x * W, p.y * H); ctx.stroke(); }
    const t = String(c.texte).trim(), lw = ctx.measureText(t).width + tp * 0.8;
    ctx.fillStyle = 'rgba(255,255,255,0.92)'; ctx.fillRect(p.x * W - lw / 2, p.y * H - tp * 0.75, lw, tp * 1.5);
    ctx.strokeStyle = c.couleur || 'rgba(0,0,0,.35)'; ctx.lineWidth = 1; ctx.strokeRect(p.x * W - lw / 2, p.y * H - tp * 0.75, lw, tp * 1.5);
    ctx.fillStyle = '#111'; ctx.fillText(t, p.x * W, p.y * H);
  }
  // numéros des masques : pastille foncée, chiffre blanc, posée au COIN haut-gauche du masque (le texte dessous reste lisible)
  const r = Math.max(14, Math.round(W / 55));
  ctx.font = `700 ${Math.round(r * 1.2)}px -apple-system, "Segoe UI", Helvetica, Arial, sans-serif`;
  for (const m of masques) {
    const z = m.coche.zone;
    const pts = z.rect ? [{ x: z.rect.x, y: z.rect.y }] : (z.points || []);
    const p = pts.length ? { x: Math.min(...pts.map((q) => q.x)), y: Math.min(...pts.map((q) => q.y)) } : centroidOf(m.coche);
    const x = Math.min(W - r - 2, Math.max(r + 2, p.x * W)), y = Math.min(H - r - 2, Math.max(r + 2, p.y * H));
    ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fillStyle = '#111827'; ctx.fill();
    ctx.lineWidth = Math.max(2, r / 6); ctx.strokeStyle = '#ffffff'; ctx.stroke();
    ctx.fillStyle = '#ffffff'; ctx.fillText(String(m.n), x, y + 1);
  }
  void etiquettes;
  return cv;
}

/** la structure d'une molécule (dessin de la révision) en PNG */
async function moleculeCanvas(q) {
  const { chargerOCL, lire, svg } = await import('../molecule/chimie.js');
  const OCL = await chargerOCL();
  const m = lire(OCL, { molfile: q.molecule.molfile || null, smiles: q.molecule.smiles || null });
  let s = svg(OCL, m, { largeur: 640, hauteur: 440 });
  if (!s) return null;
  if (!/xmlns=/.test(s)) s = s.replace(/^<svg /, '<svg xmlns="http://www.w3.org/2000/svg" ');
  s = s.replace(/<svg ([^>]*?)width="[\d.]+(px)?"/, '<svg $1width="1280"').replace(/<svg ([^>]*?)height="[\d.]+(px)?"/, '<svg $1height="880"');
  const { im, liberer } = await chargerImage(new Blob([s], { type: 'image/svg+xml' }));
  const cv = document.createElement('canvas');
  cv.width = 1280; cv.height = 880;
  const ctx = cv.getContext('2d');
  ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, cv.width, cv.height);
  ctx.drawImage(im, 0, 0, cv.width, cv.height);
  liberer();
  return cv;
}

/* ---------------------------------------------------------------- polices */
let polices = null;
async function octetsPolices() {
  if (!polices) polices = Promise.all([urlRegulier, urlGras].map((u) => fetch(u).then((r) => { if (!r.ok) throw new Error('Police introuvable'); return r.arrayBuffer(); })));
  return polices;
}
/** remplace un caractère que la police ne sait pas dessiner (équivalents de l'export annoté, sinon « ? ») */
function nettoyeurUnicode(font) {
  const fk = font.embedder && font.embedder.font;
  const cache = new Map();
  const a = (ch) => { const cp = ch.codePointAt(0); return !fk || !fk.hasGlyphForCodePoint || fk.hasGlyphForCodePoint(cp); };
  return (s) => Array.from(String(s == null ? '' : s)).map((ch) => {
    if (cache.has(ch)) return cache.get(ch);
    let r = ch;
    if (ch === '\t') r = '    ';
    else if (!a(ch)) r = EQUIVALENTS[ch] && Array.from(EQUIVALENTS[ch]).every(a) ? EQUIVALENTS[ch] : '?';
    cache.set(ch, r);
    return r;
  }).join('');
}

/* ---------------------------------------------------------------- PDF en flux */
const A4 = [595.28, 841.89];
const MARGE = 42;
const LARG = A4[0] - 2 * MARGE;
const C = { texte: rgb(0.1, 0.1, 0.12), doux: rgb(0.42, 0.44, 0.48), teal: rgb(0.05, 0.52, 0.5), tealClair: rgb(0.9, 0.96, 0.95), gris: rgb(0.9, 0.9, 0.91), filet: rgb(0.78, 0.8, 0.82), orange: rgb(0.78, 0.42, 0.05) };

class Flux {
  constructor(doc, reg, gras, titre) {
    this.doc = doc; this.reg = reg; this.gras = gras; this.titre = titre;
    this.propre = nettoyeurUnicode(reg);
    this.page = null; this.y = 0;
    this.nouvellePage();
  }
  nouvellePage() { this.page = this.doc.addPage(A4); this.y = A4[1] - MARGE; }
  reste() { return this.y - MARGE - 14; }
  besoin(h) { if (h > this.reste()) this.nouvellePage(); }
  lignes(t, taille, font, largeur) {
    const out = [];
    for (const para of String(t).split(/\r?\n/).map(this.propre)) {
      let cour = '';
      for (const mot of para.split(/(\s+)/)) {
        if (!mot) continue;
        const essai = cour + mot;
        if (font.widthOfTextAtSize(essai, taille) <= largeur || !cour.trim()) {
          if (font.widthOfTextAtSize(essai, taille) > largeur) { // mot plus long que la ligne : coupé
            let m = essai;
            while (font.widthOfTextAtSize(m, taille) > largeur && m.length > 1) {
              let k = m.length - 1; while (k > 1 && font.widthOfTextAtSize(m.slice(0, k), taille) > largeur) k--;
              out.push(m.slice(0, k)); m = m.slice(k);
            }
            cour = m;
          } else cour = essai;
        } else { out.push(cour.trimEnd()); cour = mot.trimStart(); }
      }
      out.push(cour.trimEnd());
    }
    return out;
  }
  texte(t, { taille = 10.5, gras = false, couleur = C.texte, retrait = 0, interligne = 1.32, largeur = LARG } = {}) {
    if (t == null || String(t) === '') return;
    const font = gras ? this.gras : this.reg;
    const ls = this.lignes(t, taille, font, largeur - retrait);
    this.poserIntitule(Math.min(3, ls.length) * taille * interligne);
    for (const l of ls) {
      this.besoin(taille * interligne);
      this.y -= taille * interligne;
      if (l) this.page.drawText(l, { x: MARGE + retrait, y: this.y + taille * 0.22, size: taille, font, color: couleur });
    }
  }
  intitule(t) { this.attente = t; }
  /** pose l'intitulé en attente juste avant un élément de hauteur `h` : les deux restent sur la même page */
  poserIntitule(h) {
    if (!this.attente) return;
    const t = this.attente; this.attente = null;
    this.besoin(h + 22);
    this.espace(5); this.texte(t.toUpperCase(), { taille: 8, gras: true, couleur: C.teal }); this.espace(2);
  }
  espace(h) { this.y -= h; }
  filet() { this.besoin(8); this.y -= 6; this.page.drawLine({ start: { x: MARGE, y: this.y }, end: { x: MARGE + LARG, y: this.y }, thickness: 0.6, color: C.filet }); this.y -= 8; }
  async image(img, legende, { hMax = 470 } = {}) {
    const emb = img._emb || (img._emb = await this.doc.embedJpg(img.jpeg));
    let w = Math.min(LARG, img.w), h = (w * img.h) / img.w;
    if (h > hMax) { h = hMax; w = (h * img.w) / img.h; }
    this.poserIntitule(h + 20);
    if (h + 20 > this.reste()) this.nouvellePage();
    this.y -= h;
    this.page.drawRectangle({ x: MARGE - 0.5, y: this.y - 0.5, width: w + 1, height: h + 1, borderColor: C.filet, borderWidth: 0.5 });
    this.page.drawImage(emb, { x: MARGE, y: this.y, width: w, height: h });
    if (legende) { this.y -= 2; this.texte(legende, { taille: 7.5, couleur: C.doux }); }
    this.y -= 4;
  }
  entete(num, sorte, q) {
    this.besoin(90);
    const h = 22;
    this.y -= h;
    this.page.drawRectangle({ x: MARGE, y: this.y, width: LARG, height: h, color: C.tealClair });
    this.page.drawRectangle({ x: MARGE, y: this.y, width: 3, height: h, color: C.teal });
    this.page.drawText(this.propre(`Carte ${num}`), { x: MARGE + 10, y: this.y + 7, size: 11.5, font: this.gras, color: C.texte });
    const lw = this.gras.widthOfTextAtSize(this.propre(`Carte ${num}`), 11.5);
    this.page.drawText(this.propre(`· ${sorte}`), { x: MARGE + 16 + lw, y: this.y + 7.5, size: 10, font: this.reg, color: C.teal });
    if (q.aApprendre === true) {
      const t = 'À apprendre', tw = this.gras.widthOfTextAtSize(t, 8.5);
      this.page.drawRectangle({ x: MARGE + LARG - tw - 16, y: this.y + 4.5, width: tw + 10, height: 13, color: rgb(1, 0.93, 0.84) });
      this.page.drawText(t, { x: MARGE + LARG - tw - 11, y: this.y + 8, size: 8.5, font: this.gras, color: C.orange });
    }
    this.y -= 4;
    const meta = [];
    if (q.theme) meta.push(`Thème : ${q.theme}`);
    if (Array.isArray(q.tags) && q.tags.length) meta.push(`Tags : ${q.tags.join(', ')}`);
    if (meta.length) this.texte(meta.join('   ·   '), { taille: 8.5, couleur: C.doux });
  }
  /** tableau : colonnes égales, cases masquées grisées et marquées ● (réponse affichée) */
  tableau(t, m) {
    const nc = t.colonnes.length, cw = LARG / nc, taille = 8.5, pad = 4, il = taille * 1.25;
    const hauteur = (cells, fonts) => Math.max(...cells.map((x, k) => this.lignes(x, taille, fonts[k], cw - 2 * pad).length)) * il + 2 * pad;
    const ligne = (cells, { entete = false, masques = [] } = {}) => {
      const fonts = cells.map(() => (entete ? this.gras : this.reg));
      const aff = cells.map((x, k) => (masques[k] ? `● ${x || ''}` : x || ''));
      const h = hauteur(aff, fonts);
      return { h, dessiner: () => {
        this.y -= h;
        aff.forEach((x, k) => {
          const x0 = MARGE + k * cw;
          this.page.drawRectangle({ x: x0, y: this.y, width: cw, height: h, color: entete ? C.tealClair : masques[k] ? C.gris : rgb(1, 1, 1), borderColor: C.filet, borderWidth: 0.5 });
          this.lignes(x, taille, fonts[k], cw - 2 * pad).forEach((l, j) => {
            if (l) this.page.drawText(l, { x: x0 + pad, y: this.y + h - pad - (j + 1) * il + taille * 0.28, size: taille, font: fonts[k], color: C.texte });
          });
        });
      } };
    };
    const tete = () => ligne(t.colonnes, { entete: true, masques: m.noms });
    let e = tete();
    this.poserIntitule(e.h + 30);
    this.besoin(e.h + 30); e.dessiner();
    t.lignes.forEach((r, i) => {
      const l = ligne(t.colonnes.map((_, k) => r[k]), { masques: m.cellules[i] || [] });
      if (l.h > this.reste()) { this.nouvellePage(); e = tete(); e.dessiner(); }
      l.dessiner();
    });
    this.y -= 4;
    this.texte('Cases grisées marquées ● : masquées en révision (la réponse est affichée).', { taille: 7.5, couleur: C.doux });
  }
  piedsDePage() {
    const pages = this.doc.getPages();
    pages.forEach((p, i) => {
      const t = this.propre(`${this.titre} — page ${i + 1} / ${pages.length}`);
      p.drawText(t, { x: MARGE, y: 20, size: 7.5, font: this.reg, color: C.doux });
    });
  }
}

/** rend UNE carte dans le flux (texte exact ; images prêtes dans `ims`) */
async function rendreCarte(f, c) {
  const { q, num, ims } = c;
  const sorte = sorteExport(q);
  const lib = LIBELLES_EXPORT[sorte] || 'Texte';
  f.entete(num, lib, q);
  const parRole = (role) => ims.filter((x) => x.role === role);
  const imagesPlace = async (place) => {
    for (const x of ims.filter((i) => (i.role === 'image' || i.role === 'muscle-general') && (i.place === place || (i.place === 'deux' && place === 'recto')))) await f.image(x, `images/${x.nom}`);
  };
  if (estMuscle(q)) {
    f.intitule('Recto'); f.texte(q.recto || (q.muscle && q.muscle.nom) || '', { gras: true });
    await imagesPlace('recto');
    f.intitule('Verso — les 6 lignes');
    const li = lignesDe(q);
    for (const l of LIGNES_MUSCLE) {
      f.besoin(40);
      f.texte(`${l.label} :`, { gras: true, taille: 9.5 });
      f.texte(li[l.id] || '—', { retrait: 12 });
      for (const x of ims.filter((i) => i.role === 'muscle-ligne' && i.ligne === l.id)) await f.image(x, `images/${x.nom} (${l.label})`, { hMax: 300 });
    }
    await imagesPlace('verso');
  } else if (estTableau(q)) {
    f.intitule('Recto'); f.texte(q.recto || '');
    await imagesPlace('recto');
    f.intitule('Verso — le tableau');
    f.tableau(q.tableau, casesMasquees(q.tableau).m);
    await imagesPlace('verso');
  } else if (estMolecule(q)) {
    f.intitule('Recto'); f.texte(q.recto || '');
    await imagesPlace('recto');
    const mol = parRole('molecule')[0];
    if (mol) { f.intitule('Structure'); await f.image(mol, `images/${mol.nom}`, { hMax: 260 }); }
    f.intitule('Molécule');
    const m = q.molecule;
    f.texte(`Nom : ${m.nom || '—'}`); f.texte(`Formule brute : ${m.formule || '—'}`); f.texte(`SMILES : ${m.smiles || '—'}`);
    f.intitule('Verso'); f.texte(q.verso || '');
    await imagesPlace('verso');
  } else if (sorte === 'trous') {
    const { avecTrous, reponses } = trousDe(q);
    f.intitule('Recto (trous numérotés)'); f.texte(avecTrous);
    await imagesPlace('recto');
    f.intitule('Réponses des trous');
    reponses.forEach((r) => f.texte(`${r.n}. ${r.texte}`, { retrait: 6 }));
    if (q.verso) { f.intitule('Verso'); f.texte(q.verso); }
    await imagesPlace('verso');
  } else if (sorte === 'occlusion') {
    const { masques, etiquettes } = masquesOcclusion(q.occlusion);
    if (q.recto) { f.intitule('Recto'); f.texte(q.recto); }
    const comp = parRole('masques')[0];
    f.intitule('Image — masques numérotés');
    if (comp) await f.image(comp, `images/${comp.nom} (originale sans masques : images/${(parRole('occlusion')[0] || {}).nom || '—'})`, { hMax: 520 });
    else f.texte('(image introuvable sur cet appareil)', { couleur: C.doux });
    f.intitule('Réponses des masques');
    if (masques.length) masques.forEach((x) => f.texte(`${x.n}. ${x.texte || '(masque sans texte)'}`, { retrait: 6 }));
    else f.texte('(aucun masque)', { couleur: C.doux });
    if (etiquettes.length) { f.intitule('Étiquettes visibles sur l’image'); etiquettes.forEach((x) => f.texte(`• ${x}`, { retrait: 6 })); }
    if (q.verso) { f.intitule('Verso'); f.texte(q.verso); }
  } else {
    f.intitule('Recto'); f.texte(q.recto || '');
    await imagesPlace('recto');
    if (Array.isArray(q.items) && q.items.length) {
      f.intitule('Éléments à révéler (avec leur réponse)');
      q.items.forEach((x, i) => f.texte(`${i + 1}. ${x.text}${x.masked === false ? '  (toujours visible)' : ''}`, { retrait: 6 }));
    }
    if (q.verso) { f.intitule('Verso'); f.texte(q.verso); }
    await imagesPlace('verso');
  }
  if (q.indice) { f.intitule('Indice'); f.texte(q.indice); }
  if (q.a_retenir) { f.intitule('À retenir'); f.texte(q.a_retenir); }
  f.filet();
}

/** flashcards.pdf (ou ses parties) d'un cours */
async function pdfsFlashcards({ titre, cartes, onProgres, signal }) {
  const [oReg, oGras] = await octetsPolices();
  const poids = (i) => 4000 + cartes[i].ims.reduce((n, x) => n + (x.role === 'occlusion' ? 0 : x.jpeg.length), 0);
  const parties = decouperParPoids(cartes.length, poids);
  const noms = nomsParties('flashcards', parties.length);
  const sorties = [];
  let fait = 0;
  for (let p = 0; p < parties.length; p++) {
    const doc = await PDFDocument.create();
    doc.registerFontkit(fontkit);
    doc.setTitle(`${titre} — flashcards${parties.length > 1 ? ` (partie ${p + 1}/${parties.length})` : ''}`);
    doc.setCreator('MedRevise'); doc.setProducer('MedRevise (pdf-lib)');
    const reg = await doc.embedFont(oReg, { subset: true }), gras = await doc.embedFont(oGras, { subset: true });
    const f = new Flux(doc, reg, gras, titre);
    f.texte(`${titre} — flashcards${parties.length > 1 ? ` (partie ${p + 1} / ${parties.length})` : ''}`, { taille: 16, gras: true });
    f.texte(`${cartes.length} carte${cartes.length > 1 ? 's' : ''} · texte exact dans flashcards.md (même numérotation)`, { taille: 9, couleur: C.doux });
    f.espace(10);
    if (!cartes.length) f.texte('Ce cours n’a aucune flashcard.', { couleur: C.doux });
    for (const i of parties[p]) {
      verifier(signal);
      await rendreCarte(f, cartes[i]);
      onProgres(++fait, cartes.length);
      if (fait % 5 === 0) await pause();
    }
    f.piedsDePage();
    sorties.push({ nom: noms[p], octets: await doc.save() });
  }
  return sorties;
}

/** un PDF de diapo, découpé en parties si > 25 Mo (pages réparties à poids égal) */
async function decouperPdf(octets, base) {
  if (octets.length <= MAX_OCTETS_PDF) return [{ nom: `${base}.pdf`, octets }];
  const src = await PDFDocument.load(octets, { ignoreEncryption: true });
  const n = src.getPageCount();
  const k = Math.min(n, Math.ceil(octets.length / (MAX_OCTETS_PDF * 0.85)));
  const noms = nomsParties(base, k);
  const out = [];
  for (let p = 0; p < k; p++) {
    const debut = Math.floor((p * n) / k), fin = Math.floor(((p + 1) * n) / k);
    out.push({ nom: noms[p], octets: await extrairePages(octets, Array.from({ length: fin - debut }, (_, i) => debut + i)) });
  }
  return out;
}

/** les images d'une carte, lues et préparées (PNG + JPEG), y compris les composées */
async function imagesCarte(q, num, lireBlob, manquantes) {
  const ims = [];
  for (const x of imagesNommees(q, num)) {
    let b = null;
    try { b = await lireBlob(x.id); } catch (e) { b = null; }
    if (!b) { manquantes.push(x.id); continue; }
    try {
      const { im, liberer } = await chargerImage(b);
      const cv = canvasDe(im);
      ims.push({ ...x, ...(await preparerCanvas(cv)) });
      cv.width = cv.height = 0;
      if (x.role === 'occlusion') {
        const comp = await occlusionComposee(im, q.occlusion);
        ims.push({ nom: nomMasques(num), role: 'masques', ...(await preparerCanvas(comp)) });
        comp.width = comp.height = 0;
      }
      liberer();
    } catch (e) { manquantes.push(x.id); }
  }
  if (estMolecule(q)) {
    try { const cv = await moleculeCanvas(q); if (cv) { ims.push({ nom: nomMolecule(num), role: 'molecule', ...(await preparerCanvas(cv)) }); cv.width = cv.height = 0; } } catch (e) { /* SMILES illisible : le texte reste */ }
  }
  return ims;
}

const legendeImage = (x) => ({ occlusion: 'image d’origine, sans masques', masques: 'la même image, masques numérotés', molecule: 'structure dessinée',
  'muscle-general': 'image générale du muscle', 'muscle-ligne': `image de la ligne « ${x.label} »`, image: `image au ${x.place === 'deux' ? 'recto et au verso' : x.place}` }[x.role] || '');

/**
 * L'archive complète. `cours` : fiches choisies (ordre de la Bibliothèque) ; `optionDiapo` : aucun | original | annote | deux ;
 * `lireBlob(id)` → Blob ; `lireAnnotations(ficheId)` → { highlights, annotations }. onProgres({ pct, cours, etape, fait, total }).
 * Rend { blob, nom, bilan: [{ dossier, titre, nbCartes, nbImages, pdfs, fichiers: [{ nom, octets }] }] }.
 */
export async function construireExportMatiere({ db, matiere, cours, flashcards = true, optionDiapo = 'aucun', optionFiche = 'aucun', lireFiches = async () => [], lireBlob, lireAnnotations, maintenant = new Date(), onProgres = () => {}, signal = null }) {
  const exporteLe = maintenant.toISOString();
  const dossiers = dossiersCours(cours);
  const fichiers = [];
  const bilan = [];
  const n = cours.length;
  const avance = (i, etape, fr, fait = 0, total = 0) => onProgres({ pct: Math.round(((i + Math.min(1, fr)) / Math.max(1, n)) * 95), cours: cours[i] && cours[i].titre, etape, fait, total });
  for (let i = 0; i < n; i++) {
    verifier(signal);
    const f = cours[i], dossier = dossiers[i];
    const b = { dossier, titre: f.titre || 'Cours', nbCartes: 0, nbImages: 0, pdfs: [], fichiers: [], manquantes: 0, diapo: {} };
    if (flashcards) {
      const qs = cartesDuCours(db, f.id);
      const manquantes = [];
      const cartes = [];
      for (let k = 0; k < qs.length; k++) {
        verifier(signal);
        const ims = await imagesCarte(qs[k], k + 1, lireBlob, manquantes);
        cartes.push({ q: qs[k], num: k + 1, ims, md: mdCarte(qs[k], k + 1, { images: ims.map((x) => ({ nom: x.nom, legende: legendeImage(x) })) }) });
        avance(i, 'images', ((k + 1) / Math.max(1, qs.length)) * 0.5, k + 1, qs.length);
        await pause();
      }
      const pdfs = await pdfsFlashcards({ titre: f.titre || 'Cours', cartes, signal, onProgres: (fait, total) => avance(i, 'pdf', 0.5 + (fait / Math.max(1, total)) * 0.3, fait, total) });
      for (const p of pdfs) { fichiers.push({ nom: `${dossier}/${p.nom}`, donnees: p.octets }); b.pdfs.push(p.nom); b.fichiers.push({ nom: p.nom, octets: p.octets.length }); }
      const md = mdCours({ titre: f.titre || 'Cours', matiere, cartes, exporteLe });
      fichiers.push({ nom: `${dossier}/flashcards.md`, donnees: md });
      b.fichiers.push({ nom: 'flashcards.md', octets: md.length });
      for (const c of cartes) for (const x of c.ims) { fichiers.push({ nom: `${dossier}/images/${x.nom}`, donnees: x.png }); b.fichiers.push({ nom: `images/${x.nom}`, octets: x.png.length, w: x.w, h: x.h }); b.nbImages += 1; }
      b.nbCartes = cartes.length;
      b.manquantes = manquantes.length;
      cartes.forEach((c) => c.ims.forEach((x) => { x._emb = null; }));
    }
    if (optionDiapo !== 'aucun') {
      if (!f.pdfId) b.diapo.absent = true;
      else {
        avance(i, 'diapo', 0.82);
        try {
          if (optionDiapo === 'original' || optionDiapo === 'deux') {
            const blob = await lireBlob(f.pdfId);
            if (!blob) b.diapo.absent = true;
            else for (const p of await decouperPdf(await octetsDe(blob), 'diapo-original')) { fichiers.push({ nom: `${dossier}/${p.nom}`, donnees: p.octets }); b.pdfs.push(p.nom); b.fichiers.push({ nom: p.nom, octets: p.octets.length }); }
          }
          verifier(signal);
          if (optionDiapo === 'annote' || optionDiapo === 'deux') {
            avance(i, 'diapo', 0.9);
            const { highlights, annotations } = await lireAnnotations(f.id);
            const { octets } = await exporterDepuisBlob(f.pdfId, highlights, annotations);
            for (const p of await decouperPdf(octets, 'diapo-annote')) { fichiers.push({ nom: `${dossier}/${p.nom}`, donnees: p.octets }); b.pdfs.push(p.nom); b.fichiers.push({ nom: p.nom, octets: p.octets.length }); }
          }
        } catch (e) {
          if (e instanceof ExportAnnule) throw e;
          b.diapo.erreur = (e && e.message) || String(e);
          b.diapo.absent = !b.pdfs.some((x) => x.startsWith('diapo'));
        }
      }
    }
    // (09/12) la ou les fiches de résumé du cours : originale (blob tel quel) et/ou annotée (calque de la fiche)
    if (optionFiche !== 'aucun') {
      b.fiche = {};
      try {
        const fiches = await lireFiches(f.id);
        if (!fiches.length) b.fiche.absent = true;
        for (let k = 0; k < fiches.length; k++) {
          verifier(signal);
          const rec = fiches[k];
          avance(i, 'fiche', 0.92);
          const base = fiches.length > 1 ? `fiche-${k + 1}-${slug(rec.titre || String(rec.fileName || '').replace(/\.pdf$/i, ''), 'fiche').toLowerCase()}` : 'fiche';
          const ajouter = async (octets, nom) => { for (const p of await decouperPdf(octets, nom)) { fichiers.push({ nom: `${dossier}/${p.nom}`, donnees: p.octets }); b.pdfs.push(p.nom); b.fichiers.push({ nom: p.nom, octets: p.octets.length }); } };
          if (optionFiche === 'original' || optionFiche === 'deux') {
            const blob = await lireBlob(rec.fileId);
            if (blob) await ajouter(await octetsDe(blob), `${base}-original`);
          }
          if (optionFiche === 'annote' || optionFiche === 'deux') {
            const { highlights, annotations } = await lireAnnotations(rec.nsAnnot || rec.id);
            const { octets } = await exporterDepuisBlob(rec.fileId, highlights, annotations);
            await ajouter(octets, `${base}-annote`);
          }
        }
      } catch (e) {
        if (e instanceof ExportAnnule) throw e;
        b.fiche.erreur = (e && e.message) || String(e);
      }
    }
    bilan.push(b);
    avance(i, 'cours', 1);
  }
  verifier(signal);
  fichiers.unshift({ nom: 'LISEZ-MOI.md', donnees: lisezMoi({ matiere, cours: bilan, exporteLe, optionDiapo, optionFiche, flashcards }) });
  const blob = await creerZipProgressif(fichiers, (fait, total) => onProgres({ pct: 95 + Math.round((fait / total) * 5), etape: 'archive', fait, total }));
  const date = exporteLe.slice(0, 10);
  return { blob, nom: `medrevise-${slug(matiere, 'matiere').toLowerCase()}-${date}.zip`, bilan, octets: blob.size };
}
