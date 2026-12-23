/* Canapé TV (LG webOS) — lecteur : direct (zapping, liste des chaînes, guide) et vidéo à la demande (reprise, avance rapide). */
(function (global) {
  'use strict';
  var U = global.U, App = global.App, UserData = global.UserData;

  function PlayerScreen(item, context, startPos) {
    var self = this;
    this.el = U.el('div', 'screen player');
    // Sur la TV Samsung : lecteur intégré de la TV (bon son 5.1 / Dolby) ; sinon la balise <video> standard
    this.useAvPlay = !!(global.AvPlay && global.AvPlay.available());
    this.video = this.useAvPlay ? global.AvPlay.create() : document.createElement('video');
    this.video.setAttribute('playsinline', '');
    this.video.preload = 'auto';
    this.el.appendChild(this.video.node || this.video);
    if (this.useAvPlay) {
      this.el.classList.add('avplay');
      document.documentElement.classList.add('avplay-on');
    }

    this.spinner = U.el('div', 'spinner-wrap');
    this.spinner.appendChild(U.el('div', 'spinner'));
    this.el.appendChild(this.spinner);

    this.errorBox = U.el('div', 'player-error');
    this.el.appendChild(this.errorBox);

    // bandeau du haut (direct)
    this.top = U.el('div', 'osd osd-top');
    this.el.appendChild(this.top);
    // bandeau du bas
    this.bottom = U.el('div', 'osd osd-bottom');
    this.el.appendChild(this.bottom);
    // numéro tapé
    this.numBox = U.el('div', 'num-entry');
    this.el.appendChild(this.numBox);
    // liste des chaînes
    this.list = U.el('div', 'chan-list');
    this.el.appendChild(this.list);
    // sous-titres (affichés par l'appli, pour que ça marche sur toutes les TV)
    this.subBox = U.el('div', 'subtitles');
    this.el.appendChild(this.subBox);
    // panneau « Audio et sous-titres »
    this.trackBox = U.el('div', 'track-panel');
    this.el.appendChild(this.trackBox);
    this.tracksOpen = false;
    // bouton « Passer l'intro » (animés)
    this.skipBtn = U.el('div', 'skip-btn');
    this.el.appendChild(this.skipBtn);
    U.pointer(this.skipBtn, null, function () { self.doSkip(); });
    // carte « Épisode suivant » (dernières secondes d'un épisode)
    this.nextCard = U.el('div', 'next-card');
    this.el.appendChild(this.nextCard);
    U.pointer(this.nextCard, null, function () { self.goNext(); });

    this.listOpen = false;
    this.digits = '';
    this.seekTarget = null;

    // Magic Remote : un clic sur l'image vaut OK ; un clic hors de la liste la referme.
    U.pointer(this.el, null, function () {
      if (self.listOpen) { self.closeList(); self.showOsd(true); return; }
      if (self.tracksOpen) { self.closeTracks(); return; }
      if (!self.isLive()) return self.togglePause();
      self.onKey('enter');
    });

    var v = this.video;
    v.addEventListener('waiting', function () { self.loading(true); });
    v.addEventListener('playing', function () { self.loading(false); self.errorBox.style.display = 'none'; self.retried = false; self.livePlayingAt = Date.now(); self.applyStart(); });
    v.addEventListener('canplay', function () { self.loading(false); });
    v.addEventListener('timeupdate', function () { self.onTime(); });
    v.addEventListener('loadedmetadata', function () { self.applyStart(); self.applyTrackPrefs(); });
    if (v.audioTracks && v.audioTracks.addEventListener) v.audioTracks.addEventListener('addtrack', function () { self.applyTrackPrefs(); });
    if (v.textTracks && v.textTracks.addEventListener) v.textTracks.addEventListener('addtrack', function () { self.applyTrackPrefs(); });
    v.addEventListener('canplay', function () { self.applyStart(); });
    v.addEventListener('pause', function () { self.saveProgress(); self.paintControls(); });
    v.addEventListener('play', function () { self.paintControls(); });
    v.addEventListener('seeked', function () { self.saveProgress(); });
    v.addEventListener('error', function () { self.onError(); });
    v.addEventListener('ended', function () { self.onEnded(); });

    this.load(item, context, startPos);
  }

  PlayerScreen.prototype.isLive = function () { return this.item.kind === 'live'; };

  // Durée de la vidéo : celle donnée par la TV, sinon celle annoncée par le fournisseur.
  PlayerScreen.prototype.duration = function () {
    var v = this.video;
    if (v.duration && isFinite(v.duration) && v.duration > 0) return v.duration;
    return (this.item && this.item.durationSec) || 0;
  };

  // Reprise : on se place à la position enregistrée, et on réessaie si la TV l'a ignorée.
  PlayerScreen.prototype.applyStart = function () {
    var target = this.startPos;
    if (!target || this.isLive()) return;
    var v = this.video;
    if (v.currentTime >= target - 5) { this.startPos = 0; return; }
    var dur = this.duration();
    if (dur && target >= dur - 5) { this.startPos = 0; return; }
    this.startTries = (this.startTries || 0) + 1;
    if (this.startTries > 4) { this.startPos = 0; return; }
    try { v.currentTime = target; } catch (e) { /* pas encore possible : on réessaiera */ }
  };

  PlayerScreen.prototype.load = function (item, context, startPos) {
    var self = this;
    this.saveProgress();
    if (this.item && this.item.kind === 'live' && item.kind === 'live' && this.item.id !== item.id) {
      this.prevLive = { item: this.item, context: this.context };
    }
    this.stillOn = null;
    if (this.nextCard) this.nextCard.classList.remove('still');
    this.item = item;
    if (context) this.context = context;
    if (!this.context || !this.context.items) this.context = { items: [item] };
    this.index = 0;
    for (var i = 0; i < this.context.items.length; i++) if (this.context.items[i].id === item.id) this.index = i;
    this.startPos = startPos || 0;
    this.startTries = 0;
    this.retried = false;
    this.hasPlayed = false;
    this.goodTime = 0;
    this.extList = null;
    this.extState = '';
    this.extCues = null;
    this.extOn = null;
    this.subOffset = 0;
    this.troubleAt = null;
    this.recoverN = 0;
    clearTimeout(this.liveTimer);
    this.liveTries = 0;
    this.livePlayingAt = 0;
    this.prefsApplied = { audio: false, sub: false };
    this.nextDismissed = false;
    this.hideNextCard();
    this.loadSkips();
    this.setSubTrack(null);
    this.applySubStyle();
    if (this.tracksOpen) this.closeTracks();
    // sous-titres trouvés sur internet déjà choisis pour cette série : on les recherche tout de suite
    var spx = !this.isLive() && item.seriesRef ? UserData.trackPrefs(item.seriesRef) : null;
    if (spx && spx.extSub) { this.subOffset = +spx.subOffset || 0; this.searchExt(spx.extSub); }
    this.errorBox.style.display = 'none';
    this.loading(true);
    this.el.className = 'screen player ' + (this.isLive() ? 'is-live' : 'is-vod') + (this.useAvPlay ? ' avplay' : '');
    this.playUrl(item.url);
    if (this.isLive()) UserData.addRecent(item);
    this.renderOsd();
    this.showOsd(true);
    clearInterval(this.saveTimer);
    if (!this.isLive()) this.saveTimer = setInterval(function () { self.saveProgress(); }, 10000);
    if (this.listOpen) this.renderList();
  };

  PlayerScreen.prototype.playUrl = function (url) {
    var v = this.video;
    this.currentUrl = url;
    this.switching = true;
    try { v.pause(); } catch (e) { /* rien */ }
    v.src = url;
    try { v.load(); } catch (e) { /* rien */ }
    this.switching = false;
    var p = v.play();
    if (p && p.then) p.then(null, function () { /* la lecture démarrera quand le flux sera prêt */ });
  };

  PlayerScreen.prototype.loading = function (on) {
    this.spinner.style.display = on ? 'flex' : 'none';
    clearTimeout(this.stallTimer);
    var self = this;
    if (on) {
      this.stallTimer = setTimeout(function () {
        // film ou épisode bloqué en plein milieu : on relance au même endroit (ou un peu plus loin)
        if (self.recover() || self.reconnectLive()) return;
        self.showError('Le flux met du temps à répondre…', 'La chaîne est peut-être hors ligne ou ton nombre d\'écrans est atteint.');
      }, this.hasPlayed ? 12000 : 25000);
    }
  };

  // Film ou épisode qui s'arrête en plein milieu (coupure du flux, passage abîmé dans le fichier) :
  // on relance au même endroit, puis on saute quelques secondes de plus à chaque essai.
  var JUMPS = [0, 3, 8, 15, 30, 60, 90];
  PlayerScreen.prototype.recover = function () {
    if (this.isLive() || !this.hasPlayed) return false;
    var pos = this.goodTime || 0;
    if (this.troubleAt === null || pos > this.troubleAt + 20) { this.troubleAt = pos; this.recoverN = 0; }
    if (this.recoverN >= JUMPS.length) return false;
    var jump = JUMPS[this.recoverN++];
    var target = this.troubleAt + jump;
    var dur = this.duration();
    // tout près de la fin : l'épisode est terminé
    if (dur && target >= dur - 3) { this.onEnded(); return true; }
    this.errorBox.style.display = 'none';
    global.toast(jump ? 'Passage illisible : reprise à ' + U.duration(target) : 'Coupure du flux : reprise…');
    this.startPos = target;
    this.startTries = 0;
    this.playUrl(this.currentUrl);
    this.loading(true);
    return true;
  };

  // Chaîne en direct qui se coupe alors qu'elle marchait : on se reconnecte tout seul,
  // en espaçant les essais (le fournisseur met parfois une minute à revenir).
  var LIVE_WAITS = [500, 2000, 4000, 8000, 15000, 30000];
  function otherFormat(url) {
    if (!/\/live\/[^/]+\/[^/]+\/\d+\.(m3u8|ts)$/.test(url || '')) return '';
    return /\.m3u8$/.test(url) ? url.replace(/\.m3u8$/, '.ts') : url.replace(/\.ts$/, '.m3u8');
  }
  PlayerScreen.prototype.reconnectLive = function () {
    var self = this;
    if (!this.isLive() || !this.hasPlayed || this.suspended) return false;
    // la chaîne a tenu une minute depuis la dernière coupure : on repart de zéro
    if (this.livePlayingAt && Date.now() - this.livePlayingAt > 60000) this.liveTries = 0;
    this.livePlayingAt = 0;
    var waits = global.CANAPE_LIVE_WAITS || LIVE_WAITS;
    if (this.liveTries >= waits.length) return false;
    var wait = waits[this.liveTries++];
    // au 3e essai, on tente aussi l'autre format du fournisseur (.m3u8 / .ts)
    var url = (this.liveTries === 3 && otherFormat(this.currentUrl)) || this.currentUrl;
    this.errorBox.style.display = 'none';
    this.loading(true);
    clearTimeout(this.stallTimer);
    if (this.liveTries === 2) global.toast('Chaîne coupée : reconnexion…');
    clearTimeout(this.liveTimer);
    this.liveTimer = setTimeout(function () {
      self.playUrl(url);
      self.loading(true);
    }, wait);
    return true;
  };

  PlayerScreen.prototype.onError = function () {
    if (!this.isLive() && this.recover()) return;
    if (this.reconnectLive()) return;
    // Un flux Xtream refusé en HLS passe souvent en MPEG-TS (et inversement) : on essaie une fois.
    var url = this.currentUrl || '';
    if (this.isLive() && !this.hasPlayed && !this.retried && otherFormat(url)) {
      this.retried = true;
      this.playUrl(otherFormat(url));
      return;
    }
    this.loading(false);
    var acc = global.Library.data && global.Library.data.account;
    if (acc && acc.expires && acc.expires < Date.now()) {
      return this.showError('Ton abonnement a expiré', 'Il s\'est terminé le ' + U.dayMonth(acc.expires) + '. Une fois renouvelé, recharge la playlist dans les Réglages.');
    }
    this.showError('Impossible de lire ' + (this.isLive() ? 'cette chaîne' : 'cette vidéo'),
      this.isLive() ? 'Essaie une autre chaîne, ou change le format des chaînes dans les Réglages.' : 'Le format du fichier n\'est peut-être pas pris en charge par la TV.');
  };

  PlayerScreen.prototype.showError = function (title, text) {
    U.clear(this.errorBox);
    this.errorBox.appendChild(U.el('div', 'player-error-title', title));
    this.errorBox.appendChild(U.el('div', 'player-error-text', text));
    this.errorBox.appendChild(U.el('div', 'player-error-text dim', this.isLive() ? '▲▼ chaîne suivante · RETOUR pour quitter' : 'RETOUR pour quitter'));
    this.errorBox.style.display = 'block';
  };

  PlayerScreen.prototype.onEnded = function () {
    // une chaîne en direct n'a pas de fin : c'est le fournisseur qui a coupé
    if (this.isLive()) {
      if (!this.reconnectLive()) this.onError();
      return;
    }
    this.ended = true;
    if (!this.isLive()) UserData.markWatched(this.item);
    // minuteur « à la fin de l'épisode » : on s'arrête là
    if (this.sleepAtEnd()) {
      if (this.item.kind === 'episode') UserData.setProgress(this.item, 0, 0);
      return this.goodNight();
    }
    if (this.item.kind === 'episode') {
      UserData.setProgress(this.item, 0, 0);
      var next = this.context.items[this.index + 1];
      if (!next && this.item.seriesRef) UserData.markSeriesDone(this.item.seriesRef);
      if (next) {
        next.seriesRef = this.item.seriesRef;
        next.seriesName = this.item.seriesName;
        this.autoCount = (this.autoCount || 0) + 1;
        // 3 épisodes enchaînés sans toucher la télécommande : on demande avant de continuer (comme Netflix)
        if (this.autoCount >= 3) return this.askStillWatching(next);
        global.toast('Épisode suivant : ' + next.name);
        this.load(next, null, 0);
        return;
      }
    }
    if (!this.isLive()) { UserData.setProgress(this.item, 0, 0); App.pop(); }
  };

  // Début du générique de fin : celui d'AniSkip s'il est connu, sinon (animés) les 7 dernières minutes.
  PlayerScreen.prototype.creditsAt = function () {
    var segs = this.skipSegs || [], i;
    for (i = 0; i < segs.length; i++) if (segs[i].type === 'ed' && segs[i].start > 0) return segs[i].start;
    if (this.item && this.item.kind === 'episode' && global.Skip && global.Skip.isAnime(this.item)) return UserData.animeEndAt(this.duration());
    return 0;
  };

  PlayerScreen.prototype.saveProgress = function () {
    if (!this.item || this.isLive()) return;
    // changement de vidéo en cours : le lecteur donne encore la position de l'ancienne
    if (this.switching) return;
    var v = this.video;
    if (this.startPos) return; // la reprise n'est pas encore faite : ne pas écraser la position enregistrée
    if (this.ended) { this.ended = false; return; }
    if (v.currentTime > 0) UserData.setProgress(this.item, v.currentTime, this.duration(), this.creditsAt());
    // dernier épisode regardé jusqu'au bout : la série est terminée
    if (this.item.kind === 'episode' && this.item.seriesRef && UserData.isWatched(this.item.id) && !this.context.items[this.index + 1]) UserData.markSeriesDone(this.item.seriesRef);
  };

  // ------------------------------------------------------------ bandeaux d'information

  PlayerScreen.prototype.renderOsd = function () {
    var it = this.item;
    U.clear(this.top);
    U.clear(this.bottom);
    if (this.isLive()) {
      var left = U.el('div', 'osd-chan');
      left.appendChild(U.img(it.logo, 'osd-logo', it.name));
      var t = U.el('div', 'osd-chan-text');
      t.appendChild(U.el('div', 'osd-num', it.num ? 'Chaîne ' + it.num : ''));
      t.appendChild(U.el('div', 'osd-name', it.name));
      t.appendChild(U.el('div', 'osd-group', this.context.title || it.group || ''));
      left.appendChild(t);
      this.top.appendChild(left);
      this.top.appendChild(U.el('div', 'osd-clock', U.hhmm(Date.now())));
      if (UserData.isFavorite(it.id)) this.top.appendChild(U.el('div', 'osd-fav', '♥'));
      this.epgNow = U.el('div', 'osd-epg');
      this.epgNow.appendChild(U.el('div', 'osd-epg-empty', 'Pas d\'informations sur le programme'));
      this.bottom.appendChild(this.epgNow);
      this.bottom.appendChild(this.trackButton());
      this.bottom.appendChild(U.el('div', 'osd-keys', 'OK  Liste des chaînes     ▲▼  Zapper     BLEU  Chaîne précédente     ROUGE  Ma liste     VERT  Audio et sous-titres     RETOUR  Quitter'));
      this.loadEpg();
    } else {
      var title = it.kind === 'episode'
        ? (it.seriesName ? it.seriesName + ' — ' : '') + 'S' + U.pad(it.season || 1) + 'E' + U.pad(it.episode || 1) + ' · ' + it.name
        : it.name;
      this.bottom.appendChild(U.el('div', 'osd-title', title));
      var bar = U.el('div', 'vod-bar');
      var self = this;
      // clic sur la barre : aller à cet endroit du film
      U.pointer(bar, null, function (e) {
        var v = self.video;
        var dur = self.duration();
        var r = bar.getBoundingClientRect();
        if (!dur || !r.width || !e || e.clientX === undefined) return;
        var ratio = U.clamp((e.clientX - r.left) / r.width, 0, 1);
        self.seekTarget = null;
        var fromT = v.currentTime;
        try { v.currentTime = U.clamp(ratio * dur, 0, dur - 2); } catch (err) { /* rien */ }
        self.noteSeek(fromT, ratio * dur);
        self.onTime();
        self.showOsd(true);
      });
      this.vodFill = U.el('div', 'vod-fill');
      this.vodSeek = U.el('div', 'vod-seek');
      bar.appendChild(this.vodFill);
      bar.appendChild(this.vodSeek);
      var times = U.el('div', 'vod-times');
      this.vodCur = U.el('span', '', '0:00');
      this.vodState = U.el('span', 'vod-state', '');
      this.vodDur = U.el('span', '', '');
      times.appendChild(this.vodCur);
      times.appendChild(this.vodState);
      times.appendChild(this.vodDur);
      this.bottom.appendChild(bar);
      this.bottom.appendChild(times);
      this.vodBar = bar;
      this.buildControls();
      this.bottom.appendChild(U.el('div', 'osd-keys', '◀▶  Choisir un bouton     OK  Valider     ▲  Barre de lecture (◀▶ pour avancer)' +
        (this.item.kind === 'episode' ? '     CH ▲▼  Épisode suivant / précédent' : '') + '     RETOUR  Quitter'));
    }
  };

  PlayerScreen.prototype.loadEpg = function () {
    var self = this, it = this.item;
    global.Epg.now([it], function (map) {
      if (self.item !== it) return;
      var list = map[it.epgKey] || [];
      var now = Date.now();
      var cur = list[0] && list[0].s <= now ? list[0] : null;
      var next = cur ? list[1] : list[0];
      if (!cur && !next) return;
      U.clear(self.epgNow);
      if (cur) {
        var line = U.el('div', 'osd-epg-line');
        line.appendChild(U.el('span', 'osd-epg-time', U.hhmm(cur.s) + ' – ' + U.hhmm(cur.e)));
        line.appendChild(U.el('span', 'osd-epg-title', cur.t));
        self.epgNow.appendChild(line);
        var bar = U.el('div', 'epg-bar');
        var f = U.el('div', 'epg-fill');
        f.style.width = U.clamp((now - cur.s) / (cur.e - cur.s), 0, 1) * 100 + '%';
        bar.appendChild(f);
        self.epgNow.appendChild(bar);
        if (cur.d) self.epgNow.appendChild(U.el('div', 'osd-epg-desc', cur.d));
      }
      if (next) self.epgNow.appendChild(U.el('div', 'osd-epg-next', 'Ensuite  ' + U.hhmm(next.s) + '   ' + next.t));
    });
  };

  PlayerScreen.prototype.showOsd = function (autoHide) {
    var self = this;
    this.el.classList.add('osd-on');
    clearTimeout(this.osdTimer);
    if (autoHide !== false) {
      this.osdTimer = setTimeout(function () {
        if (!self.video.paused || self.isLive()) {
          self.el.classList.remove('osd-on');
          if (self.ctrls) { self.ctrlFocus = 'pause'; self.paintControls(); }
        }
      }, this.isLive() ? 5000 : 4000);
    }
  };

  // ------------------------------------------------------------ barre de commandes (films et épisodes)

  var ICONS = {
    play: '<path d="M8 5v14l11-7z"/>',
    pause: '<path d="M6 5h4v14H6zM14 5h4v14h-4z"/>',
    sleep: '<path d="M12.3 3a8.5 8.5 0 1 0 8.6 11.2A7 7 0 0 1 12.3 3z"/>',
    prev: '<path d="M6 6h2v12H6zM9.5 12L18 18V6z"/>',
    next: '<path d="M16 6h2v12h-2zM6 18l8.5-6L6 6z"/>',
    back10: '<path d="M12 5V2L7 6l5 4V7a6 6 0 1 1-6 6H4a8 8 0 1 0 8-8z"/><text x="12" y="16.3" font-size="6.5" font-weight="800" text-anchor="middle" font-family="Arial, sans-serif">10</text>',
    fwd10: '<path d="M12 5V2l5 4-5 4V7a6 6 0 1 0 6 6h2a8 8 0 1 1-8-8z"/><text x="12" y="16.3" font-size="6.5" font-weight="800" text-anchor="middle" font-family="Arial, sans-serif">10</text>',
    subs: '<path fill-rule="evenodd" d="M4 5h16a1 1 0 0 1 1 1v12a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1zm2 8v2h5v-2H6zm7 0v2h5v-2h-5zm-7-3v2h8v-2H6zm10 0v2h2v-2h-2z"/>'
  };
  function icon(name) {
    return '<svg viewBox="0 0 24 24" width="100%" height="100%" fill="currentColor" xmlns="http://www.w3.org/2000/svg">' + ICONS[name] + '</svg>';
  }

  PlayerScreen.prototype.prevItem = function () {
    if (!this.item || this.item.kind !== 'episode' || !this.context || this.index < 1) return null;
    return this.context.items[this.index - 1] || null;
  };

  PlayerScreen.prototype.goPrev = function () {
    var prev = this.prevItem();
    if (!prev) return;
    prev.seriesRef = this.item.seriesRef; prev.seriesName = this.item.seriesName;
    this.saveProgress();
    global.toast('Épisode précédent : ' + prev.name);
    this.load(prev, null, 0);
  };

  PlayerScreen.prototype.buildControls = function () {
    var self = this;
    var row = U.el('div', 'ctrl-row');
    var list = [];
    function add(id, iconName, label, big, action) {
      var b = U.el('div', 'ctrl ctrl-' + id + (big ? ' ctrl-big' : ' ctrl-pill'));
      var ic = U.el('span', 'ctrl-icon');
      ic.innerHTML = icon(iconName);
      b.appendChild(ic);
      if (label) b.appendChild(U.el('span', 'ctrl-label', label));
      U.pointer(b, function () {
        if (self.ctrlFocus === id) return;
        self.ctrlFocus = id; self.paintControls(); self.keepOsd();
      }, function () { self.ctrlFocus = id; self.paintControls(); action(); });
      row.appendChild(b);
      list.push({ id: id, el: b, icon: ic, action: action });
    }
    if (this.prevItem()) add('prev', 'prev', 'Épisode précédent', false, function () { self.goPrev(); });
    add('back10', 'back10', '', true, function () { self.seek(-10); self.ctrlFocus = 'back10'; });
    add('pause', this.video.paused ? 'play' : 'pause', '', true, function () { self.togglePause(); });
    add('fwd10', 'fwd10', '', true, function () { self.seek(10); self.ctrlFocus = 'fwd10'; });
    if (this.nextItem()) add('next', 'next', 'Épisode suivant', false, function () { self.goNext(); });
    add('audio', 'subs', 'Audio et sous-titres', false, function () { self.openTracks(); });
    if (!this.isLive()) add('sleep', 'sleep', sleepLabel(), false, function () { self.cycleSleep(); });
    this.ctrls = list;
    this.ctrlFocus = 'pause';
    this.bottom.appendChild(row);
    this.paintControls();
  };

  // ------------------------------------------------------------ minuteur de sommeil
  // Réglé pour toute la soirée (il reste actif d'un épisode à l'autre).
  var SLEEP_STEPS = [0, 15, 30, 45, 60, 90, -1]; // -1 : à la fin de l'épisode
  var sleep = { step: 0, at: 0 };
  function sleepLabel() {
    var m = SLEEP_STEPS[sleep.step];
    if (!m) return 'Minuteur';
    if (m < 0) return 'Arrêt à la fin';
    return 'Arrêt dans ' + Math.max(1, Math.round((sleep.at - Date.now()) / 60000)) + ' min';
  }
  PlayerScreen.prototype.cycleSleep = function () {
    sleep.step = (sleep.step + 1) % SLEEP_STEPS.length;
    var m = SLEEP_STEPS[sleep.step];
    sleep.at = m > 0 ? Date.now() + m * 60000 : 0;
    global.toast(!m ? 'Minuteur arrêté' : m < 0 ? 'Arrêt à la fin de ' + (this.item.kind === 'episode' ? 'cet épisode' : 'ce film') : 'Arrêt dans ' + m + ' minutes');
    this.refreshSleepLabel();
  };
  PlayerScreen.prototype.refreshSleepLabel = function () {
    U.each(this.ctrls || [], function (c) {
      if (c.id !== 'sleep') return;
      var l = c.el.querySelector('.ctrl-label');
      if (l) l.textContent = sleepLabel();
    });
  };
  PlayerScreen.prototype.sleepAtEnd = function () { return SLEEP_STEPS[sleep.step] === -1; };
  PlayerScreen.prototype.checkSleep = function () {
    if (!sleep.at) return;
    if (Date.now() >= sleep.at) return this.goodNight();
    if (!this.sleepShownAt || Date.now() - this.sleepShownAt > 20000) { this.sleepShownAt = Date.now(); this.refreshSleepLabel(); }
  };
  PlayerScreen.prototype.goodNight = function () {
    sleep.step = 0; sleep.at = 0;
    try { this.saveProgress(); } catch (e) { /* rien */ }
    try { this.video.pause(); } catch (e2) { /* rien */ }
    global.toast('Bonne nuit : la lecture est arrêtée');
    App.pop();
  };
  PlayerScreen.SLEEP = sleep;

  PlayerScreen.prototype.paintControls = function () {
    if (!this.ctrls) return;
    for (var i = 0; i < this.ctrls.length; i++) {
      var c = this.ctrls[i];
      if (c.id === this.ctrlFocus) c.el.classList.add('focus'); else c.el.classList.remove('focus');
      if (c.id === 'pause') {
        var want = this.video.paused ? 'play' : 'pause';
        if (c.shown !== want) { c.icon.innerHTML = icon(want); c.shown = want; }
      }
    }
    if (this.vodBar) {
      if (this.ctrlFocus === 'bar') this.vodBar.classList.add('focus'); else this.vodBar.classList.remove('focus');
    }
  };

  PlayerScreen.prototype.moveControl = function (delta) {
    var ids = (this.ctrls || []).map(function (c) { return c.id; });
    var i = ids.indexOf(this.ctrlFocus);
    if (i < 0) i = ids.indexOf('pause');
    this.ctrlFocus = ids[U.clamp(i + delta, 0, ids.length - 1)];
  };

  // Garde le bandeau affiché (et relance le délai avant qu'il disparaisse).
  PlayerScreen.prototype.keepOsd = function () { this.showOsd(!this.video.paused); };

  PlayerScreen.prototype.nextItem = function () {
    if (!this.item || this.item.kind !== 'episode' || !this.context) return null;
    return this.context.items[this.index + 1] || null;
  };

  PlayerScreen.prototype.goNext = function () {
    var next = this.nextItem();
    if (!next) return;
    next.seriesRef = this.item.seriesRef; next.seriesName = this.item.seriesName;
    this.saveProgress();
    // passer à l'épisode suivant après en avoir vu l'essentiel : celui-ci compte comme vu
    var dur = this.duration(), pos = this.video.currentTime || 0;
    if (dur > 0 && pos / dur >= 0.7 && !UserData.isWatched(this.item.id)) UserData.setProgress(this.item, dur, dur);
    this.autoCount = 0;
    global.toast('Épisode suivant : ' + next.name);
    this.load(next, null, 0);
  };

  PlayerScreen.prototype.askStillWatching = function (next) {
    var self = this;
    this.hideNextCard();
    this.stillOn = next;
    try { this.video.pause(); } catch (e) { /* rien */ }
    U.clear(this.nextCard);
    this.nextCard.appendChild(U.el('div', 'next-card-kicker', 'Tu regardes toujours ?'));
    this.nextCard.appendChild(U.el('div', 'next-card-title', 'Ensuite : S' + U.pad(next.season || 1) + 'E' + U.pad(next.episode || 1) + ' · ' + next.name));
    var b = U.el('div', 'next-card-btn', '▶  Continuer');
    U.pointer(b, null, function () { self.continueWatching(); });
    this.nextCard.appendChild(b);
    this.nextCard.appendChild(U.el('div', 'next-card-keys', 'OK  Continuer     RETOUR  Arrêter'));
    this.nextCard.style.display = 'block';
    this.nextCard.classList.add('still');
    this.el.classList.add('still-on');
  };

  PlayerScreen.prototype.continueWatching = function () {
    var next = this.stillOn;
    if (!next) return;
    this.stillOn = null;
    this.autoCount = 0;
    this.nextCard.classList.remove('still');
    this.el.classList.remove('still-on');
    this.hideNextCard();
    this.load(next, null, 0);
  };

  PlayerScreen.prototype.hideNextCard = function () {
    this.nextCardOn = false;
    if (this.nextCard) this.nextCard.style.display = 'none';
  };

  // Dans les dernières secondes (générique), on propose de passer tout de suite à l'épisode suivant.
  PlayerScreen.prototype.checkNextCard = function () {
    var next = this.nextItem();
    var v = this.video, dur = this.duration();
    if (!next || !dur || this.nextDismissed || this.seekTarget !== null) { if (this.nextCardOn && !next) this.hideNextCard(); return; }
    var left = dur - v.currentTime;
    var zone = Math.min(45, dur * 0.1);
    // générique de fin connu (animés) : la carte apparaît dès qu'il commence, avec 10 s avant d'enchaîner
    var ed = null;
    U.each(this.skipSegs || [], function (sg) { if (sg.type === 'ed' && !sg.learned) ed = sg; });
    if (ed && v.currentTime >= ed.start && left > zone) {
      if (this.edShownAt === undefined || this.edShownAt === null) this.edShownAt = v.currentTime;
      left = 10 - (v.currentTime - this.edShownAt);
      if (left <= 0) {
        this.edShownAt = null;
        this.hideNextCard();
        if (this.sleepAtEnd()) { UserData.markWatched(this.item); return this.goodNight(); }
        this.autoCount = (this.autoCount || 0) + 1;
        if (this.autoCount >= 3) return this.askStillWatching(next);
        next.seriesRef = this.item.seriesRef; next.seriesName = this.item.seriesName;
        global.toast('Épisode suivant : ' + next.name);
        return this.load(next, null, 0);
      }
      zone = 11;
    } else this.edShownAt = null;
    if (left <= zone && left > 0.3) {
      if (!this.nextCardOn) {
        U.clear(this.nextCard);
        this.nextCard.appendChild(U.el('div', 'next-card-kicker', 'Épisode suivant'));
        this.nextCard.appendChild(U.el('div', 'next-card-title', 'S' + U.pad(next.season || 1) + 'E' + U.pad(next.episode || 1) + ' · ' + next.name));
        this.nextCardBtn = U.el('div', 'next-card-btn', '▶  Lancer');
        this.nextCard.appendChild(this.nextCardBtn);
        this.nextCard.appendChild(U.el('div', 'next-card-keys', 'OK  Lancer     RETOUR  Continuer à regarder'));
        this.nextCard.style.display = 'block';
        this.nextCardOn = true;
      }
      this.nextCardBtn.textContent = '▶  Lancer dans ' + Math.ceil(left) + ' s';
    } else if (this.nextCardOn) this.hideNextCard();
  };

  // ------------------------------------------------------------ passer l'intro / le récap / le générique (animés)

  var SKIP_LABEL = { op: 'Passer l\'intro', recap: 'Passer le récap', ed: 'Passer le générique' };

  PlayerScreen.prototype.loadSkips = function () {
    var self = this, it = this.item;
    this.skipSegs = [];
    this.skipSeg = null;
    this.skipDone = {};
    if (this.skipBtn) this.skipBtn.style.display = 'none';
    if (!global.Skip || this.isLive() || it.kind !== 'episode') return;
    var tries = 0;
    (function go() {
      // on attend de connaître la durée (pour choisir les bons horaires), 3 s au plus
      var dur = self.duration();
      if (!dur && tries++ < 6) return setTimeout(function () { if (self.item === it) go(); }, 500);
      global.Skip.lookup(it, dur, function (segs) {
        if (self.item !== it) return;
        segs = (segs || []).slice();
        // pas d'horaires dans la base : on reprend le générique que tu as sauté sur un épisode précédent
        var hasOp = false;
        U.each(segs, function (sg) { if (sg.type === 'op') hasOp = true; });
        var li = !hasOp && it.seriesRef ? UserData.intro(it.seriesRef) : null;
        if (li) segs.push({ type: 'op', start: Math.max(0, li.start - 10), end: li.end, learned: true });
        self.skipSegs = segs;
        self.checkSkip();
      });
    })();
  };

  // Générique sauté à la main au début d'un épisode : retenu pour les épisodes suivants de la série
  PlayerScreen.prototype.noteSeek = function (from, to) {
    var it = this.item;
    if (!it || it.kind !== 'episode' || !it.seriesRef || from === undefined || from === null) return;
    var jump = to - from;
    if (from > 420 || jump < 25 || jump > 200) return;
    for (var i = 0; i < (this.skipSegs || []).length; i++) if (this.skipSegs[i].type === 'op' && !this.skipSegs[i].learned) return;
    var known = UserData.intro(it.seriesRef);
    UserData.setIntro(it.seriesRef, { start: from, end: to });
    if (!known) global.toast('Générique retenu : « Passer l\'intro » apparaîtra sur les prochains épisodes');
  };

  PlayerScreen.prototype.checkSkip = function () {
    var t = this.video.currentTime, seg = null;
    for (var i = 0; i < (this.skipSegs || []).length; i++) {
      var s = this.skipSegs[i];
      if (t >= s.start - 0.5 && t < s.end - 1.5 && !this.skipDone[i]) { seg = s; seg.i = i; break; }
    }
    if (seg && seg.type === 'ed' && this.nextCardOn) seg = null;
    if (seg && (seg.type === 'op' || seg.type === 'recap') && global.Settings.get().autoSkip && this.seekTarget === null) {
      this.skipDone[seg.i] = true;
      global.toast(seg.type === 'op' ? 'Intro passée' : 'Récap passé');
      try { this.video.currentTime = seg.end; } catch (e) { /* rien */ }
      seg = null;
    }
    if (seg !== this.skipSeg) {
      this.skipSeg = seg;
      if (seg) {
        U.clear(this.skipBtn);
        this.skipBtn.appendChild(U.el('span', 'skip-label', SKIP_LABEL[seg.type] || 'Passer'));
        this.skipBtn.appendChild(U.el('span', 'skip-key', 'OK'));
        this.skipBtn.style.display = 'block';
      } else this.skipBtn.style.display = 'none';
    }
  };

  PlayerScreen.prototype.doSkip = function () {
    var seg = this.skipSeg;
    if (!seg) return;
    this.skipDone[seg.i] = true;
    this.skipSeg = null;
    this.skipBtn.style.display = 'none';
    if (seg.type === 'ed' && this.nextItem()) return this.goNext();
    try { this.video.currentTime = Math.min(seg.end, (this.duration() || seg.end + 1) - 1); } catch (e) { /* rien */ }
    this.onTime();
  };

  PlayerScreen.prototype.onTime = function () {
    var vv = this.video;
    if (this.extCues) this.showExtCues();
    // dernière position lue correctement (pour reprendre au bon endroit après une coupure)
    if (!this.startPos && !vv.paused && !vv.seeking && vv.currentTime > 0.5) { this.goodTime = vv.currentTime; this.hasPlayed = true; }
    if (!this.isLive()) { this.checkNextCard(); this.checkSkip(); }
    this.checkSleep();
    if (this.isLive() || !this.vodFill) return;
    var v = this.video;
    var dur = this.duration();
    var cur = this.seekTarget !== null ? this.seekTarget : v.currentTime;
    this.vodFill.style.width = dur ? (v.currentTime / dur * 100) + '%' : '0';
    this.vodSeek.style.left = dur ? (cur / dur * 100) + '%' : '0';
    this.vodCur.textContent = U.duration(cur);
    // temps restant, et l'heure à laquelle ce sera fini
    this.vodDur.textContent = dur ? '-' + U.duration(dur - cur) + '   ·   fin à ' + U.hhmm(Date.now() + (dur - cur) * 1000) : '';
    this.vodState.textContent = this.seekTarget !== null ? (this.seekTarget > v.currentTime ? '▶▶' : '◀◀') : (v.paused ? '❚❚  Pause' : '');
  };

  // ------------------------------------------------------------ liste des chaînes

  PlayerScreen.prototype.openList = function () {
    this.listOpen = true;
    this.listIndex = this.index;
    this.el.classList.add('list-on');
    this.el.classList.remove('osd-on');
    this.renderList();
  };

  PlayerScreen.prototype.closeList = function () {
    this.listOpen = false;
    this.el.classList.remove('list-on');
  };

  // keepWindow : sélection au pointeur, la liste ne défile pas sous la flèche.
  PlayerScreen.prototype.renderList = function (keepWindow) {
    var self = this;
    var items = this.context.items;
    U.clear(this.list);
    this.list.appendChild(U.el('div', 'chan-list-title', this.context.title || this.item.group || 'Chaînes'));
    var from = Math.max(0, Math.min(this.listIndex - 5, items.length - 11));
    if (keepWindow && this.listFrom !== undefined && this.listIndex >= this.listFrom && this.listIndex <= this.listFrom + 10) from = this.listFrom;
    this.listFrom = from;
    var to = Math.min(items.length - 1, from + 10);
    var shown = [];
    for (var i = from; i <= to; i++) {
      var c = items[i];
      var row = U.el('div', 'chan-row' + (i === this.listIndex ? ' focus' : '') + (i === this.index ? ' playing' : ''));
      U.pointer(row, this.listHover(i));
      row.appendChild(U.el('div', 'chan-row-num', c.num || ''));
      row.appendChild(U.img(c.logo, 'chan-row-logo', c.name));
      var tx = U.el('div', 'chan-row-text');
      tx.appendChild(U.el('div', 'chan-row-name', c.name));
      var sub = U.el('div', 'chan-row-sub', '');
      sub.setAttribute('data-key', c.epgKey || '');
      tx.appendChild(sub);
      row.appendChild(tx);
      this.list.appendChild(row);
      shown.push(c);
    }
    this.list.appendChild(U.el('div', 'chan-list-foot', (this.listIndex + 1) + ' / ' + items.length));
    global.Epg.now(shown, function (map) {
      if (!self.listOpen) return;
      var subs = self.list.querySelectorAll('.chan-row-sub');
      var now = Date.now();
      for (var j = 0; j < subs.length; j++) {
        var l = map[subs[j].getAttribute('data-key')];
        if (l && l[0] && l[0].s <= now) subs[j].textContent = l[0].t;
      }
    });
  };

  PlayerScreen.prototype.listHover = function (i) {
    var self = this;
    return function () {
      if (!self.listOpen || self.listIndex === i) return;
      self.listIndex = i;
      self.renderList(true);
    };
  };

  // ------------------------------------------------------------ Magic Remote

  PlayerScreen.prototype.onPointerMove = function () {
    if (!this.stillOn) this.autoCount = 0;
    if (!this.listOpen) this.showOsd(true);
  };

  // La molette fait défiler la liste des chaînes, mais ne zappe pas (pour éviter les accidents).
  PlayerScreen.prototype.onWheel = function (k) {
    if (this.tracksOpen) return this.tracksKey(k);
    if (this.isLive() && this.listOpen) this.onKey(k);
  };

  // ------------------------------------------------------------ appli en arrière-plan (bouton Accueil de la TV)

  PlayerScreen.prototype.suspend = function () {
    if (this.suspended) return;
    this.suspended = true;
    this.saveProgress();
    this.resumeAt = this.isLive() ? 0 : (this.video.currentTime || 0);
    this.wasPaused = this.video.paused;
    clearTimeout(this.stallTimer);
    clearTimeout(this.liveTimer);
    if (this.isLive()) {
      // en direct, on coupe le flux pour ne pas consommer la connexion (ni un écran de l'abonnement)
      try { this.video.pause(); this.video.removeAttribute('src'); this.video.load(); } catch (e) { /* rien */ }
    } else {
      try { this.video.pause(); } catch (e2) { /* rien */ }
      if (this.video.suspend) this.video.suspend();
    }
  };

  PlayerScreen.prototype.resume = function () {
    if (!this.suspended) return;
    this.suspended = false;
    if (this.isLive()) {
      this.loading(true);
      this.playUrl(this.currentUrl || this.item.url);
      this.showOsd(true);
    } else if (this.video.restore && !this.video.restore()) {
      // la TV a libéré le lecteur pendant l'absence : on rouvre la vidéo au même endroit
      this.startPos = this.resumeAt;
      this.startTries = 0;
      this.loading(true);
      this.playUrl(this.currentUrl);
      this.showOsd(true);
    } else if (!this.wasPaused) {
      var p = this.video.play();
      if (p && p.then) p.then(null, function () {});
    }
  };

  // ------------------------------------------------------------ zapping

  PlayerScreen.prototype.zap = function (delta) {
    var items = this.context.items;
    if (items.length < 2) return;
    var i = (this.index + delta + items.length) % items.length;
    this.load(items[i], null, 0);
  };

  PlayerScreen.prototype.typeDigit = function (d) {
    var self = this;
    this.digits = (this.digits + d).slice(-4);
    this.numBox.textContent = this.digits;
    this.numBox.style.display = 'block';
    clearTimeout(this.digitTimer);
    this.digitTimer = setTimeout(function () {
      var n = +self.digits;
      self.digits = '';
      self.numBox.style.display = 'none';
      var all = (global.Library.data && global.Library.data.live) || [];
      var hit = U.find(all, function (c) { return c.num === n; });
      if (hit) {
        // on zappe dans la catégorie de la chaîne trouvée
        var g = U.find(global.Library.data.liveGroups || [], function (x) { return x.name === hit.group; });
        self.load(hit, g ? { title: g.name, items: g.items } : { items: [hit] }, 0);
      } else global.toast('Aucune chaîne n° ' + n);
    }, 1600);
  };

  // ------------------------------------------------------------ déplacement dans une vidéo

  PlayerScreen.prototype.seek = function (delta) {
    var v = this.video;
    var dur = this.duration();
    if (!dur) return;
    var self = this;
    if (this.seekTarget === null) this.seekFrom = v.currentTime;
    this.seekTarget = U.clamp((this.seekTarget !== null ? this.seekTarget : v.currentTime) + delta, 0, dur - 2);
    this.showOsd(false);
    this.onTime();
    clearTimeout(this.seekTimer);
    this.seekTimer = setTimeout(function () {
      try { v.currentTime = self.seekTarget; } catch (e) { /* rien */ }
      self.noteSeek(self.seekFrom, self.seekTarget);
      self.seekTarget = null;
      self.onTime();
      self.showOsd(true);
    }, 800);
  };

  PlayerScreen.prototype.togglePause = function () {
    var v = this.video;
    if (v.paused) { var p = v.play(); if (p && p.then) p.then(null, function () {}); }
    else v.pause();
    this.onTime();
    this.paintControls();
    this.showOsd(!v.paused);
  };

  // ------------------------------------------------------------ touches

  PlayerScreen.prototype.onKey = function (k) {
    if (!this.stillOn) this.autoCount = 0;
    if (this.tracksOpen) return this.tracksKey(k);
    if (k === 'green') return this.openTracks();
    if (this.isLive()) return this.liveKey(k);
    return this.vodKey(k);
  };

  PlayerScreen.prototype.liveKey = function (k) {
    if (this.listOpen) {
      var n = this.context.items.length;
      if (k === 'up') this.listIndex = (this.listIndex - 1 + n) % n;
      else if (k === 'down') this.listIndex = (this.listIndex + 1) % n;
      else if (k === 'chup') this.listIndex = Math.max(0, this.listIndex - 10);
      else if (k === 'chdown') this.listIndex = Math.min(n - 1, this.listIndex + 10);
      else if (k === 'enter') {
        if (this.listIndex !== this.index) this.load(this.context.items[this.listIndex], null, 0);
        this.closeList();
        this.showOsd(true);
        return;
      } else if (k === 'back' || k === 'right' || k === 'left') { this.closeList(); return; }
      this.renderList();
      return;
    }
    if (k === 'back' || k === 'stop') return App.pop();
    // CH+ : chaîne suivante (numéro plus grand), CH− : précédente, comme sur la TV
    if (k === 'up' || k === 'chdown') return this.zap(-1);
    if (k === 'down' || k === 'chup') return this.zap(1);
    if (k === 'enter' || k === 'left') return this.openList();
    if (k === 'info' || k === 'right') { this.renderOsd(); return this.showOsd(true); }
    if (k === 'red') {
      var on = UserData.toggleFavorite(this.item);
      global.toast(on ? 'Ajoutée à Ma liste' : 'Retirée de Ma liste');
      this.renderOsd();
      return this.showOsd(true);
    }
    if (k === 'blue') {
      // retour à la chaîne regardée juste avant (et inversement)
      if (!this.prevLive) return global.toast('Pas encore de chaîne précédente');
      var p = this.prevLive;
      this.load(p.item, p.context, 0);
      global.toast('Chaîne précédente : ' + p.item.name);
      return;
    }
    if (k.indexOf('digit') === 0) return this.typeDigit(k.slice(5));
  };

  PlayerScreen.prototype.vodKey = function (k) {
    if (this.stillOn) {
      if (k === 'enter' || k === 'play' || k === 'playpause') return this.continueWatching();
      if (k === 'back' || k === 'stop') { this.stillOn = null; return App.pop(); }
      return;
    }
    if (this.nextCardOn) {
      if (k === 'enter') return this.goNext();
      if (k === 'back') { this.nextDismissed = true; return this.hideNextCard(); }
    }
    if (k === 'back' || k === 'stop') { this.saveProgress(); return App.pop(); }
    if (k === 'playpause') return this.togglePause();
    if (k === 'play') { if (this.video.paused) this.togglePause(); return; }
    if (k === 'pause') { if (!this.video.paused) this.togglePause(); return; }
    if (k === 'rw' || k === 'ff') { this.ctrlFocus = 'bar'; this.paintControls(); return this.seek(k === 'ff' ? 60 : -60); }
    if (k === 'chup') return this.goNext();
    if (k === 'chdown') return this.goPrev();
    var osdOn = this.el.className.indexOf('osd-on') !== -1;
    // bouton « Passer l'intro » affiché : OK le déclenche (comme sur Crunchyroll), JAUNE aussi
    if (this.skipSeg && (k === 'yellow' || (k === 'enter' && !osdOn))) return this.doSkip();
    if (!osdOn) {
      // bandeau masqué : OK = pause, ◀▶ = reculer / avancer de 10 s, ▲▼ = afficher les commandes
      if (k === 'enter') { this.ctrlFocus = 'pause'; this.paintControls(); return this.togglePause(); }
      if (k === 'left' || k === 'right') { this.ctrlFocus = 'bar'; this.paintControls(); return this.seek(k === 'right' ? 10 : -10); }
      if (k === 'up' || k === 'down' || k === 'info') { this.ctrlFocus = 'pause'; this.paintControls(); return this.keepOsd(); }
      return;
    }
    if (this.ctrlFocus === 'bar') {
      // sur la barre de lecture
      if (k === 'left' || k === 'right') return this.seek(k === 'right' ? 10 : -10);
      if (k === 'enter') return this.togglePause();
      if (k === 'down') this.ctrlFocus = 'pause';
    } else {
      // sur les boutons
      if (k === 'left') this.moveControl(-1);
      else if (k === 'right') this.moveControl(1);
      else if (k === 'up') this.ctrlFocus = 'bar';
      else if (k === 'enter') {
        var id = this.ctrlFocus;
        for (var i = 0; i < this.ctrls.length; i++) if (this.ctrls[i].id === id) { this.ctrls[i].action(); break; }
        if (id === 'prev' || id === 'next' || id === 'audio') return;
      }
    }
    this.paintControls();
    this.keepOsd();
  };;

  // =============================================================== audio et sous-titres

  var LANGS = {
    fr: 'Français', en: 'Anglais', es: 'Espagnol', de: 'Allemand', it: 'Italien', pt: 'Portugais', ar: 'Arabe',
    ja: 'Japonais', tr: 'Turc', nl: 'Néerlandais', pl: 'Polonais', ru: 'Russe', zh: 'Chinois', ko: 'Coréen',
    hi: 'Hindi', el: 'Grec', ro: 'Roumain', sv: 'Suédois', da: 'Danois', no: 'Norvégien', fi: 'Finnois', he: 'Hébreu'
  };
  var ISO3 = {
    fre: 'fr', fra: 'fr', eng: 'en', spa: 'es', ger: 'de', deu: 'de', ita: 'it', por: 'pt', ara: 'ar', jpn: 'ja',
    tur: 'tr', dut: 'nl', nld: 'nl', pol: 'pl', rus: 'ru', chi: 'zh', zho: 'zh', kor: 'ko', hin: 'hi', gre: 'el',
    ell: 'el', rum: 'ro', ron: 'ro', swe: 'sv', dan: 'da', nor: 'no', fin: 'fi', heb: 'he'
  };
  function langCode(l) {
    l = String(l || '').toLowerCase().split(/[-_]/)[0];
    return ISO3[l] || l;
  }
  function trackLabel(t, i, kind) {
    var code = langCode(t.language);
    var name = LANGS[code] || (t.language ? String(t.language).toUpperCase() : '');
    var extra = t.label && t.label.toLowerCase() !== String(t.language).toLowerCase() && t.label !== name ? t.label : '';
    if (name && extra) return name + ' — ' + extra;
    return name || extra || (kind === 'audio' ? 'Piste audio ' : 'Sous-titres ') + (i + 1);
  }

  // Pistes disponibles : {audio: [...], subs: [...]}
  PlayerScreen.prototype.tracks = function () {
    var v = this.video, audio = [], subs = [], i;
    var at = v.audioTracks;
    if (at && at.length) for (i = 0; i < at.length; i++) audio.push({ i: i, label: trackLabel(at[i], i, 'audio'), on: !!at[i].enabled, lang: langCode(at[i].language) });
    var tt = v.textTracks;
    if (tt && tt.length) {
      for (i = 0; i < tt.length; i++) {
        var k = tt[i].kind;
        if (k && k !== 'subtitles' && k !== 'captions') continue;
        subs.push({ i: i, label: trackLabel(tt[i], i, 'sub'), on: tt[i] === this.subTrack, lang: langCode(tt[i].language) });
      }
    }
    var self = this;
    U.each(this.extList || [], function (x, k) {
      subs.push({ ext: k, label: x.label, on: self.extOn === k, lang: x.lang });
    });
    return { audio: audio, subs: subs };
  };

  PlayerScreen.prototype.setAudio = function (idx) {
    var at = this.video.audioTracks;
    if (!at || !at[idx]) return;
    for (var i = 0; i < at.length; i++) at[i].enabled = i === idx;
  };

  // Choix fait à la main : retenu pour toutes les vidéos, et en priorité pour cette série.
  PlayerScreen.prototype.saveTrackPref = function (prefs) {
    global.Settings.set(prefs);
    if (this.item && this.item.kind === 'episode' && this.item.seriesRef) UserData.setTrackPrefs(this.item.seriesRef, prefs);
  };

  // Sous-titres : on lit les répliques nous-mêmes et on les affiche (idx = null : désactivés).
  PlayerScreen.prototype.setSubTrack = function (track) {
    var self = this;
    var tt = this.video.textTracks;
    if (tt) for (var i = 0; i < tt.length; i++) if (tt[i] !== track) { try { tt[i].mode = 'disabled'; } catch (e) { /* rien */ } }
    if (this.subTrack && this.subHandler) {
      try { this.subTrack.removeEventListener('cuechange', this.subHandler); } catch (e2) { /* rien */ }
    }
    this.subTrack = track || null;
    this.subBox.textContent = '';
    this.extCues = null;
    this.extOn = null;
    if (!track) return;
    try { track.mode = 'hidden'; } catch (e3) { /* rien */ }
    this.subHandler = function () { self.showCues(); };
    track.addEventListener('cuechange', this.subHandler);
    this.showCues();
  };

  PlayerScreen.prototype.showCues = function () {
    var t = this.subTrack, out = [];
    var cues = t && t.activeCues;
    if (cues) for (var i = 0; i < cues.length; i++) out.push(String(cues[i].text || '').replace(/<[^>]+>/g, '').replace(/\{[^}]*\}/g, ''));
    this.subBox.textContent = out.join('\n');
    this.subBox.style.display = out.length ? 'block' : 'none';
  };

  // ------------------------------------------------ sous-titres trouvés sur internet (OpenSubtitles)
  var LANG_NAMES = { fre: 'Français', eng: 'Anglais', spa: 'Espagnol', ger: 'Allemand', ita: 'Italien', por: 'Portugais' };

  // Lit un fichier SRT ou WebVTT : [{s, e, text}] (secondes)
  function parseSubs(text) {
    var out = [], blocks = String(text || '').replace(/\r/g, '').replace(/^\uFEFF/, '').split(/\n\s*\n/);
    function t(v) {
      var m = /(?:(\d+):)?(\d{1,2}):(\d{2})[,.](\d{1,3})/.exec(v);
      if (!m) return NaN;
      return (+m[1] || 0) * 3600 + (+m[2]) * 60 + (+m[3]) + (+((m[4] + '00').slice(0, 3))) / 1000;
    }
    U.each(blocks, function (b) {
      var lines = b.split('\n'), i = 0;
      while (i < lines.length && lines[i].indexOf('-->') === -1) i++;
      if (i >= lines.length) return;
      var parts = lines[i].split('-->'), s = t(parts[0]), e = t(parts[1]);
      var txt = lines.slice(i + 1).join('\n').replace(/<[^>]+>/g, '').replace(/\{[^}]*\}/g, '').trim();
      if (!isNaN(s) && !isNaN(e) && txt) out.push({ s: s, e: e, text: txt });
    });
    out.sort(function (a, b) { return a.s - b.s; });
    return out;
  }
  PlayerScreen.parseSubs = parseSubs;

  // Recherche les sous-titres de la vidéo sur internet (want : langue à activer dès qu'ils sont trouvés)
  PlayerScreen.prototype.searchExt = function (want) {
    var self = this, it = this.item;
    if (this.isLive() || !global.Net.hasService || this.extState === 'loading' || this.extState === 'done') {
      if (want && this.extState === 'done') this.autoExt(want);
      return;
    }
    var isEp = it.kind === 'episode';
    var s = isEp && it.seriesRef && global.Library.byId(it.seriesRef);
    var raw = isEp ? ((s && s.name) || it.seriesName || '') : (it.name || '');
    var ym = /\b(19\d\d|20\d\d)\b/.exec(raw + ' ' + (it.year || (s && s.year) || ''));
    var name = global.Skip ? global.Skip.cleanName(raw) : raw;
    var token = this.extToken = {};
    this.extState = 'loading';
    this.extWant = want || this.extWant || '';
    if (this.tracksOpen) this.renderTracks();
    global.Net.api('/subs/search', { type: isEp ? 'series' : 'movie', name: name, year: ym ? ym[1] : '', season: it.season || '', episode: it.episode || '', langs: 'fre,eng' }, function (err, d) {
      if (token !== self.extToken) return;
      self.extState = 'done';
      var list = [], seen = {};
      var all = (!err && d && d.list) || [];
      // par langue : version « passages en langue étrangère » d'abord, puis 2 versions complètes au plus
      U.each(['fre', 'eng'], function (lg) {
        var mine = all.filter(function (x) { return x.lang === lg; });
        mine.sort(function (a, b) { return (a.hi ? 1 : 0) - (b.hi ? 1 : 0); });
        var forced = U.find(mine, function (x) { return x.forced; });
        if (forced) list.push({ lang: lg, forced: true, url: forced.url, label: (LANG_NAMES[lg] || lg) + ' — passages en langue étrangère (internet)' });
        var n = 0;
        U.each(mine, function (x) {
          if (x.forced || n >= 2 || seen[x.url]) return;
          seen[x.url] = true; n++;
          list.push({ lang: lg, forced: false, url: x.url, label: (LANG_NAMES[lg] || lg) + ' (internet' + (n > 1 ? ', version ' + n : '') + ')' });
        });
      });
      self.extList = list;
      if (self.extWant) self.autoExt(self.extWant);
      if (self.tracksOpen) self.renderTracks();
    });
  };

  // Active automatiquement la version voulue (« fre » ou « fre-forced »)
  PlayerScreen.prototype.autoExt = function (want) {
    var forced = /-forced$/.test(want), lg = want.replace(/-forced$/, '');
    var list = this.extList || [], k;
    for (k = 0; k < list.length; k++) if (list[k].lang === lg && list[k].forced === forced) return this.loadExt(k, true);
    for (k = 0; k < list.length; k++) if (list[k].lang === lg) return this.loadExt(k, true);
  };

  PlayerScreen.prototype.loadExt = function (k, quiet) {
    var self = this, x = (this.extList || [])[k];
    if (!x) return;
    if (!quiet) global.toast('Chargement des sous-titres…');
    var token = this.extToken;
    global.Net.text(x.url, function (err, text) {
      if (token !== self.extToken) return;
      var cues = err ? [] : parseSubs(text);
      if (!cues.length) { if (!quiet) global.toast('Ces sous-titres ne se chargent pas : essaie une autre version'); return; }
      self.setSubTrack(null);
      self.extCues = cues;
      self.extOn = k;
      self.extIdx = 0;
      self.showExtCues();
      if (!quiet) global.toast('Sous-titres : ' + x.label);
      if (self.tracksOpen) self.renderTracks();
    });
  };

  PlayerScreen.prototype.showExtCues = function () {
    var cues = this.extCues, t = this.video.currentTime - (this.subOffset || 0), out = [];
    if (!cues) return;
    for (var i = 0; i < cues.length; i++) {
      if (cues[i].s > t) break;
      if (cues[i].e > t) out.push(cues[i].text);
    }
    var txt = out.join('\n');
    if (this.subBox.textContent !== txt) this.subBox.textContent = txt;
    this.subBox.style.display = out.length ? 'block' : 'none';
  };

  // Taille, fond et position des sous-titres (Réglages, ou colonne « Affichage » du panneau)
  var SUB_SIZES = [['s', 'Petite'], ['m', 'Normale'], ['l', 'Grande'], ['xl', 'Très grande']];
  var SUB_BGS = [['none', 'Aucun'], ['light', 'Léger'], ['dark', 'Sombre']];
  var SUB_POS = [['low', 'En bas'], ['high', 'Plus haut']];
  function cycle(list, cur) { for (var i = 0; i < list.length; i++) if (list[i][0] === cur) return list[(i + 1) % list.length][0]; return list[0][0]; }
  function nameOf(list, cur, def) { for (var i = 0; i < list.length; i++) if (list[i][0] === cur) return list[i][1]; return def; }
  PlayerScreen.SUB_SIZES = SUB_SIZES; PlayerScreen.SUB_BGS = SUB_BGS; PlayerScreen.SUB_POS = SUB_POS;

  PlayerScreen.prototype.applySubStyle = function () {
    var st = global.Settings.get();
    this.subBox.className = 'subtitles sub-size-' + (st.subSize || 'm') + ' sub-bg-' + (st.subBg || 'none') + ' sub-pos-' + (st.subPos || 'low');
  };

  PlayerScreen.prototype.styleItems = function () {
    var st = global.Settings.get(), off = this.subOffset || 0;
    var items = [
      { style: 'size', label: 'Taille : ' + nameOf(SUB_SIZES, st.subSize || 'm', 'Normale') },
      { style: 'bg', label: 'Fond : ' + nameOf(SUB_BGS, st.subBg || 'none', 'Aucun') },
      { style: 'pos', label: 'Position : ' + nameOf(SUB_POS, st.subPos || 'low', 'En bas') }
    ];
    if (this.extCues) {
      items.push({ style: 'later', label: 'Sous-titres trop tôt : retarder (' + (off > 0 ? '+' : '') + off.toFixed(1).replace('.', ',') + ' s)' });
      items.push({ style: 'sooner', label: 'Sous-titres trop tard : avancer' });
    }
    return items;
  };

  PlayerScreen.prototype.pickStyle = function (it) {
    var st = global.Settings.get();
    if (it.style === 'size') global.Settings.set({ subSize: cycle(SUB_SIZES, st.subSize || 'm') });
    else if (it.style === 'bg') global.Settings.set({ subBg: cycle(SUB_BGS, st.subBg || 'none') });
    else if (it.style === 'pos') global.Settings.set({ subPos: cycle(SUB_POS, st.subPos || 'low') });
    else if (it.style === 'later' || it.style === 'sooner') {
      this.subOffset = Math.round(((this.subOffset || 0) + (it.style === 'later' ? 0.5 : -0.5)) * 10) / 10;
      if (this.item.seriesRef) UserData.setTrackPrefs(this.item.seriesRef, { subOffset: this.subOffset });
      this.showExtCues();
    }
    this.applySubStyle();
  };

  // Rappelle les derniers choix (langue audio, sous-titres) sur chaque nouvelle vidéo.
  PlayerScreen.prototype.applyTrackPrefs = function () {
    var st = U.extend({}, global.Settings.get()), tr = this.tracks(), i;
    var sp = this.item && this.item.seriesRef ? UserData.trackPrefs(this.item.seriesRef) : null;
    if (sp) {
      if (sp.audioLang !== undefined) st.audioLang = sp.audioLang;
      if (sp.subLang !== undefined) st.subLang = sp.subLang;
    }
    if (!this.prefsApplied.audio && st.audioLang && tr.audio.length > 1) {
      for (i = 0; i < tr.audio.length; i++) {
        if (tr.audio[i].lang === st.audioLang) { if (!tr.audio[i].on) this.setAudio(tr.audio[i].i); this.prefsApplied.audio = true; break; }
      }
    }
    if (!this.prefsApplied.sub && st.subLang && st.subLang !== 'off' && tr.subs.length) {
      for (i = 0; i < tr.subs.length; i++) {
        if (tr.subs[i].lang === st.subLang) { this.setSubTrack(this.video.textTracks[tr.subs[i].i]); this.prefsApplied.sub = true; break; }
      }
    }
  };

  PlayerScreen.prototype.trackButton = function () {
    var self = this;
    var b = U.el('div', 'osd-btn', '◫  Audio et sous-titres');
    U.pointer(b, null, function () { self.openTracks(); });
    return b;
  };

  PlayerScreen.prototype.openTracks = function () {
    if (this.listOpen) this.closeList();
    if (!this.isLive()) this.searchExt();
    var tr = this.tracks();
    this.tracksOpen = true;
    this.tcol = tr.audio.length > 1 ? 0 : 1;
    this.trow = [0, 0, 0];
    for (var i = 0; i < tr.audio.length; i++) if (tr.audio[i].on) this.trow[0] = i;
    for (var j = 0; j < tr.subs.length; j++) if (tr.subs[j].on) this.trow[1] = j + 1;
    this.el.classList.add('tracks-on');
    this.showOsd(false);
    this.renderTracks();
  };

  PlayerScreen.prototype.closeTracks = function () {
    this.tracksOpen = false;
    this.el.classList.remove('tracks-on');
    this.showOsd(true);
  };

  PlayerScreen.prototype.renderTracks = function () {
    var self = this, tr = this.tracks();
    U.clear(this.trackBox);
    var cols = U.el('div', 'track-cols');
    function column(ci, title, items, empty) {
      var c = U.el('div', 'track-col');
      c.appendChild(U.el('div', 'track-title', title));
      if (!items.length) c.appendChild(U.el('div', 'track-empty', empty));
      U.each(items, function (it, r) {
        var e = U.el('div', 'track-item' + (it.on ? ' on' : '') + (self.tcol === ci && self.trow[ci] === r ? ' focus' : ''), (it.on ? '✓  ' : '') + it.label);
        U.pointer(e, function () {
          if (self.tcol === ci && self.trow[ci] === r) return;
          self.tcol = ci; self.trow[ci] = r; self.renderTracks();
        }, function () { self.tcol = ci; self.trow[ci] = r; self.pickTrack(); });
        c.appendChild(e);
      });
      cols.appendChild(c);
    }
    var audio = tr.audio;
    if (audio.length < 2) audio = []; // une seule langue : rien à choisir
    column(0, 'Audio', audio, 'Une seule langue dans cette vidéo');
    var subs = [{ i: -1, label: 'Désactivés', on: !this.subTrack && !this.extCues }].concat(tr.subs);
    if (!this.isLive()) {
      if (this.extState === 'loading') subs.push({ none: true, label: 'Recherche sur internet…' });
      else if (this.extState === 'done' && !(this.extList || []).length) subs.push({ none: true, label: 'Rien trouvé sur internet pour cette vidéo' });
      else if (!this.extState && !global.Net.hasService) subs.push({ none: true, label: 'Recherche sur internet indisponible' });
    }
    column(1, 'Sous-titres', subs.length > 1 ? subs : [], 'Aucun sous-titre dans cette vidéo');
    var styles = this.styleItems();
    column(2, 'Affichage', styles, '');
    this.trackBox.appendChild(cols);
    this.trackBox.appendChild(U.el('div', 'track-keys', '◀▶  Changer de colonne     OK  Choisir     RETOUR  Fermer'));
    this.trackData = { audio: audio, subs: subs.length > 1 ? subs : [], styles: styles };
  };

  PlayerScreen.prototype.pickTrack = function () {
    var d = this.trackData;
    if (this.tcol === 0) {
      var a = d.audio[this.trow[0]];
      if (a && this.video.audioTracks && this.video.audioTracks.length > 1) { this.setAudio(a.i); this.saveTrackPref({ audioLang: langCode(this.video.audioTracks[a.i].language) || '' }); global.toast('Audio : ' + a.label); }
    } else if (this.tcol === 2) {
      var stI = d.styles[this.trow[2]];
      if (stI) this.pickStyle(stI);
    } else {
      var sItem = d.subs[this.trow[1]];
      if (!sItem || sItem.none) return;
      if (sItem.ext !== undefined) {
        var ex = this.extList[sItem.ext];
        this.loadExt(sItem.ext);
        if (this.item.seriesRef) UserData.setTrackPrefs(this.item.seriesRef, { extSub: ex.lang + (ex.forced ? '-forced' : ''), subLang: 'off' });
        return;
      }
      if (this.item.seriesRef) UserData.setTrackPrefs(this.item.seriesRef, { extSub: '' });
      if (sItem.i < 0) { this.setSubTrack(null); this.saveTrackPref({ subLang: 'off' }); global.toast('Sous-titres désactivés'); }
      else {
        this.setSubTrack(this.video.textTracks[sItem.i]);
        this.saveTrackPref({ subLang: langCode(this.video.textTracks[sItem.i].language) || 'off' });
        global.toast('Sous-titres : ' + sItem.label);
      }
    }
    this.renderTracks();
  };

  PlayerScreen.prototype.tracksKey = function (k) {
    var d = this.trackData || { audio: [], subs: [] };
    var len = [d.audio.length, d.subs.length, (d.styles || []).length];
    if (k === 'back' || k === 'green' || k === 'stop') return this.closeTracks();
    if (k === 'left') { var lc = this.tcol - 1; while (lc >= 0 && !len[lc]) lc--; if (lc >= 0) this.tcol = lc; }
    else if (k === 'right') { var rc = this.tcol + 1; while (rc <= 2 && !len[rc]) rc++; if (rc <= 2) this.tcol = rc; }
    else if (k === 'up') this.trow[this.tcol] = Math.max(0, this.trow[this.tcol] - 1);
    else if (k === 'down') this.trow[this.tcol] = Math.min(Math.max(0, len[this.tcol] - 1), this.trow[this.tcol] + 1);
    else if (k === 'enter') return this.pickTrack();
    else if (k === 'playpause' || k === 'play' || k === 'pause') return this.isLive() ? null : this.togglePause();
    this.renderTracks();
  };

  PlayerScreen.prototype.onWheelTracks = function (k) { if (this.tracksOpen) this.tracksKey(k); };

  // pendant la lecture, les messages s'affichent en haut (pour ne pas cacher les boutons)
  PlayerScreen.prototype.onShow = function () { document.body.classList.add('playing'); };
  PlayerScreen.prototype.onHide = function () { document.body.classList.remove('playing'); };

  PlayerScreen.prototype.destroy = function () {
    document.body.classList.remove('playing');
    this.skipSegs = [];
    this.suspended = false;
    this.setSubTrack(null);
    this.saveProgress();
    clearInterval(this.saveTimer);
    clearTimeout(this.osdTimer);
    clearTimeout(this.stallTimer);
    clearTimeout(this.liveTimer);
    clearTimeout(this.digitTimer);
    clearTimeout(this.seekTimer);
    var v = this.video;
    try { v.pause(); v.removeAttribute('src'); v.load(); } catch (e) { /* rien */ }
    if (this.useAvPlay) document.documentElement.classList.remove('avplay-on');
  };

  var Player = {
    play: function (item, context, startPos) {
      if (!item || !item.url) return global.toast('Adresse du flux manquante');
      var top = App.top();
      if (top instanceof PlayerScreen) return top.load(item, context, startPos);
      var ctx = context && context.items ? { title: context.title, items: context.items } : null;
      // un film ou une chaîne ouverte depuis « Ma liste » : on zappe dans sa catégorie
      if (item.kind === 'live' && (!ctx || ctx.items.length < 2 || ctx.items[0].kind !== 'live')) {
        var g = U.find((global.Library.data && global.Library.data.liveGroups) || [], function (x) { return x.name === item.group; });
        if (g) ctx = { title: g.name, items: g.items };
      }
      App.push(new PlayerScreen(item, ctx, startPos));
    },
    Screen: PlayerScreen
  };

  global.Player = Player;
})(window);
