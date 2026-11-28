/*
 * RiftAtlas Stats - opponent hand overlay.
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

  function create(doc, win, cardBase) {
    let state = null; // { roomCode, known }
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
      return el;
    }

    function clear() {
      for (const el of doc.querySelectorAll('[' + MARK + ']')) el.remove();
    }

    function sync() {
      queued = false;
      const section = state && inGame() ? doc.querySelector(SECTION) : null;
      if (!section) { clear(); return; }
      const slots = [...section.querySelectorAll(SLOT)]
        .map((el) => ({ el, left: el.getBoundingClientRect().left }))
        .sort((a, b) => a.left - b.left)
        .map((o) => ({ el: o.el, faceDown: (() => { const i = imgOf(o.el); return !!i && !CARD_ART.test(i.src); })() }));
      const wanted = plan(state.known, slots);
      const layer = section.closest('[data-player-layer]');
      const rot = layer ? win.getComputedStyle(layer).rotate : 'none';
      const counter = /deg$/.test(rot) ? -parseFloat(rot) : 0; // the opponent's side is drawn turned around; cards must read upright
      let art = null;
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
        state = show ? { roomCode, known } : null;
        watch(show);
        sync();
      },
      reset() { state = null; watch(false); clear(); },
      /** The page changed route: remove the overlay outside a game. */
      sync() { if (!inGame()) this.reset(); else sync(); },
      plan,
    };
  }

  const api = { plan, create, SECTION, SLOT };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else if (root.document) {
    const o = create(root.document, root, (root.RAUI && root.RAUI.CARD_BASE) || '');
    root.RAOverlay = o;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this);
