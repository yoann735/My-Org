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
  // (12/12, docs/compte-rendu-arrets-silencieux.md) 2 h réelles, l'onglet de l'app CACHÉ 20 min (de 30 à 50 min) ; SOURCE=onglet possible
  deuxheurescache: { titre: 'Session de 2 h, onglet caché 20 min', debut: 1, incident: async ({ app, port }) => {
    await dormir(30 * 60000);
    const autre = await cdp(port, { url: 'about:blank' });
    await autre.send('Page.bringToFront');
    console.log('   onglet caché :', await app.ev('document.visibilityState'));
    await dormir(20 * 60000);
    await app.send('Page.bringToFront'); autre.fermer();
    await dormir(Number(process.env.RESTE_MIN || 68) * 60000);
  } },
  // session longue : BASE=http://localhost:5308 (vrai Deepgram via relais-jeton) AVANT_S=5 APRES_S=5 DUREE_MIN=118
  deuxheures: { titre: 'Session de 2 h sans incident', debut: 1, incident: async () => { await dormir(Number(process.env.DUREE_MIN || 118) * 60000); } },
  // essai court contre le VRAI Deepgram (BASE=http://localhost:5308) : 2 min normales, coupure réseau 15 s, 2 min
  reel5: { titre: 'Vrai Deepgram : 5 min avec une coupure de 15 s', debut: 1200, incident: async ({ app }) => { await app.send('Network.enable'); await hors(app, true); await dormir(15000); await hors(app, false); } },
  // (11/12, docs/compte-rendu-arrets-silencieux.md) Deepgram rend des résultats VIDES sans erreur : l'arrêt silencieux
  gardefou: { titre: 'Arrêt silencieux simulé (résultats vides sans erreur)', debut: 300, incident: async () => { await dg('/__vide'); await dormir(45000); } },
  qualite: { titre: 'Confiance basse (salle bruyante simulée)', debut: 6300, incident: async () => { await dg('/__confiance?v=0.72'); await dormir(40000); await dg('/__confiance?v=0.5'); await dormir(40000); await dg('/__confiance?v=0.95'); } },
};

async function jouer(nom, chrome) {
  const sc = SCENARIOS[nom];
  console.log(`\n=== ${nom} — ${sc.titre} (${VARIANTE})`);
  await dg('/__raz'); await dg(`/__indice?t=${sc.debut}`);
  const app = await ouvrirApp({ port: chrome.port, base: BASE, emulation: EMUL, debut: sc.debut });
  ok(await ouvrirCours(app), 'cours ouvert');
  ok(await demarrer(app, process.env.SOURCE || sc.source || 'auto'), 'session démarrée', process.env.SOURCE || sc.source || 'micro');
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
  if (session && await app.ev('!!(window.__transcription && window.__transcription.attendreRattrapages)')) {
    // (11/12) le rattrapage à part continue après « Arrêter » : on l'attend (≤ 4 min) et on relit la session enregistrée
    await app.ev('Promise.race([window.__transcription.attendreRattrapages(), new Promise(r=>setTimeout(r,240000))]).then(()=>1)');
    session = await app.S(`return await S.getOne('transcript_session', ${JSON.stringify(session.id)})`);
  }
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
    nom, titre: sc.titre, variante: VARIANTE, source: process.env.SOURCE || sc.source || 'micro', t0, t1, intervalles, enDirectAvantArret: enDirect, gum,
    comparaison: c, incertains: segs.filter((s) => s.status === 'uncertain').length, trous: segs.filter((s) => s.status === 'gap').map((s) => s.text),
    segments: segs.length, segs: segs.map((s) => ({ t0: s.t0, t1: s.t1, status: s.status, reprise: !!s.reprise, text: s.text })), chrono, journal,
  };
  if (process.env.VERIFS && session) {
    /* (12/12) chaque morceau d'audio décodable SEUL (nouveau décodeur, bonne durée, du son) ; journal relu APRÈS
       rechargement ; confiance enregistrée sur les segments */
    res.verifs = await app.ev(`(async()=>{ const a = await import('/src/medrevise/transcription/audioLocal.js');
      const l = await a.morceauxDeSession(${JSON.stringify(session.id)}); let ok = 0, ko = [], srs = new Set(), sec = 0;
      for (const m of l) { try { const v = await a.verifierMorceau(m); srs.add(v.sampleRateDecodeur); sec += v.secondes; if (Math.abs(v.secondes - (m.t1 - m.t0)) < 0.1) ok++; else ko.push([m.t0, m.t1, v.secondes]); } catch (e) { ko.push([m.t0, String(e)]); } }
      return { morceaux: l.length, decodablesSeuls: ok, ecarts: ko.slice(0, 5), frequencesDecodeur: [...srs], secondesDecodees: Math.round(sec) }; })()`);
    await app.send('Page.reload'); await app.attendre(`document.readyState === 'complete'`, 30000); await dormir(2000);
    res.verifs.journal = await app.ev(`(async()=>{ const j = await import('/src/medrevise/transcription/journalSession.js'); const l = await j.lireJournal(${JSON.stringify(session.id)}); const r = (await j.resumeJournaux()).find((x) => x.sessionId === ${JSON.stringify(session.id)}); return { evenements: l.length, genres: [...new Set(l.map((e) => e.k))].length, octets: r && r.octets, parts: r && r.parts, perdus: r && r.perdus }; })()`);
    const fin = (session.segments || []).filter((x) => x.status === 'final');
    res.verifs.confiance = { segments: fin.length, avecConfiance: fin.filter((x) => x.confiance).length, moy: fin.length ? +(fin.reduce((k, x) => k + ((x.confiance && x.confiance.moy) || 0), 0) / fin.length).toFixed(3) : null, motsFaibles: fin.reduce((k, x) => k + ((x.motsFaibles || []).length), 0) };
    console.log('   vérifs :', JSON.stringify(res.verifs));
  }
  fs.writeFileSync(path.join(DOSSIER, `${nom}-${VARIANTE}${EMUL ? '-tablette' : ''}${process.env.SOURCE ? '-' + process.env.SOURCE : ''}.json`), JSON.stringify(res));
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
