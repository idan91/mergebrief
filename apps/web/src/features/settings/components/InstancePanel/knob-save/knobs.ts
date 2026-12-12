import { ApiErrorCodes } from "contract";
import type { TFunction } from "i18next";
import {
  GeneratorKnobLimits,
  InstanceConfigKeys,
  type FullRegeneration,
  type InstanceConfigKey,
} from "types";

import {
  setDetailConcurrency,
  setForceMultiCall,
  setFullRegeneration,
  setHardTimeout,
  setHugeSpanRatio,
  setInactivityTimeout,
  setKillGrace,
  setRevisionNarrative,
} from "../../../writes";
import type { ListNotice } from "../allowed-lists/types";
import { NumberKeypads } from "../NumberField";
import type { ParsedDraft, ValueSaveCopy } from "../value-save/types";
import { buildKeyCodec } from "../value-save/utils";
import { FULL_REGENERATION_WORD_KEYS, MS_PER_SECOND } from "./consts";
import type { KnobSpec, NumberKnobSpec } from "./types";
import {
  parseConcurrencyDraft,
  parseRatioDraft,
  parseTimerDraft,
  readSavedNumber,
  readSavedRegeneration,
  readSavedSwitch,
  toKnobConfigValue,
  toNumberDraft,
  toTimerDraft,
} from "./utils";

/** The page mirrors every rule, so a refused value is a defect's fallback. */
const KNOB_REFUSED: ListNotice = { key: "instance.knobs.refused" };

const SHAPE_COPY: ValueSaveCopy = {
  invalid: KNOB_REFUSED,
  refusals: { [ApiErrorCodes.INVALID_REQUEST]: KNOB_REFUSED },
};

const TIMER_COPY: ValueSaveCopy = {
  invalid: KNOB_REFUSED,
  refusals: {
    [ApiErrorCodes.GENERATOR_TIMEOUT_INVALID]: {
      key: "pulls.briefError.generator-timeout-invalid",
    },
    [ApiErrorCodes.CLI_PROVIDERS_UNAVAILABLE]: {
      key: "instance.knobs.cliUnavailable",
    },
  },
};

const TIMER_RULE: ListNotice = {
  key: "instance.knobs.timerRule",
  values: { max: GeneratorKnobLimits.MAX_TIMEOUT_MS / MS_PER_SECOND },
};

function takeChoice<Value>(draft: Value): ParsedDraft<Value> {
  return { ok: true, value: draft };
}

function keepDraft<Value>(value: Value): Value {
  return value;
}

export const FULL_REGENERATION_KNOB: KnobSpec<
  FullRegeneration | undefined,
  FullRegeneration
> = {
  configKey: InstanceConfigKeys.FULL_REGENERATION,
  labelKey: "instance.key.fullRegeneration",
  hintKey: "instance.knobs.fullRegeneration.hint",
  codec: buildKeyCodec({
    configKey: InstanceConfigKeys.FULL_REGENERATION,
    readEntry: readSavedRegeneration,
    toConfigValue: toKnobConfigValue,
    toDraft: keepDraft,
    parseDraft: takeChoice,
  }),
  copy: SHAPE_COPY,
  send: (value, readRevision) =>
    setFullRegeneration({ value: value ?? null, readRevision }),
  describe: (t, value) => t(FULL_REGENERATION_WORD_KEYS[value]),
  savesOnChange: false,
};

export const DETAIL_CONCURRENCY_KNOB: NumberKnobSpec = {
  configKey: InstanceConfigKeys.DETAIL_CONCURRENCY,
  labelKey: "instance.key.detailConcurrency",
  hintKey: "instance.knobs.detailConcurrency.hint",
  unitKey: "instance.knobs.detailConcurrency.unit",
  keypad: NumberKeypads.WHOLE,
  rule: {
    key: "instance.knobs.detailConcurrency.rule",
    values: { min: GeneratorKnobLimits.MIN_DETAIL_CONCURRENCY },
  },
  codec: buildKeyCodec({
    configKey: InstanceConfigKeys.DETAIL_CONCURRENCY,
    readEntry: readSavedNumber,
    toConfigValue: toKnobConfigValue,
    toDraft: toNumberDraft,
    parseDraft: parseConcurrencyDraft,
  }),
  copy: {
    invalid: KNOB_REFUSED,
    refusals: {
      [ApiErrorCodes.DETAIL_CONCURRENCY_INVALID]: {
        key: "pulls.briefError.detail-concurrency-invalid",
      },
    },
  },
  send: (value, readRevision) =>
    setDetailConcurrency({ value: value ?? null, readRevision }),
  describe: (_t, value) => String(value),
  savesOnChange: false,
};

export const HUGE_SPAN_RATIO_KNOB: NumberKnobSpec = {
  configKey: InstanceConfigKeys.HUGE_SPAN_RATIO,
  labelKey: "instance.key.hugeSpanRatio",
  hintKey: "instance.knobs.hugeSpanRatio.hint",
  unitKey: "instance.knobs.hugeSpanRatio.unit",
  keypad: NumberKeypads.DECIMAL,
  rule: {
    key: "instance.knobs.hugeSpanRatio.rule",
    values: {
      above: GeneratorKnobLimits.HUGE_SPAN_RATIO_ABOVE,
      max: GeneratorKnobLimits.MAX_HUGE_SPAN_RATIO,
    },
  },
  codec: buildKeyCodec({
    configKey: InstanceConfigKeys.HUGE_SPAN_RATIO,
    readEntry: readSavedNumber,
    toConfigValue: toKnobConfigValue,
    toDraft: toNumberDraft,
    parseDraft: parseRatioDraft,
  }),
  copy: {
    invalid: KNOB_REFUSED,
    refusals: {
      [ApiErrorCodes.HUGE_SPAN_RATIO_INVALID]: {
        key: "pulls.briefError.huge-span-ratio-invalid",
      },
    },
  },
  send: (value, readRevision) =>
    setHugeSpanRatio({ value: value ?? null, readRevision }),
  describe: (_t, value) => String(value),
  savesOnChange: false,
};

function buildSwitchCodec(
  configKey: InstanceConfigKey,
): KnobSpec<boolean | undefined, boolean>["codec"] {
  return buildKeyCodec({
    configKey,
    readEntry: readSavedSwitch,
    toConfigValue: toKnobConfigValue,
    toDraft: keepDraft,
    parseDraft: takeChoice,
  });
}

function describeSwitch(t: TFunction, value: boolean): string {
  return value ? t("instance.knobs.on") : t("instance.knobs.off");
}

export const REVISION_NARRATIVE_KNOB: KnobSpec<boolean | undefined, boolean> = {
  configKey: InstanceConfigKeys.REVISION_NARRATIVE,
  labelKey: "instance.key.revisionNarrative",
  hintKey: "instance.knobs.revisionNarrative.hint",
  codec: buildSwitchCodec(InstanceConfigKeys.REVISION_NARRATIVE),
  copy: SHAPE_COPY,
  send: (value, readRevision) =>
    setRevisionNarrative({ value: value ?? null, readRevision }),
  describe: describeSwitch,
  savesOnChange: true,
};

export const FORCE_MULTI_CALL_KNOB: KnobSpec<boolean | undefined, boolean> = {
  configKey: InstanceConfigKeys.FORCE_MULTI_CALL,
  labelKey: "instance.key.forceMultiCall",
  hintKey: "instance.knobs.forceMultiCall.hint",
  codec: buildSwitchCodec(InstanceConfigKeys.FORCE_MULTI_CALL),
  copy: SHAPE_COPY,
  send: (value, readRevision) =>
    setForceMultiCall({ value: value ?? null, readRevision }),
  describe: describeSwitch,
  savesOnChange: true,
};

function describeSeconds(t: TFunction, ms: number): string {
  return t("instance.knobs.seconds", { count: ms / MS_PER_SECOND });
}

export const HARD_TIMEOUT_KNOB: NumberKnobSpec = {
  configKey: InstanceConfigKeys.HARD_TIMEOUT,
  labelKey: "instance.knobs.hardTimeout.label",
  hintKey: "instance.knobs.hardTimeout.hint",
  unitKey: "instance.knobs.secondsUnit",
  keypad: NumberKeypads.DECIMAL,
  rule: TIMER_RULE,
  codec: buildKeyCodec({
    configKey: InstanceConfigKeys.HARD_TIMEOUT,
    readEntry: readSavedNumber,
    toConfigValue: toKnobConfigValue,
    toDraft: toTimerDraft,
    parseDraft: parseTimerDraft,
  }),
  copy: TIMER_COPY,
  send: (value, readRevision) =>
    setHardTimeout({ value: value ?? null, readRevision }),
  describe: describeSeconds,
  savesOnChange: false,
};

export const INACTIVITY_TIMEOUT_KNOB: NumberKnobSpec = {
  configKey: InstanceConfigKeys.INACTIVITY_TIMEOUT,
  labelKey: "instance.knobs.inactivityTimeout.label",
  hintKey: "instance.knobs.inactivityTimeout.hint",
  unitKey: "instance.knobs.secondsUnit",
  keypad: NumberKeypads.DECIMAL,
  rule: TIMER_RULE,
  codec: buildKeyCodec({
    configKey: InstanceConfigKeys.INACTIVITY_TIMEOUT,
    readEntry: readSavedNumber,
    toConfigValue: toKnobConfigValue,
    toDraft: toTimerDraft,
    parseDraft: parseTimerDraft,
  }),
  copy: TIMER_COPY,
  send: (value, readRevision) =>
    setInactivityTimeout({ value: value ?? null, readRevision }),
  describe: describeSeconds,
  savesOnChange: false,
};

export const KILL_GRACE_KNOB: NumberKnobSpec = {
  configKey: InstanceConfigKeys.KILL_GRACE,
  labelKey: "instance.knobs.killGrace.label",
  hintKey: "instance.knobs.killGrace.hint",
  unitKey: "instance.knobs.secondsUnit",
  keypad: NumberKeypads.DECIMAL,
  rule: TIMER_RULE,
  codec: buildKeyCodec({
    configKey: InstanceConfigKeys.KILL_GRACE,
    readEntry: readSavedNumber,
    toConfigValue: toKnobConfigValue,
    toDraft: toTimerDraft,
    parseDraft: parseTimerDraft,
  }),
  copy: TIMER_COPY,
  send: (value, readRevision) =>
    setKillGrace({ value: value ?? null, readRevision }),
  describe: describeSeconds,
  savesOnChange: false,
};
