// Non-régression MealWeek (export par matière) : build de 7e9e95f (avant, :5339, config « mealweek-avant-export ») et dist du chantier (:5340).
// (:5340 = dist du chantier), sans cloud, profil vidé, même heure simulée. node t-mealweek.mjs ordi|tablette|tel
import fs from 'node:fs';
import { appareil as appareilPJ, dormir } from '../tests-passer-dans-les-j/commun.mjs';
import { DOSSIER_IMG } from './commun.mjs';
const appareil = appareilPJ;

const type = process.argv[2] || 'ordi';
const out = {};
for (const [nom, base] of [['avant', 'http://localhost:5339'], ['apres', process.env.MEME ? 'http://localhost:5339' : 'http://localhost:5340']]) {
  const b = await appareil(type, base);
  await b.vider();
  await b.ev(`(localStorage.setItem('__decalageMs', String(${Date.parse('2026-12-01T10:00:00+01:00')} - Date.now())), localStorage.setItem('app.current', '"mealweek"'), 1)`);
  await b.send('Page.navigate', { url: base + '/' });
  await b.attendre(`document.readyState === 'complete' && document.body.innerText.length > 50`, 60000);
  if (await b.ev(`document.body.innerText.includes('Choisis ton espace')`)) { await b.ev(`(() => { const x = [...document.querySelectorAll('.hub-card, button, a, [role=button]')].find((e) => /MealWeek/.test(e.innerText || '') && /Ouvrir/.test(e.innerText || '')); x && x.click(); return 1; })()`); }
  await dormir(3500);
  const s = await b.send('Page.captureScreenshot', { format: 'png' });
  const png = Buffer.from(s.result.data, 'base64');
  fs.writeFileSync(DOSSIER_IMG + `mealweek-${nom}-${type}.png`, png);
  out[nom] = { taille: png.length, texte: await b.ev(`document.body.innerText.replace(/\\s+/g, ' ').slice(0, 4000)`), erreurs: b.erreurs.filter((e) => !/Failed to load resource|ERR_|Failed to fetch/i.test(e || '')) };
  b.fermerWs();
}
const memeTexte = out.avant.texte === out.apres.texte;
const memeImage = fs.readFileSync(DOSSIER_IMG + `mealweek-avant-${type}.png`).equals(fs.readFileSync(DOSSIER_IMG + `mealweek-apres-${type}.png`));
console.log(`[${type}] ${memeTexte ? '✅' : '❌'} MealWeek : même texte avant / après (${out.apres.texte.length} car.)`);
console.log(`[${type}] ${memeImage ? '✅' : '❌'} MealWeek : capture identique au pixel près (${out.avant.taille} / ${out.apres.taille} octets)`);
console.log(`[${type}] ${!out.apres.erreurs.length ? '✅' : '❌'} aucune erreur console`, out.apres.erreurs.join(' | ').slice(0, 300));
process.exit(memeTexte && memeImage && !out.apres.erreurs.length ? 0 : 1);
