import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import type { PrLocator } from "brief-core";
import { loadCases } from "../eval/loadCase";
import { loadPairCases } from "../eval/pairs";

const CASES_DIR = fileURLToPath(new URL("../eval/cases", import.meta.url));
const PAIR_CASES_DIR = fileURLToPath(
  new URL("../eval/pair-cases", import.meta.url),
);
const LOAD_TIMEOUT_MS = 60_000;
const LICENSE_FILE = "LICENSE";
/** Owners of fixtures written here rather than captured from a project. */
const OWN_OWNERS = new Set(["acme"]);
/** The MIT notice clause, which no other common license carries. */
const MIT_NOTICE =
  "The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.";

interface CapturedFixture {
  caseId: string;
  fixtureDir: string;
  locators: PrLocator[];
}

async function listCapturedFixtures(): Promise<CapturedFixture[]> {
  const cases = await loadCases(CASES_DIR);
  const pairCases = await loadPairCases(PAIR_CASES_DIR);
  if (!cases.ok) {
    throw new Error(cases.error);
  }
  if (!pairCases.ok) {
    throw new Error(pairCases.error);
  }

  const single = cases.value.map((evalCase) => ({
    caseId: evalCase.id,
    fixtureDir: evalCase.dir,
    locators: [evalCase.fixture.pr.locator],
  }));
  const pairs = pairCases.value
    .filter((pairCase) => pairCase.fixtureDir === pairCase.dir)
    .map((pairCase) => ({
      caseId: pairCase.id,
      fixtureDir: pairCase.fixtureDir,
      locators: [
        pairCase.fixture.base.pr.locator,
        pairCase.fixture.revised.pr.locator,
      ],
    }));
  return [...single, ...pairs];
}

function isThirdParty(fixture: CapturedFixture): boolean {
  return fixture.locators.some((locator) => !OWN_OWNERS.has(locator.owner));
}

function hasMitLicense(fixtureDir: string): boolean {
  const path = join(fixtureDir, LICENSE_FILE);
  if (!existsSync(path)) {
    return false;
  }
  const text = readFileSync(path, "utf8").replace(/\s+/g, " ");
  return text.includes(MIT_NOTICE);
}

describe("eval fixture licenses", () => {
  it(
    "every third-party fixture has an MIT LICENSE beside it",
    async () => {
      const thirdParty = (await listCapturedFixtures()).filter(isThirdParty);

      expect(thirdParty.length).toBeGreaterThan(0);
      expect(
        thirdParty
          .filter((fixture) => !hasMitLicense(fixture.fixtureDir))
          .map((fixture) => fixture.caseId),
      ).toEqual([]);
    },
    LOAD_TIMEOUT_MS,
  );
});
