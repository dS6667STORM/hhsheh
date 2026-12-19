// HALO OS window manager: split screen / snapping, free move + resize, focus, shortcuts, desktop right-click tools.
(function () {
  var layer = document.getElementById('windows-layer'), W = function () { return innerWidth; }, H = function () { return innerHeight; };
  var Z = { left: [0, 0, .5, 1], right: [.5, 0, .5, 1], tl: [0, 0, .5, .5], tr: [.5, 0, .5, .5], bl: [0, .5, .5, .5], br: [.5, .5, .5, .5] };
  var win = function (id) { return document.getElementById('win-' + id); };
  var idOf = function (w) { return w.id.slice(4); };
  var prev = document.createElement('div'); prev.id = 'wm-preview'; document.body.appendChild(prev);

  function put(w, x, y, ww, hh) { w.style.left = x + 'px'; w.style.top = y + 'px'; w.style.width = ww + 'px'; w.style.height = hh + 'px'; }
  function focus(id) { var w = win(id); if (!w) return; w.classList.remove('minimized'); w.classList.add('active'); w.style.zIndex = ++highestZ; activeWindowId = id; }
  function snap(id, mode) {
    var w = win(id); if (!w) return; focus(id);
    if (mode === 'max') { w.classList.remove('wm'); delete w.dataset.mode; ['left', 'top', 'width', 'height'].forEach(function (p) { w.style.removeProperty(p); }); return; }
    var r = Z[mode]; if (!r) return;
    w.classList.add('wm'); w.dataset.mode = mode; put(w, r[0] * W(), r[1] * H(), r[2] * W(), r[3] * H());
  }
  function float(id) { var w = win(id); w.classList.add('wm'); w.dataset.mode = 'float'; put(w, W() * .15, H() * .12, W() * .7, H() * .72); focus(id); }
  window.wmSnap = snap;
  window.wmToggleMax = function (id) { var w = win(id); w.classList.contains('wm') ? snap(id, 'max') : float(id); };
  // Split screen helper: put this window on one half, and the most recent other window on the other half.
  window.wmSplit = function (id, side) {
    snap(id, side);
    var other = [].slice.call(document.querySelectorAll('.window:not(.minimized)')).filter(function (x) { return idOf(x) !== id; }).sort(function (a, b) { return b.style.zIndex - a.style.zIndex; })[0];
    if (other) { snap(idOf(other), side === 'left' ? 'right' : 'left'); focus(id); }
  };

  function decorate(w) {
    if (w.dataset.wm) return; w.dataset.wm = 1; var id = idOf(w), c = w.querySelector('.win-controls'); if (!c) return;
    [['◧', 'Split left', function () { wmSplit(id, 'left'); }], ['◨', 'Split right', function () { wmSplit(id, 'right'); }], ['▢', 'Maximize / restore', function () { wmToggleMax(id); }]].forEach(function (b) {
      var e = document.createElement('div'); e.className = 'wm-btn'; e.textContent = b[0]; e.title = b[1]; e.onclick = function (ev) { ev.stopPropagation(); b[2](); }; e.onmousedown = function (ev) { ev.stopPropagation(); }; c.insertBefore(e, c.firstChild);
    });
    w.querySelector('.win-header').ondblclick = function (ev) { if (!ev.target.closest('.win-controls')) wmToggleMax(id); };
    ['r', 'b', 'br'].forEach(function (k) { var g = document.createElement('div'); g.className = 'wm-grip ' + k; g.onmousedown = function (ev) { resize(ev, w, k); }; w.appendChild(g); });
  }
  new MutationObserver(function (m) { m.forEach(function (x) { x.addedNodes.forEach(function (n) { if (n.classList && n.classList.contains('window')) decorate(n); }); }); }).observe(layer, { childList: true });

  function zone(x, y) {
    var e = 8, c = H() * .18;
    if (x <= e) return y <= c ? 'tl' : y >= H() - c ? 'bl' : 'left';
    if (x >= W() - e) return y <= c ? 'tr' : y >= H() - c ? 'br' : 'right';
    return y <= e ? 'max' : '';
  }
  function showPrev(z) { if (!z) { prev.style.display = 'none'; return; } var r = Z[z] || [0, 0, 1, 1]; prev.style.cssText = 'display:block;left:' + r[0] * W() + 'px;top:' + r[1] * H() + 'px;width:' + r[2] * W() + 'px;height:' + r[3] * H() + 'px'; }
  function drag(e, w) {
    var sx = e.clientX, sy = e.clientY, go = false, ox = 0, oy = 0, z = '';
    function mv(ev) {
      if (!go) {
        if (Math.hypot(ev.clientX - sx, ev.clientY - sy) < 5) return; go = true;
        document.body.classList.add('wm-dragging'); w.classList.add('moving');
        if (!w.classList.contains('wm') || w.dataset.mode !== 'float') { var fw = Math.min(W() * .7, 1100), fh = H() * .75; ox = sx / W() * fw; oy = 20; w.classList.add('wm'); w.dataset.mode = 'float'; put(w, sx - ox, sy - oy, fw, fh); }
        else { var r = w.getBoundingClientRect(); ox = sx - r.left; oy = sy - r.top; }
      }
      w.style.left = ev.clientX - ox + 'px'; w.style.top = Math.max(0, ev.clientY - oy) + 'px';
      z = zone(ev.clientX, ev.clientY); showPrev(z);
    }
    function up() { removeEventListener('mousemove', mv); removeEventListener('mouseup', up); document.body.classList.remove('wm-dragging'); w.classList.remove('moving'); showPrev(''); if (go && z) snap(idOf(w), z); }
    addEventListener('mousemove', mv); addEventListener('mouseup', up);
  }
  DragSystem.startWinDrag = function (e, id) { if (e.button !== 0 || e.target.closest('.win-controls')) return; focus(id); drag(e, win(id)); };

  function resize(e, w, k) {
    e.preventDefault(); e.stopPropagation(); var sx = e.clientX, sy = e.clientY, r = w.getBoundingClientRect(); w.dataset.mode = 'float'; document.body.classList.add('wm-dragging'); w.classList.add('moving');
    function mv(ev) { if (k !== 'b') w.style.width = Math.max(320, r.width + ev.clientX - sx) + 'px'; if (k !== 'r') w.style.height = Math.max(220, r.height + ev.clientY - sy) + 'px'; }
    function up() { removeEventListener('mousemove', mv); removeEventListener('mouseup', up); document.body.classList.remove('wm-dragging'); w.classList.remove('moving'); }
    addEventListener('mousemove', mv); addEventListener('mouseup', up);
  }

  // Clicking anywhere in a window (including inside its app) brings it to the front.
  layer.addEventListener('mousedown', function (e) { var w = e.target.closest('.window'); if (w) focus(idOf(w)); }, true);
  addEventListener('blur', function () { setTimeout(function () { var a = document.activeElement, w = a && a.closest && a.closest('.window'); if (w) focus(idOf(w)); }, 0); });
  addEventListener('resize', function () { document.querySelectorAll('.window.wm').forEach(function (w) { var m = w.dataset.mode; if (Z[m]) snap(idOf(w), m); }); });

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
