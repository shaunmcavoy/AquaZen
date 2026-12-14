/* Find your Zen: AquaZen's intake questionnaire.
   When they send their answers, the thank-you screen shows two hot tubs: the best fit in Series Two for
   how many people and lounger or not, and the same layout one series up (Series Three), each with why.
   Shaun also gets his own note. */
(function () {
  var ENDPOINT = 'https://zfqzajshbjfmflbttabq.supabase.co/functions/v1/lead';

  // Shaun's six questions (Dec 2026), each asked for their benefit, then the visit day and how to reach them.
  // "What are you dreaming of?" only shows on the stand-alone page, where swim spas and mini pools come in too.
  var STEPS = [
    { id: 'kind', title: 'What are you dreaming of?', sub: 'Pick the one that feels closest. You can change your mind later.',
      type: 'single', showIf: function () { return !embedded && !fromModel && !wantKind; }, options: [
        { v: 'hot_tub', l: 'A hot tub', d: 'Soak, unwind and reconnect' },
        { v: 'swim_spa', l: 'A swim spa', d: 'Swim, train and soak in one' },
        { v: 'unsure', l: "I'm not sure yet", d: "That's what we're here for" }
      ] },
    // Swim spas have their own questions (Shaun, Dec 10, 2026): how they'll use it, how strong a swimmer they are
    // (river jets or the turbine), a separate hot tub zone or not, the space, and access. Then a recommendation with why.
    { id: 'sw_use', title: 'How do you plan on using your swim spa?',
      sub: "This is the big one. It tells us whether you need a long lane, a turbine, or room for the whole family.",
      type: 'single', showIf: function (a) { return a.kind === 'swim_spa'; }, options: [
        { v: 'swim', l: 'Exclusively for swimming and exercise' },
        { v: 'pool', l: 'A year-round swimming pool', d: 'Warm water for the family, every season' },
        { v: 'pool_ex', l: 'Mostly as a pool, with some exercise' },
        { v: 'ex_rec', l: 'Mostly for exercise, with some recreation' }
      ] },
    { id: 'sw_level', title: 'On a scale of 1 to 10, how strong a swimmer are you compared to the average person?',
      sub: "Be honest, there's no wrong answer. It tells us whether river jets will be plenty for you, or whether you'd outswim them and want the 9-speed turbine.",
      type: 'single', showIf: function (a) { return a.kind === 'swim_spa'; }, options: [
        { v: '1', l: '1', d: 'Just getting started' }, { v: '2', l: '2' }, { v: '3', l: '3' }, { v: '4', l: '4' },
        { v: '5', l: '5', d: 'About average' }, { v: '6', l: '6' }, { v: '7', l: '7' }, { v: '8', l: '8' }, { v: '9', l: '9' },
        { v: '10', l: '10', d: 'I swim competitively' }
      ] },
    { id: 'sw_zone', title: 'Would you like a separate hot tub zone, at its own temperature?',
      sub: 'A Dual Zone swim spa keeps the swim lane cooler for exercise and a hot tub zone warm for soaking, side by side.',
      type: 'single', showIf: function (a) { return a.kind === 'swim_spa'; }, options: [
        { v: 'yes', l: 'Yes, swim and soak at different temperatures' },
        { v: 'no', l: 'No, one big space is perfect' },
        { v: 'unsure', l: 'Not sure yet', d: "We'll explain the difference" }
      ] },
    { id: 'sw_space', title: 'How much space do you have for a swim spa?',
      sub: "Our swim spas are 14 ft or 19 ft long and about 7.5 ft wide. Knowing your space tells us which ones fit, with room to walk around them.",
      type: 'single', showIf: function (a) { return a.kind === 'swim_spa'; }, options: [
        { v: '15', l: 'Up to about 15 ft by 9 ft', d: 'The 14 ft models fit' },
        { v: '20', l: 'About 20 ft by 9 ft or more', d: 'Any of our swim spas fit' },
        { v: 'unsure', l: 'Not sure yet', d: "We'll measure it together" }
      ] },
    { id: 'sw_access', title: 'How would we get it into your yard?',
      sub: "A swim spa arrives in one piece, so access matters. Knowing now means no surprises on delivery day.",
      type: 'single', showIf: function (a) { return a.kind === 'swim_spa'; }, options: [
        { v: 'open', l: 'Wide open', d: 'A driveway, lane or wide gate right to the spot' },
        { v: 'tight', l: 'Through a side yard or a tight gate' },
        { v: 'crane', l: 'It might need a crane', d: 'Over the house, a fence or a slope' },
        { v: 'unsure', l: 'Not sure', d: "We'll look at it together" }
      ] },
    { id: 'place', full: true, showIf: function (a) { return a.kind !== 'swim_spa'; }, title: 'Where do you picture your new hot tub going?',
      sub: 'Picture yourself stepping in after a long day. Knowing the spot lets us plan the easiest way to get it there and set it up for you.',
      type: 'single', options: [
        { v: 'deck', l: 'On a deck' },
        { v: 'patio', l: 'On a patio or concrete pad' },
        { v: 'ground', l: 'On the lawn or gravel', d: "We'll help you with a good base" },
        { v: 'covered', l: 'Under a cover or indoors' },
        { v: 'unsure', l: 'Not sure yet', d: "We'll find the best spot together" }
      ] },
    { id: 'people', title: 'On average, how many people will be in it at once?',
      sub: 'Think of a normal night, not the biggest party of the year. It helps us find you a tub where everyone has a seat they love.',
      type: 'single', showIf: function (a) { return a.kind !== 'swim_spa'; }, options: [
        { v: '1-2', l: 'Just me, or the two of us' },
        { v: '3-4', l: 'Three or four' },
        { v: '5+', l: 'Five or more' }
      ] },
    { id: 'size', title: 'What size do you think you want?',
      sub: "Go with your gut. Each seat is a different massage, so this helps us match the layout, not just the head count.",
      type: 'single', showIf: function (a) { return embedded || toTubs(a); }, options: [
        { v: 'small', l: 'Small', d: 'Cozy, about 3 seats' },
        { v: 'medium', l: 'Medium', d: 'About 5 to 6 seats' },
        { v: 'large', l: 'Large', d: '7 seats, room for everyone' },
        { v: 'unsure', l: 'Not sure yet', d: "We'll help you decide" }
      ] },
    { id: 'seat', title: 'Do you prefer a lounger, or no lounger?',
      sub: 'A lounger lets you stretch right out, with jets from your shoulders to your feet. Without one, all upright seats means more room for everyone to get comfortable.',
      type: 'single', showIf: function (a) { return a.kind !== 'swim_spa' && a.kind !== 'mini_pool'; }, options: [
        { v: 'lounger', l: 'A lounger, please' },
        { v: 'seats', l: 'No lounger, all seats' },
        { v: 'unsure', l: 'Help me decide' }
      ] },
    { id: 'spot', title: 'Do you have a spot picked out for your hot tub?',
      sub: "Either way is fine. It tells us how much help you'd like finding the right spot, and how we'll get it there.",
      type: 'single', showIf: function (a) { return embedded || toTubs(a); }, options: [
        { v: 'yes', l: 'Yes, I know exactly where it goes' },
        { v: 'ideas', l: 'I have a couple of ideas' },
        { v: 'no', l: 'Not yet', d: "We'll find the best spot together" }
      ] },
    { id: 'first', full: true, title: 'Will this be your first hot tub?',
      sub: 'Either way is great. It tells us how much to walk you through, so owning it feels easy from day one.',
      type: 'single', showIf: function (a) { return a.kind !== 'swim_spa'; }, options: [
        { v: 'yes', l: 'Yes, my first one' },
        { v: 'no', l: "No, I've owned one before", d: "We'll make sure this one is better" }
      ] },
    { id: 'longing', title: 'How long have you wanted a hot tub?',
      sub: 'It helps us understand what matters to you, and how soon you would like to be enjoying it.',
      type: 'single', options: [
        { v: 'new', l: 'I just started thinking about it' },
        { v: 'months', l: 'A few months' },
        { v: 'year', l: 'About a year' },
        { v: 'years', l: "Years. It's time." }
      ] },
    { id: 'power', full: true, title: 'Do you have electrical set up where it will go?',
      sub: 'No problem if not. Our electrician can set it up for you, and knowing now saves you a step later.',
      type: 'single', options: [
        { v: 'existing', l: "Yes, there's a hot tub line" },
        { v: 'outlet', l: 'Just a regular outlet' },
        { v: 'none', l: 'Not yet' },
        { v: 'unsure', l: "I'm not sure" }
      ] },
    // Stand-alone page only (Dec 6, 2026): on the presentation every person who stopped did it on this screen,
    // so there Shaun asks how they'd like to meet when he calls.
    { id: 'meet', full: true, title: 'How would you like to talk it through?',
      sub: "Whichever you choose, it's free, and there's no pressure.",
      type: 'single', showIf: function (a) { return !toTubs(a); }, options: [
        { v: 'home', l: 'An in-home consultation', d: "I come to you. We find the best hot tub for you, plan how we'll get it there, and make sure you're ready for delivery day, so there are no surprises." },
        { v: 'phone', l: 'A phone call first', d: "We'll talk it through, and you can book an in-home consultation whenever you're ready." },
        { v: 'email', l: 'Email me first', d: "I'll email you and answer your questions, which means you can take your time." }
      ] },
    { id: 'visit', title: 'Which day suits you for your in-home consultation?',
      sub: "It takes about 30 minutes. Together we'll find the hot tub that fits you best, plan how we'll get it there, and go over what you need ready for delivery day. Pick a day and I'll call to confirm a time.",
      type: 'single', full: true, showIf: function (a) { return !toTubs(a) && a.meet === 'home'; }, options: visitDays() },
    // On the presentation there's no contact screen (Dec 6, 2026, Shaun): the five answers go straight to their two
    // hot tubs on /your-hot-tub/, where they build one, and Noah registers the $500 coupon in the builder.
    // Find your Zen page too (Dec 6, 2026, Shaun): hot tub shoppers answer every question, then go to their two hot
    // tubs; the $500 coupon comes when Noah registers them in the builder. Swim spas and mini pools still send this form.
    { id: 'contact', full: true, title: 'Last step. Where can we reach you?',
      sub: "I'll look at your answers myself and call you. No pressure, and no one else sees your details.",
      type: 'contact', showIf: function (a) { return !toTubs(a); } }
  ];
  // Hot tubs go to Your hot tub; swim spas and mini pools send the contact form.
  function toTubs(a) { return a.kind !== 'swim_spa' && a.kind !== 'mini_pool'; }
  // The next seven days for the in-home consultation, plus "call me first".
  function visitDays() {
    var out = [], d = new Date();
    for (var i = 1; i <= 7; i++) {
      var x = new Date(d.getFullYear(), d.getMonth(), d.getDate() + i);
      var v = x.getFullYear() + '-' + ('0' + (x.getMonth() + 1)).slice(-2) + '-' + ('0' + x.getDate()).slice(-2);
      out.push({ v: v, l: x.toLocaleDateString('en-CA', { weekday: 'long', month: 'short', day: 'numeric' }) });
    }
    out.push({ v: 'call', l: 'Call me first to set a time' });
    return out;
  }

  var answers = {};
  // Built into the end of How we deliver Zen?
  var embedded = !!document.querySelector('main.hz #fzForm, main.zl #fzForm');
  // The ad landing page (/zen/, Dec 6, 2026): the same five questions as the presentation, straight away.
  var landing = !!document.querySelector('main.zl #fzForm');
  var cameFrom = (function () { try { return (new URLSearchParams(location.search).get('from') || '').replace(/[^a-z]/g, '').slice(0, 20); } catch (e) { return ''; } })();
  // Came from a model page? Remember which tub caught their eye.
  var fromModel = (function () { try { return (new URLSearchParams(location.search).get('model') || '').replace(/[^a-z-]/g, '').slice(0, 30); } catch (e) { return ''; } })();
  // ?want=mini_pool or ?want=swim_spa (the Mini pools page, Dec 10, 2026): skip "What are you dreaming of?".
  var wantKind = (function () { try { var w = new URLSearchParams(location.search).get('want'); return w === 'swim_spa' ? w : ''; } catch (e) { return ''; } })();
  // A swim spa model page (?model=flow) is a swim spa shopper too.
  if (!wantKind && /^(solara|drift|fusion|fusion-professional|flow|flow-professional)$/.test(fromModel)) wantKind = 'swim_spa';
  if (wantKind) answers.kind = wantKind;
  var others = {};
  var contact = { first: '', last: '', email: '', phone: '', city: '', time: '', emailOk: false, news: false, website: '' };
  var idx = 0;
  var sending = false;

  var stage = document.getElementById('fzStage');
  var bar = document.getElementById('fzBar');
  var back = document.getElementById('fzBack');
  var next = document.getElementById('fzNext');
  var err = document.getElementById('fzErr');
  var form = document.getElementById('fzForm');

  // At the end of the presentation people have already given us 8 minutes, so Find your Zen there is short
  // (Shaun, Dec 5, 2026: "9 is too long, 3 is too short"): how many people, what size, lounger or not, a spot picked out,
  // how long they've wanted one, then where to send their two matches (a phone number OR an email).
  // The other questions (full: true) are for the stand-alone page; Shaun covers them on the call.
  // The Find your Zen page asks hot tub shoppers the same five questions as the presentation (Shaun, Dec 6, 2026);
  // the longer set (full: true) is only for swim spas and mini pools, which still send the contact form.
  function visible() { return STEPS.filter(function (s) { return (!s.full || (!embedded && !toTubs(answers))) && (!s.showIf || s.showIf(answers)); }); }
  function esc(s) { return String(s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }

  // On the presentation: tell Shaun's numbers how far into Find your Zen they got
  // (the screen number they reached: 1 = tapped Find mine and saw question 1, 2 = question 2, ...).
  var fzBest = 0, pageTrack = false;
  window.AZfzStep = function (n, force) {
    if ((!embedded && !pageTrack) || (n <= fzBest && !force)) return;
    fzBest = Math.max(fzBest, n);
    try {
      var vid = localStorage.getItem('azVid');
      if (!vid) return;
      fetch('https://zfqzajshbjfmflbttabq.supabase.co/rest/v1/rpc/track_fz', { method: 'POST', keepalive: true,
        headers: { apikey: 'sb_publishable_Eao54p2Rys-aF9nmwptL1Q_w8vkQsLz', 'Content-Type': 'application/json' },
        body: JSON.stringify({ p_vid: vid, p_step: n, p_answers: picked() }) }).catch(function () {});
    } catch (e) {}
  };
  // Only their choices (never contact details), so Shaun can see what people answer even if they don't send.
  function picked() {
    var o = {};
    Object.keys(answers).forEach(function (k) { if (typeof answers[k] === 'string') o[k] = answers[k]; });
    return o;
  }
  // The AquaZen $500 coupon (Shaun, Dec 6, 2026): promised at Find mine, waiting at the end of the progress bar,
  // shown with the code hidden on the contact screen, then revealed with their own code after they send.
  function couponCard(code, locked) {
    return '<div class="fz-coupon' + (locked ? ' locked' : '') + '"><div class="fzc-stripes"><i></i><i></i><i></i><i></i><i></i><i></i></div>' +
      '<div class="fzc-main"><span class="fzc-eye">AquaZen coupon</span><strong>$500 off</strong>' +
      '<span class="fzc-what">your Series Two or Series Three hot tub.</span>' +
      '<span class="fzc-thanks">Thank you for giving us 5 minutes. This is on top of the season of giving back.</span>' +
      '<span class="fzc-terms">Toward the purchase of any new AquaSolus Series Two or Series Three hot tub from AquaZen. One per household. Quote your code or show this coupon when you buy.</span></div>' +
      '<div class="fzc-stub"><span class="fzc-eye">Your code</span><b>' + esc(code) + '</b></div></div>';
  }
  function miniCoupon(left, done) {
    var say = left <= 1 ? 'Last question. Then it\u2019s activated and registered to you.' : left + ' quick questions, then it\u2019s activated and registered to you.';
    return '<div class="fz-mini"><div class="fzm-stripes"><i></i><i></i><i></i><i></i><i></i><i></i></div>' +
      '<div class="fzm-main"><span class="fzm-eye">Your AquaZen coupon</span><strong>$500 off</strong><span class="fzm-say">' + say + '</span>' +
      '<span class="fzm-track"><span style="width:' + Math.round(done * 100) + '%"></span></span></div>' +
      '<div class="fzm-stub">ZEN-\u2022\u2022\u2022-500</div></div>';
  }
  var fzOpened = false;

  function render(focus) {
    var steps = visible();
    if (idx >= steps.length) idx = steps.length - 1;
    var s = steps[idx];
    if (focus) fzOpened = true;
    if (fzOpened) window.AZfzStep(idx + 1);
    err.textContent = '';
    bar.style.width = Math.round((idx / steps.length) * 100) + '%';
    back.hidden = idx === 0;
    next.textContent = s.type === 'contact' ? (embedded ? 'Activate my $500 coupon' : 'Send my answers') : (toTubs(answers) && idx === steps.length - 1) ? 'Show me my hot tubs' : 'Continue';

    var short = embedded && s.type === 'contact';
    var noun = function (t) { return answers.kind === 'swim_spa' && t && s.id.indexOf('sw_') !== 0 ? t.replace(/hot tub line/g, '240V line').replace(/hot tub/g, 'swim spa') : t; };
    var title = short ? 'Your two matches are ready, and your $500 coupon is ready to activate.' : noun(s.title);
    var sub = short ? (answers.meet === 'phone' ? "Where should I send them? I'll show your matches right here, then call you to talk it through." : answers.meet === 'email' ? "Where should I send them? I'll show your matches right here and send them to your email." : "Tell me where to send them, and your coupon is activated and registered to you. I'll show your matches right here.") + " No pressure, and no one else sees your details." : noun(s.sub);
    var h = '<p class="fz-count">' + (idx + 1) + ' of ' + steps.length + '</p>';
    h += (embedded ? '<h2' : '<h1') + ' class="fz-title" tabindex="-1">' + esc(title) + (embedded ? '</h2>' : '</h1>');
    if (sub) h += '<p class="fz-sub">' + esc(sub) + '</p>';
    // The coupon motivates, not rewards (Shaun, Dec 6, 2026): it's theirs from Find mine, in view on every question.

    if (s.type === 'single' || s.type === 'multi') {
      var multi = s.type === 'multi';
      h += '<div class="fz-opts' + (s.options.length > 4 ? ' fz-opts-many' : '') + '" role="' + (multi ? 'group' : 'radiogroup') + '" aria-label="' + esc(s.title) + '">';
      s.options.forEach(function (o, i) {
        var on = multi ? (answers[s.id] || []).indexOf(o.v) > -1 : answers[s.id] === o.v;
        var id = 'o_' + s.id + '_' + i;
        h += '<label class="fz-opt' + (on ? ' on' : '') + '" for="' + id + '">' +
          '<input id="' + id + '" type="' + (multi ? 'checkbox' : 'radio') + '" name="' + s.id + '" value="' + esc(o.v) + '"' + (on ? ' checked' : '') + '>' +
          '<span class="fz-l">' + esc(noun(o.l)) + '</span>' + (o.d ? '<span class="fz-d">' + esc(noun(o.d)) + '</span>' : '') + '</label>';
      });
      h += '</div>';
      if (s.other) {
        var showOther = answers[s.id] === s.other;
        h += '<div class="fz-other"' + (showOther ? '' : ' hidden') + '><label for="other_' + s.id + '">' + esc(s.otherLabel) + '</label>' +
          '<input id="other_' + s.id + '" type="text" maxlength="120" placeholder="' + esc(s.otherHint || '') + '" value="' + esc(others[s.id] || '') + '"></div>';
      }
    } else if (short) {
      h += couponCard('ZEN-\u2022\u2022\u2022-500', true);
      h += '<div class="fz-fields">' +
        field('first', 'First name', 'text', 'given-name', false) +
        field('phone', 'Phone', 'tel', 'tel', false) +
        field('email', 'Email', 'email', 'email', false) +
        '<p class="fz-sub fz-wide" style="margin:0">A phone number or an email is all we need, whichever you prefer. We\'d love both, and we won\'t subscribe you to anything.</p>' +
        '<label class="fz-check fz-wide" for="emailOk"><input id="emailOk" type="checkbox"' + (contact.emailOk ? ' checked' : '') + '><span>Yes, AquaZen can email me about my hot tub search. I can unsubscribe any time.</span></label>' +
        '<div class="fz-hp" aria-hidden="true"><label for="website">Website</label><input id="website" type="text" tabindex="-1" autocomplete="off"></div>' +
        '</div>';
    } else {
      h += '<div class="fz-fields">' +
        field('first', 'First name', 'text', 'given-name', true) +
        field('last', 'Last name', 'text', 'family-name', false) +
        field('email', 'Email', 'email', 'email', true) +
        field('phone', 'Phone', 'tel', 'tel', true) +
        field('city', 'City', 'text', 'address-level2', false, 'For example, Burnaby') +
        '<div class="fz-field fz-wide"><span class="fz-flabel" id="timeLbl">Best time for the call and visit</span><div class="fz-chips" role="radiogroup" aria-labelledby="timeLbl">' +
          ['Morning', 'Afternoon', 'Evening', 'Any time'].map(function (t, i) {
            return '<label class="fz-chip' + (contact.time === t ? ' on' : '') + '" for="t_' + i + '"><input id="t_' + i + '" type="radio" name="time" value="' + t + '"' + (contact.time === t ? ' checked' : '') + '>' + t + '</label>';
          }).join('') + '</div></div>' +
        '<label class="fz-check fz-wide" for="emailOk"><input id="emailOk" type="checkbox"' + (contact.emailOk ? ' checked' : '') + '><span>Yes, AquaZen can email me about my hot tub search. I can unsubscribe any time.</span></label>' +
        '<label class="fz-check fz-wide" for="news"><input id="news" type="checkbox"' + (contact.news ? ' checked' : '') + '><span>Send me the AquaZen notes too: simple ideas for more Zen Time at home.</span></label>' +
        '<div class="fz-hp" aria-hidden="true"><label for="website">Website</label><input id="website" type="text" tabindex="-1" autocomplete="off"></div>' +
        '</div>';
    }
    stage.innerHTML = h;
    if (focus) {
      var t = stage.querySelector('.fz-title');
      if (t) t.focus({ preventScroll: embedded });
    }
    wire(s);
  }

  function field(k, label, type, ac, req, ph) {
    return '<div class="fz-field"><label for="f_' + k + '">' + label + (req ? '' : ' <span class="fz-opt-l">(optional)</span>') + '</label>' +
      '<input id="f_' + k + '" type="' + type + '" autocomplete="' + ac + '" value="' + esc(contact[k]) + '"' + (ph ? ' placeholder="' + esc(ph) + '"' : '') + (req ? ' required' : '') + '></div>';
  }

  function wire(s) {
    if (s.type === 'single' || s.type === 'multi') {
      stage.querySelectorAll('input[name="' + s.id + '"]').forEach(function (inp) {
        inp.addEventListener('change', function () {
          if (s.type === 'multi') {
            answers[s.id] = Array.prototype.map.call(stage.querySelectorAll('input[name="' + s.id + '"]:checked'), function (x) { return x.value; });
          } else {
            answers[s.id] = inp.value;
          }
          if (window.AZfzStep) window.AZfzStep(fzBest, true);
          stage.querySelectorAll('.fz-opt').forEach(function (l) { l.classList.toggle('on', l.querySelector('input').checked); });
          var o = stage.querySelector('.fz-other');
          if (o) {
            o.hidden = answers[s.id] !== s.other;
            if (!o.hidden) { o.querySelector('input').focus(); return; }
          }
          err.textContent = '';
          // Single choice moves on by itself, like flipping a page
          if (s.type === 'single' && !(s.other && answers[s.id] === s.other)) setTimeout(go, 220);
        });
      });
      var oi = stage.querySelector('.fz-other input');
      if (oi) oi.addEventListener('input', function () { others[s.id] = oi.value; });
    } else {
      ['first', 'last', 'email', 'phone', 'city'].forEach(function (k) {
        var el = document.getElementById('f_' + k);
        if (!el) return;
        el.addEventListener('input', function () { contact[k] = el.value; err.textContent = ''; });
      });
      stage.querySelectorAll('input[name="time"]').forEach(function (r) {
        r.addEventListener('change', function () {
          contact.time = r.value;
          stage.querySelectorAll('.fz-chip').forEach(function (c) { c.classList.toggle('on', c.querySelector('input').checked); });
        });
      });
      document.getElementById('emailOk').addEventListener('change', function (e) { contact.emailOk = e.target.checked; });
      var nw = document.getElementById('news');
      if (nw) nw.addEventListener('change', function (e) { contact.news = e.target.checked; });
      document.getElementById('website').addEventListener('input', function (e) { contact.website = e.target.value; });
    }
  }

  function valid(s) {
    if (s.type === 'single') {
      if (!answers[s.id]) return 'Choose one to keep going.';
      if (s.other && answers[s.id] === s.other && !(others[s.id] || '').trim()) return 'Tell us a little more, or pick another answer.';
    }
    if (s.type === 'multi' && !(answers[s.id] || []).length) return 'Choose at least one.';
    if (s.type === 'contact' && embedded) {
      var em = contact.email.trim(), ph = contact.phone.replace(/\D/g, '');
      if (em && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(em)) return 'Check your email address. It should look like name@example.com.';
      if (ph && ph.length < 10) return 'Add your phone number with the area code.';
      if (answers.meet === 'phone' && !ph) return 'Add your phone number so I can call you.';
      if (answers.meet === 'email' && !em) return 'Add your email so I can send you your matches.';
      if (!em && !ph) return 'Add a phone number or an email, whichever you prefer. We\'d love both, and we won\'t subscribe you to anything.';
      return '';
    }
    if (s.type === 'contact') {
      if (!contact.first.trim()) return 'Add your first name so we know who to ask for.';
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contact.email.trim())) return 'Check your email address. It should look like name@example.com.';
      if (contact.phone.replace(/\D/g, '').length < 10) return 'Add a phone number with area code so we can call you.';
    }
    return '';
  }

  function go() {
    var steps = visible();
    var s = steps[idx];
    var e = valid(s);
    if (e) { err.textContent = e; return; }
    if (s.type === 'contact') return submit();
    if (toTubs(answers) && idx >= steps.length - 1) return toMatches();
    idx++;
    render(true);
    if (embedded) { var fr = document.getElementById('finder'); if (fr) fr.scrollIntoView({ block: 'start' }); } else window.scrollTo({ top: 0 });
  }

  // The hot tubs we can recommend. Keep in step with src/tubs.json.
  var SERIES = {
    one: { slug: 'series-one', name: 'Series One' },
    two: { slug: 'series-two', name: 'Series Two' },
    three: { slug: 'series-three', name: 'Series Three' }
  };
  var TUBS = {
    brook: { s: 'one', name: 'Brook', people: 4, jets: 23, layout: 'four seats' },
    zephyr: { s: 'one', name: 'Zephyr', people: 5, jets: 25, layout: 'two loungers and three seats' },
    cypress: { s: 'one', name: 'Cypress', people: 6, jets: 26, layout: 'a lounger and five seats' },
    cove: { s: 'one', name: 'Cove', people: 7, jets: 27, layout: 'seven upright seats' },
    sierra: { s: 'two', name: 'Sierra', people: 3, jets: 40, layout: 'two loungers and a seat' },
    harmony: { s: 'two', name: 'Harmony', people: 5, jets: 42, layout: 'two loungers and three seats' },
    eden: { s: 'two', name: 'Eden', people: 6, jets: 42, layout: 'a lounger and five seats' },
    aspen: { s: 'two', name: 'Aspen', people: 6, jets: 48, layout: 'a lounger and five seats' },
    calma: { s: 'two', name: 'Calma', people: 7, jets: 38, layout: 'seven upright seats' },
    cascade: { s: 'three', name: 'Cascade', people: 5, jets: 45, layout: 'two full-length loungers and three seats' },
    serenity: { s: 'three', name: 'Serenity', people: 6, jets: 49, layout: 'a full-length lounger and five seats' },
    zenith: { s: 'three', name: 'Zenith', people: 7, jets: 61, layout: 'a lounger and six seats' },
    solstice: { s: 'three', name: 'Solstice', people: 7, jets: 41, layout: 'seven upright seats' }
  };
  // The same layout, one series up. Series Three points to the other one worth sitting in.
  var UP = { brook: 'eden', zephyr: 'harmony', cypress: 'eden', cove: 'calma',
    sierra: 'cascade', harmony: 'cascade', eden: 'serenity', aspen: 'serenity', calma: 'solstice',
    cascade: 'serenity', serenity: 'zenith', zenith: 'serenity', solstice: 'zenith' };

  function has(a, k, v) { return (a[k] || []).indexOf(v) > -1; }

  // Which hot tub fits their answers best, and the step up from it.
  function picks(a) {
    if (a.kind === 'swim_spa' || a.kind === 'mini_pool') return null;
    var series = 'two'; // Series Two is the one we recommend most; the step up shows Series Three
    var p = a.people, seat = a.seat || 'unsure', small = p === '1-2', big = p === '5+';
    var fit;
    if (series === 'one') {
      fit = small ? (seat === 'seats' ? 'brook' : 'zephyr') : big ? (seat === 'seats' ? 'cove' : 'cypress') : (seat === 'lounger' ? 'zephyr' : 'cypress');
    } else if (series === 'two' && /^(small|medium|large)$/.test(a.size || '')) {
      // The size they picked comes first (the presentation asks it): small Sierra, medium Harmony/Eden/Calma, large Aspen/Calma.
      // No lounger always means all upright seats: the Calma is Series Two's all-seat tub, whatever size they picked (Shaun, Dec 7, 2026).
      if (seat === 'seats') fit = 'calma';
      else if (a.size === 'small') fit = 'sierra';
      else if (a.size === 'large') fit = seat === 'seats' ? 'calma' : 'aspen';
      else fit = seat === 'lounger' ? 'harmony' : seat === 'seats' ? 'calma' : 'eden';
    } else if (series === 'two') {
      if (small) fit = seat === 'lounger' ? 'sierra' : seat === 'seats' ? 'calma' : 'eden'; // seats are massages, not head count: the Eden suits most couples
      else if (big) fit = seat === 'seats' ? 'calma' : 'aspen';
      else fit = seat === 'lounger' ? 'harmony' : seat === 'seats' ? 'calma' : 'eden';
    } else {
      if (small) fit = 'cascade';
      else if (big) fit = seat === 'seats' ? 'solstice' : 'zenith';
      else fit = seat === 'lounger' ? 'cascade' : 'serenity';
    }
    return { fit: fit, up: UP[fit] };
  }

  // ---- Swim spas (Shaun, Dec 10, 2026): one recommendation and one alternative, each with why. ----
  var SWIM = {
    solara: { name: 'Solara', len: '14 ft', sys: 'river jets', note: 'Twelve places and 53 jets: the social swim spa' },
    drift: { name: 'Drift', len: '14 ft', sys: 'river jets', note: 'A full swim lane in a 14 ft footprint' },
    fusion: { name: 'Fusion', len: '19 ft', sys: 'river jets', note: 'Two zones: swim on one side, soak on the other', dual: true },
    'fusion-professional': { name: 'Fusion Professional', len: '19 ft', sys: 'the 9-speed turbine', note: 'Two zones, with a turbine swim current', dual: true, pro: true },
    flow: { name: 'Flow', len: '19 ft', sys: 'river jets', note: 'A 19 ft swim lane with a river current' },
    'flow-professional': { name: 'Flow Professional', len: '19 ft', sys: 'the 9-speed turbine', note: 'The 19 ft lane with a turbine current', pro: true }
  };
  function swimPro(a) {
    var lv = Number(a.sw_level) || 5, fit = a.sw_use === 'swim' || a.sw_use === 'ex_rec';
    // Shaun, Dec 10, 2026: 7+ gets the turbine, or 6+ when it's mostly for swimming or exercise. Swimmers get stronger
    // fast, and they'll want the turbine within a short time.
    return lv >= 7 || (lv >= 6 && fit);
  }
  function swimPicks(a) {
    if (a.kind !== 'swim_spa') return null;
    var pro = swimPro(a), small = a.sw_space === '15', social = a.sw_use === 'pool' || a.sw_use === 'pool_ex', dual = a.sw_zone === 'yes';
    var fit, alt;
    if (small) { fit = social ? 'solara' : 'drift'; alt = social ? 'drift' : pro ? 'flow-professional' : 'solara'; }
    else if (dual) { fit = pro ? 'fusion-professional' : 'fusion'; alt = pro ? 'flow-professional' : (social ? 'solara' : 'fusion-professional'); }
    else if (social) { fit = 'solara'; alt = 'fusion'; }
    else { fit = pro ? 'flow-professional' : 'flow'; alt = pro ? 'flow' : (a.sw_zone === 'unsure' ? 'fusion' : 'flow-professional'); }
    return { fit: fit, alt: alt };
  }
  function swimWhy(a, k, isFit) {
    var t = SWIM[k], r = [], lv = Number(a.sw_level) || 5, pro = swimPro(a);
    if (isFit) {
      if (a.sw_use === 'swim') r.push('you\'ll use it for swimming and exercise, which means the lane and the current matter most');
      else if (a.sw_use === 'pool') r.push('you want a year-round pool, which means warm water and room for the family matter most');
      else if (a.sw_use === 'pool_ex') r.push('it\'s mostly a pool with some exercise, which means room to play comes first, with a current when you want it');
      else if (a.sw_use === 'ex_rec') r.push('it\'s mostly for exercise with some fun, which means a real current with room to relax after');
    } else if (k !== 'solara') r.push(t.note.toLowerCase());
    if (!!t.pro === pro) {
      if (t.pro) r.push('you rated yourself ' + lv + ' out of 10, which means you\'ll soon outswim river jets. Swimmers get stronger fast once the pool is in the backyard, and the 9-speed turbine keeps up, with a wider, deeper, smoother current from an easy recovery swim to a 0:56 per 100 m pace');
      else r.push('you rated yourself ' + lv + ' out of 10, which means river jets give you a broad, adjustable current that\'s plenty for a steady swim, so you\'re not paying for turbine power you won\'t use');
    } else if (isFit) r.push('you rated yourself ' + lv + ' out of 10, which means you\'ll want a strong current. Its river jets give a broad, adjustable current, the strongest that fits your space')
    else if (t.pro) r.push('if you\'re training up, the 9-speed turbine gives a wider, deeper current, which means a swim spa that keeps up as you get stronger');
    else r.push('if you\'d rather keep it simpler, river jets still give a broad, adjustable current for a steady swim, which means the same lane for less');
    if (isFit && a.sw_zone === 'yes' && !t.dual) r.push('our two-zone swim spas are 19 ft long, so in your space a single zone fits best. Its seats and jets still give you a proper soak after your swim');
    if (t.dual) r.push('two zones, which means the swim lane stays cooler for exercise while the hot tub zone stays warm for soaking');
    if (k === 'solara') r.push('ten seats and two loungers with 53 jets, which means it\'s as much a hot tub for everyone as it is a pool');
    if (t.len === '14 ft') r.push('it\'s 14 ft long, which means it fits a smaller yard' + (a.sw_space === '15' ? ', like the space you have' : '') + (isFit && pro && a.sw_space === '15' ? '. The turbine models are 19 ft, so in your space this is the strongest current that fits' : ''));
    else r.push('it\'s 19 ft long, which means the longest lane and room to train' + (a.sw_space === 'unsure' ? '. We\'ll measure your space together to be sure it fits' : a.sw_space === '15' ? '. It needs about 20 ft by 9 ft, so it\'s worth a look only if you can find the room' : ''));
    if (isFit && a.sw_access === 'crane') r.push('you mentioned it might need a crane. That\'s an extra cost, and we plan it with you so delivery day goes smoothly');
    return r;
  }
  function swimCard(k, label, reasons) {
    var t = SWIM[k], url = '/swim-spas/' + k + '/';
    return '<article class="fz-pick">' +
      '<a class="fz-pick-img" href="' + url + '"><img src="/assets/img/models/' + k + '-quarter.webp" alt="The AquaSolus ' + esc(t.name) + '" loading="lazy"></a>' +
      '<div class="fz-pick-body"><p class="fz-pick-label">' + esc(label) + '</p>' +
      '<h2>The ' + esc(t.name) + ' <span>' + esc(t.len) + ' swim spa</span></h2>' +
      '<p class="fz-sw-price" data-swprice="swim_spa:' + k + '" hidden></p>' +
      '<ul>' + reasons.map(function (x) { return '<li>' + esc(x.charAt(0).toUpperCase() + x.slice(1)) + '.</li>'; }).join('') + '</ul>' +
      '<a class="link-btn" href="' + url + '">See the ' + esc(t.name) + '</a></div></article>';
  }
  function swimPrices(root) {
    try {
      fetch('https://zfqzajshbjfmflbttabq.supabase.co/rest/v1/rpc/public_prices', { method: 'POST', headers: { apikey: 'sb_publishable_Eao54p2Rys-aF9nmwptL1Q_w8vkQsLz', 'Content-Type': 'application/json' }, body: '{}' })
        .then(function (r) { return r.ok ? r.json() : []; }).then(function (rows) {
          var by = {}; (rows || []).forEach(function (x) { by[x.key] = x; });
          Array.prototype.forEach.call(root.querySelectorAll('[data-swprice]'), function (el) {
            var p = by[el.getAttribute('data-swprice')]; if (!p || !p.zen_price) return;
            var f = function (n) { return '$' + Math.round(n).toLocaleString('en-CA'); };
            el.innerHTML = 'Zen price <b>' + f(p.zen_price) + '</b>' + (p.msrp > p.zen_price ? ' <s>' + f(p.msrp) + '</s> You save ' + f(p.msrp - p.zen_price) : '');
            el.hidden = false;
          });
        }).catch(function () {});
    } catch (e) {}
  }

  function whoFor(a) {
    return { '1-2': 'the two of you', '3-4': 'your family', '5+': 'everyone' }[a.people] || 'everyone';
  }

  // Why this one, in their own words back to them.
  function whyFit(a, k) {
    var t = TUBS[k], r = [];
    r.push(t.people + ' seats, which means room for ' + whoFor(a) + ' and a different massage in every seat');
    if (a.seat === 'lounger') r.push(t.layout + ', so you can stretch right out');
    else if (a.seat === 'seats') r.push(t.layout + ', which means a lot more space for everyone to feel comfortable');
    else r.push(t.layout);
    if (t.s === 'two') r.push('two massage pumps and a circulation pump on a dedicated 60 amp line, which means the heater and jets run at full power together, even on a cold night');
    if (t.s === 'three') r.push('a programmable massage that runs the sequence you choose, and real-time water monitoring that keeps you posted on your water');
    // Every AquaSolus has the circulation pump, so the water looks after itself in every series (Shaun, Dec 5, 2026).
    r.push('a circulation pump that moves about 5,000 gallons a day through the filter and ozone, even with the jets off, which means the water looks after itself');
    if (a.power === 'outlet' || a.power === 'none') r.push('it needs a 60 amp line, and our electrician can set that up for you');
    if (a.first === 'yes') r.push('your first hot tub, so we set it up and walk you through everything on delivery day');
    if (a.first === 'no') r.push("you've owned one before, so you'll feel the difference in the massage and the water right away");
    return r;
  }

  function whyUp(fitKey, upKey) {
    var f = TUBS[fitKey], u = TUBS[upKey];
    if (f.s === 'one') return 'The same idea in Series Two. Two massage pumps and a circulation pump on a dedicated 60 amp line mean the heater and jets never take turns, so it\'s ready every night, all winter. It\'s the series we recommend most.';
    if (f.s === 'two') return 'The same layout in Series Three, with ' + u.jets + ' jets. It adds a programmable massage that runs the sequence you choose, and real-time water monitoring that keeps you posted on your water. If you\'ll be in it most nights, it\'s worth comparing both.';
    return 'Our other Series Three favourite for answers like yours: ' + u.layout + ' and ' + u.jets + ' jets. We\'ll talk through both at your visit.';
  }

  function card(k, label, reasons) {
    var t = TUBS[k], se = SERIES[t.s], url = '../hot-tubs/' + se.slug + '/' + k + '/';
    var list = Array.isArray(reasons) ? '<ul>' + reasons.map(function (x) { return '<li>' + esc(x.charAt(0).toUpperCase() + x.slice(1)) + '.</li>'; }).join('') + '</ul>' : '<p>' + esc(reasons) + '</p>';
    return '<article class="fz-pick">' +
      '<a class="fz-pick-img" href="' + url + '"><img src="../assets/img/models/' + k + '-quarter.webp" alt="The AquaSolus ' + esc(t.name) + '" loading="lazy"></a>' +
      '<div class="fz-pick-body"><p class="fz-pick-label">' + esc(label) + '</p>' +
      '<h2>The ' + esc(t.name) + ' <span>' + esc(se.name) + '</span></h2>' + list +
      (t.s === 'one' ? '<p class="fz-stock">Series One is out of stock right now. The next ones arrive for delivery in about three months.</p>' : '<p class="fz-stock in">In stock now, delivered in about three weeks.</p>') +
      '<a class="link-btn" href="' + url + '">See the ' + esc(t.name) + '</a></div></article>';
  }

  // Shaun's own note, with what the customer was shown
  function recommend(a) {
    if (a.kind === 'swim_spa') {
      var sp = swimPicks(a), bits = ['Shown on screen: ' + SWIM[sp.fit].name + ' (best fit) and ' + SWIM[sp.alt].name + ' (also worth a look)'];
      bits.push('swimmer ' + (a.sw_level || '?') + '/10' + (swimPro(a) ? ', so a turbine (Professional) model' : ', so river jets'));
      if (a.sw_access === 'crane') bits.push('may need a crane (extra cost)');
      if (a.sw_access === 'tight') bits.push('tight access: check the path');
      if (a.sw_space === 'unsure') bits.push('space not measured yet');
      if (a.power) bits.push('power: ' + labelFor('power', a.power).toLowerCase());
      return bits.join('; ') + '.';
    }
    if (a.kind === 'mini_pool') return 'Mini pool. Check space for a 6 m footprint and base.';
    var parts = [];
    if (a.seat === 'lounger') parts.push('wants a lounger');
    if (a.seat === 'seats') parts.push('wants all seats');
    if (a.first === 'yes') parts.push('first hot tub');
    if (a.first === 'no') parts.push('has owned one before');
    if (a.longing) parts.push('wanted one: ' + labelFor('longing', a.longing).toLowerCase());
    if (a.power) parts.push('power: ' + labelFor('power', a.power).toLowerCase());
    if (a.kind === 'unsure') parts.push('unsure of product type, start with a conversation');
    var pk = picks(a);
    if (pk) parts.unshift('Shown on screen: ' + TUBS[pk.fit].name + ' (best fit, ' + SERIES[TUBS[pk.fit].s].name + ') and ' + TUBS[pk.up].name + ' (' + (TUBS[pk.fit].s === 'three' ? 'also worth sitting in' : 'one series up') + ')');
    return parts.join('; ') + '.';
  }

  function labelFor(id, v) {
    var s = STEPS.filter(function (x) { return x.id === id; })[0];
    if (!s || !s.options) return v;
    var o = s.options.filter(function (x) { return x.v === v; })[0];
    return o ? o.l : v;
  }

  function submit() {
    if (sending) return;
    sending = true;
    next.disabled = true;
    next.textContent = 'Sending…';
    var a = JSON.parse(JSON.stringify(answers));
    if (fromModel) a.interested_in = fromModel;
    Object.keys(others).forEach(function (k) { if (a[k] === 'other') a[k + '_other'] = others[k].trim(); });
    // Drop answers to questions that ended up hidden
    STEPS.forEach(function (s) { if (s.showIf && !s.showIf(answers)) { delete a[s.id]; delete a[s.id + '_other']; } });
    if (wantKind) a.kind = wantKind; // preset by the page (?want= or a swim spa model page), so keep it
    var readable = {};
    if (fromModel) readable['Came from the model page'] = fromModel.charAt(0).toUpperCase() + fromModel.slice(1);
    if (!embedded && cameFrom) { a.source = 'finder_' + cameFrom; readable['Came from'] = cameFrom === 'fbad' ? 'A Facebook ad' : cameFrom === 'noah' ? 'Noah' : cameFrom; }
    if (embedded) {
      a.source = 'presentation' + (cameFrom ? '_' + cameFrom : '');
      readable['Came from'] = 'How we deliver Zen' + (cameFrom === 'noah' ? ', sent by Noah' : cameFrom === 'fbad' ? ', from a Facebook ad (Shaun\'s video)' : cameFrom === 'fbadreel' ? ', from a Facebook ad (Tovi\'s reel)' : cameFrom ? ', from ' + cameFrom : '');
      var sec = document.getElementById('find-your-zen');
      if (sec && sec.dataset.ans) readable['Finished the presentation'] = 'Yes, tapped Find mine';
    }
    visible().forEach(function (s) {
      if (s.type === 'contact') return;
      var v = a[s.id];
      if (Array.isArray(v)) readable[s.title] = v.map(function (x) { return labelFor(s.id, x); }).join(', ');
      else if (v === 'other' && a[s.id + '_other']) readable[s.title] = a[s.id + '_other'];
      else readable[s.title] = labelFor(s.id, v);
    });
    lastReadable = readable;
    var body = {
      first_name: contact.first.trim(), last_name: contact.last.trim(), email: contact.email.trim(),
      phone: contact.phone.trim(), city: contact.city.trim(), best_time: contact.time,
      email_ok: contact.emailOk, newsletter: contact.news, website: contact.website,
      visit: a.meet === 'home' && a.visit && a.visit !== 'call' ? labelFor('visit', a.visit) : '', meet: a.meet || '',
      answers: a, readable: readable, recommendation: recommend(a), picks: (function () { var pk = picks(a); return pk ? [pk.fit, pk.up] : []; })()
    };
    fetch(ENDPOINT, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
      .then(function (r) { return r.json().then(function (j) { if (!r.ok) throw new Error(j.error || 'send failed'); return j; }); })
      .then(function (j) { try { if (window.fbq) fbq('track', 'Lead', { content_name: 'Find your Zen' }); } catch (e) {} try { if (window.AZVisit) window.AZVisit.form(); } catch (e) {} done(a, j && j.coupon); })
      .catch(function () {
        sending = false;
        next.disabled = false;
        next.textContent = embedded ? 'Activate my $500 coupon' : 'Send my answers';
        err.textContent = "Your answers didn't send. Check your connection and try again, or call or text us at 236-304-4424.";
      });
  }

  // The presentation's five answers: save them on this device and show their two hot tubs (/your-hot-tub/).
  function toMatches() {
    var a = JSON.parse(JSON.stringify(answers));
    if (fromModel) a.interested_in = fromModel;
    var via = cameFrom === 'noah' ? ', sent by Noah' : cameFrom === 'fbad' ? ', from a Facebook ad (Shaun\'s video)' : cameFrom === 'fbadreel' ? ', from a Facebook ad (Tovi\'s reel)' : cameFrom ? ', from ' + cameFrom : '';
    a.source = (landing ? 'landing' : embedded ? 'presentation' : 'finder') + (cameFrom ? '_' + cameFrom : '');
    var readable = landing ? { 'Came from': 'The ad landing page (/zen/)' + via } : embedded ? { 'Came from': 'How we deliver Zen' + via, 'Finished the presentation': 'Yes, tapped Find mine' } : { 'Came from': 'The Find your Zen page' + via };
    if (fromModel) readable['Came from the model page'] = fromModel.charAt(0).toUpperCase() + fromModel.slice(1);
    visible().forEach(function (s) { if (s.type !== 'contact' && a[s.id]) readable[s.title] = labelFor(s.id, a[s.id]); });
    var pk = picks(a);
    var m = { answers: a, readable: readable, picks: pk ? [pk.fit, pk.up] : [], recommendation: recommend(a), at: Date.now() };
    try { var old = JSON.parse(localStorage.getItem('az-match') || '{}'); if (old.coupon) { m.coupon = old.coupon; m.first = old.first; } localStorage.setItem('az-match', JSON.stringify(m)); } catch (e) {}
    try { if (window.fbq) fbq('trackCustom', 'SawMatches'); } catch (e) {}
    // 6 = saw their hot tubs on the presentation and /zen/; 9 on the Find your Zen page (its question numbers run higher).
    if (window.AZfzStep) window.AZfzStep(embedded ? 6 : 9, true);
    next.disabled = true; next.textContent = 'One moment…';
    // Noah's video and Save to my profile first (Dec 14, 2026, Shaun), then their two on /your-hot-tub/.
    setTimeout(function () { location.href = '/your-matches/' + (cameFrom ? '?from=' + cameFrom : ''); }, 250);
  }

  function visitLine(a, when) {
    if (a && a.meet === 'email') return 'I\'ll email you your two matches and answer any questions you have.';
    if (!(contact.phone.replace(/\D/g, '').length >= 10)) return 'I\'ll email you to set up your in-home consultation.';
    if (a && a.meet === 'phone') return 'I\'ll call you' + when + ' to talk it through.';
    if (a && a.visit && a.visit !== 'call') return 'I\'ll call you' + when + ' to confirm a time for your in-home consultation on ' + esc(labelFor('visit', a.visit)) + '.';
    return 'I\'ll call you' + when + ' to set up your in-home consultation.';
  }
  var lastReadable = {};
  function done(a, coupon) {
    bar.style.width = '100%';
    var when = contact.time && contact.time !== 'Any time' ? ' in the ' + contact.time.toLowerCase() : '';
    var first = esc(contact.first.trim());
    var pk = picks(a || {});
    var h = '<div class="fz-done">' +
      '<img src="../assets/img/logo-mark.png" alt="" width="160" height="67">' +
      (embedded ? '<h2' : '<h1') + ' class="fz-title sunset" tabindex="-1">Thank you' + (first ? ', ' + first : '') + '.' + (embedded ? '</h2>' : '</h1>');
    if (coupon) {
      h += '<p class="fz-sub">Your $500 coupon is activated and registered to you. ' + (contact.email.trim() ? 'It\'s on its way to your email too. ' : 'Take a screenshot so you have it. ') + 'Quote the code when you buy.</p>' + couponCard(coupon, false);
    }
    var sw = swimPicks(a || {});
    if (sw) {
      h += '<p class="fz-sub">Here\'s where your answers point: the swim spa that fits how you\'ll use it, and one more worth a look, each with why.</p>' +
        '<div class="fz-picks">' + swimCard(sw.fit, 'Your best fit', swimWhy(a, sw.fit, true)) + swimCard(sw.alt, 'Also worth a look', swimWhy(a, sw.alt, false)) + '</div>' +
        '<div class="fz-curious"><h2>What a screen can\'t tell you</h2>' +
        '<p>A swim spa is a bigger project than a hot tub: the base, the power and the way in all matter. At an in-home consultation we\'ll measure your space, plan how we\'ll get it there, and make sure the ' + esc(SWIM[sw.fit].name) + ' is the right one for how you\'ll use it, so there are no surprises.</p>' +
        '<p>' + visitLine(a, when) + ' Can\'t wait? Call or text <a href="tel:+12363044424">236-304-4424</a>.</p></div>';
    } else if (pk) {
      var three = TUBS[pk.fit].s === 'three';
      h += '<p class="fz-sub">Here\'s where your answers point. Two hot tubs we\'d recommend, because the right hot tub starts with how you want to live.</p>' +
        '<div class="fz-picks">' + card(pk.fit, 'Your best fit', whyFit(a, pk.fit)) + card(pk.up, three ? 'Also worth a look' : 'One series up', whyUp(pk.fit, pk.up)) + '</div>' +
        '<div class="fz-curious"><h2>What a screen can\'t tell you</h2>' +
        '<p>Specs only go so far. Whether the ' + esc(TUBS[pk.fit].name) + ' or the ' + esc(TUBS[pk.up].name) + ' is right depends on your space too: where it goes, how we get it there and your power. At an in-home consultation we\'ll work that out together, show you the one detail that decides how little time you\'ll spend on your water, and match you with the one that fits exactly how you\'ll use it.</p>' +
        '<p>' + visitLine(a, when) + ' Can\'t wait? Call or text <a href="tel:+12363044424">236-304-4424</a>.</p></div>';
    } else {
      h += '<p class="fz-sub">We have your answers. ' + visitLine(a, when) + ' The right choice starts with how you want to live.</p>' +
        '<p class="fz-sub">There\'s a lot a screen can\'t tell you: where it fits, how much room you really need, and which hot tub fits exactly how you\'ll use it. That\'s what the in-home consultation is for.</p>' +
        '<p class="fz-sub">Can\'t wait? Call or text <a href="tel:+12363044424">236-304-4424</a>.</p>';
    }
    h += '<div class="fz-done-ctas"><a class="pill" href="sms:+12363044424">Text me about your visit</a><button type="button" class="link-btn fz-ask-noah">Ask Noah a question</button>' + (sw ? '<a class="link-btn" href="/swim-spas/">Browse every swim spa</a>' : '<a class="link-btn" href="../hot-tubs/">Browse every hot tub</a>') + '</div>' +
      '<p class="fz-follow">While you wait for Shaun\'s call: <a href="https://www.facebook.com/1507596002430176" target="_blank" rel="noopener">like us on Facebook</a> and <a href="https://www.instagram.com/aquazenhottubs/" target="_blank" rel="noopener">follow us on Instagram</a>.</p></div>';
    form.innerHTML = h;
    if (sw) swimPrices(form);
    // Noah, the website chat, picks up from here with their results.
    try {
      var told = Object.keys(lastReadable).map(function (k) { return k + ': ' + lastReadable[k]; }).join('; ');
      var me = 'Name ' + contact.first.trim() + ' ' + contact.last.trim() + ', phone ' + contact.phone.trim() + ', email ' + contact.email.trim() + ', city ' + contact.city.trim() + ' (they gave these in the form, so never ask again)';
      document.dispatchEvent(new CustomEvent('az:fzdone', { detail: { visit: !!(a && a.visit && a.visit !== 'call'), picks: pk ? TUBS[pk.fit].name + ' and ' + TUBS[pk.up].name : '', answers: me + '. ' + told, first: contact.first.trim(), coupon: coupon || '', best_time: contact.time && contact.time !== 'Any time' ? 'in the ' + contact.time.toLowerCase() : '' } }));
    } catch (e) {}
    var ask = form.querySelector('.fz-ask-noah');
    if (ask) ask.addEventListener('click', function () { if (window.AZNoah) window.AZNoah.open(); });
    form.querySelector('.fz-title').focus({ preventScroll: true });
    if (embedded) document.getElementById('finder').scrollIntoView({ block: 'start' }); else window.scrollTo({ top: 0 });
  }

  next.addEventListener('click', go);
  back.addEventListener('click', function () { if (idx > 0) { idx--; render(true); } });
  form.addEventListener('submit', function (e) { e.preventDefault(); go(); });
  stage.addEventListener('keydown', function (e) {
    if (e.key === 'Enter' && e.target.tagName === 'INPUT' && e.target.type !== 'checkbox' && e.target.type !== 'radio') { e.preventDefault(); go(); }
  });

  render(false);
  // The stand-alone Find your Zen page: count each visit (site_visits src 'fzpage') so we can see whether people use it.
  if (!embedded) {
    try {
      var fv = localStorage.getItem('azVid');
      if (!fv) { fv = Math.random().toString(36).slice(2) + Date.now().toString(36); localStorage.setItem('azVid', fv); }
      fetch('https://zfqzajshbjfmflbttabq.supabase.co/rest/v1/rpc/track_visit', { method: 'POST', keepalive: true,
        headers: { apikey: 'sb_publishable_Eao54p2Rys-aF9nmwptL1Q_w8vkQsLz', 'Content-Type': 'application/json' },
        body: JSON.stringify({ p_vid: fv, p_src: 'fzpage', p_page: '/find-your-zen/' + (cameFrom ? cameFrom.slice(0, 40) + '/' : ''), p_seconds: 0 }) }).catch(function () {});
      // The Find your Zen page's own funnel (Save my two, Dec 14, 2026): a pres_runs row with src fz-<from>, then every
      // question they reach (fz_step = the question number, 9 = saw their hot tubs) and their answers, anonymously.
      fetch('https://zfqzajshbjfmflbttabq.supabase.co/rest/v1/rpc/track_pres', { method: 'POST', keepalive: true,
        headers: { apikey: 'sb_publishable_Eao54p2Rys-aF9nmwptL1Q_w8vkQsLz', 'Content-Type': 'application/json' },
        body: JSON.stringify({ p_vid: fv, p_src: ('fz-' + (cameFrom || 'direct')).slice(0, 30), p_furthest: 0, p_chapter: 'finder' }) })
        .then(function () { pageTrack = true; fzOpened = true; window.AZfzStep(idx + 1); }).catch(function () {});
    } catch (e) {}
  }
  // Landing page: count the visit (src zl-<from>) so it can be compared with the presentation,
  // and step 1 once the questions are on screen.
  if (landing) {
    try {
      var lv = localStorage.getItem('azVid');
      if (!lv) { lv = Math.random().toString(36).slice(2) + Date.now().toString(36); localStorage.setItem('azVid', lv); }
      fetch('https://zfqzajshbjfmflbttabq.supabase.co/rest/v1/rpc/track_pres', { method: 'POST', keepalive: true,
        headers: { apikey: 'sb_publishable_Eao54p2Rys-aF9nmwptL1Q_w8vkQsLz', 'Content-Type': 'application/json' },
        body: JSON.stringify({ p_vid: lv, p_src: ('zl-' + (cameFrom || 'direct')).slice(0, 30), p_furthest: 0, p_chapter: 'landing' }) })
        .then(function () {
          var fr = document.getElementById('finder');
          if (!fr || !window.IntersectionObserver) return;
          var io = new IntersectionObserver(function (es) { if (es.some(function (x) { return x.isIntersecting; })) { window.AZfzStep(1); io.disconnect(); } }, { threshold: 0.4 });
          io.observe(fr);
        }).catch(function () {});
    } catch (e) {}
  }
})();


/* Noah's private links (?from=noah&c=CODE). While someone from a Noah chat is on the presentation or Find your Zen,
   tell the portal how far they've got every 15 seconds and when they leave, so Noah can follow up with one curious
   question about a minute after they go. Only for visitors who came from Noah's link; nothing else is tracked. */
(function () {
  var URL_T = 'https://zfqzajshbjfmflbttabq.supabase.co/functions/v1/portal/noah-track';
  var code = '';
  try {
    var q = new URLSearchParams(location.search);
    code = (q.get('c') || '').replace(/[^a-z0-9]/g, '').slice(0, 12);
    if (code && q.get('from') === 'noah') sessionStorage.setItem('az-nc', code); else code = sessionStorage.getItem('az-nc') || '';
  } catch (e) { return; }
  if (!code) return;
  var page = document.querySelector('main.hz') ? 'presentation' : (document.querySelector('#fzForm') ? 'quiz' : '');
  if (!page) return;
  var shown = 0, lastShow = document.visibilityState === 'visible' ? Date.now() : 0;
  function seconds() { return Math.round((shown + (lastShow ? Date.now() - lastShow : 0)) / 1000); }
  function chapter() {
    var cur = '';
    Array.prototype.forEach.call(document.querySelectorAll('.hz-progress [data-t]'), function (a) {
      var el = document.querySelector(a.getAttribute('data-t'));
      if (el && el.getBoundingClientRect().top < window.innerHeight * 0.45) cur = a.getAttribute('data-t').slice(1);
    });
    return cur;
  }
  function send(e, beacon) {
    var body = JSON.stringify({ c: code, e: e, ch: chapter(), page: page, s: seconds() });
    try {
      if (beacon && navigator.sendBeacon) { navigator.sendBeacon(URL_T, new Blob([body], { type: 'text/plain' })); return; }
      fetch(URL_T, { method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: body, keepalive: true }).catch(function () {});
    } catch (err) {}
  }
  send('open');
  setInterval(function () { if (document.visibilityState === 'visible') send('beat'); }, 15000);
  document.addEventListener('visibilitychange', function () {
    if (document.visibilityState === 'hidden') { if (lastShow) { shown += Date.now() - lastShow; lastShow = 0; } send('away', true); }
    else { lastShow = Date.now(); send('back'); }
  });
  window.addEventListener('pagehide', function () { send('away', true); });
  window.AZVisit = { form: function () { send('form', true); } };
})();
