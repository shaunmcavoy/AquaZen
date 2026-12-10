/* AquaZen delivery rating page (Dec 9, 2026): /review/?t=<token>&r=<stars tapped in the email>.
   Three ratings (professionalism, attitude, competency, 1 to 5) and notes, sent once to the portal function. */
(function () {
  'use strict';
  var $ = function (s) { return document.querySelector(s); };
  var q = new URLSearchParams(location.search), t = q.get('t') || '', first = Math.round(Number(q.get('r')) || 0);
  var URL_ = AZ.FN + '/review';
  var vals = {};
  function fail(msg) { $('#rvLoading').hidden = true; $('#rvError').hidden = false; $('#rvError').innerHTML = '<p>' + AZ.esc(msg) + '</p>'; }
  function paint(box) {
    var k = box.closest('.rvq').dataset.k, v = vals[k] || 0;
    Array.prototype.forEach.call(box.querySelectorAll('button'), function (b, i) {
      b.classList.toggle('on', i < v); b.setAttribute('aria-checked', String(i + 1 === v));
    });
  }
  Array.prototype.forEach.call(document.querySelectorAll('.rvstars'), function (box) {
    var k = box.closest('.rvq').dataset.k;
    box.innerHTML = [1, 2, 3, 4, 5].map(function (n) { return '<button type="button" role="radio" aria-checked="false" aria-label="' + n + ' star' + (n > 1 ? 's' : '') + '" data-n="' + n + '">&#9733;</button>'; }).join('');
    box.addEventListener('click', function (e) {
      var b = e.target.closest('button'); if (!b) return;
      vals[k] = Number(b.dataset.n); paint(box); $('#rvMsg').textContent = '';
    });
    // The stars they tapped in the email fill every question to start; they can change any of them.
    if (first >= 1 && first <= 5) { vals[k] = first; paint(box); }
  });
  fetch(URL_ + '?t=' + encodeURIComponent(t)).then(function (r) { return r.json(); }).then(function (d) {
    if (d.error) return fail(d.error);
    $('#rvLoading').hidden = true;
    if (d.first) $('#rvTitle').textContent = 'Thank you, ' + d.first + '. How did our delivery team do?';
    if (d.done) { $('#rvDone').hidden = false; return; }
    $('#rvForm').hidden = false;
  }).catch(function () { fail("We couldn't load this page. Please try again, or call or text Shaun at 236-304-4424."); });
  $('#rvForm').addEventListener('submit', function (e) {
    e.preventDefault();
    var missing = ['professionalism', 'attitude', 'competency'].filter(function (k) { return !vals[k]; });
    if (missing.length) { $('#rvMsg').textContent = 'Tap the stars for ' + missing.join(' and ') + ' first.'; return; }
    var btn = this.querySelector('button[type="submit"]'); btn.disabled = true; $('#rvMsg').textContent = 'Sending...';
    fetch(URL_, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ t: t, professionalism: vals.professionalism, attitude: vals.attitude, competency: vals.competency, notes: this.notes.value }) })
      .then(function (r) { return r.json(); }).then(function (d) {
        if (d.error && !/already/i.test(d.error)) { $('#rvMsg').textContent = d.error; btn.disabled = false; return; }
        $('#rvForm').hidden = true; $('#rvDone').hidden = false; window.scrollTo(0, 0);
      }).catch(function () { $('#rvMsg').textContent = "That didn't send. Please try again."; btn.disabled = false; });
  });
})();
