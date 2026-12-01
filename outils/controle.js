#!/usr/bin/env node
/* Contrôle de la mise à jour automatique de Concret.
   node outils/controle.js a-faire [AAAA-MM-JJ]
       Liste les indicateurs du calendrier à vérifier aujourd'hui.
   node outils/controle.js verifier [AAAA-MM-JJ] [--compte-rendu fichier.md] [--quotidienne]
       --quotidienne (tâche quotidienne de midi) : refuse la publication tant qu'un indicateur dû n'a pas été vérifié
       aujourd'hui (fait, ou introuvable à la source et noté comme tel : tentative + 1, revu demain).
       Valide data.json, recalcule toutes les notes (commun/notes.js), les compare à la dernière publication,
       vérifie les récits (outils/recits.js), contrôle le calendrier, met à jour donnees/notes.json,
       donnees/a_valider.json et l'index du moteur de recherche (donnees/recherche.json, par outils/recherche.js), écrit le journal du mois (journal/AAAA-MM.md) et imprime la notification.
       Code de sortie 1 si data.json ne doit pas être publié. */
var fs = require('fs'), path = require('path'), cp = require('child_process');
var ROOT = path.join(__dirname, '..');
var rd = function (f) { return JSON.parse(fs.readFileSync(path.join(ROOT, f), 'utf8')); };
var wr = function (f, o) { fs.writeFileSync(path.join(ROOT, f), JSON.stringify(o, null, 1) + '\n'); };
var NOTES = require('../commun/notes.js'), RECITS = require('./recits.js');

var args = process.argv.slice(2), cmd = args[0];
var today = (args[1] && /^\d{4}-\d{2}-\d{2}$/.test(args[1])) ? args[1] : new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Paris' });
var quotidienne = args.indexOf('--quotidienne') > 0;
var crIdx = args.indexOf('--compte-rendu'), compteRendu = crIdx > 0 ? fs.readFileSync(args[crIdx + 1], 'utf8').trim() : '';
var MOIS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
var dateFr = function (iso) { var p = iso.split('-'); return (+p[2] === 1 ? '1er' : +p[2]) + ' ' + MOIS[+p[1] - 1] + ' ' + p[0]; };
var nf = function (v) { return v == null ? 'non noté' : String(Math.round(v * 10) / 10).replace('.', ','); };

var cal = rd('donnees/calendrier.json');

if (cmd === 'a-faire') {
  var due = cal.indicateurs.filter(function (i) { return i.prochaine_verification && i.prochaine_verification <= today; });
  console.log(due.length + ' indicateur(s) à vérifier le ' + dateFr(today) + ' :');
  due.forEach(function (i) {
    console.log('- ' + i.id + ' [' + i.statut + (i.tentatives ? ', tentative ' + (i.tentatives + 1) : '') + '] ' + i.libelle + '\n    source : ' + i.source + (i.url ? '\n    url : ' + i.url : '') + '\n    cible : ' + i.cible + '\n    dernière donnée : ' + (i.derniere_donnee || 'aucune') + (i.publication_attendue ? ' · publication attendue : ' + i.publication_attendue : '') + (i.note ? '\n    note : ' + i.note : '') + (i.textes_lies.length ? '\n    textes liés : ' + i.textes_lies.join(', ') : ''));
  });
  process.exit(0);
}
if (cmd !== 'verifier') { console.error('Usage : node outils/controle.js a-faire|verifier [AAAA-MM-JJ] [--compte-rendu fichier.md]'); process.exit(2); }

// ===== 1. Validation de data.json =====
// Questions du jour calculées à partir des séries (outils/quiz_auto.py) : refaites avant la validation, pour suivre chaque nouveau
// chiffre ; la question d'aujourd'hui ne change pas.
var qa = cp.spawnSync('python3', [path.join(__dirname, 'quiz_auto.py'), '--ecrire'], { cwd: ROOT, encoding: 'utf8', timeout: 60000 });
var qaErr = qa.status !== 0 ? ((qa.stderr || qa.error && qa.error.message || 'erreur').trim().split('\n').pop()) : null;
var bloquant = [], alertes = [];
var d;
try { d = rd('data.json'); } catch (e) { console.log('Concret ✗ ' + dateFr(today) + ' : data.json illisible (' + e.message + '), rien publié.'); process.exit(1); }
var err = function (m) { bloquant.push(m); };
if (qaErr) alertes.push('questions du jour calculées non refaites (' + qaErr + ') : relancer python3 outils/quiz_auto.py --ecrire');
if (!d.updated || !d.updated_iso || isNaN(Date.parse(d.updated_iso))) err('updated / updated_iso absents ou invalides');
var DATASETS = ['sondages_t1', 'sondages_t2', 'polymarket', 'polymarket_hist', 'polymarket_t1', 'polymarket_t1_hist', 'wikipedia_vues', 'wikipedia_info', 'evenements', 'agenda_barometre', 'pouls', 'finances_mois', 'actu_finances', 'agenda_finances', 'education_mois', 'actu_education', 'agenda_education'];
DATASETS.forEach(function (k) { if (!Array.isArray((d.datasets || {})[k])) err('jeu de données manquant : ' + k); });
// Lectures Wikipédia du Baromètre (outils/wikipedia.py) : des nombres entiers plausibles, datés du dernier jour des 28 jours comptés.
((d.datasets || {}).wikipedia_vues || []).forEach(function (r) { var v = Number(r.vues); if (!(v >= 0 && v < 2e7) || Math.round(v) !== v || !/^\d{4}-\d{2}-\d{2}$/.test(r.jusqu_au || '')) err('wikipedia_vues ' + r.candidat + ' ' + r.jusqu_au + ' : chiffre ou date invalide (' + r.vues + ')'); });
Object.keys(d.datasets || {}).forEach(function (k) {
  (d.datasets[k] || []).forEach(function (r, i) { Object.keys(r).forEach(function (f) { if (typeof r[f] !== 'string') err(k + '[' + i + '].' + f + ' n\'est pas une chaîne'); }); });
});
var S = d.series || {};
if (!S.finances || !S.education) err('series.finances ou series.education manquant');
function serie(nom, arr, lo, hi) {
  if (!Array.isArray(arr)) return err(nom + ' manquant');
  arr.forEach(function (v, i) { if (v == null) return; if (typeof v !== 'number' || !isFinite(v)) err(nom + '[' + i + '] n\'est pas un nombre'); else if (v < lo || v > hi) err(nom + '[' + i + '] = ' + v + ' hors de [' + lo + ', ' + hi + ']'); });
}
if (S.finances) {
  var F = S.finances, R = { dette: [0, 250], deficit: [-25, 10], dep: [20, 80], po: [10, 60] };
  Object.keys(R).forEach(function (k) { ['fr', 'eu', 'de', 'us'].forEach(function (w) { serie('finances.D.' + k + '.' + w, (F.D[k] || {})[w], R[k][0], R[k][1]); }); });
  ['fr', 'eu', 'de', 'us'].forEach(function (w) { serie('finances.PIB.' + w, F.PIB[w], 5000, 200000); });
  ['uFr', 'uEu'].forEach(function (w) { serie('finances.X94.' + w, F.X94[w], 0, 40); });
  ['xFr', 'xEu', 'mFr', 'mEu'].forEach(function (w) { serie('finances.X95.' + w, F.X95[w], 5, 120); });
  ['iFr', 'iEu'].forEach(function (w) { serie('finances.X95.' + w, F.X95[w], 0, 15); });
  // Règle unique : la notation compare à la moyenne de l'UE ; ses séries doivent exister (la zone euro n'est qu'un repère).
  ['dette', 'deficit', 'dep', 'po'].forEach(function (k) { if (!(F.D[k] || {}).eu || F.D[k].eu.length !== F.D[k].fr.length) err('finances.D.' + k + '.eu manquant ou de longueur différente de fr'); });
  [['PIB', 'eu'], ['X94', 'uEu'], ['X95', 'xEu'], ['X95', 'mEu'], ['X95', 'iEu']].forEach(function (p) { if (!(F[p[0]] || {})[p[1]]) err('finances.' + p[0] + '.' + p[1] + ' manquant (moyenne de l\'UE)'); });
  var ret = F.retraites || {};
  ['fr', 'eu', 'de', 'us'].forEach(function (w) { serie('finances.retraites.' + w, ret[w], 0, 25); if ((ret[w] || []).length !== (ret.annees || []).length) err('finances.retraites.' + w + ' : longueur différente de annees'); });
}
if (S.education && S.education.PI) ['m', 'r', 's'].forEach(function (k) {
  // PISA : comparé à la moyenne de l'UE calculée par outils/ue_calc.py (la moyenne de l'OCDE ne sert que si elle manque).
  var c = S.education.PI[k];
  if (!c.ue_calc_ev || c.ue_calc_ev.length !== c.y.length || !c.ue_calc_note) err('education.PI.' + k + ' : moyenne de l\'UE calculée absente (relancer python3 outils/ue_calc.py --ecrire)');
});
if (S.education) {
  var E = S.education;
  ['el', 'ne', 'te', 'yu'].forEach(function (k) { ['fr', 'eu', 'de'].forEach(function (w) { serie('education.S.' + k + '.' + w, E.S[k][w], 0, 80); }); });
  ['m', 'r', 's'].forEach(function (k) { ['fr', 'oe'].forEach(function (w) { serie('education.PI.' + k + '.' + w, E.PI[k][w], 300, 650); if (E.PI[k][w].length !== E.PI[k].y.length) err('education.PI.' + k + '.' + w + ' : longueur différente de y'); }); });
  serie('education.SP.fr', E.SP.fr, 2, 10);
}
['finances', 'education', 'defense', 'vie'].forEach(function (pg) {
  var P = (S[pg] || {}).P || {};
  Object.keys(P).forEach(function (k) { var p = P[k]; if (typeof p.v !== 'number' || !isFinite(p.v)) err(pg + '.P.' + k + ' : valeur invalide'); if (!p.source) err(pg + '.P.' + k + ' : source manquante'); if (!p.url) err(pg + '.P.' + k + ' : lien vers la source manquant (un chiffre non vérifiable ne se publie pas)'); if (/à confirmer|sans source/i.test(p.source + ' ' + (p.note || ''))) err(pg + '.P.' + k + ' : valeur non confirmée, elle ne se publie pas'); });
  var T = (d.textes || {})[pg] || {};
  Object.keys(T).forEach(function (k) { if (!T[k].html || typeof T[k].html !== 'string') err('textes.' + pg + '.' + k + ' vide'); });
});
// Règle de CLAUDE.md : une donnée non comptée s'explique en clair, sans jargon.
(function () { var JARGON = /\b(n\.d\.|n\.c\.)|rupture de série|\brupture\b|non comparable/i, vus = [];
  ['finances', 'education', 'defense', 'vie', 'accueil'].forEach(function (pg) {
    Object.keys((d.textes || {})[pg] || {}).forEach(function (k) { if (JARGON.test(d.textes[pg][k].html)) vus.push('textes.' + pg + '.' + k); });
    ['FACTS', 'QUIZ'].forEach(function (k) { if (JARGON.test(JSON.stringify((S[pg] || {})[k] || []))) vus.push(pg + '.' + k); });
  });
  vus.forEach(function (v) { alertes.push('jargon à remplacer par une phrase claire dans ' + v + ' (règle de CLAUDE.md)'); });
})();
// Question du jour : le lien « Vérifier » (QUIZ[i].v) mène à une courbe ou un bloc qui existe sur la page.
(function () {
  ['finances', 'education', 'sante', 'securite', 'defense', 'vie', 'demographie'].forEach(function (pg) {
    var ser = S[pg] || {}, cles = Object.keys(ser.C || {}).concat(Object.keys(ser.AFF || {}));
    (ser.QUIZ || []).forEach(function (q, i) {
      if (!q.v) return;
      var html = fs.readFileSync(path.join(ROOT, q.p || pg, 'index.html'), 'utf8');  // q.p : question venue d'une autre page (La vie politique)
      var ok = html.indexOf('id="' + q.v + '"') >= 0 || html.indexOf('\'' + q.v + '\'') >= 0 || cles.some(function (k) { return q.v === 'ch-' + k || q.v === 'ch-a-' + k || q.v.indexOf('ch-' + k + '-') === 0; });
      if (!ok) err(pg + '.QUIZ[' + i + '] : lien « Vérifier » vers « ' + q.v + ' », absent de la page');
    });
  });
})();
// Audit des questions du jour, à chaque passage (les 31 jours à venir de chaque page) : quatre réponses différentes, une bonne
// réponse, aucune question reposée (même texte, ou même question pour une autre année avec la même réponse), pas de forme
// de question identique deux jours de suite, des réponses chiffrées vraisemblables (aucune impossible), un texte propre.
(function () {
  var jour0 = Math.round((Date.UTC(+today.slice(0, 4), +today.slice(5, 7) - 1, +today.slice(8, 10)) - Date.UTC(2026, 0, 1)) / 864e5);
  var num = function (t) { var m = /^(−|-)?\s*([\d\s\u202f\u00a0]+(?:,\d+)?)\s*(%)?$/.exec(String(t).trim()); return m ? { v: (m[1] ? -1 : 1) * parseFloat(m[2].replace(/[\s\u202f\u00a0]/g, '').replace(',', '.')), pc: !!m[3] } : null; };
  var forme = function (q) { var t = q.q; return /quel était le chiffre/.test(t) ? 'chiffre' : /quel pays de l'UE avait le chiffre le plus élevé/.test(t) ? 'haut' : /le plus bas en/.test(t) && /quel pays/.test(t) ? 'bas' : /combien de pays/.test(t) ? 'dessus' : /le plus proche/.test(t) ? 'proche' : /quatre pays/.test(t) ? 'duel' : /comment le chiffre/.test(t) ? 'evol' : /en quelle année/.test(t) ? 'annee' : 'autre'; };
  ['finances', 'education', 'sante', 'securite', 'defense', 'vie', 'demographie'].forEach(function (pg) {
    var Q = (S[pg] || {}).QUIZ || [], n = Q.length; if (!n) return;
    var vu = {}, prec = null;
    for (var k = 0; k < n; k++) {
      var q = Q[(jour0 + k) % n], ou = pg + ', question du ' + (k ? 'jour J+' + k : 'jour') + ' : « ' + String(q.q).slice(0, 70) + '… »';
      if (!q.o || q.o.length !== 4) err(ou + ' : ' + (q.o ? q.o.length : 0) + ' réponses au lieu de 4');
      else if (new Set(q.o).size !== 4) err(ou + ' : deux réponses identiques');
      if (!(q.a >= 0 && q.a < (q.o || []).length)) err(ou + ' : bonne réponse absente');
      if (/None|NaN|undefined|null|\(\s*\(|,\s*,|\)\s*\(/.test(q.q + ' ' + (q.o || []).join(' '))) err(ou + ' : texte mal formé');
      if (/\b([A-Za-zÀ-ÿ'][A-Za-zÀ-ÿ' ]{5,}), \1\b/i.test(q.q)) err(ou + ' : mots répétés (« ' + /\b([A-Za-zÀ-ÿ'][A-Za-zÀ-ÿ' ]{5,}), \1\b/i.exec(q.q)[1] + ' »)');
      if (String(q.q).length > 200) alertes.push(ou + ' : question longue (' + String(q.q).length + ' signes), à raccourcir');
      var cle = String(q.q).replace(/\b(19|20)\d\d\b/g, '#') + '|' + (q.o || [])[q.a];
      if (vu[q.q]) err(ou + ' : même question que le jour J+' + vu[q.q]);
      else if (vu[cle] !== undefined && forme(q) !== 'annee') err(ou + ' : même question, même réponse que le jour J+' + vu[cle] + ' (seule l\'année change)');
      vu[q.q] = vu[q.q] || String(k); vu[cle] = vu[cle] !== undefined ? vu[cle] : String(k);
      var f = forme(q); if (prec && f !== 'autre' && f === prec) alertes.push(ou + ' : même forme de question que la veille (' + f + ')');
      prec = f;
      var nums = (q.o || []).map(num);
      if (nums.every(Boolean) && f === 'chiffre') {
        var bon = nums[q.a].v;
        nums.forEach(function (x, j) {
          if (x.pc && (x.v < 0 || x.v > 100)) err(ou + ' : réponse impossible (' + q.o[j] + ')');
          if (bon > 0 && (x.v < 0.4 * bon || x.v > 1.6 * bon)) err(ou + ' : réponse invraisemblable (' + q.o[j] + ' pour ' + q.o[q.a] + ')');
          if (/de 0 à 1/.test(q.q) && x.v > 1) err(ou + ' : réponse impossible (' + q.o[j] + ', indice de 0 à 1)');
        });
      }
    }
  });
})();
// Sondages (loi du 19 juillet 1977) : chaque sondage publié a sa notice lue à la Commission des sondages
// (datasets.sondages_notices, écrit par outils/sondages.py), avec commanditaire et marge d'erreur ; en attendant la notice,
// ces mentions peuvent venir du rapport complet de l'institut (statut « rapport », datasets.sondages_rapports).
(function () {
  var DS = d.datasets || {}, N = DS.sondages_notices || [], cle = function (dt, i) { return dt + '|' + String(i).replace(/ Interactive$/, ''); }, a = {};
  // Une notice de la Commission des sondages ne vaut que pour un sondage.
  var vuN = {}; N.forEach(function (n) { if (!n.notice) return; if (vuN[n.notice]) err('sondages_notices : la notice n° ' + n.notice + ' est donnée à deux sondages (' + vuN[n.notice] + ' et ' + n.date + ' ' + n.institut + ') ; une seule est la bonne'); vuN[n.notice] = n.date + ' ' + n.institut; });
  N.forEach(function (n) { a[cle(n.date, n.institut)] = n; if (!n.commanditaire || (!n.marge && n.statut !== 'reprise') || !n.url) err('sondages_notices ' + n.date + ' ' + n.institut + ' : commanditaire, marge d\'erreur ou lien ' + (n.statut === 'rapport' ? 'du rapport' : 'de la notice') + ' manquant');
    // Sondage publié avec les mentions de son rapport, en attendant la notice : signalé si elle tarde plus de 15 jours.
    if (n.statut === 'reprise' && (Date.parse(today) - Date.parse(n.date)) / 864e5 > 3) alertes.push('sondage ' + n.date + ' ' + n.institut + ' : toujours repris de Wikipédia ; chercher le rapport de l\'institut ou la notice et remplacer'); if (n.statut === 'rapport' && (Date.parse(today) - Date.parse(n.date)) / 864e5 > 15) alertes.push('sondage ' + n.date + ' ' + n.institut + ' : notice toujours pas en ligne à la Commission des sondages, plus de 15 jours après (mentions lues dans le rapport de l\'institut)'); });
  // Agenda : un rendez-vous dont la date est passée quitte l'agenda ; son résultat, s'il est publié, va dans l'actualité de la page.
  Object.keys(DS).filter(function (k) { return /^agenda_/.test(k); }).forEach(function (k) {
    (DS[k] || []).forEach(function (r) {
      if (!r.date || (r.quand && !/\d/.test(r.quand))) return; // rendez-vous au mois près : on attend la fin du mois
      if (r.date < today) alertes.push(k + ' : le rendez-vous du ' + r.date + ' (« ' + String(r.evenement || '').slice(0, 70) + ' ») est passé ; chercher son résultat, l\'ajouter à l\'actualité de la page avec sa source, et retirer le rendez-vous.');
    });
  });
  var sans = {};
  (DS.sondages_t1 || []).concat(DS.sondages_t2 || []).forEach(function (r) { if (!a[cle(r.date, r.institut)]) sans[r.date + ' ' + r.institut] = 1; });
  Object.keys(sans).forEach(function (k) { err('sondage ' + k + ' sans notice lue : lancer python3 outils/sondages.py --ecrire (un sondage ne se publie pas sans les mentions de sa notice)'); });
  // Détail des hypothèses (sondages_t1_hyp, pour l'écart avec le même institut à hypothèses égales) : chaque hypothèse fait
  // 100 % à l'arrondi près, appartient à un sondage publié, et ses candidats y sont tous testés.
  var hy = {}, pub = {}; (DS.sondages_t1 || []).forEach(function (r) { pub[r.date + '|' + r.institut + '|' + r.candidat] = 1; });
  (DS.sondages_t1_hyp || []).forEach(function (h) { var k = h.date + ' ' + h.institut + ' « ' + h.libelle + ' »'; hy[k] = (hy[k] || 0) + (+h.score || 0); if (!pub[h.date + '|' + h.institut + '|' + h.candidat]) err('sondages_t1_hyp : ' + h.candidat + ' (' + k + ') absent de sondages_t1'); });
  Object.keys(hy).forEach(function (k) { if (Math.abs(hy[k] - 100) > 1.01) err('sondages_t1_hyp : l\'hypothèse ' + k + ' fait ' + hy[k] + ' %, pas 100'); });
  // Silence électoral : aucun nouveau sondage la veille et le jour de chaque tour (dates lues dans l'agenda du baromètre).
  var tours = (DS.agenda_barometre || []).filter(function (x) { return /tour de l.élection présidentielle/i.test(x.evenement); }).map(function (x) { return x.date; });
  var veille = function (iso) { var t = new Date(iso + 'T12:00:00Z'); t.setUTCDate(t.getUTCDate() - 1); return t.toISOString().slice(0, 10); };
  if (tours.some(function (t) { return today === t || today === veille(t); })) {
    try {
      var prev = JSON.parse(cp.execSync('git show HEAD:data.json', { cwd: ROOT, encoding: 'utf8', maxBuffer: 1 << 26, stdio: ['ignore', 'pipe', 'ignore'] })).datasets || {};
      ['sondages_t1', 'sondages_t2', 'sondages_notices', 'sondages_rapports'].forEach(function (k) { if (JSON.stringify(prev[k] || []) !== JSON.stringify(DS[k] || [])) err('silence électoral : ' + k + ' a changé ; aucun sondage ne se publie la veille ni le jour du vote (loi du 19 juillet 1977). Remettre la version publiée.'); });
    } catch (e) { alertes.push('silence électoral : comparaison avec la version publiée impossible (' + e.message.split('\n')[0] + ')'); }
  }
})();
// La vie politique (outils/parlement.py) : votes, lois, agenda et frise, chacun avec sa source ; jamais de saisie à la main.
if (S.politique) {
  var PO = S.politique, jo = /^\d{4}-\d{2}-\d{2}$/;
  ['GROUPES', 'VOTES', 'LOIS', 'AGENDA', 'FRISE'].forEach(function (k) { if (!Array.isArray(PO[k])) err('politique.' + k + ' manquant (relancer python3 outils/parlement.py --ecrire)'); });
  (PO.VOTES || []).forEach(function (v) {
    if (!jo.test(v.d) || v.d > today) err('politique.VOTES scrutin ' + v.n + ' : date invalide ' + v.d);
    if (['adopté', 'rejeté'].indexOf(v.s) < 0) err('politique.VOTES scrutin ' + v.n + ' : sort inconnu « ' + v.s + ' »');
    if (!v.g || Object.keys(v.g).length < 5) err('politique.VOTES scrutin ' + v.n + ' : position des groupes absente');
    if (v.p + v.c + v.a > 577) err('politique.VOTES scrutin ' + v.n + ' : plus de 577 voix');
  });
  (PO.LOIS || []).forEach(function (l) { if (!/^\d{4}-\d+$/.test(l.code || '') || !jo.test(l.d) || l.d > today) err('politique.LOIS : loi mal formée ' + JSON.stringify(l).slice(0, 80)); });
  (PO.FRISE || []).forEach(function (e) { if (!jo.test(e.d) || !e.src || !/^https:\/\//.test(e.url || '')) err('politique.FRISE ' + e.d + ' « ' + e.t + ' » : date, source ou lien manquant'); });
  if (PO.maj && (Date.parse(today) - Date.parse(PO.maj)) / 864e5 > 3) alertes.push('La vie politique : données de l\'Assemblée lues le ' + PO.maj + ', plus de trois jours : relancer python3 outils/parlement.py --ecrire');
  (PO.GRANDES || []).forEach(function (l) { if (!/^\d{4}-\d+$/.test(l.code || '') || !jo.test(l.d) || ['sol', '493', 'cc', 'budget'].indexOf(l.motif) < 0) err('politique.GRANDES : loi mal formée ' + JSON.stringify(l).slice(0, 80)); });
}
// Pays à ajouter (outils/pays.py) : le fichier existe, l'index le décrit, et il a moins de 45 jours.
(function () {
  try {
    var pj = JSON.parse(fs.readFileSync(path.join(ROOT, 'donnees', 'pays.json'), 'utf8')), pi = JSON.parse(fs.readFileSync(path.join(ROOT, 'donnees', 'pays_index.json'), 'utf8'));
    if (Object.keys(pj.series).sort().join() !== pi.cles.join()) err('donnees/pays_index.json ne décrit pas donnees/pays.json (relancer python3 outils/pays.py --ecrire)');
    if ((Date.now() - Date.parse(pj.maj)) / 864e5 > 45) alertes.push('pays à ajouter : chiffres relus il y a plus de 45 jours (relancer python3 outils/pays.py --ecrire)');
  } catch (e) { err('donnees/pays.json illisible (relancer python3 outils/pays.py --ecrire)'); }
})();
// Comparaison du Baromètre avec 2017 et 2022 (outils/historique.py → donnees/sondages_passes.json) : deux campagnes, chacune
// avec ses sondages (date, institut, scores plausibles), son résultat officiel et sa source.
(function () {
  try {
    var H = JSON.parse(fs.readFileSync(path.join(ROOT, 'donnees', 'sondages_passes.json'), 'utf8')), jo = /^\d{4}-\d{2}-\d{2}$/;
    if (!H.campagnes || [2012, 2017, 2022].some(function (a) { return !H.campagnes.some(function (c) { return c.annee === a; }); })) err('donnees/sondages_passes.json : il faut les campagnes 2012, 2017 et 2022 (relancer python3 outils/historique.py --ecrire)');
    (H.campagnes || []).forEach(function (c) {
      if (!c.source || !c.source.url || !c.resultats_source || !c.resultats_source.url) err('donnees/sondages_passes.json ' + c.annee + ' : source manquante');
      if (!c.sondages || c.sondages.length < 50) err('donnees/sondages_passes.json ' + c.annee + ' : moins de 50 sondages');
      (c.sondages || []).forEach(function (p) {
        if (!jo.test(p.fin) || p.fin >= c.premier_tour) err('donnees/sondages_passes.json ' + c.annee + ' : date de sondage invalide (' + p.fin + ')');
        Object.keys(p.scores || {}).forEach(function (k) { var v = p.scores[k]; if (!(v >= 0 && v <= 60)) err('donnees/sondages_passes.json ' + c.annee + ' : score hors plage (' + k + ' ' + v + ', ' + p.fin + ')'); });
      });
      if (!c.resultats || !(c.resultats['Le Pen'] > 0)) err('donnees/sondages_passes.json ' + c.annee + ' : résultats officiels manquants');
      if (c.second_tour && (!c.duels || c.duels.filter(function (p) { return p.adversaire === 'Macron'; }).length < 50)) err('donnees/sondages_passes.json ' + c.annee + ' : moins de 50 duels Le Pen–Macron au second tour');
      (c.duels || []).forEach(function (p) { if (!jo.test(p.fin) || p.fin >= c.second_tour || !(p.score > 0 && p.score < 100)) err('donnees/sondages_passes.json ' + c.annee + ' : duel invalide (' + p.fin + ', ' + p.adversaire + ')'); });
      if (c.second_tour && (!c.resultats_t2 || !(c.resultats_t2['Le Pen'] > 0) || !c.resultats_t2_source)) err('donnees/sondages_passes.json ' + c.annee + ' : résultat officiel du second tour manquant');
    });
  } catch (e) { err('donnees/sondages_passes.json illisible (relancer python3 outils/historique.py --ecrire)'); }
})();
// Jeu « Votre quinquennat » (outils/budget_jeu.py → donnees/budget_jeu.json) : deux cartes du même levier ne passent jamais
// comme deux questions séparées ; elles partagent une question à plusieurs réponses (même contrôle que budget_jeu.py).
(function () {
  var f = path.join(ROOT, 'donnees', 'budget_jeu.json'); if (!fs.existsSync(f)) return;
  try {
    var BJ = JSON.parse(fs.readFileSync(f, 'utf8')), Q = {}, par = {};
    (BJ.questions || []).forEach(function (q) { Q[q.k] = q; });
    (BJ.cartes || []).forEach(function (c) { if (!c.sujet) err('budget_jeu.json : carte ' + c.id + ' sans levier (relancer python3 outils/budget_jeu.py --ecrire)'); (par[c.sujet] = par[c.sujet] || []).push(c); });
    Object.keys(par).forEach(function (s) {
      var L = par[s]; if (L.length < 2) return;
      var q = Q[s], ids = L.map(function (c) { return c.id; }).sort().join(',');
      if (!q || L.some(function (c) { return c.q !== s; })) return err('budget_jeu.json : ' + L.length + ' cartes du levier « ' + s + ' » sans question commune (' + ids + ')');
      var dans = {}; q.o.forEach(function (o) { o.ids.forEach(function (i) { dans[i] = 1; }); });
      if (Object.keys(dans).sort().join(',') !== ids) err('budget_jeu.json : question « ' + s + ' » : ses réponses ne couvrent pas exactement ses cartes (' + ids + ')');
    });
  } catch (e) { err('donnees/budget_jeu.json illisible'); }
})();
// Votez les lois (outils/parlement.py → donnees/votes.json) : chaque vote a sa date, son numéro, son résultat et la position
// d'au moins un groupe ; chaque position et chaque décompte sont lisibles ; relu depuis moins de trois jours.
(function () {
  try {
    var VZ = JSON.parse(fs.readFileSync(path.join(ROOT, 'donnees', 'votes.json'), 'utf8')), jo = /^\d{4}-\d{2}-\d{2}$/, POS = ['pour', 'contre', 'abstention', 'nv'];
    if (!VZ.VOTES || VZ.VOTES.length < 50) err('donnees/votes.json : moins de 50 votes (relancer python3 outils/parlement.py --ecrire)');
    if (!VZ.P || !VZ.P.votes || !/^https:\/\//.test(VZ.P.votes.url || '')) err('donnees/votes.json : source manquante');
    (VZ.VOTES || []).forEach(function (v) {
      var g = Object.keys(v.g || {});
      if (!jo.test(v.d) || !(v.n > 0) || ['adopté', 'rejeté'].indexOf(v.s) < 0 || !g.length || !v.t) return err('donnees/votes.json : vote mal formé ' + JSON.stringify(v).slice(0, 80));
      g.forEach(function (c) { var x = v.g[c]; if (POS.indexOf(x[0]) < 0 || x.length !== 5 || x.slice(1).some(function (n) { return !(n >= 0 && n <= 600); })) err('donnees/votes.json : scrutin ' + v.n + ', position du groupe ' + c + ' illisible'); });
      if (v.p + v.c + v.a > 577) err('donnees/votes.json : scrutin ' + v.n + ', plus de voix que de députés');
    });
    if (VZ.maj && (Date.parse(today) - Date.parse(VZ.maj)) / 864e5 > 3) alertes.push('Votez les lois : votes de l\'Assemblée lus le ' + VZ.maj + ', plus de trois jours : relancer python3 outils/parlement.py --ecrire');
    // Explications des textes (donnees/votez_explications.json) : un vote connu, une ou deux phrases sans but ni jugement, une source officielle lue.
    var VX = JSON.parse(fs.readFileSync(path.join(ROOT, 'donnees', 'votez_explications.json'), 'utf8')).explications || {}, nums = {};
    (VZ.VOTES || []).forEach(function (v) { nums[v.n] = 1; if (v.dos) nums['dos:' + v.dos] = 1; });
    (VZ.AVENIR || []).forEach(function (a) { nums['dos:' + a.dos] = 1; });
    Object.keys(VX).forEach(function (n) {
      var x = VX[n], id = 'votez_explications ' + n;
      // Clé : numéro de scrutin, ou « avenir:<dossier>:texte » / « avenir:<dossier>:partie:<première…> » pour un vote à venir.
      var av = /^avenir:([A-Z0-9]+):(texte|partie:\S+)$/.exec(n);
      if (av ? !nums['dos:' + av[1]] : !nums[n]) err(id + ' : ' + (av ? 'ce dossier' : 'ce scrutin') + ' n\'est pas dans donnees/votes.json');
      if (!x.e || x.e.length > 320) err(id + ' : explication absente ou trop longue (320 signes au plus)');
      if (/\b(afin de|afin que|vis(e|ant) à|dans le but|pour que)\b/i.test([x.e || ''].concat(x.points || []).join(' '))) err(id + ' : l\'explication prête un but au texte (« afin de », « visant à »…) : dire seulement ce qu\'il change');
      if (x.points && (!Array.isArray(x.points) || x.points.length > 3 || x.points.some(function (t) { return typeof t !== 'string' || !t || t.length > 140; }))) err(id + ' : « points » : trois au plus, 140 signes au plus chacun');
      if (!/^https:\/\/(www\.)?(assemblee-nationale\.fr|senat\.fr|legifrance\.gouv\.fr)\//.test(x.url || '') || !x.src || !jo.test(x.lu || '')) err(id + ' : source officielle, lien ou date de lecture manquant');
      if (typeof x.valide !== 'boolean') err(id + ' : « valide » doit être vrai ou faux');
      else {
        // Explication écrite ce jour (publiée, ou retenue faute d'avoir retrouvé ses citations) : son intitulé et son texte dans la notification, pour la relire.
        var vt = (VZ.VOTES || []).filter(function (v) { return String(v.n) === n; })[0], at = av && (VZ.AVENIR || []).filter(function (a) { return n === 'avenir:' + a.cle; })[0];
        var quoi = '(' + n + ') : « ' + String(vt ? vt.t : at ? at.o : '').slice(0, 120) + ' » → ' + x.e;
        if (!x.valide) alertes.push('Votez les lois, explication retenue, pas en ligne ' + quoi);
        else if (x.lu === today) alertes.push('Votez les lois, nouvelle explication en ligne ' + quoi);
      }
    });
  } catch (e) { err('donnees/votes.json illisible (relancer python3 outils/parlement.py --ecrire)'); }
})();
// L'évolution démographique (outils/demographie.py, Eurostat et Insee) : plages plausibles ; page sans note.
if (S.demographie) {
  var PQ = S.demographie, PR = { nes: [0, 40], nes_hue: [0, 40], fec: [0.8, 3], nat: [4, 20], solnat: [-10, 10], solmig: [-20, 40], p65: [5, 40], med: [25, 60], etr: [0, 40] }, PM = { titres: [0, 40], asile: [0, 30], irreg: [0, 30], oqtf: [0, 20], natu: [0, 20], departs: [0, 10] };
  Object.keys(PR).forEach(function (k) { var c = (PQ.C || {})[k]; if (!c) return err('demographie.C.' + k + ' manquant (relancer python3 outils/demographie.py --ecrire)'); ['fr', 'ue', 'de', 'es'].forEach(function (w) { if ((c[w] || []).length !== c.y.length) err('demographie.C.' + k + '.' + w + ' : longueur différente de y'); else serie('demographie.C.' + k + '.' + w, c[w], PR[k][0], PR[k][1]); }); });
  Object.keys(PM).forEach(function (k) { var c = (PQ.M || {})[k]; if (!c) return err('demographie.M.' + k + ' manquant'); ['fr', 'ue', 'de', 'es'].forEach(function (w) { if ((c[w] || []).length !== c.y.length) err('demographie.M.' + k + '.' + w + ' : longueur différente de y'); else serie('demographie.M.' + k + '.' + w, c[w], PM[k][0], PM[k][1]); }); });
  if (!PQ.MOIS || PQ.MOIS.m.length < 12) err('demographie.MOIS : naissances et décès du mois absents (relancer python3 outils/demographie.py --ecrire)'); else { serie('demographie.MOIS.nais', PQ.MOIS.nais, 20000, 90000); serie('demographie.MOIS.deces', PQ.MOIS.deces, 20000, 120000); }
  ['nais', 'deces'].forEach(function (k) { serie('demographie.K.' + k, (PQ.K || {})[k] && PQ.K[k].fr, 300000, 1200000); });
  if (!PQ.PYR || Math.abs(PQ.PYR.fr.H.concat(PQ.PYR.fr.F).reduce(function (a, b) { return a + b; }, 0) - 100) > 0.5) err('demographie.PYR : la pyramide des âges ne fait pas 100 %');
  if (!(PQ.P || {}).irreguliers || !PQ.P.irreguliers.url) err('demographie.P.irreguliers : citation de la Cour des comptes sans source');
  ['immigres', 'etrangers', 'descendants'].forEach(function (k) { var q = (PQ.P || {})[k]; if (!q || !q.v || !q.url) err('demographie.P.' + k + ' : phrase de l\'Insee absente ou sans source (relancer python3 outils/demographie.py --ecrire)'); });
}
// Valeurs d'exemple (page en brouillon) : jamais publiées.
Object.keys(S).forEach(function (pg) { if (S[pg] && S[pg].exemple) err('series.' + pg + ' contient des valeurs d\'exemple (brouillon) : à remplacer par des données sourcées avant publication'); });
Object.keys(d.datasets || {}).forEach(function (k) { if ((d.datasets[k] || []).some(function (r) { return r.exemple; })) err('datasets.' + k + ' contient des lignes d\'exemple (brouillon)'); });
// Santé, Sécurité et justice, Défense, Vie des Français : séries alignées sur leurs années.
['sante', 'securite', 'defense', 'vie'].forEach(function (p) { if (S[p]) ['C', 'AFF'].forEach(function (bloc) { Object.keys(S[p][bloc] || {}).forEach(function (k) {
  var c = S[p][bloc][k]; if (!c || !c.y) return;
  ['fr', 'ue', 'de', 'es', 'us', 'ue_calc', 'ue_calc_ev'].forEach(function (w) { if (c[w] && c[w].length !== c.y.length) err(p + '.' + bloc + '.' + k + '.' + w + ' : longueur différente de y'); });
}); }); });
// Sécurité et justice : plages plausibles des séries notées (pour 100 000 habitants, %, % du PIB).
if (S.securite) {
  var PS = { hom: [0, 20], rob: [0, 600], bur: [0, 1500], occ: [30, 250], places: [10, 1000], dpol: [0, 3], dtrib: [0, 2], dpris: [0, 1], eloi: [0, 200], quart: [0, 50] };
  Object.keys(PS).forEach(function (k) { var c = S.securite.C[k]; if (!c) return err('securite.C.' + k + ' manquant'); ['fr', 'ue', 'ue_calc', 'de', 'es'].forEach(function (w) { if (c[w]) serie('securite.C.' + k + '.' + w, c[w], PS[k][0], PS[k][1]); }); if (!c.fr) err('securite.C.' + k + '.fr manquant'); });
}
// Défense : plages plausibles (% du PIB, % de la dépense de défense, militaires pour 1 000 habitants).
if (S.defense) {
  var PD = { otan: [0, 6], dep: [0, 5], inv: [0, 2], equip: [0, 70], pers: [0, 15], export: [0, 100] };
  Object.keys(PD).forEach(function (k) { var bl = k === 'pers' || k === 'export' ? 'AFF' : 'C', c = S.defense[bl][k]; if (!c) return err('defense.' + bl + '.' + k + ' manquant'); ['fr', 'ue_calc', 'de', 'es', 'us'].forEach(function (w) { if (c[w]) serie('defense.' + bl + '.' + k + '.' + w, c[w], PD[k][0], PD[k][1]); }); if (!c.fr) err('defense.' + bl + '.' + k + '.fr manquant'); });
}
// Vie des Français : plages plausibles (%, indice 100 en 2008, rapport S80/S20, solde d'opinion, note sur 10, IDH).
if (S.vie) {
  var PV = { rev: [60, 160], arr: [0, 40], arope: [5, 50], priv: [0, 40], s80: [2, 10], surch: [0, 50], surp: [0, 60], froid: [0, 50], emp: [40, 95], iw: [0, 25], ecsal: [-10, 40], conf: [-50, 20], sat: [3, 10], idh: [0.6, 1] };
  Object.keys(PV).forEach(function (k) { var bl = k === 'idh' ? 'AFF' : 'C', c = S.vie[bl][k]; if (!c) return err('vie.' + bl + '.' + k + ' manquant'); ['fr', 'ue', 'ue_calc', 'de', 'es', 'us'].forEach(function (w) { if (c[w]) serie('vie.' + bl + '.' + k + '.' + w, c[w], PV[k][0], PV[k][1]); }); if (!c.fr) err('vie.' + bl + '.' + k + '.fr manquant'); });
  var M = ((d.datasets || {}).vie_moral || [])[0]; if (!M || !M.fr || !M.periode) err('datasets.vie_moral manquant (relancer python3 outils/vie.py --ecrire)');
}
// Règle unique : un critère noté est comparé à la moyenne de l'UE, publiée par la source ('ue') ou calculée par
// outils/ue_calc.py ('ue_calc', avec sa phrase d'explication), jamais à un pays seul.
['sante', 'securite', 'defense', 'vie'].forEach(function (p) {
  if (!S[p] || !S[p].C) return;
  var crit = function (c, nom) {
    if (c.regle === 'propre') return;
    if (c.regle === 'composite') return Object.keys(c.sous || {}).forEach(function (j) { crit(c.sous[j], nom + '.' + j); });
    var r = c.ref || 'ue';
    if (r !== 'ue' && r !== 'ue_calc') err(p + '.C.' + nom + ' : comparé à « ' + r + ' » ; un critère noté se compare à la moyenne de l\'UE (publiée, sinon outils/ue_calc.py)');
    if (r === 'ue_calc' && (!c.ue_calc_note || !c.ue_calc_ev || c.ue_calc_ev.length !== c.y.length || !c.ue_calc || c.ue_calc.length !== c.y.length)) err(p + '.C.' + nom + ' : moyenne de l\'UE calculée incomplète (relancer python3 outils/ue_calc.py --ecrire)');
  };
  Object.keys(S[p].C).forEach(function (k) { crit(S[p].C[k], k); });
});
// Chaque critère noté appartient à un et un seul thème (au plus 5 thèmes, 5 indicateurs par thème) : Santé, Sécurité et justice, Défense, Vie des Français.
['sante', 'securite', 'defense', 'vie'].forEach(function (p) {
  if (!S[p] || !S[p].THEMES) return;
  var vusT = {}; S[p].THEMES.forEach(function (t) {
    if (t.crit.length > 5) err(p + ' : le thème « ' + t.q + ' » a plus de 5 indicateurs notés');
    t.crit.forEach(function (k) { if (!S[p].C[k]) err(p + ' : critère inconnu ' + k + ' dans « ' + t.q + ' »'); if (vusT[k]) err(p + ' : critère ' + k + ' dans deux thèmes'); vusT[k] = 1; });
  });
  Object.keys(S[p].C).forEach(function (k) { if (!vusT[k]) err(p + ' : critère ' + k + ' rattaché à aucun thème'); });
  if (S[p].THEMES.length > 5) err(p + ' : plus de 5 thèmes notés');
});
var ids = {};
cal.indicateurs.forEach(function (i) { if (ids[i.id]) err('calendrier : id en double ' + i.id); ids[i.id] = 1; if (!/^\d{4}-\d{2}-\d{2}$/.test(i.prochaine_verification || '')) err('calendrier : ' + i.id + ' sans prochaine_verification valide'); });

// ===== 2. Notes recalculées par la règle fixe =====
var notes = null;
if (!bloquant.length) {
  try {
    var fin = NOTES.finances(S.finances), edu = NOTES.education(S.education, { long: true });
    var lst = function (calc, list) { return list.map(function (g) { return { n: g.n, v: calc.note(calc.evaluate({ n: g.n, y0: g.y0, y1: g.y1 })) }; }); };
    var cl = NOTES.classement(S);
    notes = {
      finances: { pres: lst(fin, S.finances.PRES), gov: lst(fin, S.finances.GOVS) },
      education: { pres: lst(edu, S.education.PRES), gov: lst(edu, S.education.GOVS) },
      sante: S.sante ? { pres: lst(NOTES.sante(S.sante), S.sante.PRES), gov: lst(NOTES.sante(S.sante), S.sante.GOVS) } : { pres: [], gov: [] },
      securite: S.securite ? { pres: lst(NOTES.securite(S.securite), S.securite.PRES), gov: lst(NOTES.securite(S.securite), S.securite.GOVS) } : { pres: [], gov: [] },
      defense: S.defense ? { pres: lst(NOTES.defense(S.defense), S.defense.PRES), gov: lst(NOTES.defense(S.defense), S.defense.GOVS) } : { pres: [], gov: [] },
      vie: S.vie ? { pres: lst(NOTES.vie(S.vie), S.vie.PRES), gov: lst(NOTES.vie(S.vie), S.vie.GOVS) } : { pres: [], gov: [] },
      accueil: { pres: cl.pres.map(function (r) { return { n: r.n, v: r.m }; }), gov: cl.gov.map(function (r) { return { n: r.n, v: r.m }; }) }
    };
    ['finances', 'education', 'sante', 'securite', 'defense', 'vie', 'accueil'].forEach(function (m) { ['pres', 'gov'].forEach(function (k) { notes[m][k].forEach(function (r) { if (r.v != null && (r.v < 0 || r.v > 20 || isNaN(r.v))) err('note hors échelle : ' + m + ' ' + r.n + ' ' + r.v); }); }); });
  } catch (e) { err('calcul des notes impossible : ' + e.message); }
}
var avant = fs.existsSync(path.join(ROOT, 'donnees/notes.json')) ? rd('donnees/notes.json') : null;
var chgNotes = [];
if (notes && avant) {
  var LAB = { finances: 'Finances', education: 'Éducation', sante: 'Santé', securite: 'Sécurité et justice', defense: 'Défense', vie: 'Vie des Français', accueil: 'Classement général' };
  ['finances', 'education', 'sante', 'securite', 'defense', 'vie', 'accueil'].forEach(function (m) { ['pres', 'gov'].forEach(function (k) {
    var old = {}; ((avant[m] || {})[k] || []).forEach(function (r) { old[r.n] = r.v; });
    notes[m][k].forEach(function (r) { var a = old[r.n] == null ? null : Math.round(old[r.n] * 10) / 10, b = r.v == null ? null : Math.round(r.v * 10) / 10; if (a !== b) chgNotes.push(LAB[m] + ' · ' + r.n + ' ' + nf(a) + ' → ' + nf(b)); });
  }); });
}

// ===== 3. Récits (titres et conclusions) =====
var aValider = fs.existsSync(path.join(ROOT, 'donnees/a_valider.json')) ? rd('donnees/a_valider.json') : [];
var recits = [];
if (!bloquant.length) {
  var ctx = { fin: S.finances, edu: S.education, sante: S.sante, notes: notes, pouls: d.datasets.pouls };
  RECITS.forEach(function (r) {
    var res; try { res = r.verifier(ctx); } catch (e) { res = { ok: false, constat: 'vérification impossible : ' + e.message }; }
    recits.push({ id: r.id, page: r.page, ou: r.ou, texte: r.texte, ok: res.ok, constat: res.constat });
  });
  var deja = {}; aValider.forEach(function (a) { deja[a.id] = a; });
  aValider = recits.filter(function (r) { return !r.ok; }).map(function (r) {
    return { id: r.id, page: r.page, ou: r.ou, texte_actuel: r.texte, constat: r.constat, depuis: deja[r.id] ? deja[r.id].depuis : today, proposition: deja[r.id] ? deja[r.id].proposition || '' : '' };
  });
}

// ===== 4. Calendrier =====
var problemes = [], nonFaites = 0;
cal.indicateurs.forEach(function (i) {
  // Une actualité ou un agenda n'est jamais « en retard » : chercher est toujours possible ; un jour sans nouvelle, l'indicateur est vérifié.
  var actu = /_actu$|^baro_(evenements|agenda)$/.test(i.id);
  if (i.statut === 'en_retard') {
    problemes.push(i.libelle + ' : publication attendue' + (i.publication_attendue ? ' le ' + i.publication_attendue : '') + ' introuvable (tentative ' + i.tentatives + ')' + (i.erreur ? ' : ' + i.erreur : ''));
    if (quotidienne && actu) err(i.libelle + ' (' + i.id + ') marquée « en retard » : une actualité se cherche chaque jour ; s\'il n\'y a rien de nouveau, marque-la vérifiée (statut a_jour, tentatives 0, prochaine_verification demain).');
    else if (quotidienne && i.derniere_verification === today && !i.erreur) err(i.libelle + ' (' + i.id + ') marquée « en retard » sans l\'erreur lue : écris dans « erreur » l\'adresse lue et ce qu\'elle a répondu (donnée absente, erreur 403…).');
  }
  if (i.prochaine_verification <= today && i.derniere_verification !== today) {
    // La promesse du site : tout ce qui est dû est vérifié chaque jour. La tâche quotidienne ne publie pas en en laissant de côté.
    if (quotidienne) { err('Vérification due non faite : ' + i.libelle + ' (' + i.id + ', prévue le ' + i.prochaine_verification + ')'); nonFaites++; }
    else problemes.push(i.libelle + ' : vérification prévue le ' + i.prochaine_verification + ' non faite');
  }
  // Valeur publiée mais pas encore confirmée à une source officielle : signalée chaque jour tant qu'elle l'est.
  if (i.statut === 'a_verifier' || i.statut === 'a_recuperer') problemes.push(i.libelle + ' : ' + (i.statut === 'a_recuperer' ? 'série pas encore récupérée, rien n\'est affiché' : 'nouvelle valeur pas encore confirmée à la source, le site garde la dernière valeur vérifiée') + '.');
});
if (nonFaites) err('Pour chacune : fais-la, ou, si la source est illisible ou la publication pas encore parue, note-le dans le calendrier (tentatives + 1, prochaine_verification = demain) et dans le compte rendu, puis relance le contrôle.');
var fait = cal.indicateurs.filter(function (i) { return i.derniere_verification === today; });

// ===== 5. Ce qui a changé dans data.json depuis la dernière publication =====
var changements = [];
try {
  var prev = JSON.parse(cp.execSync('git show HEAD:data.json', { cwd: ROOT, encoding: 'utf8', maxBuffer: 1 << 26, stdio: ['ignore', 'pipe', 'ignore'] }));
  Object.keys(d.datasets).forEach(function (k) {
    var a = JSON.stringify(((prev.datasets || {})[k]) || []), b = JSON.stringify(d.datasets[k]);
    if (a !== b) { var n = d.datasets[k].length - ((prev.datasets || {})[k] || []).length; changements.push(k + (n > 0 ? ' +' + n : n < 0 ? ' ' + n : ' (modifié)')); }
  });
  ['finances', 'education'].forEach(function (pg) {
    var a = ((prev.series || {})[pg]) || {}, b = S[pg] || {};
    Object.keys(b).forEach(function (k) {
      if (k === 'P') Object.keys(b.P).forEach(function (q) { var o = (a.P || {})[q]; if (!o || o.v !== b.P[q].v) changements.push(pg + '.' + q + ' ' + (o ? o.v : '∅') + ' → ' + b.P[q].v); });
      else if (JSON.stringify(a[k]) !== JSON.stringify(b[k])) changements.push(pg + '.' + k + ' (série modifiée)');
    });
  });
  ['finances', 'education'].forEach(function (pg) { var a = ((prev.textes || {})[pg]) || {}, b = (d.textes || {})[pg] || {}; Object.keys(b).forEach(function (k) { if (!a[k] || a[k].html !== b[k].html) changements.push('texte ' + pg + '.' + k); }); });
} catch (e) { alertes.push('comparaison avec la version publiée impossible : ' + e.message.split('\n')[0]); }

// ===== 6. Écritures =====
// Moteur de recherche : l'index reprend le texte affiché des pages, chiffres compris ; on le refait à chaque mise à jour
// des données pour qu'il ne garde jamais d'anciens chiffres (donnees/recherche.json, publié avec data.json).
if (!bloquant.length) {
  // Version du site (outils/version.js) : ne change que si une page ou un script commun change ; la web app s'en sert pour proposer la mise à jour.
  var vs = cp.spawnSync('node', [path.join(__dirname, 'version.js')], { cwd: ROOT, encoding: 'utf8', timeout: 60000 });
  if (vs.status !== 0) alertes.push('version du site non refaite (' + ((vs.stderr || vs.error && vs.error.message || 'erreur').trim().split('\n').pop()) + ') : relancer node outils/version.js');
  // Place de la France parmi les pays de l'UE, sous le titre des courbes des pages de mission (outils/rangs.js, dans donnees/pays_index.json).
  var rg = cp.spawnSync('node', [path.join(__dirname, 'rangs.js')], { cwd: ROOT, encoding: 'utf8', timeout: 60000 });
  if (rg.status !== 0) alertes.push('place de la France dans l\'UE non recalculée (' + ((rg.stderr || rg.error && rg.error.message || 'erreur').trim().split('\n').pop()) + ') : relancer node outils/rangs.js');
  var ix = cp.spawnSync('node', [path.join(__dirname, 'recherche.js')], { cwd: ROOT, encoding: 'utf8', timeout: 240000 });
  if (ix.status !== 0) alertes.push('index du moteur de recherche non refait (' + ((ix.stderr || ix.error && ix.error.message || 'délai dépassé').trim().split('\n').pop()) + ') : relancer node outils/recherche.js');
  // Cartes d'aperçu des liens (og:image) : refaites quand les chiffres qu'elles montrent changent.
  var ap = cp.spawnSync('node', [path.join(__dirname, 'apercu.js')], { cwd: ROOT, encoding: 'utf8', timeout: 240000 });
  if (ap.status !== 0) alertes.push('cartes d\'aperçu des liens non refaites (' + ((ap.stderr || ap.error && ap.error.message || 'délai dépassé').trim().split('\n').pop()) + ') : relancer node outils/apercu.js');
}
if (!bloquant.length && notes) { wr('donnees/notes.json', { date: today, finances: notes.finances, education: notes.education, sante: notes.sante, securite: notes.securite, defense: notes.defense, vie: notes.vie, accueil: notes.accueil }); wr('donnees/a_valider.json', aValider); }
var J = [];
J.push('## ' + dateFr(today), '');
J.push('**Statut :** ' + (bloquant.length ? 'données refusées, rien publié' : problemes.length ? 'publié, avec ' + problemes.length + ' problème(s)' : 'publié, tout est à jour'), '');
if (compteRendu) J.push('### Compte rendu de la mise à jour', '', compteRendu, '');
J.push('### Indicateurs vérifiés aujourd\'hui (' + fait.length + ')', '');
fait.forEach(function (i) { J.push('- ' + i.libelle + ' : dernière donnée ' + (i.derniere_donnee || '—') + ', prochaine vérification ' + i.prochaine_verification + (i.statut !== 'a_jour' ? ' (' + i.statut + ')' : '')); });
if (!fait.length) J.push('- aucun');
J.push('', '### Changements dans data.json', '');
(changements.length ? changements : ['aucun']).forEach(function (c) { J.push('- ' + c); });
J.push('', '### Notes', '');
(chgNotes.length ? chgNotes : ['aucune note modifiée']).forEach(function (c) { J.push('- ' + c); });
J.push('', '### Récits', '');
recits.forEach(function (r) { J.push('- ' + (r.ok ? '✓' : '✗ à valider') + ' ' + r.page + ', ' + r.ou + ' : « ' + r.texte + ' » (' + r.constat + ')'); });
if (bloquant.length || problemes.length || alertes.length) { J.push('', '### Problèmes', ''); bloquant.concat(problemes, alertes).forEach(function (p) { J.push('- ' + p); }); }
J.push('', '');
var jf = path.join(ROOT, 'journal', today.slice(0, 7) + '.md');
if (!fs.existsSync(jf)) fs.writeFileSync(jf, '# Journal des mises à jour · ' + MOIS[+today.slice(5, 7) - 1] + ' ' + today.slice(0, 4) + '\n\n');
fs.appendFileSync(jf, J.join('\n'));

// ===== 7. Notification =====
var out = [];
if (bloquant.length) {
  out.push('Concret ✗ ' + dateFr(today) + ' : données refusées, rien publié (' + bloquant.length + ' erreur(s)).');
  bloquant.slice(0, quotidienne ? 60 : 5).forEach(function (b) { out.push('⚠ ' + b); });
} else {
  // Le classement général de l'accueil d'abord : c'est le changement que les lecteurs voient en premier.
  var tri = chgNotes.filter(function (c) { return /^Classement général/.test(c); }).concat(chgNotes.filter(function (c) { return !/^Classement général/.test(c); }));
  var principaux = tri.slice(0, 3).concat(changements.filter(function (c) { return !/^texte /.test(c); }).slice(0, chgNotes.length ? 2 : 4));
  out.push('Concret ✓ ' + dateFr(today) + ' : ' + fait.length + ' indicateur(s) vérifié(s)' + (principaux.length ? ' · ' + principaux.join(' · ') : ' · aucun chiffre nouveau') + '.');
  problemes.concat(alertes).forEach(function (p) { out.push('⚠ ' + p); });
}
aValider.forEach(function (a) { out.push('À valider : « ' + a.texte_actuel + ' » (' + a.page + ') ne tient plus : ' + a.constat + '.'); });
console.log(out.join('\n'));
process.exit(bloquant.length ? 1 : 0);
