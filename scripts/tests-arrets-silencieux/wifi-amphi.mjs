// OUTIL DE TEST (11/12/2026, docs/compte-rendu-arrets-silencieux.md) — jamais chargé par l'app.
// « WI-FI D'AMPHI » entre l'app et le VRAI Deepgram : relais TCP brut (ws://localhost:54427 → wss://api.deepgram.com),
// qui limite le débit MONTANT (app → Deepgram) comme un Wi-Fi d'amphi chargé, et peut couper le réseau quelques secondes.
// Le jeton passe tel quel (en-tête Sec-WebSocket-Protocol), il n'est ni lu ni écrit.
//   DEBIT=48000 node wifi-amphi.mjs        (octets/s montants ; l'audio du direct = 32 000 o/s)
//   POST /__couper?s=30   coupe toutes les connexions et refuse les nouvelles pendant 30 s
//   POST /__debit?o=48000 change le débit · GET /__etat
import net from 'node:net';
import tls from 'node:tls';
import http from 'node:http';

const PORT = Number(process.env.PORT || 54427), CTRL = Number(process.env.CTRL || 54428);
let debit = Number(process.env.DEBIT || 48000);
let couperJusqua = 0;
const vivantes = new Set();
let stats = { connexions: 0, refusees: 0, octetsMontants: 0 };

net.createServer((client) => {
  if (Date.now() < couperJusqua) { stats.refusees++; client.destroy(); return; }
  stats.connexions++;
  let entete = Buffer.alloc(0), amont = null;
  const file = []; let enFile = 0;
  const c = { client, amont: null, fin: () => { try { client.destroy(); } catch (e) { /* */ } try { amont && amont.destroy(); } catch (e) { /* */ } vivantes.delete(c); clearInterval(c.minuteur); } };
  vivantes.add(c);
  client.on('error', c.fin); client.on('close', c.fin);
  const surDonnees = (b) => {
    if (!amont) {
      entete = Buffer.concat([entete, b]);
      const i = entete.indexOf('\r\n\r\n');
      if (i < 0) return;
      const tete = entete.subarray(0, i).toString('latin1').replace(/^Host: .*$/mi, 'Host: api.deepgram.com').replace(/^Origin: .*\r\n/mi, '');
      const reste = entete.subarray(i + 4);
      amont = c.amont = tls.connect({ host: 'api.deepgram.com', port: 443, servername: 'api.deepgram.com' }, () => { amont.write(tete + '\r\n\r\n'); if (reste.length) { file.push(reste); enFile += reste.length; } });
      amont.on('data', (d) => client.write(d)); // descendant : sans limite
      amont.on('error', c.fin); amont.on('close', c.fin);
      // montant : au débit du « Wi-Fi », par tranches de 50 ms ; au-delà de 64 Ko en attente, on ne lit plus le client
      // (contre-pression TCP : c'est le navigateur qui garde l'audio, comme sur un vrai Wi-Fi saturé)
      c.minuteur = setInterval(() => {
        let quota = Math.max(1, Math.round(debit / 20));
        while (quota > 0 && file.length && amont.writable) {
          const t = file[0];
          if (t.length <= quota) { amont.write(t); file.shift(); quota -= t.length; enFile -= t.length; stats.octetsMontants += t.length; } else { amont.write(t.subarray(0, quota)); file[0] = t.subarray(quota); enFile -= quota; stats.octetsMontants += quota; quota = 0; }
        }
        if (enFile < 32768 && client.isPaused()) client.resume();
      }, 50);
      return;
    }
    file.push(b); enFile += b.length;
    if (enFile > 65536) client.pause();
  };
  client.on('data', surDonnees);
}).listen(PORT, () => console.log(`wifi-amphi : ws://localhost:${PORT} → api.deepgram.com, ${debit} o/s montants`));

http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x');
  if (u.pathname === '/__couper') { const s = Number(u.searchParams.get('s') || 10); couperJusqua = Date.now() + s * 1000; for (const c of [...vivantes]) c.fin(); }
  if (u.pathname === '/__debit') debit = Number(u.searchParams.get('o') || debit);
  res.writeHead(200, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify({ debit, coupeEncoreMs: Math.max(0, couperJusqua - Date.now()), vivantes: vivantes.size, ...stats }));
}).listen(CTRL);
