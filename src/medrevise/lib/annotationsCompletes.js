/* ============================================================
   MedRevise — ANNOTATIONS COMPLÈTES : format « medrevise-annotations » v1 (10/12/2026,
   docs/format-import-annotations.md).

   Importer dans un PDF des annotations entières produites ailleurs (Claude) — boîtes, boîtes GROUPE et leurs
   sous-boîtes, flèches (points de contrôle, vers un surlignage ou un contour), surlignages, contours, traits —
   qui deviennent des annotations ordinaires (déplaçables, modifiables, supprimables), et les exporter dans le
   même format.

   MODULE PUR (aucune écriture, aucun DOM) : le lecteur (pdf/PdfReader.jsx) lit le texte des pages, puis écrit le
   résultat par son historique (tout l'import = UNE entrée d'Annuler). Les enregistrements naissent par les
   constructeurs habituels (newNoteBox, newHighlight, newTrait de lib/storage.js), passés en `fab` : mêmes champs,
   même synchro. Chaque annotation importée porte `importId` + `source: 'claude'`.

   Repère : fractions de page [0,1], origine en haut à gauche — celui de tout le stockage.
   Champs ajoutés au stockage (tous facultatifs, absents = rendu d'avant) :
     boîte   groupe: true (boîte GROUPE) · parentId (sous-boîte d'un groupe)
     flèche  traitId (flèche reliée à un contour ou un trait, comme surlignageId)
     trait   ferme: true (CONTOUR : polygone fermé) · pointille: true · fond (opacité du fond, 0 à 1)
   ============================================================ */

export const FORMAT = 'medrevise-annotations';
export const VERSION = 1;
export const REPERE = 'fractions de page [0,1], origine en haut à gauche';
/** couleur du petit texte d'étiquette d'une boîte (« Ajout · ce qu'a dit la prof ») */
export const COULEUR_ETIQUETTE = '#6b7280';
/** taille du texte d'une boîte importée (px d'une page de 1000 px) quand le fichier n'en donne pas */
export const TAILLE_DEFAUT = 13;
/** rapport de taille étiquette / texte */
export const RAPPORT_ETIQUETTE = 0.8;
export const FOND_CONTOUR = 0.06;
export const EP_CONTOUR = 2;
/** champs de rendu d'une boîte recopiés tels quels par l'export (`rendu`) pour un aller-retour exact */
const CHAMPS_RENDU_BOITE = ['gabarit', 'largeurFixe', 'compacte', 'fond', 'taille1000', 'tailleTexte', 'bord1000', 'pad1000', 'align', 'postit', 'verrouille', 'reduite', 'couleurTexte', 'gras', 'italique', 'grille', 'image',
  'fondHex', 'bordHex', 'sansCesure', 'entete', 'largeurEntete'];
/** (10/12 soir) en-tête d'un groupe : où s'écrit son texte, que ses sous-boîtes ne recouvrent jamais */
export const ENTETES = ['haut', 'gauche', 'droite'];
export const LARGEUR_ENTETE = 0.3;
/** écart entre la zone de texte d'un groupe et ses sous-boîtes, et marge intérieure du groupe (fractions de page) */
export const ECART_GROUPE = 0.008;
const HEX = /^#[0-9a-f]{6}$/i;
const hexOk = (c) => typeof c === 'string' && HEX.test(c);
/** mélange d'un hex avec le blanc (`part` de blanc) — fond clair OPAQUE d'une couleur */
export function eclaircir(hex, part = 0.86) {
  const n = parseInt(hex.slice(1), 16);
  const c = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => Math.round(v + (255 - v) * part));
  return '#' + c.map((v) => v.toString(16).padStart(2, '0')).join('');
}
/** TYPOGRAPHIE (10/12 soir) : les espaces insécables (U+00A0) et traits d'union insécables (U+2011) du fichier sont
    gardés tels quels ; une espace ORDINAIRE collée à l'intérieur d'un guillemet français devient insécable, pour
    qu'un « ou un » ne reste jamais seul en bout de ligne ; un trait d'union entre deux lettres devient insécable. */
export const typo = (s) => String(s).replace(/« /g, '«\u00a0').replace(/ »/g, '\u00a0»')
  // un trait d'union ENTRE DEUX LETTRES (« ilio-psoas ») devient insécable : le mot n'est jamais coupé en fin de ligne
  .replace(/(\p{L})-(?=\p{L})/gu, '$1\u2011');
/** champs de style d'une flèche recopiés tels quels (`style`) */
const CHAMPS_STYLE_FLECHE = ['type', 'pointes', 'trait', 'epaisseur', 'couleur', 'ep1000', 'geo', 'depart'];
/** champs de rendu d'un trait (`rendu`) */
const CHAMPS_RENDU_TRAIT = ['mode', 'opacite', 'ep1000', 'epaisseurL', 'epaisseur', 'rendu'];

const num = (v) => typeof v === 'number' && Number.isFinite(v);
const r5 = (v) => +(+v).toFixed(5);
const borne01 = (v) => r5(Math.max(0, Math.min(1, v)));
const estObjet = (o) => !!o && typeof o === 'object' && !Array.isArray(o);
const pointOk = (p) => Array.isArray(p) && p.length >= 2 && num(p[0]) && num(p[1]);
/** tous les champs, `null` pour un champ absent (export : l'absence fait partie du rendu) */
const tousChamps = (o, champs) => Object.fromEntries(champs.map((k) => [k, o && o[k] !== undefined ? o[k] : null]));
/** applique un bloc `rendu` / `style` du fichier : une valeur la pose, `null` RETIRE le champ (aller-retour exact) */
function appliquer(rec, bloc, champs) {
  if (!estObjet(bloc)) return rec;
  for (const k of champs) {
    if (!(k in bloc)) continue;
    if (bloc[k] === null) delete rec[k]; else rec[k] = bloc[k];
  }
  return rec;
}

/* ---------------------------------------------------------------- lecture */

/** lit le JSON collé ou le fichier. @returns { doc } | { erreur } */
export function lireAnnotations(brut) {
  const s = String(brut || '').trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '');
  if (!s) return { erreur: 'Rien à importer : colle le JSON ou choisis un fichier.' };
  let j;
  try { j = JSON.parse(s); } catch (e) { return { erreur: 'Ce n’est pas du JSON valide (' + (e.message || 'erreur de syntaxe') + ').' }; }
  if (!estObjet(j)) return { erreur: 'JSON inattendu : il faut un objet { "format": "medrevise-annotations", … }.' };
  if (j.format !== FORMAT) return { erreur: `Format inconnu : "format" doit valoir "${FORMAT}".` };
  if (j.version !== VERSION) return { erreur: `Version ${j.version} non prise en charge (version attendue : ${VERSION}).` };
  const liste = (k) => (Array.isArray(j[k]) ? j[k] : []);
  return {
    doc: {
      format: FORMAT, version: VERSION, document: typeof j.document === 'string' ? j.document : '',
      pages: liste('pages').filter((p) => estObjet(p) && Number.isInteger(p.page)),
      surlignages: liste('surlignages'), contours: liste('contours'), traits: liste('traits'), boites: liste('boites'),
    },
  };
}

/* ---------------------------------------------------------------- empreintes de page */

/** texte comparable : minuscules, sans accents, mots séparés par une espace */
export function normaliserTexte(s) {
  return String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
    .replace(/[’'`]/g, ' ').replace(/[^a-z0-9]+/g, ' ').trim();
}
const motsDe = (s) => normaliserTexte(s).split(' ').filter((m) => m.length >= 3);

/** part (0 à 1) des mots de l'empreinte présents dans le texte de la page ; null si l'empreinte est vide */
export function scoreEmpreinte(empreinte, textePage) {
  const mots = motsDe(empreinte);
  if (!mots.length) return null;
  const page = new Set(motsDe(textePage));
  if (!page.size) return 0;
  return mots.filter((m) => page.has(m)).length / mots.length;
}
export const SEUIL_EMPREINTE = 0.6;

/** l'empreinte d'une page à l'export : ses premiers mots (≈ 12), lisibles */
export function empreinteDe(textePage, nMots = 12) {
  return String(textePage || '').replace(/\s+/g, ' ').trim().split(' ').filter(Boolean).slice(0, nMots).join(' ');
}

/**
 * Contrôle des empreintes. `textes` : Map(numéro de page → texte), au moins pour les pages du fichier.
 * @returns [{ page, score, ok }] (pages sans empreinte : absentes)
 */
export function controlerEmpreintes(doc, textes, decalage = 0) {
  const out = [];
  for (const p of doc.pages || []) {
    if (!p.empreinte) continue;
    const t = textes.get(p.page + decalage);
    const score = t == null ? 0 : scoreEmpreinte(p.empreinte, t);
    if (score == null) continue;
    out.push({ page: p.page, score, ok: score >= SEUIL_EMPREINTE });
  }
  return out;
}

/**
 * Cherche le décalage de pages qui fait correspondre les empreintes (fiche faite sur un extrait : sa page 115 est
 * la page 3 du document). `textes` : Map de TOUTES les pages du document. Ne propose un décalage que s'il fait
 * mieux que l'absence de décalage et passe le seuil en moyenne.
 * @returns { decalage, score } | null
 */
export function chercherDecalage(doc, textes, nbPages) {
  const pages = (doc.pages || []).filter((p) => motsDe(p.empreinte).length);
  if (!pages.length || !nbPages) return null;
  const moyenne = (d) => {
    let s = 0;
    for (const p of pages) { const t = textes.get(p.page + d); s += t == null ? 0 : (scoreEmpreinte(p.empreinte, t) || 0); }
    return s / pages.length;
  };
  // candidats : chaque page du document pour la première page à empreinte (évite d'essayer 2 × nbPages décalages pour rien)
  const p0 = pages[0];
  const m0 = new Set(motsDe(p0.empreinte));
  let meilleur = null;
  for (let n = 1; n <= nbPages; n++) {
    const t = textes.get(n);
    if (t == null) continue;
    const mots = new Set(motsDe(t));
    let k = 0; for (const m of m0) if (mots.has(m)) k++;
    if (k / m0.size < SEUIL_EMPREINTE) continue;
    const d = n - p0.page;
    const s = moyenne(d);
    if (!meilleur || s > meilleur.score + 1e-9 || (Math.abs(s - meilleur.score) < 1e-9 && Math.abs(d) < Math.abs(meilleur.decalage))) meilleur = { decalage: d, score: s };
  }
  if (!meilleur || meilleur.score < SEUIL_EMPREINTE) return null;
  if (meilleur.decalage === 0) return null;
  return moyenne(0) >= meilleur.score ? null : meilleur;
}

/* ---------------------------------------------------------------- aperçu */

const flechesDe = (b) => (Array.isArray(b && b.fleches) ? b.fleches : b && estObjet(b.fleche) ? [b.fleche] : []).filter(estObjet);

/**
 * Aperçu avant import : comptes par page et avertissements. `nbPages` : pages du document ;
 * `couleurValide(c)` : la couleur est-elle un id de la palette ou un hex ?
 * @returns { parPage: [{ page, boites, groupes, fleches, surlignages, contours, traits }], avertissements: [texte], total }
 */
export function apercuImport(doc, { nbPages = Infinity, decalage = 0, couleurValide = () => true } = {}) {
  const pages = new Map();
  const ligne = (p) => { if (!pages.has(p)) pages.set(p, { page: p, boites: 0, groupes: 0, fleches: 0, surlignages: 0, contours: 0, traits: 0 }); return pages.get(p); };
  const avert = [];
  const pageOk = (o, quoi) => {
    if (!Number.isInteger(o.page)) { avert.push(`${quoi} : pas de numéro de page — pas importé.`); return false; }
    const n = o.page + decalage;
    if (n < 1 || n > nbPages) { avert.push(`${quoi} : page ${o.page}${decalage ? ` (→ ${n})` : ''} inconnue (le document a ${nbPages} pages) — pas importé.`); return false; }
    return true;
  };
  const coul = (c, quoi) => { if (c != null && c !== '' && !couleurValide(c)) avert.push(`${quoi} : couleur inconnue « ${c} » (couleur par défaut utilisée).`); };
  const cles = { s: new Set(), c: new Set(), b: new Set() };
  for (const s of doc.surlignages || []) {
    if (!estObjet(s)) continue;
    const q = `Surlignage ${s.cle || '?'}`;
    if (!pageOk(s, q)) continue;
    const rects = (s.rects || []).filter((r) => Array.isArray(r) && r.length >= 4 && r.every(num));
    if (!rects.length) { avert.push(`${q} : aucun rectangle valide — pas importé.`); continue; }
    coul(s.couleur, q);
    if (s.cle) cles.s.add(s.cle);
    ligne(s.page + decalage).surlignages++;
  }
  for (const [liste, genre] of [[doc.contours, 'contours'], [doc.traits, 'traits']]) {
    for (const c of liste || []) {
      if (!estObjet(c)) continue;
      const q = `${genre === 'contours' ? 'Contour' : 'Trait'} ${c.cle || '?'}`;
      if (!pageOk(c, q)) continue;
      if ((c.points || []).filter(pointOk).length < 2) { avert.push(`${q} : il faut au moins 2 points — pas importé.`); continue; }
      coul(c.couleur, q);
      if (c.cle) cles.c.add(c.cle);
      ligne(c.page + decalage)[genre]++;
    }
  }
  for (const b of doc.boites || []) if (estObjet(b) && b.cle) cles.b.add(b.cle);
  const groupes = new Set((doc.boites || []).filter((b) => estObjet(b) && b.type === 'groupe' && b.cle).map((b) => b.cle));
  for (const b of doc.boites || []) {
    if (!estObjet(b)) continue;
    const q = `${b.type === 'groupe' ? 'Groupe' : 'Boîte'} ${b.cle || '?'}`;
    if (!pageOk(b, q)) continue;
    if (![b.x, b.y, b.largeur, b.hauteur].every(num)) { avert.push(`${q} : position ou taille manquante (x, y, largeur, hauteur) — pas importé.`); continue; }
    coul(b.couleur, q);
    if (b.parent && !groupes.has(b.parent)) avert.push(`${q} : groupe parent « ${b.parent} » introuvable — posée comme boîte simple.`);
    const l = ligne(b.page + decalage);
    if (b.type === 'groupe') l.groupes++; else l.boites++;
    for (const f of flechesDe(b)) {
      l.fleches++;
      if (f.vers_surlignage && !cles.s.has(f.vers_surlignage)) avert.push(`${q} : flèche vers le surlignage « ${f.vers_surlignage} » introuvable.`);
      if (f.vers_contour && !cles.c.has(f.vers_contour)) avert.push(`${q} : flèche vers le contour « ${f.vers_contour} » introuvable.`);
      if (f.vers_boite && !cles.b.has(f.vers_boite)) avert.push(`${q} : flèche vers la boîte « ${f.vers_boite} » introuvable.`);
      if (!(num(f.x) && num(f.y)) && !f.vers_surlignage && !f.vers_contour && !f.vers_boite) avert.push(`${q} : flèche sans cible (x, y ou vers_…) — pas importée.`);
    }
  }
  const parPage = [...pages.values()].sort((a, b) => a.page - b.page);
  const total = parPage.reduce((t, p) => ({ boites: t.boites + p.boites, groupes: t.groupes + p.groupes, fleches: t.fleches + p.fleches, surlignages: t.surlignages + p.surlignages, contours: t.contours + p.contours, traits: t.traits + p.traits }),
    { boites: 0, groupes: 0, fleches: 0, surlignages: 0, contours: 0, traits: 0 });
  return { parPage, avertissements: [...new Set(avert)], total };
}

/* ---------------------------------------------------------------- texte des boîtes */

const tailleCalc = (px1000) => `calc(var(--lp) * ${+(px1000 / 10).toFixed(4)})`;
const MARQUES = [['gras', 'bold'], ['italique', 'italic'], ['souligne', 'underline'], ['barre', 'strike']];

/** marques TipTap d'un morceau de texte { t, gras, italique, souligne, barre, couleur } */
function marquesDe(run) {
  const m = [];
  for (const [champ, type] of MARQUES) if (run[champ]) m.push({ type });
  if (run.couleur) m.push({ type: 'textStyle', attrs: { color: run.couleur } });
  return m;
}
/** paragraphes TipTap depuis des morceaux ; un « \n » dans un morceau ouvre un nouveau paragraphe */
function paragraphesDe(runs, marquesCommunes = []) {
  const paras = [[]];
  for (const run of runs || []) {
    const r = typeof run === 'string' ? { t: run } : run;
    if (!estObjet(r) || typeof r.t !== 'string') continue;
    const morceaux = r.t.replace(/\r\n?/g, '\n').split('\n');
    morceaux.forEach((txt, i) => {
      if (i > 0) paras.push([]);
      if (txt) paras[paras.length - 1].push({ type: 'text', text: typo(txt), ...(() => { const m = [...marquesCommunes, ...marquesDe(r)]; return m.length ? { marks: m } : {}; })() });
    });
  }
  return paras.map((c) => (c.length ? { type: 'paragraph', content: c } : { type: 'paragraph' }));
}

/**
 * Contenu TipTap d'une boîte importée : étiquette (petit, italique, gris), titre (gras), puis le texte.
 * `taille` : px d'une page de 1000 px du texte de la boîte (l'étiquette en fait 80 %).
 */
export function contenuBoite({ etiquette = null, titre = null, texte = [], taille = TAILLE_DEFAUT, etiquetteHex = null, titreHex = null } = {}) {
  const content = [];
  if (etiquette) content.push(...paragraphesDe([{ t: String(etiquette) }], [{ type: 'italic' }, { type: 'textStyle', attrs: { color: hexOk(etiquetteHex) ? etiquetteHex : COULEUR_ETIQUETTE, fontSize: tailleCalc(taille * RAPPORT_ETIQUETTE) } }]));
  // le titre : en gras, dans sa couleur (`titre_hex`) quand le fichier en donne une
  if (titre) content.push(...paragraphesDe([{ t: String(titre), gras: true, ...(hexOk(titreHex) ? { couleur: titreHex } : {}) }]));
  const runs = Array.isArray(texte) ? texte : typeof texte === 'string' ? [{ t: texte }] : [];
  if (runs.length) content.push(...avecPuces(paragraphesDe(runs)));
  return { type: 'doc', content: content.length ? content : [{ type: 'paragraph' }] };
}

/* (10/12 soir) PUCES : des paragraphes consécutifs qui commencent par « • » deviennent une LISTE à puces (retrait
   suspendu : les lignes suivantes s'alignent sous le texte, pas sous la puce) ; l'export les redonne en « • … » */
const PUCE = /^•[\s\u00a0]+/;
function avecPuces(paras) {
  const out = [];
  for (const p of paras) {
    const n0 = p.content && p.content[0];
    if (!n0 || n0.type !== 'text' || !PUCE.test(n0.text)) { out.push(p); continue; }
    const reste = n0.text.replace(PUCE, '');
    const item = { type: 'listItem', content: [{ type: 'paragraph', content: [...(reste ? [{ ...n0, text: reste }] : []), ...p.content.slice(1)] }] };
    const prec = out[out.length - 1];
    if (prec && prec.type === 'bulletList') prec.content.push(item); else out.push({ type: 'bulletList', content: [item] });
  }
  return out;
}
/** l'inverse (export) : une liste à puces simple redevient des paragraphes « • … » ; autre chose : inchangé */
function sansPuces(nodes) {
  const out = [];
  for (const n of nodes || []) {
    const simple = n && n.type === 'bulletList' && (n.content || []).every((li) => li.type === 'listItem' && (li.content || []).length === 1 && li.content[0].type === 'paragraph');
    if (!simple) { out.push(n); continue; }
    for (const li of n.content) {
      const c = li.content[0].content || [];
      const n0 = c[0];
      out.push({ type: 'paragraph', content: n0 && n0.type === 'text' ? [{ ...n0, text: '• ' + n0.text }, ...c.slice(1)] : [{ type: 'text', text: '• ' }, ...c] });
    }
  }
  return out;
}

/* forme canonique (marques triées, attrs vides retirés) pour comparer deux contenus */
function canon(n) {
  if (Array.isArray(n)) return n.map(canon);
  if (!estObjet(n)) return n;
  const o = {};
  for (const k of Object.keys(n).sort()) {
    let v = n[k];
    if (k === 'marks') { if (!v || !v.length) continue; v = [...v].map(canon).sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b))); }
    else if (k === 'attrs') { const a = {}; for (const ak of Object.keys(v || {}).sort()) if (v[ak] != null) a[ak] = v[ak]; if (!Object.keys(a).length) continue; v = a; }
    else if (k === 'content' && Array.isArray(v) && !v.length) continue;
    else v = canon(v);
    o[k] = v;
  }
  return o;
}
export const memeContenu = (a, b) => JSON.stringify(canon(a)) === JSON.stringify(canon(b));

/* lecture inverse (export) : un paragraphe simple → ses morceaux, ou null s'il porte autre chose que nos marques */
function morceauxDuParagraphe(p) {
  if (!p || p.type !== 'paragraph' || (p.attrs && Object.values(p.attrs).some((v) => v != null))) return null;
  const out = [];
  for (const n of p.content || []) {
    if (n.type !== 'text') return null;
    const r = { t: n.text || '' };
    for (const m of n.marks || []) {
      const simple = MARQUES.find(([, type]) => type === m.type);
      if (simple) { r[simple[0]] = true; continue; }
      if (m.type === 'textStyle') {
        const a = m.attrs || {};
        const autres = Object.keys(a).filter((k) => a[k] != null && k !== 'color');
        if (autres.length) return null;
        if (a.color) r.couleur = a.color;
        continue;
      }
      return null;
    }
    out.push(r);
  }
  return out;
}
const fusionner = (runs) => {
  const out = [];
  for (const r of runs) {
    const prec = out[out.length - 1];
    const cle = (x) => JSON.stringify({ ...x, t: undefined });
    if (prec && cle(prec) === cle(r)) prec.t += r.t; else out.push({ ...r });
  }
  return out;
};

/**
 * Lecture inverse d'un contenu de boîte : { etiquette?, titre?, texte: [morceaux] } — et `contenu` (le TipTap brut)
 * seulement si la réécriture par contenuBoite ne redonne pas exactement le même contenu (listes, tailles, polices…).
 */
export function decrireContenu(content, taille = TAILLE_DEFAUT) {
  const paras = sansPuces((content && content.content) || []);
  const lus = paras.map((p) => {
    // paragraphe d'étiquette : tout en italique gris, à la taille d'étiquette
    if (p && p.type === 'paragraph' && (p.content || []).length && p.content.every((n) => n.type === 'text' && (n.marks || []).length === 2
      && n.marks.some((m) => m.type === 'italic') && n.marks.some((m) => m.type === 'textStyle' && m.attrs && hexOk(m.attrs.color) && m.attrs.fontSize === tailleCalc(taille * RAPPORT_ETIQUETTE)))) {
      const c = p.content[0].marks.find((m) => m.type === 'textStyle').attrs.color;
      return { etiquette: p.content.map((n) => n.text).join(''), etiquetteHex: c.toLowerCase() === COULEUR_ETIQUETTE ? null : c };
    }
    return { runs: morceauxDuParagraphe(p) };
  });
  let i = 0;
  const r = {};
  if (lus[i] && lus[i].etiquette != null) { r.etiquette = lus[i].etiquette; if (lus[i].etiquetteHex) r.etiquetteHex = lus[i].etiquetteHex; i++; }
  const titreLu = lus[i] && lus[i].runs && lus[i].runs.length ? lus[i].runs : null;
  const coulTitre = titreLu && titreLu[0].couleur;
  if (titreLu && titreLu.every((x) => x.gras && Object.keys(x).length === (coulTitre ? 3 : 2) && (x.couleur || null) === (coulTitre || null))) {
    r.titre = titreLu.map((x) => x.t).join(''); if (coulTitre) r.titreHex = coulTitre; i++;
  }
  const reste = lus.slice(i);
  const runs = [];
  let lisible = true;
  reste.forEach((l, k) => {
    if (!l.runs) { lisible = false; return; }
    if (k > 0) runs.push({ t: '\n' });
    runs.push(...l.runs);
  });
  // « \n » collés au morceau précédent quand il est sans marque
  r.texte = fusionner(runs.map((x) => (x.t === '\n' ? { t: '\n' } : x))).filter((x) => x.t !== '');
  if (!lisible || !memeContenu(contenuBoite({ ...r, taille }), content)) r.contenu = content;
  if (!r.texte.length) r.texte = [];
  return r;
}

/* ---------------------------------------------------------------- géométrie des cibles */

/** point d'arrivée d'une flèche vers un surlignage : bord du rectangle le plus proche de la boîte, à mi-hauteur */
export function pointVersSurlignage(rects, boite) {
  const rs = rects.length ? rects : [{ x: 0.5, y: 0.5, width: 0, height: 0 }];
  const cx = boite.x + boite.width / 2, cy = boite.y + boite.height / 2;
  let best = null;
  for (const rc of rs) {
    const aDroite = cx > rc.x + rc.width / 2;
    const p = { x: aDroite ? rc.x + rc.width : rc.x, y: rc.y + rc.height / 2 };
    const d = Math.hypot(p.x - cx, p.y - cy);
    if (!best || d < best.d) best = { ...p, d };
  }
  return { x: borne01(best.x), y: borne01(best.y) };
}
/** point d'arrivée vers un contour : le point du polygone (ses côtés, fermés) le plus proche du centre de la boîte */
export function pointVersContour(points, boite, ferme = true) {
  const c = { x: boite.x + boite.width / 2, y: boite.y + boite.height / 2 };
  const pts = points.map(([x, y]) => ({ x, y }));
  let best = null;
  const n = pts.length;
  for (let i = 0; i < (ferme ? n : n - 1); i++) {
    const a = pts[i], b = pts[(i + 1) % n];
    const dx = b.x - a.x, dy = b.y - a.y, L = dx * dx + dy * dy;
    const t = L ? Math.max(0, Math.min(1, ((c.x - a.x) * dx + (c.y - a.y) * dy) / L)) : 0;
    const p = { x: a.x + t * dx, y: a.y + t * dy };
    const d = Math.hypot(p.x - c.x, p.y - c.y);
    if (!best || d < best.d) best = { ...p, d };
  }
  return best ? { x: borne01(best.x), y: borne01(best.y) } : { x: borne01(c.x), y: borne01(c.y) };
}

/* ---------------------------------------------------------------- construction (import) */

/* ---------------------------------------------------------------- en-tête des groupes */

/** texte brut d'un paragraphe TipTap, et sa taille (px1000) / graisse dominantes */
function lignesTexte(content, taille) {
  return ((content && content.content) || []).map((p) => {
    const ns = (p.content || []).filter((n) => n.type === 'text');
    const t = ns.map((n) => n.text).join('');
    const fs = ns.map((n) => (n.marks || []).find((m) => m.type === 'textStyle' && m.attrs && m.attrs.fontSize)).find(Boolean);
    const k = fs ? (parseFloat(String(fs.attrs.fontSize).split('*')[1]) * 10) || taille : taille;
    const gras = ns.length && ns.every((n) => (n.marks || []).some((m) => m.type === 'bold'));
    return { t, taille: k, gras };
  });
}
/**
 * Hauteur ESTIMÉE (fraction de la hauteur de page) du texte d'une boîte de largeur `largeur` (fraction de la largeur),
 * marges comprises — sans navigateur (tests, repli). Le lecteur mesure, lui, le vrai rendu (`mesurer`).
 * `ratio` : hauteur ÷ largeur de la page. Mots jamais coupés (comme à l'écran : pas de césure).
 */
export function estimerHauteurTexte(content, largeur, { taille = TAILLE_DEFAUT, ratio = 0.707, pad = [10, 8] } = {}) {
  const dispo = Math.max(10, largeur * 1000 - 2 * pad[0] - 3);
  let h = 2 * pad[1] + 3;
  for (const l of lignesTexte(content, taille)) {
    const cw = l.taille * (l.gras ? 0.58 : 0.54);
    let n = 1, x = 0;
    for (const mot of l.t.split(/[ \t]+/).filter(Boolean)) {
      const w = mot.length * cw;
      if (x && x + cw + w > dispo) { n++; x = w; } else x += (x ? cw : 0) + w;
    }
    h += n * l.taille * 1.45;
  }
  return (h * 1.08) / (1000 * ratio);
}

/** zone de texte d'un groupe (fractions de page) ; `hTexte` : hauteur de son texte (à la largeur de la zone) */
export function zoneEntete(g, hTexte) {
  const mode = ENTETES.includes(g.entete) ? g.entete : 'haut';
  const le = num(g.largeurEntete) && g.largeurEntete > 0 && g.largeurEntete < 1 ? g.largeurEntete : LARGEUR_ENTETE;
  if (mode === 'haut') return { mode, x: g.x, y: g.y, w: g.width, h: hTexte };
  const w = g.width * le;
  return { mode, x: mode === 'gauche' ? g.x : g.x + g.width - w, y: g.y, w, h: Math.max(g.height, hTexte) };
}
const chevauche = (a, z) => a.x < z.x + z.w && a.x + a.width > z.x && a.y < z.y + z.h && a.y + a.height > z.y;

/**
 * Place les sous-boîtes HORS de la zone de texte du groupe (dessous pour « haut », à côté pour « gauche » / « droite »)
 * et agrandit le groupe pour les contenir. `hTexte(g)` : hauteur du texte du groupe pour sa zone (fraction de page).
 * @returns { groupe: { x, y, width, height }, enfants: Map(id → { x, y }), decales: [id] } — rien n'est écrit
 */
export function agencerGroupe(groupe, enfants, hTexte) {
  let g = { ...groupe };
  const pos = new Map((enfants || []).map((e) => [e.id, { x: e.x, y: e.y }]));
  const decales = new Set();
  for (let tour = 0; tour < 3; tour++) {
    const z = zoneEntete(g, hTexte(g));
    for (const e of enfants || []) {
      const p = pos.get(e.id);
      const r = { ...e, ...p };
      if (!chevauche(r, z)) continue;
      decales.add(e.id);
      if (z.mode === 'haut') p.y = r5(z.y + z.h + ECART_GROUPE);
      else if (z.mode === 'gauche') p.x = r5(z.x + z.w + ECART_GROUPE);
      else p.x = r5(z.x - ECART_GROUPE - e.width);
    }
    // le groupe contient ses sous-boîtes et son texte
    const rs = (enfants || []).map((e) => ({ ...e, ...pos.get(e.id) }));
    const x0 = Math.min(g.x, ...rs.map((r) => r.x - ECART_GROUPE));
    const x1 = Math.max(g.x + g.width, ...rs.map((r) => r.x + r.width + ECART_GROUPE));
    const y1 = Math.max(g.y + g.height, z.y + z.h, ...rs.map((r) => r.y + r.height + ECART_GROUPE));
    const n = { ...g, x: r5(Math.max(0, x0)), width: r5(Math.min(1, x1) - Math.max(0, x0)), height: r5(Math.min(1, y1) - g.y) };
    if (n.x === g.x && n.width === g.width && n.height === g.height && tour > 0) break;
    g = n;
  }
  return { groupe: { x: g.x, y: g.y, width: g.width, height: g.height }, enfants: pos, decales: [...decales] };
}

/**
 * Les enregistrements à créer, sans rien écrire.
 * @param fab { newNoteBox, newHighlight, newTrait } (lib/storage.js)
 * @param opts { ficheId, decalage, importId, nbPages, couleurValide, epFleche (px1000), genId, tailleDefaut }
 * @returns { highlights: [rec], annotations: [rec] } — annotations : contours et traits, puis groupes, puis boîtes
 */
export function construireImport(doc, fab, { ficheId, decalage = 0, importId, nbPages = Infinity, couleurValide = () => true, epFleche = 2.5, genId = null, tailleDefaut = TAILLE_DEFAUT,
  hexDe = (c) => (hexOk(c) ? c : null), ratioPage = () => 0.707, mesurer = null } = {}) {
  const page = (o) => (Number.isInteger(o.page) && o.page + decalage >= 1 && o.page + decalage <= nbPages ? o.page + decalage : null);
  const coul = (c, defaut) => (c != null && c !== '' && couleurValide(c) ? c : defaut);
  const marque = { importId, source: 'claude' };
  const idFleche = genId || (() => 'fl' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8));
  const highlights = [], annotations = [];
  const surl = new Map(), contours = new Map(), boites = new Map(), recDe = new Map();

  for (const s of doc.surlignages || []) {
    if (!estObjet(s)) continue;
    const p = page(s);
    const rects = (s.rects || []).filter((r) => Array.isArray(r) && r.length >= 4 && r.every(num))
      .map(([x, y, w, h]) => ({ x: borne01(x), y: borne01(y), width: r5(w), height: r5(h) }));
    if (p == null || !rects.length) continue;
    const rec = { ...fab.newHighlight({ ficheId, page: p, texte: typeof s.texte === 'string' ? s.texte : '', couleur: coul(s.couleur, 'jaune-franc'), rects, note: s.note || null, anchor: estObjet(s.ancre) ? s.ancre : null }), ...marque };
    highlights.push(rec);
    if (s.cle) surl.set(s.cle, rec);
  }
  for (const [liste, ferme] of [[doc.contours, true], [doc.traits, false]]) {
    for (const c of liste || []) {
      if (!estObjet(c)) continue;
      const p = page(c);
      const points = (c.points || []).filter(pointOk).map(([x, y]) => [borne01(x), borne01(y)]);
      if (p == null || points.length < 2) continue;
      const ep = num(c.epaisseur) ? c.epaisseur : EP_CONTOUR;
      const rec = appliquer({
        ...fab.newTrait({ ficheId, page: p, points, couleur: coul(c.couleur, ferme ? '#0e7c86' : 'noir'), mode: 'dessin', opacite: 1 }),
        rendu: 'droit', ep1000: ep, epaisseurL: +(ep / 1000).toFixed(6),
        ...(ferme ? { ferme: true, fond: num(c.fond) ? Math.max(0, Math.min(1, c.fond)) : FOND_CONTOUR } : {}),
        ...(c.pointille ? { pointille: true } : {}),
        ...marque,
      }, c.rendu, CHAMPS_RENDU_TRAIT);
      annotations.push(rec);
      if (c.cle) contours.set(c.cle, rec);
    }
  }
  const entrees = (doc.boites || []).filter((b) => estObjet(b) && [b.x, b.y, b.largeur, b.hauteur].every(num) && page(b) != null);
  // groupes d'abord : leurs sous-boîtes ont besoin de leur id
  const ordre = [...entrees.filter((b) => b.type === 'groupe'), ...entrees.filter((b) => b.type !== 'groupe')];
  for (const b of ordre) {
    const p = page(b);
    const taille = num(b.taille) ? b.taille : tailleDefaut;
    const content = estObjet(b.contenu) && b.contenu.type === 'doc' ? b.contenu
      : contenuBoite({ etiquette: b.etiquette, titre: b.titre, texte: b.texte, taille, etiquetteHex: b.etiquette_hex, titreHex: b.titre_hex });
    const geo = { x: borne01(b.x), y: borne01(b.y), width: r5(Math.max(0.005, b.largeur)), height: r5(Math.max(0.005, b.hauteur)) };
    const couleur = coul(b.couleur, 'jaune-franc');
    const fond = ['transparent', 'teinte', 'plein'].includes(b.fond) ? b.fond : 'teinte';
    const enfant = b.type !== 'groupe' && b.parent && boites.has(b.parent) && boites.get(b.parent).groupe;
    /* (10/12 soir) COULEURS DU FICHIER : `fond_hex` = fond OPAQUE (passe avant `couleur` / `fond`), `bord_hex`, `texte_hex` ;
       sans `fond_hex`, une boîte teintée (et toute sous-boîte) prend un fond clair OPAQUE de sa couleur — plus jamais de
       fonds transparents superposés */
    const base = hexDe(couleur);
    const fondHex = hexOk(b.fond_hex) ? b.fond_hex : base && (fond === 'teinte' || enfant) ? eclaircir(base) : null;
    const rec = appliquer({
      ...fab.newNoteBox({ ficheId, page: p, ...geo, couleur, content, fond }),
      // gabarit « carte » (celui des boîtes créées à la main), largeur exacte du fichier
      gabarit: 'carte', largeurFixe: true, taille1000: taille, tailleTexte: +(taille / 10).toFixed(4), bord1000: 1.5, pad1000: [10, 8],
      sansCesure: true,
      ...(fondHex ? { fondHex } : {}), ...(hexOk(b.bord_hex) ? { bordHex: b.bord_hex } : {}), ...(hexOk(b.texte_hex) ? { couleurTexte: b.texte_hex } : {}),
      ...(b.type === 'groupe' ? { groupe: true, entete: ENTETES.includes(b.entete) ? b.entete : 'haut',
        largeurEntete: num(b.largeur_entete) && b.largeur_entete > 0.05 && b.largeur_entete < 0.95 ? b.largeur_entete : LARGEUR_ENTETE } : {}),
      ...marque,
    }, b.rendu, CHAMPS_RENDU_BOITE);
    if (enfant) rec.parentId = boites.get(b.parent).id;
    if (b.cle) boites.set(b.cle, rec);
    recDe.set(b, rec);
    annotations.push(rec);
  }
  // flèches, une fois toutes les cibles connues
  for (const b of ordre) {
    const rec = recDe.get(b);
    if (!rec) continue;
    const fleches = [];
    for (const f of flechesDe(b)) {
      const cible = {};
      let pt = num(f.x) && num(f.y) ? { x: borne01(f.x), y: borne01(f.y) } : null;
      if (f.vers_surlignage && surl.has(f.vers_surlignage)) {
        const h = surl.get(f.vers_surlignage);
        if (h.page === rec.page) { cible.surlignageId = h.id; if (!pt) pt = pointVersSurlignage(h.rects, rec); }
      }
      if (f.vers_contour && contours.has(f.vers_contour)) {
        const t = contours.get(f.vers_contour);
        if (t.page === rec.page) { cible.traitId = t.id; if (!pt) pt = pointVersContour(t.points, rec, !!t.ferme); }
      }
      if (f.vers_boite && boites.has(f.vers_boite)) {
        const d = boites.get(f.vers_boite);
        if (d.page === rec.page && d.id !== rec.id) { cible.boiteCible = d.id; if (!pt) pt = { x: borne01(d.x + d.width / 2), y: borne01(d.y + d.height / 2) }; }
      }
      if (!pt) continue;
      const points = (f.points || []).filter(pointOk).map(([x, y]) => ({ x: borne01(x), y: borne01(y) }));
      // (10/12 soir) `depart` [x, y] : point de départ EXACT, enregistré par rapport à la boîte (il la suit)
      const depart = pointOk(f.depart) ? { dx: r5(f.depart[0] - rec.x), dy: r5(f.depart[1] - rec.y) } : null;
      fleches.push(appliquer({ id: idFleche(), geo: 3, ep1000: epFleche, ...(f.courbe ? { type: 'souple' } : {}), ...(hexOk(f.couleur_hex) ? { couleur: f.couleur_hex } : {}), ...(depart ? { depart } : {}), ...pt, texte: typeof f.texte === 'string' ? f.texte : null, ...(points.length ? { points } : {}), ...cible },
        f.style, CHAMPS_STYLE_FLECHE));
    }
    if (fleches.length) rec.fleches = fleches;
  }
  /* (10/12 soir) GROUPES : leurs sous-boîtes sortent de la zone de texte du groupe, qui s'agrandit pour les contenir.
     `mesurer(boite, largeur)` (lecteur) : la hauteur RÉELLE du texte à cette largeur ; sinon une estimation. */
  const notes = [];
  /* (10/12 soir) GÉOMÉTRIE EXACTE : chaque boîte garde x, y, largeur, hauteur du fichier. Une boîte dont le texte ne
     tient pas dans sa hauteur grandit à l'écran (hauteur = un minimum) : c'est signalé ici, rien n'est réécrit. */
  if (mesurer) {
    for (const b of ordre) {
      const r = recDe.get(b);
      if (!r || r.groupe || estObjet(b.rendu)) continue;
      const m = mesurer(r, r.width);
      if (num(m) && m > r.height * 1.02) notes.push(`Boîte ${b.cle || ''} : son texte dépasse sa hauteur (${Math.round((m / r.height - 1) * 100)} % de plus) — elle s'agrandit vers le bas.`);
    }
  }
  const hauteur = (g) => (largeur) => { const m = mesurer ? mesurer(g, largeur) : null; return num(m) && m > 0 ? m : estimerHauteurTexte(g.content, largeur, { taille: g.taille1000 || tailleDefaut, ratio: ratioPage(g.page) }); };
  for (const b of ordre) {
    const g = recDe.get(b);
    // un fichier exporté par MedRevise (bloc `rendu`) a déjà ses positions définitives : réimporté tel quel
    if (!g || !g.groupe || estObjet(b.rendu)) continue;
    const enfants = annotations.filter((a) => a.parentId === g.id);
    const h = hauteur(g);
    const r = agencerGroupe(g, enfants, (gg) => h(zoneEntete(gg, 0).mode === 'haut' ? gg.width : gg.width * (gg.largeurEntete || LARGEUR_ENTETE)));
    const avant = { x: g.x, y: g.y, width: g.width, height: g.height };
    Object.assign(g, r.groupe);
    for (const e of enfants) Object.assign(e, r.enfants.get(e.id));
    if (avant.height !== g.height || avant.width !== g.width) notes.push(`Groupe ${b.cle || ''} : agrandi pour contenir son texte ou une sous-boîte décalée.`);
    if (r.decales.length) notes.push(`Groupe ${b.cle || ''} : ${r.decales.length} sous-boîte${r.decales.length > 1 ? 's' : ''} décalée${r.decales.length > 1 ? 's' : ''} hors du texte du groupe${g.entete === 'haut' ? ' (dessous)' : ' (à côté)'}.`);
  }
  return { highlights, annotations, notes };
}

/* ---------------------------------------------------------------- export */

const pt5 = (v) => +(+v).toFixed(5);

/**
 * Le document exporté, pour les pages `pages` (numéros du PDF).
 * @param { document, pages: [n], textes: Map(n → texte), highlights, annotations, connecteursDe }
 *   `connecteursDe` (pdf/connecteurs.js) : la liste des flèches d'une boîte, principale comprise.
 * @returns { doc, ignores: { [type]: n } }
 */
export function construireExport({ document = '', pages = [], textes = new Map(), highlights = [], annotations = [], connecteursDe }) {
  const voulues = new Set(pages);
  const dans = (a) => typeof a.page === 'number' && voulues.has(a.page);
  const ignores = {};
  const ignorer = (t) => { ignores[t] = (ignores[t] || 0) + 1; };
  const cleDe = new Map(); // id stocké → clé du fichier (l'id lui-même : stable et unique)
  const hs = (highlights || []).filter((h) => dans(h) && !h.imageId && Array.isArray(h.rects) && h.rects.length);
  const traits = (annotations || []).filter((a) => a.kind === 'trait' && dans(a) && Array.isArray(a.points) && a.points.length >= 2);
  const bs = (annotations || []).filter((a) => a.kind === 'libre' && dans(a));
  for (const a of annotations || []) {
    if (!a || a.kind === 'page') continue;
    if (typeof a.page !== 'number') { ignorer('annotation d’une page ajoutée'); continue; }
    if (!dans(a)) continue;
    if (a.kind === 'texte') ignorer('texte libre'); else if (a.kind === 'forme') ignorer('forme'); else if (a.kind === 'image') ignorer('image');
    else if (a.kind === 'question') ignorer('point d’interrogation'); else if (!a.kind || a.type === 'bloc') ignorer('bloc remplacé');
  }
  [...hs, ...traits, ...bs].forEach((a) => cleDe.set(a.id, a.id));

  const surlignages = hs.map((h) => ({
    cle: h.id, page: h.page, rects: h.rects.map((r) => [pt5(r.x), pt5(r.y), pt5(r.width), pt5(r.height)]), couleur: h.couleur,
    ...(h.texte ? { texte: h.texte } : {}), ...(h.note ? { note: h.note } : {}), ...(h.anchor ? { ancre: h.anchor } : {}),
  }));
  const ligneTrait = (t) => {
    const rendu = tousChamps(t, CHAMPS_RENDU_TRAIT);
    return {
      cle: t.id, page: t.page, points: t.points.map((q) => [pt5(q[0]), pt5(q[1])]), couleur: t.couleur,
      ...(t.pointille ? { pointille: true } : {}), ...(t.ferme ? { fond: num(t.fond) ? t.fond : 0 } : {}),
      ...(num(t.ep1000) ? { epaisseur: t.ep1000 } : {}), rendu,
    };
  };
  const contours = traits.filter((t) => t.ferme).map(ligneTrait);
  const autresTraits = traits.filter((t) => !t.ferme).map(ligneTrait);
  const ordreBoites = [...bs.filter((b) => b.groupe), ...bs.filter((b) => !b.groupe)];
  const boites = ordreBoites.map((b) => {
    const taille = num(b.taille1000) ? b.taille1000 : num(b.tailleTexte) ? b.tailleTexte * 10 : TAILLE_DEFAUT;
    const txt = decrireContenu(b.content, taille);
    const fl = (connecteursDe ? connecteursDe(b) : []).map((c) => {
      const o = { x: pt5(c.x), y: pt5(c.y) };
      const pts = Array.isArray(c.points) ? c.points.filter((p) => p && num(p.x) && num(p.y)) : [];
      if (pts.length) o.points = pts.map((p) => [pt5(p.x), pt5(p.y)]);
      if (c.surlignageId && cleDe.has(c.surlignageId)) o.vers_surlignage = cleDe.get(c.surlignageId);
      if (c.traitId && cleDe.has(c.traitId)) o.vers_contour = cleDe.get(c.traitId);
      if (c.boiteCible && cleDe.has(c.boiteCible)) o.vers_boite = cleDe.get(c.boiteCible);
      if (c.texte) o.texte = c.texte;
      // tous les champs de style, `null` pour un absent : une flèche d'avant (sans `geo`, sans `ep1000`) se réimporte telle quelle
      if (hexOk(c.couleur)) o.couleur_hex = c.couleur;
      if (c.depart && num(c.depart.dx) && num(c.depart.dy)) o.depart = [pt5(b.x + c.depart.dx), pt5(b.y + c.depart.dy)];
      o.style = tousChamps(c, CHAMPS_STYLE_FLECHE);
      return o;
    });
    const parent = b.parentId && bs.some((g) => g.id === b.parentId && g.groupe) ? b.parentId : null;
    return {
      cle: b.id, type: b.groupe ? 'groupe' : 'boite', ...(parent ? { parent } : {}), page: b.page,
      x: pt5(b.x), y: pt5(b.y), largeur: pt5(b.width), hauteur: pt5(b.height),
      couleur: b.couleur, fond: b.fond || 'plein', taille,
      ...(b.fondHex ? { fond_hex: b.fondHex } : {}), ...(b.bordHex ? { bord_hex: b.bordHex } : {}), ...(b.couleurTexte ? { texte_hex: b.couleurTexte } : {}),
      ...(txt.titreHex ? { titre_hex: txt.titreHex } : {}), ...(txt.etiquetteHex ? { etiquette_hex: txt.etiquetteHex } : {}),
      ...(b.groupe ? { entete: b.entete || 'haut', largeur_entete: num(b.largeurEntete) ? b.largeurEntete : LARGEUR_ENTETE } : {}),
      ...(txt.etiquette != null ? { etiquette: txt.etiquette } : {}), ...(txt.titre != null ? { titre: txt.titre } : {}),
      texte: txt.texte, ...(txt.contenu ? { contenu: txt.contenu } : {}),
      ...(fl.length === 1 ? { fleche: fl[0] } : fl.length > 1 ? { fleches: fl } : {}),
      rendu: tousChamps(b, CHAMPS_RENDU_BOITE),
    };
  });
  const pagesUtiles = [...new Set([...hs, ...traits, ...bs].map((a) => a.page))].sort((a, b) => a - b);
  const doc = {
    format: FORMAT, version: VERSION, document, repere: REPERE,
    pages: pagesUtiles.map((p) => ({ page: p, empreinte: empreinteDe(textes.get(p) || '') })),
    surlignages, contours, ...(autresTraits.length ? { traits: autresTraits } : {}), boites,
  };
  return { doc, ignores };
}

/* ---------------------------------------------------------------- imports (retrait) */

/** les imports présents sur le document : [{ importId, n, date }] (le plus récent d'abord) */
export function importsPresents(highlights = [], annotations = []) {
  const m = new Map();
  for (const a of [...(highlights || []), ...(annotations || [])]) {
    if (!a || !a.importId) continue;
    const e = m.get(a.importId) || { importId: a.importId, n: 0, date: a.createdAt || null };
    e.n++;
    if (a.createdAt && (!e.date || a.createdAt < e.date)) e.date = a.createdAt;
    m.set(a.importId, e);
  }
  return [...m.values()].sort((a, b) => String(b.date).localeCompare(String(a.date)));
}

/** nouvel identifiant d'import */
export const nouvelImportId = () => 'imp' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);

/** résumé lisible d'un aperçu : « 4 boîtes, 1 groupe, 5 flèches, 2 surlignages, 1 contour » */
export function resumeTotal(t) {
  const p = (n, s, pl) => (n ? `${n} ${n > 1 ? pl : s}` : '');
  return [p(t.boites, 'boîte', 'boîtes'), p(t.groupes, 'groupe', 'groupes'), p(t.fleches, 'flèche', 'flèches'), p(t.surlignages, 'surlignage', 'surlignages'),
    p(t.contours, 'contour', 'contours'), p(t.traits, 'trait', 'traits')].filter(Boolean).join(', ') || 'rien';
}

/* ---------------------------------------------------------------- groupes */

/** déplacement d'un groupe : ses sous-boîtes suivent (même translation). @returns [{ avant, apres }] des sous-boîtes */
export function suiveursDuGroupe(groupe, apres, edits) {
  if (!groupe || !groupe.groupe) return [];
  const dx = apres.x - groupe.x, dy = apres.y - groupe.y;
  if (!dx && !dy) return [];
  return (edits || []).filter((a) => a.kind === 'libre' && a.parentId === groupe.id && a.id !== groupe.id)
    .map((a) => ({ avant: a, apres: { ...a, x: borne01(a.x + dx), y: borne01(a.y + dy) } }));
}

/** un groupe autour des boîtes `membres` (marge en fractions de page) : la géométrie du groupe */
export function cadreGroupe(membres, marge = 0.012, hautTitre = 0.035) {
  const xs = membres.map((b) => b.x), ys = membres.map((b) => b.y);
  const x2 = membres.map((b) => b.x + b.width), y2 = membres.map((b) => b.y + b.height);
  const x = Math.max(0, Math.min(...xs) - marge), y = Math.max(0, Math.min(...ys) - marge - hautTitre);
  return { x: r5(x), y: r5(y), width: r5(Math.min(1, Math.max(...x2) + marge) - x), height: r5(Math.min(1, Math.max(...y2) + marge) - y) };
}

/** flèches reliées à un trait (contour) qui change de points : leur bout suit la même transformation (cadre → cadre) */
export function flechesSuivantTrait(trait, nouveauxPoints, edits) {
  const cadre = (pts) => { const xs = pts.map((q) => q[0]), ys = pts.map((q) => q[1]); const x = Math.min(...xs), y = Math.min(...ys); return { x, y, w: Math.max(...xs) - x || 1e-9, h: Math.max(...ys) - y || 1e-9 }; };
  const a = cadre(trait.points || []), b = cadre(nouveauxPoints || []);
  const map = (p) => ({ x: borne01(b.x + ((p.x - a.x) / a.w) * b.w), y: borne01(b.y + ((p.y - a.y) / a.h) * b.h) });
  const out = [];
  for (const bt of edits || []) {
    if (bt.kind !== 'libre' || !(bt.fleches || []).some((f) => f.traitId === trait.id)) continue;
    out.push({ avant: bt, apres: { ...bt, fleches: bt.fleches.map((f) => (f.traitId === trait.id ? { ...f, ...map(f) } : f)) } });
  }
  return out;
}
