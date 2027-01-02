import { join } from "node:path";
import { Providers } from "types/generator-config";
import { expect, it, vi } from "vitest";
import { verifyExplanationSubscription } from "../../../src/explanation/subscription";
import { stubShimCommand } from "../../helpers";

const CLIS = [
  {
    provider: Providers.CLAUDE_CODE,
    shim: "fake-claude.cjs",
    unverifiedLogin: { SHIM_AUTH_STATUS: "logged in" },
  },
  {
    provider: Providers.CODEX,
    shim: "fake-codex.cjs",
    unverifiedLogin: { SHIM_LOGIN_STATUS: "logged in" },
  },
  {
    provider: Providers.CURSOR,
    shim: "fake-cursor.cjs",
    unverifiedLogin: { SHIM_SCENARIO: "auth-logged-out" },
  },
];

function verifyThroughShim(
  { provider, shim }: (typeof CLIS)[number],
  settings: Record<string, string> = {},
): Promise<boolean> {
  const file = join(import.meta.dirname, "../../shims", shim);
  const { command, env } = stubShimCommand(file, settings);
  return verifyExplanationSubscription({ provider, command }, env, vi.fn());
}

it.each(CLIS)("accepts a $provider login it can read", async (cli) => {
  expect(await verifyThroughShim(cli)).toBe(true);
});

it.each(CLIS)("refuses an unreadable $provider version", async (cli) => {
  expect(await verifyThroughShim(cli, { SHIM_VERSION: "dev" })).toBe(false);
});

it.each(CLIS)("refuses an unverified $provider login", async (cli) => {
  expect(await verifyThroughShim(cli, cli.unverifiedLogin)).toBe(false);
});
