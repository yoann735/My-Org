// Banc « transcription fiable » (03/12/2026, docs/compte-rendu-transcription-fiable.md). DONNÉES DE TEST UNIQUEMENT.
// FICHIER AUDIO FRANÇAIS DE 2 H AU TEXTE CONNU, généré HORS du dépôt ($TRAVAIL) :
//   - un cours (anatomie, histologie, physiologie) écrit par combinaison de modèles (graine fixe → reproductible,
//     aucune phrase identique), lu phrase par phrase par la voix macOS « Thomas » (say), 16 kHz mono ;
//   - reference.json : chaque mot avec son instant dans le fichier (début/fin de la phrase lus par say, puis réparti
//     au prorata des lettres) — c'est la « vérité » à laquelle le banc compare le transcript.
// Usage : node gen-audio.mjs [minutes=120]   (≈ 10 min de calcul, 8 voix en parallèle ; rien ne sort des haut-parleurs)
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { TRAVAIL } from './commun.mjs';

const MINUTES = Number(process.argv[2] || 120);
const DOSSIER = path.join(TRAVAIL, 'phrases');
fs.mkdirSync(DOSSIER, { recursive: true });

let graine = 20261203;
const alea = () => { graine = (graine * 1103515245 + 12345) % 2147483648; return graine / 2147483648; };
const un = (l) => l[Math.floor(alea() * l.length)];

const SUJETS = ['Le canal de Havers', 'Le périoste', "L'ostéoblaste", "L'ostéoclaste", "L'ostéocyte", 'La moelle hématopoïétique', 'Le cartilage hyalin',
  'Le fibrocartilage', 'Le muscle deltoïde', 'Le muscle biceps brachial', 'Le nerf médian', 'Le nerf ulnaire', "L'artère brachiale", 'La veine céphalique',
  'Le ligament croisé antérieur', 'Le ménisque médial', "L'épiphyse proximale", 'La diaphyse fémorale', 'Le sarcomère', "L'actine", 'La myosine',
  'Le réticulum sarcoplasmique', 'La jonction neuromusculaire', "L'acétylcholine", 'Le fuseau neuromusculaire', "L'organe tendineux de Golgi",
  "L'épithélium pavimenteux", "L'épithélium cylindrique", 'Le tissu conjonctif lâche', 'Le collagène de type un', "L'élastine", 'Le chondrocyte',
  'La capsule articulaire', 'La membrane synoviale', 'Le liquide synovial', 'La coiffe des rotateurs', 'Le muscle supra-épineux', 'Le tendon calcanéen',
  'Le rein', 'Le néphron', 'Le glomérule', "L'anse de Henlé", 'Le tubule contourné proximal', "L'aldostérone", "L'hormone antidiurétique",
  'Le cœur', 'Le nœud sinusal', 'Le faisceau de His', 'Le ventricule gauche', "L'oreillette droite", 'La valve mitrale', 'Le poumon', "L'alvéole pulmonaire",
  'Le surfactant', 'Le diaphragme', 'Le plexus brachial', 'La moelle spinale', 'Le cervelet', 'Le cortex moteur', 'Le motoneurone alpha'];
const VERBES = ['joue un rôle essentiel dans', 'participe directement à', 'intervient surtout dans', 'est indispensable pour', 'contribue largement à',
  'assure en grande partie', 'régule finement', 'permet notamment', 'limite fortement', 'favorise nettement', 'contrôle précisément', 'protège efficacement'];
const OBJETS = ['le remodelage osseux', 'la contraction musculaire', 'la stabilité articulaire', 'la transmission de l’influx nerveux', 'la filtration du sang',
  'la réabsorption du sodium', 'la résistance aux contraintes mécaniques', 'la nutrition du cartilage', 'la proprioception', 'la vascularisation du tissu',
  'la minéralisation de la matrice', 'la cicatrisation du tendon', 'le maintien de la posture', 'la flexion du coude', 'l’abduction de l’épaule',
  'la rotation latérale de la hanche', 'les échanges gazeux', 'la conduction cardiaque', 'le retour veineux', 'la régulation de la pression artérielle',
  'la sécrétion de la matrice extracellulaire', 'la résorption osseuse', 'la croissance en longueur', 'la coordination du mouvement'];
const LIENS = ['chez le sujet sain', 'lors de l’effort', 'pendant la croissance', 'après une fracture', 'au cours du vieillissement', 'en rééducation',
  'lors de la marche', 'en position debout', 'pendant le sommeil', 'chez le sportif', 'après une immobilisation prolongée', 'en cas d’inflammation'];
const AJOUTS = ['On retiendra que', 'Pour l’examen, notez que', 'Il faut bien comprendre que', 'Retenez surtout que', 'Concrètement, en kinésithérapie,',
  'Sur le plan clinique,', 'D’un point de vue histologique,', 'Comme on l’a vu la semaine dernière,'];

function phrase(i) {
  const s = `${un(SUJETS)} ${un(VERBES)} ${un(OBJETS)} ${un(LIENS)}.`;
  return alea() < 0.3 ? `${un(AJOUTS)} ${s.charAt(0).toLowerCase()}${s.slice(1)}` : (i % 12 === 0 ? `Point numéro ${Math.floor(i / 12) + 1}. ${s}` : s);
}

function lireWav(f) {
  const b = fs.readFileSync(f);
  let o = 12;
  while (o < b.length) { const id = b.toString('ascii', o, o + 4), n = b.readUInt32LE(o + 4); if (id === 'data') return b.subarray(o + 8, o + 8 + n); o += 8 + n + (n % 2); }
  throw new Error('wav sans data ' + f);
}
// (12/12) un `say` peut rester bloqué (synthèse macOS saturée à 8 en parallèle) : 30 s max, 3 essais
const dire1 = (texte, f) => new Promise((ok, ko) => { const p = spawn('say', ['-v', 'Thomas', '-o', f, '--data-format=LEI16@16000', texte]); const t = setTimeout(() => { p.kill('SIGKILL'); ko(new Error('say bloqué')); }, 30000); p.on('exit', (c) => { clearTimeout(t); c === 0 ? ok() : ko(new Error('say ' + c)); }); });
const dire = async (texte, f) => { for (let i = 1; ; i++) { try { return await dire1(texte, f); } catch (e) { if (i >= 3) throw e; } } };

const SR = 16000;
const cible = MINUTES * 60;
const phrases = [];
// ≈ 3,4 s par phrase + pauses : on en génère assez, puis on coupe à la durée voulue
const n = Math.ceil(cible / 3.2);
for (let i = 0; i < n; i++) phrases.push(phrase(i));
let fait = 0;
const file = phrases.map((t, i) => ({ t, i, f: path.join(DOSSIER, `p${String(i).padStart(5, '0')}.wav`) }));
const travail = async () => { for (;;) { const x = file.shift(); if (!x) return; if (!fs.existsSync(x.f)) await dire(x.t, x.f); fait++; if (fait % 200 === 0) console.log(`${fait}/${n}`); } };
await Promise.all(Array.from({ length: Number(process.env.PARALLELE || 3) }, travail));

const morceaux = []; const mots = []; let t = 1.0; // 1 s de silence au début
morceaux.push(Buffer.alloc(SR * 2));
for (let i = 0; i < phrases.length && t < cible; i++) {
  const pcm = lireWav(path.join(DOSSIER, `p${String(i).padStart(5, '0')}.wav`));
  // silence de tête/queue de say : on repère la parole (|x| > 300) pour dater les mots
  let a = 0, z = pcm.length / 2 - 1;
  while (a < z && Math.abs(pcm.readInt16LE(a * 2)) < 300) a++;
  while (z > a && Math.abs(pcm.readInt16LE(z * 2)) < 300) z--;
  const d0 = t + a / SR, d1 = t + z / SR;
  const ws = phrases[i].split(/\s+/).filter(Boolean);
  const lettres = ws.reduce((s, w) => s + w.length + 1, 0);
  let c = 0;
  for (const w of ws) { const w0 = d0 + (c / lettres) * (d1 - d0); c += w.length + 1; mots.push({ w, t0: +w0.toFixed(3), t1: +(d0 + (c / lettres) * (d1 - d0)).toFixed(3), p: i }); }
  morceaux.push(pcm);
  t += pcm.length / 2 / SR;
  const pause = i % 12 === 11 ? 1.2 : 0.35; // une respiration entre les phrases, plus longue entre deux « points »
  morceaux.push(Buffer.alloc(Math.round(pause * SR) * 2)); t += Math.round(pause * SR) / SR;
}
const data = Buffer.concat(morceaux);
const tete = Buffer.alloc(44);
tete.write('RIFF', 0); tete.writeUInt32LE(36 + data.length, 4); tete.write('WAVE', 8); tete.write('fmt ', 12); tete.writeUInt32LE(16, 16);
tete.writeUInt16LE(1, 20); tete.writeUInt16LE(1, 22); tete.writeUInt32LE(SR, 24); tete.writeUInt32LE(SR * 2, 28); tete.writeUInt16LE(2, 32); tete.writeUInt16LE(16, 34);
tete.write('data', 36); tete.writeUInt32LE(data.length, 40);
fs.writeFileSync(path.join(TRAVAIL, 'cours.wav'), Buffer.concat([tete, data]));
fs.writeFileSync(path.join(TRAVAIL, 'reference.json'), JSON.stringify({ duree: +(data.length / 2 / SR).toFixed(2), mots }));
console.log(`cours.wav : ${(data.length / 2 / SR / 60).toFixed(1)} min, ${mots.length} mots, ${phrases.length} phrases générées`);
