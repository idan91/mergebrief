import { createHash } from "node:crypto";
import { HUNK_HEADER, parseUnifiedDiffPatch } from "brief-core/chunk-layout";
import {
  EXPLANATION_FILTER_SHA256,
  EXPLANATION_PROMPT_SHA256,
} from "brief-core/explanation-answer";
import {
  ExplanationModes,
  type ExplanationPolicy,
} from "brief-core/explanation-policy";
import { ExplanationViewStates, type ExplanationResult } from "contract";
import { Providers, Efforts } from "types/generator-config";
import { DiffSides } from "types/comments";
import {
  ExplanationChangeTypes,
  ExplanationVisualChanges,
  ExplanationVisualKinds,
  PassageKinds,
  type ExplanationAnswer,
  type ExplanationOutcome,
  type ExplanationPassage,
  type ExplanationTerm,
} from "types/explanation";
import { DiffLineKinds } from "types/diff-lines";
import { FIXTURE_BASE_SHA, FIXTURE_REV2_HEAD } from "./ids";
import patches from "./briefs/mergebrief-e2e-fixture-1_2_22222222.diffs.json" with { type: "json" };

const ROUTE = {
  provider: Providers.ANTHROPIC,
  model: "claude-sonnet-4-5",
  effort: Efforts.MEDIUM,
};
const HEADER = "apps/web/src/features/brief/components/Header/Header.tsx";
const TITLE_LINE = 75;
type SavedResult = Omit<
  ExplanationResult,
  | "id"
  | "baseSha"
  | "headSha"
  | "headIndex"
  | "current"
  | "generatedAt"
  | "briefDigest"
>;
const DIFF = patches.map(({ patch }) => patch).join("\n");

function readTitlePassage(): ExplanationPassage {
  const header = patches.find(({ file }) => file === HEADER);
  if (!header) {
    throw new Error("Missing Header diff");
  }
  const rows = parseUnifiedDiffPatch(header.patch);
  const added = rows.find(
    (row) => row.kind === DiffLineKinds.ADD && row.newLine === TITLE_LINE,
  );
  if (!added) {
    throw new Error("Missing title addition");
  }
  const lines = DIFF.split("\n");
  const match = "+" + added.content;
  const index = lines.indexOf(match);
  if (index < 0 || lines.lastIndexOf(match) !== index) {
    throw new Error("Expected one title addition in the revision diff");
  }
  const id = index + 1;
  const hunk = lines
    .slice(0, id)
    .filter((line) => HUNK_HEADER.test(line)).length;
  return {
    kind: PassageKinds.CODE,
    side: DiffSides.NEW,
    path: HEADER,
    ref: FIXTURE_REV2_HEAD,
    hunk,
    startId: id,
    endId: id,
    startLine: TITLE_LINE,
    endLine: TITLE_LINE,
    lines: [added.content],
  };
}

export const TITLE_OUTCOME = {
  id: "1",
  title: "The pull request title becomes a heading",
  explanation: "Heading navigation now reaches the title at level one.",
  how: "The header renders the title as an h1 instead of a plain span.",
  visual: {
    kind: ExplanationVisualKinds.CASES,
    caption: "A screen reader on the pull request page",
    rows: [
      {
        label: "Next heading",
        before: "Skips the title",
        after: "Reaches the title",
      },
      {
        label: "Reading in order",
        before: "Reads the title",
        after: "Reads the title",
      },
    ],
  },
  first: readTitlePassage(),
  related: [],
  gaps: [],
} satisfies ExplanationOutcome;

export const TITLE_TERM = {
  term: "Heading navigation",
  meaning: "Moving from heading to heading.",
} satisfies ExplanationTerm;

export const ANSWER = {
  headline: "Reviewers can find the title by heading.",
  summary: "",
  type: ExplanationChangeTypes.FEATURE,
  area: "The pull request page, where a reviewer reads one change",
  why: "Screen reader users could not jump to the title.",
  check: {
    text: "The page keeps one level-one heading.",
    outcomeId: TITLE_OUTCOME.id,
  },
  terms: [TITLE_TERM],
  flow: {
    caption: "How a screen reader reaches the title",
    paths: [
      {
        steps: [
          { label: "Open the pull request" },
          {
            label: "Ask for the next heading",
            branch: {
              when: "An older page",
              steps: [{ label: "The title is skipped" }],
            },
          },
          {
            label: "Land on the title",
            detail: "Level one",
            change: ExplanationVisualChanges.ADDED,
          },
        ],
      },
    ],
  },
  outcomes: [TITLE_OUTCOME],
  smaller: [
    {
      title: "The title keeps its style",
      text: "The heading uses the class the plain text had.",
      passage: { ...TITLE_OUTCOME.first, label: "Title class" },
    },
  ],
} satisfies ExplanationAnswer;

export function buildDisplayPolicy(repoId: number): ExplanationPolicy {
  return {
    mode: ExplanationModes.ON_DEMAND,
    allRepositories: false,
    repositories: [String(repoId)],
    route: ROUTE,
  };
}

function hashText(text: string) {
  return createHash("sha256").update(text).digest("hex");
}

export function buildSavedResult(): SavedResult {
  const source = {
    kind: "request",
    reference: "request",
    version: "v1",
    observedAt: new Date().toISOString(),
  };
  return {
    ...ROUTE,
    mergeBaseSha: FIXTURE_BASE_SHA,
    packetDigest: hashText(DIFF),
    configurationDigest: hashText(JSON.stringify(ROUTE)),
    promptDigest: EXPLANATION_PROMPT_SHA256,
    filterDigest: EXPLANATION_FILTER_SHA256,
    sources: [source],
    answer: ANSWER,
  };
}

export interface CurrentView {
  readonly state: typeof ExplanationViewStates.CURRENT;
  readonly enabled: boolean;
  readonly canRequest: boolean;
  readonly result: ExplanationResult;
}

/** What the API answers while the fixture's explanation is the current one. */
export function buildCurrentView(generatedAt: string): CurrentView {
  const result: ExplanationResult = {
    ...buildSavedResult(),
    id: "15",
    baseSha: FIXTURE_BASE_SHA,
    headSha: FIXTURE_REV2_HEAD,
    headIndex: 2,
    briefDigest: "digest",
    current: true,
    generatedAt,
  };
  return {
    state: ExplanationViewStates.CURRENT,
    enabled: true,
    canRequest: true,
    result,
  };
}
