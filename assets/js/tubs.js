/* AquaZen hot tub pages: scroll scenes, rails and the photo lightbox. */
(function () {
  var reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var clamp = function (v, a, b) { return Math.max(a, Math.min(b, v)); };

  function progress(el) {
    var r = el.getBoundingClientRect();
    var total = el.offsetHeight - window.innerHeight;
    if (total <= 0) return r.top < 0 ? 1 : 0;
    return clamp(-r.top / total, 0, 1);
  }

  var hero = document.querySelector('.s-hero');
  var tilts = Array.prototype.slice.call(document.querySelectorAll('[data-tilt]'));
  var orbits = Array.prototype.slice.call(document.querySelectorAll('[data-orbit]')).map(function (el) {
    el.classList.add('js');
    return {
      el: el,
      imgs: el.querySelectorAll('.orbit-img'),
      caps: el.querySelectorAll('.orbit-cap'),
      dots: el.querySelectorAll('.orbit-dots span'),
      last: -1
    };
  });

  // Each overhead photo tips up from flat, turns slowly and settles as you scroll,
  // then hands over to the next model.
  function orbit(o) {
    var n = o.imgs.length;
    var p = progress(o.el);
    var pos = p * n;
    var idx = clamp(Math.floor(pos), 0, n - 1);
    for (var i = 0; i < n; i++) {
      var t = pos - i;                      // 0..1 while this model is on stage
      var vis = t > -0.25 && t < 1.25;
      var op = n === 1 ? 1 : clamp(Math.min((t + 0.25) / 0.35, (1.25 - t) / 0.35), 0, 1);
      if (i === 0 && t < 0) op = 1;
      if (i === n - 1 && t > 1) op = 1;
      var tc = clamp(t, 0, 1);
      var rx = (1 - Math.min(tc * 1.6, 1)) * 42;   // tilt back like a page lying down
      var rz = -14 + tc * 28;                      // slow turn
      var sc = 0.82 + Math.min(tc * 1.4, 1) * 0.18;
      var img = o.imgs[i];
      img.style.opacity = vis ? op : 0;
      img.style.transform = 'rotateX(' + rx.toFixed(2) + 'deg) rotateZ(' + rz.toFixed(2) + 'deg) scale(' + sc.toFixed(3) + ')';
    }
    if (idx !== o.last) {
      o.last = idx;
      o.caps.forEach(function (c, i) { c.classList.toggle('on', i === idx); });
      o.dots.forEach(function (d, i) { d.classList.toggle('on', i === idx); });
    }
  }

  var ticking = false;
  function update() {
    ticking = false;
    if (hero) hero.style.setProperty('--p', progress(hero).toFixed(4));
    tilts.forEach(function (t) {
      var r = t.getBoundingClientRect();
      var v = clamp(1 - (r.top - window.innerHeight * 0.15) / (window.innerHeight * 0.75), 0, 1);
      t.style.setProperty('--t', v.toFixed(4));
    });
    orbits.forEach(orbit);
  }
  if (!reduce) {
    window.addEventListener('scroll', function () {
      if (!ticking) { ticking = true; requestAnimationFrame(update); }
    }, { passive: true });
    window.addEventListener('resize', update);
    update();
  } else {
    orbits.forEach(function (o) { o.el.classList.remove('js'); });
  }

  // Sideways rails
  document.querySelectorAll('.highlights').forEach(function (sec) {
    var rail = sec.querySelector('[data-rail]');
    if (!rail) return;
    var step = function (dir) {
      var card = rail.firstElementChild;
      var w = card ? card.getBoundingClientRect().width + 20 : 400;
      rail.scrollBy({ left: dir * w, behavior: reduce ? 'auto' : 'smooth' });
    };
    var prev = sec.querySelector('[data-rail-prev]');
    var next = sec.querySelector('[data-rail-next]');
    if (prev) prev.addEventListener('click', function () { step(-1); });
    if (next) next.addEventListener('click', function () { step(1); });
  });

  // Tap a photo to see it large, then step through the rest with the arrows, arrow keys or a swipe.
  // Shell switch on the photos (Sterling Silver or Odyssey): only one set shows at a time.
  document.querySelectorAll('.gal-shell').forEach(function (b) {
    b.addEventListener('click', function () {
      document.querySelectorAll('.gal-shell').forEach(function (x) { var on = x === b; x.classList.toggle('on', on); x.setAttribute('aria-pressed', on); });
      document.querySelectorAll('.gal-rail[data-shell]').forEach(function (r) { r.hidden = r.dataset.shell !== b.dataset.shell; if (!r.hidden) r.scrollLeft = 0; });
    });
  });
  var lb = document.getElementById('lightbox');
  if (lb) {
    var lbImg = lb.querySelector('img');
    var items = Array.prototype.slice.call(document.querySelectorAll('.gal-item'));
    var lastBtn = null, at = 0;
    var mk = function (cls, label, svg) {
      var b = document.createElement('button'); b.type = 'button'; b.className = 'lb-nav ' + cls; b.setAttribute('aria-label', label);
      b.innerHTML = '<svg viewBox="0 0 24 24" width="26" height="26" aria-hidden="true"><path d="' + svg + '" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>';
      lb.appendChild(b); return b;
    };
    var prev = mk('lb-prev', 'Previous photo', 'M15 5l-7 7 7 7');
    var next = mk('lb-next', 'Next photo', 'M9 5l7 7-7 7');
    var count = document.createElement('p'); count.className = 'lb-count'; lb.appendChild(count);
    var show = function (i) {
      if (!items.length) return;
      at = (i + items.length) % items.length;
      var b = items[at];
      lbImg.src = b.getAttribute('data-full');
      var inner = b.querySelector('img'); lbImg.alt = inner ? inner.alt : '';
      count.textContent = (at + 1) + ' of ' + items.length;
      var many = items.length > 1; prev.hidden = next.hidden = count.hidden = !many;
      var pre = new Image(); pre.src = items[(at + 1) % items.length].getAttribute('data-full');
    };
    var close = function () { lb.hidden = true; document.body.style.overflow = ''; if (lastBtn) lastBtn.focus(); };
    var all = items;
    all.forEach(function (b) {
      b.addEventListener('click', function () {
        lastBtn = b;
        items = all.filter(function (x) { return !x.closest('[hidden]'); });
        show(items.indexOf(b));
        lb.hidden = false;
        document.body.style.overflow = 'hidden';
        lb.querySelector('.lb-close').focus();
      });
    });
    prev.addEventListener('click', function (e) { e.stopPropagation(); show(at - 1); });
    next.addEventListener('click', function (e) { e.stopPropagation(); show(at + 1); });
    lb.addEventListener('click', function (e) { if (e.target === lb || e.target.classList.contains('lb-close')) close(); });
    document.addEventListener('keydown', function (e) {
      if (lb.hidden) return;
      if (e.key === 'Escape') close();
      else if (e.key === 'ArrowLeft') show(at - 1);
      else if (e.key === 'ArrowRight') show(at + 1);
    });
    var sx = null, sy = 0;
    lb.addEventListener('touchstart', function (e) { var t = e.touches[0]; sx = t.clientX; sy = t.clientY; }, { passive: true });
    lb.addEventListener('touchend', function (e) {
      if (sx == null) return; var t = e.changedTouches[0], dx = t.clientX - sx, dy = t.clientY - sy; sx = null;
      if (Math.abs(dx) > 40 && Math.abs(dx) > Math.abs(dy)) show(at + (dx < 0 ? 1 : -1));
    }, { passive: true });
  }
})();
