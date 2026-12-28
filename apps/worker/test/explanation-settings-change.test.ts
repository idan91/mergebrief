import { ExplanationModes } from "brief-core/explanation-policy";
import { expect, it } from "vitest";
import { seedJourney } from "./explanation-journey/helpers";
import { harness, setUpHarness } from "./generate/helpers";

setUpHarness();

const SAVES = [
  [ExplanationModes.OFF, "disabled"],
  [ExplanationModes.AUTOMATIC, "settings-changed"],
] as const;

it.each(SAVES)(
  "says why a save of %s stopped a waiting run",
  async (mode, reason) => {
    const journey = await seedJourney(harness.handle, "");
    const { id } = await journey.request();
    await journey.setMode(mode);
    await journey.replay(id);

    expect(await journey.status(id)).toMatchObject({ state: "failed", reason });
    expect(journey.fetch).not.toHaveBeenCalled();
  },
);

it.each(SAVES)(
  "says why a save of %s stopped a run being counted",
  async (mode, reason) => {
    const journey = await seedJourney(harness.handle, "");
    const { id } = await journey.request();
    journey.fetch.mockImplementationOnce(async () => {
      await journey.setMode(mode);
      return Response.json({
        object: "response.input_tokens",
        input_tokens: 700,
      });
    });
    await journey.replay(id);

    expect(await journey.status(id)).toMatchObject({ state: "failed", reason });
    expect(await journey.countCharges()).toBe(0);
  },
);

it("keeps the reason of a run that lost its access", async () => {
  const journey = await seedJourney(harness.handle, "");
  const { id } = await journey.request();
  journey.authorize.mockResolvedValue(undefined);
  await journey.replay(id);

  expect(await journey.status(id)).toMatchObject({ reason: "unavailable" });
});
