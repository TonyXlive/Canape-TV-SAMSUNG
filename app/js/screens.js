/* Canapé TV (LG webOS) — écrans : accueil et rubriques, fiche film, fiche série, recherche, réglages, ajout de playlist. */
(function (global) {
  'use strict';
  var U = global.U, App = global.App, Library = global.Library, UserData = global.UserData;

  var ALL_TABS = [
    { id: 'home', label: 'Accueil' },
    { id: 'live', label: 'TV en direct' },
    { id: 'guide', label: 'Guide TV' },
    { id: 'movies', label: 'Films' },
    { id: 'series', label: 'Séries' },
    { id: 'mylist', label: 'Ma liste' },
    { id: 'search', label: 'Recherche' },
    { id: 'settings', label: 'Réglages' },
    { id: 'ask', label: 'Demande à Canapé' }
  ];
  var TABS = ALL_TABS;
  // profil enfant : pas de guide ni de réglages, mais « Changer de profil » (protégé par le code PIN) ;
  // appli Android : un onglet « Téléchargements »
  function computeTabs() {
    var touch = !!(global.Platform && global.Platform.isTouch), kids = Library.kidsMode();
    var out = [];
    U.each(ALL_TABS, function (t) {
      if (t.id === 'guide' && (touch || kids)) return;
      if (t.id === 'settings' && kids) { out.push({ id: 'who', label: 'Changer de profil' }); return; }
      if (t.id === 'search' && global.Downloads && global.Downloads.available()) out.push({ id: 'downloads', label: 'Téléchargements' });
      out.push(t);
    });
    TABS = out;
    return out;
  }

  // « Choisis pour toi » : la sélection du jour de l'IA (préparée en arrière-plan, puis l'accueil se met à jour)
  var ASK_TILE_LOGO = 'data:image/svg+xml;utf8,<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 300"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="%23f5b041"/><stop offset="1" stop-color="%23e5484d"/></linearGradient></defs><rect width="200" height="300" fill="%231a1d26"/><path fill="url(%23g)" d="M100 70l13 38 38 13-38 13-13 38-13-38-38-13 38-13zM150 175l6 17 17 6-17 6-6 17-6-17-17-6 17-6z"/><text x="100" y="250" font-family="sans-serif" font-size="22" font-weight="700" fill="%23f2efe9" text-anchor="middle">Demande à</text><text x="100" y="276" font-family="sans-serif" font-size="22" font-weight="700" fill="%23f2efe9" text-anchor="middle">Canapé</text></svg>';
  function aiRow(browse) {
    var askTile = { id: 'ai-ask', kind: 'action', askAi: true, name: 'Demande à Canapé', logo: ASK_TILE_LOGO, plot: 'Dis ce que tu as envie de regarder : l\'IA cherche dans ta playlist.' };
    if (!global.Ai) return { title: '', items: [] };
    var c = global.Ai.cached(), items = [];
    if (c) {
      U.each(c.list, function (e) {
        var x = U.extend({}, e.item);
        x.realItem = e.item;
        if (e.why) x.plot = '✨ ' + e.why;
        items.push(x);
      });
    } else if (!browse.aiAsked) {
      browse.aiAsked = true;
      global.Ai.daily(function (err, res) {
        if (err) { browse.aiAsked = false; return; }
        if (!res || !res.list.length) return;
        // sans IA (quota, pas de site) : la sélection reste affichée jusqu'à la prochaine ouverture
        if (!res.ai) browse.aiFallback = res;
        var top = App.top();
        if (top === browse && TABS[browse.tab] && TABS[browse.tab].id === 'home' && browse.refresh) browse.refresh();
      });
    }
    if (!c && browse.aiFallback) U.each(browse.aiFallback.list, function (e) { var x = U.extend({}, e.item); x.realItem = e.item; items.push(x); });
    items.push(askTile);
    return { title: 'Choisis pour toi', items: items, type: 'poster' };
  }

  // Ouvre ce qu'il faut selon le type d'élément.
  function openItem(item, context) {
    if (!item) return;
    // téléchargement d'un épisode dont la série n'est plus dans la playlist : lecture directe
    if (item.dl && !item.realItem) return global.Player.play(item, null, 0);
    if (item.askAi) return global.AskScreen ? App.push(new global.AskScreen()) : null;
    if (item.realItem) item = item.realItem;
    // saga : tous ses films, dans l'ordre de sortie
    if (item.kind === 'saga') return App.push(new global.GridScreen({ title: item.name, items: item.items, type: 'poster' }));
    if (item.kind === 'live') return global.Player.play(item, context || null);
    if (item.kind === 'movie') return App.push(new Detail(item));
    if (item.kind === 'series') return App.push(new SeriesScreen(item));
    if (item.kind === 'episode') {
      var s = item.seriesRef && Library.byId(item.seriesRef);
      if (s) return App.push(new SeriesScreen(s, item));
      return global.Player.play(item, null);
    }
  }

  function toggleFav(item, after) {
    if (!item || item.kind === 'episode') return;
    var on = UserData.toggleFavorite(item);
    global.toast(on ? 'Ajouté à Ma liste' : 'Retiré de Ma liste');
    if (after) after();
  }

  function askExit() {
    global.Dialog.show({
      title: 'Quitter Canapé TV ?', buttons: [
        { label: 'Rester' },
        { label: 'Quitter', action: function () { App.exit(); } }
      ]
    });
  }

  var NAV_ICONS = {
    ask: '<path d="M10 2.5l1.9 5.6L17.5 10l-5.6 1.9L10 17.5l-1.9-5.6L2.5 10l5.6-1.9zM18.5 13l.9 2.6 2.6.9-2.6.9-.9 2.6-.9-2.6-2.6-.9 2.6-.9z"/>',
    search: '<path d="M15.5 14h-.79l-.28-.27A6.47 6.47 0 0 0 16 9.5 6.5 6.5 0 1 0 9.5 16c1.61 0 3.09-.59 4.23-1.57l.27.28v.79l5 4.99L20.49 19l-4.99-5zm-6 0C7.01 14 5 11.99 5 9.5S7.01 5 9.5 5 14 7.01 14 9.5 11.99 14 9.5 14z"/>',
    settings: '<path d="M19.14 12.94c.04-.3.06-.61.06-.94 0-.32-.02-.64-.07-.94l2.03-1.58c.18-.14.23-.41.12-.61l-1.92-3.32c-.12-.22-.37-.29-.59-.22l-2.39.96c-.5-.38-1.03-.7-1.62-.94l-.36-2.54c-.04-.24-.24-.41-.48-.41h-3.84c-.24 0-.43.17-.47.41l-.36 2.54c-.59.24-1.13.57-1.62.94l-2.39-.96c-.22-.08-.47 0-.59.22L2.74 8.87c-.12.21-.08.47.12.61l2.03 1.58c-.05.3-.09.63-.09.94s.02.64.07.94l-2.03 1.58c-.18.14-.23.41-.12.61l1.92 3.32c.12.22.37.29.59.22l2.39-.96c.5.38 1.03.7 1.62.94l.36 2.54c.05.24.24.41.48.41h3.84c.24 0 .44-.17.47-.41l.36-2.54c.59-.24 1.13-.56 1.62-.94l2.39.96c.22.08.47 0 .59-.22l1.92-3.32c.12-.22.07-.47-.12-.61l-2.01-1.58zM12 15.6c-1.98 0-3.6-1.62-3.6-3.6s1.62-3.6 3.6-3.6 3.6 1.62 3.6 3.6-1.62 3.6-3.6 3.6z"/>',
    who: '<path d="M12 12a4.5 4.5 0 1 0 0-9 4.5 4.5 0 0 0 0 9zm0 2c-3 0-9 1.5-9 4.5V21h18v-2.5c0-3-6-4.5-9-4.5z"/>'
  };

  // infos en petites pastilles (année, durée, genre, note…)
  function badges(el, parts) {
    U.clear(el);
    U.each(parts, function (p) {
      if (!p) return;
      if (typeof p !== 'object') p = { t: String(p) };
      el.appendChild(U.el('span', 'badge' + (p.c ? ' ' + p.c : ''), p.t));
    });
  }
  function rate(r) { return r ? { t: '★ ' + (Math.round(r * 10) / 10).toString().replace('.', ','), c: 'badge-rate' } : null; }

  function stars(r) {
    if (!r) return '';
    var n = Math.round(r);
    var out = '';
    for (var i = 0; i < 5; i++) out += i < n ? '★' : '☆';
    return out;
  }

  // « Reprendre la lecture » : une seule tuile par série, toujours la plus récente —
  // l'épisode commencé, ou l'épisode suivant quand le précédent a été vu jusqu'au bout —, plus les films commencés.
  function resumeItems() {
    var prog = UserData.progress(), out = [], k;
    U.each(UserData.seriesInProgress(), function (sp) {
      var s = Library.byId(sp.ref);
      if (sp.mode === 'resume') {
        var best = null;
        for (k in prog) if (prog.hasOwnProperty(k) && prog[k].item && prog[k].item.seriesRef === sp.ref && prog[k].at === sp.at) best = prog[k];
        if (best) {
          var x = U.extend({}, best.item);
          x.progress = best.dur ? best.pos / best.dur : 0.02;
          x.resumeAt = sp.at;
          out.push(x);
          return;
        }
      }
      if (!s) return;
      var y = U.extend({}, s);
      y.realItem = s;
      y.resumeLabel = 'Épisode suivant · après S' + U.pad(+sp.season || 1) + 'E' + U.pad(+sp.episode || 1);
      y.resumeAt = sp.at;
      out.push(y);
    });
    U.each(UserData.continueWatching(), function (it) {
      if (it.kind === 'episode') return;
      it.resumeAt = (prog[it.id] || {}).at || 0;
      out.push(it);
    });
    out.sort(function (a, b) { return b.resumeAt - a.resumeAt; });
    return out;
  }

  // Choisir un autre profil de la maison, puis revenir à l'accueil
  // profil enfant : pour en sortir, le code PIN (s'il y en a un)
  function kidsExit() {
    var pin = global.Settings.get().pin;
    function open() {
      var w = new global.WhoScreen(false, function () { global.Main.openHome(); });
      w.pinOk = true;
      App.push(w);
    }
    if (!pin) return open();
    global.PinDialog.ask('Code PIN pour quitter le profil enfant', function (code) {
      if (code === null || code === undefined) return;
      if (code === pin) open();
      else global.toast('Code incorrect');
    });
  }

  function switchViewer() {
    App.push(new global.WhoScreen(false, function () { global.Main.openHome(); }));
  }

  // =============================================================== écran principal

  function Browse() {
    var self = this;
    computeTabs();
    this.el = U.el('div', 'screen browse');
    this.tab = 0;
    this.zone = 'rows';

    // menu du haut
    var nav = U.el('div', 'nav');
    nav.appendChild(U.el('div', 'brand', 'canapé'));
    var tabs = U.el('div', 'nav-tabs');
    this.tabEls = TABS.map(function (t, i) {
      var e = U.el('div', 'nav-tab', t.label);
      if (NAV_ICONS[t.id]) {
        // recherche, réglages… : une icône ronde (le nom reste lu par les tests et les lecteurs d'écran)
        e.textContent = '';
        var ic = U.el('span', 'nav-ico');
        ic.innerHTML = '<svg viewBox="0 0 24 24">' + NAV_ICONS[t.id] + '</svg>';
        e.appendChild(ic);
        e.appendChild(U.el('span', 'nav-label', t.label));
        e.setAttribute('data-tab', t.id);
      }
      U.pointer(e, function () {
        if (self.zone === 'nav' && self.navIndex() === i) return;
        self.zone = 'nav';
        self.navI = i;
        self.paintNav();
      });
      tabs.appendChild(e);
      return e;
    });
    nav.appendChild(tabs);
    this.clock = U.el('div', 'clock');
    nav.appendChild(this.clock);
    // profil en cours (s'il y en a plusieurs) : clic pour changer
    if (global.Viewers.list().length > 1) {
      var me = global.ViewerAvatar(global.Viewers.active(), false);
      me.className += ' nav-avatar';
      U.pointer(me, null, function () { global.Screens.switchViewer(); });
      nav.appendChild(me);
    }
    this.el.appendChild(nav);

    // grande bannière
    this.hero = U.el('div', 'hero');
    this.heroBg = U.el('div', 'hero-bg');
    this.heroLogo = U.el('div', 'hero-logo');
    var heroText = U.el('div', 'hero-text');
    this.heroKicker = U.el('div', 'hero-kicker');
    this.heroTitle = U.el('div', 'hero-title');
    this.heroMeta = U.el('div', 'hero-meta');
    this.heroDesc = U.el('div', 'hero-desc');
    this.heroNext = U.el('div', 'hero-next');
    heroText.appendChild(this.heroKicker);
    heroText.appendChild(this.heroTitle);
    heroText.appendChild(this.heroMeta);
    heroText.appendChild(this.heroDesc);
    heroText.appendChild(this.heroNext);
    this.heroCta = U.el('div', 'hero-cta');
    heroText.appendChild(this.heroCta);
    this.heroAmb = U.el('div', 'hero-amb');
    this.hero.appendChild(this.heroAmb);
    this.hero.appendChild(this.heroBg);
    this.heroShade = U.el('div', 'hero-shade');
    this.hero.appendChild(this.heroShade);
    this.hero.appendChild(this.heroLogo);
    this.hero.appendChild(heroText);
    this.el.appendChild(this.hero);

    this.rowsBox = U.el('div', 'rows');
    this.el.appendChild(this.rowsBox);
    this.empty = U.el('div', 'empty');
    this.el.appendChild(this.empty);
    this.hint = U.el('div', 'hint', '');
    this.el.appendChild(this.hint);

    this.rows = new global.Rows(this.rowsBox, {
      onFocus: (function () {
        var hero = U.debounce(function (item) { self.showHero(item); }, 180);
        return function (item) { self.paintHint(); hero(item); };
      })(),
      onTitle: function (row) { self.openGrid(row); },
      onSelect: function (item, row) { openItem(item, row); },
      onEpg: function () { self.showHero(self.rows.current(), true); },
      onPoint: function () {
        if (self.zone === 'rows') return;
        self.zone = 'rows';
        self.navI = undefined;
        self.paintNav();
      }
    });

    this.tick();
    this.clockTimer = setInterval(function () { self.tick(); }, 20000);
    global.Epg.onReady = function () { self.rows.epgMap = {}; self.rows.scheduleEpg(); };
  }

  Browse.prototype.tick = function () { this.clock.textContent = U.hhmm(Date.now()); };

  Browse.prototype.onShow = function (first) {
    if (!first && this.heroItem && global.Preview) global.Preview.start(this, this.hero, this.heroShade, this.heroItem, 'hero-video');
    if (first) this.showTab(0, true);
    else this.refresh();
    if (!first && global.HomeFeed) global.HomeFeed.push();
  };

  Browse.prototype.destroy = function () {
    clearInterval(this.clockTimer);
    this.rows.destroy();
  };

  // Après retour d'un autre écran : favoris, reprise et récents ont pu changer.
  Browse.prototype.refresh = function () {
    var id = TABS[this.tab].id;
    if (id === 'search' || id === 'ask' || id === 'settings' || id === 'guide') return;
    this.rows.setRows(this.buildRows(id), true);
    this.afterRows();
  };

  Browse.prototype.showTab = function (i, focusRows) {
    var id = TABS[i].id;
    if (id === 'search') { App.push(new SearchScreen()); return; }
    if (id === 'ask') { if (global.AskScreen) App.push(new global.AskScreen()); else global.toast('Un instant…'); return; }
    if (id === 'who') { kidsExit(); return; }
    if (id === 'settings') { App.push(new SettingsScreen()); return; }
    if (id === 'guide') { App.push(new global.GuideScreen()); return; }
    this.tab = i;
    this.rows.setRows(this.buildRows(id), false);
    this.afterRows();
    if (focusRows && !this.rows.empty()) this.zone = 'rows';
    else this.zone = 'nav';
    this.paintNav();
  };

  Browse.prototype.afterRows = function () {
    var id = TABS[this.tab].id;
    var isEmpty = this.rows.empty();
    this.empty.style.display = isEmpty ? 'block' : 'none';
    this.empty.textContent = isEmpty ? ({
      downloads: 'Aucun téléchargement. Sur la fiche d\'un film ou d\'une série, choisis « Télécharger » pour regarder sans internet.',
      mylist: 'Ta liste est vide. Sur une chaîne, un film ou une série, appuie sur le bouton ROUGE pour l\'ajouter.',
      live: 'Aucune chaîne dans cette playlist.',
      movies: 'Aucun film dans cette playlist.',
      series: 'Aucune série dans cette playlist.'
    }[id] || 'Rien à afficher pour le moment.') : '';
    this.hero.style.visibility = isEmpty ? 'hidden' : 'visible';
    if (isEmpty) this.zone = 'nav';
    this.showHero(this.rows.current());
    this.paintNav();
  };

  Browse.prototype.buildRows = function (id) {
    var d = Library.data || { liveGroups: [], movieGroups: [], seriesGroups: [], live: [] };
    var rows = [];
    var hideAdult = global.Settings.get().hideAdult;
    function visible(list) { return list.filter(function (x) { return x.kind === 'action' || !Library.blocked(x.group, hideAdult); }); }
    function liveFresh(list) {
      // reprend la version à jour de la chaîne (adresse, logo)
      return list.map(function (x) { return Library.byId(x.id) || x; });
    }
    var cont = visible(resumeItems());
    var recents = visible(liveFresh(UserData.recents()));
    var favs = visible(liveFresh(UserData.favorites()));
    var groups;
    // Séries suivies qui ont de nouveaux épisodes, la plus récente d'abord
    var fresh = [], ne = UserData.newEpisodes();
    U.each(Object.keys(ne).sort(function (a, b) { return ne[b].at - ne[a].at; }), function (ref) {
      var s = Library.byId(ref);
      if (!s || Library.blocked(s.group, hideAdult)) return;
      var x = U.extend({}, s);
      x.resumeLabel = ne[ref].n > 1 ? '+' + ne[ref].n + ' nouveaux épisodes' : '+1 nouvel épisode';
      x.realItem = s;
      fresh.push(x);
    });

    // en vedette : les plus regardés en ce moment, parmi ce que propose la playlist (les 10 premiers en grands chiffres)
    function featured(kind) {
      return global.Featured ? visible(global.Featured.pick(kind, 30)).map(function (x, i) {
        if (i < 10) x.topRank = i + 1;
        else x.resumeLabel = 'N° ' + (i + 1) + ' en ce moment';
        return x;
      }) : [];
    }
    function reco(kind, n) { return global.Reco ? global.Reco.rows(kind, n) : []; }
    var sagas = global.Sagas ? visible(global.Sagas.list()) : [];

    if (id === 'home') {
      rows.push({ title: 'Reprendre la lecture', items: cont, type: 'wide' });
      rows.push({ title: 'Nouveaux épisodes', items: fresh, type: 'poster' });
      rows.push(aiRow(this));
      rows.push({ title: 'Séries en vedette', items: featured('series'), type: 'poster' });
      rows.push({ title: 'Films en vedette', items: featured('movie'), type: 'poster' });
      U.each(reco(null, 2), function (r) { rows.push(r); });
      rows.push({ title: 'Sagas', items: sagas.slice(0, 30), type: 'poster' });
      rows.push({ title: 'Chaînes regardées récemment', items: recents.filter(function (x) { return x.kind === 'live'; }), type: 'live' });
      rows.push({ title: 'Ma liste', items: favs.filter(function (x) { return x.kind !== 'live'; }), type: 'poster' });
      rows.push({ title: 'Mes chaînes', items: favs.filter(function (x) { return x.kind === 'live'; }), type: 'live' });
      rows.push({ title: 'Films récemment ajoutés', items: d.latestMovies || [], type: 'poster' });
      rows.push({ title: 'Séries récemment mises à jour', items: d.latestSeries || [], type: 'poster' });
      groups = (d.liveGroups || []).slice(0, 4).concat((d.movieGroups || []).slice(0, 3)).concat((d.seriesGroups || []).slice(0, 3));
      U.each(groups, function (g) { rows.push({ title: Library.niceGroup(g.name), items: g.items, group: g.name, gkind: g.kind }); });
    } else if (id === 'live') {
      rows.push({ title: 'Récemment regardées', items: recents.filter(function (x) { return x.kind === 'live'; }), type: 'live' });
      rows.push({ title: 'Mes chaînes', items: favs.filter(function (x) { return x.kind === 'live'; }), type: 'live' });
      U.each(d.liveGroups || [], function (g) { rows.push({ title: Library.niceGroup(g.name), items: g.items, type: 'live', group: g.name, gkind: 'live' }); });
    } else if (id === 'movies') {
      rows.push({ title: 'Reprendre', items: cont.filter(function (x) { return x.kind === 'movie'; }), type: 'wide' });
      rows.push({ title: 'En vedette', items: featured('movie'), type: 'poster' });
      U.each(reco('movie', 3), function (r) { rows.push(r); });
      rows.push({ title: 'Sagas', items: sagas, type: 'poster' });
      rows.push({ title: 'Récemment ajoutés', items: d.latestMovies || [], type: 'poster' });
      U.each(d.movieGroups || [], function (g) { rows.push({ title: Library.niceGroup(g.name), items: g.items, type: 'poster', group: g.name, gkind: 'movie' }); });
    } else if (id === 'series') {
      // « À reprendre » : les séries commencées et pas terminées, comme sur les plateformes de streaming
      var started = [];
      U.each(UserData.seriesInProgress(), function (sp) {
        var s = Library.byId(sp.ref);
        if (!s || Library.blocked(s.group, hideAdult)) return;
        var code = 'S' + U.pad(sp.season || 1) + 'E' + U.pad(sp.episode || 1);
        var x = U.extend({}, s);
        x.resumeLabel = sp.mode === 'resume' ? '▶ ' + code + ' · ' + U.duration(sp.pos) : 'Après ' + code;
        x.realItem = s;
        started.push(x);
      });
      rows.push({ title: 'Nouveaux épisodes', items: fresh, type: 'poster' });
      rows.push({ title: 'À reprendre', items: started, type: 'poster' });
      rows.push({ title: 'En vedette', items: featured('series'), type: 'poster' });
      U.each(reco('series', 3), function (r) { rows.push(r); });
      // animés suivis en cours de diffusion : date du prochain épisode
      var airing = [];
      if (global.Skip) U.each(UserData.followedSeries(), function (ref) {
        var s = Library.byId(ref), nx = s && global.Skip.cachedNext(s.name);
        if (!nx) return;
        var x = U.extend({}, s);
        x.realItem = s;
        x.resumeLabel = 'Ép. ' + nx.ep + ' · ' + global.Skip.whenText(nx.at);
        x.nextAt = nx.at;
        airing.push(x);
      });
      airing.sort(function (a, b) { return a.nextAt - b.nextAt; });
      rows.push({ title: 'Prochains épisodes (animés)', items: airing, type: 'poster' });
      rows.push({ title: 'Récemment mises à jour', items: d.latestSeries || [], type: 'poster' });
      U.each(d.seriesGroups || [], function (g) { rows.push({ title: Library.niceGroup(g.name), items: g.items, type: 'poster', group: g.name, gkind: 'series' }); });
    } else if (id === 'mylist') {
      rows.push({ title: 'Reprendre la lecture', items: cont, type: 'wide' });
      rows.push({ title: 'Mes chaînes', items: favs.filter(function (x) { return x.kind === 'live'; }), type: 'live' });
      rows.push({ title: 'Mes films', items: favs.filter(function (x) { return x.kind === 'movie'; }), type: 'poster' });
      rows.push({ title: 'Mes séries', items: favs.filter(function (x) { return x.kind === 'series'; }), type: 'poster' });
    } else if (id === 'downloads' && global.Downloads) {
      var dls = global.Downloads.items();
      rows.push({ title: 'Prêts à regarder sans internet', items: dls.filter(function (x) { return x.dl.status === 'done'; }), type: 'poster' });
      rows.push({ title: 'En cours de téléchargement', items: dls.filter(function (x) { return x.dl.status !== 'done'; }), type: 'poster' });
    }
    // profil enfant ou catégories adultes masquées : on filtre aussi les listes préparées d'avance
    if (Library.kidsMode() || hideAdult) U.each(rows, function (r) { if (r.items) r.items = visible(r.items); });
    return rows;
  };

  Browse.prototype.paintNav = function () {
    for (var i = 0; i < this.tabEls.length; i++) {
      var cls = 'nav-tab' + (NAV_ICONS[TABS[i].id] ? ' nav-tab-ico tab-' + TABS[i].id : '');
      if (i === this.tab) cls += ' active';
      if (this.zone === 'nav' && i === this.navIndex()) cls += ' focus';
      this.tabEls[i].className = cls;
    }
    this.rows.setBlurred(this.zone === 'nav');
    this.el.className = 'screen browse' + (this.zone === 'nav' ? ' in-nav' : '');
    this.paintHint();
  };

  var RESUME_ROWS = { 'Reprendre la lecture': 1, 'À reprendre': 1, 'Nouveaux épisodes': 1 };

  Browse.prototype.paintHint = function () {
    var row = this.zone === 'rows' ? this.rows.currentRow() : null, h = '';
    if (row) {
      h = '<span class="k k-red"></span> Ma liste';
      if (RESUME_ROWS[row.title]) h += ' &nbsp; <span class="k k-yellow"></span> Retirer';
      else if (row.group) h += ' &nbsp; <span class="k k-yellow"></span> Masquer la catégorie';
      if (row.items.length > 6) h += ' &nbsp; <span class="k k-blue"></span> Tout voir';
      h += ' &nbsp; <span class="k">OK</span> Ouvrir';
    }
    if (this.hint.innerHTML !== h) this.hint.innerHTML = h;
  };

  // BLEU (ou clic sur le titre de la rangée) : toute la rangée en grille, avec tri A → Z
  Browse.prototype.openGrid = function (row) {
    if (!row || !row.items.length) return;
    App.push(new global.GridScreen(row));
  };

  // JAUNE sur « Reprendre la lecture », « À reprendre », « Nouveaux épisodes » : retirer de la rangée
  Browse.prototype.removeFromRow = function (row, item) {
    var self = this, it = item.realItem || item;
    var isNew = row.title === 'Nouveaux épisodes';
    var key = it.kind === 'episode' ? (it.seriesRef || it.seriesName) : it.id;
    var name = it.kind === 'episode' ? (it.seriesName || it.name) : it.name;
    global.Dialog.show({
      title: 'Retirer « ' + name + ' » de « ' + row.title + ' » ?',
      text: isNew ? 'Les nouveaux épisodes restent dans la fiche de la série.' : 'Ta progression est gardée : la série ou le film revient ici dès que tu le regardes à nouveau.',
      buttons: [
        { label: 'Annuler' },
        { label: 'Retirer', action: function () {
          if (isNew) UserData.clearNewEpisodes(key);
          else UserData.dismissResume(key);
          global.toast('Retiré de « ' + row.title + ' »');
          self.refresh();
        } }
      ],
      defaultIndex: 1
    });
  };

  Browse.prototype.navIndex = function () { return this.navI === undefined ? this.tab : this.navI; };

  Browse.prototype.showHero = function (item, epgOnly) {
    if (!item) return;
    var same = this.heroItem === item;
    if (epgOnly && !same) return;
    this.heroItem = item;
    var self = this;
    var kind = { live: 'En direct', movie: 'Film', series: 'Série', episode: 'Épisode' }[item.kind] || '';
    this.heroKicker.textContent = kind + (item.group ? '  ·  ' + Library.niceGroup(item.group) : '');
    this.heroTitle.textContent = item.kind === 'episode' ? (item.seriesName || item.name) : item.name;
    this.heroTitle.className = 'hero-title' + (this.heroTitle.textContent.length > 26 ? ' long' : '');
    if (global.Preview) global.Preview.start(this, this.hero, this.heroShade, item, 'hero-video');
    var meta = [];
    if (item.kind === 'live' && item.num) meta.push('Chaîne ' + item.num);
    if (item.year) meta.push(item.year);
    if (item.rating) meta.push(rate(item.rating));
    if (item.kind === 'episode') meta.push('Saison ' + (item.season || 1) + ' · Épisode ' + (item.episode || 1));
    if (item.progress) meta.push({ t: 'Vu à ' + Math.round(item.progress * 100) + ' %', c: 'badge-accent' });
    if (UserData.isFavorite(item.id)) meta.push({ t: '♥ Dans ma liste', c: 'badge-fav' });
    badges(this.heroMeta, meta);
    U.clear(this.heroCta);
    if (item.kind !== 'action' && !(global.Platform && global.Platform.isTouch)) {
      var go = item.kind === 'live' ? '▶  Regarder' : item.progress ? '▶  Reprendre' : item.askAi ? '✦  Demander' : 'ⓘ  Voir la fiche';
      var c1 = U.el('span', 'cta cta-main');
      c1.appendChild(U.el('span', 'k', 'OK'));
      c1.appendChild(document.createTextNode(go));
      this.heroCta.appendChild(c1);
      var c2 = U.el('span', 'cta');
      c2.appendChild(U.el('span', 'k k-red', ''));
      c2.appendChild(document.createTextNode(UserData.isFavorite(item.id) ? 'Retirer de ma liste' : 'Ma liste'));
      this.heroCta.appendChild(c2);
    }
    this.heroDesc.textContent = item.plot || '';
    this.heroNext.textContent = '';

    if (!same) {
      var art = item.backdrop || item.logo;
      U.bgImage(this.heroBg, art);
      U.bgImage(this.heroAmb, art);
      this.heroBg.className = 'hero-bg ' + (item.kind === 'live' ? 'is-logo' : 'is-poster') + (item.backdrop ? ' is-backdrop' : '');
      this.heroAmb.className = 'hero-amb ' + (item.kind === 'live' ? 'is-logo' : 'is-poster');
      this.hero.className = 'hero hero-' + (item.kind === 'live' ? 'live' : item.backdrop ? 'backdrop' : 'poster');
      U.clear(this.heroLogo);
      if (item.kind === 'live' || !item.backdrop) {
        this.heroLogo.appendChild(U.img(item.logo, 'hero-logo-img ' + (item.kind === 'live' ? 'logo' : 'poster'), item.name));
      }
    }

    if (item.kind === 'live') {
      var map = this.rows.epgMap || {};
      var list = map[item.epgKey];
      var now = Date.now();
      if (list && list.length) {
        var cur = list[0].s <= now ? list[0] : null;
        var next = cur ? list[1] : list[0];
        if (cur) {
          this.heroDesc.textContent = '';
          this.heroDesc.appendChild(U.el('span', 'live-dot', ''));
          this.heroDesc.appendChild(document.createTextNode(U.hhmm(cur.s) + ' – ' + U.hhmm(cur.e) + '   ' + cur.t));
          if (cur.d) this.heroDesc.appendChild(U.el('div', 'hero-desc-small', cur.d));
        }
        if (next) this.heroNext.textContent = 'Ensuite à ' + U.hhmm(next.s) + ' : ' + next.t;
      } else if (!epgOnly) {
        this.heroDesc.textContent = 'Appuie sur OK pour regarder.';
      }
    }

    // résumé des films (chargé à la demande, une seule fois)
    if (item.kind === 'movie' && !item.plot && !item.infoLoaded && !epgOnly) {
      clearTimeout(this.infoTimer);
      this.infoTimer = setTimeout(function () {
        if (self.heroItem !== item) return;
        Library.movieInfo(item, function (err, info) {
          item.infoLoaded = true;
          if (info) {
            item.plot = info.plot; item.year = item.year || info.year; item.genre = info.genre;
            item.duration = info.duration; item.backdrop = item.backdrop || info.backdrop;
            item.cast = info.cast; item.director = info.director;
            if (!item.rating && info.rating) item.rating = info.rating;
          }
          if (self.heroItem === item) { self.heroItem = null; self.showHero(item); }
        });
      }, 700);
    }
  };

  Browse.prototype.onKey = function (k) {
    var self = this;
    if (this.zone === 'nav') {
      var n = this.navIndex();
      if (k === 'left') this.navI = Math.max(0, n - 1);
      else if (k === 'right') this.navI = Math.min(TABS.length - 1, n + 1);
      else if (k === 'enter' || k === 'down') {
        var target = this.navIndex();
        this.navI = undefined;
        if (TABS[target].id === 'search' || TABS[target].id === 'ask' || TABS[target].id === 'settings' || TABS[target].id === 'guide') { this.showTab(target); return; }
        if (target !== this.tab) this.showTab(target, true);
        else if (!this.rows.empty()) this.zone = 'rows';
      } else if (k === 'back') {
        if (this.navIndex() !== 0) { this.navI = undefined; this.showTab(0, false); return; }
        askExit();
        return;
      }
      this.paintNav();
      return;
    }
    // zone des rangées
    if (k === 'back') { this.zone = 'nav'; this.navI = this.tab; this.paintNav(); return; }
    if (k === 'blue') return this.openGrid(this.rows.currentRow());
    if (k === 'yellow') {
      var row = this.rows.currentRow();
      if (row && RESUME_ROWS[row.title] && this.rows.current()) return this.removeFromRow(row, this.rows.current());
      if (!row || !row.group) return global.toast('Seules les catégories peuvent être masquées');
      global.Dialog.show({
        title: 'Masquer « ' + row.group + ' » ?',
        text: 'Elle n\'apparaîtra plus nulle part. Pour la retrouver : Réglages → Catégories masquées.',
        buttons: [
          { label: 'Annuler' },
          { label: 'Masquer', action: function () {
            Library.hideGroup(row.gkind, row.group);
            global.toast('« ' + row.group + ' » masquée');
            self.refresh();
          } }
        ]
      });
      return;
    }
    if (k === 'red') {
      toggleFav(this.rows.current(), function () {
        if (TABS[self.tab].id === 'mylist' || TABS[self.tab].id === 'home') self.refresh();
        else self.rows.refreshCurrent();
        self.heroItem = null;
        self.showHero(self.rows.current());
      });
      return;
    }
    if (k === 'info') {
      var it = this.rows.current();
      if (it && it.kind === 'movie') App.push(new Detail(it));
      return;
    }
    if (!this.rows.key(k)) { this.zone = 'nav'; this.navI = this.tab; this.paintNav(); }
  };

  // =============================================================== fiche d'un film

  function Detail(item) {
    var self = this;
    this.item = item;
    this.el = U.el('div', 'screen detail');
    this.amb = U.el('div', 'detail-amb');
    this.el.appendChild(this.amb);
    this.bg = U.el('div', 'detail-bg');
    this.el.appendChild(this.bg);
    this.shade = U.el('div', 'detail-shade');
    this.el.appendChild(this.shade);
    var body = U.el('div', 'detail-body');
    this.poster = U.img(item.logo, 'detail-poster', item.name);
    body.appendChild(this.poster);
    var info = U.el('div', 'detail-info');
    info.appendChild(U.el('div', 'hero-kicker', 'Film' + (item.group ? '  ·  ' + Library.niceGroup(item.group) : '')));
    info.appendChild(U.el('div', 'detail-title', item.name));
    this.meta = U.el('div', 'hero-meta');
    info.appendChild(this.meta);
    this.plot = U.el('div', 'detail-plot', 'Chargement des informations…');
    info.appendChild(this.plot);
    this.credits = U.el('div', 'detail-credits');
    info.appendChild(this.credits);
    this.btnBox = U.el('div', 'detail-buttons');
    info.appendChild(this.btnBox);
    body.appendChild(info);
    this.el.appendChild(body);
    this.buildButtons();
    Library.movieInfo(item, function (err, inf) {
      if (inf) {
        item.infoLoaded = true;
        item.plot = item.plot || inf.plot; item.year = item.year || inf.year; item.genre = inf.genre || item.genre;
        item.duration = inf.duration || item.duration; item.backdrop = item.backdrop || inf.backdrop;
        item.cast = inf.cast || item.cast; item.director = inf.director || item.director;
        item.trailer = inf.trailer || item.trailer;
        if (!item.rating && inf.rating) item.rating = inf.rating;
        if (global.Genres && inf.genre) global.Genres.remember(item, inf.genre);
      }
      self.fill();
      self.buildButtons();
      self.buildSimilar();
    });
    if (global.Imdb) global.Imdb.rating(item, function (r) { if (r) { item.imdb = r; self.fill(); } });
    this.fill();
    this.buildSimilar();
  }

  // « Titres similaires » en bas de la fiche
  function buildSimilarStrip(self, anchor, parent) {
    var items = global.Reco ? global.Reco.similar(anchor, 12) : [];
    var hideAdult = global.Settings.get().hideAdult;
    items = items.filter(function (x) { return !Library.blocked(x.group, hideAdult); });
    if (self.simBox && self.simBox.parentNode) self.simBox.parentNode.removeChild(self.simBox);
    self.similar = items;
    self.simI = Math.min(self.simI || 0, Math.max(0, items.length - 1));
    if (!items.length) { self.simBox = null; self.simEls = []; return; }
    var box = U.el('div', 'detail-similar');
    box.appendChild(U.el('div', 'detail-similar-title', 'Titres similaires'));
    var strip = U.el('div', 'detail-similar-strip');
    self.simEls = items.map(function (x, i) {
      var t = global.buildTile(x, 'poster');
      U.pointer(t, function () { self.zone = 'similar'; self.simI = i; self.paint(); }, function () { openItem(x); });
      strip.appendChild(t);
      return t;
    });
    box.appendChild(strip);
    self.simStrip = strip;
    self.simBox = box;
    parent.appendChild(box);
  }

  function paintSimilar(self) {
    if (!self.simEls) return;
    for (var i = 0; i < self.simEls.length; i++) {
      var on = self.zone === 'similar' && i === self.simI;
      self.simEls[i].className = self.simEls[i].className.replace(/\s*focus/g, '') + (on ? ' focus' : '');
    }
    if (self.zone === 'similar' && self.simEls[self.simI] && !(global.Platform && global.Platform.isTouch)) {
      var w = self.simEls[0].offsetWidth + 24;
      self.simStrip.style.transform = 'translateX(' + (-Math.max(0, self.simI - 3) * w) + 'px)';
    }
  }

  // boutons communs aux fiches : bande-annonce, j'aime, sur la TV, télécharger
  function extraButtons(self, it, btns, opts) {
    opts = opts || {};
    if (global.Trailer && global.Trailer.id(it)) btns.push({ label: '▶  Bande-annonce', action: function () { global.Trailer.play(it); } });
    var r = UserData.rating(it.id);
    btns.push({ label: (r > 0 ? '✓ ' : '') + 'J\'aime', action: function () {
      var v = UserData.rate(it, 1);
      global.toast(v > 0 ? 'Noté : j\'aime. Les recommandations en tiennent compte.' : 'Note retirée');
      self.buildButtons();
    } });
    btns.push({ label: (r < 0 ? '✓ ' : '') + 'Pas pour moi', action: function () {
      var v = UserData.rate(it, -1);
      global.toast(v < 0 ? 'Noté : pas pour moi. On t\'en proposera moins comme ça.' : 'Note retirée');
      self.buildButtons();
    } });
    if (global.Cast && global.Cast.available() && opts.cast) btns.push({ label: '📺  Sur la TV', action: opts.cast });
    if (global.Downloads && global.Downloads.available() && opts.download) btns.push(opts.download());
  }


  Detail.prototype.fill = function () {
    var it = this.item;
    if (global.Preview) global.Preview.start(this, this.el, this.shade, it, 'detail-video');
    var selfD = this;
    if (global.Trailer && global.Trailer.find && !global.Trailer.id(it) && !this.trailerAsked) {
      this.trailerAsked = true;
      global.Trailer.find(it, function (v) { if (v && App.top() === selfD) selfD.buildButtons(); });
    }
    var meta = [];
    if (it.year) meta.push(it.year);
    if (it.duration) meta.push(it.duration);
    if (it.genre) meta.push(it.genre);
    if (it.rating) meta.push(rate(it.rating));
    if (it.imdb) meta.push({ t: 'IMDb ' + it.imdb.toFixed(1), c: 'badge-imdb' });
    badges(this.meta, meta);
    this.plot.textContent = it.plot || (it.infoLoaded ? 'Pas de résumé disponible.' : 'Chargement des informations…');
    var cr = [];
    if (it.director) cr.push('Réalisation : ' + it.director);
    if (it.cast) cr.push('Avec : ' + it.cast);
    this.credits.textContent = cr.join('\n');
    var art = it.backdrop || it.logo;
    if (art !== this.bgArt) { this.bgArt = art; U.bgImage(this.bg, art); U.bgImage(this.amb, art); }
    this.bg.className = 'detail-bg' + (it.backdrop ? ' is-backdrop' : '');
  };

  Detail.prototype.buildButtons = function () {
    var self = this, it = this.item;
    var prog = UserData.getProgress(it.id);
    var btns = [];
    if (prog) {
      btns.push({ label: '▶  Reprendre à ' + U.duration(prog.pos), action: function () { global.Player.play(it, null, prog.pos); } });
      btns.push({ label: '↺  Depuis le début', action: function () { global.Player.play(it, null, 0); } });
    } else {
      btns.push({ label: '▶  Lecture', action: function () { global.Player.play(it, null, 0); } });
    }
    btns.push({
      label: UserData.isFavorite(it.id) ? '♥  Dans ma liste' : '♡  Ajouter à ma liste',
      action: function () { toggleFav(it, function () { self.buildButtons(); }); }
    });
    extraButtons(this, it, btns, {
      cast: function () { var pr = UserData.getProgress(it.id); global.Cast.send(it, pr ? pr.pos : 0); },
      download: function () {
        var d = global.Downloads.get(it.id);
        if (!d) return { label: '⬇  Télécharger', action: function () { global.Downloads.start(it); setTimeout(function () { self.buildButtons(); }, 600); } };
        return { label: d.status === 'done' ? '✓  Téléchargé · Supprimer' : '⬇  ' + (d.pct || 0) + ' % · Annuler', action: function () {
          global.Downloads.remove(it.id); global.toast('Téléchargement supprimé'); self.buildButtons();
        } };
      }
    });
    U.clear(this.btnBox);
    this.buttons = btns;
    this.bi = Math.min(this.bi || 0, btns.length - 1);
    this.btnEls = btns.map(function (b, i) {
      var e = U.el('div', 'btn', b.label);
      U.pointer(e, function () { if (self.bi !== i) { self.bi = i; self.paint(); } });
      self.btnBox.appendChild(e);
      return e;
    });
    this.paint();
  };

  Detail.prototype.paint = function () {
    for (var i = 0; i < this.btnEls.length; i++) this.btnEls[i].className = 'btn' + (this.zone !== 'similar' && i === this.bi ? ' focus' : '');
    paintSimilar(this);
  };

  Detail.prototype.buildSimilar = function () { buildSimilarStrip(this, this.item, this.el); this.paint(); };

  Detail.prototype.onShow = function (first) { if (!first) this.buildButtons(); };

  Detail.prototype.onKey = function (k) {
    if (k === 'back') return App.pop();
    if (this.zone === 'similar') {
      if (k === 'up') this.zone = 'buttons';
      else if (k === 'left') this.simI = Math.max(0, this.simI - 1);
      else if (k === 'right') this.simI = Math.min(this.similar.length - 1, this.simI + 1);
      else if (k === 'enter') return openItem(this.similar[this.simI]);
      return this.paint();
    }
    if (k === 'down' && this.similar && this.similar.length) { this.zone = 'similar'; return this.paint(); }
    if (k === 'left') this.bi = Math.max(0, this.bi - 1);
    else if (k === 'right') this.bi = Math.min(this.buttons.length - 1, this.bi + 1);
    else if (k === 'enter') return this.buttons[this.bi].action();
    else if (k === 'red') return toggleFav(this.item, this.buildButtons.bind(this));
    else if (k === 'play' || k === 'playpause') return this.buttons[0].action();
    this.paint();
  };

  // =============================================================== fiche d'une série

  // autoPlay : reprendre tout de suite (ouverture depuis l'écran d'accueil de la TV)
  function SeriesScreen(series, focusEpisode, autoPlay) {
    var self = this;
    this.series = series;
    this.autoPlay = !!autoPlay;
    this.focusEpisode = focusEpisode || null;
    this.el = U.el('div', 'screen detail series');
    this.amb = U.el('div', 'detail-amb');
    this.el.appendChild(this.amb);
    this.bg = U.el('div', 'detail-bg');
    this.el.appendChild(this.bg);
    this.shade = U.el('div', 'detail-shade');
    this.el.appendChild(this.shade);
    var head = U.el('div', 'series-head');
    this.head = head;
    head.appendChild(U.el('div', 'hero-kicker', 'Série' + (series.group ? '  ·  ' + Library.niceGroup(series.group) : '')));
    head.appendChild(U.el('div', 'detail-title', series.name));
    this.meta = U.el('div', 'hero-meta');
    head.appendChild(this.meta);
    this.plot = U.el('div', 'detail-plot short', '');
    head.appendChild(this.plot);
    this.btnBox = U.el('div', 'detail-buttons');
    head.appendChild(this.btnBox);
    this.el.appendChild(head);
    this.seasonBox = U.el('div', 'season-tabs');
    this.el.appendChild(this.seasonBox);
    this.epBox = U.el('div', 'episodes');
    this.el.appendChild(this.epBox);
    this.hint = U.el('div', 'hint', '');
    this.el.appendChild(this.hint);
    this.newIds = {};
    this.zone = 'buttons';
    this.bi = 0; this.si = 0; this.ei = 0;
    this.seasons = [];
    this.plot.textContent = 'Chargement des épisodes…';
    this.buildButtons();
    this.fill();
    Library.seriesInfo(series, function (err) {
      if (err) { self.plot.textContent = 'Impossible de charger les épisodes : ' + err.message; return; }
      self.seasons = Object.keys(series.seasons || {}).sort(function (a, b) { return a - b; });
      var target = self.focusEpisode || (self.resumeTarget() || {}).ep;
      if (target) {
        var si = self.seasons.indexOf(String(target.season));
        if (si >= 0) self.si = si;
      }
      // nouveaux épisodes depuis la dernière visite : marqués « Nouveau », puis la série est à jour
      var regular = self.allEpisodes().filter(function (ep) { return +ep.season !== 0; });
      var ne = UserData.newEpisodes()[series.id];
      if (ne && ne.n > 0) U.each(regular.slice(Math.max(0, regular.length - ne.n)), function (ep) { self.newIds[ep.id] = true; });
      UserData.setKnownEpisodes(series.id, regular.length);
      self.settle();
      self.checkDone();
      self.fill();
      if (self.autoPlay) {
        self.autoPlay = false;
        var rt = self.resumeTarget();
        var target = rt ? rt.ep : self.allEpisodes()[0];
        if (target) setTimeout(function () { self.play(target, rt && rt.mode === 'resume' ? rt.p.pos : 0); }, 0);
      }
      // animé en cours de diffusion : date du prochain épisode
      var probeItem = { kind: 'episode', seriesRef: series.id, seriesName: series.name, group: series.group };
      if (global.Skip && global.Net.hasService) global.Skip.probe(probeItem, function (anime) {
        if (!anime) return;
        global.Skip.nextEpisode(series.name, function (nx) { if (nx && App.top() === self) self.fill(); });
      });
      self.buildSeasons();
      self.buildEpisodes(true);
      self.buildButtons();
      self.paint();
    });
  }

  // tous les épisodes vus : la série ne doit plus apparaître dans « À reprendre »
  // épisodes finis mais restés « à reprendre » (fin d'animé, épisode suivant déjà lancé) : marqués comme vus
  SeriesScreen.prototype.settle = function () {
    var s = this.series;
    var anime = !!(global.Skip && global.Skip.isAnime({ kind: 'episode', seriesRef: s.id, seriesName: s.name, group: s.group }));
    UserData.settleEpisodes(this.allEpisodes(), anime, s.id);
  };

  SeriesScreen.prototype.checkDone = function () {
    if (this.resumeTarget()) return;
    var anySeen = false, seenMap = UserData.watched();
    U.each(this.allEpisodes(), function (ep) { if (seenMap[ep.id]) anySeen = true; });
    if (anySeen) UserData.markSeriesDone(this.series.id);
  };

  SeriesScreen.prototype.fill = function () {
    var s = this.series;
    if (global.Preview) global.Preview.start(this, this.el, this.shade, s, 'detail-video');
    var meta = [];
    if (s.year) meta.push(s.year);
    if (s.genre) meta.push(s.genre);
    if (s.rating) meta.push(rate(s.rating));
    if (this.seasons.length) meta.push(this.seasons.length + ' saison' + (this.seasons.length > 1 ? 's' : ''));
    var nx = global.Skip && global.Skip.cachedNext(s.name);
    if (nx) meta.push({ t: 'Prochain épisode ' + global.Skip.whenText(nx.at), c: 'badge-accent' });
    badges(this.meta, meta);
    if (s.seasons) this.plot.textContent = s.plot || '';
    var art = s.backdrop || s.logo;
    if (art !== this.bgArt) { this.bgArt = art; U.bgImage(this.bg, art); U.bgImage(this.amb, art); }
    this.bg.className = 'detail-bg' + (s.backdrop ? ' is-backdrop' : '');
  };

  SeriesScreen.prototype.episodes = function () {
    var s = this.series;
    return (s.seasons && s.seasons[this.seasons[this.si]]) || [];
  };

  // Tous les épisodes dans l'ordre (saison 1, 2…, bonus à la fin).
  SeriesScreen.prototype.allEpisodes = function () {
    var s = this.series, out = [];
    var keys = Object.keys(s.seasons || {}).sort(function (a, b) {
      if (+a === 0) return 1; if (+b === 0) return -1; return a - b;
    });
    U.each(keys, function (k) { U.each(s.seasons[k] || [], function (ep) { out.push(ep); }); });
    return out;
  };

  // Où reprendre : l'épisode commencé le plus récemment, ou celui qui suit le dernier épisode terminé.
  SeriesScreen.prototype.resumeTarget = function () {
    var prog = UserData.progress(), seen = UserData.watched();
    var eps = this.allEpisodes();
    var best = null;
    U.each(eps, function (ep, i) {
      var p = prog[ep.id], w = seen[ep.id];
      if (p && (!best || p.at > best.at)) best = { at: p.at, ep: ep, p: p, mode: 'resume' };
      if (w && (!best || w.at > best.at)) best = { at: w.at, ep: eps[i + 1] || null, p: null, mode: 'next', done: ep };
    });
    if (best && !best.ep) return null; // série terminée
    return best;
  };

  // les boutons peuvent tenir sur 1 ou 2 lignes : les saisons et les épisodes se placent juste en dessous
  SeriesScreen.prototype.layout = function () {
    var self = this;
    setTimeout(function () {
      if (!self.head || !self.head.offsetHeight) return;
      var rem = parseFloat(global.getComputedStyle(document.documentElement).fontSize) || 16;
      var top = self.head.offsetTop + self.head.offsetHeight + 0.6 * rem;
      self.seasonBox.style.top = top + 'px';
      self.epBox.style.top = (top + (self.seasonBox.offsetHeight || 3.6 * rem) + 0.8 * rem) + 'px';
    }, 0);
  };

  SeriesScreen.prototype.buildButtons = function () {
    var self = this, s = this.series;
    var btns = [];
    var r = this.resumeTarget();
    var first = this.allEpisodes()[0] || null;
    var code = function (ep) { return 'S' + U.pad(ep.season) + 'E' + U.pad(ep.episode); };
    if (r && r.mode === 'resume') {
      btns.push({ label: '▶  Reprendre ' + code(r.ep) + ' à ' + U.duration(r.p.pos), action: function () { self.play(r.ep, r.p.pos); } });
      btns.push({ label: '↺  Depuis le début', action: function () { self.play(r.ep, 0); } });
    } else if (r && r.mode === 'next') btns.push({ label: '▶  Épisode suivant ' + code(r.ep), action: function () { self.play(r.ep, 0); } });
    else if (first) btns.push({ label: '▶  Regarder S' + U.pad(first.season) + 'E' + U.pad(first.episode), action: function () { self.play(first, 0); } });
    btns.push({
      label: UserData.isFavorite(s.id) ? '♥  Dans ma liste' : '♡  Ajouter à ma liste',
      action: function () { toggleFav(s, function () { self.buildButtons(); }); }
    });
    var target = r ? r.ep : first;
    extraButtons(this, s, btns, {
      cast: target ? function () {
        target.seriesRef = s.id; target.seriesName = s.name;
        global.Cast.send(target, r && r.mode === 'resume' ? r.p.pos : 0);
      } : null,
      download: function () {
        var season = self.seasons[self.si], eps = season !== undefined ? (s.seasons[season] || []) : [];
        var n = 0;
        U.each(eps, function (e) { if (global.Downloads.get(e.id)) n++; });
        return { label: n && n === eps.length ? '✓  Saison téléchargée' : '⬇  Télécharger la saison' + (n ? ' (' + n + '/' + eps.length + ')' : ''), action: function () {
          if (!eps.length) return global.toast('Choisis d\'abord une saison');
          U.each(eps, function (e) { e.seriesRef = s.id; e.seriesName = s.name; global.Downloads.start(e, true); });
          global.toast('Téléchargement de ' + eps.length + ' épisodes lancé');
          setTimeout(function () { self.buildButtons(); }, 800);
        } };
      }
    });
    U.clear(this.btnBox);
    this.buttons = btns;
    this.bi = Math.min(this.bi, btns.length - 1);
    this.btnEls = btns.map(function (b, i) {
      var e = U.el('div', 'btn', b.label);
      U.pointer(e, function () {
        if (self.zone === 'buttons' && self.bi === i) return;
        self.zone = 'buttons'; self.bi = i; self.paint(true);
      });
      self.btnBox.appendChild(e);
      return e;
    });
    this.paint();
    this.layout();
  };

  SeriesScreen.prototype.buildSeasons = function () {
    var self = this;
    U.clear(this.seasonBox);
    this.seasonEls = this.seasons.map(function (n, i) {
      var e = U.el('div', 'season-tab', n === '0' ? 'Bonus' : 'Saison ' + n);
      var eps = self.series.seasons[n] || [], seenMap = UserData.watched(), c = 0;
      U.each(eps, function (ep) { if (seenMap[ep.id]) c++; });
      if (c > 0) e.appendChild(U.el('span', 'season-count' + (c === eps.length ? ' all' : ''), c === eps.length ? '  ✓' : '  ' + c + '/' + eps.length));
      U.pointer(e, function () {
        if (self.zone === 'seasons' && self.si === i) return;
        self.zone = 'seasons';
        if (self.si !== i) { self.si = i; self.buildEpisodes(); }
        self.paint(true);
      }, function () { if (self.epEls.length) { self.zone = 'episodes'; self.ei = 0; self.paint(); } });
      self.seasonBox.appendChild(e);
      return e;
    });
  };

  SeriesScreen.prototype.buildEpisodes = function (useFocus) {
    var self = this;
    var eps = this.episodes();
    var prog = UserData.progress();
    var seen = UserData.watched();
    U.clear(this.epBox);
    this.ei = 0;
    var i;
    if (useFocus && this.focusEpisode) {
      for (i = 0; i < eps.length; i++) if (eps[i].id === this.focusEpisode.id) this.ei = i;
      this.zone = 'episodes';
    } else if (useFocus) {
      // la liste s'ouvre directement sur l'épisode à regarder
      var t = (this.resumeTarget() || {}).ep;
      if (t) for (i = 0; i < eps.length; i++) if (eps[i].id === t.id) this.ei = i;
    }
    this.epEls = eps.map(function (ep, i) {
      var row = U.el('div', 'episode');
      U.pointer(row, function () {
        if (self.zone === 'episodes' && self.ei === i) return;
        self.zone = 'episodes'; self.ei = i; self.focusEpisode = null; self.paint(true);
      });
      // image de l'épisode, sinon l'affiche ou le fond de la série
      var thumb = U.img([ep.logo, self.series.backdrop, self.series.logo], 'episode-thumb', self.series.name);
      var p = prog[ep.id];
      if (p) {
        var pb = U.el('div', 'tile-progress');
        var f = U.el('div', 'tile-progress-fill');
        f.style.width = (p.dur ? Math.round(p.pos / p.dur * 100) : 3) + '%';
        pb.appendChild(f);
        thumb.appendChild(pb);
      }
      row.appendChild(thumb);
      var txt = U.el('div', 'episode-text');
      var title = U.el('div', 'episode-title', ep.episode + '.  ' + ep.name);
      if (self.newIds[ep.id] && !seen[ep.id]) title.appendChild(U.el('span', 'ep-new', 'NOUVEAU'));
      txt.appendChild(title);
      var metaTxt = [];
      if (seen[ep.id]) metaTxt.push('✓ Vu');
      else if (p) metaTxt.push('Reprendre à ' + U.duration(p.pos));
      if (ep.duration) metaTxt.push(ep.duration);
      txt.appendChild(U.el('div', 'episode-meta' + (seen[ep.id] ? ' seen' : ''), metaTxt.join('   ·   ')));
      txt.appendChild(U.el('div', 'episode-plot', ep.plot || ''));
      row.appendChild(txt);
      self.epBox.appendChild(row);
      return row;
    });
    if (!eps.length && this.series.seasons) this.epBox.appendChild(U.el('div', 'empty-inline', 'Aucun épisode trouvé.'));
  };

  SeriesScreen.prototype.play = function (ep, pos) {
    ep.seriesRef = this.series.id;
    ep.seriesName = this.series.name;
    // toute la série : l'épisode suivant s'enchaîne aussi d'une saison à l'autre
    var eps = this.allEpisodes();
    if (!eps.length) eps = this.episodes();
    U.each(eps, function (x) { x.seriesRef = ep.seriesRef; x.seriesName = ep.seriesName; });
    global.Player.play(ep, { title: this.series.name, items: eps, series: this.series }, pos || 0);
  };

  SeriesScreen.prototype.paint = function (noScroll) {
    var i;
    for (i = 0; i < (this.btnEls || []).length; i++) this.btnEls[i].className = 'btn' + (this.zone === 'buttons' && i === this.bi ? ' focus' : '');
    for (i = 0; i < (this.seasonEls || []).length; i++) {
      this.seasonEls[i].className = 'season-tab' + (i === this.si ? ' active' : '') + (this.zone === 'seasons' && i === this.si ? ' focus' : '');
    }
    for (i = 0; i < (this.epEls || []).length; i++) this.epEls[i].className = 'episode' + (this.zone === 'episodes' && i === this.ei ? ' focus' : '');
    var cur = this.zone === 'episodes' && this.epEls && this.epEls[this.ei];
    if (noScroll) { /* pointeur : rien ne bouge */ } else if (cur) {
      // l'épisode sélectionné reste entièrement visible
      var top = cur.offsetTop, bottom = top + cur.offsetHeight, box = this.epBox;
      if (top < box.scrollTop) box.scrollTop = top;
      else if (bottom > box.scrollTop + box.clientHeight) box.scrollTop = bottom - box.clientHeight;
    } else if (this.zone !== 'episodes') this.epBox.scrollTop = 0;
    this.el.className = 'screen detail series zone-' + this.zone;
    var hint = '';
    if (this.zone === 'episodes') {
      var ep = this.episodes()[this.ei];
      hint = '<span class="k k-yellow"></span> ' + (ep && UserData.isWatched(ep.id) ? 'Marquer comme non vu' : 'Marquer comme vu');
    } else if (this.zone === 'seasons') hint = '<span class="k k-yellow"></span> Marquer la saison';
    if (hint) hint += ' &nbsp; <span class="k k-red"></span> Ma liste';
    if (this.hint.innerHTML !== hint) this.hint.innerHTML = hint;
  };

  // Après un changement (vu / non vu, retour du lecteur) : boutons, saisons et épisodes à jour.
  SeriesScreen.prototype.refreshAll = function (followTarget) {
    if (followTarget) this.settle();
    this.checkDone();
    this.buildButtons();
    var keep = this.ei, t = followTarget ? (this.resumeTarget() || {}).ep : null;
    if (t) {
      var si = this.seasons.indexOf(String(t.season));
      if (si >= 0) this.si = si;
    }
    this.buildSeasons();
    this.buildEpisodes(false);
    var eps = this.episodes();
    this.ei = Math.min(keep, Math.max(0, eps.length - 1));
    if (t) for (var i = 0; i < eps.length; i++) if (eps[i].id === t.id) this.ei = i;
    this.paint();
  };

  // JAUNE : marquer comme vu / non vu (un épisode, tous ceux d'avant, ou une saison entière).
  SeriesScreen.prototype.markDialog = function () {
    var self = this, s = this.series;
    function tag(list) { U.each(list, function (x) { x.seriesRef = s.id; x.seriesName = s.name; }); return list; }
    function done(msg) { global.toast(msg); self.refreshAll(false); }
    if (this.zone === 'episodes') {
      var ep = this.episodes()[this.ei];
      if (!ep) return;
      var code = 'S' + U.pad(ep.season) + 'E' + U.pad(ep.episode);
      if (UserData.isWatched(ep.id)) {
        return global.Dialog.show({
          title: code + ' est marqué comme vu',
          buttons: [
            { label: 'Annuler' },
            { label: 'Marquer comme non vu', action: function () { UserData.unmarkWatched(tag([ep])); done(code + ' : non vu'); } }
          ],
          defaultIndex: 1
        });
      }
      var all = this.allEpisodes(), idx = all.indexOf(ep), before = [], seenMap = UserData.watched();
      for (var i = 0; i < idx; i++) if (!seenMap[all[i].id] && +all[i].season !== 0) before.push(all[i]);
      var btns = [{ label: 'Annuler' }];
      if (before.length && +ep.season !== 0) {
        btns.push({ label: 'Vu jusqu\'ici (' + (before.length + 1) + ' épisodes)', action: function () {
          UserData.markWatchedList(tag(before.concat([ep])));
          done('Vu jusqu\'à ' + code);
        } });
      }
      btns.push({ label: before.length ? 'Seulement celui-ci' : 'Marquer comme vu', action: function () {
        UserData.markWatchedList(tag([ep]));
        done(code + ' : vu');
      } });
      return global.Dialog.show({ title: 'Marquer ' + code + ' comme vu ?', buttons: btns, defaultIndex: 1 });
    }
    if (this.zone === 'seasons') {
      var n = this.seasons[this.si], eps = (s.seasons[n] || []).slice(), seen = UserData.watched(), c = 0;
      U.each(eps, function (x) { if (seen[x.id]) c++; });
      var name = n === '0' ? 'Les bonus' : 'La saison ' + n;
      var allSeen = eps.length && c === eps.length;
      global.Dialog.show({
        title: allSeen ? name + ' est déjà vue en entier' : name + ' : ' + c + ' épisode' + (c > 1 ? 's' : '') + ' vu' + (c > 1 ? 's' : '') + ' sur ' + eps.length,
        buttons: allSeen ? [
          { label: 'Annuler' },
          { label: 'Marquer comme non vue', action: function () { UserData.unmarkWatched(tag(eps)); done(name + ' : non vue'); } }
        ] : [
          { label: 'Annuler' },
          { label: 'Toute la saison vue', action: function () {
            // le dernier épisode de la saison devient le plus récent : la reprise passe à la suite
            var last = eps[eps.length - 1];
            UserData.markWatchedList(tag(eps.filter(function (x) { return !seen[x.id] && x !== last; }).concat([last])));
            done(name + ' : vue');
          } }
        ].concat(c > 0 && !allSeen ? [{ label: 'Tout en non vu', action: function () { UserData.unmarkWatched(tag(eps)); done(name + ' : non vue'); } }] : []),
        defaultIndex: 1
      });
    }
  };

  SeriesScreen.prototype.onShow = function (first) {
    this.layout();
    // retour du lecteur : la fiche se place sur l'épisode à regarder ensuite
    if (!first && this.seasons.length) this.refreshAll(true);
    else if (!first) this.buildButtons();
  };

  SeriesScreen.prototype.onKey = function (k) {
    if (k === 'back') return App.pop();
    if (k === 'red') return toggleFav(this.series, this.buildButtons.bind(this));
    if (k === 'yellow') return this.markDialog();
    var hasSeasons = this.seasons.length > 0;
    if (this.zone === 'buttons') {
      if (k === 'left') this.bi = Math.max(0, this.bi - 1);
      else if (k === 'right') this.bi = Math.min(this.buttons.length - 1, this.bi + 1);
      else if (k === 'down' && hasSeasons) this.zone = this.seasons.length > 1 ? 'seasons' : 'episodes';
      else if (k === 'enter') return this.buttons[this.bi].action();
    } else if (this.zone === 'seasons') {
      if (k === 'left' && this.si > 0) { this.si--; this.buildEpisodes(); }
      else if (k === 'right' && this.si < this.seasons.length - 1) { this.si++; this.buildEpisodes(); }
      else if (k === 'up') this.zone = 'buttons';
      else if (k === 'down' || k === 'enter') { if (this.epEls.length) this.zone = 'episodes'; }
    } else if (this.zone === 'episodes') {
      this.focusEpisode = null;
      var eps = this.episodes();
      if (k === 'up') { if (this.ei > 0) this.ei--; else this.zone = this.seasons.length > 1 ? 'seasons' : 'buttons'; }
      else if (k === 'down') this.ei = Math.min(eps.length - 1, this.ei + 1);
      else if (k === 'chup') this.ei = Math.max(0, this.ei - 5);
      else if (k === 'chdown') this.ei = Math.min(eps.length - 1, this.ei + 5);
      else if (k === 'enter' || k === 'play' || k === 'playpause') {
        var ep = eps[this.ei];
        var p = UserData.getProgress(ep.id);
        return this.play(ep, p ? p.pos : 0);
      }
    }
    this.paint();
  };

  // =============================================================== recherche

  function SearchScreen() {
    var self = this;
    this.el = U.el('div', 'screen search');
    var top = U.el('div', 'search-top');
    top.appendChild(U.el('div', 'brand', 'canapé'));
    this.inputWrap = U.el('div', 'search-input');
    this.input = document.createElement('input');
    this.input.type = 'text';
    this.input.placeholder = 'Chaîne, film, série…';
    this.input.setAttribute('autocomplete', 'off');
    this.inputWrap.appendChild(U.el('span', 'search-icon', '⌕'));
    this.inputWrap.appendChild(this.input);
    top.appendChild(this.inputWrap);
    this.el.appendChild(top);
    this.status = U.el('div', 'search-status', 'Appuie sur OK pour écrire.');
    this.el.appendChild(this.status);
    this.rowsBox = U.el('div', 'rows search-rows');
    this.el.appendChild(this.rowsBox);
    this.rows = new global.Rows(this.rowsBox, {
      onSelect: function (it, row) { openItem(it, row); },
      onPoint: function () { if (self.zone !== 'rows') { self.zone = 'rows'; self.paint(); } }
    });
    U.pointer(this.inputWrap, function () {
      if (self.zone !== 'input') { self.zone = 'input'; self.paint(); }
    }, function () { self.input.focus(); });
    this.zone = 'input';
    var run = U.debounce(function () { self.run(); }, 350);
    this.input.addEventListener('input', run);
    this.paint();
  }

  SearchScreen.prototype.run = function () {
    var q = this.input.value.trim();
    if (q.length < 2) {
      this.rows.setRows([]);
      this.status.textContent = q ? 'Encore une lettre…' : 'Appuie sur OK pour écrire.';
      return;
    }
    var r = Library.search(q);
    var total = r.live.length + r.movies.length + r.series.length;
    this.rows.setRows([
      { title: 'Chaînes', items: r.live, type: 'live' },
      { title: 'Films', items: r.movies, type: 'poster' },
      { title: 'Séries', items: r.series, type: 'poster' }
    ]);
    this.status.textContent = total ? total + ' résultat' + (total > 1 ? 's' : '') + ' — ▼ pour parcourir' : 'Aucun résultat pour « ' + q + ' ».';
    this.paint();
  };

  SearchScreen.prototype.paint = function () {
    this.inputWrap.className = 'search-input' + (this.zone === 'input' ? ' focus' : '');
    this.rows.setBlurred(this.zone !== 'rows');
  };

  SearchScreen.prototype.onShow = function (first) {
    if (first) { var inp = this.input; setTimeout(function () { inp.focus(); }, 60); }
    else this.rows.render();
  };
  SearchScreen.prototype.destroy = function () { this.rows.destroy(); };

  SearchScreen.prototype.onKey = function (k) {
    if (this.zone === 'input') {
      if (k === 'enter') { this.input.focus(); return; }
      if (k === 'down' && !this.rows.empty()) { this.zone = 'rows'; this.paint(); return; }
      if (k === 'back') return App.pop();
      return;
    }
    if (k === 'back') { this.zone = 'input'; this.paint(); return; }
    if (k === 'red') { toggleFav(this.rows.current(), this.rows.refreshCurrent.bind(this.rows)); return; }
    if (!this.rows.key(k)) { this.zone = 'input'; this.paint(); }
  };

  // =============================================================== réglages

  function SettingsScreen() {
    this.el = U.el('div', 'screen settings');
    var head = U.el('div', 'settings-head');
    head.appendChild(U.el('div', 'brand', 'canapé'));
    head.appendChild(U.el('div', 'settings-title', 'Réglages'));
    this.el.appendChild(head);
    this.list = U.el('div', 'settings-list');
    this.el.appendChild(this.list);
    this.build();
  }

  SettingsScreen.prototype.build = function () {
    var self = this;
    var st = global.Settings.get();
    var active = global.Profiles.active();
    var items = [];
    U.clear(this.list);

    function section(t) {
      var e = U.el('div', 'settings-section', t);
      self.list.appendChild(e);
      items.push({ el: e, skip: true });
    }
    function item(label, value, action) {
      var e = U.el('div', 'settings-item');
      e.appendChild(U.el('div', 'settings-label', label));
      if (value !== undefined) e.appendChild(U.el('div', 'settings-value', value));
      self.list.appendChild(e);
      items.push({ el: e, action: action });
    }

    section('Playlists');
    U.each(global.Profiles.list(), function (p) {
      var isActive = active && active.id === p.id;
      item((isActive ? '● ' : '○ ') + p.name, p.type === 'xtream' ? 'Xtream' : 'M3U', function () {
        App.push(new EditorScreen(p));
      });
    });
    item('+  Ajouter une playlist', undefined, function () { App.push(new EditorScreen(null)); });
    if (active) item('Recharger la playlist', 'Récupère les dernières chaînes', function () { global.Main.reload(true); });
    var nHidden = Library.hiddenCount();
    item('Catégories masquées', nHidden ? nHidden + ' — OK pour tout réafficher' : 'Aucune (JAUNE sur une rangée pour en masquer une)', function () {
      if (!Library.hiddenCount()) return;
      global.Dialog.show({
        title: 'Réafficher les ' + Library.hiddenCount() + ' catégories masquées ?', buttons: [
          { label: 'Annuler' },
          { label: 'Réafficher', action: function () { Library.showAllGroups(); global.toast('Toutes les catégories sont de nouveau affichées'); self.build(); } }
        ]
      });
    });

    var acc = Library.data && Library.data.account;
    if (acc) {
      var exp = acc.expires ? new Date(acc.expires) : null;
      item('Abonnement', (acc.status || '') + (exp ? ' · expire le ' + U.pad(exp.getDate()) + '/' + U.pad(exp.getMonth() + 1) + '/' + exp.getFullYear() : '') +
        (acc.connections ? ' · ' + acc.connections + ' écran' + (+acc.connections > 1 ? 's' : '') : ''), function () {});
    }

    section('Lecture');
    item('Format des chaînes (Xtream)', st.streamFormat === 'ts' ? 'MPEG-TS (.ts)' : 'HLS (.m3u8)', function () {
      global.Settings.set({ streamFormat: st.streamFormat === 'ts' ? 'm3u8' : 'ts' });
      global.toast('Format changé : rechargement de la playlist');
      self.build();
      global.Main.reload(true);
    });

    item('Passer les intros automatiquement', st.autoSkip ? 'Oui' : 'Non', function () {
      global.Settings.set({ autoSkip: !st.autoSkip });
      self.build();
    });
    var pv = st.previews === 'muet' || st.previews === 'non' ? st.previews : 'son';
    item('Bandes-annonces en passant sur un titre', pv === 'son' ? 'Oui, avec le son' : pv === 'muet' ? 'Oui, sans le son' : 'Non', function () {
      global.Settings.set({ previews: pv === 'son' ? 'muet' : pv === 'muet' ? 'non' : 'son' });
      self.build();
    });

    section('Sous-titres');
    var PS = global.Player.Screen;
    function subOpt(label, list, key, def) {
      var cur = st[key] || def, name = def;
      for (var i = 0; i < list.length; i++) if (list[i][0] === cur) name = list[i][1];
      item(label, name, function () {
        var nx = list[0][0];
        for (var j = 0; j < list.length; j++) if (list[j][0] === cur) nx = list[(j + 1) % list.length][0];
        var o = {}; o[key] = nx;
        global.Settings.set(o);
        self.build();
      });
    }
    subOpt('Taille des sous-titres', PS.SUB_SIZES, 'subSize', 'm');
    subOpt('Fond derrière les sous-titres', PS.SUB_BGS, 'subBg', 'none');
    subOpt('Position des sous-titres', PS.SUB_POS, 'subPos', 'low');

    section('Contrôle parental');
    item('Masquer les catégories adultes', st.hideAdult ? 'Oui' : 'Non', function () {
      function apply() {
        global.Settings.set({ hideAdult: !st.hideAdult });
        Library.regroup();
        self.build();
      }
      if (st.hideAdult && st.pin) {
        global.PinDialog.ask('Code PIN', function (code) {
          if (code === null) return;
          if (code === st.pin) apply(); else global.toast('Code incorrect');
        });
      } else apply();
    });
    item('Code PIN', st.pin ? 'Défini' : 'Aucun', function () {
      function setNew() {
        global.PinDialog.ask('Nouveau code PIN', function (code) {
          if (code === null) return;
          global.Settings.set({ pin: code });
          global.toast('Code PIN enregistré');
          self.build();
        });
      }
      if (st.pin) {
        global.PinDialog.ask('Code PIN actuel', function (code) {
          if (code === null) return;
          if (code !== st.pin) return global.toast('Code incorrect');
          global.Dialog.show({
            title: 'Code PIN', buttons: [
              { label: 'Changer', action: setNew },
              { label: 'Supprimer', action: function () { global.Settings.set({ pin: '' }); self.build(); global.toast('Code PIN supprimé'); } },
              { label: 'Annuler' }
            ]
          });
        });
      } else setNew();
    });

    section('Données');
    item('Effacer l\'historique', 'Chaînes récentes et reprise de lecture', function () {
      global.Dialog.show({
        title: 'Effacer l\'historique ?', buttons: [
          { label: 'Annuler' },
          {
            label: 'Effacer', action: function () {
              var p = Library.profile;
              U.store.remove('recent.' + (p ? p.id : 'none'));
              U.store.remove('progress.' + (p ? p.id : 'none'));
              global.toast('Historique effacé');
            }
          }
        ]
      });
    });
    item('Service de la TV', global.Net.hasService ? 'Actif' : 'Absent (mode navigateur)', function () {});
    section('Synchronisation');
    var Sync = global.Sync, syncOn = Sync && Sync.enabled();
    function askText(title, initial, max, done) {
      global.NameDialog.show(title, initial, done, { max: max });
    }
    function startSync(url, key) {
      Sync.setConfig(url, key);
      global.toast('Synchronisation…');
      Sync.run(function (err) {
        global.toast(err ? 'Synchronisation impossible : ' + err.message : 'Synchronisation activée');
        Sync.start(global.Main && global.Main.onSynced);
        self.build();
      });
    }
    // rejoindre une maison qui a déjà des profils : à qui est cet appareil ?
    function joinHouse(url, k) {
      var u = url;
      if (u && !/^https?:\/\//i.test(u)) u = 'https://' + u;
      global.toast('Recherche de la maison…');
      Sync.peek(String(u || Sync.siteUrl()).replace(/\/+$/, ''), k, function (err, house) {
        if (err) return global.toast('Code introuvable ou site injoignable : ' + err.message);
        var keys = Object.keys(house);
        if (keys.length < 2 && !(keys.length === 1 && keys[0] !== 'main')) return startSync(url, k);
        keys.sort(function (a, b) { return a === 'main' ? -1 : b === 'main' ? 1 : 0; });
        global.Dialog.show({
          title: 'Qui utilise cet appareil ?',
          text: 'Ce que tu as déjà regardé ici ira dans ce profil.',
          buttons: keys.map(function (vk) {
            return { label: house[vk].name, action: function () {
              if (vk !== 'main') Sync.adoptAs(vk, house[vk]);
              startSync(url, k);
            } };
          }),
          defaultIndex: 0
        });
      });
    }
    function setup() {
      function withUrl(url) {
        global.Dialog.show({
          title: 'Synchronisation',
          text: 'Sur le premier appareil, crée un code. Sur les autres, tape le même code.',
          buttons: [
            { label: 'Annuler' },
            { label: 'Créer un code', action: function () { startSync(url, Sync.newKey()); } },
            { label: 'J\'ai déjà un code', action: function () {
              askText('Code de synchronisation', '', 20, function (k) {
                k = k.toUpperCase().replace(/[^A-Z0-9-]/g, '');
                if (k.length < 8) return global.toast('Code trop court');
                joinHouse(url, k);
              });
            } }
          ],
          defaultIndex: 1
        });
      }
      if (global.Net.mode === 'web') return withUrl('');
      askText('Adresse de ton site Canapé TV', (Sync.config() && Sync.config().url) || '', 80, function (u) {
        if (!/\./.test(u)) return global.toast('Adresse incomplète');
        withUrl(u);
      });
    }
    if (Sync) item('Synchronisation', syncOn ? (Sync.lastError ? 'Erreur : ' + Sync.lastError :
      'Activée' + (Sync.lastAt ? ' — dernière à ' + new Date(Sync.lastAt).toTimeString().slice(0, 5) : '')) : 'Désactivée — partage la progression avec la TV et le téléphone', function () {
      if (!syncOn) return setup();
      global.Dialog.show({
        title: 'Synchronisation',
        buttons: [
          { label: 'Annuler' },
          { label: 'Synchroniser maintenant', action: function () {
            Sync.run(function (err, changed) {
              global.toast(err ? 'Synchronisation impossible : ' + err.message : 'C\'est à jour');
              if (changed && global.Main && global.Main.onSynced) global.Main.onSynced();
              self.build();
            });
          } },
          { label: 'Désactiver', action: function () { Sync.disable(); self.build(); } }
        ],
        defaultIndex: 1
      });
    });
    if (syncOn) {
      item('Code de synchronisation', Sync.config().key, function () {});
      if (global.Net.mode !== 'web') item('Adresse du site', Sync.siteUrl().replace(/^https?:\/\//, ''), function () {});
    }

    if (global.StatsScreen) {
      section('Ton année');
      item('Bilan ' + new Date().getFullYear(), 'Heures regardées, séries préférées, records…', function () { App.push(new global.StatsScreen()); });
    }

    section('Profils de la maison');
    var vs = global.Viewers.list();
    item(vs.length > 1 ? 'Changer de profil' : 'Profils', vs.length > 1 ? 'Actuel : ' + global.Viewers.active().name : 'Un seul profil', function () {
      switchViewer();
    });
    item('Ajouter un profil', 'Chacun sa liste et sa progression', function () {
      global.NameDialog.show('Nouveau profil', '', function (name) {
        var v = global.Viewers.add(name);
        global.toast('Profil « ' + v.name + ' » ajouté : il sera proposé à l\'ouverture de l\'appli');
        self.build();
      });
    });

    section('Sauvegarde');
    var bAt = U.store.get('backupAt', 0);
    item('Copie de tes playlists, listes et progression', bAt ? 'Dernière : ' + (function (d) { return U.pad(d.getDate()) + '/' + U.pad(d.getMonth() + 1); })(new Date(bAt)) + ' à ' + U.hhmm(bAt) : 'Pas encore faite', function () {
      global.Backup.last = '';
      global.Backup.save(function (ok) {
        global.toast(ok ? 'Sauvegarde faite : elle sera copiée sur l\'ordinateur à la prochaine mise à jour' : 'Sauvegarde impossible pour le moment');
        self.build();
      });
    });

    if (global.Luna && global.Luna.available()) {
      section('Mode développeur LG');
      var last = global.DevMode.last();
      var lastTxt = last ? (function (d) { return U.pad(d.getDate()) + '/' + U.pad(d.getMonth() + 1) + '/' + d.getFullYear(); })(new Date(last)) : 'jamais';
      item('Temps restant', self.devLeft || 'Vérification…', function () {});
      var leftEl = self.list.lastChild.lastChild;
      item('Prolonger maintenant', 'Dernière : ' + lastTxt + ' · auto à chaque ouverture', function () {
        global.toast('Prolongation en cours…');
        function after(ok) {
          global.toast(ok ? 'Mode développeur prolongé' : 'Impossible de prolonger : ouvre Developer Mode et appuie sur EXTEND');
          self.devLeft = null;
          self.build();
        }
        global.DevMode.renew(function (ok) { if (ok) after(true); else global.DevMode.extend(after); });
      });
      if (!self.devLeft) {
        global.DevMode.status(function (st) {
          if (st && st.known) {
            var days = Math.floor(st.hours / 24);
            self.devLeft = st.hours + ' h (environ ' + days + ' jours)';
          } else self.devLeft = 'Inconnu (vérifie dans l\'appli Developer Mode)';
          if (leftEl && leftEl.parentNode) leftEl.textContent = self.devLeft;
        });
      }
    }
    item('Guide des programmes', global.Epg.ready ? 'Chargé' : (Library.data && Library.data.epgUrl ? (global.Net.hasService ? 'En cours de chargement' : 'Indisponible sans le service') : 'Aucune adresse'), function () {});
    item('Version', 'Canapé TV 2.1 pour Samsung · ' + String(global.CANAPE_BUILD || '').replace(/^(\d{4})(\d\d)(\d\d).*$/, '$3/$2/$1'), function () {});

    this.vlist = new global.VList(items, null, this.list);
    this.vlist.onMove = function () { self.keepIndex = self.vlist.i; };
    var firstReal = 0;
    while (items[firstReal] && items[firstReal].skip) firstReal++;
    this.vlist.i = Math.min(this.keepIndex || firstReal, items.length - 1);
    if (items[this.vlist.i] && items[this.vlist.i].skip) this.vlist.i = firstReal;
    this.vlist.paint();
  };

  SettingsScreen.prototype.onShow = function (first) { if (!first) this.build(); };

  SettingsScreen.prototype.onKey = function (k) {
    if (k === 'back') return App.pop();
    if (k === 'left' || k === 'right') return;
    this.vlist.key(k);
    this.keepIndex = this.vlist.i;
  };

  // =============================================================== ajout / modification d'une playlist

  function EditorScreen(profile, welcome) {
    this.isNew = !profile;
    this.p = U.extend({ type: 'm3u', name: '', url: '', server: '', username: '', password: '', epgUrl: '' }, profile || {});
    this.welcome = !!welcome;
    this.el = U.el('div', 'screen editor');
    this.build();
  }

  EditorScreen.prototype.build = function () {
    var self = this, p = this.p;
    U.clear(this.el);
    var box = U.el('div', 'editor-box');
    box.appendChild(U.el('div', 'brand big', 'canapé'));
    box.appendChild(U.el('div', 'editor-title', this.welcome ? 'Bienvenue ! Ajoute ta playlist IPTV' : (this.isNew ? 'Nouvelle playlist' : 'Modifier la playlist')));
    if (this.welcome) {
      box.appendChild(U.el('div', 'editor-help', 'Utilise l\'adresse M3U ou les identifiants Xtream fournis par ton abonnement IPTV. Sur un champ, appuie sur OK pour ouvrir le clavier, puis ▼ pour passer au suivant.'));
    }
    var form = U.el('div', 'editor-form');
    var items = [];

    function field(label, key, placeholder, secret) {
      var row = U.el('div', 'field');
      row.appendChild(U.el('div', 'field-label', label));
      var inp = document.createElement('input');
      inp.type = secret ? 'password' : 'text';
      inp.value = p[key] || '';
      inp.placeholder = placeholder || '';
      inp.setAttribute('autocomplete', 'off');
      inp.setAttribute('autocapitalize', 'off');
      inp.setAttribute('spellcheck', 'false');
      inp.addEventListener('input', function () { p[key] = inp.value; });
      inp.addEventListener('change', function () { p[key] = inp.value; });
      row.appendChild(inp);
      form.appendChild(row);
      items.push({ el: row, action: function (k) { if (k === 'enter') inp.focus(); } });
    }

    var typeRow = U.el('div', 'field');
    typeRow.appendChild(U.el('div', 'field-label', 'Type'));
    var seg = U.el('div', 'segmented');
    var o1 = U.el('div', 'seg' + (p.type === 'm3u' ? ' on' : ''), 'Adresse M3U');
    var o2 = U.el('div', 'seg' + (p.type === 'xtream' ? ' on' : ''), 'Xtream Codes');
    seg.appendChild(o1); seg.appendChild(o2);
    typeRow.appendChild(seg);
    form.appendChild(typeRow);
    var typeItem = {
      el: typeRow, action: function (k) {
        var next = k === 'left' ? 'm3u' : k === 'right' ? 'xtream' : (p.type === 'm3u' ? 'xtream' : 'm3u');
        if (next !== p.type) { p.type = next; self.keep = 0; self.build(); }
      }
    };
    items.push(typeItem);
    function segHover() { if (self.vlist && self.vlist.i !== 0) { self.vlist.i = 0; self.keep = 0; self.vlist.paint(true); } }
    U.pointer(o1, segHover, function () { typeItem.action('left'); });
    U.pointer(o2, segHover, function () { typeItem.action('right'); });

    field('Nom', 'name', 'Ex. : Ma TV');
    if (p.type === 'm3u') field('Adresse de la playlist', 'url', 'http://…/playlist.m3u');
    else {
      field('Serveur', 'server', 'http://serveur.exemple:8080');
      field('Identifiant', 'username', '');
      field('Mot de passe', 'password', '', true);
    }
    field('Guide des programmes (facultatif)', 'epgUrl', 'Adresse XMLTV, sinon celle de la playlist');

    var actions = U.el('div', 'editor-actions');
    var save = U.el('div', 'btn primary', 'Enregistrer et ouvrir');
    actions.appendChild(save);
    form.appendChild(actions);
    items.push({ el: save, action: function (k) { if (k === 'enter') self.save(); } });
    if (!this.isNew) {
      var del = U.el('div', 'btn danger', 'Supprimer cette playlist');
      var act2 = U.el('div', 'editor-actions');
      act2.appendChild(del);
      form.appendChild(act2);
      items.push({ el: del, action: function (k) { if (k === 'enter') self.remove(); } });
    }

    box.appendChild(form);
    this.el.appendChild(box);
    this.vlist = new global.VList(items);
    this.vlist.onMove = function () { self.keep = self.vlist.i; };
    this.vlist.i = Math.min(this.keep || 0, items.length - 1);
    this.vlist.paint();
  };

  EditorScreen.prototype.save = function () {
    var p = this.p;
    p.name = (p.name || '').trim() || (p.type === 'xtream' ? 'Xtream' : 'Ma playlist');
    p.url = (p.url || '').trim();
    p.server = (p.server || '').trim();
    p.username = (p.username || '').trim();
    p.epgUrl = (p.epgUrl || '').trim();
    if (p.type === 'm3u' && !/^https?:\/\//i.test(p.url)) return global.toast('L\'adresse doit commencer par http:// ou https://');
    if (p.type === 'xtream' && (!p.server || !p.username || !p.password)) return global.toast('Serveur, identifiant et mot de passe sont nécessaires');
    if (p.type === 'm3u') { delete p.server; delete p.username; delete p.password; } else delete p.url;
    var saved = global.Profiles.upsert(p);
    global.Profiles.setActive(saved.id);
    global.Main.reload(true);
  };

  EditorScreen.prototype.remove = function () {
    var self = this;
    global.Dialog.show({
      title: 'Supprimer « ' + this.p.name + ' » ?', buttons: [
        { label: 'Annuler' },
        {
          label: 'Supprimer', action: function () {
            global.Profiles.remove(self.p.id);
            global.Main.reload(true);
          }
        }
      ]
    });
  };

  EditorScreen.prototype.onKey = function (k) {
    if (k === 'back') {
      if (App.stack.length <= 1) {
        // seul écran ouvert (premier lancement ou après une erreur)
        if (global.Profiles.list().length) global.Main.reload();
        else askExit();
        return;
      }
      return App.pop();
    }
    this.vlist.key(k);
    this.keep = this.vlist.i;
  };

  global.Screens = {
    Browse: Browse, Detail: Detail, SeriesScreen: SeriesScreen,
    SearchScreen: SearchScreen, SettingsScreen: SettingsScreen, EditorScreen: EditorScreen,
    openItem: openItem, askExit: askExit, toggleFav: toggleFav, switchViewer: switchViewer, kidsExit: kidsExit
  };
})(window);
