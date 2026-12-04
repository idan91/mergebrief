/** One printable character, as a letter or symbol key writes it; an arrow's glyph and a named key are not one. */
const CHARACTER_KEY = /^[!-~]$/;

/**
 * Whether a binding goes quiet with the letter and symbol shortcuts off: its
 * last key is a letter or a symbol, with Shift or without. Esc, Enter and the
 * arrows are named keys and always answer.
 */
export function isCharacterShortcut(keys: readonly string[]): boolean {
  const last = keys.at(-1);
  return last !== undefined && CHARACTER_KEY.test(last);
}
