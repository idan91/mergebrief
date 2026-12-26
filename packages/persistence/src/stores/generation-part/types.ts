import type { PartKey } from "brief-core";
import type { StoredGrouping } from "brief-core/types";
import type { ValueOf } from "types/utils";
import type { RunModel } from "types/generations";
import type { PullRequestRowId } from "../../types";
import type { GenerationPartBody } from "./schemas";

/** What a stored part holds: the grouping call's output, or one detail call's chunks. */
export const GenerationPartKinds = {
  GROUPING: "grouping",
  DETAIL: "detail",
} as const;
export type GenerationPartKind = ValueOf<typeof GenerationPartKinds>;

/** The brief span a run's parts belong to: the PR base and the head. */
export interface GenerationSpan {
  readonly pullRequestId: PullRequestRowId;
  readonly baseSha: string;
  readonly headSha: string;
}

/** A head whatever the base: a run writes parts under the base it fetched, which a reader of the head may not know. */
export type GenerationHead = Pick<GenerationSpan, "pullRequestId" | "headSha">;

export interface GenerationPartWriteInput extends GenerationSpan {
  readonly partKey: PartKey;
  /**
   * The part's body, validated with `GenerationPartBodySchema`. Typed
   * `unknown` because this is the boundary that refuses anything beyond
   * the grouping output or a detail call's attribution.
   */
  readonly body: unknown;
  /** What the writing run generates on; a rewrite replaces it with the body. */
  readonly runModel: RunModel;
}

export interface GenerationPartRow {
  readonly id: bigint;
  readonly partKey: PartKey;
  readonly body: GenerationPartBody;
  /** Absent on a part the previous release wrote, which recorded none. */
  readonly runModel?: RunModel;
  readonly createdAt: Date;
}

export interface GenerationPartStore {
  /** Upserts on the span and key; a foreign parent throws `ScopeViolationError` before any insert. */
  write(input: GenerationPartWriteInput): Promise<GenerationPartRow>;
  /** The span's parts, oldest first, bodies parsed; a stored body off its shape throws `InvalidArtifactBodyError`. */
  listForSpan(span: GenerationSpan): Promise<GenerationPartRow[]>;
  /** What wrote the span's grouping part, read without any body; `undefined` with no grouping part or none recorded on it. */
  readRunModel(span: GenerationSpan): Promise<RunModel | undefined>;
  /** The head's grouping; `undefined` with none stored, or with one per base, since nothing says which a run reads. */
  readGrouping(head: GenerationHead): Promise<StoredGrouping | undefined>;
  /** Every part of the span; answers how many went. */
  deleteForSpan(span: GenerationSpan): Promise<number>;
}
