/* Canapé TV (LG webOS) — profils de la maison : « Qui regarde ? », ajout, renommage, suppression.
   Chaque profil a sa propre liste, sa progression et ses séries à reprendre. */
(function (global) {
  'use strict';
  var U = global.U, App = global.App, Viewers = global.Viewers;

  // ------------------------------------------------ petite fenêtre pour taper un prénom
  function NameDialog(title, initial, onDone, opts) {
    opts = opts || {};
    var self = this;
    this.onDone = onDone;
    this.zone = 'input';
    this.bi = 0;
    this.el = U.el('div', 'modal');
    var box = U.el('div', 'modal-box');
    box.appendChild(U.el('div', 'modal-title', title));
    box.appendChild(U.el('div', 'modal-text', 'OK pour ouvrir le clavier, puis ▼ pour valider.'));
    this.input = document.createElement('input');
    this.input.type = 'text';
    this.input.className = 'name-input';
    this.input.maxLength = opts.max || 16;
    this.input.value = initial || '';
    this.input.setAttribute('autocomplete', 'off');
    box.appendChild(this.input);
    U.pointer(this.input, function () { self.zone = 'input'; self.paint(); }, function () { self.input.focus(); });
    // touche OK du clavier de la TV : on valide directement
    this.input.addEventListener('keydown', function (e) {
      if (e.keyCode === 13) { setTimeout(function () { self.validate(); }, 0); }
    });
    var btns = U.el('div', 'modal-buttons');
    this.btns = ['Valider', 'Annuler'].map(function (l, i) {
      var b = U.el('div', 'btn', l);
      U.pointer(b, function () { self.zone = 'buttons'; self.bi = i; self.paint(); }, function () { self.zone = 'buttons'; self.bi = i; self.onKey('enter'); });
      btns.appendChild(b);
      return b;
    });
    box.appendChild(btns);
    this.el.appendChild(box);
    this.paint();
  }
  NameDialog.prototype.paint = function () {
    this.input.className = 'name-input' + (this.zone === 'input' ? ' focus' : '');
    for (var i = 0; i < this.btns.length; i++) this.btns[i].className = 'btn' + (this.zone === 'buttons' && this.bi === i ? ' focus' : '');
  };
  NameDialog.prototype.close = function () {
    App.modal = null;
    try { this.input.blur(); } catch (e) { /* rien */ }
    if (this.el.parentNode) this.el.parentNode.removeChild(this.el);
  };
  NameDialog.prototype.validate = function () {
    var v = String(this.input.value || '').replace(/\s+/g, ' ').trim();
    if (!v) { global.toast('Tape quelque chose'); return; }
    this.close();
    this.onDone(v);
  };
  NameDialog.prototype.onKey = function (k) {
    if (k === 'back') return this.close();
    if (this.zone === 'input') {
      if (k === 'enter') return this.input.focus();
      if (k === 'down') { this.zone = 'buttons'; this.bi = 0; }
    } else {
      if (k === 'up') this.zone = 'input';
      else if (k === 'left') this.bi = 0;
      else if (k === 'right') this.bi = 1;
      else if (k === 'enter') return this.bi === 0 ? this.validate() : this.close();
    }
    this.paint();
  };
  NameDialog.show = function (title, initial, onDone, opts) {
    var d = new NameDialog(title, initial, onDone, opts);
    document.body.appendChild(d.el);
    App.modal = d;
    setTimeout(function () { try { d.input.focus(); } catch (e) { /* rien */ } }, 80);
    return d;
  };

  function initial(name) { return String(name || '?').charAt(0).toUpperCase(); }

  function avatar(v, big) {
    var a = U.el('div', 'avatar' + (big ? ' big' : ''), initial(v.name));
    a.style.background = v.color || '#e5533d';
    return a;
  }

  // ------------------------------------------------ « Qui regarde ? »
  // atStart : au démarrage de l'appli (RETOUR propose alors de quitter)
  function WhoScreen(atStart, onDone) {
    this.atStart = atStart;
    this.onDone = onDone;
    this.el = U.el('div', 'screen who');
    this.i = 0;
    var cur = Viewers.activeId(), l = Viewers.list();
    for (var k = 0; k < l.length; k++) if (l[k].id === cur) this.i = k;
    this.build();
  }

  WhoScreen.prototype.build = function () {
    var self = this;
    U.clear(this.el);
    this.el.appendChild(U.el('div', 'brand who-brand', 'canapé'));
    this.el.appendChild(U.el('div', 'who-title', 'Qui regarde ?'));
    var row = U.el('div', 'who-row');
    var list = Viewers.list();
    this.items = list.map(function (v) { return { v: v }; });
    if (list.length < 6) this.items.push({ add: true });
    this.tiles = this.items.map(function (it, i) {
      var t = U.el('div', 'who-tile');
      if (it.add) {
        var plus = U.el('div', 'avatar big add', '+');
        t.appendChild(plus);
        t.appendChild(U.el('div', 'who-name', 'Ajouter'));
      } else {
        t.appendChild(avatar(it.v, true));
        t.appendChild(U.el('div', 'who-name', it.v.name));
        if (it.v.kids) t.appendChild(U.el('div', 'who-kids', 'Enfant'));
      }
      U.pointer(t, function () { if (self.i !== i) { self.i = i; self.paint(); } }, function () { self.i = i; self.choose(); });
      row.appendChild(t);
      return t;
    });
    this.el.appendChild(row);
    this.el.appendChild(U.el('div', 'who-hint', '<span class="k">OK</span> Choisir &nbsp; <span class="k k-yellow"></span> Renommer ou supprimer'));
    this.el.lastChild.innerHTML = '<span class="k">OK</span> Choisir &nbsp; <span class="k k-yellow"></span> Renommer ou supprimer';
    this.i = Math.min(this.i, this.items.length - 1);
    this.paint();
  };

  WhoScreen.prototype.paint = function () {
    for (var i = 0; i < this.tiles.length; i++) this.tiles[i].className = 'who-tile' + (i === this.i ? ' focus' : '');
  };

  WhoScreen.prototype.choose = function () {
    var self = this, it = this.items[this.i];
    if (!it) return;
    if (it.add) {
      return NameDialog.show('Nouveau profil', '', function (name) {
        var v = Viewers.add(name);
        self.i = Viewers.list().length - 1;
        self.build();
        global.toast('Profil « ' + v.name + ' » ajouté');
      });
    }
    // on était sur un profil enfant : le code PIN pour passer sur un profil adulte
    var cur = Viewers.active(), pin = global.Settings.get().pin;
    if (cur && cur.kids && !it.v.kids && pin && !this.pinOk) {
      return global.PinDialog.ask('Code PIN', function (code) {
        if (code === null || code === undefined) return;
        if (code !== pin) return global.toast('Code incorrect');
        self.pinOk = true;
        self.choose();
      });
    }
    Viewers.setActive(it.v.id);
    if (this.onDone) this.onDone(it.v);
  };

  WhoScreen.prototype.manage = function () {
    var self = this, it = this.items[this.i];
    if (!it || it.add) return;
    var v = it.v;
    var buttons = [{ label: 'Annuler' }, { label: 'Renommer', action: function () {
      NameDialog.show('Renommer « ' + v.name + ' »', v.name, function (name) { Viewers.rename(v.id, name); self.build(); });
    } }];
    // profil enfant : seulement les catégories jeunesse, et le code PIN pour en sortir
    buttons.push({ label: v.kids ? 'Profil enfant : oui' : 'Profil enfant : non', action: function () {
      function apply() {
        global.Viewers.setKids(v.id, !v.kids);
        global.toast(v.kids ? 'Profil normal' : 'Profil enfant : seulement les catégories jeunesse');
        self.build();
      }
      if (v.kids || global.Settings.get().pin) return apply();
      // il faut un code PIN pour qu'un enfant ne puisse pas sortir de son profil
      global.PinDialog.ask('Choisis un code PIN (pour sortir du profil enfant)', function (code) {
        if (code === null || code === undefined) return;
        if (code.length < 4) return global.toast('Code PIN trop court');
        global.Settings.set({ pin: code });
        apply();
      });
    } });
    if (v.id !== 'main') buttons.push({ label: 'Supprimer', action: function () {
      global.Dialog.show({
        title: 'Supprimer le profil « ' + v.name + ' » ?',
        text: 'Sa liste et sa progression ne seront plus affichées.',
        buttons: [{ label: 'Annuler' }, { label: 'Supprimer', action: function () { Viewers.remove(v.id); self.i = 0; self.build(); } }],
        defaultIndex: 0
      });
    } });
    global.Dialog.show({ title: v.name, buttons: buttons, defaultIndex: 1 });
  };

  WhoScreen.prototype.onKey = function (k) {
    if (k === 'left') this.i = Math.max(0, this.i - 1);
    else if (k === 'right') this.i = Math.min(this.items.length - 1, this.i + 1);
    else if (k === 'enter') return this.choose();
    else if (k === 'yellow') return this.manage();
    else if (k === 'back') return this.atStart ? global.Screens.askExit() : App.pop();
    this.paint();
  };

  global.NameDialog = NameDialog;
  global.WhoScreen = WhoScreen;
  global.ViewerAvatar = avatar;
})(window);
