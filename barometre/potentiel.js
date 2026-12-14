// « Intentions de vote, potentiel, image » : pour un candidat à la fois, trois mesures sur une même échelle de temps.
// Intentions : moyenne des sondages du Baromètre (data.json, sondages_t1), même règle que les courbes du premier tour.
// Potentiel (Toluna Harris Interactive) et image positive (Elabe) : donnees/potentiel.json, lu dans les notices de la
// Commission des sondages par outils/potentiel.py. Aucun chiffre écrit ici.
(function () {
  'use strict';
  var box = document.getElementById('pot-chart'); if (!box || !window.d3) return;
  var $ = function (id) { return document.getElementById(id); };
  var J = 864e5, nf = function (v) { return (Math.round(v * 10) / 10).toLocaleString('fr-FR'); };
  var esc = function (s) { return String(s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); };
  var dfr = function (d) { return new Date(d + 'T12:00:00Z').toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }); };
  var lire = function (u) { return fetch(u, { cache: 'no-cache' }).then(function (r) { if (!r.ok) throw new Error(u + ' : ' + r.status); return r.json(); }); };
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
    var SP = P.series.potentiel, SI = P.series.image;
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
    var vagues = function (S, c) { return S.vagues.filter(function (v) { return v.valeurs[c] != null; }).map(function (v) { return { d: new Date(v.date), v: +v.valeurs[c], vg: v }; }); };
    // Candidats : ceux de la dernière vague du potentiel testés dans les sondages des 30 derniers jours, du plus haut potentiel au plus bas.
    var from30 = new Date(Date.parse(last) - 30 * J).toISOString().slice(0, 10), testes = {};
    T1.forEach(function (r) { if (r.date >= from30) testes[r.candidat] = 1; });
    var dv = SP.vagues[SP.vagues.length - 1].valeurs;
    var CANDS = Object.keys(dv).filter(function (c) { return testes[c]; }).sort(function (a, b) { return dv[b] - dv[a]; });
    if (!CANDS.length) { box.textContent = 'Aucun candidat à afficher.'; return; }
    var cur = CANDS[0], PER = 'an';
    try { var m = localStorage.getItem('concret-pot-cand'); if (m && CANDS.indexOf(m) >= 0) cur = m; } catch (e) {}
    var bc = $('pot-cands');
    bc.innerHTML = CANDS.map(function (c) { return '<button type="button" data-c="' + esc(c) + '" aria-pressed="' + (c === cur) + '">' + esc(c) + '</button>'; }).join('');
    bc.addEventListener('click', function (e) { var b = e.target.closest('button'); if (!b) return; cur = b.dataset.c; try { localStorage.setItem('concret-pot-cand', cur); } catch (x) {} maj(); });
    document.querySelectorAll('#pot-per button').forEach(function (b) { b.addEventListener('click', function () { PER = b.dataset.p; document.querySelectorAll('#pot-per button').forEach(function (x) { x.setAttribute('aria-pressed', x === b ? 'true' : 'false'); }); dessine(); }); });
    // Sources, sous le graphique (lues dans le fichier).
    var lien = function (v) { return '<a href="' + esc(v.url) + '" rel="noopener">notice ' + esc(v.notice) + '</a>'; };
    $('pot-sources').insertAdjacentHTML('beforeend',
      '<p><b>Intentions de vote</b> : sondages du premier tour du Baromètre, en % des suffrages exprimés ; chaque semaine, moyenne des scores du candidat dans les sondages des 30 jours précédents (15 au plus), comme sur la courbe du premier tour.</p>' +
      '<p><b>Potentiel électoral</b> : ' + esc(SP.institut) + ' pour ' + esc(SP.commanditaire) + ', « ' + esc(SP.question) + ' » ; ' + esc(SP.mesure) + '. Vagues : ' + SP.vagues.map(function (v) { return esc(v.terrain) + ' (' + lien(v) + ')'; }).join(', ') + '.</p>' +
      '<p><b>Image positive</b> : ' + esc(SI.institut) + ' pour ' + esc(SI.commanditaire) + ', « ' + esc(SI.question) + ' » ; ' + esc(SI.mesure) + '. Vagues : ' + SI.vagues.map(function (v) { return esc(v.terrain) + ' (' + lien(v) + ')'; }).join(', ') + '.</p>' +
      (P.ecartees && P.ecartees.length ? '<p>Non retenue : ' + P.ecartees.map(function (e) { return 'notice ' + esc(e.notice) + ', ' + esc(e.raison); }).join(' ; ') + '.</p>' : '') +
      '<p>Lu dans les notices de la Commission des sondages, mis à jour le ' + dfr(P.mis_a_jour.slice(0, 10)) + '.</p>');
    var S;
    function maj() {
      bc.querySelectorAll('button').forEach(function (b) { b.setAttribute('aria-pressed', b.dataset.c === cur ? 'true' : 'false'); });
      var c = col(cur);
      S = [
        { k: 'pot', nom: 'Potentiel', court: 'Potentiel', long: 'Pourraient voter pour ' + (cur === 'Le Pen' ? 'elle' : 'lui'), col: c, dash: '6 4', w: 2.5, pts: vagues(SP, cur) },
        { k: 'img', nom: 'Image positive', court: 'Image', long: 'En ont une image positive', col: BX.c ? BX.c('#64748b') : '#64748b', dash: '2 4', w: 2.5, pts: vagues(SI, cur) },
        { k: 'int', nom: 'Intentions de vote', court: 'Intentions', long: 'Intentions de vote', col: c, dash: null, w: 3, pts: intentions(cur) }
      ];
      var der = function (s) { return s.pts.length ? s.pts[s.pts.length - 1] : null; };
      var p = der(S[0]), i = der(S[1]), t = der(S[2]);
      $('pot-resume').innerHTML = '<b>' + esc(full(cur)) + '</b> : ' +
        (p ? '<b>' + nf(p.v) + ' %</b> des inscrits disent pouvoir voter pour ' + (cur === 'Le Pen' ? 'elle' : 'lui') + ' (terrain du ' + esc(p.vg.terrain.replace(/^du /, '')) + ')' : 'potentiel non mesuré') + ' ; ' +
        (t ? '<b>' + nf(t.v) + ' %</b> d\'intentions de vote (moyenne des sondages au ' + dfr(t.d.toISOString().slice(0, 10)) + ')' : 'pas d\'intentions de vote') + ' ; ' +
        (i ? '<b>' + nf(i.v) + ' %</b> des Français en ont une image positive (terrain du ' + esc(i.vg.terrain.replace(/^du /, '')) + ')' : 'image non mesurée par Elabe') + '.';
      dessine();
    }
    function dessine() {
      box.querySelectorAll('svg').forEach(function (n) { n.remove(); });
      var W = box.clientWidth || 600, H = 300, mL = 34, mR = W < 520 ? 78 : 150, mT = 14, mB = 26;
      var d1 = new Date(last), d0 = PER === 'an' ? new Date(Date.parse(last) - 365 * J) : new Date('2025-05-01');
      var garde = function (l) { return l.filter(function (q) { return q.d >= d0; }); };
      var V = S.map(function (s) { return { s: s, pts: garde(s.pts) }; });
      var all = [].concat.apply([], V.map(function (x) { return x.pts; }));
      var ymax = Math.max(10, Math.ceil((d3.max(all, function (q) { return q.v; }) || 10) / 10) * 10);
      var x = d3.scaleUtc().domain([d0, d1]).range([mL, W - mR]), y = d3.scaleLinear().domain([0, ymax]).range([H - mB, mT]);
      var svg = d3.select(box).append('svg').attr('viewBox', '0 0 ' + W + ' ' + H).attr('width', '100%').attr('role', 'img')
        .attr('aria-label', 'Intentions de vote, potentiel électoral et image positive de ' + full(cur));
      var g = svg.append('g').attr('font-size', 12).attr('fill', 'var(--color-fg-muted)');
      y.ticks(5).forEach(function (t) {
        g.append('line').attr('x1', mL).attr('x2', W - mR).attr('y1', y(t)).attr('y2', y(t)).attr('stroke', 'var(--color-border-line)').attr('stroke-width', t === 0 ? 1 : .5);
        g.append('text').attr('x', mL - 6).attr('y', y(t) + 4).attr('text-anchor', 'end').text(t + (t === ymax ? ' %' : ''));
      });
      var tk = BX.mois ? BX.mois(x, W - mL - mR) : d3.utcMonth.every(2);
      x.ticks(tk).forEach(function (t) { g.append('text').attr('x', x(t)).attr('y', H - 6).attr('text-anchor', 'middle').text(t.toLocaleDateString('fr-FR', { month: 'short', year: t.getUTCMonth() === 0 || PER !== 'an' ? '2-digit' : undefined, timeZone: 'UTC' })); });
      var line = d3.line().x(function (q) { return x(q.d); }).y(function (q) { return y(q.v); });
      var labels = [];
      V.forEach(function (o) {
        var s = o.s; if (!o.pts.length) return;
        svg.append('path').attr('d', line(o.pts)).attr('fill', 'none').attr('stroke', s.col).attr('stroke-width', s.w).attr('stroke-dasharray', s.dash).attr('stroke-linejoin', 'round');
        if (s.k !== 'int') o.pts.forEach(function (q) {
          svg.append('circle').attr('cx', x(q.d)).attr('cy', y(q.v)).attr('r', 4).attr('fill', s.k === 'img' ? 'var(--color-panel)' : s.col).attr('stroke', s.col).attr('stroke-width', 2)
            .append('title').text(s.nom + ' : ' + nf(q.v) + ' % (' + q.vg.terrain + ')');
        });
        var q = o.pts[o.pts.length - 1]; labels.push({ s: s, y: y(q.v), x: x(q.d), v: q.v });
      });
      // Étiquettes au bout de chaque courbe, écartées pour ne pas se chevaucher.
      labels.sort(function (a, b) { return a.y - b.y; });
      for (var k = 1; k < labels.length; k++) if (labels[k].y - labels[k - 1].y < 30) labels[k].y = labels[k - 1].y + 30;
      labels.forEach(function (l) {
        var t = svg.append('text').attr('x', W - mR + 8).attr('y', l.y).attr('font-size', 12.5).attr('fill', l.s.col);
        t.append('tspan').attr('font-weight', 700).text(nf(l.v) + ' %');
        t.append('tspan').attr('x', W - mR + 8).attr('dy', 14).attr('fill', 'var(--color-fg-muted)').text(W < 520 ? l.s.court : l.s.nom);
      });
      $('pot-leg').innerHTML = S.map(function (s) {
        return '<span><svg width="28" height="10" aria-hidden="true"><line x1="0" x2="28" y1="5" y2="5" stroke="' + s.col + '" stroke-width="' + s.w + '"' + (s.dash ? ' stroke-dasharray="' + s.dash + '"' : '') + '/></svg> ' + esc(s.nom) + (s.pts.length ? '' : ' (non mesuré)') + '</span>';
      }).join('');
      if (window.ConcretMenu && ConcretMenu.tableau) try {
        var T = {}; V.forEach(function (o) { if (o.s.k === 'int') return; o.pts.forEach(function (q) { var k = q.d.toISOString().slice(0, 10); (T[k] = T[k] || []).push({ n: o.s.nom, s: nf(q.v) + ' %' }); }); });
        ConcretMenu.tableau(box, Object.keys(T).sort().map(function (k) { return { t: dfr(k), rows: T[k] }; }), 'potentiel et image positive de ' + full(cur));
      } catch (e) {}
    }
    maj();
    var lw = box.clientWidth; if (window.ResizeObserver) new ResizeObserver(function () { if (Math.abs(box.clientWidth - lw) > 30) { lw = box.clientWidth; dessine(); } }).observe(box);
  }
})();
