// `/api/instance-settings/trigger-conditions`: the instance's trigger
// conditions, read and saved whole by an Operator on a browser session. A
// save runs the check the worker runs on the stored block
// (`parseInstanceTriggerConditions`), never asks GitHub whether a name
// exists, and never loosens the guard, so it never asks for the passphrase.
// `/pulls` and `/try` are Try a pull request's reads: they store nothing.
import {
  ApiErrorCodes,
  ProductActionIds,
  ProductQueryIds,
  TriggerConditionsTryBounds,
  type TriggerConditionsView,
} from "contract";
import {
  formatTriggerConditions,
  parseInstanceTriggerConditions,
  readStoredTriggerConditions,
  type TriggerConditionsIssue,
} from "generators/trigger-conditions";
import type { Context, Handler } from "hono";
import type { Logger } from "logging";
import {
  SettingChangeKinds,
  createInstanceSettingsStore,
  createTryPullStore,
  type InstanceSettingsStore,
  type TryPullStore,
} from "persistence";
import { HttpStatuses } from "types/http";
import { InstanceConfigKeys } from "types/instance-config";
import { SaveEffects } from "types/instance-settings";
import { accessStampLayer, sessionLayer } from "../../access/session-layer";
import type { AuthzEnv, InstallationBinder } from "../../access/types";
import { saveSettingForRequest } from "../../instance-settings";
import type { SaveSettingDeps } from "../../instance-settings/types";
import {
  productRouter,
  type ProductRouter,
} from "../../product-operations/product-router";
import {
  BadRequest,
  NotFound,
  type ApiError,
} from "../../shared-errors/api-error";
import { resolveGitHubDenialError } from "../../shared-errors/github-denial";
import { DenialPostures } from "../../shared-errors/github-denial/types";
import { chooseStaleCheckRevision } from "../setting-values/logic/save-effect";
import { settingValueBodySchema } from "../setting-values/schemas";
import type { SettingValuesRouteDeps } from "../setting-values/types";
import {
  summarizeStoredTriggerConditions,
  summarizeTriggerConditions,
} from "./logic/audit-summary";
import { tryQuerySchema } from "./schemas";
import {
  TryDraftFailureKinds,
  listTryPulls,
  tryDraft,
  type TryDraftDeps,
  type TryDraftFailure,
} from "./try-draft";

export interface TriggerConditionsRouteDeps extends SettingValuesRouteDeps {
  /** The installation credential Try a pull request reads the head on. */
  readonly bindInstallationGitHub: InstallationBinder;
}

const NO_STORE = { "cache-control": "no-store" } as const;
const KEY = InstanceConfigKeys.TRIGGER_CONDITIONS;
const PULLS_PATH = "/pulls";
const TRY_PATH = "/try";
/** How a refusal's log names an issue on the block as a whole. */
const WHOLE_BLOCK = "triggerConditions";

const OPERATOR_POLICY = {
  browserSessionOnly: true,
  requiresOperator: true,
  requiresPushAccess: false,
  requiresInstallation: false,
  requiresStoredPullRequest: false,
} as const;

interface RouteContext {
  readonly store: InstanceSettingsStore;
  readonly saveDeps: SaveSettingDeps;
}

/**
 * The stored block in the file's shape, written again from its parse. A row
 * that no longer parses answers unreadable, never none: the worker holds
 * every push on it.
 */
function readStoredView(
  settings: ReadonlyMap<string, unknown>,
): Omit<TriggerConditionsView, "revision"> {
  const stored = readStoredTriggerConditions(settings);
  if (stored.unreadable) {
    return { value: null, unreadable: true };
  }
  const value =
    stored.block === undefined ? null : formatTriggerConditions(stored.block);
  return { value, unreadable: false };
}

/** The conditions a refused save named, by their place in the block; never the value sent. */
function logRefusal(
  log: Logger,
  issues: readonly TriggerConditionsIssue[],
): void {
  const conditions = issues.map((issue) =>
    issue.path.length === 0 ? WHOLE_BLOCK : issue.path.join("."),
  );
  log.info("instance settings: a trigger conditions save was refused", {
    conditions,
  });
}

function createReadHandler(route: RouteContext): Handler<AuthzEnv> {
  return async (c) => {
    const reading = await route.store.read();
    const view: TriggerConditionsView = {
      revision: String(reading.revision),
      ...readStoredView(reading.settings),
    };
    return c.json(view, HttpStatuses.OK, NO_STORE);
  };
}

async function readSaveBody(c: Context<AuthzEnv>) {
  const raw: unknown = await c.req.json().catch(() => undefined);
  const parsed = settingValueBodySchema.safeParse(raw);
  if (!parsed.success) {
    throw new BadRequest();
  }
  return parsed.data;
}

function createSaveHandler(route: RouteContext): Handler<AuthzEnv> {
  return async (c) => {
    const body = await readSaveBody(c);
    const next =
      body.value === null
        ? undefined
        : parseInstanceTriggerConditions(body.value);
    if (next !== undefined && !next.ok) {
      logRefusal(c.get("logger"), next.error);
      throw new BadRequest(ApiErrorCodes.TRIGGER_CONDITIONS_INVALID);
    }
    const block = next?.value;
    const value = block === undefined ? null : formatTriggerConditions(block);
    const current = await route.store.read();
    const old = readStoredTriggerConditions(current.settings);

    const saved = await saveSettingForRequest(c, route.saveDeps, {
      change: { kind: SettingChangeKinds.SET_VALUE, key: KEY, value },
      readRevision: chooseStaleCheckRevision(
        body.readRevision,
        current.revision,
      ),
      // A condition holds pushes back and lets no one in, and a looser block
      // only triggers what the default would: no block loosens the guard.
      effect: SaveEffects.NEITHER,
      valueChange: {
        oldValue: summarizeStoredTriggerConditions(old),
        newValue: summarizeTriggerConditions(block),
      },
    });
    const response: TriggerConditionsView = {
      revision: String(saved.revision),
      value,
      unreadable: false,
    };
    return c.json(response, HttpStatuses.OK, NO_STORE);
  };
}

function createListPullsHandler(pulls: TryPullStore): Handler<AuthzEnv> {
  return async (c) => {
    const view = await listTryPulls(pulls, TriggerConditionsTryBounds.PULLS);
    return c.json(view, HttpStatuses.OK, NO_STORE);
  };
}

/** No row is a 404; GitHub's refusal on the installation's read answers as every App read does. */
function toTryError(failure: TryDraftFailure): ApiError {
  if (failure.kind === TryDraftFailureKinds.PULL_NOT_FOUND) {
    return new NotFound();
  }
  return resolveGitHubDenialError(failure.error, DenialPostures.APP_READ);
}

function createTryHandler(deps: TryDraftDeps): Handler<AuthzEnv> {
  return async (c) => {
    const query = tryQuerySchema.safeParse(c.req.query());
    if (!query.success) {
      throw new BadRequest();
    }
    const draft = parseInstanceTriggerConditions(query.data.draft);
    if (!draft.ok) {
      logRefusal(c.get("logger"), draft.error);
      throw new BadRequest(ApiErrorCodes.TRIGGER_CONDITIONS_INVALID);
    }
    const tried = await tryDraft(deps, {
      repoId: query.data.repoId,
      prNumber: query.data.prNumber,
      draft: draft.value,
    });
    if (!tried.ok) {
      throw toTryError(tried.error);
    }
    return c.json(tried.value, HttpStatuses.OK, NO_STORE);
  };
}

export function triggerConditionsRoute(
  deps: TriggerConditionsRouteDeps,
): ProductRouter<AuthzEnv> {
  const app = productRouter<AuthzEnv>();
  const store = createInstanceSettingsStore(deps.handle);
  const route: RouteContext = {
    store,
    saveDeps: {
      store,
      now: deps.now ?? (() => new Date()),
      passphrase: deps.settingsPassphrase,
    },
  };

  const tryDeps: TryDraftDeps = {
    pulls: createTryPullStore(deps.handle),
    bindInstallationGitHub: deps.bindInstallationGitHub,
  };

  for (const path of ["/", PULLS_PATH, TRY_PATH]) {
    app.use(path, sessionLayer(deps), accessStampLayer());
  }
  app.query(
    { id: ProductQueryIds.READ_TRIGGER_CONDITIONS, ...OPERATOR_POLICY },
    "/",
    createReadHandler(route),
  );
  app.action(
    { id: ProductActionIds.SET_TRIGGER_CONDITIONS, ...OPERATOR_POLICY },
    "/",
    createSaveHandler(route),
  );
  app.query(
    { id: ProductQueryIds.LIST_TRIGGER_CONDITION_PULLS, ...OPERATOR_POLICY },
    PULLS_PATH,
    createListPullsHandler(tryDeps.pulls),
  );
  app.query(
    { id: ProductQueryIds.TRY_TRIGGER_CONDITIONS, ...OPERATOR_POLICY },
    TRY_PATH,
    createTryHandler(tryDeps),
  );
  return app;
}
