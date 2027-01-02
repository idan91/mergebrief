import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { LastReviewUnavailableReasons, ProductOperations } from "contract";
import { AccessLevels, GenerationStatuses } from "types";
import { cliCommandPaths } from "../scripts/command-paths";
import { ExitCodes } from "../src/exit";
import operationsMap from "../product-operations.map.json";
import { runCliOffline } from "./harness/offline";

const REPO_ROOT = fileURLToPath(new URL("../../..", import.meta.url));
const SKILL_DIR = join(REPO_ROOT, "skills", "mergebrief");

const skillText = readFileSync(join(SKILL_DIR, "SKILL.md"), "utf8");
const contractText = readFileSync(join(SKILL_DIR, "contract.md"), "utf8");
const fullText = `${skillText}\n${contractText}`;

const EXPECTED_OP_IDS = [
  "read-saved-items",
  "set-saved-item",
  "clear-saved-item",
  "read-shared-span",
  "read-pull",
  "read-brief",
  "read-brief-context",
  "read-review-session",
  "read-diff",
  "create-draft-comment",
  "update-draft-comment",
  "mark-chunk-read",
  "reclassify-group",
  "set-review-outcome",
  "read-conversation",
  "reply-to-comment",
  "resolve-thread",
  "unresolve-thread",
  "preview-review",
  "confirm-review",
  "read-review-attempt",
  "read-shared-reviews",
] as const;

// Named in prose but deliberately outside the preflight ring.
const PROSE_ONLY_IDS = ["generate-brief"] as const;
const ALL_EXPECTED_IDS = [...EXPECTED_OP_IDS, ...PROSE_ONLY_IDS];

/** Every `reason` `delta --json` can emit: the CLI's own three plus the API's. */
const DELTA_REASONS = [
  "no-checkpoint",
  "delta-not-generated",
  "unchanged",
  ...Object.values(LastReviewUnavailableReasons),
];

/** The reasons the contract's `"available":false` union line names. */
function readDeltaUnionReasons(text: string): string[] {
  const union = /"reason":((?:"[a-z-]+"\|?)+)/.exec(text)?.[1] ?? "";
  return [...union.matchAll(/"([a-z-]+)"/g)].map((match) => match[1] ?? "");
}

function collectRequiredIds(text: string): ReadonlySet<string> {
  const ids = new Set<string>();
  for (const match of text.matchAll(/--require\s+([a-z\s-]+?)`/g)) {
    for (const id of (match[1] ?? "").split(/\s+/).filter(Boolean)) {
      ids.add(id);
    }
  }
  return ids;
}

// `mergebrief a b|c` names the alternatives `a b` and `a c`; placeholders and
// flags end the path.
function collectInvocations(text: string): readonly string[] {
  const invocations: string[] = [];
  for (const match of text.matchAll(
    /`mergebrief ([a-z|<>-]+)(?: ((?!--)[a-z|<>-]+))?/g,
  )) {
    const first = match[1];
    if (first === undefined || first.startsWith("<")) {
      continue;
    }
    const second = match[2];
    for (const firstAlt of first.split("|")) {
      if (second === undefined || second.startsWith("<")) {
        invocations.push(firstAlt);
        continue;
      }
      for (const secondAlt of second.split("|")) {
        invocations.push(`${firstAlt} ${secondAlt}`);
      }
    }
  }
  return invocations;
}

/** Each flag a `mergebrief` invocation spells, with the command path it sits on. */
function collectInvocationFlags(
  text: string,
): readonly (readonly [readonly string[], string])[] {
  const flags: (readonly [readonly string[], string])[] = [];
  for (const match of text.matchAll(/`mergebrief ([^`]+)`/g)) {
    const tokens = (match[1] ?? "").split(/\s+/);
    const pathEnd = tokens.findIndex(
      (token) => token.startsWith("<") || token.startsWith("--"),
    );
    const path = tokens
      .slice(0, pathEnd === -1 ? tokens.length : pathEnd)
      .map((token) => token.split("|")[0] ?? token);
    for (const token of tokens.filter((candidate) =>
      candidate.startsWith("--"),
    )) {
      flags.push([path, token]);
    }
  }
  return flags;
}

/** One `## ` section of a skill file, heading to the next heading. */
function readSection(text: string, heading: string): string {
  const start = text.indexOf(`## ${heading}\n`);
  if (start === -1) {
    throw new Error(`the skill has no "${heading}" section`);
  }
  const next = text.indexOf("\n## ", start + 1);
  return text.slice(start, next === -1 ? undefined : next);
}

/** `a b|c <n>` names the command paths `a b` and `a c`; placeholders drop. */
function expandCommandSpan(span: string): readonly string[] {
  let paths = [""];
  for (const word of span.split(/\s+/)) {
    if (word.startsWith("<") || word.startsWith("-")) {
      continue;
    }
    const alternatives = word.split("|");
    paths = paths.flatMap((path) =>
      alternatives.map((alternative) => `${path} ${alternative}`.trim()),
    );
  }
  return paths;
}

/** The registered command paths a passage names in backticks. */
function collectNamedCommands(passage: string): readonly string[] {
  const registered = cliCommandPaths();
  const named = new Set<string>();
  for (const match of passage.matchAll(/`([^`]+)`/g)) {
    for (const path of expandCommandSpan(match[1] ?? "")) {
      if (registered.has(path)) {
        named.add(path);
      }
    }
  }
  return [...named].toSorted();
}

/** The commands whose mapped operation is an external-write row. */
function deriveExternalWriteCommands(): readonly string[] {
  const entries = new Map<string, object>(Object.entries(operationsMap));
  const commands = new Set<string>();
  for (const [id, row] of Object.entries(ProductOperations)) {
    const entry = entries.get(id);
    const external = row.classification === AccessLevels.EXTERNAL_WRITE;
    if (!external || entry === undefined || !("command" in entry)) {
      continue;
    }
    const command = String(entry.command).replace(/^mergebrief /, "");
    for (const path of expandCommandSpan(command)) {
      commands.add(path);
    }
  }
  return [...commands].toSorted();
}

/** The contract's sentence naming what needs an external-write token. */
function readExternalWriteSentence(): string {
  const section = readSection(contractText, "Human-only operations");
  const sentences = section.replace(/\s+/g, " ").split(/(?<=\.) /);
  return (
    sentences.find((sentence) => sentence.includes("external-write")) ?? ""
  );
}

describe("skill drift", () => {
  it("limits investigation to shared reads and a report", () => {
    const section = readSection(skillText, "Investigate this");
    expect(collectInvocations(section)).toEqual([
      "capabilities",
      "shared-span",
      "groups",
      "diff",
      "conversation",
    ]);
    expect(section).toContain("Stop after the report");
    expect(skillText).not.toContain("Do them freely");
  });

  it("every flag a skill invocation spells is one its command takes", async () => {
    const flags = collectInvocationFlags(fullText);
    expect(flags.length).toBeGreaterThan(0);

    for (const [path, flag] of flags) {
      const help = await runCliOffline([...path, "--help"]);
      const taken = help.out.match(/--[a-z][a-z-]*/g);
      expect(taken, `mergebrief ${path.join(" ")} ${flag}`).toContain(flag);
    }
  });

  it("the --require blocks name exactly the expected operation ids", () => {
    const found = collectRequiredIds(fullText);
    expect([...found].toSorted()).toEqual([...EXPECTED_OP_IDS].toSorted());
  });

  it("every expected operation id appears in the skill's prose", () => {
    for (const id of PROSE_ONLY_IDS) {
      expect(fullText.includes(id), `id "${id}"`).toBe(true);
    }
  });

  it("every expected operation id ships a command in the map", () => {
    const commandIds = new Set(
      Object.entries(operationsMap)
        .filter(([, entry]) => "command" in entry)
        .map(([id]) => id),
    );
    for (const id of ALL_EXPECTED_IDS) {
      expect(commandIds.has(id), `operation "${id}"`).toBe(true);
    }
  });

  it("every operation id the prose mentions is in the expected list", () => {
    const knownIds = new Set(Object.keys(operationsMap));
    const mentioned = [...fullText.matchAll(/`([a-z][a-z-]+)`/g)]
      .map((match) => match[1])
      .filter((token): token is string => token !== undefined)
      .filter((token) => knownIds.has(token));
    const expected = new Set<string>(ALL_EXPECTED_IDS);
    for (const id of new Set(mentioned)) {
      expect(expected.has(id), `prose names "${id}"`).toBe(true);
    }
  });

  it("the loop, the judgment and the handoff each cover the Product diff", () => {
    // Whitespace collapsed, so a re-wrapped sentence still reads as one.
    const loop = readSection(skillText, "The loop").replace(/\s+/g, " ");
    expect(loop).toContain("`productDiff`");
    expect(loop).toContain("Check it on every review");
    expect(readSection(skillText, "Judgment")).toContain("Product diff");
    expect(readSection(skillText, "Handoff")).toContain("Product diff");
  });

  it("the delta union names every reason the CLI emits, each with a move", () => {
    const union = readDeltaUnionReasons(contractText);

    expect(union.toSorted()).toEqual(DELTA_REASONS.toSorted());
    for (const reason of DELTA_REASONS) {
      expect(contractText).toMatch(
        new RegExp(`\`${reason}\` (review|poll|diff)`),
      );
    }
  });

  it("every `mergebrief` invocation in the skill is a registered command", () => {
    const paths = cliCommandPaths();
    const invocations = collectInvocations(fullText);
    expect(invocations.length).toBeGreaterThan(0);
    for (const invocation of invocations) {
      expect(
        paths.has(invocation),
        `invocation "mergebrief ${invocation}"`,
      ).toBe(true);
    }
  });

  it("both docs list exactly the commands an external-write row backs", () => {
    const derived = deriveExternalWriteCommands();
    expect(derived.length).toBeGreaterThan(0);

    const authority = readSection(skillText, "Authority");
    expect(collectNamedCommands(authority)).toEqual(derived);
    expect(collectNamedCommands(readExternalWriteSentence())).toEqual(derived);
  });

  it("step 3 gives a move for every generation status but succeeded", () => {
    const preflight = readSection(skillText, "Preflight");
    const step = preflight.slice(preflight.indexOf("\n3. "));

    const unnamed = Object.values(GenerationStatuses)
      .filter((status) => status !== GenerationStatuses.SUCCEEDED)
      .filter((status) => !step.includes(`\`${status}\``));
    expect(unnamed).toEqual([]);
  });

  it("the exit table lists exactly the CLI's exit codes", () => {
    const table = readSection(contractText, "Exit table");
    const codes = [...table.matchAll(/^\| (\d+) /gm)].map((match) =>
      Number(match[1]),
    );

    expect(codes).toEqual(Object.values(ExitCodes));
  });
});
