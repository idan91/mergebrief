import type { InstanceSettingsReader, StoredSettingEntry } from "persistence";
import { InstanceConfigKeys } from "types/instance-config";
import { describe, expect, it } from "vitest";
import { createSettingsPushPolicy } from "../src/push-policy";

const OPERATOR_ID = 11n;
const LISTED_ID = 22n;
const UNLISTED_ID = 33n;
const DRAFT_WAIT_SECONDS = 600;

function stubReader(
  settings: [string, unknown][] = [],
): InstanceSettingsReader {
  return {
    read: () =>
      Promise.resolve({
        revision: 1n,
        settings: new Map(settings),
        entries: new Map<string, StoredSettingEntry[]>([
          [
            InstanceConfigKeys.ALLOWED_ACCOUNTS,
            [{ id: 1n, entryKey: String(LISTED_ID), value: null }],
          ],
        ]),
      }),
  };
}

describe("createSettingsPushPolicy", () => {
  it.each([
    ["an Operator's repository", OPERATOR_ID, true],
    ["a listed account", LISTED_ID, true],
    ["an unlisted account", UNLISTED_ID, false],
    ["an owner GitHub did not name", undefined, false],
  ])("reads %s as listed or not", async (_case, ownerId, listed) => {
    const policy = createSettingsPushPolicy(
      stubReader(),
      new Set([OPERATOR_ID]),
    );

    const { accountListed } = await policy.read(ownerId);

    expect(accountListed).toBe(listed);
  });

  it("reads the draft wait, absent while it is off", async () => {
    const waiting = createSettingsPushPolicy(
      stubReader([[InstanceConfigKeys.DRAFT_DEBOUNCE, DRAFT_WAIT_SECONDS]]),
      new Set(),
    );
    const off = createSettingsPushPolicy(
      stubReader([[InstanceConfigKeys.DRAFT_DEBOUNCE, null]]),
      new Set(),
    );

    expect((await waiting.read(LISTED_ID)).draftDebounceSeconds).toBe(
      DRAFT_WAIT_SECONDS,
    );
    expect((await off.read(LISTED_ID)).draftDebounceSeconds).toBeUndefined();
  });
});
