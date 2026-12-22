/* Canapé TV (LG webOS) — « Tout voir » : une rangée entière en grille, triable de A à Z. */
(function (global) {
  'use strict';
  var U = global.U, App = global.App, UserData = global.UserData;

  var GAP = 1.4, LEFT = 4.5, WIDTH = 111, TOP = 12.5, BOTTOM = 66;

  function sortKey(it) {
    var n = String((it.kind === 'episode' ? it.seriesName : it.name) || '').toLowerCase();
    return n.replace(/^\W+/, '').replace(/[àâä]/g, 'a').replace(/[éèêë]/g, 'e').replace(/[îï]/g, 'i').replace(/[ôö]/g, 'o').replace(/[ùûü]/g, 'u').replace(/ç/g, 'c');
  }

  function GridScreen(row) {
    var self = this;
    this.row = row;
    this.type = row.type || 'poster';
    var T = global.TILE[this.type];
    this.cols = Math.max(1, Math.floor((WIDTH + GAP) / (T.w + GAP)));
    this.cellW = T.w + GAP;
    this.cellH = T.h + T.cap + 2.2;
    this.visRows = Math.max(1, Math.floor((BOTTOM - TOP) / this.cellH));
    this.sort = 'origin';
    this.i = 0;
    this.top = 0;
    this.zone = 'grid';

    this.el = U.el('div', 'screen gridview');
    var head = U.el('div', 'grid-head');
    head.appendChild(U.el('div', 'grid-title', row.title));
    this.count = U.el('div', 'grid-count', '');
    head.appendChild(this.count);
    this.sortEls = [['origin', 'Ordre de la playlist'], ['az', 'A → Z'], ['za', 'Z → A']].map(function (o) {
      var e = U.el('div', 'grid-sort', o[1]);
      e.__id = o[0];
      U.pointer(e, null, function () { self.zone = 'sort'; self.setSort(o[0]); });
      head.appendChild(e);
      return e;
    });
    this.letter = U.el('div', 'grid-letter', '');
    head.appendChild(this.letter);
    this.el.appendChild(head);
    this.box = U.el('div', 'grid-box');
    this.el.appendChild(this.box);
    this.hint = U.el('div', 'hint', '');
    this.el.appendChild(this.hint);
    this.epgMap = {};
    this.setSort('origin', true);
  }

  GridScreen.prototype.setSort = function (id, first) {
    var cur = this.items && this.items[this.i];
    this.sort = id;
    var list = this.row.items.slice();
    if (id !== 'origin') {
      list.sort(function (a, b) { var x = sortKey(a), y = sortKey(b); return x < y ? -1 : x > y ? 1 : 0; });
      if (id === 'za') list.reverse();
    }
    this.items = list;
    this.i = 0;
    if (!first && cur && this.zone === 'grid') { var k = list.indexOf(cur); if (k >= 0) this.i = k; }
    this.top = 0;
    this.count.textContent = list.length + (list.length > 1 ? ' titres' : ' titre');
    this.render(true);
  };

  GridScreen.prototype.render = function (force) {
    var self = this;
    var r = Math.floor(this.i / this.cols);
    if (r < this.top) this.top = r;
    else if (r >= this.top + this.visRows) this.top = r - this.visRows + 1;
    if (!force && this.top === this.shownTop) return this.paint();
    this.shownTop = this.top;
    U.clear(this.box);
    this.tiles = {};
    var from = this.top * this.cols, to = Math.min(this.items.length, (this.top + this.visRows) * this.cols);
    var lives = [];
    for (var j = from; j < to; j++) {
      (function (j) {
        var it = self.items[j];
        var t = global.buildTile(it, self.type);
        var rr = Math.floor(j / self.cols) - self.top, cc = j % self.cols;
        t.style.left = (cc * self.cellW) + 'rem';
        t.style.top = (rr * self.cellH) + 'rem';
        U.pointer(t, function () {
          if (self.zone === 'grid' && self.i === j) return;
          self.zone = 'grid'; self.i = j; self.paint();
        }, function () { self.zone = 'grid'; self.i = j; self.open(); });
        self.box.appendChild(t);
        self.tiles[j] = t;
        if (it.kind === 'live') { lives.push(it); if (self.epgMap[it.epgKey]) global.fillNow(t, it, self.epgMap); }
      })(j);
    }
    if (lives.length && global.Epg) {
      var token = this.epgToken = {};
      global.Epg.now(lives, function (map) {
        if (token !== self.epgToken) return;
        U.extend(self.epgMap, map || {});
        for (var k in self.tiles) if (self.tiles.hasOwnProperty(k) && self.items[k].kind === 'live') global.fillNow(self.tiles[k], self.items[k], self.epgMap);
      });
    }
    this.paint();
  };

  GridScreen.prototype.paint = function () {
    for (var k in this.tiles) if (this.tiles.hasOwnProperty(k)) this.tiles[k].classList.toggle('focus', this.zone === 'grid' && +k === this.i);
    var self = this;
    U.each(this.sortEls, function (e) {
      e.className = 'grid-sort' + (e.__id === self.sort ? ' active' : '') + (self.zone === 'sort' && e.__id === self.sort ? ' focus' : '');
    });
    var it = this.items[this.i];
    this.letter.textContent = this.sort !== 'origin' && it ? (sortKey(it).charAt(0) || '#').toUpperCase() : '';
    var h = this.zone === 'sort'
      ? '<span class="k">◀ ▶</span> Trier &nbsp; <span class="k">▼</span> Revenir à la grille'
      : '<span class="k">OK</span> Ouvrir &nbsp; <span class="k k-red"></span> Ma liste &nbsp; <span class="k">CH ▲▼</span> Page' +
        (this.sort !== 'origin' ? ' &nbsp; <span class="k">◀◀ ▶▶</span> Lettre précédente / suivante' : '') + ' &nbsp; <span class="k">▲</span> Trier';
    if (this.hint.innerHTML !== h) this.hint.innerHTML = h;
  };

  GridScreen.prototype.move = function (d) {
    var n = this.items.length;
    var i = Math.max(0, Math.min(n - 1, this.i + d));
    if (i === this.i) return;
    this.i = i;
    this.render();
  };

  // ◀◀ ▶▶ en tri alphabétique : saute à la lettre suivante / précédente
  GridScreen.prototype.jumpLetter = function (d) {
    var cur = (sortKey(this.items[this.i]).charAt(0) || '');
    var i = this.i;
    while (i + d >= 0 && i + d < this.items.length && (sortKey(this.items[i + d]).charAt(0) || '') === cur) i += d;
    if (d < 0) {
      // début de la lettre précédente
      i = Math.max(0, i - 1);
      var prev = sortKey(this.items[i]).charAt(0) || '';
      while (i > 0 && (sortKey(this.items[i - 1]).charAt(0) || '') === prev) i--;
      if (i === this.i) return;
    } else {
      i = Math.min(this.items.length - 1, i + 1);
    }
    this.i = i;
    this.render();
  };

  GridScreen.prototype.open = function () {
    global.Screens.openItem(this.items[this.i], { title: this.row.title, items: this.items });
  };

  GridScreen.prototype.onKey = function (k) {
    if (k === 'back') return App.pop();
    if (!this.items.length) return;
    if (this.zone === 'sort') {
      var ids = ['origin', 'az', 'za'], si = ids.indexOf(this.sort);
      if (k === 'left' && si > 0) this.setSort(ids[si - 1]);
      else if (k === 'right' && si < 2) this.setSort(ids[si + 1]);
      else if (k === 'down' || k === 'enter') { this.zone = 'grid'; this.paint(); }
      return;
    }
    if (k === 'left') { if (this.i % this.cols > 0) this.move(-1); }
    else if (k === 'right') { if (this.i % this.cols < this.cols - 1) this.move(1); }
    else if (k === 'up') { if (this.i < this.cols) { this.zone = 'sort'; this.paint(); } else this.move(-this.cols); }
    else if (k === 'down') { if (Math.floor(this.i / this.cols) < Math.floor((this.items.length - 1) / this.cols)) this.move(this.cols); }
    else if (k === 'chdown') this.move(this.cols * this.visRows);
    else if (k === 'chup') this.move(-this.cols * this.visRows);
    else if (k === 'ff' && this.sort !== 'origin') this.jumpLetter(1);
    else if (k === 'rw' && this.sort !== 'origin') this.jumpLetter(-1);
    else if (k === 'enter') this.open();
    else if (k === 'red') {
      var self = this, it = this.items[this.i];
      global.Screens.toggleFav(it.realItem || it, function () { self.render(true); });
    }
  };

  GridScreen.prototype.onWheel = function (k) {
    if (k === 'down') this.move(this.cols);
    else if (k === 'up' && this.i >= this.cols) this.move(-this.cols);
  };

  GridScreen.prototype.onShow = function (first) { if (!first) this.render(true); };

  global.GridScreen = GridScreen;
})(window);
