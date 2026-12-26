/**
 * The card a reader is looking at, and where its top sat: when the code
 * lands, every card above it grows from its reserved height to its painted
 * one, and the page scrolls by that drift so the card stays put.
 */
export interface ScreenAnchor {
  readonly element: Element;
  readonly top: number;
  /** The page's scroll when the card was found. */
  readonly scrollY: number;
}

/**
 * The card at the reading line: the first, in document order, whose top sits
 * between the pinned stack's bottom and the viewport's. A card crossing that
 * line is held only when no card starts below it, because holding it lets its
 * own growth move the card the reader is on.
 */
export function findScreenAnchor(
  cards: Iterable<Element>,
  viewportHeight: number,
  scrollY: number,
  stackHeight: number,
): ScreenAnchor | undefined {
  let crossing: ScreenAnchor | undefined;
  for (const card of cards) {
    const rect = card.getBoundingClientRect();
    if (rect.top >= viewportHeight) {
      continue;
    }
    if (rect.top >= stackHeight) {
      return { element: card, top: rect.top, scrollY };
    }
    const crossesLine = crossing === undefined && rect.bottom > stackHeight;
    if (crossesLine) {
      crossing = { element: card, top: rect.top, scrollY };
    }
  }
  return crossing;
}

/**
 * What the reader's place hangs on: a panel row above the cards, or a card. A
 * row never grows by itself, so the one crossing the reading line is held even
 * with another row below it: a row added between the two moves only the lower.
 * A card starting in the upper half of the screen is what is being read, so it
 * is held over the rows above it, as is one once no row starts on screen.
 */
export function findReadingAnchor(
  rows: readonly Element[],
  cards: Iterable<Element>,
  viewportHeight: number,
  scrollY: number,
  stackHeight: number,
): ScreenAnchor | undefined {
  const visible = rows.flatMap((element) => {
    const { top, bottom } = element.getBoundingClientRect();
    const onScreen = bottom > stackHeight && top < viewportHeight;
    return onScreen ? [{ element, top, scrollY }] : [];
  });
  const card = findScreenAnchor(cards, viewportHeight, scrollY, stackHeight);
  const rowStarts = visible.some(({ top }) => top >= stackHeight);
  const cardStarts = card !== undefined && card.top >= stackHeight;
  const cardLeads = cardStarts && card.top < viewportHeight / 2;
  const holdsCard = cardLeads || (cardStarts && !rowStarts);
  return holdsCard ? card : (visible[0] ?? card);
}

/**
 * Whether the anchor still names the card on screen. A scroll that moved the
 * page since it was found (a jump whose scroll event has not fired yet) left
 * it stale, and holding it would undo the jump.
 */
export function isAnchorCurrent(
  anchor: ScreenAnchor,
  scrollY: number,
): boolean {
  return anchor.scrollY === scrollY;
}

/** How far the anchor moved since it was found; 0 once it left the document. */
export function readAnchorDrift(anchor: ScreenAnchor): number {
  if (!anchor.element.isConnected) {
    return 0;
  }
  return anchor.element.getBoundingClientRect().top - anchor.top;
}
