// Banc « transcription fiable » — synthèse des résultats (TRAVAIL/resultats/*.json) pour le compte rendu :
// mots perdus avant / après par scénario, et le parcours des pastilles (changements de couleur + raison, en s depuis l'incident).
//   node scripts/tests-transcription-fiable/rapport.mjs [suffixe]   (suffixe : '' ou '-tablette')
import fs from 'node:fs';
import path from 'node:path';
import { TRAVAIL } from './commun.mjs';
// mêmes clés et titres que t-scenarios.mjs (qui lance Chrome dès son import)
const SCENARIOS = Object.fromEntries([
  ['temoin', 'Sans incident (témoin)'], ['coupure5', 'Coupure réseau 5 s'], ['coupure30', 'Coupure réseau 30 s'], ['coupure120', 'Coupure réseau 2 min'],
  ['silence60', 'Silence de 60 s'], ['jeton', 'Jeton expiré à la reconnexion'], ['erreur', 'Erreur Deepgram simulée'], ['grant', 'Service de jeton en panne 20 s'],
  ['micro', 'Micro débranché puis rebranché'], ['microchange', 'Changement de micro'], ['partage', 'Partage arrêté puis repris'], ['cache20', 'Onglet caché 20 min'],
  ['qualite', 'Confiance basse (salle bruyante simulée)'], ['deuxheures', 'Session de 2 h sans incident'],
].map(([k, titre]) => [k, { titre }]));

const D = path.join(TRAVAIL, 'resultats');
const suf = process.argv[2] || '';
const lire = (n, v) => { const f = path.join(D, `${n}-${v}${suf}.json`); return fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, 'utf8')) : null; };
const pct = (c) => (c.attendus ? ((100 * c.perdus) / c.attendus).toFixed(1) : '—');

console.log('| Scénario | Avant : perdus / attendus | Avant : état à la fin | Après : perdus / attendus | Après : état à la fin |');
console.log('|---|---|---|---|---|');
for (const [nom, sc] of Object.entries(SCENARIOS)) {
  const a = lire(nom, 'avant'), b = lire(nom, 'apres');
  if (!a && !b) continue;
  const cell = (r) => (r ? `${r.comparaison.perdus} / ${r.comparaison.attendus} (${pct(r.comparaison)} %)` : '—');
  const fin = (r) => (r ? (r.enDirectAvantArret.erreur ? `arrêtée : « ${r.enDirectAvantArret.erreur} »` : 'en direct') : '—');
  console.log(`| ${sc.titre} | ${cell(a)} | ${fin(a)} | ${cell(b)} | ${fin(b)} |`);
}

console.log('\n### Parcours des pastilles (après)');
for (const nom of Object.keys(SCENARIOS)) {
  const r = lire(nom, 'apres');
  if (!r || !r.chrono) continue;
  console.log(`\n**${r.titre}** (incident de ${((r.t1 - r.t0) / 1000).toFixed(0)} s)`);
  const prec = {};
  for (const x of r.chrono) {
    for (const p of x.p || []) {
      if (prec[p.cle] === p.couleur) continue;
      const premier = prec[p.cle] == null;
      prec[p.cle] = p.couleur;
      if (premier && (p.couleur === 'vert' || p.couleur === 'gris')) continue;
      const t = ((x.t - r.t0) / 1000).toFixed(0);
      console.log(`- t${t >= 0 ? '+' : ''}${t} s · ${p.cle} → ${p.couleur} : ${p.raison}`);
    }
  }
}
