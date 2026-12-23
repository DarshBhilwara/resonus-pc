/**
 * Looping motion for the desktop window, in CSS and with few steps.
 *
 * The app's own loops (reanimated) run a script and repaint the window 60 times
 * a second, and the window is painted without the graphics card (lib.rs says
 * why). A CSS animation with `steps()` only repaints when a step is due, costs
 * no script, and stops by itself on a screen that is not shown.
 */
let sheet: CSSStyleSheet | null = null;
const added = new Set<string>();

/** Adds a `@keyframes` rule once. */
export function keyframes(name: string, body: string): string {
  if (added.has(name) || typeof document === 'undefined') return name;
  if (!sheet) {
    const el = document.createElement('style');
    document.head.appendChild(el);
    sheet = el.sheet;
  }
  sheet?.insertRule(`@keyframes ${name} {${body}}`, sheet.cssRules.length);
  added.add(name);
  return name;
}
