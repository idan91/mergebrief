/** Resolves on the next animation frame; the Sidebar names a slide only a frame after it mounts. */
export function waitForFrame(): Promise<void> {
  return new Promise((resolve) => {
    window.requestAnimationFrame(() => resolve());
  });
}
