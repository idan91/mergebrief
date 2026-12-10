// `PUT /api/instance-settings/link-fetch`: the link fetching form, saved as
// one by an Operator on a browser session. A body the file's own schema
// refuses answers 400 before the save rules, so it never costs a passphrase
// try; the effect is judged against the stored form, read through the
// worker's reader, so a stored value that does not parse counts as off.
import {
  ApiErrorCodes,
  LinkFetchBounds,
  ProductActionIds,
  decideLinkFetchEffect,
  type LinkFetchSavedResponse,
} from "contract";
import {
  readStoredLinkFetch,
  validateLinkFetchBlock,
} from "generators/link-fetch";
import type { Handler } from "hono";
import {
  createInstanceSettingsStore,
  type InstanceSettingsStore,
} from "persistence";
import { HttpStatuses } from "types/http";
import { InstanceConfigKeys } from "types/instance-config";
import type { LinkFetchPolicy } from "types/link-fetch";
import { accessStampLayer, sessionLayer } from "../../access/session-layer";
import type { AuthzEnv } from "../../access/types";
import { saveSettingsForRequest } from "../../instance-settings";
import type { SaveSettingDeps } from "../../instance-settings/types";
import {
  productRouter,
  type ProductRouter,
} from "../../product-operations/product-router";
import { BadRequest } from "../../shared-errors/api-error";
import { NO_STORE, OPERATOR_POLICY } from "../setting-values/consts";
import { chooseStaleCheckRevision } from "../setting-values/logic/save-effect";
import { readBody } from "../setting-values/save-value";
import type { SettingValuesRouteDeps } from "../setting-values/types";
import { dedupeHosts, listLinkFetchChanges } from "./logic/changes";

/** What the audit row names as the setting saved: the whole form. */
const AUDIT_SETTING = "link-fetch";
/** How the audit row writes a stored form that does not parse. */
const UNREADABLE_TOKEN = "unreadable";

interface RouteContext {
  readonly store: InstanceSettingsStore;
  readonly saveDeps: SaveSettingDeps;
}

/** Whether the form names its mode: the file's schema fills in `public` for a block that leaves it out, and a save never widens by omission. */
function namesMode(value: unknown): boolean {
  return typeof value === "object" && value !== null && "mode" in value;
}

function createSaveHandler(route: RouteContext): Handler<AuthzEnv> {
  return async (c) => {
    const body = await readBody(c);
    if (!namesMode(body.value)) {
      throw new BadRequest(ApiErrorCodes.LINK_FETCH_INVALID);
    }
    const parsed = validateLinkFetchBlock(body.value);
    if (!parsed.ok) {
      // The issues name fields and reasons, never a host sent.
      c.get("logger").info(
        "instance settings: a link fetching save was refused",
        { issues: parsed.error.issues },
      );
      throw new BadRequest(ApiErrorCodes.LINK_FETCH_INVALID);
    }
    const next: LinkFetchPolicy = {
      ...parsed.value,
      hosts: dedupeHosts(parsed.value.hosts),
    };
    if (next.hosts.length > LinkFetchBounds.MAX_HOSTS) {
      throw new BadRequest(ApiErrorCodes.LINK_FETCH_INVALID);
    }

    const current = await route.store.read();
    const stored = readStoredLinkFetch(current);
    const isUnreadable = stored.unreadableKeys.length > 0;
    const saved = await saveSettingsForRequest(c, route.saveDeps, {
      changes: listLinkFetchChanges(
        current.entries.get(InstanceConfigKeys.LINK_FETCH_HOSTS) ?? [],
        next,
      ),
      readRevision: chooseStaleCheckRevision(
        body.readRevision,
        current.revision,
      ),
      effect: decideLinkFetchEffect(stored.policy, next),
      setting: AUDIT_SETTING,
      // A host has dots, which no ledger token takes: the row keeps the mode.
      valueChange: {
        oldValue: isUnreadable ? UNREADABLE_TOKEN : stored.policy.mode,
        newValue: next.mode,
      },
    });
    const response: LinkFetchSavedResponse = {
      revision: String(saved.revision),
      value: next,
    };
    return c.json(response, HttpStatuses.OK, NO_STORE);
  };
}

export function linkFetchRoute(
  deps: SettingValuesRouteDeps,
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

  app.use("/", sessionLayer(deps), accessStampLayer());
  app.action(
    { id: ProductActionIds.SET_LINK_FETCH, ...OPERATOR_POLICY },
    "/",
    createSaveHandler(route),
  );
  return app;
}
