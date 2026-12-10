// `/api/instance-settings/daily-cap` and `/draft-debounce`: the two single
// values an Operator saves, on a browser session. The server judges whether a
// save loosens the guard from the value in effect, and every save goes
// through `saveSettingForRequest`.
import {
  ApiErrorCodes,
  ProductActionIds,
  type DailyCapSavedResponse,
  type DraftDebounceSavedResponse,
} from "contract";
import type { Context, Handler } from "hono";
import {
  SettingChangeKinds,
  createInstanceSettingsStore,
  dailyCapSchema,
  draftDebounceSecondsSchema,
  readSettingValues,
  type InstanceSettingsStore,
  type SavedSetting,
  type SettingValue,
  type SettingValues,
} from "persistence";
import { HttpStatuses } from "types/http";
import { InstanceConfigKeys } from "types/instance-config";
import { SaveEffects, type SaveEffect } from "types/instance-settings";
import { accessStampLayer, sessionLayer } from "../../access/session-layer";
import type { AuthzEnv } from "../../access/types";
import { saveSettingForRequest } from "../../instance-settings";
import type { SaveSettingDeps } from "../../instance-settings/types";
import type { AuditValueChange } from "../../product-operations/audit";
import {
  productRouter,
  type ProductRouter,
} from "../../product-operations/product-router";
import { BadRequest } from "../../shared-errors/api-error";
import {
  chooseStaleCheckRevision,
  decideDailyCapEffect,
  toAuditDraftDebounce,
} from "./logic/save-effect";
import { settingValueBodySchema } from "./schemas";
import type { SettingValuesRouteDeps } from "./types";

const NO_STORE = { "cache-control": "no-store" } as const;
const DAILY_CAP_PATH = "/daily-cap";
const DRAFT_DEBOUNCE_PATH = "/draft-debounce";

const OPERATOR_POLICY = {
  browserSessionOnly: true,
  requiresOperator: true,
  requiresPushAccess: false,
  requiresInstallation: false,
  requiresStoredPullRequest: false,
} as const;

interface ParsedBody {
  readonly value: unknown;
  readonly readRevision: bigint;
}

/** The values in effect now, with the revision they were read at. */
interface CurrentValues {
  readonly values: SettingValues;
  readonly revision: bigint;
}

/** One single-value save, judged and ready for the store. */
interface ValueSave {
  readonly key: string;
  readonly value: SettingValue;
  readonly effect: SaveEffect;
  readonly valueChange: AuditValueChange;
}

interface RouteContext {
  readonly store: InstanceSettingsStore;
  readonly saveDeps: SaveSettingDeps;
}

async function readBody(c: Context<AuthzEnv>): Promise<ParsedBody> {
  const raw: unknown = await c.req.json().catch(() => undefined);
  const parsed = settingValueBodySchema.safeParse(raw);
  if (!parsed.success) {
    throw new BadRequest();
  }
  return parsed.data;
}

async function readCurrentValues(
  store: InstanceSettingsStore,
): Promise<CurrentValues> {
  const reading = await store.read();
  const { values } = readSettingValues(reading.settings);
  return { values, revision: reading.revision };
}

function saveValue(
  c: Context<AuthzEnv>,
  route: RouteContext,
  save: ValueSave,
  revisions: { readonly page: bigint; readonly reading: bigint },
): Promise<SavedSetting> {
  return saveSettingForRequest(c, route.saveDeps, {
    change: {
      kind: SettingChangeKinds.SET_VALUE,
      key: save.key,
      value: save.value,
    },
    readRevision: chooseStaleCheckRevision(revisions.page, revisions.reading),
    effect: save.effect,
    valueChange: save.valueChange,
  });
}

function createSaveDailyCapHandler(route: RouteContext): Handler<AuthzEnv> {
  return async (c) => {
    const body = await readBody(c);
    const cap = dailyCapSchema.safeParse(body.value);
    if (!cap.success) {
      throw new BadRequest(ApiErrorCodes.DAILY_CAP_INVALID);
    }
    const current = await readCurrentValues(route.store);
    const save: ValueSave = {
      key: InstanceConfigKeys.DAILY_CAP,
      value: cap.data,
      effect: decideDailyCapEffect(current.values.dailyCap, cap.data),
      valueChange: { oldValue: current.values.dailyCap, newValue: cap.data },
    };

    const saved = await saveValue(c, route, save, {
      page: body.readRevision,
      reading: current.revision,
    });
    const response: DailyCapSavedResponse = {
      revision: String(saved.revision),
      value: cap.data,
    };
    return c.json(response, HttpStatuses.OK, NO_STORE);
  };
}

function createSaveDraftDebounceHandler(
  route: RouteContext,
): Handler<AuthzEnv> {
  return async (c) => {
    const body = await readBody(c);
    const seconds = draftDebounceSecondsSchema.safeParse(body.value);
    if (!seconds.success) {
      throw new BadRequest(ApiErrorCodes.DRAFT_DEBOUNCE_INVALID);
    }
    const current = await readCurrentValues(route.store);
    const oldSeconds = current.values.draftDebounceSeconds;
    // The draft wait only moves when a draft's brief runs; it lets no one in
    // and lifts no limit, so no value of it asks for the passphrase.
    const save: ValueSave = {
      key: InstanceConfigKeys.DRAFT_DEBOUNCE,
      value: seconds.data,
      effect: SaveEffects.NEITHER,
      valueChange: {
        oldValue: toAuditDraftDebounce(oldSeconds),
        newValue: toAuditDraftDebounce(seconds.data),
      },
    };

    const saved = await saveValue(c, route, save, {
      page: body.readRevision,
      reading: current.revision,
    });
    const response: DraftDebounceSavedResponse = {
      revision: String(saved.revision),
      value: seconds.data,
    };
    return c.json(response, HttpStatuses.OK, NO_STORE);
  };
}

export function settingValuesRoute(
  deps: SettingValuesRouteDeps,
): ProductRouter<AuthzEnv> {
  const app = productRouter<AuthzEnv>();
  const store = createInstanceSettingsStore(deps.handle);
  const saveDeps: SaveSettingDeps = {
    store,
    now: deps.now ?? (() => new Date()),
    passphrase: deps.settingsPassphrase,
  };
  const route: RouteContext = { store, saveDeps };

  // Scoped to this router's own paths: it mounts beside the `allowed`
  // router under the same prefix, which runs its own session layer.
  for (const path of [DAILY_CAP_PATH, DRAFT_DEBOUNCE_PATH]) {
    app.use(path, sessionLayer(deps), accessStampLayer());
  }
  app.action(
    { id: ProductActionIds.SET_DAILY_CAP, ...OPERATOR_POLICY },
    DAILY_CAP_PATH,
    createSaveDailyCapHandler(route),
  );
  app.action(
    { id: ProductActionIds.SET_DRAFT_DEBOUNCE, ...OPERATOR_POLICY },
    DRAFT_DEBOUNCE_PATH,
    createSaveDraftDebounceHandler(route),
  );
  return app;
}
