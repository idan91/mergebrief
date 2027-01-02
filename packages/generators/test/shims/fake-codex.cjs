#!/usr/bin/env node
/**
 * Fake `codex` binary for harness tests. Scenario via SHIM_SCENARIO.
 *
 * Emits envelope-accurate `codex exec --json` JSONL: thread/turn/item events, the
 * answer as the LAST `item.completed` `agent_message` whose `item.text` is
 * a JSON STRING (the double-parse quirk). No model id anywhere in JSONL:
 * the verified origin blind spot.
 */
const { existsSync, readFileSync, writeFileSync } = require("node:fs");
const { join } = require("node:path");
const {
  drainStdinThen,
  readScriptedTurn,
  recordCwd,
  stayAlive,
} = require("./scripted-cli.cjs");

recordCwd();

const scenario = process.env.SHIM_SCENARIO ?? "valid";

function emit(event) {
  process.stdout.write(`${JSON.stringify(event)}\n`);
}

function preamble() {
  emit({ type: "thread.started", thread_id: "shim-thread" });
  emit({ type: "turn.started" });
}

function answer(text) {
  emit({
    type: "item.completed",
    item: { id: "item_1", type: "agent_message", text },
  });
  emit({
    type: "turn.completed",
    usage: {
      input_tokens: 10,
      cached_input_tokens: 0,
      output_tokens: 20,
      reasoning_output_tokens: 5,
    },
  });
}

// Startup-check surface: `--version`; `login status` as the auth-probe boundary
// (real-CLI equivalent probed at adapter implementation).
const argv = process.argv.slice(2);
if (argv.includes("--version")) {
  process.stdout.write(`codex-cli ${process.env.SHIM_VERSION ?? "0.163.0"}\n`);
  process.exit(0);
}
if (argv[0] === "login" && argv[1] === "status") {
  if (scenario === "auth-error") {
    process.stderr.write("Not logged in\n");
    process.exit(1);
  }
  // Real codex prints its login verdict on stderr, stdout stays empty.
  process.stderr.write(
    `${process.env.SHIM_LOGIN_STATUS ?? "Logged in using ChatGPT"}\n`,
  );
  process.exit(0);
}

// Scripted mode (adapter contract tests), mirroring fake-claude: turns.json
// in SHIM_SCRIPT_DIR, counter-selected per invocation, argv/stdin/schema
// recordings. Turn shapes: {output} (answer as JSON string), {hang:true},
// {fatal:"msg"}.
if (scenario === "scripted") {
  const { dir, turn, script } = readScriptedTurn("fake-codex", argv);
  // Capture the --output-schema tempfile contents before the parent
  // cleans it up.
  const scriptedSchemaFlag = argv.indexOf("--output-schema");
  if (scriptedSchemaFlag !== -1 && existsSync(argv[scriptedSchemaFlag + 1])) {
    const schemaPath = argv[scriptedSchemaFlag + 1];
    writeFileSync(join(dir, `schema-${turn}.json`), readFileSync(schemaPath));
    // Path + mode so tests can assert 0600 while running and removal after.
    const { statSync } = require("node:fs");
    writeFileSync(
      join(dir, `schema-meta-${turn}.json`),
      JSON.stringify({
        path: schemaPath,
        mode: statSync(schemaPath).mode & 0o777,
      }),
    );
  }
  drainStdinThen((stdin) => {
    writeFileSync(join(dir, `stdin-${turn}.txt`), stdin);
    if (script.hang) {
      stayAlive();
      return;
    }
    if (script.fatal) {
      emit({ type: "error", message: script.fatal });
      process.exit(1);
    }
    if (script.fatalBeforeAnswerExitZero) {
      // Drifted-CLI arm: fatal event AND an answer AND exit 0; the real
      // CLI sets error_seen and exits 1; an adapter must void the answer.
      preamble();
      emit({ type: "turn.failed", error: { message: "half-broken" } });
      answer(script.output);
      process.exit(0);
    }
    preamble();
    // Preliminary narration first: consumers must take the LAST message.
    emit({
      type: "item.completed",
      item: { id: "item_0", type: "agent_message", text: "Working on it." },
    });
    answer(script.output);
    if (script.trailingNonString) {
      // Envelope-drift arm: a completed agent_message whose text is not a
      // string arrives AFTER the real answer.
      emit({
        type: "item.completed",
        item: { id: "item_2", type: "agent_message", text: { weird: true } },
      });
      emit({ type: "turn.completed", usage: {} });
    }
    process.exit(0);
  });
  return;
}

switch (scenario) {
  case "env-echo":
    drainStdinThen(() => {
      preamble();
      answer(JSON.stringify({ envNames: Object.keys(process.env).toSorted() }));
      process.exit(0);
    });
    break;
  case "hang":
    stayAlive();
    break;
  case "turn-failed":
    drainStdinThen(() => {
      preamble();
      emit({
        type: "turn.failed",
        error: { message: "stream error: rate limited" },
      });
      process.exit(1);
    });
    break;
  case "fatal-error":
    drainStdinThen(() => {
      emit({
        type: "error",
        message: process.env.SHIM_ERROR ?? "something broke",
      });
      process.exit(1);
    });
    break;
  case "envelope-drift":
    drainStdinThen(() => {
      emit({
        type: "item.completed",
        item: { type: "reasoning", text: "hmm" },
      });
      emit({ type: "turn.completed", usage: {} });
      process.exit(0);
    });
    break;
  default:
    process.stderr.write(`fake-codex: unknown scenario ${scenario}\n`);
    process.exit(64);
}
