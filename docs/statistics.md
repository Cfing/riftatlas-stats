# Statistics

Every number the dashboard shows, and exactly how it is computed. Nothing here assumes what happened inside a game
beyond what the match data states. All rates carry a **Wilson 95% interval**; small samples are marked, never hidden.

## What counts as a game / match

- A **game** counts only with full data: result known **and** play order recorded live. (Games from before the
  extension was installed have no play order and are dropped, see Data tab.)
- **Unfinished** (opponent left, nobody reported a result): decided by the standing when it stopped.
  **Tied or ahead = win, behind = loss.** Game level: board score. Match level: games won. These are marked `inferred`.
  A game or match still being played is left open. "Abandoned" = nothing for 3 hours.
- **Solo rooms** (you play both seats) are never recorded.
- **Mirror matches** (same legend) are included; the matchup table shows them as their own row.

## Selection
The dashboard opens on one deck (the one selected in the lobby, else the last one played). "Your deck", "vs" (opponent) and the period apply to every tab. Every count in the selectors is in matches. "All decks" and "All opponents" widen the selection.

## Deck = legend
Games are grouped by the legend you played (grouping by exact decklist can come later). A deck is *your* legend, an
opponent is *their* legend.

## Deck performance
| Statistic | Definition |
|---|---|
| Match win rate | **the headline number.** wins / (wins + losses) over matches (a BO3 series counts once; declared winner, else 2 game wins, else inferred), Wilson interval |
| Game win rate | wins / (wins + losses) over games, Wilson interval |
| On the play / on the draw | game win rate when I went first / second; **Δ** = play − draw (percentage points) |
| Choice after a loss | in game 2/3 the loser picks: how often I chose to go first |
| Game 1 win rate | win rate of game 1 of BO3s (no sideboarding, random order) |
| Post-board win rate | win rate of games 2 and 3 |
| Comeback rate | matches won after losing game 1 |
| Closeout rate | matches won after winning game 1 |
| Matchups | per opponent legend: match record and win rate, game record and win rate, play/draw split. The heatmap on the Matchups tab is by match |
| Trend | rolling win rate over the last 20 games (shorter at the start) and the running total |
| Form / streak | last 10 / 20 games, current streak |
| Game length | average minutes in wins / losses, average turns |
| Mulligans | win rate by number of cards redrawn (0, 1, 2) |
| Rewinds | rewinds used per game (informational) |

## Card performance (cards I held; same idea as 17Lands)
A card is **seen** in a game when a copy was in my hand: either in the opening hand *after the mulligan*
(cards sent back are not counted) or drawn / searched into hand later. First time only; a copy returned to hand
from the board is not a new draw; **draws undone by a rewind are removed.**
No assumption is made about what happened afterwards (played, countered, discarded).

| Statistic | Definition |
|---|---|
| GIH | **Games in hand**: win rate of games where ≥1 copy was seen |
| OH | **Opening hand**: first copy was in the kept opening hand |
| GD | **Game drawn**: first copy came *after* the opening hand (OH and GD partition GIH) |
| GNS | **Games not seen**: card was in the deck but never in hand |
| IWD | **Improvement when drawn** = GD win rate − GNS win rate (pp); two-proportion z-test marks p < 0.05 |
| By copies seen | win rate with 0 / 1 / 2 / 3+ copies seen (multiples) |
| Versus legend | any of the above restricted to games against one opponent legend |
| Seen % | share of the games with that card in the deck where it was seen |

Only games where both the hand and the decklist were captured for the whole game are used (no mid-game reconnects).
Cards are matched by **name** (alternate art counts as the same card).

## Opponent cards (frequency, not a win rate claim)
Cards the opponent **played** (to the board or via the chain), per opponent legend: in how many games each was seen,
and my record in those games. Tokens and face-down cards are ignored. Only played cards are public; the opponent's
hand is hidden.

## Card impact against an opponent
On the Overview, with a deck and an opponent selected: for each card with at least 2 games in hand and 2 games not seen against that opponent, the difference between the win rate with a copy in hand and without. The games on each side are shown; rows with fewer than 5 on a side are faded. No significance claim is made at these sample sizes.

## Intervals and thresholds
- Wilson score interval, z = 1.96.
- Win rates from fewer than 10 games are dimmed; fewer than 5 show only the record.
