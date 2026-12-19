// Windows-style taskbar, clock and profile name. Logos and wallpapers are left as the project has them.
(function () {
  var glass = 'background:#161c38a8!important;backdrop-filter:blur(28px) saturate(170%);border:1px solid #ffffff1f!important;box-shadow:0 12px 40px #0006';
  document.head.append(Object.assign(document.createElement('style'), { textContent:
    '#right-sidebar img[data-app]{width:44px!important;height:44px!important;object-fit:cover;border-radius:10px;flex:none}'+
    '#start-menu,#toast-container>*,#right-sidebar>*>*:not([class*=title]):not([class*=label]):not([class*=header]){' + glass + '}#toast-container>*{border-radius:14px!important}' +
    '#hw-icons{position:fixed;left:14px;top:16px;bottom:66px;display:flex;flex-direction:column;flex-wrap:wrap;gap:6px;z-index:5}#hw-icons button{width:88px;padding:8px 4px;background:none;border:1px solid transparent;border-radius:8px;color:#fff;font:12px/1.3 "Segoe UI",system-ui;text-shadow:0 1px 4px #000;cursor:default}#hw-icons img{width:46px;height:46px;display:block;margin:0 auto 6px;filter:drop-shadow(0 4px 8px #0007)}#hw-icons button:hover,#hw-icons button:focus{background:#ffffff1f;border-color:#ffffff3d}' +
    '#dock-container .dock-item{transition:background .15s,transform .15s}#dock-container .dock-item:hover{transform:translateY(-3px)}.hw-on::after{content:"";position:absolute;bottom:1px;left:14px;right:14px;height:3px;border-radius:3px;background:#6ea8ff}' +
    '.window.active{animation:hw-open .22s ease}@keyframes hw-open{from{opacity:0;transform:scale(.96)}}' }));
  document.head.append(Object.assign(document.createElement('style'), { textContent:
    '#dock-container{position:fixed!important;left:0!important;right:0!important;bottom:0!important;width:auto!important;max-width:none!important;height:52px!important;margin:0!important;padding:0 180px 0 8px!important;transform:none!important;border-radius:0!important;border:0!important;border-top:1px solid #ffffff1f!important;background:#14182bdd!important;backdrop-filter:blur(30px) saturate(160%);display:flex!important;justify-content:center;align-items:center;gap:4px;box-sizing:border-box;opacity:1!important}' +
    '#dock-container .dock-item{width:42px!important;height:42px!important;display:grid;place-items:center;border-radius:6px;position:relative}#dock-container .dock-item:hover{background:#ffffff1a}#dock-container img{width:28px!important;height:28px!important}#dock-container .dock-sep{display:none}' +
    '#start-menu{bottom:62px!important;border-radius:10px!important;background:#1b2036f2!important;border:1px solid #ffffff1f!important;backdrop-filter:blur(30px)}' +
    '.window:not(.wm){height:calc(100% - 52px)!important;bottom:auto!important}.window{border-radius:9px;box-shadow:0 18px 60px #000a}#fps-counter{display:none}' +
    '.window:not(.wm):not(.minimized){display:flex!important;flex-direction:column}.window .win-header{position:relative!important;transform:none!important;opacity:1!important;flex:0 0 36px;height:36px;top:0}.window .win-body{flex:1;min-height:0;height:auto}' +
    '.win-controls .btn-min,.win-controls .btn-close{width:42px!important;height:28px!important;border-radius:4px!important;background:none!important;display:grid;place-items:center;color:#fff;font:15px system-ui;order:1}.win-controls .btn-close{order:3}.win-controls>:not(.btn-min):not(.btn-close){order:2}.btn-min::after{content:"—"}.btn-close::after{content:"✕"}.win-controls .btn-close:hover{background:#e81123!important}' +
    '.hw-help{top:auto!important;bottom:9px;left:12px!important;right:auto!important;z-index:2147480000!important;padding:6px 12px!important}' +
    '#hw-clock{position:fixed;right:10px;bottom:0;height:52px;z-index:2147480000;background:none;border:0;color:#fff;font:12px/1.4 "Segoe UI",system-ui;text-align:right;cursor:pointer}' }));

  addEventListener('DOMContentLoaded', function () {
    var clock = Object.assign(document.createElement('button'), { id: 'hw-clock', title: 'Show desktop' });
    clock.onclick = function () { document.querySelectorAll('.window:not(.minimized) ').forEach(function (w) { minimizeWindow(w.id.slice(4)); }); };
    var tick = function () { var d = new Date(), on = !document.getElementById('lock-screen').classList.contains('active') && document.getElementById('boot-layer').style.display === 'none'; clock.hidden = !on; clock.replaceChildren(d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }), document.createElement('br'), d.toLocaleDateString()); };
    document.body.append(clock); tick(); setInterval(tick, 1000);
    var icons = Object.assign(document.createElement('div'), { id: 'hw-icons' });
    Object.keys(APPS).forEach(function (id) {
      var b = document.createElement('button'), img = new Image(), title = APPS[id].title;
      img.alt = ''; img.src = APPS[id].icon || ''; b.append(img, title); b.title = 'Double-click to open';
      b.ondblclick = function () { toggleApp(id); }; b.onkeydown = function (e) { if (e.key === 'Enter') toggleApp(id); }; icons.append(b);
    });
    document.body.append(icons);
    // Icons show on the bare desktop only; running apps get an underline on the taskbar.
    setInterval(function () {
      icons.style.display = document.getElementById('hw-clock').hidden || document.querySelector('.window.active:not(.minimized)') ? 'none' : '';
      document.querySelectorAll('#dock-container .dock-item[data-id]').forEach(function (d) { d.classList.toggle('hw-on', !!document.getElementById('win-' + d.dataset.id)); });
    }, 300);
    var name; try { name = JSON.parse(localStorage.getItem('halo-welcome')).name; } catch (e) {}
    var walk = document.createTreeWalker(document.getElementById('start-menu'), NodeFilter.SHOW_TEXT), n;
    while (name && (n = walk.nextNode())) if (n.textContent.trim() === 'Administrator') n.textContent = name;
  });
})();

// Weekday title drawn with the project's day images; a day without one (Tuesday) stays as text.
(function () {
  var label = document.getElementById('lbl-day'); if (!label) return;
  var shown = '';
  setInterval(function () {
    var day = label.textContent.trim(); if (day === shown || !day) return; shown = day;
    var img = new Image(), src = 'days/' + day.charAt(0) + day.slice(1).toLowerCase() + '.png';
    var apply = function (on) { label.style.cssText = on ? 'color:transparent;width:500px;max-width:90vw;height:80px;margin-inline:auto;letter-spacing:0;overflow:hidden;background:url(' + src + ') center/500px no-repeat' : ''; };
    img.onload = function () { apply(true); }; img.onerror = function () { apply(false); }; img.src = src;
  }, 500);
})();

// System tray with quick settings, and the profile picture in Start.
(function () {
  var $ = function (t, p, k) { var n = Object.assign(document.createElement(t), p || {}); (k || []).forEach(function (c) { n.append(c); }); return n; };
  var css = document.createElement('style');
  css.textContent = '#hw-tray{position:fixed;right:96px;bottom:0;height:52px;display:flex;align-items:center;gap:2px;z-index:2147480000}#hw-tray button,#hw-search{background:none;border:0;color:#fff;font-size:16px;padding:8px;border-radius:6px;cursor:pointer}#hw-tray button:hover,#hw-search:hover{background:#ffffff1f}' +
    '#hw-search{position:fixed;left:84px;bottom:9px;z-index:2147480000;font-size:14px;background:#ffffff14;border-radius:99px;padding:6px 16px;color:#cfd6ff}' +
    '.hw-pop{position:fixed;z-index:2147480001;background:#161c38f2;backdrop-filter:blur(28px);border:1px solid #ffffff26;border-radius:14px;padding:14px;color:#fff;font:14px "Segoe UI",system-ui;box-shadow:0 20px 60px #000a;display:grid;gap:8px}' +
    '.hw-pop button{background:#ffffff14;border:1px solid #ffffff1f;border-radius:10px;color:#fff;font:inherit;padding:9px 12px;text-align:left;cursor:pointer}.hw-pop button:hover{background:#ffffff2e}.hw-pop label{display:grid;gap:4px}#hw-menu{min-width:200px;padding:6px;gap:2px}#hw-menu button{border:0;background:none}';
  document.head.append(css);
  var pop;
  var close = function () { if (pop) { pop.remove(); pop = null; } };
  var open = function (box, x, y) { close(); pop = box; document.body.append(box); box.style.left = Math.min(x, innerWidth - box.offsetWidth - 8) + 'px'; box.style.top = Math.max(8, Math.min(y, innerHeight - box.offsetHeight - 60)) + 'px'; };
  var app = function (re) { return Object.keys(APPS).find(function (id) { return re.test(APPS[id].title); }); };
  var lock = function () { document.getElementById('lock-screen').classList.add('active'); };
  var fs = function () { document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen(); };
  addEventListener('DOMContentLoaded', function () {
    var bat = $('span', { textContent: '🔋' }), tray = $('div', { id: 'hw-tray' }, [$('button', { textContent: '🌐 🔊 ', title: 'Quick settings', onclick: function (e) { e.stopPropagation(); quick(); } }, [bat])]);
    document.body.append(tray, $('button', { id: 'hw-search', textContent: '🔍 Search apps', onclick: function (e) { e.stopPropagation(); dispatchEvent(new KeyboardEvent('keydown', { key: 'k', ctrlKey: true })); } }));
    if (navigator.getBattery) navigator.getBattery().then(function (b) { var u = function () { bat.textContent = '🔋 ' + Math.round(b.level * 100) + '%'; }; u(); b.onlevelchange = u; }).catch(function () {});
    var av = document.querySelector('.user-avatar'); if (av && window.haloAvatar) { av.innerHTML = window.haloAvatar(); av.style.overflow = 'hidden'; }
    function quick() {
      var br = $('input', { type: 'range', min: 40, max: 100, value: 100, oninput: function () { document.documentElement.style.filter = 'brightness(' + br.value + '%)'; } });
      var calm = $('button', { textContent: 'Reduce motion', onclick: function () { document.documentElement.classList.toggle('hw-calm'); } });
      var box = $('div', { className: 'hw-pop' }, [$('label', { textContent: 'Brightness' }, [br]), calm, $('button', { textContent: 'Full screen', onclick: fs }), $('button', { textContent: 'Wallpapers', onclick: function () { close(); openWallpaperMenu(); } }), $('button', { textContent: 'Lock', onclick: function () { close(); lock(); } })]);
      box.onclick = function (e) { e.stopPropagation(); }; open(box, innerWidth - 240, innerHeight - 280);
    }
    addEventListener('click', close); addEventListener('keydown', function (e) { if (e.key === 'Escape') close(); });
  });
})();

// Quick Open cards use each app's own icon.
addEventListener('DOMContentLoaded', function () { document.querySelectorAll('img[data-app]').forEach(function (i) { var a = APPS[i.dataset.app]; if (a) i.src = a.icon; }); });

// Windows key (or Alt+Space) opens Start, like a PC.
addEventListener('keydown', function (e) {
  if ((e.key === 'Meta' && !e.repeat) || (e.altKey && e.code === 'Space')) { e.preventDefault(); if (typeof toggleStartMenu === 'function') toggleStartMenu(); }
});

// More PC behaviour: Alt+Tab, calendar on the clock, show-desktop edge, drag-select icons, startup chime.
(function () {
  var el = function (t, p) { return Object.assign(document.createElement(t), p || {}); };
  var css = el('style', { textContent:
    '#hw-show{position:fixed;right:0;bottom:0;width:8px;height:52px;z-index:2147480000;background:none;border:0;border-left:1px solid #ffffff2e;padding:0;cursor:pointer}#hw-show:hover{background:#ffffff26}' +
    '#hw-icons button.hw-sel{background:#6ea8ff40;border-color:#6ea8ffa6}#hw-band{position:fixed;z-index:6;background:#6ea8ff2e;border:1px solid #6ea8ff;pointer-events:none}' +
    '#hw-cal{position:fixed;right:10px;bottom:60px;width:300px;z-index:2147480001;background:#161c38f2;backdrop-filter:blur(28px);border:1px solid #ffffff26;border-radius:14px;padding:16px;color:#fff;font:14px "Segoe UI",system-ui;box-shadow:0 20px 60px #000a}' +
    '#hw-cal .g{display:grid;grid-template-columns:repeat(7,1fr);gap:4px;text-align:center;margin-top:8px}#hw-cal .g span{padding:6px 0;border-radius:50%}#hw-cal .t{background:linear-gradient(135deg,#2b7bff,#9b5cff);font-weight:700}#hw-cal .h{opacity:.6;font-size:12px}' +
    '#hw-cal .r{display:flex;justify-content:space-between;align-items:center}#hw-cal button{background:none;border:0;color:#fff;font-size:18px;cursor:pointer;padding:4px 10px;border-radius:6px}' +
    '#hw-alt{position:fixed;inset:0;z-index:2147480002;display:grid;place-items:center;background:#0006}#hw-alt div{display:flex;gap:12px;background:#161c38f2;border:1px solid #ffffff26;border-radius:16px;padding:16px}#hw-alt b{display:grid;place-items:center;width:120px;height:90px;border-radius:10px;background:#ffffff14;color:#fff;font:13px system-ui;text-align:center;padding:6px}#hw-alt b.on{outline:3px solid #6ea8ff;background:#ffffff2e}' });
  document.head.append(css);
  var cal, month = new Date();
  function drawCal() {
    var y = month.getFullYear(), m = month.getMonth(), first = new Date(y, m, 1).getDay(), days = new Date(y, m + 1, 0).getDate(), now = new Date();
    cal.replaceChildren();
    var head = el('div', { className: 'r' }), nav = function (t, d) { return el('button', { textContent: t, onclick: function (e) { e.stopPropagation(); month = new Date(y, m + d, 1); drawCal(); } }); };
    head.append(nav('‹', -1), el('b', { textContent: month.toLocaleDateString([], { month: 'long', year: 'numeric' }) }), nav('›', 1));
    var g = el('div', { className: 'g' }); 'SMTWTFS'.split('').forEach(function (d) { g.append(el('span', { className: 'h', textContent: d })); });
    for (var i = 0; i < first; i++) g.append(el('span'));
    for (var d = 1; d <= days; d++) g.append(el('span', { textContent: d, className: d === now.getDate() && m === now.getMonth() && y === now.getFullYear() ? 't' : '' }));
    cal.append(head, g);
  }
  function chime() {
    try { var a = new (window.AudioContext || window.webkitAudioContext)(), t = a.currentTime;
      [523.25, 659.25, 783.99, 1046.5].forEach(function (f, i) { var o = a.createOscillator(), g = a.createGain(); o.frequency.value = f; o.connect(g); g.connect(a.destination); g.gain.setValueAtTime(0.0001, t + i * .16); g.gain.exponentialRampToValueAtTime(.12, t + i * .16 + .05); g.gain.exponentialRampToValueAtTime(.0001, t + i * .16 + .9); o.start(t + i * .16); o.stop(t + i * .16 + 1); });
    } catch (e) {}
  }
  var unlockFn = window.unlockSystem; if (unlockFn) window.unlockSystem = function () { chime(); return unlockFn.apply(this, arguments); };
  var alt = null;
  var wins = function () { return [].slice.call(document.querySelectorAll('.window')).sort(function (a, b) { return (+b.style.zIndex || 0) - (+a.style.zIndex || 0); }); };
  addEventListener('keydown', function (e) {
    if (!(e.altKey && e.key === 'Tab')) return; e.preventDefault();
    var list = wins(); if (list.length < 2) return;
    if (!alt) { alt = { i: 0, list: list, box: el('div', { id: 'hw-alt' }) }; document.body.append(alt.box); }
    alt.i = (alt.i + (e.shiftKey ? -1 : 1) + alt.list.length) % alt.list.length;
    var row = el('div'); alt.list.forEach(function (w, n) { var t = w.querySelector('.win-title,.title'); row.append(el('b', { className: n === alt.i ? 'on' : '', textContent: (t && t.textContent.trim()) || w.id.slice(4) })); });
    alt.box.replaceChildren(row);
  }, true);
  addEventListener('keyup', function (e) { if (alt && e.key === 'Alt') { var w = alt.list[alt.i]; alt.box.remove(); if (w && w.id.indexOf('win-') === 0) toggleApp(w.id.slice(4)); alt = null; } }, true);
  addEventListener('DOMContentLoaded', function () {
    var clock = document.getElementById('hw-clock');
    if (clock) clock.onclick = function (e) { e.stopPropagation(); if (cal) { cal.remove(); cal = null; return; } cal = el('div', { id: 'hw-cal' }); month = new Date(); drawCal(); document.body.append(cal); };
    document.body.append(el('button', { id: 'hw-show', title: 'Show desktop', onclick: function () { document.querySelectorAll('.window:not(.minimized)').forEach(function (w) { minimizeWindow(w.id.slice(4)); }); } }));
    addEventListener('click', function (e) { if (cal && !cal.contains(e.target)) { cal.remove(); cal = null; } });
    // Drag a box on the desktop to select icons; click an icon to select it.
    var band, sx, sy, icons = function () { return [].slice.call(document.querySelectorAll('#hw-icons button')); };
    document.addEventListener('mousedown', function (e) {
      var hit = e.target.closest('#hw-icons button');
      if (hit) { icons().forEach(function (b) { b.classList.remove('hw-sel'); }); hit.classList.add('hw-sel'); return; }
      if (e.button !== 0 || e.target.closest('.window,#dock-container,#start-menu,#right-sidebar,.hw,.hw-pop,#hw-cal,#hw-tray,#hw-search,.hw-help')) return;
      icons().forEach(function (b) { b.classList.remove('hw-sel'); }); sx = e.clientX; sy = e.clientY; band = el('div', { id: 'hw-band' }); document.body.append(band);
    });
    document.addEventListener('mousemove', function (e) {
      if (!band) return; var x = Math.min(sx, e.clientX), y = Math.min(sy, e.clientY), w = Math.abs(e.clientX - sx), h = Math.abs(e.clientY - sy);
      Object.assign(band.style, { left: x + 'px', top: y + 'px', width: w + 'px', height: h + 'px' });
      icons().forEach(function (b) { var r = b.getBoundingClientRect(); b.classList.toggle('hw-sel', r.left < x + w && r.right > x && r.top < y + h && r.bottom > y); });
    });
    document.addEventListener('mouseup', function () { if (band) { band.remove(); band = null; } });
  });
})();

// Windows-style shortcuts: Win+Arrows snap, Win+D desktop, Win+E files, Win+L lock, Ctrl+Shift+Esc Task Manager.
(function () {
  var byTitle = function (re) { return Object.keys(APPS).find(function (id) { return re.test(APPS[id].title); }); };
  addEventListener('keydown', function (e) {
    var id = typeof activeWindowId !== 'undefined' ? activeWindowId : null;
    if (e.metaKey && !e.ctrlKey && !e.altKey) {
      var k = e.key.toLowerCase();
      if (/^arrow(left|right|up)$/.test(k) && id) { e.preventDefault(); k === 'arrowup' ? wmSnap(id, 'max') : wmSplit(id, k === 'arrowleft' ? 'left' : 'right'); }
      else if (k === 'arrowdown' && id) { e.preventDefault(); minimizeWindow(id); }
      else if (k === 'd') { e.preventDefault(); document.getElementById('hw-show').click(); }
      else if (k === 'e') { e.preventDefault(); var f = byTitle(/files|explorer/i); if (f) toggleApp(f); }
      else if (k === 'l') { e.preventDefault(); document.getElementById('lock-screen').classList.add('active'); }
    }
    if (e.ctrlKey && e.shiftKey && e.key === 'Escape') { e.preventDefault(); var t = byTitle(/task manager/i); if (t) toggleApp(t); }
  });
  // Hover a taskbar icon to see the app's name.
  setInterval(function () { document.querySelectorAll('#dock-container .dock-item[data-id]').forEach(function (d) { if (!d.title && APPS[d.dataset.id]) d.title = APPS[d.dataset.id].title; }); }, 1000);
})();
