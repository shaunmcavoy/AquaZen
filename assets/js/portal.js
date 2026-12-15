(function () {
  var $ = function (s) { return document.querySelector(s); };
  var STEPS = [
    ['signed', 'Agreement signed', 'Your signed copy and how to get your spot ready were emailed to you.'],
    ['deposit_paid', 'Deposit received', 'Thank you. Your order is in with AquaSolus.'],
    ['delivery_scheduled', 'Delivery booked', 'Make sure your base, power and access are ready for the day.'],
    ['delivered', 'Delivered', 'Enjoy your Zen Time. Your serial number is on file for warranty.']
  ];
  var ORDER = ['signed', 'deposit_paid', 'delivery_scheduled', 'delivered'];
  function dl(label, v) { return v ? '<div><dt>' + label + '</dt><dd>' + AZ.esc(v) + '</dd></div>' : ''; }


  // Delivery photos, serial number and service history for each tub.
  var TOPIC = { water: 'Water care', heating: 'Heating or temperature', jets: 'Jets or pumps', leak: 'A leak', controls: 'Controls or error code', cover: 'Cover or lifter', other: 'Something else' };
  function loadDetails(s) {
    AZ.api('portal-details', { sale_id: s.id }).then(function (r) {
      var el = document.querySelector('[data-details="' + s.id + '"]'); if (!el) return;
      var html = '';
      if (r.photos && r.photos.length) html += '<h3>Delivery day</h3><p class="muted">Photos our team took of your ' + AZ.esc(AZ.noun(s)) + ' in place' + (s.serial_number ? ', with serial number <b>' + AZ.esc(s.serial_number) + '</b> on file' : '') + '. They’re kept here for your warranty, so you never have to go looking.</p><div class="deliv-photos">' +
        r.photos.map(function (u) { return '<a href="' + AZ.esc(u) + '" target="_blank" rel="noopener"><img src="' + AZ.esc(u) + '" alt="Your tub on delivery day"></a>'; }).join('') + '</div>';
      if (r.requests && r.requests.length) html += '<h3>Your service requests</h3><ul class="svchist">' + r.requests.map(function (q) {
        return '<li><b>#' + q.number + ' ' + AZ.esc(TOPIC[q.topic] || q.topic) + '</b> <span class="pill ' + (q.status === 'done' ? 'pill-green' : q.status === 'booked' ? 'pill-gold' : '') + '">' + ({ new: 'Received', booked: 'Booked' + (q.booked_for ? ' for ' + AZ.dayLabel(q.booked_for) : ''), done: 'Done' }[q.status]) + '</span><span class="muted small">' + AZ.date(q.created_at) + '</span></li>';
      }).join('') + '</ul>';
      el.innerHTML = html;
    }).catch(function () {});
  }
  function shrink(file) {
    return new Promise(function (resolve, reject) {
      var img = new Image(), url = URL.createObjectURL(file);
      img.onload = function () {
        var k = Math.min(1, 1600 / Math.max(img.width, img.height)), c = document.createElement('canvas');
        c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
        c.getContext('2d').drawImage(img, 0, 0, c.width, c.height); URL.revokeObjectURL(url); resolve(c.toDataURL('image/jpeg', 0.82));
      };
      img.onerror = function () { reject(new Error('One of the photos couldn’t be read. Try a JPG or PNG.')); };
      img.src = url;
    });
  }
  function sendService(e) {
    e.preventDefault();
    var f = e.target, m = f.querySelector('.formmsg'), btn = f.querySelector('button[type=submit]');
    if (f.message.value.trim().length < 5) { m.textContent = 'Tell us a little about what’s going on.'; return; }
    var files = Array.prototype.slice.call(f.photos.files || []).slice(0, 4);
    btn.disabled = true; m.textContent = 'Sending...';
    Promise.all(files.map(shrink)).then(function (photos) {
      return AZ.api('service-request', { sale_id: f.dataset.svcform, topic: f.topic.value, message: f.message.value, photos: photos });
    }).then(function (r) {
      f.reset(); m.textContent = 'Sent. Request #' + r.number + ' is in, and Shaun will be in touch within one business day. We emailed you a copy.';
      loadDetails({ id: f.dataset.svcform });
    }).catch(function (err) { m.textContent = err.message; }).finally(function () { btn.disabled = false; });
  }

  // Water care: a few minutes a week keeps the water clear and soft, so the tub stays a place to relax.
  var GUIDE = '<article class="card guide" id="water-care"><p class="eyebrow teal">Water care</p><h2>Clear, soft water in a few minutes a week</h2>' +
    '<p class="muted">Your AquaSolus cleans the water for you all day: every drop runs through the filter and the double ozonator, ozone then UV, again and again. Your part is a quick check each week, so the water stays clear, soft and comfortable on your skin, and your time in the tub is just for relaxing.</p>' +
    '<div class="guide-cols">' +
      '<div><h3>Every time you soak</h3><ul><li>Rinse off first. Lotions, makeup and deodorant are what cloud water fastest.</li><li>Afterwards, add 1 teaspoon of chlorine granules with the jets running. Your double ozonator does the rest, so that\u2019s all the sanitizer you need.</li><li>Put the cover back on and lock it. It keeps heat in, leaves and rain out, and little ones safe.</li></ul></div>' +
      '<div><h3>Once a week</h3><ul><li>Test the water with a strip and adjust sanitizer and pH so they sit in the ranges on your test kit. Balanced water is gentle on skin and protects the equipment.</li><li>Rinse the filter. A clean filter lets the water move freely, which is what keeps it clear.</li><li>Wipe the waterline so nothing builds up.</li></ul></div>' +
      '<div><h3>Every month</h3><ul><li>Check calcium hardness. Our soft water needs a little help to stay gentle on the heater and jets.</li><li>Check the water level. Keep it above the highest jets.</li></ul></div>' +
      '<div><h3>Every few months</h3><ul><li>Drain and refill with fresh water, and give the filter a deep clean.</li><li>Clean and condition the cover so it stays light and keeps sealing well.</li></ul></div>' +
    '</div><div class="formactions"><a class="btn btn-gold" href="/assets/docs/aquazen-owners-manual.pdf" target="_blank" rel="noopener">Owner\u2019s manual</a><a class="btn btn-line" href="/assets/docs/aquazen-pre-delivery-guide.pdf" target="_blank" rel="noopener">Pre-delivery guide</a></div>' +
    '<p class="muted small">Not sure what a test result means? Snap a photo of the strip next to the bottle and send it with a service request. We’re happy to help.</p></article>';

  var FAQS = [
    ['How hot should I keep it?', 'Most people love it somewhere between 100 and 104°F. Start around 100 and nudge it up until it feels right. Keeping it at the same temperature all the time is more efficient than heating it up for each soak.'],
    ['Should I leave it running all the time?', 'Yes. Your tub filters and heats on its own schedule, and with the cover on and AQ10 insulation keeping 100% of the water insulated, it isn’t working hard to do it. Turning it off and reheating uses more power, not less.'],
    ['The water looks cloudy. What do I do?', 'Test it first. Cloudy water usually means the sanitizer is low or the filter needs a rinse. Rinse the filter, adjust the water to your test kit’s ranges and run the jets for a bit. If it doesn’t clear in a day, send us a service request.'],
    ['How often should I change the water?', 'About every three to four months is a good rhythm, sooner if the tub gets a lot of use or the water starts to feel tired. Fresh water is the easiest way to keep things simple.'],
    ['The power went out, or the breaker tripped.', 'Reset the breaker or the GFCI at the disconnect. If it trips again right away, leave it off and send us a service request or call. That’s your tub telling us something needs a look. In cold weather, keep the cover on tight to hold the heat in.'],
    ['There’s a code on the control panel.', 'Write it down or take a photo, then send a service request with the code. Most codes are simple, like a low water level or a filter that needs a rinse, and the code tells us exactly where to look.'],
    ['How do I make a warranty claim?', 'Send a service request. Your serial number and delivery photos are already on file, so you don’t need to find anything. We’ll take it from there.'],
    ['Can I use my own chemicals?', 'Hot tub chemicals only, never pool chemicals, and chlorine, not bromine. We don\u2019t recommend bromine in our tubs. Add one thing at a time with the jets running. If you’re not sure about a product, ask us first. It’s an easy way to protect your warranty.']
  ];
  var FAQ = '<article class="card faq" id="faq"><p class="eyebrow teal">Questions</p><h2>What new owners ask most</h2>' +
    FAQS.map(function (q) { return '<details><summary>' + q[0] + '</summary><p>' + q[1] + '</p></details>'; }).join('') +
    '<p class="muted small">Still wondering about something? Call or text Shaun at 236-304-4424.</p></article>';

  // ---- Delivery Prep (Dec 10, 2026, Shaun; renamed from Get ready for delivery Dec 15) ----
  // A checklist and the photos our delivery team needs to plan the way in. They save as they're taken and go
  // to the sales team and the crew; "Send to AquaZen" tells us they're done.
  var READY = [
    ['spot', 'I’ve picked the spot', 'Level, easy to reach from the house, with room to service it on every side.'],
    ['base', 'The base is finished and level', 'Strong enough to carry a full hot tub with people in it. Page 4 of your pre-delivery guide shows good bases.'],
    ['power', 'The electrical is booked', 'Our electrical partner can wire it before or after delivery. We recommend after, so they only come once. Call or text 778-229-2560.'],
    ['path', 'The way in is clear', 'From where our truck and trailer park, all the way to the spot.']
  ];
  var SHOTS = [
    ['parking', 'Truck and trailer to the gate', 'Where our truck and trailer can park, and the way from there to your gate.', true],
    ['gate', 'Gate access', 'Your gate, open, so we can see how wide it is.', true],
    ['corners', 'Tight corners', 'Any tight corners on the way in.', false],
    ['obstacles', 'Anything in the way', 'Anything you think could be a problem: trees, a fence, a slope, a hose reel.', false],
    ['spot', 'Where it’s going', 'The spot where your hot tub will sit.', true],
    ['steps', 'Steps on the way', 'Every step between the truck and the spot. We don’t carry hot tubs up or down staircases, so this helps us plan the route.', false],
    ['panel', 'Electrical panel', 'Your electrical panel, with the door open.', true],
    ['gfci', 'GFCI disconnect', 'The GFCI disconnect near the spot, if it’s already in.', false]
  ];
  function readyHtml(s, a) {
    var by = {}; (a.photos || []).forEach(function (p) { if (p.slot !== 'extra') by[p.slot] = p; });
    var extra = (a.photos || []).filter(function (p) { return p.slot === 'extra'; }), ticks = a.ready || {};
    var need = SHOTS.filter(function (x) { return x[3]; }), have = need.filter(function (x) { return by[x[0]]; }).length;
    return '<h3>Delivery Prep</h3>' +
      '<p class="muted">A few things to do before we book your delivery. Each one keeps delivery day quick and easy, and your photos let our delivery team plan the way in, so there are no surprises.</p>' +
      '<ul class="readylist">' + READY.map(function (r) {
        return '<li><label><input type="checkbox" data-tick="' + r[0] + '"' + (ticks[r[0]] ? ' checked' : '') + '><span><b>' + r[1] + '</b><small>' + r[2] + '</small></span></label></li>';
      }).join('') + '</ul>' +
      '<h3>Photos for our delivery team</h3><p class="muted">Take them right here on your phone. They save as soon as you take them. <b>' + have + ' of ' + need.length + '</b> of the ones we need are in.</p>' +
      '<div class="dslots">' + SHOTS.map(function (x) {
        var item = by[x[0]];
        return '<div class="dslot' + (item ? ' has' : '') + '" data-rslot="' + x[0] + '">' +
          '<div class="dslot-img">' + (item ? '<a href="' + AZ.esc(item.url) + '" target="_blank" rel="noopener"><img src="' + AZ.esc(item.url) + '" alt="' + x[1] + '"></a>' : '<span>' + x[1] + '</span>') + '</div>' +
          '<p class="dslot-name">' + (item ? '<span class="tick" aria-hidden="true">&#10003;</span> ' : '') + x[1] + (x[3] ? '' : ' <span class="opt">(if any)</span>') + '</p>' +
          '<p class="muted small rhint">' + x[2] + '</p>' +
          '<div class="dslot-btns"><label class="act">' + (item ? 'Retake' : 'Take photo') + '<input type="file" accept="image/*" capture="environment" data-rshot hidden></label>' +
          '<label class="act act-soft">Album<input type="file" accept="image/*" data-rshot hidden></label></div><p class="dslot-msg" data-rmsg></p></div>';
      }).join('') + '</div>' +
      '<div class="deliv-photos">' + extra.map(function (p) { return '<a href="' + AZ.esc(p.url) + '" target="_blank" rel="noopener"><img src="' + AZ.esc(p.url) + '" alt="Another photo"></a>'; }).join('') +
      '<label class="addphoto"><input type="file" accept="image/*" multiple data-rextra hidden><span>+ More photos</span></label></div>' +
      '<form class="form" data-rform novalidate><label>Anything else we should know?<textarea name="notes" rows="3" placeholder="Parking, a narrow side yard, a dog, the best time to reach you">' + AZ.esc(a.customer_notes || '') + '</textarea></label>' +
      '<div class="formactions"><button class="btn btn-gold" type="submit">Send to AquaZen</button><p class="formmsg" role="status" aria-live="polite">' + (a.sent_at ? 'Sent ' + AZ.esc(AZ.dayLabel(String(a.sent_at).slice(0, 10))) + '. Thank you! Add more any time and send again.' : '') + '</p></div></form>';
  }
  function loadReady(box) {
    var id = box.dataset.ready;
    AZ.api('portal-ready', { sale_id: id }).then(function (r) { box._a = r.access; box.innerHTML = readyHtml({ id: id }, r.access); }).catch(function () { box.innerHTML = ''; });
  }
  function readyCall(box, body) {
    return AZ.api('portal-ready', Object.assign({ sale_id: box.dataset.ready }, body)).then(function (r) {
      var notes = box.querySelector('[data-rform] textarea'), keep = notes ? notes.value : null;
      box._a = r.access; box.innerHTML = readyHtml({}, r.access);
      if (keep !== null && !body.send) box.querySelector('[data-rform] textarea').value = keep;
      return r;
    });
  }
  document.addEventListener('change', function (e) {
    var box = e.target.closest && e.target.closest('[data-ready]'); if (!box) return;
    if (e.target.matches('[data-tick]')) { var t = {}; t[e.target.dataset.tick] = e.target.checked; AZ.api('portal-ready', { sale_id: box.dataset.ready, ticks: t }).catch(function (err) { AZ.toast(err.message); }); return; }
    var shot = e.target.matches('[data-rshot]'), more = e.target.matches('[data-rextra]'); if (!shot && !more) return;
    var files = Array.prototype.slice.call(e.target.files || []).slice(0, 8); e.target.value = ''; if (!files.length) return;
    var slot = shot ? e.target.closest('[data-rslot]') : null, msg = slot ? slot.querySelector('[data-rmsg]') : box.querySelector('[data-rform] .formmsg');
    msg.textContent = 'Uploading...'; if (slot) slot.classList.add('busy');
    Promise.all(files.map(shrink)).then(function (photos) { return readyCall(box, { photos: photos, slot: slot ? slot.dataset.rslot : 'extra' }); })
      .then(function () { AZ.toast('Photo saved'); })
      .catch(function (err) { msg.textContent = err.message; if (slot) slot.classList.remove('busy'); });
  });
  document.addEventListener('submit', function (e) {
    var f = e.target; if (!f.matches || !f.matches('[data-rform]')) return;
    e.preventDefault();
    var box = f.closest('[data-ready]'), btn = f.querySelector('button'), m = f.querySelector('.formmsg');
    btn.disabled = true; m.textContent = 'Sending...';
    readyCall(box, { notes: f.notes.value, send: true }).then(function () { AZ.toast('Sent. Thank you!'); })
      .catch(function (err) { m.textContent = err.message; btn.disabled = false; });
  });
  function render(me, sales) {
    var first = (me.profile.full_name || '').split(' ')[0];
    $('#portalHello').textContent = first ? 'Welcome, ' + first : 'Welcome';
    if (!sales.length) {
      $('#portalBody').innerHTML = '<div class="card"><h2>Nothing here yet</h2><p>Once your agreement is signed, your tub will show up here. Questions? Call or text Shaun at 236-304-4424.</p></div>';
      return;
    }
    $('#portalBody').innerHTML = sales.map(function (s) {
      var kind = s.product_type || 'hot_tub', isSauna = kind === 'sauna', noun = AZ.noun(s);
      var tub = kind === 'hot_tub' ? AZ.tubFor(s.tub_model) : null, pic = AZ.productFor(kind, isSauna ? s.sauna_model : s.tub_model), idx = ORDER.indexOf(s.status);
      var steps = STEPS.map(function (st, i) {
        var state = idx >= i ? 'done' : (idx + 1 === i ? 'next' : '');
        var label = st[0] === 'deposit_paid' && s.payment_type === 'full' ? 'Payment received' : st[1];
        return '<li class="' + state + '"><b>' + label + '</b><span>' + (idx >= i || idx + 1 === i ? st[2] : '') + '</span></li>';
      }).join('');
      return '<article class="card mytub">' +
        '<div class="mytub-top">' +
          (pic ? '<img src="/assets/img/' + (pic.top || pic.img) + '.webp" alt="Your ' + AZ.esc(pic.n) + ' ' + noun + '" width="560" height="560">' : '') +
          '<div><p class="eyebrow teal">Your ' + AZ.esc(kind === 'hot_tub' && s.tub_line ? s.tub_line + ' line ' : '') + noun + '</p>' +
          '<h2>' + AZ.esc(isSauna ? 'The ' + (s.sauna_model || 'sauna') : (s.tub_model ? 'The ' + s.tub_model : 'Your purchase')) + '</h2>' +
          (!isSauna && s.sauna_model ? '<p class="muted">Plus the ' + AZ.esc(s.sauna_model) + ' sauna</p>' : '') +
          (tub ? '<p class="muted">Seats ' + AZ.esc(tub.seats) + ' · ' + tub.jets + ' jets · ' + AZ.esc(tub.power) + '</p>' : '') +
          '<dl class="kv">' + (isSauna ? dl('Make', s.sauna_make) + dl('Electrical', s.sauna_electrical) : dl('Shell colour', s.shell_colour) + dl('Siding', s.siding) + dl('Water care', s.water_care) + dl('Cover', s.spa_cover) + dl('Steps', s.steps) + dl('Lifter', s.lifter)) + dl('Serial number', s.serial_number) + dl('Agreement', '#' + s.number) + '</dl>' +
          '<div class="formactions"><button class="btn btn-gold" type="button" data-pdf="' + s.id + '">Download my agreement</button></div></div>' +
        '</div>' +
        '<h3>Where things stand</h3><ol class="steps-v">' + steps + '</ol>' +
        (s.delivery_window || s.delivery_date ? '<h3>Delivery</h3><dl class="kv">' + dl('You asked for', AZ.windowLabel(s.delivery_window)) + dl('Booked for', AZ.dayLabel(s.delivery_date)) + '</dl>' : '') +
        (Number(s.balance) > 0 && !s.balance_paid_at && s.pay_token && s.balance_method === 'before_delivery' && s.status !== 'signed' ? '<h3>Your balance</h3><p class="muted">Your remaining balance of ' + AZ.money(s.balance) + ' is due two weeks before delivery, so delivery day is simple, with nothing to sort out at the door.</p><div class="formactions"><a class="btn btn-gold" href="/pay/?t=' + AZ.esc(s.pay_token) + '">Pay my balance</a></div>' : '') +
        (s.status === 'signed' && s.pay_token && !s.deposit_paid_at ? '<h3>Your ' + (s.payment_type === 'full' ? 'payment' : 'deposit') + '</h3><p class="muted">Paying it confirms your order with AquaSolus so your ' + noun + ' can be built and shipped to us.</p><div class="formactions"><a class="btn btn-gold" href="/pay/?t=' + AZ.esc(s.pay_token) + '">Pay now</a></div>' : '') +
        (s.status !== 'delivered' && !isSauna ? '<div class="ready" data-ready="' + s.id + '"></div>' : '') +
        '<div data-details="' + s.id + '"></div>' +
        '<h3>Need service?</h3><p class="muted">Something not quite right? Tell us here and it comes straight to Shaun. The sooner we hear about something, the smaller it usually is.</p>' +
        '<form class="form svcform" data-svcform="' + s.id + '" novalidate><div class="grid2">' +
          '<label>What\u2019s it about?<select name="topic"><option value="water">Water care</option><option value="heating">Heating or temperature</option><option value="jets">Jets or pumps</option><option value="leak">A leak</option><option value="controls">Controls or an error code</option><option value="cover">Cover or lifter</option><option value="other" selected>Something else</option></select></label>' +
          '<label>Photos <span class="opt">(optional, up to 4)</span><input type="file" name="photos" accept="image/*" multiple></label>' +
          '<label class="span2">Tell us what\u2019s going on<textarea name="message" rows="4" placeholder="What are you noticing, and when did it start? If there\u2019s a code on the control panel, include it."></textarea></label></div>' +
          '<div class="formactions"><button class="btn btn-gold" type="submit">Send to Shaun</button><p class="formmsg" role="status" aria-live="polite"></p></div></form>' +
        '<h3>Questions?</h3><p>Call or text Shaun directly at <b>236-304-4424</b>, or email <b>shaun@aquazen.ca</b>. He answers his own phone.</p>' +
      '</article>';
    }).join('') + GUIDE + FAQ;
    sales.forEach(loadDetails);
    document.querySelectorAll('[data-ready]').forEach(loadReady);
    document.querySelectorAll('[data-svcform]').forEach(function (f) { f.addEventListener('submit', sendService); });
    document.querySelectorAll('[data-pdf]').forEach(function (b) {
      b.addEventListener('click', function () {
        AZ.api('agreement-pdf', { sale_id: b.dataset.pdf }).then(function (r) { location.href = r.url; }).catch(function (e) { AZ.toast(e.message); });
      });
    });
  }

  // ---------- Shoppers (Dec 14, 2026, Shaun: a profile like Amazon, from the first save): their two, their cart,
  // their coupon, the free delivery assessment and everything to learn, until the day they buy. ----------
  function cap(k) { return String(k || '').charAt(0).toUpperCase() + String(k || '').slice(1); }
  function shopperHtml(g) {
    var sv = g.saved || {}, picks = (sv.picks || []).slice(0, 2), cart = g.cart;
    var h = '<article class="card shop"><p class="eyebrow teal">Your AquaZen profile</p><h2>Your hot tub, at today’s price, ready to order</h2>' +
      '<p class="muted">Your $500 off and today’s package are locked in here with your two and your cart. Build it, then order online or with Shaun.</p>';
    if (cart && cart.slug) {
      var cp = AZ.productFor('hot_tub', cart.model);
      h += '<h3>Your cart</h3><div class="shop-cart">' + (cp ? '<img src="/assets/img/' + (cp.top || cp.img) + '.webp" alt="The ' + AZ.esc(cart.model) + '" width="160" height="160">' : '') +
        '<div><b>The ' + AZ.esc(cart.model) + '</b>' + (cart.colour ? '<span class="muted"> in ' + AZ.esc(cart.colour) + '</span>' : '') +
        (cart.price ? '<p>' + (cart.msrp ? '<s class="muted">' + AZ.money(cart.msrp) + '</s> ' : '') + '<b>' + AZ.money(cart.price - (cart.coupon ? 500 : 0)) + '</b> <span class="muted small">before taxes' + (cart.coupon ? ', with your $500 coupon' : '') + '</span></p>' : '') +
        '<p class="muted small">Every available upgrade, steps, a cover lifter and delivery are in your package for the season of giving back.</p>' +
        '<div class="formactions"><a class="btn btn-gold" href="/your-hot-tub/?m=' + encodeURIComponent([cart.slug].concat(picks.filter(function (k) { return k !== cart.slug; })).slice(0, 2).join(',')) + '&build=1">Go to my cart</a></div></div></div>';
    }
    if (picks.length) {
      h += '<h3>Your ' + (picks.length > 1 ? 'two' : 'hot tub') + '</h3><div class="shop-two">' + picks.map(function (k, i) {
        var pr = AZ.productFor('hot_tub', cap(k));
        return '<a class="shop-tub" href="/your-hot-tub/?m=' + encodeURIComponent(k) + '&build=1">' + (pr ? '<img src="/assets/img/' + (pr.top || pr.img) + '.webp" alt="The ' + AZ.esc(cap(k)) + '">' : '') +
          '<span class="muted small">' + (i === 0 ? 'Our pick for you' : 'If you want more') + '</span><b>The ' + AZ.esc(cap(k)) + '</b><span class="link">Customize it</span></a>';
      }).join('') + '</div><p><a class="link" href="/your-hot-tub/">Compare your two side by side</a></p>';
    } else {
      h += '<h3>Find your two</h3><p class="muted">Answer five quick questions and we’ll save the two hot tubs that fit you best right here.</p><div class="formactions"><a class="btn btn-gold" href="/find-your-zen/">Find my hot tub</a></div>';
    }
    if (g.coupon) h += '<h3>Your $500 coupon</h3><p>Code <b>' + AZ.esc(g.coupon) + '</b>: $500 off any Series Two or Series Three hot tub, on top of the season of giving back. It never expires, and it’s applied when you build yours.</p>';
    if (g.assess) h += '<h3>Your free delivery assessment</h3><p class="muted">Send us a few photos of where it’s going and the way in, which means we can tell you which hot tub fits and exactly how we’ll get it there. No surprises on delivery day.</p><div class="formactions"><a class="btn btn-ghost" href="/assess/?t=' + encodeURIComponent(g.assess) + '">Send my photos</a></div>';
    h += '<h3>Learn as you go</h3><ul class="shop-learn">' +
      '<li><a href="/how-we-deliver-zen/">The 5-minute presentation</a><span class="muted"> What makes a great hot tub, and how ours give back to your Zen.</span></li>' +
      '<li><a href="/questions/">Hot tub questions, answered</a><span class="muted"> Buying, installing in BC and owning, in plain words.</span></li>' +
      '<li><a href="/assets/docs/aquazen-aquasolus-book.pdf" target="_blank" rel="noopener">The AquaSolus book</a><span class="muted"> Every model, side by side.</span></li></ul>' +
      '<h3>Guided the whole way</h3><p class="muted">Shaun and Tovi will help you choose the one that fits exactly how you live, and they’ll look after you long after it’s in your backyard. Questions? Call or text Shaun at <b>236-304-4424</b>, or email <b>shaun@aquazen.ca</b>.</p></article>';
    return h;
  }

  AZ.requireRole(['customer', 'admin', 'staff']).then(function (me) {
    $('#signOut').addEventListener('click', AZ.signOut);
    AZ.sb.from('customers').select('id').eq('user_id', me.user.id).then(function (c) {
      var ids = (c.data || []).map(function (x) { return x.id; });
      var shop = me.profile.role === 'customer' ? AZ.api('shopper', { action: 'get' }).catch(function () { return null; }) : Promise.resolve(null);
      var sales = ids.length ? AZ.sb.from('sales').select('*').in('customer_id', ids).neq('status', 'cancelled').neq('status', 'draft').order('created_at', { ascending: false }).then(function (r) { return r.data || []; }) : Promise.resolve([]);
      Promise.all([shop, sales]).then(function (x) {
        var g = x[0], list = x[1];
        if (list.length || !g) return render(me, list);
        // A shopper: no purchase yet, so their profile is their saved research and cart.
        var first = (g.first || (me.profile.full_name || '').split(' ')[0] || '');
        $('#portalHello').textContent = first ? 'Welcome, ' + first : 'Welcome';
        $('#portalBody').innerHTML = shopperHtml(g);
      });
    });
  });
})();
