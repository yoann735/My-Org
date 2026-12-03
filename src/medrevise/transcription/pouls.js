/* ============================================================
   MedRevise — TRANSCRIPTION EN DIRECT : LE POULS (03/12/2026, docs/compte-rendu-transcription-fiable.md)

   Une horloge de 500 ms tenue par un Web Worker dédié. Chrome ralentit les minuteries de la PAGE quand l'onglet est
   caché (1 par seconde, puis 1 par minute après 5 min), pas celles d'un Worker : le KeepAlive, les chiens de garde
   (ouverture bloquée, Deepgram muet, capture muette), l'échéance de reconnexion et les pastilles en dépendent donc
   sans dépendre de la page — ni des blocs audio, qui s'arrêtent justement quand la capture lâche.
   Si le Worker ne peut pas être créé (navigateur ancien), repli sur setInterval de la page.
   ============================================================ */

const CODE = `let id = null;
onmessage = (e) => {
  if (e.data === 'go' && id == null) id = setInterval(() => postMessage(Date.now()), 500);
  if (e.data === 'stop' && id != null) { clearInterval(id); id = null; }
};`;

let worker = null;
let repli = null;
let fn = null;

/** Démarre le pouls : `surTic(now)` toutes les 500 ms. Un seul pouls à la fois. */
export function demarrerPouls(surTic) {
  fn = surTic;
  if (worker || repli) return;
  try {
    const url = URL.createObjectURL(new Blob([CODE], { type: 'application/javascript' }));
    worker = new Worker(url);
    URL.revokeObjectURL(url);
    worker.onmessage = () => { if (fn) fn(Date.now()); };
    worker.postMessage('go');
  } catch (e) {
    worker = null;
    repli = setInterval(() => { if (fn) fn(Date.now()); }, 500);
  }
}

export function arreterPouls() {
  fn = null;
  if (worker) { try { worker.postMessage('stop'); worker.terminate(); } catch (e) { /* déjà arrêté */ } worker = null; }
  if (repli) { clearInterval(repli); repli = null; }
}

export const poulsActif = () => !!(worker || repli);
