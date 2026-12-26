import { RequestBounds, type SetReviewPlanBody } from "contract";
import { ReviewPlanTargetKinds } from "types/reviews";
import { z } from "zod/v4";
import { CliError, ExitCodes } from "../../exit";
import { isExplanationId } from "../explanation/ids";

const MAX_GROUP_ID_LENGTH = 256;

function createParser<Value>(schema: z.ZodType<Value>, message: string) {
  return (raw: string): Value => {
    const parsed = schema.safeParse(raw);
    if (!parsed.success) {
      throw new CliError(ExitCodes.USAGE, message);
    }
    return parsed.data;
  };
}

export const parseSavedId = createParser(
  z.uuid(),
  "saved item id must be a UUID",
);
export const parseExpectedVersion = createParser(
  z
    .string()
    .regex(/^[1-9]\d*$/)
    .transform(Number)
    .pipe(z.int().positive()),
  "--expected-version must be a positive integer",
);
export const parseGroup = createParser(
  z.string().max(MAX_GROUP_ID_LENGTH).regex(/\S/),
  `--group must name a change group (up to ${MAX_GROUP_ID_LENGTH} characters)`,
);

const explanationId = z.string().refine(isExplanationId);
const outcomeIds = z.tuple([explanationId, explanationId]);

export function parseOutcome(raw: string, previous?: string): string {
  const ids = outcomeIds.safeParse(raw.split(":"));
  if (previous !== undefined || !ids.success) {
    throw new CliError(
      ExitCodes.USAGE,
      "pass one --outcome <resultId>:<outcomeId> with positive decimal IDs",
    );
  }
  return raw;
}

export const parseNote = createParser(
  z.string().trim().min(1).max(RequestBounds.REVIEW_PLAN_WORDING),
  `--note accepts up to ${RequestBounds.REVIEW_PLAN_WORDING} characters`,
);

export interface SetSavedOptions {
  readonly note?: string;
  readonly group?: string;
  readonly outcome?: string;
  readonly expectedVersion?: number;
}

export function buildSetBody(options: SetSavedOptions): SetReviewPlanBody {
  const { note, group, outcome, expectedVersion } = options;
  const wording = note === undefined ? {} : { wording: note };
  const creating = expectedVersion === undefined;
  const hasGroup = group !== undefined;
  const hasOutcome = outcome !== undefined;
  if (creating && hasGroup && !hasOutcome) {
    return {
      ...wording,
      target: { kind: ReviewPlanTargetKinds.QUESTION, id: group },
    };
  }
  if (creating && hasOutcome && !hasGroup) {
    return {
      ...wording,
      target: { kind: ReviewPlanTargetKinds.OUTCOME, id: outcome },
    };
  }
  if (!creating && !hasGroup && !hasOutcome) {
    return { ...wording, expectedVersion };
  }
  throw new CliError(
    ExitCodes.USAGE,
    "pass exactly one of --group, --outcome or --expected-version",
  );
}
