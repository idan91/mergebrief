const MS_PER_SECOND = 1000;

const CLOSED_DIALOG_SELECTOR = "[inert]";

/**
 * Gives whatever `selector` matches a CSS exit of `exitMs`, which jsdom
 * otherwise reports as none; every closed dialog unless told otherwise.
 */
export function stubExitTransition(
  exitMs: number,
  selector = CLOSED_DIALOG_SELECTOR,
): HTMLStyleElement {
  const style = document.createElement("style");
  style.textContent = `${selector} { transition-duration: ${exitMs / MS_PER_SECOND}s; }`;
  document.head.append(style);
  return style;
}
