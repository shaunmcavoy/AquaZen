/* Your hot tub (Dec 6, 2026, Shaun): after the five Find your Zen answers on the presentation, their two hot tubs
   side by side with what's different, then they choose one and build it: shell colour, every available upgrade at $0,
   steps, the VX4 cover lifter and delivery at $0, the $500 coupon (Noah registers it in the chat), the total before
   tax, what they save and when it arrives. Then they can buy it: the portal builds the order from Products (never from
   this page's numbers) and sends them to sign the agreement and pay by card. */
(function () {
  var API = 'https://zfqzajshbjfmflbttabq.supabase.co/functions/v1/portal/web-order';
  var PROMO = 'https://zfqzajshbjfmflbttabq.supabase.co/functions/v1/portal/promo';
  var T = window.AZ_YH || {};
  var $ = function (s, r) { return (r || document).querySelector(s); };
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function money(n) { return '$' + Math.round(n).toLocaleString('en-CA'); }
  function load() { try { return JSON.parse(localStorage.getItem('az-match') || '{}') || {}; } catch (e) { return {}; } }
  function save() { try { localStorage.setItem('az-match', JSON.stringify(M)); } catch (e) {} if (typeof sync === 'function') sync(); }
  // Their AquaZen profile (Dec 14, 2026): once they've saved, everything here follows them to any device.
  var signedIn = false, syncT = null;
  function profileData() {
    return { answers: M.answers || {}, readable: M.readable || {}, picks: picks.slice(0, 2), looked: M.looked || [], chosen: chosen || '', colour: colour || '', items: M.items || {}, recommendation: M.recommendation || '', updated: Date.now() };
  }
  function sync() {
    if (!signedIn || !window.AZ || !window.AZ.api) return;
    clearTimeout(syncT);
    syncT = setTimeout(function () { window.AZ.api('shopper', { action: 'save', saved: profileData(), cart: cartNow() }).catch(function () {}); }, 1200);
  }

  // Two pages (Dec 14, 2026, Shaun): /your-matches/ is Noah's video and Save to my profile, no hot tubs;
  // /your-hot-tub/ is their two and the builder.
  var SAVE_PAGE = !!document.getElementById('yhSavePage');
  var M = load();
  var q = new URLSearchParams(location.search);
  // ?m= (model pages, compare links, emails): the hot tubs to show this visit. Their own Find your Zen picks stay saved.
  var urlPicks = q.get('m') ? q.get('m').split(',').filter(function (k) { return T[k]; }).slice(0, 2) : null;
  var personal = !urlPicks || (M.picks && urlPicks.join() === (M.picks || []).join());
  // Back from the coupon email: their code comes with the link, so it's already on their build.
  var back = /^ZEN-[A-Z0-9]{2,16}-500$/i.test(q.get('c') || '');
  if (back) { M.coupon = q.get('c').toUpperCase(); M.noah = M.noah || Date.now(); if (urlPicks && !(M.picks || []).length) { M.picks = urlPicks; personal = true; } }
  // A Christmas coupon code can arrive on the link too; it's checked with the server once prices load.
  var pendingPromo = /^NOAH-XMAS-\d+-[A-Z]$/i.test(q.get('c') || '') ? q.get('c').toUpperCase() : '';
  var picks = (urlPicks || M.picks || []).filter(function (k) { return T[k]; });
  var hasAnswers = personal && M.answers && Object.keys(M.answers).length > 1;
  if (!picks.length) {
    $('#yhNone').hidden = false; document.querySelector('.yh-hero').hidden = true; if (document.querySelector('.yh-pick')) document.querySelector('.yh-pick').hidden = true; if ($('#yhCp')) $('#yhCp').hidden = true; if ($('.yh-vid')) $('.yh-vid').hidden = true;
    // Signed in on a new device: bring back the two saved in their profile.
    try {
      if (window.AZ && window.AZ.me) window.AZ.me().then(function (me) {
        if (!me || me.profile.role !== 'customer') return;
        return window.AZ.api('shopper', { action: 'get' }).then(function (g) {
          var sv = g.saved || {};
          if (!(sv.picks || []).length) return;
          localStorage.setItem('az-match', JSON.stringify({ answers: sv.answers || {}, readable: sv.readable || {}, picks: sv.picks, looked: sv.looked || [], items: sv.items || {}, recommendation: sv.recommendation || '',
            chosen: (g.cart && g.cart.slug) || sv.chosen || '', colour: (g.cart && g.cart.colour) || sv.colour || '', first: g.first || '', coupon: g.coupon || '', assess: g.assess || '', account: true, at: Date.now() }));
          location.reload();
        });
      }).catch(function () {});
    } catch (e) {}
    return;
  }

  var A = M.answers || {}, first = (M.first || '').trim();
  // Real stock (Shaun, Dec 6, 2026): in-stock units at the AquaSolus distribution centre, shared by every dealer in
  // North America, from the dealer CRM. Shown as is, never capped or counted down: update it from the CRM.
  var STOCK_AS_OF = 'Dec 6';
  var STOCK = {
    sierra: { 'Odyssey': 17, 'Sterling Silver': 12 }, harmony: { 'Odyssey': 9, 'Sterling Silver': 2 },
    eden: { 'Odyssey': 15, 'Sterling Silver': 9 }, calma: { 'Odyssey': 21, 'Sterling Silver': 17 },
    aspen: { 'Odyssey': 10, 'Sterling Silver': 6 }, cascade: { 'Odyssey': 7, 'Sterling Silver': 2 },
    serenity: { 'Odyssey': 5, 'Sterling Silver': 2 }, solstice: { 'Odyssey': 7, 'Sterling Silver': 4 },
    zenith: { 'Odyssey': 2, 'Sterling Silver': 7 }
  };
  function stockLine(k, c) {
    var st = STOCK[k]; if (!st) return '';
    if (c) { var n = st[c]; return n == null ? '' : n === 0 ? 'Sold out in ' + c + ' right now. Ask Shaun about the next ones.' : n <= 9 ? 'Only ' + n + ' left in ' + c + ' across North America' : n + ' left in ' + c + ' across North America'; }
    var o = st['Odyssey'] || 0, sv = st['Sterling Silver'] || 0, lo = Math.min(o, sv);
    if (!o && !sv) return '';
    return lo > 0 && lo <= 9 ? 'Only ' + lo + ' left in ' + (o === lo ? 'Odyssey' : 'Sterling Silver') + ' across North America' : (o + sv) + ' left across North America';
  }
  var P = null; // prices from Products
  var chosen = q.get('build') && picks.length ? picks[0] : M.chosen && picks.indexOf(M.chosen) > -1 ? M.chosen : '';
  var colour = M.colour || '';
  var pay = 'full';

  // ---------- The hero: their name, and the question in their own words ----------
  function spotLine() {
    var place = { deck: 'on your deck', patio: 'on your patio', ground: 'in your yard', covered: 'under your cover' }[A.place];
    if (place) return 'Which one would look best ' + place + '?';
    if (A.spot === 'yes') return 'Which one do you see in the spot you picked out?';
    if (A.spot === 'ideas') return 'Which one do you see in one of the spots you have in mind?';
    if (A.spot === 'no') return 'Picture each one in your backyard on a cold, clear night. Which one feels like yours?';
    return 'Which one do you see in your backyard?';
  }
  function hero() {
    if (SAVE_PAGE) {
      // Lead with what they get (Dec 15, 2026, Shaun, from the Hormozi review).
      $('#yhTitle').textContent = (first ? first + ', your' : 'Your') + (picks.length > 1 ? ' two are ready, with $500 off.' : ' hot tub is ready, with $500 off.');
      $('#yhLede').textContent = 'Save them to your free AquaZen profile and $500 comes off your hot tub, today’s price and package are locked in, and your ' + (picks.length > 1 ? 'two are' : 'hot tub is') + ' waiting on any device. Three quick boxes, no password.';
      return;
    }
    if (hasAnswers) {
      $('#yhTitle').textContent = (first ? first + ', here' : 'Here') + (picks.length > 1 ? ' are your two.' : '’s yours.');
      $('#yhLede').textContent = (picks.length > 1 ? 'Picked from your answers. ' : '') + spotLine();
    } else if (picks.length > 1) {
      $('#yhTitle').textContent = 'The ' + T[picks[0]].name + ' and the ' + T[picks[1]].name + '.';
      $('#yhLede').textContent = 'Side by side, with what’s different lit up. Customize the one you see in your backyard.';
    } else {
      $('#yhTitle').textContent = 'The ' + T[picks[0]].name + '.';
      $('#yhLede').textContent = 'Customize it, or compare it with another hot tub.';
    }
  }

  // ---------- The two, side by side ----------
  var LABEL = ['Our pick for you', 'If you want more'];
  function priceOf(k) {
    if (!P) return null;
    var n = T[k].name.toLowerCase();
    for (var i = 0; i < P.tubs.length; i++) if (String(P.tubs[i].model).toLowerCase() === n) return P.tubs[i];
    return null;
  }
  // Compare any two (Shaun, Dec 6, 2026): each card can be swapped for another model, and one card can add a second.
  var ORDER = Object.keys(T);
  function options(sel) {
    var by = {};
    ORDER.forEach(function (k) { (by[T[k].series] = by[T[k].series] || []).push(k); });
    return Object.keys(by).map(function (se) {
      return '<optgroup label="' + esc(se) + '">' + by[se].map(function (k) { return '<option value="' + k + '"' + (k === sel ? ' selected' : '') + '>' + esc(T[k].name) + '</option>'; }).join('') + '</optgroup>';
    }).join('');
  }
  function swap(i) {
    return '<label class="yh-swap"><span>Swap</span><select data-i="' + i + '" aria-label="Show a different hot tub here">' + options(picks[i]) + '</select></label>';
  }
  function addSecond() {
    if (picks.length > 1) return '';
    return '<div class="yh-add"><p class="yh-k">Compare it</p><h2>Side by side with another hot tub</h2><p class="yh-sub">Pick one and see what&rsquo;s different, row by row.</p>' +
      '<select id="yhAdd" aria-label="Choose a hot tub to compare"><option value="">Choose a hot tub</option>' + options('') + '</select></div>';
  }
  function setPicks(next) {
    picks = next.filter(function (k, j) { return T[k] && next.indexOf(k) === j; }).slice(0, 2);
    hasAnswers = false;
    if (chosen && picks.indexOf(chosen) < 0) chosen = '';
    try { history.replaceState(null, '', '/your-hot-tub/?m=' + picks.join(',') + (q.get('from') ? '&from=' + encodeURIComponent(q.get('from')) : '')); } catch (e) {}
    hero(); two(); build(); tell();
    try { if (window.fbq) fbq('trackCustom', 'ComparedHotTubs', { models: picks.join(',') }); } catch (e) {}
  }

  // Everything they save: MSRP minus our price, plus the upgrades, steps, cover lifter and delivery at $0.
  function cardSave(k, p) {
    var up = (P.upgrades[T[k].series] || []).reduce(function (a, u) { return a + u.price; }, 0);
    var inc = P.included.reduce(function (a, x) { return a + x.price; }, 0);
    return p.msrp - p.price + up + inc;
  }
  function layout(t) {
    return t.seats + ' seats: ' + (t.loungers ? t.upright + ' upright + ' + t.loungers + ' lounger' + (t.loungers > 1 ? 's' : '') : 'all upright');
  }
  function card(k, i) {
    var t = T[k], p = priceOf(k);
    if (i === 1 && T[picks[0]].series === t.series && LABEL[1] === 'If you want more') LABEL[1] = 'Also worth a look';
    return '<article class="yh-card' + (chosen === k ? ' on' : '') + '">' +
      '<div class="yh-k-row"><p class="yh-k">' + (hasAnswers ? LABEL[i] : esc(t.series)) + '</p>' + swap(i) + '</div>' +
      gallery(k) +
      '<h2>The ' + esc(t.name) + ' <span>' + esc(t.series) + '</span></h2>' +
      '<p class="yh-tag">' + esc(t.tag) + '</p>' +
      (hasAnswers ? whyHtml(k, i) : '') +
      (p ? '<p class="yh-price"><s>' + money(p.msrp) + '</s> <b>' + money(p.price) + '</b><span>You save ' + money(cardSave(k, p)) + ' with every upgrade and extra included</span></p>' : '<p class="yh-price yh-wait">Loading your price</p>') +
      (stockLine(k) ? '<p class="yh-stock">' + esc(stockLine(k)) + '</p>' : '') +
      '<button type="button" class="pill yh-choose" data-k="' + k + '">' + (chosen === k ? 'Building this one' : 'Build my hot tub') + '</button></article>';
  }
  // ---------- Certainty (Shaun, Dec 7, 2026): one clear pick, explained in their own words ----------
  // Series Two and Three tubs with the same layout, for moving up or down without changing how it feels to sit in.
  var SAME_UP = { sierra: 'cascade', harmony: 'cascade', eden: 'serenity', aspen: 'serenity', calma: 'solstice' };
  var SAME_DOWN = { cascade: 'harmony', serenity: 'eden', solstice: 'calma', zenith: 'aspen' };
  var EXTRAS = ['WaterLab water monitoring that keeps you posted on your water', 'Touchscreen controls', 'An app to run it from your phone', 'More lighting: base, corners and logo', 'Transducer sound and LED speakers'];
  function why(k, i) {
    var t = T[k], r = [];
    if (i === 1) {
      var base = T[picks[0]];
      if (base && t.series !== base.series && SAME_UP[picks[0]] === k) return ['The same feel as the ' + base.name + ', with the best of everything on top: WaterLab water monitoring, touchscreen and app control, more lighting and a bigger sound system.'];
      return ['A different layout to compare with your pick: ' + layout(t).toLowerCase() + '.'];
    }
    var seatsWhy = t.loungers ? 'every seat is a different massage, so you can move around and find the one your body wants tonight' : 'every seat is a different massage, with room to get comfortable';
    if (A.people === '1-2') r.push('You said it’s mostly the two of you: ' + seatsWhy + '.');
    else if (A.people === '3-4') r.push('You said three or four of you at once: ' + t.seats + ' seats means nobody waits for a turn.');
    else if (A.people === '5+') r.push('You said five or more: ' + t.seats + ' seats, room for everyone at once.');
    if (A.seat === 'lounger') r.push('You wanted a lounger: it has ' + (t.loungers > 1 ? 'two' : 'one') + ', so you can stretch right out, shoulders to feet.');
    else if (A.seat === 'seats') r.push('You wanted no lounger: all upright seats, which means more room for everyone to get comfortable.');
    else if (t.loungers) r.push('A lounger and upright seats, so you can try both and keep your favourite.');
    var sz = { small: 'small', medium: 'medium', large: 'large' }[A.size];
    if (sz) r.push('It’s the ' + sz + ' size you had in mind: ' + t.size + '.');
    return r.slice(0, 3);
  }
  function whyHtml(k, i) {
    var r = why(k, i); if (!r.length) return '';
    return '<div class="yh-why"><p class="yh-why-h">' + (i === 0 ? 'Why it fits you' : 'Why it’s here') + '</p><ul>' + r.map(function (x) { return '<li>' + esc(x) + '</li>'; }).join('') + '</ul>' +
      (i === 0 ? '<p class="yh-why-p">Before anything is delivered, Shaun makes sure it’s the right one for your space. <a href="tel:+12363044424">Call</a> or <a href="sms:+12363044424">text him</a> anytime.</p>' : '') + '</div>';
  }
  // "Still not sure?": exactly one other option, the one that answers the most likely doubt (the other layout, same
  // series), with what they'd gain and give up, and a way straight back to their pick. Never the whole catalogue.
  function altOf(k) {
    var t = T[k];
    if (t.series === 'Series Three') return k === 'solstice' ? 'serenity' : 'solstice';
    if (k === 'calma') return 'eden';
    return 'calma';
  }
  function notSure() {
    if (!hasAnswers || !picks.length) return '';
    var k = picks[0], a = altOf(k); if (!T[a] || picks.indexOf(a) > -1) return '';
    var t = T[k], o = T[a], p = priceOf(k), po = priceOf(a);
    var trade = o.loungers && !t.loungers ? 'You’d gain a lounger to stretch out in, and give up ' + (t.seats - o.upright) + ' upright seat' + (t.seats - o.upright === 1 ? '' : 's') + '.'
      : !o.loungers && t.loungers ? 'You’d gain all upright seats, more room for everyone, and give up the lounger.'
      : 'A different layout: ' + layout(o).toLowerCase() + '.';
    var diffP = p && po ? po.price - p.price : null;
    return '<div class="yh-ns" id="yhNs"><button type="button" class="yh-ns-b" aria-expanded="false" aria-controls="yhNsIn">Still not sure? See one other option</button>' +
      '<div class="yh-ns-in" id="yhNsIn" hidden><div class="yh-ns-card"><img src="/assets/img/models/' + a + '-overhead.webp" alt="The ' + esc(o.name) + ' from above" loading="lazy">' +
      '<div><p class="yh-k">The other way to go</p><h3>The ' + esc(o.name) + ' <span>' + esc(o.series) + '</span></h3><p class="yh-sub">' + esc(layout(o)) + ' &middot; ' + o.jets + ' jets &middot; ' + esc(o.size) + '</p>' +
      '<p class="yh-ns-t">' + esc(trade) + (diffP !== null ? ' ' + (diffP === 0 ? 'Same price.' : (diffP > 0 ? money(diffP) + ' more.' : money(-diffP) + ' less.')) : '') + '</p>' +
      '<div class="yh-ns-go"><button type="button" class="pill yh-ns-cmp" data-k="' + a + '">Compare it with the ' + esc(t.name) + '</button><button type="button" class="link-btn yh-ns-back">Back to my pick</button></div></div></div></div></div>';
  }
  function wireNotSure() {
    var b = $('.yh-ns-b'); if (!b) return;
    var inn = $('#yhNsIn');
    b.addEventListener('click', function () { var open = inn.hidden; inn.hidden = !open; b.setAttribute('aria-expanded', open); if (open) track('NotSureOpened'); });
    $('.yh-ns-back').addEventListener('click', function () { inn.hidden = true; b.setAttribute('aria-expanded', false); $('.yh-pick').scrollIntoView({ behavior: 'smooth', block: 'start' }); });
    $('.yh-ns-cmp').addEventListener('click', function () {
      var a = this.dataset.k; picks = [picks[0], a]; LABEL[1] = 'The other way to go'; seen(a);
      two(); build(); tell(); track('NotSureCompared', { model: T[a].name });
      $('.yh-pick').scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  }
  // Above both cards (Shaun, Dec 7, 2026): why we chose these two, in their words, so they start from certainty.
  function pairWhy() {
    if (!hasAnswers || picks.length < 2) return '';
    var a = T[picks[0]], b = T[picks[1]], told = [];
    if (A.people === '1-2') told.push('it’s mostly the two of you');
    else if (A.people === '3-4') told.push('it’s usually three or four of you');
    else if (A.people === '5+') told.push('there’ll often be five or more of you');
    if (A.seat === 'lounger') told.push('you’d like a lounger');
    else if (A.seat === 'seats') told.push('you’d like all upright seats');
    if (/^(small|medium|large)$/.test(A.size || '')) told.push('you had a ' + A.size + ' size in mind');
    var said = told.length ? 'You told us ' + (told.length > 1 ? told.slice(0, -1).join(', ') + ' and ' + told[told.length - 1] : told[0]) + '. ' : '';
    var second = SAME_UP[picks[0]] === picks[1] ? 'The ' + b.name + ' is the same feel' + (gains(picks[0], picks[1]).bigger ? ', bigger,' : '') + ' with the best of everything on top, if you want more.'
      : 'The ' + b.name + ' is the other way to go, with ' + layout(b).toLowerCase() + ', so you can see both before you decide.';
    return '<p class="yh-k">Why these two</p><p class="yh-pair-t">' + esc(said + 'The ' + a.name + ' fits exactly that. ' + second) + '</p>' +
      '<p class="yh-pair-s">' + esc('Either way you get the 56-frame pumps, the wide plumbing and AQ10 insulation, which means a massage you can feel, clear water and warm nights for years. You can’t pick wrong here.') + '</p>';
  }
  function track(ev, o) { try { if (window.fbq) fbq('trackCustom', ev, o || {}); } catch (e) {} }
  // What else they looked at, for Shaun and Noah.
  function seen(k) { M.looked = M.looked || []; if (M.looked.indexOf(T[k].name) < 0) M.looked.push(T[k].name); save(); }

  // A swipeable gallery that starts from above (Shaun, Dec 6, 2026: the top-down view shows the difference), with arrows.
  // Odyssey photos when they've picked Odyssey for this tub and we have them (Shaun, Dec 7, 2026: show that colour only).
  function shellPhotos(k) {
    var t = T[k];
    if (k === chosen && colour === 'Odyssey' && t.photos_od && t.photos_od.length) return t.photos_od;
    return (t.photos && t.photos.length) ? t.photos : [k + '-overhead', k + '-quarter'];
  }
  function gallery(k) {
    var t = T[k], ph = shellPhotos(k);
    return '<div class="yh-gal" data-n="' + ph.length + '"><div class="yh-gal-track" tabindex="0" aria-label="Photos of the ' + esc(t.name) + '">' +
      ph.map(function (p, i) { return '<img src="/assets/img/models/' + p + '.webp" alt="' + (i === 0 ? 'The ' + esc(t.name) + ' from above, showing the seats' : 'The AquaSolus ' + esc(t.name)) + '"' + (i ? ' loading="lazy"' : '') + '>'; }).join('') +
      '</div>' + (ph.length > 1 ? '<button type="button" class="yh-arr prev" aria-label="Previous photo" hidden>&#8249;</button><button type="button" class="yh-arr next" aria-label="Next photo">&#8250;</button>' +
      '<div class="yh-dots">' + ph.map(function (p, i) { return '<i' + (i ? '' : ' class="on"') + '></i>'; }).join('') + '</div>' : '') +
      (ph[0].indexOf('overhead') > -1 || (k === chosen && colour === 'Odyssey' && /-od-1$/.test(ph[0]) && k !== 'brook') ? '<span class="yh-gal-k">From above</span>' : '') + '</div>';
  }
  function wireGal(g) {
    var tr = g.querySelector('.yh-gal-track'), n = +g.dataset.n, prev = g.querySelector('.prev'), next = g.querySelector('.next'), dots = g.querySelectorAll('.yh-dots i'), lab = g.querySelector('.yh-gal-k');
    if (!prev) return;
    var at = function () { return Math.round(tr.scrollLeft / tr.clientWidth); };
    var go = function (d) { tr.scrollTo({ left: Math.max(0, Math.min(n - 1, at() + d)) * tr.clientWidth, behavior: 'smooth' }); };
    prev.addEventListener('click', function () { go(-1); });
    next.addEventListener('click', function () { go(1); });
    tr.addEventListener('keydown', function (e) { if (e.key === 'ArrowRight') go(1); if (e.key === 'ArrowLeft') go(-1); });
    tr.addEventListener('scroll', function () {
      var i = at();
      prev.hidden = i === 0; next.hidden = i >= n - 1;
      dots.forEach(function (d, j) { d.classList.toggle('on', j === i); });
      if (lab) lab.hidden = i !== 0;
    }, { passive: true });
  }

  // What's different between the two, so the choice is easy. Series features from the AquaZen retail sheet.
  var FEAT = {
    'Series Two': { controls: 'Gecko K506 controls', light: 'LED waterline and waterfall', sound: 'Bluetooth + subwoofer (included upgrade)', water: 'Circulation pump, filter and ozone', app: '', pumps: 'Two 6 horsepower massage pumps + circulation pump' },
    'Series Three': { controls: 'Gecko touchscreen', light: 'LED base, corners, logo, waterline and waterfall', sound: '2 transducers + 4 LED speakers, plus Bluetooth + subwoofer', water: 'Circulation pump, filter, ozone and WaterLab monitoring', app: 'in.touch 3+ app control (included upgrade)', pumps: '' },
    'Series One': { controls: 'Gecko K330 controls', light: 'LED waterline, base and logo', sound: 'Bluetooth + subwoofer (included upgrade)', water: 'Circulation pump, filter and ozone', app: '', pumps: '' }
  };
  function diff() {
    if (picks.length < 2) return '';
    var a = T[picks[0]], b = T[picks[1]], fa = FEAT[a.series] || {}, fb = FEAT[b.series] || {};
    var pa = priceOf(picks[0]), pb = priceOf(picks[1]);
    var rows = [
      ['Seats', layout(a), layout(b)],
      ['Jets', a.jets + ' jets', b.jets + ' jets'],
      ['Size', a.size, b.size],
      ['Controls', fa.controls, fb.controls],
      ['Lighting', fa.light, fb.light],
      ['Sound', fa.sound, fb.sound],
      ['Water care', fa.water, fb.water],
      ['App', fa.app || 'Not included', fb.app || 'Not included'],
      ['Power', a.power, b.power]
    ];
    if (pa && pb) rows.push(['Your price', money(pa.price), money(pb.price)]);
    var h = '<div class="yh-diff"><h2>What&rsquo;s different</h2><p class="yh-sub">The rows that differ are lit up. Everything else, the 56-frame pumps, the wide plumbing and AQ10 insulation, they share.</p>' +
      '<div class="yh-table" role="table"><div class="yh-tr yh-th" role="row"><span role="columnheader"></span><span role="columnheader">' + esc(a.name) + '</span><span role="columnheader">' + esc(b.name) + '</span></div>';
    rows.forEach(function (r) {
      var d = r[1] !== r[2];
      h += '<div class="yh-tr' + (d ? ' d' : '') + '" role="row"><span role="rowheader">' + esc(r[0]) + '</span><span role="cell">' + esc(r[1]) + '</span><span role="cell">' + esc(r[2]) + '</span></div>';
    });
    return h + '</div></div>';
  }
  function two() {
    if (!$('#yhTwo')) return;
    var pw = pairWhy(), pe = $('#yhPair'); if (pe) { pe.innerHTML = pw; pe.hidden = !pw; }
    $('#yhTwo').innerHTML = picks.map(card).join('') + addSecond();
    $('#yhTwo').classList.remove('one');
    $('#yhDiff').innerHTML = notSure() + diff();
    wireNotSure();
    document.querySelectorAll('.yh-gal').forEach(wireGal);
    document.querySelectorAll('.yh-swap select').forEach(function (sel) { sel.addEventListener('change', function () { var n = picks.slice(); n[+sel.dataset.i] = sel.value; setPicks(n); }); });
    var add = $('#yhAdd'); if (add) add.addEventListener('change', function () { if (add.value) setPicks([picks[0], add.value]); });
    document.querySelectorAll('.yh-choose').forEach(function (btn) { btn.addEventListener('click', function () { choose(btn.dataset.k, true); }); });
  }

  // ---------- The builder ----------
  function isSeries1(k) { return T[k].series === 'Series One'; }
  function couponOk() { return M.coupon && /^ZEN-[A-Z0-9]+-500$/.test(M.coupon) && !isSeries1(chosen); }
  // The Christmas coupon (Dec 2026): a public code worth its named amount, applied once it's checked with the server.
  // It stacks on top of the $500 coupon, and it's Series Two or Three only.
  function promoForK(k) { return (M.promo && M.promoAmt > 0 && k && !isSeries1(k)) ? Math.round(M.promoAmt) : 0; }
  function promoVal() { return promoForK(chosen); }
  // Check a typed code with the server, then apply or reject it.
  function applyPromo(code, msgEl) {
    var c = String(code || '').trim().toUpperCase();
    if (!c) return;
    if (msgEl) { msgEl.textContent = 'Checking\u2026'; msgEl.className = 'yh-promo-msg'; }
    fetch(PROMO, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ code: c, line: chosen ? T[chosen].series : '' }) })
      .then(function (r) { return r.json(); }).then(function (j) {
        if (j && j.ok) {
          M.promo = j.code; M.promoAmt = j.amount; save(); keep(); build(); bar();
          try { if (window.fbq) fbq('trackCustom', 'ChristmasCouponApplied', { code: j.code }); } catch (e) {}
        } else if (msgEl) { msgEl.textContent = (j && j.reason) || 'That code didn\u2019t work.'; msgEl.className = 'yh-promo-msg bad'; }
      }).catch(function () { if (msgEl) { msgEl.textContent = 'Could not check that code. Please try again.'; msgEl.className = 'yh-promo-msg bad'; } });
  }
  // The cart's choices, per hot tub series (upgrade names) and add-on (id). Missing means the default:
  // included things on, optional extras off.
  function items() { var i = M.items || {}; return { up: i.up || {}, add: i.add || {} }; }
  function itemsForOrder() {
    if (!P || !chosen) return null;
    var it = items(), ups = P.upgrades[T[chosen].series] || [];
    return {
      upgrades: ups.filter(function (u) { return it.up[u.name] !== false; }).map(function (u) { return u.name; }),
      addons: (P.included || []).filter(function (a) { return a.kind === 'delivery' || it.add[a.id] !== false; }).map(function (a) { return a.id; })
        .concat((P.extras || []).filter(function (a) { return it.add[a.id] === true; }).map(function (a) { return a.id; }))
    };
  }
  function cartNow() {
    if (!chosen) return null;
    var p = priceOf(chosen);
    return { model: T[chosen].name, slug: chosen, colour: colour, items: itemsForOrder(), coupon: couponOk() ? M.coupon : '', promo: promoVal() ? M.promo : '', price: p ? p.price : null, msrp: p ? p.msrp : null, at: Date.now() };
  }
  function build() {
    var sec = $('#build');
    if (!sec) return;
    if (!chosen) { sec.hidden = true; bar(); return; }
    sec.hidden = false;
    var t = T[chosen], p = priceOf(chosen), ups = P && P.upgrades[t.series] || [], inc = P ? P.included : [];
    var odd = colour === 'Odyssey' && t.photos_od && t.photos_od.length;
    var h = '<div class="yh-bhead"><img src="/assets/img/models/' + (odd ? t.photos_od[0] : chosen + '-overhead') + '.webp" alt="The ' + esc(t.name) + (odd ? ' in Odyssey' : ' from above') + '" loading="lazy">' +
      '<div><p class="yh-k">Build yours</p><h2>The ' + esc(t.name) + '</h2><p class="yh-sub">' + esc(t.series) + ' &middot; ' + esc(layout(t)) + ' &middot; ' + t.jets + ' jets</p>' + backLink() + '</div></div>';
    // Colour
    h += '<div class="yh-step"><h3>1. Your shell colour</h3><p class="yh-sub">Every cabinet is Luna Grey. Pick the shell you&rsquo;ll see every night.</p><div class="yh-colours">' +
      [['Sterling Silver', 'sterling', 'Bright and clean, like moonlight on the water.'], ['Odyssey', 'odyssey', 'Warm and deep, with a soft stone look.']].map(function (c) {
        return '<button type="button" class="yh-colour' + (colour === c[0] ? ' on' : '') + '" data-c="' + c[0] + '" aria-pressed="' + (colour === c[0]) + '">' +
          '<img src="/assets/img/models/swatch-' + c[1] + '.webp" alt="" loading="lazy"><b>' + c[0] + '</b><span>' + c[2] + '</span>' + (stockLine(chosen, c[0]) ? '<em class="yh-left">' + esc(stockLine(chosen, c[0])) + '</em>' : '') + '</button>';
      }).join('') + '</div>' +
      (colour ? '<p class="yh-sub yh-shellnote">' + (colour === 'Odyssey' && !(t.photos_od && t.photos_od.length) ? 'Here&rsquo;s the ' + esc(t.name) + ' in Sterling Silver. Odyssey photos of this model are coming soon.' : 'Your ' + esc(t.name) + ' in ' + esc(colour) + '.') + '</p>' + gallery(chosen) : '') +
      '</div>';
    if (!p) { $('#yhBuild').innerHTML = h + '<p class="yh-sub">Loading your price&hellip;</p>'; wire(); return; }
    // Your cart (Dec 14, 2026, Shaun: itemize what we sell so they choose what comes with their hot tub; show the full
    // retail price, what they save, then their price). Everything in the season of giving back is ticked and $0; they
    // can untick what they don't need. Delivery always comes. Any other add-on in Products is theirs to add at its price.
    var ex = P ? (P.extras || []) : [], it = items();
    var on = function (kind, key) { return kind === 'up' ? it.up[key] !== false : kind === 'inc' ? it.add[key] !== false : it.add[key] === true; };
    var upTotal = 0, incTotal = 0, exTotal = 0;
    ups.forEach(function (u) { if (on('up', u.name)) upTotal += u.price; });
    inc.forEach(function (a) { if (a.kind === 'delivery' || on('inc', a.id)) incTotal += a.price; });
    ex.forEach(function (a) { if (on('ex', a.id)) exTotal += a.price; });
    var coupon = couponOk() ? 500 : 0;
    var promo = promoVal();
    var total = p.price - coupon - promo + exTotal, value = p.msrp + upTotal + incTotal + exTotal;
    var bigSave = value - total;
    h += '<div class="yh-savebig"><span>You save</span><b>' + money(bigSave) + '</b><em>' + Math.round(bigSave / value * 100) + '% off everything, with the season of giving back' + (coupon || promo ? ' and your coupon' + (coupon && promo ? 's' : '') : '') + '</em></div>';
    var row = function (kind, key, name, price, locked, free) {
      var c = locked || on(kind, key);
      return '<label class="yh-row yh-item' + (c ? ' on' : '') + (locked ? ' locked' : '') + '"><span><input type="checkbox" data-item="' + kind + '" data-key="' + esc(key) + '"' + (c ? ' checked' : '') + (locked ? ' disabled' : '') + '> ' + esc(name) + (locked ? ' <small>Always included</small>' : '') + '</span>' +
        '<span>' + (!c ? '<small>Not in your cart</small>' : free ? '<s>' + money(price) + '</s> <b class="zero">$0</b>' : money(price)) + '</span></label>';
    };
    h += '<div class="yh-step"><h3>2. Your cart</h3><p class="yh-sub">Everything that comes with it, item by item. It&rsquo;s the season of giving back, so it&rsquo;s all ticked and included at $0. Untick anything you don&rsquo;t need.</p><div class="yh-bill">' +
      '<div class="yh-row yh-main"><span>AquaSolus ' + esc(t.name) + (colour ? ' <small>' + esc(colour) + '</small>' : '') + '</span><span><s>' + money(p.msrp) + '</s> ' + money(p.price) + '</span></div>' +
      '<p class="yh-group">Every available upgrade<em>Included for the season of giving back</em></p>';
    ups.forEach(function (u) { h += row('up', u.name, u.name, u.price, false, true); });
    h += '<p class="yh-group">Accessories and delivery<em>Our season of giving back to you</em></p>';
    inc.forEach(function (a) { h += row('inc', a.id, a.kind === 'delivery' ? 'Delivery and set-up' : a.name, a.price, a.kind === 'delivery', true); });
    if (ex.length) {
      h += '<p class="yh-group">Add to your order<em>Optional</em></p>';
      ex.forEach(function (a) { h += row('ex', a.id, a.name, a.price, false, false); });
    }
    if (coupon) h += '<div class="yh-row coupon"><span>Your AquaZen coupon <small>' + esc(M.coupon) + '</small></span><span>&minus;$500</span></div>';
    if (promo) h += '<div class="yh-row coupon"><span>Christmas coupon <small>' + esc(M.promo) + '</small></span><span>&minus;' + money(promo) + '</span></div>';
    h += '<div class="yh-row retail"><span>Full retail price</span><span>' + money(value) + '</span></div>' +
      '<div class="yh-row save"><span>You save</span><span>&minus;' + money(value - total) + '</span></div>' +
      '<div class="yh-row total"><span>Your price before taxes</span><span>' + money(total) + '</span></div>' +
      '<p class="yh-note">Plus GST and PST, about ' + money(total * 1.12) + ' in total.' + (signedIn ? ' Your cart is saved to your profile.' : '') + '</p></div>';
    // Christmas coupon code box (Dec 22, 2026): a public code from the holiday post, on top of everything above. Series Two and Three only.
    if (!isSeries1(chosen)) {
      h += promo
        ? '<div class="yh-promo on" id="yhPromo"><p>Christmas coupon <b>' + esc(M.promo) + '</b> applied &mdash; ' + money(promo) + ' off. <button type="button" class="link-btn" id="yhPromoX">Remove</button></p></div>'
        : '<div class="yh-promo" id="yhPromo"><label for="yhPromoIn">Got a Christmas coupon code?</label><div class="yh-promo-row"><input id="yhPromoIn" type="text" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="NOAH-XMAS-..."><button type="button" class="pill ghost" id="yhPromoB">Apply</button></div><p class="yh-promo-msg" id="yhPromoMsg" role="status"></p></div>';
    }
    h += '</div>';
    h += profileCta(coupon);
    h += moveHtml(p);
    // Delivery
    var out = p.stock === 'out';
    // The deposit: 50% or $10,000, whichever is more (Shaun, Dec 6, 2026).
    var withTax = Math.round(total * 112) / 100, dep = Math.min(withTax, Math.max(Math.ceil(withTax * 50) / 100, 10000));
    h += '<div class="yh-step"><h3>3. Delivery</h3><p class="yh-deliv ' + (out ? 'out' : 'in') + '">' +
      (out ? '<b>On order.</b> Series One arrives for delivery in about three months. Your delivery date is confirmed by the AquaZen delivery team.' : '<b>In stock' + (colour ? ' in ' + esc(colour) : '') + '.</b> Delivered and set up in about 3 weeks. Your delivery date is confirmed by the AquaZen delivery team.' + (colour && stockLine(chosen, colour) ? '<br><span class="yh-left">' + esc(stockLine(chosen, colour)) + ' as of ' + STOCK_AS_OF + '. These units are shared by every AquaSolus dealer, so they go first come, first served.</span>' : '')) +
      '</p><p class="yh-sub">Delivery includes setting it in place and installing your cover and cover lifter where you&rsquo;d like it. A crane, if your yard needs one, is extra.</p>' +
      '<p class="yh-sub" style="margin:4px 0 10px">Any questions about this order, or want to confirm your delivery time? Shaun&rsquo;s happy to help.</p>' +
      '<div class="yh-shaun"><a class="pill" href="tel:+12363044424">Call Shaun</a><a class="pill yh-text" href="sms:+12363044424?&body=' + encodeURIComponent('Hi Shaun, I have a question about the ' + t.name + (colour ? ' in ' + colour : '') + ' I\u2019m building on the website.') + '">Text Shaun</a></div></div>';
    // Buy
    h += romance(t) + '<div class="yh-step yh-buy"><h3>4. Make it yours</h3>' +
      '<p class="yh-eta">' + (out ? 'On order: delivered in about three months.' : 'In stock' + (colour ? ' in ' + esc(colour) : '') + ': delivered in about 3 weeks.') + (colour && !out && STOCK[chosen] && STOCK[chosen][colour] != null && STOCK[chosen][colour] <= 9 ? ' <b>' + esc(stockLine(chosen, colour)) + '.</b>' : '') + ' <span>Delivery dates are confirmed by the AquaZen delivery team.</span></p>' +
      '<div class="yh-pay" role="radiogroup" aria-label="How would you like to pay?">' +
      '<label class="yh-opt' + (pay === 'full' ? ' on' : '') + '"><input type="radio" name="pay" value="full"' + (pay === 'full' ? ' checked' : '') + '><b>Pay in full</b><span>' + money(withTax) + ' today, and nothing left on delivery day.</span></label>' +
      '<label class="yh-opt' + (pay === 'deposit' ? ' on' : '') + '"><input type="radio" name="pay" value="deposit"' + (pay === 'deposit' ? ' checked' : '') + '><b>Deposit</b><span>' + money(dep) + ' today, the rest (' + money(withTax - dep) + ') two weeks before delivery.</span></label></div>' +
      '<div class="yh-fields">' +
      fld('name', 'Full name', 'text', 'name', [M.first || '', M.last || ''].join(' ').trim()) +
      fld('email', 'Email', 'email', 'email', M.email || '') +
      fld('phone', 'Phone', 'tel', 'tel', M.phone || '') +
      fld('address', 'Delivery address', 'text', 'street-address', '') +
      fld('city', 'City and postal code', 'text', 'address-level2', '') +
      '</div><p class="yh-err" id="yhErr" role="alert"></p>' +
      '<button type="button" class="pill yh-go" id="yhGo">Continue to sign and pay</button>' +
      '<p class="yh-sub">Next you&rsquo;ll read and sign your agreement online, then pay securely by card. Rather talk first? <button type="button" class="link-btn yh-noah">Ask Noah</button> or call <a href="tel:+12363044424">236-304-4424</a>.</p></div>';
    $('#yhBuild').innerHTML = h;
    wire();
    bar();
  }
  // ---------- Save it, or learn about it (Dec 14, 2026, Shaun): no profile yet, the button saves their hot tub to a new
  // AquaZen profile (and the $500 coupon comes off right here); with a profile, it sends them to the 5-minute
  // presentation to learn about the hot tub they're building. ----------
  function profileCta(coupon) {
    var t = T[chosen];
    if (signedIn || M.account) {
      var watched = /^presentation/.test((M.answers || {}).source || '');
      return '<div class="yh-pcta on"><div><b>' + esc('Your ' + t.name + ' is saved to your profile' + (coupon ? ', with your $500 coupon applied.' : '.')) + '</b>' +
        '<span>' + (watched ? 'Want to see again what makes it worth it? Five minutes, narrated.' : 'Five minutes, narrated: the pumps, the massage, the water and the heat, which means you&rsquo;ll know exactly why this one feels so good.') + '</span></div>' +
        '<a class="pill" href="/how-we-deliver-zen/?from=yh" data-pres>' + (watched ? 'Watch the 5-minute presentation again' : 'Learn about your hot tub in the 5-minute presentation') + '</a></div>';
    }
    return '<div class="yh-pcta"><div><b>' + (isSeries1(chosen) ? 'Lock in your ' + esc(t.name) + ' at today&rsquo;s price' : 'Take $500 off your ' + esc(t.name)) + '</b>' +
      '<span>' + (isSeries1(chosen) ? 'Create your free profile and today&rsquo;s price and package are locked in.' : 'Create your free profile and $500 comes off this price right now. Today&rsquo;s price and package are locked in with it.') + '</span></div>' +
      '<button type="button" class="pill" data-save>Create and save your hot tub to your profile</button></div>';
  }
  function saveModal() {
    var d = document.createElement('div'); d.className = 'yh-mv yh-svm'; d.setAttribute('role', 'dialog'); d.setAttribute('aria-modal', 'true'); d.setAttribute('aria-label', 'Save your hot tub to your profile');
    d.innerHTML = '<div class="yh-sv yh-sv-one"><button type="button" class="yh-mv-x" aria-label="Close">&times;</button><div class="yh-sv-l"><p class="yh-sv-eye">Send me my two</p><h2>' + esc('Your ' + (chosen ? T[chosen].name : 'hot tub') + ', saved with your price.') + '</h2>' +
      '<ul class="yh-sv-list"><li><b>Your price and package, in your inbox</b><span>Every number held for you, so you can decide on your own time.</span></li><li><b>Saved to any device</b><span>One tap from your email brings you back where you left off.</span></li><li><b>Plus $500 off when you’re ready</b><span>Your AquaZen coupon comes with it, on top of every free upgrade.</span></li></ul></div>' + formHtml() + '</div>';
    document.body.appendChild(d); document.body.style.overflow = 'hidden';
    var close = function () { d.remove(); document.body.style.overflow = ''; document.removeEventListener('keydown', k1); };
    var k1 = function (e) { if (e.key === 'Escape') close(); };
    document.addEventListener('keydown', k1);
    d.addEventListener('click', function (e) { if (e.target === d) close(); });
    d.querySelector('.yh-mv-x').addEventListener('click', close);
    wireForm(d.querySelector('form'), close);
    d.querySelector('input').focus();
    track('SaveModalOpened', { model: chosen ? T[chosen].name : '' });
  }

  // ---------- Romance the purchase (Dec 14, 2026, Shaun): right before they order, trade an old habit for a better one,
  // in their own answers. Date night, a few laughs, phones inside. ----------
  function romance(t) {
    var n = 'the ' + t.name, line;
    if (A.people === '3-4') line = 'Trade screen time for family time. Everyone in ' + n + ', the kids laughing, the day’s stories finally coming out. Every night.';
    else if (A.people === '5+') line = 'Trade nights out for nights in. Friends over, ' + n + ' warm and glowing, laughs that go late, and nobody has to call a cab.';
    else line = 'Trade another night on the couch for date night in ' + n + '. Phones inside, something warm to drink, a few good laughs under the stars. Every night, no reservation needed.';
    return '<div class="yh-rom"><p class="yh-k">Picture your first evening</p><p class="yh-rom-t">' + esc(line) + '</p><p class="yh-rom-s">That’s Zen Time. It starts the day your ' + esc(t.name) + ' arrives.</p></div>';
  }
  // Their price for a hot tub, the same sums as the cart: the chosen one with their ticks, the others with everything included.
  function totalsFor(k) {
    var p = priceOf(k); if (!p || !P) return null;
    var it = k === chosen ? items() : { up: {}, add: {} };
    var ups = P.upgrades[T[k].series] || [], inc = P.included || [], ex = P.extras || [];
    var up = 0, incT = 0, exT = 0;
    ups.forEach(function (u) { if (it.up[u.name] !== false) up += u.price; });
    inc.forEach(function (a) { if (a.kind === 'delivery' || it.add[a.id] !== false) incT += a.price; });
    ex.forEach(function (a) { if (it.add[a.id] === true) exT += a.price; });
    var coupon = M.coupon && /^ZEN-[A-Z0-9]+-500$/.test(M.coupon) && !isSeries1(k) ? 500 : 0;
    var total = p.price - coupon - promoForK(k) + exT, value = p.msrp + up + incT + exT;
    return { total: total, save: value - total };
  }
  // ---------- The price bar (Dec 14, 2026, Shaun): always on screen, their price and savings, one tap to build it.
  // Before they've picked: 'Build my <pick>' opens the builder. In the builder: 'Make it mine' goes to the order step.
  // It hides while the order step is on screen, so there's never two of the same button. ----------
  var barOnBuy = false;
  function bar() {
    var b = $('#yhBar');
    if (!b) { b = document.createElement('div'); b.id = 'yhBar'; b.className = 'yh-bar'; b.setAttribute('aria-label', 'Your price'); document.body.appendChild(b); document.body.classList.add('has-yhbar');
      b.addEventListener('click', function (e) {
        var go = e.target.closest('[data-bar]'); if (!go) return;
        if (go.dataset.bar === 'build') { track('BarBuild', { model: T[go.dataset.k].name }); choose(go.dataset.k, true); }
        else { track('BarMakeItMine', { model: T[chosen].name }); var by = $('.yh-buy'); if (by) by.scrollIntoView({ behavior: 'smooth', block: 'start' }); }
      });
      try { var io = new IntersectionObserver(function (es) { es.forEach(function (x) { barOnBuy = x.isIntersecting; }); b.classList.toggle('away', barOnBuy); }, { threshold: 0.15 });
        var watch = function () { var by = $('.yh-buy'); if (by && by !== watch.el) { if (watch.el) io.unobserve(watch.el); watch.el = by; io.observe(by); } }; bar.watch = watch; } catch (e) {}
    }
    var k = chosen || picks[0], t = T[k], tt = k && totalsFor(k);
    if (!k || !tt) { b.hidden = true; return; }
    b.hidden = false;
    b.innerHTML = '<div class="yh-bar-in"><div class="yh-bar-l"><b>The ' + esc(t.name) + (chosen && colour ? ' <small>' + esc(colour) + '</small>' : '') + '</b><span>' + money(tt.total) + ' <em>You save ' + money(tt.save) + '</em></span></div>' +
      (chosen ? '<button type="button" class="pill" data-bar="buy">Make it mine</button>' : '<button type="button" class="pill" data-bar="build" data-k="' + k + '">Build my ' + esc(t.name) + '</button>') + '</div>';
    if (bar.watch) bar.watch();
  }

  // ---------- Moving up or down a series (Shaun, Dec 7, 2026: offer the best of everything, never push it; and help
  // someone who loves the layout but wants to spend less). Same layout either way, a preview over their build, and
  // a way straight back: nothing they've chosen or typed is lost. ----------
  // Size, seats, water and jets, so moving up sounds as good as it is (Shaun, Dec 7, 2026: the Calma to the Solstice
  // is a size increase too, say so) and moving down is honest about it.
  function dims(t) { var m = String(t.size || '').match(/(\d+)\s*x\s*(\d+)/); return m ? [+m[1], +m[2]] : null; }
  function gains(from, to) {
    var a = T[from], b = T[to], da = dims(a), db = dims(b), g = [];
    var bigger = da && db && db[0] * db[1] > da[0] * da[1];
    if (bigger) g.push(db[0] + ' x ' + db[1] + ' inches instead of ' + da[0] + ' x ' + da[1]);
    if (b.seats > a.seats) g.push((b.seats - a.seats) + ' more seat' + (b.seats - a.seats > 1 ? 's' : ''));
    if (+b.gal > +a.gal) g.push((b.gal - a.gal) + ' more gallons of warm water to sink into');
    if (b.jets > a.jets) g.push(b.jets - a.jets + ' more jets');
    return { bigger: bigger, list: g };
  }
  function moveHtml(p) {
    var up = SAME_UP[chosen], down = SAME_DOWN[chosen];
    if (up && T[up]) {
      var pu = priceOf(up), d = pu ? pu.price - p.price : null;
      var gu = gains(chosen, up), same = T[up].seats === T[chosen].seats && T[up].loungers === T[chosen].loungers;
      var head = 'The ' + T[up].name + ': ' + (gu.bigger ? 'bigger, with ' : '') + (same ? 'the same ' + (T[up].loungers ? 'layout' : 'all-upright seats') + ' as your ' + T[chosen].name : 'the same feel as your ' + T[chosen].name) + ', plus Series Three';
      return '<div class="yh-move up"><p class="yh-k">Want the best of everything?</p><h3>' + esc(head) + '</h3>' +
        (gu.list.length ? '<p class="yh-move-big">' + esc((gu.bigger ? 'More room to stretch out: ' : 'More of everything: ') + (gu.list.length > 1 ? gu.list.slice(0, -1).join(', ') + ' and ' + gu.list[gu.list.length - 1] : gu.list[0]) + '.') + '</p>' : '') + '<ul>' +
        EXTRAS.map(function (x) { return '<li>' + esc(x) + '</li>'; }).join('') + '</ul>' +
        '<div class="yh-move-go">' + (d !== null ? '<b>' + (d >= 0 ? '+' : '&minus;') + money(Math.abs(d)) + '</b>' : '') +
        '<button type="button" class="pill yh-move-b" data-k="' + up + '" data-dir="up">See the ' + esc(T[up].name) + ' side by side</button></div></div>';
    }
    if (down && T[down]) {
      var pd = priceOf(down), dd = pd ? p.price - pd.price : null;
      var gd = gains(down, chosen), dd0 = dims(T[down]);
      return '<div class="yh-move down"><p class="yh-k">Want the same layout for less?</p><h3>The ' + esc(T[down].name) + ' in Series Two</h3>' +
        '<p class="yh-sub">Same comfort, fewer extras. You keep the 56-frame pumps, the wide plumbing, AQ10 insulation, ozone and the circulation pump. You’d give up WaterLab monitoring, the touchscreen and app, the extra lighting and the bigger sound system' +
        (gd.bigger && dd0 ? ', and it’s a little smaller at ' + dd0[0] + ' x ' + dd0[1] + ' inches' : '') + '.</p>' +
        '<div class="yh-move-go">' + (dd !== null && dd > 0 ? '<b>&minus;' + money(dd) + '</b>' : '') +
        '<button type="button" class="link-btn yh-move-b" data-k="' + down + '" data-dir="down">See the ' + esc(T[down].name) + ' side by side</button></div></div>';
    }
    return '';
  }
  var undo = null; // { from, picks } after a switch, so they can always go back
  function moveOpen(k, dir) {
    var cur = chosen, a = T[cur], b = T[k], pa = priceOf(cur), pb = priceOf(k), fa = FEAT[a.series] || {}, fb = FEAT[b.series] || {};
    seen(k); track(dir === 'up' ? 'UpsellViewed' : 'DownsellViewed', { from: a.name, to: b.name });
    var rows = [['Seats', layout(a), layout(b)], ['Size', a.size, b.size], ['Water', a.gal + ' gallons', b.gal + ' gallons'], ['Jets', a.jets + ' jets', b.jets + ' jets'], ['Controls', fa.controls, fb.controls], ['Lighting', fa.light, fb.light],
      ['Sound', fa.sound, fb.sound], ['Water care', fa.water, fb.water], ['App', fa.app || 'Not included', fb.app || 'Not included'], ['Power', a.power, b.power]];
    if (pa && pb) rows.push(['Your price', money(pa.price), money(pb.price)]);
    var col = function (k2, t2) { var od = colour === 'Odyssey' && t2.photos_od && t2.photos_od.length; return '<div class="yh-mv-col"><img src="/assets/img/models/' + (od ? t2.photos_od[0] : k2 + '-overhead') + '.webp" alt="The ' + esc(t2.name) + '"><b>The ' + esc(t2.name) + '</b><span>' + esc(t2.series) + '</span></div>'; };
    var d = document.createElement('div'); d.className = 'yh-mv'; d.setAttribute('role', 'dialog'); d.setAttribute('aria-modal', 'true'); d.setAttribute('aria-label', 'The ' + a.name + ' and the ' + b.name + ' side by side');
    d.innerHTML = '<div class="yh-mv-box"><button type="button" class="yh-mv-x" aria-label="Close and keep my ' + esc(a.name) + '">&times;</button>' +
      '<p class="yh-k">' + (dir === 'up' ? 'The best of everything' : 'The same layout for less') + '</p><h2>Your ' + esc(a.name) + ' or the ' + esc(b.name) + '?</h2>' +
      '<p class="yh-sub">Your colour, payment choice, coupon and details all stay as they are either way.</p>' +
      '<div class="yh-mv-cols">' + col(cur, a) + col(k, b) + '</div><div class="yh-table" role="table">' +
      rows.map(function (r) { return '<div class="yh-tr' + (r[1] !== r[2] ? ' d' : '') + '" role="row"><span role="rowheader">' + esc(r[0]) + '</span><span role="cell">' + esc(r[1]) + '</span><span role="cell">' + esc(r[2]) + '</span></div>'; }).join('') +
      '</div><div class="yh-mv-go"><button type="button" class="pill yh-mv-keep">Keep my ' + esc(a.name) + '</button><button type="button" class="pill yh-mv-sw">Switch to the ' + esc(b.name) + '</button></div></div>';
    document.body.appendChild(d); document.body.style.overflow = 'hidden';
    var close = function () { d.remove(); document.body.style.overflow = ''; document.removeEventListener('keydown', esc1); var mb = $('.yh-move-b'); if (mb) mb.focus(); };
    var esc1 = function (e) { if (e.key === 'Escape') close(); };
    document.addEventListener('keydown', esc1);
    d.addEventListener('click', function (e) { if (e.target === d) close(); });
    d.querySelector('.yh-mv-x').addEventListener('click', close);
    d.querySelector('.yh-mv-keep').addEventListener('click', function () { track('KeptMyPick', { model: a.name, looked: b.name }); close(); });
    d.querySelector('.yh-mv-sw').addEventListener('click', function () { close(); switchTo(k, dir); });
    d.querySelector('.yh-mv-keep').focus();
  }
  function switchTo(k, dir) {
    keep();
    undo = { from: chosen, picks: picks.slice(), label: LABEL[1] };
    var i = picks.indexOf(chosen);
    if (picks.indexOf(k) < 0) picks[i < 0 ? 0 : i] = k;
    chosen = k; M.chosen = k; save();
    track(dir === 'up' ? 'UpsellSwitched' : 'DownsellSwitched', { from: T[undo.from].name, to: T[k].name });
    two(); build(); tell(); undoBar();
    $('#build').scrollIntoView({ block: 'start' });
  }
  function undoBar() {
    var old = $('.yh-undo'); if (old) old.remove();
    if (!undo) return;
    var bar = document.createElement('div'); bar.className = 'yh-undo'; bar.setAttribute('role', 'status');
    bar.innerHTML = '<span>Now building the ' + esc(T[chosen].name) + '.</span><button type="button" class="link-btn">Undo, back to my ' + esc(T[undo.from].name) + '</button><button type="button" class="yh-undo-x" aria-label="Dismiss">&times;</button>';
    document.body.appendChild(bar);
    bar.querySelector('.link-btn').addEventListener('click', function () {
      keep(); var u = undo; undo = null; picks = u.picks; LABEL[1] = u.label; chosen = u.from; M.chosen = chosen; save();
      track('SwitchUndone', { model: T[chosen].name }); bar.remove(); two(); build(); tell(); $('#build').scrollIntoView({ block: 'start' });
    });
    bar.querySelector('.yh-undo-x').addEventListener('click', function () { bar.remove(); });
    setTimeout(function () { if (bar.parentNode) bar.classList.add('gone'); setTimeout(function () { if (bar.parentNode) bar.remove(); }, 400); }, 25000);
  }
  // Inside the builder, the way back stays until they switch again.
  function backLink() { return undo && undo.from !== chosen ? '<button type="button" class="link-btn yh-back-b">Back to my ' + esc(T[undo.from].name) + '</button>' : ''; }

  function fld(k, label, type, ac, v) {
    return '<div class="fz-field' + (k === 'address' ? ' fz-wide' : '') + '"><label for="yh_' + k + '">' + label + '</label><input id="yh_' + k + '" type="' + type + '" autocomplete="' + ac + '" value="' + esc(v) + '"></div>';
  }
  function wire() {
    document.querySelectorAll('#yhBuild .yh-gal').forEach(wireGal);
    document.querySelectorAll('.yh-colour').forEach(function (b) {
      b.addEventListener('click', function () { colour = b.dataset.c; M.colour = colour; save(); keep(); two(); build(); tell(); });
    });
    document.querySelectorAll('input[name=pay]').forEach(function (r) { r.addEventListener('change', function () { pay = r.value; keep(); build(); }); });
    var reg = $('.yh-reg-b'); if (reg) reg.addEventListener('click', function () { if (window.AZNoah && window.AZNoah.register) window.AZNoah.register(); try { if (window.fbq) fbq('trackCustom', 'CouponRegisterTapped'); } catch (e) {} });
    var sb = $('[data-save]'); if (sb) sb.addEventListener('click', saveModal);
    var pb = $('[data-pres]'); if (pb) pb.addEventListener('click', function () { track('PresentationFromBuilder'); });
    var nb = $('.yh-noah'); if (nb) nb.addEventListener('click', function () { if (window.AZNoah) window.AZNoah.open(); });
    var go = $('#yhGo'); if (go) go.addEventListener('click', buy);
    document.querySelectorAll('[data-item]').forEach(function (cb) {
      cb.addEventListener('change', function () {
        var it = items(), k = cb.dataset.key;
        if (cb.dataset.item === 'up') it.up[k] = cb.checked; else it.add[k] = cb.checked;
        M.items = it; save(); keep(); build(); sync();
        try { if (window.fbq) fbq('trackCustom', 'CartChanged', { item: k, on: cb.checked }); } catch (e) {}
      });
    });
    var pB = $('#yhPromoB'), pIn = $('#yhPromoIn'); if (pB && pIn) {
      var go2 = function () { applyPromo(pIn.value, $('#yhPromoMsg')); };
      pB.addEventListener('click', go2);
      pIn.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); go2(); } });
    }
    var pX = $('#yhPromoX'); if (pX) pX.addEventListener('click', function () { M.promo = ''; M.promoAmt = 0; save(); keep(); build(); bar(); });
    var mb = $('.yh-move-b'); if (mb) mb.addEventListener('click', function () { moveOpen(mb.dataset.k, mb.dataset.dir); });
    var bb = $('.yh-back-b'); if (bb) bb.addEventListener('click', function () { var u = $('.yh-undo .link-btn'); if (u) u.click(); else if (undo) { keep(); var x = undo; undo = null; picks = x.picks; LABEL[1] = x.label; chosen = x.from; M.chosen = chosen; save(); two(); build(); tell(); } });
    ['name', 'email', 'phone', 'address', 'city'].forEach(function (k) { var el = $('#yh_' + k); if (el && typed[k]) el.value = typed[k]; });
  }
  // Keep what they've typed when the builder redraws.
  var typed = {};
  function keep() { ['name', 'email', 'phone', 'address', 'city'].forEach(function (k) { var el = $('#yh_' + k); if (el) typed[k] = el.value; }); }

  function choose(k, scroll) {
    chosen = k; M.chosen = k; save();
    two(); build(); tell();
    try { if (window.fbq) fbq('trackCustom', 'ChoseHotTub', { model: T[k].name }); } catch (e) {}
    if (scroll) $('#build').scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' });
  }

  function buy() {
    keep();
    var err = $('#yhErr'), go = $('#yhGo');
    if (!colour) { err.textContent = 'Choose your shell colour first.'; $('.yh-colours').scrollIntoView({ block: 'center' }); return; }
    var v = function (k) { return ($('#yh_' + k).value || '').trim(); };
    if (v('name').split(/\s+/).length < 2) { err.textContent = 'Please add your first and last name, as they’ll appear on your agreement.'; return; }
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(v('email'))) { err.textContent = 'Please add your email, so we can send your agreement and receipt.'; return; }
    if (v('phone').replace(/\D/g, '').length < 10) { err.textContent = 'Please add your phone number, so Shaun can confirm your delivery day.'; return; }
    if (v('address').length < 4 || v('city').length < 2) { err.textContent = 'Please add your delivery address, city and postal code.'; return; }
    err.textContent = ''; go.disabled = true; go.textContent = 'Building your order…';
    try { if (window.fbq) fbq('track', 'InitiateCheckout', { content_name: T[chosen].name, currency: 'CAD', value: (priceOf(chosen) || {}).price || 0 }); } catch (e) {}
    fetch(API, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({
      model: T[chosen].name, colour: colour, pay: pay, coupon: couponOk() ? M.coupon : '', promo: promoVal() ? M.promo : '', items: itemsForOrder(),
      name: v('name'), email: v('email'), phone: v('phone'), address: v('address'), city_pc: v('city')
    }) }).then(function (r) { return r.json(); }).then(function (j) {
      if (!j.sign_url) throw new Error(j.error || 'Something went wrong.');
      location.href = j.sign_url;
    }).catch(function (e) {
      go.disabled = false; go.textContent = 'Continue to sign and pay';
      err.textContent = (e && e.message) || 'Something went wrong. Please try again, or call or text 236-304-4424.';
    });
  }

  // ---------- Noah ----------
  function readable() { var r = M.readable || {}; return Object.keys(r).map(function (k) { return k + ': ' + r[k]; }).join('; '); }
  function detail() {
    return { picks: picks.map(function (k) { return T[k].name; }).join(' and '), answers: readable(), first: first, coupon: M.coupon || '', build: true,
      chosen: chosen ? T[chosen].name : '', colour: colour, looked: (M.looked || []).join(', '),
      lead: { answers: M.answers || {}, readable: M.readable || {}, picks: picks, recommendation: M.recommendation || '' } };
  }
  function tell() { try { document.dispatchEvent(new CustomEvent('az:yhctx', { detail: detail() })); } catch (e) {} }
  document.addEventListener('az:coupon', function (e) {
    var code = e.detail && e.detail.code; if (!code) return;
    if (/^NOAH-XMAS-\d+-[A-Z]$/i.test(code)) { applyPromo(code, null); return; }
    M.coupon = code; save(); keep(); build(); cpBox();
    var row = $('.yh-row.coupon'); if (row) { row.classList.add('new'); }
  });
  function noah() {
    if (back) save();
    // Noah speaks first once, with their two and why; on later visits he just knows where they are.
    var start = function () {
      if (!window.AZNoah) return setTimeout(start, 300);
      if (back) {
        var names = picks.map(function (k) { return 'the ' + T[k].name; }).join(' or ');
        window.AZNoah.back('You got your coupon, perfect! We\u2019ll make sure it\u2019s applied to your purchase once you decide on the right hot tub.\n\nWhich one are you leaning towards' + (picks.length > 1 ? ', ' + names : '') + '?');
      } else if (!M.noah && hasAnswers && picks.length > 1) {
        M.noah = Date.now(); save();
        document.dispatchEvent(new CustomEvent('az:fzdone', { detail: detail() }));
      }
      tell();
    };
    setTimeout(start, 1500);
  }


  // ---------- The $500 coupon box (Shaun, Dec 6, 2026): shown on the page, not only through Noah. They can register it
  // here (first name, email, phone) or keep scrolling to their hot tubs; Noah reinforces it in the chat. ----------
  var LEAD = 'https://zfqzajshbjfmflbttabq.supabase.co/functions/v1/lead';
  function cpThanks() { return /^presentation/.test((M.answers || {}).source || '') ? 'A thank-you for watching.' : 'Our thank-you for finding your Zen.'; }
  function cpArt(code) {
    return '<div class="fz-coupon' + (code ? '' : ' locked') + ' yh-cp-art"><div class="fzc-stripes"><i></i><i></i><i></i><i></i><i></i><i></i></div>' +
      '<div class="fzc-main"><span class="fzc-eye">AquaZen coupon</span><strong>$500 off</strong>' +
      '<span class="fzc-what">your Series Two or Series Three hot tub.</span>' +
      '<span class="fzc-thanks">' + cpThanks() + ' On top of the season of giving back, and it never expires.</span></div>' +
      '<div class="fzc-stub"><span class="fzc-eye">' + (code ? 'Your code' : 'Code') + '</span><b>' + (code ? esc(code) : 'ZEN-•••-500') + '</b></div></div>';
  }
  // ---------- Save to my profile (Dec 14, 2026, Shaun): right after the questions (and Noah's video), a bold block that
  // sells the value of an AquaZen profile, then their two hot tubs underneath, never hidden behind it. For a first name,
  // email (and a phone) they get a real account: their two saved and emailed with prices, their cart, today's package
  // kept, a free delivery assessment, a stock heads-up, everything to learn about hot tubs, and the $500 coupon.
  // Only the headline rotates (sticky per browser), so we learn which value people care about most. ----------
  // Every line moves them toward the sale (Shaun, Dec 14, 2026: never hand them a reason to wait).
  // Value-led capture experiment (Dec 23, 2026, approved by Shaun under the Arbutus cards LEAD-VALUE-001, SELL-NEXT-STEP-001,
  // READINESS-GROUPS-001, LEAD-STAGES-001): lead with what's useful (their two, their real price, honest tips), the $500 kept
  // as a bonus. We contact every lead to help (email first, a call if they go quiet), so no promise of silence. One clean arm (save_v 'value') so the low-volume result is readable.
  var SAVE_HEADS = {
    value: { h: 'Your two hot tubs, and your real price, saved for you.', p: 'We’ll email your two with today’s full price and package, and Shaun will follow up with a few honest tips to help you choose the right one.' },
    coupon: { h: 'Take $500 off your hot tub.', p: 'Create your free AquaZen profile and $500 comes off, on top of every upgrade we’re including this season.' },
    lock: { h: 'Lock in today’s price and package.', p: 'Every available upgrade, steps, a cover lifter and delivery at $0, plus $500 off. It’s the season of giving back, for a limited time. Lock it into your profile now.' },
    guide: { h: 'Get the right hot tub, at the best price, with Shaun and Tovi.', p: 'Your profile holds your two, your cart and your $500 off, and puts Shaun and Tovi in your corner from choosing to delivery day.' }
  };
  var saveV = 'value';
  function saveList() {
    var two = picks.length > 1 ? 'your two' : 'your hot tub';
    var items = [
      ['Your two and your real price, in your inbox', 'Both your matches with every number: today’s price, what’s included and what you save, so you can weigh it on your own time.'],
      ['A few honest tips while you decide', 'From Shaun and Tovi: what actually matters when you choose a hot tub, and what to ignore. Worth having even if you never buy.'],
      ['Saved to any device', 'Your two and your build are held for you, so you can pick up on your phone or your computer whenever it suits.'],
      ['First in line for stock', 'These are shared by every AquaSolus dealer in North America. If ' + two + ' start selling out, you hear first.'],
      ['Shaun and Tovi in your corner', 'Real help from choosing the right hot tub to delivery day, from Shaun and Tovi themselves, not a call centre.'],
      ['Plus $500 off when you’re ready', 'Your own AquaZen coupon comes with your profile, on top of every free upgrade, waiting on your price for whenever you decide.']
    ];
    return '<ul class="yh-sv-list">' + items.map(function (x) { return '<li><b>' + x[0] + '</b><span>' + x[1] + '</span></li>'; }).join('') + '</ul>';
  }
  function cpBox() {
    var sec = $('#yhCp'), box = $('#yhCpIn'); if (!sec || !box || !SAVE_PAGE) return;
    sec.hidden = false;
    if (signedIn || M.coupon && M.account) {
      box.innerHTML = '<div class="yh-sv done"><div class="yh-sv-l"><p class="yh-sv-eye">Your AquaZen profile</p><h2>It’s all saved' + (first ? ', ' + esc(first) : '') + '.</h2>' +
        '<p>Your $500 off and today’s package are locked in. Pick your hot tub and build it: the $500 comes off your price right there.</p>' +
        '<p class="yh-sv-btns">' + (SAVE_PAGE ? '<a class="pill" href="' + twoUrl() + '">See my two and build mine</a><a class="pill pill-ghost" href="/portal/">Open my profile</a>' : '<a class="pill" href="/portal/">Open my profile</a>') + (M.assess ? '<a class="pill pill-ghost" href="/assess/?t=' + encodeURIComponent(M.assess) + '" data-assess>Free delivery assessment</a>' : '') + '</p>' +
        '<p class="yh-sv-small">On another phone or computer? Tap <b>Back to my hot tub</b> in your email and your build is right where you left it.</p></div>' +
        '<div class="yh-sv-r">' + (M.coupon ? cpArt(M.coupon) : '') + '</div></div>';
      var ab = $('[data-assess]'); if (ab) ab.addEventListener('click', function () { try { if (window.fbq) fbq('trackCustom', 'AssessOpened'); } catch (e) {} });
      return;
    }
    var H = SAVE_HEADS[saveV];
    box.innerHTML = '<div class="yh-sv"><div class="yh-sv-l"><p class="yh-sv-eye">Save to my profile</p><h2>' + H.h + '</h2><p class="yh-sv-lede">' + H.p + '</p>' + saveList() + '</div>' + formHtml() + '</div>' +
      '<p class="yh-sv-skip"><a class="yh-go-btn yh-go-sm" href="' + twoUrl() + '" data-cp-go><b>' + esc(goLabel()) + '</b></a></p>';
    wireForm($('.yh-sv form'));
    $('[data-cp-go]').addEventListener('click', function () { track('SaveSkipped', { v: saveV }); });
    try {
      var seen = false, io = new IntersectionObserver(function (es) { if (!seen && es.some(function (x) { return x.isIntersecting; })) { seen = true; io.disconnect(); if (window.fbq) fbq('trackCustom', 'SaveShown', { v: saveV }); } }, { threshold: 0.4 });
      io.observe(sec);
    } catch (e) {}
  }
  function twoUrl() { return '/your-hot-tub/' + location.search; }
  // The way forward to their hot tubs, big and clear (Dec 15, 2026, Shaun: 6 of 9 left this page without seeing them).
  function goLabel() { return picks.length > 1 && T[picks[0]] && T[picks[1]] ? 'See the ' + T[picks[0]].name + ' and the ' + T[picks[1]].name : 'Show me my two hot tubs'; }
  (function () {
    var g = document.getElementById('yhGoTwo'); if (!g || !SAVE_PAGE) return;
    g.href = twoUrl(); g.querySelector('b').textContent = goLabel();
    g.addEventListener('click', function () { track('SeeTwoTapped', { where: 'under video' }); });
  })();
  function formHtml() {
    return '<form class="yh-sv-r" novalidate><p class="yh-sv-for">Where should we send your two?</p>' +
      '<div class="yh-cp-f"><input name="first" autocomplete="given-name" placeholder="First name" aria-label="First name">' +
      '<input name="email" type="email" autocomplete="email" placeholder="Email" aria-label="Email">' +
      '<input name="phone" type="tel" autocomplete="tel" placeholder="Phone (optional)" aria-label="Phone, optional"></div>' +
      // Optional readiness question (READINESS-GROUPS-001): asked to help, never required, and it never blocks seeing the hot tubs.
      '<fieldset class="yh-rdy"><legend>When are you hoping to be enjoying it? <span>Optional</span></legend>' +
      '<label><input type="radio" name="rdy" value="active"> <span>Within a couple of weeks</span></label>' +
      '<label><input type="radio" name="rdy" value="future"> <span>In the next few months</span></label>' +
      '<label><input type="radio" name="rdy" value="exploring"> <span>Just looking for now</span></label></fieldset>' +
      '<p class="yh-sv-why"><b>Why send them?</b> So your two, your price and your $500 off are held for you, you can come back on any device with one tap from your email, and Shaun can reach you to help you choose and get to delivery day.</p>' +
      '<div class="yh-ok"><p class="yh-ok-h">So we can help you, may we stay in touch?</p><p class="yh-ok-p">In order for Shaun, Tovi and Noah to assist you, we need your permission to email you and text you.</p>' +
      '<label><input type="checkbox" name="ok"> <span>' + CONSENT + '</span></label></div>' +
      '<button class="pill" type="submit" data-save-btn>Email me my two</button><p class="yh-rdy-note" hidden></p><p class="yh-cp-err" role="alert"></p>' +
      '<p class="yh-sv-small">Free, no spam. Just your two, your price, and a few honest tips. <button type="button" class="link-btn" data-signin>Already have a profile? Get back in</button></p></form>';
  }
  // Permission to email and text (Dec 14, 2026, Shaun). Unticked to start, never pre-ticked: Canada's anti-spam law
  // (CASL) needs a clear yes. The exact words they agreed to are saved with the date.
  var CONSENT = 'Yes, AquaZen can email and text me about my hot tub search: my two, my cart, stock updates and offers. I can stop any time.';
  var onSaved = null;
  function wireForm(f, done) {
    onSaved = done || null;
    f.addEventListener('submit', function (e) { e.preventDefault(); f.dataset.mode === 'signin' ? signIn(f) : cpSend(f); });
    f.querySelector('[data-signin]').addEventListener('click', function () { signInMode(f); });
    // SELL-NEXT-STEP-001: the readiness answer sets the next step. Active ("within a couple of weeks") = a buyer, so the
    // ask becomes a call to book the free in-home consultation. Future/exploring stay a value email (nurture). Capture
    // surface is otherwise unchanged, so the reels' impact stays measurable.
    f.querySelectorAll('input[name=rdy]').forEach(function (r) { r.addEventListener('change', function () { applyReadiness(f); }); });
  }
  function applyReadiness(f) {
    if (f.dataset.mode === 'signin') return;
    var v = (f.querySelector('input[name=rdy]:checked') || {}).value || '';
    var btn = f.querySelector('[data-save-btn]'), note = f.querySelector('.yh-rdy-note');
    if (!btn) return;
    if (v === 'active') {
      btn.textContent = 'Email my two and have Shaun call me';
      if (note) { note.hidden = false; note.textContent = 'Shaun will call to set up your free in-home consultation, so you can be enjoying it within a couple of weeks.'; }
    } else {
      btn.textContent = 'Email me my two';
      if (note) { note.hidden = true; note.textContent = ''; }
    }
  }
  // Coming back without a password: we email their "Back to my hot tub" link (Dec 15, 2026).
  function signInMode(f) {
    f.dataset.mode = 'signin';
    f.querySelector('.yh-sv-for').textContent = 'Welcome back. We’ll email you your way back in';
    f.first.hidden = true; f.phone.hidden = true;
    ['.yh-ok', '.yh-sv-why'].forEach(function (q) { var x = f.querySelector(q); if (x) x.hidden = true; });
    f.querySelector('button[type=submit]').textContent = 'Email me my link';
    f.querySelector('.yh-sv-small').innerHTML = 'Own an AquaZen hot tub? <a class="link" href="/login/">Sign in with your password</a>.';
  }
  function emailed(f, em) {
    f.innerHTML = '<p class="yh-sv-for">Check your email</p><p class="yh-sv-why">We sent a link to <b>' + esc(em) + '</b>. Tap <b>Back to my hot tub</b> and you’re straight back in your profile, with your two, your build and your $500 off. It can take a minute, so check your spam folder too.</p>' +
      '<p class="yh-sv-small">Nothing there? Call or text Shaun at 236-304-4424.</p>';
  }
  function afterAccount(first0) {
    signedIn = true; M.account = true; first = first0 || first; M.first = first; save();
    window.AZ.api('shopper', { action: 'save', saved: profileData(), cart: cartNow() }).catch(function () {});
    if (onSaved) { onSaved(); onSaved = null; }
    cpBox(); build(); tell();
  }
  function signIn(f) {
    var em = f.email.value.trim(), er = $('.yh-cp-err'), btn = f.querySelector('button[type=submit]');
    er.textContent = '';
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(em)) return (er.textContent = 'Add the email you saved your profile with.');
    if (!window.AZ) return (er.textContent = 'This isn’t available right now. Please try again in a moment.');
    btn.disabled = true; btn.textContent = 'Sending…';
    window.AZ.api('shopper', { action: 'link', email: em, next: twoUrl() }).then(function () { track('ProfileLinkRequested'); emailed(f, em); })
      .catch(function () { btn.disabled = false; btn.textContent = 'Email me my link'; er.textContent = 'It didn’t go through. Try again, or call or text 236-304-4424.'; });
  }
  function cpSend(f) {
    var fn = f.first.value.trim(), em = f.email.value.trim(), ph = f.phone.value.trim(), er = $('.yh-cp-err'), btn = f.querySelector('button[type=submit]');
    er.textContent = '';
    if (!fn) return (er.textContent = 'Add your first name, so we know who it’s for.');
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(em)) return (er.textContent = 'Add your email, so we can send you your two.');
    if (ph && ph.replace(/\D/g, '').length < 10) return (er.textContent = 'Add your phone number with the area code, or leave it blank.');
    var ok = !!(f.ok && f.ok.checked);
    var rdy = (f.querySelector('input[name=rdy]:checked') || {}).value || '';
    if (!ok && !f.dataset.asked) {
      f.dataset.asked = '1'; f.querySelector('.yh-ok').classList.add('ask');
      return (er.textContent = 'In order for us to assist you, please tick the box so we can email and text you. Or tap again to continue without it.');
    }
    if (!window.AZ) return (er.textContent = 'Saving isn’t available right now. Please try again in a moment.');
    btn.disabled = true; btn.textContent = 'Saving…';
    var a = JSON.parse(JSON.stringify(M.answers || {}));
    if (!/^(presentation|finder|landing)/.test(a.source || '')) a.source = 'finder';
    if (chosen) a.build_model = T[chosen].name;
    if (colour) a.build_colour = colour;
    a.picks = picks.slice(0, 2);
    a.save_v = saveV;
    a.readiness = rdy || 'unknown';
    if ((M.looked || []).length) a.also_looked = M.looked.slice(0, 6);
    var RDY = { active: 'Within a couple of weeks', future: 'In the next few months', exploring: 'Just looking for now' };
    var rd = JSON.parse(JSON.stringify(M.readable || {}));
    if (chosen) rd['Customizing'] = T[chosen].name + (colour ? ' in ' + colour : '');
    if ((M.looked || []).length) rd['Also looked at'] = M.looked.join(', ');
    if (rdy) rd['When they hope to enjoy it'] = RDY[rdy];
    // Next step by readiness: active = call to book the free in-home consultation; otherwise email-first nurture.
    var active = rdy === 'active';
    a.intent = active ? 'consultation' : 'nurture';
    rd['Next step'] = active ? 'Call to book a free in-home consultation (ready within a couple of weeks)'
      : rdy === 'future' ? 'Email-first nurture (hoping for the next few months)'
      : rdy === 'exploring' ? 'Email-first nurture, light touch (just looking for now)'
      : 'Follow up by email';
    rd['Registered by'] = 'Value-led capture (' + (SAVE_PAGE ? 'Your matches' : 'the builder') + ')' + (rdy ? ', readiness: ' + RDY[rdy].toLowerCase() : '') + (ph ? ', left a phone number' : '');
    var nm = fn.split(/\s+/)[0].slice(0, 60);
    // 1. The lead (Shaun's email, the coupon, the delivery assessment link). 2. The account. 3. Sign them in.
    fetch(LEAD, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({
      first_name: nm, last_name: fn.split(/\s+/).slice(1).join(' ').slice(0, 60), email: em.slice(0, 160), phone: ph.slice(0, 40),
      email_ok: ok, sms_ok: ok && !!ph, consent_text: ok ? CONSENT : '', answers: a, readable: rd, picks: picks.slice(0, 2), recommendation: String(M.recommendation || '').slice(0, 500), meet: '', visit: '' }) })
      .then(function (r) { return r.json().then(function (j) { if (!r.ok || !j.coupon) throw new Error(j.error || 'failed'); return j; }); })
      .then(function (j) {
        M.coupon = j.coupon; M.assess = j.assess || ''; M.first = nm; first = nm; save();
        return window.AZ.api('shopper', { action: 'signup', email: em, first: nm, phone: ph, email_ok: ok, sms_ok: ok && !!ph, consent_text: ok ? CONSENT : '', saved: profileData(), cart: cartNow(), next: twoUrl() })
          .catch(function (e) {
            // Already has a profile: we can't sign them in from a form, so their way back is in their inbox.
            if (e.data && e.data.exists && e.data.emailed) { emailed(f, em); throw { quiet: true }; }
            throw e;
          });
      })
      .then(function (r) {
        // Signed in on this device straight away, with no password (a one-time token from the server).
        if (!r || !r.token_hash) throw new Error('Your profile is saved, but we couldn’t sign you in here. Check your email for your way back');
        return window.AZ.sb.auth.verifyOtp({ token_hash: r.token_hash, type: 'magiclink' }).then(function (v) { if (v.error) throw new Error('Your profile is saved. Check your email for your way back'); });
      })
      .then(function () {
        // The thank-you page (/profile-created/) fires CompleteRegistration, the event Meta optimizes for. From the builder's
        // pop-up they stay on their build, so it fires here instead (once either way).
        try { if (window.fbq) fbq('track', 'Lead', { content_name: 'Save to my profile', v: saveV }); } catch (e) {}
        if (SAVE_PAGE) {
          signedIn = true; M.account = true; M.first = nm; save();
          var go = function () { location.href = '/profile-created/' + location.search; };
          window.AZ.api('shopper', { action: 'save', saved: profileData(), cart: cartNow() }).then(go, go);
          setTimeout(go, 2500);
          return;
        }
        try { if (window.fbq) fbq('track', 'CompleteRegistration', { content_name: 'AquaZen profile', where: 'builder' }); sessionStorage.setItem('az-reg', '1'); } catch (e) {}
        afterAccount(nm);
        try { if (!SAVE_PAGE && window.AZNoah && window.AZNoah.back) window.AZNoah.back('Your profile is set up, ' + first + '. Everything’s saved, and your $500 coupon is on its way to your inbox.\n\nWhich one are you leaning towards' + (picks.length > 1 ? ', the ' + T[picks[0]].name + ' or the ' + T[picks[1]].name : '') + '?'); } catch (e) {}
      })
      .catch(function (e) { if (e && e.quiet) return; btn.disabled = false; btn.textContent = f.dataset.mode === 'signin' ? 'Sign in and save' : 'Email me my two'; er.textContent = (e && e.message && e.message !== 'failed' ? e.message + '. ' : '') + (f.dataset.mode === 'signin' ? '' : 'It didn’t go through. Try again, or call or text 236-304-4424.'); });
  }
  // Already signed in (or signing in from another tab): load their profile and keep it in step.
  function profileStart() {
    if (!window.AZ || !window.AZ.me) return;
    var qs = new URLSearchParams(location.search), pt = qs.get('p');
    var stripP = function () { qs.delete('p'); try { history.replaceState(null, '', location.pathname + (qs.toString() ? '?' + qs : '') + location.hash); } catch (e) {} };
    var pre = !pt ? Promise.resolve() : window.AZ.api('shopper', { action: 'token', t: pt }).then(function (r) {
      stripP();
      if (r.owner) { location.href = '/login/'; return new Promise(function () {}); }
      track('ProfileLinkOpened');
      return window.AZ.sb.auth.verifyOtp({ token_hash: r.token_hash, type: 'magiclink' });
    }).catch(function () { stripP(); });
    pre.then(function () { return window.AZ.me(); }).then(function (me) {
      if (!me || me.profile.role !== 'customer') return;
      if (SAVE_PAGE) { location.replace(twoUrl()); return; }
      return window.AZ.api('shopper', { action: 'get' }).then(function (g) {
        signedIn = true; M.account = true;
        if (g.coupon) M.coupon = g.coupon; if (g.assess) M.assess = g.assess; if (g.first) { first = g.first; M.first = first; }
        var sv = g.saved || {};
        if (!(M.picks || []).length && (sv.picks || []).length) { M.picks = sv.picks; M.answers = sv.answers; M.readable = sv.readable; }
        if (!M.items && sv.items) M.items = sv.items;
        if (!chosen && g.cart && g.cart.slug && T[g.cart.slug] && picks.indexOf(g.cart.slug) > -1) { chosen = g.cart.slug; M.chosen = chosen; if (g.cart.colour) { colour = g.cart.colour; M.colour = colour; } }
        save(); cpBox(); two(); build(); tell();
      });
    }).catch(function () {});
  }

  // Noah's video plays by itself, muted (browsers only allow that); one tap starts it again from the top with sound.
  (function () {
    var v = $('#yhNoahVid'), b = $('#yhVidSnd'); if (!v || !b) return;
    var p = v.play(); if (p && p.catch) p.catch(function () { v.controls = true; b.hidden = true; });
    var sound = function () { v.muted = false; v.currentTime = 0; v.controls = true; v.play().catch(function () {}); b.hidden = true; track('NoahVideoSound'); };
    b.addEventListener('click', sound);
    v.addEventListener('click', function () { if (v.muted) sound(); });
  })();
  hero(); cpBox(); profileStart();
  if (SAVE_PAGE) return;
  two(); build(); noah();
  // From a model page's "Customize" button: straight to the builder.
  if (q.get('build') && chosen) setTimeout(function () { $('#build').scrollIntoView({ block: 'start' }); }, 400);
  fetch(API).then(function (r) { return r.json(); }).then(function (j) {
    if (!j || !j.tubs) return;
    P = j;
    // The live stock from the back office replaces the built-in numbers.
    if (j.stock && j.stock.length) {
      STOCK = {};
      j.stock.forEach(function (r) { var k = String(r.model).toLowerCase(); (STOCK[k] = STOCK[k] || {})[r.colour] = r.qty; });
      var d = new Date(j.stock[0].as_of + 'T12:00:00'); if (!isNaN(d)) STOCK_AS_OF = d.toLocaleDateString('en-CA', { month: 'short', day: 'numeric' });
    }
    two(); build();
    // A Christmas code can also arrive on the link (?c=NOAH-XMAS-...); check it with the server, then apply.
    if (pendingPromo && !promoVal()) applyPromo(pendingPromo, null);
  }).catch(function () {});
})();
