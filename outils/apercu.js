/* Cartes d'aperçu des liens (og:image) : l'image qu'affichent WhatsApp, X, LinkedIn ou un e-mail quand on colle un lien
   vers une page de Concret. Une image par page, 1200 × 630, dans donnees/apercu/<page>.png, refaite à partir des chiffres
   affichés (bloc « En bref » de chaque mission, classement général pour l'accueil) : jamais de chiffre saisi à la main.
   Lancée par outils/controle.js verifier à chaque mise à jour ; à la main : node outils/apercu.js
   Écrit aussi donnees/bref.json : le bloc « En bref » de chaque mission, pour « Le pouls de la France » de l'accueil. */
var fs = require('fs'), path = require('path'), http = require('http'), crypto = require('crypto');
var ROOT = path.join(__dirname, '..'), OUT = path.join(ROOT, 'donnees', 'apercu');
var NOTES = require('../commun/notes.js');
var MIME = { '.html': 'text/html; charset=utf-8', '.js': 'application/javascript', '.json': 'application/json', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png' };
// Pages de mission : le chiffre et les notes viennent du bloc « En bref » de la page affichée.
var MISSIONS = [['vie', 'Vie des Français'], ['finances', 'Finances publiques'], ['sante', 'Santé'], ['education', 'Éducation'], ['securite', 'Sécurité et justice'], ['defense', 'Défense']];

function serveur() {
  return new Promise(function (ok) {
    var s = http.createServer(function (req, res) {
      var u = decodeURIComponent(req.url.split('?')[0]), f = path.join(ROOT, u.endsWith('/') ? u + 'index.html' : u);
      if (!f.startsWith(ROOT) || !fs.existsSync(f)) { res.writeHead(404); return res.end(); }
      res.writeHead(200, { 'Content-Type': MIME[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res);
    }).listen(0, function () { ok(s); });
  });
}
var esc = function (t) { return String(t).replace(/&/g, '&amp;').replace(/</g, '&lt;'); };
var nf = function (v) { return v == null ? '—' : (Math.round(v * 10) / 10).toFixed(1).replace('.', ','); };
var cl = function (v) { return v == null ? '' : v >= 10 ? 'g' : v >= 6 ? 'm' : 'b'; };

// La carte : le nom de la page, ce qui est mesuré, un grand chiffre, la note des quatre présidents, l'adresse.
// Mise en page qui remplit les 1200 × 630 : en-tête, titre, puis le bloc chiffré au centre (flex 1), légende en pied.
function carte(o) {
  var large = !o.n; // sans grand chiffre (accueil) : les cartes des présidents prennent toute la largeur
  return '<!doctype html><html lang="fr"><head><meta charset="utf-8">' +
    '<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Inter+Tight:wght@400;500;600;700&family=Newsreader:opsz,wght@6..72,400;6..72,500&display=swap">' +
    '<style>*{box-sizing:border-box}body{margin:0;width:1200px;height:630px;background:#f6f6f3;color:#1c1d22;font-family:"Inter Tight",system-ui,sans-serif;padding:44px 60px 40px;display:flex;flex-direction:column}' +
    '.top{display:flex;justify-content:space-between;align-items:baseline}.brand{font-family:Newsreader,serif;font-size:40px;color:#2f5bd3}.adr{font-size:26px;font-weight:700;color:#2f5bd3}' +
    (o.cands ? '.t{font-family:Newsreader,serif;font-weight:500!important;letter-spacing:0!important}' : '') + '.t{font-size:' + (o.titre.length > 30 ? 60 : 78) + 'px;font-weight:700;letter-spacing:-.015em;margin:6px 0 0;line-height:1.02}.s{font-size:28px;color:#62646d;margin-top:10px;line-height:1.25}' +
    '.mid{flex:1;display:flex;align-items:center;gap:44px}.gauche{display:flex;flex-direction:column;gap:6px}.n{font-family:Newsreader,serif;font-size:200px;line-height:.8;white-space:nowrap;letter-spacing:-.02em}.n small{font-size:72px;color:#62646d;letter-spacing:0}' +
    '.nt{font-size:25px;color:#62646d;max-width:360px;line-height:1.3}.pres{display:flex;gap:16px;margin-left:auto}' + (large ? '.pres{margin:0;width:100%}.p{flex:1}' : '') +
    '.p{width:' + (large ? 'auto' : '164px') + ';background:#fff;border:2px solid #e2e2dc;border-radius:22px;padding:' + (large ? '22px 8px 30px' : '18px 8px 26px') + ';text-align:center;position:relative;overflow:hidden}' +
    '.p span{display:block;font-size:' + (large ? 30 : 24) + 'px;color:#62646d;font-weight:600}.p b{display:block;font-family:Newsreader,serif;font-size:' + (large ? 104 : 58) + 'px;font-weight:500;line-height:1.05}' +
    '.p i{position:absolute;left:0;bottom:0;height:9px}.g b{color:#1f8a4c}.g i{background:#1f8a4c}.m b{color:#b0812a}.m i{background:#b0812a}.b b{color:#c43d3d}.b i{background:#c43d3d}' +
    '.dates{display:flex;flex-direction:column;gap:14px;margin-left:auto}.d{background:#fff;border:2px solid #e2e2dc;border-radius:22px;padding:18px 28px}.d span{display:block;font-size:24px;color:#62646d;font-weight:600}.d b{font-family:Newsreader,serif;font-size:52px;font-weight:500}' +
    '.qz{flex:1;display:flex;flex-direction:column;gap:22px}.qq{font-family:Newsreader,serif;font-size:44px;line-height:1.15}.qo{display:grid;grid-template-columns:1fr 1fr;gap:14px}.qo span{background:#fff;border:2px solid #e2e2dc;border-radius:16px;padding:14px 20px;font-size:28px;font-weight:600}' +
    '.et{flex:1;display:grid;grid-template-columns:repeat(3,1fr);gap:18px;align-items:center}.e{background:#fff;border:2px solid #e2e2dc;border-radius:22px;padding:22px 22px;height:100%;max-height:250px}.e span{display:block;font-size:23px;color:#62646d;font-weight:600;margin-bottom:10px}.e b{display:block;font-size:29px;font-weight:700;line-height:1.3}' +
    '.mi{flex:1;display:grid;grid-template-columns:repeat(3,1fr);gap:14px;margin-left:auto;max-width:700px}.mm{background:#fff;border:2px solid #e2e2dc;border-radius:20px;padding:16px 20px 18px;display:flex;flex-direction:column;gap:6px}' +
    '.mm span{font-size:22px;color:#62646d;font-weight:600;line-height:1.15;min-height:52px}.mm b{font-family:Newsreader,serif;font-size:54px;font-weight:500;line-height:1}.mm b small{font-size:28px;color:#62646d}' +
    '.mm i{display:block;height:8px;border-radius:4px;background:#e8e8e2;position:relative;overflow:hidden}.mm i u{position:absolute;left:0;top:0;bottom:0;background:#2f5bd3;border-radius:4px}' +
    '.cd{flex:1;display:grid;grid-template-columns:repeat(' + (o.cands && o.cands.length > 6 ? 3 : 2) + ',1fr);gap:12px 14px;align-content:center}.c{background:#fff;border:2px solid #e2e2dc;border-left-width:10px;border-radius:18px;padding:10px 16px;display:flex;justify-content:space-between;align-items:baseline;gap:16px}.c span{font-size:' + (o.cands && o.cands.length > 6 ? 27 : 34) + 'px;font-weight:700;line-height:1.15}.c span small{display:block;font-size:18px;font-weight:500;color:#62646d}.c b{font-family:Newsreader,serif;font-size:44px;font-weight:500;white-space:nowrap}.c b small{font-size:22px;color:#62646d;font-family:"Inter Tight",sans-serif}' +
    '.f{font-size:23px;color:#62646d}</style></head><body>' +
    '<div class="top"><span class="brand">Concret</span><span class="adr">' + esc(o.adresse) + '</span></div>' +
    '<div class="t">' + esc(o.titre) + '</div><div class="s">' + esc(o.sous) + '</div>' +
    '<div class="mid">' + (o.n ? '<div class="gauche"><div class="n">' + esc(o.n[0]) + '<small>' + esc(o.n[1]) + '</small></div><div class="nt">' + esc(o.nt) + '</div></div>' : '') +
    (o.pres ? '<div class="pres">' + o.pres.map(function (p) { return '<div class="p ' + cl(p.v) + '"><span>' + esc(p.n) + '</span><b>' + nf(p.v) + '</b><i style="width:' + (p.v == null ? 0 : 5 * p.v) + '%"></i></div>'; }).join('') + '</div>' : '') +
    (o.missions ? '<div class="mi">' + o.missions.map(function (m) { return '<div class="mm"><span>' + esc(m.l) + '</span><b>' + m.n + '<small>/' + m.t + '</small></b><i><u style="width:' + Math.round(100 * m.n / m.t) + '%"></u></i></div>'; }).join('') + '</div>' : '') +
    (o.quiz ? '<div class="qz"><div class="qq">' + esc(o.quiz.q) + '</div><div class="qo">' + o.quiz.o.map(function (x) { return '<span>' + esc(x) + '</span>'; }).join('') + '</div></div>' : '') +
    (o.etapes ? '<div class="et">' + o.etapes.map(function (x) { return '<div class="e"><span>' + esc(x[0]) + '</span><b>' + esc(x[1]) + '</b></div>'; }).join('') + '</div>' : '') +
    (o.cands ? '<div class="cd">' + o.cands.map(function (c) { return '<div class="c" style="border-left-color:' + c.col + (c.abs ? ';background:#efefeb;border-left-style:dashed' : '') + '"><span' + (c.abs ? ' style="color:#62646d"' : '') + '>' + esc(c.n) + '<small>' + esc(c.p) + '</small></span></div>'; }).join('') + '</div>' : '') +
    (o.dates ? '<div class="dates">' + o.dates.map(function (d) { return '<div class="d"><span>' + esc(d[0]) + '</span><b>' + esc(d[1]) + '</b></div>'; }).join('') + '</div>' : '') + '</div>' +
    '<div class="f">' + esc(o.pied) + '</div></body></html>';
}

(async function () {
  if (!fs.existsSync(OUT)) fs.mkdirSync(OUT, { recursive: true });
  var srv = await serveur(), base = 'http://localhost:' + srv.address().port;
  var { chromium } = require('playwright'), b = await chromium.launch(), cartes = [];
  var court = function (n) { return n.split(' ').slice(-1)[0]; };
  // Missions : on lit le bloc « En bref » tel que la page l'affiche. Il est aussi écrit dans donnees/bref.json, que l'accueil
  // additionne pour « Le pouls de la France » (mêmes chiffres que les pages, recalculés à chaque mise à jour).
  var bref = {};
  for (var i = 0; i < MISSIONS.length; i++) {
    var p = await b.newPage({ viewport: { width: 1280, height: 900 } });
    await p.goto(base + '/' + MISSIONS[i][0] + '/', { waitUntil: 'networkidle' }); await p.waitForTimeout(1200);
    var r = await p.evaluate(function () {
      var box = document.getElementById('reponse'); if (!box || !box.querySelector('.bref-n')) return null;
      var n = box.querySelector('.bref-n').textContent.split('/');
      return { n: n, items: Array.prototype.map.call(box.querySelectorAll('.bref-chips a'), function (a) { return { l: a.textContent.replace(/^[✓✗=]/, ''), cl: a.className, cible: a.dataset.cible }; }),
        pres: Array.prototype.map.call(box.querySelectorAll('.bref-pres a'), function (a) { var t = a.querySelector('b').textContent.replace(',', '.'); return { n: a.querySelector('span').textContent, v: isNaN(+t) ? null : +t }; }) };
    });
    await p.close();
    if (!r) throw new Error('bloc « En bref » introuvable sur la page ' + MISSIONS[i][0]);
    bref[MISSIONS[i][0]] = { l: MISSIONS[i][1], n: +r.n[0], total: +r.n[1], items: r.items };
    cartes.push({ f: MISSIONS[i][0], titre: MISSIONS[i][1], sous: 'La France face à la moyenne de l\'Union européenne', n: [r.n[0], '/' + r.n[1]], nt: 'indicateurs où la France fait mieux, au dernier chiffre connu', pres: r.pres, pied: 'La France sous chaque président, sur 20 · 10 = aussi bien que la moyenne de l\'UE', adresse: 'concret2027.fr/' + MISSIONS[i][0] });
  }
  var BJ = path.join(ROOT, 'donnees', 'bref.json'), bj = JSON.stringify({ missions: bref }, null, 1) + '\n';
  if (!fs.existsSync(BJ) || fs.readFileSync(BJ, 'utf8') !== bj) fs.writeFileSync(BJ, bj);
  // Accueil (et mentions légales) : le nombre d'indicateurs où la France fait mieux que la moyenne de l'UE, toutes pages (somme des
  // blocs « En bref », comme « Le pouls de la France ») ; aucune moyenne des missions par président, qui se lirait comme un classement.
  var S = JSON.parse(fs.readFileSync(path.join(ROOT, 'data.json'), 'utf8')).series;
  var nTot = 0, tTot = 0; Object.keys(bref).forEach(function (k) { nTot += bref[k].n; tTot += bref[k].total; });
  var gen = { titre: 'La France mesurée, mandat par mandat', sous: 'Six missions de l\'État face à la moyenne de l\'UE, depuis 1995', n: [String(nTot), '/' + tTot], nt: 'indicateurs où la France fait mieux que la moyenne de l\'UE, au dernier chiffre connu', missions: Object.keys(bref).map(function (k) { return { l: bref[k].l, n: bref[k].n, t: bref[k].total }; }), pied: 'Page par page : indicateurs où la France fait mieux que la moyenne de l\'UE', adresse: 'concret2027.fr' };
  cartes.push(Object.assign({ f: 'accueil' }, gen));
  // Baromètre : le nombre de jours avant le premier tour (date lue dans l'agenda du baromètre), refait chaque jour.
  var D = JSON.parse(fs.readFileSync(path.join(ROOT, 'data.json'), 'utf8')).datasets, t1 = (D.agenda_barometre || []).filter(function (a) { return /^premier tour/i.test(a.evenement); })[0];
  var t2 = (D.agenda_barometre || []).filter(function (a) { return /second tour/i.test(a.evenement); })[0], jour = function (a) { return new Date(a.date + 'T12:00:00').toLocaleDateString('fr-FR', { day: 'numeric', month: 'long' }); };
  var jours = t1 ? Math.ceil((new Date(t1.date + 'T00:00:00+02:00') - new Date()) / 864e5) : null;
  cartes.push({ f: 'barometre', titre: 'Baromètre 2027', sous: 'Sondages et parieurs de la présidentielle, mis à jour chaque jour', n: jours > 0 ? [String(jours), ' jours'] : null, nt: 'avant le premier tour de l\'élection présidentielle', dates: [t1, t2].filter(Boolean).map(function (a) { return [/premier/i.test(a.evenement) ? 'Premier tour' : 'Second tour', jour(a) + ' ' + a.date.slice(0, 4)]; }), pied: 'Sources : Commission des sondages, instituts, Polymarket', adresse: 'concret2027.fr/barometre' });
  // La vie politique : le nombre de lois publiées en douze mois, le dernier vote retenu et la dernière loi publiée (données ouvertes de l'Assemblée).
  var SP = S.politique, jl = function (d) { return new Date(d + 'T12:00:00').toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' }); };
  if (SP && fs.existsSync(path.join(ROOT, 'politique', 'index.html'))) {
    var v0 = SP.VOTES.filter(function (v) { return !v.loi; })[0], l0 = SP.LOIS[0];
    cartes.push({ f: 'politique', titre: 'La vie politique', sous: 'Les grandes lois de chaque gouvernement, les votes de l\'Assemblée, les dates depuis 1995', n: [String(SP.LOIS.length), ' lois'], nt: 'publiées au Journal officiel en douze mois', dates: [v0 ? ['Dernier vote', jl(v0.d)] : null, l0 ? ['Dernière loi publiée', jl(l0.jo || l0.d)] : null].filter(Boolean), pied: 'Source : Assemblée nationale, données ouvertes', adresse: 'concret2027.fr/politique' });
  }
  // L'évolution démographique : naissances et décès de la dernière année publiée par Eurostat (page sans calcul).
  var PP = S.demographie;
  if (PP && fs.existsSync(path.join(ROOT, 'demographie', 'index.html'))) {
    var kn = PP.K.nais, kd = PP.K.deces, km = PP.K.solmig, nfr = function (v) { return new Intl.NumberFormat('fr-FR').format(v).replace(/\u202f/g, ' '); };
    cartes.push({ f: 'demographie', titre: 'L\'évolution démographique', sous: 'Naissances, âges, migrations : la France face à l\'Europe, sans calcul', n: [nfr(kn.fr[kn.fr.length - 1]), ''], nt: 'naissances en France en ' + kn.y[kn.y.length - 1], dates: [['Décès ' + kd.y[kd.y.length - 1], nfr(kd.fr[kd.fr.length - 1])], ['Solde migratoire ' + km.y[km.y.length - 1], (km.fr[km.fr.length - 1] > 0 ? '+' : '') + nfr(km.fr[km.fr.length - 1])]], pied: 'Source : Eurostat', adresse: 'concret2027.fr/demographie' });
  }
  // Quiz du jour : la première question du jour (celle de la page Vie des Français, même calcul que la page), refaite chaque jour.
  var SQ = (S.vie || {}).QUIZ || [], jq = new Date(); jq.setHours(0, 0, 0, 0);
  var iq = Math.round((jq - new Date(2026, 0, 1)) / 864e5), Q1 = SQ.length ? SQ[((iq % SQ.length) + SQ.length) % SQ.length] : null;
  if (Q1 && fs.existsSync(path.join(ROOT, 'quiz', 'index.html'))) cartes.push({ f: 'quiz', titre: 'Quiz du jour', sous: jq.toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' }) + ' · la France face à ses voisins, mandat par mandat', quiz: Q1, pied: 'Chaque réponse renvoie à la courbe qui la prouve', adresse: 'concret2027.fr/quiz' });
  // Votez les lois : le nombre de textes expliqués, prêts à voter, et le prochain vote fixé à l'ordre du jour.
  var FV = path.join(ROOT, 'donnees', 'votes.json'), FX = path.join(ROOT, 'donnees', 'votez_explications.json');
  if (fs.existsSync(FV) && fs.existsSync(FX) && fs.existsSync(path.join(ROOT, 'votez', 'index.html'))) {
    var VZ = JSON.parse(fs.readFileSync(FV, 'utf8')), XV = JSON.parse(fs.readFileSync(FX, 'utf8')).explications || {};
    var nx = Object.keys(XV).filter(function (k) { return XV[k].valide && !/^avenir:/.test(k); }).length, av = (VZ.AVENIR || [])[0];
    cartes.push({ f: 'votez', titre: 'Votez les lois', sous: 'Les vrais votes de l\'Assemblée nationale, expliqués, à voter à votre tour', n: [String(nx), ' textes'], nt: 'à voter : voyez de quels groupes de députés vous êtes le plus proche', dates: av ? [['Prochain vote à l\'Assemblée', jl(av.d)]] : [], pied: 'Source : Assemblée nationale, données ouvertes · vos votes restent sur votre appareil', adresse: 'concret2027.fr/votez' });
  }
  // Faites le budget 2027 : le nombre de mesures chiffrées à voter (cartes du jeu), sans autre chiffre.
  var FB = path.join(ROOT, 'donnees', 'budget_jeu.json');
  if (fs.existsSync(FB) && fs.existsSync(path.join(ROOT, 'budget', 'quinquennat.html'))) {
    var BJ = JSON.parse(fs.readFileSync(FB, 'utf8')), nb = (BJ.cartes || []).length;
    cartes.push({ f: 'budget', titre: 'Faites le budget 2027', sous: 'Choisissez les mesures, voyez le déficit et la dette jusqu\'en 2031', n: [String(nb), ' mesures'], nt: 'chiffrées par leur source, à voter une par une, ou créez les vôtres', dates: [], pied: 'Sources : projets de loi de finances et de financement de la sécurité sociale pour 2027, modèle Mésange (Trésor et Insee) · calcul de Concret', adresse: 'concret2027.fr/budget' });
  }
  // Concret sur l'écran d'accueil : les étapes (la carte que montre WhatsApp quand on envoie la page), sans chiffre.
  // Les programmes : chaque candidat dans la couleur de ses courbes du Baromètre, avec l'état de son programme (pas de nombre de
  // mesures : les programmes ne sont pas découpés de la même façon, le chiffre se lirait comme une comparaison).
  var PGF = path.join(ROOT, 'donnees', 'programmes.json');
  if (fs.existsSync(PGF)) {
    var PG = JSON.parse(fs.readFileSync(PGF, 'utf8'));
    cartes.push({ f: 'programmes', titre: 'Les programmes, thème par thème', sous: 'Retraites, SMIC, loyers, droit du sol… : ce que propose chacun, cité mot pour mot.  Lu le ' + new Date(PG.maj + 'T12:00:00').toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' }) + '.', cands: PG.candidats.map(function (c) { return { n: c.nom, p: c.niveau + ' · ' + c.etat, col: c.col }; }).concat((PG.vus || []).map(function (v) { return { n: v.nom, p: v.etat, col: '#b9bbc2', abs: true }; })).sort(function (a, b) { var k = function (n) { return n.replace(/^(Jean-Luc|Gabriel|Nicolas|David|Édouard|Bruno|Dominique de|Raphaël|Marine) /, ''); }; return k(a.n).localeCompare(k(b.n), 'fr'); }), adresse: 'concret2027.fr/programmes', pied: '' });
  }
  if (fs.existsSync(path.join(ROOT, 'application', 'index.html'))) cartes.push({ f: 'application', titre: 'Concret sur l\'écran d\'accueil', sous: 'Une icône, comme une application, sur téléphone et ordinateur : rien à télécharger', etapes: [['iPhone, dans Safari', 'Partager (ou ⋯ → Partager) → Sur l\'écran d\'accueil → Ajouter'], ['Android, dans Chrome', '⋮ → Ajouter à l\'écran d\'accueil → Installer'], ['Ordinateur, Chrome ou Edge', 'Icône d\'installation de la barre d\'adresse → Installer']], adresse: 'concret2027.fr/application', pied: 'Concret : la France face à ses voisins, mandat par mandat' });
  // Une image n'est refaite que si son contenu a changé (empreinte du texte de la carte) : le dépôt ne grossit pas chaque jour.
  var EMP = path.join(OUT, 'empreintes.json'), emp = fs.existsSync(EMP) ? JSON.parse(fs.readFileSync(EMP, 'utf8')) : {}, faites = [];
  for (var j = 0; j < cartes.length; j++) {
    var h = carte(cartes[j]), e = crypto.createHash('sha1').update(h).digest('hex').slice(0, 16), f = path.join(OUT, cartes[j].f + '.png');
    if (emp[cartes[j].f] === e && fs.existsSync(f)) continue;
    var q = await b.newPage({ viewport: { width: 1200, height: 630 } });
    await q.setContent(h, { waitUntil: 'networkidle' }); await q.waitForTimeout(300);
    await q.screenshot({ path: f });
    await q.close(); emp[cartes[j].f] = e; faites.push(cartes[j].f);
  }
  fs.writeFileSync(EMP, JSON.stringify(emp, null, 1) + '\n');
  await b.close(); srv.close();
  console.log('donnees/apercu : ' + (faites.length ? 'refaites : ' + faites.join(', ') : 'aucune carte modifiée'));
})().catch(function (e) { console.error(e.message); process.exit(1); });
