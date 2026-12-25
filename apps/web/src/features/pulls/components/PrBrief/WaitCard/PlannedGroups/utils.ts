function anchorsScroll(): boolean {
  return (
    typeof CSS !== "undefined" &&
    typeof CSS.supports === "function" &&
    CSS.supports("overflow-anchor", "auto")
  );
}

/**
 * A section arriving above the viewport pushes down the diff a reader is
 * already in. Most browsers move the scroll with it; the rest need the move.
 */
export function holdReadingPosition(section: HTMLElement | null): void {
  if (section === null || anchorsScroll()) {
    return;
  }

  const { top, height } = section.getBoundingClientRect();
  const gap = Number.parseFloat(getComputedStyle(section).marginBlockStart);
  if (top < 0) {
    window.scrollBy({ top: height + gap, behavior: "instant" });
  }
}
