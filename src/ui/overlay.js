/*
 * RiftAtlas Stats+ - opponent hand overlay.
 *
 * When the opponent has shown their hand and then hidden it again, the cards they were known to hold are drawn face-up
 * on top of their face-down hand cards, one per slot, exactly where the site draws them (each overlay is a child of the
 * site's own hand slot, so it follows the fan, tilt and animation). It is shown only while the hand is face-down: once
 * they reveal it again the site shows the real cards itself and the overlay is removed.
 *
 * Known cards that cannot honestly sit on a slot are behind a small "Known, not shown" button under his floating energy / power
 * panel. Clicking it opens a list of them (clicking it again, or Escape, closes it), so the list may cover the board: the player
 * asked for it. They go there when he holds fewer cards than we know of (a card recycled into his deck is not identified by the
 * game), or all of them when so many cards left anonymously that they are probably gone (known.presence). The list is plain text
 * in the page's own style; hovering a name shows the card. Remove an entry with its button once you know what left.
 * Every size is relative (the site's own scale variables, rem, vh/vw) so it follows the window; no pixel constants.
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
   * The slots, plus the known cards that are not shown on them, as a list.
   *  - He holds `down` face-down cards; if we know of more than that, at least (known - down) of the known cards have left
   *    without the game saying which, so the cards beyond the slots are listed ('surplus').
   *  - known.presence is the chance that each known card is still in his hand (anonymous removals lower it, see plays.js). At or
   *    below one half they are more likely gone than not, so none of them may sit on a slot as if it were there: all are listed
   *    ('unlikely'). Interchangeable cards cannot be ranked, so it is all or none.
   * With no face-down cards at all there is no hand to compare with and nothing is listed.
   * Returns { plan, extra: [{ code, name }], reason: 'surplus' | 'unlikely' | null, inHand }.
   */
  function arrange(known, slots) {
    const down = slots.filter((s) => s.faceDown).length;
    const cards = known && known.faceDown === true && Array.isArray(known.cards) ? known.cards : [];
    const presence = known && typeof known.presence === 'number' ? known.presence : 1;
    const all = cards.map((c) => ({ code: c[0], name: c[1] }));
    if (down > 0 && cards.length && presence <= 0.5) return { plan: slots.map(() => null), extra: all, reason: 'unlikely', inHand: down };
    const extra = down > 0 ? all.slice(down) : [];
    return { plan: plan(known, slots), extra, reason: extra.length ? 'surplus' : null, inHand: down };
  }

  /** The known hand without the cards the user dismissed (name -> how many copies), keeping the original order. */
  function without(known, dismissed) {
    if (!known || !Array.isArray(known.cards) || !dismissed || !dismissed.size) return known;
    const left = new Map(dismissed);
    return { ...known, cards: known.cards.filter((c) => { const k = left.get(c[1]) || 0; if (k > 0) left.set(c[1], k - 1); return k === 0; }) };
  }

  const STYLE_ID = 'ra-overlay-style';
  // The dismiss button is hidden until the pointer is over the card (the slot the overlay sits on), like the site's own card buttons.
  // Everything uses the site's own tokens (--font-ui, --color-*, --card-width, --board-*-size) with relative fallbacks.
  const STYLE = [
    '[data-ra-dismiss]{opacity:0;pointer-events:none;transition:opacity .12s ease-out}',
    '.handFanSlot:hover [data-ra-dismiss],[data-ra-dismiss]:focus-visible{opacity:1;pointer-events:auto}',
    '[data-ra-chip]{position:fixed;z-index:2147483000;transform:translateX(-100%);display:inline-flex;align-items:center;gap:.55em;padding:.28em .6em;cursor:pointer;',
    ' font:600 var(--board-floating-label-size,.68rem) var(--font-ui,"Segoe UI",sans-serif);letter-spacing:.06em;text-transform:uppercase;color:var(--color-text-soft,#bfd5e3);',
    ' background:color-mix(in srgb,var(--color-bg-accent,#182334) 92%,transparent);border:1px solid var(--color-border,#8496b86b);border-radius:var(--card-radius-main,.3rem)}',
    '[data-ra-chip]:hover,[data-ra-chip][aria-expanded=true]{color:var(--color-text-main,#f2f5f7);border-color:var(--color-text-soft,#bfd5e3)}',
    '[data-ra-chip] b{font-weight:600;color:var(--color-text-main,#f2f5f7)}',
    '[data-ra-chip] svg{width:.7em;height:.7em;flex:none;transition:transform .12s ease-out}',
    '[data-ra-chip][aria-expanded=true] svg{transform:rotate(180deg)}',
    '[data-ra-list]{position:fixed;z-index:2147483000;box-sizing:border-box;display:flex;flex-direction:column;transform:translateX(-100%);',
    ' width:calc(var(--card-width,6.15rem) * 2.4);padding:.5em .55em;color:var(--color-text-main,#f2f5f7);font-family:var(--font-ui,"Segoe UI",sans-serif);',
    ' background:color-mix(in srgb,var(--color-bg-accent,#182334) 94%,transparent);border:1px solid var(--color-border,#8496b86b);',
    ' border-radius:var(--card-radius-main,.3rem);box-shadow:0 .5rem 1.4rem rgba(0,0,0,.45);backdrop-filter:blur(.3rem)}',
    '[data-ra-list] .ra-head{display:flex;justify-content:space-between;gap:.5em;font-size:var(--board-floating-label-size,.68rem);font-weight:600;letter-spacing:.06em;text-transform:uppercase;color:var(--color-text-dim,#8ea7ba)}',
    '[data-ra-list] .ra-head b{color:var(--color-text-main,#f2f5f7);font-weight:600}',
    '[data-ra-list] .ra-sub{margin-top:.15em;font-size:var(--board-micro-label-size,.6rem);color:var(--color-text-dim,#8ea7ba);line-height:1.3}',
    '[data-ra-list] .ra-items{min-height:0;margin-top:.4em;overflow-y:auto;overscroll-behavior:contain;scrollbar-width:thin;scrollbar-color:var(--color-border,#8496b86b) transparent}',
    '[data-ra-item]{display:flex;align-items:center;gap:.4em;padding:.22em .3em;border-radius:calc(var(--card-radius-main,.3rem) * .7);font-size:var(--board-floating-value-size,.85rem);cursor:default}',
    '[data-ra-item]:hover{background:color-mix(in srgb,var(--color-text-main,#f2f5f7) 9%,transparent)}',
    '[data-ra-item] .ra-name{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:var(--color-text-soft,#bfd5e3)}',
    '[data-ra-item]:hover .ra-name{color:var(--color-text-main,#f2f5f7)}',
    '[data-ra-item] .ra-n{flex:none;color:var(--color-text-dim,#8ea7ba)}',
    '[data-ra-item] button{flex:none;display:inline-flex;align-items:center;justify-content:center;width:1.4em;height:1.4em;padding:0;border:0;background:none;color:var(--color-text-dim,#8ea7ba);cursor:pointer;opacity:0;transition:opacity .12s ease-out}',
    '[data-ra-item]:hover button,[data-ra-item] button:focus-visible{opacity:1}',
    '[data-ra-item] button:hover{color:var(--color-text-main,#f2f5f7)}',
    '[data-ra-preview]{position:fixed;z-index:2147483001;pointer-events:none;overflow:hidden;width:calc(var(--card-width,6.15rem) * 2.3);aspect-ratio:744/1039;',
    ' transform:translateX(-100%);border-radius:var(--card-radius-main,.3rem);box-shadow:0 .6rem 1.6rem rgba(0,0,0,.55);background:var(--color-bg-accent,#182334)}',
    '[data-ra-preview] img{display:block;width:100%;height:100%;object-fit:cover}',
  ].join('');
  const X_ICON = '<svg width="60%" height="60%" viewBox="0 0 14 14" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M3 3l8 8M11 3l-8 8"/></svg>';

  function create(doc, win, cardBase) {
    let state = null; // { roomCode, known, dismissed: Map(name -> copies) }
    let observer = null;
    let sizeObserver = null;
    let sized = null; // the element the button and list are positioned from, watched by sizeObserver
    let listOpen = false; // the list behind the button is open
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
        'box-shadow:inset 0 0 0 max(1px,.13rem) rgba(255,231,183,.9),0 0 .9rem rgba(255,231,183,.35)';
      const inner = doc.createElement('div');
      inner.style.cssText = 'position:absolute;inset:0;' + (counter ? `transform:rotate(${counter}deg)` : '');
      const name = doc.createElement('div'); // shown only if the art cannot be loaded
      name.textContent = card.name;
      name.style.cssText = 'position:absolute;inset:0;display:flex;align-items:center;justify-content:center;padding:.4em;text-align:center;font:600 var(--card-title-size,.75rem) var(--font-ui,sans-serif);color:#ffe7b7';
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
      btn.style.cssText = 'position:absolute;top:.4rem;left:50%;width:1.9rem;height:1.9rem;margin-left:-0.95rem;display:inline-flex;align-items:center;justify-content:center;z-index:2;cursor:pointer;' +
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

    /** The box around the text actually drawn inside an element (its boxes may be wider than their text). */
    function textBox(el) {
      let left = Infinity, right = -Infinity, top = Infinity, bottom = -Infinity;
      const w = doc.createTreeWalker(el, 4 /* SHOW_TEXT */);
      for (let n = w.nextNode(); n; n = w.nextNode()) {
        if (!n.nodeValue.trim()) continue;
        const rg = doc.createRange();
        rg.selectNodeContents(n);
        for (const b of rg.getClientRects()) {
          if (b.width <= 0) continue;
          left = Math.min(left, b.left); right = Math.max(right, b.right); top = Math.min(top, b.top); bottom = Math.max(bottom, b.bottom);
        }
      }
      return right > left ? { left, right, top, bottom, width: right - left } : null;
    }

    /**
     * Neither the button nor the list is inside the site's rotated board, so they are placed from on-screen boxes. The button hangs
     * under the anchor's text with its right edge on the text's (the deck pile sits right next to the panel); the list opens under
     * the button the same way, and may cover the board since the player opened it. Its height is capped by the site's card height
     * and the window, and it scrolls inside that.
     */
    function place(chip, list, anchor) {
      const r = textBox(anchor) || anchor.getBoundingClientRect();
      const rem = parseFloat(win.getComputedStyle(doc.documentElement).fontSize) || 16;
      chip.style.left = r.right + 'px';
      chip.style.top = r.bottom + rem * 0.3 + 'px';
      if (!list) return;
      const c = chip.getBoundingClientRect();
      const top = c.bottom + rem * 0.3;
      list.style.left = r.right + 'px';
      list.style.top = top + 'px';
      list.style.maxHeight = 'min(calc(var(--card-height, 8.57rem) * 2.6), calc(100vh - ' + top + 'px - 1rem))';
    }

    /** Keep them on their anchor when the layout changes without the DOM changing (resize). Only while they exist. */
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
      const chip = doc.querySelector('[data-ra-chip]');
      if (chip && sized) place(chip, doc.querySelector('[data-ra-list]'), sized);
    }

    function setOpen(on) {
      if (listOpen === on) return;
      listOpen = on;
      if (on) doc.addEventListener('keydown', onKey, true); else doc.removeEventListener('keydown', onKey, true);
    }
    function onKey(e) {
      if (e.key === 'Escape' && listOpen) { setOpen(false); sync(); }
    }

    /** The card, shown to the left of the list beside the entry the pointer is on. */
    function showPreview(item, list, src) {
      hidePreview();
      if (!src) return;
      const pv = doc.createElement('div');
      pv.setAttribute(MARK, '');
      pv.setAttribute('data-ra-preview', '');
      const img = doc.createElement('img');
      img.alt = '';
      img.addEventListener('error', () => pv.remove());
      img.src = src;
      pv.appendChild(img);
      const lr = list.getBoundingClientRect();
      const ir = item.getBoundingClientRect();
      pv.style.left = 'calc(' + lr.left + 'px - .5rem)';
      pv.style.top = ir.top + 'px';
      (doc.body || doc.documentElement).appendChild(pv);
      // keep it inside the window: slide up by however much sticks out at the bottom
      const over = pv.getBoundingClientRect().bottom - (win.innerHeight - (parseFloat(win.getComputedStyle(doc.documentElement).fontSize) || 16) * 0.5);
      if (over > 0) pv.style.top = Math.max(0, ir.top - over) + 'px';
    }
    function hidePreview() {
      for (const el of doc.querySelectorAll('[data-ra-preview]')) el.remove();
    }

    const CHEVRON = '<svg viewBox="0 0 10 6" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M1 1l4 4 4-4"/></svg>';

    /** The "Known, not shown" button, and the list it opens (copies of one card are one entry). */
    function renderList(section, view, art) {
      const extra = view.extra;
      let chip = doc.querySelector('[data-ra-chip]');
      let list = doc.querySelector('[data-ra-list]');
      if (!extra.length) {
        if (chip) chip.remove();
        if (list) list.remove();
        hidePreview(); setOpen(false); follow(null);
        return;
      }
      const anchor = anchorOf(section);
      if (!chip) {
        chip = doc.createElement('button');
        chip.type = 'button';
        chip.setAttribute(MARK, '');
        chip.setAttribute('data-ra-chip', '');
        chip.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); setOpen(!listOpen); sync(); });
        (doc.body || doc.documentElement).appendChild(chip);
      }
      chip.setAttribute('aria-expanded', listOpen ? 'true' : 'false');
      chip.title = view.reason === 'unlikely'
        ? 'Cards left his hand without being shown and new ones came in, so these known cards are more likely gone than not. Click to ' + (listOpen ? 'close' : 'open') + ' the list.'
        : 'He holds fewer cards than were known, so at least ' + extra.length + ' of the known cards have left his hand. Click to ' + (listOpen ? 'close' : 'open') + ' the list.';
      const label = 'Known, not shown';
      if (chip.dataset.label !== label + extra.length) {
        chip.dataset.label = label + extra.length;
        chip.innerHTML = '<span></span><b></b>' + CHEVRON;
        chip.firstChild.textContent = label;
        chip.children[1].textContent = String(extra.length);
      }
      if (!listOpen) {
        if (list) list.remove();
        hidePreview();
        place(chip, null, anchor);
        follow(anchor);
        return;
      }
      const key = view.reason + '#' + view.inHand + '#' + extra.map((c) => c.name + '|' + (c.code || '')).join(';');
      if (list && list.dataset.key === key) { place(chip, list, anchor); follow(anchor); return; }
      const scroll = list ? (list.querySelector('.ra-items') || {}).scrollTop || 0 : 0; // a removal keeps the place in the list
      if (list) list.remove();
      hidePreview();
      const groups = [];
      for (const c of extra) {
        const g = groups.find((x) => x.name === c.name);
        if (g) g.count++; else groups.push({ ...c, count: 1 });
      }
      list = doc.createElement('div');
      list.setAttribute(MARK, '');
      list.setAttribute('data-ra-list', '');
      list.dataset.key = key;
      const head = doc.createElement('div');
      head.className = 'ra-head';
      head.innerHTML = '<span>Known, not shown</span><b></b>';
      head.lastChild.textContent = String(extra.length);
      list.appendChild(head);
      const sub = doc.createElement('div');
      sub.className = 'ra-sub';
      sub.textContent = view.reason === 'unlikely'
        ? 'Probably no longer in his hand: cards left without being shown and new ones came in. Hover a name to see the card, press the cross when you know it is gone.'
        : view.inHand + ' in his hand, ' + (view.inHand + extra.length) + ' known. Hover a name to see the card, press the cross when you know it is gone.';
      list.appendChild(sub);
      const items = doc.createElement('div');
      items.className = 'ra-items';
      for (const g of groups) {
        const row = doc.createElement('div');
        row.setAttribute('data-ra-item', '');
        const name = doc.createElement('span');
        name.className = 'ra-name';
        name.textContent = g.name;
        row.appendChild(name);
        if (g.count > 1) {
          const n = doc.createElement('span');
          n.className = 'ra-n';
          n.textContent = '\u00d7' + g.count;
          row.appendChild(n);
        }
        const btn = doc.createElement('button');
        btn.type = 'button';
        btn.setAttribute('aria-label', 'Not in his hand: ' + g.name);
        btn.title = 'Not in his hand';
        btn.innerHTML = X_ICON;
        btn.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); hidePreview(); dismiss(g.name); });
        row.appendChild(btn);
        row.addEventListener('mouseenter', () => showPreview(row, list, artOf(g, art)));
        row.addEventListener('mouseleave', hidePreview);
        items.appendChild(row);
      }
      list.appendChild(items);
      (doc.body || doc.documentElement).appendChild(list);
      place(chip, list, anchor);
      items.scrollTop = scroll;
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
      renderList(section, view, view.extra.length ? artNow() : null);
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
      reset() { state = null; watch(false); clear(); setOpen(false); },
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
