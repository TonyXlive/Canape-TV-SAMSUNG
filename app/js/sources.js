/* Canapé TV (LG webOS) — sources (M3U, Xtream), bibliothèque, guide des programmes, données de l'utilisateur. */
(function (global) {
  'use strict';
  var U = global.U;

  // =============================================================== réseau (via le service de la TV si présent)

  // Trois façons de joindre le fournisseur, de la meilleure à la moins bonne :
  //  - 'http'  : le service de l'appli (sur la TV) répond sur http://127.0.0.1:8095, comme sur Samsung ;
  //  - 'luna'  : le service répond par le bus de messages de webOS (si le port local est refusé) ;
  //  - 'direct': pas de service, la page interroge le fournisseur elle-même (certains refusent).
  function qs(obj) {
    var out = [];
    for (var k in obj) if (obj.hasOwnProperty(k) && obj[k] !== undefined && obj[k] !== null) out.push(encodeURIComponent(k) + '=' + encodeURIComponent(obj[k]));
    return out.join('&');
  }

  var Net = {
    service: 'http://127.0.0.1:8095',
    hasService: false,
    mode: 'direct',
    keepAlive: null,

    detect: function (cb) {
      var Luna = global.Luna;
      var done = false;
      function finish(mode) {
        if (done) return;
        done = true;
        Net.mode = mode;
        Net.hasService = mode !== 'direct';
        cb(Net.hasService);
      }
      function pingHttp(port, tries, then) {
        U.json('http://127.0.0.1:' + port + '/ping', { timeout: 2000 }, function (err, data) {
          if (!err && data && data.ok === true) return then(true);
          if (tries > 1) return setTimeout(function () { pingHttp(port, tries - 1, then); }, 500);
          then(false);
        });
      }
      if (Luna && Luna.available()) {
        // Sur la TV : on démarre le service (le 1er démarrage peut prendre plusieurs secondes)
        // et on reste abonné pour qu'il ne s'arrête pas tant que l'appli est ouverte.
        var answered = false;
        Net.keepAlive = Luna.call('start', { subscribe: true }, function (res) {
          if (answered) return;
          answered = true;
          if (!res || res.returnValue === false || !res.ok) {
            // le service ne répond pas : peut-être déjà lancé à part, on tente le port local
            return pingHttp(8095, 2, function (ok) { finish(ok ? 'http' : 'direct'); });
          }
          var port = res.port || 8095;
          Net.service = 'http://127.0.0.1:' + port;
          if (!res.http) return finish('luna');
          pingHttp(port, 3, function (ok) { finish(ok ? 'http' : 'luna'); });
        });
        setTimeout(function () {
          if (answered) return;
          answered = true;
          pingHttp(8095, 1, function (ok) { finish(ok ? 'http' : 'direct'); });
        }, 15000);
        return;
      }
      // Samsung : le service de l'appli démarre en même temps que la page, on lui laisse quelques secondes
      var started = Date.now();
      (function ping() {
        U.json(Net.service + '/ping', { timeout: 1500 }, function (err, data) {
          if (!err && data && data.ok === true) return finish('http');
          if (Date.now() - started > (global.SERVICE_WAIT || 9000)) return finish('direct');
          setTimeout(ping, 700);
        });
      })();
    },

    // Adresse à appeler pour récupérer target (mode 'http' ou 'direct').
    url: function (target) {
      return Net.mode === 'http' ? Net.service + '/get?url=' + encodeURIComponent(target) : target;
    },

    viaLuna: function (target, cb) {
      global.Luna.call('get', { url: target }, function (res) {
        if (!res || res.returnValue === false) return cb(new Error(res && res.errorText ? 'Connexion impossible : ' + res.errorText : 'Connexion impossible'));
        if (res.status >= 400) return cb(new Error('Erreur ' + res.status), res.body, res.status);
        cb(null, res.body || '', res.status);
      }, { timeout: 120000 });
    },

    text: function (target, cb) {
      if (Net.mode === 'luna') return Net.viaLuna(target, cb);
      U.xhr(Net.url(target), { timeout: 90000 }, function (err, text, status) {
        if (err && Net.mode === 'http') {
          // le service n'est plus joignable par le port local : on passe par le bus webOS
          if (!status && global.Luna && global.Luna.available()) return Net.viaLuna(target, cb);
          if (status === 502) {
            var msg = '';
            try { msg = JSON.parse(text).error; } catch (e) { /* rien */ }
            if (msg) return cb(new Error('Connexion impossible : ' + msg), text, status);
          }
        }
        cb(err, text, status);
      });
    },

    json: function (target, cb) {
      Net.text(target, function (err, text, status) {
        if (err) return cb(err, null, status);
        var data;
        try { data = JSON.parse(text); } catch (e) {
          var bad = new Error('Réponse illisible');
          bad.empty = !String(text || '').trim();
          return cb(bad, null, status);
        }
        cb(null, data, status);
      });
    },

    // Fonctions du service (guide des programmes). cb(err, données)
    api: function (path, query, cb) {
      if (Net.mode === 'http') {
        return U.json(Net.service + path + '?' + qs(query || {}), { timeout: 30000 }, function (err, data, status) {
          if (err && !status && global.Luna && global.Luna.available()) return Net.apiLuna(path, query, cb);
          cb(err, data);
        });
      }
      if (Net.mode === 'luna') return Net.apiLuna(path, query, cb);
      cb(new Error('Service absent'), null);
    },

    apiLuna: function (path, query, cb) {
      global.Luna.call('api', { path: path, query: query || {} }, function (res) {
        if (!res || res.returnValue === false) return cb(new Error((res && res.errorText) || 'Service absent'), null);
        cb(null, res.data);
      }, { timeout: 30000 });
    }
  };

  // =============================================================== profils (playlists enregistrées)

  var Profiles = {
    list: function () { return U.store.get('profiles', []); },
    save: function (list) { U.store.set('profiles', list); },
    activeId: function () { return U.store.get('activeProfile', null); },
    active: function () {
      var list = Profiles.list();
      var id = Profiles.activeId();
      return U.find(list, function (p) { return p.id === id; }) || list[0] || null;
    },
    setActive: function (id) { U.store.set('activeProfile', id); },
    upsert: function (profile) {
      var list = Profiles.list();
      if (!profile.id) profile.id = 'p' + Date.now().toString(36);
      var found = false;
      for (var i = 0; i < list.length; i++) {
        if (list[i].id === profile.id) { list[i] = profile; found = true; }
      }
      if (!found) list.push(profile);
      Profiles.save(list);
      return profile;
    },
    remove: function (id) {
      Profiles.save(Profiles.list().filter(function (p) { return p.id !== id; }));
      if (Profiles.activeId() === id) U.store.remove('activeProfile');
    }
  };

  // =============================================================== réglages

  var Settings = {
    defaults: { hideAdult: true, pin: '', streamFormat: 'm3u8', autoSkip: false, hiddenGroups: {} },
    get: function () { return U.extend({}, Settings.defaults, U.store.get('settings', {})); },
    set: function (patch) { U.store.set('settings', U.extend(Settings.get(), patch)); }
  };

  var ADULT = /(adult|adulte|xxx|\+ ?18|18 ?\+|porn|érotique|erotic|hot ?club)/i;
  // Les fournisseurs déguisent souvent ces catégories (« ӾӾӾӾ ( P O R N ) ӾӾӾӾ », lettres accentuées ou espacées) :
  // on compare aussi une version « tassée » du nom, sans espaces ni symboles, avec les X décoratifs ramenés à x.
  var ADULT_COMPACT = /(adult|porn|erotic|erotique|hotclub|sexy|hentai|onlyfans|brazzers|blacked|playboy|18plus|plus18|dorcel|hustler|penthouse|vividtv|redlight|xvideos|xhamster|nsfw)/;
  // chaînes adultes rangées par le fournisseur dans une catégorie ordinaire (« Dorcel TV » dans « FRANCE »…)
  var ADULT_CHANNEL = /(dorcel|hustler|playboy|penthouse|vividtv|redlight|brazzerstv|privatetv|pinkx|xxl|pornbox|venustv|frenchlover|eroxxx|eroticlub|hotclub|daringtv|bluehustler|meidentv|sextv)/;
  function compact(name) {
    var t = String(name || '');
    try { if (t.normalize) t = t.normalize('NFKD'); } catch (e) { /* rien */ }
    t = t.toLowerCase().replace(/[ӾӿхХ×✕✖✗✘╳χΧ]/g, 'x')
      .replace(/\+ ?18|18 ?\+/g, '18plus').replace(/[̀-ͯ]/g, '');
    return t;
  }
  function isAdult(group) {
    var t = compact(group);
    return ADULT.test(group || '') || /xxx/.test(t) || ADULT_COMPACT.test(t.replace(/[^a-z0-9]+/g, ''));
  }
  // Nom de catégorie lisible : « SERIES ***NETFLIX*** » → « Séries Netflix », « FR | Info » → « Info »
  var WORDS = { series: 'Séries', serie: 'Série', films: 'Films', film: 'Film', movies: 'Films', movie: 'Film', vod: 'Vidéos',
    netflix: 'Netflix', disney: 'Disney', amazon: 'Amazon', prime: 'Prime', apple: 'Apple', hbo: 'HBO', max: 'Max', canal: 'Canal',
    tv: 'TV', vf: 'VF', vostfr: 'VOSTFR', '4k': '4K', uhd: 'UHD', hd: 'HD', fhd: 'FHD', fr: 'FR', us: 'US', uk: 'UK', mbc: 'MBC' };
  var niceCache = {};
  function niceGroup(name) {
    name = String(name || '');
    if (niceCache[name]) return niceCache[name];
    if (/saga.*int[ée]grale?/i.test(name)) return (niceCache[name] = 'Sagas et intégrales');
    var n = name.replace(/^\s*[|\[]?\s*(fr|fra|france)\s*[|:\-–\]]\s*/i, '').replace(/[*#=_~|]+/g, ' ').replace(/\s+/g, ' ').trim();
    // tout en majuscules : on remet des minuscules (sauf sigles connus)
    if (n && n === n.toUpperCase() && /[A-Z]{3}/.test(n)) {
      n = n.toLowerCase().replace(/[^\s]+/g, function (w) {
        var k = w.replace(/[^a-z0-9+]/g, '');
        if (WORDS[k]) return w.replace(k, WORDS[k]);
        return w.charAt(0).toUpperCase() + w.slice(1);
      });
    } else n = n.replace(/^series\b/i, 'Séries').replace(/^movies\b/i, 'Films');
    n = n.replace(/\bDisney ?\+/i, 'Disney+').replace(/\(\s*\)/g, '').trim() || name;
    niceCache[name] = n;
    return n;
  }

  // profil enfant : seulement les catégories pour les enfants
  var KIDS = /(enfant|jeunesse|junior|kids?\b|kid's|famil|dessins? anim|cartoon|anim(e|é|ation)s? (jeunesse|enfant)|disney|pixar|dreamworks|nickelodeon|gulli|tiji|piwi|boomerang|toon|baby|bébé|titou|okoo|canal ?j|tfou|ludo)/i;
  function isKids(group) { return KIDS.test(group || ''); }
  function kidsMode() { var v = Viewers.active(); return !!(v && v.kids); }
  // une catégorie à cacher : adulte (si masqué), ou pas pour les enfants sur un profil enfant
  function blocked(group, hideAdult) {
    if (kidsMode()) return !isKids(group) || isAdult(group);
    return !!hideAdult && isAdult(group);
  }

  // =============================================================== analyse d'une playlist M3U

  var SERIES_RE = /^(.*?)[\s._\-|]*S(\d{1,2})[\s._\-]*E(\d{1,4})\b/i;
  var VOD_EXT = /\.(mp4|mkv|avi|mov|m4v|wmv|flv|webm)(\?|$)/i;

  function parseAttrs(s) {
    var out = {};
    var re = /([\w-]+)\s*=\s*"([^"]*)"/g;
    var m;
    while ((m = re.exec(s))) out[m[1].toLowerCase()] = m[2];
    return out;
  }

  // Coupe "#EXTINF:-1 attr="..." ...,Nom" en attributs + nom, en ignorant les virgules dans les guillemets.
  function splitExtinf(line) {
    var inQuote = false;
    for (var i = 8; i < line.length; i++) {
      var c = line.charAt(i);
      if (c === '"') inQuote = !inQuote;
      else if (c === ',' && !inQuote) return { attrs: line.slice(8, i), name: line.slice(i + 1).trim() };
    }
    return { attrs: line.slice(8), name: '' };
  }

  function parseM3U(text) {
    var lines = text.split(/\r?\n/);
    var items = [];
    var header = {};
    var cur = null;
    if (!/^\s*#EXTM3U/i.test(lines[0] || '') && !/#EXTINF/i.test(text.slice(0, 5000))) {
      throw new Error('Ce fichier n\'est pas une playlist M3U');
    }
    for (var i = 0; i < lines.length; i++) {
      var line = lines[i].trim();
      if (!line) continue;
      if (line.charAt(0) === '#') {
        if (/^#EXTM3U/i.test(line)) header = parseAttrs(line);
        else if (/^#EXTINF/i.test(line)) {
          var parts = splitExtinf(line);
          var a = parseAttrs(parts.attrs);
          cur = {
            name: parts.name || a['tvg-name'] || 'Sans nom',
            logo: a['tvg-logo'] || a.logo || '',
            group: a['group-title'] || '',
            tvgId: a['tvg-id'] || '',
            tvgName: a['tvg-name'] || '',
            chno: a['tvg-chno'] || a['channel-number'] || ''
          };
        } else if (/^#EXTGRP:/i.test(line) && cur && !cur.group) {
          cur.group = line.slice(8).trim();
        }
        continue;
      }
      if (cur) {
        cur.url = line;
        items.push(cur);
        cur = null;
      }
    }
    return { items: items, epgUrl: header['url-tvg'] || header['x-tvg-url'] || '' };
  }

  function classifyM3U(raw) {
    var lib = newLibrary();
    var seriesMap = {};
    U.each(raw.items, function (it, idx) {
      var url = it.url;
      var group = it.group || 'Sans catégorie';
      var sm = SERIES_RE.exec(it.name);
      var isSeriesUrl = /\/series\//i.test(url);
      var isMovieUrl = /\/movies?\//i.test(url);
      if (isSeriesUrl || (sm && VOD_EXT.test(url))) {
        var sName = sm ? sm[1].trim() : it.name;
        var key = group + '|' + sName.toLowerCase();
        var s = seriesMap[key];
        if (!s) {
          s = seriesMap[key] = {
            kind: 'series', id: 'm3us:' + key, name: sName || it.name, logo: it.logo, group: group,
            seasons: {}
          };
          lib.series.push(s);
        }
        var season = sm ? +sm[2] : 1;
        var ep = sm ? +sm[3] : (s.seasons[season] ? s.seasons[season].length + 1 : 1);
        (s.seasons[season] || (s.seasons[season] = [])).push({
          kind: 'episode', id: 'm3ue:' + url, name: it.name, season: season, episode: ep,
          url: url, logo: it.logo, seriesName: s.name
        });
      } else if (isMovieUrl || VOD_EXT.test(url)) {
        lib.movies.push({ kind: 'movie', id: 'm3um:' + url, name: it.name, logo: it.logo, group: group, url: url });
      } else {
        lib.live.push({
          kind: 'live', id: 'm3ul:' + url, name: it.name, logo: it.logo, group: group, url: url,
          epgKey: it.tvgId || it.tvgName || it.name, num: +it.chno || 0, order: idx
        });
      }
    });
    U.each(lib.series, function (s) {
      for (var k in s.seasons) {
        if (s.seasons.hasOwnProperty(k)) s.seasons[k].sort(function (a, b) { return a.episode - b.episode; });
      }
    });
    return lib;
  }

  // =============================================================== Xtream Codes

  function xtreamBase(p) {
    var server = (p.server || '').trim().replace(/\/+$/, '');
    if (server && !/^https?:\/\//i.test(server)) server = 'http://' + server;
    return server;
  }

  function xtreamApi(p, params) {
    var q = 'username=' + encodeURIComponent(p.username) + '&password=' + encodeURIComponent(p.password);
    return xtreamBase(p) + '/player_api.php?' + q + (params ? '&' + params : '');
  }

  function xtreamStream(p, type, id, ext) {
    return xtreamBase(p) + '/' + type + '/' + encodeURIComponent(p.username) + '/' + encodeURIComponent(p.password) + '/' + id + '.' + ext;
  }

  function loadXtream(p, progress, cb) {
    var lib = newLibrary();
    var fmt = Settings.get().streamFormat === 'ts' ? 'ts' : 'm3u8';
    progress('Connexion au serveur…');
    Net.json(xtreamApi(p), function (err, info) {
      if (err) return cb(err);
      if (!info || !info.user_info || String(info.user_info.auth) !== '1') {
        return cb(new Error('Identifiant ou mot de passe refusé par le serveur'));
      }
      lib.account = {
        status: info.user_info.status,
        expires: info.user_info.exp_date ? +info.user_info.exp_date * 1000 : 0,
        connections: info.user_info.max_connections
      };
      var steps = [
        ['get_live_categories', 'liveCats'], ['get_live_streams', 'live'],
        ['get_vod_categories', 'vodCats'], ['get_vod_streams', 'vod'],
        ['get_series_categories', 'seriesCats'], ['get_series', 'series']
      ];
      var data = {}, failed = {}, lastErr = null;
      var i = 0, again = false;
      (function next() {
        if (i >= steps.length) return build();
        var st = steps[i++];
        progress('Chargement ' + ({ live: 'des chaînes', vod: 'des films', series: 'des séries' }[st[1]] || 'des catégories') + '…');
        Net.json(xtreamApi(p, 'action=' + st[0]), function (e, d) {
          if (e && e.empty) e = null; // réponse vide : le fournisseur n'a rien dans cette rubrique
          if (e && !again) { // le serveur a eu un raté : on redemande une fois
            again = true; i--;
            return setTimeout(next, 1500);
          }
          again = false;
          if (e) { failed[st[1]] = true; lastErr = e; }
          data[st[1]] = (!e && d && d.length !== undefined) ? d : [];
          next();
        });
      })();

      function catMap(list) {
        var m = {};
        U.each(list || [], function (c) { m[c.category_id] = c.category_name; });
        return m;
      }

      function build() {
        // Sans ses catégories, une liste ne peut pas être filtrée (adultes, profil enfant) : on ne l'affiche pas.
        U.each([['liveCats', 'live', 'les chaînes'], ['vodCats', 'vod', 'les films'], ['seriesCats', 'series', 'les séries']], function (g) {
          if (!failed[g[0]] && !failed[g[1]]) return;
          data[g[1]] = [];
          (lib.missing = lib.missing || []).push(g[2]);
        });
        if (lib.missing && !data.live.length && !data.vod.length && !data.series.length) return cb(lastErr);
        var lc = catMap(data.liveCats), vc = catMap(data.vodCats), sc = catMap(data.seriesCats);
        U.each(data.live, function (s, idx) {
          lib.live.push({
            kind: 'live', id: 'xl:' + s.stream_id, streamId: s.stream_id, name: s.name || 'Sans nom',
            logo: s.stream_icon || '', group: lc[s.category_id] || 'Sans catégorie',
            url: xtreamStream(p, 'live', s.stream_id, fmt),
            epgKey: s.epg_channel_id || s.name, num: +s.num || 0, order: idx, catOrder: catIndex(data.liveCats, s.category_id)
          });
        });
        U.each(data.vod, function (s) {
          lib.movies.push({
            kind: 'movie', id: 'xm:' + s.stream_id, streamId: s.stream_id, name: s.name || 'Sans titre',
            logo: s.stream_icon || '', group: vc[s.category_id] || 'Sans catégorie',
            url: xtreamStream(p, 'movie', s.stream_id, s.container_extension || 'mp4'),
            rating: s.rating_5based ? +s.rating_5based : (s.rating ? +s.rating / 2 : 0),
            added: +s.added || 0, catOrder: catIndex(data.vodCats, s.category_id),
            tmdb: s.tmdb || s.tmdb_id || ''
          });
        });
        U.each(data.series, function (s) {
          lib.series.push({
            kind: 'series', id: 'xs:' + s.series_id, seriesId: s.series_id, name: s.name || 'Sans titre',
            logo: s.cover || '', group: sc[s.category_id] || 'Sans catégorie', plot: s.plot || '',
            year: (s.releaseDate || s.release_date || '').slice(0, 4), genre: s.genre || '',
            rating: s.rating_5based ? +s.rating_5based : (s.rating ? +s.rating / 2 : 0),
            backdrop: s.backdrop_path && s.backdrop_path[0] ? s.backdrop_path[0] : '',
            added: +s.last_modified || 0, catOrder: catIndex(data.seriesCats, s.category_id),
            tmdb: s.tmdb || s.tmdb_id || ''
          });
        });
        lib.epgUrl = xtreamBase(p) + '/xmltv.php?username=' + encodeURIComponent(p.username) + '&password=' + encodeURIComponent(p.password);
        cb(null, lib);
      }
    });
  }

  function catIndex(cats, id) {
    for (var i = 0; i < (cats || []).length; i++) if (cats[i].category_id === id) return i;
    return 9999;
  }

  // Détails d'un film (résumé, genre, durée) — Xtream uniquement.
  function movieInfo(p, item, cb) {
    if (!p || p.type !== 'xtream' || !item.streamId) return cb(null, {});
    Net.json(xtreamApi(p, 'action=get_vod_info&vod_id=' + item.streamId), function (err, d) {
      if (err || !d || !d.info) return cb(null, {});
      var i = d.info;
      cb(null, {
        plot: i.plot || i.description || '',
        genre: i.genre || '',
        year: (i.releasedate || i.release_date || '').slice(0, 4),
        duration: i.duration || '',
        durationSec: +i.duration_secs || U.parseDuration(i.duration),
        cast: i.cast || i.actors || '',
        director: i.director || '',
        backdrop: i.backdrop_path && i.backdrop_path[0] ? i.backdrop_path[0] : '',
        rating: i.rating ? +i.rating / 2 : 0,
        trailer: i.youtube_trailer || i.trailer || ''
      });
    });
  }

  // Saisons et épisodes d'une série.
  function seriesInfo(p, series, cb) {
    if (series.seasons) return cb(null, series);
    if (!p || p.type !== 'xtream') return cb(null, series);
    Net.json(xtreamApi(p, 'action=get_series_info&series_id=' + series.seriesId), function (err, d) {
      if (err || !d) return cb(err || new Error('Série introuvable'));
      var seasons = {};
      var eps = d.episodes || {};
      for (var k in eps) {
        if (!eps.hasOwnProperty(k)) continue;
        seasons[k] = (eps[k] || []).map(function (e) {
          var info = e.info || {};
          return {
            kind: 'episode', id: 'xe:' + e.id, name: e.title || ('Épisode ' + e.episode_num),
            season: +k, episode: +e.episode_num || 0,
            url: xtreamStream(p, 'series', e.id, e.container_extension || 'mp4'),
            logo: info.movie_image || info.cover_big || info.cover || info.still_path || info.thumbnail || e.movie_image || '',
            plot: info.plot || info.overview || '', duration: info.duration || '',
            durationSec: +info.duration_secs || U.parseDuration(info.duration),
            seriesName: series.name
          };
        }).sort(function (a, b) { return a.episode - b.episode; });
      }
      if (d.info) {
        series.plot = series.plot || d.info.plot || '';
        series.genre = series.genre || d.info.genre || '';
        series.trailer = series.trailer || d.info.youtube_trailer || '';
        if (!series.backdrop && d.info.backdrop_path && d.info.backdrop_path[0]) series.backdrop = d.info.backdrop_path[0];
      }
      series.seasons = seasons;
      cb(null, series);
    });
  }

  // =============================================================== bibliothèque

  function newLibrary() { return { live: [], movies: [], series: [], epgUrl: '', account: null }; }

  // Regroupe une liste par catégorie, dans l'ordre du fournisseur.
  function isHidden(kind, group) {
    var h = Settings.get().hiddenGroups;
    return !!(h && h[kind + ':' + group]);
  }

  function groupBy(items, hideAdult, kind) {
    var map = {}, order = [];
    var hidden = Settings.get().hiddenGroups || {};
    U.each(items, function (it) {
      if (blocked(it.group, hideAdult)) return;
      if (hidden[kind + ':' + it.group]) return;
      var g = map[it.group];
      if (!g) {
        g = map[it.group] = { name: it.group, kind: kind, items: [], order: it.catOrder !== undefined ? it.catOrder : order.length };
        order.push(g);
      }
      g.items.push(it);
    });
    order.sort(function (a, b) { return a.order - b.order; });
    return order;
  }

  // =============================================================== mémoire de la playlist sur la TV
  // La playlist déjà lue est gardée (IndexedDB) : au lancement suivant l'appli s'ouvre tout de suite,
  // puis se met à jour en arrière-plan (prise en compte au lancement d'après).

  var LibCache = {
    db: null,
    broken: false,
    open: function (cb) {
      if (LibCache.db) return cb(LibCache.db);
      if (LibCache.broken || !global.indexedDB) return cb(null);
      var done = false;
      function finish(db) { if (done) return; done = true; LibCache.db = db; if (!db) LibCache.broken = true; cb(db); }
      try {
        var r = global.indexedDB.open('canape-tv', 1);
        r.onupgradeneeded = function () { try { r.result.createObjectStore('libs'); } catch (e) { /* rien */ } };
        r.onsuccess = function () { finish(r.result); };
        r.onerror = function () { finish(null); };
        r.onblocked = function () { finish(null); };
        setTimeout(function () { finish(null); }, 2500);
      } catch (e) { finish(null); }
    },
    get: function (key, cb) {
      LibCache.open(function (db) {
        if (!db) return cb(null);
        var done = false;
        function finish(v) { if (!done) { done = true; cb(v); } }
        try {
          var req = db.transaction('libs', 'readonly').objectStore('libs').get(key);
          req.onsuccess = function () { finish(req.result || null); };
          req.onerror = function () { finish(null); };
        } catch (e) { finish(null); }
        setTimeout(function () { finish(null); }, 8000);
      });
    },
    put: function (key, value) {
      LibCache.open(function (db) {
        if (!db) return;
        try { db.transaction('libs', 'readwrite').objectStore('libs').put(value, key); } catch (e) { /* plus de place : tant pis */ }
      });
    },
    remove: function (key) {
      LibCache.open(function (db) {
        if (!db) return;
        try { db.transaction('libs', 'readwrite').objectStore('libs')['delete'](key); } catch (e) { /* rien */ }
      });
    }
  };

  // Télécharge et lit la playlist (M3U ou Xtream). cb(err, bibliothèque)
  function fetchLib(profile, progress, cb) {
    if (profile.type === 'xtream') return loadXtream(profile, progress, cb);
    progress('Téléchargement de la playlist…');
    Net.text(profile.url, function (err, text) {
      if (err) return cb(err);
      progress('Lecture de la playlist…');
      setTimeout(function () {
        var lib;
        try {
          var raw = parseM3U(text);
          lib = classifyM3U(raw);
          lib.epgUrl = raw.epgUrl;
        } catch (e) { return cb(e); }
        if (!lib.live.length && !lib.movies.length && !lib.series.length) return cb(new Error('La playlist est vide'));
        cb(null, lib);
      }, 30);
    });
  }

  function signature(profile) {
    return JSON.stringify(['v1', profile.type, profile.url || '', profile.server || '', profile.username || '', profile.password || '', Settings.get().streamFormat]);
  }

  // copie « propre » à garder (sans les calculs faits pendant l'utilisation)
  function cacheable(lib) {
    function strip(list) {
      return list.map(function (it) {
        var o = {};
        for (var k in it) if (it.hasOwnProperty(k) && k !== '_s' && k !== 'seasons') o[k] = it[k];
        return o;
      });
    }
    return { live: strip(lib.live), movies: strip(lib.movies), series: strip(lib.series), epgUrl: lib.epgUrl || '', account: lib.account || null };
  }

  var Library = {
    data: null,
    profile: null,
    fromCache: false,

    // opts.force : ignorer la playlist gardée en mémoire
    load: function (profile, progress, cb, opts) {
      opts = opts || {};
      Library.profile = profile;
      var sig = signature(profile);
      var key = 'lib:' + profile.id;
      if (!opts.force && !opts.noCache) {
        return LibCache.get(key, function (c) {
          if (c && c.sig === sig && c.lib && c.lib.live) {
            Library.fromCache = true;
            finish(null, c.lib);
            // trop ancienne : mise à jour discrète en arrière-plan (prise en compte au prochain lancement)
            if (Date.now() - c.at > 6 * 3600000) Library.refreshLater(profile);
            return;
          }
          Library.load(profile, progress, cb, { noCache: true });
        });
      }
      Library.fromCache = false;
      fetchLib(profile, progress, function (err, lib) {
        if (err) return cb(err);
        // liste incomplète : elle ne remplace pas une bonne copie, et sera redemandée au prochain lancement
        if (lib.missing) {
          global.toast('Le serveur n\'a pas envoyé ' + lib.missing.join(' ni ') + ' : recharge la playlist plus tard');
          var part = cacheable(lib);
          LibCache.get(key, function (c) { if (!c || c.sig !== sig) LibCache.put(key, { sig: sig, at: 0, lib: part }); });
        } else LibCache.put(key, { sig: sig, at: Date.now(), lib: cacheable(lib) });
        finish(null, lib);
      });

      function finish(err, lib) {
        if (err) return cb(err);
        // numéros de chaîne : ceux du fournisseur, sinon l'ordre de la playlist
        var hasNum = false;
        U.each(lib.live, function (c) { if (c.num) hasNum = true; });
        U.each(lib.live, function (c, i) { if (!hasNum) c.num = i + 1; });
        if (profile.epgUrl) lib.epgUrl = profile.epgUrl;
        U.each(lib.live, function (c) {
          if (!isAdult(c.group) && ADULT_CHANNEL.test(compact(c.name).replace(/[^a-z0-9]+/g, ''))) c.group = 'Adultes · ' + (c.group || 'Chaînes');
        });
        Library.data = lib;
        Library.regroup();
        cb(null, lib);
      }
    },

    // Mise à jour en arrière-plan, quand on ne regarde rien (pour ne pas faire saccader la vidéo).
    refreshLater: function (profile) {
      setTimeout(function () {
        var top = global.App && global.App.top();
        if (top && top.video) return Library.refreshLater(profile);
        if (Library.profile !== profile) return;
        fetchLib(profile, function () {}, function (err, lib) {
          // liste incomplète : la copie déjà gardée reste meilleure
          if (err || lib.missing || Library.profile !== profile) return;
          LibCache.put('lib:' + profile.id, { sig: signature(profile), at: Date.now(), lib: cacheable(lib) });
        });
      }, 20000);
    },

    forget: function (profileId) { LibCache.remove('lib:' + profileId); },

    regroup: function () {
      var d = Library.data;
      if (!d) return;
      var hide = Settings.get().hideAdult;
      d.liveGroups = groupBy(d.live, hide, 'live');
      d.movieGroups = groupBy(d.movies, hide, 'movie');
      d.seriesGroups = groupBy(d.series, hide, 'series');
      // accès direct par identifiant (au lieu de parcourir des dizaines de milliers d'éléments)
      var index = {};
      U.each([d.live, d.movies, d.series], function (list) { for (var i = 0; i < list.length; i++) index[list[i].id] = list[i]; });
      d.index = index;
      var newest = function (list, kind) {
        return list.filter(function (x) { return x.added && !blocked(x.group, hide) && !isHidden(kind, x.group); })
          .sort(function (a, b) { return b.added - a.added; }).slice(0, 40);
      };
      d.latestMovies = newest(d.movies, 'movie');
      d.latestSeries = newest(d.series, 'series');
    },

    byId: function (id) {
      var d = Library.data;
      if (!d) return null;
      if (d.index) return d.index[id] || null;
      var lists = [d.live, d.movies, d.series];
      for (var l = 0; l < lists.length; l++) {
        for (var i = 0; i < lists[l].length; i++) if (lists[l][i].id === id) return lists[l][i];
      }
      return null;
    },

    // Recherche par mots : chaque mot tapé doit apparaître, dans n'importe quel ordre, sans tenir compte des accents.
    // Les meilleurs résultats d'abord : titre qui commence par la recherche, puis mots en début de mot.
    search: function (q) {
      var d = Library.data;
      var res = { live: [], movies: [], series: [] };
      if (!d || !q) return res;
      var hide = Settings.get().hideAdult;
      var full = normalize(q).replace(/[^a-z0-9]+/g, ' ').trim();
      var words = full ? full.split(' ') : [];
      if (!words.length) return res;
      function scan(list, out, kind) {
        var found = [];
        for (var i = 0; i < list.length && found.length < 400; i++) {
          var it = list[i];
          var n = it._s;
          if (n === undefined) n = it._s = ' ' + normalize(it.name).replace(/[^a-z0-9]+/g, ' ').trim() + ' ';
          var ok = true;
          for (var w = 0; w < words.length; w++) if (n.indexOf(words[w]) === -1) { ok = false; break; }
          if (!ok || blocked(it.group, hide) || isHidden(kind, it.group)) continue;
          var score = n.indexOf(' ' + full) === 0 ? 0 : (n.indexOf(' ' + full) !== -1 ? 1 : 2);
          for (var w2 = 0; w2 < words.length; w2++) if (n.indexOf(' ' + words[w2]) === -1) score += 1;
          found.push({ it: it, s: score, i: i });
        }
        found.sort(function (a, b) { return a.s - b.s || a.i - b.i; });
        for (var k = 0; k < found.length && k < 60; k++) out.push(found[k].it);
      }
      scan(d.live, res.live, 'live');
      scan(d.movies, res.movies, 'movie');
      scan(d.series, res.series, 'series');
      return res;
    },

    // Masquer / réafficher une catégorie (ex. les chaînes d'un autre pays)
    hideGroup: function (kind, group) {
      var h = U.extend({}, Settings.get().hiddenGroups || {});
      h[kind + ':' + group] = true;
      Settings.set({ hiddenGroups: h });
      Library.regroup();
    },
    hiddenCount: function () { return Object.keys(Settings.get().hiddenGroups || {}).length; },
    showAllGroups: function () { Settings.set({ hiddenGroups: {} }); Library.regroup(); },

    isAdult: isAdult,
    isKids: isKids,
    niceGroup: niceGroup,
    kidsMode: kidsMode,
    blocked: blocked,
    parseM3U: parseM3U,
    classifyM3U: classifyM3U,
    movieInfo: function (item, cb) { movieInfo(Library.profile, item, cb); },
    seriesInfo: function (s, cb) { seriesInfo(Library.profile, s, cb); }
  };

  function normalize(s) {
    s = String(s || '').toLowerCase();
    var from = 'àâäáãåçéèêëíìîïñóòôöõúùûüýÿœæ';
    var to = 'aaaaaaceeeeiiiinooooouuuuyyoa';
    var out = '';
    for (var i = 0; i < s.length; i++) {
      var p = from.indexOf(s.charAt(i));
      out += p === -1 ? s.charAt(i) : to.charAt(p);
    }
    return out;
  }

  // =============================================================== guide des programmes

  var Epg = {
    cache: {},       // clé -> {at, list}
    ready: false,
    pending: {},

    start: function () {
      var d = Library.data;
      Epg.cache = {};
      Epg.ready = false;
      if (!d || !d.epgUrl || !Net.hasService) return;
      Epg.tries = 0;
      Epg.load(d.epgUrl);
    },

    // Au retour sur l'appli : la TV la garde parfois ouverte des jours, et le guide n'a que 36 h d'avance.
    refresh: function () {
      var d = Library.data;
      if (!d || !d.epgUrl || !Net.hasService || Date.now() - (Epg.loadedAt || 0) < 6 * 3600000) return;
      Epg.tries = 0;
      Epg.load(d.epgUrl);
    },

    load: function (url) {
      var token = Epg.token = {};
      Epg.loadedAt = Date.now();
      Net.api('/epg/load', { url: url }, function () {
        (function poll() {
          if (token !== Epg.token) return;
          Net.api('/epg/status', {}, function (err, st) {
            if (!err && st && st.state === 'ready') { Epg.ready = true; Epg.cache = {}; if (Epg.onReady) Epg.onReady(); return; }
            if (!err && st && st.state === 'loading') return setTimeout(poll, 3000);
            // échec : nouvel essai après 1, 2 puis 3 minutes
            if (++Epg.tries <= 3) setTimeout(function () { if (token === Epg.token) Epg.load(url); }, (global.CANAPE_EPG_RETRY || 60000) * Epg.tries);
          });
        })();
      });
    },

    // Programme en cours et suivant pour une liste de chaînes (rappel avec {clé: [prog, …]}).
    now: function (channels, cb) {
      var out = {}, missing = [];
      var t = Date.now();
      U.each(channels, function (c) {
        var k = c.epgKey;
        if (!k) return;
        var hit = Epg.cache[k];
        if (hit && t - hit.at < 60000 && (!hit.list[0] || hit.list[0].e > t)) out[k] = hit.list;
        else missing.push(c);
      });
      if (!missing.length) return cb(out);
      if (Net.hasService && Epg.ready) {
        var keys = missing.map(function (c) { return c.epgKey; });
        Net.api('/epg/now', { limit: 2, ids: keys.join('|') }, function (err, data) {
          U.each(keys, function (k) {
            var list = (data && data[k]) || [];
            Epg.cache[k] = { at: Date.now(), list: list };
            out[k] = list;
          });
          cb(out);
        });
        return;
      }
      // Xtream sans guide complet : on demande chaîne par chaîne (limité aux premières)
      var p = Library.profile;
      if (p && p.type === 'xtream') {
        var todo = missing.filter(function (c) { return c.streamId; }).slice(0, 6);
        var left = todo.length;
        if (!left) return cb(out);
        U.each(todo, function (c) {
          Net.json(xtreamApi(p, 'action=get_short_epg&limit=2&stream_id=' + c.streamId), function (err, d) {
            var list = [];
            if (!err && d && d.epg_listings) {
              U.each(d.epg_listings, function (e) {
                list.push({
                  s: (+e.start_timestamp) * 1000, e: (+e.stop_timestamp) * 1000,
                  t: b64(e.title), d: b64(e.description)
                });
              });
            }
            Epg.cache[c.epgKey] = { at: Date.now(), list: list };
            out[c.epgKey] = list;
            if (--left === 0) cb(out);
          });
        });
        return;
      }
      cb(out);
    }
  };

  // Programmes des prochaines heures pour la grille du guide (rappel avec {clé: [prog, …]}).
  Epg.grid = function (channels, cb) {
    var out = {}, missing = [], t = Date.now();
    U.each(channels, function (c) {
      var k = c.epgKey;
      if (!k) return;
      var hit = Epg.cache['g:' + k];
      if (hit && t - hit.at < 300000) out[k] = hit.list;
      else missing.push(c);
    });
    if (!missing.length) return cb(out);
    function store(k, list) {
      list = (list || []).filter(function (p) { return p.e > t; });
      Epg.cache['g:' + k] = { at: Date.now(), list: list };
      out[k] = list;
    }
    if (Net.hasService && Epg.ready) {
      var keys = missing.map(function (c) { return c.epgKey; });
      Net.api('/epg/now', { limit: 24, ids: keys.join('|') }, function (err, data) {
        U.each(keys, function (k) { store(k, data && data[k]); });
        cb(out);
      });
      return;
    }
    var p = Library.profile;
    if (p && p.type === 'xtream') {
      var todo = missing.filter(function (c) { return c.streamId; }).slice(0, 12);
      var left = todo.length;
      if (!left) return cb(out);
      U.each(todo, function (c) {
        Net.json(xtreamApi(p, 'action=get_short_epg&limit=16&stream_id=' + c.streamId), function (err, d) {
          var list = [];
          if (!err && d && d.epg_listings) U.each(d.epg_listings, function (e) {
            list.push({ s: (+e.start_timestamp) * 1000, e: (+e.stop_timestamp) * 1000, t: b64(e.title), d: b64(e.description) });
          });
          store(c.epgKey, list);
          if (--left === 0) cb(out);
        });
      });
      return;
    }
    cb(out);
  };

  function b64(s) {
    if (!s) return '';
    try { return decodeURIComponent(escape(global.atob(s))); } catch (e) { return s; }
  }

  // =============================================================== favoris, récents, reprise

  // Les données de chaque personne (Ma liste, progression…) : par playlist, et par profil de la maison.
  // Le premier profil garde les données d'avant (aucune perte en ajoutant des profils).
  function scoped(key) { return scopedFor(key, Viewers.activeId()); }
  // même chose pour un profil de la maison donné (la synchronisation les passe tous)
  function scopedFor(key, v) {
    var p = Library.profile;
    return key + '.' + (p ? p.id : 'none') + (v && v !== 'main' ? '~' + v : '');
  }

  // ---------------------------------------------------------------- profils de la maison (« Qui regarde ? »)
  var VIEWER_COLORS = ['#e5533d', '#3d8be5', '#2fa36b', '#d9a42b', '#9b59d0', '#e05c9e'];
  var Viewers = {
    list: function () {
      var l = U.store.get('viewers', null);
      return l && l.length ? l : [{ id: 'main', name: 'Moi', color: VIEWER_COLORS[0] }];
    },
    save: function (l) { U.store.set('viewers', l); },
    activeId: function () { return U.store.get('activeViewer', 'main'); },
    active: function () {
      var id = Viewers.activeId(), l = Viewers.list();
      for (var i = 0; i < l.length; i++) if (l[i].id === id) return l[i];
      return l[0];
    },
    setActive: function (id) { U.store.set('activeViewer', id); },
    add: function (name) {
      var l = Viewers.list();
      var v = { id: 'v' + Date.now().toString(36), name: name, color: VIEWER_COLORS[l.length % VIEWER_COLORS.length] };
      l.push(v);
      Viewers.save(l);
      return v;
    },
    rename: function (id, name) {
      var l = Viewers.list();
      U.each(l, function (v) { if (v.id === id) v.name = name; });
      Viewers.save(l);
    },
    // profil enfant (seulement les catégories jeunesse)
    setKids: function (id, on) {
      var l = Viewers.list();
      U.each(l, function (v) { if (v.id === id) { if (on) v.kids = true; else delete v.kids; } });
      Viewers.save(l);
    },
    remove: function (id) {
      if (id === 'main') return;
      Viewers.save(Viewers.list().filter(function (v) { return v.id !== id; }));
      if (Viewers.activeId() === id) Viewers.setActive('main');
    }
  };

  function snapshot(it) {
    return {
      id: it.id, kind: it.kind, name: it.name, logo: it.logo, url: it.url, group: it.group,
      epgKey: it.epgKey, streamId: it.streamId, seriesId: it.seriesId, num: it.num,
      season: it.season, episode: it.episode, seriesName: it.seriesName, seriesRef: it.seriesRef,
      durationSec: it.durationSec
    };
  }

  var User = {
    favorites: function () { return U.store.get(scoped('fav'), []); },
    // pouce haut (1) / pouce bas (-1) : sert aux recommandations
    rating: function (id) { var r = U.store.get(scoped('ratings'), {})[id]; return r ? r.v : 0; },
    rate: function (it, v) {
      var all = U.store.get(scoped('ratings'), {});
      if (!v || (all[it.id] && all[it.id].v === v)) delete all[it.id];
      else all[it.id] = { v: v, at: Date.now(), item: { id: it.id, kind: it.kind, name: it.name, group: it.group || '', genre: it.genre || '' } };
      U.store.set(scoped('ratings'), all);
      return all[it.id] ? all[it.id].v : 0;
    },
    ratings: function () { return U.store.get(scoped('ratings'), {}); },
    isFavorite: function (id) {
      return !!U.find(User.favorites(), function (f) { return f.id === id; });
    },
    toggleFavorite: function (it) {
      var list = User.favorites();
      var had = false;
      list = list.filter(function (f) { if (f.id === it.id) { had = true; return false; } return true; });
      if (!had) list.unshift(snapshot(it));
      U.store.set(scoped('fav'), list.slice(0, 300));
      return !had;
    },
    recents: function () { return U.store.get(scoped('recent'), []); },
    addRecent: function (it) {
      var list = User.recents().filter(function (r) { return r.id !== it.id; });
      list.unshift(snapshot(it));
      U.store.set(scoped('recent'), list.slice(0, 20));
    },
    progress: function () { return U.store.get(scoped('progress'), {}); },
    getProgress: function (id) { return User.progress()[id] || null; },
    // Position de lecture. dur peut être 0 si la TV ne connaît pas la durée : on garde quand même la position.
    // endAt : début du générique de fin (s'il est connu) — arrivé là, l'épisode est vu.
    setProgress: function (it, pos, dur, endAt) {
      var all = User.progress();
      var finished = User.nearEnd(it, pos, dur);
      if (endAt > 0 && pos >= endAt - 3) finished = true;
      if (finished) { delete all[it.id]; User.markWatched(it); }
      else if (pos < 15) { delete all[it.id]; }
      else all[it.id] = { pos: pos, dur: dur || 0, at: Date.now(), item: snapshot(it) };
      // ne garde que les 60 plus récents
      var keys = Object.keys(all).sort(function (a, b) { return all[b].at - all[a].at; });
      for (var i = 60; i < keys.length; i++) delete all[keys[i]];
      U.store.set(scoped('progress'), all);
    },
    // Vu en entier ? Plus de 95 %, ou moins d'une minute avant la fin pour les vidéos de plus de 5 min.
    // Film : le générique de fin dure souvent 5 à 12 minutes, donc 90 % ou moins de 12 minutes restantes suffisent.
    nearEnd: function (it, pos, dur) {
      if (!(dur > 0)) return false;
      var r = pos / dur, left = dur - pos;
      if (r > 0.95 || (dur >= 300 && left < 60)) return true;
      var film = it && it.kind !== 'episode' && it.kind !== 'live' && dur >= 45 * 60;
      return !!film && (r >= 0.9 || (dur >= 80 * 60 && left <= 12 * 60));
    },
    // « Reprendre la lecture » : les films en cours, et pour chaque série seulement le dernier épisode commencé
    // (rien si un épisode plus récent de la série a été vu jusqu'au bout : la série passe alors par « À reprendre »).
    continueWatching: function () {
      var all = User.progress(), seen = User.watched(), dismissed = User.dismissed();
      var lastSeen = {}, k;
      for (k in seen) if (seen.hasOwnProperty(k) && seen[k].seriesRef && (!lastSeen[seen[k].seriesRef] || seen[k].at > lastSeen[seen[k].seriesRef])) lastSeen[seen[k].seriesRef] = seen[k].at;
      var seriesTaken = {};
      var out = [];
      U.each(Object.keys(all).sort(function (a, b) { return all[b].at - all[a].at; }), function (key) {
        var p = all[key], it = p.item || {};
        var ref = it.kind === 'episode' ? (it.seriesRef || it.seriesName || '') : '';
        if (ref) {
          if (seriesTaken[ref]) return;
          seriesTaken[ref] = true;
          if (lastSeen[ref] && lastSeen[ref] > p.at) return;
        }
        if (dismissed[ref || key] && dismissed[ref || key] >= p.at) return;
        var x = U.extend({}, it);
        x.progress = p.dur ? p.pos / p.dur : 0.02;
        out.push(x);
      });
      return out;
    },
    // Séries terminées (dernier épisode vu jusqu'au bout)
    seriesDone: function () { return U.store.get(scoped('seriesDone'), {}); },
    markSeriesDone: function (ref) {
      if (!ref) return;
      var all = User.seriesDone();
      all[ref] = Date.now();
      U.store.set(scoped('seriesDone'), all);
    },
    // Séries commencées et pas finies, la plus récente d'abord : [{ref, at, ep, pos, mode}]
    seriesInProgress: function () {
      var map = {}, k, prog = User.progress(), seen = User.watched(), done = User.seriesDone();
      function add(ref, at, info) {
        if (!ref) return;
        if (!map[ref] || at > map[ref].at) map[ref] = U.extend({ ref: ref, at: at }, info);
      }
      for (k in prog) if (prog.hasOwnProperty(k) && prog[k].item && prog[k].item.kind === 'episode') {
        add(prog[k].item.seriesRef, prog[k].at, { mode: 'resume', season: prog[k].item.season, episode: prog[k].item.episode, pos: prog[k].pos });
      }
      for (k in seen) if (seen.hasOwnProperty(k) && seen[k].seriesRef) {
        add(seen[k].seriesRef, seen[k].at, { mode: 'next', season: seen[k].season, episode: seen[k].episode });
      }
      var out = [];
      var dis = User.dismissed();
      for (k in map) if (map.hasOwnProperty(k) && !(done[k] && done[k] >= map[k].at) && !(dis[k] && dis[k] >= map[k].at)) out.push(map[k]);
      return out.sort(function (a, b) { return b.at - a.at; });
    },

    // Épisodes (et films) vus jusqu'au bout
    watched: function () { return U.store.get(scoped('watched'), {}); },
    isWatched: function (id) { return !!User.watched()[id]; },
    markWatched: function (it) {
      if (!it || !it.id) return;
      var all = User.watched();
      all[it.id] = { at: Date.now(), seriesRef: it.seriesRef || '', season: it.season || 0, episode: it.episode || 0 };
      var keys = Object.keys(all).sort(function (a, b) { return all[b].at - all[a].at; });
      for (var i = 500; i < keys.length; i++) delete all[keys[i]];
      U.store.set(scoped('watched'), all);
    },
    // Plusieurs épisodes vus d'un coup (dans l'ordre : le dernier de la liste devient « le plus récent »).
    markWatchedList: function (list) {
      if (!list || !list.length) return;
      var all = User.watched(), prog = User.progress(), base = Date.now() - list.length;
      U.each(list, function (it, i) {
        all[it.id] = { at: base + i + 1, seriesRef: it.seriesRef || '', season: it.season || 0, episode: it.episode || 0 };
        delete prog[it.id];
      });
      var keys = Object.keys(all).sort(function (a, b) { return all[b].at - all[a].at; });
      for (var j = 1500; j < keys.length; j++) delete all[keys[j]];
      U.store.set(scoped('watched'), all);
      U.store.set(scoped('progress'), prog);
    },
    // Retire la marque « vu » (et la série n'est plus considérée comme terminée).
    unmarkWatched: function (list) {
      if (!list || !list.length) return;
      var all = User.watched(), prog = User.progress(), done = User.seriesDone();
      U.each(list, function (it) {
        delete all[it.id]; delete prog[it.id];
        if (it.seriesRef) delete done[it.seriesRef];
      });
      U.store.set(scoped('watched'), all);
      U.store.set(scoped('progress'), prog);
      U.store.set(scoped('seriesDone'), done);
    },
    // Fin d'un animé : ending, aperçu de l'épisode suivant… jusqu'à 7 minutes après l'histoire.
    // Sans horaires précis, l'épisode compte comme vu à partir de 7 min avant la fin (et au moins 70 % regardés).
    animeEndAt: function (dur) {
      if (!(dur >= 900)) return 0;
      return Math.max(dur - 420, dur * 0.7);
    },
    // Remet d'aplomb les épisodes restés « à reprendre » alors qu'ils ont été finis :
    // fin d'animé atteinte, ou épisode bien avancé suivi d'un épisode plus loin dans la série.
    // eps : épisodes de la série dans l'ordre. Renvoie le nombre d'épisodes corrigés.
    settleEpisodes: function (eps, isAnime, seriesRef) {
      var prog = User.progress(), seen = User.watched(), fixed = 0, later = 0, i;
      for (i = eps.length - 1; i >= 0; i--) {
        var ep = eps[i], p = prog[ep.id], w = seen[ep.id];
        if (p) {
          var r = p.dur ? p.pos / p.dur : 0;
          var endAt = isAnime ? User.animeEndAt(p.dur) : 0;
          if ((endAt && p.pos >= endAt - 3) || (r >= 0.7 && later > p.at)) {
            seen[ep.id] = { at: p.at, seriesRef: seriesRef || '', season: ep.season || 0, episode: ep.episode || 0 };
            delete prog[ep.id];
            fixed++;
          }
        }
        later = Math.max(later, (p && p.at) || 0, (w && w.at) || 0);
      }
      if (fixed) { U.store.set(scoped('watched'), seen); U.store.set(scoped('progress'), prog); }
      return fixed;
    },
    // Même chose pour toutes les séries d'un coup (au démarrage, pour « Reprendre la lecture »).
    settleAll: function (isAnime) {
      var prog = User.progress(), seen = User.watched(), fixed = 0, k, j;
      function order(x) { return (+x.season || 0) * 10000 + (+x.episode || 0); }
      var bySeries = {};
      for (k in seen) if (seen.hasOwnProperty(k) && seen[k].seriesRef) (bySeries[seen[k].seriesRef] = bySeries[seen[k].seriesRef] || []).push({ o: order(seen[k]), at: seen[k].at });
      for (k in prog) if (prog.hasOwnProperty(k) && prog[k].item && prog[k].item.seriesRef) (bySeries[prog[k].item.seriesRef] = bySeries[prog[k].item.seriesRef] || []).push({ o: order(prog[k].item), at: prog[k].at });
      for (k in prog) {
        if (!prog.hasOwnProperty(k)) continue;
        var p = prog[k], it = p.item;
        // film resté « à reprendre » pendant son générique de fin : il est vu
        if (it && it.kind !== 'episode' && User.nearEnd(it, p.pos, p.dur)) {
          seen[k] = { at: p.at, seriesRef: '', season: 0, episode: 0 };
          delete prog[k];
          fixed++;
          continue;
        }
        if (!it || it.kind !== 'episode') continue;
        var r = p.dur ? p.pos / p.dur : 0, endAt = isAnime(it) ? User.animeEndAt(p.dur) : 0, later = false;
        var list = bySeries[it.seriesRef] || [];
        if (+it.season !== 0) for (j = 0; j < list.length; j++) if (list[j].o > order(it) && list[j].at > p.at) later = true;
        if ((endAt && p.pos >= endAt - 3) || (r >= 0.7 && later)) {
          seen[k] = { at: p.at, seriesRef: it.seriesRef || '', season: it.season || 0, episode: it.episode || 0 };
          delete prog[k];
          fixed++;
        }
      }
      if (fixed) { U.store.set(scoped('watched'), seen); U.store.set(scoped('progress'), prog); }
      return fixed;
    },
    // Générique d'une série (sauté à la main) : { start, end } en secondes
    intro: function (ref) { return (U.store.get(scoped('intros'), {}))[ref] || null; },
    setIntro: function (ref, seg) {
      var all = U.store.get(scoped('intros'), {}), old = all[ref];
      // plusieurs épisodes : on garde une moyenne (les génériques bougent de quelques secondes)
      if (old && Math.abs(old.start - seg.start) < 60) seg = { start: (old.start + seg.start) / 2, end: (old.end + seg.end) / 2 };
      all[ref] = { start: Math.round(seg.start), end: Math.round(seg.end), at: Date.now() };
      U.store.set(scoped('intros'), all);
    },
    // Retirer de « Reprendre la lecture » / « À reprendre » (revient dès que tu regardes à nouveau)
    dismissed: function () { return U.store.get(scoped('dismissed'), {}); },
    dismissResume: function (key) {
      if (!key) return;
      var all = User.dismissed();
      all[key] = Date.now();
      var keys = Object.keys(all).sort(function (a, b) { return all[b] - all[a]; });
      for (var i = 300; i < keys.length; i++) delete all[keys[i]];
      U.store.set(scoped('dismissed'), all);
    },
    clearNewEpisodes: function (ref) {
      var ne = User.newEpisodes();
      if (!ne[ref]) return;
      delete ne[ref];
      U.store.set(scoped('newEps'), ne);
    },
    unmarkSeriesDone: function (ref) {
      var all = User.seriesDone();
      if (!all[ref]) return;
      delete all[ref];
      U.store.set(scoped('seriesDone'), all);
    },

    // Nombre d'épisodes déjà connus par série, pour repérer les nouveaux épisodes.
    knownEpisodes: function () { return U.store.get(scoped('knownEps'), {}); },
    setKnownEpisodes: function (ref, n) {
      var all = User.knownEpisodes();
      all[ref] = n;
      U.store.set(scoped('knownEps'), all);
      var ne = User.newEpisodes();
      if (ne[ref]) { delete ne[ref]; U.store.set(scoped('newEps'), ne); }
    },
    // Séries suivies qui ont de nouveaux épisodes : { ref: { n, at } }
    newEpisodes: function () { return U.store.get(scoped('newEps'), {}); },
    addNewEpisodes: function (ref, n) {
      var ne = User.newEpisodes();
      ne[ref] = { n: ((ne[ref] && ne[ref].n) || 0) + n, at: Date.now() };
      U.store.set(scoped('newEps'), ne);
    },
    // Séries que tu suis : dans ta liste, commencées ou terminées.
    followedSeries: function () {
      var refs = [], seen = {}, k;
      function add(r) { if (r && !seen[r]) { seen[r] = true; refs.push(r); } }
      U.each(User.seriesInProgress(), function (sp) { add(sp.ref); });
      U.each(User.favorites(), function (f) { if (f.kind === 'series') add(f.id); });
      var done = User.seriesDone();
      for (k in done) if (done.hasOwnProperty(k)) add(k);
      return refs;
    },

    // Langue audio / sous-titres choisie pour chaque série.
    trackPrefs: function (ref) { return (U.store.get(scoped('trackPrefs'), {}))[ref] || null; },
    setTrackPrefs: function (ref, prefs) {
      if (!ref) return;
      var all = U.store.get(scoped('trackPrefs'), {});
      all[ref] = U.extend(all[ref] || {}, prefs);
      all[ref].at = Date.now();
      var keys = Object.keys(all).sort(function (a, b) { return all[b].at - all[a].at; });
      for (var i = 200; i < keys.length; i++) delete all[keys[i]];
      U.store.set(scoped('trackPrefs'), all);
    }
  };

  // ---------------------------------------------------------------- sauvegarde (playlists, listes, progression…)
  // Une copie est gardée sur la TV (et récupérée par le script de mise à jour de l'ordinateur) :
  // si le mode développeur expire et que l'appli est réinstallée, tout revient tout seul.
  var NOT_SAVED = /^canape\.(skip\.|devmode|backupAt|newEpsCheck|code)/;
  var Backup = {
    last: '',
    collect: function () {
      var data = {}, ls = global.localStorage;
      try {
        for (var i = 0; i < ls.length; i++) {
          var k = ls.key(i);
          if (k && k.indexOf('canape.') === 0 && !NOT_SAVED.test(k)) data[k] = ls.getItem(k);
        }
      } catch (e) { /* rien */ }
      return { v: 1, at: Date.now(), data: data };
    },
    // cb(ok)
    save: function (cb) {
      cb = cb || function () {};
      if (!Net.hasService) return cb(false);
      var b = Backup.collect();
      // rien à sauver (appli vide, juste réinstallée) : surtout ne pas écraser la bonne copie
      if (!Backup.hasProfiles(b)) return cb(false);
      var sig = JSON.stringify(b.data);
      if (sig === Backup.last) return cb(true);
      var body = JSON.stringify(b);
      function done(ok) { if (ok) { Backup.last = sig; U.store.set('backupAt', b.at); } cb(ok); }
      if (Net.mode === 'http') {
        var x = new XMLHttpRequest();
        x.open('POST', Net.service + '/backup/save', true);
        x.setRequestHeader('Content-Type', 'text/plain');
        x.onload = function () { done(x.status === 200); };
        x.onerror = function () { done(false); };
        x.send(body);
      } else Net.api('/backup/save', { data: body }, function (err) { done(!err); });
    },
    // cb(null | sauvegarde)
    load: function (cb) {
      if (!Net.hasService) return cb(null);
      Net.api('/backup/load', {}, function (err, d) { cb(!err && d && d.found && d.backup && d.backup.data ? d.backup : null); });
    },
    restore: function (b) {
      var n = 0;
      for (var k in b.data) if (b.data.hasOwnProperty(k) && k.indexOf('canape.') === 0) {
        try { global.localStorage.setItem(k, b.data[k]); n++; } catch (e) { /* rien */ }
      }
      return n;
    },
    hasProfiles: function (b) {
      try { return JSON.parse(b.data['canape.profiles'] || '[]').length > 0; } catch (e) { return false; }
    }
  };

  // ---------------------------------------------------------------- résumé pour l'écran d'accueil de la TV
  // (« Reprendre » en grand, nouveaux épisodes) : envoyé au service, où l'écran d'accueil vient le lire.
  var HomeFeed = {
    build: function () {
      var prog = User.progress(), out = [], k, ha = Settings.get().hideAdult;
      U.each(User.seriesInProgress(), function (sp) {
        var s = Library.byId(sp.ref);
        if (!s || blocked(s.group, ha)) return;
        var code = 'S' + U.pad(+sp.season || 1) + 'E' + U.pad(+sp.episode || 1), pct = 0, sub;
        if (sp.mode === 'resume') {
          for (k in prog) if (prog.hasOwnProperty(k) && prog[k].item && prog[k].item.seriesRef === sp.ref && prog[k].at === sp.at) pct = prog[k].dur ? prog[k].pos / prog[k].dur : 0;
          sub = 'Reprendre ' + code + (sp.pos ? ' à ' + U.duration(sp.pos) : '');
        } else sub = 'Épisode suivant après ' + code;
        out.push({ id: s.id, kind: 'series', title: s.name, sub: sub, image: s.logo || '', backdrop: s.backdrop || '', progress: pct, at: sp.at });
      });
      U.each(User.continueWatching(), function (it) {
        if (it.kind !== 'movie' || blocked(it.group, ha)) return;
        var p = prog[it.id];
        out.push({ id: it.id, kind: 'movie', title: it.name, sub: 'Reprendre' + (p && p.pos ? ' à ' + U.duration(p.pos) : ''), image: it.logo || '', backdrop: '', progress: it.progress || 0, at: p ? p.at : 0 });
      });
      out.sort(function (a, b) { return b.at - a.at; });
      var fresh = [], ne = User.newEpisodes();
      U.each(Object.keys(ne).sort(function (a, b) { return ne[b].at - ne[a].at; }), function (ref) {
        var s2 = Library.byId(ref);
        if (s2 && !blocked(s2.group, ha)) fresh.push({ id: s2.id, kind: 'series', title: s2.name, sub: ne[ref].n > 1 ? '+' + ne[ref].n + ' nouveaux épisodes' : '+1 nouvel épisode', image: s2.logo || '', backdrop: s2.backdrop || '' });
      });
      var v = global.Viewers ? global.Viewers.active() : null;
      return { v: 1, at: Date.now(), viewer: v ? { id: v.id, name: v.name } : null, resume: out.slice(0, 12), fresh: fresh.slice(0, 12) };
    },
    push: function () {
      if (!Net.hasService || !Library.data) return;
      var body;
      try { body = JSON.stringify(HomeFeed.build()); } catch (e) { return; }
      if (body === HomeFeed.last) return;
      HomeFeed.last = body;
      if (Net.mode === 'http') {
        var x = new XMLHttpRequest();
        x.open('POST', Net.service + '/home/save', true);
        x.setRequestHeader('Content-Type', 'text/plain');
        x.send(body);
      } else Net.api('/home/save', { data: body }, function () {});
    }
  };

  // Vérifie en arrière-plan si les séries suivies ont de nouveaux épisodes (au plus toutes les 3 heures).
  var NewEpisodes = {
    running: false,
    countEpisodes: function (s) {
      var n = 0, k;
      for (k in (s.seasons || {})) if (s.seasons.hasOwnProperty(k) && +k !== 0) n += (s.seasons[k] || []).length;
      return n;
    },
    check: function (cb, opts) {
      opts = opts || {};
      cb = cb || function () {};
      if (NewEpisodes.running || !Library.profile) return cb(0);
      var lastKey = scoped('newEpsCheck');
      if (!opts.force && Date.now() - U.store.get(lastKey, 0) < 3 * 3600 * 1000) return cb(0);
      U.store.set(lastKey, Date.now());
      var refs = User.followedSeries().slice(0, opts.max || 30), i = 0, found = 0;
      NewEpisodes.running = true;
      function next() {
        if (i >= refs.length) { NewEpisodes.running = false; return cb(found); }
        if (opts.pause && opts.pause()) return setTimeout(next, 5000);
        var ref = refs[i++], s = Library.byId(ref);
        if (!s || s.kind !== 'series') return setTimeout(next, 0);
        var wasLoaded = !!s.seasons;
        if (wasLoaded && Library.profile.type === 'xtream') s.seasons = null; // relire la liste à jour
        var keep = s.seasons;
        seriesInfo(Library.profile, s, function (err) {
          if (err) { if (!s.seasons) s.seasons = keep; return setTimeout(next, 300); }
          var n = NewEpisodes.countEpisodes(s), known = User.knownEpisodes()[ref];
          if (known === undefined) User.setKnownEpisodes(ref, n);
          else if (n > known) {
            User.addNewEpisodes(ref, n - known);
            var all = User.knownEpisodes(); all[ref] = n; U.store.set(scoped('knownEps'), all);
            User.unmarkSeriesDone(ref);
            found++;
          }
          // animé : on rafraîchit aussi la date du prochain épisode
          var Sk = global.Skip, pi = { kind: 'episode', seriesRef: ref, seriesName: s.name, group: s.group };
          if (Sk && Sk.isAnime(pi)) return Sk.nextEpisode(s.name, function () { setTimeout(next, 300); });
          setTimeout(next, 300);
        });
      }
      next();
    }
  };

  // =============================================================== en vedette
  // Les films et séries les plus regardés en ce moment (classement de Cinemeta, tiré d'IMDb),
  // gardés seulement s'ils sont dans la playlist. Mis à jour deux fois par jour.
  var FEAT_URL = 'https://cinemeta-catalogs.strem.io/top/catalog/';
  var FEAT_TTL = 12 * 3600 * 1000;

  // « FR - Hunger Games : La Révolte - Partie 1 (2014) [4K] » → « hunger games la revolte partie 1 »
  function featNorm(s) {
    s = String(s || '').toLowerCase();
    s = s.replace(/^\s*(\|[^|]*\||\[[^\]]*\]|[a-z]{2,4}\s*[-:|]\s+)+/, '');
    s = s.replace(/\((19|20)\d\d\)|\[(19|20)\d\d\]/g, ' ');
    s = s.replace(/\b(vostfr|vf|vff|multi|4k|uhd|fhd|hd|sd|1080p|720p|hevc|x265|h265)\b/g, ' ');
    s = s.replace(/[àâä]/g, 'a').replace(/[éèêë]/g, 'e').replace(/[îï]/g, 'i').replace(/[ôö]/g, 'o').replace(/[ùûü]/g, 'u').replace(/ç/g, 'c');
    s = s.replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, ' ').trim();
    return s.replace(/^(the|le|la|les|l) /, '');
  }
  function featYear(it) {
    var m = String(it.name || '').match(/\((19|20)\d\d\)/);
    return +(it.year || (m ? m[0].slice(1, 5) : 0)) || 0;
  }

  var Featured = {
    // { movie: [{n, y, tmdb, imdb}], series: [...] } dans l'ordre du classement
    data: null,

    load: function (cb) {
      cb = cb || function () {};
      var cache = U.store.get('featured', null);
      if (cache && Date.now() - cache.at < FEAT_TTL && cache.movie && cache.series) { Featured.data = cache; return cb(null, false); }
      if (cache) Featured.data = cache;
      var out = { at: Date.now(), movie: [], series: [] }, pages = { movie: [[], []], series: [[], []] }, left = 4;
      function page(type, n) {
        Net.json((global.CANAPE_FEATURED || FEAT_URL) + type + '/top' + (n ? '/skip=' + n * 50 : '') + '.json', function (err, d) {
          if (!err && d && d.metas) U.each(d.metas, function (m) {
            if (!m || !m.name) return;
            pages[type][n].push({ n: m.name, y: parseInt(m.releaseInfo || m.year || '', 10) || 0, tmdb: m.moviedb_id ? String(m.moviedb_id) : '', imdb: m.imdb_id || '' });
          });
          if (--left) return;
          // les pages arrivent dans le désordre : on les remet dans l'ordre du classement
          out.movie = pages.movie[0].concat(pages.movie[1]);
          out.series = pages.series[0].concat(pages.series[1]);
          if (!out.movie.length || !out.series.length) return cb(new Error('Classement indisponible'), false);
          U.store.set('featured', out);
          Featured.data = out;
          cb(null, true);
        });
      }
      // les 100 premiers de chaque catégorie
      page('movie', 0); page('movie', 1); page('series', 0); page('series', 1);
    },

    // les titres de la playlist qui sont dans le classement, du plus regardé au moins regardé
    pick: function (kind, max) {
      if (!Featured.data) Featured.data = U.store.get('featured', null);
      var d = Featured.data, lib = Library.data;
      if (!d || !lib) return [];
      var list = kind === 'movie' ? lib.movies : lib.series, top = d[kind === 'movie' ? 'movie' : 'series'] || [];
      var byName = {}, byTmdb = {};
      U.each(list, function (it) {
        var k = featNorm(it.name);
        if (k) (byName[k] = byName[k] || []).push(it);
        if (it.tmdb) byTmdb[String(it.tmdb)] = it;
      });
      var out = [], seen = {};
      U.each(top, function (t, rank) {
        if (out.length >= (max || 30)) return;
        var hit = t.tmdb && byTmdb[t.tmdb];
        if (!hit) {
          var c = byName[featNorm(t.n)];
          if (c) {
            // même titre : l'année départage (un remake, une autre série du même nom)
            for (var i = 0; i < c.length && !hit; i++) { var y = featYear(c[i]); if (!y || !t.y || Math.abs(y - t.y) <= 1) hit = c[i]; }
          }
        }
        if (!hit || seen[hit.id]) return;
        seen[hit.id] = true;
        var x = U.extend({}, hit);
        x.realItem = hit;
        x.rank = rank + 1;
        out.push(x);
      });
      return out;
    }
  };
  Featured.norm = featNorm;

  // =============================================================== synchronisation entre appareils
  // La TV, le téléphone et le site partagent, profil par profil, la progression, les épisodes vus,
  // Ma liste, les séries finies ou retirées et les génériques appris. Le site Canapé TV sert de point
  // de rendez-vous ; un « code de synchronisation » (tiré au hasard) relie les appareils entre eux.
  var SYNC_MAPS = ['progress', 'watched', 'fav', 'seriesDone', 'dismissed', 'intros', 'ratings'];
  var SYNC_ALPHA = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

  function sameJson(a, b) { return JSON.stringify(a === undefined ? null : a) === JSON.stringify(b === undefined ? null : b); }

  var Sync = {
    running: false,
    timer: null,
    lastAt: 0,
    lastError: '',

    config: function () { return U.store.get('sync', null); },
    // adresse du site : sur le site lui-même, c'est la page en cours
    siteUrl: function () {
      var c = Sync.config();
      var u = (c && c.url) || (Net.mode === 'web' ? String(global.location.origin || '') : '');
      return String(u || '').replace(/\/+$/, '');
    },
    enabled: function () { var c = Sync.config(); return !!(c && c.key && Sync.siteUrl()); },
    setConfig: function (url, key) {
      url = String(url || '').trim().replace(/\/+$/, '');
      if (url && !/^https?:\/\//i.test(url)) url = 'https://' + url;
      U.store.set('sync', { url: url, key: String(key || '').trim().toUpperCase(), at: Date.now() });
      Sync.forgetSnapshots();
    },
    disable: function () { U.store.remove('sync'); Sync.forgetSnapshots(); },
    newKey: function () {
      var s = '';
      for (var i = 0; i < 12; i++) {
        if (i && i % 4 === 0) s += '-';
        s += SYNC_ALPHA.charAt(Math.floor(Math.random() * SYNC_ALPHA.length));
      }
      return s;
    },
    // nouveau code ou nouvel appareil : on renvoie tout au prochain passage
    forgetSnapshots: function () {
      try {
        U.store.remove('syncSnap.viewers');
        for (var i = global.localStorage.length - 1; i >= 0; i--) {
          var k = global.localStorage.key(i);
          if (k && k.indexOf('canape.syncSnap.') === 0) global.localStorage.removeItem(k);
        }
      } catch (e) { /* rien */ }
    },
    // même profil sur tous les appareils : « main » pour le premier, sinon le prénom
    viewerKey: function (v) {
      v = v || Viewers.active();
      if (!v || v.id === 'main') return 'main';
      return String(v.name || '').toLowerCase().replace(/[àâä]/g, 'a').replace(/[éèêë]/g, 'e').replace(/[îï]/g, 'i')
        .replace(/[ôö]/g, 'o').replace(/[ùûü]/g, 'u').replace(/ç/g, 'c').replace(/[^a-z0-9]+/g, '') || v.id;
    },

    readMap: function (name, vid) {
      if (name === 'fav') {
        var o = {};
        U.each(U.store.get(scopedFor('fav', vid), []), function (f) { if (f && f.id) o[f.id] = f; });
        return o;
      }
      return U.store.get(scopedFor(name, vid), {});
    },
    // data : { id: [valeur, date] } venant du site ; extra : entrées locales gardées telles quelles
    writeMap: function (name, values, dates, vid) {
      if (name === 'fav') {
        var ids = Object.keys(values).sort(function (a, b) { return (dates[b] || 0) - (dates[a] || 0); });
        U.store.set(scopedFor('fav', vid), ids.map(function (id) { return values[id]; }).slice(0, 300));
        return;
      }
      U.store.set(scopedFor(name, vid), values);
    },

    // Envoie ce qui a changé ici depuis la dernière fois et récupère ce qui a changé ailleurs,
    // pour chaque profil de la maison (la liste des profils voyage avec le premier). cb(err, changé)
    run: function (cb) {
      cb = cb || function () {};
      if (!Sync.enabled() || !Library.profile) return cb(null, false);
      if (Sync.running) return cb(null, false);
      Sync.running = true;
      var anyChange = false, firstErr = null, done = {};
      function next() {
        var l = Viewers.list(), v = null;
        for (var i = 0; i < l.length; i++) if (!done[l[i].id]) { v = l[i]; break; }
        if (!v) {
          Sync.running = false;
          if (!firstErr) { Sync.lastAt = Date.now(); Sync.lastError = ''; }
          return cb(firstErr, anyChange);
        }
        done[v.id] = true;
        Sync.runOne(v, v.id === l[0].id, function (err, changed) {
          if (err && !firstErr) { firstErr = err; Sync.lastError = err.message; }
          if (changed) anyChange = true;
          if (err) { Sync.running = false; return cb(firstErr, anyChange); }
          next();
        });
      }
      next();
    },

    // les profils de la maison : { clé: {name, color} }
    localViewers: function () {
      var o = {};
      U.each(Viewers.list(), function (v) {
        // « Moi » est le nom d'origine du premier profil : il ne remplace jamais un vrai prénom venu d'ailleurs
        if (v.id === 'main' && v.name === 'Moi') return;
        o[Sync.viewerKey(v)] = v.kids ? { name: v.name, color: v.color, kids: true } : { name: v.name, color: v.color };
      });
      return o;
    },
    applyViewers: function (remote) {
      var snap = U.store.get('syncSnap.viewers', null), local = Sync.localViewers(), l = Viewers.list(), changed = false, k;
      var byKey = {};
      U.each(l, function (v) { byKey[Sync.viewerKey(v)] = v; });
      for (k in remote) if (remote.hasOwnProperty(k)) {
        var r = remote[k][0];
        if (!r || !r.name) continue;
        var mine = k === 'main' ? byKey.main : byKey[k];
        if (k === 'main') {
          // prénom du premier profil changé ailleurs (et pas ici depuis la dernière fois)
          if (mine && mine.name !== r.name && (mine.name === 'Moi' || !snap || sameJson(local.main, snap.main))) { Viewers.rename('main', r.name); changed = true; }
        } else if (mine) {
          // profil enfant activé ou retiré sur un autre appareil
          if (!!mine.kids !== !!r.kids && (!snap || sameJson(local[k], snap[k]))) { Viewers.setKids(mine.id, !!r.kids); changed = true; }
        } else {
          var nv = Viewers.add(r.name);
          if (r.kids) Viewers.setKids(nv.id, true);
          if (r.color) { var ll = Viewers.list(); U.each(ll, function (x) { if (x.id === nv.id) x.color = r.color; }); Viewers.save(ll); }
          changed = true;
        }
      }
      // profil supprimé sur un autre appareil
      if (snap) for (k in snap) if (snap.hasOwnProperty(k) && k !== 'main' && !remote[k] && byKey[k] && sameJson(local[k], snap[k])) { Viewers.remove(byKey[k].id); changed = true; }
      var ns = {};
      for (k in remote) if (remote.hasOwnProperty(k)) ns[k] = remote[k][0];
      U.store.set('syncSnap.viewers', ns);
      return changed;
    },

    runOne: function (viewer, withViewers, cb) {
      var vid = viewer.id;
      var snapKey = scopedFor('syncSnap', vid);
      var snap = U.store.get(snapKey, {});
      var before = {}, changes = {};
      U.each(SYNC_MAPS, function (name) {
        var cur = Sync.readMap(name, vid), old = snap[name] || {}, ch = {}, id;
        before[name] = cur;
        for (id in cur) if (cur.hasOwnProperty(id) && !sameJson(cur[id], old[id])) ch[id] = cur[id];
        for (id in old) if (old.hasOwnProperty(id) && !cur.hasOwnProperty(id)) ch[id] = null;
        changes[name] = ch;
      });
      var body = { key: Sync.config().key, viewer: Sync.viewerKey(viewer), changes: changes };
      if (withViewers) {
        var vs = U.store.get('syncSnap.viewers', {}), lv = Sync.localViewers(), vch = {}, k;
        for (k in lv) if (lv.hasOwnProperty(k) && !sameJson(lv[k], vs[k])) vch[k] = lv[k];
        for (k in vs) if (vs.hasOwnProperty(k) && !lv.hasOwnProperty(k) && U.store.get('syncSnap.viewers', null)) vch[k] = null;
        body.viewers = vch;
      }
      Sync.post(body, function (err, res) {
        if (err || !res || !res.ok) return cb(new Error((err && err.message) || (res && res.error) || 'Pas de réponse'), false);
        // la playlist a changé pendant ce temps : on recommencera
        if (scopedFor('syncSnap', vid) !== snapKey) return cb(null, false);
        var changed = false, newSnap = {};
        U.each(SYNC_MAPS, function (name) {
          var data = (res.data && res.data[name]) || {}, now = Sync.readMap(name, vid), was = before[name];
          var values = {}, dates = {}, id;
          newSnap[name] = {};
          for (id in data) if (data.hasOwnProperty(id)) {
            values[id] = data[id][0]; dates[id] = data[id][1]; newSnap[name][id] = data[id][0];
          }
          // modifié ici pendant l'envoi : la version locale reste (elle partira la prochaine fois)
          for (id in now) if (now.hasOwnProperty(id) && !sameJson(now[id], was[id])) { values[id] = now[id]; dates[id] = Date.now(); }
          for (id in was) if (was.hasOwnProperty(id) && !now.hasOwnProperty(id)) delete values[id];
          var a = Object.keys(values).sort(), b = Object.keys(now).sort(), diff = a.length !== b.length;
          for (var i = 0; !diff && i < a.length; i++) if (a[i] !== b[i] || !sameJson(values[a[i]], now[a[i]])) diff = true;
          if (diff) { Sync.writeMap(name, values, dates, vid); changed = true; }
          else if (name === 'fav' && !sameJson(values, now)) Sync.writeMap(name, values, dates, vid);
        });
        U.store.set(snapKey, newSnap);
        if (withViewers && res.viewers && Sync.applyViewers(res.viewers)) changed = true;
        cb(null, changed);
      });
    },

    // Avant de rejoindre une maison : la liste de ses profils (sans rien envoyer). cb(err, {clé: {name, color}})
    peek: function (url, key, cb) {
      var saved = U.store.get('sync', null);
      U.store.set('sync', { url: url, key: key, at: 0 });
      Sync.post({ key: key, viewer: 'main', changes: {} }, function (err, res) {
        if (saved) U.store.set('sync', saved); else U.store.remove('sync');
        if (err || !res || !res.ok) return cb(err || new Error((res && res.error) || 'Pas de réponse'));
        var out = {}, k;
        for (k in (res.viewers || {})) if (res.viewers.hasOwnProperty(k) && res.viewers[k][0]) out[k] = res.viewers[k][0];
        cb(null, out);
      });
    },

    // Cet appareil appartient à quelqu'un d'autre que le premier profil de la maison (ex. le téléphone de Chloé) :
    // ce qui a été regardé ici part dans son profil à elle, pas dans celui du premier profil.
    VIEWER_KEYS: ['dismissed', 'fav', 'intros', 'knownEps', 'newEps', 'newEpsCheck', 'progress', 'ratings', 'recent', 'seriesDone', 'trackPrefs', 'watched'],
    adoptAs: function (vkey, info) {
      if (vkey === 'main') return;
      var target = null;
      U.each(Viewers.list(), function (v) { if (v.id !== 'main' && Sync.viewerKey(v) === vkey) target = v; });
      if (!target) {
        target = Viewers.add(info.name);
        if (info.color) { var l = Viewers.list(); U.each(l, function (x) { if (x.id === target.id) x.color = info.color; }); Viewers.save(l); }
      }
      var re = new RegExp('^canape\\.(' + Sync.VIEWER_KEYS.join('|') + ')\\.([^~]+)$'), moves = [];
      try {
        for (var i = 0; i < global.localStorage.length; i++) {
          var k = global.localStorage.key(i);
          if (k && re.test(k)) moves.push(k);
        }
        U.each(moves, function (k) {
          var dest = k + '~' + target.id;
          if (global.localStorage.getItem(dest) === null) global.localStorage.setItem(dest, global.localStorage.getItem(k));
          global.localStorage.removeItem(k);
        });
      } catch (e) { /* rien */ }
      Viewers.setActive(target.id);
      return target;
    },

    post: function (body, cb) {
      var url = Sync.siteUrl() + '/sync', text = JSON.stringify(body);
      U.json(url, { body: text, timeout: 25000 }, function (err, data, status) {
        // la TV : si elle n'arrive pas à joindre le site directement, son service s'en charge
        if (err && !status && Net.mode === 'http' && Net.service) {
          return U.json(Net.service + '/sync/relay?url=' + encodeURIComponent(url), { body: text, timeout: 30000 }, cb);
        }
        cb(err, data);
      });
    },

    // Synchronise maintenant, puis toutes les minutes tant que l'appli est à l'écran.
    // onChange : appelé quand des données arrivent d'un autre appareil.
    start: function (onChange) {
      Sync.onChange = onChange || Sync.onChange;
      clearInterval(Sync.timer);
      if (!Sync.enabled()) return;
      function tick() {
        if (global.document && global.document.hidden) return;
        Sync.run(function (err, changed) { if (changed && Sync.onChange) Sync.onChange(); });
      }
      tick();
      Sync.timer = setInterval(tick, global.SYNC_EVERY || 60000);
    },

    // TV : réglage envoyé par l'ordinateur (installation) et gardé par le service
    fromService: function (cb) {
      cb = cb || function () {};
      if (!Net.hasService || (Net.mode !== 'http' && Net.mode !== 'luna')) return cb(false);
      Net.api('/sync/config', {}, function (err, res) {
        var c = res && res.cfg, cur = Sync.config();
        if (err || !c || !c.key || !c.url || (cur && cur.at >= c.at)) return cb(false);
        U.store.set('sync', { url: c.url, key: c.key, at: c.at });
        Sync.forgetSnapshots();
        cb(true);
      });
    }
  };

  global.Net = Net;
  global.Sync = Sync;
  global.Featured = Featured;
  global.Profiles = Profiles;
  global.Settings = Settings;
  global.Library = Library;
  global.NewEpisodes = NewEpisodes;
  global.Backup = Backup;
  global.Viewers = Viewers;
  global.HomeFeed = HomeFeed;
  global.Epg = Epg;
  global.UserData = User;
})(window);
