// OUTIL DE TEST (03/12/2026) — jamais chargé par l'app. RELAIS DE JETON pour jouer le banc contre le VRAI Deepgram sans
// clé sur ce Mac : il imite POST /v1/auth/grant et demande le jeton temporaire (300 s) à la fonction de PRODUCTION
// /api/deepgram-token, qui détient la clé. Le jeton n'est jamais écrit ni affiché ; la clé ne quitte jamais Vercel.
//   node relais-jeton.mjs   (port 54426)  ·  Vite : DEEPGRAM_API_KEY=relais DEEPGRAM_API_URL=http://localhost:54426
import http from 'node:http';
const PROD = process.env.PROD || 'https://my-org-blue.vercel.app';
let n = 0;
http.createServer(async (req, res) => {
  if (req.method === 'POST' && req.url.startsWith('/v1/auth/grant')) {
    try {
      const r = await fetch(PROD + '/api/deepgram-token', { method: 'POST', headers: { Origin: PROD, 'Content-Type': 'application/json' }, body: '{}', signal: AbortSignal.timeout(10000) });
      const j = await r.json();
      n++;
      if (!j.ok) { res.writeHead(r.status === 200 ? 502 : r.status, { 'Content-Type': 'application/json' }); return res.end(JSON.stringify({ err_code: j.code })); }
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ access_token: j.access_token, expires_in: j.expires_in }));
    } catch (e) { res.writeHead(503); return res.end('{}'); }
  }
  res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ jetons: n }));
}).listen(Number(process.env.PORT || 54426), () => console.log('relais de jeton prêt'));
