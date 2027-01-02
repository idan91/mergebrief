import { createInstanceSettingsStore, type AppDatabase } from "persistence";
import type { SettingsPassphrase } from "./settings-passphrase";
import type { SettingSaveContext } from "./types";

interface SaveContextDeps {
  readonly handle: AppDatabase;
  /** The clock a save's sign-in age is judged on; omitted = the wall clock. */
  readonly now?: (() => Date) | undefined;
  readonly settingsPassphrase?: SettingsPassphrase | undefined;
}

export function buildSettingSaveContext(
  deps: SaveContextDeps,
): SettingSaveContext {
  const store = createInstanceSettingsStore(deps.handle);
  const now = deps.now ?? (() => new Date());
  return {
    store,
    saveDeps: { store, now, passphrase: deps.settingsPassphrase },
  };
}
