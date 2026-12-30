// @vitest-environment jsdom
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { QueryClient } from "@tanstack/react-query";
import { act, waitFor } from "@testing-library/react";
import type { ExplanationResult } from "contract";
import { describe, expect, it } from "vitest";

import {
  compileStylesheet,
  parseCompiledRules,
  scopeCompiledRules,
} from "@web/test/compiled-css";
import {
  buildExplanationQueryOptions,
  buildSavedExplanationQueryOptions,
} from "../../../explanation/queries";
import type { ExplanationScope } from "../../../explanation/types";
import {
  briefFixture,
  makeExplanationResult,
} from "../../../test-utils/fixtures";
import { buildBriefViewHtml, mountBriefView } from "../../../test-utils/render";
import styles from "./BriefView.module.scss";

const NOW = "2026-12-20T12:00:00.000Z";
const SCOPE: ExplanationScope = {
  repoId: "7",
  prNumber: 23,
  viewerId: "8",
  base: "a".repeat(40),
  head: "b".repeat(40),
};
const NEXT_SCOPE: ExplanationScope = { ...SCOPE, head: "c".repeat(40) };
const REPEATED = briefFixture.summary ?? "";
const OWN = "Polling changes.";

const TEST_DIRECTORY = dirname(fileURLToPath(import.meta.url));
const STYLESHEET = join(TEST_DIRECTORY, "BriefView.module.scss");
const rules = parseCompiledRules(compileStylesheet(STYLESHEET));
const hidingSelectors = scopeCompiledRules(rules, styles)
  .filter((rule) => rule.declarations.get("display") === "none")
  .flatMap((rule) => rule.selectors);

function makeResult(headline: string): ExplanationResult {
  const result = makeExplanationResult(SCOPE, NOW);
  return { ...result, answer: { ...result.answer, headline } };
}

function seedNone(client: QueryClient, scope = SCOPE) {
  const { queryKey } = buildExplanationQueryOptions(scope);
  client.setQueryData(queryKey, {
    state: "ordinary-only",
    enabled: true,
    canRequest: false,
  });
}

function seedCurrent(client: QueryClient, headline: string) {
  const { queryKey } = buildExplanationQueryOptions(SCOPE);
  client.setQueryData(queryKey, {
    state: "current",
    enabled: true,
    canRequest: false,
    result: makeResult(headline),
  });
}

function seedOutdated(client: QueryClient, headline: string) {
  const saved = buildSavedExplanationQueryOptions(SCOPE, true);
  client.setQueryDefaults(saved.queryKey, { staleTime: Infinity });
  const older: ExplanationResult = { ...makeResult(headline), current: false };
  client.setQueryData(saved.queryKey, older);
  const { queryKey } = buildExplanationQueryOptions(SCOPE);
  client.setQueryData(queryKey, {
    state: "historical",
    enabled: true,
    canRequest: false,
  });
}

/** Whether the Brief summary's lede is on the page, as the stylesheet decides it. */
function readLede(root: ParentNode): "shown" | "hidden" | "absent" {
  const lede = root.querySelector('[data-lede="true"]');
  if (lede === null) {
    return "absent";
  }
  const hidden = hidingSelectors.some((selector) => lede.matches(selector));
  return hidden ? "hidden" : "shown";
}

type Seed = (client: QueryClient) => void;

function makeClient(seed: Seed): QueryClient {
  const client = new QueryClient();
  seed(client);
  return client;
}

const VIEW = { repoId: SCOPE.repoId, explanationScope: SCOPE };

describe("a Brief summary lede the explanation repeats", () => {
  it.each<[string, Seed, "shown" | "hidden"]>([
    ["no explanation", seedNone, "shown"],
    [
      "one that repeats it",
      (client) => seedCurrent(client, REPEATED),
      "hidden",
    ],
    ["one of its own words", (client) => seedCurrent(client, OWN), "shown"],
    [
      "an outdated one that repeats it",
      (client) => seedOutdated(client, REPEATED),
      "hidden",
    ],
    [
      "an outdated one of its own words",
      (client) => seedOutdated(client, OWN),
      "shown",
    ],
  ])(
    "is right with %s, on the server and on arrival",
    async (_case, seed, end) => {
      const html = await buildBriefViewHtml(VIEW, {
        queryClient: makeClient(seed),
      });
      const served = document.createElement("div");
      served.innerHTML = html;
      expect(readLede(served)).toBe(end);

      await mountBriefView(VIEW, { queryClient: makeClient(seed) });
      expect(readLede(document)).toBe(end);
    },
  );

  it("follows the explanation as it arrives, changes and goes outdated", async () => {
    const queryClient = makeClient(seedNone);
    await mountBriefView(VIEW, { queryClient });
    expect(readLede(document)).toBe("shown");

    act(() => seedCurrent(queryClient, REPEATED));
    await waitFor(() => expect(readLede(document)).toBe("hidden"));

    act(() => seedOutdated(queryClient, OWN));
    await waitFor(() => expect(readLede(document)).toBe("shown"));

    act(() => seedOutdated(queryClient, REPEATED));
    await waitFor(() => expect(readLede(document)).toBe("hidden"));
  });

  it("comes back on a revision without an explanation", async () => {
    const queryClient = makeClient((client) => {
      seedCurrent(client, REPEATED);
      seedNone(client, NEXT_SCOPE);
    });
    const view = await mountBriefView(VIEW, { queryClient });
    expect(readLede(document)).toBe("hidden");

    view.rerender({ explanationScope: NEXT_SCOPE });

    await waitFor(() => expect(readLede(document)).toBe("shown"));
  });
});
