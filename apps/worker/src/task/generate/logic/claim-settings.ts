import {
  ConnectionUnavailableError,
  RunSettingsError,
  type RunSettings,
} from "../../../run-settings";
import { isSameRunModel } from "../../../run-settings/utils";
import type { RunContext } from "../types";
import { getBriefSpan } from "./generation-parts";
import type { RunModel } from "types/generations";

/**
 * Whether no retry builds the pinned block: its Connection is gone, or the
 * block is refused for good, as a provider this release does not know is. A
 * key the provider refuses is not this: the Connection is still there, and a
 * new key brings the parts' provider back.
 */
function isUnbuildableForGood(error: unknown): boolean {
  if (error instanceof ConnectionUnavailableError) {
    return true;
  }
  return error instanceof RunSettingsError && !error.transient;
}

/**
 * The reading pinned to the stored parts' writer, or `undefined` when that
 * provider and model cannot be built for good.
 */
async function readPinnedSettings(
  context: RunContext,
  writer: RunModel,
): Promise<RunSettings | undefined> {
  try {
    return await context.deps.runSettings.read(writer);
  } catch (error) {
    if (isUnbuildableForGood(error)) {
      return undefined;
    }
    throw error;
  }
}

/**
 * The claim's one settings reading. A span that holds parts is read pinned to
 * the provider and model that wrote them, so the brief never mixes two
 * models; every other value is the newest. Only when that block cannot be
 * built for good does the run take the newest reading whole, and one that
 * does not build either throws, so the parts stay. Nothing is deleted ahead
 * of the claim: the run that wins it wipes the parts another model wrote.
 */
export async function readClaimSettings(
  context: RunContext,
): Promise<RunSettings> {
  const { deps, parts, existingBrief, log } = context;
  if (existingBrief !== undefined) {
    return deps.runSettings.read();
  }
  const writer = await parts.readRunModel(getBriefSpan(context));
  if (writer === undefined) {
    return deps.runSettings.read();
  }
  const pinned = await readPinnedSettings(context, writer);
  if (pinned !== undefined) {
    return pinned;
  }

  const newest = await deps.runSettings.read();
  if (isSameRunModel(newest.runModel, writer)) {
    return newest;
  }
  log.warn(
    "generate: the provider and model that wrote the stored part(s) can no longer run, taking the newest reading",
    { provider: writer.provider, model: writer.model },
  );
  return newest;
}
