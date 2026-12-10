/**
 * WebKitGTK sometimes leaves a patch of the page unpainted after a re-layout
 * (the scaled previews in the settings after a tab change): it shows until
 * something makes the window redraw, which a screenshot does. So the page is
 * made to redraw itself shortly after every click or key, once the change has
 * settled, by a one-frame change in opacity of the whole page.
 */
let timer: ReturnType<typeof setTimeout>[] = [];

function nudge() {
  const el = document.documentElement;
  el.style.opacity = '0.999';
  requestAnimationFrame(() => {
    el.style.opacity = '';
  });
}

function schedule() {
  timer.forEach(clearTimeout);
  // The tab's own animation takes a few hundred ms: once while it runs, and
  // again after it has ended.
  timer = [80, 350, 800].map((ms) => setTimeout(nudge, ms));
}

export function installRepaint() {
  window.addEventListener('pointerup', schedule, true);
  window.addEventListener('keyup', schedule, true);
}
