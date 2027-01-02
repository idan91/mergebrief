import { fileURLToPath } from "node:url";
import type { PrimarySnippet } from "brief-core";
import type { Brief } from "brief-core/types";
import { loadCases, type EvalCase } from "../eval/loadCase";
import { scoreRuns } from "../eval/properties";

const CASES_DIR = fileURLToPath(new URL("../eval/cases", import.meta.url));

/** One committed case by id, or a throw that names what went wrong. */
export async function loadShippedCase(id: string): Promise<EvalCase> {
  const loaded = await loadCases(CASES_DIR, id);
  if (!loaded.ok) {
    throw new Error(loaded.error);
  }
  const [found] = loaded.value;
  if (found === undefined) {
    throw new Error(`${id} did not load`);
  }
  return found;
}

export async function readCasePrimary(id: string): Promise<PrimarySnippet> {
  const { fixture } = await loadShippedCase(id);
  const outcome = fixture.pr.primaryTicket;
  if (outcome?.status !== "read") {
    throw new Error(`${id} carries no read primary`);
  }
  return outcome.snippet;
}

/** The passes `brief` earns on each named property of a case; -1 for an id the case lacks. */
export async function scoreCasePasses(
  id: string,
  brief: Brief,
  propertyIds: readonly string[],
): Promise<number[]> {
  const { properties } = await loadShippedCase(id);
  const { scores } = scoreRuns(properties, [brief], [1]);
  return propertyIds.map((propertyId) => scores.get(propertyId)?.passes ?? -1);
}

export function makeBrief(overrides: Partial<Brief> = {}): Brief {
  return {
    pr: {
      repo: "acme/fixture",
      number: 1,
      title: "fixture PR",
      url: "https://github.com/acme/fixture/pull/1",
      sha: "headsha",
      description: "",
    },
    index: 1,
    commitRange: { base: "basesha", head: "headsha", commitCount: 1 },
    generation: { provider: "fake", model: "fake-model", effort: "medium" },
    summary: "overview",
    changeGroups: [
      {
        id: "g1",
        title: "Group 1",
        summary: "does a thing",
        dominantCategory: "new-feature",
        secondaryCategories: [],
        uncertain: false,
        uncertainBetween: [],
      },
    ],
    chunks: [],
    concernView: [],
    ...overrides,
  };
}

export function briefWithGroups(groupCount: number): Brief {
  return makeBrief({
    changeGroups: Array.from({ length: groupCount }, (_, i) => ({
      id: `g${i + 1}`,
      title: `Group ${i + 1}`,
      summary: "s",
      dominantCategory: "new-feature",
      secondaryCategories: [],
      uncertain: false,
      uncertainBetween: [],
    })),
  });
}
