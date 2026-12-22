import {
  normalizeLineBreaks,
  sanitizeUntrustedText,
} from "../../generation/untrusted-text";
import { PrimaryTicketStatuses, type IntentItem } from "../../types";
import { truncateText } from "../truncate-text";
import { removeUnreadableText } from "./safety";
import {
  GoalStatuses,
  type CombinedRequestText,
  type GoalStatus,
  type RequestIntent,
} from "./types";

const REQUEST_LIMITS = {
  TITLE: 300,
  DESCRIPTION: 6_000,
  GOAL: 300,
  GOALS: 16,
} as const;

/**
 * Text the author, a ticket or a model wrote, made safe to show. Secrets go
 * before the cut, so a cut can never leave half of one.
 */
function cleanText(text: string, max: number): string {
  const lines = normalizeLineBreaks(text.toWellFormed());
  const safe = sanitizeUntrustedText(removeUnreadableText(lines));
  return truncateText(safe.trim(), max);
}

function describeGoals(intent: RequestIntent) {
  const opposed = intent.deviations.filter((item) => !item.acknowledged);
  const reversed = intent.deviations.filter((item) => item.acknowledged);
  const buckets: readonly (readonly [GoalStatus, readonly IntentItem[]])[] = [
    [GoalStatuses.MET, intent.accomplished],
    [GoalStatuses.MISSING, intent.statedButMissing],
    [GoalStatuses.OPPOSED, opposed],
    [GoalStatuses.REVERSED, reversed],
    [GoalStatuses.MASKED, intent.maskedFixes],
    [GoalStatuses.UNSTATED, intent.doneButUnstated],
  ];
  const goals = buckets.flatMap(([status, items]) =>
    items.map(({ intent: goal, quote }) => ({ status, goal, quote })),
  );
  return goals
    .slice(0, REQUEST_LIMITS.GOALS)
    .map(({ status, goal, quote }) => ({
      status,
      goal: cleanText(goal, REQUEST_LIMITS.GOAL),
      quote: cleanText(quote, REQUEST_LIMITS.GOAL),
    }));
}

function describeTicket({ primaryTicket, alignment }: RequestIntent) {
  if (primaryTicket?.status !== PrimaryTicketStatuses.READ) {
    return undefined;
  }
  return {
    title: cleanText(primaryTicket.title, REQUEST_LIMITS.TITLE),
    goal: cleanText(alignment?.goal ?? "", REQUEST_LIMITS.GOAL),
  };
}

/**
 * What the pull request says about itself, one labelled line per value. JSON
 * keeps each value on its line, so no text can open a patch row of its own.
 */
export function renderRequest(request: CombinedRequestText): string {
  const { title, description, intent } = request;
  const values: (readonly [string, unknown])[] = [
    ["Title", cleanText(title, REQUEST_LIMITS.TITLE)],
    ["Description", cleanText(description, REQUEST_LIMITS.DESCRIPTION)],
  ];
  const ticket = intent && describeTicket(intent);
  if (ticket) {
    values.push(["Ticket", ticket]);
  }
  const goals = intent ? describeGoals(intent) : [];
  if (goals.length) {
    values.push(["Goals", goals]);
  }

  const lines = values.map(
    ([label, value]) => `${label}: ${JSON.stringify(value)}`,
  );
  return lines.join("\n");
}
