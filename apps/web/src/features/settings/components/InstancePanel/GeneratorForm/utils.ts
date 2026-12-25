import { ApiErrorCodes, type GeneratorChoice } from "contract";
import type { TFunction } from "i18next";
import {
  ConfigValueTypes,
  ConnectionTypes,
  Efforts,
  InstanceConfigKeys,
  Providers,
  type ConnectionType,
  type Effort,
  type InstanceConfigKey,
  type Provider,
} from "types";

import type { DropdownSearchPage } from "@web/components/Dropdown/types";
import { isProvider, PROVIDER_BRANDS } from "@web/utils/provider-brand";
import { ApiError } from "@web/data/apiFetch";
import type { UnknownValue } from "@web/utils/open-enum/types";
import type {
  ConfigValue,
  ConnectionsReadout,
  InstanceConfigEntry,
  ProviderModelEntry,
  ProviderModelsPage,
} from "../../../types";
import { isLive } from "../connections/utils";
import type { ListNotice } from "../allowed-lists/types";
import type { ParsedDraft, SavedValue, ValueCodec } from "../value-save/types";
import { withEntryValue } from "../value-save/utils";
import {
  MODEL_REQUIRED_PROVIDERS,
  RefreshPollBounds,
  WORKER_DEFAULT_EFFORT,
} from "./consts";
import {
  type GeneratorDraft,
  type ModelListTime,
  type ProviderOption,
  type StoredChoice,
} from "./types";

/** A Cursor model id names its effort variant; the CLI refuses a bracketed override. */
const CURSOR_REFUSED_TEXT = "[";

function isEffort(value: unknown): value is Effort {
  return Object.values(Efforts).some((effort) => effort === value);
}

/** The provider's Connection type; absent for a CLI provider, which has none. */
export function findConnectionType(
  provider: Provider,
): ConnectionType | undefined {
  return Object.values(ConnectionTypes).find((type) => type === provider);
}

function findEntry(
  keys: readonly InstanceConfigEntry[],
  key: InstanceConfigKey,
): InstanceConfigEntry | undefined {
  return keys.find((entry) => entry.key === key);
}

/** The string scalar the entry holds, `value` absent where it holds none; absent where it holds a value of any other shape. */
function readScalar(
  entry: InstanceConfigEntry | undefined,
): SavedValue<string | undefined> | undefined {
  if (entry?.value === undefined) {
    return { value: undefined };
  }
  const { value } = entry;
  if (value.type !== ConfigValueTypes.SCALAR) {
    return undefined;
  }
  return typeof value.scalar === "string" ? { value: value.scalar } : undefined;
}

/**
 * The choice the read's three generator keys hold, with no choice where the
 * stored row cannot be read (the provider comes with no value); absent where
 * a key holds a value this bundle cannot read.
 */
export function readGeneratorChoice(
  keys: readonly InstanceConfigEntry[],
): SavedValue<StoredChoice> | undefined {
  const providerEntry = findEntry(keys, InstanceConfigKeys.PROVIDER);
  if (providerEntry !== undefined && providerEntry.value === undefined) {
    return { value: undefined };
  }
  const provider = readScalar(providerEntry)?.value;
  const model = readScalar(findEntry(keys, InstanceConfigKeys.MODEL));
  const effort = readScalar(findEntry(keys, InstanceConfigKeys.EFFORT));
  const effortValue = effort?.value;
  const effortReadable =
    effort !== undefined &&
    (effortValue === undefined || isEffort(effortValue));
  const readable =
    isProvider(provider) && model !== undefined && effortReadable;
  if (!readable) {
    return undefined;
  }
  return { value: shapeChoice(provider, model.value ?? "", effortValue) };
}

/** The address `generator.baseUrl` names for the provider in use; absent where the provider is reached at its own. */
export function readProviderAddress(
  keys: readonly InstanceConfigEntry[],
): string | undefined {
  return readScalar(findEntry(keys, InstanceConfigKeys.BASE_URL))?.value;
}

function toScalar(scalar: string | undefined): ConfigValue | undefined {
  return scalar === undefined
    ? undefined
    : { type: ConfigValueTypes.SCALAR, scalar };
}

/** The read's keys with the choice written into its three generator keys. */
export function writeGeneratorChoice(
  keys: readonly InstanceConfigEntry[],
  choice: StoredChoice,
): readonly InstanceConfigEntry[] {
  if (choice === undefined) {
    return keys;
  }
  return keys.map((entry) => {
    switch (entry.key) {
      case InstanceConfigKeys.PROVIDER:
        return withEntryValue(entry, toScalar(choice.provider));
      case InstanceConfigKeys.MODEL:
        return withEntryValue(entry, toScalar(choice.model));
      case InstanceConfigKeys.EFFORT:
        return withEntryValue(entry, toScalar(choice.effort));
      default:
        return entry;
    }
  });
}

/** The effort a run with this choice takes: no saved effort runs as the worker's default. */
export function readEffectiveEffort(effort: Effort | undefined): Effort {
  return effort ?? WORKER_DEFAULT_EFFORT;
}

/** Whether two choices run the same: no effort and the worker's default are one. */
export function isSameChoice(one: StoredChoice, other: StoredChoice): boolean {
  if (one === undefined || other === undefined) {
    return one === other;
  }
  return (
    one.provider === other.provider &&
    one.model === other.model &&
    readEffectiveEffort(one.effort) === readEffectiveEffort(other.effort)
  );
}

/** The choice as the wire takes it: an empty model and no effort are left out. */
function shapeChoice(
  provider: Provider,
  model: string,
  effort: Effort | undefined,
): GeneratorChoice {
  const withModel = model === "" ? { provider } : { provider, model };
  return effort === undefined ? withModel : { ...withModel, effort };
}

export function toGeneratorDraft(choice: StoredChoice): GeneratorDraft {
  if (choice === undefined) {
    return { provider: undefined, model: "", effort: undefined };
  }
  return {
    provider: choice.provider,
    model: choice.model ?? "",
    effort: choice.effort,
  };
}

export function isModelRequired(provider: Provider): boolean {
  return MODEL_REQUIRED_PROVIDERS.includes(provider);
}

/** Whether the model text breaks the provider's rule, as the server has it. */
export function isModelRefused(provider: Provider, model: string): boolean {
  if (model === "") {
    return isModelRequired(provider);
  }
  return provider === Providers.CURSOR && model.includes(CURSOR_REFUSED_TEXT);
}

/** The choice the draft would save; none before a provider is picked, for a provider that cannot be saved now, or a model its rule refuses. */
export function parseGeneratorDraft(
  draft: GeneratorDraft,
  canSave: (provider: Provider) => boolean,
): ParsedDraft<GeneratorChoice> {
  const { provider } = draft;
  const model = draft.model.trim();
  if (
    provider === undefined ||
    !canSave(provider) ||
    isModelRefused(provider, model)
  ) {
    return { ok: false };
  }
  return { ok: true, value: shapeChoice(provider, model, draft.effort) };
}

/** The codec for the form, given which providers can be saved now. */
export function buildGeneratorCodec(
  canSave: (provider: Provider) => boolean,
): ValueCodec<GeneratorDraft, StoredChoice> {
  return {
    readValue: readGeneratorChoice,
    writeValue: writeGeneratorChoice,
    isSameValue: isSameChoice,
    toDraft: toGeneratorDraft,
    parseDraft: (draft) => parseGeneratorDraft(draft, canSave),
  };
}

/** The API providers whose key is in use; a CLI provider never holds one. */
export function listKeyedProviders(
  readout: ConnectionsReadout,
): ReadonlySet<ConnectionType> {
  const live = readout.connections.filter(isLive);
  return new Set(
    live.flatMap((row) =>
      Object.values(ConnectionTypes).filter((type) => type === row.type),
    ),
  );
}

/** Whether a provider can be saved: a CLI provider always, an API provider with a key in use, or any while the keys are unread. */
export function canSaveProvider(
  provider: Provider,
  keyed: ReadonlySet<ConnectionType> | undefined,
): boolean {
  const type = findConnectionType(provider);
  return type === undefined || keyed === undefined || keyed.has(type);
}

/** The picker's providers in the read's order, each with why it cannot be saved where it cannot; one this bundle predates is left out. */
export function listProviderOptions(
  providers: readonly (Provider | UnknownValue)[],
  keyed: ReadonlySet<ConnectionType> | undefined,
): readonly ProviderOption[] {
  return providers
    .filter(isProvider)
    .map((provider) =>
      canSaveProvider(provider, keyed)
        ? { provider }
        : { provider, unavailableKey: "instance.generator.noKey" },
    );
}

export function labelEffort(t: TFunction, effort: Effort): string {
  return t(`instance.generator.effortLevel.${effort}`);
}

/** A choice in words, for a dialog that holds a change and a stale refusal's two values. */
export function describeChoice(t: TFunction, choice: StoredChoice): string {
  if (choice === undefined) {
    return t("instance.generator.unreadableChoice");
  }
  const effective = readEffectiveEffort(choice.effort);
  const effort = t(`instance.generator.effortWord.${effective}`);
  return t("instance.generator.choice", {
    provider: PROVIDER_BRANDS[choice.provider].name,
    model: choice.model ?? t("instance.generator.defaultModel"),
    effort,
  });
}

/** One page of the stored models as the search part takes it: the next offset rides as its cursor. */
export function toModelSearchPage(
  page: ProviderModelsPage,
): DropdownSearchPage<ProviderModelEntry> {
  return page.nextOffset === null
    ? { rows: page.items }
    : { rows: page.items, nextCursor: String(page.nextOffset) };
}

export function readCursorOffset(cursor: string | undefined): number {
  return cursor === undefined ? 0 : Number(cursor);
}

/** The wait before the next read of the list's time: half the time waited so far, within the bounds. */
export function decideRefreshPollMs(elapsedMs: number): number {
  const half = elapsedMs / 2;
  return Math.min(
    RefreshPollBounds.MAX_MS,
    Math.max(RefreshPollBounds.MIN_MS, half),
  );
}

/** Whether a Refresh landed: the list's time moved off the one read before it. */
export function hasRefreshLanded(
  before: string | null,
  now: string | null,
): boolean {
  return now !== null && now !== before;
}

/** Waits `ms`, or less once `signal` aborts. */
function pause(ms: number, signal: AbortSignal): Promise<void> {
  let release: (() => void) | undefined;
  const done = new Promise<void>((resolve) => {
    release = resolve;
  });
  function finish(): void {
    clearTimeout(timer);
    signal.removeEventListener("abort", finish);
    release?.();
  }
  const timer = setTimeout(finish, ms);
  signal.addEventListener("abort", finish, { once: true });
  return done;
}

export interface RefreshWait {
  /** The list's time as read before the Refresh; absent when that read failed, so the wait's first read stands in for it. */
  readonly before?: ModelListTime | undefined;
  /** Reads the list's time again. */
  readonly readTime: () => Promise<string | null>;
  readonly signal: AbortSignal;
  readonly now?: () => number;
}

/** Reads the list's time, less often the longer it waits, until it moves; false once it gives up or is aborted. A failed read waits for the next. */
export async function waitForRefresh({
  before,
  readTime,
  signal,
  now = Date.now,
}: RefreshWait): Promise<boolean> {
  const startedAt = now();
  let start = before;
  while (!signal.aborted) {
    const elapsed = now() - startedAt;
    if (elapsed > RefreshPollBounds.GIVE_UP_MS) {
      return false;
    }
    await pause(decideRefreshPollMs(elapsed), signal);
    if (signal.aborted) {
      return false;
    }
    // A failed read is no time: the next read is waited for.
    const time = await readTime().catch(() => undefined);
    if (signal.aborted) {
      return false;
    }
    if (time === undefined) {
      continue;
    }
    if (start === undefined) {
      // A time the page never saw before the ask is the start, never a refresh.
      start = { refreshedAt: time };
    } else if (hasRefreshLanded(start.refreshedAt, time)) {
      return true;
    }
  }
  return false;
}

const REFRESH_REFUSALS: Partial<Record<string, ListNotice>> = {
  [ApiErrorCodes.PROVIDER_NOT_CONNECTED]: {
    key: "pulls.briefError.provider-not-connected",
  },
  [ApiErrorCodes.MODEL_REFRESH_TOO_SOON]: {
    key: "pulls.briefError.model-refresh-too-soon",
  },
};

/** Why a Refresh was not taken, in words. */
export function explainRefreshFailure(error: unknown): ListNotice {
  const refusal =
    error instanceof ApiError ? REFRESH_REFUSALS[error.code] : undefined;
  return refusal ?? { key: "instance.generator.refreshFailed" };
}

/** What a typed model field asks for: a list the worker has not stored yet, or, where the list cannot be read, the id itself. */
export function describeTypedHint(
  t: TFunction,
  listRead: boolean,
  required: boolean,
  name: string,
): string {
  if (listRead) {
    return t("instance.generator.modelNoList");
  }
  return required
    ? t("instance.generator.modelTypedRequired", { name })
    : t("instance.generator.modelTyped");
}

/** When the list was last read, in the viewer's locale; never, before its first read. */
export function describeRefreshedAt(
  t: TFunction,
  refreshedAt: string | null,
  locale: string | undefined,
): string {
  if (refreshedAt === null) {
    return t("instance.generator.neverRefreshed");
  }
  const when = new Intl.DateTimeFormat(locale, {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date(refreshedAt));
  return t("instance.generator.refreshedAt", { when });
}
