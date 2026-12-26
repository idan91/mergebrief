// Asking GitHub to resend what the api could not take: which failed deliveries
// go, how far apart, and when a tick stops.
import { describe, expect, it } from "vitest";
import type { HookDelivery } from "github";
import { selectRedeliveries } from "../src/task/reconcile-webhook-deliveries/logic/select-redeliveries";
import {
  createReconcileWebhookDeliveriesTask,
  type ReconcileWebhookDeliveriesTaskDeps,
} from "../src/task/reconcile-webhook-deliveries";
import { MAX_FAILURE_PAGES_PER_TICK } from "../src/task/reconcile-webhook-deliveries/consts";
import { captureLogger } from "./generate/helpers";

const NOW = new Date("2026-11-04T12:00:00Z");
const MINUTE_MS = 60 * 1000;
const HOUR_MS = 60 * MINUTE_MS;
const CONNECTION_FAILURE_STATUS = 0;

function makeDelivery(
  id: number,
  guid: string,
  statusCode: number,
  ageMs: number,
  overrides: Partial<HookDelivery> = {},
): HookDelivery {
  return {
    id: String(id),
    guid,
    statusCode,
    deliveredAt: new Date(NOW.getTime() - ageMs),
    event: "pull_request",
    redelivery: false,
    installationId: 100,
    ...overrides,
  };
}

type PageResult = Awaited<
  ReturnType<ReconcileWebhookDeliveriesTaskDeps["listDeliveries"]>
>;

/** A later attempt of the same delivery. */
function makeAttempt(
  id: number,
  guid: string,
  statusCode: number,
  ageMs: number,
): HookDelivery {
  return makeDelivery(id, guid, statusCode, ageMs, { redelivery: true });
}

function selectIds(deliveries: readonly HookDelivery[]): number[] {
  const selected = selectRedeliveries(deliveries, NOW);
  return selected.map((delivery) => Number(delivery.id));
}

describe("selectRedeliveries", () => {
  it("resends a failed delivery once its first wait has passed", () => {
    const deliveries = [makeDelivery(1, "a", 502, 20 * MINUTE_MS)];

    expect(selectIds(deliveries)).toEqual([1]);
  });

  it("waits out the first interval", () => {
    const deliveries = [makeDelivery(1, "a", 502, 5 * MINUTE_MS)];

    expect(selectIds(deliveries)).toEqual([]);
  });

  it("reads a connection failure as failed", () => {
    const deliveries = [makeDelivery(1, "a", 0, HOUR_MS)];

    expect(selectIds(deliveries)).toEqual([1]);
  });

  it("skips a delivery the api took", () => {
    const deliveries = [makeDelivery(1, "a", 200, HOUR_MS)];

    expect(selectIds(deliveries)).toEqual([]);
  });

  it("skips a guid with any success among its attempts", () => {
    expect(
      selectIds([
        makeAttempt(2, "a", 200, 20 * MINUTE_MS),
        makeDelivery(1, "a", 502, 2 * HOUR_MS),
      ]),
    ).toEqual([]);
  });

  it.each([400, 413])(
    "never resends a %i, which fails the same way",
    (status) => {
      const deliveries = [makeDelivery(1, "a", status, HOUR_MS)];

      expect(selectIds(deliveries)).toEqual([]);
    },
  );

  it("waits longer after each attempt, from the last attempt's time", () => {
    const secondAttempt = [
      makeAttempt(2, "a", 502, 30 * MINUTE_MS),
      makeDelivery(1, "a", 502, 2 * HOUR_MS),
    ];
    const secondAttemptLater = [
      makeAttempt(2, "a", 502, 90 * MINUTE_MS),
      makeDelivery(1, "a", 502, 3 * HOUR_MS),
    ];

    expect(selectIds(secondAttempt)).toEqual([]);
    expect(selectIds(secondAttemptLater)).toEqual([1]);
  });

  it("stops after five attempts", () => {
    const attempts = [5, 4, 3, 2, 1].map((id) =>
      makeDelivery(id, "a", 502, (6 - id) * 13 * HOUR_MS, {
        redelivery: id !== 1,
      }),
    );

    expect(selectIds(attempts)).toEqual([]);
  });

  it("leaves a delivery near GitHub's three-day limit", () => {
    const deliveries = [makeDelivery(1, "a", 502, 71.5 * HOUR_MS)];

    expect(selectIds(deliveries)).toEqual([]);
  });

  it("leaves a guid whose original fell out of view", () => {
    const deliveries = [makeAttempt(2, "a", 401, 20 * HOUR_MS)];

    expect(selectIds(deliveries)).toEqual([]);
  });

  it("never replays a revoked authorization, which has no confirmation", () => {
    const revoke = makeDelivery(1, "a", 502, HOUR_MS, {
      event: "github_app_authorization",
    });

    expect(selectIds([revoke])).toEqual([]);
  });

  it("resends installation events, which confirm with GitHub first", () => {
    const uninstall = makeDelivery(1, "a", 502, HOUR_MS, {
      event: "installation",
      action: "deleted",
    });

    expect(selectIds([uninstall])).toEqual([1]);
  });

  it.each([
    ["installation", "deleted"],
    ["installation_repositories", "removed"],
  ])("holds a push back once a later %s %s", (event, action) => {
    const push = makeDelivery(1, "a", 502, 2 * HOUR_MS);
    const removal = makeDelivery(2, "b", 200, HOUR_MS, { event, action });

    expect(selectIds([removal, push])).toEqual([]);
  });

  it("resends a push when the removal came first", () => {
    const removal = makeDelivery(2, "b", 200, 3 * HOUR_MS, {
      event: "installation_repositories",
      action: "removed",
    });
    const push = makeDelivery(1, "a", 502, HOUR_MS);

    expect(selectIds([removal, push])).toEqual([1]);
  });

  it("lets a removal's retry stay behind a push newer than the removal", () => {
    const removal = makeDelivery(1, "b", 502, 2 * HOUR_MS, {
      event: "installation_repositories",
      action: "removed",
    });
    const retry = makeDelivery(2, "b", 200, MINUTE_MS, {
      event: "installation_repositories",
      action: "removed",
      redelivery: true,
    });
    const push = makeDelivery(3, "a", 502, 20 * MINUTE_MS);

    expect(selectIds([retry, removal, push])).toEqual([3]);
  });

  it("holds a push behind a removal whose first attempt is out of view", () => {
    const retry = makeDelivery(2, "b", 200, MINUTE_MS, {
      event: "installation",
      action: "deleted",
      redelivery: true,
    });
    const push = makeDelivery(3, "a", 502, 20 * MINUTE_MS);

    expect(selectIds([retry, push])).toEqual([]);
  });

  it("does not let another installation's removal hold a push back", () => {
    const removal = makeDelivery(2, "b", 200, HOUR_MS, {
      event: "installation",
      action: "deleted",
      installationId: 200,
    });
    const push = makeDelivery(1, "a", 502, 2 * HOUR_MS);

    expect(selectIds([removal, push])).toEqual([1]);
  });

  it("names the original delivery, oldest first", () => {
    expect(
      selectIds([
        makeDelivery(3, "b", 502, HOUR_MS),
        makeDelivery(4, "a", 502, 2 * HOUR_MS),
      ]),
    ).toEqual([4, 3]);
  });

  it("resends pull request deliveries ahead of older status checks", () => {
    const reports = Array.from({ length: 25 }, (_, index) =>
      makeDelivery(index + 1, `s${String(index)}`, 502, 2 * HOUR_MS + index, {
        event: index % 2 === 0 ? "check_run" : "status",
      }),
    );
    const pushes = [
      makeDelivery(101, "p1", 502, HOUR_MS),
      makeDelivery(102, "p2", 502, HOUR_MS + 1),
    ];

    const selected = selectIds([...reports, ...pushes]);

    expect(selected).toHaveLength(20);
    expect(selected.slice(0, 2)).toEqual([102, 101]);
  });

  it("sends at most twenty in one tick", () => {
    const failed = Array.from({ length: 30 }, (_, index) =>
      makeDelivery(index + 1, `g${String(index)}`, 502, HOUR_MS + index),
    );

    expect(selectIds(failed)).toHaveLength(20);
  });
});

describe("the reconcile task", () => {
  const listNoFailures: ReconcileWebhookDeliveriesTaskDeps["listFailedDeliveries"] =
    async () => ({ ok: true, value: { deliveries: [] } });

  function makeCappedTask(
    unreadFailures: readonly HookDelivery[],
    log: ReconcileWebhookDeliveriesTaskDeps["log"],
    readDeliveries: readonly HookDelivery[] = [
      makeDelivery(1, "a", 200, HOUR_MS, { event: "check_run" }),
    ],
  ): () => Promise<void> {
    return createReconcileWebhookDeliveriesTask({
      listDeliveries: async () => ({
        ok: true,
        value: { deliveries: readDeliveries, nextCursor: "more" },
      }),
      listFailedDeliveries: async () => ({
        ok: true,
        value: { deliveries: unreadFailures },
      }),
      redeliver: makeRedeliverSpy().redeliver,
      log,
      now: () => NOW,
    });
  }

  function makeRedeliverSpy(
    failOn?: number,
    failure: { readonly code: string; readonly status?: number } = {
      code: "unexpected",
      status: 422,
    },
  ): {
    readonly sent: number[];
    readonly redeliver: ReconcileWebhookDeliveriesTaskDeps["redeliver"];
  } {
    const sent: number[] = [];
    return {
      sent,
      async redeliver(id) {
        sent.push(Number(id));
        return Number(id) === failOn
          ? { ok: false, error: failure }
          : { ok: true, value: undefined };
      },
    };
  }

  it("resends across pages until deliveries pass the look-back", async () => {
    const spy = makeRedeliverSpy();
    const asked: (string | undefined)[] = [];
    const task = createReconcileWebhookDeliveriesTask({
      listDeliveries: async (cursor) => {
        asked.push(cursor);
        if (cursor === undefined) {
          return {
            ok: true,
            value: {
              deliveries: [makeDelivery(1, "a", 502, HOUR_MS)],
              nextCursor: "next",
            },
          };
        }
        return {
          ok: true,
          value: {
            deliveries: [makeDelivery(2, "b", 502, 80 * HOUR_MS)],
            nextCursor: "never-read",
          },
        };
      },
      listFailedDeliveries: listNoFailures,
      redeliver: spy.redeliver,
      log: captureLogger().logger,
      now: () => NOW,
    });

    await task();

    expect(asked).toEqual([undefined, "next"]);
    expect(spy.sent).toEqual([1]);
  });

  it("moves past a delivery GitHub refuses alone", async () => {
    const spy = makeRedeliverSpy(1, { code: "not-found", status: 404 });
    const task = createReconcileWebhookDeliveriesTask({
      listDeliveries: async () => ({
        ok: true,
        value: {
          deliveries: [
            makeDelivery(2, "b", 502, HOUR_MS),
            makeDelivery(1, "a", 502, 2 * HOUR_MS),
          ],
        },
      }),
      listFailedDeliveries: listNoFailures,
      redeliver: spy.redeliver,
      log: captureLogger().logger,
      now: () => NOW,
    });

    await task();

    expect(spy.sent).toEqual([1, 2]);
  });

  it("ends the tick when GitHub reads the attempts as spam", async () => {
    const spy = makeRedeliverSpy(1, { code: "unexpected", status: 422 });
    const capture = captureLogger();
    const task = createReconcileWebhookDeliveriesTask({
      listDeliveries: async () => ({
        ok: true,
        value: {
          deliveries: [
            makeDelivery(2, "b", 502, HOUR_MS),
            makeDelivery(1, "a", 502, 2 * HOUR_MS),
          ],
        },
      }),
      listFailedDeliveries: listNoFailures,
      redeliver: spy.redeliver,
      log: capture.logger,
      now: () => NOW,
    });

    await task();

    expect(spy.sent).toEqual([1]);
  });

  it("leaves a failed list for the next tick without throwing", async () => {
    const spy = makeRedeliverSpy();
    const task = createReconcileWebhookDeliveriesTask({
      listDeliveries: async () => ({
        ok: false,
        error: { code: "server-error" },
      }),
      listFailedDeliveries: listNoFailures,
      redeliver: spy.redeliver,
      log: captureLogger().logger,
      now: () => NOW,
    });

    await expect(task()).resolves.toBeUndefined();

    expect(spy.sent).toEqual([]);
  });

  /** Pages in GitHub's order, newest first; a failure ends the list. */
  function makePagedTask(
    pages: readonly PageResult[],
    log: ReconcileWebhookDeliveriesTaskDeps["log"],
  ) {
    const spy = makeRedeliverSpy();
    const run = createReconcileWebhookDeliveriesTask({
      listDeliveries: async (cursor = "0") => {
        const page = pages[Number(cursor)];
        if (page === undefined) {
          throw new Error(`no page ${cursor}`);
        }
        return page;
      },
      listFailedDeliveries: listNoFailures,
      redeliver: spy.redeliver,
      log,
      now: () => NOW,
    });
    return { run, sent: spy.sent };
  }

  it("resends from the pages read before one failed, and says why", async () => {
    const capture = captureLogger();
    const first = [makeDelivery(1, "a", 502, HOUR_MS)];
    const task = makePagedTask(
      [
        { ok: true, value: { deliveries: first, nextCursor: "1" } },
        {
          ok: false,
          error: {
            code: "request-failed",
            status: 502,
            message: "bad gateway",
          },
        },
      ],
      capture.logger,
    );

    await task.run();

    expect(task.sent).toEqual([1]);
    expect(capture.readLines()[0]).toMatchObject({
      level: "warn",
      code: "request-failed",
      status: 502,
      reason: "bad gateway",
      pages: 1,
    });
  });

  it("resends nothing once GitHub throttles the list", async () => {
    const first = [makeDelivery(1, "a", 502, HOUR_MS)];
    const task = makePagedTask(
      [
        { ok: true, value: { deliveries: first, nextCursor: "1" } },
        { ok: false, error: { code: "rate-limited", status: 403 } },
      ],
      captureLogger().logger,
    );

    await task.run();

    expect(task.sent).toEqual([]);
  });

  it("holds a delivery with an attempt it could not read", async () => {
    const capture = captureLogger();
    const deliveries = [
      makeDelivery(2, "b", 502, HOUR_MS),
      makeDelivery(1, "a", 502, 2 * HOUR_MS),
    ];
    const unreadable = [
      { guid: "a", event: "pull_request", fields: ["status_code"] },
    ];
    const task = makePagedTask(
      [{ ok: true, value: { deliveries, unreadable } }],
      capture.logger,
    );

    await task.run();

    expect(task.sent).toEqual([2]);
    expect(capture.readLines()[0]).toMatchObject({
      level: "warn",
      count: 1,
      fields: ["status_code"],
    });
  });

  it.each(["installation", "installation_repositories"])(
    "stops at an unreadable %s event, which may be a removal",
    async (event) => {
      const newer = [makeDelivery(3, "c", 502, HOUR_MS)];
      const older = [makeDelivery(1, "a", 502, 2 * HOUR_MS)];
      const unreadable = [{ guid: "b", event, fields: ["action"] }];
      const task = makePagedTask(
        [
          { ok: true, value: { deliveries: newer, nextCursor: "1" } },
          { ok: true, value: { deliveries: older, unreadable } },
        ],
        captureLogger().logger,
      );

      await task.run();

      expect(task.sent).toEqual([3]);
    },
  );

  it("reads no more than its page limit", async () => {
    const spy = makeRedeliverSpy();
    let pages = 0;
    const task = createReconcileWebhookDeliveriesTask({
      listDeliveries: async () => {
        pages += 1;
        return { ok: true, value: { deliveries: [], nextCursor: "more" } };
      },
      listFailedDeliveries: listNoFailures,
      redeliver: spy.redeliver,
      log: captureLogger().logger,
      now: () => NOW,
    });

    await task();

    expect(pages).toBe(100);
  });

  it("logs below warn when only check run and status failures went unread", async () => {
    const capture = captureLogger();
    const task = makeCappedTask(
      [
        makeDelivery(2, "b", 502, 10 * HOUR_MS, { event: "check_run" }),
        makeDelivery(3, "c", 500, 20 * HOUR_MS, { event: "status" }),
        makeDelivery(4, "d", 502, 30 * MINUTE_MS),
      ],
      capture.logger,
    );

    await task();

    const levels = capture.readLines().map((line) => line["level"]);
    expect(levels).toEqual(["info"]);
  });

  it("warns when a failed pull request delivery went unread", async () => {
    const capture = captureLogger();
    const task = makeCappedTask(
      [
        makeDelivery(2, "b", 502, 10 * HOUR_MS, { event: "check_run" }),
        makeDelivery(3, "c", 502, 20 * HOUR_MS),
      ],
      capture.logger,
    );

    await task();

    expect(capture.readLines()).toEqual([
      expect.objectContaining({ level: "warn", unreadFailures: 1 }),
    ]);
  });

  it("warns when the pages read hold a never-connected attempt", async () => {
    const capture = captureLogger();
    const task = makeCappedTask([], capture.logger, [
      makeDelivery(1, "a", CONNECTION_FAILURE_STATUS, HOUR_MS, {
        event: "check_run",
      }),
    ]);

    await task();

    const levels = capture.readLines().map((line) => line["level"]);
    expect(levels).toEqual(["warn"]);
  });

  it("counts no unread failure past GitHub's redelivery window", async () => {
    const capture = captureLogger();
    const task = makeCappedTask(
      [makeDelivery(2, "b", 502, 71.5 * HOUR_MS)],
      capture.logger,
    );

    await task();

    const levels = capture.readLines().map((line) => line["level"]);
    expect(levels).toEqual(["info"]);
  });

  it("warns when the unread failures cannot be listed", async () => {
    const capture = captureLogger();
    const task = createReconcileWebhookDeliveriesTask({
      listDeliveries: async () => ({
        ok: true,
        value: { deliveries: [], nextCursor: "more" },
      }),
      listFailedDeliveries: async () => ({
        ok: false,
        error: { code: "server-error" },
      }),
      redeliver: makeRedeliverSpy().redeliver,
      log: capture.logger,
      now: () => NOW,
    });

    await task();

    const levels = capture.readLines().map((line) => line["level"]);
    expect(levels).toEqual(["warn"]);
  });

  it("warns when an unread failure could not be read", async () => {
    const capture = captureLogger();
    const deliveries = [
      makeDelivery(1, "a", 200, HOUR_MS, { event: "check_run" }),
    ];
    const unreadable = [
      { guid: "b", event: "pull_request", fields: ["status_code"] },
    ];
    const run = createReconcileWebhookDeliveriesTask({
      listDeliveries: async () => ({
        ok: true,
        value: { deliveries, nextCursor: "more" },
      }),
      listFailedDeliveries: async () => ({
        ok: true,
        value: { deliveries: [], unreadable },
      }),
      redeliver: makeRedeliverSpy().redeliver,
      log: capture.logger,
      now: () => NOW,
    });

    await run();

    expect(capture.readLines()).toEqual([
      expect.objectContaining({ level: "warn", connectionFailures: 0 }),
    ]);
  });

  it("warns when the failed-only pages run out before the cut-off", async () => {
    const capture = captureLogger();
    let failurePages = 0;
    const task = createReconcileWebhookDeliveriesTask({
      listDeliveries: async () => ({
        ok: true,
        value: { deliveries: [], nextCursor: "more" },
      }),
      listFailedDeliveries: async () => {
        failurePages += 1;
        return {
          ok: true,
          value: {
            deliveries: [makeDelivery(2, "b", 502, HOUR_MS)],
            nextCursor: "more",
          },
        };
      },
      redeliver: makeRedeliverSpy().redeliver,
      log: capture.logger,
      now: () => NOW,
    });

    await task();

    expect(failurePages).toBe(MAX_FAILURE_PAGES_PER_TICK);
    expect(capture.readLines()).toEqual([
      expect.objectContaining({ level: "warn", connectionFailures: 0 }),
    ]);
  });
});
