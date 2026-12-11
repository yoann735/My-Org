/* ============================================================
   MedRevise — PASSAGES NON TRANSCRITS (08/12/2026) : la partie PURE de retranscription.js (repérage des passages,
   page de chaque ligne, rangement du texte). Testée : tests/retranscription.
   ============================================================ */
import { nouvelIdSegment } from './sessions.js';
import { pageAuTemps } from './diapos/moteur.js';
import { pageHistoriqueAuTemps } from './historiquePages.js';

export const QUEUE_MIN_S = 90; // fin de session / avant une reprise : au-delà, de l'audio sans texte = un passage perdu
const MIN_S = 2;

const estFinal = (s) => s && s.status === 'final' && s.text;
/* (11/12, docs/compte-rendu-arrets-silencieux.md) DÉCODAGE CORRIGÉ. Avant cette date, la relecture de l'audio local
   rendait un son brouillé (décodeur Opus à 48 kHz lu comme du 16 kHz) : toutes les retranscriptions répondaient
   « aucune parole détectée ». Ces marques-là (sans `decodage`) ne valent rien : le passage est de nouveau proposé.
   Une retranscription faite avec le décodage corrigé porte `decodage: 2`. */
export const DECODAGE = 2;
export const estMarqueVideAncienne = (g) => !!g && g.status === 'gap' && g.retranscrit && !g.decodage && /aucune parole/i.test(g.text || '');
/** (11/12) confiance d'un segment à partir des mots Deepgram : { confiance: { moy, min }, motsFaibles: [{ m, c }] } (< 0,65) */
export const SEUIL_MOT_FAIBLE = 0.65;
export function confianceDesMots(mots) {
  const l = (mots || []).filter((w) => Number.isFinite(w && w.confidence));
  if (!l.length) return {};
  const r3 = (x) => Math.round(x * 1000) / 1000;
  return {
    confiance: { moy: r3(l.reduce((s, w) => s + w.confidence, 0) / l.length), min: r3(Math.min(...l.map((w) => w.confidence))) },
    motsFaibles: l.filter((w) => w.confidence < SEUIL_MOT_FAIBLE).map((w) => ({ m: w.punctuated_word || w.word, c: r3(w.confidence) })),
  };
}
const r2 = (x) => Math.round(x * 100) / 100;

function fusionnerPlages(l) {
  const t = l.filter((x) => x.t1 - x.t0 > 1e-6).sort((a, b) => a.t0 - b.t0);
  const r = [];
  for (const x of t) { const d = r[r.length - 1]; if (d && x.t0 <= d.t1 + 0.5) d.t1 = Math.max(d.t1, x.t1); else r.push({ t0: x.t0, t1: x.t1 }); }
  return r;
}
function intersecter(a, b) {
  const r = [];
  for (const x of a) for (const y of b) { const t0 = Math.max(x.t0, y.t0), t1 = Math.min(x.t1, y.t1); if (t1 > t0) r.push({ t0, t1 }); }
  return fusionnerPlages(r);
}
function soustraire(a, b) {
  let r = a.map((x) => ({ ...x }));
  for (const y of b) {
    const n = [];
    for (const x of r) {
      if (y.t1 <= x.t0 || y.t0 >= x.t1) { n.push(x); continue; }
      if (y.t0 > x.t0) n.push({ t0: x.t0, t1: y.t0 });
      if (y.t1 < x.t1) n.push({ t0: y.t1, t1: x.t1 });
    }
    r = n;
  }
  return r;
}

/** Les passages à retranscrire d'une session, limités à l'audio présent (`plages` : plagesAudio). Pur. */
export function trousARetranscrire(session, plages) {
  if (!session || !plages || !plages.length) return [];
  const segs = session.segments || [];
  const finals = segs.filter(estFinal);
  const finAvant = (t) => finals.reduce((m, s) => (s.t0 < t - 1e-6 ? Math.max(m, Math.min(s.t1, t)) : m), 0);
  const repriseAvant = (t) => segs.reduce((m, s) => (s.reprise && s.t0 <= t + 1e-6 ? Math.max(m, s.t0) : m), 0);
  const debutApres = (t) => finals.reduce((m, s) => (s.t0 >= t - 1e-6 ? Math.min(m, s.t0) : m), Infinity);
  const cands = [];
  for (const g of segs) {
    if (estMarqueVideAncienne(g)) cands.push({ t0: g.t0, t1: g.t1 });
    else if (g.status === 'gap' && !g.reprise && !g.retranscrit) {
      const a = Math.max(finAvant(g.t0), repriseAvant(g.t0));
      cands.push({ t0: a, t1: Math.max(g.t1, a) });
    } else if (g.status === 'uncertain') cands.push({ t0: g.t0, t1: g.t1 });
    else if (g.reprise) {
      const a = Math.max(finAvant(g.t0), repriseAvant(g.t0 - 1e-3));
      if (g.t0 - a > QUEUE_MIN_S) cands.push({ t0: a, t1: g.t0 });
    }
  }
  const finAudio = plages.reduce((m, p) => Math.max(m, p.t1), 0);
  const dernier = Math.max(finAvant(Infinity), repriseAvant(Infinity));
  if (finAudio - dernier > QUEUE_MIN_S) cands.push({ t0: dernier, t1: finAudio });
  // un passage s'arrête au premier texte validé qui le suit (jamais retranscrire par-dessus du texte)
  const bornes = cands.map((c) => ({ t0: c.t0, t1: Math.min(c.t1 > c.t0 ? c.t1 : c.t0, Math.max(c.t0, debutApres(c.t0 + 0.05))) }));
  const anciennes = segs.filter(estMarqueVideAncienne).map((g) => ({ t0: g.t0, t1: g.t1 }));
  const deja = soustraire((session.retranscrit || []).filter((x) => Array.isArray(x) && x.length === 2).map(([t0, t1]) => ({ t0, t1 })), anciennes);
  return soustraire(intersecter(fusionnerPlages(bornes), plages), deja).filter((x) => x.t1 - x.t0 >= MIN_S).map((x) => ({ t0: r2(x.t0), t1: r2(x.t1) }));
}

/** la page d'une ligne dite à l'instant t : diapo reconnue (suivi auto) › page du lecteur à cet instant › page de la
 *  dernière ligne validée avant. Pur. */
export function pagePourTemps(session, t) {
  const viaDiapos = session.diapos && session.diapos.length ? pageAuTemps(session.diapos)(t) : null;
  if (viaDiapos) return { page: viaDiapos.page, pageCle: viaDiapos.pageCle, doc: 'original' };
  const viaLecteur = session.pagesLecteur && session.pagesLecteur.length ? pageHistoriqueAuTemps(session.pagesLecteur, t) : null;
  if (viaLecteur) return viaLecteur;
  const avant = (session.segments || []).filter((s) => estFinal(s) && Number.isFinite(s.page) && s.t0 <= t).sort((a, b) => b.t0 - a.t0)[0];
  return avant ? { page: avant.page, pageCle: avant.pageCle ?? null, doc: avant.doc || 'original' } : {};
}

/** Les segments d'un résultat final Deepgram (`decalage` = instant de cours du premier échantillon envoyé). Pur. */
export function segmentsDuResultat(msg, decalage, { diarize = false } = {}) {
  const alt = msg && msg.channel && msg.channel.alternatives && msg.channel.alternatives[0];
  const texte = alt && (alt.transcript || '').trim();
  if (!alt || !texte) return [];
  const mots = alt.words || [];
  const t0 = decalage + (msg.start || 0), t1 = t0 + (msg.duration || 0);
  if (diarize && mots.length && mots.some((w) => w.speaker != null)) {
    const groupes = [];
    for (const w of mots) { const g = groupes[groupes.length - 1]; if (g && g.speaker === (w.speaker ?? null)) g.mots.push(w); else groupes.push({ speaker: w.speaker ?? null, mots: [w] }); }
    return groupes.map((g) => ({ t0: r2(decalage + g.mots[0].start), t1: r2(decalage + g.mots[g.mots.length - 1].end), text: g.mots.map((w) => w.punctuated_word || w.word).join(' '), speaker: g.speaker, ...confianceDesMots(g.mots) }));
  }
  return [{ t0: r2(mots.length ? decalage + mots[0].start : t0), t1: r2(t1), text: texte, ...confianceDesMots(mots) }];
}

/** Range le texte retranscrit d'un passage dans la session. Pur. `pageDe(t)` : page d'une ligne (défaut : pagePourTemps ;
 *  le direct passe la sienne, qui connaît les pages du lecteur pas encore rangées dans la session). */
export function fusionner(session, trou, nouveaux, { pageDe = null } = {}) {
  const dedans = (s) => s.t0 >= trou.t0 - 0.05 && s.t1 <= trou.t1 + 0.05;
  /* le passage peut n'être qu'un MORCEAU d'un long trou (retranscription par morceaux de 5 min) : un trou marqué qui
     déborde est rogné à ce qui reste hors du morceau (repris au morceau suivant) ; un texte incertain est remplacé si
     son milieu tombe dans le morceau */
  const gardes = [];
  for (const s of session.segments || []) {
    // (11/12) marque « aucune parole » de l'ancien décodage brouillé : remplacée par le résultat du décodage corrigé
    if (estMarqueVideAncienne(s) && s.t1 > trou.t0 + 0.05 && s.t0 < trou.t1 - 0.05) {
      if (s.t0 < trou.t0 - 0.05) gardes.push({ ...s, t1: trou.t0 });
      if (s.t1 > trou.t1 + 0.05) gardes.push({ ...s, id: s.t0 < trou.t0 - 0.05 ? nouvelIdSegment() : s.id, t0: trou.t1 });
      continue;
    }
    if (s.status === 'uncertain' && (dedans(s) || ((s.t0 + s.t1) / 2 >= trou.t0 && (s.t0 + s.t1) / 2 < trou.t1))) continue;
    if (s.status === 'gap' && !s.reprise && !s.retranscrit && s.t1 > trou.t0 && s.t0 < trou.t1) {
      if (s.t0 < trou.t0 - 0.05) gardes.push({ ...s, t1: trou.t0 });
      if (s.t1 > trou.t1 + 0.05) gardes.push({ ...s, id: s.t0 < trou.t0 - 0.05 ? nouvelIdSegment() : s.id, t0: trou.t1 });
      continue;
    }
    gardes.push(s);
  }
  const page = pageDe || ((t) => pagePourTemps(session, t));
  const ajout = nouveaux.map((n) => ({ id: nouvelIdSegment(), ...n, status: 'final', retranscrit: true, decodage: DECODAGE, ...page(n.t0) }));
  if (!ajout.length) ajout.push({ id: nouvelIdSegment(), t0: trou.t0, t1: trou.t1, text: 'Passage retranscrit : aucune parole détectée', status: 'gap', retranscrit: true, decodage: DECODAGE });
  const segments = [...gardes, ...ajout].map((s, i) => [s, i]).sort((a, b) => (a[0].t0 - b[0].t0) || (a[1] - b[1])).map(([s]) => s);
  return { ...session, segments, retranscrit: [...(session.retranscrit || []), [trou.t0, trou.t1]] };
}


/** découpe un passage en morceaux d'au plus 300 s (5 min) (le dernier n'est jamais minuscule) */
export function decouper(trou, max = 300) {
  const d = trou.t1 - trou.t0, n = Math.max(1, Math.ceil(d / max - 0.1)), pas = d / n;
  return Array.from({ length: n }, (_, i) => ({ t0: trou.t0 + i * pas, t1: i === n - 1 ? trou.t1 : trou.t0 + (i + 1) * pas }));
}

