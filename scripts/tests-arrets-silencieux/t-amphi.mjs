// Banc « arrêts silencieux » (11/12/2026, docs/compte-rendu-arrets-silencieux.md). DONNÉES DE TEST UNIQUEMENT.
// Reproduit l'arrêt silencieux avec la cause trouvée : VRAI Deepgram derrière un « Wi-Fi d'amphi » (wifi-amphi.mjs :
// débit montant limité, coupure de 30 s), le même cours joué comme micro dans DEUX Chrome en parallèle — ancien code
// (5311) et nouveau (5310). Chrome NON headless, fenêtré hors écran, muet (--mute-audio), profil neuf.
//   node t-amphi.mjs   (prérequis : relais-jeton-deepgram, wifi-amphi, medrevise-reel-amphi(-avant), faux-deepgram-fidele
//   qui ne sert ici QUE le fichier cours.wav)
import fs from 'node:fs';
import path from 'node:path';
import { dormir, ok, TRAVAIL, lancerChrome } from '../tests-transcription-fiable/commun.mjs';
import { ouvrirApp, ouvrirCours, demarrer, arreter, etat, pastilles, attendusDates, motsDuTranscript, comparer, reference } from '../tests-transcription-fiable/banc.mjs';

const CTRL = 'http://localhost:54428';
const DEBUT = Number(process.env.DEBUT_S || 60), AVANT = Number(process.env.AVANT_S || 40), COUPURE = Number(process.env.COUPURE_S || 30), APRES = Number(process.env.APRES_S || 150);
const DOSSIER = path.join(TRAVAIL, 'resultats-arrets'); fs.mkdirSync(DOSSIER, { recursive: true });
const VARIANTES = (process.env.VARIANTES || 'avant,apres').split(',');
const BASES = { avant: 'http://localhost:5311', apres: 'http://localhost:5310' };

async function preparer(v, i) {
  const chrome = await lancerChrome({ port: 9440 + i, profil: 'amphi-' + v });
  const app = await ouvrirApp({ port: chrome.port, base: BASES[v], debut: DEBUT });
  ok(await ouvrirCours(app), v + ' : cours ouvert');
  ok(await demarrer(app, 'auto'), v + ' : session démarrée (micro)');
  // débit MONTANT du « Wi-Fi d'amphi » appliqué par Chrome lui-même (émulation réseau DevTools) : l'audio qui ne passe pas
  // reste dans le socket du navigateur (bufferedAmount), comme sur un vrai Wi-Fi saturé
  if (process.env.DEBIT_CHROME) { await app.send('Network.enable'); await app.send('Network.emulateNetworkConditions', { offline: false, latency: 40, downloadThroughput: -1, uploadThroughput: Number(process.env.DEBIT_CHROME) }); }
  return { v, chrome, app, chrono: [] };
}

const lancees = await Promise.all(VARIANTES.map(preparer));
let actif = true;
const releves = lancees.map((x) => (async () => {
  while (actif) {
    try { x.chrono.push({ t: Date.now(), e: await etat(x.app), p: await pastilles(x.app), mots: await x.app.ev(`(window.__transcription.lireEtat().session||{segments:[]}).segments.filter(s=>s.status==='final').reduce((n,s)=>n+s.text.split(/\\s+/).length,0)`) }); } catch (e) { /* page occupée */ }
    await dormir(2000);
  }
})());
await dormir(AVANT * 1000);
const attente = async (x) => x.app.ev(`(window.__transcription.mesuresChaine().ws||{}).octetsEnAttente||0`);
console.log('octets en attente avant la coupure :', JSON.stringify(await Promise.all(lancees.map(attente))));
const tCoupure = Date.now();
console.log(`coupure du Wi-Fi ${COUPURE} s`);
await fetch(`${CTRL}/__couper?s=${COUPURE}`, { method: 'POST' });
await dormir(COUPURE * 1000 + APRES * 1000);
actif = false; await Promise.all(releves);

for (const x of lancees) {
  const intervalles = await x.app.ev('window.__banc.intervalles()');
  const journal = await x.app.ev(`(window.__transcription.journalChaine||[]).filter(e=>e.k!=='keepalive').map(e=>({...e}))`);
  const session = await arreter(x.app);
  // nouveau code : le rattrapage à part continue après « Arrêter » ; on l'attend (≤ 4 min) puis on relit la session
  let finale = session;
  if (await x.app.ev('!!(window.__transcription && window.__transcription.attendreRattrapages)')) {
    await x.app.ev('Promise.race([window.__transcription.attendreRattrapages(), new Promise(r=>setTimeout(r,240000))]).then(()=>1)');
    finale = await x.app.S(`return await S.getOne('transcript_session', ${JSON.stringify(session.id)})`);
  }
  const attD = attendusDates(reference(), intervalles);
  const c = comparer(attD.map((m) => m.w), motsDuTranscript(finale));
  delete c.indicesPerdus;
  const coupureCours = journal.find((e) => e.k === 'moteur' && /ws fermé/.test(e.m || '') && e.t >= tCoupure);
  const reco = journal.filter((e) => e.k === 'jeton' && e.t >= tCoupure).length;
  const coupures = journal.filter((e) => e.k === 'moteur' && /^coupure/.test(e.m || '') && e.t >= tCoupure).map((e) => e.m);
  const derniersMots = finale.segments.filter((s) => s.status === 'final' && !s.retranscrit).reduce((m, s) => Math.max(m, s.t1), 0);
  const res = {
    variante: x.v, coupureS: COUPURE, intervalles, comparaison: c,
    reconnexionsApresCoupure: reco, coupuresParLeMoteur: coupures.length, raisonsCoupures: [...new Set(coupures)],
    finDuTexteEnDirect: derniersMots, dureeSession: finale.durationS,
    rattrapes: finale.segments.filter((s) => s.retranscrit && s.status === 'final').length,
    gardeFou: journal.filter((e) => e.k === 'garde-fou').length,
    marques: finale.segments.filter((s) => s.status === 'gap').map((s) => `${s.t0}-${s.t1} ${s.text}`),
    motsParPas: x.chrono.map((r) => [Math.round((r.t - tCoupure) / 1000), r.mots, (r.p.find((p) => p.cle === 'service') || {}).couleur]),
    rejeux: journal.filter((e) => e.k === 'rejeu' || e.k === 'rattrapage-debut' || e.k === 'rattrapage-fin'),
  };
  fs.writeFileSync(path.join(DOSSIER, `amphi-${x.v}.json`), JSON.stringify({ ...res, journal }, null, 1));
  console.log(`\n== ${x.v} : mots attendus ${c.attendus} · obtenus ${c.obtenus} · PERDUS ${c.perdus} · reconnexions après la coupure ${reco} · coupures par le moteur ${coupures.length} ${JSON.stringify(res.raisonsCoupures)}`);
  console.log(`   texte en direct jusqu'à ${derniersMots.toFixed(0)} s sur ${finale.durationS} s · rattrapés ${res.rattrapes} segments · marques ${JSON.stringify(res.marques)}`);
  console.log(`   mots au fil du temps (s après la coupure, mots, Service) : ${JSON.stringify(res.motsParPas.filter((_, i) => i % 5 === 0))}`);
  x.app.fermer(); x.chrome.arreter();
}
