/* Free delivery assessment (Save my two, Dec 14, 2026, Shaun).
   A lead opens /assess/?t=<token> from their "Your two hot tubs are saved" email and sends photos of their spot
   and the way in, straight to their own customer record. No account. Portal route `assess`. */
(function () {
  var API = 'https://zfqzajshbjfmflbttabq.supabase.co/functions/v1/portal/assess';
  var box = document.getElementById('asBox');
  var t = '';
  try { t = (new URLSearchParams(location.search).get('t') || '').replace(/[^0-9a-f-]/gi, '').slice(0, 36); } catch (e) {}
  var SHOTS = [
    ['spot', 'Where it’s going', 'The spot where your hot tub will sit.', true],
    ['gate', 'Gate access', 'Your gate, open, so we can see how wide it is.', true],
    ['parking', 'Truck and trailer to the gate', 'Where a truck and trailer could park, and the way from there to your gate.', true],
    ['panel', 'Electrical panel', 'Your electrical panel, with the door open.', true],
    ['corners', 'Tight corners', 'Any tight corners on the way in.', false],
    ['steps', 'Steps on the way', 'Every step between the street and the spot. We don’t carry hot tubs up or down staircases, so this helps us plan the route.', false],
    ['obstacles', 'Anything in the way', 'Trees, a fence, a slope, a hose reel: anything you think could be in the way.', false]
  ];
  var A = null;
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function call(body) {
    return fetch(API, { method: body ? 'POST' : 'GET', headers: body ? { 'Content-Type': 'application/json' } : {}, body: body ? JSON.stringify(Object.assign({ t: t }, body)) : undefined })
      .then(function (r) { return r.json().then(function (j) { if (!r.ok) throw new Error(j.error || 'Something went wrong.'); return j; }); });
  }
  if (!body0()) return;
  function body0() {
    if (!t) { box.innerHTML = '<p class="center">This link isn’t complete. Call or text Shaun at <a href="tel:+12363044424">236-304-4424</a>.</p>'; return false; }
    fetch(API + '?t=' + encodeURIComponent(t)).then(function (r) { return r.json().then(function (j) { if (!r.ok) throw new Error(j.error); return j; }); })
      .then(function (j) { A = j; draw(); })
      .catch(function (e) { box.innerHTML = '<p class="center">' + esc(e.message || 'This link isn’t valid.') + '</p>'; });
    return true;
  }
  function shrink(file) {
    return new Promise(function (resolve, reject) {
      var img = new Image(), url = URL.createObjectURL(file);
      img.onload = function () {
        var k = Math.min(1, 1600 / Math.max(img.width, img.height)), c = document.createElement('canvas');
        c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
        c.getContext('2d').drawImage(img, 0, 0, c.width, c.height); URL.revokeObjectURL(url); resolve(c.toDataURL('image/jpeg', 0.82));
      };
      img.onerror = function () { reject(new Error('That photo couldn’t be read. Try a JPG or PNG.')); };
      img.src = url;
    });
  }
  function draw() {
    var title = document.getElementById('asTitle');
    if (title && A.first && A.first !== 'there') title.textContent = A.first + ', your free delivery assessment.';
    var by = {}; (A.photos || []).forEach(function (p) { if (p.slot !== 'extra') by[p.slot] = p; });
    var extra = (A.photos || []).filter(function (p) { return p.slot === 'extra'; });
    var need = SHOTS.filter(function (x) { return x[3]; }), have = need.filter(function (x) { return by[x[0]]; }).length;
    if (A.sent_at && !A._editing) {
      box.innerHTML = '<div class="as-done"><h2>Thank you' + (A.first && A.first !== 'there' ? ', ' + esc(A.first) : '') + '. We have your photos.</h2>' +
        '<p>Shaun will look them over and get back to you with which hot tub fits and how we’ll get it there. Usually within a day.</p>' +
        '<p><a class="link" href="#" data-more>Add more photos</a> &nbsp; <a class="link" href="tel:+12363044424">Or call or text 236-304-4424</a></p></div>';
      box.querySelector('[data-more]').addEventListener('click', function (e) { e.preventDefault(); A._editing = true; draw(); });
      return;
    }
    box.innerHTML = '<p class="as-count"><b>' + have + ' of ' + need.length + '</b> photos we need' + (have === need.length ? '. That’s everything.' : '. The others help too.') + '</p>' +
      '<div class="as-slots">' + SHOTS.map(function (x) {
        var it = by[x[0]];
        return '<div class="as-slot' + (it ? ' has' : '') + '" data-slot="' + x[0] + '"><div class="as-img">' + (it ? '<img src="' + esc(it.url) + '" alt="' + esc(x[1]) + '">' : '<span>' + esc(x[1]) + '</span>') + '</div>' +
          '<p class="as-name">' + (it ? '&#10003; ' : '') + esc(x[1]) + (x[3] ? '' : ' <span class="muted">(if any)</span>') + '</p><p class="as-hint">' + esc(x[2]) + '</p>' +
          '<div class="as-btns"><label class="pill pill-sm">' + (it ? 'Retake' : 'Take photo') + '<input type="file" accept="image/*" capture="environment" hidden></label>' +
          '<label class="link">Album<input type="file" accept="image/*" hidden></label></div><p class="as-msg"></p></div>';
      }).join('') + '</div>' +
      (extra.length ? '<div class="as-extra">' + extra.map(function (p) { return '<img src="' + esc(p.url) + '" alt="Another photo">'; }).join('') + '</div>' : '') +
      '<p><label class="link">+ More photos<input type="file" accept="image/*" multiple data-extra hidden></label></p>' +
      '<label class="as-notes"><span>Anything we should know?</span><textarea rows="3" placeholder="For example: the gate is 36 inches, there are two steps down to the patio.">' + esc(A.notes) + '</textarea></label>' +
      '<div class="as-send"><button class="pill" type="button" data-send' + (have ? '' : ' disabled') + '>Send my photos to Shaun</button><p class="as-err" role="alert"></p></div>' +
      '<p class="muted as-small">Your photos go only to AquaZen and our delivery team, to plan your delivery.</p>';
    Array.prototype.forEach.call(box.querySelectorAll('input[type=file]'), function (inp) {
      inp.addEventListener('change', function () {
        var files = Array.prototype.slice.call(inp.files || []); if (!files.length) return;
        var slotEl = inp.closest('[data-slot]'), msg = slotEl ? slotEl.querySelector('.as-msg') : box.querySelector('.as-err');
        msg.textContent = 'Uploading…'; if (slotEl) slotEl.classList.add('busy');
        Promise.all(files.slice(0, 8).map(shrink)).then(function (photos) { return call({ photos: photos, slot: slotEl ? slotEl.dataset.slot : 'extra', notes: notesVal() }); })
          .then(function (j) { j._editing = A._editing; A = j; draw(); try { if (window.fbq) fbq('trackCustom', 'AssessPhoto'); } catch (e) {} })
          .catch(function (e) { msg.textContent = e.message; if (slotEl) slotEl.classList.remove('busy'); });
      });
    });
    box.querySelector('[data-send]').addEventListener('click', function () {
      var btn = this, er = box.querySelector('.as-err'); btn.disabled = true; btn.textContent = 'Sending…';
      call({ send: true, notes: notesVal() }).then(function (j) { A = j; A._editing = false; draw(); try { if (window.fbq) fbq('trackCustom', 'AssessSent'); } catch (e) {} })
        .catch(function (e) { er.textContent = e.message; btn.disabled = false; btn.textContent = 'Send my photos to Shaun'; });
    });
  }
  function notesVal() { var ta = box.querySelector('textarea'); return ta ? ta.value : (A && A.notes) || ''; }
})();
