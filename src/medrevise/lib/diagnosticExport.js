/* ============================================================
   MedRevise — EXPORT DE DIAGNOSTIC (v1.2 de l'apprentissage des flashcards, 10/10/2026).

   Pourquoi : expliquer un écart de compteurs entre deux appareils
   (docs/diagnostic-divergence-apprentissage.md) a demandé de copier l'IndexedDB à la main, et
   restait impossible sur le téléphone — la séance en cours vit dans `meta` (local), que la
   sauvegarde (lib/backupExport.js, stores syncables seulement) ne contient pas.

   Contenu : chaque carte avec ses champs d'état (pas le contenu complet : recto tronqué), la
   séance du jour sauvegardée (`meta.seanceFC`) et les migrations, le plan du jour recalculé (ids),
   l'empreinte « à jour avec le cloud » (lib/syncStatus.js), l'heure, la date et le fuseau de
   l'appareil.

   STRICTEMENT EN LECTURE, comme backupExport.js : aucune écriture IndexedDB, aucun put/queuePush,
   aucune synchro. Seul appel réseau : la lecture du cloud faite par comparerAuCloud() (GET).
   ============================================================ */
import { getAll, getMeta, getReglagesFC } from './storage.js';
import { comparerAuCloud } from './syncStatus.js';
import { todayISO } from './sm2.js';
import { index, isFicheScheduled, nextDate } from './planning.js';
import { estFlashcardJ, planDuJour, reglagesFC } from './apprentissageFC.js';
import { compteJournal, idsEnAttente, fileEnvoiLecture, lireEntrees } from '../journal/journal.js';
import { lireAuServeur } from '../journal/synchro.js';
import { collecterEnAttente } from './etatSynchro.js';
import { classerContreServeur } from './confirmationServeur.js';
import { supabase, SYNC_ENABLED } from '../data/supabaseClient.js';
import { deliverFile, formatOctets } from './backupExport.js';
import { journalSuivi, lireSuivi } from '../transcription/diapos/suivi.js';
import { journalChaine } from '../transcription/chaine.js';
import { lireChaine, mesuresChaine } from '../transcription/engine.js';
import { espaceAudio } from '../transcription/audioLocal.js';
import { resumeJournaux, lireJournal } from '../transcription/journalSession.js';

export const DIAGNOSTIC_SCHEMA = 'medrevise-diagnostic/1';

const pad = (n) => String(n).padStart(2, '0');
const texte = (v, n = 80) => String(v == null ? '' : v).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n);

/** Construit l'objet de diagnostic. LECTURE SEULE. */
export async function construireDiagnostic() {
  const maintenant = new Date();
  const today = todayISO();
  const [sources, matieres, fiches, questions, reglages] = await Promise.all([
    getAll('sources'), getAll('matieres'), getAll('fiches'), getAll('questions'), getReglagesFC(),
  ]);
  const db = { sources: sources || [], matieres: matieres || [], fiches: fiches || [], questions: questions || [] };
  const ix = index(db);
  const planifiee = (q) => isFicheScheduled(db, ix.fById[q.ficheId], ix);

  const cartes = db.questions.map((q) => {
    const f = ix.fById[q.ficheId] || {};
    const m = ix.mById[f.matiereId] || {};
    const h = q.historique || [];
    return {
      id: q.id, type: q.type, ficheId: q.ficheId || null,
      cours: f.titre || f.title || f.nom || null, matiere: m.nom || m.name || null,
      recto: texte(q.recto || q.question),
      planifiee: planifiee(q),
      // champs de l'ancien mode Apprentissage (plus lus depuis l'étape 2 FSRS) + trace de conversion
      learnState: q.learnState ?? null, conversionApprentissage: q.conversionApprentissage ?? null,
      fsrs: estFlashcardJ(q) ? (q.fsrs ? { ...q.fsrs, base: undefined } : null) : undefined,
      lastSeenAt: q.lastSeenAt ?? null,
      dueDate: q.dueDate ?? null, prochaineDate: nextDate(q), intervalDays: q.intervalDays ?? null,
      skippedOn: q.skippedOn ?? null, termine: !!q.termine,
      notationsJ: h.length, derniereNotation: h.length ? h[h.length - 1] : null,
      updatedAt: q.updatedAt ?? null,
    };
  });

  const fc = db.questions.filter((q) => estFlashcardJ(q) && planifiee(q));
  const plan = planDuJour(fc, today, nextDate);
  const ids = (l) => l.map((q) => q.id);

  const [seance, mesures, migrations, migV1, migV11, conversion, journalN, journalAttente] = await Promise.all([
    getMeta('seanceFC'), getMeta('seanceFC.mesures'), getMeta('migrations'),
    getMeta('migration.apprentissage-flashcards-v1'), getMeta('migration.apprentissage-flashcards-v1.1'),
    getMeta('migration.conversion-apprentissage-v1'), compteJournal().catch(() => null), idsEnAttente().catch(() => []),
  ]);

  let cloud;
  try {
    const c = await comparerAuCloud();
    cloud = {
      statut: c.statut, empreinteCloud: c.hash || null, empreinteLocale: c.hashLocal || (c.local && c.local.hash) || null,
      enregistrementsCloud: c.n ?? null, enregistrementsLocaux: c.local ? c.local.n : null,
      ecarts: c.ecarts ?? null, aTirer: c.aTirer ?? null, aPousser: c.aPousser ?? null, divergents: c.divergents ?? null,
      enAttente: c.enAttente ?? null, exemples: c.exemples || [], cause: c.cause || null,
    };
  } catch (e) { cloud = { statut: 'erreur', message: String((e && e.message) || e) }; }

  /* (19/11, docs/compte-rendu-74-en-attente.md) CHAQUE élément en attente, avec son type, sa date, ses tentatives, sa
     raison — et, pour le journal, son classement d'après le serveur RELU (lecture seule) : identique (faux en attente),
     absent (vraiment non envoyé), different (autre version sous le même id). Plus jamais un « 74 » sans détail. */
  let enAttenteDetail = null;
  try { enAttenteDetail = (await collecterEnAttente({ avecCloud: true })).elements; } catch (e) { enAttenteDetail = { erreur: String((e && e.message) || e) }; }
  let fileJournal = null;
  try {
    const file = await fileEnvoiLecture();
    const entrees = await lireEntrees(file.filter((f) => !f.orpheline).map((f) => f.id));
    let classe = null;
    if (SYNC_ENABLED && supabase && entrees.length) {
      const lu = await lireAuServeur(supabase, entrees.map((e) => e.id));
      if (!lu.erreur) {
        const c = classerContreServeur('journal', entrees, lu.lignes, (x) => x.id);
        classe = new Map(); for (const k of Object.keys(c)) for (const e of c[k]) classe.set(e.id, k);
      }
    }
    fileJournal = file.map((f) => ({ ...f, serveur: classe ? classe.get(f.id) || (f.orpheline ? 'orpheline' : null) : 'illisible' }));
  } catch (e) { fileJournal = { erreur: String((e && e.message) || e) }; }

  const tz = (() => { try { return Intl.DateTimeFormat().resolvedOptions().timeZone; } catch (e) { return null; } })();
  const espaceLu = await espaceAudio().catch((e) => ({ erreur: String((e && e.message) || e) }));
  /* (11/12, docs/compte-rendu-arrets-silencieux.md) journaux de la chaîne GARDÉS par session (relus après rechargement) :
     taille de chacun, et le contenu complet des 3 plus récents */
  const journauxGardes = await (async () => {
    try {
      const resume = await resumeJournaux();
      const recents = [];
      for (const r of resume.slice(0, 3)) recents.push({ sessionId: r.sessionId, evenements: (await lireJournal(r.sessionId)).map((x) => ({ ...x, t: new Date(x.t).toISOString() })) });
      return { resume: resume.map((r) => ({ ...r, debut: Number.isFinite(r.debut) ? new Date(r.debut).toISOString() : null, fin: r.fin ? new Date(r.fin).toISOString() : null })), recents };
    } catch (e) { return { erreur: String((e && e.message) || e) }; }
  })();
  return {
    schema: DIAGNOSTIC_SCHEMA,
    appareil: {
      maintenant: maintenant.toISOString(),
      heureLocale: maintenant.toLocaleString('fr-FR'),
      jour: today, fuseau: tz, decalageMinutes: -maintenant.getTimezoneOffset(),
      hote: typeof location !== 'undefined' ? location.host : null,
      userAgent: typeof navigator !== 'undefined' ? navigator.userAgent : null,
      ecran: typeof window !== 'undefined' ? { largeur: window.innerWidth, hauteur: window.innerHeight } : null,
      build: typeof document !== 'undefined' ? [...document.querySelectorAll('script[src]')].map((s) => s.getAttribute('src')).filter((s) => /assets\//.test(s)) : [],
    },
    reglagesFC: { brut: reglages, effectifs: reglagesFC(reglages) },
    planDuJour: { compteurs: { dues: plan.dues.length }, dues: ids(plan.dues) },
    journal: { entrees: journalN, enAttente: journalAttente.length, file: fileJournal },
    enAttente: enAttenteDetail,
    seanceEnregistree: seance || null,
    mesuresSeance: mesures || [],
    migrations: { appliquees: migrations || [], apprentissageV1: migV1 || null, apprentissageV11: migV11 || null, conversionApprentissage: conversion || null },
    cloud,
    compteurs: { cartes: cartes.length, flashcards: cartes.filter((c) => c.type === 'flashcard').length },
    cartes,
    /* (26/11, docs/compte-rendu-suivi-diapos-continu-et-defilement.md) suivi automatique des diapos : état et journal
       horodaté des analyses (heure, page retenue, score, raison d'un arrêt ou d'une relance) — aucune image */
    suiviDiapos: (() => {
      try {
        const e = lireSuivi();
        const h = (t) => (t ? new Date(t).toISOString() : null);
        return {
          etat: { disponible: e.disponible, actif: e.actif, statut: e.statut, raison: e.raison, page: e.page, nonReconnue: e.nonReconnue, changements: e.changements, verifieeA: h(e.verifieeA), imageA: h(e.imageA) },
          journal: journalSuivi.map((x) => ({ ...x, t: h(x.t), ...(x.tVerif != null ? { tVerif: h(x.tVerif) } : {}), ...(x.tImage != null ? { tImage: h(x.tImage) } : {}), ...(x.tChangement != null ? { tChangement: h(x.tChangement) } : {}) })),
        };
      } catch (err) { return { erreur: String((err && err.message) || err) }; }
    })(),
    /* (03/12, docs/compte-rendu-transcription-fiable.md) transcription en direct : journal horodaté de toute la chaîne
       (son, capture, WebSocket, KeepAlive, jeton, reconnexions, erreurs Deepgram, bilans de 10 s, sauvegarde) — aucun jeton */
    transcriptionChaine: (() => {
      try {
        const m = mesuresChaine();
        return {
          pastilles: lireChaine().pastilles,
          mesures: { phase: m.phase, capture: m.capture, ws: m.ws, reconnexions: m.reconnexions.length, service: m.service, audio: m.audio, sauvegarde: m.sauvegarde, garde: m.garde, rattrapage: m.rattrapage, journal: m.journal },
          audioLocal: espaceLu,
          journal: journalChaine.map((x) => ({ ...x, t: new Date(x.t).toISOString() })),
          journauxGardes,
        };
      } catch (err) { return { erreur: String((err && err.message) || err) }; }
    })(),
  };
}

/** Bouton « Exporter un diagnostic » (Réglages → Synchronisation, accueil mobile). Ne lève jamais. */
export async function exporterDiagnostic() {
  try {
    const d = await construireDiagnostic();
    const blob = new Blob([JSON.stringify(d, null, 1)], { type: 'application/json' });
    const t = new Date();
    const h = (d.appareil.hote || 'local').replace(/[^a-zA-Z0-9.-]+/g, '-');
    const nom = `medrevise-diagnostic-${h}-${t.getFullYear()}-${pad(t.getMonth() + 1)}-${pad(t.getDate())}-${pad(t.getHours())}h${pad(t.getMinutes())}.json`;
    const via = await deliverFile(blob, nom);
    if (via === 'annule') return { ok: false, message: 'Enregistrement annulé — rien n’a été modifié.' };
    const p = d.planDuJour.compteurs;
    return { ok: true, nom, message: `Diagnostic exporté (${formatOctets(blob.size)}) : ${d.compteurs.cartes} cartes · plan du jour ${p.dues} carte${p.dues > 1 ? 's' : ''} · empreinte ${d.cloud.empreinteCloud || d.cloud.statut}. Fichier : ${nom}` };
  } catch (e) {
    return { ok: false, message: 'Export impossible : ' + String((e && e.message) || e) + '. Aucune donnée n’a été modifiée.' };
  }
}
