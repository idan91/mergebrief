import {
  CheckRunActions,
  ParsedWebhookEventKinds,
  type ParsedCheckRunEvent,
  type ReportedCheckRun,
} from "github";
import {
  isInstallationId,
  isRepoId,
  STATUS_CHECK_RECHECK_DELAY_SECONDS,
} from "persistence";
import { describe, expect, it } from "vitest";
import { createReportedCheckStore } from "../src/routes/reported-checks";

const NOW = 1_000_000;
const SPACING_MS = STATUS_CHECK_RECHECK_DELAY_SECONDS * 1000;
const MAX_NAMES = 200;

interface RunInput extends Partial<ReportedCheckRun> {
  readonly headSha?: string;
  readonly repoId?: bigint;
}

function makeRunEvent({
  headSha = "a".repeat(40),
  repoId = 7n,
  ...run
}: RunInput): ParsedCheckRunEvent {
  const installationId = 42n;
  if (!isInstallationId(installationId) || !isRepoId(repoId)) {
    throw new Error("bad test ids");
  }
  return {
    kind: ParsedWebhookEventKinds.CHECK_RUN,
    action: CheckRunActions.COMPLETED,
    installationId,
    repoId,
    repoFullName: "acme/widgets",
    headSha,
    run: { name: "build", completed: true, conclusion: "success", ...run },
  };
}

function listPassed(
  reported: ReturnType<ReturnType<typeof createReportedCheckStore>["record"]>,
): string[] {
  return [...(reported?.passed ?? [])];
}

describe("createReportedCheckStore", () => {
  it("collects passes per commit, apart from other commits and repositories", () => {
    const store = createReportedCheckStore();
    store.record(makeRunEvent({ name: "lint" }), NOW);
    store.record(makeRunEvent({ name: "e2e", headSha: "b".repeat(40) }), NOW);
    store.record(makeRunEvent({ name: "docs", repoId: 8n }), NOW);

    const reported = store.record(makeRunEvent({ name: "build" }), NOW);

    expect(listPassed(reported)).toEqual(["lint", "build"]);
  });

  it("takes a pass back when the name fails later", () => {
    const store = createReportedCheckStore();
    store.record(makeRunEvent({}), NOW);

    const reported = store.record(
      makeRunEvent({ conclusion: "failure" }),
      NOW + 1,
    );

    expect(listPassed(reported)).toEqual([]);
  });

  it("records a delivery that names no run as nothing", () => {
    const store = createReportedCheckStore();
    const { run: _run, ...unnamed } = makeRunEvent({});

    expect(listPassed(store.record(unnamed, NOW))).toEqual([]);
  });

  it("answers nothing after an early re-check, then needs fresh reports", () => {
    const store = createReportedCheckStore();
    store.record(makeRunEvent({ name: "lint" }), NOW);
    store.markUsed(makeRunEvent({}), NOW);

    const during = store.record(
      makeRunEvent({ name: "build" }),
      NOW + SPACING_MS - 1,
    );
    const after = store.record(makeRunEvent({ name: "e2e" }), NOW + SPACING_MS);

    expect(during).toBeUndefined();
    expect(listPassed(after)).toEqual(["build", "e2e"]);
  });

  it("forgets a commit nothing reported on for a few re-checks", () => {
    const store = createReportedCheckStore();
    store.record(makeRunEvent({ name: "lint" }), NOW);

    const reported = store.record(
      makeRunEvent({ name: "build" }),
      NOW + 3 * SPACING_MS,
    );

    expect(listPassed(reported)).toEqual(["build"]);
  });

  it("bounds the names it keeps for one commit", () => {
    const store = createReportedCheckStore();
    for (let index = 0; index < MAX_NAMES; index += 1) {
      store.record(makeRunEvent({ name: `check-${index}` }), NOW);
    }

    const reported = store.record(makeRunEvent({ name: "one-more" }), NOW);

    expect(reported?.passed.size).toBe(MAX_NAMES);
  });
});
