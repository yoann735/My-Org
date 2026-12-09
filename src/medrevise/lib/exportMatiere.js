/* ============================================================
   MedRevise — EXPORT PAR MATIÈRE « pour Claude » (03/12, docs/compte-rendu-export-matiere.md).
   Bibliothèque › « … » d'une matière › « Exporter… » : on choisit des cours, l'app produit UN .zip
   (même archive que l'export des flashcards, lib/zipSimple.js) avec un dossier par cours :
     flashcards.pdf   (pdf/exportMatierePdf.js) une carte par bloc, numérotée, rendu par type, images intégrées
     flashcards.md    le texte EXACT de chaque carte (même numérotation) + les noms des images
     images/          chaque image en PNG, nommée par numéro de carte (carte-003.png, carte-003-masques.png…)
     diapo-original.pdf / diapo-annote.pdf   selon l'option (annotations aplaties : pdf/exportAnnote.js)
   + LISEZ-MOI.md à la racine.
   CARTES D'UN COURS = la définition du modèle : les flashcards enregistrées (estExportable) dont `ficheId` est le
   cours. Les cartes créées depuis les documents du cours (boîtes du PDF principal ou de la fiche jumelle,
   lib/boiteVersCarte.js) portent ce même `ficheId` : elles y sont donc.
   Module PUR (aucun DOM) : numérotation, noms de fichiers, texte .md, LISEZ-MOI, découpage en parties.
   LECTURE SEULE : rien n'est écrit dans la base ni envoyé au cloud.
   ============================================================ */
import { estExportable, sorteExport, LIBELLES_EXPORT, dateCreation } from './exportFlashcards.js';
import { estMuscle, LIGNES_MUSCLE, lignesDe, imagesDe, imageGeneraleDe } from './muscle.js';
import { estTableau, masqueDe } from './carteTableau.js';
import { estMolecule } from '../molecule/carte.js';
import { parseCloze } from './cloze.js';

export const MAX_OCTETS_PDF = 25 * 1024 * 1024; // au-delà : découpé en parties numérotées
export const OPTIONS_DIAPO = [
  { id: 'aucun', label: 'Aucun' },
  { id: 'original', label: 'Original' },
  { id: 'annote', label: 'Annoté' },
  { id: 'deux', label: 'Les deux' },
];

const sansAccents = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '');
/** nom de dossier / de fichier sûr partout (Windows, macOS, iOS) */
export const slug = (s, defaut = 'cours') => sansAccents(s).replace(/[^\w-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || defaut;
export const trois = (n) => String(n).padStart(3, '0');

/** les cartes d'un cours, dans l'ordre de création (stable) */
export function cartesDuCours(db, ficheId) {
  const l = ((db && db.questions) || []).filter((q) => estExportable(q) && q.ficheId === ficheId);
  const cle = (q) => dateCreation(q) || '';
  return l.map((q, i) => ({ q, i })).sort((a, b) => cle(a.q).localeCompare(cle(b.q)) || a.i - b.i).map((x) => x.q);
}

/** les cours d'une matière (types qui portent des cartes ou un diapo), dans l'ordre de la Bibliothèque */
export function coursDeMatiere(db, matiereId) {
  return ((db && db.fiches) || []).filter((f) => f.matiereId === matiereId && f.type !== 'anat_schema')
    .map((f, i) => ({ f, i }))
    .sort((a, b) => ((a.f.ordre ?? 0) - (b.f.ordre ?? 0)) || a.i - b.i)
    .map((x) => x.f);
}

/** dossiers uniques dans l'archive : « 01-nom-du-cours » */
export function dossiersCours(cours) {
  const vus = new Set();
  return cours.map((f, i) => {
    let base = `${String(i + 1).padStart(2, '0')}-${slug(f.titre)}`;
    let n = base, k = 2;
    while (vus.has(n)) n = `${base}-${k++}`;
    vus.add(n);
    return n;
  });
}

/**
 * Les images d'une carte numérotée `num`, avec le nom qu'elles prennent dans images/.
 * role : image | occlusion | muscle-general | muscle-ligne ; place : recto | verso | deux (image simple).
 * (L'image de la molécule et l'image composée d'une occlusion sont ajoutées par le rendu.)
 */
export function imagesNommees(q, num) {
  const b = `carte-${trois(num)}`;
  const out = [];
  if (q.occlusion && q.occlusion.imageId) out.push({ id: q.occlusion.imageId, nom: `${b}.png`, role: 'occlusion' });
  else if (q.imageId && !estMuscle(q)) out.push({ id: q.imageId, nom: out.length ? `${b}-image.png` : `${b}.png`, role: 'image', place: q.imagePlace === 'verso' || q.imagePlace === 'deux' ? q.imagePlace : 'recto' });
  if (estMuscle(q)) {
    const g = imageGeneraleDe(q);
    if (g) out.push({ id: g.imageId, nom: `${b}.png`, role: 'muscle-general', place: g.auRecto ? 'recto' : 'verso' });
    const ims = imagesDe(q);
    LIGNES_MUSCLE.forEach((l) => { if (ims[l.id]) out.push({ id: ims[l.id].imageId, nom: `${b}-${l.id}.png`, role: 'muscle-ligne', ligne: l.id, label: l.label }); });
  }
  return out;
}

/** noms des images AJOUTÉES par le rendu (composées) */
export const nomMasques = (num) => `carte-${trois(num)}-masques.png`;
export const nomMolecule = (num) => `carte-${trois(num)}-molecule.png`;

/** les masques (zones) d'une occlusion, numérotés 1…n dans l'ordre de la carte, et ses étiquettes visibles */
export function masquesOcclusion(occ) {
  const coches = (occ && occ.coches) || [];
  return {
    masques: coches.filter((c) => c.kind === 'zone' && c.zone).map((c, i) => ({ n: i + 1, texte: String(c.texte || '').trim(), coche: c })),
    etiquettes: coches.filter((c) => c.kind !== 'zone' && String(c.texte || '').trim()).map((c) => String(c.texte).trim()),
  };
}

/** trous d'une carte à trous : le recto avec les trous numérotés « [1] », et les réponses */
export function trousDe(q) {
  const segs = parseCloze(q.recto || '', q.cloze);
  const reponses = segs.filter((s) => s.type === 'blank').map((s) => ({ n: s.index + 1, texte: s.expected }));
  const avecTrous = segs.map((s) => (s.type === 'blank' ? `[${s.index + 1} : ______]` : s.value)).join('');
  return { avecTrous, reponses };
}

/** cases d'un tableau : { r, c } masquées (1-based, hors en-tête) et noms de colonnes masqués */
export function casesMasquees(t) {
  const m = masqueDe(t);
  const cases = [];
  m.cellules.forEach((l, r) => l.forEach((x, c) => { if (x) cases.push({ r: r + 1, c: c + 1 }); }));
  return { cases, noms: m.noms.map((x, c) => (x ? c + 1 : 0)).filter(Boolean), m };
}

const sorteLib = (q) => LIBELLES_EXPORT[sorteExport(q)] || 'Texte';
const cellMd = (s) => String(s == null ? '' : s).replace(/\|/g, '\\|').replace(/\r?\n/g, '<br>');
/** bloc de texte EXACT (tel qu'enregistré), sous un intitulé ; rien si vide */
const bloc = (titre, texte) => (texte != null && String(texte) !== '' ? [`**${titre}**`, '', String(texte), ''] : []);

/**
 * Le texte .md d'UNE carte, numérotée `num`. `images` : [{ nom, legende }] (noms dans images/, déjà résolus).
 * Tout le texte est recopié tel qu'enregistré (LaTeX $…$, **gras**, retours à la ligne compris).
 */
export function mdCarte(q, num, { images = [] } = {}) {
  const l = [];
  const sorte = sorteExport(q);
  l.push(`## Carte ${num} — ${sorteLib(q)}`, '');
  const meta = [];
  if (q.theme) meta.push(`Thème : ${q.theme}`);
  if (Array.isArray(q.tags) && q.tags.length) meta.push(`Tags : ${q.tags.join(', ')}`);
  if (q.aApprendre === true) meta.push('À apprendre : oui');
  if (meta.length) l.push(...meta.map((x) => `- ${x}`), '');
  if (estMuscle(q)) {
    l.push(...bloc('Recto (muscle)', q.recto || (q.muscle && q.muscle.nom) || ''));
    const li = lignesDe(q);
    l.push('**Verso — les 6 lignes**', '');
    LIGNES_MUSCLE.forEach((x) => l.push(`- ${x.label} : ${li[x.id] ? li[x.id].replace(/\r?\n/g, '\n  ') : '—'}`));
    l.push('');
  } else if (estTableau(q)) {
    const t = q.tableau;
    const { cases, noms } = casesMasquees(t);
    l.push(...bloc('Recto (titre du tableau)', q.recto));
    l.push('**Verso — le tableau (réponses comprises)**', '');
    l.push(`| ${t.colonnes.map(cellMd).join(' | ')} |`, `| ${t.colonnes.map(() => '---').join(' | ')} |`);
    t.lignes.forEach((r) => l.push(`| ${t.colonnes.map((_, k) => cellMd(r[k])).join(' | ')} |`));
    l.push('');
    l.push(`Cases masquées en révision (ligne, colonne ; en-tête non compté) : ${cases.length ? cases.map((x) => `L${x.r}C${x.c}`).join(', ') : 'aucune'}.`);
    if (noms.length) l.push(`Noms de colonnes masqués : ${noms.map((c) => `C${c}`).join(', ')}.`);
    l.push('');
  } else if (estMolecule(q)) {
    const m = q.molecule;
    l.push(...bloc('Recto', q.recto), ...bloc('Verso', q.verso));
    l.push('**Molécule**', '', `- Nom : ${m.nom || '—'}`, `- Formule brute : ${m.formule || '—'}`, `- SMILES : ${m.smiles || '—'}`,
      `- Sens : ${m.sens === 'molecule-nom' ? 'molécule → nom' : 'nom → molécule'}`, '');
  } else if (sorte === 'trous') {
    const { avecTrous, reponses } = trousDe(q);
    l.push(...bloc('Recto (texte exact, trous entre {{ }})', q.recto), ...bloc('Recto (trous numérotés)', avecTrous));
    l.push('**Réponses des trous**', '', ...reponses.map((r) => `${r.n}. ${r.texte}`), '');
    l.push(...bloc('Verso', q.verso));
  } else if (sorte === 'occlusion') {
    const { masques, etiquettes } = masquesOcclusion(q.occlusion);
    l.push(...bloc('Recto', q.recto), ...bloc('Verso', q.verso));
    l.push('**Réponses des masques (numéros dessinés au coin haut-gauche de chaque masque, image « -masques »)**', '', ...(masques.length ? masques.map((x) => `${x.n}. ${x.texte || '(masque sans texte)'}`) : ['(aucun masque)']), '');
    if (etiquettes.length) l.push('**Étiquettes visibles sur l’image**', '', ...etiquettes.map((x) => `- ${x}`), '');
  } else {
    l.push(...bloc('Recto', q.recto), ...bloc('Verso', q.verso));
    if (Array.isArray(q.items) && q.items.length) {
      l.push('**Éléments à révéler (avec leur réponse)**', '', ...q.items.map((x, i) => `${i + 1}. ${x.text}${x.masked === false ? ' (toujours visible)' : ''}`), '');
    }
  }
  l.push(...bloc('Indice', q.indice), ...bloc('À retenir', q.a_retenir));
  if (images.length) l.push('**Images**', '', ...images.map((x) => `- images/${x.nom}${x.legende ? ` — ${x.legende}` : ''}`), '');
  return l.join('\n');
}

/** le flashcards.md d'un cours */
export function mdCours({ titre, matiere, cartes, exporteLe }) {
  const l = [`# ${titre} — flashcards`, '', `Matière : ${matiere} · ${cartes.length} carte${cartes.length > 1 ? 's' : ''} · exporté le ${new Date(exporteLe).toLocaleString('fr-FR')}`, '',
    'Texte exact de chaque carte, numérotée comme dans flashcards.pdf ; les images sont dans le dossier images/.', ''];
  if (!cartes.length) l.push('_Ce cours n’a aucune flashcard._', '');
  for (const c of cartes) l.push(c.md, '---', '');
  return l.join('\n');
}

/** LISEZ-MOI.md de l'archive. `cours` : [{ dossier, titre, nbCartes, nbImages, pdfs: [noms], diapo: { original, annote, absent } }] */
export function lisezMoi({ matiere, cours, exporteLe, optionDiapo, optionFiche = 'aucun', flashcards = true }) {
  const l = [`# Export MedRevise — ${matiere}`, '', `Exporté le ${new Date(exporteLe).toLocaleString('fr-FR')} · ${cours.length} cours.`, '',
    'Un dossier par cours. Dans chaque dossier :', '',
    ...(flashcards ? ['- **flashcards.pdf** — une carte par bloc, numérotée (Carte 1, 2…), avec son type, son recto, son verso et ses images. Rendu par type : éléments à révéler montrés avec leur réponse, trous numérotés + réponses, images à masques avec les masques numérotés + liste des réponses, Muscle en 6 lignes, Tableau complet (cases masquées en révision grisées et marquées ●), Molécule dessinée + SMILES. Tags et « À apprendre » indiqués. Au-delà de 25 Mo : flashcards-partie-1.pdf, -partie-2…',
    '- **flashcards.md** — le texte EXACT de chaque carte (même numérotation), avec les noms des images correspondantes : à utiliser pour recopier sans erreur.',
    '- **images/** — chaque image en PNG, nommée par numéro de carte : carte-003.png (image d’origine), carte-003-masques.png (la même avec les masques numérotés), carte-004-origine.png (image d’une ligne Muscle), carte-005-molecule.png (structure dessinée).'] : []),
    ...(optionDiapo === 'original' || optionDiapo === 'deux' ? ['- **diapo-original.pdf** — le diaporama du cours tel qu’importé.'] : []),
    ...(optionDiapo === 'annote' || optionDiapo === 'deux' ? ['- **diapo-annote.pdf** — le diaporama avec les annotations (surlignages, boîtes, traits, images) aplaties sur les pages.'] : []),
    ...(optionFiche === 'original' || optionFiche === 'deux' ? ['- **fiche-original.pdf** — la fiche de résumé du cours telle qu’importée (plusieurs fiches : fiche-1-…, fiche-2-…).'] : []),
    ...(optionFiche === 'annote' || optionFiche === 'deux' ? ['- **fiche-annote.pdf** — la fiche avec ses annotations aplaties sur les pages.'] : []),
    '', 'Pour une synthèse : donner à Claude flashcards.pdf (pour voir les images) et flashcards.md (pour le texte exact).', '', '## Cours', ''];
  for (const c of cours) {
    const d = [];
    d.push(`${c.nbCartes} carte${c.nbCartes > 1 ? 's' : ''}`, `${c.nbImages} image${c.nbImages > 1 ? 's' : ''}`);
    if (c.diapo && c.diapo.absent) d.push('pas de diapo (PDF) dans ce cours');
    if (c.fiche && c.fiche.absent) d.push('pas de fiche dans ce cours');
    l.push(`- **${c.dossier}/** — ${c.titre} : ${d.join(', ')}${c.pdfs && c.pdfs.length ? ` — ${c.pdfs.join(', ')}` : ''}`);
    if (c.manquantes) l.push(`  - ${c.manquantes} image(s) introuvable(s) sur cet appareil : non incluse(s).`);
  }
  return l.join('\n') + '\n';
}

/**
 * Découpe des cartes en parties dont le poids estimé reste sous `max` (octets). `poids(i)` → octets estimés de la carte i.
 * Rend [[indices]] ; une seule partie si tout tient.
 */
export function decouperParPoids(n, poids, max = MAX_OCTETS_PDF * 0.9) {
  const parts = [[]];
  let cumul = 0;
  for (let i = 0; i < n; i++) {
    const p = poids(i);
    if (parts[parts.length - 1].length && cumul + p > max) { parts.push([]); cumul = 0; }
    parts[parts.length - 1].push(i);
    cumul += p;
  }
  return parts;
}

/** noms des fichiers d'un PDF découpé : base.pdf, ou base-partie-1.pdf… */
export const nomsParties = (base, n) => (n <= 1 ? [`${base}.pdf`] : Array.from({ length: n }, (_, i) => `${base}-partie-${i + 1}.pdf`));
