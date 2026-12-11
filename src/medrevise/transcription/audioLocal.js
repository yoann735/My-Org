/* ============================================================
   MedRevise — TRANSCRIPTION EN DIRECT : ENREGISTREMENT LOCAL DE L'AUDIO
   (03/12/2026, docs/compte-rendu-transcription-fiable.md)

   POURQUOI. Aucun mot perdu : tout l'audio d'une session est gardé sur l'appareil, en morceaux compressés horodatés
   (instant de cours), quelle que soit la source (micro, onglet, son du Mac : ce sont les MÊMES blocs PCM du pipeline
   unique, audio.js). Après une coupure, le moteur relit ici l'audio du trou et le renvoie à Deepgram : le texte manquant
   est retranscrit et rangé à sa place. La mémoire vive n'en garde que 2 min (engine.js#tampon).

   FORMAT. Base IndexedDB SÉPARÉE (`medrevise-audio`) : rien dans la base de l'app ni dans la synchro (l'audio ne quitte
   jamais l'appareil). Store `morceaux` : { id, sessionId, t0, t1, codec, paquets[] | data, octets, creeLe } — un morceau
   ≈ 10 s. Store `sessions` : { sessionId, octets, secondes, codec, creeLe, majLe } (espace affiché dans les Réglages).
   - Opus 24 kb/s par WebCodecs (AudioEncoder, Chrome/Edge, Android, Safari récent) : ≈ 11 Mo par heure (mesuré au banc) ;
   - sinon µ-law 8 bits (G.711) : ≈ 58 Mo par heure, décodage trivial, partout.

   CONSERVATION. 30 jours, puis suppression AUTOMATIQUE de l'audio seulement — jamais du texte, qui vit dans une autre
   base (transcript_session). Purge au démarrage d'une transcription et à l'ouverture des Réglages.
   (11/12, docs/compte-rendu-arrets-silencieux.md) SAUF l'audio « protégé » : un drapeau par session (store `sessions`,
   champ `protege`), posé à la main dans Réglages › Audio des transcriptions, ou automatiquement sur toute session qui
   contient un trou ou un arrêt détecté — jamais purgé automatiquement.

   DÉCODAGE (11/12, cause des « aucune parole détectée ») : le décodeur Opus de Chrome rend TOUJOURS du 48 kHz (960
   échantillons par paquet de 20 ms), quel que soit le `sampleRate` demandé. L'ancien `lireAudio` posait ces 960
   échantillons comme s'ils étaient à 16 kHz : chaque paquet de 20 ms devenait 60 ms écrasées par le suivant → un son
   au niveau normal mais inintelligible, que Deepgram rendait vide. On ré-échantillonne désormais selon `ad.sampleRate`.
   ============================================================ */

export const SR = 16000;
const BLOC = 1600; // 100 ms
const MORCEAU_S = 10;
export const CONSERVATION_JOURS = 30;
const BASE = 'medrevise-audio';
/* (11/12) audio des 6 sessions de décembre à garder pour le diagnostic des arrêts silencieux et le banc (demande de
   Yoann) : protégé dès le premier lancement de cette version, avant toute purge. */
export const SESSIONS_PROTEGEES_INITIALES = {
  tsmxeebdxmv50f: 'Arrêt silencieux (Biochimie 2 2, 08/12)',
  tsmxep2iq49vvl: 'Arrêt silencieux (Les tissus cartilagineux, 08/12)',
  tsmxg4coilk8dc: 'Arrêt silencieux (TD bio, 09/12)',
  tsmxeio7zwvohy: 'Extrait du banc (3 4 Muscles du pied, 08/12)',
  tsmxfzip7i1vdl: 'Extrait du banc (Biochimie 2 3, 09/12)',
  tsmxerj0iv82tj: 'Extrait du banc (Les tissus osseux, 08/12)',
};

/* ---------------- IndexedDB minimal ---------------- */
let dbP = null;
function db() {
  if (dbP) return dbP;
  dbP = new Promise((ok, ko) => {
    if (typeof indexedDB === 'undefined') { ko(new Error('IndexedDB indisponible')); return; }
    const r = indexedDB.open(BASE, 2);
    r.onupgradeneeded = () => {
      const d = r.result;
      if (!d.objectStoreNames.contains('morceaux')) {
        const m = d.createObjectStore('morceaux', { keyPath: 'id' });
        m.createIndex('session_t0', ['sessionId', 't0']);
        m.createIndex('cree', 'creeLe');
      }
      if (!d.objectStoreNames.contains('sessions')) d.createObjectStore('sessions', { keyPath: 'sessionId' });
      // (11/12, v2) journal de la chaîne par session (journalSession.js), compressé
      if (!d.objectStoreNames.contains('journaux')) d.createObjectStore('journaux', { keyPath: 'id' }).createIndex('session', 'sessionId');
    };
    r.onsuccess = () => { const d = r.result; d.onversionchange = () => { d.close(); dbP = null; }; ok(d); };
    r.onerror = () => { dbP = null; ko(r.error || new Error('ouverture de la base audio impossible')); };
    r.onblocked = () => { /* une autre fenêtre tient une ancienne version : on attend */ };
  });
  return dbP;
}
export const baseAudio = () => db();
const req = (r) => new Promise((ok, ko) => { r.onsuccess = () => ok(r.result); r.onerror = () => ko(r.error); });
const fin = (tx) => new Promise((ok, ko) => { tx.oncomplete = () => ok(); tx.onerror = () => ko(tx.error); tx.onabort = () => ko(tx.error || new Error('transaction annulée')); });

/* ---------------- codecs ---------------- */
const OPUS = { codec: 'opus', sampleRate: SR, numberOfChannels: 1, bitrate: 24000 };
let opusOk = null;
export async function opusDisponible() {
  if (opusOk != null) return opusOk;
  try {
    opusOk = typeof AudioEncoder !== 'undefined' && typeof AudioDecoder !== 'undefined'
      && !!(await AudioEncoder.isConfigSupported(OPUS)).supported
      && !!(await AudioDecoder.isConfigSupported({ codec: 'opus', sampleRate: SR, numberOfChannels: 1 })).supported;
  } catch (e) { opusOk = false; }
  return opusOk;
}
function versMulaw(v) {
  const BIAS = 0x84, CLIP = 32635;
  let sign = (v >> 8) & 0x80; if (sign) v = -v; if (v > CLIP) v = CLIP; v += BIAS;
  let exp = 7; for (let m = 0x4000; (v & m) === 0 && exp > 0; m >>= 1) exp--;
  const man = (v >> (exp + 3)) & 0x0f;
  return ~(sign | (exp << 4) | man) & 0xff;
}
function depuisMulaw(u) {
  u = ~u & 0xff;
  const sign = u & 0x80, exp = (u >> 4) & 0x07, man = u & 0x0f;
  let v = ((man << 3) + 0x84) << exp; v -= 0x84;
  return sign ? -v : v;
}

/* ---------------- enregistrement d'une session ---------------- */
/**
 * @param {string} sessionId
 * @param {{ onEtat?: (e: { octets, secondes, echec }) => void, onJournal?: (k, champs) => void }} o
 */
export async function ouvrirEnregistrement(sessionId, { onEtat = null, onJournal = null } = {}) {
  const codec = (await opusDisponible()) ? 'opus' : 'mulaw';
  const etat = { octets: 0, secondes: 0, echec: null, codec };
  try {
    const d = await db();
    const s = await req(d.transaction('sessions').objectStore('sessions').get(sessionId));
    if (s) { etat.octets = s.octets || 0; etat.secondes = s.secondes || 0; }
  } catch (e) { etat.echec = { t: Date.now(), message: String((e && e.message) || e) }; }
  let courant = null; // morceau en cours { t0, t1, paquets[] | octetsMulaw[] }
  let enc = null;
  let ferme = false;
  const signaler = () => { if (onEtat) try { onEtat({ ...etat }); } catch (e) { /* UI */ } };
  const echec = (e) => { etat.echec = { t: Date.now(), message: String((e && (e.name ? e.name + ' : ' : '') + (e.message || '')) || e).slice(0, 160) }; onJournal && onJournal('audio-local-echec', { message: etat.echec.message }); signaler(); };

  let ecriture = Promise.resolve();
  const ecrire = (m) => {
    ecriture = ecriture.then(async () => {
      try {
        const d = await db();
        const tx = d.transaction(['morceaux', 'sessions'], 'readwrite');
        const now = Date.now();
        const rec = codec === 'opus'
          ? { id: `${sessionId}:${m.t0.toFixed(2)}`, sessionId, t0: m.t0, t1: m.t1, codec, paquets: m.paquets, octets: m.octets, creeLe: now }
          : { id: `${sessionId}:${m.t0.toFixed(2)}`, sessionId, t0: m.t0, t1: m.t1, codec, data: m.data, octets: m.octets, creeLe: now };
        tx.objectStore('morceaux').put(rec);
        etat.octets += m.octets; etat.secondes += m.t1 - m.t0;
        const ss = tx.objectStore('sessions');
        const ancien = await req(ss.get(sessionId));
        ss.put({ ...(ancien || {}), sessionId, codec, octets: etat.octets, secondes: Math.round(etat.secondes * 10) / 10, creeLe: (ancien && ancien.creeLe) || now, majLe: now });
        await fin(tx);
        etat.echec = null;
        signaler();
      } catch (e) { echec(e); }
    });
    return ecriture;
  };

  const vider = () => {
    if (!courant || courant.t1 <= courant.t0) return Promise.resolve();
    const m = courant; courant = null;
    if (codec === 'mulaw') { const data = new Uint8Array(m.bouts.reduce((s, b) => s + b.length, 0)); let o = 0; m.bouts.forEach((b) => { data.set(b, o); o += b.length; }); m.data = data.buffer; m.octets = data.length; delete m.bouts; }
    return ecrire(m);
  };

  if (codec === 'opus') {
    try {
      enc = new AudioEncoder({
        output: (chunk) => {
          const data = new Uint8Array(chunk.byteLength); chunk.copyTo(data);
          const t = chunk.timestamp / 1e6, d = (chunk.duration || 20000) / 1e6;
          if (!courant) courant = { t0: t, t1: t, paquets: [], octets: 0 };
          courant.paquets.push({ ts: chunk.timestamp, du: chunk.duration || 20000, d: data.buffer });
          courant.octets += data.length; courant.t1 = Math.max(courant.t1, t + d);
          if (courant.t1 - courant.t0 >= MORCEAU_S) vider();
        },
        error: (e) => echec(e),
      });
      enc.configure(OPUS);
    } catch (e) { echec(e); enc = null; }
  }

  return {
    codec,
    lireEtat: () => ({ ...etat }),
    /** un bloc PCM16 de 100 ms à l'instant de cours `t0` (s) */
    ajouter(t0, pcm) {
      if (ferme) return;
      try {
        const i16 = new Int16Array(pcm);
        if (codec === 'opus') {
          if (!enc || enc.state !== 'configured') return;
          const data = new Int16Array(i16); // copie : le bloc part aussi au WebSocket
          enc.encode(new AudioData({ format: 's16', sampleRate: SR, numberOfFrames: data.length, numberOfChannels: 1, timestamp: Math.round(t0 * 1e6), data }));
        } else {
          const u = new Uint8Array(i16.length); for (let i = 0; i < i16.length; i++) u[i] = versMulaw(i16[i]);
          if (!courant) courant = { t0, t1: t0, bouts: [], octets: 0 };
          if (Math.abs(t0 - courant.t1) > 0.05) { vider(); courant = { t0, t1: t0, bouts: [], octets: 0 }; } // discontinuité
          courant.bouts.push(u); courant.t1 = t0 + i16.length / SR;
          if (courant.t1 - courant.t0 >= MORCEAU_S) vider();
        }
      } catch (e) { echec(e); }
    },
    /** tout ce qui est en cours d'encodage est écrit (pause, coupure : l'audio du trou doit être relisible) */
    async vider() {
      try { if (enc && enc.state === 'configured') await enc.flush(); } catch (e) { echec(e); }
      await vider(); await ecriture;
    },
    async fermer() {
      if (ferme) return;
      try { if (enc && enc.state === 'configured') await enc.flush(); } catch (e) { /* fin de session */ }
      ferme = true;
      await vider(); await ecriture;
      try { if (enc) enc.close(); } catch (e) { /* déjà fermé */ }
    },
  };
}

/** (11/12) Ramène un bloc décodé à 16 kHz. Le décodeur Opus de Chrome rend du 48 kHz quel que soit le `sampleRate`
 *  demandé : moyenne des échantillons de chaque intervalle (passe-bas grossier, le même que la capture, audio.js). */
export function reechantillonner(f, sr) {
  if (!sr || sr === SR) return f;
  const r = sr / SR, n = Math.floor(f.length / r + 1e-6), o = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const a = Math.floor(i * r + 1e-6), b = Math.min(f.length, Math.max(a + 1, Math.floor((i + 1) * r + 1e-6)));
    let x = 0; for (let k = a; k < b; k++) x += f[k];
    o[i] = x / (b - a);
  }
  return o;
}

/** (11/12) Décode UN morceau seul (nouveau décodeur) : { secondes, rmsDb, sampleRateDecodeur } — preuve qu'un morceau est
 *  lisible indépendamment des autres (banc, diagnostic). */
export async function verifierMorceau(m) {
  if (m.codec !== 'opus') { const u = new Uint8Array(m.data); let sq = 0; for (let i = 0; i < u.length; i++) { const v = depuisMulaw(u[i]) / 32768; sq += v * v; } return { secondes: u.length / SR, rmsDb: 10 * Math.log10(sq / Math.max(1, u.length) + 1e-12), sampleRateDecodeur: SR }; }
  let n = 0, sq = 0, srDec = null;
  await new Promise((ok, ko) => {
    const dec = new AudioDecoder({ output: (ad) => { try { srDec = ad.sampleRate; const f = reechantillonner((() => { const x = new Float32Array(ad.numberOfFrames); ad.copyTo(x, { planeIndex: 0, format: 'f32-planar' }); return x; })(), ad.sampleRate); n += f.length; for (let i = 0; i < f.length; i++) sq += f[i] * f[i]; } finally { ad.close(); } }, error: ko });
    dec.configure({ codec: 'opus', sampleRate: SR, numberOfChannels: 1 });
    for (const p of m.paquets) dec.decode(new EncodedAudioChunk({ type: 'key', timestamp: p.ts, duration: p.du, data: p.d }));
    dec.flush().then(() => { dec.close(); ok(); }, ko);
  });
  return { secondes: n / SR, rmsDb: 10 * Math.log10(sq / Math.max(1, n) + 1e-12), sampleRateDecodeur: srDec };
}

/** (11/12) les morceaux d'une session (banc, diagnostic) */
export async function morceauxDeSession(sessionId) {
  const d = await db();
  return req(d.transaction('morceaux').objectStore('morceaux').index('session_t0').getAll(IDBKeyRange.bound([sessionId, -Infinity], [sessionId, Infinity])));
}

/**
 * Relit l'audio de [a, b) (instants de cours, s) d'une session en blocs PCM16 de 100 ms contigus { t0, pcm }.
 * Les instants non enregistrés sont rendus en silence (la contiguïté compte : Deepgram date ses mots par rapport au
 * premier échantillon envoyé). Rend [] si rien n'est enregistré sur l'intervalle.
 */
export async function lireAudio(sessionId, a, b) {
  if (!(b > a)) return [];
  const d = await db();
  const morceaux = await req(d.transaction('morceaux').objectStore('morceaux').index('session_t0').getAll(IDBKeyRange.bound([sessionId, a - MORCEAU_S * 2], [sessionId, b])));
  const utiles = morceaux.filter((m) => m.t1 > a && m.t0 < b).sort((x, y) => x.t0 - y.t0);
  if (!utiles.length) return [];
  const n = Math.round((b - a) * SR);
  const sortie = new Int16Array(n);
  const poser = (t, f32) => { let k = Math.round((t - a) * SR); for (let i = 0; i < f32.length; i++, k++) { if (k >= 0 && k < n) { const v = Math.max(-1, Math.min(1, f32[i])); sortie[k] = v < 0 ? v * 0x8000 : v * 0x7fff; } } };
  const opus = utiles.filter((m) => m.codec === 'opus');
  if (opus.length) {
    await new Promise((ok, ko) => {
      const dec = new AudioDecoder({
        output: (ad) => { try { const f = new Float32Array(ad.numberOfFrames); ad.copyTo(f, { planeIndex: 0, format: 'f32-planar' }); poser(ad.timestamp / 1e6, reechantillonner(f, ad.sampleRate)); } finally { ad.close(); } },
        error: ko,
      });
      dec.configure({ codec: 'opus', sampleRate: SR, numberOfChannels: 1 });
      for (const m of opus) for (const p of m.paquets) dec.decode(new EncodedAudioChunk({ type: 'key', timestamp: p.ts, duration: p.du, data: p.d }));
      dec.flush().then(() => { dec.close(); ok(); }, ko);
    });
  }
  for (const m of utiles.filter((x) => x.codec === 'mulaw')) {
    const u = new Uint8Array(m.data); const f = new Float32Array(u.length);
    for (let i = 0; i < u.length; i++) f[i] = depuisMulaw(u[i]) / 32768;
    poser(m.t0, f);
  }
  const blocs = [];
  for (let o = 0; o < n; o += BLOC) blocs.push({ t0: a + o / SR, pcm: sortie.slice(o, Math.min(n, o + BLOC)).buffer });
  return blocs;
}

/** (08/12) Les plages d'instants de cours dont l'audio est enregistré sur CET appareil pour une session :
 *  [{ t0, t1 }] fusionnées, triées. Lecture des CLÉS seulement (pas de l'audio) : fin d'un morceau ≈ début du suivant,
 *  ou + 10 s pour le dernier. [] si rien (autre appareil, audio purgé, base indisponible). */
export async function plagesAudio(sessionId) {
  let d;
  try { d = await db(); } catch (e) { return []; }
  const idx = d.transaction('morceaux').objectStore('morceaux').index('session_t0');
  const t0s = [];
  await new Promise((ok, ko) => {
    const c = idx.openKeyCursor(IDBKeyRange.bound([sessionId, -Infinity], [sessionId, Infinity]));
    c.onsuccess = () => { const cur = c.result; if (!cur) { ok(); return; } const t = cur.key[1]; if (Number.isFinite(t)) t0s.push(t); cur.continue(); };
    c.onerror = () => ko(c.error);
  });
  t0s.sort((a, b) => a - b);
  const r = [];
  t0s.forEach((t, i) => {
    const t1 = i + 1 < t0s.length ? Math.min(t0s[i + 1], t + MORCEAU_S) : t + MORCEAU_S;
    const der = r[r.length - 1];
    if (der && t <= der.t1 + 1.5) der.t1 = Math.max(der.t1, t1); else r.push({ t0: t, t1 });
  });
  return r;
}
/** (08/12) les sessions qui ont de l'audio sur CET appareil : Set des sessionId */
export async function sessionsAvecAudio() {
  try {
    const d = await db();
    return new Set((await req(d.transaction('sessions').objectStore('sessions').getAllKeys())) || []);
  } catch (e) { return new Set(); }
}

/* ---------------- protection (11/12) ---------------- */
let initialesPosees = null;
/** pose une fois les protections initiales (SESSIONS_PROTEGEES_INITIALES) — avant toute purge */
async function poserProtectionsInitiales() {
  if (!initialesPosees) {
    initialesPosees = (async () => {
      for (const [id, raison] of Object.entries(SESSIONS_PROTEGEES_INITIALES)) {
        try {
          const d = await db();
          const tx = d.transaction('sessions', 'readwrite'); const ss = tx.objectStore('sessions');
          const s = await req(ss.get(id));
          if (s && !s.protege && !s.protectionRetireeA) ss.put({ ...s, protege: true, protegeRaison: raison, protegeLe: Date.now() });
          await fin(tx);
        } catch (e) { /* base indisponible : réessayé au prochain appel */ initialesPosees = null; }
      }
    })();
  }
  return initialesPosees;
}

/** Protège (ou non) l'audio d'une session : jamais purgé automatiquement tant qu'il est protégé.
 *  `manuel` : choix fait dans les Réglages (une protection automatique ne revient pas sur un retrait manuel). */
export async function protegerAudio(sessionId, protege = true, raison = null, { manuel = false } = {}) {
  if (!sessionId) return false;
  try {
    const d = await db();
    const tx = d.transaction('sessions', 'readwrite'); const ss = tx.objectStore('sessions');
    const s = await req(ss.get(sessionId));
    if (!s && !protege) { await fin(tx); return false; }
    if (s && !manuel && protege && s.protectionRetireeA) { await fin(tx); return false; } // retiré à la main : on respecte
    if (s && !!s.protege === !!protege && !manuel) { await fin(tx); return true; }
    const base = s || { sessionId, octets: 0, secondes: 0, creeLe: Date.now(), majLe: Date.now() };
    ss.put(protege
      ? { ...base, protege: true, protegeRaison: raison || base.protegeRaison || 'Protégé', protegeLe: Date.now(), protectionRetireeA: null }
      : { ...base, protege: false, protegeRaison: null, protectionRetireeA: manuel ? Date.now() : base.protectionRetireeA || null });
    await fin(tx);
    return true;
  } catch (e) { return false; }
}
/** Map sessionId → raison, des sessions dont l'audio est protégé */
export async function sessionsProtegees() {
  await poserProtectionsInitiales();
  try {
    const d = await db();
    const l = await req(d.transaction('sessions').objectStore('sessions').getAll());
    return new Map(l.filter((s) => s.protege).map((s) => [s.sessionId, s.protegeRaison || 'Protégé']));
  } catch (e) { return new Map(); }
}

/** Suppression automatique de l'AUDIO de plus de 30 jours (jamais le texte), SAUF les sessions protégées.
 *  @returns nombre de morceaux supprimés */
export async function purgerAudio(jours = CONSERVATION_JOURS) {
  const limite = Date.now() - jours * 86400000;
  const proteges = await sessionsProtegees();
  const d = await db();
  const tx = d.transaction(['morceaux', 'sessions', 'journaux'], 'readwrite');
  let n = 0;
  await new Promise((ok, ko) => {
    const c = tx.objectStore('morceaux').index('cree').openCursor(IDBKeyRange.upperBound(limite));
    c.onsuccess = () => { const cur = c.result; if (!cur) { ok(); return; } if (!proteges.has(cur.value.sessionId)) { cur.delete(); n++; } cur.continue(); };
    c.onerror = () => ko(c.error);
  });
  const ss = tx.objectStore('sessions');
  const toutes = await req(ss.getAll());
  const supprimees = new Set();
  for (const s of toutes) if ((s.majLe || s.creeLe || 0) < limite && !s.protege) { ss.delete(s.sessionId); supprimees.add(s.sessionId); }
  // le journal de la chaîne suit l'audio de sa session
  await new Promise((ok, ko) => {
    const c = tx.objectStore('journaux').openCursor();
    c.onsuccess = () => { const cur = c.result; if (!cur) { ok(); return; } const j = cur.value; if (supprimees.has(j.sessionId) || ((j.creeLe || 0) < limite && !proteges.has(j.sessionId))) cur.delete(); cur.continue(); };
    c.onerror = () => ko(c.error);
  });
  await fin(tx);
  return n;
}

/** Espace utilisé (Réglages) */
export async function espaceAudio() {
  const d = await db();
  const l = await req(d.transaction('sessions').objectStore('sessions').getAll());
  return {
    liste: l.map((x) => ({ sessionId: x.sessionId, octets: x.octets || 0, secondes: x.secondes || 0, creeLe: x.creeLe || null, protege: !!x.protege, raison: x.protegeRaison || null })),
    octets: l.reduce((s, x) => s + (x.octets || 0), 0),
    secondes: l.reduce((s, x) => s + (x.secondes || 0), 0),
    sessions: l.length,
    plusAncien: l.reduce((m, x) => Math.min(m, x.creeLe || Infinity), Infinity),
  };
}
