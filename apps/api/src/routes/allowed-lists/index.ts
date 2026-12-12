// `/api/instance-settings/allowed`: the two lists of who may use the
// Instance besides its Operators. Reads and saves are an Operator's, on a
// browser session; every save goes through `saveSettingForRequest`.
import {
  AllowedListQueryKeys,
  ProductActionIds,
  ProductQueryIds,
  type AllowedEntryAddedResponse,
  type AllowedEntryRemovedResponse,
} from "contract";
import type { Context, Handler } from "hono";
import {
  SettingChangeKinds,
  createInstanceSettingsStore,
  type InstanceSettingsStore,
} from "persistence";
import { HttpStatuses } from "types/http";
import { SaveEffects } from "types/instance-settings";
import { bindRequestGitHub } from "../../access/reviewer-binding";
import { accessStampLayer, sessionLayer } from "../../access/session-layer";
import type { AuthzEnv } from "../../access/types";
import {
  refuseDisallowedSave,
  saveSettingForRequest,
} from "../../instance-settings";
import type { SaveSettingDeps } from "../../instance-settings/types";
import {
  productRouter,
  type ProductRouter,
} from "../../product-operations/product-router";
import { BadRequest, NotFound } from "../../shared-errors/api-error";
import { wireIdSchema, wireRevisionSchema } from "../wire-bounds";
import { LIST_KEY_BY_KIND } from "./consts";
import { findAllowedEntry } from "./find-entry";
import { findAllowedPerson } from "./find-allowed-person";
import { listAccountCandidates } from "./list-account-candidates";
import { throwAllowedListFailure } from "./logic/wire-failures";
import { readAllowedLists } from "./read-allowed-lists";
import { resolveAccountEntry, resolvePersonEntry } from "./resolve-new-entry";
import {
  addAccountBodySchema,
  addPersonBodySchema,
  loginSchema,
} from "./schemas";
import {
  AllowedListKinds,
  type AllowedListKind,
  type AllowedListsRouteDeps,
  type NewAllowedEntry,
} from "./types";

const NO_STORE = { "cache-control": "no-store" } as const;

const OPERATOR_POLICY = {
  browserSessionOnly: true,
  requiresOperator: true,
  requiresPushAccess: false,
  requiresInstallation: false,
  requiresStoredPullRequest: false,
} as const;

interface RouteContext {
  readonly deps: AllowedListsRouteDeps;
  readonly store: InstanceSettingsStore;
  readonly saveDeps: SaveSettingDeps;
}

function createReadListsHandler(route: RouteContext): Handler<AuthzEnv> {
  return async (c) => {
    const view = await readAllowedLists(route.store);

    return c.json(view, HttpStatuses.OK, NO_STORE);
  };
}

function createFindPersonHandler(route: RouteContext): Handler<AuthzEnv> {
  return async (c) => {
    const login = loginSchema.safeParse(
      c.req.query(AllowedListQueryKeys.LOGIN),
    );
    if (!login.success) {
      throw new BadRequest();
    }

    const { github } = bindRequestGitHub(
      route.deps,
      c.get("session"),
      c.get("logger"),
    );
    const found = await findAllowedPerson(github, login.data);
    if (!found.ok) {
      throwAllowedListFailure(found.error);
    }
    return c.json(found.value, HttpStatuses.OK, NO_STORE);
  };
}

function createListCandidatesHandler(route: RouteContext): Handler<AuthzEnv> {
  return async (c) => {
    const listed = await listAccountCandidates(
      route.deps.listAppInstallationAccounts,
    );
    if (!listed.ok) {
      throwAllowedListFailure(listed.error);
    }
    return c.json(listed.value, HttpStatuses.OK, NO_STORE);
  };
}

interface EntryAdd {
  readonly kind: AllowedListKind;
  readonly entry: NewAllowedEntry;
  readonly readRevision: bigint;
}

async function saveNewEntry(
  c: Context<AuthzEnv>,
  route: RouteContext,
  add: EntryAdd,
): Promise<Response> {
  const saved = await saveSettingForRequest(c, route.saveDeps, {
    change: {
      kind: SettingChangeKinds.ADD_ENTRY,
      listKey: LIST_KEY_BY_KIND[add.kind],
      entryKey: add.entry.entryKey,
      value: add.entry.value,
    },
    readRevision: add.readRevision,
    effect: SaveEffects.LOOSENING,
  });
  if (saved.entryId === undefined) {
    throw new Error("an entry add saved without an entry id");
  }
  const body: AllowedEntryAddedResponse = {
    revision: String(saved.revision),
    entry: {
      id: String(saved.entryId),
      githubId: add.entry.entryKey,
      login: add.entry.login,
    },
  };
  return c.json(body, HttpStatuses.CREATED, NO_STORE);
}

function createAddPersonHandler(route: RouteContext): Handler<AuthzEnv> {
  return async (c) => {
    const raw: unknown = await c.req.json().catch(() => undefined);
    const parsed = addPersonBodySchema.safeParse(raw);
    if (!parsed.success) {
      throw new BadRequest();
    }
    const kind = AllowedListKinds.USERS;
    await refuseDisallowedSave(
      c,
      route.saveDeps,
      LIST_KEY_BY_KIND[kind],
      SaveEffects.LOOSENING,
    );

    const { github } = bindRequestGitHub(
      route.deps,
      c.get("session"),
      c.get("logger"),
    );
    const entry = await resolvePersonEntry(
      { store: route.store, github },
      parsed.data,
    );
    if (!entry.ok) {
      throwAllowedListFailure(entry.error);
    }
    const { readRevision } = parsed.data;
    return saveNewEntry(c, route, { kind, entry: entry.value, readRevision });
  };
}

function createAddAccountHandler(route: RouteContext): Handler<AuthzEnv> {
  return async (c) => {
    const raw: unknown = await c.req.json().catch(() => undefined);
    const parsed = addAccountBodySchema.safeParse(raw);
    if (!parsed.success) {
      throw new BadRequest();
    }
    const kind = AllowedListKinds.ACCOUNTS;
    await refuseDisallowedSave(
      c,
      route.saveDeps,
      LIST_KEY_BY_KIND[kind],
      SaveEffects.LOOSENING,
    );

    const entry = await resolveAccountEntry(
      {
        store: route.store,
        listAppInstallationAccounts: route.deps.listAppInstallationAccounts,
      },
      parsed.data.githubId,
    );
    if (!entry.ok) {
      throwAllowedListFailure(entry.error);
    }
    const { readRevision } = parsed.data;
    return saveNewEntry(c, route, { kind, entry: entry.value, readRevision });
  };
}

function createRemoveEntryHandler(
  route: RouteContext,
  kind: AllowedListKind,
): Handler<AuthzEnv, "/:entryId"> {
  return async (c) => {
    const entryId = wireIdSchema.safeParse(c.req.param("entryId"));
    if (!entryId.success) {
      // An id no entry can have is an unknown entry.
      throw new NotFound();
    }
    const readRevision = wireRevisionSchema.safeParse(
      c.req.query(AllowedListQueryKeys.READ_REVISION),
    );
    if (!readRevision.success) {
      throw new BadRequest();
    }
    const listKey = LIST_KEY_BY_KIND[kind];
    await refuseDisallowedSave(
      c,
      route.saveDeps,
      listKey,
      SaveEffects.TIGHTENING,
    );

    const entry = await findAllowedEntry(route.store, kind, entryId.data);
    if (entry === undefined) {
      throw new NotFound();
    }
    const saved = await saveSettingForRequest(c, route.saveDeps, {
      change: {
        kind: SettingChangeKinds.REMOVE_ENTRY,
        listKey,
        entryId: entry.id,
      },
      readRevision: readRevision.data,
      removedEntryKey: entry.entryKey,
      effect: SaveEffects.TIGHTENING,
    });
    const body: AllowedEntryRemovedResponse = {
      revision: String(saved.revision),
    };
    return c.json(body, HttpStatuses.OK, NO_STORE);
  };
}

export function allowedListsRoute(
  deps: AllowedListsRouteDeps,
): ProductRouter<AuthzEnv> {
  const app = productRouter<AuthzEnv>();
  const store = createInstanceSettingsStore(deps.handle);
  const now = deps.now ?? (() => new Date());
  const saveDeps: SaveSettingDeps = {
    store,
    now,
    passphrase: deps.settingsPassphrase,
  };
  const route: RouteContext = { deps, store, saveDeps };

  app.use("*", sessionLayer(deps), accessStampLayer());
  app.query(
    { id: ProductQueryIds.READ_ALLOWED_LISTS, ...OPERATOR_POLICY },
    "/",
    createReadListsHandler(route),
  );
  app.query(
    { id: ProductQueryIds.FIND_ALLOWED_PERSON, ...OPERATOR_POLICY },
    "/users/lookup",
    createFindPersonHandler(route),
  );
  app.query(
    { id: ProductQueryIds.LIST_ALLOWED_ACCOUNT_CANDIDATES, ...OPERATOR_POLICY },
    "/accounts/candidates",
    createListCandidatesHandler(route),
  );
  app.action(
    { id: ProductActionIds.ADD_ALLOWED_PERSON, ...OPERATOR_POLICY },
    "/users",
    createAddPersonHandler(route),
  );
  app.action(
    { id: ProductActionIds.REMOVE_ALLOWED_PERSON, ...OPERATOR_POLICY },
    "/users/:entryId",
    createRemoveEntryHandler(route, AllowedListKinds.USERS),
  );
  app.action(
    { id: ProductActionIds.ADD_ALLOWED_ACCOUNT, ...OPERATOR_POLICY },
    "/accounts",
    createAddAccountHandler(route),
  );
  app.action(
    { id: ProductActionIds.REMOVE_ALLOWED_ACCOUNT, ...OPERATOR_POLICY },
    "/accounts/:entryId",
    createRemoveEntryHandler(route, AllowedListKinds.ACCOUNTS),
  );
  return app;
}
