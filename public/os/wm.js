// HALO OS window manager: macOS-style title bars, snapping / tiling, free move + resize, focus, shortcuts.
// Full screen = the window has no .wm class (square, fills the desktop above the dock).
// Floating or tiled = .wm (+ data-mode) -> rounded card with a border and shadow.
(function () {
  var layer = document.getElementById('windows-layer'), W = function () { return innerWidth; }, H = function () { return innerHeight; };
  // Windows live in the area above the taskbar; tiled and floating windows never cover the dock.
  var DOCK = 52, AH = function () { return Math.max(240, H() - DOCK); };
  var Z = { left: [0, 0, .5, 1], right: [.5, 0, .5, 1], tl: [0, 0, .5, .5], tr: [.5, 0, .5, .5], bl: [0, .5, .5, .5], br: [.5, .5, .5, .5] };
  var win = function (id) { return document.getElementById('win-' + id); };
  var idOf = function (w) { return w.id.slice(4); };
  var prev = document.createElement('div'); prev.id = 'wm-preview'; document.body.appendChild(prev);

  // Keep the green button's tooltip honest: it enters full screen from a floating/tiled window and exits back to floating.
  function sync(w) {
    var b = w.querySelector('.btn-max'); if (!b) return;
    var label = w.classList.contains('wm') ? 'Enter full screen' : 'Exit full screen';
    b.title = label; b.setAttribute('aria-label', label);
  }
  function put(w, x, y, ww, hh) { w.style.left = x + 'px'; w.style.top = y + 'px'; w.style.width = ww + 'px'; w.style.height = hh + 'px'; }
  function focus(id) {
    var w = win(id); if (!w) return;
    [].forEach.call(document.querySelectorAll('.window.active'), function (o) { if (o !== w) o.classList.remove('active'); });
    w.classList.remove('minimized'); w.classList.add('active'); w.style.zIndex = ++highestZ; activeWindowId = id;
  }
  function snap(id, mode) {
    var w = win(id); if (!w) return; focus(id);
    if (mode === 'max') { w.classList.remove('wm'); delete w.dataset.mode; ['left', 'top', 'width', 'height'].forEach(function (p) { w.style.removeProperty(p); }); sync(w); return; }
    var r = Z[mode]; if (!r) return;
    w.classList.add('wm'); w.dataset.mode = mode; put(w, r[0] * W(), r[1] * AH(), r[2] * W(), r[3] * AH()); sync(w);
  }
  function float(id) { var w = win(id); if (!w) return; w.classList.add('wm'); w.dataset.mode = 'float'; put(w, W() * .15, AH() * .12, W() * .7, AH() * .72); focus(id); sync(w); }
  window.wmSnap = snap;
  window.wmFloat = float;
  window.wmToggleMax = function (id) { var w = win(id); if (!w) return; w.classList.contains('wm') ? snap(id, 'max') : float(id); };
  // Split screen helper: put this window on one half, and the most recent other window on the other half.
  window.wmSplit = function (id, side) {
    snap(id, side);
    var other = [].slice.call(document.querySelectorAll('.window:not(.minimized)')).filter(function (x) { return idOf(x) !== id; }).sort(function (a, b) { return b.style.zIndex - a.style.zIndex; })[0];
    if (other) { snap(idOf(other), side === 'left' ? 'right' : 'left'); focus(id); }
  };

  // Title-bar right-click menu: the visible home for tiling, since the traffic lights follow macOS (close / minimize / full screen).
  var menu = document.createElement('div'); menu.id = 'wm-menu'; menu.setAttribute('role', 'menu'); document.body.appendChild(menu);
  function hideMenu() { menu.style.display = 'none'; }
  function showMenu(id, x, y) {
    var w = win(id); if (!w) return;
    menu.replaceChildren();
    [['◧', 'Tile left', function () { wmSplit(id, 'left'); }], ['◨', 'Tile right', function () { wmSplit(id, 'right'); }], ['▢', 'Float', function () { float(id); }], ['⤢', 'Full screen', function () { snap(id, 'max'); }], ['—', 'Minimize', function () { minimizeWindow(id); }], ['✕', 'Close', function () { closeWindow(id); }]].forEach(function (it) {
      var b = document.createElement('button'); b.type = 'button'; b.className = 'wm-mi'; b.setAttribute('role', 'menuitem');
      var i = document.createElement('i'); i.textContent = it[0]; i.setAttribute('aria-hidden', 'true'); b.append(i, it[1]);
      b.onclick = function (e) { e.stopPropagation(); hideMenu(); it[2](); };
      menu.appendChild(b);
    });
    menu.style.display = 'block';
    menu.style.left = Math.max(8, Math.min(x, W() - menu.offsetWidth - 8)) + 'px';
    menu.style.top = Math.max(8, Math.min(y, H() - menu.offsetHeight - 60)) + 'px';
  }
  addEventListener('mousedown', function (e) { if (!e.target.closest('#wm-menu')) hideMenu(); }, true);
  addEventListener('keydown', function (e) { if (e.key === 'Escape') hideMenu(); });
  addEventListener('resize', hideMenu);

  function decorate(w) {
    if (w.dataset.wm) return; w.dataset.wm = 1; var id = idOf(w), h = w.querySelector('.win-header'); if (!h) return;
    h.ondblclick = function (ev) { if (!ev.target.closest('.win-controls')) wmToggleMax(id); };
    h.addEventListener('contextmenu', function (ev) { ev.preventDefault(); ev.stopPropagation(); focus(id); showMenu(id, ev.clientX, ev.clientY); });
    // Resize handles on all four edges and corners. They stay on full-screen and tiled windows too,
    // so dragging near any edge (even from full screen) pulls the window into a floating one and resizes it.
    ['n', 's', 'e', 'w', 'ne', 'nw', 'se', 'sw'].forEach(function (k) {
      var g = document.createElement('div'); g.className = 'wm-grip ' + k;
      g.setAttribute('aria-hidden', 'true');
      g.addEventListener('pointerdown', function (ev) { resize(ev, w, k); });
      w.appendChild(g);
    });
    sync(w);
  }
  new MutationObserver(function (m) { m.forEach(function (x) { x.addedNodes.forEach(function (n) { if (n.classList && n.classList.contains('window')) decorate(n); }); }); }).observe(layer, { childList: true });

  function zone(x, y) {
    var e = 8, c = AH() * .18;
    if (x <= e) return y <= c ? 'tl' : y >= AH() - c ? 'bl' : 'left';
    if (x >= W() - e) return y <= c ? 'tr' : y >= AH() - c ? 'br' : 'right';
    return y <= e ? 'max' : '';
  }
  function showPrev(z) { if (!z) { prev.style.display = 'none'; return; } var r = Z[z] || [0, 0, 1, 1]; prev.style.cssText = 'display:block;left:' + r[0] * W() + 'px;top:' + r[1] * AH() + 'px;width:' + r[2] * W() + 'px;height:' + r[3] * AH() + 'px'; }
  function drag(e, w) {
    var sx = e.clientX, sy = e.clientY, go = false, ox = 0, oy = 0, z = '';
    function mv(ev) {
      if (!go) {
        if (Math.hypot(ev.clientX - sx, ev.clientY - sy) < 4) return; go = true;
        document.body.classList.add('wm-dragging'); w.classList.add('moving');
        var r = w.getBoundingClientRect();
        if (!w.classList.contains('wm')) {
          // Pull a full-screen window out into a rounded floating window under the pointer.
          var fw = Math.min(W() * .7, 1100), fh = Math.min(AH() * .78, 820);
          ox = sx / W() * fw; oy = 20;
          w.classList.add('wm'); w.dataset.mode = 'float';
          put(w, Math.min(Math.max(0, sx - ox), Math.max(0, W() - fw)), Math.max(0, sy - oy), fw, fh);
        } else if (Z[w.dataset.mode]) {
          // Detach a tiled window at its current size; the pointer keeps holding the title bar.
          ox = sx - r.left; oy = Math.min(sy - r.top, 30);
          w.dataset.mode = 'float';
          put(w, r.left, r.top, Math.min(r.width, W()), r.height);
        } else {
          ox = sx - r.left; oy = sy - r.top;
          put(w, r.left, r.top, r.width, r.height);
        }
        sync(w);
      }
      w.style.left = ev.clientX - ox + 'px'; w.style.top = Math.max(0, ev.clientY - oy) + 'px';
      z = zone(ev.clientX, ev.clientY); showPrev(z);
    }
    function up() {
      removeEventListener('mousemove', mv); removeEventListener('mouseup', up);
      document.body.classList.remove('wm-dragging'); w.classList.remove('moving'); showPrev('');
      if (!go) return;
      if (z) return snap(idOf(w), z);
      // A plain move: never leave the window stranded off-screen or hidden behind the taskbar.
      var r = w.getBoundingClientRect(); if (!r.width || !r.height) return;
      put(w, Math.min(Math.max(0, r.left), Math.max(0, W() - r.width)), Math.min(Math.max(0, r.top), Math.max(0, AH() - r.height)), r.width, r.height);
    }
    addEventListener('mousemove', mv); addEventListener('mouseup', up);
  }
  DragSystem.startWinDrag = function (e, id) { if (e.button !== 0 || e.target.closest('.win-controls')) return; focus(id); drag(e, win(id)); };

  // Free resize from any edge or corner. Works from floating, tiled and full-screen windows: the first
  // movement turns the window into a floating card at its current bounds, then the dragged edge follows
  // the pointer. The window always stays inside the desktop above the dock and never gets smaller than
  // MINW x MINH. Pointer events cover mouse, pen and touch.
  function resize(e, w, dir) {
    if (e.button !== undefined && e.button !== 0) return;
    e.preventDefault(); e.stopPropagation();
    var sx = e.clientX, sy = e.clientY, r = w.getBoundingClientRect(), started = false;
    var minW = Math.min(340, W() - 32), minH = Math.min(220, AH() - 24);
    var L = r.left, T = r.top, R = r.right, B = r.bottom;
    document.body.classList.add('wm-dragging');
    focus(idOf(w));
    function mv(ev) {
      if (ev.pointerId !== undefined && e.pointerId !== undefined && ev.pointerId !== e.pointerId) return;
      var dx = ev.clientX - sx, dy = ev.clientY - sy;
      if (!started) {
        if (Math.abs(dx) < 2 && Math.abs(dy) < 2) return;
        started = true;
        w.classList.add('wm', 'moving'); w.dataset.mode = 'float';
        document.body.classList.add('wm-resizing'); sync(w);
      }
      if (dir.indexOf('e') >= 0) R = Math.min(W(), Math.max(L + minW, r.right + dx));
      if (dir.indexOf('s') >= 0) B = Math.min(AH(), Math.max(T + minH, r.bottom + dy));
      if (dir.indexOf('w') >= 0) L = Math.max(0, Math.min(R - minW, r.left + dx));
      if (dir.indexOf('n') >= 0) T = Math.max(0, Math.min(B - minH, r.top + dy));
      put(w, L, T, R - L, B - T);
    }
    function up() {
      removeEventListener('pointermove', mv); removeEventListener('pointerup', up); removeEventListener('pointercancel', up);
      document.body.classList.remove('wm-dragging', 'wm-resizing'); w.classList.remove('moving');
    }
    addEventListener('pointermove', mv); addEventListener('pointerup', up); addEventListener('pointercancel', up);
  }

  // Clicking anywhere in a window (including inside its app) brings it to the front.
  layer.addEventListener('mousedown', function (e) { var w = e.target.closest('.window'); if (w) focus(idOf(w)); }, true);
  addEventListener('blur', function () { setTimeout(function () { var a = document.activeElement, w = a && a.closest && a.closest('.window'); if (w) focus(idOf(w)); }, 0); });
  // Keep windows on screen when the viewport changes: tiled windows re-snap, floating ones are clamped.
  addEventListener('resize', function () {
    document.querySelectorAll('.window.wm').forEach(function (w) {
      var m = w.dataset.mode; if (Z[m]) return snap(idOf(w), m);
      var r = w.getBoundingClientRect(); if (!r.width || !r.height) return;
      var ww = Math.min(r.width, W()), hh = Math.min(r.height, AH());
      var x = Math.min(Math.max(0, r.left), Math.max(0, W() - ww)), y = Math.min(Math.max(0, r.top), Math.max(0, AH() - hh));
      put(w, x, y, ww, hh);
    });
  });

  // Keyboard: Ctrl+Alt+Arrows snap the focused window, Alt+Q switches windows.
  addEventListener('keydown', function (e) {
    var id = activeWindowId, map = { ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'max' };
    if (e.ctrlKey && e.altKey && id && win(id)) {
      if (map[e.key]) { e.preventDefault(); e.key === 'ArrowUp' ? snap(id, 'max') : wmSplit(id, map[e.key]); }
      else if (e.key === 'ArrowDown') { e.preventDefault(); win(id).classList.contains('wm') ? minimizeWindow(id) : float(id); }
    } else if (e.altKey && !e.ctrlKey && e.key.toLowerCase() === 'q') {
      e.preventDefault(); var ws = [].slice.call(document.querySelectorAll('.window')).sort(function (a, b) { return a.style.zIndex - b.style.zIndex; });
      if (ws.length > 1) { var w = ws[0]; w.classList.remove('minimized'); focus(idOf(w)); }
    }
  });

  // Desktop right-click: extra computer tools.
  var m = document.getElementById('desktop-context-menu');
  function item(icon, label, fn) {
    var li = document.createElement('li'); li.className = 'ctx-item'; li.setAttribute('role', 'menuitem'); li.tabIndex = 0; li.innerHTML = '<i class="fas fa-' + icon + ' fa-fw"></i> ' + label;
    li.onclick = function () { m.style.display = 'none'; fn(); }; return li;
  }
  if (m) {
    var sep = document.createElement('li'); sep.className = 'ctx-separator'; sep.setAttribute('role', 'separator');
    m.insertBefore(sep, m.firstChild);
    [['folder-plus', 'New folder', function () { newDesktopFolder(parseInt(m.style.left) || 100, parseInt(m.style.top) || 100); }], ['sync', 'Refresh', function () { loadDesktop(); }], ['note-sticky', 'New note', function () { openWindow('notepad'); }], ['list-check', 'Task Manager', function () { openWindow('taskmgr'); }], ['expand', 'Full screen', function () { document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen(); }]].reverse().forEach(function (x) { m.insertBefore(item(x[0], x[1], x[2]), m.firstChild); });
  }
})();
