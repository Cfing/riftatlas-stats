# RiftAtlas protocol notes (observed, unofficial)

Observed from a full capture of one BO3 on play.riftatlas.com (Nov 2026). This is what the extension relies on;
RiftAtlas can change any of it. Nothing here comes from private documentation.

## Live match (WebSocket `wss://realtime.riftatlas-workers.com/parties/match/<ROOM>`)

- **One room (and one connection) per game.** A BO3 opens a new room for each game. All games of a series share
  `seriesId` / `seriesStartedAt`. The `gameNumber` in the room state stays `1` inside each room, so use the history for it.
- Messages we use: `room_shell_sync` (session doc), `authoritative_snapshot` (full state),
  `authoritative_patch_commit` (`action.type` + `patch.operations[]`).
- Operations used: `set_room_fields` (room-level fields), `log_insert` (match log text).
- `playerId` and `roomCode` are in the connection URL query. Player ids are the same ids the history uses (`isYou`).

### Who is in the room
- `room_shell_sync.sessionDoc.viewer = { role, playerId }` (role is `"player"` for a seated player; verified live) announces the viewer's role (the client's own `join_game` sends
  `viewerRole: "player"`). Spectators get another role and are never recorded; if the role is missing, owning a seat decides.
- `roomOrigin: "solo"` / `roomMode: "single_player"` = a solo room where you play both sides (practice). That is how practice games are known.

### Game setup order
1. `select_battlefield`, then `phase: initiative_roll` (game 1: d20 roll, `roll_initiative`).
2. `phase: first_player_choice` + `firstPlayerChooserId` (game 1: roll winner; games 2/3: loser of previous game).
3. `choose_first_player` -> `set_room_fields { phase: "mulligan", firstPlayerId }`  **<- who goes first**
4. `submit_mulligan` -> `set_room_fields { phase: "in_game", gameHistoryStartedAt, turnNumber, ... }`
   `gameHistoryStartedAt` equals the history's `startedAt` for that game **to the millisecond** (verified on 2 games).

### How a game ends
- Not automatic. Players report the result: `pendingGameResult` appears, then `winnerByReporterPlayerId`
  fills in (`{ reporterId: winnerId }`); when both agree `winnerPlayerId` is set. Score can be below 8 (a 7-6 game was
  reported as finished), so history scores are **not** a reliable "game finished normally" signal.
- A concession is not a special event: the players simply report a result (or the game is ended) like any other game, so it is an
  ordinary finished game. A game nobody reported (the opponent left) shows up in the history without a winner; that is the
  "unfinished" case handled by the standing rule.
- After the final game the client leaves the room and the lobby reloads `gameHistory:listBrief`.

### Card plays and rewinds
- Every committed action is an `authoritative_patch_commit` with `sequence`, `action.type` and `patch.operations`.
  `log_insert` entries carry `text, authorPlayerId, actionType, actionKind, turnNumber, turnPlayerId`.
- Plays are readable for both players (played cards become public): `"<Name> played <Card> from hand to <zone>."`
  (board), `"Played <Card> from hand."` (spell, via the chain), `"<Name> played <Token> token to <zone>."`,
  `"<Name> put a hidden card to <zone>."` (card unknown). The opponent's unplayed hand is hidden.
- `log_remove` is **not** undo: it trims the oldest log lines as new ones arrive.
- `rewind_last_action` adds a "... rewound to before their last action." line and reverts state; the undone action's
  log lines stay. In the captured game all 5 rewinds undid the rewinder's own latest action (which was also the
  latest action overall). `forward_last_rewind` redoes. `src/plays.js` models this per action and drops undone plays.

### Hands, draws, mulligans, decklist
- Cards entering **my** hand arrive as `zone_insert` ops on `zone: "hand"` with full card objects
  (`id, name, cardCode, source: "mainDeck"`). The opponent's hand/deck zones carry hidden placeholders.
- `choose_first_player` deals the opening 4. `submit_mulligan` returns cards (`zone_remove` on my hand) and refills them;
  `set_room_fields.mulliganPlaybackByPlayerId[me]` lists the refill cards (`kind: "refill"`) and `redrawCount`.
  The first-turn draw also arrives inside the final `submit_mulligan` commit (labelled `kind: "opening"`, but it is a draw).
- My decklist is `players[me].decklistRaw` in the snapshot; sideboarding rewrites it with a `set_player_fields`
  op (`fields.decklistRaw`, `fields.deck`) before the game starts.

## History API (`https://data.riftatlas-workers.com/rpc/gameHistory:*`)

- `list` (20 per page, cursor) and `listBrief`: one item per game with `id, startedAt, endedAt, status, winnerPlayerIds,
  gameNumber, matchFormat, seriesId, seriesWinnerPlayerIds, seriesInProgress, players[{playerId,name,score,isYou,legend}]`.
- `replay.status` is `expired` for older games (replays last hours unless extended), which is why play order
  must be captured live: the history never says who went first.
- Requests carry a short-lived login token in the body. The extension never reads request bodies.

## Deck list (lobby)
- `localStorage["riftbound_simulator_active_constructed_deck"]` = `{ "kind": "saved", "savedDeckId": "..." }` is the deck selected in the lobby.
- `savedDecks:listSavedDeckSummaries` returns `[{ id, name, identity: "Legend name · champion", ... }]`: id -> legend.

## How the extension joins them
Exact: every history item carries `replay.gameKey = "<roomCode>:<seriesStartedAt>:<gameNumber>:<startedAt>"`, and the room code is
the live room. Otherwise `seriesId` (same in room and history) + `gameHistoryStartedAt` == `startedAt` (exact). If those are missing
(older capture, reconnect) it falls back to: same legend + start-time window, closest first.
