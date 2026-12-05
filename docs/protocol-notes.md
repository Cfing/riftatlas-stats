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
- `roomOrigin: "solo"` / `roomMode: "single_player"` = a solo room where you play both sides. The hook recognises it from these fields, records nothing for it and tells the extension the room code once so the history entry for that game (its `replay.gameKey` starts with the room code) is skipped.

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
- **Hand reveals and hides** (replay export and a live game, Nov 2026): an action of type `set_hand_reveal` writes a log entry
  with `actionKind: "inspect"`, `actionType: "set_hand_reveal"` and text `"<Name> revealed their hand: A, B, C."`. Hiding it
  again writes the same kind of entry, `"<Name> hid their hand: A, B, C."` (seen in the live match log: "Revealed their hand"
  on one turn, "Hid their hand" two turns later). The hide line lists what he held when he hid it, so a card that left his hand after the reveal (sabotage, discard) is missing
  from it. Names can contain commas ("Pyke, Returned"), so the list is never split blindly: it is read only along the card names the
  reveal already gave (longest first), and pieces that match none are ignored. In the replay's state the revealed cards are
  full card objects (`name`, `cardCode`, `ownerPlayerId`, `revealedToOpponent: true`) and the player carries
  `handRevealToOpponent`. Per-card `set_card_hidden` ("<Name> revealed X on the board.") and the local "Hide/Reveal all hand
  cards" eye are different things (the latter sends nothing). **Unverified live:** that the card objects arrive with the
  reveal commit; `src/plays.js` therefore records a reveal without them as "cards unknown" and the overlay then shows nothing.
- **The shape of a reveal and a hide commit** (captured live, Dec 2026): both are one `set_hand_reveal` action with a log line plus a swap of
  that player's hand cards. Reveal: `zone_remove` of his positional placeholder ids (`hand:0`, `hand:1`, ...) then one `zone_insert` per shown
  card carrying the real card object (real id, `revealedToOpponent`). Hide: `zone_remove` of those real ids, then one `zone_insert` of a
  positional placeholder (`hand:N`, `isPlaceholder`) per card. The removals in these commits are a swap, not cards leaving his hand:
  counting them emptied the overlay the moment he hid (fixed in 1.1.1).
- **Cards leaving a hidden hand** (captured live, Dec 2026). His hidden cards have positional ids (`hand:N`), so the removal says nothing about
  which card left; the destination does. Discard (`move_cards_to_trash_batch`): `zone_remove` hand `hand:6`, then `zone_insert` into `trash`
  with the real card (real id, name), log "Moved X from hand to trash." Play (`move_card`): `zone_remove` hand `hand:4`, then `zone_insert`
  into `base` with the real card, log "Played X from hand to base." Recycle (`send_to_deck`): `zone_remove` hand `hand:5`, then `zone_insert`
  into `deck` of a **placeholder** (`deck:32`), log "Moved a card into deck (bottom)." - the game does not say which card, so the extension
  does not guess; the user removes it with the overlay's button. The real ids at the destination are the ids the reveal showed, which is how
  `src/plays.js` removes a known card: a non-placeholder card inserted into a non-hand zone of his.
- **How many cards he holds, and how likely a known card is still there.** A hide re-inserts one placeholder per card of his hand, drawn cards
  included, so its `zone_insert` count is his hand size; later removals and insertions in his hand zone change it (assumed, not yet captured:
  a draw is a `zone_insert` of a placeholder into his hand zone). Nothing says which card an anonymous removal took, so `src/plays.js` takes it to hit
  each card of the hand with equal chance: every known card survives it with probability 1 - 1/n, identified removals change nothing, draws only
  grow n. The overlay lists the known cards instead of placing them once that probability is one half or below.
- **Cards leaving a hand** (captured in a practice room, Nov 2026): a discard is the action `move_cards_to_trash_batch` with the op
  `zone_move { cardId, from: { playerId, zone: "hand" }, to: { playerId, zone: "trash", index } }` and the log text
  `"<Name> moved <Card> from hand to trash."`. `src/plays.js` removes a known card from the opponent's hand when a `zone_move` (or `zone_remove`)
  takes its card id out of his hand: exact, and the same for plays, discards and sabotage. Unverified live: that the site sends the id of a
  card the viewer was shown (it is the same id the reveal carries) when it is the opponent who moves it; the log text about plays still
  removes a card by name as a fallback.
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

## The board (DOM, used by the opponent overlay)
- The opponent's hand is `[data-zone-owner="opponent"][data-drop-zone-root="hand"]`; its cards are `.handFanSlot` elements
  (fanned with a transform), each holding one image. A face-down card shows a cosmetic back (`/cosmetics/...`), a face-up
  card shows `/riftbound/cards/...`. The opponent's side is turned 180 degrees (`[data-player-layer]` has `rotate: 180deg`).
- The match log's card chips are `button[aria-label="<Name> card preview"]` with the card image inside; the overlay reuses that art.
