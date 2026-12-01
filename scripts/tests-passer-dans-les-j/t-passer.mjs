// « Passer dans les J » depuis le mode Apprentissage — scénarios du cahier des charges, À L'ÉCRAN (vrais clics souris sur
// l'ordinateur, vrais touchers sur l'iPad et le téléphone, vraie touche J). node t-passer.mjs ordi|tablette|tel
// Profil vidé, horloge simulée au 01/12/2026 10:00, 15 cartes de test (12 Nouvelles, 3 déjà dans les J).
import fs from 'node:fs';
import { appareil, jeu, dormir, sans, egal, memes } from './commun.mjs';

const type = process.argv[2] || 'ordi';
const b = await appareil(type);
const souris = type === 'ordi';
const J = '2026-12-01';
const ok = b.ok;
const evts = (jr, id, ev) => jr.filter((e) => e.card_id === id && e.details && e.details.evenement === ev);
// carte attendue = LA fonction pure du bouton « Passer en révision » (scheduler/noter.js) sur la carte d'avant, au même instant
const reference = (avant, le) => b.ev(`(async () => { const N = await __imp('/src/medrevise/scheduler/noter.js'); const S = await __imp('/src/medrevise/lib/storage.js');
  return N.passerEnRevision(${JSON.stringify(avant)}, { reglages: await S.getReglagesFC(), maintenant: new Date(${JSON.stringify(le)}) }).carte; })()`);
const backups = () => b.S(`const B = await S.getAll('backups'); return B.filter((x) => /passer-dans-les-j/.test(x.key)).map((x) => ({ key: x.key, n: ((x.data && x.data.questions) || (x.data && x.data.passes) || []).length }));`);
const passagesLS = () => b.S(`const r = await S.getOne('learning_set', 'learning_set'); return (r && r.passages) || {};`);
const vues = (ids) => b.ev(`(async () => { const V = await __imp('/src/medrevise/lib/vuesCartes.js'); const J = await __imp('/src/medrevise/journal/journal.js'); const m = V.compterVues(await J.toutLeJournal()); return ${JSON.stringify(ids)}.map((id) => m.get(id) || 0); })()`);

await b.vider();
await b.horloge(J, '10:00');
await b.semer(jeu(J));
await b.ouvrir();
const T0 = await b.toutes();
const JR0 = await b.journal();
const LS0 = await passagesLS();

/* =============== 1. PENDANT UNE SÉRIE =============== */
await b.apprentissage();
for (const id of ['nv-00', 'nv-01', 'j-1']) await b.cocher(id);
await b.clic(`document.querySelector('[data-act="lancer-selection"]')`, 1200);
await b.attendre(`!!document.querySelector('.alib-session .sfc-carte')`, 8000);
ok(await b.courante() === 'nv-00', 'série lancée sur la sélection (nv-00, nv-01, j-1) : 1re carte nv-00');
const btnSerie = `document.querySelector('.alib-etiquette [data-act="passer-j"]')`;
const infobulle = await b.ev(`(${btnSerie} || {}).title || ''`);
ok(!!infobulle && /Passer dans les J/.test(infobulle), 'recto : bouton « Passer dans les J » présent, avec infobulle', infobulle);
const prog0 = await b.ev(`document.querySelector('.sfc-prog').textContent`);
await b.capture('01-serie-recto-bouton');
// recto : un toucher, pas de fenêtre de confirmation
await b.clic(btnSerie, 1500);
const A1 = await b.carte('nv-00'); const JR1 = await b.journal();
const ev1 = evts(JR1, 'nv-00', 'passage_revision')[0];
ok(A1.nouvelle === false && !!ev1, 'recto : un toucher → nv-00 passée dans les J (sortie des Nouvelles, « passage_revision » au journal)', `due ${A1.dueDate}`);
ok(!(await b.ev(`!!document.querySelector('[role="dialog"], .modal, .sn-feuille')`)), 'aucune fenêtre de confirmation');
const ref1 = await reference(T0['nv-00'], ev1.reviewed_at);
ok(memes(sans(A1, 'updatedAt'), sans(ref1, 'updatedAt')), 'recto : carte (dueDate, état FSRS, tous les champs) identique à « Passer en révision » au même instant', `due ${A1.dueDate} · fsrs.due ${A1.fsrs && A1.fsrs.due} · state ${A1.fsrs && A1.fsrs.state}`);
const t1 = await b.toast();
ok(/^Passée dans les J/.test(t1) && /Annuler/.test(t1), 'message « Passée dans les J · Annuler »', t1.replace(/\s+/g, ' '));
ok(await b.courante() === 'nv-00' && await b.ev(`!!document.querySelector('.alib-etiquette [data-pastille-j="nv-00"]')`) && !(await b.ev(`!!${btnSerie}`)),
  'la série continue sur la même carte : pastille « J », bouton retiré');
ok(await b.ev(`document.querySelector('.sfc-prog').textContent`) === prog0 && await b.ev(`!document.querySelector('.sfc-verso')`), 'progression et face affichée inchangées', prog0);
await b.capture('02-serie-pastille-message');
// Annuler : état exact
await b.clic(`document.querySelector('[data-act="annuler-passer-j"]')`, 1500);
const A2 = await b.carte('nv-00'); const JR2 = await b.journal();
ok(egal(sans(A2, 'updatedAt'), sans(T0['nv-00'], 'updatedAt')) && memes(sans(A2, 'updatedAt'), sans(T0['nv-00'], 'updatedAt')), '« Annuler » : nv-00 exactement comme avant (tous les champs)');
ok(JR2.some((e) => e.details && e.details.evenement === 'annulation' && e.details.annule === ev1.id), 'journal : entrée d’annulation ajoutée (aucune ligne modifiée)', `${JR2.length} entrées`);
ok(!(await b.ev(`!!document.querySelector('[data-pastille-j="nv-00"]')`)) && await b.ev(`!!${btnSerie}`), 'pastille « J » retirée, bouton de nouveau proposé');
// on repasse nv-00 (recto) pour la suite, puis Su → la série continue
await b.clic(btnSerie, 1500);
ok((await b.carte('nv-00')).nouvelle === false, 'repassée dans les J (recto)');
await b.clic(`document.querySelector('.alib-session .sfc-carte')`, 500);
await b.clic(`document.querySelector('.alib-su')`, 800);
ok(await b.courante() === 'nv-01', 'Su → carte suivante nv-01 (la série continue normalement)');
// verso : raccourci clavier J (ordinateur) ou bouton (tactile)
await b.clic(`document.querySelector('.alib-session .sfc-carte')`, 600);
ok(await b.ev(`!!document.querySelector('.alib-session .sfc-verso')`) && await b.ev(`!!${btnSerie}`), 'verso de nv-01 : bouton présent');
const chevauche = await b.ev(`(() => { const a = (${btnSerie}).getBoundingClientRect(); const t = document.querySelector('[data-act="annuler-passer-j"]'); if (!t) return 'pas de message'; const c = t.getBoundingClientRect(); return !(a.right < c.left || c.right < a.left || a.bottom < c.top || c.bottom < a.top); })()`);
ok(chevauche === false, 'message affiché : « Annuler » ne recouvre jamais le bouton J (aucun toucher perdu)', String(chevauche));
if (souris) await b.touche('j', 'KeyJ', 74); else await b.clic(btnSerie, 1500);
await dormir(800);
const B1 = await b.carte('nv-01'); const JR3 = await b.journal();
const ev2 = evts(JR3, 'nv-01', 'passage_revision')[0];
const ref2 = ev2 && await reference(T0['nv-01'], ev2.reviewed_at);
ok(B1.nouvelle === false && !!ev2 && memes(sans(B1, 'updatedAt'), sans(ref2, 'updatedAt')), `verso : nv-01 passée dans les J ${souris ? 'à la touche J' : 'au toucher'} — identique à « Passer en révision »`, `due ${B1.dueDate}`);
ok(await b.ev(`!!document.querySelector('.alib-session .sfc-verso')`) && await b.ev(`!!document.querySelector('[data-pastille-j="nv-01"]')`), 'verso conservé, pastille « J »');
await b.capture('03-serie-verso-pastille');
// Su / Pas su / Skip après le passage : comportement d'avant
await b.clic(`document.querySelector('.alib-passu')`, 800);
ok(await b.courante() === 'j-1', 'Pas su → carte suivante j-1');
ok(!(await b.ev(`!!${btnSerie}`)), 'j-1 (déjà dans les J) : pas de bouton');
if (souris) { await b.touche('j', 'KeyJ', 74); ok(egal((await b.carte('j-1')), T0['j-1']), 'touche J sur une carte déjà dans les J : rien n’est écrit'); }
await b.clic(`document.querySelector('.alib-skip')`, 800);
ok(await b.courante() === 'nv-00', 'Skip → nv-00 revient (ordre de la file inchangé)');
ok(await b.ev(`!!document.querySelector('[data-pastille-j="nv-00"]')`), 'nv-00 garde sa pastille « J » dans la série');
// message : disparaît après 5 s
const tPresent = !!(await b.toast());
await dormir(5600);
ok(tPresent && !(await b.toast()), 'le message reste ~5 s puis disparaît');
// badge ×N et compteur de passages : Su ×2 sur nv-00 → ×1 comme avant
await b.clic(`document.querySelector('.alib-session .sfc-carte')`, 500); await b.clic(`document.querySelector('.alib-su')`, 800);
const LS1 = await passagesLS();
ok(LS1['nv-00'] === 1 && Object.keys(LS1).length === Object.keys(LS0).length + 1, '2ᵉ « Su » d’affilée sur nv-00 → compteur de passages ×1 (inchangé par le passage dans les J)', JSON.stringify(LS1));
await b.clic(`document.querySelector('.sfc-quitter')`, 900);

/* =============== 2. SÉANCE : même résultat qu'un « Passer en révision » fait en séance (ordinateur) =============== */
if (type === 'ordi') {
  await b.S(`await S.setMeta('seanceFC.choix', { nouvelles: { coche: true, max: 'tout' }, revisions: { coche: false, max: 'tout' }, retard: { coche: false, max: 'tout' }, parCours: false }); await S.setMeta('seanceFC', null); return 1;`);
  await b.aller('Réviser');
  await b.attendre(`!!document.querySelector('[data-sfa="demarrer"]')`, 15000); await dormir(500);
  await b.clic(`document.querySelector('[data-sfa="demarrer"]')`, 1500);
  await b.attendre(`!!document.querySelector('.sfc-carte')`, 15000);
  const x = await b.ev(`document.querySelector('.sfc-carte[data-carte]').dataset.carte`);
  await b.clic(`document.querySelector('.sfc-carte')`, 500);
  await b.clic(`document.querySelector('[data-nouvelle="passer"]')`, 1500);
  const X = await b.carte(x); const JRs = await b.journal();
  const evS = evts(JRs, x, 'passage_revision')[0];
  const champs = (c) => sans({ ...c, fsrs: sans(c.fsrs, 'majLe') }, 'id', 'recto', 'verso', 'updatedAt');
  const N0 = await b.carte('nv-00');
  ok(X.nouvelle === false && memes(champs(X), champs(N0)), `séance : « Passer en révision » sur ${x} → mêmes dueDate, j0Date, intervalle et état FSRS que nv-00 passée depuis l’Apprentissage`,
    `due ${X.dueDate} = ${N0.dueDate} · fsrs.due ${X.fsrs.due} = ${N0.fsrs.due}`);
  const evA = evts(JRs, 'nv-00', 'passage_revision').pop();
  ok(memes(sans(evS, 'id', 'card_id', 'reviewed_at'), sans({ ...evA, details: evA.details }, 'id', 'card_id', 'reviewed_at')) || memes(sans({ ...evS, state_before: null, state_after: { ...evS.state_after, fsrs: sans(evS.state_after.fsrs, 'majLe') } }, 'id', 'card_id', 'reviewed_at'), sans({ ...evA, state_before: null, state_after: { ...evA.state_after, fsrs: sans(evA.state_after.fsrs, 'majLe') } }, 'id', 'card_id', 'reviewed_at')),
    'journal : même événement (passage_revision, sans note) que la séance');
  ok(egal(await vues(['nv-00', 'nv-01', x]), [0, 0, 0]), 'compteur de vues : un passage dans les J ne compte pas comme une vue (comme en séance)');
  // on remet la carte de la séance comme avant (renoter → Garder en nouvelle) pour ne pas fausser la suite
  await b.clic(`document.querySelector('.sfc-quitter')`, 900).catch(() => {});
  await b.S(`await S.put('questions', ${JSON.stringify(T0[x] || {})}); await S.setMeta('seanceFC', null); return 1;`);
}
// partie menu : sélection mémorisée vidée et app rechargée (la sélection de la série survit, c'est voulu)
await b.ev(`(localStorage.removeItem('medrevise.apprentissage.selection'), 1)`);
await b.ouvrir();

/* =============== 3. MENU APPRENTISSAGE =============== */
await b.apprentissage();
const ordreAvant = await b.ordreListe();
const btnVignette = (id) => `document.querySelector('.alib2-carte[data-carte="${id}"] [data-act="passer-j"]')`;
ok(await b.ev(`!!${btnVignette('nv-02')}`) && !(await b.ev(`!!${btnVignette('j-1')}`)) && !(await b.ev(`!!${btnVignette('nv-00')}`)),
  'liste : bouton sur les Nouvelles (nv-02), absent sur les cartes déjà dans les J (j-1, nv-00)');
const ib = await b.ev(`${btnVignette('nv-02')}.title`);
ok(/Passer dans les J/.test(ib), 'infobulle du bouton de la vignette', ib);
if (souris) { await b.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 5, y: 5 }); await dormir(200); }
const opRepos = await b.ev(`getComputedStyle(${btnVignette('nv-02')}).opacity`);
ok(souris ? opRepos === '0' : opRepos === '1', souris ? 'ordinateur : bouton discret, visible au survol (comme l’étoile)' : 'tactile : bouton toujours visible', `opacité ${opRepos}`);
await b.clic(btnVignette('nv-02'), 1500);
const C1 = await b.carte('nv-02');
ok(C1.nouvelle === false && /^Passée dans les J/.test(await b.toast()), 'une carte : nv-02 passée dans les J, message « Passée dans les J · Annuler »');
ok(!(await b.ev(`!!${btnVignette('nv-02')}`)) && !(await b.ev(`!!document.querySelector('.alib2-carte[data-carte="nv-02"] .alib2-tag.nouvelle')`)), 'vignette : étiquette « Nouvelle » et bouton retirés');
await b.capture('04-menu-une-carte');
await b.clic(`document.querySelector('[data-act="annuler-passer-j"]')`, 1500);
ok(egal(sans(await b.carte('nv-02'), 'updatedAt'), sans(T0['nv-02'], 'updatedAt')) && await b.ev(`!!${btnVignette('nv-02')}`), '« Annuler » : nv-02 exactement comme avant, bouton de retour');
// 10 cartes : 7 Nouvelles + 3 déjà dans les J
const lot = ['nv-03', 'nv-04', 'nv-05', 'nv-06', 'nv-07', 'nv-08', 'nv-09', 'j-1', 'j-2', 'j-3'];
for (const id of lot) await b.cocher(id);
const sel0 = await b.ev(`+document.querySelector('.alib2-selbarre').dataset.selection`);
const btnLot = `document.querySelector('[data-act="passer-j-selection"]')`;
const libLot = await b.ev(`${btnLot}.innerText.replace(/\\s+/g, ' ').trim()`);
ok(sel0 === 10 && libLot === 'Passer dans les J (7)', 'sélection de 10 cartes (dont 3 déjà dans les J) : bouton « Passer dans les J (7) »', libLot);
await b.capture('05-menu-selection-barre');
const avantLot = await b.toutes(); const bk0 = await backups(); const JRl0 = await b.journal();
await b.clic(btnLot, 2500);
const apresLot = await b.toutes(); const bk1 = await backups(); const JRl1 = await b.journal();
const passees = lot.slice(0, 7).filter((id) => apresLot[id].nouvelle === false);
ok(passees.length === 7, '7 Nouvelles passées dans les J', passees.join(' '));
const refOk = [];
for (const id of lot.slice(0, 7)) { const e = evts(JRl1, id, 'passage_revision').pop(); refOk.push(!!e && memes(sans(apresLot[id], 'updatedAt'), sans(await reference(avantLot[id], e.reviewed_at), 'updatedAt'))); }
ok(refOk.every(Boolean), 'chacune identique à « Passer en révision » (dueDate, FSRS)', refOk.join(','));
ok(['j-1', 'j-2', 'j-3'].every((id) => egal(apresLot[id], avantLot[id])), 'les 3 cartes déjà dans les J : inchangées');
ok(Object.keys(avantLot).filter((id) => !lot.slice(0, 7).includes(id)).every((id) => egal(apresLot[id], avantLot[id])), 'aucune autre carte modifiée');
ok(bk1.length === bk0.length + 1 && bk1.some((x) => /^pre-passer-dans-les-j-/.test(x.key) && x.n === 7), 'putBackup avant le lot (7 cartes sauvegardées)', JSON.stringify(bk1));
ok(JRl1.length - JRl0.length === 7, 'journal : 7 événements ajoutés', `${JRl0.length} → ${JRl1.length}`);
const tLot = (await b.toast()).replace(/\s+/g, ' ');
ok(/^7 cartes passées dans les J · 3 déjà dans les J, inchangées/.test(tLot) && /Annuler/.test(tLot), 'message exact (dit que 3 étaient déjà dans les J)', tLot);
ok(await b.ev(`+document.querySelector('.alib2-selbarre').dataset.selection`) === 10 && !(await b.ev(`!!${btnLot}`)), 'sélection inchangée (10) ; plus aucune Nouvelle dedans : bouton de lot retiré');
ok(egal(await b.ordreListe(), ordreAvant), 'ordre de la liste inchangé');
await b.capture('06-menu-lot-message');
await b.clic(`document.querySelector('[data-act="annuler-passer-j"]')`, 2500);
const apresAnnul = await b.toutes(); const JRl2 = await b.journal();
ok(Object.keys(avantLot).every((id) => egal(sans(apresAnnul[id], 'updatedAt'), sans(avantLot[id], 'updatedAt'))), '« Annuler » : les 7 cartes exactement comme avant, aucune autre touchée');
ok(JRl2.filter((e) => e.details && e.details.evenement === 'annulation').length - JRl1.filter((e) => e.details && e.details.evenement === 'annulation').length === 7, 'journal : 7 entrées d’annulation');
ok((await backups()).some((x) => /^pre-annuler-passer-dans-les-j-/.test(x.key)), 'putBackup avant l’annulation du lot');
ok(await b.ev(`(${btnLot} || {}).innerText || ''`).then((t) => /\(7\)/.test(t)), 'bouton « Passer dans les J (7) » de retour');
// non-régression du mode Apprentissage
ok(egal(await passagesLS(), LS1), 'compteur de passages (×N) : inchangé par les actions du menu');
const badge = await b.ev(`(document.querySelector('.alib2-carte[data-carte="nv-00"] [data-passages]') || {}).textContent || ''`);
ok(badge === '×1', 'badge « ×1 » toujours affiché sur nv-00', badge);
await b.clic(`document.querySelector('[data-act="vider-selection"]')`, 400);
ok(!(await b.ev(`!!document.querySelector('.alib2-selbarre')`)), 'Vider la sélection : comme avant');

// synchro (ordinateur, faux Supabase) : les cartes partent au cloud, rien n'y est supprimé
if (type === 'ordi') {
  await b.ev(`(window.dispatchEvent(new Event('online')), 1)`); await dormir(6000);
  const etat = await (await fetch('http://localhost:54399/__etat')).json();
  const lignes = etat.rows.filter((r) => r.store === 'questions' && /^(nv|j)-/.test(r.record_id));
  const nv03 = lignes.find((r) => r.record_id === 'nv-03');
  const local = await b.carte('nv-03');
  ok(lignes.length === 15 && lignes.every((r) => !r.deleted) && nv03 && (nv03.data || nv03.payload || {}).nouvelle !== false,
    'synchro : les 15 cartes au faux cloud, aucune suppression, nv-03 remise (Nouvelle) après l’annulation', `${lignes.length} lignes · nv-03 nouvelle=${(nv03 && (nv03.data || nv03.payload || {}).nouvelle)} · locale ${local.nouvelle}`);
  const nj = (etat.journalRevisions && etat.journalRevisions.n) || 0;
  ok(nj > 0, 'journal des révisions envoyé au faux cloud (canal existant, ajout seul)', `${nj} entrées`);
}

const res = { type, resultats: b.resultats };
fs.mkdirSync(new URL('./resultats/', import.meta.url), { recursive: true });
fs.writeFileSync(new URL(`./resultats/passer-${type}.json`, import.meta.url), JSON.stringify(res, null, 1));
process.exit(b.fin() ? 1 : 0);
