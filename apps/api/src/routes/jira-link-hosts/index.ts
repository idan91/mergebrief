// `PUT /api/instance-settings/connections/jira/link-hosts`: the hosts whose
// issue links count as the Jira site's, saved as one list by an Operator on
// a browser session, without the Jira token. The file's own check judges the
// list before the save rules, so a refusal never costs a passphrase try. A
// host only tells the Jira reader which links are the site's, so no list
// loosens the guard or tightens it.
import {
  ApiErrorCodes,
  ProductActionIds,
  type JiraLinkHostsSavedResponse,
} from "contract";
import {
  checkJiraLinkHosts,
  readStoredJiraLinkHosts,
} from "generators/tracker-connections";
import type { Context, Handler } from "hono";
import {
  SettingChangeKinds,
  createInstanceSettingsStore,
  type InstanceSettingsStore,
} from "persistence";
import { HttpStatuses } from "types/http";
import { InstanceConfigKeys } from "types/instance-config";
import { SaveEffects } from "types/instance-settings";
import { z } from "zod/v4";
import { accessStampLayer, sessionLayer } from "../../access/session-layer";
import type { AuthzEnv } from "../../access/types";
import { saveSettingForRequest } from "../../instance-settings";
import type { SaveSettingDeps } from "../../instance-settings/types";
import {
  productRouter,
  type ProductRouter,
} from "../../product-operations/product-router";
import { BadRequest } from "../../shared-errors/api-error";
import { wireRevisionSchema } from "../allowed-lists/schemas";
import { NO_STORE, OPERATOR_POLICY } from "../setting-values/consts";
import { chooseStaleCheckRevision } from "../setting-values/logic/save-effect";
import type { SettingValuesRouteDeps } from "../setting-values/types";

const KEY = InstanceConfigKeys.JIRA_LINK_HOSTS;
/** How the audit row writes a stored list that does not parse. */
const UNREADABLE_TOKEN = "unreadable";

/** Each host is any text here, so a list of the right shape that breaks the file's check answers its own code. */
const saveBodySchema = z.strictObject({
  hosts: z.array(z.string()),
  readRevision: wireRevisionSchema,
});

interface RouteContext {
  readonly store: InstanceSettingsStore;
  readonly saveDeps: SaveSettingDeps;
}

async function readSaveBody(c: Context<AuthzEnv>) {
  const raw: unknown = await c.req.json().catch(() => undefined);
  const parsed = saveBodySchema.safeParse(raw);
  if (!parsed.success) {
    throw new BadRequest();
  }
  return parsed.data;
}

function createSaveHandler(route: RouteContext): Handler<AuthzEnv> {
  return async (c) => {
    const body = await readSaveBody(c);
    const checked = checkJiraLinkHosts(body.hosts);
    if (!checked.ok) {
      // The issues name the list's positions, never a host sent.
      c.get("logger").info(
        "instance settings: a Jira link hosts save was refused",
        { issues: checked.error },
      );
      throw new BadRequest(ApiErrorCodes.JIRA_LINK_HOSTS_INVALID);
    }
    const hosts = checked.value;
    const current = await route.store.read();
    const stored = readStoredJiraLinkHosts(current.settings);

    const saved = await saveSettingForRequest(c, route.saveDeps, {
      change: { kind: SettingChangeKinds.SET_VALUE, key: KEY, value: hosts },
      readRevision: chooseStaleCheckRevision(
        body.readRevision,
        current.revision,
      ),
      effect: SaveEffects.NEITHER,
      // A host has dots, which no ledger token takes: the row keeps counts.
      valueChange: {
        oldValue: stored.unreadable
          ? UNREADABLE_TOKEN
          : String(stored.hosts.length),
        newValue: String(hosts.length),
      },
    });
    const response: JiraLinkHostsSavedResponse = {
      revision: String(saved.revision),
      hosts,
    };
    return c.json(response, HttpStatuses.OK, NO_STORE);
  };
}

export function jiraLinkHostsRoute(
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
    { id: ProductActionIds.SET_JIRA_LINK_HOSTS, ...OPERATOR_POLICY },
    "/",
    createSaveHandler(route),
  );
  return app;
}
