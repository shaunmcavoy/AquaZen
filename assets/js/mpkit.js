/* Marketplace kit (staff portal, Marketing > Marketplace kit).
   Every hot tub ready to post on Facebook Marketplace and in buy and sell groups: title, price,
   description with our story and a tagged link to the presentation, and the photos as JPGs.
   Facebook doesn't let apps post Marketplace listings or group posts, so a person posts them from
   their phone: copy, paste, save photos, done. Links carry ?from=fbmp-<model> (Marketplace) and
   ?from=fbgrp (groups) so every lead shows where it came from. */
(function () {
  'use strict';
  var box, prices = {}, loaded = false;
  var SITE = 'https://aquazen.ca/how-we-deliver-zen/';
  var DONE_KEY = 'azMpPosted';
  // Target market (Dec 2026): Delta, Richmond, Vancouver, New West, Burnaby, Coquitlam, North Van and West Van. Facebook lets a listing go to up to 20 groups; these are ours.
  var GROUPS = ['Vancouver Marketplace', 'Vancouver Buy and Sell', 'Buy/Sell Richmond Vancouver British Columbia', 'The Lower Mainland Buy and Sell Anything', 'Metro Vancouver Buy & Sell',
    'Vancouver Marketplace - Buy & Sell (British Columbia)', 'Vancouver Marketplace (Canada flag)', 'Vancouver Burnaby Tricities Buy & Sell', 'Vancouver, Richmond, Burnaby, Delta Buy & Sell Group!',
    'New Westminster Buy And Sell MarketPlace', 'Burnaby Marketplace', 'Burnaby Swap/Buy/Sell', 'Buy & Sell East Vancouver & South Burnaby', 'Burquitlam Marketplace', 'Buy and Sell Coquitlam',
    'Richmond buy & sell group', 'North Delta Community Buy & Sell', 'Delta, New Westminster, Surrey and Areas Buy & Sell', 'For Sale Vancouver Surrey and in between', 'Langley/Surrey/Lower Mainland Sale/Swap/Trade/Buy'];
  // Story photos for group posts: real AquaSolus brand shoot photos (not our customers), plus AQ10 and the factory.
  var STORY_PHOTOS = ['couple-sunset', 'soak', 'cover-lift', 'jets-water', 'handmade', 'aq10'].map(function (n) { return '/assets/img/lifestyle/' + n + '.jpg'; });

  function $(s, r) { return (r || document).querySelector(s); }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function money(n) { return '$' + Math.round(n).toLocaleString('en-CA'); }
  function posted() { try { return JSON.parse(localStorage.getItem(DONE_KEY) || '{}'); } catch (e) { return {}; } }
  function setPosted(k, on) { try { var p = posted(); if (on) p[k] = new Date().toISOString().slice(0, 10); else delete p[k]; localStorage.setItem(DONE_KEY, JSON.stringify(p)); } catch (e) {} }

  var SERIES_LINE = {
    'series-one': 'Series One plugs into a standard 120V outlet (or a 40 amp line if you have one), so it\'s the simplest way to start.',
    'series-two': 'Series Two runs two pumps on a dedicated 60 amp line, so the heater and jets run at full power together. We use 56-frame pumps, not 48-frame, with bigger plumbing, so the massage moves a lot of warm water instead of an itchy spray.',
    'series-three': 'Series Three is our most advanced: programmable massage, real-time water monitoring and the full EcoPure water system, with 56-frame pumps, not 48-frame.'
  };
  var STORY = 'Why I started AquaZen: the reason people want a hot tub is they actually want a place of peace. Twenty minutes a night where nobody\'s on their phone, where you can breathe and actually talk to your family. Too many stores cut corners and skip the best options, then make it up on chemicals and service calls. We sell the best options from day one.';
  var OFFER = 'Founding Owner Offer: AquaZen is a new Burnaby hot tub store, so our first owners get every available upgrade for their model, plus steps, a cover lifter and delivery included.';
  var HOW = 'How it works: I come to your backyard first to check where it goes, how we get it there and your power. Your tub ships from AquaSolus, and our own crew delivers about three weeks after you order, anywhere from Whistler to Hope.';
  var SIGN = 'Call or text 236-304-4424\nShaun, AquaZen';

  function seatsText(m) {
    var bits = [];
    if (m.loungers) bits.push(m.loungers + (m.loungers > 1 ? ' loungers' : ' lounger'));
    if (m.seats) bits.push(m.seats + (m.seats > 1 ? ' seats' : ' seat'));
    return bits.join(', ');
  }
  function priceOf(m) { return prices['hot_tub:' + m.k] || null; }
  function title(m) { return 'New AquaSolus ' + m.n + ' hot tub, ' + m.people + ' people, ' + m.jets + ' jets'; }
  // Why, then How, then What. People don't buy what you do, they buy why you do it.
  var HOW_SERIES = {
    'series-one': 'Plug and play on a standard 120V outlet (or a 40 amp line), so getting started is simple.',
    'series-two': '56-frame pumps, not 48, with bigger plumbing, so the massage is a big volume of warm water, not an itchy spray. Two pumps on a 60 amp line, so the heater and jets run at full power together, even in January.',
    'series-three': '56-frame pumps, not 48, with bigger plumbing, plus programmable massage, real-time water monitoring and the full EcoPure water system, so it looks after itself and after you.'
  };
  function desc(m) {
    var p = priceOf(m);
    return [
      'Your phone can have the night off.',
      'We believe everyone deserves a place of peace at home. Twenty minutes in warm water at the end of the day, nowhere else to be, and the people you love right beside you. We call it Zen Time, and it\'s why I started AquaZen.',
      'How we make sure you get it:\n• We sell the best options from day one. Too many stores cut corners, then make it up on chemicals and service calls.\n• ' + HOW_SERIES[m.s] + '\n• Clean, easy water: all of it moves through the filter and ozone in under 10 minutes.\n• AQ10 insulation keeps the heat in the water, so it\'s easy on your hydro bill.\n• I come to your backyard first to check where it goes, how we get it there and your power. Then our own crew delivers.',
      'What you get: the AquaSolus ' + m.n + ' (' + m.sn + '). ' + m.tag + '\n' + m.people + ' people · ' + seatsText(m) + ' · ' + m.jets + ' jets · ' + m.size + ' · ' + m.power + '\nIn stock in Sterling Silver or Odyssey, with a Luna Grey cabinet.',
      OFFER.replace('their model', 'the ' + m.n),
      p ? money(p.zen_price) + (p.msrp > p.zen_price ? ' (AquaSolus MSRP ' + money(p.msrp) + ')' : '') + ', plus GST and PST. Delivered about three weeks after you order, anywhere from Whistler to Hope.' : '',
      'See the whole story in ten minutes. Our presentation shows what to look for in any hot tub and ends with the two that fit you best:\n' + SITE + '?from=fbmp-' + m.k,
      SIGN
    ].filter(Boolean).join('\n\n');
  }
  function fromPrice(series) {
    var low = null;
    (window.AZ_MP || []).forEach(function (m) { var p = priceOf(m); if (m.s === series && p && (low == null || p.zen_price < low)) low = p.zen_price; });
    return low ? ', from ' + money(low) : '';
  }
  function groupPost() {
    return [
      'Hi neighbours! I\'m Shaun, and I just opened AquaZen, a new hot tub store in Burnaby. (Admins, please remove this if business posts aren\'t allowed here.)',
      'Your phone can have the night off. The reason people want a hot tub is they actually want a place of peace at home: twenty minutes a night where nobody\'s on their phone, where you can breathe and actually talk to your family.',
      'How we make sure you get it: too many stores cut corners and skip the best options, then make it up on chemicals and service calls. After over twenty years in the hot tub industry, I sell AquaSolus hot tubs with the best options from day one: 56-frame pumps and bigger plumbing so the massage moves real water instead of an itchy spray, clean water that\'s easy to look after, and AQ10 insulation that keeps the heat in. And I come to your backyard first to check where it goes, how we get it there and your power.',
      'What you get: ' + (window.AZ_MP || []).length + ' models in stock now. Series Two' + fromPrice('series-two').replace(', from', ' from') + ' and Series Three' + fromPrice('series-three').replace(', from', ' from') + ', plus tax. ' + OFFER,
      'Curious? Take ten minutes with our presentation. It shows what to look for in any hot tub and ends with the two that fit you best: ' + SITE + '?from=fbgrp',
      'Or call or text me at 236-304-4424. Thanks, Shaun.'
    ].join('\n\n');
  }
  function groupModelPost(m) {
    var p = priceOf(m);
    return [
      'New in Burnaby: the AquaSolus ' + m.n + '. ' + m.tag,
      m.people + ' people, ' + m.jets + ' jets, ' + m.size + '.' + (p ? ' ' + money(p.zen_price) + ' plus tax, with every available upgrade, steps, a cover lifter and delivery included (our Founding Owner Offer).' : ''),
      'I\'m Shaun, and I just opened AquaZen. Before you decide on any hot tub, take ten minutes with our presentation. It shows what to look for and ends with the two that fit you best:\n' + SITE + '?from=fbgrp-' + m.k,
      'Call or text 236-304-4424. (Admins, please remove if business posts aren\'t allowed.)'
    ].join('\n\n');
  }

  function copy(text, btn) {
    var done = function () { if (btn) { var t = btn.textContent; btn.textContent = 'Copied'; setTimeout(function () { btn.textContent = t; }, 1400); } };
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text).then(done, function () { fallback(text); done(); });
    else { fallback(text); done(); }
  }
  function fallback(text) { var t = document.createElement('textarea'); t.value = text; t.style.position = 'fixed'; t.style.opacity = '0'; document.body.appendChild(t); t.select(); try { document.execCommand('copy'); } catch (e) {} t.remove(); }

  // Saves all of a model's photos in one go: the share sheet on phones ("Save images"), downloads elsewhere.
  function savePhotos(m, btn) {
    btn.disabled = true; var label = btn.textContent; btn.textContent = 'Getting photos...';
    Promise.all(m.photos.map(function (u, i) {
      return fetch(u).then(function (r) { return r.blob(); }).then(function (b) { return new File([b], 'aquasolus-' + m.k + '-' + (i + 1) + '.jpg', { type: 'image/jpeg' }); });
    })).then(function (files) {
      if (navigator.canShare && navigator.canShare({ files: files })) return navigator.share({ files: files, title: 'AquaSolus ' + m.n }).catch(function () {});
      files.forEach(function (f) { var a = document.createElement('a'); a.href = URL.createObjectURL(f); a.download = f.name; document.body.appendChild(a); a.click(); a.remove(); });
    }).catch(function () { if (window.AZ) AZ.toast('Couldn\'t get the photos. Try again.'); })
      .then(function () { btn.disabled = false; btn.textContent = label; });
  }

  function render() {
    var kit = window.AZ_MP || [], done = posted(), n = Object.keys(done).length;
    var h = '<div class="card mphow"><h2>Post every model on Marketplace</h2>' +
      '<p class="muted">Facebook doesn\'t let apps post Marketplace listings or group posts, so these go up from your phone. Each one takes about two minutes.</p>' +
      '<ol><li>Tap <b>Save photos</b> and save them to your phone.</li>' +
      '<li>Tap <b>Open Marketplace</b>, choose <b>Item for sale</b> and add the photos (the first one is the cover).</li>' +
      '<li>Copy the <b>title</b>, <b>price</b> and <b>description</b> into the listing. Condition: <b>New</b>. Location: <b>Burnaby</b>.</li>' +
      '<li>Publish, then tick <b>Posted</b> here so you know where you\'re at.</li></ol>' +
      '<p class="muted small">Post a few a day rather than all at once, so Facebook doesn\'t treat it as spam. Every link is tagged, so leads show which model and post they came from.</p>' +
      '<p class="muted small">Only the models in stock at the AquaSolus warehouse are here: every Series Two and Series Three model, in Sterling Silver or Odyssey.</p><p class="mpcount">' + n + ' of ' + kit.length + ' posted</p></div>';

    h += '<div class="card"><h2>Buy and sell groups</h2>' +
      '<p class="muted">Our target area is Delta, Richmond, Vancouver, New West, Burnaby, Coquitlam, North Van and West Van. On the last step of a Marketplace listing, tick up to 20 of these groups (no Abbotsford, Chilliwack or Fraser Valley groups). Rotate which groups get which model so nobody sees all nine at once. Check each group\'s rules: some don\'t allow businesses.</p>' +
      '<details><summary>Our 20 groups</summary><ol class="mpgroups">' + GROUPS.map(function (g) { return '<li>' + esc(g) + '</li>'; }).join('') + '</ol></details>' +
      '<pre class="mppost">' + esc(groupPost()) + '</pre>' +
      '<div class="formactions"><button class="btn btn-gold" type="button" data-copy="group">Copy group post</button><button class="btn btn-line" type="button" data-copy="story">Save story photos (' + STORY_PHOTOS.length + ')</button></div>' +
      '<p class="muted small">Story photos are from AquaSolus\'s own photo shoots, so never call them our customers or a local backyard.</p></div>';

    h += '<div class="mpgrid">' + kit.map(function (m) {
      var p = priceOf(m), on = !!done[m.k];
      return '<article class="card mpcard' + (on ? ' is-posted' : '') + '" data-k="' + m.k + '">' +
        '<img src="' + esc(m.photos[0]) + '" alt="" loading="lazy">' +
        '<div class="mphead"><div><h3>' + esc(m.n) + '</h3><span class="muted small">' + esc(m.sn) + ' · ' + m.people + ' people · ' + m.jets + ' jets</span></div>' +
        '<b class="mpprice">' + (p ? money(p.zen_price) : '<span class="muted small">No price</span>') + '</b></div>' +
        '<div class="mpbtns">' +
          '<button class="btn btn-line" type="button" data-act="title">Copy title</button>' +
          '<button class="btn btn-line" type="button" data-act="price"' + (p ? '' : ' disabled') + '>Copy price</button>' +
          '<button class="btn btn-gold" type="button" data-act="desc">Copy description</button>' +
          '<button class="btn btn-line" type="button" data-act="photos">Save photos (' + m.photos.length + ')</button>' +
          '<a class="btn btn-ink" href="https://www.facebook.com/marketplace/create/item" target="_blank" rel="noopener">Open Marketplace</a>' +
          '<button class="btn btn-line" type="button" data-act="group">Copy group post</button>' +
        '</div>' +
        '<details><summary>See the description</summary><pre class="mppost">' + esc(desc(m)) + '</pre></details>' +
        '<label class="mpdone"><input type="checkbox" data-act="posted"' + (on ? ' checked' : '') + '> Posted on Marketplace' + (on ? ' <span class="muted small">(' + done[m.k] + ')</span>' : '') + '</label>' +
        '</article>';
    }).join('') + '</div>';
    box.innerHTML = h;
  }

  function onClick(e) {
    var b = e.target.closest('[data-act],[data-copy]'); if (!b) return;
    if (b.dataset.copy === 'group') return copy(groupPost(), b);
    if (b.dataset.copy === 'story') return savePhotos({ k: 'story', n: 'story photos', photos: STORY_PHOTOS }, b);
    var card = b.closest('[data-k]'), m = (window.AZ_MP || []).filter(function (x) { return x.k === card.dataset.k; })[0]; if (!m) return;
    var act = b.dataset.act;
    if (act === 'title') copy(title(m), b);
    else if (act === 'price') { var p = priceOf(m); if (p) copy(String(Math.round(p.zen_price)), b); }
    else if (act === 'desc') copy(desc(m), b);
    else if (act === 'group') copy(groupModelPost(m), b);
    else if (act === 'photos') savePhotos(m, b);
  }
  function onChange(e) {
    var c = e.target; if (c.dataset.act !== 'posted') return;
    setPosted(c.closest('[data-k]').dataset.k, c.checked); render();
  }

  function open() {
    box = $('#mpBox'); if (!box) return;
    if (!loaded) {
      loaded = true;
      box.addEventListener('click', onClick);
      box.addEventListener('change', onChange);
      box.innerHTML = '<p class="muted">Loading prices...</p>';
      AZ.sb.rpc('public_prices').then(function (r) {
        (r.data || []).forEach(function (x) { prices[x.key] = { msrp: Number(x.msrp), zen_price: Number(x.zen_price) }; });
        render();
      });
    } else render();
  }
  window.AZMp = { open: open };
})();
