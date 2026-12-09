/* ============================================================
   MedRevise — « EXPORTER… » D'UNE MATIÈRE (03/12, docs/compte-rendu-export-matiere.md).
   Bibliothèque › « … » d'une matière › « Exporter… ». On choisit les cours (pastilles, « Tout sélectionner »,
   nombre de cartes par cours), les options (Flashcards ; Diapo : aucun / original / annoté / les deux), puis
   « Exporter » : progression, et le .zip (feuille de partage sur iPhone / iPad, sinon téléchargement).
   Le contenu est construit par pdf/exportMatierePdf.js (même archive que l'export des flashcards). Lecture seule.
   ============================================================ */
import { useMemo, useRef, useState } from 'react';
import { Icon } from '../../shared/Icon.jsx';
import { Modal, Switch } from './ui.jsx';
import { getAll, getBlob } from '../lib/storage.js';
import { deliverFile, formatOctets } from '../lib/backupExport.js';
import { estNotionDoc } from '../documents/lib/notionsDoc.js';
import { coursDeMatiere, cartesDuCours, OPTIONS_DIAPO } from '../lib/exportMatiere.js';
import '../../styles/import-flashcards.css';
import '../../styles/export-matiere.css';

const ETAPES = { images: 'Images des cartes', pdf: 'flashcards.pdf', diapo: 'Diapo', fiche: 'Fiche', cours: 'Cours prêt', archive: 'Archive' };

/* surlignages et annotations d'un cours, comme le lecteur les charge (lecture seule) */
async function lireAnnotations(ficheId) {
  const [hs, ans] = await Promise.all([getAll('highlights'), getAll('annotations')]);
  return {
    highlights: (hs || []).filter((h) => h.ficheId === ficheId && !estNotionDoc(h) && !h.convertieEnFlux),
    annotations: (ans || []).filter((a) => a.ficheId === ficheId && !a.convertieEnFlux),
  };
}

/* (09/12) les fiches de résumé d'un cours (store companion_pdf, même ordre que lib/ficheJumelle.js lireFiches :
   la première d'abord, puis par date d'import) — lu ici pour ne pas charger pdf.js avec cette fenêtre */
async function lireFiches(courseId) {
  const l = ((await getAll('companion_pdf')) || []).filter((r) => r && r.fileId && r.courseId === courseId);
  const premiere = 'cp:' + courseId;
  return l.sort((a, b) => (a.id === premiere ? -1 : b.id === premiere ? 1 : String(a.importeLe || '').localeCompare(String(b.importeLe || ''))));
}

export function ExportMatiere({ ctx, matiere, libelle, onFermer }) {
  const cours = useMemo(() => coursDeMatiere(ctx.db, matiere.id).map((f) => ({ f, n: cartesDuCours(ctx.db, f.id).length })), [ctx.db, matiere.id]);
  const [choisis, setChoisis] = useState(() => new Set());
  const [flashcards, setFlashcards] = useState(true);
  const [diapo, setDiapo] = useState('aucun');
  const [ficheOpt, setFicheOpt] = useState('aucun');
  const [progres, setProgres] = useState(null);
  const [fait, setFait] = useState(null);
  const enCours = useRef(false);
  const ctrl = useRef(null);

  const tous = cours.length > 0 && choisis.size === cours.length;
  const basculer = (id) => setChoisis((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const toutBasculer = () => setChoisis(tous ? new Set() : new Set(cours.map((c) => c.f.id)));
  const nbCartes = cours.filter((c) => choisis.has(c.f.id)).reduce((k, c) => k + c.n, 0);
  const possible = choisis.size > 0 && (flashcards || diapo !== 'aucun' || ficheOpt !== 'aucun');

  const exporter = async () => {
    if (enCours.current || !possible) return;
    enCours.current = true; setFait(null); setProgres({ pct: 0, etape: 'images' });
    ctrl.current = new AbortController();
    try {
      const { construireExportMatiere } = await import('../pdf/exportMatierePdf.js');
      const r = await construireExportMatiere({
        db: ctx.db, matiere: libelle, cours: cours.filter((c) => choisis.has(c.f.id)).map((c) => c.f),
        flashcards, optionDiapo: diapo, optionFiche: ficheOpt, lireFiches, lireBlob: getBlob, lireAnnotations, onProgres: setProgres, signal: ctrl.current.signal,
      });
      try { window.__dernierExportMatiere = r; } catch (e) { /* ignore */ }
      const remis = await deliverFile(r.blob, r.nom, 'application/zip');
      setFait({ ...r, remis });
    } catch (e) {
      setFait(e && e.name === 'ExportAnnule' ? { annule: true } : { erreur: (e && e.message) || String(e) });
    } finally { enCours.current = false; ctrl.current = null; setProgres(null); }
  };
  // re-remettre le fichier depuis un geste (iOS refuse la feuille de partage après un long calcul)
  const remettre = async () => { if (fait && fait.blob) { const remis = await deliverFile(fait.blob, fait.nom, 'application/zip'); setFait({ ...fait, remis }); } };

  const occupe = !!progres;
  return (
    <Modal title={`Exporter — ${libelle}`} onClose={() => { if (!enCours.current) onFermer(); }} width="min(620px, 96vw)">
      <div className="ifc exm" data-export-matiere="">
        <div className="hint">Un .zip avec un dossier par cours : flashcards.pdf, flashcards.md (texte exact), images/ et, en option, le diapo — prêt à donner à Claude pour une synthèse. Rien n’est modifié.</div>

        <div className="exm-tete">
          <span className="exm-titre">Cours <span className="hint tnum">{choisis.size} / {cours.length}</span></span>
          <button type="button" className="btn sm" data-act="tout" disabled={occupe || !cours.length} onClick={toutBasculer}
            title={tous ? 'Tout désélectionner' : 'Tout sélectionner'}>
            <Icon name={tous ? 'x' : 'check'} size={13} /> {tous ? 'Tout désélectionner' : 'Tout sélectionner'}
          </button>
        </div>
        {cours.length ? (
          <div className="exm-liste" role="group" aria-label="Cours à exporter">
            {cours.map(({ f, n }) => {
              const on = choisis.has(f.id);
              return (
                <button key={f.id} type="button" className={'exm-cours' + (on ? ' on' : '')} aria-pressed={on} disabled={occupe}
                  data-cours={f.id} onClick={() => basculer(f.id)} title={on ? `Retirer « ${f.titre} »` : `Ajouter « ${f.titre} »`}>
                  <span className="exm-coche" aria-hidden="true">{on && <Icon name="check" size={12} />}</span>
                  <span className="exm-nom">{f.titre || 'Sans titre'}</span>
                  <span className="exm-meta">
                    {f.pdfId && <span className="exm-diapo" title="Ce cours a un diapo (PDF)" aria-label="diapo"><Icon name="filePdf" size={12} /></span>}
                    <span className="exm-n tnum" title={`${n} flashcard${n > 1 ? 's' : ''}`} data-n={n}><Icon name="cards" size={12} /> {n}</span>
                  </span>
                </button>
              );
            })}
          </div>
        ) : <div className="hint">Cette matière n’a aucun cours.</div>}

        <div className="exm-options">
          <div className="exm-opt">
            <span className="exm-opt-lib"><Icon name="cards" size={14} /> Flashcards</span>
            <span data-opt="flashcards" data-on={flashcards ? '1' : '0'}><Switch on={flashcards} onChange={(v) => !occupe && setFlashcards(v)} label={flashcards ? 'Ne pas inclure les flashcards' : 'Inclure les flashcards'} /></span>
          </div>
          <div className="exm-opt">
            <span className="exm-opt-lib"><Icon name="filePdf" size={14} /> Diapo</span>
            <div className="seg" role="tablist" aria-label="Diapo">
              {OPTIONS_DIAPO.map((o) => (
                <button key={o.id} type="button" role="tab" aria-selected={diapo === o.id} className={'seg-btn' + (diapo === o.id ? ' active' : '')}
                  data-diapo={o.id} disabled={occupe} onClick={() => setDiapo(o.id)}
                  title={{ aucun: 'Pas de diapo', original: 'Le diapo tel qu’importé', annote: 'Le diapo avec tes annotations aplaties', deux: 'Original et annoté' }[o.id]}>{o.label}</button>
              ))}
            </div>
          </div>
          <div className="exm-opt">
            <span className="exm-opt-lib"><Icon name="filePdf" size={14} /> Fiche</span>
            <div className="seg" role="tablist" aria-label="Fiche">
              {OPTIONS_DIAPO.map((o) => (
                <button key={o.id} type="button" role="tab" aria-selected={ficheOpt === o.id} className={'seg-btn' + (ficheOpt === o.id ? ' active' : '')}
                  data-fiche={o.id} disabled={occupe} onClick={() => setFicheOpt(o.id)}
                  title={{ aucun: 'Pas de fiche', original: 'La fiche telle qu’importée, sans annotations', annote: 'La fiche avec tes annotations aplaties', deux: 'Original et annotée' }[o.id]}>{o.label}</button>
              ))}
            </div>
          </div>
        </div>

        {occupe && (
          <div className="efc-progres" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={progres.pct || 0} aria-label="Progression de l’export" data-progres={progres.pct || 0}>
            <div className="efc-progres-ligne">{progres.cours && progres.etape !== 'archive' ? `${progres.cours} — ` : ''}{ETAPES[progres.etape] || ''}{progres.total ? ` : ${progres.fait} / ${progres.total}` : ''}</div>
            <div className="efc-barre"><span style={{ width: Math.max(3, progres.pct || 0) + '%' }} /></div>
          </div>
        )}
        {fait && fait.blob && (
          <div className="ifc-fait exm-fait" role="status" data-fait={fait.bilan.length}>
            <Icon name="check" size={14} /> <span>{fait.remis === 'annule' ? 'Partage annulé' : fait.nom} <span className="hint">— {formatOctets(fait.octets)}</span></span>
            <button type="button" className="btn sm" data-act="remettre" onClick={remettre} title="Télécharger / partager à nouveau le .zip"><Icon name="upload" size={13} /> À nouveau</button>
          </div>
        )}
        {fait && fait.bilan && fait.bilan.some((b) => b.manquantes) && <div className="fj-erreur" role="alert">Des images sont introuvables sur cet appareil : elles ne sont pas dans l’archive (voir LISEZ-MOI.md).</div>}
        {fait && fait.bilan && fait.bilan.some((b) => b.diapo && b.diapo.erreur) && <div className="fj-erreur" role="alert">Un diapo n’a pas pu être exporté : {fait.bilan.filter((b) => b.diapo && b.diapo.erreur).map((b) => b.titre).join(', ')}.</div>}
        {fait && fait.bilan && fait.bilan.some((b) => b.fiche && b.fiche.erreur) && <div className="fj-erreur" role="alert">Une fiche n’a pas pu être exportée : {fait.bilan.filter((b) => b.fiche && b.fiche.erreur).map((b) => b.titre).join(', ')}.</div>}
        {fait && fait.annule && <div className="hint" role="status">Export annulé.</div>}
        {fait && fait.erreur && <div className="fj-erreur" role="alert">{fait.erreur}</div>}

        <div className="row spread" style={{ gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
          <span className="hint tnum">{choisis.size} cours · {flashcards ? `${nbCartes} carte${nbCartes > 1 ? 's' : ''}` : 'sans flashcards'}{diapo !== 'aucun' ? ` · diapo ${OPTIONS_DIAPO.find((o) => o.id === diapo).label.toLowerCase()}` : ''}{ficheOpt !== 'aucun' ? ` · fiche ${OPTIONS_DIAPO.find((o) => o.id === ficheOpt).label.toLowerCase()}` : ''}</span>
          <div className="row" style={{ gap: 8 }}>
            {occupe && <button type="button" className="btn sm" data-act="annuler" onClick={() => ctrl.current && ctrl.current.abort()} title="Arrêter l’export">Annuler</button>}
            <button type="button" className="btn primary" data-act="exporter-matiere" disabled={occupe || !possible} onClick={exporter} title="Construire et télécharger le .zip">
              <Icon name="archive" size={14} /> {occupe ? `Export… ${progres.pct || 0} %` : 'Exporter'}
            </button>
          </div>
        </div>
      </div>
    </Modal>
  );
}
