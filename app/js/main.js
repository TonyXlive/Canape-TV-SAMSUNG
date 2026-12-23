/* Canapé TV (LG webOS) — démarrage. */
(function (global) {
  'use strict';
  var U = global.U, App = global.App;

  // Taille de base : 16 px pour un écran de 1920 px de large (tout est en rem).
  function scale() {
    var w = global.innerWidth || 1920, h = global.innerHeight || 1080;
    var s = Math.min(w / 1920, h / 1080);
    document.documentElement.style.fontSize = (16 * s) + 'px';
  }

  var loader = {
    show: function (msg) {
      var l = U.$('#loader');
      l.style.display = 'flex';
      U.$('#loader-msg').textContent = msg || 'Chargement…';
      U.$('#loader-error').style.display = 'none';
      U.$('#loader .spinner').style.display = '';
    },
    hide: function () { U.$('#loader').style.display = 'none'; },
    error: function (msg) {
      U.$('#loader-msg').textContent = 'Le chargement a échoué';
      var e = U.$('#loader-error');
      e.style.display = 'block';
      U.$('#loader .spinner').style.display = 'none';
      U.$('#loader-error-text').textContent = msg;
    }
  };

  var Main = {
    // L'appli reste souvent en veille sur la TV : à chaque retour, on regarde si le site a une version
    // plus récente et on recharge (sauf pendant une vidéo, on attendra le prochain retour).
    checkUpdate: function () {
      if (global.CANAPE_NO_REMOTE || !global.XMLHttpRequest) return;
      var cur = (global.CANAPE_CODE && +global.CANAPE_CODE.build) || +global.CANAPE_BUILD || 0;
      var site = global.CANAPE_TV_SITE || 'https://canape-tv-web.anthony-pra28.workers.dev/tv/';
      try {
        var x = new XMLHttpRequest();
        x.open('GET', site + 'version.json?t=' + new Date().getTime(), true);
        x.timeout = 5000;
        x.onload = function () {
          var v = null;
          try { v = x.status === 200 ? JSON.parse(x.responseText) : null; } catch (e) { return; }
          if (!v || !(+v.build > cur)) return;
          try { if (localStorage.getItem('canape.tvBad') === String(v.build)) return; } catch (e) { /* rien */ }
          var top = global.App && global.App.top();
          if (top && global.Player && top instanceof global.Player.Screen) return;
          if (global.Backup) try { global.Backup.save(); } catch (e) { /* rien */ }
          setTimeout(function () { location.reload(); }, 300);
        };
        x.send();
      } catch (e) { /* rien */ }
    },

    failed: false,

    start: function () {
      // TV installée avant l'arrivée de l'IA : son chargeur ne connaît pas ia.js, on le charge nous-mêmes
      if (!global.Ai && global.CANAPE_CODE && global.CANAPE_CODE.from === 'site' && document.body) {
        var ia = document.createElement('script');
        ia.src = (global.CANAPE_TV_SITE || 'https://canape-tv-web.anthony-pra28.workers.dev/tv/') + 'js/ia.js?v=' + global.CANAPE_CODE.build;
        ia.onload = function () { var top = global.App && global.App.top(); if (top && top.refresh && top instanceof global.Screens.Browse) top.refresh(); };
        document.body.appendChild(ia);
      }
      // TV ancienne (navigateur d'avant 2020) : pas de flou d'ambiance, trop lourd pour elle
      var cv = (navigator.userAgent.match(/Chrome\/(\d+)/) || [0, 0])[1];
      if (+cv && +cv < 79 && document.body) document.body.className += ' lite';
      // pour le chargeur de index.html : cette version démarre bien
      setTimeout(function () { global.CANAPE_STARTED = true; }, 0);
      scale();
      global.addEventListener('resize', scale);
      App.root = U.$('#app');
      document.addEventListener('keydown', function (e) { App.key(e); });
      App.initPointer();
      // boutons de l'écran d'erreur, utilisables aussi avec le pointeur
      var retry = U.$('#loader-retry'), edit = U.$('#loader-edit');
      U.pointer(retry, null, function () { Main.failedKey('enter'); });
      U.pointer(edit, null, function () { Main.failedKey('down'); });
      retry.__ptAlways = true;
      edit.__ptAlways = true;
      // bouton Accueil de la TV : on met la lecture en pause, et on reprend au retour
      // icône de l'appli choisie alors qu'elle tournait déjà en arrière-plan
      document.addEventListener('webOSRelaunch', function (e) {
        Main.renewDevMode();
        Main.syncNow();
        Main.checkUpdate();
        // ouverte depuis l'écran d'accueil de la TV avec une série à reprendre
        var prm = (e && e.detail) || Main.readLaunchParams();
        if (prm && prm.open) Main.handleLaunch(prm);
      });
      Main.pendingLaunch = Main.readLaunchParams();
      global.Platform.onVisibility(function (visible) {
        // La TV garde souvent l'appli en veille au lieu de la relancer : on prolonge aussi au retour
        if (visible) { Main.renewDevMode(); Main.syncNow(); Main.checkUpdate(); global.Epg.refresh(); }
        else {
          Main.syncNow();
          if (global.Backup) global.Backup.save();
          if (global.HomeFeed) global.HomeFeed.push();
        }
        var top = App.top();
        if (!top) return;
        if (!visible && top.suspend) top.suspend();
        if (visible && top.resume) top.resume();
      });
      loader.show('Démarrage…');
      global.Net.detect(function () {
        // appli réinstallée (mode développeur expiré, par exemple) : on remet la sauvegarde
        if (!global.Profiles.list().length && global.Net.hasService && !Main.restoreTried) {
          Main.restoreTried = true;
          return global.Backup.load(function (b) {
            if (b && global.Backup.hasProfiles(b)) {
              global.Backup.restore(b);
              global.toast('Sauvegarde restaurée : playlists, listes et progression');
            } else Main.waitRestore();
            Main.afterDetect();
          });
        }
        Main.afterDetect();
      });
    },

    // Appli toute neuve : le script de l'ordinateur peut renvoyer la sauvegarde juste après l'installation.
    // On la guette pendant 3 minutes (tant que rien n'a été saisi).
    waitRestore: function () {
      var tries = 0;
      var timer = setInterval(function () {
        if (++tries > 60 || global.Profiles.list().length) return clearInterval(timer);
        global.Backup.load(function (b) {
          if (!b || !global.Backup.hasProfiles(b) || global.Profiles.list().length) return;
          clearInterval(timer);
          global.Backup.restore(b);
          global.toast('Sauvegarde restaurée : playlists, listes et progression');
          Main.reload(false);
        });
      }, global.RESTORE_POLL || 3000);
    },

    afterDetect: function () {
      (function () {
        var DevMode = global.DevMode;
        // appli laissée ouverte longtemps : on prolonge aussi toutes les 3 heures
        setInterval(Main.renewDevMode, 3 * 3600 * 1000);
        // sauvegarde : 20 s après l'ouverture, puis toutes les 15 minutes (seulement si quelque chose a changé)
        setTimeout(function () { global.Backup.save(); }, global.BACKUP_DELAY !== undefined ? global.BACKUP_DELAY : 20000);
        setInterval(function () { global.Backup.save(); }, 15 * 60 * 1000);

        // À chaque ouverture : le mode développeur est prolongé sans rien afficher.
        // Si ça ne passe pas pendant une semaine, on utilise l'appli Developer Mode (bouton EXTEND).
        if (DevMode && DevMode.due()) {
          loader.show('Prolongation du mode développeur…');
          return DevMode.renew(function (ok) {
            if (ok) return Main.reload(false);
            loader.show('Prolongation automatique du mode développeur…');
            DevMode.extend(function () { setTimeout(function () { Main.reload(false); }, 600); });
          });
        }
        if (DevMode) DevMode.renew();
        Main.reload(false);
      })();
    },

    readLaunchParams: function () {
      var p = global.PalmSystem && global.PalmSystem.launchParams;
      if (!p) return null;
      if (typeof p === 'string') { try { p = JSON.parse(p); } catch (e) { return null; } }
      return p;
    },

    // Ouverture demandée par l'écran d'accueil : { open: 'series' | 'movie', id, viewer }
    handleLaunch: function (prm) {
      var V = global.Viewers;
      if (prm.viewer && V && V.list().some(function (v) { return v.id === prm.viewer; })) {
        V.setActive(prm.viewer);
        Main.viewerChosen = true;
      }
      var top = App.top();
      // appli pas encore prête (chargement, « Qui regarde ? ») : ce sera fait à l'ouverture de l'accueil
      if (!global.Library.data || !top || /editor|who/.test(top.el.className)) {
        Main.pendingLaunch = prm;
        if (top && /who/.test(top.el.className)) Main.openHome();
        return;
      }
      var it = global.Library.byId(prm.id);
      if (!it) return global.toast('Titre introuvable dans la playlist');
      while (App.stack.length > 1) App.pop();
      if (!(App.top() instanceof global.Screens.Browse)) App.reset(new global.Screens.Browse());
      if (it.kind === 'series') return App.push(new global.Screens.SeriesScreen(it, null, true));
      if (it.kind === 'movie') {
        var p = global.UserData.getProgress(it.id);
        return global.Player.play(it, null, p ? p.pos : 0);
      }
      global.Screens.openItem(it);
    },

    // Prolongation discrète du mode développeur (au plus une fois toutes les 20 minutes)
    renewDevMode: function () {
      var DevMode = global.DevMode;
      if (!DevMode || !global.Net.hasService) return;
      if (Date.now() - global.U.store.get('devmodeExtended', 0) < 20 * 60 * 1000) return;
      DevMode.renew();
    },

    // force : télécharger à nouveau la playlist (au lieu de celle gardée en mémoire)
    reload: function (force) {
      var profile = global.Profiles.active();
      Main.setFailed(false);
      if (!profile) {
        loader.hide();
        App.reset(new global.Screens.EditorScreen(null, true));
        return;
      }
      global.Profiles.setActive(profile.id);
      while (App.stack.length) App.pop();
      loader.show('Chargement de « ' + profile.name + ' »…');
      global.Library.load(profile, function (msg) { loader.show(msg); }, function (err) {
        if (err) {
          Main.setFailed(true);
          loader.error(err.message + (global.Net.hasService ? '' : ' — sans le service de la TV, certains fournisseurs refusent la connexion.'));
          return;
        }
        loader.hide();
        global.Epg.start();
        // plusieurs profils dans la maison : « Qui regarde ? » à l'ouverture
        if (global.Viewers.list().length > 1 && !Main.viewerChosen) {
          try { global.UserData.settleAll(function (it) { return global.Skip && global.Skip.isAnime(it); }); } catch (e0) { /* rien */ }
          return App.reset(new global.WhoScreen(true, function () {
            Main.viewerChosen = true;
            Main.openHome();
          }));
        }
        return Main.openHome();
      }, { force: force === true });
    },

    // Accueil (après le choix du profil)
    openHome: function () {
      (function () {
        // épisodes finis mais restés « à reprendre » (fin d'animé, épisode suivant déjà lancé)
        try { global.UserData.settleAll(function (it) { return global.Skip && global.Skip.isAnime(it); }); } catch (e) { /* rien */ }
        App.reset(new global.Screens.Browse());
        Main.checkNewEpisodes();
        Main.warnExpiry();
      Main.startExtras();
      // les plus regardés en ce moment (rangées « en vedette »)
      if (global.Featured) setTimeout(function () {
        global.Featured.load(function (err, changed) {
          var top = App.top();
          if (changed && top && top instanceof global.Screens.Browse && top.refresh) top.refresh();
        });
      }, global.FEAT_DELAY !== undefined ? global.FEAT_DELAY : 1500);
        Main.startSync();
        setTimeout(function () { if (global.HomeFeed) global.HomeFeed.push(); }, 2500);
        if (Main.pendingLaunch && Main.pendingLaunch.open) { var pl = Main.pendingLaunch; Main.pendingLaunch = null; Main.handleLaunch(pl); }
      })();
    },

    // Abonnement bientôt terminé : un message par jour, pendant la dernière semaine
    warnExpiry: function () {
      var acc = global.Library.data && global.Library.data.account;
      if (!acc || !acc.expires) return;
      var left = acc.expires - Date.now(), today = U.dayMonth(Date.now());
      if (left > 7 * 86400000 || U.store.get('expiryWarned', '') === today) return;
      U.store.set('expiryWarned', today);
      var days = Math.ceil(left / 86400000);
      setTimeout(function () {
        global.toast(left <= 0 ? 'Ton abonnement IPTV a expiré le ' + U.dayMonth(acc.expires)
          : 'Ton abonnement IPTV se termine ' + (days <= 1 ? 'demain au plus tard' : 'dans ' + days + ' jours') + ' (' + U.dayMonth(acc.expires) + ')');
      }, 1500);
    },

    // Synchronisation avec le téléphone et le site (si elle est réglée)
    startSync: function () {
      var Sync = global.Sync;
      if (!Sync) return;
      Sync.fromService(function () {
        Sync.start(Main.onSynced);
      });
      // réglage envoyé par l'ordinateur pendant que l'appli est déjà ouverte : on le prend dans la minute
      clearInterval(Main.syncCfgTimer);
      Main.syncCfgTimer = setInterval(function () {
        Sync.fromService(function (fresh) { if (fresh) Sync.start(Main.onSynced); });
      }, global.SYNC_CFG_EVERY || 30000);
    },
    // au retour sur l'appli : nouveau réglage envoyé par l'ordinateur ? puis on synchronise
    syncNow: function () {
      var Sync = global.Sync;
      if (!Sync) return;
      Sync.fromService(function (fresh) {
        if (fresh) return Sync.start(Main.onSynced);
        if (Sync.enabled()) Sync.run(function (err, changed) { if (changed) Main.onSynced(); });
      });
    },
    // des nouvelles d'un autre appareil : l'accueil se met à jour (sauf pendant la lecture)
    onSynced: function () {
      try { global.UserData.settleAll(function (it) { return global.Skip && global.Skip.isAnime(it); }); } catch (e) { /* rien */ }
      var top = App.top();
      if (top && top instanceof global.Screens.Browse && top.refresh) top.refresh();
      if (global.HomeFeed) global.HomeFeed.push();
    },

    // TV : écoute les demandes « Regarder sur la TV » du téléphone ; téléphone : avancement des téléchargements
    startExtras: function () {
      clearInterval(Main.extrasTimer);
      var tv = global.Net.mode === 'http' || global.Net.mode === 'luna', n = 0;
      Main.extrasTimer = setInterval(function () {
        if (global.document.hidden) return;
        n++;
        if (tv && global.Cast) global.Cast.poll(function (c) { global.Cast.play(c); });
        if (global.Downloads && global.Downloads.available() && n % 2 === 0) global.Downloads.refresh(function (changed) {
          var top = App.top();
          if (changed && top && top instanceof global.Screens.Browse && top.refresh) top.refresh();
        });
      }, global.EXTRAS_EVERY || 5000);
    },

    // Quelques secondes après l'ouverture : les séries suivies ont-elles de nouveaux épisodes ?
    checkNewEpisodes: function () {
      clearTimeout(Main.neTimer);
      Main.neTimer = setTimeout(function () {
        global.NewEpisodes.check(function (found) {
          var top = App.top();
          if (found && top && top instanceof global.Screens.Browse) top.refresh();
        }, { pause: function () { var t = App.top(); return !!(t && t.video); } });
      }, global.NE_DELAY !== undefined ? global.NE_DELAY : 6000);
    },

    setFailed: function (on) {
      Main.failed = on;
      App.interceptor = on ? Main.failedKey : null;
    },

    // Écran d'erreur : OK pour réessayer, ▼ / ROUGE / BLEU pour modifier la playlist, RETOUR pour quitter.
    failedKey: function (k, e) {
      if (e && e.preventDefault) e.preventDefault();
      if (App.modal) return App.modal.onKey(k, e);
      if (k === 'enter') Main.reload();
      else if (k === 'red' || k === 'down' || k === 'blue') {
        Main.setFailed(false);
        loader.hide();
        App.reset(new global.Screens.EditorScreen(global.Profiles.active(), false));
      } else if (k === 'back') global.Screens.askExit();
    }
  };

  global.Main = Main;
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', Main.start);
  else Main.start();
})(window);
