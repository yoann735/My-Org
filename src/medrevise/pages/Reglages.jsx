/* ============================================================
   MedRevise — Réglages : gestion des cours (sources) + matières,
   rappels J, archivage ; profil ; méthode des J ; objectif ; reset.
   ============================================================ */
import { useRef, useState } from 'react';
import { Icon } from '../../shared/Icon.jsx';
import { CaseACocher } from '../components/CaseACocher.jsx';
import { Card, EdTop, Switch, matiereMeta, syncStatusLabel, SyncIndicator } from '../components/ui.jsx';
import { isClassicUI, setClassicUI } from '../../shared/uiMode.js';
import { ongletReviserOrdinateur, setOngletReviserOrdinateur } from '../lib/ongletReviser.js';
import { wipeAll } from '../lib/storage.js';
import { exportBackup, formatOctets } from '../lib/backupExport.js';
import { BoutonDiagnostic } from '../components/BoutonDiagnostic.jsx';
import { CarteCredits } from '../transcription/Credits.jsx';
import { EspaceAudio } from '../transcription/EspaceAudio.jsx';
import { CarteOcrReglages } from '../ocr/PanneauOcr.jsx';
import { reglagesFC } from '../lib/apprentissageFC.js';
import { ReglagesFSRS } from '../components/ReglagesFSRS.jsx';
import { ReglagesFileAttente } from '../components/ReglagesFileAttente.jsx';
import { SynchroJournal } from '../components/SynchroJournal.jsx';
import { CarteSauvegardes } from '../components/FiletSecurite.jsx';
import { LigneEtatSynchro } from '../components/EtatSynchro.jsx';
import { ExportFlashcards } from '../components/ExportFlashcards.jsx';
import { estExportable } from '../lib/exportFlashcards.js';
import { AllPromptsModal } from '../components/CoursePromptsMenu.jsx';
import { CarteArchives, CarteFichiersHorsModele } from '../components/Archives.jsx';
import { ReglagesCarnet } from '../components/SaisieCarnet.jsx';
import { ReglagesPreReponses } from '../components/ActionsCarte.jsx';
import { ReglagesEmploiDuTemps } from '../components/EmploiDuTemps.jsx';
import { validateBackup, currentCounts, importBackup, computeCloudDiff, applyCloudTombstones } from '../lib/backupImport.js';

export function Reglages({ ctx }) {
  const { db } = ctx;
  // « Exporter toutes mes données » — lecture seule intégrale (voir
  // lib/backupExport.js) : aucune écriture, aucun appel réseau, aucune synchro
  // déclenchée. `busy` empêche juste un double clic pendant la lecture.
  const [backup, setBackup] = useState({ busy: false, message: '' });
  const runExport = async (withBlobs) => {
    setBackup({ busy: true, message: 'Lecture des données…' });
    const res = await exportBackup({
      withBlobs,
      onProgress: (m) => setBackup({ busy: true, message: m }),
    });
    setBackup({ busy: false, message: res.message });
  };
  // « Restaurer une sauvegarde » (voir lib/backupImport.js). Machine d'état
  // volontairement explicite : choisir un fichier → comparer → remplacer →
  // examiner le diff cloud → (second geste) supprimer. Rien n'est irréversible
  // avant un clic dédié.
  // force le recalcul de l'indicateur de synchro apres un « Forcer la synchro »
  const [syncTick, setSyncTick] = useState(0);
  const fileRef = useRef(null);
  const [restore, setRestore] = useState({
    busy: false, erreur: '', message: '',
    data: null, pret: null, actuel: null, meta: null, octets: 0,
    fait: false, diff: null,
  });

  const onPickFile = async (e) => {
    const f = e.target.files && e.target.files[0];
    e.target.value = ''; // permet de resélectionner le même fichier après un essai
    if (!f) return;
    setRestore((r) => ({ ...r, busy: true, erreur: '', message: 'Lecture du fichier…', diff: null, fait: false }));
    try {
      const data = JSON.parse(await f.text());
      const v = validateBackup(data, f.size);
      if (!v.ok) { setRestore((r) => ({ ...r, busy: false, erreur: v.erreur, pret: null, data: null, message: '' })); return; }
      const actuel = await currentCounts();
      setRestore((r) => ({ ...r, busy: false, message: '', data, pret: v.compteurs, actuel, meta: v.meta, octets: f.size }));
    } catch (err) {
      setRestore((r) => ({ ...r, busy: false, pret: null, data: null, message: '', erreur: 'Fichier illisible : ' + String((err && err.message) || err) }));
    }
  };

  const runImport = async () => {
    setRestore((r) => ({ ...r, busy: true, message: 'Restauration…' }));
    const res = await importBackup(restore.data, { onProgress: (m) => setRestore((r) => ({ ...r, message: m })) });
    if (!res.ok) { setRestore((r) => ({ ...r, busy: false, message: res.message })); return; }
    await ctx.reload();
    setRestore((r) => ({ ...r, message: res.message + ' Calcul du diff cloud…' }));
    const diff = await computeCloudDiff(restore.data);
    setRestore((r) => ({
      ...r, busy: false, fait: true, pret: null, diff: diff.ok ? diff : null,
      message: res.message + (diff.ok ? '' : ' (diff cloud indisponible : hors ligne)'),
    }));
  };

  const runTombstones = async () => {
    if (!window.confirm(`Supprimer définitivement ${restore.diff.total} enregistrements au cloud ? Cette action se propage à TOUS tes appareils et ne peut pas être annulée.`)) return;
    setRestore((r) => ({ ...r, busy: true, message: 'Suppression au cloud…' }));
    const res = await applyCloudTombstones(restore.diff);
    setRestore((r) => ({ ...r, busy: false, diff: res.ok ? null : r.diff, message: res.message }));
  };

  const [renaming, setRenaming] = useState(null);
  const [draft, setDraft] = useState('');
  const [addCatFor, setAddCatFor] = useState(null);
  const [catDraft, setCatDraft] = useState('');
  const [showArch, setShowArch] = useState(false);
  // Lu une fois : la seule façon de le changer est l'interrupteur, qui recharge.
  const uiClassique = isClassicUI();
  const [reviserOrdi, setReviserOrdi] = useState(() => ongletReviserOrdinateur());

  const active = db.sources.filter((s) => !s.archive);
  const archived = db.sources.filter((s) => s.archive);
  const matsOf = (sid) => db.matieres.filter((m) => m.sourceId === sid && !m.archive);
  const archivedMatieres = db.matieres.filter((m) => m.archive);
  const archivedFiches = db.fiches.filter((f) => f.archive);
  const allMatieres = db.matieres.filter((m) => !m.archive);

  const commitRename = () => { if (renaming) ctx.renameSource(renaming, draft); setRenaming(null); };
  const commitCat = () => { if (catDraft.trim() && addCatFor) ctx.addMatiere(addCatFor, catDraft); setAddCatFor(null); setCatDraft(''); };
  const resetData = async () => {
    if (!window.confirm('Réinitialiser MedRevise (toutes les fiches, questions et statistiques) ?')) return;
    await wipeAll(); await ctx.reload();
  };
  const resetAllJ = async () => {
    if (!window.confirm("Réinitialiser les dates ? Efface toutes les échéances J (calendrier, dus, retards) de TOUTES les fiches — le contenu (flashcards, QCM, Feynman, historique) est conservé. Chaque fiche redevient « sans planning », en attente qu'on lui pose un nouveau J0.")) return;
    await ctx.resetAllJ();
  };

  const deleteSource = (s) => {
    if (!window.confirm(`Supprimer le cours « ${s.nom} » ? Il sera déplacé dans la corbeille (restaurable ici tant que la corbeille n'est pas vidée).`)) return;
    ctx.setSourceArchived(s.id, true);
  };
  const trashCount = archived.length + archivedMatieres.length + archivedFiches.length;
  const emptyTrash = () => {
    if (!window.confirm(`Vider la corbeille ? ${archived.length} cours, ${archivedMatieres.length} matière(s) et ${archivedFiches.length} fiche(s) seront supprimés DÉFINITIVEMENT, sur tous tes appareils. Cette action est IRRÉVERSIBLE.`)) return;
    ctx.emptyTrash();
  };
  const deleteSourceForever = (s) => {
    if (!window.confirm(`Supprimer définitivement le cours « ${s.nom} » et tout son contenu ? Action IRRÉVERSIBLE, sur tous tes appareils.`)) return;
    ctx.permanentlyDeleteSource(s.id);
  };
  const deleteMatiereForever = (m) => {
    if (!window.confirm(`Supprimer définitivement la matière « ${m.nom} » et ses fiches ? Action IRRÉVERSIBLE, sur tous tes appareils.`)) return;
    ctx.permanentlyDeleteMatiere(m.id);
  };
  const deleteFicheForever = (f) => {
    if (!window.confirm(`Supprimer définitivement la fiche « ${f.titre} » ? Action IRRÉVERSIBLE, sur tous tes appareils.`)) return;
    ctx.permanentlyDeleteFiche(f.id);
  };

  return (
    <div className="screen scroll fadein">
      <div className="topbar">
        <div><h1 className="serif">Réglages</h1><div className="sub">Préférences de ton espace de révision.</div></div>
        <EdTop theme={ctx.theme} onTheme={ctx.toggleTheme} onHub={ctx.goHub} />
      </div>

      {/* Cours */}
      <Card title="Cours" icon="grad"
        action={<button className="btn primary sm" onClick={() => ctx.addSource('Nouveau cours')}><Icon name="plus" size={14} stroke={2.6} /> Ajouter un cours</button>}
        style={{ maxWidth: 820, marginBottom: 16 }}>
        <div className="hint" style={{ marginBottom: 14 }}>Un cours regroupe des matières (Cours → Matière → Fiche). Mets un cours en pause pour le sortir du planning des J — il reste consultable en bibliothèque.</div>
        <div className="srcmgr">
          {active.map((s) => {
            const on = s.rappelsJ !== false;
            const cats = matsOf(s.id);
            return (
              <div className={'srcmgr-row' + (on ? '' : ' paused')} key={s.id}>
                <span className="srcmgr-ic" style={{ background: `color-mix(in srgb, ${s.tint || '#7C6FE0'} 16%, transparent)`, color: s.tint || '#7C6FE0' }}><Icon name={s.icon || 'folder'} size={18} /></span>
                <div className="srcmgr-main">
                  {renaming === s.id ? (
                    <input className="srcmgr-input" autoFocus defaultValue={s.nom} onFocus={(e) => e.target.select()}
                      onChange={(e) => setDraft(e.target.value)}
                      onKeyDown={(e) => { if (e.key === 'Enter') commitRename(); if (e.key === 'Escape') setRenaming(null); }} onBlur={commitRename} />
                  ) : (
                    <div className="srcmgr-name" onDoubleClick={() => { setDraft(s.nom); setRenaming(s.id); }}>
                      {s.nom}
                      <button className="srcmgr-edit" title="Renommer" onClick={() => { setDraft(s.nom); setRenaming(s.id); }}><Icon name="edit" size={13} /></button>
                    </div>
                  )}
                  <div className="srcmgr-cats">
                    {cats.map((c) => { const mm = matiereMeta(c); return <span className="cat-badge" key={c.id} style={{ height: 21, fontSize: 11, background: `color-mix(in srgb, ${mm.tint} 13%, transparent)`, color: mm.tint, borderColor: `color-mix(in srgb, ${mm.tint} 28%, transparent)` }}><span style={{ width: 7, height: 7, borderRadius: '50%', background: mm.tint }} /> {mm.label}</span>; })}
                    {addCatFor === s.id ? (
                      <input className="srcmgr-catinput" autoFocus placeholder="Nom de la matière" value={catDraft}
                        onChange={(e) => setCatDraft(e.target.value)}
                        onKeyDown={(e) => { if (e.key === 'Enter') commitCat(); if (e.key === 'Escape') { setAddCatFor(null); setCatDraft(''); } }} onBlur={commitCat} />
                    ) : (
                      <button className="srcmgr-addcat" onClick={() => { setCatDraft(''); setAddCatFor(s.id); }}><Icon name="plus" size={11} stroke={2.6} /> Matière</button>
                    )}
                  </div>
                </div>
                <div className="srcmgr-actions">
                  <div className="src-set-toggle"><span className={'src-set-state' + (on ? ' on' : '')}>{on ? 'Rappels J' : 'En pause'}</span><Switch on={on} onChange={(v) => ctx.setSourceRappels(s.id, v)} label={on ? `Rappels J actifs pour « ${s.nom} » — mettre en pause` : `« ${s.nom} » en pause — réactiver les rappels J`} /></div>
                  <button type="button" className="srcmgr-edit" title="Supprimer ce cours" onClick={() => deleteSource(s)}><Icon name="trash" size={14} /></button>
                </div>
              </div>
            );
          })}
        </div>
        {archived.length > 0 && (
          <div className="srcmgr-archived">
            <button className="srcmgr-archtoggle" onClick={() => setShowArch((v) => !v)}><Icon name={showArch ? 'chevD' : 'chevR'} size={14} /> {archived.length} cours archivé{archived.length > 1 ? 's' : ''}</button>
            {showArch && archived.map((s) => (
              <div className="srcmgr-archrow" key={s.id}>
                <span className="srcmgr-ic sm" style={{ background: `color-mix(in srgb, ${s.tint || '#7C6FE0'} 16%, transparent)`, color: s.tint || '#7C6FE0' }}><Icon name={s.icon || 'folder'} size={13} /></span>
                <span className="srcmgr-archname">{s.nom}</span>
                <button className="btn ghost sm" onClick={() => ctx.setSourceArchived(s.id, false)}><Icon name="refresh" size={13} /> Restaurer</button>
                <button className="btn ghost sm" style={{ color: 'var(--crit)' }} title="Supprimer définitivement" onClick={() => deleteSourceForever(s)}><Icon name="trash" size={13} /></button>
              </div>
            ))}
          </div>
        )}
      </Card>

      {/* Couleur par matière : alimente le calendrier (WeekCalendar/DayPopup) ET
         sa légende — matiereMeta (ui.jsx) lit m.couleur en priorité, avec un
         fallback distinct par matière tant que rien n'est choisi ici. */}
      {allMatieres.length > 0 && (
        <Card title="Couleurs par matière" icon="cards" style={{ maxWidth: 820, marginBottom: 16 }}>
          <div className="hint" style={{ marginBottom: 14 }}>Colore les fiches et exercices de chaque matière dans le calendrier. Sans choix ici, chaque matière garde une couleur par défaut distincte.</div>
          <div className="matcolor-list">
            {allMatieres.map((m) => {
              const src = db.sources.find((s) => s.id === m.sourceId);
              const tint = matiereMeta(m).tint;
              return (
                <div className="matcolor-row" key={m.id}>
                  <label className="matcolor-swatch" style={{ background: tint }}>
                    <input type="color" value={tint} onChange={(e) => ctx.setMatiereCouleur(m.id, e.target.value)} />
                  </label>
                  <div className="matcolor-name">{m.nom}{src && <span className="hint"> — {src.nom}</span>}</div>
                </div>
              );
            })}
          </div>
        </Card>
      )}

      {/* (17/10) emploi du temps HELHa : couleur fixe et matière reliée de chaque cours */}
      <Card title="Emploi du temps" icon="calendar" className="edt-carte-reglages" style={{ maxWidth: 820, marginBottom: 16 }}>
        <ReglagesEmploiDuTemps ctx={ctx} />
      </Card>

      {trashCount > 0 && (
        <div className="row" style={{ maxWidth: 820, marginBottom: 16, justifyContent: 'space-between', alignItems: 'center' }}>
          <div className="hint">{trashCount} élément{trashCount > 1 ? 's' : ''} dans la corbeille.</div>
          <button type="button" className="btn" style={{ color: 'var(--crit)' }} onClick={emptyTrash}><Icon name="trash" size={14} /> Vider la corbeille</button>
        </div>
      )}

      {/* Corbeille : matières supprimées depuis Réviser (clic droit), restaurables */}
      {archivedMatieres.length > 0 && (
        <Card title="Corbeille — matières supprimées" icon="trash" style={{ maxWidth: 820, marginBottom: 16 }}>
          <div className="hint" style={{ marginBottom: 12 }}>Matières supprimées depuis l'onglet Réviser (clic droit). Leurs fiches ont été déplacées dans « À classer » dans le même cours ; restaure la matière ici si besoin.</div>
          {archivedMatieres.map((m) => {
            const src = db.sources.find((s) => s.id === m.sourceId);
            return (
              <div className="srcmgr-archrow" key={m.id}>
                <span className="srcmgr-archname">{m.nom}{src && <span className="hint"> — {src.nom}</span>}</span>
                <button className="btn ghost sm" onClick={() => ctx.setMatiereArchived(m.id, false)}><Icon name="refresh" size={13} /> Restaurer</button>
                <button className="btn ghost sm" style={{ color: 'var(--crit)' }} title="Supprimer définitivement" onClick={() => deleteMatiereForever(m)}><Icon name="trash" size={13} /></button>
              </div>
            );
          })}
        </Card>
      )}

      {/* Corbeille : fiches supprimées depuis Réviser (clic droit), restaurables */}
      {archivedFiches.length > 0 && (
        <Card title="Corbeille — fiches supprimées" icon="trash" style={{ maxWidth: 820, marginBottom: 16 }}>
          <div className="hint" style={{ marginBottom: 12 }}>Fiches supprimées depuis l'onglet Réviser (clic droit).</div>
          {archivedFiches.map((f) => {
            const mat = db.matieres.find((m) => m.id === f.matiereId);
            return (
              <div className="srcmgr-archrow" key={f.id}>
                <span className="srcmgr-archname">{f.titre}{mat && <span className="hint"> — {matiereMeta(mat).label}</span>}</span>
                <button className="btn ghost sm" onClick={() => ctx.setFicheArchived(f.id, false)}><Icon name="refresh" size={13} /> Restaurer</button>
                <button className="btn ghost sm" style={{ color: 'var(--crit)' }} title="Supprimer définitivement" onClick={() => deleteFicheForever(f)}><Icon name="trash" size={13} /></button>
              </div>
            );
          })}
        </Card>
      )}

      <div className="settings-grid" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 16, maxWidth: 820 }}>
        {/* Bascule d'apparence — voir src/shared/uiMode.js pour ce qu'elle
            annule exactement et pourquoi elle recharge la page. Elle est ici
            plutôt que dans un réglage propre à MedRevise parce que la couche
            visuelle est GLOBALE : MealWeek et le hub la reçoivent aussi. */}
        <Card title="Apparence" icon="sliders">
          <div className="row spread" style={{ alignItems: 'center', gap: 12 }}>
            <div>
              <div style={{ fontWeight: 600 }}>Retrouver l'UI d'avant</div>
              <div className="hint">Rend l'ancienne interface à l'identique — couleurs, polices, rayons, animations. Les fonctionnalités et les gestes ne changent pas.</div>
            </div>
            <Switch on={uiClassique} onChange={setClassicUI} label="Interface classique" />
          </div>
          <div className="hint" style={{ marginTop: 12 }}>
            {uiClassique
              ? 'Interface d\'origine active. Coupe l\'interrupteur pour revenir à la direction actuelle.'
              : 'Direction actuelle active.'}
            {' '}S'applique aussi à MealWeek et au hub, et recharge la page.
          </div>
          {/* (26/10, docs/compte-rendu-nettoyage-v2.md §5) réglage de cet appareil (lib/ongletReviser.js) */}
          <div className="row spread" style={{ alignItems: 'center', gap: 12, marginTop: 16, paddingTop: 14, borderTop: '1px solid var(--border-2)' }} data-reglage="onglet-reviser">
            <div>
              <div style={{ fontWeight: 600 }}>Afficher l'onglet Réviser sur ordinateur</div>
              <div className="hint">Désactivé : l'onglet Réviser disparaît de la barre latérale de l'ordinateur. Il reste toujours sur téléphone et tablette.</div>
            </div>
            <Switch on={reviserOrdi} onChange={(v) => setReviserOrdi(setOngletReviserOrdinateur(v))} label="Afficher l'onglet Réviser sur ordinateur" />
          </div>
        </Card>
        <Card title="Profil" icon="settings">
          <div className="row" style={{ gap: 14 }}>
            <div className="avatar" style={{ width: 56, height: 56, fontSize: 20, borderRadius: 16 }}>MR</div>
            <div><div style={{ fontWeight: 600, fontSize: 16 }}>Mon espace</div><div className="hint">Révision médicale</div></div>
          </div>
        </Card>
        <Card title="Méthode des J" icon="calendar">
          <div className="row wrap" style={{ gap: 7 }}>
            <span className="j-tag">Facile ×2,5</span>
            <span className="j-tag">Difficile ×1,3</span>
            <span className="j-tag">Raté → 1 j</span>
            <span className="j-tag">Plafond J+90</span>
          </div>
          <div className="hint" style={{ marginTop: 10, marginBottom: 12 }}>Moteur adaptatif : chaque carte porte son propre intervalle (en jours), qui démarre à 1 et se multiplie à chaque révision. Un Raté le remet à 1 jour (reprise le jour même, puis due à J+1). Au-delà de 90 jours, l'intervalle est plafonné à J+90 pile ; après cette dernière révision, Facile/Difficile termine la carte, Raté relance un cycle complet.</div>
          <div className="hint" style={{ marginBottom: 12 }}>Flashcards (4 boutons) avec ce moteur : À revoir → Raté · Difficile → Difficile · Correct et Facile → Facile. Avec « Utiliser FSRS pour les dates » (carte FSRS), FSRS décide à la place.</div>
          <button type="button" className="btn" style={{ color: 'var(--crit)' }} onClick={resetAllJ}><Icon name="calendar" size={15} /> Réinitialiser les dates</button>
        </Card>
        {/* (15/11) Planification : mode file d'attente (components/ReglagesFileAttente.jsx) */}
        <ReglagesFileAttente ctx={ctx} />
        <Card title="Flashcards" icon="cards">
          <ReglagesFlashcards ctx={ctx} />
        </Card>
        {/* (16/10) puces « Type d'erreur » du carnet d'erreurs */}
        <Card title="Carnet d’erreurs" icon="edit">
          {/* (17/10) pré-réponses rapides (menu à un tap après une note en révision) */}
          <div className="cp-sous-titre">Pré-réponses rapides</div>
          <ReglagesPreReponses key={ctx.carnetPreReponses ? ctx.carnetPreReponses.updatedAt : 'defaut-pr'} ctx={ctx} />
          <div className="cp-sous-titre">Types d’erreur du formulaire</div>
          <ReglagesCarnet key={ctx.carnetPuces ? ctx.carnetPuces.updatedAt : 'defaut'} ctx={ctx} />
        </Card>
        {/* PROMPTS (11/10) : l'entrée « Prompts » de la barre latérale, déplacée telle quelle */}
        <Card title="Prompts" icon="layers">
          <div id="reglages-prompts" className="hint" style={{ marginBottom: 10 }}>Copier, voir ou modifier les prompts (théorie, exercices, exercices du dossier). Mêmes prompts que « Voir les prompts » dans un cours.</div>
          <AllPromptsModal ctx={ctx} inline />
        </Card>
        <ReglagesFSRS ctx={ctx} />
        <CarteSauvegardes ctx={ctx} />
        <Card title="Sauvegarde" icon="archive">
          <div className="hint" style={{ marginBottom: 12 }}>
            Enregistre TOUT ce que contient cet appareil dans un seul fichier JSON
            (cours, matières, dossiers, fiches, cartes, méthode des J, carnet
            d'erreurs, schémas, statistiques, prompts). Opération en lecture
            seule : rien n'est modifié, rien n'est envoyé au cloud, aucune
            synchro n'est déclenchée. À faire sur chaque appareil.
          </div>
          <div className="row wrap" style={{ gap: 8 }}>
            <button type="button" className="btn" disabled={backup.busy} onClick={() => runExport(false)}>
              <Icon name="archive" size={15} /> {backup.busy ? 'Export en cours…' : 'Exporter toutes mes données'}
            </button>
            <button type="button" className="btn" disabled={backup.busy} onClick={() => runExport(true)}>
              <Icon name="image" size={15} /> Avec les images et PDF
            </button>
          </div>
          {backup.message && <div className="hint" style={{ marginTop: 10 }}>{backup.message}</div>}
        </Card>
        {/* (26/10) export complet des flashcards : .zip ré-importable (components/ExportFlashcards.jsx) */}
        <CarteExportFlashcards ctx={ctx} />
        <Card title="Restaurer une sauvegarde" icon="upload">
          <div className="hint" style={{ marginBottom: 12 }}>
            Remet CET appareil dans l'état d'un fichier exporté, puis pousse cet état
            au cloud comme référence. Les images et PDF sont fusionnés, jamais
            supprimés. L'état actuel est sauvegardé avant toute écriture.
          </div>
          <input ref={fileRef} type="file" accept=".json,application/json" style={{ display: 'none' }} onChange={onPickFile} />
          <button type="button" className="btn" disabled={restore.busy} onClick={() => fileRef.current && fileRef.current.click()}>
            <Icon name="upload" size={15} /> {restore.busy ? 'Lecture…' : 'Choisir un fichier de sauvegarde…'}
          </button>

          {restore.erreur && <div className="hint" style={{ marginTop: 10, color: 'var(--crit)' }}>{restore.erreur}</div>}

          {restore.pret && !restore.fait && (
            <div style={{ marginTop: 14, borderTop: '1px solid var(--border)', paddingTop: 12 }}>
              <div style={{ fontWeight: 600, marginBottom: 8 }}>Remplacer les données de cet appareil ?</div>
              <div className="hint" style={{ marginBottom: 10 }}>
                Sauvegarde du {restore.meta.exporteLe ? new Date(restore.meta.exporteLe).toLocaleString('fr-FR') : '?'}
                {restore.meta.hote ? ` — ${restore.meta.hote}` : ''} · {formatOctets(restore.octets)}
              </div>
              <table style={{ width: '100%', fontSize: 13.5, borderCollapse: 'collapse', marginBottom: 12 }}>
                <thead><tr>
                  <th style={{ textAlign: 'left', padding: '4px 0', color: 'var(--text-2)', fontWeight: 500 }}>Store</th>
                  <th style={{ textAlign: 'right', padding: '4px 8px', color: 'var(--text-2)', fontWeight: 500 }}>Actuellement</th>
                  <th style={{ textAlign: 'right', padding: '4px 0', color: 'var(--text-2)', fontWeight: 500 }}>Le fichier</th>
                </tr></thead>
                <tbody>
                  {Object.keys(restore.pret).filter((k) => restore.pret[k] || restore.actuel[k]).map((k) => (
                    <tr key={k}>
                      <td style={{ padding: '3px 0' }}>{k}</td>
                      <td style={{ textAlign: 'right', padding: '3px 8px', fontVariantNumeric: 'tabular-nums' }}>{restore.actuel[k] ?? 0}</td>
                      <td style={{ textAlign: 'right', padding: '3px 0', fontVariantNumeric: 'tabular-nums',
                                   fontWeight: restore.pret[k] !== restore.actuel[k] ? 700 : 400,
                                   color: restore.pret[k] !== restore.actuel[k] ? 'var(--accent)' : 'inherit' }}>{restore.pret[k]}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <div className="row wrap" style={{ gap: 8 }}>
                <button type="button" className="btn" disabled={restore.busy} onClick={() => setRestore((r) => ({ ...r, pret: null, data: null }))}>Annuler</button>
                <button type="button" className="btn" style={{ color: 'var(--crit)' }} disabled={restore.busy} onClick={runImport}>
                  <Icon name="upload" size={15} /> Remplacer
                </button>
              </div>
            </div>
          )}

          {restore.message && <div className="hint" style={{ marginTop: 10 }}>{restore.message}</div>}

          {restore.diff && (
            <div style={{ marginTop: 14, borderTop: '1px solid var(--border)', paddingTop: 12 }}>
              <div style={{ fontWeight: 600, marginBottom: 6 }}>
                Suppressions au cloud — {restore.diff.total} enregistrement{restore.diff.total > 1 ? 's' : ''} à examiner
              </div>
              {restore.diff.total === 0 ? (
                <div className="hint">Le cloud ne contient rien qui soit absent de la sauvegarde. Aucune suppression nécessaire.</div>
              ) : (
                <>
                  <div className="hint" style={{ marginBottom: 8 }}>
                    Présents au cloud, absents du fichier. Tant que tu ne les supprimes pas, ils
                    redescendront sur cet appareil à la prochaine réconciliation.
                    <strong> La suppression est définitive et se propage à tous tes appareils.</strong>
                  </div>
                  <div className="row wrap" style={{ gap: 6, marginBottom: 8 }}>
                    {Object.entries(restore.diff.parStore).map(([k, n]) => <span key={k} className="j-tag">{k} : {n}</span>)}
                  </div>
                  <div style={{ maxHeight: 220, overflowY: 'auto', border: '1px solid var(--border)', borderRadius: 8, padding: 8, marginBottom: 10 }}>
                    {restore.diff.exemples.map((e) => (
                      <div key={e.store + e.id} style={{ fontSize: 12.5, padding: '3px 0', display: 'flex', gap: 8 }}>
                        <span style={{ color: 'var(--text-2)', minWidth: 92 }}>{e.store}</span>
                        <span style={{ flex: 1 }}>{e.apercu}</span>
                        <span style={{ color: 'var(--text-2)' }}>{String(e.modifie || '').slice(0, 10)}</span>
                      </div>
                    ))}
                    {restore.diff.total > restore.diff.exemples.length && (
                      <div className="hint" style={{ marginTop: 6 }}>… et {restore.diff.total - restore.diff.exemples.length} autres.</div>
                    )}
                  </div>
                  <button type="button" className="btn" style={{ color: 'var(--crit)' }} disabled={restore.busy} onClick={runTombstones}>
                    <Icon name="trash" size={15} /> Supprimer ces {restore.diff.total} enregistrements au cloud
                  </button>
                </>
              )}
            </div>
          )}
        </Card>
        <Card title="Données & confidentialité" icon="box">
          <div className="hint" style={{ marginBottom: 12 }}>100 % local : fiches, images et PDF sont stockés sur cet appareil (IndexedDB).</div>
          <button type="button" className="btn" style={{ color: 'var(--crit)' }} onClick={resetData}><Icon name="trash" size={15} /> Réinitialiser MedRevise</button>
        </Card>
        {/* Crédits de transcription : la MÊME carte que le panneau Transcript (v1.2) */}
        <div className="reglages-credits"><CarteCredits deplieeParDefaut /></div>
        <Card title="Audio des transcriptions" icon="mic"><EspaceAudio /></Card>
        <CarteOcrReglages />
        <Card title="Synchronisation" icon="refresh">
          {/* (07/11) l'état de synchro UNIQUE, le même que l'en-tête (lib/etatSynchro.js) ; « N en attente » se déplie.
              syncStatusLabel ne sert plus qu'à signaler le mode dégradé (fonction medrevise_push absente). */}
          <LigneEtatSynchro />
          {ctx.syncState?.degraded && <div className="hint" style={{ marginBottom: 12, color: 'var(--warn)' }}>{syncStatusLabel(ctx.syncState)}</div>}
          <button type="button" className="btn" disabled={ctx.syncState?.status === 'syncing'} onClick={async () => { await ctx.forceSync({ complet: true }); setSyncTick((t) => t + 1); }}>
            <Icon name="refresh" size={15} /> {ctx.syncState?.status === 'syncing' ? 'Synchronisation…' : 'Forcer la synchro'}
          </button>
          {/* Comparaison REELLE local <-> cloud, avec empreinte comparable entre
              appareils (voir lib/syncStatus.js). Recalculee apres chaque synchro
              forcee via syncTick. */}
          <SyncIndicator refreshKey={syncTick} />
          {/* étape 2 FSRS : journal des révisions (dernière synchro, en attente, Synchroniser maintenant) */}
          <SynchroJournal ctx={ctx} />
          {/* v1.2 : diagnostic lecture seule (cartes, séance en cours, empreinte, fuseau) */}
          <BoutonDiagnostic />
        </Card>
      </div>
      {/* ARCHIVES (11/10) : documents de l'ancienne « Prise de notes », en lecture */}
      <div style={{ marginTop: 16 }}><CarteFichiersHorsModele />
        <CarteArchives /></div>
    </div>
  );
}

/* flashcards : réglage d'affichage de la carte Muscle (synchronisé, storage.js setReglagesFC).
   Étape 2 FSRS : le critère du mode Apprentissage est retiré avec ce mode ; les réglages FSRS
   vivent dans leur propre carte (components/ReglagesFSRS.jsx). */
function ReglagesFlashcards({ ctx }) {
  const r = reglagesFC(ctx.reglagesFC);
  return (
    <div className="rfc">
      <CaseACocher texteAvant className="rfc-champ rfc-bascule" checked={r.muscleLigneParLigne} onChange={(v) => ctx.saveReglagesFC({ ...(ctx.reglagesFC || {}), muscleLigneParLigne: v })}>
        <span className="rfc-libelle">Carte Muscle : révéler ligne par ligne<span className="hint">au retournement, les 5 lignes sont masquées ; touche une ligne pour la voir, ou « Tout révéler »</span></span>
      </CaseACocher>
      <div className="hint">Séance du jour : toutes les cartes dues, une vue chacune, 4 boutons (À revoir · Difficile · Correct · Facile).</div>
    </div>
  );
}

/* (26/10) toutes les flashcards, en un .zip ré-importable par « Importer » du panneau Flashcards d'un cours */
function CarteExportFlashcards({ ctx }) {
  const [ouvert, setOuvert] = useState(false);
  const cartes = (ctx.db.questions || []).filter(estExportable);
  return (
    <Card title="Exporter les flashcards" icon="cards">
      <div className="hint" style={{ marginBottom: 12 }}>
        Toutes tes flashcards ({cartes.length}) dans un fichier .zip : leur contenu complet, leurs images, le tag
        « À apprendre », leur cours d'origine et leur progression (à part). Ré-importable tel quel dans n'importe quel
        cours (panneau Flashcards › Importer). Lecture seule : aucune carte n'est modifiée.
      </div>
      <button type="button" className="btn" data-act="exporter-toutes-fc" disabled={!cartes.length} onClick={() => setOuvert(true)}>
        <Icon name="archive" size={15} /> Exporter toutes les flashcards…
      </button>
      {ouvert && <ExportFlashcards ctx={ctx} cartes={cartes} libelle="toutes" titre="Exporter toutes les flashcards" onFermer={() => setOuvert(false)} />}
    </Card>
  );
}
