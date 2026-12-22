/*
 * Canapé TV — « Passer l'intro » pour les animés, comme sur Crunchyroll.
 * Le fournisseur IPTV ne dit pas où sont les génériques : on retrouve l'animé dans le catalogue public MyAnimeList
 * (via l'API gratuite Jikan), puis on demande à AniSkip (base communautaire gratuite) le début et la fin de l'opening,
 * de l'ending et du récap de l'épisode. Résultats gardés en mémoire pour ne pas redemander.
 */
(function (global) {
  'use strict';
  var U = global.U;

  var ANILIST_QUERY = 'query($q:String){Page(perPage:25){media(search:$q,type:ANIME){idMal format episodes duration title{romaji english native} synonyms startDate{year month day} nextAiringEpisode{airingAt episode}}}}';
  var API = global.SKIP_API || {
    jikan: 'https://api.jikan.moe/v4/anime',
    aniskip: 'https://api.aniskip.com/v2/skip-times/'
  };
  var DAY = 24 * 3600 * 1000;

  // Seules ces séries sont concernées (pour ne jamais afficher un bouton faux sur une série classique).
  var ANIME = /anim|manga|japon|japan|otaku|crunchy|sh[oō]nen|seinen|isekai/i;

  function norm(s) {
    s = String(s || '').toLowerCase();
    var from = 'àâäáãåçéèêëíìîïñóòôöõúùûüýÿ', to = 'aaaaaaceeeeiiiinooooouuuuyy';
    var out = '';
    for (var i = 0; i < s.length; i++) { var p = from.indexOf(s.charAt(i)); out += p === -1 ? s.charAt(i) : to.charAt(p); }
    return out.replace(/[^a-z0-9]/g, '');
  }

  // Nom de série tel que le fournisseur l'écrit -> nom à chercher ("Assassination Classroom (VOSTFR) [FHD]" -> "Assassination Classroom")
  function cleanName(name) {
    return String(name || '')
      .replace(/\[[^\]]*\]|\([^)]*\)/g, ' ')
      .replace(/\b(vostfr|vf|vo|multi|fhd|uhd|hd|4k|1080p|720p|french|truefrench|sub|dub)\b/gi, ' ')
      .replace(/^\s*\|[^|]{1,8}\|\s*/, ' ')                 // "|FR| Nom"
      .replace(/^\s*[A-Z0-9]{2,6}\s*[-|:]\s*/, ' ')        // "FR - Nom", "VOSTFR: Nom"
      .replace(/\s*[-|:]?\s*\b(saison|season|s)\s*0*\d+\s*$/i, ' ')
      .replace(/\s*[-|:]\s*$/, ' ')
      .replace(/\s+/g, ' ').trim();
  }

  // "23 min per ep" -> 23 ; "1 hr 30 min" -> 90 ; inconnu -> 0
  function minutes(d) {
    var h = /(\d+)\s*hr/.exec(d || ''), m = /(\d+)\s*min/.exec(d || '');
    return (h ? +h[1] * 60 : 0) + (m ? +m[1] : 0);
  }

  function store(key, fallback) { return U.store.get('skip.' + key, fallback); }
  function save(key, value) { U.store.set('skip.' + key, value); }

  var Skip = {
    API: API,
    cleanName: cleanName,

    // Cet épisode vient-il d'un animé ?
    isAnime: function (item) {
      if (!item || item.kind !== 'episode') return false;
      var s = item.seriesRef && global.Library && global.Library.byId(item.seriesRef);
      var text = [item.group, item.seriesName, s && s.group, s && s.genre, s && s.name].join(' ');
      if (ANIME.test(text)) return true;
      // reconnu dans le catalogue des animés (même si la catégorie du fournisseur ne le dit pas)
      var known = store('is.' + norm(cleanName((s && s.name) || item.seriesName)), null);
      return !!(known && known.anime);
    },

    // Comme isAnime, mais en cherchant aussi le titre exact dans le catalogue des animés. cb(bool)
    probe: function (item, cb) {
      if (!item || item.kind !== 'episode') return cb(false);
      if (Skip.isAnime(item)) return cb(true);
      var s = item.seriesRef && global.Library && global.Library.byId(item.seriesRef);
      var name = (s && s.name) || item.seriesName, nq = norm(cleanName(name));
      var key = 'is.' + nq, hit = store(key, null);
      if (hit && Date.now() - hit.at < 30 * DAY) return cb(!!hit.anime);
      if (nq.length < 4) return cb(false);
      Skip.seasons(name, function (list, exact, failed) {
        // catalogue injoignable (ou trop sollicité) : on ne retient rien, on réessaiera
        if (!failed) save(key, { at: Date.now(), anime: !!exact });
        cb(!!exact);
      });
    },

    // Les saisons TV de l'animé dans MyAnimeList, dans l'ordre : [{id, episodes}] (ou [] si introuvable)
    seasons: function (name, cb) {
      var q = cleanName(name);
      var key = 'mal3.' + norm(q);
      var hit = store(key, null);
      if (hit && Date.now() - hit.at < (hit.next ? 1 : 30) * DAY) return cb(hit.list, !!hit.exact, false, hit.next || null);
      if (norm(q).length < 3) return cb([], false);
      Skip.catalog(q, function (entries) {
        if (!entries) return cb([], false, true);
        var nq = norm(q);
        var list = [], exact = false, hasTv = false;
        U.each(entries, function (a) {
          if (!a || !a.id || !/^(TV|ONA)$/i.test(a.type || '')) return;
          // épisodes très courts (mini-séries, bonus) : ce n'est pas la série elle-même
          if (a.minutes && a.minutes < 12) return;
          var match = false, isExact = false;
          U.each(a.names, function (n) {
            var nn = norm(n);
            if (nn.length >= 3 && (nn.indexOf(nq) === 0 || (nq.indexOf(nn) === 0 && nn.length >= nq.length - 3))) match = true;
            if (nn === nq) isExact = true;
          });
          if (!match) return;
          if (isExact) exact = true;
          if (/^TV$/i.test(a.type)) hasTv = true;
          list.push({ id: a.id, episodes: a.episodes || 0, from: a.from || '9999', tv: /^TV$/i.test(a.type), next: a.next });
        });
        // s'il existe des saisons TV, les à-côtés diffusés sur Internet (ONA) ne comptent pas comme saisons
        if (hasTv) list = list.filter(function (x) { return x.tv; });
        list.sort(function (x, y) { return x.from < y.from ? -1 : x.from > y.from ? 1 : 0; });
        // prochain épisode annoncé (saison en cours de diffusion)
        var next = null;
        U.each(list, function (x) { if (x.next && x.next.at > Date.now()) next = x.next; });
        list = list.map(function (x) { return { id: x.id, episodes: x.episodes }; });
        save(key, { at: Date.now(), list: list, exact: exact, next: next });
        cb(list, exact, false, next);
      });
    },

    // Recherche dans le catalogue des animés : AniList (par le service de la TV), sinon Jikan.
    // cb([{ id (MyAnimeList), type, minutes, names, from, episodes, next }]) ou cb(null) si injoignable.
    catalog: function (q, cb) {
      var Net = global.Net;
      function jikan() {
        Net.json(API.jikan + '?q=' + encodeURIComponent(q) + '&limit=25', function (err, d) {
          if (err || !d || !d.data) return cb(null);
          cb(d.data.map(function (a) {
            var names = [a.title, a.title_english, a.title_japanese].concat(a.title_synonyms || []);
            U.each(a.titles || [], function (t) { names.push(t && t.title); });
            return { id: a.mal_id, type: a.type || '', minutes: minutes(a.duration), names: names, episodes: +a.episodes || 0,
              from: (a.aired && a.aired.from) || (a.year ? a.year + '-01-01' : '9999'), next: null };
          }));
        });
      }
      if (!Net.hasService) return jikan();
      Net.api('/anilist', { query: ANILIST_QUERY, vars: JSON.stringify({ q: q }) }, function (err, d) {
        var media = d && d.data && d.data.Page && d.data.Page.media;
        if (err || !media) return jikan();
        cb(media.map(function (m) {
          var t = m.title || {}, sd = m.startDate || {};
          return {
            id: m.idMal, type: m.format === 'TV' ? 'TV' : m.format === 'ONA' ? 'ONA' : (m.format || ''),
            minutes: +m.duration || 0, names: [t.romaji, t.english, t.native].concat(m.synonyms || []),
            episodes: +m.episodes || 0,
            from: sd.year ? sd.year + '-' + U.pad(sd.month || 1) + '-' + U.pad(sd.day || 1) : '9999',
            next: m.nextAiringEpisode ? { at: m.nextAiringEpisode.airingAt * 1000, ep: m.nextAiringEpisode.episode } : null
          };
        }));
      });
    },

    // Prochain épisode déjà connu (sans rien demander) : null | {at, ep}
    cachedNext: function (seriesName) {
      var hit = store('mal3.' + norm(cleanName(seriesName)), null);
      return hit && hit.next && hit.next.at > Date.now() ? hit.next : null;
    },

    // « samedi 28/11 à 17:30 », « demain à 17:30 », « aujourd'hui à 17:30 »
    whenText: function (at) {
      var d = new Date(at), now = new Date();
      var day0 = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
      var diff = Math.floor((new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime() - day0) / 86400000);
      var hh = U.hhmm(at);
      if (diff <= 0) return 'aujourd\'hui à ' + hh;
      if (diff === 1) return 'demain à ' + hh;
      var days = ['dimanche', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi'];
      return days[d.getDay()] + ' ' + U.pad(d.getDate()) + '/' + U.pad(d.getMonth() + 1) + ' à ' + hh;
    },

    // Prochain épisode annoncé d'un animé en cours de diffusion : cb(null | {at, ep})
    nextEpisode: function (seriesName, cb) {
      Skip.seasons(seriesName, function (list, exact, failed, next) { cb(next || null); });
    },

    // Passages à sauter de cet épisode : [{type: 'op' | 'ed' | 'recap', start, end}]
    lookup: function (item, duration, cb) {
      Skip.probe(item, function (anime) {
        if (!anime) return cb([]);
        Skip.lookupAnime(item, duration, cb);
      });
    },

    lookupAnime: function (item, duration, cb) {
      var key = 'ep2.' + item.id;
      var hit = store(key, null);
      // rien trouvé : on redemande le lendemain (la base s'enrichit) ; trouvé : gardé 2 semaines
      if (hit && Date.now() - hit.at < (hit.segs.length ? 14 : 1) * DAY) return cb(hit.segs);
      var s = item.seriesRef && global.Library && global.Library.byId(item.seriesRef);
      Skip.seasons((s && s.name) || item.seriesName, function (list) {
        if (!list.length) return cb([]);
        // saison n -> n-ième saison TV ; numéro d'épisode « absolu » -> on avance de saison en saison
        var idx = Math.max(0, (+item.season || 1) - 1), ep = +item.episode || 1;
        if (idx >= list.length) return cb([]);
        while (list[idx] && list[idx].episodes && ep > list[idx].episodes && list[idx + 1]) { ep -= list[idx].episodes; idx++; }
        var mal = list[idx];
        if (!mal) return cb([]);
        var url = API.aniskip + mal.id + '/' + ep + '?types[]=op&types[]=ed&types[]=recap&types[]=mixed-op&types[]=mixed-ed&episodeLength=' + Math.round(duration || 0);
        global.Net.json(url, function (err, d) {
          var segs = [];
          if (!err && d && d.found && d.results) {
            U.each(d.results, function (r) {
              var t = String(r.skipType || '').replace('mixed-', '');
              if (!r.interval || (t !== 'op' && t !== 'ed' && t !== 'recap')) return;
              // durée trop différente de notre vidéo : ce n'est sans doute pas le même montage, on ne propose rien
              if (duration && r.episodeLength && Math.abs(r.episodeLength - duration) > 90) return;
              segs.push({ type: t, start: +r.interval.startTime, end: +r.interval.endTime });
            });
          }
          if (!err) save(key, { at: Date.now(), segs: segs });
          cb(segs);
        });
      });
    }
  };

  global.Skip = Skip;
})(window);
