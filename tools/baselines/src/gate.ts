import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { Result } from "types/utils";
import {
  BOUNDARY_RECORDS_PATH,
  LINT_CONFIG_PATH,
  ROOT_MANIFEST_PATH,
  SUPPRESSIONS_PATH,
} from "./consts";
import { findBoundaryBypasses } from "./logic/boundaries";
import {
  listChangedFiles,
  readFileAtCommit,
  resolveBaseCommit,
  resolveRepoRoot,
} from "./logic/git";
import { listConfiguredRules } from "./logic/lint-config";
import { compareSuppressions, parseSuppressions } from "./logic/suppressions";
import type {
  BaselineVerdict,
  BaseError,
  ParseError,
  SuppressionBaseline,
} from "./types";

const EMPTY_SUPPRESSIONS: SuppressionBaseline = new Map();

export interface GateReport {
  readonly baseCommit: string;
  readonly verdict: BaselineVerdict;
}

export type GateError = BaseError | ParseError;

function readWorkingFile(root: string, path: string): string | undefined {
  try {
    return readFileSync(join(root, path), "utf8");
  } catch {
    return undefined;
  }
}

/** The lint command as the working tree spells it, for the escape-hatch check. */
function readLintScript(root: string): string {
  const text = readWorkingFile(root, ROOT_MANIFEST_PATH);
  if (text === undefined) {
    return "";
  }
  const parsed: unknown = JSON.parse(text);
  if (typeof parsed !== "object" || parsed === null) {
    return "";
  }
  const scripts: unknown = Reflect.get(parsed, "scripts");
  if (typeof scripts !== "object" || scripts === null) {
    return "";
  }
  const lint: unknown = Reflect.get(scripts, "lint");
  return typeof lint === "string" ? lint : "";
}

function listBaselinedRules(
  baseline: SuppressionBaseline,
): ReadonlySet<string> {
  const rules = new Set<string>();
  for (const counts of baseline.values()) {
    for (const rule of counts.keys()) {
      rules.add(rule);
    }
  }
  return rules;
}

function loadSuppressions(
  source: string,
  text: string | undefined,
): Result<SuppressionBaseline, ParseError> {
  if (text === undefined) {
    return { ok: true, value: EMPTY_SUPPRESSIONS };
  }
  return parseSuppressions(source, text);
}

/**
 * Judge the working tree's suppressions against the base commit's: they only
 * ever lose entries, and a file this branch edits must leave none behind. The
 * boundary graph carries no baseline at all. `cwd` may be any directory inside
 * the repository.
 */
export function checkBaselines(
  cwd: string,
  baseRef: string,
): Result<GateReport, GateError> {
  const resolvedRoot = resolveRepoRoot(cwd);
  if (!resolvedRoot.ok) {
    return resolvedRoot;
  }
  const root = resolvedRoot.value;

  const base = resolveBaseCommit(root, baseRef);
  if (!base.ok) {
    return base;
  }
  const baseCommit = base.value;

  const head = loadSuppressions(
    SUPPRESSIONS_PATH,
    readWorkingFile(root, SUPPRESSIONS_PATH),
  );
  if (!head.ok) {
    return head;
  }

  const recorded = loadSuppressions(
    `${baseCommit}:${SUPPRESSIONS_PATH}`,
    readFileAtCommit(root, baseCommit, SUPPRESSIONS_PATH),
  );
  if (!recorded.ok) {
    return recorded;
  }

  const configured = listConfiguredRules(
    readWorkingFile(root, LINT_CONFIG_PATH) ?? "",
    listBaselinedRules(recorded.value),
  );
  const changed = listChangedFiles(root, baseCommit);
  if (!changed.ok) {
    return changed;
  }

  const suppressions = compareSuppressions(
    recorded.value,
    head.value,
    changed.value,
    configured,
  );
  const bypasses = findBoundaryBypasses(
    existsSync(join(root, BOUNDARY_RECORDS_PATH)),
    readLintScript(root),
  );

  return {
    ok: true,
    value: {
      baseCommit,
      verdict: {
        findings: [...suppressions.findings, ...bypasses],
        retired: suppressions.retired,
      },
    },
  };
}
