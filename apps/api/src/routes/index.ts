// The `/api` router; composition only, no handlers. Every path inside a
// route file is its LOCAL segment; `/api` itself exists in exactly one line
// of app.ts.
import type { LoadedInstancePolicy } from "generators/instance-policy";
import type { LoadedInstanceConfig } from "generators/instance-config";
import type { Logger } from "logging";
import {
  createInstanceSettingsReader,
  createInstanceSettingsStore,
  type AppDatabase,
} from "persistence";
import type { RequestLogVariables } from "../request-logging";
import type { AllowedAccessSource } from "../instance-settings/allowed-access";
import { toAttachmentLimitsInEffect } from "../instance-settings/attachment-limits";
import {
  createSettingsSettingValues,
  type SettingValuesSource,
} from "../instance-settings/setting-values";
import type { SettingsPassphrase } from "../instance-settings/settings-passphrase";
import type { AuditEmitConfig } from "../product-operations/audit";
import {
  productRouter,
  type ProductRouter,
} from "../product-operations/product-router";
import { authRoutes } from "./auth";
import { createInstanceAccessCheck } from "../access/instance-access";
import { createAccessibleInstallationsResolver } from "./auth/accessible-installations";
import { createRunningRenewals } from "./auth/session/logic/running-renewals";
import type { AuthDeps, RunningRenewals } from "./auth/session/types";
import { generateRoute } from "./generate";
import { inboxRoutes } from "./inbox";
import { localBriefsRoutes } from "./local-briefs";
import type { OpenPullRequest } from "brief-core/pr-stack";
import type { OperatorTokenSource } from "github";
import type { Provider } from "types/generator-config";
import { INBOX_OPEN_PULLS_CACHE_MAX_ENTRIES } from "./inbox/consts";
import { createTtlCache } from "./ttl-cache";
import type {
  InstallationBinder,
  InstallationPresenceReader,
} from "../access/types";
import type { UpdateCheck, VersionSnapshot } from "../update-check";
import { allowedListsRoute } from "./allowed-lists";
import type { AppInstallationAccountsReader } from "./allowed-lists/types";
import { capabilitiesRoute } from "./capabilities";
import { connectionsRoute } from "./connections";
import { instanceConfigRoute } from "./instance-config";
import { providerModelsRoute } from "./provider-models";
import { spendRoute } from "./spend";
import { createInstallationResolver } from "./installation-resolver";
import type { ExplanationRouteDeps } from "./repos/pr/explanation/types";
import { reposRoutes } from "./repos";
import { jiraLinkHostsRoute } from "./jira-link-hosts";
import { linkFetchRoute } from "./link-fetch";
import { settingValuesRoute } from "./setting-values";
import { trackersRoute } from "./trackers";
import { triggerConditionsRoute } from "./trigger-conditions";
import type {
  CommittedLookupBudgetLimits,
  ReadAttachmentLimits,
} from "./repos/pr/attachments/types";
import { versionDismissRoutes, versionRoute } from "./version";
import {
  stampVersionHeader,
  type VersionHeaderVariables,
} from "./version-header";
import { webhookRoute } from "./webhook";

/** The /api root env: the request log plus the principal the header reads. */
export interface ApiRoutesEnv {
  readonly Variables: RequestLogVariables & VersionHeaderVariables;
}

export interface AppDeps extends ExplanationRouteDeps {
  readonly handle: AppDatabase;
  readonly webhookSecret: string;
  /** Routes reach the per-request child via `c.get("logger")`, never a global. */
  readonly logger: Logger;
  /** Absent means enabled. */
  readonly reviewDispatchEnabled?: boolean;
  /** Reviewer-auth bundle (OAuth creds, crypto boundary, cookie/redirect policy). */
  readonly auth: AuthDeps;
  /** The App's GitHub on one Installation, bound per request that needs it. */
  readonly bindInstallationGitHub: InstallationBinder;
  /** The App-JWT presence read a destructive webhook event confirms against. */
  readonly readInstallationPresence: InstallationPresenceReader;
  /** The accounts the App is installed on, read on the App's own JWT; an Operator picks `allowed.accounts` from them. */
  readonly listAppInstallationAccounts: AppInstallationAccountsReader;
  /** The clock a settings save's sign-in age is judged on; omitted = the wall clock. */
  readonly now?: () => Date;
  /** `SETTINGS_PASSPHRASE`, which every loosening settings save then needs; omitted = none. */
  readonly settingsPassphrase?: SettingsPassphrase | undefined;
  /** Overrides the confirmation bound, so a test can time out in milliseconds. */
  readonly webhookConfirmationTimeoutMs?: number;
  /** Exposed by GET /api/version for skew visibility. */
  readonly serverVersion?: string;
  /** The release check `GET /api/version` reads; absent answers `{version}` only. */
  readonly updateCheck?: UpdateCheck;
  /** The daily cap and the draft wait, read before each use; omitted = read from the Instance settings on `handle`. */
  readonly settingValues?: SettingValuesSource;
  /** GitHub user ids of the Instance's Operators; omitted = nobody. */
  readonly operatorIds?: LoadedInstancePolicy["operatorIds"];
  /** Who besides Operators may use the instance, read before each use; omitted = nobody. */
  readonly allowedAccess?: AllowedAccessSource;
  /** The whole Instance config the Operator's Instance tab reads; omitted = the zero-config defaults. */
  readonly instanceConfig?: LoadedInstanceConfig;
  /** `SETTINGS_KEY_REF`: the env var NAME a saved Connection is sealed under, through `auth.keyProvider`; omitted = the default name. */
  readonly settingsKeyRef?: string;
  /** The provider key variables the environment sets, by name: the Instance tab names one a Connection replaced; omitted = none. */
  readonly providerKeyVariables?: ReadonlySet<string> | undefined;
  /** The generator providers this Instance can run: the API providers in the shipped image, every provider from a checkout; omitted = every provider. */
  readonly generatorProviders?: readonly Provider[] | undefined;
  /** Audit knobs from persistence config; omitted = private writes on. */
  readonly audit?: AuditEmitConfig;
  /**
   * The URL fallback token's Connection, opened per call for its owner only.
   * Absent disables the fallback.
   */
  readonly operatorToken?: OperatorTokenSource | undefined;
  /** The App's URL name (`GITHUB_APP_SLUG`); the Inbox builds its Install link from it. */
  readonly githubAppSlug?: string | undefined;
  /** The attachment limits in effect, read before each upload and media read; omitted = read from the Instance settings through `settingValues`. */
  readonly readAttachmentLimits?: ReadAttachmentLimits;
  /** Per-viewer GitHub calls the committed-file read may make; omitted = the defaults. */
  readonly committedLookupBudget?: CommittedLookupBudgetLimits;
  /** The dev-only local Brief directory, absolute; absent answers its paths 404. */
  readonly localBriefsDir?: string | undefined;
}

/** The deps every route sees: the settings-backed values resolved once, so every route shares one reader's cache, and the one set of running token renewals. */
interface RouteDeps extends AppDeps {
  readonly settingValues: SettingValuesSource;
  readonly readAttachmentLimits: ReadAttachmentLimits;
  readonly runningRenewals: RunningRenewals;
}

function resolveRouteDeps(deps: AppDeps): RouteDeps {
  const settingValues =
    deps.settingValues ??
    createSettingsSettingValues(
      createInstanceSettingsReader(createInstanceSettingsStore(deps.handle)),
      deps.logger,
    );
  const readAttachmentLimits =
    deps.readAttachmentLimits ??
    (async () =>
      toAttachmentLimitsInEffect(
        (await settingValues.read()).attachmentLimits,
      ));
  return {
    ...deps,
    settingValues,
    readAttachmentLimits,
    runningRenewals: createRunningRenewals(),
  };
}

/** Compose the `/api` router over injected deps. */
export function apiRoutes(appDeps: AppDeps): ProductRouter<ApiRoutesEnv> {
  const deps = resolveRouteDeps(appDeps);
  const app = productRouter<ApiRoutesEnv>();
  const serverVersion = deps.serverVersion ?? "dev";
  app.use(stampVersionHeader<ApiRoutesEnv>(serverVersion));
  app.route("/webhooks", webhookRoute(deps));
  // ONE instance of each resolver: every route shares the reachable-set and
  // allowed-set caches, so one GitHub walk serves them all inside the TTL.
  const installations = createAccessibleInstallationsResolver();
  const resolver = createInstallationResolver(installations);
  const instanceAccess = createInstanceAccessCheck(deps, installations);
  // The Inbox's own open-PR lists, viewer token only: the Brief page's stack
  // read may fill its cache through the operator PAT, and a list the viewer
  // cannot see must never place their rows.
  const inboxOpenPullsCache = createTtlCache<readonly OpenPullRequest[]>(
    INBOX_OPEN_PULLS_CACHE_MAX_ENTRIES,
  );
  app.route("/auth", authRoutes(deps, instanceAccess));
  const readSnapshot = (): VersionSnapshot =>
    deps.updateCheck === undefined
      ? { version: serverVersion }
      : deps.updateCheck.snapshot();
  const versionDeps = { ...deps, readSnapshot };
  app.route("/version", versionRoute(versionDeps));
  app.route("/version/dismiss", versionDismissRoutes(versionDeps));
  app.route("/capabilities", capabilitiesRoute(deps));
  app.route("/spend", spendRoute(deps));
  app.route("/instance-config", instanceConfigRoute(deps));
  app.route("/instance-settings/allowed", allowedListsRoute(deps));
  app.route(
    "/instance-settings/connections/jira/link-hosts",
    jiraLinkHostsRoute(deps),
  );
  app.route("/instance-settings/connections", connectionsRoute(deps));
  app.route("/instance-settings/models", providerModelsRoute(deps));
  app.route(
    "/instance-settings/trigger-conditions",
    triggerConditionsRoute(deps),
  );
  app.route("/instance-settings/link-fetch", linkFetchRoute(deps));
  app.route("/instance-settings/trackers", trackersRoute(deps));
  app.route("/instance-settings", settingValuesRoute(deps));
  app.route("/repos", reposRoutes(deps, resolver, instanceAccess));
  // Session-gated only: the pasted URL's repo is outside the installation
  // model, so the engine's viewer-token fetch is the access check.
  app.route("/generate", generateRoute(deps, instanceAccess));
  app.route(
    "/inbox",
    inboxRoutes(deps, {
      installations,
      repos: resolver,
      openPullsCache: inboxOpenPullsCache,
    }),
  );
  app.route("/local-briefs", localBriefsRoutes(deps));
  return app;
}
