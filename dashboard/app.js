// Token Launch Radar — static dashboard, no network.
// Reads window.RADAR (data.js, written by main.ts from the sealed snapshot):
// the ranked pre-token board with farm plans, the live-token comparable set,
// and the category multiples the model measured from that set.
// Views: Board (filter + sort + detail drawer), Live comps, Method.
// Deep links via hash, e.g. #detail=gauntlet or #cat=RWA&seg=watchlist.
(function () {
  'use strict';
  var DATA = window.RADAR;
  var app = document.getElementById('app');
  if (!DATA || !app) return;

  var state = {
    tab: 'board', q: '', category: 'all', chain: 'all', segment: 'all',
    sort: 'implied_value_usd', dir: -1, selected: null, shown: 25,
  };

  // ------------------------------------------------------------ formatting
  function usd(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    var a = Math.abs(n);
    if (a >= 1e9) return '$' + (n / 1e9).toFixed(2) + 'B';
    if (a >= 1e6) return '$' + (n / 1e6).toFixed(1) + 'M';
    if (a >= 1e3) return '$' + Math.round(n / 1e3) + 'K';
    return '$' + Math.round(n);
  }
  function pct(n) {
    if (n === null || n === undefined || !isFinite(n)) return '—';
    return (n > 0 ? '+' : '') + n.toFixed(1) + '%';
  }
  function age(days) {
    if (days === null || days === undefined) return 'unknown';
    if (days >= 365) return (days / 365).toFixed(1) + 'y';
    return Math.round(days) + 'd';
  }
  function esc(s) {
    return String(s === null || s === undefined ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }
  function pctClass(n) {
    if (n === null || n === undefined || n === 0) return 'flat';
    return n > 0 ? 'up' : 'down';
  }

  var rows = DATA.rows;
  var maxImplied = rows.length ? rows[0].implied_value_usd : 1;
  var totalImplied = rows.reduce(function (s, r) { return s + r.implied_value_usd; }, 0);
  var totalTvl = rows.reduce(function (s, r) { return s + r.tvl_usd; }, 0);
  var categories = [];
  var chains = [];
  rows.forEach(function (r) {
    if (r.category && categories.indexOf(r.category) < 0) categories.push(r.category);
    r.chains.forEach(function (c) { if (chains.indexOf(c) < 0) chains.push(c); });
  });
  categories.sort(); chains.sort();

  // ------------------------------------------------------------ filtering
  function visibleRows() {
    var q = state.q.trim().toLowerCase();
    var out = rows.filter(function (r) {
      if (state.segment !== 'all' && r.segment !== state.segment) return false;
      if (state.category !== 'all' && r.category !== state.category) return false;
      if (state.chain !== 'all' && r.chains.indexOf(state.chain) < 0) return false;
      if (q && (r.name + ' ' + r.slug + ' ' + (r.category || '')).toLowerCase().indexOf(q) < 0) return false;
      return true;
    });
    var key = state.sort;
    out.sort(function (a, b) {
      var av = key === 'name' ? a.name : a[key];
      var bv = key === 'name' ? b.name : b[key];
      if (av === null || av === undefined) av = key === 'name' ? '' : -Infinity;
      if (bv === null || bv === undefined) bv = key === 'name' ? '' : -Infinity;
      var cmp = typeof av === 'string' ? av.localeCompare(bv) : av - bv;
      return cmp * state.dir || a.rank - b.rank;
    });
    return out;
  }

  // ------------------------------------------------------------ pieces
  function headerHtml() {
    return '<header class="top"><div>' +
      '<div class="eyebrow">Token Launch Radar</div>' +
      '<h1>Protocols with no token yet,<br><span class="thin">ranked by what one would be worth.</span></h1>' +
      '<p class="lede">Every protocol below records <b>no token</b> in the sealed DefiLlama snapshot and is ' +
      'not a wrapped or staked claim on one that trades. Implied value prices a hypothetical launch off ' +
      'what the market already pays per TVL dollar in the same category — then each row says how to farm it.</p>' +
      '</div><div class="meta"><span class="live-dot"></span>Sealed snapshot <b>' + esc(DATA.as_of) + '</b><br>' +
      esc(DATA.source) + '<br>model <code>' + esc(DATA.model_version) + '</code> · watchlist floor ' +
      usd(DATA.floor_usd) + ' TVL</div></header>';
  }

  function kpisHtml() {
    var top = rows[0];
    return '<section class="kpis">' +
      kpi('Ranked pre-token', String(DATA.board_size), DATA.watchlist_size + ' watchlist + ' + DATA.early_size + ' early', false) +
      kpi('Combined implied', usd(totalImplied), 'if every one launched today', true) +
      kpi('TVL behind it', usd(totalTvl), 'across ' + chains.length + ' chains', false) +
      kpi('Market pays', DATA.global_median_ratio.toFixed(2) + '×', 'median mcap/TVL, ' + DATA.live_comp_count + ' live comps', false) +
      kpi('Strongest signal', top ? esc(top.name) : '—', top ? usd(top.implied_value_usd) + ' implied · ' + usd(top.tvl_usd) + ' TVL' : '', false) +
      '</section>';
  }
  function kpi(k, v, s, hero) {
    return '<div class="kpi' + (hero ? ' hero' : '') + '"><div class="k">' + k + '</div>' +
      '<div class="v num">' + v + '</div><div class="s">' + s + '</div></div>';
  }

  function podiumHtml() {
    var html = '<section class="podium">';
    rows.slice(0, 3).forEach(function (r, i) {
      var lo = r.implied_range_usd[0], hi = r.implied_range_usd[1];
      var pos = Math.round(((r.implied_value_usd - lo) / (hi - lo)) * 100);
      html += '<button class="pod p' + (i + 1) + '" data-open="' + esc(r.slug) + '">' +
        '<span class="rank">#' + r.rank + '</span>' +
        '<div class="name">' + esc(r.name) + '</div>' +
        '<div class="cat">' + esc(r.category || 'Uncategorised') + ' · ' + r.chains.length + ' chains · ' + age(r.age_days) + ' old</div>' +
        '<div class="val num">' + usd(r.implied_value_usd) + ' <small>IMPLIED</small></div>' +
        '<div class="facts"><span>TVL <b class="num">' + usd(r.tvl_usd) + '</b></span>' +
        '<span>7d <b class="num ' + pctClass(r.change_7d) + '">' + pct(r.change_7d) + '</b></span>' +
        '<span>multiple <b class="num">' + r.model.category_multiple.toFixed(2) + '×</b></span></div>' +
        '<div class="rangebar"><i style="left:0;width:100%"></i><em style="left:' + pos + '%"></em></div>' +
        '<div class="rangelab"><span>' + usd(lo) + ' bear</span><span>range</span><span>' + usd(hi) + ' bull</span></div>' +
        '</button>';
    });
    return html + '</section>';
  }

  function controlsHtml(count) {
    function opts(list, current, allLabel) {
      var h = '<option value="all">' + allLabel + '</option>';
      list.forEach(function (v) {
        h += '<option value="' + esc(v) + '"' + (v === current ? ' selected' : '') + '>' + esc(v) + '</option>';
      });
      return h;
    }
    function segBtn(value, label) {
      return '<button data-seg="' + value + '"' + (state.segment === value ? ' class="on"' : '') + '>' + label + '</button>';
    }
    return '<div class="controls">' +
      '<input type="search" id="q" placeholder="Search protocol…" value="' + esc(state.q) + '">' +
      '<select id="cat">' + opts(categories, state.category, 'All categories') + '</select>' +
      '<select id="chain">' + opts(chains, state.chain, 'All chains') + '</select>' +
      '<div class="seg">' + segBtn('all', 'All') + segBtn('watchlist', 'Watchlist') + segBtn('early', 'Early') + '</div>' +
      '<span class="grow"></span><span class="showing">Showing <b>' + count + '</b> of ' + rows.length + ' · click a row for its farm plan</span>' +
      '</div>';
  }

  function th(key, label, cls) {
    var arrow = state.sort === key ? (state.dir < 0 ? ' ↓' : ' ↑') : '';
    return '<th class="' + (cls || '') + '"><button data-sort="' + key + '">' + label + arrow + '</button></th>';
  }

  function boardHtml() {
    var vis = visibleRows();
    var html = controlsHtml(vis.length);
    if (!vis.length) return html + '<div class="empty">No protocol matches those filters. Loosen one and the radar fills back up.</div>';
    html += '<table><thead><tr>' +
      th('rank', 'Rank', 'l') + th('name', 'Protocol', 'l') + th('category', 'Category', 'l hide-s') +
      th('tvl_usd', 'TVL') + th('change_7d', '7d') + th('age_days', 'Age', 'hide-s') +
      '<th class="hide-s">Multiple</th>' + th('implied_value_usd', 'Implied value') +
      '</tr></thead><tbody>';
    vis.slice(0, state.shown).forEach(function (r) {
      var barW = Math.max(2, Math.round(Math.sqrt(r.implied_value_usd / maxImplied) * 100));
      html += '<tr data-open="' + esc(r.slug) + '"' + (state.selected === r.slug ? ' class="sel"' : '') + '>' +
        '<td class="l rk num' + (r.rank <= 10 ? ' top' : '') + '">' + r.rank + '</td>' +
        '<td class="l proto"><div class="nm">' + esc(r.name) +
        '<span class="seg-tag ' + r.segment + '">' + r.segment + '</span></div>' +
        '<div class="sub">' + esc(r.chains.slice(0, 3).join(' · ')) + (r.chains.length > 3 ? ' +' + (r.chains.length - 3) : '') + '</div></td>' +
        '<td class="l hide-s"><span class="chip">' + esc(r.category || 'Uncategorised') + '</span></td>' +
        '<td class="num">' + usd(r.tvl_usd) + '</td>' +
        '<td class="num ' + pctClass(r.change_7d) + '">' + pct(r.change_7d) + '</td>' +
        '<td class="num hide-s">' + age(r.age_days) + '</td>' +
        '<td class="num mult hide-s">' + r.model.category_multiple.toFixed(2) + '×</td>' +
        '<td><span class="implied num">' + usd(r.implied_value_usd) + '</span>' +
        '<div class="bar"><i style="width:' + barW + '%"></i></div></td></tr>';
    });
    html += '</tbody></table>';
    if (vis.length > state.shown)
      html += '<button class="more" id="more">Show ' + Math.min(50, vis.length - state.shown) + ' more of ' + vis.length + '</button>';
    return html;
  }

  function liveHtml() {
    var html = '<p class="note">These tokens <b>already trade</b>, so they are never ranked — they are the ' +
      'evidence. The model measures each category\'s median <b>mcap / TVL</b> from protocols like these ' +
      '(' + DATA.live_comp_count + ' comps, global median <b>' + DATA.global_median_ratio.toFixed(2) + '×</b>), ' +
      'shrinks thin categories toward that median, and prices the pre-token board with the result.</p>';
    html += '<table><thead><tr><th class="l">Category</th><th>Live comps</th><th>Median mcap/TVL</th>' +
      '<th>Multiple used</th></tr></thead><tbody>';
    DATA.category_multiples.forEach(function (c) {
      html += '<tr><td class="l"><span class="chip">' + esc(c.category) + '</span></td>' +
        '<td class="num">' + c.comps + '</td><td class="num">' +
        (c.median_ratio === null ? '—' : c.median_ratio.toFixed(2) + '×') + '</td>' +
        '<td class="num"><b>' + c.multiple.toFixed(2) + '×</b></td></tr>';
    });
    html += '</tbody></table><h3 style="margin:20px 0 6px">Largest live comps</h3>' +
      '<table><thead><tr><th class="l">Protocol</th><th class="l">Category</th><th>TVL</th><th>Market cap</th><th>mcap/TVL</th></tr></thead><tbody>';
    DATA.live.forEach(function (r) {
      html += '<tr><td class="l proto"><div class="nm">' + esc(r.name) +
        (r.symbol ? ' <span class="sub">' + esc(r.symbol) + '</span>' : '') + '</div></td>' +
        '<td class="l"><span class="chip">' + esc(r.category || 'Uncategorised') + '</span></td>' +
        '<td class="num">' + usd(r.tvl_usd) + '</td><td class="num">' + usd(r.mcap_usd) + '</td>' +
        '<td class="num">' + r.ratio.toFixed(2) + '×</td></tr>';
    });
    return html + '</tbody></table>';
  }

  function methodHtml() {
    var m = DATA.model;
    return '<div class="method-grid">' +
      '<div class="card"><h3>The valuation, in one formula</h3>' +
      '<div class="formula">implied = TVL × category multiple\n' +
      '        × (1 + ' + m.growth_weight + '·tanh(change_7d / ' + m.growth_scale_pct + '))\n' +
      '        × (' + m.maturity_floor + ' + ' + m.maturity_range + '·(1 − e^(−age/' + m.maturity_tau_days + 'd)))\n' +
      '        × (1 + ' + m.breadth_per_chain + '·min(chains − 1, ' + m.breadth_max_chains + '))</div>' +
      '<p>Range shown per protocol: ' + m.range_low + '× to ' + m.range_high + '× the point estimate. ' +
      'It prices a launch <i>if the record stayed as it is</i> — it does not predict that a token will launch.</p></div>' +
      '<div class="card"><h3>Why these terms</h3><ul>' +
      '<li><b>Category multiple</b> — a lending dollar and a curator dollar are not priced alike. Measured from ' +
      DATA.live_comp_count + ' live-token protocols in this same snapshot; categories with few comps are shrunk ' +
      'toward the global median (' + DATA.global_median_ratio.toFixed(2) + '×) so one outlier cannot crown a row.</li>' +
      '<li><b>Growth</b> — tanh keeps a one-week spike from doubling a valuation; ±' + (m.growth_weight * 100) + '% is the most momentum can say.</li>' +
      '<li><b>Maturity</b> — a protocol that has run for years without a token has a record to price; a month-old one is discounted, not excluded.</li>' +
      '<li><b>Breadth</b> — each extra chain is distribution a launch inherits, worth a little, capped.</li></ul></div>' +
      '<div class="card"><h3>Who is on the board</h3><p>All ' + DATA.watchlist_size + ' watchlist protocols ' +
      '(≥' + usd(DATA.floor_usd) + ' TVL, no token recorded, not a wrapped/staked product), plus ' + DATA.early_size +
      ' early protocols below that floor passing the same screen — wrapped, staked, bridged, versioned and ' +
      'exchange-branded products are excluded at every size, and anything whose token already trades is ' +
      'evidence (Live comps), never a row.</p></div>' +
      '<div class="card"><h3>Reading a farm plan</h3><p>Each plan is generated from the protocol\'s own record: ' +
      'its category picks the core action, its cheapest chain picks where to farm, its TVL sizes the capital, ' +
      'its age sets the hold. Every step carries a cost and a time. Plans assume a points-or-snapshot airdrop ' +
      'that may never come — farm only capital you can leave deployed, and claim only from links the protocol ' +
      'itself publishes.</p></div></div>';
  }

  function drawerHtml(r) {
    var m = r.model;
    function factor(label, value, note) {
      var w = Math.max(3, Math.min(100, Math.round((value / 1.6) * 100)));
      var one = Math.round((1 / 1.6) * 100);
      return '<div class="factor"><span class="fl">' + label + '</span>' +
        '<span class="fbar"><i style="width:' + w + '%"></i><span class="one" style="left:' + one + '%"></span></span>' +
        '<span class="fv num">' + value.toFixed(2) + '×</span></div>' +
        (note ? '<div style="color:var(--faint);font-size:11.5px;margin:-4px 0 6px 162px">' + note + '</div>' : '');
    }
    var html = '<div class="scrim" data-close="1"></div><aside class="drawer" role="dialog" aria-label="' + esc(r.name) + ' detail">' +
      '<button class="x" data-close="1" aria-label="Close">✕</button>' +
      '<div class="eyebrow">Rank #' + r.rank + ' · ' + r.segment + '</div>' +
      '<h2>' + esc(r.name) + '</h2>' +
      '<div class="dcat">' + esc(r.category || 'Uncategorised') + ' · records no token · listed ' +
      (r.listed_at ? esc(r.listed_at) : 'date unknown') + '</div>' +
      '<div class="bigval num">' + usd(r.implied_value_usd) + ' <small>IMPLIED IF IT LAUNCHED TODAY</small></div>' +
      '<div class="rangelab" style="max-width:420px"><span>' + usd(r.implied_range_usd[0]) + ' bear</span>' +
      '<span>range ' + DATA.model.range_low + '×–' + DATA.model.range_high + '×</span><span>' + usd(r.implied_range_usd[1]) + ' bull</span></div>' +
      '<div class="dgrid">' +
      dstat('TVL', usd(r.tvl_usd)) +
      dstat('7-day change', '<span class="' + pctClass(r.change_7d) + '">' + pct(r.change_7d) + '</span>') +
      dstat('Age', age(r.age_days)) +
      dstat('Chains', String(r.chains.length)) +
      dstat('Category comps', m.category_comps ? String(m.category_comps) + ' live' : 'global median') +
      dstat('Implied / TVL', (r.implied_value_usd / r.tvl_usd).toFixed(2) + '×') +
      '</div>' +
      '<h3>How the number is built</h3>' +
      factor('Category multiple', m.category_multiple,
        m.category_comps ? 'median of ' + m.category_comps + ' live ' + esc(r.category || '') + ' comps, shrunk to global ' + DATA.global_median_ratio.toFixed(2) + '×' : 'no live comps in category — global median') +
      factor('Growth (7d ' + pct(r.change_7d) + ')', m.growth_multiplier) +
      factor('Maturity (' + age(r.age_days) + ')', m.maturity_multiplier) +
      factor('Chain breadth (' + r.chains.length + ')', m.breadth_multiplier) +
      '<div class="chains">' + r.chains.map(function (c) { return '<span>' + esc(c) + '</span>'; }).join('') + '</div>' +
      '<h3>Farm plan — ' + r.farm_steps.length + ' steps</h3><ol class="farm">' +
      r.farm_steps.map(function (s) { return '<li>' + esc(s) + '</li>'; }).join('') +
      '</ol></aside>';
    return html;
  }
  function dstat(k, v) {
    return '<div class="dstat"><div class="k">' + k + '</div><div class="v num">' + v + '</div></div>';
  }

  // ------------------------------------------------------------ render
  function render() {
    var tabs = [['board', 'Radar board'], ['live', 'Live comps'], ['method', 'Method']];
    var html = '<div class="wrap">' + headerHtml() + kpisHtml() + podiumHtml() +
      '<nav class="tabs">' + tabs.map(function (t) {
        return '<button class="tab' + (state.tab === t[0] ? ' on' : '') + '" data-tab="' + t[0] + '">' + t[1] + '</button>';
      }).join('') + '</nav><section class="panel">' +
      (state.tab === 'board' ? boardHtml() : state.tab === 'live' ? liveHtml() : methodHtml()) +
      '</section>' +
      '<footer>Source: ' + esc(DATA.source) + '. “Records no token” is DefiLlama\'s record, not proof none exists. ' +
      'Implied values are this entry\'s model claim, not a prediction that any protocol will launch a token, ' +
      'and farm plans are not financial advice. Dashboard renders offline from data.js; board.json carries the same rows.</footer></div>';
    if (state.selected) {
      var row = rows.filter(function (r) { return r.slug === state.selected; })[0];
      if (row) html += drawerHtml(row);
    }
    app.innerHTML = html;
    app.setAttribute('aria-busy', 'false');
    bind();
  }

  function bind() {
    app.querySelectorAll('[data-open]').forEach(function (node) {
      node.addEventListener('click', function () { state.selected = node.getAttribute('data-open'); render(); });
    });
    app.querySelectorAll('[data-close]').forEach(function (node) {
      node.addEventListener('click', function () { state.selected = null; render(); });
    });
    app.querySelectorAll('[data-tab]').forEach(function (node) {
      node.addEventListener('click', function () { state.tab = node.getAttribute('data-tab'); render(); });
    });
    app.querySelectorAll('[data-seg]').forEach(function (node) {
      node.addEventListener('click', function () {
        state.segment = node.getAttribute('data-seg'); state.shown = 25; render();
      });
    });
    app.querySelectorAll('[data-sort]').forEach(function (node) {
      node.addEventListener('click', function () {
        var key = node.getAttribute('data-sort');
        if (state.sort === key) state.dir *= -1;
        else { state.sort = key; state.dir = key === 'name' || key === 'rank' ? 1 : -1; }
        render();
      });
    });
    var q = document.getElementById('q');
    if (q) q.addEventListener('input', function () {
      state.q = q.value; state.shown = 25;
      var pos = q.selectionStart;
      render();
      var next = document.getElementById('q');
      if (next) { next.focus(); next.setSelectionRange(pos, pos); }
    });
    var cat = document.getElementById('cat');
    if (cat) cat.addEventListener('change', function () { state.category = cat.value; state.shown = 25; render(); });
    var chain = document.getElementById('chain');
    if (chain) chain.addEventListener('change', function () { state.chain = chain.value; state.shown = 25; render(); });
    var more = document.getElementById('more');
    if (more) more.addEventListener('click', function () { state.shown += 50; render(); });
  }

  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && state.selected) { state.selected = null; render(); }
  });

  // Deep links: #detail=<slug> · #cat=<category>&seg=<segment> · #tab=live|method · #q=<text>
  (function fromHash() {
    var hash = window.location.hash.replace(/^#/, '');
    if (!hash) return;
    hash.split('&').forEach(function (pair) {
      var kv = pair.split('=');
      var k = kv[0], v = decodeURIComponent(kv.slice(1).join('=') || '');
      if (k === 'detail') state.selected = v;
      else if (k === 'cat') state.category = v;
      else if (k === 'chain') state.chain = v;
      else if (k === 'seg') state.segment = v;
      else if (k === 'tab') state.tab = v;
      else if (k === 'q') state.q = v;
    });
  })();

  render();
})();
