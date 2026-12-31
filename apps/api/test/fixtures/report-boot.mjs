// Preload: prints how many TypeScript files the process loaded and which
// modules tracing patched, as it exits.
import { createRequire, registerHooks } from "node:module";

/** What OpenTelemetry sets on a function it patched. */
const PATCHED_MARK = "__wrapped";

let typescriptLoads = 0;
registerHooks({
  load(url, context, nextLoad) {
    if (/\.ts(?:\?|$)/.test(url)) {
      typescriptLoads += 1;
    }
    return nextLoad(url, context);
  },
});

/** The patched ones of the modules the process already holds; it loads none. */
function listTracedModules() {
  const { Server } = process.getBuiltinModule("node:http");
  const loaded = Object.values(createRequire(import.meta.url).cache);
  const pg = loaded.find(({ id }) => id.endsWith("/pg/lib/index.js"));
  const traced = {
    http: Server.prototype.emit[PATCHED_MARK],
    pg: pg?.exports.Client.prototype.query[PATCHED_MARK],
  };
  return Object.keys(traced).filter((name) => traced[name] === true);
}

process.on("exit", () => {
  const traced = listTracedModules().join(" and ") || "nothing";
  process.stdout.write(
    `\ntypescript loads: ${typescriptLoads}\ntraced: ${traced}\n`,
  );
});
