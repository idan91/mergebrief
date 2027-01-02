import type { ValueOf } from "types/utils";

/** Tables where each key is a group's name and its array lists requirements. */
const REQUIREMENT_GROUP_TABLES: ReadonlySet<string> = new Set([
  "project.optional-dependencies",
  "dependency-groups",
  "tool.pdm.dev-dependencies",
]);

/** Keys whose array lists requirements in whichever table they sit. */
const REQUIREMENT_KEYS: ReadonlySet<string> = new Set([
  "dependencies",
  "dev-dependencies",
]);

/** `key = value`, with the value split where it opens an array. */
const KEY_VALUE =
  /^\s*(?:"(?<double>[^"]*)"|'(?<single>[^']*)'|(?<bare>[\w.-]+))\s*=\s*(?<opener>\[?)(?<rest>.*)$/s;
/** A string, an inline table, a comment or the closing bracket. */
const ARRAY_TOKEN =
  /"(?<double>[^"]*)"|'(?<single>[^']*)'|\{[^}]*(?:\}|$)|#.*|(?<closer>\])/g;
/** `name`, `name[extra]>=1`, `name @ https://…`: the PEP 508 name, then the rest. */
const REQUIREMENT =
  /^\s*(?<name>[A-Za-z0-9](?:[\w.-]*[A-Za-z0-9])?)\s*(?<rest>.*)$/s;
const VERSION_OR_SOURCE = /^(?:\[[^\]]*\])?\s*(?:\(\s*)?(?:[<>=!~]=|[<>]|@)/;

export const PyprojectArrays = {
  REQUIREMENTS: "requirements",
  OTHER: "other",
  /** The hunk hides what the array is, so an added item needs a version to count. */
  UNSEEN: "unseen",
} as const;
export type PyprojectArray = ValueOf<typeof PyprojectArrays>;

export interface PyprojectLine {
  readonly names: readonly string[];
  /** The array the next line sits in. */
  readonly array: PyprojectArray;
}

function classifyArray(table: string | undefined, key: string): PyprojectArray {
  if (REQUIREMENT_KEYS.has(key)) {
    return PyprojectArrays.REQUIREMENTS;
  }
  if (table === undefined) {
    return PyprojectArrays.UNSEEN;
  }
  return isRequirementGroupTable(table)
    ? PyprojectArrays.REQUIREMENTS
    : PyprojectArrays.OTHER;
}

function readRequirementName(
  requirement: string,
  needsVersion: boolean,
): string | undefined {
  const parts = REQUIREMENT.exec(requirement)?.groups;
  const name = parts?.["name"];
  const isRequirement =
    !needsVersion || VERSION_OR_SOURCE.test(parts?.["rest"] ?? "");
  return name !== undefined && isRequirement
    ? normalizePythonPackageName(name)
    : undefined;
}

/** `Foo_Bar` and `foo-bar` are one package, so a respelled requirement is not a new one. */
export function normalizePythonPackageName(name: string): string {
  return name.toLowerCase().replaceAll(/[-_.]+/g, "-");
}

export function isRequirementGroupTable(table: string | undefined): boolean {
  return table !== undefined && REQUIREMENT_GROUP_TABLES.has(table);
}

/**
 * Reads the requirements one pyproject.toml line adds to an array, which is
 * where the Python standard keeps them: `dependencies = ["requests>=2.31"]`.
 */
export function readPyprojectLine(
  content: string,
  table: string | undefined,
  current: PyprojectArray,
  side: "added" | "removed",
): PyprojectLine {
  const assignment = KEY_VALUE.exec(content)?.groups;
  if (assignment && assignment["opener"] === "") {
    return { names: [], array: PyprojectArrays.OTHER };
  }

  const key =
    assignment?.["double"] ?? assignment?.["single"] ?? assignment?.["bare"];
  const array = key === undefined ? current : classifyArray(table, key);
  if (array === PyprojectArrays.OTHER) {
    return { names: [], array };
  }

  // A removed item only ever rules out a new one, so a bare name is enough.
  const needsVersion = array === PyprojectArrays.UNSEEN && side === "added";
  const names: string[] = [];
  for (const { groups } of (assignment?.["rest"] ?? content).matchAll(
    ARRAY_TOKEN,
  )) {
    if (groups?.["closer"] !== undefined) {
      return { names, array: PyprojectArrays.OTHER };
    }
    const requirement = groups?.["double"] ?? groups?.["single"] ?? "";
    const name = readRequirementName(requirement, needsVersion);
    if (name !== undefined) {
      names.push(name);
    }
  }
  return { names, array };
}
