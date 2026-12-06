/* How we deliver Zen. One backyard sits behind the whole page. Every block of words carries the
   scene it belongs to (data-s), and the scene is blended between blocks exactly as you scroll, so
   the words and the picture always move together. In the chapters the tub opens into a cutaway. */
(function () {
  var main = document.querySelector('main.hz');
  if (!main) return;
  var reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var clamp = function (x, a, b) { return Math.min(b, Math.max(a, x)); };
  var lerp = function (a, b, t) { return a + (b - a) * t; };
  var smooth = function (a, b, x) { var t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
  var $ = function (root, sel) { return root.querySelector(sel); };
  var $$ = function (root, sel) { return Array.prototype.slice.call(root.querySelectorAll(sel)); };
  var NS = 'http://www.w3.org/2000/svg';
  var el = function (tag, attrs, parent) { var n = document.createElementNS(NS, tag); for (var k in attrs) n.setAttribute(k, attrs[k]); if (parent) parent.appendChild(n); return n; };

  /* ---------- The welcome screen: a warmer hello for people Noah sent ---------- */
  var from = '';
  try { from = new URLSearchParams(location.search).get('from') || ''; } catch (e) {}
  if (/^(noah|messenger|instagram)$/.test(from)) {
    var eye = $(main, '.hz-cover-eye'); if (eye) eye.textContent = 'Noah sent you? Welcome.';
  }
  // From an ad: they just watched Shaun's video, so skip the reading and put a big Play button front and centre.
  if (/^fbad/.test(from)) {
    var qc = $(main, '.hz-cover');
    if (qc) {
      qc.classList.add('hz-quick');
      var qe = $(qc, '.hz-cover-eye'); if (qe) qe.textContent = 'You saw the video. Here\u2019s the whole story.';
      var qs = $(qc, '.hz-start'); if (qs) qs.innerHTML = '<span class="i-play" aria-hidden="true"></span>Play';
      var qn = $(qc, '.hz-cover-note'); if (qn) qn.textContent = 'Narrated, about 8 minutes. Tap Play and sit back. Pause any time.';
    }
  }
  var go = function (sel) {
    var t = $(document, sel); if (!t) return;
    t.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'start' });
  };
  $$(main, '.hz-start').forEach(function (a) {
    a.addEventListener('click', function (e) { e.preventDefault(); go(a.getAttribute('href')); });
  });

  // Arriving with a chapter in the link (Start on the homepage goes to #why): land there once the scene has laid out.
  if (location.hash && /^#[a-z-]+$/.test(location.hash)) {
    var land = function () { var t = $(document, location.hash); if (t) t.scrollIntoView({ block: 'start' }); };
    if (document.readyState === 'complete') setTimeout(land, 60); else window.addEventListener('load', function () { setTimeout(land, 60); });
  }

  /* ---------- The chapter bar: where they are in the presentation ---------- */
  (function () {
    var bar = $(main, '.hz-progress'), cover = $(main, '.hz-cover'), fz = $(main, '#find-your-zen');
    if (!bar || !cover || !fz) return;
    var fill = $(bar, '.hz-progress-bar span');
    var links = $$(bar, '[data-t]').map(function (a) { return { a: a, t: $(document, a.getAttribute('data-t')) }; }).filter(function (l) { return l.t; });
    var cur = -1, ticking = false;
    // Minutes left, from how far through the story they are (data-minutes on the bar = the whole presentation).
    var total = parseFloat(bar.getAttribute('data-minutes') || '0'), left = null;
    if (total) { left = document.createElement('span'); left.className = 'hz-left'; bar.appendChild(left); }
    // How far they've got: saved on this device so they can pick up where they left off, sent anonymously so
    // Shaun's evening email shows where people stop, and told to the Meta pixel for a "started, didn't finish" audience.
    var VID = (function () { try { var v = localStorage.getItem('azVid'); if (!v) { v = Math.random().toString(36).slice(2) + Date.now().toString(36); localStorage.setItem('azVid', v); } return v; } catch (e) { return ''; } })();
    var SRC = (function () { try { var q = (new URLSearchParams(location.search).get('from') || '').toLowerCase().replace(/[^a-z0-9-]/g, '').slice(0, 30); return q || sessionStorage.getItem('azFrom') || ''; } catch (e) { return ''; } })();
    var best = -1;
    try { var saved = JSON.parse(localStorage.getItem('az-pres') || 'null'); if (saved && Date.now() - saved.t < 14 * 864e5) best = saved.i; } catch (e) {}
    var startBest = best;
    function tell(i, form, booked) {
      if (!VID) return;
      try {
        fetch('https://zfqzajshbjfmflbttabq.supabase.co/rest/v1/rpc/track_pres', { method: 'POST', keepalive: true,
          headers: { apikey: 'sb_publishable_Eao54p2Rys-aF9nmwptL1Q_w8vkQsLz', 'Content-Type': 'application/json' },
          body: JSON.stringify({ p_vid: VID, p_src: SRC, p_furthest: i + 1, p_chapter: i > -1 ? links[i].a.getAttribute('data-t').slice(1) : 'start', p_form: !!form, p_booked: !!booked }) }).catch(function () {});
      } catch (e) {}
    }
    function reached(i) {
      if (i <= best) return;
      best = i;
      var ch = links[i].a.getAttribute('data-t').slice(1);
      try { localStorage.setItem('az-pres', JSON.stringify({ i: i, ch: ch, t: Date.now() })); } catch (e) {}
      tell(i);
      try {
        if (window.fbq) {
          fbq('trackCustom', 'PresentationChapter', { chapter: ch, step: i + 1 });
          if (i === links.length - 1) fbq('trackCustom', 'PresentationFinished');
        }
      } catch (e) {}
    }
    tell(-1);
    // The chapter bar is buttons (Shaun, Dec 5, 2026): more control over what they hear means more of them keep watching.
    links.forEach(function (l) {
      l.a.addEventListener('click', function () {
        var y = l.t.getBoundingClientRect().top + window.scrollY - (bar.offsetHeight + 52);
        window.scrollTo({ top: Math.max(0, y), behavior: reduce ? 'auto' : 'smooth' });
        try { window.fbq && fbq('trackCustom', 'ChapterJump', { chapter: l.a.getAttribute('data-t').slice(1) }); } catch (e) {}
      });
    });
    document.addEventListener('az:fzdone', function (e) { tell(links.length - 1, true, !!(e.detail && e.detail.visit)); });
    // Welcome back: pick up where you left off.
    (function () {
      if (startBest < 1 || startBest >= links.length - 1 || location.hash) return;
      var wrap = $(cover, '.wrap'), start = $(cover, '.hz-start');
      if (!wrap || !start) return;
      var name = links[startBest].a.textContent.replace(/^\s*\d+\s*/, '');
      var p = document.createElement('p'); p.className = 'hz-resume';
      p.innerHTML = 'Welcome back. <a href="' + links[startBest].a.getAttribute('data-t') + '">Pick up where you left off: ' + name + '</a>';
      start.insertAdjacentElement('afterend', p);
      p.querySelector('a').addEventListener('click', function (e) { e.preventDefault(); go(this.getAttribute('href')); });
    })();
    function update() {
      ticking = false;
      var y = window.scrollY, H = window.innerHeight;
      var start = cover.offsetTop + cover.offsetHeight * 0.6, end = fz.offsetTop - H * 0.3;
      bar.hidden = y < start;
      var frac = clamp((y - start) / Math.max(1, end - start), 0, 1);
      fill.style.width = (frac * 100).toFixed(1) + '%';
      if (left) left.textContent = frac > 0.97 ? 'Almost there' : 'About ' + Math.max(1, Math.ceil(total * (1 - frac))) + ' min left';
      var i = -1;
      links.forEach(function (l, k) { if (l.t.getBoundingClientRect().top < H * 0.45) i = k; });
      if (i !== cur) {
        cur = i;
        if (i > -1) reached(i);
        links.forEach(function (l, k) {
          if (k === i) l.a.setAttribute('aria-current', 'step'); else l.a.removeAttribute('aria-current');
          l.a.classList.toggle('done', k < i);
        });
        if (i > -1 && links[i].a.scrollIntoView && !bar.hidden) {
          var ol = links[i].a.parentNode.parentNode, a = links[i].a;
          ol.scrollTo({ left: a.offsetLeft - ol.clientWidth / 2 + a.offsetWidth / 2, behavior: reduce ? 'auto' : 'smooth' });
        }
      }
    }
    window.addEventListener('scroll', function () { if (!ticking) { ticking = true; requestAnimationFrame(update); } }, { passive: true });
    window.addEventListener('resize', update);
    update();
  })();

  /* ---------- Find your Zen is built into the end of the page ---------- */
  document.addEventListener('click', function (ev) {
    var a = ev.target.closest && ev.target.closest('a[href*="/find-your-zen/"], a[href="#find-your-zen"]');
    if (!a || !$(document, '#fzForm')) return;
    try { if (new URL(a.href, location.href).searchParams.get('model')) return; } catch (e) {}
    ev.preventDefault();
    go('#find-your-zen');
  }, true);

  /* ---------- What they want most ---------- */
  var USE = { sleep: 'sleep', muscles: 'recovery', together: 'family', escape: 'unwind', all: ['unwind', 'family', 'recovery', 'sleep'] };
  var goal = '';
  try { goal = localStorage.getItem('az-goal') || ''; } catch (e) {}
  function setGoal(g) {
    goal = USE[g] ? g : '';
    if (goal) document.documentElement.setAttribute('data-goal', goal); else document.documentElement.removeAttribute('data-goal');
    $$(document, '.hz-goal').forEach(function (b) { b.setAttribute('aria-pressed', b.dataset.goal === goal ? 'true' : 'false'); });
    try { if (goal) localStorage.setItem('az-goal', goal); else localStorage.removeItem('az-goal'); } catch (e) {}
    try { document.dispatchEvent(new CustomEvent('az-goal', { detail: USE[goal] || '' })); } catch (e) {}
  }
  setGoal(goal);

  /* ---------- Christmas: the December 1 cutoff disappears once it has passed ---------- */
  if (Date.now() > Date.parse('2026-12-02T08:00:00Z')) $$(document, '.hz-xmas').forEach(function (n) { n.remove(); });

  /* ---------- The close: confirm their why, then one positive step (Find mine) ---------- */
  var GOALSAY = {
    sleep: 'better sleep', muscles: 'relief for your sore muscles', together: 'more time together',
    escape: 'a quiet escape every night', all: 'all of it: better sleep, relief for sore muscles, time together and a quiet escape'
  };
  var askGoal = $(main, '.hz-ask-goal'), fzSec = $(main, '#find-your-zen');
  function sayGoal() { if (askGoal) askGoal.textContent = GOALSAY[goal] || 'a place of peace at home'; }
  sayGoal();
  document.addEventListener('az-goal', sayGoal);
  if (fzSec) {
    fzSec.classList.add('asking');
    $$(fzSec, '[data-ans]').forEach(function (b) {
      b.addEventListener('click', function () {
        fzSec.dataset.ans = b.dataset.ans;
        $$(fzSec, '[data-ans]').forEach(function (x) { x.setAttribute('aria-pressed', x === b ? 'true' : 'false'); });
        $(fzSec, '.hz-ask-say').textContent = 'Let\u2019s find yours. Five quick questions, and we\u2019ll show you the two hot tubs that fit you best, with why, plus a $500 coupon toward your hot tub as a thank-you for watching. Then Shaun sets up your free in-home consultation to make sure the one that fits you fits your space too.';
        fzSec.classList.remove('asking');
        fzSec.classList.add('answered');
        if (window.AZfzStep) window.AZfzStep(1);
        try { window.fbq && fbq('trackCustom', 'FindMineTapped'); } catch (e) {}
        var r = $(fzSec, '.hz-ask-reply');
        if (r) r.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'start' });
      });
    });
  }
  $$(document, '.hz-goal').forEach(function (b) {
    b.addEventListener('click', function () { setGoal(goal === b.dataset.goal ? '' : b.dataset.goal); });
  });

  /* ---------- Build the backyard ---------- */
  var world = $(document, '.hz-world');
  if (!world) return;
  var svg = $(world, '.w-svg'), snowSvg = $(world, '.w-snow');
  var layers = $$(world, '.w-layer').map(function (g) { return { g: g, d: parseFloat(g.dataset.depth) }; });
  var rnd = (function () { var x = 7; return function () { x = (x * 16807) % 2147483647; return (x - 1) / 2147483646; }; })();
  var stars = $(world, '.w-stars');
  for (var i = 0; i < 160; i++) el('circle', { cx: (rnd() * 4400 - 2200).toFixed(0), cy: (-1150 + rnd() * 900).toFixed(0), r: (0.6 + rnd() * 1.8).toFixed(1), opacity: (0.35 + rnd() * 0.65).toFixed(2) }, stars);
  var tp = '';
  for (var x = -2700; x < 2700; x += 40 + rnd() * 60) {
    var h = 110 + rnd() * 170, w = h * 0.42, y0 = -90 - rnd() * 20;
    for (var t = 0; t < 3; t++) { var yb = y0 - t * h * 0.28, ww = w * (1 - t * 0.25); tp += 'M' + (x - ww / 2).toFixed(0) + ' ' + yb.toFixed(0) + 'L' + x.toFixed(0) + ' ' + (yb - h * 0.5).toFixed(0) + 'L' + (x + ww / 2).toFixed(0) + ' ' + yb.toFixed(0) + 'Z'; }
  }
  el('path', { d: tp }, $(world, '.w-trees'));
  var bulbs = $(world, '.w-bulbs');
  for (var b = 0; b <= 14; b++) {
    var q = b / 14, bx = (1 - q) * (1 - q) * -700 + 2 * (1 - q) * q * -80 + q * q * 640, by = (1 - q) * (1 - q) * -470 + 2 * (1 - q) * q * -300 + q * q * -430;
    el('circle', { cx: bx, cy: by + 14, r: 30, fill: 'url(#w-bulb)' }, bulbs);
    el('circle', { cx: bx, cy: by + 14, r: 6, fill: '#ffe2a8' }, bulbs);
  }
  var flakes = [];
  for (var f = 0; f < 110; f++) flakes.push({ x: rnd(), y: rnd(), r: 1 + rnd() * 2.6, v: 0.04 + rnd() * 0.08, s: rnd() * 6, n: el('circle', { r: 2 }, snowSvg) });
  var loop = $(world, '.w-pipe:not(.w-pipe-bg)'), loopLen = loop.getTotalLength(), dotsG = $(world, '.w-dots'), dots = [];
  for (var d = 0; d < 26; d++) dots.push(el('circle', { r: 3.2 }, dotsG));
  var pipes = $$(world, '.w-pipe'), jet = $(world, '.w-jet'), jlines = $$(world, '.w-jl'), wet = $(world, '.w-wet'), motor = $(world, '.w-motor'), pump = $(world, '.w-pump');

  /* ---------- Scenes ---------- */
  var DEF = { night: .7, tv: 0, lights: 1, person: 1, snow: 0, shade: .12, scrim: 1, top: 0, z: 1.1, cx: 0, cy: 0, fx: .68, cut: 0, pw: 1, jet: 1, knots: 0, prick: 0, warm: 0, labels: 0, flow: 0, speed: 1, murk: 0, bub: 0, specks: 0, uv: 0, big: 1, press: 0, hot: 0, foam: 0, leak: 0, cold: 0, aq: 0, heat: 0, six: 0, car: 0, buzz: 0, door: 0, xmas: 0, van: 0, truck: 0, load: 0, gift: 0, chem: 0, bill: 0 };
  var beats = $$(main, '[data-s]').map(function (n) {
    var s = Object.assign({}, DEF);
    n.dataset.s.split(/\s+/).forEach(function (kv) { var p = kv.split(':'); if (p.length === 2) s[p[0]] = parseFloat(p[1]); });
    return { n: n, s: s, inner: $(n, '.b-in'), cnt: $$(n, '.cnt') };
  });

  var DUSK = { sky1: [30, 42, 79], sky2: [138, 74, 106], sky3: [243, 154, 74], m1: [58, 51, 80], m2: [42, 36, 56], tree: [26, 26, 34], ground: [28, 26, 28], house: [36, 30, 34], deck: [58, 44, 36], cab: [43, 34, 28], shell: [205, 200, 192] };
  var NIGHT = { sky1: [2, 4, 11], sky2: [10, 20, 38], sky3: [24, 40, 62], m1: [18, 26, 42], m2: [11, 18, 32], tree: [7, 10, 16], ground: [10, 12, 16], house: [14, 15, 20], deck: [24, 19, 16], cab: [22, 18, 15], shell: [120, 140, 150] };
  var mixc = function (a, b, t) { return 'rgb(' + a.map(function (v, i) { return Math.round(lerp(v, b[i], t)); }).join(',') + ')'; };
  var VARS = ['night', 'tv', 'lights', 'person', 'snow', 'shade', 'cut', 'knots', 'prick', 'warm', 'labels', 'flow', 'murk', 'bub', 'specks', 'uv', 'press', 'hot', 'foam', 'leak', 'cold', 'aq', 'heat', 'six', 'car', 'buzz', 'door', 'xmas', 'van', 'truck', 'load', 'gift', 'chem', 'bill'];

  // Where we are: blend the two blocks either side of the middle of the screen.
  function state() {
    var H = window.innerHeight, mid = H / 2, centres = beats.map(function (b) { var r = b.n.getBoundingClientRect(); b.r = r; return r.top + r.height / 2; });
    var i = 0;
    while (i < beats.length - 1 && centres[i + 1] <= mid) i++;
    if (i === beats.length - 1 || centres[i] > mid) return Object.assign({}, beats[i].s);
    var a = beats[i], c = beats[i + 1];
    // Hold each scene while its words are in the middle, then move between them.
    var t = smooth(0.2, 0.8, (mid - centres[i]) / (centres[i + 1] - centres[i]));
    var o = {};
    for (var k in DEF) o[k] = lerp(a.s[k], c.s[k], t);
    return o;
  }

  var time = 0, flowPos = 0, last = 0;
  function render(now) {
    var dt = last ? Math.min(0.05, (now - last) / 1000) : 0; last = now; time += dt;
    var W = window.innerWidth, H = window.innerHeight, narrow = W / H < 0.8 || W < 700;
    var s = state();
    if (reduce) { s.z = Math.min(s.z, 1.6); s.cx = 0; s.cy = s.cut > 0.5 ? 140 : 0; }

    // Camera
    svg.setAttribute('viewBox', '0 0 ' + W + ' ' + H);
    var base = narrow ? W / 1000 : H / 1000, kz = narrow ? 0.5 : 0.4;
    var fx = narrow ? W * 0.5 : W * s.fx, fy = H * (narrow ? 0.72 : 0.64);
    if (!narrow && s.fx < 0.6 && s.top > 0.5) fy = H * 0.68;
    layers.forEach(function (l) {
      var sc = base * Math.exp(s.z * l.d * kz);
      l.g.setAttribute('transform', 'translate(' + fx.toFixed(1) + ' ' + fy.toFixed(1) + ') scale(' + sc.toFixed(4) + ') translate(' + (-s.cx * l.d).toFixed(1) + ' ' + (-s.cy * l.d).toFixed(1) + ')');
    });

    // Light, weather and what is shown
    var st = world.style;
    for (var k in DUSK) st.setProperty('--' + k, mixc(DUSK[k], NIGHT[k], s.night));
    VARS.forEach(function (k) { st.setProperty('--' + k, s[k].toFixed(3)); });
    st.setProperty('--scrim-l', (narrow ? 0 : s.scrim).toFixed(3));
    st.setProperty('--scrim-t', (narrow ? Math.max(s.top, s.scrim) : s.top).toFixed(3));
    world.classList.toggle('gone', main.getBoundingClientRect().bottom < H * 0.6);

    // Plumbing: skinny to wide, calm blue or straining under pressure
    var pw = lerp(3.5, 11, s.pw);
    var pc = mixc([100, 210, 255], [255, 120, 60], s.press);
    pipes.forEach(function (p, j) { p.setAttribute('stroke-width', (j === 0 ? pw + 4 : pw).toFixed(2)); if (j) p.setAttribute('stroke', pc); });
    var jitter = s.press > 0.5 && !reduce ? Math.sin(time * 70) * 0.8 * s.press : 0;
    pump.setAttribute('transform', 'translate(' + jitter.toFixed(2) + ' 0)');
    wet.setAttribute('r', lerp(13, 21, s.big).toFixed(2));
    motor.setAttribute('width', lerp(48, 64, s.big).toFixed(1)); motor.setAttribute('x', lerp(122, 104, s.big).toFixed(1));

    // The jet: a thin sharp stream or a wide warm one
    var a0 = lerp(1.2, 5, s.jet), a1 = lerp(1.6, 24, s.jet);
    jet.setAttribute('points', '-234,' + (110 - a0) + ' -154,' + (110 - a1) + ' -154,' + (110 + a1) + ' -234,' + (110 + a0));
    jet.setAttribute('opacity', (0.55 * s.cut).toFixed(2));
    jlines.forEach(function (l) { l.setAttribute('y2', (110 + parseFloat(l.dataset.k) * a1 * 0.7).toFixed(1)); l.style.opacity = s.jet; });

    // Water moving around the loop
    if (s.flow > 0.01 || s.cut > 0.01) {
      flowPos = (flowPos + dt * 70 * s.speed * (reduce ? 0 : 1)) % loopLen;
      dots.forEach(function (c, j) { var pt = loop.getPointAtLength((flowPos + j * loopLen / dots.length) % loopLen); c.setAttribute('cx', pt.x.toFixed(1)); c.setAttribute('cy', pt.y.toFixed(1)); });
    }

    // Snow
    if (s.snow > 0.01) {
      snowSvg.setAttribute('viewBox', '0 0 ' + W + ' ' + H);
      flakes.forEach(function (f) {
        if (!reduce) { f.y += f.v * dt; f.s += dt; if (f.y > 1.05) f.y = -0.05; }
        f.n.setAttribute('cx', ((f.x + Math.sin(f.s * 0.8) * 0.01) * W).toFixed(1)); f.n.setAttribute('cy', (f.y * H).toFixed(1)); f.n.setAttribute('r', f.r);
      });
    }

    // Words: each block fades with its distance from the middle, and counters run as it arrives
    beats.forEach(function (b) {
      if (!b.inner) return;
      var r = b.r, fr = b.n.classList.contains('flash') ? b.inner.getBoundingClientRect() : r; // flash payoffs: the sticky inner is what's on screen
      var c = fr.top + fr.height / 2, dist = Math.abs(c - H / 2) / H;
      b.inner.style.opacity = reduce ? 1 : (1 - smooth(0.22, 0.5, dist)).toFixed(3);
      b.cnt.forEach(function (n) {
        var ab = n.dataset.count.split('-'), u = clamp((H * 0.95 - r.top) / (H * 0.45), 0, 1);
        n.textContent = Math.round(lerp(+ab[0], +ab[1], reduce ? 1 : u));
      });
    });
    $$(main, '.b-cue').forEach(function (n) { n.classList.toggle('off', window.scrollY > 40); });

    requestAnimationFrame(render);
  }
  if (reduce) document.documentElement.classList.add('hz-still');
  requestAnimationFrame(render);
})();

/* ---------- Flash payoffs: "What this means for you" plays one big word at a time as they scroll ----------
   Tied to scroll, not a timer, so it never makes anyone wait: the next word is one flick away.
   "which means" travels as one small link between the big words, then the whole line settles in. */
(function () {
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  var beats = Array.prototype.slice.call(document.querySelectorAll('.how .b-you'));
  if (!beats.length) return;
  var items = beats.map(function (b) {
    var h2 = b.querySelector('h2'), raw = h2.textContent.trim().split(/\s+/), words = [];
    for (var i = 0; i < raw.length; i++) {
      if (raw[i].toLowerCase() === 'which' && /^means/i.test(raw[i + 1] || '')) { words.push({ t: 'which ' + raw[i + 1], link: true }); i++; }
      else words.push({ t: raw[i] });
    }
    var stage = document.createElement('p');
    stage.className = 'flash-word'; stage.setAttribute('aria-hidden', 'true');
    h2.parentNode.insertBefore(stage, h2);
    b.classList.add('flash');
    b.style.setProperty('--w', words.length);
    return { b: b, stage: stage, words: words, at: -2 };
  });
  function tick() {
    var H = window.innerHeight;
    items.forEach(function (it) {
      var r = it.b.getBoundingClientRect(), travel = Math.max(1, r.height - H);
      var p = Math.min(1, Math.max(0, -r.top / travel)), END = 0.9;
      var at = p >= END ? -1 : Math.min(it.words.length - 1, Math.floor(p / END * it.words.length));
      if (at === it.at) return;
      it.at = at;
      it.b.classList.toggle('done', at === -1);
      if (at >= 0) {
        var w = it.words[at];
        it.stage.textContent = w.t;
        it.stage.classList.toggle('link', !!w.link);
        it.stage.classList.remove('pop'); void it.stage.offsetWidth; it.stage.classList.add('pop');
      }
    });
  }
  var queued = false;
  window.addEventListener('scroll', function () { if (!queued) { queued = true; requestAnimationFrame(function () { queued = false; tick(); }); } }, { passive: true });
  window.addEventListener('resize', tick);
  tick();
})();

/* ---------- Play: the presentation moves itself, read aloud or read at their speed ----------
   Like the flash reader. With the voice on (the default), each screen plays its clip of the narration
   (assets/audio/pres/NN.mp3, one per screen in order, the last one at Find your Zen) and moves on when it
   ends; speeds are 1x, 1.25x and 1.5x. With the voice off, or for a screen with no clip yet, each screen is
   held for its words at 200, 250 or 300 words a minute. Touching, scrolling or a key pauses; Play resumes
   from wherever they are. It stops at Find your Zen, where they take the one step themselves. */
(function () {
  var main = document.querySelector('main.hz'), fz = document.getElementById('find-your-zen');
  if (!main || !fz) return;
  var reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var WPM = [200, 250, 300], RATE = [1, 1.25, 1.5], sp = 1, voiceOn = true;
  try {
    var sv = localStorage.getItem('az-speed'); if (sv !== null && +sv >= 0 && +sv <= 2) sp = +sv;
    if (localStorage.getItem('az-voice') === 'off') voiceOn = false;
  } catch (e) {}
  var steps = Array.prototype.slice.call(main.querySelectorAll('.b, .hz-panel:not(.hz-cover)')).filter(function (n) {
    return n.compareDocumentPosition(fz) & Node.DOCUMENT_POSITION_FOLLOWING;
  });
  var words = function (n) { return (n.querySelector('.b-in') || n).textContent.trim().split(/\s+/).length; };

  // The narration: which clips exist (clip i belongs to screen i; the one after the last screen is the close).
  var clips = {}, ver = '';
  fetch('/assets/audio/pres/manifest.json', { cache: 'no-cache' }).then(function (r) { return r.json(); }).then(function (m) {
    ver = m.v || ''; (m.clips || []).forEach(function (c) { clips[c] = true; });
    bar.classList.toggle('has-voice', Object.keys(clips).length > 0); labels();
  }).catch(function () {});
  var audio = new Audio(); audio.preload = 'auto';
  var clipUrl = function (n) { return '/assets/audio/pres/' + (n < 10 ? '0' : '') + n + '.mp3?v=' + ver; };
  var hasClip = function (i) { return voiceOn && clips[i + 1]; };

  // The controls: Play/Pause, the voice, and three speeds.
  var bar = document.createElement('div');
  bar.className = 'hz-player'; bar.setAttribute('role', 'group'); bar.setAttribute('aria-label', 'Play the presentation');
  bar.innerHTML = '<button type="button" class="hz-play" aria-label="Play"><span class="i-play"></span></button>' +
    '<button type="button" class="hz-voice" aria-label="Voice"><svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path fill="currentColor" d="M3 9v6h4l5 4V5L7 9H3z"/><path class="w" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" d="M16 8.5a5 5 0 0 1 0 7M18.5 6a8.5 8.5 0 0 1 0 12"/><path class="x" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" d="M16 9l6 6M22 9l-6 6"/></svg></button>' +
    [0, 1, 2].map(function (i) { return '<button type="button" class="hz-wpm" data-i="' + i + '"></button>'; }).join('') +
    '<span class="hz-wpm-u"></span>';
  document.body.appendChild(bar);
  var playBtn = bar.querySelector('.hz-play'), voiceBtn = bar.querySelector('.hz-voice');
  function labels() {
    var v = voiceOn && bar.classList.contains('has-voice');
    Array.prototype.forEach.call(bar.querySelectorAll('.hz-wpm'), function (b) {
      var i = +b.dataset.i;
      b.textContent = v ? RATE[i] + 'x' : WPM[i];
      b.setAttribute('aria-pressed', i === sp ? 'true' : 'false');
    });
    bar.querySelector('.hz-wpm-u').textContent = v ? '' : 'words a minute';
    voiceBtn.classList.toggle('off', !voiceOn);
    voiceBtn.setAttribute('aria-label', voiceOn ? 'Turn the voice off' : 'Turn the voice on');
    audio.playbackRate = RATE[sp];
  }
  labels();

  var playing = false, idx = 0, raf = 0, timer = 0, token = 0;
  function setPlaying(on) {
    playing = on; token++;
    document.documentElement.classList.toggle('hz-playing', on);
    playBtn.setAttribute('aria-label', on ? 'Pause' : 'Play');
    playBtn.firstChild.className = on ? 'i-pause' : 'i-play';
    if (!on) { cancelAnimationFrame(raf); clearTimeout(timer); audio.pause(); }
  }
  function to(y) { window.scrollTo({ top: Math.max(0, y), behavior: 'instant' }); }
  function glide(y, ms, linear, done) {
    var y0 = window.scrollY, t0 = performance.now(), my = token;
    if (reduce && !linear) { to(y); timer = setTimeout(done, 50); return; }
    (function step(now) {
      if (!playing || my !== token) return;
      var t = Math.min(1, (now - t0) / ms), k = linear ? t : t * t * (3 - 2 * t);
      to(y0 + (y - y0) * k);
      if (t < 1) raf = requestAnimationFrame(step); else done();
    })(t0);
  }
  // Say clip i (0-based screen index), calling back when it ends; ms is roughly how long it takes.
  function say(i, onStart, done) {
    var my = token;
    audio.src = clipUrl(i + 1); audio.playbackRate = RATE[sp];
    audio.onended = function () { if (my === token) timer = setTimeout(done, 350); };
    audio.onerror = function () { if (my === token) done(); };
    audio.onloadedmetadata = function () { if (my === token && onStart) onStart(audio.duration / RATE[sp] * 1000); };
    var p = audio.play(); if (p && p.catch) p.catch(function () { if (my === token) { voiceOn = false; labels(); done(); } });
  }
  function readMs(n) { return Math.max(1600, words(n) / WPM[sp] * 60000); }
  function run() {
    if (!playing) return;
    var H = window.innerHeight;
    if (idx >= steps.length) { // the close: Find your Zen, its clip, then stop
      var y = fz.getBoundingClientRect().top + window.scrollY, last = steps.length;
      try { window.fbq && fbq('trackCustom', 'PresentationPlayed', { speed: sp, voice: voiceOn }); } catch (e) {}
      glide(y, 1100, false, function () {
        var fin = function () { setPlaying(false); try { document.dispatchEvent(new CustomEvent('az:presdone')); } catch (e) {} };
        if (hasClip(last)) say(last, null, fin); else fin();
      });
      return;
    }
    var n = steps[idx], i = idx, r = n.getBoundingClientRect(), top = r.top + window.scrollY;
    var next = function () { idx++; run(); };
    var voiced = hasClip(i);
    if (n.classList.contains('flash')) { // the payoff: the words flash in step with the voice (or their reading speed)
      var travel = n.offsetHeight - H, ws = Math.max(1, +getComputedStyle(n).getPropertyValue('--w') || 8);
      glide(top, 900, false, function () {
        var flash = function (ms, then) { glide(top + travel * 0.88, ms, true, function () { glide(top + travel * 0.96, 300, false, then); }); };
        if (voiced) say(i, function (ms) { flash(ms * 0.92, function () {}); }, next);
        else flash(ws / WPM[sp] * 60000, function () { timer = setTimeout(next, Math.max(1800, readMs(n) * 0.5)); });
      });
    } else if (r.height > H * 1.05) { // taller than the screen: read down through it
      glide(top - 70, 900, false, function () {
        if (voiced) say(i, function (ms) { glide(top + r.height - H + 40, ms, true, function () {}); }, next);
        else glide(top + r.height - H + 40, readMs(n), true, function () { timer = setTimeout(next, 500); });
      });
    } else {
      glide(top + r.height / 2 - H / 2, 900, false, function () {
        if (voiced) say(i, null, next); else timer = setTimeout(next, readMs(n));
      });
    }
  }
  function startFromHere() {
    var mid = window.innerHeight * 0.5, best = 0;
    steps.forEach(function (n, i) { var r = n.getBoundingClientRect(); if (r.top < mid) best = i; });
    idx = window.scrollY < window.innerHeight * 0.6 ? 0 : best;
  }
  function play() {
    // Unlock audio on this tap (phones only allow sound that starts from a touch).
    try { audio.src = clipUrl(1); audio.muted = true; var u = audio.play(); if (u && u.then) u.then(function () { audio.pause(); audio.muted = false; }).catch(function () { audio.muted = false; }); else audio.muted = false; } catch (e) {}
    startFromHere(); setPlaying(true); run();
    try { window.fbq && fbq('trackCustom', 'PresentationPlay', { speed: sp, voice: voiceOn }); } catch (e) {}
  }
  playBtn.addEventListener('click', function () { if (playing) setPlaying(false); else play(); });
  voiceBtn.addEventListener('click', function () {
    voiceOn = !voiceOn; labels();
    try { localStorage.setItem('az-voice', voiceOn ? 'on' : 'off'); } catch (e) {}
    if (playing) { setPlaying(false); play(); }
  });
  Array.prototype.forEach.call(bar.querySelectorAll('.hz-wpm'), function (b) {
    b.addEventListener('click', function () {
      sp = +b.dataset.i; labels();
      try { localStorage.setItem('az-speed', sp); } catch (e) {}
      if (!playing) play();
    });
  });
  Array.prototype.forEach.call(main.querySelectorAll('.hz-start'), function (a) {
    a.addEventListener('click', function (e) { e.preventDefault(); e.stopImmediatePropagation(); play(); }, true);
  });
  // Their hand always wins: touching, scrolling or a key pauses.
  ['wheel', 'touchstart'].forEach(function (ev) {
    window.addEventListener(ev, function (e) { if (playing && !bar.contains(e.target)) setPlaying(false); }, { passive: true });
  });
  window.addEventListener('keydown', function (e) {
    if (!playing || bar.contains(e.target)) return;
    if (/^(Arrow|Page|Home|End)/.test(e.key) || e.key === ' ') setPlaying(false);
  });
  document.addEventListener('click', function (e) { if (playing && !bar.contains(e.target) && !e.target.closest('.hz-start')) setPlaying(false); });
  document.addEventListener('visibilitychange', function () { if (document.hidden && playing) setPlaying(false); });
  var cover = main.querySelector('.hz-cover');
  function vis() {
    var past = cover ? cover.getBoundingClientRect().bottom < window.innerHeight * 0.5 : true;
    var atEnd = fz.getBoundingClientRect().top < window.innerHeight * 0.6;
    var on = (past && !atEnd) || playing;
    bar.classList.toggle('on', on);
    document.documentElement.classList.toggle('hz-player-on', on);
  }
  window.addEventListener('scroll', vis, { passive: true }); vis();
})();
