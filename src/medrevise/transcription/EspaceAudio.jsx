/* (03/12, docs/compte-rendu-transcription-fiable.md) Réglages : espace occupé par l'audio local des transcriptions
   (transcription/audioLocal.js). Lecture seule ; la purge des plus de 30 jours (audio seulement, jamais le texte) est
   lancée à l'ouverture. */
import { useEffect, useState } from 'react';
import { espaceAudio, purgerAudio, CONSERVATION_JOURS } from './audioLocal.js';
import { octetsLisibles } from './chaine.js';

export function EspaceAudio() {
  const [e, setE] = useState(null);
  const [err, setErr] = useState(null);
  useEffect(() => {
    let vivant = true;
    purgerAudio().catch(() => {}).finally(() => espaceAudio().then((x) => { if (vivant) setE(x); }, (x) => { if (vivant) setErr(String((x && x.message) || x)); }));
    return () => { vivant = false; };
  }, []);
  const h = e ? e.secondes / 3600 : 0;
  return (
    <div className="trx-espace-audio">
      <div className="trx-espace-ligne">
        <span className="trx-espace-valeur tnum">{err ? '—' : e ? octetsLisibles(e.octets) : '…'}</span>
        <span className="hint">{e ? `${e.sessions} session${e.sessions > 1 ? 's' : ''} · ${h >= 1 ? `${h.toFixed(1).replace('.', ',')} h` : `${Math.round(e.secondes / 60)} min`} d’audio` : err ? 'Base audio indisponible' : ''}</span>
      </div>
      <div className="hint">Tout l’audio des transcriptions est gardé sur cet appareil pour retranscrire les coupures. Il est supprimé automatiquement après {CONSERVATION_JOURS} jours ; le texte, lui, est conservé.</div>
    </div>
  );
}
