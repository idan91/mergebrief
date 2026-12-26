import type { ProductActionId } from "contract";
import type { GeneratorSettings } from "generators/generator-settings";
import type {
  ConnectionStore,
  InstanceSettingsStore,
  ProviderModelStore,
  SettingValue,
} from "persistence";
import type { FullRegeneration, Provider } from "types/generator-config";
import type { InstanceConfigKey } from "types/instance-config";
import type { HttpStatuses } from "types/http";
import type { SaveEffect } from "types/instance-settings";
import type { ValueOf } from "types/utils";
import type { z } from "zod/v4";
import type { SaveSettingDeps } from "../../instance-settings/types";
import type { SettingsPassphrase } from "../../instance-settings/settings-passphrase";
import type { AuditValueChange } from "../../product-operations/audit";
import type { CodeFor } from "../../shared-errors/api-error";
import type { AuthRouteDeps } from "../auth/session/types";

export interface SettingValuesRouteDeps extends AuthRouteDeps {
  /** The clock a save's sign-in age is judged on; omitted = the wall clock. */
  readonly now?: () => Date;
  /** `SETTINGS_PASSPHRASE`; omitted, no save asks for one. */
  readonly settingsPassphrase?: SettingsPassphrase | undefined;
  /** The providers this instance can run; omitted = every provider. */
  readonly generatorProviders?: readonly Provider[] | undefined;
}

/** What every save handler of this router reads and writes through. */
export interface RouteContext {
  readonly store: InstanceSettingsStore;
  readonly saveDeps: SaveSettingDeps;
  /** Read through `list` alone: no secret reaches a save. */
  readonly connections: Pick<ConnectionStore, "list">;
  readonly models: Pick<ProviderModelStore, "list">;
  readonly generatorProviders: readonly Provider[];
}

export interface ParsedBody {
  readonly value: SettingValue;
  readonly readRevision: bigint;
}

/** The Instance settings in effect now, with the revision they were read at. */
export interface CurrentReading {
  readonly settings: ReadonlyMap<string, unknown>;
  readonly revision: bigint;
}

/** One single-value save, judged and ready for the store. */
export interface ValueSave {
  readonly dependsOn?: string | undefined;
  readonly key: string;
  readonly value: SettingValue;
  readonly effect: SaveEffect;
  readonly valueChange: AuditValueChange;
}

/** A knob or CLI timer's value; `null` on the wire and in the row is not set. */
export type KnobValue = FullRegeneration | number | boolean;

/** One knob or CLI timer route: the key it saves and the rule its value keeps. */
export interface KnobRoute {
  readonly id: ProductActionId;
  readonly key: InstanceConfigKey;
  readonly schema: z.ZodType<KnobValue>;
  /** Answered with 400 for a value that breaks the rule. */
  readonly invalidCode: CodeFor<typeof HttpStatuses.BAD_REQUEST>;
  /** A CLI timer: refused where the instance runs no CLI provider. */
  readonly requiresCliProvider: boolean;
  readonly readStored: (values: GeneratorSettings) => KnobValue | undefined;
}

/** Why the generator form refuses a choice, checked in this order before the save rules. */
export const GeneratorRefusals = {
  /** A CLI provider on an instance that runs none. */
  CLI_PROVIDERS_UNAVAILABLE: "cli-providers-unavailable",
  /** The provider's own block schema refuses the model. */
  MODEL_INVALID: "model-invalid",
  /** An API provider with no key in use. */
  NOT_CONNECTED: "not-connected",
  /** A model off the provider's stored list. */
  MODEL_NOT_LISTED: "model-not-listed",
} as const;
export type GeneratorRefusal = ValueOf<typeof GeneratorRefusals>;
