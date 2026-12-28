// Loaded before every api test file: each operation answer a composed app
// gives is checked here, so the wire suites together are the sweep. An
// answer must carry `cache-control: no-store`, and the instance-access check
// runs on exactly the operations INSTANCE_ACCESS_OPERATIONS lists.
import { AsyncLocalStorage } from "node:async_hooks";
import { ProductActionIds, type ProductOperationId } from "contract";
import type { Env, MiddlewareHandler } from "hono/types";
import { afterAll, afterEach, vi } from "vitest";
import type * as appModule from "../src/app";
import type * as instanceAccessModule from "../src/access/instance-access";
import type * as operationSpanModule from "../src/product-operations/operation-span";

/** The operations that queue a paid run or mint a credential. */
const INSTANCE_ACCESS_OPERATIONS: ReadonlySet<ProductOperationId> = new Set([
  ProductActionIds.GENERATE_BRIEF,
  ProductActionIds.MINT_TOKEN,
  ProductActionIds.REQUEST_EXPLANATION,
  ProductActionIds.REGENERATE_BRIEF,
  ProductActionIds.TURN_ON_GENERATE_EVERY_PUSH,
]);

interface OperationScope {
  readonly id: ProductOperationId;
  checked: boolean;
}

const appRequests = new AsyncLocalStorage<true>();
const operations = new AsyncLocalStorage<OperationScope>();
const violations: string[] = [];

/** Hono's own not-found text, which a path no route serves also answers. */
function isUnmountedAnswer(response: Response): boolean {
  const contentType = response.headers.get("content-type") ?? "";
  return response.status === 404 && contentType.startsWith("text/plain");
}

function recordAnswer(scope: OperationScope, response: Response): void {
  const storable = response.headers.get("cache-control") !== "no-store";
  if (storable && !isUnmountedAnswer(response)) {
    violations.push(`${scope.id} answered ${response.status} without no-store`);
  }
  const unchecked = response.ok && !scope.checked;
  if (unchecked && INSTANCE_ACCESS_OPERATIONS.has(scope.id)) {
    violations.push(`${scope.id} succeeded without the instance-access check`);
  }
}

function recordCheck(): void {
  const scope = operations.getStore();
  if (scope === undefined) {
    return;
  }
  scope.checked = true;
  if (!INSTANCE_ACCESS_OPERATIONS.has(scope.id)) {
    violations.push(`${scope.id} runs the instance-access check unlisted`);
  }
}

vi.mock("../src/app", async (importOriginal) => {
  const actual = await importOriginal<typeof appModule>();
  function createApp(
    ...args: Parameters<typeof actual.createApp>
  ): appModule.ApiApp {
    const app = actual.createApp(...args);
    const { fetch } = app;
    app.fetch = (...request) => appRequests.run(true, () => fetch(...request));
    return app;
  }
  return { ...actual, createApp };
});

vi.mock("../src/product-operations/operation-span", async (importOriginal) => {
  const actual = await importOriginal<typeof operationSpanModule>();
  function traceOperation<E extends Env>(
    id: ProductOperationId,
  ): MiddlewareHandler<E> {
    const traced = actual.traceOperation<E>(id);
    return async (c, next) => {
      if (appRequests.getStore() === undefined) {
        return traced(c, next);
      }
      const scope: OperationScope = { id, checked: false };
      await operations.run(scope, () => traced(c, next));
      recordAnswer(scope, c.res);
    };
  }
  return { ...actual, traceOperation };
});

vi.mock("../src/access/instance-access", async (importOriginal) => {
  const actual = await importOriginal<typeof instanceAccessModule>();
  function createInstanceAccessCheck(
    ...args: Parameters<typeof actual.createInstanceAccessCheck>
  ): instanceAccessModule.InstanceAccessCheck {
    const access = actual.createInstanceAccessCheck(...args);
    return {
      check(request) {
        recordCheck();
        return access.check(request);
      },
    };
  }
  return { ...actual, createInstanceAccessCheck };
});

function throwRecordedViolations(): void {
  const found = violations.splice(0);
  if (found.length > 0) {
    throw new Error(`operation answer contract broken: ${found.join("; ")}`);
  }
}

afterEach(throwRecordedViolations);
// A request made in an afterAll hook, or in a file whose tests all skip, has
// no afterEach left to report it.
afterAll(throwRecordedViolations);
