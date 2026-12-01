/*
 * RiftAtlas Stats+ - the advanced view: Overview, Cards, Matchups, History, Data.
 * Pure rendering: takes a context object (see main.js) and returns HTML. Every number is about matches.
 */
(function (root) {
  'use strict';
  const U = root.RAUI;
  const A = () => root.RAStats.analytics;
  const C = () => root.RAStats;

  const TABS = [['overview', 'Overview'], ['cards', 'Cards'], ['matchups', 'Matchups'], ['history', 'History'], ['data', 'Data']];

  const empty = (title, body) => `<div class="empty"><b>${title}</b>${body}</div>`;
  const heat = (r) => {
    if (!r || !r.n) return 'background:transparent;border-color:rgba(176,188,206,.1)';
    const d = Math.max(-0.5, Math.min(0.5, r.wr - 0.5)) * 2; // -1..1
    const conf = Math.min(1, 0.35 + r.n / 8);
    const a = (0.1 + Math.abs(d) * 0.5) * conf;
    return d >= 0 ? `background:rgba(143,220,174,${a.toFixed(2)})` : `background:rgba(227,164,163,${a.toFixed(2)})`;
  };
  const faintHd = (s) => `<span class="faint" style="text-transform:none;letter-spacing:0;font-weight:400">${s}</span>`;
  const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
  const matchesOf = (n) => plural(n, 'match', 'matches');
  const MU = { unit: 'matches' };
  const GU = { unit: 'games' }; // cards are measured per game
  const gamesOf = (n) => plural(n, 'game', 'games');

  /* ------------------------------ overview ------------------------------ */
  // The overview is the selected deck (against the selected opponent, if any); "All decks" is the cross-deck view.

  function kpis(r) {
    const m = r.matches;
    return [
      U.kpi('Match win rate', U.pct(m.wr), U.tone(m), `${U.rc(m)} · ${matchesOf(m.n)}${m.inferred ? ` · ${m.inferred} unfinished` : ''}`),
      U.kpi('Last 10 matches', U.pct(r.form.last10.wr), U.tone(r.form.last10), `${U.rc(r.form.last10)}`),
      U.kpi('On the play', U.pct(r.first.wr), U.tone(r.first), `${U.rc(r.first)} · started game 1 first`),
      U.kpi('On the draw', U.pct(r.second.wr), U.tone(r.second), `${U.rc(r.second)} · started game 1 second`),
      U.kpi('Play − draw', r.delta === null ? '–' : U.pp(r.delta), r.delta === null ? '' : (r.delta >= 0 ? 'good' : 'bad'), 'match win rate on the play minus on the draw'),
      U.kpi('Current streak', r.form.streak.type ? `${r.form.streak.n}${r.form.streak.type === 'win' ? 'W' : 'L'}` : '–', r.form.streak.type === 'win' ? 'good' : r.form.streak.type === 'loss' ? 'bad' : '', 'matches in a row'),
    ].join('');
  }

  function overview(ctx) {
    const L = ctx.list;
    if (!L.length) return empty('No matches match these filters', 'Change the deck, opponent or period above.');
    const r = A().deckReport(L, ctx.now);
    if (!r.matches.n) return empty('No finished match yet', 'A match counts once its result is known. Matches in progress appear when they end.');
    return ctx.deck ? deckView(ctx, r) : allDecksView(ctx, r);
  }

  function allDecksView(ctx, r) {
    const rows = A().deckTable(ctx.list, ctx.now).filter((d) => d.matches.n).map((d) => `<tr class="click" data-a="goto-deck" data-v="${U.esc(d.legend)}">
      <td class="l">${U.legendChip(U.shortLegend(d.legend), d.code, U.esc(d.legend.split(',')[1] ? d.legend.split(',').slice(1).join(',').trim() : ''))}</td>
      <td>${d.matches.n}<div class="sub">${U.rc(d.matches)}</div></td><td>${U.wrCell(d.matches, MU)}</td>
      <td>${U.wrCell(d.first, { noBar: true, ...MU })}<div class="sub">${U.rc(d.first)}</div></td><td>${U.wrCell(d.second, { noBar: true, ...MU })}<div class="sub">${U.rc(d.second)}</div></td>
      <td class="muted">${U.ago(d.lastPlayed, ctx.now)}</td></tr>`).join('');
    return `<div class="stack">
      <div class="grid g6">${kpis(r)}</div>
      <div class="card"><h3><span>Match win rate trend</span>${faintHd('solid: last 20 matches · dashed: running total')}</h3>
        ${U.trendChart(r.trend)}<div style="margin-top:10px">${U.dots(r.recent, 40)}</div></div>
      <div class="card" style="padding:0"><h3 style="padding:14px 16px 0;margin-bottom:6px">Decks ${faintHd('click a deck for details')}</h3>
        <table class="t"><thead><tr><th>Deck</th><th>Matches</th><th>Match win rate</th><th>On the play</th><th>On the draw</th><th>Last played</th></tr></thead><tbody>${rows}</tbody></table></div>
    </div>`;
  }

  /** How the selected deck's cards do against the selected opponent, and what that opponent plays. */
  function versusCards(ctx) {
    const cr = A().cardReport(ctx.list);
    const imp = A().cardImpact(cr);
    const oppShort = U.esc(U.shortLegend(ctx.opp));
    const line = (c, tone) => {
      const thin = Math.min(c.gih.n, c.gns.n) < 5;
      return `<div class="row" style="margin:6px 0" title="${U.esc(`${c.name}: ${U.pct(c.gih.wr)} of games won with a copy in hand (${gamesOf(c.gih.n)}), ${U.pct(c.gns.wr)} without (${gamesOf(c.gns.n)})`)}">${U.art(c.code, 'sm')}
        <div class="sp" style="min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${U.esc(c.name)}</div>
        <span class="faint nowrap">${c.gih.n} / ${c.gns.n}</span><span class="${tone} ${thin ? 'dim' : ''}"><b>${U.pp(c.diff)}</b></span></div>`;
    };
    const none = '<div class="faint" style="font-size:12.5px">None yet</div>';
    let impact;
    if (!cr.games) impact = empty('No card data against this opponent yet', 'Cards are recorded live while you play.');
    else if (!imp.eligible) impact = '<div class="faint" style="font-size:12.5px;padding:6px 0">No card has two games with it in hand and two without yet.</div>';
    else impact = `<div class="grid g2">
        <div><div class="up" style="margin-bottom:4px">Helps</div>${imp.best.length ? imp.best.map((c) => line(c, 'good')).join('') : none}</div>
        <div><div class="up" style="margin-bottom:4px">Hurts</div>${imp.worst.length ? imp.worst.map((c) => line(c, 'bad')).join('') : none}</div></div>`;
    const oc = A().opponentCards(ctx.list, ctx.opp);
    const rows = oc.rows.slice(0, 8).map((r) => `<tr><td class="l">${U.esc(r.name)}</td><td>${r.seen}</td><td>${U.pct(r.share)}</td><td>${U.wrCell(r.mine, { noBar: true, ...GU })}<span class="sub"> ${U.rc(r.mine)}</span></td></tr>`).join('');
    return `<div class="grid g2">
      <div class="card"><h3><span>Your cards against ${oppShort}</span><button class="btn sm" data-a="tab" data-v="cards">All cards ›</button></h3>${impact}
        <div class="note" style="margin-top:8px">Cards are measured per game: win rate with a copy in hand minus without, over ${gamesOf(cr.games)} with card data. The two numbers on each row are the games on each side; faded rows have fewer than 5. A hint, not proof.</div></div>
      <div class="card" style="padding:0"><h3 style="padding:14px 16px 0;margin-bottom:6px"><span>Cards ${oppShort} plays</span><button class="btn sm" data-a="tab" data-v="matchups">More ›</button></h3>
        ${oc.games ? `<table class="t"><thead><tr><th>Card</th><th>Games</th><th>Share</th><th>Your record</th></tr></thead><tbody>${rows}</tbody></table>
          <div class="note" style="padding:8px 16px 12px">${gamesOf(oc.games)} with play data. Only played cards are visible.</div>` : empty('No play data yet', 'Opponent cards are recorded live.')}</div>
    </div>`;
  }

  function deckView(ctx, r) {
    const L = ctx.list;
    const newest = r.recent[r.recent.length - 1];
    const oppCode = ctx.opp ? (r.recent.find((m) => m.oppLegendCode) || {}).oppLegendCode : null;
    const title = U.esc(ctx.deck) + (ctx.opp ? ` <span class="faint">vs</span> ${U.esc(ctx.opp)}` : '');
    const mm = r.matchups.map((m) => `<tr${m.legend === 'Unknown' ? '' : ` class="click" data-a="goto-opp" data-v="${U.esc(m.legend)}"`}>
      <td class="l">${U.legendChip(U.shortLegend(m.legend), m.code)}</td><td>${m.matches.n}<div class="sub">${U.rc(m.matches)}</div></td><td>${U.wrCell(m.matches, MU)}</td>
      <td>${m.first.n ? U.wrCell(m.first, { noBar: true, ...MU }) + `<div class="sub">${U.rc(m.first)}</div>` : '<span class="faint">–</span>'}</td>
      <td>${m.second.n ? U.wrCell(m.second, { noBar: true, ...MU }) + `<div class="sub">${U.rc(m.second)}</div>` : '<span class="faint">–</span>'}</td></tr>`).join('');
    const mull = r.mulligans.some((m) => m.n) ? r.mulligans.map((m) => `<div class="row" style="margin:7px 0"><div style="width:96px" class="muted">${m.cards === 0 ? 'Kept all' : `Redrew ${m.cards}`}</div><div class="sp">${U.wrCell(m, MU)}</div><div class="faint" style="width:60px;text-align:right">n=${m.n}</div></div>`).join('')
      : '<div class="faint">Recorded from new matches.</div>';
    const scoreTotal = r.bo3.scores.reduce((s, x) => s + x.n, 0);
    const scores = scoreTotal ? r.bo3.scores.map((s) => `<div class="row" style="margin:7px 0"><div style="width:46px" class="muted">${s.score}</div><div class="sp"><span class="bar"><i class="fill-${s.score.startsWith('2') ? 'good' : 'bad'}" style="width:${(100 * s.n / scoreTotal).toFixed(1)}%"></i><u></u></span></div><div class="faint nowrap" style="width:84px;text-align:right">${plural(s.n, 'match', 'matches')}</div></div>`).join('')
      : '<div class="faint">Recorded from new matches.</div>';
    return `<div class="stack">
      <div class="card row" style="gap:16px">${U.art(newest.myLegendCode, 'lg')}${ctx.opp ? U.art(oppCode, 'lg') : ''}
        <div class="sp"><h2 style="font-size:22px">${title}</h2><div class="muted" style="margin:3px 0 8px">${matchesOf(r.matches.n)} · last played ${U.ago(newest.startedAt, ctx.now)}</div>${U.dots(r.recent, 30)}</div></div>
      <div class="grid g6">${kpis(r)}</div>
      ${ctx.opp ? versusCards(ctx) : ''}
      <div class="grid g13">
        <div class="card"><h3><span>Match win rate trend</span>${faintHd('last 20 matches')}</h3>${U.trendChart(r.trend, { h: 210 })}</div>
        <div class="card"><h3>Best of three</h3>
          <div class="up" style="margin-bottom:2px">Match scores</div>${scores}
          <div class="row" style="margin:12px 0 7px"><div style="width:96px" class="muted">Comeback</div><div class="sp">${U.wrCell({ ...r.bo3.comeback, l: r.bo3.comeback.n - r.bo3.comeback.w, ci: null }, MU)}</div><div class="faint" style="width:70px;text-align:right">n=${r.bo3.comeback.n}</div></div>
          <div class="row" style="margin:7px 0"><div style="width:96px" class="muted">Closeout</div><div class="sp">${U.wrCell({ ...r.bo3.closeout, l: r.bo3.closeout.n - r.bo3.closeout.w, ci: null }, MU)}</div><div class="faint" style="width:70px;text-align:right">n=${r.bo3.closeout.n}</div></div>
          <div class="note" style="margin-top:8px">Comeback = match won after losing game 1. Closeout = match won after winning game 1.<br>After a loss you pick the turn order: you chose to go first <b class="gold">${U.pct(r.bo3.choice.pct)}</b> of the time (n=${r.bo3.choice.n}).</div></div>
      </div>
      ${ctx.opp ? '' : `<div class="card" style="padding:0"><h3 style="padding:14px 16px 0;margin-bottom:6px">Against each opponent legend ${faintHd('click one for your cards against it')}</h3>
        <table class="t"><thead><tr><th>Opponent</th><th>Matches</th><th>Match win rate</th><th>On the play</th><th>On the draw</th></tr></thead><tbody>${mm}</tbody></table></div>`}
      <div class="grid g3">
        <div class="card"><h3>Mulligans</h3>${mull}<div class="note" style="margin-top:6px">Match win rate by cards redrawn in game 1.</div></div>
        <div class="card"><h3>Match length</h3>
          <div class="kv row between" style="margin:6px 0"><span class="muted">Minutes (win / loss)</span><b>${U.num(r.length.minWin)} / ${U.num(r.length.minLoss)}</b></div>
          <div class="kv row between" style="margin:6px 0"><span class="muted">Turns (win / loss)</span><b>${U.num(r.length.turnsWin)} / ${U.num(r.length.turnsLoss)}</b></div></div>
        <div class="card"><h3>Notes</h3>
          <div class="kv row between" style="margin:6px 0"><span class="muted">Rewinds per match</span><b>${U.num(r.rewindsPerMatch, 2)}</b></div>
          <div class="kv row between" style="margin:6px 0"><span class="muted">Unfinished matches</span><b>${r.inferred}</b></div>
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
    if (!ctx.deck) return empty('Choose a deck', 'Card statistics are per deck. Pick one under "Your deck" above.');
    const cr = A().cardReport(ctx.list);
    const head = `<details class="def card"><summary>How to read these numbers</summary><dl>
      <dt>Per game</dt><dd>Cards are the one place where the game, not the match, is the unit: a card is held in a particular game, and the deck can change between games, so its effect is measured on the result of that game.</dd>
      <dt>Seen</dt><dd>Share of games with the card in your deck where a copy was in your hand (kept opening hand or drawn).</dd>
      <dt>Win % in hand</dt><dd>Win rate of games where you held at least one copy.</dd>
      <dt>Win % not seen</dt><dd>Win rate of games where the card was in your deck but never in your hand.</dd>
      <dt>Boost when drawn</dt><dd>Win rate when the first copy came after the opening hand, minus the not-seen win rate. ● = statistically significant (p &lt; 0.05).</dd>
      <dt>What is not assumed</dt><dd>Nothing about what the card did: whether it was played, resolved or countered is not used. Draws undone by a rewind are removed, cards sent back by a mulligan are not counted.</dd></dl></details>`;
    if (!cr.games) {
      return `<div class="stack">${head}${empty('No card data for this selection yet', 'Cards are recorded live while you play. Play a game and come back.')}</div>`;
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
        <td>${r.n}</td><td>${U.pct(r.seenPct)}</td><td>${U.wrCell(r.gih, GU)}<div class="sub">${U.rc(r.gih)}</div></td><td>${U.wrCell(r.gns, GU)}<div class="sub">${U.rc(r.gns)}</div></td><td>${boost(r)}</td></tr>`;
      if (!open) return main;
      const vs = A().cardVsLegend(ctx.list, r.name);
      const copies = r.byCopies.map((b) => `<div class="row" style="margin:6px 0"><div style="width:88px" class="muted">${b.copies === 0 ? 'Not seen' : b.copies === 3 ? '3+ copies' : b.copies + (b.copies === 1 ? ' copy' : ' copies')}</div><div class="sp">${U.wrCell(b, GU)}</div><div class="faint" style="width:50px;text-align:right">n=${b.n}</div></div>`).join('');
      const vsRows = vs.map((v) => `<tr><td class="l">${U.esc(U.shortLegend(v.legend))}</td><td>${v.n}</td><td>${U.wrCell(v.gih, { noBar: true, ...GU })}<span class="sub"> ${U.rc(v.gih)}</span></td><td>${U.wrCell(v.gns, { noBar: true, ...GU })}<span class="sub"> ${U.rc(v.gns)}</span></td></tr>`).join('');
      return main + `<tr class="open"><td colspan="6" style="padding:12px 16px 18px;text-align:left"><div class="grid" style="grid-template-columns:1fr 1fr 1.25fr">
        <div><div class="up" style="margin-bottom:6px">By copies seen</div>${copies}</div>
        <div><div class="up" style="margin-bottom:6px">Opening hand vs drawn later</div>
          <div class="row" style="margin:6px 0"><div style="width:96px" class="muted">In opening hand</div><div class="sp">${U.wrCell(r.oh, GU)}</div><div class="faint" style="width:50px;text-align:right">n=${r.oh.n}</div></div>
          <div class="row" style="margin:6px 0"><div style="width:96px" class="muted">Drawn later</div><div class="sp">${U.wrCell(r.gd, GU)}</div><div class="faint" style="width:50px;text-align:right">n=${r.gd.n}</div></div>
          <div class="note" style="margin-top:8px">${r.avgFirstDrawTurn === null ? '' : `When drawn later, the first copy arrived on turn ${U.num(r.avgFirstDrawTurn)} on average.`}</div></div>
        <div><div class="up" style="margin-bottom:6px">Against each opponent legend</div>${vs.length ? `<div class="vsbox"><table class="t mini"><thead><tr><th>Legend</th><th>Games</th><th>In hand</th><th>Not seen</th></tr></thead><tbody>${vsRows}</tbody></table></div>` : '<span class="faint">No data</span>'}</div>
      </div></td></tr>`;
    }).join('');
    return `<div class="stack">${head}
      <div class="row wrap"><span class="muted">${gamesOf(cr.games)} with card data${ctx.opp ? ` against ${U.esc(U.shortLegend(ctx.opp))}` : ''}</span><span class="sp"></span>
        <label class="row muted">Show cards with at least
          <select class="sel" data-a="cardmin">${[1, 3, 5, 10, 20].map((n) => `<option value="${n}" ${n === min ? 'selected' : ''}>${gamesOf(n)}</option>`).join('')}</select></label></div>
      <div class="card" style="padding:0"><table class="t"><thead><tr>${th('name', 'Card')}${th('n', 'Games', 'Games with the card in the deck')}${th('seen', 'Seen', 'Share of games where a copy reached your hand')}${th('gih', 'Win % in hand', 'Games with a copy in hand')}${th('gns', 'Win % not seen', 'Games where it never reached your hand')}${th('iwd', 'Boost when drawn', 'Win rate when drawn later minus when not seen')}</tr></thead>
        <tbody>${body || `<tr><td colspan="6" class="center faint" style="padding:24px">No card reaches ${gamesOf(min)} yet. Lower the minimum above.</td></tr>`}</tbody></table></div>
    </div>`;
  }

  /* ------------------------------- matchups ------------------------------- */
  function matchupsTab(ctx) {
    const L = ctx.base;
    if (!L.length) return empty('No matches in this period', 'Change the period above.');
    const m = A().matrix(L, ctx.now);
    const cols = m.opp.slice(0, 12);
    const grid = `<div class="scroll-x"><div class="heat" style="grid-template-columns:170px repeat(${cols.length},minmax(60px,1fr));min-width:${170 + cols.length * 64}px">
      <div></div>${cols.map((o) => `<div class="h" title="${U.esc(o)}"${o === ctx.opp ? ' style="color:var(--text)"' : ''}>${U.esc(U.shortLegend(o))}</div>`).join('')}
      ${m.mine.map((me) => `<div class="r"${me === ctx.deck ? ' style="color:var(--text)"' : ''}>${U.art((L.find((g) => g.myLegend === me) || {}).myLegendCode, 'sm')}<span>${U.esc(U.shortLegend(me))}</span></div>${cols.map((o) => {
        const c = m.cell(me, o);
        const sel = me === ctx.deck && o === ctx.opp ? ';outline:1px solid var(--cyan2);outline-offset:-1px' : '';
        const go = c.n ? ` data-a="goto-matchup" data-v="${U.esc(me)}" data-o="${U.esc(o)}"` : '';
        return `<div class="c"${go} style="${heat(c)}${sel}${c.n ? ';cursor:pointer' : ''}" title="${U.esc(`${U.shortLegend(me)} vs ${U.shortLegend(o)}: ${U.rc(c)} (${matchesOf(c.n)})`)}">${c.n ? U.pct(c.wr) + `<small>${U.rc(c)}</small>` : '<span class="faint">–</span>'}</div>`;
      }).join('')}`).join('')}</div></div>`;
    // cards the opponents play, for the selected deck and opponent
    const oc = A().opponentCards(ctx.list, ctx.opp);
    const scope = `${ctx.deck ? U.esc(U.shortLegend(ctx.deck)) : 'all your decks'} against ${ctx.opp ? U.esc(U.shortLegend(ctx.opp)) : 'all opponents'}`;
    const rows = oc.rows.slice(0, 30).map((r) => `<tr><td class="l">${U.esc(r.name)}</td><td>${r.seen}</td><td>${U.pct(r.share)}</td><td>${U.wrCell(r.mine, GU)}<div class="sub">${U.rc(r.mine)}</div></td></tr>`).join('');
    return `<div class="stack">
      <div class="card"><h3><span>Win rate by matchup</span>${faintHd('your decks (rows) against their legend (columns) · click a cell to open it')}</h3>${grid}
        <div class="note" style="margin-top:10px">Green = you win more than half of the matches, red = fewer. Faded cells have few matches.</div></div>
      <div class="card" style="padding:0"><h3 style="padding:14px 16px 0;margin-bottom:6px"><span>Cards your opponents play</span>${faintHd(scope)}</h3>
        ${oc.games ? `<table class="t"><thead><tr><th>Card</th><th>Seen in games</th><th>Share of games</th><th>Your record when seen</th></tr></thead><tbody>${rows}</tbody></table>
          <div class="note" style="padding:10px 16px 14px">${gamesOf(oc.games)} with play data. Only cards that were played are visible; this is frequency, not a claim that a card caused the result.</div>` : empty('No play data yet', 'Opponent cards are recorded live while you play.')}</div>
    </div>`;
  }

  /* --------------------------------- history --------------------------------- */
  function historyTab(ctx) {
    const log = A().matchLog(ctx.list, ctx.now);
    if (!log.length) return empty('No matches match these filters', 'Change the deck, opponent or period above.');
    const page = ctx.ui.page, per = 40, pages = Math.ceil(log.length / per);
    const rows = log.slice((page - 1) * per, page * per).map((m) => `<tr>
      <td class="l muted nowrap">${U.dateTime(m.at)}</td>
      <td class="l"><span class="chip ${m.result === 'win' ? 'win' : 'loss'}">${m.result === 'win' ? 'Win' : 'Loss'}${m.inferred ? ' ~' : ''}</span></td>
      <td class="l">${U.esc(U.shortLegend(m.myLegend))} <span class="faint">vs</span> ${U.esc(U.shortLegend(m.oppLegend))}</td>
      <td>${m.score || '–'}</td>
      <td class="nowrap">${m.first === null ? '–' : m.first ? 'First' : 'Second'}</td><td>${m.mulligan === null ? '–' : m.mulligan}</td>
      <td>${m.turns || '–'}</td><td>${m.minutes ? Math.round(m.minutes) + ' min' : '–'}</td><td>${m.rewinds === null ? '–' : m.rewinds || '–'}</td>
      <td class="rm"><button class="x sm" data-a="remove-match" data-v="${U.esc(JSON.stringify(m.ids))}" aria-label="Remove this match" title="Remove this match from the statistics">×</button></td></tr>`).join('');
    return `<div class="stack"><div class="card" style="padding:0"><table class="t"><thead><tr><th>When</th><th>Result</th><th>Matchup</th><th title="Games won">Score</th><th title="Who started game 1">Game 1</th><th title="Cards redrawn in game 1">Mulligan</th><th>Turns</th><th>Length</th><th>Rewinds</th><th></th></tr></thead><tbody>${rows}</tbody></table></div>
      <div class="row between"><span class="muted">${matchesOf(log.length)} · <span class="chip" style="padding:0 6px">~</span> = unfinished, decided by the standing</span>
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
        ${kv('Games recorded', games.length)}${kv('With play order', games.filter((g) => g.iWentFirst !== null).length)}${kv('With card data', withCards)}${kv('With opponent plays', games.filter((g) => Array.isArray(g.plays)).length)}
        ${kv('Dropped (no play order)', (d.meta && d.meta.discarded) || 0)}${kv('Waiting for a result', C().countWaiting(d.live))}
        <div style="margin-top:14px" class="row wrap"><button class="btn" data-a="export-json">Export JSON</button><button class="btn" data-a="export-csv">Export CSV</button></div>
        <div class="note" style="margin-top:10px">Everything stays in this browser. Nothing is sent anywhere.</div></div>
      <div class="card"><h3>Settings</h3>
        <label class="row" style="margin:8px 0"><input type="checkbox" data-a="keep" ${d.settings.keepIncomplete ? 'checked' : ''}> Keep games without play order (normally dropped)</label>
        <div style="margin-top:14px" class="row wrap"><button class="btn" data-a="discard">Remove games without play order now</button><button class="btn danger" data-a="clear">Delete all data</button></div></div>
      <div class="card" style="grid-column:1/-1"><h3>Definitions</h3><details class="def" open><summary>What the numbers mean</summary><dl>
        <dt>Match</dt><dd>A best-of-three counts once, whatever its number of games, and so does a best-of-one. Every rate in the extension is a rate of matches (card statistics excepted, below), with a 95% interval (Wilson); dimmed numbers have fewer than ${U.MIN_N} matches.</dd>
        <dt>Unfinished match</dt><dd>Opponent left and nobody reported a result: decided by the standing. Tied or ahead = win, behind = loss. Marked with ~.</dd>
        <dt>On the play / on the draw</dt><dd>Match win rate when you started game 1 first / second. Game 1 order is random; after a loss you choose the next one, so later games are not part of this.</dd>
        <dt>Comeback / closeout</dt><dd>Matches won after losing / winning game 1.</dd>
        <dt>Cards</dt><dd>The one exception: card statistics are per game, because a card is held in a particular game and decks can change between games.</dd>
        <dt>Seen (cards)</dt><dd>A copy was in your hand: kept opening hand or drawn later. Cards sent back by a mulligan are not counted; rewound draws are removed.</dd>
        <dt>Boost when drawn</dt><dd>Win rate when first drawn after the opening hand minus win rate when never seen (the same idea as 17Lands’ IWD).</dd>
        <dt>Opponent cards</dt><dd>Cards the opponent played in a game. Frequency only.</dd></dl></details></div>
    </div>`;
  }

  /** The selection bar above every tab: your deck, the opponent, the period. Counts are matches. */
  function renderFilters(ctx) {
    const ui = ctx.ui;
    if (ui.tab === 'data') return '';
    const deckOpts = `<option value="${'*'}" ${ctx.deck === null ? 'selected' : ''}>All decks</option>` +
      ctx.decks.map((d) => `<option value="${U.esc(d.legend)}" ${d.legend === ctx.deck ? 'selected' : ''}>${U.esc(U.shortLegend(d.legend))} · ${matchesOf(d.matches.n)}</option>`).join('');
    const oppOpts = `<option value="*" ${ctx.opp === null ? 'selected' : ''}>All opponents · ${matchesOf(ctx.deckMatches)}</option>` +
      ctx.opponents.map((o) => `<option value="${U.esc(o.legend)}" ${o.legend === ctx.opp ? 'selected' : ''}>${U.esc(U.shortLegend(o.legend))} · ${matchesOf(o.matches)}</option>`).join('');
    const per = (v, l) => `<button class="${ui.period === v ? 'on' : ''}" data-a="period" data-v="${v}">${l}</button>`;
    return `<div class="filters">
      <label><span class="up">Your deck</span><select class="sel" data-a="deck-filter" aria-label="Your deck">${deckOpts}</select></label>
      <label><span class="up">vs</span><select class="sel" data-a="opp" aria-label="Opponent">${oppOpts}</select></label>
      <span class="seg" role="group" aria-label="Period">${per('7', '7 days')}${per('30', '30 days')}${per('all', 'All time')}</span>
      <span class="sp"></span><span class="muted">${matchesOf(ctx.count.matches)}</span></div>`;
  }

  /** ctx: see main.js. Returns the tab body HTML. */
  function renderDashBody(ctx) {
    switch (ctx.ui.tab) {
      case 'cards': return cardsTab(ctx);
      case 'matchups': return matchupsTab(ctx);
      case 'history': return historyTab(ctx);
      case 'data': return dataTab(ctx);
      default: return overview(ctx);
    }
  }

  root.RAUI = Object.assign(root.RAUI || {}, { TABS, renderDashBody, renderFilters });
})(typeof globalThis !== 'undefined' ? globalThis : this);
