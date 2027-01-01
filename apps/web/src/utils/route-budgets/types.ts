import type { ValueOf } from "types/utils";

/** The files the built route manifest lists for one route. */
export interface BudgetedRouteFiles {
  readonly preloads?: readonly string[] | undefined;
  readonly css?: readonly string[] | undefined;
}

/** A built file's name, as the manifest writes it, to the bytes a browser downloads for it. */
export type SentBytesReader = (file: string) => number;

/** The compressed bytes of one route's first load: the root's files plus its own. */
export interface RouteWeight {
  readonly scriptBytes: number;
  readonly styleBytes: number;
}

/** The most a route's first load may weigh, in the same two sums. */
export type RouteBudget = RouteWeight;

export const BudgetedFileKinds = {
  SCRIPT: "script",
  STYLE: "style",
} as const;

export type BudgetedFileKind = ValueOf<typeof BudgetedFileKinds>;

/** A route whose first load weighs more than its budget, or that has no budget. */
export interface RouteOverBudget {
  readonly route: string;
  readonly kind: BudgetedFileKind;
  readonly bytes: number;
  /** Absent when the route has no budget line yet. */
  readonly budgetBytes?: number;
}
