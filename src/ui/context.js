/*
 * RiftAtlas Stats+ - view context (pure; no DOM). Turns stored data + UI state into the lists every view renders.
 * Kept apart from main.js so it can be tested in node.
 */
(function (root) {
  'use strict';
  const DAY = 86400000;
  const ALL_DECKS = '*'; // the explicit "All decks" choice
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
    const key = [ui.period, !!s.keepIncomplete].join('|');
    if (memo.data !== data || memo.key !== key) {
      Object.assign(memo, {
        data, key, lists: new Map(),
        base: C.filterGames(data.games, { richOnly: !s.keepIncomplete, since }),
      });
      memo.decks = A.deckTable(memo.base);
    }
    const { base, decks } = memo;
    const cached = (k, make) => { if (!memo.lists.has(k)) memo.lists.set(k, make()); return memo.lists.get(k); };
    const names = decks.map((x) => x.legend);
    const pick = (v) => (v && names.includes(v) ? v : null);
    const auto = pick(detected) || names[0] || null;

    // The dashboard always has a deck: the one chosen, else the lobby's, else the last one played. ALL_DECKS is an explicit choice.
    const deck = ui.deck === ALL_DECKS ? null : (pick(ui.deck) || auto);
    const minute = Math.floor(now / 60000); // matches still in progress are decided by the clock
    const deckBase = deck ? cached('d|' + deck, () => base.filter((g) => g.myLegend === deck)) : base;
    // Opponents of the selected deck, most matches first. An opponent this deck never met is not a valid selection.
    const opponents = cached('o|' + (deck || '') + '|' + minute, () => {
      const by = new Map();
      for (const g of deckBase) if (g.oppLegend) { if (!by.has(g.oppLegend)) by.set(g.oppLegend, []); by.get(g.oppLegend).push(g); }
      return [...by.entries()].map(([legend, gs]) => ({ legend, games: gs.length, matches: A.matches(gs, now).n }))
        .sort((a, b) => b.matches - a.matches || b.games - a.games || a.legend.localeCompare(b.legend));
    });
    const opp = ui.opp && opponents.some((o) => o.legend === ui.opp) ? ui.opp : null;
    const list = opp ? cached('l|' + (deck || '') + '|' + opp, () => deckBase.filter((g) => g.oppLegend === opp)) : deckBase;
    const count = cached('c|' + (deck || '') + '|' + (opp || '') + '|' + minute, () => ({ matches: A.matches(list, now).n, games: list.length }));
    const deckMatches = opp ? cached('cd|' + (deck || '') + '|' + minute, () => A.matches(deckBase, now).n) : count.matches;
    const panelDeck = pick(ui.panelDeck) || auto;
    const deckList = panelDeck ? cached('p|' + panelDeck, () => base.filter((g) => g.myLegend === panelDeck)) : [];
    return {
      now, data, ui, base, decks, deck, opp, opponents, deckMatches, count, list, panelDeck, deckList,
      issues: (data.meta && data.meta.issues) || [],
    };
  }

  const api = { activeDeckLegend, createMemo, buildContext, ACTIVE_DECK_KEY, ALL_DECKS };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.RAUI = Object.assign(root.RAUI || {}, api);
})(typeof globalThis !== 'undefined' ? globalThis : this);
