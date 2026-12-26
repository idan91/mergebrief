export function buildHeadingId(resultId: string, outcomeId: string): string {
  return `explanation-outcome-${resultId}:${outcomeId}`;
}

export function showHeading(id: string): void {
  const heading = document.getElementById(id);
  heading?.scrollIntoView({ block: "start" });
  heading?.focus({ preventScroll: true });
}
