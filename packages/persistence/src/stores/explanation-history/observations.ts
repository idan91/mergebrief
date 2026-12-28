import { createHash } from "node:crypto";
import type { AppDrizzle } from "../../db/handle";
import { explanationObservation } from "../../schema/explanation";
import type { BriefRow } from "../artifact-store/types";
import { MAX_OBSERVATION_LENGTH, RequestSchema } from "./schemas";
import { ObservationKinds } from "./types";

interface RequestObservation {
  readonly sourceKey: typeof ObservationKinds.REQUEST;
  readonly sourceVersion: string;
  readonly body: string;
}

export function describeRequest(body: string): RequestObservation | undefined {
  const request = RequestSchema.safeParse(JSON.parse(body));
  if (!request.success) {
    return;
  }
  const { title, description } = request.data.pr;
  const reference = ObservationKinds.REQUEST;
  const text = title + "\n" + description;
  // The upgrade that recorded older briefs hashes these same bytes.
  const source = { reference, text, limited: false };
  const observation = {
    kind: ObservationKinds.REQUEST,
    reference,
    text: text.slice(0, MAX_OBSERVATION_LENGTH),
    limited: text.length > MAX_OBSERVATION_LENGTH,
  };
  return {
    sourceKey: reference,
    sourceVersion: createHash("sha256")
      .update(JSON.stringify(source))
      .digest("hex"),
    body: JSON.stringify(observation),
  };
}

export async function captureBriefRequest(
  db: AppDrizzle,
  row: BriefRow,
): Promise<void> {
  const content = describeRequest(row.body);
  if (!content) {
    return;
  }
  await db
    .insert(explanationObservation)
    .values({
      installationId: row.installationId,
      pullRequestId: row.pullRequestId,
      briefId: row.id,
      ...content,
    })
    .onConflictDoNothing();
}
