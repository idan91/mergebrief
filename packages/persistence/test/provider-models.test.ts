// The stored models: one provider's list is replaced whole, and read back in
// the order the worker stored it.
import {
  ConnectionStates,
  ConnectionTypes,
  ModelLifecycles,
  type ConnectionState,
  type ProviderConnectionType,
} from "types/connections";
import { describe, expect, it } from "vitest";
import { createProviderModelStore } from "../src/stores/provider-models";
import { PROVIDER_MODEL_INSERT_CHUNK } from "../src/stores/provider-models/consts";
import type {
  ProviderConnectionRef,
  ProviderModelInput,
} from "../src/stores/provider-models/types";
import { seedConnection } from "../src/testing";
import {
  TEST_KEY_PROVIDER,
  TEST_KEY_REF,
  expectCheckViolation,
  registerSharedPglite,
} from "./helpers";

const shared = registerSharedPglite();

const RELEASED = new Date("2026-01-01T00:00:00.000Z");
const RETIRES = new Date("2027-01-01T00:00:00.000Z");

function makeModel(
  id: string,
  rank: number,
  overrides: Partial<ProviderModelInput> = {},
): ProviderModelInput {
  return { id, rank, isLead: false, ...overrides };
}

function openStore() {
  return createProviderModelStore(shared.handle);
}

/** The row a check read the list for, in the state its verdict left it. */
async function seedChecked(
  type: ProviderConnectionType,
  state: ConnectionState = ConnectionStates.ACTIVE,
): Promise<ProviderConnectionRef> {
  const row = await seedConnection(shared.handle, {
    type,
    state,
    secret: "sk-not-a-real-key-0123456789abcdef",
    keyProvider: TEST_KEY_PROVIDER,
    keyRef: TEST_KEY_REF,
  });
  return { id: row.id, type };
}

describe("replacing a provider's stored models", () => {
  it("stores every fact of a model and reads the list back in rank order", async () => {
    const store = openStore();
    const checked = await seedChecked(ConnectionTypes.ANTHROPIC);

    const stored = await store.replace(checked, [
      makeModel("claude-second", 1),
      makeModel("claude-first", 0, {
        displayName: "Claude First",
        releasedAt: RELEASED,
        retiresAt: RETIRES,
        line: "opus",
        lifecycle: ModelLifecycles.DEPRECATED,
        isLead: true,
      }),
    ]);
    const listing = await store.list(ConnectionTypes.ANTHROPIC);

    expect(stored).toBe(2);
    expect(listing.refreshedAt).toBeInstanceOf(Date);
    expect(listing.models).toEqual([
      {
        id: "claude-first",
        displayName: "Claude First",
        releasedAt: RELEASED,
        retiresAt: RETIRES,
        line: "opus",
        lifecycle: ModelLifecycles.DEPRECATED,
        rank: 0,
        isLead: true,
      },
      { id: "claude-second", rank: 1, isLead: false },
    ]);
  });

  it("puts the new list in place of the old one", async () => {
    const store = openStore();
    const checked = await seedChecked(ConnectionTypes.OPENAI);
    await store.replace(checked, [
      makeModel("gpt-old", 0),
      makeModel("gpt-kept", 1),
    ]);

    await store.replace(checked, [makeModel("gpt-kept", 0)]);

    const listing = await store.list(ConnectionTypes.OPENAI);
    expect(listing.models.map((model) => model.id)).toEqual(["gpt-kept"]);
  });

  it("leaves every other provider's list alone", async () => {
    const store = openStore();
    await store.replace(await seedChecked(ConnectionTypes.OPENAI), [
      makeModel("shared-id", 0),
    ]);

    await store.replace(await seedChecked(ConnectionTypes.OPENROUTER), [
      makeModel("shared-id", 0),
    ]);

    const openAi = await store.list(ConnectionTypes.OPENAI);
    expect(openAi.models.map((model) => model.id)).toEqual(["shared-id"]);
  });

  it("keeps the stored list when the new one holds no model", async () => {
    const store = openStore();
    const checked = await seedChecked(ConnectionTypes.OPENAI);
    await store.replace(checked, [makeModel("gpt-kept", 0)]);
    const before = await store.list(ConnectionTypes.OPENAI);

    const stored = await store.replace(checked, []);

    expect(stored).toBe(0);
    expect(await store.list(ConnectionTypes.OPENAI)).toEqual(before);
  });

  it("stores a list longer than one insert holds", async () => {
    const store = openStore();
    const count = PROVIDER_MODEL_INSERT_CHUNK * 2 + 1;
    const models = Array.from({ length: count }, (_, rank) =>
      makeModel(`author/model-${String(rank)}`, rank),
    );

    const stored = await store.replace(
      await seedChecked(ConnectionTypes.OPENROUTER),
      models,
    );

    const listing = await store.list(ConnectionTypes.OPENROUTER);
    expect(stored).toBe(count);
    expect(listing.models).toHaveLength(count);
    expect(listing.models.at(-1)?.rank).toBe(count - 1);
  });
});

describe("clearing a provider's stored models", () => {
  it("deletes the provider's list and leaves every other provider's", async () => {
    const store = openStore();
    const checked = await seedChecked(ConnectionTypes.OPENAI);
    await store.replace(checked, [makeModel("gpt-earlier", 0)]);
    const other = await seedChecked(ConnectionTypes.ANTHROPIC);
    await store.replace(other, [makeModel("claude-kept", 0)]);

    await store.clear(checked);

    expect(await store.list(ConnectionTypes.OPENAI)).toEqual({
      refreshedAt: undefined,
      models: [],
    });
    const kept = await store.list(ConnectionTypes.ANTHROPIC);
    expect(kept.models.map((model) => model.id)).toEqual(["claude-kept"]);
  });

  it("deletes nothing for a row retired while its check ran", async () => {
    const store = openStore();
    const live = await seedChecked(ConnectionTypes.OPENAI);
    await store.replace(live, [makeModel("gpt-kept", 0)]);
    const retired = await seedChecked(
      ConnectionTypes.OPENAI,
      ConnectionStates.RETIRED,
    );

    await store.clear(retired);

    const kept = await store.list(ConnectionTypes.OPENAI);
    expect(kept.models.map((model) => model.id)).toEqual(["gpt-kept"]);
  });
});

describe("a list from a check whose verdict did not land", () => {
  async function seedStoredList(): Promise<void> {
    const earlier = await seedChecked(
      ConnectionTypes.ANTHROPIC,
      ConnectionStates.RETIRED,
    );
    await shared.harness.raw(
      `insert into provider_model (provider, model_id, provider_rank, is_lead, refreshed_at)
         values ($1, 'claude-stored-earlier', 0, true, now())`,
      [earlier.type],
    );
  }

  it.each([ConnectionStates.PENDING, ConnectionStates.RETIRED])(
    "stores nothing for a %s row and answers 0",
    async (state) => {
      await seedStoredList();
      const store = openStore();
      const before = await store.list(ConnectionTypes.ANTHROPIC);
      const checked = await seedChecked(ConnectionTypes.ANTHROPIC, state);

      const stored = await store.replace(checked, [makeModel("claude-new", 0)]);

      expect(stored).toBe(0);
      expect(await store.list(ConnectionTypes.ANTHROPIC)).toEqual(before);
    },
  );

  it("stores nothing for a row that is gone", async () => {
    await seedStoredList();
    const store = openStore();
    const before = await store.list(ConnectionTypes.ANTHROPIC);
    const checked = await seedChecked(ConnectionTypes.ANTHROPIC);
    await shared.harness.raw("delete from connection where id = $1", [
      checked.id,
    ]);

    const stored = await store.replace(checked, [makeModel("claude-new", 0)]);

    expect(stored).toBe(0);
    expect(await store.list(ConnectionTypes.ANTHROPIC)).toEqual(before);
  });

  it.each([ConnectionStates.ACTIVE, ConnectionStates.FAILING])(
    "stores nothing for a rejected row while the type holds a %s key",
    async (liveState) => {
      await seedStoredList();
      const store = openStore();
      const before = await store.list(ConnectionTypes.ANTHROPIC);
      await seedChecked(ConnectionTypes.ANTHROPIC, liveState);
      const rejected = await seedChecked(
        ConnectionTypes.ANTHROPIC,
        ConnectionStates.REJECTED,
      );

      const stored = await store.replace(rejected, [
        makeModel("claude-new", 0),
      ]);

      expect(stored).toBe(0);
      expect(await store.list(ConnectionTypes.ANTHROPIC)).toEqual(before);
    },
  );

  it.each([
    ConnectionStates.ACTIVE,
    ConnectionStates.FAILING,
    ConnectionStates.REJECTED,
  ])("stores the list for a %s row", async (state) => {
    const store = openStore();
    const checked = await seedChecked(ConnectionTypes.ANTHROPIC, state);

    const stored = await store.replace(checked, [makeModel("claude-new", 0)]);

    expect(stored).toBe(1);
    const listing = await store.list(ConnectionTypes.ANTHROPIC);
    expect(listing.models.map((model) => model.id)).toEqual(["claude-new"]);
  });
});

describe("reading a provider with no stored list", () => {
  it("answers no model and no refresh time", async () => {
    const listing = await openStore().list(ConnectionTypes.ANTHROPIC);

    expect(listing).toEqual({ refreshedAt: undefined, models: [] });
  });
});

describe("the provider_model table's own rules", () => {
  it("refuses a model with no id", async () => {
    await expectCheckViolation(
      openStore().replace(await seedChecked(ConnectionTypes.OPENAI), [
        makeModel("", 0),
      ]),
      "provider_model_model_id_check",
    );
  });

  it("refuses a provider that is no Connection type", async () => {
    await expectCheckViolation(
      shared.harness.raw(
        `insert into provider_model (provider, model_id, provider_rank, is_lead, refreshed_at)
           values ('nobody', 'm', 0, false, now())`,
      ),
      "provider_model_provider_check",
    );
  });

  it("refuses a lifecycle outside the vocabulary", async () => {
    await expectCheckViolation(
      shared.harness.raw(
        `insert into provider_model (provider, model_id, lifecycle, provider_rank, is_lead, refreshed_at)
           values ('anthropic', 'm', 'unheard-of', 0, false, now())`,
      ),
      "provider_model_lifecycle_check",
    );
  });
});
