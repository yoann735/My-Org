/* ============================================================
   MedRevise — TRANSCRIPTION EN DIRECT : interface.

   - BadgeTranscript : point rouge pulsant (v1.3 : sans chrono) sur le segment « Transcript » du
     panneau pendant une session (le bouton « Transcrire » a quitté la barre du
     PDF le 05/10 : il vit en tête du mode Transcript) ;
   - FeuilleDemarrage : source audio + mots-clés + « Démarrer », rien d'autre ;
   - TranscriptPanel : l'onglet « Transcript » du panneau de droite (même
     emplacement que « Notions ») — session en direct, sessions passées en
     lecture, reprise d'une session interrompue.

   Le moteur (engine.js) vit hors de React : démonter ce panneau (changer
   d'onglet, replier, mode focus, quitter le lecteur) n'arrête JAMAIS la session.
   ============================================================ */
import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useDejaVisible } from '../components/modeVisible.js';
import { Icon } from '../../shared/Icon.jsx';
import { IconeOutil } from '../pdf/IconesOutils.jsx';
import { CaseACocher } from '../components/CaseACocher.jsx';
import { ConfirmModal, ContextMenu, Modal } from '../components/ui.jsx';
import { useNiveauAudio, useTranscription, useChaine } from './useTranscription.js';
import {
  demarrer, arreter, pause, reprendreApresPause, ajouterNote, modifierNote, supprimerNote,
  changerMotsCles, changerTaille, effacerErreur, sessionActive, lireEtat, changerSource, renommerIntervenantDirect, reprendreCapture,
} from './engine.js';
import { PASTILLES } from './chaine.js';
import { listerMicros, choisirAutomatique, estVirtuel, sonderNiveau, memoriserMicroValide } from './audio.js';
import {
  decouperTermes, fusionnerTermes, compterMots, proposerTermesDetail, regexTermes, decouperSurlignage,
  MAX_MOTS, SEUIL_CONSEIL, integrerCandidats, selectionner, basculerTerme, toutCocher, toutDecocher,
  ajouterManuels, retirerManuel, termesEnvoyables,
} from './keyterms.js';
import {
  sessionsDuCours, lireSession, cloreSession, supprimerSession, lireMotsClesMemo, ecrireMotsCles, ecrireSession,
} from './sessions.js';
import {
  mmss, dureeLisible, lignesSession, texteSession, markdownSession, telecharger, nomFichier, copierTexte,
  avecIntervenants, nomIntervenant, intervenantsDe, passeFiltre, aDesReprises,
} from './exporter.js';
import { synchroTranscripts } from './synchro.js';
import { surPage, sessionAvecPages, useSessionReference, compterLignes, docDe, rafraichirSessionsPages } from './pages.js';
import { actualiserCredits, tarifEffectif, fmtUsd, SURCOUT_DIARISATION_H } from './credits.js';
import { CarteCredits } from './Credits.jsx';
import { LigneSuiviDiapos, FenetreRelier } from './diapos/SuiviDiapos.jsx';
import { aDesDiapos } from './diapos/repartition.js';
import { passagesDeSession } from './retranscription.js';
import { useFileRetranscription, ajouterALaFile, annulerFile } from './fileRetranscription.js';
import '../../styles/transcription.css';

const CLE_CHOIX = 'medrevise.transcription.source.choix'; // 'auto' | 'onglet' | deviceId (05/10)
const RAISONS = {
  bouclage: 'périphérique de bouclage détecté',
  dernier: 'dernière entrée utilisée avec du son',
  defaut: 'entrée par défaut du système',
  absent: 'débranchée',
};
const CLE_SOURCE = 'medrevise.transcription.source';
const CLE_TAILLE = 'medrevise.transcription.taille';
const TAILLES = [['s', 'A', 'Petit'], ['m', 'A', 'Moyen'], ['l', 'A', 'Grand']];
const lireLS = (k, d) => { try { return localStorage.getItem(k) || d; } catch (e) { return d; } };
const ecrireLS = (k, v) => { try { localStorage.setItem(k, v); } catch (e) { /* stockage bloqué */ } };

/* ============================================================
   BOUTON DE LA BARRE D'OUTILS
   ============================================================ */
/** Badge du segment « Transcript » du panneau : point rouge pulsant pendant une
 *  session de CE cours (gris fixe en pause). Rien sinon. */
export function BadgeTranscript({ courseId }) {
  const e = useTranscription();
  if (!(sessionActive() && e.courseId === courseId)) return null;
  /* v1.3 : point seul, sans chiffre — le chrono n'est affiché qu'une fois, dans la ligne
     « En direct » du mode Transcript. Rouge pulsant en direct, gris fixe en pause. */
  const pause = e.phase === 'paused';
  return <span className={'pm-live' + (pause ? ' pause' : '')} role="img" aria-label={pause ? 'Transcription en pause' : 'Transcription en cours'} title={pause ? 'Transcription en pause' : 'Transcription en cours'}><i /></span>;
}

/** BADGE D'UNE PAGE DU LECTEUR (20/10, transcription/pages.js) : « 12 lignes » en haut à droite de la page —
 *  lignes de la session de référence (en direct, sinon la plus récente avec des pages) dites sur cette page.
 *  Clic : le panneau Transcript s'ouvre sur cette session, filtré sur la page. Rien s'il n'y en a pas. */
export function BadgePageTranscript({ courseId, page, doc, onOuvrir }) {
  const { session, live } = useSessionReference(courseId);
  const n = compterLignes(session, page, doc);
  if (!n) return null;
  return (
    <button type="button" className={'pdfr-trx-badge' + (live ? ' direct' : '')} data-page={page}
      title={`${n} ligne${n > 1 ? 's' : ''} du transcript${live ? ' en direct' : ` du ${dateCourte(session.startedAt)}`} sur cette page — ouvrir le transcript filtré sur la page`}
      onPointerDown={(e) => e.stopPropagation()} onClick={(e) => { e.stopPropagation(); onOuvrir(session.id); }}>
      <Icon name="mic" size={11} /> {n}<span className="pdfr-ctl-texte">&nbsp;ligne{n > 1 ? 's' : ''}</span>
    </button>
  );
}

/** Nombre de lignes validées de la session en cours sur CE cours (null hors session). */
export function useLignesDirect(courseId) {
  const e = useTranscription();
  if (!(sessionActive() && e.courseId === courseId && e.session)) return null;
  return e.session.segments.filter((x) => x.status !== 'gap').length;
}

/** TABLETTE (07/10) : poignée du panneau replié — point rouge de session.
 *  09/10 (docs/compte-rendu-pdfreader-v2.md) : plus de compteur « +N » ; à côté du point, les
 *  3 derniers mots VALIDÉS (segments « final »), en gris discret, tronqués à ~24 caractères par
 *  la gauche, qui glissent quand de nouveaux mots arrivent. */
export const derniersMots = (segments, n = 3, max = 24) => {
  const fin = [...(segments || [])].reverse().find((x) => x.status === 'final' && x.text && x.text.trim());
  if (!fin) return '';
  const t = fin.text.trim().split(/\s+/).slice(-n).join(' ');
  return t.length > max ? '…' + t.slice(t.length - max + 1).replace(/^\S*\s/, '') : t;
};
export function ResumeReplie({ courseId }) {
  const e = useTranscription();
  const n = useLignesDirect(courseId);
  if (n == null) return null;
  const mots = derniersMots(e.session && e.session.segments);
  return (
    <span className="tab-resume" aria-live="off">
      <span className={'pm-live' + (e.phase === 'paused' ? ' pause' : '')} aria-hidden="true"><i /></span>
      {mots && <span className="tab-resume-mots" title="Derniers mots transcrits"><span key={mots}>{mots}</span></span>}
    </span>
  );
}

/* ============================================================
   FEUILLE DE DÉMARRAGE
   ============================================================ */
/* (29/10, docs/compte-rendu-transcription-marque-cours.md) `marquerDebut` = { page } : le lecteur propose de marquer
   le DÉBUT DU COURS sur la page affichée (case cochée par défaut) ; « Arrêter » marquera la fin. Absent (reprise,
   panneau hors lecteur) : la feuille est celle d'avant. `onDemarre({ marquerDebut })` dit ce qui a été choisi. */
export function FeuilleDemarrage({ courseId, pdfDoc, ocrPages = null, texteEnPlus = '', reprendre = null, sourceInitiale = null, marquerDebut = null, onClose, onDemarre }) {
  const [marquer, setMarquer] = useState(true);
  /* SOURCE (05/10) : 'auto' (défaut) | 'onglet' | deviceId — mémorisée par appareil.
     Reprise de l'ancien réglage (source + micro) au premier passage. */
  const [choix, setChoixBrut] = useState(() => {
    // (17/10) « Transcrire » depuis un cours Teams de l'emploi du temps : pré-rempli, sans
    // toucher au choix mémorisé tant que l'étudiant ne change rien lui-même
    if (sourceInitiale === 'onglet') return 'onglet';
    // (21/10) reprise : la source de la session (l'onglet, ou le micro — l'entrée choisie sur cet appareil)
    if (reprendre && reprendre.source === 'onglet') return 'onglet';
    const c = lireLS(CLE_CHOIX, null);
    if (reprendre && c === 'onglet') return 'auto';
    if (c) return c;
    return lireLS(CLE_SOURCE, 'micro') === 'onglet' ? 'onglet' : 'auto';
  });
  const setChoix = (c) => { setChoixBrut(c); ecrireLS(CLE_CHOIX, c); };
  const [micros, setMicros] = useState([]);
  const [guide, setGuide] = useState(false);
  const selectRef = useRef(null);
  const source = choix === 'onglet' ? 'onglet' : 'micro';
  const retenu = choix === 'onglet' ? null
    : choix === 'auto' ? choisirAutomatique(micros)
    : (micros.find((m) => m.deviceId === choix) || { deviceId: choix, label: 'Entrée débranchée', raison: 'absent' });
  const sonde = useSonde(source === 'micro' && micros.length ? retenu : null);
  /* MOTS-CLÉS (v1.1) : `memo` = { manuels, decoches, connus } mémorisé avec le cours ;
     en reprise, la liste vient de la session reprise (manuels) et n'est pas mémorisée. */
  const [memo, setMemo] = useState(reprendre ? { manuels: reprendre.keyterms || [], decoches: [], connus: [] } : null);
  const [candidats, setCandidats] = useState(null); // null = calcul en cours
  // (20/10 soir) explication du score de chaque terme proposé (« Pourquoi ? » au survol) et dernière session
  const [pourquoi, setPourquoi] = useState({});
  const [derniere, setDerniere] = useState(null);
  const [saisie, setSaisie] = useState('');
  const [refus, setRefus] = useState(null); // message bref (limite atteinte)
  const [demarrage, setDemarrage] = useState(false);
  const [erreur, setErreur] = useState(null);
  // DIARISATION (08/10) : option payante de Deepgram, OFF par défaut (jamais mémorisée)
  const [diarize, setDiarize] = useState(() => !!(reprendre && reprendre.diarize));

  useEffect(() => {
    let vivant = true;
    const memoP = reprendre ? Promise.resolve({ manuels: reprendre.keyterms || [], decoches: [], connus: [] }) : lireMotsClesMemo(courseId);
    const candP = reprendre ? Promise.resolve([]) : proposerTermesDetail(pdfDoc, { ocrPages, texteEnPlus }).catch(() => []);
    if (!reprendre) sessionsDuCours(courseId).then((l) => { if (vivant) setDerniere((l || []).find((x) => x.endedAt && (x.keyterms || []).length) || null); }).catch(() => {});
    Promise.all([memoP, candP]).then(([m, detail]) => {
      if (!vivant) return;
      const c = detail.map((x) => x.terme);
      setPourquoi(Object.fromEntries(detail.map((x) => [x.terme.toLocaleLowerCase('fr'), x.pourquoi])));
      setCandidats(c);
      setMemo(reprendre ? m : integrerCandidats(m, c)); // nouveaux proposés : cochés dans la limite
    });
    listerMicros({ demanderAutorisation: true }).then((l) => { if (vivant) setMicros(l.length ? l : [{ deviceId: 'default', label: 'Micro par défaut' }]); });
    const surChangement = () => listerMicros().then((l) => vivant && setMicros(l));
    navigator.mediaDevices && navigator.mediaDevices.addEventListener && navigator.mediaDevices.addEventListener('devicechange', surChangement);
    actualiserCredits(); // « avant démarrage » : valeur fraîche si la dernière a plus d'une minute
    return () => { vivant = false; navigator.mediaDevices && navigator.mediaDevices.removeEventListener && navigator.mediaDevices.removeEventListener('devicechange', surChangement); };
  }, [courseId, pdfDoc, reprendre, texteEnPlus]);

  const sel = useMemo(() => (memo ? selectionner(memo, candidats || []) : { lignes: [], envoyes: [], mots: 0, plein: false }), [memo, candidats]);

  // mémorisé avec le cours à chaque changement (pas en reprise)
  useEffect(() => {
    if (!memo || reprendre || candidats === null) return;
    ecrireMotsCles(courseId, { ...memo, terms: sel.envoyes }).catch(() => {});
  }, [memo, sel.envoyes, courseId, reprendre, candidats]);

  const signaler = (m) => { setRefus(m); setTimeout(() => setRefus(null), 3200); };
  const ajouterSaisie = () => {
    const n = decouperTermes(saisie);
    setSaisie('');
    if (!n.length || !memo) return memo;
    const { memo: m, refuses } = ajouterManuels(memo, candidats || [], n);
    setMemo(m);
    if (refuses.length) signaler(`Limite de ${MAX_MOTS} mots atteinte : « ${refuses.join(' », « ')} » non ajouté${refuses.length > 1 ? 's' : ''}. Décoche des termes pour faire de la place.`);
    return m;
  };
  const basculer = (l) => {
    if (l.manuel) { setMemo((m) => retirerManuel(m, l.terme)); return; }
    // hors limite (voulu mais sans place) : cliquer = vouloir le cocher → refusé, on le dit
    if (l.horsLimite) { signaler(`${MAX_MOTS}/${MAX_MOTS} — décoche un terme pour en ajouter un autre.`); return; }
    const m = basculerTerme(memo, candidats || [], l.terme);
    if (!m) { signaler(`${MAX_MOTS}/${MAX_MOTS} — décoche un terme pour en ajouter un autre.`); return; }
    setMemo(m);
  };

  const lancer = async () => {
    setDemarrage(true); setErreur(null);
    const deviceId = retenu ? retenu.deviceId : null;
    const avecSon = sonde.verdict === 'son';
    sonde.arreter(); // libère l'entrée avant que le moteur ne l'ouvre
    const m = saisie.trim() ? ajouterSaisie() : memo;
    const termes = m ? selectionner(m, candidats || []).envoyes : [];
    const ok = await demarrer({
      courseId, source, deviceId: source === 'micro' ? deviceId : null, keyterms: termes,
      fontSize: lireLS(CLE_TAILLE, 'm'), reprendre, diarize,
    });
    setDemarrage(false);
    if (ok) { if (source === 'micro' && avecSon) memoriserMicroValide(deviceId); onDemarre && onDemarre({ marquerDebut: !!(marquerDebut && !reprendre && marquer) }); onClose(); }
    else { setErreur(lireEtat().erreur); effacerErreur(); }
  };

  const manuels = sel.lignes.filter((l) => l.manuel);
  const proposes = sel.lignes.filter((l) => !l.manuel);
  const nbCoches = proposes.filter((l) => l.coche).length;

  return (
    <Modal title={reprendre ? 'Reprendre la transcription' : 'Transcrire le cours'} onClose={onClose} width="min(560px, 94vw)">
      <div className="trx-feuille">
        {guide ? <GuideAudio onFermer={() => setGuide(false)} /> : (
        <div className="trx-champ">
          <div className="trx-etiquette">Source audio</div>
          <select ref={selectRef} className="trx-select" value={choix} onChange={(e) => setChoix(e.target.value)} aria-label="Source audio">
            <option value="auto">Automatique{choix === 'auto' && retenu ? ` — ${retenu.label}` : ''}</option>
            <optgroup label="Entrées audio">
              {micros.map((m) => <option key={m.deviceId} value={m.deviceId}>{m.label}{estVirtuel(m.label) ? ' (bouclage)' : ''}</option>)}
              {choix !== 'auto' && choix !== 'onglet' && !micros.some((m) => m.deviceId === choix) && <option value={choix}>Entrée débranchée</option>}
            </optgroup>
            <optgroup label="Navigateur">
              <option value="onglet">Onglet Chrome (Teams, Zoom ou YouTube dans Chrome)</option>
            </optgroup>
          </select>
          {choix === 'auto' && retenu && (
            <div className="trx-retenue">
              <span>Retenue : <b>{retenu.label}</b> · {RAISONS[retenu.raison]}</span>
              <button type="button" className="trx-lien" onClick={() => selectRef.current && (selectRef.current.focus(), selectRef.current.showPicker && selectRef.current.showPicker())}>Changer</button>
            </div>
          )}
          {source === 'micro' ? (
            <div className="trx-sonde">
              <span className="trx-vu large" aria-label="Niveau du son"><i style={{ transform: `scaleX(${Math.max(0.02, Math.min(1, sonde.niveau * 6))})` }} /></span>
              <span className="trx-sonde-etat">{sonde.verdict === 'ecoute' ? 'Écoute… (3 s)' : sonde.verdict === 'son' ? 'Son détecté ✓' : sonde.verdict === 'muet' ? 'Aucun son' : sonde.verdict === 'erreur' ? 'Entrée inaccessible' : ''}</span>
            </div>
          ) : (
            <div className="hint trx-aide">Chrome va te demander quel onglet partager : choisis l’onglet du cours et laisse cochée « Partager aussi le son de l’onglet ».</div>
          )}
          {source === 'micro' && (sonde.verdict === 'muet' || sonde.verdict === 'erreur') && (
            <div className="trx-alerte-son">
              <div><Icon name="alert" size={13} /> {sonde.verdict === 'erreur' ? `Impossible d’écouter ${retenu ? retenu.label : 'cette entrée'} : ${sonde.message}` : <>Aucun son détecté sur <b>{retenu ? retenu.label : 'cette entrée'}</b>. Tu écoutes le cours en AirPods/casque ? Le micro ne peut pas entendre ce qui joue dans tes oreilles.</>}</div>
              <div className="row" style={{ gap: 6, marginTop: 8 }}>
                <button type="button" className="btn sm" onClick={() => setGuide(true)}><Icon name="info" size={12} /> Ouvrir le guide</button>
                <button type="button" className="btn sm" onClick={() => selectRef.current && (selectRef.current.focus(), selectRef.current.showPicker && selectRef.current.showPicker())}>Choisir une autre source</button>
              </div>
            </div>
          )}
          {source === 'micro' && sonde.verdict !== 'muet' && sonde.verdict !== 'erreur' && (
            <button type="button" className="trx-lien" style={{ alignSelf: 'flex-start' }} onClick={() => setGuide(true)}>Cours en AirPods, Teams ou Zoom ? Le guide</button>
          )}
        </div>
        )}

        {!guide && (<>
        <div className="trx-champ">
          <div className="trx-etiquette row spread">
            <span>Mots-clés du cours</span>
            <span className={'trx-compteur tnum' + (sel.mots >= MAX_MOTS ? ' alerte' : '')}>{sel.mots}/{MAX_MOTS}</span>
          </div>
          <textarea className="trx-saisie" rows={2} value={saisie} onChange={(e) => setSaisie(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); ajouterSaisie(); } }}
            placeholder={'Ajouter un terme : un par ligne ou séparés par des virgules (Entrée)\nex. canal de Havers, ostéoclaste'} />
          {sel.plein && <div className="trx-conseil plein"><Icon name="info" size={13} /> {MAX_MOTS}/{MAX_MOTS} — décoche pour en ajouter d’autres.</div>}
          {!sel.plein && sel.envoyes.length > SEUIL_CONSEIL && (
            <div className="trx-conseil"><Icon name="info" size={13} /> Deepgram conseille 20 à 50 termes bien choisis : au-delà, chaque terme pèse moins.</div>
          )}
          {refus && <div className="trx-conseil trop" role="status"><Icon name="alert" size={13} /> {refus}</div>}
          {manuels.length > 0 && (
            <div className="trx-puces">
              {manuels.map((l) => (
                <button key={l.terme} type="button" className={'trx-puce on' + (l.horsLimite ? ' limite' : '')} onClick={() => basculer(l)}
                  title={l.horsLimite ? 'Hors limite : ne sera pas envoyé' : 'Ajouté à la main — cliquer pour retirer'}>{l.terme} <Icon name="x" size={10} /></button>
              ))}
            </div>
          )}
          {candidats === null && (pdfDoc || texteEnPlus) && !reprendre && <div className="hint trx-aide">Lecture du PDF pour proposer des termes…</div>}
          {proposes.length > 0 && (
            <>
              <div className="trx-sous-etiquette row spread">
                <span>Proposés d’après le PDF · {nbCoches}/{proposes.length} cochés</span>
                <span className="row" style={{ gap: 4 }}>
                  {derniere && (<>
                    <button type="button" className="trx-lien" title={`Les ${derniere.keyterms.length} mots-clés envoyés lors de la session du ${dateCourte(derniere.startedAt)}`}
                      onClick={() => setMemo((m) => {
                        const garder = new Set(derniere.keyterms.map((t) => t.toLocaleLowerCase('fr')));
                        // ces termes en tête (cochés), les autres proposés décochés : la même liste qu'à la dernière session
                        return { manuels: [...derniere.keyterms], decoches: (candidats || []).filter((t) => !garder.has(t.toLocaleLowerCase('fr'))).map((t) => t.toLocaleLowerCase('fr')), connus: [...new Set([...(m.connus || []), ...(candidats || []).map((t) => t.toLocaleLowerCase('fr'))])] };
                      })}>Reprendre les mots-clés de la dernière session</button>
                    <span className="hint">·</span>
                  </>)}
                  <button type="button" className="trx-lien" onClick={() => setMemo((m) => toutCocher(m, candidats || []))}>Tout cocher</button>
                  <span className="hint">·</span>
                  <button type="button" className="trx-lien" onClick={() => setMemo((m) => toutDecocher(m, candidats || []))}>Tout décocher</button>
                </span>
              </div>
              <div className="trx-puces">
                {proposes.map((l) => (
                  <button key={l.terme} type="button" aria-pressed={l.coche}
                    className={'trx-puce' + (l.coche ? ' on' : '') + (!l.coche && sel.plein ? ' grise' : '')} onClick={() => basculer(l)}
                    title={`${pourquoi[l.terme.toLocaleLowerCase('fr')] ? `Pourquoi ? ${pourquoi[l.terme.toLocaleLowerCase('fr')]}\n` : ''}${l.coche ? 'Coché : envoyé à Deepgram — cliquer pour décocher' : 'Décoché — cliquer pour cocher'}`}>
                    <Icon name={l.coche ? 'check' : 'plus'} size={10} /> {l.terme}
                  </button>
                ))}
              </div>
            </>
          )}
          {candidats && candidats.length === 0 && pdfDoc && !reprendre && <div className="hint trx-aide">Pas de couche texte exploitable dans ce PDF : saisis les termes à la main.</div>}
        </div>

        <label className="trx-interrupteur" title={`Option payante de Deepgram (diarisation) : +${SURCOUT_DIARISATION_H.toFixed(2).replace('.', ',')} $/h, soit +0,0020 $/min (≈ +42 % sur le tarif Nova-3 de 0,29 $/h). Utile pour une visio Teams / Zoom à plusieurs voix.`}>
          <input type="checkbox" role="switch" checked={diarize} disabled={!!reprendre} onChange={(e) => setDiarize(e.target.checked)} />
          <span className="trx-interrupteur-piste" aria-hidden="true"><i /></span>
          <span className="trx-interrupteur-texte">
            <b>Distinguer les intervenants</b>
            <span className="hint">Prof, étudiants… chaque ligne porte sa voix — +{SURCOUT_DIARISATION_H.toFixed(2).replace('.', ',')} $/h (≈ +42 %)</span>
          </span>
        </label>
        </>)}
        {marquerDebut && !reprendre && (
          <CaseACocher haut className="trx-marquer-debut" checked={marquer} onChange={(v) => setMarquer(v)} inputProps={{ 'data-champ': 'marquer-debut' }}>
            <span><b>Marquer le début du cours sur la page {marquerDebut.page}</b>
              <span className="hint" style={{ display: 'block' }}>« Arrêter » marquera la fin sur la page où tu seras. Plus besoin de poser les tags à la main.</span></span>
          </CaseACocher>
        )}
        {erreur && <div className="trx-erreur"><Icon name="alert" size={14} /> {erreur}</div>}

        <div className="row" style={{ gap: 8, justifyContent: 'flex-end', marginTop: 6 }}>
          <button type="button" className="btn ghost sm" onClick={onClose}>Annuler</button>
          <button type="button" className="btn primary" onClick={lancer} disabled={demarrage || !memo}>
            {demarrage ? <span className="gen-spinner" style={{ width: 14, height: 14 }} /> : <Icon name="play" size={13} />} {reprendre ? 'Reprendre' : 'Démarrer'}
          </button>
        </div>
      </div>
    </Modal>
  );
}

/* SONDE AVANT DÉMARRAGE : écoute l'entrée retenue tant que la feuille est ouverte ;
   verdict après 3 s (« son » / « muet »). Relancée si l'entrée change. */
function useSonde(entree) {
  const [niveau, setNiveau] = useState(0);
  const [verdict, setVerdict] = useState(null); // null | ecoute | son | muet | erreur
  const [message, setMessage] = useState('');
  const sondeRef = useRef(null);
  const id = entree ? entree.deviceId : null;
  const label = entree ? entree.label : '';
  useEffect(() => {
    if (!id) { setVerdict(null); return undefined; }
    let vivant = true, max = 0, dernierAffichage = 0;
    setVerdict('ecoute'); setNiveau(0);
    sonderNiveau({ deviceId: id, label, onNiveau: (rms) => {
      if (!vivant) return;
      max = Math.max(max, rms);
      const now = Date.now();
      if (now - dernierAffichage > 80) { dernierAffichage = now; setNiveau(rms); }
    } }).then((s) => {
      if (!vivant) { s.arreter(); return; }
      sondeRef.current = s;
      setTimeout(() => { if (vivant) setVerdict((v) => (v === 'ecoute' ? (max > 0.006 ? 'son' : 'muet') : v)); }, 3000);
    }).catch((e) => { if (vivant) { setVerdict('erreur'); setMessage((e && e.message) || 'accès refusé'); } });
    return () => { vivant = false; if (sondeRef.current) { sondeRef.current.arreter(); sondeRef.current = null; } };
  }, [id, label]);
  // une entrée muette qui se met à capter du son (casque retiré…) repasse au vert
  useEffect(() => { if (verdict === 'muet' && niveau > 0.006) setVerdict('son'); }, [niveau, verdict]);
  return { niveau, verdict, message, arreter: () => { if (sondeRef.current) { sondeRef.current.arreter(); sondeRef.current = null; } } };
}

/* GUIDE (petite feuille dans la feuille) : 3 façons de faire entendre le cours. */
function GuideAudio({ onFermer }) {
  return (
    <div className="trx-guide">
      <button type="button" className="trx-lien" onClick={onFermer}><Icon name="chevL" size={11} /> Retour</button>
      <div className="trx-guide-titre">Faire entendre le cours à MedRevise</div>
      <ol className="trx-guide-liste">
        <li>
          <b>Teams ou Zoom dans Chrome</b> — le plus simple. Ouvre la réunion dans un onglet Chrome
          (pas l’application), puis choisis la source <b>« Onglet Chrome »</b> et coche « Partager
          aussi le son de l’onglet ». Tu peux garder tes AirPods.
        </li>
        <li>
          <b>Haut-parleurs + micro du Mac</b> — retire le casque, laisse le son sortir des
          haut-parleurs : le micro du Mac l’entend. Source : <b>Automatique</b> ou « Micro MacBook ».
        </li>
        <li>
          <b>BlackHole</b> — pour l’application Teams/Zoom avec AirPods :
          <ol>
            <li>installe BlackHole 2ch (gratuit, existential.audio) ;</li>
            <li>ouvre <i>Configuration audio et MIDI</i> › « + » › <i>Créer un périphérique à sorties multiples</i>, coche tes AirPods <b>et</b> BlackHole ;</li>
            <li>dans Teams/Zoom, choisis ce périphérique multi-sortie comme <b>haut-parleur</b> ;</li>
            <li>MedRevise détecte BlackHole tout seul en source <b>Automatique</b>.</li>
          </ol>
        </li>
      </ol>
    </div>
  );
}

/* ============================================================
   LIGNES DU TRANSCRIPT
   ============================================================ */
/* couleur d'un intervenant : 6 teintes qui tournent, lisibles en clair comme en sombre */
const TEINTES_INTERVENANTS = [262, 199, 152, 32, 338, 88];
export const couleurIntervenant = (n) => `hsl(${TEINTES_INTERVENANTS[Number(n) % TEINTES_INTERVENANTS.length]} 70% 58%)`;
function PastilleIntervenant({ n, nom, onRenommer }) {
  return (
    <button type="button" className="trx-qui" style={{ '--qui': couleurIntervenant(n) }} title={`${nom} — taper pour renommer`}
      onClick={onRenommer ? (e) => { const r = e.currentTarget.getBoundingClientRect(); onRenommer(n, r); } : undefined}>
      <i aria-hidden="true" /><span>{nom}</span>
    </button>
  );
}

/* NUMÉRO DE PAGE d'une ligne (20/10) : « p. 14 », cliquable — le lecteur défile jusqu'à cette page
   (celle de la fiche jumelle si la ligne a été dite sur la fiche). Absent sur une session d'avant. */
function NumeroPage({ l, onPage }) {
  if (!Number.isFinite(l.page) || !onPage) return null;
  const fiche = docDe(l) === 'fiche';
  return (
    <button type="button" className="trx-page tnum" onClick={(e) => { e.stopPropagation(); onPage(l); }}
      title={`Aller à la page ${l.page}${fiche ? ' de la fiche' : ''} du cours`}>{fiche ? 'fiche ' : ''}p. {l.page}</button>
  );
}
const Ligne = memo(function Ligne({ l, rx, onNote, onSupprNote, focusNoteId, lecture, nom, onRenommer, onPage }) {
  if (l.note) return <LigneNote l={l} onNote={onNote} onSuppr={onSupprNote} focus={focusNoteId === l.id} lecture={lecture} onPage={onPage} />;
  if (l.reprise) return <div className="trx-reprise-marque" data-id={l.id} title={`Enregistrement repris à ${mmss(l.t0)} du cours`}>— {l.text} —</div>;
  if (l.status === 'gap') return <div className="trx-coupure" data-id={l.id}><span>{mmss(l.t0)} · {l.text}</span></div>;
  const morceaux = decouperSurlignage(l.text, rx);
  return (
    <div className={'trx-ligne ' + l.status} data-id={l.id}>
      <span className="trx-t-col"><span className="trx-t tnum" aria-hidden="true">{mmss(l.t0)}</span><NumeroPage l={l} onPage={onPage} /></span>
      <span className="trx-texte">
        {nom && l.speaker != null && <PastilleIntervenant n={l.speaker} nom={nom} onRenommer={onRenommer} />}
        {morceaux.map((m, i) => (m.cle ? <mark key={i} className="trx-cle">{m.t}</mark> : m.t))}
        {l.status === 'uncertain' && <span className="trx-incertain" title="Texte provisoire figé au moment d’une coupure : non validé par Deepgram"> incertain</span>}
      </span>
    </div>
  );
});

function LigneNote({ l, onNote, onSuppr, focus, lecture, onPage }) {
  const ref = useRef(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = 'auto'; el.style.height = el.scrollHeight + 'px';
  });
  useEffect(() => { if (focus && ref.current) ref.current.focus(); }, [focus]);
  return (
    <div className="trx-note" data-id={l.id}>
      <span className="trx-t-col"><span className="trx-t tnum" aria-hidden="true">{mmss(l.t0)}</span><NumeroPage l={l} onPage={onPage} /></span>
      {lecture ? <div className="trx-note-txt">{l.text || <span className="hint">Note vide</span>}</div> : (
        <textarea ref={ref} rows={1} className="trx-note-txt" value={l.text} placeholder="Ta note…"
          onChange={(e) => onNote(l.id, e.target.value)} />
      )}
      {!lecture && <button type="button" className="cd-ic trx-note-suppr" title="Supprimer la note" onClick={() => onSuppr(l.id)}><Icon name="x" size={11} /></button>}
    </div>
  );
}

/** Liste défilante avec auto-défilement « collé en bas » et reprise. */
/* (08/12) remonter vite dans le transcript en direct (iPad : défilement au doigt avec inertie) faisait voir des zones VIDES : la
   fenêtre rendue (± 800 px, recalculée tous les 266 px) ne suivait pas. Rendu complet jusqu'à 400 lignes, fenêtre ± 2400 px
   recalculée tous les 150 px. */
const VIRTUEL_DES = 400; // lignes
const MARGE_VIRTUELLE = 2400; // px rendus au-dessus et au-dessous de la zone visible
const PAS_VUE = 150; // px : la fenêtre rendue suit le défilement à ce pas
export function ListeTranscript({ lignes, keyterms, taille, live, onNote, onSupprNote, focusNoteId, plein, noms = null, onRenommer = null, onPage = null, vide = null }) {
  const ref = useRef(null);
  // en direct : collé en bas ; une session passée s'ouvre en haut, pour la relire
  const enBasRef = useRef(live);
  const [enBas, setEnBas] = useState(true);
  const [nouvelles, setNouvelles] = useState(0);
  const dejaVues = useRef(0);
  const rx = useMemo(() => regexTermes(keyterms), [keyterms]);
  const nbValidees = lignes.filter((l) => l.status !== 'interim').length;
  const dernierTexte = lignes.length ? lignes[lignes.length - 1].text : '';

  /* VIRTUALISATION (v1.4, 07/10) : au-delà de 150 lignes, seules celles autour de la zone
     visible (± 800 px) sont rendues ; deux cales gardent la hauteur totale. Hauteurs
     MESURÉES après rendu (cache par ligne), estimées sinon. Collé en bas : la fenêtre suit
     la fin. Une session de 500 lignes ne rend plus que ~40 lignes à chaque publication. */
  const virtuel = lignes.length > VIRTUEL_DES;
  const hauteurs = useRef(new Map());
  const [, setVersion] = useState(0);
  const [vue, setVue] = useState({ haut: 0, h: 700 });
  const vueRef = useRef(vue); vueRef.current = vue;
  // hauteur estimée d'une ligne pas encore mesurée : la moyenne des lignes mesurées (22/10 — la hauteur totale, donc la
  // poignée de la barre de défilement, ne change plus au fil du défilement), sinon une valeur par taille de texte
  const mesurees = hauteurs.current.size;
  const est = mesurees >= 8 ? [...hauteurs.current.values()].reduce((a, h) => a + h, 0) / mesurees : taille === 's' ? 46 : taille === 'l' ? 80 : 60;
  let debut = 0, fin = lignes.length, cale1 = 0, cale2 = 0;
  if (virtuel) {
    const H = lignes.map((l) => hauteurs.current.get(l.id) || est);
    const total = H.reduce((a, b) => a + b, 0);
    // position RÉELLE lue à chaque rendu (en direct, la liste se redessine à chaque mot : la fenêtre ne peut plus être en retard)
    const st = enBasRef.current ? Math.max(0, total - vue.h) : (ref.current ? ref.current.scrollTop : vue.haut);
    let acc = 0, i = 0;
    while (i < H.length && acc + H[i] < st - MARGE_VIRTUELLE) { acc += H[i]; i += 1; }
    debut = i; cale1 = acc;
    while (i < H.length && acc < st + vue.h + MARGE_VIRTUELLE) { acc += H[i]; i += 1; }
    fin = i; cale2 = total - acc;
    // la note en cours d'écriture reste toujours rendue
    const k = focusNoteId ? lignes.findIndex((l) => l.id === focusNoteId) : -1;
    if (k >= 0 && k < debut) { for (let j = k; j < debut; j += 1) cale1 -= H[j]; debut = k; }
    if (k >= fin) { for (let j = fin; j <= k; j += 1) cale2 -= H[j]; fin = k + 1; }
  }
  const visibles = virtuel ? lignes.slice(debut, fin) : lignes;
  // mesure des lignes rendues → cache ; un écart relance UN rendu (cales justes)
  useLayoutEffect(() => {
    if (!virtuel || !ref.current) return;
    let change = false;
    for (const el of ref.current.children) {
      const id = el.dataset && el.dataset.id;
      if (!id) continue;
      const h = el.offsetHeight;
      if (h && Math.abs((hauteurs.current.get(id) || 0) - h) > 1) { hauteurs.current.set(id, h); change = true; }
    }
    if (change) setVersion((v) => v + 1);
  });
  const rafVue = useRef(null);
  /* (08/12) la fenêtre rendue suit le défilement DÈS l'événement scroll (avant : au prochain requestAnimationFrame — que le
     navigateur peut retarder, iPad au doigt notamment : on voyait une zone vide en remontant vite) */
  const suivreVue = () => {
    if (!virtuel) return;
    const el = ref.current;
    if (!el) return;
    const v = vueRef.current;
    if (Math.abs(el.scrollTop - v.haut) > PAS_VUE || Math.abs(el.clientHeight - v.h) > 4) {
      const nv = { haut: el.scrollTop, h: el.clientHeight };
      vueRef.current = nv;
      setVue(nv);
    }
  };
  useEffect(() => () => { if (rafVue.current) cancelAnimationFrame(rafVue.current); }, []);

  /* SUIVI AUTOMATIQUE (24/10, docs/compte-rendu-seance-categories.md § 1). Tout défilement initié par
     l'étudiant (molette, trackpad, doigt, clavier, barre de défilement) met le suivi en PAUSE tout de suite,
     quelle que soit la distance. Avant : la pause n'était décidée qu'à partir de la POSITION (moins de 40 px
     du bas = « collé »), donc remonter d'une ligne (~40 px) laissait la liste collée et la publication
     suivante du texte provisoire la ramenait en bas ; et un contenu qui raccourcit (provisoire retiré avant
     la ligne finale) recollait la liste sans geste. Pendant la pause la vue est figée AU PIXEL : ancrage
     manuel sur la ligne visible (rétabli après chaque rendu, la virtualisation comprise) et réserve de
     hauteur en fin de liste (le navigateur ne peut plus ramener scrollTop quand le contenu raccourcit).
     Le suivi ne reprend que par « ↓ Reprendre » ou en redescendant soi-même tout en bas. */
  const dernierHaut = useRef(0);
  const ancre = useRef(null); // { id, dy } : ligne visible en haut de la vue et son décalage (px)
  const reserveRef = useRef(null);
  const hauteurPause = useRef(0); // plus grande hauteur de contenu vue pendant la pause
  const geste = useRef(0); // instant du dernier geste de défilement de l'étudiant
  const attendu = useRef(null); // scrollTop posé par le code (son événement scroll n'est pas un geste)
  const poser = (el, top) => { el.scrollTop = top; attendu.current = el.scrollTop; };
  const reserveDe = () => (reserveRef.current ? reserveRef.current.offsetHeight : 0);
  const noterAncre = () => {
    const el = ref.current;
    if (!el) return;
    const haut = el.getBoundingClientRect().top;
    for (const c of el.children) {
      if (!c.dataset || !c.dataset.id) continue;
      const r = c.getBoundingClientRect();
      if (r.bottom > haut + 1) { ancre.current = { id: c.dataset.id, dy: r.top - haut }; return; }
    }
  };
  const pause = () => {
    const el = ref.current;
    if (!enBasRef.current || !el) return;
    enBasRef.current = false; setEnBas(false);
    hauteurPause.current = el.scrollHeight - reserveDe();
    // la fenêtre virtuelle part de la position RÉELLE (avant : une position périmée la faisait sauter)
    setVue({ haut: el.scrollTop, h: el.clientHeight });
    dejaVues.current = nbValidees;
    noterAncre();
  };
  const reprendre = () => {
    enBasRef.current = true; setEnBas(true); setNouvelles(0); dejaVues.current = nbValidees;
    ancre.current = null; hauteurPause.current = 0;
    if (reserveRef.current) reserveRef.current.style.height = '0px';
  };
  // pendant la pause : réserve (jamais de contenu plus court) puis ancrage sur la ligne notée
  const figer = () => {
    const el = ref.current;
    if (!el || enBasRef.current) return;
    const res = reserveRef.current;
    if (res) {
      const contenu = el.scrollHeight - res.offsetHeight;
      hauteurPause.current = Math.max(hauteurPause.current, contenu);
      const h = Math.max(0, hauteurPause.current - contenu);
      if (Math.abs(h - res.offsetHeight) > 0.5) res.style.height = h + 'px';
    }
    const a = ancre.current;
    if (!a) return;
    const c = [...el.children].find((x) => x.dataset && x.dataset.id === a.id);
    if (!c) return;
    const d = c.getBoundingClientRect().top - el.getBoundingClientRect().top - a.dy;
    if (Math.abs(d) > 0.5) poser(el, el.scrollTop + d);
  };
  const surDefilement = () => {
    const el = ref.current;
    if (!el) return;
    suivreVue();
    const prog = attendu.current != null && Math.abs(el.scrollTop - attendu.current) < 1;
    attendu.current = null;
    const monte = el.scrollTop < dernierHaut.current - 0.5;
    dernierHaut.current = el.scrollTop;
    // au doigt, le navigateur ne transmet les touchmove qu'au-delà de son seuil et l'inertie continue sans eux : une
    // montée réelle juste après un toucher / une molette met aussi en pause (jamais une montée due au code)
    if (enBasRef.current && !prog && monte && Date.now() - geste.current < 1500) pause();
    if (enBasRef.current || prog) return; // nos propres corrections ne redéfinissent pas l'ancre (sinon les résidus s'additionnent)
    noterAncre();
    if (Date.now() - geste.current > 1500) return; // défilement sans geste récent de l'étudiant : jamais une reprise
    const bas = el.scrollHeight - reserveDe() - el.scrollTop - el.clientHeight <= 2;
    if (bas && !monte) reprendre();
  };
  // gestes de l'étudiant : la pause est posée AVANT que la vue ne bouge
  const surGeste = useRef(null);
  surGeste.current = (versLeBas) => {
    const el = ref.current;
    geste.current = Date.now();
    if (!el || !enBasRef.current) return;
    const auBout = el.scrollHeight - el.scrollTop - el.clientHeight <= 2;
    if (versLeBas && auBout) return; // déjà tout en bas : rien ne bouge, le suivi continue
    pause();
  };
  useEffect(() => {
    const el = ref.current;
    if (!el) return undefined;
    const g = (bas) => surGeste.current(bas);
    const roue = (e) => { if (e.deltaY || e.deltaX) g(e.deltaY > 0); };
    let y0 = null;
    const tDebut = (e) => { y0 = e.touches[0] ? e.touches[0].clientY : null; geste.current = Date.now(); };
    const tBouge = (e) => { const y = e.touches[0] ? e.touches[0].clientY : null; g(y0 != null && y != null && y < y0); };
    const touche = (e) => {
      const t = e.target;
      if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return;
      if (['ArrowUp', 'PageUp', 'Home'].includes(e.key) || (e.key === ' ' && e.shiftKey)) g(false);
      else if (['ArrowDown', 'PageDown', 'End', ' '].includes(e.key)) g(true);
    };
    // barre de défilement native (là où elle est affichée) : un appui hors de la zone de contenu
    const appui = (e) => { if (e.target === el && e.offsetX > el.clientWidth) g(false); };
    el.addEventListener('wheel', roue, { passive: true });
    el.addEventListener('touchstart', tDebut, { passive: true });
    el.addEventListener('touchmove', tBouge, { passive: true });
    el.addEventListener('keydown', touche);
    el.addEventListener('pointerdown', appui);
    return () => {
      el.removeEventListener('wheel', roue); el.removeEventListener('touchstart', tDebut); el.removeEventListener('touchmove', tBouge);
      el.removeEventListener('keydown', touche); el.removeEventListener('pointerdown', appui);
    };
  }, []);
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof ResizeObserver === 'undefined') return undefined;
    const ro = new ResizeObserver(() => {
      if (enBasRef.current) poser(el, el.scrollHeight); else figer();
      if (Math.abs(el.clientHeight - vueRef.current.h) > 4) setVue({ haut: el.scrollTop, h: el.clientHeight });
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  // après CHAQUE rendu : collé → en bas ; en pause → vue figée (aucun scrollIntoView, aucune remise à zéro)
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (enBasRef.current) { poser(el, el.scrollHeight); dernierHaut.current = el.scrollTop; dejaVues.current = nbValidees; }
    else figer();
  });
  useLayoutEffect(() => {
    if (!enBasRef.current) setNouvelles(Math.max(0, nbValidees - dejaVues.current));
  }, [nbValidees]);
  const reprendreDefilement = () => {
    const el = ref.current;
    reprendre();
    if (el) el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' });
  };

  const allerAuDebut = () => { const el = ref.current; if (!el) return; geste.current = Date.now(); pause(); el.scrollTo({ top: 0, behavior: 'smooth' }); };
  // fin de liste : au bout, puis encore au bout une fois les dernières lignes mesurées (liste virtualisée)
  const allerALaFin = () => {
    if (live) { reprendreDefilement(); return; }
    const el = ref.current;
    if (!el) return;
    let n = 0;
    const bout = () => { el.scrollTop = el.scrollHeight; if (++n < 6) requestAnimationFrame(bout); };
    bout();
  };
  // l'heure de cours de la première ligne visible (repère du glisser de la poignée)
  const tempsDe = useMemo(() => new Map(lignes.map((l) => [String(l.id), l.t0])), [lignes]);
  const repereVisible = () => {
    const el = ref.current;
    if (!el) return null;
    const haut = el.getBoundingClientRect().top + 4;
    for (const c of el.children) { if (!c.dataset || !c.dataset.id) continue; const r = c.getBoundingClientRect(); if (r.bottom > haut && r.top < haut + el.clientHeight) { const t = tempsDe.get(c.dataset.id); return Number.isFinite(t) ? mmss(t) : null; } }
    // glisser rapide : les lignes de la nouvelle position ne sont pas encore rendues (liste virtualisée) — l'heure de la
    // ligne à la même proportion de la liste
    const n = lignes.length;
    if (!n) return null;
    const i = Math.min(n - 1, Math.max(0, Math.round((el.scrollTop / Math.max(1, el.scrollHeight - el.clientHeight)) * (n - 1))));
    return Number.isFinite(lignes[i].t0) ? mmss(lignes[i].t0) : null;
  };

  return (
    <div className="trx-liste-cadre">
      <div ref={ref} className={'trx-liste taille-' + taille + (live ? ' direct' : '')} onScroll={surDefilement}>
        {lignes.length === 0 && (
          <div className="trx-vide">{vide || (live ? 'À l’écoute… le texte apparaît ici dès que le prof parle.' : 'Cette session ne contient aucun texte.')}</div>
        )}
        {cale1 > 0 && <div className="trx-cale" style={{ height: cale1 }} aria-hidden="true" />}
        {visibles.map((l) => (
          <Ligne key={l.id} l={l} rx={rx} onNote={onNote} onSupprNote={onSupprNote} focusNoteId={focusNoteId} lecture={!live}
            nom={noms && l.speaker != null ? noms(l.speaker) : null} onRenommer={onRenommer} onPage={onPage} />
        ))}
        {cale2 > 0 && <div className="trx-cale" style={{ height: cale2 }} aria-hidden="true" />}
        {live && <div ref={reserveRef} className="trx-reserve" aria-hidden="true" />}
      </div>
      {live && !enBas && (
        <button type="button" className="trx-reprendre" onClick={reprendreDefilement}>
          ↓ Reprendre{nouvelles > 0 ? ` · ${nouvelles} nouvelle${nouvelles > 1 ? 's' : ''} ligne${nouvelles > 1 ? 's' : ''}` : ''}
        </button>
      )}
      <BarreDefilement cible={ref} version={lignes.length + ':' + dernierTexte.length + ':' + taille} repere={repereVisible}
        onDebut={allerAuDebut} onFin={allerALaFin} finMasquee={live && !enBas} onGeste={(bas) => surGeste.current(bas)} />
    </div>
  );
}

/* BARRE DE DÉFILEMENT DU TRANSCRIPT (22/10) : toujours visible (la barre du système se cache sur Mac et au doigt),
   fine, aux couleurs de la DA ; la poignée se saisit (souris, doigt, stylet) et fait défiler, avec un repère horaire
   flottant (« 1:12:30 ») pendant le glisser ; « ↑ Début » et « ↓ Fin » quand il y a de quoi défiler. */
function BarreDefilement({ cible, version, repere, onDebut, onFin, finMasquee = false, onGeste = null }) {
  const [m, setM] = useState({ haut: 0, h: 1, total: 1 });
  const [glisse, setGlisse] = useState(null); // { texte, y } pendant le glisser
  const pisteRef = useRef(null);
  const mesurer = useCallback(() => {
    const el = cible.current;
    if (!el) return;
    setM((p) => (p.haut === el.scrollTop && p.h === el.clientHeight && p.total === el.scrollHeight ? p : { haut: el.scrollTop, h: el.clientHeight, total: el.scrollHeight }));
  }, [cible]);
  useEffect(() => {
    const el = cible.current;
    if (!el) return undefined;
    el.addEventListener('scroll', mesurer, { passive: true });
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(mesurer) : null;
    if (ro) ro.observe(el);
    return () => { el.removeEventListener('scroll', mesurer); if (ro) ro.disconnect(); };
  }, [cible, mesurer]);
  useLayoutEffect(mesurer, [version, mesurer]); // nouvelles lignes : la poignée se met à jour
  if (m.total <= m.h + 2) return null;
  const piste = pisteRef.current ? pisteRef.current.clientHeight : m.h;
  const hp = Math.max(28, (m.h / m.total) * piste);
  const yp = ((m.haut / Math.max(1, m.total - m.h)) * (piste - hp)) || 0;
  const saisir = (e) => {
    const el = cible.current;
    if (!el || (e.pointerType === 'mouse' && e.button !== 0)) return;
    e.preventDefault(); e.stopPropagation();
    if (onGeste) onGeste(false);
    const y0 = e.clientY, s0 = el.scrollTop, course = Math.max(1, piste - hp), plage = Math.max(1, el.scrollHeight - el.clientHeight);
    const bouge = (ev) => {
      if (onGeste) onGeste(ev.clientY > y0);
      el.scrollTop = s0 + ((ev.clientY - y0) / course) * plage;
      const r = pisteRef.current && pisteRef.current.getBoundingClientRect();
      requestAnimationFrame(() => setGlisse({ texte: repere() || '', y: ((el.scrollTop / plage) * course) + hp / 2 + (r ? 0 : 0) }));
    };
    const fin = () => { window.removeEventListener('pointermove', bouge); window.removeEventListener('pointerup', fin); window.removeEventListener('pointercancel', fin); setGlisse(null); };
    window.addEventListener('pointermove', bouge); window.addEventListener('pointerup', fin); window.addEventListener('pointercancel', fin);
    setGlisse({ texte: repere() || '', y: yp + hp / 2 });
  };
  // un clic dans la piste : une page vers ce côté
  const cliquerPiste = (e) => {
    const el = cible.current;
    if (!el || e.target !== e.currentTarget) return;
    const r = e.currentTarget.getBoundingClientRect();
    if (onGeste) onGeste(e.clientY - r.top >= yp);
    el.scrollBy({ top: (e.clientY - r.top < yp ? -1 : 1) * el.clientHeight * 0.9, behavior: 'smooth' });
  };
  return (
    <>
      <div ref={pisteRef} className={'trx-defil' + (glisse ? ' actif' : '')} onPointerDown={cliquerPiste} aria-hidden="true">
        <span className="trx-defil-poignee" style={{ height: hp, transform: `translateY(${yp}px)` }} onPointerDown={saisir} />
        {glisse && glisse.texte && <span className="trx-defil-repere tnum" style={{ top: glisse.y }}>{glisse.texte}</span>}
      </div>
      {m.haut > 40 && <button type="button" className="trx-aller debut" onClick={onDebut} title="Revenir au début du transcript">↑ Début</button>}
      {!finMasquee && m.total - m.h - m.haut > 40 && <button type="button" className="trx-aller fin" onClick={onFin} title="Aller à la fin du transcript">↓ Fin</button>}
    </>
  );
}

/* ============================================================
   ÉLÉMENTS DE LA BARRE DE SESSION
   ============================================================ */
function VuMetre() {
  const { niveau } = useNiveauAudio();
  return <span className="trx-vu" title="Niveau du son capté"><i style={{ transform: `scaleX(${Math.max(0.02, niveau)})` }} /></span>;
}

function Pastille({ e }) {
  const { silencieux } = useNiveauAudio();
  let couleur = 'vert', texte = 'En direct';
  if (e.phase === 'error') { couleur = 'rouge'; texte = 'Erreur'; }
  else if (e.phase === 'starting' || e.conn === 'connecting') { couleur = 'orange'; texte = 'Connexion…'; }
  else if (e.phase === 'stopping') { couleur = 'orange'; texte = 'Finalisation…'; }
  else if (e.conn === 'reconnecting') { couleur = 'orange'; texte = 'Reconnexion…'; }
  else if (e.phase === 'paused') { couleur = 'gris'; texte = 'En pause'; }
  else if (silencieux) { couleur = 'orange'; texte = 'Pas de son ?'; }
  return (
    <span className={'trx-pastille ' + couleur} title={e.erreurReseau || texte}>
      <i /> {texte}
    </span>
  );
}

/* (03/12, docs/compte-rendu-transcription-fiable.md) ÉTAT DE LA CHAÎNE : 6 pastilles sans texte, Son · Capture · Réseau ·
   Service · Qualité · Sauvegarde. Vert / orange / rouge (gris = rien à mesurer). Survol : infobulle ; toucher : la raison
   en une phrase, dans une bulle sous la rangée. Chaque couleur vient d'une mesure récente (chaine.js#calculerPastilles). */
function EtatChaine() {
  const { pastilles } = useChaine();
  const [ouverte, setOuverte] = useState(null);
  const ref = useRef(null);
  useEffect(() => {
    if (!ouverte) return undefined;
    const fermer = (ev) => { if (ref.current && !ref.current.contains(ev.target)) setOuverte(null); };
    document.addEventListener('pointerdown', fermer, true);
    return () => document.removeEventListener('pointerdown', fermer, true);
  }, [ouverte]);
  const choisie = ouverte && PASTILLES.find((x) => x.cle === ouverte);
  return (
    <span className="trx-chaine" ref={ref} role="group" aria-label="État de la chaîne de transcription">
      {PASTILLES.map(({ cle, nom }) => {
        const p = pastilles[cle] || { couleur: 'gris', raison: '' };
        return (
          <button key={cle} type="button" className={'trx-maillon ' + p.couleur + (ouverte === cle ? ' ouvert' : '')}
            data-cle={cle} data-couleur={p.couleur} data-raison={p.raison}
            title={`${nom} — ${p.raison}`} aria-label={`${nom} : ${p.raison}`}
            onClick={() => setOuverte((o) => (o === cle ? null : cle))}><i /></button>
        );
      })}
      {choisie && (
        <span className={'trx-chaine-bulle ' + ((pastilles[choisie.cle] || {}).couleur || 'gris')} role="status">
          <b>{choisie.nom}</b> {(pastilles[choisie.cle] || {}).raison}
        </span>
      )}
    </span>
  );
}

/** (03/12) partage arrêté / micro débranché : message clair et « Reprendre » (geste exigé par le navigateur) */
function CapturePerdue({ capture }) {
  const [enCours, setEnCours] = useState(false);
  const [msg, setMsg] = useState(null);
  if (!capture || capture.etat !== 'perdue') return null;
  return (
    <div className="trx-erreur trx-capture-perdue" role="alert">
      <Icon name="alert" size={14} />
      <span style={{ flex: 1 }}>{msg || capture.message}</span>
      <button type="button" className="btn sm primary trx-reprendre-capture" disabled={enCours}
        title={capture.source === 'onglet' ? 'Partager à nouveau l’onglet du cours' : 'Rouvrir le micro'}
        onClick={async () => { setEnCours(true); const r = await reprendreCapture(); setEnCours(false); setMsg(r.ok ? null : r.message); }}>
        <Icon name="play" size={12} /> Reprendre
      </button>
    </div>
  );
}

function MenuCopie({ session, titre, filtre = null, onRelier = null }) {
  const [menu, setMenu] = useState(null);
  const [choixCopie, setChoixCopie] = useState(null); // filtre actif : « tous » ou « filtrés » ?
  const [copie, setCopie] = useState(false);
  const minuteurCopie = useRef(null);
  useEffect(() => () => clearTimeout(minuteurCopie.current), []);
  const copier = async (horodatage, f = null, pages = false, reprises = true) => {
    if (await copierTexte(texteSession(session, { horodatage, filtre: f, pages, reprises }))) { setCopie(true); clearTimeout(minuteurCopie.current); minuteurCopie.current = setTimeout(() => setCopie(false), 1500); }
  };
  const nomsFiltre = filtre ? [...filtre].sort((a, b) => a - b).map((n) => nomIntervenant(session, n)).join(', ') : '';
  return (
    <>
      <div className="trx-groupe">
        <button type="button" className="btn sm" title="Copier tout le transcript (texte brut, lignes horodatées)"
          onClick={(ev) => { if (!filtre) { copier(true); return; } const r = ev.currentTarget.getBoundingClientRect(); setChoixCopie({ x: Math.min(r.left, window.innerWidth - 280), y: r.bottom + 6, haut: r.top }); }}>
          <Icon name={copie ? 'check' : 'copy'} size={13} /> {copie ? 'Copié ✓' : 'Copier tout'}
        </button>
        <button type="button" className="btn sm trx-chevron" title="Autres formats"
          onClick={(ev) => { const r = ev.currentTarget.getBoundingClientRect(); setMenu({ x: Math.min(r.left - 160, window.innerWidth - 240), y: r.bottom + 6, haut: r.top }); }}>
          <Icon name="chevD" size={12} />
        </button>
      </div>
      {choixCopie && (
        <ContextMenu fermerAuDefilement={false} x={choixCopie.x} y={choixCopie.y} hautAncre={choixCopie.haut} onClose={() => setChoixCopie(null)} items={[
          { label: 'Tous les intervenants', icon: 'copy', onClick: () => copier(true) },
          { label: `Filtrés : ${nomsFiltre}`, icon: 'copy', onClick: () => copier(true, filtre) },
        ]} />
      )}
      {menu && (
        <ContextMenu fermerAuDefilement={false} x={menu.x} y={menu.y} hautAncre={menu.haut} onClose={() => setMenu(null)} items={[
          sessionAvecPages(session) && { label: 'Copier tout, avec numéros de page', icon: 'copy', onClick: () => copier(true, null, true) },
          aDesReprises(session) && { label: 'Copier tout, sans les marques de reprise', icon: 'copy', onClick: () => copier(true, null, false, false) },
          { label: 'Copier sans horodatage', icon: 'copy', onClick: () => copier(false) },
          { label: 'Télécharger en .txt', icon: 'upload', onClick: () => telecharger(nomFichier(titre, session, 'txt'), texteSession(session), 'text/plain;charset=utf-8') },
          { label: 'Télécharger en .md', icon: 'upload', onClick: () => telecharger(nomFichier(titre, session, 'md'), markdownSession(session, titre), 'text/markdown;charset=utf-8') },
          filtre && { label: `Copier les filtrés sans horodatage`, icon: 'copy', onClick: () => copier(false, filtre) },
          // (24/11) répartition après coup : la même reconnaissance de diapo, sur les images gardées, contre le PDF actuel
          onRelier && { label: 'Relier aux diapos automatiquement', icon: 'filePdf', onClick: onRelier },
        ].filter(Boolean)} />
      )}
    </>
  );
}

function ChoixTaille({ taille, onTaille }) {
  return (
    <div className="trx-tailles" role="group" aria-label="Taille du texte">
      <span className="trx-taille-ic" title="Taille du texte" aria-hidden="true"><IconeOutil nom="tailleTexte" size={14} /></span>
      {TAILLES.map(([id, lbl, aide]) => (
        <button key={id} type="button" className={'trx-taille t-' + id + (taille === id ? ' actif' : '')} title={`Texte ${aide.toLowerCase()}`} onClick={() => onTaille(id)}>{lbl}</button>
      ))}
    </div>
  );
}

function EditeurMotsCles({ termes, onChange, onFermer }) {
  const [saisie, setSaisie] = useState('');
  const mots = compterMots(termes);
  const [refus, setRefus] = useState(null);
  const ajouter = () => {
    const n = decouperTermes(saisie);
    if (!n.length) return;
    const fusion = fusionnerTermes(termes, n);
    // jamais au-delà de la limite Deepgram : on n'envoie que ce qui tient, et on le dit
    const tient = termesEnvoyables(fusion);
    if (tient.length < fusion.length) { setRefus(`${MAX_MOTS}/${MAX_MOTS} — retire un terme pour en ajouter un autre.`); setTimeout(() => setRefus(null), 3200); }
    if (tient.length > termes.length) onChange(tient);
    setSaisie('');
  };
  return (
    <div className="trx-mc">
      <div className="row spread" style={{ marginBottom: 6 }}>
        <span className="trx-etiquette">Mots-clés · <span className={'tnum' + (mots > MAX_MOTS ? ' trop' : '')}>{mots}/{MAX_MOTS}</span></span>
        <button type="button" className="cd-ic" onClick={onFermer} title="Fermer"><Icon name="x" size={11} /></button>
      </div>
      <div className="row" style={{ gap: 6 }}>
        <input className="trx-mc-champ" value={saisie} autoFocus placeholder="Ajouter un terme (Entrée)"
          onChange={(e) => setSaisie(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); ajouter(); } if (e.key === 'Escape') onFermer(); }} />
        <button type="button" className="btn sm primary" onClick={ajouter} disabled={!saisie.trim()}><Icon name="plus" size={12} /></button>
      </div>
      {refus && <div className="trx-conseil trop" role="status"><Icon name="alert" size={12} /> {refus}</div>}
      {!refus && termes.length > SEUIL_CONSEIL && <div className="trx-conseil"><Icon name="info" size={12} /> Deepgram conseille 20 à 50 termes.</div>}
      <div className="trx-puces">
        {termes.map((t) => <button key={t} type="button" className="trx-puce on" onClick={() => onChange(termes.filter((x) => x !== t))} title="Retirer">{t} <Icon name="x" size={10} /></button>)}
      </div>
      <div className="hint" style={{ fontSize: 11.5, marginTop: 6 }}>Pris en compte immédiatement, sans couper la transcription.</div>
    </div>
  );
}

/* résumé de session : « Cette session : 1 h 48 ≈ 0,52 $ » (calcul local : durée ×
   tarif effectif connu à la fin de la session — voir engine.js#arreter) */
/* RETRANSCRIRE (08/12, docs/compte-rendu-retranscription.md) : une session terminée dont un passage n'a pas été
   transcrit (coupure réseau jusqu'à « Arrêter », onglet fermé hors ligne…) alors que son audio est enregistré sur CET
   appareil : un bandeau le dit, « Retranscrire » renvoie cet audio à Deepgram et range le texte à sa place. */
function BandeauRetranscrire({ session, onFait }) {
  const [trous, setTrous] = useState(null);
  const f = useFileRetranscription();
  const enCours = f.enCours === session.id;
  const enAttente = f.attente.includes(session.id);
  const erreur = f.erreurs[session.id] || null;
  useEffect(() => {
    let vivant = true;
    passagesDeSession(session).then((t) => { if (vivant) setTrous(t); }, () => { if (vivant) setTrous([]); });
    return () => { vivant = false; };
  }, [session.id, session.updatedAt, session.endedAt]);
  // la file a fini cette session (ici ou depuis l'Accueil) : on la relit
  const fait = f.faits.includes(session.id);
  useEffect(() => { if (fait || erreur) lireSession(session.id).then((s) => { if (s) onFait(s); }).catch(() => {}); }, [fait, erreur]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!trous || (!trous.length && !enCours)) return null;
  const total = trous.reduce((s, x) => s + (x.t1 - x.t0), 0);
  const p = enCours && f.progres;
  return (
    <div className="trx-info trx-retranscrire" role="status" data-retranscrire={trous.length}>
      <Icon name="alert" size={12} />
      <span className="trx-retranscrire-txt">
        {enCours
          ? `Retranscription… ${dureeLisible((p && p.fait) || 0)} / ${dureeLisible((p && p.total) || total)} — tu peux continuer ailleurs dans l’app.`
          : enAttente ? 'En attente de retranscription (file de l’Accueil)…'
            : `${trous.length > 1 ? `${trous.length} passages non transcrits` : 'Passage non transcrit'} (${trous.map((x) => mmss(x.t0)).join(', ')} · ${dureeLisible(total)}) — l’audio est sur cet appareil.`}
        {erreur && !enCours && !enAttente && <span className="trx-retranscrire-err"> {erreur}</span>}
      </span>
      {enCours || enAttente
        ? <button type="button" className="btn sm" data-act="annuler-retranscription" onClick={annulerFile} title="Arrêter la retranscription (les passages déjà faits sont gardés)">Annuler</button>
        : <button type="button" className="btn sm primary" data-act="retranscrire" onClick={() => ajouterALaFile([session.id])}
            title="Renvoyer l’audio enregistré à Deepgram : le texte se range à sa place, sur la bonne page">
            <Icon name="mic" size={12} /> Retranscrire
          </button>}
    </div>
  );
}

function ResumeCout({ session }) {
  if (!session || !session.endedAt) return null;
  const cout = session.coutUsd != null ? session.coutUsd : ((session.durationS || 0) / 3600) * tarifEffectif();
  return (
    <div className="trx-resume tnum" title="Durée transcrite × tarif effectif (estimation locale)">
      Cette session : {dureeLisible(session.durationS)} ≈ {fmtUsd(cout)}
    </div>
  );
}

function PiedSession({ session, titre, filtre = null, onRelier = null }) {
  const n = session.segments.filter((s) => s.status !== 'gap').length;
  return (
    <div className="trx-pied">
      <MenuCopie session={session} titre={titre} filtre={filtre} onRelier={onRelier} />
      <span className="hint tnum" style={{ fontSize: 11.5 }}>{n} ligne{n > 1 ? 's' : ''}{session.notes.length ? ` · ${session.notes.length} note${session.notes.length > 1 ? 's' : ''}` : ''}</span>
    </div>
  );
}

/* FILTRE PAR INTERVENANT (diarisation, 08/10) : puces en haut du transcript ; « Tous » ou
   une sélection multiple. N'affecte que l'AFFICHAGE (et la copie « filtrés ») : rien n'est
   retiré de la session. */
function FiltreIntervenants({ session, filtre, setFiltre, onRenommer }) {
  const liste = intervenantsDe(session);
  if (!liste.length) return null;
  // depuis « Tous », taper une puce n'affiche QUE cet intervenant ; ensuite on ajoute / retire
  const basculer = (n) => {
    if (!filtre) { setFiltre(liste.length > 1 ? new Set([n]) : null); return; }
    const f = new Set(filtre);
    if (f.has(n)) f.delete(n); else f.add(n);
    setFiltre(!f.size || f.size === liste.length ? null : f);
  };
  return (
    <div className="trx-filtre" role="group" aria-label="Filtrer par intervenant">
      <button type="button" className={'trx-filtre-puce' + (!filtre ? ' on' : '')} aria-pressed={!filtre} onClick={() => setFiltre(null)}>Tous</button>
      {liste.map(({ speaker, lignes }) => {
        const on = !!filtre && filtre.has(speaker);
        return (
          <button key={speaker} type="button" className={'trx-filtre-puce' + (on ? ' on' : '')} aria-pressed={on} style={{ '--qui': couleurIntervenant(speaker) }}
            onClick={() => basculer(speaker)} onDoubleClick={(e) => { const r = e.currentTarget.getBoundingClientRect(); onRenommer(speaker, r); }}
            title={`${nomIntervenant(session, speaker)} — ${lignes} ligne${lignes > 1 ? 's' : ''} · double-clic pour renommer`}>
            <i aria-hidden="true" />{nomIntervenant(session, speaker)} <span className="tnum">{lignes}</span>
          </button>
        );
      })}
    </div>
  );
}
/* renommer un intervenant : petite bulle sous la pastille tapée (mémorisé dans la session) */
function BulleRenommer({ n, rect, nom, onValider, onFermer }) {
  const [v, setV] = useState(nom);
  return createPortal(
    <div className="trx-renommer" style={{ left: Math.max(8, Math.min(rect.left, window.innerWidth - 268)), top: Math.min(rect.bottom + 6, window.innerHeight - 120) }}
      onPointerDown={(e) => e.stopPropagation()}>
      <span className="trx-qui-point" style={{ '--qui': couleurIntervenant(n) }} aria-hidden="true" />
      <input autoFocus value={v} placeholder={`Intervenant ${n + 1} (ex. Prof)`} maxLength={30}
        onChange={(e) => setV(e.target.value)}
        onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); onValider(v); } if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); onFermer(); } }} />
      <button type="button" className="btn sm primary" onClick={() => onValider(v)}>OK</button>
      <button type="button" className="icon-btn sm" onClick={onFermer} title="Annuler" aria-label="Annuler"><Icon name="x" size={12} /></button>
    </div>,
    document.body,
  );
}

/* ============================================================
   PANNEAU
   ============================================================ */
export function TranscriptPanel({ courseId, titre, onDemarrer, onReprendre, pageLecteur = null, onAllerPage = null, demandePage = null }) {
  const e = useTranscription();
  const ici = e.courseId === courseId && (sessionActive() || e.phase === 'error');
  const [sessions, setSessions] = useState(null);
  const [interrompue, setInterrompue] = useState(null);
  const [lecture, setLecture] = useState(null); // session ouverte en lecture
  const [aSupprimer, setASupprimer] = useState(null);
  const [relier, setRelier] = useState(null); // (24/11) « Relier aux diapos automatiquement »
  const [plein, setPlein] = useState(false);
  const [mcOuvert, setMcOuvert] = useState(false);
  const [menuSource, setMenuSource] = useState(null);
  const [infoSource, setInfoSource] = useState(null);
  const [focusNote, setFocusNote] = useState(null);
  const [taille, setTailleLocale] = useState(() => lireLS(CLE_TAILLE, 'm'));
  // intervenants (diarisation) : filtre d'affichage (Set | null = tous), bulle de renommage
  const [filtre, setFiltre] = useState(null);
  const [renommage, setRenommage] = useState(null); // { n, rect, sessionId }
  const idVue = ici && e.session ? e.session.id : lecture ? lecture.id : null;
  useEffect(() => { setFiltre(null); setRenommage(null); }, [idVue]);
  /* FILTRE « CETTE PAGE » (20/10) : seules les lignes dites sur la page affichée par le lecteur ; il suit le
     défilement (pageLecteur change). Les lignes d'une session d'avant, sans page, n'y passent pas. */
  const [surCettePage, setSurCettePage] = useState(false);
  const passePage = (l) => !surCettePage || !pageLecteur || surPage(l, pageLecteur.page, pageLecteur.doc);
  const allerRef = useRef(onAllerPage); allerRef.current = onAllerPage;
  const allerPage = useCallback((l) => { if (allerRef.current) allerRef.current(l); }, []);
  const lienPage = onAllerPage ? allerPage : null;
  // badge d'une page cliqué dans le lecteur : sa session, filtrée sur la page
  const nDemande = demandePage ? demandePage.n : 0;
  const [lectureForcee, setLectureForcee] = useState(false);
  useEffect(() => {
    if (!demandePage) return;
    setSurCettePage(true);
    if (sessionActive() && lireEtat().courseId === courseId && lireEtat().session && lireEtat().session.id === demandePage.sessionId) { setLecture(null); setLectureForcee(false); return; }
    // (25/10) une AUTRE session demandée (badge, tag « Début / Fin » lié) : elle s'affiche même pendant le direct ;
    // « Retour aux sessions » ramène au direct
    if (demandePage.sessionId) lireSession(demandePage.sessionId).then((s) => { if (s) { setLecture(s); setLectureForcee(sessionActive()); } });
  }, [nDemande]); // eslint-disable-line react-hooks/exhaustive-deps
  const libellePage = pageLecteur ? `${pageLecteur.doc === 'fiche' ? 'fiche ' : ''}p. ${pageLecteur.page}` : '';
  const boutonPage = (session) => (pageLecteur && (sessionAvecPages(session) || (ici && session === e.session)) ? (
    <button type="button" className={'btn sm trx-cette-page' + (surCettePage ? ' actif' : '')} aria-pressed={surCettePage} onClick={() => setSurCettePage((v) => !v)}
      title={surCettePage ? 'Afficher toutes les lignes' : 'N’afficher que les lignes dites sur la page affichée (suit le défilement)'}>
      <Icon name="filePdf" size={12} /> Cette page{surCettePage ? ` · ${libellePage}` : ''}
    </button>
  ) : null);
  const videPage = surCettePage && pageLecteur ? `Aucune ligne sur la page ${pageLecteur.page}${pageLecteur.doc === 'fiche' ? ' de la fiche' : ''}.` : null;
  const ouvrirRenommage = useCallback((n, rect) => setRenommage({ n, rect }), []);
  const sessionVue = ici && e.session && !lectureForcee ? e.session : lecture;
  const validerRenommage = async (nom) => {
    const r = renommage; setRenommage(null);
    if (!r || !sessionVue) return;
    if (ici && e.session && e.session.id === sessionVue.id) { renommerIntervenantDirect(r.n, nom); return; }
    const s2 = { ...sessionVue, intervenants: { ...(sessionVue.intervenants || {}), [r.n]: (nom || '').trim() } };
    setLecture(s2);
    await ecrireSession(s2);
  };
  const bulleRenommer = renommage && sessionVue ? (
    <BulleRenommer n={renommage.n} rect={renommage.rect} nom={(sessionVue.intervenants && sessionVue.intervenants[renommage.n]) || ''}
      onValider={validerRenommage} onFermer={() => setRenommage(null)} />
  ) : null;


  /* REPRENDRE L'ENREGISTREMENT (21/10) d'une session terminée : la feuille Transcrire, pré-remplie (source, mots-clés),
     puis la même session continue (même id). D'abord la version la plus récente (synchro ciblée) : si elle a été
     reprise entre-temps sur un autre appareil (en cours, plus récente), on le dit et on l'ouvre en lecture. */
  const [dejaAilleurs, setDejaAilleurs] = useState(null);
  const reprendreEnregistrement = async (s) => {
    setDejaAilleurs(null);
    try { await synchroTranscripts(); } catch (x) { /* hors ligne : la version locale */ }
    const frais = (await lireSession(s.id)) || s;
    if (!frais.endedAt && !(sessionActive() && lireEtat().session && lireEtat().session.id === s.id)) {
      setDejaAilleurs(frais.id); setLecture(frais); recharger(); return;
    }
    onReprendre(frais);
  };
  const recharger = useCallback(async () => {
    const l = await sessionsDuCours(courseId);
    setSessions(l);
    setInterrompue(sessionActive() && lireEtat().courseId === courseId ? null : (l.find((s) => !s.endedAt) || null));
  }, [courseId]);
  useEffect(() => { recharger(); }, [recharger, e.phase]);
  /* v1.2 : le panneau reste monté même quand le mode Transcript n'est pas affiché
     (glissement physique). La lecture locale et le direct continuent ; les REQUÊTES
     réseau (crédits, synchro ciblée) attendent la première apparition du mode. */
  const dejaVisible = useDejaVisible();
  useEffect(() => { if (dejaVisible) actualiserCredits(); }, [courseId, dejaVisible]); // ouverture du mode (jamais pendant une session : voir credits.js)
  // synchro ciblée à l'ouverture du panneau : les sessions faites sur un autre appareil
  useEffect(() => {
    if (!dejaVisible) return undefined;
    let vivant = true;
    synchroTranscripts().then((r) => {
      if (!vivant || !r || !(r.recus || r.supprimes)) return;
      recharger();
      // la session ouverte en lecture a pu être modifiée ou supprimée sur un autre appareil
      setLecture((l) => { if (l) lireSession(l.id).then((s) => { if (vivant) setLecture(s || null); }); return l; });
    });
    return () => { vivant = false; };
  }, [recharger, dejaVisible]);
  // fin de session : on l'ouvre aussitôt en lecture
  useEffect(() => {
    if (e.phase === 'idle' && e.derniereFinie && e.courseId === courseId) {
      lireSession(e.derniereFinie).then((s) => s && setLecture(s));
    }
  }, [e.phase, e.derniereFinie, e.courseId, courseId]);

  useEffect(() => {
    if (!plein) return undefined;
    const k = (ev) => { if (ev.key === 'Escape') setPlein(false); };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [plein]);

  const choisirTaille = (t) => { setTailleLocale(t); ecrireLS(CLE_TAILLE, t); if (ici) changerTaille(t); };
  const nouvelleNote = () => { const id = ajouterNote(); setFocusNote(id); };

  /* ---- erreur FATALE en cours de session (clé révoquée, crédits épuisés, micro
     débranché…) : le message, le texte acquis, et rien qui laisse croire que ça tourne.
     « Fermer » ramène à l'accueil, où la session est proposée en reprise. ---- */
  if (ici && e.phase === 'error') {
    return (
      <div className="trx-panneau">
        <div className="trx-erreur">
          <Icon name="alert" size={14} /> <span style={{ flex: 1 }}>{e.erreur}</span>
          <button type="button" className="btn sm" onClick={effacerErreur}>Fermer</button>
        </div>
        {e.session && e.session.segments.length > 0 && (
          <>
            <div className="hint" style={{ fontSize: 12, margin: '8px 0 4px' }}>Le texte ci-dessous est enregistré : la session sera proposée en reprise.</div>
            <ListeTranscript lignes={lignesSession(e.session)} keyterms={e.session.keyterms} taille={taille} live={false} plein={false} />
          </>
        )}
        <CarteCredits />
      </div>
    );
  }

  /* ---- session EN DIRECT sur CE cours ---- */
  if (ici && e.session && !(lectureForcee && lecture)) {
    const diar = !!e.session.diarize;
    const lignes = lignesSession(e.session, e.interim).filter((l) => passeFiltre(l, filtre) && (l.status === 'interim' ? !surCettePage : passePage(l)));
    const nomsDirect = diar ? (n) => nomIntervenant(e.session, n) : null;
    const corps = (
      <div className={'trx-panneau' + (plein ? ' plein' : '')}>
        <div className="trx-barre">
          <Pastille e={e} />
          <span className="trx-chrono tnum">{mmss(e.secondes)}</span>
          <VuMetre />
          <EtatChaine />
          <span className="trx-ressort" style={{ flex: 1 }} />
          {e.phase === 'paused'
            ? <button type="button" className="btn sm primary" onClick={reprendreApresPause}><Icon name="play" size={12} /> Reprendre</button>
            : <button type="button" className="btn sm" onClick={pause} disabled={e.phase !== 'live'} title="Pause : plus rien n’est envoyé, la connexion reste ouverte"><span className="trx-ic-pause" /> Pause</button>}
          <button type="button" className="btn sm trx-stop" onClick={() => arreter()} disabled={e.phase === 'stopping'} title="Arrêter et enregistrer la session"><span className="trx-ic-stop" /> Arrêter</button>
        </div>
        {e.erreurReseau && e.conn === 'reconnecting' && <div className="trx-info"><Icon name="refresh" size={12} /> {e.erreurReseau}</div>}
        <CapturePerdue capture={e.capture} />
        <div className="trx-barre secondaire">
          <button type="button" className="btn sm" onClick={nouvelleNote} title="Insérer une note personnelle à l’instant présent"><Icon name="plus" size={12} /> Note</button>
          <button type="button" className={'btn sm' + (mcOuvert ? ' actif' : '')} onClick={() => setMcOuvert((v) => !v)} title="Mots-clés envoyés à Deepgram">
            <Icon name="tag" size={12} /> {e.session.keyterms.length}
          </button>
          <button type="button" className="btn sm" title={`Source : ${e.sourceLibelle || '—'} — changer sans arrêter`}
            onClick={async (ev) => {
              const r = ev.currentTarget.getBoundingClientRect();
              const l = await listerMicros();
              setMenuSource({ x: Math.min(r.left, window.innerWidth - 280), y: r.bottom + 6, haut: r.top, micros: l });
            }}>
            <Icon name="mic" size={12} />
          </button>
          {boutonPage(e.session)}
          <span className="trx-ressort" style={{ flex: 1 }} />
          {/* tablette comprise : tout reste visible (la rangée passe à la ligne si besoin) */}
          <ChoixTaille taille={taille} onTaille={choisirTaille} />
          <button type="button" className="icon-btn sm" onClick={() => setPlein((v) => !v)} title={plein ? 'Quitter le plein écran (Échap)' : 'Plein écran (lecture à distance)'}><Icon name={plein ? 'x' : 'maximize'} size={13} /></button>
        </div>
        <LigneSuiviDiapos />
        {menuSource && <ContextMenu fermerAuDefilement={false} x={menuSource.x} y={menuSource.y} hautAncre={menuSource.haut} onClose={() => setMenuSource(null)} items={[
          ...menuSource.micros.map((m) => ({ label: (m.label === e.sourceLibelle ? '✓ ' : '') + m.label, icon: 'mic', onClick: async () => { const r = await changerSource({ source: 'micro', deviceId: m.deviceId }); if (!r.ok) setInfoSource(r.message); } })),
          { label: 'Onglet Chrome…', icon: 'ext', onClick: async () => { const r = await changerSource({ source: 'onglet' }); if (!r.ok) setInfoSource(r.message); } },
        ]} />}
        {infoSource && <div className="trx-info"><Icon name="alert" size={12} /> {infoSource} <button type="button" className="cd-ic" onClick={() => setInfoSource(null)}><Icon name="x" size={10} /></button></div>}
        {mcOuvert && <EditeurMotsCles termes={e.session.keyterms} onChange={changerMotsCles} onFermer={() => setMcOuvert(false)} />}
        {diar && <FiltreIntervenants session={e.session} filtre={filtre} setFiltre={setFiltre} onRenommer={ouvrirRenommage} />}
        <ListeTranscript lignes={lignes} keyterms={e.session.keyterms} taille={taille} live plein={plein}
          onNote={modifierNote} onSupprNote={supprimerNote} focusNoteId={focusNote} noms={nomsDirect} onRenommer={diar ? ouvrirRenommage : null}
          onPage={lienPage} vide={videPage} />
        <PiedSession session={e.session} titre={titre} filtre={filtre} />
        {!plein && <CarteCredits />}
        {bulleRenommer}
      </div>
    );
    return plein ? createPortal(corps, document.body) : corps;
  }

  /* ---- ancienne session en LECTURE ---- */
  if (lecture) {
    const corps = (
      <div className={'trx-panneau' + (plein ? ' plein' : '')}>
        {/* (22/10) UNE ligne : « ‹ Sessions · Mer. 21 oct. · 10:51 · 1 h 59 », le titre tronqué proprement ;
            en panneau étroit, les libellés des boutons s'abrègent (icône seule) avant tout retour à la ligne */}
        <div className="trx-barre trx-entete-lecture">
          <button type="button" className="btn ghost sm trx-retour" title="Retour aux sessions" onClick={() => { setLecture(null); setLectureForcee(false); setPlein(false); setSurCettePage(false); setDejaAilleurs(null); }}>
            <Icon name="chevL" size={13} /> <span className="trx-abr">Sessions</span>
          </button>
          <span className="trx-titre-lecture" title={`${dateCourte(lecture.startedAt)} · ${dureeLisible(lecture.durationS)}`}>{dateCourte(lecture.startedAt)} · {dureeLisible(lecture.durationS)}</span>
          {lecture.endedAt && dejaAilleurs !== lecture.id && (
            <button type="button" className="btn sm trx-reprendre-enr" disabled={sessionActive()} onClick={() => reprendreEnregistrement(lecture)}
              aria-label="Reprendre l’enregistrement"
              title={sessionActive() ? 'Une transcription est déjà en cours' : 'Reprendre l’enregistrement : la suite s’ajoute à cette session'}>
              <Icon name="mic" size={12} /> <span className="trx-abr">Reprendre</span>
            </button>
          )}
        </div>
        {dejaAilleurs === lecture.id && <div className="trx-info"><Icon name="alert" size={12} /> Déjà en cours sur un autre appareil — ouverte en lecture.</div>}
        <div className="trx-barre secondaire">
          {boutonPage(lecture)}
          <span className="trx-ressort" style={{ flex: 1 }} />
          <ChoixTaille taille={taille} onTaille={choisirTaille} />
          <button type="button" className="icon-btn sm" onClick={() => setPlein((v) => !v)} title={plein ? 'Quitter le plein écran (Échap)' : 'Plein écran'}><Icon name={plein ? 'x' : 'maximize'} size={13} /></button>
        </div>
        <ResumeCout session={lecture} />
        {lecture.endedAt && !(sessionActive() && lireEtat().session && lireEtat().session.id === lecture.id) && <BandeauRetranscrire session={lecture} onFait={(s) => { setLecture(s); recharger(); rafraichirSessionsPages(courseId); }} />}
        {avecIntervenants(lecture) && <FiltreIntervenants session={lecture} filtre={filtre} setFiltre={setFiltre} onRenommer={ouvrirRenommage} />}
        <ListeTranscript lignes={lignesSession(lecture).filter((l) => passeFiltre(l, filtre) && passePage(l))} keyterms={lecture.keyterms || []} taille={taille} live={false} plein={plein}
          noms={avecIntervenants(lecture) ? (n) => nomIntervenant(lecture, n) : null} onRenommer={avecIntervenants(lecture) ? ouvrirRenommage : null}
          onPage={lienPage} vide={videPage} />
        <PiedSession session={lecture} titre={titre} filtre={filtre} onRelier={lecture.endedAt && aDesDiapos(lecture) && !(sessionActive() && lireEtat().session && lireEtat().session.id === lecture.id) ? () => setRelier(lecture) : null} />
        {!plein && <CarteCredits />}
        {bulleRenommer}
        {relier && <FenetreRelier session={relier} onFermer={() => setRelier(null)} onApplique={(s) => { setRelier(null); setLecture(s); recharger(); rafraichirSessionsPages(courseId); }} />}
      </div>
    );
    return plein ? createPortal(corps, document.body) : corps;
  }

  /* ---- accueil : démarrer, reprendre, sessions passées ---- */
  const ailleurs = sessionActive() && e.courseId !== courseId;
  return (
    <div className="trx-accueil">
      <div className="trx-accueil-defile">
      {ailleurs ? (
        <div className="trx-info"><Icon name="mic" size={13} /> Une transcription tourne sur un autre cours ({mmss(e.secondes)}).
          <button type="button" className="btn sm" onClick={() => arreter()}>Arrêter</button></div>
      ) : (
        <button type="button" className="btn primary" style={{ width: '100%', justifyContent: 'center' }} onClick={onDemarrer} title="Transcrire le cours : démarrer une transcription en direct">
          <Icon name="mic" size={14} /> Transcrire le cours
        </button>
      )}
      {interrompue && !ailleurs && (
        <div className="trx-reprise">
          <div className="trx-reprise-titre"><Icon name="alert" size={13} /> Session interrompue</div>
          <div className="hint">{dateCourte(interrompue.startedAt)} · {interrompue.segments.length} lignes enregistrées, rien n’est perdu.</div>
          <div className="row" style={{ gap: 6, marginTop: 8 }}>
            <button type="button" className="btn sm primary" onClick={() => onReprendre(interrompue)}><Icon name="play" size={12} /> Reprendre</button>
            <button type="button" className="btn sm" onClick={() => setLecture(interrompue)}>Lire</button>
            <button type="button" className="btn sm ghost" onClick={async () => { await cloreSession(interrompue); recharger(); }}>Terminer</button>
          </div>
        </div>
      )}
      <div className="trx-sous-etiquette" style={{ marginTop: 16 }}>Sessions de ce cours</div>
      {sessions && sessions.filter((s) => s.endedAt).length === 0 && <div className="hint" style={{ padding: '6px 2px' }}>Aucune session pour l’instant.</div>}
      {(sessions || []).filter((s) => s.endedAt).map((s) => (
        <div key={s.id} className="trx-session" data-session={s.id} role="button" tabIndex={0} onClick={() => setLecture(s)} onKeyDown={(ev) => { if (ev.key === 'Enter') setLecture(s); }}>
          <Icon name="mic" size={13} />
          <div style={{ flex: 1, minWidth: 0 }}>
            <div className="trx-session-date">{dateCourte(s.startedAt)}</div>
            <div className="hint" style={{ fontSize: 11.5 }}>{dureeLisible(s.durationS)} · {s.segments.filter((x) => x.status !== 'gap').length} lignes{s.notes.length ? ` · ${s.notes.length} note${s.notes.length > 1 ? 's' : ''}` : ''}</div>
          </div>
          {!ailleurs && (
            <button type="button" className="cd-ic trx-session-reprendre" title="Reprendre l’enregistrement : la suite s’ajoute à cette session" aria-label="Reprendre l’enregistrement"
              onClick={(ev) => { ev.stopPropagation(); reprendreEnregistrement(s); }}><Icon name="mic" size={12} /></button>
          )}
          <button type="button" className="cd-ic" title="Supprimer cette session" onClick={(ev) => { ev.stopPropagation(); setASupprimer(s); }}><Icon name="trash" size={12} /></button>
        </div>
      ))}
      {aSupprimer && (
        <ConfirmModal title="Supprimer cette session ?" danger confirmLabel="Supprimer"
          body={`Transcript du ${dateCourte(aSupprimer.startedAt)} (${dureeLisible(aSupprimer.durationS)}). Une copie de sauvegarde est gardée sur cet appareil.`}
          onConfirm={async () => { await supprimerSession(aSupprimer); setASupprimer(null); recharger(); }}
          onCancel={() => setASupprimer(null)} />
      )}
      </div>
      <CarteCredits />
    </div>
  );
}

function dateCourte(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  const j = d.toLocaleDateString('fr-FR', { weekday: 'short', day: 'numeric', month: 'short' });
  return j.charAt(0).toUpperCase() + j.slice(1) + ' · ' + d.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
}
