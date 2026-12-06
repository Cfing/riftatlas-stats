# Changelog

## Unreleased
- Overlay: a known card that fits on his hand always stays on it. The 1.1.1 rule that moved every known card to the list once it was "probably gone" (many cards recycled, then new ones drawn) is removed; only the cards that do not fit on his hand go behind the "Known, not shown" button.

## 1.1.1
- Overlay: known cards that cannot honestly sit on his hand are behind a small "Known, not shown" button under his floating energy / power panel. Click it to open a list (click again, or press Escape, to close it); the list is plain text in the page's own look (its fonts, colours and scale, no pixel sizes), scrollable, and shows the card when you hover a name. It may cover the board since you opened it. Cards go there when his hand is smaller than what you know of (a card he recycled is not identified by the game), or when so many cards left anonymously and new ones came in that the known cards are probably gone: the extension tracks the chance that each known card is still there and stops placing them on his hand at one half or below. Press the cross on an entry to remove it.
- Fix: the opponent hand overlay disappeared the moment he hid his hand. The hide commit swaps his shown cards for hidden ones, and those removals were counted as cards leaving his hand (a regression from 0.4.1). Reveal and hide commits no longer remove cards; plays, discards and sabotage still do.
- A known card that leaves his hand after he hid it (played, discarded, lost to sabotage) is removed from the overlay automatically: the game announces it at the card's destination with its real id. A card he recycles into his deck is not identified by the game, so it stays until you remove it with the button.

## 1.1.0
- **Win rates are about matches now.** A best-of-three counts once, whatever its games, so losing every match 1-2 is a 0% win rate.
  Game win rates are gone: match win rate (headline), last 10 matches, trend and streak per match,
  match scores (2-0, 2-1, 1-2, 0-2), mulligans by game 1, match length, matchup tables and heatmap by match.
- Play order (on the play / on the draw) stays per game, so it shows how you really do going first or second, not only after winning the coin flip.
- Card statistics stay per game (a card is held in a particular game, and decks change between games); the opponent's cards likewise.
- The Games tab is now History: one row per match (score, game 1 order, length) and removing a row removes the whole match.
- Fix: the simple panel's best and toughest matchups counted games; they now show match records (a best-of-three counts once).

## 1.0.0
- Renamed to **RiftAtlas Stats+**.
- The simple panel has a fixed size, so it no longer grows and shrinks when you switch decks; its content scrolls inside it.
  (The dashboard already had a fixed size.)
- Release preparation: minimum Chrome version declared (111, needed for the page-world scripts), Chrome Web Store listing text and
  permission justifications (store/listing.md), generated store screenshots (dev/screenshots.js), security policy, release guide,
  statistics definitions brought up to date.

## 0.4.2
- Matches are the headline everywhere: the first number on the Overview, the deck page and the panel is the match win rate (a best-of-three
  counts once), and the deck and opponent selectors, the matchup heatmap and the matchup tables count matches. Game numbers stay beside them.
- The dashboard opens on your selected deck (the lobby's deck, or the panel's when opened from there) instead of the all-deck view.
  "All decks" is still one click away in the selector.
- The deck and opponent selectors sit above every tab and apply to all of them (Matchups included); the opponent list shows only
  opponents the deck has met, with match counts. The separate Deck tab is gone: the Overview is the deck's page.
- Choosing an opponent adds, on the Overview, the cards of your deck that help or hurt against it (win rate in hand minus not seen,
  with the games on each side) and the cards that opponent plays. Without an opponent the matchup table is clickable.

## 0.4.1
- Opponent hand overlay: a card that leaves his hand (played, discarded, sabotaged) is removed by its card id, not only when the log
  says it was played.
- Opponent hand overlay: when he hides his hand, the cards drawn are the ones the hide line lists, not the ones the reveal showed,
  so a card taken from his hand in between (discard, sabotage) is no longer drawn.
- Opponent hand overlay: a round button (the site's own card-button look) appears on hover over each drawn card to dismiss it when
  you know it left his hand. It lasts until he shows his hand again.

## 0.4.0
- Solo rooms are ignored completely: nothing is stored for them and their history entries are skipped. The "include practice"
  setting and the "Remove practice games" button are gone; practice data stored by older versions is removed on start.
- Opponent hand overlay: when your opponent shows their hand and then hides it again, the cards they were known to hold
  are drawn face-up on top of their face-down hand cards, exactly on the site's own hand slots. Cards you see them play
  leave the list; revealing the hand again removes the overlay (the site shows the cards itself); rewinds are honoured.
  The reveal is kept with the finished game.
- The card list comes from the card data the site sends with the reveal, never from splitting the log sentence
  (card names contain commas). If a reveal arrives without card data it is recorded as "cards unknown".

## 0.3.0
- Dashboard with six views (Overview, Deck, Cards, Matchups, Games, Data) and a simple panel, styled like the site.
- Card statistics by cards held (opening hand / drawn later / copies seen), also against one opponent legend.
- Unfinished games: tied or ahead counts as a win, behind as a loss.
- Exact join of live matches to the site's history through the room code.
- The panel follows the deck selected in the lobby.
- Spectated games are never recorded; practice (solo) games are recognised from the room.
- Capture-health banner when a game started without being recorded.
- Event-driven everywhere: no polling timers.
- Remove a single game (Games tab) or all practice games (Data tab); removed games are not imported again.
- Capture-problem banner can open a prefilled GitHub issue (nothing is sent by the extension itself).
- Fix: the live site names the room document `sessionDoc`; both names are now read.
