// `/api/instance-settings/trackers`: the instance's boards, one stored entry
// each, read, added, changed and removed by an Operator on a browser
// session. An add or a change is judged before the save rules (the entry,
// its Connection, the list it makes), against a reading the save is then
// checked stale against, so two saves read at one revision never both land.
// Adding or changing widens what runs read; removing narrows it.
import {
  ProductActionIds,
  ProductQueryIds,
  TrackerQueryKeys,
  type TrackerRemovedResponse,
  type TrackerSavedResponse,
} from "contract";
import {
  readStoredTrackers,
  toStoredTrackerValue,
  toTrackerEntryKey,
} from "generators/stored-trackers";
import type { Context, Handler } from "hono";
import {
  SettingChangeKinds,
  createConnectionStore,
  createInstanceSettingsStore,
  type SettingChange,
} from "persistence";
import { ConnectionStates, type ConnectionType } from "types/connections";
import { HttpStatuses } from "types/http";
import { InstanceConfigKeys } from "types/instance-config";
import { SaveEffects } from "types/instance-settings";
import type { Mutable } from "types/utils";
import { accessStampLayer, sessionLayer } from "../../access/session-layer";
import type { AuthzEnv } from "../../access/types";
import {
  refuseDisallowedSave,
  saveSettingForRequest,
  saveSettingsForRequest,
} from "../../instance-settings";
import {
  productRouter,
  type ProductRouter,
} from "../../product-operations/product-router";
import { BadRequest, NotFound } from "../../shared-errors/api-error";
import { wireIdSchema, wireRevisionSchema } from "../allowed-lists/schemas";
import { NO_STORE, OPERATOR_POLICY } from "../setting-values/consts";
import { chooseStaleCheckRevision } from "../setting-values/logic/save-effect";
import { judgeTrackerSave } from "./logic/judge-save";
import { shapeTrackersView, toTrackerEntryView } from "./logic/views";
import { resolveTrackerSaveError } from "./logic/wire-failures";
import { saveTrackerBodySchema } from "./schemas";
import type {
  JudgedTrackerSave,
  RouteContext,
  TrackerSaveInput,
  TrackersRouteDeps,
} from "./types";

const LIST_KEY = InstanceConfigKeys.TRACKERS;
const ENTRY_PATH = "/:entryId";

interface SaveRequest {
  readonly raw: unknown;
  readonly readRevision: bigint;
}

async function readSaveBody(c: Context<AuthzEnv>): Promise<SaveRequest> {
  const raw: unknown = await c.req.json().catch(() => undefined);
  const parsed = saveTrackerBodySchema.safeParse(raw);
  if (!parsed.success) {
    throw new BadRequest();
  }
  return { raw: parsed.data.tracker, readRevision: parsed.data.readRevision };
}

/** An entry id off the path; one no entry can have is an unknown entry. */
function readEntryId(c: Context<AuthzEnv, "/:entryId">): bigint {
  const entryId = wireIdSchema.safeParse(c.req.param("entryId"));
  if (!entryId.success) {
    throw new NotFound();
  }
  return entryId.data;
}

async function readActiveTypes(
  route: RouteContext,
): Promise<ReadonlySet<ConnectionType>> {
  const rows = await route.connections.list();
  const active = rows.filter((row) => row.state === ConnectionStates.ACTIVE);
  return new Set(active.map((row) => row.type));
}

interface JudgedRequest {
  readonly judged: JudgedTrackerSave;
  /** The revision the save is checked stale against: never later than the reading judged. */
  readonly readRevision: bigint;
}

/** Judge an add or a change against the list as stored now, or throw its refusal. */
async function judgeRequest(
  route: RouteContext,
  request: SaveRequest,
  replacing?: bigint,
): Promise<JudgedRequest> {
  const reading = await route.store.read();
  const input: Mutable<TrackerSaveInput> = {
    raw: request.raw,
    stored: readStoredTrackers(reading.entries).entries,
    activeTypes: await readActiveTypes(route),
  };
  if (replacing !== undefined) {
    input.replacing = replacing;
  }
  const judged = judgeTrackerSave(input);
  if (!judged.ok) {
    throw resolveTrackerSaveError(judged.error);
  }
  const readRevision = chooseStaleCheckRevision(
    request.readRevision,
    reading.revision,
  );
  return { judged: judged.value, readRevision };
}

function buildAddChange(judged: JudgedTrackerSave): SettingChange {
  return {
    kind: SettingChangeKinds.ADD_ENTRY,
    listKey: LIST_KEY,
    entryKey: toTrackerEntryKey(judged.tracker),
    value: toStoredTrackerValue(judged.tracker),
  };
}

function createReadHandler(route: RouteContext): Handler<AuthzEnv> {
  return async (c) => {
    const reading = await route.store.read();
    const view = shapeTrackersView(reading, route.fileSiblingRepos);
    return c.json(view, HttpStatuses.OK, NO_STORE);
  };
}

function createAddHandler(route: RouteContext): Handler<AuthzEnv> {
  return async (c) => {
    const request = await readSaveBody(c);
    const { judged, readRevision } = await judgeRequest(route, request);

    const saved = await saveSettingForRequest(c, route.saveDeps, {
      change: buildAddChange(judged),
      readRevision,
      effect: SaveEffects.LOOSENING,
    });
    if (saved.entryId === undefined) {
      throw new Error("a tracker add saved without an entry id");
    }
    const entry = { id: saved.entryId, tracker: judged.tracker };
    const body: TrackerSavedResponse = {
      revision: String(saved.revision),
      entry: toTrackerEntryView(entry),
    };
    return c.json(body, HttpStatuses.CREATED, NO_STORE);
  };
}

function createChangeHandler(
  route: RouteContext,
): Handler<AuthzEnv, typeof ENTRY_PATH> {
  return async (c) => {
    const entryId = readEntryId(c);
    const request = await readSaveBody(c);
    const { judged, readRevision } = await judgeRequest(
      route,
      request,
      entryId,
    );

    const removal: SettingChange = {
      kind: SettingChangeKinds.REMOVE_ENTRY,
      listKey: LIST_KEY,
      entryId,
    };
    const saved = await saveSettingsForRequest(c, route.saveDeps, {
      changes: [removal, buildAddChange(judged)],
      readRevision,
      effect: SaveEffects.LOOSENING,
      setting: LIST_KEY,
      replacedEntry: { entryId, entryKey: toTrackerEntryKey(judged.tracker) },
    });
    const [addedId] = saved.addedEntryIds;
    if (addedId === undefined) {
      throw new Error("a tracker change saved without an entry id");
    }
    const body: TrackerSavedResponse = {
      revision: String(saved.revision),
      entry: toTrackerEntryView({ id: addedId, tracker: judged.tracker }),
    };
    return c.json(body, HttpStatuses.OK, NO_STORE);
  };
}

function createRemoveHandler(
  route: RouteContext,
): Handler<AuthzEnv, typeof ENTRY_PATH> {
  return async (c) => {
    const entryId = readEntryId(c);
    const readRevision = wireRevisionSchema.safeParse(
      c.req.query(TrackerQueryKeys.READ_REVISION),
    );
    if (!readRevision.success) {
      throw new BadRequest();
    }
    await refuseDisallowedSave(
      c,
      route.saveDeps,
      LIST_KEY,
      SaveEffects.TIGHTENING,
    );

    const reading = await route.store.read();
    const entry = reading.entries
      .get(LIST_KEY)
      ?.find((stored) => stored.id === entryId);
    if (entry === undefined) {
      throw new NotFound();
    }
    const saved = await saveSettingForRequest(c, route.saveDeps, {
      change: {
        kind: SettingChangeKinds.REMOVE_ENTRY,
        listKey: LIST_KEY,
        entryId,
      },
      readRevision: readRevision.data,
      removedEntryKey: entry.entryKey,
      effect: SaveEffects.TIGHTENING,
    });
    const body: TrackerRemovedResponse = { revision: String(saved.revision) };
    return c.json(body, HttpStatuses.OK, NO_STORE);
  };
}

export function trackersRoute(
  deps: TrackersRouteDeps,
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
    connections: createConnectionStore(deps.handle),
    fileSiblingRepos: deps.instanceConfig?.config.siblingRepos ?? false,
  };

  app.use("*", sessionLayer(deps), accessStampLayer());
  app.query(
    { id: ProductQueryIds.READ_TRACKERS, ...OPERATOR_POLICY },
    "/",
    createReadHandler(route),
  );
  app.action(
    { id: ProductActionIds.ADD_TRACKER, ...OPERATOR_POLICY },
    "/",
    createAddHandler(route),
  );
  app.action(
    { id: ProductActionIds.CHANGE_TRACKER, ...OPERATOR_POLICY },
    ENTRY_PATH,
    createChangeHandler(route),
  );
  app.action(
    { id: ProductActionIds.REMOVE_TRACKER, ...OPERATOR_POLICY },
    ENTRY_PATH,
    createRemoveHandler(route),
  );
  return app;
}
