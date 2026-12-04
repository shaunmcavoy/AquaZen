(function () {
  var reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  // Split the statement into words so they can light up one at a time
  var words = [];
  Array.prototype.forEach.call(document.querySelectorAll('[data-words]'), function (st) {
    st.innerHTML = st.innerHTML.trim().split(/\s+/).map(function (w) {
      return '<span class="w">' + w + '</span>';
    }).join(' ');
  });
  var hero = document.querySelector('.hero');
  // Each .statement lights its own words as you scroll through it
  var statements = Array.prototype.map.call(document.querySelectorAll('.statement'), function (el) {
    return { el: el, words: el.querySelectorAll('[data-words] .w') };
  });

  function progress(el) {
    var r = el.getBoundingClientRect();
    var total = el.offsetHeight - window.innerHeight;
    if (total <= 0) return 1;
    return Math.min(1, Math.max(0, -r.top / total));
  }

  var ticking = false;
  function update() {
    ticking = false;
    if (hero) hero.style.setProperty('--p', progress(hero).toFixed(4));
    statements.forEach(function (st) {
      if (!st.words.length) return;
      var p = progress(st.el);
      var lit = Math.round(p * 1.15 * st.words.length);
      for (var i = 0; i < st.words.length; i++) st.words[i].classList.toggle('on', i < lit);
      st.el.classList.toggle('lit', lit >= st.words.length);
    });
  }
  if (!reduce) {
    window.addEventListener('scroll', function () {
      if (!ticking) { ticking = true; requestAnimationFrame(update); }
    }, { passive: true });
    window.addEventListener('resize', update);
    update();
  }

  // Highlights rail buttons
  var rail = document.querySelector('[data-rail]');
  if (rail) {
    var step = function (dir) {
      var card = rail.querySelector('.card');
      var w = card ? card.getBoundingClientRect().width + 20 : 400;
      rail.scrollBy({ left: dir * w, behavior: reduce ? 'auto' : 'smooth' });
    };
    document.querySelector('[data-rail-prev]').addEventListener('click', function () { step(-1); });
    document.querySelector('[data-rail-next]').addEventListener('click', function () { step(1); });
  }
})();

/* Homepage hero: the same grow-in as the series pages (tubs.js does it there) */
(function () {
  var hero = document.querySelector('.home-hero');
  if (!hero || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  var ticking = false;
  function upd() {
    ticking = false;
    var r = hero.getBoundingClientRect(), total = hero.offsetHeight - window.innerHeight;
    var p = total <= 0 ? (r.top < 0 ? 1 : 0) : Math.max(0, Math.min(1, -r.top / total));
    hero.style.setProperty('--p', p.toFixed(4));
  }
  window.addEventListener('scroll', function () { if (!ticking) { ticking = true; requestAnimationFrame(upd); } }, { passive: true });
  window.addEventListener('resize', upd); upd();
})();

/* Homepage reveals: stripes and tiles come in as they scroll into view */
(function () {
  var els = document.querySelectorAll('.az-stripes, [data-reveal]');
  if (!els.length) return;
  if (!('IntersectionObserver' in window) || window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    Array.prototype.forEach.call(els, function (el) { el.classList.add('in'); }); return;
  }
  var io = new IntersectionObserver(function (es) {
    es.forEach(function (e) { if (e.isIntersecting) { e.target.classList.add('in'); io.unobserve(e.target); } });
  }, { threshold: 0.2 });
  Array.prototype.forEach.call(els, function (el) { io.observe(el); });
})();
