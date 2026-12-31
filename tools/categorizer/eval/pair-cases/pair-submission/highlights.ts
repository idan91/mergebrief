/** Frozen, authored current answer. Only the earlier Checkpoint includes redaction. */
export const submissionFields = [
  {
    point: "p0",
    field: "explanation",
    text: "The health response includes the process ID. Uptime still starts at process launch.",
    visible: true,
  },
  {
    point: "p1",
    field: "title",
    text: "Query tokens can be redacted",
    visible: false,
  },
  {
    point: "p1",
    field: "how",
    text: "The helper replaces token values before the next ampersand.",
    visible: false,
  },
] as const;

export const submissionTargets = [
  {
    point: "p0",
    field: "explanation",
    quote: "The health response includes the process ID.",
    scope: "inline",
  },
  {
    point: "p1",
    field: "title",
    quote: "Query tokens can be redacted",
    scope: "outcome",
  },
] as const;
