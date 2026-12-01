/* ============================================================
   MedRevise — MODE APPRENTISSAGE : « PASSER DANS LES J » une flashcard Nouvelle (01/12/2026,
   docs/compte-rendu-apprentissage-passer-dans-les-j.md).
   Seule passerelle entre le mode Apprentissage (indépendant des J) et les J, sur geste explicite.
   UN SEUL CODE : l'action appelle EXACTEMENT la fonction du bouton « Passer en révision » d'une Nouvelle en séance
   (scheduler/repondre.js passerFlashcardEnRevision → scheduler/noter.js passerEnRevision : J0 = aujourd'hui, FSRS
   initialisé, événement « passage_revision » journalisé), avec le même enregistrement que la séance (put + étoile
   « À apprendre » gardée telle qu'en base, cf. SeanceFC sauverCarte). Le planificateur n'est pas touché.
   ANNULER : la même annulation que « revenir en arrière » en séance (lib/retourSeance.js) — les seuls champs modifiés
   reprennent leur valeur d'avant, et une entrée d'annulation (ajout seul) est ajoutée au journal.
   Plusieurs cartes : putBackup AVANT (passage et annulation). Aucune autre carte n'est écrite.
   ============================================================ */
import { createRoot } from 'react-dom/client';
import { Icon } from '../../shared/Icon.jsx';
import { put, getOne, putBackup } from '../lib/storage.js';
import { garderTagEnBase } from '../lib/aApprendre.js';
import { passerFlashcardEnRevision } from '../scheduler/repondre.js';
import { acteEcrit, restaurer, entreeAnnulation, estAnnulable } from '../lib/retourSeance.js';
import { ajouterAuJournal, appareil } from '../journal/journal.js';
import { estNouvelle } from '../lib/categoriesFC.js';
import '../../styles/actions-carte.css';

export const DUREE_MESSAGE_MS = 5000;
export const TOUCHE_PASSER_J = 'j'; // raccourci clavier en série (J ou j)

/** enregistrement identique à la séance (SeanceFC sauverCarte) */
const enregistrer = async (c) => put('questions', await garderTagEnBase(c));

/** passe UNE carte Nouvelle dans les J ; renvoie { id, acte } (acte = de quoi l'annuler) ou null si pas Nouvelle */
export async function passerUneDansLesJ(carte, { reglages = null, maintenant = new Date() } = {}) {
  if (!carte || !estNouvelle(carte)) return null;
  let acte = null;
  await passerFlashcardEnRevision(carte, {
    reglages, maintenant, sauver: enregistrer,
    surEntree: (entree, maj) => { acte = acteEcrit('passage', carte, maj, { le: maintenant.toISOString(), entreeId: entree.id }); },
  });
  return { id: carte.id, acte };
}

/** passe un LOT : seules les Nouvelles ; putBackup avant ; renvoie { passes: [{id, acte}], ignorees } */
export async function passerLotDansLesJ(cartes, { reglages = null, maintenant = new Date() } = {}) {
  const nouvelles = (cartes || []).filter((c) => c && estNouvelle(c));
  const ignorees = (cartes || []).filter(Boolean).length - nouvelles.length;
  if (!nouvelles.length) return { passes: [], ignorees };
  await putBackup(`pre-passer-dans-les-j-${Date.now()}`, { questions: nouvelles });
  const passes = [];
  for (const c of nouvelles) { const r = await passerUneDansLesJ(c, { reglages, maintenant }); if (r) passes.push(r); }
  return { passes, ignorees };
}

/** annule des passages : chaque carte reprend exactement ses champs d'avant ; entrée d'annulation au journal */
export async function annulerPassages(passes, { reglages = null } = {}) {
  const liste = (passes || []).filter((p) => p && estAnnulable(p.acte));
  if (liste.length > 1) await putBackup(`pre-annuler-passer-dans-les-j-${Date.now()}`, { passes: liste });
  for (const { id, acte } of liste) {
    const actuelle = await getOne('questions', id);
    if (!actuelle) continue;
    const remise = restaurer(actuelle, acte);
    await put('questions', remise);
    try { await ajouterAuJournal(entreeAnnulation(actuelle, remise, acte, { reglages, appareil: appareil() })); } catch (e) { console.warn('[MedRevise] journal : annulation non écrite', e); } // eslint-disable-line no-console
  }
}

/** texte du message après un lot */
export function texteLot(n, ignorees) {
  const base = n === 1 ? '1 carte passée dans les J' : `${n} cartes passées dans les J`;
  if (!ignorees) return base;
  return `${base} · ${ignorees} déjà dans les J, inchangée${ignorees > 1 ? 's' : ''}`;
}

/* MESSAGE « … · Annuler » (5 s), hors du cycle de vie de la carte (même principe que le toast « À apprendre ») */
let hote = null;
let minuteur = null;
export function messagePasserJ(t) {
  if (!hote) { const d = document.createElement('div'); d.className = 'pj-toast-hote'; document.body.appendChild(d); hote = createRoot(d); }
  clearTimeout(minuteur);
  const fermer = () => { clearTimeout(minuteur); hote.render(null); };
  if (!t) { fermer(); return; }
  hote.render(
    <div className={'sn-toast pj-toast' + (t.mobile ? ' mobile' : '')} role="status" data-toast="passer-j">
      <Icon name="calendar" size={14} />
      <span className="sn-toast-texte">{t.texte}</span>
      {t.annuler && <button type="button" className="sn-toast-action" data-act="annuler-passer-j" onClick={() => { fermer(); t.annuler(); }}>Annuler</button>}
    </div>,
  );
  minuteur = setTimeout(fermer, DUREE_MESSAGE_MS);
}

/** bouton-icône discret (vignette du menu, carte de la série) ; les clics ne remontent pas à la carte */
export function BoutonPasserJ({ onPasser, classe = 'ac-icone', taille = 15, disabled = false, raccourci = false }) {
  const stop = (e) => e.stopPropagation();
  const titre = 'Passer dans les J (J0 aujourd’hui · revient demain)' + (raccourci ? ' — touche J' : '');
  return (
    <button type="button" className={classe + ' pj-bt'} data-act="passer-j" title={titre} aria-label="Passer dans les J" disabled={disabled}
      onClick={(e) => { stop(e); onPasser(); }} onPointerDown={stop} onMouseDown={stop} onTouchStart={stop} onTouchEnd={stop}>
      <Icon name="calendar" size={taille} />
    </button>
  );
}
