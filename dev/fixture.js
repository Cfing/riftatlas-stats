/*
 * Synthetic data for the dev preview (NOT real players). Deterministic (seeded) so screenshots are comparable.
 * Produces ~200 game records in the exact shape core.normalizeGame + the live capture produce.
 */
(function (root) {
  'use strict';
  let s = 1234567;
  const rnd = () => ((s = (s * 1664525 + 1013904223) % 4294967296) / 4294967296);
  const pick = (a) => a[Math.floor(rnd() * a.length)];
  const NOW = Date.now();
  const DAY = 86400000;

  const LEGENDS = {
    'Mordekaiser, Iron Revenant': 'RAD-143', 'Nasus, Curator of the Sands': 'VEN-145', 'Akali, Rogue Assassin': 'VEN-139',
    'Viktor, Herald of the Arcane': 'OGN-308', "Kai'Sa, Daughter of the Void": 'OGN-247', 'Riven, The Exile': 'RAD-149',
    'Teemo, Swift Scout': 'OGN-263', 'Evelynn, Agony’s Embrace': 'OGN-040', 'Sett, The Boss': 'OGN-300',
    'Vex, Gloomist': 'OGN-120', 'Diana, Scorn of the Moon': 'OGN-190', 'Poppy, Keeper of the Hammer': 'OGN-290',
  };
  const POOL = [
    ['OGN-045', 'Defy'], ['OGN-047', 'Find Your Center'], ['OGN-058', 'Discipline'], ['OGN-095', 'Stupefy'],
    ['OGN-103', 'Ravenbloom Student'], ['OGN-104', 'Retreat'], ['OGN-116', 'Thousand-Tailed Watcher'], ['SFD-080', 'Bellows Breath'],
    ['UNL-053', 'Scuttle Crab'], ['VEN-043', 'Steel Paws'], ['VEN-066', 'Temporal Breach'], ['RAD-060', 'The Empyrean'],
    ['OGN-043', 'Charm'], ['SFD-045', 'Not So Fast'], ['UNL-084', 'Sprite Queen'], ['RAD-029', 'Life from Stone'],
    ['OGN-211', 'Faithful Manufactor'], ['OGN-185', 'Traveling Merchant'], ['SFD-097', 'Punch First'], ['UNL-112', 'Irresistible Faefolk'],
  ];
  const OPP_CARDS = ['Sprite Fountain', 'Reckless Innovator', 'Hwei, Brooding Painter', 'The Good Stuff', 'Vex, Apathetic', 'Ravenbloom Student', 'Strigian Oracle', 'Gust', 'Moonfall', 'Eclipse', 'Ride the Wind', 'Stupefy'];

  // base win rate per own deck and a few matchup tweaks
  const MY = [
    { legend: 'Mordekaiser, Iron Revenant', base: 0.6, weight: 0.4 },
    { legend: 'Nasus, Curator of the Sands', base: 0.56, weight: 0.3 },
    { legend: 'Akali, Rogue Assassin', base: 0.47, weight: 0.2 },
    { legend: 'Teemo, Swift Scout', base: 0.52, weight: 0.1 },
  ];
  const OPP = Object.keys(LEGENDS);
  // per deck: 16 distinct cards, 1-3 copies, ~39 total
  const deckFor = (legend) => {
    const r = [];
    let seed = legend.length;
    const cards = POOL.slice().sort((a, b) => ((a[1].length * seed) % 7) - ((b[1].length * seed) % 7)).slice(0, 15);
    let total = 0;
    cards.forEach((c, i) => { const n = i < 9 ? 3 : (i < 13 ? 2 : 1); r.push([c[0], c[1], n]); total += n; });
    while (total > 39) { const x = r.find((c) => c[2] > 1); x[2]--; total--; }
    return r;
  };
  const DECKS = Object.fromEntries(MY.map((m) => [m.legend, deckFor(m.legend)]));
  const GOOD = { Defy: 0.07, 'The Empyrean': 0.09, 'Scuttle Crab': -0.05, Charm: -0.03, 'Sprite Queen': 0.06 }; // hidden per-card effects

  function build() {
    const games = {};
    let t = NOW - 60 * DAY;
    let id = 0;
    for (let m = 0; m < 95; m++) {
      t += (0.2 + rnd() * 1.1) * DAY;
      const my = (() => { let x = rnd(), a = 0; for (const d of MY) { a += d.weight; if (x < a) return d; } return MY[0]; })();
      const opp = pick(OPP.filter((o) => o !== my.legend) .concat(rnd() < 0.05 ? [my.legend] : []));
      const seriesId = 'series_' + m;
      let w = 0, l = 0, started = t, last = null;
      for (let gn = 1; gn <= 3 && w < 2 && l < 2; gn++) {
        id++;
        const first = gn === 1 ? rnd() < 0.5 : (last === 'loss' ? rnd() < 0.62 : rnd() < 0.5);
        const deck = DECKS[my.legend].map((c) => c.slice());
        // simulate hand
        const library = [];
        deck.forEach(([code, name, n]) => { for (let i = 0; i < n; i++) library.push([code, name]); });
        for (let i = library.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [library[i], library[j]] = [library[j], library[i]]; }
        const mull = rnd() < 0.55 ? 0 : (rnd() < 0.6 ? 1 : 2);
        const opening = library.splice(0, 4);
        const turns = 7 + Math.floor(rnd() * 9);
        const drawn = [];
        for (let k = 1; k <= turns; k++) { if (rnd() < 0.92) { const c = library.shift(); if (c) drawn.push([c[0], c[1], k]); } }
        // win probability = deck base + order + matchup + card effects (only if seen)
        let p = my.base + (first ? 0.04 : -0.03) + ((opp.length % 5) - 2) * 0.025 + (mull === 2 ? -0.06 : 0);
        const seen = new Set([...opening.map((c) => c[1]), ...drawn.map((c) => c[1])]);
        for (const [name, eff] of Object.entries(GOOD)) if (seen.has(name)) p += eff;
        p = Math.max(0.08, Math.min(0.92, p));
        const result = rnd() < p ? 'win' : 'loss';
        if (result === 'win') w++; else l++;
        last = result;
        const dur = (9 + rnd() * 16) * 60000;
        const g = {
          id: 'g' + id, seriesId, gameNumber: gn, matchFormat: 'bo3', gameVariant: 'duel', startedAt: Math.round(started), endedAt: Math.round(started + dur),
          status: 'completed', result, inferred: false, seriesResult: null, seriesInProgress: false,
          myLegend: my.legend, myLegendCode: LEGENDS[my.legend], oppLegend: opp, oppLegendCode: LEGENDS[opp], oppName: 'player' + (m % 17),
          myScore: result === 'win' ? 8 : Math.floor(rnd() * 7), oppScore: result === 'loss' ? 8 : Math.floor(rnd() * 7), practice: false,
          iWentFirst: first, firstSource: 'live', iChose: gn === 1 ? null : last === 'loss', turns,
          plays: [], playsPartial: false, rewinds: rnd() < 0.3 ? 1 + Math.floor(rnd() * 2) : 0,
          hand: { opening: opening.map((c) => [c[0], c[1]]), drawn, mulligan: mull }, deck,
        };
        const oc = new Set(); for (let k = 0; k < 4 + Math.floor(rnd() * 4); k++) oc.add(pick(OPP_CARDS));
        g.plays = [...oc].map((name, i) => [i + 1, 'opp', i % 3 === 0 ? 'spell' : 'board', name, null]);
        games[g.id] = g;
        started += dur + 4 * 60000;
      }
      const sr = w > l ? 'win' : 'loss';
      Object.values(games).filter((g) => g.seriesId === seriesId).forEach((g) => { g.seriesResult = sr; });
    }
    // a couple of unfinished (inferred) games
    const arr = Object.values(games);
    arr[arr.length - 1].inferred = true;
    return games;
  }

  const api = { build, LEGENDS };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.RAFixture = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
