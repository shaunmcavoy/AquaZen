/* Drip email unsubscribe (Dec 10, 2026): /unsubscribe/?t=<customers.drip_token>. One tap, no sign-in. */
(function () {
  'use strict';
  var $ = function (s) { return document.querySelector(s); };
  var t = new URLSearchParams(location.search).get('t') || '';
  if (!/^[0-9a-f]{32}$/.test(t)) { $('#unCard').innerHTML = '<p>That link isn’t complete. Reply to the email and we’ll take you off the list.</p>'; return; }
  $('#unBtn').addEventListener('click', function () {
    var b = this; b.disabled = true; $('#unMsg').textContent = 'One moment...';
    AZ.api('drip-unsub', { t: t }).then(function () {
      $('#unTitle').textContent = 'Done. No more of these emails.';
      $('#unLead').textContent = 'Thanks for letting us know. If you ever want to talk hot tubs, we’re here.';
      $('#unCard').hidden = true;
    }).catch(function (err) { $('#unMsg').textContent = err.message; b.disabled = false; });
  });
})();
