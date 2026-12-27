(function () {
  var sb = AZ.sb, me = null, current = null, filter = 'open', pad = null;
  var $ = function (s, r) { return (r || document).querySelector(s); };
  var $$ = function (s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); };
  var form = $('#saleForm');
  var CUST = ['name', 'email', 'cell', 'heard_about', 'address', 'city_pc'];
  // Product fields (category, model, make, electrical, prices) are handled by the product picker below.
  var SALE = ['sale_date', 'est_delivery', 'shell_colour', 'siding', 'water_care', 'stereo', 'starter_kit', 'steps', 'lifter', 'spa_cover', 'other', 'notes', 'payment_type', 'pay_methods', 'balance_method', 'coupon', 'promo_code'];
  var WATER = ['shell_colour', 'siding', 'water_care', 'stereo', 'starter_kit', 'steps', 'lifter', 'spa_cover'];
  var MONEY = ['delivery_fee', 'deposit'];
  var TAX = 0.12; // BC: GST 5% + PST 7%

  // ---------- Product picker: category first, then the models in it ----------
  var P = window.AZ_PRODUCTS || {};
  var prodType = $('#prodType'), prodModel = $('#prodModel'), prodOther = $('#prodModelOther'), prodMake = $('#prodMake');
  var addonModel = $('#addonModel'), addonOther = $('#addonModelOther'), addonMake = $('#addonMake');
  function modelOptions(type, none) {
    var cat = P[type]; if (!cat) return '';
    return '<option value="">' + none + '</option>' + cat.groups.map(function (g) {
      var o = g.items.map(function (it) { return '<option value="' + AZ.esc(it.n) + '">' + AZ.esc(it.n) + '</option>'; }).join('');
      return g.name ? '<optgroup label="' + AZ.esc(g.name) + '">' + o + '</optgroup>' : o;
    }).join('') + '<option value="__other">Other model (type it in)...</option>';
  }
  function setModelSel(sel, other, v) {
    var listed = !v || !!$('option[value="' + CSS.escape(v) + '"]', sel);
    sel.value = listed ? (v || '') : '__other';
    other.hidden = listed; other.value = listed ? '' : v;
  }
  function modelVal(sel, other) { return sel.value === '__other' ? (other.value.trim() || null) : (sel.value || null); }
  function applyType(keepModel) {
    var t = prodType.value, cat = P[t] || {}, sauna = t === 'sauna';
    var prev = keepModel ? modelVal(prodModel, prodOther) : null;
    prodModel.innerHTML = modelOptions(t, 'Choose a ' + AZ.NOUN[t] + '...');
    setModelSel(prodModel, prodOther, prev);
    if (!keepModel || !prodMake.value) prodMake.value = cat.make || '';
    $$('#saleForm .water').forEach(function (l) { l.hidden = sauna; });
    $$('#saleForm .saunaonly').forEach(function (l) { l.hidden = !sauna; });
    $('#addonCard').hidden = true; // AquaZen doesn't sell saunas
    $('#mainPriceLabel .lbl').textContent = sauna ? 'Sauna price' : AZ.cap(AZ.NOUN[t]) + ' value';
    $('#addonPriceLabel').hidden = true;
    sums();
  }
  addonModel.innerHTML = modelOptions('sauna', 'No sauna');
  prodType.addEventListener('change', function () { applyType(false); });
  [[prodModel, prodOther], [addonModel, addonOther]].forEach(function (p) {
    p[0].addEventListener('change', function () { p[1].hidden = p[0].value !== '__other'; if (!p[1].hidden) p[1].focus(); });
  });
  addonModel.addEventListener('change', function () { if (addonModel.value && !addonMake.value) addonMake.value = ''; });

  function num(v) { var n = parseFloat(v); return isFinite(n) ? n : 0; }
  function sums() {
    var tub = num(form.hot_tub_value.value), sauna = prodType.value === 'sauna' ? 0 : num(form.sauna_total.value), del = num(form.delivery_fee.value), ex = extrasTotal();
    var sub = tub + sauna + ex + del, tax = Math.round(sub * TAX * 100) / 100, tot = Math.round((sub + tax) * 100) / 100;
    var full = form.payment_type.value === 'full';
    // Paid in full: the amount due on signing is the whole total, so the deposit box follows it.
    if (full) form.deposit.value = tot ? tot.toFixed(2) : '';
    form.deposit.readOnly = full;
    form.deposit.closest('label').firstChild.textContent = full ? 'Amount due on signing' : 'Paid online on signing';
    $('#balanceMethodLabel').hidden = full;
    var dep = num(form.deposit.value);
    $('#sums').innerHTML = [['Products', tub + sauna]].concat(ex ? [['Add-ons', ex]] : []).concat([['Delivery', del], ['Subtotal', sub], ['GST 5% + PST 7%', tax], ['Total', tot, 1], [full ? 'Paid in full' : 'Paid online on signing', dep], ['Balance' + (full ? '' : ' (' + ({ cash: 'cash', cheque: 'cheque', financing: 'financing' }[form.balance_method.value] || 'before delivery') + ')'), tot - dep, 1]])
      .map(function (r) { return '<div' + (r[2] ? ' class="strong"' : '') + '><dt>' + r[0] + '</dt><dd>' + AZ.money(r[1]) + '</dd></div>'; }).join('');
    deal();
  }
  MONEY.forEach(function (k) { form[k].addEventListener('input', sums); });
  form.payment_type.addEventListener('change', sums);
  ['hot_tub_value', 'sauna_total'].forEach(function (k) { form[k].addEventListener('input', sums); });
  form.balance_method.addEventListener('change', sums);


  // ---------- Deal builder: add-ons, MSRP and Zen price, GP and commission, the hidden floor ----------
  // Salespeople only ever get sales cost (true cost + pad) through sales_catalogue()/sales_addons().
  var cat = null, extrasCat = [], dealSet = { commission_pct: 25 }, floorAt = null, floorTimer = null, snap = null;
  var isDelivery = function (a) { return /deliver/i.test(a.name); };
  function loadDealData() {
    if (cat) return Promise.resolve();
    return Promise.all([sb.rpc('sales_catalogue'), sb.rpc('sales_addons'), sb.rpc('pricing_settings')]).then(function (r) {
      cat = r[0].data || []; extrasCat = r[1].data || []; if (r[2].data) dealSet = r[2].data;
    });
  }
  function catItem() {
    var m = (modelVal(prodModel, prodOther) || '').toLowerCase();
    return (cat || []).filter(function (c) { return c.product_type === prodType.value && c.model.toLowerCase() === m; })[0] || null;
  }
  // Add-ons, delivery included, are all extras on the sale. Each can be at its regular price, discounted, or included free.
  // Older sales kept delivery in delivery_fee; those are shown as the Delivery add-on and moved over on the next save.
  function drawExtras(saved, legacyDelivery) {
    var by = {}; (saved || []).forEach(function (x) { by[x.id] = x; });
    var list = extrasCat.slice();
    (saved || []).forEach(function (x) { if (!list.some(function (a) { return a.id === x.id; })) list.push({ id: x.id, name: x.name, sale_price: x.list != null ? x.list : x.price, sales_cost: 0 }); });
    $('#extrasList').innerHTML = list.length ? list.map(function (a) {
      var legacy = isDelivery(a) && !by[a.id] && legacyDelivery > 0;
      var on = !!by[a.id] || legacy, price = by[a.id] ? by[a.id].price : legacy ? legacyDelivery : a.sale_price;
      return '<div class="extra' + (on ? ' on' : '') + '" data-xrow="' + a.id + '" data-list="' + (a.sale_price == null ? '' : a.sale_price) + '">' +
        '<label class="xpick"><input type="checkbox" data-x="' + a.id + '"' + (on ? ' checked' : '') + '><span class="xname">' + AZ.esc(a.name) + '</span></label>' +
        '<span class="xprice">$<input type="number" min="0" step="0.01" inputmode="decimal" data-xp="' + a.id + '" value="' + (price == null ? '' : price) + '" aria-label="Price for ' + AZ.esc(a.name) + '"></span>' +
        '<button type="button" class="xfree" data-xfree="' + a.id + '">Included</button>' +
        '<span class="xnote"></span></div>';
    }).join('') : '<p class="muted small">No add-ons set up yet. An admin can add them in Products.</p>';
    $$('#extrasList .extra').forEach(noteFor);
    var hasDel = extrasCat.some(isDelivery);
    form.delivery_fee.closest('label').hidden = hasDel;
    if (hasDel) form.delivery_fee.value = '';
  }
  // Under each add-on: "Included" when it's free, or the regular price when it's discounted.
  function noteFor(row) {
    var list = num(row.dataset.list), p = row.querySelector('[data-xp]'), on = row.querySelector('[data-x]').checked, v = p.value.trim() === '' ? list : num(p.value);
    var note = row.querySelector('.xnote');
    note.textContent = !on ? (list ? 'Regular ' + AZ.money(list) : '') : v === 0 ? 'Included at no charge' + (list ? ' (a ' + AZ.money(list) + ' value)' : '') : list && v < list ? 'Discounted from ' + AZ.money(list) : '';
    row.classList.toggle('free', on && v === 0);
  }
  function extraFor(id) { return extrasCat.filter(function (a) { return a.id === id; })[0]; }
  function chosenExtras() {
    return $$('#extrasList input[data-x]').filter(function (c) { return c.checked; }).map(function (c) {
      var row = c.closest('.extra'), a = extraFor(c.dataset.x) || { id: c.dataset.x, name: row.querySelector('.xname').textContent, sales_cost: 0 };
      return { id: a.id, name: a.name, price: num(row.querySelector('[data-xp]').value), sales_cost: num(a.sales_cost) };
    });
  }
  function extrasTotal() { return chosenExtras().reduce(function (t, x) { return t + x.price; }, 0); }
  $('#extrasList').addEventListener('change', function (e) {
    var row = e.target.closest('.extra'); if (!row) return;
    var box = row.querySelector('[data-x]');
    if (e.target.dataset.xp && !box.checked) box.checked = true;
    if (e.target.dataset.x && box.checked && row.querySelector('[data-xp]').value.trim() === '') row.querySelector('[data-xp]').value = row.dataset.list;
    row.classList.toggle('on', box.checked); noteFor(row); sums();
  });
  $('#extrasList').addEventListener('input', function (e) { var row = e.target.closest('.extra'); if (row && e.target.dataset.xp) { noteFor(row); sums(); } });
  $('#extrasList').addEventListener('click', function (e) {
    var b = e.target.closest('[data-xfree]'); if (!b) return;
    var row = b.closest('.extra'), box = row.querySelector('[data-x]'), p = row.querySelector('[data-xp]');
    if (box.checked && num(p.value) === 0) { p.value = row.dataset.list; } else { box.checked = true; p.value = 0; }
    row.classList.toggle('on', box.checked); noteFor(row); sums();
  });
  function dealPrice() {
    var c = catItem(), el = $('#dealPrice');
    if (!c || (!c.msrp && !c.zen_price)) { el.hidden = true; return; }
    var save = c.msrp && c.zen_price ? c.msrp - c.zen_price : 0;
    el.innerHTML = (c.msrp ? '<span>MSRP <b>' + AZ.money(c.msrp) + '</b></span>' : '') + (c.zen_price ? '<span>Zen price <b>' + AZ.money(c.zen_price) + '</b></span>' : '') + (save > 0 ? '<span>They save <b>' + AZ.money(save) + '</b></span>' : '') +
      (c.zen_price && num(form.hot_tub_value.value) !== +c.zen_price && !form.hot_tub_value.disabled ? '<button type="button" class="linkbtn" id="useZen">Use the Zen price</button>' : '');
    el.hidden = false;
  }
  $('#dealPrice').addEventListener('click', function (e) { if (e.target.id === 'useZen') { var c = catItem(); if (c) { form.hot_tub_value.value = c.zen_price; sums(); checkFloor(); } } });
  function checkFloor() {
    clearTimeout(floorTimer);
    var model = modelVal(prodModel, prodOther), price = num(form.hot_tub_value.value);
    if (!model || !price || form.hot_tub_value.disabled) { floorAt = null; showFloor(); return; }
    floorTimer = setTimeout(function () {
      sb.rpc('price_floor', { p_type: prodType.value, p_model: model, p_price: price }).then(function (r) { floorAt = r.data || null; showFloor(); });
    }, 350);
  }
  function showFloor() {
    var w = $('#floorWarn'), admin = me && me.profile.role === 'admin';
    if (floorAt) {
      w.innerHTML = 'That’s below what we can sell the ' + AZ.esc(modelVal(prodModel, prodOther)) + ' for. The lowest price is <b>' + AZ.money(floorAt) + '</b>.' + (admin ? ' As an admin you can still save it.' : '');
      w.hidden = false;
    } else w.hidden = true;
    $('#saveBtn').disabled = !!floorAt && !admin;
  }
  function deal() {
    var p = $('#dealPanel'); if (!p || !cat) return;
    if (current && current.status && current.status !== 'draft') { drawSnap(); return; }
    var c = catItem(), price = num(form.hot_tub_value.value);
    dealPrice();
    if (!c || !price) { p.hidden = true; return; }
    var ex = chosenExtras(), rev = price, sc = num(c.sales_cost);
    ex.forEach(function (x) { rev += x.price; sc += x.sales_cost; });
    // No commission when an admin is the salesperson on the deal (the database does the same).
    var selfSold = me && me.profile.role === 'admin' && (!current || !current.salesperson_id || current.salesperson_id === me.user.id);
    var gp = rev - sc, comm = gp > 0 && !selfSold ? gp * dealSet.commission_pct / 100 : 0;
    var html = '<div><span>Deal GP</span><b class="' + (gp < 0 ? 'neg' : '') + '">' + AZ.money(gp) + '</b><small>' + (rev ? (Math.round(gp / rev * 1000) / 10) + '% of ' + AZ.money(rev) : '') + '</small></div>' +
      (selfSold ? '<div class="you"><span>Commission</span><b>$0.00</b><small>You\u2019re selling this one yourself, so there\u2019s no commission to pay</small></div>'
        : '<div class="you"><span>Your commission (' + dealSet.commission_pct + '% of GP)</span><b>' + AZ.money(comm) + '</b><small>Paid when the deal is paid in full</small></div>');
    p.innerHTML = html; p.hidden = false;
    if (me && me.profile.role === 'admin') adminProfit(c, ex, rev, comm);
  }
  function adminProfit(c, ex, rev, comm) {
    // Admins only: what we really keep, from true costs (product_costs and addons are admin-only tables).
    Promise.all([getCostList(), sb.from('addons').select('id,cost'), sb.from('product_lines').select('id,pad')]).then(function (r) {
      var pc = (r[0] || []).filter(function (x) { return x.id === c.id; })[0]; if (!pc) return;
      var ac = {}; (r[1].data || []).forEach(function (a) { ac[a.id] = num(a.cost); });
      var ln = (r[2].data || []).filter(function (l) { return l.id === pc.line_id; })[0], pad = pc.pad != null ? num(pc.pad) : ln ? num(ln.pad) : 0;
      var trueCost = num(pc.cost) + ex.reduce(function (t, x) { return t + (ac[x.id] || 0); }, 0);
      var before = rev - trueCost, keep = before - comm, box = $('#dealPanel'), pc2 = function (x) { return rev ? ' <em>' + (Math.round(x / rev * 1000) / 10) + '%</em>' : ''; };
      $$('.admin', box).forEach(function (x) { x.remove(); });
      box.insertAdjacentHTML('beforeend', '<div class="admin"><span>Your profit before commission (admins only)</span><b class="' + (before < 0 ? 'neg' : '') + '">' + AZ.money(before) + pc2(before) + '</b><small>Price less true cost. The ' + AZ.money(pad) + ' pad is yours, it only lowers the salesperson\u2019s GP.</small></div>' +
        '<div class="admin"><span>Your profit after commission</span><b class="' + (keep < 0 ? 'neg' : '') + '">' + AZ.money(keep) + pc2(keep) + '</b><small>After true cost ' + AZ.money(trueCost) + ' and commission ' + AZ.money(comm) + '.</small></div>');
    });
  }
  function drawSnap() {
    var p = $('#dealPanel');
    if (!snap) { p.hidden = true; return; }
    p.innerHTML = '<div><span>Deal GP (locked at signing)</span><b>' + AZ.money(snap.deal_gp) + '</b></div><div class="you"><span>Commission (' + num(snap.commission_pct) + '%)</span><b>' + AZ.money(snap.commission) + '</b><small>' + (snap.commission_paid_at ? 'Paid ' + AZ.date(snap.commission_paid_at) : 'Paid when the deal is paid in full') + '</small></div>';
    p.hidden = false;
  }
  form.hot_tub_value.addEventListener('input', checkFloor);
  prodModel.addEventListener('change', function () {
    var c = catItem(); if (c && c.zen_price && !num(form.hot_tub_value.value)) form.hot_tub_value.value = c.zen_price;
    sums(); checkFloor();
  });
  prodOther.addEventListener('input', function () { sums(); checkFloor(); });
  prodType.addEventListener('change', function () { floorAt = null; showFloor(); });

  // ---------- Menu ----------
  // Keep in step with MENU_DEFAULTS / MENU_ALLOWED in supabase/functions/portal/index.ts and has_menu() in 011_menu_access.sql.
  var GROUPS = [
    { key: 'selling', label: 'Selling' },
    { key: 'after', label: 'Delivery & service' },
    { key: 'marketing', label: 'Marketing' },
    { key: 'business', label: 'Business' }
  ];
  var MENUS = [
    { key: 'customers', group: 'selling', label: 'Customers', hint: 'Leads and customers, and where each one is at' },
    { key: 'sales', group: 'selling', label: 'Sales', hint: 'Every deal, from draft to delivered' },
    { key: 'new', group: 'selling', label: 'New sale', hint: 'Write up a deal and get it signed' },
    { key: 'deliveries', group: 'after', label: 'Deliveries', hint: 'What is going out, serial numbers and photos' },
    { key: 'service', group: 'after', label: 'Service', hint: 'Owner service requests' },
    { key: 'resources', group: 'after', label: 'Documents', hint: 'The AquaSolus book and owner guides' },
    { key: 'ads', group: 'marketing', label: 'Ad studio', hint: 'Make ads and send them to Facebook and Instagram' },
    { key: 'adresults', group: 'marketing', label: 'Ad results', hint: 'Spend, leads and sales from ads, pause and budgets' },
    { key: 'noah', group: 'marketing', label: 'Noah', hint: 'Our Messenger and Instagram salesperson' },
    { key: 'marketplace', group: 'marketing', label: 'Marketplace kit', hint: 'Every model ready to post on Marketplace and in buy and sell groups' },
    { key: 'money', group: 'business', label: 'Financials', hint: 'Profit, commissions and what is owed', admin: true },
    { key: 'products', group: 'business', label: 'Products', hint: 'Costs, prices and add-ons', admin: true },
    { key: 'team', group: 'business', label: 'Team', hint: 'Invite people and choose what they see', admin: true }
  ];
  var MENU_DEFAULTS = { staff: ['customers', 'sales', 'new', 'deliveries', 'service', 'resources'], delivery: ['deliveries', 'resources'] };
  var MENU_ALLOWED = { admin: MENUS.map(function (m) { return m.key; }), staff: ['customers', 'sales', 'new', 'deliveries', 'service', 'resources', 'ads', 'adresults', 'noah', 'marketplace'], delivery: ['deliveries', 'service', 'resources'] };
  function menusFor(p) {
    if (p.role === 'admin' && !p.menus) return MENUS.map(function (m) { return m.key; });
    var allowed = MENU_ALLOWED[p.role] || [];
    return (p.menus || MENU_DEFAULTS[p.role] || []).filter(function (k) { return allowed.indexOf(k) >= 0; });
  }
  function can(key) { return menusFor(me.profile).indexOf(key) >= 0; }
  // ---------- Rooms (Dec 9, 2026, Shaun: "like rooms in a house") ----------
  // The front hall shows one big tile per room. Inside a room you only see that room, with "All rooms" to go back.
  var STRIPE = ['#c93533', '#f78800', '#f0bf33', '#6eaa8f', '#347c6e'];
  var ROOMS = [
    { key: 'customers', label: 'Customers', img: 'rooms/customers', say: 'Leads and customers' },
    { key: 'sales', label: 'Sales', img: 'rooms/sales', say: 'Every deal, draft to delivered', also: ['new'] },
    { key: 'deliveries', label: 'Deliveries', img: 'rooms/deliveries', say: 'What is going out' },
    { key: 'service', label: 'Service', img: 'rooms/service', say: 'Owner service requests' },
    { key: 'adsroom', label: 'Ads', img: 'rooms/ads', say: 'Results, the studio and Marketplace', doors: ['adresults', 'ads', 'marketplace'] },
    { key: 'noah', label: 'Noah', img: 'rooms/noah', say: 'Our AI salesperson and assistant' },
    { key: 'money', label: 'Financials', img: 'rooms/money', say: 'Profit, commissions, what is owed' },
    { key: 'products', label: 'Products', img: 'rooms/products', say: 'Costs, prices and add-ons' },
    { key: 'team', label: 'Team', img: 'rooms/team', say: 'Who works here and what they see' },
    { key: 'resources', label: 'Documents', img: 'rooms/documents', say: 'The AquaSolus book and guides' }
  ];
  var DOORS = {
    adresults: { label: 'Ad results', img: 'sunset-lawn', say: 'What the ads spent, who came and who bought. Pause or change budgets.' },
    ads: { label: 'Ad studio', img: 'evening-deck', say: 'Make a new ad and send it to Facebook and Instagram.' },
    marketplace: { label: 'Marketplace kit', img: 'garden-deck', say: 'Every hot tub ready to post on Marketplace and in buy and sell groups.' }
  };
  function roomOpen(r) { return r.doors ? r.doors.some(can) : can(r.key) || (r.also || []).some(can); }
  function myRooms() { return ROOMS.filter(roomOpen); }
  function roomOf(view) {
    if (view === 'sale' || view === 'new') return 'sales';
    if (view === 'customer') return 'customers';
    if (DOORS[view]) return 'adsroom';
    return view;
  }
  function imgUrl(k) { return k.indexOf('/') >= 0 ? '/assets/img/' + k + '.jpg' : '/assets/img/ads/lib/t/' + k + '.jpg'; }
  function buildRooms() {
    var rs = myRooms();
    $('#roomGrid').innerHTML = rs.map(function (r, i) {
      var c = STRIPE[i % STRIPE.length], first = r.key === 'sales' && !can('sales') ? 'new' : r.key;
      return '<a class="room" href="#' + first + '" style="--rc:' + c + '"><span class="room-img"><img src="' + imgUrl(r.img) + '" alt="" loading="lazy"></span>' +
        '<span class="room-body"><b>' + r.label + '</b><span class="room-count" data-count="' + r.key + '">' + r.say + '</span></span></a>';
    }).join('');
    $('#adsDoors').innerHTML = ['adresults', 'ads', 'marketplace'].filter(can).map(function (k, i) {
      var d = DOORS[k];
      return '<a class="door" href="#' + k + '" style="--rc:' + STRIPE[(i + 3) % STRIPE.length] + '"><span class="room-img"><img src="' + imgUrl(d.img) + '" alt="" loading="lazy"></span><span class="room-body"><b>' + d.label + '</b><span>' + d.say + '</span></span></a>';
    }).join('');
    roomCounts();
    myAccess();
  }
  function setCount(k, txt) { var el = $('[data-count="' + k + '"]'); if (el && txt) { el.textContent = txt; el.classList.add('live'); } }
  function plural(n, one, many) { return n + ' ' + (n === 1 ? one : many); }
  function roomCounts() {
    var week = new Date(Date.now() - 7 * 864e5).toISOString();
    if (can('customers')) sb.from('customers').select('id', { count: 'exact', head: true }).gte('created_at', week).then(function (r) { if (r.count != null) setCount('customers', r.count ? plural(r.count, 'new lead', 'new leads') + ' this week' : 'No new leads this week'); });
    if (can('sales')) sb.from('sales').select('id', { count: 'exact', head: true }).in('status', ['draft', 'awaiting_customer']).then(function (r) { if (r.count != null) setCount('sales', r.count ? plural(r.count, 'deal', 'deals') + ' not signed yet' : 'Nothing waiting to sign'); });
    if (can('deliveries')) sb.from('sales').select('id', { count: 'exact', head: true }).in('status', ['deposit_paid', 'delivery_scheduled']).then(function (r) { if (r.count != null) setCount('deliveries', r.count ? plural(r.count, 'hot tub', 'hot tubs') + ' to deliver' : 'Nothing to deliver'); });
    if (me.profile.role === 'delivery') AZ.api('my-ratings', {}).then(function (r) { var sm = r.summary || {}; setCount('deliveries', sm.delivered + ' delivered' + (sm.overall ? ' · ' + (Math.round(sm.overall * 10) / 10).toFixed(1) + ' stars' : '')); }).catch(function () {});
    if (can('service')) AZ.api('service-list', {}).then(function (r) { var n = (r.requests || []).filter(function (x) { return x.status !== 'done'; }).length; setCount('service', n ? plural(n, 'open request', 'open requests') : 'All clear'); }).catch(function () {});
  }
  function hello() {
    var h = new Date().getHours(), first = (me.profile.full_name || '').split(' ')[0];
    return (h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening') + (first ? ', ' + first : '');
  }

  function firstMenu() { return myRooms().length ? 'home' : ''; }
  function closeMenus(except) {
    $$('.menu-group').forEach(function (g) { if (g !== except) { g.classList.remove('open'); var b = g.querySelector('.menu-btn'); if (b) b.setAttribute('aria-expanded', 'false'); } });
  }
  function buildMenu() {
    var mine = menusFor(me.profile), nav = $('#staffMenu');
    nav.innerHTML = GROUPS.map(function (g) {
      var items = MENUS.filter(function (m) { return m.group === g.key && mine.indexOf(m.key) >= 0; });
      if (!items.length) return '';
      if (items.length === 1) return '<div class="menu-group single"><a class="menu-btn" href="#' + items[0].key + '" data-tab="' + items[0].key + '">' + items[0].label + '</a></div>';
      return '<div class="menu-group"><button class="menu-btn" type="button" aria-expanded="false" aria-haspopup="true">' + g.label + ' <span aria-hidden="true">&#9662;</span></button>' +
        '<div class="menu-pop">' + items.map(function (m) { return '<a href="#' + m.key + '" data-tab="' + m.key + '"><b>' + m.label + '</b><span>' + m.hint + '</span></a>'; }).join('') + '</div></div>';
    }).join('');
    $$('.menu-group:not(.single) .menu-btn').forEach(function (b) {
      b.addEventListener('click', function (e) {
        e.stopPropagation();
        var g = b.parentNode, open = !g.classList.contains('open');
        closeMenus(g); g.classList.toggle('open', open); b.setAttribute('aria-expanded', open ? 'true' : 'false');
      });
    });
    document.addEventListener('click', function (e) { if (!e.target.closest('.menu-group')) closeMenus(); });
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape') closeMenus(); });
  }

  function show(view) {
    $$('.view').forEach(function (v) { v.hidden = v.id !== 'view-' + view; });
    $$('.tabs a').forEach(function (a) { a.removeAttribute('aria-current'); });
    var tab = view === 'sale' ? (current && current.id ? 'sales' : 'new') : view === 'customer' ? 'customers' : view;
    var t = $('.tabs a[data-tab="' + tab + '"]'); if (t) t.setAttribute('aria-current', 'page');
    $$('.menu-group').forEach(function (g) { g.classList.toggle('is-current', !!g.querySelector('[data-tab="' + tab + '"]')); });
    closeMenus();
    $('#staffTitle').textContent = { home: 'Where to?', adsroom: 'Ads', sales: 'Sales', sale: current && current.id ? 'Sale #' + current.number : 'New sale', team: 'Team', products: 'Products', deliveries: 'Deliveries', service: 'Service', resources: 'Documents', money: 'Financials', ads: 'Ad studio', adresults: 'Ad results', noah: 'Noah', marketplace: 'Marketplace kit', customers: 'Customers', customer: 'Customer', none: 'Nothing here yet' }[view] || 'Sales';
    var room = roomOf(view);
    var hb = $('#homeBtn');
    hb.hidden = view === 'home' || view === 'none' || myRooms().length < 2;
    // Inside something in a room, the button goes back to that room; in a room, back to all rooms.
    var up = DOORS[view] ? ['adsroom', 'Ads'] : view === 'customer' ? ['customers', 'Customers'] : view === 'sale' && can('sales') ? ['sales', 'Sales'] : ['home', 'All rooms'];
    hb.href = '#' + up[0];
    hb.innerHTML = '<span aria-hidden="true">&larr;</span> ' + up[1];
    $('#staffEyebrow').textContent = view === 'home' ? hello() : (DOORS[view] ? 'Ads' : 'AquaZen back office');
    document.body.dataset.room = room;
    window.scrollTo(0, 0);
  }

  // Which menu a hash belongs to, so people only open what they've been given.
  function menuOf(h) {
    if (h === 'home' || h === 'adsroom') return h;
    if (h === 'new' || h.indexOf('new-c-') === 0) return 'new';
    if (h === 'lead' || h.indexOf('cust-') === 0) return 'customers';
    if (h.indexOf('sale-') === 0) return 'sales';
    return MENUS.some(function (m) { return m.key === h; }) ? h : 'sales';
  }
  function route() {
    var h = location.hash.slice(1) || firstMenu();
    // Opening a sale from Customers or Deliveries is fine as long as they have one of those menus.
    var key = menuOf(h), ok = key === 'home' ? myRooms().length > 0 : key === 'adsroom' ? DOORS && ['adresults', 'ads', 'marketplace'].some(can) : can(key) || (key === 'sales' && h.indexOf('sale-') === 0 && (can('customers') || can('new')));
    if (!ok) { var f = firstMenu(); if (f && f !== h) location.hash = f; else show('none'); return; }
    if (h === 'home') { show('home'); roomCounts(); }
    else if (h === 'adsroom') { show('adsroom'); }
    else if (h === 'deliveries') { show('deliveries'); loadDeliveries(); }
    else if (h === 'resources') { show('resources'); imgOpen(false); loadDocs(); }
    else if (h === 'service') { show('service'); loadService(); }
    else if (h === 'team') { show('team'); loadTeam(); loadQb(); }
    else if (h === 'products') { show('products'); loadProducts(); }
    else if (h === 'money') { show('money'); loadMoney(); }
    else if (h === 'ads') { show('ads'); if (window.AZAds) window.AZAds.open(); }
    else if (h === 'adresults') { show('adresults'); if (window.AZAdResults) window.AZAdResults.open(); }
    else if (h === 'noah') { show('noah'); if (window.AZNoah) window.AZNoah.open(); }
    else if (h === 'marketplace') { show('marketplace'); if (window.AZMp) window.AZMp.open(); }
    else if (h === 'new') { openSale(null); }
    else if (h.indexOf('new-c-') === 0) { openSale(null, h.slice(6)); }
    else if (h === 'customers') { show('customers'); loadCustomers(); }
    else if (h === 'lead') { openCustomer(null); }
    else if (h.indexOf('cust-') === 0) { openCustomer(h.slice(5)); }
    else if (h.indexOf('sale-') === 0) { openSale(h.slice(5)); }
    else { show('sales'); loadSales(); }
  }

  // ---------- List ----------
  function loadSales() {
    var q = sb.from('sales').select('id,number,status,total,hot_tub_value,sauna_total,extras_total,delivery_fee,product_type,tub_model,sauna_model,updated_at,salesperson_id,customers(name),profiles!sales_salesperson_id_fkey(full_name,email)').order('updated_at', { ascending: false }).limit(200);
    if (filter === 'open') q = q.in('status', ['draft', 'awaiting_customer', 'signed', 'deposit_paid', 'delivery_scheduled']);
    else if (filter !== 'all') q = q.eq('status', filter);
    q.then(function (r) {
      var rows = r.data || [], isAdmin = me.profile.role === 'admin';
      $('#saleRows').innerHTML = rows.length ? rows.map(function (s) {
        var what = AZ.what(s) || 'No hot tub chosen yet';
        var rep = s.profiles ? (s.profiles.full_name || s.profiles.email) : '';
        return '<article class="xcard" data-id="' + s.id + '" data-n="' + s.number + '" tabindex="0">' +
          (isAdmin ? '<span class="selcol"><input type="checkbox" class="sel" aria-label="Select sale #' + s.number + '"></span>' : '') +
          '<div class="xcard-top"><h3>' + AZ.esc((s.customers && s.customers.name) || 'No customer yet') + '</h3>' + AZ.pill(s.status) + '</div>' +
          '<p class="xcard-what">' + AZ.esc(what) + '</p>' +
          '<div class="xcard-nums"><span><small>Total</small><b>' + AZ.money(s.total) + '</b></span>' +
          (isAdmin && SIGNED.indexOf(s.status) >= 0 ? '<span><small>Profit</small><b data-profit="' + s.id + '">-</b></span><span><small>Margin</small><b data-margin="' + s.id + '">-</b></span>' : '') + '</div>' +
          '<p class="xcard-meta">Sale #' + s.number + (rep ? ' · ' + AZ.esc(rep) : '') + ' · updated ' + AZ.date(s.updated_at) + '</p></article>';
      }).join('') : '<div class="emptycard"><h3>No sales here yet</h3><p>Start one and it will show up here.</p><a class="btn btn-gold" href="#new">New sale</a></div>';
      $('#selAll').checked = false; updateBulk();
      if (isAdmin) listProfits(rows);
    });
  }
  $('#saleRows').addEventListener('click', function (e) {
    if (e.target.closest('.selcol')) { if (!e.target.matches('input')) { var cb = e.target.closest('.selcol').querySelector('input'); cb.checked = !cb.checked; } updateBulk(); return; }
    var tr = e.target.closest('[data-id]'); if (tr) location.hash = 'sale-' + tr.dataset.id;
  });

  // ---------- Bulk delete (admins) ----------
  function selected() { return $$('#saleRows .sel:checked').map(function (cb) { return cb.closest('[data-id]'); }); }
  function updateBulk() {
    var n = selected().length, b = $('#bulkDelete');
    $('#bulkBar').hidden = me.profile.role !== 'admin' || !n;
    $('#bulkCount').textContent = n + (n === 1 ? ' sale selected' : ' sales selected');
    b.dataset.confirm = ''; b.textContent = 'Delete selected'; $('#bulkMsg').textContent = '';
  }
  $('#pickToggle').addEventListener('click', function () {
    var on = !$('#view-sales').classList.contains('picking');
    $('#view-sales').classList.toggle('picking', on); this.textContent = on ? 'Done' : 'Delete some sales';
    if (!on) { $('#selAll').checked = false; $$('#saleRows .sel').forEach(function (cb) { cb.checked = false; }); updateBulk(); }
  });
  $('#selAll').addEventListener('change', function () { var on = this.checked; $$('#saleRows .sel').forEach(function (cb) { cb.checked = on; }); updateBulk(); });
  $('#bulkClear').addEventListener('click', function () { $('#selAll').checked = false; $$('#saleRows .sel').forEach(function (cb) { cb.checked = false; }); updateBulk(); });
  $('#bulkDelete').addEventListener('click', function () {
    var b = this, rows = selected(); if (!rows.length) return;
    var nums = rows.map(function (tr) { return '#' + tr.dataset.n; }).join(', ');
    if (b.dataset.confirm !== '1') {
      b.dataset.confirm = '1'; b.textContent = 'Tap again to delete ' + nums + ' for good';
      setTimeout(function () { if (b.dataset.confirm === '1') { b.dataset.confirm = ''; b.textContent = 'Delete selected'; } }, 6000); return;
    }
    b.disabled = true; $('#bulkMsg').textContent = 'Deleting...';
    AZ.api('sale-delete', { sale_ids: rows.map(function (tr) { return tr.dataset.id; }) })
      .then(function (r) { AZ.toast(r.deleted === 1 ? 'Sale deleted' : r.deleted + ' sales deleted'); loadSales(); })
      .catch(function (err) { $('#bulkMsg').textContent = err.message; })
      .finally(function () { b.disabled = false; });
  });
  $('#saleRows').addEventListener('keydown', function (e) { if (e.target.matches('input')) return; var tr = e.target.closest('[data-id]'); if (tr && e.key === 'Enter') location.hash = 'sale-' + tr.dataset.id; });
  $$('.filters .chip').forEach(function (c) {
    c.addEventListener('click', function () {
      $$('.filters .chip').forEach(function (x) { x.setAttribute('aria-pressed', 'false'); }); c.setAttribute('aria-pressed', 'true');
      filter = c.dataset.st; loadSales();
    });
  });

  // ---------- Editor ----------
  function fill(s, c) {
    CUST.forEach(function (k) { form['c_' + k].value = (c && c[k]) || ''; });
    SALE.forEach(function (k) { if (form[k]) form[k].value = (s && s[k] != null) ? s[k] : ''; });
    MONEY.forEach(function (k) { form[k].value = s && Number(s[k]) ? s[k] : ''; });
    var t = (s && s.product_type) || 'hot_tub', sauna = t === 'sauna';
    prodType.value = t; prodMake.value = ''; applyType(false);
    setModelSel(prodModel, prodOther, s ? (sauna ? s.sauna_model : s.tub_model) : null);
    prodMake.value = s ? ((sauna ? s.sauna_make : s.tub_make) || (P[t] || {}).make || '') : (P[t] || {}).make || '';
    $('#mainElectrical').value = s && sauna ? (s.sauna_electrical || '') : '';
    var mainPrice = s ? Number(sauna ? s.sauna_total : s.hot_tub_value) : 0;
    form.hot_tub_value.value = mainPrice ? mainPrice : '';
    setModelSel(addonModel, addonOther, s && !sauna ? s.sauna_model : null);
    addonMake.value = s && !sauna ? (s.sauna_make || '') : '';
    $('#addonElectrical').value = s && !sauna ? (s.sauna_electrical || '') : '';
    form.sauna_total.value = s && !sauna && Number(s.sauna_total) ? s.sauna_total : '';
    if (!s) { form.sale_date.value = new Date().toISOString().slice(0, 10); form.payment_type.value = 'full'; form.pay_methods.value = 'both'; }
    if (!form.balance_method.value) form.balance_method.value = 'before_delivery';
    floorAt = null; snap = null;
    loadDealData().then(function () {
      drawExtras(s && s.extras, s ? Number(s.delivery_fee) : 0);
      if (s && s.id && s.status !== 'draft') sb.from('sale_deal').select('*').eq('sale_id', s.id).maybeSingle().then(function (r) { snap = r.data; deal(); });
      if ($('#saveBtn').hidden) $$('#extrasList input,#extrasList button').forEach(function (i) { i.disabled = true; });
      sums(); showFloor(); if (!s || s.status === 'draft') checkFloor();
    });
    sums();
  }
  function lock(locked) {
    $$('input,select,textarea', form).forEach(function (el) { el.disabled = locked; });
    $('#saveBtn').hidden = locked; $('#deleteBtn').hidden = locked || !current || !current.id;
    $('#lockNote').hidden = !locked || (current && current.status !== 'awaiting_customer');
  }
  var newForCustomer = null; // starting a sale for an existing customer (a lead)
  function openSale(id, custId) {
    current = null; newForCustomer = null; form.querySelector('.formmsg').textContent = '';
    exitPresent();
    ['#signPanel', '#readyPanel', '#paperPanel', '#waitPanel', '#donePanel', '#accessPanel', '#eventsPanel', '#saleDanger', '#profitCard'].forEach(function (p) { $(p).hidden = true; });
    if (!id) {
      fill(null, null); lock(false); $('#saleHeading').textContent = 'New sale'; $('#saleStatus').innerHTML = ''; show('sale');
      if (custId) sb.from('customers').select('*').eq('id', custId).maybeSingle().then(function (r) {
        if (!r.data) return;
        newForCustomer = r.data;
        CUST.forEach(function (k) { form['c_' + k].value = r.data[k] || ''; });
        if (r.data.coupon && form.coupon && !form.coupon.value) form.coupon.value = r.data.coupon; // their $500 coupon carries onto the sale
        $('#saleHeading').textContent = 'New sale for ' + r.data.name;
      });
      return;
    }
    sb.from('sales').select('*, customers(*)').eq('id', id).maybeSingle().then(function (r) {
      if (!r.data) { AZ.toast("That sale wasn't found."); location.hash = 'sales'; return; }
      current = r.data; fill(current, current.customers);
      $('#saleHeading').textContent = 'Sale #' + current.number + ' · ' + (current.customers ? current.customers.name : '');
      $('#saleStatus').innerHTML = AZ.pill(current.status);
      lock(current.status !== 'draft');
      if (current.status === 'draft') { $('#readyPanel').hidden = false; $('#presentMsg').textContent = ''; $('#repName').textContent = me.profile.full_name || me.profile.email; }
      if (presentNext) { presentNext = false; if (current.status === 'draft') enterPresent(); }
      if (current.status === 'draft' || current.status === 'awaiting_customer') {
        $('#paperPanel').hidden = false; $('#paperConfirm').checked = false; $('#paperPhotos').value = '';
        $('#printMsg').textContent = ''; $('#paperMsg').textContent = ''; photoCount();
      }
      if (current.status === 'awaiting_customer') {
        $('#waitPanel').hidden = false;
        var link = current.sign_token ? location.origin + '/sign/?t=' + current.sign_token : '';
        $('#signLink').value = link; $('#openSign').href = link || '#';
      }
      if (current.status !== 'cancelled' && current.status !== 'delivered') renderAccess();
      if (current.agreement_pdf_path) {
        $('#donePanel').hidden = false;
        renderCountersign(); renderDeposit(); renderProgress();
        $('#doneText').textContent = (current.signing_method === 'paper'
          ? 'Signed on paper, recorded ' + AZ.dateTime(current.customer_signed_at) + '. '
          : (current.customer_typed_name || 'The customer') + ' signed on ' + AZ.dateTime(current.customer_signed_at) + '. ') +
          'They were emailed their copy, how to get their spot ready and a link to their portal.';
      }
      // Admins can delete any sale (tests, deals that fell through). Salespeople keep the Delete draft button.
      $('#saleDanger').hidden = me.profile.role !== 'admin';
      openProfit(current);
      $('#saleDelMsg').textContent = ''; $('#saleDelete').dataset.confirm = ''; $('#saleDelete').textContent = 'Delete sale';
      loadEvents(current.id);
      show('sale');
    });
  }
  function loadEvents(id) {
    sb.from('sale_events').select('at,kind,detail').eq('sale_id', id).order('at').then(function (r) {
      var L = { pay_started: 'Customer opened the payment page', card_declined: 'Card declined (staff emailed)', pay_mismatch: 'Payment did not match the agreement in Stripe (not marked paid)', balance_link_emailed: 'Balance pay link emailed', pay_page_viewed: 'Customer opened the pay page', payment_nudge_sent: 'Not paid an hour after opening the pay page: customer sent how-to-fix note, staff emailed', qb_invoice_created: 'Deposit invoice created in QuickBooks', qb_invoice_failed: 'QuickBooks invoice could not be created', pay_link_emailed: 'Deposit pay link emailed', deposit_paid: 'Deposit received', rep_signed: 'Signed by salesperson and sent for signature', link_emailed: 'Signing link emailed to customer', link_resent: 'New signing link created', customer_signed: 'Customer signed', welcome_sent: 'Welcome email sent with agreement, guide and manual', welcome_failed: 'Welcome email failed to send', balance_paid: 'Balance recorded as paid', undo_balance: 'Balance payment undone', delivered: 'Marked delivered', undo_delivered: 'Delivery undone', paper_signed: 'Signed on paper', printed_for_paper: 'Printed for paper signing', recorded_past: 'Recorded as a past sale (no agreement, emails or invoice)', reopened: 'Unlocked for changes (old signing link cancelled)' };
      var ev = r.data || []; if (!ev.length) return;
      $('#events').innerHTML = ev.map(function (e) { return '<li><b>' + AZ.esc(L[e.kind] || e.kind) + '</b><span>' + AZ.dateTime(e.at) + '</span></li>'; }).join('');
      $('#eventsPanel').hidden = false;
    });
  }

  function collect() {
    var c = {}, s = {};
    CUST.forEach(function (k) { c[k] = form['c_' + k].value.trim() || null; });
    SALE.forEach(function (k) { var el = form.querySelector('[name="' + k + '"]'); if (el) s[k] = el.value.trim() || null; });
    MONEY.forEach(function (k) { s[k] = num(form[k].value); });
    var type = prodType.value, model = modelVal(prodModel, prodOther), make = prodMake.value.trim() || null;
    s.product_type = type;
    if (type === 'sauna') {
      s.sauna_make = make; s.sauna_model = model; s.sauna_electrical = $('#mainElectrical').value.trim() || null; s.sauna_total = num(form.hot_tub_value.value);
      s.tub_make = null; s.tub_model = null; s.tub_line = null; s.hot_tub_value = 0;
      WATER.forEach(function (k) { s[k] = null; });
    } else {
      s.tub_make = make; s.tub_model = model; s.hot_tub_value = num(form.hot_tub_value.value);
      var t = type === 'hot_tub' ? AZ.tubFor(model) : null; s.tub_line = t ? t.lineName : null;
      var am = modelVal(addonModel, addonOther);
      s.sauna_model = am; s.sauna_make = am ? (addonMake.value.trim() || null) : null;
      s.sauna_electrical = am ? ($('#addonElectrical').value.trim() || null) : null;
      s.sauna_total = am ? num(form.sauna_total.value) : 0;
    }
    if (!s.sale_date) delete s.sale_date;
    s.extras = chosenExtras().map(function (x) { return { id: x.id, name: x.name, price: x.price }; });
    if (extrasCat.some(isDelivery)) s.delivery_fee = 0; // delivery is an add-on now
    return { c: c, s: s };
  }

  form.addEventListener('submit', function (e) {
    e.preventDefault();
    var msg = form.querySelector('.formmsg'), d = collect();
    if (!d.c.name || !d.c.email || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(d.c.email)) { msg.textContent = 'Add the customer\'s name and a valid email first.'; return; }
    msg.textContent = 'Saving...';
    var done = function (saleId) { msg.textContent = 'Saved.'; AZ.toast('Draft saved'); if (location.hash !== '#sale-' + saleId) location.hash = 'sale-' + saleId; else openSale(saleId); };
    var fail = function (err) { msg.textContent = (err && err.message) || 'Could not save. Please try again.'; };
    if (current && current.id) {
      sb.from('customers').update(d.c).eq('id', current.customer_id).then(function (r1) {
        if (r1.error) return fail(r1.error);
        sb.from('sales').update(d.s).eq('id', current.id).then(function (r2) { r2.error ? fail(r2.error) : done(current.id); });
      });
    } else if (newForCustomer) {
      var cid = newForCustomer.id;
      sb.from('customers').update(d.c).eq('id', cid).then(function (r1) {
        if (r1.error) return fail(r1.error);
        d.s.customer_id = cid; d.s.salesperson_id = me.user.id; d.s.status = 'draft';
        sb.from('sales').insert(d.s).select('id').single().then(function (r2) { r2.error ? fail(r2.error) : done(r2.data.id); });
      });
    } else {
      d.c.created_by = me.user.id;
      sb.from('customers').insert(d.c).select('id').single().then(function (r1) {
        if (r1.error) return fail(r1.error);
        d.s.customer_id = r1.data.id; d.s.salesperson_id = me.user.id; d.s.status = 'draft';
        sb.from('sales').insert(d.s).select('id').single().then(function (r2) { r2.error ? fail(r2.error) : done(r2.data.id); });
      });
    }
  });

  $('#deleteBtn').addEventListener('click', function () {
    var b = $('#deleteBtn');
    if (b.dataset.confirm !== '1') { b.dataset.confirm = '1'; b.textContent = 'Tap again to delete'; setTimeout(function () { b.dataset.confirm = ''; b.textContent = 'Delete draft'; }, 4000); return; }
    sb.from('sales').delete().eq('id', current.id).then(function (r) { if (r.error) return AZ.toast(r.error.message); AZ.toast('Draft deleted'); location.hash = 'sales'; });
  });

  $('#reopenBtn').addEventListener('click', function () {
    var b = this, m = $('#reopenMsg'); if (!current) return;
    if (b.dataset.confirm !== '1') {
      b.dataset.confirm = '1'; b.textContent = 'Tap again to unlock and cancel the link';
      setTimeout(function () { if (b.dataset.confirm === '1') { b.dataset.confirm = ''; b.textContent = 'Edit this agreement'; } }, 5000); return;
    }
    b.disabled = true; m.textContent = 'Unlocking...';
    AZ.api('sale-reopen', { sale_id: current.id })
      .then(function () { AZ.toast('Unlocked. Make your changes, then sign and send again.'); b.dataset.confirm = ''; b.textContent = 'Edit this agreement'; m.textContent = ''; openSale(current.id); })
      .catch(function (err) { m.textContent = err.message; })
      .finally(function () { b.disabled = false; });
  });

  $('#saleDelete').addEventListener('click', function () {
    var b = this, m = $('#saleDelMsg'); if (!current) return;
    if (b.dataset.confirm !== '1') {
      b.dataset.confirm = '1'; b.textContent = 'Tap again to delete sale #' + current.number + ' for good';
      setTimeout(function () { if (b.dataset.confirm === '1') { b.dataset.confirm = ''; b.textContent = 'Delete sale'; } }, 5000); return;
    }
    b.disabled = true; m.textContent = 'Deleting...';
    AZ.api('sale-delete', { sale_ids: [current.id] })
      .then(function () { AZ.toast('Sale #' + current.number + ' deleted'); location.hash = 'sales'; })
      .catch(function (err) { m.textContent = err.message; })
      .finally(function () { b.disabled = false; });
  });


  // ---------- Customer view: go over the deal and sign with nothing staff-only on screen ----------
  var presentNext = false;
  function enterPresent() {
    renderPresent(current, current.customers || {});
    document.body.classList.add('presenting');
    $('#presentBar').hidden = false; $('#presentSummary').hidden = false; $('#signPanel').hidden = false;
    if (!pad) pad = AZ.signaturePad($('#repSig')); else pad.clear();
    $('#signMsg').textContent = '';
    window.scrollTo(0, 0);
  }
  function exitPresent() {
    document.body.classList.remove('presenting');
    $('#presentBar').hidden = true; $('#presentSummary').hidden = true; $('#signPanel').hidden = true;
  }
  $('#presentExit').addEventListener('click', function () { exitPresent(); if (current && current.id) openSale(current.id); });
  $('#presentBtn').addEventListener('click', function () {
    var m = $('#presentMsg'), d = collect(), b = this;
    if (!current || !current.id) return;
    if (!d.c.name || !d.c.email) { m.textContent = 'Add the customer’s name and email first.'; return; }
    if (floorAt && me.profile.role !== 'admin') { m.textContent = 'The price is below what we can sell it for. Fix that first.'; return; }
    b.disabled = true; m.textContent = 'Saving...';
    sb.from('customers').update(d.c).eq('id', current.customer_id)
      .then(function (r1) { if (r1.error) throw r1.error; return sb.from('sales').update(d.s).eq('id', current.id); })
      .then(function (r2) { if (r2.error) throw r2.error; presentNext = true; openSale(current.id); })
      .catch(function (err) { m.textContent = err.message || 'Could not save.'; })
      .finally(function () { b.disabled = false; });
  });
  function renderPresent(s, c) {
    var kind = s.product_type || 'hot_tub', noun = AZ.noun(s), pic = AZ.productFor(kind, s.tub_model);
    var row = function (k, v) { return v ? '<div><dt>' + k + '</dt><dd>' + AZ.esc(v) + '</dd></div>' : ''; };
    var price = num(s.hot_tub_value), msrp = num(s.msrp), save = msrp > price ? msrp - price : 0;
    var ex = Array.isArray(s.extras) ? s.extras : [], exSave = 0;
    var exRows = ex.map(function (x) {
      var p = num(x.price), l = num(x.list); if (l > p) exSave += l - p;
      return '<div><dt>' + AZ.esc(x.name) + (p > 0 && l > p ? ' <span class="was">was ' + AZ.money(l) + '</span>' : '') + '</dt><dd>' + (p > 0 ? AZ.money(p) : 'Included' + (l ? ' <span class="was">a ' + AZ.money(l) + ' value</span>' : '')) + '</dd></div>';
    }).join('');
    var sub = price + num(s.sauna_total) + num(s.extras_total) + num(s.delivery_fee), full = s.payment_type === 'full';
    $('#presentSummary').innerHTML =
      '<div class="present-top">' + (pic ? '<img src="/assets/img/' + (pic.top || pic.img) + '.webp" alt="The ' + AZ.esc(s.tub_model) + ' ' + noun + ' from above">' : '') +
      '<div><p class="eyebrow">Prepared for ' + AZ.esc(c.name || '') + '</p><h2>' + AZ.esc((s.tub_make ? s.tub_make + ' ' : '') + (s.tub_model || '') + ' ' + noun) + '</h2>' +
      (AZ.savingsHtml(s) || '<p class="zenline"><span class="zen">' + AZ.money(price) + '</span></p>') +
      '</div></div>' +
      '<div class="present-cols"><div>' + (function () { var d = row('Shell colour', s.shell_colour) + row('Siding', s.siding) + row('Water care', s.water_care) + row('Stereo', s.stereo) + row('Starter kit', s.starter_kit) + row('Cover', s.spa_cover) + row('Other', s.other); return d ? '<h3>Your ' + noun + '</h3><dl class="kv">' + d + '</dl>' : ''; })() +
      (exRows ? '<h3>Add-ons</h3><dl class="sums">' + exRows + '</dl>' : '') + '</div>' +
      '<div><h3>Your price</h3><dl class="sums">' +
      '<div><dt>' + AZ.cap(noun) + '</dt><dd>' + AZ.money(price) + '</dd></div>' +
      (num(s.extras_total) ? '<div><dt>Add-ons</dt><dd>' + AZ.money(s.extras_total) + '</dd></div>' : '') +
      (num(s.delivery_fee) ? '<div><dt>Delivery</dt><dd>' + AZ.money(s.delivery_fee) + '</dd></div>' : '') +
      '<div><dt>Subtotal</dt><dd>' + AZ.money(sub) + '</dd></div><div><dt>GST 5% + PST 7%</dt><dd>' + AZ.money(s.tax) + '</dd></div>' +
      '<div class="strong"><dt>Total</dt><dd>' + AZ.money(s.total) + '</dd></div>' +
      '<div><dt>' + (full ? 'Paid in full when you sign' : 'Paid when you sign') + '</dt><dd>' + AZ.money(s.deposit) + '</dd></div>' +
      (full ? '' : '<div class="strong"><dt>Balance two weeks before delivery</dt><dd>' + AZ.money(s.balance) + '</dd></div>') + '</dl>' +
      '<p class="muted small">You’ll pick your delivery window when you sign, and pay through a secure QuickBooks link right after.</p></div></div>';
  }

  $('#repSigClear').addEventListener('click', function () { pad && pad.clear(); });
  function sendForSignature(emailCustomer) {
    var m = $('#signMsg');
    if (!current || !current.id) return;
    if (!pad || pad.isEmpty()) { m.textContent = 'Please sign in the box first.'; return; }
    // Save any last edits first, then lock and sign.
    var d = collect();
    m.textContent = 'Saving and signing...';
    $$('#signPanel button').forEach(function (b) { b.disabled = true; });
    sb.from('customers').update(d.c).eq('id', current.customer_id).then(function () { return sb.from('sales').update(d.s).eq('id', current.id); })
      .then(function () { return AZ.api('send-for-signature', { sale_id: current.id, rep_signature: pad.toDataURL(), email_customer: emailCustomer }); })
      .then(function (r) {
        if (emailCustomer) { AZ.toast('Signing link emailed to ' + d.c.email); openSale(current.id); }
        else location.href = r.sign_url;
      })
      .catch(function (err) { m.textContent = err.message; })
      .finally(function () { $$('#signPanel button').forEach(function (b) { b.disabled = false; }); });
  }
  $('#signEmail').addEventListener('click', function () { sendForSignature(true); });
  $('#signHere').addEventListener('click', function () { sendForSignature(false); });
  $('#copyLink').addEventListener('click', function () { AZ.copy($('#signLink').value); });
  $('#resendLink').addEventListener('click', function () {
    var m = $('#waitMsg'); m.textContent = 'Sending...';
    AZ.api('send-for-signature', { sale_id: current.id, email_customer: true }).then(function () { m.textContent = 'A fresh link was emailed. The old link no longer works.'; openSale(current.id); })
      .catch(function (err) { m.textContent = err.message; });
  });
  $('#downloadPdf').addEventListener('click', function () {
    AZ.api('agreement-pdf', { sale_id: current.id }).then(function (r) { location.href = r.url; }).catch(function (err) { AZ.toast(err.message); });
  });
  // ---------- Printing ----------
  // Computers get the print dialog right away; phones and tablets open the PDF, to print from the share menu.
  function printAgreement(msg) {
    msg.textContent = 'Getting the agreement ready...';
    var touch = /iPad|iPhone|iPod|Android/i.test(navigator.userAgent) || (navigator.maxTouchPoints > 1 && /Mac/.test(navigator.platform));
    var win = touch && !/iPhone|Android|Mobile/i.test(navigator.userAgent) ? window.open('', '_blank') : null; // tablets: opened now so the browser doesn't block it; phones open it in the same tab
    AZ.api('agreement-print', { sale_id: current.id }).then(function (r) {
      if (touch && r.url) { if (win && !win.closed) win.location.href = r.url; else location.href = r.url; msg.textContent = 'Opened. Tap the share button there, then Print.'; return; }
      var bin = atob(r.pdf), bytes = new Uint8Array(bin.length);
      for (var i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      var url = URL.createObjectURL(new Blob([bytes], { type: 'application/pdf' }));
      if (win) { win.location.href = url; msg.textContent = 'Opened in a new tab. Tap the share button there, then Print.'; return; }
      var old = document.getElementById('printFrame'); if (old) old.remove();
      var f = document.createElement('iframe');
      f.id = 'printFrame'; f.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0;visibility:hidden';
      f.onload = function () {
        setTimeout(function () {
          try { f.contentWindow.focus(); f.contentWindow.print(); msg.textContent = ''; }
          catch (e) { window.open(url, '_blank'); msg.textContent = 'Opened in a new tab. Print it from there.'; }
        }, 300);
      };
      f.src = url; document.body.appendChild(f);
    }).catch(function (err) { if (win) win.close(); msg.textContent = err.message; });
  }
  // See or download the quote as a PDF, without printing. Saves the latest changes first.
  function quotePdf(download) {
    var m = $('#presentMsg'), d = collect();
    if (!current || !current.id) return;
    var phone = /iPhone|iPad|Android|Mobile/i.test(navigator.userAgent), win = download || phone ? null : window.open('', '_blank'); // opened now so the browser doesn't block it
    m.textContent = 'Saving and making the PDF...';
    sb.from('customers').update(d.c).eq('id', current.customer_id)
      .then(function (r1) { if (r1.error) throw r1.error; return sb.from('sales').update(d.s).eq('id', current.id); })
      .then(function (r2) { if (r2.error) throw r2.error; return AZ.api('agreement-print', { sale_id: current.id, preview: true }); })
      .then(function (r) {
        if (r.url) {
          var to = download ? (r.download_url || r.url) : r.url;
          if (win && !win.closed) { win.location.href = to; m.textContent = 'Opened in a new tab.'; } else { location.href = to; m.textContent = ''; }
          return;
        }
        var bin = atob(r.pdf), bytes = new Uint8Array(bin.length);
        for (var i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
        var url = URL.createObjectURL(new Blob([bytes], { type: 'application/pdf' }));
        var name = 'AquaZen quote ' + current.number + (current.customers && current.customers.name ? ' - ' + current.customers.name : '') + '.pdf';
        if (download) { var a = document.createElement('a'); a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove(); m.textContent = 'Downloaded ' + name + '.'; }
        else { win.location.href = url; m.textContent = 'Opened in a new tab.'; }
      })
      .catch(function (err) { if (win) win.close(); m.textContent = (err && err.message) || 'Could not make the PDF.'; });
  }
  $('#quoteView').addEventListener('click', function () { quotePdf(false); });
  $('#quoteDownload').addEventListener('click', function () { quotePdf(true); });
  $('#printPdf').addEventListener('click', function () { printAgreement($('#pdfMsg')); });
  $('#printPaper').addEventListener('click', function () { printAgreement($('#printMsg')); });

  // Photos of signed paper pages are shrunk on the device first so they upload quickly.
  function shrink(file) {
    return new Promise(function (resolve, reject) {
      var img = new Image(), url = URL.createObjectURL(file);
      img.onload = function () {
        var s = Math.min(1, 1800 / Math.max(img.width, img.height));
        var c = document.createElement('canvas'); c.width = Math.round(img.width * s); c.height = Math.round(img.height * s);
        c.getContext('2d').drawImage(img, 0, 0, c.width, c.height); URL.revokeObjectURL(url);
        resolve(c.toDataURL('image/jpeg', 0.82));
      };
      img.onerror = function () { reject(new Error("One of the photos couldn't be read. Try a JPG or PNG.")); };
      img.src = url;
    });
  }
  function photoCount() {
    var n = $('#paperPhotos').files.length;
    $('#photoCount').textContent = n ? n + ' photo' + (n > 1 ? 's' : '') + ' ready' + (n > 6 ? ' (only the first 6 are kept)' : '') + '.' :
      'A photo of each signed page keeps a backup with the sale, in case the paper copy goes missing.';
  }
  $('#paperPhotos').addEventListener('change', photoCount);
  $('#markPaper').addEventListener('click', function () {
    var m = $('#paperMsg');
    if (!$('#paperConfirm').checked) { m.textContent = 'Please tick the box to confirm you both signed.'; return; }
    var btn = this; btn.disabled = true; m.textContent = 'Saving...';
    var files = Array.prototype.slice.call($('#paperPhotos').files, 0, 6);
    Promise.all(files.map(shrink))
      .then(function (photos) { m.textContent = 'Saving and sending the welcome email...'; return AZ.api('paper-signed', { sale_id: current.id, photos: photos, confirm: true }); })
      .then(function () { AZ.toast('Marked as signed. The customer has been emailed.'); openSale(current.id); })
      .catch(function (err) { m.textContent = err.message; })
      .finally(function () { btn.disabled = false; });
  });

  // ---------- Countersign an online order (Dec 6, 2026, Shaun) ----------
  // Online orders reach the customer without a rep signature. Once the hot tub is secured with AquaSolus, an admin signs
  // here; the agreement is rebuilt with both signatures and the customer is emailed that their hot tub is ordered and theirs.
  var csPad = null;
  function renderCountersign() {
    var box = $('#countersignBox'), s = current;
    if (!box) return;
    var online = !s.rep_signature_path && s.rep_name === 'AquaZen' && s.signing_method !== 'paper' && ['signed', 'deposit_paid', 'delivery_scheduled', 'delivered'].indexOf(s.status) >= 0;
    if (!online) { box.innerHTML = ''; csPad = null; return; }
    var paid = !!s.deposit_paid_at || s.status !== 'signed';
    box.innerHTML = '<div class="cs-card"><h3>Countersign this online order</h3>' +
      '<p>' + AZ.esc(s.customers && s.customers.name || 'The customer') + ' built and signed this order online. ' +
      (paid ? '<b>Payment is in.</b> Secure their hot tub with AquaSolus, then sign below.' : '<b>Payment isn&rsquo;t in yet.</b> Wait for the payment email, secure their hot tub with AquaSolus, then sign below.') +
      ' They&rsquo;ll get the agreement signed by both of you and an email that their hot tub is ordered and theirs.</p>' +
      '<div class="sigwrap"><canvas id="csSig" aria-label="Your signature"></canvas><button type="button" class="linkbtn" id="csClear">Clear</button></div>' +
      '<div class="formactions"><button class="btn btn-ink" type="button" id="csGo">I&rsquo;ve secured the hot tub. Sign and send</button><p class="formmsg" id="csMsg"></p></div></div>';
    csPad = AZ.signaturePad($('#csSig'));
    $('#csClear').onclick = function () { csPad.clear(); };
    $('#csGo').onclick = function () {
      var m = $('#csMsg'), btn = $('#csGo');
      if (csPad.isEmpty()) { m.textContent = 'Please sign in the box first.'; return; }
      btn.disabled = true; m.textContent = 'Signing and sending...';
      AZ.api('countersign', { sale_id: s.id, rep_signature: csPad.toDataURL() })
        .then(function () { AZ.toast('Countersigned. The customer has their signed agreement.'); openSale(s.id); })
        .catch(function (e) { m.textContent = e.message; btn.disabled = false; });
    };
  }

  // ---------- Deposit (Stripe card payment) ----------
  function renderDeposit() {
    var box = $('#depositBox'), s = current;
    var full = s.payment_type === 'full', H = full ? '<h3>Payment</h3>' : '<h3>Deposit</h3>';
    if (s.status === 'deposit_paid' || s.deposit_paid_at) { box.innerHTML = H + '<p>' + AZ.pill('deposit_paid').replace('Deposit received', full ? 'Paid in full' : 'Deposit received') + ' ' + AZ.money(s.deposit) + ' received ' + AZ.dateTime(s.deposit_paid_at) + '. Time to place the order with AquaSolus.</p>'; return; }
    if (!(Number(s.deposit) > 0) || s.status !== 'signed') { box.innerHTML = ''; return; }
    box.innerHTML = H + '<p>' + AZ.money(s.deposit) + (full ? ' to be paid in full' : ' deposit') + ' by card. The sale updates the moment the customer pays, and you get an email if their card is declined.</p>' +
      '<div class="formactions"><button class="btn btn-line btn-sm" type="button" id="copyPay">Copy pay link</button><button class="btn btn-ink btn-sm" type="button" id="emailPay">Email pay link to customer</button><p class="formmsg" id="payMsg"></p></div>';
    $('#copyPay').onclick = function () {
      AZ.api('pay-link', { sale_id: s.id }).then(function (r) { AZ.copy(r.link); }).catch(function (e) { $('#payMsg').textContent = e.message; });
    };
    $('#emailPay').onclick = function () {
      $('#payMsg').textContent = 'Sending...';
      AZ.api('pay-link', { sale_id: s.id, email_customer: true }).then(function () { $('#payMsg').textContent = 'Pay link emailed to the customer.'; })
        .catch(function (e) { $('#payMsg').textContent = e.message; });
    };
  }

  // ---------- After the deposit: balance and delivery ----------
  function renderProgress() {
    var box = $('#progressBox'), s = current;
    if (!s || ['signed', 'deposit_paid', 'delivery_scheduled', 'delivered'].indexOf(s.status) < 0) { box.innerHTML = ''; return; }
    var owing = Number(s.balance) > 0, today = new Date().toISOString().slice(0, 10), h = '<h3>Balance and delivery</h3>';
    h += '<p>Customer asked for: <b>' + AZ.esc(AZ.windowLabel(s.delivery_window) || 'no window chosen') + '</b></p>';
    if (owing) {
      if (s.balance_paid_at) {
        h += '<p>' + AZ.pill('deposit_paid').replace('Deposit received', 'Balance paid') + ' ' + AZ.money(s.balance) + ' recorded ' + AZ.date(s.balance_paid_at) + '. <button class="textbtn" type="button" data-prog="undo_balance">Undo</button></p>';
      } else {
        var paidDep = !!s.deposit_paid_at || ['deposit_paid', 'delivery_scheduled', 'delivered'].indexOf(s.status) >= 0;
        h += '<div class="progrow"><p>Balance of <b>' + AZ.money(s.balance) + '</b> still owing.</p>' +
          (paidDep && s.balance_method === 'before_delivery' ? '<button class="btn btn-line btn-sm" type="button" id="copyBal">Copy pay link</button><button class="btn btn-gold btn-sm" type="button" id="sendBal">Email balance pay link</button>' : '') +
          '</div><div class="progrow"><label>Paid on<input type="date" id="balDate" value="' + today + '"></label><button class="btn btn-line btn-sm" type="button" data-prog="balance_paid">Record balance paid another way</button></div>';
      }
    }
    if (s.status !== 'delivered') {
      h += s.delivery_date
        ? '<p>' + AZ.pill('delivery_scheduled') + ' ' + AZ.esc(AZ.dayLabel(s.delivery_date)) + '. <button class="textbtn" type="button" data-prog="undo_scheduled">Undo</button></p>'
        : '<div class="progrow"><label>Delivery day<input type="date" id="schedDate" min="' + today + '"></label><label class="inline"><input type="checkbox" id="schedEmail" checked> Email the customer</label><button class="btn btn-line btn-sm" type="button" data-prog="scheduled">Book delivery</button></div>';
    }
    if (s.status !== 'delivered' && me.profile.role !== 'delivery') {
      if (!crews) AZ.api('delivery-teams', {}).then(function (r) { crews = r.teams || []; if (current === s) renderProgress(); }).catch(function () { crews = []; });
      h += '<div class="progrow">' + crewPicker(s).replace('data-dcrew', 'id="saleCrew"') + '</div>' +
        (s.delivery_team_id ? (s.crew_accepted_at ? '<p class="accepted">&#10003; The crew accepted' + (s.delivery_date ? ' ' + AZ.esc(AZ.dayLabel(s.delivery_date)) : '') + '</p>' : '<p class="waiting">Waiting for the crew to accept' + (s.delivery_date ? ' ' + AZ.esc(AZ.dayLabel(s.delivery_date)) : '') + '</p>') : '') +
        '<p class="muted small">Noah emails the crew the job (no customer details) and they tap Accept. Once the day is booked they get the customer\'s name and phone and confirm the day. The day before, the crew and the customer get a reminder.</p>';
    }
    h += s.status === 'delivered'
      ? '<p>' + AZ.pill('delivered') + ' ' + AZ.date(s.delivered_at) + (s.serial_number ? ' · Serial ' + AZ.esc(s.serial_number) : '') + '. <button class="textbtn" type="button" data-prog="undo_delivered">Undo</button></p>'
      : '<div class="progrow"><label>Delivered on<input type="date" id="delDate" value="' + today + '"></label><label>Serial number<input id="delSerial" value="' + AZ.esc(s.serial_number || '') + '" placeholder="From the tub"></label><button class="btn btn-gold btn-sm" type="button" data-prog="delivered">Mark delivered</button></div>';
    box.innerHTML = h + '<p class="formmsg" id="progMsg" role="status" aria-live="polite"></p>';
    var sc = $('#saleCrew'); if (sc) sc.onchange = function () {
      sc.disabled = true;
      AZ.api('delivery-assign', { sale_id: s.id, team_id: sc.value || null })
        .then(function (r) { var changed = s.delivery_team_id !== r.team_id; s.delivery_team_id = r.team_id; if (changed) s.crew_accepted_at = null; renderProgress(); renderAccess(); AZ.toast(r.team ? 'Assigned to ' + r.team + '. Noah emailed them the job.' : 'Crew removed'); })
        .catch(function (err) { AZ.toast(err.message); sc.value = s.delivery_team_id || ''; })
        .finally(function () { sc.disabled = false; });
    };
    var cb = $('#copyBal'); if (cb) cb.onclick = function () { AZ.api('pay-link', { sale_id: s.id }).then(function (r) { AZ.copy(r.link); }).catch(function (err) { $('#progMsg').textContent = err.message; }); };
    var sbal = $('#sendBal'); if (sbal) sbal.onclick = function () {
      sbal.disabled = true; $('#progMsg').textContent = 'Emailing the pay link...';
      AZ.api('pay-link', { sale_id: s.id, email_customer: true }).then(function () { AZ.toast('Balance pay link emailed'); openSale(s.id); })
        .catch(function (err) { $('#progMsg').textContent = err.message; sbal.disabled = false; });
    };
    $$('[data-prog]', box).forEach(function (b) {
      b.addEventListener('click', function () {
        var a = b.dataset.prog, body = { sale_id: s.id, action: a };
        if (a === 'balance_paid') body.date = $('#balDate').value;
        if (a === 'scheduled') { body.date = $('#schedDate').value; body.email_customer = $('#schedEmail').checked; if (!body.date) { $('#progMsg').textContent = 'Choose the delivery day.'; return; } }
        if (a === 'delivered') { body.date = $('#delDate').value; body.serial_number = $('#delSerial').value.trim(); }
        b.disabled = true; $('#progMsg').textContent = 'Saving...';
        var go = function () {
          AZ.api('sale-progress', body).then(function () { AZ.toast('Saved'); openSale(s.id); })
            .catch(function (err) {
              b.disabled = false;
              // The crew marked this day off (Dec 15, 2026): say so, and let them book it anyway after a call.
              if (err.data && err.data.blocked) {
                $('#progMsg').innerHTML = AZ.esc(err.message) + ' <button class="textbtn" type="button" id="bookAnyway">Book it anyway</button>';
                $('#bookAnyway').onclick = function () { body.override = true; $('#progMsg').textContent = 'Saving...'; go(); };
                return;
              }
              $('#progMsg').textContent = err.message;
            });
        };
        go();
      });
    });
  }

  // ---------- Customers ----------
  var STAGES = {
    lead: ['Lead', 'grey'], unqualified: ['Not a buyer', 'grey'], cold: ['Cold', 'cold'], qualified: ['Qualified', 'teal'], visit_booked: ['Visit booked', 'amber'], visit_held: ['Visited', 'gold'], payment_due: ['Payment due', 'amber'], balance: ['Paid, balance owing', 'teal'],
    waiting: ['Waiting for delivery', 'gold'], delivered: ['Delivered', 'green']
  };
  var SIGNED = ['signed', 'deposit_paid', 'delivery_scheduled', 'delivered'];
  function stageOf(c) {
    var deals = (c.sales || []).filter(function (x) { return SIGNED.indexOf(x.status) >= 0; })
      .sort(function (a, b) { return a.created_at < b.created_at ? 1 : -1; });
    if (!deals.length) {
      // Before a sale: lead, then qualified, visit booked, visited (the furthest step they've reached).
      var k = c.unqualified_at ? 'unqualified' : c.cold_at ? 'cold' : c.visit_held_at ? 'visit_held' : c.visit_booked_at ? 'visit_booked' : c.qualified_at ? 'qualified' : 'lead';
      return { key: k, deal: (c.sales || [])[0] || null };
    }
    var d = deals[0];
    if (d.status === 'delivered') return { key: 'delivered', deal: d };
    if (d.status === 'signed') return { key: 'payment_due', deal: d };
    if (Number(d.balance) > 0 && !d.balance_paid_at) return { key: 'balance', deal: d };
    return { key: 'waiting', deal: d };
  }
  // Contact tries (Dec 10, 2026, Shaun): 10+ calls, voicemails, texts or emails over 7+ days since their last reply,
  // with no reply, means they're ready to go cold (we ask first, then the drip emails start).
  var COLD_TRIES = 10, COLD_DAYS = 7, TRY_KINDS = ['call', 'voicemail', 'text', 'email'];
  function triesOf(c) {
    var since = c.last_reply_at ? Date.parse(c.last_reply_at) : 0;
    var t = (c.customer_contacts || []).filter(function (x) { return TRY_KINDS.indexOf(x.kind) >= 0 && Date.parse(x.at) > since; }).map(function (x) { return Date.parse(x.at); });
    var days = t.length ? Math.max(0, Math.floor((Date.now() - Math.min.apply(null, t)) / 864e5)) : 0;
    return { n: t.length, days: days, ready: t.length >= COLD_TRIES && days >= COLD_DAYS };
  }
  function logTry(cid, kind, note) {
    return sb.from('customer_contacts').insert({ customer_id: cid, kind: kind, by_id: me.user.id, note: note || null });
  }
  // Shoppers and owners (Dec 14, 2026, Shaun: keep them apart for the content we send): an owner has bought; a shopper
  // has an AquaZen profile (they saved their two) but hasn't bought; everyone else is a lead. Same rule as customer_segments.
  function segOf(c) { return (c.sales || []).some(function (x) { return SIGNED.indexOf(x.status) >= 0; }) ? 'owner' : c.user_id ? 'shopper' : 'lead'; }
  function segPill(k) { return k === 'owner' ? '<span class="pill pill-green">Owner</span>' : k === 'shopper' ? '<span class="pill pill-teal" title="Has an AquaZen profile: saved their hot tubs, hasn\u2019t bought yet">Shopper</span>' : ''; }
  function stagePill(k) { var st = STAGES[k]; return '<span class="pill pill-' + st[1] + '">' + st[0] + '</span>'; }
  // Delivery window text for a sold customer: 'asap' or the Monday that starts a two-week window.
  function windowText(w) { if (!w) return ''; if (w === 'asap') return 'ASAP (about 3 weeks)'; var d = new Date(w + 'T00:00:00'); if (isNaN(d)) return w; var e = new Date(d); e.setDate(e.getDate() + 13); return AZ.date(d.toISOString()) + ' to ' + AZ.date(e.toISOString()); }
  var custCache = [], custStage = 'all';
  // Team members who can own customers (admins and salespeople), for assigning leads.
  var teamCache = null;
  function getTeam() {
    if (teamCache) return Promise.resolve(teamCache);
    return sb.from('profiles').select('id,full_name,email,role,active').in('role', ['admin', 'staff']).order('full_name').then(function (r) { teamCache = r.data || []; return teamCache; });
  }
  function teamName(id) { var p = (teamCache || []).filter(function (x) { return x.id === id; })[0]; return p ? (p.full_name || p.email) : ''; }
  var dripLoaded = false;
  function loadCustomers() {
    if (!dripLoaded) { dripLoaded = true; loadDrip(); }
    if (me.profile.role === 'admin' && !teamCache) { getTeam().then(function () { if (custCache) renderCustomers(); }); }
    sb.from('customers').select('id,name,email,cell,city_pc,coupon,heard_about,created_at,created_by,user_id,account_at,qualified_at,visit_booked_at,visit_held_at,unqualified_at,cold_at,last_reply_at,customer_contacts(kind,at),sales(id,number,status,total,balance,balance_paid_at,product_type,tub_model,sauna_model,created_at,salesperson_id,profiles!sales_salesperson_id_fkey(full_name,email))')
      .order('created_at', { ascending: false }).limit(1000).then(function (r) {
        if (r.error) { $('#custRows').innerHTML = '<p class="empty">' + AZ.esc(r.error.message) + '</p>'; return; }
        custCache = (r.data || []).map(function (c) { var st = stageOf(c); c._stage = st.key; c._deal = st.deal; c._tries = triesOf(c); c._seg = segOf(c); c._ready = ['lead', 'qualified', 'visit_booked', 'visit_held'].indexOf(c._stage) >= 0 && c._tries.ready; return c; });
        renderCustomers();
      });
  }
  function renderCustomers() {
    var counts = { all: custCache.length }; Object.keys(STAGES).forEach(function (k) { counts[k] = 0; });
    custCache.forEach(function (c) { counts[c._stage]++; });
    counts.ready = custCache.filter(function (c) { return c._ready; }).length;
    counts['seg-shopper'] = custCache.filter(function (c) { return c._seg === 'shopper'; }).length;
    counts['seg-owner'] = custCache.filter(function (c) { return c._seg === 'owner'; }).length;
    counts.unassigned = custCache.filter(function (c) { return !c.created_by && !(c.sales || []).length; }).length;
    // Only the stages someone is actually in, so the room stays simple.
    $$('#custFilters .chip').forEach(function (b) { var n = counts[b.dataset.stage]; b.querySelector('span').textContent = n ? '(' + n + ')' : ''; b.hidden = !n && b.dataset.stage !== 'all' && b.dataset.stage !== custStage || (b.dataset.stage === 'unassigned' && me.profile.role !== 'admin'); });
    var q = ($('#custSearch').value || '').toLowerCase().trim(), isAdmin = me.profile.role === 'admin';
    var rows = custCache.filter(function (c) {
      if (custStage === 'unassigned') { if (c.created_by || (c.sales || []).length) return false; }
      else if (custStage === 'ready') { if (!c._ready) return false; }
      else if (custStage.indexOf('seg-') === 0) { if (c._seg !== custStage.slice(4)) return false; }
      else if (custStage !== 'all' && c._stage !== custStage) return false;
      return !q || [c.name, c.email, c.cell, c.city_pc].join(' ').toLowerCase().indexOf(q) >= 0;
    });
    $('#custRows').innerHTML = rows.length ? rows.map(function (c) {
      var d = c._deal, what = d ? (AZ.what(d) || 'A deal') + ' · sale #' + d.number : 'No hot tub chosen yet';
      var bal = d && SIGNED.indexOf(d.status) >= 0 ? (d.balance_paid_at ? 0 : Number(d.balance)) : null;
      var rep = c.created_by ? teamName(c.created_by) : (d && d.profiles ? (d.profiles.full_name || d.profiles.email) : '');
      var tel = (c.cell || '').replace(/[^0-9+]/g, '');
      var acts = (tel ? '<a class="act" data-try="call" href="tel:' + tel + '">Call</a><a class="act" data-try="text" href="sms:' + tel + '">Text</a>' : '') + (c.email ? '<a class="act" data-try="email" href="mailto:' + AZ.esc(c.email) + '">Email</a>' : '');
      var meta = ['Added ' + AZ.date(c.created_at)];
      if (isAdmin) meta.push(rep ? AZ.esc(rep) : (!(c.sales || []).length ? '<span class="pill pill-amber">Needs assigning</span>' : ''));
      if (c.heard_about) meta.push(AZ.esc(c.heard_about));
      if (c._tries.n && ['lead', 'qualified', 'visit_booked', 'visit_held'].indexOf(c._stage) >= 0) meta.push(c._tries.n + (c._tries.n === 1 ? ' try' : ' tries'));
      return '<article class="xcard" data-cid="' + c.id + '" tabindex="0">' +
        '<div class="xcard-top"><h3>' + AZ.esc(c.name || 'No name yet') + '</h3>' + stagePill(c._stage) + ' ' + segPill(c._seg) + (c._ready ? ' <span class="pill pill-cold">Ready to go cold</span>' : '') + '</div>' +
        '<p class="xcard-what">' + AZ.esc(what) + (c.coupon ? ' <span class="pill coupon-pill">$500 coupon</span>' : '') + '</p>' +
        (bal ? '<p class="xcard-owing">' + AZ.money(bal) + ' still owing</p>' : '') +
        '<p class="xcard-meta">' + meta.filter(Boolean).join(' · ') + '</p>' +
        (acts ? '<div class="xcard-acts">' + acts + '</div>' : '') + '</article>';
    }).join('') : '<div class="emptycard"><h3>' + (custCache.length ? 'No one matches that' : 'No customers yet') + '</h3><p>' + (custCache.length ? 'Try another name, or tap All.' : 'Add a lead, or they will arrive here from the website.') + '</p>' + (custCache.length ? '' : '<a class="btn btn-gold" href="#lead">Add a lead</a>') + '</div>';
  }
  $('#custRows').addEventListener('click', function (e) {
    var t = e.target.closest('[data-try]');
    if (t) { var card = t.closest('[data-cid]'); logTry(card.dataset.cid, t.dataset.try).then(function () { custCache = null; }); return; }
    if (e.target.closest('a')) return; var tr = e.target.closest('[data-cid]'); if (tr) location.hash = 'cust-' + tr.dataset.cid; });
  $('#custRows').addEventListener('keydown', function (e) { if (e.target.closest('a')) return; var tr = e.target.closest('[data-cid]'); if (tr && e.key === 'Enter') location.hash = 'cust-' + tr.dataset.cid; });
  $('#custSearch').addEventListener('input', renderCustomers);
  $$('#custFilters .chip').forEach(function (c) {
    c.addEventListener('click', function () {
      $$('#custFilters .chip').forEach(function (x) { x.setAttribute('aria-pressed', 'false'); }); c.setAttribute('aria-pressed', 'true');
      custStage = c.dataset.stage; renderCustomers();
    });
  });

  var currentCust = null, cform = $('#custForm');
  var CFIELDS = ['name', 'email', 'cell', 'heard_about', 'coupon', 'address', 'city_pc', 'notes'];
  function openCustomer(id) {
    currentCust = null; cform.querySelector('.formmsg').textContent = ''; $('#custDelMsg').textContent = '';
    $('#custDeals').hidden = true; $('#custDanger').hidden = true; $('#custNewSale').hidden = true; $('#custStage').innerHTML = ''; $('#custSteps').hidden = true; $('#custTries').hidden = true; $('#custAccess').hidden = true; $('#custAssign').hidden = true; $('#assignMsg').textContent = '';
    var del = $('#custDelete'); del.dataset.confirm = ''; del.textContent = 'Delete customer';
    if (!id) { CFIELDS.forEach(function (k) { cform[k].value = ''; }); $('#custHeading').textContent = 'New lead'; show('customer'); cform.name.focus(); return; }
    sb.from('customers').select('*, sales(id,number,status,total,balance,deposit,balance_paid_at,delivery_window,delivery_date,delivered_at,product_type,tub_model,sauna_model,created_at,updated_at)').eq('id', id).maybeSingle().then(function (r) {
      if (!r.data) { AZ.toast("That customer wasn't found."); location.hash = 'customers'; return; }
      var c = currentCust = r.data, st = stageOf(c);
      CFIELDS.forEach(function (k) { cform[k].value = c[k] || ''; });
      var sv = c.saved || {}, ct = c.cart;
      var prof = c.user_id && segOf(c) === 'shopper' ? '<p class="muted" style="margin:8px 0 0">AquaZen profile' + (c.account_at ? ' since ' + AZ.date(c.account_at) : '') + (sv.picks && sv.picks.length ? '. Saved: ' + AZ.esc(sv.picks.map(function (k) { return k.charAt(0).toUpperCase() + k.slice(1); }).join(' and ')) : '') +
        (ct && ct.model ? '. In their cart: the ' + AZ.esc(ct.model) + (ct.colour ? ' in ' + AZ.esc(ct.colour) : '') + (ct.price ? ' at ' + AZ.money(ct.price - (ct.coupon ? 500 : 0)) : '') : '') + '.</p>' : '';
      // Permission to email and text (Dec 14, 2026), from when they made their profile.
      if (c.email_ok != null || c.sms_ok != null) prof += '<p class="muted" style="margin:6px 0 0">' + (c.email_ok ? '✓ OK to email' : '✗ No marketing emails') + ' · ' + (c.sms_ok ? '✓ OK to text' : '✗ No texts') + (c.consent_at ? ' (agreed ' + AZ.date(c.consent_at) + ')' : '') + '</p>';
      // A sold customer (owner) shows their delivery status, not the lead-chasing cards.
      var isOwner = segOf(c) === 'owner', dl = st.deal, delLine = '';
      if (isOwner && dl) {
        var txt = dl.delivered_at ? 'Delivered ' + AZ.date(dl.delivered_at)
          : dl.delivery_date ? 'Delivery booked for ' + AZ.date(dl.delivery_date)
            : dl.delivery_window ? 'Delivery window: ' + windowText(dl.delivery_window)
              : 'No delivery window set yet';
        delLine = '<p class="muted" style="margin:8px 0 0">' + txt + '</p>';
      }
      $('#custHeading').textContent = c.name; $('#custStage').innerHTML = stagePill(st.key) + ' ' + segPill(segOf(c)) + prof + delLine + (c.coupon ? ' <span class="pill coupon-pill" title="$500 off any Series Two or Series Three hot tub">$500 coupon ' + AZ.esc(c.coupon) + '</span>' : '');
      $('#custNewSale').href = '#new-c-' + c.id; $('#custNewSale').hidden = false;
      if (isOwner) { $('#custSteps').hidden = true; $('#custTries').hidden = true; }
      else { renderSteps(c); renderTries(c); }
      custAccess.open({ customer_id: c.id });
      var deals = (c.sales || []).sort(function (a, b) { return a.created_at < b.created_at ? 1 : -1; });
      if (deals.length) {
        $('#custDealList').innerHTML = '<ul class="deallist">' + deals.map(function (d) {
          var what = AZ.what(d) || 'Sale';
          return '<li><a href="#sale-' + d.id + '"><b>#' + d.number + ' ' + AZ.esc(what) + '</b><span>' + AZ.pill(d.status) + ' ' + AZ.money(d.total) + (Number(d.balance) > 0 && !d.balance_paid_at && SIGNED.indexOf(d.status) >= 0 ? ' · ' + AZ.money(d.balance) + ' owing' : '') + '</span></a></li>';
        }).join('') + '</ul>';
        $('#custDeals').hidden = false;
      }
      // Admins can delete anyone; salespeople can delete their own leads that have no deals.
      $('#custDanger').hidden = !(me.profile.role === 'admin' || (!deals.length && c.created_by === me.user.id));
      if (me.profile.role === 'admin') getTeam().then(function (team) {
        $('#assignSel').innerHTML = '<option value="">Nobody yet (admins only)</option>' + team.filter(function (p) { return p.active || p.id === c.created_by; })
          .map(function (p) { return '<option value="' + p.id + '"' + (p.id === c.created_by ? ' selected' : '') + '>' + AZ.esc(p.full_name || p.email) + (p.role === 'admin' ? ' (admin)' : '') + '</option>'; }).join('');
        $('#custAssign').hidden = false;
      });
      show('customer');
    });
  }
  // ---- Contact tries, Cold and Not a buyer (Dec 10, 2026, Shaun) ----
  var TRY_LABEL = { call: 'Called', voicemail: 'Left a voicemail', text: 'Texted', email: 'Emailed', reply: 'They replied', drip: 'Drip email' };
  function custRefresh(c) { custCache = null; $('#custStage').innerHTML = stagePill(stageOf(c).key) + (c.coupon ? ' <span class="pill coupon-pill">$500 coupon ' + AZ.esc(c.coupon) + '</span>' : ''); }
  function renderTries(c) {
    var box = $('#custTries'), deals = (c.sales || []).some(function (x) { return SIGNED.indexOf(x.status) >= 0; });
    if (deals) { box.hidden = true; return; }
    box.hidden = false;
    sb.from('customer_contacts').select('id,kind,note,at,by_id').eq('customer_id', c.id).order('at', { ascending: false }).limit(60).then(function (r) {
      c.customer_contacts = r.data || [];
      var t = triesOf(c), html = '';
      if (c.unqualified_at) {
        html = '<h3>Not a buyer</h3><p>' + (c.unqualified_reason ? AZ.esc(c.unqualified_reason) : 'No reason noted.') + '</p><p class="muted small">Marked ' + AZ.date(c.unqualified_at) + '. They\'re out of the lead counts and get no drip emails.</p>' +
          '<div class="formactions"><button class="btn btn-line btn-sm" type="button" data-lstat="reopen">Move back to an active lead</button></div>';
      } else if (c.cold_at) {
        var drip = !c.email ? 'No email on file, so no drip emails. Keep them on your list to call now and then.' : c.drip_unsub_at ? 'They stopped the drip emails on ' + AZ.date(c.drip_unsub_at) + '.' :
          (c.drip_step ? c.drip_step + ' drip email' + (c.drip_step === 1 ? '' : 's') + ' sent so far. ' : 'The first drip email goes out on the next morning run. ') + (c.drip_next_at && c.drip_step ? 'Next one ' + AZ.date(c.drip_next_at) + '.' : '');
        html = '<h3>Cold</h3><p>Since ' + AZ.date(c.cold_at) + '. ' + AZ.esc(drip) + '</p><p class="muted small">Weekly for a month, then monthly, until they reply, buy or unsubscribe. If they get back to you, tap They replied and they go back to being an active lead.</p>' +
          '<div class="formactions"><button class="btn btn-gold btn-sm" type="button" data-try="reply">They replied</button><button class="textbtn" type="button" data-lstat="reopen">Move back to an active lead</button></div>';
      } else {
        var pct = Math.min(100, Math.round(t.n / COLD_TRIES * 100));
        html = '<h3>Reaching them</h3><p class="muted small">Tap each time you try. After ' + COLD_TRIES + ' tries over at least ' + COLD_DAYS + ' days with no reply, they\'re ready to go cold. The Call, Text and Email buttons on their card count by themselves.</p>' +
          '<div class="trybar"><i style="width:' + pct + '%"></i></div><p><b>' + t.n + ' of ' + COLD_TRIES + ' tries</b>' + (t.n ? ' over ' + t.days + (t.days === 1 ? ' day' : ' days') : '') + (c.last_reply_at ? ' since their last reply (' + AZ.date(c.last_reply_at) + ')' : '') + '</p>' +
          '<div class="trybtns">' + ['call', 'voicemail', 'text', 'email'].map(function (k) { return '<button class="btn btn-line btn-sm" type="button" data-try="' + k + '">' + TRY_LABEL[k] + '</button>'; }).join('') + '<button class="btn btn-gold btn-sm" type="button" data-try="reply">They replied</button></div>' +
          (t.ready ? '<div class="coldcall"><p><b>Ready to go cold.</b> ' + t.n + ' tries over ' + t.days + ' days and no reply. Moving them to Cold starts the drip emails' + (c.email ? '' : ' (no email on file, so there\'s nothing to send)') + '.</p><button class="btn btn-ink btn-sm" type="button" data-lstat="cold">Move to Cold</button></div>' :
            (t.n ? '<p class="muted small"><button class="textbtn" type="button" data-lstat="cold">Move to Cold now anyway</button></p>' : '')) +
          '<details class="notbuyer"><summary>Not a buyer?</summary><p class="muted small">For people who aren\'t going to buy a hot tub, like a service company asking for work. They come out of the lead counts.</p><label>Why<input type="text" data-unreason maxlength="300" placeholder="e.g. Service tech in Kelowna, wants to do our servicing"></label><button class="btn btn-line btn-sm" type="button" data-lstat="unqualified">Mark as not a buyer</button></details>';
      }
      var log = c.customer_contacts.slice(0, 12).map(function (x) { return '<li><span>' + AZ.esc(new Date(x.at).toLocaleString('en-CA', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })) + '</span> ' + AZ.esc(TRY_LABEL[x.kind] || x.kind) + (x.note ? ': ' + AZ.esc(x.note) : '') + (x.kind !== 'drip' && x.by_id === me.user.id ? ' <button class="textbtn" type="button" data-trydel="' + x.id + '">Undo</button>' : '') + '</li>'; }).join('');
      box.innerHTML = html + (log ? '<details class="trylog"' + (c.cold_at || c.unqualified_at ? '' : ' open') + '><summary>History (' + c.customer_contacts.length + ')</summary><ul>' + log + '</ul></details>' : '') + '<p class="formmsg" data-trymsg role="status" aria-live="polite"></p>';
    });
  }
  $('#custTries').addEventListener('click', function (e) {
    var c = currentCust; if (!c) return;
    var box = $('#custTries'), m = box.querySelector('[data-trymsg]');
    var del = e.target.closest('[data-trydel]');
    if (del) { del.disabled = true; sb.from('customer_contacts').delete().eq('id', del.dataset.trydel).then(function () { custCache = null; renderTries(c); }); return; }
    var tb = e.target.closest('[data-try]');
    if (tb) {
      var kind = tb.dataset.try; tb.disabled = true;
      logTry(c.id, kind).then(function (r) {
        if (r.error) { m.textContent = r.error.message; tb.disabled = false; return; }
        if (kind !== 'reply') { AZ.toast(TRY_LABEL[kind]); custCache = null; renderTries(c); return; }
        var d = { last_reply_at: new Date().toISOString(), cold_at: null, drip_next_at: null };
        sb.from('customers').update(d).eq('id', c.id).then(function (r2) {
          if (r2.error) { m.textContent = r2.error.message; return; }
          Object.assign(c, d); custRefresh(c); renderTries(c); AZ.toast('Great. They\'re an active lead again, and the count starts over.');
        });
      });
      return;
    }
    var sbtn = e.target.closest('[data-lstat]'); if (!sbtn) return;
    var act = sbtn.dataset.lstat, d = null, now = new Date().toISOString();
    if (act === 'cold') {
      if (sbtn.dataset.sure !== '1') { sbtn.dataset.sure = '1'; sbtn.textContent = c.email ? 'Tap again: move to Cold and start the drip' : 'Tap again to move to Cold'; return; }
      d = { cold_at: now, drip_step: 0, drip_next_at: now, drip_unsub_at: null };
    } else if (act === 'unqualified') {
      var why = (box.querySelector('[data-unreason]').value || '').trim();
      if (!why) { m.textContent = 'Add a few words on why, so everyone knows.'; return; }
      d = { unqualified_at: now, unqualified_reason: why, cold_at: null, drip_next_at: null };
    } else d = { unqualified_at: null, unqualified_reason: null, cold_at: null, drip_next_at: null };
    sbtn.disabled = true; m.textContent = 'Saving...';
    sb.from('customers').update(d).eq('id', c.id).then(function (r) {
      if (r.error) { m.textContent = r.error.message; sbtn.disabled = false; return; }
      Object.assign(c, d); custRefresh(c); renderTries(c);
      AZ.toast(act === 'cold' ? (c.email ? 'Moved to Cold. The drip emails start on the next morning run.' : 'Moved to Cold') : act === 'unqualified' ? 'Marked as not a buyer' : 'Back to an active lead');
    });
  });
  // ---- Cold drip emails (admins) ----
  var dripEmails = [];
  function dripLabel(i, weekly) { return i < weekly ? 'Week ' + (i + 1) : 'Monthly ' + (i - weekly + 1); }
  function renderDrip(weekly) {
    $('#dripList').innerHTML = dripEmails.map(function (d, i) {
      return '<div class="dripitem" data-di="' + i + '"><h4>' + dripLabel(i, weekly) + (d.approved ? ' <span class="pill pill-green">Approved</span>' : ' <span class="pill pill-amber">Not approved yet</span>') + '</h4>' +
        '<label>Subject<input type="text" data-dk="subject" value="' + AZ.esc(d.subject) + '" maxlength="200"></label>' +
        '<label>Email<textarea data-dk="body" rows="9">' + AZ.esc(d.body) + '</textarea></label>' +
        '<div class="formactions"><label class="inline"><input type="checkbox" data-dk="approved"' + (d.approved ? ' checked' : '') + '> Approved to send</label><button class="textbtn" type="button" data-dtest="' + i + '">Send me a test</button></div></div>';
    }).join('');
  }
  function loadDrip() {
    if (me.profile.role !== 'admin') return;
    $('#dripBox').hidden = false;
    AZ.api('drip-emails', null, 'GET').then(function (r) { dripEmails = r.emails || []; renderDrip(r.weekly || 4); });
  }
  function readDrip() {
    return $$('#dripList .dripitem').map(function (el) {
      return { subject: el.querySelector('[data-dk=subject]').value, body: el.querySelector('[data-dk=body]').value, approved: el.querySelector('[data-dk=approved]').checked };
    });
  }
  $('#dripSave').addEventListener('click', function () {
    var b = this, m = $('#dripMsg'); b.disabled = true; m.textContent = 'Saving...';
    AZ.api('drip-emails', { emails: readDrip() }).then(function (r) { dripEmails = r.emails; renderDrip(4); m.textContent = ''; AZ.toast('Saved'); })
      .catch(function (err) { m.textContent = err.message; }).finally(function () { b.disabled = false; });
  });
  $('#dripList').addEventListener('click', function (e) {
    var t = e.target.closest('[data-dtest]'); if (!t) return;
    t.disabled = true;
    AZ.api('drip-emails', { emails: readDrip() }).then(function () { return AZ.api('drip-test', { i: Number(t.dataset.dtest) }); })
      .then(function (r) { AZ.toast('Sent to ' + r.to); }).catch(function (err) { AZ.toast(err.message); }).finally(function () { t.disabled = false; });
  });
  // Lead steps: tap to mark (or unmark) qualified, visit booked and visit held. Saves right away.
  var STEPS = [['qualified_at', 'Qualified', 'A real buyer: a place for it, the budget fits, buying in the next few months'],
    ['visit_booked_at', 'Visit booked', 'An in-home consultation (or showroom visit) is set'], ['visit_held_at', 'Visit held', 'We met them and looked at their space']];
  function renderSteps(c) {
    $('#custSteps').hidden = false;
    $('#custStepList').innerHTML = STEPS.map(function (s) {
      var on = !!c[s[0]];
      return '<button type="button" class="step' + (on ? ' on' : '') + '" data-step="' + s[0] + '" aria-pressed="' + on + '"><b>' + (on ? '&#10003; ' : '') + s[1] + '</b><small>' + (on ? AZ.date(c[s[0]]) : AZ.esc(s[2])) + '</small></button>';
    }).join('');
    renderVisit(c);
  }
  // In-home consultation (Dec 10, 2026, Shaun): a day and a time, and a confirmation email to the customer.
  // The day before, they get a reminder, and the morning email lists it for whoever is going.
  function visitLabel(iso) { return new Date(iso).toLocaleString('en-CA', { timeZone: 'America/Vancouver', weekday: 'long', month: 'long', day: 'numeric', hour: 'numeric', minute: '2-digit' }); }
  function renderVisit(c) {
    var box = $('#custVisit'), today = new Date().toLocaleDateString('en-CA');
    if (c.visit_at && !c.visit_held_at) {
      box.innerHTML = '<h4>In-home consultation</h4><p><b>' + AZ.esc(visitLabel(c.visit_at)) + '</b></p><p class="muted small">They get a reminder email the day before, and it\'s in your morning email.</p>' +
        '<div class="formactions"><button class="btn btn-line btn-sm" type="button" data-vchange>Change the time</button><button class="textbtn" type="button" data-vcancel>Cancel it</button><p class="formmsg" data-vmsg role="status" aria-live="polite"></p></div>';
      return;
    }
    if (c.visit_held_at) { box.innerHTML = c.visit_at ? '<p class="muted small">Consultation held ' + AZ.esc(visitLabel(c.visit_at)) + '.</p>' : ''; return; }
    box.innerHTML = '<h4>Book the in-home consultation</h4>' +
      '<div class="progrow"><label>Day<input type="date" data-vday min="' + today + '"></label><label>Time<input type="time" data-vtime step="900" value="10:00"></label>' +
      (c.email ? '<label class="inline"><input type="checkbox" data-vemail checked> Email them a confirmation</label>' : '<span class="muted small">No email on file, so no confirmation email.</span>') +
      '<button class="btn btn-gold btn-sm" type="button" data-vbook>Book it</button></div><p class="formmsg" data-vmsg role="status" aria-live="polite"></p>';
  }
  $('#custVisit').addEventListener('click', function (e) {
    var c = currentCust; if (!c) return;
    var box = $('#custVisit'), m = box.querySelector('[data-vmsg]');
    if (e.target.closest('[data-vchange]')) { var held = c.visit_at; c.visit_at = null; renderVisit(c); c.visit_at = held; return; }
    var cancel = e.target.closest('[data-vcancel]'), book = e.target.closest('[data-vbook]');
    if (!cancel && !book) return;
    var body = { customer_id: c.id };
    if (cancel) body.cancel = true;
    else {
      body.date = box.querySelector('[data-vday]').value; body.time = box.querySelector('[data-vtime]').value;
      var em = box.querySelector('[data-vemail]'); body.email_customer = !!(em && em.checked);
      if (!body.date || !body.time) { m.textContent = 'Choose the day and the time.'; return; }
    }
    (cancel || book).disabled = true; m.textContent = 'Saving...';
    AZ.api('visit-book', body).then(function (r) {
      ['visit_at', 'visit_booked_at', 'qualified_at'].forEach(function (k) { if (k in r) c[k] = r[k]; });
      custCache = null; renderSteps(c); $('#custStage').innerHTML = stagePill(stageOf(c).key);
      AZ.toast(cancel ? 'Consultation cancelled' : r.emailed ? 'Booked. They\'ve been emailed.' : 'Booked');
    }).catch(function (err) { m.textContent = err.message; (cancel || book).disabled = false; });
  });
  $('#custStepList').addEventListener('click', function (e) {
    var b = e.target.closest('[data-step]'), c = currentCust; if (!b || !c) return;
    var k = b.dataset.step, d = {}, m = $('#stepMsg');
    d[k] = c[k] ? null : new Date().toISOString();
    // A visit held means it was booked, and both mean they're qualified.
    if (d[k] && k === 'visit_held_at') { if (!c.visit_booked_at) d.visit_booked_at = d[k]; if (!c.qualified_at) d.qualified_at = d[k]; }
    if (d[k] && k === 'visit_booked_at' && !c.qualified_at) d.qualified_at = d[k];
    if (!d[k] && k === 'visit_booked_at') d.visit_at = null;
    b.disabled = true; m.textContent = 'Saving...';
    sb.from('customers').update(d).eq('id', c.id).then(function (r) {
      b.disabled = false;
      if (r.error) { m.textContent = r.error.message; return; }
      Object.assign(c, d); m.textContent = ''; custCache = null; renderSteps(c);
      $('#custStage').innerHTML = stagePill(stageOf(c).key); AZ.toast('Saved');
    });
  });
  $('#assignBtn').addEventListener('click', function () {
    var b = this, m = $('#assignMsg'), c = currentCust; if (!c) return;
    var uid = $('#assignSel').value || null;
    b.disabled = true; m.textContent = 'Saving...';
    AZ.api('lead-assign', { customer_id: c.id, user_id: uid }).then(function () {
      c.created_by = uid; custCache = null;
      m.textContent = uid ? (uid === me.user.id ? 'Assigned to you.' : 'Assigned. ' + teamName(uid) + ' has been emailed.') : 'Unassigned. Only admins can see them now.';
      AZ.toast('Saved');
    }).catch(function (err) { m.textContent = err.message; }).finally(function () { b.disabled = false; });
  });
  // Saves the customer form. then(id) runs after a successful save; by default it reopens the customer.
  function saveCustomer(then) {
    var m = cform.querySelector('.formmsg'), d = {};
    CFIELDS.forEach(function (k) { d[k] = cform[k].value.trim() || null; });
    if (!d.name) { m.textContent = 'Add a name first.'; return; }
    if (d.email && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(d.email)) { m.textContent = 'That email doesn\'t look right.'; return; }
    if (!d.email && !d.cell) { m.textContent = 'Add an email or a cell number so you can follow up.'; return; }
    d.updated_at = new Date().toISOString();
    m.textContent = 'Saving...';
    var q = currentCust ? sb.from('customers').update(d).eq('id', currentCust.id).select('id').single()
      : sb.from('customers').insert(Object.assign(d, { created_by: me.user.id })).select('id').single();
    q.then(function (r) {
      if (r.error) { m.textContent = r.error.message; return; }
      AZ.toast('Saved');
      if (then) return then(r.data.id);
      if (location.hash !== '#cust-' + r.data.id) location.hash = 'cust-' + r.data.id; else openCustomer(r.data.id);
    });
  }
  cform.addEventListener('submit', function (e) { e.preventDefault(); saveCustomer(); });
  // Starting a sale saves any changes first, so details typed on the lead (like an email) carry into the sale.
  $('#custNewSale').addEventListener('click', function (e) {
    e.preventDefault();
    saveCustomer(function (id) { location.hash = 'new-c-' + id; });
  });
  $('#custDelete').addEventListener('click', function () {
    var b = this, m = $('#custDelMsg'), c = currentCust; if (!c) return;
    if (b.dataset.confirm !== '1') {
      b.dataset.confirm = '1'; b.textContent = 'Tap again to delete ' + c.name + ' for good';
      setTimeout(function () { b.dataset.confirm = ''; b.textContent = 'Delete customer'; }, 5000); return;
    }
    b.disabled = true; m.textContent = 'Deleting...';
    var hasDeals = (c.sales || []).length > 0;
    var p = hasDeals || me.profile.role === 'admin' ? AZ.api('customer-delete', { customer_id: c.id }) : sb.from('customers').delete().eq('id', c.id).then(function (r) { if (r.error) throw r.error; });
    p.then(function () { AZ.toast(c.name + ' deleted'); location.hash = 'customers'; })
      .catch(function (err) { m.textContent = err.message; }).finally(function () { b.disabled = false; });
  });

  // ---------- QuickBooks settings (admins) ----------
  function loadQb() {
    var body = $('#qbBody');
    var flag = new URLSearchParams(location.search).get('qb');
    var banner = flag ? '<p class="note">' + ({ connected: 'QuickBooks is connected.', cancelled: 'QuickBooks connection was cancelled.', failed: 'QuickBooks connection failed. Please try again.' }[flag] || '') + '</p>' : '';
    AZ.api('qb-status', {}).then(function (st) {
      if (!st.configured) { body.innerHTML = banner + '<p>Add <b>QB_CLIENT_ID</b> and <b>QB_CLIENT_SECRET</b> on the Supabase secrets page, then refresh.</p>'; return; }
      if (!st.connected) { body.innerHTML = banner + '<button class="btn btn-gold" type="button" id="qbConnect">Connect QuickBooks</button><p class="muted small">You\'ll sign in to the AquaZen QuickBooks and approve the connection once.</p>'; $('#qbConnect').onclick = function () { AZ.api('qb-connect', {}).then(function (r) { location.href = r.url; }).catch(function (e) { AZ.toast(e.message); }); }; return; }
      var L = st.lists || { items: [], taxCodes: [] };
      var opt = function (arr, sel) { return '<option value="">Choose...</option>' + arr.map(function (x) { return '<option value="' + AZ.esc(x.id) + '"' + (x.id === sel ? ' selected' : '') + '>' + AZ.esc(x.name) + (x.type ? ' (' + AZ.esc(x.type) + ')' : '') + '</option>'; }).join(''); };
      body.innerHTML = banner + '<p>' + '<span class="pill pill-teal">Connected</span>' + ' ' + AZ.esc(st.company || 'QuickBooks company') + '</p>' +
        (st.list_error ? '<p class="note">' + AZ.esc(st.list_error) + '</p>' : '') +
        '<form id="qbForm" class="form grid2"><label>Product or service for website invoices<select name="item">' + opt(L.items, st.item_id) + '</select></label>' +
        '<label>Tax code<select name="tax">' + opt(L.taxCodes, st.tax_code_id) + '</select></label>' +
        '<div class="span2 formactions"><button class="btn btn-ink" type="submit">Save</button><button class="btn btn-line btn-sm" type="button" id="qbDisconnect">Disconnect</button><p class="formmsg"></p></div></form>' +
        (L.items.some(function (x) { return x.name === 'Hot Tub Sale'; }) ? '' : '<p><button class="btn btn-line btn-sm" type="button" id="qbMakeItem">Create a "Hot Tub Sale" item for me</button> <span class="muted small" id="qbMakeMsg">Adds it in QuickBooks, booked to your sales income account, and selects it here.</span></p>') +
        '<p class="muted small">Used for both deposits and paid-in-full invoices. Ask your bookkeeper which item and tax code to use. The deposit already includes GST and PST, so the tax code is usually the exempt or out-of-scope one. If there isn\'t one yet, create a "Hot Tub Sale" service in QuickBooks, then refresh this page.</p>';
      $('#qbForm').onsubmit = function (e) {
        e.preventDefault(); var f = e.target, m = f.querySelector('.formmsg'); m.textContent = 'Saving...';
        AZ.api('qb-settings', { item_id: f.item.value, tax_code_id: f.tax.value }).then(function () { m.textContent = 'Saved.'; }).catch(function (er) { m.textContent = er.message; });
      };
      $('#qbDisconnect').onclick = function () { AZ.api('qb-settings', { disconnect: true }).then(loadQb); };
      var mk = $('#qbMakeItem');
      if (mk) mk.onclick = function () {
        mk.disabled = true; $('#qbMakeMsg').textContent = 'Creating it in QuickBooks...';
        AZ.api('qb-settings', { create_item: true }).then(function (r) { AZ.toast('Hot Tub Sale item ready' + (r.account ? ', booked to ' + r.account : '')); loadQb(); })
          .catch(function (e) { $('#qbMakeMsg').textContent = e.message; mk.disabled = false; });
      };
    }).catch(function (e) { body.innerHTML = '<p>' + AZ.esc(e.message) + '</p>'; });
  }

  // ---------- Team (Dec 10, 2026, Shaun: choose what each person opens and which emails they get, admins too) ----------
  var teamRows = [];
  var ROLE_NAME = { admin: 'Admin', staff: 'Salesperson', delivery: 'Delivery team' };
  var ROLE_SAY = { admin: 'Sees every customer and deal. Turn off anything they shouldn’t open.', staff: 'Sees only their own customers and deals.', delivery: 'Sees deliveries only: the job, the address, serial numbers and photos.' };
  // Keep in step with NOTIFY_DEFAULTS / NOTIFY_ALLOWED in supabase/functions/_shared/common.ts.
  var NOTIFY = [
    { key: 'leads', label: 'New leads', hint: 'Find your Zen, coupon sign-ups, Noah handoffs and online orders started' },
    { key: 'sales', label: 'Signed and paid', hint: 'Agreements signed, deposits and balances paid, cards declined. Salespeople: their own deals' },
    { key: 'delivery', label: 'Delivery updates', hint: 'Crew accepted, delivered, customer sent access photos. Salespeople: their own deals' },
    { key: 'service', label: 'Service requests', hint: 'An owner asks for help' },
    { key: 'digest', label: 'Morning email', hint: 'Today and tomorrow: consultations, deliveries, balances owing' },
    { key: 'ads', label: 'Ad report', hint: '7:30 am and 7:30 pm. Shows sales and profit, so it needs Financials' },
    { key: 'reviews', label: 'Delivery ratings', hint: 'Each customer’s rating of their delivery' }
  ];
  var NOTIFY_DEFAULTS = { admin: ['leads', 'sales', 'delivery', 'service', 'digest', 'ads', 'reviews'], staff: ['sales', 'delivery', 'digest'], delivery: [] };
  var NOTIFY_ALLOWED = { admin: NOTIFY_DEFAULTS.admin, staff: ['leads', 'sales', 'delivery', 'service', 'digest'], delivery: [] };
  function notifyFor(p) {
    var ok = NOTIFY_ALLOWED[p.role] || [];
    return (p.notify || NOTIFY_DEFAULTS[p.role] || []).filter(function (k) { return ok.indexOf(k) >= 0; });
  }
  function labelsOf(keys, list) { return list.filter(function (m) { return keys.indexOf(m.key) >= 0; }).map(function (m) { return m.label; }); }
  // The checkboxes for one person (or a new invite): rooms they can open, then the emails they get.
  function accessEditor(role, menus, notify) {
    var allowed = MENU_ALLOWED[role] || [], nAllowed = NOTIFY_ALLOWED[role] || [];
    return '<p class="muted small">' + ROLE_SAY[role] + '</p>' +
      '<div class="accgroup"><b>What they can open</b>' + GROUPS.map(function (g) {
        var items = MENUS.filter(function (m) { return m.group === g.key && allowed.indexOf(m.key) >= 0; });
        if (!items.length) return '';
        return '<fieldset><legend>' + g.label + '</legend>' + items.map(function (m) {
          return '<label class="check" title="' + AZ.esc(m.hint) + '"><input type="checkbox" data-acc="menu" value="' + m.key + '"' + (menus.indexOf(m.key) >= 0 ? ' checked' : '') + '> ' + m.label + '</label>';
        }).join('') + '</fieldset>';
      }).join('') + '</div>' +
      (nAllowed.length ? '<div class="accgroup"><b>Emails they get</b><fieldset>' + NOTIFY.filter(function (n) { return nAllowed.indexOf(n.key) >= 0; }).map(function (n) {
        return '<label class="check wide"><input type="checkbox" data-acc="notify" value="' + n.key + '"' + (notify.indexOf(n.key) >= 0 ? ' checked' : '') + '> <span>' + n.label + '<small>' + AZ.esc(n.hint) + '</small></span></label>';
      }).join('') + '</fieldset></div>' : '<p class="muted small">Delivery crews get their own job emails from Noah: new jobs, booked days and the day before.</p>');
  }
  function readAccess(box) {
    return {
      menus: $$('input[data-acc=menu]:checked', box).map(function (c) { return c.value; }),
      notify: $$('input[data-acc=notify]:checked', box).map(function (c) { return c.value; })
    };
  }
  function loadTeam() {
    sb.from('profiles').select('id,full_name,email,phone,role,active,menus,notify,removed_at,password_set_at').in('role', ['admin', 'staff', 'delivery']).order('role').order('full_name').then(function (r) {
      teamRows = r.data || [];
      var on = teamRows.filter(function (p) { return p.active; }), off = teamRows.filter(function (p) { return !p.active; });
      $('#teamList').innerHTML = (on.map(function (p) {
        var rooms = labelsOf(menusFor(p), MENUS), mails = labelsOf(notifyFor(p), NOTIFY);
        return '<li data-pid="' + p.id + '"><div class="teamrow"><div><b>' + AZ.esc(p.full_name || p.email) + (p.id === me.user.id ? ' <small class="pill">You</small>' : '') + '</b><span>' + AZ.esc(p.email) + ' · ' + (ROLE_NAME[p.role] || p.role) + '</span>' +
          '<span class="teammenus"><b>Opens:</b> ' + AZ.esc(rooms.length === MENUS.length ? 'Everything' : rooms.join(', ') || 'nothing yet') + '</span>' +
          (p.role === 'delivery' ? '' : '<span class="teammenus"><b>Emails:</b> ' + AZ.esc(mails.join(', ') || 'none') + '</span>') +
          (p.password_set_at ? '' : '<span class="teaminv">Invited. Hasn’t created a password yet. <button class="textbtn" type="button" data-tinv>Send the invite again</button></span>') + '</div>' +
          '<button class="btn btn-line btn-sm" type="button" data-tedit>Edit</button></div></li>';
      }).join('') || '<li>No team members yet.</li>') +
        (off.length ? '<li class="teamoff"><b>Removed</b></li>' + off.map(function (p) {
          return '<li data-pid="' + p.id + '" class="teamoff"><div class="teamrow"><div><b>' + AZ.esc(p.full_name || p.email) + '</b><span>' + AZ.esc(p.email) + ' · was ' + (ROLE_NAME[p.role] || p.role) + (p.removed_at ? ' · removed ' + AZ.dayLabel(String(p.removed_at).slice(0, 10)) : '') + '. Can’t sign in.</span></div>' +
            '<button class="btn btn-line btn-sm" type="button" data-tback>Add back</button></div></li>';
        }).join('') : '');
    });
    loadTeamLog();
  }
  function loadTeamLog() {
    AZ.api('team-log', {}).then(function (r) {
      var rows = r.log || [];
      $('#teamLog').innerHTML = rows.length ? '<details><summary>Team history: who changed what (' + rows.length + ')</summary><ul>' + rows.map(function (x) {
        return '<li><span>' + AZ.esc(new Date(x.at).toLocaleString('en-CA', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })) + '</span> <b>' + AZ.esc(x.by) + '</b> changed <b>' + AZ.esc(x.who) + '</b>: ' + AZ.esc(x.what) + '</li>';
      }).join('') + '</ul></details>' : '';
    }).catch(function () { $('#teamLog').innerHTML = ''; });
  }
  function teamSave(p, body, msg) {
    body.user_id = p.id; if (msg) msg.textContent = 'Saving...';
    return AZ.api('team-update', body).then(function () { AZ.toast('Saved'); loadTeam(); }).catch(function (err) { if (msg) msg.textContent = err.message; else AZ.toast(err.message); });
  }
  $('#teamList').addEventListener('change', function (e) {
    var sel = e.target.closest('[data-trole]'); if (!sel) return;
    var box = sel.closest('.menuedit'), role = sel.value;
    box.querySelector('.accbody').innerHTML = accessEditor(role, (MENU_DEFAULTS[role] || MENUS.map(function (m) { return m.key; })), NOTIFY_DEFAULTS[role] || []);
  });
  $('#teamList').addEventListener('click', function (e) {
    var li = e.target.closest('li[data-pid]'); if (!li) return;
    var p = teamRows.filter(function (x) { return x.id === li.dataset.pid; })[0]; if (!p) return;
    if (e.target.closest('[data-tback]')) { teamSave(p, { active: true }); return; }
    var inv = e.target.closest('[data-tinv]');
    if (inv) {
      inv.disabled = true; inv.textContent = 'Sending...';
      AZ.api('team-update', { user_id: p.id, resend: true }).then(function () { AZ.toast('Invite sent to ' + p.email); loadTeam(); })
        .catch(function (err) { AZ.toast(err.message); inv.disabled = false; inv.textContent = 'Send the invite again'; });
      return;
    }
    if (e.target.closest('[data-tedit]')) {
      var ed = li.querySelector('.menuedit'); if (ed) { ed.remove(); return; }
      var self = p.id === me.user.id;
      ed = document.createElement('div'); ed.className = 'menuedit';
      ed.innerHTML = '<label>Role<select data-trole' + (self ? ' disabled' : '') + '>' + ['admin', 'staff', 'delivery'].map(function (r) { return '<option value="' + r + '"' + (p.role === r ? ' selected' : '') + '>' + ROLE_NAME[r] + '</option>'; }).join('') + '</select></label>' +
        '<div class="accbody">' + accessEditor(p.role, menusFor(p), notifyFor(p)) + '</div>' +
        '<div class="formactions"><button class="btn btn-gold btn-sm" type="button" data-tsave>Save</button>' +
        (self ? '' : '<button class="textbtn danger" type="button" data-tremove>Remove from the team</button>') + '<p class="formmsg" role="status" aria-live="polite"></p></div>';
      li.appendChild(ed);
      return;
    }
    var box = li.querySelector('.menuedit'); if (!box) return;
    var msg = box.querySelector('.formmsg');
    if (e.target.closest('[data-tsave]')) {
      var acc = readAccess(box), role = box.querySelector('[data-trole]').value;
      if (!acc.menus.length && !confirm('With nothing ticked, they will see an empty portal. Save anyway?')) return;
      teamSave(p, { role: role, menus: acc.menus, notify: acc.notify }, msg);
      return;
    }
    var rm = e.target.closest('[data-tremove]');
    if (rm) {
      var first = (p.full_name || p.email).split(' ')[0];
      if (rm.dataset.sure !== '1') {
        rm.dataset.sure = '1'; rm.textContent = 'Tap again: ' + first + ' can’t sign in after this';
        if (p.role !== 'delivery') {
          var others = teamRows.filter(function (x) { return x.active && x.id !== p.id && x.role !== 'delivery'; });
          var hv = document.createElement('label'); hv.className = 'handover';
          hv.innerHTML = 'Hand ' + AZ.esc(first) + '’s customers and unsigned deals to<select data-thand><option value="">Nobody, leave them as they are</option>' +
            others.map(function (x) { return '<option value="' + x.id + '"' + (x.id === me.user.id ? ' selected' : '') + '>' + AZ.esc(x.full_name || x.email) + (x.email === p.email ? '' : ' (' + AZ.esc(x.email) + ')') + '</option>'; }).join('') +
            '</select><small>Signed deals stay with ' + AZ.esc(first) + ', so the commission record doesn’t change.</small>';
          rm.parentNode.insertBefore(hv, rm);
        } else {
          var note = document.createElement('small'); note.className = 'handover'; note.textContent = 'Any upcoming deliveries assigned to ' + first + ' go back to unassigned, so you can give them to another crew.';
          rm.parentNode.insertBefore(note, rm);
        }
        return;
      }
      var hs = box.querySelector('[data-thand]');
      AZ.api('team-update', { user_id: p.id, active: false, handover_to: hs ? hs.value : '' })
        .then(function (r) { AZ.toast(r.moved ? 'Removed. ' + r.moved.charAt(0).toUpperCase() + r.moved.slice(1) + '.' : 'Removed from the team'); loadTeam(); })
        .catch(function (err) { msg.textContent = err.message; });
    }
  });
  function inviteAccess() {
    var f = $('#inviteForm'), role = f.role.value;
    $('#inviteAccess').innerHTML = accessEditor(role, MENU_DEFAULTS[role] || MENUS.map(function (m) { return m.key; }), NOTIFY_DEFAULTS[role] || []);
  }
  $('#inviteForm').role.addEventListener('change', inviteAccess);
  inviteAccess();
  $('#inviteForm').addEventListener('submit', function (e) {
    e.preventDefault();
    var f = e.target, m = f.querySelector('.formmsg'), acc = readAccess($('#inviteAccess'));
    if (!acc.menus.length) { m.textContent = 'Tick at least one thing they can open.'; return; }
    m.textContent = 'Sending invite...';
    AZ.api('invite-staff', { full_name: f.full_name.value.trim(), email: f.email.value.trim(), phone: f.phone.value.trim(), role: f.role.value, menus: acc.menus, notify: acc.notify })
      .then(function (r) { m.textContent = r.back ? 'Welcome back. They’re on the team again and the invite is sent.' : 'Invite sent. Their welcome email lists what they can open.'; f.reset(); inviteAccess(); loadTeam(); }).catch(function (err) { m.textContent = err.message; });
  });
  // The front hall shows each person what they can open and which emails they get (Dec 10, 2026, Shaun: onboarding).
  function myAccess() {
    var p = me.profile, rooms = labelsOf(menusFor(p), MENUS), mails = labelsOf(notifyFor(p), NOTIFY);
    $('#myAccess').innerHTML = '<details><summary>What you can open, and your emails</summary><p><b>Your role:</b> ' + (ROLE_NAME[p.role] || p.role) + '. ' + ROLE_SAY[p.role] + '</p>' +
      '<p><b>You can open:</b> ' + AZ.esc(rooms.join(', ') || 'nothing yet') + '</p>' +
      (p.role === 'delivery' ? '<p><b>Emails:</b> Noah emails you each new job, each booked day and the day before.</p>' : '<p><b>Emails you get:</b> ' + AZ.esc(mails.join(', ') || 'none') + '</p>') +
      '<p class="muted small">Need something else? Ask Shaun.</p></details>';
  }


  // ---------- Profit and margin (admins only) ----------
  // Costs live in their own admin-only tables (sale_costs, product_costs), never on the sale itself,
  // so salespeople and customers can't read them.
  var DELIVERY_COST = ''; // set this once Shaun knows what a delivery usually costs us
  var COSTF = ['product_cost', 'sauna_cost', 'warehouse_shipping', 'delivery_cost', 'other_costs'];
  var costList = null;
  function getCostList() {
    if (costList) return Promise.resolve(costList);
    return sb.from('product_costs').select('id,product_type,line_id,model,cost,pad,msrp,sale_price,note').order('product_type').order('model').then(function (r) { costList = r.data || []; return costList; });
  }
  function revenueOf(s) { return num(s.hot_tub_value) + num(s.sauna_total) + num(s.extras_total) + num(s.delivery_fee); }
  // Add-on costs and the commission are filled in by the database when the deal is built.
  function costOf(c) { return COSTF.reduce(function (t, k) { return t + num(c && c[k]); }, 0) + num(c && c.extras_cost) + num(c && c.commission); }
  function pct(x) { return isFinite(x) ? (Math.round(x * 1000) / 10).toFixed(1) + '%' : '-'; }
  // Cost list entries for a model: an exact match, or its finish variants like "Cube 210 (Nero)".
  function matches(type, model) {
    var m = String(model || '').toLowerCase().trim(); if (!m || !costList) return [];
    var exact = costList.filter(function (c) { return c.product_type === type && c.model.toLowerCase() === m; });
    return exact.length ? exact : costList.filter(function (c) { return c.product_type === type && c.model.toLowerCase().indexOf(m + ' (') === 0; });
  }
  function hintFor(el, field, list) {
    el.innerHTML = list.length ? 'Cost list: ' + list.map(function (c) { return '<button type="button" data-f="' + field + '" data-v="' + c.cost + '">' + AZ.esc(c.model) + ' ' + AZ.money(c.cost) + '</button>'; }).join('') : 'Not on the cost list yet';
  }
  var pf = $('#profitForm');
  function profitSums() {
    if (!current) return;
    var c = { extras_cost: current._auto ? current._auto.extras_cost : 0, commission: current._auto ? current._auto.commission : 0 }; COSTF.forEach(function (k) { c[k] = num(pf[k].value); });
    var rev = revenueOf(current), cost = costOf(c), profit = rev - cost, m = rev ? profit / rev : NaN;
    $('#profitSums').innerHTML = [['Sale price before GST and PST', AZ.money(rev)]].concat(c.extras_cost ? [['Add-ons cost (automatic)', AZ.money(c.extras_cost)]] : []).concat(c.commission ? [['Salesperson commission (automatic)', AZ.money(c.commission)]] : []).concat([['Our total cost', AZ.money(cost)], ['Profit', AZ.money(profit), profit >= 0 ? 'good' : 'bad'],  ['Margin', pct(m), profit >= 0 ? 'good' : 'bad']])
      .map(function (r) { return '<div class="strong ' + (r[2] || '') + '"><dt>' + r[0] + '</dt><dd>' + r[1] + '</dd></div>'; }).join('');
  }
  function openProfit(sale) {
    var card = $('#profitCard');
    if (!sale || me.profile.role !== 'admin') { card.hidden = true; return; }
    card.hidden = false; $('#profitMsg').textContent = '';
    var sauna = sale.product_type === 'sauna';
    $('#pcLabel').textContent = (sauna ? 'Sauna cost with heater' : AZ.cap(AZ.noun(sale)) + ' cost') + ' (CAD)';
    $('#scWrap').hidden = sauna || !sale.sauna_model;
    Promise.all([getCostList(), sb.from('sale_costs').select('*').eq('sale_id', sale.id).maybeSingle()]).then(function (res) {
      var saved = res[1].data; sale._auto = { extras_cost: saved ? num(saved.extras_cost) : 0, commission: saved ? num(saved.commission) : 0 };
      var mainList = matches(sale.product_type || 'hot_tub', sauna ? sale.sauna_model : sale.tub_model);
      var addList = !sauna && sale.sauna_model ? matches('sauna', sale.sauna_model) : [];
      hintFor($('#pcHint'), 'product_cost', mainList); hintFor($('#scHint'), 'sauna_cost', addList);
      COSTF.forEach(function (k) { pf[k].value = saved && Number(saved[k]) ? saved[k] : ''; });
      pf.notes.value = (saved && saved.notes) || '';
      // First time: fill the cost from the list when there's exactly one match.
      if (!saved) {
        pf.delivery_cost.value = DELIVERY_COST;
        if (mainList.length === 1) pf.product_cost.value = mainList[0].cost;
        if (addList.length === 1) pf.sauna_cost.value = addList[0].cost;
        $('#profitMsg').textContent = (mainList.length === 1 ? 'Cost filled in from the cost list. ' : '') + 'Add freight, delivery and anything else, then save.';
      }
      profitSums();
    });
  }
  pf.addEventListener('input', profitSums);
  pf.addEventListener('click', function (e) { var b = e.target.closest('button[data-f]'); if (!b) return; pf[b.dataset.f].value = b.dataset.v; profitSums(); });
  $('#profitSave').addEventListener('click', function () {
    var m = $('#profitMsg'); if (!current) return;
    var d = { sale_id: current.id, notes: pf.notes.value.trim() || null, updated_at: new Date().toISOString(), updated_by: me.user.id };
    COSTF.forEach(function (k) { d[k] = num(pf[k].value); });
    m.textContent = 'Saving...';
    sb.from('sale_costs').upsert(d, { onConflict: 'sale_id' }).then(function (r) { m.textContent = r.error ? r.error.message : 'Saved.'; if (!r.error) AZ.toast('Costs saved'); });
  });
  function listProfits(rows) {
    var sold = rows.filter(function (s) { return SIGNED.indexOf(s.status) >= 0; });
    if (!sold.length) return;
    sb.from('sale_costs').select('*').in('sale_id', sold.map(function (s) { return s.id; })).then(function (r) {
      var by = {}; (r.data || []).forEach(function (c) { by[c.sale_id] = c; });
      sold.forEach(function (s) {
        var pc = $('[data-profit="' + s.id + '"]'), mc = $('[data-margin="' + s.id + '"]'); if (!pc) return;
        var c = by[s.id];
        if (!c) { pc.innerHTML = '<span class="muted small">Add costs</span>'; return; }
        var rev = revenueOf(s), profit = rev - costOf(c);
        pc.textContent = AZ.money(profit); pc.className = profit >= 0 ? 'pos' : 'neg';
        mc.textContent = rev ? pct(profit / rev) : '-';
      });
    });
  }


  // ---------- Financials (admins) ----------
  // Sold = signed or further along. A deal counts in the month the customer signed (or the sale date if older).
  var MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  var moneyData = null;
  function soldDate(s) { return new Date(s.customer_signed_at || (s.sale_date + 'T12:00:00')); }
  function unitsOf(s) { return (s.product_type === 'sauna' ? (s.sauna_model ? 1 : 0) : (s.tub_model ? 1 : 0) + (s.sauna_model ? 1 : 0)) || 1; }
  function loadMoney() {
    $('#moneyRows').innerHTML = '<tr><td colspan="9" class="empty">Loading...</td></tr>';
    Promise.all([
      sb.from('sales').select('id,number,status,product_type,tub_model,tub_line,sauna_model,hot_tub_value,sauna_total,extras_total,delivery_fee,sale_date,customer_signed_at,recorded_past,payment_type,deposit,balance,deposit_paid_at,balance_paid_at,salesperson_id,customers(name),profiles!sales_salesperson_id_fkey(full_name,email)').in('status', SIGNED).limit(5000),
      sb.from('sale_costs').select('*').limit(5000),
      sb.from('sale_deal').select('*').limit(5000)
    ]).then(function (res) {
      var costs = {}; (res[1].data || []).forEach(function (c) { costs[c.sale_id] = c; });
      dealsBy = {}; (res[2].data || []).forEach(function (d) { dealsBy[d.sale_id] = d; });
      moneyData = (res[0].data || []).map(function (s) { return { s: s, d: soldDate(s), c: costs[s.id] }; });
      var years = {}; moneyData.forEach(function (x) { years[x.d.getFullYear()] = 1; });
      var now = new Date().getFullYear(); years[now] = 1;
      var sel = $('#moneyYear'), keep = sel.value;
      sel.innerHTML = Object.keys(years).sort().reverse().map(function (y) { return '<option>' + y + '</option>'; }).join('');
      sel.value = keep && years[keep] ? keep : String(now);
      renderMoney();
    });
  }

  // ---------- Commissions and pad check (Financials, admins) ----------
  var dealsBy = {};
  // Paid in full: everything paid on signing, or the balance has been paid.
  function paidInFull(s) {
    if (s.balance_paid_at) return s.balance_paid_at;
    if (s.deposit_paid_at && (s.payment_type === 'full' || num(s.balance) <= 0)) return s.deposit_paid_at;
    return null;
  }
  function repName(s) { return s.profiles ? (s.profiles.full_name || s.profiles.email) : 'No salesperson'; }
  function renderCommissions() {
    var year = Number($('#moneyYear').value);
    var rows = moneyData.filter(function (x) { return dealsBy[x.s.id] && x.d.getFullYear() === year; })
      .sort(function (a, b) { return repName(a.s).localeCompare(repName(b.s)) || b.d - a.d; });
    var sum = {};
    rows.forEach(function (x) {
      var d = dealsBy[x.s.id], n = repName(x.s), st = d.commission_paid_at ? 'paid' : paidInFull(x.s) ? 'owed' : 'waiting';
      x.comm = st; sum[n] = sum[n] || { owed: 0, waiting: 0, paid: 0 }; sum[n][st] += num(d.commission);
    });
    $('#commSum').innerHTML = Object.keys(sum).length ? Object.keys(sum).map(function (n) {
      var t = sum[n];
      return '<div><b>' + AZ.esc(n) + '</b><span class="owed">Owed now ' + AZ.money(t.owed) + '</span><span>Waiting for full payment ' + AZ.money(t.waiting) + '</span><span>Paid in ' + year + ' ' + AZ.money(t.paid) + '</span></div>';
    }).join('') : '';
    var LBL = { owed: '<span class="pill pill-gold">Owed now</span>', waiting: '<span class="pill">Waiting for full payment</span>' };
    $('#commRows').innerHTML = rows.length ? rows.map(function (x) {
      var d = dealsBy[x.s.id];
      var status = x.comm === 'paid' ? '<span class="pill pill-green">Paid ' + AZ.date(d.commission_paid_at) + '</span>' : LBL[x.comm];
      var btn = x.comm === 'owed' ? '<button class="btn btn-ink btn-sm" type="button" data-cpay="' + x.s.id + '">Mark paid</button>' : x.comm === 'paid' ? '<button class="linkbtn" type="button" data-cundo="' + x.s.id + '">Undo</button>' : '';
      return '<tr><td>' + AZ.esc(repName(x.s)) + '</td><td><a href="#sale-' + x.s.id + '">' + x.s.number + '</a></td><td>' + AZ.esc(x.s.customers && x.s.customers.name) + '</td><td>' + AZ.esc(AZ.what(x.s) || '') + '</td><td>' + AZ.date(x.d) + '</td>' +
        '<td class="num">' + AZ.money(d.deal_gp) + '</td><td class="num"><b>' + AZ.money(d.commission) + '</b></td><td>' + status + '</td><td>' + btn + '</td></tr>';
    }).join('') : '<tr><td colspan="9" class="empty">No commissions yet for ' + year + '. They show up here once a deal built with the price list is signed.</td></tr>';
  }
  $('#commRows').addEventListener('click', function (e) {
    var b = e.target.closest('[data-cpay],[data-cundo]'); if (!b) return;
    var id = b.dataset.cpay || b.dataset.cundo, when = b.dataset.cpay ? new Date().toISOString() : null;
    if (b.dataset.cundo && b.dataset.confirm !== '1') { b.dataset.confirm = '1'; b.textContent = 'Tap again to undo'; setTimeout(function () { b.dataset.confirm = ''; b.textContent = 'Undo'; }, 4000); return; }
    sb.from('sale_deal').update({ commission_paid_at: when, updated_at: new Date().toISOString() }).eq('sale_id', id).then(function (r) {
      if (r.error) return AZ.toast(r.error.message);
      dealsBy[id].commission_paid_at = when; AZ.toast(when ? 'Commission marked paid' : 'Commission back to owed'); renderCommissions();
    });
  });
  function renderPads() {
    var year = Number($('#moneyYear').value), by = {};
    moneyData.forEach(function (x) {
      if (x.d.getFullYear() !== year || !x.c) return;
      var pad = num(x.c.pad), spent = num(x.c.warehouse_shipping) + num(x.c.other_costs);
      if (!pad && !spent) return;
      var line = x.s.tub_line || ({ swim_spa: 'Swim spas', mini_pool: 'Mini pools' }[x.s.product_type]) || 'Other';
      by[line] = by[line] || { n: 0, pad: 0, spent: 0 }; by[line].n++; by[line].pad += pad; by[line].spent += spent;
    });
    var keys = Object.keys(by);
    $('#padRows').innerHTML = keys.length ? keys.map(function (k) {
      var t = by[k], diff = t.pad - t.spent;
      return '<tr><td class="model">' + AZ.esc(k) + '</td><td class="num">' + t.n + '</td><td class="num">' + AZ.money(t.pad) + '</td><td class="num">' + AZ.money(t.spent) + '</td><td class="num"><b class="' + (diff < 0 ? 'neg' : 'pos') + '">' + AZ.money(diff) + '</b></td><td class="num">' + AZ.money(diff / t.n) + '</td></tr>';
    }).join('') : '<tr><td colspan="6" class="empty">Nothing to compare yet for ' + year + '. Once deals have a pad and you enter their freight and other costs, it shows here by line.</td></tr>';
  }

  function renderMoney() {
    if (!moneyData) return;
    renderCommissions(); renderPads();
    var year = Number($('#moneyYear').value), thisMonth = new Date().getFullYear() === year ? new Date().getMonth() : 11;
    var m = MONTHS.map(function () { return { units: 0, sold: 0, profit: 0, costedSold: 0, deals: 0, missing: 0 }; });
    moneyData.forEach(function (x) {
      if (x.d.getFullYear() !== year) return;
      var b = m[x.d.getMonth()], rev = revenueOf(x.s);
      b.units += unitsOf(x.s); b.sold += rev; b.deals++;
      if (x.c) { b.profit += rev - costOf(x.c); b.costedSold += rev; } else b.missing++;
    });
    var run = { units: 0, sold: 0, profit: 0, costedSold: 0, deals: 0, missing: 0 };
    var cell = function (v, cls) { return '<td class="num' + (cls ? ' ' + cls : '') + '">' + v + '</td>'; };
    var mg = function (b) { return b.costedSold ? pct(b.profit / b.costedSold) : '-'; };
    var pf = function (b) { return b.costedSold ? AZ.money(b.profit) : '-'; };
    var rows = [];
    for (var i = 0; i <= thisMonth; i++) {
      var b = m[i];
      ['units', 'sold', 'profit', 'costedSold', 'deals', 'missing'].forEach(function (k) { run[k] += b[k]; });
      var flag = b.missing ? ' <span class="muted small" title="Deals without costs saved">(' + b.missing + ' without costs)</span>' : '';
      rows.push('<tr' + (b.deals ? ' class="mrow" data-m="' + i + '" tabindex="0" aria-expanded="false"' : ' class="quiet"') + '><td>' + (b.deals ? '<span class="caret" aria-hidden="true">&#9656;</span> ' : '') + MONTHS[i] + flag + '</td>' +
        cell(b.units || '-') + cell(b.sold ? AZ.money(b.sold) : '-') + cell(pf(b), b.profit < 0 ? 'neg' : '') + cell(mg(b)) +
        cell(run.units || '-', 'ytd') + cell(run.sold ? AZ.money(run.sold) : '-', 'ytd') + cell(pf(run), 'ytd' + (run.profit < 0 ? ' neg' : '')) + cell(mg(run), 'ytd') + '</tr>');
    }
    $('#moneyRows').innerHTML = rows.reverse().join('');
    $('#moneyFoot').innerHTML = '<tr><td><b>' + year + ' total</b></td>' + cell('<b>' + run.units + '</b>') + cell('<b>' + AZ.money(run.sold) + '</b>') + cell('<b>' + pf(run) + '</b>') + cell('<b>' + mg(run) + '</b>') + '<td colspan="4"></td></tr>';
    $('#moneyCards').innerHTML = [['Units sold', run.units], ['Total sold', AZ.money(run.sold)], ['Total profit', pf(run)], ['Margin', mg(run)]]
      .map(function (c) { return '<div class="mcard"><span>' + c[0] + ' in ' + year + '</span><b>' + c[1] + '</b></div>'; }).join('');
    $('#moneyNote').textContent = run.missing
      ? run.missing + ' sold deal' + (run.missing > 1 ? 's' : '') + ' in ' + year + (run.missing > 1 ? " don't" : " doesn't") + ' have costs saved yet, so ' + (run.missing > 1 ? 'they count' : 'it counts') + ' in units and sales but not in profit or margin. Open ' + (run.missing > 1 ? 'each one' : 'it') + ' and save its costs to include it.'
      : 'Every sold deal in ' + year + ' has its costs saved.';
  }
  $('#moneyYear').addEventListener('change', renderMoney);
  function toggleMonth(tr) {
    var open = tr.getAttribute('aria-expanded') === 'true', next = tr.nextElementSibling;
    if (open) { if (next && next.classList.contains('mdetail')) next.remove(); tr.setAttribute('aria-expanded', 'false'); return; }
    var year = Number($('#moneyYear').value), mi = Number(tr.dataset.m);
    var deals = moneyData.filter(function (x) { return x.d.getFullYear() === year && x.d.getMonth() === mi; }).sort(function (a, b) { return a.d - b.d; });
    var rows = deals.map(function (x) {
      var rev = revenueOf(x.s), cost = x.c ? costOf(x.c) : null, profit = cost == null ? null : rev - cost;
      return '<tr data-go="' + x.s.id + '" tabindex="0"><td>#' + x.s.number + (x.s.recorded_past ? ' <span class="pill pill-grey">Past</span>' : '') + '</td><td>' + AZ.esc(x.s.customers ? x.s.customers.name : '') + '</td><td>' + AZ.esc(AZ.what(x.s) || '-') + '</td><td>' + x.d.toLocaleDateString('en-CA', { month: 'short', day: 'numeric' }) + '</td><td>' + AZ.pill(x.s.status) + '</td>' +
        '<td class="num">' + unitsOf(x.s) + '</td><td class="num">' + AZ.money(rev) + '</td><td class="num">' + (cost == null ? '<span class="muted small">Add costs</span>' : AZ.money(cost)) + '</td>' +
        '<td class="num ' + (profit == null ? '' : profit >= 0 ? 'pos' : 'neg') + '">' + (profit == null ? '-' : AZ.money(profit)) + '</td><td class="num">' + (profit == null || !rev ? '-' : pct(profit / rev)) + '</td></tr>';
    }).join('');
    var d = document.createElement('tr'); d.className = 'mdetail';
    d.innerHTML = '<td colspan="9"><table class="saletable dealtable"><thead><tr><th>#</th><th>Customer</th><th>What</th><th>Signed</th><th>Status</th><th class="num">Units</th><th class="num">Sold</th><th class="num">Our cost</th><th class="num">Profit</th><th class="num">Margin</th></tr></thead><tbody>' + rows + '</tbody></table></td>';
    tr.after(d); tr.setAttribute('aria-expanded', 'true');
  }
  $('#moneyRows').addEventListener('click', function (e) {
    var go = e.target.closest('tr[data-go]'); if (go) { location.hash = 'sale-' + go.dataset.go; return; }
    var tr = e.target.closest('tr.mrow'); if (tr) toggleMonth(tr);
  });
  $('#moneyRows').addEventListener('keydown', function (e) {
    if (e.key !== 'Enter') return;
    var go = e.target.closest('tr[data-go]'); if (go) { location.hash = 'sale-' + go.dataset.go; return; }
    var tr = e.target.closest('tr.mrow'); if (tr) toggleMonth(tr);
  });

  // ---------- Record a past sale (admins) ----------
  var pform = $('#pastForm'), pastType = $('#pastType'), pastModel = $('#pastModel'), pastOther = $('#pastModelOther'), pastAddon = $('#pastAddon');
  pastAddon.innerHTML = modelOptions('sauna', 'No sauna').replace('<option value="__other">Other model (type it in)...</option>', '');
  function pastApplyType() {
    var t = pastType.value, sauna = t === 'sauna';
    pastModel.innerHTML = modelOptions(t, 'Choose a ' + AZ.NOUN[t] + '...'); pastOther.hidden = true; pastOther.value = '';
    $('#pastPriceLbl').textContent = AZ.cap(AZ.NOUN[t]) + ' price before GST and PST';
    $('#pastCostLbl').textContent = sauna ? 'Sauna cost with heater' : AZ.cap(AZ.NOUN[t]) + ' cost';
    $$('#pastForm .pastaddon').forEach(function (l) { l.hidden = true; });
    pastHints();
  }
  function pastHints() {
    getCostList().then(function () {
      var t = pastType.value, model = modelVal(pastModel, pastOther);
      var main = matches(t, model), add = matches('sauna', pastAddon.value);
      hintFor($('#pastCostHint'), 'product_cost', main); hintFor($('#pastAddonHint'), 'sauna_cost', add);
      if (main.length === 1 && !pform.product_cost.value) pform.product_cost.value = main[0].cost;
      if (add.length === 1 && !pform.sauna_cost.value) pform.sauna_cost.value = add[0].cost;
      pastSums();
    });
  }
  function pastSums() {
    var sauna = pastType.value === 'sauna';
    var rev = num(pform.price.value) + (sauna ? 0 : num(pform.addon_price.value)) + num(pform.delivery_fee.value);
    var cost = num(pform.product_cost.value) + (sauna ? 0 : num(pform.sauna_cost.value)) + num(pform.warehouse_shipping.value) + num(pform.delivery_cost.value) + num(pform.other_costs.value);
    var profit = rev - cost;
    $('#pastSums').innerHTML = [['Sold before GST and PST', AZ.money(rev)], ['Our total cost', AZ.money(cost)], ['Profit', AZ.money(profit), profit >= 0 ? 'good' : 'bad'], ['Margin', rev ? pct(profit / rev) : '-', profit >= 0 ? 'good' : 'bad']]
      .map(function (r) { return '<div class="strong ' + (r[2] || '') + '"><dt>' + r[0] + '</dt><dd>' + r[1] + '</dd></div>'; }).join('');
  }
  pastType.addEventListener('change', function () { pform.product_cost.value = ''; pastApplyType(); });
  pastModel.addEventListener('change', function () { pastOther.hidden = pastModel.value !== '__other'; if (!pastOther.hidden) pastOther.focus(); pform.product_cost.value = ''; pastHints(); });
  pastOther.addEventListener('change', function () { pform.product_cost.value = ''; pastHints(); });
  pastAddon.addEventListener('change', function () { pform.sauna_cost.value = ''; pastHints(); });
  pform.addEventListener('input', pastSums);
  pform.addEventListener('click', function (e) { var b = e.target.closest('button[data-f]'); if (!b) return; pform[b.dataset.f].value = b.dataset.v; pastSums(); });
  $('#pastOpen').addEventListener('click', function () {
    $('#pastCard').hidden = false; pform.reset(); pform.delivery_cost.value = DELIVERY_COST; pform.querySelector('.formmsg').textContent = '';
    pastApplyType(); pform.name.focus();
  });
  $('#pastCancel').addEventListener('click', function () { $('#pastCard').hidden = true; });
  pform.addEventListener('submit', function (e) {
    e.preventDefault();
    var m = pform.querySelector('.formmsg'), sauna = pastType.value === 'sauna';
    var body = {
      name: pform.name.value, email: pform.email.value, cell: pform.cell.value, city_pc: pform.city_pc.value, sale_date: pform.sale_date.value,
      status: pform.status.value, product_type: pastType.value, model: modelVal(pastModel, pastOther), price: pform.price.value,
      addon_model: sauna ? null : pastAddon.value || null, addon_price: sauna ? 0 : pform.addon_price.value, delivery_fee: pform.delivery_fee.value, notes: pform.notes.value,
      costs: { product_cost: pform.product_cost.value, sauna_cost: sauna ? 0 : pform.sauna_cost.value, warehouse_shipping: pform.warehouse_shipping.value, delivery_cost: pform.delivery_cost.value, other_costs: pform.other_costs.value }
    };
    m.textContent = 'Saving...';
    AZ.api('past-sale', body).then(function (r) {
      AZ.toast('Past sale #' + r.number + ' saved'); $('#pastCard').hidden = true;
      var y = (pform.sale_date.value || '').slice(0, 4); loadMoney(); if (y) setTimeout(function () { if ($('#moneyYear').querySelector('option[value="' + y + '"]')) { $('#moneyYear').value = y; renderMoney(); } }, 600);
    }).catch(function (err) { m.textContent = err.message; });
  });

  // ---------- Products tab (admins): settings, line pads, price list, add-ons ----------
  var CAT = { hot_tub: 'Hot tub', swim_spa: 'Swim spa', mini_pool: 'Mini pool', sauna: 'Sauna' };
  var costCat = '', lines = [], pset = { commission_pct: 25, min_margin_pct: 40, website_prices: 'off' };
  var DEFAULT_LINE = { swim_spa: 'Swim spas', mini_pool: 'Mini pools' };
  // Which line a model belongs to, from the website's own catalogue.
  var lineOfModel = (function () {
    var m = {}, P = window.AZ_PRODUCTS || {};
    Object.keys(P).forEach(function (t) { (P[t].groups || []).forEach(function (g) { (g.items || []).forEach(function (it) { m[t + '|' + it.n.toLowerCase()] = g.name || DEFAULT_LINE[t] || ''; }); }); });
    return function (type, model) { return m[type + '|' + String(model || '').toLowerCase()] || DEFAULT_LINE[type] || ''; };
  })();
  function lineId(type, name) { var l = lines.filter(function (x) { return x.product_type === type && x.name === name; })[0]; return l ? l.id : null; }
  function lineById(id) { return lines.filter(function (x) { return x.id === id; })[0] || null; }
  function calc(cost, pad, price) {
    cost = +cost || 0; pad = +pad || 0;
    // The floor is on TRUE cost (not the padded sales cost): price must keep the minimum margin over what we pay.
    var sales = cost + pad, o = { sales: sales, min: Math.ceil(cost / (1 - pset.min_margin_pct / 100)) };
    if (price == null || price === '' || !+price) return o;
    // The pad lowers the salesperson's GP but stays with the business: our profit is price - true cost (- commission).
    price = +price; o.price = price; o.gp = price - sales; o.margin = o.gp / price * 100;
    o.comm = o.gp > 0 ? o.gp * pset.commission_pct / 100 : 0;
    o.before = price - cost; o.beforeMargin = o.before / price * 100; o.profit = o.before - o.comm; o.low = cost > 0 && price < o.min;
    return o;
  }
  var dash = '<span class="muted">-</span>';
  // Re-draw a table without losing the box the person just tabbed into.
  function redraw(tb, html) {
    var ae = document.activeElement, keep = null;
    if (ae && tb.contains(ae) && ae.dataset) { var tr = ae.closest('tr'); keep = { row: tr && (tr.dataset.cost || tr.dataset.addon || tr.dataset.line), f: ae.dataset.f || (ae.hasAttribute('data-offer') ? 'offer' : '') }; }
    tb.innerHTML = html;
    if (keep && keep.row) {
      var row = tb.querySelector('tr[data-cost="' + keep.row + '"],tr[data-addon="' + keep.row + '"],tr[data-line="' + keep.row + '"]');
      var el = row && row.querySelector(keep.f === 'offer' ? '[data-offer]' : '[data-f="' + keep.f + '"]'); if (el) el.focus();
    }
  }
  function gpCells(o) {
    if (o.gp == null) return '<td class="num g-sales">' + dash + '</td><td class="num g-sales">' + dash + '</td><td class="num g-admin">' + dash + '</td><td class="num g-admin">' + dash + '</td>';
    return '<td class="num g-sales"><b class="' + (o.gp < 0 ? 'neg' : '') + '">' + AZ.money(o.gp) + '</b><span class="pct">' + (Math.round(o.margin * 10) / 10) + '%</span></td>' +
      '<td class="num g-sales">' + AZ.money(o.comm) + '</td><td class="num g-admin"><b class="' + (o.before < 0 ? 'neg' : '') + '">' + AZ.money(o.before) + '</b><span class="pct">' + (Math.round(o.beforeMargin * 10) / 10) + '% margin</span></td><td class="num g-admin"><b class="' + (o.profit < 0 ? 'neg' : '') + '">' + AZ.money(o.profit) + '</b><span class="pct">' + (Math.round(o.profit / o.price * 1000) / 10) + '% margin</span></td>';
  }
  function moneyInput(c, f, label) {
    var v = c[f] == null ? '' : c[f];
    return '<input type="number" step="0.01" min="0" inputmode="decimal" data-f="' + f + '" value="' + v + '" aria-label="' + label + ' of ' + AZ.esc(c.model || c.name) + '">';
  }
  function lineSelect(c) {
    var opts = lines.filter(function (l) { return l.product_type === c.product_type; });
    return '<select data-f="line_id" aria-label="Line for ' + AZ.esc(c.model) + '"><option value="">No line</option>' + opts.map(function (l) { return '<option value="' + l.id + '"' + (l.id === c.line_id ? ' selected' : '') + '>' + AZ.esc(l.name) + '</option>'; }).join('') + '</select>';
  }

  function loadPricing() {
    return Promise.all([sb.rpc('pricing_settings'), sb.from('product_lines').select('*').order('sort').order('name')]).then(function (res) {
      if (res[0].data) pset = res[0].data;
      lines = res[1].data || [];
      $('#setCommission').value = pset.commission_pct; $('#setMargin').value = pset.min_margin_pct;
      $('#setWebsite').checked = pset.website_prices === 'on'; $('#setWebsiteLbl').textContent = pset.website_prices === 'on' ? 'Showing' : 'Hidden';
      redraw($('#lineRows'), lines.map(function (l) {
        return '<tr data-line="' + l.id + '"><td class="model">' + AZ.esc(l.name) + ' <span class="muted small">' + CAT[l.product_type] + '</span></td>' +
          '<td class="num"><span class="padbox">$<input type="number" step="0.01" min="0" inputmode="decimal" data-f="pad" value="' + l.pad + '" aria-label="Pad for ' + AZ.esc(l.name) + '"></span></td>' +
          '<td><label class="switch"><input type="checkbox" data-f="show_price"' + (l.show_price ? ' checked' : '') + '><span>' + (l.show_price ? 'Yes' : 'No') + '</span></label></td><td class="muted">' + AZ.esc(l.manufacturer) + '</td></tr>';
      }).join(''));
      $('#costAddLine').innerHTML = lines.map(function (l) { return '<option value="' + l.id + '">' + AZ.esc(l.name) + ' (' + CAT[l.product_type] + ')</option>'; }).join('');
    });
  }
  function loadProducts() { loadPricing().then(function () { loadCosts(); loadAddons(); }); }
  function putSettings(d) {
    return sb.rpc('pricing_settings_put', { commission_pct: d.c == null ? null : d.c, min_margin_pct: d.m == null ? null : d.m, website_prices: d.w || null })
      .then(function (r) { if (r.error) { AZ.toast(r.error.message); return; } return sb.rpc('pricing_settings').then(function (s) { if (s.data) pset = s.data; loadCosts(); loadAddons(); }); });
  }
  $('#setCommission').addEventListener('change', function () { putSettings({ c: num(this.value) }).then(function () { AZ.toast('Commission saved'); }); });
  $('#setMargin').addEventListener('change', function () { putSettings({ m: num(this.value) }).then(function () { AZ.toast('Lowest margin saved'); }); });
  $('#setWebsite').addEventListener('change', function () {
    var on = this.checked; $('#setWebsiteLbl').textContent = on ? 'Showing' : 'Hidden';
    putSettings({ w: on ? 'on' : 'off' }).then(function () { AZ.toast(on ? 'Prices are showing on the website' : 'Prices are hidden on the website'); });
  });
  $('#lineRows').addEventListener('change', function (e) {
    var tr = e.target.closest('tr[data-line]'); if (!tr || !e.target.dataset.f) return;
    var f = e.target.dataset.f, d = { updated_at: new Date().toISOString() };
    d[f] = f === 'pad' ? num(e.target.value) : e.target.checked;
    sb.from('product_lines').update(d).eq('id', tr.dataset.line).then(function (r) {
      if (r.error) return AZ.toast(r.error.message);
      if (f === 'show_price') e.target.nextElementSibling.textContent = d.show_price ? 'Yes' : 'No';
      AZ.toast(f === 'pad' ? 'Pad saved' : 'Saved'); loadPricing().then(loadCosts);
    });
  });

  function loadCosts() {
    costList = null;
    getCostList().then(function (list) {
      // Give models without a line the one the website lists them under.
      list.forEach(function (c) {
        if (c.line_id) return; var id = lineId(c.product_type, lineOfModel(c.product_type, c.model));
        if (id) { c.line_id = id; sb.from('product_costs').update({ line_id: id }).eq('id', c.id).then(function () {}); }
      });
      // Group by line in line order (Series One, Two, Three, swim spas, mini pools), models in the website's order.
      var order = {}, P = window.AZ_PRODUCTS || {};
      Object.keys(P).forEach(function (t) { (P[t].groups || []).forEach(function (g) { (g.items || []).forEach(function (it, i) { order[t + '|' + it.n.toLowerCase()] = i; }); }); });
      var lsort = function (c) { var l = lineById(c.line_id); return l ? l.sort : 9999; };
      var rows = list.filter(function (c) { return !costCat || c.product_type === costCat; }).sort(function (a, b) {
        var oa = order[a.product_type + '|' + a.model.toLowerCase()], ob = order[b.product_type + '|' + b.model.toLowerCase()];
        return lsort(a) - lsort(b) || (oa == null ? 999 : oa) - (ob == null ? 999 : ob) || a.model.localeCompare(b.model);
      });
      var lastLine = null;
      redraw($('#costRows'), rows.length ? rows.map(function (c) {
        var head = '';
        if (c.line_id !== lastLine) {
          lastLine = c.line_id; var ln = lineById(c.line_id);
          head = '<tr class="linehead"><td colspan="14">' + (ln ? AZ.esc(ln.name) + '<span>' + CAT[ln.product_type] + 's &middot; line pad ' + AZ.money(ln.pad) + ' per unit, unless a model has its own</span>' : 'No line yet<span>Pick a line for these models</span>') + '</td></tr>';
        }
        return head + rowFor(c);
      }).join('') : '<tr><td colspan="14" class="empty">' + (list.length ? 'Nothing in this category yet.' : 'No models yet. Upload your price sheet, or add a model.') + '</td></tr>');
    });
  }
  function rowFor(c) {
    {
        var l = lineById(c.line_id), pad = c.pad != null ? +c.pad : l ? +l.pad : 0, o = calc(c.cost, pad, c.sale_price);
        var save = c.msrp != null && c.sale_price != null ? AZ.money(c.msrp - c.sale_price) : dash;
        return '<tr data-cost="' + c.id + '"' + (o.low ? ' class="low"' : '') + '><td>' + lineSelect(c) + '</td><td class="model">' + AZ.esc(c.model) +
          (o.low ? '<span class="lowtag">Under the ' + pset.min_margin_pct + '% floor. Lowest price ' + AZ.money(o.min) + '</span>' : '') + '</td>' +
          '<td class="num g-admin">' + moneyInput(c, 'cost', 'True cost') + '</td><td class="num g-admin"><input type="number" step="0.01" min="0" inputmode="decimal" data-f="pad" value="' + (c.pad == null ? '' : c.pad) + '" placeholder="' + (l ? +l.pad : 0) + '" title="Leave empty to use the line\u2019s pad" aria-label="Pad for ' + AZ.esc(c.model) + ' (empty uses the line pad)"></td><td class="num">' + AZ.money(o.sales) + '</td>' +
          '<td class="num">' + moneyInput(c, 'msrp', 'MSRP') + '</td><td class="num">' + moneyInput(c, 'sale_price', 'Zen price') + '</td><td class="num">' + save + '</td>' +
          gpCells(o) + '<td class="src">' + AZ.esc(c.note || '') + '</td><td><button class="linkbtn" type="button" data-del="' + c.id + '">Remove</button></td></tr>';
    }
  }
  $('#costCat').addEventListener('click', function (e) {
    var b = e.target.closest('[data-cat]'); if (!b) return;
    costCat = b.dataset.cat; $$('#costCat button').forEach(function (x) { x.classList.toggle('on', x === b); }); loadCosts();
  });
  $('#costRows').addEventListener('change', function (e) {
    var tr = e.target.closest('tr[data-cost]'), f = e.target.dataset.f; if (!tr || !f) return;
    var raw = e.target.value.trim(), d = { updated_at: new Date().toISOString(), updated_by: me.user.id };
    d[f] = f === 'line_id' ? (raw || null) : f === 'cost' ? num(raw) : (raw === '' ? null : num(raw));
    if (f === 'cost') d.note = 'Edited in the portal';
    sb.from('product_costs').update(d).eq('id', tr.dataset.cost).then(function (r) {
      if (r.error) return AZ.toast(r.error.message);
      AZ.toast({ cost: 'True cost', pad: 'Pad', msrp: 'MSRP', sale_price: 'Zen price', line_id: 'Line' }[f] + ' saved'); loadCosts();
    });
  });
  $('#costRows').addEventListener('click', function (e) {
    var b = e.target.closest('[data-del]'); if (!b) return;
    if (b.dataset.confirm !== '1') { b.dataset.confirm = '1'; b.textContent = 'Tap again'; setTimeout(function () { b.dataset.confirm = ''; b.textContent = 'Remove'; }, 4000); return; }
    sb.from('product_costs').delete().eq('id', b.dataset.del).then(function (r) { if (r.error) return AZ.toast(r.error.message); loadCosts(); });
  });
  $('#costAddOpen').addEventListener('click', function () { var f = $('#costAdd'); f.hidden = false; f.reset(); f.model.focus(); });
  $('#costAddCancel').addEventListener('click', function () { $('#costAdd').hidden = true; });
  $('#costAdd').addEventListener('submit', function (e) {
    e.preventDefault(); var f = e.target, opt = function (v) { return v.trim() === '' ? null : num(v); }, l = lineById(f.line_id.value);
    sb.from('product_costs').insert({ product_type: l ? l.product_type : 'hot_tub', line_id: l ? l.id : null, model: f.model.value.trim(), cost: num(f.cost.value), msrp: opt(f.msrp.value), sale_price: opt(f.sale_price.value), note: 'Added in the portal', updated_by: me.user.id })
      .then(function (r) {
        if (r.error) return AZ.toast(/duplicate|unique/i.test(r.error.message) ? 'That model is already on the list.' : r.error.message);
        AZ.toast(f.model.value.trim() + ' added'); f.hidden = true; loadCosts();
      });
  });

  function loadAddons() {
    sb.from('addons').select('*').order('sort').order('name').then(function (r) {
      if (r.error) { $('#addonRows').innerHTML = '<tr><td colspan="11" class="empty">' + AZ.esc(r.error.message) + '</td></tr>'; return; }
      var list = r.data || [];
      redraw($('#addonRows'), list.length ? list.map(function (a) {
        var o = calc(a.cost, a.pad, a.sale_price); o.low = false; // The lowest-margin rule is for hot tubs, swim spas and mini pools, not add-ons.
        return '<tr data-addon="' + a.id + '"' + (a.offered ? '' : ' class="off"') + '><td class="model">' + AZ.esc(a.name) + '</td>' +
          '<td class="num g-admin">' + moneyInput(a, 'cost', 'True cost') + '</td><td class="num g-admin">' + moneyInput(a, 'pad', 'Pad') + '</td><td class="num">' + AZ.money(o.sales) + '</td>' +
          '<td class="num">' + moneyInput(a, 'sale_price', 'Sale price') + '</td>' + gpCells(o) +
          '<td><label class="switch"><input type="checkbox" data-offer' + (a.offered ? ' checked' : '') + ' aria-label="We offer ' + AZ.esc(a.name) + '"><span>' + (a.offered ? 'Yes' : 'No') + '</span></label></td>' +
          '<td><button class="linkbtn" type="button" data-adel="' + a.id + '">Remove</button></td></tr>';
      }).join('') : '<tr><td colspan="11" class="empty">No add-ons yet. Add a cover lifter, steps or delivery.</td></tr>');
    });
  }
  $('#addonRows').addEventListener('change', function (e) {
    var tr = e.target.closest('tr[data-addon]'); if (!tr) return;
    var d = { updated_at: new Date().toISOString(), updated_by: me.user.id }, what;
    if (e.target.matches('[data-offer]')) { d.offered = e.target.checked; what = d.offered ? 'Offered' : 'No longer offered'; }
    else if (e.target.dataset.f) { var f = e.target.dataset.f, raw = e.target.value.trim(); d[f] = f === 'sale_price' ? (raw === '' ? null : num(raw)) : num(raw); what = { cost: 'True cost', pad: 'Pad', sale_price: 'Sale price' }[f] + ' saved'; }
    else return;
    sb.from('addons').update(d).eq('id', tr.dataset.addon).then(function (r) { if (r.error) return AZ.toast(r.error.message); AZ.toast(what); loadAddons(); });
  });
  $('#addonRows').addEventListener('click', function (e) {
    var b = e.target.closest('[data-adel]'); if (!b) return;
    if (b.dataset.confirm !== '1') { b.dataset.confirm = '1'; b.textContent = 'Tap again'; setTimeout(function () { b.dataset.confirm = ''; b.textContent = 'Remove'; }, 4000); return; }
    sb.from('addons').delete().eq('id', b.dataset.adel).then(function (r) { if (r.error) return AZ.toast(r.error.message); loadAddons(); });
  });
  $('#addonAddOpen').addEventListener('click', function () { var f = $('#addonAdd'); f.hidden = false; f.reset(); f.name.focus(); });
  $('#addonAddCancel').addEventListener('click', function () { $('#addonAdd').hidden = true; });
  $('#addonAdd').addEventListener('submit', function (e) {
    e.preventDefault(); var f = e.target, name = f.name.value.trim();
    sb.from('addons').insert({ name: name, cost: num(f.cost.value), pad: num(f.pad.value), sale_price: f.sale_price.value.trim() === '' ? null : num(f.sale_price.value), updated_by: me.user.id }).then(function (r) {
      if (r.error) return AZ.toast(/duplicate|unique/i.test(r.error.message) ? 'That add-on is already on the list.' : r.error.message);
      AZ.toast(name + ' added'); f.hidden = true; loadAddons();
    });
  });

  $('#costDownload').addEventListener('click', function () {
    getCostList().then(function (list) {
      var q = function (v) { return '"' + String(v == null ? '' : v).replace(/"/g, '""') + '"'; };
      var csv = 'Category,Line,Model,True cost (CAD),Pad,Sales cost,MSRP,Zen price,They save,Salesperson GP,Margin %,Commission,Your profit,Source\n' + list.map(function (c) {
        var l = lineById(c.line_id), pad = c.pad != null ? +c.pad : l ? +l.pad : 0, o = calc(c.cost, pad, c.sale_price), r2 = function (x) { return x == null ? '' : (Math.round(x * 100) / 100).toFixed(2); };
        return [CAT[c.product_type], l ? l.name : '', c.model, c.cost, pad, r2(o.sales), c.msrp, c.sale_price, c.msrp != null && c.sale_price != null ? r2(c.msrp - c.sale_price) : '', r2(o.gp), o.margin == null ? '' : o.margin.toFixed(1), r2(o.comm), r2(o.profit), c.note].map(q).join(',');
      }).join('\n');
      var a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' })); a.download = 'aquazen-price-list.csv'; a.click();
    });
  });
  function loadXlsx() {
    if (window.XLSX) return Promise.resolve(window.XLSX);
    return new Promise(function (ok, fail) {
      var sc = document.createElement('script'); sc.src = 'https://cdn.jsdelivr.net/npm/xlsx@0.18.5/dist/xlsx.full.min.js';
      sc.onload = function () { ok(window.XLSX); }; sc.onerror = function () { fail(new Error("Couldn't load the spreadsheet reader. Check your connection and try again.")); };
      document.head.appendChild(sc);
    });
  }
  // Reads the AquaSolus price sheet, or any sheet with Model and Cost columns.
  function parseSheet(rows, sheetName, rate) {
    var out = [], hdr = -1, mCol = -1, cCol = -1, catCol = -1, usd = false, sect = null;
    var low = function (v) { return String(v == null ? '' : v).toLowerCase().replace(/\s+/g, ' ').trim(); };
    var catOf = function (t) { t = low(t); return /swim/.test(t) ? 'swim_spa' : /mini ?pool/.test(t) ? 'mini_pool' : /sauna|hekla/.test(t) ? 'sauna' : /hot ?tub|spa|deluxe|premium|luxury/.test(t) ? 'hot_tub' : null; };
    for (var i = 0; i < rows.length && hdr < 0; i++) {
      var r = rows[i] || [];
      for (var j = 0; j < r.length; j++) if (/^model/.test(low(r[j]))) { hdr = i; mCol = j; break; }
    }
    if (hdr < 0) return { error: 'No "Model" column found in ' + sheetName + '.' };
    var h = (rows[hdr] || []).map(low), pick = function (test) { for (var k = 0; k < h.length; k++) if (test(h[k])) return k; return -1; };
    cCol = pick(function (t) { return /(cdn|cad)/.test(t) && /landed/.test(t); });
    if (cCol < 0) cCol = pick(function (t) { return /(cdn|cad)/.test(t) && /cost/.test(t); });
    if (cCol < 0) { cCol = pick(function (t) { return /landed/.test(t) && /usd/.test(t); }); usd = cCol >= 0; }
    if (cCol < 0) { cCol = pick(function (t) { return /cost|trade|price/.test(t) && !/retail|sale|msrp|map/.test(t); }); usd = cCol >= 0 && /usd/.test(h[cCol]); }
    catCol = pick(function (t) { return /^(category|type|product)/.test(t); });
    var msrpCol = pick(function (t) { return /msrp|retail/.test(t); }), saleCol = pick(function (t) { return /sale ?price|selling|our price/.test(t); });
    var money = function (x) { var n = typeof x === 'number' ? x : parseFloat(String(x == null ? '' : x).replace(/[$,\s]/g, '')); return isFinite(n) && n > 0 ? Math.round(n * 100) / 100 : null; };
    if (cCol < 0) return { error: 'No cost column found in ' + sheetName + '.' };
    var sheetCat = catOf(sheetName);
    for (var n = hdr + 1; n < rows.length; n++) {
      var row = rows[n] || [], name = String(row[mCol] == null ? '' : row[mCol]).trim(), v = row[cCol];
      if (!name) continue;
      if ((v === '' || v == null) && row.filter(function (x) { return x !== '' && x != null; }).length === 1) { sect = catOf(name) || sect; continue; }
      var cost = typeof v === 'number' ? v : parseFloat(String(v).replace(/[$,\s]/g, ''));
      if (!isFinite(cost) || cost <= 0) continue;
      var model = name.replace(/\s+Professional\b/i, ' Pro').replace(/^Palmero$/i, 'Palermo');
      var cat = (catCol >= 0 && catOf(row[catCol])) || sect || sheetCat || 'hot_tub';
      out.push({ product_type: cat, model: model, cost: Math.round((usd ? cost * rate : cost) * 100) / 100,
        msrp: msrpCol >= 0 && msrpCol !== cCol ? money(row[msrpCol]) : null, sale_price: saleCol >= 0 && saleCol !== cCol ? money(row[saleCol]) : null,
        note: sheetName + ': ' + String(rows[hdr][cCol]).replace(/\s+/g, ' ').trim() + (usd ? ' x ' + rate : '') });
    }
    return { rows: out };
  }
  var pending = null;
  $('#costFile').addEventListener('change', function () {
    var f = this.files[0], m = $('#costMsg'); if (!f) return;
    var rate = num($('#costRate').value) || 1;
    m.textContent = 'Reading ' + f.name + '...';
    loadXlsx().then(function (X) { return f.arrayBuffer().then(function (buf) { return X.read(buf, { type: 'array' }); }); }).then(function (wb) {
      var all = [], errs = [];
      wb.SheetNames.forEach(function (sn) {
        var rows = window.XLSX.utils.sheet_to_json(wb.Sheets[sn], { header: 1, raw: true, defval: '' });
        var p = parseSheet(rows, sn, rate); if (p.error) errs.push(p.error); else all = all.concat(p.rows);
      });
      $('#costFile').value = '';
      if (!all.length) { m.textContent = errs.join(' ') || 'No costs found in that file.'; return; }
      pending = all; m.textContent = '';
      var byCat = {}; all.forEach(function (r) { byCat[r.product_type] = (byCat[r.product_type] || 0) + 1; });
      $('#costPreview').innerHTML = '<div class="costpreview"><p><b>Found ' + all.length + ' costs</b> (' + Object.keys(byCat).map(function (k) { return byCat[k] + ' ' + CAT[k].toLowerCase() + (byCat[k] > 1 ? 's' : ''); }).join(', ') + ').</p>' +
        '<p class="muted small">' + all.slice(0, 6).map(function (r) { return AZ.esc(r.model) + ' ' + AZ.money(r.cost); }).join(', ') + (all.length > 6 ? ', ...' : '') + '</p>' +
        '<div class="formactions"><button class="btn btn-gold" type="button" id="costApply">Save these costs</button><button class="linkbtn" type="button" id="costCancel">Cancel</button></div></div>';
      $('#costApply').onclick = applyCosts; $('#costCancel').onclick = function () { pending = null; $('#costPreview').innerHTML = ''; };
    }).catch(function (err) { m.textContent = err.message; });
  });
  function applyCosts() {
    if (!pending) return;
    var m = $('#costMsg'), rows = pending; pending = null; $('#costPreview').innerHTML = ''; m.textContent = 'Saving...';
    costList = null;
    getCostList().then(function (list) {
      var key = function (t, mo) { return t + '|' + mo.toLowerCase(); }, have = {};
      list.forEach(function (c) { have[key(c.product_type, c.model)] = c.id; });
      var now = new Date().toISOString(), ins = [], ups = [];
      rows.forEach(function (r) {
        var d = { product_type: r.product_type, model: r.model, cost: r.cost, note: r.note, updated_at: now, updated_by: me.user.id };
        var lid = lineId(r.product_type, lineOfModel(r.product_type, r.model)); if (lid && !have[key(r.product_type, r.model)]) d.line_id = lid;
        if (r.msrp != null) d.msrp = r.msrp;
        if (r.sale_price != null) d.sale_price = r.sale_price;
        var id = have[key(r.product_type, r.model)];
        if (id) ups.push(sb.from('product_costs').update(d).eq('id', id)); else ins.push(d);
      });
      if (ins.length) ups.push(sb.from('product_costs').insert(ins));
      return Promise.all(ups).then(function (res) {
        var bad = res.filter(function (x) { return x.error; });
        m.textContent = bad.length ? bad[0].error.message : 'Saved ' + rows.length + ' costs (' + ins.length + ' new, ' + (rows.length - ins.length) + ' updated).';
        loadCosts();
      });
    });
  }


  // ---------- Deliveries: serial number and photos on delivery day ----------
  var delivs = [], plans = [];
  var crews = null;
  function loadDeliveries() {
    var role = me.profile.role;
    if (role !== 'delivery' && !crews) AZ.api('delivery-teams', {}).then(function (r) { crews = r.teams || []; if (delivs.length) renderDeliveries(); }).catch(function () { crews = []; });
    if (role !== 'staff') loadRatings();
    loadCalendar();
    if (role === 'delivery') crewMe();
    AZ.api('deliveries', {}).then(function (r) { delivs = r.deliveries || []; plans = r.plans || []; renderDeliveries(); })
      .catch(function (e) { $('#delivList').innerHTML = '<div class="card"><p>' + AZ.esc(e.message) + '</p></div>'; });
  }
  function renderDeliveries() {
    var today = new Date().toLocaleDateString('en-CA');
    var groups = [['Today', function (s) { return s.status !== 'delivered' && s.delivery_date === today; }],
      ['Booked', function (s) { return s.status !== 'delivered' && s.delivery_date && s.delivery_date !== today; }],
      ['Not booked yet', function (s) { return s.status !== 'delivered' && !s.delivery_date; }],
      ['Delivered in the last two weeks', function (s) { return s.status === 'delivered'; }]];
    var html = groups.map(function (g) {
      var rows = delivs.filter(g[1]); if (!rows.length) return '';
      return '<h3 class="delivgroup">' + g[0] + ' <span>' + rows.length + '</span></h3>' + rows.map(delivCard).join('');
    }).join('');
    var ph = plans.length ? '<h3 class="delivgroup">Plan a delivery, before they buy <span>' + plans.length + '</span></h3>' + plans.map(planCard).join('') : '';
    $('#delivList').innerHTML = ph + html || '<div class="card"><p>Nothing to deliver right now. Paid and booked tubs show up here.</p></div>';
  }
  function delivCard(s) {
    var c = s.customers || {}, done = s.status === 'delivered', addr = [c.address, c.city_pc].filter(Boolean).join(', ');
    var ex = (s.extras || []).map(function (x) { return x.name; });
    var specs = [s.shell_colour && 'Shell ' + s.shell_colour, s.siding && 'Siding ' + s.siding, s.spa_cover && 'Cover ' + s.spa_cover].filter(Boolean).concat(ex.length ? ['With ' + ex.join(', ')] : []);
    return '<article class="card deliv' + (done ? ' done' : '') + '" data-deliv="' + s.id + '">' +
      '<div class="deliv-head"><div><p class="eyebrow">#' + s.number + ' &middot; ' + (s.delivery_date ? AZ.dayLabel(s.delivery_date) : (s.delivery_window ? 'Asked for ' + AZ.windowLabel(s.delivery_window) : 'Not booked')) + '</p>' +
      '<h3>' + AZ.esc(c.name || ('Delivery #' + s.number)) + '</h3><p class="deliv-what">' + AZ.esc([s.tub_make, s.tub_model, AZ.noun(s)].filter(Boolean).join(' ')) + '</p>' + (specs.length ? '<p class="muted small">' + AZ.esc(specs.join(' · ')) + '</p>' : '') + jobHtml(s) + '</div>' +
      (done ? AZ.pill('delivered') : (me.profile.role !== 'delivery' && Number(s.balance) > 0 && !s.balance_paid_at ? '<span class="pill pill-gold">Balance owing</span>' : '')) + '</div>' +
      '<p class="deliv-contact">' + (addr ? '<a href="https://maps.google.com/?q=' + encodeURIComponent(addr) + '" target="_blank" rel="noopener">' + AZ.esc(addr) + '</a>' : '') + (c.cell ? ' &nbsp; <a href="tel:' + AZ.esc(c.cell.replace(/[^\d+]/g, '')) + '">' + AZ.esc(c.cell) + '</a>' : '') + '</p>' +

      acceptHtml(s) +
      accessView(s) +
      crewPicker(s) +
      '<div class="form"><div class="grid2"><label>Serial number<input data-dserial value="' + AZ.esc(s.serial_number || '') + '" placeholder="On the label in the equipment bay" autocomplete="off"></label>' +
      '<label>Delivery notes<input data-dnotes value="' + AZ.esc(s.delivery_notes || '') + '" placeholder="Anything worth remembering" autocomplete="off"></label></div></div>' +
      photoBlock(s) +
      '<div class="formactions"><button class="btn btn-line" type="button" data-dsave>Save</button>' + (done ? '' : '<button class="btn btn-gold" type="button" data-ddeliver>Mark delivered</button>') + '<p class="formmsg" data-dmsg role="status" aria-live="polite"></p></div>' +
      '</article>';
  }
  // ---- The delivery calendar (Dec 15, 2026, Shaun): every booked delivery day. Tap a day to see what's on it. ----
  var cal = { items: [], today: '', month: '', pick: '', off: [] };
  var WDAYS = ['Sundays', 'Mondays', 'Tuesdays', 'Wednesdays', 'Thursdays', 'Fridays', 'Saturdays'];
  // A crew's days off (Dec 15, 2026, Shaun): every week on some weekdays, and specific dates.
  function offOn(o, day) { var wd = new Date(day + 'T12:00:00').getDay(); return (o.days || []).indexOf(wd) >= 0 || (o.dates || []).indexOf(day) >= 0; }
  function myOff() { return cal.off.filter(function (o) { return o.id === me.user.id; })[0] || { id: me.user.id, days: [], dates: [] }; }
  function saveOff(o) {
    AZ.api('crew-profile', { blackout: { days: o.days, dates: o.dates } }).then(function (r) { o.days = r.blackout.days; o.dates = r.blackout.dates; drawCalendar(); AZ.toast('Saved. The sales team will see it.'); })
      .catch(function (err) { AZ.toast(err.message); loadCalendar(); });
  }
  function loadCalendar() {
    AZ.api('delivery-calendar', {}).then(function (r) {
      cal.items = r.items || []; cal.off = r.blackouts || []; cal.today = r.today || new Date().toLocaleDateString('en-CA');
      if (!cal.month) { cal.month = cal.today.slice(0, 7); var next = cal.items.filter(function (x) { return x.date >= cal.today; })[0]; cal.pick = next ? next.date : cal.today; }
      drawCalendar();
    }).catch(function () { $('#delivCal').hidden = true; });
  }
  function drawCalendar() {
    var y = +cal.month.slice(0, 4), mo = +cal.month.slice(5, 7) - 1, first = new Date(y, mo, 1), days = new Date(y, mo + 1, 0).getDate();
    var by = {}, isCrew = me.profile.role === 'delivery'; cal.items.forEach(function (x) { (by[x.date] = by[x.date] || []).push(x); });
    var pad2 = function (n) { return (n < 10 ? '0' : '') + n; }, cells = '';
    for (var i = 0; i < first.getDay(); i++) cells += '<span class="cal-d off"></span>';
    for (var d = 1; d <= days; d++) {
      var key = y + '-' + pad2(mo + 1) + '-' + pad2(d), its = by[key] || [], mine = its.some(function (x) { return x.mine; });
      var off = isCrew ? offOn(myOff(), key) : cal.off.some(function (o) { return offOn(o, key); });
      cells += '<button type="button" class="cal-d' + (key === cal.today ? ' today' : '') + (key === cal.pick ? ' pick' : '') + (its.length ? ' has' : '') + (mine ? ' mine' : '') + (off ? (isCrew ? ' off-me' : ' off-some') : '') + '" data-cday="' + key + '"><b>' + d + '</b>' + (its.length ? '<i>' + its.length + '</i>' : '') + '</button>';
    }
    var list = (by[cal.pick] || []).map(function (x) {
      return '<li class="' + (x.mine ? 'mine' : '') + '"><b>' + AZ.esc(x.tub) + '</b>' + (x.city ? ' · ' + AZ.esc(x.city) : '') + (x.name ? ' · ' + AZ.esc(x.name) : '') + '<span>' + AZ.esc(x.delivered ? 'Delivered' : x.crew + (x.crew !== 'No crew yet' ? (x.accepted ? ', accepted' : ', not accepted yet') : '')) + '</span></li>';
    }).join('');
    var label = new Date(y, mo, 1).toLocaleDateString('en-CA', { month: 'long', year: 'numeric' });
    $('#delivCal').hidden = false;
    $('#delivCal').innerHTML = '<div class="cal-head"><h3>Delivery calendar</h3><div><button type="button" class="btn btn-line btn-sm" data-cmove="-1" aria-label="Previous month">&lsaquo;</button> <b>' + AZ.esc(label) + '</b> <button type="button" class="btn btn-line btn-sm" data-cmove="1" aria-label="Next month">&rsaquo;</button></div></div>' +
      '<div class="cal-grid">' + ['S', 'M', 'T', 'W', 'T', 'F', 'S'].map(function (w) { return '<span class="cal-w">' + w + '</span>'; }).join('') + cells + '</div>' +
      '<p class="cal-day">' + AZ.esc(AZ.dayLabel(cal.pick)) + '</p>' + (list ? '<ul class="cal-list">' + list + '</ul>' : '<p class="muted small">No deliveries booked this day.</p>') + offHtml(isCrew) +
      (isCrew ? '<p class="muted small">Yours are highlighted. Other crews\' deliveries show the hot tub and the city only.</p>' : '');
  }
  function offHtml(isCrew) {
    var day = cal.pick, wd = new Date(day + 'T12:00:00').getDay();
    if (!isCrew) {
      var who = cal.off.filter(function (o) { return offOn(o, day); }).map(function (o) { return o.name; });
      return who.length ? '<p class="cal-offline">Not available: ' + AZ.esc(who.join(', ')) + '</p>' : '';
    }
    var o = myOff(), weekly = (o.days || []).indexOf(wd) >= 0, dated = (o.dates || []).indexOf(day) >= 0, past = day < cal.today;
    return '<div class="cal-off">' +
      (weekly ? '<p class="cal-offline">You\'re off every ' + WDAYS[wd].slice(0, -1) + '.</p>'
        : past ? '' : '<button type="button" class="btn ' + (dated ? 'btn-line' : 'btn-gold') + ' btn-sm" data-coff>' + (dated ? 'I can work this day after all' : 'I can\'t work this day') + '</button>') +
      '<p class="cal-off-h">Days you never work</p><div class="cal-wk">' + WDAYS.map(function (w, i) {
        return '<button type="button" class="chip" data-cwk="' + i + '" aria-pressed="' + ((o.days || []).indexOf(i) >= 0) + '">' + w + '</button>'; }).join('') + '</div>' +
      '<p class="muted small">Tap a weekday to block it every week, or pick a date above and tap "I can\'t work this day". The sales team sees your days off and gets a warning before booking one.</p></div>';
  }
  $('#delivCal').addEventListener('click', function (e) {
    var mv = e.target.closest('[data-cmove]'), dy = e.target.closest('[data-cday]');
    if (mv) { var y = +cal.month.slice(0, 4), mo = +cal.month.slice(5, 7) - 1 + Number(mv.dataset.cmove), dt = new Date(y, mo, 1); cal.month = dt.getFullYear() + '-' + ((dt.getMonth() + 1) < 10 ? '0' : '') + (dt.getMonth() + 1); drawCalendar(); }
    if (dy) { cal.pick = dy.dataset.cday; drawCalendar(); }
    var wk = e.target.closest('[data-cwk]'), co = e.target.closest('[data-coff]');
    if (wk || co) {
      var o = myOff(); if (cal.off.indexOf(o) < 0) cal.off.push(o);
      o.days = (o.days || []).slice(); o.dates = (o.dates || []).slice();
      if (wk) { var n = +wk.dataset.cwk, i = o.days.indexOf(n); if (i >= 0) o.days.splice(i, 1); else o.days.push(n); }
      if (co) { var j = o.dates.indexOf(cal.pick); if (j >= 0) o.dates.splice(j, 1); else o.dates.push(cal.pick); }
      drawCalendar(); saveOff(o);
    }
  });

  // ---- Delivery partner onboarding (Dec 15, 2026, Shaun): the first time a crew signs in, Shaun's thank-you, then
  // their company details. The company name is what the sales team sees when assigning a crew. ----
  function crewForm(p) {
    p = p || {};
    var r = function (name, v, label, cur) { return '<label class="inline"><input type="radio" name="' + name + '" value="' + v + '"' + (cur === v ? ' checked' : '') + '> ' + label + '</label>'; };
    return '<form class="form crewform"><label>Company name<input name="company_name" required value="' + AZ.esc(p.company_name || '') + '" placeholder="The name our sales team will see"></label>' +
      '<label>Contact name<input name="contact_name" required autocomplete="name" value="' + AZ.esc(p.contact_name || '') + '"></label>' +
      '<div class="grid2"><label>Phone<input name="contact_phone" type="tel" required autocomplete="tel" value="' + AZ.esc(p.contact_phone || '') + '"></label>' +
      '<label>Email<input name="contact_email" type="email" required autocomplete="email" value="' + AZ.esc(p.contact_email || me.profile.email || '') + '"></label></div>' +
      '<fieldset><legend>Who should phone you about deliveries?</legend>' + r('contact_with', 'sales', 'The salesperson working each deal', p.contact_with || 'sales') + r('contact_with', 'shaun', 'Only Shaun', p.contact_with) + '</fieldset>' +
      '<fieldset><legend>How do you prefer to be reached?</legend>' + r('contact_by', 'phone', 'Phone', p.contact_by || 'phone') + r('contact_by', 'email', 'Email', p.contact_by) + '</fieldset>' +
      '<p class="muted small">Noah, our AI assistant, emails you each job, photo notes and answers either way.</p>' +
      '<div class="formactions"><button class="btn btn-gold" type="submit">' + (p.onboarded_at ? 'Save my details' : 'Save and get started') + '</button><p class="formmsg" role="status" aria-live="polite"></p></div></form>';
  }
  function wireCrewForm(f, done) {
    f.addEventListener('submit', function (e) {
      e.preventDefault(); var m = f.querySelector('.formmsg'), b = f.querySelector('button[type=submit]');
      var body = {}; ['company_name', 'contact_name', 'contact_phone', 'contact_email'].forEach(function (k) { body[k] = f[k].value; });
      body.contact_with = (f.querySelector('[name=contact_with]:checked') || {}).value; body.contact_by = (f.querySelector('[name=contact_by]:checked') || {}).value;
      b.disabled = true; m.textContent = 'Saving...';
      AZ.api('crew-profile', body).then(function (r) { Object.assign(me.profile, r.profile || {}); $('#whoami').textContent = me.profile.company_name || me.profile.full_name; done(r.profile); })
        .catch(function (err) { m.textContent = err.message; b.disabled = false; });
    });
  }
  function crewWelcome() {
    var o = document.createElement('div'); o.className = 'crewwelcome';
    o.innerHTML = '<div class="card crewwelcome-in"><img class="crewwelcome-pic" src="/assets/img/shaun.jpg" alt="Shaun McAvoy">' +
      '<p class="eyebrow">Welcome to AquaZen</p><h2>Thank you for partnering with us.</h2>' +
      '<p>Every hot tub you deliver is someone\'s first evening of Zen, and you\'re the one who brings it home. That matters to our customers, and it matters to me.</p>' +
      '<p>I want every job to be a good one for you: photos and notes before you go, the day confirmed ahead of time, and a real person to talk to when something doesn\'t look right.</p>' +
      '<p>I truly appreciate you and your team, and I\'m looking forward to a long-lasting and mutually beneficial partnership with your company.</p>' +
      '<p class="crewwelcome-sig">Shaun McAvoy<br><span>Founder, AquaZen</span></p>' +
      '<h3>Tell us about your company</h3><p class="muted small">Takes a minute. You can change these any time from Deliveries.</p>' + crewForm({}) + '</div>';
    document.body.appendChild(o);
    wireCrewForm(o.querySelector('form'), function () { o.remove(); AZ.toast('You\'re all set. Welcome aboard!'); if (/deliveries/.test(location.hash)) loadDeliveries(); });
  }
  function crewMe() {
    var p = me.profile, box = $('#crewMe');
    box.innerHTML = '<details class="card crewme"><summary><b>' + AZ.esc(p.company_name || 'Your company') + '</b> <span class="muted small">Your details and how we reach you</span></summary>' + crewForm(p) + '</details>';
    wireCrewForm(box.querySelector('form'), function () { AZ.toast('Saved'); crewMe(); });
  }

  // A delivery being planned before the customer buys (Dec 15, 2026, Shaun). The crew sees the address, what they're
  // looking at and the access, and sends back their plan. The sales team sees the customer and the plan.
  function planCard(p) {
    var crew = me.profile.role === 'delivery', addr = [p.address, p.city_pc].filter(Boolean).join(', ');
    return '<article class="card deliv plan" data-plan="' + p.customer_id + '"><div class="deliv-head"><div><p class="eyebrow">Not sold yet &middot; plan it now</p>' +
      '<h3>' + AZ.esc(p.name || 'Customer') + '</h3>' +
      (p.specs ? p.specs.split('\n').map(function (l) { var i = l.indexOf(': '); return '<p class="deliv-what"><b>' + AZ.esc(l.slice(0, i)) + ':</b> ' + AZ.esc(l.slice(i + 2)) + '</p>'; }).join('') : '<p class="deliv-what">Hot tub not chosen yet</p>') + '</div></div>' +
      '<p class="deliv-contact">' + (addr ? '<a href="https://maps.google.com/?q=' + encodeURIComponent(addr) + '" target="_blank" rel="noopener">' + AZ.esc(addr) + '</a>' : '<span class="muted">Address to come</span>') + (p.cell ? ' &nbsp; <a href="tel:' + AZ.esc(p.cell.replace(/[^\d+]/g, '')) + '">' + AZ.esc(p.cell) + '</a>' : '') + '</p>' +
      (crew ? '' : '<p class="muted small">Crew: <b>' + AZ.esc(p.crew || '') + '</b>. <a href="#cust-' + p.customer_id + '">Open the customer</a> to change the crew or add photos.</p>') +
      accessView({ access: p.access }, 'cust:' + p.customer_id) +
      (crew ? '<div class="form"><label>Your delivery plan<textarea data-ptext rows="4" placeholder="How you\'ll get it in, the crew and equipment you\'ll need, and anything that worries you (a crane, a tight gate, steps)">' + AZ.esc(p.plan || '') + '</textarea></label></div>' +
        '<div class="formactions"><button class="btn btn-gold" type="button" data-psend>' + (p.plan ? 'Send my updated plan' : 'Send my plan') + '</button><p class="formmsg" data-pmsg role="status" aria-live="polite"></p></div>' +
        (p.plan_at ? '<p class="accepted">&#10003; You sent your plan ' + AZ.esc(AZ.dayLabel(String(p.plan_at).slice(0, 10))) + '</p>' : '')
      : (p.plan ? '<div class="accview"><p class="eyebrow">' + AZ.esc(p.crew || 'The crew') + '\'s plan</p><p class="acc-notes">' + AZ.esc(p.plan) + '</p></div>' : '<p class="waiting">Waiting for ' + AZ.esc(p.crew || 'the crew') + '\'s plan</p>')) +
      '</article>';
  }
  $('#delivList').addEventListener('click', function (e) {
    var b = e.target.closest('[data-psend]'); if (!b) return;
    var card = b.closest('[data-plan]'), id = card.dataset.plan, p = plans.filter(function (x) { return x.customer_id === id; })[0], m = card.querySelector('[data-pmsg]');
    var text = card.querySelector('[data-ptext]').value.trim();
    if (!text) { m.textContent = 'Write your plan first.'; return; }
    b.disabled = true; m.textContent = 'Sending...';
    AZ.api('plan-note', { customer_id: id, plan: text }).then(function (r) { p.plan = r.plan; p.plan_at = r.plan_at; var t = document.createElement('div'); t.innerHTML = planCard(p); card.replaceWith(t.firstChild); AZ.toast('Plan sent. Thank you!'); })
      .catch(function (err) { m.textContent = err.message; b.disabled = false; });
  });
  // ---- Documents room uploads (Dec 10, 2026, Shaun) ----
  function docSize(n) { return n ? (n > 1048576 ? (n / 1048576).toFixed(1) + ' MB' : Math.round(n / 1024) + ' KB') : ''; }
  function loadDocs() {
    var list = $('#docList');
    AZ.api('docs-list', {}).then(function (r) {
      $('#docAdd').dataset.admin = r.admin ? '1' : ''; $('#docAdd').hidden = !r.admin || !$('#imgLib').hidden;
      $('#imgFolder').hidden = me.profile.role === 'delivery' || !IMGS.length;
      $('#commSheet').hidden = me.profile.role === 'delivery';
      list.innerHTML = (r.docs || []).map(function (d) {
        var fname = d.title.replace(/[\\/:*?"<>|]+/g, '') + '.pdf';
        return '<article class="card res docres"><div class="docicon" aria-hidden="true"><span>' + AZ.esc(d.title) + '</span></div><h2>' + AZ.esc(d.title) + '</h2>' +
          '<p class="muted">' + AZ.esc(d.note || '') + '</p><p class="muted small">' + AZ.esc([d.who, docSize(d.size), AZ.dayLabel(String(d.created_at).slice(0, 10))].filter(Boolean).join(' · ')) + '</p>' +
          '<div class="formactions"><a class="btn btn-gold" href="' + AZ.esc(d.url) + '" download="' + AZ.esc(fname) + '">Download</a><a class="btn btn-line" href="' + AZ.esc(d.url) + '" target="_blank" rel="noopener">Open</a>' +
          (r.admin ? '<button class="textbtn" type="button" data-docdel="' + d.id + '">Remove</button>' : '') + '</div>' +
          (r.admin ? '<label class="docwho">Who sees it<select data-docaud="' + d.id + '">' + [['all', 'Everyone'], ['sales', 'Sales team only'], ['crew', 'Delivery crews only']].map(function (o) { return '<option value="' + o[0] + '"' + (d.audience === o[0] ? ' selected' : '') + '>' + o[1] + '</option>'; }).join('') + '</select></label>' : '') +
          '</article>';
      }).join('');
    }).catch(function () { list.innerHTML = ''; });
  }
  // ---- Images folder (Dec 10, 2026, Shaun): AquaSolus photos salespeople can download or share with customers ----
  var IMGS = window.AZ_IMGS || [], imgGroup = IMGS.length ? IMGS[0].k : '', imgCol = {};
  function imgName(f) { return f.split('/').pop(); }
  function imgOpen(on) {
    $('#imgLib').hidden = !on; $('#docMain').hidden = on; $('#docAdd').hidden = on || !$('#docAdd').dataset.admin;
    if (on) { renderImgs(); window.scrollTo(0, 0); }
  }
  function renderImgs() {
    $('#imgChips').innerHTML = IMGS.map(function (g) { return '<button class="chip" type="button" data-imgg="' + g.k + '" aria-pressed="' + (g.k === imgGroup) + '">' + AZ.esc(g.n) + '</button>'; }).join('');
    var g = IMGS.filter(function (x) { return x.k === imgGroup; })[0]; if (!g) return;
    $('#imgBody').innerHTML = (g.note ? '<p class="imgnote">' + AZ.esc(g.note) + '</p>' : '') + g.items.map(function (it) {
      var ci = Math.min(imgCol[it.k] || 0, it.cols.length - 1), col = it.cols[ci];
      return '<section class="imgset"><div class="imgsethead"><h3>' + (it.k === 'lifestyle' ? '' : AZ.esc(it.n)) + '</h3>' +
        (it.cols.length > 1 ? '<div class="seg" role="group" aria-label="Shell colour">' + it.cols.map(function (c, i) { return '<button type="button" class="' + (i === ci ? 'on' : '') + '" data-imgc="' + it.k + ':' + i + '">' + AZ.esc(c.c) + '</button>'; }).join('') + '</div>' : '') +
        '<button class="btn btn-line btn-sm" type="button" data-imgall="' + it.k + '">Share all ' + col.p.length + '</button></div>' +
        '<div class="imggrid">' + col.p.map(function (p) {
          return '<figure class="imgcard"><a href="' + p.f + '" target="_blank" rel="noopener"><img src="' + p.t + '" alt="' + AZ.esc(it.n + (col.c ? ', ' + col.c : '') + (p.top ? ', from above' : '')) + '" loading="lazy"></a>' +
            '<figcaption><button class="textbtn" type="button" data-imgshare="' + p.f + '">Share</button><a class="textbtn" href="' + p.f + '" download="' + imgName(p.f) + '">Download</a></figcaption></figure>';
        }).join('') + '</div></section>';
    }).join('');
  }
  function imgFiles(urls) {
    return Promise.all(urls.map(function (u) { return fetch(u).then(function (r) { return r.blob(); }).then(function (b) { return new File([b], imgName(u), { type: 'image/jpeg' }); }); }));
  }
  function imgShare(urls, btn) {
    var label = btn.textContent; btn.disabled = true; btn.textContent = 'Getting ready...';
    imgFiles(urls).then(function (files) {
      if (navigator.canShare && navigator.canShare({ files: files })) return navigator.share({ files: files }).catch(function () {});
      files.forEach(function (f) { var a = document.createElement('a'); a.href = URL.createObjectURL(f); a.download = f.name; document.body.appendChild(a); a.click(); a.remove(); });
      AZ.toast(files.length > 1 ? 'Downloading ' + files.length + ' photos' : 'Downloading');
    }).catch(function () { AZ.toast('That didn’t work. Try Download instead.'); })
      .finally(function () { btn.disabled = false; btn.textContent = label; });
  }
  $('#imgOpen').addEventListener('click', function () { imgOpen(true); });
  $('#imgBack').addEventListener('click', function () { imgOpen(false); });
  $('#imgLib').addEventListener('click', function (e) {
    var b;
    if ((b = e.target.closest('[data-imgg]'))) { imgGroup = b.dataset.imgg; renderImgs(); return; }
    if ((b = e.target.closest('[data-imgc]'))) { var p = b.dataset.imgc.split(':'); imgCol[p[0]] = +p[1]; renderImgs(); return; }
    if ((b = e.target.closest('[data-imgshare]'))) { imgShare([b.dataset.imgshare], b); return; }
    if ((b = e.target.closest('[data-imgall]'))) {
      var sec = b.closest('.imgset');
      imgShare([].map.call(sec.querySelectorAll('[data-imgshare]'), function (x) { return x.dataset.imgshare; }), b);
    }
  });
  // Commission sheet (Dec 10, 2026, Shaun): built on the server from today's Products, so it's never stale or public.
  $('#commSheet').addEventListener('click', function (e) {
    var b = e.target.closest('[data-comm]'); if (!b) return;
    var msg = $('#commSheet .formmsg'), open = b.dataset.comm === 'open', phone = /iPhone|iPad|Android|Mobile/i.test(navigator.userAgent), win = open && !phone ? window.open('', '_blank') : null;
    b.disabled = true; msg.textContent = 'Building it from today’s prices...';
    AZ.api('commission-sheet', {}).then(function (r) {
      if (r.url) {
        var to = open ? r.url : (r.download_url || r.url);
        if (win && !win.closed) win.location = to; else location.href = to;
        msg.textContent = ''; return;
      }
      var bin = atob(r.pdf), arr = new Uint8Array(bin.length);
      for (var i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
      var url = URL.createObjectURL(new Blob([arr], { type: 'application/pdf' }));
      if (win) win.location = url;
      else { var a = document.createElement('a'); a.href = url; a.download = r.name; document.body.appendChild(a); a.click(); a.remove(); }
      msg.textContent = '';
    }).catch(function (err) { if (win) win.close(); msg.textContent = err.message; })
      .finally(function () { b.disabled = false; });
  });
  $('#docList').addEventListener('change', function (e) {
    var sel = e.target.closest('[data-docaud]'); if (!sel) return;
    sel.disabled = true;
    AZ.api('docs-manage', { action: 'update', id: sel.dataset.docaud, audience: sel.value })
      .then(function (r) { AZ.toast('Now visible to: ' + r.who); loadDocs(); })
      .catch(function (err) { AZ.toast(err.message); sel.disabled = false; });
  });
  $('#docList').addEventListener('click', function (e) {
    var b = e.target.closest('[data-docdel]'); if (!b) return;
    if (b.dataset.sure !== '1') { b.dataset.sure = '1'; b.textContent = 'Tap again to remove'; return; }
    AZ.api('docs-manage', { action: 'delete', id: b.dataset.docdel }).then(function () { AZ.toast('Removed'); loadDocs(); }).catch(function (err) { AZ.toast(err.message); });
  });
  $('#docForm').addEventListener('submit', function (e) {
    e.preventDefault();
    var f = e.target, m = f.querySelector('.formmsg'), btn = f.querySelector('button'), file = f.file.files[0];
    if (!file) { m.textContent = 'Choose a PDF.'; return; }
    if (!/\.pdf$/i.test(file.name) && file.type !== 'application/pdf') { m.textContent = 'It needs to be a PDF.'; return; }
    if (file.size > 50 * 1048576) { m.textContent = 'That PDF is over 50 MB.'; return; }
    var title = f.title.value.trim() || file.name.replace(/\.pdf$/i, '');
    btn.disabled = true; m.textContent = 'Uploading...';
    AZ.api('docs-manage', { action: 'start', name: file.name }).then(function (r) {
      return AZ.sb.storage.from('documents').uploadToSignedUrl(r.path, r.token, file, { contentType: 'application/pdf' }).then(function (u) {
        if (u.error) throw new Error('The upload didn’t finish. Please try again.');
        return AZ.api('docs-manage', { action: 'add', path: r.path, title: title, note: f.note.value, audience: f.audience.value, size: file.size });
      });
    }).then(function () { f.reset(); m.textContent = ''; AZ.toast('Added to Documents'); loadDocs(); })
      .catch(function (err) { m.textContent = err.message; })
      .finally(function () { btn.disabled = false; });
  });
  // ---- Access for the delivery crew (Dec 10, 2026, Shaun) ----
  // What we learn at the in-home consultation, so the crew knows what they're walking into: notes, labelled photos,
  // wiring and whether a crane is needed. It belongs to the customer, so it can be filled in before there's a sale
  // (on the customer page) and every sale of theirs shows the same notes. The crew sees it on their card and in Noah's emails.
  // The same eight the customer is asked for in their account (Dec 10, 2026, Shaun). We don't carry hot tubs up or down staircases.
  var ACCESS_SLOTS = [['parking', 'Truck and trailer to the gate'], ['gate', 'Gate access'], ['corners', 'Tight corners'], ['obstacles', 'Anything in the way'], ['spot', 'Where it\'s going'], ['steps', 'Steps on the way'], ['panel', 'Electrical panel'], ['gfci', 'GFCI disconnect']];
  var WIRING = { done: 'Electrical is done', required: 'Electrical required' };
  // Notes on access photos (Dec 15, 2026, Shaun): the crew asks ("how wide are the steps? can the fence post come
  // out?"), Noah emails the salesperson; the salesperson answers and saves, Noah emails the crew.
  function talkHtml(item, tgt) {
    if (!item || !tgt) return '';
    var crew = me.profile.role === 'delivery', t = item.talk || [];
    return '<div class="ptalk" data-ntarget="' + tgt + '" data-npath="' + AZ.esc(item.path) + '">' +
      t.map(function (n) { return '<p class="ptalk-n' + (n.crew ? ' crew' : '') + '"><b>' + AZ.esc(n.who) + ':</b> ' + AZ.esc(n.text) + '</p>'; }).join('') +
      '<textarea data-ntext rows="2" placeholder="' + (crew ? 'Add a note or a question, e.g. How wide are the steps? Can the fence post come out?' : (t.length ? 'Answer the crew' : 'Add a note for the crew')) + '"></textarea>' +
      '<button type="button" class="btn btn-line btn-sm" data-nsend>' + (crew ? 'Save note' : (t.length ? 'Save answer' : 'Save note')) + '</button><span class="ptalk-msg" data-nmsg></span></div>';
  }
  document.addEventListener('click', function (e) {
    var b = e.target.closest('[data-nsend]'); if (!b) return;
    var box = b.closest('[data-ntarget]'), text = box.querySelector('[data-ntext]').value.trim(), m = box.querySelector('[data-nmsg]');
    if (!text) { m.textContent = 'Write your note first.'; return; }
    var t = box.dataset.ntarget.split(':'), body = { path: box.dataset.npath, text: text };
    body[t[0] === 'sale' ? 'sale_id' : 'customer_id'] = t[1];
    b.disabled = true; m.textContent = 'Saving...';
    AZ.api('photo-note', body).then(function (r) {
      var tmp = document.createElement('div'); tmp.innerHTML = talkHtml({ path: body.path, talk: r.talk }, box.dataset.ntarget); box.replaceWith(tmp.firstChild);
      AZ.toast(r.emailed ? (me.profile.role === 'delivery' ? 'Saved. Noah emailed the salesperson.' : 'Saved. Noah emailed the crew.') : 'Saved');
    }).catch(function (err) { m.textContent = err.message; b.disabled = false; });
  });
  function aslotHtml(k, label, item, tgt) {
    return '<div class="dslot' + (item ? ' has' : '') + '" data-aslot="' + k + '">' +
      '<div class="dslot-img">' + (item ? '<a href="' + AZ.esc(item.url) + '" target="_blank" rel="noopener"><img src="' + AZ.esc(item.url) + '" alt="' + label + '"></a>' : '<span>' + label + '</span>') + '</div>' +
      '<p class="dslot-name">' + (item ? '<span class="tick" aria-hidden="true">&#10003;</span> ' : '') + label + '</p>' +
      '<div class="dslot-btns"><label class="act">' + (item ? 'Retake' : 'Take photo') + '<input type="file" accept="image/*" capture="environment" data-ashot hidden></label>' +
      '<label class="act act-soft">Album<input type="file" accept="image/*" data-ashot hidden></label></div><p class="dslot-msg" data-amsg></p>' + talkHtml(item, tgt) + '</div>';
  }
  function tgtOf(w) { return w.target ? (w.target.sale_id ? 'sale:' + w.target.sale_id : 'cust:' + w.target.customer_id) : ''; }
  function accessForm(w) {
    var a = w.data, by = {}; (a.photos || []).forEach(function (p) { if (p.slot !== 'extra') by[p.slot] = p; });
    var extra = (a.photos || []).filter(function (p) { return p.slot === 'extra'; });
    return '<h3>Access for the delivery crew</h3>' + planBox(w) +
      '<p class="muted small">From the in-home consultation, or from the customer: after they buy, their account asks for these same photos. These belong to the customer, so you can fill them in before there\'s a sale, and every sale of theirs shows them. The crew sees them on their delivery card and in Noah\'s emails. Photos save as soon as you take them.</p>' +
      (a.customer_notes || a.sent_at ? '<div class="accview"><p class="eyebrow">From the customer' + (a.sent_at ? ', sent ' + AZ.esc(AZ.dayLabel(String(a.sent_at).slice(0, 10))) : '') + '</p>' + (a.customer_notes ? '<p class="acc-notes">' + AZ.esc(a.customer_notes) + '</p>' : '<p class="muted small">No notes, just photos.</p>') + '</div>' : '') +
      '<div class="form"><label>Access notes<textarea data-anotes rows="4" placeholder="e.g. 34 inch side gate, 6 steps down to the patio, slope on the left, park in the lane, it goes on the pad by the fence">' + AZ.esc(a.notes || '') + '</textarea></label>' +
      '<div class="grid2"><label>Electrical<select data-awiring><option value="">Choose</option>' + Object.keys(WIRING).map(function (k) { return '<option value="' + k + '"' + (a.wiring === k ? ' selected' : '') + '>' + WIRING[k] + '</option>'; }).join('') + '</select></label>' +
      '<label class="inline acc-crane"><input type="checkbox" data-acrane' + (a.crane ? ' checked' : '') + '> A crane is needed (extra cost to the customer)</label></div></div>' +
      '<div class="dslots">' + ACCESS_SLOTS.map(function (x) { return aslotHtml(x[0], x[1], by[x[0]], tgtOf(w)); }).join('') + '</div>' +
      '<div class="deliv-photos">' + extra.map(function (p) { return '<span class="accx"><a href="' + AZ.esc(p.url) + '" target="_blank" rel="noopener"><img src="' + AZ.esc(p.url) + '" alt="Access photo"></a><button type="button" class="accrm" data-arm="' + AZ.esc(p.path) + '" aria-label="Remove photo">&times;</button>' + talkHtml(p, tgtOf(w)) + '</span>'; }).join('') +
      '<label class="addphoto"><input type="file" accept="image/*" multiple data-aextra hidden><span>+ More photos</span></label></div>' +
      '<div class="formactions"><button class="btn btn-line" type="button" data-asave>Save</button>' +
      (w.crewed ? '<button class="btn btn-gold" type="button" data-atell>Save and email the crew</button>' : '') +
      '<p class="formmsg" data-amsg-main role="status" aria-live="polite"></p></div>';
  }
  // Plan the delivery before they buy (Dec 15, 2026, Shaun): on the customer page, pick the crew who'll plan it.
  // Noah emails them the access photos and notes; they send back their plan, which shows here.
  function planBox(w) {
    if (!w.plan || me.profile.role === 'delivery') return '';
    var p = w.plan, list = crews || [];
    var pick = list.length ? '<label class="crewpick">Delivery crew to plan it<select data-pcrew><option value="">Not assigned yet</option>' + list.map(function (c) {
      return '<option value="' + c.id + '"' + (c.id === p.team_id ? ' selected' : '') + '>' + AZ.esc(c.name) + '</option>'; }).join('') + '</select></label>' + (function () { var x = list.filter(function (c) { return c.id === p.team_id; })[0]; return x && x.contact ? '<p class="muted small crewcontact">' + AZ.esc(x.contact) + '</p>' : ''; })()
      : '<p class="muted small">' + (crews ? 'No delivery crews yet. Add one in Team with the Delivery role.' : 'Loading crews...') + '</p>';
    var TUBS = window.AZ_TUBS || [], cur = (p.tubs && p.tubs.length ? p.tubs : p.guess || []);
    var tubSel = function (i, label) {
      var by = {}; TUBS.forEach(function (t) { (by[t.line] = by[t.line] || []).push(t); });
      return '<label class="crewpick">' + label + '<select data-ptub="' + i + '"><option value="">' + (i ? 'None' : 'Not chosen yet') + '</option>' + Object.keys(by).map(function (g) {
        return '<optgroup label="' + AZ.esc(g) + '">' + by[g].map(function (t) { return '<option value="' + t.k + '"' + (cur[i] === t.k ? ' selected' : '') + '>' + AZ.esc(t.n) + '</option>'; }).join('') + '</optgroup>'; }).join('') + '</select></label>';
    };
    return '<div class="planbox"><p class="eyebrow">Plan the delivery before they buy</p>' +
      '<p class="muted small">Pick the hot tubs they\'re considering and a crew. Noah emails the crew the customer\'s details, these photos and notes, and each hot tub\'s size and weight (never the price or the deal). They send back their plan here. When the customer buys, this crew gets the job.</p>' +
      '<div class="grid2">' + tubSel(0, 'Preferred hot tub') + tubSel(1, 'Option B') + '</div>' +
      (p.specs ? '<p class="muted small">' + AZ.esc(p.specs.split('\n').join(' · ')) + (p.tubs && p.tubs.length ? '' : ' <i>(from what they saved; pick to confirm)</i>') + '</p>' : '') + pick +
      (p.team_id ? (p.text ? '<div class="accview"><p class="eyebrow">' + AZ.esc(p.crew || 'The crew') + '\'s plan' + (p.at ? ', ' + AZ.esc(AZ.dayLabel(String(p.at).slice(0, 10))) : '') + '</p><p class="acc-notes">' + AZ.esc(p.text) + '</p></div>'
        : '<p class="waiting">Waiting for ' + AZ.esc(p.crew || 'the crew') + '\'s plan</p>') : '') + '</div>';
  }
  // One widget per box: the sale page (by sale) and the customer page (by customer).
  function accessWidget(box) {
    var w = { box: box, target: null, data: null, crewed: false, plan: null };
    function draw() {
      var n = box.querySelector('[data-anotes]'), keep = n ? { n: n.value, w: box.querySelector('[data-awiring]').value, c: box.querySelector('[data-acrane]').checked } : null;
      box.innerHTML = accessForm(w);
      if (keep) { box.querySelector('[data-anotes]').value = keep.n; box.querySelector('[data-awiring]').value = keep.w; box.querySelector('[data-acrane]').checked = keep.c; }
    }
    function call(extra) { return AZ.api('access-record', Object.assign({}, w.target, extra || {})); }
    w.open = function (target) {
      w.target = target; box.hidden = false; box.innerHTML = '<h3>Access for the delivery crew</h3><p class="muted small">Loading...</p>';
      var mine = target;
      if (target.customer_id && !crews && me.profile.role !== 'delivery') AZ.api('delivery-teams', {}).then(function (r) { crews = r.teams || []; if (w.data) draw(); }).catch(function () { crews = []; });
      call().then(function (r) { if (w.target !== mine) return; w.data = r.access; w.crewed = !!r.crewed; w.plan = r.plan || null; draw(); })
        .catch(function (err) { box.innerHTML = '<h3>Access for the delivery crew</h3><p class="formmsg">' + AZ.esc(err.message) + '</p>'; });
    };
    box.addEventListener('change', function (e) {
      if (e.target.matches('[data-ptub]')) {
        var sels = $$('[data-ptub]', box), tubs = sels.map(function (x) { return x.value; }).filter(Boolean);
        sels.forEach(function (x) { x.disabled = true; });
        AZ.api('plan-assign', { customer_id: w.target.customer_id, tubs: tubs })
          .then(function (r) { w.plan.tubs = r.tubs; w.plan.guess = []; w.plan.specs = r.specs; draw(); AZ.toast(w.plan.team_id ? 'Saved. Noah sent ' + (w.plan.crew || 'the crew') + ' the sizes.' : 'Saved'); })
          .catch(function (err) { AZ.toast(err.message); sels.forEach(function (x) { x.disabled = false; }); });
        return;
      }
      if (e.target.matches('[data-pcrew]')) {
        var sel = e.target; sel.disabled = true;
        AZ.api('plan-assign', { customer_id: w.target.customer_id, team_id: sel.value || null })
          .then(function (r) { if (r.team_id !== w.plan.team_id) { w.plan.text = ''; w.plan.at = null; } w.plan.team_id = r.team_id; w.plan.crew = r.crew; if (r.specs !== undefined) w.plan.specs = r.specs; w.crewed = !!r.team_id || w.crewed; draw(); AZ.toast(r.team_id ? 'Noah emailed ' + r.crew + ' to plan it.' : 'Crew removed'); })
          .catch(function (err) { AZ.toast(err.message); sel.value = w.plan.team_id || ''; sel.disabled = false; });
        return;
      }
      var shot = e.target.matches('[data-ashot]'), extra = e.target.matches('[data-aextra]'); if (!shot && !extra) return;
      var files = Array.prototype.slice.call(e.target.files || []).slice(0, 8); e.target.value = ''; if (!files.length || !w.target) return;
      var slotBox = shot ? e.target.closest('[data-aslot]') : null, msg = slotBox ? slotBox.querySelector('[data-amsg]') : box.querySelector('[data-amsg-main]');
      msg.textContent = 'Uploading...'; if (slotBox) slotBox.classList.add('busy');
      Promise.all(files.map(shrink)).then(function (photos) { return call({ photos: photos, slot: slotBox ? slotBox.dataset.aslot : 'extra' }); })
        .then(function (r) { w.data.photos = r.access.photos; draw(); AZ.toast('Photo saved'); })
        .catch(function (err) { msg.textContent = err.message; if (slotBox) slotBox.classList.remove('busy'); });
    });
    box.addEventListener('click', function (e) {
      var rm = e.target.closest('[data-arm]');
      if (rm) { call({ remove: [rm.dataset.arm] }).then(function (r) { w.data.photos = r.access.photos; draw(); }).catch(function (err) { AZ.toast(err.message); }); return; }
      var b = e.target.closest('[data-asave],[data-atell]'); if (!b) return;
      var tell = b.hasAttribute('data-atell'), m = box.querySelector('[data-amsg-main]'), btns = $$('[data-asave],[data-atell]', box);
      btns.forEach(function (x) { x.disabled = true; }); m.textContent = 'Saving...';
      call({ notes: box.querySelector('[data-anotes]').value, wiring: box.querySelector('[data-awiring]').value, crane: box.querySelector('[data-acrane]').checked, notify: tell })
        .then(function (r) { w.data = r.access; w.crewed = !!r.crewed; if (r.plan) w.plan = r.plan; box.innerHTML = accessForm(w); AZ.toast(r.emailed ? 'Saved. Noah emailed the crew.' : 'Access notes saved'); })
        .catch(function (err) { m.textContent = err.message; btns.forEach(function (x) { x.disabled = false; }); });
    });
    return w;
  }
  var saleAccess = accessWidget($('#accessPanel')), custAccess = accessWidget($('#custAccess'));
  function renderAccess() { if (current && current.id) saleAccess.open({ sale_id: current.id }); }
  // On the crew's card: read only.
  function accessView(s, tgt) {
    tgt = tgt || (s.id ? 'sale:' + s.id : '');
    var a = s.access; if (!a || (!a.notes && !a.customer_notes && !a.wiring && !a.crane && !(a.photos || []).length)) return '';
    var names = {}; ACCESS_SLOTS.forEach(function (x) { names[x[0]] = x[1]; });
    return '<div class="accview"><p class="eyebrow">Access</p>' +
      (a.wiring ? '<p><b>Electrical:</b> ' + AZ.esc(WIRING[a.wiring] || '') + '</p>' : '') +
      (a.crane ? '<p class="acc-warn"><b>A crane is needed.</b></p>' : '') +
      (a.notes ? '<p class="acc-notes">' + AZ.esc(a.notes) + '</p>' : '') +
      (a.customer_notes ? '<p class="acc-notes"><b>From the customer:</b> ' + AZ.esc(a.customer_notes) + '</p>' : '') +
      ((a.photos || []).length ? '<div class="accshots">' + a.photos.map(function (p) { return '<div class="accshot"><a href="' + AZ.esc(p.url) + '" target="_blank" rel="noopener"><img src="' + AZ.esc(p.url) + '" alt=""><span>' + AZ.esc(names[p.slot] || 'More') + '</span></a>' + talkHtml(p, tgt) + '</div>'; }).join('') + '</div>' : '') +
      '</div>';
  }
  // The crew accepts each job, and each booked day (Dec 10, 2026, Shaun). The sales team sees whether they have.
  function acceptHtml(s) {
    if (s.status === 'delivered') return '';
    var day = s.delivery_date ? AZ.dayLabel(s.delivery_date) : '';
    if (me.profile.role === 'delivery') {
      return s.crew_accepted_at
        ? '<p class="accepted">&#10003; You accepted this' + (day ? ' for ' + AZ.esc(day) : '') + '</p>'
        : '<div class="acceptbox"><p><b>' + (day ? 'Can you do ' + AZ.esc(day) + '?' : 'New delivery for you.') + '</b> Tap Accept so the team knows you\'ve got it.</p><button class="btn btn-gold" type="button" data-daccept>' + (day ? 'Accept ' + AZ.esc(day) : 'Accept this delivery') + '</button><p class="formmsg" data-acmsg role="status" aria-live="polite"></p></div>';
    }
    if (!s.delivery_team_id) return '<p class="muted small">No crew assigned yet.</p>';
    return s.crew_accepted_at ? '<p class="accepted">&#10003; ' + AZ.esc(s.crew || 'The crew') + ' accepted' + (day ? ' ' + AZ.esc(day) : '') + '</p>'
      : '<p class="waiting">Waiting for ' + AZ.esc(s.crew || 'the crew') + ' to accept' + (day ? ' ' + AZ.esc(day) : '') + '</p>';
  }
  $('#delivList').addEventListener('click', function (e) {
    var b = e.target.closest('[data-daccept]'); if (!b) return;
    var card = b.closest('[data-deliv]'), s = delivById(card.dataset.deliv), m = card.querySelector('[data-acmsg]');
    b.disabled = true; m.textContent = 'Saving...';
    AZ.api('delivery-accept', { sale_id: s.id }).then(function (r) { s.crew_accepted_at = r.crew_accepted_at; s.delivery_team_id = r.delivery_team_id; rerenderDeliv(card, s); AZ.toast('Accepted. Thank you!'); })
      .catch(function (err) { m.textContent = err.message; b.disabled = false; });
  });
  // The job at a glance (Dec 9, 2026): who sold it, size and weight, what comes with it, the time frame.
  function jobHtml(s) {
    var j = s.job; if (!j) return '';
    var bits = [j.salesperson && 'Sold by ' + j.salesperson, j.size, j.dry && 'Dry ' + j.dry, j.full && 'Full ' + j.full].filter(Boolean);
    var more = [j.accessories && j.accessories.length && 'Comes with ' + j.accessories.join(', '), !s.delivery_date && j.timeframe && 'Time frame: ' + j.timeframe].filter(Boolean);
    return '<p class="muted small">' + AZ.esc(bits.join(' · ')) + '</p>' + (more.length ? '<p class="muted small">' + AZ.esc(more.join(' · ')) + '</p>' : '');
  }
  // Delivery photos (Dec 9, 2026, Shaun): a full install has Side 1 to Side 4; a drop-off needs one photo.
  // Each photo is taken with the camera or picked from the album, and uploads straight away.
  var SLOT_LABEL = { 'side-1': 'Side 1', 'side-2': 'Side 2', 'side-3': 'Side 3', 'side-4': 'Side 4', 'corner-1': 'Corner 1', 'corner-2': 'Corner 2', 'corner-3': 'Corner 3', 'corner-4': 'Corner 4', cover: 'Cover', dropoff: 'Where we left it', serial: 'Serial label' };
  var MODES = { full: { need: ['side-1', 'side-2', 'side-3', 'side-4', 'corner-1', 'corner-2', 'corner-3', 'corner-4', 'cover'], label: 'Full install' }, drop: { need: ['dropoff'], label: 'Drop off' } };
  var delivMode = {};
  function modeOf(s) { return delivMode[s.id] || ((s.photos || []).some(function (p) { return p.slot === 'dropoff'; }) ? 'drop' : 'full'); }
  function slotHtml(slot, item, need) {
    return '<div class="dslot' + (item ? ' has' : '') + '" data-slot="' + slot + '">' +
      '<div class="dslot-img">' + (item ? '<a href="' + AZ.esc(item.url) + '" target="_blank" rel="noopener"><img src="' + AZ.esc(item.url) + '" alt="' + SLOT_LABEL[slot] + '"></a>' : '<span>' + SLOT_LABEL[slot] + (need ? '' : '<small>optional</small>') + '</span>') + '</div>' +
      '<p class="dslot-name">' + (item ? '<span class="tick" aria-hidden="true">&#10003;</span> ' : '') + SLOT_LABEL[slot] + '</p>' +
      '<div class="dslot-btns"><label class="act">' + (item ? 'Retake' : 'Take photo') + '<input type="file" accept="image/*" capture="environment" data-dshot hidden></label>' +
      '<label class="act act-soft">Album<input type="file" accept="image/*" data-dshot hidden></label></div><p class="dslot-msg" data-smsg></p></div>';
  }
  function photoBlock(s) {
    var mode = modeOf(s), m = MODES[mode], by = {};
    (s.photos || []).forEach(function (p) { if (p.slot && p.slot !== 'extra') by[p.slot] = p; });
    var extra = (s.photos || []).filter(function (p) { return !p.slot || p.slot === 'extra'; });
    return '<div class="dmode" role="group" aria-label="What kind of delivery">' + Object.keys(MODES).map(function (k) {
        return '<button type="button" class="chip" data-dmode="' + k + '" aria-pressed="' + (k === mode) + '">' + MODES[k].label + '</button>';
      }).join('') + '</div>' +
      '<p class="muted small">' + (mode === 'full' ? 'One photo of each side, each corner and the cover, with the hot tub in place.' : 'One photo of the hot tub where we left it.') + ' The serial label photo is optional.</p>' +
      '<div class="dslots">' + m.need.map(function (k) { return slotHtml(k, by[k], true); }).join('') + slotHtml('serial', by.serial, false) + '</div>' +
      '<div class="deliv-photos">' + extra.map(function (p) { return '<a href="' + AZ.esc(p.url) + '" target="_blank" rel="noopener"><img src="' + AZ.esc(p.url) + '" alt="Delivery photo"></a>'; }).join('') +
      '<label class="addphoto"><input type="file" accept="image/*" multiple data-dextra hidden><span>+ More photos</span></label></div>';
  }
  function delivById(id) { return delivs.filter(function (x) { return x.id === id; })[0]; }
  function rerenderDeliv(card, s) {
    var serial = card.querySelector('[data-dserial]').value, notes = card.querySelector('[data-dnotes]').value;
    var tmp = document.createElement('div'); tmp.innerHTML = delivCard(s); var fresh = tmp.firstChild;
    fresh.querySelector('[data-dserial]').value = serial; fresh.querySelector('[data-dnotes]').value = notes;
    card.replaceWith(fresh);
  }
  $('#delivList').addEventListener('change', function (e) {
    var shot = e.target.matches('[data-dshot]'), extra = e.target.matches('[data-dextra]');
    if (!shot && !extra) return;
    var card = e.target.closest('[data-deliv]'), id = card.dataset.deliv, s = delivById(id), files = Array.prototype.slice.call(e.target.files || []).slice(0, 8);
    e.target.value = ''; if (!files.length || !s) return;
    var box = shot ? e.target.closest('[data-slot]') : card, msg = shot ? box.querySelector('[data-smsg]') : card.querySelector('[data-dmsg]');
    msg.textContent = 'Uploading...'; box.classList.add('busy');
    Promise.all(files.map(shrink)).then(function (photos) {
      return AZ.api('delivery-record', { sale_id: id, photos: photos, slot: shot ? box.dataset.slot : 'extra' });
    }).then(function (r) { s.photos = r.photos || s.photos; rerenderDeliv(card, s); AZ.toast('Photo saved'); })
      .catch(function (err) { msg.textContent = err.message; box.classList.remove('busy'); });
  });
  $('#delivList').addEventListener('click', function (e) {
    var mb = e.target.closest('[data-dmode]');
    if (mb) { var c = mb.closest('[data-deliv]'), sd = delivById(c.dataset.deliv); delivMode[sd.id] = mb.dataset.dmode; rerenderDeliv(c, sd); return; }
    var b = e.target.closest('[data-dsave],[data-ddeliver]'); if (!b) return;
    var card = b.closest('[data-deliv]'), id = card.dataset.deliv, s = delivById(id), m = card.querySelector('[data-dmsg]'), deliver = b.hasAttribute('data-ddeliver');
    var serial = card.querySelector('[data-dserial]').value.trim();
    if (deliver && !serial) { m.textContent = 'Add the serial number first. It’s on the label in the equipment bay.'; return; }
    // Photos are asked for, not required (Shaun, Dec 9, 2026): the crew can mark it delivered without every one.
    $$('button', card).forEach(function (x) { x.disabled = true; });
    m.textContent = 'Saving...';
    AZ.api('delivery-record', { sale_id: id, serial_number: serial, notes: card.querySelector('[data-dnotes]').value, photos: [], delivered: deliver })
      .then(function () { AZ.toast(deliver ? 'Delivered. The customer has been emailed.' : 'Saved'); loadDeliveries(); })
      .catch(function (err) { m.textContent = err.message; $$('button', card).forEach(function (x) { x.disabled = false; }); });
  });

  // ---------- Delivery crews and ratings (Dec 9, 2026) ----------
  function crewPicker(s) {
    if (me.profile.role === 'delivery') return '';
    var list = crews || [];
    if (!list.length) return '<p class="crewline muted small">' + (crews ? 'No delivery crews yet. Add one in Team with the Delivery role.' : '') + '</p>';
    var sel = list.filter(function (c) { return c.id === s.delivery_team_id; })[0];
    return '<label class="crewpick">Delivery crew<select data-dcrew><option value="">Not assigned yet</option>' + list.map(function (c) {
      return '<option value="' + c.id + '"' + (c.id === s.delivery_team_id ? ' selected' : '') + '>' + AZ.esc(c.name) + '</option>';
    }).join('') + '</select></label>' + (sel && sel.contact ? '<p class="muted small crewcontact">' + AZ.esc(sel.contact) + '</p>' : '');
  }
  $('#delivList').addEventListener('change', function (e) {
    if (!e.target.matches('[data-dcrew]')) return;
    var sel = e.target, card = sel.closest('[data-deliv]'), s = delivById(card.dataset.deliv);
    sel.disabled = true;
    AZ.api('delivery-assign', { sale_id: s.id, team_id: sel.value || null })
      .then(function (r) { if (s.delivery_team_id !== r.team_id) s.crew_accepted_at = null; s.delivery_team_id = r.team_id; s.crew = r.team || ''; rerenderDeliv(card, s); AZ.toast(r.team ? 'Assigned to ' + r.team + '. Noah emailed them the job.' : 'Crew removed'); })
      .catch(function (err) { AZ.toast(err.message); sel.value = s.delivery_team_id || ''; })
      .finally(function () { sel.disabled = false; });
  });
  function starsHtml(n) { n = Math.round(Number(n) || 0); var o = ''; for (var i = 1; i <= 5; i++) o += '<span class="' + (i <= n ? 'on' : '') + '">&#9733;</span>'; return '<span class="stars" aria-label="' + n + ' of 5">' + o + '</span>'; }
  function one(x) { return x == null ? '-' : (Math.round(x * 10) / 10).toFixed(1); }
  function thanksLine(o) {
    if (o == null) return 'Every delivery is someone’s first evening of Zen, and you’re the one who brings it home. Thank you.';
    if (o >= 4.5) return 'Customers love what you do. Every delivery is someone’s first evening of Zen, and you made it a great one. Thank you.';
    if (o >= 3.5) return 'Good work. Every delivery is someone’s first evening of Zen, and you’re the one who brings it home. Thank you.';
    return 'Every delivery is someone’s first evening of Zen. Thank you for bringing it home, and keep listening to what customers tell us.';
  }
  function catRows(x) {
    return [['Professionalism', x.professionalism], ['Attitude', x.attitude], ['Competency', x.competency]].map(function (c) {
      return '<p class="cat"><span>' + c[0] + '</span><span class="bar"><i style="width:' + (c[1] ? Math.round(c[1] / 5 * 100) : 0) + '%"></i></span><b>' + one(c[1]) + '</b></p>';
    }).join('');
  }
  function statTiles(sm) {
    return '<div class="rate-tiles"><div><b>' + sm.delivered + '</b><span>' + (sm.delivered === 1 ? 'delivery' : 'deliveries') + ' completed</span></div>' +
      '<div><b>' + one(sm.overall) + '</b><span>overall rating' + (sm.rated ? ', from ' + sm.rated + (sm.rated === 1 ? ' customer' : ' customers') : '') + '</span>' + (sm.overall ? starsHtml(sm.overall) : '') + '</div>' +
      '<div><b>' + (sm.five_star || 0) + '</b><span>five-star ' + (sm.five_star === 1 ? 'delivery' : 'deliveries') + '</span></div></div>';
  }
  function itemHtml(x, admin) {
    var scores = x.rated ? [['Professionalism', x.professionalism], ['Attitude', x.attitude], ['Competency', x.competency]].map(function (y) { return '<span>' + y[0] + ' ' + starsHtml(y[1]) + '</span>'; }).join('') : '<span class="muted">' + (x.asked ? 'Waiting for their rating' : (x.id ? 'Asking them shortly' : 'Delivered before ratings started')) + '</span>';
    var notes = x.notes ? '<blockquote>' + AZ.esc(x.notes) + '</blockquote>' : '';
    var share = admin && x.has_notes && x.id ? '<label class="sharenote"><input type="checkbox" data-rshare="' + x.id + '"' + (x.shared ? ' checked' : '') + '> Share these notes with ' + AZ.esc(x.team || 'the crew') + '</label>' : '';
    return '<article class="rate-item"><p class="rate-who"><b>' + AZ.esc(x.customer || '') + '</b> &middot; ' + AZ.esc(x.what || '') + (x.town && !admin ? ' &middot; ' + AZ.esc(x.town) : '') + (admin && x.team ? ' &middot; ' + AZ.esc(x.team) : '') + ' <span class="muted">' + AZ.date(x.delivered_at) + '</span></p><div class="rate-scores">' + scores + '</div>' + notes + share + '</article>';
  }
  function loadRatings() {
    var admin = me.profile.role === 'admin', box = admin ? $('#ratingsBottom') : $('#ratingsTop');
    AZ.api('my-ratings', {}).then(function (r) {
      var sm = r.summary || {}, items = r.items || [];
      if (admin) {
        if (!items.length) { box.innerHTML = ''; return; }
        var crews = (r.crews || []).map(function (c) {
          return '<div class="crewrow"><b>' + AZ.esc(c.name) + '</b><span>' + c.delivered + ' delivered &middot; ' + c.rated + ' rated</span>' + (c.overall ? starsHtml(c.overall) + '<b>' + one(c.overall) + '</b>' : '<span class="muted">No ratings yet</span>') + '</div>';
        }).join('');
        box.innerHTML = '<section class="card ratings"><p class="eyebrow">Our delivery rating</p><h2 class="rate-h">' + (sm.overall ? one(sm.overall) + ' out of 5' : 'No ratings yet') + '</h2>' +
          statTiles(sm) + '<div class="rate-cats">' + catRows(sm) + '</div>' + (crews ? '<h3>By crew</h3><div class="crewrows">' + crews + '</div>' : '') +
          '<h3>Every delivery</h3><div class="rate-list">' + items.map(function (x) { return itemHtml(x, true); }).join('') + '</div></section>';
        return;
      }
      var first = (r.me || '').split(' ')[0];
      box.innerHTML = '<section class="card ratings crew-hero"><p class="eyebrow">Your record</p><h2 class="rate-h">Thank you' + (first ? ', ' + AZ.esc(first) : '') + '.</h2><p class="thanks">' + thanksLine(sm.overall) + '</p>' +
        statTiles(sm) + '<div class="rate-cats">' + catRows(sm) + '</div>' +
        (items.length ? '<details class="rate-more"><summary>See every delivery you’ve done (' + items.length + ')</summary><div class="rate-list">' + items.map(function (x) { return itemHtml(x, false); }).join('') + '</div></details>' : '<p class="muted">Your deliveries and what customers say about them will show up here.</p>') + '</section>';
    }).catch(function () { box.innerHTML = ''; });
  }
  $('#ratingsBottom').addEventListener('change', function (e) {
    var cb = e.target.closest('[data-rshare]'); if (!cb) return;
    cb.disabled = true;
    AZ.api('review-share', { id: cb.dataset.rshare, share: cb.checked })
      .then(function () { AZ.toast(cb.checked ? 'Shared with the crew, and emailed to them' : 'Notes hidden from the crew'); })
      .catch(function (err) { AZ.toast(err.message); cb.checked = !cb.checked; })
      .finally(function () { cb.disabled = false; });
  });

  // ---------- Service requests ----------
  var svc = [], svcSt = 'open';
  var TOPIC = { water: 'Water care', heating: 'Heating or temperature', jets: 'Jets or pumps', leak: 'A leak', controls: 'Controls or error code', cover: 'Cover or lifter', other: 'Something else' };
  function loadService() {
    AZ.api('service-list', {}).then(function (r) { svc = r.requests || []; renderService(); })
      .catch(function (e) { $('#svcList').innerHTML = '<div class="card"><p>' + AZ.esc(e.message) + '</p></div>'; });
  }
  function renderService() {
    var rows = svc.filter(function (r) { return !svcSt || (svcSt === 'open' ? r.status !== 'done' : r.status === svcSt); });
    $('#svcList').innerHTML = rows.length ? rows.map(function (r) {
      var c = r.customers || {}, s = r.sales || {};
      return '<article class="card svc" data-svc="' + r.id + '"><div class="deliv-head"><div><p class="eyebrow">#' + r.number + ' &middot; ' + AZ.dateTime(r.created_at) + '</p><h3>' + AZ.esc(c.name || '') + ' &middot; ' + AZ.esc(TOPIC[r.topic] || r.topic) + '</h3>' +
        '<p class="muted small">' + AZ.esc([s.tub_model, s.serial_number && 'Serial ' + s.serial_number, s.delivered_at && 'Delivered ' + AZ.date(s.delivered_at)].filter(Boolean).join(' · ')) + '</p></div>' +
        '<span class="pill ' + (r.status === 'done' ? 'pill-green' : r.status === 'booked' ? 'pill-gold' : '') + '">' + ({ new: 'New', booked: 'Booked', done: 'Done' }[r.status]) + '</span></div>' +
        '<p class="svc-msg">' + AZ.esc(r.message) + '</p>' +
        (r.photos && r.photos.length ? '<div class="deliv-photos">' + r.photos.map(function (u) { return '<a href="' + AZ.esc(u) + '" target="_blank" rel="noopener"><img src="' + AZ.esc(u) + '" alt="Photo from the customer"></a>'; }).join('') + '</div>' : '') +
        '<p class="deliv-contact">' + (c.cell ? '<a href="tel:' + AZ.esc(c.cell.replace(/[^\d+]/g, '')) + '">' + AZ.esc(c.cell) + '</a> &nbsp; ' : '') + (c.email ? '<a href="mailto:' + AZ.esc(c.email) + '">' + AZ.esc(c.email) + '</a> &nbsp; ' : '') + AZ.esc([c.address, c.city_pc].filter(Boolean).join(', ')) + '</p>' +
        '<div class="form"><div class="grid3"><label>Status<select data-sst><option value="new"' + (r.status === 'new' ? ' selected' : '') + '>New</option><option value="booked"' + (r.status === 'booked' ? ' selected' : '') + '>Booked</option><option value="done"' + (r.status === 'done' ? ' selected' : '') + '>Done</option></select></label>' +
        '<label>Booked for<input type="date" data-sdate value="' + AZ.esc(r.booked_for || '') + '"></label><label>Notes<input data-snotes value="' + AZ.esc(r.staff_notes || '') + '" autocomplete="off"></label></div></div>' +
        '<div class="formactions"><button class="btn btn-line btn-sm" type="button" data-ssave>Save</button><p class="formmsg" data-smsg role="status" aria-live="polite"></p></div></article>';
    }).join('') : '<div class="card"><p>' + (svcSt === 'open' ? 'No open service requests. ' : 'Nothing here. ') + 'Customers send requests from their portal, and you get an email when one comes in.</p></div>';
  }
  $('#svcFilter').addEventListener('click', function (e) {
    var b = e.target.closest('[data-st]'); if (!b) return; svcSt = b.dataset.st;
    $$('#svcFilter button').forEach(function (x) { x.classList.toggle('on', x === b); }); renderService();
  });
  $('#svcList').addEventListener('click', function (e) {
    var b = e.target.closest('[data-ssave]'); if (!b) return;
    var card = b.closest('[data-svc]'), m = card.querySelector('[data-smsg]');
    m.textContent = 'Saving...';
    AZ.api('service-update', { id: card.dataset.svc, status: card.querySelector('[data-sst]').value, booked_for: card.querySelector('[data-sdate]').value, staff_notes: card.querySelector('[data-snotes]').value })
      .then(function () { AZ.toast('Saved'); loadService(); }).catch(function (err) { m.textContent = err.message; });
  });

  // ---------- Start ----------
  AZ.requireRole(['admin', 'staff', 'delivery']).then(function (m) {
    me = m;
    $('#whoami').textContent = (me.profile.role === 'delivery' && me.profile.company_name) || me.profile.full_name || me.profile.email;
    if (me.profile.role === 'delivery' && !me.profile.onboarded_at) crewWelcome();
    if (me.profile.role === 'admin') $$('.admin-only').forEach(function (el) { el.hidden = false; });
    buildRooms();
    $('#signOut').addEventListener('click', AZ.signOut);
    window.addEventListener('hashchange', route); route();
    // First time in: ask for a display name for agreements.
    if (!me.profile.full_name && me.profile.role !== 'delivery') {
      var n = document.createElement('div'); n.className = 'card namebox';
      n.innerHTML = '<form class="form"><label>Your full name, as it should appear on agreements<input name="n" required></label><button class="btn btn-gold" type="submit">Save</button></form>';
      $('.appmain .wrap').prepend(n);
      n.querySelector('form').addEventListener('submit', function (e) {
        e.preventDefault(); var v = e.target.n.value.trim(); if (!v) return;
        sb.from('profiles').update({ full_name: v }).eq('id', me.user.id).then(function () { me.profile.full_name = v; $('#whoami').textContent = v; n.remove(); AZ.toast('Saved'); });
      });
    }
  });
})();
