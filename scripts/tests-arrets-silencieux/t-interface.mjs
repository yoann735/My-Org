// Banc « arrêts silencieux » (12/12/2026, docs/compte-rendu-arrets-silencieux.md) — INTERFACE sur ordinateur (1440×900),
// tablette (1024×1366, tactile) et téléphone (390×844, tactile). DONNÉES DE TEST UNIQUEMENT, faux Deepgram fidèle.
// Chrome NON headless, fenêtré hors écran, muet.
//  - arrêt silencieux simulé (le faux Deepgram rend des résultats VIDES sans erreur) : pastille Service ROUGE avec la raison,
//    flux relancé, texte qui reprend, passage rattrapé à sa place, incident au journal ;
//  - Réglages › Audio des transcriptions : liste des sessions, drapeau « Protégé » (posé tout seul après l'incident) ;
//  - « Exporter un diagnostic » : journaux de la chaîne GARDÉS par session (relus après rechargement) ;
//  - confiance enregistrée sur les nouveaux segments ; console sans erreur ; aucun débordement.
//   BASE=http://localhost:5306 DEEPGRAM=http://localhost:54420 node t-interface.mjs
import fs from 'node:fs';
import path from 'node:path';
import { dormir, ok, BASE, DEEPGRAM, lancerChrome } from '../tests-transcription-fiable/commun.mjs';
import { ouvrirApp, ouvrirCours, demarrer, arreter, pastilles } from '../tests-transcription-fiable/banc.mjs';

const IMG = new URL('../../docs/img/arrets-silencieux/', import.meta.url).pathname;
fs.mkdirSync(IMG, { recursive: true });
const dg = (p) => fetch(DEEPGRAM + p, { method: 'POST' }).then((r) => r.json()).catch(() => null);
const APPAREILS = { ordinateur: null, tablette: { width: 1024, height: 1366, mobile: true, touch: true }, telephone: { width: 390, height: 844, mobile: true, touch: true } };
const choix = (process.env.APPAREILS || 'ordinateur,tablette,telephone').split(',');
const chrome = await lancerChrome({ port: 9470, profil: 'arrets-ui', taille: '1440,1400' });
const rect = (app, sel) => app.ev(`(()=>{const e=document.querySelector(${JSON.stringify(sel)});if(!e)return null;const r=e.getBoundingClientRect();return {x:Math.max(0,r.x-8),y:Math.max(0,r.y-8),width:Math.min(innerWidth,r.width+16),height:r.height+16}})()`);
const motsDirect = (app) => app.ev(`(window.__transcription.lireEtat().session||{segments:[]}).segments.filter(s=>s.status==='final').reduce((n,s)=>n+s.text.split(/\\s+/).length,0)`);
let sessionIncident = null;

try {
  for (const nom of choix) {
    console.log(`\n=== ${nom}`);
    await dg('/__raz'); await dg('/__indice?t=900');
    const emul = APPAREILS[nom];
    const app = await ouvrirApp({ port: chrome.port, base: BASE, emulation: emul, debut: 900 });
    if (nom !== 'telephone') {
      ok(await ouvrirCours(app), `${nom} : cours ouvert`);
      ok(await demarrer(app, 'auto'), `${nom} : session démarrée (micro)`);
      await dormir(15000);
      const avant = await motsDirect(app);
      ok(avant > 10, `${nom} : le texte arrive`, `${avant} mots`);
      // ARRÊT SILENCIEUX : la connexion en cours ne rend plus que des résultats vides, sans erreur
      await dg('/__vide');
      const t0 = Date.now();
      const rouge = await app.attendre(`(()=>{const b=document.querySelector('.trx-chaine [data-cle="service"]');return !!b&&b.dataset.couleur==='rouge'&&/Aucun mot reçu/.test(b.dataset.raison||'')})()`, 45000);
      const delai = Math.round((Date.now() - t0) / 1000);
      const p = await pastilles(app);
      const svc = p.find((x) => x.cle === 'service') || {};
      ok(rouge, `${nom} : voix sans mots → Service ROUGE avec la raison (au bout de ${delai} s)`, svc.raison);
      const barre = await rect(app, '.trx-barre');
      if (barre) await app.capture(path.join(IMG, `${nom}-01-garde-fou-rouge.png`), barre);
      await dormir(20000);
      const apres = await motsDirect(app);
      ok(apres > avant + 10, `${nom} : flux relancé → le texte reprend`, `${avant} → ${apres} mots`);
      const j = await app.ev(`(window.__transcription.journalChaine||[]).filter(e=>['garde-fou','rattrapage-debut','rattrapage-fin','rattrapage-morceau','encodage','jeton'].includes(e.k)).map(e=>e.k)`);
      ok(j.includes('garde-fou') && j.includes('rattrapage-debut'), `${nom} : incident noté au journal, passage envoyé au rattrapage`, [...new Set(j)].join(', '));
      ok(j.includes('encodage'), `${nom} : encodage vérifié à la nouvelle connexion`);
      const id = await app.ev('window.__transcription.lireEtat().session.id');
      await app.ev('Promise.race([window.__transcription.attendreRattrapages(), new Promise(r=>setTimeout(r,60000))]).then(()=>1)');
      const s = await arreter(app);
      const ratt = s.segments.filter((x) => x.retranscrit && x.status === 'final');
      ok(ratt.length > 0 && !s.segments.some((x) => x.rattrapage && x.status === 'gap'), `${nom} : passage sans texte rattrapé à sa place depuis l'audio local`, `${ratt.length} segments, ${ratt.reduce((n, x) => n + x.text.split(/\s+/).length, 0)} mots`);
      const fin = s.segments.filter((x) => x.status === 'final');
      ok(fin.length && fin.every((x) => x.confiance && Number.isFinite(x.confiance.moy) && Number.isFinite(x.confiance.min) && Array.isArray(x.motsFaibles)), `${nom} : confiance moyenne/min + mots < 0,65 sur chaque nouveau segment`, `${fin.length} segments`);
      sessionIncident = id;
      // journal relu APRÈS rechargement
      await app.send('Page.reload'); await app.attendre(`document.readyState === 'complete'`, 30000); await dormir(2500);
      const jr = await app.ev(`(async()=>{const m=await import('/src/medrevise/transcription/journalSession.js');const l=await m.lireJournal(${JSON.stringify(id)});const r=(await m.resumeJournaux()).find(x=>x.sessionId===${JSON.stringify(id)});return {n:l.length, gf:l.filter(e=>e.k==='garde-fou').length, octets:r&&r.octets}})()`);
      ok(jr.n > 20 && jr.gf >= 1, `${nom} : journal de la session relu après rechargement (incident compris)`, `${jr.n} événements, ${jr.octets} octets compressés`);
      const prot = await app.ev(`(async()=>{const a=await import('/src/medrevise/transcription/audioLocal.js');const p=await a.sessionsProtegees();return p.get(${JSON.stringify(id)})||null})()`);
      ok(!!prot, `${nom} : audio de la session protégé automatiquement`, prot);
      await app.ev(`(()=>{const x=[...document.querySelectorAll('.hub-card')].find(e=>/MedRevise/.test(e.innerText||''));x&&x.click();return 1})()`); await dormir(1500);
    } else {
      await app.ev(`(()=>{const x=[...document.querySelectorAll('.hub-card')].find(e=>/MedRevise/.test(e.innerText||''));x&&x.click();return 1})()`); await dormir(1500);
    }
    // Réglages › Audio des transcriptions : sessions + « Protégé »
    await app.ev(`(()=>{const b=[...document.querySelectorAll('.sb-item, .sidebar button, .sidebar a, nav button, nav a, [role=button], button')].find(e=>/Réglages/.test(e.innerText||e.title||e.getAttribute('aria-label')||''));b&&b.click();return 1})()`);
    await dormir(2500);
    const aCarte = await app.attendre(`!!document.querySelector('.trx-espace-audio')`, 8000);
    ok(aCarte, `${nom} : Réglages → carte « Audio des transcriptions »`);
    if (aCarte) {
      await app.ev(`document.querySelector('.trx-espace-audio').scrollIntoView({block:'center'}),1`); await dormir(300);
      await app.clic(`document.querySelector('.trx-audio-sessions-bouton')`, 600);
      const lignes = await app.ev(`[...document.querySelectorAll('.trx-audio-session')].map(l=>({id:l.dataset.session,p:l.dataset.protege,t:l.innerText.replace(/\\s+/g,' ')}))`);
      ok(lignes.length > 0, `${nom} : une ligne par session avec le drapeau « Protégé »`, lignes.slice(0, 2).map((l) => l.t.slice(0, 80)).join(' | '));
      if (sessionIncident && nom !== 'telephone') ok((lignes.find((l) => l.id === sessionIncident) || {}).p === '1', `${nom} : la session de l'incident est cochée « Protégé »`);
      if (lignes.length) {
        const cible = lignes[0].id, etait = lignes[0].p;
        await app.clic(`document.querySelector('.trx-audio-session[data-session="${cible}"] input')`, 800);
        const apres = await app.ev(`(document.querySelector('.trx-audio-session[data-session="${cible}"]')||{dataset:{}}).dataset.protege`);
        ok(apres !== etait, `${nom} : décocher/cocher « Protégé » change le drapeau`, `${etait} → ${apres}`);
        await app.clic(`document.querySelector('.trx-audio-session[data-session="${cible}"] input')`, 800);
      }
      const zone = await app.ev(`(()=>{const e=document.querySelector('.trx-espace-audio');const r=e.getBoundingClientRect();return {x:Math.max(0,r.x-6),y:Math.max(0,r.y-6),width:Math.min(innerWidth,r.width+12),height:Math.min(900,r.height+12)}})()`);
      await app.capture(path.join(IMG, `${nom}-02-reglages-audio-protege.png`), zone);
    }
    ok(!(await app.ev(`document.documentElement.scrollWidth > innerWidth + 1`)), `${nom} : aucun débordement horizontal`);
    const diag = await app.ev(`(async()=>{const m=await import('/src/medrevise/lib/diagnosticExport.js');const d=await m.construireDiagnostic();const g=d.transcriptionChaine.journauxGardes||{};return {sessions:(g.resume||[]).length, recents:(g.recents||[]).map(r=>r.evenements.length), octets:(g.resume||[]).map(r=>r.octets)}})()`);
    ok(nom === 'telephone' || diag.sessions > 0, `${nom} : « Exporter un diagnostic » contient les journaux gardés`, JSON.stringify(diag));
    const erreurs = app.erreurs.filter((e) => !/GoTrueClient|ERR_INTERNET_DISCONNECTED|Failed to fetch|net::/.test(e));
    ok(!erreurs.length, `${nom} : console sans erreur`, erreurs.slice(0, 3).join(' | '));
    app.fermer();
  }
} finally { chrome.arreter(); }
const r = ok.resultats;
console.log(`\n${r.filter((x) => x.ok).length}/${r.length} vérifications vertes`);
