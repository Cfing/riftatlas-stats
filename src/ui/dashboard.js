/*
 * RiftAtlas Stats - the advanced view: Overview, Deck, Cards, Matchups, Games, Data.
 * Pure rendering: takes a context object (see main.js) and returns HTML.
 */
(function (root) {
  'use strict';
  const U = root.RAUI;
  const A = () => root.RAStats.analytics;
  const C = () => root.RAStats;

  const TABS = [['overview', 'Overview'], ['deck', 'Deck'], ['cards', 'Cards'], ['matchups', 'Matchups'], ['games', 'Games'], ['data', 'Data']];

  const empty = (title, body) => `<div class="empty"><b>${title}</b>${body}</div>`;
  const heat = (r) => {
    if (!r || !r.n) return 'background:transparent;border-color:rgba(176,188,206,.1)';
    const d = Math.max(-0.5, Math.min(0.5, r.wr - 0.5)) * 2; // -1..1
    const conf = Math.min(1, 0.35 + r.n / 8);
    const a = (0.1 + Math.abs(d) * 0.5) * conf;
    return d >= 0 ? `background:rgba(143,220,174,${a.toFixed(2)})` : `background:rgba(227,164,163,${a.toFixed(2)})`;
  };

  /* ------------------------------ overview ------------------------------ */
  function overview(ctx) {
    const L = ctx.list;
    if (!L.length) return empty('No games match these filters', 'Change the deck, opponent or period above.');
    const r = A().deckReport(L, ctx.now);
    const decks = A().deckTable(L);
    const k = [
      U.kpi('Game win rate', U.pct(r.games.wr), U.tone(r.games), `${U.rc(r.games)} · n=${r.games.n}`),
      U.kpi('Match win rate', U.pct(r.matches.wr), U.tone(r.matches), `${U.rc(r.matches)}${r.matches.inferred ? ` · ${r.matches.inferred} unfinished` : ''}`),
      U.kpi('Going first', U.pct(r.first.wr), U.tone(r.first), `${U.rc(r.first)} · n=${r.first.n}`),
      U.kpi('Going second', U.pct(r.second.wr), U.tone(r.second), `${U.rc(r.second)} · n=${r.second.n}`),
      U.kpi('Play − draw', r.delta === null ? '–' : U.pp(r.delta), r.delta === null ? '' : (r.delta >= 0 ? 'good' : 'bad'), 'win rate on the play minus on the draw'),
      U.kpi('Current streak', r.form.streak.type ? `${r.form.streak.n}${r.form.streak.type === 'win' ? 'W' : 'L'}` : '–', r.form.streak.type === 'win' ? 'good' : r.form.streak.type === 'loss' ? 'bad' : '', `last 10: ${U.rc(r.form.last10)}`),
    ].join('');
    const rows = decks.map((d) => `<tr class="click" data-a="goto-deck" data-v="${U.esc(d.legend)}">
      <td class="l">${U.legendChip(U.shortLegend(d.legend), d.code, U.esc(d.legend.split(',')[1] ? d.legend.split(',').slice(1).join(',').trim() : ''))}</td>
      <td>${d.games.n}<div class="sub">${U.pct(d.share)} of games</div></td>
      <td>${U.wrCell(d.games)}</td><td>${U.wrCell(d.first, { noBar: true })}<div class="sub">${U.rc(d.first)}</div></td><td>${U.wrCell(d.second, { noBar: true })}<div class="sub">${U.rc(d.second)}</div></td>
      <td>${U.rc(d.matches)}<div class="sub">${U.pct(d.matches.wr)}</div></td><td class="muted">${U.ago(d.lastPlayed, ctx.now)}</td></tr>`).join('');
    return `<div class="stack">
      <div class="grid g6">${k}</div>
      <div class="card"><h3><span>Win rate trend</span><span class="faint" style="text-transform:none;letter-spacing:0;font-weight:400">solid: last 20 games · dashed: running total</span></h3>
        ${U.trendChart(r.trend)}<div style="margin-top:10px">${U.dots(L, 40)}</div></div>
      <div class="card" style="padding:0"><h3 style="padding:14px 16px 0;margin-bottom:6px">Decks <span class="faint" style="text-transform:none;letter-spacing:0;font-weight:400">click a deck for details</span></h3>
        <table class="t"><thead><tr><th>Deck</th><th>Games</th><th>Win rate</th><th>On the play</th><th>On the draw</th><th>Matches</th><th>Last played</th></tr></thead><tbody>${rows}</tbody></table></div>
    </div>`;
  }

  /* -------------------------------- deck -------------------------------- */
  function deckTab(ctx) {
    if (!ctx.deck) return empty('Choose a deck', 'Pick a deck in the filter bar above.');
    const L = ctx.list;
    if (!L.length) return empty('No games match these filters', 'Change the opponent or period above.');
    const r = A().deckReport(L, ctx.now);
    const first = L[L.length - 1];
    const mm = r.matchups.map((m) => `<tr>
      <td class="l">${U.legendChip(U.shortLegend(m.legend), m.code)}</td><td>${m.all.n}<div class="sub">${U.pct(m.share)}</div></td>
      <td>${U.wrCell(m.all)}</td><td>${m.first.n ? U.wrCell(m.first, { noBar: true }) + `<div class="sub">${U.rc(m.first)}</div>` : '<span class="faint">–</span>'}</td>
      <td>${m.second.n ? U.wrCell(m.second, { noBar: true }) + `<div class="sub">${U.rc(m.second)}</div>` : '<span class="faint">–</span>'}</td></tr>`).join('');
    const mull = r.mulligans.some((m) => m.n) ? r.mulligans.map((m) => `<div class="row" style="margin:7px 0"><div style="width:96px" class="muted">${m.cards === 0 ? 'Kept all' : `Redrew ${m.cards}`}</div><div class="sp">${U.wrCell(m)}</div><div class="faint" style="width:60px;text-align:right">n=${m.n}</div></div>`).join('')
      : '<div class="faint">Recorded from new games.</div>';
    return `<div class="stack">
      <div class="card row" style="gap:16px">${U.art(first.myLegendCode, 'lg')}
        <div class="sp"><h2 style="font-size:22px">${U.esc(ctx.deck)}</h2><div class="muted" style="margin:3px 0 8px">${r.games.n} games · ${r.matches.n} matches · last played ${U.ago(first.startedAt, ctx.now)}</div>${U.dots(L, 30)}</div></div>
      <div class="grid g6">
        ${U.kpi('Game win rate', U.pct(r.games.wr), U.tone(r.games), `${U.rc(r.games)}${r.games.ci ? ` · ${U.pct(r.games.ci[0])}–${U.pct(r.games.ci[1])}` : ''}`)}
        ${U.kpi('Match win rate', U.pct(r.matches.wr), U.tone(r.matches), `${U.rc(r.matches)}${r.matches.inferred ? ` · ${r.matches.inferred} unfinished` : ''}`)}
        ${U.kpi('Going first', U.pct(r.first.wr), U.tone(r.first), `${U.rc(r.first)} · n=${r.first.n}`)}
        ${U.kpi('Going second', U.pct(r.second.wr), U.tone(r.second), `${U.rc(r.second)} · n=${r.second.n}`)}
        ${U.kpi('Play − draw', r.delta === null ? '–' : U.pp(r.delta), r.delta === null ? '' : (r.delta >= 0 ? 'good' : 'bad'), 'on the play minus on the draw')}
        ${U.kpi('Streak', r.form.streak.type ? `${r.form.streak.n}${r.form.streak.type === 'win' ? 'W' : 'L'}` : '–', r.form.streak.type === 'win' ? 'good' : r.form.streak.type === 'loss' ? 'bad' : '', `last 10: ${U.rc(r.form.last10)}`)}
      </div>
      <div class="grid g13">
        <div class="card"><h3><span>Win rate trend</span><span class="faint" style="text-transform:none;letter-spacing:0;font-weight:400">last 20 games</span></h3>${U.trendChart(r.trend, { h: 210 })}</div>
        <div class="card"><h3>Best of three</h3>
          ${U.compareBars([{ label: 'Game 1', r: r.bo3.game1 }, { label: 'Games 2–3', r: r.bo3.postBoard }])}
          <div class="row" style="margin:7px 0"><div style="width:96px" class="muted">Comeback</div><div class="sp">${U.wrCell({ ...r.bo3.comeback, l: r.bo3.comeback.n - r.bo3.comeback.w, ci: null })}</div><div class="faint" style="width:70px;text-align:right">n=${r.bo3.comeback.n}</div></div>
          <div class="row" style="margin:7px 0"><div style="width:96px" class="muted">Closeout</div><div class="sp">${U.wrCell({ ...r.bo3.closeout, l: r.bo3.closeout.n - r.bo3.closeout.w, ci: null })}</div><div class="faint" style="width:70px;text-align:right">n=${r.bo3.closeout.n}</div></div>
          <div class="note" style="margin-top:8px">Comeback = match won after losing game 1. Closeout = match won after winning game 1.<br>After a loss you pick the turn order: you chose to go first <b class="gold">${U.pct(r.bo3.choice.pct)}</b> of the time (n=${r.bo3.choice.n}).</div></div>
      </div>
      <div class="card" style="padding:0"><h3 style="padding:14px 16px 0;margin-bottom:6px">Against each opponent legend</h3>
        <table class="t"><thead><tr><th>Opponent</th><th>Games</th><th>Win rate</th><th>On the play</th><th>On the draw</th></tr></thead><tbody>${mm}</tbody></table></div>
      <div class="grid g3">
        <div class="card"><h3>Mulligans</h3>${mull}<div class="note" style="margin-top:6px">Win rate by number of cards redrawn.</div></div>
        <div class="card"><h3>Game length</h3>
          <div class="kv row between" style="margin:6px 0"><span class="muted">Minutes (win / loss)</span><b>${U.num(r.length.minWin)} / ${U.num(r.length.minLoss)}</b></div>
          <div class="kv row between" style="margin:6px 0"><span class="muted">Turns (win / loss)</span><b>${U.num(r.length.turnsWin)} / ${U.num(r.length.turnsLoss)}</b></div></div>
        <div class="card"><h3>Notes</h3>
          <div class="kv row between" style="margin:6px 0"><span class="muted">Rewinds per game</span><b>${U.num(r.rewindsPerGame, 2)}</b></div>
          <div class="kv row between" style="margin:6px 0"><span class="muted">Unfinished games</span><b>${r.inferredGames}</b></div>
          <div class="note">Unfinished = opponent left. Tied or ahead counts as a win, behind as a loss.</div></div>
      </div>
    </div>`;
  }

  /* -------------------------------- cards -------------------------------- */
  const CARD_SORT = {
    name: (r) => r.name.toLowerCase(), n: (r) => r.n, seen: (r) => r.seenPct === null ? -1 : r.seenPct,
    gih: (r) => (r.gih.wr === null ? -1 : r.gih.wr), gns: (r) => (r.gns.wr === null ? -1 : r.gns.wr),
    iwd: (r) => (r.iwd ? r.iwd.diff : -9),
  };

  function boost(r) {
    if (!r.iwd) return '<span class="faint" title="Needs games where the card was drawn later and games where it was never seen">–</span>';
    const c = r.iwd.diff >= 0 ? 'good' : 'bad';
    return `<span class="${c} ${r.iwd.significant ? '' : 'dim'}" title="Win rate when drawn later minus when never seen. p = ${r.iwd.p.toFixed(3)}${r.iwd.significant ? ' (significant)' : ' (not significant yet)'}"><b>${U.pp(r.iwd.diff)}</b>${r.iwd.significant ? ' <span class="sig">●</span>' : ''}</span>`;
  }

  function cardsTab(ctx) {
    if (!ctx.deck) return empty('Choose a deck', 'Card statistics are per deck. Pick one in the filter bar above.');
    const cr = A().cardReport(ctx.list);
    const head = `<details class="def card"><summary>How to read these numbers</summary><dl>
      <dt>Seen</dt><dd>Share of games with the card in your deck where a copy was in your hand (kept opening hand or drawn).</dd>
      <dt>Win % in hand</dt><dd>Win rate of games where you held at least one copy.</dd>
      <dt>Win % not seen</dt><dd>Win rate of games where the card was in your deck but never in your hand.</dd>
      <dt>Boost when drawn</dt><dd>Win rate when the first copy came after the opening hand, minus the not-seen win rate. ● = statistically significant (p &lt; 0.05).</dd>
      <dt>What is not assumed</dt><dd>Nothing about what the card did: whether it was played, resolved or countered is not used. Draws undone by a rewind are removed, cards sent back by a mulligan are not counted.</dd></dl></details>`;
    if (!cr.games) {
      return `<div class="stack">${head}${empty('No card data for this selection yet', 'Cards are recorded live while you play, with the new version of the extension. Play a game and come back.')}</div>`;
    }
    const min = ctx.ui.cardMin;
    const { k, dir } = ctx.ui.cardSort;
    let rows = cr.rows.filter((r) => r.n >= min);
    rows.sort((a, b) => { const x = CARD_SORT[k](a), y = CARD_SORT[k](b); return (x < y ? -1 : x > y ? 1 : 0) * dir || a.name.localeCompare(b.name); });
    const th = (key, label, tip) => `<th class="sort ${k === key ? 'cur' : ''}" data-a="sort" data-v="${key}" title="${U.esc(tip || '')}">${label}${k === key ? (dir > 0 ? ' ▲' : ' ▼') : ''}</th>`;
    const body = rows.map((r) => {
      const open = ctx.ui.openCard === r.name;
      const main = `<tr class="click ${open ? 'open' : ''}" data-a="card" data-v="${U.esc(r.name)}">
        <td class="l"><span class="ent">${U.art(r.code)}<span><b style="font-weight:600">${U.esc(r.name)}</b><br><span class="sub">${r.copies}× in deck</span></span></span></td>
        <td>${r.n}</td><td>${U.pct(r.seenPct)}</td><td>${U.wrCell(r.gih)}<div class="sub">${U.rc(r.gih)}</div></td><td>${U.wrCell(r.gns)}<div class="sub">${U.rc(r.gns)}</div></td><td>${boost(r)}</td></tr>`;
      if (!open) return main;
      const vs = A().cardVsLegend(ctx.list, r.name);
      const copies = r.byCopies.map((b) => `<div class="row" style="margin:6px 0"><div style="width:88px" class="muted">${b.copies === 0 ? 'Not seen' : b.copies === 3 ? '3+ copies' : b.copies + (b.copies === 1 ? ' copy' : ' copies')}</div><div class="sp">${U.wrCell(b)}</div><div class="faint" style="width:50px;text-align:right">n=${b.n}</div></div>`).join('');
      const vsRows = vs.map((v) => `<tr><td class="l">${U.esc(U.shortLegend(v.legend))}</td><td>${v.n}</td><td>${U.wrCell(v.gih, { noBar: true })}<span class="sub"> ${U.rc(v.gih)}</span></td><td>${U.wrCell(v.gns, { noBar: true })}<span class="sub"> ${U.rc(v.gns)}</span></td></tr>`).join('');
      return main + `<tr class="open"><td colspan="6" style="padding:12px 16px 18px;text-align:left"><div class="grid" style="grid-template-columns:1fr 1fr 1.25fr">
        <div><div class="up" style="margin-bottom:6px">By copies seen</div>${copies}</div>
        <div><div class="up" style="margin-bottom:6px">Opening hand vs drawn later</div>
          <div class="row" style="margin:6px 0"><div style="width:96px" class="muted">In opening hand</div><div class="sp">${U.wrCell(r.oh)}</div><div class="faint" style="width:50px;text-align:right">n=${r.oh.n}</div></div>
          <div class="row" style="margin:6px 0"><div style="width:96px" class="muted">Drawn later</div><div class="sp">${U.wrCell(r.gd)}</div><div class="faint" style="width:50px;text-align:right">n=${r.gd.n}</div></div>
          <div class="note" style="margin-top:8px">${r.avgFirstDrawTurn === null ? '' : `When drawn later, the first copy arrived on turn ${U.num(r.avgFirstDrawTurn)} on average.`}</div></div>
        <div><div class="up" style="margin-bottom:6px">Against each opponent legend</div>${vs.length ? `<div class="vsbox"><table class="t mini"><thead><tr><th>Legend</th><th>Games</th><th>In hand</th><th>Not seen</th></tr></thead><tbody>${vsRows}</tbody></table></div>` : '<span class="faint">No data</span>'}</div>
      </div></td></tr>`;
    }).join('');
    return `<div class="stack">${head}
      <div class="row wrap"><span class="muted">${cr.games} games with card data</span><span class="sp"></span>
        <label class="row muted">Show cards with at least
          <select class="sel" data-a="cardmin">${[1, 3, 5, 10, 20].map((n) => `<option value="${n}" ${n === min ? 'selected' : ''}>${n} game${n === 1 ? '' : 's'}</option>`).join('')}</select></label></div>
      <div class="card" style="padding:0"><table class="t"><thead><tr>${th('name', 'Card')}${th('n', 'Games', 'Games with the card in the deck')}${th('seen', 'Seen', 'Share of games where a copy reached your hand')}${th('gih', 'Win % in hand', 'Games in hand')}${th('gns', 'Win % not seen', 'Games not seen')}${th('iwd', 'Boost when drawn', 'Win rate when drawn later minus when not seen')}</tr></thead>
        <tbody>${body || `<tr><td colspan="6" class="center faint" style="padding:24px">No card reaches ${min} games yet. Lower the minimum above.</td></tr>`}</tbody></table></div>
    </div>`;
  }

  /* ------------------------------- matchups ------------------------------- */
  function matchupsTab(ctx) {
    const L = ctx.listNoDeck;
    if (!L.length) return empty('No games match these filters', 'Change the opponent or period above.');
    const m = A().matrix(L);
    const cols = m.opp.slice(0, 12);
    const grid = `<div class="scroll-x"><div class="heat" style="grid-template-columns:170px repeat(${cols.length},minmax(60px,1fr));min-width:${170 + cols.length * 64}px">
      <div></div>${cols.map((o) => `<div class="h" title="${U.esc(o)}">${U.esc(U.shortLegend(o))}</div>`).join('')}
      ${m.mine.map((me) => `<div class="r">${U.art((L.find((g) => g.myLegend === me) || {}).myLegendCode, 'sm')}<span>${U.esc(U.shortLegend(me))}</span></div>${cols.map((o) => {
        const c = m.cell(me, o);
        return `<div class="c" style="${heat(c)}" title="${U.esc(`${U.shortLegend(me)} vs ${U.shortLegend(o)}: ${U.rc(c)} (${c.n} games)`)}">${c.n ? U.pct(c.wr) + `<small>${U.rc(c)}</small>` : '<span class="faint">–</span>'}</div>`;
      }).join('')}`).join('')}</div></div>`;
    // opponent cards
    const oppLegends = m.opp;
    const pick = ctx.ui.oppCardLegend && oppLegends.includes(ctx.ui.oppCardLegend) ? ctx.ui.oppCardLegend : oppLegends[0];
    const oc = A().opponentCards(L, pick);
    const rows = oc.rows.slice(0, 30).map((r) => `<tr><td class="l">${U.esc(r.name)}</td><td>${r.seen}</td><td>${U.pct(r.share)}</td><td>${U.wrCell(r.mine)}<div class="sub">${U.rc(r.mine)}</div></td></tr>`).join('');
    return `<div class="stack">
      <div class="card"><h3><span>Win rate by matchup</span><span class="faint" style="text-transform:none;letter-spacing:0;font-weight:400">your decks (rows) against their legend (columns)</span></h3>${grid}
        <div class="note" style="margin-top:10px">Green = you win more than half, red = fewer. Faded cells have few games.</div></div>
      <div class="card" style="padding:0"><h3 style="padding:14px 16px 0;margin-bottom:6px"><span>Cards your opponents play</span>
          <label class="row" style="text-transform:none;letter-spacing:0;font-weight:400"><span class="muted">Opponent</span><select class="sel" data-a="oppcards">${oppLegends.map((o) => `<option value="${U.esc(o)}" ${o === pick ? 'selected' : ''}>${U.esc(U.shortLegend(o))}</option>`).join('')}</select></label></h3>
        ${oc.games ? `<table class="t"><thead><tr><th>Card</th><th>Seen in games</th><th>Share of games</th><th>Your record when seen</th></tr></thead><tbody>${rows}</tbody></table>
          <div class="note" style="padding:10px 16px 14px">${oc.games} games with play data. Only cards that were played are visible; this is frequency, not a claim that a card caused the result.</div>` : empty('No play data yet', 'Opponent cards are recorded live with the new version of the extension.')}</div>
    </div>`;
  }

  /* --------------------------------- games --------------------------------- */
  function gamesTab(ctx) {
    const log = A().gameLog(ctx.list);
    if (!log.length) return empty('No games match these filters', 'Change the deck, opponent or period above.');
    const page = ctx.ui.page, per = 40, pages = Math.ceil(log.length / per);
    const rows = log.slice((page - 1) * per, page * per).map((g) => `<tr>
      <td class="l muted nowrap">${U.dateTime(g.at)}</td>
      <td class="l"><span class="chip ${g.result === 'win' ? 'win' : 'loss'}">${g.result === 'win' ? 'Win' : 'Loss'}${g.inferred ? ' ~' : ''}</span></td>
      <td class="l">${U.esc(U.shortLegend(g.myLegend))} <span class="faint">vs</span> ${U.esc(U.shortLegend(g.oppLegend))}</td>
      <td class="nowrap">${g.first === null ? '–' : g.first ? 'First' : 'Second'}</td>
      <td>${g.matchFormat === 'bo3' ? 'G' + g.gameNumber : 'BO1'}</td><td>${g.mulligan === null || g.mulligan === undefined ? '–' : g.mulligan}</td>
      <td>${g.turns || '–'}</td><td>${g.minutes ? Math.round(g.minutes) + ' min' : '–'}</td><td>${g.rewinds || '–'}</td>
      <td class="rm"><button class="x sm" data-a="remove-game" data-v="${U.esc(g.id)}" aria-label="Remove this game" title="Remove this game from the statistics">×</button></td></tr>`).join('');
    return `<div class="stack"><div class="card" style="padding:0"><table class="t"><thead><tr><th>When</th><th>Result</th><th>Matchup</th><th>Order</th><th>Game</th><th>Mulligan</th><th>Turns</th><th>Length</th><th>Rewinds</th><th></th></tr></thead><tbody>${rows}</tbody></table></div>
      <div class="row between"><span class="muted">${log.length} games · <span class="chip" style="padding:0 6px">~</span> = unfinished, decided by the standing</span>
        <span class="row"><button class="btn sm" data-a="page" data-v="${page - 1}" ${page <= 1 ? 'disabled style="opacity:.4"' : ''}>‹ Prev</button><span class="muted">${page} / ${pages}</span><button class="btn sm" data-a="page" data-v="${page + 1}" ${page >= pages ? 'disabled style="opacity:.4"' : ''}>Next ›</button></span></div></div>`;
  }

  /* ---------------------------------- data ---------------------------------- */
  function dataTab(ctx) {
    const d = ctx.data;
    const games = Object.values(d.games);
    const withCards = games.filter((g) => g.hand && g.deck).length;
    const kv = (k, v) => `<div class="row between" style="padding:7px 0;border-bottom:1px solid rgba(176,188,206,.08)"><span class="muted">${k}</span><b>${v}</b></div>`;
    return `<div class="grid g2">
      <div class="card"><h3>Stored in this browser</h3>
        ${kv('Games', games.length)}${kv('With play order', games.filter((g) => g.iWentFirst !== null).length)}${kv('With card data', withCards)}${kv('With opponent plays', games.filter((g) => Array.isArray(g.plays)).length)}
        ${kv('Dropped (no play order)', (d.meta && d.meta.discarded) || 0)}${kv('Waiting for a result', C().countWaiting(d.live))}
        <div style="margin-top:14px" class="row wrap"><button class="btn" data-a="export-json">Export JSON</button><button class="btn" data-a="export-csv">Export CSV</button></div>
        <div class="note" style="margin-top:10px">Everything stays in this browser. Nothing is sent anywhere.</div></div>
      <div class="card"><h3>Settings</h3>
        <label class="row" style="margin:8px 0"><input type="checkbox" data-a="practice" ${d.settings.includePractice ? 'checked' : ''}> Include practice / solo games</label>
        <label class="row" style="margin:8px 0"><input type="checkbox" data-a="keep" ${d.settings.keepIncomplete ? 'checked' : ''}> Keep games without play order (normally dropped)</label>
        <div style="margin-top:14px" class="row wrap"><button class="btn" data-a="discard">Remove games without play order now</button><button class="btn" data-a="practice">Remove practice games</button><button class="btn danger" data-a="clear">Delete all data</button></div></div>
      <div class="card" style="grid-column:1/-1"><h3>Definitions</h3><details class="def" open><summary>What the numbers mean</summary><dl>
        <dt>Win rate</dt><dd>Wins divided by finished games, with a 95% interval (Wilson). Dimmed numbers have fewer than ${U.MIN_N} games.</dd>
        <dt>Unfinished game / match</dt><dd>Opponent left and nobody reported a result: decided by the standing. Tied or ahead = win, behind = loss. Marked with ~.</dd>
        <dt>On the play / draw</dt><dd>Win rate when you went first / second. Game 1 order is random; after a loss you choose.</dd>
        <dt>Comeback / closeout</dt><dd>Matches won after losing / winning game 1.</dd>
        <dt>Seen (cards)</dt><dd>A copy was in your hand: kept opening hand or drawn later. Cards sent back by a mulligan are not counted; rewound draws are removed.</dd>
        <dt>Boost when drawn</dt><dd>Win rate when first drawn after the opening hand minus win rate when never seen (the same idea as 17Lands’ IWD).</dd>
        <dt>Opponent cards</dt><dd>Cards the opponent played. Frequency only.</dd></dl></details></div>
    </div>`;
  }

  /** ctx: see main.js. Returns the tab body HTML. */
  function renderDashBody(ctx) {
    switch (ctx.ui.tab) {
      case 'deck': return deckTab(ctx);
      case 'cards': return cardsTab(ctx);
      case 'matchups': return matchupsTab(ctx);
      case 'games': return gamesTab(ctx);
      case 'data': return dataTab(ctx);
      default: return overview(ctx);
    }
  }

  root.RAUI = Object.assign(root.RAUI || {}, { TABS, renderDashBody });
})(typeof globalThis !== 'undefined' ? globalThis : this);
