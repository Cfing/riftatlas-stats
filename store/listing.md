# Chrome Web Store listing (copy for the developer dashboard)

**Name:** RiftAtlas Stats+
**Category:** Games (or Tools)
**Language:** English

## Summary (max 132 characters)
Match win rates by deck, card and opponent for RiftAtlas, plus tracking of the cards your opponent shows.

## Description
RiftAtlas Stats+ turns your RiftAtlas games into statistics, without leaving the site and without sending anything anywhere.

- Win rates are counted in matches (a best-of-three counts once, whatever its games), with 95% intervals.
- Going first versus going second, match scores, comeback and closeout rates, trend, mulligans and match length.
- Card performance by cards you held (per game): win rate in hand, not seen, opening hand versus drawn later, boost when drawn.
- Matchups: your decks against their legends, by match, plus the cards your opponents play and how your own cards perform against one opponent.
- Opponent hand: if your opponent shows their hand and then hides it, the cards they held are drawn face-up on their hand until they leave it or the hand is shown again.
- Rewinds are followed; unfinished games are decided by the standing (tied or ahead is a win, behind is a loss) and marked.
- Spectated and solo games are never recorded.

Everything is stored in your own browser. There is no server, no account and no analytics. You can export your data or delete it at any time from the Data tab.

Unofficial and open source (MIT). Not affiliated with RiftAtlas or Riot Games.
Source and issues: https://github.com/Cfing/riftatlas-stats

## Single purpose
Show statistics about the user's own RiftAtlas games on play.riftatlas.com.

## Permission justifications
- **storage**: keeps the recorded games, settings and the user's saved-deck list in the browser (chrome.storage.local).
- **unlimitedStorage**: the record of every game, with the cards held and the opponent's played cards, can grow past the default storage quota for players with a long history.
- **Host access (play.riftatlas.com only, through the content scripts)**: reads the live match connection and the site's history responses the page already receives, to record play order, hands and results.
- No remote code is loaded or executed. No other host is contacted.

## Privacy practices (dashboard form)
- Data collected: game activity on play.riftatlas.com (play order, cards, results). Stored locally only.
- Not sold, not transferred, not used for anything but the extension's single purpose, not used for creditworthiness or lending.
- Privacy policy URL: https://github.com/Cfing/riftatlas-stats/blob/main/PRIVACY.md

## Assets to prepare
- Icon 128x128: `icons/icon-128.png` (already in the package).
- At least one screenshot, 1280x800 or 640x400 (see `store/screenshots/`).
- Optional small promo tile 440x280.
