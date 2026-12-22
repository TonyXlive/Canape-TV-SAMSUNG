/* Canapé TV — « Ton année » : le bilan du profil (comme le récapitulatif de fin d'année des plateformes). */
(function (global) {
  'use strict';
  var U = global.U, App = global.App;
  var MONTHS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
  var DAYS = ['dimanche', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi'];

  function StatsScreen(year) {
    this.el = U.el('div', 'screen stats');
    this.y = year || new Date().getFullYear();
    this.build();
  }

  StatsScreen.prototype.build = function () {
    var st = global.Stats.year(this.y), v = global.Viewers.active();
    U.clear(this.el);
    var wrap = U.el('div', 'stats-wrap');
    wrap.appendChild(U.el('div', 'brand', 'canapé'));
    wrap.appendChild(U.el('div', 'stats-kicker', 'Ton année ' + st.year + (global.Viewers.list().length > 1 ? ' · ' + v.name : '')));
    if (!st.episodes && !st.films && !st.hours) {
      wrap.appendChild(U.el('div', 'stats-big', 'Pas encore assez de souvenirs…'));
      wrap.appendChild(U.el('div', 'stats-text', 'Regarde quelques séries et films : ton bilan se remplira au fil de l\'année.'));
    } else {
      wrap.appendChild(U.el('div', 'stats-big', st.hours + ' h'));
      wrap.appendChild(U.el('div', 'stats-text', 'devant Canapé TV cette année (environ)'));
      var cards = U.el('div', 'stats-cards');
      function card(n, label) {
        var c = U.el('div', 'stats-card');
        c.appendChild(U.el('div', 'stats-card-n', String(n)));
        c.appendChild(U.el('div', 'stats-card-l', label));
        cards.appendChild(c);
      }
      card(st.episodes, st.episodes > 1 ? 'épisodes' : 'épisode');
      card(st.series, st.series > 1 ? 'séries' : 'série');
      card(st.films, st.films > 1 ? 'films' : 'film');
      wrap.appendChild(cards);
      if (st.top.length) {
        wrap.appendChild(U.el('div', 'stats-title', 'Tes séries de l\'année'));
        var ol = U.el('div', 'stats-top');
        U.each(st.top, function (t, i) {
          var row = U.el('div', 'stats-top-row');
          row.appendChild(U.el('div', 'stats-top-n', String(i + 1)));
          row.appendChild(U.el('div', 'stats-top-name', t.name));
          row.appendChild(U.el('div', 'stats-top-c', t.n + (t.n > 1 ? ' épisodes' : ' épisode')));
          ol.appendChild(row);
        });
        wrap.appendChild(ol);
      }
      var facts = [];
      if (st.bestMonth >= 0) facts.push('Ton mois le plus chargé : ' + MONTHS[st.bestMonth] + '.');
      if (st.bestDay && st.bestDayCount > 1) facts.push('Ton record : ' + st.bestDayCount + ' épisodes ou films le ' + DAYS[st.bestDay.getDay()] + ' ' + st.bestDay.getDate() + ' ' + MONTHS[st.bestDay.getMonth()] + '.');
      if (facts.length) wrap.appendChild(U.el('div', 'stats-facts', facts.join('\n')));
      // l'année en petites barres
      var max = Math.max.apply(null, st.months) || 1, bars = U.el('div', 'stats-bars');
      U.each(st.months, function (n, i) {
        var b = U.el('div', 'stats-bar');
        var f = U.el('div', 'stats-bar-fill');
        f.style.height = Math.round(n / max * 100) + '%';
        b.appendChild(f);
        b.appendChild(U.el('div', 'stats-bar-l', MONTHS[i].charAt(0).toUpperCase()));
        bars.appendChild(b);
      });
      wrap.appendChild(bars);
    }
    var hint = (global.Platform && global.Platform.isTouch) ? '' : 'RETOUR  Fermer     ◀ ▶  Autre année';
    if (hint) wrap.appendChild(U.el('div', 'stats-hint', hint));
    this.el.appendChild(wrap);
  };

  StatsScreen.prototype.onKey = function (k) {
    if (k === 'back' || k === 'enter') return App.pop();
    if (k === 'left') { this.y--; this.build(); }
    else if (k === 'right' && this.y < new Date().getFullYear()) { this.y++; this.build(); }
    else if (k === 'down' || k === 'up') {
      var w = this.el.firstChild;
      if (w) w.scrollTop += k === 'down' ? 300 : -300;
    }
  };

  global.StatsScreen = StatsScreen;
})(window);
