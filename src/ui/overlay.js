/*
 * RiftAtlas Stats+ - opponent hand overlay.
 *
 * When the opponent has shown their hand and then hidden it again, the cards they were known to hold are drawn face-up
 * on top of their face-down hand cards, one per slot, exactly where the site draws them (each overlay is a child of the
 * site's own hand slot, so it follows the fan, tilt and animation). It is shown only while the hand is face-down: once
 * they reveal it again the site shows the real cards itself and the overlay is removed.
 *
 * When he holds fewer face-down cards than we know of (a card recycled into his deck is not identified by the game), the
 * known cards that do not fit on a slot are listed under his floating energy / power panel, to be removed with a button
 * once the user knows what left.
 *
 * Event driven: the known hand arrives from the page hook (set), the board is watched with a MutationObserver that
 * exists only while there is something to show, and every change is coalesced into one sync per batch of mutations.
 * The list follows its anchor through a ResizeObserver and the window's resize event, also only while shown.
 * Nothing is polled, and nothing is drawn when the hand is not face-down.
 */
(function (root) {
  'use strict';

  const SECTION = '[data-zone-owner="opponent"][data-drop-zone-root="hand"]'; // the site's own markers for the opponent's hand
  const SLOT = '.handFanSlot';
  const MARK = 'data-ra-overlay';
  const CARD_ART = /\/riftbound\/cards\//; // a face-up card; hand backs are cosmetics
  const FLOATING = /^\s*floating\s*$/i; // the label of the energy / power panel the list hangs under
  const LIST_WIDTH = 200;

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
   * The slots, plus the known cards that do not fit on them. He holds `down` face-down cards; if we know of more than that,
   * at least (known - down) of the known cards have left without the game saying which, so those extra cards are returned
   * as a list ("known, not shown"). Returns { plan, extra: [{ code, name }] }. With no face-down cards at all there is no
   * hand to compare with and nothing is listed.
   */
  function arrange(known, slots) {
    const down = slots.filter((s) => s.faceDown).length;
    const cards = known && known.faceDown === true && Array.isArray(known.cards) ? known.cards : [];
    const extra = down > 0 ? cards.slice(down).map((c) => ({ code: c[0], name: c[1] })) : [];
    return { plan: plan(known, slots), extra };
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
    '.handFanSlot:hover [data-ra-dismiss],[data-ra-dismiss]:focus-visible{opacity:1;pointer-events:auto}' +
    '[data-ra-list] [data-ra-item] button{opacity:0;transition:opacity .12s ease-out}' +
    '[data-ra-list] [data-ra-item]:hover button,[data-ra-list] [data-ra-item] button:focus-visible{opacity:1}';
  const X_ICON = '<svg width="14" height="14" viewBox="0 0 14 14" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M3 3l8 8M11 3l-8 8"/></svg>';

  function create(doc, win, cardBase) {
    let state = null; // { roomCode, known, dismissed: Map(name -> copies) }
    let observer = null;
    let sizeObserver = null;
    let sized = null; // the element the list is positioned from, watched by sizeObserver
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
    const artOf = (card, art) => art.get(card.name) || (card.code ? cardBase + card.code + '.webp' : null);

    function build(card, art, counter) {
      const el = doc.createElement('div');
      el.setAttribute(MARK, '');
      el.dataset.card = card.name + '|' + (card.code || '');
      el.title = card.name + ' (shown earlier)';
      el.style.cssText = 'position:absolute;inset:0;pointer-events:none;overflow:hidden;border-radius:inherit;z-index:5;background:#0b1626;' +
        'box-shadow:inset 0 0 0 2px rgba(255,231,183,.9),0 0 14px rgba(255,231,183,.35)';
      const inner = doc.createElement('div');
      inner.style.cssText = 'position:absolute;inset:0;' + (counter ? `transform:rotate(${counter}deg)` : '');
      const name = doc.createElement('div'); // shown only if the art cannot be loaded
      name.textContent = card.name;
      name.style.cssText = 'position:absolute;inset:0;display:flex;align-items:center;justify-content:center;padding:6px;text-align:center;font:600 12px sans-serif;color:#ffe7b7';
      inner.appendChild(name);
      const src = artOf(card, art);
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
      follow(null);
    }

    /** The element the list hangs under: his floating energy / power panel, found by its label; else his hand section. */
    function anchorOf(section) {
      const layer = section.closest('[data-player-layer]');
      if (layer) {
        const w = doc.createTreeWalker(layer, 4 /* SHOW_TEXT */);
        for (let n = w.nextNode(); n; n = w.nextNode()) {
          if (FLOATING.test(n.nodeValue) && n.parentElement) return n.parentElement.parentElement || n.parentElement;
        }
      }
      return section;
    }

    /**
     * The list is not inside the site's rotated board, so it is placed from the anchor's on-screen box: under it, with its right
     * edge on the anchor's, growing to the left where the board is empty (the deck pile sits to the right of the panel).
     */
    function place(list, anchor) {
      const r = anchor.getBoundingClientRect();
      list.style.width = LIST_WIDTH + 'px';
      list.style.left = Math.max(0, r.right - LIST_WIDTH) + 'px';
      list.style.top = r.bottom + 4 + 'px';
    }

    /** Keep the list on its anchor when the layout changes without the DOM changing (resize). Only while a list exists. */
    function follow(anchor) {
      if (anchor === sized) return;
      if (sizeObserver) { sizeObserver.disconnect(); sizeObserver = null; }
      win.removeEventListener('resize', onResize);
      sized = anchor;
      if (!anchor) return;
      if (win.ResizeObserver) { sizeObserver = new win.ResizeObserver(onResize); sizeObserver.observe(anchor); }
      win.addEventListener('resize', onResize);
    }
    function onResize() {
      const list = doc.querySelector('[data-ra-list]');
      if (list && sized) place(list, sized);
    }

    /** The known cards that do not fit on his hand. */
    function renderList(section, extra, art) {
      const have = doc.querySelector('[data-ra-list]');
      if (!extra.length) { if (have) have.remove(); follow(null); return; }
      const anchor = anchorOf(section);
      const key = extra.map((c) => c.name + '|' + (c.code || '')).join(';');
      if (have && have.dataset.key === key) { place(have, anchor); follow(anchor); return; }
      if (have) have.remove();
      const list = doc.createElement('div');
      list.setAttribute(MARK, '');
      list.setAttribute('data-ra-list', '');
      list.dataset.key = key;
      list.style.cssText = 'position:fixed;z-index:2147483000;box-sizing:border-box;padding:6px;background:rgba(7,16,28,.92);border:1px solid rgba(255,231,183,.55);border-radius:2px;' +
        'box-shadow:0 6px 18px rgba(0,0,0,.5);font:12px sans-serif;color:#f2f5f7';
      const head = doc.createElement('div');
      head.textContent = 'Known, not shown (' + extra.length + ')';
      head.title = 'He holds fewer cards than were known. At least this many of the known cards have left his hand; one of the cards drawn on his hand may be one of these.';
      head.style.cssText = 'font:700 10.5px sans-serif;letter-spacing:.06em;text-transform:uppercase;color:#ffe7b7;margin-bottom:4px';
      list.appendChild(head);
      for (const c of extra) {
        const row = doc.createElement('div');
        row.setAttribute('data-ra-item', '');
        row.title = c.name;
        row.style.cssText = 'display:flex;align-items:center;gap:6px;padding:2px 0;min-width:0';
        const src = artOf(c, art);
        if (src) {
          const img = doc.createElement('img');
          img.alt = '';
          img.style.cssText = 'width:20px;height:28px;object-fit:cover;border-radius:1px;flex:none';
          img.addEventListener('error', () => img.remove());
          img.src = src;
          row.appendChild(img);
        }
        const name = doc.createElement('span');
        name.textContent = c.name;
        name.style.cssText = 'flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap';
        row.appendChild(name);
        const btn = doc.createElement('button');
        btn.type = 'button';
        btn.setAttribute('aria-label', 'Not in his hand: ' + c.name);
        btn.title = 'Not in his hand';
        btn.style.cssText = 'flex:none;display:inline-flex;align-items:center;justify-content:center;width:20px;height:20px;padding:0;background:none;border:0;color:#c9d6e4;cursor:pointer';
        btn.innerHTML = X_ICON;
        btn.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); dismiss(c.name); });
        row.appendChild(btn);
        list.appendChild(row);
      }
      place(list, anchor);
      (doc.body || doc.documentElement).appendChild(list);
      follow(anchor);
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
      const wanted = view.plan;
      const layer = section.closest('[data-player-layer]');
      const rot = layer ? win.getComputedStyle(layer).rotate : 'none';
      const counter = /deg$/.test(rot) ? -parseFloat(rot) : 0; // the opponent's side is drawn turned around; cards must read upright
      let art = null;
      const artNow = () => art || (art = artMap());
      slots.forEach((s, i) => {
        const host = s.el.firstElementChild || s.el;
        const have = host.querySelector(':scope > [' + MARK + ']');
        const card = wanted[i];
        if (!card) { if (have) have.remove(); return; }
        const id = card.name + '|' + (card.code || '');
        if (have && have.dataset.card === id) return;
        if (have) have.remove();
        if (win.getComputedStyle(host).position === 'static') host.style.position = 'relative';
        host.appendChild(build(card, artNow(), counter));
      });
      renderList(section, view.extra, view.extra.length ? artNow() : null);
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
