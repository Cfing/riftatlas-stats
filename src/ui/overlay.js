/*
 * RiftAtlas Stats+ - opponent hand overlay.
 *
 * When the opponent has shown their hand and then hidden it again, the cards they were known to hold are drawn face-up
 * on top of their face-down hand cards, one per slot, exactly where the site draws them (each overlay is a child of the
 * site's own hand slot, so it follows the fan, tilt and animation). It is shown only while the hand is face-down: once
 * they reveal it again the site shows the real cards itself and the overlay is removed.
 *
 * Event driven: the known hand arrives from the page hook (set), the board is watched with a MutationObserver that
 * exists only while there is something to show, and every change is coalesced into one sync per batch of mutations.
 * Nothing is polled, and nothing is drawn when the hand is not face-down.
 */
(function (root) {
  'use strict';

  const SECTION = '[data-zone-owner="opponent"][data-drop-zone-root="hand"]'; // the site's own markers for the opponent's hand
  const SLOT = '.handFanSlot';
  const MARK = 'data-ra-overlay';
  const CARD_ART = /\/riftbound\/cards\//; // a face-up card; hand backs are cosmetics

  /**
   * Which slot shows which known card. known = { cards: [[code, name]], faceDown }, slots = [{ faceDown }] left to right.
   * Known cards fill the face-down slots from the left; slots the site already shows face-up are never covered and
   * slots beyond the known cards stay as they are. Returns one entry per slot: { code, name } or null.
   */
  function plan(known, slots) {
    const out = slots.map(() => null);
    if (!known || known.faceDown !== true || !Array.isArray(known.cards)) return out;
    let k = 0;
    for (let i = 0; i < slots.length && k < known.cards.length; i++) {
      if (!slots[i].faceDown) continue;
      out[i] = { code: known.cards[k][0], name: known.cards[k][1] };
      k++;
    }
    return out;
  }

  /**
   * How to show the known hand over his hand. Normally each known card goes on a face-down slot (plan). But when he holds fewer
   * face-down cards than we know of, at least (known - held) of the known cards have left without the game saying which (a card
   * recycled into the deck is not identified), so no slot can honestly be given a card: all known cards are shown as one row of
   * "might still be here" cards instead, to be thinned out with the dismiss button, and the slots return once the counts agree.
   * Returns { mode: 'slots', plan } or { mode: 'row', cards: [{ code, name }], inHand }.
   */
  function arrange(known, slots) {
    const down = slots.filter((s) => s.faceDown).length;
    const cards = known && known.faceDown === true && Array.isArray(known.cards) ? known.cards : [];
    if (down > 0 && cards.length > down) return { mode: 'row', cards: cards.map((c) => ({ code: c[0], name: c[1] })), inHand: down };
    return { mode: 'slots', plan: plan(known, slots) };
  }

  /** The known hand without the cards the user dismissed (name -> how many copies), keeping the original order. */
  function without(known, dismissed) {
    if (!known || !Array.isArray(known.cards) || !dismissed || !dismissed.size) return known;
    const left = new Map(dismissed);
    return { ...known, cards: known.cards.filter((c) => { const k = left.get(c[1]) || 0; if (k > 0) left.set(c[1], k - 1); return k === 0; }) };
  }

  const STYLE_ID = 'ra-overlay-style';
  // The dismiss button is hidden until the pointer is over the card (the slot the overlay sits on), like the site's own card buttons.
  const STYLE = '[data-ra-dismiss]{opacity:0;pointer-events:none;transition:opacity .12s ease-out}' +
    '.handFanSlot:hover [data-ra-dismiss],[data-ra-box]:hover [data-ra-dismiss],[data-ra-dismiss]:focus-visible{opacity:1;pointer-events:auto}';
  const X_ICON = '<svg width="14" height="14" viewBox="0 0 14 14" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M3 3l8 8M11 3l-8 8"/></svg>';

  function create(doc, win, cardBase) {
    let state = null; // { roomCode, known, dismissed: Map(name -> copies) }
    let observer = null;
    let queued = false;

    const inGame = () => win.location.pathname.startsWith('/game');
    const imgOf = (slot) => [...slot.querySelectorAll('img')].find((i) => !i.closest('[' + MARK + ']'));

    /** Card art the site itself already loaded for this card name (its log chips), else the card database image. */
    function artMap() {
      const map = new Map();
      for (const b of doc.querySelectorAll('button[aria-label*="card preview"]')) {
        const m = /^(.*?) card preview/.exec(b.getAttribute('aria-label') || '');
        const img = m && b.querySelector('img');
        if (img && img.src && !map.has(m[1])) map.set(m[1], img.src);
      }
      return map;
    }

    function build(card, art, counter, uncertain) {
      const el = doc.createElement('div');
      el.setAttribute(MARK, '');
      el.dataset.card = card.name + '|' + (card.code || '');
      el.title = card.name + (uncertain ? ' (shown earlier, may have left his hand)' : ' (shown earlier)');
      el.style.cssText = 'position:absolute;inset:0;pointer-events:none;overflow:hidden;border-radius:inherit;z-index:5;background:#0b1626;' +
        (uncertain ? 'box-shadow:0 0 10px rgba(0,0,0,.6);outline:2px dashed rgba(255,231,183,.9);outline-offset:-2px' // might no longer be in his hand
          : 'box-shadow:inset 0 0 0 2px rgba(255,231,183,.9),0 0 14px rgba(255,231,183,.35)');
      const inner = doc.createElement('div');
      inner.style.cssText = 'position:absolute;inset:0;' + (counter ? `transform:rotate(${counter}deg)` : '');
      const name = doc.createElement('div'); // shown only if the art cannot be loaded
      name.textContent = card.name;
      name.style.cssText = 'position:absolute;inset:0;display:flex;align-items:center;justify-content:center;padding:6px;text-align:center;font:600 12px sans-serif;color:#ffe7b7';
      inner.appendChild(name);
      const src = art.get(card.name) || (card.code ? cardBase + card.code + '.webp' : null);
      if (src) {
        const img = doc.createElement('img');
        img.alt = '';
        img.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;object-fit:cover';
        img.addEventListener('error', () => img.remove());
        img.src = src;
        inner.appendChild(img);
      }
      el.appendChild(inner);
      // the site's own round card button (same classes, so the same look), turned like the card so it reads upright
      const btn = doc.createElement('button');
      btn.type = 'button';
      btn.className = 'gb-card-action-button';
      btn.setAttribute('data-ra-dismiss', '');
      btn.setAttribute('aria-label', 'Not in his hand: ' + card.name);
      btn.title = 'Not in his hand';
      btn.style.cssText = 'position:absolute;top:6px;left:50%;width:1.9rem;height:1.9rem;margin-left:-0.95rem;display:inline-flex;align-items:center;justify-content:center;z-index:2;cursor:pointer;' +
        (counter ? `transform:rotate(${counter}deg)` : '');
      btn.innerHTML = X_ICON;
      btn.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); dismiss(card.name); });
      el.appendChild(btn);
      return el;
    }

    function dismiss(name) {
      if (!state) return;
      state.dismissed.set(name, (state.dismissed.get(name) || 0) + 1);
      sync();
    }

    function clear() {
      for (const el of doc.querySelectorAll('[' + MARK + ']')) el.remove();
    }

    /** The row of known cards used when his hand holds fewer cards than we know of (see arrange). One row, inside his hand section. */
    function renderRow(section, view, slots, art, counter) {
      const sample = (slots.find((s) => s.faceDown) || slots[0]).el;
      const w = sample.offsetWidth || 96, h = sample.offsetHeight || 134;
      const maxW = (section.offsetWidth || 800) * 0.92;
      const n = view.cards.length;
      const step = n > 1 ? Math.min(w + 6, (maxW - w) / (n - 1)) : 0;
      const key = view.cards.map((c) => c.name + '|' + (c.code || '')).join(';') + '#' + view.inHand + '#' + w + 'x' + h;
      const have = section.querySelector(':scope > [data-ra-row]');
      if (have && have.dataset.key === key) return;
      if (have) have.remove();
      if (win.getComputedStyle(section).position === 'static') section.style.position = 'relative';
      const row = doc.createElement('div');
      row.setAttribute(MARK, '');
      row.setAttribute('data-ra-row', '');
      row.dataset.key = key;
      row.style.cssText = 'position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:4px;pointer-events:none;z-index:6;' +
        (counter ? `transform:rotate(${counter}deg)` : '');
      const cards = doc.createElement('div');
      cards.style.cssText = 'display:flex;justify-content:center;pointer-events:none';
      view.cards.forEach((c, i) => {
        const box = doc.createElement('div');
        box.setAttribute('data-ra-box', '');
        box.style.cssText = `position:relative;flex:none;width:${w}px;height:${h}px;pointer-events:auto;margin-left:${i ? step - w : 0}px`;
        box.appendChild(build(c, art, 0, true)); // the row is already turned upright
        cards.appendChild(box);
      });
      const note = doc.createElement('div');
      note.textContent = `${view.inHand} in hand, ${n} known: at least ${n - view.inHand} of these left`;
      note.style.cssText = 'font:600 11px sans-serif;color:#ffe7b7;background:rgba(7,16,28,.85);padding:2px 8px;border-radius:2px;white-space:nowrap';
      row.appendChild(cards);
      row.appendChild(note);
      section.appendChild(row);
    }

    function sync() {
      queued = false;
      const section = state && inGame() ? doc.querySelector(SECTION) : null;
      if (!section) { clear(); return; }
      const slots = [...section.querySelectorAll(SLOT)]
        .map((el) => ({ el, left: el.getBoundingClientRect().left }))
        .sort((a, b) => a.left - b.left)
        .map((o) => ({ el: o.el, faceDown: (() => { const i = imgOf(o.el); return !!i && !CARD_ART.test(i.src); })() }));
      if (!doc.getElementById(STYLE_ID)) {
        const st = doc.createElement('style');
        st.id = STYLE_ID;
        st.textContent = STYLE;
        (doc.head || doc.documentElement).appendChild(st);
      }
      const view = arrange(without(state.known, state.dismissed), slots);
      const layer = section.closest('[data-player-layer]');
      const rot = layer ? win.getComputedStyle(layer).rotate : 'none';
      const counter = /deg$/.test(rot) ? -parseFloat(rot) : 0; // the opponent's side is drawn turned around; cards must read upright
      let art = null;
      const rowNow = section.querySelector(':scope > [data-ra-row]');
      if (view.mode === 'row') {
        for (const s of slots) { const have = (s.el.firstElementChild || s.el).querySelector(':scope > [' + MARK + ']'); if (have) have.remove(); }
        renderRow(section, view, slots, artMap(), counter);
        return;
      }
      if (rowNow) rowNow.remove();
      const wanted = view.plan;
      slots.forEach((s, i) => {
        const host = s.el.firstElementChild || s.el;
        const have = host.querySelector(':scope > [' + MARK + ']');
        const card = wanted[i];
        if (!card) { if (have) have.remove(); return; }
        const id = card.name + '|' + (card.code || '');
        if (have && have.dataset.card === id) return;
        if (have) have.remove();
        if (win.getComputedStyle(host).position === 'static') host.style.position = 'relative';
        host.appendChild(build(card, art || (art = artMap()), counter));
      });
    }

    function schedule() {
      if (queued) return;
      queued = true;
      queueMicrotask(sync);
    }

    function watch(on) {
      if (on && !observer && win.MutationObserver) {
        observer = new win.MutationObserver(schedule);
        observer.observe(doc.body || doc.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ['src'] });
      } else if (!on && observer) { observer.disconnect(); observer = null; }
    }

    return {
      /** The known opponent hand of a room (from the page hook); anything that is not a face-down known hand removes the overlay. */
      set(roomCode, known) {
        const show = !!(known && known.faceDown === true && Array.isArray(known.cards) && known.cards.length);
        // dismissed cards are remembered only while the hand stays face-down in the same room
        const keep = show && state && state.roomCode === roomCode ? state.dismissed : new Map();
        state = show ? { roomCode, known, dismissed: keep } : null;
        watch(show);
        sync();
      },
      reset() { state = null; watch(false); clear(); },
      /** The page changed route: remove the overlay outside a game. */
      sync() { if (!inGame()) this.reset(); else sync(); },
      plan,
      arrange,
    };
  }

  const api = { plan, arrange, without, create, SECTION, SLOT };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else if (root.document) {
    const o = create(root.document, root, (root.RAUI && root.RAUI.CARD_BASE) || '');
    root.RAOverlay = o;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this);
