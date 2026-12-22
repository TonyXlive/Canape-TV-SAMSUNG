/* Canapé TV — les « plus » des grandes plateformes, communs à la TV, au téléphone et au site :
   recommandations, titres similaires, sagas, note IMDb, bandes-annonces, envoi sur la TV,
   bilan de l'année et téléchargements (appli Android). */
(function (global) {
  'use strict';
  var U = global.U, Library = global.Library, UserData = global.UserData, Net = global.Net;

  function norm(s) { return global.Featured ? global.Featured.norm(s) : String(s || '').toLowerCase(); }
  function yearOf(it) {
    var m = String(it.name || '').match(/\((19|20)\d\d\)/);
    return +(it.year || (m ? m[0].slice(1, 5) : 0)) || 0;
  }

  // ================================================================= genres retenus
  // La liste du fournisseur ne donne pas le genre des films : on garde ceux qu'on apprend en ouvrant les fiches.
  var Genres = {
    get: function (it) {
      if (it.genre) return it.genre;
      var c = U.store.get('genreCache', {});
      return c[it.id] || '';
    },
    remember: function (it, genre) {
      if (!it || !it.id || !genre) return;
      var c = U.store.get('genreCache', {});
      if (c[it.id] === genre) return;
      c[it.id] = genre;
      var keys = Object.keys(c);
      if (keys.length > 3000) U.each(keys.slice(0, keys.length - 3000), function (k) { delete c[k]; });
      U.store.set('genreCache', c);
    },
    tokens: function (it) {
      var out = {};
      U.each(String(Genres.get(it) || '').split(/[,/&|]| et | and /i), function (g) {
        g = norm(g);
        if (g.length > 2) out[g] = true;
      });
      return out;
    }
  };

  // ================================================================= recommandations
  var Reco = {
    // ce que le profil a regardé récemment (films et séries), du plus récent au plus ancien
    history: function () {
      var prog = UserData.progress(), seen = UserData.watched(), likes = UserData.ratings();
      var list = [], done = {};
      function add(it, at, boost) {
        if (!it || done[it.id]) return;
        done[it.id] = true;
        list.push({ item: it, at: at + (boost || 0) });
      }
      var id;
      for (id in likes) if (likes.hasOwnProperty(id) && likes[id].v > 0) add(Library.byId(id), likes[id].at, 7 * 86400000);
      for (id in prog) if (prog.hasOwnProperty(id)) {
        var p = prog[id], it = p.item || {};
        add(it.kind === 'episode' ? Library.byId(it.seriesRef || p.seriesRef) : Library.byId(id), p.at);
      }
      for (id in seen) if (seen.hasOwnProperty(id)) {
        var w = seen[id];
        add(w.seriesRef ? Library.byId(w.seriesRef) : Library.byId(id), w.at);
      }
      // un titre marqué « je n'aime pas » ne sert pas de point de départ
      return list.filter(function (x) { var r = likes[x.item.id]; return !r || r.v > 0; })
        .sort(function (a, b) { return b.at - a.at; });
    },

    // déjà vu ou en cours : on ne le recommande pas
    seenIds: function () {
      var out = {}, prog = UserData.progress(), seen = UserData.watched(), likes = UserData.ratings(), id;
      for (id in prog) if (prog.hasOwnProperty(id)) { out[id] = true; if (prog[id].item && prog[id].item.seriesRef) out[prog[id].item.seriesRef] = true; }
      for (id in seen) if (seen.hasOwnProperty(id)) { out[id] = true; if (seen[id].seriesRef) out[seen[id].seriesRef] = true; }
      for (id in likes) if (likes.hasOwnProperty(id)) out[id] = true;
      return out;
    },

    // les titres les plus proches de « anchor » (même genre, même catégorie, bien notés, populaires)
    similar: function (anchor, max, exclude) {
      var lib = Library.data;
      if (!lib || !anchor) return [];
      var list = anchor.kind === 'series' ? lib.series : lib.movies;
      var g = Genres.tokens(anchor), gn = Object.keys(g).length;
      var groupSize = 0;
      U.each(list, function (x) { if (x.group === anchor.group) groupSize++; });
      var featured = {};
      if (global.Featured) U.each(global.Featured.pick(anchor.kind === 'series' ? 'series' : 'movie', 100), function (f) { featured[f.id] = 1 + (100 - f.rank) / 100; });
      var saga = Sagas.baseOf(anchor);
      var scored = [];
      U.each(list, function (x) {
        if (x.id === anchor.id || (exclude && exclude[x.id])) return;
        var score = 0;
        if (gn) {
          var xg = Genres.tokens(x), common = 0;
          for (var k in xg) if (xg.hasOwnProperty(k) && g[k]) common++;
          score += common * 3;
        }
        if (x.group && x.group === anchor.group) score += groupSize < 400 ? 2 : 1;
        if (saga && Sagas.baseOf(x) === saga) score += 4;
        if (score < 2) return;
        score += (x.rating || 0) * 0.4 + (featured[x.id] || 0) * 2;
        scored.push({ x: x, s: score });
      });
      scored.sort(function (a, b) { return b.s - a.s; });
      return scored.slice(0, max || 20).map(function (o) { return o.x; });
    },

    // rangées « Parce que tu as regardé … » (une par titre récent, 3 au plus)
    rows: function (kind, maxRows) {
      var hist = Reco.history(), seen = Reco.seenIds(), rows = [], used = {};
      for (var i = 0; i < hist.length && rows.length < (maxRows || 3); i++) {
        var a = hist[i].item;
        if (kind && a.kind !== kind) continue;
        var items = Reco.similar(a, 20, seen).filter(function (x) { return !used[x.id]; });
        if (items.length < 3) continue;
        U.each(items, function (x) { used[x.id] = true; });
        rows.push({ title: 'Parce que tu as regardé « ' + a.name.replace(/\s*\((19|20)\d\d\)\s*$/, '') + ' »', items: items, type: 'poster' });
      }
      return rows;
    }
  };

  // ================================================================= sagas
  var ROMAN = /\s+(i{1,3}|iv|v|vi{1,3}|ix|x)$/;
  var Sagas = {
    // « Hunger Games : La Révolte - Partie 1 (2014) » → « hunger games »
    baseOf: function (it) {
      if (!it || it.kind !== 'movie') return '';
      var n = String(it.name || '').replace(/\s*[([](19|20)\d\d[)\]]\s*/g, ' ');
      n = n.split(/\s+[:\-–]\s+|\s*:\s+/)[0];
      n = norm(n).replace(/\s+(\d{1,2}|chapitre \d+|partie \d+|part \d+|episode \d+)$/, '').replace(ROMAN, '');
      return n.length >= 4 ? n : '';
    },
    list: function () {
      var lib = Library.data;
      if (!lib) return [];
      if (Sagas.cache && Sagas.cache.lib === lib && Sagas.cache.n === lib.movies.length) return Sagas.cache.list;
      var groups = {};
      U.each(lib.movies, function (m) {
        var b = Sagas.baseOf(m);
        if (b) (groups[b] = groups[b] || []).push(m);
      });
      var out = [];
      for (var b in groups) {
        if (!groups.hasOwnProperty(b)) continue;
        var films = groups[b], names = {};
        // un même film en plusieurs versions (VF, 4K…) ne fait pas une saga
        U.each(films, function (f) { names[norm(String(f.name).replace(/\s*[([](19|20)\d\d[)\]]\s*/g, ' '))] = true; });
        if (Object.keys(names).length < 2) continue;
        films = films.slice().sort(function (x, y) { return (yearOf(x) || 9999) - (yearOf(y) || 9999) || (x.name < y.name ? -1 : 1); });
        var title = String(films[0].name).replace(/\s*[([](19|20)\d\d[)\]]\s*/g, ' ').split(/\s+[:\-–]\s+|\s*:\s+/)[0].replace(/\s+(\d{1,2}|[IVX]{1,4})\s*$/, '').trim();
        out.push({
          kind: 'saga', id: 'saga:' + b, name: title, logo: films[0].logo, group: films[0].group,
          items: films, resumeLabel: films.length + ' films',
          plot: films.map(function (f) { return f.name; }).join(' · ')
        });
      }
      out.sort(function (x, y) { return y.items.length - x.items.length || (x.name < y.name ? -1 : 1); });
      Sagas.cache = { lib: lib, n: lib.movies.length, list: out };
      return out;
    }
  };

  // ================================================================= note IMDb
  var Imdb = {
    // cb(note sur 10 ou 0) ; passe par Cinemeta (titres en anglais : tous ne sont pas retrouvés)
    rating: function (it, cb) {
      var cache = U.store.get('imdbCache', {}), hit = cache[it.id];
      if (hit && Date.now() - hit.at < 14 * 86400000) return cb(hit.r);
      var type = it.kind === 'series' ? 'series' : 'movie';
      var name = String(it.name || '').replace(/\s*[([](19|20)\d\d[)\]]\s*/g, ' ').trim(), y = yearOf(it);
      var url = (global.CANAPE_CINEMETA || 'https://v3-cinemeta.strem.io') + '/catalog/' + type + '/top/search=' + encodeURIComponent(name) + '.json';
      Net.json(url, function (err, d) {
        var r = 0, nq = norm(name);
        U.each((d && d.metas) || [], function (m) {
          if (r) return;
          var my = parseInt(m.releaseInfo || m.year || '', 10) || 0;
          if (norm(m.name) === nq && (!y || !my || Math.abs(my - y) <= 1)) r = parseFloat(m.imdbRating) || 0;
        });
        if (!err) {
          cache[it.id] = { r: r, at: Date.now() };
          var keys = Object.keys(cache);
          if (keys.length > 800) U.each(keys.slice(0, keys.length - 800), function (k) { delete cache[k]; });
          U.store.set('imdbCache', cache);
        }
        cb(r);
      });
    }
  };

  // ================================================================= bandes-annonces
  var Trailer = {
    id: function (it) {
      var t = String(it.trailer || '');
      var m = t.match(/(?:v=|youtu\.be\/|embed\/)([\w-]{11})/);
      if (m) return m[1];
      return /^[\w-]{11}$/.test(t) ? t : '';
    },
    // Cherche la bande-annonce d'un titre : fiche du fournisseur d'abord, sinon Cinemeta. cb('ID YouTube' ou '')
    find: function (it, cb) {
      var real = it.realItem || it, id = Trailer.id(real);
      if (id) return cb(id);
      if (real.kind !== 'movie' && real.kind !== 'series') return cb('');
      var cache = U.store.get('trailerCache', {}), hit = cache[real.id];
      if (hit && Date.now() - hit.at < 14 * 86400000) return cb(hit.v);
      function done(v) {
        if (v) real.trailer = v;
        cache = U.store.get('trailerCache', {});
        cache[real.id] = { v: v || '', at: Date.now() };
        var keys = Object.keys(cache);
        if (keys.length > 600) U.each(keys.slice(0, keys.length - 600), function (k) { delete cache[k]; });
        U.store.set('trailerCache', cache);
        cb(v || '');
      }
      function cinemeta() {
        var type = real.kind === 'series' ? 'series' : 'movie', base = global.CANAPE_CINEMETA || 'https://v3-cinemeta.strem.io';
        var name = String(real.name || '').replace(/\s*[([](19|20)\d\d[)\]]\s*/g, ' ').replace(/\s*\((vf|vostfr|multi)\)\s*/ig, ' ').trim(), y = yearOf(real);
        Net.json(base + '/catalog/' + type + '/top/search=' + encodeURIComponent(name) + '.json', function (err, d) {
          if (err) return cb('');
          var imdb = '', nq = norm(name);
          U.each((d && d.metas) || [], function (m) {
            if (imdb) return;
            var my = parseInt(m.releaseInfo || m.year || '', 10) || 0;
            // séries : l'année du fournisseur est souvent celle de la dernière saison, on ne la compare pas
            if (norm(m.name) === nq && (type === 'series' || !y || !my || Math.abs(my - y) <= 1)) imdb = m.imdb_id || m.id;
          });
          if (!imdb) return done('');
          Net.json(base + '/meta/' + type + '/' + imdb + '.json', function (e2, md) {
            var m2 = (md && md.meta) || {}, v = '';
            U.each(m2.trailerStreams || [], function (t) { if (!v && t.ytId) v = t.ytId; });
            U.each(m2.trailers || [], function (t) { if (!v && t.source && /^[\w-]{11}$/.test(t.source)) v = t.source; });
            if (!real.backdrop && m2.background) real.backdrop = m2.background;
            done(v);
          });
        });
      }
      if (real.kind === 'movie' && Library.profile && Library.profile.type === 'xtream' && real.streamId) {
        return Library.movieInfo(real, function (err, info) {
          if (info && info.backdrop && !real.backdrop) real.backdrop = info.backdrop;
          var v = info && info.trailer ? Trailer.id({ trailer: info.trailer }) : '';
          if (v) return done(v);
          cinemeta();
        });
      }
      cinemeta();
    },
    page: function () {
      var site = (global.Sync && global.Sync.siteUrl && global.Sync.siteUrl()) || 'https://canape-tv-web.anthony-pra28.workers.dev';
      return global.CANAPE_TRAILER_PAGE || site + '/bande-annonce';
    },
    tv: function () { return !(global.Platform && global.Platform.isTouch) && (Net.mode === 'http' || Net.mode === 'luna' || global.CANAPE_TV_TRAILERS); },
    play: function (it) {
      var id = Trailer.id(it);
      if (!id) return global.toast('Pas de bande-annonce pour ce titre');
      // TV : la bande-annonce s'ouvre en plein écran dans l'appli (RETOUR pour revenir)
      if (Trailer.tv()) return global.App.push(new TrailerScreen(id));
      Trailer.youtube(id);
    },
    youtube: function (id) {
      // TV LG : l'appli YouTube (celle sans pub si elle est installée)
      if (global.Luna && global.Luna.available() && (Net.mode === 'http' || Net.mode === 'luna')) {
        return global.Luna.callUri('luna://com.webos.applicationManager/launch', { id: 'youtube.leanback.v4', params: { contentTarget: 'v=' + id } }, function (res) {
          if (!res || res.returnValue === false) global.toast('Impossible d\'ouvrir YouTube');
        });
      }
      // TV Samsung : l'appli YouTube de la TV
      if (global.Platform && global.Platform.openYouTube) return global.Platform.openYouTube(id);
      var url = 'https://www.youtube.com/watch?v=' + id;
      // appli du téléphone : Android ouvre le lien dans l'appli YouTube
      if (global.Platform && global.Platform.isNative) { global.location.href = url; return; }
      global.open(url, '_blank');
    }
  };

  // ================================================================= bande-annonce plein écran (TV)
  function frame(src, cls) {
    var f = document.createElement('iframe');
    f.className = cls;
    f.setAttribute('allow', 'autoplay; encrypted-media');
    f.setAttribute('tabindex', '-1');
    f.setAttribute('frameborder', '0');
    f.src = src;
    return f;
  }
  // l'image YouTube ne doit jamais garder la main sur la télécommande
  function keepFocus() {
    try { if (document.activeElement && document.activeElement.tagName === 'IFRAME') { document.activeElement.blur(); global.focus(); } } catch (e) { /* rien */ }
  }

  function TrailerScreen(id) {
    var self = this;
    this.id = id;
    this.el = U.el('div', 'screen trailer-full');
    this.frame = frame(Trailer.page() + '?v=' + id + '&son=1', 'trailer-frame');
    this.el.appendChild(this.frame);
    this.el.appendChild(U.el('div', 'trailer-hint', 'RETOUR  Revenir à la fiche'));
    this.onMsg = function (e) {
      var st = e.data && e.data.canapeTrailer;
      if (!st || global.App.top() !== self) return;
      keepFocus();
      if (st === 'fin') global.App.pop();
      // vidéo qui refuse d'être lue hors de YouTube : on ouvre l'appli YouTube de la TV
      if (st === 'erreur') { global.App.pop(); Trailer.youtube(self.id); }
    };
    global.addEventListener('message', this.onMsg);
  }
  TrailerScreen.prototype.onKey = function (k) { if (k === 'back' || k === 'enter' || k === 'stop') global.App.pop(); };
  TrailerScreen.prototype.destroy = function () {
    global.removeEventListener('message', this.onMsg);
    try { this.frame.src = 'about:blank'; } catch (e) { /* rien */ }
  };

  // ================================================================= aperçu automatique (TV)
  // Comme sur Netflix : on reste un instant sur un film ou une série, la bande-annonce démarre derrière l'affiche.
  var Preview = {
    cur: null,
    mode: function () { var m = global.Settings && global.Settings.get().previews; return m === 'muet' || m === 'non' ? m : 'son'; },
    start: function (owner, host, before, it, cls) {
      var real0 = it && (it.realItem || it), c = Preview.cur;
      if (c && c.owner === owner && real0 && c.it === real0) return; // déjà en route pour ce titre
      Preview.stop();
      if (!Trailer.tv() || Preview.mode() === 'non' || !it) return;
      var real = it.realItem || it;
      if (real.kind !== 'movie' && real.kind !== 'series') return;
      var p = { owner: owner, host: host, it: real, cls: cls };
      Preview.cur = p;
      p.timer = setTimeout(function () {
        Trailer.find(real, function (id) {
          if (Preview.cur !== p || !id || global.App.top() !== owner) return;
          p.frame = frame(Trailer.page() + '?v=' + id + '&cover=1&son=' + (Preview.mode() === 'son' ? '1' : '0') + '&vol=55', cls);
          if (before && before.parentNode === host) host.insertBefore(p.frame, before); else host.appendChild(p.frame);
          p.watch = setInterval(function () { if (global.App.top() !== p.owner || document.hidden) Preview.stop(); }, 700);
        });
      }, global.PREVIEW_DELAY !== undefined ? global.PREVIEW_DELAY : 1600);
    },
    stop: function () {
      var p = Preview.cur;
      if (!p) return;
      Preview.cur = null;
      clearTimeout(p.timer);
      clearInterval(p.watch);
      if (p.frame) {
        try { p.frame.src = 'about:blank'; } catch (e) { /* rien */ }
        if (p.frame.parentNode) p.frame.parentNode.removeChild(p.frame);
      }
      if (p.host && p.host.classList) p.host.classList.remove('previewing');
      if (p.owner && p.owner.el && p.owner.el.classList) p.owner.el.classList.remove('previewing');
    },
    onMessage: function (e) {
      var st = e.data && e.data.canapeTrailer, p = Preview.cur;
      if (!st || !p || !p.frame || e.source !== p.frame.contentWindow) return;
      keepFocus();
      if (st === 'lecture') {
        p.frame.className = p.cls + ' on';
        p.host.classList.add('previewing');
        if (p.owner.el !== p.host) p.owner.el.classList.add('previewing');
      }
      if (st === 'fin' || st === 'erreur') Preview.stop();
    }
  };
  if (global.addEventListener) global.addEventListener('message', Preview.onMessage);

  // ================================================================= envoyer sur la TV
  var Cast = {
    lastAt: 0,
    // depuis le téléphone ou le site, quand la synchronisation est réglée
    available: function () {
      return !!(global.Sync && global.Sync.enabled()) && Net.mode !== 'http' && Net.mode !== 'luna';
    },
    send: function (item, pos, context) {
      var it = item.realItem || item;
      var cmd = { at: Date.now(), viewer: global.Sync.viewerKey(), pos: pos || 0,
        item: { id: it.id, kind: it.kind, name: it.name, seriesRef: it.seriesRef || '', season: it.season || 0, episode: it.episode || 0 } };
      global.toast('Envoi à la TV…');
      global.Sync.post({ key: global.Sync.config().key, only: 'cast', cast: cmd }, function (err, res) {
        global.toast(err || !res || !res.ok ? 'Envoi impossible' : 'Envoyé : la TV lance « ' + it.name + ' » (Canapé TV doit être ouverte)');
      });
    },
    // la TV demande au site s'il y a quelque chose à lancer
    poll: function (onCmd) {
      if (!global.Sync || !global.Sync.enabled() || Cast.polling) return;
      Cast.polling = true;
      global.Sync.post({ key: global.Sync.config().key, only: 'cast', since: Cast.lastAt || Date.now() - 60000 }, function (err, res) {
        Cast.polling = false;
        var c = res && res.cast;
        if (err || !c || !(c.at > (Cast.lastAt || 0))) return;
        Cast.lastAt = c.at;
        // une demande de plus de 2 minutes est oubliée (la TV était éteinte)
        if (Date.now() - c.at > 120000) return;
        onCmd(c);
      });
    },
    // la TV lance ce qu'on lui a envoyé
    play: function (c) {
      var it = c.item || {}, Player = global.Player;
      // le bon profil
      if (c.viewer) U.each(global.Viewers.list(), function (v) { if (global.Sync.viewerKey(v) === c.viewer) global.Viewers.setActive(v.id); });
      var top = global.App.top();
      if (top && top.video && top.close) try { top.close(); } catch (e) { /* rien */ }
      if (it.kind === 'movie') {
        var m = Library.byId(it.id);
        if (!m) return global.toast('« ' + it.name + ' » est introuvable sur la TV');
        global.toast('Lancé depuis le téléphone : ' + m.name);
        return Player.play(m, null, c.pos || 0);
      }
      if (it.kind === 'episode') {
        var s = Library.byId(it.seriesRef);
        if (!s) return global.toast('« ' + it.name + ' » est introuvable sur la TV');
        Library.seriesInfo(s, function (err) {
          if (err) return global.toast('Impossible de charger la série');
          var eps = [], ep = null;
          var keys = Object.keys(s.seasons || {}).sort(function (a, b) { if (+a === 0) return 1; if (+b === 0) return -1; return a - b; });
          U.each(keys, function (k) { U.each(s.seasons[k] || [], function (e) { eps.push(e); if (e.id === it.id) ep = e; }); });
          if (!ep) return global.toast('Épisode introuvable sur la TV');
          U.each(eps, function (x) { x.seriesRef = s.id; x.seriesName = s.name; });
          global.toast('Lancé depuis le téléphone : ' + s.name);
          Player.play(ep, { title: s.name, items: eps, series: s }, c.pos || 0);
        });
      }
    }
  };

  // ================================================================= bilan de l'année
  var Stats = {
    year: function (y) {
      y = y || new Date().getFullYear();
      var from = new Date(y, 0, 1).getTime(), to = new Date(y + 1, 0, 1).getTime();
      var seen = UserData.watched(), prog = UserData.progress();
      var eps = 0, films = 0, series = {}, days = {}, months = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], minutes = 0, id;
      function inYear(t) { return t >= from && t < to; }
      function count(at, mins) {
        var d = new Date(at);
        months[d.getMonth()]++;
        var key = d.getFullYear() + '-' + d.getMonth() + '-' + d.getDate();
        days[key] = (days[key] || 0) + 1;
        minutes += mins;
      }
      for (id in seen) if (seen.hasOwnProperty(id)) {
        var w = seen[id];
        if (!inYear(w.at)) continue;
        if (w.seriesRef || /^xe:|^e/.test(id)) {
          eps++;
          var ref = w.seriesRef || '';
          if (ref) series[ref] = (series[ref] || 0) + 1;
          count(w.at, 42);
        } else { films++; count(w.at, 110); }
      }
      for (id in prog) if (prog.hasOwnProperty(id)) {
        var p = prog[id];
        if (!inYear(p.at)) continue;
        minutes += Math.round((p.pos || 0) / 60);
        if (p.item && p.item.seriesRef) series[p.item.seriesRef] = (series[p.item.seriesRef] || 0);
      }
      var top = Object.keys(series).map(function (ref) { var s = Library.byId(ref); return { item: s, n: series[ref], name: s ? s.name : '' }; })
        .filter(function (x) { return x.name; }).sort(function (a, b) { return b.n - a.n; });
      var best = 0, bestDay = '';
      for (var k in days) if (days.hasOwnProperty(k) && days[k] > best) { best = days[k]; bestDay = k; }
      var bm = 0;
      for (var i = 1; i < 12; i++) if (months[i] > months[bm]) bm = i;
      var bd = bestDay ? bestDay.split('-') : null;
      return {
        year: y, episodes: eps, films: films, series: top.length, top: top.slice(0, 5),
        hours: Math.round(minutes / 60), months: months, bestMonth: months[bm] ? bm : -1,
        bestDay: bd ? new Date(+bd[0], +bd[1], +bd[2]) : null, bestDayCount: best
      };
    }
  };

  // ================================================================= téléchargements (appli Android)
  var Downloads = {
    available: function () { return !!(global.Platform && global.Platform.downloader); },
    all: function () { return U.store.get('downloads', {}); },
    save: function (d) { U.store.set('downloads', d); },
    get: function (id) { return Downloads.all()[id] || null; },
    // la vidéo téléchargée remplace celle du fournisseur (lecture sans internet)
    swap: function (it) {
      if (!it || !Downloads.available()) return it;
      var d = Downloads.get(it.id);
      if (!d || d.status !== 'done' || !d.local) return it;
      var x = U.extend({}, it);
      x.url = d.local;
      x.offline = true;
      return x;
    },
    start: function (it, quiet) {
      if (!Downloads.available() || !it.url || it.kind === 'live') return;
      var all = Downloads.all();
      if (all[it.id] && all[it.id].status !== 'failed') { if (!quiet) global.toast('Déjà téléchargé ou en cours'); return; }
      var ext = (String(it.url).match(/\.(mkv|mp4|avi|m4v|ts|mov)(\?|$)/i) || [0, 'mp4'])[1];
      var file = (String(it.seriesName ? it.seriesName + ' S' + U.pad(it.season || 1) + 'E' + U.pad(it.episode || 1) : it.name)
        .replace(/[^\wÀ-ſ -]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80) || 'video') + '.' + ext;
      global.Platform.downloader.start({ url: it.url, title: file, file: it.id.replace(/[^\w]+/g, '_') + '_' + file }, function (err, dmId) {
        if (err) return global.toast('Téléchargement impossible : ' + (err.message || err));
        all = Downloads.all();
        all[it.id] = { dm: dmId, status: 'running', pct: 0, at: Date.now(), item: { id: it.id, kind: it.kind, name: it.name, logo: it.logo, group: it.group,
          seriesRef: it.seriesRef || '', seriesName: it.seriesName || '', season: it.season || 0, episode: it.episode || 0, url: it.url } };
        Downloads.save(all);
        if (!quiet) global.toast('Téléchargement lancé : ' + it.name);
      });
    },
    remove: function (id) {
      var all = Downloads.all(), d = all[id];
      if (!d) return;
      if (global.Platform.downloader) global.Platform.downloader.remove(d.dm, function () {});
      delete all[id];
      Downloads.save(all);
    },
    // avancement des téléchargements en cours ; cb(changé)
    refresh: function (cb) {
      cb = cb || function () {};
      if (!Downloads.available()) return cb(false);
      var all = Downloads.all(), ids = [], id;
      for (id in all) if (all.hasOwnProperty(id) && all[id].status !== 'done') ids.push(all[id].dm);
      if (!ids.length) return cb(false);
      global.Platform.downloader.status(ids, function (list) {
        var changed = false;
        all = Downloads.all();
        U.each(list || [], function (s) {
          for (var k in all) if (all.hasOwnProperty(k) && String(all[k].dm) === String(s.id)) {
            var d = all[k], st = s.status === 'done' ? 'done' : s.status === 'failed' ? 'failed' : 'running';
            if (d.status !== st || d.pct !== s.pct) changed = true;
            d.status = st; d.pct = s.pct || 0; if (s.local) d.local = s.local;
          }
        });
        if (changed) Downloads.save(all);
        cb(changed);
      });
    },
    items: function () {
      var all = Downloads.all(), out = [];
      for (var id in all) if (all.hasOwnProperty(id)) {
        var d = all[id], x = U.extend({}, d.item);
        x.realItem = Library.byId(id) || null;
        x.dl = d;
        x.resumeLabel = d.status === 'done' ? 'Téléchargé' : d.status === 'failed' ? 'Échec' : 'Téléchargement ' + (d.pct || 0) + ' %';
        out.push(x);
      }
      return out.sort(function (a, b) { return b.dl.at - a.dl.at; });
    }
  };

  global.Genres = Genres;
  global.Reco = Reco;
  global.Sagas = Sagas;
  global.Imdb = Imdb;
  global.Trailer = Trailer;
  global.Preview = Preview;
  global.Cast = Cast;
  global.Stats = Stats;
  global.Downloads = Downloads;
})(window);
