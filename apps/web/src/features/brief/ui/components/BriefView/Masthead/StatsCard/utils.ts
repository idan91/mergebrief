// Flex layout can round the two arrangements to opposite sides of a pixel.
const ROUNDING_ALLOWANCE_PX = 1;

// Each section centres its contents and receives the same share of free space.
// Add the current legend back so either layout measures the same budget.
export function fitsSplitList(
  legendHeight: number,
  spaceBelow: number,
  sectionCount: number,
  rowHeights: readonly number[],
  gap: number,
  vertical: boolean,
): boolean {
  const available = legendHeight + 2 * spaceBelow * sectionCount;
  const rows = rowHeights.reduce((sum, height) => sum + height, 0);
  // Keep one spare gap. At its intrinsic minimum the list must release the card.
  const required = rows + rowHeights.length * gap;
  const allowance = vertical ? ROUNDING_ALLOWANCE_PX : 0;
  return available + allowance >= required;
}
