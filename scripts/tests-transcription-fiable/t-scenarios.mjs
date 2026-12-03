// Banc « transcription fiable » (03/12/2026, docs/compte-rendu-transcription-fiable.md) — LES SCÉNARIOS D'INCIDENT.
// Chaque scénario : une session réelle dans l'app (Chrome non headless hors écran, muet), le cours de 2 h joué comme source
// à partir d'un instant différent, ~45 s normales, l'incident, ~45 s après le retour, Arrêter. Puis la session est relue
// dans IndexedDB et comparée MOT À MOT au texte connu de l'audio réellement capté.
//   BASE=http://localhost:5306 DEEPGRAM=http://localhost:54420 SCENARIOS=coupure5,silence60 node t-scenarios.mjs
// Variante « avant » (code d'avant, même banc) : BASE=http://localhost:5307 DEEPGRAM=http://localhost:54421 VARIANTE=avant
import fs from 'node:fs';
import path from 'node:path';
import { cdp, dormir, ok, TRAVAIL, BASE, DEEPGRAM, lancerChrome } from './commun.mjs';
import { ouvrirApp, ouvrirCours, demarrer, arreter, etat, pastilles, attendusDates, motsDuTranscript, comparer, reference } from './banc.mjs';

const VARIANTE = process.env.VARIANTE || 'apres';
const PORT = Number(process.env.PORT_CHROME || 9410);
const AVANT = Number(process.env.AVANT_S || 45), APRES = Number(process.env.APRES_S || 45);
const EMUL = process.env.EMUL === 'tablette' ? { width: 1024, height: 1366, mobile: true, touch: true } : null;
const DOSSIER = path.join(TRAVAIL, 'resultats'); fs.mkdirSync(DOSSIER, { recursive: true });
const dg = (p) => fetch(DEEPGRAM + p, { method: 'POST' }).then((r) => r.json()).catch(() => null);

const hors = async (app, on) => app.send('Network.emulateNetworkConditions', { offline: on, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
const coupure = (s) => async ({ app }) => { await app.send('Network.enable'); await hors(app, true); await dg(`/__geler?s=${s}`); await dormir(s * 1000); await hors(app, false); };

export const SCENARIOS = {
  temoin: { titre: 'Sans incident (témoin)', debut: 60, incident: async () => { await dormir(10000); } },
  coupure5: { titre: 'Coupure réseau 5 s', debut: 600, incident: coupure(5) },
  coupure30: { titre: 'Coupure réseau 30 s', debut: 1200, incident: coupure(30) },
  coupure120: { titre: 'Coupure réseau 2 min', debut: 1800, incident: coupure(120) },
  silence60: { titre: 'Silence de 60 s', debut: 2400, incident: async ({ app }) => { await app.ev('window.__banc.pause(),1'); await dormir(60000); await app.ev('window.__banc.lecture(),1'); } },
  jeton: { titre: 'Jeton expiré à la reconnexion', debut: 3000, incident: async () => { await dg('/__jetons?ttl=3'); await dormir(1000); await dg('/__expirer'); await dormir(15000); await dg('/__jetons?ttl=300'); } },
  erreur: { titre: 'Erreur Deepgram simulée', debut: 3600, incident: async () => { await dg('/__erreur'); await dormir(15000); } },
  grant: { titre: 'Service de jeton en panne 20 s', debut: 3900, incident: async () => { await dg('/__grant?panne=20'); await dg('/__couper'); await dormir(25000); } },
  micro: { titre: 'Micro débranché puis rebranché', debut: 4200, incident: async ({ app }) => { await app.ev('window.__banc.debrancher(),1'); await dormir(8000); await app.ev('window.__banc.rebrancher(),1'); await dormir(4000); } },
  microchange: { titre: 'Changement de micro', debut: 4500, incident: async ({ app }) => { await app.ev('(window.__banc.pistes.forEach(p=>{}), navigator.mediaDevices.dispatchEvent(new Event("devicechange")),1)'); await dormir(5000); } },
  partage: { titre: 'Partage arrêté puis repris', debut: 4800, source: 'onglet', incident: async ({ app }) => {
    await app.ev('window.__banc.arreterPartage(),1'); await dormir(10000);
    const clic = await app.clic(`document.querySelector('.trx-reprendre-capture')`, 400);
    ok(clic || VARIANTE === 'avant', 'bouton « Reprendre » présent', clic ? 'cliqué (le seul geste demandé)' : 'absent');
    await dormir(3000);
  } },
  cache20: { titre: 'Onglet caché 20 min', debut: 5400, incident: async ({ port }) => {
    const autre = await cdp(port, { url: 'about:blank' });
    await autre.send('Page.bringToFront');
    await dormir(Number(process.env.CACHE_MIN || 20) * 60000);
    autre.fermer();
  } },
  // session longue : BASE=http://localhost:5308 (vrai Deepgram via relais-jeton) AVANT_S=5 APRES_S=5 DUREE_MIN=118
  deuxheures: { titre: 'Session de 2 h sans incident', debut: 1, incident: async () => { await dormir(Number(process.env.DUREE_MIN || 118) * 60000); } },
  // essai court contre le VRAI Deepgram (BASE=http://localhost:5308) : 2 min normales, coupure réseau 15 s, 2 min
  reel5: { titre: 'Vrai Deepgram : 5 min avec une coupure de 15 s', debut: 1200, incident: async ({ app }) => { await app.send('Network.enable'); await hors(app, true); await dormir(15000); await hors(app, false); } },
  qualite: { titre: 'Confiance basse (salle bruyante simulée)', debut: 6300, incident: async () => { await dg('/__confiance?v=0.72'); await dormir(40000); await dg('/__confiance?v=0.5'); await dormir(40000); await dg('/__confiance?v=0.95'); } },
};

async function jouer(nom, chrome) {
  const sc = SCENARIOS[nom];
  console.log(`\n=== ${nom} — ${sc.titre} (${VARIANTE})`);
  await dg('/__raz'); await dg(`/__indice?t=${sc.debut}`);
  const app = await ouvrirApp({ port: chrome.port, base: BASE, emulation: EMUL, debut: sc.debut });
  ok(await ouvrirCours(app), 'cours ouvert');
  ok(await demarrer(app, sc.source || 'auto'), 'session démarrée', sc.source || 'micro');
  const chrono = [];
  let actif = true;
  const releve = (async () => { while (actif) { try { chrono.push({ t: Date.now(), e: await etat(app), p: await pastilles(app) }); } catch (e) { /* page occupée */ } await dormir(1000); } })();
  await dormir(AVANT * 1000);
  const t0 = Date.now();
  await sc.incident({ app, port: chrome.port });
  const t1 = Date.now();
  await dormir(APRES * 1000);
  const intervalles = await app.ev('window.__banc.intervalles()');
  const journal = await app.ev(`(window.__transcription.journalChaine||[]).filter(x=>x.k!=='keepalive'||x.t>${t0 - 6000}).slice(-4000)`);
  const enDirect = await app.ev(`(()=>{const e=window.__transcription.lireEtat();return {phase:e.phase,erreur:e.erreur||null}})()`);
  let session = null;
  if (enDirect.phase === 'live' || enDirect.phase === 'paused') session = await arreter(app);
  else session = await app.S(`const l=(await S.getAll('transcript_session')).filter(x=>x.kind==='session').sort((a,b)=>(b.startedAt||'').localeCompare(a.startedAt||''));return l[0]||null`);
  actif = false; await releve;
  const gum = await app.ev('({gum: window.__banc.gum, gdm: window.__banc.gdm})');
  const attD = attendusDates(reference(), intervalles);
  const att = attD.map((m) => m.w);
  const obt = session ? motsDuTranscript(session) : [];
  const c = comparer(att, obt);
  c.perdusDates = c.indicesPerdus.map((k) => `${attD[k].w}@${attD[k].t0}`); delete c.indicesPerdus;
  const segs = session ? session.segments : [];
  const res = {
    nom, titre: sc.titre, variante: VARIANTE, source: sc.source || 'micro', t0, t1, intervalles, enDirectAvantArret: enDirect, gum,
    comparaison: c, incertains: segs.filter((s) => s.status === 'uncertain').length, trous: segs.filter((s) => s.status === 'gap').map((s) => s.text),
    segments: segs.length, segs: segs.map((s) => ({ t0: s.t0, t1: s.t1, status: s.status, reprise: !!s.reprise, text: s.text })), chrono, journal,
  };
  fs.writeFileSync(path.join(DOSSIER, `${nom}-${VARIANTE}${EMUL ? '-tablette' : ''}.json`), JSON.stringify(res));
  console.log(`   attendus ${c.attendus} · obtenus ${c.obtenus} · PERDUS ${c.perdus} · en trop ${c.enTrop} · incertains ${res.incertains} · trous ${res.trous.length} · état avant arrêt ${enDirect.phase}${enDirect.erreur ? ' (' + enDirect.erreur + ')' : ''}`);
  if (c.perdus) console.log(`   mots perdus : ${c.perdusDates.slice(0, 20).join(' ')}`);
  app.fermer();
  return res;
}

const liste = (process.env.SCENARIOS || 'temoin').split(',');
const chrome = await lancerChrome({ port: PORT, profil: 'fiable-' + VARIANTE, taille: EMUL ? '1100,1400' : '1440,900' });
try {
  for (const nom of liste) { try { await jouer(nom, chrome); } catch (e) { console.log('❌ ' + nom + ' : ' + e.message); } }
} finally { chrome.arreter(); }
