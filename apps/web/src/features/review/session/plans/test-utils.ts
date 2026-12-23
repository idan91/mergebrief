import { QueryClient } from "@tanstack/react-query";
import type { CombinedResult } from "contract";
import {
  ReviewPlanTargetKinds,
  type ReviewPlanTargetKind,
} from "types/reviews";
import { vi } from "vitest";

import { buildViewerQueryOptions } from "@web/features/account/queries";
import { ViewerStates, type ViewerState } from "@web/features/account/types";
import {
  makeCombinedResult,
  mountBriefView,
  type BriefViewOverrides,
} from "@web/features/brief/test-utils";
import { createSessionWrites } from "../writes";

export const savedTarget = {
  repoId: "42",
  prNumber: 7,
  base: "base",
  head: "head",
};
export const PLANS_PATH = "/api/repos/42/pulls/7/session/plans";
export const PLANS_SPAN = "?base=base&head=head";

const revision = { baseSha: "base", headSha: "head", headIndex: 2 };

interface WireItemOptions {
  id?: string;
  version?: number;
  kind?: ReviewPlanTargetKind;
  targetId?: string;
  wording?: string | undefined;
  status?: string;
}

/** A saved item as the server sends it, on the fixture brief's one group unless told otherwise. */
export function makeWireItem({
  id = "first",
  version = 3,
  kind = ReviewPlanTargetKinds.QUESTION,
  targetId = "g1",
  wording,
  status = "original",
}: WireItemOptions = {}) {
  const placement = {
    revision,
    target: { kind, id: targetId },
    evidence: ["src/list.ts:23"],
    assumptions: [],
  };
  return {
    id,
    version,
    original: placement,
    lastVerified: placement,
    decidedAtRevision: revision,
    choice: "revisit",
    wording,
    status,
  };
}

export type WireItem = ReturnType<typeof makeWireItem>;

interface PlansCallBody {
  target?: WireItem["original"]["target"];
  choice?: string;
  wording?: string;
  expectedVersion?: number;
}

export interface PlansCall {
  method: string;
  url: string;
  id: string;
  viewer: string | null;
  body: PlansCallBody | undefined;
}

export interface PlansServer {
  items: WireItem[];
  calls: PlansCall[];
  /** Answers a call in place of the server; undefined lets the server answer. */
  intercept: ((call: PlansCall) => Response | undefined) | undefined;
}

function applySet(server: PlansServer, { id, body }: PlansCall): Response {
  const held = server.items.find((item) => item.id === id);
  const target = body?.target;
  const wording = body?.wording;
  const item = held
    ? { ...held, version: held.version + 1, wording: wording ?? held.wording }
    : makeWireItem({
        id,
        version: 1,
        kind: target?.kind ?? ReviewPlanTargetKinds.QUESTION,
        targetId: target?.id ?? "",
        wording,
      });
  server.items = held
    ? server.items.map((other) => (other.id === id ? item : other))
    : [...server.items, item];
  return Response.json({ plan: item });
}

function applyClear(server: PlansServer, { id }: PlansCall): Response {
  const held = server.items.find((item) => item.id === id);
  server.items = server.items.filter((item) => item.id !== id);
  return Response.json({ version: (held?.version ?? 0) + 1 });
}

/** Does what the call asks, as the real server would, whatever reply the reader then gets. */
export function applyCall(server: PlansServer, call: PlansCall): Response {
  switch (call.method) {
    case "PUT":
      return applySet(server, call);
    case "DELETE":
      return applyClear(server, call);
    default:
      return Response.json({ plans: server.items });
  }
}

function readCall(url: string, init: RequestInit): PlansCall {
  const [address = ""] = url.split("?");
  const body = typeof init.body === "string" ? init.body : undefined;
  return {
    method: init.method ?? "GET",
    url,
    id: address.slice(PLANS_PATH.length + 1),
    viewer: new Headers(init.headers).get("mergebrief-expected-viewer"),
    body: body === undefined ? undefined : JSON.parse(body),
  };
}

/** Stubs `fetch` with a server that keeps saved items, and an explanation when one is given. */
export function stubPlansServer(
  items: readonly WireItem[] = [],
  result?: CombinedResult,
): PlansServer {
  const server: PlansServer = {
    items: [...items],
    calls: [],
    intercept: undefined,
  };
  vi.stubGlobal("fetch", async (url: string, init: RequestInit = {}) => {
    if (result !== undefined && url.includes("/combined?")) {
      return Response.json({
        state: "current",
        enabled: true,
        canRequest: false,
        result,
      });
    }
    if (!url.startsWith(PLANS_PATH)) {
      return new Response(null, { status: 404 });
    }
    const call = readCall(url, init);
    server.calls.push(call);
    return server.intercept?.(call) ?? applyCall(server, call);
  });
  return server;
}

export function makeViewer(id = "reader"): ViewerState {
  return { kind: ViewerStates.SIGNED_IN, id, avatarUrl: "", operator: false };
}

export function createViewerClient(): QueryClient {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  client.setQueryData(buildViewerQueryOptions().queryKey, makeViewer());
  return client;
}

export function mountSavedBrief(overrides: BriefViewOverrides = {}) {
  return mountBriefView(
    { writes: createSessionWrites(savedTarget), ...overrides },
    { queryClient: createViewerClient() },
  );
}

/** The fixture brief under an explanation with one outcome, "Refresh", whose target is `15:1`. */
export function mountExplainedBrief(overrides: BriefViewOverrides = {}) {
  return mountSavedBrief({
    repoId: savedTarget.repoId,
    combinedScope: { ...savedTarget, viewerId: "reader" },
    ...overrides,
  });
}

export function makeSavedResult(): CombinedResult {
  return makeCombinedResult(savedTarget, "2026-12-20T12:00:00.000Z");
}
