import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

import plugin from "../src/index.mjs";
import { FIXTURES_DIR } from "./utils";

const RULES_DIR = fileURLToPath(new URL("../src/rules", import.meta.url));
const RULE_FILE = /\.mjs$/;

/** Files under `src/rules` that are no rule, each with what it holds. */
const SHARED_HELPERS: Readonly<Record<string, string>> = {
  "rule-nodes": "the syntax-node guard four rules share",
  "test-titles": "the vitest title reader test-title and no-em-dash share",
};

function listFixtures(rule: string): string[] {
  const folder = join(FIXTURES_DIR, rule);
  return existsSync(folder) ? readdirSync(folder) : [];
}

describe("rule fixtures", () => {
  it("registers every rule file under its own name", () => {
    const files = readdirSync(RULES_DIR)
      .filter((file) => RULE_FILE.test(file))
      .map((file) => file.replace(RULE_FILE, ""))
      .filter((name) => SHARED_HELPERS[name] === undefined);

    expect(files.toSorted()).toEqual(Object.keys(plugin.rules).toSorted());
  });

  it.each(Object.keys(plugin.rules))(
    "gives %s a bad and a good fixture",
    (rule) => {
      const fixtures = listFixtures(rule);

      expect(fixtures.some((name) => name.startsWith("bad"))).toBe(true);
      expect(fixtures.some((name) => name.startsWith("good"))).toBe(true);
    },
  );
});
