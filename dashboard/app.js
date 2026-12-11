// Token Launch Radar dashboard. Reads window.RADAR (data.js, written by main.ts from the same
// board). No network, no framework: search, signal/category/chain filters, sortable columns,
// a detail panel with the full model breakdown and farm plan, and a live-token comparison view.
(function () {
  'use strict';
  var D = window.RADAR, main = document.getElementById('board');
  if (!D) { main.innerHTML = '<p>No radar data. Run main.ts first.</p>'; return; }
  var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  var money = function (n) {
    if (n == null) return '—';
    if (Math.abs(n) >= 1e9) return '$' + (n / 1e9).toFixed(2) + 'B';
    if (Math.abs(n) >= 1e6) return '$' + (n / 1e6).toFixed(1) + 'M';
    if (Math.abs(n) >= 1e3) return '$' + (n / 1e3).toFixed(1) + 'K';
    return '$' + Math.round(n);
  };
  var pct = function (n) { return n == null ? '—' : (n > 0 ? '+' : '') + n.toFixed(1) + '%'; };
  var state = { q: '', signal: 'All', cat: 'All', chain: 'All', view: 'pre', sort: 'rank', dir: 1, sel: D.rows[0] && D.rows[0].slug };
  var cats = ['All'].concat(Array.from(new Set(D.rows.map(function (r) { return r.category || 'Other'; }))).sort());
  var chains = ['All'].concat(Array.from(new Set(D.rows.flatMap(function (r) { return r.chains; }))).sort());
  var signals = ['All', 'Prime', 'Strong', 'Watch', 'Early', 'Speculative'];
  var totalPool = D.rows.reduce(function (a, r) { return a + r.pool_usd; }, 0);
  var prime = D.rows.filter(function (r) { return r.signal === 'Prime' || r.signal === 'Strong'; }).length;

  function filtered() {
    var q = state.q.toLowerCase();
    var rows = D.rows.filter(function (r) {
      return (state.signal === 'All' || r.signal === state.signal)
        && (state.cat === 'All' || (r.category || 'Other') === state.cat)
        && (state.chain === 'All' || r.chains.indexOf(state.chain) >= 0)
        && (!q || (r.name + ' ' + r.slug + ' ' + (r.category || '') + ' ' + r.chains.join(' ')).toLowerCase().indexOf(q) >= 0);
    });
    var k = state.sort;
    rows.sort(function (a, b) {
      var x = a[k], y = b[k];
      if (x == null) x = -Infinity; if (y == null) y = -Infinity;
      return (typeof x === 'string' ? x.localeCompare(y) : x - y) * state.dir;
    });
    return rows;
  }
  function detail(r) {
    if (!r) return '<aside class="detail"><p>Select a protocol.</p></aside>';
    var ev100 = r.tvl_usd > 0 ? (r.pool_usd / r.tvl_usd) * 100 : 0;
    return '<aside class="detail" aria-label="Protocol detail">'
      + '<div class="eyebrow">#' + r.rank + ' · ' + esc(r.signal) + (r.watchlist ? ' · watchlist' : ' · early radar') + '</div>'
      + '<h2>' + esc(r.name) + '</h2><div class="cat">' + esc(r.category || 'Other') + ' · ' + esc(r.chains.join(', ')) + '</div>'
      + '<div class="kv"><span>Implied value</span><b>' + money(r.implied_value_usd) + '</b></div>'
      + '<div class="kv"><span>Expected airdrop pool*</span><b>' + money(r.pool_usd) + '</b></div>'
      + '<div class="kv"><span>Pool per $100 of TVL share</span><b>' + money(ev100) + '</b></div>'
      + '<div class="kv"><span>TVL</span><b>' + money(r.tvl_usd) + '</b></div>'
      + '<div class="kv"><span>7-day TVL change</span><b class="' + (r.change_7d > 0 ? 'up' : r.change_7d < 0 ? 'down' : 'flat') + '">' + pct(r.change_7d) + '</b></div>'
      + '<div class="kv"><span>Tracked without token</span><b>' + (r.age_days == null ? 'unknown' : r.age_days + ' days') + '</b></div>'
      + '<div class="kv"><span>Category multiple</span><b>' + r.multiple.toFixed(3) + '× TVL</b></div>'
      + '<div class="kv"><span>Momentum × maturity × reach</span><b>' + r.growth_multiplier.toFixed(2) + ' × ' + r.maturity_multiplier.toFixed(2) + ' × ' + r.reach_multiplier.toFixed(2) + '</b></div>'
      + '<div class="kv"><span>Launch probability proxy</span><b>' + Math.round(r.probability * 100) + '%</b></div>'
      + '<div class="kv"><span>Data confidence</span><b>' + Math.round(r.confidence * 100) + '%</b></div>'
      + '<h3>How to farm it</h3><ol>' + r.farm_steps.map(function (s) { return '<li>' + esc(s) + '</li>'; }).join('') + '</ol>'
      + '<p class="cat">*Pool = 5% of implied value × launch probability. An expectation, not a promise.</p></aside>';
  }
  function render() {
    var rows = filtered();
    var sel = D.rows.find(function (r) { return r.slug === state.sel; }) || rows[0];
    var head = '<header class="top"><div><div class="eyebrow">Token Launch Radar · ' + esc(D.model_version) + ' · snapshot ' + esc(D.as_of) + '</div>'
      + '<h1>Which pre-token protocol<br><span class="thin">is worth farming next?</span></h1>'
      + '<p class="sub">Every rankable pre-token protocol in the snapshot — all ' + D.watchlist_size + ' watchlist names plus ' + D.early_size
      + ' early ones below the ' + money(D.floor_usd) + ' floor — valued by a model calibrated on live tokens in the same snapshot, each with a concrete farm plan.</p></div>'
      + '<div class="stats">'
      + '<div class="stat"><b>' + D.board_size + '</b><span>protocols ranked</span></div>'
      + '<div class="stat"><b>' + prime + '</b><span>prime / strong</span></div>'
      + '<div class="stat"><b>' + money(totalPool) + '</b><span>expected pool</span></div>'
      + '<div class="stat"><b>' + D.global_multiple.toFixed(2) + '×</b><span>median live mcap/TVL</span></div></div></header>';
    var podium = '<div class="podium">' + D.rows.slice(0, 3).map(function (r) {
      return '<article class="card" data-slug="' + esc(r.slug) + '"><div class="rk">#' + r.rank + ' · ' + esc(r.signal).toUpperCase() + '</div><h3>' + esc(r.name) + '</h3>'
        + '<div class="cat">' + esc(r.category || '') + ' · ' + esc(r.chains.slice(0, 3).join(', ')) + '</div>'
        + '<div class="val">' + money(r.implied_value_usd) + '</div>'
        + '<div class="meta">TVL ' + money(r.tvl_usd) + ' · ' + pct(r.change_7d) + ' 7d · ' + Math.round(r.probability * 100) + '% launch proxy</div></article>';
    }).join('') + '</div>';
    var controls = '<div class="controls" role="search">'
      + '<input type="search" id="q" placeholder="Search name, category, chain…" value="' + esc(state.q) + '" aria-label="Search protocols">'
      + signals.map(function (s) { return '<button class="chip" data-signal="' + s + '" aria-pressed="' + (state.signal === s) + '">' + s + '</button>'; }).join('')
      + '<select id="cat" aria-label="Category">' + cats.map(function (c) { return '<option' + (state.cat === c ? ' selected' : '') + '>' + esc(c) + '</option>'; }).join('') + '</select>'
      + '<select id="chain" aria-label="Chain">' + chains.map(function (c) { return '<option' + (state.chain === c ? ' selected' : '') + '>' + esc(c) + '</option>'; }).join('') + '</select>'
      + '<button class="chip" id="view" aria-pressed="' + (state.view === 'live') + '">' + (state.view === 'live' ? 'Pre-token board' : 'Live tokens') + '</button>'
      + '<span class="count">' + rows.length + ' shown</span></div>';
    var table;
    if (state.view === 'live') {
      table = '<table><thead><tr><th>Live token</th><th>Category</th><th class="num">Market cap</th><th class="num">TVL</th><th class="num">mcap/TVL</th><th class="num">7d</th></tr></thead><tbody>'
        + D.live.map(function (r) {
          return '<tr><td class="name">' + esc(r.name) + '<small>' + esc(r.chains.slice(0, 3).join(', ')) + '</small></td><td>' + esc(r.category || '') + '</td>'
            + '<td class="num">' + money(r.mcap_usd) + '</td><td class="num">' + money(r.tvl_usd) + '</td>'
            + '<td class="num">' + (r.mcap_usd && r.tvl_usd ? (r.mcap_usd / r.tvl_usd).toFixed(2) + '×' : '—') + '</td>'
            + '<td class="num ' + (r.change_7d > 0 ? 'up' : 'down') + '">' + pct(r.change_7d) + '</td></tr>';
        }).join('') + '</tbody></table><p class="sub">Already launched: shown at the market\'s own value, never mixed into the ranked board. These are the comparables the multiples are calibrated from.</p>';
    } else {
      var th = function (k, label) { return '<th data-sort="' + k + '" class="num">' + label + (state.sort === k ? (state.dir > 0 ? ' ↑' : ' ↓') : '') + '</th>'; };
      table = '<div class="grid"><div style="overflow-x:auto"><table><thead><tr><th data-sort="rank">#</th><th data-sort="name">Protocol</th>'
        + th('implied_value_usd', 'Implied value') + th('tvl_usd', 'TVL') + th('change_7d', '7d') + th('probability', 'Launch %')
        + '<th>Signal</th>' + th('pool_usd', 'Exp. pool') + '</tr></thead><tbody>'
        + rows.slice(0, 120).map(function (r) {
          return '<tr data-slug="' + esc(r.slug) + '"' + (sel && r.slug === sel.slug ? ' class="sel"' : '') + '>'
            + '<td class="rank">' + r.rank + '</td>'
            + '<td class="name">' + esc(r.name) + (r.watchlist ? ' ◆' : '') + '<small>' + esc(r.category || '') + ' · ' + esc(r.chains.slice(0, 2).join(', ')) + (r.chains.length > 2 ? ' +' + (r.chains.length - 2) : '') + '</small></td>'
            + '<td class="num"><b>' + money(r.implied_value_usd) + '</b><div class="bar"><i style="width:' + Math.max(2, Math.min(100, (Math.log10(r.implied_value_usd) - 5) * 28)) + '%"></i></div></td>'
            + '<td class="num">' + money(r.tvl_usd) + '</td>'
            + '<td class="num ' + (r.change_7d > 0 ? 'up' : r.change_7d < 0 ? 'down' : 'flat') + '">' + pct(r.change_7d) + '</td>'
            + '<td class="num">' + Math.round(r.probability * 100) + '%</td>'
            + '<td><span class="tag ' + esc(r.signal) + '">' + esc(r.signal) + '</span></td>'
            + '<td class="num">' + money(r.pool_usd) + '</td></tr>';
        }).join('') + '</tbody></table>'
        + (rows.length > 120 ? '<p class="sub">Showing first 120 of ' + rows.length + ' — search or filter to narrow.</p>' : '')
        + '<p class="sub">◆ = watchlist (≥ ' + money(D.floor_usd) + ' TVL, no token). Click any row for its model breakdown and farm plan.</p></div>'
        + detail(sel) + '</div>';
    }
    var model = '<section class="model"><h2>How the radar values a protocol that has no token yet</h2>'
      + '<div class="formula">implied value = TVL × category multiple × momentum × maturity × reach<br>'
      + 'category multiple = median live mcap/TVL in category, shrunk to the global median (' + D.global_multiple.toFixed(2) + '×), capped where TVL is managed assets<br>'
      + 'momentum = 1 + 0.35·tanh(change_7d / 30) &nbsp;·&nbsp; maturity = 0.55 + 0.45·(1 − e^(−age/540d)) &nbsp;·&nbsp; reach = 1 + 0.04·log2(chains)</div>'
      + '<p class="sub">No name is special-cased and nothing is hard-coded: rerun the program on a fresher snapshot and every multiple, rank and farm plan recomputes. '
      + 'Wrapped, staked, bridged and exchange products are excluded exactly as the watchlist defines them — their token already exists. '
      + 'Curators and allocators are capped near 0.09–0.10× because their TVL is other people\'s money; an owned-TVL dex or lending market keeps its calibrated multiple.</p>'
      + '<div class="mults">' + D.category_multiples.slice(0, 14).map(function (m) {
        return '<span class="mult">' + esc(m.category) + ' <b>' + m.multiple.toFixed(2) + '×</b> · ' + m.live_count + ' live</span>';
      }).join('') + '</div></section>'
      + '<footer>Source: ' + esc(D.source) + ' · Snapshot ' + esc(D.as_of) + ' · Model ' + esc(D.model_version)
      + '. Implied values are model estimates for prioritising farming time, not financial advice. Never pay to claim an airdrop.</footer>';
    main.innerHTML = head + podium + controls + table + model;
    main.setAttribute('aria-busy', 'false');
    var q = document.getElementById('q');
    q.addEventListener('input', function () { state.q = q.value; var pos = q.selectionStart; render(); var nq = document.getElementById('q'); nq.focus(); nq.setSelectionRange(pos, pos); });
    document.getElementById('cat').addEventListener('change', function (e) { state.cat = e.target.value; render(); });
    document.getElementById('chain').addEventListener('change', function (e) { state.chain = e.target.value; render(); });
    document.getElementById('view').addEventListener('click', function () { state.view = state.view === 'live' ? 'pre' : 'live'; render(); });
    main.querySelectorAll('[data-signal]').forEach(function (b) { b.addEventListener('click', function () { state.signal = b.dataset.signal; render(); }); });
    main.querySelectorAll('th[data-sort]').forEach(function (t) {
      t.addEventListener('click', function () {
        var k = t.dataset.sort;
        if (state.sort === k) state.dir *= -1; else { state.sort = k; state.dir = (k === 'rank' || k === 'name') ? 1 : -1; }
        render();
      });
    });
    main.querySelectorAll('[data-slug]').forEach(function (el) {
      el.addEventListener('click', function () { state.sel = el.dataset.slug; state.view = 'pre'; render(); });
    });
  }
  render();
})();
