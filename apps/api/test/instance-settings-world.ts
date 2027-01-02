import { SETTINGS_PASSPHRASE_HEADER, encodeSettingsPassphrase } from "contract";
import { makeFakeGitHub } from "github/testing";
import {
  createInstanceSettingsReader,
  createInstanceSettingsStore,
  type AppDatabase,
  type KeyProvider,
} from "persistence";
import { createApp, type ApiApp, type AppDeps } from "../src/index";
import { createSettingsPassphrase } from "../src/instance-settings/settings-passphrase";
import { createSettingsSettingValues } from "../src/instance-settings/setting-values";
import {
  REVIEWER_ID,
  SAME_ORIGIN_HEADERS,
  SECRET,
  createKeyProvider,
} from "./fixtures";
import { testLogger } from "./logging";
import {
  buildFakeAuthDeps,
  buildFakeInstallationDeps,
} from "./reviewer-github";
import type { SharedPglite } from "./shared-pglite";
import { seedSignIn } from "./sign-in";

export const PASSPHRASE = "correct horse battery";
const OPERATOR_IDS: ReadonlySet<bigint> = new Set([BigInt(REVIEWER_ID)]);

interface InstanceSettingsWorld {
  readonly kp: KeyProvider;
  readonly buildApp: (overrides?: Partial<AppDeps>) => ApiApp;
  /** The app on a host that set a settings passphrase. */
  readonly buildGuardedApp: () => ApiApp;
  readonly signInOperator: () => Promise<string>;
  readonly readRevision: () => Promise<string>;
  readonly readStored: (key: string) => Promise<unknown>;
  readonly readWrongTries: () => Promise<unknown[]>;
}

/**
 * The signed-in reviewer is the instance's Operator. `buildSuiteDeps` holds
 * what every app of one suite adds, and runs at each build.
 */
export function createInstanceSettingsWorld(
  harness: SharedPglite,
  buildSuiteDeps: () => Partial<AppDeps> = () => ({}),
): InstanceSettingsWorld {
  const kp = createKeyProvider();

  function buildApp(overrides: Partial<AppDeps> = {}): ApiApp {
    const fake = makeFakeGitHub();
    return createApp({
      logger: testLogger(),
      handle: harness.handle,
      webhookSecret: SECRET,
      auth: buildFakeAuthDeps(kp, fake),
      operatorIds: OPERATOR_IDS,
      ...buildFakeInstallationDeps(fake),
      ...buildSuiteDeps(),
      ...overrides,
    });
  }

  return {
    kp,
    buildApp,
    buildGuardedApp: () =>
      buildApp({ settingsPassphrase: createSettingsPassphrase(PASSPHRASE) }),
    signInOperator: async () => {
      const { cookie } = await seedSignIn(harness.handle, kp);
      return cookie;
    },
    readRevision: async () => {
      const store = createInstanceSettingsStore(harness.handle);
      return String(await store.readRevision());
    },
    readStored: async (key) => {
      const store = createInstanceSettingsStore(harness.handle);
      const reading = await store.read();
      return reading.settings.get(key);
    },
    readWrongTries: async () => {
      const rows = await harness.raw(
        "select wrong_tries from settings_passphrase_lock",
      );
      return rows.map((row) => row["wrong_tries"]);
    },
  };
}

/** The setting values the app reads from the database instead of defaults. */
export function buildStoredSettingValues(
  handle: AppDatabase,
): ReturnType<typeof createSettingsSettingValues> {
  const reader = createInstanceSettingsReader(
    createInstanceSettingsStore(handle),
  );
  return createSettingsSettingValues(reader, testLogger());
}

/** The passphrase goes encoded, as the settings page sends it. */
export function buildSettingsHeaders(
  cookie: string,
  passphrase?: string,
): Record<string, string> {
  const headers: Record<string, string> = {
    ...SAME_ORIGIN_HEADERS,
    Cookie: `__Host-mergebrief_session=${cookie}`,
    "content-type": "application/json",
  };
  if (passphrase !== undefined) {
    headers[SETTINGS_PASSPHRASE_HEADER] = encodeSettingsPassphrase(passphrase);
  }
  return headers;
}
