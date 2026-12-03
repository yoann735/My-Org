// Banc « transcription fiable » (03/12/2026) — outils communs aux scénarios. DONNÉES DE TEST UNIQUEMENT.
import fs from 'node:fs';
import path from 'node:path';
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';
import { cdp, dormir, TRAVAIL, DEEPGRAM } from './commun.mjs';

/* SOURCE AUDIO DU BANC, injectée dans la page AVANT l'app : getUserMedia (micro, son du Mac) et getDisplayMedia (onglet)
   rendent la même source, un <audio> qui lit cours.wav, relié à des MediaStreamDestination — JAMAIS aux haut-parleurs.
   Contrôles (window.__banc) : lire à partir d'un instant, pause/reprise (silence), débrancher/rebrancher le micro,
   arrêter le partage. Les intervalles du fichier réellement captés sont relevés (vérité du banc). */
export const INJECTION = (deepgram) => `(() => {
  const md = navigator.mediaDevices; if (!md) return;
  const B = window.__banc = { debut: 0, branche: true, pistes: [], captes: [], gum: 0, gdm: 0 };
  let ac = null, src = null, el = null;
  const pret = async () => {
    if (ac) return;
    ac = new AudioContext(); try { await ac.resume(); } catch (e) {}
    el = new Audio(); el.crossOrigin = 'anonymous'; el.preload = 'auto'; el.src = ${JSON.stringify(deepgram + '/cours.wav')};
    src = ac.createMediaElementSource(el); // aucune connexion vers ac.destination : rien ne sort
    await new Promise((r) => { el.addEventListener('loadedmetadata', r, { once: true }); el.load(); });
    el.currentTime = B.debut; await el.play(); B.el = el;
  };
  const piste = async (avecVideo) => {
    await pret();
    const dest = ac.createMediaStreamDestination(); src.connect(dest);
    const flux = dest.stream; const p = flux.getAudioTracks()[0];
    const c = { de: el.currentTime, a: null, p };
    B.captes.push(c); B.pistes.push(p);
    p.addEventListener('ended', () => { if (c.a == null) c.a = el.currentTime; });
    const st = p.stop.bind(p); p.stop = () => { if (c.a == null) c.a = el.currentTime; st(); };
    if (avecVideo) { const cv = document.createElement('canvas'); cv.width = 320; cv.height = 180; const g = cv.getContext('2d'); g.fillStyle = '#123'; g.fillRect(0, 0, 320, 180); const v = cv.captureStream(1).getVideoTracks()[0]; flux.addTrack(v); }
    return flux;
  };
  // vérité du banc : un intervalle ne commence qu'au premier bloc PCM réellement remis par le worklet de l'app
  // (avant, l'audio joue mais l'app n'a pas encore fini de monter sa chaîne : ce n'est pas un mot « perdu » par un incident)
  const AWN = window.AudioWorkletNode;
  if (AWN) window.AudioWorkletNode = class extends AWN { constructor(...a) { super(...a); let vu = false; this.port.addEventListener('message', () => { if (vu) return; vu = true; const c = B.captes.filter((x) => !x.confirme && x.a == null).pop(); if (c && el) { c.de = Math.max(c.de, el.currentTime - 0.15); c.confirme = true; } }); } };
  const gum0 = md.getUserMedia.bind(md);
  md.getUserMedia = async (c) => {
    if (!c || !c.audio) return gum0(c);
    B.gum++;
    if (!B.branche) { const e = new Error('Requested device not found'); e.name = 'NotFoundError'; throw e; }
    return piste(false);
  };
  md.getDisplayMedia = async () => { B.gdm++; return piste(true); };
  const enum0 = md.enumerateDevices.bind(md);
  md.enumerateDevices = async () => { const l = await enum0(); return B.branche ? l : l.filter((d) => d.kind !== 'audioinput'); };
  const finir = (p) => { if (p.readyState === 'live') { const c = B.captes.find((x) => x.p === p); if (c && c.a == null) c.a = el.currentTime; p.dispatchEvent(new Event('ended')); } };
  B.debrancher = () => { B.branche = false; B.pistes.forEach(finir); md.dispatchEvent(new Event('devicechange')); };
  B.rebrancher = () => { B.branche = true; md.dispatchEvent(new Event('devicechange')); };
  B.arreterPartage = () => { B.pistes.forEach(finir); };
  B.pause = () => el && el.pause();
  B.lecture = () => el && el.play();
  B.position = () => (el ? el.currentTime : null);
  // seules les pistes dont l'app a réellement reçu des blocs comptent (une piste d'essai pour la permission n'est pas « captée »)
  B.intervalles = () => B.captes.filter((c) => c.confirme).map((c) => ({ de: c.de, a: c.a == null ? (el ? el.currentTime : c.de) : c.a }));
})();`;

/** PDF de test (3 pages) pour le cours du banc */
export async function pdfBanc() {
  const f = path.join(TRAVAIL, 'cours-banc.pdf');
  if (fs.existsSync(f)) return f;
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  for (const t of ['Ostéologie et histologie osseuse', 'Myologie du membre supérieur', 'Physiologie rénale']) {
    const p = doc.addPage([960, 540]);
    p.drawRectangle({ x: 0, y: 0, width: 960, height: 540, color: rgb(1, 1, 1) });
    p.drawText(t, { x: 60, y: 440, size: 36, font, color: rgb(0.1, 0.1, 0.2) });
    p.drawText('Banc transcription fiable — document de test', { x: 60, y: 380, size: 18, font, color: rgb(0.3, 0.3, 0.4) });
  }
  fs.writeFileSync(f, await doc.save());
  return f;
}

export const COURS = 'f-banc-fiable';

/** Ouvre l'app (onglet neuf) avec la source injectée, sème le cours de test, ouvre le lecteur et l'onglet Transcript */
export async function ouvrirApp({ port, base, emulation = null, debut = 0 }) {
  const app = await cdp(port, { url: 'about:blank' });
  await app.send('Page.addScriptToEvaluateOnNewDocument', { source: INJECTION(DEEPGRAM) + `;window.__banc && (window.__banc.debut = ${debut});` });
  if (emulation) {
    await app.send('Emulation.setDeviceMetricsOverride', { width: emulation.width, height: emulation.height, deviceScaleFactor: 1, mobile: !!emulation.mobile });
    if (emulation.touch) await app.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
  }
  await app.send('Page.navigate', { url: base + '/medrevise' });
  await app.attendre(`document.readyState === 'complete'`, 30000);
  await app.ev(`(localStorage.setItem('app.current', '"medrevise"'), 1)`);
  await app.send('Page.reload'); await app.attendre(`document.readyState === 'complete'`, 30000); await dormir(2500);
  const pdf = fs.readFileSync(await pdfBanc()).toString('base64');
  await app.S(`const bin=(b)=>{const s=atob(b);const a=new Uint8Array(s.length);for(let i=0;i<s.length;i++)a[i]=s.charCodeAt(i);return new Blob([a],{type:'application/pdf'})};
  await S.put('sources',{id:'src-fiable',nom:'Banc fiable',couleur:'#2dd4bf'});await S.put('matieres',{id:'mat-fiable',nom:'Anatomie (banc)',sourceId:'src-fiable'});
  const p1=await S.putBlob(bin(${JSON.stringify(pdf)}));
  await S.put('fiches',{id:'${COURS}',matiereId:'mat-fiable',dossierId:null,titre:'Cours du banc fiable',type:'standard',pdfId:p1,pdfName:'cours-banc.pdf',dateImport:'2026-12-03'});return 1`);
  await app.send('Page.reload'); await app.attendre(`document.readyState === 'complete'`, 30000); await dormir(3000);
  return app;
}

export async function ouvrirCours(app, titre = 'Cours du banc fiable') {
  await app.ev(`(()=>{const x=[...document.querySelectorAll('.hub-card')].find(e=>/MedRevise/.test(e.innerText||''));x&&x.click();return 1})()`); await dormir(1200);
  await app.ev(`(()=>{const b=[...document.querySelectorAll('.sb-item, .sidebar [role=button], .sidebar button, .sidebar a')].find(e=>/Biblioth/.test(e.innerText||e.title||''));b&&b.click();return 1})()`); await dormir(1000);
  await app.ev(`(()=>{const r=[...document.querySelectorAll('button')].find(b=>(b.title||'')==='Revenir à la liste'||b.getAttribute('aria-label')==='Retour');r&&r.click();return 1})()`); await dormir(700);
  for (let k = 0; k < 5; k++) {
    await app.ev(`(([...document.querySelectorAll('.lt-fiche')].find(e=>e.innerText.trim().startsWith(${JSON.stringify(titre)}))||{querySelector:()=>null}).querySelector('.lt-rangee')||{click(){}}).click(),1`);
    if (await app.attendre(`!!document.querySelector('.pdfr-scroll')`, 5000)) return true;
    await dormir(800);
  }
  return false;
}

/** Démarre une transcription (source 'auto' = micro, ou 'onglet') par l'interface */
export async function demarrer(app, source = 'auto') {
  await app.ev(`([...document.querySelectorAll('.pm-seg-btn')].find(x=>x.innerText.trim().startsWith('Transcript'))||{click(){}}).click(),1`); await dormir(900);
  for (let essai = 0; essai < 4 && !(await app.ev(`window.__transcription && window.__transcription.lireEtat().phase==='live'`)); essai++) {
    if (!(await app.ev(`!!document.querySelector('.trx-feuille select')`))) { await app.ev(`([...document.querySelectorAll('.trx-accueil button')].find(x=>/Transcrire le cours/.test(x.innerText))||{click(){}}).click(),1`); await dormir(1500); }
    await app.ev(`([...document.querySelectorAll('button')].find(x=>/^Passer$/.test(x.innerText.trim()))||{click(){}}).click(),1`);
    if (!(await app.attendre(`!!document.querySelector('.trx-feuille select')`, 6000))) continue;
    await app.ev(`(()=>{const s=document.querySelector('.trx-feuille select');const o=[...s.options].find(o=>o.value===${JSON.stringify(source)});if(!o)return 0;Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype,'value').set.call(s,o.value);s.dispatchEvent(new Event('change',{bubbles:true}));return 1})()`);
    await dormir(800);
    await app.attendre(`(()=>{const x=[...document.querySelectorAll('.trx-feuille button')].filter(x=>/Démarrer|Reprendre/.test(x.innerText)).pop();return !!x&&!x.disabled})()`, 10000);
    await app.send('Page.bringToFront');
    await app.clic(`[...document.querySelectorAll('.trx-feuille button')].filter(x=>/Démarrer|Reprendre/.test(x.innerText)).pop()`, 500);
    await app.attendre(`window.__transcription.lireEtat().phase==='live'`, 12000);
  }
  return app.ev(`window.__transcription.lireEtat().phase==='live'`);
}

export const etat = (app) => app.ev(`(()=>{const e=window.__transcription.lireEtat();return {phase:e.phase,conn:e.conn,secondes:e.secondes,segments:e.session?e.session.segments.length:0,id:e.session&&e.session.id,capture:e.capture||null}})()`);
export const pastilles = (app) => app.ev(`[...document.querySelectorAll('.trx-chaine [data-cle]')].map(b=>({cle:b.dataset.cle,couleur:b.dataset.couleur,raison:b.dataset.raison}))`).catch(() => []);

/** Arrête la session par le bouton ; rend la session lue dans IndexedDB (ce qui est vraiment sauvé) */
export async function arreter(app) {
  const id = await app.ev(`window.__transcription.lireEtat().session && window.__transcription.lireEtat().session.id`);
  await app.clic(`document.querySelector('.trx-stop')`, 300);
  await app.attendre(`window.__transcription.lireEtat().phase==='idle'`, 15000);
  await dormir(800);
  return app.S(`return await S.getOne('transcript_session', ${JSON.stringify(id)})`);
}

/* ---------------- comparaison chiffrée au texte connu ---------------- */
const norm = (w) => w.toLocaleLowerCase('fr').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9’']/g, '').replace(/’/g, "'");
/** mots attendus : ceux du fichier dont l'audio a été capté (intervalles), sans les mots à cheval sur un bord */
export function attendusDates(reference, intervalles) {
  return reference.mots.filter((m) => intervalles.some((iv) => m.t0 >= iv.de + 0.3 && m.t1 <= iv.a - 0.3)).map((m) => ({ w: norm(m.w), t0: m.t0 })).filter((m) => m.w);
}
export function attendus(reference, intervalles) { return attendusDates(reference, intervalles).map((m) => m.w); }
export function motsDuTranscript(session) {
  return (session.segments || []).filter((s) => s.status === 'final' || s.status === 'uncertain').flatMap((s) => s.text.split(/\s+/)).map(norm).filter(Boolean);
}
/** alignement glouton avec resynchronisation (séquences presque identiques) : perdus, en trop, communs */
export function comparer(att, obt) {
  let i = 0, j = 0, communs = 0; const perdus = []; let enTrop = 0;
  while (i < att.length && j < obt.length) {
    if (att[i] === obt[j]) { communs++; i++; j++; continue; }
    // cherche la plus proche resynchronisation (4 mots identiques à la suite)
    let best = null;
    for (let d = 1; d < 400 && !best; d++) {
      for (let a = 0; a <= d && !best; a++) {
        const di = a, dj = d - a;
        if (i + di + 3 < att.length && j + dj + 3 < obt.length && att[i + di] === obt[j + dj] && att[i + di + 1] === obt[j + dj + 1] && att[i + di + 2] === obt[j + dj + 2] && att[i + di + 3] === obt[j + dj + 3]) best = { di, dj };
      }
    }
    if (!best) break;
    for (let k = 0; k < best.di; k++) perdus.push(i + k);
    enTrop += best.dj; i += best.di; j += best.dj;
  }
  for (; i < att.length; i++) perdus.push(i);
  enTrop += obt.length - j;
  return { attendus: att.length, obtenus: obt.length, communs, perdus: perdus.length, enTrop, extraitPerdus: perdus.slice(0, 30).map((k) => att[k]).join(' '), indicesPerdus: perdus };
}
export const reference = () => JSON.parse(fs.readFileSync(path.join(TRAVAIL, 'reference.json'), 'utf8'));
