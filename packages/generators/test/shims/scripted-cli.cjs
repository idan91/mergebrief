/**
 * The protocol every fake CLI shares with the tests: the spawn log, and the
 * scripted turns `SHIM_SCRIPT_DIR` holds.
 */
const {
  appendFileSync,
  existsSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} = require("node:fs");
const { join } = require("node:path");

/** Appends one JSON line per invocation: the spawn cwd and what it held at startup. */
function recordCwd() {
  if (!process.env.SHIM_CWD_LOG) {
    return;
  }
  const record = {
    argv: process.argv.slice(2),
    cwd: process.cwd(),
    entries: readdirSync(process.cwd()),
  };
  if (existsSync(".cursor/cli.json")) {
    record.cursorConfig = readFileSync(".cursor/cli.json", "utf8");
  }
  appendFileSync(process.env.SHIM_CWD_LOG, `${JSON.stringify(record)}\n`);
}

function stayAlive() {
  setInterval(() => {}, 60_000);
}

function drainStdinThen(fn) {
  let stdin = "";
  process.stdin.on("data", (chunk) => {
    stdin += chunk;
  });
  process.stdin.on("end", () => fn(stdin));
}

/**
 * Picks this invocation's turn from turns.json by a counter file and records
 * argv-N.json. The counter is written first: the abort tests poll for it.
 */
function readScriptedTurn(name, argv) {
  const dir = process.env.SHIM_SCRIPT_DIR;
  if (!dir) {
    process.stderr.write(`${name}: scripted needs SHIM_SCRIPT_DIR\n`);
    process.exit(64);
  }
  const counterFile = join(dir, "counter");
  const turn = existsSync(counterFile)
    ? Number(readFileSync(counterFile, "utf8"))
    : 0;
  writeFileSync(counterFile, String(turn + 1));
  const turns = JSON.parse(readFileSync(join(dir, "turns.json"), "utf8"));
  writeFileSync(join(dir, `argv-${turn}.json`), JSON.stringify(argv));
  return { dir, turn, script: turns[turn] ?? turns[turns.length - 1] };
}

module.exports = { recordCwd, stayAlive, drainStdinThen, readScriptedTurn };
