// The stored models: one provider's list is replaced whole, and read back in
// the order the worker stored it.
import { ConnectionTypes, ModelLifecycles } from "types/connections";
import { describe, expect, it } from "vitest";
import { createProviderModelStore } from "../src/stores/provider-models";
import { PROVIDER_MODEL_INSERT_CHUNK } from "../src/stores/provider-models/consts";
import type { ProviderModelInput } from "../src/stores/provider-models/types";
import { expectCheckViolation, registerSharedPglite } from "./helpers";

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

describe("replacing a provider's stored models", () => {
  it("stores every fact of a model and reads the list back in rank order", async () => {
    const store = openStore();

    const stored = await store.replace(ConnectionTypes.ANTHROPIC, [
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
    await store.replace(ConnectionTypes.OPENAI, [
      makeModel("gpt-old", 0),
      makeModel("gpt-kept", 1),
    ]);

    await store.replace(ConnectionTypes.OPENAI, [makeModel("gpt-kept", 0)]);

    const listing = await store.list(ConnectionTypes.OPENAI);
    expect(listing.models.map((model) => model.id)).toEqual(["gpt-kept"]);
  });

  it("leaves every other provider's list alone", async () => {
    const store = openStore();
    await store.replace(ConnectionTypes.OPENAI, [makeModel("shared-id", 0)]);

    await store.replace(ConnectionTypes.OPENROUTER, [
      makeModel("shared-id", 0),
    ]);

    const openAi = await store.list(ConnectionTypes.OPENAI);
    expect(openAi.models.map((model) => model.id)).toEqual(["shared-id"]);
  });

  it("keeps the stored list when the new one holds no model", async () => {
    const store = openStore();
    await store.replace(ConnectionTypes.OPENAI, [makeModel("gpt-kept", 0)]);
    const before = await store.list(ConnectionTypes.OPENAI);

    const stored = await store.replace(ConnectionTypes.OPENAI, []);

    expect(stored).toBe(0);
    expect(await store.list(ConnectionTypes.OPENAI)).toEqual(before);
  });

  it("stores a list longer than one insert holds", async () => {
    const store = openStore();
    const count = PROVIDER_MODEL_INSERT_CHUNK * 2 + 1;
    const models = Array.from({ length: count }, (_, rank) =>
      makeModel(`author/model-${String(rank)}`, rank),
    );

    const stored = await store.replace(ConnectionTypes.OPENROUTER, models);

    const listing = await store.list(ConnectionTypes.OPENROUTER);
    expect(stored).toBe(count);
    expect(listing.models).toHaveLength(count);
    expect(listing.models.at(-1)?.rank).toBe(count - 1);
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
      openStore().replace(ConnectionTypes.OPENAI, [makeModel("", 0)]),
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
