// Windows-style taskbar, clock and profile name. Logos and wallpapers are left as the project has them.
(function () {
  document.head.append(Object.assign(document.createElement('style'), { textContent:
    '#right-sidebar img[data-app]{width:44px!important;height:44px!important;object-fit:cover;border-radius:12px;flex:none}'+
    '#toast-container>*{border-radius:16px!important}' + // toasts: glass card, rounded like the rest of the OS
    '#hw-icons{position:fixed;left:14px;top:18px;bottom:70px;display:flex;flex-direction:column;flex-wrap:wrap;gap:4px;z-index:5}#hw-icons button{width:90px;padding:10px 4px 8px;background:none;border:1px solid transparent;border-radius:12px;color:#fff;font:600 11.5px/1.3 "Segoe UI",system-ui;text-shadow:0 1px 4px #000;cursor:default;transition:background .15s,border-color .15s,transform .15s}#hw-icons img{width:48px;height:48px;display:block;margin:0 auto 6px;filter:drop-shadow(0 6px 12px rgba(0,0,0,.5))}#hw-icons button:hover,#hw-icons button:focus{background:rgba(255,255,255,.11);border-color:rgba(255,255,255,.16);transform:translateY(-1px)}' +
    '#dock-container .dock-item{transition:background .15s,transform .15s}#dock-container .dock-item:hover{transform:translateY(-3px)}.hw-on::after{content:"";position:absolute;bottom:2px;left:13px;right:13px;height:3px;border-radius:3px;background:linear-gradient(90deg,#6ea8ff,#9b7bff)}' +
    '.window.active{animation:hw-open .22s ease}@keyframes hw-open{from{opacity:0;transform:scale(.96)}}' }));
  document.head.append(Object.assign(document.createElement('style'), { textContent:
    // Taskbar: full-width translucent bar. Equal left/right padding keeps the app icons centred and clear of the
    // Help / Search buttons on the left and the clock on the right, so nothing overlaps at the bottom.
    '#dock-container{position:fixed!important;left:0!important;right:0!important;bottom:0!important;width:auto!important;max-width:none!important;height:52px!important;margin:0!important;padding:0 190px!important;transform:none!important;border-radius:0!important;border:0!important;border-top:1px solid rgba(255,255,255,.1)!important;background:rgba(12,14,22,.74)!important;backdrop-filter:blur(32px) saturate(165%);-webkit-backdrop-filter:blur(32px) saturate(165%);box-shadow:0 -12px 40px rgba(0,0,0,.4);display:flex!important;justify-content:center;align-items:center;gap:4px;box-sizing:border-box;opacity:1!important}' +
    '#dock-container .dock-item{width:42px!important;height:42px!important;flex:0 0 42px!important;display:grid;place-items:center;border-radius:10px!important;position:relative}#dock-container .dock-item:hover{background:rgba(255,255,255,.1)}#dock-container img{width:28px!important;height:28px!important;filter:drop-shadow(0 4px 8px rgba(0,0,0,.45))}#dock-container .dock-sep{display:none}' +
    '@media(max-width:820px){#dock-container{padding:0 10px!important;justify-content:flex-start;overflow-x:auto}.hw-help{bottom:60px!important}}' +
    '#start-menu{bottom:62px!important}' +
    // Windows: square and edge-to-edge when full screen (no .wm), rounded macOS-style cards when floating or tiled (.wm).
    '.window{transition:opacity .2s ease,transform .24s cubic-bezier(.2,.8,.2,1),border-radius .18s ease,box-shadow .18s ease!important}#fps-counter{display:none}' +
    '.window:not(.wm){inset:0 0 auto 0!important;width:auto!important;height:calc(100% - 52px)!important;border:0!important;border-radius:0!important;box-shadow:none!important;overflow:hidden}' +
    '.window.wm{inset:auto!important;border-radius:14px!important;border:1px solid rgba(255,255,255,.15)!important;overflow:hidden;box-shadow:0 30px 90px rgba(0,0,0,.72),0 2px 10px rgba(0,0,0,.55),0 0 0 1px rgba(0,0,0,.45)!important}' +
    '.window.wm.moving{transition:none!important}' +
    '.window:not(.wm):not(.minimized){display:flex!important;flex-direction:column}.window .win-header{position:relative!important;top:0!important;left:0!important;width:100%!important;transform:none!important;opacity:1!important;flex:0 0 40px!important;height:40px!important;display:flex!important;align-items:center!important;justify-content:center!important;padding:0 14px!important;background:linear-gradient(180deg,#1c1e28,#13141b)!important;border-bottom:1px solid rgba(255,255,255,.07)!important;cursor:default;user-select:none}' +
    '.window.wm .win-header{cursor:move}' +
    '.window .win-title{flex:0 1 auto;min-width:0;max-width:calc(100% - 190px);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:#cfd2de!important;font:600 11.5px/1 "Orbitron","Segoe UI",system-ui,sans-serif!important;letter-spacing:1.5px!important;pointer-events:none}' +
    '.window .win-body{flex:1;min-height:0;height:auto}' +
    // macOS traffic lights on the LEFT: red close, yellow minimize, green full screen. Glyphs fade in when hovered.
    '.window .win-controls{position:absolute!important;left:14px!important;top:50%!important;transform:translateY(-50%);display:flex!important;align-items:center!important;gap:8px!important;z-index:2}' +
    '.window .win-controls .win-btn{width:13px!important;height:13px!important;min-width:13px!important;min-height:13px!important;padding:0!important;margin:0!important;border:0!important;border-radius:50%!important;display:grid!important;place-items:center;cursor:pointer;color:transparent!important;box-shadow:inset 0 0 0 .5px #00000059;transition:filter .12s ease,transform .12s ease}' +
    '.window .win-controls .win-btn::before,.window .win-controls .win-btn::after{content:none!important;display:none!important}' +
    '.window .win-controls .win-btn:active{transform:scale(.9);filter:brightness(.8)}' +
    '.window .win-controls .btn-close{background:#ff5f57!important}' +
    '.window .win-controls .btn-min{background:#febc2e!important}' +
    '.window .win-controls .btn-max{background:#28c840!important}' +
    '.window .win-controls .win-btn svg{width:8px!important;height:8px!important;display:block;fill:none;stroke:#000;stroke-width:2.2;stroke-linecap:round;stroke-linejoin:round;opacity:0;transition:opacity .1s ease;pointer-events:none}' +
    '.window .win-controls:hover .win-btn svg,.window .win-controls .win-btn:focus-visible svg{opacity:.72}' +
    '.window .win-controls .win-btn:hover svg{opacity:1}' +
    '.window .win-controls .win-btn:focus-visible{outline:2px solid #ffffffb3;outline-offset:2px}' +
    '.window:not(.active) .win-controls .win-btn{background:#4b4b50!important}' +
    // Bottom-left buttons (Help, Search apps) lined up on the taskbar; clock inset so it clears the show-desktop edge.
    '.hw-help{top:auto!important;bottom:9px!important;left:12px!important;right:auto!important;z-index:2147480000!important;height:34px;padding:6px 14px!important;line-height:20px;border-radius:99px!important;background:rgba(255,255,255,.08)!important;border:1px solid rgba(255,255,255,.13)!important;color:#fff!important;font:600 12px/20px "Segoe UI",system-ui!important;backdrop-filter:blur(16px);-webkit-backdrop-filter:blur(16px);transition:background .15s,border-color .15s;cursor:pointer}' +
    '.hw-help:hover{background:rgba(255,255,255,.16)!important;border-color:rgba(255,255,255,.26)!important}' +
    '#hw-clock{position:fixed;right:16px;bottom:0;height:52px;z-index:2147480000;background:none;border:0;color:rgba(255,255,255,.9);font:600 11.5px/1.45 "Segoe UI",system-ui;letter-spacing:.02em;padding:0 12px;text-align:right;cursor:pointer;transition:color .15s}' +
    '#hw-clock:hover{color:#fff}' }));

  addEventListener('DOMContentLoaded', function () {
    // The clock opens the calendar (wired in the last IIFE); show-desktop lives on the #hw-show edge button.
    var clock = Object.assign(document.createElement('button'), { id: 'hw-clock', title: 'Clock & calendar' });
    var tick = function () {
      var d = new Date(), scr = document.getElementById('lock-screen'), boot = document.getElementById('boot-layer');
      var on = !(scr && scr.classList.contains('active')) && !(boot && boot.style.display !== 'none');
      clock.hidden = !on;
      clock.replaceChildren(d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }), document.createElement('br'), d.toLocaleDateString());
    };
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

// Search apps button on the taskbar and the profile picture in Start. The old system tray (network, volume and
// battery indicators with quick settings) was removed on purpose: the bottom bar only keeps the clock.
(function () {
  var $ = function (t, p, k) { var n = Object.assign(document.createElement(t), p || {}); (k || []).forEach(function (c) { n.append(c); }); return n; };
  var css = document.createElement('style');
  css.textContent = '#hw-search{position:fixed;left:76px!important;bottom:9px;z-index:2147480000;display:inline-flex;align-items:center;height:34px;background:rgba(255,255,255,.08);border:1px solid rgba(255,255,255,.13);border-radius:99px;padding:6px 14px;color:rgba(255,255,255,.82);font:600 12px/20px "Segoe UI",system-ui;backdrop-filter:blur(16px);-webkit-backdrop-filter:blur(16px);cursor:pointer;transition:background .15s,border-color .15s}' +
    '#hw-search:hover{background:rgba(255,255,255,.16);border-color:rgba(255,255,255,.26);color:#fff}' +
    '@media(max-width:820px){#hw-search{bottom:60px}}';
  document.head.append(css);
  addEventListener('DOMContentLoaded', function () {
    document.body.append($('button', { id: 'hw-search', textContent: '🔍 Search apps', onclick: function (e) { e.stopPropagation(); dispatchEvent(new KeyboardEvent('keydown', { key: 'k', ctrlKey: true })); } }));
    var av = document.querySelector('.user-avatar'); if (av && window.haloAvatar) { av.innerHTML = window.haloAvatar(); av.style.overflow = 'hidden'; }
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
    '#hw-show{position:fixed;right:0;bottom:0;width:8px;height:52px;z-index:2147480000;background:none;border:0;border-left:1px solid rgba(255,255,255,.12);padding:0;cursor:pointer;transition:background .15s}#hw-show:hover{background:rgba(255,255,255,.12)}' +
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
      if (e.button !== 0 || e.target.closest('.window,#dock-container,#start-menu,#right-sidebar,.hw,.hw-pop,#hw-cal,#hw-search,.hw-help')) return;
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
      else if (k === 'l') { e.preventDefault(); if (typeof lockSystem === 'function') lockSystem(); else document.getElementById('lock-screen').classList.add('active'); }
    }
    if (e.ctrlKey && e.shiftKey && e.key === 'Escape') { e.preventDefault(); var t = byTitle(/task manager/i); if (t) toggleApp(t); }
  });
  // Hover a taskbar icon to see the app's name.
  setInterval(function () { document.querySelectorAll('#dock-container .dock-item[data-id]').forEach(function (d) { if (!d.title && APPS[d.dataset.id]) d.title = APPS[d.dataset.id].title; }); }, 1000);
})();
