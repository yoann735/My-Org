// Non-régression MealWeek (12/12/2026, docs/compte-rendu-arrets-silencieux.md) : la même vue MealWeek, ancien code (5311)
// et nouveau (5310), Chrome NON headless hors écran, même taille, mêmes données (profil neuf) → captures comparées au pixel.
import fs from 'node:fs';
import path from 'node:path';
import { cdp, dormir, ok, TRAVAIL, lancerChrome } from '../tests-transcription-fiable/commun.mjs';
const sortie = path.join(TRAVAIL, 'mealweek'); fs.mkdirSync(sortie, { recursive: true });
const res = {};
for (const [v, base, port] of [['avant', 'http://localhost:5311', 9460], ['apres', 'http://localhost:5310', 9461]]) {
  const chrome = await lancerChrome({ port, profil: 'mealweek-' + v });
  const app = await cdp(port, { url: 'about:blank' });
  await app.send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 860, deviceScaleFactor: 1, mobile: false });
  await app.send('Emulation.setTimezoneOverride', { timezoneId: 'Europe/Paris' }).catch(() => {});
  await app.send('Page.navigate', { url: base + '/' });
  await app.attendre(`document.readyState === 'complete'`, 30000); await dormir(2000);
  await app.ev(`(()=>{const x=[...document.querySelectorAll('.hub-card')].find(e=>/MealWeek/.test(e.innerText||''));x&&x.click();return 1})()`);
  await dormir(3500);
  const erreurs = await app.ev('JSON.stringify(window.__erreursConsole||[])');
  const texte = await app.ev('document.body.innerText.length');
  const img = await app.send('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync(path.join(sortie, v + '.png'), Buffer.from(img.result.data, 'base64'));
  res[v] = { texte, octets: Buffer.from(img.result.data, 'base64').length, erreurs: app.erreurs.length };
  app.fermer(); chrome.arreter();
}
const a = fs.readFileSync(path.join(sortie, 'avant.png')), b = fs.readFileSync(path.join(sortie, 'apres.png'));
ok(a.equals(b), 'MealWeek : capture identique au pixel près (ancien / nouveau code)', JSON.stringify(res));
console.log(path.join(sortie, 'apres.png'));
