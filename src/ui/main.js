/*
 * RiftAtlas Stats - app shell: state, filters, events, launcher, site header entry.
 * Views: simple panel (panel.js) and dashboard (dashboard.js). Closed by default.
 */
(function (root) {
  'use strict';
  const U = root.RAUI;
  const C = root.RAStats;
  const S = root.RAStatsStore;

  const ui = {
    mode: 'closed', // closed | panel | dash
    tab: 'overview', deck: null, panelDeck: null, opp: null, period: 'all',
    cardSort: { k: 'iwd', dir: -1 }, cardMin: 5, openCard: null, oppCardLegend: null, page: 1,
    confirm: null, // pending destructive action: 'discard' | 'clear' | 'practice' | 'remove'
    confirmId: null, // the game a 'remove' confirmation is about
  };
  const state = { data: null, detected: null, sig: '' };

  const host = document.createElement('div');
  host.id = 'riftatlas-stats-host';
  const shadow = host.attachShadow({ mode: 'open' });
  shadow.innerHTML = `<style>${U.CSS}</style><div class="ra" id="app"></div>`;
  const app = shadow.getElementById('app');
  const inGame = () => location.pathname.startsWith('/game');

  /* ------------------------------ context ------------------------------ */

  const memo = U.createMemo();
  // homepage_url (set in the manifest once the project is published) is where capture problems can be reported.
  const ENV = (() => {
    try { const mf = chrome.runtime.getManifest(); return { version: mf.version, repo: mf.homepage_url || '', userAgent: navigator.userAgent }; } catch (_) { return { version: '', repo: '', userAgent: '' }; }
  })();
  const buildCtx = () => ({ ...U.buildContext(state.data, ui, state.detected, memo), env: ENV });

  /* ------------------------------- render ------------------------------- */
  const NAV_ICON = '<svg width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><path d="M2 13V7m4.5 6V3m4.5 10V9m3.5 4V5"/></svg>';

  function filterBar(ctx) {
    const deckNeeded = ui.tab === 'deck' || ui.tab === 'cards';
    const deckOpts = (deckNeeded ? '' : `<option value="*">All decks</option>`) + ctx.decks.map((d) => `<option value="${U.esc(d.legend)}" ${d.legend === ctx.deck ? 'selected' : ''}>${U.esc(U.shortLegend(d.legend))} (${d.games.n})</option>`).join('');
    const oppOpts = `<option value="*">All opponents</option>` + ctx.oppLegends.map((o) => `<option value="${U.esc(o)}" ${o === ui.opp ? 'selected' : ''}>${U.esc(U.shortLegend(o))}</option>`).join('');
    const per = (v, l) => `<button class="${ui.period === v ? 'on' : ''}" data-a="period" data-v="${v}">${l}</button>`;
    const hideDeck = ui.tab === 'matchups' || ui.tab === 'data';
    return `<div class="filters">${hideDeck ? '' : `<label><span class="up">Deck</span><select class="sel" data-a="deck-filter" aria-label="Deck">${deckOpts}</select></label>`}
      ${ui.tab === 'data' ? '' : `<label><span class="up">Opponent</span><select class="sel" data-a="opp" aria-label="Opponent">${oppOpts}</select></label>
      <span class="seg" role="group" aria-label="Period">${per('7', '7 days')}${per('30', '30 days')}${per('all', 'All time')}</span>`}
      <span class="sp"></span><span class="muted">${ctx.list.length} games</span></div>`;
  }

  const CONFIRM = {
    discard: ['Remove games without play order?', 'Every finished game that has no play-order data is removed from this browser. The site’s history can bring them back, but they are dropped again unless "Keep games without play order" is ticked.', 'Remove games'],
    practice: ['Remove practice games?', 'Every solo (practice) game is removed from this browser, including the ones hidden by the "Include practice" setting. They will not be imported again.', 'Remove practice games'],
    remove: ['Remove this game?', 'The game is removed from your statistics in this browser. It will not be imported again. The site keeps its own history.', 'Remove game'],
    clear: ['Delete all stored data?', 'Every game, card record and setting kept by this extension in this browser is deleted. This cannot be undone.', 'Delete everything'],
  };
  function confirmDialog() {
    const c = CONFIRM[ui.confirm];
    if (!c) return '';
    return `<div class="modal-scrim" data-a="confirm-scrim"><div class="modal" role="alertdialog" aria-label="${U.esc(c[0])}"><h3>${U.esc(c[0])}</h3><p class="muted">${U.esc(c[1])}</p><div class="row" style="justify-content:flex-end;gap:8px"><button class="btn" data-a="confirm-no">Cancel</button><button class="btn danger" data-a="confirm-yes">${U.esc(c[2])}</button></div></div></div>`;
  }

  function render() {
    if (inGame()) { if (app.innerHTML) app.innerHTML = ''; return; } // never touch the game board
    const fab = `<button class="fab" data-a="fab" aria-label="Stats"><i>◆</i> Stats</button>`;
    if (ui.mode === 'closed' || !state.data) { app.innerHTML = ui.mode === 'closed' ? fab : ''; return; }
    const ctx = buildCtx();
    const prev = shadow.querySelector('.dash-bd');
    const keep = prev ? { top: prev.scrollTop, tab: prev.dataset.tab } : null;
    if (ui.mode === 'panel') {
      app.innerHTML = fab + `<div class="panel" role="dialog" aria-label="Stats">${U.renderPanel({ ...ctx, deck: ctx.panelDeck })}</div>`;
      return;
    }
    const tabs = U.TABS.map(([k, l]) => `<button class="tab ${ui.tab === k ? 'on' : ''}" role="tab" aria-selected="${ui.tab === k}" data-a="tab" data-v="${k}">${l}</button>`).join('');
    app.innerHTML = `<div class="scrim" data-a="scrim"><div class="dash" role="dialog" aria-label="RiftAtlas Stats">
      <div class="dash-hd"><span class="brand">◆ Stats</span><div class="tabs" role="tablist">${tabs}</div><button class="x" data-a="close" aria-label="Close">×</button></div>
      ${filterBar(ctx)}${U.healthBanner(ctx.issues, ctx.env)}<div class="dash-bd" data-tab="${ui.tab}">${U.renderDashBody(ctx)}</div>${confirmDialog()}</div></div>`;
    const bd = shadow.querySelector('.dash-bd');
    if (keep && keep.tab === ui.tab && bd) bd.scrollTop = keep.top;
  }

  /* -------------------------------- events -------------------------------- */
  function download(name, text, type) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([text], { type }));
    a.download = name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  }

  async function setSetting(k, v) {
    state.data.settings[k] = v;
    await S.saveSettings(state.data.settings);
    render();
  }

  const actions = {
    fab() {
      if (ui.mode === 'panel') { ui.mode = 'closed'; render(); } // closing must re-render, refresh() skips closed views
      else { ui.mode = 'panel'; refresh(true); }
    },
    async 'ack-health'() { await S.ackHealth(); await refresh(); },
    'open-dash'() { ui.mode = 'dash'; render(); },
    close() { ui.mode = 'closed'; render(); },
    scrim(el, e) { if (e.target === el) { ui.mode = 'closed'; render(); } },
    'confirm-scrim'(el, e) { if (e.target === el) { ui.confirm = null; render(); } },
    tab(el) { ui.tab = el.dataset.v; ui.openCard = null; ui.page = 1; render(); },
    'goto-deck'(el) { ui.deck = el.dataset.v; ui.tab = 'deck'; render(); },
    period(el) { ui.period = el.dataset.v; ui.page = 1; render(); },
    sort(el) { const k = el.dataset.v; ui.cardSort = ui.cardSort.k === k ? { k, dir: -ui.cardSort.dir } : { k, dir: k === 'name' ? 1 : -1 }; render(); },
    card(el) { ui.openCard = ui.openCard === el.dataset.v ? null : el.dataset.v; render(); },
    page(el) { ui.page = Math.max(1, parseInt(el.dataset.v, 10) || 1); render(); },
    'export-json'() { download('riftatlas-stats.json', JSON.stringify({ games: state.data.games, live: state.data.live }, null, 2), 'application/json'); },
    'export-csv'() { download('riftatlas-stats.csv', C.toCSV(state.data.games), 'text/csv'); },
    discard() { ui.confirm = 'discard'; render(); },
    clear() { ui.confirm = 'clear'; render(); },
    practice() { ui.confirm = 'practice'; render(); },
    'remove-game'(el) { ui.confirm = 'remove'; ui.confirmId = el.dataset.v; render(); },
    'confirm-no'() { ui.confirm = null; render(); },
    async 'confirm-yes'() {
      const what = ui.confirm;
      ui.confirm = null;
      if (what === 'discard') await S.discardNow();
      else if (what === 'clear') await S.clearAll();
      else if (what === 'practice') await S.removeGames(Object.values(state.data.games).filter((g) => g.practice).map((g) => g.id));
      else if (what === 'remove' && ui.confirmId) await S.removeGames([ui.confirmId]);
      ui.confirmId = null;
      render();
    },
  };
  const changes = {
    deck(el) { ui.panelDeck = el.value; ui.deck = null; render(); }, // simple panel
    'deck-filter'(el) { ui.deck = el.value === '*' ? null : el.value; ui.openCard = null; ui.page = 1; render(); },
    opp(el) { ui.opp = el.value === '*' ? null : el.value; ui.page = 1; render(); },
    cardmin(el) { ui.cardMin = parseInt(el.value, 10) || 1; render(); },
    oppcards(el) { ui.oppCardLegend = el.value; render(); },
    practice(el) { setSetting('includePractice', el.checked); },
    keep(el) { setSetting('keepIncomplete', el.checked); },
  };

  shadow.addEventListener('click', (e) => {
    const el = e.target.closest('[data-a]');
    if (!el) return;
    const f = actions[el.dataset.a];
    if (f) f(el, e);
  });
  shadow.addEventListener('error', (e) => { if (e.target && e.target.tagName === 'IMG') e.target.style.display = 'none'; }, true); // card art that does not exist
  shadow.addEventListener('change', (e) => {
    const el = e.target.closest('[data-a]');
    const f = el && changes[el.dataset.a];
    if (f) f(el, e);
  });
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || ui.mode === 'closed') return;
    if (ui.confirm) ui.confirm = null; else ui.mode = 'closed';
    render();
  });

  /* ------------------------------ site header ------------------------------ */
  // A "Stats" entry next to the site's own "History & Replays" (falls back to the launcher alone).
  function injectNav() {
    if (inGame() || document.getElementById('ra-nav')) return;
    const src = [...document.querySelectorAll('header button, header a, nav button, nav a')].find((b) => /History\s*&\s*Replays/i.test(b.textContent || ''));
    if (!src || !src.parentNode) return;
    const btn = document.createElement('button');
    btn.id = 'ra-nav';
    btn.type = 'button';
    // Same look as the neighbouring button, but not its identity: drop the class the site hooks behaviour on.
    btn.className = src.className.replace(/\bhub-game-history-trigger\b/g, '').replace(/\s+/g, ' ').trim();
    btn.innerHTML = NAV_ICON + ' <span>Stats</span>';
    btn.addEventListener('click', () => { ui.mode = 'dash'; refresh(); });
    src.parentNode.insertBefore(btn, src);
  }

  /* -------------------------------- refresh -------------------------------- */
  async function refresh(detect) {
    if (inGame()) { if (app.innerHTML) app.innerHTML = ''; return; }
    if (ui.mode === 'closed') { if (!app.innerHTML) render(); return; }
    state.data = await S.read();
    const d = state.data;
    const det = detect && ui.mode === 'panel' ? U.activeDeckLegend(localStorage, d.decks) : null; // read when the panel is opened
    if (det) { state.detected = det; ui.panelDeck = null; } // opening the panel follows the deck selected in the lobby
    render();
  }

  /* Event driven only, no timers. The site is a single-page app: entering/leaving /game does not reload us. */
  let lastPath = location.pathname;
  let navObserver = null;
  function watchHeader() { // arm a one-shot observer that disconnects as soon as the header entry exists
    injectNav();
    if (document.getElementById('ra-nav') || inGame() || navObserver || !root.MutationObserver) return;
    navObserver = new MutationObserver(() => {
      injectNav();
      if (document.getElementById('ra-nav') || inGame()) { navObserver.disconnect(); navObserver = null; }
    });
    navObserver.observe(document.body || document.documentElement, { childList: true, subtree: true });
  }
  function onRoute() {
    if (location.pathname === lastPath) return;
    lastPath = location.pathname;
    if (inGame()) {
      ui.mode = 'closed'; app.innerHTML = '';
      if (navObserver) { navObserver.disconnect(); navObserver = null; }
    } else { render(); watchHeader(); }
  }

  function mount() {
    if (document.getElementById(host.id)) return;
    document.documentElement.appendChild(host);
    render();
    S.onChange(() => { if (ui.mode !== 'closed' && !document.hidden) refresh(); });
    if (root.navigation && root.navigation.addEventListener) root.navigation.addEventListener('currententrychange', onRoute);
    else { window.addEventListener('ra:route', onRoute); window.addEventListener('popstate', onRoute); }
    watchHeader();
  }

  root.RAUIApp = { ui, state, render, refresh, buildCtx };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mount); else mount();
})(typeof globalThis !== 'undefined' ? globalThis : this);
