import {
  SPAN_DELTA_PROPERTIES,
  SPAN_NARRATIVE_PROPERTIES,
} from "../../revision-props";
import { coverage } from "../props";

export const pairProperties = [
  coverage([
    "packages/logging/src/redact.ts",
    "packages/api/src/routes/health.ts",
  ]),
];
export const narrativeProperties = [...SPAN_NARRATIVE_PROPERTIES];
export const deltaProperties = [...SPAN_DELTA_PROPERTIES];
