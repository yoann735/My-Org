// Banc « Accueil › À retranscrire » (08/12/2026, docs/compte-rendu-retranscription.md). DONNÉES DE TEST.
// Deux sessions coupées hors ligne jusqu'à « Arrêter » ; puis Accueil › onglet « À retranscrire » › « Tout retranscrire »,
// et AUSSITÔT on part dans un autre écran (Bibliothèque) : la file doit continuer (pastille), et les deux sessions
// retrouver leur texte. (faux Deepgram :54420 + Vite « medrevise-banc-fiable » :5306)   node t-file-accueil.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { dormir, ok, BASE, DEEPGRAM, lancerChrome } from './commun.mjs';
import { ouvrirApp, ouvrirCours, demarrer, arreter, attendusDates, motsDuTranscript, comparer, reference } from './banc.mjs';

const IMG = fileURLToPath(new URL('../../docs/img/retranscription/', import.meta.url));
fs.mkdirSync(IMG, { recursive: true });
const dg = (p) => fetch(DEEPGRAM + p, { method: 'POST' }).then((r) => r.json()).catch(() => null);
const hors = async (app, on) => app.send('Network.emulateNetworkConditions', { offline: on, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
let echecs = 0;
const verif = (c, m, d) => { ok(c, m, d); if (!c) echecs++; };

const chrome = await lancerChrome({ port: 9415, profil: 'file-accueil' });
try {
  await dg('/__raz'); await dg('/__indice?t=30');
  const app = await ouvrirApp({ port: chrome.port, base: BASE, debut: 30 });
  verif(await ouvrirCours(app), 'cours ouvert');
  await app.send('Network.enable');
  const sessions = [];
  for (const [direct, coupure] of [[30, 100], [20, 80]]) {
    await app.ev(`(document.querySelector('.trx-retour')||{click(){}}).click(),1`); await dormir(800);
    verif(await demarrer(app, 'auto'), 'session démarrée');
    await dormir(direct * 1000);
    await hors(app, true); await dg(`/__geler?s=${coupure + 20}`);
    await dormir(coupure * 1000);
    const iv = await app.ev('window.__banc.intervalles()');
    const s = await arreter(app);
    sessions.push({ id: s.id, iv: iv[iv.length - 1], duree: s.durationS });
    await hors(app, false); await dg('/__geler?s=0');
    await app.ev('window.__banc.pause(),1'); await dormir(1500);
    console.log(`   session ${s.id} : ${s.segments.filter((x) => x.status === 'final').length} lignes, ${s.segments.filter((x) => x.status === 'gap').length} trou(s)`);
    await app.ev('window.__banc.lecture(),1');
  }
  await app.ev('window.__banc.pause(),1');

  // Accueil › À retranscrire
  await app.ev(`(()=>{const b=[...document.querySelectorAll('.sb-item, .sidebar button, .sidebar a, .sidebar [role=button]')].find(e=>/Accueil/.test(e.innerText||e.title||''));b&&b.click();return 1})()`);
  await dormir(1200);
  await app.ev(`([...document.querySelectorAll('.edt-seg .seg-btn')].find(b=>/retranscrire/i.test(b.innerText))||{click(){}}).click(),1`);
  verif(await app.attendre(`!!document.querySelector('[data-act=tout-retranscrire]')`, 15000), 'onglet « À retranscrire » : bouton « Tout retranscrire »');
  const n = await app.ev(`Number((document.querySelector('[data-a-retranscrire]')||{dataset:{}}).dataset.aRetranscrire||0)`);
  verif(n === 2, 'les 2 cours sont listés', String(n));
  await app.capture(path.join(IMG, 'accueil-a-retranscrire.png'));
  await app.clic(`document.querySelector('[data-act=tout-retranscrire]')`, 300);
  await dormir(800);
  // on part ailleurs aussitôt
  await app.ev(`(()=>{const b=[...document.querySelectorAll('.sb-item, .sidebar button, .sidebar a, .sidebar [role=button]')].find(e=>/Biblioth/.test(e.innerText||e.title||''));b&&b.click();return 1})()`);
  await dormir(2000);
  verif(await app.ev(`!document.querySelector('[data-a-retranscrire]') && !!document.querySelector('[data-retranscription-globale]')`), 'ailleurs dans l’app : la pastille de progression est là');
  await app.capture(path.join(IMG, 'pastille-ailleurs.png'));
  verif(await app.attendre(`!document.querySelector('[data-retranscription-globale]')`, 300000), 'file terminée');
  console.log('   file : ' + JSON.stringify(await app.ev('(()=>{const f=window.__fileRetranscription.lireFile();return {faits:f.faits,erreurs:f.erreurs}})()')));
  const ref = reference();
  for (const s of sessions) {
    const rec = await app.S(`return await S.getOne('transcript_session', ${JSON.stringify(s.id)})`);
    const de0 = s.iv.de;
    const att = attendusDates(ref, [s.iv]).filter((m) => m.t0 - de0 <= s.duree - 0.5);
    const c = comparer(att.map((m) => m.w), motsDuTranscript(rec));
    console.log(`   ${s.id} : attendus ${c.attendus} · PERDUS ${c.perdus} · en trop ${c.enTrop} · retranscrit ${JSON.stringify(rec.retranscrit)}`);
    verif(c.perdus <= Math.max(10, c.attendus * 0.05) && Array.isArray(rec.retranscrit), 'session retranscrite', `${c.perdus} perdus sur ${c.attendus}`);
  }
  // retour sur l'onglet : plus rien à faire
  await app.ev(`(()=>{const b=[...document.querySelectorAll('.sb-item, .sidebar button, .sidebar a, .sidebar [role=button]')].find(e=>/Accueil/.test(e.innerText||e.title||''));b&&b.click();return 1})()`);
  await dormir(2500);
  verif(await app.ev(`Number((document.querySelector('[data-a-retranscrire]')||{dataset:{}}).dataset.aRetranscrire||-1)`) === 0, 'onglet vide ensuite');
  await app.capture(path.join(IMG, 'accueil-fini.png'));
  app.fermer();
} catch (e) { console.log('❌ ' + (e && e.stack || e)); echecs++; } finally { chrome.arreter(); }
console.log(echecs ? `\n${echecs} échec(s)` : '\nTOUT VERT');
process.exit(echecs ? 1 : 0);
