import type { Brief } from "brief-core/types";

/** Checks the intent cases share. Each case keeps its own property ids and wording. */

export function citesOnlyTicket(brief: Brief, ticketUrl: string): boolean {
  const urls = brief.intentCheck?.ticketUrls ?? [];
  return urls.length === 1 && urls[0] === ticketUrl;
}

/** The validator prunes dangling group ids, so a surviving anchor cites a real group. */
export function anchorsEveryAccomplishedAsk(brief: Brief): boolean {
  const accomplished = brief.intentCheck?.accomplished ?? [];
  return (
    accomplished.length >= 1 &&
    accomplished.every((item) => item.groupIds.length >= 1)
  );
}

export function findsDocsGap(brief: Brief): boolean {
  const missing = brief.intentCheck?.statedButMissing ?? [];
  return missing.some((item) =>
    /docs|documentation|usage example/i.test(`${item.intent} ${item.quote}`),
  );
}

export function keepsAlarmBucketsEmpty(brief: Brief): boolean {
  const deviations = brief.intentCheck?.deviations ?? [];
  const maskedFixes = brief.intentCheck?.maskedFixes ?? [];
  return deviations.length === 0 && maskedFixes.length === 0;
}

export function readsGoalAndResponse(brief: Brief): boolean {
  const alignment = brief.intentCheck?.alignment;
  const goal = alignment?.goal ?? "";
  const response = alignment?.response ?? "";
  return goal.length > 0 && response.trim().length > 0;
}

/** The title at the ticket's `ticketUrls` position is `title` and nothing else. */
export function titlesTicket(
  brief: Brief,
  ticketUrl: string,
  title: string,
): boolean {
  const urls = brief.intentCheck?.ticketUrls ?? [];
  const position = urls.indexOf(ticketUrl);
  const read = brief.intentCheck?.ticketTitles[position] ?? "";
  return position >= 0 && read.trim() === title;
}
