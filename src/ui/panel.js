/*
 * RiftAtlas Stats+ - the simple view: one deck, at a glance. (Dashboard = dashboard.js)
 */
(function (root) {
  'use strict';
  const U = root.RAUI;
  const A = () => root.RAStats.analytics;

  const MIN_CARD_SIDE = 5; // matches on each side before a card "boost" is shown in the simple view

  function matchupLines(rows, tone) {
    if (!rows.length) return '<div class="faint" style="font-size:12.5px">None yet</div>';
    return rows.map((m) => `<div class="row" style="margin:6px 0">
      ${U.art(m.code, 'sm')}<div class="sp" style="min-width:0"><div style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${U.esc(U.shortLegend(m.legend))}</div></div>
      <span class="faint nowrap">${U.rc(m.matches)}</span>${U.wrCell(m.matches, { noBar: true, unit: 'matches' })}</div>`).join('');
  }

  function cardLines(rows, tone) {
    if (!rows.length) return '<div class="faint" style="font-size:12.5px">Not enough matches yet</div>';
    return rows.map((r) => `<div class="row" style="margin:6px 0">${U.art(r.code, 'sm')}
      <div class="sp" style="min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${U.esc(r.name)}</div>
      <span class="${tone} ${r.iwd.significant ? '' : 'dim'}" title="Match win rate when drawn later minus match win rate when not drawn. ${r.iwd.significant ? 'Statistically significant.' : 'Not statistically significant yet.'}">${U.pp(r.iwd.diff)}${r.iwd.significant ? ' <span class="sig">●</span>' : ''}</span></div>`).join('');
  }

  /** ctx: { deck, deckList, decks, now } */
  function renderPanel(ctx) {
    const A_ = A();
    const options = ctx.decks.map((d) => `<option value="${U.esc(d.legend)}" ${d.legend === ctx.deck ? 'selected' : ''}>${U.esc(U.shortLegend(d.legend))} · ${d.matches.n} ${d.matches.n === 1 ? 'match' : 'matches'}</option>`).join('');
    const head = `<div class="hd"><span class="brand">${'◆'} Stats+</span>
      <select class="sel sp" data-a="deck" aria-label="Deck">${options}</select>
      <button class="btn gold sm" data-a="open-dash">Dashboard ↗</button><button class="x" data-a="close" aria-label="Close">×</button></div>${U.healthBanner(ctx.issues, ctx.env)}`;
    if (!ctx.decks.length || !ctx.deck) {
      return head + `<div class="bd"><div class="empty"><b>No matches with full data yet</b>Play a match: win rates, play order and cards are recorded live.<br>Matches from before the extension was installed are not kept.</div></div>`;
    }
    const L = ctx.deckList;
    const r = A_.deckReport(L, ctx.now);
    const cards = A_.cardReport(L, { now: ctx.now });
    const eligible = cards.rows.filter((c) => c.iwd && c.gd.n >= MIN_CARD_SIDE && c.gns.n >= MIN_CARD_SIDE);
    const best = eligible.filter((c) => c.iwd.diff > 0).sort((a, b) => b.iwd.diff - a.iwd.diff).slice(0, 3);
    const worst = eligible.filter((c) => c.iwd.diff < 0).sort((a, b) => a.iwd.diff - b.iwd.diff).slice(0, 3);
    // "Best" only lists winning records and "Toughest" only losing ones (never a 1-2 as a best matchup).
    // 3+ matches, or 2 matches with the same result both times (2-0 / 0-2).
    const opp = r.matchups.filter((m) => m.matches.n >= 3 || (m.matches.n === 2 && (m.matches.w === 2 || m.matches.l === 2)));
    const bestM = opp.filter((m) => m.matches.wr > 0.5).sort((a, b) => b.matches.wr - a.matches.wr || b.matches.n - a.matches.n).slice(0, 3);
    const worstM = opp.filter((m) => m.matches.wr < 0.5).sort((a, b) => a.matches.wr - b.matches.wr || b.matches.n - a.matches.n).slice(0, 3);
    const d = r.delta;

    return head + `<div class="bd stack">
      <div>
        <div class="row" style="align-items:flex-end;gap:14px">
          <div class="kpi"><div class="v ${U.tone(r.matches)}" style="font-size:40px">${U.pct(r.matches.wr)}</div></div>
          <div style="padding-bottom:5px"><div><b>${U.rc(r.matches)}</b> matches${r.matches.inferred ? ` · ${r.matches.inferred} unfinished` : ''}</div><div class="faint" style="font-size:12px">${!r.matches.ci || r.matches.n < U.MIN_N ? 'small sample' : `95% interval ${U.pct(r.matches.ci[0])}–${U.pct(r.matches.ci[1])}`}</div></div>
        </div>
        <div style="margin-top:10px">${U.dots(r.recent, 20)}</div>
      </div>

      <div><div class="up" style="margin-bottom:8px">Play order <span style="text-transform:none;letter-spacing:0;font-weight:400">(who started game 1)</span></div>
        <div class="grid g2">
          <div class="card kpi" style="padding:10px 12px"><div class="v ${U.tone(r.first)}" style="font-size:24px">${U.pct(r.first.wr)}</div><div class="l up">On the play</div><div class="s">${U.rc(r.first)} · n=${r.first.n}</div></div>
          <div class="card kpi" style="padding:10px 12px"><div class="v ${U.tone(r.second)}" style="font-size:24px">${U.pct(r.second.wr)}</div><div class="l up">On the draw</div><div class="s">${U.rc(r.second)} · n=${r.second.n}</div></div>
        </div>
        ${d === null ? '' : `<div class="faint" style="font-size:12px;margin-top:6px">${d >= 0 ? 'First' : 'Second'} is better by <b class="gold">${U.pp(Math.abs(d))}</b></div>`}
      </div>

      <div class="grid g3">
        <div><div class="up">Last 10</div><div style="font-size:18px;font-weight:700;margin-top:3px">${U.rc(r.form.last10)}</div><div class="faint" style="font-size:12px">${U.pct(r.form.last10.wr)}</div></div>
        <div><div class="up">Closeout</div><div style="font-size:18px;font-weight:700;margin-top:3px">${U.pct(r.bo3.closeout.wr)}</div><div class="faint" style="font-size:12px">after winning G1 · n=${r.bo3.closeout.n}</div></div>
        <div><div class="up">Comeback</div><div style="font-size:18px;font-weight:700;margin-top:3px">${U.pct(r.bo3.comeback.wr)}</div><div class="faint" style="font-size:12px">after losing G1 · n=${r.bo3.comeback.n}</div></div>
      </div>

      <div class="grid g2">
        <div><div class="up" style="margin-bottom:4px">Best matchups</div>${matchupLines(bestM)}</div>
        <div><div class="up" style="margin-bottom:4px">Toughest</div>${matchupLines(worstM)}</div>
      </div>

      <div><div class="up" style="margin-bottom:2px">Card impact</div>
        ${eligible.length ? `${best.length ? `<div class="faint" style="font-size:11.5px;margin-top:6px">Helps when drawn</div>${cardLines(best, 'good')}` : ''}
          ${worst.length ? `<div class="faint" style="font-size:11.5px;margin-top:8px">Hurts when drawn</div>${cardLines(worst, 'bad')}` : ''}
          <div class="faint" style="font-size:11.5px;margin-top:8px">Match win rate when drawn later vs never seen. ● = statistically significant.</div>`
          : `<div class="faint" style="font-size:12.5px">Card stats appear once cards have ${MIN_CARD_SIDE}+ matches on both sides (${cards.matches} match${cards.matches === 1 ? '' : 'es'} with card data so far).</div>`}
      </div>
    </div>`;
  }

  root.RAUI = Object.assign(root.RAUI || {}, { renderPanel });
})(typeof globalThis !== 'undefined' ? globalThis : this);
