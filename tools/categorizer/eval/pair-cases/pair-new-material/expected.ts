// Revision-pair case: AUTHORED fixture (own-repo file shapes,
// difflib-generated diffs; PR locator is a placeholder).
// New material: rev2 adds a new version route file. Spec pair 1 RIGHT: the new file lands in exactly one group.
import type { PairEvalProperty } from "../../pairs";
import { coverage, untouchedGroupSurvives } from "../props";

const A = "packages/logging/src/redact.ts";
const B = "packages/api/src/routes/health.ts";

const V = "packages/api/src/routes/version.ts";

export const pairProperties: PairEvalProperty[] = [
  untouchedGroupSurvives(A),
  coverage([A, B, V]),
];
