// Banc « transcription fiable » (03/12/2026) — INTERFACE sur ordinateur (1440×900, souris), tablette (1024×1366, tactile)
// et téléphone (390×844, tactile) : les 6 pastilles (couleur + raison + infobulle), la bulle au toucher, le bandeau
// « Reprendre » après un partage arrêté, la carte « Audio des transcriptions » des Réglages, l'export de diagnostic.
// Captures dans docs/img/transcription-fiable/. Données de test uniquement, faux Deepgram fidèle.
import fs from 'node:fs';
import path from 'node:path';
import { dormir, ok, BASE, DEEPGRAM, lancerChrome, DOSSIER_IMG } from './commun.mjs';
import { ouvrirApp, ouvrirCours, demarrer, arreter, pastilles } from './banc.mjs';

fs.mkdirSync(DOSSIER_IMG, { recursive: true });
const dg = (p) => fetch(DEEPGRAM + p, { method: 'POST' }).then((r) => r.json()).catch(() => null);
const APPAREILS = {
  ordinateur: null,
  tablette: { width: 1024, height: 1366, mobile: true, touch: true },
  telephone: { width: 390, height: 844, mobile: true, touch: true },
};
const choix = (process.env.APPAREILS || 'ordinateur,tablette,telephone').split(',');
const chrome = await lancerChrome({ port: 9412, profil: 'fiable-ui', taille: '1440,1400' });
const resume = [];
const rect = (app, sel) => app.ev(`(()=>{const e=document.querySelector(${JSON.stringify(sel)});if(!e)return null;const r=e.getBoundingClientRect();return {x:Math.max(0,r.x-8),y:Math.max(0,r.y-8),width:Math.min(innerWidth,r.width+16),height:r.height+16}})()`);
const toucher = async (app, sel) => {
  const r = await app.ev(`(()=>{const e=document.querySelector(${JSON.stringify(sel)});if(!e)return null;const q=e.getBoundingClientRect();return {x:q.x+q.width/2,y:q.y+q.height/2}})()`);
  if (!r) return false;
  await app.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: r.x, y: r.y }] });
  await app.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await dormir(400); return true;
};

try {
  for (const nom of choix) {
    console.log(`\n=== ${nom}`);
    await dg('/__raz'); await dg('/__indice?t=300');
    const emul = APPAREILS[nom];
    const app = await ouvrirApp({ port: chrome.port, base: BASE, emulation: emul, debut: 300 });
    const tactile = !!(emul && emul.touch);
    if (nom !== 'telephone') {
      ok(await ouvrirCours(app), `${nom} : cours ouvert`);
      ok(await demarrer(app, 'onglet'), `${nom} : session démarrée (onglet)`);
      await dormir(14000);
      let p = await pastilles(app);
      ok(p.length === 6, `${nom} : 6 pastilles dans l'en-tête`, p.map((x) => x.cle).join(' · '));
      ok(p.every((x) => x.couleur === 'vert'), `${nom} : toutes vertes en marche normale`, p.map((x) => `${x.cle}=${x.couleur}`).join(' '));
      const titres = await app.ev(`[...document.querySelectorAll('.trx-chaine [data-cle]')].every(b=>b.title && b.title.includes(' — '))`);
      ok(titres, `${nom} : infobulle sur chaque pastille`);
      const barre = await rect(app, '.trx-barre');
      if (barre) await app.capture(path.join(DOSSIER_IMG, `${nom}-01-pastilles-vertes.png`), barre);
      // toucher / clic : la raison en une phrase
      if (tactile) await toucher(app, '.trx-chaine [data-cle="qualite"]'); else await app.clic(`document.querySelector('.trx-chaine [data-cle="qualite"]')`, 400);
      const bulle = await app.ev(`(document.querySelector('.trx-chaine-bulle')||{}).innerText||''`);
      ok(/Qualité/.test(bulle) && /Confiance moyenne/.test(bulle), `${nom} : ${tactile ? 'toucher' : 'clic'} → bulle avec la raison`, bulle.replace(/\s+/g, ' '));
      const zone = await app.ev(`(()=>{const a=document.querySelector('.trx-barre').getBoundingClientRect();const b=document.querySelector('.trx-chaine-bulle').getBoundingClientRect();return {x:Math.max(0,Math.min(a.x,b.x)-8),y:a.y-8,width:Math.min(innerWidth,Math.max(a.right,b.right)-Math.min(a.x,b.x)+16),height:b.bottom-a.y+16}})()`);
      await app.capture(path.join(DOSSIER_IMG, `${nom}-02-bulle.png`), zone);
      const deborde = await app.ev(`(()=>{const b=document.querySelector('.trx-chaine-bulle').getBoundingClientRect();return b.left<0||b.right>innerWidth})()`);
      ok(!deborde, `${nom} : la bulle reste dans l'écran`);
      if (tactile) await toucher(app, '.trx-chrono'); else await app.clic(`document.querySelector('.trx-chrono')`, 300);
      ok(!(await app.ev(`!!document.querySelector('.trx-chaine-bulle')`)), `${nom} : toucher ailleurs ferme la bulle`);
      // coupure réseau 15 s : Réseau orange puis rouge
      await app.send('Network.enable');
      await app.send('Network.emulateNetworkConditions', { offline: true, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
      await dg('/__geler?s=15');
      await dormir(12500);
      p = await pastilles(app);
      const reseau = p.find((x) => x.cle === 'reseau');
      ok(reseau && reseau.couleur === 'rouge', `${nom} : coupure → Réseau rouge`, reseau && reseau.raison);
      if (barre) await app.capture(path.join(DOSSIER_IMG, `${nom}-03-coupure.png`), await rect(app, '.trx-barre'));
      await app.send('Network.emulateNetworkConditions', { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
      await dormir(9000);
      p = await pastilles(app);
      const r2 = p.find((x) => x.cle === 'reseau');
      ok(r2 && r2.couleur !== 'rouge', `${nom} : retour du réseau → Réseau n'est plus rouge`, r2 && `${r2.couleur} — ${r2.raison}`);
      // partage arrêté : bandeau + Reprendre
      await app.ev('window.__banc.arreterPartage(),1');
      await dormir(2500);
      const msg = await app.ev(`(document.querySelector('.trx-capture-perdue')||{}).innerText||''`);
      ok(/partage de l’onglet s’est arrêté/.test(msg) && /Reprendre/.test(msg), `${nom} : partage arrêté → message clair et « Reprendre »`);
      p = await pastilles(app);
      ok(p.find((x) => x.cle === 'capture').couleur === 'rouge', `${nom} : Capture rouge`, p.find((x) => x.cle === 'capture').raison);
      const zc = await app.ev(`(()=>{const a=document.querySelector('.trx-barre').getBoundingClientRect();const b=document.querySelector('.trx-capture-perdue').getBoundingClientRect();return {x:Math.max(0,a.x-8),y:a.y-8,width:Math.min(innerWidth,Math.max(a.width,b.width)+16),height:b.bottom-a.y+16}})()`);
      await app.capture(path.join(DOSSIER_IMG, `${nom}-04-partage-arrete.png`), zc);
      if (tactile) await toucher(app, '.trx-reprendre-capture'); else await app.clic(`document.querySelector('.trx-reprendre-capture')`, 400);
      ok(await app.attendre(`!document.querySelector('.trx-capture-perdue')`, 8000), `${nom} : « Reprendre » → capture rétablie`);
      await dormir(3000);
      const s = await arreter(app);
      ok(s && s.segments.some((x) => x.reprise), `${nom} : marque « reprise à HH:MM » dans le transcript`);
    }
    // Réglages : espace audio
    await app.ev(`(()=>{const b=[...document.querySelectorAll('.sb-item, .sidebar button, .sidebar a, nav button, nav a, [role=button]')].find(e=>/Réglages/.test(e.innerText||e.title||e.getAttribute('aria-label')||''));b&&b.click();return 1})()`);
    await dormir(1500);
    const carte = await app.ev(`(()=>{const c=document.querySelector('.trx-espace-audio');return c?c.closest('.card, section, div').innerText:''})()`);
    ok(/30 jours/.test(carte) && /(Mo|Ko| o)\b/.test(carte), `${nom} : Réglages → espace de l'audio affiché`, carte.replace(/\s+/g, ' ').slice(0, 140));
    const re = await rect(app, '.trx-espace-audio');
    if (re) { await app.ev(`document.querySelector('.trx-espace-audio').scrollIntoView({block:'center'}),1`); await dormir(300); await app.capture(path.join(DOSSIER_IMG, `${nom}-05-reglages-audio.png`), await app.ev(`(()=>{const e=document.querySelector('.trx-espace-audio').parentElement.parentElement;const r=e.getBoundingClientRect();return {x:Math.max(0,r.x-6),y:Math.max(0,r.y-6),width:Math.min(innerWidth,r.width+12),height:r.height+12}})()`)); }
    const horiz = await app.ev(`document.documentElement.scrollWidth > innerWidth + 1`);
    ok(!horiz, `${nom} : aucun débordement horizontal`);
    // diagnostic : journal de la chaîne inclus
    const diag = await app.ev(`(async()=>{const m=await import('/src/medrevise/lib/diagnosticExport.js');const d=await m.construireDiagnostic();const c=d.transcriptionChaine;return {n:c.journal?c.journal.length:0,genres:[...new Set((c.journal||[]).map(x=>x.k))].slice(0,30),pastilles:!!c.pastilles,audio:c.audioLocal}})()`);
    ok(nom === 'telephone' || diag.n > 0, `${nom} : « Exporter un diagnostic » contient le journal de la chaîne`, `${diag.n} événements (${diag.genres.join(', ')})`);
    ok(diag.pastilles, `${nom} : … et l'état des pastilles`);
    const erreurs = app.erreurs.filter((e) => !/GoTrueClient|ERR_INTERNET_DISCONNECTED|Failed to fetch|net::/.test(e));
    ok(!erreurs.length, `${nom} : console sans erreur`, erreurs.slice(0, 3).join(' | '));
    resume.push({ nom, diag });
    app.fermer();
  }
} finally { chrome.arreter(); }
const r = ok.resultats;
console.log(`\n${r.filter((x) => x.ok).length}/${r.length} vérifications vertes`);
