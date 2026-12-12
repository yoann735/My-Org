// OUTIL DE TEST (03/12/2026, docs/compte-rendu-transcription-fiable.md) — jamais chargé par l'app.
// FAUX DEEPGRAM « FIDÈLE » : il RECONNAÎT où l'on en est dans le fichier de cours (cours.wav, généré par gen-audio.mjs)
// en comparant l'enveloppe d'énergie de l'audio reçu (fenêtres de 20 ms) à celle du fichier, puis rend les VRAIS mots du
// texte (reference.json) dont la fin tombe dans l'audio reçu. Conséquence voulue : un morceau d'audio jamais envoyé à
// Deepgram = des mots absents du transcript, comptables mot à mot. Un morceau renvoyé deux fois (rejeu) = les mêmes mots
// deux fois : au moteur de l'app d'écarter le doublon.
//   node scripts/tests-transcription-fiable/faux-deepgram-fidele.mjs        (port 54420, TRAVAIL_FIABLE pour le dossier)
// Imite (developers.deepgram.com) : POST /v1/auth/grant → { access_token, expires_in } ; WebSocket /v1/listen
// (sous-protocole ["bearer", jeton]) ; Results interim/final ; KeepAlive ; Finalize ; CloseStream ; Configure ;
// fermeture 1011 « NET-0001 » après 10 s sans audio ni message texte.
// Pannes : POST /__couper?refus=N (coupe net + refuse N s) · /__geler?s=N (plus rien ne passe, sans fermer : le Wi-Fi coupé
// vu du navigateur ; le socket n'est plus lu, son tampon se remplit) · /__erreur (message Error puis fermeture 1011) ·
// /__expirer (tous les jetons expirent + coupure) · /__jetons?ttl=N · /__grant?panne=N (grant en 503 N s) ·
// /__confiance?v=0.6 (confiance des mots) · /__vide (11/12 : résultats vides SANS erreur sur les connexions en cours —
// l'arrêt silencieux vu de l'app ; une nouvelle connexion répond normalement).
// Lecture : GET /cours.wav (Range), /reference.json, /__etat, /__mots?depuis=n, POST /__raz.
import http from 'node:http';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';

const PORT = Number(process.env.PORT || 54420);
const TRAVAIL = process.env.TRAVAIL_FIABLE || path.join(os.tmpdir(), 'banc-transcription-fiable');
const CLE = process.env.CLE || 'cle-de-test';
const SR = 16000, TRAME = 320; // 20 ms
const FEN = 25; // fenêtre de décision : 0,5 s
const CONTEXTE = 150; // contexte de comparaison : 3 s
const SEUIL_CORR = 0.8;

const wav = fs.readFileSync(path.join(TRAVAIL, 'cours.wav'));
const ref = JSON.parse(fs.readFileSync(path.join(TRAVAIL, 'reference.json'), 'utf8'));
const pcmRef = wav.subarray(44);
const energie = (buf, o, n) => { let s = 0; for (let i = 0; i < n; i++) { const v = buf.readInt16LE(o + i * 2) / 32768; s += v * v; } return Math.max(-70, 10 * Math.log10(s / n + 1e-12)); };
const nRef = Math.floor(pcmRef.length / 2 / TRAME);
const envRef = new Float32Array(nRef);
for (let k = 0; k < nRef; k++) envRef[k] = energie(pcmRef, k * TRAME * 2, TRAME);
// mots indexés par trame de fin, pour retrouver vite ceux d'un intervalle
const motsParTrame = new Map();
ref.mots.forEach((m, i) => { const k = Math.floor(m.t1 / 0.02); if (!motsParTrame.has(k)) motsParTrame.set(k, []); motsParTrame.get(k).push(i); });
console.log(`référence : ${(nRef * 0.02 / 60).toFixed(1)} min, ${ref.mots.length} mots`);

const jetons = new Map();
const journal = [];
const connexions = new Set();
let refusJusqua = 0, grantPanneJusqua = 0, ttl = 300, confiance = 0.95;
let secondesTotales = 0;
let indiceGlobal = null; // dernière trame du fichier reconnue (aide à l'alignement d'une nouvelle connexion)
const motsFinals = []; // { i (indice du mot dans reference.json), w, conn }
let nConn = 0;
const log = (m) => { journal.push({ t: new Date().toISOString(), m }); if (journal.length > 2000) journal.shift(); };

/* ---------------- WebSocket minimal (RFC 6455, côté serveur) ---------------- */
function trame(op, payload) {
  const len = payload.length;
  let tete;
  if (len < 126) tete = Buffer.from([0x80 | op, len]);
  else if (len < 65536) { tete = Buffer.alloc(4); tete[0] = 0x80 | op; tete[1] = 126; tete.writeUInt16BE(len, 2); }
  else { tete = Buffer.alloc(10); tete[0] = 0x80 | op; tete[1] = 127; tete.writeBigUInt64BE(BigInt(len), 2); }
  return Buffer.concat([tete, payload]);
}
function lecteurTrames(onTrame) {
  let buf = Buffer.alloc(0);
  return (morceau) => {
    buf = Buffer.concat([buf, morceau]);
    for (;;) {
      if (buf.length < 2) return;
      const op = buf[0] & 0x0f, masque = buf[1] & 0x80;
      let len = buf[1] & 0x7f, off = 2;
      if (len === 126) { if (buf.length < 4) return; len = buf.readUInt16BE(2); off = 4; } else if (len === 127) { if (buf.length < 10) return; len = Number(buf.readBigUInt64BE(2)); off = 10; }
      const total = off + (masque ? 4 : 0) + len;
      if (buf.length < total) return;
      let data = buf.subarray(off + (masque ? 4 : 0), total);
      if (masque) { const m = buf.subarray(off, off + 4); data = Buffer.from(data.map((b, i) => b ^ m[i % 4])); }
      buf = buf.subarray(total);
      onTrame(op, data);
    }
  };
}

/* ---------------- alignement ---------------- */
function correlation(env, fin, n, decal) {
  // corrélation de Pearson entre env[fin-n, fin) et envRef[fin-n+decal, fin+decal)
  const a0 = fin - n, b0 = a0 + decal;
  if (a0 < 0 || b0 < 0 || b0 + n > nRef) return -1;
  let sa = 0, sb = 0;
  for (let i = 0; i < n; i++) { sa += env[a0 + i]; sb += envRef[b0 + i]; }
  const ma = sa / n, mb = sb / n;
  let num = 0, da = 0, db = 0;
  for (let i = 0; i < n; i++) { const x = env[a0 + i] - ma, y = envRef[b0 + i] - mb; num += x * y; da += x * x; db += y * y; }
  if (da < n * 4 || db < n * 4) return -1; // contexte presque plat (silence) : rien à reconnaître
  return num / Math.sqrt(da * db);
}
function chercher(env, fin, n, de, a, prefere = null) {
  let meilleur = -1, decal = null;
  const scores = prefere == null ? null : [];
  { let sa = 0, sq = 0; for (let i = fin - n; i < fin; i++) { sa += env[i]; sq += env[i] * env[i]; } if (sq - sa * sa / n < n * 4) return { c: -1, decal: null }; }
  de = Math.max(de, -(fin - n)); a = Math.min(a, nRef - fin);
  for (let d = de; d <= a; d++) { const c = correlation(env, fin, n, d); if (scores) scores.push([d, c]); if (c > meilleur) { meilleur = c; decal = d; } }
  // le texte du cours répète des tournures (la synthèse vocale les prononce à l'identique) : à égalité, le plus proche de l'indice
  if (scores) for (const [d, c] of scores) if (c >= meilleur - 0.002 && Math.abs(d - prefere) < Math.abs(decal - prefere)) decal = d;
  return { c: meilleur, decal };
}

/* ---------------- une session ---------------- */
function session(socket, query) {
  const id = ++nConn;
  const etat = { id, env: [], reste: Buffer.alloc(0), traitees: 0, decal: null, debutCtx: 0, emis: new Set(), enCours: [], dernierInterim: 0, silence: 0, derniereActivite: Date.now(), gele: false, ferme: false, echantillons: 0, keyterms: query.getAll('keyterm') };
  connexions.add(etat);
  log(`#${id} ouverture`);
  const t = () => etat.echantillons / SR;
  const envoyer = (obj) => { if (!etat.ferme && !etat.gele) socket.write(trame(1, Buffer.from(JSON.stringify(obj)))); };
  const fermer = (code, raison) => {
    if (etat.ferme) return;
    const p = Buffer.alloc(2 + Buffer.byteLength(raison)); p.writeUInt16BE(code, 0); p.write(raison, 2);
    try { socket.write(trame(8, p)); } catch (e) { /* déjà coupé */ }
    etat.ferme = true; connexions.delete(etat); setTimeout(() => socket.destroy(), 100); log(`#${id} fermeture ${code} ${raison}`);
  };
  etat.fermer = fermer;
  etat.couper = () => { etat.ferme = true; connexions.delete(etat); socket.destroy(); log(`#${id} coupure brutale`); };
  etat.geler = () => { etat.gele = true; socket.pause(); log(`#${id} gel`); };
  etat.erreur = () => { envoyer({ type: 'Error', err_code: 'INTERNAL_SERVER_ERROR', description: 'Simulated Deepgram internal error (banc)' }); fermer(1011, 'Simulated Deepgram internal error (banc)'); };
  const conf = (i) => Math.max(0.05, Math.min(0.999, confiance + ((i * 7919) % 11 - 5) / 200));
  const resultat = (mots, isFinal, extra = {}) => {
    if (etat.vide) mots = []; // (11/12) arrêt silencieux simulé : des résultats VIDES, sans erreur, sur cette connexion
    if (isFinal) motsFinals.push(...mots.map((m) => ({ i: m.i, w: m.w, conn: id })));
    const start = mots.length ? mots[0].start : Math.max(0, t() - 1);
    const end = mots.length ? mots[mots.length - 1].end : t();
    envoyer({
      type: 'Results', channel_index: [0, 1], duration: +(end - start).toFixed(3), start: +start.toFixed(3),
      is_final: isFinal, speech_final: !!extra.speech_final, from_finalize: !!extra.from_finalize,
      channel: { alternatives: [{ transcript: mots.map((m) => m.w).join(' '), confidence: mots.length ? conf(mots[0].i) : 0, words: mots.map((m) => ({ word: m.w.toLowerCase().replace(/[.,]/g, ''), punctuated_word: m.w, start: +m.start.toFixed(3), end: +m.end.toFixed(3), confidence: conf(m.i) })) }] },
      metadata: { request_id: 'faux-fidele', model_info: { name: 'nova-3' } },
    });
  };
  const valider = (extra = {}) => { if (etat.enCours.length) resultat(etat.enCours, true, extra); else if (extra.from_finalize) resultat([], true, extra); etat.enCours = []; };
  const traiterFenetre = (w) => {
    const fin = (w + 1) * FEN;
    let choisi = null;
    if (etat.decal != null) {
      // continuité : 1 s de contexte au même décalage (±2 trames). Un échec = discontinuité de l'audio reçu (capture
      // interrompue, rejeu) : on oublie le décalage et le contexte repart de cette fenêtre.
      const r = chercher(etat.env, fin, Math.min(50, fin - etat.debutCtx), etat.decal - 2, etat.decal + 2);
      if (r.decal == null) return; // contexte plat (silence) : rien à décider
      if (r.c >= SEUIL_CORR) choisi = r;
      else {
        // localiser la rupture (à 0,1 s près) : première fenêtre de 0,2 s qui ne colle plus à l'ancien décalage
        let j = fin - FEN;
        for (let k = Math.max(etat.debutCtx, fin - 75); k + 10 <= fin; k += 5) { const c = correlation(etat.env, k + 10, 10, etat.decal); if (c !== -1 && c < 0.5) { j = k; break; } }
        etat.decal = null; etat.debutCtx = j; etat.emettreDepuis = j; return;
      }
    }
    const n = Math.min(CONTEXTE, fin - etat.debutCtx);
    if (!choisi && n >= 100 && indiceGlobal != null) {
      const centre = indiceGlobal - fin;
      const r = chercher(etat.env, fin, n, centre - 1500, centre + 3000, centre); // de 30 s avant à 60 s après le dernier mot reconnu
      if (r.c >= SEUIL_CORR) choisi = r;
    }
    // (08/12) nouvelle connexion qui ne commence pas près du dernier mot reconnu (RETRANSCRIPTION d'un passage plus ancien) :
    // recherche dans tout le fichier, comme pour la première connexion — seulement tant qu'elle n'est pas encore calée
    if (!choisi && n >= CONTEXTE && (indiceGlobal == null || etat.decal == null)) { const r = chercher(etat.env, fin, n, -fin, nRef - fin, indiceGlobal != null ? indiceGlobal - fin : null); if (r.c >= SEUIL_CORR) choisi = r; }
    if (!choisi) return;
    const nouveau = etat.decal !== choisi.decal;
    etat.decal = choisi.decal;
    // trames du fichier couvertes : la fenêtre (et, au premier alignement, le contexte qui a servi)
    const de = nouveau ? Math.max(0, Math.min(fin - n, etat.emettreDepuis ?? fin - n)) : w * FEN;
    etat.emettreDepuis = null;
    for (let k = de; k < fin; k++) {
      const kf = k + etat.decal;
      for (const i of motsParTrame.get(kf) || []) {
        if (etat.emis.has(i)) continue;
        etat.emis.add(i);
        const m = ref.mots[i];
        const s = Math.max(0, m.t0 - etat.decal * 0.02), e = Math.max(s + 0.05, m.t1 - etat.decal * 0.02);
        etat.enCours.push({ i, w: m.w, start: s, end: e });
      }
    }
    indiceGlobal = fin + etat.decal;
  };
  // Finalize / CloseStream : comme Deepgram, tout l'audio reçu est reconnu, y compris la dernière fenêtre incomplète
  const viderReste = () => {
    if (etat.decal == null) return;
    for (let k = etat.traitees * FEN; k < etat.env.length; k++) for (const i of motsParTrame.get(k + etat.decal) || []) {
      if (etat.emis.has(i)) continue; etat.emis.add(i);
      const m = ref.mots[i]; const s0 = Math.max(0, m.t0 - etat.decal * 0.02);
      etat.enCours.push({ i, w: m.w, start: s0, end: Math.max(s0 + 0.05, m.t1 - etat.decal * 0.02) });
    }
  };
  const surAudio = (data) => {
    etat.derniereActivite = Date.now();
    const n = data.length / 2;
    let sq = 0;
    for (let i = 0; i + 1 < data.length; i += 2) { const v = data.readInt16LE(i) / 32768; sq += v * v; }
    const rms = Math.sqrt(sq / Math.max(1, n));
    etat.echantillons += n; secondesTotales += n / SR;
    etat.reste = Buffer.concat([etat.reste, data]);
    while (etat.reste.length >= TRAME * 2) { etat.env.push(energie(etat.reste, 0, TRAME)); etat.reste = etat.reste.subarray(TRAME * 2); }
    while ((etat.traitees + 1) * FEN <= etat.env.length) traiterFenetre(etat.traitees++);
    if (rms > 0.003) etat.silence = 0; else etat.silence += n / SR;
    const dernier = etat.enCours[etat.enCours.length - 1];
    const finPhrase = dernier && /[.]$/.test(dernier.w);
    const duree = etat.enCours.length ? t() - etat.enCours[0].start : 0;
    if (etat.enCours.length && (duree >= 3 || finPhrase || etat.silence > 0.8)) valider({ speech_final: finPhrase || etat.silence > 0.8 });
    else if (etat.enCours.length && t() - etat.dernierInterim >= 0.5) { etat.dernierInterim = t(); resultat(etat.enCours, false); }
  };
  const surTexte = (txt) => {
    let msg; try { msg = JSON.parse(txt); } catch (e) { return; }
    etat.derniereActivite = Date.now();
    if (msg.type === 'KeepAlive') { etat.ka = (etat.ka || 0) + 1; return; }
    if (msg.type === 'Configure') { etat.keyterms = msg.keyterms || []; return; }
    if (msg.type === 'Finalize') { viderReste(); valider({ from_finalize: true }); return; }
    if (msg.type === 'CloseStream') { viderReste(); valider(); envoyer({ type: 'Metadata', duration: t() }); fermer(1000, ''); }
  };
  const lire = lecteurTrames((op, data) => {
    if (etat.gele || etat.ferme) return;
    if (op === 2) surAudio(data); else if (op === 1) surTexte(data.toString()); else if (op === 8) fermer(1000, ''); else if (op === 9) socket.write(trame(10, data));
  });
  socket.on('data', lire);
  socket.on('error', () => {});
  socket.on('close', () => { if (!etat.ferme) log(`#${id} fermée par le client`); etat.ferme = true; connexions.delete(etat); });
  const minuteur = setInterval(() => {
    if (etat.ferme) { clearInterval(minuteur); return; }
    if (!etat.gele && Date.now() - etat.derniereActivite > 10000) {
      clearInterval(minuteur);
      fermer(1011, 'Deepgram did not receive audio data or a text message within the timeout window. See https://dpgr.am/net0001');
    }
  }, 500);
}

/* ---------------- HTTP + upgrade ---------------- */
const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*' };
const serveur = http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x');
  const out = (code, obj) => { res.writeHead(code, { 'Content-Type': 'application/json', ...cors }); res.end(JSON.stringify(obj)); };
  if (u.pathname === '/cours.wav') {
    const total = wav.length;
    const r = /bytes=(\d+)-(\d*)/.exec(req.headers.range || '');
    if (r) {
      const a = +r[1], b = r[2] ? Math.min(+r[2], total - 1) : Math.min(total - 1, a + 4 * 1024 * 1024);
      res.writeHead(206, { 'Content-Type': 'audio/wav', 'Content-Range': `bytes ${a}-${b}/${total}`, 'Content-Length': b - a + 1, 'Accept-Ranges': 'bytes', ...cors });
      return res.end(wav.subarray(a, b + 1));
    }
    res.writeHead(200, { 'Content-Type': 'audio/wav', 'Content-Length': total, 'Accept-Ranges': 'bytes', ...cors });
    return res.end(wav);
  }
  if (u.pathname === '/reference.json') { res.writeHead(200, { 'Content-Type': 'application/json', ...cors }); return res.end(JSON.stringify(ref)); }
  if (u.pathname === '/__mots') { const depuis = Number(u.searchParams.get('depuis') || 0); return out(200, { total: motsFinals.length, mots: motsFinals.slice(depuis) }); }
  if (u.pathname === '/__etat') return out(200, { motsFinals: motsFinals.length, connexions: [...connexions].map((c) => ({ id: c.id, gele: c.gele, secondes: +(c.echantillons / SR).toFixed(1), keepalives: c.ka || 0, decal: c.decal })), secondesAudio: +secondesTotales.toFixed(1), journal: journal.slice(-200) });
  if (u.pathname === '/__raz') { motsFinals.length = 0; indiceGlobal = null; refusJusqua = 0; grantPanneJusqua = 0; ttl = 300; confiance = 0.95; [...connexions].forEach((c) => c.couper()); journal.length = 0; return out(200, { ok: true }); }
  if (u.pathname === '/__couper') { refusJusqua = Date.now() + Number(u.searchParams.get('refus') || 0) * 1000; [...connexions].forEach((c) => c.couper()); log('PANNE couper ' + u.search); return out(200, { ok: true }); }
  if (u.pathname === '/__geler') { refusJusqua = Date.now() + Number(u.searchParams.get('s') || 20) * 1000; [...connexions].forEach((c) => c.geler()); log('PANNE geler ' + u.search); return out(200, { ok: true }); }
  if (u.pathname === '/__vide') { [...connexions].forEach((c) => { c.vide = true; }); log('PANNE résultats vides (connexions en cours)'); return out(200, { ok: true }); } // (11/12) arrêt silencieux
  if (u.pathname === '/__erreur') { [...connexions].forEach((c) => c.erreur()); log('PANNE erreur'); return out(200, { ok: true }); }
  if (u.pathname === '/__expirer') { for (const k of jetons.keys()) jetons.set(k, 0); [...connexions].forEach((c) => c.couper()); log('PANNE jetons expirés'); return out(200, { ok: true }); }
  if (u.pathname === '/__jetons') { ttl = Number(u.searchParams.get('ttl') || 300); return out(200, { ttl }); }
  if (u.pathname === '/__grant') { grantPanneJusqua = Date.now() + Number(u.searchParams.get('panne') || 0) * 1000; return out(200, { ok: true }); }
  if (u.pathname === '/__indice') { indiceGlobal = Math.round(Number(u.searchParams.get('t') || 0) * 50); return out(200, { indiceGlobal }); } // le banc dit où la lecture commence
  if (u.pathname === '/__confiance') { confiance = Number(u.searchParams.get('v') || 0.95); return out(200, { confiance }); }
  if (u.pathname === '/v1/auth/grant' && req.method === 'POST') {
    if (Date.now() < refusJusqua) { req.socket.destroy(); return undefined; }
    if (Date.now() < grantPanneJusqua) { log('grant 503'); return out(503, { err_code: 'SERVICE_UNAVAILABLE' }); }
    if (req.headers.authorization !== 'Token ' + CLE) return out(401, { err_code: 'INVALID_AUTH' });
    const jeton = 'faux.' + crypto.randomBytes(12).toString('hex');
    jetons.set(jeton, Date.now() + ttl * 1000);
    log('grant ok');
    return out(200, { access_token: jeton, expires_in: ttl });
  }
  if (u.pathname.startsWith('/v1/projects')) {
    if (u.pathname === '/v1/projects') return out(200, { projects: [{ project_id: 'proj-faux-1' }] });
    if (u.pathname.endsWith('/balances')) return out(200, { balances: [{ amount: 199.5, units: 'usd' }] });
    return out(200, { results: [] });
  }
  return out(404, { err: 'not found' });
});
serveur.on('upgrade', (req, socket) => {
  const u = new URL(req.url, 'http://x');
  const protos = String(req.headers['sec-websocket-protocol'] || '').split(',').map((s) => s.trim());
  const jeton = protos[0] === 'bearer' ? protos[1] : null;
  if (Date.now() < refusJusqua) { socket.destroy(); log('connexion refusée (panne)'); return; }
  if (u.pathname !== '/v1/listen' || !jeton || !(jetons.get(jeton) > Date.now())) { socket.end('HTTP/1.1 401 Unauthorized\r\n\r\n'); log('upgrade 401 (jeton expiré ou inconnu)'); return; }
  const accept = crypto.createHash('sha1').update(req.headers['sec-websocket-key'] + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64');
  socket.write('HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n' + `Sec-WebSocket-Accept: ${accept}\r\nSec-WebSocket-Protocol: bearer\r\n\r\n`);
  session(socket, u.searchParams);
});
serveur.listen(PORT, () => console.log(`faux Deepgram fidèle sur http://localhost:${PORT}`));
