// Banc « retranscrire un passage non transcrit » (08/12/2026, docs/compte-rendu-retranscription.md). DONNÉES DE TEST.
// Le cas réel : la connexion tombe pendant le cours et ne revient pas avant « Arrêter ». Scénario : cours joué comme
// micro, 40 s normales, réseau coupé (navigateur hors ligne + faux Deepgram gelé) pendant COUPURE_S (> 2 min : le tampon
// mémoire déborde, seul l'enregistrement local a tout), page du lecteur changée pendant la coupure, « Arrêter » HORS LIGNE,
// réseau rétabli, session ouverte en lecture : le bandeau « Retranscrire » doit apparaître ; un clic, et le texte de tout
// le passage revient (comparé MOT À MOT au texte connu), sur la page affichée quand il a été dit.
//   (faux Deepgram :54420 + Vite « medrevise-banc-fiable » :5306)  node t-retranscription.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { dormir, ok, TRAVAIL, BASE, DEEPGRAM, lancerChrome } from './commun.mjs';
import { ouvrirApp, ouvrirCours, demarrer, arreter, attendusDates, motsDuTranscript, comparer, reference } from './banc.mjs';

const COUPURE_S = Number(process.env.COUPURE_S || 150);
const DEBUT = 30;
const IMG = fileURLToPath(new URL('../../docs/img/retranscription/', import.meta.url));
fs.mkdirSync(IMG, { recursive: true });
const dg = (p) => fetch(DEEPGRAM + p, { method: 'POST' }).then((r) => r.json()).catch(() => null);
const hors = async (app, on) => app.send('Network.emulateNetworkConditions', { offline: on, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
const capture = (app, nom) => app.capture(path.join(IMG, nom));
const pageLue0 = (app) => app.ev(`(()=>{const e=document.querySelector('.pdfr-scroll');if(!e)return null;const pp=[...e.querySelectorAll('[data-page]')];const h=e.getBoundingClientRect().top+e.clientHeight/2;const v=pp.find(p=>{const r=p.getBoundingClientRect();return r.top<=h&&r.bottom>=h});return v?Number(v.dataset.page):null})()`);

const chrome = await lancerChrome({ port: 9414, profil: 'retranscription' });
let echecs = 0;
const verif = (c, m, d) => { ok(c, m, d); if (!c) echecs++; };
try {
  await dg('/__raz'); await dg(`/__indice?t=${DEBUT}`);
  const app = await ouvrirApp({ port: chrome.port, base: BASE, debut: DEBUT });
  verif(await ouvrirCours(app), 'cours ouvert');
  verif(await demarrer(app, 'auto'), 'session démarrée (micro)');
  await dormir(40000);

  // --- la coupure, jusqu'à « Arrêter »
  await app.send('Network.enable'); await hors(app, true); await dg(`/__geler?s=${COUPURE_S + 30}`);
  const tCoupure = await app.ev('window.__transcription.lireEtat().secondes');
  await dormir(COUPURE_S * 400);
  if (!process.env.SANS_PAGE) await app.ev(`(()=>{const e=document.querySelector('.pdfr-scroll');e.scrollTop=e.scrollHeight;return 1})()`);
  await dormir(1500);
  await dormir(COUPURE_S * 600);
  const intervalles = await app.ev('window.__banc.intervalles()');
  console.log('   captes : ' + JSON.stringify(await app.ev('window.__banc.captes.map(c=>({de:c.de,a:c.a,ok:!!c.confirme}))')) + ' · gum ' + (await app.ev('window.__banc.gum')));
  const session0 = await arreter(app);
  const trou0 = session0.segments.filter((s) => s.status === 'gap').map((s) => `${s.t0}-${s.t1} ${s.text}`);
  console.log(`   arrêt hors ligne : ${session0.segments.filter((s) => s.status === 'final').length} lignes, trous : ${trou0.join(' | ')}`);
  verif(session0.segments.some((s) => /hors ligne à l’arrêt/.test(s.text)), 'trou « hors ligne à l’arrêt » marqué');
  // vérité : l'audio que l'app a ENREGISTRÉ — après le clic « Arrêter », plus rien n'est pris (la piste du banc, elle,
  // tourne encore un instant) ; instant de cours 0 = début de la première capture
  const de0 = intervalles[0].de;
  const att = attendusDates(reference(), intervalles).filter((m) => m.t0 - de0 <= session0.durationS - 0.5);
  const avantRetrans = comparer(att.map((m) => m.w), motsDuTranscript(session0));
  console.log(`   AVANT retranscription : attendus ${avantRetrans.attendus} · PERDUS ${avantRetrans.perdus}`);
  const hp = session0.pagesLecteur || [];
  const avant = hp.length ? hp[0].page : null, apres = hp.length ? hp[hp.length - 1].page : null;
  console.log(`   page du lecteur : ${avant} puis ${apres} (changée à ${hp.length ? hp[hp.length - 1].t : '?'} s de cours, pendant la coupure qui commence à ${tCoupure} s)`);
  verif(Array.isArray(session0.pagesLecteur) && session0.pagesLecteur.length >= 1, 'historique des pages rangé dans la session', JSON.stringify(session0.pagesLecteur));

  // --- réseau revenu : la session est ouverte en lecture, le bandeau propose de retranscrire
  await hors(app, false); await dg('/__geler?s=0');
  verif(await app.attendre(`!!document.querySelector('[data-act=retranscrire]')`, 15000), 'bandeau « Retranscrire » affiché');
  const texteBandeau = await app.ev(`(document.querySelector('.trx-retranscrire')||{}).innerText||''`);
  console.log('   bandeau : ' + texteBandeau.replace(/\s+/g, ' '));
  if (!process.env.SANS_PAGE) await capture(app, 'bandeau.png');
  await app.clic(`document.querySelector('[data-act=retranscrire]')`, 300);
  await dormir(1500);
  if (!process.env.SANS_PAGE) await capture(app, 'en-cours.png');
  for (let k = 0; k < 4; k++) { await dormir(15000); console.log('   … ' + (await app.ev(`(document.querySelector('.trx-retranscrire')||{}).innerText||'(bandeau parti)'`)).replace(/\s+/g, ' ')); }
  const t0 = Date.now();
  verif(await app.attendre(`!document.querySelector('.trx-retranscrire')`, 240000), 'retranscription terminée (bandeau disparu)', `${Math.round((Date.now() - t0) / 1000)} s`);
  await dormir(1000);
  if (!process.env.SANS_PAGE) await capture(app, 'apres.png');
  const session1 = await app.S(`return await S.getOne('transcript_session', ${JSON.stringify(session0.id)})`);
  const c = comparer(att.map((m) => m.w), motsDuTranscript(session1));
  console.log(`   APRÈS retranscription : attendus ${c.attendus} · obtenus ${c.obtenus} · PERDUS ${c.perdus} · en trop ${c.enTrop}`);
  if (c.perdus) console.log('   perdus : ' + c.indicesPerdus.map((k) => `${att[k].w}@${att[k].t0}`).join(' '));
  console.log('   capté : ' + intervalles.map((x) => `${x.de.toFixed(1)}-${x.a.toFixed(1)} s du fichier`).join(', ') + ` · passage retranscrit : ${JSON.stringify(session1.retranscrit)}`);
  verif(c.perdus <= 3, 'mots du passage retrouvés', `${c.perdus} perdus sur ${c.attendus}`);
  verif(c.enTrop <= 3, 'aucun doublon', `${c.enTrop} en trop`);
  verif(!session1.segments.some((s) => /hors ligne à l’arrêt/.test(s.text)), 'marque du trou retirée');
  const ret = session1.segments.filter((s) => s.retranscrit && s.status === 'final');
  const pages = [...new Set(ret.map((s) => s.page))];
  console.log(`   lignes retranscrites : ${ret.length}, pages : ${pages.join(', ')}`);
  if (avant && apres && avant !== apres) verif(pages.includes(avant) && pages.includes(apres), 'lignes rangées sur la page affichée quand elles ont été dites', `${avant} puis ${apres}`);
  const tri = session1.segments.every((s, i, l) => !i || l[i - 1].t0 <= s.t0 + 1e-6);
  verif(tri, 'texte rangé dans l’ordre du cours');
  // plus rien à proposer
  await app.send('Page.reload'); await dormir(2500);
  const encore = await app.S(`const m=await import('/src/medrevise/transcription/retranscription.js');const s=await S.getOne('transcript_session', ${JSON.stringify(session0.id)});return (await m.passagesDeSession(s)).length`);
  verif(encore === 0, 'plus aucun passage proposé ensuite', String(encore));
  fs.writeFileSync(path.join(TRAVAIL, 'resultats', 'retranscription.json'), JSON.stringify({ avant: avantRetrans, apres: c, trou0, pages, session0: session0.segments, session1: session1.segments }, null, 1));
  app.fermer();
} catch (e) { console.log('❌ ' + (e && e.stack || e)); echecs++; } finally { chrome.arreter(); }
console.log(echecs ? `\n${echecs} échec(s)` : '\nTOUT VERT');
process.exit(echecs ? 1 : 0);
