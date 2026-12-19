// Animated starfield for the HALO home screen. Builds three parallax layers of stars inside #starfield
// (the first child of #viewport, behind the transparent .newtab) and lets CSS drift and twinkle them.
//
// Each layer is 200% tall and drifts from 0 to -50% of its own height (exactly one viewport). To make
// that loop seamless, every star is placed twice: once in the top half of the layer and once in the
// bottom half, 50% lower. When the animation restarts, the bottom copy sits exactly where the top copy
// started, so nothing ever jumps.
(function () {
  var box = document.getElementById('starfield');
  if (!box || box.dataset.ready) return;
  box.dataset.ready = '1';
  var root = document.documentElement;
  var calm = root.dataset.motion === '0';
  var low = root.dataset.lowdetail === '1';
  try { if (matchMedia('(prefers-reduced-motion: reduce)').matches) calm = true; } catch (e) {}

  // far / mid / near: counts are per half (so this many stars are on screen at once).
  var layers = [
    { cls: 'sf-far', n: low ? 22 : 66, min: 1.1, max: 1.9, glow: 0 },
    { cls: 'sf-mid', n: low ? 15 : 44, min: 1.6, max: 2.6, glow: 3 },
    { cls: 'sf-near', n: low ? 6 : 18, min: 2.2, max: 3.8, glow: 7 }
  ];
  var tints = ['#ffffff', '#ffffff', '#ffffff', '#e8efff', '#d4e2ff', '#ffeccf', '#c4d6ff'];
  var rnd = function (a, b) { return a + Math.random() * (b - a); };

  layers.forEach(function (L) {
    var layer = document.createElement('div');
    layer.className = 'sf-layer ' + L.cls;
    var frag = document.createDocumentFragment();
    for (var i = 0; i < L.n; i++) {
      var size = rnd(L.min, L.max).toFixed(2) + 'px', tint = tints[(Math.random() * tints.length) | 0];
      var x = rnd(0, 100).toFixed(2) + '%';
      var y = rnd(0, 50);
      var o = rnd(.5, 1).toFixed(2), tw = rnd(2.4, 6.5).toFixed(2) + 's', td = (-rnd(0, 7)).toFixed(2) + 's';
      var glow = L.glow ? '0 0 ' + L.glow + 'px ' + Math.max(1, L.glow / 3).toFixed(1) + 'px ' + tint : '';
      for (var k = 0; k < 2; k++) {
        var s = document.createElement('i');
        s.className = 'sf-star';
        s.style.left = x;
        s.style.top = (y + k * 50).toFixed(2) + '%';
        s.style.width = size;
        s.style.height = size;
        s.style.background = tint;
        s.style.setProperty('--o', o);
        s.style.setProperty('--tw', tw);
        s.style.setProperty('--td', td);
        if (glow) s.style.boxShadow = glow;
        frag.appendChild(s);
      }
    }
    layer.appendChild(frag);
    box.appendChild(layer);
  });

  // Two shooting stars now and then (CSS hides them when motion is reduced).
  if (!calm && !low) {
    for (var j = 0; j < 2; j++) {
      var sh = document.createElement('i');
      sh.className = 'sf-shoot s' + j;
      box.appendChild(sh);
    }
  }
})();
