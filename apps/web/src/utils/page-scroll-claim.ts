const concedingScrolls = new Set<() => void>();

/**
 * Registers a scroll that gives the page up to a command that claims it:
 * `concede` ends that scroll. Returns the remover.
 */
export function subscribePageScrollClaim(concede: () => void): () => void {
  concedingScrolls.add(concede);
  return () => {
    concedingScrolls.delete(concede);
  };
}

/**
 * Called by a command before it scrolls the page itself. A scroll that
 * writes the page's position frame by frame, or one still waiting to start,
 * cannot see the command's scroll and would take the page back from it.
 */
export function claimPageScroll(): void {
  for (const concede of concedingScrolls) {
    concede();
  }
}
