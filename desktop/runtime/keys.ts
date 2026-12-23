/** A key press as the text the hotkeys are kept in ("Ctrl+Alt+P"). No imports,
 *  so it can be tested. */

type Press = { key: string; code: string; ctrlKey: boolean; altKey: boolean; shiftKey: boolean; metaKey: boolean };

const NAMED: Record<string, string> = {
  ' ': 'Space',
  ArrowUp: 'Up',
  ArrowDown: 'Down',
  ArrowLeft: 'Left',
  ArrowRight: 'Right',
  Insert: 'Insert',
  Delete: 'Delete',
  Home: 'Home',
  End: 'End',
  PageUp: 'PageUp',
  PageDown: 'PageDown',
};

/** Null while only modifiers are down, or for a key that cannot be had. A key
 *  on its own is refused too (bar F1 to F24): it would be gone from every
 *  other program. */
export function comboOf(e: Press): string | null {
  const fn = /^F([1-9]|1\d|2[0-4])$/.test(e.key);
  const letter = /^Key([A-Z])$/.exec(e.code)?.[1];
  const digit = /^(?:Digit|Numpad)(\d)$/.exec(e.code)?.[1];
  const key = fn
    ? e.key
    : (NAMED[e.key] ?? (/^[a-z]$/i.test(e.key) ? e.key.toUpperCase() : (letter ?? digit ?? null)));
  if (!key || (!fn && !e.ctrlKey && !e.altKey && !e.metaKey)) return null;
  return [e.ctrlKey && 'Ctrl', e.metaKey && 'Meta', e.altKey && 'Alt', e.shiftKey && 'Shift', key]
    .filter(Boolean)
    .join('+');
}
