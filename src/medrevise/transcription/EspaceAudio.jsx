/* (03/12, docs/compte-rendu-transcription-fiable.md) Réglages : espace occupé par l'audio local des transcriptions
   (transcription/audioLocal.js). La purge des plus de 30 jours (audio seulement, jamais le texte) est lancée à l'ouverture.
   (11/12, docs/compte-rendu-arrets-silencieux.md) + une ligne par session avec le drapeau « Protégé » : l'audio protégé
   n'est jamais purgé automatiquement. Posé tout seul sur toute session qui contient un trou ou un arrêt détecté. */
import { useEffect, useState, useCallback } from 'react';
import { espaceAudio, purgerAudio, protegerAudio, CONSERVATION_JOURS } from './audioLocal.js';
import { octetsLisibles } from './chaine.js';
import { getAll } from '../lib/storage.js';
import { protegerSessionsAvecTrous } from './fileRetranscription.js';

const dateCourte = (iso) => { try { return new Date(iso).toLocaleString('fr-FR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }); } catch (e) { return ''; } };

export function EspaceAudio() {
  const [e, setE] = useState(null);
  const [err, setErr] = useState(null);
  const [noms, setNoms] = useState({});
  const [ouvert, setOuvert] = useState(false);
  const relire = useCallback(() => espaceAudio().then(setE, (x) => setErr(String((x && x.message) || x))), []);
  useEffect(() => {
    let vivant = true;
    protegerSessionsAvecTrous().catch(() => {})
      .finally(() => purgerAudio().catch(() => {}).finally(() => espaceAudio().then((x) => { if (vivant) setE(x); }, (x) => { if (vivant) setErr(String((x && x.message) || x)); })));
    Promise.all([getAll('transcript_session').catch(() => []), getAll('fiches').catch(() => [])]).then(([ss, fs]) => {
      if (!vivant) return;
      const titres = new Map((fs || []).map((f) => [f.id, f.titre]));
      const m = {};
      for (const s of ss || []) if (s && s.kind === 'session') m[s.id] = { titre: titres.get(s.courseId) || 'Cours', debut: s.startedAt };
      setNoms(m);
    });
    return () => { vivant = false; };
  }, []);
  const h = e ? e.secondes / 3600 : 0;
  const liste = e && e.liste ? [...e.liste].sort((a, b) => (b.creeLe || 0) - (a.creeLe || 0)) : [];
  const nbProteges = liste.filter((x) => x.protege).length;
  const basculer = async (x) => { await protegerAudio(x.sessionId, !x.protege, x.protege ? null : 'Protégé à la main', { manuel: true }); relire(); };
  return (
    <div className="trx-espace-audio">
      <div className="trx-espace-ligne">
        <span className="trx-espace-valeur tnum">{err ? '—' : e ? octetsLisibles(e.octets) : '…'}</span>
        <span className="hint">{e ? `${e.sessions} session${e.sessions > 1 ? 's' : ''} · ${h >= 1 ? `${h.toFixed(1).replace('.', ',')} h` : `${Math.round(e.secondes / 60)} min`} d’audio${nbProteges ? ` · ${nbProteges} protégée${nbProteges > 1 ? 's' : ''}` : ''}` : err ? 'Base audio indisponible' : ''}</span>
      </div>
      <div className="hint">Tout l’audio des transcriptions est gardé sur cet appareil pour retranscrire les coupures. Il est supprimé automatiquement après {CONSERVATION_JOURS} jours, sauf l’audio <strong>protégé</strong> (posé tout seul sur une session qui a un trou ou un arrêt détecté) ; le texte, lui, est conservé.</div>
      {liste.length > 0 && (
        <div className="trx-audio-sessions">
          <button type="button" className="btn btn-ghost btn-sm trx-audio-sessions-bouton" onClick={() => setOuvert((v) => !v)} aria-expanded={ouvert}>
            {ouvert ? 'Masquer les sessions' : `Voir les sessions (${liste.length})`}
          </button>
          {ouvert && (
            <ul className="trx-audio-liste">
              {liste.map((x) => {
                const n = noms[x.sessionId];
                return (
                  <li key={x.sessionId} className="trx-audio-session" data-session={x.sessionId} data-protege={x.protege ? '1' : '0'}>
                    <div className="trx-audio-session-texte">
                      <span className="trx-audio-session-titre">{n ? n.titre : x.sessionId}</span>
                      <span className="hint">{n && n.debut ? dateCourte(n.debut) + ' · ' : ''}{Math.round(x.secondes / 60)} min · {octetsLisibles(x.octets)}{x.protege && x.raison ? ' · ' + x.raison : ''}</span>
                    </div>
                    <label className="trx-audio-protege">
                      <input type="checkbox" checked={x.protege} onChange={() => basculer(x)} />
                      <span>Protégé</span>
                    </label>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
