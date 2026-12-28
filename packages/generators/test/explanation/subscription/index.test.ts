import {
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Efforts, Providers } from "types/generator-config";
import { expect, it, onTestFinished, vi } from "vitest";
import { CURSOR_CWD_FILES } from "../../../src/adapters/cursor";
import { sendExplanationSubscription } from "../../../src/explanation/subscription";
import { expectEmptyRemovedCwds, stubShimCommand } from "../../helpers";

const request = {
  packet: 'Instructions\r\n"change"\n1 +é\n',
  maxInputTokens: 500,
  maxOutputTokens: 200,
  timeoutMs: 8_000,
};
const answer = '  {"raw":true}\n';
const claude = {
  provider: Providers.CLAUDE_CODE,
  model: "claude-opus-5-5",
  effort: Efforts.MEDIUM,
};

function makeShim(
  name: string,
  turn: Record<string, unknown> = {},
  settings: Record<string, string> = {},
) {
  const dir = mkdtempSync(join(tmpdir(), "explanation-subscription-"));
  onTestFinished(() => rmSync(dir, { recursive: true, force: true }));
  const log = join(dir, "calls");
  const file = join(import.meta.dirname, "../../shims", `fake-${name}.cjs`);
  const turns = [{ output: answer, ...turn }];
  writeFileSync(join(dir, "turns.json"), JSON.stringify(turns));
  const { command, env } = stubShimCommand(file, {
    SHIM_SCENARIO: "scripted",
    SHIM_SCRIPT_DIR: dir,
    SHIM_CWD_LOG: log,
    HOME: dir,
    ...settings,
  });
  return { dir, log, command, env, isOutputSafe: vi.fn(() => true) };
}

it("sends the packet once through Claude Code and screens its raw answer", async () => {
  const shim = makeShim("claude");
  const result = await sendExplanationSubscription(
    { ...request, route: claude },
    {
      config: { ...claude, command: shim.command },
      env: shim.env,
      isOutputSafe: shim.isOutputSafe,
    },
  );

  expect(result).toEqual({
    ok: true,
    value: { text: answer, usage: { inputTokens: 10, outputTokens: 20 } },
  });
  expect(shim.isOutputSafe).toHaveBeenCalledWith(answer);
  const stdin = join(shim.dir, "stdin-0.txt");
  expect(readFileSync(stdin, "utf8")).toBe(request.packet);
  const calls = expectEmptyRemovedCwds(shim.log, "explanation-");
  expect(calls).toHaveLength(1);
  expect(calls[0]?.argv).toEqual([
    "-p",
    "--output-format",
    "stream-json",
    "--verbose",
    "--no-session-persistence",
    "--setting-sources",
    "",
    "--strict-mcp-config",
    "--disable-slash-commands",
    "--tools",
    "",
    "--max-turns",
    "1",
    "--model",
    claude.model,
    "--effort",
    claude.effort,
  ]);
});

const codex = {
  provider: Providers.CODEX,
  model: "gpt-6.3-astra",
  effort: Efforts.HIGH,
};

it("returns the last Codex message with tools and user config disabled", async () => {
  const text = "  text outside JSON\n{}\n";
  const shim = makeShim("codex", { output: text });
  const result = await sendExplanationSubscription(
    { ...request, route: codex },
    {
      config: { ...codex, command: shim.command },
      env: shim.env,
      isOutputSafe: shim.isOutputSafe,
    },
  );

  expect(result).toEqual({
    ok: true,
    value: {
      text,
      usage: { inputTokens: 10, outputTokens: 20, reasoningTokens: 5 },
    },
  });
  expect(shim.isOutputSafe).toHaveBeenCalledWith(text);
  const stdin = join(shim.dir, "stdin-0.txt");
  expect(readFileSync(stdin, "utf8")).toBe(request.packet);
  const calls = expectEmptyRemovedCwds(shim.log, "explanation-");
  expect(calls).toHaveLength(1);
  const argv = calls[0]?.argv;
  expect(argv).toEqual(
    expect.arrayContaining([
      "exec",
      "--json",
      "--skip-git-repo-check",
      "--ephemeral",
      "--ignore-user-config",
      "--ignore-rules",
      "features.hooks=false",
      "features.shell_tool=false",
      'web_search="disabled"',
      "default_permissions=mergebrief",
      "model_reasoning_effort=high",
      "--model",
      codex.model,
    ]),
  );
  expect(argv).not.toContain("--output-schema");
});

const cursor = {
  provider: Providers.CURSOR,
  model: "gpt-5.2-medium",
  effort: Efforts.MEDIUM,
};

it("keeps the full Cursor answer with plan mode and deny-all permissions", async () => {
  const text = "narration\n{}\n";
  const shim = makeShim("cursor", { output: text });
  const result = await sendExplanationSubscription(
    { ...request, route: cursor },
    {
      config: { ...cursor, command: shim.command },
      env: shim.env,
      isOutputSafe: shim.isOutputSafe,
    },
  );

  expect(result).toEqual({
    ok: true,
    value: { text, usage: { inputTokens: 11, outputTokens: 22 } },
  });
  expect(shim.isOutputSafe).toHaveBeenCalledWith(text);
  const stdin = join(shim.dir, "stdin-0.txt");
  expect(readFileSync(stdin, "utf8")).toBe(request.packet);
  const calls = expectEmptyRemovedCwds(shim.log, "explanation-", [".cursor"]);
  expect(calls).toHaveLength(1);
  expect(calls[0]?.argv).toEqual([
    "-p",
    "--output-format",
    "stream-json",
    "--mode",
    "plan",
    "--trust",
    "--model",
    cursor.model,
  ]);
  expect(calls[0]?.cursorConfig).toBe(CURSOR_CWD_FILES[0]?.content);
});

it.each(["refuses", "throws"])(
  "withholds the answer when the screen %s",
  async (mode) => {
    const shim = makeShim("codex");
    const result = await sendExplanationSubscription(
      { ...request, route: codex },
      {
        config: { ...codex, command: shim.command },
        env: shim.env,
        isOutputSafe(text) {
          if (mode === "throws") {
            throw new Error(text);
          }
          return false;
        },
      },
    );
    expect(result).toEqual({
      ok: false,
      error: {
        dispatch: "terminal",
        reason: "output-secret",
        usage: { inputTokens: 10, outputTokens: 20, reasoningTokens: 5 },
      },
    });
    expect(expectEmptyRemovedCwds(shim.log, "explanation-")).toHaveLength(1);
  },
);

it("rejects a Codex failure even after a later answer and clean exit", async () => {
  const shim = makeShim("codex", { fatalBeforeAnswerExitZero: true });
  const result = await sendExplanationSubscription(
    { ...request, route: codex },
    {
      config: { ...codex, command: shim.command },
      env: shim.env,
      isOutputSafe: shim.isOutputSafe,
    },
  );
  expect(result).toMatchObject({
    ok: false,
    error: { reason: "invalid-response" },
  });
  expect(shim.isOutputSafe).not.toHaveBeenCalled();
  expect(expectEmptyRemovedCwds(shim.log, "explanation-")).toHaveLength(1);
});

it.each([
  { name: "cut", envelopeFields: { stop_reason: "max_tokens" } },
  {
    name: "over the output limit",
    envelopeFields: { usage: { input_tokens: 10, output_tokens: 201 } },
  },
])(
  "rejects a Claude answer $name without requesting a replacement",
  async ({ envelopeFields }) => {
    const shim = makeShim("claude", { envelopeFields });
    const result = await sendExplanationSubscription(
      { ...request, route: claude },
      {
        config: { ...claude, command: shim.command },
        env: shim.env,
        isOutputSafe: shim.isOutputSafe,
      },
    );
    expect(result).toMatchObject({
      ok: false,
      error: {
        dispatch: "terminal",
        reason: "limit-exceeded",
        usage: expect.any(Object),
      },
    });
    expect(expectEmptyRemovedCwds(shim.log, "explanation-")).toHaveLength(1);
  },
);

it("keeps a finished Claude answer that read more than the estimate", async () => {
  const usage = { input_tokens: request.maxInputTokens + 1, output_tokens: 20 };
  const shim = makeShim("claude", { envelopeFields: { usage } });
  const result = await sendExplanationSubscription(
    { ...request, route: claude },
    {
      config: { ...claude, command: shim.command },
      env: shim.env,
      isOutputSafe: shim.isOutputSafe,
    },
  );
  expect(result).toMatchObject({
    ok: true,
    value: { usage: { inputTokens: request.maxInputTokens + 1 } },
  });
});

it.each([
  { name: "codex", route: codex },
  { name: "cursor", route: cursor },
])("keeps a long $name answer, which was given no limit", async (run) => {
  const { name, route } = run;
  const shim = makeShim(name);
  const result = await sendExplanationSubscription(
    { ...request, route, maxOutputTokens: 1 },
    {
      config: { ...route, command: shim.command },
      env: shim.env,
      isOutputSafe: shim.isOutputSafe,
    },
  );
  expect(result).toMatchObject({ ok: true });
});

it("declines missing routes and pre-cancelled attempts before launch", async () => {
  const shim = makeShim("codex");
  const options = { ...shim, config: { ...codex, command: shim.command } };
  const missing = await sendExplanationSubscription(request, options);
  expect(missing).toEqual({
    ok: false,
    error: { dispatch: "not-sent", reason: "invalid-request" },
  });
  const signal = AbortSignal.abort("private reason");
  const cancelled = await sendExplanationSubscription(
    { ...request, route: codex, signal },
    options,
  );
  expect(cancelled).toEqual({
    ok: false,
    error: { dispatch: "not-sent", reason: "cancelled" },
  });
  expect(existsSync(shim.log)).toBe(false);
});

it.each(["timeout", "cancelled"])(
  "cleans up a stalled launch after %s",
  async (reason) => {
    const shim = makeShim("codex", { hang: true });
    const controller = new AbortController();
    const timeoutMs = reason === "timeout" ? 1_000 : request.timeoutMs;
    const pending = sendExplanationSubscription(
      { ...request, route: codex, signal: controller.signal, timeoutMs },
      {
        config: { ...codex, command: shim.command },
        env: shim.env,
        isOutputSafe: shim.isOutputSafe,
      },
    );
    if (reason === "cancelled") {
      await vi.waitUntil(() => existsSync(shim.log));
      controller.abort(new Error("private cancellation"));
    }
    expect(await pending).toEqual({
      ok: false,
      error: { dispatch: "uncertain", reason },
    });
    expect(expectEmptyRemovedCwds(shim.log, "explanation-")).toHaveLength(1);
  },
);

it("counts Claude cache reads, writes and reported reasoning", async () => {
  const usage = {
    input_tokens: 10,
    output_tokens: 20,
    cache_read_input_tokens: 50,
    cache_creation_input_tokens: 25,
    output_tokens_details: { thinking_tokens: 8 },
  };
  const shim = makeShim("claude", { envelopeFields: { usage } });
  const result = await sendExplanationSubscription(
    { ...request, route: claude },
    {
      ...shim,
      config: { ...claude, command: shim.command },
    },
  );
  expect(result).toEqual({
    ok: true,
    value: {
      text: answer,
      usage: { inputTokens: 85, outputTokens: 20, reasoningTokens: 8 },
    },
  });
});

it("reports an unavailable command without exposing the executable path", async () => {
  const shim = makeShim("codex");
  const result = await sendExplanationSubscription(
    { ...request, route: codex },
    {
      ...shim,
      config: { ...codex, command: join(shim.dir, "private-missing-command") },
    },
  );
  expect(result).toEqual({
    ok: false,
    error: { dispatch: "not-sent", reason: "unavailable" },
  });
});

it("rejects a Cursor session outside plan mode", async () => {
  const shim = makeShim("cursor", {}, { SHIM_PERMISSION_MODE: "agent" });
  const result = await sendExplanationSubscription(
    { ...request, route: cursor },
    {
      ...shim,
      config: { ...cursor, command: shim.command },
    },
  );
  expect(result).toMatchObject({
    ok: false,
    error: { reason: "invalid-response" },
  });
});

it("passes only the Cursor login and harness environment to the CLI", async () => {
  const shim = makeShim(
    "cursor",
    {},
    {
      SHIM_SCENARIO: "env-echo",
      CURSOR_API_KEY: "synthetic",
      CURSOR_API_ENDPOINT: "discard",
      DATABASE_URL: "discard",
      OPENAI_API_KEY: "discard",
      CLAUDE_CODE_OAUTH_TOKEN: "discard",
    },
  );
  const result = await sendExplanationSubscription(
    { ...request, route: cursor },
    {
      ...shim,
      config: { ...cursor, command: shim.command },
    },
  );
  expect(result).toMatchObject({
    ok: true,
    value: { text: expect.stringContaining("CURSOR_API_KEY") },
  });
  expect(JSON.stringify(result)).not.toMatch(
    /CURSOR_API_ENDPOINT|DATABASE_URL|OPENAI_API_KEY|CLAUDE_CODE_OAUTH_TOKEN/,
  );
});

it("refuses a missing output screen before launching a CLI", async () => {
  const shim = makeShim("codex");
  const options = { ...shim, config: { ...codex, command: shim.command } };
  Reflect.deleteProperty(options, "isOutputSafe");
  const result = await sendExplanationSubscription(
    { ...request, route: codex },
    options,
  );
  expect(result).toEqual({
    ok: false,
    error: { dispatch: "not-sent", reason: "unavailable" },
  });
  expect(existsSync(shim.log)).toBe(false);
});

it("rejects a Claude refusal even with a success envelope", async () => {
  const shim = makeShim("claude", {
    envelopeFields: { stop_reason: "refusal" },
  });
  const result = await sendExplanationSubscription(
    { ...request, route: claude },
    {
      ...shim,
      config: { ...claude, command: shim.command },
    },
  );
  expect(result).toMatchObject({
    ok: false,
    error: {
      dispatch: "terminal",
      reason: "invalid-response",
    },
  });
  expect(shim.isOutputSafe).not.toHaveBeenCalled();
});

it("never launches an API route or a different provider's command", async () => {
  const shim = makeShim("codex");
  const options = { ...shim, config: { ...codex, command: shim.command } };
  const api = { ...codex, provider: Providers.OPENAI };
  const invalid = await sendExplanationSubscription(
    { ...request, route: api },
    options,
  );
  expect(invalid).toEqual({
    ok: false,
    error: { dispatch: "not-sent", reason: "invalid-request" },
  });
  const mismatch = await sendExplanationSubscription(
    { ...request, route: cursor },
    options,
  );
  expect(mismatch).toEqual({
    ok: false,
    error: { dispatch: "not-sent", reason: "unavailable" },
  });
  expect(existsSync(shim.log)).toBe(false);
});

it("discards private CLI errors without retrying", async () => {
  const shim = makeShim("cursor", { stderr: "private diagnostic" });
  const result = await sendExplanationSubscription(
    { ...request, route: cursor },
    {
      ...shim,
      config: { ...cursor, command: shim.command },
    },
  );
  expect(result).toEqual({
    ok: false,
    error: { dispatch: "uncertain", reason: "transport" },
  });
  expect(
    expectEmptyRemovedCwds(shim.log, "explanation-", [".cursor"]),
  ).toHaveLength(1);
});

it("bounds forced shutdown when a CLI ignores interrupts", async () => {
  const dir = mkdtempSync(join(tmpdir(), "explanation-stalled-"));
  onTestFinished(() => rmSync(dir, { recursive: true, force: true }));
  const command = join(dir, "slow");
  writeFileSync(
    command,
    `#!${process.execPath}
process.on("SIGINT", () => {});
process.stdin.resume();
setInterval(() => {}, 1000);`,
    { mode: 0o700 },
  );
  const started = performance.now();
  const result = await sendExplanationSubscription(
    { ...request, route: codex, timeoutMs: 1000 },
    {
      config: { ...codex, command, timeouts: { killGraceMs: 2000 } },
      env: {},
      isOutputSafe: () => true,
    },
  );
  expect(result).toMatchObject({
    ok: false,
    error: { reason: "timeout", dispatch: "uncertain" },
  });
  expect(performance.now() - started).toBeLessThan(1500);
});

it.each([codex, cursor])(
  "leaves the inherited $provider default to the CLI",
  async (provider) => {
    const shim = makeShim(provider.provider);
    const route = { ...provider, model: provider.provider + "-default" };
    const result = await sendExplanationSubscription(
      { ...request, route },
      {
        config: { ...route, command: shim.command },
        env: shim.env,
        isOutputSafe: shim.isOutputSafe,
      },
    );
    expect(result.ok).toBe(true);
    const [call] = expectEmptyRemovedCwds(
      shim.log,
      "explanation-",
      provider.provider === Providers.CURSOR ? [".cursor"] : [],
    );
    expect(call?.argv).not.toContain("--model");
  },
);
