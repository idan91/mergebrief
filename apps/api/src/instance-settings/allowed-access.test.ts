// The two `allowed` lists read from the Instance settings before each use.
import {
  createInstanceSettingsReader,
  createInstanceSettingsStore,
  SettingChangeKinds,
  type InstanceSettingsStore,
} from "persistence";
import { InstanceConfigKeys } from "types/instance-config";
import { describe, expect, it } from "vitest";
import { registerSharedPglite } from "../../test/shared-pglite";
import { createSettingsAllowedAccess } from "./allowed-access";

const harness = registerSharedPglite();

function openSource(store: InstanceSettingsStore) {
  return createSettingsAllowedAccess(createInstanceSettingsReader(store));
}

async function addEntry(
  store: InstanceSettingsStore,
  listKey: string,
  entryKey: string,
): Promise<bigint> {
  const saved = await store.save({
    change: {
      kind: SettingChangeKinds.ADD_ENTRY,
      listKey,
      entryKey,
      value: null,
    },
    readRevision: await store.readRevision(),
  });
  if (!saved.ok || saved.value.entryId === undefined) {
    throw new Error("fixture entry was not added");
  }
  return saved.value.entryId;
}

describe("createSettingsAllowedAccess", () => {
  it("reads each list's ids from its own entries", async () => {
    const store = createInstanceSettingsStore(harness.handle);
    await addEntry(store, InstanceConfigKeys.ALLOWED_USERS, "4100");
    await addEntry(store, InstanceConfigKeys.ALLOWED_ACCOUNTS, "9919");

    const allowed = await openSource(store).read();

    expect([...allowed.users]).toEqual([4100n]);
    expect([...allowed.accounts]).toEqual([9919n]);
  });

  it("names nobody on an instance with no settings", async () => {
    const store = createInstanceSettingsStore(harness.handle);

    const allowed = await openSource(store).read();

    expect(allowed.users.size).toBe(0);
    expect(allowed.accounts.size).toBe(0);
  });

  it("drops a person on the read after their removal", async () => {
    const store = createInstanceSettingsStore(harness.handle);
    const entryId = await addEntry(
      store,
      InstanceConfigKeys.ALLOWED_USERS,
      "4100",
    );
    const source = openSource(store);
    const before = await source.read();

    await store.save({
      change: {
        kind: SettingChangeKinds.REMOVE_ENTRY,
        listKey: InstanceConfigKeys.ALLOWED_USERS,
        entryId,
      },
      readRevision: await store.readRevision(),
    });
    const after = await source.read();

    expect(before.users.has(4100n)).toBe(true);
    expect(after.users.has(4100n)).toBe(false);
  });

  it("hands back the same lists while the settings stand", async () => {
    const store = createInstanceSettingsStore(harness.handle);
    await addEntry(store, InstanceConfigKeys.ALLOWED_USERS, "4100");
    const source = openSource(store);

    const first = await source.read();
    const second = await source.read();

    expect(second).toBe(first);
  });

  it("names nobody for an entry whose key is no GitHub id", async () => {
    const store = createInstanceSettingsStore(harness.handle);
    await addEntry(store, InstanceConfigKeys.ALLOWED_USERS, "octocat");
    await addEntry(store, InstanceConfigKeys.ALLOWED_USERS, "0");

    const allowed = await openSource(store).read();

    expect(allowed.users.size).toBe(0);
  });
});
