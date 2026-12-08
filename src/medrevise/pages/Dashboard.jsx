/* ============================================================
   MedRevise — Dashboard : CTA série du jour (méthode des J),
   calendrier de la SEMAINE, import de fiche, streak.
   ============================================================ */
import { Chiffre, useEnSynchro } from '../components/Chiffre.jsx';
import { useMemo, useState } from 'react';
import { Icon } from '../../shared/Icon.jsx';
import { Card, EdTop, TodaySeriesCard, DestPicker, CourseDocField, detectDocKind, matiereMeta, OverdueBox, Modal, DateActionModal, ConfirmModal } from '../components/ui.jsx';
import { ImportJsonField, ImportPreviewCard, ImportDoneScreen } from '../components/ImportFlow.jsx';
import { Tex } from '../components/Tex.jsx';
import { weekData, dueToday, dueSchemasToday, todayPlan, overdueByFiche, isWeekend, dueByCoursOn, exosARevoirCetteSemaine, fmtDay, carnetV1Questions, carnetV2Questions, strugglingByFiche } from '../lib/planning.js';
import { isoDate, isDueBecauseStruggled } from '../lib/sm2.js';
import { createFicheFromQuestions, appendItemsToFiche, findMatchingFiche, doublonsRedatables } from '../lib/import.js';
import { putBlob, getOne, put } from '../lib/storage.js';
import { parsePastedJson } from '../lib/parsePastedJson.js';
import { emptyCounts } from '../lib/schema.js';
import { cleanTranscript } from '../documents/lib/transcript.js';
import { ImportAnatomieTheorie } from './ImportAnatomieTheorie.jsx';
import { ImportAnatomieVisuel } from './ImportAnatomieVisuel.jsx';
import { ImportRattrapage } from './ImportRattrapage.jsx';
import { SelecteurCalendrier, CalendrierEcole } from '../components/EmploiDuTemps.jsx';
import { useModeCalendrier } from '../lib/emploiDuTemps.js';
import { ARetranscrire } from '../transcription/ARetranscrire.jsx';

const TYPE_LABEL = { qcm: 'QCM', flashcard: 'flashcards', feynman: 'Feynman' };
const fmtShort = (iso) => { const d = new Date(iso + 'T00:00:00'); return `${d.getDate()} ${d.toLocaleDateString('fr-FR', { month: 'short' }).replace('.', '')}`; };

export function Dashboard({ ctx }) {
  const { db } = ctx;
  const [selDay, setSelDay] = useState(null);
  const [showCleaner, setShowCleaner] = useState(false);
  // (17/10) « Mes J · École » : même carte, même grille ; « Mes J » = le calendrier des J, inchangé
  const [modeCal, setModeCal] = useModeCalendrier();
  const due = dueToday(db);
  const dueSchemas = dueSchemasToday(db);
  const plan = todayPlan(db);

  return (
    <div className="screen scroll fadein">
      <div className="topbar">
        <div>
          <h1 className="serif">Bonjour 👋</h1>
          <div className="sub">Ton planning de révision selon la méthode des J.</div>
        </div>
        <div className="topbar-actions">
          <button className="btn ghost" onClick={() => setShowCleaner(true)}><Icon name="sparkle" size={14} /> Nettoyer un transcript</button>
          <EdTop theme={ctx.theme} onTheme={ctx.toggleTheme} onHub={ctx.goHub} />
        </div>
      </div>

      {showCleaner && (
        <Modal title="Nettoyer un transcript" onClose={() => setShowCleaner(false)}>
          <TranscriptCleanerBody />
        </Modal>
      )}

      <TodaySeriesCard plan={plan} onStart={ctx.startSession} />

      {/* grille unique (colonnes + gap partagés) : Calendrier (large) + Import à
         gauche, À rattraper + Série en cours (compactes) à droite — au lieu de
         deux grilles séparées qui ne garantissaient pas un alignement pixel-parfait. */}
      <div className="dash-grid">
        <div className="dash-grid-col">
          {modeCal === 'retranscrire' ? (
            <Card title="Cours à retranscrire" icon="mic" className="edt-carte"
              action={<span className="edt-tete"><SelecteurCalendrier mode={modeCal} onMode={setModeCal} /></span>}>
              <ARetranscrire ctx={ctx} />
            </Card>
          ) : modeCal === 'ecole' ? (
            <Card title="Emploi du temps — École" icon="calendar" className="edt-carte"
              action={<span className="edt-tete"><SelecteurCalendrier mode={modeCal} onMode={setModeCal} /></span>}>
              <CalendrierEcole ctx={ctx} />
            </Card>
          ) : (
          <Card title="Calendrier de la semaine — méthode des J" icon="calendar"
            action={<span className="edt-tete"><SelecteurCalendrier mode={modeCal} onMode={setModeCal} /><span className="pill accent" data-dash="dues"><Icon name="cards" size={13} /> <Chiffre>{due.length} carte{due.length > 1 ? 's' : ''}{dueSchemas.length > 0 ? ` + ${dueSchemas.length} schéma${dueSchemas.length > 1 ? 's' : ''}` : ''} aujourd'hui</Chiffre></span></span>}>
            <WeekCalendar ctx={ctx} onPick={setSelDay} />
            {/* légende = matières qui PEUVENT apparaître au calendrier : section active
               (ni archivée, ni en pause de la méthode des J), matière non archivée,
               au moins une fiche suivie. Les matières désactivées n'ont rien à y faire. */}
            <div className="jcal-legend" style={{ marginTop: 16, paddingTop: 14, borderTop: '1px solid var(--border-2)' }}>
              {matieresDuCalendrier(db).map((m) => { const mm = matiereMeta(m); return <span key={m.id}><i style={{ background: mm.tint }} /> {mm.label}</span>; })}
            </div>
          </Card>
          )}
          <ImportPanel ctx={ctx} />
        </div>

        {/* RETIRÉES DU TABLEAU DE BORD (30/09) — les fonctions restent dans l'app :
           « À rattraper » → Réviser (icône d'alerte sur la fiche, « Rattraper
           maintenant » / « Retirer du retard… » au clic droit, bouton « Rattraper (N) »
           en tête de l'arbre) ; « À revoir ce week-end » (exercices) → vue des
           exercices du dossier dans Réviser ; « Série en cours » → la série continue
           d'être comptée (stats), la carte n'est plus affichée. Composants conservés
           ci-dessous (RattrapageCard, ExosARevoirCard, StreakWidget) : les remettre,
           c'est une ligne chacun. */}
        <div className="dash-grid-col">
          <CarnetErreurCard ctx={ctx} />
          <CoursARevoirCard ctx={ctx} />
        </div>
      </div>

      {selDay && <DayPopup day={selDay} ctx={ctx} onClose={() => setSelDay(null)} />}
    </div>
  );
}

/** matières affichées dans la légende du calendrier : celles qui peuvent y figurer. */
function matieresDuCalendrier(db) {
  const sources = new Map((db.sources || []).map((s) => [s.id, s]));
  return (db.matieres || []).filter((m) => {
    const s = sources.get(m.sourceId);
    if (m.archive || !s || s.archive || s.rappelsJ === false) return false;
    return (db.fiches || []).some((f) => f.matiereId === m.id && !f.archive && f.rappelsJ !== false);
  });
}

/* ---------- boîte de rattrapage (plus affichée au Dashboard depuis le 30/09) ----------
   RETARDS UNIQUEMENT (overdueByFiche, réutilise OverdueBox en mode `bare` —
   aucune logique dupliquée). L'ancien carnet d'erreurs (missedQuestions/
   weakPoints) qui vivait ici a été entièrement retiré — le SEUL carnet
   d'erreurs de l'app est désormais le v2 (CarnetErreurCard ci-dessous,
   SCREENS.carnet). NE TOUCHE JAMAIS aux dates : "Rattraper" lance une
   session normale (ctx.startSession → advanceQuestion), qui fait sortir la
   carte de la boîte au prochain rendu (cursor avancé → plus overdue).
   Week-end (isWeekend, planning.js) : bordure/fond verts + titre dédié ; en
   semaine, même contenu, style neutre. */
function RattrapageCard({ ctx, overdue, startOverdueFiche }) {
  if (!overdue.length) return null;

  const weekend = isWeekend();
  const title = weekend ? 'Retards de la semaine à rattraper' : 'À rattraper';

  return (
    <Card title={title} icon="clock" className={weekend ? 'rattrapage-weekend' : ''}
      action={<span className="pill">{overdue.length} fiche{overdue.length > 1 ? 's' : ''}</span>}>
      <OverdueBox bare groups={overdue} onStartFiche={startOverdueFiche}
        onStartAll={(items) => ctx.startSession(items, 'Rattrapage')}
        onDismissFiche={ctx.dismissOverdue} />
    </Card>
  );
}

// aperçu carnet (Dashboard, liste compacte) : {{mots}} de cloze dépliés en
// texte normal (pas d'interactivité dans un simple aperçu) — même traitement
// que CarnetDashboard.jsx/MobileHome.jsx. Le résultat DOIT être rendu via
// <Tex> côté appelant pour le LaTeX ($...$) — cette fonction ne fait que le
// nettoyage cloze, elle ne rend rien seule.
const carnetPreviewText = (s, n) => {
  const cleaned = (s || '').replace(/\{\{([^{}]+)\}\}/g, '$1');
  return cleaned.length > n ? cleaned.slice(0, n).trim() + '…' : cleaned;
};

/* ---------- carnet d'erreurs v2 (Dashboard UNIQUEMENT) ----------
   Emplacement principal de la card de synthèse : compteurs + les 5 erreurs
   V1 les plus RÉCENTES (tri par carnetAt desc — simple intitulé, sans détail,
   juste pour voir d'un coup d'œil ce qui est en carnet) + entrée vers l'écran
   dédié (SCREENS.carnet). SEUL carnet d'erreurs de l'app désormais — l'ancien
   mécanisme (missed/weakPoints, qui vivait dans RattrapageCard ci-dessus) a
   été entièrement retiré. */
function CarnetErreurCard({ ctx }) {
  const { db } = ctx;
  const v1 = carnetV1Questions(db);
  const aRevoir = carnetV2Questions(db, 'a_revoir');
  if (!v1.length) return null;
  const recent = [...v1].sort((a, b) => (b.carnetAt || '').localeCompare(a.carnetAt || '')).slice(0, 5);
  return (
    <Card title="Carnet d'erreurs" icon="target" action={<span className="pill">{v1.length}</span>}>
      <div className="hint" style={{ fontSize: 12.5, marginBottom: 10 }}>
        {v1.length} flashcard{v1.length > 1 ? 's' : ''} en carnet · {aRevoir.length} flashcard{aRevoir.length > 1 ? 's' : ''} d'erreur à revoir
      </div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginBottom: 12 }}>
        {recent.map((v) => (
          <div key={v.id} style={{ display: 'flex', alignItems: 'center', gap: 9, padding: '7px 10px', borderRadius: 9, background: 'var(--bg-2)' }}>
            <span style={{ width: 3, height: 14, borderRadius: 2, background: 'var(--accent)', flex: '0 0 auto' }} />
            <span style={{ fontSize: 12.5, color: 'var(--text-2)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              <Tex>{carnetPreviewText(v.recto, 70)}</Tex>
            </span>
          </div>
        ))}
      </div>
      <button className="btn primary sm" style={{ width: '100%', justifyContent: 'center' }} onClick={() => ctx.go('carnet')}>
        <Icon name="ext" size={13} /> Ouvrir le carnet
      </button>
    </Card>
  );
}

/* ---------- erreurs fréquentes (Dashboard UNIQUEMENT) ----------
   TOUJOURS visible (contrairement à RattrapageCard/CarnetErreurCard/
   ExosARevoirCard qui se masquent quand vides) — affichage EN LECTURE
   SEULE, indépendant de la méthode des J/du carnet d'erreurs : classe les
   cours (fiches) par nombre de cartes qcm/flashcard dont la DERNIÈRE note
   est Difficile ou Ratée (strugglingByFiche, planning.js), peu importe si
   elles sont dues aujourd'hui. Top 8, style neutre (pas d'alerte — icône
   `refresh`, comme ARevoirBadge ci-dessus, même logique visuelle). Rangées
   en `div.row.spread` + séparateur `border-2` (MÊME patron que OverdueBox/
   RattrapageCard juste au-dessus, PAS un `<button>` : un bouton nu sans
   reset CSS complet affiche le contour par défaut du navigateur, d'où les
   barres blanches à corriger). Clic sur un cours → lance une session sur
   TOUTES ses cartes (qcm/flashcard), même patron que le bouton « Réviser »
   de la Bibliothèque (Bibliotheque.jsx, setFocusFiche + startSession) — ne
   modifie rien de la fiche elle-même, juste une navigation. */
function CoursARevoirCard({ ctx }) {
  const { db } = ctx;
  const groups = strugglingByFiche(db).slice(0, 8);
  const startFiche = (g) => {
    ctx.setFocusFiche(g.fiche.id);
    ctx.startSession(db.questions.filter((q) => q.ficheId === g.fiche.id && (q.type === 'qcm' || q.type === 'flashcard')), g.fiche.titre);
  };
  return (
    <Card title="Erreurs fréquentes" icon="refresh">
      {groups.length === 0 ? (
        <div className="hint" style={{ fontSize: 12.5 }}>Aucune erreur fréquente — aucune carte n'a sa dernière note Difficile ou Ratée.</div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column' }}>
          {groups.map((g, i) => {
            const meta = matiereMeta(g.matiere);
            return (
              <div className="row spread arevoir-row" key={g.fiche.id}
                style={{ gap: 8, padding: '8px 2px', borderTop: i ? '1px solid var(--border-2)' : 'none' }}
                onClick={() => startFiche(g)}>
                <div style={{ minWidth: 0, flex: '1 1 auto' }}>
                  <div style={{ fontSize: 12.5, fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{g.fiche.titre}</div>
                  <div className="hint" style={{ fontSize: 11 }}>{meta.label}</div>
                </div>
                <span className="pill">{g.count} erreur{g.count > 1 ? 's' : ''} fréquente{g.count > 1 ? 's' : ''}</span>
              </div>
            );
          })}
        </div>
      )}
    </Card>
  );
}

/* ---------- carte week-end « À revoir » (Dashboard UNIQUEMENT, isWeekend) ----------
   REMPLACE l'ancien récap "Exercices de la semaine" (qui listait les exos dont
   l'échéance J tombait dans la semaine) : la méthode des J des exercices a été
   retirée (chantier 4), cette notion de "dû" n'existe plus.

   Contenu : les exercices que J'AI marqués « à revoir » PENDANT LA SEMAINE
   COURANTE (planning.js exosARevoirCetteSemaine — statut dérivé de historique[],
   date de marquage = celle de la dernière tentative). Un exo marqué une semaine
   antérieure n'y figure pas : la carte est le bilan de CETTE semaine, pas une
   dette qui s'accumule.

   REFAIRE en mode NORMAL (pas le mode 'weekend' de l'ancienne card, qui
   n'écrivait rien) : c'est tout l'intérêt ici — refaire l'exo et le réussir
   met à jour son statut, donc le fait SORTIR de la carte. Une session qui
   n'enregistre rien ne pourrait jamais la vider.
   Concerne UNIQUEMENT les exercices — la théorie (retards qcm/flashcards) a sa
   propre boîte, RattrapageCard, inchangée. ---------- */
function ExosARevoirCard({ ctx }) {
  const { db } = ctx;
  const [open, setOpen] = useState({});
  if (!isWeekend()) return null;
  const groups = exosARevoirCetteSemaine(db);
  if (!groups.length) return null;

  const total = groups.reduce((s, g) => s + g.items.length, 0);
  const toggle = (id) => setOpen((o) => ({ ...o, [id]: !o[id] }));
  // un exo lancé seul : la série vaut cet exo, titre = son porteur (fiche ou
  // chapitre). Mode NORMAL — la tentative s'enregistre.
  const startOne = (e) => ctx.startExercice([e.q], e.contexte);

  return (
    <Card title="À revoir ce week-end" icon="refresh" className="rattrapage-weekend"
      action={<span className="pill warn">{total} exo{total > 1 ? 's' : ''}</span>}>
      <div className="hint" style={{ fontSize: 12, marginBottom: 10 }}>
        Les exercices que tu as marqués « à revoir » cette semaine. Réussis-en un et il sort de la liste.
      </div>

      <div style={{ display: 'flex', flexDirection: 'column' }}>
        {groups.map((g, i) => {
          const meta = matiereMeta(g.matiere);
          const id = g.matiere ? g.matiere.id : '?';
          const isOpen = !!open[id];
          return (
            <div key={id} style={{ borderTop: i ? '1px solid var(--border-2)' : 'none' }}>
              <div className="row spread arevoir-row" style={{ gap: 8, padding: '8px 2px', cursor: 'pointer' }}
                onClick={() => toggle(id)} role="button" aria-expanded={isOpen}>
                <div className="row" style={{ gap: 8, minWidth: 0, flex: '1 1 auto' }}>
                  <Icon name={isOpen ? 'chevD' : 'chevR'} size={14} style={{ color: 'var(--text-3)', flex: '0 0 auto' }} />
                  <span style={{ width: 8, height: 8, borderRadius: '50%', background: meta.tint, flex: '0 0 auto' }} />
                  <span style={{ fontSize: 12.5, fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{meta.label}</span>
                </div>
                <span className="pill warn" style={{ flex: '0 0 auto' }}>{g.items.length} à revoir</span>
              </div>

              {isOpen && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 6, padding: '2px 0 10px 22px' }}>
                  {g.items.map((e) => (
                    <div className="row spread" key={e.q.id} style={{ gap: 8, padding: '6px 10px', borderRadius: 9, background: 'var(--bg-2)' }}>
                      <div style={{ minWidth: 0, flex: '1 1 auto' }}>
                        <div style={{ fontSize: 12, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          <Tex>{carnetPreviewText(e.q.enonce, 60)}</Tex>
                        </div>
                        <div className="hint" style={{ fontSize: 10.5, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          {e.contexte}{e.chapitre ? ' · dossier' : ''} · marqué {fmtDay(e.marque)}
                        </div>
                      </div>
                      <button className="btn ghost sm" style={{ flex: '0 0 auto' }} onClick={() => startOne(e)}>Refaire</button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </Card>
  );
}

/* ---------- week calendar ---------- */
/** libellé du pied de case-jour (fiches/schémas ; les exercices ne sont plus
   au calendrier depuis le retrait de leur méthode des J) — extrait pour
   être réutilisé tel quel si besoin, et pour ne pas alourdir le JSX de la
   case avec la logique des séparateurs " · ". */
function dayFootLabel(day) {
  const parts = [];
  if (day.cardsTotal > 0) parts.push(day.isProjected ? `${day.cardsTotal} cours` : `${day.cardsTotal} carte${day.cardsTotal > 1 ? 's' : ''}`);
  if ((day.schemas || []).length > 0) parts.push(`${day.schemas.length} schéma${day.schemas.length > 1 ? 's' : ''}`);
  return parts.join(' · ');
}
/* ---- mention "à revoir" (calendrier + vue Réorganiser) : discrète,
   affichée quand AU MOINS UNE carte du groupe a sa dernière note Difficile
   ou Ratée (planning.js groupByFiche/ficheJ → sm2.js isDueBecauseStruggled).
   `count` = NOMBRE de cartes concernées, TOUJOURS affiché à côté de l'icône
   — jamais un triangle nu collé à "40 cartes" sans dire combien (Anomalie 2,
   audit 2026-08-04 : ça laissait croire que le lot ENTIER était raté).
   Style NEUTRE (audit 2026-08-05) : "à revoir" est une info normale du
   fonctionnement de la méthode des J, pas une alerte — icône `refresh`
   (ça revient) plutôt qu'un triangle d'alerte, couleur du thème (pas
   rouge/orange). `title` porte le décompte complet en toutes lettres. ---- */
function ARevoirBadge({ count }) {
  if (!count) return null;
  return (
    <span className="jr-arevoir" title={`${count} carte${count > 1 ? 's' : ''} due${count > 1 ? 's' : ''} à revoir — dernière note Difficile ou Ratée`}>
      <Icon name="refresh" size={10} />{count}
    </span>
  );
}
/* ---- "vrai J+N depuis le début" (voir sm2.js#trueDaysSinceJ0) : jours
   écoulés depuis le tout premier départ de la carte, PAS l'intervalle
   courant (déjà affiché par jLabel, ex. "J+7" = prochaine échéance dans 7
   jours). `null` → rien à afficher (carte créée avant ce champ ET jamais
   notée, aucun repère fiable). ---- */
function TrueJBadge({ days }) {
  if (days == null) return null;
  return <span className="jr-truej" title="Jours écoulés depuis le tout premier départ de cette carte (pas son prochain délai)">J0+{days}</span>;
}
function WeekCalendar({ ctx, onPick }) {
  const enSynchro = useEnSynchro(); // (28/10) calendrier calculé : attend la fin de la synchro
  const [wk, setWk] = useState(0);
  const { monday, days } = weekData(ctx.db, wk);
  const end = (() => { const d = new Date(monday + 'T00:00:00'); d.setDate(d.getDate() + 6); return d.toISOString().split('T')[0]; })();
  const rangeLabel = `${fmtShort(monday)} – ${fmtShort(end)}`;
  const weekLabel = wk === 0 ? 'Cette semaine' : wk === 1 ? 'Semaine prochaine' : wk === -1 ? 'Semaine dernière' : rangeLabel;

  return (
    <div>
      <div className="wcal-nav">
        <div className="weeknav">
          <button onClick={() => setWk((w) => w - 1)} title="Semaine précédente"><Icon name="chevL" size={18} /></button>
          <span className="wk">{weekLabel}</span>
          <button onClick={() => setWk((w) => w + 1)} title="Semaine suivante"><Icon name="chevR" size={18} /></button>
        </div>
        <span className="wcal-range" style={{ marginLeft: 4 }}><span>{rangeLabel}</span></span>
        {wk !== 0 && <button className="btn ghost sm" style={{ marginLeft: 'auto' }} onClick={() => setWk(0)}>Aujourd'hui</button>}
      </div>
      <div className="wcal-grid">
        {days.map((day, i) => {
          const cls = 'wcal-day' + (day.isToday ? ' today' : '') + (day.isPast ? ' past' : '');
          return (
            <button className={cls} key={i} disabled={day.total === 0 || enSynchro} onClick={() => day.total && !enSynchro && onPick(day)}>
              <div className="wcal-dhead">
                <span className="wcal-dow">{day.dow}</span>
                <span className="wcal-dnum">{day.dayNum}</span>
                {day.isToday && <span className="wcal-today-dot">Auj.</span>}
              </div>
              {enSynchro ? <div className="wcal-courses" data-cal-attente><div className="wcal-empty"><Chiffre /></div></div> : <>
              <div className="wcal-courses">
                {day.byFiche.length === 0 && (day.schemas || []).length === 0 && <div className="wcal-empty">{day.isPast ? '' : '—'}</div>}
                {day.byFiche.map((c) => {
                  const meta = matiereMeta(c.matiere);
                  return (
                    <div className="wcal-course" key={c.fiche.id + '-' + (c.jLabel || c.items.length)}>
                      <span className="wcc-bar" style={{ background: meta.tint }} />
                      <div className="wcc-text">
                        <div className="wcc-cat" style={{ color: meta.tint }}>{meta.label}</div>
                        <div className="wcc-title">
                          {c.fiche.titre}{' '}
                          {/* jour passé (audit 2026-08-05) : PAS de "J+N" — intervalDays est
                             prospectif, un jour déjà passé n'a pas d'échéance à afficher.
                             À la place, le compte RÉEL de cartes révisées ce jour-là. */}
                          {c.jLabel
                            ? <span className="wcc-j">{c.jLabel}</span>
                            : <span className="wcc-j">{c.items.length} carte{c.items.length > 1 ? 's' : ''}</span>}
                          <ARevoirBadge count={c.aRevoirCount} />
                        </div>
                      </div>
                    </div>
                  );
                })}
                {(day.schemas || []).map((s) => {
                  const meta = matiereMeta(s.matiere);
                  return (
                    <div className="wcal-course" key={s.fiche.id + '-' + (s.jLabel || 'past')}>
                      <span className="wcc-bar" style={{ background: meta.tint }} />
                      <div className="wcc-text">
                        <div className="wcc-cat" style={{ color: meta.tint }}><Icon name="image" size={10} /> {meta.label}</div>
                        <div className="wcc-title">
                          {s.fiche.titre} <span className="wcc-j">{s.jLabel ? `${s.jLabel} · schéma` : 'schéma'}</span>
                          <ARevoirBadge count={s.aRevoirCount} />
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
              {day.total > 0 && <div className="wcal-foot">{dayFootLabel(day)}</div>}
              </>}
            </button>
          );
        })}
      </div>
    </div>
  );
}

/* ---------- day detail popup ---------- */
/** libellé d'en-tête pour un jour non-aujourd'hui (today affiche juste la date,
   inchangé). Ne parle plus que de théorie : les exercices ont quitté le
   calendrier avec leur méthode des J (chantier 4). */
function dayHeaderLabel(day) {
  const theoryN = day.byFiche.length + (day.schemas || []).length;
  if (!day.isProjected) return `${day.total} carte${day.total > 1 ? 's' : ''}`;
  return `${theoryN || day.total} cours prévu${(theoryN || day.total) > 1 ? 's' : ''}`;
}
function DayPopup({ day, ctx, onClose }) {
  // aujourd'hui : regroupement RÉEL par matière+type (inchangé, actionnable).
  // jour futur (isProjected) : day.byFiche/day.schemas sont déjà des projections
  // { fiche, matiere, jLabel } — même forme que dans la case du calendrier.
  const groups = {};
  day.items.forEach((it) => {
    const f = ctx.db.fiches.find((x) => x.id === it.ficheId);
    const m = f && ctx.db.matieres.find((x) => x.id === f.matiereId);
    const key = (m ? m.id : '?') + '|' + it.type;
    if (!groups[key]) groups[key] = { matiere: m, type: it.type, items: [], fiches: new Set() };
    groups[key].items.push(it);
    if (f) groups[key].fiches.add(f.titre);
  });
  const lines = Object.values(groups).sort((a, b) => b.items.length - a.items.length);
  const dateLabel = new Date(day.date + 'T00:00:00').toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' });

  // rééquilibrage calendrier (étape 2/3) : recalculé depuis ctx.db (RÉEL, pas
  // day.byFiche qui pour un jour futur est une PROJECTION) — le jour source
  // dégonfle et disparaît de la liste dès qu'il n'a plus rien de dû, sans
  // fermer la popup, puisque ce recalcul suit ctx.db à chaque rendu.
  const [reorg, setReorg] = useState(false);
  const [moveTarget, setMoveTarget] = useState(null); // { type: 'source'|'fiche', id, nom, count }
  const coursGroups = reorg ? dueByCoursOn(ctx.db, day.date) : [];
  // Anomalie 2 (audit 2026-08-04) : le triangle "à revoir" collé sur un cours
  // entier ne dit pas LESQUELLES de ses cartes reviennent à cause d'un échec.
  // Regroupement dédié, PAR CARTE (pas par cours) : toutes les cartes dues ce
  // jour-là dont la dernière note est Difficile/Ratée, groupées par fiche
  // pour rester lisibles — lecture seule de `historique`, ne modifie rien.
  const revoirByFiche = reorg ? coursGroups
    .flatMap((cg) => cg.fiches)
    .map((g) => ({ fiche: g.fiche, matiere: g.matiere, items: g.items.filter(isDueBecauseStruggled) }))
    .filter((g) => g.items.length > 0) : [];
  const revoirTotal = revoirByFiche.reduce((s, g) => s + g.items.length, 0);
  const startMove = (target) => setMoveTarget(target);
  const confirmMove = async (toDate) => {
    if (!moveTarget) return;
    if (moveTarget.type === 'source') await ctx.moveSourceDay(moveTarget.id, day.date, toDate);
    else await ctx.moveFicheDay(moveTarget.id, day.date, toDate);
    setMoveTarget(null);
  };
  // « Sauter » : persiste `skippedOn = day.date` sur les cartes réellement
  // dues CE jour-là (ctx.skipDaySource/skipDayFiche, MedReviseApp.jsx) —
  // fonctionne pour N'IMPORTE QUEL jour affiché (day.date), pas seulement
  // aujourd'hui. Aucune écriture de progression (intervalDays/dueDate/
  // historique intacts) : la carte redevient due normalement le jour suivant.
  const [skipTarget, setSkipTarget] = useState(null); // { type, id, nom, count }
  const confirmSkip = async () => {
    if (!skipTarget) return;
    if (skipTarget.type === 'source') await ctx.skipDaySource(skipTarget.id, day.date);
    else await ctx.skipDayFiche(skipTarget.id, day.date);
    setSkipTarget(null);
  };

  return (
    <div className="day-pop-scrim" onClick={onClose}>
      <div className="day-pop" onClick={(e) => e.stopPropagation()}>
        <div className="day-pop-head">
          <div className="row spread">
            <div>
              <div className="kpi-label" style={{ marginBottom: 4 }}>{day.isToday ? "Aujourd'hui" : 'Le ' + dateLabel}</div>
              <div className="serif" style={{ fontSize: 22, textTransform: 'capitalize' }}>
                {day.isToday ? dateLabel : dayHeaderLabel(day)}
              </div>
            </div>
            <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
              <button className={reorg ? 'btn primary sm' : 'btn ghost sm'} onClick={() => setReorg((v) => !v)} title="Déplacer des cartes de ce jour vers un autre">
                <Icon name="sliders" size={13} /> Réorganiser
              </button>
              <button className="icon-btn sm" onClick={onClose}><Icon name="x" size={16} /></button>
            </div>
          </div>
        </div>
        <div className="day-pop-body">
          {reorg ? (
            <>
              {/* section dédiée "À revoir" (Anomalie 2, audit 2026-08-04) : les
                 cartes réellement ratées/difficiles, PAR CARTE, mises à part —
                 plus de triangle générique collé sur tout un cours. Lecture
                 seule (historique), pas d'action de masse ici : on VOIT
                 lesquelles reviennent à cause d'un échec, on agit ensuite via
                 les boutons Sauter/Déplacer habituels plus bas si besoin.
                 Style NEUTRE (audit 2026-08-05) : une info normale de la
                 méthode des J, pas une alerte — pas de rouge/orange, icône
                 `refresh` (couleur de la matière, comme toute autre carte). */}
              {revoirTotal > 0 && (
                <div className="day-pop-revoir">
                  <div className="day-pop-revoir-label">
                    <Icon name="refresh" size={11} /> À revoir — {revoirTotal} carte{revoirTotal > 1 ? 's' : ''} due{revoirTotal > 1 ? 's' : ''} aujourd'hui suite à une note Difficile ou Ratée
                  </div>
                  {revoirByFiche.map((g) => (
                    <div className="day-line" key={g.fiche.id}>
                      <div className="dl-ic" style={{ background: `color-mix(in srgb, ${matiereMeta(g.matiere).tint} 15%, transparent)`, color: matiereMeta(g.matiere).tint }}><Icon name="refresh" size={17} /></div>
                      <div className="dl-main">
                        <div className="dl-title">{g.fiche.titre} <span className="hint">· {matiereMeta(g.matiere).label}</span></div>
                        <div className="dl-sub">
                          <span>{g.items.length} carte{g.items.length > 1 ? 's' : ''} à revoir · {g.items.map((it) => it.theme || (it.type === 'qcm' ? 'QCM' : 'Flashcard')).join(', ')}</span>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
              {coursGroups.length === 0 ? (
              <div className="hint">Plus aucune carte dues ce jour-là (qcm/flashcards) — rien à déplacer.</div>
            ) : coursGroups.map((cg) => {
              const srcMeta = matiereMeta(null);
              return (
                <div key={cg.source ? cg.source.id : '?'} style={{ marginBottom: 14 }}>
                  <div className="row spread" style={{ marginBottom: 6 }}>
                    <div className="dl-title">
                      <span className="tsrc-ic" style={{ background: `color-mix(in srgb, ${(cg.source && cg.source.tint) || srcMeta.tint} 16%, transparent)`, color: (cg.source && cg.source.tint) || srcMeta.tint, marginRight: 6 }}>
                        <Icon name={(cg.source && cg.source.icon) || 'folder'} size={12} />
                      </span>
                      {cg.source ? cg.source.nom : 'Sans cours'} <span className="hint">· {cg.total} carte{cg.total > 1 ? 's' : ''}</span>
                    </div>
                    <div style={{ display: 'flex', gap: 6 }}>
                      <button className="btn ghost sm" onClick={() => setSkipTarget({ type: 'source', id: cg.source.id, nom: cg.source.nom, count: cg.total })} disabled={!cg.source}>
                        <Icon name="clock" size={12} /> Sauter ce jour
                      </button>
                      <button className="btn ghost sm" onClick={() => startMove({ type: 'source', id: cg.source.id, nom: cg.source.nom, count: cg.total })} disabled={!cg.source}>
                        <Icon name="arrowR" size={12} /> Déplacer le cours
                      </button>
                    </div>
                  </div>
                  {cg.fiches.map((g) => (
                    <div className="day-line" key={g.fiche.id}>
                      <div className="dl-ic" style={{ background: `color-mix(in srgb, ${matiereMeta(g.matiere).tint} 15%, transparent)`, color: matiereMeta(g.matiere).tint }}><Icon name="cards" size={17} /></div>
                      <div className="dl-main">
                        <div className="dl-title">
                          {g.fiche.titre} <span className="j-tag">{g.jLabel}</span>
                          <TrueJBadge days={g.jTrueDays} />
                        </div>
                        <div className="dl-sub">
                          <span>
                            {g.items.length} carte{g.items.length > 1 ? 's' : ''} · {matiereMeta(g.matiere).label}
                            {g.aRevoirCount > 0 && `, dont ${g.aRevoirCount} à revoir`}
                          </span>
                          <ARevoirBadge count={g.aRevoirCount} />
                        </div>
                      </div>
                      <div style={{ display: 'flex', gap: 6 }}>
                        <button className="btn ghost sm" onClick={() => setSkipTarget({ type: 'fiche', id: g.fiche.id, nom: g.fiche.titre, count: g.items.length })}>
                          <Icon name="clock" size={12} /> Sauter
                        </button>
                        <button className="btn ghost sm" onClick={() => startMove({ type: 'fiche', id: g.fiche.id, nom: g.fiche.titre, count: g.items.length })}>
                          <Icon name="arrowR" size={12} /> Déplacer
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              );
            })}
            </>
          ) : (
          <>
          {day.isProjected && (
            <div className="hint" style={{ marginBottom: 10 }}><Icon name="info" size={12} /> Projection à titre indicatif (méthode des J) — se recalcule selon tes révisions réelles.</div>
          )}
          {lines.map((g, i) => {
            const meta = matiereMeta(g.matiere);
            return (
              <div className="day-line" key={i}>
                <div className="dl-ic" style={{ background: `color-mix(in srgb, ${meta.tint} 15%, transparent)`, color: meta.tint }}>
                  <Icon name={g.type === 'flashcard' ? 'cards' : 'list'} size={17} />
                </div>
                <div className="dl-main">
                  <div className="dl-title">{g.items.length} {TYPE_LABEL[g.type]} · {meta.label}</div>
                  <div className="dl-sub"><span>{[...g.fiches].join(', ')}</span></div>
                </div>
              </div>
            );
          })}
          {(day.schemas || []).map((s) => {
            const meta = matiereMeta(s.matiere);
            return (
              <div className="day-line" key={s.fiche.id}>
                <div className="dl-ic" style={{ background: `color-mix(in srgb, ${meta.tint} 15%, transparent)`, color: meta.tint }}><Icon name="image" size={17} /></div>
                <div className="dl-main">
                  <div className="dl-title">Schéma · {meta.label}</div>
                  <div className="dl-sub"><span>{s.fiche.titre}{day.isProjected ? <> · <span className="j-tag">{s.jLabel}</span></> : null}</span></div>
                </div>
                {day.isToday && <button className="btn ghost sm" onClick={() => { onClose(); ctx.startAnatQuiz(s.fiche, { mode: 'total' }); }}><Icon name="play" size={13} /> Réviser</button>}
              </div>
            );
          })}
          </>
          )}
        </div>
        {!reorg && (
          <div className="day-pop-foot">
            <button className="btn" style={{ flex: 1 }} onClick={onClose}>Fermer</button>
            {day.isToday && day.items.length > 0 && (
              <button className="btn primary" style={{ flex: 1 }} onClick={() => { onClose(); ctx.startSession(day.items, 'Révision du jour'); }}>
                <Icon name="play" size={15} fill /> Réviser les cartes
              </button>
            )}
          </div>
        )}
      </div>
      {moveTarget && (
        <DateActionModal
          title={`Déplacer « ${moveTarget.nom} »`}
          label="Nouvelle date"
          confirmLabel="Déplacer"
          count={moveTarget.count}
          body={(date) => `${moveTarget.count} carte${moveTarget.count > 1 ? 's' : ''} ${moveTarget.count > 1 ? 'seront déplacées' : 'sera déplacée'} vers cette date. Intervalle, historique et progression restent inchangés — seule la date de réapparition change.`}
          onConfirm={confirmMove}
          onCancel={() => setMoveTarget(null)}
        />
      )}
      {skipTarget && (
        <ConfirmModal
          title={`Sauter ce jour — « ${skipTarget.nom} »`}
          body={`${skipTarget.count} carte${skipTarget.count > 1 ? 's' : ''} oubliée${skipTarget.count > 1 ? 's' : ''} pour ${day.isToday ? "aujourd'hui" : 'ce jour-là'} seulement — l'intervalle et la progression ne bougent pas, elles redeviendront dues normalement le jour suivant.`}
          confirmLabel="Sauter"
          onConfirm={confirmSkip}
          onCancel={() => setSkipTarget(null)}
        />
      )}
    </div>
  );
}

const TYPES_IMPORT = [
  { id: 'standard', icon: 'filePdf', nom: 'Fiche de cours', desc: 'QCM, flashcards, Feynman + ton PDF' },
  { id: 'anat', icon: 'bone', nom: 'Anatomie', desc: 'Théorie typée ou schéma annoté' },
  { id: 'rattrapage', icon: 'grad', nom: 'Rattrapage', desc: 'Théorie et pratique d’un même cours' },
];

/* ---------- import : destination → coller le JSON → aperçu → confirmer ----------
   Full JSON local (aucun appel réseau) : même flux que Rattrapage. */
function ImportPanel({ ctx }) {
  const { db } = ctx;
  const [mode, setMode] = useState('standard'); // standard | anat | rattrapage (l'import « Apprentissage » exos + PDF est supprimé le 11/10)
  const [anatSub, setAnatSub] = useState('theorie'); // theorie (existant, inchangé) | visuel (schéma annoté → anat_schema)
  const [state, setState] = useState('form'); // form | preview | done
  const sources = db.sources.filter((s) => !s.archive);
  const [srcId, setSrcId] = useState(() => (sources[0] || {}).id);
  const matieresFor = (sid) => db.matieres.filter((m) => m.sourceId === sid && !m.archive);
  const [matId, setMatId] = useState(() => (matieresFor((sources[0] || {}).id)[0] || {}).id || null);
  const [title, setTitle] = useState('');
  const [result, setResult] = useState(null);
  const [busy, setBusy] = useState(false);
  const [jsonText, setJsonText] = useState('');
  const [parseError, setParseError] = useState(null);
  const [parsed, setParsed] = useState(null); // { questions, synthese, counts }
  const [pasteDoc, setPasteDoc] = useState(null); // document du cours (optionnel, PDF OU HTML) rattaché à la fiche créée
  const [forceNew, setForceNew] = useState(false); // override : créer quand même une nouvelle fiche malgré le titre identique
  const [startDate, setStartDate] = useState(isoDate()); // date du palier J0 (méthode des J), modifiable à l'aperçu
  const [j0Doublons, setJ0Doublons] = useState(false); // appliquer le J0 aux doublons jamais révisés (opt-in)

  const reset = () => {
    setJ0Doublons(false);
    setState('form'); setTitle(''); setResult(null);
    setJsonText(''); setParseError(null); setParsed(null); setPasteDoc(null); setForceNew(false); setStartDate(isoDate());
  };

  const srcLabel = (db.sources.find((s) => s.id === srcId) || {}).nom || '—';
  const matLabel = (db.matieres.find((m) => m.id === matId) || {}).nom || '—';
  // fiche existante de même destination (même matière + même titre) — évite de
  // créer une fiche en double quand Théorie et Pratique d'un même cours sont
  // importées séparément (§2). Par défaut, on y ajoute plutôt que d'en créer une.
  const matchedFiche = useMemo(() => findMatchingFiche(db.fiches, { matiereId: matId, titre: title }), [db.fiches, matId, title]);
  const willAppend = !!matchedFiche && !forceNew;
  const destLabel = willAppend
    ? `${srcLabel} / ${matLabel} / ${matchedFiche.titre} (fiche existante)`
    : `${srcLabel} / ${matLabel} / ${title.trim() || 'Fiche importée'}`;
  const missing = [!srcId && 'un cours', !matId && 'une matière', !title.trim() && 'un titre'].filter(Boolean);
  // le JSON collé est OPTIONNEL depuis l'ajout de l'import "fiche HTML seule" :
  // il faut soit des questions collées, soit un document (PDF/HTML) à rattacher —
  // les deux vides n'ont rien à importer.
  const ready = missing.length === 0 && (!!jsonText.trim() || !!pasteDoc);
  const previewDuplicates = useMemo(() => {
    if (!willAppend || !parsed) return 0;
    const existingSrc = new Set(db.questions.filter((q) => q.ficheId === matchedFiche.id).map((q) => q.srcId).filter(Boolean));
    return parsed.items.filter((it) => it.id && existingSrc.has(it.id)).length;
  }, [willAppend, parsed, matchedFiche, db.questions]);

  const parseJson = () => {
    // pas de JSON collé → fiche (ou doc rattaché à une fiche existante) SANS
    // aucune question, cartes créées après coup dans l'app ("Voir le cours").
    if (!jsonText.trim()) {
      setParseError(null);
      setParsed({ items: [], meta: null, counts: emptyCounts(), synthese: '', errors: [] });
      setState('preview');
      return;
    }
    const res = parsePastedJson(jsonText);
    if (!res.ok) { setParseError(res.error); return; }
    if (res.items.length === 0) {
      setParseError('Aucun item valide trouvé — vérifie que tu as bien collé toute la réponse de Claude.');
      return;
    }
    setParseError(null); setParsed(res); setState('preview');
  };
  const confirmImport = async () => {
    if (!parsed || !matId) return;
    setBusy(true);
    let pdfId = null, pdfName = null, htmlId = null, htmlName = null, docRefuse = false;
    if (pasteDoc) {
      try {
        const blobId = await putBlob(pasteDoc);
        if (detectDocKind(pasteDoc) === 'html') { htmlId = blobId; htmlName = pasteDoc.name; }
        else { pdfId = blobId; pdfName = pasteDoc.name; }
      } catch (e) { /* ignore */ }
    }
    let res;
    if (willAppend) {
      // meta (ex. difficulte_chapitre) : même correctif que ImportRattrapage.jsx —
      // sans ce paramètre, un ajout à une fiche existante perdait silencieusement
      // le meta du paste (voir appendItemsToFiche, lib/import.js).
      const r = await appendItemsToFiche({ ficheId: matchedFiche.id, items: parsed.items, startDate, meta: parsed.meta, j0PourDoublons: j0Doublons });
      // (16/10, lib/fichiersCours.js) jamais un second document principal : un cours qui en a déjà un le garde
      const cible = ctx.db.fiches.find((x) => x.id === matchedFiche.id);
      const dejaPrincipal = !!(cible && (cible.pdfId || cible.htmlId || cible.docNotes));
      // fiche RELUE après l'ajout (appendItemsToFiche a pu écrire son meta : ctx.db est encore l'ancien)
      if (pdfId && !dejaPrincipal) { const fraiche = await getOne('fiches', matchedFiche.id); await put('fiches', { ...fraiche, pdfId, pdfName, pdfImporteLe: new Date().toISOString() }); }
      docRefuse = !!(pdfId || htmlId) && dejaPrincipal;
      res = { fiche: r.fiche, count: r.count, duplicates: r.duplicates, redatees: r.redatees || 0, appended: true, docRefuse };
    } else {
      const r = await createFicheFromQuestions({
        matiereId: matId, titre: title, items: parsed.items, synthese: parsed.synthese, meta: parsed.meta,
        pdfId, pdfName, htmlId, htmlName, startDate,
      });
      res = { fiche: r.fiche, count: r.count, duplicates: 0, appended: false };
    }
    await ctx.reload();
    setResult(res); setState('done'); setBusy(false);
  };

  return (
    /* CARTE D'IMPORT (refonte du 30/09) : quatre TUILES pour choisir le type
       d'import (au lieu d'un petit sélecteur perdu dans l'en-tête), puis pour le
       cas courant — une fiche standard — trois ÉTAPES numérotées (où la ranger,
       son titre, son contenu : cours + questions côte à côte) et un pied qui
       résume la destination à côté du bouton. Aucune logique d'import touchée. */
    <Card title="Importer une fiche" icon="upload" className="imp2">
      <div className="imp2-sous">Colle la réponse de Claude, joins ton cours : la fiche est prête à réviser.</div>
      <div className="imp2-types" role="tablist">
        {TYPES_IMPORT.map((t) => (
          <button key={t.id} type="button" role="tab" aria-selected={mode === t.id}
            className={'imp2-type' + (mode === t.id ? ' actif' : '')} onClick={() => setMode(t.id)}>
            <span className="imp2-type-ic"><Icon name={t.icon} size={17} /></span>
            <span className="imp2-type-txt"><span className="imp2-type-nom">{t.nom}</span><span className="imp2-type-desc">{t.desc}</span></span>
          </button>
        ))}
      </div>
      {mode === 'rattrapage' && <ImportRattrapage ctx={ctx} />}
      {mode === 'anat' && (
        <div className="fadein">
          <div className="imp-field">
            <label>Type de fiche anatomie</label>
            <div className="seg" style={{ transform: 'scale(.96)', transformOrigin: 'left center' }}>
              <button type="button" className={'seg-btn' + (anatSub === 'theorie' ? ' active' : '')} onClick={() => setAnatSub('theorie')}><Icon name="list" size={13} /> Théorie</button>
              <button type="button" className={'seg-btn' + (anatSub === 'visuel' ? ' active' : '')} onClick={() => setAnatSub('visuel')}><Icon name="image" size={13} /> Schéma</button>
            </div>
            <div className="hint" style={{ marginTop: 6 }}>
              {anatSub === 'theorie'
                ? 'Colle un texte descriptif typé → extraction locale des champs (origine, insertion…), sans IA.'
                : 'Schéma annoté (coches + zones) → quiz de schéma (plusieurs vues possibles).'}
            </div>
          </div>
          {anatSub === 'theorie'
            ? <ImportAnatomieTheorie ctx={ctx} />
            : <ImportAnatomieVisuel ctx={ctx} />}
        </div>
      )}

      {mode === 'standard' && state === 'form' && (
        <div className="fadein imp2-form">
          <ol className="imp2-etapes">
            <li className="imp2-etape">
              <span className="imp2-num">1</span>
              <div className="imp2-etape-corps">
                <div className="imp2-etape-titre">Où la ranger ?</div>
                <DestPicker ctx={ctx} srcId={srcId} setSrcId={setSrcId} matId={matId} setMatId={setMatId} />
              </div>
            </li>
            <li className="imp2-etape">
              <span className="imp2-num">2</span>
              <div className="imp2-etape-corps">
                <div className="imp2-etape-titre">Son titre</div>
                <input className="imp-title imp2-titre-champ" placeholder="ex : Système respiratoire — partie 3" value={title} onChange={(e) => setTitle(e.target.value)} />
                {/* fiche existante détectée (même matière + même titre) — évite de créer
                   une fiche en double (ex: Théorie puis Pratique du même cours). Par
                   défaut on ajoute à cette fiche ; override explicite possible. */}
                {matchedFiche && (
                  <div className="err-mini ok" style={{ marginTop: 10 }}>
                    <div className="em-ic"><Icon name="check" size={16} /></div>
                    <div className="em-body">
                      <div className="em-title">Fiche existante trouvée : « {matchedFiche.titre} »</div>
                      <div className="hint">
                        {forceNew
                          ? <>Une nouvelle fiche sera créée quand même, malgré le titre identique. <button type="button" className="linklike" onClick={() => setForceNew(false)}>Ajouter plutôt à la fiche existante</button></>
                          : <>Les items seront ajoutés à cette fiche (pas de nouvelle fiche créée). <button type="button" className="linklike" onClick={() => setForceNew(true)}>Créer quand même une nouvelle fiche</button></>}
                      </div>
                    </div>
                  </div>
                )}
              </div>
            </li>
            <li className="imp2-etape">
              <span className="imp2-num">3</span>
              <div className="imp2-etape-corps">
                <div className="imp2-etape-titre">Son contenu <span className="imp2-etape-aide">— le cours, les questions, ou les deux</span></div>
                <div className="imp2-contenu">
                  <CourseDocField file={pasteDoc} onFile={setPasteDoc} label="Le cours (PDF ou HTML)"
                    hint="Pour le lire, le surligner et « Voir le cours »." />
                  <ImportJsonField label="Les questions (réponse JSON de Claude)" placeholder="Colle ici la réponse JSON que Claude t'a donnée dans le chat."
                    value={jsonText} onChange={(v) => { setJsonText(v); setParseError(null); }} error={parseError} />
                </div>
              </div>
            </li>
          </ol>

          <div className="imp2-pied">
            <div className="imp2-resume">
              {missing.length > 0
                ? <span className="imp2-manque"><Icon name="info" size={13} /> Il manque : {missing.join(', ')}.</span>
                : !jsonText.trim() && !pasteDoc
                  ? <span className="imp2-manque"><Icon name="info" size={13} /> Ajoute le cours et/ou les questions.</span>
                  : <span className="imp2-dest"><Icon name="folder" size={13} /> {destLabel}</span>}
            </div>
            <button className="btn ghost" onClick={reset}>Effacer</button>
            <button className="btn primary" onClick={parseJson} disabled={!ready}><Icon name="check" size={15} /> {jsonText.trim() ? 'Importer les questions' : 'Créer la fiche'}</button>
          </div>
        </div>
      )}

      {mode === 'standard' && state === 'preview' && parsed && (
        <ImportPreviewCard counts={parsed.counts} errors={parsed.errors} destLabel={(willAppend ? 'ajout à — ' : 'nouvelle fiche — ') + destLabel}
          infoLines={[
            parsed.synthese && !willAppend && { text: 'Synthèse incluse ✓' },
            { text: pasteDoc ? <>{detectDocKind(pasteDoc) === 'html' ? 'Fiche HTML jointe' : 'PDF du cours joint'} : {pasteDoc.name} ✓</> : 'Aucun document du cours joint.' },
            willAppend && previewDuplicates > 0 && { text: `${previewDuplicates} doublon${previewDuplicates > 1 ? 's' : ''} ignoré${previewDuplicates > 1 ? 's' : ''} (déjà dans la fiche)`, icon: 'alert', accent: true },
          ]}
          startDate={startDate} onStartDateChange={setStartDate}
          redatables={willAppend && parsed ? doublonsRedatables(db.questions, matchedFiche.id, parsed.items, startDate).length : 0}
          j0Doublons={j0Doublons} onJ0Doublons={setJ0Doublons}
          onBack={() => setState('form')} onConfirm={confirmImport} busy={busy} />
      )}

      {mode === 'standard' && state === 'done' && result && (
        <ImportDoneScreen title={result.appended ? 'Items ajoutés !' : 'Fiche prête !'}
          message={result.count === 0
            ? <>✓ Fiche créée, sans question pour l’instant — ajoute des cartes depuis « Voir le cours ».</>
            : <>
              ✓ {result.count} question{result.count > 1 ? 's' : ''} {result.appended ? 'ajoutée' + (result.count > 1 ? 's' : '') : 'importée' + (result.count > 1 ? 's' : '')}
              {result.duplicates > 0 && ` · ${result.duplicates} doublon${result.duplicates > 1 ? 's' : ''} ignoré${result.duplicates > 1 ? 's' : ''}`}
              {result.docRefuse && <div className="fj-erreur" role="status" style={{ marginTop: 8 }}>Document non joint : ce cours a déjà un document principal. Pour le changer : ouvre le cours › Fichier › Fichiers du cours › Remplacer.</div>}
              {result.redatees > 0 && ` · ${result.redatees} carte${result.redatees > 1 ? 's' : ''} déjà présente${result.redatees > 1 ? 's' : ''} redatée${result.redatees > 1 ? 's' : ''} au J0`}.
            </>}
          onReset={reset} ctx={ctx} ficheId={result.fiche.id} />
      )}
    </Card>
  );
}

/* ---------- nettoyeur de transcript (presse-papier), ouvert en overlay ----------
   RÉUTILISE cleanTranscript (documents/lib/transcript.js), la même fonction
   que le mode "nouveau transcript" de la Bibliothèque — aucune duplication.
   Ici, aucun enregistrement : coller → nettoyer → copier, rien de plus. */
function TranscriptCleanerBody() {
  const [raw, setRaw] = useState('');
  const [cleaned, setCleaned] = useState(null); // null = pas encore nettoyé
  const [copied, setCopied] = useState(false);

  const clean = () => { setCleaned(cleanTranscript(raw).cleaned); setCopied(false); };
  const copy = async () => {
    if (!cleaned) return;
    try {
      await navigator.clipboard.writeText(cleaned);
      setCopied(true);
      setTimeout(() => setCopied(false), 2200);
    } catch (e) { /* ignore */ }
  };

  return (
    <>
      <div className="hint" style={{ marginBottom: 10 }}>
        Colle un transcript brut (horodatages, hésitations…) pour obtenir une version lisible — rien n'est enregistré, purement presse-papier.
      </div>
      <div className="imp-field">
        <label>Transcript brut (collé)</label>
        <textarea className="imp-title" style={{ minHeight: 140, resize: 'vertical', fontFamily: 'inherit', fontSize: 13 }}
          placeholder="Colle ici ton transcript brut…" value={raw} onChange={(e) => { setRaw(e.target.value); setCleaned(null); }} />
      </div>
      <div className="imp-actions" style={{ justifyContent: 'flex-start' }}>
        <button className="btn primary" disabled={!raw.trim()} onClick={clean}><Icon name="sparkle" size={14} /> Nettoyer</button>
      </div>
      {cleaned !== null && (
        <div className="fadein" style={{ marginTop: 14 }}>
          <div className="hint" style={{ fontWeight: 700, marginBottom: 4 }}>Résultat nettoyé</div>
          <pre className="rt-diff">{cleaned || "(le nettoyage n'a rien laissé — vérifie le texte collé)"}</pre>
          <div className="imp-actions" style={{ marginTop: 10, justifyContent: 'flex-start' }}>
            <button className="btn" onClick={copy} disabled={!cleaned}><Icon name={copied ? 'check' : 'copy'} size={14} /> {copied ? 'Copié !' : 'Copier le texte nettoyé'}</button>
          </div>
        </div>
      )}
    </>
  );
}

/* ---------- streak (jours réellement actifs uniquement) ---------- */
function StreakWidget({ stats }) {
  const s = stats || { streak: 0, best: 0, activityDays: [] };
  const DAYS = ['L', 'M', 'M', 'J', 'V', 'S', 'D'];
  const active = new Set(s.activityDays || []);
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const todayISO = isoDate(today);
  // Monday of the current week
  const monday = new Date(today); monday.setDate(today.getDate() - ((today.getDay() + 6) % 7));
  const weekDates = DAYS.map((_, i) => { const d = new Date(monday); d.setDate(monday.getDate() + i); return isoDate(d); });

  return (
    <Card title="Série en cours" icon="fire" action={<span className="pill amber"><Icon name="trophy" size={13} /> Record {s.best || 0}j</span>}>
      <div className="row" style={{ gap: 14, marginBottom: 16, alignItems: 'baseline' }}>
        <span className="serif" style={{ fontSize: 44, lineHeight: 1, color: 'var(--accent-2)' }}>{s.streak || 0}</span>
        <div>
          <div style={{ fontWeight: 700, fontSize: 15 }}>jours d'affilée</div>
          <div className="hint">Ne casse pas la chaîne !</div>
        </div>
      </div>
      <div className="streak-days">
        {DAYS.map((d, i) => {
          const iso = weekDates[i];
          const done = active.has(iso);
          const isToday = iso === todayISO;
          return (
            <div className="streak-day" key={i}>
              <div className={'streak-dot' + (done ? ' on' : '') + (isToday ? ' today' : '')}>
                {done ? <Icon name="fire" size={15} fill /> : ''}
              </div>
              <span className="sd-label">{d}</span>
            </div>
          );
        })}
      </div>
      <div className="hint" style={{ marginTop: 14, display: 'flex', alignItems: 'center', gap: 7 }}>
        <Icon name="info" size={14} /> Seuls tes vrais jours de révision comptent.
      </div>
    </Card>
  );
}
