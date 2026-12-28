import type { Result, ValueOf } from "types/utils";
import type { ExplanationChangeType } from "types/explanation";
import type { PatchRow } from "../../diff/patch-rows";
import type { ChangeGroup, IntentCheck } from "../../types";

interface ExplanationRefs {
  readonly baseSha: string;
  readonly mergeBaseSha: string;
  readonly headSha: string;
}

/** How the patch relates to one goal, as the brief's intent check read it. */
export const GoalStatuses = {
  MET: "met",
  MISSING: "missing",
  OPPOSED: "opposed",
  REVERSED: "reversed-on-purpose",
  MASKED: "claimed-not-fixed",
  UNSTATED: "not-stated",
} as const;
export type GoalStatus = ValueOf<typeof GoalStatuses>;

export type RequestIntent = Pick<
  IntentCheck,
  | "accomplished"
  | "statedButMissing"
  | "doneButUnstated"
  | "deviations"
  | "maskedFixes"
  | "primaryTicket"
  | "alignment"
>;

/** What one change group of the brief does. */
export interface RequestGroup extends Pick<ChangeGroup, "title" | "summary"> {
  /** The files it changes. The packet does not show them; absent when unknown. */
  readonly files?: readonly string[] | undefined;
}

/** What the pull request and its ticket say, as the stored brief holds it. */
export interface ExplanationRequestText {
  readonly title: string;
  readonly description: string;
  /** `owner/name`: a link in the description to a picture in it counts as a picture. */
  readonly repo: string;
  readonly intent?: RequestIntent | undefined;
  /** In the order the brief page lists them. */
  readonly groups?: readonly RequestGroup[] | undefined;
}

/** A product term and what the repository's own guide says it means. */
export interface GuideTerm {
  readonly term: string;
  readonly meaning: string;
}

/** A generated file by its new path, with the changed lines the brief counted in it. */
export interface ShortenedPatch {
  readonly path: string;
  readonly added: number;
  readonly removed: number;
}

export interface ExplanationPacketInput
  extends ExplanationRefs, ExplanationRequestText {
  readonly prompt: string;
  /** The text of the repository's guides, from the base commit. */
  readonly guides: readonly string[];
  /** Only a successful checked comparison of these refs can assert completeness. */
  readonly complete: boolean;
  readonly expectedFileCount: number;
  readonly additions: number;
  readonly deletions: number;
  readonly diff: string;
  /** Files to name without their rows. One whose counts differ from the patch keeps them. */
  readonly shortened?: readonly ShortenedPatch[] | undefined;
}

/** Only supply a meter for an enforceable route. Both bounds include uncached tokens. */
export interface ExplanationInputMeter {
  readonly enforcesInputLimit: boolean;
  /** Every input token outside the packet, including provider instructions. */
  readonly framingTokens: number;
  /** The wire size before rounding. A meter without it already counts single bytes. */
  measureBytes?(packet: string): number;
  measurePacket(packet: string): number | undefined;
}

export interface PacketSourceRow extends Readonly<Omit<PatchRow, "patchLine">> {
  readonly oldPath: string;
  readonly newPath: string;
}

/** What a reader misses when a packet goes unexplained. */
export interface PacketCoverage {
  /** Listed groups first, then any that did not fit. Two groups may share a title. */
  readonly groups: readonly RequestGroup[];
  /** Without this count every group was listed. */
  readonly listed?: number;
  /** A path can belong to another group outside this request. */
  readonly sharedPaths?: ReadonlySet<string>;
  /** Every file it shows, by its new path. */
  readonly files: readonly string[];
}

export interface ExplanationPacket extends ExplanationRefs {
  /** Global one-based IDs. Only source rows have entries. */
  readonly sourceMap: ReadonlyMap<number, PacketSourceRow>;
  readonly packet: string;
  /** The Media keys of the pictures the packet lists, in its order. */
  readonly pictures: readonly string[];
  /** The paths of the files whose rows the packet leaves out. */
  readonly shortened: readonly string[];
  /** The numbers of the change groups the title is about. None when it is too vague to say. */
  readonly titleChanges: readonly number[];
  /** The kind of change the title names; absent, the reply says. */
  readonly type?: ExplanationChangeType;
  readonly covers: PacketCoverage;
  readonly digest: string;
  readonly inputTokens: number;
}

/** One packet when the pull request fits in it, or its parts in reading order. */
export interface ExplanationPackets {
  readonly packets: readonly ExplanationPacket[];
  /** Parts with no quotable line and groups that no part could list. */
  readonly unread: readonly PacketCoverage[];
  /** What the pull request says about itself, for the call that joins the parts. */
  readonly requestText: string;
  /** One request could not hold it whole. Also true when naming a file without its rows left a single packet. */
  readonly isSplit: boolean;
}

export const PacketFailures = {
  PROMPT_MISMATCH: "prompt-mismatch",
  UNSAFE_INPUT: "unsafe-input",
  TOO_LARGE: "too-large",
  INVALID_COMPARISON: "invalid-comparison",
  /** Nothing in the comparison is a line of a file: only renames, modes, binaries or links. */
  NO_SOURCE_ROWS: "no-source-rows",
  UNMEASURABLE: "unmeasurable",
} as const;
export type PacketFailure = ValueOf<typeof PacketFailures>;
export type ExplanationPacketResult = Result<ExplanationPacket, PacketFailure>;
export type ExplanationPacketsResult = Result<
  ExplanationPackets,
  PacketFailure
>;
