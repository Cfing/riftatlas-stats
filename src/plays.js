/*
 * RiftAtlas Stats+ - card-play tracker (pure functions).
 *
 * Rebuilds "who played which card, on which turn" from the committed actions of a
 * match, honouring rewinds:
 *   - rewind_last_action by player P undoes P's most recent action (observed: in a full
 *     captured game all 5 rewinds undid the rewinder's own latest action),
 *   - forward_last_rewind by P redoes it,
 *   - a new action by P clears P's redo stack.
 * The match log itself is NOT trimmed by a rewind (a "rewound" line is added), so the log
 * cannot be used as-is: plays are derived per action and dropped when that action is undone.
 *
 * Runs in the page (hook.js) and in node (tests).
 */
(function (root) {
  'use strict';

  const META = new Set(['rewind_last_action', 'forward_last_rewind', 'respond_rewind_confirmation']);

  const RE_BOARD = /^(.+?) played (.+?) from hand to (.+?)\.$/; // units / gear / etc. straight to the board
  const RE_SPELL = /^Played (.+?) from hand\.$/; // goes through the chain
  const RE_TOKEN = /^(.+?) played (.+?) token to (.+?)\.$/;
  const RE_HIDDEN = /^(.+?) put a hidden card to (.+?)\.$/;
  const RE_HIDES = /\bhid their hand\b/;

  /** One log entry -> a play, or null. `me` is the viewing player's id. */
  function parseEntry(e, me) {
    const t = e && e.text;
    if (typeof t !== 'string') return null;
    const by = e.authorPlayerId ? (e.authorPlayerId === me ? 'me' : 'opp') : null;
    const base = { turn: e.turnNumber == null ? null : e.turnNumber, by };
    let m;
    if ((m = RE_TOKEN.exec(t))) return { ...base, how: 'token', card: m[2], to: m[3] };
    if ((m = RE_BOARD.exec(t))) return { ...base, how: 'board', card: m[2], to: m[3] };
    if ((m = RE_SPELL.exec(t))) return { ...base, how: 'spell', card: m[1], to: null };
    if ((m = RE_HIDDEN.exec(t))) return { ...base, how: 'hidden', card: null, to: m[2] };
    return null;
  }

  function createTracker(myPlayerId) {
    const steps = []; // committed actions, oldest first
    const redo = Object.create(null); // playerId -> undone steps (stack)
    let rewinds = 0;
    let unknownActor = 0;

    function actorOf(entries, ops) {
      for (const e of entries) if (e.authorPlayerId) return e.authorPlayerId;
      for (const o of ops) if (o.playerId) return o.playerId;
      return null;
    }

    /** My hand movements in one commit: cards entering (from the main deck only) and leaving my hand. */
    function handOps(ops) {
      const out = [];
      for (const o of ops) {
        if (o.playerId !== myPlayerId || o.zone !== 'hand') continue;
        if (o.op === 'zone_insert') {
          for (const c of o.cards || []) {
            if (c && c.source === 'mainDeck' && !c.isPlaceholder && c.id) out.push({ in: true, id: c.id, code: c.cardCode || null, name: c.name || null });
          }
        } else if (o.op === 'zone_remove') {
          for (const id of o.cardIds || []) out.push({ in: false, id });
        }
      }
      return out;
    }

    /** The site reports my mulligan: which cards refilled the hand and how many I redrew. */
    function mulliganInfo(ops) {
      for (const o of ops) {
        if (o.op !== 'set_room_fields' || !o.fields || !o.fields.mulliganPlaybackByPlayerId) continue;
        const mine = o.fields.mulliganPlaybackByPlayerId[myPlayerId];
        if (!mine) continue;
        return {
          refill: (mine.draws || []).filter((d) => d.kind === 'refill').map((d) => d.cardId),
          redraw: typeof mine.redrawCount === 'number' ? mine.redrawCount : null,
        };
      }
      return null;
    }

    /**
     * Opponent hand reveals and hides in one commit. The site logs "<Name> revealed their hand: ..." and later
     * "<Name> hid their hand: ..." as log entries with actionType "set_hand_reveal" (card names contain commas, so the
     * card list in that text is never split). Only the verb before the colon is read, to tell the two apart. The cards
     * themselves are the full card objects flagged revealedToOpponent that travel with a reveal; without them the
     * reveal is kept as "happened, cards unknown" rather than guessed from the text. A hide carries no cards: what the
     * opponent holds is still what the reveal showed.
     */
    function revealsIn(entries, ops) {
      const marks = entries.filter((e) => e.actionType === 'set_hand_reveal' && e.authorPlayerId && e.authorPlayerId !== myPlayerId);
      if (!marks.length) return [];
      const cards = [];
      const seen = new Set();
      for (const o of ops) {
        if (o.playerId === myPlayerId) continue;
        for (const c of o.cards || []) {
          if (c && c.revealedToOpponent === true && !c.isPlaceholder && c.name && c.id && !seen.has(c.id) && c.ownerPlayerId !== myPlayerId) {
            seen.add(c.id);
            cards.push([c.cardCode || null, c.name, c.id]);
          }
        }
      }
      let handSize = 0;
      for (const o of ops) if (o.op === 'zone_insert' && o.zone === 'hand' && o.playerId && o.playerId !== myPlayerId) handSize += (o.cards || []).length;
      return marks.map((e) => {
        const text = String(e.text || '');
        const hide = RE_HIDES.test(text.split(':')[0]);
        return {
          kind: hide ? 'hide' : 'reveal',
          handSize, // a hide re-inserts every card of his hand as a hidden placeholder: this is how many he holds, drawn cards included
          turn: e.turnNumber == null ? null : e.turnNumber,
          cards: cards.length ? cards : null,
          // what the site says he held when he hid it (cards may have left his hand since the reveal)
          list: hide && text.includes(': ') ? text.slice(text.indexOf(': ') + 2).replace(/\.$/, '') : null,
        };
      });
    }

    /**
     * Ids of cards that left the opponent's hand in one commit (played, discarded, sabotaged, bounced...), exact and independent
     * of what the log says. Seen live (Dec 2026): once he hides his hand its cards only have positional ids ("hand:3"), so a card
     * leaving it is announced by what happens at its destination: the card is inserted into the new zone (base, trash...) with its
     * REAL id and name, the same id the reveal showed. A card going to the deck is inserted as a hidden placeholder, so it is NOT
     * identified (recycling hides what it was) and stays on the list until the user removes it. While the hand is face-up, ids can
     * also come from a zone_move out of it or a zone_remove on it.
     */
    function oppHandLeft(ops) {
      const out = [];
      for (const o of ops) {
        if (o.op === 'zone_move' && o.cardId && o.from && o.from.zone === 'hand' && o.from.playerId && o.from.playerId !== myPlayerId) out.push(o.cardId);
        else if (o.op === 'zone_remove' && o.zone === 'hand' && o.playerId && o.playerId !== myPlayerId) for (const id of o.cardIds || []) out.push(id);
        else if (o.op === 'zone_insert' && o.zone !== 'hand' && o.playerId && o.playerId !== myPlayerId) {
          for (const c of o.cards || []) if (c && c.id && c.name && !c.isPlaceholder) out.push(c.id);
        }
      }
      return out;
    }

    /**
     * The size of the flows through his hand in one commit: cards removed from it, cards put into it, and the real cards (id and name,
     * not placeholders) that appeared in another zone, which is how a card leaving a hidden hand shows its identity.
     */
    function oppHandFlow(ops) {
      let out = 0, inn = 0;
      const realOut = [];
      for (const o of ops) {
        if (!o.playerId && !(o.from && o.from.playerId)) continue;
        if (o.op === 'zone_remove' && o.zone === 'hand' && o.playerId !== myPlayerId) out += (o.cardIds || []).length;
        else if (o.op === 'zone_move' && o.from && o.from.zone === 'hand' && o.from.playerId && o.from.playerId !== myPlayerId) out += 1;
        else if (o.op === 'zone_insert' && o.playerId && o.playerId !== myPlayerId) {
          if (o.zone === 'hand') inn += (o.cards || []).length;
          else for (const c of o.cards || []) if (c && c.id && c.name && !c.isPlaceholder) realOut.push(c.id);
        }
      }
      return { out, inn, realOut };
    }

    /**
     * The hide line lists what he held at that moment, which is the truth when a card left his hand after the reveal
     * (discarded, sabotaged, ...). Card names contain commas, so the list is read only along names we already know from
     * the reveal (longest name first); pieces that match none of them are ignored rather than guessed. Returns the
     * known cards that the hide line still lists, in their original order.
     */
    function heldAtHide(known, list) {
      const left = new Map();
      for (const c of known) left.set(c[1], (left.get(c[1]) || 0) + 1);
      const listed = new Map();
      const pieces = list.split(', ');
      for (let i = 0; i < pieces.length;) {
        let took = 1;
        for (let j = pieces.length; j > i; j--) {
          const n = pieces.slice(i, j).join(', ');
          if (left.get(n) > 0) { left.set(n, left.get(n) - 1); listed.set(n, (listed.get(n) || 0) + 1); took = j - i; break; }
        }
        i += took;
      }
      return known.filter((c) => { const k = listed.get(c[1]) || 0; if (k > 0) listed.set(c[1], k - 1); return k > 0; });
    }

    /**
     * How likely each known card is to still be in his hand after he hid it. What leaves a hidden hand is not always identified (a
     * card recycled into the deck stays anonymous) and he keeps drawing cards we never saw. Nothing says which card an anonymous
     * removal took, so each one is taken to hit any card of the hand with equal chance: with n cards in his hand it spares every
     * known card with probability (1 - 1/n). Known cards share one probability because they are interchangeable here; identified
     * removals leave it unchanged, and draws only grow the hand. known.presence is that probability (1 = certainly still there).
     * known.handSize is the size of his hand as these commits describe it.
     */
    function trackPresence(known, flow, removedKnown, leftIds) {
      if (!flow || known.handSize == null) return;
      let n = known.handSize;
      const unknownOut = Math.max(0, flow.out - removedKnown);
      const identified = Math.min(unknownOut, flow.realOut.filter((id) => !leftIds.includes(id)).length);
      n -= removedKnown + identified;
      for (let k = 0; k < unknownOut - identified && n > 0; k++) { known.presence *= 1 - 1 / n; n--; }
      known.handSize = Math.max(0, n) + flow.inn;
    }

    /**
     * What the opponent is known to hold: the latest reveal minus the cards they were seen playing from hand since.
     * faceDown is true once they hid the hand again (until they reveal it anew).
     */
    function knownHandOf(live) {
      let known = null;
      for (const s of live) {
        for (const r of s.reveals) {
          if (r.kind === 'hide') {
            if (known) {
              known.faceDown = true;
              if (known.cards && r.list) known.cards = heldAtHide(known.cards, r.list);
              known.handSize = r.handSize > 0 ? r.handSize : (known.cards ? known.cards.length : 0);
              known.presence = 1;
            }
            continue;
          }
          known = { turn: r.turn, cards: r.cards ? r.cards.map((c) => c.slice()) : null, played: [], hiddenPlays: 0, faceDown: false, handSize: null, presence: 1 };
        }
        if (!known || !known.cards) continue;
        // Cards seen leaving his hand by id are exact; the log's "played X" for the same card must not remove a second copy.
        // A reveal or hide rewrites his hand's cards (the site swaps the shown cards for hidden ones and back) without any card
        // leaving it, so the removals that commit carries are not plays. Seen live: hiding emptied the list this way.
        const gone = new Map();
        let removedKnown = 0;
        for (const id of s.reveals.length ? [] : s.oppLeft) {
          const i = known.cards.findIndex((c) => c[2] === id);
          if (i < 0) continue;
          const name = known.cards.splice(i, 1)[0][1];
          known.played.push(name);
          gone.set(name, (gone.get(name) || 0) + 1);
          removedKnown++;
        }
        for (const p of s.plays) {
          if (p.by !== 'opp') continue;
          if (p.how === 'hidden') { known.hiddenPlays++; continue; }
          if (p.how !== 'board' && p.how !== 'spell') continue; // tokens never come from the hand
          if (gone.get(p.card) > 0) { gone.set(p.card, gone.get(p.card) - 1); continue; } // already removed by its id
          const i = known.cards.findIndex((c) => c[1] === p.card);
          if (i >= 0) { known.played.push(known.cards.splice(i, 1)[0][1]); removedKnown++; }
        }
        if (known.faceDown && !s.reveals.length) trackPresence(known, s.flow, removedKnown, s.oppLeft);
      }
      return known;
    }

    return {
      /** msg = parsed authoritative_patch_commit message. Returns true when the known opponent hand changed. */
      commit(msg) {
        if (!msg || !msg.action || !msg.patch) return false;
        const type = msg.action.type;
        const ops = msg.patch.operations || [];
        const entries = [];
        for (const o of ops) if (o.op === 'log_insert') for (const e of o.entries || []) entries.push(e);
        const actor = actorOf(entries, ops);
        // Only after a reveal can an action change what is known about the opponent's hand.
        const watching = steps.some((s) => s.reveals.length > 0);
        const before = watching ? JSON.stringify(knownHandOf(steps.filter((s) => !s.undone))) : null;
        const changed = () => {
          const live = steps.filter((s) => !s.undone);
          return (watching || live.some((s) => s.reveals.length > 0)) && JSON.stringify(knownHandOf(live)) !== before;
        };

        if (type === 'rewind_last_action') {
          rewinds++;
          // Prefer the latest live step when it is the rewinder's (or of unknown origin),
          // otherwise the rewinder's own latest step.
          let k = -1;
          for (let i = steps.length - 1; i >= 0; i--) if (!steps[i].undone) { k = i; break; }
          if (k >= 0 && steps[k].actor !== actor && steps[k].actor !== null) {
            k = -1;
            for (let i = steps.length - 1; i >= 0; i--) if (!steps[i].undone && steps[i].actor === actor) { k = i; break; }
          }
          if (k >= 0) { steps[k].undone = true; (redo[actor] = redo[actor] || []).push(steps[k]); }
          return changed();
        }
        if (type === 'forward_last_rewind') {
          const s = (redo[actor] || []).pop();
          if (s) s.undone = false;
          return changed();
        }
        if (META.has(type)) return false;

        if (!actor) unknownActor++;
        else redo[actor] = [];
        const turnEntry = entries.find((e) => e.turnNumber != null);
        steps.push({
          seq: msg.sequence, actor, type, undone: false,
          turn: turnEntry ? turnEntry.turnNumber : null,
          plays: entries.map((e) => parseEntry(e, myPlayerId)).filter(Boolean),
          hand: handOps(ops),
          oppLeft: oppHandLeft(ops),
          flow: oppHandFlow(ops),
          mull: mulliganInfo(ops),
          reveals: revealsIn(entries, ops),
        });
        return changed();
      },

      /** Opponent hand reveals that were not rewound: [{ turn, cards: [[code, name]] | null }]. */
      reveals() {
        const out = [];
        for (const s of steps) if (!s.undone) for (const r of s.reveals) if (r.kind !== 'hide') out.push({ turn: r.turn, cards: r.cards });
        return out;
      },

      /** The opponent's hand as last revealed, minus what they were seen playing since; null when nothing was revealed. */
      knownHand() {
        return knownHandOf(steps.filter((s) => !s.undone));
      },

      /**
       * Which of my deck cards I actually held, rewinds removed.
       *   opening: the hand I kept after the mulligan (cards sent back are NOT counted)
       *   drawn:   every other card that entered my hand afterwards (draws, searches), first time only
       * Nothing here assumes what happened to a card after it reached the hand (resolved, countered, ...).
       * Returns { opening:[[code,name]], drawn:[[code,name,turn]], mulligan:n|null }.
       */
      hands() {
        const live = steps.filter((s) => !s.undone);
        const refill = new Set();
        let mulligan = null;
        for (const s of live) {
          if (s.mull) { s.mull.refill.forEach((id) => refill.add(id)); if (s.mull.redraw !== null) mulligan = s.mull.redraw; }
        }
        const open = new Map(); // instances in the opening hand (initial deal minus returned, plus refills)
        const drawn = [];
        const seen = new Set();
        for (const s of live) {
          for (const h of s.hand) {
            if (h.in) {
              const initial = s.type === 'choose_first_player';
              const refilled = s.type === 'submit_mulligan' && refill.has(h.id);
              if (initial || refilled) open.set(h.id, h);
              else if (!seen.has(h.id)) {
                seen.add(h.id);
                // the first-turn draw happens inside the final mulligan commit, which carries no turn number
                drawn.push({ ...h, turn: s.turn !== null ? s.turn : (s.type === 'submit_mulligan' ? 1 : null) });
              }
            } else if (s.type === 'submit_mulligan') open.delete(h.id); // sent back
          }
        }
        return {
          opening: [...open.values()].map((h) => [h.code, h.name]),
          drawn: drawn.filter((d) => !open.has(d.id)).map((d) => [d.code, d.name, d.turn]),
          mulligan,
        };
      },

      /** Effective plays (rewound ones removed), compact: [turn, by, how, card, to]. */
      plays() {
        const out = [];
        for (const s of steps) {
          if (s.undone) continue;
          for (const p of s.plays) out.push([p.turn, p.by, p.how, p.card, p.to]);
        }
        return out;
      },

      info() {
        // Joined late (reconnect): the opening deal was never seen, so hands and early plays are incomplete.
        let turns = 0;
        for (const s of steps) if (!s.undone && s.turn > turns) turns = s.turn;
        return { steps: steps.length, rewinds, unknownActor, turns: turns || null, partial: !steps.some((s) => s.type === 'choose_first_player') };
      },
    };
  }

  /** "MainDeck:\n3 Defy [OGN-045]\n..." -> [[code, name, copies], ...] (main deck only). */
  function parseMainDeck(decklistRaw) {
    if (typeof decklistRaw !== 'string') return null;
    const m = /(?:^|\n)MainDeck:\s*\n([\s\S]*?)(?:\n\s*\n|$)/.exec(decklistRaw);
    if (!m) return null;
    const out = [];
    for (const line of m[1].split('\n')) {
      const x = /^\s*(\d+)\s+(.+?)\s*\[([A-Z0-9-]+[A-Z]?)\]\s*$/.exec(line);
      if (x) out.push([x[3], x[2], parseInt(x[1], 10)]);
    }
    return out.length ? out : null;
  }

  const api = { createTracker, parseEntry, parseMainDeck };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.RAPlays = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
