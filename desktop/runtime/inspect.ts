/**
 * A way to find out what is drawn where: Ctrl+Shift+D lists the elements under
 * the mouse (top first) to the terminal the app was started from, with their
 * size, colour and the nearest image. For tracking down a stray box in a
 * window that cannot open the web inspector.
 */
import { invoke } from '@tauri-apps/api/core';

let x = 0;
let y = 0;

function describe(el: Element): string {
  const r = el.getBoundingClientRect();
  const cs = getComputedStyle(el);
  const cls = (el.getAttribute('class') ?? '').split(/\s+/).slice(0, 4).join('.');
  const bg = cs.backgroundColor !== 'rgba(0, 0, 0, 0)' ? ` bg=${cs.backgroundColor}` : '';
  const img = cs.backgroundImage !== 'none' ? ` bgimg=${cs.backgroundImage.slice(0, 60)}` : '';
  const src = el instanceof HTMLImageElement ? ` src=${el.currentSrc.slice(0, 80)}` : '';
  const op = cs.opacity !== '1' ? ` opacity=${cs.opacity}` : '';
  const role = el.getAttribute('role') ?? el.getAttribute('aria-label') ?? '';
  return `${el.tagName.toLowerCase()}${cls ? '.' + cls : ''} ${Math.round(r.width)}x${Math.round(r.height)}@${Math.round(r.left)},${Math.round(r.top)} pos=${cs.position}${bg}${img}${src}${op}${role ? ` role=${role}` : ''}`;
}

export function installInspect() {
  window.addEventListener('mousemove', (e) => {
    x = e.clientX;
    y = e.clientY;
  });
  window.addEventListener(
    'keydown',
    (e) => {
      if (!(e.ctrlKey && e.shiftKey && e.key.toLowerCase() === 'd')) return;
      e.preventDefault();
      const els = document.elementsFromPoint(x, y).slice(0, 12);
      void invoke('debug_log', {
        msg: `inspect at ${x},${y} (window ${window.innerWidth}x${window.innerHeight}):\n` + els.map((el, i) => `  ${i}. ${describe(el)}`).join('\n'),
      });
    },
    true,
  );
}
