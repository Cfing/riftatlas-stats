# Statistics

Every number the dashboard shows, and exactly how it is computed. Nothing here assumes what happened inside a game
beyond what the match data states. All rates carry a **Wilson 95% interval**; small samples are marked, never hidden.

**The unit of every win rate is the match.** A best-of-three counts once, whatever its number of games (and so does a
best-of-one). Losing every match 1-2 is a 0% match win rate, however many games were won on the way. Two things are counted in
games because they are properties of a single game: play order and the cards.

## What counts as a match
- A **game** is recorded only with full data: result known **and** play order recorded live. (Games from before the
  extension was installed have no play order and are dropped, see Data tab.)
- A **match** is the games of one series (a best-of-three or a best-of-one). It counts once it is decided: the site's declared
  winner, else two game wins.
- **Unfinished** (opponent left, nobody reported a result): decided by the standing when it stopped.
  **Tied or ahead = win, behind = loss.** These matches are marked `inferred` (~).
  A match still being played is left out until it ends. "Abandoned" = nothing for 3 hours.
- **Solo rooms** (you play both seats) are never recorded.
- **Mirror matches** (same legend) are included; the matchup table shows them as their own row.

## Selection
The dashboard opens on one deck (the one selected in the lobby, else the last one played). "Your deck", "vs" (opponent) and the
period apply to every tab. Every count in the selectors is in matches. "All decks" and "All opponents" widen the selection.
A match belongs to the period in which its first game started.

## Deck = legend
Matches are grouped by the legend you played (grouping by exact decklist can come later). A deck is *your* legend, an
opponent is *their* legend.

## Deck performance
| Statistic | Definition |
|---|---|
| Match win rate | **the headline number.** wins / (wins + losses) over matches, Wilson interval |
| Last 10 / 20 matches | the same over the latest matches |
| On the play / on the draw | **per game**: win rate of the games I started first / second (the games of the finished matches). After a loss the loser chooses the next order, so later games mix luck with a decision; that is part of how I actually play. **Δ** = play − draw (percentage points) |
| Match scores | how finished best-of-threes ended (2-0, 2-1, 1-2, 0-2), only when every game is recorded |
| Choice after a loss | in game 2/3 the loser picks: how often I chose to go first (a count of decisions) |
| Comeback rate | matches won after losing game 1 |
| Closeout rate | matches won after winning game 1 |
| Matchups | per opponent legend: match record and win rate, play/draw split (per game), share of matches faced. The heatmap on the Matchups tab is by match |
| Trend | rolling match win rate over the last 20 matches (shorter at the start) and the running total |
| Streak | consecutive match wins or losses |
| Mulligans | match win rate by number of cards redrawn in game 1 (0, 1, 2) |
| Match length | average minutes and turns (all games of the match) in wins / losses |
| Rewinds | rewinds used per match (informational) |

## Card performance (cards I held; same idea as 17Lands) - the one per-game statistic
Cards are measured per **game**, not per match: a card is held in a particular game, and the decklist can change between games
(sideboarding), so a card seen in game 1 says nothing about game 3. Attributing the match result to it would blur the effect.
Everything else in the extension counts matches.

A card is **seen** in a game when a copy was in my hand: either in the opening hand *after the mulligan*
(cards sent back are not counted) or drawn / searched into hand later. First time only; a copy returned to hand
from the board is not a new draw; **draws undone by a rewind are removed.**
No assumption is made about what happened afterwards (played, countered, discarded).

| Statistic | Definition |
|---|---|
| GIH | **Games in hand**: win rate of games where >=1 copy was seen |
| OH | **Opening hand**: first copy was in the kept opening hand |
| GD | **Game drawn**: first copy came *after* the opening hand (OH and GD partition GIH) |
| GNS | **Games not seen**: card was in the deck but never in hand |
| IWD | **Improvement when drawn** = GD win rate - GNS win rate (pp); two-proportion z-test marks p < 0.05 |
| By copies seen | win rate with 0 / 1 / 2 / 3+ copies seen (multiples) |
| Versus legend | any of the above restricted to games against one opponent legend |
| Seen % | share of the games with that card in the deck where it was seen |

Only games where both the hand and the decklist were captured for the whole game are used (no mid-game reconnects).
Cards are matched by **name** (alternate art counts as the same card).

## Card impact against an opponent
On the Overview, with a deck and an opponent selected: for each card with at least 2 games in hand and 2 games not seen
against that opponent, the difference between the win rate with a copy in hand and without. The games on each side are
shown; rows with fewer than 5 on a side are faded. No significance claim is made at these sample sizes.

## Opponent cards (frequency, not a win rate claim)
Cards the opponent **played** (to the board or via the chain), per game: in how many games each was seen,
and my record in those games. Tokens and face-down cards are ignored. Only played cards are public; the opponent's
hand is hidden.

## Intervals and thresholds
- Wilson score interval, z = 1.96.
- Match win rates from fewer than 10 matches are dimmed; fewer than 5 show only the record.
