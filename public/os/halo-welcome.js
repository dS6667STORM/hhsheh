// HALO Welcome, guided tour, PIN lock and Spotlight. Local only: nothing here is a remote account.
(function () {
  var KEY = 'halo-welcome', pinLib = import('/js/os-pin.js');
  var get = function () { try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch (e) { return {}; } };
  var data = get();
  var save = function () { try { localStorage.setItem(KEY, JSON.stringify(data)); return true; } catch (e) { return false; } };
  var el = function (tag, props, kids) { var n = Object.assign(document.createElement(tag), props || {}); (kids || []).forEach(function (k) { if (k) n.append(k); }); return n; };
  var btn = function (text, fn, cls) { return el('button', { type: 'button', textContent: text, onclick: function (e) { e.stopPropagation(); fn(e); }, className: cls || '' }); };

  document.head.append(el('style', { textContent:
    '.hw{position:fixed;inset:0;z-index:2147483000;display:grid;place-items:center;padding:16px;background:radial-gradient(circle at 50% 30%,#2b2466,#050a24 70%);color:#eef;font:16px/1.5 system-ui;overflow:auto}' +
    '.hw-card{width:min(440px,100%);display:grid;gap:12px;text-align:center}.hw h1{margin:0;font-size:2em}' +
    '.hw button,.hw input,.hw-tip button,.hw-help{font:inherit;color:#eef;background:#ffffff1a;border:1px solid #ffffff40;border-radius:10px;padding:9px 14px;cursor:pointer}' +
    '.hw .go,.hw-tip .go{background:var(--hw,#2b7bff)}.hw :focus-visible{outline:3px solid #fff}' +
    '.hw-ring{position:fixed;z-index:2147482000;border:3px solid var(--hw,#2b7bff);border-radius:12px;box-shadow:0 0 0 9999px #0009;pointer-events:none;transition:all .3s}' +
    '.hw-tip{position:fixed;z-index:2147482001;left:50%;top:50%;transform:translate(-50%,-50%);width:min(360px,90vw);background:#111638;color:#eef;padding:16px;border-radius:14px;font:15px/1.5 system-ui}.hw-tip button{margin:4px 4px 0 0}' +
    '.hw-help{position:fixed;right:12px;top:12px;z-index:9000;background:#111638}.hw-calm *{transition:none!important;animation:none!important}.hw-big .hw,.hw-big .hw-tip{font-size:20px}' }));

  document.head.append(el('style', { textContent:
    '.hw{background:#050a24;isolation:isolate}.hw::before{content:"";position:fixed;inset:-40%;z-index:-1;background:radial-gradient(circle at 35% 35%,#2b7bff66,transparent 30%),radial-gradient(circle at 65% 60%,#c77dff55,transparent 32%);animation:hw-drift 14s ease-in-out infinite alternate}' +
    '.hw-card{background:#111638b3;border:1px solid #ffffff26;border-radius:24px;padding:28px;box-shadow:0 24px 80px #0008;backdrop-filter:blur(18px);box-sizing:border-box;animation:hw-in .4s ease both}' +
    '.hw-logo{width:150px;margin:auto}.hw .hw-pick{display:grid;gap:4px;text-align:left;padding:18px;border-radius:16px}.hw-pick small{opacity:.7}.hw-pick:hover{border-color:var(--hw,#2b7bff)}' +
    '.hw-row{display:flex;flex-wrap:wrap;gap:8px;justify-content:center}.hw .hw-av{width:52px;height:52px;padding:0;border-radius:50%;font-size:24px}.hw .hw-wall{width:104px;height:64px;padding:0;overflow:hidden}.hw-wall>*{width:100%;height:100%;object-fit:cover;pointer-events:none}' +
    '.hw [aria-pressed=true]{outline:3px solid var(--hw,#2b7bff)}.hw-me{font-size:44px;width:88px;height:88px;border-radius:50%;margin:auto;display:grid;place-items:center;background:var(--hw,#2b7bff)}' +
    '@keyframes hw-drift{to{transform:translate(8%,-6%) scale(1.15)}}@keyframes hw-in{from{opacity:0;transform:translateY(12px)}}@media(prefers-reduced-motion:reduce){.hw::before,.hw-card{animation:none}}' }));
  document.head.append(el('style', { textContent:
    '.hw{font-family:Inter,"Segoe UI",system-ui,sans-serif;background:radial-gradient(ellipse at 50% 120%,#3b2a78,#070b24 55%,#02030c)}' +
    '.hw::after{content:"";position:fixed;inset:0;z-index:-1;opacity:.5;background-image:radial-gradient(1px 1px at 20px 30px,#fff,transparent),radial-gradient(1.5px 1.5px at 90px 110px,#bcd0ff,transparent),radial-gradient(1px 1px at 160px 60px,#fff,transparent);background-size:190px 170px}' +
    '.hw-card{width:min(520px,100%);gap:16px;padding:40px 36px;border-radius:32px;border:1px solid transparent;background:linear-gradient(#0d1230e6,#0d1230e6) padding-box,linear-gradient(150deg,#6ea8ff,#ffffff14 40%,#c77dff) border-box;box-shadow:0 30px 100px #000b,0 0 80px #5b4bff40}' +
    '.hw h1{font-size:32px;letter-spacing:-.02em;line-height:1.15}.hw p{margin:0;color:#aeb6e0}.hw-logo{width:230px;filter:drop-shadow(0 0 18px #6f7bffaa)}' +
    '.hw button,.hw input:not([type=checkbox]):not([type=color]){border-radius:14px;padding:13px 18px;background:#ffffff0f;border-color:#ffffff22;transition:transform .15s,background .15s,box-shadow .15s}' +
    '.hw button:hover{transform:translateY(-2px);background:#ffffff1f}.hw .go,.hw-tip .go{border:0;font-weight:600;background:linear-gradient(100deg,var(--hw,#2b7bff),#9b5cff);box-shadow:0 8px 28px #6b5cff66}' +
    '.hw .hw-pick{padding:20px 22px;font-size:17px}.hw .hw-wall{padding:0}.hw .hw-av{padding:0}.hw-me{box-shadow:0 0 0 6px #ffffff14,0 0 50px var(--hw,#2b7bff)}' +
    '.hw-tip{border:1px solid #8c9cff55;border-radius:20px;padding:22px;background:#0d1230f2;box-shadow:0 24px 70px #000c}.hw-tip b{font-size:19px}.hw-help{border-radius:99px;backdrop-filter:blur(10px)}' }));
  document.head.append(el('style', { textContent:
    '.hw-card{width:min(600px,100%);gap:18px;padding:44px}.hw h1{font-size:36px;font-weight:700;background:linear-gradient(180deg,#fff,#b9c4ff);-webkit-background-clip:text;background-clip:text;color:transparent;padding-bottom:4px}' +
    '.hw::before{filter:blur(30px);background:radial-gradient(circle at 30% 35%,#2b7bff88,transparent 28%),radial-gradient(circle at 70% 55%,#c77dff77,transparent 28%),radial-gradient(circle at 50% 75%,#22d3ee44,transparent 25%)}' +
    '.hw-logo{width:260px}.hw-logo .orb{stroke-dasharray:300 60;animation:hw-orbit 6s linear infinite}@keyframes hw-orbit{to{stroke-dashoffset:-360}}' +
    '.hw-dots{display:flex;gap:8px;justify-content:center}.hw-dots i{width:8px;height:8px;border-radius:9px;background:#ffffff30}.hw-dots i.on{width:28px;background:linear-gradient(90deg,#2b7bff,#c77dff)}' +
    '.hw-cards{display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:14px}.hw .hw-pick{text-align:center;justify-items:center;padding:28px 18px;gap:10px}.hw-pick svg{width:44px;height:44px;fill:none;stroke:#a9bcff;stroke-width:1.6;stroke-linecap:round}' +
    '.hw input[type=checkbox]{appearance:none;width:40px;height:22px;border-radius:99px;background:#ffffff26;vertical-align:middle;margin-right:8px;cursor:pointer;box-shadow:inset 0 0 0 0 transparent;transition:.2s}.hw input[type=checkbox]:checked{background:var(--hw,#2b7bff);box-shadow:inset 18px 0 0 -0px var(--hw,#2b7bff),inset 0 0 0 3px var(--hw,#2b7bff)}' +
    '.hw input[type=checkbox]::after{content:"";display:block;width:16px;height:16px;margin:3px;border-radius:50%;background:#fff;transition:.2s}.hw input[type=checkbox]:checked::after{transform:translateX(18px)}' +
    '.hw .hw-sw{width:34px;height:34px;padding:0;border-radius:50%;border:2px solid #fff6}.hw .hw-wall{width:94px;height:62px}.hw .hw-av{width:58px;height:58px;font-size:28px}@media(max-width:520px){.hw-card{padding:28px 18px}.hw h1{font-size:28px}}' }));
  document.head.append(el('style', { textContent: '.hw input[type=checkbox]{padding:0;border:0;box-sizing:border-box}.hw button[aria-pressed=true]{box-shadow:0 0 0 3px #0d1230,0 0 0 6px #fff}' }));
  var icons = { pin: '<svg viewBox="0 0 24 24"><rect x="5" y="10" width="14" height="10" rx="3"/><path d="M8 10V7a4 4 0 0 1 8 0v3M12 14v2"/></svg>', guest: '<svg viewBox="0 0 24 24"><circle cx="12" cy="8" r="4"/><path d="M4 21c1-9 15-9 16 0"/></svg>' };
  // Original anime-style avatars: [background, hair, eyes, clothes, hairstyle, extra]
  var FACES = { Aki: ['#ff9ac1', '#3a2457', '#8b5cf6', '#2b2d55', 'long', 'clip'], Ren: ['#6ea8ff', '#e9edff', '#e23d6d', '#171a30', 'spiky', ''],
    Yumi: ['#ffd27a', '#e8588f', '#0fa3a3', '#f4f1ff', 'bob', 'cat'], Kai: ['#5eead4', '#1d2340', '#2b7bff', '#ff7a45', 'spiky', 'phones'],
    Sora: ['#b79bff', '#6fd3ff', '#3454d1', '#3b2a78', 'long', 'glasses'], Jin: ['#ff8a70', '#c9362f', '#f2a900', '#22252e', 'bob', 'scar'] };
  function face(name) {
    if (name === 'photo' && /^data:image\/jpeg;base64,/.test(data.photo || '')) return '<img alt="" src="' + data.photo + '" style="width:100%;height:100%;border-radius:50%;object-fit:cover;display:block">';
    var f = FACES[name] || FACES.Aki, hair = f[1], eye = f[2], x = f[5];
    var path = function (d, fill, more) { return '<path d="' + d + '" fill="' + fill + '" ' + (more || '') + '/>'; };
    var line = function (d, c, w) { return path(d, 'none', 'stroke="' + c + '" stroke-width="' + w + '" stroke-linecap="round"'); };
    var one = function (cx) { return '<ellipse cx="' + cx + '" cy="58" rx="6.5" ry="8" fill="#fff"/><ellipse cx="' + cx + '" cy="59" rx="5" ry="7" fill="' + eye + '"/><ellipse cx="' + cx + '" cy="60" rx="2.4" ry="3.8" fill="#14112b"/><circle cx="' + (cx - 2) + '" cy="55" r="2.2" fill="#fff"/><circle cx="' + (cx + 2) + '" cy="63" r="1" fill="#fff"/>' + line('M' + (cx - 8) + ' 52Q' + cx + ' 46 ' + (cx + 8) + ' 52', '#241a3a', 2.6); };
    var back = { long: 'M60 12C20 12 20 55 22 80L16 112Q35 106 40 92H80Q85 106 104 112L98 80C100 55 100 12 60 12Z', bob: 'M60 14C24 14 22 50 24 86Q36 94 44 84H76Q84 94 96 86C98 50 96 14 60 14Z', spiky: 'M60 10L44 16 30 14 30 28 16 34 26 46 18 66 32 66 34 82H86L88 66 102 66 94 46 104 34 90 28 90 14 76 16Z' }[f[4]];
    var bangs = { long: 'M30 56C26 22 50 16 62 17C86 18 96 34 90 62Q84 46 80 36Q76 46 68 50Q70 40 68 32Q56 50 38 50Q44 44 45 37Q34 44 30 56Z', bob: 'M30 54C28 26 42 17 60 17S94 26 90 54L82 42 76 49 68 40 60 49 52 40 44 49 38 42Z', spiky: 'M29 58L30 34 44 18 66 14 86 24 92 42 90 58 82 40 80 52 70 34 66 50 56 34 50 48 44 36 36 46Z' }[f[4]];
    var extra = { clip: line('M76 30l10 6M74 35l10 6', '#ffe066', 3), cat: path('M30 30L28 4 50 20ZM90 30L92 4 70 20Z', hair) + path('M33 24L32 12 43 20ZM87 24L88 12 77 20Z', '#ffc2d8'), phones: line('M24 58C20 0 100 0 96 58', '#20243f', 6) + '<rect x="19" y="50" width="12" height="24" rx="6" fill="#ff7a45"/><rect x="89" y="50" width="12" height="24" rx="6" fill="#ff7a45"/>', glasses: '<g fill="none" stroke="#2a2350" stroke-width="1.8"><circle cx="47" cy="58" r="11"/><circle cx="73" cy="58" r="11"/><path d="M58 57h4"/></g>', scar: line('M76 68l9 8', '#c45a55', 2) }[x] || '';
    return '<svg viewBox="0 0 120 120" aria-hidden="true" style="width:100%;height:100%;border-radius:50%;display:block"><rect width="120" height="120" fill="' + f[0] + '"/><circle cx="92" cy="20" r="34" fill="#fff" opacity=".25"/>' + path(back, hair) +
      path('M20 120Q24 94 50 90H70Q96 94 100 120Z', f[3]) + path('M51 76H69V93Q60 101 51 93Z', '#f2c4ad') + path('M34 46C34 24 86 24 86 46V60C86 72 70 86 60 88C50 86 34 72 34 60Z', '#ffe0cc') +
      one(47) + one(73) + '<g fill="#ff7f9d" opacity=".4"><ellipse cx="41" cy="70" rx="6" ry="3"/><ellipse cx="79" cy="70" rx="6" ry="3"/></g>' + line('M59 66l2 3', '#d99a85', 1.4) + line('M55 75Q60 79 65 75', '#9c4256', 2) + path(bangs, hair) + line('M42 28Q56 19 72 24', '#ffffff66', 3) + extra + '</svg>';
  }
  // Square 128px JPEG, small enough for chat's local picture limit.
  function shrink(src, done) { var img = new Image(); img.onload = function () { var c = el('canvas', { width: 128, height: 128 }), m = Math.min(img.width, img.height); c.getContext('2d').drawImage(img, (img.width - m) / 2, (img.height - m) / 2, m, m, 0, 0, 128, 128); done(c.toDataURL('image/jpeg', .85)); }; img.onerror = function () { done(null); }; img.src = src; }
  function syncChat() {
    var write = function (pic) {
      try { var c = JSON.parse(localStorage.getItem('halo:chat:profile')) || {}; if (data.name.length >= 2) c.name = data.name; else c.name = c.name || 'Guest'; c.color = data.color || c.color || '#2b7bff'; if (pic) c.avatar = pic; localStorage.setItem('halo:chat:profile', JSON.stringify(c)); } catch (e) {}
    };
    if (data.avatar === 'photo') return write(data.photo);
    shrink('data:image/svg+xml,' + encodeURIComponent(face(data.avatar).replace('<svg ', '<svg xmlns="http://www.w3.org/2000/svg" width="128" height="128" ').replace('border-radius:50%;', '')), write);
  }
  document.head.append(el('style', { textContent: '.hw .hw-av{width:84px;height:84px;padding:0;overflow:hidden}.hw-me{width:128px;height:128px}' }));
  window.haloAvatar = function () { return face(data.avatar || 'Aki'); };
  var logo = function () { return el('img', { className: 'hw-logo', src: '/img/chat/halo.png', alt: 'HALO', style: 'width:130px;border-radius:50%' }); };
  var pick = function (items, chosen, fn) { var row = el('div', { className: 'hw-row' }); items.forEach(function (it) { var b = btn('', function () { [].forEach.call(row.children, function (c) { c.setAttribute('aria-pressed', c === b); }); fn(it[0]); }, it[2]); b.append(it[1]); b.setAttribute('aria-label', it[0]); if (it[2] === 'hw-sw') b.style.background = it[0]; b.setAttribute('aria-pressed', it[0] === chosen); row.append(b); }); return row; };
  var card = function (title, hint, fn) { var b = btn('', fn, 'hw-pick'); b.insertAdjacentHTML('afterbegin', icons[/PIN/.test(title) ? 'pin' : 'guest']); b.append(el('b', { textContent: title }), el('small', { textContent: hint })); return b; };
  function prefs() { document.documentElement.classList.toggle('hw-calm', !!data.calm); document.documentElement.classList.toggle('hw-big', !!data.big); document.documentElement.style.setProperty('--hw', data.color || '#2b7bff'); }
  function screen(title, kids) { var s = el('div', { className: 'hw' }, [el('div', { className: 'hw-card' }, [el('h1', { textContent: title })].concat(kids))]); s.setAttribute('role', 'dialog'); s.addEventListener('keydown', function (e) { e.stopPropagation(); }); var card = s.firstChild, mark = card.querySelector('.hw-logo'); if (mark) card.prepend(mark);
    var step = [/^Welcome to/, /^Choose/, /^(Your profile|Set your)/, /ready/].findIndex(function (re) { return re.test(title); });
    if (step >= 0 && !data.done || step === 3) { var dots = el('div', { className: 'hw-dots' }); for (var i = 0; i < 4; i++) dots.append(el('i', { className: i === step ? 'on' : '' })); card.prepend(dots); }
    document.body.append(s); return s; }
  var p = function (t) { return el('p', { textContent: t }); };
  var toggle = function (label, k) { var c = el('input', { type: 'checkbox', checked: !!data[k], onchange: function () { data[k] = c.checked; prefs(); } }); return el('label', {}, [c, ' ' + label]); };

  function welcome() {
    var s = screen('Welcome to HALO OS', [logo(), p('Your desktop in the browser. Setup takes about a minute.'), toggle('Reduce motion', 'calm'), toggle('Larger setup text', 'big'), btn('Get started', function () { s.remove(); signIn(); }, 'go')]);
  }
  function signIn() {
    var s = screen('Choose how to start', [p('Guest data and PIN stay on this device only and do not sync.'),
      el('div', { className: 'hw-cards' }, [card('Device PIN', 'Lock your HALO screen on this device.', function () { s.remove(); makePinScreen(profile); }),
      card('Guest', 'Start right away with no lock.', function () { s.remove(); delete data.pin; profile(); })])]);
  }
  function makePinScreen(next) {
    var a = el('input', { type: 'password', placeholder: 'PIN (4 or more)', autocomplete: 'new-password' }), b = el('input', { type: 'password', placeholder: 'Confirm PIN', autocomplete: 'new-password' }), msg = p('This locks the screen. It does not encrypt your data.');
    var s = screen('Set your PIN', [a, b, msg, btn('Save PIN', async function () {
      var lib = await pinLib;
      if (!lib.validPin(a.value) || a.value !== b.value) { msg.textContent = 'PINs must match and be 4 to 64 characters.'; return; }
      data.pin = await lib.makePin(a.value); data.fails = 0; s.remove(); next();
    }, 'go'), btn('Back', function () { s.remove(); data.done ? null : signIn(); })]);
  }
  function profile() {
    var name = el('input', { placeholder: 'Display name', maxLength: 32, value: data.name || '' });
    if (!FACES[data.avatar] && data.avatar !== 'photo') data.avatar = 'Aki';
    var upload = el('input', { type: 'file', accept: 'image/*', onchange: function () {
      if (!upload.files[0]) return; var url = URL.createObjectURL(upload.files[0]);
      shrink(url, function (pic) { URL.revokeObjectURL(url); if (!pic) return alert('That file is not a picture this browser can read.'); data.photo = pic; data.avatar = 'photo'; data.name = name.value; s.remove(); profile(); });
    } });
    var walls = ['Crown', 'F-1', 'SnowFox', 'Todo', 'sukuna-fire'].filter(function (k) { return wallpaperRegistry[k]; }).map(function (k) {
      var u = wallpaperRegistry[k].url, video = /mp4$/i.test(u);
      return [k, el(video ? 'video' : 'img', video ? { src: u + '#t=1', muted: true, preload: 'metadata' } : { src: u, alt: '' }), 'hw-wall'];
    });
    var s = screen('Your profile', [name, pick(Object.keys(FACES).map(function (n) { return [n, el('span', { innerHTML: face(n), style: 'display:block;width:100%;height:100%' }), 'hw-av']; }), data.avatar, function (a) { data.avatar = a; }),
      el('label', {}, ['Use your own picture: ', upload]), p('Accent color'), pick(['#2b7bff', '#9b5cff', '#ff4d8d', '#ff8a3d', '#22c55e', '#06b6d4'].map(function (c) { var dot = el('span'); return [c, dot, 'hw-sw']; }), data.color || '#2b7bff', function (c) { data.color = c; prefs(); }), p('Wallpaper'), pick(walls, data.wall, function (k) { data.wall = k; }), btn('Finish setup', function () {
      data.name = name.value.trim() || 'Guest'; data.done = true;
      var ok = save(); s.remove(); syncChat();
      if (data.wall) { var mode = window.wpMode; window.wpMode = 'both'; setWallpaper(data.wall); window.wpMode = mode; }
      if (editing) { editing = false; return; }
      var f = screen('Your HALO experience is ready.', [el('div', { className: 'hw-me', innerHTML: face(data.avatar) }), p('Welcome, ' + data.name + '.'), p(ok ? 'Preferences saved on this device.' : 'This browser blocked storage, so setup will not be remembered.'),
        btn('Enter HALO OS', function () { f.remove(); if (typeof skipBootSequence === 'function') skipBootSequence(); unlock(); setTimeout(function () { tour(0); }, 900); }, 'go')]);
    }, 'go')]);
  }

  var unlock = window.unlockSystem, asking = false, editing = false;
  // The boot videos are not in every copy of the project: show a loading screen instead of a black one.
  var boot = window.startBootSequence;
  window.startBootSequence = function () {
    boot();
    var src = document.getElementById('boot-video').getAttribute('src') || 'Videos/Boot.mp4';
    fetch(src, { method: 'HEAD' }).then(function (r) {
      if (r.ok && /^video/.test(r.headers.get('content-type') || '')) return;
      var bar = el('progress'), s = screen('Loading HALO OS', [logo(), bar]);
      setTimeout(function () { s.remove(); skipBootSequence(); }, 1800);
    }).catch(function () {});
  };
  window.unlockSystem = function () {
    if (!get().pin) return unlock();
    if (asking) return; asking = true;
    var i = el('input', { type: 'password', placeholder: 'PIN' }), msg = p(''), until = 0;
    async function attempt() {
      if (Date.now() < until) return;
      var r = await (await pinLib).checkPin(i.value, data.pin);
      if (r.ok) { data.fails = 0; save(); s.remove(); asking = false; unlock(); return; }
      data.fails = (data.fails || 0) + 1; save(); i.value = '';
      var wait = (await pinLib).delayAfter(data.fails); until = Date.now() + wait;
      msg.textContent = 'Wrong PIN.' + (wait ? ' Wait ' + wait / 1000 + ' s.' : '');
    }
    i.onkeydown = function (e) { if (e.key === 'Enter') attempt(); };
    var s = screen('Unlock HALO', [i, msg, btn('Unlock', attempt, 'go'), btn('Forgot PIN: reset HALO Welcome', function () {
      if (msg.dataset.sure) { localStorage.removeItem(KEY); location.reload(); } else { msg.dataset.sure = 1; msg.textContent = 'This erases your PIN and profile. Press again to confirm.'; }
    })]); i.focus();
  };

  var apps = function () { return typeof APPS === 'object' ? Object.keys(APPS).map(function (id) { return { id: id, title: APPS[id].title }; }) : []; };
  var find = function (re) { return apps().find(function (a) { return re.test(a.title); }); };
  function steps() {
    var list = [['Desktop', 'Your apps and windows live here.', '#desktop-area'], ['Start menu', 'Pinned apps and power options.', '#dock-container .dock-item', function () { toggleStartMenu(); }],
      ['App launcher', 'Every installed app.', '#dock-container .dock-item:nth-child(3)', function () { toggleAppDrawer(); }], ['Taskbar', 'Pin, open and switch apps.', '#dock-container'], ['Windows', 'Drag, resize, split and maximize open apps.', '#windows-layer']];
    [[/browser/i, 'Browse with tabs, bookmarks and your proxy settings.'], [/cinema|movie/i, 'Watch films and shows.'], [/game/i, 'Play games.'], [/file|explorer/i, 'Manage your files and folders.'], [/setting|config/i, 'Change how HALO behaves.']].forEach(function (x) {
      var a = find(x[0]); if (a) list.push([a.title, x[1], '.dock-item[data-id="' + a.id + '"]', function () { toggleApp(a.id); }]);
    });
    list.push(['Search', 'Press Ctrl+K (Cmd+K on Mac) to find and open any app.', '.hw-help', spotlight]);
    return list;
  }
  var ring, tip;
  function end() { if (ring) ring.remove(); if (tip) tip.remove(); }
  function tour(n, only) {
    end(); var list = steps(), s = list[n]; if (!s) return;
    var t = document.querySelector(s[2]) || document.getElementById('dock-container'), r = t.getBoundingClientRect();
    ring = el('div', { className: 'hw-ring' }); Object.assign(ring.style, { left: r.left + 'px', top: r.top + 'px', width: Math.max(0, r.width - 6) + 'px', height: Math.max(0, r.height - 6) + 'px' });
    var done = function () { data.toured = true; save(); end(); };
    tip = el('div', { className: 'hw-tip' }, [el('b', { textContent: s[0] + (only ? '' : ' (' + (n + 1) + ' of ' + list.length + ')') }), p(s[1]),
      !only && n > 0 && btn('Previous', function () { tour(n - 1); }), !only && btn(n === list.length - 1 ? 'Finish' : 'Next', function () { n === list.length - 1 ? done() : tour(n + 1); }, 'go'),
      s[3] && btn('Try it', function () { done(); s[3](); }), btn(only ? 'Close' : 'Skip', done)]);
    tip.onclick = function (e) { e.stopPropagation(); };
    document.body.append(ring, tip);
  }
  function help() {
    var s = screen('Help', [btn('Replay full tour', function () { s.remove(); tour(0); }, 'go')].concat(steps().map(function (x, n) { return btn(x[0], function () { s.remove(); tour(n, true); }); }),
      [btn('Edit profile', function () { s.remove(); editing = true; profile(); }), btn(data.pin ? 'Change PIN' : 'Add PIN', function () {
        var go = function () { makePinScreen(function () { save(); }); }; s.remove();
        if (!data.pin) return go();
        window.unlockSystem(); var t = setInterval(function () { if (!asking) { clearInterval(t); go(); } }, 300);
      }), btn('Close', function () { s.remove(); })]));
  }
  function spotlight() {
    if (document.querySelector('.hw')) return;
    var box = el('div'), q = el('input', { placeholder: 'Search apps', oninput: draw }), s = screen('Spotlight', [q, box, btn('Close', function () { s.remove(); })]);
    function hits() { return apps().filter(function (a) { return a.title.toLowerCase().includes(q.value.toLowerCase()); }).slice(0, 8); }
    function open(a) { s.remove(); toggleApp(a.id); }
    function draw() { box.replaceChildren.apply(box, hits().map(function (a) { return btn(a.title, function () { open(a); }); })); }
    q.onkeydown = function (e) { if (e.key === 'Escape') s.remove(); if (e.key === 'Enter' && hits()[0]) open(hits()[0]); };
    draw(); q.focus();
  }
  addEventListener('DOMContentLoaded', function () {
    prefs(); document.body.append(btn('Help', help, 'hw-help'));
    addEventListener('keydown', function (e) { var locked = document.getElementById('lock-screen').classList.contains('active'); if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k' && !locked) { e.preventDefault(); spotlight(); } });
    if (!data.done) welcome();
  });
})();
