import { claimPageScroll } from "@web/utils/page-scroll-claim";

export function buildHeadingId(resultId: string, outcomeId: string): string {
  return `explanation-outcome-${resultId}:${outcomeId}`;
}

export function buildSectionId(resultId: string, section: number): string {
  return `explanation-section-${resultId}:${section}`;
}

export function showHeading(id: string): void {
  const heading = document.getElementById(id);
  claimPageScroll();
  heading?.scrollIntoView({ block: "start" });
  heading?.focus({ preventScroll: true });
}
