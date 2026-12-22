/* Canapé TV (LG webOS) — Guide TV en grille : les chaînes en lignes, les programmes sur une frise horaire. */
(function (global) {
  'use strict';
  var U = global.U, App = global.App, Library = global.Library, UserData = global.UserData;

  var HALF = 30 * 60000;      // une colonne = 30 min
  var SPAN = 4;               // 2 heures visibles
  var ROWS = 7;               // chaînes visibles
  var MAX_AHEAD = 12 * 2;     // on peut avancer de 12 heures

  function floorHalf(t) { return Math.floor(t / HALF) * HALF; }

  function GuideScreen(startGroup) {
    var self = this;
    this.el = U.el('div', 'screen guide');
    var head = U.el('div', 'guide-head');
    head.appendChild(U.el('div', 'brand', 'canapé'));
    head.appendChild(U.el('div', 'guide-title', 'Guide TV'));
    this.clock = U.el('div', 'guide-clock', '');
    head.appendChild(this.clock);
    this.el.appendChild(head);

    // programme sélectionné
    this.info = U.el('div', 'guide-info');
    this.infoTime = U.el('div', 'guide-info-time');
    this.infoTitle = U.el('div', 'guide-info-title');
    this.infoDesc = U.el('div', 'guide-info-desc');
    this.info.appendChild(this.infoTime);
    this.info.appendChild(this.infoTitle);
    this.info.appendChild(this.infoDesc);
    this.el.appendChild(this.info);

    this.catBox = U.el('div', 'guide-cats');
    this.el.appendChild(this.catBox);
    this.timeBar = U.el('div', 'guide-times');
    this.el.appendChild(this.timeBar);
    this.grid = U.el('div', 'guide-grid');
    this.el.appendChild(this.grid);
    this.empty = U.el('div', 'guide-empty', '');
    this.el.appendChild(this.empty);
    this.hint = U.el('div', 'hint', '');
    this.el.appendChild(this.hint);

    this.cats = this.buildCats();
    this.ci = 0;
    if (startGroup) for (var i = 0; i < this.cats.length; i++) if (this.cats[i].name === startGroup) this.ci = i;
    this.zone = 'grid';
    this.offset = 0;          // nombre de demi-heures après le début
    this.focusTime = Date.now();
    this.epg = {};
    this.selectCat(this.ci);
    this.clockTimer = setInterval(function () { self.tick(); }, 30000);
    this.tick();
  }

  GuideScreen.prototype.buildCats = function () {
    var d = Library.data || {};
    var hideAdult = global.Settings.get().hideAdult;
    var cats = [];
    var favs = UserData.favorites().filter(function (x) { return x.kind === 'live'; })
      .map(function (x) { return Library.byId(x.id) || x; })
      .filter(function (x) { return !Library.blocked(x.group, hideAdult); });
    if (favs.length) cats.push({ name: 'Mes chaînes', items: favs });
    U.each(d.liveGroups || [], function (g) { if (g.items.length) cats.push({ name: g.name, items: g.items }); });
    return cats;
  };

  GuideScreen.prototype.start = function () { return floorHalf(Date.now()); };
  GuideScreen.prototype.winStart = function () { return this.start() + this.offset * HALF; };
  GuideScreen.prototype.winEnd = function () { return this.winStart() + SPAN * HALF; };

  GuideScreen.prototype.selectCat = function (i) {
    var self = this;
    this.ci = i;
    var cat = this.cats[i];
    this.channels = cat ? cat.items : [];
    this.ri = 0;
    this.top = 0;
    this.pi = 0;
    U.clear(this.catBox);
    this.catEls = this.cats.map(function (c, j) {
      var e = U.el('div', 'guide-cat', c.name);
      U.pointer(e, function () { self.zone = 'cats'; if (self.ci !== j) self.selectCat(j); else self.paint(); });
      self.catBox.appendChild(e);
      return e;
    });
    this.empty.textContent = this.cats.length ? '' : 'Aucune chaîne dans cette playlist.';
    this.render();
  };

  // Programmes d'une chaîne dans la fenêtre affichée (avec des cases « pas d'information » pour les trous).
  GuideScreen.prototype.blocks = function (ch) {
    var list = this.epg[ch.epgKey], a = this.winStart(), b = this.winEnd(), out = [];
    if (!list) return [{ s: a, e: b, t: ch.epgKey ? 'Chargement…' : 'Pas de programme', none: true }];
    var t = a;
    U.each(list, function (p) {
      if (p.e <= a || p.s >= b) return;
      if (p.s > t + 60000) out.push({ s: t, e: p.s, t: 'Pas d\'information', none: true });
      out.push(p);
      t = Math.max(t, p.e);
    });
    if (t < b - 60000) out.push({ s: t, e: b, t: out.length ? 'Pas d\'information' : 'Pas de programme', none: true });
    return out;
  };

  GuideScreen.prototype.render = function () {
    var self = this;
    var a = this.winStart(), now = Date.now();
    // frise horaire
    U.clear(this.timeBar);
    for (var c = 0; c < SPAN; c++) {
      var lab = U.el('div', 'guide-time', U.hhmm(a + c * HALF));
      lab.style.left = (c * 100 / SPAN) + '%';
      this.timeBar.appendChild(lab);
    }
    if (this.offset === 0) {
      var nowLab = U.el('div', 'guide-time-now', 'Maintenant ' + U.hhmm(now));
      nowLab.style.left = ((now - a) / (SPAN * HALF) * 100) + '%';
      this.timeBar.appendChild(nowLab);
    }
    // lignes visibles
    U.clear(this.grid);
    this.rowEls = [];
    var vis = this.channels.slice(this.top, this.top + ROWS);
    U.each(vis, function (ch, k) {
      var ri = self.top + k;
      var row = U.el('div', 'guide-row');
      var name = U.el('div', 'guide-chan');
      if (ch.num) name.appendChild(U.el('span', 'guide-num', String(ch.num)));
      var logo = U.img(ch.logo, 'guide-logo', ch.name);
      name.appendChild(logo);
      name.appendChild(U.el('span', 'guide-chan-name', ch.name));
      if (UserData.isFavorite(ch.id)) name.appendChild(U.el('span', 'guide-fav', '♥'));
      row.appendChild(name);
      var line = U.el('div', 'guide-line');
      var blocks = self.blocks(ch);
      var els = blocks.map(function (p, pi) {
        var s = Math.max(p.s, a), e = Math.min(p.e, self.winEnd());
        var be = U.el('div', 'guide-prog' + (p.none ? ' none' : '') + (p.s <= now && p.e > now ? ' live' : ''));
        be.style.left = ((s - a) / (SPAN * HALF) * 100) + '%';
        be.style.width = ((e - s) / (SPAN * HALF) * 100) + '%';
        be.appendChild(U.el('div', 'guide-prog-title', (p.s < a ? '‹ ' : '') + p.t));
        if (!p.none && e - s >= 20 * 60000) be.appendChild(U.el('div', 'guide-prog-time', U.hhmm(p.s) + ' – ' + U.hhmm(p.e)));
        U.pointer(be, function () {
          if (self.zone === 'grid' && self.ri === ri && self.pi === pi) return;
          self.zone = 'grid'; self.ri = ri; self.pi = pi; self.focusTime = Math.max(p.s, a); self.paint();
        }, function () { self.zone = 'grid'; self.ri = ri; self.pi = pi; self.activate(); });
        line.appendChild(be);
        return be;
      });
      if (self.offset === 0) {
        var mark = U.el('div', 'guide-now');
        mark.style.left = ((now - a) / (SPAN * HALF) * 100) + '%';
        line.appendChild(mark);
      }
      row.appendChild(line);
      self.grid.appendChild(row);
      self.rowEls.push({ blocks: blocks, els: els, ch: ch });
    });
    this.pi = this.pickAt(this.focusTime);
    this.paint();
    this.load();
  };

  // la case qui couvre l'heure t sur la ligne sélectionnée (on garde l'heure en changeant de chaîne)
  GuideScreen.prototype.pickAt = function (t) {
    var r = this.rowEls[this.ri - this.top];
    if (!r) return 0;
    for (var i = 0; i < r.blocks.length; i++) if (r.blocks[i].s <= t && r.blocks[i].e > t) return i;
    return t >= this.winEnd() ? r.blocks.length - 1 : 0;
  };

  GuideScreen.prototype.load = function () {
    var self = this;
    var want = this.channels.slice(this.top, this.top + ROWS * 2).filter(function (c) { return c.epgKey && !self.epg[c.epgKey]; });
    if (!want.length) return;
    var token = this.loadToken = {};
    global.Epg.grid(want, function (map) {
      if (token !== self.loadToken) return;
      U.each(want, function (c) { self.epg[c.epgKey] = map[c.epgKey] || []; });
      if (App.top() === self) self.render();
    });
  };

  GuideScreen.prototype.current = function () {
    var r = this.rowEls[this.ri - this.top];
    return r ? { ch: r.ch, p: r.blocks[this.pi] } : null;
  };

  GuideScreen.prototype.paint = function () {
    var i, j;
    for (i = 0; i < (this.catEls || []).length; i++) {
      this.catEls[i].className = 'guide-cat' + (i === this.ci ? ' active' : '') + (this.zone === 'cats' && i === this.ci ? ' focus' : '');
    }
    for (i = 0; i < this.rowEls.length; i++) {
      for (j = 0; j < this.rowEls[i].els.length; j++) {
        this.rowEls[i].els[j].classList.toggle('focus', this.zone === 'grid' && i === this.ri - this.top && j === this.pi);
      }
      this.grid.children[i].className = 'guide-row' + (i === this.ri - this.top ? ' sel' : '');
    }
    if (this.catEls[this.ci] && this.catEls[this.ci].scrollIntoView && this.zone === 'cats') {
      var box = this.catBox, ce = this.catEls[this.ci];
      if (ce.offsetLeft < box.scrollLeft) box.scrollLeft = ce.offsetLeft;
      else if (ce.offsetLeft + ce.offsetWidth > box.scrollLeft + box.clientWidth) box.scrollLeft = ce.offsetLeft + ce.offsetWidth - box.clientWidth;
    }
    var cur = this.current(), now = Date.now();
    if (cur && cur.p) {
      var p = cur.p;
      var when = p.none ? '' : U.hhmm(p.s) + ' – ' + U.hhmm(p.e) + '   ·   ' + Math.round((p.e - p.s) / 60000) + ' min';
      if (!p.none && p.s <= now && p.e > now) when = 'EN DIRECT   ·   ' + when + '   ·   encore ' + Math.max(1, Math.round((p.e - now) / 60000)) + ' min';
      this.infoTime.textContent = (cur.ch.num ? cur.ch.num + '  ·  ' : '') + cur.ch.name + (when ? '   ·   ' + when : '');
      this.infoTitle.textContent = p.none ? cur.ch.name : p.t;
      this.infoDesc.textContent = p.none ? (cur.ch.epgKey ? 'Pas d\'information sur ce programme.' : 'Pas de guide pour cette chaîne.') : (p.d || '');
    } else {
      this.infoTime.textContent = ''; this.infoTitle.textContent = ''; this.infoDesc.textContent = '';
    }
    var live = cur && cur.p && cur.p.s <= now && cur.p.e > now;
    this.hint.innerHTML = this.zone === 'grid'
      ? '<span class="k">OK</span> ' + (live || (cur && cur.p && cur.p.none && this.offset === 0) ? 'Regarder' : 'Regarder la chaîne') +
        ' &nbsp; <span class="k k-red"></span> Ma liste &nbsp; <span class="k">CH ▲▼</span> Page &nbsp; <span class="k">◀◀ ▶▶</span> ±2 h'
      : '<span class="k">◀ ▶</span> Catégorie &nbsp; <span class="k">▼</span> Programmes';
  };

  GuideScreen.prototype.tick = function () {
    var d = new Date();
    this.clock.textContent = U.hhmm(d.getTime());
    // à chaque nouvelle demi-heure, la frise avance toute seule
    var st = this.start();
    if (this.lastStart && st !== this.lastStart) {
      if (this.offset > 0) this.offset--;
      this.render();
    } else if (this.lastStart && this.offset === 0 && App.top() === this) {
      var marks = this.grid.querySelectorAll('.guide-now');
      var pct = ((Date.now() - this.winStart()) / (SPAN * HALF) * 100) + '%';
      for (var i = 0; i < marks.length; i++) marks[i].style.left = pct;
      var lab = this.timeBar.querySelector('.guide-time-now');
      if (lab) { lab.style.left = pct; lab.textContent = 'Maintenant ' + U.hhmm(Date.now()); }
    }
    this.lastStart = st;
  };

  GuideScreen.prototype.activate = function () {
    var cur = this.current();
    if (!cur) return;
    var cat = this.cats[this.ci];
    global.Player.play(cur.ch, { title: cat ? cat.name : 'Guide TV', items: this.channels });
  };

  GuideScreen.prototype.moveRow = function (d) {
    var n = this.channels.length;
    if (!n) return;
    var ri = Math.max(0, Math.min(n - 1, this.ri + d));
    if (ri === this.ri) return;
    this.ri = ri;
    var oldTop = this.top;
    if (ri < this.top) this.top = ri;
    else if (ri >= this.top + ROWS) this.top = ri - ROWS + 1;
    if (this.top !== oldTop) this.render();
    else { this.pi = this.pickAt(this.focusTime); this.paint(); }
  };

  GuideScreen.prototype.shift = function (d) {
    var off = Math.max(0, Math.min(MAX_AHEAD, this.offset + d));
    if (off === this.offset) return false;
    this.offset = off;
    return true;
  };

  GuideScreen.prototype.moveProg = function (d) {
    var r = this.rowEls[this.ri - this.top];
    if (!r) return;
    var p = r.blocks[this.pi];
    if (d > 0) {
      if (this.pi < r.blocks.length - 1) { this.pi++; this.focusTime = r.blocks[this.pi].s; }
      else if (this.shift(2)) { this.focusTime = Math.max(p.e, this.winStart()); this.render(); return; }
    } else {
      if (this.pi > 0) { this.pi--; this.focusTime = Math.max(r.blocks[this.pi].s, this.winStart()); }
      else if (this.shift(-2)) { this.focusTime = Math.max(p.s - 1, this.winStart()); this.focusTime = Math.min(this.focusTime, this.winEnd() - 1); this.render(); return; }
    }
    this.paint();
  };

  GuideScreen.prototype.onKey = function (k) {
    if (k === 'back') {
      if (this.zone === 'grid' && this.offset > 0) { this.offset = 0; this.focusTime = Date.now(); this.render(); return; }
      return App.pop();
    }
    if (!this.cats.length) return;
    if (this.zone === 'cats') {
      if (k === 'left' && this.ci > 0) this.selectCat(this.ci - 1);
      else if (k === 'right' && this.ci < this.cats.length - 1) this.selectCat(this.ci + 1);
      else if ((k === 'down' || k === 'enter') && this.channels.length) { this.zone = 'grid'; this.paint(); }
      return;
    }
    if (k === 'up') { if (this.ri === 0) { this.zone = 'cats'; this.paint(); } else this.moveRow(-1); }
    else if (k === 'down') this.moveRow(1);
    else if (k === 'chup') this.moveRow(-ROWS);
    else if (k === 'chdown') this.moveRow(ROWS);
    else if (k === 'left') this.moveProg(-1);
    else if (k === 'right') this.moveProg(1);
    else if (k === 'ff') { if (this.shift(4)) { this.focusTime = this.winStart(); this.render(); } }
    else if (k === 'rw') { if (this.shift(-4)) { this.focusTime = this.offset ? this.winStart() : Date.now(); this.render(); } }
    else if (k === 'enter' || k === 'play') this.activate();
    else if (k === 'red') {
      var cur = this.current();
      if (!cur) return;
      var on = UserData.toggleFavorite(cur.ch);
      global.toast(on ? 'Ajouté à Mes chaînes' : 'Retiré de Mes chaînes');
      this.render();
    }
  };

  GuideScreen.prototype.onWheel = function (k) {
    if (k === 'up' || k === 'down') this.moveRow(k === 'down' ? 1 : -1);
  };

  GuideScreen.prototype.onShow = function (first) { if (!first) { this.focusTime = Math.max(this.focusTime, Date.now()); this.render(); } };
  GuideScreen.prototype.destroy = function () { clearInterval(this.clockTimer); };

  global.GuideScreen = GuideScreen;
})(window);
