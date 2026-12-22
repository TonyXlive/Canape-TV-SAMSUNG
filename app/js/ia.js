/* Canapé TV — « Demande à Canapé » et « Choisis pour toi » : l'IA gratuite du site (Cloudflare) choisit dans
   TA playlist ce qui devrait te plaire. Commun à la TV, au téléphone et au site.
   L'appli prépare une petite liste de titres possibles (les « candidats ») ; l'IA choisit parmi eux et dit pourquoi.
   Sans IA (pas de site, quota du jour atteint, pas d'internet), on retombe sur les recommandations classiques. */
(function (global) {
  'use strict';
  var U = global.U, Library = global.Library, UserData = global.UserData, Net = global.Net;
  var App = global.App;
  var TOUCH = !!(global.Platform && global.Platform.isTouch);

  function norm(s) { return global.Featured ? global.Featured.norm(s) : String(s || '').toLowerCase(); }
  function cleanName(n) { return String(n || '').replace(/\s*\((19|20)\d\d\)\s*$/, '').trim(); }
  function yearOf(it) {
    var m = String(it.name || '').match(/\((19|20)\d\d\)/);
    return +(it.year || (m ? m[0].slice(1, 5) : 0)) || 0;
  }
  function today() { var d = new Date(); return d.getFullYear() + '-' + (d.getMonth() + 1) + '-' + d.getDate(); }
  function hideAdult() { return !!(global.Settings && global.Settings.get().hideAdult); }

  // ------------------------------------------------------------------ appel au site
  var Ai = {
    available: function () { return !!(global.Sync && global.Sync.siteUrl()); },

    post: function (body, cb) {
      var url = global.Sync.siteUrl() + '/ia', text = JSON.stringify(body);
      // envoyé en texte simple : la TV n'a pas besoin de demander la permission au site avant (plus fiable)
      U.json(url, { body: text, type: 'text/plain', timeout: 60000 }, function (err, data, status) {
        // la TV : si l'envoi direct échoue, on passe la demande dans l'adresse (comme pour charger une page)
        if (err && !status && Net && Net.mode !== 'web') return Ai.getPost(url, body, cb);
        cb(err, data, status);
      });
    },

    getPost: function (url, body, cb) {
      var b = U.extend({}, body), q;
      // adresse limitée (~12 000 caractères) : on retire des titres possibles en fin de liste jusqu'à ce que ça rentre
      for (var guard = 0; guard < 40; guard++) {
        q = url + '?d=' + encodeURIComponent(JSON.stringify(b));
        if (q.length < 12000 || !b.candidates || b.candidates.length < 15) break;
        b.candidates = b.candidates.slice(0, Math.floor(b.candidates.length * 0.8));
        if (b.history && b.history.length > 12) b.history = b.history.slice(0, 12);
      }
      U.json(q, { timeout: 60000 }, cb);
    },

    // ---------------------------------------------------------------- ce que le profil aime
    history: function () {
      var out = [];
      if (!global.Reco) return out;
      U.each(global.Reco.history().slice(0, 25), function (h) {
        var it = h.item, r = UserData.rating(it.id);
        out.push({ t: cleanName(it.name), r: r > 0 ? 1 : r < 0 ? -1 : 0, f: !!(UserData.watched()[it.id]) });
      });
      // ce qu'il n'aime pas aide aussi à choisir
      var likes = UserData.ratings();
      for (var id in likes) if (likes.hasOwnProperty(id) && likes[id].v < 0 && out.length < 30) {
        var it2 = Library.byId(id);
        if (it2) out.push({ t: cleanName(it2.name), r: -1 });
      }
      return out;
    },

    pool: function (kind) {
      var lib = Library.data, ha = hideAdult(), seen = global.Reco ? global.Reco.seenIds() : {};
      if (!lib) return [];
      var list = [];
      if (kind !== 'series') list = list.concat(lib.movies || []);
      if (kind !== 'movie') list = list.concat(lib.series || []);
      return list.filter(function (x) { return x && x.name && !seen[x.id] && !Library.blocked(x.group, ha); });
    },

    // version courte envoyée à l'IA
    pack: function (items) {
      return items.map(function (x) {
        var g = global.Genres ? global.Genres.get(x) : '';
        return { t: cleanName(x.name), y: yearOf(x) || '', k: x.kind, g: String(g || Library.niceGroup(x.group) || '').slice(0, 50) };
      });
    },

    // ---------------------------------------------------------------- candidats
    // « Choisis pour toi » : proches de ce qu'il a regardé, populaires, bien notés, et un peu de hasard
    dailyCandidates: function (max) {
      var pool = Ai.pool(), score = {}, byId = {};
      U.each(pool, function (x) { byId[x.id] = x; });
      function add(id, s) { if (byId[id]) score[id] = (score[id] || 0) + s; }
      if (global.Reco) {
        var seen = global.Reco.seenIds();
        U.each(global.Reco.history().slice(0, 6), function (h, i) {
          U.each(global.Reco.similar(h.item, 25, seen), function (x, j) { add(x.id, 6 - i * 0.5 - j * 0.1); });
        });
      }
      if (global.Featured) U.each(['movie', 'series'], function (k) {
        U.each(global.Featured.pick(k, 60), function (f) { add(f.id, 3 + (60 - (f.rank || 60)) / 30); });
      });
      // un peu de hasard (le même toute la journée)
      var seed = 0, d = today();
      for (var i = 0; i < d.length; i++) seed = (seed * 31 + d.charCodeAt(i)) % 100000;
      U.each(pool, function (x, i2) {
        var r = ((i2 * 9301 + seed * 49297) % 233280) / 233280;
        add(x.id, (x.rating || 0) * 0.4 + r * 1.5);
      });
      var ids = Object.keys(score).sort(function (a, b) { return score[b] - score[a]; });
      return ids.slice(0, max || 180).map(function (id) { return byId[id]; });
    },

    // « Demande à Canapé » : les titres qui collent aux critères compris par l'IA
    askCandidates: function (crit, query, max) {
      crit = crit || {};
      var kind = crit.type === 'movie' || crit.type === 'series' ? crit.type : '';
      var pool = Ai.pool(kind), scored = [];
      var words = [];
      U.each([].concat(crit.mots || [], String(query || '').split(/[\s,.;!?'’]+/)), function (w) {
        w = norm(w);
        if (w.length > 3 && words.indexOf(w) < 0 && !/^(comme|serie|series|film|films|avec|pour|dans|quelque|chose|envie|regarder|veux|une|des)$/.test(w)) words.push(w);
      });
      var genres = [];
      U.each(crit.genres || [], function (g) { g = norm(g).replace(/s$/, ''); if (g.length > 6) g = g.slice(0, 6); if (g.length > 2) genres.push(g); });
      var titles = [];
      U.each(crit.titres || [], function (t) { t = norm(cleanName(t)); if (t.length > 1) titles.push(t); });
      // titres cités ou ressemblants trouvés dans la playlist → leurs « proches » comptent aussi
      var near = {}, lib = Library.data;
      if (titles.length && lib && global.Reco) {
        var all = (lib.movies || []).concat(lib.series || []);
        U.each(all, function (x) {
          var n = norm(cleanName(x.name));
          for (var i = 0; i < titles.length; i++) if (n === titles[i]) {
            U.each(global.Reco.similar(x, 15), function (y) { near[y.id] = (near[y.id] || 0) + 4; });
            break;
          }
        });
      }
      U.each(pool, function (x) {
        var s = 0, n = norm(cleanName(x.name)), grp = norm(x.group), gen = norm(global.Genres ? global.Genres.get(x) : x.genre), plot = '';
        for (var i = 0; i < titles.length; i++) if (n === titles[i] || (titles[i].length > 5 && n.indexOf(titles[i]) >= 0)) { s += 20; break; }
        for (var j = 0; j < genres.length; j++) if ((gen && gen.indexOf(genres[j]) >= 0) || grp.indexOf(genres[j]) >= 0) s += 5;
        for (var k = 0; k < words.length; k++) {
          if (n.indexOf(words[k]) >= 0) s += 3;
          if (grp.indexOf(words[k]) >= 0) s += 2;
          if (gen && gen.indexOf(words[k]) >= 0) s += 3;
          else if (x.plot) { if (!plot) plot = norm(x.plot); if (plot.indexOf(words[k]) >= 0) s += 1; }
        }
        if (crit.enfants && Library.isKids(x.group)) s += 4;
        s += near[x.id] || 0;
        if (s > 0) scored.push({ x: x, s: s + (x.rating || 0) * 0.3 });
      });
      scored.sort(function (a, b) { return b.s - a.s; });
      var out = scored.slice(0, max || 160).map(function (o) { return o.x; });
      // trop peu de correspondances : on complète avec la sélection habituelle
      if (out.length < 40) {
        var have = {};
        U.each(out, function (x) { have[x.id] = true; });
        U.each(Ai.dailyCandidates(120), function (x) { if (!have[x.id] && out.length < (max || 160) && (!kind || x.kind === kind)) out.push(x); });
      }
      return out;
    },

    // réponse de l'IA → titres de la playlist, avec « pourquoi »
    resolve: function (cands, data) {
      var out = [], used = {};
      U.each((data && data.choix) || [], function (c) {
        var it = cands[+c.n];
        if (!it || used[it.id]) return;
        used[it.id] = true;
        out.push({ item: it, why: String(c.pourquoi || '').slice(0, 140) });
      });
      return out;
    },

    // ---------------------------------------------------------------- « Choisis pour toi » (une fois par jour et par profil)
    dailyKey: function () { return 'aiDaily.' + (global.Viewers ? global.Viewers.activeId() : 'main'); },
    cached: function () {
      var c = U.store.get(Ai.dailyKey(), null);
      if (!c || c.day !== today() || !c.list || !c.list.length) return null;
      var out = [];
      U.each(c.list, function (e) {
        var it = Library.byId(e.id);
        if (it && !Library.blocked(it.group, hideAdult())) out.push({ item: it, why: e.why });
      });
      return out.length ? { intro: c.intro, list: out, ai: c.ai } : null;
    },
    daily: function (cb0, force) {
      // toujours rendu plus tard : l'accueil ne se redessine jamais pendant qu'il se construit
      var cb = function (e, r) { setTimeout(function () { cb0(e, r); }, 0); };
      var c = !force && Ai.cached();
      if (c) return cb(null, c);
      if (Ai.busyDaily) return cb(new Error('busy'));
      var cands = Ai.dailyCandidates(180);
      if (!cands.length) return cb(new Error('vide'));
      function fallback(why) {
        var list = [], hist = global.Reco ? global.Reco.history() : [];
        var base = hist.length ? cleanName(hist[0].item.name) : '';
        U.each(cands.slice(0, 12), function (x) { list.push({ item: x, why: base ? 'Dans l\'esprit de ce que tu regardes en ce moment' : 'Populaire en ce moment' }); });
        return { intro: '', list: list, ai: false, reason: why };
      }
      if (!Ai.available()) return cb(null, fallback('site'));
      Ai.busyDaily = true;
      var v = global.Viewers ? global.Viewers.active() : null;
      Ai.post({ step: 'daily', who: v ? v.name : '', kids: !!(v && v.kids), count: 12, history: Ai.history(), candidates: Ai.pack(cands) }, function (err, data, status) {
        Ai.busyDaily = false;
        var list = err ? [] : Ai.resolve(cands, data);
        if (!list.length) return cb(null, fallback(status === 429 ? 'quota' : 'erreur'));
        U.store.set(Ai.dailyKey(), { day: today(), intro: String(data.intro || ''), ai: true, list: list.map(function (e) { return { id: e.item.id, why: e.why }; }) });
        cb(null, { intro: String(data.intro || ''), list: list, ai: true });
      });
    },

    // ---------------------------------------------------------------- « Demande à Canapé »
    ask: function (query, cb) {
      query = String(query || '').trim();
      if (!query) return cb(new Error('vide'));
      if (!Ai.available()) return cb(new Error('Le site n\'est pas relié : active la synchronisation dans les réglages.'));
      var v = global.Viewers ? global.Viewers.active() : null;
      Ai.post({ step: 'parse', query: query }, function (err, crit, status) {
        if (err) return cb(new Error(status === 429 ? 'quota' : 'L\'IA ne répond pas pour le moment (' + (status || 'réseau') + ').'));
        var cands = Ai.askCandidates(crit, query, 120);
        if (!cands.length) return cb(null, { intro: 'Rien dans ta playlist ne correspond à cette envie.', list: [] });
        Ai.post({ step: 'ask', query: query, who: v ? v.name : '', kids: !!(v && v.kids), count: 10, history: Ai.history(), candidates: Ai.pack(cands) }, function (err2, data, status2) {
          if (err2) return cb(new Error(status2 === 429 ? 'quota' : 'L\'IA ne répond pas pour le moment (' + (status2 || 'réseau') + ').'));
          cb(null, { intro: String(data.intro || ''), list: Ai.resolve(cands, data) });
        });
      });
    },

    // propositions toutes prêtes (pratiques à la télécommande)
    ideas: function () {
      var v = global.Viewers ? global.Viewers.active() : null, out = [];
      var hist = global.Reco ? global.Reco.history() : [];
      if (v && v.kids) return ['Un dessin animé rigolo', 'Un film d\'aventure pour enfants', 'Une série pour les petits', 'Un film avec des animaux'];
      if (hist.length) out.push('Dans le même genre que « ' + cleanName(hist[0].item.name) + ' »');
      return out.concat(['Une comédie pour ce soir', 'Une série courte à enchaîner', 'Un bon thriller', 'Un film à regarder à deux', 'Une série policière', 'Un film culte', 'Quelque chose de feel-good']);
    }
  };

  // ================================================================== écran « Demande à Canapé »
  function AskScreen(query) {
    var self = this;
    this.el = U.el('div', 'screen ask');
    var wrap = U.el('div', 'ask-wrap');
    this.wrap = wrap;
    var top = U.el('div', 'ask-top');
    top.appendChild(U.el('div', 'brand', 'canapé'));
    top.appendChild(U.el('div', 'ask-title', '✨ Demande à Canapé'));
    wrap.appendChild(top);
    this.inputWrap = U.el('div', 'search-input ask-input');
    this.input = document.createElement('input');
    this.input.type = 'text';
    this.input.placeholder = 'Dis-moi ce que tu as envie de regarder…';
    this.input.setAttribute('autocomplete', 'off');
    this.input.setAttribute('enterkeyhint', 'search');
    this.inputWrap.appendChild(U.el('span', 'search-icon', '✨'));
    this.inputWrap.appendChild(this.input);
    wrap.appendChild(this.inputWrap);
    this.input.addEventListener('keydown', function (e) {
      if (e.keyCode === 13 || e.keyCode === 65376) { e.preventDefault(); self.input.blur(); self.go(self.input.value); }
    });
    U.pointer(this.inputWrap, function () { self.zone = 'input'; self.paint(); }, function () { self.input.focus(); });
    // idées toutes prêtes
    this.chipBox = U.el('div', 'ask-chips');
    this.ideas = Ai.ideas();
    this.chips = this.ideas.map(function (t, i) {
      var c = U.el('div', 'ask-chip', t);
      U.pointer(c, function () { self.zone = 'chips'; self.ci = i; self.paint(); }, function () { self.go(t); });
      self.chipBox.appendChild(c);
      return c;
    });
    wrap.appendChild(this.chipBox);
    this.status = U.el('div', 'ask-status', TOUCH ? '' : 'Choisis une idée ou appuie sur OK sur la barre pour écrire (tu peux aussi parler avec le micro de la télécommande).');
    wrap.appendChild(this.status);
    this.listBox = U.el('div', 'ask-results');
    wrap.appendChild(this.listBox);
    this.el.appendChild(wrap);
    this.zone = 'chips';
    this.ci = 0;
    this.list = null;
    this.reqId = 0;
    this.paint();
    if (query) setTimeout(function () { self.go(query); }, 0);
  }

  AskScreen.prototype.go = function (q) {
    var self = this;
    q = String(q || '').trim();
    if (!q) return;
    this.input.value = q;
    var id = ++this.reqId;
    this.status.textContent = 'Je cherche dans ta playlist…';
    this.status.className = 'ask-status thinking';
    U.clear(this.listBox);
    this.list = null;
    Ai.ask(q, function (err, res) {
      if (id !== self.reqId) return;
      self.status.className = 'ask-status';
      if (err) {
        self.status.textContent = err.message === 'quota'
          ? 'L\'IA a assez travaillé pour aujourd\'hui (limite gratuite atteinte). Elle revient demain matin — en attendant, voici des idées proches de tes goûts.'
          : err.message;
        if (err.message === 'quota') self.show(Ai.askCandidates({}, q, 12).map(function (x) { return { item: x, why: '' }; }));
        return;
      }
      self.status.textContent = res.intro || (res.list.length ? '' : 'Je n\'ai rien trouvé, essaie autrement.');
      self.show(res.list);
    });
  };

  AskScreen.prototype.show = function (list) {
    var self = this;
    U.clear(this.listBox);
    var items = list.map(function (e) {
      var it = e.item, card = U.el('div', 'ask-card');
      card.appendChild(U.img(it.logo, 'ask-poster', it.name));
      var txt = U.el('div', 'ask-text');
      txt.appendChild(U.el('div', 'ask-name', it.name));
      var meta = [it.kind === 'series' ? 'Série' : 'Film'];
      if (it.group) meta.push(Library.niceGroup(it.group));
      if (it.rating) meta.push('★ ' + (Math.round(it.rating * 10) / 10));
      txt.appendChild(U.el('div', 'ask-meta', meta.join('  ·  ')));
      if (e.why) txt.appendChild(U.el('div', 'ask-why', e.why));
      card.appendChild(txt);
      self.listBox.appendChild(card);
      return { el: card, item: it, action: function (k) { if (k === 'enter') global.Screens.openItem(it); } };
    });
    this.list = items.length ? new global.VList(items, null, this.listBox) : null;
    if (this.list && !TOUCH) { this.zone = 'results'; }
    this.paint();
  };

  AskScreen.prototype.paint = function () {
    this.inputWrap.className = 'search-input ask-input' + (this.zone === 'input' ? ' focus' : '');
    for (var i = 0; i < this.chips.length; i++) this.chips[i].className = 'ask-chip' + (this.zone === 'chips' && i === this.ci ? ' focus' : '');
    if (this.list) {
      if (this.zone === 'results') this.list.paint();
      else U.each(this.list.items, function (it) { it.el.classList.remove('focus'); });
    }
    var c = this.chips[this.ci];
    if (c && this.zone === 'chips' && c.scrollIntoView && !TOUCH) {
      var box = this.chipBox;
      if (c.offsetLeft - 40 < box.scrollLeft) box.scrollLeft = Math.max(0, c.offsetLeft - 40);
      else if (c.offsetLeft + c.offsetWidth + 40 > box.scrollLeft + box.clientWidth) box.scrollLeft = c.offsetLeft + c.offsetWidth + 40 - box.clientWidth;
    }
  };

  AskScreen.prototype.onShow = function () {};
  AskScreen.prototype.destroy = function () { this.reqId++; };

  AskScreen.prototype.onKey = function (k) {
    if (k === 'back') {
      if (this.zone === 'results') { this.zone = 'chips'; this.paint(); return; }
      return App.pop();
    }
    if (this.zone === 'input') {
      if (k === 'enter') { this.input.focus(); return; }
      if (k === 'down') { this.input.blur(); this.zone = 'chips'; this.paint(); }
      return;
    }
    if (this.zone === 'chips') {
      if (k === 'left') this.ci = Math.max(0, this.ci - 1);
      else if (k === 'right') this.ci = Math.min(this.chips.length - 1, this.ci + 1);
      else if (k === 'up') this.zone = 'input';
      else if (k === 'down' && this.list) this.zone = 'results';
      else if (k === 'enter') return this.go(this.ideas[this.ci]);
      this.paint();
      return;
    }
    if (this.zone === 'results' && this.list) {
      if (k === 'up' && this.list.i === 0) { this.zone = 'chips'; this.paint(); return; }
      if (k === 'left' || k === 'right') return;
      this.list.key(k);
    }
  };

  global.Ai = Ai;
  global.AskScreen = AskScreen;
})(window);
