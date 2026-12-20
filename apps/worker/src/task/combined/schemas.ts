import { JobVersions, type CombinedJobPayload } from "types/jobs";
import { z } from "zod/v4";

export const CombinedJobSchema = z.strictObject({
  version: z.literal(JobVersions.COMBINED),
  attempt_id: z
    .string()
    .regex(/^[1-9]\d{0,18}$/)
    .transform(BigInt)
    .pipe(z.int64().positive()),
});

const contractPin: CombinedJobPayload extends z.input<typeof CombinedJobSchema>
  ? true
  : never = true;
void contractPin;
