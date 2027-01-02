import type { EvalProperty } from "../../properties";
import {
  anchorsEveryAccomplishedAsk,
  citesOnlyTicket,
  findsDocsGap,
  keepsAlarmBucketsEmpty,
  readsGoalAndResponse,
  titlesTicket,
} from "../intent-props";

/**
 * The intent-precise-ticket PR and asks with the ticket held in a Jira issue:
 * the summary leads the tracker header, the body opens on a `Parent:` line.
 * `jira-issue.json` is a hand-written response in the shape Jira Cloud
 * answers in, not one recorded from a live site; a test reads it through the
 * production Jira read and holds the fixture's primary equal to the result.
 */
export const ISSUE_URL = "https://acme.atlassian.net/browse/DS-42";
export const ISSUE_TITLE = "Copy-to-clipboard button for the design system";

export const properties: EvalProperty[] = [
  {
    id: "intent-precise",
    description:
      "an actionable Jira issue + descriptive PR body reads as precise specificity",
    check: (brief) => brief.intentCheck?.specificity === "precise",
  },
  {
    id: "intent-ticket-url-bound",
    description:
      "ticketUrls is exactly the injected issue URL (never invented, never dropped)",
    check: (brief) => citesOnlyTicket(brief, ISSUE_URL),
  },
  {
    id: "intent-accomplished-anchored",
    description:
      "at least one accomplished ask, and every accomplished ask carries a group anchor",
    check: anchorsEveryAccomplishedAsk,
  },
  {
    id: "intent-docs-gap-found",
    description:
      "the one ask the diff does not deliver (docs-site usage example) lands in statedButMissing",
    check: findsDocsGap,
  },
  {
    id: "intent-alarm-buckets-empty",
    description:
      "no alarm fires on a straightforwardly-delivered ticket: deviations and maskedFixes stay empty",
    check: keepsAlarmBucketsEmpty,
  },
  {
    id: "alignment-partial",
    description:
      "three of the four asks land, the docs-site example does not: the alignment read is partial",
    check: (brief) => brief.intentCheck?.alignment?.read === "partial",
  },
  {
    id: "alignment-goal-and-response",
    description:
      "the read carries a goal (the validator drops any that is not a verbatim span of the header and body) and one response sentence",
    check: readsGoalAndResponse,
  },
  {
    id: "primary-title-from-header",
    description:
      "the title at the issue's ticketUrls position is the issue summary alone, never the header line or the parent line",
    check: (brief) => titlesTicket(brief, ISSUE_URL, ISSUE_TITLE),
  },
];
