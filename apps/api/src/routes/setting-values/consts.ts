import { ApiErrorCodes, ProductActionIds } from "contract";
import {
  detailConcurrencySchema,
  forceMultiCallSchema,
  fullRegenerationSchema,
  harnessTimeoutSchema,
  hugeSpanRatioSchema,
  revisionNarrativeSchema,
} from "generators/generator-config";
import { InstanceConfigKeys } from "types/instance-config";
import type { KnobRoute } from "./types";

export const NO_STORE = { "cache-control": "no-store" } as const;
export const EXPLANATION_POLICY_PATH = "/explanation-policy";
export const DAILY_CAP_PATH = "/daily-cap";
export const DRAFT_DEBOUNCE_PATH = "/draft-debounce";
export const GENERATOR_PATH = "/generator";
export const ATTACHMENTS_PATH = "/attachments";
export const PULL_REQUEST_RETENTION_PATH = "/pull-request-retention";
export const AUDIT_RETENTION_PATH = "/audit-retention";
export const UPDATE_CHECK_PATH = "/update-check";

export const OPERATOR_POLICY = {
  browserSessionOnly: true,
  requiresOperator: true,
  requiresPushAccess: false,
  requiresInstallation: false,
  requiresStoredPullRequest: false,
} as const;

/** Each knob and CLI timer, saved at `/<key>`. */
export const KNOB_ROUTES: readonly KnobRoute[] = [
  {
    id: ProductActionIds.SET_FULL_REGENERATION,
    key: InstanceConfigKeys.FULL_REGENERATION,
    schema: fullRegenerationSchema,
    invalidCode: ApiErrorCodes.INVALID_REQUEST,
    requiresCliProvider: false,
    readStored: (values) => values.fullRegeneration,
  },
  {
    id: ProductActionIds.SET_DETAIL_CONCURRENCY,
    key: InstanceConfigKeys.DETAIL_CONCURRENCY,
    schema: detailConcurrencySchema,
    invalidCode: ApiErrorCodes.DETAIL_CONCURRENCY_INVALID,
    requiresCliProvider: false,
    readStored: (values) => values.detailConcurrency,
  },
  {
    id: ProductActionIds.SET_HUGE_SPAN_RATIO,
    key: InstanceConfigKeys.HUGE_SPAN_RATIO,
    schema: hugeSpanRatioSchema,
    invalidCode: ApiErrorCodes.HUGE_SPAN_RATIO_INVALID,
    requiresCliProvider: false,
    readStored: (values) => values.hugeSpanRatio,
  },
  {
    id: ProductActionIds.SET_REVISION_NARRATIVE,
    key: InstanceConfigKeys.REVISION_NARRATIVE,
    schema: revisionNarrativeSchema,
    invalidCode: ApiErrorCodes.INVALID_REQUEST,
    requiresCliProvider: false,
    readStored: (values) => values.revisionNarrative,
  },
  {
    id: ProductActionIds.SET_FORCE_MULTI_CALL,
    key: InstanceConfigKeys.FORCE_MULTI_CALL,
    schema: forceMultiCallSchema,
    invalidCode: ApiErrorCodes.INVALID_REQUEST,
    requiresCliProvider: false,
    readStored: (values) => values.forceMultiCall,
  },
  {
    id: ProductActionIds.SET_HARD_TIMEOUT,
    key: InstanceConfigKeys.HARD_TIMEOUT,
    schema: harnessTimeoutSchema,
    invalidCode: ApiErrorCodes.GENERATOR_TIMEOUT_INVALID,
    requiresCliProvider: true,
    readStored: (values) => values.timeouts.hardMs,
  },
  {
    id: ProductActionIds.SET_INACTIVITY_TIMEOUT,
    key: InstanceConfigKeys.INACTIVITY_TIMEOUT,
    schema: harnessTimeoutSchema,
    invalidCode: ApiErrorCodes.GENERATOR_TIMEOUT_INVALID,
    requiresCliProvider: true,
    readStored: (values) => values.timeouts.inactivityMs,
  },
  {
    id: ProductActionIds.SET_KILL_GRACE,
    key: InstanceConfigKeys.KILL_GRACE,
    schema: harnessTimeoutSchema,
    invalidCode: ApiErrorCodes.GENERATOR_TIMEOUT_INVALID,
    requiresCliProvider: true,
    readStored: (values) => values.timeouts.killGraceMs,
  },
];
