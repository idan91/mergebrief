import { JobVersions, type ExplanationJobPayload } from "types/jobs";
import { z } from "zod/v4";

export const ExplanationJobSchema = z.strictObject({
  version: z.literal(JobVersions.EXPLANATION),
  attempt_id: z
    .string()
    .regex(/^[1-9]\d{0,18}$/)
    .transform(BigInt)
    .pipe(z.int64().positive()),
});

const contractPin: ExplanationJobPayload extends z.input<
  typeof ExplanationJobSchema
>
  ? true
  : never = true;
void contractPin;
