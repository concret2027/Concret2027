// « Intentions de vote, potentiel, image » : pour un candidat à la fois, trois mesures sur une même échelle de temps.
// Intentions : moyenne des sondages du Baromètre (data.json, sondages_t1), même règle que les courbes du premier tour.
// Potentiel (Toluna Harris Interactive), popularité (Elabe, Ifop) et soutien ou sympathie (Odoxa, à part) :
// donnees/potentiel.json, lu dans les notices de la Commission des sondages et les rapports des instituts par
// outils/potentiel.py. Aucun chiffre écrit ici.
(function () {
  'use strict';
  var box = document.getElementById('pot-chart'); if (!box || !window.d3) return;
  var $ = function (id) { return document.getElementById(id); };
  var J = 864e5, nf = function (v) { return (Math.round(v * 10) / 10).toLocaleString('fr-FR'); };
  var esc = function (s) { return String(s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); };
  var dfr = function (d) { return new Date(d + 'T12:00:00Z').toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }); };
  var lire = function (u) { var ac = window.AbortController ? new AbortController() : null, t = ac ? setTimeout(function () { ac.abort(); }, 15000) : 0; return fetch(u, { cache: 'no-cache', signal: ac ? ac.signal : undefined }).then(function (r) { clearTimeout(t); if (!r.ok) throw new Error(u + ' : ' + r.status); return r.json(); }, function (e) { clearTimeout(t); throw e; }); }; // 15 s au plus : un onglet mis en veille peut laisser la lecture en suspens
  function charger(essai) {
    Promise.all([lire('../data.json'), lire('../donnees/potentiel.json')]).then(function (a) {
      try { box.textContent = ''; init(a[0].datasets, a[1]); } catch (e) { if (window.console) console.error('Potentiel :', e); box.textContent = 'Le graphique n\'a pas pu être affiché.'; }
    }, function (e) {
      if (window.console) console.error('Potentiel :', e);
      if (essai < 2) { setTimeout(function () { charger(essai + 1); }, 1500 * (essai + 1)); return; }
      box.textContent = 'Le graphique n\'a pas pu être chargé (connexion interrompue). ';
      var bt = document.createElement('button'); bt.type = 'button'; bt.className = 'bx-cmp-voir'; bt.textContent = 'Réessayer';
      bt.addEventListener('click', function () { bt.disabled = true; bt.textContent = 'Chargement…'; charger(2); }); box.appendChild(bt);
    });
  }
  charger(0);

  function init(D, P) {
    var BX = window.BX || {}, col = function (s) { return BX.col ? BX.col(s) : '#3a5bd9'; }, full = function (s) { return BX.full ? BX.full(s) : s; };
    // Les séries de chaque mesure (groupe « potentiel » ou « image »), un institut ou une enquête chacune.
    var SRC = { potentiel: [], image: [], adhesion: [] };
    Object.keys(P.series).forEach(function (k) { var s = P.series[k]; if (SRC[s.groupe]) SRC[s.groupe].push(s); });
    // Intentions : pour chaque candidat, un point par semaine (en remontant depuis le dernier sondage), moyenne de ses scores
    // dans les sondages des 30 jours précédents, limitée aux 15 plus récents (BX.fen), comme sur les courbes du premier tour.
    var T1 = D.sondages_t1, last = T1.reduce(function (m, r) { return r.date > m ? r.date : m; }, ''), first = T1.reduce(function (m, r) { return r.date < m ? r.date : m; }, '9999');
    var fen = BX.fen || function (l) { return l.slice().sort(function (a, b) { return a.date < b.date ? -1 : 1; }).slice(-15); };
    var intentions = function (c) {
      var mine = T1.filter(function (r) { return r.candidat === c; }), out = [];
      for (var t = Date.parse(last); t >= Date.parse(first) + 14 * J; t -= 7 * J) {
        var d = new Date(t).toISOString().slice(0, 10), from = new Date(t - 30 * J).toISOString().slice(0, 10);
        var w = fen(mine.filter(function (r) { return r.date <= d && r.date >= from; }).map(function (r) { return { date: r.date, v: +r.score }; }));
        if (w.length) out.unshift({ d: new Date(d), v: w.reduce(function (a, r) { return a + r.v; }, 0) / w.length, n: w.length });
      }
      return out;
    };
    // Potentiel et image : moyenne des enquêtes. Chaque semaine (même calendrier que les intentions de vote), le dernier
    // chiffre de chaque enquête qui a testé le candidat, s'il a moins de 60 jours (ces enquêtes sont mensuelles ou
    // bimensuelles), puis la moyenne de ces chiffres. Le point n'est tracé que si chaque enquête qui a déjà testé le candidat
    // a un chiffre récent. Pour la popularité, toutes les enquêtes qui testent le candidat doivent avoir un chiffre :
    // Ifop (« bonne opinion ») est 10 à 15 points au-dessus d'Elabe (« image positive »), l'arrivée de l'un ferait
    // monter la courbe sans que l'opinion ait bougé. Le potentiel (deux séries de Harris, à des niveaux proches) commence
    // avec la première.
    var moyenne = function (L0, c, toutes) {
      var L = L0.filter(function (S) { return S.vagues.some(function (v) { return v.valeurs[c] != null; }); });
      var out = [], debut = L.reduce(function (m, S) { return S.vagues.reduce(function (n, v) { return v.valeurs[c] != null && v.date < n ? v.date : n; }, m); }, '9999');
      for (var t = Date.parse(last); t >= Date.parse(debut); t -= 7 * J) {
        var d = new Date(t).toISOString().slice(0, 10), from = new Date(t - 60 * J).toISOString().slice(0, 10), vs = [];
        var dues = 0;
        L.forEach(function (S) {
          if (S.vagues.some(function (v) { return v.date <= d && v.valeurs[c] != null; })) dues++;
          var w = S.vagues.filter(function (v) { return v.date <= d && v.date >= from && v.valeurs[c] != null; }).pop();
          if (w) vs.push({ S: S, vg: w, v: +w.valeurs[c] });
        });
        if (vs.length && vs.length === (toutes ? L.length : dues)) out.unshift({ d: new Date(d), v: vs.reduce(function (a, x) { return a + x.v; }, 0) / vs.length, de: vs });
      }
      return out;
    };
    // Candidats : ceux de la dernière vague du potentiel testés dans les sondages des 30 derniers jours, du plus haut potentiel au plus bas.
    var from30 = new Date(Date.parse(last) - 30 * J).toISOString().slice(0, 10), testes = {};
    T1.forEach(function (r) { if (r.date >= from30) testes[r.candidat] = 1; });
    var dv = {}; SRC.potentiel.forEach(function (S) { var v = S.vagues[S.vagues.length - 1].valeurs; Object.keys(v).forEach(function (c) { dv[c] = Math.max(dv[c] || 0, v[c]); }); });
    var CANDS = Object.keys(dv).filter(function (c) { return testes[c]; }).sort(function (a, b) { return dv[b] - dv[a]; });
    if (!CANDS.length) { box.textContent = 'Aucun candidat à afficher.'; return; }
    var cur = CANDS[0], PER = 'tout';
    try { var m = localStorage.getItem('concret-pot-cand'); if (m && CANDS.indexOf(m) >= 0) cur = m; } catch (e) {}
    var bc = $('pot-cands');
    bc.innerHTML = CANDS.map(function (c) { return '<button type="button" data-c="' + esc(c) + '" aria-pressed="' + (c === cur) + '">' + esc(c) + '</button>'; }).join('');
    bc.addEventListener('click', function (e) { var b = e.target.closest('button'); if (!b) return; cur = b.dataset.c; try { localStorage.setItem('concret-pot-cand', cur); } catch (x) {} maj(); });
    document.querySelectorAll('#pot-per button').forEach(function (b) { b.addEventListener('click', function () { PER = b.dataset.p; document.querySelectorAll('#pot-per button').forEach(function (x) { x.setAttribute('aria-pressed', x === b ? 'true' : 'false'); }); dessine(); }); });
    // Sources, sous le graphique (lues dans le fichier).
    var lien = function (v) { return '<a href="' + esc(v.url) + '" rel="noopener">' + (v.notice ? 'notice ' + esc(v.notice) : 'rapport de l\'institut, vague ' + esc(String(v.rapport || '').replace('V', ''))) + '</a>'; };
    $('pot-sources').insertAdjacentHTML('beforeend',
      '<p><b>Intentions de vote</b> : sondages du premier tour du Baromètre, en % des suffrages exprimés ; chaque semaine, moyenne des scores du candidat dans les sondages des 30 jours précédents (15 au plus), comme sur la courbe du premier tour.</p>' +
      '<p><b>Potentiel électoral</b> et <b>popularité</b> : chaque semaine, moyenne du dernier chiffre de chaque enquête ci-dessous (s\'il a moins de 60 jours). La popularité commence quand Ifop et Elabe ont tous deux un chiffre : Ifop est 10 à 15 points au-dessus d\'Elabe, et l\'arrivée de l\'un ferait monter la courbe sans que l\'opinion ait bougé. Le potentiel commence avec la série de L\'Opinion (avril 2025), la série RTL s\'y ajoute en mai 2026. Les questions ne sont pas les mêmes d\'une enquête à l\'autre : les niveaux diffèrent, et la moyenne les garde ensemble.</p>' +
      '<p><b>Soutien ou sympathie</b> : Odoxa seul, en courbe à part, jamais mêlé à la popularité (sa question propose quatre réponses : soutien, sympathie, indifférence, rejet, et ses chiffres sont plus bas). Chaque semaine, le dernier chiffre s\'il a moins de 60 jours (Odoxa ne publie pas en juillet et en août). La notice de la Commission ne donne que les questions : les chiffres sont lus dans le rapport publié par Odoxa.</p>' +
      ['potentiel', 'image', 'adhesion'].map(function (g) { return SRC[g].map(function (S) {
        return '<p><b>' + ({ potentiel: 'Potentiel', image: 'Popularité', adhesion: 'Soutien ou sympathie' })[g] + ', ' + esc(S.institut) + ' pour ' + esc(S.commanditaire) + '</b> : « ' + esc(S.question) + ' » ; ' + esc(S.mesure) + '. Vagues : ' + S.vagues.map(function (v) { return esc(v.terrain) + ' (' + lien(v) + ')'; }).join(', ') + '.</p>';
      }).join(''); }).join('') +
      (P.ecartees && P.ecartees.length ? '<p>Non retenues : ' + P.ecartees.map(function (e) { return '<a href="' + esc(e.url) + '" rel="noopener">notice ' + esc(e.notice) + '</a> (' + esc(P.series[e.serie].institut) + '), ' + esc(e.raison); }).join(' ; ') + '.</p>' : '') +
      '<p>Lu dans les notices de la Commission des sondages et les rapports des instituts, mis à jour le ' + dfr(P.mis_a_jour.slice(0, 10)) + '.</p>');
    var S;
    function maj() {
      bc.querySelectorAll('button').forEach(function (b) { b.setAttribute('aria-pressed', b.dataset.c === cur ? 'true' : 'false'); });
      var c = col(cur);
      S = [
        { k: 'pot', nom: 'Potentiel', court: 'Potentiel', long: 'Pourraient voter pour ' + (cur === 'Le Pen' ? 'elle' : 'lui'), col: c, dash: '6 4', w: 2.5, pts: moyenne(SRC.potentiel, cur) },
        { k: 'img', nom: 'Popularité', court: 'Popularité', long: 'En ont une bonne image', col: BX.c ? BX.c('#64748b') : '#64748b', dash: '2 4', w: 2.5, pts: moyenne(SRC.image, cur, true) },
        { k: 'int', nom: 'Intentions de vote', court: 'Intentions', long: 'Intentions de vote', col: c, dash: null, w: 3, pts: intentions(cur) },
        // Odoxa seul, jamais mélangé à la popularité : la question (soutien, sympathie, indifférence, rejet) n'est pas la même.
        { k: 'adh', nom: 'Soutien ou sympathie (Odoxa)', court: 'Odoxa', etiq: 'Soutien, sympathie', long: 'Le soutiennent ou ont de la sympathie', col: BX.c ? BX.c('#946503') : '#946503', dash: '9 3 2 3', w: 2.5, pts: moyenne(SRC.adhesion, cur) }
      ];
      var der = function (s) { return s.pts.length ? s.pts[s.pts.length - 1] : null; };
      var p = der(S[0]), i = der(S[1]), t = der(S[2]), a = der(S[3]);
      var lui = cur === 'Le Pen' ? 'elle' : 'lui';
      $('pot-resume').innerHTML = '<b>' + esc(full(cur)) + '</b> : ' +
        (t ? '<b>' + nf(t.v) + ' %</b> d\'intentions de vote' : 'pas d\'intentions de vote') + ' · ' +
        (p ? '<b>' + nf(p.v) + ' %</b> pourraient voter pour ' + lui : 'potentiel non mesuré') + ' · ' +
        (i ? '<b>' + nf(i.v) + ' %</b> en ont une bonne opinion' : 'popularité non mesurée') +
        (a ? ' · <b>' + nf(a.v) + ' %</b> ' + (cur === 'Le Pen' ? 'la' : 'le') + ' soutiennent ou ont de la sympathie (Odoxa)' : '') + '. <span class="pot-de">Moyennes au ' + dfr(last) + '.</span>';
      dessine();
    }
    function dessine() {
      box.querySelectorAll('svg').forEach(function (n) { n.remove(); });
      var W = box.clientWidth || 600, H = 300, mL = 34, mR = W < 520 ? 78 : 150, mT = 14, mB = 26;
      var d1 = new Date(last), d0 = PER === 'tout' ? d3.min(S, function (s) { return s.pts.length ? s.pts[0].d : d1; }) : d3.utcMonth.offset(d1, -(+PER));
      var garde = function (l) { return l.filter(function (q) { return q.d >= d0; }); };
      var V = S.map(function (s) { return { s: s, pts: garde(s.pts) }; });
      var all = [].concat.apply([], V.map(function (x) { return x.pts; }));
      var ymax = Math.max(10, Math.ceil((d3.max(all, function (q) { return q.v; }) || 10) / 10) * 10);
      var x = d3.scaleUtc().domain([d0, d1]).range([mL, W - mR]), y = d3.scaleLinear().domain([0, ymax]).range([H - mB, mT]);
      var svg = d3.select(box).append('svg').attr('viewBox', '0 0 ' + W + ' ' + H).attr('width', '100%').attr('role', 'img')
        .attr('aria-label', 'Intentions de vote, potentiel électoral, popularité, soutien ou sympathie de ' + full(cur));
      var g = svg.append('g').attr('font-size', 12).attr('fill', 'var(--color-fg-muted)');
      y.ticks(5).forEach(function (t) {
        g.append('line').attr('x1', mL).attr('x2', W - mR).attr('y1', y(t)).attr('y2', y(t)).attr('stroke', 'var(--color-border-line)').attr('stroke-width', t === 0 ? 1 : .5);
        g.append('text').attr('x', mL - 6).attr('y', y(t) + 4).attr('text-anchor', 'end').text(t + (t === ymax ? ' %' : ''));
      });
      var tk = BX.mois ? BX.mois(x, W - mL - mR) : d3.utcMonth.every(2);
      var px = -1e9; x.ticks(tk).forEach(function (t) { if (x(t) - px < 75) return; px = x(t); g.append('text').attr('x', x(t)).attr('y', H - 6).attr('text-anchor', 'middle').text(t.toLocaleDateString('fr-FR', { month: 'short', year: t.getUTCMonth() === 0 || (d1 - d0) > 300 * J ? '2-digit' : undefined, timeZone: 'UTC' })); });
      var line = d3.line().x(function (q) { return x(q.d); }).y(function (q) { return y(q.v); });
      var labels = [];
      V.forEach(function (o) {
        var s = o.s; if (!o.pts.length) return;
        svg.append('path').attr('d', line(o.pts)).attr('fill', 'none').attr('stroke', s.col).attr('stroke-width', s.w).attr('stroke-dasharray', s.dash).attr('stroke-linejoin', 'round');
        var q = o.pts[o.pts.length - 1]; labels.push({ s: s, y: y(q.v), x: x(q.d), v: q.v });
      });
      // Étiquettes au bout de chaque courbe, écartées pour ne pas se chevaucher.
      labels.sort(function (a, b) { return a.y - b.y; });
      for (var k = 1; k < labels.length; k++) if (labels[k].y - labels[k - 1].y < 30) labels[k].y = labels[k - 1].y + 30;
      labels.forEach(function (l) {
        var t = svg.append('text').attr('x', W - mR + 8).attr('y', l.y).attr('font-size', 12.5).attr('fill', l.s.col);
        t.append('tspan').attr('font-weight', 700).text(nf(l.v) + ' %');
        t.append('tspan').attr('x', W - mR + 8).attr('dy', 14).attr('fill', 'var(--color-fg-muted)').text(W < 520 ? l.s.court : l.s.etiq || l.s.nom);
      });
      $('pot-leg').innerHTML = S.map(function (s) {
        return '<span><svg width="28" height="10" aria-hidden="true"><line x1="0" x2="28" y1="5" y2="5" stroke="' + s.col + '" stroke-width="' + s.w + '"' + (s.dash ? ' stroke-dasharray="' + s.dash + '"' : '') + '/></svg> ' + esc(s.nom) + (s.pts.length ? '' : ' (non mesuré)') + '</span>';
      }).join('');
      if (window.ConcretMenu && ConcretMenu.tableau) try {
        var T = {}; V.forEach(function (o) { o.pts.forEach(function (q) { var k = q.d.toISOString().slice(0, 10); (T[k] = T[k] || []).push({ n: o.s.nom, s: nf(q.v) + ' %' }); }); });
        ConcretMenu.tableau(box, Object.keys(T).sort().map(function (k) { return { t: dfr(k), rows: T[k] }; }), 'intentions, potentiel, popularité, soutien ou sympathie de ' + full(cur));
      } catch (e) {}
    }

    // « Partager la carte » : une image dessinée pour être partagée (1080 × 1350), avec les trois chiffres du candidat,
    // ses trois courbes sur la période choisie, la date et les sources. Toujours sur fond clair.
    function carte() {
      var W = 1080, H = 1350, pad = 72, c = document.createElement('canvas'); c.width = W; c.height = H;
      var x = c.getContext('2d'), SANS = '"Inter Tight", system-ui, -apple-system, "Segoe UI", sans-serif', SERIF = '"Newsreader", Georgia, serif';
      var FG = '#1a1a1a', MU = '#5f6368', LINE = '#dedbd2', BLEU = '#2f5bd3', cc = BX.col ? BX.col(cur, true) : col(cur), GR = '#64748b', OX = '#946503';
      var lui = cur === 'Le Pen' ? 'elle' : 'lui';
      x.fillStyle = '#f6f5f1'; x.fillRect(0, 0, W, H);
      x.fillStyle = cc; x.fillRect(0, 0, W, 14);
      x.textBaseline = 'alphabetic';
      x.fillStyle = BLEU; x.font = '700 32px ' + SANS; x.fillText('Concret', pad, 92);
      x.fillStyle = MU; x.font = '500 28px ' + SANS; x.textAlign = 'right'; x.fillText('Présidentielle 2027', W - pad, 92); x.textAlign = 'left';
      x.fillStyle = FG; x.font = '500 76px ' + SERIF; x.fillText(full(cur), pad, 200);
      x.fillStyle = MU; x.font = '400 30px ' + SANS; x.fillText('Intentions de vote, potentiel, popularité, adhésion', pad, 248);
      // Les quatre chiffres.
      var der = function (s) { return s.pts.length ? s.pts[s.pts.length - 1].v : null; };
      var st = [{ s: S[2], c: cc, l1: 'd\'intentions', l2: 'de vote' }, { s: S[0], c: cc, l1: 'pourraient', l2: 'voter pour ' + lui }, { s: S[1], c: GR, l1: 'en ont une', l2: 'bonne opinion' }, { s: S[3], c: OX, l1: 'soutien ou', l2: 'sympathie (Odoxa)' }];
      var cw = (W - 2 * pad) / 4, fs = 84, txs = st.map(function (o) { var v = der(o.s); return v == null ? '–' : nf(v) + ' %'; });
      // Une seule taille pour les quatre chiffres : la plus grande qui laisse chacun dans sa colonne.
      do { x.font = '700 ' + fs + 'px ' + SANS; fs -= 2; } while (txs.some(function (t) { return x.measureText(t).width > cw - 22; }) && fs > 40);
      st.forEach(function (o, k) {
        var x0 = pad + k * cw, v = der(o.s);
        x.strokeStyle = o.c; x.lineWidth = o.s.k === 'int' ? 7 : 6; x.setLineDash(o.s.dash ? o.s.dash.split(' ').map(function (n) { return n * 2.4; }) : []); x.lineCap = 'butt';
        x.beginPath(); x.moveTo(x0, 312); x.lineTo(x0 + 96, 312); x.stroke(); x.setLineDash([]);
        x.fillStyle = o.c; x.font = '700 ' + (fs + 2) + 'px ' + SANS; x.fillText(txs[k], x0 - 3, 416);
        x.fillStyle = FG; var fl = 27; do { x.font = '400 ' + fl + 'px ' + SANS; fl -= 1; } while (Math.max(x.measureText(o.l1).width, x.measureText(o.l2).width) > cw - 14 && fl > 18); x.fillText(o.l1, x0, 466); x.fillText(o.l2, x0, 502);
      });
      // Les courbes.
      var gT = 570, gB = 1000, gL = pad + 46, gR = W - pad;
      var d1 = new Date(last), d0 = PER === 'tout' ? d3.min(S, function (s) { return s.pts.length ? s.pts[0].d : d1; }) : d3.utcMonth.offset(d1, -(+PER));
      var V = S.map(function (s) { return { s: s, pts: s.pts.filter(function (q) { return q.d >= d0; }) }; });
      var all = [].concat.apply([], V.map(function (o) { return o.pts; }));
      var ymax = Math.max(10, Math.ceil((d3.max(all, function (q) { return q.v; }) || 10) / 10) * 10);
      var X = d3.scaleUtc().domain([d0, d1]).range([gL, gR]), Y = d3.scaleLinear().domain([0, ymax]).range([gB, gT]);
      x.font = '400 24px ' + SANS; x.textAlign = 'right';
      Y.ticks(5).forEach(function (t) { x.strokeStyle = LINE; x.lineWidth = t === 0 ? 2 : 1; x.beginPath(); x.moveTo(gL, Y(t)); x.lineTo(gR, Y(t)); x.stroke(); x.fillStyle = MU; x.fillText(t + (t === ymax ? ' %' : ''), gL - 12, Y(t) + 8); });
      x.textAlign = 'center';
      var px = -1e9; X.ticks(6).forEach(function (t) { if (X(t) - px < 150) return; px = X(t); x.fillText(t.toLocaleDateString('fr-FR', { month: 'short', year: 'numeric', timeZone: 'UTC' }), X(t), gB + 40); });
      x.textAlign = 'left';
      [V[3], V[1], V[0], V[2]].forEach(function (o) {
        if (!o.pts.length) return; var s = o.s;
        x.strokeStyle = s.k === 'img' ? GR : s.k === 'adh' ? OX : cc; x.lineWidth = s.k === 'int' ? 7 : 6; x.lineJoin = 'round'; x.lineCap = s.k === 'img' ? 'round' : 'butt';
        x.setLineDash(s.k === 'img' ? [1, 13] : s.k === 'adh' ? [20, 7, 4, 7] : s.dash ? [16, 11] : []);
        x.beginPath(); o.pts.forEach(function (q, n) { if (n) x.lineTo(X(q.d), Y(q.v)); else x.moveTo(X(q.d), Y(q.v)); }); x.stroke(); x.setLineDash([]);
        var q = o.pts[o.pts.length - 1]; x.fillStyle = x.strokeStyle; x.beginPath(); x.arc(X(q.d), Y(q.v), 9, 0, 7); x.fill();
      });
      // Date, règle et sources.
      var wrap = function (t, maxW) { var w = t.split(' '), L = [], l = ''; w.forEach(function (m) { var e = l ? l + ' ' + m : m; if (x.measureText(e).width > maxW && l) { L.push(l); l = m; } else l = e; }); if (l) L.push(l); return L; };
      var srcs = function (g) { var par = {}, ordre = []; SRC[g].forEach(function (S0) { var n = S0.institut.replace('Toluna ', '').replace('-Fiducial', ''); if (!par[n]) { par[n] = []; ordre.push(n); } par[n].push(S0.commanditaire.replace('CommStrat et ', '')); }); return ordre.map(function (n) { return n + ' pour ' + par[n].join(' et '); }).join(', '); };
      var y0 = 1082;
      x.fillStyle = FG; x.font = '500 25px ' + SANS;
      wrap('Moyennes au ' + dfr(last) + '. Quatre questions différentes, qui ne s\'additionnent pas.', W - 2 * pad).forEach(function (l) { x.fillText(l, pad, y0); y0 += 34; });
      x.fillStyle = MU; x.font = '400 22px ' + SANS; y0 += 4;
      wrap('Intentions de vote : sondages de premier tour, moyenne sur 30 jours. Potentiel : ' + srcs('potentiel') + '. Popularité : ' + srcs('image') + '. Soutien ou sympathie : ' + srcs('adhesion') + '.', W - 2 * pad).slice(0, 4).forEach(function (l) { x.fillText(l, pad, y0); y0 += 30; });
      x.fillStyle = BLEU; x.font = '700 32px ' + SANS; x.fillText('concret2027.fr/barometre', pad, H - 40);
      return c;
    }
    var sb = $('pot-share');
    if (sb) sb.addEventListener('click', function () {
      if (!window.ConcretPartage || !ConcretPartage.image) return;
      var l = sb.textContent; sb.textContent = 'Préparation…'; sb.disabled = true;
      var f = document.fonts && document.fonts.load ? Promise.all(['700 32px "Inter Tight"', '400 30px "Inter Tight"', '500 76px "Newsreader"'].map(function (q) { return document.fonts.load(q).catch(function () {}); })) : Promise.resolve();
      f.then(function () { return ConcretPartage.image(carte(), full(cur) + ' : intentions de vote, potentiel, popularité', sb); })
        .then(function () { sb.textContent = l; }, function () { sb.textContent = 'L\'image n\'a pas pu être préparée. Réessayer'; })
        .then(function () { sb.disabled = false; });
    });
    maj();
    var lw = box.clientWidth; if (window.ResizeObserver) new ResizeObserver(function () { if (Math.abs(box.clientWidth - lw) > 30) { lw = box.clientWidth; dessine(); } }).observe(box);
  }
})();
