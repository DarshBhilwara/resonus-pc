/**
 * Sideways scrolling for a mouse. The app was made for a touch screen: its chip
 * rows and carousels scroll sideways by dragging, and a mouse wheel only goes
 * up and down. Two things make them reachable:
 *
 * - The wheel scrolls a sideways row when nothing around it can scroll up or
 *   down (a settings page that fits the window), so the wheel is not taken from
 *   a page that does scroll. Shift + wheel always works, as it does in browsers.
 * - A row can be dragged with the mouse, as it is with a finger.
 */

function scrollable(el: HTMLElement, axis: 'x' | 'y'): boolean {
  const cs = getComputedStyle(el);
  if (axis === 'x') return /(auto|scroll)/.test(cs.overflowX) && el.scrollWidth > el.clientWidth + 1;
  return /(auto|scroll)/.test(cs.overflowY) && el.scrollHeight > el.clientHeight + 1;
}

/** Nearest ancestor (or the element) that can scroll sideways. */
function sidewaysScroller(from: EventTarget | null): HTMLElement | null {
  let el = from instanceof HTMLElement ? from : null;
  while (el && el !== document.body) {
    if (scrollable(el, 'x')) return el;
    el = el.parentElement;
  }
  return null;
}

/** Whether something around `from` can still scroll up or down in this direction. */
function canScrollVertically(from: HTMLElement, dir: number): boolean {
  let el: HTMLElement | null = from;
  while (el && el !== document.body) {
    if (scrollable(el, 'y')) {
      const room = dir > 0 ? el.scrollHeight - el.clientHeight - el.scrollTop : el.scrollTop;
      if (room > 1) return true;
    }
    el = el.parentElement;
  }
  return false;
}

export function installSidewaysScroll() {
  window.addEventListener(
    'wheel',
    (e) => {
      if (e.ctrlKey || e.shiftKey || Math.abs(e.deltaX) >= Math.abs(e.deltaY)) return;
      const row = sidewaysScroller(e.target);
      if (!row || canScrollVertically(row, e.deltaY)) return;
      const before = row.scrollLeft;
      row.scrollLeft += e.deltaY;
      if (row.scrollLeft !== before) e.preventDefault();
    },
    { passive: false },
  );

  // Dragging with the mouse. A drag that moved is not a click: the click that
  // ends it is swallowed.
  let drag: { row: HTMLElement; x: number; left: number; moved: boolean } | null = null;
  window.addEventListener(
    'pointerdown',
    (e) => {
      if (e.pointerType !== 'mouse' || e.button !== 0) return;
      const row = sidewaysScroller(e.target);
      if (row) drag = { row, x: e.clientX, left: row.scrollLeft, moved: false };
    },
    true,
  );
  window.addEventListener(
    'pointermove',
    (e) => {
      if (!drag) return;
      if ((e.buttons & 1) === 0) {
        drag = null;
        return;
      }
      const dx = e.clientX - drag.x;
      if (!drag.moved && Math.abs(dx) < 6) return;
      drag.moved = true;
      drag.row.scrollLeft = drag.left - dx;
    },
    true,
  );
  const end = () => {
    if (drag?.moved) {
      const swallow = (ev: Event) => {
        ev.stopPropagation();
        ev.preventDefault();
      };
      window.addEventListener('click', swallow, { capture: true, once: true });
      setTimeout(() => window.removeEventListener('click', swallow, true), 0);
    }
    drag = null;
  };
  window.addEventListener('pointerup', end, true);
  window.addEventListener('pointercancel', end, true);
}
