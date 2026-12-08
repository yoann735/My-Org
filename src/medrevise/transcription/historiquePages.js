/* ============================================================
   MedRevise — HISTORIQUE DES PAGES DU LECTEUR pendant une transcription (08/12).
   La page affichée est notée avec l'instant de cours (seulement quand elle change).
   Un texte qui arrive en retard (rejoué après une coupure réseau) prend la page affichée
   quand il a été DIT, et non celle du retour du réseau. Pur, testé (tests/historique-pages).
   ============================================================ */
/** la page à l'instant t d'un historique rangé dans une session (`session.pagesLecteur`) : {} / null comme auTemps */
export function pageHistoriqueAuTemps(liste, t) { return creerHistoriquePages(Infinity, (liste || []).filter((x) => Number.isFinite(x && x.t)).sort((a, b) => a.t - b.t)).auTemps(t); }

export function creerHistoriquePages(max = 5000, depart = []) {
  let liste = [...depart]; // [{ t, page?, pageCle?, doc? }] — sans page = lecteur fermé / autre cours
  return {
    noter(t, p = {}) {
      const d = liste[liste.length - 1];
      if (d && d.page === p.page && d.pageCle === p.pageCle && d.doc === p.doc) return;
      liste.push({ t, page: p.page, pageCle: p.pageCle, doc: p.doc });
      if (liste.length > max) liste = liste.slice(-Math.floor(max * 0.8));
    },
    /** la page affichée à l'instant t : {} si lecteur fermé, null si rien n'a été noté avant t */
    auTemps(t) {
      let r = null;
      for (const x of liste) { if (x.t <= t + 1e-6) r = x; else break; }
      if (!r) return null;
      return Number.isFinite(r.page) ? { page: r.page, pageCle: r.pageCle, doc: r.doc } : {};
    },
    vider() { liste = []; },
    /** copie (rangée dans la session : retranscription d'un passage plus tard) */
    liste() { return liste.map((x) => ({ ...x })); },
    get taille() { return liste.length; },
  };
}
