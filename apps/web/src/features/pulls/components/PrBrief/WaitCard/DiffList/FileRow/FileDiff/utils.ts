/**
 * Reserves a diff's measured height when it mounts on screen. The browser
 * draws such a diff a frame late; held at its row estimate for that frame,
 * it would move every file under it once its real height landed. A diff that
 * mounts off screen keeps the estimate, which costs no layout.
 */
export function reserveOnScreenHeight(scroller: HTMLElement | null): void {
  if (scroller === null) {
    return;
  }
  const table = scroller.firstElementChild;
  if (table === null) {
    return;
  }
  const { top, bottom } = scroller.getBoundingClientRect();
  const onScreen = top < window.innerHeight && bottom > 0;
  if (!onScreen) {
    return;
  }

  const { height } = table.getBoundingClientRect();
  // `FileDiff.module.scss` reads the property by this name.
  scroller.style.setProperty(
    "--file-diff-reserved-size",
    `${String(height)}px`,
  );
}
