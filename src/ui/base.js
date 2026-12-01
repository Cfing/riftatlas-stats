/*
 * RiftAtlas Stats+ - UI foundations: design tokens (taken from play.riftatlas.com), formatters, small components.
 * Everything returns HTML strings; the app re-renders from state (see main.js).
 */
(function (root) {
  'use strict';

  /* ------------------------------- tokens ------------------------------- */
  // Sampled from the site: page #07101c, panels rgba(5,10,18,.86), 1px cool-grey borders, square corners,
  // gold #ffe7b7 primary, cyan #9fdff2 emphasis, muted blue-greys for labels, Bricolage Grotesque.
  const CSS = `
:host{all:initial}
*{box-sizing:border-box}
.ra{--bg:#07101c;--panel:rgba(5,10,18,.94);--raised:rgba(255,255,255,.045);--hover:rgba(255,255,255,.075);
  --line:rgba(176,188,206,.16);--line2:rgba(132,167,205,.26);--text:#eef3ff;--text2:#c9d6e4;--muted:#8fa7be;--faint:#6f8399;
  --gold:#ffe7b7;--gold-ink:#1d160a;--cyan:#9fdff2;--cyan2:#83dbe8;--win:#8fdcae;--loss:#e3a4a3;--warn:#e8c47a;
  font-family:"Bricolage Grotesque","Segoe UI",system-ui,sans-serif;color:var(--text);font-size:14px;line-height:1.35;
  font-variant-numeric:tabular-nums;-webkit-font-smoothing:antialiased}
.ra button{font:inherit;color:inherit;cursor:pointer}
.ra :focus-visible{outline:2px solid var(--cyan2);outline-offset:1px}
.ra h1,.ra h2,.ra h3{margin:0;font-weight:600;letter-spacing:-.01em}
.up{font-size:11px;font-weight:600;letter-spacing:.09em;text-transform:uppercase;color:var(--faint)}
.muted{color:var(--muted)}.faint{color:var(--faint)}.win{color:var(--win)}.loss{color:var(--loss)}.gold{color:var(--gold)}.cyan{color:var(--cyan)}
.dim{opacity:.5}.nowrap{white-space:nowrap}.right{text-align:right}.center{text-align:center}

/* buttons */
.btn{background:var(--raised);border:1px solid var(--line);border-radius:2px;padding:7px 12px;font-size:13px;font-weight:500;color:var(--text2)}
.btn:hover{background:var(--hover);border-color:var(--line2);color:var(--text)}
.btn.gold{background:var(--gold);border-color:var(--gold);color:var(--gold-ink);font-weight:600}
.btn.gold:hover{filter:brightness(1.06)}
.btn.ghost{background:transparent}
.btn.danger:hover{border-color:var(--loss);color:var(--loss)}
.btn.sm{padding:4px 9px;font-size:12px}
.chip{display:inline-flex;align-items:center;gap:6px;border:1px solid var(--line);border-radius:2px;padding:2px 8px;font-size:12px;color:var(--text2);background:var(--raised)}
.chip.win{color:var(--win);border-color:rgba(143,220,174,.35);background:rgba(143,220,174,.08)}
.chip.loss{color:var(--loss);border-color:rgba(227,164,163,.35);background:rgba(227,164,163,.08)}

/* launcher + nav entry */
.fab{position:fixed;right:18px;bottom:18px;z-index:2147483000;display:flex;align-items:center;gap:8px;background:var(--panel);
  border:1px solid var(--line2);border-radius:2px;padding:9px 14px;font-size:13px;font-weight:600;color:var(--text);
  box-shadow:0 8px 28px rgba(0,0,0,.5);backdrop-filter:blur(8px)}
.fab:hover{border-color:var(--gold)}
.fab i{font-style:normal;color:var(--gold)}
.navbtn{display:inline-flex;align-items:center;gap:7px;background:none;border:0;color:var(--text2);font-size:14px;padding:6px 4px;cursor:pointer}
.navbtn:hover{color:var(--gold)}

/* simple panel */
.panel{position:fixed;right:18px;bottom:64px;z-index:2147483000;width:470px;max-width:calc(100vw - 24px);height:min(78vh,760px);
  display:flex;flex-direction:column;overflow:hidden;background:var(--panel);border:1px solid var(--line2);border-radius:2px;box-shadow:0 18px 50px rgba(0,0,0,.6);backdrop-filter:blur(10px)}
.panel .hd{display:flex;align-items:center;gap:10px;padding:12px 14px;border-bottom:1px solid var(--line);flex:none;background:var(--panel)}
.panel .hd .btn{white-space:nowrap;flex:none}.panel .hd .brand{flex:none}.panel .hd .sel{min-width:0;flex:1 1 0}
.panel .bd{padding:14px;flex:1;min-height:0;overflow-y:auto;overflow-x:hidden}
.x.sm{font-size:16px}.rm{width:34px;text-align:right}.warn a.btn{text-decoration:none}
.x{background:none;border:0;color:var(--muted);font-size:20px;line-height:1;padding:2px 6px}.x:hover{color:var(--text)}

/* dashboard shell */
.warn{display:flex;align-items:center;gap:12px;padding:9px 18px;border-bottom:1px solid var(--line);background:rgba(227,164,163,.1);color:var(--text);font-size:13px;flex:none}.warn b{color:var(--loss)}.warn .sp{flex:1}
.modal-scrim{position:absolute;inset:0;z-index:5;background:rgba(2,6,12,.66);display:flex;align-items:center;justify-content:center;padding:16px}
.modal{width:min(420px,100%);background:var(--panel);border:1px solid var(--line2,var(--line));border-radius:2px;padding:16px 18px;box-shadow:0 20px 60px rgba(0,0,0,.55)}
.modal h3{margin:0 0 8px;font-size:15px}.modal p{margin:0 0 16px;line-height:1.5}
.scrim{position:fixed;inset:0;z-index:2147483001;background:rgba(2,6,12,.72);backdrop-filter:blur(3px);display:flex;align-items:center;justify-content:center;padding:2.5vh 2vw}
.dash{position:relative;width:min(1240px,100%);height:min(900px,100%);display:flex;flex-direction:column;background:var(--panel);border:1px solid var(--line2);border-radius:2px;box-shadow:0 24px 80px rgba(0,0,0,.7);overflow:hidden}
.dash-hd{display:flex;align-items:center;gap:18px;padding:0 18px;border-bottom:1px solid var(--line);min-height:52px;flex:none}
.brand{display:flex;align-items:center;gap:9px;font-size:12px;font-weight:700;letter-spacing:.12em;color:var(--cyan2);text-transform:uppercase;white-space:nowrap}
.tabs{display:flex;gap:2px;flex:1;overflow-x:auto}
.tab{background:none;border:0;border-bottom:2px solid transparent;padding:16px 12px 14px;font-size:13.5px;font-weight:500;color:var(--muted);white-space:nowrap}
.tab:hover{color:var(--text)}
.tab.on{color:var(--text);border-bottom-color:var(--cyan2)}
.filters{display:flex;flex-wrap:wrap;gap:10px;align-items:center;padding:10px 18px;border-bottom:1px solid var(--line);flex:none;background:rgba(255,255,255,.02)}
.filters label{display:flex;align-items:center;gap:8px}
.sel{background:var(--bg);color:var(--text);border:1px solid var(--line2);border-radius:2px;padding:6px 9px;font:inherit;font-size:13px;max-width:240px}
.sel:hover{border-color:var(--cyan2)}
.dash-bd{flex:1;overflow:auto;padding:18px}
.seg{display:inline-flex;border:1px solid var(--line2);border-radius:2px;overflow:hidden}
.seg button{background:none;border:0;padding:6px 11px;font-size:12.5px;color:var(--muted)}
.seg button.on{background:rgba(131,219,232,.14);color:var(--text)}
.seg button+button{border-left:1px solid var(--line)}

/* layout */
.grid>*,.row>*{min-width:0}
.panel{overflow-x:hidden}
.grid{display:grid;gap:14px}.g2{grid-template-columns:1fr 1fr}.g3{grid-template-columns:repeat(3,1fr)}.g4{grid-template-columns:repeat(4,1fr)}.g5{grid-template-columns:repeat(5,1fr)}.g6{grid-template-columns:repeat(6,1fr)}
.g13{grid-template-columns:1.4fr 1fr}
@media(max-width:980px){.g3,.g4,.g5,.g6,.g13{grid-template-columns:1fr 1fr}.g2{grid-template-columns:1fr}}
.card{background:var(--raised);border:1px solid var(--line);border-radius:2px;padding:14px 16px}
.card h3{font-size:12px;font-weight:700;letter-spacing:.09em;text-transform:uppercase;color:var(--faint);margin-bottom:10px;display:flex;justify-content:space-between;align-items:center}
.kpi .v{font-size:30px;font-weight:700;letter-spacing:-.02em;line-height:1.05}
.kpi .l{margin-top:6px}
.kpi .s{font-size:12px;color:var(--muted);margin-top:2px}
.stack>*+*{margin-top:14px}
.row{display:flex;align-items:center;gap:10px}.between{justify-content:space-between}.wrap{flex-wrap:wrap}
.sp{flex:1}
.note{font-size:12px;color:var(--muted);line-height:1.5}
.hint{border-left:2px solid var(--cyan2);padding:6px 10px;background:rgba(131,219,232,.06);font-size:12.5px;color:var(--text2)}
.empty{padding:40px 20px;text-align:center;color:var(--muted);line-height:1.6}
.empty b{color:var(--text);font-size:16px;display:block;margin-bottom:6px}

/* tables */
table.t{width:100%;border-collapse:collapse;font-size:13px}
.t th{font-size:11px;font-weight:600;letter-spacing:.07em;text-transform:uppercase;color:var(--faint);text-align:right;padding:8px 10px;border-bottom:1px solid var(--line);white-space:nowrap;position:sticky;top:-18px;background:var(--panel)}
.t th:first-child,.t td:first-child{text-align:left}
.t th.sort{cursor:pointer}.t th.sort:hover{color:var(--text)}.t th.cur{color:var(--cyan)}
.t td{padding:8px 10px;text-align:right;border-bottom:1px solid rgba(176,188,206,.08);vertical-align:middle}
.t tr.click{cursor:pointer}.t tr.click:hover td{background:var(--hover)}
.t tr.open td{background:rgba(131,219,232,.05)}
.t td.l{text-align:left}
.t.mini th{position:static;background:transparent;padding:4px 8px}
.t.mini td{padding:5px 8px}
.t.mini{table-layout:auto}
.vsbox{max-height:230px;overflow:auto;border:1px solid var(--line);border-radius:2px}
.ent{display:flex;align-items:center;gap:10px;min-width:0;text-align:left}
.ent span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.art{flex:none;width:30px;height:40px;border:1px solid var(--line);background:#0b1626 center top/cover no-repeat;border-radius:1px;overflow:hidden}
.art img{width:100%;height:100%;object-fit:cover;object-position:top;display:block}
.art.lg{width:54px;height:75px}.art.sm{width:22px;height:30px}
.sub{font-size:11.5px;color:var(--faint)}

/* win-rate bar */
.wr{display:inline-flex;align-items:center;gap:8px;min-width:150px;justify-content:flex-end}
.wr.nb{min-width:0}
.wr .num{width:42px;text-align:right;font-weight:600}
.wr.nb .num{width:auto}
.wr .bar{position:relative;flex:none;width:84px;height:8px;background:rgba(255,255,255,.07);border-radius:1px}
.wr .bar i{position:absolute;left:0;top:0;bottom:0;border-radius:1px}
.wr .bar u{position:absolute;top:-2px;bottom:-2px;width:1px;background:rgba(255,255,255,.45);left:50%}
.wr .bar s{position:absolute;top:2px;height:4px;background:rgba(255,255,255,.28);border-radius:1px}
.wr .bar{overflow:visible}
.good{color:var(--win)}.bad{color:var(--loss)}.neutral{color:var(--text)}
.fill-good{background:var(--win)}.fill-bad{background:var(--loss)}.fill-neutral{background:var(--cyan2)}
.small-n{opacity:.55}

/* chips / dots */
.dots{display:flex;gap:3px;flex-wrap:wrap}.dots i{width:10px;height:10px;border-radius:1px;background:var(--faint)}
.dots i.w{background:var(--win)}.dots i.l{background:var(--loss)}.dots i.inf{outline:1px dashed rgba(255,255,255,.55);outline-offset:-1px}
.pill{display:inline-block;font-size:11px;font-weight:600;padding:1px 6px;border-radius:2px;border:1px solid var(--line2);color:var(--muted)}
.pill.on{color:var(--gold);border-color:rgba(255,231,183,.4)}
.sig{color:var(--gold)}

/* heatmap */
.heat{display:grid;gap:3px}
.heat .c{padding:8px 4px;text-align:center;font-size:12.5px;font-weight:600;border-radius:1px;min-height:44px;display:flex;flex-direction:column;justify-content:center;border:1px solid transparent}
.heat .c small{font-weight:400;font-size:10.5px;opacity:.75}
.heat .h{font-size:11px;color:var(--muted);font-weight:500;padding:4px;display:flex;align-items:flex-end;justify-content:center;text-align:center;line-height:1.15}
.heat .r{font-size:12.5px;color:var(--text2);display:flex;align-items:center;gap:8px;padding-right:8px}

svg text{font-family:inherit}
.chart{width:100%;height:auto;display:block}
.legend-dot{display:inline-block;width:8px;height:8px;border-radius:1px;margin-right:6px}
details.def summary{cursor:pointer;color:var(--cyan);font-size:12.5px}
details.def dl{margin:10px 0 0;display:grid;grid-template-columns:150px 1fr;gap:6px 14px;font-size:12.5px}
details.def dt{color:var(--text);font-weight:600}details.def dd{margin:0;color:var(--muted)}
.scroll-y{overflow:auto}.scroll-x{overflow-x:auto;padding-bottom:4px}
`;

  /* ------------------------------ formatters ------------------------------ */
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const pct = (x, d = 0) => (x === null || x === undefined || Number.isNaN(x) ? '–' : (x * 100).toFixed(d) + '%');
  const pp = (x, d = 0) => (x === null || x === undefined || Number.isNaN(x) ? '–' : (x >= 0 ? '+' : '−') + Math.abs(x * 100).toFixed(d) + ' pp');
  const rc = (r) => `${r.w}–${r.l}`;
  const num = (x, d = 1) => (x === null || x === undefined ? '–' : x.toFixed(d));
  const ago = (t, now = Date.now()) => {
    if (!t) return '–';
    const d = Math.floor((now - t) / 86400000);
    if (d < 1) return 'today';
    if (d === 1) return 'yesterday';
    if (d < 30) return d + ' days ago';
    return new Date(t).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  };
  const dateTime = (t) => (t ? new Date(t).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }) : '–');

  const MIN_N = 10; // below this a win rate is dimmed
  const tone = (r) => (r.n === 0 || r.wr === null ? 'neutral' : r.wr >= 0.55 ? 'good' : r.wr <= 0.45 ? 'bad' : 'neutral');
  const small = (r) => (r.n < MIN_N ? ' small-n' : '');

  /* ------------------------------- components ------------------------------- */
  const CARD_BASE = 'https://assets.riftatlas-workers.com/cdn-cgi/image/width=96,quality=75,format=auto,fit=scale-down/riftbound/cards/small-v2/';
  const art = (code, cls = '') => `<span class="art ${cls}">${code ? `<img loading="lazy" alt="" src="${CARD_BASE}${esc(code)}.webp">` : ''}</span>`;
  const legendChip = (name, code, sub) => `<span class="ent">${art(code)}<span><b style="font-weight:600">${esc(name || 'Unknown')}</b>${sub ? `<br><span class="sub">${sub}</span>` : ''}</span></span>`;
  const shortLegend = (n) => String(n || '').split(',')[0];

  /** Win rate with bar, 50% marker and the 95% interval whisker. r = { w,l,n,wr,ci }. */
  function wrCell(r, opts = {}) {
    if (!r || !r.n) return '<span class="faint">–</span>';
    const t = tone(r);
    const ci = r.ci ? `<s style="left:${(r.ci[0] * 100).toFixed(1)}%;width:${((r.ci[1] - r.ci[0]) * 100).toFixed(1)}%"></s>` : '';
    const bar = opts.noBar ? '' : `<span class="bar"><i class="fill-${t}" style="width:${(r.wr * 100).toFixed(1)}%"></i><u></u>${r.n >= 3 ? ci : ''}</span>`;
    const tip = `${rc(r)} · ${r.n} ${opts.unit || 'matches'}` +(r.ci ? ` · 95% interval ${pct(r.ci[0])}–${pct(r.ci[1])}` : '');
    return `<span class="wr${small(r)}${opts.noBar ? ' nb' : ''}" title="${esc(tip)}"><span class="num ${t}">${pct(r.wr)}</span>${bar}</span>`;
  }

  const dots = (list, max = 20) => `<div class="dots">${list.slice(-max).map((g) => `<i class="${g.result === 'win' ? 'w' : 'l'}${g.inferred ? ' inf' : ''}" title="${esc((g.result === 'win' ? 'Win' : 'Loss') + ' vs ' + shortLegend(g.oppLegend) + (g.inferred ? ' (unfinished)' : ''))}"></i>`).join('')}</div>`;

  /** Rolling win-rate line chart. points from analytics.trend. */
  function trendChart(points, opts = {}) {
    if (!points.length) return '<div class="empty">No matches yet</div>';
    const W = opts.w || 760, H = opts.h || 190, pl = 34, pr = 14, pt = 12, pb = 24;
    const iw = W - pl - pr, ih = H - pt - pb;
    const x = (i) => pl + (points.length === 1 ? iw / 2 : (i / (points.length - 1)) * iw);
    const y = (v) => pt + (1 - v) * ih;
    const grid = [0, 0.25, 0.5, 0.75, 1].map((v) => `<line x1="${pl}" x2="${W - pr}" y1="${y(v)}" y2="${y(v)}" stroke="${v === 0.5 ? 'rgba(255,255,255,.28)' : 'rgba(255,255,255,.08)'}" ${v === 0.5 ? 'stroke-dasharray="4 4"' : ''}/><text x="${pl - 6}" y="${y(v) + 4}" text-anchor="end" font-size="10.5" fill="#6f8399">${v * 100}</text>`).join('');
    const shown = points.map((p, i) => [p, i]).filter(([p]) => p.wr !== null);
    if (!shown.length) return '<div class="empty">Not enough matches for a trend yet</div>';
    const line = (key) => shown.map(([p, i], k) => `${k ? 'L' : 'M'}${x(i).toFixed(1)},${y(p[key]).toFixed(1)}`).join(' ');
    const roll = line('wr');
    const total = line('total');
    const area = `${roll} L${x(shown[shown.length - 1][1]).toFixed(1)},${y(0)} L${x(shown[0][1]).toFixed(1)},${y(0)} Z`;
    const last = shown[shown.length - 1][0];
    const dotsSvg = points.length <= 80 ? shown.map(([p, i]) => `<circle cx="${x(i).toFixed(1)}" cy="${y(p.wr).toFixed(1)}" r="2.6" fill="${p.result === 'win' ? '#8fdcae' : '#e3a4a3'}" opacity=".9"><title>Match ${p.i}: ${p.result === 'win' ? 'win' : 'loss'} · rolling ${pct(p.wr)} (last ${p.n})</title></circle>`).join('') : '';
    return `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Win rate trend">${grid}
      <path d="${area}" fill="rgba(131,219,232,.08)"/><path d="${total}" fill="none" stroke="#6f8399" stroke-width="1.5" stroke-dasharray="3 3"/>
      <path d="${roll}" fill="none" stroke="#9fdff2" stroke-width="2"/>${dotsSvg}
      <text x="${x(points.length - 1) - 4}" y="${Math.max(y(last.wr) - 8, 12)}" text-anchor="end" font-size="12" font-weight="700" fill="#eef3ff">${pct(last.wr)}</text>
      <text x="${pl}" y="${H - 6}" font-size="10.5" fill="#6f8399">match 1</text><text x="${W - pr}" y="${H - 6}" text-anchor="end" font-size="10.5" fill="#6f8399">match ${points.length}</text></svg>`;
  }

  /** Horizontal comparison bars, e.g. play vs draw. rows: [{label, r}] */
  function compareBars(rows) {
    return rows.map((x) => `<div class="row" style="margin:7px 0"><div style="width:96px" class="muted">${esc(x.label)}</div><div class="sp">${wrCell(x.r)}</div><div class="faint nowrap" style="width:70px;text-align:right">${rc(x.r)} · n=${x.r.n}</div></div>`).join('');
  }

  function kpi(label, value, cls, sub) {
    return `<div class="card kpi"><div class="v ${cls || ''}">${value}</div><div class="l up">${esc(label)}</div>${sub ? `<div class="s">${sub}</div>` : ''}</div>`;
  }

  /**
   * Prefilled GitHub issue for a capture problem. The extension sends nothing itself: this is only a link, and the
   * user decides whether to open it and submit. It carries technical facts, nothing about the account or opponents.
   * env: { repo, version, userAgent }.
   */
  function issueUrl(issues, env) {
    const uniq = (f) => [...new Set(issues.map(f))].join(', ');
    const chrome = ((env.userAgent || '').match(/Chrome\/[\d.]+/) || ['unknown'])[0];
    const lines = [
      '**Extension version:** ' + (env.version || '?'),
      '**Browser:** ' + chrome,
      '**Problems:** ' + issues.length + ' (' + uniq((i) => i.reason) + ')',
      '**Role seen:** ' + uniq((i) => String(i.role)) + ' | **seated:** ' + uniq((i) => String(i.seated)) + ' | **phase:** ' + uniq((i) => String(i.phase)),
      '',
      '_Nothing about your account or opponents is included. What were you doing when it happened?_',
      '',
    ];
    const q = encodeURIComponent;
    return env.repo.replace(/\/+$/, '') + '/issues/new?labels=capture-problem&title=' + q('Capture problem: ' + uniq((i) => i.reason)) + '&body=' + q(lines.join('\n'));
  }

  /** Shown when the capture could not record a game it saw start (the site may have changed). */
  const healthBanner = (issues, env) => {
    if (!issues || !issues.length) return '';
    const report = env && env.repo
      ? `<a class="btn sm" target="_blank" rel="noopener noreferrer" href="${esc(issueUrl(issues, env))}">Report on GitHub</a>` : '';
    const what = esc([...new Set(issues.map((i) => i.reason))].join(', '));
    return `<div class="warn" role="alert"><span><b>Capture problem.</b> ${issues.length} recent game${issues.length === 1 ? '' : 's'} started without being recorded (${what}). The site may have changed.</span><span class="sp"></span>${report}<button class="btn sm" data-a="ack-health">Dismiss</button></div>`;
  };

  const api = { healthBanner, issueUrl, CSS, esc, pct, pp, rc, num, ago, dateTime, tone, small, art, legendChip, shortLegend, wrCell, dots, trendChart, compareBars, kpi, MIN_N, CARD_BASE };
  root.RAUI = Object.assign(root.RAUI || {}, api);
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
