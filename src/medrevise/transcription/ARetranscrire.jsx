/* ============================================================
   MedRevise — Accueil › onglet « À retranscrire » (08/12/2026, docs/compte-rendu-retranscription.md).
   Toutes les sessions de CET appareil dont un passage n'a pas été transcrit (coupure réseau…) alors que l'audio est
   enregistré ici. « Tout retranscrire » les met dans la file (fileRetranscription.js) : elle tourne en arrière-plan,
   on peut quitter l'Accueil et utiliser l'app. + IndicateurRetranscription : la pastille de progression, partout.
   ============================================================ */
import { useEffect, useState } from 'react';
import { Icon } from '../../shared/Icon.jsx';
import { dureeLisible } from './exporter.js';
import { useFileRetranscription, ajouterALaFile, annulerFile, sessionsARetranscrire, reparerRetranscriptionsBrouillees, protegerSessionsAvecTrous } from './fileRetranscription.js';

const dateCourte = (iso) => { try { return new Date(iso).toLocaleDateString('fr-FR', { weekday: 'short', day: 'numeric', month: 'short' }) + ' · ' + new Date(iso).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' }); } catch (e) { return ''; } };

export function ARetranscrire({ ctx }) {
  const f = useFileRetranscription();
  const [liste, setListe] = useState(null);
  const [faitsVus, setFaitsVus] = useState([]); // sessions traitées pendant que l'onglet est ouvert : affichées « Fait »
  const [noms, setNoms] = useState({}); // sessionId → libellé (gardé quand la session sort de la liste)
  const nbFaits = f.faits.length;
  useEffect(() => {
    let vivant = true;
    sessionsARetranscrire().then((l) => { if (!vivant) return; setListe(l); setNoms((n) => { const m = { ...n }; l.forEach((x) => { m[x.session.id] = `${((ctx.db.fiches || []).find((y) => y.id === x.session.courseId) || {}).titre || 'Cours'} · ${dateCourte(x.session.startedAt)}`; }); return m; }); }, () => { if (vivant) setListe([]); });
    return () => { vivant = false; };
  }, [nbFaits, Object.keys(f.erreurs).length]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { setFaitsVus((v) => [...new Set([...v, ...f.faits])]); }, [nbFaits]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!liste) return <div className="hint">Recherche des cours à retranscrire…</div>;
  const titreDe = (id) => ((ctx.db.fiches || []).find((x) => x.id === id) || {}).titre || 'Cours supprimé';
  const actifs = new Set([...f.attente, f.enCours].filter(Boolean));
  const aLancer = liste.filter((x) => !actifs.has(x.session.id));
  const total = liste.reduce((k, x) => k + x.secondes, 0);
  const occupe = actifs.size > 0;
  const faitsIci = faitsVus.filter((id) => !liste.some((x) => x.session.id === id));

  return (
    <div className="artr" data-a-retranscrire={liste.length}>
      <div className="artr-tete">
        <span className="hint">
          {liste.length
            ? `${liste.length} cours · ${dureeLisible(total)} non transcrit${liste.length > 1 ? 's' : ''} — l’audio est sur cet appareil.`
            : 'Aucun cours à retranscrire sur cet appareil.'}
        </span>
        {occupe
          ? <button type="button" className="btn sm" data-act="annuler-file" onClick={annulerFile} title="Arrêter la file (les passages déjà faits sont gardés)">Annuler</button>
          : liste.length > 0 && (
            <button type="button" className="btn sm primary" data-act="tout-retranscrire" onClick={() => ajouterALaFile(aLancer.map((x) => x.session.id))}
              title="Retranscrire tous ces cours, l’un après l’autre, en arrière-plan : tu peux utiliser l’app pendant ce temps">
              <Icon name="mic" size={13} /> Tout retranscrire ({liste.length})
            </button>
          )}
      </div>
      {occupe && <div className="hint artr-info">Ça tourne en arrière-plan : tu peux quitter l’Accueil et faire autre chose dans l’app (ne recharge pas la page).</div>}
      <div className="artr-liste">
        {liste.map(({ session: s, secondes }) => {
          const enCours = f.enCours === s.id;
          const attente = f.attente.includes(s.id);
          const err = f.erreurs[s.id];
          const p = enCours && f.progres && f.progres.total ? Math.round((f.progres.fait / f.progres.total) * 100) : 0;
          return (
            <div key={s.id} className={'artr-ligne' + (enCours ? ' en-cours' : '')} data-session={s.id}>
              <div className="artr-nom">
                <span className="artr-titre">{titreDe(s.courseId)}</span>
                <span className="hint tnum">{dateCourte(s.startedAt)} · {dureeLisible(secondes)} à retranscrire</span>
                {enCours && <span className="artr-barre"><span style={{ width: Math.max(3, p) + '%' }} /></span>}
                {err && !enCours && !attente && <span className="artr-err">{err}</span>}
              </div>
              <span className="artr-etat tnum">
                {enCours ? `${p} %` : attente ? 'En attente' : (
                  <button type="button" className="btn sm" data-act="retranscrire-un"
                    onClick={() => ajouterALaFile([s.id])} title={`Retranscrire ce cours seulement`}><Icon name="mic" size={12} /> {err ? 'Réessayer' : 'Retranscrire'}</button>
                )}
              </span>
            </div>
          );
        })}
        {faitsIci.map((id) => (
          <div key={id} className="artr-ligne fait" data-fait={id}>
            <div className="artr-nom"><span className="artr-titre">{noms[id] || 'Cours'}</span><span className="hint">Retranscrit : le texte est rangé dans la session du cours.</span></div>
            <span className="artr-etat"><Icon name="check" size={13} /></span>
          </div>
        ))}
      </div>
    </div>
  );
}

/** pastille en bas à gauche, partout dans l'app, tant que la file tourne */
export function IndicateurRetranscription() {
  const f = useFileRetranscription();
  /* (11/12, docs/compte-rendu-arrets-silencieux.md) 8 s après l'ouverture de MedRevise : l'audio des sessions à trou est
     protégé, puis — une seule fois — les passages « aucune parole » de l'ancien décodage brouillé sont retranscrits */
  useEffect(() => {
    const t = setTimeout(() => {
      protegerSessionsAvecTrous().catch(() => {}).finally(() => reparerRetranscriptionsBrouillees().catch(() => {}));
    }, 8000);
    return () => clearTimeout(t);
  }, []);
  if (!f.enCours) return null;
  const p = f.progres && f.progres.total ? Math.round((f.progres.fait / f.progres.total) * 100) : 0;
  const reste = f.attente.length;
  return (
    <div className="artr-flottant" role="status" data-retranscription-globale="" title="Retranscription des cours en arrière-plan (Accueil › À retranscrire)">
      <span className="trx-point" />
      <span>Retranscription {p} %{reste ? ` · ${reste} en attente` : ''}</span>
      <button type="button" className="btn sm" onClick={annulerFile} title="Arrêter la file (les passages déjà faits sont gardés)">Annuler</button>
    </div>
  );
}
