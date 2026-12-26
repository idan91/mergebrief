import { RequestBounds, type SetReviewPlanBody } from "contract";
import { ReviewPlanChoices, ReviewPlanTargetKinds } from "types/reviews";
import { z } from "zod/v4";
import { CliError, ExitCodes } from "../../exit";

const MAX_QUESTION_ID_LENGTH = 256;

function createParser<Value>(schema: z.ZodType<Value>, message: string) {
  return (raw: string): Value => {
    const parsed = schema.safeParse(raw);
    if (!parsed.success) {
      throw new CliError(ExitCodes.USAGE, message);
    }
    return parsed.data;
  };
}

export const parseSpanRef = createParser(
  z.string().regex(/\S/),
  "--base and --head must name a brief",
);
export const parsePlanId = createParser(z.uuid(), "plan id must be a UUID");
export const parseExpectedVersion = createParser(
  z
    .string()
    .regex(/^[1-9]\d*$/)
    .transform(Number)
    .pipe(z.int().positive()),
  "--expected-version must be a positive integer",
);
export const parseQuestion = createParser(
  z.string().max(MAX_QUESTION_ID_LENGTH).regex(/\S/),
  `--question must name a change group (up to ${MAX_QUESTION_ID_LENGTH} characters)`,
);
export const parseWording = createParser(
  z.string().trim().min(1).max(RequestBounds.REVIEW_PLAN_WORDING),
  `--wording accepts up to ${RequestBounds.REVIEW_PLAN_WORDING} characters`,
);
export const PLAN_CHOICES = Object.values(ReviewPlanChoices).join(" | ");
export const parseChoice = createParser(
  z.enum(ReviewPlanChoices),
  `--choice must be one of ${PLAN_CHOICES}`,
);

export interface SetPlanOptions extends Pick<
  SetReviewPlanBody,
  "choice" | "wording"
> {
  readonly question?: string;
  readonly expectedVersion?: number;
}

export function buildSetPlanBody(options: SetPlanOptions): SetReviewPlanBody {
  const { choice, wording, question, expectedVersion } = options;
  const decision = wording === undefined ? { choice } : { choice, wording };
  if (question !== undefined && expectedVersion === undefined) {
    return {
      ...decision,
      target: { kind: ReviewPlanTargetKinds.QUESTION, id: question },
    };
  }
  if (expectedVersion !== undefined && question === undefined) {
    return { ...decision, expectedVersion };
  }
  throw new CliError(
    ExitCodes.USAGE,
    "pass either --question to create or --expected-version to update",
  );
}
