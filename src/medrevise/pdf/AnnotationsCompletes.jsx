/* ============================================================
   MedRevise — PANNEAU « ANNOTATIONS COMPLÈTES » (10/12, lib/annotationsCompletes.js,
   docs/format-import-annotations.md).

   Fichier › « Importer des annotations complètes » / « Exporter les annotations complètes ». Panneau flottant
   (même facture que « Textes d'annotations ») à trois volets :
   - Importer : collage ou fichier → APERÇU (par page : boîtes, groupes, flèches, surlignages, contours ;
     avertissements ; contrôle des empreintes de page). Si les empreintes ne correspondent pas et qu'un décalage de
     pages est trouvé, il est PROPOSÉ : rien n'est importé sans un clic explicite.
   - Exporter : toutes les pages ou une plage → fichier .json ou presse-papiers.
   - Imports : les imports présents sur ce document, chacun avec « Retirer cet import » (confirmation).
   Le lecteur fournit les actions : ce composant n'écrit rien lui-même.
   ============================================================ */
import { useEffect, useRef, useState } from 'react';
import { Icon } from '../../shared/Icon.jsx';
import { resumeTotal } from '../lib/annotationsCompletes.js';

const dateCourte = (iso) => { try { return new Date(iso).toLocaleString('fr-FR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }); } catch (e) { return ''; } };

export function PanneauAnnotationsCompletes({ volet: voletInitial = 'importer', pageCourante = 1, nbPages = 1, onAnalyser, onImporter, onExporter, imports = [], onRetirer, onFermer }) {
  const [volet, setVolet] = useState(voletInitial);
  const [colle, setColle] = useState('');
  const [analyse, setAnalyse] = useState(null); // { doc, apercu, empreintes, propose, decalage } | { erreur }
  const [enCours, setEnCours] = useState(false);
  const [message, setMessage] = useState(null);
  const [portee, setPortee] = useState('tout');
  const [de, setDe] = useState(pageCourante);
  const [a, setA] = useState(pageCourante);
  const [aRetirer, setARetirer] = useState(null);
  const ref = useRef(null);
  const fichierRef = useRef(null);
  useEffect(() => { setVolet(voletInitial); setMessage(null); }, [voletInitial]);
  useEffect(() => {
    const touche = (e) => { if (e.key === 'Escape') onFermer(); };
    const dehors = (e) => { if (ref.current && !ref.current.contains(e.target) && !(e.target.closest && e.target.closest('.mf'))) onFermer(); };
    window.addEventListener('keydown', touche);
    window.addEventListener('pointerdown', dehors, true);
    return () => { window.removeEventListener('keydown', touche); window.removeEventListener('pointerdown', dehors, true); };
  }, [onFermer]);

  const analyser = async (texte, decalage = 0) => {
    setEnCours(true); setMessage(null);
    try { setAnalyse(await onAnalyser(texte, decalage)); } finally { setEnCours(false); }
  };
  const lireFichier = (f) => {
    if (!f) return;
    const lecteur = new FileReader();
    lecteur.onload = () => { const t = String(lecteur.result || ''); setColle(t); analyser(t); };
    lecteur.onerror = () => setMessage({ ok: false, texte: 'Fichier illisible.' });
    lecteur.readAsText(f);
  };
  const importer = async () => {
    if (!analyse || !analyse.doc) return;
    setEnCours(true);
    try {
      const r = await onImporter(analyse.doc, analyse.decalage || 0);
      setMessage(r);
      if (r && r.ok) { setAnalyse(null); setColle(''); }
    } finally { setEnCours(false); }
  };
  const exporter = async (mode) => {
    const plage = portee === 'tout' ? { de: 1, a: nbPages } : { de: Math.max(1, Math.min(de, a)), a: Math.min(nbPages, Math.max(de, a)) };
    setEnCours(true);
    try { setMessage(await onExporter(plage, mode)); } finally { setEnCours(false); }
  };

  const ap = analyse && analyse.apercu;
  const empreintesKo = analyse && analyse.empreintes ? analyse.empreintes.filter((e) => !e.ok) : [];
  const decalage = (analyse && analyse.decalage) || 0;
  const pret = ap && (ap.total.boites + ap.total.groupes + ap.total.surlignages + ap.total.contours + ap.total.traits) > 0;

  return (
    <div ref={ref} className="mep-panneau ta-panneau ac-panneau" role="dialog" aria-label="Annotations complètes">
      <div className="mep-tete">
        <span className="mep-titre">Annotations complètes</span>
        <button type="button" className="icon-btn sm" onClick={onFermer} title="Fermer (Échap)" aria-label="Fermer"><Icon name="x" size={14} /></button>
      </div>
      <div className="ta-volets" role="tablist">
        {[['importer', 'Importer'], ['exporter', 'Exporter'], ['imports', `Imports${imports.length ? ` (${imports.length})` : ''}`]].map(([id, lbl]) => (
          <button key={id} type="button" role="tab" aria-selected={volet === id} className={'ta-volet' + (volet === id ? ' actif' : '')}
            onClick={() => { setVolet(id); setMessage(null); }}>{lbl}</button>
        ))}
      </div>

      {volet === 'importer' && (
        <div className="ta-corps">
          <p className="ta-aide">Un fichier « medrevise-annotations » (boîtes, groupes, flèches, surlignages, contours). Elles deviennent des annotations ordinaires : déplaçables, modifiables, supprimables. Tout l’import s’annule d’un coup.</p>
          <textarea className="ta-colle" value={colle} onChange={(e) => { setColle(e.target.value); setAnalyse(null); }} placeholder={'{ "format": "medrevise-annotations", "version": 1, … }'} rows={5} spellCheck={false} />
          <div className="ta-actions">
            <button type="button" className="btn sm" disabled={!colle.trim() || enCours} onClick={() => analyser(colle)}><Icon name="search" size={13} /> Aperçu</button>
            <button type="button" className="btn sm" disabled={enCours} onClick={() => fichierRef.current && fichierRef.current.click()}><Icon name="upload" size={13} /> Choisir un fichier…</button>
            <input ref={fichierRef} type="file" accept="application/json,.json,text/plain" style={{ display: 'none' }}
              onChange={(e) => { const f = e.target.files && e.target.files[0]; e.target.value = ''; lireFichier(f); }} />
          </div>
          {enCours && <p className="ta-aide">Lecture des pages…</p>}
          {analyse && analyse.erreur && <div className="ta-message erreur" role="status">{analyse.erreur}</div>}
          {ap && (
            <div className="ac-apercu">
              <div className="ac-total">{resumeTotal(ap.total)}{decalage ? ` · décalage de pages ${decalage > 0 ? '+' : ''}${decalage}` : ''}</div>
              {ap.parPage.length > 0 && (
                <table className="ac-table">
                  <thead><tr><th>Page</th><th title="Boîtes">Boîtes</th><th title="Groupes">Grp</th><th title="Flèches">Flèches</th><th title="Surlignages">Surl.</th><th title="Contours et traits">Cont.</th></tr></thead>
                  <tbody>
                    {ap.parPage.map((p) => (
                      <tr key={p.page}><td>{p.page}</td><td>{p.boites || ''}</td><td>{p.groupes || ''}</td><td>{p.fleches || ''}</td><td>{p.surlignages || ''}</td><td>{(p.contours + p.traits) || ''}</td></tr>
                    ))}
                  </tbody>
                </table>
              )}
              {empreintesKo.length > 0 && (
                <div className="ac-avert fort">
                  Le texte {empreintesKo.length > 1 ? `de ${empreintesKo.length} pages` : `de la page ${empreintesKo[0].page + decalage}`} ne correspond pas à l’empreinte du fichier
                  {empreintesKo.length > 1 ? ` (pages ${empreintesKo.map((e) => e.page).join(', ')} du fichier)` : ''}.
                  {analyse.propose ? (
                    <div className="ac-propose">
                      Décalage trouvé : la page {analyse.doc.pages[0] ? analyse.doc.pages[0].page : '?'} du fichier = la page {(analyse.doc.pages[0] ? analyse.doc.pages[0].page : 0) + analyse.propose.decalage} du document
                      ({Math.round(analyse.propose.score * 100)} % des mots retrouvés).
                      <div className="ta-actions">
                        <button type="button" className="btn primary sm" disabled={enCours} onClick={() => analyser(colle, analyse.propose.decalage)}>Appliquer ce décalage</button>
                      </div>
                    </div>
                  ) : <div className="ac-propose">Aucun décalage de pages ne fait correspondre le texte.</div>}
                </div>
              )}
              {ap.avertissements.length > 0 && (
                <ul className="ac-avert">{ap.avertissements.map((t, i) => <li key={i}>{t}</li>)}</ul>
              )}
              <div className="ta-actions">
                <button type="button" className={'btn sm' + (empreintesKo.length ? '' : ' primary')} disabled={!pret || enCours} onClick={importer}>
                  <Icon name="check" size={13} /> {empreintesKo.length ? 'Importer quand même' : 'Importer'}
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {volet === 'exporter' && (
        <div className="ta-corps">
          <div className="mep-prereglages ta-portee" role="group" aria-label="Pages">
            {[['tout', `Toutes les pages (${nbPages})`], ['plage', 'Une plage']].map(([id, lbl]) => (
              <button key={id} type="button" className={'mep-pre' + (portee === id ? ' actif' : '')} aria-pressed={portee === id}
                onClick={() => { setPortee(id); setMessage(null); }}>{lbl}</button>
            ))}
          </div>
          {portee === 'plage' && (
            <div className="ac-plage">
              Pages <input type="number" min={1} max={nbPages} value={de} onChange={(e) => setDe(parseInt(e.target.value, 10) || 1)} aria-label="Première page" />
              à <input type="number" min={1} max={nbPages} value={a} onChange={(e) => setA(parseInt(e.target.value, 10) || 1)} aria-label="Dernière page" />
            </div>
          )}
          <p className="ta-aide">Boîtes, groupes, flèches, surlignages, contours et traits, avec l’empreinte de chaque page. Réimporté, le fichier redonne le même rendu.</p>
          <div className="ta-actions">
            <button type="button" className="btn primary sm" disabled={enCours} onClick={() => exporter('fichier')}><Icon name="upload" size={13} /> Exporter le JSON</button>
            <button type="button" className="btn sm" disabled={enCours} onClick={() => exporter('copier')}><Icon name="copy" size={13} /> Copier le JSON</button>
          </div>
        </div>
      )}

      {volet === 'imports' && (
        <div className="ta-corps">
          {!imports.length && <p className="ta-aide">Aucun import sur ce document.</p>}
          {imports.map((im) => (
            <div key={im.importId} className="ac-import">
              <span>Import du {dateCourte(im.date)} · {im.n} annotation{im.n > 1 ? 's' : ''}</span>
              {aRetirer === im.importId ? (
                <span className="ta-actions">
                  <button type="button" className="btn sm danger" onClick={async () => { setARetirer(null); setMessage(await onRetirer(im.importId)); }}>Retirer ({im.n})</button>
                  <button type="button" className="btn sm" onClick={() => setARetirer(null)}>Garder</button>
                </span>
              ) : (
                <button type="button" className="btn sm" onClick={() => setARetirer(im.importId)}><Icon name="trash" size={13} /> Retirer cet import</button>
              )}
            </div>
          ))}
          {imports.length > 0 && <p className="ta-aide">Ne retire que les annotations de cet import (celles faites à la main restent). Annulable.</p>}
        </div>
      )}

      {message && (
        <div className={'ta-message' + (message.ok ? ' ok' : ' erreur')} role="status">
          {message.texte}
          {message.details && <div className="ta-details">{message.details}</div>}
        </div>
      )}
    </div>
  );
}
