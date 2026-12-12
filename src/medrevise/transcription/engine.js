/* ============================================================
   MedRevise — TRANSCRIPTION EN DIRECT : le moteur (une seule session à la fois).

   Singleton HORS de React : la session survit à tout ce qui démonte l'interface
   — changer d'onglet du panneau, replier le panneau, passer en mode focus,
   quitter le lecteur. L'UI s'y abonne (useSyncExternalStore, voir useTranscription.js).

   FLUX
     micro/onglet ──(AudioWorklet, PCM16 16 kHz, blocs 100 ms)──▶ tampon de rejeu
        └──▶ WebSocket Deepgram (jeton temporaire de /api/deepgram-token)
               ◀── Results (interim / is_final) ──▶ segments ──▶ IndexedDB (à chaque final)

   LE TEMPS. Toute l'horloge est en « secondes de cours enregistré » : le nombre
   d'échantillons capturés hors pause ÷ 16 000. Les horodatages Deepgram sont
   relatifs au début de CHAQUE connexion ; `connOffset` (l'instant de cours du
   premier bloc envoyé sur cette connexion) les ramène sur l'horloge du cours.

   RECONNEXION SANS TROU NI DOUBLON. Les blocs audio restent dans un tampon tant
   qu'ils ne sont pas couverts par un segment validé (max 120 s, jamais écrit
   nulle part). À la reconnexion, on renvoie à Deepgram tout l'audio postérieur
   au dernier instant validé (`couvertJusqua`) : ce qui a été dit pendant la
   coupure est transcrit à retardement (pas de trou). Le texte provisoire qui
   était affiché au moment de la coupure est figé en segment « incertain » et
   `couvertJusqua` avance jusqu'à sa fin : ce passage n'est PAS renvoyé (pas de
   doublon). Garde-fou mot à mot : un mot validé qui finit avant `couvertJusqua`
   est écarté (chevauchement d'au plus un bloc à la frontière).

   ARRIÈRE-PLAN. Chrome bride les minuteurs d'un onglet caché (1/s, puis 1/min
   après 5 min) mais PAS le fil audio : le KeepAlive et le chien de garde sont
   donc cadencés par l'arrivée des blocs audio (toutes les 100 ms), pas par
   setInterval. Seul le délai de reconnexion utilise setTimeout (≥ 1 s : peu
   affecté par le bridage de premier niveau).
   ============================================================ */
import { demarrerCapture, SAMPLE_RATE, listerMicros } from './audio.js';
import { parametresKeyterms, termesEnvoyables } from './keyterms.js';
import {
  nouvelleSession, nouvelIdSegment, nouvelIdNote, ecrireSession, viderEcritures, ecrireMotsClesSession, marqueReprise, lireSession,
} from './sessions.js';
import { marquerVivante, pousserMaintenant } from './synchro.js';
import { tarifEffectif, noterDebutSession, finSessionCredits, facteurDiarisation } from './credits.js';
import { demarrerSuivi, arreterSuivi, activerSuivi, lireSuivi, mesures as mesuresSuivi, journalSuivi, couperImagesPourBanc } from './diapos/suivi.js';
import { pageAuTemps } from './diapos/moteur.js';
import { noterChaine, journalChaine, calculerPastilles, definirEcouteurJournal } from './chaine.js';
import { ouvrirJournal, noterJournal, viderJournal, fermerJournal, etatJournal, PART_MS } from './journalSession.js';
import { transcrirePassage, creerHorloge } from './retranscription.js';
import { fusionner, decouper, confianceDesMots } from './passagesNonTranscrits.js';
import { demarrerPouls, arreterPouls } from './pouls.js';
import { creerHistoriquePages } from './historiquePages.js';
import { ouvrirEnregistrement, lireAudio, purgerAudio, protegerAudio } from './audioLocal.js';

const DUREE_BLOC = 0.1; // s
const TAMPON_MAX_S = 120;
/* (03/12, docs/compte-rendu-transcription-fiable.md) KeepAlive toutes les 4 s dès que l'audio ne part plus ou que la salle
   se tait (Deepgram ferme à 10 s sans audio : NET-0001) ; reconnexion IMMÉDIATE puis attentes croissantes, jamais plus de
   10 s entre deux essais ; une ouverture de WebSocket qui traîne plus de 10 s est abandonnée et relancée. */
const KEEPALIVE_MS = 4000;
const BACKOFF_S = [0, 1, 2, 4, 8, 10];
const OUVERTURE_MAX_MS = 10000;
const JETON_FRAIS_MS = 60000; // le jeton du démarrage ne sert qu'à une connexion ouverte dans la minute
const CAPTURE_MUETTE_MS = 2000; // aucun bloc de la capture depuis 2 s → on relance le contexte audio…
const CAPTURE_RELANCE_MS = 5000; // …depuis 5 s → on reconstruit la capture
const SILENCE_ALERTE_MS = 5000;
const SEUIL_SON = 0.006; // RMS sous lequel on considère « pas de son »
const MUET_RESEAU_MS = 15000; // aucun message de Deepgram alors qu'on envoie → connexion morte
const ENGORGEMENT_OCTETS = SAMPLE_RATE * 2 * 6; // 6 s d'audio coincées dans le socket…
const ENGORGEMENT_MS = 5000; // …et qui ne diminuent pas en 5 s → connexion morte
/* (11/12, docs/compte-rendu-arrets-silencieux.md) ARRÊTS SILENCIEUX — la cause : après une reconnexion, TOUT l'audio
   non validé partait d'un coup sur la connexion neuve. Deepgram ne traite le direct qu'à ≈ 1,2 × le temps réel (mesuré) :
   le premier mot revient ≈ 5 s après l'ouverture, et sur un Wi-Fi d'amphi l'envoi reste coincé dans le socket ; le chien
   de garde « tampon bloqué » (relevé initial à 0) coupait alors la connexion au bout de 5 s, AVANT le premier mot ; la
   suivante renvoyait un arriéré encore plus gros… en boucle (cycles de ≈ 7 s visibles dans les morceaux d'audio). Passé
   2 min, l'arriéré était relu depuis l'audio local, décodé à la mauvaise fréquence (audioLocal.js) : inintelligible.
   Désormais : la connexion neuve ne reçoit que les dernières secondes ; un arriéré de plus de 10 s est RATTRAPÉ À PART
   depuis l'audio local (connexion dédiée, au rythme de Deepgram) et rangé à sa place. Et un garde-fou : de la voix pendant
   20 s sans aucun mot de Deepgram → Service rouge, flux relancé, passage rattrapé, incident au journal. */
const REJEU_MAX_S = 10; // arriéré rejoué tel quel sur la connexion neuve ; au-delà → rattrapage à part
const REJEU_DIRECT_S = 3; // la connexion neuve reprend 3 s avant « maintenant » (mots coupés à la frontière)
const SEUIL_PAROLE = 0.02; // RMS d'un bloc de voix (≈ −34 dBFS ; bruit d'amphi mesuré ≈ −45 dBFS, voix ≈ −20)
const GARDE_FOU_S = 20; // secondes de voix sans aucun mot de Deepgram avant le garde-fou

export const PARAMS_DEEPGRAM = 'model=nova-3&language=fr&interim_results=true&smart_format=true&punctuate=true'
  + '&utterance_end_ms=1500&vad_events=true&encoding=linear16&sample_rate=16000&channels=1';

const ERREURS_FATALES = new Set(['missing_key', 'invalid_key', 'no_credits', 'forbidden', 'origin', 'method']);

/* ---------------- état observable ---------------- */
const ETAT_INITIAL = {
  phase: 'idle', // idle | starting | live | paused | stopping | error
  conn: 'closed', // closed | connecting | open | reconnecting
  courseId: null,
  session: null,
  interim: null, // { id, text, t0, t1 }
  erreur: null,
  sourceLibelle: null,
  secondes: 0,
  secondesDepart: 0, // v1.3 : secondes déjà facturées avant cette reprise (crédits en direct)
  derniereFinie: null, // id de la dernière session terminée (le panneau l'affiche)
  capture: null, // (03/12) { etat: 'ok'|'relance'|'perdue', message, source } — 'perdue' : bouton « Reprendre »
};
let etat = ETAT_INITIAL;
const abonnes = new Set();
export const lireEtat = () => etat;
export function abonner(fn) { abonnes.add(fn); return () => abonnes.delete(fn); }
function publier(patch) { etat = { ...etat, ...patch }; abonnes.forEach((fn) => fn()); }

/* niveau audio : flux séparé (10/s), pour ne pas re-rendre le panneau à chaque bloc */
let niveau = 0;
let dernierSon = 0;
const abonnesNiveau = new Set();
export function abonnerNiveau(fn) { abonnesNiveau.add(fn); return () => abonnesNiveau.delete(fn); }
export const lireNiveau = () => ({ niveau, silencieux: etat.phase === 'live' && Date.now() - dernierSon > SILENCE_ALERTE_MS });

/* ---------------- variables de session ---------------- */
let capture = null;
let ws = null;
let connOffset = 0;
let tampon = []; // [{ t0, pcm }]
let echantillons = 0; // depuis le début de CETTE reprise
let base = 0; // secondes déjà enregistrées avant cette reprise
let couvertJusqua = 0; // instant de cours jusqu'où le texte est acquis (validé ou incertain)
let tentative = 0;
let minuteurReco = null;
let reconnecterA = 0; // échéance de la prochaine tentative (lue aussi par l'horloge audio)
let dernierEnvoi = 0;
let dernierMessage = 0;
let envoisDepuisMessage = 0;
let releveTampon = { t: 0, octets: 0 }; // dernier relevé de ws.bufferedAmount (chien de garde)
let finalizeAttendu = null; // resolve() quand la réponse au Finalize d'arrêt arrive
let fermetureVoulue = false;
let persistee = false;
let jetonPret = null; // jeton obtenu au démarrage, utilisé par la première connexion
let jetonPretA = 0;
let arretEnCours = false; // « Arrêter » touché : plus d'audio pris, la connexion peut encore revenir rejouer le trou
/* (03/12) fiabilité */
let enregistreur = null; // audio local de la session (audioLocal.js) : relu pour retranscrire le trou d'une coupure
let rejeuEnCours = false; // l'audio du trou part vers Deepgram : les blocs en direct attendent leur tour dans le tampon
let envoyeJusqua = 0; // instant de cours jusqu'où l'audio a été envoyé sur la connexion courante
let dernierEnvoiAudio = 0;
let wsOuvertureA = 0;
let captureMuetteNotee = false;
let reprisesMicro = null; // minuterie des essais de reprise du micro (débranché)
let microDemande = null; // { deviceId } de la source micro en service (reprise automatique)
let libelleDefaut = null; // libellé de l'entrée « par défaut » au démarrage (changement de micro détecté)
/* (11/12) garde-fou des arrêts silencieux */
let voixSansMot = 0; // secondes de voix envoyées depuis le dernier mot reçu de Deepgram
let dernierMotA = 0;
let finMotsCours = 0; // instant de cours de la fin du dernier MOT validé (les résultats vides font avancer couvertJusqua, pas ceci)
let seuilGardeFou = 20; // s ; doublé (≤ 120) si un rattrapage du garde-fou ne trouve aucun mot : de la musique, une vidéo
let dernierViderJournal = 0;
let octetsDernierBloc = 0;

/* ---------------- état de la chaîne (6 pastilles, chaine.js) ---------------- */
const MC0 = () => ({
  phase: 'idle', debut: 0, dernierBloc: 0, dernierSon: 0, niveau: 0, dernierAudioEnvoye: 0, dernierMessage: 0, dernierKA: 0,
  capture: { etat: 'aucune', libelle: null, raison: null, relanceeA: 0, raisonRelance: null },
  ws: { etat: 'closed', depuis: 0, octetsEnAttente: 0 }, reconnexions: [], enLigne: true, horsLigneDepuis: 0,
  service: { derniereErreur: null, jetonEchecs: 0, jetonMessage: null, fatal: null },
  confiances: [], sauvegarde: { dernierOk: 0, enAttenteDepuis: 0, dernierEchec: null }, audio: { octets: 0, secondes: 0, echec: null, codec: null },
  rejeu: { enCours: false, secondes: 0 },
  garde: { voixSansMot: 0, incidents: 0, dernier: null }, // (11/12) garde-fou « voix sans mots »
  rattrapage: { enCours: 0, secondes: 0, faits: 0, echecs: 0 }, // (11/12) arriérés rattrapés à part
});
const mc = MC0();
export const mesuresChaine = () => ({ ...mc, phase: etat.phase, garde: { ...mc.garde, voixSansMot: +voixSansMot.toFixed(1) }, journal: etatJournal() });
let chaine = { pastilles: calculerPastilles({ ...MC0(), phase: 'idle' }), t: 0 };
const abonnesChaine = new Set();
export function abonnerChaine(fn) { abonnesChaine.add(fn); return () => abonnesChaine.delete(fn); }
export const lireChaine = () => chaine;
function publierChaine(now = Date.now()) {
  const p = calculerPastilles(mesuresChaine(), now);
  const avant = chaine.pastilles;
  const change = Object.keys(p).some((k) => !avant[k] || avant[k].couleur !== p[k].couleur || avant[k].raison !== p[k].raison);
  if (!change) return;
  // le journal garde chaque changement de COULEUR (pas chaque seconde du compteur)
  for (const k of Object.keys(p)) if (!avant[k] || avant[k].couleur !== p[k].couleur) noterChaine('pastille', { cle: k, couleur: p[k].couleur, raison: p[k].raison });
  chaine = { pastilles: p, t: now };
  abonnesChaine.forEach((fn) => fn());
}
function wsEtat(e) { if (mc.ws.etat !== e) { mc.ws.etat = e; mc.ws.depuis = Date.now(); } }
function erreurService(texte, extra = {}) { mc.service.derniereErreur = { t: Date.now(), texte }; noterChaine('service-erreur', { texte, ...extra }); }
/* PAGE AFFICHÉE (20/10, docs/compte-rendu-pdfreader-v3.md) : le lecteur du cours déclare une fonction qui
   rend { courseId, page, cle, doc } — la page du PDF (ou de la fiche jumelle) affichée. Chaque segment validé
   (et chaque note) enregistre celle du moment : champs `page` (n° affiché), `pageCle` (clé de la page dans le
   lecteur) et `doc` ('original' | 'fiche'), en AJOUT seulement. Lecteur fermé ou autre cours : rien. */
let fournisseurPage = null;
export function definirPageCourante(fn) {
  fournisseurPage = fn;
  return () => { if (fournisseurPage === fn) fournisseurPage = null; };
}
/* SUIVI AUTOMATIQUE DES DIAPOS (24/11, docs/compte-rendu-suivi-auto-diapos.md) : quand la source est un onglet et que
   l'interrupteur est actif, la page d'une ligne est celle que le PROF affiche (reconnue dans la vidéo du partage), à
   l'instant de cours `t` où la ligne commence — et non celle du lecteur. Les changements reconnus sont rangés dans la
   session (`diapos[]`, en ajout). Avant la première diapo reconnue, ou interrupteur coupé : la page du lecteur. */
let debutAuto = null; // instant de cours depuis lequel le suivi automatique fait foi (null = coupé)
const suiviActif = () => debutAuto != null && lireSuivi().disponible && lireSuivi().actif;
function pageLecteur() {
  try {
    const p = fournisseurPage && fournisseurPage();
    if (p && p.courseId === etat.courseId && Number.isFinite(p.page) && p.page >= 1) return { page: p.page, pageCle: p.cle ?? null, doc: p.doc || 'original' };
  } catch (e) { /* lecteur en cours de démontage : pas de page */ }
  return {};
}
/* HISTORIQUE DES PAGES DU LECTEUR (08/12) : à chaque bloc audio, la page affichée est notée avec l'instant de cours
   (seulement quand elle change). Un texte qui arrive EN RETARD — rejoué après une coupure réseau — prend la page
   affichée quand il a été DIT, et non celle du retour du réseau. Texte en direct (< RETARD_PAGE s) : inchangé. */
const RETARD_PAGE = 6; // s
const pagesLecteur = creerHistoriquePages();
function champsPage(t = null) {
  if (t != null && suiviActif() && etat.session && t >= debutAuto - 0.5) {
    const p = pageAuTemps(etat.session.diapos)(t);
    if (p) return { page: p.page, pageCle: p.pageCle, doc: 'original' };
  }
  if (t != null && maintenantCours() - t > RETARD_PAGE) {
    const p = pagesLecteur.auTemps(t);
    if (p) return p;
  }
  return pageLecteur();
}

const maintenantCours = () => base + echantillons / SAMPLE_RATE;

/* journal de diagnostic en mémoire (60 derniers événements réseau, jamais de jeton) */
const journal = [];
const noter = (m, champs = {}) => { journal.push(new Date().toISOString().slice(11, 23) + ' ' + m); if (journal.length > 60) journal.shift(); noterChaine('moteur', { m, ...champs }); };
/* bilan toutes les 10 s (journal de la chaîne) : niveau reçu, blocs, cadence des résultats, confiance */
let bilan = null;
function nouveauBilan(now) { return { debut: now, blocs: 0, envoyes: 0, rmsSomme: 0, rmsMax: 0, interims: 0, finals: 0, mots: 0, confSomme: 0, ka: 0 }; }
function fermerBilan(now) {
  if (!bilan) { bilan = nouveauBilan(now); return; }
  if (now - bilan.debut < 10000) return;
  const b = bilan;
  noterChaine('bilan', { s: Math.round((now - b.debut) / 100) / 10, phase: etat.phase, ws: ws ? ws.readyState : -1, blocs: b.blocs, envoyes: b.envoyes, rmsMoy: b.blocs ? +(b.rmsSomme / b.blocs).toFixed(4) : 0, rmsMax: +b.rmsMax.toFixed(4), interims: b.interims, finals: b.finals, mots: b.mots, conf: b.mots ? +(b.confSomme / b.mots).toFixed(3) : null, ka: b.ka, attente: ws ? ws.bufferedAmount : 0, tampon: tampon.length, cours: +maintenantCours().toFixed(1), couvert: +couvertJusqua.toFixed(1), cache: typeof document !== 'undefined' ? document.visibilityState : '' });
  bilan = nouveauBilan(now);
}

function enregistrer() {
  if (!etat.session || !persistee) return Promise.resolve();
  if (!mc.sauvegarde.enAttenteDepuis) mc.sauvegarde.enAttenteDepuis = Date.now();
  // (08/12) l'historique des pages du lecteur est rangé dans la session (retranscription d'un passage plus tard)
  const pagesAvant = (etat.session.pagesLecteur || []).filter((x) => x.t < base - 1e-6);
  const pagesLecteurS = pagesLecteur.taille ? [...pagesAvant, ...pagesLecteur.liste()] : etat.session.pagesLecteur;
  return ecrireSession({ ...etat.session, durationS: Math.round(maintenantCours() * 10) / 10, ...(pagesLecteurS ? { pagesLecteur: pagesLecteurS } : {}) }).then(() => { noterSauvegarde(true); }, (e) => { noterSauvegarde(false, e); });
}

let derniereSauvegardeNotee = 0;
function noterSauvegarde(ok, e) {
  const now = Date.now();
  if (ok) { mc.sauvegarde.dernierOk = now; mc.sauvegarde.enAttenteDepuis = 0; } else mc.sauvegarde.dernierEchec = { t: now, message: String((e && (e.message || e.name)) || e).slice(0, 120) };
  if (!ok) noterChaine('sauvegarde-echec', { message: String((e && (e.name + ': ' + e.message)) || e) });
  else if (now - derniereSauvegardeNotee > 10000) { derniereSauvegardeNotee = now; noterChaine('sauvegarde', { segments: etat.session ? etat.session.segments.length : 0 }); }
}

function majSession(fn, { ecrire = true } = {}) {
  publier({ session: fn(etat.session) });
  if (ecrire) enregistrer();
}

/* ---------------- démarrage / reprise ---------------- */
/**
 * @param {object} o
 * @param {string} o.courseId
 * @param {'micro'|'onglet'} o.source
 * @param {string} [o.deviceId]
 * @param {string[]} o.keyterms
 * @param {string} [o.fontSize]
 * @param {object} [o.reprendre] session à continuer : interrompue, ou TERMINÉE (« Reprendre l'enregistrement », 21/10) —
 *   même id, segments ajoutés à la suite, horloge reprise là où elle s'était arrêtée, une marque « reprise à HH:MM »
 */
export async function demarrer({ courseId, source = 'micro', deviceId = null, keyterms = [], fontSize = 'm', reprendre = null, diarize = false }) {
  if (etat.phase !== 'idle' && etat.phase !== 'error') throw new Error('Une transcription est déjà en cours.');
  reinitialiser();
  const session = reprendre
    ? { ...reprendre, endedAt: null, source, keyterms: keyterms.length ? keyterms : (reprendre.keyterms || []) }
    : { ...nouvelleSession({ courseId, source, keyterms, fontSize }), ...(diarize ? { diarize: true, intervenants: {} } : {}) };
  base = reprendre ? Math.max(reprendre.durationS || 0, ...(reprendre.segments || []).map((s) => s.t1 || 0), ...(reprendre.notes || []).map((n) => n.t || 0)) : 0;
  couvertJusqua = base;
  persistee = !!reprendre;
  marquerVivante(session.id); // pas d'envoi cloud tant qu'elle tourne
  publier({ ...ETAT_INITIAL, phase: 'starting', conn: 'connecting', courseId, session, secondes: Math.floor(base), secondesDepart: Math.floor(base), derniereFinie: etat.derniereFinie });
  /* Jeton demandé AVANT d'ouvrir le micro : une clé absente/invalide ou des crédits
     épuisés s'affichent dans la feuille de démarrage, sans rien lancer. Un simple
     échec réseau, lui, n'empêche pas de démarrer (l'audio attend dans le tampon). */
  ouvrirJournal(session.id); definirEcouteurJournal(noterJournal); // (11/12) journal gardé par session
  noterChaine('session-demarrage', { source, reprise: !!reprendre, id: session.id });
  const premier = await obtenirJeton();
  noter('jeton initial ' + (premier.ok ? 'ok' : 'échec ' + (premier.code || '')));
  if (!premier.ok && (!premier.reseau || premier.code === 'no_api')) {
    publier({ phase: 'error', conn: 'closed', erreur: premier.message });
    marquerVivante(null);
    finJournal();
    return false;
  }
  jetonPret = premier.ok ? premier : null;
  jetonPretA = Date.now();
  try {
    capture = await ouvrirCapture({ source, deviceId });
    microDemande = source === 'micro' ? { deviceId } : null;
    noterChaine('capture', { source, libelle: capture.libelle });
  } catch (e) {
    publier({ phase: 'error', conn: 'closed', erreur: (e && e.message) || 'Capture audio impossible.' });
    marquerVivante(null);
    finJournal();
    return false;
  }
  /* (21/10) une session TERMINÉE qui repart (micro ouvert : la reprise a bien lieu) : elle est écrite « en cours »
     (endedAt nul) et envoyée UNE fois au cloud — un autre appareil qui voudrait la reprendre aussi voit qu'elle tourne
     ici (« Déjà en cours sur un autre appareil ») ; ensuite, comme toute session en direct, rien ne part avant l'arrêt */
  if (reprendre && reprendre.endedAt) {
    marquerVivante(null);
    try { await ecrireSession(session); await viderEcritures(); await pousserMaintenant(session.id); } catch (e) { /* hors ligne : rien à signaler */ }
    marquerVivante(session.id);
  }
  dernierSon = Date.now();
  voixSansMot = 0; dernierMotA = Date.now(); dernierViderJournal = Date.now(); seuilGardeFou = GARDE_FOU_S; finMotsCours = base;
  /* (03/12) état de la chaîne, pouls (Worker), audio local de la session, libellé de l'entrée par défaut */
  Object.assign(mc, MC0(), { debut: Date.now(), dernierSon: Date.now(), dernierBloc: Date.now(), enLigne: typeof navigator === 'undefined' || navigator.onLine !== false });
  mc.capture = { etat: 'ok', libelle: capture.libelle, raison: null, relanceeA: 0, raisonRelance: null };
  demarrerPouls(tic);
  purgerAudio().then((n) => { if (n) noterChaine('audio-local-purge', { morceaux: n }); }, () => {});
  enregistreur = null;
  ouvrirEnregistrement(session.id, {
    onEtat: (e) => { mc.audio = { octets: e.octets, secondes: e.secondes, echec: e.echec, codec: e.codec }; },
    onJournal: (k, c) => noterChaine(k, c),
  }).then((r) => { if (etat.session && etat.session.id === session.id && sessionActive()) { enregistreur = r; mc.audio.codec = r.codec; noterChaine('audio-local', { codec: r.codec }); } else r.fermer(); },
    (e) => { mc.audio.echec = { t: Date.now(), message: String((e && e.message) || e) }; noterChaine('audio-local-echec', { message: mc.audio.echec.message }); });
  if (source === 'micro') libelleEntreeDefaut().then((l) => { libelleDefaut = l; });
  noterDebutSession(); // crédits : solde de départ (décompte local, aucun appel réseau)
  publier({ phase: 'live', sourceLibelle: capture.libelle, capture: { etat: 'ok', message: null, source } });
  lancerSuivi();
  if (reprendre && ((reprendre.segments || []).length || (reprendre.notes || []).length)) {
    // la marque de la reprise (session terminée reprise, onglet rechargé, plantage) : « — reprise à 14:32 — »
    majSession((s) => ({ ...s, segments: [...s.segments, marqueReprise(nouvelIdSegment(), base)] }));
  }
  connecter();
  return true;
}

/* ---------------- suivi automatique des diapos ---------------- */
function lancerSuivi() {
  arreterSuivi();
  debutAuto = null;
  const track = capture && capture.video;
  if (!track || !etat.session) return;
  const s = etat.session;
  const vus = s.diapos || [];
  const dernier = [...vus].reverse().find((d) => d.pageCle);
  debutAuto = maintenantCours();
  demarrerSuivi({
    track, courseId: s.courseId, sessionId: s.id,
    premier: vus.length ? Math.max(...vus.map((d) => d.n || 0)) + 1 : 0,
    courant: dernier ? dernier.pageCle : null,
    // instant de cours d'une date (ms) : l'horloge du cours avance avec l'audio capturé
    tempsCours: (ms) => Math.max(base, maintenantCours() - Math.max(0, Date.now() - ms) / 1000),
    surChangement: recevoirDiapo,
  }).catch(() => {});
}
/** un changement de diapo détecté (reconnu ou non) : rangé dans la session ; les lignes dites depuis cet instant
 *  (validées avant la fin de la reconnaissance, ≤ 3 s) passent sur la page reconnue */
function recevoirDiapo(ch) {
  if (!etat.session || (etat.phase !== 'live' && etat.phase !== 'paused')) return;
  majSession((s) => {
    const diapos = [...(s.diapos || []), ch];
    if (!ch.page || !suiviActif()) return { ...s, diapos };
    const f = pageAuTemps(diapos);
    const re = (x, t) => {
      if (!Number.isFinite(t) || t < debutAuto - 0.5 || t + 1e-6 < ch.t) return x;
      const p = f(t);
      return p ? { ...x, page: p.page, pageCle: p.pageCle, doc: 'original' } : x;
    };
    return { ...s, diapos, segments: s.segments.map((g) => (g.status === 'gap' ? g : re(g, g.t0))), notes: s.notes.map((n) => re(n, n.t)) };
  });
}
/** interrupteur « Suivre les diapos automatiquement » (panneau Transcript) */
export function basculerSuiviDiapos(on) {
  activerSuivi(on);
  debutAuto = on && capture && capture.video ? maintenantCours() : null;
  publier({});
}

function reinitialiser() {
  arreterSuivi(); debutAuto = null;
  pagesLecteur.vider();
  clearTimeout(minuteurReco); minuteurReco = null; reconnecterA = 0;
  capture = null; ws = null; tampon = []; echantillons = 0; base = 0; couvertJusqua = 0;
  tentative = 0; dernierEnvoi = 0; dernierMessage = 0; envoisDepuisMessage = 0;
  finalizeAttendu = null; fermetureVoulue = false; persistee = false; niveau = 0;
  rejeuEnCours = false; envoyeJusqua = 0; dernierEnvoiAudio = 0; wsOuvertureA = 0; captureMuetteNotee = false; arretEnCours = false;
  clearTimeout(reprisesMicro); reprisesMicro = null; microDemande = null; libelleDefaut = null; jetonPret = null;
  if (enregistreur) { enregistreur.fermer().catch(() => {}); enregistreur = null; }
  arreterPouls();
}

/* ============================================================
   CAPTURE : ouverture, perte, reprise (03/12)
   ============================================================ */
/** Ouvre une capture branchée sur le moteur (un seul pipeline pour micro, onglet et son du Mac). */
async function ouvrirCapture({ source, deviceId = null, fluxExistant = null }) {
  // seuls les blocs de la capture EN SERVICE comptent (une capture remplacée ou pas encore installée est ignorée)
  const h = { c: null };
  const c = await demarrerCapture({
    source, deviceId, fluxExistant,
    onBloc: (d) => { if (h.c && h.c === capture) onBloc(d); },
    onFin: (raison) => { if (h.c && h.c === capture) surFinCapture(raison); },
    onEvenement: (k, champs) => { if (h.c && h.c === capture) noterChaine(k, champs); },
  });
  h.c = c;
  return c;
}

async function libelleEntreeDefaut() {
  try { const l = await navigator.mediaDevices.enumerateDevices(); const d = l.find((x) => x.kind === 'audioinput' && x.deviceId === 'default'); return d ? d.label : null; } catch (e) { return null; }
}

/** La piste s'est arrêtée (partage arrêté par la barre de Chrome, micro débranché) : la session CONTINUE (connexion
 *  gardée par KeepAlive, texte et audio enregistrés intacts). Micro : reprise automatique dès qu'une entrée répond.
 *  Onglet : le navigateur exige un geste → message et bouton « Reprendre ». */
function surFinCapture(raison) {
  if (!sessionActive() || !etat.session) return;
  const source = etat.session.source;
  noterChaine('capture-fin', { raison, source });
  envoyerJson({ type: 'Finalize' }); // valide les derniers mots entendus
  if (enregistreur) enregistreur.vider().catch(() => {});
  const ancienne = capture; capture = null;
  if (ancienne) ancienne.arreter();
  arreterSuivi();
  const message = source === 'onglet'
    ? 'Le partage de l’onglet s’est arrêté. Le texte et l’audio déjà enregistrés sont intacts. Touche « Reprendre » et choisis à nouveau l’onglet du cours.'
    : 'Le micro ne répond plus (débranché ?). Le texte et l’audio déjà enregistrés sont intacts. La capture reprend toute seule dès qu’un micro est disponible.';
  mc.capture = { ...mc.capture, etat: 'perdue', raison: source === 'onglet' ? 'Le partage de l’onglet s’est arrêté : touche « Reprendre ».' : 'Micro débranché : en attente d’un micro.' };
  publier({ capture: { etat: 'perdue', message, source } });
  publierChaine();
  if (source === 'micro') tenterRepriseMicro('micro débranché');
}

/** Micro : essaie l'entrée choisie, puis l'entrée par défaut ; sinon réessaie toutes les 3 s (et à chaque branchement). */
let repriseMicroEnCours = false; // une seule tentative à la fois (fin de piste et « devicechange » arrivent ensemble)
async function tenterRepriseMicro(raisonRelance) {
  clearTimeout(reprisesMicro); reprisesMicro = null;
  if (!sessionActive() || !etat.session || capture || repriseMicroEnCours) return;
  repriseMicroEnCours = true;
  try { await essayerRepriseMicro(raisonRelance); } finally { repriseMicroEnCours = false; }
}
async function essayerRepriseMicro(raisonRelance) {
  const voulu = microDemande && microDemande.deviceId;
  for (const deviceId of [...new Set([voulu, null])]) {
    try {
      const c = await ouvrirCapture({ source: 'micro', deviceId });
      if (!sessionActive() || capture) { c.arreter(); return; }
      installerCapture(c, raisonRelance);
      return;
    } catch (e) { noterChaine('capture-reprise-echec', { deviceId: deviceId ? 'choisi' : 'défaut', message: String((e && e.message) || e).slice(0, 120) }); }
  }
  reprisesMicro = setTimeout(() => tenterRepriseMicro(raisonRelance), 3000);
}

/** Une nouvelle capture prend le relais : marque « reprise à HH:MM » si la précédente était perdue. */
function installerCapture(c, raisonRelance) {
  const etaitPerdue = mc.capture.etat === 'perdue';
  capture = c;
  captureMuetteNotee = false;
  const now = Date.now();
  mc.dernierBloc = now; mc.dernierSon = now; dernierSon = now;
  mc.capture = { etat: 'ok', libelle: c.libelle, raison: null, relanceeA: now, raisonRelance };
  noterChaine('capture-reprise', { libelle: c.libelle, raison: raisonRelance });
  publier({ sourceLibelle: c.libelle, capture: { etat: 'ok', message: null, source: etat.session.source } });
  if (etaitPerdue && etat.session) majSession((s) => ({ ...s, segments: [...s.segments, marqueReprise(nouvelIdSegment(), maintenantCours())] }));
  lancerSuivi();
  publierChaine();
}

/** Bouton « Reprendre » (geste de l'étudiant : le navigateur l'exige pour un onglet). */
export async function reprendreCapture() {
  if (!sessionActive() || !etat.session) return { ok: false, message: 'Aucune session en cours.' };
  if (capture) return { ok: true };
  const source = etat.session.source;
  try {
    const c = await ouvrirCapture({ source, deviceId: source === 'micro' && microDemande ? microDemande.deviceId : null });
    if (capture) { c.arreter(); return { ok: true }; }
    installerCapture(c, source === 'onglet' ? 'partage repris' : 'micro repris');
    return { ok: true };
  } catch (e) {
    noterChaine('capture-reprise-echec', { message: String((e && e.message) || e).slice(0, 120) });
    return { ok: false, message: (e && e.message) || 'Capture impossible.' };
  }
}

/** Capture muette (aucun bloc) : contexte audio relancé, puis capture reconstruite — sur le même flux s'il vit encore. */
async function relancerCapture(raison) {
  const ancienne = capture;
  if (!ancienne || !etat.session) return;
  const source = etat.session.source;
  mc.capture = { ...mc.capture, etat: 'relance', raison: 'Capture relancée : ' + raison + '.' };
  noterChaine('capture-relance', { raison });
  publierChaine();
  try {
    const vivante = ancienne.pisteVivante();
    const c = await ouvrirCapture(vivante ? { source, fluxExistant: ancienne.flux } : { source, deviceId: microDemande ? microDemande.deviceId : null });
    if (capture !== ancienne) { c.arreter(); return; }
    ancienne.arreter({ garderFlux: vivante });
    installerCapture(c, raison);
  } catch (e) {
    noterChaine('capture-relance-echec', { message: String((e && e.message) || e).slice(0, 120) });
    if (capture === ancienne) { ancienne.arreter(); capture = null; surFinCapture('capture impossible à relancer'); }
  }
}

/** Branchement / débranchement d'un périphérique : reprise du micro perdu, ou bascule si l'entrée par défaut a changé. */
async function surChangementPeripheriques() {
  if (!sessionActive() || !etat.session || etat.session.source !== 'micro') return;
  noterChaine('peripheriques');
  if (!capture) { tenterRepriseMicro('micro rebranché'); return; }
  const voulu = microDemande && microDemande.deviceId;
  if (voulu && voulu !== 'default') {
    const l = await listerMicros().catch(() => []);
    if (l.length && !l.some((m) => m.deviceId === voulu)) noterChaine('micro-choisi-absent');
    return; // une entrée choisie explicitement : sa fin de piste déclenche la reprise
  }
  const nouveau = await libelleEntreeDefaut();
  if (nouveau && libelleDefaut && nouveau !== libelleDefaut) {
    noterChaine('micro-defaut-change', { avant: libelleDefaut, apres: nouveau });
    libelleDefaut = nouveau;
    const r = await changerSource({ source: 'micro', deviceId: voulu || null, raisonRelance: 'micro changé' });
    if (!r.ok) noterChaine('micro-defaut-bascule-echec', { message: r.message });
  } else if (nouveau) libelleDefaut = nouveau;
}
if (typeof navigator !== 'undefined' && navigator.mediaDevices && navigator.mediaDevices.addEventListener) {
  navigator.mediaDevices.addEventListener('devicechange', () => { surChangementPeripheriques().catch(() => {}); });
}

/* ============================================================
   LE POULS (Worker, 500 ms) : KeepAlive, chiens de garde, reconnexion, pastilles — même onglet caché
   ============================================================ */
let dernierTicPastilles = 0;
function tic(now) {
  if (!sessionActive()) return;
  try {
    if (reconnecterA && now >= reconnecterA) { reconnecterA = 0; connecter(); }
    const sock = ws;
    if (sock && sock.readyState === WebSocket.CONNECTING && wsOuvertureA && now - wsOuvertureA > OUVERTURE_MAX_MS) couper('ouverture bloquée depuis 10 s');
    if (sock && sock.readyState === WebSocket.OPEN && ws === sock && !rejeuEnCours) {
      // KeepAlive : l'audio ne part plus (pause, capture perdue) ou la salle se tait
      if ((now - dernierEnvoiAudio >= KEEPALIVE_MS || now - dernierSon >= KEEPALIVE_MS) && now - mc.dernierKA >= KEEPALIVE_MS) {
        envoyerJson({ type: 'KeepAlive' }); mc.dernierKA = now; noterChaine('keepalive'); if (bilan) bilan.ka++;
      }
      // chien de garde : de l'audio part, Deepgram ne répond plus
      if (etat.phase === 'live' && now - dernierEnvoiAudio < 2000 && envoisDepuisMessage > 50 && now - dernierMessage > MUET_RESEAU_MS) couper('aucune réponse depuis 15 s');
    }
    // capture muette : plus aucun bloc alors que la capture est censée tourner
    if (etat.phase !== 'stopping' && !arretEnCours && capture && mc.capture.etat === 'ok') {
      const muet = now - mc.dernierBloc;
      if (muet > CAPTURE_MUETTE_MS && !captureMuetteNotee) { captureMuetteNotee = true; noterChaine('capture-muette', { ms: muet, contexte: capture.etatContexte() }); capture.relancerContexte(); }
      if (muet > CAPTURE_RELANCE_MS) relancerCapture(`aucun son capté depuis ${Math.round(muet / 1000)} s`);
    }
    /* (11/12) GARDE-FOU : de la voix part vers Deepgram depuis 20 s et aucun mot ne revient → jamais d'arrêt silencieux */
    if (etat.phase === 'live' && sock && sock.readyState === WebSocket.OPEN && ws === sock && !rejeuEnCours && capture && mc.capture.etat === 'ok'
      && voixSansMot >= seuilGardeFou && now - dernierMotA >= seuilGardeFou * 1000) gardeFou(now);
    if (now - dernierViderJournal >= PART_MS) { dernierViderJournal = now; viderJournal(); }
    mc.ws.octetsEnAttente = ws && ws.readyState === WebSocket.OPEN ? ws.bufferedAmount : 0;
    fermerBilan(now);
    if (now - dernierTicPastilles >= 1000) { dernierTicPastilles = now; publierChaine(now); }
  } catch (e) { noterChaine('erreur-pouls', { message: String((e && e.message) || e).slice(0, 200) }); }
}

/* ---------------- audio ---------------- */
function onBloc({ pcm, rms }) {
  try { traiterBloc(pcm, rms); } catch (e) { noterChaine('erreur-bloc', { message: String((e && e.message) || e).slice(0, 200) }); }
}
function traiterBloc(pcm, rms) {
  if (arretEnCours) return;
  const now = Date.now();
  // reconnexion cadencée AUSSI par l'audio (en plus du pouls)
  if (reconnecterA && now >= reconnecterA) { reconnecterA = 0; connecter(); }
  fermerBilan(now);
  bilan.blocs++; bilan.rmsSomme += rms; if (rms > bilan.rmsMax) bilan.rmsMax = rms;
  niveau = Math.min(1, rms * 6);
  mc.dernierBloc = now; mc.niveau = niveau;
  if (captureMuetteNotee) { captureMuetteNotee = false; noterChaine('capture-active'); }
  if (rms > SEUIL_SON) { dernierSon = now; mc.dernierSon = now; }
  abonnesNiveau.forEach((fn) => fn());

  const ouvert = ws && ws.readyState === WebSocket.OPEN;
  if (etat.phase === 'paused' || etat.phase === 'stopping') {
    // horloge du KeepAlive : les blocs continuent d'arriver même onglet caché
    // (03/12) le KeepAlive de la pause est tenu par le pouls (Worker) : il ne dépend plus de l'arrivée des blocs
    return;
  }
  if (etat.phase !== 'live') return;

  const t0 = maintenantCours();
  echantillons += pcm.byteLength / 2;
  tampon.push({ t0, pcm });
  if (enregistreur) enregistreur.ajouter(t0, pcm); // audio local : relu pour retranscrire le trou d'une coupure
  pagesLecteur.noter(t0, pageLecteur()); // la page affichée à cet instant (texte rattrapé après une coupure)
  octetsDernierBloc = pcm.byteLength;
  if (ouvert && !rejeuEnCours) {
    ws.send(pcm);
    if (rms > SEUIL_PAROLE) voixSansMot += pcm.byteLength / 2 / SAMPLE_RATE; // (11/12) garde-fou : voix envoyée sans mot en retour
    envoyeJusqua = t0 + pcm.byteLength / 2 / SAMPLE_RATE;
    bilan.envoyes++;
    dernierEnvoi = now; dernierEnvoiAudio = now; mc.dernierAudioEnvoye = now;
    envoisDepuisMessage++;
    /* chien de garde : wifi coupé sans que TCP le sache encore. Un gros tampon
       d'envoi juste après un REJEU est normal (on vient d'y verser la coupure) :
       il n'est suspect que s'il ne se vide plus du tout pendant 5 s. */
    const octets = ws.bufferedAmount;
    let engorge = false;
    if (now - releveTampon.t >= ENGORGEMENT_MS) {
      engorge = octets > ENGORGEMENT_OCTETS && octets >= releveTampon.octets;
      releveTampon = { t: now, octets };
    }
    if (engorge || (envoisDepuisMessage > 50 && now - dernierMessage > MUET_RESEAU_MS)) couper(engorge ? 'tampon bloqué' : 'aucune réponse depuis 15 s');
  }
  rognerTampon();
  const s = Math.floor(maintenantCours());
  if (s !== etat.secondes) publier({ secondes: s });
}

function rognerTampon() {
  while (tampon.length && tampon[0].t0 + DUREE_BLOC <= couvertJusqua - 0.5) tampon.shift();
  const max = TAMPON_MAX_S / DUREE_BLOC;
  if (tampon.length > max && enregistreur && !mc.audio.echec) {
    // (03/12) l'audio le plus ancien reste dans l'enregistrement local : il sera relu à la reconnexion
    tampon.splice(0, tampon.length - max);
    return;
  }
  if (tampon.length > max) {
    // coupure trop longue : l'audio le plus ancien est perdu, on le dit dans le transcript
    const perdus = tampon.splice(0, tampon.length - max);
    const debut = Math.max(couvertJusqua, perdus[0].t0);
    const fin = perdus[perdus.length - 1].t0 + DUREE_BLOC;
    if (fin > couvertJusqua) {
      couvertJusqua = fin;
      const derniers = etat.session.segments;
      const dernier = derniers[derniers.length - 1];
      if (dernier && dernier.status === 'gap' && dernier.perte) {
        majSession((ss) => ({ ...ss, segments: ss.segments.map((x) => (x.id === dernier.id ? { ...x, t1: fin } : x)) }), { ecrire: false });
      } else {
        majSession((ss) => ({ ...ss, segments: [...ss.segments, { id: nouvelIdSegment(), t0: debut, t1: fin, text: 'Audio non transcrit (coupure réseau trop longue)', status: 'gap', perte: true }] }), { ecrire: false });
      }
    }
  }
}

/* ---------------- réseau ---------------- */
function envoyerJson(obj) {
  if (ws && ws.readyState === WebSocket.OPEN) { ws.send(JSON.stringify(obj)); dernierEnvoi = Date.now(); }
}

export async function obtenirJeton() {
  let r;
  try {
    r = await fetch('/api/deepgram-token', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}', signal: AbortSignal.timeout(10000) });
  } catch (e) {
    return { ok: false, reseau: true, message: 'Serveur injoignable (hors ligne ?).' };
  }
  let json = null;
  try { json = await r.json(); } catch (e) { /* page HTML d'erreur, réponse vide */ }
  if (r.ok && json && json.access_token) return { ok: true, ...json };
  if (r.status === 404) return { ok: false, code: 'no_api', message: 'Fonction /api/deepgram-token introuvable sur ce serveur.' };
  const code = json && json.code;
  return { ok: false, code, reseau: !code || !ERREURS_FATALES.has(code), message: (json && json.message) || `Erreur serveur (HTTP ${r.status}).` };
}

let connexionEnCours = false;
async function connecter() {
  if (etat.phase === 'idle' || etat.phase === 'error') return;
  clearTimeout(minuteurReco); minuteurReco = null; reconnecterA = 0;
  if (connexionEnCours) return; // pouls, blocs audio et minuteur ont pu tirer ensemble
  connexionEnCours = true;
  try { await connecterUneFois(); } catch (e) {
    // (03/12) une erreur inattendue ne doit JAMAIS arrêter la boucle de reconnexion
    noterChaine('erreur-connexion', { message: String((e && e.message) || e).slice(0, 200) });
    programmerReconnexion();
  } finally { connexionEnCours = false; }
}
async function connecterUneFois() {
  publier({ conn: tentative === 0 && !persistee ? 'connecting' : 'reconnecting' });
  if (ws) return; // déjà une connexion (ouverte ou en cours d'ouverture)
  wsEtat('connecting');
  noter('jeton…');
  // un NOUVEAU jeton à chaque connexion ; celui du démarrage seulement s'il a moins d'une minute
  const frais = jetonPret && Date.now() - jetonPretA < JETON_FRAIS_MS;
  const jeton = frais ? jetonPret : await obtenirJeton();
  jetonPret = null;
  noter('jeton ' + (jeton.ok ? 'ok' : 'échec ' + (jeton.code || '') + ' ' + jeton.message));
  noterChaine('jeton', jeton.ok ? { ok: true, nouveau: !frais } : { ok: false, code: jeton.code || null, message: String(jeton.message || '').slice(0, 120) });
  if (etat.phase === 'idle' || etat.phase === 'error' || etat.phase === 'stopping') return;
  if (!jeton.ok) {
    mc.service.jetonEchecs = (mc.service.jetonEchecs || 0) + 1; mc.service.jetonMessage = jeton.message;
    if (!jeton.reseau || jeton.code === 'no_api') { mc.service.fatal = jeton.message; echec(jeton.message, { garderSession: persistee }); return; }
    publier({ erreurReseau: jeton.message });
    programmerReconnexion();
    return;
  }
  mc.service.jetonEchecs = 0; mc.service.jetonMessage = null;
  /* (11/12) même encodage vérifié à chaque connexion : les paramètres annoncés à Deepgram (linear16, 16 kHz, mono) doivent
     correspondre aux blocs réellement envoyés (100 ms = 3 200 octets) */
  noterChaine('encodage', { annonce: 'linear16/16000/1', octetsParBloc: octetsDernierBloc || null, conforme: !octetsDernierBloc || octetsDernierBloc === SAMPLE_RATE / 10 * 2 });
  const url = (jeton.listen_url || 'wss://api.deepgram.com/v1/listen') + '?' + PARAMS_DEEPGRAM
    + (etat.session.keyterms.length ? '&' + parametresKeyterms(etat.session.keyterms) : '')
    + (etat.session.diarize ? '&diarize=true' : ''); // intervenants (08/10) : option payante, OFF par défaut
  let sock;
  try { sock = new WebSocket(url, ['bearer', jeton.access_token]); } catch (e) { noterChaine('ws-creation-echec', { message: String((e && e.message) || e).slice(0, 120) }); programmerReconnexion(); return; }
  sock.binaryType = 'arraybuffer';
  ws = sock;
  wsOuvertureA = Date.now();
  noter('ws ouverture…');
  let ouvert = false;
  sock.onopen = () => {
    if (ws !== sock) return;
    ouvert = true;
    tentative = 0;
    dernierMessage = Date.now(); envoisDepuisMessage = 0; mc.dernierMessage = 0;
    releveTampon = { t: Date.now(), octets: Infinity }; // (11/12) premier relevé : jamais « bloqué » (c'était 0 : faux positif après un rejeu)
    wsEtat('open');
    if (!persistee) { persistee = true; enregistrer(); }
    publier({ conn: 'open', erreurReseau: null });
    rejouer(sock).catch((e) => { noterChaine('rejeu-erreur', { message: String((e && e.message) || e).slice(0, 200) }); rejeuEnCours = false; mc.rejeu = { enCours: false, secondes: 0 }; });
  };
  sock.onmessage = (ev) => { if (ws === sock) { try { recevoir(ev.data); } catch (e) { noterChaine('erreur-message', { message: String((e && e.message) || e).slice(0, 200) }); } } };
  sock.onerror = () => { /* suivi d'un close : traité là */ };
  sock.onclose = (ev) => {
    if (ws !== sock) return;
    ws = null;
    rejeuEnCours = false; mc.rejeu = { enCours: false, secondes: 0 };
    const code = ev && ev.code, raison = (ev && ev.reason) || '';
    noter(`ws fermé ${code} ${raison}`, { code, ouvert });
    if (fermetureVoulue) { wsEtat('closed'); return; }
    wsEtat('reconnecting');
    mc.reconnexions = [...mc.reconnexions.filter((t) => Date.now() - t < 600000), Date.now()];
    if (code === 1011 && /net-?0001|did not receive audio/i.test(raison)) erreurService('Deepgram a fermé la connexion : aucun audio reçu pendant 10 s (NET-0001)', { code });
    else if (code === 1011) erreurService('Erreur interne de Deepgram', { code, raison: raison.slice(0, 120) });
    else if (!ouvert) erreurService('Connexion refusée par Deepgram' + (raison ? ' : ' + raison.slice(0, 80) : ' (jeton refusé ou réseau)'), { code });
    figerProvisoire();
    if (!ouvert && raison && /auth|token|credit|balance|forbidden|unauthor/i.test(raison)) {
      publier({ erreurReseau: 'Deepgram a refusé la connexion : ' + raison });
    }
    if (etat.phase === 'live' || etat.phase === 'paused') programmerReconnexion();
  };
}

/** REJEU (à chaque ouverture) : tout l'audio postérieur au dernier mot VALIDÉ part d'abord — relu dans l'enregistrement
 *  local pour la partie qui n'est plus en mémoire (coupure > 2 min) —, puis le direct reprend. Deepgram retranscrit le
 *  trou ; ses mots arrivent dans l'ordre, avant ceux du direct : le texte se range à sa place. */
async function rejouer(sock) {
  rejeuEnCours = true;
  /* (11/12) ARRIÉRÉ BORNÉ : au-delà de 10 s, le passage [couvert, maintenant − 3 s) est rattrapé à part depuis l'audio local
     (connexion dédiée au rythme de Deepgram) ; la connexion neuve repart presque du direct */
  const arriere = maintenantCours() - couvertJusqua;
  if (arriere > REJEU_MAX_S && enregistreur && !mc.audio.echec && etat.session) {
    const debutDirect = Math.max(couvertJusqua, maintenantCours() - REJEU_DIRECT_S);
    lancerRattrapage(couvertJusqua, debutDirect, 'arriéré de ' + Math.round(arriere) + ' s à la reconnexion');
    couvertJusqua = debutDirect;
  }
  const depuis = couvertJusqua;
  const debutMem = tampon.length ? tampon[0].t0 : maintenantCours();
  let locaux = [];
  if (depuis < debutMem - 0.05) {
    if (enregistreur && etat.session) {
      try { await enregistreur.vider(); locaux = await lireAudio(etat.session.id, depuis, debutMem); } catch (e) { noterChaine('rejeu-local-echec', { message: String((e && e.message) || e).slice(0, 160) }); }
    }
    if (!locaux.length) {
      // rien de relisible (base audio indisponible) : le trou est DIT dans le transcript, jamais caché
      const d = depuis, f = debutMem;
      majSession((s) => ({ ...s, segments: [...s.segments, { id: nouvelIdSegment(), t0: d, t1: f, text: 'Audio non transcrit (coupure réseau trop longue)', status: 'gap', perte: true }] }), { ecrire: false });
      couvertJusqua = Math.max(couvertJusqua, debutMem);
    }
  }
  if (ws !== sock || sock.readyState !== WebSocket.OPEN) return;
  const debut = Math.max(couvertJusqua, depuis);
  const memoire = tampon.filter((b) => b.t0 + DUREE_BLOC > debut + 1e-6);
  const limite = memoire.length ? memoire[0].t0 - 1e-6 : Infinity;
  const aRenvoyer = [...locaux.filter((b) => b.t0 + DUREE_BLOC > debut + 1e-6 && b.t0 < limite), ...memoire];
  const secondes = aRenvoyer.reduce((s, b) => s + b.pcm.byteLength / 2 / SAMPLE_RATE, 0);
  mc.rejeu = { enCours: secondes > 3, secondes };
  connOffset = aRenvoyer.length ? aRenvoyer[0].t0 : maintenantCours();
  aRenvoyer.forEach((b) => sock.send(b.pcm));
  envoyeJusqua = aRenvoyer.length ? aRenvoyer[aRenvoyer.length - 1].t0 + aRenvoyer[aRenvoyer.length - 1].pcm.byteLength / 2 / SAMPLE_RATE : maintenantCours();
  dernierEnvoi = Date.now(); if (aRenvoyer.length) { dernierEnvoiAudio = dernierEnvoi; mc.dernierAudioEnvoye = dernierEnvoi; }
  rejeuEnCours = false;
  noter(`ws ouvert, rejeu ${aRenvoyer.length} blocs depuis ${depuis.toFixed(1)} s`);
  noterChaine('rejeu', { depuis: +depuis.toFixed(1), secondes: +secondes.toFixed(1), local: locaux.length, memoire: memoire.length });
  if (mc.rejeu.enCours) setTimeout(() => { if (mc.rejeu.secondes === secondes) mc.rejeu = { enCours: false, secondes: 0 }; }, Math.min(20000, 2000 + secondes * 100));
  if (etat.phase === 'paused') { envoyerJson({ type: 'KeepAlive' }); mc.dernierKA = Date.now(); }
}

function programmerReconnexion() {
  if (etat.phase !== 'live' && etat.phase !== 'paused') return;
  clearTimeout(minuteurReco);
  const delai = BACKOFF_S[Math.min(tentative, BACKOFF_S.length - 1)];
  tentative++;
  noter(`reconnexion dans ${delai} s`);
  publier({ conn: 'reconnecting' });
  wsEtat('reconnecting');
  reconnecterA = Date.now() + delai * 1000;
  minuteurReco = setTimeout(connecter, delai * 1000);
}

/** Ferme la connexion courante pour en rouvrir une (chien de garde, passage hors ligne). */
function couper(raison = '') {
  const sock = ws;
  if (!sock) return;
  noter('coupure : ' + raison);
  ws = null;
  rejeuEnCours = false;
  mc.reconnexions = [...mc.reconnexions.filter((t) => Date.now() - t < 600000), Date.now()];
  try { sock.close(4000, 'reconnexion'); } catch (e) { /* déjà fermé */ }
  figerProvisoire();
  programmerReconnexion();
}

/** Texte provisoire au moment d'une coupure → segment « incertain ». (03/12) Il n'est plus qu'un ATTENTE : l'audio
 *  correspondant est rejoué (couvertJusqua n'avance plus), et le segment est REMPLACÉ par les mots validés dès qu'ils
 *  arrivent. Il ne reste « incertain » que si rien n'a pu être rejoué. */
function figerProvisoire() {
  const p = etat.interim;
  if (!p || !p.text) return;
  publier({ interim: null });
  majSession((s) => ({ ...s, segments: [...s.segments, { id: p.id, t0: p.t0, t1: p.t1, text: p.text, status: 'uncertain', provisoire: true, ...champsPage(p.t0) }] }));
}

function recevoir(data) {
  dernierMessage = Date.now(); envoisDepuisMessage = 0; mc.dernierMessage = dernierMessage;
  let msg;
  try { msg = JSON.parse(data); } catch (e) { return; }
  if (msg.type === 'Error' || msg.err_code) {
    noterChaine('deepgram-erreur', { code: msg.err_code || msg.type, message: String(msg.description || msg.err_msg || '').slice(0, 200) });
    erreurService('Erreur Deepgram : ' + String(msg.description || msg.err_msg || msg.err_code || 'inconnue').slice(0, 80));
    publier({ erreurReseau: msg.description || msg.err_msg || 'Erreur Deepgram.' });
    return;
  }
  if (msg.type !== 'Results') return;
  const alt = msg.channel && msg.channel.alternatives && msg.channel.alternatives[0];
  if (!alt) return;
  const t0 = connOffset + (msg.start || 0);
  const t1 = t0 + (msg.duration || 0);
  if ((alt.words || []).length) { voixSansMot = 0; dernierMotA = Date.now(); } // (11/12) garde-fou : Deepgram rend des mots
  if (bilan) { if (msg.is_final) { bilan.finals++; const ws2 = alt.words || []; bilan.mots += ws2.length; ws2.forEach((w) => { bilan.confSomme += w.confidence || 0; }); } else bilan.interims++; }
  if (msg.is_final) {
    let texte = (alt.transcript || '').trim();
    let debut = t0;
    const mots = alt.words || [];
    let gardes = mots;
    if (mots.length) {
      gardes = mots.filter((w) => connOffset + (w.end || 0) > couvertJusqua + 0.02);
      if (gardes.length !== mots.length) texte = gardes.map((w) => w.punctuated_word || w.word).join(' ');
      if (gardes.length) debut = connOffset + gardes[0].start;
    } else if (t1 <= couvertJusqua + 0.02) texte = '';
    const ancienCouvert = couvertJusqua;
    if (texte && gardes.length) finMotsCours = Math.max(finMotsCours, connOffset + (gardes[gardes.length - 1].end || 0));
    const fin = Math.max(couvertJusqua, t1);
    couvertJusqua = fin;
    // qualité : confiance des mots validés (pastille « Qualité », 30 dernières secondes)
    if (mots.length) { const n = mots.length; mc.confiances = [...mc.confiances.filter((c) => Date.now() - c.t < 60000), { t: Date.now(), n, conf: mots.reduce((x, w) => x + (Number.isFinite(w.confidence) ? w.confidence : 0), 0) / n }]; }
    /* (03/12) un passage « incertain » (provisoire figé à une coupure) est REMPLACÉ dès que les mots validés du même
       audio, rejoué, arrivent : il disparaît quand un final commence avant sa fin */
    const remplaceProvisoires = (segs) => (texte ? segs.filter((x) => !(x.provisoire && x.status === 'uncertain' && x.t1 > debut - 0.05)) : segs);
    const idProvisoire = etat.interim && etat.interim.id;
    publier({ interim: null });
    /* DIARISATION (08/10) : chaque mot porte `speaker` ; un résultat final peut mêler deux
       voix → un segment par suite de mots du même intervenant (champ `speaker`). */
    const pageIci = champsPage(debut); // la page affichée au moment où le segment est validé (suivi auto : au début de la ligne)
    if (texte && etat.session.diarize && mots.length && mots.some((w) => w.speaker != null)) {
      const retenus = mots.filter((w) => connOffset + (w.end || 0) > ancienCouvert + 0.02); // mêmes mots que `gardes`
      const groupes = [];
      for (const w of retenus) {
        const g = groupes[groupes.length - 1];
        if (g && g.speaker === (w.speaker ?? null)) g.mots.push(w); else groupes.push({ speaker: w.speaker ?? null, mots: [w] });
      }
      const r2 = (x) => Math.round(x * 100) / 100;
      const nouveaux = groupes.map((g, i) => ({
        id: i === 0 && idProvisoire ? idProvisoire : nouvelIdSegment(),
        t0: r2(i === 0 ? debut : connOffset + g.mots[0].start),
        t1: r2(i === groupes.length - 1 ? fin : connOffset + g.mots[g.mots.length - 1].end),
        text: g.mots.map((w) => w.punctuated_word || w.word).join(' '),
        status: 'final', speaker: g.speaker, ...pageIci, ...confianceDesMots(g.mots),
      }));
      majSession((s) => ({ ...s, segments: [...remplaceProvisoires(s.segments), ...nouveaux] }));
    } else if (texte) {
      majSession((s) => ({ ...s, segments: [...remplaceProvisoires(s.segments), { id: idProvisoire || nouvelIdSegment(), t0: Math.round(debut * 100) / 100, t1: Math.round(fin * 100) / 100, text: texte, status: 'final', ...pageIci, ...confianceDesMots(gardes) }] }));
    }
    rognerTampon();
    if (msg.from_finalize && finalizeAttendu) finalizeAttendu();
    return;
  }
  const texte = (alt.transcript || '').trim();
  if (!texte || t1 <= couvertJusqua + 0.02) return;
  /* fin du DERNIER MOT reconnu, et non fin de la fenêtre audio (t1) : la fenêtre
     contient souvent le début du mot suivant, encore non reconnu. Si la connexion
     tombe, c'est de là que l'audio sera rejoué — sinon ce mot serait perdu
     (constaté sur Deepgram réel : « La maladie de | [Paget] associe… »). */
  const mots = alt.words || [];
  const finMots = mots.length ? connOffset + (mots[mots.length - 1].end || 0) : t1;
  const parle = etat.session && etat.session.diarize && mots.length ? (mots[mots.length - 1].speaker ?? null) : null;
  publier({ interim: { id: (etat.interim && etat.interim.id) || nouvelIdSegment(), text: texte, t0, t1: Math.min(t1, finMots), speaker: parle } });
}

/* ============================================================
   (11/12) GARDE-FOU ET RATTRAPAGE À PART — docs/compte-rendu-arrets-silencieux.md
   ============================================================ */
function finJournal() { const p = fermerJournal(); definirEcouteurJournal(null); return p.catch(() => {}); }

/** De la voix depuis 20 s, aucun mot de Deepgram : Service rouge, passage rattrapé depuis l'audio local, flux relancé
 *  (nouvelle connexion, nouveau jeton, encodage vérifié), incident au journal. */
function gardeFou(now) {
  const sansMotS = Math.round((now - dernierMotA) / 1000);
  const voixS = Math.round(voixSansMot);
  mc.garde.incidents++; mc.garde.dernier = now;
  mc.service.silencieux = { t: now, raison: `Aucun mot reçu malgré ${voixS} s de voix : flux relancé, passage rattrapé` };
  noterChaine('garde-fou', { voixS, sansMotS, finMots: +finMotsCours.toFixed(1), couvert: +couvertJusqua.toFixed(1), cours: +maintenantCours().toFixed(1), incidents: mc.garde.incidents, ws: ws ? ws.readyState : -1, attente: ws ? ws.bufferedAmount : 0 });
  voixSansMot = 0; dernierMotA = now;
  const t1 = maintenantCours();
  /* le passage part de la fin du DERNIER MOT reçu : des résultats vides (sans mots) ont pu faire avancer couvertJusqua */
  const t0 = Math.min(couvertJusqua, Math.max(base, finMotsCours));
  if (etat.session) {
    lancerRattrapage(t0, t1, 'garde-fou (voix sans mots)', { gardeFou: true });
    protegerAudio(etat.session.id, true, 'Arrêt silencieux détecté (garde-fou)').catch(() => {});
  }
  couvertJusqua = Math.max(couvertJusqua, t1);
  rognerTampon();
  couper(`garde-fou : ${voixS} s de voix sans aucun mot depuis ${sansMotS} s`);
  publierChaine(now);
}

/* Rattrapage d'un passage depuis l'audio local, sur une connexion à part (retranscription.js#transcrirePassage : au rythme
   de Deepgram, par morceaux de 5 min, 3 essais) ; le texte est rangé à sa place (fusionner). Une file : un passage après
   l'autre. Continue après « Arrêter » (écrit alors la session enregistrée). Échec : la marque devient « à retranscrire »
   (onglet À retranscrire de l'Accueil). */
let fileRattrapage = Promise.resolve();
const MARQUE_RATTRAPAGE = 'Rattrapage du passage en cours…';
function lancerRattrapage(t0, t1, raison, { gardeFou: deGardeFou = false } = {}) {
  if (!etat.session || !(t1 - t0 > 0.5)) return;
  const s0 = etat.session;
  const sess = { id: s0.id, courseId: s0.courseId, keyterms: s0.keyterms || [], diarize: !!s0.diarize };
  const trou = { t0: Math.round(t0 * 100) / 100, t1: Math.round(t1 * 100) / 100 };
  majSession((s) => ({ ...s, segments: [...s.segments, { id: nouvelIdSegment(), t0: trou.t0, t1: trou.t1, text: MARQUE_RATTRAPAGE, status: 'gap', rattrapage: true }] }));
  mc.rattrapage.enCours++; mc.rattrapage.secondes += trou.t1 - trou.t0;
  noterChaine('rattrapage-debut', { ...trou, raison });
  protegerAudio(sess.id, true, 'Passage rattrapé (' + raison + ')').catch(() => {});
  fileRattrapage = fileRattrapage.then(() => executerRattrapage(sess, trou, deGardeFou)).catch((e) => noterChaine('rattrapage-erreur', { message: String((e && e.message) || e).slice(0, 160) }));
}
async function appliquerASession(id, fn) {
  if (etat.session && etat.session.id === id) { majSession(fn); return; }
  await viderEcritures();
  const s = await lireSession(id);
  if (!s) return;
  await ecrireSession(fn(s));
  await viderEcritures();
  pousserMaintenant(id).catch(() => {});
}
async function executerRattrapage(sess, trou, deGardeFou = false) {
  const horloge = creerHorloge();
  let echecs = 0, mots = 0;
  try {
    if (enregistreur && etat.session && etat.session.id === sess.id) await enregistreur.vider().catch(() => {});
    for (const m of decouper(trou)) {
      let segs = null;
      for (let essai = 1; essai <= 3 && !segs; essai++) {
        try { segs = await transcrirePassage(sess, m, { horloge }); } catch (e) {
          noterChaine('rattrapage-essai-echec', { t0: m.t0, t1: m.t1, essai, message: String((e && e.message) || e).slice(0, 160) });
          if (essai < 3) await horloge.attendre(3000 * essai);
        }
      }
      if (!segs) { echecs++; continue; }
      mots += segs.reduce((n, x) => n + String(x.text || '').split(/\s+/).filter(Boolean).length, 0);
      const direct = () => etat.session && etat.session.id === sess.id;
      await appliquerASession(sess.id, (s) => fusionner(s, m, segs, { pageDe: direct() ? (t) => champsPage(t) : null }));
      noterChaine('rattrapage-morceau', { t0: +m.t0.toFixed(1), t1: +m.t1.toFixed(1), segments: segs.length });
    }
  } finally { horloge.arreter(); }
  if (echecs) {
    await appliquerASession(sess.id, (s) => ({ ...s, segments: s.segments.map((g) => (g.rattrapage && g.status === 'gap' && g.text === MARQUE_RATTRAPAGE && g.t1 > trou.t0 && g.t0 < trou.t1 ? { ...g, text: 'Audio non transcrit — à retranscrire depuis l’audio de cet appareil', rattrapage: false } : g)) }));
  }
  if (deGardeFou && !echecs) seuilGardeFou = mots ? GARDE_FOU_S : Math.min(120, seuilGardeFou * 2); // pas de mots : pas de la parole
  mc.rattrapage.enCours = Math.max(0, mc.rattrapage.enCours - 1);
  if (echecs) mc.rattrapage.echecs++; else mc.rattrapage.faits++;
  noterChaine('rattrapage-fin', { ...trou, mots, echecs });
}

/* ---------------- commandes ---------------- */
export function pause() {
  if (etat.phase !== 'live') return;
  publier({ phase: 'paused' });
  noterChaine('pause');
  envoyerJson({ type: 'Finalize' }); // valide le texte en cours avant la pause
  if (enregistreur) enregistreur.vider().catch(() => {});
}
export function reprendreApresPause() {
  if (etat.phase !== 'paused') return;
  dernierSon = Date.now(); mc.dernierSon = dernierSon;
  noterChaine('reprise-apres-pause');
  publier({ phase: 'live' });
}

export async function arreter() {
  if (etat.phase !== 'live' && etat.phase !== 'paused' && etat.phase !== 'starting') return;
  noterChaine('arret-demande', { conn: mc.ws.etat });
  /* (03/12) arrêt pendant une reconnexion : plus aucun audio n'est pris, mais on laisse 10 s à la connexion pour revenir
     et rejouer le trou (sinon : « Audio non transcrit (hors ligne à l'arrêt) », l'audio restant dans l'enregistrement local) */
  arretEnCours = true;
  if (etat.phase !== 'starting' && !(ws && ws.readyState === WebSocket.OPEN) && (typeof navigator === 'undefined' || navigator.onLine !== false)) {
    const t0 = Date.now();
    if (!reconnecterA && !ws) connecter();
    while (Date.now() - t0 < 10000 && !(ws && ws.readyState === WebSocket.OPEN && !rejeuEnCours)) await new Promise((r) => setTimeout(r, 200));
  }
  publier({ phase: 'stopping' });
  clearTimeout(minuteurReco);
  const sock = ws;
  if (sock && sock.readyState === WebSocket.OPEN) {
    await new Promise((resolve) => {
      const fin = setTimeout(resolve, mc.rejeu.enCours ? 8000 : 3000);
      finalizeAttendu = () => { clearTimeout(fin); resolve(); };
      envoyerJson({ type: 'Finalize' });
    });
    fermetureVoulue = true;
    envoyerJson({ type: 'CloseStream' });
    await new Promise((resolve) => {
      const fin = setTimeout(resolve, 1500);
      sock.addEventListener('close', () => { clearTimeout(fin); resolve(); }, { once: true });
    });
    try { sock.close(1000); } catch (e) { /* déjà fermé */ }
  } else {
    fermetureVoulue = true;
    if (sock) try { sock.close(1000); } catch (e) { /* idem */ }
    const nonEnvoye = tampon.filter((b) => b.t0 + DUREE_BLOC > couvertJusqua + 1e-6);
    if (nonEnvoye.length > 10) {
      const d = nonEnvoye[0].t0, f = nonEnvoye[nonEnvoye.length - 1].t0 + DUREE_BLOC;
      majSession((s) => ({ ...s, segments: [...s.segments, { id: nouvelIdSegment(), t0: d, t1: f, text: 'Audio non transcrit (hors ligne à l’arrêt)', status: 'gap' }] }), { ecrire: false });
    }
  }
  ws = null;
  figerProvisoire();
  arreterSuivi(); debutAuto = null;
  if (capture) capture.arreter();
  capture = null;
  tampon = [];
  const duree = Math.round(maintenantCours() * 10) / 10;
  const envoyees = Math.max(0, maintenantCours() - base); // crédits : secondes de cette session
  // coût estimé localement : durée × tarif effectif connu (v1.1) — figé dans la session
  const fini = { ...etat.session, endedAt: new Date().toISOString(), durationS: duree, coutUsd: Math.round((duree / 3600) * tarifEffectif() * (etat.session.diarize ? facteurDiarisation() : 1) * 1000) / 1000 };
  publier({ session: fini });
  if (persistee || fini.segments.length || fini.notes.length) {
    persistee = true;
    await enregistrer();
    await viderEcritures();
  }
  const id = persistee ? fini.id : null;
  if (enregistreur) { const r = enregistreur; enregistreur = null; await r.fermer().catch(() => {}); }
  noterChaine('session-arret', { segments: fini.segments.length, duree, rattrapagesEnCours: mc.rattrapage.enCours });
  await finJournal();
  reinitialiser();
  arretEnCours = false;
  marquerVivante(null);
  publier({ ...ETAT_INITIAL, derniereFinie: id, courseId: fini.courseId });
  // synchro cloud : la session terminée part maintenant (conditionnelle, updated_at)
  if (id) pousserMaintenant(id).catch(() => {});
  // fin de session : l'estimation reste affichée jusqu'à la vraie valeur serveur (v1.3)
  finSessionCredits(envoyees * (fini.diarize ? facteurDiarisation() : 1)).catch(() => {});
  return id;
}

function echec(message, { garderSession = true } = {}) {
  noterChaine('echec', { message });
  finJournal();
  arreterPouls();
  if (enregistreur) { enregistreur.fermer().catch(() => {}); enregistreur = null; }
  mc.service.fatal = mc.service.fatal || message;
  clearTimeout(minuteurReco);
  fermetureVoulue = true;
  if (ws) try { ws.close(1000); } catch (e) { /* idem */ }
  ws = null;
  figerProvisoire();
  arreterSuivi(); debutAuto = null;
  if (capture) capture.arreter();
  capture = null;
  tampon = [];
  if (garderSession && persistee) enregistrer(); // endedAt reste null : proposée en reprise
  marquerVivante(null);
  const envoyees = etat.phase === 'live' || etat.phase === 'paused' ? Math.max(0, maintenantCours() - base) : 0;
  publier({ phase: 'error', conn: 'closed', erreur: message, interim: null });
  if (envoyees > 0) finSessionCredits(envoyees * (etat.session && etat.session.diarize ? facteurDiarisation() : 1)).catch(() => {}); // crédits : consommation de la session interrompue
}

/** Ferme l'erreur affichée (retour à l'état de repos). */
export function effacerErreur() {
  if (etat.phase !== 'error') return;
  const courseId = etat.courseId;
  reinitialiser();
  publier({ ...ETAT_INITIAL, courseId, derniereFinie: etat.derniereFinie });
}

export function changerMotsCles(termes) {
  if (!etat.session) return;
  majSession((s) => ({ ...s, keyterms: termes }));
  envoyerJson({ type: 'Configure', keyterms: termesEnvoyables(termes) });
  ecrireMotsClesSession(etat.session.courseId, termes).catch(() => {});
}

export function changerTaille(taille) {
  if (!etat.session) return;
  majSession((s) => ({ ...s, fontSize: taille }));
}

/** Nom d'un intervenant (diarisation) dans la session EN COURS ; vide = « Intervenant n ». */
export function renommerIntervenantDirect(n, nom) {
  if (!etat.session) return;
  majSession((s) => ({ ...s, intervenants: { ...(s.intervenants || {}), [n]: (nom || '').trim() } }));
}

export function ajouterNote() {
  if (!etat.session) return null;
  const tNote = Math.round(maintenantCours() * 10) / 10;
  const note = { id: nouvelIdNote(), t: tNote, text: '', ...champsPage(tNote) };
  persistee = true;
  majSession((s) => ({ ...s, notes: [...s.notes, note] }));
  return note.id;
}
export function modifierNote(id, text) {
  if (!etat.session) return;
  majSession((s) => ({ ...s, notes: s.notes.map((n) => (n.id === id ? { ...n, text } : n)) }));
}
export function supprimerNote(id) {
  if (!etat.session) return;
  majSession((s) => ({ ...s, notes: s.notes.filter((n) => n.id !== id) }));
}

/**
 * BASCULE DE SOURCE À CHAUD (05/10) : la nouvelle capture démarre AVANT l'arrêt de
 * l'ancienne ; la bascule est atomique (compteur `generation`) — l'horloge du cours,
 * le tampon et le WebSocket ne bougent pas, Deepgram reçoit un flux continu.
 * @returns {Promise<{ ok: boolean, message?: string }>}
 */
export async function changerSource({ source = 'micro', deviceId = null, raisonRelance = null }) {
  if (!etat.session || (etat.phase !== 'live' && etat.phase !== 'paused')) return { ok: false, message: 'Aucune session en cours.' };
  let nouvelle;
  try {
    nouvelle = await ouvrirCapture({ source, deviceId });
  } catch (e) {
    return { ok: false, message: (e && e.message) || 'Source indisponible.' };
  }
  if (!etat.session || !sessionActive()) { nouvelle.arreter(); return { ok: false, message: 'La session s’est arrêtée entre-temps.' }; }
  const ancienne = capture;
  majSession((s) => ({ ...s, source }));
  microDemande = source === 'micro' ? { deviceId } : null;
  if (ancienne) ancienne.arreter();
  noter('source → ' + nouvelle.libelle);
  installerCapture(nouvelle, raisonRelance || 'source changée');
  if (!raisonRelance) mc.capture.relanceeA = 0; // un changement voulu n'est pas un incident
  if (source === 'micro') libelleEntreeDefaut().then((l) => { libelleDefaut = l; });
  return { ok: true };
}

export const sessionActive = () => etat.phase === 'live' || etat.phase === 'paused' || etat.phase === 'starting' || etat.phase === 'stopping';

/* ---------------- événements de la page ---------------- */
if (typeof window !== 'undefined') {
  window.addEventListener('offline', () => {
    mc.enLigne = false; mc.horsLigneDepuis = Date.now();
    if (sessionActive()) noterChaine('hors-ligne');
    if (ws) couper('hors ligne');
  });
  window.addEventListener('online', () => {
    mc.enLigne = true;
    if (sessionActive()) noterChaine('en-ligne');
    if ((etat.phase === 'live' || etat.phase === 'paused') && !ws) { tentative = 0; connecter(); }
  });
  document.addEventListener('visibilitychange', () => { if (sessionActive()) noterChaine('visibilite', { etat: document.visibilityState }); });
  // fermeture / rechargement : le texte provisoire est sauvé comme « incertain »
  window.addEventListener('pagehide', () => {
    if (!sessionActive() || !etat.session || !persistee) return;
    const p = etat.interim;
    const s = p && p.text ? { ...etat.session, segments: [...etat.session.segments, { id: p.id, t0: p.t0, t1: p.t1, text: p.text, status: 'uncertain', ...champsPage(p.t0) }] } : etat.session;
    ecrireSession({ ...s, durationS: Math.round(maintenantCours() * 10) / 10 }).catch(() => {});
  });
}

/* accès de test (console, banc CDP) — sans effet sur l'app */
if (typeof window !== 'undefined') window.__transcription = { lireEtat, lireNiveau, journal, changerSource, lireSuivi, mesuresSuivi, journalSuivi, couperImagesPourBanc, basculerSuiviDiapos, journalChaine, lireChaine, mesuresChaine, reprendreCapture, attendreRattrapages: () => fileRattrapage };
