# RiftAtlas Stats+

Chrome extension (Manifest V3) that tracks your results on [play.riftatlas.com](https://play.riftatlas.com).
Open source, unofficial, not affiliated with RiftAtlas or Riot Games.

## What it shows

**Simple view** (the *Stats+* button, bottom right): the deck you are about to play, at a glance.
Match win rate with interval, going first vs second, comeback and closeout rates, best / toughest
matchups, and the cards that help or hurt when drawn.

![Overview against one opponent](store/screenshots/2-against-an-opponent.png)

**Dashboard** (the *Stats* entry next to "History & Replays"): Overview, Cards, Matchups, History, Data. It opens on the deck selected in the lobby; "Your deck" and "vs" (opponent) above the tabs apply to every tab, and every count there is in matches.

- **Deck performance** (Overview): match win rate (a best-of-three counts once) (95% intervals), on the play / on the draw, Best-of-three
  breakdown (game 1, post-board, comeback, closeout, your turn-order choice), trend, mulligans, game length.
- **Card performance** (cards you held, no assumptions about what they did): win rate in hand, not seen,
  opening hand vs drawn later, by copies seen (0 / 1 / 2 / 3+), boost when drawn with a significance test,
  and every one of those against a specific opponent legend. Choosing an opponent also puts the cards that help or hurt against it on the Overview.
- **Matchups**: your decks x their legends heatmap by match (click a cell to open that matchup), plus the cards your opponents play.
- **Opponent's hand** (on the board, during a game): if your opponent shows their hand and then hides it, the cards they held are
  drawn face-up on their hand until they play them or show the hand again. If his hand is smaller than what you know of, the cards that do not fit are behind a "Known, not shown" button under his energy / power panel: click it for the list, click again to close it. Cards he plays, discards or loses (sabotage) are taken off automatically. A card he recycles into his deck is not
  identified by the game, so hover it and press the round button to take it off.
- **Unfinished matches** (opponent left): tied or ahead counts as a win, behind as a loss; marked `~`.
- Rewinds are filtered out of card plays and draws.

Exact definitions: [docs/statistics.md](docs/statistics.md).

## Install

**[Download the extension (zip)](https://github.com/Cfing/riftatlas-stats/releases/latest/download/riftatlas-stats.zip)**, the latest release, runtime files only.

1. Unzip it into a folder you will keep (Chrome loads the extension from that folder).
2. `chrome://extensions` -> enable **Developer mode** -> **Load unpacked** -> select that folder.
3. Open play.riftatlas.com and play. Results are imported from the site's own history; play order, hands
   and card plays are recorded live while you play.

To update: download the zip again, replace the files in the same folder, press the extension's reload button on `chrome://extensions`
and refresh the RiftAtlas tab. Your stored statistics stay. (Developers: `Load unpacked` on a clone of this repository works too.)

Spectated games are never recorded (the room announces your role: only seated players are recorded). Solo rooms (where you play both sides) are recognised from the room itself and ignored completely: nothing is stored for them and the site's history entry for them is skipped.

Only games recorded with full data (play order known) are kept. Games played before installing have no
play order, because the site's history does not say who went first and replays expire after a few hours.

## How it works

- `src/hook.js` runs inside the page and only *observes* what the site already does: the live match WebSocket
  and the `gameHistory:list` / `listBrief` responses. It never reads request bodies, headers, cookies or the
  login token, and sends nothing anywhere.
- `src/plays.js` rebuilds plays and hands from committed actions and follows **rewinds** (a rewind undoes the
  rewinding player's latest action). `src/core.js` joins live data to history results (series id + exact
  start time); `src/stats.js` computes every statistic; `src/ui/*` is the interface.
- Protocol notes: [docs/protocol-notes.md](docs/protocol-notes.md).

## Package

```
npm run pack    # dist/riftatlas-stats-<version>.zip, runtime files only (Chrome Web Store upload)
npm run test-build   # dist/test-build: an unpacked "(test)" copy of the working tree to try before shipping
```

Privacy: [PRIVACY.md](PRIVACY.md). Security: [SECURITY.md](SECURITY.md). Releasing: [docs/release.md](docs/release.md). Licence: MIT.

## Develop

```
npm test        # logic, analytics, UI render and end-to-end data-path tests (no dependencies)
node dev/screenshots.js   # store/screenshots/*.png from the preview (needs Chrome)
npm run dev     # serves dev/preview.html (synthetic data) at http://127.0.0.1:8765/dev/preview.html
```

`dev/preview.html` loads the real UI files with a mock storage and generated data, so the interface can be
developed without playing a match.
