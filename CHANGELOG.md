# Changelog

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
