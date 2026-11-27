/*
 * RiftAtlas Stats - view context (pure; no DOM). Turns stored data + UI state into the lists every view renders.
 * Kept apart from main.js so it can be tested in node.
 */
(function (root) {
  'use strict';
  const DAY = 86400000;
  const ACTIVE_DECK_KEY = 'riftbound_simulator_active_constructed_deck';

  /**
   * The lobby keeps the selected deck's id in localStorage; the site's own deck list (captured by the hook) maps
   * that id to its legend. `storage` is anything with getItem (window.localStorage).
   */
  function activeDeckLegend(storage, decks) {
    try {
      const v = JSON.parse(storage.getItem(ACTIVE_DECK_KEY) || 'null');
      const d = v && v.kind === 'saved' && decks && decks[v.savedDeckId];
      return (d && d.legend) || null;
    } catch (_) { return null; }
  }

  /** Per-view memory: filtering the whole history is only redone when the data or a filter changes. */
  const createMemo = () => ({ data: null, key: '', base: null, decks: null, lists: new Map() });

  /**
   * data: { games, settings, meta, decks }, ui: view state, detected: legend selected in the lobby (or null).
   * Stable list identities between calls also let the analytics reuse their reports (see stats.js).
   */
  function buildContext(data, ui, detected, memo, now = Date.now()) {
    const C = root.RAStats;
    const A = C.analytics;
    const s = data.settings || {};
    const since = ui.period === 'all' ? 0 : now - (ui.period === '7' ? 7 : 30) * DAY;
    const key = [ui.period, !!s.includePractice, !!s.keepIncomplete].join('|');
    if (memo.data !== data || memo.key !== key) {
      Object.assign(memo, {
        data, key, lists: new Map(),
        base: C.filterGames(data.games, { includePractice: !!s.includePractice, richOnly: !s.keepIncomplete, since }),
      });
      memo.decks = A.deckTable(memo.base);
    }
    const { base, decks } = memo;
    const cached = (k, make) => { if (!memo.lists.has(k)) memo.lists.set(k, make()); return memo.lists.get(k); };
    const names = decks.map((x) => x.legend);
    const pick = (v) => (v && names.includes(v) ? v : null);
    const auto = pick(detected) || names[0] || null;

    const listNoDeck = ui.opp ? cached('o|' + ui.opp, () => base.filter((g) => g.oppLegend === ui.opp)) : base;
    const deckNeeded = ui.tab === 'deck' || ui.tab === 'cards';
    const deck = deckNeeded ? (pick(ui.deck) || auto) : pick(ui.deck);
    const list = deck ? cached('d|' + deck + '|' + (ui.opp || ''), () => listNoDeck.filter((g) => g.myLegend === deck)) : listNoDeck;
    const panelDeck = pick(ui.panelDeck) || auto;
    const deckList = panelDeck ? cached('p|' + panelDeck, () => base.filter((g) => g.myLegend === panelDeck)) : [];
    return {
      now, data, ui, base, decks, deck, deckFilter: pick(ui.deck), list, listNoDeck, panelDeck, deckList,
      oppLegends: [...new Set(base.map((g) => g.oppLegend).filter(Boolean))].sort(),
      issues: (data.meta && data.meta.issues) || [],
    };
  }

  const api = { activeDeckLegend, createMemo, buildContext, ACTIVE_DECK_KEY };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.RAUI = Object.assign(root.RAUI || {}, api);
})(typeof globalThis !== 'undefined' ? globalThis : this);
