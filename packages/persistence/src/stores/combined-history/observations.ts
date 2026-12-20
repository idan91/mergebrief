import { createHash } from "node:crypto";
import { and, eq } from "drizzle-orm";
import type { AppDrizzle, Tx } from "../../db/handle";
import { brief } from "../../schema/brief";
import { combinedObservation } from "../../schema/combined";
import { assertPullRequestInScope, type RowScope } from "../scope";
import type { BriefRow } from "../artifact-store/types";
import { MAX_OBSERVATION_LENGTH, RequestSchema } from "./schemas";
import {
  ObservationKinds,
  type DiscussionObservation,
  type ObservationSpan,
  type ObservationKind,
} from "./types";

const MAX_SOURCES = 100;

function shapeObservation(
  source: DiscussionObservation,
  kind: ObservationKind,
) {
  const { reference, text } = source;
  const limited = source.limited || text.length > MAX_OBSERVATION_LENGTH;
  const body = {
    kind,
    reference,
    author: source.author,
    url: source.url,
    text: text.slice(0, MAX_OBSERVATION_LENGTH),
    limited,
  };
  const sourceVersion = createHash("sha256")
    .update(JSON.stringify(source))
    .digest("hex");
  return { sourceKey: reference, sourceVersion, body: JSON.stringify(body) };
}

export function describeRequest(body: string) {
  const request = RequestSchema.safeParse(JSON.parse(body));
  if (!request.success) {
    return;
  }
  const { title, description } = request.data.pr;
  const source = {
    reference: ObservationKinds.REQUEST,
    text: title + "\n" + description,
    limited: false,
  };
  return shapeObservation(source, ObservationKinds.REQUEST);
}

export async function captureBriefRequest(
  tx: Tx,
  row: BriefRow,
): Promise<void> {
  const content = describeRequest(row.body);
  if (!content) {
    return;
  }
  await tx
    .insert(combinedObservation)
    .values({
      installationId: row.installationId,
      pullRequestId: row.pullRequestId,
      briefId: row.id,
      ...content,
    })
    .onConflictDoNothing();
}

export async function observeDiscussion(
  db: AppDrizzle,
  scope: RowScope,
  span: ObservationSpan,
  sources: readonly DiscussionObservation[],
): Promise<void> {
  if (!sources.length) {
    return;
  }
  const selected = sources.slice(0, MAX_SOURCES);
  await db.transaction(async (tx) => {
    const { pullRequestId } = span;
    await assertPullRequestInScope(tx, scope, pullRequestId);
    const scoped = scope.matchesChild(
      brief.installationId,
      brief.pullRequestId,
    );
    const [row] = await tx
      .select({ id: brief.id })
      .from(brief)
      .where(
        and(
          scoped,
          eq(brief.pullRequestId, pullRequestId),
          eq(brief.baseSha, span.baseSha),
          eq(brief.headSha, span.headSha),
        ),
      );
    if (!row) {
      return;
    }
    const entries = selected.map((source) => ({
      installationId: scope.installationId,
      pullRequestId,
      briefId: row.id,
      ...shapeObservation(
        {
          ...source,
          limited: source.limited || selected.length < sources.length,
        },
        ObservationKinds.DISCUSSION,
      ),
    }));
    await tx.insert(combinedObservation).values(entries).onConflictDoNothing();
  });
}
